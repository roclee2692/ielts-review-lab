import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import {
  buildAudioManifest,
  computeContentDigest,
  computeExamId,
  decodeAudioDuration,
  IDB_DB_NAME,
  IDB_STORE_EXAMS,
  listImportedPapers,
  loadImportedPaper,
  matchAudioFileToPart,
  revokeExamAudioUrls,
  sanitizeSvg,
  saveImportedPaper,
  validateStructuredJson,
} from './fullPaperImport.js'

// Synthetic full paper built strictly in the c14t1Sample shape (original
// synthetic content, never real Cambridge material).
function makeQuestion(number, type = 'gap', overrides = {}) {
  const base = { id: `syn-q${number}`, number, type, prompt: `Synthetic prompt ${number}`, key: 'answer' }
  if (type === 'mcq') { base.key = 'A'; base.options = ['A. one', 'B. two'] }
  if (type === 'mcq-multi') { base.key = 'A,B'; base.options = ['A. one', 'B. two', 'C. three'] }
  if (type === 'matching') { base.key = 'A'; base.options = ['A', 'B'] }
  if (type === 'tfng') { base.key = number % 2 === 0 ? 'TRUE' : 'FALSE' }
  return { ...base, ...overrides }
}

function makeSyntheticPaper(overrides = {}) {
  return {
    book: 12,
    test: 3,
    listening: {
      parts: [1, 2, 3, 4].map((part) => ({
        part,
        title: `Synthetic Listening Part ${part}`,
        transcript: `Synthetic transcript ${part}`,
        questions: Array.from({ length: 10 }, (_, i) => makeQuestion((part - 1) * 10 + i + 1)),
      })),
    },
    reading: {
      passages: [13, 13, 14].map((count, idx) => {
        const start = [1, 14, 27][idx]
        return {
          part: idx + 1,
          title: `Synthetic Passage ${idx + 1}`,
          passage: `Synthetic reading passage ${idx + 1} text.`,
          questions: Array.from({ length: count }, (_, i) => makeQuestion(start + i, i % 3 === 0 ? 'tfng' : 'gap', { id: `syn-r-q${start + i}` })),
        }
      }),
    },
    writing: {
      task1: { id: 'syn-w1', title: 'Synthetic Task 1', prompt: 'Synthetic task 1 prompt.' },
      task2: { id: 'syn-w2', title: 'Synthetic Task 2', prompt: 'Synthetic task 2 prompt.' },
    },
    ...overrides,
  }
}

// Minimal in-memory IndexedDB stand-in covering the exact API fullPaperImport.js uses.
function installFakeIndexedDB(options = {}) {
  const data = new Map()
  data.calls = { get: 0, put: 0, getAll: 0, openCursor: 0 }
  const clone = (v) => {
    const cloned = typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v))
    // Node's structuredClone returns Node-realm ArrayBuffers, which fail
    // `instanceof ArrayBuffer` against jsdom's. Real IDB structured clone
    // in a single-realm browser returns same-realm buffers, so normalize
    // ArrayBuffer leaves back into this realm's ArrayBuffer (contents kept).
    const fix = (node) => {
      if (Object.prototype.toString.call(node) === '[object ArrayBuffer]') {
        const copy = new ArrayBuffer(node.byteLength)
        new Uint8Array(copy).set(new Uint8Array(node))
        return copy
      }
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i += 1) node[i] = fix(node[i])
        return node
      }
      if (Object.prototype.toString.call(node) === '[object Object]') {
        for (const key of Object.keys(node)) node[key] = fix(node[key])
      }
      return node
    }
    return fix(cloned)
  }
  const makeReq = (compute) => {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null }
    queueMicrotask(() => {
      try {
        req.result = compute()
        req.onsuccess?.({ target: req })
      } catch (err) {
        req.error = err
        req.onerror?.(err)
      }
    })
    return req
  }
  const makeNamedError = (name, message) => {
    const err = new Error(message)
    err.name = name
    return err
  }
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    close() {},
    transaction() {
      const store = {
        get: (key) => { data.calls.get += 1; return makeReq(() => (data.has(key) ? clone(data.get(key)) : undefined)) },
        put: (value) => {
          data.calls.put += 1
          if (options.cloneErrorOnBlob && (value.audioParts || []).some((a) => a.blob)) {
            // Real engines throw synchronously from put() for uncloneable values.
            throw makeNamedError('DataCloneError', 'Blob could not be cloned')
          }
          return makeReq(() => {
            if (options.quotaOnPut) throw makeNamedError('QuotaExceededError', 'quota exceeded')
            data.set(value.id, clone(value))
            return value
          })
        },
        getAll: () => { data.calls.getAll += 1; return makeReq(() => [...data.values()].map(clone)) },
      }
      if (options.cursor !== false) {
        store.openCursor = () => {
          data.calls.openCursor += 1
          const values = [...data.values()]
          let index = 0
          const req = { result: undefined, error: null, onsuccess: null, onerror: null }
          const step = () => {
            if (index < values.length) {
              const value = clone(values[index])
              const key = value.id
              index += 1
              req.result = { key, value, continue: () => queueMicrotask(step) }
            } else {
              req.result = null
            }
            req.onsuccess?.({ target: req })
          }
          queueMicrotask(step)
          return req
        }
      }
      const tx = { objectStore: () => store, onerror: null, onabort: null, oncomplete: null }
      // Real IndexedDB fires `complete` only after all pending requests settle;
      // a later macrotask guarantees request microtasks have run first.
      setTimeout(() => tx.oncomplete?.(), 0)
      return tx
    },
  }
  globalThis.indexedDB = {
    open: () => makeReq(() => fakeDb),
  }
  return data
}

