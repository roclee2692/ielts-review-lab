import { describe, expect, it } from 'vitest'
import {
  HARD_KNOCKOUTS,
  QUALITY_RUBRIC,
  analyzeDuplicates,
  auditItemQuality,
  classifyDuplicatePair,
  filterEligibleCandidates,
  fingerprintText,
  normalizeTitle,
} from './dedupAndQuality.js'

const FULL_RUBRIC_92 = {
  answerAccuracyAndEvidence: 28,
  structureAuthenticity: 18,
  materialNaturalness: 14,
  materialCompleteness: 14,
  distractorQuality: 9,
  difficultyDiscrimination: 4,
  sourceTraceability: 5,
}

function makeFullReading(overrides = {}) {
  return {
    id: 'syn-r-1',
    subject: 'reading',
    part: 1,
    titleEn: 'Synthetic Tidal Energy',
    titleZh: '合成潮汐能源',
    hasFullContent: true,
    passage: 'Synthetic passage text examining tidal turbines across coastal estuaries and long-term maintenance costs.',
    questions: [
      { id: 'q1', prompt: 'Where are tidal turbines placed?', answer: 'estuaries' },
      { id: 'q2', prompt: 'What is the primary financial factor?', answer: 'maintenance costs' },
    ],
    answers: ['estuaries', 'maintenance costs'],
    rubricScores: { ...FULL_RUBRIC_92 },
    ...overrides,
  }
}

