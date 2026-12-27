import { useEffect, useMemo, useRef, useState } from 'react'
import BulkReview from '../components/BulkReview.jsx'
import {
  Badge,
  Button,
  EmptyState,
  Notice,
  PageHeader,
  Panel,
  SectionTitle,
  Select,
  StatTile,
  TextArea,
} from '../components/ui.jsx'
import { useIelts } from '../context/IeltsContext.jsx'
import { downloadTextFile } from '../download.js'
import { reviewTerms } from '../domain/bulkReview.js'
import { computeBehavioralAnalytics } from './examRecord.js'
import {
  buildAiReviewPrompt,
  exportSnapshotJson,
  exportSnapshotMarkdown,
} from './aiReviewPrompt.js'

const SUBJECT_LABELS = Object.freeze({
  reading: '阅读',
  listening: '听力',
  writing: '写作',
  full: '全科模考',
})

const TIER_TONES = Object.freeze({
  S: 'success',
  A: 'info',
  B: 'accent',
  sample: 'neutral',
})

const QUALITY_LABELS = Object.freeze({
  verified: '已核验',
  sample: '样卷',
  unverified: '待核验',
})

const ENVIRONMENT_LABELS = Object.freeze({
  native: '原生考试',
  companion: '伴随计时',
})

const MODE_LABELS = Object.freeze({
  strict: '严格模考',
  practice: '练习模式',
})

const VARIANT_LABELS = Object.freeze({
  full: '完整 AI 复盘',
  compact: '精简 AI 复盘',
  subject: '当前科目 AI 复盘',
  section: '当前分段 AI 复盘',
  'wrong-only': '仅错题 AI 复盘',
})

