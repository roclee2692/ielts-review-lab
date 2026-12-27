import { describe, expect, it } from 'vitest'
import {
  REQUIRED_DOMAINS,
  TARGET_CURATED_SETS,
  buildCuratedSets,
  replaceSetSlot,
} from './setBuilder.js'

const TIER_A_SCORES = {
  answerAccuracyAndEvidence: 29,
  structureAuthenticity: 18,
  materialNaturalness: 14,
  materialCompleteness: 14,
  distractorQuality: 9,
  difficultyDiscrimination: 4,
  sourceTraceability: 5,
}

function makeQuestions(count, prefix) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `${prefix}-q${idx + 1}`,
    prompt: `Synthetic question ${idx + 1} for ${prefix}`,
    answer: `ans-${prefix}-${idx + 1}`,
  }))
}

function makeTierAReading(index, part, overrides = {}) {
  const qCount = overrides.questionCount ?? (part === 3 ? 14 : 13)
  const id = overrides.id || `syn-read-p${part}-${index}`
  return {
    id,
    subject: 'reading',
    part,
    titleEn: overrides.titleEn || `Synthetic Reading P${part} Topic ${index}`,
    domain: overrides.domain || REQUIRED_DOMAINS[(index + part) % REQUIRED_DOMAINS.length],
    difficulty: overrides.difficulty || (part === 1 ? 'easy' : part === 2 ? 'medium' : 'hard'),
    practiced: overrides.practiced ?? false,
    hasFullContent: true,
    passage: `Synthetic full academic reading passage #${index} part ${part} discussing structured evidence and methodology.`,
    questions: makeQuestions(qCount, id),
    answers: Array.from({ length: qCount }, (_, i) => `ans-${id}-${i + 1}`),
    questionCount: qCount,
    rubricScores: { ...TIER_A_SCORES },
    ...overrides,
  }
}

function makeTierAListening(index, part, overrides = {}) {
  const qCount = overrides.questionCount ?? 10
  const accents = ['GB', 'US', 'AU']
  const id = overrides.id || `syn-list-p${part}-${index}`
  return {
    id,
    subject: 'listening',
    part,
    titleEn: overrides.titleEn || `Synthetic Listening Part ${part} Clip ${index}`,
    domain: overrides.domain || REQUIRED_DOMAINS[(index + part + 2) % REQUIRED_DOMAINS.length],
    accent: overrides.accent || accents[(index + part) % accents.length],
    difficulty: overrides.difficulty || (part <= 2 ? 'easy' : part === 3 ? 'medium' : 'hard'),
    practiced: overrides.practiced ?? false,
    hasFullContent: true,
    transcript: `Synthetic listening transcript #${index} part ${part} with dialogue and signposting cues.`,
    questions: makeQuestions(qCount, id),
    answers: Array.from({ length: qCount }, (_, i) => `ans-${id}-${i + 1}`),
    questionCount: qCount,
    rubricScores: { ...TIER_A_SCORES },
    ...overrides,
  }
}

function makeTierAWriting(index, task, overrides = {}) {
  const id = overrides.id || `syn-write-t${task}-${index}`
  return {
    id,
    subject: 'writing',
    part: task,
    titleEn: overrides.titleEn || `Synthetic Writing Task ${task} Prompt ${index}`,
    domain: overrides.domain || REQUIRED_DOMAINS[(index + task + 5) % REQUIRED_DOMAINS.length],
    difficulty: 'medium',
    practiced: overrides.practiced ?? false,
    hasFullContent: true,
    prompt: `Synthetic writing task ${task} prompt #${index} comparing trends and arguments.`,
    modelAnswer: `Synthetic Band 8 model essay for writing task ${task} prompt #${index}.`,
    rubricScores: { ...TIER_A_SCORES },
    ...overrides,
  }
}

function makeSyntheticFullPool(numSets) {
  const items = []
  for (let i = 1; i <= numSets; i += 1) {
    items.push(makeTierAReading(i, 1))
    items.push(makeTierAReading(i, 2))
    items.push(makeTierAReading(i, 3))
    items.push(makeTierAListening(i, 1))
    items.push(makeTierAListening(i, 2))
    items.push(makeTierAListening(i, 3))
    items.push(makeTierAListening(i, 4))
    items.push(makeTierAWriting(i, 1))
    items.push(makeTierAWriting(i, 2))
  }
  return items
}

