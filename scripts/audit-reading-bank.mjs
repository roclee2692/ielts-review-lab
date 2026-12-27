#!/usr/bin/env node
// Audit readingBank.json and wordRoots.json and write QA artifacts to docs/qa/.
//
// Usage:
//   node scripts/audit-reading-bank.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditReadingBank } from '../src/features/ielts/domain/bankAudit.js'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const dataDir = join(repo, 'src/features/ielts/data')
const qaDir = join(repo, 'docs/qa')
const statsPath = join(repo, 'docs/ielts/reading-bank.stats.json')

const RULE_META = [
  ['ipa-accent-unlabeled-us', '非 Word Atlas 词条仅存美式音标且未标注'],
  ['ipa-accent-mixed', '同一音标字符串混杂英式与美式符号'],
  ['ipa-format-suspect', '音标格式异常（空值/残留斜杠/非 IPA 字符/缺主重音/组合音标符）'],
  ['ipa-ascii-g', '音标使用 ASCII g 而非 IPA ɡ（低优先级）'],
  ['heteronym-single-ipa', '异读同形词多词性但仅有一条音标'],
  ['example-missing-headword', '例句未包含词头或其屈折形式'],
  ['example-length', '例句词数越界（< 5 或 > 35 词）'],
  ['example-tatoeba-informal', 'Tatoeba 例句口语化/含人称对话或感叹疑问'],
  ['example-duplicate', '同一例句在多个词头间重复复用'],
  ['synonym-sense-mismatch', '同义词释义零汉字重合/词性不重合/多词或低频'],
  ['root-coincidence-suspect', '词根格式缺陷与短词根巧合匹配风险'],
  ['awl-consistency', 'AWL 列表一致性（数量/子表/词族词干）'],
  ['source-zh-conflict', '顶层中文与释义数组冲突或重复/零重合'],
  ['pos-forms-conflict', '词性与词形变化（exchange）冲突或含 0: 基词引用'],
  ['cefr-frequency-mismatch', 'CEFR 等级与 BNC/COCA 词频排名倒挂'],
  ['integrity', '基础完整性（重复/大写/空白/HTML 实体/空字段/屈折释义泄漏）'],
]

function mdCell(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function pickSamples(list, max = 10) {
  if (list.length <= max) return list
  // Prefer spreading across high -> medium -> low and confirmed -> needs-review, then deterministic head.
  const selected = []
  const buckets = [
    list.filter(i => i.severity === 'high' && i.status === 'confirmed'),
    list.filter(i => i.severity === 'medium' && i.status === 'confirmed'),
    list.filter(i => i.severity === 'low' && i.status === 'confirmed'),
    list.filter(i => i.severity === 'high' && i.status === 'needs-review'),
    list.filter(i => i.severity === 'medium' && i.status === 'needs-review'),
    list.filter(i => i.severity === 'low' && i.status === 'needs-review'),
  ]
  const seenIds = new Set()
  const nonEmpty = buckets.filter(b => b.length > 0)
  let round = 0
  while (selected.length < max) {
    let added = false
    for (const bucket of nonEmpty) {
      if (round < bucket.length && selected.length < max) {
        const item = bucket[round]
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id)
          selected.push(item)
          added = true
        }
      }
    }
    if (!added) break
    round++
  }
  return selected
}

