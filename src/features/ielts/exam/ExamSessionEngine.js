export const EXAM_SESSION_STORAGE_KEY = 'irl-exam-session-v1'
export const PERSIST_ERROR_MESSAGE = '计时状态保存失败，请检查本地存储空间并及时备份。'

const BACKWARD_CLOCK_THRESHOLD_MS = -5000
const SLEEP_RECOVERY_THRESHOLD_MS = 300000
const DEFAULT_TICK_INTERVAL_MS = 1000
const MIN_DURATION_MS = 1000
const MAX_DURATION_MS = 180 * 60 * 1000

export const SUBJECT_CONFIGS = Object.freeze({
  reading: Object.freeze({
    subject: 'reading',
    label: '阅读',
    shortPrefix: 'R',
    sectionCount: 3,
    sectionLabels: Object.freeze(['Passage 1', 'Passage 2', 'Passage 3']),
    durationMs: 60 * 60 * 1000,
  }),
  listening: Object.freeze({
    subject: 'listening',
    label: '听力',
    shortPrefix: 'L',
    sectionCount: 4,
    sectionLabels: Object.freeze(['Part 1', 'Part 2', 'Part 3', 'Part 4']),
    durationMs: 30 * 60 * 1000,
  }),
  writing: Object.freeze({
    subject: 'writing',
    label: '写作',
    shortPrefix: 'T',
    sectionCount: 2,
    sectionLabels: Object.freeze(['Task 1', 'Task 2']),
    durationMs: 60 * 60 * 1000,
  }),
})

const VALID_ENVIRONMENTS = new Set(['native', 'companion'])
const VALID_MODES = new Set(['strict', 'practice'])
const VALID_STATUSES = new Set(['idle', 'running', 'paused', 'finished', 'expired'])

let fallbackIdCounter = 0

