// 本地内置整卷注册表（仅构建时存在）。
//
// 私有试卷 JSON 放在本目录 `private-papers/*.json`（已加入 .gitignore，
// 绝不进入 tracked sources）；配套音频放在 `public/ielts-exam/<id>/partN.mp3`
// 等固定资产目录（同样 gitignore），由 Listening 按相对 base 解析。
// 本模块只 eager glob JSON，不 glob/import 音频。
//
// 对外接口（团队约定）：
// - BUNDLED_PAPERS：通过独立纯校验的内置卷对象数组（按书号降序、同一本书
//   按测试号升序排序，精选听读 j01–j20 置于其后，mlp 卷置于最后）；
// - UNIT_PAPERS：按篇练习（kind:'unit'）对象数组，不进入 BUNDLED_PAPERS、
//   不计入整卷计数与即时菜单，仅供按篇打开时经 getBundledPaper(id) 解析；
// - getBundledPaper(id)：返回同一对象引用（整卷、精选听读与按篇均可），
//   找不到返回 null；
// - isBundledPaper(exam)：精确对象身份校验，伪造的同 id 导入对象一律 false。
// 本模块不声称任何卷已核验质量，只做结构/安全保守校验。

const CAMBRIDGE_ID_RE = /^c(\d{1,2})-t(\d{1,2})$/
const MLP_ID_RE = /^mlp\d+$/
const PAIRED_ID_RE = /^j(0[1-9]|1\d|20)$/
const UNIT_ID_RE = /^p[0-9a-f]{12}$/
const ORIGIN_LABELS = new Set(['官方公开样题', '第三方整理'])
const PAIRED_ORIGIN_LABEL = '精选听读'
const UNIT_ORIGIN_LABEL = '按篇练习'
const FIGURE_URL_RE = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/
const SOURCE_META_FIELDS = ['sourceId', 'sourceTitle', 'originalTitle', 'titleCn', 'topic', 'qualityType']
const CHOICE_TYPES = new Set([
  'mcq',
  'mcq-multi',
  'multiple-choice',
  'single-choice',
  'multiple-answers',
  'multi-select',
  'choose-two',
  'matching',
])

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isPlaceholderText(value) {
  if (typeof value !== 'string') return true
  const text = value.trim().replace(/\s+/g, ' ').toLowerCase()
  if (text === '') return true
  if (/^(todo|tbd|tbc|placeholder|lorem ipsum|dummy text|sample text|coming soon)\b/.test(text)) return true
  if (/^to be (added|written|completed|determined)\b/.test(text)) return true
  if (text.includes('lorem ipsum')) return true
  if (/^(n\/a|na|none|unknown|xxx+|x{3,}|[.。…\-—?？!！]{2,})$/.test(text)) return true
  return false
}

function isUsableText(value, minLength = 1) {
  return typeof value === 'string' && value.trim().length >= minLength && !isPlaceholderText(value)
}

function parseExamId(id) {
  if (typeof id !== 'string') return null
  const cambridge = id.match(CAMBRIDGE_ID_RE)
  if (cambridge) return { kind: 'cambridge', book: Number(cambridge[1]), test: Number(cambridge[2]) }
  if (MLP_ID_RE.test(id)) return { kind: 'mlp' }
  const paired = id.match(PAIRED_ID_RE)
  if (paired) return { kind: 'paired', number: Number(paired[1]) }
  if (UNIT_ID_RE.test(id)) return { kind: 'unit' }
  return null
}

function keyAlternatives(key) {
  if (typeof key !== 'string') return []
  return key.split(/[/／]/).map((part) => part.trim()).filter(Boolean)
}

// Unicode 罗马数字 Ⅰ–Ⅻ / ⅰ–ⅻ（社区匹配题选项常用）；仅作键规范化对照，
// 不把普通 ASCII 字母误当罗马数字（键已规范为普通字母时保持原样）。
const UNICODE_ROMAN_VALUES = new Map([
  ['Ⅰ', 1], ['Ⅱ', 2], ['Ⅲ', 3], ['Ⅳ', 4], ['Ⅴ', 5], ['Ⅵ', 6],
  ['Ⅶ', 7], ['Ⅷ', 8], ['Ⅸ', 9], ['Ⅹ', 10], ['Ⅺ', 11], ['Ⅻ', 12],
  ['ⅰ', 1], ['ⅱ', 2], ['ⅲ', 3], ['ⅳ', 4], ['ⅴ', 5], ['ⅵ', 6],
  ['ⅶ', 7], ['ⅷ', 8], ['ⅸ', 9], ['ⅹ', 10], ['ⅺ', 11], ['ⅻ', 12],
])

