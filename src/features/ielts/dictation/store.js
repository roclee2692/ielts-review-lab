// State shape, persistence and pure round builders for the dictation lab.

import { DEFAULT_SETTINGS, WORD_BY_ID } from './data.js'
import {
  DAY, addDays, applySchedule, classifyRound, dateStr, estimateSeconds, freshWordState, independentPass,
  isCorrectAnswer, mixRoundWords, norm, reviewOutcome, tidy, updateQueue, wordBudgetMs,
} from './core.js'

export const STORAGE_KEY = 'irl-dictation-lab-v1'
const DRAFT_KEY = 'irl-dictation-lab-draft-v1'

// Keep the final keystroke recoverable without serialising the entire history
// on every input. A draft can only amend the exact same unresolved question.
export function saveDraft(round) {
  const item = round?.items?.[round.cursor]
  if (!item || round.stage !== 'answering' || item.resolved || round.hold) return false
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      id: round.id, cursor: round.cursor, wordId: item.wordId, firstAnswer: item.firstAnswer,
      draft: item.draft, edits: item.edits, firstKeyMs: item.firstKeyMs,
    }))
    return true
  } catch { return false }
}

export function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* The checkpoint remains authoritative. */ }
}

function recoverDraft(round) {
  const item = round?.items?.[round.cursor]
  if (!item || round.stage !== 'answering' || item.resolved || round.hold) return
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
    if (!d || d.id !== round.id || d.cursor !== round.cursor || d.wordId !== item.wordId ||
        d.firstAnswer !== item.firstAnswer || typeof d.draft !== 'string') return
    item.draft = d.draft
    if (Number.isSafeInteger(d.edits) && d.edits >= 0) item.edits = d.edits
    if (Number.isFinite(d.firstKeyMs) && d.firstKeyMs >= 0) item.firstKeyMs = d.firstKeyMs
  } catch { /* Ignore malformed drafts without discarding the saved history. */ }
}

export const clone = value => (value == null ? value : JSON.parse(JSON.stringify(value)))

export function freshState() {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    activeRound: null,
    rounds: [],
    words: {},
    queue: [],
    customWords: [],
    quarantine: {},
    confusions: {},
    contextTests: [],
    audioReports: [],
    favorites: [],
    retestLog: [],
    nextRoundId: 1,
    shrinkStall: 0,
  }
}

export function normalizeState(raw) {
  const base = freshState()
  if (!raw || typeof raw !== 'object') return base
  const state = { ...base, ...raw }
  state.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) }
  state.rounds = Array.isArray(raw.rounds) ? raw.rounds : []
  state.words = raw.words && typeof raw.words === 'object' ? raw.words : {}
  state.queue = Array.isArray(raw.queue) ? raw.queue : []
  state.customWords = Array.isArray(raw.customWords) ? raw.customWords : []
  state.quarantine = raw.quarantine && typeof raw.quarantine === 'object' ? raw.quarantine : {}
  state.confusions = raw.confusions && typeof raw.confusions === 'object' ? raw.confusions : {}
  state.contextTests = Array.isArray(raw.contextTests) ? raw.contextTests : []
  state.audioReports = Array.isArray(raw.audioReports) ? raw.audioReports : []
  state.favorites = Array.isArray(raw.favorites) ? raw.favorites : []
  state.retestLog = Array.isArray(raw.retestLog) ? raw.retestLog : []
  state.pairLog = Array.isArray(raw.pairLog) ? raw.pairLog : []
  state.nextRoundId = Number.isFinite(raw.nextRoundId) ? raw.nextRoundId : state.rounds.length + 1
  state.shrinkStall = Number.isFinite(raw.shrinkStall) ? raw.shrinkStall : 0
  return state
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const state = normalizeState(raw ? JSON.parse(raw) : null)
    recoverDraft(state.activeRound)
    return state
  } catch {
    return freshState()
  }
}

/** Returns false instead of throwing so the caller can keep the live scene. */
export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    clearDraft()
    return true
  } catch {
    return false
  }
}

