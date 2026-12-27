import {
  IELTS_KEYS,
  loadIeltsValue,
  saveIeltsValue,
} from '../../services/storage/IeltsStore.js'
import { MISTAKE_KEYS } from '../../services/storage/MistakesStore.js'
import { causeRecurrence } from './core/recurrence.js'
import { extractPartNumber } from './domain/testSets.js'
import { isConfirmedCause, isDisputedEvidence } from './domain/review.js'
import { BUILTIN_METHODS, normalizeMethod, examView } from './data/methods.js'

function scoredReviews() {
  const value = loadIeltsValue(IELTS_KEYS.reviews, [])
  return Array.isArray(value) ? value : []
}
// Derive imported sessions from the records that own them. Old imports become
// visible without rewriting them, including edits, deletions and re-imports.
export function loadReviewSummaries() {
  const reviews = scoredReviews()
  const imported = new Map()
  const saved = loadIeltsValue(MISTAKE_KEYS.unified, null)
  for (const record of saved?.records || []) {
    const meta = record.metadata
    if (record.domain !== 'ielts' || !meta?.bulk || !meta.reviewId) continue
    const id = meta.attemptId || meta.reviewId
    if (!imported.has(id)) imported.set(id, {
      id, module: record.module, origin: 'ai', source: record.source, createdAt: record.createdAt,
      total: null, correct: null, wrong: null, entryCount: 0, questionTypes: [],
    })
    const entry = imported.get(id)
    entry.entryCount++
    entry.createdAt = Math.min(entry.createdAt,record.createdAt)
    if (record.type && !entry.questionTypes.includes(record.type)) entry.questionTypes.push(record.type)
  }
  return [...reviews, ...imported.values()].sort((a,b)=>b.createdAt-a.createdAt)
}

export function reviewRecurrence(records, reviews = loadReviewSummaries()) {
  // 同一个 attemptId 在阅读和听力下是两场独立复盘，不能合并。
  const sessionKey = (module, id) => `${module}\u0000${id}`
  const sessions = new Map()
  const ids = new Map()
  const disputed = new Set()
  for (const review of reviews) {
    const id = review.attemptId || review.id
    const key = sessionKey(review.module, id)
    ids.set(sessionKey(review.module, review.id), key)
    const prior = sessions.get(key)
    sessions.set(key, {id: key, module: review.module, origin: review.origin ?? prior?.origin, createdAt: review.createdAt,
      questionTypes:[...new Set([...(prior?.questionTypes || []), ...(review.questionTypes || [])])],
      total: review.total ?? prior?.total,
      observed: prior?.observed})
    if (isDisputedEvidence(review)) disputed.add(key)
  }
  // 只有本人确认的错因才能建立错因或计入复发；只有真实观察过的场次
  // （判分复盘、有确认错因或有题型证据）才能作为可比证据。
  // 有争议/撤回/跳过的记录既不能确立错因，也不能当“未复发”的干净证据。
  const observed = new Set()
  const unconfirmedTypes = new Map()
  const noteUnconfirmed = (key, type) => {
    if (!key) return
    if (!unconfirmedTypes.has(key)) unconfirmedTypes.set(key, new Set())
    if (type) unconfirmedTypes.get(key).add(type)
  }
  const resolveSession = record => {
    const attemptId = record.metadata?.attemptId
    return attemptId
      ? sessionKey(record.module, attemptId)
      : ids.get(sessionKey(record.module, record.metadata?.reviewId))
  }
  const classified = records.filter(record => record.domain === 'ielts').map(record => {
    const key = resolveSession(record)
    const disputedRecord = isDisputedEvidence(record)
    if (disputedRecord && key) disputed.add(key)
    if (isConfirmedCause(record)) {
      if (key && !disputedRecord) observed.add(key)
      return { record, key, confirmed: !disputedRecord }
    }
    noteUnconfirmed(key, record.type)
    return { record, key, confirmed: false }
  })
  return causeRecurrence([...sessions.values()].map(session => ({
    ...session,
    // 整场复盘被标记有争议/撤回时，它既不能确立错因，也不能进任何分母。
    // 题型覆盖本身不构成干净证据；分母只收已判分场次或含本人确认错因的场次。
    observed: disputed.has(session.id) ? false : session.observed ?? (observed.has(session.id) || (session.origin !== 'ai' && session.total != null)),
    unconfirmedTypes: [...(unconfirmedTypes.get(session.id) || [])],
  })), classified.filter(item => item.confirmed && !disputed.has(item.key)).map(({ record, key }) => ({
    reviewId: key, type: record.type, module: record.module, cause: record.errorCause,
  })))
}

/** @param {object} review */
export function saveReviewSummary(review) {
  const reviews = scoredReviews()
  const summary = {
    id: review.id,
    module: review.module,
    attemptId: review.attemptId || '',
    origin: review.origin || 'manual',
    fullPaper: review.fullPaper === true,
    eligible: review.eligible !== false,
    attemptTitle: review.attemptTitle || '',
    attemptSeconds: review.attemptSeconds || 0,
    questionTypes: review.questionTypes || [...new Set((review.questions || review.results || []).map(q=>q.type).filter(Boolean))],
    source: review.source || '未标注来源',
    title: review.title || '',
    total: review.total,
    correct: review.correct,
    wrong: review.wrong,
    causeShares: review.causeShares || [],
    elapsedSeconds: review.elapsedSeconds || 0,
    createdAt: review.createdAt || Date.now(),
    partNumber: Number(review.partNumber) || extractPartNumber(review.source),
    fullSource: review.saveFullSource ? String(review.fullSource || '') : '',
    methodId: review.methodId || '',
    methodMetrics: review.methodMetrics && typeof review.methodMetrics === 'object' ? { ...review.methodMetrics } : {},
  }
  const index = reviews.findIndex(item => item.id === summary.id)
  if (index >= 0) reviews[index] = summary
  else reviews.unshift(summary)
  saveIeltsValue(IELTS_KEYS.reviews, reviews)
  return summary
}