const ASCII_ROMAN_RE = /^(m{0,3})(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/

function asciiRomanValue(token) {
  const t = String(token ?? '').toLowerCase()
  if (!t || !/^[ivxlcdm]+$/.test(t) || !ASCII_ROMAN_RE.test(t)) return null
  const values = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }
  let total = 0
  for (let i = 0; i < t.length; i += 1) {
    const cur = values[t[i]]
    const next = i + 1 < t.length ? values[t[i + 1]] : 0
    total += cur < next ? -cur : cur
  }
  return total >= 1 && total <= 26 ? total : null
}

// 把单个选择键对照项规范为普通字母序列：
// 中文标点（、，。；：等）视为分隔符；Unicode 罗马数字单字符转为对应
// 字母；ASCII 罗马词（如 iv）仅在「单项键」语境下由调用方转换。
function choiceKeyLetters(part) {
  const text = String(part ?? '')
    .replace(/[、，。；：·・]/g, ' ')
    .trim()
  if (!text) return null
  const unicodeRoman = UNICODE_ROMAN_VALUES.get(text)
  if (unicodeRoman != null) return [String.fromCharCode(64 + unicodeRoman)]
  if (/^[A-Za-z]$/.test(text)) return [text.toUpperCase()]
  const roman = asciiRomanValue(text)
  if (roman != null && /^(?:i{1,3}|iv|v|vi{0,3}|ix|x|xi{0,3})$/.test(text.toLowerCase())) {
    return [String.fromCharCode(64 + roman)]
  }
  if (/^[A-Za-z]+$/.test(text) && text.length >= 2 && !/[0-9]/.test(text)) {
    // 多选连写形式（如 AC）；纯单词形多选键在多选校验中另行排除。
    return text.toUpperCase().split('')
  }
  return null
}

// 多选键解析：中文标点作分隔符，Unicode 罗马数字逐字转为字母，
// 其余按普通字母处理（键已规范为普通字母，故 ASCII 罗马不作转换，以免
// 把 I/V/X 等正常选项字母误读）。
function parseMultiChoiceLetters(part) {
  const tokens = String(part ?? '')
    .replace(/[、，。；：·・]/g, ' ')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
  if (tokens.length === 0) return null
  const letters = []
  for (const token of tokens) {
    if (token.split('').every((ch) => UNICODE_ROMAN_VALUES.has(ch))) {
      for (const ch of token) letters.push(String.fromCharCode(64 + UNICODE_ROMAN_VALUES.get(ch)))
    } else if (/^[A-Za-z]+$/.test(token)) {
      letters.push(...token.toUpperCase().split(''))
    } else {
      return null
    }
  }
  return letters
}

function isValidSingleChoiceAlt(alt) {
  const text = String(alt ?? '').trim()
  if (!text) return false
  if (/^[A-Za-z](?:[.)\s].*)?$/.test(text)) return true
  if (/^[A-Za-z]\s*[、，。；：].*/.test(text)) return true
  const firstToken = text.replace(/[、，。；：·・]/g, ' ').split(/[\s.)]+/).filter(Boolean)[0] ?? ''
  if (firstToken.length === 1 && UNICODE_ROMAN_VALUES.has(firstToken)) return true
  const letters = choiceKeyLetters(firstToken)
  return Boolean(letters && letters.length === 1)
}