let blobUrlCounter
beforeEach(() => {
  blobUrlCounter = 0
  globalThis.URL.createObjectURL = vi.fn(() => `blob:mock-${(blobUrlCounter += 1)}`)
  globalThis.URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('computeExamId — content-immutability', () => {
  it('is stable for identical content and changes when any question content changes', () => {
    const paper = makeSyntheticPaper()
    const id1 = computeExamId(paper)
    const id2 = computeExamId(makeSyntheticPaper())
    expect(id1).toBe(id2)
    expect(id1).toMatch(/^fp-c12-t3-[0-9a-f]{16}$/)

    const mutated = makeSyntheticPaper()
    mutated.listening.parts[0].questions[0].key = 'different answer'
    expect(computeExamId(mutated)).not.toBe(id1)
  })

  it('rejects out-of-range book/test and non-full-paper shapes', () => {
    expect(computeExamId({ ...makeSyntheticPaper(), book: 15 })).toBeNull()
    expect(computeExamId({ ...makeSyntheticPaper(), test: 5 })).toBeNull()
    expect(computeExamId({ listening: {}, reading: {} })).toBeNull()
  })

  it('digest is order-sensitive and deterministic', () => {
    expect(computeContentDigest({ a: 1, b: 2 })).toBe(computeContentDigest({ a: 1, b: 2 }))
    expect(computeContentDigest({ a: 1, b: 2 })).not.toBe(computeContentDigest({ b: 2, a: 1 }))
  })
})

describe('validateStructuredJson — canonical structure gates', () => {
  it('accepts the c14t1 sample shape (with book/test) as a valid template-shaped paper', () => {
    const { ok, errors, exam } = validateStructuredJson({ ...C14_T1_SAMPLE_EXAM, book: 14, test: 1 })
    expect(errors).toEqual([])
    expect(ok).toBe(true)
    expect(exam.isSyntheticSample).toBe(false)
    // Title provenance: the untouched built-in template must say so openly.
    expect(exam.title).toBe('Cambridge IELTS 14 Academic · Test 1 (local authorized import) · 原创模板 · 非真题')
    expect(exam.listening.parts.map((p) => p.part)).toEqual([1, 2, 3, 4])
    expect(exam.reading.passages.map((p) => p.part)).toEqual([1, 2, 3])
    expect(exam.writing.task1.taskNumber).toBe(1)
    expect(exam.writing.task2.taskNumber).toBe(2)
    expect(exam.audioManifest).toEqual({
      reviewSeconds: 120,
      parts: [1, 2, 3, 4].map((part) => ({ part, file: '', durationSec: 0, cues: [] })),
    })
  })

  it('accepts a minimal synthetic full paper', () => {
    const { ok, errors, exam } = validateStructuredJson(makeSyntheticPaper())
    expect(errors).toEqual([])
    expect(ok).toBe(true)
    // Every non-template import is labelled unverified, never official.
    expect(exam.title).toBe('Cambridge IELTS 12 Academic · Test 3 (local authorized import) · 本地导入 · 未核验')
    expect(exam.listening.parts[3].questions[9].number).toBe(40)
    expect(exam.reading.passages[2].questions[13].number).toBe(40)
  })

  it('labels the built-in template by flag or by sample id, without touching the playback flag or exam id', () => {
    const plain = makeSyntheticPaper()
    const plainId = computeExamId(plain)
    for (const variant of [
      { ...plain, isSyntheticSample: true },
      { ...plain, id: 'sample-c14-t1-template' },
    ]) {
      const { ok, exam } = validateStructuredJson(variant)
      expect(ok).toBe(true)
      expect(exam.title).toContain('原创模板 · 非真题')
      expect(exam.title).toContain('local authorized import')
      expect(exam.isSyntheticSample).toBe(false)
      expect(exam.id).toBe(plainId)
    }
  })

  it('rejects wrong book and test values with actionable messages', () => {
    const { ok, errors } = validateStructuredJson(makeSyntheticPaper({ book: 10, test: 7 }))
    expect(ok).toBe(false)
    expect(errors.some((e) => e.includes('book') && e.includes('11–14'))).toBe(true)
    expect(errors.some((e) => e.includes('"test" 必须为 1–4'))).toBe(true)
  })

  it('strictly disallows custom durationMinutes on imported papers (reading/writing fixed at 60)', () => {
    const custom = makeSyntheticPaper({ durationMinutes: { listening: 30, reading: 1, writing: 1 } })
    const { ok, errors } = validateStructuredJson(custom)
    expect(ok).toBe(false)
    expect(errors.some((e) => e.includes('durationMinutes.reading') && e.includes('必须为 60'))).toBe(true)
    expect(errors.some((e) => e.includes('durationMinutes.writing') && e.includes('必须为 60'))).toBe(true)

    const standard = makeSyntheticPaper({ durationMinutes: { listening: 30, reading: 60, writing: 60 } })
    expect(validateStructuredJson(standard).ok).toBe(true)
    const omitted = validateStructuredJson(makeSyntheticPaper())
    expect(omitted.ok).toBe(true)
    expect(omitted.exam.durationMinutes).toEqual({ listening: 30, reading: 60, writing: 60 })
  })

  it('detects listening numbering gaps across parts', () => {
    const paper = makeSyntheticPaper()
    delete paper.listening.parts[1].questions[0] // 11 missing → jumps to 12
    const { ok, errors } = validateStructuredJson(paper)
    expect(ok).toBe(false)
    expect(errors.some((e) => e.includes('听力 Part 2') && e.includes('应为 11'))).toBe(true)
    expect(errors.some((e) => e.includes('连续编号 1..40'))).toBe(true)
  })

  it('detects reading totals that are not 40 across three passages', () => {
    const paper = makeSyntheticPaper()
    paper.reading.passages[2].questions.pop() // 39 total
    const { ok, errors } = validateStructuredJson(paper)
    expect(ok).toBe(false)
    expect(errors.some((e) => e.includes('必须共 40 道'))).toBe(true)
  })

  it('rejects unsupported question types, missing prompts, bad keys, missing options and missing/duplicate ids', () => {
    const paper = makeSyntheticPaper()
    paper.listening.parts[0].questions[0].type = 'cloze'
    paper.listening.parts[0].questions[1].prompt = ''
    paper.listening.parts[0].questions[2].key = ''
    paper.listening.parts[0].questions[3] = { ...paper.listening.parts[0].questions[3], type: 'mcq', key: 'A' }
    delete paper.listening.parts[0].questions[3].options // mcq without options
    delete paper.listening.parts[0].questions[4].id // empty question id
    paper.listening.parts[1].questions[0].id = 'syn-q1'
    const { ok, errors } = validateStructuredJson(paper)
    expect(ok).toBe(false)
    expect(errors.some((e) => e.includes('不支持的题型「cloze」'))).toBe(true)
    expect(errors.some((e) => e.includes('第 2 题') && e.includes('缺少题干'))).toBe(true)
    expect(errors.some((e) => e.includes('第 3 题') && e.includes('答案 key'))).toBe(true)
    expect(errors.some((e) => e.includes('第 4 题') && e.includes('至少 2 个非空选项'))).toBe(true)
    expect(errors.some((e) => e.includes('第 5 题') && e.includes('缺少题目 id'))).toBe(true)
    expect(errors.some((e) => e.includes('id「syn-q1」重复'))).toBe(true)
  })

  it('rejects null, empty or duplicate writing task ids (W1/W2 must exist and differ)', () => {
    const nullId = makeSyntheticPaper()
    nullId.writing.task1.id = null
    const nullResult = validateStructuredJson(nullId)
    expect(nullResult.ok).toBe(false)
    expect(nullResult.errors.some((e) => e.includes('writing.task1') && e.includes('缺少 id'))).toBe(true)

    const sameId = makeSyntheticPaper()
    sameId.writing.task2.id = 'syn-w1'
    const sameResult = validateStructuredJson(sameId)
    expect(sameResult.ok).toBe(false)
    expect(sameResult.errors.some((e) => e.includes('writing.task2') && e.includes('id「syn-w1」与其他题目重复'))).toBe(true)

    // 与普通题目 id 冲突同样拒绝（全卷唯一，含 W1/W2）。
    const clash = makeSyntheticPaper()
    clash.writing.task1.id = 'syn-q1'
    expect(validateStructuredJson(clash).ok).toBe(false)
  })

  it('requires both writing tasks with prompts', () => {
    const paper = makeSyntheticPaper()
    paper.writing.task2 = { title: 'no prompt' }
    const { ok, errors } = validateStructuredJson(paper)
    expect(ok).toBe(false)
    expect(errors.some((e) => e.includes('writing.task2') && e.includes('缺失或没有题干'))).toBe(true)
  })

  it('rejects SVG visuals that reference external URLs or embed scripts, and accepts safe inline SVG', () => {
    const unsafe = makeSyntheticPaper({
      writing: {
        task1: { prompt: 'p', chartSvg: '<svg><script>alert(1)</script><image href="https://cdn.example.com/x.png"/></svg>' },
        task2: { prompt: 'p' },
      },
    })
    const unsafeResult = validateStructuredJson(unsafe)
    expect(unsafeResult.ok).toBe(false)
    expect(unsafeResult.errors.some((e) => e.includes('chartSvg') && e.includes('外链'))).toBe(true)

    const paper = makeSyntheticPaper()
    paper.listening.parts[1].diagramSvg = '<svg viewBox="0 0 10 10" aria-label="safe"><rect width="10" height="10"/></svg>'
    const result = validateStructuredJson(paper)
    expect(result.ok).toBe(true)
    expect(result.exam.listening.parts[1].diagramSvg).toContain('<svg')
    expect(result.exam.listening.parts[1].diagramSvg).not.toContain('onerror')
  })

  it('sanitizeSvg strips scripts, foreignObject, event handlers and javascript: URLs', () => {
    const cleaned = sanitizeSvg('<svg onload="x()"><script>bad()</script><foreignObject>o</foreignObject><a href="javascript:alert(1)">t</a></svg>')
    expect(cleaned).not.toMatch(/script|foreignObject|onload|javascript:/i)
  })
})

describe('audio handling', () => {
  it('matches files to parts by L1..L4 name fragments and reports leftovers', () => {
    const files = [
      { name: 'c12t3-L3.m4a' },
      { name: 'L1.mp3' },
      { name: 'readme.txt' },
      { name: 'my L4 recording.WAV' },
      { name: 'part l2 mix.m4a' },
    ]
    const { matched, leftovers } = matchAudioFileToPart(files)
    expect([...matched.keys()].sort()).toEqual([1, 2, 3, 4])
    expect(leftovers.map((f) => f.name)).toEqual(['readme.txt'])
  })

  it('decodes real audio buffers through an injected decoder and reports durations', async () => {
    const file = { name: 'L1.mp3', arrayBuffer: async () => new ArrayBuffer(8) }
    const ok = await decodeAudioDuration(file, async () => 245.678)
    expect(ok).toEqual({ ok: true, durationSec: 245.68 })

    const broken = await decodeAudioDuration(file, async () => { throw new Error('not an audio file') })
    expect(broken.ok).toBe(false)
    expect(broken.error).toContain('L1.mp3')
    expect(broken.error).toContain('解码失败')
    expect(broken.error).toContain('mp3/m4a/wav')
  })

  it('rejects decoded results with no usable duration', async () => {
    const result = await decodeAudioDuration({ name: 'L2.wav', arrayBuffer: async () => new ArrayBuffer(4) }, async () => 0)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('可播放时长')
  })

  // The default decoder must report the real AudioBuffer duration (the Chrome
  // regression was: AudioBuffer resolved where a finite number is expected).
  it('defaultDecode reports the decoded AudioBuffer duration and closes the AudioContext', async () => {
    const { defaultDecode } = await import('./fullPaperImport.js')
    const closed = []
    class StubAudioContext {
      constructor() { this.sampleRate = 48000 }
      close() { closed.push(this) }
      // Callback-form decodeAudioData producing an AudioBuffer-like object —
      // the same contract as a real Chrome AudioContext.
      decodeAudioData(arrayBuffer, success) {
        expect(arrayBuffer.byteLength).toBe(8)
        queueMicrotask(() => success({ duration: 245.678, sampleRate: 48000, numberOfChannels: 2, length: 11792544 }))
      }
    }
    const prevCtx = window.AudioContext
    window.AudioContext = StubAudioContext
    try {
      const file = { name: 'L1.m4a', arrayBuffer: async () => new ArrayBuffer(8) }
      const ok = await decodeAudioDuration(file, defaultDecode)
      expect(ok).toEqual({ ok: true, durationSec: 245.68 })
      expect(closed).toHaveLength(1)
    } finally {
      window.AudioContext = prevCtx
    }
  })

  it('defaultDecode lets a zero-duration AudioBuffer surface the honest playable-duration error', async () => {
    const { defaultDecode } = await import('./fullPaperImport.js')
    class StubAudioContext {
      close() {}
      decodeAudioData(_buf, success) { queueMicrotask(() => success({ duration: 0, sampleRate: 48000 })) }
    }
    const prevCtx = window.AudioContext
    window.AudioContext = StubAudioContext
    try {
      const result = await decodeAudioDuration({ name: 'L2.m4a', arrayBuffer: async () => new ArrayBuffer(4) }, defaultDecode)
      expect(result.ok).toBe(false)
      expect(result.error).toContain('L2.m4a')
      expect(result.error).toContain('可播放时长')
    } finally {
      window.AudioContext = prevCtx
    }
  })

  // Synthetic ISO-BMFF builder: ftyp + free + mdat with the given mdat size,
  // optionally cut the buffer down to `sliceTo` bytes to emulate truncation.
  function makeIsoM4a({ mdatSize, sliceTo, extendedSize = false, zeroSize = false } = {}) {
    const header = (size, type) => {
      const bytes = new Uint8Array(8)
      new DataView(bytes.buffer).setUint32(0, size)
      for (let i = 0; i < 4; i += 1) bytes[4 + i] = type.charCodeAt(i)
      return bytes
    }
    const chunks = [header(12, 'ftyp'), new Uint8Array(4), header(8, 'free')]
    if (extendedSize) {
      const ext = new Uint8Array(16)
      const view = new DataView(ext.buffer)
      view.setUint32(0, 1)
      for (let i = 0; i < 4; i += 1) ext[4 + i] = 'mdat'.charCodeAt(i)
      // 64-bit largesize in the following 8 bytes (value fits in low 32 bits).
      view.setUint32(12, mdatSize)
      chunks.push(ext)
    } else {
      chunks.push(header(zeroSize ? 0 : mdatSize, 'mdat'))
    }
    const declaredBytes = chunks.reduce((sum, c) => sum + c.length, 0) + (zeroSize ? 64 : Math.max(mdatSize, 0))
    let bytes = new Uint8Array(Math.max(declaredBytes, 64))
    let written = 0
    for (const chunk of chunks) { bytes.set(chunk, written); written += chunk.length }
    if (sliceTo != null) bytes = bytes.slice(0, sliceTo)
    return bytes.buffer
  }

  const okDecoder = async () => 120.5

  it('rejects a truncated m4a whose top-level mdat extends beyond the file (64 KiB and 4 KiB cuts)', async () => {
    for (const cut of [65536, 4096]) {
      const buffer = makeIsoM4a({ mdatSize: 900_000, sliceTo: cut })
      const result = await decodeAudioDuration({ name: `L1-${cut}.m4a`, arrayBuffer: async () => buffer }, okDecoder)
      expect(result.ok, `cut=${cut} must be rejected`).toBe(false)
      expect(result.error).toContain(`L1-${cut}.m4a`)
      expect(result.error).toContain('不完整')
      expect(result.error).toContain('截断')
    }
  })

  it('rejects a truncated m4a using a 64-bit extended mdat size beyond the file', async () => {
    const buffer = makeIsoM4a({ mdatSize: 900_000, sliceTo: 65536, extendedSize: true })
    const result = await decodeAudioDuration({ name: 'L1-ext.m4a', arrayBuffer: async () => buffer }, okDecoder)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('不完整')
  })

  it('accepts a valid (non-truncated) m4a, a size-0 mdat and an exact extended size; short valid clips stay valid', async () => {
    // Full file: boxes exactly cover the buffer.
    const full = makeIsoM4a({ mdatSize: 64 })
    await expect(decodeAudioDuration({ name: 'L1.m4a', arrayBuffer: async () => full }, okDecoder))
      .resolves.toEqual({ ok: true, durationSec: 120.5 })
    // size-0 box extends to EOF by definition — not truncation.
    const zero = makeIsoM4a({ mdatSize: 64, zeroSize: true })
    await expect(decodeAudioDuration({ name: 'L2.m4a', arrayBuffer: async () => zero }, okDecoder))
      .resolves.toEqual({ ok: true, durationSec: 120.5 })
    // Extended size exactly matching the buffer is valid.
    const exactExt = makeIsoM4a({ mdatSize: 64, extendedSize: true })
    await expect(decodeAudioDuration({ name: 'L3.m4a', arrayBuffer: async () => exactExt }, okDecoder))
      .resolves.toEqual({ ok: true, durationSec: 120.5 })
  })

  it('leaves non-ISO payloads (WAV/MP3) and tiny buffers to the decoder, keeping existing mocks untouched', async () => {
    // RIFF/WAVE bytes must not be parsed as ISO boxes.
    const wav = new Uint8Array(44)
    wav.set([0x52, 0x49, 0x46, 0x46]) // "RIFF"
    await expect(decodeAudioDuration({ name: 'L1.wav', arrayBuffer: async () => wav.buffer }, okDecoder))
      .resolves.toEqual({ ok: true, durationSec: 120.5 })
    // Zero-filled 8-byte mock buffers (existing decode tests) are not ISO-BMFF.
    await expect(decodeAudioDuration({ name: 'L1.mp3', arrayBuffer: async () => new ArrayBuffer(8) }, okDecoder))
      .resolves.toEqual({ ok: true, durationSec: 120.5 })
    // A buffer smaller than a box header falls through to the decoder.
    await expect(decodeAudioDuration({ name: 'L2.mp3', arrayBuffer: async () => new ArrayBuffer(4) }, okDecoder))
      .resolves.toEqual({ ok: true, durationSec: 120.5 })
  })

  it('buildAudioManifest fills durationSec per part and keeps cues empty with reviewSeconds 120', () => {
    const paper = makeSyntheticPaper()
    const exam = validateStructuredJson(paper).exam
    const manifest = buildAudioManifest(exam, { 1: 100.5, 2: 200, 3: 300.25, 4: 400 }, { 1: 'L1.mp3' })
    expect(manifest.reviewSeconds).toBe(120)
    expect(manifest.parts[0]).toEqual({ part: 1, file: 'L1.mp3', durationSec: 100.5, cues: [] })
    expect(manifest.parts[3]).toEqual({ part: 4, file: '', durationSec: 400, cues: [] })
  })
})

describe('IndexedDB persistence — audio never in localStorage, transactional dedupe', () => {
  it('round-trips an imported paper: blobs in IndexedDB, blob URLs only after load', async () => {
    const data = installFakeIndexedDB()
    const paper = makeSyntheticPaper()
    const { ok, exam } = validateStructuredJson(paper)
    expect(ok).toBe(true)
    expect(exam.listening.parts[0].audioUrl).toBe('')

    const audio = { name: 'L1.mp3', type: 'audio/mpeg', size: 1024 }
    const blob = new Blob(['fake-bytes'])
    Object.defineProperty(blob, 'name', { value: audio.name })
    Object.defineProperty(blob, 'type', { value: audio.type })
    Object.defineProperty(blob, 'size', { value: audio.size })

    const setItemSpy = vi.spyOn(globalThis.localStorage, 'setItem')
    await saveImportedPaper({ exam, audioFiles: { 1: blob, 2: blob, 3: blob, 4: blob }, durations: { 1: 10, 2: 11, 3: 12, 4: 13 } })
    // Audio bytes live in IndexedDB only; nothing was written to localStorage.
    expect(setItemSpy).not.toHaveBeenCalled()
    expect(data.size).toBe(1)
    const stored = [...data.values()][0]
    expect(stored.id).toBe(exam.id)
    expect(stored.audioParts).toHaveLength(4)
    // The fake store uses structuredClone, which in jsdom does not preserve the
    // Blob prototype; a real IndexedDB stores Blobs natively. Assert bytes survive.
    expect(stored.audioParts[0].blob).toBeTruthy()

    const loaded = await loadImportedPaper(exam.id)
    expect(loaded.exam.id).toBe(exam.id)
    for (const part of loaded.exam.listening.parts) {
      expect(part.audioUrl).toMatch(/^blob:mock-/)
    }
    expect(loaded.exam.audioManifest.parts[0]).toEqual({ part: 1, file: 'L1.mp3', durationSec: 10, cues: [] })
    expect(loaded.audioParts).toHaveLength(4)

    revokeExamAudioUrls(loaded.exam)
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(4)
    expect(loaded.exam.listening.parts[0].audioUrl).toBe('')

    expect(globalThis.indexedDB.open(IDB_DB_NAME, 1)).toBeTruthy()
    expect(IDB_STORE_EXAMS).toBe('exams')
  })

  it('dedupes identical content ids instead of overwriting the stored record', async () => {
    const data = installFakeIndexedDB()
    const { exam } = validateStructuredJson(makeSyntheticPaper())
    const blobA = new Blob(['a'])
    const blobB = new Blob(['b'])
    await saveImportedPaper({ exam, audioFiles: { 1: blobA, 2: blobA, 3: blobA, 4: blobA }, durations: { 1: 1, 2: 1, 3: 1, 4: 1 } })
    await saveImportedPaper({ exam, audioFiles: { 1: blobB, 2: blobB, 3: blobB, 4: blobB }, durations: { 1: 99, 2: 99, 3: 99, 4: 99 } })
    expect(data.size).toBe(1)
    const loaded = await loadImportedPaper(exam.id)
    expect(loaded.exam.audioManifest.parts[0].durationSec).toBe(1)
  })

  it('loadImportedPaper returns null for an unknown exact id (no silent fallback)', async () => {
    installFakeIndexedDB()
    await expect(loadImportedPaper('fp-c11-t1-doesnotexist')).resolves.toBeNull()
  })
})

describe('portable persistence — file: bytes, legacy blobs, failures, cursor list', () => {
  const makeExam = () => {
    const { ok, exam } = validateStructuredJson(makeSyntheticPaper())
    expect(ok).toBe(true)
    return exam
  }
  const makeFiles = (prefix = 'audio-bytes') => Object.fromEntries([1, 2, 3, 4].map((part) => [
    part,
    new File([`${prefix}-${part}`], `syn-L${part}.m4a`, { type: 'audio/mp4' }),
  ]))

  it('file: protocol stores ArrayBuffers (metadata preserved, read before the transaction) and loads via new Blob([...])', async () => {
    const data = installFakeIndexedDB()
    const exam = makeExam()
    const events = []
    const origOpen = globalThis.indexedDB.open
    globalThis.indexedDB.open = (...args) => { events.push('open'); return origOpen(...args) }
    const origArrayBuffer = Blob.prototype.arrayBuffer
    vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function () {
      events.push('read')
      return origArrayBuffer.call(this)
    })
    vi.stubGlobal('location', { protocol: 'file:' })
    try {
      await saveImportedPaper({ exam, audioFiles: makeFiles(), durations: { 1: 11, 2: 22, 3: 33, 4: 44 } })
    } finally {
      vi.unstubAllGlobals()
      globalThis.indexedDB.open = origOpen
    }
    const firstOpen = events.indexOf('open')
    expect(events.filter((e) => e === 'read')).toHaveLength(4)
    expect(firstOpen).toBeGreaterThan(events.lastIndexOf('read'))

    const stored = [...data.values()][0]
    expect(stored.audioParts).toHaveLength(4)
    for (const [i, part] of stored.audioParts.entries()) {
      expect(part.bytes).toBeInstanceOf(ArrayBuffer)
      expect(new TextDecoder().decode(part.bytes)).toBe(`audio-bytes-${i + 1}`)
      expect(part.blob).toBeFalsy()
      expect(part.name).toBe(`syn-L${i + 1}.m4a`)
      expect(part.mime).toBe('audio/mp4')
      expect(part.size).toBe(`audio-bytes-${i + 1}`.length)
      expect(part.durationSec).toBe([11, 22, 33, 44][i])
    }

    URL.createObjectURL.mockClear()
    const loaded = await loadImportedPaper(exam.id)
    expect(loaded.exam.listening.parts.map((x) => x.audioUrl)).toEqual([
      expect.stringMatching(/^blob:mock-/), expect.stringMatching(/^blob:mock-/),
      expect.stringMatching(/^blob:mock-/), expect.stringMatching(/^blob:mock-/),
    ])
    expect(loaded.exam.audioManifest.parts.map((x) => x.durationSec)).toEqual([11, 22, 33, 44])
    expect(loaded.exam.audioManifest.parts.map((x) => x.file)).toEqual([1, 2, 3, 4].map((n) => `syn-L${n}.m4a`))
    const firstBlobArg = URL.createObjectURL.mock.calls[0][0]
    expect(firstBlobArg).toBeInstanceOf(Blob)
    expect(firstBlobArg.type).toBe('audio/mp4')
    await expect(firstBlobArg.text()).resolves.toBe('audio-bytes-1')
  })

  it('loads a legacy Blob record unchanged (old records keep working)', async () => {
    const data = installFakeIndexedDB()
    const exam = makeExam()
    const blob = new Blob(['legacy'], { type: 'audio/mpeg' })
    data.set(exam.id, {
      id: exam.id, book: exam.book, test: exam.test, title: exam.title, importedAt: '2026-01-01T00:00:00.000Z', exam,
      audioParts: [1, 2, 3, 4].map((part) => ({ part, name: `L${part}.mp3`, mime: 'audio/mpeg', size: 6, durationSec: 10 + part, blob })),
    })
    URL.createObjectURL.mockClear()
    const loaded = await loadImportedPaper(exam.id)
    expect(loaded.exam.audioManifest.parts.map((x) => x.durationSec)).toEqual([11, 12, 13, 14])
    for (const part of loaded.exam.listening.parts) expect(part.audioUrl).toMatch(/^blob:mock-/)
    expect(URL.createObjectURL.mock.calls).toHaveLength(4)
  })

  it('missing/invalid audio data or duration fails visibly on load and revokes partial URLs (no sample substitution)', async () => {
    // Missing Part 4 data.
    let data = installFakeIndexedDB()
    let exam = makeExam()
    const bytes = new TextEncoder().encode('x').buffer
    data.set(exam.id, {
      id: exam.id, book: exam.book, test: exam.test, title: exam.title, importedAt: 't', exam,
      audioParts: [1, 2, 3].map((part) => ({ part, name: `L${part}.m4a`, mime: 'audio/mp4', size: 1, durationSec: 5, bytes })),
    })
    URL.revokeObjectURL.mockClear()
    await expect(loadImportedPaper(exam.id)).rejects.toThrow(/缺少听力 Part 4 的音频数据/)
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3)

    // Invalid duration on Part 2.
    data = installFakeIndexedDB()
    exam = makeExam()
    data.set(exam.id, {
      id: exam.id, book: exam.book, test: exam.test, title: exam.title, importedAt: 't', exam,
      audioParts: [1, 2, 3, 4].map((part) => ({ part, name: `L${part}.m4a`, mime: 'audio/mp4', size: 1, durationSec: part === 2 ? 0 : 5, bytes })),
    })
    await expect(loadImportedPaper(exam.id)).rejects.toThrow(/Part 2.*durationSec/)

    // Neither bytes nor blob.
    data = installFakeIndexedDB()
    exam = makeExam()
    data.set(exam.id, {
      id: exam.id, book: exam.book, test: exam.test, title: exam.title, importedAt: 't', exam,
      audioParts: [1, 2, 3, 4].map((part) => ({ part, name: `L${part}.m4a`, mime: 'audio/mp4', size: 1, durationSec: 5 })),
    })
    await expect(loadImportedPaper(exam.id)).rejects.toThrow(/缺少音频数据/)
  })

  it('web quota failure propagates unmasked with no bytes fallback retry', async () => {
    const data = installFakeIndexedDB({ quotaOnPut: true })
    const exam = makeExam()
    const readSpy = vi.spyOn(Blob.prototype, 'arrayBuffer')
    await expect(saveImportedPaper({ exam, audioFiles: makeFiles('quota'), durations: { 1: 1, 2: 1, 3: 1, 4: 1 } }))
      .rejects.toMatchObject({ name: 'QuotaExceededError' })
    expect(data.size).toBe(0)
    expect(readSpy).not.toHaveBeenCalled()
    expect(data.calls.put).toBe(1)
  })

  it('web DataCloneError on Blob put falls back once to ArrayBuffer storage', async () => {
    const data = installFakeIndexedDB({ cloneErrorOnBlob: true })
    const exam = makeExam()
    await saveImportedPaper({ exam, audioFiles: makeFiles('clone'), durations: { 1: 7, 2: 7, 3: 7, 4: 7 } })
    expect(data.size).toBe(1)
    const stored = [...data.values()][0]
    expect(stored.audioParts[0].bytes).toBeInstanceOf(ArrayBuffer)
    expect(new TextDecoder().decode(stored.audioParts[0].bytes)).toBe('clone-1')
    const loaded = await loadImportedPaper(exam.id)
    expect(loaded.exam.listening.parts[0].audioUrl).toMatch(/^blob:mock-/)
    expect(loaded.exam.audioManifest.parts[0].durationSec).toBe(7)
  })

  it('IDB put failure on file: protocol propagates (no partial record)', async () => {
    const data = installFakeIndexedDB({ quotaOnPut: true })
    const exam = makeExam()
    vi.stubGlobal('location', { protocol: 'file:' })
    try {
      await expect(saveImportedPaper({ exam, audioFiles: makeFiles('qfile'), durations: { 1: 1, 2: 1, 3: 1, 4: 1 } }))
        .rejects.toMatchObject({ name: 'QuotaExceededError' })
    } finally {
      vi.unstubAllGlobals()
    }
    expect(data.size).toBe(0)
  })

  it('listImportedPapers uses cursor metadata projection when supported and never retains audio', async () => {
    const data = installFakeIndexedDB()
    const examA = makeExam()
    const examB = validateStructuredJson(makeSyntheticPaper({ book: 11, test: 1 })).exam
    const bytes = new TextEncoder().encode('secret-audio-bytes').buffer
    for (const exam of [examA, examB]) {
      data.set(exam.id, {
        id: exam.id, book: exam.book, test: exam.test, title: exam.title, importedAt: 't', exam,
        audioParts: [1, 2, 3, 4].map((part) => ({ part, name: `L${part}.m4a`, mime: 'audio/mp4', size: bytes.byteLength, durationSec: 9, bytes })),
      })
    }
    const papers = await listImportedPapers()
    expect(papers.map((x) => `${x.book}-${x.test}`)).toEqual(['11-1', '12-3'])
    expect(papers[0].audioParts).toEqual([1, 2, 3, 4])
    expect(JSON.stringify(papers)).not.toContain('secret-audio-bytes')
    for (const paper of papers) {
      expect(paper).not.toHaveProperty('bytes')
      expect(paper).not.toHaveProperty('blob')
      expect(paper).not.toHaveProperty('exam')
    }
    expect(data.calls.openCursor).toBeGreaterThanOrEqual(1)
    expect(data.calls.getAll).toBe(0)
  })

  it('listImportedPapers falls back to getAll on stubs without openCursor (existing stub shape)', async () => {
    const data = installFakeIndexedDB({ cursor: false })
    const exam = makeExam()
    data.set(exam.id, {
      id: exam.id, book: exam.book, test: exam.test, title: exam.title, importedAt: 't', exam,
      audioParts: [{ part: 1, name: 'L1.m4a', mime: 'audio/mp4', size: 1, durationSec: 9, bytes: new ArrayBuffer(1) }],
    })
    const papers = await listImportedPapers()
    expect(papers.map((x) => x.id)).toEqual([exam.id])
    expect(data.calls.getAll).toBe(1)
  })
})