function formatClock(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '未采集'
  const totalSeconds = Math.round(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function formatDelta(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '未采集'
  const sign = ms > 0 ? '+' : ms < 0 ? '-' : ''
  return `${sign}${formatClock(Math.abs(ms))}`
}

function formatMetric(value, suffix = '') {
  if (value === null || value === undefined || Number.isNaN(value)) return '未采集'
  return `${value}${suffix}`
}

function safeFilename(base, ext) {
  const cleaned = String(base || 'exam-review')
    .trim()
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return `${cleaned || 'exam-review'}.${ext}`
}

function summarizeSubjectScores(snapshot) {
  if (!snapshot) return []
  const subjects = ['reading', 'listening', 'writing']
  const rows = []
  for (const subj of subjects) {
    if (subj === 'writing') {
      const tasks = Array.isArray(snapshot.writingTasks) ? snapshot.writingTasks : []
      if (tasks.length === 0 && snapshot.subject !== 'writing') continue
      const words = tasks.reduce((sum, t) => sum + (typeof t.wordCount === 'number' ? t.wordCount : 0), 0)
      const hasWords = tasks.some(t => typeof t.wordCount === 'number')
      rows.push({
        subject: 'writing',
        label: '写作',
        detail: tasks.length > 0 ? `${tasks.length} 篇 · ${hasWords ? `${words} 词` : '词数未采集'}` : '未采集',
      })
      continue
    }
    const items = (snapshot.items || []).filter(it => (it.subject || snapshot.subject) === subj)
    const sections = (snapshot.sectionTimings || []).filter(s => (s.subject || snapshot.subject) === subj)
    if (items.length === 0 && sections.length === 0 && snapshot.subject !== subj) continue

    let correct = null
    let total = null
    if (items.length > 0) {
      total = items.length
      if (items.every(it => typeof it.correct === 'boolean')) {
        correct = items.filter(it => it.correct === true).length
      }
    } else if (sections.length > 0 && sections.some(s => typeof s.total === 'number')) {
      total = sections.reduce((sum, s) => sum + (typeof s.total === 'number' ? s.total : 0), 0)
      if (sections.every(s => typeof s.correct === 'number')) {
        correct = sections.reduce((sum, s) => sum + s.correct, 0)
      }
    } else if (snapshot.subject === subj) {
      correct = snapshot.summary?.correctCount ?? null
      total = snapshot.summary?.totalQuestions ?? null
    }

    rows.push({
      subject: subj,
      label: SUBJECT_LABELS[subj],
      detail: correct !== null && total !== null
        ? `${correct}/${total}（${total > 0 ? ((correct / total) * 100).toFixed(1) : '0.0'}%）`
        : '未采集',
    })
  }
  return rows
}

function BulkImportObserver({ attemptId, importModule, onImportReview }) {
  const { allRecords } = useIelts()
  const seenIdsRef = useRef(null)

  useEffect(() => {
    const matching = allRecords.filter(r => r.metadata?.attemptId === attemptId)
    const currentIds = new Set(matching.map(r => r.id))
    if (seenIdsRef.current === null) {
      seenIdsRef.current = currentIds
      return
    }
    const added = matching.filter(r => !seenIdsRef.current.has(r.id))
    seenIdsRef.current = currentIds
    if (added.length > 0 && typeof onImportReview === 'function') {
      const terms = reviewTerms(added)
      onImportReview(attemptId, {
        id: `import:${attemptId}:${importModule}:${added.map(r => r.id).sort().join('|')}`,
        module: importModule,
        source: added[0]?.source || null,
        importedAt: Date.now(),
        count: added.length,
        termCount: terms.length,
        recordIds: added.map(r => r.id),
      })
    }
  }, [allRecords, attemptId, importModule, onImportReview])

  return <BulkReview module={importModule} attemptId={attemptId} compact />
}

/**
 * Post-exam review hub: score summary, behavioral analytics, multi-variant
 * AI prompt export (zero auto network requests), reflection & Markdown import.
 */
export default function ExamReviewHub({
  snapshot,
  history = [],
  onUpdateReflection,
  onImportReview,
  onAddToWeakPractice,
  onRetake,
  onBack,
}) {
  const availableSubjects = useMemo(() => {
    if (!snapshot) return ['reading']
    if (snapshot.subject !== 'full') return [snapshot.subject]
    const found = new Set()
    for (const s of snapshot.sectionTimings || []) {
      if (s.subject) found.add(s.subject)
    }
    for (const it of snapshot.items || []) {
      if (it.subject) found.add(it.subject)
    }
    if ((snapshot.writingTasks || []).length > 0) found.add('writing')
    return found.size > 0 ? [...found] : ['reading', 'listening', 'writing']
  }, [snapshot])

  const [activeSubject, setActiveSubject] = useState(() => availableSubjects[0] || 'reading')
  const [activeSectionKey, setActiveSectionKey] = useState(() => {
    const first = snapshot?.sectionTimings?.[0]
    return first ? `${first.subject || snapshot?.subject || 'sec'}:${first.index}` : ''
  })
  const [previewVariant, setPreviewVariant] = useState('full')
  const [copyStatus, setCopyStatus] = useState('')
  const [reflection, setReflection] = useState(() => snapshot?.reflection || '')
  const [reflectionStatus, setReflectionStatus] = useState('')
  const [actionStatus, setActionStatus] = useState('')
  const [importModule, setImportModule] = useState(() => (
    snapshot?.subject === 'listening' ? 'listening' : 'reading'
  ))

  useEffect(() => {
    if (!snapshot) return
    setReflection(snapshot.reflection || '')
    setReflectionStatus('')
    setCopyStatus('')
    setActionStatus('')
    setActiveSubject(availableSubjects[0] || 'reading')
    const first = snapshot.sectionTimings?.[0]
    setActiveSectionKey(first ? `${first.subject || snapshot.subject || 'sec'}:${first.index}` : '')
    setImportModule(snapshot.subject === 'listening' ? 'listening' : 'reading')
  }, [snapshot?.attemptId]) // eslint-disable-line react-hooks/exhaustive-deps

  const snapshotWithLiveReflection = useMemo(() => {
    if (!snapshot) return null
    if (reflection === (snapshot.reflection || '')) return snapshot
    return { ...snapshot, reflection }
  }, [snapshot, reflection])

  const analytics = useMemo(
    () => (snapshot ? computeBehavioralAnalytics(snapshot, history) : null),
    [snapshot, history],
  )

  const selectedSection = useMemo(() => {
    if (!analytics?.sectionTimings?.length) return null
    return analytics.sectionTimings.find(
      sec => `${sec.subject || snapshot?.subject || 'sec'}:${sec.index}` === activeSectionKey,
    ) || analytics.sectionTimings[0]
  }, [analytics, activeSectionKey, snapshot?.subject])

  const subjectScores = useMemo(
    () => summarizeSubjectScores(snapshot),
    [snapshot],
  )

  const activePromptText = useMemo(() => {
    if (!snapshotWithLiveReflection) return ''
    return buildAiReviewPrompt(snapshotWithLiveReflection, {
      variant: previewVariant,
      subject: previewVariant === 'subject'
        ? activeSubject
        : (previewVariant === 'section' ? (selectedSection?.subject || activeSubject) : null),
      sectionIndex: previewVariant === 'section' ? (selectedSection?.index ?? 0) : null,
      history,
    })
  }, [snapshotWithLiveReflection, previewVariant, activeSubject, selectedSection, history])

  if (!snapshot || !analytics) {
    return (
      <Panel>
        <EmptyState
          title="暂无可复盘的考试记录"
          action={onBack ? <Button onClick={onBack}>返回考试列表</Button> : null}
        >
          完成一次模考或伴随计时交卷后，这里会展示成绩、行为分析与一键 AI 复盘工具。
        </EmptyState>
      </Panel>
    )
  }

  async function copyPrompt(variant) {
    setPreviewVariant(variant)
    const text = buildAiReviewPrompt(snapshotWithLiveReflection, {
      variant,
      subject: variant === 'subject'
        ? activeSubject
        : (variant === 'section' ? (selectedSection?.subject || activeSubject) : null),
      sectionIndex: variant === 'section' ? (selectedSection?.index ?? 0) : null,
      history,
    })
    const label = VARIANT_LABELS[variant] || 'AI 复盘'
    try {
      const bridge = typeof window !== 'undefined' ? window.webkit?.messageHandlers?.bank : null
      if (bridge) {
        const res = await bridge.postMessage({ op: 'copyTitle', text })
        if (res !== 'ok') throw new Error('native-copy-failed')
      } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        throw new Error('clipboard-unavailable')
      }
      setCopyStatus(`已复制「${label}」（${text.length} 字符）。请粘贴到你的 AI 对话窗口，再把回复贴到下方导入。`)
    } catch {
      setCopyStatus(`复制失败（${label}），请展开下方预览手动全选复制。`)
    }
  }

  function handleExportMarkdown() {
    const md = exportSnapshotMarkdown(snapshotWithLiveReflection, analytics)
    downloadTextFile(
      safeFilename(`${snapshot.setCode || snapshot.title || snapshot.attemptId}-review`, 'md'),
      md,
      'text/markdown;charset=utf-8',
    )
    setCopyStatus('已导出 Markdown 复盘报告。')
  }

  function handleExportJson() {
    const json = exportSnapshotJson(snapshotWithLiveReflection)
    downloadTextFile(
      safeFilename(`${snapshot.setCode || snapshot.title || snapshot.attemptId}-snapshot`, 'json'),
      json,
      'application/json;charset=utf-8',
    )
    setCopyStatus('已导出脱敏 JSON 考试快照。')
  }

  function handleSaveReflection() {
    onUpdateReflection?.(snapshot.attemptId, reflection)
    setReflectionStatus('已保存个人反思（未改动原始交卷记录）。')
  }

  function handleAddWeakPractice() {
    const weakItems = (snapshot.items || []).filter(
      it => it.correct === false || it.unanswered === true || it.flagged === true,
    )
    onAddToWeakPractice?.({
      attemptId: snapshot.attemptId,
      snapshot,
      analytics,
      weakItems,
    })
    setActionStatus(`已加入专项复习（共 ${weakItems.length} 道错题/空题/标星题）。`)
  }

  const summary = snapshot.summary || {}
  const scoreDisplay = summary.correctCount !== null && summary.totalQuestions !== null
    ? `${summary.correctCount} / ${summary.totalQuestions}`
    : '未采集'
  const accuracyHint = summary.correctCount !== null && summary.totalQuestions > 0
    ? `正确率 ${((summary.correctCount / summary.totalQuestions) * 100).toFixed(1)}%`
    : '当前记录未包含完整题级判分'

  const hasSections = analytics.sectionTimings.length > 0
  const hasMarks = Array.isArray(snapshot.difficultyMarks) && snapshot.difficultyMarks.length > 0
  const hasWriting = Array.isArray(snapshot.writingTasks) && snapshot.writingTasks.length > 0

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="EXAM REVIEW HUB"
        title={snapshot.title || snapshot.setCode || '考试复盘中心'}
        description={[
          snapshot.source ? `来源：${snapshot.source}` : null,
          snapshot.setCode ? `套题：${snapshot.setCode}` : null,
          `记录 ID：${snapshot.attemptId}`,
        ].filter(Boolean).join(' · ')}
        actions={(
          <>
            {onBack && <Button variant="ghost" onClick={onBack}>返回</Button>}
            {onAddToWeakPractice && (
              <Button variant="subtle" onClick={handleAddWeakPractice}>加入专项复习</Button>
            )}
            {onRetake && (
              <Button onClick={() => onRetake(snapshot)}>重新训练</Button>
            )}
          </>
        )}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="accent">{SUBJECT_LABELS[snapshot.subject] || snapshot.subject}</Badge>
        <Badge tone={TIER_TONES[snapshot.tier] || 'neutral'}>
          分级 {snapshot.tier} · {QUALITY_LABELS[snapshot.qualityStatus] || snapshot.qualityStatus}
        </Badge>
        <Badge tone={snapshot.mode === 'strict' ? 'info' : 'warning'}>
          {MODE_LABELS[snapshot.mode] || snapshot.mode}
        </Badge>
        <Badge tone="neutral">
          {ENVIRONMENT_LABELS[snapshot.environment] || snapshot.environment}
        </Badge>
        {snapshot.interrupted === true && <Badge tone="danger">过程曾中断</Badge>}
      </div>

      {actionStatus && <p className="text-xs font-semibold text-success" role="status">{actionStatus}</p>}

      {snapshot.interrupted === true && (
        <Notice tone="warning" title="本次考试过程存在中断">
          中断可能影响分段用时与节奏基线；如需评估真实考场耐力，建议另安排一次无中断严格计时模考。
        </Notice>
      )}

      {snapshot.environment === 'companion' && (
        <Notice tone="info" title="伴随计时模式数据说明">
          伴随模式下未采集的逐题修改、最后 5 分钟作答或标星记录均如实显示为“未采集”，不会用 0 或默认值替代。
        </Notice>
      )}

      {/* 成绩与核心指标卡 */}
      <Panel>
        <SectionTitle
          title="成绩与总览"
          hint="系统 Band 换算仅按原始分估算，不代表官方成绩；原始交卷快照已锁定不可篡改。"
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile label="本场得分" value={scoreDisplay} hint={accuracyHint} tone="accent" />
          <StatTile
            label="估算 Band"
            value={typeof summary.estimatedBand === 'number' ? summary.estimatedBand.toFixed(1) : '未采集'}
            hint={typeof summary.estimatedBand === 'number' ? '估算，非官方成绩' : '仅整套 37–40 题阅读/听力估算'}
            tone="info"
          />
          <StatTile
            label="实际总用时"
            value={formatClock(snapshot.totalElapsedMs)}
            hint={snapshot.durationMs !== null ? `规定时限 ${formatClock(snapshot.durationMs)}` : '规定时限未采集'}
            tone="success"
          />
          <StatTile
            label="空题 / 标星"
            value={`${formatMetric(analytics.blankCount)} / ${formatMetric(analytics.flaggedCount)}`}
            hint={`暂停 ${formatMetric(analytics.pauseCount, ' 次')} · 累计暂停 ${formatClock(analytics.totalPausedMs)}`}
            tone={analytics.blankCount > 0 ? 'danger' : 'accent'}
          />
        </div>

        {subjectScores.length > 0 && (
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {subjectScores.map(row => (
              <div key={row.subject} className="rounded-xl border border-border-soft bg-surface px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-fg">{row.label}</span>
                <p className="mt-1 text-fg-muted">{row.detail}</p>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* 分段表现与行为分析对比表 */}
      <Panel>
        <SectionTitle
          title="分段用时与行为分析"
          hint={analytics.insufficientHistory
            ? `当前可比历史仅 ${analytics.historyCount} 次（少于 2 次），均值对比需积累更多同科模考后才稳定。`
            : `已对比最近 ${analytics.historyCount} 次同科历史记录。`}
        />

        {hasSections ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border-soft text-fg-faint">
                  <th className="py-2 pr-3 font-semibold">分段</th>
                  <th className="py-2 pr-3 font-semibold">科目</th>
                  <th className="py-2 pr-3 font-semibold">正确率</th>
                  <th className="py-2 pr-3 font-semibold">本次用时</th>
                  <th className="py-2 pr-3 font-semibold">近期均值</th>
                  <th className="py-2 font-semibold">对比差值</th>
                </tr>
              </thead>
              <tbody>
                {analytics.sectionTimings.map(sec => (
                  <tr key={`${sec.subject || 'sec'}-${sec.index}`} className="border-b border-border-soft/60">
                    <td className="py-2.5 pr-3 font-semibold text-fg">{sec.label}</td>
                    <td className="py-2.5 pr-3 text-fg-muted">{SUBJECT_LABELS[sec.subject] || '未采集'}</td>
                    <td className="py-2.5 pr-3 text-fg">
                      {sec.correct !== null && sec.total !== null
                        ? `${sec.correct}/${sec.total}（${(sec.accuracy * 100).toFixed(1)}%）`
                        : '未采集'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-fg">{formatClock(sec.elapsedMs)}</td>
                    <td className="py-2.5 pr-3 font-mono text-fg-muted">{formatClock(sec.recentAvgElapsedMs)}</td>
                    <td className="py-2.5 font-mono text-fg-muted">{formatDelta(sec.deltaFromAvgMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-fg-muted">本次未采集分段计时数据。</p>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-border-soft bg-surface p-3 text-xs">
            <p className="text-fg-faint">最后 5 分钟失分</p>
            <p className="mt-1 text-lg font-bold text-fg">{formatMetric(analytics.last5MinErrors, ' 题')}</p>
          </div>
          <div className="rounded-xl border border-border-soft bg-surface p-3 text-xs">
            <p className="text-fg-faint">修改后由对变错</p>
            <p className="mt-1 text-lg font-bold text-danger">{formatMetric(analytics.changedRightToWrong, ' 题')}</p>
          </div>
          <div className="rounded-xl border border-border-soft bg-surface p-3 text-xs">
            <p className="text-fg-faint">修改后由错变对</p>
            <p className="mt-1 text-lg font-bold text-success">{formatMetric(analytics.changedWrongToRight, ' 题')}</p>
          </div>
          <div className="rounded-xl border border-border-soft bg-surface p-3 text-xs">
            <p className="text-fg-faint">听力拼写失误</p>
            <p className="mt-1 text-lg font-bold text-fg">{formatMetric(analytics.listeningSpellingErrors, ' 处')}</p>
          </div>
        </div>

        {/* 题型错误分布 */}
        <div className="mt-4">
          <h3 className="text-xs font-bold text-fg">题型错误分布</h3>
          {analytics.questionTypeBreakdown.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {analytics.questionTypeBreakdown.map(row => (
                <div key={row.type} className="rounded-lg border border-border-soft bg-surface px-3 py-1.5 text-xs">
                  <span className="font-semibold text-fg">{row.label}</span>
                  <span className="ml-2 text-fg-muted">错 {row.wrong} / {row.total}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-fg-muted">暂无题级题型分布数据（未采集）。</p>
          )}
        </div>

        {/* 难点标记 */}
        {hasMarks && (
          <div className="mt-4">
            <h3 className="text-xs font-bold text-fg">考中难点标记</h3>
            <ul className="mt-2 space-y-1.5 text-xs text-fg-muted">
              {snapshot.difficultyMarks.map((mark, idx) => (
                <li key={idx} className="rounded-lg border border-border-soft bg-surface px-3 py-2">
                  <strong className="text-fg">分段 {mark.section ?? '未采集'} · 题号 {mark.question ?? '未采集'}</strong>
                  <span className="ml-2 font-mono text-fg-faint">@ {formatClock(mark.atElapsedMs)}</span>
                  {mark.note && <p className="mt-1">{mark.note}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 写作任务概览 */}
        {hasWriting && (
          <div className="mt-4">
            <h3 className="text-xs font-bold text-fg">写作作答概览</h3>
            <div className="mt-2 space-y-2">
              {snapshot.writingTasks.map(task => (
                <div key={task.taskNumber} className="rounded-xl border border-border-soft bg-surface p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-fg">Task {task.taskNumber}</strong>
                    <span className="text-fg-muted">
                      词数：{formatMetric(task.wordCount, ' 词')} · 用时：{formatClock(task.elapsedMs)}
                    </span>
                  </div>
                  {task.prompt && <p className="mt-1 text-fg-faint">{task.prompt}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 下次训练重点建议 */}
        {analytics.nextFocusSuggestions.length > 0 && (
          <div className="mt-4 rounded-xl border border-border-soft bg-surface p-3.5">
            <h3 className="text-xs font-bold text-fg">下次训练建议</h3>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-fg-muted">
              {analytics.nextFocusSuggestions.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      {/* 一键复制与导出工具栏（本地零自动网络请求） */}
      <Panel>
        <SectionTitle
          title="一键 AI 复盘与导出"
          hint="所有复制与导出均在本机生成，绝不自动发送任何网络请求。可先展开预览确认完整内容。"
        />

        {(availableSubjects.length > 1 || hasSections) && (
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            {availableSubjects.length > 1 && (
              <label className="block text-xs">
                <span className="mb-1 block font-semibold text-fg-muted">当前科目选择</span>
                <Select
                  aria-label="当前科目选择"
                  value={activeSubject}
                  onChange={e => setActiveSubject(e.target.value)}
                >
                  {availableSubjects.map(subj => (
                    <option key={subj} value={subj}>{SUBJECT_LABELS[subj] || subj}</option>
                  ))}
                </Select>
              </label>
            )}
            {hasSections && (
              <label className="block text-xs">
                <span className="mb-1 block font-semibold text-fg-muted">当前分段选择</span>
                <Select
                  aria-label="当前分段选择"
                  value={selectedSection ? `${selectedSection.subject || snapshot.subject || 'sec'}:${selectedSection.index}` : ''}
                  onChange={e => {
                    const nextKey = e.target.value
                    setActiveSectionKey(nextKey)
                    const picked = analytics.sectionTimings.find(
                      sec => `${sec.subject || snapshot.subject || 'sec'}:${sec.index}` === nextKey,
                    )
                    if (picked?.subject) setActiveSubject(picked.subject)
                  }}
                >
                  {analytics.sectionTimings.map(sec => {
                    const key = `${sec.subject || snapshot.subject || 'sec'}:${sec.index}`
                    const subjText = sec.subject && snapshot.subject === 'full' ? `${SUBJECT_LABELS[sec.subject] || sec.subject} · ` : ''
                    return (
                      <option key={key} value={key}>{`${subjText}${sec.label}`}</option>
                    )
                  })}
                </Select>
              </label>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => copyPrompt('full')}>复制完整 AI 复盘</Button>
          <Button variant="subtle" onClick={() => copyPrompt('compact')}>复制精简 AI 复盘</Button>
          <Button variant="subtle" onClick={() => copyPrompt('subject')}>复制当前科目</Button>
          <Button variant="subtle" onClick={() => copyPrompt('section')} disabled={!hasSections && !hasWriting}>
            复制当前分段
          </Button>
          <Button variant="subtle" onClick={() => copyPrompt('wrong-only')}>复制错题</Button>
          <Button variant="ghost" onClick={handleExportMarkdown}>导出 Markdown</Button>
          <Button variant="ghost" onClick={handleExportJson}>导出 JSON</Button>
        </div>

        {copyStatus && (
          <p className="mt-3 text-xs font-semibold text-accent" role="status">{copyStatus}</p>
        )}

        <details className="mt-3 rounded-xl border border-border-soft bg-surface p-3">
          <summary className="cursor-pointer text-xs font-semibold text-fg">
            展开查看即将复制的内容（当前：{VARIANT_LABELS[previewVariant]} · {activePromptText.length} 字符）
          </summary>
          <pre
            data-testid="ai-prompt-preview"
            className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-bg p-3 font-mono text-[11px] leading-5 text-fg-muted"
          >
            {activePromptText}
          </pre>
        </details>
      </Panel>

      {/* 个人反思 */}
      <Panel>
        <SectionTitle
          title="个人反思"
          hint="保存后仅更新反思字段，不改写原始交卷答案、用时与判分；复制 AI 复盘时会自动带入最新反思。"
        />
        <TextArea
          rows={3}
          aria-label="本次考试个人反思"
          value={reflection}
          onChange={e => {
            setReflection(e.target.value)
            setReflectionStatus('')
          }}
          placeholder="记录本次最卡壳的题型、节奏断点、猜题或走神原因，AI 复盘会以你的原话为事实起点。"
        />
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          <Button variant="subtle" onClick={handleSaveReflection}>保存反思</Button>
          {reflectionStatus && <p className="text-xs font-semibold text-success" role="status">{reflectionStatus}</p>}
        </div>
      </Panel>

      {/* 粘贴 AI Markdown 回复回流错题本 / 听写本 */}
      <Panel>
        <SectionTitle
          title="导入 AI 复盘结果到错题本与听写"
          hint="将 AI 按协议输出的 Markdown 代码块粘贴到下方，自动校验字段与错因词表并去重入库。"
          action={snapshot.subject === 'full' ? (
            <div className="flex gap-1.5">
              <Button
                variant={importModule === 'reading' ? 'primary' : 'ghost'}
                onClick={() => setImportModule('reading')}
              >
                导入阅读复盘
              </Button>
              <Button
                variant={importModule === 'listening' ? 'primary' : 'ghost'}
                onClick={() => setImportModule('listening')}
              >
                导入听力复盘
              </Button>
            </div>
          ) : null}
        />

        {snapshot.subject === 'writing' ? (
          <Notice tone="info">
            写作复盘建议保留在上方“个人反思”或写作训练档案中；如需导入阅读/听力错题，请切换到对应科目考试记录。
          </Notice>
        ) : (
          <BulkImportObserver
            attemptId={snapshot.attemptId}
            importModule={importModule}
            onImportReview={onImportReview}
          />
        )}
      </Panel>
    </div>
  )
}
