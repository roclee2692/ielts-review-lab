/**
 * Cambridge IELTS 本地多格式导入器（PDF / TXT / JSON / MP3 / M4A / WAV / 图片）。
 *
 * 诚实与数据安全约束：
 * - 纯本地解析与校验，不调用任何外部/付费 API，不抓取网站，不绕过登录墙。
 * - 扫描版/纯图片 PDF 必须标为 `ocrReviewRequired: true`，严禁静默编造文本或答案。
 * - 答案异常只报告不自动篡改；B/C 级合成或 TTS 音频严格禁止进入 A 级原声正式模考。
 */

import {
  AUDIO_GRADES,
  CAMBRIDGE_11_14_CATALOG,
  CAMBRIDGE_POLICY,
  SECTION_SPECS,
  isSyntheticOrPlaceholderEntry,
  summarizeCambridgeInventory,
} from './sourceCatalog.js'

export const CAMBRIDGE_IMPORTS_STORAGE_KEY = 'irl-cambridge-imports-v1'

const FORMAT_BY_EXT = Object.freeze({
  pdf: 'pdf',
  txt: 'txt',
  md: 'txt',
  json: 'json',
  mp3: 'mp3',
  m4a: 'm4a',
  wav: 'wav',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  svg: 'image',
  gif: 'image',
})

const AUDIO_FORMATS = new Set(['mp3', 'm4a', 'wav'])
const AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
])
const IMAGE_MIME_PREFIX = 'image/'
const VALID_TFNG = new Set(['TRUE', 'FALSE', 'NOT GIVEN'])
const VALID_YNNG = new Set(['YES', 'NO', 'NOT GIVEN'])
const ALLOWED_SYNTH_ACCENTS = new Set(['GB', 'US', 'AU'])
const SECTION_SPEC_MAP = Object.freeze(Object.fromEntries(SECTION_SPECS.map(s => [s.section, s])))
const MULTI_SPEAKER_SECTIONS = new Set(['L1', 'L3'])

/**
 * Pure-JS SHA-256 (UTF-8 string or Uint8Array) for deterministic content deduplication
 * across browser, jsdom, and Node without external dependencies.
 * @param {string|Uint8Array|ArrayBuffer|object} input
 * @returns {string}
 */
export function computeContentHash(input) {
  let bytes
  if (input instanceof Uint8Array) {
    bytes = input
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input)
  } else {
    const str = typeof input === 'string' ? input : JSON.stringify(input ?? '')
    bytes = new TextEncoder().encode(str)
  }

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19

  const bitLen = bytes.length * 8
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6)
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)

  const w = new Uint32Array(64)
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false)
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3)
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0

      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }

    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(n => n.toString(16).padStart(8, '0'))
    .join('')
}

function getExtension(name = '') {
  const clean = String(name || '').split(/[?#]/)[0]
  const dot = clean.lastIndexOf('.')
  return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : ''
}

function detectFormat(fileDescriptor) {
  const ext = getExtension(fileDescriptor?.name || fileDescriptor?.webkitRelativePath || fileDescriptor?.path || '')
  if (ext && FORMAT_BY_EXT[ext]) return FORMAT_BY_EXT[ext]

  const mime = String(fileDescriptor?.mimeType || fileDescriptor?.type || '').toLowerCase().trim()
  if (mime === 'application/pdf') return 'pdf'
  if (mime === 'application/json' || mime.endsWith('+json')) return 'json'
  if (mime.startsWith('text/')) return 'txt'
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') return 'mp3'
  if (mime === 'audio/mp4' || mime === 'audio/x-m4a' || mime === 'audio/m4a') return 'm4a'
  if (mime === 'audio/wav' || mime === 'audio/wave' || mime === 'audio/x-wav') return 'wav'
  if (mime.startsWith(IMAGE_MIME_PREFIX)) return 'image'
  return 'unknown'
}

function tryParseJson(fileDescriptor, format) {
  if (format !== 'json') return { parsed: null, parseError: null }
  if (fileDescriptor?.data && typeof fileDescriptor.data === 'object') {
    return { parsed: fileDescriptor.data, parseError: null }
  }
  const raw = fileDescriptor?.content ?? fileDescriptor?.text
  if (raw && typeof raw === 'object') return { parsed: raw, parseError: null }
  if (typeof raw !== 'string' || !raw.trim()) {
    return { parsed: null, parseError: 'JSON 文件内容为空' }
  }
  try {
    return { parsed: JSON.parse(raw), parseError: null }
  } catch (error) {
    return { parsed: null, parseError: `JSON 解析失败：${error.message}` }
  }
}

function extractBookFromText(text) {
  const str = String(text || '')
  const patterns = [
    /(?:cambridge(?:\s+ielts)?|cam|ielts|book|剑桥雅思|剑桥|剑)[\s_.-]*(1[1-9]|2[01])(?=\D|$)/i,
    /(?:^|[\s/_.-])c(1[1-9]|2[01])(?:[\s/_.-]|t[1-4]|$)/i,
  ]
  for (const re of patterns) {
    const match = str.match(re)
    if (match) return Number(match[1])
  }
  return null
}

function extractTestFromText(text) {
  const str = String(text || '')
  const explicit = str.match(/(?:test|套题?|paper)[\s_.-]*([1-4])(?=\D|$)/i)
  if (explicit) return Number(explicit[1])
  // Match T1..T4 only when not preceded by "task" or "w" (to avoid Writing Task 1 / WT1)
  const shortMatch = str.match(/(?:^|[\s/_.-]|c(?:1[1-9]|2[01])[-_]?)(?:t)([1-4])(?=$|[\s/_.-]|(?:r[1-3]|l[1-4]|w[1-2]))/i)
  if (shortMatch) return Number(shortMatch[1])
  return null
}

function extractSectionFromText(text, format) {
  const str = String(text || '')
  const direct = str.match(/(?:^|[\s/_.-])(r[1-3]|l[1-4]|w[1-2])(?=$|[\s/_.-])/i)
  if (direct) return direct[1].toUpperCase()

  const readingPassage = str.match(/(?:reading[\s_.-]*)?(?:passage|p)[\s_.-]*([1-3])(?=\D|$)/i)
  if (readingPassage && !/listening|audio|track|part|writing|task/i.test(str)) {
    return `R${readingPassage[1]}`
  }
  const explicitReading = str.match(/(?:reading|阅读)[\s_.-]*(?:passage|p|篇)?[\s_.-]*([1-3])(?=\D|$)/i)
  if (explicitReading) return `R${explicitReading[1]}`

  const explicitListening = str.match(/(?:listening|听力|audio|track)[\s_.-]*(?:part|section|p|s)?[\s_.-]*([1-4])(?=\D|$)/i)
  if (explicitListening) return `L${explicitListening[1]}`

  if (AUDIO_FORMATS.has(format)) {
    const partInAudio = str.match(/(?:part|section|s|p)[\s_.-]*([1-4])(?=\D|$)/i)
    if (partInAudio) return `L${partInAudio[1]}`
  }

  const explicitWriting = str.match(/(?:writing|写作|wt)[\s_.-]*(?:task|t)?[\s_.-]*([1-2])(?=\D|$)/i)
  if (explicitWriting) return `W${explicitWriting[1]}`

  const standaloneTask = str.match(/(?:^|[\s/_.-])task[\s_.-]*([1-2])(?=\D|$)/i)
  if (standaloneTask) return `W${standaloneTask[1]}`

  return null
}

function extractSubjectFromText(text, section, format) {
  if (section) {
    if (section.startsWith('R')) return 'reading'
    if (section.startsWith('L')) return 'listening'
    if (section.startsWith('W')) return 'writing'
  }
  if (AUDIO_FORMATS.has(format)) return 'listening'
  const str = String(text || '')
  if (/reading|passage|阅读/i.test(str)) return 'reading'
  if (/listening|audio|transcript|听力/i.test(str)) return 'listening'
  if (/writing|essay|chart|graph|写作/i.test(str)) return 'writing'
  return null
}

function extractQuestionRangeFromText(text) {
  const str = String(text || '')
  const explicit = str.match(/(?:questions?|qs?|q)[\s_.-]*(\d{1,2})\s*(?:-|–|—|to|_)\s*(\d{1,2})(?=\D|$)/i)
  if (explicit) {
    const start = Number(explicit[1])
    const end = Number(explicit[2])
    if (start >= 1 && end >= start && end <= 40) return [start, end]
  }
  return null
}

function inferSectionFromRange(subject, range) {
  if (!subject || !Array.isArray(range) || range.length !== 2) return null
  const [start, end] = range
  if (subject === 'reading') {
    if (start >= 1 && end <= 14) return 'R1'
    if (start >= 14 && end <= 27) return 'R2'
    if (start >= 27 && end <= 40) return 'R3'
  }
  if (subject === 'listening') {
    if (start >= 1 && end <= 10) return 'L1'
    if (start >= 11 && end <= 20) return 'L2'
    if (start >= 21 && end <= 30) return 'L3'
    if (start >= 31 && end <= 40) return 'L4'
  }
  return null
}

function normalizeSectionCode(raw) {
  if (!raw) return null
  const upper = String(raw).trim().toUpperCase()
  if (SECTION_SPEC_MAP[upper]) return upper
  return extractSectionFromText(upper, 'unknown')
}

function parseQuestionsFromPlainText(text) {
  const lines = String(text || '').split(/\r?\n/)
  const questions = []
  const answerMap = new Map()
  let inAnswerBlock = false

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    if (/^(?:answers?|answer\s*key|答案)[:：\s]*$/i.test(line)) {
      inAnswerBlock = true
      continue
    }

    if (inAnswerBlock) {
      const ansMatch = line.match(/^(?:Q)?(\d{1,2})[.)、:\s]+(.+)$/i)
      if (ansMatch) {
        const num = Number(ansMatch[1])
        if (num >= 1 && num <= 40) answerMap.set(num, ansMatch[2].trim())
      }
      continue
    }

    const qInline = line.match(/^(?:Q)?(\d{1,2})[.)、]\s+(.+?)(?:\s*(?:\[|\()\s*(?:key|ans|answer)\s*[:：]\s*([^\]\r\n)]*)\s*(?:\]|\)))?$/i)
    if (qInline) {
      const number = Number(qInline[1])
      if (number >= 1 && number <= 40) {
        const prompt = qInline[2].trim()
        const key = qInline[3] !== undefined ? qInline[3].trim() : undefined
        const typeMatch = line.match(/\b(tfng|ynng|mcq-multi|mcq|matching|gap)\b/i)
        questions.push({
          number,
          type: typeMatch ? typeMatch[1].toLowerCase() : 'gap',
          prompt,
          key: key ?? '',
        })
      }
    }
  }

  for (const q of questions) {
    if (!q.key && answerMap.has(q.number)) {
      q.key = answerMap.get(q.number)
    }
  }

  return questions
}

