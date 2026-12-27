export const QUALITY_RUBRIC = Object.freeze({
  answerAccuracyAndEvidence: 30,
  structureAuthenticity: 20,
  materialNaturalness: 15,
  materialCompleteness: 15,
  distractorQuality: 10,
  difficultyDiscrimination: 5,
  sourceTraceability: 5,
})

export const HARD_KNOCKOUTS = Object.freeze([
  'unverifiable-answers',
  'missing-required-visual',
  'audio-question-mismatch',
  'ambiguous-answers',
  'severely-incomplete-passage',
  'insufficient-question-count',
  'unclear-source-rights',
])

const UNASSESSED_REASON = '仅有标题或统计信息，缺少完整原文/音频/题目与答案，无法打质量分。'

const EN_STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'from', 'by', 'and', 'or', 'is', 'are', 'was', 'were',
])

function fnv1a32(str, seed = 0x811c9dc5) {
  let hash = seed >>> 0
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function normalizeTitle(title) {
  if (title == null) return ''
  return String(title)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~，。？！；：、“”‘’（）【】《》—…·•｜]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function fingerprintText(text) {
  if (text == null) return ''
  const normalized = normalizeTitle(text)
  if (!normalized) return ''
  const h1 = fnv1a32(normalized, 0x811c9dc5)
  const h2 = fnv1a32(normalized, 0x9e3779b1)
  return `fp-${h1}${h2}`
}

function extractVersionTag(item) {
  if (!item) return null
  if (typeof item.version === 'string' && item.version.trim()) {
    const m = item.version.trim().match(/^(?:version\s*|ver\.?\s*|版本\s*|v)?([1-9])$/i)
    if (m) return `V${m[1]}`
    return item.version.trim().toUpperCase()
  }
  const combined = [item.rawTitle, item.titleEn, item.titleZh, item.title].filter(Boolean).join(' ')
  const m = combined.match(/(?:[（([【]\s*(?:version\s*|ver\.?\s*|版本\s*)?v([1-9])\s*[）)\]】]|(?<![a-z0-9])(?:version\s*|ver\.?\s*|v)([1-9])(?![a-z0-9])|版本\s*([1-9]))/i)
  if (m) return `V${m[1] || m[2] || m[3]}`
  return null
}

function stripVersionFromNormalized(norm) {
  return String(norm || '')
    .replace(/(?:^|\s)(?:version\s*|ver\s*|v)[1-9](?=\s|$)/gi, ' ')
    .replace(/版本\s*[1-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function getVersionGroupKey(item) {
  if (!item) return ''
  if (typeof item.versionGroup === 'string' && item.versionGroup.trim()) {
    return normalizeTitle(item.versionGroup)
  }
  const en = stripVersionFromNormalized(normalizeTitle(item.titleEn || item.title || ''))
  const zh = stripVersionFromNormalized(normalizeTitle(item.titleZh || ''))
  const raw = stripVersionFromNormalized(normalizeTitle(item.rawTitle || ''))
  return en || zh || raw || ''
}

function tokenize(text) {
  const norm = normalizeTitle(text)
  if (!norm) return []
  const tokens = []
  const enMatches = norm.match(/[a-z0-9]+/g) || []
  for (const t of enMatches) {
    if (!EN_STOP_WORDS.has(t)) tokens.push(t)
  }
  const zhMatches = norm.match(/[\u4e00-\u9fff]/g) || []
  if (zhMatches.length === 1) {
    tokens.push(zhMatches[0])
  } else if (zhMatches.length > 1) {
    for (let i = 0; i < zhMatches.length - 1; i += 1) {
      tokens.push(`${zhMatches[i]}${zhMatches[i + 1]}`)
    }
  }
  if (tokens.length === 0) {
    return norm.split(' ').filter(Boolean)
  }
  return tokens
}

function jaccardSimilarity(tokensA, tokensB) {
  if (tokensA.length === 0 || tokensB.length === 0) return 0
  const setA = new Set(tokensA)
  const setB = new Set(tokensB)
  let inter = 0
  for (const t of setA) {
    if (setB.has(t)) inter += 1
  }
  const union = setA.size + setB.size - inter
  return union === 0 ? 0 : inter / union
}

function levenshteinDistance(a, b) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const prev = new Array(b.length + 1)
  const curr = new Array(b.length + 1)
  for (let j = 0; j <= b.length; j += 1) prev[j] = j
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j]
  }
  return prev[b.length]
}

function normalizedEditSimilarity(a, b) {
  if (!a || !b) return 0
  if (a === b) return 1
  const maxLen = Math.max(a.length, b.length)
  if (maxLen === 0) return 0
  return Math.max(0, 1 - levenshteinDistance(a, b) / maxLen)
}

function buildShingles(text, size = 3) {
  const words = normalizeTitle(text).split(' ').filter(Boolean)
  if (words.length === 0) return []
  if (words.length <= size) return [words.join(' ')]
  const shingles = []
  for (let i = 0; i <= words.length - size; i += 1) {
    shingles.push(words.slice(i, i + size).join(' '))
  }
  return shingles
}

function getItemText(item) {
  return item?.passage || item?.passageText || item?.transcript || item?.content || item?.prompt || ''
}

function getPassageFingerprint(item) {
  if (typeof item?.contentFingerprint === 'string' && item.contentFingerprint.trim()) {
    return item.contentFingerprint.trim()
  }
  if (typeof item?.passageFingerprint === 'string' && item.passageFingerprint.trim()) {
    return item.passageFingerprint.trim()
  }
  const text = getItemText(item)
  return text ? fingerprintText(text) : ''
}

function getAudioFingerprint(item) {
  const raw = item?.audioFingerprint || item?.audioHash || ''
  if (typeof raw === 'string' && raw.trim()) return raw.trim().toLowerCase()
  return ''
}

function normalizeQuestionList(item) {
  if (!Array.isArray(item?.questions) || item.questions.length === 0) return null
  return item.questions
    .map(q => {
      if (typeof q === 'string') return normalizeTitle(q)
      if (q && typeof q === 'object') return normalizeTitle(q.prompt || q.stem || q.text || q.question || q.id || '')
      return ''
    })
    .filter(Boolean)
}

function normalizeAnswerList(item) {
  if (Array.isArray(item?.answers) && item.answers.length > 0) {
    return item.answers.map(a => normalizeTitle(typeof a === 'object' ? (a?.answer ?? a?.value ?? '') : a)).filter(Boolean)
  }
  if (item?.answers && typeof item.answers === 'object' && !Array.isArray(item.answers)) {
    const vals = Object.values(item.answers).map(v => normalizeTitle(v)).filter(Boolean)
    return vals.length > 0 ? vals : null
  }
  if (Array.isArray(item?.questions) && item.questions.length > 0) {
    const fromQs = item.questions
      .map(q => (q && typeof q === 'object' ? normalizeTitle(q.answer ?? q.correctAnswer ?? '') : ''))
      .filter(Boolean)
    return fromQs.length > 0 ? fromQs : null
  }
  return null
}

function computeOverlapRatio(listA, listB) {
  if (!listA || !listB || listA.length === 0 || listB.length === 0) return null
  const countsA = new Map()
  for (const v of listA) countsA.set(v, (countsA.get(v) || 0) + 1)
  const countsB = new Map()
  for (const v of listB) countsB.set(v, (countsB.get(v) || 0) + 1)
  let overlap = 0
  let totalUnion = 0
  const keys = new Set([...countsA.keys(), ...countsB.keys()])
  for (const k of keys) {
    const ca = countsA.get(k) || 0
    const cb = countsB.get(k) || 0
    overlap += Math.min(ca, cb)
    totalUnion += Math.max(ca, cb)
  }
  return totalUnion === 0 ? 0 : Math.round((overlap / totalUnion) * 1000) / 1000
}

function collectTitleAliases(item) {
  const set = new Set()
  const add = val => {
    const norm = stripVersionFromNormalized(normalizeTitle(val))
    if (norm) set.add(norm)
  }
  add(item?.titleEn)
  add(item?.titleZh)
  add(item?.title)
  if (Array.isArray(item?.aliases)) {
    for (const alias of item.aliases) add(alias)
  }
  return set
}

const SHINGLE_CACHE = new WeakMap()

function getCachedShingles(item, text) {
  if (!text) return []
  if (item && typeof item === 'object') {
    const cached = SHINGLE_CACHE.get(item)
    if (cached && cached.text === text) return cached.shingles
    const shingles = buildShingles(text)
    SHINGLE_CACHE.set(item, { text, shingles })
    return shingles
  }
  return buildShingles(text)
}

function extractNumericTokens(str) {
  return (String(str || '').match(/\d+/g) || []).join(',')
}

function round3(n) {
  return Math.round(n * 1000) / 1000
}

/**
 * Compare two question bank items using multi-signal comparison.
 *
 * @param {object} a
 * @param {object} b
 * @returns {{ relation: string, confidence: number, signals: object, mergeAllowed: boolean, versionGroup: string | null }}
 */
export function classifyDuplicatePair(a, b) {
  const versionA = extractVersionTag(a)
  const versionB = extractVersionTag(b)

  const subjectA = a?.subject && a.subject !== 'unknown' ? a.subject : null
  const subjectB = b?.subject && b.subject !== 'unknown' ? b.subject : null
  const sameSubject = subjectA && subjectB ? subjectA === subjectB : null

  const rawEnA = stripVersionFromNormalized(normalizeTitle(a?.titleEn || a?.title || ''))
  const rawEnB = stripVersionFromNormalized(normalizeTitle(b?.titleEn || b?.title || ''))
  const rawZhA = stripVersionFromNormalized(normalizeTitle(a?.titleZh || ''))
  const rawZhB = stripVersionFromNormalized(normalizeTitle(b?.titleZh || ''))

  const primaryA = rawEnA || rawZhA || stripVersionFromNormalized(normalizeTitle(a?.rawTitle || ''))
  const primaryB = rawEnB || rawZhB || stripVersionFromNormalized(normalizeTitle(b?.rawTitle || ''))

  const fullNormA = normalizeTitle(a?.titleEn || a?.rawTitle || a?.titleZh || a?.title || '')

  const normalizedTitleMatch = Boolean(
    (rawEnA && rawEnB && rawEnA === rawEnB)
    || (rawZhA && rawZhB && rawZhA === rawZhB)
    || (primaryA && primaryB && primaryA === primaryB),
  )

  // Fuzzy similarity on best comparable title pair
  const comparePairs = []
  if (rawEnA && rawEnB) comparePairs.push([rawEnA, rawEnB])
  if (rawZhA && rawZhB) comparePairs.push([rawZhA, rawZhB])
  if (comparePairs.length === 0 && primaryA && primaryB) comparePairs.push([primaryA, primaryB])

  let bestTokenJaccard = 0
  let bestEditSim = 0
  let bestFuzzy = 0

  for (const [ta, tb] of comparePairs) {
    const toksA = tokenize(ta)
    const toksB = tokenize(tb)
    const tj = jaccardSimilarity(toksA, toksB)
    const rawEs = normalizedEditSimilarity(ta, tb)
    const cleanEs = normalizedEditSimilarity(toksA.join(' '), toksB.join(' '))
    const es = Math.max(rawEs, cleanEs)
    const combined = 0.55 * tj + 0.45 * es
    if (combined > bestFuzzy) {
      bestFuzzy = combined
      bestTokenJaccard = tj
      bestEditSim = es
    }
  }

  // CN/EN alias match
  const aliasesA = collectTitleAliases(a)
  const aliasesB = collectTitleAliases(b)
  let cnEnAliasMatch = false
  if (rawZhA && rawZhB && rawZhA === rawZhB && (!rawEnA || !rawEnB || rawEnA !== rawEnB)) {
    cnEnAliasMatch = true
  } else if (rawEnA && rawEnB && rawEnA === rawEnB && (!rawZhA || !rawZhB || rawZhA !== rawZhB)) {
    cnEnAliasMatch = true
  } else {
    for (const alias of aliasesA) {
      if (aliasesB.has(alias) && alias !== fullNormA) {
        cnEnAliasMatch = true
        break
      }
      if (aliasesB.has(alias) && (Array.isArray(a?.aliases) || Array.isArray(b?.aliases))) {
        cnEnAliasMatch = true
        break
      }
    }
  }

  // Content & audio fingerprints
  const fpA = getPassageFingerprint(a)
  const fpB = getPassageFingerprint(b)
  const passageFingerprintMatch = fpA && fpB ? fpA === fpB : null

  const textA = getItemText(a)
  const textB = getItemText(b)
  const passageShingleSimilarity = textA && textB
    ? (passageFingerprintMatch === true
      ? 1
      : round3(jaccardSimilarity(getCachedShingles(a, textA), getCachedShingles(b, textB))))
    : null

  const audioFpA = getAudioFingerprint(a)
  const audioFpB = getAudioFingerprint(b)
  const audioFingerprintMatch = audioFpA && audioFpB ? audioFpA === audioFpB : null

  // Question & answer overlap
  const questionOverlapRatio = computeOverlapRatio(normalizeQuestionList(a), normalizeQuestionList(b))
  const answerOverlapRatio = computeOverlapRatio(normalizeAnswerList(a), normalizeAnswerList(b))

  const explicitGroupA = typeof a?.versionGroup === 'string' && a.versionGroup.trim() ? normalizeTitle(a.versionGroup) : null
  const explicitGroupB = typeof b?.versionGroup === 'string' && b.versionGroup.trim() ? normalizeTitle(b.versionGroup) : null
  const sameExplicitVersionGroup = Boolean(explicitGroupA && explicitGroupB && explicitGroupA === explicitGroupB)

  const sameTopicTag = Boolean(
    a?.topic && b?.topic && normalizeTitle(a.topic) === normalizeTitle(b.topic),
  )

  const signals = {
    sameSubject,
    normalizedTitleMatch,
    fuzzyTitleSimilarity: round3(bestFuzzy),
    tokenJaccard: round3(bestTokenJaccard),
    editSimilarity: round3(bestEditSim),
    cnEnAliasMatch,
    passageFingerprintMatch,
    passageShingleSimilarity,
    questionOverlapRatio,
    answerOverlapRatio,
    audioFingerprintMatch,
    versionA,
    versionB,
  }

  const sharedBaseTitle = normalizedTitleMatch || cnEnAliasMatch || bestFuzzy >= 0.72 || sameExplicitVersionGroup
  const computedVersionGroup = explicitGroupA || explicitGroupB || getVersionGroupKey(a) || getVersionGroupKey(b) || null

  // 1. CRITICAL: V1 / V2 / V3 variants MUST be 'different-version' with mergeAllowed: false
  const hasDistinctVersions = Boolean(
    (versionA && versionB && versionA !== versionB)
    || ((versionA && !versionB && versionA !== 'V1') || (!versionA && versionB && versionB !== 'V1'))
    || (versionA && !versionB && passageFingerprintMatch === false)
    || (!versionA && versionB && passageFingerprintMatch === false),
  )
  if (hasDistinctVersions && sharedBaseTitle && sameSubject !== false) {
    return {
      relation: 'different-version',
      confidence: normalizedTitleMatch || sameExplicitVersionGroup ? 0.96 : 0.88,
      signals,
      mergeAllowed: false,
      versionGroup: computedVersionGroup,
    }
  }

  // Different known subjects (e.g. Reading vs Listening on same topic) can never be merged
  if (sameSubject === false) {
    if (sharedBaseTitle || sameTopicTag || bestFuzzy >= 0.35) {
      return {
        relation: 'same-topic-diff-passage',
        confidence: normalizedTitleMatch || sameTopicTag ? 0.86 : 0.72,
        signals,
        mergeAllowed: false,
        versionGroup: sharedBaseTitle ? computedVersionGroup : null,
      }
    }
    return {
      relation: 'distinct',
      confidence: 0.95,
      signals,
      mergeAllowed: false,
      versionGroup: null,
    }
  }

  // 2. Strong content / audio evidence
  const samePassageOrAudio = passageFingerprintMatch === true
    || (passageShingleSimilarity !== null && passageShingleSimilarity >= 0.85)
    || audioFingerprintMatch === true

  if (samePassageOrAudio) {
    const hasQ = questionOverlapRatio !== null
    const hasA = answerOverlapRatio !== null
    const questionsDiverge = (hasQ && questionOverlapRatio < 0.6) || (hasA && answerOverlapRatio < 0.6)
    if (questionsDiverge) {
      return {
        relation: 'same-passage-diff-questions',
        confidence: 0.93,
        signals,
        mergeAllowed: false,
        versionGroup: computedVersionGroup,
      }
    }
    return {
      relation: 'exact-duplicate',
      confidence: hasQ || hasA ? 0.99 : 0.95,
      signals,
      mergeAllowed: true,
      versionGroup: computedVersionGroup,
    }
  }

  // 3. Different passages confirmed by content fingerprint / audio fingerprint
  // When both items carry verifiable content and fingerprints do NOT match (and shingle < 0.85),
  // NEVER fall through to title-based exact-duplicate!
  const bothHaveContentAndDiffer = passageFingerprintMatch === false || audioFingerprintMatch === false
  if (bothHaveContentAndDiffer) {
    const numConflict = Boolean(
      rawEnA && rawEnB && extractNumericTokens(rawEnA) !== extractNumericTokens(rawEnB),
    )
    const partDiff = Number.isInteger(a?.part) && Number.isInteger(b?.part) && a.part !== b.part
    if (!partDiff && !numConflict && passageShingleSimilarity !== null && passageShingleSimilarity >= 0.45 && (normalizedTitleMatch || bestFuzzy >= 0.6)) {
      return {
        relation: 'uncertain',
        confidence: round3(Math.max(0.55, Math.min(0.8, passageShingleSimilarity))),
        signals,
        mergeAllowed: false,
        versionGroup: null,
      }
    }
    if (!partDiff && (normalizedTitleMatch || cnEnAliasMatch || sameTopicTag || (!numConflict && (bestFuzzy >= 0.35 || bestTokenJaccard >= 0.35)))) {
      return {
        relation: 'same-topic-diff-passage',
        confidence: normalizedTitleMatch || sameTopicTag ? 0.9 : 0.8,
        signals,
        mergeAllowed: false,
        versionGroup: sharedBaseTitle ? computedVersionGroup : null,
      }
    }
    return {
      relation: 'distinct',
      confidence: 0.94,
      signals,
      mergeAllowed: false,
      versionGroup: null,
    }
  }

  // 4. Title-only / partial-signal comparisons (no conflicting passage evidence)
  // If only one item carries a version tag (e.g. V1 vs untagged) and there is no passage proof, do not auto-merge
  if (((versionA && !versionB) || (!versionA && versionB)) && sharedBaseTitle) {
    return {
      relation: 'uncertain',
      confidence: 0.72,
      signals,
      mergeAllowed: false,
      versionGroup: computedVersionGroup,
    }
  }

  // Different explicit parts without matching passage/audio proof cannot be exact duplicates
  const hasPartConflict = Number.isInteger(a?.part) && Number.isInteger(b?.part) && a.part !== b.part
  const hasNumConflict = Boolean(rawEnA && rawEnB && extractNumericTokens(rawEnA) !== extractNumericTokens(rawEnB))

  const bothEnExist = Boolean(rawEnA && rawEnB)
  const bothZhExist = Boolean(rawZhA && rawZhB)
  const enExact = bothEnExist && rawEnA === rawEnB
  const zhExact = bothZhExist && rawZhA === rawZhB

  if (!hasPartConflict) {
    // If questions/answers exist and match very strongly alongside matching title
    if ((normalizedTitleMatch || (bestFuzzy >= 0.85 && !hasNumConflict)) && ((questionOverlapRatio !== null && questionOverlapRatio >= 0.8) || (answerOverlapRatio !== null && answerOverlapRatio >= 0.8))) {
      return {
        relation: 'exact-duplicate',
        confidence: 0.96,
        signals,
        mergeAllowed: true,
        versionGroup: computedVersionGroup,
      }
    }

    // Exact title match (EN matches and ZH doesn't contradict, or ZH matches and EN doesn't wildly contradict)
    if (enExact && (!bothZhExist || zhExact || normalizedEditSimilarity(rawZhA, rawZhB) >= 0.5)) {
      return {
        relation: 'exact-duplicate',
        confidence: zhExact ? 0.97 : 0.92,
        signals,
        mergeAllowed: true,
        versionGroup: computedVersionGroup,
      }
    }
    if (zhExact && (!bothEnExist || enExact || bestFuzzy >= 0.72)) {
      return {
        relation: 'exact-duplicate',
        confidence: enExact ? 0.97 : 0.9,
        signals,
        mergeAllowed: true,
        versionGroup: computedVersionGroup,
      }
    }
    if (!bothEnExist && !bothZhExist && normalizedTitleMatch) {
      return {
        relation: 'exact-duplicate',
        confidence: 0.92,
        signals,
        mergeAllowed: true,
        versionGroup: computedVersionGroup,
      }
    }

    // Explicit alias match with high confidence
    if (cnEnAliasMatch && (Array.isArray(a?.aliases) || Array.isArray(b?.aliases)) && bestFuzzy >= 0.5) {
      return {
        relation: 'exact-duplicate',
        confidence: 0.89,
        signals,
        mergeAllowed: true,
        versionGroup: computedVersionGroup,
      }
    }

    // Very high fuzzy title similarity (e.g. minor article/punctuation variance, no number conflict)
    if (!hasNumConflict && bestFuzzy >= 0.88 && (!bothZhExist || normalizedEditSimilarity(rawZhA, rawZhB) >= 0.6)) {
      return {
        relation: 'exact-duplicate',
        confidence: round3(Math.min(0.93, bestFuzzy)),
        signals,
        mergeAllowed: true,
        versionGroup: computedVersionGroup,
      }
    }
  }

  // Medium-high title similarity or CN/EN alias mismatch without full passage -> uncertain (do NOT auto-merge)
  if (!hasPartConflict && (cnEnAliasMatch || (!hasNumConflict && (bestFuzzy >= 0.36 || bestTokenJaccard >= 0.33)))) {
    return {
      relation: 'uncertain',
      confidence: round3(Math.max(0.5, Math.min(0.82, bestFuzzy || 0.65))),
      signals,
      mergeAllowed: false,
      versionGroup: null,
    }
  }

  // Same topic tag or shared topic keywords with clearly different titles
  if (sameTopicTag || (!hasNumConflict && (bestTokenJaccard >= 0.2 || bestFuzzy >= 0.28))) {
    return {
      relation: 'same-topic-diff-passage',
      confidence: sameTopicTag ? 0.82 : round3(Math.max(0.5, bestFuzzy)),
      signals,
      mergeAllowed: false,
      versionGroup: null,
    }
  }

  return {
    relation: 'distinct',
    confidence: round3(Math.max(0.75, 1 - bestFuzzy)),
    signals,
    mergeAllowed: false,
    versionGroup: null,
  }
}

function getEntryId(item, index) {
  return item?.id || `item-${index}`
}

function getEntryDisplayTitle(item) {
  return item?.titleEn || item?.rawTitle || item?.titleZh || item?.title || item?.id || '(无标题)'
}

function pickCanonicalEntry(members) {
  return [...members].sort((a, b) => {
    const fullDiff = (b.hasFullContent === true ? 1 : 0) - (a.hasFullContent === true ? 1 : 0)
    if (fullDiff !== 0) return fullDiff
    const unseenRank = item => (item.practiced === false ? 0 : item.practiced == null ? 1 : 2)
    const unseenDiff = unseenRank(a) - unseenRank(b)
    if (unseenDiff !== 0) return unseenDiff
    const infoScore = item => (item.titleEn ? 1 : 0) + (item.titleZh ? 1 : 0) + (item.avgAccuracy != null ? 1 : 0) + (item.part != null ? 1 : 0)
    return infoScore(b) - infoScore(a)
  })[0]
}

/**
 * Analyze duplicate, version-family, and topic-overlap relationships across entries.
 *
 * @param {Array<object>} entries
 * @returns {{ groups: Array<object>, versionFamilies: Array<object>, pairs: Array<object> }}
 */
export function analyzeDuplicates(entries = []) {
  const list = Array.isArray(entries) ? entries : []
  const pairs = []
  const byId = new Map()
  list.forEach((item, idx) => byId.set(getEntryId(item, idx), item))

  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i]
      const b = list[j]
      const res = classifyDuplicatePair(a, b)
      if (res.relation !== 'distinct') {
        pairs.push({
          aId: getEntryId(a, i),
          bId: getEntryId(b, j),
          aTitle: getEntryDisplayTitle(a),
          bTitle: getEntryDisplayTitle(b),
          ...res,
        })
      }
    }
  }

  // Build connected components per relation type
  const buildRelationGroups = relation => {
    const relPairs = pairs.filter(p => p.relation === relation)
    if (relPairs.length === 0) return []
    const parent = new Map()
    const find = x => {
      if (!parent.has(x)) parent.set(x, x)
      let root = x
      while (parent.get(root) !== root) root = parent.get(root)
      let cur = x
      while (parent.get(cur) !== root) {
        const next = parent.get(cur)
        parent.set(cur, root)
        cur = next
      }
      return root
    }
    const union = (x, y) => {
      const rx = find(x)
      const ry = find(y)
      if (rx !== ry) parent.set(ry, rx)
    }

    for (const p of relPairs) union(p.aId, p.bId)

    const buckets = new Map()
    for (const id of parent.keys()) {
      const root = find(id)
      if (!buckets.has(root)) buckets.set(root, [])
      buckets.get(root).push(id)
    }

    const groups = []
    let idx = 1
    for (const memberIds of buckets.values()) {
      const members = memberIds.map(id => byId.get(id)).filter(Boolean)
      const canonical = pickCanonicalEntry(members)
      const samplePair = relPairs.find(p => memberIds.includes(p.aId) && memberIds.includes(p.bId))
      groups.push({
        groupId: `${relation}-${idx}`,
        relation,
        mergeAllowed: relation === 'exact-duplicate',
        canonicalId: canonical ? getEntryId(canonical, 0) : memberIds[0],
        versionGroup: samplePair?.versionGroup || getVersionGroupKey(canonical) || null,
        memberIds,
        members,
      })
      idx += 1
    }
    return groups
  }

  const exactGroups = buildRelationGroups('exact-duplicate')
  const samePassageGroups = buildRelationGroups('same-passage-diff-questions')
  const sameTopicGroups = buildRelationGroups('same-topic-diff-passage')
  const uncertainGroups = buildRelationGroups('uncertain')
  const diffVersionGroups = buildRelationGroups('different-version')

  const versionFamilies = diffVersionGroups.map(group => {
    const versions = [...new Set(group.members.map(m => extractVersionTag(m) || 'base'))].sort()
    const rep = group.members[0]
    return {
      versionGroup: group.versionGroup || getVersionGroupKey(rep),
      baseTitle: getEntryDisplayTitle(rep),
      subject: rep?.subject || 'unknown',
      versions,
      mergeAllowed: false,
      memberIds: group.memberIds,
      members: group.members,
    }
  })

  const groups = [
    ...exactGroups,
    ...samePassageGroups,
    ...sameTopicGroups,
    ...uncertainGroups,
  ]

  return {
    groups,
    versionFamilies,
    pairs,
  }
}

