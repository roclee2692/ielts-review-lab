// 机考总控（conductor）：听力 → 阅读 → 写作 自动流转；可信精选听读（paired）
// 只有听力 → 阅读两阶段，阅读结束直接统一交卷（无写作阶段/写作证据）。
// 界面层（ExamRunner）只把 paperLibrary 精确身份校验通过且 kind=paired 的
// 完整 40/40 卷以 trustedPaired=true 交给 resolveExamStages；其余任何卷
// （含结构相近的导入残卷）一律走标准三阶段，绝不凭结构猜测进入两阶段。
// - 一次考前预检（preflight 由界面层负责，本模块只管开考后的状态机）
// - 阅读/写作按配置时长限时；听力由音频驱动，播完后的检查期以 data.listening.reviewDeadline
//   （绝对墙钟）标记，由 Listening 组件写回、本模块负责超时流转与暂停冻结
// - 时间一律用墙钟绝对值：刷新/休眠后按真实时间恢复，超时自动流转
// - 休眠溢出按「精确的旧 deadline」结算：溢出直接吃掉下一阶段配额，绝不补时
// - 严格模式无暂停；练习模式可暂停（冻结剩余时间/检查期，恢复时重设 deadline）
// - 每次作答都本地持久化快照；存储失败给出可重试的错误
// - 仅在最后一部分结束/超时后统一提交一次（幂等），之后不再改动结果
// - 快照只存作答状态（examId/examTitle 标识卷别），不存试卷原文与音频，跨次尝试互不残留

import { scoreSection, writingEvidence, countWords } from './scoring.js'

export const EXAM_SNAPSHOT_KEY = 'irl-exam-session-v2'
export const STAGES = ['listening', 'reading', 'writing']
export const PAIRED_STAGES = ['listening', 'reading']
export const STAGE_LABELS = { listening: '听力', reading: '阅读', writing: '写作' }
export const LISTENING_REVIEW_SECONDS = 120

const FALLBACK_MINUTES = { listening: 30, reading: 60, writing: 60 }

export function stageDurationMs(exam, stage) {
  const minutes = Number(exam?.durationMinutes?.[stage])
  const value = Number.isFinite(minutes) && minutes > 0 ? minutes : FALLBACK_MINUTES[stage]
  return Math.round(value * 60 * 1000)
}

export function flattenQuestions(exam, stage) {
  if (stage === 'listening') return (exam?.listening?.parts ?? []).flatMap(part => part.questions ?? [])
  if (stage === 'reading') return (exam?.reading?.passages ?? []).flatMap(passage => passage.questions ?? [])
  return []
}

// 阶段表规范化：只认 STAGES 内的阶段并按标准顺序输出；缺席/非法一律回落标准三阶段，
// 保证旧快照（无 stages 字段）与标准整卷行为逐字不变。
function normalizeStages(stages) {
  if (!Array.isArray(stages) || stages.length === 0) return [...STAGES]
  const picked = STAGES.filter(stage => stages.includes(stage))
  return picked.length > 0 ? picked : [...STAGES]
}

export function stagesForState(state) {
  return normalizeStages(state?.stages)
}

// 按卷派生阶段表：仅当调用方已证明本卷可信（注册表精确对象）且 kind=paired、
// 听力/阅读题目实数皆为 40 时才走听读两阶段；任何不满足者都是标准三阶段。
export function resolveExamStages(exam, { trustedPaired = false } = {}) {
  if (
    trustedPaired
    && exam?.kind === 'paired'
    && flattenQuestions(exam, 'listening').length === 40
    && flattenQuestions(exam, 'reading').length === 40
  ) {
    return [...PAIRED_STAGES]
  }
  return [...STAGES]
}