/**
 * Classify a local file descriptor by format, Cambridge Book (11–14, 21), Test (1–4),
 * Section (R1–R3, L1–L4, W1–W2), and Question range using `webkitRelativePath`,
 * `name`, and parsed content.
 *
 * @param {object} fileDescriptor
 */
export function classifyImportFile(fileDescriptor) {
  const name = String(fileDescriptor?.name || '').trim()
  const sourcePath = String(fileDescriptor?.webkitRelativePath || fileDescriptor?.path || name).trim()
  const format = detectFormat(fileDescriptor)
  const mediaKind = AUDIO_FORMATS.has(format)
    ? 'audio'
    : (format === 'image' ? 'image' : (['pdf', 'txt', 'json'].includes(format) ? 'document' : 'unknown'))

  const { parsed: parsedJson, parseError } = tryParseJson(fileDescriptor, format)
  const textContent = typeof fileDescriptor?.extractedText === 'string'
    ? fileDescriptor.extractedText
    : (typeof fileDescriptor?.text === 'string'
      ? fileDescriptor.text
      : (typeof fileDescriptor?.content === 'string' ? fileDescriptor.content : ''))

  const contentSample = format === 'txt' || format === 'pdf' ? textContent.slice(0, 600) : ''

  let book = Number.isInteger(parsedJson?.book) ? parsedJson.book : null
  if (!book) book = extractBookFromText(sourcePath) ?? extractBookFromText(name) ?? extractBookFromText(contentSample)

  let test = Number.isInteger(parsedJson?.test) ? parsedJson.test : null
  if (!test) test = extractTestFromText(sourcePath) ?? extractTestFromText(name) ?? extractTestFromText(contentSample)

  let section = normalizeSectionCode(parsedJson?.section)
  if (!section) section = extractSectionFromText(sourcePath, format) ?? extractSectionFromText(name, format) ?? extractSectionFromText(contentSample, format)

  const subject = parsedJson?.subject
    || extractSubjectFromText(`${sourcePath} ${name} ${contentSample}`, section, format)

  let questionRange = null
  if (Array.isArray(parsedJson?.questionRange) && parsedJson.questionRange.length === 2) {
    questionRange = [Number(parsedJson.questionRange[0]), Number(parsedJson.questionRange[1])]
  } else if (Array.isArray(parsedJson?.questions) && parsedJson.questions.length > 0) {
    const nums = parsedJson.questions
      .map(q => Number(q?.number))
      .filter(n => Number.isInteger(n) && n >= 1 && n <= 40)
    if (nums.length > 0) questionRange = [Math.min(...nums), Math.max(...nums)]
  }
  if (!questionRange) {
    questionRange = extractQuestionRangeFromText(sourcePath)
      ?? extractQuestionRangeFromText(name)
      ?? extractQuestionRangeFromText(contentSample)
  }
  if (!questionRange && (format === 'txt' || format === 'pdf') && textContent) {
    const parsedQs = parseQuestionsFromPlainText(textContent)
    if (parsedQs.length > 0) {
      const nums = parsedQs.map(q => q.number)
      questionRange = [Math.min(...nums), Math.max(...nums)]
    }
  }
  if (!section && subject && questionRange) {
    section = inferSectionFromRange(subject, questionRange)
  }
  if (!questionRange && section && SECTION_SPEC_MAP[section]) {
    questionRange = [...SECTION_SPEC_MAP[section].questionRange]
  }

  const isTierSBook = book !== null && CAMBRIDGE_POLICY.tierS.books.includes(book)
  const isOptionalC21Slot = book === 21 && (test === 3 || test === 4 || test === null)
  const isExcludedByPolicy = book !== null && (
    CAMBRIDGE_POLICY.excludedBooksByDefault.includes(book)
    || (!isTierSBook && !isOptionalC21Slot)
  )

  const testId = book && test ? `c${book}-t${test}` : null
  const sectionId = testId && section ? `${testId}-${section.toLowerCase()}` : null

  return {
    name,
    sourcePath,
    format,
    mediaKind,
    book,
    test,
    section,
    subject,
    testId,
    sectionId,
    questionRange,
    bookTier: isTierSBook ? 'S' : (isOptionalC21Slot ? 'optional' : (book !== null ? 'excluded' : null)),
    isSupportedBook: isTierSBook || isOptionalC21Slot,
    isExcludedByPolicy,
    parseError,
    parsedJson,
  }
}