// ── Word lookup ───────────────────────────────────────────────────────────

export function bankEntries(state) {
  const custom = (state.customWords || []).map(item => ({
    id: norm(item.word),
    word: item.word,
    meaning: item.meaning || '',
    parts: item.parts || null,
    note: item.note || '',
    confusable: [],
    custom: true,
  }))
  return [...Object.values(WORD_BY_ID), ...custom]
}

export function entryFor(state, wordId) {
  const custom = (state.customWords || []).find(item => norm(item.word) === wordId)
  if (custom) return { id: norm(custom.word), word: custom.word, meaning: custom.meaning || '', parts: custom.parts || null, note: custom.note || '', custom: true }
  return WORD_BY_ID[wordId] || { id: wordId, word: wordId, meaning: '', parts: null, note: '' }
}

export function isQuarantined(state, wordId) {
  return !!state.quarantine?.[wordId]
}

/** Words allowed in new rounds: not quarantined, not paused/removed in the plan. */
export function availableEntries(state) {
  return bankEntries(state).filter(entry => {
    const ws = state.words?.[entry.id]
    return !isQuarantined(state, entry.id) && !ws?.removed && !ws?.paused
  })
}

export function shuffle(list, rng = Math.random) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function pickRandom(pool, count, rng = Math.random) {
  const unique = []
  const seen = new Set()
  for (const item of shuffle(pool, rng)) {
    const key = item.id
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(item)
  }
  return unique.slice(0, Math.max(0, Math.min(count, unique.length)))
}

/** Balanced random accent order: every block of 3 contains US, GB and AU once. */
export function balancedAccentPlan(count, rng = Math.random) {
  const accents = ['en-US', 'en-GB', 'en-AU']
  const plan = []
  while (plan.length < count) plan.push(...shuffle(accents, rng))
  return plan.slice(0, count)
}

export function normalizeSize(size, available) {
  if (size === 'all') return available
  const n = Number(size)
  return Number.isFinite(n) && n > 0 ? n : 10
}

// ── Round builders ────────────────────────────────────────────────────────

export function makeItem(entry, settings) {
  return {
    wordId: entry.id || norm(entry.word),
    word: entry.word,
    meaning: entry.meaning || '',
    parts: entry.parts || null,
    note: entry.note || '',
    category: entry.category || (entry.custom ? 'custom' : ''),
    resolved: false,
    draft: '',
    firstAnswer: null,
    firstCorrect: null,
    corrected: false,
    skipped: false,
    expired: false,
    revealed: false,
    early: false,
    edits: 0,
    extraReplays: 0,
    plays: 0,
    answerMs: null,
    firstKeyMs: null,
    budgetMs: wordBudgetMs(entry.word, settings),
    audioStarted: false,
    sounding: false,
    systemInterrupted: false,
    needsResume: false,
    timerStart: null,
    elapsed: 0,
    timerRunning: false,
    firstSoundAt: null,
    cause: null,
    removedFromNext: false,
    favorite: false,
    audioSuspect: false,
    resolvedAt: null,
    tag: '',
  }
}

export function makeRound(state, {
  entries,
  mode = 'practice',
  plannedReplays = 1,
  origin = 'initial',
  targetIds = [],
  mixedIds = [],
  voicePlan = null,
  note = '',
  budgetFactor = 1,
  at = Date.now(),
}) {
  const settings = state.settings
  const no = (state.rounds?.length || 0) + 1
  const round = {
    id: `r${at}-${state.nextRoundId || no}`,
    no,
    at,
    today: dateStr(new Date(at)),
    mode: mode === 'test' ? 'test' : 'practice',
    origin,
    plannedReplays: plannedReplays === Infinity || plannedReplays === 'infinity' ? Infinity : Math.max(1, Number(plannedReplays) || 1),
    unlimited: plannedReplays === Infinity || plannedReplays === 'infinity',
    accent: settings.accent,
    voiceOffset: 0,
    voicePlan: voicePlan || null,
    accentPlan: settings.randomAccent && origin !== 'voice' ? balancedAccentPlan(entries.length) : null,
    targetIds: origin === 'initial' ? [] : [...targetIds],
    mixedIds: [...mixedIds],
    items: entries.map(entry => {
      const item = makeItem(entry, settings)
      if (budgetFactor && budgetFactor !== 1) item.budgetMs = Math.round(item.budgetMs * budgetFactor)
      return item
    }),
    cursor: 0,
    stage: 'answering',
    partial: false,
    paused: false,
    feedbackOpen: false,
    settledAt: null,
    note,
    rng: undefined,
    wordsBefore: clone(state.words),
    queueBefore: [...state.queue],
  }
  return round
}

