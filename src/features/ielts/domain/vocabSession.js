// Pure session builders for the 4 reading-vocabulary training modes:
//   1. quick   — 快速扫词 (headword → mental recall → reveal → rate 1/2/3)
//   2. context — 阅读语境 (natural example sentence → infer meaning → rate)
//   3. synonym — 同义替换 (passage/bank expression ↔ paraphrase match)
//   4. weak    — 个人弱点 (reading mistakes + autoQueued + favorites + dictation gaps)
//
// Avoids repeatedly drilling stably mastered words, supports optional random
// sampling of mastered words, daily time budgets, and recognition latency stats.

import { computeUserWordCounts, normalizeReadingState, recommendationScore } from './readingBank.js'

export const TRAINING_MODES = Object.freeze([
  { id: 'browse', label: '词库浏览' },
  { id: 'quick', label: '快速扫词' },
  { id: 'context', label: '阅读语境' },
  { id: 'synonym', label: '同义替换' },
  { id: 'weak', label: '个人弱点' },
])

export const BUDGET_OPTIONS_MIN = Object.freeze([5, 10, 15, 20, 30])

function shuffleWith(list, rng = Math.random) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Determine whether a word is "stably mastered" (marked `known`, not paused,
 * not recently failed). Stably mastered words are skipped by default so the
 * learner never wastes time re-drilling simple known words.
 */
export function isStablyMastered(readingState, word) {
  const mark = readingState?.marks?.[word]
  if (mark?.level !== 'known') return false
  if (readingState?.autoQueued?.includes(word)) return false
  return true
}

/**
 * Build a reading-vocab training round.
 * Respects anti-repetition (excludes stably mastered words unless sampled),
 * time budget (estimates ~6s per quick card, ~12s per context/synonym card),
 * and priority scoring.
 */
