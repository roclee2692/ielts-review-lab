import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import {
  ALL_SEMANTIC_CACHE_KEYS,
  LEGACY_SEMANTIC_CACHE_KEYS,
  SEMANTIC_CACHE_KEY,
  SEMANTIC_CACHE_MAX_ENTRIES,
  buildSemanticCacheKey,
  clearSemanticCache,
  readSemanticCache,
  writeSemanticCache,
} from './semanticCache.js'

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

const SAMPLE_DATA = Object.freeze({
  extractedClaims: [
    {
      subject: 'internet access',
      value: '60%',
      unit: '%',
      timeframe: '2020',
      comparison: 'none',
      direction: 'up',
    },
  ],
  semanticConsistency: 'consistent',
  grammarIssues: [
    {
      original: 'rose sharply into 60%',
      revision: 'rose sharply to 60%',
      reason: '搭配介词用 to',
    },
  ],
  correction: 'Internet access rose from 20% in 2010 to 60% in 2020.',
  explanation: '趋势和数值均与图表一致。',
  confidence: 0.93,
})

describe('semanticCache key generation and privacy', () => {
  test('exports expected versioned key constants and default capacity', () => {
    expect(SEMANTIC_CACHE_KEY).toBe('irl-ielts-ai-eval-cache-v2')
    expect(LEGACY_SEMANTIC_CACHE_KEYS).toEqual(['irl-ielts-ai-eval-cache-v1'])
    expect(ALL_SEMANTIC_CACHE_KEYS).toEqual([
      'irl-ielts-ai-eval-cache-v2',
      'irl-ielts-ai-eval-cache-v1',
    ])
    expect(SEMANTIC_CACHE_MAX_ENTRIES).toBe(80)
  })

  test('produces deterministic sc2:<safeItemId>:<32-hex> keys matching SHA-256 prefix without plaintext leakage', () => {
    const essay = 'Household internet access surged from 20% in 2010 to 60% in 2020, a threefold rise.'
    const key = buildSemanticCacheKey({
      itemId: 'trend-01',
      itemVersion: '1.0',
      answer: essay,
      ruleVersion: 'v0.9.5',
      provider: 'deepseek',
      model: 'deepseek-chat',
      strictness: 'standard',
      // Extra sensitive properties must be ignored and never leak into the key
      apiKey: 'sk-synthetic-secret-token-999',
      baseUrl: 'https://private-proxy.example.invalid/v1',
    })

    expect(key).toMatch(/^sc2:trend-01:[0-9a-f]{32}$/)
    expect(key).not.toContain('Household')
    expect(key).not.toContain('internet')
    expect(key).not.toContain('threefold')
    expect(key).not.toContain('sk-synthetic')
    expect(key).not.toContain('private-proxy')

    // Cross-check pure-JS SHA-256 against node:crypto to verify zero hash drift
    const expectedPayload = JSON.stringify([
      'sc2',
      'trend-01',
      '1.0',
      essay.toLowerCase(),
      'v0.9.5',
      'deepseek',
      'deepseek-chat',
      'standard',
    ])
    const expectedDigest = createHash('sha256').update(expectedPayload, 'utf8').digest('hex').slice(0, 32)
    expect(key).toBe(`sc2:trend-01:${expectedDigest}`)
  })

  test('normalizes whitespace, case, and smart quotes equivalently', () => {
    const k1 = buildSemanticCacheKey({
      itemId: 'trend-01',
      answer: "  The   rate\nROSE from ‘20%’ to “60%” in  2020. ",
      provider: 'deepseek',
      model: 'deepseek-chat',
    })
    const k2 = buildSemanticCacheKey({
      itemId: 'trend-01',
      answer: 'the rate rose from \'20%\' to "60%" in 2020.',
      provider: 'deepseek',
      model: 'deepseek-chat',
    })
    expect(k1).toBe(k2)
  })

  test('isolates keys across every required dimension', () => {
    const base = {
      itemId: 'trend-01',
      itemVersion: '1',
      answer: 'Internet access rose from 20% to 60%.',
      ruleVersion: 'rule-1',
      provider: 'deepseek',
      model: 'deepseek-chat',
      strictness: 'standard',
    }
    const baseKey = buildSemanticCacheKey(base)

    const variants = [
      { ...base, itemId: 'trend-02' },
      { ...base, itemVersion: '2' },
      { ...base, answer: 'Internet access rose fourfold from 20% to 60%.' },
      { ...base, ruleVersion: 'rule-2' },
      { ...base, provider: 'openai' },
      { ...base, model: 'deepseek-reasoner' },
      { ...base, strictness: 'strict' },
    ]

    const allKeys = [baseKey, ...variants.map(v => buildSemanticCacheKey(v))]
    expect(new Set(allKeys).size).toBe(allKeys.length)
  })

  test('sanitizes unsafe itemId segments while preserving uniqueness via digest', () => {
    const k1 = buildSemanticCacheKey({ itemId: 'a/b', answer: 'same' })
    const k2 = buildSemanticCacheKey({ itemId: 'a:b', answer: 'same' })
    expect(k1).toMatch(/^sc2:a_b:[0-9a-f]{32}$/)
    expect(k2).toMatch(/^sc2:a_b:[0-9a-f]{32}$/)
    expect(k1).not.toBe(k2)
  })
})

