import { rawToBand } from '../core/bands.js'
import { TYPE_LABELS } from '../data/causes.js'

export const EXAM_RECORDS_STORAGE_KEY = 'irl-exam-records-v1'

const VALID_TIERS = new Set(['S', 'A', 'B', 'sample'])
const VALID_QUALITY_STATUSES = new Set(['verified', 'sample', 'unverified'])
const VALID_SUBJECTS = new Set(['reading', 'listening', 'writing', 'full'])
const VALID_ENVIRONMENTS = new Set(['native', 'companion'])
const VALID_MODES = new Set(['strict', 'practice'])

const LAST_FIVE_MIN_MS = 5 * 60 * 1000

let attemptCounter = 0

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function deepFreeze(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value
  seen.add(value)
  if (Array.isArray(value)) {
    for (const entry of value) deepFreeze(entry, seen)
  } else {
    for (const key of Object.keys(value)) deepFreeze(value[key], seen)
  }
  return Object.freeze(value)
}

function normalizeStringOrNull(value) {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function normalizeNonNegNumberOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return value
}

function normalizeNonNegIntOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return Math.floor(value)
}

function normalizeTimestampOrNull(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return value
}

function normalizeBoolOrNull(value) {
  return typeof value === 'boolean' ? value : null
}

function generateAttemptId(createdAt) {
  attemptCounter += 1
  const rand = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10)
  return `attempt-${createdAt}-${attemptCounter}-${rand}`
}

function normalizeAnswerForCompare(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function matchesAccepted(answer, acceptedAnswers) {
  if (answer === null || answer === undefined) return null
  const norm = normalizeAnswerForCompare(answer)
  if (!norm) return false
  if (!Array.isArray(acceptedAnswers) || acceptedAnswers.length === 0) return null
  return acceptedAnswers.some(acc => normalizeAnswerForCompare(acc) === norm)
}

function editDistance(a, b) {
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > 2) return 3
  const prev = Array.from({ length: n + 1 }, (_, i) => i)
  const curr = new Array(n + 1)
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j]
  }
  return prev[n]
}

