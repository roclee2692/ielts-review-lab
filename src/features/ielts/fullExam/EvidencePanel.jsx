// 学习证据复盘面板（教学协议 v2）· 交卷后的结果侧组件，不接考试运行时。
// - 紧凑可展开复盘：任意原题 + 真实原文语境 + 原答 + 正确答案键 + 证据/讲解；
//   引用/讲解缺失时标注 uncertainty，不硬配证据（BLUEPRINT §06）。
// - 本人归因（自愿、可编辑、可撤回）：只有本人主动填写并确认的原因才计入
//   本人归因统计；跳过 / 不确定 / 沉默一律保留未知，不做任何推断；AI 标签不升级。
// - 一技一练（可选）：单层微练，预算 min(300s, 剩余预算)（按唯一尝试累计），
//   到限或提前退出即回原题，不改已提交答案；独立窗口内显示原题题干并圈定焦点，
//   退出为显式终态选择：自愿一次作答（不判分）/ 已完成 / 不确定·跳过 / 隔离争议并
//   退出 / 回原题 / Esc / 到限；一次终态即结束（无嵌套、无循环）；快照保存失败如实提示。
//   会话开始即落盘（刷新/关闭不重发预算），
//   退出时快照恢复原题行：展开 + 定位上下文 + 焦点/滚动，材料变化时退回仅定位。
// - 争议隔离（本人主动）：隔离争议 / 撤销隔离；隔离立即中止进行中的微练，
//   被隔离题明确退出训练；原始成绩只读展示且标注不可修改；不自动推断原因、不自动重试。
// - 匿名学习证据导出：版本化最小 JSON（buildEvidence 纯函数），不含原文、原答、
//   笔记与身份；仅本地预览/复制，无网络、无自动分享、无 AI。
// - 本地持久化按唯一尝试分键；写入失败重试一次并把错误暴露给界面。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { countWords, isCorrectAnswer } from './scoring.js'
import { TYPE_LABELS } from '../data/causes.js'
import './EvidencePanel.css'

export const EVIDENCE_SCHEMA = 'irl.evidence.v1'
export const PROTOCOL_VERSION = 2
export const MICRO_RETRY_MAX_MS = 300_000
export const EVIDENCE_STORAGE_PREFIX = 'irl-evidence-v2:'
export const EVIDENCE_RECORD_VERSION = 1
// 终态退出理由：都是终态（一次即结束，不会无限循环）；user-exit / timeout 兼容旧记录。
// interrupted：崩溃/刷新恢复时的非自愿退出（预算未耗尽），与用户主动 user-exit 区分。
export const EXIT_REASONS = ['user-exit', 'timeout', 'submitted', 'completed', 'unknown-skip', 'dispute-exit', 'interrupted']