function inferAudioGrade(track) {
  const explicit = String(track?.audioGrade || track?.grade || '').trim().toUpperCase()
  if (AUDIO_GRADES[explicit]) return explicit

  const hintText = `${track?.name || ''} ${track?.webkitRelativePath || ''} ${track?.path || ''} ${track?.sourceType || ''}`.toLowerCase()
  if (/\btts\b|speechsynthesis|system-tts|grade[-_\s]?c/.test(hintText) || track?.isTts === true) return 'C'
  if (/synth|neural|voice-clone|multi-speaker-synth|grade[-_\s]?b/.test(hintText) || track?.isSyntheticAudio === true || track?.voiceMeta) return 'B'
  return 'A'
}

/**
 * Validate a listening audio track specification without invoking heavy audio decoders
 * or external/paid APIs.
 *
 * Checks:
 * - Decodable extension/MIME (`mp3`, `m4a`, `wav`)
 * - Duration > 0 within reasonable bounds
 * - Section mapping (`L1`–`L4` or `FULL_LISTENING`)
 * - Audio grade (`A` / `B` / `C`), blocking B/C from official exam eligibility
 * - For B-grade synthetic audio: accent (`GB`/`US`/`AU`), multi-speaker role consistency,
 *   and pause metadata.
 *
 * @param {object} track
 */
export function validateAudioTrackSpec(track) {
  const errors = []
  const warnings = []

  if (!track || typeof track !== 'object') {
    return {
      valid: false,
      eligibleForOfficialExam: false,
      grade: 'C',
      gradeInfo: AUDIO_GRADES.C,
      errors: ['音频轨道描述对象缺失'],
      warnings,
      normalized: null,
    }
  }

  const name = String(track.name || track.fileName || '')
  const ext = getExtension(name || track.webkitRelativePath || track.path || '')
  const mime = String(track.mimeType || track.type || '').toLowerCase().trim()
  const extOk = AUDIO_FORMATS.has(ext)
  const mimeOk = mime ? AUDIO_MIME_TYPES.has(mime) : false
  if (!extOk && !mimeOk) {
    errors.push(`不支持的音频封装或 MIME 类型（仅支持 mp3/m4a/wav，收到：${ext || mime || '未知'}）`)
  }
  if (mime && !mimeOk) {
    errors.push(`音频 MIME 类型不可解码：${mime}`)
  }

  const section = track.section === 'FULL_LISTENING'
    ? 'FULL_LISTENING'
    : normalizeSectionCode(track.section) || extractSectionFromText(`${track.webkitRelativePath || ''} ${name}`, ext || 'mp3')

  const isListeningSection = section === 'FULL_LISTENING' || /^L[1-4]$/.test(String(section || ''))
  if (!isListeningSection) {
    errors.push('音频未映射到有效的听力部分（需要 L1–L4 或 FULL_LISTENING）')
  }

  const duration = Number(track.durationSeconds ?? track.duration ?? track.audioDuration)
  const maxDuration = section === 'FULL_LISTENING' ? 3600 : 1800
  const minDuration = section === 'FULL_LISTENING' ? 300 : 15
  if (!Number.isFinite(duration) || duration <= 0) {
    errors.push('音频时长必须大于 0 秒')
  } else if (duration > maxDuration) {
    errors.push(`音频时长 ${duration}s 超出合理上限（最大 ${maxDuration}s）`)
  } else if (duration < minDuration) {
    errors.push(`音频时长 ${duration}s 过短（该部分至少需要 ${minDuration}s）`)
  }

  const grade = inferAudioGrade(track)
  const gradeInfo = AUDIO_GRADES[grade] || AUDIO_GRADES.C

  if (grade === 'B') {
    warnings.push(gradeInfo.label)
    const meta = track.voiceMeta || track.synthesisMeta || null
    if (!meta || typeof meta !== 'object') {
      errors.push('B 级合成音频缺少 voiceMeta 元数据（口音、多角色映射与停顿标记）')
    } else {
      const speakers = Array.isArray(meta.speakers) ? meta.speakers : []
      if (speakers.length === 0) {
        errors.push('B 级合成音频缺少 speakers 角色定义')
      } else {
        const roleToVoice = new Map()
        for (const speaker of speakers) {
          const accent = String(speaker?.accent || '').toUpperCase()
          if (!ALLOWED_SYNTH_ACCENTS.has(accent)) {
            errors.push(`B 级合成角色「${speaker?.role || '未命名'}」口音 ${accent || '空'} 不在允许集合（GB/US/AU）内`)
          }
          const role = String(speaker?.role || '').trim()
          const voiceId = String(speaker?.voiceId || '').trim()
          if (!role || !voiceId) {
            errors.push('B 级合成角色必须同时提供 role 与 voiceId')
          } else if (roleToVoice.has(role) && roleToVoice.get(role) !== voiceId) {
            errors.push(`B 级合成角色「${role}」绑定了冲突的音色 voiceId`)
          } else {
            roleToVoice.set(role, voiceId)
          }
        }

        if (MULTI_SPEAKER_SECTIONS.has(section) && roleToVoice.size < 2) {
          errors.push(`${section} 为对话场景，B 级合成音频至少需要 2 个不同说话角色`)
        }

        if (Array.isArray(meta.turns)) {
          for (const turn of meta.turns) {
            if (turn?.role && !roleToVoice.has(String(turn.role).trim())) {
              errors.push(`台词角色「${turn.role}」未在 speakers 列表中声明`)
            }
          }
        }
      }

      const pauses = meta.pauses
      const hasPauseList = Array.isArray(pauses)
        && pauses.length > 0
        && pauses.every(p => Number.isFinite(Number(p?.durationSeconds)) && Number(p.durationSeconds) > 0)
      const hasPauseObject = pauses && !Array.isArray(pauses) && typeof pauses === 'object'
        && Number.isFinite(Number(pauses.preSectionSeconds)) && Number(pauses.preSectionSeconds) >= 0
        && Number.isFinite(Number(pauses.reviewSeconds)) && Number(pauses.reviewSeconds) > 0
      if (!hasPauseList && !hasPauseObject) {
        errors.push('B 级合成音频缺少有效停顿元数据（pauses）')
      }
    }
  } else if (grade === 'C') {
    warnings.push(gradeInfo.label)
  }

  const valid = errors.length === 0
  const eligibleForOfficialExam = valid && gradeInfo.eligibleForOfficialExam === true

  return {
    valid,
    eligibleForOfficialExam,
    grade,
    gradeInfo,
    errors,
    warnings,
    normalized: {
      name,
      format: extOk ? ext : (mime.includes('wav') ? 'wav' : (mime.includes('mp4') || mime.includes('m4a') ? 'm4a' : 'mp3')),
      mimeType: mime || null,
      durationSeconds: Number.isFinite(duration) ? duration : null,
      section: isListeningSection ? section : null,
      grade,
    },
  }
}

