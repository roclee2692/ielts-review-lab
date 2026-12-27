export const JIUFEN_INDEX_STORAGE_KEY = 'irl-jiufen-index-v1'

const VALID_SUBJECTS = new Set(['reading', 'listening', 'writing', 'unknown'])

const TABLE_HEADER_RE = /^(?:序号|编号|题号|标题|篇名|题目|科目|类型|名称|title|passage|part|section)(?:[\s|\t,/、]+(?:标题|篇名|题目|英文标题|中文标题|科目|类型|版本|标签|高频|频次|平均正确率|全站正确率|正确率|我的正确率|我的成绩|状态|是否已做|title|accuracy|status|part|version))+$/i

const NOISE_ONLY_RE = /^(?:全选|反选|筛选|重置|导出|导入|共\s*\d+\s*[篇条道题套]|第\s*\d+\s*页|上一页|下一页|加载更多|刷新|全部|仅看未做|仅看高频)$/i

const SECTION_HEADER_RE = /^(?:[【[(#=\-*·\s]*)(?:雅思)?(阅读|reading|听力|listening|写作|writing)(?:题库|列表|目录|真题|篇目|汇总|部分|section|list|bank)?(?:[】\])#=\-*·\s]*)$/i

const JIJING_RE = /(?:机经|(?<![a-z0-9])jj(?![a-z0-9]))/i
const RECALL_RE = /(?:考场回忆|真题回忆|考生回忆|回忆版|回忆|(?<![a-z0-9])recall(?![a-z0-9]))/i
const HIGH_FREQ_RE = /(超高频|次高频|本月高频|当季高频|近期高频|季频|高频|high[\s-]*freq(?:uency)?)/i

const DANGLING_EN_END_RE = /\b(?:of|and|or|in|on|at|to|for|with|from|by|as|into|about|between|the|a|an|that|which|who|whose)$/i
const TRUNCATION_ELLIPSIS_RE = /(?:\.{3}|…|—{2,}|-{3,})\s*$/
const DANGLING_STAT_LABEL_RE = /(?:平均正确率|全站正确率|我的正确率|个人正确率|上次正确率|正确率|avg(?:\s*acc(?:uracy)?)?|my(?:\s*acc(?:uracy)?)?|user(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*(?:\d+(?:\.\d*)?)?$/i

function fnv1a32(str, seed = 0x811c9dc5) {
  let hash = seed >>> 0
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

function stableIdHash(input) {
  const normalized = String(input || '').normalize('NFKC').toLowerCase().trim()
  return `${fnv1a32(normalized, 0x811c9dc5)}${fnv1a32(normalized, 0x9e3779b1)}`
}

function collapseSpaces(text) {
  return String(text || '').replace(/\s+/g, ' ').trim()
}

function normalizeForDedup(text) {
  return collapseSpaces(String(text || '').normalize('NFKC')).toLowerCase()
}

function hasUnclosedBracket(text) {
  const pairs = [
    ['(', ')'],
    ['（', '）'],
    ['[', ']'],
    ['【', '】'],
  ]
  for (const [open, close] of pairs) {
    let depth = 0
    for (const ch of text) {
      if (ch === open) depth += 1
      else if (ch === close) depth -= 1
    }
    if (depth > 0) return true
  }
  return false
}

function parsePercentValue(raw) {
  if (raw == null) return null
  const num = Number(raw)
  if (!Number.isFinite(num) || num < 0 || num > 100) return null
  return Math.round(num * 100) / 100
}

function detectSectionHeader(line) {
  const m = line.match(SECTION_HEADER_RE)
  if (!m) return null
  const token = m[1].toLowerCase()
  if (token === '阅读' || token === 'reading') return 'reading'
  if (token === '听力' || token === 'listening') return 'listening'
  if (token === '写作' || token === 'writing') return 'writing'
  return null
}

function detectVersion(text) {
  const parenMatch = text.match(/[（([【]\s*(?:version\s*|ver\.?\s*|版本\s*)?(v)([1-9])\s*[）)\]】]/i)
  if (parenMatch) return `V${parenMatch[2]}`
  const explicitMatch = text.match(/(?<![a-z0-9])(?:version\s*|ver\.?\s*|v)([1-9])(?![a-z0-9])/i)
  if (explicitMatch) return `V${explicitMatch[1]}`
  const zhMatch = text.match(/版本\s*([1-9])/)
  if (zhMatch) return `V${zhMatch[1]}`
  return null
}

function stripVersionTags(text) {
  return text
    .replace(/[（([【]\s*(?:version\s*|ver\.?\s*|版本\s*)?v?[1-9]\s*[）)\]】]/gi, ' ')
    .replace(/(?<![a-z0-9])(?:version\s*|ver\.?\s*|v)[1-9](?![a-z0-9])/gi, ' ')
    .replace(/版本\s*[1-9]/g, ' ')
}

function extractPartAndSubject(text, fallbackSubject) {
  let subject = null
  let part = null
  let cleaned = text

  // Explicit subject markers
  if (/(?:雅思)?阅读|\breading\b/i.test(cleaned)) {
    subject = 'reading'
  } else if (/(?:雅思)?听力|\blistening\b/i.test(cleaned)) {
    subject = 'listening'
  } else if (/(?:雅思)?写作|\bwriting\b|大作文|小作文/i.test(cleaned)) {
    subject = 'writing'
  }

  // Passage 1..3 -> reading
  const passageMatch = cleaned.match(/\bpassage\s*([1-3])\b/i)
  if (passageMatch) {
    part = Number(passageMatch[1])
    subject = subject || 'reading'
    cleaned = cleaned.replace(passageMatch[0], ' ')
  }

  // Section 1..4 / S1..S4 -> listening
  if (part == null) {
    const sectionMatch = cleaned.match(/(?<![a-z0-9])(?:section\s*|s)([1-4])(?![a-z0-9])/i)
    if (sectionMatch) {
      part = Number(sectionMatch[1])
      subject = subject || 'listening'
      cleaned = cleaned.replace(sectionMatch[0], ' ')
    }
  }

  // Task 1..2 / T1..T2 / 小作文 / 大作文 -> writing
  if (part == null) {
    const taskMatch = cleaned.match(/(?<![a-z0-9])(?:writing\s*)?(?:task\s*|t)([12])(?![a-z0-9])/i)
    if (taskMatch) {
      part = Number(taskMatch[1])
      subject = 'writing'
      cleaned = cleaned.replace(taskMatch[0], ' ')
    } else if (/小作文/.test(cleaned)) {
      part = 1
      subject = 'writing'
    } else if (/大作文/.test(cleaned)) {
      part = 2
      subject = 'writing'
    }
  }

  // Part 1..4
  if (part == null) {
    const partMatch = cleaned.match(/\bpart\s*([1-4])\b/i)
    if (partMatch) {
      part = Number(partMatch[1])
      if (part === 4) subject = subject || 'listening'
      else subject = subject || (fallbackSubject && fallbackSubject !== 'unknown' ? fallbackSubject : 'listening')
      cleaned = cleaned.replace(partMatch[0], ' ')
    }
  }

  // P1..P4
  if (part == null) {
    const pMatch = cleaned.match(/(?<![a-z0-9])p([1-4])(?![a-z0-9])/i)
    if (pMatch) {
      part = Number(pMatch[1])
      if (part === 4) subject = subject || 'listening'
      else subject = subject || (fallbackSubject && fallbackSubject !== 'unknown' ? fallbackSubject : 'reading')
      cleaned = cleaned.replace(pMatch[0], ' ')
    }
  }

  if (!subject) {
    subject = fallbackSubject && VALID_SUBJECTS.has(fallbackSubject) ? fallbackSubject : 'unknown'
  }

  // Remove standalone subject label tokens from title text
  cleaned = cleaned
    .replace(/[（([【]\s*(?:阅读|听力|写作|reading|listening|writing)\s*[）)\]】]/gi, ' ')
    .replace(/(?:^|[\t|｜/·])\s*(?:雅思)?(?:阅读|听力|写作|reading|listening|writing)\s*(?=$|[\t|｜/·\s])/gi, ' ')
    .replace(/^(?:小作文|大作文)\s*[:：\-—]?\s*/i, ' ')

  return { subject, part, cleaned }
}

function isBareMarkerLine(line) {
  return /^(?:(?:\d+[.、)）]\s*)?(?:(?:阅读|听力|写作|reading|listening|writing)\s*)?(?:passage\s*[1-3]|part\s*[1-4]|section\s*[1-4]|task\s*[12]|p[1-4]|s[1-4]|t[12])|\d+[.、)）])$/i.test(line.trim())
}

function stripAllMetadataTokens(text) {
  let s = String(text || '')
  s = s
    .replace(/(?:平均正确率|全站正确率|平均|avg(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*(?:\d+(?:\.\d+)?\s*%?|--|—|-|暂无|n\/a|无)?/gi, ' ')
    .replace(/(?:我的正确率|个人正确率|上次正确率|我的成绩|我的|上次|自测|my(?:\s*acc(?:uracy)?)?|user(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*(?:\d+(?:\.\d+)?\s*%?|--|—|-|暂无|n\/a|无|未做)?/gi, ' ')
    .replace(/(?:正确率|accuracy)\s*[:：]?\s*(?:\d+(?:\.\d+)?\s*%?|--|—|-|暂无|n\/a|无)?/gi, ' ')
    .replace(/(?:已练习|已完成|已做过|已做|做过|未练习|未完成|未做|待做|新题|practiced|done|unseen|todo)\s*[:：]?\s*(?:\d+(?:\.\d+)?\s*%)?/gi, ' ')
    .replace(HIGH_FREQ_RE, ' ')
    .replace(/[（([【]\s*(?:机经|考场回忆|真题回忆|考生回忆|回忆版|回忆|recall|jj)\s*[）)\]】]/gi, ' ')
    .replace(/(?:考场回忆|真题回忆|考生回忆|回忆版|回忆|机经|(?<![a-z0-9])(?:recall|jj)(?![a-z0-9]))/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*%/g, ' ')
    .replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ')
    .replace(/\b\d+\s*(?:题|道题|qs?|questions?)\b/gi, ' ')
    .replace(/(?:^|\s)(?:--|—|-|暂无|n\/a)(?=\s|$)/gi, ' ')
  s = stripVersionTags(s)
  return s.replace(/[|｜\t,，、;；·•:：\-—/\\()（）[\]【】]/g, ' ').trim()
}

function isMetadataOnlyLine(line) {
  const trimmed = line.trim()
  if (!trimmed) return true
  if (isBareMarkerLine(trimmed)) return false
  return stripAllMetadataTokens(trimmed).length === 0
}

function isChineseOnlyTitleLine(line) {
  const trimmed = line.trim()
  if (!trimmed) return false
  if (isBareMarkerLine(trimmed) || isMetadataOnlyLine(trimmed)) return false
  if (/^(?:passage\s*[1-3]|part\s*[1-4]|section\s*[1-4]|task\s*[12]|p[1-4]|s[1-4]|t[12])\b/i.test(trimmed)) return false
  const withoutMeta = stripAllMetadataTokens(trimmed)
  const zhCount = (withoutMeta.match(/[\u4e00-\u9fff]/g) || []).length
  const enCount = (withoutMeta.match(/[a-zA-Z]/g) || []).length
  return zhCount >= 2 && enCount === 0
}

function hasTitleContent(lines) {
  const joined = lines.join(' ')
  const { cleaned } = extractPartAndSubject(joined, 'unknown')
  const core = stripAllMetadataTokens(cleaned.replace(/^\s*\d+[.、)）]\s*/, ''))
  return core.length > 0
}

function bufferHasMetadataOrScores(lines) {
  const joined = lines.join(' ')
  return /(?:平均正确率|全站正确率|我的正确率|个人正确率|正确率|\d+(?:\.\d+)?\s*%|已做|未做|已练习|未练习|超高频|次高频|高频|机经|回忆|recall)/i.test(joined)
}

function bufferHasZhTitle(lines) {
  const joined = lines.join(' ')
  const { cleaned } = extractPartAndSubject(joined, 'unknown')
  const core = stripAllMetadataTokens(cleaned)
  return /[\u4e00-\u9fff]{2,}/.test(core)
}

function bufferHasEnTitle(lines) {
  const joined = lines.join(' ')
  const { cleaned } = extractPartAndSubject(joined, 'unknown')
  const core = stripAllMetadataTokens(cleaned)
  return /[a-zA-Z]{2,}/.test(core)
}

function looksLikeWrappedContinuation(prevLines, nextLine) {
  const prev = prevLines[prevLines.length - 1]?.trim() || ''
  const next = nextLine.trim()
  if (!prev || !next) return false
  if (/^(?:\d+[.、)）]\s*)?(?:passage\s*[1-3]|part\s*[1-4]|section\s*[1-4]|task\s*[12]|p[1-4]|s[1-4]|t[12])\b/i.test(next)) {
    return false
  }
  if (/^\d+[.、)）]\s+/.test(next)) return false
  if (hasUnclosedBracket(prevLines.join(' '))) return true
  if (DANGLING_EN_END_RE.test(prev) || /[:,\-—/]$/.test(prev)) return true
  // Lowercase start right after an English title with no metadata yet -> classic line wrap
  if (!bufferHasMetadataOrScores(prevLines) && !bufferHasZhTitle(prevLines) && /^[a-z]/.test(next)) {
    return true
  }
  // Card layout started with a bare marker line (e.g. "P1" on line 1, wrapped English title on lines 2-3)
  if (prevLines.length >= 2 && isBareMarkerLine(prevLines[0]) && !bufferHasMetadataOrScores(prevLines) && !bufferHasZhTitle(prevLines) && !isBareMarkerLine(next)) {
    return true
  }
  // English title split across two capitalized title-case lines before any ZH/metadata,
  // ONLY if previous line has no metadata/ZH AND next line contains English + (ZH or metadata)
  // OR previous line is clearly a short title fragment followed by title + ZH/stats
  if (!bufferHasMetadataOrScores(prevLines) && !bufferHasZhTitle(prevLines) && bufferHasEnTitle(prevLines)) {
    const nextHasZhOrMeta = /[\u4e00-\u9fff]{2,}/.test(stripAllMetadataTokens(next)) || bufferHasMetadataOrScores([next])
    const prevWordCount = (stripAllMetadataTokens(extractPartAndSubject(prev, 'unknown').cleaned).match(/[a-zA-Z]+/g) || []).length
    if (nextHasZhOrMeta && prevWordCount <= 6 && !/[.?!]$/.test(prev)) {
      return true
    }
  }
  return false
}

function splitGluedSingleLine(line) {
  const trimmed = line.trim()
  if (!trimmed) return []
  // Split glued rows where a new Passage/Part/Section/P1-P4/Task marker appears
  // AFTER a previous item already contains score/status/Chinese text.
  const markerRe = /(?:^|[\s|｜;；])((?:passage\s*[1-3]|part\s*[1-4]|section\s*[1-4]|task\s*[12]|p[1-4]|s[1-4])(?=\s+[A-Za-z\u4e00-\u9fff]))/gi
  const matches = []
  let m
  while ((m = markerRe.exec(trimmed)) !== null) {
    const startOffset = m.index + m[0].length - m[1].length
    matches.push(startOffset)
  }
  if (matches.length <= 1) return [trimmed]

  const parts = []
  let segStart = 0
  for (let i = 1; i < matches.length; i += 1) {
    const candidate = trimmed.slice(segStart, matches[i]).trim()
    const hasBoundaryClue = /(?:\d+(?:\.\d+)?\s*%|已做|未做|已练习|未练习|平均|正确率|高频|机经|回忆|[\u4e00-\u9fff]{2,}|[|｜;；]\s*$)/i.test(candidate)
    if (hasBoundaryClue && hasTitleContent([candidate])) {
      parts.push(candidate.replace(/[|｜;；]+$/, '').trim())
      segStart = matches[i]
    }
  }
  const tail = trimmed.slice(segStart).trim()
  if (tail) parts.push(tail)
  return parts.length > 0 ? parts : [trimmed]
}

function extractScoresAndPractice(text) {
  let avgAccuracy = null
  let userAccuracy = null
  let practiced = null
  let danglingScoreLabel = false
  let work = text

  // Detect dangling stat labels at end of text (e.g. "平均正确率" or "平均正确率:" with no value)
  if (/(?:平均正确率|全站正确率|我的正确率|个人正确率|上次正确率|正确率|avg(?:\s*acc(?:uracy)?)?|my(?:\s*acc(?:uracy)?)?|user(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*$/i.test(work.trim())) {
    danglingScoreLabel = true
  }

  // Average accuracy with explicit label
  const avgNumRe = /(?:平均正确率|全站正确率|平均|avg(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%?/i
  const avgMissingRe = /(?:平均正确率|全站正确率|平均|avg(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*(?:--|—|-|暂无|n\/a|无)(?=\s|$|[|｜,，;；])/i
  const avgNumMatch = work.match(avgNumRe)
  if (avgNumMatch) {
    avgAccuracy = parsePercentValue(avgNumMatch[1])
    work = work.replace(avgNumMatch[0], ' ')
  } else if (avgMissingRe.test(work)) {
    avgAccuracy = null
    work = work.replace(avgMissingRe, ' ')
  }

  // User accuracy with explicit label
  const userNumRe = /(?:我的正确率|个人正确率|上次正确率|我的成绩|我的|上次|自测|my(?:\s*acc(?:uracy)?)?|user(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%?/i
  const userMissingRe = /(?:我的正确率|个人正确率|上次正确率|我的成绩|我的|上次|自测|my(?:\s*acc(?:uracy)?)?|user(?:\s*acc(?:uracy)?)?)\s*[:：]?\s*(?:--|—|-|暂无|n\/a|无|未做)(?=\s|$|[|｜,，;；])/i
  const userNumMatch = work.match(userNumRe)
  if (userNumMatch) {
    userAccuracy = parsePercentValue(userNumMatch[1])
    if (userAccuracy !== null) practiced = true
    work = work.replace(userNumMatch[0], ' ')
  } else if (userMissingRe.test(work)) {
    userAccuracy = null
    if (/未做/.test(work.match(userMissingRe)[0])) practiced = false
    work = work.replace(userMissingRe, ' ')
  }

  // Practiced + immediate percentage: "已做 85%" / "已练习(80%)"
  const practicedWithPctRe = /(?:已练习|已完成|已做过|已做|做过|practiced|done)\s*[:：(（[]?\s*(\d+(?:\.\d+)?)\s*%\s*[)）\]]?/i
  const practicedWithPctMatch = work.match(practicedWithPctRe)
  if (practicedWithPctMatch) {
    practiced = true
    if (userAccuracy === null) {
      userAccuracy = parsePercentValue(practicedWithPctMatch[1])
    }
    work = work.replace(practicedWithPctMatch[0], ' ')
  }

  // Generic "正确率 72%" when avg not yet set
  const genericAccRe = /(?:正确率|accuracy)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%?/i
  const genericAccMissingRe = /(?:正确率|accuracy)\s*[:：]?\s*(?:--|—|-|暂无|n\/a|无)(?=\s|$|[|｜,，;；])/i
  const genericMatch = work.match(genericAccRe)
  if (genericMatch) {
    if (avgAccuracy === null) avgAccuracy = parsePercentValue(genericMatch[1])
    else if (userAccuracy === null) {
      userAccuracy = parsePercentValue(genericMatch[1])
      if (userAccuracy !== null) practiced = true
    }
    work = work.replace(genericMatch[0], ' ')
  } else if (genericAccMissingRe.test(work)) {
    work = work.replace(genericAccMissingRe, ' ')
  }

  // Practiced status tokens
  const unpracticedRe = /(?:未练习|未完成|未做|待做|新题|\bunseen\b|\btodo\b)/i
  const practicedOnlyRe = /(?:已练习|已完成|已做过|已做|做过|\bpracticed\b|\bdone\b)/i
  if (unpracticedRe.test(work)) {
    if (practiced === null) practiced = false
    work = work.replace(new RegExp(unpracticedRe.source, 'gi'), ' ')
  }
  if (practicedOnlyRe.test(work)) {
    practiced = true
    work = work.replace(new RegExp(practicedOnlyRe.source, 'gi'), ' ')
  }

  // Remaining bare percentages (e.g., "72% 85%" or "72%")
  const barePctMatches = [...work.matchAll(/(?<!\d)(\d+(?:\.\d+)?)\s*%/g)]
  for (const m of barePctMatches) {
    const val = parsePercentValue(m[1])
    if (val === null) continue
    if (avgAccuracy === null) {
      avgAccuracy = val
    } else if (userAccuracy === null) {
      userAccuracy = val
      practiced = true
    }
  }
  work = work.replace(/(?<!\d)\d+(?:\.\d+)?\s*%/g, ' ')

  // Clean trailing dangling stat labels and missing placeholders
  work = work
    .replace(/(?:平均正确率|全站正确率|我的正确率|个人正确率|上次正确率|正确率|avg(?:\s*acc(?:uracy)?)?|my(?:\s*acc(?:uracy)?)?|user(?:\s*acc(?:uracy)?)?)\s*[:：]?/gi, ' ')
    .replace(/(?:^|[\s|｜\t])(?:--|—|-|暂无|n\/a)(?=$|[\s|｜\t])/gi, ' ')
    .replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ')
    .replace(/\b\d+\s*(?:题|道题|qs?|questions?)\b/gi, ' ')

  return { avgAccuracy, userAccuracy, practiced, danglingScoreLabel, cleaned: work }
}

function splitEnAndZhTitle(rawTitle) {
  const cleaned = collapseSpaces(
    rawTitle
      .replace(/^[\s|｜/·•\-—,:：]+/, '')
      .replace(/[\s|｜/·•\-—,:：]+$/, ''),
  )
  if (!cleaned) return { titleEn: '', titleZh: '', rawTitle: '' }

  // Strip wrapper brackets around a purely Chinese or purely English trailing segment
  const unwrapped = cleaned
    .replace(/[（([【]\s*([\u4e00-\u9fff][\u4e00-\u9fff\d\s、，：；·\-—]*)\s*[）)\]】]/g, ' $1 ')
    .replace(/[（([【]\s*([A-Za-z][A-Za-z0-9\s,'’&:;.\-—?!]*)\s*[）)\]】]/g, ' $1 ')

  const hasZh = /[\u4e00-\u9fff]/.test(unwrapped)
  const hasEn = /[A-Za-z]/.test(unwrapped)

  if (hasEn && !hasZh) {
    return { titleEn: collapseSpaces(cleaned), titleZh: '', rawTitle: cleaned }
  }
  if (hasZh && !hasEn) {
    return { titleEn: '', titleZh: collapseSpaces(cleaned), rawTitle: cleaned }
  }

  // Both EN and ZH present: split cleanly across boundaries or separators
  const segments = unwrapped
    .split(/[\t|｜/]+/)
    .map(seg => collapseSpaces(seg))
    .filter(Boolean)

  const enParts = []
  const zhParts = []

  for (const seg of segments) {
    const segHasZh = /[\u4e00-\u9fff]/.test(seg)
    const segHasEn = /[A-Za-z]/.test(seg)
    if (segHasEn && !segHasZh) {
      enParts.push(seg)
    } else if (segHasZh && !segHasEn) {
      zhParts.push(seg)
    } else if (segHasEn && segHasZh) {
      // Split inline transition between English phrase and Chinese phrase
      const firstZhIdx = seg.search(/[\u4e00-\u9fff]/)
      const firstEnIdx = seg.search(/[A-Za-z]/)
      if (firstEnIdx < firstZhIdx) {
        const enSlice = seg.slice(0, firstZhIdx).replace(/[\s\-—:：/·(（[【]+$/, '').trim()
        const zhSlice = seg.slice(firstZhIdx).replace(/^[\s\-—:：/·)）\]】]+/, '').trim()
        if (enSlice) enParts.push(enSlice)
        if (zhSlice) zhParts.push(zhSlice)
      } else {
        const zhSlice = seg.slice(0, firstEnIdx).replace(/[\s\-—:：/·(（[【]+$/, '').trim()
        const enSlice = seg.slice(firstEnIdx).replace(/^[\s\-—:：/·)）\]】]+/, '').trim()
        if (zhSlice) zhParts.push(zhSlice)
        if (enSlice) enParts.push(enSlice)
      }
    }
  }

  const titleEn = collapseSpaces(enParts.join(' ')).replace(/[\s\-—:：/·]+$/, '').trim()
  const titleZh = collapseSpaces(zhParts.join(' ')).replace(/^[\s\-—:：/·]+/, '').trim()
  return { titleEn, titleZh, rawTitle: cleaned }
}

function detectTruncation(rawRecordText, entry, danglingScoreLabel) {
  const trimmed = rawRecordText.trim()
  if (danglingScoreLabel) {
    return '末行统计字段不完整（缺少数值），未编造正确率。'
  }
  if (TRUNCATION_ELLIPSIS_RE.test(trimmed) || /\d+\.\s*$/.test(trimmed)) {
    return '末行存在省略号/截断痕迹，可能未完整复制。'
  }
  if (hasUnclosedBracket(trimmed)) {
    return '末行存在未闭合括号，可能被截断。'
  }
  if (DANGLING_STAT_LABEL_RE.test(trimmed) && entry.avgAccuracy === null && entry.userAccuracy === null) {
    return '末行正确率字段截断，已保留为 null。'
  }
  if (entry.titleEn && DANGLING_EN_END_RE.test(entry.titleEn) && !entry.titleZh && entry.avgAccuracy === null && entry.userAccuracy === null) {
    return '末行英文标题以介词/连词结尾且缺少后续字段，疑似截断。'
  }
  return null
}

function parseRecordBlock(lines, fallbackSubject, isLastBlock) {
  const rawBlock = lines.join('\n').trim()
  const joined = collapseSpaces(lines.join(' '))

  // Strip leading list numbering like "1." or "12、"
  const withoutIndex = joined.replace(/^\d+[.、)）]\s+/, '')

  const { subject, part, cleaned: afterPart } = extractPartAndSubject(withoutIndex, fallbackSubject)
  const version = detectVersion(afterPart)

  const isJijingTag = JIJING_RE.test(afterPart)
  const isRecall = RECALL_RE.test(afterPart)
  const isJijing = isJijingTag || isRecall

  const highFreqMatch = afterPart.match(HIGH_FREQ_RE)
  const highFreq = highFreqMatch ? highFreqMatch[1] : false

  // Remove jijing/recall/highFreq/version tokens before score/title parsing
  let withoutTags = stripVersionTags(afterPart)
    .replace(new RegExp(HIGH_FREQ_RE.source, 'gi'), ' ')
    .replace(/[（([【]\s*(?:机经|考场回忆|真题回忆|考生回忆|回忆版|回忆|recall|jj)\s*[）)\]】]/gi, ' ')
    .replace(/(?:考场回忆|真题回忆|考生回忆|回忆版|回忆|机经|(?<![a-z0-9])(?:recall|jj)(?![a-z0-9]))/gi, ' ')

  const { avgAccuracy, userAccuracy, practiced, danglingScoreLabel, cleaned: afterScores } = extractScoresAndPractice(withoutTags)

  const { titleEn, titleZh, rawTitle } = splitEnAndZhTitle(afterScores)

  // If no substantive title could be extracted at all
  if (!titleEn && !titleZh && !rawTitle) {
    return { entry: null, truncationReason: isLastBlock ? '末行仅有编号/标签而缺少标题，疑似复制截断。' : null, rawBlock }
  }

  const keyBase = [
    subject,
    part ?? 'x',
    version ?? 'base',
    (titleEn || titleZh || rawTitle).normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim(),
  ].join('|')

  const entry = {
    id: `jf-${stableIdHash(keyBase)}`,
    titleEn,
    titleZh,
    rawTitle,
    subject,
    part,
    version,
    isJijing,
    isRecall,
    highFreq,
    avgAccuracy,
    practiced,
    userAccuracy,
    truncated: false,
    hasFullContent: false,
  }

  const truncationReason = isLastBlock ? detectTruncation(rawBlock, entry, danglingScoreLabel) : null
  if (truncationReason) {
    entry.truncated = true
  }

  return { entry, truncationReason, rawBlock }
}

/**
 * Parse raw pasted text copied from Jiufen question bank lists.
 *
 * @param {string} rawText
 * @param {{ defaultSubject?: 'reading'|'listening'|'writing'|'unknown' }} [options]
 * @returns {{ entries: Array<object>, duplicatesSkipped: number, truncatedTail: string | null, warnings: string[] }}
 */
export function parseJiufenPastedText(rawText, options = {}) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return {
      entries: [],
      duplicatesSkipped: 0,
      truncatedTail: null,
      warnings: [],
    }
  }

  const defaultSubject = VALID_SUBJECTS.has(options.defaultSubject) ? options.defaultSubject : 'unknown'
  let currentSubject = defaultSubject

  const rawLines = rawText.replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let buffer = []
  let bufferSubject = currentSubject

  const flushBuffer = () => {
    if (buffer.length > 0) {
      blocks.push({ lines: buffer, subject: bufferSubject })
      buffer = []
    }
  }

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim()
    if (!trimmed) {
      flushBuffer()
      continue
    }
    if (TABLE_HEADER_RE.test(trimmed) || NOISE_ONLY_RE.test(trimmed)) {
      flushBuffer()
      continue
    }

    const headerSubject = detectSectionHeader(trimmed)
    if (headerSubject) {
      flushBuffer()
      currentSubject = headerSubject
      continue
    }

    const segments = splitGluedSingleLine(trimmed)
    for (const seg of segments) {
      if (!seg) continue
      if (buffer.length === 0) {
        buffer = [seg]
        bufferSubject = currentSubject
        continue
      }

      const prevHasTitle = hasTitleContent(buffer)
      if (!prevHasTitle) {
        // Previous buffer was a bare part/index marker (e.g. "P1" or "1.")
        if (isBareMarkerLine(seg)) {
          flushBuffer()
          buffer = [seg]
          bufferSubject = currentSubject
        } else {
          buffer.push(seg)
        }
        continue
      }

      // Attach metadata-only line to current record
      if (isMetadataOnlyLine(seg)) {
        buffer.push(seg)
        continue
      }

      // Attach Chinese title line when current record has EN title but no ZH title yet
      if (isChineseOnlyTitleLine(seg) && bufferHasEnTitle(buffer) && !bufferHasZhTitle(buffer) && !bufferHasMetadataOrScores(buffer)) {
        buffer.push(seg)
        continue
      }

      // Attach wrapped title continuation line
      if (looksLikeWrappedContinuation(buffer, seg)) {
        buffer.push(seg)
        continue
      }

      // Otherwise start a new record block
      flushBuffer()
      buffer = [seg]
      bufferSubject = currentSubject
    }
  }
  flushBuffer()

  const entries = []
  const seenExactBlocks = new Set()
  const warnings = []
  let duplicatesSkipped = 0
  let truncatedTail = null

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]
    const isLast = i === blocks.length - 1
    const blockKey = `${block.subject}::${normalizeForDedup(block.lines.join(' '))}`

    if (seenExactBlocks.has(blockKey)) {
      duplicatesSkipped += 1
      continue
    }

    const { entry, truncationReason, rawBlock } = parseRecordBlock(block.lines, block.subject, isLast)

    if (!entry) {
      if (isLast) {
        truncatedTail = rawBlock
        warnings.push(`检测到疑似截断末行：“${rawBlock}”。${truncationReason || '缺少有效标题，已忽略未补全。'}`)
      }
      continue
    }

    // Also guard against identical normalized entry signature when repeated paste lines had minor whitespace diff
    const entryDedupKey = [
      entry.id,
      entry.avgAccuracy ?? 'null',
      entry.userAccuracy ?? 'null',
      entry.practiced ?? 'null',
      entry.highFreq || '',
      entry.isJijing ? '1' : '0',
    ].join('|')

    if (seenExactBlocks.has(entryDedupKey)) {
      duplicatesSkipped += 1
      continue
    }

    seenExactBlocks.add(blockKey)
    seenExactBlocks.add(entryDedupKey)

    if (truncationReason) {
      truncatedTail = rawBlock
      warnings.push(`末行“${entry.rawTitle || rawBlock}”疑似不完整：${truncationReason}`)
    }

    entries.push(entry)
  }

  return {
    entries,
    duplicatesSkipped,
    truncatedTail,
    warnings,
  }
}

export function loadSavedJiufenIndex(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return null
  try {
    const raw = storage.getItem(JIUFEN_INDEX_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || !Array.isArray(parsed.entries)) return null
    return parsed
  } catch {
    return null
  }
}

export function saveJiufenIndex(payload, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return false
  try {
    const data = {
      savedAt: Date.now(),
      entries: Array.isArray(payload?.entries) ? payload.entries : [],
      duplicatesSkipped: Number(payload?.duplicatesSkipped) || 0,
      truncatedTail: payload?.truncatedTail ?? null,
      warnings: Array.isArray(payload?.warnings) ? payload.warnings : [],
    }
    storage.setItem(JIUFEN_INDEX_STORAGE_KEY, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

export function clearSavedJiufenIndex(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return false
  try {
    storage.removeItem(JIUFEN_INDEX_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}
