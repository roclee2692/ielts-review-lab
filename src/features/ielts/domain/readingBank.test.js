import { describe, expect, test } from 'vitest'
import {
  applyReadingMark, bankFacets, clearReadingMark, computeUserWordCounts, emptyReadingState,
  filterReadingBank, firstSense, formatForms, frequencyRank, ipaDisplay, isReadingWordInReview,
  linkedReadingWords, normalizeReadingState, readingOverview, recommendationScore, rootClassLabel,
  setReadingQueued, toggleReadingFavorite, toggleReadingPaused,
} from './readingBank.js'

const BANK = [
  {
    w: 'abandon', atlas: 1, ipa: 'əˈbændən', zh: '遗弃；放弃', senses: [{ p: 'v.', z: '遗弃；放弃', e: 'To leave something without intending to return.' }],
    ex: [{ e: 'Cities should not abandon recycling programmes.', z: '城市不应放弃回收计划。' }],
    col: [{ p: 'abandon a plan', z: '放弃计划' }], syn: ['desert'], awl: 8, ielts: 1, cefr: 'B2', topic: 'society', bnc: 2057, frq: 2182,
    forms: 'd:abandoned/p:abandoned/i:abandoning/3:abandons',
  },
  {
    w: 'academy', atlas: 1, ipa: 'əˈkædəmi', zh: '学院；学会', senses: [{ p: 'n.', z: '学院；学会', e: 'A school for a particular subject.' }],
    ex: [{ e: 'She attends a dance academy near the station.', z: '她在车站附近的一所舞蹈学校上学。' }],
    col: [{ p: 'a music academy', z: '音乐学院' }], awl: 5, cefr: 'B2', topic: 'education', bnc: 4366, frq: 4895,
  },
  { w: 'abbreviation', ipa: 'əˌbɹiviˈeɪʃən', zh: '缩写词', senses: [{ p: 'n.', z: '缩写词' }], ielts: 1, bnc: 15465, frq: 20008, forms: 's:abbreviations' },
  { w: 'abolish', zh: '废止', senses: [{ p: 'vt.', z: '废止' }], ielts: 1, awl: 9, topic: 'society' },
]

describe('reading state v2: decoupled bookmarks, review queue, pause and history (P0-5)', () => {
  test('migrates legacy v1 state without losing bookmarks or leaving known words stuck in review', () => {
    const legacy = normalizeReadingState({
      favorites: ['abandon', 'academy', 'missing', 'abandon'],
      marks: { abandon: 'fuzzy', academy: { level: 'known', at: 5 }, bad: { level: 'unknown' } },
      items: { abandon: { w: 'abandon', zh: '放弃' }, academy: { w: 'academy', zh: '学院', ipa: 'əˈkædəmi' } },
    })
    expect(legacy.version).toBe(2)
    expect(legacy.favorites).toEqual(['abandon', 'academy'])
    // Only non-known legacy words enter autoQueued; known words leave review automatically!
    expect(legacy.autoQueued).toEqual(['abandon'])
    expect(legacy.marks).toEqual({ abandon: { level: 'fuzzy', at: 0 }, academy: { level: 'known', at: 5 } })
  })

  test('marking fuzzy/new auto-queues WITHOUT touching favorites; marking known removes from autoQueued', () => {
    let state = applyReadingMark(emptyReadingState(), BANK[0], 'fuzzy', 100)
    expect(state.favorites).toEqual([]) // NEVER polluted!
    expect(state.autoQueued).toEqual(['abandon'])
    expect(isReadingWordInReview(state, 'abandon')).toBe(true)
    expect(state.history.abandon).toHaveLength(1)

    state = applyReadingMark(state, BANK[1], 'known', 200)
    expect(state.autoQueued).toEqual(['abandon'])
    expect(state.marks.academy.level).toBe('known')

    // User explicitly stars abandon, then marks it known: star remains, auto-review exits!
    state = toggleReadingFavorite(state, BANK[0], 250)
    expect(state.favorites).toEqual(['abandon'])
    state = applyReadingMark(state, BANK[0], 'known', 300)
    expect(state.favorites).toEqual(['abandon'])
    expect(state.autoQueued).toEqual([])
    expect(isReadingWordInReview(state, 'abandon')).toBe(false)
    expect(state.history.abandon.map(h => h.action)).toEqual(['mark', 'star', 'mark'])
  })

  test('unstarring never wipes marks, queue status or learning history', () => {
    let state = applyReadingMark(emptyReadingState(), BANK[0], 'fuzzy', 1)
    state = toggleReadingFavorite(state, BANK[0], 2)
    state = toggleReadingFavorite(state, BANK[0], 3) // unstar
    expect(state.favorites).toEqual([])
    expect(state.autoQueued).toEqual(['abandon'])
    expect(state.marks.abandon.level).toBe('fuzzy')
    expect(state.history.abandon.length).toBe(3)
    expect(state.items.abandon.w).toBe('abandon')
  })

  test('pause and manual queue controls work independently of bookmarks', () => {
    let state = applyReadingMark(emptyReadingState(), BANK[0], 'new', 1)
    state = toggleReadingPaused(state, BANK[0], 2)
    expect(isReadingWordInReview(state, 'abandon')).toBe(false)
    expect(state.paused.abandon).toBe(2)
    state = toggleReadingPaused(state, BANK[0], 3)
    expect(isReadingWordInReview(state, 'abandon')).toBe(true)

    state = setReadingQueued(state, BANK[1], true, 4)
    expect(isReadingWordInReview(state, 'academy')).toBe(true)
    expect(state.favorites).toEqual([])
    state = setReadingQueued(state, BANK[1], false, 5)
    expect(isReadingWordInReview(state, 'academy')).toBe(false)

    const cleared = clearReadingMark(state, 'academy', 6)
    expect(cleared.marks.academy).toBeUndefined()
    expect(cleared.history.academy).toBeDefined()
  })
})

