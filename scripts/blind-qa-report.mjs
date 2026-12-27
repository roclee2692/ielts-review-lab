#!/usr/bin/env node
// Aggregate blind-listening QA exports from scripts/blind-qa-build.mjs.
//
// Usage:
//   node scripts/blind-qa-report.mjs <listener1.json> [listener2.json ...] [--out report.md] [--min-correct 0.67]
//
// Decision rules (from docs/dictation-blueprint.md §07 音质门槛):
//   - 截断或切头 / 串音或杂音 flags are zero-tolerance → 必须复核
//   - ≥2 listeners hear the same wrong word → 暂停该样本 · 人工复核
//   - accuracy below --min-correct (default 0.67) with ≥2 attempts → 复核
//   - otherwise → 保留

import fs from 'node:fs'
import path from 'node:path'

function parseArgs(argv) {
  const files = []
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i]
    if (item.startsWith('--')) {
      args[item.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'
    } else files.push(item)
  }
  return { files, args }
}

const norm = text => String(text || '').trim().toLowerCase().replace(/\s+/g, ' ')
const ACCENT_LABEL = { US: '美音', GB: '英音', AU: '澳音' }
const ZERO_TOLERANCE = ['截断或切头', '串音或杂音']

function pct(ok, total) {
  return total ? `${Math.round((ok / total) * 100)}%` : '—'
}

