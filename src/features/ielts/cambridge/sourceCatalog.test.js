import { describe, expect, it } from 'vitest'
import { judgeAnswer } from '../core/judge.js'
import { compose, passage } from '../mock/exam.js'
import { C14_T1_SAMPLE_EXAM } from './c14t1Sample.js'
import {
  AUDIO_GRADES,
  CAMBRIDGE_11_14_CATALOG,
  CAMBRIDGE_21_OPTIONAL_CATALOG,
  CAMBRIDGE_POLICY,
  OFFICIAL_REFERENCE_SOURCES,
  summarizeCambridgeInventory,
} from './sourceCatalog.js'

describe('Cambridge sourceCatalog policy & manifest', () => {
  it('enforces Academic-only Tier S Cambridge 11–14, excludes 15–20 by default, and keeps 2 optional C21 slots', () => {
    expect(CAMBRIDGE_POLICY.academicOnly).toBe(true)
    expect(CAMBRIDGE_POLICY.examModule).toBe('Academic')
    expect(CAMBRIDGE_POLICY.tierS.books).toEqual([11, 12, 13, 14])
    expect(CAMBRIDGE_POLICY.tierS.targetTests).toBe(16)
    expect(CAMBRIDGE_POLICY.tierS.readingPassagesTarget).toBe(48)
    expect(CAMBRIDGE_POLICY.tierS.readingQuestionsTarget).toBe(640)
    expect(CAMBRIDGE_POLICY.tierS.listeningPartsTarget).toBe(64)
    expect(CAMBRIDGE_POLICY.tierS.listeningQuestionsTarget).toBe(640)
    expect(CAMBRIDGE_POLICY.tierS.writingTask1Target).toBe(16)
    expect(CAMBRIDGE_POLICY.tierS.writingTask2Target).toBe(16)
    expect(CAMBRIDGE_POLICY.excludedBooksByDefault).toEqual([15, 16, 17, 18, 19, 20])

    expect(CAMBRIDGE_POLICY.optionalSlots.map(slot => slot.id)).toEqual(['c21-t3', 'c21-t4'])
    expect(CAMBRIDGE_POLICY.optionalSlots.every(slot => slot.optional === true)).toBe(true)
    expect(CAMBRIDGE_21_OPTIONAL_CATALOG).toHaveLength(18)
    expect(CAMBRIDGE_21_OPTIONAL_CATALOG.every(item => item.optional === true && item.book === 21)).toBe(true)
  })

  it('builds a complete 16-test × 9-section manifest with required honest default fields', () => {
    expect(CAMBRIDGE_11_14_CATALOG).toHaveLength(144)

    const readingEntries = CAMBRIDGE_11_14_CATALOG.filter(item => item.subject === 'reading')
    const listeningEntries = CAMBRIDGE_11_14_CATALOG.filter(item => item.subject === 'listening')
    const writingEntries = CAMBRIDGE_11_14_CATALOG.filter(item => item.subject === 'writing')

    expect(readingEntries).toHaveLength(48)
    expect(listeningEntries).toHaveLength(64)
    expect(writingEntries).toHaveLength(32)
    expect(readingEntries.reduce((sum, item) => sum + item.questionTarget, 0)).toBe(640)
    expect(listeningEntries.reduce((sum, item) => sum + item.questionTarget, 0)).toBe(640)

    for (const item of CAMBRIDGE_11_14_CATALOG) {
      expect(item).toMatchObject({
        availability: 'missing-local-import-required',
        verificationStatus: 'unimported',
        audioGrade: null,
        contentHash: null,
      })
      expect(item.id).toMatch(/^c1[1-4]-t[1-4]-(r[1-3]|l[1-4]|w[1-2])$/)
      expect(item.title).toContain(`Cambridge IELTS ${item.book}`)
      expect(item.source).toContain('Cambridge')
      expect(item.sourceUrl).toMatch(/^https:\/\//)
      expect(item.license).toBeTruthy()
      expect([13, 14, 10, 1]).toContain(item.questionTarget)
    }
  })

  it('defines exact A/B/C audio grades and official reference links', () => {
    expect(AUDIO_GRADES.A.label).toBe('与题目匹配的正版原始录音（可用于正式原声模考）')
    expect(AUDIO_GRADES.A.eligibleForOfficialExam).toBe(true)
    expect(AUDIO_GRADES.B.label).toBe('授权文本生成的多角色神经合成音频（仅练习，不计入原声正式模考成绩）')
    expect(AUDIO_GRADES.B.eligibleForOfficialExam).toBe(false)
    expect(AUDIO_GRADES.C.label).toBe('C 级合成语音（仅临时练习，不计入原声正式模考成绩）')
    expect(AUDIO_GRADES.C.shortLabel).toBe('C 级 · 合成语音')
    expect(AUDIO_GRADES.C.description).toContain('Kokoro TTS')
    expect(AUDIO_GRADES.C.description).toContain('系统 TTS')
    expect(AUDIO_GRADES.C.eligibleForOfficialExam).toBe(false)

    expect(OFFICIAL_REFERENCE_SOURCES.length).toBeGreaterThanOrEqual(7)
    expect(OFFICIAL_REFERENCE_SOURCES.some(s => s.url.includes('ielts.org') && s.id.includes('academic'))).toBe(true)
    expect(OFFICIAL_REFERENCE_SOURCES.some(s => s.url.includes('listening'))).toBe(true)
    expect(OFFICIAL_REFERENCE_SOURCES.filter(s => s.category === 'cambridge-publication')).toHaveLength(4)
  })
})

describe('summarizeCambridgeInventory honesty guarantees', () => {
  it('reports strictly 0 verified real tests/questions/audio when nothing is imported or when synthetic samples are passed', () => {
    const emptySummary = summarizeCambridgeInventory(CAMBRIDGE_11_14_CATALOG, {})
    expect(emptySummary.targetTests).toBe(16)
    expect(emptySummary.verifiedRealTests).toBe(0)
    expect(emptySummary.verifiedRealQuestions).toBe(0)
    expect(emptySummary.verifiedRealAudioTracks).toBe(0)
    expect(emptySummary.incompleteTests).toBe(0)
    expect(emptySummary.missingResourceSlots).toBe(144)

    // Injecting C14-T1 synthetic sample and unverified placeholders must STILL yield 0 real counts
    const taintedImports = {
      [C14_T1_SAMPLE_EXAM.id]: C14_T1_SAMPLE_EXAM,
      'c14-t1': {
        testId: 'c14-t1',
        book: 14,
        test: 1,
        isSyntheticSample: true,
        tier: 'sample',
        qualityStatus: 'sample',
        sections: {
          R1: {
            isSyntheticSample: true,
            verificationStatus: 'verified',
            contentHash: 'fakehash',
            verifiedQuestionCount: 13,
          },
          L1: {
            isSyntheticSample: true,
            verificationStatus: 'verified',
            contentHash: 'fakehash2',
            verifiedQuestionCount: 10,
            audioGrade: 'A',
            audioHash: 'fakeaudio',
          },
        },
      },
      'c13-t1-r1': {
        verificationStatus: 'ocr-review-required',
        ocrReviewRequired: true,
        contentHash: 'scannedhash',
        verifiedQuestionCount: 13,
      },
    }

    const honestSummary = summarizeCambridgeInventory(CAMBRIDGE_11_14_CATALOG, taintedImports)
    expect(honestSummary.verifiedRealTests).toBe(0)
    expect(honestSummary.verifiedRealQuestions).toBe(0)
    expect(honestSummary.verifiedRealAudioTracks).toBe(0)
    expect(honestSummary.syntheticSamplesExcluded).toBeGreaterThanOrEqual(2)
  })

  it('distinguishes partial imports, B/C-grade audio, and a fully verified real test with A-grade audio', () => {
    const partialImports = {
      'c14-t1': {
        testId: 'c14-t1',
        book: 14,
        test: 1,
        sections: {
          R1: { verificationStatus: 'verified', contentHash: 'h-r1', verifiedQuestionCount: 13 },
          L1: {
            verificationStatus: 'verified',
            contentHash: 'h-l1',
            verifiedQuestionCount: 10,
            audioGrade: 'B',
            audioHash: 'h-audio-b',
          },
        },
      },
    }

    const partial = summarizeCambridgeInventory(CAMBRIDGE_11_14_CATALOG, partialImports)
    expect(partial.verifiedRealTests).toBe(0)
    expect(partial.incompleteTests).toBe(1)
    expect(partial.verifiedRealQuestions).toBe(23)
    expect(partial.verifiedRealAudioTracks).toBe(0)
    expect(partial.practiceAudioTracks).toBe(1)
    expect(partial.missingResourceSlots).toBe(143)

    const fullTestSections = {
      R1: { verificationStatus: 'verified', contentHash: 'h1', verifiedQuestionCount: 13 },
      R2: { verificationStatus: 'verified', contentHash: 'h2', verifiedQuestionCount: 13 },
      R3: { verificationStatus: 'verified', contentHash: 'h3', verifiedQuestionCount: 14 },
      L1: { verificationStatus: 'verified', contentHash: 'h4', verifiedQuestionCount: 10, audioGrade: 'A', audioHash: 'a1' },
      L2: { verificationStatus: 'verified', contentHash: 'h5', verifiedQuestionCount: 10, audioGrade: 'A', audioHash: 'a2' },
      L3: { verificationStatus: 'verified', contentHash: 'h6', verifiedQuestionCount: 10, audioGrade: 'A', audioHash: 'a3' },
      L4: { verificationStatus: 'verified', contentHash: 'h7', verifiedQuestionCount: 10, audioGrade: 'A', audioHash: 'a4' },
      W1: { verificationStatus: 'verified', contentHash: 'h8', prompt: 'Chart prompt', images: [{ name: 'w1.png' }] },
      W2: { verificationStatus: 'verified', contentHash: 'h9', prompt: 'Essay prompt' },
    }

    const full = summarizeCambridgeInventory(CAMBRIDGE_11_14_CATALOG, {
      'c14-t1': { testId: 'c14-t1', book: 14, test: 1, sections: fullTestSections },
    })
    expect(full.verifiedRealTests).toBe(1)
    expect(full.incompleteTests).toBe(0)
    expect(full.verifiedRealQuestions).toBe(80)
    expect(full.verifiedRealAudioTracks).toBe(4)
    expect(full.missingResourceSlots).toBe(135)
  })
})

describe('C14_T1_SAMPLE_EXAM structural integrity', () => {
  it('is explicitly marked as a non-copyright synthetic sample with 40L + 40R + 2W', () => {
    expect(C14_T1_SAMPLE_EXAM.id).toBe('sample-c14-t1-template')
    expect(C14_T1_SAMPLE_EXAM.isSyntheticSample).toBe(true)
    expect(C14_T1_SAMPLE_EXAM.tier).toBe('sample')
    expect(C14_T1_SAMPLE_EXAM.qualityStatus).toBe('sample')
    expect(C14_T1_SAMPLE_EXAM.audioGrade).toBe('C')
    expect(C14_T1_SAMPLE_EXAM.title).toContain('原创合成')

    // Listening: 4 parts, 40 questions numbered 1..40, Part 2 SVG map
    expect(C14_T1_SAMPLE_EXAM.listening.parts).toHaveLength(4)
    const listeningQuestions = C14_T1_SAMPLE_EXAM.listening.parts.flatMap(p => p.questions)
    expect(listeningQuestions).toHaveLength(40)
    expect(listeningQuestions.map(q => q.number)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
    expect(C14_T1_SAMPLE_EXAM.listening.parts[1].diagramSvg).toContain('<svg')
    for (const part of C14_T1_SAMPLE_EXAM.listening.parts) {
      expect(part.transcript.length).toBeGreaterThan(200)
      expect(part.cueTimestamps).toHaveLength(10)
      expect(part.accents.length).toBeGreaterThanOrEqual(1)
      expect(part.audioGrade).toBe('C')
      for (const q of part.questions) {
        const variants = q.type === 'mcq-multi' ? [String(q.key)] : String(q.key).split('/')
        for (const variant of variants) {
          expect(judgeAnswer(q, variant).correct).toBe(true)
        }
      }
    }

    // Reading: 3 passages (13 + 13 + 14 = 40), compatible with mock/exam.js & judgeAnswer
    expect(C14_T1_SAMPLE_EXAM.reading.passages).toHaveLength(3)
    const readingQuestions = C14_T1_SAMPLE_EXAM.reading.passages.flatMap(p => p.questions)
    expect(readingQuestions).toHaveLength(40)
    expect(readingQuestions.map(q => q.number)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))

    const readingTypes = new Set(readingQuestions.map(q => q.type))
    expect([...readingTypes].sort()).toEqual(['gap', 'matching', 'mcq', 'mcq-multi', 'tfng', 'ynng'])

    for (const p of C14_T1_SAMPLE_EXAM.reading.passages) {
      for (const q of p.questions) {
        expect(q.explanation).toBeTruthy()
        expect(p.passage).toContain(q.quote)
        const verdict = judgeAnswer(q, q.key)
        expect(verdict.correct).toBe(true)
      }
    }

    const validatedPaper = compose(C14_T1_SAMPLE_EXAM.reading.passages.map(p => passage(p)))
    expect(validatedPaper).toHaveLength(3)

    // Writing: Task 1 (SVG chart, minWords 150) & Task 2 (minWords 250)
    expect(C14_T1_SAMPLE_EXAM.writing.task1.minWords).toBe(150)
    expect(C14_T1_SAMPLE_EXAM.writing.task1.chartSvg).toContain('<svg')
    expect(C14_T1_SAMPLE_EXAM.writing.task1.chartData.rows.length).toBeGreaterThanOrEqual(3)
    expect(C14_T1_SAMPLE_EXAM.writing.task2.minWords).toBe(250)
  })
})
