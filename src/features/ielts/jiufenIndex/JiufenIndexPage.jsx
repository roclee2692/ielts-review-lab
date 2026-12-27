import { useMemo, useState } from 'react'
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Notice,
  PageHeader,
  Panel,
  SectionTitle,
  Select,
  StatTile,
  TextArea,
} from '../components/ui.jsx'
import {
  QUALITY_RUBRIC,
  analyzeDuplicates,
  auditItemQuality,
  filterEligibleCandidates,
} from './dedupAndQuality.js'
import {
  clearSavedJiufenIndex,
  loadSavedJiufenIndex,
  parseJiufenPastedText,
  saveJiufenIndex,
} from './jiufenParser.js'
import {
  REQUIRED_DOMAINS,
  TARGET_CURATED_SETS,
  buildCuratedSets,
  replaceSetSlot,
} from './setBuilder.js'

const TABS = [
  { id: 'paste', label: '粘贴清洗' },
  { id: 'dedup', label: '去重与版本关系' },
  { id: 'quality', label: '质量审计' },
  { id: 'builder', label: '20 套精选组卷' },
]

const SUBJECT_LABELS = {
  reading: '阅读',
  listening: '听力',
  writing: '写作',
  unknown: '未识别',
}

const RUBRIC_LABELS = {
  answerAccuracyAndEvidence: '答案准确与定位证据',
  structureAuthenticity: '题型与结构仿真度',
  materialNaturalness: '语篇/音频自然度',
  materialCompleteness: '材料完整度',
  distractorQuality: '干扰项质量',
  difficultyDiscrimination: '难度区分度',
  sourceTraceability: '来源可追溯性',
}

const KNOCKOUT_LABELS = {
  'unverifiable-answers': '答案不可核验',
  'missing-required-visual': '缺少必需图表',
  'audio-question-mismatch': '音频与题目不匹配',
  'ambiguous-answers': '答案存在歧义',
  'severely-incomplete-passage': '原文严重残缺',
  'insufficient-question-count': '题量不足',
  'unclear-source-rights': '来源与版权不清',
  'missing-full-content': '缺少完整原文/音频/题目与答案',
  'missing-rubric-scores': '缺少百分制分项评分',
}

const RELATION_LABELS = {
  'exact-duplicate': '精确重复（可合并）',
  'same-passage-diff-questions': '同文异题（不可合并）',
  'same-topic-diff-passage': '同主题不同文章（不可合并）',
  'different-version': 'V1/V2/V3 不同版本（保留版本族）',
  uncertain: '待人工复核（不自动合并）',
}

const PRIVACY_NOTICE = '导入的个人练习记录仅存于本机浏览器存储，绝不提交到代码仓库。'

function formatPercent(value) {
  return value == null ? '—' : `${value}%`
}

function formatPart(item) {
  if (item.part == null) return '—'
  if (item.subject === 'reading') return `P${item.part}`
  if (item.subject === 'listening') return `Part ${item.part}`
  if (item.subject === 'writing') return `Task ${item.part}`
  return `P${item.part}`
}

function formatPracticed(practiced) {
  if (practiced === true) return '已做'
  if (practiced === false) return '未做'
  return '未知'
}

function tierBadgeTone(tier) {
  if (tier === 'A') return 'success'
  if (tier === 'targeted') return 'info'
  if (tier === 'rejected') return 'danger'
  if (tier === 'excluded') return 'warning'
  return 'neutral'
}