function collectExistingHashes(existingImports) {
  const hashes = new Map()
  if (!existingImports || typeof existingImports !== 'object') return hashes

  for (const [key, entry] of Object.entries(existingImports)) {
    if (!entry || typeof entry !== 'object') continue
    if (entry.contentHash) hashes.set(entry.contentHash, key)
    if (entry.audioHash) hashes.set(entry.audioHash, `${key}:audio`)
    if (entry.sections && typeof entry.sections === 'object') {
      for (const [secKey, sec] of Object.entries(entry.sections)) {
        if (!sec || typeof sec !== 'object') continue
        if (sec.contentHash) hashes.set(sec.contentHash, `${key}/${secKey}`)
        if (sec.audioHash) hashes.set(sec.audioHash, `${key}/${secKey}:audio`)
        if (sec.audio?.contentHash) hashes.set(sec.audio.contentHash, `${key}/${secKey}:audio`)
        if (Array.isArray(sec.images)) {
          for (const img of sec.images) {
            if (img?.contentHash) hashes.set(img.contentHash, `${key}/${secKey}:image:${img.name || ''}`)
          }
        }
      }
    }
  }
  return hashes
}

function getFileFingerprintPayload(fileDescriptor, format, parsedJson) {
  if (fileDescriptor?.bytes instanceof Uint8Array) return fileDescriptor.bytes
  if (fileDescriptor?.buffer instanceof ArrayBuffer) return fileDescriptor.buffer
  if (parsedJson) return JSON.stringify(parsedJson)
  if (typeof fileDescriptor?.content === 'string') return fileDescriptor.content
  if (typeof fileDescriptor?.text === 'string') return fileDescriptor.text
  if (typeof fileDescriptor?.extractedText === 'string' && fileDescriptor.extractedText.length > 0) {
    return fileDescriptor.extractedText
  }
  return `${format}:${fileDescriptor?.name || ''}:${fileDescriptor?.size ?? 0}:${fileDescriptor?.durationSeconds ?? fileDescriptor?.duration ?? ''}`
}

function checkAnswerAnomalies(questions, context) {
  const anomalies = []
  if (!Array.isArray(questions)) return anomalies

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]
    if (!q || typeof q !== 'object') continue
    const qNum = q.number ?? (i + 1)
    const type = String(q.type || 'gap').toLowerCase()
    const rawKey = Array.isArray(q.key)
      ? q.key.join(',')
      : String(q.key ?? q.answer ?? '').trim()

    if (!rawKey) {
      anomalies.push({
        ...context,
        questionNumber: qNum,
        type,
        issue: 'blank-answer-key',
        value: '',
        message: `第 ${qNum} 题缺少参考答案（空白）`,
      })
      continue
    }

    if (type === 'tfng') {
      const upper = rawKey.toUpperCase().replace(/\s+/g, ' ')
      if (!VALID_TFNG.has(upper)) {
        anomalies.push({
          ...context,
          questionNumber: qNum,
          type,
          issue: 'invalid-tfng-label',
          value: rawKey,
          message: `第 ${qNum} 题 TFNG 答案非法（收到「${rawKey}」，必须为 TRUE / FALSE / NOT GIVEN）`,
        })
      }
    } else if (type === 'ynng') {
      const upper = rawKey.toUpperCase().replace(/\s+/g, ' ')
      if (!VALID_YNNG.has(upper)) {
        anomalies.push({
          ...context,
          questionNumber: qNum,
          type,
          issue: 'invalid-ynng-label',
          value: rawKey,
          message: `第 ${qNum} 题 YNNG 答案非法（收到「${rawKey}」，必须为 YES / NO / NOT GIVEN）`,
        })
      }
    } else if ((type === 'mcq' || type === 'mcq-multi') && Array.isArray(q.options) && q.options.length > 0) {
      const optionLabels = q.options.map((opt, idx) => {
        const m = String(opt).trim().match(/^([A-Z])(?:[.)、:\s]|$)/i)
        return m ? m[1].toUpperCase() : String.fromCharCode(65 + idx)
      })
      const keys = rawKey.split(/[,/，\s]+/).filter(Boolean).map(k => k.toUpperCase())
      const invalidKey = keys.find(k => !optionLabels.includes(k))
      if (invalidKey) {
        anomalies.push({
          ...context,
          questionNumber: qNum,
          type,
          issue: 'invalid-mcq-key',
          value: rawKey,
          message: `第 ${qNum} 题选项答案「${invalidKey}」不在选项列表（${optionLabels.join('/')}）中`,
        })
      }
    }
  }
  return anomalies
}

function checkMissingQuestions(questions, section, subject, questionRange) {
  if (subject === 'writing') return []

  let expectedStart = null
  let expectedEnd = null
  if (section && SECTION_SPEC_MAP[section]) {
    ;[expectedStart, expectedEnd] = SECTION_SPEC_MAP[section].questionRange
  } else if (subject === 'reading' || subject === 'listening') {
    expectedStart = 1
    expectedEnd = 40
  } else if (Array.isArray(questionRange) && questionRange.length === 2) {
    ;[expectedStart, expectedEnd] = questionRange
  }
  if (!expectedStart || !expectedEnd) return []

  const found = new Set(
    (Array.isArray(questions) ? questions : [])
      .map(q => Number(q?.number))
      .filter(n => Number.isInteger(n) && n >= 1 && n <= 40),
  )

  const missing = []
  for (let n = expectedStart; n <= expectedEnd; n++) {
    if (!found.has(n)) missing.push(n)
  }
  return missing
}

function sectionNeedsVisualMedia(section, subject, data, textContent) {
  if (section === 'W1') {
    const hasInlineVisual = Boolean(data?.chartSvg || data?.diagramSvg || data?.imageUrl || data?.imageDataUrl || (Array.isArray(data?.images) && data.images.length > 0))
    return !hasInlineVisual
  }
  if (subject === 'listening' || subject === 'reading') {
    if (data?.requiresImage === true || data?.diagramRequired === true || data?.mapRequired === true) {
      const hasVisual = Boolean(data?.diagramSvg || data?.mapSvg || data?.imageUrl || data?.imageDataUrl || (Array.isArray(data?.images) && data.images.length > 0))
      return !hasVisual
    }
    if (section === 'L2' && /\b(map|plan|diagram|floor\s*plan)\b|地图|平面图/i.test(String(textContent || data?.transcript || ''))) {
      const hasVisual = Boolean(data?.diagramSvg || data?.mapSvg || data?.imageUrl || data?.imageDataUrl || (Array.isArray(data?.images) && data.images.length > 0))
      return !hasVisual
    }
  }
  return false
}

