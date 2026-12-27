import { describe, expect, it } from 'vitest'
import {
  aiCopyText, applySchedule, classifyRound, dateStr, diffParts, diffText, estimateText, isCorrectAnswer,
  diagnoseItem, mixRoundWords, nextAccent, parseWordList, pickAccent, previousAccent, reviewOutcome, toPairTSV, toPlainList,
  trickyFragment, updateQueue, weeklySuggestion, wordBudgetMs,
} from './core.js'
import { balancedAccentPlan } from './store.js'

function item(overrides = {}) {
  return {
    wordId: 'word', word: 'word', resolved: true, firstAnswer: 'word', firstCorrect: true, corrected: false,
    skipped: false, expired: false, revealed: false, edits: 0, extraReplays: 0, answerMs: 1000,
    budgetMs: 10000, firstKeyMs: 300, audioStarted: true, audioSuspect: false, systemInterrupted: false,
    cause: null, removedFromNext: false, ...overrides,
  }
}

describe('word budget', () => {
  it('uses base 10 s with 0.35 s per non-space character around 7 chars', () => {
    expect(wordBudgetMs('abcdefg')).toBe(10000)
    expect(wordBudgetMs('anniversary')).toBe(11400) // 11 chars: 10 + 4 * 0.35
    expect(wordBudgetMs('a')).toBe(7900) // 10 - 6*0.35 is still above the 7 s floor
    expect(wordBudgetMs('accommodation')).toBe(12100) // 13 chars: 10 + 6 * 0.35
    expect(wordBudgetMs('electroencephalographically')).toBe(16000) // clamped at 16 s
    expect(wordBudgetMs('two words')).toBe(10350) // 8 non-space chars
  })
  it('configures number items separately by digit count', () => {
    expect(wordBudgetMs('0400 112 233')).toBe(15000) // 10 digits: 3 + 12
    expect(wordBudgetMs('123')).toBe(7000) // 3 + 3.6 = 6.6 → clamp 7
    expect(wordBudgetMs('123456789012345')).toBe(16000)
    expect(wordBudgetMs('1234', { numberBase: 2, numberPerDigit: 1 })).toBe(7000)
  })
})

describe('spelling diff and comparison', () => {
  it('renders annivers[e → a]ry with shared prefix and suffix kept', () => {
    const d = diffParts('anniversary', 'anniversery')
    expect(d).toMatchObject({ left: 'annivers', got: 'e', want: 'a', right: 'ry', changed: true })
    expect(diffText('anniversary', 'anniversery')).toBe('annivers[e → a]ry')
    expect(diffText('back', 'back')).toBe('back')
    expect(diffText('back', '')).toContain('back')
  })
  it('compares case-insensitively, keeps internal spaces for phrases and ignores spaces for numbers', () => {
    expect(isCorrectAnswer('Wednesday', 'wednesday')).toBe(true)
    expect(isCorrectAnswer('two words', ' two   words ')).toBe(true)
    expect(isCorrectAnswer('twowords', 'two words')).toBe(false)
    expect(isCorrectAnswer('0400 112 233', '0400112233', { category: 'number' })).toBe(true)
    expect(isCorrectAnswer('back', '')).toBe(false)
  })
})

