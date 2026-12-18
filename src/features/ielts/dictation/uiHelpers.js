import { dateStr, diffText } from './core.js'
import { allCompletedRounds } from './store.js'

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
      const bucket = byAccent[accent] || { accent, resolved: 0, valid: 0, timedCorrect: 0, firstCorrect: 0 }
      bucket.resolved += 1
      if (item.firstCorrect) bucket.firstCorrect += 1
      if (item.audioStarted && !item.audioSuspect && !item.systemInterrupted && round.plannedReplays !== Infinity) {
        bucket.valid += 1
        if (item.firstCorrect && !item.expired && !item.skipped && !item.revealed && !item.edits && !item.extraReplays && item.answerMs <= item.budgetMs) bucket.timedCorrect += 1
      }
      byAccent[accent] = bucket
    }
  }
  return { rows, byAccent: Object.values(byAccent) }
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
