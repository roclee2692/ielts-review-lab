import {
  auditItemQuality,
  classifyDuplicatePair,
  filterEligibleCandidates,
  getVersionGroupKey,
  normalizeTitle,
} from './dedupAndQuality.js'

export const REQUIRED_DOMAINS = Object.freeze([
  'science',
  'environment',
  'business',
  'education',
  'history',
  'art',
  'society',
  'technology',
  'nature',
  'daily-life',
])

export const TARGET_CURATED_SETS = 20

const REQUIRED_ACCENTS = Object.freeze(['GB', 'US', 'AU'])
const READING_TARGET_QUESTIONS = 40
const LISTENING_TARGET_QUESTIONS = 40

const CAMBRIDGE_11_14_RE = /^(?:c|cambridge|剑|剑桥)\s*(?:1[1-4])(?:\b|[-_\s]|t|test)/i

function normalizeDomain(raw) {
  if (!raw) return null
  const norm = String(raw).trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (REQUIRED_DOMAINS.includes(norm)) return norm
  const aliases = {
    'daily': 'daily-life',
    'dailylife': 'daily-life',
    'everyday': 'daily-life',
    'lifestyle': 'daily-life',
    'tech': 'technology',
    'ecology': 'environment',
    'biology': 'nature',
    'wildlife': 'nature',
    'culture': 'society',
    'economics': 'business',
    'economy': 'business',
    'arts': 'art',
    'historical': 'history',
  }
  return aliases[norm] || norm
}

function normalizeAccent(raw) {
  if (!raw) return null
  const upper = String(raw).trim().toUpperCase()
  if (upper === 'UK' || upper === 'GB' || upper === 'BRITISH' || upper === 'EN-GB') return 'GB'
  if (upper === 'US' || upper === 'USA' || upper === 'AMERICAN' || upper === 'EN-US') return 'US'
  if (upper === 'AU' || upper === 'AUS' || upper === 'AUSTRALIAN' || upper === 'EN-AU') return 'AU'
  return upper
}

function normalizeDifficulty(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw <= 2 || (raw >= 4 && raw < 6)) return 1
    if (raw <= 3.5 || (raw >= 6 && raw < 7.2)) return 2
    return 3
  }
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'easy' || s === 'low' || s === '1' || s === '简单') return 1
  if (s === 'medium' || s === 'mid' || s === 'moderate' || s === '2' || s === '中等') return 2
  if (s === 'hard' || s === 'high' || s === 'difficult' || s === '3' || s === '困难') return 3
  return 2
}

function getQuestionCount(item) {
  if (!item) return 0
  if (Number.isInteger(item.questionCount) && item.questionCount > 0) return item.questionCount
  if (Array.isArray(item.questions)) return item.questions.length
  return 0
}

function getPartNumber(item) {
  if (Number.isInteger(item?.part)) return item.part
  if (Number.isInteger(item?.task)) return item.task
  if (Number.isInteger(item?.taskNumber)) return item.taskNumber
  return null
}

function isCambridge11To14(item, excludedIdSet) {
  if (!item) return false
  if (item.isCambridge11To14 === true) return true
  const checkIds = [item.id, item.examId, item.sourceExamId, item.setId].filter(Boolean)
  for (const id of checkIds) {
    if (excludedIdSet.has(String(id))) return true
    if (CAMBRIDGE_11_14_RE.test(String(id).trim())) return true
  }
  const sourceLabels = [item.source, item.sourceBook, item.series, item.collection].filter(Boolean)
  for (const label of sourceLabels) {
    if (CAMBRIDGE_11_14_RE.test(String(label).trim())) return true
  }
  return false
}

function enrichItem(item, audit) {
  const versionGroup = getVersionGroupKey(item) || normalizeTitle(item.id || '')
  return {
    ...item,
    part: getPartNumber(item),
    domain: normalizeDomain(item.domain),
    accent: normalizeAccent(item.accent),
    difficultyLevel: normalizeDifficulty(item.difficulty),
    questionCount: getQuestionCount(item),
    versionGroup,
    audit,
    qualityScore: audit.qualityScore,
    tier: audit.tier,
  }
}