function isJijingItem(item) {
  if (item?.isJijingTag === true) return true
  const combined = [item?.rawTitle, item?.titleEn, item?.titleZh, item?.source, ...(Array.isArray(item?.tags) ? item.tags : [])]
    .filter(Boolean)
    .join(' ')
  if (/(?:机经|(?<![a-z0-9])jj(?![a-z0-9]))/i.test(combined)) return true
  // If only generic isJijing boolean was set without explicit recall wording, treat as jijing
  if (item?.isJijing === true && !isRecallItem(item)) return true
  return false
}

function isRecallItem(item) {
  if (item?.isRecall === true) return true
  const combined = [item?.rawTitle, item?.titleEn, item?.titleZh, item?.source, ...(Array.isArray(item?.tags) ? item.tags : [])]
    .filter(Boolean)
    .join(' ')
  return /(?:考场回忆|真题回忆|考生回忆|回忆版|回忆|(?<![a-z0-9])recall(?![a-z0-9]))/i.test(combined)
}

/**
 * Filter out jijing/recall/exact-duplicates/rejected items and sort unseen items first.
 *
 * @param {Array<object>} entries
 * @param {{ excludeJijing?: boolean, excludeRecall?: boolean, excludeDuplicates?: boolean, preferUnseen?: boolean }} [options]
 * @returns {Array<object>}
 */
