/**
 * Full-paper local import for Cambridge 11–14 unified full tests (job F2).
 *
 * Accepts ONE structured JSON file following the c14t1Sample.js shape
 * (listening.parts / reading.passages / writing.task1+task2) plus four
 * locally-owned audio files named L1..L4 (mp3 / m4a / wav).
 *
 * Guarantees:
 * - exam.id is immutable per content (FNV-1a digest over canonical payload).
 * - Large audio lives ONLY in IndexedDB (Blobs on ordinary web origins;
 *   ArrayBuffers with name/mime/size/duration metadata on file: origins,
 *   where WKWebView rejects Blob/File structured clone); localStorage never holds audio.
 * - Listening numbering must run 1..40 sequentially across parts 1..4,
 *   reading numbering 1..40 across passages 1..3.
 * - SVG visual material is sanitized and must not reference external URLs.
 * - No PDF parsing, no external fetching, no official-quality claims.
 */

const SUPPORTED_BOOKS = [11, 12, 13, 14]
const SUPPORTED_Q_TYPES = ['gap', 'mcq', 'mcq-multi', 'matching', 'tfng', 'ynng']
const AUDIO_EXT_PATTERN = /\.(mp3|m4a|wav)$/i
const AUDIO_MIME_PATTERN = /^(audio\/(mpeg|mp4|m4a|x-m4a|wav|x-wav|wave)|application\/octet-stream)$/i
// Built-in synthetic template id (c14t1Sample.js, spread into the downloadable
// template JSON). Title provenance labels only — exam id and the
// `isSyntheticSample` playback/storage flag below are intentionally unchanged.
const BUILTIN_SYNTHETIC_SAMPLE_ID = 'sample-c14-t1-template'
const SYNTHETIC_TEMPLATE_LABEL = '原创模板 · 非真题'
const LOCAL_IMPORT_UNVERIFIED_LABEL = '本地导入 · 未核验'

export const IDB_DB_NAME = 'irl-fullpaper-import'
export const IDB_DB_VERSION = 1
export const IDB_STORE_EXAMS = 'exams'

export function fnv1a32(str, seed = 0x811c9dc5) {
  let hash = seed >>> 0
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function computeContentDigest(payload) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
  // Two independent seeds give a 16-hex-char fingerprint, good enough to dedupe
  // local imports without pulling node crypto into the browser bundle.
  return `${fnv1a32(text)}${fnv1a32(text, 0x9747b28c)}`
}

export function isFullPaperJson(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && !Array.isArray(value)
    && Array.isArray(value.listening?.parts)
    && Array.isArray(value.reading?.passages)
    && (value.writing?.task1 || value.writing?.task2)
  )
}

export function computeExamId(json) {
  if (!isFullPaperJson(json)) return null
  const book = Number(json.book)
  const test = Number(json.test)
  if (!SUPPORTED_BOOKS.includes(book) || ![1, 2, 3, 4].includes(test)) return null
  const digest = computeContentDigest({
    book,
    test,
    l: (json.listening?.parts || []).map((p) => p?.questions),
    r: (json.reading?.passages || []).map((p) => p?.questions),
    w: [json.writing?.task1, json.writing?.task2],
  })
  return `fp-c${book}-t${test}-${digest}`
}

export function sanitizeSvg(svg) {
  if (typeof svg !== 'string') return ''
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
}