describe('setBuilder', () => {
  it('exports the 10 required domains and TARGET_CURATED_SETS = 20', () => {
    expect(TARGET_CURATED_SETS).toBe(20)
    expect(REQUIRED_DOMAINS).toEqual([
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
  })

  it('HONESTY INVARIANT: returns 0 completed sets and exact gaps when only title-index items exist', () => {
    const titleOnlyPool = Array.from({ length: 120 }, (_, i) => ({
      id: `title-${i}`,
      subject: i % 2 === 0 ? 'reading' : 'listening',
      part: (i % 3) + 1,
      titleEn: `Title Only Item ${i}`,
      highFreq: '高频',
      avgAccuracy: 65,
      hasFullContent: false,
    }))

    const result = buildCuratedSets(titleOnlyPool)
    expect(result.completedCount).toBe(0)
    expect(result.targetCount).toBe(20)
    expect(result.sets).toEqual([])
    expect(result.gaps.setsRemaining).toBe(20)
    expect(result.gaps.readingPassagesNeeded).toBe(60)
    expect(result.gaps.listeningPartsNeeded).toBe(80)
    expect(result.gaps.writingTasksNeeded).toBe(40)
    expect(result.gaps.missingDomains).toEqual([...REQUIRED_DOMAINS])
    expect(result.auditSummary.unassessedCount).toBe(120)
  })

  it('builds ONLY exact completed count when pool is short and reports precise remaining gaps', () => {
    const partialPool = [
      ...makeSyntheticFullPool(2),
      // Extra reading P1 that cannot form a 3rd set without P2/P3/listening/writing
      makeTierAReading(99, 1),
    ]

    const result = buildCuratedSets(partialPool, { targetCount: 20 })
    expect(result.completedCount).toBe(2)
    expect(result.sets).toHaveLength(2)
    expect(result.gaps.setsRemaining).toBe(18)
    // P1 already has 1 extra -> needs 17, P2 needs 18, P3 needs 18 -> total 53
    expect(result.gaps.readingByPartNeeded).toEqual({ 1: 17, 2: 18, 3: 18 })
    expect(result.gaps.readingPassagesNeeded).toBe(53)
    expect(result.gaps.listeningPartsNeeded).toBe(72)
    expect(result.gaps.writingTasksNeeded).toBe(36)
  })

  it('builds 20 balanced standalone Tier-A sets, excludes Cambridge 11-14, and avoids adjacent versionGroup collisions', () => {
    const pool = makeSyntheticFullPool(20)

    // Inject Cambridge 11-14 materials and explicitly excluded IDs (must NOT enter curated sets)
    pool.push(
      makeTierAReading(501, 1, { id: 'cambridge-12-t1-p1', source: 'Cambridge 12 Test 1' }),
      makeTierAListening(502, 1, { id: 'explicit-excluded-id', examId: 'c14-test2' }),
    )

    // Add a V1/V2 pair on the exact same versionGroup in Reading P1 (both valid, must not sit in adjacent sets)
    pool[0] = makeTierAReading(1, 1, {
      id: 'syn-ver-v1',
      titleEn: 'Urban Beekeeping',
      version: 'V1',
      versionGroup: 'urban-beekeeping',
    })
    pool.push(makeTierAReading(21, 1, {
      id: 'syn-ver-v2',
      titleEn: 'Urban Beekeeping',
      version: 'V2',
      versionGroup: 'urban-beekeeping',
    }))

    const result = buildCuratedSets(pool, {
      targetCount: 20,
      excludeExamIds: ['explicit-excluded-id'],
    })

    expect(result.completedCount).toBe(20)
    expect(result.sets).toHaveLength(20)
    expect(result.gaps.setsRemaining).toBe(0)
    expect(result.gaps.missingDomains).toEqual([])
    expect(result.auditSummary.excludedCambridgeCount).toBe(2)

    const usedIds = new Set()
    for (let i = 0; i < result.sets.length; i += 1) {
      const set = result.sets[i]
      expect(set.standalone).toBe(true)
      expect(set.reading).toHaveLength(3)
      expect(set.readingQuestionCount).toBe(40)
      expect(set.listening).toHaveLength(4)
      expect(set.listeningQuestionCount).toBe(40)
      expect(set.writing).toHaveLength(2)

      const allItems = [...set.reading, ...set.listening, ...set.writing]
      for (const item of allItems) {
        expect(item.id).not.toBe('cambridge-12-t1-p1')
        expect(item.id).not.toBe('explicit-excluded-id')
        expect(usedIds.has(item.id)).toBe(false)
        usedIds.add(item.id)
      }

      // Check zero adjacent versionGroup collisions
      if (i > 0) {
        const prevVG = new Set(result.sets[i - 1].versionGroups)
        for (const vg of set.versionGroups) {
          expect(prevVG.has(vg)).toBe(false)
        }
      }
    }

    // All 10 required domains covered + all 3 listening accents covered
    for (const domain of REQUIRED_DOMAINS) {
      expect(result.domainCoverage[domain]).toBeGreaterThan(0)
    }
    expect(result.auditSummary.accentsCovered).toEqual(expect.arrayContaining(['GB', 'US', 'AU']))
  })

  it('replaceSetSlot catches wrong question total, duplicate collision, adjacent versionGroup collision, and accepts valid swap', () => {
    const built = buildCuratedSets(makeSyntheticFullPool(2), { targetCount: 2 })
    expect(built.completedCount).toBe(2)
    const [set1, set2] = built.sets

    // 1. Wrong question count (P3 needs 14Q, replacing with 12Q -> total 38 != 40)
    const wrongCountP3 = makeTierAReading(901, 3, { questionCount: 12 })
    const badCount = replaceSetSlot(set1, { subject: 'reading', slotIndex: 2, replacement: wrongCountP3 }, built.sets)
    expect(badCount.audit.valid).toBe(false)
    expect(badCount.audit.questionCount).toBe(38)
    expect(badCount.audit.completenessIssues.some(msg => msg.includes('40'))).toBe(true)

    // 2. Duplicate collision (reusing a passage already inside Set 2)
    const dupFromSet2 = set2.reading[0]
    const badDup = replaceSetSlot(set1, { subject: 'reading', slotIndex: 0, replacement: dupFromSet2 }, built.sets)
    expect(badDup.audit.valid).toBe(false)
    expect(badDup.audit.duplicateRate).toBeGreaterThan(0)

    // 3. Adjacent versionGroup collision (V2 of a topic used in adjacent Set 2)
    const set2FirstVG = set2.reading[0].versionGroup
    const adjacentCollision = makeTierAReading(902, 1, {
      id: 'syn-collision-v2',
      titleEn: set2.reading[0].titleEn,
      version: 'V2',
      versionGroup: set2FirstVG,
      questionCount: 13,
    })
    const badVer = replaceSetSlot(set1, { subject: 'reading', slotIndex: 0, replacement: adjacentCollision }, built.sets)
    expect(badVer.audit.valid).toBe(false)
    expect(badVer.audit.versionCollision).toBe(true)

    // 4. Non-Tier-A (title-only) replacement rejected
    const titleOnlyReplacement = {
      id: 'syn-title-only-swap',
      subject: 'reading',
      part: 3,
      titleEn: 'Unassessed Title Only',
      hasFullContent: false,
    }
    const badTier = replaceSetSlot(set1, { subject: 'reading', slotIndex: 2, replacement: titleOnlyReplacement }, built.sets)
    expect(badTier.audit.valid).toBe(false)
    expect(badTier.audit.completenessIssues.some(msg => msg.includes('A 档'))).toBe(true)

    // 5. Valid Tier-A swap preserving 40Q, zero duplicate, zero version collision
    const validSwapP3 = makeTierAReading(905, 3, {
      id: 'syn-valid-p3-swap',
      titleEn: 'Synthetic Deep Ocean Currents',
      versionGroup: 'deep-ocean-currents',
      questionCount: 14,
    })
    const goodSwap = replaceSetSlot(set1, { subject: 'reading', slotIndex: 2, replacement: validSwapP3 }, built.sets)
    expect(goodSwap.audit).toEqual({
      valid: true,
      questionCount: 40,
      duplicateRate: 0,
      versionCollision: false,
      completenessIssues: [],
    })
    expect(goodSwap.set.reading[2].id).toBe('syn-valid-p3-swap')
  })
})
