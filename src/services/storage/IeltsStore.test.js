import { beforeEach, describe, expect, test } from 'vitest'
import {
  IELTS_KEYS,
  clearIeltsData,
  exportIeltsData,
  importIeltsData,
  loadIeltsSettings,
  saveIeltsSettings,
  saveIeltsValue,
} from './IeltsStore.js'
import { MISTAKE_KEYS } from './MistakesStore.js'
import {
  LEGACY_SEMANTIC_CACHE_KEYS,
  SEMANTIC_CACHE_KEY,
  buildSemanticCacheKey,
  writeSemanticCache,
} from '../../features/ielts/ai/semanticCache.js'

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get length() {
      return map.size
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
    clear() {
      map.clear()
    },
    snapshot() {
      return Object.fromEntries(map.entries())
    },
  }
}

beforeEach(() => localStorage.clear())

describe('IELTS local settings and export', () => {
  test('settings default to DeepSeek and merge partial updates', () => {
    expect(loadIeltsSettings()).toMatchObject({ provider: 'deepseek', model: 'deepseek-chat', transport: 'direct' })
    saveIeltsSettings({ targetBand: '7.0+', strictness: 'strict' })
    expect(loadIeltsSettings()).toMatchObject({ targetBand: '7.0+', strictness: 'strict', provider: 'deepseek' })
  })

  test('export includes learner data but never either API key', () => {
    saveIeltsSettings({ apiKey: 'sk-model-secret', ttsApiKey: 'tts-secret' })
    saveIeltsValue(IELTS_KEYS.reviews, [{ id: 'review-1', source: '原创示例' }])
    saveIeltsValue(IELTS_KEYS.reviewSchedule, { version: 1, items: { 'vocab:v1': { dueDate: '2026-10-24' } } })
    saveIeltsValue(IELTS_KEYS.modelAudit, [{ id: 'audit-1', templateId: 'ielts.reading.explain' }])
    const exported = exportIeltsData()
    const serialized = JSON.stringify(exported)
    expect(serialized).toContain('review-1')
    expect(serialized).toContain('vocab:v1')
    expect(serialized).toContain('audit-1')
    expect(serialized).not.toContain('sk-model-secret')
    expect(serialized).not.toContain('tts-secret')
  })

  test('round-trips v2 reading state and drill drafts without losing keys on duplicate import', () => {
    saveIeltsSettings({ apiKey: 'keep-local-key', targetBand: '7.0' })
    saveIeltsValue(IELTS_KEYS.vocab, {
      favorites: [],
      custom: [{ id: 'c1', expression: 'edge up', meaning: '小幅上升' }],
      reading: {
        version: 2,
        favorites: ['sustain'],
        autoQueued: ['abandon'],
        paused: { urban: 10 },
        marks: { abandon: { level: 'fuzzy', at: 1 }, sustain: { level: 'known', at: 2 } },
        items: { abandon: { w: 'abandon', zh: '放弃', ipa: 'əˈbændən', atlas: 1 }, sustain: { w: 'sustain', zh: '维持' } },
        history: { abandon: [{ at: 1, action: 'mark', level: 'fuzzy' }] },
      },
    })
    saveIeltsValue(IELTS_KEYS.drills, {
      grammar: { 'tense-01': { attempts: 1, correct: 0, firstCorrect: false, firstAnswer: 0 } },
      writing: { 'translate-01': { attempts: 1, firstAnswer: 'draft 1', rewrite: 'rw 1', secondRewrite: 'rw 2' } },
      weak: {},
      drafts: { 'writing:translate-02': { text: 'wip', rewrite: '', secondRewrite: '', updatedAt: 5 } },
    })
    const exported = exportIeltsData()
    clearIeltsData()
    saveIeltsSettings({ apiKey: 'keep-local-key' })
    importIeltsData(exported)
    importIeltsData(exported) // duplicate import must remain idempotent
    expect(loadIeltsSettings().apiKey).toBe('keep-local-key')
    const vocab = JSON.parse(localStorage.getItem(IELTS_KEYS.vocab))
    expect(vocab.reading.autoQueued).toEqual(['abandon'])
    expect(vocab.reading.favorites).toEqual(['sustain'])
    expect(vocab.reading.history.abandon).toHaveLength(1)
    const drills = JSON.parse(localStorage.getItem(IELTS_KEYS.drills))
    expect(drills.writing['translate-01'].firstAnswer).toBe('draft 1')
    expect(drills.drafts['writing:translate-02'].text).toBe('wip')
  })

  test('clear removes settings, reviews, notes and imported lists', () => {
    saveIeltsSettings({ apiKey: 'secret' })
    saveIeltsValue(IELTS_KEYS.reviews, [{ id: 'r' }])
    saveIeltsValue(IELTS_KEYS.knowledge, { notes: [{ title: 'n' }], edited: {} })
    clearIeltsData()
    for (const key of Object.values(IELTS_KEYS)) expect(localStorage.getItem(key)).toBeNull()
  })
})