function svgIsSafe(svg) {
  // The SVG xmlns/xlink namespace declarations are identifiers, not fetched resources.
  const body = svg.replace(/\sxmlns(:[a-z]+)?\s*=\s*"[^"]*"/gi, '')
  if (/https?:\/\//i.test(body)) return false
  if (/<script[\s>]/i.test(svg) || /<foreignObject[\s>]/i.test(svg)) return false
  if (/\son[a-z]+\s*=/i.test(svg)) return false
  if (/javascript:/i.test(svg)) return false
  if (/url\(\s*['"]?\s*(?!#)/i.test(svg)) return false
  return true
}

function validateVisualMaterial(svg, label, errors) {
  if (!svg) return ''
  const cleaned = sanitizeSvg(svg)
  if (!svgIsSafe(cleaned)) {
    errors.push(`${label}：SVG 图形包含外链或不安全标记。请移除外部 URL、脚本与事件处理，所有内容改为内联。`)
    return ''
  }
  return cleaned
}

function questionKeyLooksValid(type, key) {
  const k = String(key ?? '').trim()
  if (!k) return false
  if (type === 'mcq') return /^[A-Z]$/i.test(k)
  if (type === 'mcq-multi') return /^[A-Z](\s*,\s*[A-Z])+$/i.test(k)
  if (type === 'tfng') return /^(TRUE|FALSE|NOT GIVEN)$/i.test(k)
  if (type === 'ynng') return /^(YES|NO|NOT GIVEN)$/i.test(k)
  return true
}

function validateQuestions(questions, subject, locationLabel, expectedFrom, expectedTo, usedIds, errors) {
  let prevNumber = expectedFrom - 1
  for (const q of questions) {
    const number = Number(q?.number)
    if (!Number.isInteger(number) || number !== prevNumber + 1) {
      errors.push(`${locationLabel}：题号必须连续编号 ${expectedFrom}..${expectedTo}，应为 ${prevNumber + 1}，实际为 ${Number.isInteger(number) ? number : '缺失'}。请重新编号该 ${subject} 区块。`)
      return false
    }
    prevNumber = number
    const type = String(q?.type || '').toLowerCase().trim()
    if (!SUPPORTED_Q_TYPES.includes(type)) {
      errors.push(`${locationLabel} 第 ${number} 题：不支持的题型「${q?.type}」。支持：${SUPPORTED_Q_TYPES.join('、')}。`)
    }
    if (!String(q?.prompt ?? q?.stem ?? q?.question ?? '').trim()) {
      errors.push(`${locationLabel} 第 ${number} 题：缺少题干（prompt 不能为空）。`)
    }
    if (!questionKeyLooksValid(type, q?.key ?? q?.answer)) {
      errors.push(`${locationLabel} 第 ${number} 题：答案 key「${q?.key ?? q?.answer}」为空或与题型「${type}」不符。`)
    }
    if ((type === 'mcq' || type === 'mcq-multi' || type === 'matching') && (!Array.isArray(q?.options) || q.options.length < 2 || q.options.some((o) => !String(o ?? '').trim()))) {
      errors.push(`${locationLabel} 第 ${number} 题：选择题/配对题需要至少 2 个非空选项（options）。`)
    }
    const id = q?.id != null ? String(q.id).trim() : ''
    if (!id) {
      errors.push(`${locationLabel} 第 ${number} 题：缺少题目 id。每道题必须有非空且全卷唯一的 id。`)
    } else if (usedIds.has(id)) {
      errors.push(`${locationLabel} 第 ${number} 题：题目 id「${id}」重复，全卷必须唯一。`)
    } else {
      usedIds.add(id)
    }
  }
  return prevNumber === expectedTo
}

/**
 * Validate a structured full-paper JSON. Returns { ok, exam, errors }.
 * `exam` is the canonical launchable exam (without audio URLs) when ok.
 */
export function validateStructuredJson(json) {
  const errors = []
  if (!isFullPaperJson(json)) {
    return { ok: false, errors: ['不是结构化整卷 JSON：需要包含 listening.parts、reading.passages 与 writing.task1/task2 的对象（见可下载模板）。'], exam: null }
  }
  const book = Number(json.book)
  const test = Number(json.test)
  if (!SUPPORTED_BOOKS.includes(book)) {
    errors.push(`"book" 必须为 11–14（本机已获授权导入范围）；当前为 ${JSON.stringify(json.book)}。`)
  }
  if (![1, 2, 3, 4].includes(test)) {
    errors.push(`"test" 必须为 1–4；当前为 ${JSON.stringify(json.test)}。`)
  }
  // 阅读与写作时长固定为 60 分钟，禁止导入文件自定义（例如 1 分钟）缩短整卷。
  if (json.durationMinutes != null) {
    const durations = json.durationMinutes
    if (typeof durations !== 'object' || Array.isArray(durations)) {
      errors.push('"durationMinutes" 必须为对象（如 { listening: 30, reading: 60, writing: 60 }）。')
    } else {
      if (Number(durations.reading) !== 60) {
        errors.push(`"durationMinutes.reading" 必须为 60（整卷模考阅读固定 60 分钟，禁止自定义 ${JSON.stringify(durations.reading)}）。`)
      }
      if (Number(durations.writing) !== 60) {
        errors.push(`"durationMinutes.writing" 必须为 60（整卷模考写作固定 60 分钟，禁止自定义 ${JSON.stringify(durations.writing)}）。`)
      }
      if (durations.listening != null && (!Number.isFinite(Number(durations.listening)) || Number(durations.listening) <= 0)) {
        errors.push('"durationMinutes.listening" 必须为正数分钟。')
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors, exam: null }

  const usedIds = new Set()
  const rawParts = json.listening.parts
  if (rawParts.length !== 4) {
    errors.push(`listening.parts 必须恰好包含 4 个部分（Part 1–4）；当前为 ${rawParts.length} 个。`)
  }
  const listeningParts = []
  let nextListenNumber = 1
  for (let i = 0; i < Math.min(rawParts.length, 4); i += 1) {
    const p = rawParts[i] || {}
    const partLabel = `听力 Part ${i + 1}`
    if (Number(p.part) !== i + 1) {
      errors.push(`${partLabel}：字段 "part" 必须为 ${i + 1}。`)
    }
    const questions = Array.isArray(p.questions) ? p.questions : []
    if (questions.length !== 10) {
      errors.push(`${partLabel}：必须恰好包含 10 道题；当前为 ${questions.length} 道。`)
    }
    const sequential = validateQuestions(questions, 'listening', partLabel, nextListenNumber, nextListenNumber + 9, usedIds, errors)
    if (sequential) nextListenNumber += 10
    listeningParts.push({
      part: i + 1,
      section: `L${i + 1}`,
      title: String(p.title || `Part ${i + 1}`),
      audioUrl: '',
      audioGrade: p.audioGrade || null,
      transcript: typeof p.transcript === 'string' ? p.transcript : '',
      diagramSvg: validateVisualMaterial(p.diagramSvg || p.mapSvg || '', `${partLabel} diagramSvg`, errors),
      questions: questions.map((q) => ({ ...q })),
    })
  }
  if (listeningParts.length === 4 && nextListenNumber !== 41) {
    errors.push('听力题必须在 Part 1–4 之间连续编号 1..40（每部分 10 题）。请修正编号后重新导入。')
  }

  const rawPassages = json.reading.passages
  if (rawPassages.length !== 3) {
    errors.push(`reading.passages 必须恰好包含 3 篇文章；当前为 ${rawPassages.length} 篇。`)
  }
  const readingPassages = []
  let nextReadNumber = 1
  for (let i = 0; i < Math.min(rawPassages.length, 3); i += 1) {
    const p = rawPassages[i] || {}
    const label = `阅读 Passage ${i + 1}`
    if (Number(p.part) !== i + 1) {
      errors.push(`${label}：字段 "part" 必须为 ${i + 1}。`)
    }
    const passageText = typeof p.passage === 'string' ? p.passage : ''
    if (!passageText.trim()) {
      errors.push(`${label}：缺少文章正文（"passage" 必须为非空字符串）。`)
    }
    const questions = Array.isArray(p.questions) ? p.questions : []
    const expectedEnd = i === 2 ? 40 : nextReadNumber + 12
    const sequential = validateQuestions(questions, 'reading', label, nextReadNumber, expectedEnd, usedIds, errors)
    if (sequential && questions.length > 0) nextReadNumber += questions.length
    readingPassages.push({
      part: i + 1,
      section: `R${i + 1}`,
      title: String(p.title || `Passage ${i + 1}`),
      passage: passageText,
      questions: questions.map((q) => ({ ...q })),
    })
  }
  if (readingPassages.length === 3 && nextReadNumber !== 41) {
    errors.push('阅读题必须共 40 道，在 Passage 1–3 之间连续编号 1..40（如 13/13/14）。请修正编号后重新导入。')
  }

  const writing = { task1: null, task2: null }
  for (const [field, taskNumber, minWords] of [['task1', 1, 150], ['task2', 2, 250]]) {
    const t = json.writing?.[field]
    if (!t || typeof t !== 'object' || !String(t.prompt || '').trim()) {
      errors.push(`writing.${field} 缺失或没有题干。完整卷必须同时包含 Task 1 与 Task 2。`)
      continue
    }
    const writingId = t.id != null ? String(t.id).trim() : ''
    if (!writingId) {
      errors.push(`writing.${field} 缺少 id。写作任务必须有非空 id（如 W${taskNumber}），且不得为 null 或与其他题目重复。`)
    } else if (usedIds.has(writingId)) {
      errors.push(`writing.${field} 的 id「${writingId}」与其他题目重复，全卷（含 W1/W2）必须唯一。`)
    } else {
      usedIds.add(writingId)
    }
    writing[field] = {
      id: writingId || null,
      taskNumber,
      section: `W${taskNumber}`,
      minWords,
      recommendedMinutes: taskNumber === 1 ? 20 : 40,
      title: String(t.title || `Writing Task ${taskNumber}`),
      prompt: String(t.prompt),
      chartSvg: validateVisualMaterial(t.chartSvg || t.diagramSvg || '', `writing.${field} chartSvg`, errors),
      chartData: t.chartData || null,
    }
  }

  if (errors.length > 0) return { ok: false, errors, exam: null }

  const id = computeExamId(json)
  const isBuiltinSyntheticTemplate = json.isSyntheticSample === true || json.id === BUILTIN_SYNTHETIC_SAMPLE_ID
  const originLabel = isBuiltinSyntheticTemplate ? SYNTHETIC_TEMPLATE_LABEL : LOCAL_IMPORT_UNVERIFIED_LABEL
  const exam = {
    id,
    book,
    test,
    isSyntheticSample: false,
    tier: 'local-import',
    qualityStatus: 'imported-local',
    examModule: 'Academic',
    title: `Cambridge IELTS ${book} Academic · Test ${test} (local authorized import) · ${originLabel}`,
    subtitle: 'Local authorized import — full Listening / Reading / Writing paper',
    source: `Cambridge IELTS ${book} Academic`,
    durationMinutes: json.durationMinutes || { listening: 30, reading: 60, writing: 60 },
    listening: { totalQuestions: 40, parts: listeningParts },
    reading: { totalQuestions: 40, passages: readingPassages },
    writing,
    audioManifest: {
      reviewSeconds: 120,
      parts: [1, 2, 3, 4].map((part) => ({
        part,
        file: '',
        durationSec: 0,
        cues: [],
      })),
    },
  }
  return { ok: true, errors: [], exam }
}

export function isSupportedAudioFile(file) {
  if (!file) return false
  if (AUDIO_EXT_PATTERN.test(file.name || '')) return true
  return AUDIO_MIME_PATTERN.test(file.type || '') && !/pdf|image|video/i.test(file.type || '')
}

// Regression guard: a truncated m4a can decode *partially* in Web Audio and
// still yield a positive duration, so a decode success alone cannot prove the
// file is complete. When the payload parses as an ISO-BMFF container, walk the
// top-level box chain and fail closed if any box (e.g. mdat) extends past the
// bytes we actually have. Non-ISO payloads (mp3/wav/ID3/RIFF) are untouched and
// a size-0 box ("extends to end of file") is accepted by definition.
const ISO_TOP_LEVEL_TYPES = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'styp'])

export function findIsoTruncationError(arrayBuffer) {
  const length = arrayBuffer?.byteLength ?? 0
  if (length < 8) return null
  const view = new DataView(arrayBuffer)
  const typeAt = (offset) => String.fromCharCode(
    view.getUint8(offset + 4), view.getUint8(offset + 5), view.getUint8(offset + 6), view.getUint8(offset + 7),
  )
  if (!ISO_TOP_LEVEL_TYPES.has(typeAt(0))) return null
  let offset = 0
  while (offset < length) {
    if (length - offset < 8) return '音频文件不完整：文件头部数据被截断。请重新导出完整的 m4a/mp4 文件。'
    const size = view.getUint32(offset)
    if (size === 0) return null
    if (size === 1) {
      // 64-bit extended size. A largesize too small to even hold the header,
      // or one that reaches past the available bytes, means an incomplete file.
      if (length - offset < 16) return '音频文件不完整：文件头部数据被截断。请重新导出完整的 m4a/mp4 文件。'
      const largeSize = view.getUint32(offset + 8) * 4294967296 + view.getUint32(offset + 12)
      if (largeSize < 16 || offset + largeSize > length) {
        return '音频文件不完整：文件数据盒声明的长度超出实际文件大小，文件很可能被截断。请重新导出完整的 m4a/mp4 文件。'
      }
      offset += largeSize
    } else if (size < 8) {
      return '音频文件不完整：文件数据盒声明的长度超出实际文件大小，文件很可能被截断。请重新导出完整的 m4a/mp4 文件。'
    } else {
      if (offset + size > length) {
        return '音频文件不完整：文件数据盒声明的长度超出实际文件大小，文件很可能被截断。请重新导出完整的 m4a/mp4 文件。'
      }
      offset += size
    }
  }
  return null
}

/**
 * Decode an audio file with the Web Audio API so a corrupt or renamed file
 * fails at import time instead of mid-exam. `decode` is injectable for tests.
 */
export async function decodeAudioDuration(file, decode = defaultDecode) {
  try {
    const buffer = await file.arrayBuffer()
    const truncationError = findIsoTruncationError(buffer)
    if (truncationError) {
      return { ok: false, error: `${file.name}：${truncationError}` }
    }
    const duration = await decode(buffer)
    if (!Number.isFinite(duration) || duration <= 0) {
      return { ok: false, error: `${file.name}：音频可解码但没有可播放时长。请重新导出完整的 mp3/m4a/wav 文件。` }
    }
    return { ok: true, durationSec: Math.round(duration * 100) / 100 }
  } catch (err) {
    return { ok: false, error: `${file.name}：音频解码失败（${err?.message || '未知解码错误'}）。请确认这是与该听力部分对应的真实 mp3/m4a/wav 录音。` }
  }
}

function defaultDecode(arrayBuffer) {
  const Ctx = typeof window !== 'undefined'
    ? (window.AudioContext || window.webkitAudioContext)
    : null
  if (!Ctx) throw new Error('Web Audio API unavailable in this environment')
  const ctx = new Ctx()
  // decodeAudioData detaches the input ArrayBuffer; some engines also reject a
  // buffer that is later reused, so hand it a private copy.
  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (fn, result) => {
      if (settled) return
      settled = true
      try { ctx.close?.() } catch { /* already closed */ }
      fn(result)
    }
    // Resolve with the AudioBuffer's duration in seconds (0 when the decode
    // yields no playable audio) so decodeAudioDuration's finite-duration gate
    // stays the single source of truth for the user-facing error.
    const onDecoded = (buffer) => settle(resolve, buffer?.duration ?? 0)
    const onFailed = (err) => settle(reject, err instanceof Error ? err : new Error('decodeAudioData failed'))
    const maybePromise = ctx.decodeAudioData(arrayBuffer.slice(0), onDecoded, onFailed)
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(onDecoded, onFailed)
    }
  })
}

const PART_NAME_PATTERNS = [1, 2, 3, 4].map((part) => new RegExp(`(?:^|[^a-z0-9])l${part}(?:[^a-z0-9]|$)`, 'i'))

export function matchAudioFileToPart(files) {
  const matched = new Map()
  const leftovers = []
  for (const file of files) {
    let assigned = false
    for (let part = 1; part <= 4; part += 1) {
      if (PART_NAME_PATTERNS[part - 1].test(file.name || '') && !matched.has(part)) {
        matched.set(part, file)
        assigned = true
        break
      }
    }
    if (!assigned) leftovers.push(file)
  }
  return { matched, leftovers }
}

export function buildAudioManifest(exam, partDurations, fileNames) {
  const base = exam.audioManifest || { reviewSeconds: 120, parts: [] }
  return {
    reviewSeconds: Number.isFinite(Number(base.reviewSeconds)) && Number(base.reviewSeconds) > 0 ? Number(base.reviewSeconds) : 120,
    parts: [1, 2, 3, 4].map((part) => ({
      part,
      file: fileNames[part] || '',
      durationSec: partDurations[part] ?? 0,
      cues: [],
    })),
  }
}

// ---------------------------------------------------------------------------
// IndexedDB persistence. Audio is stored inside the exam record in a single
// transaction; it never touches localStorage. Ordinary web origins keep the
// historical Blob/File storage. file: origins (WKWebView) reject Blob/File
// structured clone with UnknownError, so there the bytes are read into
// ArrayBuffers BEFORE the transaction opens and stored with name/mime/size/
// duration metadata; loading recreates a Blob from those bytes. Legacy Blob
// records remain readable on every origin.
// ---------------------------------------------------------------------------

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(IDB_STORE_EXAMS)) {
        db.createObjectStore(IDB_STORE_EXAMS, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'))
  })
}