export function startRoundInState(state, round) {
  return { ...state, activeRound: round, nextRoundId: (state.nextRoundId || 1) + 1 }
}

/** Effective target ids for a round: initial rounds derive them from the default wrong scope. */
export function effectiveTargetIds(round, settings) {
  if (round.origin === 'initial') return classifyRound(round, settings).defaultScopeIds
  if (round.origin === 'mixed') return [...round.targetIds]
  if (round.origin === 'voice') return []
  return [...(round.targetIds || [])]
}

/**
 * Recompute schedule, queue and (nothing else) for the active round from its
 * pre-round snapshot. Idempotent, so settlement toggles can call it freely.
 */
export function recomputeOutcomes(state) {
  const round = state.activeRound
  if (!round) return state
  if (round.stage !== 'settled') return state
  if (round.origin === 'voice') {
    return { ...state, words: clone(round.wordsBefore || state.words), queue: [...(round.queueBefore || state.queue)] }
  }
  const settings = state.settings
  const words = clone(round.wordsBefore || {})
  const today = dateStr(new Date())
  const mixedTargets = new Set(round.mixedIds || [])
  const targetIds = effectiveTargetIds(round, settings)
  const targetSet = new Set(round.targetIds?.length ? round.targetIds : targetIds)
  for (const item of round.items) {
    if (!item.resolved) continue
    const id = item.wordId
    const skipSchedule = mixedTargets.has(id) || (round.origin === 'mixed' && !targetSet.has(id))
    if (skipSchedule) continue
    if (item.cause === '手滑' || item.cause === 'audio' || item.audioSuspect) continue
    const pass = independentPass(item)
    const ws = { ...freshWordState(), ...(words[id] || {}) }
    let nextWs = reviewOutcome(ws, pass, { today, hasNewSentence: true })
    if (item.nextPlan?.action) {
      nextWs = applySchedule(nextWs, item.nextPlan.action, { today, date: item.nextPlan.date })
    }
    words[id] = nextWs
  }
  const queue = updateQueue(round.queueBefore || [], round, targetIds)
  return { ...state, words, queue }
}

export function sortEntriesByIds(state, ids) {
  const out = []
  const seen = new Set()
  for (const id of ids) {
    if (seen.has(id) || isQuarantined(state, id)) continue
    seen.add(id)
    const ws = state.words?.[id]
    if (ws?.removed || ws?.paused) continue
    out.push(entryFor(state, id))
  }
  return out
}

/** Archive the active settled round into history, syncing outcomes first. */
export function archiveActiveState(input) {
  let st = input
  const round = st.activeRound
  if (!round || round.stage !== 'settled') return st
  st = recomputeOutcomes(st)
  const archived = { ...st.activeRound }
  delete archived.wordsBefore
  delete archived.queueBefore
  const exists = st.rounds.some(entry => entry.id === archived.id)
  const rounds = exists ? st.rounds.map(entry => (entry.id === archived.id ? archived : entry)) : [...st.rounds, archived]
  return { ...st, rounds, activeRound: null }
}

// ── Word stats from finalized rounds + active settled round ───────────────

export function allCompletedRounds(state) {
  const list = [...(state.rounds || [])]
  if (state.activeRound && state.activeRound.stage === 'settled') list.push(state.activeRound)
  return list
}