/**
 * Inspect a batch of local file descriptors (including whole-book folder imports)
 * BEFORE committing to local storage.
 *
 * @param {object[]} fileDescriptors
 * @param {Record<string, any>} [existingImports={}]
 */
export function inspectImportBatch(fileDescriptors = [], existingImports = {}) {
  const recognized = []
  const duplicates = []
  const missingQuestions = []
  const audioMatches = []
  const answerAnomalies = []
  const ocrReviewItems = []
  const missingImages = []
  const warnings = []

  const existingHashes = collectExistingHashes(existingImports)
  const batchHashes = new Map()
  const files = Array.isArray(fileDescriptors) ? fileDescriptors : []

  // First pass: classify, hash, detect duplicates, OCR-required PDFs, documents, audio, images
  const pendingDocuments = []
  const pendingAudios = []
  const pendingImages = []

  for (const file of files) {
    const classified = classifyImportFile(file)
    const contentHash = computeContentHash(getFileFingerprintPayload(file, classified.format, classified.parsedJson))

    if (classified.format === 'unknown') {
      warnings.push(`未识别的文件格式：${classified.sourcePath || classified.name}`)
      continue
    }

    if (classified.parseError) {
      warnings.push(`${classified.sourcePath || classified.name}：${classified.parseError}`)
      continue
    }

    if (existingHashes.has(contentHash)) {
      duplicates.push({
        fileName: classified.name,
        path: classified.sourcePath,
        contentHash,
        duplicateOf: existingHashes.get(contentHash),
        reason: '与已入库的本地文件内容哈希一致（自动去重跳过）',
      })
      continue
    }

    if (batchHashes.has(contentHash)) {
      duplicates.push({
        fileName: classified.name,
        path: classified.sourcePath,
        contentHash,
        duplicateOf: batchHashes.get(contentHash),
        reason: '与本批次内已有文件内容哈希一致（自动去重跳过）',
      })
      continue
    }

    batchHashes.set(contentHash, classified.sourcePath || classified.name)

    if (classified.isExcludedByPolicy) {
      warnings.push(`${classified.sourcePath || classified.name} 识别为 Cambridge ${classified.book}，按策略（剑15–20 默认排除）已跳过，不纳入 Tier S 导入。`)
      continue
    }

    if (classified.parsedJson && isSyntheticOrPlaceholderEntry(classified.parsedJson)) {
      warnings.push(`${classified.sourcePath || classified.name} 带有原创样板/占位标记，不会计入已核验真题数量。`)
    }

    if (classified.mediaKind === 'audio') {
      pendingAudios.push({ file, classified, contentHash })
    } else if (classified.mediaKind === 'image') {
      pendingImages.push({ file, classified, contentHash })
    } else {
      pendingDocuments.push({ file, classified, contentHash })
    }
  }

  const batchDocKeys = new Set()
  const batchImageKeys = new Set()

  for (const imgItem of pendingImages) {
    const { classified, contentHash, file } = imgItem
    const key = classified.sectionId || `${classified.testId || 'unknown'}-${classified.section || 'media'}`
    batchImageKeys.add(key)
    if (classified.testId && classified.section) {
      batchImageKeys.add(`${classified.testId}:${classified.section}`)
    }
    recognized.push({
      kind: 'image',
      fileName: classified.name,
      path: classified.sourcePath,
      format: classified.format,
      book: classified.book,
      test: classified.test,
      section: classified.section,
      subject: classified.subject,
      testId: classified.testId,
      sectionId: classified.sectionId,
      contentHash,
      size: file?.size ?? null,
      mimeType: file?.mimeType || file?.type || null,
      dataUrl: file?.dataUrl || null,
      verificationStatus: classified.testId && classified.section ? 'verified' : 'needs-review',
    })
  }

  for (const docItem of pendingDocuments) {
    const { file, classified, contentHash } = docItem
    const textContent = typeof file?.extractedText === 'string'
      ? file.extractedText
      : (typeof file?.text === 'string'
        ? file.text
        : (typeof file?.content === 'string' ? file.content : ''))

    // Check scanned / image-only PDF
    const isScannedPdf = classified.format === 'pdf' && (
      file?.isScannedPdf === true
      || textContent.trim().length < 40
    )

    if (isScannedPdf) {
      const ocrEntry = {
        kind: 'document',
        fileName: classified.name,
        path: classified.sourcePath,
        format: 'pdf',
        book: classified.book,
        test: classified.test,
        section: classified.section,
        subject: classified.subject,
        testId: classified.testId,
        sectionId: classified.sectionId,
        questionRange: classified.questionRange,
        contentHash,
        ocrReviewRequired: true,
        verificationStatus: 'ocr-review-required',
        reason: '检测到扫描版或纯图片 PDF（未提取到可校验文本），需人工 OCR 核对后方可转入已核验状态，系统不会自动编造或修正题目与答案。',
      }
      ocrReviewItems.push(ocrEntry)
      recognized.push(ocrEntry)
      warnings.push(`${classified.sourcePath || classified.name}：扫描版 PDF，已标记为待 OCR 人工复核。`)
      if (classified.sectionId) batchDocKeys.add(classified.sectionId)
      continue
    }

    // Expand multi-section JSON or process single section JSON/TXT/text-PDF
    const rawSections = Array.isArray(classified.parsedJson?.sections)
      ? classified.parsedJson.sections.map(sec => ({
        ...sec,
        book: sec.book ?? classified.book,
        test: sec.test ?? classified.test,
      }))
      : [{
        ...(classified.parsedJson || {}),
        book: classified.book,
        test: classified.test,
        section: classified.section,
        subject: classified.subject,
        questions: classified.parsedJson?.questions ?? parseQuestionsFromPlainText(textContent),
        passage: classified.parsedJson?.passage ?? (classified.subject === 'reading' ? textContent : undefined),
        transcript: classified.parsedJson?.transcript ?? (classified.subject === 'listening' ? textContent : undefined),
        prompt: classified.parsedJson?.prompt ?? (classified.subject === 'writing' ? textContent : undefined),
      }]

    for (const secData of rawSections) {
      const book = secData.book ?? classified.book
      const test = secData.test ?? classified.test
      const section = normalizeSectionCode(secData.section) || classified.section
      const subject = secData.subject || (section ? SECTION_SPEC_MAP[section]?.subject : classified.subject)
      const testId = book && test ? `c${book}-t${test}` : classified.testId
      const sectionId = testId && section ? `${testId}-${section.toLowerCase()}` : classified.sectionId
      const secHash = rawSections.length > 1 ? computeContentHash(secData) : contentHash
      const synthetic = isSyntheticOrPlaceholderEntry(secData) || isSyntheticOrPlaceholderEntry(classified.parsedJson)

      const questions = Array.isArray(secData.questions) ? secData.questions : []
      const qNums = questions.map(q => Number(q?.number)).filter(n => Number.isInteger(n))
      const questionRange = qNums.length > 0
        ? [Math.min(...qNums), Math.max(...qNums)]
        : classified.questionRange

      const missingNums = checkMissingQuestions(questions, section, subject, questionRange)
      if (missingNums.length > 0) {
        const expected = section && SECTION_SPEC_MAP[section]
          ? SECTION_SPEC_MAP[section].questionRange
          : [1, 40]
        missingQuestions.push({
          fileName: classified.name,
          path: classified.sourcePath,
          testId,
          section,
          expectedRange: expected,
          foundNumbers: [...new Set(qNums)].sort((a, b) => a - b),
          missingNumbers: missingNums,
        })
      }

      const secAnomalies = checkAnswerAnomalies(questions, {
        fileName: classified.name,
        path: classified.sourcePath,
        testId,
        section,
      })
      answerAnomalies.push(...secAnomalies)

      const hasExistingImage = Boolean(
        testId && section
        && Array.isArray(existingImports?.[testId]?.sections?.[section]?.images)
        && existingImports[testId].sections[section].images.length > 0,
      )
      const hasBatchImage = Boolean(
        (sectionId && batchImageKeys.has(sectionId))
        || (testId && section && batchImageKeys.has(`${testId}:${section}`)),
      )
      const needsImage = sectionNeedsVisualMedia(section, subject, secData, textContent) && !hasExistingImage && !hasBatchImage
      const secMissingMedia = []
      if (needsImage) {
        const mediaWarning = {
          fileName: classified.name,
          path: classified.sourcePath,
          testId,
          section,
          mediaType: section === 'W1' ? 'chart-image' : 'map-or-diagram-image',
          message: `${testId || classified.name} ${section || ''} 缺少配套图表/地图图片，可稍后通过补传媒体补充。`,
        }
        missingImages.push(mediaWarning)
        secMissingMedia.push(mediaWarning.mediaType)
        warnings.push(mediaWarning.message)
      }

      if (!testId || !section) {
        warnings.push(`${classified.sourcePath || classified.name} 未能完整识别 Book/Test/Section，已标为待人工确认。`)
      }

      const hasContent = subject === 'writing'
        ? Boolean(String(secData.prompt || textContent || '').trim())
        : questions.length > 0

      let verificationStatus = 'verified'
      if (synthetic) verificationStatus = 'sample'
      else if (!testId || !section || !hasContent || missingNums.length > 0 || secAnomalies.length > 0 || secMissingMedia.length > 0) {
        verificationStatus = 'needs-review'
      }

      if (sectionId) batchDocKeys.add(sectionId)
      recognized.push({
        kind: 'document',
        fileName: classified.name,
        path: classified.sourcePath,
        format: classified.format,
        book,
        test,
        section,
        subject,
        testId,
        sectionId,
        questionRange,
        contentHash: secHash,
        isSyntheticSample: synthetic,
        ocrReviewRequired: false,
        questions,
        verifiedQuestionCount: verificationStatus === 'verified' ? questions.length : 0,
        passage: secData.passage || null,
        transcript: secData.transcript || null,
        prompt: secData.prompt || null,
        chartSvg: secData.chartSvg || null,
        diagramSvg: secData.diagramSvg || null,
        missingQuestions: missingNums,
        answerAnomalies: secAnomalies,
        missingMedia: secMissingMedia,
        verificationStatus,
      })
    }
  }

  // Second pass: audio files matched against batch documents or existing imports
  for (const audioItem of pendingAudios) {
    const { file, classified, contentHash } = audioItem
    const validation = validateAudioTrackSpec({
      ...file,
      name: classified.name,
      webkitRelativePath: classified.sourcePath,
      section: file?.section || classified.section,
      audioGrade: file?.audioGrade,
    })

    const matchedInBatch = Boolean(classified.sectionId && batchDocKeys.has(classified.sectionId))
    const matchedInExisting = Boolean(
      classified.testId && classified.section
      && existingImports?.[classified.testId]?.sections?.[classified.section],
    )
    const matchedSection = matchedInBatch || matchedInExisting

    if (!matchedSection) {
      warnings.push(`音频 ${classified.sourcePath || classified.name} 尚未匹配到对应的听力文本/题目槽位（${classified.sectionId || '未识别位置'}）。`)
    }
    if (!validation.valid) {
      warnings.push(`音频 ${classified.sourcePath || classified.name} 校验未通过：${validation.errors.join('；')}`)
    } else if (!validation.eligibleForOfficialExam) {
      warnings.push(`音频 ${classified.sourcePath || classified.name} 分级为 ${validation.grade}（${validation.gradeInfo.label}）。`)
    }

    const matchRecord = {
      kind: 'audio',
      fileName: classified.name,
      path: classified.sourcePath,
      format: classified.format,
      book: classified.book,
      test: classified.test,
      section: validation.normalized?.section || classified.section,
      subject: 'listening',
      testId: classified.testId,
      sectionId: classified.sectionId,
      contentHash,
      grade: validation.grade,
      audioGrade: validation.grade,
      gradeLabel: validation.gradeInfo.label,
      eligibleForOfficialExam: validation.eligibleForOfficialExam,
      matchedSection,
      validation,
      verificationStatus: validation.valid && classified.testId && classified.section ? 'verified' : 'needs-review',
    }
    audioMatches.push(matchRecord)
    recognized.push(matchRecord)
  }

  const committableItems = recognized.filter(item =>
    item.testId
    && item.section
    && (item.kind !== 'audio' || item.validation?.valid),
  )

  return {
    recognized,
    duplicates,
    missingQuestions,
    audioMatches,
    answerAnomalies,
    ocrReviewItems,
    missingImages,
    canCommit: committableItems.length > 0,
    warnings: [...new Set(warnings)],
  }
}

