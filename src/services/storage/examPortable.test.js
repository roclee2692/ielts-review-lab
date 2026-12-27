import { describe, expect, test } from 'vitest'
import { exportIeltsData, importIeltsData, clearIeltsData } from './IeltsStore.js'
import { MISTAKE_KEYS } from './MistakesStore.js'
import { EXAM_SNAPSHOT_KEY, EXAM_HISTORY_KEY } from '../../features/ielts/fullExam/conductor.js'
import { STORAGE_KEY as DICTATION_LAB_KEY } from '../../features/ielts/dictation/store.js'

// Synthetic in-memory Storage only: no real browser profile data is read or written.
function mockStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get length() { return map.size },
    key(i) { return Array.from(map.keys())[i] ?? null },
    getItem(k) { return map.has(k) ? map.get(k) : null },
    setItem(k, v) { map.set(k, String(v)) },
    removeItem(k) { map.delete(k) },
    dump() { return Object.fromEntries(map.entries()) },
  }
}

const attempt = (attemptId, band = 6.5) => ({
  attemptId,
  examId: 'c12-test-1',
  finishedAt: '2026-12-26T00:00:00.000Z',
  results: { listening: { band }, reading: { band }, writing: { band } },
})

function seed(storage) {
  storage.setItem('irl-ielts-settings', JSON.stringify({ apiKey: 'sk-local-secret', targetBand: '7.0' }))
  storage.setItem(MISTAKE_KEYS.unified, JSON.stringify({ version: 2, records: [], algorithmScores: {} }))
  storage.setItem(EXAM_HISTORY_KEY, JSON.stringify([attempt('att-local-1')]))
  storage.setItem(EXAM_SNAPSHOT_KEY, JSON.stringify({ version: 1, examId: 'c12-test-2', phase: 'running', attemptId: 'att-live-9' }))
  storage.setItem(DICTATION_LAB_KEY, JSON.stringify({ version: 1, settings: { shortcuts: true }, rounds: [1, 2] }))
}

function archiveFile(overrides = {}) {
  return exportIeltsData(mockStorage({
    [EXAM_HISTORY_KEY]: JSON.stringify([attempt('att-arch-1', 7), attempt('att-local-1', 8)]),
    [DICTATION_LAB_KEY]: JSON.stringify({ version: 1, settings: { shortcuts: false }, rounds: [] }),
    ...overrides,
  }))
}

function sign(value) {
  const s = JSON.stringify(value)
  let n = 2166136261
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619)
  return (n >>> 0).toString(16).padStart(8, '0')
}