async function withStore(mode, fn) {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_EXAMS, mode)
      const req = fn(tx.objectStore(IDB_STORE_EXAMS))
      tx.oncomplete = () => {
        // A request whose `result` is legitimately undefined (e.g. a missing
        // key) must resolve as undefined, not as the request object itself.
        resolve(req && 'result' in req ? req.result : req)
      }
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'))
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'))
    })
  } finally {
    db.close()
  }
}

function isFileProtocol() {
  try {
    return globalThis.location?.protocol === 'file:'
  } catch {
    return false
  }
}

function isDataCloneError(err) {
  return err?.name === 'DataCloneError'
    || /could not be cloned|datacloneerror|structured clone/i.test(err?.message || '')
}

function isQuotaError(err) {
  return err?.name === 'QuotaExceededError' || /quota/i.test(err?.message || '')
}

function audioBytesOf(audio) {
  if (!audio || typeof audio !== 'object') return undefined
  if (audio.bytes !== undefined) return audio.bytes
  if (audio.data !== undefined) return audio.data
  if (audio.buffer !== undefined) return audio.buffer
  if (audio.arrayBuffer !== undefined) return audio.arrayBuffer
  return undefined
}

function isArrayBufferValue(value) {
  // Realm-agnostic: an ArrayBuffer created in another realm (iframe/worker/
  // test clone) fails `instanceof` against this realm's ArrayBuffer, but
  // Blob/DataView accept it by internal slots. Detect by tag instead.
  return ArrayBuffer.isView(value) || Object.prototype.toString.call(value) === '[object ArrayBuffer]'
}