const OBJECTIVE_STAGES = ['listening', 'reading']
const STAGE_LABELS = { listening: '听力', reading: '阅读' }
const STAGE_SHORT = { listening: 'L', reading: 'R' }
const STATUS_LABELS = { correct: '答对', incorrect: '答错', unanswered: '未答' }

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// djb2 短哈希：仅生成匿名引用（题引用 / 任务引用 / 尝试引用），不携带任何原文。
export function hashRef(text) {
  const s = String(text ?? '')
  let h = 5381
  for (let i = 0; i < s.length; i += 1) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

// 唯一尝试引用：examId + 统一提交时间；刷新/重试共用同一尝试的提问与微练预算。
export function attemptRefOf(state) {
  return `at-${hashRef(`${state?.examId ?? ''}|${state?.submittedAt ?? ''}`)}`
}

export function evidenceStorageKey(state) {
  return `${EVIDENCE_STORAGE_PREFIX}${attemptRefOf(state)}`
}

function paragraphTextOf(passage, paragraph) {
  const letter = String(paragraph ?? '').trim()
  if (!letter) return ''
  const pattern = new RegExp(`^${letter}\\s{2,}`)
  for (const block of String(passage ?? '').split(/\n\n+/)) {
    const trimmed = block.trim()
    if (pattern.test(trimmed)) return trimmed.replace(pattern, '')
  }
  return ''
}

function buildObjectiveItem(state, stage, sectionTitle, question, context) {
  const answer = String(state?.data?.[stage]?.answers?.[question.id] ?? '')
  const answered = answer.trim() !== ''
  const explanation = String(question.explanation ?? '').trim()
  const quote = String(context.quote ?? '').trim()
  return {
    id: `${stage}:${question.id}`,
    stage,
    stageShort: STAGE_SHORT[stage] ?? stage,
    sectionTitle,
    number: question.number,
    type: question.type,
    typeLabel: TYPE_LABELS[question.type] ?? String(question.type ?? ''),
    prompt: String(question.prompt ?? ''),
    instruction: String(question.instruction ?? ''),
    options: Array.isArray(question.options) ? question.options : null,
    key: String(question.key ?? ''),
    answer,
    answered,
    correct: answered ? isCorrectAnswer(question, answer) : false,
    context,
    evidenceText: explanation,
    // 引用与讲解都缺失 → 按 §06 记 uncertainty，不得硬配证据。
    evidenceMissing: !explanation && !quote,
    // 材料版本引用：回原题时比对，材料变化则退回"仅定位"恢复。
    materialRef: hashRef(`${question.prompt ?? ''}|${question.key ?? ''}|${quote}|${explanation}`),
  }
}

// 结果侧只读索引：任何交互都不修改 state / exam（原答与原题保持原样）。
export function buildItemViews(state, exam) {
  const items = []
  for (const part of exam?.listening?.parts ?? []) {
    for (const question of part.questions ?? []) {
      const cue = (part.cueTimestamps ?? []).find(entry => entry?.q === question.number)
      items.push(buildObjectiveItem(state, 'listening', part.title, question, {
        quote: cue?.quote ?? '',
        paragraph: '',
        paragraphText: '',
      }))
    }
  }
  for (const passage of exam?.reading?.passages ?? []) {
    for (const question of passage.questions ?? []) {
      items.push(buildObjectiveItem(state, 'reading', passage.title, question, {
        quote: question.quote ?? '',
        paragraph: question.paragraph ?? '',
        paragraphText: paragraphTextOf(passage.passage, question.paragraph),
      }))
    }
  }
  return items
}

// 写作没有客观答案键：只做词数与完成度证据（与 scoring.writingEvidence 口径一致）。
export function buildWritingSummary(state, exam) {
  const rows = Array.isArray(state?.results?.writing) ? state.results.writing : []
  if (rows.length > 0) return rows
  return [exam?.writing?.task1, exam?.writing?.task2].filter(Boolean).map(task => {
    const text = String(state?.data?.writing?.answers?.[task.id] ?? '')
    const words = countWords(text)
    const minWords = task.minWords ?? 0
    return {
      id: task.id,
      taskNumber: task.taskNumber ?? 1,
      title: task.title ?? '',
      words,
      minWords,
      met: words >= minWords,
    }
  })
}

function formatKey(key) {
  return String(key ?? '')
    .split('/')
    .map(part => part.trim())
    .filter(Boolean)
    .join(' 或 ')
}

// 回原题定位：展开由调用方负责，这里把焦点与滚动带回原题行（无障碍键盘可达）。
function focusRow(itemId) {
  if (typeof document === 'undefined') return
  let row
  try {
    row = document.querySelector(`[data-testid="evidence-row-${itemId}"]`)
  } catch {
    return
  }
  if (!row || typeof row.focus !== 'function') return
  try { row.focus() } catch { /* 不可聚焦时忽略 */ }
  if (typeof row.scrollIntoView === 'function') {
    try { row.scrollIntoView({ block: 'center' }) } catch { /* 非浏览器环境忽略 */ }
  }
}

// 材料变化判定：优先 materialRef（当前版本）；旧版本快照缺 materialRef 时退回
// 题干/答案键/引用逐字段比对；都不可比则视为未变化（完整恢复）。
function materialChangedOf(snapshot, item) {
  if (!isPlainObject(snapshot) || !item) return false
  if (snapshot.materialRef && item.materialRef) return snapshot.materialRef !== item.materialRef
  if (snapshot.prompt != null || snapshot.key != null || snapshot.quote != null) {
    return (
      String(snapshot.prompt ?? '') !== String(item.prompt ?? '')
      || String(snapshot.key ?? '') !== String(item.key ?? '')
      || String(snapshot.quote ?? '') !== String(item.context?.quote ?? '')
    )
  }
  return false
}

// 回原题恢复焦点：优先快照里离开前聚焦的元素（原选择上下文），失败退回原题行。
function restoreFocus(snapshot, itemId) {
  const focusId = String(isPlainObject(snapshot) ? snapshot.focusId ?? '' : '')
  if (focusId && typeof document !== 'undefined') {
    let previous
    try { previous = document.getElementById(focusId) } catch { previous = null }
    if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
      try { previous.focus() } catch { /* 不可聚焦时退回原题行 */ }
      return
    }
  }
  focusRow(itemId)
}

// 离开原题去微练前的快照：只读复制（原答/原题绝不改动），用于退出后回原题与
// 刷新后恢复定位；仅本地持久化，不进入匿名导出。
function buildSnapshot(item, state) {
  let focusId = ''
  let scrollY = null
  try {
    if (typeof document !== 'undefined' && document.activeElement) focusId = String(document.activeElement.id ?? '')
    if (typeof window !== 'undefined' && Number.isFinite(window.scrollY)) scrollY = window.scrollY
  } catch { /* 非浏览器环境 */ }
  const stageData = isPlainObject(state?.data?.[item.stage]) ? state.data[item.stage] : {}
  return {
    examId: String(state?.examId ?? ''),
    attemptRef: attemptRefOf(state),
    questionId: item.id,
    questionNumber: item.number,
    stage: item.stage,
    materialRef: item.materialRef,
    prompt: item.prompt,
    instruction: item.instruction,
    key: item.key,
    originalAnswer: item.answer,
    quote: item.context?.quote ?? '',
    paragraph: item.context?.paragraph ?? '',
    paragraphText: item.context?.paragraphText ?? '',
    marks: isPlainObject(stageData.flags) ? { ...stageData.flags } : {},
    notes: String(stageData.notes ?? ''),
    submittedAt: state?.submittedAt ?? null,
    capturedAt: Date.now(),
    focusId,
    scrollY,
  }
}