describe('full exam & dictation lab portable backup (v2 additive fields)', () => {
  test('export covers snapshot, history and dictation lab state without credentials or blobs', () => {
    const storage = mockStorage()
    seed(storage)
    const file = exportIeltsData(storage)
    expect(file.version).toBe(2)
    expect(file.fullExam.snapshot).toMatchObject({ attemptId: 'att-live-9', phase: 'running' })
    expect(file.fullExam.history.map(r => r.attemptId)).toEqual(['att-local-1'])
    expect(file.dictationLab).toMatchObject({ version: 1, settings: { shortcuts: true } })
    const serialized = JSON.stringify(file)
    expect(serialized).not.toContain('sk-local-secret')
    expect(serialized).not.toContain('irl-exam-lock')
    expect(serialized).toMatch(/^[\x20-\x7E\u4e00-\u9fff\s"{}[\]:,._-]*$/) // no binary/audio blobs
  })

  test('restore merges archived history missing-only with local wins by attemptId', () => {
    const storage = mockStorage()
    seed(storage)
    const file = archiveFile()
    importIeltsData(file, storage)
    const merged = JSON.parse(storage.getItem(EXAM_HISTORY_KEY))
    expect(merged.map(r => r.attemptId)).toEqual(['att-local-1', 'att-arch-1'])
    expect(merged.find(r => r.attemptId === 'att-local-1').results.listening.band).toBe(6.5) // local wins
    // duplicate import stays idempotent
    importIeltsData(file, storage)
    expect(JSON.parse(storage.getItem(EXAM_HISTORY_KEY))).toHaveLength(2)
  })

  test('restore never overwrites live snapshot or existing dictation lab state', () => {
    const storage = mockStorage()
    seed(storage)
    importIeltsData(archiveFile(), storage)
    expect(JSON.parse(storage.getItem(EXAM_SNAPSHOT_KEY)).attemptId).toBe('att-live-9')
    expect(JSON.parse(storage.getItem(DICTATION_LAB_KEY)).settings.shortcuts).toBe(true)
  })

  test('missing snapshot and dictation lab state are restored from the archive', () => {
    const storage = mockStorage()
    storage.setItem(MISTAKE_KEYS.unified, JSON.stringify({ version: 2, records: [], algorithmScores: {} }))
    storage.setItem(EXAM_HISTORY_KEY, JSON.stringify([attempt('att-local-1')]))
    const file = archiveFile({
      [EXAM_SNAPSHOT_KEY]: JSON.stringify({ version: 1, examId: 'c12-test-2', phase: 'running', attemptId: 'att-arch-live' }),
      [DICTATION_LAB_KEY]: JSON.stringify({ version: 1, settings: { shortcuts: false }, rounds: [] }),
    })
    importIeltsData(file, storage)
    expect(JSON.parse(storage.getItem(EXAM_SNAPSHOT_KEY)).attemptId).toBe('att-arch-live')
    expect(JSON.parse(storage.getItem(DICTATION_LAB_KEY)).settings.shortcuts).toBe(false)
  })

  test('rejects malformed fullExam payloads without writing anything', () => {
    const storage = mockStorage()
    seed(storage)
    const file = archiveFile()
    file.fullExam.history.push({ attemptId: '', results: {} })
    // re-sign so the record validator (not the checksum) is what rejects this
    const signed = { ...file }
delete signed.checksum
    file.checksum = sign(signed)
    const before = storage.dump()
    expect(() => importIeltsData(file, storage)).toThrow()
    expect(storage.dump()).toEqual(before)
  })

  test('fullExam restore cannot inject arbitrary storage keys', () => {
    const storage = mockStorage()
    storage.setItem(MISTAKE_KEYS.unified, JSON.stringify({ version: 2, records: [], algorithmScores: {} }))
    const file = archiveFile()
    file.fullExam = { ...file.fullExam, 'irl-evil-key': { injected: true }, snapshot: null, history: [] }
    const signed = { ...file }
delete signed.checksum
    file.checksum = sign(signed)
    importIeltsData(file, storage)
    expect(storage.getItem('irl-evil-key')).toBeNull()
  })

  test('legacy v2 backup without the new fields still imports', () => {
    const storage = mockStorage()
    seed(storage)
    const file = archiveFile()
    delete file.fullExam
    delete file.dictationLab
    const signed = { ...file }
delete signed.checksum
    file.checksum = sign(signed) // legacy files were signed without these fields
    const before = storage.dump()
    expect(() => importIeltsData(file, storage)).not.toThrow()
    // untouched: no new-field records were in the file, local state survives
    expect(JSON.parse(storage.getItem(EXAM_HISTORY_KEY))).toHaveLength(1)
    expect(JSON.parse(storage.getItem(DICTATION_LAB_KEY)).settings.shortcuts).toBe(true)
    expect(before[EXAM_SNAPSHOT_KEY]).toBe(storage.getItem(EXAM_SNAPSHOT_KEY))
  })

  test('clearIeltsData scope is unchanged: full exam and dictation lab keys survive', () => {
    const storage = mockStorage()
    seed(storage)
    clearIeltsData(storage)
    expect(storage.getItem(EXAM_HISTORY_KEY)).not.toBeNull()
    expect(storage.getItem(EXAM_SNAPSHOT_KEY)).not.toBeNull()
    expect(storage.getItem(DICTATION_LAB_KEY)).not.toBeNull()
    expect(storage.getItem('irl-ielts-settings')).toBeNull()
  })

  test('quota failure during fullExam restore rolls back atomically', () => {
    const storage = mockStorage()
    seed(storage)
    const file = archiveFile()
    const failing = {
      ...storage,
      setItem(k, v) {
        if (k === EXAM_HISTORY_KEY) throw new Error('QuotaExceededError')
        return storage.setItem(k, v)
      },
    }
    const before = failing.dump()
    expect(() => importIeltsData(file, failing)).toThrow()
    expect(failing.dump()).toEqual(before)
  })
})