function blobFromBytes(audio, label) {
  const bytes = audioBytesOf(audio)
  let chunk
  if (isArrayBufferValue(bytes)) {
    chunk = bytes
  } else if (Array.isArray(bytes)) {
    chunk = new Uint8Array(bytes)
  } else {
    throw new Error(`已导入试卷听力 ${label} 的音频字节数据无效，无法打开。请重新导入。`)
  }
  const blob = new Blob([chunk], { type: audio.mime || '' })
  if (blob.size <= 0) {
    throw new Error(`已导入试卷听力 ${label} 的音频数据为空，无法打开（不会回退到示例音频）。请重新导入。`)
  }
  return blob
}

export function persistImportedExam(record) {
  // One read-write transaction: dedupe check + write are atomic together.
  // A synchronous put() throw (e.g. DataCloneError for an uncloneable Blob)
  // or a put request error is preserved as the rejection instead of being
  // masked by the transaction's generic AbortError.
  return (async () => {
    const db = await openDb()
    try {
      return await new Promise((resolve, reject) => {
        let failure = null
        let settled = false
        const tx = db.transaction(IDB_STORE_EXAMS, 'readwrite')
        const store = tx.objectStore(IDB_STORE_EXAMS)
        const fail = (err) => {
          if (!failure) failure = err || new Error('IndexedDB transaction failed')
          try { tx.abort?.() } catch { /* transaction already finishing */ }
        }
        let getReq
        try {
          getReq = store.get(record.id)
        } catch (err) {
          reject(err)
          return
        }
        getReq.onsuccess = () => {
          if (getReq.result) return // identical content id → already persisted, keep existing
          try {
            const putReq = store.put(record)
            if (putReq && typeof putReq === 'object') {
              putReq.onerror = () => fail(putReq.error || new Error('IndexedDB put failed'))
            }
          } catch (err) {
            fail(err)
          }
        }
        getReq.onerror = () => fail(getReq.error || new Error('IndexedDB get failed'))
        tx.oncomplete = () => {
          if (settled) return
          settled = true
          if (failure) reject(failure)
          else resolve(getReq && 'result' in getReq ? getReq.result : undefined)
        }
        tx.onerror = () => {
          if (settled) return
          settled = true
          reject(failure || tx.error || new Error('IndexedDB transaction failed'))
        }
        tx.onabort = () => {
          if (settled) return
          settled = true
          reject(failure || tx.error || new Error('IndexedDB transaction aborted'))
        }
      })
    } finally {
      db.close()
    }
  })()
}