function scoreCandidate(item, { usedDomainsInSet, globalDomainCounts, targetDifficulty, preferredAccents, usedAccentsInSet }) {
  let score = (item.qualityScore || 0) * 0.25
  if (item.practiced === false) score += 12
  else if (item.practiced == null) score += 6

  if (item.domain && REQUIRED_DOMAINS.includes(item.domain)) {
    const globalCount = globalDomainCounts[item.domain] || 0
    if (globalCount === 0) score += 35
    else score += Math.max(0, 14 - globalCount * 2)
    if (!usedDomainsInSet.has(item.domain)) score += 16
    else score -= 10
  }

  if (preferredAccents && item.accent) {
    if (!usedAccentsInSet.has(item.accent)) score += 18
    if (REQUIRED_ACCENTS.includes(item.accent)) score += 4
  }

  if (targetDifficulty != null) {
    const diffGap = Math.abs((item.difficultyLevel || 2) - targetDifficulty)
    score += Math.max(0, 8 - diffGap * 4)
  }

  return score
}

function pickReadingTriple(buckets, blockedVersionGroups, globalDomainCounts) {
  const rankBucket = (arr, targetDiff) => [...arr]
    .filter(item => !blockedVersionGroups.has(item.versionGroup))
    .sort((a, b) => (
      scoreCandidate(b, { usedDomainsInSet: new Set(), globalDomainCounts, targetDifficulty: targetDiff })
      - scoreCandidate(a, { usedDomainsInSet: new Set(), globalDomainCounts, targetDifficulty: targetDiff })
    ))

  const p1List = rankBucket(buckets[1], 1)
  const p2List = rankBucket(buckets[2], 2)
  const p3List = rankBucket(buckets[3], 3)

  if (!p1List.length || !p2List.length || !p3List.length) return null

  const cap1 = Math.min(p1List.length, 25)
  const cap2 = Math.min(p2List.length, 25)
  const cap3 = Math.min(p3List.length, 25)

  let best = null
  let bestScore = -Infinity

  for (let i = 0; i < cap1; i += 1) {
    const r1 = p1List[i]
    for (let j = 0; j < cap2; j += 1) {
      const r2 = p2List[j]
      if (r2.id === r1.id || r2.versionGroup === r1.versionGroup) continue
      const need3 = READING_TARGET_QUESTIONS - r1.questionCount - r2.questionCount
      if (need3 <= 0) continue

      for (let k = 0; k < cap3; k += 1) {
        const r3 = p3List[k]
        if (r3.questionCount !== need3) continue
        if (r3.id === r1.id || r3.id === r2.id) continue
        if (r3.versionGroup === r1.versionGroup || r3.versionGroup === r2.versionGroup) continue

        const domainsInSet = new Set([r1.domain, r2.domain, r3.domain].filter(Boolean))
        const comboScore = scoreCandidate(r1, { usedDomainsInSet: new Set(), globalDomainCounts, targetDifficulty: 1 })
          + scoreCandidate(r2, { usedDomainsInSet: new Set([r1.domain].filter(Boolean)), globalDomainCounts, targetDifficulty: 2 })
          + scoreCandidate(r3, { usedDomainsInSet: new Set([r1.domain, r2.domain].filter(Boolean)), globalDomainCounts, targetDifficulty: 3 })
          + domainsInSet.size * 10

        if (comboScore > bestScore) {
          bestScore = comboScore
          best = [r1, r2, r3]
        }
      }
    }
  }

  // Fallback full scan if capped top candidates didn't hit exact 40 sum
  if (!best) {
    for (const r1 of p1List) {
      for (const r2 of p2List) {
        if (r2.id === r1.id || r2.versionGroup === r1.versionGroup) continue
        const need3 = READING_TARGET_QUESTIONS - r1.questionCount - r2.questionCount
        const r3 = p3List.find(c => c.questionCount === need3 && c.id !== r1.id && c.id !== r2.id && c.versionGroup !== r1.versionGroup && c.versionGroup !== r2.versionGroup)
        if (r3) return [r1, r2, r3]
      }
    }
  }

  return best
}

