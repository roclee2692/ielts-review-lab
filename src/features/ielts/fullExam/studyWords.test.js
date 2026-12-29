import { describe, expect, test, beforeEach } from 'vitest'
import {
  normalizeWord, lookupCandidates, resolveGloss, tokenize, findFocusRange, isAutoMarked,
  readStudyState, toggleStudyFavorite, setStudyKnown, STUDY_WORDS_STORAGE_KEY, VOCAB_STORAGE_KEY,
} from './studyWords.js'

const GLOSSARY = {
  harbour: ['港口', 'ˈhɑːbə', 2],
  sustainable: ['可持续的', 'səˈsteɪnəbl', 2],
  epiphytic: ['附生的', '', 3],
  cat: ['猫', 'kæt', 1],
  harbourer: ['港口工作者', '', 2],
  child: ['孩子', 'tʃaɪld', 1],
  run: ['跑', 'rʌn', 1],
}

function fakeStorage() {
  const m = new Map()
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _map: m }
}

describe('studyWords normalization & lookup', () => {
  test('curly apostrophes and case normalize', () => {
    expect(normalizeWord('Harbour’s')).toBe("harbour's")
    expect(resolveGloss(GLOSSARY, 'HARBOURS')?.key).toBe('harbour')
    expect(resolveGloss(GLOSSARY, 'harbour’s')?.key).toBe('harbour')
  })
  test('plurals / ies / ing resolve to dictionary key', () => {
    expect(resolveGloss({ city: ['城市', '', 1] }, 'cities')?.key).toBe('city')
    expect(resolveGloss(GLOSSARY, 'running')?.key).toBe('run')
    expect(resolveGloss(GLOSSARY, 'children') ?? null).toBeNull() // no guessing beyond candidates present
    expect(lookupCandidates('cats')).toContain('cat')
  })
  test('band parsing: 1 basic never auto-marked, 2/3 marked until known', () => {
    expect(isAutoMarked(resolveGloss(GLOSSARY, 'cat'), new Set())).toBe(false)
    expect(isAutoMarked(resolveGloss(GLOSSARY, 'sustainable'), new Set())).toBe(true)
    expect(isAutoMarked(resolveGloss(GLOSSARY, 'epiphytic'), new Set(['epiphytic']))).toBe(false)
    expect(resolveGloss(GLOSSARY, 'unknownword')).toBeNull()
    expect(resolveGloss(null, 'cat')).toBeNull()
  })
  test('tokenize preserves offsets', () => {
    const toks = tokenize("A cat's harbour, bright!")
    const words = toks.filter(t => t.isWord).map(t => t.text)
    expect(words).toEqual(['A', "cat's", 'harbour', 'bright'])
    expect("A cat's harbour, bright!".slice(toks.find(t => t.text === 'harbour').start, toks.find(t => t.text === 'harbour').end)).toBe('harbour')
  })
  test('findFocusRange matches across casing and punctuation, never invents', () => {
    const text = 'The Sustainable, HARBOUR lights — guided ships!'
    const r = findFocusRange(text, 'sustainable harbour')
    expect(r).not.toBeNull()
    expect(text.slice(r[0], r[1]).replace(/[^\w\s']/g, '').replace(/\s+/g, ' ').trim().toLowerCase()).toContain('sustainable')
    expect(findFocusRange(text, 'mountain absence entirely')).toBeNull()
    expect(findFocusRange(text, '')).toBeNull()
    const curly = findFocusRange('It is the harbour’s keeper.', "HARBOUR'S keeper")
    expect(curly).not.toBeNull()
  })
})

describe('studyWords persistence (fake storage, synthetic words only)', () => {
  let s
  beforeEach(() => { s = fakeStorage() })
  test('favorite writes own mirror + existing vocab reading schema, removable', () => {
    const entry = resolveGloss(GLOSSARY, 'sustainable')
    let state = toggleStudyFavorite(entry, s)
    expect(state.favorites.map(f => f.word)).toContain('sustainable')
    const vocab = JSON.parse(s.getItem(VOCAB_STORAGE_KEY))
    expect(vocab.reading.favorites).toContain('sustainable')
    expect(vocab.reading.items.sustainable.zh).toBe('可持续的')
    expect(JSON.parse(s.getItem(STUDY_WORDS_STORAGE_KEY)).favorites.length).toBeGreaterThan(0)
    state = toggleStudyFavorite(entry, s)
    expect(state.favorites.map(f => f.word)).not.toContain('sustainable')
    expect(JSON.parse(s.getItem(VOCAB_STORAGE_KEY)).reading.favorites).not.toContain('sustainable')
  })
  test('known override persists in vocab marks and can be cleared', () => {
    toggleStudyFavorite(resolveGloss(GLOSSARY, 'harbour'), s)
    let state = setStudyKnown(resolveGloss(GLOSSARY, 'harbour'), true, s)
    expect(state.known.has('harbour')).toBe(true)
    expect(JSON.parse(s.getItem(VOCAB_STORAGE_KEY)).reading.marks.harbour.level).toBe('known')
    state = setStudyKnown(resolveGloss(GLOSSARY, 'harbour'), false, s)
    expect(state.known.has('harbour')).toBe(false)
    expect(readStudyState(s).favorites.map(f => f.word)).toContain('harbour') // favorite untouched by known toggle
  })
  test('reading plain vocab state written by existing app shape is honoured', () => {
    s.setItem(VOCAB_STORAGE_KEY, JSON.stringify({ reading: { version: 2, favorites: ['cat'], autoQueued: [], paused: {}, marks: { cat: { level: 'known', at: 1 } }, items: { cat: { w: 'cat', zh: '猫' } }, history: {} } }))
    const state = readStudyState(s)
    expect(state.favorites.map(f => f.word)).toContain('cat')
    expect(state.known.has('cat')).toBe(true)
  })
})