function projectPaperSummary(rec) {
  // Metadata only — never retain exam bodies or audio bytes/blobs here.
  return {
    id: rec.id,
    book: rec.book,
    test: rec.test,
    title: rec.title,
    importedAt: rec.importedAt,
    audioParts: (rec.audioParts || []).map((a) => a.part),
  }
}

function sortPaperSummaries(papers) {
  return papers.sort((a, b) => (a.book - b.book) || (a.test - b.test))
}

export async function listImportedPapers() {
  // Cursor projection when supported: each full record is visited one at a
  // time and only its metadata summary is retained, so listing never holds
  // the complete audio of every paper in memory at once. Stores/stubs
  // without openCursor fall back to the historical getAll path.
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_EXAMS, 'readonly')
      const store = tx.objectStore(IDB_STORE_EXAMS)
      if (typeof store.openCursor !== 'function') {
        const req = store.getAll()
        tx.oncomplete = () => resolve(sortPaperSummaries((req.result || []).map(projectPaperSummary)))
        tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'))
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'))
        return
      }
      const papers = []
      let req
      try {
        req = store.openCursor()
      } catch (err) {
        reject(err)
        return
      }
      if (!req || typeof req !== 'object') {
        reject(new Error('IndexedDB cursor unavailable'))
        return
      }
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor) return
        papers.push(projectPaperSummary(cursor.value || {}))
        cursor.continue()
      }
      req.onerror = () => reject(req.error || new Error('IndexedDB transaction failed'))
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'))
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'))
      tx.oncomplete = () => resolve(sortPaperSummaries(papers))
    })
  } finally {
    db.close()
  }
}