describe('semanticCache read, write, sanitization, LRU, and failure handling', () => {
  test('writes and reads sanitized v2 entries and ignores legacy v1 entries', () => {
    const storage = createMemoryStorage({
      'irl-ielts-ai-eval-cache-v1': JSON.stringify({
        'v1|trend-01|my private essay|deepseek|deepseek-chat|standard': {
          data: SAMPLE_DATA,
          cachedAt: 100,
        },
      }),
    })

    // Never reads legacy v1 plaintext cache
    expect(readSemanticCache('v1|trend-01|my private essay|deepseek|deepseek-chat|standard', storage)).toBeNull()

    const key = buildSemanticCacheKey({ itemId: 'trend-01', answer: 'My private essay' })
    expect(writeSemanticCache(key, { data: SAMPLE_DATA, cachedAt: 500 }, storage)).toBe(true)

    // Opportunistically removes legacy v1 cache on v2 write
    expect(storage.getItem('irl-ielts-ai-eval-cache-v1')).toBeNull()

    const hit = readSemanticCache(key, storage)
    expect(hit).toEqual({ data: SAMPLE_DATA, cachedAt: 500 })
  })

  test('strips credential/essay fields from outer metadata and nested data, and refuses mock or missing data', () => {
    const storage = createMemoryStorage()
    const key = buildSemanticCacheKey({ itemId: 'trend-01', answer: 'Synthetic answer text' })

    // Refuses mock entries and entries without object data
    expect(writeSemanticCache(key, { data: SAMPLE_DATA, mock: true }, storage)).toBe(false)
    expect(writeSemanticCache(key, { data: SAMPLE_DATA, meta: { mock: true } }, storage)).toBe(false)
    expect(writeSemanticCache(key, { data: null }, storage)).toBe(false)
    expect(writeSemanticCache(key, { data: [] }, storage)).toBe(false)
    expect(storage.getItem(SEMANTIC_CACHE_KEY)).toBeNull()

    const dirtyEntry = {
      data: {
        ...SAMPLE_DATA,
        extractedClaims: [
          { ...SAMPLE_DATA.extractedClaims[0], apiKey: 'sk-claim-secret', rawAnswer: 'claim-essay' },
        ],
        grammarIssues: [
          { ...SAMPLE_DATA.grammarIssues[0], token: 'tok-issue-secret' },
        ],
        apiKey: 'sk-data-secret',
        ttsApiKey: 'tts-data-secret',
        authorization: 'Bearer data-auth',
        token: 'tok-data',
        secret: 'sec-data',
        password: 'pw-data',
        key: 'key-data',
        answer: 'data-answer-secret',
        rawAnswer: 'data-raw-answer',
        essay: 'data-essay-secret',
        prompt: 'data-prompt-secret',
      },
      cachedAt: 1234,
      provider: 'deepseek',
      model: 'deepseek-chat',
      strictness: 'standard',
      apiKey: 'sk-outer-secret',
      ttsApiKey: 'tts-outer-secret',
      authorization: 'Bearer outer-auth',
      token: 'tok-outer',
      secret: 'sec-outer',
      password: 'pw-outer',
      key: 'key-outer',
      answer: 'outer-answer-secret',
      rawAnswer: 'outer-raw-answer',
      essay: 'outer-essay-secret',
      prompt: 'outer-prompt-secret',
      baseUrl: 'https://outer-private.invalid/v1',
    }

    expect(writeSemanticCache(key, dirtyEntry, storage)).toBe(true)

    const rawStored = storage.getItem(SEMANTIC_CACHE_KEY) || ''
    for (const forbidden of [
      'sk-claim-secret',
      'claim-essay',
      'tok-issue-secret',
      'sk-data-secret',
      'tts-data-secret',
      'data-auth',
      'tok-data',
      'sec-data',
      'pw-data',
      'key-data',
      'data-answer-secret',
      'data-raw-answer',
      'data-essay-secret',
      'data-prompt-secret',
      'sk-outer-secret',
      'tts-outer-secret',
      'outer-auth',
      'tok-outer',
      'sec-outer',
      'pw-outer',
      'key-outer',
      'outer-answer-secret',
      'outer-raw-answer',
      'outer-essay-secret',
      'outer-prompt-secret',
      'outer-private.invalid',
    ]) {
      expect(rawStored).not.toContain(forbidden)
    }

    const parsed = readSemanticCache(key, storage)
    expect(parsed).toEqual({
      data: SAMPLE_DATA,
      cachedAt: 1234,
      provider: 'deepseek',
      model: 'deepseek-chat',
      strictness: 'standard',
    })
  })

  test('enforces LRU capacity limit by evicting oldest cachedAt entries', () => {
    const storage = createMemoryStorage()
    const keys = [1, 2, 3, 4].map(i => buildSemanticCacheKey({ itemId: `trend-0${i}`, answer: `answer ${i}` }))

    expect(writeSemanticCache(keys[0], { data: SAMPLE_DATA, cachedAt: 100 }, storage, 3)).toBe(true)
    expect(writeSemanticCache(keys[1], { data: SAMPLE_DATA, cachedAt: 200 }, storage, 3)).toBe(true)
    expect(writeSemanticCache(keys[2], { data: SAMPLE_DATA, cachedAt: 300 }, storage, 3)).toBe(true)
    // Refresh keys[0] to become newest before inserting keys[3]
    expect(writeSemanticCache(keys[0], { data: SAMPLE_DATA, cachedAt: 350 }, storage, 3)).toBe(true)
    expect(writeSemanticCache(keys[3], { data: SAMPLE_DATA, cachedAt: 400 }, storage, 3)).toBe(true)

    expect(readSemanticCache(keys[1], storage)).toBeNull()
    expect(readSemanticCache(keys[0], storage)?.cachedAt).toBe(350)
    expect(readSemanticCache(keys[2], storage)?.cachedAt).toBe(300)
    expect(readSemanticCache(keys[3], storage)?.cachedAt).toBe(400)
  })

  test('enforces default capacity of 80 entries even on same-millisecond writes', () => {
    const storage = createMemoryStorage()
    const keys = []
    for (let i = 0; i < SEMANTIC_CACHE_MAX_ENTRIES + 5; i += 1) {
      const k = buildSemanticCacheKey({ itemId: 'trend-01', answer: `same-ms answer ${i}` })
      keys.push(k)
      expect(writeSemanticCache(k, { data: SAMPLE_DATA, cachedAt: 1000 }, storage)).toBe(true)
    }

    const stored = JSON.parse(storage.getItem(SEMANTIC_CACHE_KEY))
    expect(Object.keys(stored)).toHaveLength(SEMANTIC_CACHE_MAX_ENTRIES)
    for (let i = 0; i < 5; i += 1) {
      expect(readSemanticCache(keys[i], storage)).toBeNull()
    }
    expect(readSemanticCache(keys[keys.length - 1], storage)?.data).toEqual(SAMPLE_DATA)
  })

  test('clearSemanticCache removes both current v2 and legacy v1 keys while leaving unrelated keys intact', () => {
    const storage = createMemoryStorage({
      'irl-ielts-ai-eval-cache-v1': '{"v1|k":{"data":{}}}',
      'irl-ielts-ai-eval-cache-v2': '{"sc2:k":{"data":{}}}',
      'unrelated-theme': 'light',
    })

    expect(clearSemanticCache(storage)).toBe(true)
    expect(storage.getItem('irl-ielts-ai-eval-cache-v1')).toBeNull()
    expect(storage.getItem('irl-ielts-ai-eval-cache-v2')).toBeNull()
    expect(storage.getItem('unrelated-theme')).toBe('light')
  })

  test('handles quota errors, malformed JSON, and unavailable storage without throwing', () => {
    expect(readSemanticCache('sc2:trend-01:deadbeef', null)).toBeNull()
    expect(writeSemanticCache('sc2:trend-01:deadbeef', { data: SAMPLE_DATA }, null)).toBe(false)
    expect(clearSemanticCache(null)).toBe(false)

    const corrupted = createMemoryStorage({ [SEMANTIC_CACHE_KEY]: '{not-valid-json' })
    expect(readSemanticCache('sc2:trend-01:deadbeef', corrupted)).toBeNull()
    expect(writeSemanticCache('sc2:trend-01:deadbeef', { data: SAMPLE_DATA }, corrupted)).toBe(true)
    expect(readSemanticCache('sc2:trend-01:deadbeef', corrupted)?.data).toEqual(SAMPLE_DATA)

    const quotaStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => { throw new Error('SecurityError') },
    }
    expect(() => writeSemanticCache('sc2:trend-01:deadbeef', { data: SAMPLE_DATA }, quotaStorage)).not.toThrow()
    expect(writeSemanticCache('sc2:trend-01:deadbeef', { data: SAMPLE_DATA }, quotaStorage)).toBe(false)
    expect(clearSemanticCache(quotaStorage)).toBe(false)
  })
})
