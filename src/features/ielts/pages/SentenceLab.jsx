import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useIelts } from '../context/IeltsContext.jsx'
import { ALL_GRAMMAR, GRAMMAR_KIND_LABEL, GRAMMAR_TOPICS } from '../data/grammar.js'
import { ALL_WRITING_DRILLS, WRITING_DRILL_TYPES } from '../data/writingDrills.js'
import {
  WRITING_EVAL_RULE_VERSION,
  addWeak, analyzeWriting, applyAiWritingEvaluation, applyWritingSelfGrade, checkGrammarItem,
  checkWritingChoice, compareRewrite, grammarHasResponse, makeAttemptId, normalizeDrillState,
  normalizeText, recommendNextGrammarItem, recommendNextWritingItem, recordGrammarAttempt,
  recordWritingAttempt, referenceOverlap, saveRewrite, shuffleOptions, weakKey, writingWeakEntry,
} from '../domain/sentenceTraining.js'
import { verifyExtractedClaims } from '../domain/dataRelationCheck.js'
import { buildSemanticCacheKey, readSemanticCache, writeSemanticCache } from '../ai/semanticCache.js'
import { Badge, Button, Notice, Select, SettingsLink, TextArea } from '../components/ui.jsx'
import './sentence.css'

const TABS = [['grammar', '语法训练'], ['writing', '写作句子']]
const VERDICT_META = {
  pass: { label: '初检未见硬冲突', tone: 'success' },
  'needs-review': { label: '需要进一步评估', tone: 'warning' },
  weak: { label: '待强化（已入复测）', tone: 'danger' },
}
const CONSISTENCY_LABEL = {
  consistent: { label: '语义一致', tone: 'success' },
  contradictory: { label: '存在语义矛盾', tone: 'danger' },
  partial: { label: '部分覆盖', tone: 'warning' },
  uncertain: { label: '语义不确定', tone: 'warning' },
}

function buildItemVersion(item) {
  return JSON.stringify({
    ref: item?.reference || '',
    spec: item?.dataSpec || null,
    checks: item?.checks || [],
  })
}
const FLOW_STEPS = ['原始表达', '自主改写', '反馈', '二次改写', '延迟复测', '新场景迁移']

function initialResponse(item) {
  if (!item) return null
  if (item.kind === 'analysis') return []
  if (item.kind === 'cloze') return ''
  return null
}

function AiFeedback({ ai, title = 'AI 批改' }) {
  if (ai.error) return <Notice tone="danger">{ai.error}</Notice>
  if (!ai.data) return null
  const data = ai.data
  return (
    <div className="rounded-xl border border-border-soft bg-surface p-3 text-xs leading-6 text-fg-muted">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold text-fg">{title}</p>
        <Badge tone={ai.mock ? 'warning' : 'success'}>{ai.mock ? '模拟反馈（未调用模型）' : '真实模型反馈'}</Badge>
      </div>
      {data.focus && <p className="mt-1"><b className="text-fg">关注点：</b>{data.focus}</p>}
      {data.strengths?.length > 0 && <p className="mt-1"><b className="text-fg">已做到：</b>{data.strengths.join('；')}</p>}
      {data.issues?.map((issue, index) => (
        <div key={index} className="mt-2 rounded-lg bg-surface-mid p-2.5">
          {issue.original && <p><b className="text-fg">原句：</b>{issue.original}</p>}
          {issue.revision && <p><b className="text-fg">改法：</b>{issue.revision}</p>}
          {issue.reason && <p><b className="text-fg">原因：</b>{issue.reason}</p>}
        </div>
      ))}
      {data.revision && <p className="mt-2 rounded-lg bg-surface-mid p-2.5"><b className="text-fg">参考改写：</b>{data.revision}</p>}
      {data.expressions?.length > 0 && <p className="mt-1"><b className="text-fg">可用表达：</b>{data.expressions.join(' / ')}</p>}
      {data.nextStep && <p className="mt-1"><b className="text-fg">下一步：</b>{data.nextStep}</p>}
      {data.disclaimer && <p className="mt-1 text-[10px] text-fg-faint">{data.disclaimer}</p>}
    </div>
  )
}