export async function loadImportedPaper(id) {
  const rec = await withStore('readonly', (store) => store.get(id))
  if (!rec) return null
  const createdUrls = []
  try {
    const exam = JSON.parse(JSON.stringify(rec.exam || {}))
    const listeningParts = exam?.listening?.parts
    if (!Array.isArray(listeningParts) || listeningParts.length === 0) {
      throw new Error(`已导入试卷 ${id} 缺少听力部分数据，无法打开（不会回退到示例音频）。`)
    }
    const audioParts = Array.isArray(rec.audioParts) ? rec.audioParts : []
    const byPart = new Map()
    for (const audio of audioParts) {
      const partNum = Number(audio?.part)
      if (!Number.isInteger(partNum) || partNum < 1 || partNum > 4) {
        throw new Error(`已导入试卷 ${id} 包含无效的听力音频部分，无法打开。请重新导入。`)
      }
      if (byPart.has(partNum)) {
        throw new Error(`已导入试卷 ${id} 的听力 Part ${partNum} 音频重复，无法打开。请重新导入。`)
      }
      byPart.set(partNum, audio)
    }
    const durations = {}
    for (const part of listeningParts) {
      const partNum = Number(part.part)
      const audio = byPart.get(partNum)
      const label = audio?.name ? `Part ${partNum}（${audio.name}）` : `Part ${partNum}`
      if (!audio) {
        throw new Error(`已导入试卷 ${id} 缺少听力 Part ${partNum} 的音频数据，无法打开（不会回退到示例音频）。请重新导入。`)
      }
      const durationSec = Number(audio.durationSec)
      if (!Number.isFinite(durationSec) || durationSec <= 0) {
        throw new Error(`已导入试卷 ${id} 的听力 ${label} 缺少有效时长（durationSec），无法打开。请重新导入。`)
      }
      durations[partNum] = audio.durationSec
      part.audioFileName = audio.name || ''
      const bytes = audioBytesOf(audio)
      if (bytes !== undefined && bytes !== null) {
        part.audioUrl = URL.createObjectURL(blobFromBytes(audio, label))
      } else if (audio.blob) {
        // Legacy record stored as Blob/File (ordinary web persistence).
        part.audioUrl = URL.createObjectURL(audio.blob)
      } else {
        throw new Error(`已导入试卷 ${id} 的听力 ${label} 缺少音频数据（bytes/blob），无法打开（不会回退到示例音频）。请重新导入。`)
      }
      createdUrls.push(part.audioUrl)
    }
    exam.audioManifest = buildAudioManifest(exam, durations, Object.fromEntries([...byPart.values()].map((a) => [a.part, a.name || ''])))
    return { exam, audioParts: rec.audioParts || [] }
  } catch (err) {
    // Fail visibly without leaking object URLs created for earlier parts.
    for (const url of createdUrls) {
      try { URL.revokeObjectURL(url) } catch { /* already revoked */ }
    }
    throw err instanceof Error ? err : new Error(String(err))
  }
}