describe('buildTemplateJson — downloadable template contract', () => {
  it('template passes current validation and shows the 4 required audios (L1–L4)', async () => {
    const { buildTemplateJson } = await import('./FullPaperImport.jsx')
    const json = JSON.parse(buildTemplateJson())
    const { ok, errors } = validateStructuredJson(json)
    expect(errors).toEqual([])
    expect(ok).toBe(true)
    // 模板明确标示为原创模板/非真题。
    expect(json.readme).toContain('原创模板/非真题')
    expect(json.isSyntheticSample).toBe(true)
    // 正确展示 4 段音频要求：requiredAudioFiles 与听力 L1–L4 一一对应。
    expect(json.requiredAudioFiles).toEqual(['L1', 'L2', 'L3', 'L4'])
    expect(json.listening.parts.map((p) => p.section)).toEqual(['L1', 'L2', 'L3', 'L4'])
    // 模板时长不得自带自定义短时长（阅读/写作固定 60）。
    expect(json.durationMinutes).toEqual({ listening: 30, reading: 60, writing: 60 })
  })
})

describe('FullPaperImport component', () => {
  it('renders 16 C11–14 labels with honest empty slots, downloads the template, and reports a missing resumeId explicitly', async () => {
    const { cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react')
    const React = (await import('react')).default
    const { default: FullPaperImport } = await import('./FullPaperImport.jsx')
    installFakeIndexedDB()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    render(React.createElement(FullPaperImport, { resumeId: 'fp-c11-t1-missing' }))
    // Resume miss is surfaced, never silently replaced by another paper.
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/没有与 id .* 匹配的已导入试卷/)
    })

    const toggle = screen.getByRole('button', { name: /本地导入整卷/ })
    fireEvent.click(toggle)

    const importedButtons = screen.getAllByText(/· 未导入/)
    expect(importedButtons).toHaveLength(16)
    expect(screen.getByText('C11 T1 · 未导入')).toBeTruthy()
    expect(screen.getByText('C14 T4 · 未导入')).toBeTruthy()
    // No fake "imported" labels before anything is stored.
    expect(screen.queryByText(/C11 T1 · Cambridge/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /下载模板 JSON/ }))
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(URL.createObjectURL).toHaveBeenCalled()

    clickSpy.mockRestore()
    cleanup()
  })

  // Regression (release gate F4): a fresh import used to hand the runner the
  // raw exam without Blob URLs, so first mount had no playable audio.
  it('a fresh import saves, re-opens the record and calls onSelect with real blob URLs and per-part durations', async () => {
    const { cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react')
    const React = (await import('react')).default
    const { default: FullPaperImport, buildTemplateJson } = await import('./FullPaperImport.jsx')
    installFakeIndexedDB()

    // Stub the real default AudioContext path (no injected numeric decoder):
    // decodeAudioData produces an AudioBuffer-like object with a duration.
    const closed = []
    class StubAudioContext {
      close() { closed.push(this) }
      decodeAudioData(_buf, success) { queueMicrotask(() => success({ duration: 61.234, sampleRate: 48000 })) }
    }
    const prevCtx = window.AudioContext
    window.AudioContext = StubAudioContext

    const onSelect = vi.fn()
    const json = JSON.parse(buildTemplateJson())
    json.book = 12
    json.test = 3
    const jsonFile = new File([JSON.stringify(json)], 'paper.json', { type: 'application/json' })
    const audioFiles = [1, 2, 3, 4].map((p) => new File(['fake-audio-bytes'], `c12t3-L${p}.m4a`, { type: 'audio/mp4' }))

    render(React.createElement(FullPaperImport, { onSelect }))
    fireEvent.click(screen.getByRole('button', { name: /本地导入整卷/ }))
    const fileInputs = document.querySelectorAll('input[type="file"]')
    expect(fileInputs).toHaveLength(2)
    fireEvent.change(fileInputs[0], { target: { files: [jsonFile] } })
    fireEvent.change(fileInputs[1], { target: { files: audioFiles } })
    fireEvent.click(screen.getByRole('button', { name: /校验并导入/ }))

    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledTimes(1)
    })
    const exam = onSelect.mock.calls[0][0]
    expect(exam.book).toBe(12)
    expect(exam.test).toBe(3)
    // Truthful labeling: an imported paper is never the synthetic sample, so
    // Listening can never fall back to the unrelated bundled short audio.
    expect(exam.isSyntheticSample).toBe(false)
    expect(exam.tier).toBe('local-import')
    // All four parts carry truthfully attached Blob URLs on FIRST mount.
    for (const part of exam.listening.parts) {
      expect(part.audioUrl).toMatch(/^blob:mock-/)
      expect(part.audioFileName).toBe(`c12t3-L${part.part}.m4a`)
    }
    // The persisted manifest keeps the real per-part durations from decode.
    expect(exam.audioManifest.reviewSeconds).toBe(120)
    for (const p of exam.audioManifest.parts) {
      expect(p.durationSec).toBe(61.23)
      expect(p.file).toBe(`c12t3-L${p.part}.m4a`)
      expect(p.cues).toEqual([])
    }
    expect(closed.length).toBeGreaterThanOrEqual(4)
    // The imported slot now appears in the list.
    await waitFor(() => {
      expect(screen.getByText(/C12 T3 ·/)).toBeTruthy()
    })
    window.AudioContext = prevCtx
    cleanup()
  })
})