function cloneImports(imports) {
  if (!imports || typeof imports !== 'object') return {}
  return JSON.parse(JSON.stringify(imports))
}

function recomputeSectionStatus(sectionEntry, sectionCode) {
  if (!sectionEntry || typeof sectionEntry !== 'object') return sectionEntry
  if (isSyntheticOrPlaceholderEntry(sectionEntry)) {
    sectionEntry.verificationStatus = 'sample'
    return sectionEntry
  }
  if (sectionEntry.ocrReviewRequired) {
    sectionEntry.verificationStatus = 'ocr-review-required'
    return sectionEntry
  }

  const spec = SECTION_SPEC_MAP[sectionCode]
  const hasContent = spec?.subject === 'writing'
    ? Boolean(String(sectionEntry.prompt || '').trim())
    : (Array.isArray(sectionEntry.questions) && sectionEntry.questions.length > 0)

  const hasImages = Array.isArray(sectionEntry.images) && sectionEntry.images.length > 0
  const hasInlineVisual = Boolean(sectionEntry.chartSvg || sectionEntry.diagramSvg)
  if ((hasImages || hasInlineVisual) && Array.isArray(sectionEntry.missingMedia)) {
    sectionEntry.missingMedia = sectionEntry.missingMedia.filter(m => m !== 'chart-image' && m !== 'map-or-diagram-image')
  }

  const hasIssues = (
    !sectionEntry.contentHash
    || !hasContent
    || (Array.isArray(sectionEntry.missingQuestions) && sectionEntry.missingQuestions.length > 0)
    || (Array.isArray(sectionEntry.answerAnomalies) && sectionEntry.answerAnomalies.length > 0)
    || (Array.isArray(sectionEntry.missingMedia) && sectionEntry.missingMedia.length > 0)
  )

  sectionEntry.verificationStatus = hasIssues ? 'needs-review' : 'verified'
  sectionEntry.verifiedQuestionCount = sectionEntry.verificationStatus === 'verified'
    ? (Array.isArray(sectionEntry.questions) ? sectionEntry.questions.length : 0)
    : 0
  return sectionEntry
}