// 匿名学习证据（纯函数）：本地事件最少集 = 协议版本、匿名任务/尝试引用、事件 ID、
// 观察类型、提示等级、有效时间、来源、确认状态、退出理由、修订引用。
// 刻意不包含：题干、原文、选项、答案键、原答、讲解、归因文本、笔记、身份。
export function buildEvidence(state, exam, attributions = {}, microRetry = null, now = new Date(), disputes = {}) {
  const attempt = attemptRefOf(state)
  const sessions = isPlainObject(microRetry) && Array.isArray(microRetry.sessions) ? microRetry.sessions : []
  const events = buildItemViews(state, exam).map((item, index) => {
    const attr = isPlainObject(attributions?.[item.id]) ? attributions[item.id] : {}
    const status = attr.confirmed ? 'confirmed' : attr.withdrawn ? 'withdrawn' : 'unknown'
    // 争议只记匿名观察状态（quarantined/restored），不携带争议文本、不推断原因。
    const disputeRaw = isPlainObject(disputes?.[item.id]) ? disputes[item.id] : {}
    const dispute = disputeRaw.quarantined ? 'quarantined' : disputeRaw.restored ? 'restored' : null
    return {
      eventId: `${attempt}-ev${index + 1}`,
      questionRef: `${item.stageShort}-q${hashRef(item.id)}`,
      stage: item.stage,
      observationType: 'objective-response',
      responded: item.answered,
      outcome: item.answered ? (item.correct ? 'correct' : 'incorrect') : 'unanswered',
      hintLevel: 'none',
      effectiveSeconds: null,
      excludedFromTraining: dispute === 'quarantined',
      dispute,
      attribution: {
        status,
        source: attr.confirmed ? 'self-report' : null,
        revisions: Math.max(0, Math.floor(Number(attr.revisions) || 0)),
      },
    }
  })
  sessions.forEach((session, index) => {
    events.push({
      eventId: `${attempt}-mr${index + 1}`,
      questionRef: String(session.questionRef ?? ''),
      stage: String(session.stage ?? ''),
      observationType: 'micro-retry',
      responded: null,
      outcome: null,
      hintLevel: 'none',
      effectiveSeconds: Math.max(0, Math.round((Number(session.effectiveMs) || 0) / 1000)),
      exitReason: EXIT_REASONS.includes(session.exitReason) ? session.exitReason : 'user-exit',
    })
  })
  const objective = events.filter(event => event.observationType === 'objective-response')
  // 隔离题只计入 quarantined / excludedFromTraining：不进入任何活跃个人统计。
  const activeObjective = objective.filter(event => !event.excludedFromTraining)
  return {
    schema: EVIDENCE_SCHEMA,
    protocolVersion: PROTOCOL_VERSION,
    generatedAt: now instanceof Date ? now.toISOString() : String(now ?? ''),
    task: { ref: `task-${hashRef(state?.examId ?? 'exam')}`, module: exam?.examModule ?? null },
    attempt: { ref: attempt },
    counts: {
      objectiveTotal: activeObjective.length,
      answered: activeObjective.filter(event => event.responded).length,
      correct: activeObjective.filter(event => event.outcome === 'correct').length,
      incorrect: activeObjective.filter(event => event.outcome === 'incorrect').length,
      unanswered: activeObjective.filter(event => event.outcome === 'unanswered').length,
      attributionConfirmed: activeObjective.filter(event => event.attribution.status === 'confirmed').length,
      attributionWithdrawn: activeObjective.filter(event => event.attribution.status === 'withdrawn').length,
      attributionUnknown: activeObjective.filter(event => event.attribution.status === 'unknown').length,
      disputeQuarantined: objective.filter(event => event.dispute === 'quarantined').length,
      disputeRestored: objective.filter(event => event.dispute === 'restored').length,
      excludedFromTraining: objective.filter(event => event.excludedFromTraining).length,
    },
    events,
  }
}

// ---- 本地持久化：按唯一尝试分键；写入失败重试一次并把错误暴露给界面 ----