export function filterEligibleCandidates(
  entries = [],
  { excludeJijing = true, excludeRecall = true, excludeDuplicates = true, preferUnseen = true } = {},
) {
  const list = Array.isArray(entries) ? entries : []

  let filtered = list.filter(item => {
    if (!item || typeof item !== 'object') return false
    if (item.rejected === true || item.tier === 'rejected' || item.audit?.tier === 'rejected') return false
    if (excludeJijing && isJijingItem(item)) return false
    if (excludeRecall && isRecallItem(item)) return false
    return true
  })

  if (excludeDuplicates && filtered.length > 1) {
    const { groups } = analyzeDuplicates(filtered)
    const droppedIds = new Set()
    for (const group of groups) {
      if (group.relation === 'exact-duplicate' && group.mergeAllowed) {
        for (const memberId of group.memberIds) {
          if (memberId !== group.canonicalId) droppedIds.add(memberId)
        }
      }
    }
    filtered = filtered.filter((item, idx) => !droppedIds.has(getEntryId(item, idx)))
  }

  if (preferUnseen) {
    const rank = item => {
      if (item.practiced === false) return 0
      if (item.practiced == null) return 1
      return 2
    }
    filtered = filtered
      .map((item, idx) => ({ item, idx }))
      .sort((a, b) => {
        const diff = rank(a.item) - rank(b.item)
        return diff !== 0 ? diff : a.idx - b.idx
      })
      .map(wrap => wrap.item)
  }

  return filtered
}

function nonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0
}

function hasVerifiableAnswers(item) {
  if (Array.isArray(item?.answers) && item.answers.length > 0) {
    return item.answers.some(a => nonEmptyString(typeof a === 'object' ? (a?.answer ?? a?.value) : String(a ?? '')))
  }
  if (item?.answers && typeof item.answers === 'object' && !Array.isArray(item.answers)) {
    return Object.values(item.answers).some(v => nonEmptyString(String(v ?? '')))
  }
  if (Array.isArray(item?.questions) && item.questions.length > 0) {
    return item.questions.some(q => q && typeof q === 'object' && nonEmptyString(String(q.answer ?? q.correctAnswer ?? '')))
  }
  return false
}

function hasFullVerifiableContent(item) {
  if (!item || item.hasFullContent !== true) return false
  const hasMaterial = nonEmptyString(item.passage)
    || nonEmptyString(item.passageText)
    || nonEmptyString(item.transcript)
    || nonEmptyString(item.content)
    || nonEmptyString(item.prompt)
    || nonEmptyString(item.taskPrompt)

  if (!hasMaterial) return false

  if (item.subject === 'writing') {
    const hasWritingSupport = (Array.isArray(item.questions) && item.questions.length > 0)
      || hasVerifiableAnswers(item)
      || nonEmptyString(item.modelAnswer)
      || nonEmptyString(item.sampleAnswer)
      || Boolean(item.rubric)
    return hasWritingSupport
  }

  const hasQuestions = Array.isArray(item.questions) && item.questions.length > 0
  return hasQuestions && hasVerifiableAnswers(item)
}