function pickListeningQuad(buckets, blockedVersionGroups, setUsedDomains, globalDomainCounts) {
  const rankBucket = (arr, targetDiff, usedAccents) => [...arr]
    .filter(item => !blockedVersionGroups.has(item.versionGroup))
    .sort((a, b) => (
      scoreCandidate(b, {
        usedDomainsInSet: setUsedDomains,
        globalDomainCounts,
        targetDifficulty: targetDiff,
        preferredAccents: true,
        usedAccentsInSet: usedAccents,
      })
      - scoreCandidate(a, {
        usedDomainsInSet: setUsedDomains,
        globalDomainCounts,
        targetDifficulty: targetDiff,
        preferredAccents: true,
        usedAccentsInSet: usedAccents,
      })
    ))

  const chosen = []
  const usedIds = new Set()
  const localBlockedVG = new Set(blockedVersionGroups)
  const localDomains = new Set(setUsedDomains)
  const usedAccents = new Set()

  // Fast greedy with exact-40 completion for standard 10+10+10+10 or mixed counts
  const search = (partIdx, currentSum) => {
    if (partIdx > 4) return currentSum === LISTENING_TARGET_QUESTIONS ? [...chosen] : null
    const candidates = rankBucket(buckets[partIdx], partIdx <= 2 ? 1 : partIdx === 3 ? 2 : 3, usedAccents)
    const remainingParts = 4 - partIdx

    for (const cand of candidates) {
      if (usedIds.has(cand.id) || localBlockedVG.has(cand.versionGroup)) continue
      const nextSum = currentSum + cand.questionCount
      if (remainingParts === 0 && nextSum !== LISTENING_TARGET_QUESTIONS) continue
      if (remainingParts > 0 && nextSum >= LISTENING_TARGET_QUESTIONS) continue

      chosen.push(cand)
      usedIds.add(cand.id)
      localBlockedVG.add(cand.versionGroup)
      const hadDomain = cand.domain ? localDomains.has(cand.domain) : true
      const hadAccent = cand.accent ? usedAccents.has(cand.accent) : true
      if (cand.domain) localDomains.add(cand.domain)
      if (cand.accent) usedAccents.add(cand.accent)

      const solved = search(partIdx + 1, nextSum)
      if (solved) return solved

      chosen.pop()
      usedIds.delete(cand.id)
      localBlockedVG.delete(cand.versionGroup)
      if (cand.domain && !hadDomain) localDomains.delete(cand.domain)
      if (cand.accent && !hadAccent) usedAccents.delete(cand.accent)
    }
    return null
  }

  return search(1, 0)
}

function pickWritingPair(buckets, blockedVersionGroups, setUsedDomains, globalDomainCounts) {
  const rank = arr => [...arr]
    .filter(item => !blockedVersionGroups.has(item.versionGroup))
    .sort((a, b) => (
      scoreCandidate(b, { usedDomainsInSet: setUsedDomains, globalDomainCounts, targetDifficulty: 2 })
      - scoreCandidate(a, { usedDomainsInSet: setUsedDomains, globalDomainCounts, targetDifficulty: 2 })
    ))

  const t1List = rank(buckets[1])
  const t2List = rank(buckets[2])
  for (const w1 of t1List) {
    for (const w2 of t2List) {
      if (w2.id === w1.id || w2.versionGroup === w1.versionGroup) continue
      return [w1, w2]
    }
  }
  return null
}

function removeFromBucket(bucket, itemId) {
  const idx = bucket.findIndex(x => x.id === itemId)
  if (idx >= 0) bucket.splice(idx, 1)
}