function createStageData(exam) {
  const writingAnswers = {}
  for (const task of [exam?.writing?.task1, exam?.writing?.task2]) {
    if (task?.id) writingAnswers[task.id] = ''
  }
  return {
    listening: { answers: {}, flags: {}, index: 0, notes: '', audioDone: false, reviewDeadline: null },
    reading: { answers: {}, flags: {}, index: 0, notes: '' },
    writing: { answers: writingAnswers, flags: {}, index: 0, notes: '' },
  }
}

// 每次开考生成唯一 attemptId：交卷历史按它归档，重开新卷不会覆盖旧成绩。
function makeAttemptId(now) {
  const rand = Math.random().toString(36).slice(2, 8)
  return `att-${now}-${rand}`
}

export function startExam({ exam, strict, stages, wallNow = Date.now }) {
  const now = wallNow()
  return {
    version: 1,
    attemptId: makeAttemptId(now),
    examId: exam?.id ?? '',
    examTitle: exam?.title ?? '',
    stages: normalizeStages(stages),
    strict: Boolean(strict),
    phase: 'running',
    stageIndex: 0,
    durations: {
      listening: stageDurationMs(exam, 'listening'),
      reading: stageDurationMs(exam, 'reading'),
      writing: stageDurationMs(exam, 'writing'),
    },
    stageStartedAt: { listening: now, reading: null, writing: null },
    stageFinishedAt: { listening: null, reading: null, writing: null },
    stageExpired: { listening: false, reading: false, writing: false },
    deadline: { listening: null, reading: null, writing: null },
    pausedAt: null,
    pausedRemainingMs: null,
    data: createStageData(exam),
    submittedAt: null,
    results: null,
  }
}

export function currentStage(state) {
  const stages = stagesForState(state)
  return stages[state?.stageIndex ?? 0] ?? stages[0] ?? 'listening'
}

// 当前阶段剩余毫秒；听力为 null（音频驱动）；暂停时返回冻结值。
export function remainingMs(state, wallNowMs = Date.now()) {
  if (!state || state.phase !== 'running') return 0
  if (currentStage(state) === 'listening') return null
  if (state.pausedAt != null) return state.pausedRemainingMs ?? 0
  const stage = currentStage(state)
  const deadline = state.deadline[stage]
  if (deadline == null) return null
  return Math.max(0, deadline - wallNowMs)
}

// 推进到下一阶段（或最终提交）。fromStage 用于防止竞态/重复回调造成连跳；
// attempt 是调用点捕获的尝试号：同一 attempt 的重复/迟到回调（即使阶段恰好已流转）也直接拒绝。
export function advance(state, { fromStage = null, expired = false, exam = null, wallNow = Date.now, attempt = null } = {}) {
  if (!state || state.phase !== 'running') return state
  if (attempt != null && state.lastAttempt === attempt) return state
  const stage = currentStage(state)
  if (fromStage && fromStage !== stage) return state
  const now = wallNow()
  const next = {
    ...state,
    lastAttempt: attempt ?? state.lastAttempt ?? null,
    stageFinishedAt: { ...state.stageFinishedAt, [stage]: now },
    stageExpired: { ...state.stageExpired, [stage]: Boolean(expired) },
    pausedAt: null,
    pausedRemainingMs: null,
  }
  const stages = stagesForState(state)
  if (state.stageIndex < stages.length - 1) {
    const nextStage = stages[state.stageIndex + 1]
    next.stageIndex = state.stageIndex + 1
    next.stageStartedAt = { ...state.stageStartedAt, [nextStage]: now }
    next.deadline = { ...state.deadline, [nextStage]: now + state.durations[nextStage] }
    return next
  }
  return finalize(next, exam, now)
}

function finalize(state, exam, now) {
  if (state.results) return state // 统一提交幂等：结果只算一次
  return {
    ...state,
    phase: 'finished',
    submittedAt: now,
    results: exam ? computeResults(state, exam) : null,
  }
}

function stageDeadlineOf(state, stage) {
  if (stage === 'listening') return state.data?.listening?.reviewDeadline ?? null
  return state.deadline[stage] ?? null
}