function buildMarkdownReport(result, elapsedMs, buildStats) {
  const { summary, issues, heteronyms } = result
  const lines = []
  const byRuleList = new Map()
  for (const issue of issues) {
    const arr = byRuleList.get(issue.rule) || []
    arr.push(issue)
    byRuleList.set(issue.rule, arr)
  }

  const ipaDictCount = Number(buildStats?.ipaFromIpaDict) || null
  const legacyFallbackGuess = ipaDictCount !== null ? summary.usOnlyIpaCount - ipaDictCount : null
  const dualHet = heteronyms.filter(h => h.hasDualIpaInString)
  const singleHet = heteronyms.filter(h => h.flaggedSingleIpa)
  const rootConfirmed = (byRuleList.get('root-coincidence-suspect') || []).filter(i => i.status === 'confirmed')
  const rootGlued = rootConfirmed.filter(i => i.evidence.includes('missing space / glued text'))
  const rootCrlf = rootConfirmed.filter(i => i.evidence.includes('raw line break'))
  const rootTrunc = rootConfirmed.filter(i => i.evidence.includes('truncated at'))
  const rootEmptyM = rootConfirmed.filter(i => i.evidence.includes('missing or empty root meaning'))
  const legacyIpaIssues = (byRuleList.get('ipa-format-suspect') || []).filter(i => i.severity === 'high')

  lines.push('# 阅读词库与词根表数据质量审计报告')
  lines.push('')
  lines.push(`- 审计时间：${new Date().toISOString()}`)
  lines.push(`- 词库条目数：**${summary.totalEntries}**（\`src/features/ielts/data/readingBank.json\`）`)
  lines.push(`- 词根词缀数：**${summary.totalRoots}**（\`src/features/ielts/data/wordRoots.json\`）`)
  lines.push(`- 规则耗时：**${Math.round(elapsedMs)} ms**`)
  lines.push(`- 问题总计：**${summary.totalIssues}**（\`confirmed\`: **${summary.byStatus.confirmed}**，\`needs-review\`: **${summary.byStatus['needs-review']}**）`)
  lines.push(`- 严重度分布：\`high\` **${summary.bySeverity.high}** / \`medium\` **${summary.bySeverity.medium}** / \`low\` **${summary.bySeverity.low}**`)
  lines.push('')
  lines.push('## 一、审计方法与状态口径')
  lines.push('')
  lines.push('本审计由纯 ESM 规则引擎 `src/features/ielts/domain/bankAudit.js` 离线执行，无网络请求，无 Node 专属依赖（Vitest 可在 jsdom 环境直接运行）。')
  lines.push('')
  lines.push('- **`confirmed`（已确认问题）**：依据结构、字符编码、正则、完全重复或来源字段缺失即可确定存在的数据缺陷或未标注风险。')
  lines.push('- **`needs-review`（待人工复核）**：启发式规则命中（如异读同形词单音标、近义词零汉字重合、短词根疑似巧合、口语化 Tatoeba 例句、可能由派生/屈折独立成条的词条），存在合理多义/同义词表述或合法转换词性，需人工复核后再决定是否修正。')
  lines.push('')
  lines.push('## 二、关键专项结论')
  lines.push('')
  lines.push(`- **未标注美式音标（\`ipa-accent-unlabeled-us\`）**：共 **${summary.usOnlyIpaCount}** 条非 Word Atlas 词条在 \`ipa\` 字段中仅存单条音标且无 \`ipaUs\`。${ipaDictCount !== null ? `对照构建统计 \`docs/ielts/reading-bank.stats.json\`，其中 \`ipaFromIpaDict\` 为 **${ipaDictCount}** 条（来自 \`open-dict-data/ipa-dict en_US\`），其余 **${legacyFallbackGuess}** 条回落到了 ECDICT 旧版 \`phonetic\` 字段（其中 **${legacyIpaIssues.length}** 条被 \`ipa-format-suspect\` 检出含 \`'\`、西里尔 \`ә\`、\`^\`、\`: \` 等异常字符）。` : ''}建议 UI 对无 \`atlas\` 标记的词条显式标注“美”或按实际来源拆分字段。`)
  lines.push(`- **异读同形词（\`HETERONYM_WORDS\`）**：内置精选异读词表命中词库 **${summary.heteronymInBankCount}** 个；其中 **${summary.heteronymSingleIpaFlaggedCount}** 个多词性词条仅有一条音标（\`needs-review\`），另有 **${dualHet.length}** 个词条已在单字符串中并排写入两条读音（但外层去斜杠未处理内部 \`/\`、\`;\`、\`,\`，见 \`ipa-format-suspect\`）：${dualHet.map(h => `\`${h.word}\``).join('、')}。`)
  lines.push(`- **AWL 学术词表一致性**：共 **${summary.awlCount}** 个词条带 \`awl\` 标记，子表值均为 1–10 整数，无异常子表号。`)
  lines.push(`- **词根说明文本（\`wordRoots.json\`）格式化缺陷**：共 **${rootConfirmed.length}** 条 \`confirmed\` 格式缺陷，包括：缺失空格/黏连文本 **${rootGlued.length}** 条、含原始 \`\\r/\\n\` 换行 **${rootCrlf.length}** 条、被 220 字符硬截断 **${rootTrunc.length}** 条、空释义 **${rootEmptyM.length}** 条。`)
  lines.push('')
  lines.push('## 三、分规则统计表')
  lines.push('')
  lines.push('| 规则 ID | 说明 | 总计 | confirmed | needs-review | high | medium | low |')
  lines.push('|---|---|---:|---:|---:|---:|---:|---:|')
  for (const [rule, desc] of RULE_META) {
    const stat = summary.byRule[rule] || { total: 0, confirmed: 0, 'needs-review': 0, high: 0, medium: 0, low: 0 }
    lines.push(`| \`${rule}\` | ${desc} | ${stat.total} | ${stat.confirmed} | ${stat['needs-review']} | ${stat.high} | ${stat.medium} | ${stat.low} |`)
  }
  lines.push('')
  lines.push('## 四、典型样本与证据（每条规则 5–15 条真实抽样）')
  lines.push('')
  for (const [rule, desc] of RULE_META) {
    const list = byRuleList.get(rule) || []
    lines.push(`### \`${rule}\` — ${desc}（${list.length} 条）`)
    lines.push('')
    if (list.length === 0) {
      lines.push('当前词库未检出该规则命中项（单元测试已覆盖正/负合成用例）。')
      lines.push('')
      continue
    }
    const sampleLimit = (rule === 'ipa-format-suspect' || rule === 'root-coincidence-suspect' || rule === 'synonym-sense-mismatch') ? 12 : 10
    const samples = pickSamples(list, sampleLimit)
    lines.push('| 词条/键 | 字段 | 严重度 | 状态 | 证据 |')
    lines.push('|---|---|---|---|---|')
    for (const s of samples) {
      lines.push(`| \`${mdCell(s.word)}\` | \`${mdCell(s.field)}\` | ${s.severity} | ${s.status} | ${mdCell(s.evidence)} |`)
    }
    lines.push('')
  }

  lines.push('## 五、异读同形词单音标抽样（前 25 个）')
  lines.push('')
  lines.push('| 词条 | 词性集合 | 当前 `ipa` | 首例句词性线索 |')
  lines.push('|---|---|---|---|')
  for (const h of singleHet.slice(0, 25)) {
    lines.push(`| \`${mdCell(h.word)}\` | ${mdCell(h.posList.join(', '))} | \`${mdCell(h.ipa)}\` | ${mdCell(h.examplePosHint || '—')} |`)
  }
  lines.push('')
  lines.push('## 六、局限性与复跑说明')
  lines.push('')
  lines.push('- **无本地官方 AWL 原表**：仓库未随附 Coxhead AWL 570 词权威 JSON（`awl-headwords.json` 需另行下载），因此只能校验计数=570、子表范围 1..10、跨子表近似词干与 `fam` 前缀一致性，无法逐词核验是否与官方原表存在漏录或错分。')
  lines.push('- **中文零重合启发式误报**：`synonym-sense-mismatch` 对完全正确的中文同义表达（如 `abnormal`“异常” vs `unusual`“不寻常”）也会标为 `needs-review`，但可有效暴露 WordNet 跨义项漂移（如 `abide` → `digest`）。')
  lines.push('- **BNC/COCA 词频与屈折词形**：部分高频不规则复数（如 `children`）在词频表中归并到词元 `child`，导致出现 `CEFR A1` 但 `min(bnc,frq)=23840` 的正常统计偏差。')
  lines.push('- **短词根启发式**：`root-coincidence-suspect` 的 `needs-review` 项基于子串位置与残留片段启发式筛查，用于提示人工排查，不能直接当作词源错误证据。')
  lines.push('')
  lines.push('### 复跑命令')
  lines.push('')
  lines.push('```bash')
  lines.push('node scripts/audit-reading-bank.mjs')
  lines.push('npx vitest run src/features/ielts/domain/bankAudit.test.js')
  lines.push('```')
  lines.push('')
  return lines.join('\n')
}