describe('IELTS semantic cache privacy, clearing, restore, and atomic rollback (memory storage)', () => {
  const LEGACY_CACHE_KEY = LEGACY_SEMANTIC_CACHE_KEYS[0]
  const ESSAY_TEXT = 'Household broadband adoption increased threefold from 20% to 60%.'
  const LEGACY_ENTRY_KEY = `v1|trend-01|${ESSAY_TEXT.toLowerCase()}|deepseek|deepseek-chat|standard`
  const CACHED_EVAL = {
    extractedClaims: [
      { subject: 'broadband', value: '60%', unit: '%', timeframe: '2020', comparison: 'none', direction: 'up' },
    ],
    semanticConsistency: 'consistent',
    grammarIssues: [],
    correction: 'Broadband adoption increased from 20% to 60%.',
    explanation: 'Unique cached evaluation sentinel text.',
    confidence: 0.94,
  }

  function seedMemoryStorage() {
    const mem = createMemoryStorage({
      [IELTS_KEYS.settings]: JSON.stringify({
        targetBand: '7.0',
        strictness: 'strict',
        provider: 'deepseek',
        apiKey: 'sk-local-synthetic',
        model: 'deepseek-chat',
        baseUrl: 'https://api.deepseek.com/v1',
        ttsApiKey: 'tts-local-synthetic',
      }),
      [IELTS_KEYS.reviews]: JSON.stringify([{ id: 'review-mem-1', source: 'Synthetic Test' }]),
      [IELTS_KEYS.drills]: JSON.stringify({
        grammar: {},
        writing: { 'trend-01': { attempts: 1, firstAnswer: ESSAY_TEXT } },
        weak: {},
        drafts: {},
      }),
      'notes.Passage.1': 'Synthetic IELTS note',
      [MISTAKE_KEYS.unified]: JSON.stringify({
        version: 2,
        records: [
          { id: 'algo-keep-1', domain: 'algorithm', module: 'algorithm' },
          { id: 'ielts-drop-1', domain: 'ielts', module: 'writing' },
        ],
        algorithmScores: { dp: { best: 90 } },
      }),
      'algoviz-wrong-questions': JSON.stringify({ dp: [0, 2] }),
      'app-theme': 'light',
    })

    const v2Key = buildSemanticCacheKey({
      itemId: 'trend-01',
      itemVersion: '1',
      answer: ESSAY_TEXT,
      ruleVersion: '0.9.5',
      provider: 'deepseek',
      model: 'deepseek-chat',
      strictness: 'strict',
    })
    writeSemanticCache(v2Key, { data: CACHED_EVAL, cachedAt: 1000 }, mem)
    // Inject legacy v1 plaintext essay cache AFTER v2 write to reproduce pre-0.9.5 residue
    mem.setItem(
      LEGACY_CACHE_KEY,
      JSON.stringify({
        [LEGACY_ENTRY_KEY]: { data: CACHED_EVAL, cachedAt: 500 },
      }),
    )
    return { mem, v2Key }
  }

  test('clearIeltsData(memStorage) removes both v1 plaintext essay cache and v2 cache while preserving non-IELTS data', () => {
    const { mem } = seedMemoryStorage()
    expect(mem.getItem(LEGACY_CACHE_KEY)).toContain(ESSAY_TEXT.toLowerCase())
    expect(mem.getItem(SEMANTIC_CACHE_KEY)).not.toBeNull()

    clearIeltsData(mem)

    expect(mem.getItem(LEGACY_CACHE_KEY)).toBeNull()
    expect(mem.getItem(SEMANTIC_CACHE_KEY)).toBeNull()
    for (const key of Object.values(IELTS_KEYS)) expect(mem.getItem(key)).toBeNull()
    expect(mem.getItem('notes.Passage.1')).toBeNull()

    const serializedRemaining = JSON.stringify(mem.snapshot())
    expect(serializedRemaining).not.toContain(ESSAY_TEXT.toLowerCase())
    expect(serializedRemaining).not.toContain(ESSAY_TEXT)
    expect(serializedRemaining).not.toContain('Unique cached evaluation sentinel text.')

    // Non-IELTS mistakes and unrelated storage keys survive intact
    const unified = JSON.parse(mem.getItem(MISTAKE_KEYS.unified))
    expect(unified.records).toEqual([{ id: 'algo-keep-1', domain: 'algorithm', module: 'algorithm' }])
    expect(unified.algorithmScores).toEqual({ dp: { best: 90 } })
    expect(mem.getItem('algoviz-wrong-questions')).toBe(JSON.stringify({ dp: [0, 2] }))
    expect(mem.getItem('app-theme')).toBe('light')
  })

  test('exportIeltsData(memStorage) never includes semantic cache keys or cached evaluation values', () => {
    const { mem, v2Key } = seedMemoryStorage()
    const exported = exportIeltsData(mem)
    const serialized = JSON.stringify(exported)

    expect(serialized).not.toContain(LEGACY_CACHE_KEY)
    expect(serialized).not.toContain(SEMANTIC_CACHE_KEY)
    expect(serialized).not.toContain(v2Key)
    expect(serialized).not.toContain(LEGACY_ENTRY_KEY)
    expect(serialized).not.toContain('Unique cached evaluation sentinel text.')
    expect(serialized).not.toContain('sk-local-synthetic')
    expect(serialized).not.toContain('tts-local-synthetic')
    expect(serialized).not.toContain('algo-keep-1')
    expect(serialized).toContain('review-mem-1')
  })

  test('importIeltsData(backup, memStorage) clears both v1 and v2 caches while preserving local credentials and non-IELTS data', () => {
    const { mem } = seedMemoryStorage()
    const backup = exportIeltsData(mem)

    // Modify live reviews and inject fresh v1/v2 caches before restoring backup
    mem.setItem(IELTS_KEYS.reviews, JSON.stringify([{ id: 'review-live-unsaved' }]))
    expect(mem.getItem(LEGACY_CACHE_KEY)).not.toBeNull()
    expect(mem.getItem(SEMANTIC_CACHE_KEY)).not.toBeNull()

    importIeltsData(backup, mem)

    expect(mem.getItem(LEGACY_CACHE_KEY)).toBeNull()
    expect(mem.getItem(SEMANTIC_CACHE_KEY)).toBeNull()
    expect(JSON.parse(mem.getItem(IELTS_KEYS.reviews))).toEqual([{ id: 'review-mem-1', source: 'Synthetic Test' }])
    expect(JSON.parse(mem.getItem(IELTS_KEYS.settings)).apiKey).toBe('sk-local-synthetic')
    expect(JSON.parse(mem.getItem(MISTAKE_KEYS.unified)).records.map(r => r.id).sort()).toEqual([
      'algo-keep-1',
      'ielts-drop-1',
    ])
    expect(mem.getItem('algoviz-wrong-questions')).toBe(JSON.stringify({ dp: [0, 2] }))
    expect(mem.getItem('app-theme')).toBe('light')
  })

  test('empty v1 backup still fails validation and leaves existing caches untouched', () => {
    const { mem } = seedMemoryStorage()
    const before = mem.snapshot()
    expect(() => importIeltsData({ version: 1 }, mem)).toThrow()
    expect(mem.snapshot()).toEqual(before)
  })

  test('write failure during clearIeltsData rolls back atomically and preserves all prior keys', () => {
    const { mem } = seedMemoryStorage()
    const before = mem.snapshot()
    const originalRemove = mem.removeItem.bind(mem)
    mem.removeItem = key => {
      if (key === LEGACY_CACHE_KEY) throw new Error('Simulated removeItem failure')
      originalRemove(key)
    }

    expect(() => clearIeltsData(mem)).toThrow('存储失败，已撤销本次更改')
    expect(mem.snapshot()).toEqual(before)
    expect(JSON.parse(mem.getItem(MISTAKE_KEYS.unified)).records.map(r => r.id).sort()).toEqual([
      'algo-keep-1',
      'ielts-drop-1',
    ])
    expect(mem.getItem('app-theme')).toBe('light')
  })

  test('write failure during importIeltsData rolls back atomically without dropping prior caches or non-IELTS data', () => {
    const { mem } = seedMemoryStorage()
    const backup = exportIeltsData(mem)
    mem.setItem(IELTS_KEYS.reviews, JSON.stringify([{ id: 'review-before-failed-import' }]))
    const before = mem.snapshot()

    const originalRemove = mem.removeItem.bind(mem)
    mem.removeItem = key => {
      if (key === SEMANTIC_CACHE_KEY) throw new Error('Simulated cache clear failure')
      originalRemove(key)
    }

    expect(() => importIeltsData(backup, mem)).toThrow('存储失败，已撤销本次更改')
    expect(mem.snapshot()).toEqual(before)
    expect(mem.getItem(LEGACY_CACHE_KEY)).toBe(before[LEGACY_CACHE_KEY])
    expect(mem.getItem(SEMANTIC_CACHE_KEY)).toBe(before[SEMANTIC_CACHE_KEY])
    expect(mem.getItem('algoviz-wrong-questions')).toBe(JSON.stringify({ dp: [0, 2] }))
    expect(mem.getItem('app-theme')).toBe('light')
  })
})