/** Per-word attempt summary, based on independent first answers only. */
export function collectWordStats(state, now = Date.now()) {
  const stats = {}
  for (const round of allCompletedRounds(state)) {
    if (round.origin === 'voice') continue
    for (const item of round.items) {
      if (!item.resolved) continue
      const id = item.wordId
      const entry = stats[id] || {
        id, attempts: 0, passes: 0, fails: 0, firstSeenAt: round.at || now, lastAt: 0,
        lastPass: false, lastResult: '', rounds: 0, practiceReps: 0,
      }
      entry.attempts += 1
      entry.rounds += 1
      entry.lastAt = Math.max(entry.lastAt, item.resolvedAt || round.at || now)
      entry.firstSeenAt = Math.min(entry.firstSeenAt, round.at || now)
      entry.lastPass = independentPass(item)
      entry.lastResult = item.skipped ? 'skip' : item.firstCorrect ? (entry.lastPass ? 'pass' : 'late') : 'fail'
      if (entry.lastPass) entry.passes += 1
      else entry.fails += 1
      stats[id] = entry
    }
  }
  return stats
}

/** Recent-new / known pools for the mixed strategy, excluding targets and blocked words. */
export function mixedPools(state, targetIds, now = Date.now(), rng = Math.random) {
  const exclude = new Set(targetIds)
  const stats = collectWordStats(state, now)
  const usable = availableEntries(state).filter(entry => !exclude.has(entry.id))
  const fresh = []
  const known = []
  for (const entry of usable) {
    const st = stats[entry.id]
    if (!st || !st.attempts) continue
    if (st.passes === 0 && st.attempts > 0 && now - st.firstSeenAt <= 7 * DAY) fresh.push(entry)
    else if (st.lastPass) known.push(entry)
  }
  return {
    fresh: shuffle(fresh, rng),
    known: shuffle(known, rng),
    freshTotal: fresh.length,
    knownTotal: known.length,
  }
}

export function buildMixedSelection(state, { newCount = state.settings.mixedNew, knownCount = state.settings.mixedKnown } = {}, rng = Math.random, now = Date.now()) {
  const targetIds = [...(state.queue || [])]
  const targets = sortEntriesByIds(state, targetIds)
  const pools = mixedPools(state, targetIds, now, rng)
  const planned = mixRoundWords({
    targets,
    newWords: pools.fresh.slice(0, Math.max(0, newCount)),
    knownWords: pools.known.slice(0, Math.max(0, knownCount)),
  })
  return {
    ...planned,
    targetIds: planned.targetWords.map(entry => entry.id),
    mixedIds: [...planned.newWords, ...planned.knownWords].map(entry => entry.id),
    requested: { new: newCount, known: knownCount },
    available: { fresh: pools.freshTotal, known: pools.knownTotal },
    shortfall: {
      new: Math.max(0, newCount - planned.newWords.length),
      known: Math.max(0, knownCount - planned.knownWords.length),
    },
  }
}

/** Build the "越刷越少" preview from the pending queue. */
export function shrinkPreview(state) {
  const targets = sortEntriesByIds(state, state.queue || [])
  return { entries: targets, ids: targets.map(entry => entry.id) }
}

export function summarize(state) {
  const rounds = state.rounds || []
  const last = rounds[rounds.length - 1] || null
  return {
    roundsPlayed: rounds.length,
    lastNo: last?.no || 0,
    queueCount: (state.queue || []).length,
    dueCount: Object.values(state.words || {}).filter(ws => ws.due && !ws.paused && !ws.removed && ws.due <= dateStr()).length,
  }
}

export function estimatePreview(entries, settings) {
  return estimateSeconds(entries.map(entry => ({ word: entry.word })), settings)
}

// re-exported so UI code can import rules from one place
export { isCorrectAnswer, tidy, wordBudgetMs, classifyRound, addDays, estimateSeconds, dateStr }