function defaultStorage() {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

function defaultRecord() {
  return {
    version: EVIDENCE_RECORD_VERSION,
    attributions: {},
    microRetry: { budgetMs: MICRO_RETRY_MAX_MS, used: {}, sessions: [], active: null },
    disputes: {},
  }
}

// 兼容旧记录（v1 无 disputes / active 字段）：缺省补空，不破坏既有键值。
function sanitizeRecord(raw) {
  if (!isPlainObject(raw) || raw.version !== EVIDENCE_RECORD_VERSION) return null
  const micro = isPlainObject(raw.microRetry) ? raw.microRetry : {}
  const budget = Number(micro.budgetMs)
  return {
    version: EVIDENCE_RECORD_VERSION,
    attributions: isPlainObject(raw.attributions) ? raw.attributions : {},
    microRetry: {
      budgetMs: Number.isFinite(budget) && budget >= 0 ? Math.min(budget, MICRO_RETRY_MAX_MS) : MICRO_RETRY_MAX_MS,
      used: isPlainObject(micro.used) ? micro.used : {},
      sessions: Array.isArray(micro.sessions) ? micro.sessions.filter(isPlainObject) : [],
      active: isPlainObject(micro.active) && micro.active.itemId ? micro.active : null,
    },
    disputes: isPlainObject(raw.disputes) ? raw.disputes : {},
  }
}

export function loadEvidenceRecord(storage, key) {
  if (!storage) return null
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    return sanitizeRecord(JSON.parse(raw))
  } catch {
    return null
  }
}

export function saveEvidenceRecord(record, storage = defaultStorage(), key = '') {
  if (!storage) return { ok: false, error: '本地存储不可用，学习证据无法本地保存。' }
  let lastError = ''
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      storage.setItem(key, JSON.stringify(record))
      return { ok: true, error: null }
    } catch (error) {
      lastError = error?.message ?? String(error)
    }
  }
  return { ok: false, error: `学习证据保存失败：${lastError}。可重试，或先复制下方匿名证据 JSON 作为备份。` }
}

