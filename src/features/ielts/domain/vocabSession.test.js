import { describe, expect, test } from 'vitest'
import { buildVocabSession, isStablyMastered, summarizeVocabSession } from './vocabSession.js'

const BANK = [
  { w: 'sustain', atlas: 1, zh: '维持', awl: 5, ielts: 1, bnc: 2500, ex: [{ e: 'We must sustain economic growth.' }], syn: ['maintain', 'uphold'] },
  { w: 'urban', atlas: 1, zh: '城市的', awl: 4, ielts: 1, bnc: 1200, ex: [{ e: 'Urban areas face congestion.' }], syn: ['city', 'metropolitan'] },
  { w: 'allocate', atlas: 1, zh: '分配', awl: 6, bnc: 4000, ex: [{ e: 'Funds are allocated fairly.' }], syn: ['assign', 'distribute'] },
  { w: 'trivial', atlas: 1, zh: '琐碎的', bnc: 9000, ex: [{ e: 'This is a trivial mistake.' }], syn: ['minor', 'insignificant'] },
  { w: 'simple', atlas: 1, zh: '简单的', bnc: 400, ex: [{ e: 'It is a simple rule.' }], syn: ['easy', 'basic'] },
]

describe('vocabSession (P1 4-mode training)', () => {
  test('skips stably mastered words by default and optionally samples them', () => {
    const reading = {
      version: 2,
      favorites: [],
      autoQueued: [],
      marks: { simple: { level: 'known', at: 1 }, urban: { level: 'known', at: 2 } },
      items: { simple: { w: 'simple', zh: '简单的' }, urban: { w: 'urban', zh: '城市的' } },
    }
    expect(isStablyMastered(reading, 'simple')).toBe(true)
    const noSample = buildVocabSession(BANK, { mode: 'quick', reading, sampleMastered: false, limit: 10 })
    expect(noSample.cards.map(c => c.word)).not.toContain('simple')
    expect(noSample.cards.map(c => c.word)).not.toContain('urban')

    const withSample = buildVocabSession(BANK, { mode: 'quick', reading, sampleMastered: true, masteredSampleCount: 1, limit: 10, rng: () => 0.1 })
    expect(withSample.sampledMastered).toBe(1)
    expect(withSample.cards.some(c => c.isMasteredSample)).toBe(true)
  })

  test('supports context, synonym and weak modes with budget sizing', () => {
    const reading = {
      version: 2,
      favorites: [],
      autoQueued: ['allocate'],
      marks: { allocate: { level: 'fuzzy', at: 1 } },
      items: { allocate: { w: 'allocate', zh: '分配' } },
    }
    const ctx = buildVocabSession(BANK, { mode: 'context', reading, budgetMinutes: 5, sampleMastered: false })
    expect(ctx.cards.every(c => c.entry.ex?.length > 0)).toBe(true)

    const syn = buildVocabSession(BANK, { mode: 'synonym', reading, replacements: [{ id: 'a→b', question: 'cities', passage: 'urban areas' }], rng: () => 0.3 })
    expect(syn.cards.length).toBeGreaterThan(0)
    expect(syn.cards[0].options).toContain('urban areas')

    const weak = buildVocabSession(BANK, {
      mode: 'weak',
      reading,
      records: [{ domain: 'ielts', module: 'reading', questionSummary: 'trivial error' }],
      dictationWeakWords: ['sustain'],
    })
    expect(weak.cards.map(c => c.word).sort()).toEqual(['allocate', 'sustain', 'trivial'])
  })

  test('summarizes recognition latency and weak words accurately', () => {
    const summary = summarizeVocabSession([
      { word: 'a', level: 'known', latencyMs: 600 },
      { word: 'b', level: 'fuzzy', latencyMs: 2400 },
      { word: 'c', level: 'new', latencyMs: 1200 },
    ])
    expect(summary.total).toBe(3)
    expect(summary.counts).toMatchObject({ known: 1, fuzzy: 1, new: 1 })
    expect(summary.medianLatencyMs).toBe(1200)
    expect(summary.weakWords).toEqual(['b', 'c'])
    expect(summary.slowest[0]).toEqual({ word: 'b', latencyMs: 2400 })
  })
})