/** Revoke blob URLs created by loadImportedPaper. Only call when the exam
 * session is definitely no longer using them (e.g. after replacing them). */
export function revokeExamAudioUrls(exam) {
  for (const part of exam?.listening?.parts || []) {
    if (part.audioUrl && part.audioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(part.audioUrl)
      part.audioUrl = ''
    }
  }
}

async function readBytesAudioParts(audioFiles, durations) {
  // Read every file's bytes BEFORE any IndexedDB transaction opens, so the
  // asynchronous read can never strand or abort the write transaction.
  return Promise.all([1, 2, 3, 4].map(async (part) => {
    const file = audioFiles?.[part]
    const durationSec = durations?.[part] ?? 0
    if (!file) {
      return { part, name: '', mime: '', size: 0, durationSec, bytes: null }
    }
    if (typeof file.arrayBuffer !== 'function') {
      throw new Error(`听力 Part ${part}（${file.name || '未命名音频'}）无法读取音频字节，无法保存到本机存储，请使用浏览器直接选择的音频文件重新导入。`)
    }
    const bytes = await file.arrayBuffer()
    if (!bytes || !isArrayBufferValue(bytes) || bytes.byteLength <= 0) {
      throw new Error(`听力 Part ${part}（${file.name || '未命名音频'}）的音频数据为空，无法保存。请重新选择完整的音频文件。`)
    }
    return {
      part,
      name: file.name || '',
      mime: file.type || '',
      size: file.size ?? bytes.byteLength,
      durationSec,
      bytes,
    }
  }))
}