function summarizeSetMetadata(setNumber, reading, listening, writing) {
  const allItems = [...reading, ...listening, ...writing]
  const domains = [...new Set(allItems.map(i => i.domain).filter(Boolean))]
  const accents = [...new Set(listening.map(i => i.accent).filter(Boolean))]
  const versionGroups = [...new Set(allItems.map(i => i.versionGroup).filter(Boolean))]
  const avgQuality = allItems.length > 0
    ? Math.round((allItems.reduce((sum, i) => sum + (i.qualityScore || 0), 0) / allItems.length) * 100) / 100
    : 0
  const avgDiff = allItems.length > 0
    ? Math.round((allItems.reduce((sum, i) => sum + (i.difficultyLevel || 2), 0) / allItems.length) * 100) / 100
    : 2

  return {
    id: `curated-set-${String(setNumber).padStart(2, '0')}`,
    setNumber,
    title: `精选套题 ${String(setNumber).padStart(2, '0')}`,
    standalone: true,
    collection: 'curated-20',
    reading,
    listening,
    writing,
    readingQuestionCount: reading.reduce((sum, r) => sum + getQuestionCount(r), 0),
    listeningQuestionCount: listening.reduce((sum, l) => sum + getQuestionCount(l), 0),
    domains,
    accents,
    versionGroups,
    difficultyProfile: {
      average: avgDiff,
      easy: allItems.filter(i => (i.difficultyLevel || 2) === 1).length,
      medium: allItems.filter(i => (i.difficultyLevel || 2) === 2).length,
      hard: allItems.filter(i => (i.difficultyLevel || 2) === 3).length,
    },
    averageQualityScore: avgQuality,
    tier: 'A',
  }
}

/**
 * Build up to targetCount (default 20) standalone Tier-A curated sets.
 * Never pads or fabricates sets when qualified materials are insufficient.
 *
 * @param {Array<object>} pool
 * @param {{ targetCount?: number, excludeExamIds?: string[] }} [options]
 * @returns {{ sets: Array<object>, completedCount: number, targetCount: number, gaps: object, domainCoverage: object, auditSummary: object }}
 */