/** @param {string} id */
export function deleteSavedFullSource(id) {
  const reviews = scoredReviews()
  const next = reviews.map(review => review.id === id ? { ...review, fullSource: '' } : review)
  saveIeltsValue(IELTS_KEYS.reviews, next)
  return next
}

export function loadWritingProgress() {
  const value = loadIeltsValue(IELTS_KEYS.writing, { completed: [], submissions: {} })
  return {
    completed: Array.isArray(value?.completed) ? value.completed : [],
    submissions: value?.submissions && typeof value.submissions === 'object' ? value.submissions : {},
    history: value?.history && typeof value.history === 'object' ? value.history : {},
  }
}

/** @param {object} progress */
export function saveWritingProgress(progress) {
  saveIeltsValue(IELTS_KEYS.writing, progress)
  return progress
}

export function loadSpeakingHistory() {
  const value = loadIeltsValue(IELTS_KEYS.speaking, [])
  return Array.isArray(value) ? value : []
}

/** @param {object} practice */
export function saveSpeakingPractice(practice) {
  const history = loadSpeakingHistory()
  const next = [{ ...practice, id: practice.id || `speaking-${Date.now()}`, createdAt: Date.now() }, ...history]
  saveIeltsValue(IELTS_KEYS.speaking, next)
  return next
}

// ── 题集库：同一本书同一篇只录一次原文、题目和答案册，以后重做只填自己的答案 ──

/** @param {string} module @param {string} source */
export function materialId(module, source) {
  return `${module}:${String(source || '').trim().replace(/\s+/g, ' ').toLowerCase()}`
}

export function loadMaterials() {
  const value = loadIeltsValue(IELTS_KEYS.materials, [])
  return Array.isArray(value) ? value : []
}

/**
 * Save or replace the passage/transcript, questions and answer key under its
 * source label. The learner's own answers are never stored here.
 * @param {{ module: 'reading'|'listening', source: string, passage: string, questions: object[] }} material
 */
export function saveMaterial({ module, source, passage, questions, questionsText = '' }) {
  const label = String(source || '').trim()
  if (!label) throw new Error('保存到题集库需要来源标签，例如“剑 19 Test 2 Passage 1”。')
  const id = materialId(module, label)
  const entry = {
    id,
    module,
    source: label,
    passage: String(passage || ''),
    questionsText: String(questionsText || ''),
    questions: (questions || []).map(question => {
      const copy = { ...question }
      delete copy.userAnswer
      return copy
    }),
    updatedAt: Date.now(),
  }
  const next = [entry, ...loadMaterials().filter(item => item.id !== id)]
  saveIeltsValue(IELTS_KEYS.materials, next)
  return entry
}

/** @param {string} id */
export function deleteMaterial(id) {
  const next = loadMaterials().filter(item => item.id !== id)
  saveIeltsValue(IELTS_KEYS.materials, next)
  return next
}

// ── 做题方法：内置方法可改（改动存为覆盖），也能新建；每个模块一个“当前方法” ──

function loadMethodState() {
  const value = loadIeltsValue(IELTS_KEYS.methods, { active: {}, items: {} })
  return {
    active: value?.active && typeof value.active === 'object' ? value.active : {},
    items: value?.items && typeof value.items === 'object' ? value.items : {},
    introSeen: value?.introSeen && typeof value.introSeen === 'object' ? value.introSeen : {},
  }
}

/** @returns {import('./data/methods.js').StudyMethod[]} */
export function loadMethods() {
  const state = loadMethodState()
  const builtins = BUILTIN_METHODS.map(method => {
    const edited = normalizeMethod(state.items[method.id])
    return edited ? { ...edited, id: method.id, builtin: true, edited: true } : { ...method }
  })
  const custom = Object.values(state.items).map(normalizeMethod).filter(method => method && !BUILTIN_METHODS.some(builtin => builtin.id === method.id))
  return [...builtins, ...custom]
}

/** @param {'reading'|'listening'} module */
export function getActiveMethod(module) {
  const methods = loadMethods().filter(method => method.module === module)
  const state = loadMethodState()
  if (state.active[module] === 'none') return null
  return examView(methods.find(method => method.id === state.active[module]) || methods[0] || null)
}

/** @param {'reading'|'listening'} module @param {string} id  'none' turns methods off for the module */
export function setActiveMethod(module, id) {
  const state = loadMethodState()
  saveIeltsValue(IELTS_KEYS.methods, { ...state, active: { ...state.active, [module]: id } })
}

/** @param {object} method */
export function saveMethod(method) {
  const normalized = normalizeMethod(method)
  if (!normalized) throw new Error('方法需要一个标题。')
  const state = loadMethodState()
  saveIeltsValue(IELTS_KEYS.methods, { ...state, items: { ...state.items, [normalized.id]: normalized } })
  return normalized
}

/** Built-in methods go back to the original text; custom ones are removed. @param {string} id */
export function deleteMethod(id) {
  const state = loadMethodState()
  const items = { ...state.items }
  delete items[id]
  saveIeltsValue(IELTS_KEYS.methods, { ...state, items })
}

/** @param {'reading'|'listening'} module */
export function methodIntroSeen(module) {
  return !!loadMethodState().introSeen[module]
}

/** @param {'reading'|'listening'} module */
export function markMethodIntroSeen(module) {
  const state = loadMethodState()
  saveIeltsValue(IELTS_KEYS.methods, { ...state, introSeen: { ...state.introSeen, [module]: true } })
}