function detectHardKnockouts(item) {
  const found = new Set()
  if (Array.isArray(item.knockouts)) {
    for (const k of item.knockouts) {
      if (nonEmptyString(k)) found.add(k.trim())
    }
  }

  if (item.answersVerifiable === false || item.unverifiableAnswers === true) {
    found.add('unverifiable-answers')
  }
  if (item.requiresVisual === true && !item.hasVisual && !nonEmptyString(item.visualUrl) && !nonEmptyString(item.diagramUrl)) {
    found.add('missing-required-visual')
  }
  if (item.audioQuestionMismatch === true || (item.subject === 'listening' && item.audioMatchesQuestions === false)) {
    found.add('audio-question-mismatch')
  }
  if (item.hasAmbiguousAnswers === true || item.ambiguousAnswers === true) {
    found.add('ambiguous-answers')
  }
  if (item.severelyIncompletePassage === true || item.passageIncomplete === true) {
    found.add('severely-incomplete-passage')
  }
  if (item.insufficientQuestionCount === true) {
    found.add('insufficient-question-count')
  } else if (Number.isInteger(item.expectedQuestionCount) && Array.isArray(item.questions) && item.questions.length < item.expectedQuestionCount) {
    found.add('insufficient-question-count')
  }
  if (item.sourceRightsClear === false || item.unclearSourceRights === true) {
    found.add('unclear-source-rights')
  }

  return [...found]
}

