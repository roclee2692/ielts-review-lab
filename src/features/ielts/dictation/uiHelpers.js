import { consecutiveFailures, dateStr, daysBetween, diagnoseItem, diffText, independentPass, isIndependentFailure } from './core.js'
import { WORD_BY_ID } from './data.js'
import { allCompletedRounds, bankEntries } from './store.js'

const BANK_IDS = new Set(Object.keys(WORD_BY_ID))

/** Error-type diagnosis for a settled item, using the curated confusables and failure streak. */
export function diagnoseWithState(state, round, item) {
  const entry = WORD_BY_ID[item.wordId] || {}
  return diagnoseItem(item, {
    bankWords: BANK_IDS,
    confusable: entry.confusable || [],
    consecutive: consecutiveFailures(state.rounds, round, item.wordId),
  })
}

/**
 * Learning-effect metrics:
 * - today's conversions: words that reached their first independent pass today
 *   after at least one earlier non-independent attempt (fail / skip / timeout / reveal)
 * - delayed retests: independent tests taken >= 7 days after a word's last failure
 */
export function masteryStats(state, today = dateStr()) {
  const ordered = allCompletedRounds(state)
    .map((round, index) => ({ round, index, day: round.today || dateStr(new Date(round.at || Date.now())) }))
    .sort((a, b) => (a.day === b.day ? a.index - b.index : a.day.localeCompare(b.day)))
  const words = new Map()
  let todayMs = 0
  let todayPasses = 0
  for (const { round, day } of ordered) {
    if (round.origin === 'voice') continue
    for (const item of round.items || []) {
      if (!item.resolved) continue
      if (day === today && Number.isFinite(item.answerMs)) todayMs += item.answerMs
      const pass = independentPass(item)
      const failure = isIndependentFailure(item)
      if (day === today && pass) todayPasses += 1
      const entry = words.get(item.wordId) || {
        passed: false, setback: false, convertedDay: '', failDates: [], delayedTests: 0, delayedPasses: 0, lastDelayedFail: '',
      }
      if (entry.failDates.length && (pass || failure)) {
        const lastFail = entry.failDates[entry.failDates.length - 1]
        if (daysBetween(lastFail, day) >= 7 && entry.lastDelayedFail !== lastFail) {
          entry.lastDelayedFail = lastFail
          entry.delayedTests += 1
          if (pass) entry.delayedPasses += 1
        }
      }
      if (pass) {
        if (!entry.passed && entry.setback) entry.convertedDay = day
        entry.passed = true
      } else {
        entry.setback = true
        if (failure) entry.failDates.push(day)
      }
      words.set(item.wordId, entry)
    }
  }
  let todayConversions = 0
  let delayedTests = 0
  let delayedPasses = 0
  for (const entry of words.values()) {
    if (entry.convertedDay === today) todayConversions += 1
    delayedTests += entry.delayedTests
    delayedPasses += entry.delayedPasses
  }
  return {
    todayConversions,
    todayPasses,
    todayMinutes: Math.round(todayMs / 6000) / 10,
    delayedTests,
    delayedPasses,
    delayedRate: delayedTests ? delayedPasses / delayedTests : null,
  }
}

export function pad2(n) {
  return String(n).padStart(2, '0')
}

export function fmtSec(ms) {
  if (ms == null || !Number.isFinite(ms)) return '—'
  return `${(ms / 1000).toFixed(1)}s`
}