function createId(prefix, wallNow) {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`
  }
  fallbackIdCounter += 1
  return `${prefix}-${wallNow()}-${fallbackIdCounter}`
}

function getDefaultMonotonicNow() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now()
  }
  return Date.now()
}

function getDefaultStorage() {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

function resolveSubjectConfig(subject) {
  return SUBJECT_CONFIGS[subject] || SUBJECT_CONFIGS.reading
}

function clampSection(index, sectionCount) {
  if (!Number.isFinite(index)) return 0
  return Math.min(sectionCount - 1, Math.max(0, Math.trunc(index)))
}

function clampDuration(durationMs, fallbackMs) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return fallbackMs
  return Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, Math.round(durationMs)))
}

function normalizeSectionLabels(labels, config) {
  if (Array.isArray(labels) && labels.length === config.sectionCount) {
    return labels.map((label, idx) =>
      typeof label === 'string' && label.trim() ? label.trim() : config.sectionLabels[idx],
    )
  }
  return config.sectionLabels.slice()
}

function normalizeQuestion(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  const int = Math.trunc(num)
  return int >= 1 ? int : null
}

function sumArray(arr) {
  let total = 0
  for (let i = 0; i < arr.length; i += 1) {
    total += arr[i]
  }
  return total
}

function freezeState(raw) {
  return Object.freeze({
    ...raw,
    sectionLabels: Object.freeze(raw.sectionLabels.slice()),
    sectionElapsedMs: Object.freeze(raw.sectionElapsedMs.slice()),
    difficultyMarks: Object.freeze(raw.difficultyMarks.map((item) => Object.freeze({ ...item }))),
    replays: Object.freeze(raw.replays.map((item) => Object.freeze({ ...item }))),
  })
}

function createIdleState(subject = 'reading', revision = 0, floatingTimerEnabled = false) {
  const config = resolveSubjectConfig(subject)
  return freezeState({
    sessionId: null,
    revision,
    subject: config.subject,
    examId: null,
    examTitle: '',
    environment: 'native',
    mode: 'strict',
    currentSection: 0,
    sectionCount: config.sectionCount,
    sectionLabels: config.sectionLabels.slice(),
    currentQuestion: null,
    durationMs: config.durationMs,
    elapsedMs: 0,
    remainingMs: config.durationMs,
    sectionElapsedMs: Array(config.sectionCount).fill(0),
    startedAt: null,
    deadline: null,
    pausedAt: null,
    pauseCount: 0,
    totalPausedMs: 0,
    status: 'idle',
    difficultyMarks: [],
    replays: [],
    interrupted: false,
    clockAnomaly: null,
    lastCheckpointAt: null,
    persistError: null,
    floatingTimerEnabled: Boolean(floatingTimerEnabled),
  })
}

function toSerializableState(state) {
  return {
    sessionId: state.sessionId,
    revision: state.revision,
    subject: state.subject,
    examId: state.examId,
    examTitle: state.examTitle,
    environment: state.environment,
    mode: state.mode,
    currentSection: state.currentSection,
    sectionCount: state.sectionCount,
    sectionLabels: state.sectionLabels.slice(),
    currentQuestion: state.currentQuestion,
    durationMs: state.durationMs,
    elapsedMs: state.elapsedMs,
    remainingMs: state.remainingMs,
    sectionElapsedMs: state.sectionElapsedMs.slice(),
    startedAt: state.startedAt,
    deadline: state.deadline,
    pausedAt: state.pausedAt,
    pauseCount: state.pauseCount,
    totalPausedMs: state.totalPausedMs,
    status: state.status,
    difficultyMarks: state.difficultyMarks.map((item) => ({ ...item })),
    replays: state.replays.map((item) => ({ ...item })),
    interrupted: state.interrupted,
    clockAnomaly: state.clockAnomaly,
    lastCheckpointAt: state.lastCheckpointAt,
    floatingTimerEnabled: state.floatingTimerEnabled,
  }
}

export function toNativeExamState(state) {
  return {
    sessionId: state.sessionId,
    revision: state.revision,
    subject: state.subject,
    examId: state.examId,
    examTitle: state.examTitle,
    environment: state.environment,
    mode: state.mode,
    currentSection: state.currentSection,
    sectionCount: state.sectionCount,
    sectionLabels: state.sectionLabels.slice(),
    currentQuestion: state.currentQuestion,
    durationMs: state.durationMs,
    elapsedMs: state.elapsedMs,
    remainingMs: state.remainingMs,
    sectionElapsedMs: state.sectionElapsedMs.slice(),
    deadline: state.deadline,
    status: state.status,
    difficultyCount: state.difficultyMarks.length,
    interrupted: state.interrupted,
    clockAnomaly: state.clockAnomaly,
    floatingTimerEnabled: state.floatingTimerEnabled,
  }
}

function normalizeDifficultyMarks(marks, sectionCount) {
  if (!Array.isArray(marks)) return []
  return marks
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry, idx) => ({
      id: typeof entry.id === 'string' && entry.id ? entry.id : `mark-restored-${idx}`,
      section: clampSection(Number(entry.section), sectionCount),
      question: normalizeQuestion(entry.question),
      atElapsedMs: Number.isFinite(entry.atElapsedMs) ? Math.max(0, Math.round(entry.atElapsedMs)) : 0,
      wallAt: Number.isFinite(entry.wallAt) ? Math.round(entry.wallAt) : 0,
      note: typeof entry.note === 'string' ? entry.note : '',
    }))
}

function normalizeReplays(replays, sectionCount) {
  if (!Array.isArray(replays)) return []
  return replays
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => ({
      section: clampSection(Number(entry.section), sectionCount),
      atElapsedMs: Number.isFinite(entry.atElapsedMs) ? Math.max(0, Math.round(entry.atElapsedMs)) : 0,
      wallAt: Number.isFinite(entry.wallAt) ? Math.round(entry.wallAt) : 0,
    }))
}

function normalizeSectionElapsed(rawSectionElapsed, sectionCount, durationMs, fallbackElapsed) {
  const result = Array(sectionCount).fill(0)
  if (Array.isArray(rawSectionElapsed)) {
    let budget = durationMs
    for (let i = 0; i < sectionCount; i += 1) {
      const val = Number(rawSectionElapsed[i])
      const clean = Number.isFinite(val) && val > 0 ? Math.min(budget, Math.round(val)) : 0
      result[i] = clean
      budget = Math.max(0, budget - clean)
    }
    return result
  }
  if (Number.isFinite(fallbackElapsed) && fallbackElapsed > 0) {
    result[0] = Math.min(durationMs, Math.round(fallbackElapsed))
  }
  return result
}

export function createExamSessionEngine(options = {}) {
  const storageKey = options.storageKey || EXAM_SESSION_STORAGE_KEY
  const storage = options.storage !== undefined ? options.storage : getDefaultStorage()
  const monotonicNow = typeof options.monotonicNow === 'function' ? options.monotonicNow : getDefaultMonotonicNow
  const wallNow = typeof options.wallNow === 'function' ? options.wallNow : () => Date.now()
  const tickIntervalMs =
    Number.isFinite(options.tickIntervalMs) && options.tickIntervalMs > 0
      ? options.tickIntervalMs
      : DEFAULT_TICK_INTERVAL_MS
  const onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null

  let state = createIdleState('reading', 0, false)
  let segmentStartMono = null
  let sectionBaseElapsedMs = state.sectionElapsedMs.slice()
  let pauseMonoAt = null
  let intervalId = null
  let destroyed = false
  const listeners = new Set()

  function stopTicker() {
    if (intervalId !== null) {
      globalThis.clearInterval(intervalId)
      intervalId = null
    }
  }

  function startTicker() {
    stopTicker()
    if (destroyed) return
    intervalId = globalThis.setInterval(() => {
      if (destroyed || state.status !== 'running') {
        stopTicker()
        return
      }
      tickLive()
    }, tickIntervalMs)
  }

  function notifyListeners() {
    if (onStateChange) {
      try {
        onStateChange(state)
      } catch {
        // Keep engine resilient to observer errors.
      }
    }
    for (const listener of listeners) {
      try {
        listener(state)
      } catch {
        // Keep other listeners updating even if one subscriber throws.
      }
    }
  }

  function mirrorNativeCheckpoint(text) {
    try {
      const bank = globalThis.window?.webkit?.messageHandlers?.bank
      if (bank && typeof bank.postMessage === 'function') {
        const res = bank.postMessage({ op: 'checkpoint', key: storageKey, text })
        if (res && typeof res.catch === 'function') res.catch(() => {})
      }
    } catch {
      // Non-blocking native disk checkpoint mirror
    }
  }

  function writeStorage(nextDraft, shouldRemove = false) {
    if (!storage) {
      return nextDraft
    }
    if (shouldRemove) {
      try {
        storage.removeItem(storageKey)
        mirrorNativeCheckpoint('null')
        return { ...nextDraft, persistError: null }
      } catch {
        return { ...nextDraft, persistError: PERSIST_ERROR_MESSAGE }
      }
    }
    const checkpointAt = Math.round(wallNow())
    const draftWithCheckpoint = {
      ...nextDraft,
      lastCheckpointAt: checkpointAt,
      persistError: null,
    }
    try {
      const serialized = JSON.stringify(toSerializableState(draftWithCheckpoint))
      storage.setItem(storageKey, serialized)
      mirrorNativeCheckpoint(serialized)
      return draftWithCheckpoint
    } catch {
      return {
        ...nextDraft,
        lastCheckpointAt: state.lastCheckpointAt,
        persistError: PERSIST_ERROR_MESSAGE,
      }
    }
  }

  function commit(nextDraft, { persist = true, removeStorage = false } = {}) {
    const withRev = {
      ...nextDraft,
      revision: state.revision + 1,
    }
    const finalized = persist ? writeStorage(withRev, removeStorage) : withRev
    state = freezeState(finalized)
    notifyListeners()
    return state
  }

  function computeLiveProgress() {
    if (state.status !== 'running' || segmentStartMono === null) {
      return {
        sectionElapsedMs: state.sectionElapsedMs.slice(),
        elapsedMs: state.elapsedMs,
        remainingMs: state.remainingMs,
        expired: false,
      }
    }
    const monoDelta = Math.max(0, Math.round(monotonicNow() - segmentStartMono))
    const baseTotal = sumArray(sectionBaseElapsedMs)
    const remainingBudget = Math.max(0, state.durationMs - baseTotal)
    const appliedDelta = Math.min(remainingBudget, monoDelta)
    const nextSections = sectionBaseElapsedMs.slice()
    nextSections[state.currentSection] = nextSections[state.currentSection] + appliedDelta
    const elapsedMs = baseTotal + appliedDelta
    const remainingMs = Math.max(0, state.durationMs - elapsedMs)
    return {
      sectionElapsedMs: nextSections,
      elapsedMs,
      remainingMs,
      expired: remainingMs <= 0,
    }
  }

  function tickLive() {
    if (state.status !== 'running') return state
    const live = computeLiveProgress()
    const nowWall = Math.round(wallNow())
    if (live.expired) {
      stopTicker()
      segmentStartMono = null
      sectionBaseElapsedMs = live.sectionElapsedMs.slice()
      return commit({
        ...state,
        sectionElapsedMs: live.sectionElapsedMs,
        elapsedMs: live.elapsedMs,
        remainingMs: 0,
        deadline: null,
        status: 'expired',
      })
    }
    return commit({
      ...state,
      sectionElapsedMs: live.sectionElapsedMs,
      elapsedMs: live.elapsedMs,
      remainingMs: live.remainingMs,
      deadline: nowWall + live.remainingMs,
    })
  }

  function flushCheckpoint() {
    if (destroyed || state.status === 'idle') return state
    if (state.status === 'running') {
      return tickLive()
    }
    return commit({ ...state })
  }

  function computePausedDelta() {
    if (pauseMonoAt !== null) {
      return Math.max(0, Math.round(monotonicNow() - pauseMonoAt))
    }
    if (state.pausedAt !== null) {
      return Math.max(0, Math.round(wallNow() - state.pausedAt))
    }
    return 0
  }

  function handleStart(payload = {}) {
    const config = resolveSubjectConfig(payload?.subject)
    const durationOverride =
      payload?.durationMs !== undefined
        ? Number(payload.durationMs)
        : payload?.durationMinutes !== undefined
          ? Number(payload.durationMinutes) * 60 * 1000
          : config.durationMs
    const durationMs = clampDuration(durationOverride, config.durationMs)
    const sectionLabels = normalizeSectionLabels(payload?.sectionLabels, config)
    const currentSection = clampSection(Number(payload?.currentSection ?? 0), config.sectionCount)
    const environment = VALID_ENVIRONMENTS.has(payload?.environment) ? payload.environment : 'native'
    const mode = VALID_MODES.has(payload?.mode) ? payload.mode : 'strict'
    const nowWall = Math.round(wallNow())
    const initialSections = Array.isArray(payload?.sectionElapsedMs)
      ? normalizeSectionElapsed(payload.sectionElapsedMs, config.sectionCount, durationMs, 0)
      : Array(config.sectionCount).fill(0)
    const initialElapsed = sumArray(initialSections)
    const initialRemaining = Math.max(0, durationMs - initialElapsed)
    const startFinished = payload?.finished === true
    const startPaused = !startFinished && (payload?.startPaused === true || initialRemaining === 0)
    const initialStatus = startFinished ? 'finished' : initialRemaining === 0 ? 'expired' : startPaused ? 'paused' : 'running'

    segmentStartMono = initialStatus === 'running' ? monotonicNow() : null
    sectionBaseElapsedMs = initialSections.slice()
    pauseMonoAt = initialStatus === 'paused' ? monotonicNow() : null

    const nextState = commit({
      sessionId:
        typeof payload?.sessionId === 'string' && payload.sessionId.trim()
          ? payload.sessionId.trim()
          : createId('exam', wallNow),
      subject: config.subject,
      examId: typeof payload?.examId === 'string' && payload.examId.trim() ? payload.examId.trim() : null,
      examTitle: typeof payload?.examTitle === 'string' ? payload.examTitle.trim() : '',
      environment,
      mode,
      currentSection,
      sectionCount: config.sectionCount,
      sectionLabels,
      currentQuestion: normalizeQuestion(payload?.currentQuestion),
      durationMs,
      elapsedMs: initialElapsed,
      remainingMs: initialRemaining,
      sectionElapsedMs: initialSections,
      startedAt: nowWall,
      deadline: initialStatus === 'running' ? nowWall + initialRemaining : null,
      pausedAt: initialStatus === 'paused' ? nowWall : null,
      pauseCount: 0,
      totalPausedMs: 0,
      status: initialStatus,
      difficultyMarks: [],
      replays: [],
      interrupted: false,
      clockAnomaly: null,
      lastCheckpointAt: nowWall,
      persistError: null,
      floatingTimerEnabled:
        typeof payload?.floatingTimerEnabled === 'boolean'
          ? payload.floatingTimerEnabled
          : state.floatingTimerEnabled,
    })

    if (initialStatus === 'running') startTicker()
    else stopTicker()
    return nextState
  }

  function handlePause() {
    if (state.status !== 'running') return state
    const live = computeLiveProgress()
    const nowWall = Math.round(wallNow())
    stopTicker()
    segmentStartMono = null
    sectionBaseElapsedMs = live.sectionElapsedMs.slice()

    if (live.expired) {
      pauseMonoAt = null
      return commit({
        ...state,
        sectionElapsedMs: live.sectionElapsedMs,
        elapsedMs: live.elapsedMs,
        remainingMs: 0,
        deadline: null,
        status: 'expired',
      })
    }

    pauseMonoAt = monotonicNow()
    return commit({
      ...state,
      sectionElapsedMs: live.sectionElapsedMs,
      elapsedMs: live.elapsedMs,
      remainingMs: live.remainingMs,
      deadline: null,
      pausedAt: nowWall,
      pauseCount: state.pauseCount + 1,
      interrupted: state.mode === 'strict' ? true : state.interrupted,
      status: 'paused',
    })
  }

  function handleResume() {
    if (state.status !== 'paused' || state.remainingMs <= 0) return state
    const pausedDelta = computePausedDelta()
    const nowWall = Math.round(wallNow())

    pauseMonoAt = null
    segmentStartMono = monotonicNow()
    sectionBaseElapsedMs = state.sectionElapsedMs.slice()

    const nextState = commit({
      ...state,
      pausedAt: null,
      totalPausedMs: state.totalPausedMs + pausedDelta,
      deadline: nowWall + state.remainingMs,
      status: 'running',
    })
    startTicker()
    return nextState
  }

  function handleSelectSection(rawTarget) {
    if (state.status !== 'running' && state.status !== 'paused') return state
    const targetNum =
      typeof rawTarget === 'number'
        ? rawTarget
        : rawTarget && typeof rawTarget === 'object'
          ? Number(rawTarget.section ?? rawTarget.index)
          : NaN
    if (!Number.isFinite(targetNum)) return state
    const nextSection = clampSection(targetNum, state.sectionCount)
    if (nextSection === state.currentSection) return state

    if (state.status === 'running') {
      const live = computeLiveProgress()
      const nowWall = Math.round(wallNow())
      sectionBaseElapsedMs = live.sectionElapsedMs.slice()
      if (live.expired) {
        stopTicker()
        segmentStartMono = null
        return commit({
          ...state,
          sectionElapsedMs: live.sectionElapsedMs,
          elapsedMs: live.elapsedMs,
          remainingMs: 0,
          deadline: null,
          status: 'expired',
        })
      }
      segmentStartMono = monotonicNow()
      return commit({
        ...state,
        currentSection: nextSection,
        sectionElapsedMs: live.sectionElapsedMs,
        elapsedMs: live.elapsedMs,
        remainingMs: live.remainingMs,
        deadline: nowWall + live.remainingMs,
      })
    }

    return commit({
      ...state,
      currentSection: nextSection,
    })
  }

  function handleSelectQuestion(payload) {
    if (state.status !== 'running' && state.status !== 'paused') return state
    const isObj = payload !== null && typeof payload === 'object'
    const nextQuestion = normalizeQuestion(isObj ? payload.question : payload)
    const hasSection = isObj && payload.section !== undefined && Number.isFinite(Number(payload.section))
    const nextSection = hasSection
      ? clampSection(Number(payload.section), state.sectionCount)
      : state.currentSection

    if (state.status === 'running') {
      const live = computeLiveProgress()
      const nowWall = Math.round(wallNow())
      if (live.expired) {
        stopTicker()
        segmentStartMono = null
        sectionBaseElapsedMs = live.sectionElapsedMs.slice()
        return commit({
          ...state,
          sectionElapsedMs: live.sectionElapsedMs,
          elapsedMs: live.elapsedMs,
          remainingMs: 0,
          deadline: null,
          status: 'expired',
        })
      }
      if (nextSection !== state.currentSection) {
        sectionBaseElapsedMs = live.sectionElapsedMs.slice()
        segmentStartMono = monotonicNow()
      }
      return commit({
        ...state,
        currentSection: nextSection,
        currentQuestion: nextQuestion,
        sectionElapsedMs: live.sectionElapsedMs,
        elapsedMs: live.elapsedMs,
        remainingMs: live.remainingMs,
        deadline: nowWall + live.remainingMs,
      })
    }

    return commit({
      ...state,
      currentSection: nextSection,
      currentQuestion: nextQuestion,
    })
  }

  function handleMarkDifficulty(payload = {}) {
    if (state.status !== 'running' && state.status !== 'paused') return state
    const nowWall = Math.round(wallNow())
    let sectionElapsedMs = state.sectionElapsedMs.slice()
    let elapsedMs = state.elapsedMs
    let remainingMs = state.remainingMs
    let deadline = state.deadline
    let status = state.status

    if (state.status === 'running') {
      const live = computeLiveProgress()
      sectionElapsedMs = live.sectionElapsedMs
      elapsedMs = live.elapsedMs
      remainingMs = live.remainingMs
      if (live.expired) {
        stopTicker()
        segmentStartMono = null
        sectionBaseElapsedMs = live.sectionElapsedMs.slice()
        deadline = null
        status = 'expired'
      } else {
        deadline = nowWall + live.remainingMs
      }
    }

    const section =
      payload && payload.section !== undefined && Number.isFinite(Number(payload.section))
        ? clampSection(Number(payload.section), state.sectionCount)
        : state.currentSection
    const question =
      payload && payload.question !== undefined ? normalizeQuestion(payload.question) : state.currentQuestion
    const note = typeof payload?.note === 'string' ? payload.note.trim() : ''

    const mark = {
      id: createId('mark', wallNow),
      section,
      question,
      atElapsedMs: elapsedMs,
      wallAt: nowWall,
      note,
    }

    return commit({
      ...state,
      sectionElapsedMs,
      elapsedMs,
      remainingMs,
      deadline,
      status,
      difficultyMarks: [...state.difficultyMarks, mark],
    })
  }

  function handleRecordReplay(payload = {}) {
    if (state.status !== 'running' && state.status !== 'paused') return state
    const nowWall = Math.round(wallNow())
    let sectionElapsedMs = state.sectionElapsedMs.slice()
    let elapsedMs = state.elapsedMs
    let remainingMs = state.remainingMs
    let deadline = state.deadline
    let status = state.status

    if (state.status === 'running') {
      const live = computeLiveProgress()
      sectionElapsedMs = live.sectionElapsedMs
      elapsedMs = live.elapsedMs
      remainingMs = live.remainingMs
      if (live.expired) {
        stopTicker()
        segmentStartMono = null
        sectionBaseElapsedMs = live.sectionElapsedMs.slice()
        deadline = null
        status = 'expired'
      } else {
        deadline = nowWall + live.remainingMs
      }
    }

    const section =
      payload && payload.section !== undefined && Number.isFinite(Number(payload.section))
        ? clampSection(Number(payload.section), state.sectionCount)
        : state.currentSection

    const entry = {
      section,
      atElapsedMs: elapsedMs,
      wallAt: nowWall,
    }

    return commit({
      ...state,
      sectionElapsedMs,
      elapsedMs,
      remainingMs,
      deadline,
      status,
      replays: [...state.replays, entry],
      interrupted: state.mode === 'strict' ? true : state.interrupted,
    })
  }

  function handleFinish() {
    if (state.status !== 'running' && state.status !== 'paused') return state
    stopTicker()

    if (state.status === 'running') {
      const live = computeLiveProgress()
      segmentStartMono = null
      sectionBaseElapsedMs = live.sectionElapsedMs.slice()
      pauseMonoAt = null
      return commit({
        ...state,
        sectionElapsedMs: live.sectionElapsedMs,
        elapsedMs: live.elapsedMs,
        remainingMs: live.remainingMs,
        deadline: null,
        pausedAt: null,
        status: 'finished',
      })
    }

    const pausedDelta = computePausedDelta()
    pauseMonoAt = null
    segmentStartMono = null
    return commit({
      ...state,
      deadline: null,
      pausedAt: null,
      totalPausedMs: state.totalPausedMs + pausedDelta,
      status: 'finished',
    })
  }

  function handleRestore(payload) {
    let raw = payload && typeof payload === 'object' ? payload : null
    if (!raw && storage) {
      let text
      try {
        text = storage.getItem(storageKey)
      } catch {
        return commit({ ...state, persistError: PERSIST_ERROR_MESSAGE }, { persist: false })
      }
      if (!text) return state
      try {
        raw = JSON.parse(text)
      } catch {
        return state
      }
    }
    if (!raw || typeof raw !== 'object') return state

    stopTicker()
    segmentStartMono = null
    pauseMonoAt = null

    const config = resolveSubjectConfig(raw.subject)
    const durationMs = clampDuration(Number(raw.durationMs), config.durationMs)
    const sectionLabels = normalizeSectionLabels(raw.sectionLabels, config)
    const currentSection = clampSection(Number(raw.currentSection ?? 0), config.sectionCount)
    const sectionElapsedMs = normalizeSectionElapsed(
      raw.sectionElapsedMs,
      config.sectionCount,
      durationMs,
      Number(raw.elapsedMs),
    )
    let elapsedMs = sumArray(sectionElapsedMs)
    let remainingMs = Math.max(0, durationMs - elapsedMs)
    let status = VALID_STATUSES.has(raw.status) ? raw.status : 'idle'
    const nowWall = Math.round(wallNow())
    let pausedAt = Number.isFinite(raw.pausedAt) ? Math.round(raw.pausedAt) : null
    let deadline = null
    let clockAnomaly = typeof raw.clockAnomaly === 'string' ? raw.clockAnomaly : null

    if (status === 'running') {
      const checkpoint = Number.isFinite(raw.lastCheckpointAt)
        ? Math.round(raw.lastCheckpointAt)
        : Number.isFinite(raw.startedAt)
          ? Math.round(raw.startedAt)
          : nowWall
      const delta = nowWall - checkpoint

      if (delta < BACKWARD_CLOCK_THRESHOLD_MS) {
        status = 'paused'
        pausedAt = nowWall
        deadline = null
        clockAnomaly = 'clock-backward'
      } else if (delta > SLEEP_RECOVERY_THRESHOLD_MS) {
        const appliedDelta = Math.min(remainingMs, delta)
        sectionElapsedMs[currentSection] += appliedDelta
        elapsedMs += appliedDelta
        remainingMs = Math.max(0, durationMs - elapsedMs)
        clockAnomaly = 'sleep-or-crash-recovered'
        deadline = null
        if (remainingMs <= 0) {
          status = 'expired'
          pausedAt = null
        } else {
          status = 'paused'
          pausedAt = nowWall
        }
      } else {
        const appliedDelta = Math.min(remainingMs, Math.max(0, delta))
        sectionElapsedMs[currentSection] += appliedDelta
        elapsedMs += appliedDelta
        remainingMs = Math.max(0, durationMs - elapsedMs)
        if (remainingMs <= 0) {
          status = 'expired'
          pausedAt = null
          deadline = null
        } else {
          status = 'running'
          pausedAt = null
          deadline = nowWall + remainingMs
        }
      }
    }

    sectionBaseElapsedMs = sectionElapsedMs.slice()
    if (status === 'running') {
      segmentStartMono = monotonicNow()
    }

    const baseRev = Number.isFinite(raw.revision) ? Math.max(state.revision, Math.trunc(raw.revision)) : state.revision
    const restoredDraft = {
      sessionId: typeof raw.sessionId === 'string' && raw.sessionId ? raw.sessionId : null,
      revision: baseRev + 1,
      subject: config.subject,
      examId: typeof raw.examId === 'string' && raw.examId ? raw.examId : null,
      examTitle: typeof raw.examTitle === 'string' ? raw.examTitle : '',
      environment: VALID_ENVIRONMENTS.has(raw.environment) ? raw.environment : 'native',
      mode: VALID_MODES.has(raw.mode) ? raw.mode : 'strict',
      currentSection,
      sectionCount: config.sectionCount,
      sectionLabels,
      currentQuestion: normalizeQuestion(raw.currentQuestion),
      durationMs,
      elapsedMs,
      remainingMs,
      sectionElapsedMs,
      startedAt: Number.isFinite(raw.startedAt) ? Math.round(raw.startedAt) : null,
      deadline,
      pausedAt,
      pauseCount: Number.isFinite(raw.pauseCount) && raw.pauseCount > 0 ? Math.trunc(raw.pauseCount) : 0,
      totalPausedMs: Number.isFinite(raw.totalPausedMs) && raw.totalPausedMs > 0 ? Math.round(raw.totalPausedMs) : 0,
      status,
      difficultyMarks: normalizeDifficultyMarks(raw.difficultyMarks, config.sectionCount),
      replays: normalizeReplays(raw.replays, config.sectionCount),
      interrupted: Boolean(raw.interrupted),
      clockAnomaly,
      lastCheckpointAt: Number.isFinite(raw.lastCheckpointAt) ? Math.round(raw.lastCheckpointAt) : null,
      persistError: null,
      floatingTimerEnabled: Boolean(raw.floatingTimerEnabled),
    }

    const finalized = status === 'idle' ? restoredDraft : writeStorage(restoredDraft, false)
    state = freezeState(finalized)
    if (state.status === 'running') {
      startTicker()
    }
    notifyListeners()
    return state
  }

  function handleReset(payload = {}) {
    stopTicker()
    segmentStartMono = null
    pauseMonoAt = null
    const nextSubject = payload?.subject || state.subject
    const idle = createIdleState(nextSubject, state.revision, false)
    sectionBaseElapsedMs = idle.sectionElapsedMs.slice()
    return commit(idle, { persist: true, removeStorage: true })
  }

  function handleSetFloatingTimer(payload) {
    const enabled =
      typeof payload === 'boolean'
        ? payload
        : payload && typeof payload === 'object'
          ? Boolean(payload.enabled)
          : !state.floatingTimerEnabled
    if (enabled === state.floatingTimerEnabled) return state

    if (state.status === 'running') {
      const live = computeLiveProgress()
      const nowWall = Math.round(wallNow())
      if (live.expired) {
        stopTicker()
        segmentStartMono = null
        sectionBaseElapsedMs = live.sectionElapsedMs.slice()
        return commit({
          ...state,
          sectionElapsedMs: live.sectionElapsedMs,
          elapsedMs: live.elapsedMs,
          remainingMs: 0,
          deadline: null,
          status: 'expired',
          floatingTimerEnabled: enabled,
        })
      }
      return commit({
        ...state,
        sectionElapsedMs: live.sectionElapsedMs,
        elapsedMs: live.elapsedMs,
        remainingMs: live.remainingMs,
        deadline: nowWall + live.remainingMs,
        floatingTimerEnabled: enabled,
      })
    }

    return commit(
      {
        ...state,
        floatingTimerEnabled: enabled,
      },
      { persist: state.status !== 'idle' },
    )
  }

  function dispatch(action) {
    if (destroyed || !action || typeof action !== 'object') return state
    const { type, payload } = action
    switch (type) {
      case 'START':
        return handleStart(payload)
      case 'PAUSE':
        return handlePause()
      case 'RESUME':
        return handleResume()
      case 'SELECT_SECTION':
        return handleSelectSection(payload)
      case 'NEXT_SECTION':
        return handleSelectSection(state.currentSection + 1)
      case 'PREVIOUS_SECTION':
        return handleSelectSection(state.currentSection - 1)
      case 'SELECT_QUESTION':
        return handleSelectQuestion(payload)
      case 'MARK_DIFFICULTY':
        return handleMarkDifficulty(payload)
      case 'RECORD_REPLAY':
        return handleRecordReplay(payload)
      case 'FINISH':
        return handleFinish()
      case 'RESTORE':
        return handleRestore(payload)
      case 'RESET':
        return handleReset(payload)
      case 'SET_FLOATING_TIMER':
        return handleSetFloatingTimer(payload)
      default:
        return state
    }
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function getState() {
    return state
  }

  function destroy() {
    if (destroyed) return
    destroyed = true
    stopTicker()
    listeners.clear()
  }

  if (options.autoRestore === true) {
    handleRestore(null)
  }

  return {
    getState,
    dispatch,
    subscribe,
    flushCheckpoint,
    destroy,
  }
}

let singletonEngine = null
let singletonCleanup = null
let singletonCommandHandler = null

// 全程机考（full exam）运行期间由 FullExamBar 接管原生菜单栏桥：置位后本引擎
// 暂停推送 examState，避免两个运行器争抢同一个 TimerBar；解除时补推当前状态。
let nativeBridgeSuppressed = false

export function setExamBridgeSuppressed(suppressed) {
  nativeBridgeSuppressed = Boolean(suppressed)
  if (nativeBridgeSuppressed || !singletonEngine) return
  if (
    typeof globalThis.window !== 'undefined' &&
    typeof globalThis.window.__ieltsExamCommand !== 'function' &&
    singletonCommandHandler
  ) {
    globalThis.window.__ieltsExamCommand = singletonCommandHandler
  }
  syncStateToNativeBridge(singletonEngine.getState())
}

function syncStateToNativeBridge(nextState) {
  if (nativeBridgeSuppressed) return
  const bank = globalThis.window?.webkit?.messageHandlers?.bank
  if (!bank || typeof bank.postMessage !== 'function') return
  try {
    const maybePromise = bank.postMessage({
      op: 'examState',
      state: toNativeExamState(nextState),
    })
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {})
    }
  } catch {
    // Ignore native bridge transport errors so exam timing keeps running.
  }
}

export function getExamSessionEngine() {
  if (singletonEngine) {
    if (typeof globalThis.window !== 'undefined' && typeof globalThis.window.__ieltsExamCommand !== 'function') {
      globalThis.window.__ieltsExamCommand = (cmd) => {
        const parsed = typeof cmd === 'string' ? JSON.parse(cmd) : cmd
        return singletonEngine.dispatch(parsed)
      }
    }
    return singletonEngine
  }

  const engine = createExamSessionEngine({
    autoRestore: true,
    onStateChange: syncStateToNativeBridge,
  })

  const commandHandler = (cmd) => {
    const parsed = typeof cmd === 'string' ? JSON.parse(cmd) : cmd
    return engine.dispatch(parsed)
  }
  singletonCommandHandler = commandHandler

  const handlePageHide = () => {
    engine.flushCheckpoint()
  }

  if (typeof globalThis.window !== 'undefined') {
    globalThis.window.__ieltsExamCommand = commandHandler
    globalThis.window.addEventListener('pagehide', handlePageHide)
  }

  const originalDestroy = engine.destroy
  engine.destroy = () => {
    if (typeof globalThis.window !== 'undefined') {
      globalThis.window.removeEventListener('pagehide', handlePageHide)
      if (globalThis.window.__ieltsExamCommand === commandHandler) {
        delete globalThis.window.__ieltsExamCommand
      }
    }
    if (singletonEngine === engine) {
      singletonEngine = null
      singletonCleanup = null
      singletonCommandHandler = null
    }
    originalDestroy()
  }

  singletonEngine = engine
  singletonCleanup = engine.destroy
  syncStateToNativeBridge(engine.getState())
  return engine
}

export function resetExamSessionEngine() {
  if (singletonCleanup) {
    singletonCleanup()
  }
}