describe('dedupAndQuality', () => {
  it('normalizes titles and produces deterministic pure-JS text fingerprints', () => {
    expect(normalizeTitle('  The History of: Glass—Part I!  ')).toBe('the history of glass part i')
    expect(normalizeTitle('城市养蜂（第二版）')).toBe('城市养蜂 第二版')
    expect(normalizeTitle(null)).toBe('')

    const fp1 = fingerprintText('The quick brown fox, jumps over the lazy dog!')
    const fp2 = fingerprintText('  the QUICK brown fox jumps over the lazy dog  ')
    const fp3 = fingerprintText('Completely unrelated passage about marine geology')
    expect(fp1).toMatch(/^fp-[0-9a-f]{16}$/)
    expect(fp1).toBe(fp2)
    expect(fp1).not.toBe(fp3)
    expect(fingerprintText('')).toBe('')
  })

  it('preserves V1/V2/V3 variants as different-version with mergeAllowed: false and shared versionGroup', () => {
    const v1 = { id: 'u1', subject: 'reading', titleEn: 'Urban Beekeeping', titleZh: '城市养蜂', version: 'V1' }
    const v2 = { id: 'u2', subject: 'reading', titleEn: 'Urban Beekeeping', titleZh: '城市养蜂', version: 'V2' }
    const v3 = { id: 'u3', subject: 'reading', titleEn: 'Urban Beekeeping', titleZh: '城市养蜂', version: 'V3' }

    const pair12 = classifyDuplicatePair(v1, v2)
    const pair23 = classifyDuplicatePair(v2, v3)

    expect(pair12.relation).toBe('different-version')
    expect(pair12.mergeAllowed).toBe(false)
    expect(pair12.versionGroup).toBe('urban beekeeping')

    expect(pair23.relation).toBe('different-version')
    expect(pair23.mergeAllowed).toBe(false)
    expect(pair23.versionGroup).toBe('urban beekeeping')

    const analysis = analyzeDuplicates([v1, v2, v3])
    expect(analysis.versionFamilies).toHaveLength(1)
    expect(analysis.versionFamilies[0].versions).toEqual(['V1', 'V2', 'V3'])
    expect(analysis.versionFamilies[0].mergeAllowed).toBe(false)
    expect(analysis.versionFamilies[0].versionGroup).toBe('urban beekeeping')
  })

  it('classifies all 5 dedup relations plus distinct accurately via multi-signal comparison', () => {
    // 1. exact-duplicate (matching passage + matching questions/answers)
    const a1 = makeFullReading({ id: 'ex-1' })
    const a2 = makeFullReading({ id: 'ex-2' })
    const exact = classifyDuplicatePair(a1, a2)
    expect(exact.relation).toBe('exact-duplicate')
    expect(exact.mergeAllowed).toBe(true)
    expect(exact.signals.passageFingerprintMatch).toBe(true)
    expect(exact.signals.questionOverlapRatio).toBe(1)
    expect(exact.signals.answerOverlapRatio).toBe(1)

    // 2. same-passage-diff-questions
    const b1 = makeFullReading({ id: 'sp-1' })
    const b2 = makeFullReading({
      id: 'sp-2',
      questions: [
        { id: 'q1', prompt: 'Which century saw first coastal prototypes?', answer: 'twentieth' },
        { id: 'q2', prompt: 'What environmental risk is mentioned?', answer: 'sediment shift' },
      ],
      answers: ['twentieth', 'sediment shift'],
    })
    const samePassageDiffQ = classifyDuplicatePair(b1, b2)
    expect(samePassageDiffQ.relation).toBe('same-passage-diff-questions')
    expect(samePassageDiffQ.mergeAllowed).toBe(false)
    expect(samePassageDiffQ.signals.passageFingerprintMatch).toBe(true)
    expect(samePassageDiffQ.signals.questionOverlapRatio).toBe(0)

    // 3. same-topic-diff-passage (different passage content, related title/topic)
    const c1 = makeFullReading({
      id: 'st-1',
      titleEn: 'Urban Beekeeping History',
      topic: 'urban-beekeeping',
      passage: 'Historical archive describing rooftop hives installed on Paris opera buildings in the 1980s.',
    })
    const c2 = makeFullReading({
      id: 'st-2',
      titleEn: 'Modern Urban Beekeeping Economics',
      topic: 'urban-beekeeping',
      passage: 'Economic survey comparing commercial honey yields and municipal zoning permits in Tokyo and Toronto.',
    })
    const sameTopic = classifyDuplicatePair(c1, c2)
    expect(sameTopic.relation).toBe('same-topic-diff-passage')
    expect(sameTopic.mergeAllowed).toBe(false)
    expect(sameTopic.signals.passageFingerprintMatch).toBe(false)

    // 4. different-version
    const d1 = { id: 'dv-1', subject: 'listening', titleEn: 'Library Orientation', version: 'V1' }
    const d2 = { id: 'dv-2', subject: 'listening', titleEn: 'Library Orientation', version: 'V2' }
    const diffVer = classifyDuplicatePair(d1, d2)
    expect(diffVer.relation).toBe('different-version')
    expect(diffVer.mergeAllowed).toBe(false)

    // 5. uncertain (moderate title similarity with no full passage proof)
    const e1 = { id: 'un-1', subject: 'reading', titleEn: 'The Evolution of Ancient Maritime Maps', titleZh: '古代海图演变' }
    const e2 = { id: 'un-2', subject: 'reading', titleEn: 'Evolution of Maritime Navigation Charts', titleZh: '航海图的发展' }
    const uncertain = classifyDuplicatePair(e1, e2)
    expect(uncertain.relation).toBe('uncertain')
    expect(uncertain.mergeAllowed).toBe(false)

    // 6. distinct
    const f1 = { id: 'di-1', subject: 'reading', titleEn: 'Ancient Pottery Kilns', titleZh: '古代陶窑' }
    const f2 = { id: 'di-2', subject: 'reading', titleEn: 'Quantum Computing Algorithms', titleZh: '量子计算算法' }
    const distinct = classifyDuplicatePair(f1, f2)
    expect(distinct.relation).toBe('distinct')
    expect(distinct.mergeAllowed).toBe(false)

    // Audio fingerprint match signal
    const l1 = { id: 'au-1', subject: 'listening', titleEn: 'Campus Tour', audioFingerprint: 'sha256:abc123' }
    const l2 = { id: 'au-2', subject: 'listening', titleEn: 'University Campus Walk', audioFingerprint: 'sha256:abc123' }
    const audioMatch = classifyDuplicatePair(l1, l2)
    expect(audioMatch.signals.audioFingerprintMatch).toBe(true)
    expect(audioMatch.relation).toBe('exact-duplicate')

    // CN/EN alias signal
    const al1 = { id: 'al-1', subject: 'reading', titleEn: 'Glassmaking Through the Ages', titleZh: '玻璃的历史' }
    const al2 = { id: 'al-2', subject: 'reading', titleEn: 'Chronicle of Glass Production', titleZh: '玻璃的历史' }
    const aliasCheck = classifyDuplicatePair(al1, al2)
    expect(aliasCheck.signals.cnEnAliasMatch).toBe(true)
  })

  it('filters out jijing, recall, exact duplicates, keeps V1/V2 variants, and prefers unseen items', () => {
    const entries = [
      { id: 'e-practiced', subject: 'reading', titleEn: 'Solar Architecture', practiced: true },
      { id: 'e-jijing', subject: 'reading', titleEn: 'Glacier Melting [机经]', isJijing: true, practiced: false },
      { id: 'e-recall', subject: 'reading', titleEn: 'Volcano Recall', isJijing: true, isRecall: true, practiced: false },
      { id: 'e-dup-1', subject: 'reading', titleEn: 'History of Paper', practiced: true },
      { id: 'e-dup-2', subject: 'reading', titleEn: 'History of Paper', practiced: false },
      { id: 'e-v1', subject: 'reading', titleEn: 'Urban Beekeeping', version: 'V1', practiced: false },
      { id: 'e-v2', subject: 'reading', titleEn: 'Urban Beekeeping', version: 'V2', practiced: null },
    ]

    const result = filterEligibleCandidates(entries)
    const ids = result.map(e => e.id)

    expect(ids).not.toContain('e-jijing')
    expect(ids).not.toContain('e-recall')
    // Duplicate collapsed to the unseen canonical copy
    expect(ids).toContain('e-dup-2')
    expect(ids).not.toContain('e-dup-1')
    // Both V1 and V2 preserved!
    expect(ids).toContain('e-v1')
    expect(ids).toContain('e-v2')
    // Unseen (practiced: false) sorted ahead of null and practiced: true
    expect(result[0].practiced).toBe(false)
    expect(result[result.length - 1].id).toBe('e-practiced')
  })

  it('exports exact 100-point rubric weights and 7 hard knockouts', () => {
    expect(QUALITY_RUBRIC).toEqual({
      answerAccuracyAndEvidence: 30,
      structureAuthenticity: 20,
      materialNaturalness: 15,
      materialCompleteness: 15,
      distractorQuality: 10,
      difficultyDiscrimination: 5,
      sourceTraceability: 5,
    })
    const weightSum = Object.values(QUALITY_RUBRIC).reduce((a, b) => a + b, 0)
    expect(weightSum).toBe(100)

    expect(HARD_KNOCKOUTS).toEqual([
      'unverifiable-answers',
      'missing-required-visual',
      'audio-question-mismatch',
      'ambiguous-answers',
      'severely-incomplete-passage',
      'insufficient-question-count',
      'unclear-source-rights',
    ])
  })

  it('HONESTY INVARIANT: refuses to score title-only items even when highFreq and avgAccuracy are present', () => {
    const titleOnly = {
      id: 'title-only-1',
      subject: 'reading',
      titleEn: 'High Frequency Passage',
      highFreq: '超高频',
      avgAccuracy: 42,
      practiced: false,
      hasFullContent: false,
      rubricScores: { ...FULL_RUBRIC_92 },
    }
    const audit = auditItemQuality(titleOnly)
    expect(audit).toMatchObject({
      assessmentStatus: 'unassessed',
      qualityScore: null,
      tier: 'unassessed',
      eligibleForOfficialMock: false,
      knockouts: ['missing-full-content'],
      reason: '仅有标题或统计信息，缺少完整原文/音频/题目与答案，无法打质量分。',
    })

    // Even if hasFullContent is mistakenly true, missing passage/questions/answers MUST still be unassessed
    const incompleteFull = {
      id: 'incomplete-1',
      subject: 'reading',
      titleEn: 'Missing Answers Passage',
      hasFullContent: true,
      passage: 'Passage text exists here.',
      questions: [{ id: 'q1', prompt: 'Q1' }],
      answers: [],
      rubricScores: { ...FULL_RUBRIC_92 },
    }
    const auditIncomplete = auditItemQuality(incompleteFull)
    expect(auditIncomplete.assessmentStatus).toBe('unassessed')
    expect(auditIncomplete.qualityScore).toBeNull()
    expect(auditIncomplete.tier).toBe('unassessed')
    expect(auditIncomplete.knockouts).toEqual(['missing-full-content'])
  })

  it('evaluates hard knockouts before rubric scores and tiers assessed items accurately', () => {
    // High rubric score (92) overridden by hard knockout
    const knockedOut = makeFullReading({
      id: 'ko-1',
      knockouts: ['ambiguous-answers'],
      requiresVisual: true,
      hasVisual: false,
    })
    const koAudit = auditItemQuality(knockedOut)
    expect(koAudit.tier).toBe('rejected')
    expect(koAudit.eligibleForOfficialMock).toBe(false)
    expect(koAudit.knockouts).toEqual(expect.arrayContaining(['ambiguous-answers', 'missing-required-visual']))

    // Tier A (>= 85)
    const tierA = auditItemQuality(makeFullReading({ id: 'tier-a' }))
    expect(tierA).toMatchObject({
      assessmentStatus: 'assessed',
      qualityScore: 92,
      tier: 'A',
      eligibleForOfficialMock: true,
      knockouts: [],
    })

    // Targeted (70..84)
    const targeted = auditItemQuality(makeFullReading({
      id: 'tier-t',
      rubricScores: {
        answerAccuracyAndEvidence: 24,
        structureAuthenticity: 16,
        materialNaturalness: 12,
        materialCompleteness: 11,
        distractorQuality: 7,
        difficultyDiscrimination: 3,
        sourceTraceability: 4,
      },
    }))
    expect(targeted.qualityScore).toBe(77)
    expect(targeted.tier).toBe('targeted')
    expect(targeted.eligibleForOfficialMock).toBe(false)

    // Excluded (< 70)
    const excluded = auditItemQuality(makeFullReading({
      id: 'tier-e',
      rubricScores: {
        answerAccuracyAndEvidence: 18,
        structureAuthenticity: 12,
        materialNaturalness: 10,
        materialCompleteness: 9,
        distractorQuality: 6,
        difficultyDiscrimination: 3,
        sourceTraceability: 2,
      },
    }))
    expect(excluded.qualityScore).toBe(60)
    expect(excluded.tier).toBe('excluded')
    expect(excluded.eligibleForOfficialMock).toBe(false)
  })
})