export function JiufenIndexPage({
  initialEntries = null,
  initialPool = [],
  initialTab = 'paste',
} = {}) {
  const [activeTab, setActiveTab] = useState(initialTab)
  const [rawText, setRawText] = useState('')
  const [defaultSubject, setDefaultSubject] = useState('unknown')
  const [saveMessage, setSaveMessage] = useState('')

  const [parseResult, setParseResult] = useState(() => {
    if (Array.isArray(initialEntries)) {
      return {
        entries: initialEntries,
        duplicatesSkipped: 0,
        truncatedTail: null,
        warnings: [],
      }
    }
    const saved = loadSavedJiufenIndex()
    if (saved) {
      return {
        entries: saved.entries,
        duplicatesSkipped: saved.duplicatesSkipped || 0,
        truncatedTail: saved.truncatedTail ?? null,
        warnings: saved.warnings || [],
      }
    }
    return {
      entries: [],
      duplicatesSkipped: 0,
      truncatedTail: null,
      warnings: [],
    }
  })

  // Dedup filter toggles
  const [excludeJijing, setExcludeJijing] = useState(true)
  const [excludeRecall, setExcludeRecall] = useState(true)
  const [excludeDuplicates, setExcludeDuplicates] = useState(true)
  const [preferUnseen, setPreferUnseen] = useState(true)

  // Combine parsed index entries + any injected full-content pool
  const allItems = useMemo(() => {
    const map = new Map()
    for (const item of parseResult.entries) {
      map.set(item.id, item)
    }
    for (const item of Array.isArray(initialPool) ? initialPool : []) {
      map.set(item.id, item)
    }
    return [...map.values()]
  }, [parseResult.entries, initialPool])

  // Dedup & eligibility analysis
  const dedupAnalysis = useMemo(() => analyzeDuplicates(allItems), [allItems])
  const filteredCandidates = useMemo(
    () => filterEligibleCandidates(allItems, { excludeJijing, excludeRecall, excludeDuplicates, preferUnseen }),
    [allItems, excludeJijing, excludeRecall, excludeDuplicates, preferUnseen],
  )

  // Quality audit results
  const auditedItems = useMemo(
    () => allItems.map(item => ({ item, audit: auditItemQuality(item) })),
    [allItems],
  )

  const qualityCounts = useMemo(() => {
    const counts = { unassessed: 0, A: 0, targeted: 0, excluded: 0, rejected: 0 }
    for (const { audit } of auditedItems) {
      if (Object.hasOwn(counts, audit.tier)) counts[audit.tier] += 1
    }
    return counts
  }, [auditedItems])

  // Curated set builder state
  const buildOutput = useMemo(
    () => buildCuratedSets(allItems, { targetCount: TARGET_CURATED_SETS }),
    [allItems],
  )

  const [overrideSets, setOverrideSets] = useState(null)
  const activeSets = overrideSets ?? buildOutput.sets

  const [replaceSetId, setReplaceSetId] = useState('')
  const [replaceSubject, setReplaceSubject] = useState('reading')
  const [replaceSlotIdx, setReplaceSlotIdx] = useState(0)
  const [replacementItemId, setReplacementItemId] = useState('')
  const [replaceAuditResult, setReplaceAuditResult] = useState(null)

  const selectedSet = activeSets.find(s => s.id === replaceSetId) || activeSets[0] || null
  const maxSlotsForSubject = replaceSubject === 'reading' ? 3 : replaceSubject === 'listening' ? 4 : 2

  const handleParse = () => {
    const parsed = parseJiufenPastedText(rawText, { defaultSubject })
    setParseResult(parsed)
    setOverrideSets(null)
    setReplaceAuditResult(null)
    setSaveMessage('')
  }

  const handleSaveLocal = () => {
    const ok = saveJiufenIndex(parseResult)
    setSaveMessage(ok ? `已保存 ${parseResult.entries.length} 条索引到本机浏览器存储。` : '本机存储写入失败，请检查浏览器存储权限。')
  }

  const handleClearLocal = () => {
    clearSavedJiufenIndex()
    setRawText('')
    setParseResult({ entries: [], duplicatesSkipped: 0, truncatedTail: null, warnings: [] })
    setOverrideSets(null)
    setReplaceAuditResult(null)
    setSaveMessage('已清空本机保存的九分索引。')
  }

  const handleRunSlotReplace = () => {
    if (!selectedSet) return
    const replacement = allItems.find(item => item.id === replacementItemId)
    if (!replacement) {
      setReplaceAuditResult({
        valid: false,
        questionCount: 0,
        duplicateRate: 0,
        versionCollision: false,
        completenessIssues: ['请先选择要替换进入槽位的候选材料。'],
      })
      return
    }
    const result = replaceSetSlot(
      selectedSet,
      { subject: replaceSubject, slotIndex: Number(replaceSlotIdx), replacement },
      activeSets,
    )
    setReplaceAuditResult(result.audit)
    if (result.audit.valid) {
      setOverrideSets(activeSets.map(s => (s.id === selectedSet.id ? result.set : s)))
    }
  }

  const exactDuplicateGroups = dedupAnalysis.groups.filter(g => g.relation === 'exact-duplicate')
  const nonExactGroups = dedupAnalysis.groups.filter(g => g.relation !== 'exact-duplicate')

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="JIUFEN INDEX & CURATION"
        title="九分索引清洗 · 质量审计 · 20 套精选组卷"
        description="粘贴清洗九分题库标题索引、识别 V1/V2/V3 版本族、执行百分制质量审计，并在完整 A 档素材满足条件时组建独立于剑桥 11–14 的 20 套精选模考。"
      />

      <Notice tone="info" title="本地隐私保护说明">
        {PRIVACY_NOTICE}
      </Notice>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="九分索引工作区标签页">
        {TABS.map(tab => {
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl border px-4 py-2 text-xs font-bold transition ${
                isActive
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-border-soft bg-surface text-fg-muted hover:border-border-strong hover:text-fg'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {activeTab === 'paste' && (
        <div className="space-y-4" role="tabpanel" aria-label="粘贴清洗">
          <Panel>
            <SectionTitle
              title="粘贴九分题库列表"
              hint="支持多行折行、表格粘贴与重复粘贴去重；缺失正确率严格保留为 —（null），绝不补 0。"
            />
            <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
              <Field label="原始题库列表文本">
                <TextArea
                  rows={6}
                  aria-label="粘贴九分题库文本"
                  placeholder="例如：P1 The History of Glass 玻璃的历史 (V1) 高频 平均正确率 72% 未做"
                  value={rawText}
                  onChange={e => setRawText(e.target.value)}
                />
              </Field>
              <div className="space-y-3">
                <Field label="默认科目（文本未标注时使用）">
                  <Select
                    aria-label="默认科目"
                    value={defaultSubject}
                    onChange={e => setDefaultSubject(e.target.value)}
                  >
                    <option value="unknown">自动识别</option>
                    <option value="reading">阅读 Reading</option>
                    <option value="listening">听力 Listening</option>
                    <option value="writing">写作 Writing</option>
                  </Select>
                </Field>
                <div className="flex flex-col gap-2">
                  <Button onClick={handleParse}>清洗并预览</Button>
                  <Button variant="subtle" onClick={handleSaveLocal} disabled={parseResult.entries.length === 0}>
                    保存到本机
                  </Button>
                  <Button variant="ghost" onClick={handleClearLocal}>
                    清空本机索引
                  </Button>
                </div>
              </div>
            </div>

            {saveMessage && (
              <div className="mt-3" role="status">
                <Notice tone="success">{saveMessage}</Notice>
              </div>
            )}

            {(parseResult.truncatedTail || parseResult.warnings.length > 0) && (
              <div className="mt-3 space-y-2">
                <Notice tone="warning" title="截断与清洗提示">
                  <ul className="list-disc space-y-1 pl-4">
                    {parseResult.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </Notice>
              </div>
            )}
          </Panel>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="已清洗条目" value={parseResult.entries.length} />
            <StatTile label="跳过重复行" value={parseResult.duplicatesSkipped} tone="info" />
            <StatTile label="含机经/回忆标记" value={parseResult.entries.filter(e => e.isJijing).length} tone="danger" />
            <StatTile label="末行截断告警" value={parseResult.truncatedTail ? '有' : '无'} tone={parseResult.truncatedTail ? 'danger' : 'success'} />
          </div>

          <Panel>
            <SectionTitle title="清洗结果预览" hint={`共 ${parseResult.entries.length} 条`} />
            {parseResult.entries.length === 0 ? (
              <EmptyState icon="≡" title="暂无已清洗的索引条目">
                在上方粘贴题库列表后点击“清洗并预览”，即可核对中英文标题、Part、版本号与正确率字段。
              </EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-soft text-fg-faint">
                      <th className="py-2 pr-3 font-semibold">英文标题</th>
                      <th className="py-2 pr-3 font-semibold">中文标题</th>
                      <th className="py-2 pr-3 font-semibold">科目 / Part</th>
                      <th className="py-2 pr-3 font-semibold">版本</th>
                      <th className="py-2 pr-3 font-semibold">标签</th>
                      <th className="py-2 pr-3 font-semibold">平均正确率</th>
                      <th className="py-2 pr-3 font-semibold">我的正确率</th>
                      <th className="py-2 font-semibold">练习状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-soft">
                    {parseResult.entries.map(entry => (
                      <tr key={entry.id} className="align-top">
                        <td className="py-2.5 pr-3 font-medium text-fg">{entry.titleEn || '—'}</td>
                        <td className="py-2.5 pr-3 text-fg-muted">{entry.titleZh || '—'}</td>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-fg-muted">
                          {SUBJECT_LABELS[entry.subject] || entry.subject} · {formatPart(entry)}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          {entry.version ? <Badge tone="accent">{entry.version}</Badge> : '—'}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex flex-wrap gap-1">
                            {entry.isJijing && <Badge tone="warning">机经/回忆</Badge>}
                            {entry.highFreq && <Badge tone="info">{typeof entry.highFreq === 'string' ? entry.highFreq : '高频'}</Badge>}
                            {entry.truncated && <Badge tone="danger">疑似截断</Badge>}
                            {!entry.isJijing && !entry.highFreq && !entry.truncated && <span className="text-fg-faint">—</span>}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-fg">{formatPercent(entry.avgAccuracy)}</td>
                        <td className="py-2.5 pr-3 font-mono text-fg">{formatPercent(entry.userAccuracy)}</td>
                        <td className="py-2.5 whitespace-nowrap text-fg-muted">{formatPracticed(entry.practiced)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}

      {activeTab === 'dedup' && (
        <div className="space-y-4" role="tabpanel" aria-label="去重与版本关系">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label="精确重复组" value={exactDuplicateGroups.length} tone="warning" />
            <StatTile label="V1/V2/V3 版本族" value={dedupAnalysis.versionFamilies.length} tone="accent" />
            <StatTile label="同主题/同文异题/待复核" value={nonExactGroups.length} tone="info" />
            <StatTile label="筛选后候选数" value={filteredCandidates.length} tone="success" />
          </div>

          <Panel>
            <SectionTitle title="候选筛选规则" hint="V1/V2/V3 版本族绝不合并，优先排列未做题目。" />
            <div className="flex flex-wrap gap-4 text-xs text-fg">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={excludeJijing} onChange={e => setExcludeJijing(e.target.checked)} />
                排除机经
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={excludeRecall} onChange={e => setExcludeRecall(e.target.checked)} />
                排除回忆版（Recall）
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={excludeDuplicates} onChange={e => setExcludeDuplicates(e.target.checked)} />
                排除精确重复项
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={preferUnseen} onChange={e => setPreferUnseen(e.target.checked)} />
                优先未做题
              </label>
            </div>
          </Panel>

          <Panel>
            <SectionTitle title="V1 / V2 / V3 版本族（严禁合并）" hint="保留 versionGroup，防止同套或相邻套题重复相同主题。" />
            {dedupAnalysis.versionFamilies.length === 0 ? (
              <p className="text-xs text-fg-muted">当前未检测到 V1/V2/V3 多版本族。</p>
            ) : (
              <div className="space-y-2.5">
                {dedupAnalysis.versionFamilies.map(family => (
                  <div key={family.versionGroup} className="rounded-xl border border-border-soft bg-surface-mid p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-fg">{family.baseTitle}</span>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone="accent">versionGroup: {family.versionGroup}</Badge>
                        {family.versions.map(v => (
                          <Badge key={v} tone="info">{v}</Badge>
                        ))}
                        <Badge tone="warning">禁止合并</Badge>
                      </div>
                    </div>
                    <p className="mt-1.5 text-[11px] text-fg-muted">
                      包含 {family.members.length} 个版本变体：{family.members.map(m => `${m.titleEn || m.rawTitle}${m.version ? ` (${m.version})` : ''}`).join(' / ')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle title="精确重复组（可合并）" hint="多信号确认内容或标题高度一致且无冲突。" />
            {exactDuplicateGroups.length === 0 ? (
              <p className="text-xs text-fg-muted">未检测到可合并的精确重复组。</p>
            ) : (
              <div className="space-y-2.5">
                {exactDuplicateGroups.map(group => (
                  <div key={group.groupId} className="rounded-xl border border-border-soft bg-surface-mid p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-fg">{RELATION_LABELS[group.relation]}</span>
                      <Badge tone="success">保留代表：{group.canonicalId}</Badge>
                    </div>
                    <p className="mt-1 text-fg-muted">
                      成员：{group.members.map(m => m.titleEn || m.rawTitle || m.id).join(' ｜ ')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle title="同文异题 / 同主题不同文章 / 待复核" hint="以下关系默认禁止自动合并。" />
            {nonExactGroups.length === 0 ? (
              <p className="text-xs text-fg-muted">未检测到同主题、同文异题或待复核冲突。</p>
            ) : (
              <div className="space-y-2.5">
                {nonExactGroups.map(group => (
                  <div key={group.groupId} className="rounded-xl border border-border-soft bg-surface-mid p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-fg">{RELATION_LABELS[group.relation] || group.relation}</span>
                      <Badge tone="warning">不自动合并</Badge>
                    </div>
                    <p className="mt-1 text-fg-muted">
                      涉及条目：{group.members.map(m => m.titleEn || m.rawTitle || m.id).join(' ｜ ')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {activeTab === 'quality' && (
        <div className="space-y-4" role="tabpanel" aria-label="质量审计">
          <Notice tone="warning" title="诚实性原则">
            仅有标题、高频标签或平均正确率的条目无法核验原文、音频、题目与答案，一律标记为「未评估」且不打分；任何硬门槛缺陷优先于百分制得分直接淘汰。
          </Notice>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <StatTile label="未评估（仅标题）" value={qualityCounts.unassessed} tone="info" />
            <StatTile label="A 档精选 (≥85)" value={qualityCounts.A} tone="success" />
            <StatTile label="专项训练 (70–84)" value={qualityCounts.targeted} tone="accent" />
            <StatTile label="不入正式模拟 (<70)" value={qualityCounts.excluded} />
            <StatTile label="硬门槛淘汰" value={qualityCounts.rejected} tone="danger" />
          </div>

          <Panel>
            <SectionTitle title="逐项审计明细" hint={`共 ${auditedItems.length} 项`} />
            {auditedItems.length === 0 ? (
              <EmptyState icon="✓" title="尚无可审计条目">
                请先在「粘贴清洗」导入标题索引，或载入包含完整原文/音频/题目与答案的候选素材。
              </EmptyState>
            ) : (
              <div className="space-y-3">
                {auditedItems.map(({ item, audit }) => (
                  <div key={item.id} className="rounded-xl border border-border-soft bg-surface-mid p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-fg">{item.titleEn || item.rawTitle || item.titleZh || item.id}</span>
                        {item.titleZh && item.titleEn && <span className="ml-2 text-fg-muted">{item.titleZh}</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={tierBadgeTone(audit.tier)}>{audit.tierLabel}</Badge>
                        <Badge tone="neutral">
                          {audit.qualityScore == null ? '得分：—' : `${audit.qualityScore} / 100`}
                        </Badge>
                      </div>
                    </div>

                    <p className="mt-1.5 text-fg-muted">{audit.reason}</p>

                    {audit.knockouts.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {audit.knockouts.map(code => (
                          <Badge key={code} tone={audit.tier === 'unassessed' ? 'warning' : 'danger'}>
                            {KNOCKOUT_LABELS[code] || code}
                          </Badge>
                        ))}
                      </div>
                    )}

                    {audit.breakdown && (
                      <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-border-soft pt-2.5 sm:grid-cols-4">
                        {Object.entries(QUALITY_RUBRIC).map(([key, maxScore]) => (
                          <div key={key} className="rounded-lg bg-surface px-2.5 py-1.5">
                            <p className="text-[10px] text-fg-faint">{RUBRIC_LABELS[key] || key}</p>
                            <p className="font-mono font-bold text-fg">
                              {audit.breakdown[key]} / {maxScore}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {activeTab === 'builder' && (
        <div className="space-y-4" role="tabpanel" aria-label="20 套精选组卷">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile
              label="已完成 A 档套题"
              value={`${activeSets.length} / ${buildOutput.targetCount}`}
              tone={activeSets.length === buildOutput.targetCount ? 'success' : 'accent'}
              hint="独立于剑桥 11–14 的 16 套真题"
            />
            <StatTile label="A 档可用素材" value={buildOutput.auditSummary.eligibleTierACount} tone="info" />
            <StatTile label="尚缺阅读篇数" value={buildOutput.gaps.readingPassagesNeeded} tone="danger" />
            <StatTile label="尚缺听力部分数" value={buildOutput.gaps.listeningPartsNeeded} tone="danger" />
          </div>

          {buildOutput.gaps.setsRemaining > 0 && (
            <Notice tone="warning" title={`真实缺口报告：尚缺 ${buildOutput.gaps.setsRemaining} 套（绝不凑数或虚构）`}>
              <p>
                当前合格完整素材仅能组成 <strong>{buildOutput.completedCount} / {buildOutput.targetCount}</strong> 套。还需补充：
                阅读 <strong>{buildOutput.gaps.readingPassagesNeeded}</strong> 篇
                （P1 缺 {buildOutput.gaps.readingByPartNeeded[1]}、P2 缺 {buildOutput.gaps.readingByPartNeeded[2]}、P3 缺 {buildOutput.gaps.readingByPartNeeded[3]}），
                听力 <strong>{buildOutput.gaps.listeningPartsNeeded}</strong> 部分
                （Part 1 缺 {buildOutput.gaps.listeningByPartNeeded[1]}、Part 2 缺 {buildOutput.gaps.listeningByPartNeeded[2]}、Part 3 缺 {buildOutput.gaps.listeningByPartNeeded[3]}、Part 4 缺 {buildOutput.gaps.listeningByPartNeeded[4]}），
                写作 <strong>{buildOutput.gaps.writingTasksNeeded}</strong> 题
                （Task 1 缺 {buildOutput.gaps.writingByTaskNeeded[1]}、Task 2 缺 {buildOutput.gaps.writingByTaskNeeded[2]}）。
              </p>
              {buildOutput.gaps.missingDomains.length > 0 && (
                <p className="mt-1">
                  尚未覆盖的主题领域：{buildOutput.gaps.missingDomains.join('、')}。
                </p>
              )}
            </Notice>
          )}

          <Panel>
            <SectionTitle
              title="主题领域覆盖（10 大必选领域）"
              hint={`已覆盖 ${buildOutput.auditSummary.domainsCoveredCount} / ${REQUIRED_DOMAINS.length}`}
            />
            <div className="flex flex-wrap gap-2">
              {REQUIRED_DOMAINS.map(domain => (
                <Badge key={domain} tone={buildOutput.domainCoverage[domain] > 0 ? 'success' : 'neutral'}>
                  {domain}: {buildOutput.domainCoverage[domain]}
                </Badge>
              ))}
            </div>
          </Panel>

          {activeSets.length === 0 ? (
            <EmptyState icon="0/20" title="当前尚无满足完整 A 档标准的成品套题">
              仅凭标题索引无法组卷。每套需包含 3 篇 A 档阅读（共 40 题）、4 部分 A 档听力（共 40 题）以及写作 Task 1 与 Task 2。
            </EmptyState>
          ) : (
            <>
              <Panel>
                <SectionTitle
                  title="单槽位替换与实时审计"
                  hint="替换单篇阅读、单部分听力或单个写作任务后，立即校验总题数、重复率与相邻版本族碰撞。"
                />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <Field label="目标套题">
                    <Select
                      aria-label="目标套题"
                      value={selectedSet?.id || ''}
                      onChange={e => setReplaceSetId(e.target.value)}
                    >
                      {activeSets.map(s => (
                        <option key={s.id} value={s.id}>{s.title}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="科目">
                    <Select
                      aria-label="替换科目"
                      value={replaceSubject}
                      onChange={e => {
                        setReplaceSubject(e.target.value)
                        setReplaceSlotIdx(0)
                      }}
                    >
                      <option value="reading">阅读 Reading</option>
                      <option value="listening">听力 Listening</option>
                      <option value="writing">写作 Writing</option>
                    </Select>
                  </Field>
                  <Field label="槽位">
                    <Select
                      aria-label="替换槽位"
                      value={replaceSlotIdx}
                      onChange={e => setReplaceSlotIdx(Number(e.target.value))}
                    >
                      {Array.from({ length: maxSlotsForSubject }, (_, i) => (
                        <option key={i} value={i}>
                          {replaceSubject === 'reading' ? `P${i + 1}` : replaceSubject === 'listening' ? `Part ${i + 1}` : `Task ${i + 1}`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="替换候选材料">
                    <Select
                      aria-label="替换候选材料"
                      value={replacementItemId}
                      onChange={e => setReplacementItemId(e.target.value)}
                    >
                      <option value="">请选择候选材料</option>
                      {allItems.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.titleEn || item.rawTitle || item.id} ({SUBJECT_LABELS[item.subject] || item.subject} {formatPart(item)})
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex items-end">
                    <Button className="w-full" onClick={handleRunSlotReplace}>
                      执行替换并审计
                    </Button>
                  </div>
                </div>

                {replaceAuditResult && (
                  <div className="mt-3" role="status">
                    <Notice
                      tone={replaceAuditResult.valid ? 'success' : 'danger'}
                      title={replaceAuditResult.valid ? '槽位替换审计通过' : '槽位替换审计未通过（已拦截）'}
                    >
                      <p>
                        题数/任务数：{replaceAuditResult.questionCount} · 重复率：{(replaceAuditResult.duplicateRate * 100).toFixed(1)}% · 版本碰撞：{replaceAuditResult.versionCollision ? '是' : '否'}
                      </p>
                      {replaceAuditResult.completenessIssues.length > 0 && (
                        <ul className="mt-1 list-disc pl-4">
                          {replaceAuditResult.completenessIssues.map((issue, idx) => (
                            <li key={idx}>{issue}</li>
                          ))}
                        </ul>
                      )}
                    </Notice>
                  </div>
                )}
              </Panel>

              <Panel>
                <SectionTitle title={`已组建套题清单（${activeSets.length} 套）`} />
                <div className="space-y-3">
                  {activeSets.map(set => (
                    <div key={set.id} className="rounded-xl border border-border-soft bg-surface-mid p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-fg">{set.title}</span>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge tone="success">阅读 {set.readingQuestionCount} 题</Badge>
                          <Badge tone="info">听力 {set.listeningQuestionCount} 题</Badge>
                          <Badge tone="accent">写作 {set.writing.length} 题</Badge>
                          <Badge tone="neutral">均分 {set.averageQualityScore}</Badge>
                        </div>
                      </div>
                      <p className="mt-1.5 text-fg-muted">
                        阅读：{set.reading.map(r => `${r.titleEn || r.id} (${r.questionCount}Q)`).join(' / ')}
                      </p>
                      <p className="mt-1 text-fg-muted">
                        听力：{set.listening.map(l => `${l.titleEn || l.id} [${l.accent || '—'}]`).join(' / ')}
                      </p>
                      <p className="mt-1 text-fg-muted">
                        写作：{set.writing.map(w => w.titleEn || w.id).join(' / ')}
                      </p>
                    </div>
                  ))}
                </div>
              </Panel>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default JiufenIndexPage