export function buildCuratedSets(pool = [], { targetCount = TARGET_CURATED_SETS, excludeExamIds = [] } = {}) {
  const safeTarget = Math.max(0, Number.isInteger(targetCount) ? targetCount : TARGET_CURATED_SETS)
  const excludedIdSet = new Set((Array.isArray(excludeExamIds) ? excludeExamIds : []).map(String))
  const rawPool = Array.isArray(pool) ? pool : []

  // Step 1: Exclude Cambridge 11-14 and explicit excludeExamIds
  let excludedCambridgeCount = 0
  const nonCambridgePool = []
  for (const item of rawPool) {
    if (isCambridge11To14(item, excludedIdSet)) {
      excludedCambridgeCount += 1
    } else {
      nonCambridgePool.push(item)
    }
  }

  // Step 2: Audit every candidate honestly before eligibility & set assembly
  const auditCounts = {
    tierA: 0,
    targeted: 0,
    excluded: 0,
    rejected: 0,
    unassessed: 0,
  }

  const auditedTierA = []
  for (const item of nonCambridgePool) {
    const audit = auditItemQuality(item)
    if (audit.tier === 'A') {
      auditCounts.tierA += 1
      auditedTierA.push(enrichItem(item, audit))
    } else if (audit.tier === 'targeted') {
      auditCounts.targeted += 1
    } else if (audit.tier === 'excluded') {
      auditCounts.excluded += 1
    } else if (audit.tier === 'rejected') {
      auditCounts.rejected += 1
    } else {
      auditCounts.unassessed += 1
    }
  }

  // Step 3: Exclude jijing/recall/exact-duplicates and sort unseen first
  const eligible = filterEligibleCandidates(auditedTierA, {
    excludeJijing: true,
    excludeRecall: true,
    excludeDuplicates: true,
    preferUnseen: true,
  })

  const readingBuckets = { 1: [], 2: [], 3: [] }
  const listeningBuckets = { 1: [], 2: [], 3: [], 4: [] }
  const writingBuckets = { 1: [], 2: [] }

  for (const item of eligible) {
    if (item.subject === 'reading' && readingBuckets[item.part]) {
      readingBuckets[item.part].push(item)
    } else if (item.subject === 'listening' && listeningBuckets[item.part]) {
      listeningBuckets[item.part].push(item)
    } else if (item.subject === 'writing' && writingBuckets[item.part]) {
      writingBuckets[item.part].push(item)
    }
  }

  const domainCoverage = {}
  for (const domain of REQUIRED_DOMAINS) domainCoverage[domain] = 0

  const sets = []
  let prevSetVersionGroups = new Set()

  for (let setIdx = 1; setIdx <= safeTarget; setIdx += 1) {
    const reading = pickReadingTriple(readingBuckets, prevSetVersionGroups, domainCoverage)
    if (!reading) break

    const setBlockedVG = new Set([
      ...prevSetVersionGroups,
      ...reading.map(r => r.versionGroup),
    ])
    const setUsedDomains = new Set(reading.map(r => r.domain).filter(Boolean))

    const listening = pickListeningQuad(listeningBuckets, setBlockedVG, setUsedDomains, domainCoverage)
    if (!listening) break

    for (const l of listening) {
      setBlockedVG.add(l.versionGroup)
      if (l.domain) setUsedDomains.add(l.domain)
    }

    const writing = pickWritingPair(writingBuckets, setBlockedVG, setUsedDomains, domainCoverage)
    if (!writing) break

    // Commit chosen items and remove from buckets
    for (const r of reading) removeFromBucket(readingBuckets[r.part], r.id)
    for (const l of listening) removeFromBucket(listeningBuckets[l.part], l.id)
    for (const w of writing) removeFromBucket(writingBuckets[w.part], w.id)

    const builtSet = summarizeSetMetadata(setIdx, reading, listening, writing)
    sets.push(builtSet)

    for (const item of [...reading, ...listening, ...writing]) {
      if (item.domain && Object.hasOwn(domainCoverage, item.domain)) {
        domainCoverage[item.domain] += 1
      }
    }

    prevSetVersionGroups = new Set(builtSet.versionGroups)
  }

  const completedCount = sets.length
  const setsRemaining = Math.max(0, safeTarget - completedCount)

  const readingByPartNeeded = {
    1: Math.max(0, setsRemaining - readingBuckets[1].length),
    2: Math.max(0, setsRemaining - readingBuckets[2].length),
    3: Math.max(0, setsRemaining - readingBuckets[3].length),
  }
  const listeningByPartNeeded = {
    1: Math.max(0, setsRemaining - listeningBuckets[1].length),
    2: Math.max(0, setsRemaining - listeningBuckets[2].length),
    3: Math.max(0, setsRemaining - listeningBuckets[3].length),
    4: Math.max(0, setsRemaining - listeningBuckets[4].length),
  }
  const writingByTaskNeeded = {
    1: Math.max(0, setsRemaining - writingBuckets[1].length),
    2: Math.max(0, setsRemaining - writingBuckets[2].length),
  }

  const missingDomains = REQUIRED_DOMAINS.filter(d => domainCoverage[d] === 0)
  const coveredAccents = [...new Set(sets.flatMap(s => s.accents))]
  const missingAccents = REQUIRED_ACCENTS.filter(a => !coveredAccents.includes(a))

  const gaps = {
    setsRemaining,
    readingPassagesNeeded: readingByPartNeeded[1] + readingByPartNeeded[2] + readingByPartNeeded[3],
    readingByPartNeeded,
    listeningPartsNeeded: listeningByPartNeeded[1] + listeningByPartNeeded[2] + listeningByPartNeeded[3] + listeningByPartNeeded[4],
    listeningByPartNeeded,
    writingTasksNeeded: writingByTaskNeeded[1] + writingByTaskNeeded[2],
    writingByTaskNeeded,
    missingDomains,
    missingAccents,
  }

  const avgQualityScore = completedCount > 0
    ? Math.round((sets.reduce((sum, s) => sum + s.averageQualityScore, 0) / completedCount) * 100) / 100
    : null

  const auditSummary = {
    totalPoolCount: rawPool.length,
    excludedCambridgeCount,
    eligibleTierACount: eligible.length,
    tierACount: auditCounts.tierA,
    targetedCount: auditCounts.targeted,
    excludedCount: auditCounts.excluded,
    rejectedCount: auditCounts.rejected,
    unassessedCount: auditCounts.unassessed,
    completedSets: completedCount,
    targetSets: safeTarget,
    domainsCoveredCount: REQUIRED_DOMAINS.length - missingDomains.length,
    accentsCovered: coveredAccents,
    averageQualityScore: avgQualityScore,
    duplicateRate: 0,
    adjacentVersionCollisions: 0,
  }

  return {
    sets,
    completedCount,
    targetCount: safeTarget,
    gaps,
    domainCoverage,
    auditSummary,
  }
}

function getAllItemsOfSet(set) {
  return [
    ...(Array.isArray(set?.reading) ? set.reading : []),
    ...(Array.isArray(set?.listening) ? set.listening : []),
    ...(Array.isArray(set?.writing) ? set.writing : []),
  ]
}