export function buildVocabSession(bank, {
  mode = 'quick',
  reading = {},
  records = [],
  replacements = [],
  dictationWeakWords = [],
  filteredEntries = null,
  budgetMinutes = 10,
  sampleMastered = true,
  masteredSampleCount = 2,
  limit = null,
  rng = Math.random,
} = {}) {
  const state = normalizeReadingState(reading)
  const source = Array.isArray(filteredEntries) ? filteredEntries : (bank || [])
  const byWord = new Map((bank || []).map(entry => [entry.w, entry]))
  const userCounts = computeUserWordCounts(records)
  const secondsPerCard = mode === 'quick' ? 6 : mode === 'weak' ? 9 : 12
  const maxByBudget = Math.max(5, Math.min(40, Math.round((Number(budgetMinutes) || 10) * 60 / secondsPerCard)))
  const targetCount = Number.isInteger(limit) && limit > 0 ? limit : maxByBudget

  if (mode === 'synonym') {
    const cards = []
    // First include the learner's own saved synonym replacement pairs (highest personal value).
    for (const pair of replacements || []) {
      if (!pair?.question || !pair?.passage) continue
      const pool = (replacements || [])
        .map(p => p.passage)
        .filter(text => text && text.toLowerCase() !== pair.passage.toLowerCase())
      if (pool.length < 2) {
        const extras = source.filter(e => e.syn?.length).slice(0, 12).map(e => e.syn[0])
        pool.push(...extras)
      }
      const distractors = shuffleWith([...new Set(pool)], rng).slice(0, 3)
      if (distractors.length < 2) continue
      const options = shuffleWith([pair.passage, ...distractors], rng)
      cards.push({
        id: `rep:${pair.id || pair.question}`,
        kind: 'synonym',
        sourceLabel: '我的替换库',
        word: pair.question,
        prompt: `与 “${pair.question}” 最对应的原文同义替换是？`,
        options,
        answer: options.indexOf(pair.passage),
        explanation: `来自你的复盘替换库：${pair.question} ↔ ${pair.passage}`,
      })
      if (cards.length >= targetCount) break
    }
    // Fill remaining slots with bank entries carrying synonym lists.
    const candidates = source.filter(entry => entry.syn?.length > 0 && !isStablyMastered(state, entry.w))
    const prioritized = [...candidates].sort((a, b) => (
      recommendationScore(b, { reading: state, userCounts }).score
      - recommendationScore(a, { reading: state, userCounts }).score
    ))
    const allZh = [...new Set(source.filter(e => e.syn?.length).map(e => e.syn[0]))]
    for (const entry of prioritized) {
      if (cards.length >= targetCount) break
      const targetSyn = entry.syn.find(s => s && s.toLowerCase() !== entry.w.toLowerCase())
      if (!targetSyn) continue
      const distractors = shuffleWith(
        allZh.filter(s => s.toLowerCase() !== targetSyn.toLowerCase() && !entry.syn.includes(s) && s.toLowerCase() !== entry.w.toLowerCase()),
        rng,
      ).slice(0, 3)
      if (distractors.length < 3) continue
      const options = shuffleWith([targetSyn, ...distractors], rng)
      cards.push({
        id: `syn:${entry.w}`,
        kind: 'synonym',
        sourceLabel: entry.atlas ? 'Word Atlas 同义' : 'WordNet 近义（仅供参考）',
        word: entry.w,
        entry,
        prompt: `哪个词与 “${entry.w}”（${entry.zh?.split(/[；,;]/)[0] || ''}）意思最接近？`,
        options,
        answer: options.indexOf(targetSyn),
        explanation: `${entry.w}：${entry.zh || ''}。参考近义词：${entry.syn.slice(0, 4).join('、')}`,
      })
    }
    return { mode, cards, targetCount, budgetMinutes, sampledMastered: 0 }
  }

  let pool
  if (mode === 'weak') {
    const weakSet = new Set()
    for (const id of state.autoQueued) if (!state.paused[id]) weakSet.add(id)
    for (const id of state.favorites) if (!state.paused[id] && state.marks[id]?.level !== 'known') weakSet.add(id)
    for (const [word, count] of Object.entries(userCounts)) if (count > 0 && byWord.has(word) && !isStablyMastered(state, word)) weakSet.add(word)
    for (const word of dictationWeakWords || []) if (byWord.has(word)) weakSet.add(word)
    pool = [...weakSet].map(word => byWord.get(word)).filter(Boolean)
    // Fall back to fuzzy/new marks even if paused/unlisted
    if (!pool.length) {
      pool = Object.entries(state.marks)
        .filter(([, mark]) => mark.level === 'new' || mark.level === 'fuzzy')
        .map(([word]) => byWord.get(word))
        .filter(Boolean)
    }
  } else {
    pool = source.filter(entry => !state.paused[entry.w] && !isStablyMastered(state, entry.w))
    if (mode === 'context') pool = pool.filter(entry => Array.isArray(entry.ex) && entry.ex.length > 0)
  }

  // Sort by transparent priority score (personal mistakes + AWL + IELTS tag + general freq + fuzzy/new).
  const scored = pool.map(entry => ({ entry, ...recommendationScore(entry, { reading: state, userCounts }) }))
  scored.sort((a, b) => b.score - a.score || a.entry.w.localeCompare(b.entry.w, 'en'))

  let selected = scored.slice(0, targetCount).map(item => ({
    id: `${mode}:${item.entry.w}`,
    kind: mode,
    word: item.entry.w,
    entry: item.entry,
    reasons: item.reasons,
    isMasteredSample: false,
  }))

  // Optional random sampling of mastered words to catch forgetting without drilling all of them.
  let sampledMastered = 0
  if (sampleMastered && (mode === 'quick' || mode === 'context')) {
    const masteredPool = source.filter(entry => isStablyMastered(state, entry.w) && (mode !== 'context' || entry.ex?.length > 0))
    const picks = shuffleWith(masteredPool, rng).slice(0, Math.min(masteredSampleCount, Math.max(0, Math.floor(targetCount * 0.25))))
    for (const entry of picks) {
      selected.push({
        id: `${mode}-sample:${entry.w}`,
        kind: mode,
        word: entry.w,
        entry,
        reasons: [{ label: '已掌握随机抽检', points: 0 }],
        isMasteredSample: true,
      })
    }
    sampledMastered = picks.length
  }

  return { mode, cards: selected, targetCount, budgetMinutes, sampledMastered }
}

/** Summarize a completed vocab session with latency stats and weak-word list. */
export function summarizeVocabSession(results = []) {
  const total = results.length
  const counts = { known: 0, fuzzy: 0, new: 0, correct: 0, wrong: 0 }
  const latencies = []
  const weakWords = []
  for (const r of results) {
    if (r.level && counts[r.level] != null) counts[r.level] += 1
    if (r.correct === true) counts.correct += 1
    if (r.correct === false) counts.wrong += 1
    if (Number.isFinite(r.latencyMs) && r.latencyMs >= 0) latencies.push(r.latencyMs)
    if (r.level === 'fuzzy' || r.level === 'new' || r.correct === false) weakWords.push(r.word)
  }
  const sortedLat = [...latencies].sort((a, b) => a - b)
  const medianLatencyMs = sortedLat.length
    ? sortedLat[Math.floor(sortedLat.length / 2)]
    : null
  const totalMs = latencies.reduce((sum, n) => sum + n, 0)
  const slowest = [...results]
    .filter(r => Number.isFinite(r.latencyMs))
    .sort((a, b) => b.latencyMs - a.latencyMs)
    .slice(0, 3)
    .map(r => ({ word: r.word, latencyMs: Math.round(r.latencyMs) }))
  return { total, counts, medianLatencyMs: medianLatencyMs != null ? Math.round(medianLatencyMs) : null, totalMs: Math.round(totalMs), weakWords: [...new Set(weakWords)], slowest }
}