describe('IPA accent labels, general frequency and transparent recommendation (P0-3)', () => {
  test('labels non-Atlas entries as US IPA instead of unlabeled default', () => {
    expect(ipaDisplay(BANK[0])).toEqual({ primary: { label: 'UK', value: 'əˈbændən' }, secondary: null })
    expect(ipaDisplay({ w: 'x', atlas: 1, ipa: 'ɒ', ipaUs: 'ɑː' })).toEqual({
      primary: { label: 'UK', value: 'ɒ' },
      secondary: { label: 'US', value: 'ɑː' },
    })
    expect(ipaDisplay(BANK[2])).toEqual({ primary: { label: 'US', value: 'əˌbɹiviˈeɪʃən' }, secondary: null })
    expect(ipaDisplay(BANK[3])).toEqual({ primary: null, secondary: null })
  })

  test('recommendationScore explains every point honestly and incorporates personal reading mistakes', () => {
    const counts = computeUserWordCounts([
      { domain: 'ielts', module: 'reading', questionSummary: 'abandon urban', correctAnswer: 'abandon' },
    ])
    expect(counts.abandon).toBe(1)
    const info = recommendationScore(BANK[0], { reading: emptyReadingState(), userCounts: counts })
    expect(info.score).toBeGreaterThan(50)
    expect(info.reasons.some(r => r.label.includes('AWL'))).toBe(true)
    expect(info.reasons.some(r => r.label.includes('通用词频'))).toBe(true)
    expect(info.reasons.some(r => r.label.includes('个人复盘'))).toBe(true)
  })
})