function normalizeKeyPart(part) {
  const mapped = String(part ?? '')
    .split('')
    .map((ch) => (UNICODE_ROMAN_VALUES.has(ch) ? String.fromCharCode(64 + UNICODE_ROMAN_VALUES.get(ch)) : ch))
    .join('')
  return mapped
    .replace(/[、，。；：·・]/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(?<![0-9,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![0-9,])/g, (m) => m.replace(/,/g, ''))
}

function isChoiceType(type) {
  const t = String(type ?? '').toLowerCase().trim()
  return CHOICE_TYPES.has(t) || t.startsWith('matching') || t.startsWith('multiple') || t.startsWith('single-')
}

function svgLooksUnsafe(svg) {
  if (typeof svg !== 'string') return true
  // xmlns 命名空间声明不是外链资源，先剥除再检查（与导入器口径一致）。
  const body = svg.replace(/\sxmlns(?::[A-Za-z]+)?\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
  if (/https?:\/\//i.test(body)) return true
  if (/<script[\s>]/i.test(svg) || /<foreignObject[\s>]/i.test(svg)) return true
  if (/\son[a-z]+\s*=/i.test(svg)) return true
  if (/javascript:/i.test(svg)) return true
  if (/url\(\s*['"]?\s*(?!#)/i.test(svg)) return true
  return false
}

function checkOptionalTitle(value, label, errors) {
  if (value == null) return
  if (!isUsableText(value, 1)) errors.push(`${label}：标题为空或为占位文本。`)
}

function checkVisualField(owner, field, label, errors) {
  const value = owner?.[field]
  if (value == null || value === '') return
  if (typeof value !== 'string' || svgLooksUnsafe(value)) {
    errors.push(`${label}：${field} 包含外链或不安全标记。`)
  }
}

function isValidFigureUrl(value) {
  if (typeof value !== 'string') return false
  const match = value.trim().match(FIGURE_URL_RE)
  if (!match) return false
  const [, mime, payload] = match
  if (payload.length % 4 !== 0) return false
  // 校验魔数与 base64 规范形态：禁止把文本/SVG/脚本伪装成位图数据。
  let bytes = null
  try {
    if (typeof atob === 'function' && typeof btoa === 'function') {
      const binary = atob(payload)
      if (btoa(binary) !== payload) return false
      bytes = Array.from(binary.slice(0, 8), (ch) => ch.charCodeAt(0))
    }
  } catch {
    return false
  }
  if (bytes) {
    if (mime === 'png') {
      const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
      if (bytes.length < 8 || signature.some((byte, i) => bytes[i] !== byte)) return false
    } else if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      return false
    }
    return true
  }
  // 无 atob 环境：按规范 base64 前缀校验魔数。
  return mime === 'png' ? payload.startsWith('iVBORw0KGgo') : payload.startsWith('/9j/')
}

function checkSourceMetaFields(owner, label, errors) {
  for (const field of SOURCE_META_FIELDS) {
    const value = owner?.[field]
    if (value == null) continue
    if (field === 'sourceId' && typeof value === 'number') {
      if (!Number.isFinite(value)) errors.push(`${label}：${field} 必须为非空字符串或数字。`)
    } else if (!isUsableText(value, 1)) {
      errors.push(`${label}：${field} 必须为非空字符串。`)
    }
  }
}

function validateQuestion(question, label, expectedNumber, usedIds, errors) {
  if (!isRecord(question)) {
    errors.push(`${label}：题目不是对象。`)
    return
  }
  const number = question.number
  if (!Number.isInteger(number) || number !== expectedNumber) {
    errors.push(`${label}：题号应为 ${expectedNumber}，实际为 ${Number.isInteger(number) ? number : '缺失'}。`)
  }
  const id = typeof question.id === 'string' ? question.id.trim() : ''
  if (!id || isPlaceholderText(id)) {
    errors.push(`${label}：缺少非空题目 id。`)
  } else if (usedIds.has(id)) {
    errors.push(`${label}：题目 id「${id}」重复，全卷必须唯一。`)
  } else {
    usedIds.add(id)
  }
  const type = typeof question.type === 'string' ? question.type.trim().toLowerCase() : ''
  if (!type || isPlaceholderText(type)) {
    errors.push(`${label}：缺少题型（type）。`)
  }
  if (!isUsableText(question.prompt, 1)) {
    errors.push(`${label}：缺少题干（prompt 不能为空或占位）。`)
  }
  if (question.instruction != null && typeof question.instruction !== 'string') {
    errors.push(`${label}：instruction 必须为字符串。`)
  }
  // 答案键：必须为非空字符串，"/" 替选每一项都不得为空或占位。
  const rawParts = typeof question.key === 'string' ? question.key.split('/') : []
  const alternatives = keyAlternatives(question.key)
  if (
    typeof question.key !== 'string'
    || alternatives.length === 0
    || alternatives.length !== rawParts.filter((p) => p.trim() !== '').length
    || alternatives.some((alt) => isPlaceholderText(alt))
  ) {
    errors.push(`${label}：答案 key 必须为非空 "/" 字符串且每一替选项非空。`)
  } else if (type === 'tfng') {
    if (!alternatives.every((alt) => /^(TRUE|FALSE|NOT GIVEN)$/i.test(alt.trim()))) {
      errors.push(`${label}：tfng 答案 key 必须为 TRUE/FALSE/NOT GIVEN。`)
    }
  } else if (type === 'ynng') {
    if (!alternatives.every((alt) => /^(YES|NO|NOT GIVEN)$/i.test(alt.trim()))) {
      errors.push(`${label}：ynng 答案 key 必须为 YES/NO/NOT GIVEN。`)
    }
  } else if (type === 'mcq' || type === 'multiple-choice' || type === 'single-choice' || type.startsWith('matching')) {
    // 键已规范为普通字母；同时容忍选项风格的罗马数字/中文标点写法。
    if (!alternatives.every((alt) => isValidSingleChoiceAlt(alt))) {
      errors.push(`${label}：mcq 答案 key 应为单个选项字母。`)
    }
  } else if (type === 'mcq-multi' || type === 'multiple-answers' || type === 'multi-select' || type === 'choose-two' || type === 'multi') {
    const ok = alternatives.every((alt) => {
      const letters = parseMultiChoiceLetters(alt)
      return Boolean(letters && letters.length >= 2 && new Set(letters).size === letters.length)
    })
    if (!ok) errors.push(`${label}：mcq-multi 答案 key 应为至少两个互不重复的选项字母。`)
  }
  if (isChoiceType(type)) {
    const options = question.options
    const usable = Array.isArray(options) && options.length >= 2 && options.every((opt) => {
      if (typeof opt === 'string') return isUsableText(opt, 1)
      if (isRecord(opt)) return isUsableText(opt.text ?? opt.label ?? opt.value, 1)
      return false
    })
    if (!usable) errors.push(`${label}：选择/配对题需要至少 2 个非空选项（options）。`)
  } else if (question.options != null) {
    if (!Array.isArray(question.options) || question.options.some((opt) => opt != null && opt !== '' && !isUsableText(typeof opt === 'string' ? opt : opt?.text ?? opt?.label ?? opt?.value, 1))) {
      errors.push(`${label}：options 必须为非空字符串数组。`)
    }
  }
  if (question.figureUrl != null && question.figureUrl !== '') {
    if (!isValidFigureUrl(question.figureUrl)) {
      errors.push(`${label}：figureUrl 只接受魔数与声明类型一致的 data:image/png 或 data:image/jpeg 数据。`)
    }
  }
  if (question.answerGroup != null) {
    if (typeof question.answerGroup !== 'string' || !question.answerGroup.trim() || isPlaceholderText(question.answerGroup)) {
      errors.push(`${label}：answerGroup 必须为非空字符串。`)
    }
  }
  checkVisualField(question, 'diagramSvg', label, errors)
}

function validateAnswerGroups(questions, label, errors) {
  const groups = new Map()
  for (const q of questions) {
    if (typeof q?.answerGroup !== 'string' || !q.answerGroup.trim()) continue
    const key = q.answerGroup.trim()
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(q)
  }
  for (const [group, members] of groups) {
    if (members.length !== 2) {
      errors.push(`${label}：answerGroup「${group}」必须恰好对应 2 道题（either-order pair），实际为 ${members.length} 道。`)
      continue
    }
    const seen = new Set()
    let overlap = false
    for (const member of members) {
      for (const alt of keyAlternatives(member.key)) {
        const normalized = normalizeKeyPart(alt)
        if (seen.has(normalized)) overlap = true
        seen.add(normalized)
      }
    }
    if (overlap) errors.push(`${label}：answerGroup「${group}」的两题答案键必须互不相同（含 "/" 替选）。`)
  }
}

function validateQuestionList(questions, label, expectedFrom, usedIds, errors, { checkGroups = true } = {}) {
  questions.forEach((q, index) => {
    validateQuestion(q, `${label} 第 ${expectedFrom + index} 题`, expectedFrom + index, usedIds, errors)
  })
  if (checkGroups) validateAnswerGroups(questions, label, errors)
}

function validateAudioManifest(exam, id, expectedPartCount, errors) {
  // 音频清单：reviewSeconds 固定 120；每段 file 必须精确为 <id>/partN.mp3|m4a。
  const manifest = exam.audioManifest
  if (!isRecord(manifest)) {
    errors.push('audioManifest 必须为对象。')
    return
  }
  if (manifest.reviewSeconds !== 120) errors.push('audioManifest.reviewSeconds 必须为 120。')
  const mParts = manifest.parts
  if (!Array.isArray(mParts) || mParts.length !== expectedPartCount) {
    errors.push(`audioManifest.parts 必须恰好包含 ${expectedPartCount} 段音频。`)
    return
  }
  const seenParts = new Set()
  mParts.forEach((entry, index) => {
    if (!isRecord(entry)) {
      errors.push(`audioManifest 第 ${index + 1} 段不是对象。`)
      return
    }
    const part = entry.part
    if (!Number.isInteger(part) || part < 1 || part > expectedPartCount || seenParts.has(part)) {
      errors.push(`audioManifest 第 ${index + 1} 段：part 必须为 1–${expectedPartCount} 且互不重复。`)
      return
    }
    seenParts.add(part)
    const expectedMp3 = `${id}/part${part}.mp3`
    const expectedM4a = `${id}/part${part}.m4a`
    if (entry.file !== expectedMp3 && entry.file !== expectedM4a) {
      errors.push(`audioManifest Part ${part}：file 必须精确为 ${expectedMp3}（或 .m4a）。`)
    }
    if (typeof entry.durationSec !== 'number' || !Number.isFinite(entry.durationSec) || entry.durationSec <= 0) {
      errors.push(`audioManifest Part ${part}：durationSec 必须为正数。`)
    }
  })
  if (seenParts.size !== expectedPartCount) errors.push(`audioManifest.parts 必须覆盖 Part 1–${expectedPartCount}。`)
}

function validateListeningSection(exam, id, usedIds, errors, { unit = false } = {}) {
  // 整卷/精选听读：恰好 4 部分 × 10 题；按篇听力：1 部分 × 10 题，题号 1..10。
  const expectedParts = unit ? 1 : 4
  const expectedTotal = unit ? 10 : 40
  const listening = exam.listening
  if (!isRecord(listening) || !Array.isArray(listening.parts)) {
    errors.push(`listening.parts 必须为数组（${expectedParts} 部分 × 10 题）。`)
    return
  }
  if (listening.totalQuestions !== expectedTotal) errors.push(`listening.totalQuestions 必须为 ${expectedTotal}。`)
  if (listening.parts.length !== expectedParts) errors.push(`listening.parts 必须恰好包含 ${expectedParts} 个部分，实际为 ${listening.parts.length} 个。`)
  const flat = []
  listening.parts.forEach((part, index) => {
    const label = `听力 Part ${index + 1}`
    if (!isRecord(part)) {
      errors.push(`${label} 不是对象。`)
      return
    }
    const expectedPart = unit ? 1 : index + 1
    if (part.part !== expectedPart) errors.push(`${label}：part 必须为 ${expectedPart}。`)
    if (unit && part.originalPart != null && (!Number.isInteger(part.originalPart) || part.originalPart < 1 || part.originalPart > 4)) {
      errors.push(`${label}：originalPart 必须为 1–4。`)
    }
    checkOptionalTitle(part.title, label, errors)
    checkSourceMetaFields(part, label, errors)
    checkVisualField(part, 'diagramSvg', label, errors)
    checkVisualField(part, 'mapSvg', label, errors)
    if (part.audioUrl != null && part.audioUrl !== '') {
      const expectedMp3 = `${id}/part${expectedPart}.mp3`
      const expectedM4a = `${id}/part${expectedPart}.m4a`
      if (part.audioUrl !== expectedMp3 && part.audioUrl !== expectedM4a) {
        errors.push(`${label}：audioUrl 不安全或与内置音频路径不符。`)
      }
    }
    const questions = Array.isArray(part.questions) ? part.questions : []
    if (questions.length !== 10) errors.push(`${label}：必须恰好包含 10 道题，实际为 ${questions.length} 道。`)
    flat.push(...questions)
  })
  validateQuestionList(flat, '听力', 1, usedIds, errors)
}

function validateReadingSection(exam, usedIds, errors, { unit = false } = {}) {
  // 整卷/精选听读：恰好 3 篇共 40 题；按篇阅读：1 篇 12/13/14 题，题号 1..n。
  const reading = exam.reading
  if (!isRecord(reading) || !Array.isArray(reading.passages)) {
    errors.push(unit ? 'reading.passages 必须为数组（1 篇 12–14 题）。' : 'reading.passages 必须为数组（3 篇共 40 题）。')
    return
  }
  const unitTotalValid = [12, 13, 14].includes(reading.totalQuestions)
  if (unit) {
    if (!unitTotalValid) errors.push('reading.totalQuestions 必须为 12、13 或 14。')
    if (reading.passages.length !== 1) errors.push(`reading.passages 必须恰好包含 1 篇，实际为 ${reading.passages.length} 篇。`)
  } else {
    if (reading.totalQuestions !== 40) errors.push('reading.totalQuestions 必须为 40。')
    if (reading.passages.length !== 3) errors.push(`reading.passages 必须恰好包含 3 篇，实际为 ${reading.passages.length} 篇。`)
  }
  const flat = []
  let nextNumber = 1
  reading.passages.forEach((passage, index) => {
    const label = `阅读 Passage ${index + 1}`
    if (!isRecord(passage)) {
      errors.push(`${label} 不是对象。`)
      return
    }
    const expectedPart = unit ? 1 : index + 1
    if (passage.part !== expectedPart) errors.push(`${label}：part 必须为 ${expectedPart}。`)
    if (unit && passage.originalPart != null && (!Number.isInteger(passage.originalPart) || passage.originalPart < 1 || passage.originalPart > 3)) {
      errors.push(`${label}：originalPart 必须为 1–3。`)
    }
    checkOptionalTitle(passage.title, label, errors)
    checkSourceMetaFields(passage, label, errors)
    if (!isUsableText(passage.passage, 40)) errors.push(`${label}：缺少文章正文（passage 不能为空、占位或过短）。`)
    const questions = Array.isArray(passage.questions) ? passage.questions : []
    if (questions.length === 0) errors.push(`${label}：必须包含题目。`)
    validateQuestionList(questions, label, nextNumber, usedIds, errors, { checkGroups: false })
    nextNumber += questions.length
    flat.push(...questions)
  })
  if (unit) {
    if (reading.passages.length === 1 && unitTotalValid && flat.length !== reading.totalQuestions) {
      errors.push(`阅读题必须共 ${reading.totalQuestions} 道，实际为 ${flat.length} 道。`)
    }
  } else if (reading.passages.length === 3 && flat.length !== 40) {
    errors.push(`阅读题必须共 40 道，实际为 ${flat.length} 道。`)
  }
  validateAnswerGroups(flat, unit ? '阅读' : '阅读（跨篇）', errors)
}

function validateWritingSection(exam, usedIds, errors) {
  // 写作：两道任务必须同时存在且题干非空。
  const writing = exam.writing
  if (!isRecord(writing)) {
    errors.push('writing 必须同时包含 task1 与 task2。')
    return
  }
  for (const [field, taskNumber] of [['task1', 1], ['task2', 2]]) {
    const task = writing[field]
    const label = `writing.${field}`
    if (!isRecord(task)) {
      errors.push(`${label} 缺失：完整卷必须同时包含 Task 1 与 Task 2。`)
      continue
    }
    if (task.taskNumber != null && task.taskNumber !== taskNumber) {
      errors.push(`${label}：taskNumber 必须为 ${taskNumber}。`)
    }
    checkOptionalTitle(task.title, label, errors)
    if (!isUsableText(task.prompt, 20)) errors.push(`${label}：缺少题干（prompt 不能为空、占位或过短）。`)
    checkVisualField(task, 'chartSvg', label, errors)
    checkVisualField(task, 'diagramSvg', label, errors)
    if (task.id != null) {
      const wid = typeof task.id === 'string' ? task.id.trim() : ''
      if (!wid || isPlaceholderText(wid)) {
        errors.push(`${label}：id 必须为非空字符串。`)
      } else if (usedIds.has(wid)) {
        errors.push(`${label}：id「${wid}」与其它题目重复，全卷必须唯一。`)
      } else {
        usedIds.add(wid)
      }
    }
  }
}

/**
 * 保守纯校验：返回错误字符串数组（空数组 = 通过）。
 * 三种形态共用同一入口，按 kind 分流并拒绝含糊的额外数据：
 * - 整卷（无 kind 或 kind:'full'/'cambridge'/'mlp'）：id 为 c<书>-t<测> 或
 *   mlp<数字>，听力 4×10、阅读 3 篇共 40 题、写作两任务齐全；
 * - 精选听读（kind:'paired'，id j01–j20）：听力 4×10、阅读 3 篇共 40 题，
 *   无写作，音频清单恰好 4 段；
 * - 按篇练习（kind:'unit'，id p+12 位小写 hex）：section 只能为 listening
 *   或 reading 且恰好只带该一个 section，只带该 section 的时长；
 *   按篇听力 1 部分 10 题带 1 段音频，按篇阅读 1 篇 12–14 题且无音频清单。
 * 同时拒绝缺失/不安全资产路径、错误长度、缺失题干/答案键、重复 id/题号/段号、
 * 空占位文本，以及与形态不符的 listening/reading/writing 组合与时长键。
 */
export function validateBundledPaper(exam) {
  const errors = []
  if (!isRecord(exam)) return ['试卷不是对象。']

  const id = typeof exam.id === 'string' ? exam.id.trim() : ''
  const parsedId = parseExamId(exam.id)
  const declaredKind = typeof exam.kind === 'string' ? exam.kind.trim() : ''
  if (exam.kind != null && typeof exam.kind !== 'string') errors.push('试卷 kind 必须为字符串。')

  let category
  if (declaredKind === 'paired') category = 'paired'
  else if (declaredKind === 'unit') category = 'unit'
  else if (declaredKind === '' || declaredKind === 'full' || declaredKind === 'cambridge' || declaredKind === 'mlp') category = 'full'
  else {
    errors.push('试卷 kind 必须为 paired、unit 或 full（整卷可省略 kind）。')
    category = parsedId?.kind === 'paired' ? 'paired' : parsedId?.kind === 'unit' ? 'unit' : 'full'
  }

  const idKindMatches = category === 'full'
    ? (parsedId?.kind === 'cambridge' || parsedId?.kind === 'mlp')
    : parsedId?.kind === category
  if (!idKindMatches) {
    errors.push('试卷 id 必须与 kind 一致：整卷为 mlp<数字> 或 c<书号>-t<测试号>，精选听读为 j01–j20，按篇练习为 p<12 位小写十六进制>。')
  }
  if (declaredKind === 'cambridge' && parsedId?.kind !== 'cambridge') errors.push('试卷 kind 为 cambridge 时 id 必须为 c<书号>-t<测试号> 形式。')
  if (declaredKind === 'mlp' && parsedId?.kind !== 'mlp') errors.push('试卷 kind 为 mlp 时 id 必须为 mlp<数字> 形式。')

  if (!isUsableText(exam.title, 1)) errors.push('试卷 title 不能为空或占位。')
  if (exam.subtitle != null && !isUsableText(exam.subtitle, 1)) errors.push('试卷 subtitle 不能为空或占位。')
  if (!isUsableText(exam.source, 1)) errors.push('试卷 source 不能为空或占位。')
  if (category === 'full') {
    if (!ORIGIN_LABELS.has(exam.originLabel)) errors.push('试卷 originLabel 必须为「官方公开样题」或「第三方整理」。')
  } else if (category === 'paired') {
    if (exam.originLabel !== PAIRED_ORIGIN_LABEL) errors.push(`试卷 originLabel 必须为「${PAIRED_ORIGIN_LABEL}」。`)
  } else if (exam.originLabel !== UNIT_ORIGIN_LABEL) {
    errors.push(`试卷 originLabel 必须为「${UNIT_ORIGIN_LABEL}」。`)
  }
  if (exam.isSyntheticSample !== false) errors.push('内置试卷必须标记 isSyntheticSample: false。')

  if (category === 'paired' && parsedId?.kind === 'paired') {
    const titleMatch = typeof exam.title === 'string' ? exam.title.trim().match(/^精选听读\s*(\d{2})$/) : null
    if (!titleMatch || Number(titleMatch[1]) !== parsedId.number) {
      errors.push('精选听读 title 必须为「精选听读 NN」且 NN 与 id 中的编号一致。')
    }
  }

  if (category !== 'unit' && exam.section != null) {
    errors.push('section 仅适用于 kind:"unit" 的按篇练习，不得出现于整卷或精选听读。')
  }

  if (category === 'full' && parsedId?.kind === 'cambridge') {
    if (exam.book != null && (!Number.isInteger(Number(exam.book)) || Number(exam.book) !== parsedId.book)) {
      errors.push('试卷 book 必须与 id 中的书号一致。')
    }
    if (exam.test != null && (!Number.isInteger(Number(exam.test)) || Number(exam.test) !== parsedId.test)) {
      errors.push('试卷 test 必须与 id 中的测试号一致。')
    }
  } else if (exam.book != null && (!Number.isInteger(Number(exam.book)) || Number(exam.book) <= 0)) {
    errors.push('试卷 book 必须为正整数。')
  }
  if (exam.book != null && typeof exam.book !== 'number') errors.push('试卷 book 必须为数字。')
  if (exam.test != null && typeof exam.test !== 'number') errors.push('试卷 test 必须为数字。')

  // 按篇练习的 section 门禁：恰好一个 section，且与声明 section 一致。
  let unitSection = null
  const hasListening = exam.listening != null
  const hasReading = exam.reading != null
  if (category === 'unit') {
    if (exam.section === 'listening' || exam.section === 'reading') {
      unitSection = exam.section
      if (unitSection === 'listening' && hasReading) errors.push('按篇练习 section 为 listening 时不得同时包含 reading。')
      if (unitSection === 'reading' && hasListening) errors.push('按篇练习 section 为 reading 时不得同时包含 listening。')
    } else {
      errors.push('按篇练习 section 必须为 listening 或 reading。')
      if (hasListening === hasReading) errors.push('按篇练习必须恰好包含 listening 与 reading 中的一个 section。')
    }
  }

  if (category !== 'full' && exam.writing != null) {
    errors.push('非整卷不得包含 writing。')
  }

  const durations = exam.durationMinutes
  if (!isRecord(durations)) {
    errors.push(category === 'unit'
      ? 'durationMinutes 必须为只包含所选 section 的对象。'
      : 'durationMinutes 必须为包含 listening/reading/writing 的对象。')
  } else if (category === 'full') {
    if (!Number.isFinite(Number(durations.listening)) || Number(durations.listening) <= 0) {
      errors.push('durationMinutes.listening 必须为正数分钟。')
    }
    if (Number(durations.reading) !== 60) errors.push('durationMinutes.reading 必须为 60。')
    if (Number(durations.writing) !== 60) errors.push('durationMinutes.writing 必须为 60。')
  } else if (category === 'paired') {
    if (!Number.isFinite(Number(durations.listening)) || Number(durations.listening) <= 0) {
      errors.push('durationMinutes.listening 必须为正数分钟。')
    }
    if (Number(durations.reading) !== 60) errors.push('durationMinutes.reading 必须为 60。')
    if (durations.writing != null) errors.push('精选听读不得包含 durationMinutes.writing。')
  } else if (unitSection === 'listening') {
    if (!Number.isFinite(Number(durations.listening)) || Number(durations.listening) <= 0) {
      errors.push('durationMinutes.listening 必须为正数分钟。')
    }
    if (durations.reading != null || durations.writing != null) errors.push('按篇听力 durationMinutes 只能包含 listening。')
  } else if (unitSection === 'reading') {
    if (Number(durations.reading) !== 20) errors.push('durationMinutes.reading 必须为 20。')
    if (durations.listening != null || durations.writing != null) errors.push('按篇阅读 durationMinutes 只能包含 reading。')
  }

  if (category === 'unit' && unitSection === 'reading') {
    if (exam.audioManifest != null) errors.push('按篇阅读不得包含 audioManifest。')
  } else if (category === 'unit' && unitSection === 'listening') {
    validateAudioManifest(exam, id, 1, errors)
  } else if (category === 'unit') {
    validateAudioManifest(exam, id, hasListening ? 1 : 4, errors)
  } else {
    validateAudioManifest(exam, id, 4, errors)
  }

  const usedIds = new Set()
  if (category === 'unit') {
    const effectiveSection = unitSection
      ?? (hasListening && !hasReading ? 'listening' : hasReading && !hasListening ? 'reading' : null)
    if (effectiveSection === 'listening') validateListeningSection(exam, id, usedIds, errors, { unit: true })
    else if (effectiveSection === 'reading') validateReadingSection(exam, usedIds, errors, { unit: true })
  } else {
    validateListeningSection(exam, id, usedIds, errors)
    validateReadingSection(exam, usedIds, errors)
    if (category === 'full') validateWritingSection(exam, usedIds, errors)
  }

  return errors
}

export function isValidBundledPaper(exam) {
  return validateBundledPaper(exam).length === 0
}

function bundledGroupRank(parsed) {
  if (parsed?.kind === 'cambridge') return 0
  if (parsed?.kind === 'paired') return 1
  if (parsed?.kind === 'mlp') return 2
  return 3
}

function compareBundledPapers(a, b) {
  const pa = parseExamId(a.id)
  const pb = parseExamId(b.id)
  const groupA = bundledGroupRank(pa)
  const groupB = bundledGroupRank(pb)
  if (groupA !== groupB) return groupA - groupB
  if (pa?.kind === 'cambridge' && pb?.kind === 'cambridge') {
    if (pa.book !== pb.book) return pb.book - pa.book // 书号降序
    if (pa.test !== pb.test) return pa.test - pb.test // 测试号升序
  } else if (pa?.kind === 'paired' && pb?.kind === 'paired') {
    if (pa.number !== pb.number) return pa.number - pb.number // 精选听读编号升序
  } else if (pa?.kind === 'mlp' && pb?.kind === 'mlp') {
    const na = Number(String(a.id).match(/\d+$/)?.[0] ?? 0)
    const nb = Number(String(b.id).match(/\d+$/)?.[0] ?? 0)
    if (na !== nb) return na - nb
  }
  return String(a.id).localeCompare(String(b.id))
}

const privatePaperModules = import.meta.glob('./private-papers/*.json', { eager: true })

const validatedPapers = Object.entries(privatePaperModules)
  .map(([, mod]) => mod?.default ?? mod)
  .filter((exam) => isValidBundledPaper(exam))
  .sort(compareBundledPapers)

const seenExamIds = new Set()
const bundled = []
const units = []
for (const exam of validatedPapers) {
  if (seenExamIds.has(exam.id)) continue
  seenExamIds.add(exam.id)
  if (parseExamId(exam.id)?.kind === 'unit') units.push(exam)
  else bundled.push(exam)
}

// 整卷与精选听读；按篇练习只进入 UNIT_PAPERS，不计入整卷集合。
export const BUNDLED_PAPERS = bundled
export const UNIT_PAPERS = units

const allBundledPapers = [...BUNDLED_PAPERS, ...UNIT_PAPERS]
const bundledPaperSet = new Set(allBundledPapers)
const bundledPaperById = new Map(allBundledPapers.map((paper) => [paper.id, paper]))

export function getBundledPaper(id) {
  if (typeof id !== 'string') return null
  return bundledPaperById.get(id) ?? null
}

// 精确身份校验：只有注册表中同一对象引用才可信，结构相同的伪造/导入对象不可信。
export function isBundledPaper(exam) {
  return bundledPaperSet.has(exam)
}