function isSimplePluralDiff(a, b) {
  if (a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`) return true
  if (a.endsWith('ies') && b.endsWith('y') && a.slice(0, -3) === b.slice(0, -1)) return true
  if (b.endsWith('ies') && a.endsWith('y') && b.slice(0, -3) === a.slice(0, -1)) return true
  return false
}

function isListeningSpellingError(item) {
  if (item.correct !== false) return false
  const tag = String(item.errorTag || '').trim()
  if (tag === 'SPELLING' || tag === '拼写或格式') return true
  if (tag && ['EMPTY', 'WORD_LIMIT', 'WRONG_LABEL_SET', 'PLURAL', '单复数', '超字数', '漏答'].includes(tag)) {
    return false
  }
  if (item.userAnswer === null || item.userAnswer === undefined) return false
  if (!Array.isArray(item.acceptedAnswers) || item.acceptedAnswers.length === 0) return false
  const userNorm = normalizeAnswerForCompare(item.userAnswer)
  if (userNorm.length < 3) return false
  for (const acc of item.acceptedAnswers) {
    const accNorm = normalizeAnswerForCompare(acc)
    if (accNorm.length < 3) continue
    if (userNorm === accNorm || isSimplePluralDiff(userNorm, accNorm)) continue
    const dist = editDistance(userNorm, accNorm)
    if (dist >= 1 && dist <= 2) return true
  }
  return false
}

function sanitizeEditEntry(entry) {
  if (isPlainObject(entry)) {
    const clean = {}
    if (entry.value !== undefined) clean.value = entry.value === null ? null : String(entry.value)
    else if (entry.answer !== undefined) clean.value = entry.answer === null ? null : String(entry.answer)
    if (normalizeTimestampOrNull(entry.at) !== null) clean.at = entry.at
    if (normalizeNonNegNumberOrNull(entry.elapsedMs) !== null) clean.elapsedMs = entry.elapsedMs
    if (typeof entry.correct === 'boolean') clean.correct = entry.correct
    return clean
  }
  if (typeof entry === 'string') return { value: entry }
  return null
}

function deriveEditFlips(rawItem, editHistory, acceptedAnswers, finalCorrect) {
  const explicitR2W = normalizeBoolOrNull(rawItem.changedRightToWrong)
  const explicitW2R = normalizeBoolOrNull(rawItem.changedWrongToRight)

  if (explicitR2W !== null && explicitW2R !== null) {
    return { changedRightToWrong: explicitR2W, changedWrongToRight: explicitW2R }
  }
  if (!Array.isArray(editHistory)) {
    return { changedRightToWrong: explicitR2W, changedWrongToRight: explicitW2R }
  }

  const nonEmptyEntries = editHistory.filter(e => e && typeof e.value === 'string' && e.value.trim().length > 0)
  if (nonEmptyEntries.length < 2 || typeof finalCorrect !== 'boolean') {
    return {
      changedRightToWrong: explicitR2W !== null ? explicitR2W : (editHistory.length === 0 || nonEmptyEntries.length < 2 ? false : null),
      changedWrongToRight: explicitW2R !== null ? explicitW2R : (editHistory.length === 0 || nonEmptyEntries.length < 2 ? false : null),
    }
  }

  const priorEntries = nonEmptyEntries.slice(0, -1)
  const priorVerdicts = priorEntries.map(e => (
    typeof e.correct === 'boolean' ? e.correct : matchesAccepted(e.value, acceptedAnswers)
  ))
  const knownPrior = priorVerdicts.filter(v => typeof v === 'boolean')
  if (knownPrior.length === 0) {
    return { changedRightToWrong: explicitR2W, changedWrongToRight: explicitW2R }
  }

  const hadPriorRight = knownPrior.some(v => v === true)
  const hadPriorWrong = knownPrior.some(v => v === false)

  return {
    changedRightToWrong: explicitR2W !== null ? explicitR2W : (hadPriorRight && finalCorrect === false),
    changedWrongToRight: explicitW2R !== null ? explicitW2R : (hadPriorWrong && finalCorrect === true),
  }
}

function deriveAnsweredInLast5Min(rawItem, editHistory, { durationMs, startedAt, finishedAt }) {
  const explicit = normalizeBoolOrNull(rawItem.answeredInLast5Min)
  if (explicit !== null) return explicit

  const refDuration = durationMs !== null
    ? durationMs
    : (startedAt !== null && finishedAt !== null && finishedAt >= startedAt ? finishedAt - startedAt : null)
  if (refDuration === null || refDuration <= 0) return null

  const threshold = Math.max(0, refDuration - LAST_FIVE_MIN_MS)

  let elapsed = normalizeNonNegNumberOrNull(rawItem.answeredAtElapsedMs)
  if (elapsed === null && normalizeTimestampOrNull(rawItem.answeredAt) !== null && startedAt !== null) {
    elapsed = Math.max(0, rawItem.answeredAt - startedAt)
  }
  if (elapsed === null && Array.isArray(editHistory) && editHistory.length > 0) {
    const last = editHistory[editHistory.length - 1]
    if (last && normalizeNonNegNumberOrNull(last.elapsedMs) !== null) {
      elapsed = last.elapsedMs
    } else if (last && normalizeTimestampOrNull(last.at) !== null && startedAt !== null) {
      elapsed = Math.max(0, last.at - startedAt)
    }
  }
  if (elapsed === null) return null
  return elapsed >= threshold
}

function normalizeItem(rawItem, index, context) {
  const item = isPlainObject(rawItem) ? rawItem : {}
  const itemSubject = VALID_SUBJECTS.has(item.subject) && item.subject !== 'full'
    ? item.subject
    : (context.subject !== 'full' ? context.subject : null)
  const number = item.number !== null && item.number !== undefined && String(item.number).trim() !== ''
    ? String(item.number).trim()
    : String(index + 1)
  const id = normalizeStringOrNull(item.id) || `${itemSubject || 'q'}-${number}-${index}`
  const sectionIndex = Number.isInteger(item.sectionIndex) && item.sectionIndex >= 0
    ? item.sectionIndex
    : null
  const type = normalizeStringOrNull(item.type)
  const prompt = normalizeStringOrNull(item.prompt)

  const userAnswer = item.userAnswer === null || item.userAnswer === undefined
    ? null
    : String(item.userAnswer)

  let acceptedAnswers = null
  if (Array.isArray(item.acceptedAnswers)) {
    acceptedAnswers = item.acceptedAnswers.map(a => String(a))
  } else if (typeof item.acceptedAnswers === 'string' && item.acceptedAnswers.trim()) {
    acceptedAnswers = [item.acceptedAnswers.trim()]
  }

  const correct = normalizeBoolOrNull(item.correct)
  let unanswered = normalizeBoolOrNull(item.unanswered)
  if (unanswered === null && userAnswer !== null) {
    unanswered = userAnswer.trim().length === 0
  }

  const editHistory = Array.isArray(item.editHistory)
    ? item.editHistory.map(sanitizeEditEntry).filter(Boolean)
    : null

  let editCount = normalizeNonNegIntOrNull(item.editCount)
  if (editCount === null && Array.isArray(editHistory)) {
    editCount = editHistory.length
  }

  const flagged = normalizeBoolOrNull(item.flagged)
  const { changedRightToWrong, changedWrongToRight } = deriveEditFlips(item, editHistory, acceptedAnswers, correct)
  const answeredInLast5Min = deriveAnsweredInLast5Min(item, editHistory, context)

  let errorTag = normalizeStringOrNull(item.errorTag)
  if (errorTag === null && Array.isArray(item.errors) && item.errors.length > 0) {
    errorTag = normalizeStringOrNull(item.errors[0])
  }

  return {
    id,
    number,
    subject: itemSubject,
    sectionIndex,
    type,
    prompt,
    userAnswer,
    acceptedAnswers,
    correct,
    unanswered,
    editCount,
    editHistory,
    flagged,
    changedRightToWrong,
    changedWrongToRight,
    answeredInLast5Min,
    errorTag,
  }
}

function normalizeSectionTiming(rawSection, idx, items, defaultSubject) {
  const sec = isPlainObject(rawSection) ? rawSection : {}
  const index = Number.isInteger(sec.index) && sec.index >= 0 ? sec.index : idx
  const subject = VALID_SUBJECTS.has(sec.subject) && sec.subject !== 'full'
    ? sec.subject
    : (defaultSubject !== 'full' ? defaultSubject : null)
  const defaultPrefix = subject === 'reading' ? 'Passage' : subject === 'listening' ? 'Part' : subject === 'writing' ? 'Task' : 'Section'
  const label = normalizeStringOrNull(sec.label) || `${defaultPrefix} ${index + 1}`
  const elapsedMs = normalizeNonNegNumberOrNull(sec.elapsedMs)

  const matchingItems = items.filter(it => (
    it.sectionIndex === index && (!subject || !it.subject || it.subject === subject)
  ))

  let total = normalizeNonNegIntOrNull(sec.total)
  if (total === null && matchingItems.length > 0) {
    total = matchingItems.length
  }

  let correct = normalizeNonNegIntOrNull(sec.correct)
  if (correct === null && matchingItems.length > 0 && matchingItems.every(it => typeof it.correct === 'boolean')) {
    correct = matchingItems.filter(it => it.correct === true).length
  }

  return {
    index,
    subject,
    label,
    elapsedMs,
    correct,
    total,
  }
}

function normalizeWritingTask(rawTask, idx) {
  const task = isPlainObject(rawTask) ? rawTask : {}
  const taskNumber = Number.isInteger(task.taskNumber) && task.taskNumber > 0 ? task.taskNumber : idx + 1
  const prompt = normalizeStringOrNull(task.prompt)
  const text = task.text === null || task.text === undefined ? null : String(task.text)
  let wordCount = normalizeNonNegIntOrNull(task.wordCount)
  if (wordCount === null && typeof text === 'string') {
    const trimmed = text.trim()
    wordCount = trimmed ? trimmed.split(/\s+/).length : 0
  }
  const elapsedMs = normalizeNonNegNumberOrNull(task.elapsedMs)
  return { taskNumber, prompt, text, wordCount, elapsedMs }
}

function normalizeDifficultyMark(rawMark) {
  const mark = isPlainObject(rawMark) ? rawMark : {}
  const section = mark.section === null || mark.section === undefined ? null : mark.section
  const question = mark.question === null || mark.question === undefined ? null : mark.question
  const atElapsedMs = normalizeNonNegNumberOrNull(mark.atElapsedMs)
  const note = normalizeStringOrNull(mark.note)
  return { section, question, atElapsedMs, note }
}

function normalizeImportedReview(rawImport) {
  if (!isPlainObject(rawImport)) return null
  const recordIds = Array.isArray(rawImport.recordIds) ? rawImport.recordIds.map(String) : []
  const importedAt = normalizeTimestampOrNull(rawImport.importedAt) ?? Date.now()
  return {
    id: normalizeStringOrNull(rawImport.id) || `import-${importedAt}-${recordIds.length}`,
    module: normalizeStringOrNull(rawImport.module),
    source: normalizeStringOrNull(rawImport.source),
    importedAt,
    count: normalizeNonNegIntOrNull(rawImport.count) ?? recordIds.length,
    termCount: normalizeNonNegIntOrNull(rawImport.termCount),
    recordIds,
  }
}

function computeSummary({ items, sectionTimings, subject, readingType, rawSummary }) {
  const explicit = isPlainObject(rawSummary) ? rawSummary : {}

  let totalQuestions = normalizeNonNegIntOrNull(explicit.totalQuestions)
  let correctCount = normalizeNonNegIntOrNull(explicit.correctCount)
  let wrongCount = normalizeNonNegIntOrNull(explicit.wrongCount)
  let unansweredCount = normalizeNonNegIntOrNull(explicit.unansweredCount)
  let flaggedCount = normalizeNonNegIntOrNull(explicit.flaggedCount)

  if (items.length > 0) {
    if (totalQuestions === null) totalQuestions = items.length
    const graded = items.filter(it => typeof it.correct === 'boolean')
    if (correctCount === null && graded.length === items.length) {
      correctCount = graded.filter(it => it.correct === true).length
    }
    if (wrongCount === null && graded.length === items.length) {
      wrongCount = graded.filter(it => it.correct === false).length
    }
    const knownUnanswered = items.filter(it => typeof it.unanswered === 'boolean')
    if (unansweredCount === null && knownUnanswered.length > 0) {
      unansweredCount = knownUnanswered.filter(it => it.unanswered === true).length
    }
    const knownFlagged = items.filter(it => typeof it.flagged === 'boolean')
    if (flaggedCount === null && knownFlagged.length > 0) {
      flaggedCount = knownFlagged.filter(it => it.flagged === true).length
    }
  } else if (sectionTimings.length > 0) {
    const sectionsWithTotal = sectionTimings.filter(s => typeof s.total === 'number')
    if (totalQuestions === null && sectionsWithTotal.length > 0) {
      totalQuestions = sectionsWithTotal.reduce((sum, s) => sum + s.total, 0)
    }
    if (correctCount === null && sectionsWithTotal.length > 0 && sectionsWithTotal.every(s => typeof s.correct === 'number')) {
      correctCount = sectionsWithTotal.reduce((sum, s) => sum + s.correct, 0)
    }
    if (wrongCount === null && totalQuestions !== null && correctCount !== null) {
      wrongCount = Math.max(0, totalQuestions - correctCount)
    }
  }

  let estimatedBand = typeof explicit.estimatedBand === 'number' && Number.isFinite(explicit.estimatedBand) && explicit.estimatedBand >= 0 && explicit.estimatedBand <= 9
    ? explicit.estimatedBand
    : null

  if (estimatedBand === null && correctCount !== null && totalQuestions !== null && totalQuestions >= 37 && totalQuestions <= 40 && correctCount <= 40) {
    if (subject === 'reading') {
      const bandModule = readingType === 'general' ? 'reading-general' : 'reading-academic'
      estimatedBand = rawToBand(bandModule, correctCount)
    } else if (subject === 'listening') {
      estimatedBand = rawToBand('listening', correctCount)
    }
  }

  return {
    totalQuestions,
    correctCount,
    wrongCount,
    unansweredCount,
    flaggedCount,
    estimatedBand,
  }
}

/**
 * Create a deep-frozen, null-honest immutable exam submission snapshot.
 * Unavailable telemetry in companion or partial runs MUST remain `null`.
 * @param {Record<string, any>} input
 */
export function createExamSnapshot(input = {}) {
  const raw = isPlainObject(input) ? input : {}
  const createdAt = normalizeTimestampOrNull(raw.createdAt) ?? Date.now()
  const attemptId = normalizeStringOrNull(raw.attemptId) || generateAttemptId(createdAt)

  const tier = VALID_TIERS.has(raw.tier) ? raw.tier : 'sample'
  const qualityStatus = VALID_QUALITY_STATUSES.has(raw.qualityStatus)
    ? raw.qualityStatus
    : (tier === 'sample' ? 'sample' : 'unverified')
  const subject = VALID_SUBJECTS.has(raw.subject) ? raw.subject : 'reading'
  const environment = VALID_ENVIRONMENTS.has(raw.environment) ? raw.environment : 'native'
  const mode = VALID_MODES.has(raw.mode) ? raw.mode : 'strict'

  const startedAt = normalizeTimestampOrNull(raw.startedAt)
  const finishedAt = normalizeTimestampOrNull(raw.finishedAt)
  const durationMs = normalizeNonNegNumberOrNull(raw.durationMs)
  const pauseCount = normalizeNonNegIntOrNull(raw.pauseCount)
  const totalPausedMs = normalizeNonNegNumberOrNull(raw.totalPausedMs)

  let replays = null
  if (typeof raw.replays === 'number' && Number.isFinite(raw.replays) && raw.replays >= 0) {
    replays = Math.floor(raw.replays)
  } else if (isPlainObject(raw.replays)) {
    replays = Object.fromEntries(
      Object.entries(raw.replays)
        .filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
        .map(([k, v]) => [k, Math.floor(v)]),
    )
  }

  const interrupted = normalizeBoolOrNull(raw.interrupted)

  const context = { subject, durationMs, startedAt, finishedAt }
  const items = Array.isArray(raw.items)
    ? raw.items.map((item, idx) => normalizeItem(item, idx, context))
    : []

  const sectionTimings = Array.isArray(raw.sectionTimings)
    ? raw.sectionTimings.map((sec, idx) => normalizeSectionTiming(sec, idx, items, subject))
    : []

  let totalElapsedMs = normalizeNonNegNumberOrNull(raw.totalElapsedMs)
  if (totalElapsedMs === null && startedAt !== null && finishedAt !== null && finishedAt >= startedAt) {
    const paused = totalPausedMs ?? 0
    totalElapsedMs = Math.max(0, finishedAt - startedAt - paused)
  } else if (totalElapsedMs === null && sectionTimings.length > 0 && sectionTimings.every(s => typeof s.elapsedMs === 'number')) {
    totalElapsedMs = sectionTimings.reduce((sum, s) => sum + s.elapsedMs, 0)
  }

  const writingTasks = Array.isArray(raw.writingTasks)
    ? raw.writingTasks.map((task, idx) => normalizeWritingTask(task, idx))
    : []

  const difficultyMarks = Array.isArray(raw.difficultyMarks)
    ? raw.difficultyMarks.map(normalizeDifficultyMark)
    : []

  const importedReviews = Array.isArray(raw.importedReviews)
    ? raw.importedReviews.map(normalizeImportedReview).filter(Boolean)
    : []

  const reflection = typeof raw.reflection === 'string' ? raw.reflection : ''

  const summary = computeSummary({
    items,
    sectionTimings,
    subject,
    readingType: raw.readingType,
    rawSummary: raw.summary,
  })

  const snapshot = {
    attemptId,
    examId: normalizeStringOrNull(raw.examId),
    source: normalizeStringOrNull(raw.source),
    tier,
    qualityStatus,
    version: normalizeStringOrNull(raw.version),
    setCode: normalizeStringOrNull(raw.setCode),
    title: normalizeStringOrNull(raw.title),
    subject,
    environment,
    mode,
    createdAt,
    startedAt,
    finishedAt,
    durationMs,
    totalElapsedMs,
    sectionTimings,
    items,
    writingTasks,
    difficultyMarks,
    pauseCount,
    totalPausedMs,
    replays,
    interrupted,
    reflection,
    importedReviews,
    summary,
  }

  return deepFreeze(snapshot)
}

function formatMinutes(ms) {
  return `${(ms / 60000).toFixed(1)} 分钟`
}

/**
 * Compute behavioral analytics for an exam snapshot against prior history.
 * Preserves strict null-honesty whenever metrics or history are unavailable.
 * @param {ReturnType<typeof createExamSnapshot>} snapshot
 * @param {Array<ReturnType<typeof createExamSnapshot>>} [historyRecords]
 */
export function computeBehavioralAnalytics(snapshot, historyRecords = []) {
  const snap = isPlainObject(snapshot) ? snapshot : {}
  const items = Array.isArray(snap.items) ? snap.items : []
  const sections = Array.isArray(snap.sectionTimings) ? snap.sectionTimings : []
  const marks = Array.isArray(snap.difficultyMarks) ? snap.difficultyMarks : []

  const comparableHistory = (Array.isArray(historyRecords) ? historyRecords : [])
    .filter(record => (
      isPlainObject(record)
      && record.attemptId !== snap.attemptId
      && (!snap.subject || !record.subject || record.subject === snap.subject || record.subject === 'full' || snap.subject === 'full')
    ))
    .slice()
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))

  const historyCount = comparableHistory.length
  const insufficientHistory = historyCount < 2
  const recentWindow = comparableHistory.slice(0, 5)

  const sectionTimings = sections.map(sec => {
    const currentElapsed = normalizeNonNegNumberOrNull(sec.elapsedMs)
    const historyElapsed = recentWindow
      .map(rec => (Array.isArray(rec.sectionTimings) ? rec.sectionTimings : [])
        .find(hs => hs && hs.index === sec.index && (!sec.subject || !hs.subject || hs.subject === sec.subject)))
      .map(hs => normalizeNonNegNumberOrNull(hs?.elapsedMs))
      .filter(v => v !== null)

    const recentAvgElapsedMs = (currentElapsed !== null && historyElapsed.length > 0)
      ? Math.round(historyElapsed.reduce((sum, v) => sum + v, 0) / historyElapsed.length)
      : null
    const deltaFromAvgMs = (currentElapsed !== null && recentAvgElapsedMs !== null)
      ? Math.round(currentElapsed - recentAvgElapsedMs)
      : null

    const correct = normalizeNonNegIntOrNull(sec.correct)
    const total = normalizeNonNegIntOrNull(sec.total)
    const accuracy = (correct !== null && total !== null && total > 0)
      ? Number((correct / total).toFixed(4))
      : null

    return {
      index: sec.index,
      subject: sec.subject ?? null,
      label: sec.label ?? `Section ${sec.index + 1}`,
      elapsedMs: currentElapsed,
      recentAvgElapsedMs,
      deltaFromAvgMs,
      correct,
      total,
      accuracy,
    }
  })

  const totalElapsedMs = normalizeNonNegNumberOrNull(snap.totalElapsedMs)
  const historyTotals = recentWindow
    .filter(rec => !snap.subject || rec.subject === snap.subject)
    .map(rec => normalizeNonNegNumberOrNull(rec.totalElapsedMs))
    .filter(v => v !== null)
  const recentAvgTotalElapsedMs = (totalElapsedMs !== null && historyTotals.length > 0)
    ? Math.round(historyTotals.reduce((sum, v) => sum + v, 0) / historyTotals.length)
    : null
  const totalElapsedDeltaMs = (totalElapsedMs !== null && recentAvgTotalElapsedMs !== null)
    ? Math.round(totalElapsedMs - recentAvgTotalElapsedMs)
    : null

  const last5Items = items.filter(it => typeof it.answeredInLast5Min === 'boolean')
  const last5MinErrors = last5Items.length > 0
    ? last5Items.filter(it => it.answeredInLast5Min === true && it.correct === false).length
    : null
  const last5MinAnswered = last5Items.length > 0
    ? last5Items.filter(it => it.answeredInLast5Min === true).length
    : null

  const r2wItems = items.filter(it => typeof it.changedRightToWrong === 'boolean')
  const changedRightToWrong = r2wItems.length > 0
    ? r2wItems.filter(it => it.changedRightToWrong === true).length
    : null

  const w2rItems = items.filter(it => typeof it.changedWrongToRight === 'boolean')
  const changedWrongToRight = w2rItems.length > 0
    ? w2rItems.filter(it => it.changedWrongToRight === true).length
    : null

  const byType = new Map()
  for (const item of items) {
    if (!item.type || typeof item.correct !== 'boolean') continue
    if (!byType.has(item.type)) {
      byType.set(item.type, {
        type: item.type,
        label: TYPE_LABELS[item.type] || item.type,
        wrong: 0,
        total: 0,
      })
    }
    const row = byType.get(item.type)
    row.total += 1
    if (item.correct === false) row.wrong += 1
  }
  const questionTypeBreakdown = [...byType.values()]
    .map(row => ({
      ...row,
      accuracy: row.total > 0 ? Number(((row.total - row.wrong) / row.total).toFixed(4)) : null,
    }))
    .sort((a, b) => (b.wrong - a.wrong) || (b.total - a.total) || a.type.localeCompare(b.type))

  const evaluatedListeningItems = items.filter(it => (
    (it.subject || snap.subject) === 'listening' && typeof it.correct === 'boolean'
  ))
  const listeningSpellingErrorItems = evaluatedListeningItems
    .filter(isListeningSpellingError)
    .map(it => ({
      id: it.id,
      number: it.number,
      userAnswer: it.userAnswer,
      acceptedAnswers: it.acceptedAnswers,
    }))
  const listeningSpellingErrors = evaluatedListeningItems.length > 0
    ? listeningSpellingErrorItems.length
    : null

  const knownUnanswered = items.filter(it => typeof it.unanswered === 'boolean')
  const blankCount = knownUnanswered.length > 0
    ? knownUnanswered.filter(it => it.unanswered === true).length
    : normalizeNonNegIntOrNull(snap.summary?.unansweredCount)

  const knownFlagged = items.filter(it => typeof it.flagged === 'boolean')
  const flaggedCount = knownFlagged.length > 0
    ? knownFlagged.filter(it => it.flagged === true).length
    : normalizeNonNegIntOrNull(snap.summary?.flaggedCount)
  const flaggedWrongCount = knownFlagged.length > 0
    ? knownFlagged.filter(it => it.flagged === true && it.correct === false).length
    : null

  const difficultyMarkCount = snap.environment === 'companion' && marks.length === 0
    ? null
    : marks.length

  const pauseCount = normalizeNonNegIntOrNull(snap.pauseCount)
  const totalPausedMs = normalizeNonNegNumberOrNull(snap.totalPausedMs)

  const nextFocusSuggestions = []
  const topWrongType = questionTypeBreakdown.find(row => row.wrong > 0)
  if (topWrongType) {
    nextFocusSuggestions.push(
      `优先专项突破「${topWrongType.label}」：本场错 ${topWrongType.wrong}/${topWrongType.total} 题，复盘定位线索与审题限定。`,
    )
  }
  if (typeof changedRightToWrong === 'number' && changedRightToWrong > 0) {
    if (changedWrongToRight === null || changedRightToWrong >= changedWrongToRight) {
      nextFocusSuggestions.push(
        `控制无证据改选：本场有 ${changedRightToWrong} 题由对改错，复查时仅在找到明确原文/音频新证据时才修改初选。`,
      )
    }
  }
  if (typeof last5MinErrors === 'number' && last5MinErrors >= 2) {
    nextFocusSuggestions.push(
      `前移止损节点：最后 5 分钟集中失分 ${last5MinErrors} 题，单题卡壳超 90 秒先标星跳过，给结尾留足检查时间。`,
    )
  }
  if (typeof blankCount === 'number' && blankCount > 0) {
    nextFocusSuggestions.push(
      `消灭空题失分：本场有 ${blankCount} 题未作答，雅思不倒扣分，交卷前 2 分钟必须回扫题号栏补齐所有空题。`,
    )
  }
  if (typeof listeningSpellingErrors === 'number' && listeningSpellingErrors > 0) {
    nextFocusSuggestions.push(
      `强化听力拼写听写：本场检测到 ${listeningSpellingErrors} 处听力拼写失误，将错词直接导入听写本做限时拼写复测。`,
    )
  }
  const slowestOverAvg = sectionTimings
    .filter(s => typeof s.deltaFromAvgMs === 'number' && s.deltaFromAvgMs >= 120_000)
    .sort((a, b) => b.deltaFromAvgMs - a.deltaFromAvgMs)[0]
  if (slowestOverAvg) {
    nextFocusSuggestions.push(
      `收紧 ${slowestOverAvg.label} 节奏：本次比近期均值慢 ${formatMinutes(slowestOverAvg.deltaFromAvgMs)}，下次为该分段设定硬性时间红线。`,
    )
  }
  if (snap.interrupted === true || (typeof pauseCount === 'number' && pauseCount > 0)) {
    nextFocusSuggestions.push('安排一次无中断、无暂停的严格计时模考，建立稳定耐力与节奏基线。')
  }
  if (insufficientHistory) {
    nextFocusSuggestions.push(`当前可比历史记录仅 ${historyCount} 次（少于 2 次），再完成至少 ${2 - historyCount} 次同科训练后可获得更稳健的均值对比。`)
  }
  if (nextFocusSuggestions.length === 0) {
    nextFocusSuggestions.push('本场节奏与正确率整体稳定，可保持当前时间分配策略并推进下一套标准难度真题。')
  }

  return {
    sectionTimings,
    totalElapsedMs,
    recentAvgTotalElapsedMs,
    totalElapsedDeltaMs,
    last5MinErrors,
    last5MinAnswered,
    changedRightToWrong,
    changedWrongToRight,
    questionTypeBreakdown,
    listeningSpellingErrors,
    listeningSpellingErrorItems,
    blankCount,
    flaggedCount,
    flaggedWrongCount,
    difficultyMarkCount,
    pauseCount,
    totalPausedMs,
    historyCount,
    insufficientHistory,
    nextFocusSuggestions,
  }
}

function hasStorageMethods(candidate) {
  return !!candidate
    && typeof candidate === 'object'
    && typeof candidate.getItem === 'function'
    && typeof candidate.setItem === 'function'
}

function isUsableDefaultStorage(candidate) {
  if (!hasStorageMethods(candidate)) return false
  try {
    // Probes against Node 24/26 built-in localStorage getter / unconfigured file quirks.
    candidate.getItem(EXAM_RECORDS_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

function resolveStorage(storage) {
  if (storage !== undefined) {
    return hasStorageMethods(storage) ? storage : null
  }
  try {
    if (typeof window !== 'undefined' && isUsableDefaultStorage(window.localStorage)) {
      return window.localStorage
    }
  } catch { /* ignore unavailable browser storage */ }
  try {
    if (typeof globalThis !== 'undefined' && isUsableDefaultStorage(globalThis.localStorage)) {
      return globalThis.localStorage
    }
  } catch { /* ignore Node built-in storage quirk */ }
  return null
}

/**
 * Load all persisted exam snapshots from storage (safe under Node 24/26 storage quirks).
 * @param {Storage | null} [storage]
 */
export function loadExamRecords(storage) {
  const store = resolveStorage(storage)
  if (!store) return []
  try {
    const raw = store.getItem(EXAM_RECORDS_STORAGE_KEY)
    if (typeof raw !== 'string' || !raw.trim()) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(isPlainObject)
      .map(entry => createExamSnapshot(entry))
  } catch {
    return []
  }
}

/**
 * Persist a new immutable exam snapshot. Rejects duplicate `attemptId` without overwriting.
 * @param {ReturnType<typeof createExamSnapshot>} snapshot
 * @param {Storage | null} [storage]
 */
export function saveExamSnapshot(snapshot, storage) {
  const store = resolveStorage(storage)
  if (!store) return { saved: false, reason: 'storage-unavailable', record: null }

  const normalized = createExamSnapshot(snapshot)
  const existing = loadExamRecords(store)
  const duplicate = existing.find(item => item.attemptId === normalized.attemptId)
  if (duplicate) {
    return { saved: false, reason: 'duplicate-attempt', record: duplicate }
  }

  const next = [normalized, ...existing]
  store.setItem(EXAM_RECORDS_STORAGE_KEY, JSON.stringify(next))
  return { saved: true, record: normalized }
}

/**
 * Update ONLY the user's reflection on an existing snapshot without mutating
 * any original submission answers, timings, or scores.
 * @param {string} attemptId
 * @param {string} reflection
 * @param {Storage | null} [storage]
 */
export function updateSnapshotReflection(attemptId, reflection, storage) {
  const store = resolveStorage(storage)
  if (!store) return { updated: false, reason: 'storage-unavailable', record: null }

  const id = normalizeStringOrNull(attemptId)
  if (!id) return { updated: false, reason: 'not-found', record: null }

  const existing = loadExamRecords(store)
  const idx = existing.findIndex(item => item.attemptId === id)
  if (idx < 0) return { updated: false, reason: 'not-found', record: null }

  const target = existing[idx]
  const updatedRecord = createExamSnapshot({
    ...target,
    reflection: String(reflection ?? ''),
  })
  const next = existing.map((item, i) => (i === idx ? updatedRecord : item))
  store.setItem(EXAM_RECORDS_STORAGE_KEY, JSON.stringify(next))
  return { updated: true, record: updatedRecord }
}

/**
 * Attach imported AI review metadata onto an existing snapshot wrapper
 * without mutating original submission answers, timings, or scores.
 * @param {string} attemptId
 * @param {Record<string, any>} importMeta
 * @param {Storage | null} [storage]
 */
export function attachImportedReview(attemptId, importMeta, storage) {
  const store = resolveStorage(storage)
  if (!store) return { updated: false, reason: 'storage-unavailable', record: null }

  const id = normalizeStringOrNull(attemptId)
  if (!id) return { updated: false, reason: 'not-found', record: null }

  const normalizedMeta = normalizeImportedReview(importMeta)
  if (!normalizedMeta) return { updated: false, reason: 'invalid-meta', record: null }

  const existing = loadExamRecords(store)
  const idx = existing.findIndex(item => item.attemptId === id)
  if (idx < 0) return { updated: false, reason: 'not-found', record: null }

  const target = existing[idx]
  const priorImports = Array.isArray(target.importedReviews) ? target.importedReviews : []
  const alreadyAttached = priorImports.some(entry => entry.id === normalizedMeta.id)
  if (alreadyAttached) {
    return { updated: false, reason: 'duplicate-import', record: target }
  }

  const updatedRecord = createExamSnapshot({
    ...target,
    importedReviews: [...priorImports, normalizedMeta],
  })
  const next = existing.map((item, i) => (i === idx ? updatedRecord : item))
  store.setItem(EXAM_RECORDS_STORAGE_KEY, JSON.stringify(next))
  return { updated: true, record: updatedRecord }
}