describe('filtering, sorting and formatting', () => {
  test('searches English, Chinese, examples, collocations and synonyms', () => {
    expect(filterReadingBank(BANK, { query: '放弃' }).map(entry => entry.w)).toEqual(['abandon'])
    expect(filterReadingBank(BANK, { query: 'recycling' }).map(entry => entry.w)).toEqual(['abandon'])
    expect(filterReadingBank(BANK, { query: 'music' }).map(entry => entry.w)).toEqual(['academy'])
    expect(filterReadingBank(BANK, { query: 'desert' }).map(entry => entry.w)).toEqual(['abandon'])
    expect(filterReadingBank(BANK, { query: 'ABAN' }).map(entry => entry.w)).toEqual(['abandon'])
  })

  test('filters by source, AWL sublist, topic, CEFR, favorites, queued and paused', () => {
    expect(filterReadingBank(BANK, { source: 'awl' }).map(entry => entry.w)).toEqual(['abandon', 'academy', 'abolish'])
    expect(filterReadingBank(BANK, { source: 'atlas' }).map(entry => entry.w)).toEqual(['abandon', 'academy'])
    expect(filterReadingBank(BANK, { awl: '5' }).map(entry => entry.w)).toEqual(['academy'])
    expect(filterReadingBank(BANK, { topic: 'education' }).map(entry => entry.w)).toEqual(['academy'])
    expect(filterReadingBank(BANK, { cefr: 'B2' }).map(entry => entry.w)).toEqual(['abandon', 'academy'])
    let reading = applyReadingMark(emptyReadingState(), BANK[0], 'fuzzy', 1)
    reading = toggleReadingFavorite(reading, BANK[1], 2)
    reading = toggleReadingPaused(reading, BANK[2], 3)
    expect(filterReadingBank(BANK, { mark: 'fuzzy' }, reading).map(entry => entry.w)).toEqual(['abandon'])
    expect(filterReadingBank(BANK, { mark: 'queued' }, reading).map(entry => entry.w)).toEqual(['abandon'])
    expect(filterReadingBank(BANK, { mark: 'favorites' }, reading).map(entry => entry.w)).toEqual(['academy'])
    expect(filterReadingBank(BANK, { mark: 'paused' }, reading).map(entry => entry.w)).toEqual(['abbreviation'])
  })

  test('sorts by recommended, general frequency, alphabet and AWL sublist', () => {
    expect(filterReadingBank(BANK, { sort: 'freq' }).map(entry => entry.w)).toEqual(['abandon', 'academy', 'abbreviation', 'abolish'])
    expect(filterReadingBank(BANK, { sort: 'alpha' }).map(entry => entry.w)).toEqual(['abandon', 'abbreviation', 'abolish', 'academy'])
    expect(filterReadingBank(BANK, { sort: 'awl' }).map(entry => entry.w)).toEqual(['academy', 'abandon', 'abolish', 'abbreviation'])
    const recOrder = filterReadingBank(BANK, { sort: 'recommended' }, emptyReadingState(), { userCounts: { abolish: 2 } })
    expect(recOrder[0].w).toBe('abolish')
    expect(frequencyRank(BANK[3])).toBe(Infinity)
    expect(frequencyRank(BANK[0])).toBe(2057)
  })

  test('overview and facets summarise the bank including queued and paused counts', () => {
    let reading = applyReadingMark(emptyReadingState(), BANK[0], 'fuzzy', 1)
    reading = applyReadingMark(reading, BANK[1], 'known', 2)
    reading = toggleReadingFavorite(reading, BANK[1], 3)
    reading = applyReadingMark(reading, BANK[3], 'new', 4)
    reading = toggleReadingPaused(reading, BANK[3], 5)
    expect(readingOverview(BANK, reading)).toEqual({
      total: 4, known: 1, fuzzy: 1, new: 1, marked: 3, unmarked: 1, favorites: 1, queued: 1, paused: 1,
    })
    expect(bankFacets(BANK)).toEqual({ topics: ['society', 'education'], cefr: ['B2'] })
  })

  test('links reading-review mistakes back to bank headwords and formats exchange/root labels', () => {
    const bank = [{ w: 'sustainable' }, { w: 'urban' }, { w: 'climate' }]
    const records = [
      { domain: 'ielts', module: 'reading', questionSummary: 'sustainable urban planning', correctAnswer: 'sustainable', synonyms: [{ question: 'city', passage: 'urban' }] },
      { domain: 'ielts', module: 'reading', questionSummary: 'urban transport', correctAnswer: 'bus' },
      { domain: 'ielts', module: 'listening', questionSummary: 'sustainable climate', correctAnswer: 'climate' },
    ]
    expect(linkedReadingWords(bank, records)).toEqual([{ word: 'urban', count: 2 }, { word: 'sustainable', count: 1 }])
    expect(formatForms('d:abandoned/p:abandoned/i:abandoning/3:abandons')).toBe('过去式 / 过去分词 abandoned · 现在分词 abandoning · 第三人称单数 abandons')
    expect(firstSense(BANK[0]).e).toContain('leave something')
    expect(rootClassLabel('root')).toBe('词根')
    expect(rootClassLabel('noun-forming suffix')).toBe('名词后缀')
  })
})