describe('classifyRound', () => {
  const round = (items, extra = {}) => ({ plannedReplays: 1, accent: 'en-US', origin: 'initial', items, ...extra })

  it('separates first-try, correction, slow and default scope', () => {
    const stats = classifyRound(round([
      item({ wordId: 'a', firstAnswer: 'a' }),
      item({ wordId: 'b', firstAnswer: 'b', answerMs: 9000 }), // slow: > 80%
      item({ wordId: 'c', firstAnswer: 'cc', firstCorrect: false, corrected: true }),
      item({ wordId: 'd', firstAnswer: 'dd', firstCorrect: false, cause: '手滑' }),
      item({ wordId: 'e', firstAnswer: 'e', firstCorrect: false, cause: 'audio', audioSuspect: true }),
      item({ wordId: 'f', firstAnswer: 'ff', firstCorrect: false, removedFromNext: true }),
      item({ wordId: 'g', firstAnswer: '', firstCorrect: false, skipped: true }),
      item({ wordId: 'h', resolved: false, firstCorrect: null }),
    ]), { slowRatio: 0.8 })
    expect(stats.total).toBe(8)
    expect(stats.resolved).toBe(7)
    expect(stats.partial).toBe(true)
    expect(stats.firstCorrect).toBe(2)
    expect(stats.firstWrong).toBe(5)
    expect(stats.corrected).toBe(1)
    expect(stats.skipped).toBe(1)
    expect(stats.slow).toBe(1)
    expect(stats.audioPending).toBe(1)
    expect(stats.slip).toBe(1)
    expect(stats.removed).toBe(1)
    expect(stats.defaultScopeIds).toEqual(['c', 'g'])
    expect(stats.correctionRate).toBeCloseTo(0.2)
  })

  it('computes timed first-try correctness per the definition', () => {
    const stats = classifyRound(round([
      item({ wordId: 'clean' }), // counts
      item({ wordId: 'early', answerMs: 0 }), // counts
      item({ wordId: 'edited', edits: 1 }), // valid, not clean
      item({ wordId: 'replayed', extraReplays: 1 }), // valid, not clean
      item({ wordId: 'revealed', revealed: true }), // valid, not clean
      item({ wordId: 'slow', answerMs: 9000, firstAnswer: 'slow' }), // valid: slow within budget still counts
      item({ wordId: 'expired', expired: true, firstAnswer: 'x', firstCorrect: false }), // in denominator, not numerator
      item({ wordId: 'skip', firstAnswer: '', firstCorrect: false, skipped: true }), // in denominator
      item({ wordId: 'missed', audioStarted: false, answerMs: null }), // excluded
      item({ wordId: 'interrupted', systemInterrupted: true }), // excluded
      item({ wordId: 'suspect', audioSuspect: true }), // excluded
    ]), { slowRatio: 0.8 })
    expect(stats.timed.total).toBe(8)
    expect(stats.timed.correct).toBe(3) // clean, early, slow
    expect(stats.timed.excluded).toBe(3)
    expect(stats.timed.unlimited).toBe(false)
    expect(stats.ordinary).toEqual({ correct: 9, total: 11 })
  })

  it('reports no valid timed questions for unlimited rounds', () => {
    const stats = classifyRound(round([item({ wordId: 'a' })], { plannedReplays: Infinity, unlimited: true }))
    expect(stats.timed).toMatchObject({ correct: 0, total: 0, excluded: 1, unlimited: true })
  })
})