// 每秒推进：检查当前限时阶段是否超时（墙钟判定，刷新/休眠后也能正确过期）。
// 听力阶段检查的是检查期 reviewDeadline（音频播放期间没有 deadline，不动作）。
// 溢出按精确的旧 deadline 结算：阅读溢出 75 分钟也会在同一次 tick 内链式结算到底
//（阅读 → 写作 → 交卷），交卷时刻 = 写作 deadline，绝不按唤醒时刻补时。
export function tickExam(state, exam, wallNowMs = Date.now()) {
  if (!state || state.phase !== 'running') return state
  let next = state
  for (let guard = 0; guard <= STAGES.length; guard += 1) {
    if (next.phase !== 'running' || next.pausedAt != null) break
    const stage = currentStage(next)
    const deadline = stageDeadlineOf(next, stage)
    if (deadline == null || wallNowMs < deadline) break
    next = advance(next, { expired: true, exam, wallNow: () => deadline })
  }
  return next
}

export function pauseExam(state, wallNow = Date.now) {
  if (!state || state.strict || state.phase !== 'running' || state.pausedAt != null) return state
  const now = wallNow()
  if (currentStage(state) === 'listening') {
    // 听力：冻结检查期剩余时间（音频播放期间没有 reviewDeadline，只挂暂停标记）
    const reviewDeadline = state.data?.listening?.reviewDeadline ?? null
    const remaining = reviewDeadline == null ? null : Math.max(0, reviewDeadline - now)
    return { ...state, pausedAt: now, pausedRemainingMs: remaining }
  }
  const stage = currentStage(state)
  const deadline = state.deadline[stage]
  const remaining = deadline == null ? 0 : Math.max(0, deadline - now)
  return { ...state, pausedAt: now, pausedRemainingMs: remaining }
}

export function resumeExam(state, wallNow = Date.now) {
  if (!state || state.pausedAt == null) return state
  const now = wallNow()
  if (currentStage(state) === 'listening') {
    // 听力：按冻结的剩余值重设检查期 deadline；暂停时还在放音频则维持 null
    const reviewDeadline = state.pausedRemainingMs == null ? null : now + state.pausedRemainingMs
    return {
      ...state,
      pausedAt: null,
      pausedRemainingMs: null,
      data: { ...state.data, listening: { ...state.data.listening, reviewDeadline } },
    }
  }
  const stage = currentStage(state)
  const deadline = state.deadline[stage] == null ? null : now + (state.pausedRemainingMs ?? 0)
  return { ...state, pausedAt: null, pausedRemainingMs: null, deadline: { ...state.deadline, [stage]: deadline } }
}

// 未作答/未完成清单：听力与阅读按空题号，写作按未达最低词数的任务。
export function stageIncomplete(state, exam) {
  const stage = currentStage(state)
  const data = state?.data?.[stage]
  if (!data) return []
  if (stage === 'writing') {
    const tasks = [exam?.writing?.task1, exam?.writing?.task2].filter(Boolean)
    return tasks
      .filter(task => countWords(data.answers?.[task.id] ?? '') < (task.minWords ?? 0))
      .map(task => `Task ${task.taskNumber}`)
  }
  return flattenQuestions(exam, stage)
    .filter(question => String(data.answers?.[question.id] ?? '').trim() === '')
    .map(question => `第 ${question.number} 题`)
}

export function computeResults(state, exam) {
  if (state?.results) return state.results
  if (!state || !exam) return null
  const stages = stagesForState(state)
  const listening = scoreSection(flattenQuestions(exam, 'listening'), state.data.listening.answers)
  const reading = scoreSection(flattenQuestions(exam, 'reading'), state.data.reading.answers)
  // 无写作阶段（可信听读两阶段）不产出写作证据：成绩里没有写作项，绝不伪造空分数。
  const writing = stages.includes('writing') ? writingEvidence(exam.writing, state.data.writing.answers) : []
  const stageSeconds = {}
  for (const stage of stages) {
    const start = state.stageStartedAt[stage]
    const end = state.stageFinishedAt[stage] ?? state.submittedAt
    stageSeconds[stage] = start != null && end != null ? Math.max(0, Math.round((end - start) / 1000)) : null
  }
  const expired = {}
  for (const stage of stages) expired[stage] = Boolean(state.stageExpired?.[stage])
  return { listening, reading, writing, stageSeconds, expired }
}