export function fmtClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${pad2(s)}`
}

export function fmtDateTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function copyText(text) {
  const fallback = () => {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(area)
      return ok
    } catch {
      return false
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallback())
  }
  return Promise.resolve(fallback())
}

/** Previous independent misspellings recorded for a word in finalized rounds. */
export function pastWrongs(rounds, wordId, excludeRoundId) {
  const out = []
  for (const round of rounds || []) {
    if (round.id === excludeRoundId) continue
    for (const item of round.items || []) {
      if (item.wordId !== wordId) continue
      if (!item.resolved || item.firstCorrect) continue
      const text = item.firstAnswer || item.skippedDraft || ''
      if (text) out.push({ text, at: round.at || 0, roundNo: round.no })
    }
  }
  return out
}

/** Short label used in lists and settlement rows. */
export function itemTag(item, settings = {}) {
  const slowRatio = settings.slowRatio ?? 0.8
  if (item.skipped) return { label: '跳过', tone: 'warn' }
  if (!item.firstCorrect && item.corrected) return { label: '已订正', tone: 'good' }
  if (item.expired) return { label: item.firstCorrect ? '超时写对' : '超时', tone: 'warn' }
  if (item.firstCorrect) {
    if (item.answerMs != null && item.answerMs > slowRatio * item.budgetMs) return { label: '慢答', tone: 'info' }
    const clean = !item.edits && !item.extraReplays && !item.revealed
    return { label: clean ? '一次写对' : '首答对', tone: clean ? 'good' : 'neutral' }
  }
  if (item.corrected) return { label: '已订正', tone: 'good' }
  if (item.early && item.firstAnswer) return { label: '首答错', tone: 'bad' }
  return { label: '首答错', tone: 'bad' }
}

export function answerDisplay(item) {
  const first = item.firstAnswer ?? ''
  if (item.firstCorrect && !item.skipped) {
    return { kind: 'correct', correct: item.word, wrong: '' }
  }
  return { kind: 'wrong', correct: item.word, wrong: first }
}

export function diffNodes(target, typed) {
  const parts = diffText(target, typed)
  return parts
}

export function mondayOf(ts) {
  const date = new Date(ts)
  const weekday = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - weekday)
  date.setHours(0, 0, 0, 0)
  return dateStr(date)
}

/**
 * Build weekly buckets for the weekly review card. Only finalized regular
 * rounds count as isolated-word evidence; only original-speed sentence tests
 * count as context evidence. Practice/follow-writing never enters this.
 */
export function buildWeekly(state) {
  const weekly = {}
  const ensure = key => {
    if (!weekly[key]) weekly[key] = { isolatedCorrect: 0, isolatedTotal: 0, contextCorrect: 0, contextTotal: 0, contextMinutes: 0 }
    return weekly[key]
  }
  for (const round of allCompletedRounds(state)) {
    if (round.origin === 'voice') continue
    const bucket = ensure(mondayOf(round.at || Date.now()))
    for (const item of round.items) {
      if (!item.resolved) continue
      bucket.isolatedTotal += 1
      if (item.firstCorrect) bucket.isolatedCorrect += 1
    }
  }
  for (const test of state.contextTests || []) {
    if (test.kind !== 'sentence' || test.timed === false) continue
    const bucket = ensure(mondayOf(test.at || Date.now()))
    bucket.contextTotal += test.total || 0
    bucket.contextCorrect += test.correct || 0
    bucket.contextMinutes += Number(test.minutes) || 0
  }
  return weekly
}

/** Aggregate timed / ordinary first-try metrics for the stats panel. */
export function aggregateStats(state) {
  const groups = [
    { id: 'regular', label: '常规听写（练习 + 测试）', filter: round => round.origin !== 'voice' },
    { id: 'practice', label: '练习', filter: round => round.origin !== 'voice' && round.mode === 'practice' },
    { id: 'test', label: '测试', filter: round => round.origin !== 'voice' && round.mode === 'test' },
    { id: 'shrink', label: '越刷越少', filter: round => round.origin === 'shrink' },
    { id: 'retest', label: '直接重听写', filter: round => round.origin === 'retest' },
    { id: 'mixed-target', label: '混合乱序 · 目标词', filter: round => round.origin === 'mixed' && round.targetIds?.length > 0, mixed: 'target' },
    { id: 'mixed-extra', label: '混合乱序 · 混入词', filter: round => round.origin === 'mixed' && round.mixedIds?.length > 0, mixed: 'extra' },
    { id: 'voice', label: '换声复测（单独记录）', filter: round => round.origin === 'voice' },
  ]
  const rounds = allCompletedRounds(state)
  const rows = groups.map(group => {
    const items = []
    for (const round of rounds) {
      if (!group.filter(round)) continue
      for (const item of round.items) {
        if (!item.resolved) continue
        if (group.mixed === 'target' && !round.targetIds?.includes(item.wordId)) continue
        if (group.mixed === 'extra' && !round.mixedIds?.includes(item.wordId)) continue
        items.push({ item, round })
      }
    }
    const valid = items.filter(({ item, round }) => round.plannedReplays !== Infinity && !round.unlimited && item.audioStarted && !item.audioSuspect && !item.systemInterrupted)
    const timedCorrect = valid.filter(({ item }) =>
      item.firstCorrect && !item.expired && !item.skipped && !item.revealed && !item.edits && !item.extraReplays &&
      item.answerMs != null && item.answerMs <= item.budgetMs
    ).length
    const firstCorrect = items.filter(({ item }) => item.firstCorrect).length
    const wrong = items.length - firstCorrect
    const corrected = items.filter(({ item }) => !item.firstCorrect && item.corrected).length
    const firstKeys = items.map(({ item }) => item.firstKeyMs).filter(Number.isFinite)
    const durations = items.map(({ item }) => item.answerMs).filter(Number.isFinite)
    return {
      id: group.id,
      label: group.label,
      resolved: items.length,
      valid: valid.length,
      excluded: items.length - valid.length,
      timedCorrect,
      timedRate: valid.length ? timedCorrect / valid.length : null,
      ordinaryRate: items.length ? firstCorrect / items.length : null,
      firstCorrect,
      wrong,
      corrected,
      correctionRate: wrong ? corrected / wrong : null,
      avgFirstKeyMs: firstKeys.length ? Math.round(firstKeys.reduce((a, b) => a + b, 0) / firstKeys.length) : null,
      avgAnswerMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
    }
  })
  // Accent breakdown across regular rounds uses the accent actually playing on each item.
  const byAccent = {}
  for (const round of rounds) {
    if (round.origin === 'voice') continue
    for (const item of round.items) {
      if (!item.resolved) continue
      const accent = item.accent || round.accent || 'unknown'
      const bucket = byAccent[accent] || { accent, resolved: 0, valid: 0, timedCorrect: 0, firstCorrect: 0, answerMsSum: 0, answerMsCount: 0 }
      bucket.resolved += 1
      if (item.firstCorrect) bucket.firstCorrect += 1
      if (Number.isFinite(item.answerMs)) { bucket.answerMsSum += item.answerMs; bucket.answerMsCount += 1 }
      if (item.audioStarted && !item.audioSuspect && !item.systemInterrupted && round.plannedReplays !== Infinity) {
        bucket.valid += 1
        if (item.firstCorrect && !item.expired && !item.skipped && !item.revealed && !item.edits && !item.extraReplays && item.answerMs <= item.budgetMs) bucket.timedCorrect += 1
      }
      byAccent[accent] = bucket
    }
  }
  return {
    rows,
    byAccent: Object.values(byAccent).map(({ answerMsSum, answerMsCount, ...rest }) => ({
      ...rest,
      avgAnswerMs: answerMsCount ? Math.round(answerMsSum / answerMsCount) : null,
    })),
  }
}

/** Evidence for the minimal-pair panel: independent wrong answers that equal the other word. */
export function confusionCounts(state) {
  const counts = {}
  for (const round of allCompletedRounds(state)) {
    if (round.origin === 'voice') continue
    for (const item of round.items) {
      if (!item.resolved || item.firstCorrect) continue
      const typed = String(item.firstAnswer || '').trim().toLowerCase()
      if (!typed) continue
      counts[item.wordId] = counts[item.wordId] || {}
      counts[item.wordId][typed] = (counts[item.wordId][typed] || 0) + 1
    }
  }
  return counts
}

export function isoDate(date = new Date()) {
  return dateStr(date)
}

/** Levenshtein distance for short headwords (used to suggest similar-looking failed words). */
export function editDistance(a, b) {
  const x = String(a || ''), y = String(b || '')
  if (x === y) return 0
  if (!x.length) return y.length
  if (!y.length) return x.length
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    const cur = [i]
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[y.length]
}

/**
 * Auto-discover confusable pairs from the learner's own dictation errors:
 * 1) the learner actually typed another bank word (heard-other evidence, weight 3 per time);
 * 2) two words the learner has failed are almost identical in spelling
 *    (edit distance 1, or 2 for words of 8+ letters), weight 1.
 * Returns at most `limit` pairs sorted by evidence, ready for PairCard.
 */
export function discoverConfusablePairs(state, { limit = 8 } = {}) {
  const bank = new Map(bankEntries(state).map(entry => [entry.id, entry]))
  const counts = confusionCounts(state)
  const found = new Map()
  const add = (a, b, reason, weight) => {
    if (!a || !b || a === b || !bank.has(a) || !bank.has(b)) return
    const [x, y] = a < b ? [a, b] : [b, a]
    const key = `${x}|${y}`
    const current = found.get(key) || { id: `${x}-${y}`, a: x, b: y, weight: 0, reasons: new Set() }
    current.weight += weight
    current.reasons.add(reason)
    found.set(key, current)
  }
  for (const [wordId, typedMap] of Object.entries(counts)) {
    for (const [typed, n] of Object.entries(typedMap)) {
      if (typed !== wordId && bank.has(typed)) add(wordId, typed, 'heard', n * 3)
    }
  }
  const failed = new Set()
  for (const round of allCompletedRounds(state)) {
    if (round.origin === 'voice') continue
    for (const item of round.items) {
      if (!item.resolved || item.firstCorrect) continue
      if (item.cause === 'audio' || item.audioSuspect) continue
      if (bank.has(item.wordId)) failed.add(item.wordId)
    }
  }
  const list = [...failed]
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j]
      const threshold = Math.max(a.length, b.length) >= 8 ? 2 : 1
      const distance = editDistance(a, b)
      if (distance > 0 && distance <= threshold) add(a, b, 'similar', 1)
    }
  }
  return [...found.values()]
    .map(pair => {
      const heard = pair.reasons.has('heard')
      const similar = pair.reasons.has('similar')
      const note = heard
        ? '你在听写中确实把它写成了另一个词（来自真实错答）。先对比两个词的开头与结尾音，再放进短语里听。'
        : '这两个词拼写只差一两个字母，而且你都曾拼错。先分别读出来，再对比中间不同的字母或音节。'
      return { id: pair.id, a: pair.a, b: pair.b, ipaA: '', ipaB: '', note, evidence: Math.round(pair.weight), heard, similar }
    })
    .sort((x, y) => y.evidence - x.evidence || x.a.localeCompare(y.a))
    .slice(0, limit)
}