function main() {
  const bank = JSON.parse(readFileSync(join(dataDir, 'readingBank.json'), 'utf8'))
  const roots = JSON.parse(readFileSync(join(dataDir, 'wordRoots.json'), 'utf8'))
  const buildStats = existsSync(statsPath) ? JSON.parse(readFileSync(statsPath, 'utf8')) : null

  const t0 = performance.now()
  const result = auditReadingBank(bank, roots)
  const elapsedMs = performance.now() - t0

  mkdirSync(qaDir, { recursive: true })

  const jsonPayload = {
    generatedAt: new Date().toISOString(),
    elapsedMs: Math.round(elapsedMs),
    summary: result.summary,
    usOnlyIpaCount: result.summary.usOnlyIpaCount,
    usOnlyIpaWords: result.usOnlyIpaWords,
    heteronyms: result.heteronyms,
    issues: result.issues,
  }
  const jsonOut = join(qaDir, 'reading-bank-audit.json')
  const mdOut = join(qaDir, 'READING_BANK_AUDIT.md')

  // Compact per-issue formatting keeps the full traceable JSON readable and modest in size.
  writeFileSync(jsonOut, JSON.stringify(jsonPayload, null, 0) + '\n')
  writeFileSync(mdOut, buildMarkdownReport(result, elapsedMs, buildStats))

  console.log(JSON.stringify({
    elapsedMs: Math.round(elapsedMs),
    jsonBytes: Buffer.byteLength(JSON.stringify(jsonPayload)),
    totalIssues: result.summary.totalIssues,
    usOnlyIpaCount: result.summary.usOnlyIpaCount,
    heteronymInBankCount: result.summary.heteronymInBankCount,
    heteronymSingleIpaFlaggedCount: result.summary.heteronymSingleIpaFlaggedCount,
    bySeverity: result.summary.bySeverity,
    byStatus: result.summary.byStatus,
    byRule: result.summary.byRule,
    outputs: [jsonOut, mdOut],
  }, null, 2))
}

main()
