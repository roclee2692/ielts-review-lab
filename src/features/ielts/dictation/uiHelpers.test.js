import { describe, expect, it } from 'vitest'
import { discoverConfusablePairs, editDistance, masteryStats } from './uiHelpers.js'

const item = (wordId, { correct = false, answerMs = 5000 } = {}) => ({
  wordId, word: wordId, resolved: true, firstCorrect: correct, firstAnswer: correct ? wordId : 'zzz',
  expired: false, skipped: false, revealed: false, cause: null, audioSuspect: false, answerMs, budgetMs: 10000,
})
const round = (id, today, items, origin = 'initial') => ({ id, no: 1, today, at: 1, origin, mode: 'practice', plannedReplays: 1, items })

describe('masteryStats', () => {
  it('counts today’s conversions and 7-day delayed retests', () => {
    const state = {
      rounds: [
        round('r1', '2026-12-01', [item('alpha'), item('beta')]),
        round('r2', '2026-12-09', [item('alpha', { correct: true })]),
        round('r3', '2026-12-18', [item('beta', { correct: true, answerMs: 6000 })], 'retest'),
      ],
      activeRound: null,
    }
    const stats = masteryStats(state, '2026-12-18')
    expect(stats.todayConversions).toBe(1)
    expect(stats.todayPasses).toBe(1)
    expect(stats.todayMinutes).toBe(0.1)
    expect(stats.delayedTests).toBe(2)
    expect(stats.delayedPasses).toBe(2)
    expect(stats.delayedRate).toBe(1)
  })

  it('does not count voice retests and reports an empty sample honestly', () => {
    const state = { rounds: [round('r1', '2026-12-18', [item('alpha', { correct: true })], 'voice')], activeRound: null }
    const stats = masteryStats(state, '2026-12-18')
    expect(stats.todayConversions).toBe(0)
    expect(stats.todayPasses).toBe(0)
    expect(stats.delayedTests).toBe(0)
    expect(stats.delayedRate).toBeNull()
  })
})

describe('auto confusable discovery', () => {
  it('computes small edit distances', () => {
    expect(editDistance('detail', 'retail')).toBe(1)
    expect(editDistance('detail', 'detail')).toBe(0)
    expect(editDistance('', 'abc')).toBe(3)
    expect(editDistance('sample', 'simple')).toBe(1)
  })

  it('suggests pairs from heard-other errors and from similar failed words, ignoring audio suspects and passed words', () => {
    const state = {
      rounds: [
        round('r1', '2026-12-18', [
          { wordId: 'ankle', resolved: true, firstCorrect: false, firstAnswer: 'uncle', cause: 'heard-other', audioSuspect: false },
          { wordId: 'detail', resolved: true, firstCorrect: false, firstAnswer: 'detial', cause: 'spelling', audioSuspect: false },
          { wordId: 'retail', resolved: true, firstCorrect: false, firstAnswer: 'retale', cause: 'spelling', audioSuspect: false },
          { wordId: 'government', resolved: true, firstCorrect: true, firstAnswer: 'government' },
          { wordId: 'health', resolved: true, firstCorrect: false, firstAnswer: 'helth', cause: 'audio', audioSuspect: true },
        ]),
        round('r2', '2026-12-18', [
          { wordId: 'ankle', resolved: true, firstCorrect: false, firstAnswer: 'uncle', cause: 'heard-other', audioSuspect: false },
        ], 'retest'),
      ],
      activeRound: null, words: {}, customWords: [],
    }
    const pairs = discoverConfusablePairs(state)
    expect(pairs[0]).toMatchObject({ id: 'ankle-uncle', a: 'ankle', b: 'uncle', heard: true, evidence: 6 })
    expect(pairs[0].note).toContain('写成了另一个词')
    const similar = pairs.find(pair => pair.id === 'detail-retail')
    expect(similar).toMatchObject({ a: 'detail', b: 'retail', heard: false, similar: true, evidence: 1 })
    expect(similar.note).toContain('只差一两个字母')
    expect(pairs.some(pair => [pair.a, pair.b].includes('health'))).toBe(false)
    expect(pairs.some(pair => [pair.a, pair.b].includes('government'))).toBe(false)
    expect(discoverConfusablePairs(state, { limit: 1 })).toHaveLength(1)
    expect(discoverConfusablePairs({ rounds: [], activeRound: null, words: {}, customWords: [] })).toEqual([])
  })
})