/**
 * Commit an inspected batch into the local imports store without wiping existing
 * sections or media.
 *
 * @param {object} batchResult
 * @param {Record<string, any>} [existingImports={}]
 * @param {{ storage?: Storage, persist?: boolean, now?: number }} [options={}]
 */
export function commitImportBatch(batchResult, existingImports = {}, options = {}) {
  const nextImports = cloneImports(existingImports)
  const now = options.now ?? Date.now()
  let committedCount = 0
  let skippedCount = Array.isArray(batchResult?.duplicates) ? batchResult.duplicates.length : 0

  const items = Array.isArray(batchResult?.recognized) ? batchResult.recognized : []

  for (const item of items) {
    if (!item?.testId || !item?.section) {
      skippedCount += 1
      continue
    }
    if (item.kind === 'audio' && !item.validation?.valid) {
      skippedCount += 1
      continue
    }

    if (!nextImports[item.testId]) {
      nextImports[item.testId] = {
        testId: item.testId,
        book: item.book,
        test: item.test,
        tier: item.book === 21 ? 'optional' : 'S',
        isSyntheticSample: false,
        sections: {},
        updatedAt: now,
      }
    }

    const testRecord = nextImports[item.testId]
    const prevSection = testRecord.sections[item.section] || {
      id: `${item.testId}-${item.section.toLowerCase()}`,
      testId: item.testId,
      book: item.book,
      test: item.test,
      section: item.section,
      subject: item.subject || SECTION_SPEC_MAP[item.section]?.subject || null,
      images: [],
      audio: null,
      audioGrade: null,
      audioVerified: false,
    }

    if (item.kind === 'document') {
      testRecord.sections[item.section] = recomputeSectionStatus({
        ...prevSection,
        fileName: item.fileName,
        path: item.path,
        format: item.format,
        contentHash: item.contentHash,
        isSyntheticSample: Boolean(item.isSyntheticSample),
        ocrReviewRequired: Boolean(item.ocrReviewRequired),
        questions: item.questions ?? prevSection.questions ?? [],
        questionRange: item.questionRange ?? prevSection.questionRange ?? null,
        passage: item.passage ?? prevSection.passage ?? null,
        transcript: item.transcript ?? prevSection.transcript ?? null,
        prompt: item.prompt ?? prevSection.prompt ?? null,
        chartSvg: item.chartSvg ?? prevSection.chartSvg ?? null,
        diagramSvg: item.diagramSvg ?? prevSection.diagramSvg ?? null,
        missingQuestions: item.missingQuestions ?? [],
        answerAnomalies: item.answerAnomalies ?? [],
        missingMedia: item.missingMedia ?? [],
        importedAt: now,
      }, item.section)
      committedCount += 1
    } else if (item.kind === 'audio') {
      testRecord.sections[item.section] = recomputeSectionStatus({
        ...prevSection,
        audio: {
          fileName: item.fileName,
          path: item.path,
          format: item.format,
          contentHash: item.contentHash,
          grade: item.grade,
          eligibleForOfficialExam: item.eligibleForOfficialExam,
          durationSeconds: item.validation?.normalized?.durationSeconds ?? null,
        },
        audioHash: item.contentHash,
        audioGrade: item.grade,
        audioVerified: item.eligibleForOfficialExam,
        hasAudio: true,
        updatedAt: now,
      }, item.section)
      committedCount += 1
    } else if (item.kind === 'image') {
      const existingImgs = Array.isArray(prevSection.images) ? prevSection.images : []
      const alreadyHas = existingImgs.some(img => img.contentHash === item.contentHash)
      const nextImgs = alreadyHas ? existingImgs : [
        ...existingImgs,
        {
          name: item.fileName,
          path: item.path,
          contentHash: item.contentHash,
          mimeType: item.mimeType,
          size: item.size,
          dataUrl: item.dataUrl,
        },
      ]
      testRecord.sections[item.section] = recomputeSectionStatus({
        ...prevSection,
        images: nextImgs,
        updatedAt: now,
      }, item.section)
      committedCount += 1
    }

    testRecord.updatedAt = now
  }

  if (options.storage || options.persist) {
    saveCambridgeImports(nextImports, options.storage)
  }

  return {
    imports: nextImports,
    committedCount,
    skippedCount,
    summary: summarizeCambridgeInventory(CAMBRIDGE_11_14_CATALOG, nextImports),
  }
}

/**
 * Attach supplemental audio (`mp3`/`m4a`/`wav`) or chart/map images to an
 * already-imported test WITHOUT wiping existing sections or text.
 *
 * @param {object} importedTest
 * @param {object} mediaDescriptor
 */
export function attachSupplementMedia(importedTest, mediaDescriptor) {
  if (!importedTest || typeof importedTest !== 'object') {
    throw new Error('缺少目标已导入套题对象（importedTest）')
  }
  const classified = classifyImportFile(mediaDescriptor)
  const targetSection = normalizeSectionCode(mediaDescriptor?.section) || classified.section
  if (!targetSection || !SECTION_SPEC_MAP[targetSection]) {
    throw new Error('补传媒体需要指定有效的目标分区（如 L1–L4 或 W1）')
  }

  const nextTest = cloneImports(importedTest)
  if (!nextTest.sections || typeof nextTest.sections !== 'object') nextTest.sections = {}

  const prevSection = nextTest.sections[targetSection] || {
    id: `${nextTest.testId || `c${nextTest.book}-t${nextTest.test}`}-${targetSection.toLowerCase()}`,
    testId: nextTest.testId || `c${nextTest.book}-t${nextTest.test}`,
    book: nextTest.book,
    test: nextTest.test,
    section: targetSection,
    subject: SECTION_SPEC_MAP[targetSection].subject,
    images: [],
    audio: null,
    audioGrade: null,
    audioVerified: false,
  }

  const contentHash = computeContentHash(getFileFingerprintPayload(mediaDescriptor, classified.format, null))

  if (classified.mediaKind === 'audio') {
    const validation = validateAudioTrackSpec({
      ...mediaDescriptor,
      section: targetSection,
    })
    if (!validation.valid) {
      throw new Error(`补传音频校验失败：${validation.errors.join('；')}`)
    }
    nextTest.sections[targetSection] = recomputeSectionStatus({
      ...prevSection,
      audio: {
        fileName: classified.name,
        path: classified.sourcePath,
        format: classified.format,
        contentHash,
        grade: validation.grade,
        eligibleForOfficialExam: validation.eligibleForOfficialExam,
        durationSeconds: validation.normalized?.durationSeconds ?? null,
      },
      audioHash: contentHash,
      audioGrade: validation.grade,
      audioVerified: validation.eligibleForOfficialExam,
      hasAudio: true,
      updatedAt: Date.now(),
    }, targetSection)
  } else if (classified.mediaKind === 'image') {
    const existingImgs = Array.isArray(prevSection.images) ? prevSection.images : []
    const nextImgs = existingImgs.some(img => img.contentHash === contentHash)
      ? existingImgs
      : [
        ...existingImgs,
        {
          name: classified.name,
          path: classified.sourcePath,
          contentHash,
          mimeType: mediaDescriptor?.mimeType || mediaDescriptor?.type || null,
          size: mediaDescriptor?.size ?? null,
          dataUrl: mediaDescriptor?.dataUrl || null,
        },
      ]
    nextTest.sections[targetSection] = recomputeSectionStatus({
      ...prevSection,
      images: nextImgs,
      updatedAt: Date.now(),
    }, targetSection)
  } else {
    throw new Error(`补传媒体仅支持音频（mp3/m4a/wav）或图片，收到：${classified.format}`)
  }

  nextTest.updatedAt = Date.now()
  return nextTest
}