export default function EvidencePanel({ state, exam }) {
  const storage = useMemo(() => defaultStorage(), [])
  const storageKey = evidenceStorageKey(state)
  const [record, setRecord] = useState(() => loadEvidenceRecord(storage, evidenceStorageKey(state)) ?? defaultRecord())
  const [saveError, setSaveError] = useState('')
  const [expanded, setExpanded] = useState(() => new Set())
  const [openForm, setOpenForm] = useState(() => new Set())
  const [editing, setEditing] = useState(() => new Set())
  const [drafts, setDrafts] = useState({})
  const [retry, setRetry] = useState(null)
  const [copyState, setCopyState] = useState('')
  const [restoreNotice, setRestoreNotice] = useState('')

  const recordRef = useRef(null)
  recordRef.current = record
  const retryRef = useRef(null)
  retryRef.current = retry
  const dialogRef = useRef(null)
  const recoveredRef = useRef(false)
  // 终态互斥：一次微练只允许一次终态落盘（Esc / 按钮 / 争议 / 计时并发只生效一次）。
  const finalizeLockRef = useRef(false)

  const items = useMemo(() => buildItemViews(state, exam), [state, exam])
  const writingRows = useMemo(() => buildWritingSummary(state, exam), [state, exam])
  const itemsRef = useRef(items)
  itemsRef.current = items
  const micro = record.microRetry

  const evidenceJson = useMemo(
    () => JSON.stringify(buildEvidence(state, exam, record.attributions, record.microRetry, new Date(), record.disputes), null, 2),
    [state, exam, record],
  )

  useEffect(() => {
    const result = saveEvidenceRecord(record, storage, storageKey)
    setSaveError(result.ok ? '' : result.error)
  }, [record, storage, storageKey])

  // 刷新/关闭恢复：会话开始时已落盘（active），此处按已流逝时间扣减预算并清空，
  // 不重发 5 分钟；恢复到原题行（材料变化时仅定位，不回填旧快照上下文）。
  // 崩溃/刷新非本人退出：预算耗尽记 timeout，否则记 interrupted（非 user-exit）。
  useEffect(() => {
    if (recoveredRef.current) return
    recoveredRef.current = true
    const active = recordRef.current?.microRetry?.active
    if (!isPlainObject(active) || !active.itemId) return
    const elapsed = Math.max(0, Math.min(Number(active.totalMs) || MICRO_RETRY_MAX_MS, Date.now() - (Number(active.startedAt) || Date.now())))
    const recoveryExitReason = elapsed >= (Number(active.totalMs) || MICRO_RETRY_MAX_MS) ? 'timeout' : 'interrupted'
    setRecord(prev => ({
      ...prev,
      microRetry: {
        ...prev.microRetry,
        budgetMs: Math.max(0, prev.microRetry.budgetMs - elapsed),
        used: { ...prev.microRetry.used, [active.itemId]: true },
        active: null,
        sessions: [
          ...prev.microRetry.sessions,
          { questionRef: String(active.questionRef ?? ''), stage: String(active.stage ?? ''), effectiveMs: elapsed, exitReason: recoveryExitReason },
        ],
      },
    }))
    setExpanded(prev => nextSetWith(prev, active.itemId))
    const item = itemsRef.current.find(entry => entry.id === active.itemId)
    const materialChanged = materialChangedOf(active.snapshot, item)
    setRestoreNotice(materialChanged ? '材料已变化：仅恢复定位到原题行，不回填旧快照上下文。' : '')
    restoreFocus(active.snapshot, active.itemId)
  }, [])

  const finalizeRetry = useCallback(reason => {
    if (finalizeLockRef.current) return
    const session = retryRef.current
    if (!session) return
    finalizeLockRef.current = true
    setRetry(null)
    const exitReason = EXIT_REASONS.includes(reason) ? reason : 'user-exit'
    const elapsed = Math.max(0, Math.min(session.totalMs, Math.round(Date.now() - session.startedAt)))
    setRecord(prev => ({
      ...prev,
      microRetry: {
        ...prev.microRetry,
        budgetMs: Math.max(0, prev.microRetry.budgetMs - elapsed),
        used: { ...prev.microRetry.used, [session.itemId]: true },
        active: null,
        sessions: [
          ...prev.microRetry.sessions,
          { questionRef: session.questionRef, stage: session.stage, effectiveMs: elapsed, exitReason },
        ],
      },
    }))
    // 回原题：展开原行，焦点回到离开前的选择上下文（快照优先），材料变化时仅定位。
    setExpanded(prev => nextSetWith(prev, session.itemId))
    const item = itemsRef.current.find(entry => entry.id === session.itemId)
    const materialChanged = materialChangedOf(session.snapshot, item)
    setRestoreNotice(materialChanged ? '材料已变化：仅恢复定位到原题行，不回填旧快照上下文。' : '')
    if (isPlainObject(session.snapshot) && Number.isFinite(session.snapshot.scrollY) && typeof window !== 'undefined') {
      try { window.scrollTo(0, session.snapshot.scrollY) } catch { /* 非浏览器环境忽略 */ }
    }
    restoreFocus(session.snapshot, session.itemId)
  }, [])

  // 微练计时：从展示开始；到限自动恢复原题（终态经 finalize 落盘，退出即清计时器）。
  useEffect(() => {
    if (!retry) return undefined
    const timer = setInterval(() => {
      const current = retryRef.current
      if (!current) return
      const remaining = current.totalMs - (Date.now() - current.startedAt)
      if (remaining <= 0) {
        finalizeRetry('timeout')
      } else {
        setRetry(prev => (prev ? { ...prev, remainingMs: remaining } : prev))
      }
    }, 250)
    // 微练窗口挂载即聚焦（供 Esc 生效与键盘可达）。
    if (typeof dialogRef.current?.focus === 'function') dialogRef.current.focus()
    return () => clearInterval(timer)
  }, [retry, finalizeRetry])

  if (!state?.results) {
    return <p className="evidence-panel evp-muted">交卷后才会邀请复盘：此处将展示可核实的学习证据。</p>
  }

  const patchAttribution = (itemId, patch) => {
    setRecord(prev => ({
      ...prev,
      attributions: {
        ...prev.attributions,
        [itemId]: {
          asked: false, text: '', confirmed: false, withdrawn: false, revisions: 0,
          ...prev.attributions?.[itemId],
          ...patch,
        },
      },
    }))
  }

  const confirmAttribution = item => {
    const attr = record.attributions?.[item.id] ?? {}
    const text = String(drafts[item.id] ?? attr.text ?? '').trim()
    if (!text) {
      patchAttribution(item.id, { asked: true })
      return
    }
    patchAttribution(item.id, {
      asked: true,
      confirmed: true,
      withdrawn: false,
      text,
      revisions: (attr.revisions ?? 0) + 1,
    })
    setOpenForm(prev => nextSetWithout(prev, item.id))
    setEditing(prev => nextSetWithout(prev, item.id))
  }

  const toggleExpanded = itemId => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  const startRetry = item => {
    if (retryRef.current) return
    const current = recordRef.current?.microRetry
    if (!current || current.used?.[item.id] || current.budgetMs <= 0) return
    if (recordRef.current?.disputes?.[item.id]?.quarantined) return
    finalizeLockRef.current = false
    const totalMs = Math.min(MICRO_RETRY_MAX_MS, current.budgetMs)
    const snapshot = buildSnapshot(item, state)
    const session = {
      itemId: item.id,
      questionRef: `${item.stageShort}-q${hashRef(item.id)}`,
      stage: item.stage,
      totalMs,
      remainingMs: totalMs,
      startedAt: Date.now(),
      snapshot,
    }
    // 开始即落盘（active）：刷新/关闭后由恢复逻辑扣减，不重发预算。
    setRecord(prev => ({
      ...prev,
      microRetry: {
        ...prev.microRetry,
        active: {
          itemId: session.itemId,
          questionRef: session.questionRef,
          stage: session.stage,
          startedAt: session.startedAt,
          totalMs: session.totalMs,
          snapshot,
        },
      },
    }))
    setRetry(session)
  }

  // 争议隔离（本人主动）：隔离立即中止该题进行中的微练并把本题退出训练；
  // 撤销隔离恢复可选性；不自动推断原因，不自动重试；原始成绩不可修改。
  // 隔离时微练仍在进行 → 终态记 dispute-exit（终态互斥保证恰好一次，与
  // exitWithDispute 先行 finalize 的路径合并，不重复落盘）。
  const toggleDispute = item => {
    const previous = recordRef.current?.disputes?.[item.id] ?? {}
    const quarantined = !previous.quarantined
    if (quarantined && retryRef.current?.itemId === item.id) finalizeRetry('dispute-exit')
    setRecord(prev => ({
      ...prev,
      disputes: {
        ...prev.disputes,
        [item.id]: {
          quarantined,
          restored: !quarantined,
          revisions: (previous.revisions ?? 0) + 1,
        },
      },
    }))
  }

  // 微练窗口内主动「隔离争议并退出」：先以 dispute-exit 终态落盘（终态互斥防止
  // toggleDispute 再触发一次 user-exit），再隔离本题退出训练。
  const exitWithDispute = item => {
    if (retryRef.current?.itemId === item.id) finalizeRetry('dispute-exit')
    toggleDispute(item)
  }

  const copyEvidence = async () => {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
        throw new Error('剪贴板不可用')
      }
      await navigator.clipboard.writeText(evidenceJson)
      setCopyState('已复制（匿名 JSON；仅本地导出，不自动发送）')
    } catch (error) {
      setCopyState(`复制失败：${error?.message ?? '请手动选择上方 JSON 复制'}。`)
    }
  }

  const retryActive = Boolean(retry)
  const summary = state.results

  return (
    <section className="evidence-panel" aria-label="学习证据复盘">
      <h2>学习证据复盘</h2>
      <p className="evp-muted">
        复盘为可选：跳过、不确定、沉默均保留未知，不作推断；只有本人主动填写并确认的原因进入本人归因统计，AI 标签不升级。
      </p>
      <p data-testid="raw-score-immutable">
        {`原始成绩（不可修改）：听力 ${summary.listening?.correct ?? 0}/${summary.listening?.total ?? 0} · 阅读 ${summary.reading?.correct ?? 0}/${summary.reading?.total ?? 0}`}
        {summary.stageSeconds?.reading != null ? ` · 阅读用时 ${Math.round(summary.stageSeconds.reading / 60)} 分钟` : ''}
      </p>
      {saveError && <p role="alert" data-testid="evidence-save-error">{saveError}</p>}
      {restoreNotice && <p data-testid="restore-notice" className="evp-muted">{restoreNotice}</p>}

      {OBJECTIVE_STAGES.map(stage => (
        <div key={stage} className="evp-stage">
          <h3>
            {STAGE_LABELS[stage]}
            {summary[stage]?.expired ? '（超时自动交卷）' : ''}
          </h3>
          {items.filter(item => item.stage === stage).map(item => {
            const attr = record.attributions?.[item.id] ?? {}
            const dispute = isPlainObject(record.disputes?.[item.id]) ? record.disputes[item.id] : {}
            const disputed = Boolean(dispute.quarantined)
            const status = item.answered ? (item.correct ? 'correct' : 'incorrect') : 'unanswered'
            const isOpen = expanded.has(item.id)
            const retryUsed = Boolean(micro.used?.[item.id])
            const showForm = !attr.asked || openForm.has(item.id) || editing.has(item.id)
            return (
              <div key={item.id}>
                <button
                  type="button"
                  className="evp-row"
                  aria-expanded={isOpen}
                  data-testid={`evidence-row-${item.id}`}
                  onClick={() => toggleExpanded(item.id)}
                >
                  {`${STAGE_LABELS[stage]} Q${item.number} · ${item.typeLabel} · ${STATUS_LABELS[status]}`}
                </button>
                {isOpen && (
                  <div className="evp-detail" data-testid={`evidence-detail-${item.id}`}>
                    <p className="evp-muted">{item.sectionTitle}</p>
                    {item.context.paragraphText && (
                      <blockquote className="evp-context">
                        {`原文第 ${item.context.paragraph} 段：${item.context.paragraphText}`}
                      </blockquote>
                    )}
                    {item.context.quote && <blockquote className="evp-quote">{`原文定位引用：${item.context.quote}`}</blockquote>}
                    <p>{item.prompt}</p>
                    {item.instruction && <p className="evp-muted">{item.instruction}</p>}
                    {item.options && (
                      <ul>
                        {item.options.map(option => <li key={option}>{option}</li>)}
                      </ul>
                    )}
                    <p data-testid={`response-${item.id}`}>{`原答：${item.answered ? item.answer : '未作答（跳过）'}`}</p>
                    <p>{`正确答案键：${formatKey(item.key)}`}</p>
                    {item.evidenceText && <p>{`讲解/证据：${item.evidenceText}`}</p>}
                    {item.evidenceMissing && (
                      <p data-testid="evidence-missing">证据不完整：无原文引用或讲解，记 uncertainty，不硬配证据。</p>
                    )}

                    <div className="evp-attribution">
                      {attr.confirmed && !editing.has(item.id) ? (
                        <>
                          <p data-testid={`attribution-${item.id}`}>
                            {`本人归因 · 已确认（来源：本人自述，自愿填写，可编辑、可撤回）：${attr.text}`}
                          </p>
                          <div className="evp-actions">
                            <button type="button" onClick={() => setEditing(prev => nextSetWith(prev, item.id))}>编辑</button>
                            <button type="button" onClick={() => patchAttribution(item.id, {
                              confirmed: false,
                              withdrawn: true,
                              revisions: (attr.revisions ?? 0) + 1,
                            })}
                            >
                              撤回归因
                            </button>
                          </div>
                        </>
                      ) : attr.withdrawn && !showForm ? (
                        <>
                          <p data-testid={`attribution-${item.id}`}>本人归因已撤回 · 不计入归因统计（保留未知，不作推断）。</p>
                          <div className="evp-actions">
                            <button type="button" onClick={() => setOpenForm(prev => nextSetWith(prev, item.id))}>自愿重新填写</button>
                          </div>
                        </>
                      ) : !attr.confirmed && attr.asked && !showForm ? (
                        <>
                          <p data-testid={`attribution-${item.id}`}>未知 · 不作推断（AI 标签不计入本人归因）。</p>
                          <div className="evp-actions">
                            <button type="button" onClick={() => setOpenForm(prev => nextSetWith(prev, item.id))}>自愿填写</button>
                          </div>
                        </>
                      ) : (
                        <>
                          {!attr.asked && <p>当时你是怎么选的？可以说不确定，也可以直接回题。（可选，可跳过）</p>}
                          <textarea
                            aria-label={`本人归因输入（Q${item.number}）`}
                            value={drafts[item.id] ?? attr.text ?? ''}
                            onChange={event => setDrafts(prev => ({ ...prev, [item.id]: event.target.value }))}
                          />
                          <div className="evp-actions">
                            <button type="button" data-testid={`confirm-attribution-${item.id}`} onClick={() => confirmAttribution(item)}>
                              确认归因
                            </button>
                            {!attr.asked && (
                              <button type="button" onClick={() => patchAttribution(item.id, { asked: true })}>跳过</button>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="evp-dispute">
                      <button
                        type="button"
                        data-testid={`dispute-toggle-${item.id}`}
                        aria-pressed={disputed}
                        onClick={() => toggleDispute(item)}
                      >
                        {disputed ? '撤销隔离' : '隔离争议'}
                      </button>
                      {disputed && (
                        <p className="evp-muted" data-testid={`dispute-note-${item.id}`}>
                          已隔离争议：本题退出训练，不自动推断原因、不自动重试；原始成绩保持不可修改。
                        </p>
                      )}
                    </div>

                    <div className="evp-retry">
                      {retryActive && retry.itemId === item.id ? (
                        <p className="evp-muted">微练进行中（独立窗口）：此为独立的一次完成，不计入原成绩、不算进度。</p>
                      ) : (
                        <>
                          <button
                            type="button"
                            data-testid={`retry-start-${item.id}`}
                            disabled={retryActive || retryUsed || micro.budgetMs <= 0 || disputed}
                            onClick={() => startRetry(item)}
                          >
                            {disputed
                              ? '已隔离争议，不进入训练'
                              : retryUsed
                                ? '已用微练（一技一练）'
                                : micro.budgetMs <= 0
                                  ? '零预算，直接返回'
                                  : `开始微练（预算 ${Math.ceil(Math.min(MICRO_RETRY_MAX_MS, micro.budgetMs) / 1000)} 秒）`}
                          </button>
                          {disputed && <p className="evp-muted">本题已隔离：不进入训练；撤销隔离后是否重练由本人决定（不自动重试）。</p>}
                          {!disputed && micro.budgetMs <= 0 && <p className="evp-muted">微练预算已用完，直接返回原题。</p>}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ))}

      {retry && (() => {
        const retryItem = items.find(entry => entry.id === retry.itemId)
        if (!retryItem) return null
        // 原答展示取开始微练时的快照（originalAnswer），不用 props 上后来可能被修改的答案。
        const snapshotAnswer = isPlainObject(retry.snapshot) && retry.snapshot.originalAnswer !== undefined
          ? retry.snapshot.originalAnswer
          : null
        const originalAnswerText = snapshotAnswer !== null
          ? (snapshotAnswer ? snapshotAnswer : '未作答')
          : (retryItem.answered ? retryItem.answer : '未作答')
        // 焦点圈定：Tab 循环留在独立窗口内，不允许 Tab 落到背景页面。
        const trapTab = event => {
          if (event.key !== 'Tab' || typeof document === 'undefined') return
          const container = dialogRef.current
          if (!container) return
          const focusables = Array.from(
            container.querySelectorAll('button, textarea, input, select, [tabindex]:not([tabindex="-1"])'),
          ).filter(node => !node.disabled)
          if (focusables.length === 0) return
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        return (
          <div
            className="evp-overlay"
            data-testid="retry-overlay"
            onKeyDown={event => {
              if (event.key === 'Escape') finalizeRetry('user-exit')
              trapTab(event)
            }}
          >
            <div
              className="evp-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="一技一练（独立窗口）"
              tabIndex={-1}
              ref={dialogRef}
            >
              <div data-testid="retry-session">
                <p>一技一练（单层 · 无 AI）：预算内重新推导本题，原答保持不变；此为独立的一次完成，不计入原成绩、不算进度。</p>
                <p data-testid="retry-countdown">{`剩余 ${Math.ceil(retry.remainingMs / 1000)} 秒`}</p>
                <div className="evp-retry-prompt">
                  <p className="evp-muted">{`${STAGE_LABELS[retryItem.stage] ?? retryItem.stage} Q${retryItem.number} · ${retryItem.typeLabel}`}</p>
                  <p data-testid="retry-original-prompt">{retryItem.prompt}</p>
                  {retryItem.instruction && <p className="evp-muted">{retryItem.instruction}</p>}
                  {retryItem.options && (
                    <ul>
                      {retryItem.options.map(option => <li key={option}>{option}</li>)}
                    </ul>
                  )}
                </div>
                <p>{`原答（不变）：${originalAnswerText}`}</p>
                <textarea
                  aria-label="微练草稿区（不改变已提交答案）"
                  value={drafts[`retry:${retryItem.id}`] ?? ''}
                  onChange={event => setDrafts(prev => ({ ...prev, [`retry:${retryItem.id}`]: event.target.value }))}
                />
                <div>
                  <input
                    aria-label="自愿一次作答（不改变原答，不计入成绩）"
                    data-testid="retry-answer-input"
                    value={drafts[`retry-answer:${retryItem.id}`] ?? ''}
                    onChange={event => setDrafts(prev => ({ ...prev, [`retry-answer:${retryItem.id}`]: event.target.value }))}
                  />
                  <button
                    type="button"
                    data-testid="retry-submit"
                    onClick={() => finalizeRetry('submitted')}
                  >
                    提交作答（一次即结束）
                  </button>
                </div>
                {saveError && <p role="alert" data-testid="retry-save-error">本地快照保存失败：{saveError}</p>}
                <div className="evp-actions">
                  <button type="button" data-testid="retry-complete" onClick={() => finalizeRetry('completed')}>已完成</button>
                  <button type="button" data-testid="retry-unknown" onClick={() => finalizeRetry('unknown-skip')}>不确定 / 跳过</button>
                  <button type="button" data-testid="retry-dispute-exit" onClick={() => exitWithDispute(retryItem)}>隔离争议并退出</button>
                  <button type="button" data-testid="retry-exit" onClick={() => finalizeRetry('user-exit')}>回原题</button>
                </div>
                <p className="evp-muted">
                  按任一出口（提交 / 已完成 / 不确定 / 隔离争议 / 回原题 / Esc / 到限）即结束本次微练并回原题；
                  自愿作答不判分、不计对错、不进匿名导出；每次微练只有一次终态，不会反复弹出。
                </p>
              </div>
            </div>
          </div>
        )
      })()}

      {writingRows.length > 0 && (
        <div className="evp-stage">
          <h3>写作</h3>
          {writingRows.map(row => (
            <p key={row.id ?? row.taskNumber}>
              {`写作 Task ${row.taskNumber} · ${row.words}/${row.minWords} 词 · ${row.met ? '达到最低词数' : '未达最低词数'}`}
            </p>
          ))}
          <p className="evp-muted">写作无客观答案键，仅词数证据；不设本人归因与微练。</p>
        </div>
      )}

      <div className="evp-export">
        <h3>匿名学习证据导出</h3>
        <p className="evp-muted">版本化最小匿名事件（协议 v2）：不含原文、原答、笔记与身份；争议仅匿名观察计数（隔离/撤销/退出训练），无争议文本。仅本地预览/复制，不联网、不自动分享。</p>
        <pre data-testid="evidence-json">{evidenceJson}</pre>
        <div className="evp-actions">
          <button type="button" data-testid="copy-evidence" onClick={copyEvidence}>复制匿名证据 JSON</button>
        </div>
        {copyState && <p data-testid="copy-state">{copyState}</p>}
      </div>
    </section>
  )
}

function nextSetWith(prev, value) {
  const next = new Set(prev)
  next.add(value)
  return next
}

function nextSetWithout(prev, value) {
  const next = new Set(prev)
  next.delete(value)
  return next
}