export async function saveImportedPaper({ exam, audioFiles, durations = {}, importedAt }) {
  const baseRecord = {
    id: exam.id,
    book: exam.book,
    test: exam.test,
    title: exam.title,
    importedAt: importedAt || new Date().toISOString(),
    exam,
  }
  if (isFileProtocol()) {
    // file: (WKWebView) cannot structured-clone Blob/File into IndexedDB;
    // store ArrayBuffers with the same metadata in the same single
    // dedupe+write transaction.
    const audioParts = await readBytesAudioParts(audioFiles, durations)
    return persistImportedExam({ ...baseRecord, audioParts })
  }
  const audioParts = [1, 2, 3, 4].map((part) => {
    const file = audioFiles?.[part]
    return {
      part,
      name: file?.name || '',
      mime: file?.type || '',
      size: file?.size || 0,
      durationSec: durations?.[part] ?? 0,
      blob: file || null,
    }
  })
  try {
    return await persistImportedExam({ ...baseRecord, audioParts })
  } catch (err) {
    // Genuine unsupported-clone failure on the web only: retry once with
    // ArrayBuffers (read before the new transaction). Quota and every
    // other failure propagate unchanged — never masked by the fallback.
    if (isQuotaError(err) || !isDataCloneError(err)) throw err
    const bytesParts = await readBytesAudioParts(audioFiles, durations)
    return persistImportedExam({ ...baseRecord, audioParts: bytesParts })
  }
}