// ---- 快照持久化：每次作答都保存；写入失败重试一次并把错误暴露给界面 ----

function defaultStorage() {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

export function saveSnapshot(state, storage = defaultStorage()) {
  if (!storage) return { ok: false, error: '本地存储不可用，考试进度无法保存。' }
  let lastError = ''
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      storage.setItem(EXAM_SNAPSHOT_KEY, JSON.stringify(state))
      return { ok: true, error: null }
    } catch (error) {
      lastError = error?.message ?? String(error)
    }
  }
  return { ok: false, error: `考试进度保存失败：${lastError}。可点击「重试保存」，或先复制成绩备份。` }
}

export function loadSnapshot(storage = defaultStorage()) {
  if (!storage) return null
  try {
    const raw = storage.getItem(EXAM_SNAPSHOT_KEY)
    if (!raw) return null
    const state = JSON.parse(raw)
    if (state?.version !== 1 || typeof state.examId !== 'string' || !state.examId) return null
    if (state.phase !== 'running' && state.phase !== 'finished') return null
    // 阶段数以快照自带 stages 为准（听读两阶段快照 stageIndex 只到 1）；旧快照无此字段回落三阶段。
    const stages = normalizeStages(state.stages)
    if (!Number.isInteger(state.stageIndex) || state.stageIndex < 0 || state.stageIndex >= stages.length) return null
    if (!state.data?.listening || !state.data?.reading || !state.data?.writing) return null
    return state
  } catch {
    return null
  }
}

export function clearSnapshot(storage = defaultStorage()) {
  if (!storage) return
  try {
    storage.removeItem(EXAM_SNAPSHOT_KEY)
  } catch {
    // 存储不可用时静默：无快照等于无需清理
  }
}

// ---- 交卷历史：按唯一 attemptId 归档，重开新卷/清快照都不会抹掉旧成绩 ----

export const EXAM_HISTORY_KEY = 'irl-exam-history-v1'
const EXAM_HISTORY_LIMIT = 50

export function saveAttemptRecord(state, storage = defaultStorage()) {
  if (!storage) return { ok: false, error: '本地存储不可用，历史成绩无法保存。' }
  if (!state || state.phase !== 'finished' || !state.attemptId || !state.results) {
    return { ok: false, error: null }
  }
  try {
    const byId = new Map(loadAttemptHistory(storage).map(item => [item.attemptId, item]))
    byId.set(state.attemptId, {
      attemptId: state.attemptId,
      examId: state.examId,
      examTitle: state.examTitle,
      strict: Boolean(state.strict),
      submittedAt: state.submittedAt ?? Date.now(),
      results: state.results,
    })
    const trimmed = [...byId.values()]
      .sort((a, b) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0))
      .slice(-EXAM_HISTORY_LIMIT)
    storage.setItem(EXAM_HISTORY_KEY, JSON.stringify(trimmed))
    return { ok: true, error: null }
  } catch (error) {
    return { ok: false, error: `历史成绩保存失败：${error?.message ?? String(error)}` }
  }
}

export function loadAttemptHistory(storage = defaultStorage()) {
  if (!storage) return []
  try {
    const raw = storage.getItem(EXAM_HISTORY_KEY)
    const list = raw ? JSON.parse(raw) : []
    if (!Array.isArray(list)) return []
    return list.filter(item => item && typeof item.attemptId === 'string' && item.results)
  } catch {
    return []
  }
}