function computeRubricBreakdown(rawScores) {
  if (!rawScores || typeof rawScores !== 'object') return null
  const breakdown = {}
  let hasAnyNumeric = false
  let total = 0

  for (const [key, maxWeight] of Object.entries(QUALITY_RUBRIC)) {
    const raw = rawScores[key]
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      hasAnyNumeric = true
      const clamped = Math.max(0, Math.min(maxWeight, raw))
      breakdown[key] = clamped
      total += clamped
    } else {
      breakdown[key] = 0
    }
  }

  if (!hasAnyNumeric) return null
  return { breakdown, total: Math.round(total * 100) / 100 }
}

/**
 * Audit item quality against hard knockouts and the 100-point rubric.
 * Enforces the honesty invariant: items without full verifiable content
 * MUST return unassessed with qualityScore: null.
 *
 * @param {object} item
 * @returns {object}
 */
export function auditItemQuality(item) {
  if (!hasFullVerifiableContent(item)) {
    return {
      assessmentStatus: 'unassessed',
      qualityScore: null,
      tier: 'unassessed',
      tierLabel: '未评估',
      eligibleForOfficialMock: false,
      knockouts: ['missing-full-content'],
      breakdown: null,
      reason: UNASSESSED_REASON,
    }
  }

  const knockouts = detectHardKnockouts(item)
  const rawScores = item.rubricScores || item.qualityBreakdown || item.scores || null
  const scored = computeRubricBreakdown(rawScores)

  // Hard knockouts override rubric scores
  if (knockouts.length > 0) {
    return {
      assessmentStatus: 'assessed',
      qualityScore: scored ? scored.total : 0,
      tier: 'rejected',
      tierLabel: '硬门槛淘汰',
      eligibleForOfficialMock: false,
      knockouts,
      breakdown: scored ? scored.breakdown : null,
      reason: `触发硬门槛淘汰项：${knockouts.join('、')}。`,
    }
  }

  if (!scored) {
    return {
      assessmentStatus: 'unassessed',
      qualityScore: null,
      tier: 'unassessed',
      tierLabel: '未评估',
      eligibleForOfficialMock: false,
      knockouts: ['missing-rubric-scores'],
      breakdown: null,
      reason: '已有完整材料，但尚未提供百分制分项审计评分，无法自动打分。',
    }
  }

  const qualityScore = scored.total
  let tier = 'excluded'
  let tierLabel = '不进入正式模拟'
  let eligibleForOfficialMock = false

  if (qualityScore >= 85) {
    tier = 'A'
    tierLabel = '精选候选池'
    eligibleForOfficialMock = true
  } else if (qualityScore >= 70) {
    tier = 'targeted'
    tierLabel = '专项训练'
    eligibleForOfficialMock = false
  }

  return {
    assessmentStatus: 'assessed',
    qualityScore,
    tier,
    tierLabel,
    eligibleForOfficialMock,
    knockouts: [],
    breakdown: scored.breakdown,
    reason: `百分制审计总分 ${qualityScore} 分，归入${tierLabel}。`,
  }
}