function CheckGroup({ title, group, hint }) {
  if (!group?.checks?.length) return null
  return (
    <div className="rounded-lg bg-surface-mid p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold text-fg">{title}</p>
        <span className="font-mono text-[10px] text-fg-faint">{group.passed} / {group.total}</span>
      </div>
      {hint && <p className="text-[10px] text-fg-faint">{hint}</p>}
      <ul className="mt-1.5 space-y-1">
        {group.checks.map((check, index) => (
          <li key={index} className="flex gap-2 text-[11px] leading-5">
            <span className={check.ok ? 'text-success' : 'text-warning'}>{check.ok ? '✓' : '○'}</span>
            <span className="text-fg-muted"><b className="text-fg">{check.label}：</b>{check.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function GrammarItemPanel({ item, weak, record, response, setResponse, result, onSubmit, onNext, hasNext, transferRec, onTransfer, onScheduleRetest, settings, requestModel }) {
  const [ai, setAi] = useState({ busy: false, data: null, mock: false, error: '' })
  const mountedRef = useRef(true)
  const aiReqSeqRef = useRef(0)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      aiReqSeqRef.current += 1
    }
  }, [])
  const locked = !!result
  // Shuffle options deterministically per item + attempt number so learners cannot memorize option letters.
  const seed = `${item.id}:${record?.attempts || 0}`
  const shuffledChoice = useMemo(
    () => (item.kind === 'choice' || item.kind === 'error' ? shuffleOptions(item.options, seed) : []),
    [item.kind, item.options, seed],
  )
  const shuffledSteps = useMemo(
    () => (item.kind === 'analysis' ? item.steps.map((step, sIdx) => shuffleOptions(step.options, `${seed}:s${sIdx}`)) : []),
    [item.kind, item.steps, seed],
  )

  const askAi = async () => {
    const reqSeq = ++aiReqSeqRef.current
    setAi({ busy: true, data: null, mock: false, error: '' })
    const answer = item.kind === 'analysis'
      ? item.steps.map((step, index) => `${index + 1}. ${step.options[Number(response?.[index])] ?? '未作答'}`).join('；')
      : item.kind === 'cloze' ? String(response || '') : (item.options[Number(response)] ?? '')
    try {
      const reply = await requestModel('ielts.sentence.feedback', {
        mode: 'grammar', itemType: GRAMMAR_KIND_LABEL[item.kind] || item.kind, task: item.topicTitle,
        prompt: item.kind === 'analysis' ? item.sentence : item.prompt, source: item.stem || '',
        answer, reference: result?.expected || '', checks: '', strictness: settings.strictness,
      })
      if (!mountedRef.current || aiReqSeqRef.current !== reqSeq) return
      if (!reply) setAi({ busy: false, data: null, mock: false, error: '' })
      else setAi({ busy: false, data: reply.data, mock: !!reply.meta.mock, error: '' })
    } catch (error) {
      if (!mountedRef.current || aiReqSeqRef.current !== reqSeq) return
      setAi({ busy: false, data: null, mock: false, error: error.message || '请求失败' })
    }
  }
  const isAnalysis = item.kind === 'analysis'
  const choose = (originalIndex, stepIndex) => {
    if (locked) return
    if (stepIndex == null) setResponse(originalIndex)
    else {
      const next = Array.isArray(response) ? [...response] : []
      next[stepIndex] = originalIndex
      setResponse(next)
    }
  }
  const chosenAt = (originalIndex, stepIndex) => (stepIndex == null ? response === originalIndex : Array.isArray(response) && response[stepIndex] === originalIndex)
  const optionState = (originalIndex, stepIndex, answer) => {
    if (!locked) return chosenAt(originalIndex, stepIndex) ? 'picked' : ''
    const chosen = chosenAt(originalIndex, stepIndex)
    if (originalIndex === answer) return 'right'
    return chosen ? 'wrong' : ''
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="accent">{item.topicTitle}</Badge>
        <Badge>{GRAMMAR_KIND_LABEL[item.kind] || item.kind}</Badge>
        {weak && <Badge tone="warning">待复测</Badge>}
        {record?.firstCorrect != null && <Badge tone={record.firstCorrect ? 'success' : 'danger'}>首答{record.firstCorrect ? '对' : '错'}</Badge>}
        {record?.attempts ? <span className="text-[10px] text-fg-faint">已做 {record.attempts} 次 · 对 {record.correct || 0}</span> : null}
      </div>

      {isAnalysis ? (
        <div className="rounded-xl border border-border-soft bg-surface p-3.5">
          <p className="text-[10px] font-bold text-fg-faint">长难句</p>
          <p className="mt-1 text-sm font-semibold leading-7 text-fg">{item.sentence}</p>
        </div>
      ) : (
        <p className="text-sm font-semibold leading-7 text-fg">{item.prompt}</p>
      )}

      {isAnalysis ? (
        <div className="space-y-3">
          {item.steps.map((step, stepIndex) => (
            <div key={stepIndex} className="rounded-xl border border-border-soft bg-surface p-3">
              <p className="text-xs font-semibold text-fg">{stepIndex + 1}. {step.prompt}</p>
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {shuffledSteps[stepIndex].map(opt => (
                  <button
                    key={opt.originalIndex}
                    type="button"
                    className="s-option"
                    data-state={optionState(opt.originalIndex, stepIndex, step.answer)}
                    aria-pressed={chosenAt(opt.originalIndex, stepIndex)}
                    disabled={locked}
                    onClick={() => choose(opt.originalIndex, stepIndex)}
                  >{opt.text}</button>
                ))}
              </div>
              {locked && result.details?.[stepIndex] && (
                <p className={`mt-2 text-[11px] leading-5 ${result.details[stepIndex].correct ? 'text-success' : 'text-danger'}`}>
                  {result.details[stepIndex].correct ? '✓ 正确' : `✗ 正确答案：${result.details[stepIndex].expected}`} · {step.explanation}
                </p>
              )}
            </div>
          ))}
        </div>
      ) : item.kind === 'cloze' ? (
        <div className="space-y-1.5">
          <input
            className="s-input"
            aria-label="填空答案"
            value={response || ''}
            disabled={locked}
            placeholder="填写适当形式，按 Enter 提交"
            onChange={event => setResponse(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !locked) onSubmit() }}
          />
          <p className="text-[10px] text-fg-faint">提示：括号里是词根或词形提示，注意时态、语态、单复数和固定搭配。</p>
        </div>
      ) : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {shuffledChoice.map(opt => (
            <button
              key={opt.originalIndex}
              type="button"
              className="s-option"
              data-state={optionState(opt.originalIndex, null, item.answer)}
              aria-pressed={chosenAt(opt.originalIndex, null)}
              disabled={locked}
              onClick={() => choose(opt.originalIndex, null)}
            >{opt.text}</button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!locked ? (
          <Button key="grammar-submit" onClick={onSubmit} disabled={!grammarHasResponse(item, response)}>提交答案</Button>
        ) : (
          <>
            <Button key="grammar-next" variant="subtle" onClick={onNext} disabled={!hasNext}>下一题</Button>
            {transferRec?.item && (
              <Button variant="ghost" className="text-xs" onClick={() => { onScheduleRetest?.('grammar', item, 3); onTransfer(transferRec.item.id) }}>
                新场景迁移：{transferRec.reason} →
              </Button>
            )}
            {!result.correct && <span className="text-[11px] text-fg-faint">已加入间隔复测（选项每次按轮次打乱）。</span>}
          </>
        )}
      </div>

      {result && (
        <div className="space-y-2">
          <Notice tone={result.correct ? 'success' : 'danger'} title={result.correct ? '回答正确' : '回答错误'}>
            {!result.correct && <p>正确答案：<b>{result.expected}</b></p>}
            {result.total > 1 && <p className="mt-1">本轮答对 {result.score} / {result.total} 个小问。</p>}
          </Notice>
          <div className="rounded-xl border border-border-soft bg-surface p-3 text-xs leading-6 text-fg-muted">
            <p><b className="text-fg">解析：</b>{item.explanation}</p>
            <p className="mt-1"><b className="text-fg">规则：</b>{item.rule}</p>
          </div>
          {isAnalysis && (
            <div className="rounded-xl border border-border-soft bg-surface p-3">
              <p className="text-[11px] font-bold text-fg">句子拆解</p>
              <div className="mt-2 space-y-2">
                {item.chunks.map((chunk, index) => (
                  <div key={index} className="rounded-lg bg-surface-mid p-2.5 text-[11px] leading-5">
                    <p className="font-semibold text-fg">{chunk.text}</p>
                    <p className="mt-0.5 text-accent">{chunk.role}</p>
                    <p className="text-fg-muted">{chunk.meaning}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 border-t border-border-soft pt-2 text-[11px] leading-5 text-fg-muted"><b className="text-fg">参考翻译：</b>{item.translation}</p>
            </div>
          )}
          {!result.correct && settings.apiKey && (
            <div className="space-y-2">
              <Button variant="subtle" className="text-xs" onClick={askAi} disabled={ai.busy}>{ai.busy ? 'AI 讲解中…' : '用 AI 讲解这道题'}</Button>
              <AiFeedback ai={ai} title="AI 讲解" />
            </div>
          )}
          {!result.correct && !settings.apiKey && (
            <p className="text-[10px] text-fg-faint">在设置里配置自己的模型 API 后，错题还可点“用 AI 讲解”。</p>
          )}
        </div>
      )}
    </div>
  )
}

const STAGE_LABEL = {
  draft: '首次作答',
  feedback: '反馈阶段',
  rewrite: '对照参考后重写',
  secondRewrite: '二次改写',
}

const MODE_LABEL = {
  initial: '首次作答',
  practice: '练习',
  resume: '继续上次',
  fresh: '重新独立作答',
  retest: '到期复测',
}

const SELF_GRADE_OPTIONS = [
  ['again', '仍不稳（明日）', 1],
  ['hard', '偏难（1天）', 1],
  ['good', '基本掌握（3天）', 3],
  ['easy', '已熟练（7天）', 7],
]

function WritingHistoryPanel({ record }) {
  const history = Array.isArray(record?.history) ? [...record.history].reverse() : []
  if (!record?.firstAnswer && !history.length) {
    return <p className="text-[11px] text-fg-faint">暂无历史作答记录。</p>
  }
  return (
    <div className="space-y-2 rounded-xl border border-border-soft bg-surface-mid p-3" aria-label="历史作答记录">
      <p className="text-[11px] font-bold text-fg">历史作答（首次作答永久保留，不被新练习覆盖）</p>
      {record?.firstAnswer != null && (
        <div className="rounded-lg border border-border-soft bg-surface p-2 text-[11px] leading-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="accent">首次作答</Badge>
            {record.firstVerdict && <Badge tone={record.firstVerdict === 'pass' ? 'success' : record.firstVerdict === 'weak' ? 'danger' : 'warning'}>{VERDICT_META[record.firstVerdict]?.label || record.firstVerdict}</Badge>}
            {record.firstScore != null && <span className="font-mono text-[10px] text-fg-faint">规则要点命中 {Math.round(record.firstScore * 100)}%</span>}
          </div>
          <p className="mt-1 text-fg-muted">{String(record.firstAnswer)}</p>
        </div>
      )}
      <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
        {history.map((entry, idx) => (
          <div key={entry.attemptId || `${entry.at}-${idx}`} className="rounded-lg border border-border-soft bg-surface p-2 text-[11px] leading-5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[10px] text-fg-faint">{entry.attemptId || `#${history.length - idx}`}</span>
              <Badge tone="neutral">{MODE_LABEL[entry.mode] || entry.mode || '作答'}</Badge>
              {entry.verdict && <Badge tone={entry.verdict === 'pass' ? 'success' : entry.verdict === 'weak' ? 'danger' : 'warning'}>{VERDICT_META[entry.verdict]?.label || entry.verdict}</Badge>}
              <Badge tone={entry.independent === false ? 'warning' : 'success'}>{entry.independent === false ? '非独立' : '独立完成'}</Badge>
              {entry.viewedHint && <span className="text-[10px] text-warning">看提示</span>}
              {entry.viewedOldAnswer && <span className="text-[10px] text-warning">参考旧答案</span>}
              {entry.at ? <span className="text-[10px] text-fg-faint">{new Date(entry.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span> : null}
            </div>
            <p className="mt-1 text-fg-muted">{String(entry.answer ?? '')}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function WritingItemPanel({
  item, weak, record, draft, isDueRetest, initialAction, onFlushDraft, onClearDraftField, settings, requestModel,
  onRecord, onSaveRewrite, onAddWeak, onSelfGrade, onApplyAiEval, onScheduleRetest, onSyncActive, onNext, hasNext, transferRec, onTransfer,
}) {
  const isChoice = item.kind === 'choice'
  const hasSavedDraft = !isChoice && !!(draft?.text || draft?.rewrite || draft?.secondRewrite || draft?.locked)
  // If an in-progress (unlocked) retest/fresh attempt or assistance flags exist in persisted draft,
  // ALWAYS restore that exact attemptId + viewedHint + viewedOldAnswer so refresh/restart cannot wipe them!
  const inProgressAttempt = !isChoice && !!draft && !draft.locked && (
    !!draft.text || draft.sessionMode === 'retest' || draft.sessionMode === 'fresh' || draft.viewedHint || draft.viewedOldAnswer
  )
  // P0-3: When a delayed retest is due (and NOT already mid-attempt), NEVER auto-restore old 3-day-old `draft.locked`!
  const defaultMode = inProgressAttempt
    ? (draft.sessionMode || (isDueRetest ? 'retest' : 'initial'))
    : isDueRetest && initialAction !== 'resume'
      ? 'retest'
      : initialAction === 'fresh'
        ? 'fresh'
        : initialAction === 'retest'
          ? 'retest'
          : hasSavedDraft
            ? 'resume'
            : 'initial'
  const startBlank = !inProgressAttempt && (defaultMode === 'retest' || defaultMode === 'fresh')
  const restoredLocked = !isChoice && !startBlank && !!(draft?.locked || ['feedback', 'rewrite', 'secondRewrite'].includes(draft?.stage)) && !!String(draft?.text || '').trim()
  const initialStage = restoredLocked
    ? (draft?.stage && draft.stage !== 'draft'
      ? draft.stage
      : draft?.secondRewrite ? 'secondRewrite' : draft?.rewrite ? 'rewrite' : 'feedback')
    : 'draft'

  const [sessionMode, setSessionMode] = useState(defaultMode)
  const [attemptId, setAttemptId] = useState(() => ((!startBlank && draft?.attemptId) ? draft.attemptId : makeAttemptId()))
  const [viewedHint, setViewedHint] = useState(() => (!startBlank && draft?.viewedHint === true))
  const [viewedOldAnswer, setViewedOldAnswer] = useState(() => (!startBlank && draft?.viewedOldAnswer === true))
  const [showHint, setShowHint] = useState(() => (!startBlank && !restoredLocked && draft?.viewedHint === true))
  const [showHistory, setShowHistory] = useState(false)

  const [response, setResponse] = useState(() => (isChoice ? null : (startBlank ? '' : (draft?.text || ''))))
  const [result, setResult] = useState(() => (restoredLocked ? { kind: 'open', analysis: analyzeWriting(item, draft.text) } : null))
  const [rewrite, setRewrite] = useState(() => (startBlank ? '' : (draft?.rewrite ? draft.rewrite : (record?.rewrite || ''))))
  const [secondRewrite, setSecondRewrite] = useState(() => (startBlank ? '' : (draft?.secondRewrite ? draft.secondRewrite : (record?.secondRewrite || ''))))
  const [stage, setStage] = useState(initialStage)
  const [recoveredStage, setRecoveredStage] = useState(() => (!isChoice && !startBlank && (hasSavedDraft || inProgressAttempt) ? initialStage : ''))
  const [rewriteInfo, setRewriteInfo] = useState(null)
  const [retestNotice, setRetestNotice] = useState('')
  const [selfNotice, setSelfNotice] = useState('')
  const [ai, setAi] = useState({ busy: false, data: null, mock: false, error: '' })
  const [semanticAi, setSemanticAi] = useState({ busy: false, data: null, localMath: null, mock: false, cached: false, error: '' })
  const locked = !!result
  const draftKey = weakKey('writing', item.id)

  const seed = `${item.id}:${record?.attempts || 0}:${attemptId}`
  const shuffledOptions = useMemo(() => (isChoice ? shuffleOptions(item.options, seed) : []), [isChoice, item.options, seed])

  // Track exact unsaved edits + lifecycle metadata + async request guards so switching/reloading
  // NEVER drops assistance flags and stale AI responses can NEVER pollute a newer attempt or item.
  const mountedRef = useRef(true)
  const aiReqSeqRef = useRef(0)
  const legacyAiReqSeqRef = useRef(0)
  const latestRef = useRef({
    itemId: item.id,
    text: String(response || ''), rewrite, secondRewrite, stage, locked,
    attemptId, sessionMode, viewedHint, viewedOldAnswer,
  })
  const dirtyRef = useRef({ text: false, rewrite: false, secondRewrite: false, meta: false })
  const submittingRef = useRef(false)
  const timerRef = useRef(null)
  const rewriteRef = useRef(null)
  const secondRewriteRef = useRef(null)
  latestRef.current = {
    itemId: item.id,
    text: String(response || ''), rewrite, secondRewrite, stage, locked,
    attemptId, sessionMode, viewedHint, viewedOldAnswer,
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      aiReqSeqRef.current += 1
      legacyAiReqSeqRef.current += 1
    }
  }, [])

  const flushDraft = useCallback((onlyFields = null) => {
    if (isChoice) return
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const dirty = dirtyRef.current
    const fields = onlyFields || ['text', 'rewrite', 'secondRewrite']
    const patch = {}
    let hasChange = false
    for (const field of fields) {
      if (dirty[field]) {
        patch[field] = latestRef.current[field]
        dirty[field] = false
        hasChange = true
      }
    }
    if (!onlyFields && dirty.meta) {
      patch.stage = latestRef.current.stage
      patch.locked = latestRef.current.locked
      patch.attemptId = latestRef.current.attemptId
      patch.sessionMode = latestRef.current.sessionMode
      patch.viewedHint = latestRef.current.viewedHint
      patch.viewedOldAnswer = latestRef.current.viewedOldAnswer
      dirty.meta = false
      hasChange = true
    } else if (hasChange && !onlyFields) {
      patch.stage = latestRef.current.stage
      patch.locked = latestRef.current.locked
      patch.attemptId = latestRef.current.attemptId
      patch.sessionMode = latestRef.current.sessionMode
      patch.viewedHint = latestRef.current.viewedHint
      patch.viewedOldAnswer = latestRef.current.viewedOldAnswer
      dirty.meta = false
    } else if (hasChange && onlyFields) {
      patch.stage = latestRef.current.stage
      patch.locked = latestRef.current.locked
      patch.attemptId = latestRef.current.attemptId
      patch.sessionMode = latestRef.current.sessionMode
      patch.viewedHint = latestRef.current.viewedHint
      patch.viewedOldAnswer = latestRef.current.viewedOldAnswer
    }
    if (hasChange) onFlushDraft?.(draftKey, patch)
  }, [isChoice, draftKey, onFlushDraft])

  const scheduleAutosave = useCallback(() => {
    if (isChoice) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => flushDraft(), 250)
  }, [isChoice, flushDraft])

  // Restore focus straight to the last edited rewrite box on recovery.
  useEffect(() => {
    if (recoveredStage === 'rewrite') rewriteRef.current?.focus?.()
    else if (recoveredStage === 'secondRewrite') secondRewriteRef.current?.focus?.()
  }, [recoveredStage])

  // Flush pending debounced drafts synchronously on unmount (item/tab/page switch)
  // AND on tab hide / pagehide / beforeunload (protects the 250ms debounce window).
  useEffect(() => {
    if (isChoice) return undefined
    const onHidden = () => { if (document.visibilityState === 'hidden') flushDraft() }
    const onExit = () => flushDraft()
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onExit)
    window.addEventListener('beforeunload', onExit)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onExit)
      window.removeEventListener('beforeunload', onExit)
      flushDraft()
    }
  }, [isChoice, flushDraft])

  const handleResponseChange = value => {
    setResponse(value)
    if (!isChoice) {
      latestRef.current.text = value
      latestRef.current.stage = 'draft'
      dirtyRef.current.text = true
      dirtyRef.current.meta = true
      setStage('draft')
      onSyncActive?.(item.id)
      scheduleAutosave()
    }
  }

  const handleRewriteChange = value => {
    setRewrite(value)
    latestRef.current.rewrite = value
    latestRef.current.stage = 'rewrite'
    dirtyRef.current.rewrite = true
    dirtyRef.current.meta = true
    setStage('rewrite')
    scheduleAutosave()
  }

  const handleSecondRewriteChange = value => {
    setSecondRewrite(value)
    latestRef.current.secondRewrite = value
    latestRef.current.stage = 'secondRewrite'
    dirtyRef.current.secondRewrite = true
    dirtyRef.current.meta = true
    setStage('secondRewrite')
    scheduleAutosave()
  }

  const enterMode = nextMode => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    aiReqSeqRef.current += 1
    legacyAiReqSeqRef.current += 1
    submittingRef.current = false
    dirtyRef.current = { text: false, rewrite: false, secondRewrite: false, meta: false }
    setRewriteInfo(null)
    setRetestNotice('')
    setSelfNotice('')
    setAi({ busy: false, data: null, mock: false, error: '' })
    setSemanticAi({ busy: false, data: null, localMath: null, mock: false, cached: false, error: '' })
    if (nextMode === 'resume' && hasSavedDraft) {
      const canLock = !isChoice && !!(draft?.locked || ['feedback', 'rewrite', 'secondRewrite'].includes(draft?.stage)) && !!String(draft?.text || '').trim()
      const nextStage = canLock
        ? (draft?.stage && draft.stage !== 'draft' ? draft.stage : draft?.secondRewrite ? 'secondRewrite' : draft?.rewrite ? 'rewrite' : 'feedback')
        : 'draft'
      const resumeAttemptId = draft?.attemptId || makeAttemptId()
      const resumeText = isChoice ? '' : (draft?.text || '')
      const resumeRewrite = draft?.rewrite ? draft.rewrite : (record?.rewrite || '')
      const resumeSecondRewrite = draft?.secondRewrite ? draft.secondRewrite : (record?.secondRewrite || '')
      const resumeViewedHint = draft?.viewedHint === true
      const resumeViewedOld = draft?.viewedOldAnswer === true
      latestRef.current = {
        itemId: item.id,
        text: resumeText, rewrite: resumeRewrite, secondRewrite: resumeSecondRewrite, stage: nextStage, locked: canLock,
        attemptId: resumeAttemptId, sessionMode: 'resume', viewedHint: resumeViewedHint, viewedOldAnswer: resumeViewedOld,
      }
      setSessionMode('resume')
      setAttemptId(resumeAttemptId)
      setViewedHint(resumeViewedHint)
      setViewedOldAnswer(resumeViewedOld)
      setResponse(isChoice ? null : resumeText)
      setResult(canLock ? { kind: 'open', analysis: analyzeWriting(item, draft.text) } : null)
      setRewrite(resumeRewrite)
      setSecondRewrite(resumeSecondRewrite)
      setStage(nextStage)
      setRecoveredStage(nextStage)
      return
    }
    const freshId = makeAttemptId()
    latestRef.current = {
      itemId: item.id,
      text: '', rewrite: '', secondRewrite: '', stage: 'draft', locked: false,
      attemptId: freshId, sessionMode: nextMode, viewedHint: false, viewedOldAnswer: false,
    }
    setSessionMode(nextMode)
    setAttemptId(freshId)
    setViewedHint(false)
    setViewedOldAnswer(false)
    setShowHint(false)
    setShowHistory(false)
    setResponse(isChoice ? null : '')
    setResult(null)
    setRewrite('')
    setSecondRewrite('')
    setStage('draft')
    setRecoveredStage('')
    if (!isChoice) {
      onFlushDraft?.(draftKey, {
        text: '', rewrite: '', secondRewrite: '', stage: 'draft', locked: false,
        attemptId: freshId, sessionMode: nextMode, viewedHint: false, viewedOldAnswer: false,
      })
    }
  }

  const toggleHistory = () => {
    const nextOpen = !showHistory
    setShowHistory(nextOpen)
    if (nextOpen && !locked && (record?.firstAnswer || record?.history?.length)) {
      setViewedOldAnswer(true)
      latestRef.current.viewedOldAnswer = true
      if (!isChoice) {
        onFlushDraft?.(draftKey, {
          text: latestRef.current.text, rewrite: latestRef.current.rewrite, secondRewrite: latestRef.current.secondRewrite,
          stage: 'draft', locked: false,
          attemptId: latestRef.current.attemptId, sessionMode: latestRef.current.sessionMode,
          viewedHint: latestRef.current.viewedHint, viewedOldAnswer: true,
        })
      }
    }
  }

  const revealHint = () => {
    setShowHint(true)
    if (!locked) {
      setViewedHint(true)
      latestRef.current.viewedHint = true
      if (!isChoice) {
        onFlushDraft?.(draftKey, {
          text: latestRef.current.text, rewrite: latestRef.current.rewrite, secondRewrite: latestRef.current.secondRewrite,
          stage: 'draft', locked: false,
          attemptId: latestRef.current.attemptId, sessionMode: latestRef.current.sessionMode,
          viewedHint: true, viewedOldAnswer: latestRef.current.viewedOldAnswer,
        })
      }
    }
  }

  const submit = () => {
    if (locked || submittingRef.current) return
    submittingRef.current = true
    const meta = { mode: sessionMode, viewedHint, viewedOldAnswer, attemptId }
    if (isChoice) {
      if (typeof response !== 'number' || !Number.isInteger(response)) {
        submittingRef.current = false
        return
      }
      aiReqSeqRef.current += 1
      legacyAiReqSeqRef.current += 1
      const checked = checkWritingChoice(item, response)
      setResult({ kind: 'choice', ...checked })
      onRecord(item, response, meta)
      return
    }
    const text = String(response || '').trim()
    if (!text) {
      submittingRef.current = false
      return
    }
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    aiReqSeqRef.current += 1
    legacyAiReqSeqRef.current += 1
    setResult({ kind: 'open', analysis: analyzeWriting(item, text) })
    setStage('feedback')
    onRecord(item, text, meta)
    // Persist submitted text + locked/feedback + full attempt lifecycle synchronously.
    latestRef.current = {
      ...latestRef.current, itemId: item.id, text, locked: true, stage: 'feedback',
      attemptId, sessionMode, viewedHint, viewedOldAnswer,
    }
    dirtyRef.current.text = false
    dirtyRef.current.meta = false
    onFlushDraft?.(draftKey, {
      text, locked: true, stage: 'feedback', attemptId, sessionMode, viewedHint, viewedOldAnswer,
    })
  }

  const handleSelfGrade = (grade, days) => {
    onSelfGrade?.(item, grade)
    onScheduleRetest?.('writing', item, days)
    setSelfNotice(`已按自评安排 ${days} 天后复测`)
  }

  const saveRewriteDraft = (slot = 'rewrite') => {
    const value = slot === 'second' ? secondRewrite : rewrite
    const text = String(value || '').trim()
    if (!text) return
    // Flush OTHER unsaved draft fields first so manual save of one stage NEVER drops another!
    const otherFields = slot === 'second' ? ['text', 'rewrite'] : ['text', 'secondRewrite']
    flushDraft(otherFields)
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setRewriteInfo(compareRewrite(slot === 'second' ? (rewrite || response) : response, text))
    onSaveRewrite(item.id, text, slot)
    if (slot === 'second') {
      dirtyRef.current.secondRewrite = false
      onClearDraftField?.(draftKey, 'secondRewrite')
    } else {
      dirtyRef.current.rewrite = false
      onClearDraftField?.(draftKey, 'rewrite')
    }
    onScheduleRetest?.('writing', item, 3)
    setRetestNotice('已安排 3 天后延迟复测')
  }

  const isCurrentAttempt = (reqSeq, reqItemId, reqAttemptId, reqAnswer) => (
    mountedRef.current === true
    && aiReqSeqRef.current === reqSeq
    && latestRef.current.itemId === reqItemId
    && latestRef.current.attemptId === reqAttemptId
    && latestRef.current.locked === true
    && normalizeText(latestRef.current.text) === normalizeText(reqAnswer)
  )

  const isCurrentLegacyAttempt = (reqSeq, reqItemId, reqAttemptId, reqAnswer) => (
    mountedRef.current === true
    && legacyAiReqSeqRef.current === reqSeq
    && latestRef.current.itemId === reqItemId
    && latestRef.current.attemptId === reqAttemptId
    && latestRef.current.locked === true
    && normalizeText(latestRef.current.text) === normalizeText(reqAnswer)
  )

  const askAi = async () => {
    const answerText = String(response || '').trim()
    if (!locked || !answerText || !attemptId) return
    const reqSeq = ++legacyAiReqSeqRef.current
    const reqItemId = item.id
    const reqAttemptId = attemptId
    const reqAnswer = answerText
    setAi({ busy: true, data: null, mock: false, error: '' })
    try {
      const reply = await requestModel('ielts.sentence.feedback', {
        mode: 'writing',
        itemType: item.typeTitle || item.type,
        task: item.task,
        prompt: item.prompt,
        source: item.source || '',
        answer: reqAnswer,
        reference: item.reference,
        checks: result?.kind === 'open' ? result.analysis.checks.map(check => `${check.label}:${check.ok ? '已覆盖' : '未覆盖'}`).join('; ') : '',
        strictness: settings.strictness,
      })
      if (!isCurrentLegacyAttempt(reqSeq, reqItemId, reqAttemptId, reqAnswer)) return
      if (!reply) setAi({ busy: false, data: null, mock: false, error: '' })
      else setAi({ busy: false, data: reply.data, mock: !!reply.meta.mock, error: '' })
    } catch (error) {
      if (!isCurrentLegacyAttempt(reqSeq, reqItemId, reqAttemptId, reqAnswer)) return
      setAi({ busy: false, data: null, mock: false, error: error.message || '请求失败' })
    }
  }

  const askSemanticAi = async (forceRefresh = false) => {
    const answerText = String(response || '').trim()
    if (!locked || !answerText || !attemptId) return
    const reqSeq = ++aiReqSeqRef.current
    const reqItemId = item.id
    const reqAttemptId = attemptId
    const reqAnswer = answerText
    const reqIndependent = !viewedHint && !viewedOldAnswer
    const contextText = `${item.source || ''} ${item.reference || ''}`
    const cacheKey = buildSemanticCacheKey({
      itemId: reqItemId,
      itemVersion: buildItemVersion(item),
      answer: reqAnswer,
      ruleVersion: WRITING_EVAL_RULE_VERSION,
      provider: settings?.provider || '',
      model: settings?.model || '',
      strictness: settings?.strictness || 'standard',
    })
    if (!forceRefresh) {
      const hit = readSemanticCache(cacheKey)
      if (hit?.data) {
        if (!isCurrentAttempt(reqSeq, reqItemId, reqAttemptId, reqAnswer)) return
        const localMath = verifyExtractedClaims(item.dataSpec, hit.data.extractedClaims, contextText, reqAnswer)
        setSemanticAi({ busy: false, data: hit.data, localMath, mock: false, cached: true, error: '' })
        onApplyAiEval?.(item, hit.data, localMath, {
          mock: false,
          independent: reqIndependent,
          attemptId: reqAttemptId,
          itemId: reqItemId,
          answerText: reqAnswer,
          forceRefresh,
        })
        return
      }
    }
    setSemanticAi({ busy: true, data: null, localMath: null, mock: false, cached: false, error: '' })
    try {
      const reply = await requestModel('ielts.writing.semantic', {
        itemId: reqItemId,
        itemType: item.typeTitle || item.type,
        task: item.task,
        prompt: item.prompt,
        source: item.source || '',
        answer: reqAnswer,
        reference: item.reference,
        dataSpecJson: item.dataSpec ? JSON.stringify(item.dataSpec) : '',
        strictness: settings.strictness,
      })
      if (!isCurrentAttempt(reqSeq, reqItemId, reqAttemptId, reqAnswer)) return
      if (!reply) {
        setSemanticAi({ busy: false, data: null, localMath: null, mock: false, cached: false, error: '' })
        return
      }
      const localMath = verifyExtractedClaims(item.dataSpec, reply.data.extractedClaims, contextText, reqAnswer)
      const isMock = !!reply.meta?.mock
      if (!isMock) writeSemanticCache(cacheKey, { data: reply.data })
      setSemanticAi({ busy: false, data: reply.data, localMath, mock: isMock, cached: false, error: '' })
      onApplyAiEval?.(item, reply.data, localMath, {
        mock: isMock,
        independent: reqIndependent,
        attemptId: reqAttemptId,
        itemId: reqItemId,
        answerText: reqAnswer,
        forceRefresh,
      })
    } catch (error) {
      if (!isCurrentAttempt(reqSeq, reqItemId, reqAttemptId, reqAnswer)) return
      setSemanticAi({ busy: false, data: null, localMath: null, mock: false, cached: false, error: error.message || '请求失败' })
    }
  }

  const activeStage = !locked ? 1 : (secondRewrite || record?.secondRewrite) ? 4 : (rewrite || record?.rewrite) ? 3 : 2

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="accent">{item.typeTitle}</Badge>
        <Badge tone="info">{item.task === 'task1' ? 'Task 1' : 'Task 2'}</Badge>
        {weak && <Badge tone="warning">待复测</Badge>}
        {isDueRetest && <Badge tone="danger">到期复测</Badge>}
        {sessionMode === 'retest' && !locked && <Badge tone="info">独立复测中（旧答案已隐藏）</Badge>}
        {sessionMode === 'fresh' && !locked && <Badge tone="info">重新独立作答中</Badge>}
        {viewedHint && <Badge tone="warning">已查看提示（记非独立）</Badge>}
        {viewedOldAnswer && <Badge tone="warning">已参考旧答案（记非独立）</Badge>}
        {record?.firstScore != null && !isChoice && (locked || sessionMode === 'resume') && (
          <Badge tone={record.firstVerdict === 'pass' ? 'success' : 'neutral'}>首次规则命中 {Math.round(record.firstScore * 100)}%</Badge>
        )}
        {record?.attempts ? <span className="text-[10px] text-fg-faint">已练 {record.attempts} 次（历史已保留）</span> : null}
        {!isChoice && recoveredStage && <Badge tone="info">已恢复上次草稿（{STAGE_LABEL[recoveredStage] || recoveredStage}）</Badge>}
        {retestNotice && <Badge tone="success">{retestNotice}</Badge>}
        {selfNotice && <Badge tone="success">{selfNotice}</Badge>}
      </div>

      {/* P0-3: Explicit separation of resume / fresh independent attempt / due retest / history */}
      {!isChoice && (hasSavedDraft || record?.attempts > 0 || isDueRetest) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border-soft bg-surface-mid px-2.5 py-1.5">
          {hasSavedDraft && sessionMode !== 'resume' && (
            <Button variant="subtle" className="text-[11px] py-1 px-2" onClick={() => enterMode('resume')}>继续上次练习</Button>
          )}
          {isDueRetest && sessionMode !== 'retest' && (
            <Button variant="primary" className="text-[11px] py-1 px-2" onClick={() => enterMode('retest')}>开始到期复测</Button>
          )}
          {(locked || hasSavedDraft || record?.attempts > 0) && (
            <Button variant="subtle" className="text-[11px] py-1 px-2" onClick={() => enterMode('fresh')}>重新独立作答</Button>
          )}
          {(record?.firstAnswer || record?.history?.length > 0) && (
            <Button variant="ghost" className="text-[11px] py-1 px-2" onClick={toggleHistory}>
              {showHistory ? '隐藏历史作答' : `查看历史作答（${record?.history?.length || 1}）`}
            </Button>
          )}
          {!locked && (sessionMode === 'retest' || sessionMode === 'fresh') && !showHint && (
            <Button variant="ghost" className="text-[11px] py-1 px-2" onClick={revealHint}>查看提示（计为非独立）</Button>
          )}
        </div>
      )}

      {showHistory && <WritingHistoryPanel record={record} />}

      {!locked && showHint && !isChoice && (
        <Notice tone="info" title="结构提示（已记录查看提示，本次不计独立通过）">
          建议至少 {item.minWords || 8} 词；可检查要点：{(item.checks || []).map(c => c.label).join('、')}。
        </Notice>
      )}

      {!isChoice && (
        <ol className="flex flex-wrap items-center gap-1.5 text-[10px] text-fg-faint" aria-label="练习步骤">
          {FLOW_STEPS.map((label, idx) => (
            <li key={label} className={`rounded-full border px-2 py-0.5 ${idx <= activeStage ? 'border-accent-border bg-accent-soft text-accent' : 'border-border-soft'}`}>
              {idx + 1}.{label}
            </li>
          ))}
        </ol>
      )}

      <p className="text-sm font-semibold leading-7 text-fg">{item.prompt}</p>
      {item.source && <p className="rounded-xl border border-border-soft bg-surface px-3.5 py-2.5 text-xs italic leading-6 text-fg-muted">{item.source}</p>}

      {isChoice ? (
        <div className="grid gap-1.5">
          {shuffledOptions.map(opt => (
            <button
              key={opt.originalIndex}
              type="button"
              className="s-option text-left"
              aria-pressed={response === opt.originalIndex}
              data-state={!locked ? (response === opt.originalIndex ? 'picked' : '') : opt.originalIndex === item.answer ? 'right' : response === opt.originalIndex ? 'wrong' : ''}
              disabled={locked}
              onClick={() => setResponse(opt.originalIndex)}
            >{opt.text}</button>
          ))}
        </div>
      ) : (
        <TextArea
          rows={4}
          aria-label="我的句子"
          value={response || ''}
          disabled={locked}
          onChange={event => handleResponseChange(event.target.value)}
          onKeyDown={event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') submit() }}
          placeholder="先独立写完整句（草稿自动保存），再提交看离线初检与参考表达。Ctrl/⌘ + Enter 提交。"
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!locked ? (
          <Button key="writing-submit" onClick={submit} disabled={isChoice ? !(typeof response === 'number' && Number.isInteger(response)) : !String(response || '').trim()}>提交并看反馈</Button>
        ) : (
          <>
            <Button key="writing-next" variant="subtle" onClick={onNext} disabled={!hasNext}>下一题</Button>
            {transferRec?.item && (
              <Button variant="ghost" className="text-xs" onClick={() => { flushDraft(); onScheduleRetest?.('writing', item, 3); onTransfer(transferRec.item.id) }}>
                新场景迁移：{transferRec.reason} →
              </Button>
            )}
          </>
        )}
      </div>

      {result?.kind === 'choice' && (
        <div className="space-y-2">
          <Notice tone={result.correct ? 'success' : 'danger'} title={result.correct ? '回答正确' : '回答错误'}>
            {!result.correct && <p>更自然的写法：<b>{result.expected}</b></p>}
          </Notice>
          <div className="rounded-xl border border-border-soft bg-surface p-3 text-xs leading-6 text-fg-muted"><b className="text-fg">解析：</b>{item.explanation}</div>
        </div>
      )}

      {result?.kind === 'open' && (() => {
        const analysis = result.analysis
        const verdictMeta = VERDICT_META[analysis.verdict] || VERDICT_META['needs-review']
        return (
          <div className="space-y-3">
            <div className="rounded-xl border border-border-soft bg-surface p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-bold text-fg">四层写作评价（非完整语义评分）</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={verdictMeta.tone}>{verdictMeta.label}</Badge>
                  <Badge tone={analysis.coverage >= 0.75 ? 'success' : analysis.coverage >= 0.5 ? 'warning' : 'danger'}>规则要点命中 {Math.round(analysis.coverage * 100)}%（非语义准确率）· {analysis.words} 词</Badge>
                </div>
              </div>
              {analysis.warnings?.length > 0 && (
                <Notice tone="danger" title="检测到确定性内容或数据冲突">
                  {analysis.warnings.map((w, i) => <p key={i}>{w}</p>)}
                </Notice>
              )}
              <div className="grid gap-2 md:grid-cols-2">
                <CheckGroup title="1. 本地形式检查" group={analysis.form} hint="仅查长度、残留中文与标点，不计入掌握度" />
                <CheckGroup title="2. 确定性数据与要点检查" group={analysis.task.total ? analysis.task : analysis.semantic} hint="主体极性、绑定、百分点/%、倍数与顺序" />
                <CheckGroup title="语义要点命中（启发式）" group={analysis.semantic} hint="关键词命中≠语义理解准确率" />
                <CheckGroup title="语法结构观察（有限）" group={analysis.grammar} hint="基础谓语/被动结构线索" />
              </div>
              <div className="rounded-lg bg-surface-mid p-2.5 text-[11px] leading-5 text-fg-muted">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-fg">3. 可选 AI 语义评价（AI 提取声明 + 本地数学核验）</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {semanticAi.cached && <Badge tone="info">已命中缓存 · 未重复调用</Badge>}
                    <Button variant="subtle" className="text-[11px] px-2 py-1" onClick={() => askSemanticAi(false)} disabled={semanticAi.busy}>
                      {semanticAi.busy ? 'AI 评估中…' : semanticAi.data ? '查看/刷新语义评估' : 'AI 结构化语义评估'}
                    </Button>
                    {semanticAi.cached && (
                      <Button variant="ghost" className="text-[10px] px-1.5 py-0.5" onClick={() => askSemanticAi(true)} disabled={semanticAi.busy}>重新评估</Button>
                    )}
                  </div>
                </div>
                <p className="mt-0.5">{analysis.layers?.aiSemantic?.note}</p>
                {semanticAi.error && <Notice tone="danger" className="mt-2">{semanticAi.error}</Notice>}
                {semanticAi.data && (() => {
                  const cm = CONSISTENCY_LABEL[semanticAi.data.semanticConsistency] || CONSISTENCY_LABEL.uncertain
                  return (
                    <div className="mt-2 space-y-2 rounded-lg border border-border-soft bg-surface p-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={cm.tone}>{cm.label}</Badge>
                        <Badge tone="neutral">置信度 {Math.round((Number(semanticAi.data.confidence) || 0) * 100)}%</Badge>
                        {semanticAi.mock && <Badge tone="warning">模拟评估（未调用模型）</Badge>}
                        {semanticAi.localMath && semanticAi.localMath.status !== 'not-applicable' && (
                          <Badge tone={semanticAi.localMath.status === 'pass' ? 'success' : semanticAi.localMath.status === 'fail' ? 'danger' : 'warning'}>
                            本地数学核验：{semanticAi.localMath.status === 'pass'
                              ? `通过（${semanticAi.localMath.checkedCount} 项）`
                              : semanticAi.localMath.status === 'fail'
                                ? '发现冲突'
                                : semanticAi.localMath.status === 'insufficient'
                                  ? '提取不完整（未清错）'
                                  : '待人工确认'}
                          </Badge>
                        )}
                      </div>
                      {semanticAi.localMath?.issues?.length > 0 && (
                        <Notice tone={semanticAi.localMath.status === 'fail' ? 'danger' : 'warning'} title="本地程序数学核验结果">
                          {semanticAi.localMath.issues.map((msg, i) => <p key={i}>{msg}</p>)}
                        </Notice>
                      )}
                      {semanticAi.data.extractedClaims?.length > 0 && (
                        <div>
                          <p className="font-semibold text-fg">AI 提取的结构化声明：</p>
                          <ul className="mt-1 space-y-0.5 text-fg-muted">
                            {semanticAi.data.extractedClaims.map((c, idx) => (
                              <li key={idx} className="font-mono text-[10px]">
                                • {c.subject || '—'} | {c.value}{c.unit ? ` ${c.unit}` : ''} | {c.timeframe || '—'} | {c.comparison || '—'} | dir:{c.direction}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {semanticAi.data.grammarIssues?.length > 0 && (
                        <div className="space-y-1">
                          <p className="font-semibold text-fg">语法与搭配建议：</p>
                          {semanticAi.data.grammarIssues.map((g, idx) => (
                            <p key={idx} className="text-fg-muted">原句：{g.original} → <b className="text-fg">{g.revision}</b>（{g.reason}）</p>
                          ))}
                        </div>
                      )}
                      {semanticAi.data.correction && <p><b className="text-fg">最小修改：</b>{semanticAi.data.correction}</p>}
                      {semanticAi.data.explanation && <p className="text-fg-muted"><b className="text-fg">说明：</b>{semanticAi.data.explanation}</p>}
                    </div>
                  )
                })()}
              </div>
              <div className="rounded-lg bg-surface-mid p-2.5 text-[11px] leading-5">
                <p className="font-bold text-fg">4. 用户自评与复习调度（{analysis.verdict === 'needs-review' ? '当前规则不确定，请自评确认' : '按掌握度手动调整下次复测'}）</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {SELF_GRADE_OPTIONS.map(([grade, label, days]) => (
                    <Button key={grade} variant={grade === 'again' || grade === 'hard' ? 'subtle' : 'ghost'} className="text-[11px] px-2 py-1" onClick={() => handleSelfGrade(grade, days)}>{label}</Button>
                  ))}
                </div>
              </div>
              <p className="text-[10px] leading-4 text-fg-faint">{analysis.disclaimer}</p>
            </div>

            {record?.firstAnswer && (
              <div className="rounded-xl border border-border-soft bg-surface px-3 py-2 text-[11px] leading-5 text-fg-muted">
                <b className="text-fg">保留的首次作答：</b>{record.firstAnswer}
              </div>
            )}

            <div className="rounded-xl border border-accent-border bg-accent-soft p-3 text-xs leading-6">
              <p className="text-[11px] font-bold text-accent">参考表达</p>
              <p className="mt-1 font-semibold text-fg">{item.reference}</p>
              <p className="mt-2 text-fg-muted"><b className="text-fg">中文解释：</b>{item.explanation}</p>
              <p className="mt-1 text-[10px] text-fg-faint">与参考表达的实词重合度约 {Math.round(referenceOverlap(response, item.reference) * 100)}%（仅供参考，不是分数）。</p>
            </div>

            <div className="rounded-xl border border-border-soft bg-surface p-3 space-y-2.5">
              <div>
                <p className="text-[11px] font-bold text-fg">对照参考后重写（不覆盖首次作答）</p>
                <TextArea ref={rewriteRef} rows={3} className="mt-1.5" aria-label="对照参考后重写" value={rewrite} onChange={event => handleRewriteChange(event.target.value)} placeholder="用自己的话重写一遍，尽量用上刚学到的结构或搭配。" />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button variant="subtle" className="text-xs" onClick={() => saveRewriteDraft('rewrite')} disabled={!String(rewrite || '').trim()}>保存重写</Button>
                  {rewriteInfo && <span className="text-[11px] text-fg-muted">重写前 {rewriteInfo.wordsBefore} 词 → 重写后 {rewriteInfo.wordsAfter} 词{rewriteInfo.changed ? '' : '（内容未变化）'}</span>}
                  {record?.rewrite && <Badge tone="success">已保存重写</Badge>}
                </div>
              </div>
              {(rewrite || record?.rewrite) && (
                <div className="border-t border-border-soft pt-2.5">
                  <p className="text-[11px] font-bold text-fg">二次改写（脱稿巩固，可选）</p>
                  <TextArea ref={secondRewriteRef} rows={2} className="mt-1.5" aria-label="二次改写" value={secondRewrite} onChange={event => handleSecondRewriteChange(event.target.value)} placeholder="遮住参考表达后再写一版更简洁、自然的句子。" />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button variant="subtle" className="text-xs" onClick={() => saveRewriteDraft('second')} disabled={!String(secondRewrite || '').trim()}>保存二次改写</Button>
                    {record?.secondRewrite && <Badge tone="success">已完成二次改写</Badge>}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {weak ? <Badge tone="warning">已在间隔复测队列</Badge> : <Button variant="subtle" className="text-xs" onClick={() => onAddWeak(item)}>加入间隔复测</Button>}
              {settings.apiKey ? (
                <Button variant="subtle" className="text-xs" onClick={askAi} disabled={ai.busy}>{ai.busy ? 'AI 批改中…' : '用 AI 批改'}</Button>
              ) : (
                <span className="text-[11px] text-fg-faint">离线反馈已可用；在设置里配置自己的模型 API 后可额外获得 AI 批改。<SettingsLink /></span>
              )}
            </div>

            <AiFeedback ai={ai} />
          </div>
        )
      })()}
    </div>
  )
}

export default function SentenceLab() {
  const {
    drillState, updateDrillState, flushDrillDraft, clearDrillDraftFieldNow, scheduleDelayedRetest, reviewQueue, settings, requestModel,
  } = useIelts()
  const [params, setParams] = useSearchParams()
  const state = useMemo(() => normalizeDrillState(drillState), [drillState])
  const dueRetestIds = useMemo(() => {
    const map = new Map()
    for (const entry of reviewQueue?.due || []) {
      if (entry.kind === 'writing' && entry.schedule?.delayedRetest) map.set(entry.sourceId, entry)
    }
    return map
  }, [reviewQueue])
  const [tab, setTabState] = useState(() => (params.get('tab') === 'writing' ? 'writing' : 'grammar'))
  const setTab = nextTab => {
    setTabState(nextTab)
    const next = new URLSearchParams(params)
    next.set('tab', nextTab)
    if (nextTab === 'grammar') next.delete('item')
    setParams(next, { replace: true })
  }

  // Grammar state
  const [gTopic, setGTopic] = useState(() => params.get('topic') || 'all')
  const [gWeakOnly, setGWeakOnly] = useState(false)
  const [gid, setGid] = useState('')
  const [gResponse, setGResponse] = useState(null)
  const [gResult, setGResult] = useState(null)
  const gList = useMemo(() => ALL_GRAMMAR.filter(item => {
    if (gTopic !== 'all' && item.topic !== gTopic) return false
    if (gWeakOnly && !state.weak[weakKey('grammar', item.id)]) return false
    return true
  }), [gTopic, gWeakOnly, state])
  const gActive = gList.find(item => item.id === gid) || gList[0] || null
  const gIndex = gActive ? gList.findIndex(item => item.id === gActive.id) : -1
  const gTransfer = useMemo(() => recommendNextGrammarItem(state, gActive, ALL_GRAMMAR), [state, gActive])

  const selectGrammar = id => {
    const next = ALL_GRAMMAR.find(item => item.id === id)
    if (next && gTopic !== 'all' && next.topic !== gTopic) setGTopic('all')
    setGid(id)
    setGResponse(initialResponse(next))
    setGResult(null)
  }
  const submitGrammar = () => {
    if (!gActive || gResult || !grammarHasResponse(gActive, gResponse)) return
    const result = checkGrammarItem(gActive, gResponse)
    setGResult(result)
    updateDrillState(previous => recordGrammarAttempt(previous, gActive, result, gResponse))
  }
  const nextGrammar = () => {
    if (gIndex < 0 || gIndex + 1 >= gList.length) return
    selectGrammar(gList[gIndex + 1].id)
  }

  // Writing state (restores exact active item from URL param on reload)
  const [wType, setWType] = useState('all')
  const [wWeakOnly, setWWeakOnly] = useState(false)
  const [wid, setWid] = useState(() => params.get('item') || '')
  const [wKey, setWKey] = useState(0)
  const wList = useMemo(() => ALL_WRITING_DRILLS.filter(item => {
    if (wType !== 'all' && item.type !== wType) return false
    if (wWeakOnly && !state.weak[weakKey('writing', item.id)]) return false
    return true
  }), [wType, wWeakOnly, state])
  const wActive = wList.find(item => item.id === wid) || wList[0] || null
  const wIndex = wActive ? wList.findIndex(item => item.id === wActive.id) : -1
  const wTransfer = useMemo(() => recommendNextWritingItem(state, wActive, ALL_WRITING_DRILLS), [state, wActive])
  // Remember active writing item in URL query when user edits/submits so reload returns directly here.
  const ensureItemInUrl = useCallback(id => {
    const sp = new URLSearchParams(params)
    if (sp.get('tab') === 'writing' && sp.get('item') === id) return
    sp.set('tab', 'writing')
    sp.set('item', id)
    setParams(sp, { replace: true })
  }, [params, setParams])
  const selectWriting = id => {
    const next = ALL_WRITING_DRILLS.find(item => item.id === id)
    if (next && wType !== 'all' && next.type !== wType) setWType('all')
    setWid(id)
    setWKey(value => value + 1)
    const sp = new URLSearchParams(params)
    sp.set('tab', 'writing')
    sp.set('item', id)
    setParams(sp, { replace: true })
  }
  const nextWriting = () => { if (wIndex >= 0 && wIndex + 1 < wList.length) selectWriting(wList[wIndex + 1].id) }

  const weakCount = Object.keys(state.weak).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="语法与句子训练">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${tab === id ? 'border-accent-border bg-accent-soft text-accent' : 'border-border-soft bg-surface text-fg-muted hover:border-border-strong'}`}>{label}</button>
          ))}
        </div>
        <span className="text-[11px] text-fg-faint">待复测 {weakCount} 项 · 保留首次作答与自动草稿 · 选项按轮次打乱</span>
      </div>

      {tab === 'grammar' && (
        <div className="grid gap-4 lg:grid-cols-[230px_1fr]">
          <div className="space-y-2.5">
            <div className="rounded-xl border border-border-soft bg-surface p-2.5">
              <Select value={gTopic} onChange={event => { setGTopic(event.target.value); setGid(''); setGResponse(null); setGResult(null) }} aria-label="语法专题">
                <option value="all">全部专题（{ALL_GRAMMAR.length} 题）</option>
                {GRAMMAR_TOPICS.map(topic => <option key={topic.id} value={topic.id}>{topic.title}（{topic.items.length}）</option>)}
              </Select>
              <Button variant={gWeakOnly ? 'primary' : 'subtle'} className="mt-2 w-full text-xs" aria-pressed={gWeakOnly} onClick={() => { setGWeakOnly(value => !value); setGid(''); setGResult(null) }}>{gWeakOnly ? '只看待复测' : '筛选待复测'}</Button>
            </div>
            <div className="max-h-[520px] space-y-1 overflow-y-auto pr-1">
              {gList.map((item, index) => {
                const weak = !!state.weak[weakKey('grammar', item.id)]
                const record = state.grammar[item.id]
                const active = gActive?.id === item.id
                return (
                  <button key={item.id} type="button" onClick={() => selectGrammar(item.id)} aria-current={active ? 'true' : undefined} className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs ${active ? 'border-accent-border bg-accent-soft' : 'border-border-soft bg-surface hover:border-border-strong'}`}>
                    <span className={`mt-0.5 text-[10px] ${weak ? 'text-warning' : record?.lastCorrect ? 'text-success' : 'text-fg-faint'}`}>{weak ? '↻' : record?.lastCorrect ? '✓' : record?.lastCorrect === false ? '✗' : '○'}</span>
                    <span className="min-w-0 flex-1"><b className="block truncate text-fg">{item.topicTitle} · {GRAMMAR_KIND_LABEL[item.kind]}</b><span className="line-clamp-1 text-[10px] text-fg-faint">{(item.kind === 'analysis' ? item.sentence : item.prompt).slice(0, 42)}</span></span>
                    <span className="text-[9px] text-fg-faint">{String(index + 1).padStart(2, '0')}</span>
                  </button>
                )
              })}
              {gList.length === 0 && <Notice tone="info">这个筛选下没有题目。做错的题会自动出现在“只看待复测”里。</Notice>}
            </div>
          </div>
          <div className="rounded-xl border border-border-soft bg-surface p-4">
            {gActive ? (
              <GrammarItemPanel
                key={gActive.id}
                item={gActive}
                weak={!!state.weak[weakKey('grammar', gActive.id)]}
                record={state.grammar[gActive.id]}
                response={gResponse}
                setResponse={setGResponse}
                result={gResult}
                onSubmit={submitGrammar}
                onNext={nextGrammar}
                hasNext={gIndex >= 0 && gIndex + 1 < gList.length}
                transferRec={gTransfer}
                onTransfer={selectGrammar}
                onScheduleRetest={scheduleDelayedRetest}
                settings={settings}
                requestModel={requestModel}
              />
            ) : <p className="py-8 text-center text-xs text-fg-faint">没有可练习的题目。</p>}
          </div>
        </div>
      )}

      {tab === 'writing' && (
        <div className="grid gap-4 lg:grid-cols-[230px_1fr]">
          <div className="space-y-2.5">
            <div className="rounded-xl border border-border-soft bg-surface p-2.5">
              <Select value={wType} onChange={event => { setWType(event.target.value); setWid(''); setWKey(value => value + 1) }} aria-label="写作句子题型">
                <option value="all">全部题型（{ALL_WRITING_DRILLS.length} 题）</option>
                {WRITING_DRILL_TYPES.map(type => <option key={type.id} value={type.id}>{type.title}（{ALL_WRITING_DRILLS.filter(item => item.type === type.id).length}）</option>)}
              </Select>
              <Button variant={wWeakOnly ? 'primary' : 'subtle'} className="mt-2 w-full text-xs" aria-pressed={wWeakOnly} onClick={() => { setWWeakOnly(value => !value); setWid(''); setWKey(value => value + 1) }}>{wWeakOnly ? '只看待复测' : '筛选待复测'}</Button>
              <p className="mt-1.5 text-[10px] leading-4 text-fg-faint">{WRITING_DRILL_TYPES.find(type => type.id === wType)?.description || '完整流程：原始表达 → 自主改写 → 反馈 → 二次改写 → 延迟复测 → 新场景迁移。'}</p>
            </div>
            <div className="max-h-[520px] space-y-1 overflow-y-auto pr-1">
              {wList.map(item => {
                const weak = !!state.weak[weakKey('writing', item.id)]
                const record = state.writing[item.id]
                const draftEntry = state.drafts?.[weakKey('writing', item.id)]
                const hasDraft = !!(draftEntry?.text || draftEntry?.rewrite || draftEntry?.secondRewrite)
                const active = wActive?.id === item.id
                return (
                  <button key={item.id} type="button" onClick={() => selectWriting(item.id)} aria-current={active ? 'true' : undefined} className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs ${active ? 'border-accent-border bg-accent-soft' : 'border-border-soft bg-surface hover:border-border-strong'}`}>
                    <span className={`mt-0.5 text-[10px] ${weak ? 'text-warning' : record?.lastCorrect ? 'text-success' : hasDraft ? 'text-accent' : 'text-fg-faint'}`}>{weak ? '↻' : record?.lastCorrect ? '✓' : hasDraft ? '✎' : '○'}</span>
                    <span className="min-w-0 flex-1"><b className="block truncate text-fg">{item.typeTitle}</b><span className="line-clamp-1 text-[10px] text-fg-faint">{(item.source || item.prompt).slice(0, 42)}</span></span>
                  </button>
                )
              })}
              {wList.length === 0 && <Notice tone="info">这个筛选下没有题目。</Notice>}
            </div>
          </div>
          <div className="rounded-xl border border-border-soft bg-surface p-4">
            {wActive ? (
              <WritingItemPanel
                key={`${wActive.id}-${wKey}`}
                item={wActive}
                weak={!!state.weak[weakKey('writing', wActive.id)]}
                record={state.writing[wActive.id]}
                draft={state.drafts?.[weakKey('writing', wActive.id)]}
                isDueRetest={dueRetestIds.has(wActive.id)}
                initialAction={params.get('action') || ''}
                onFlushDraft={flushDrillDraft}
                onClearDraftField={clearDrillDraftFieldNow}
                onScheduleRetest={scheduleDelayedRetest}
                onSyncActive={ensureItemInUrl}
                settings={settings}
                requestModel={requestModel}
                onRecord={(item, value, meta) => updateDrillState(previous => recordWritingAttempt(previous, item, value, Date.now(), meta).state)}
                onSaveRewrite={(id, text, slot) => updateDrillState(previous => saveRewrite(previous, id, text, Date.now(), slot))}
                onAddWeak={item => updateDrillState(previous => addWeak(previous, writingWeakEntry(item)))}
                onSelfGrade={(item, grade) => updateDrillState(previous => applyWritingSelfGrade(previous, item, grade))}
                onApplyAiEval={(item, aiData, localMath, meta) => updateDrillState(previous => applyAiWritingEvaluation(previous, item, aiData, localMath, meta))}
                onNext={nextWriting}
                hasNext={wIndex >= 0 && wIndex + 1 < wList.length}
                transferRec={wTransfer}
                onTransfer={selectWriting}
              />
            ) : <p className="py-8 text-center text-xs text-fg-faint">没有可练习的题目。</p>}
          </div>
        </div>
      )}
    </div>
  )
}