function resolveStorage(storage) {
  if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
    return storage
  }
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage
    }
  } catch {
    return null
  }
  return null
}

/**
 * Load locally persisted Cambridge imports.
 * @param {Storage} [storage]
 * @returns {Record<string, any>}
 */
export function loadCambridgeImports(storage) {
  const store = resolveStorage(storage)
  if (!store) return {}
  try {
    const raw = store.getItem(CAMBRIDGE_IMPORTS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * Persist Cambridge imports locally.
 * @param {Record<string, any>} imports
 * @param {Storage} [storage]
 * @returns {boolean}
 */
export function saveCambridgeImports(imports, storage) {
  const store = resolveStorage(storage)
  if (!store) return false
  try {
    store.setItem(CAMBRIDGE_IMPORTS_STORAGE_KEY, JSON.stringify(imports || {}))
    return true
  } catch {
    return false
  }
}

/**
 * Convert browser File objects (from `<input type="file">`) into descriptors ready
 * for `inspectImportBatch` or `attachSupplementMedia`.
 * @param {FileList|File[]} fileList
 * @returns {Promise<object[]>}
 */
export async function readBrowserFilesToDescriptors(fileList) {
  const files = Array.from(fileList || [])
  const results = []
  for (const file of files) {
    const format = detectFormat(file)
    const descriptor = {
      name: file.name,
      webkitRelativePath: file.webkitRelativePath || '',
      type: file.type || '',
      mimeType: file.type || '',
      size: file.size ?? 0,
    }
    if (format === 'json' || format === 'txt') {
      descriptor.content = typeof file.text === 'function' ? await file.text() : ''
    } else if (format === 'pdf') {
      const rawText = typeof file.text === 'function' ? await file.text() : ''
      // Plain text extraction heuristic: if raw PDF bytes contain readable question text without binary stream-only noise
      const printable = rawText.replace(/[^\x20-\x7E\u4E00-\u9FFF\r\n]/g, ' ').replace(/\s+/g, ' ').trim()
      const looksLikeBinaryPdf = rawText.startsWith('%PDF-') && !/\b(Question|Passage|TRUE|FALSE|NOT GIVEN)\b/i.test(printable)
      descriptor.isScannedPdf = looksLikeBinaryPdf || printable.length < 40
      descriptor.extractedText = descriptor.isScannedPdf ? '' : printable
    } else if (AUDIO_FORMATS.has(format)) {
      descriptor.durationSeconds = Number(file.durationSeconds || file.duration || 360)
      if (file.audioGrade) descriptor.audioGrade = file.audioGrade
      if (file.voiceMeta) descriptor.voiceMeta = file.voiceMeta
    }
    results.push(descriptor)
  }
  return results
}

/**
 * Convert an imported local Cambridge test record into an `ExamWorkspace`-compatible
 * exam bundle, preserving authentic Tier S / optional provenance and audio grades.
 * Returns `null` if no launchable section content exists.
 *
 * @param {object} importedTest
 * @returns {object|null}
 */
export function buildExamBundleFromImportedTest(importedTest) {
  if (!importedTest || typeof importedTest !== 'object' || !importedTest.sections) return null
  const secs = importedTest.sections

  const readingParts = ['R1', 'R2', 'R3']
    .map((code, idx) => {
      const s = secs[code]
      if (!s || (!s.passage && (!Array.isArray(s.questions) || s.questions.length === 0))) return null
      return {
        partNumber: idx + 1,
        section: code,
        title: s.title || `Passage ${idx + 1}`,
        passage: typeof s.passage === 'string' ? s.passage : '',
        questions: Array.isArray(s.questions) ? s.questions : [],
      }
    })
    .filter(Boolean)

  const listeningParts = ['L1', 'L2', 'L3', 'L4']
    .map((code, idx) => {
      const s = secs[code]
      if (!s || (!s.transcript && !s.audio && (!Array.isArray(s.questions) || s.questions.length === 0))) return null
      const imgUrl = Array.isArray(s.images) && s.images[0]?.dataUrl ? s.images[0].dataUrl : ''
      return {
        partNumber: idx + 1,
        section: code,
        title: s.title || `Part ${idx + 1}`,
        audioUrl: s.audio?.url || s.audio?.dataUrl || '',
        audioGrade: s.audioGrade || s.audio?.grade || null,
        transcript: typeof s.transcript === 'string' ? s.transcript : '',
        diagramSvg: s.diagramSvg || '',
        imageUrl: imgUrl,
        questions: Array.isArray(s.questions) ? s.questions : [],
      }
    })
    .filter(Boolean)

  const writingTasks = ['W1', 'W2']
    .map((code, idx) => {
      const s = secs[code]
      if (!s || !s.prompt) return null
      const imgUrl = Array.isArray(s.images) && s.images[0]?.dataUrl ? s.images[0].dataUrl : ''
      return {
        taskNumber: idx + 1,
        section: code,
        title: s.title || `Task ${idx + 1}`,
        prompt: String(s.prompt),
        minWords: idx === 0 ? 150 : 250,
        chartSvg: s.chartSvg || '',
        imageUrl: imgUrl,
      }
    })
    .filter(Boolean)

  if (readingParts.length === 0 && listeningParts.length === 0 && writingTasks.length === 0) {
    return null
  }

  const audioGrades = listeningParts.map(p => p.audioGrade).filter(Boolean)
  const audioGrade = audioGrades.includes('C') ? 'C' : audioGrades.includes('B') ? 'B' : (audioGrades[0] || null)
  const hasFull = readingParts.length > 0 && listeningParts.length > 0 && writingTasks.length > 0

  return {
    id: importedTest.testId || `c${importedTest.book}-t${importedTest.test}`,
    title: `Cambridge IELTS ${importedTest.book} Academic · Test ${importedTest.test}`,
    subtitle: '本地授权导入真题',
    source: `Cambridge IELTS ${importedTest.book} Academic`,
    tier: importedTest.tier || 'S',
    qualityStatus: importedTest.status === 'verified' ? 'verified' : 'imported-partial',
    isSyntheticSample: false,
    audioGrade,
    availableScopes: [
      ...(hasFull ? ['full'] : []),
      ...(readingParts.length > 0 ? ['reading'] : []),
      ...(listeningParts.length > 0 ? ['listening'] : []),
      ...(writingTasks.length > 0 ? ['writing'] : []),
    ],
    reading: { parts: readingParts },
    listening: { parts: listeningParts },
    writing: { tasks: writingTasks },
  }
}