function main() {
  const { files, args } = parseArgs(process.argv.slice(2))
  if (!files.length) {
    console.error('Usage: node scripts/blind-qa-report.mjs <listener1.json> [listener2.json ...] [--out report.md] [--min-correct 0.67]')
    process.exit(1)
  }
  const minCorrect = Number(args['min-correct'] ?? 0.67)

  const listeners = new Map()
  const samples = new Map()
  const warnings = []

  for (const file of files) {
    let doc
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
      warnings.push(`${file}: 无法解析 JSON（${error.message}）`)
      continue
    }
    if (doc.tool !== 'ielts-blind-qa' || !Array.isArray(doc.results)) {
      warnings.push(`${file}: 不是盲听验收导出文件`)
      continue
    }
    const listener = String(doc.listener || path.basename(file, '.json')).trim()
    if (listeners.has(listener)) {
      warnings.push(`${file}: 听者「${listener}」重复出现，已合并，请确认是否为同一人`)
    }
    const stat = listeners.get(listener) || { name: listener, total: 0, correct: 0, flags: 0, byAccent: {} }
    for (const row of doc.results) {
      if (!row || !row.word || !row.accent) continue
      stat.total += 1
      if (row.correct) stat.correct += 1
      if (Array.isArray(row.flags) && row.flags.length) stat.flags += 1
      const acc = stat.byAccent[row.accent] || (stat.byAccent[row.accent] = { total: 0, correct: 0 })
      acc.total += 1
      if (row.correct) acc.correct += 1

      const key = `${norm(row.word)}|${row.accent}`
      const sample = samples.get(key) || {
        word: row.word, accent: row.accent, spoken: row.spoken || '', category: row.category || '',
        attempts: [], correct: 0, total: 0, confusions: new Map(), flags: new Set(),
      }
      if (sample.attempts.some(a => a.listener === listener)) {
        warnings.push(`${file}: 听者「${listener}」对「${row.word} / ${row.accent}」有多条记录，保留最后一条`)
        sample.attempts = sample.attempts.filter(a => a.listener !== listener)
        sample.total -= 1
        if (sample.attempts.find(a => a.listener === listener)) sample.correct -= 1
      }
      sample.attempts.push({ listener, answer: String(row.answer || '').trim(), correct: !!row.correct, flags: row.flags || [], speed: row.speed || 1 })
      sample.total += 1
      if (row.correct) sample.correct += 1
      else if (norm(row.answer)) {
        const answerKey = norm(row.answer)
        const entry = sample.confusions.get(answerKey) || { text: String(row.answer).trim(), listeners: new Set() }
        entry.listeners.add(listener)
        sample.confusions.set(answerKey, entry)
      }
      for (const flag of row.flags || []) sample.flags.add(flag)
      samples.set(key, sample)
    }
    listeners.set(listener, stat)
  }

  if (!samples.size) {
    console.error('没有可汇总的记录。')
    process.exit(1)
  }

  const rows = [...samples.values()].map(sample => {
    const reasons = []
    let decision = '保留'
    const severeFlag = [...sample.flags].filter(flag => ZERO_TOLERANCE.includes(flag))
    if (severeFlag.length) { decision = '必须复核'; reasons.push(`零容忍标记：${severeFlag.join('、')}`) }
    const shared = [...sample.confusions.values()].filter(entry => entry.listeners.size >= 2)
      .sort((a, b) => b.listeners.size - a.listeners.size)
    if (shared.length) {
      if (decision !== '必须复核') decision = '暂停样本 · 人工复核'
      reasons.push(`${shared[0].listeners.size} 名听者听成同一错误词「${shared[0].text}」`)
    }
    if (sample.total >= 2 && sample.correct / sample.total < minCorrect) {
      if (decision === '保留') decision = '复核'
      reasons.push(`正确率 ${pct(sample.correct, sample.total)} 低于 ${Math.round(minCorrect * 100)}%`)
    }
    if (!reasons.length && sample.flags.size) reasons.push(`有「${[...sample.flags].join('、')}」标记但未触发规则`)
    return { ...sample, decision, reasons }
  })

  const severity = { '必须复核': 0, '暂停样本 · 人工复核': 1, '复核': 2, '保留': 3 }
  rows.sort((a, b) => severity[a.decision] - severity[b.decision] || (a.correct / a.total) - (b.correct / b.total) || a.word.localeCompare(b.word))

  const listenerRows = [...listeners.values()]
  const totalAttempts = listenerRows.reduce((sum, item) => sum + item.total, 0)
  const totalCorrect = listenerRows.reduce((sum, item) => sum + item.correct, 0)
  const accentTotals = {}
  for (const item of listenerRows) {
    for (const [accent, stat] of Object.entries(item.byAccent)) {
      const acc = accentTotals[accent] || (accentTotals[accent] = { total: 0, correct: 0 })
      acc.total += stat.total
      acc.correct += stat.correct
    }
  }
  const counts = {}
  for (const row of rows) counts[row.decision] = (counts[row.decision] || 0) + 1

  const lines = []
  lines.push('# 盲听验收汇总报告')
  lines.push('')
  lines.push(`生成时间：${new Date().toISOString()}`)
  lines.push('')
  lines.push(`- 听者：${listenerRows.length} 名（${listenerRows.map(l => l.name).join('、')}）`)
  lines.push(`- 有效作答：${totalAttempts} 条；总体正确率：${pct(totalCorrect, totalAttempts)}（${totalCorrect}/${totalAttempts}）`)
  lines.push(`- 样本结论：${Object.entries(counts).map(([key, value]) => `${key} ${value}`).join(' · ')}`)
  if (warnings.length) {
    lines.push('')
    lines.push('## 数据提示')
    for (const warning of warnings) lines.push(`- ${warning}`)
  }
  lines.push('')
  lines.push('## 听者')
  lines.push('')
  lines.push('| 听者 | 作答 | 听对 | 正确率 | 问题标记 | 美音 | 英音 | 澳音 |')
  lines.push('|---|---:|---:|---:|---:|---|---|---|')
  for (const item of listenerRows) {
    const cell = accent => item.byAccent[accent] ? `${item.byAccent[accent].correct}/${item.byAccent[accent].total}` : '—'
    lines.push(`| ${item.name} | ${item.total} | ${item.correct} | ${pct(item.correct, item.total)} | ${item.flags} | ${cell('US')} | ${cell('GB')} | ${cell('AU')} |`)
  }
  lines.push('')
  lines.push('## 口音')
  lines.push('')
  lines.push('| 口音 | 听对 / 总 | 正确率 |')
  lines.push('|---|---:|---:|')
  for (const accent of Object.keys(ACCENT_LABEL)) {
    const acc = accentTotals[accent]
    if (acc) lines.push(`| ${ACCENT_LABEL[accent]} · ${accent} | ${acc.correct} / ${acc.total} | ${pct(acc.correct, acc.total)} |`)
  }
  lines.push('')
  lines.push('## 逐样本')
  lines.push('')
  lines.push('| 词 | 口音 | 朗读文本 | 听对 / 总 | 正确率 | 错听 | 标记 | 结论 |')
  lines.push('|---|---|---|---:|---:|---|---|---|')
  for (const row of rows) {
    const confusions = [...row.confusions.values()]
      .sort((a, b) => b.listeners.size - a.listeners.size)
      .map(entry => `${entry.text} ×${entry.listeners.size}`)
      .join('；') || '—'
    const flags = [...row.flags].join('、') || '—'
    const reason = row.reasons.length ? `：${row.reasons.join('；')}` : ''
    lines.push(`| ${row.word} | ${row.accent} | ${row.spoken} | ${row.correct} / ${row.total} | ${pct(row.correct, row.total)} | ${confusions} | ${flags} | ${row.decision}${reason} |`)
  }
  lines.push('')
  lines.push('> 规则：截断/串音零容忍必须复核；≥2 名听者听成同一错误词则暂停该样本；正确率低于阈值（≥2 次作答）复核；其余保留。样本量较小时结论只作筛查，不代表整库音质。')
  lines.push('')

  const report = lines.join('\n')
  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true })
    fs.writeFileSync(args.out, report)
    console.log(`wrote ${args.out}`)
    console.log(`listeners ${listenerRows.length}, attempts ${totalAttempts}, accuracy ${pct(totalCorrect, totalAttempts)}, ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')}`)
  } else {
    console.log(report)
  }
}

main()