describe('shrinking queue and mixed selection', () => {
  it('removes independent passes, keeps failures/skips/corrections, drops 手滑/audio/removal', () => {
    const round = {
      items: [
        item({ wordId: 'pass' }),
        item({ wordId: 'slowpass', answerMs: 9500 }),
        item({ wordId: 'fail', firstCorrect: false, firstAnswer: 'x' }),
        item({ wordId: 'corrected', firstCorrect: false, corrected: true, firstAnswer: 'x' }),
        item({ wordId: 'skipped', firstCorrect: false, skipped: true, firstAnswer: '' }),
        item({ wordId: 'expired', firstCorrect: true, expired: true, firstAnswer: 'word' }),
        item({ wordId: 'slip', firstCorrect: false, cause: '手滑', firstAnswer: 'x' }),
        item({ wordId: 'audio', firstCorrect: false, audioSuspect: true, firstAnswer: 'x' }),
        item({ wordId: 'removed', firstCorrect: false, removedFromNext: true, firstAnswer: 'x' }),
        item({ wordId: 'unanswered', resolved: false, firstCorrect: null }),
      ],
    }
    const queue = updateQueue(['stale', 'pass', 'fail'], round, ['pass', 'slowpass', 'fail', 'corrected', 'skipped', 'expired', 'slip', 'audio', 'removed', 'unanswered'])
    expect(queue.sort()).toEqual(['corrected', 'expired', 'fail', 'skipped', 'stale', 'unanswered'])
  })

  it('dedupes targets → recent-new → known in that order', () => {
    const w = id => ({ id, word: id })
    const mixed = mixRoundWords({
      targets: [w('a'), w('b')],
      newWords: [w('b'), w('c')],
      knownWords: [w('a'), w('d')],
    })
    expect(mixed.all.map(x => x.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(mixed.targetWords.map(x => x.id)).toEqual(['a', 'b'])
    expect(mixed.newWords.map(x => x.id)).toEqual(['c'])
    expect(mixed.knownWords.map(x => x.id)).toEqual(['d'])
  })
})

describe('cross-day schedule exit rules and user overrides', () => {
  const today = '2026-12-18'
  it('runs next-day check → new sentence in 3 days → known', () => {
    const first = reviewOutcome({}, false, { today })
    expect(first).toMatchObject({ status: 'review1', due: '2026-12-19' })
    const toReview2 = reviewOutcome(first, true, { today: '2026-12-19' })
    expect(toReview2).toMatchObject({ status: 'review2', due: '2026-12-22' })
    const known = reviewOutcome(toReview2, true, { today: '2026-12-22' })
    expect(known).toMatchObject({ status: 'known', due: null })
  })
  it('reschedules only the failed stage', () => {
    const review2 = { status: 'review2', due: '2026-12-22' }
    const failed = reviewOutcome(review2, false, { today: '2026-12-22' })
    expect(failed).toMatchObject({ status: 'review1', due: '2026-12-23', fails: 1 })
    const review1 = { status: 'review1', due: '2026-12-19' }
    expect(reviewOutcome(review1, false, { today: '2026-12-19' })).toMatchObject({ status: 'review1', due: '2026-12-20' })
  })
  it('marks 句中待验证 when no new sentence material is available', () => {
    const pass = reviewOutcome({ status: 'review1', due: '2026-12-19' }, true, { today: '2026-12-19', hasNewSentence: false })
    expect(pass).toMatchObject({ status: 'review1', due: '2026-12-22', sentencePending: true })
    const pending = reviewOutcome({ status: 'review2', due: '2026-12-22', sentencePending: true }, true, { today: '2026-12-22', hasNewSentence: true })
    expect(pending).toMatchObject({ status: 'review2', due: '2026-12-25', sentencePending: true })
  })
  it('never overrides a user-locked schedule', () => {
    const locked = applySchedule({ status: 'review1', due: today }, 'pause', { today })
    expect(locked).toMatchObject({ locked: true, paused: true, due: null })
    expect(reviewOutcome(locked, true, { today })).toMatchObject({ locked: true, paused: true })
    const tomorrow = applySchedule({ status: 'new' }, 'tomorrow', { today })
    expect(tomorrow).toMatchObject({ due: '2026-12-19', locked: true })
    const custom = applySchedule({ status: 'new' }, 'custom', { today, date: '2027-01-05' })
    expect(custom.due).toBe('2027-01-05')
    const removed = applySchedule({}, 'remove', { today })
    expect(removed).toMatchObject({ removed: true, locked: true })
    const undone = applySchedule(removed, 'undo', { today })
    expect(undone).toMatchObject({ locked: false, removed: false, paused: false, due: null })
  })
  it('formats and adds local dates across month boundaries', () => {
    expect(dateStr(new Date(2026, 11, 18))).toBe('2026-12-18')
    expect(reviewOutcome({ status: 'review1' }, true, { today: '2026-12-30' }).due).toBe('2027-01-02')
  })
})

describe('copy helpers and dedupe', () => {
  it('parses pasted lists, reporting duplicates', () => {
    const parsed = parseWordList('back\nbake, back；Wednesday\n\nback')
    expect(parsed.words.map(w => w.word)).toEqual(['back', 'bake', 'Wednesday'])
    expect(parsed.duplicates).toEqual(['back'])
    expect(parsed.total).toBe(5)
  })
  it('builds deduped plain lists and TSV pairs', () => {
    expect(toPlainList(['back', { word: 'Back' }, 'bake', 'back'])).toBe('back\nbake')
    expect(toPairTSV([{ word: 'back', firstAnswer: 'bake' }, { word: 'band', firstAnswer: '' }])).toBe('正确拼写\t我的作答\nback\tbake\nband\t（未作答）')
  })
  it('builds AI copy text from selected targets without notes or sources', () => {
    const text = aiCopyText([{ word: 'anniversary', firstAnswer: 'anniversery', cause: '拼错了', note: '秘密笔记', source: 'SOURCE_SHOULD_NOT_APPEAR' }])
    expect(text).toContain('anniversary')
    expect(text).toContain('anniversery')
    expect(text).toContain('拼错了')
    expect(text).not.toContain('秘密笔记')
    expect(text).not.toContain('SOURCE_SHOULD_NOT_APPEAR')
  })
})

describe('weekly suggestion', () => {
  it('returns evidence gap when there are not two comparable weeks', () => {
    expect(weeklySuggestion({}).status).toBe('insufficient')
    expect(weeklySuggestion({ w1: { isolatedCorrect: 5, isolatedTotal: 10, contextCorrect: 3, contextTotal: 8 } }).status).toBe('insufficient')
    expect(weeklySuggestion({
      w1: { isolatedCorrect: 5, isolatedTotal: 10, contextCorrect: 3, contextTotal: 8 },
      w2: { isolatedCorrect: 6, isolatedTotal: 4, contextCorrect: 4, contextTotal: 3 },
    }).status).toBe('insufficient')
  })
  it('suggests shifting time only when isolated rises and context stalls', () => {
    const adjust = weeklySuggestion({
      w1: { isolatedCorrect: 5, isolatedTotal: 10, contextCorrect: 4, contextTotal: 8 },
      w2: { isolatedCorrect: 7, isolatedTotal: 10, contextCorrect: 4, contextTotal: 8 },
    })
    expect(adjust.status).toBe('adjust')
    expect(adjust.text).toContain('一半孤词时间')
    const keep = weeklySuggestion({
      w1: { isolatedCorrect: 6, isolatedTotal: 10, contextCorrect: 4, contextTotal: 8 },
      w2: { isolatedCorrect: 7, isolatedTotal: 10, contextCorrect: 6, contextTotal: 8 },
    })
    expect(keep.status).toBe('keep')
  })
})

describe('small utilities', () => {
  it('estimates preview time and picks the next available accent', () => {
    expect(estimateText([{ word: 'back' }, { word: 'anniversary' }], {})).toMatch(/约 \d+ 秒/)
    expect(nextAccent('en-US', ['en-US', 'en-AU'])).toBe('en-AU')
    expect(nextAccent('en-US', ['en-US'])).toBeNull()
  })
})

describe('trickyFragment (three-stage follow-write)', () => {
  it('picks the curated part that covers the previous mistake, else the last part', () => {
    expect(trickyFragment('anniversary', ['ANNIVERS', 'ARY'], ['anniversery'])).toEqual({ start: 8, end: 11, text: 'ary' })
    expect(trickyFragment('band', ['B', 'AND'], ['bond'])).toEqual({ start: 1, end: 4, text: 'and' })
    expect(trickyFragment('ball', ['B', 'ALL'], [])).toEqual({ start: 1, end: 4, text: 'all' })
  })

  it('derives a short window from the first difference when no split exists', () => {
    expect(trickyFragment('receive', null, ['recieve'])).toEqual({ start: 3, end: 6, text: 'eiv' })
    expect(trickyFragment('office', [], ['offi'])).toEqual({ start: 4, end: 6, text: 'ce' })
  })

  it('returns null when no trustworthy fragment can be found', () => {
    expect(trickyFragment('office', null, [])).toBeNull()
    expect(trickyFragment('office', null, ['office'])).toBeNull()
    expect(trickyFragment('band', ['B', 'AND'], ['band'])).toEqual({ start: 1, end: 4, text: 'and' })
    expect(trickyFragment('band', ['WRONG'], ['bond'])).toEqual({ start: 1, end: 4, text: 'and' })
    expect(trickyFragment('', null, ['x'])).toBeNull()
  })
})

describe('balanced accents and retest accent memory', () => {
  it('plans one of each accent per block of three', () => {
    const plan = balancedAccentPlan(30, () => 0.42)
    expect(plan).toHaveLength(30)
    expect(new Set(plan)).toEqual(new Set(['en-US', 'en-GB', 'en-AU']))
    for (let i = 0; i < 30; i += 3) expect(new Set(plan.slice(i, i + 3)).size).toBe(3)
    expect(plan.filter(a => a === 'en-US')).toHaveLength(10)
    expect(plan.filter(a => a === 'en-GB')).toHaveLength(10)
    expect(plan.filter(a => a === 'en-AU')).toHaveLength(10)
  })

  it('finds the last accent a word was played in, skipping the current round', () => {
    const rounds = [
      { id: 'r1', items: [{ wordId: 'ball', accent: 'en-GB', firstSoundAt: 1 }] },
      { id: 'r2', items: [{ wordId: 'ball', accent: 'en-AU', firstSoundAt: 1 }, { wordId: 'back', accent: 'en-US' }] },
      { id: 'r3', items: [{ wordId: 'ball', accent: 'en-US', firstSoundAt: 1 }] },
    ]
    expect(previousAccent(rounds, 'ball')).toBe('en-US')
    expect(previousAccent(rounds, 'ball', 'r3')).toBe('en-AU')
    expect(previousAccent(rounds, 'missing')).toBe('')
  })
})

describe('diagnoseItem · error type → recommended training', () => {
  const base = { resolved: true, word: 'anniversary', wordId: 'anniversary', firstCorrect: false, firstAnswer: 'anniversery', skipped: false, expired: false, revealed: false, audioSuspect: false, answerMs: 5000, budgetMs: 10000, cause: null }
  it('routes spelling, heard-another-word, unrecognized, slow, slip, context and audio', () => {
    expect(diagnoseItem(base)).toMatchObject({ type: 'spelling', target: 'follow' })
    expect(diagnoseItem({ ...base, word: 'ankle', wordId: 'ankle', firstAnswer: 'uncle' }, { confusable: ['uncle'] })).toMatchObject({ type: 'heard-other', target: 'pairs', pair: 'uncle' })
    expect(diagnoseItem({ ...base, firstAnswer: 'hello' }, { bankWords: new Set(['hello']) })).toMatchObject({ type: 'heard-other', target: 'pairs' })
    expect(diagnoseItem({ ...base, skipped: true, firstAnswer: 'draft' })).toMatchObject({ type: 'unrecognized', target: 'follow' })
    expect(diagnoseItem({ ...base, firstAnswer: '' })).toMatchObject({ type: 'unrecognized' })
    expect(diagnoseItem({ ...base, firstCorrect: true, firstAnswer: 'anniversary', answerMs: 9000 })).toMatchObject({ type: 'slow', target: 'budget' })
    expect(diagnoseItem({ ...base, cause: '手滑' })).toMatchObject({ type: 'slip', target: 'remove' })
    expect(diagnoseItem({ ...base, cause: '句中漏听' })).toMatchObject({ type: 'context', target: 'sentence' })
    expect(diagnoseItem({ ...base, audioSuspect: true })).toMatchObject({ type: 'audio', target: 'voice' })
  })
  it('returns null for an independent on-time pass and flags 3+ consecutive failures', () => {
    expect(diagnoseItem({ ...base, firstCorrect: true, firstAnswer: 'anniversary', answerMs: 4000 })).toBeNull()
    expect(diagnoseItem(base, { consecutive: 3 })).toMatchObject({ type: 'spelling', intensive: true })
  })
})

describe('pickAccent · balanced random and retest switching', () => {
  it('keeps locked replay, fixed mode, and balanced plan order', () => {
    expect(pickAccent({ locked: 'en-GB', random: true })).toBe('en-GB')
    expect(pickAccent({ base: 'en-AU', random: false })).toBe('en-AU')
    const plan = ['en-US', 'en-GB', 'en-AU', 'en-AU', 'en-US', 'en-GB']
    expect([0, 1, 2, 3, 4, 5].map(index => pickAccent({ index, plan, random: true }))).toEqual(plan)
  })
  it('switches to a different accent when the planned one matches the word’s last accent', () => {
    const plan = ['en-US', 'en-GB', 'en-AU']
    expect(pickAccent({ index: 0, plan, lastAccent: 'en-US', random: true })).toBe('en-GB')
    expect(pickAccent({ index: 0, plan: ['en-US'], lastAccent: 'en-US', random: true })).not.toBe('en-US')
    expect(pickAccent({ index: 1, plan, lastAccent: 'en-GB', random: true })).toBe('en-AU')
    expect(pickAccent({ index: 1, plan, lastAccent: 'en-US', random: true })).toBe('en-GB')
  })
})