function findAdjacentSets(targetSet, allSets) {
  if (!Array.isArray(allSets) || allSets.length === 0) return []
  const idx = allSets.findIndex(s => s && s.id === targetSet?.id)
  if (idx >= 0) {
    const adjacent = []
    if (idx > 0 && allSets[idx - 1]) adjacent.push(allSets[idx - 1])
    if (idx < allSets.length - 1 && allSets[idx + 1]) adjacent.push(allSets[idx + 1])
    return adjacent
  }
  if (Number.isInteger(targetSet?.setNumber)) {
    return allSets.filter(
      s => s && s.id !== targetSet.id && Number.isInteger(s.setNumber) && Math.abs(s.setNumber - targetSet.setNumber) === 1,
    )
  }
  return []
}

/**
 * Replace a single Reading passage, Listening part, or Writing task in a set
 * and immediately run a live audit checking question counts, Tier-A status,
 * duplicates, and same/adjacent-set versionGroup collisions.
 *
 * @param {object} set
 * @param {{ subject: 'reading'|'listening'|'writing', slotIndex: number, replacement: object }} change
 * @param {Array<object>} [allSets]
 * @returns {{ set: object, audit: { valid: boolean, questionCount: number, duplicateRate: number, versionCollision: boolean, completenessIssues: string[] } }}
 */
export function replaceSetSlot(set, { subject, slotIndex, replacement }, allSets = []) {
  const completenessIssues = []
  const slotLimits = { reading: 3, listening: 4, writing: 2 }

  if (!set || !Object.hasOwn(slotLimits, subject)) {
    return {
      set,
      audit: {
        valid: false,
        questionCount: 0,
        duplicateRate: 0,
        versionCollision: false,
        completenessIssues: [`不支持的科目槽位：${String(subject)}。`],
      },
    }
  }

  const maxSlots = slotLimits[subject]
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= maxSlots) {
    return {
      set,
      audit: {
        valid: false,
        questionCount: 0,
        duplicateRate: 0,
        versionCollision: false,
        completenessIssues: [`槽位索引 ${String(slotIndex)} 超出 ${subject} 允许范围（0..${maxSlots - 1}）。`],
      },
    }
  }

  if (!replacement || typeof replacement !== 'object') {
    return {
      set,
      audit: {
        valid: false,
        questionCount: 0,
        duplicateRate: 0,
        versionCollision: false,
        completenessIssues: ['替换材料为空。'],
      },
    }
  }

  const repAudit = auditItemQuality(replacement)
  const enrichedReplacement = enrichItem(replacement, repAudit)

  const nextReading = Array.isArray(set.reading) ? [...set.reading] : []
  const nextListening = Array.isArray(set.listening) ? [...set.listening] : []
  const nextWriting = Array.isArray(set.writing) ? [...set.writing] : []

  if (subject === 'reading') nextReading[slotIndex] = enrichedReplacement
  else if (subject === 'listening') nextListening[slotIndex] = enrichedReplacement
  else if (subject === 'writing') nextWriting[slotIndex] = enrichedReplacement

  const nextSet = {
    ...set,
    ...summarizeSetMetadata(set.setNumber || 1, nextReading.filter(Boolean), nextListening.filter(Boolean), nextWriting.filter(Boolean)),
    id: set.id || `curated-set-${String(set.setNumber || 1).padStart(2, '0')}`,
    title: set.title || `精选套题 ${String(set.setNumber || 1).padStart(2, '0')}`,
  }

  // 1. Subject & slot part match
  if (enrichedReplacement.subject && enrichedReplacement.subject !== subject) {
    completenessIssues.push(`科目不匹配：槽位要求 ${subject}，替换材料为 ${enrichedReplacement.subject}。`)
  }
  const expectedPart = slotIndex + 1
  if (enrichedReplacement.part != null && enrichedReplacement.part !== expectedPart) {
    completenessIssues.push(`部分编号不匹配：槽位需要 Part/Task ${expectedPart}，替换材料为 ${enrichedReplacement.part}。`)
  }

  // 2. Tier-A quality gate
  if (repAudit.tier !== 'A') {
    completenessIssues.push(`替换材料未达到 A 档质量要求（当前：${repAudit.tierLabel || repAudit.tier}，${repAudit.reason}）。`)
  }

  // 3. Section completeness & exact question totals
  if (nextReading.filter(Boolean).length !== 3) {
    completenessIssues.push(`阅读篇数不完整：当前 ${nextReading.filter(Boolean).length} / 3 篇。`)
  }
  if (nextSet.readingQuestionCount !== READING_TARGET_QUESTIONS) {
    completenessIssues.push(`阅读总题数必须为 ${READING_TARGET_QUESTIONS} 题，当前为 ${nextSet.readingQuestionCount} 题。`)
  }
  if (nextListening.filter(Boolean).length !== 4) {
    completenessIssues.push(`听力部分不完整：当前 ${nextListening.filter(Boolean).length} / 4 部分。`)
  }
  if (nextSet.listeningQuestionCount !== LISTENING_TARGET_QUESTIONS) {
    completenessIssues.push(`听力总题数必须为 ${LISTENING_TARGET_QUESTIONS} 题，当前为 ${nextSet.listeningQuestionCount} 题。`)
  }
  if (nextWriting.filter(Boolean).length !== 2) {
    completenessIssues.push(`写作任务不完整：当前 ${nextWriting.filter(Boolean).length} / 2 个任务。`)
  }

  // 4. Duplicate check within nextSet AND across allSets
  const setItems = getAllItemsOfSet(nextSet)
  const otherSets = (Array.isArray(allSets) ? allSets : []).filter(s => s && s.id !== set.id)
  const otherItems = otherSets.flatMap(getAllItemsOfSet)

  let duplicateSlotCount = 0
  for (let i = 0; i < setItems.length; i += 1) {
    const item = setItems[i]
    let isDup = false

    for (let j = 0; j < setItems.length; j += 1) {
      if (i === j) continue
      const peer = setItems[j]
      if (item.id && peer.id && item.id === peer.id) {
        isDup = true
        break
      }
      if (classifyDuplicatePair(item, peer).relation === 'exact-duplicate') {
        isDup = true
        break
      }
    }

    if (!isDup) {
      for (const external of otherItems) {
        if ((item.id && external.id && item.id === external.id) || classifyDuplicatePair(item, external).relation === 'exact-duplicate') {
          isDup = true
          break
        }
      }
    }

    if (isDup) duplicateSlotCount += 1
  }

  const duplicateRate = setItems.length > 0
    ? Math.round((duplicateSlotCount / setItems.length) * 1000) / 1000
    : 0

  if (duplicateRate > 0) {
    completenessIssues.push(`检测到重复题目（重复占比 ${(duplicateRate * 100).toFixed(1)}%），替换材料与当前或已有套题冲突。`)
  }

  // 5. Same-set & adjacent-set versionGroup collision check
  let versionCollision = false
  const seenVG = new Set()
  for (const item of setItems) {
    const vg = item.versionGroup || getVersionGroupKey(item)
    if (!vg) continue
    if (seenVG.has(vg)) {
      versionCollision = true
      completenessIssues.push(`同套题内存在重复版本族（versionGroup: ${vg}）。`)
      break
    }
    seenVG.add(vg)
  }

  const adjacentSets = findAdjacentSets(set, allSets)
  for (const adj of adjacentSets) {
    const adjVGs = new Set(getAllItemsOfSet(adj).map(i => i.versionGroup || getVersionGroupKey(i)).filter(Boolean))
    for (const vg of seenVG) {
      if (adjVGs.has(vg)) {
        versionCollision = true
        completenessIssues.push(`与相邻套题（${adj.title || adj.id}）存在版本族碰撞（versionGroup: ${vg}）。`)
      }
    }
  }

  const questionCount = subject === 'reading'
    ? nextSet.readingQuestionCount
    : subject === 'listening'
      ? nextSet.listeningQuestionCount
      : nextWriting.filter(Boolean).length

  return {
    set: nextSet,
    audit: {
      valid: completenessIssues.length === 0 && duplicateRate === 0 && !versionCollision,
      questionCount,
      duplicateRate,
      versionCollision,
      completenessIssues,
    },
  }
}
