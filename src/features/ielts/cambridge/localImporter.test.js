import { describe, expect, it } from 'vitest'
import {
  CAMBRIDGE_IMPORTS_STORAGE_KEY,
  attachSupplementMedia,
  classifyImportFile,
  commitImportBatch,
  computeContentHash,
  inspectImportBatch,
  loadCambridgeImports,
  saveCambridgeImports,
  validateAudioTrackSpec,
} from './localImporter.js'

function makeQuestions(start, end, type = 'gap') {
  return Array.from({ length: end - start + 1 }, (_, i) => {
    const number = start + i
    if (type === 'tfng') {
      return { number, type: 'tfng', prompt: `Statement ${number}`, key: number % 2 === 0 ? 'TRUE' : 'FALSE' }
    }
    return { number, type: 'gap', prompt: `Blank ${number} ______`, key: `word${number}` }
  })
}

describe('classifyImportFile', () => {
  it('recognizes format, Book 11–14 / 21, Test 1–4, Section, and Question range from folder paths and names', () => {
    const readingFile = classifyImportFile({
      name: 'Passage1_Q1-13.json',
      webkitRelativePath: 'Cambridge IELTS 14/Test 2/Reading/Passage1_Q1-13.json',
      content: JSON.stringify({ passage: 'Original local text', questions: makeQuestions(1, 13) }),
    })
    expect(readingFile).toMatchObject({
      format: 'json',
      book: 14,
      test: 2,
      section: 'R1',
      subject: 'reading',
      testId: 'c14-t2',
      sectionId: 'c14-t2-r1',
      questionRange: [1, 13],
      isSupportedBook: true,
      isExcludedByPolicy: false,
    })

    const listeningAudio = classifyImportFile({
      name: 'Track_Part3.m4a',
      webkitRelativePath: 'Cam12/T4/Listening/Track_Part3.m4a',
    })
    expect(listeningAudio).toMatchObject({
      format: 'm4a',
      mediaKind: 'audio',
      book: 12,
      test: 4,
      section: 'L3',
      subject: 'listening',
      testId: 'c12-t4',
    })

    // Writing Task 1 must not be mistaken for Test 1 when path specifies Test 3
    const writingChart = classifyImportFile({
      name: 'Writing_Task1_chart.png',
      webkitRelativePath: '剑11/Test 3/Writing_Task1_chart.png',
    })
    expect(writingChart).toMatchObject({
      format: 'image',
      book: 11,
      test: 3,
      section: 'W1',
      subject: 'writing',
      testId: 'c11-t3',
    })

    const c21Slot = classifyImportFile({
      name: 'C21_T3_R2.txt',
      webkitRelativePath: 'Cambridge 21/Test 3/C21_T3_R2.txt',
      content: 'Q14. Sample line\nQ26. End line',
    })
    expect(c21Slot).toMatchObject({
      format: 'txt',
      book: 21,
      test: 3,
      section: 'R2',
      bookTier: 'optional',
      isSupportedBook: true,
      isExcludedByPolicy: false,
    })

    const excludedBook = classifyImportFile({
      name: 'Cam17_Test1_R1.pdf',
      webkitRelativePath: 'Cambridge 17/Test 1/Cam17_Test1_R1.pdf',
    })
    expect(excludedBook.book).toBe(17)
    expect(excludedBook.isExcludedByPolicy).toBe(true)
    expect(excludedBook.isSupportedBook).toBe(false)
  })
})

describe('validateAudioTrackSpec', () => {
  it('accepts valid A-grade MP3/M4A/WAV tracks for official exam and blocks invalid specs', () => {
    const goodA = validateAudioTrackSpec({
      name: 'C14_T1_L1.mp3',
      mimeType: 'audio/mpeg',
      section: 'L1',
      durationSeconds: 390,
      audioGrade: 'A',
    })
    expect(goodA.valid).toBe(true)
    expect(goodA.eligibleForOfficialExam).toBe(true)
    expect(goodA.grade).toBe('A')

    const badDuration = validateAudioTrackSpec({
      name: 'C14_T1_L1.wav',
      mimeType: 'audio/wav',
      section: 'L1',
      durationSeconds: 0,
      audioGrade: 'A',
    })
    expect(badDuration.valid).toBe(false)
    expect(badDuration.eligibleForOfficialExam).toBe(false)

    const badFormat = validateAudioTrackSpec({
      name: 'C14_T1_L1.ogg',
      mimeType: 'audio/ogg',
      section: 'L1',
      durationSeconds: 320,
      audioGrade: 'A',
    })
    expect(badFormat.valid).toBe(false)
  })

  it('validates B-grade synthetic multi-speaker metadata and strictly blocks B/C from official exam', () => {
    const validB = validateAudioTrackSpec({
      name: 'C14_T1_L1_synth.mp3',
      mimeType: 'audio/mpeg',
      section: 'L1',
      durationSeconds: 360,
      audioGrade: 'B',
      voiceMeta: {
        speakers: [
          { role: 'Agent', accent: 'GB', voiceId: 'en-GB-neural-1' },
          { role: 'Caller', accent: 'AU', voiceId: 'en-AU-neural-2' },
        ],
        turns: [
          { role: 'Agent', text: 'Hello' },
          { role: 'Caller', text: 'Hi' },
        ],
        pauses: { preSectionSeconds: 20, reviewSeconds: 30 },
      },
    })
    expect(validB.valid).toBe(true)
    expect(validB.grade).toBe('B')
    expect(validB.eligibleForOfficialExam).toBe(false)

    const invalidB = validateAudioTrackSpec({
      name: 'C14_T1_L3_synth.mp3',
      mimeType: 'audio/mpeg',
      section: 'L3',
      durationSeconds: 380,
      audioGrade: 'B',
      voiceMeta: {
        speakers: [{ role: 'Student', accent: 'FR', voiceId: 'fr-1' }],
        turns: [{ role: 'Tutor', text: 'Unregistered role' }],
        pauses: null,
      },
    })
    expect(invalidB.valid).toBe(false)
    expect(invalidB.errors.length).toBeGreaterThanOrEqual(3)

    const gradeC = validateAudioTrackSpec({
      name: 'C14_T1_L2_tts.mp3',
      mimeType: 'audio/mpeg',
      section: 'L2',
      durationSeconds: 300,
      audioGrade: 'C',
    })
    expect(gradeC.valid).toBe(true)
    expect(gradeC.eligibleForOfficialExam).toBe(false)
  })
})

describe('inspectImportBatch, commitImportBatch, and attachSupplementMedia', () => {
  it('flags scanned PDFs for OCR review without fabricating answers and catches missing questions, duplicates, answer anomalies, and missing images', () => {
    const r1Content = JSON.stringify({
      book: 14,
      test: 1,
      section: 'R1',
      passage: 'A long local passage imported by user.',
      questions: [
        ...makeQuestions(1, 9, 'tfng'),
        { number: 10, type: 'ynng', prompt: 'Invalid YNNG key test', key: 'TRUE' },
        { number: 11, type: 'tfng', prompt: 'Invalid TFNG key test', key: 'YES' },
        { number: 12, type: 'gap', prompt: 'Blank answer test', key: '' },
        // Missing Q13 intentionally
      ],
    })

    const textPdfContent = [
      'Cambridge IELTS 14 Test 1 Reading Passage 3',
      ...Array.from({ length: 14 }, (_, idx) => `Q${27 + idx}. Statement ${27 + idx} [key: term${27 + idx}]`),
    ].join('\n')

    const w1Content = JSON.stringify({
      book: 14,
      test: 1,
      section: 'W1',
      prompt: 'The chart below shows local energy shares.',
      // No chartSvg or attached image -> missing chart image warning
    })

    const batch = inspectImportBatch([
      {
        name: 'R1.json',
        webkitRelativePath: 'Cambridge 14/Test 1/R1.json',
        content: r1Content,
      },
      {
        name: 'R1_copy.json',
        webkitRelativePath: 'Cambridge 14/Test 1/R1_copy.json',
        content: r1Content,
      },
      {
        name: 'R2_scanned.pdf',
        webkitRelativePath: 'Cambridge 14/Test 1/R2_scanned.pdf',
        isScannedPdf: true,
        extractedText: '',
      },
      {
        name: 'R3_text.pdf',
        webkitRelativePath: 'Cambridge 14/Test 1/R3_text.pdf',
        isScannedPdf: false,
        extractedText: textPdfContent,
      },
      {
        name: 'W1.json',
        webkitRelativePath: 'Cambridge 14/Test 1/W1.json',
        content: w1Content,
      },
      {
        name: 'L1_synth.mp3',
        webkitRelativePath: 'Cambridge 14/Test 1/L1_synth.mp3',
        mimeType: 'audio/mpeg',
        durationSeconds: 350,
        audioGrade: 'B',
        voiceMeta: {
          speakers: [
            { role: 'Host', accent: 'GB', voiceId: 'gb-1' },
            { role: 'Guest', accent: 'US', voiceId: 'us-1' },
          ],
          pauses: { preSectionSeconds: 15, reviewSeconds: 30 },
        },
      },
    ])

    expect(batch.canCommit).toBe(true)
    expect(batch.duplicates).toHaveLength(1)
    expect(batch.duplicates[0].fileName).toBe('R1_copy.json')

    expect(batch.ocrReviewItems).toHaveLength(1)
    expect(batch.ocrReviewItems[0]).toMatchObject({
      fileName: 'R2_scanned.pdf',
      ocrReviewRequired: true,
      verificationStatus: 'ocr-review-required',
    })

    const r3Doc = batch.recognized.find(item => item.fileName === 'R3_text.pdf')
    expect(r3Doc).toMatchObject({
      section: 'R3',
      ocrReviewRequired: false,
      verificationStatus: 'verified',
      verifiedQuestionCount: 14,
    })

    expect(batch.missingQuestions).toHaveLength(1)
    expect(batch.missingQuestions[0].missingNumbers).toEqual([13])

    expect(batch.answerAnomalies.map(a => a.issue)).toEqual([
      'invalid-ynng-label',
      'invalid-tfng-label',
      'blank-answer-key',
    ])
    // Ensure importer did NOT auto-correct the invalid 'YES' answer
    const r1Doc = batch.recognized.find(item => item.section === 'R1')
    expect(r1Doc.questions.find(q => q.number === 11).key).toBe('YES')
    expect(r1Doc.verificationStatus).toBe('needs-review')

    expect(batch.missingImages).toHaveLength(1)
    expect(batch.missingImages[0].section).toBe('W1')

    expect(batch.audioMatches).toHaveLength(1)
    expect(batch.audioMatches[0].grade).toBe('B')
    expect(batch.audioMatches[0].eligibleForOfficialExam).toBe(false)
  })

  it('commits cleanly, detects duplicates against existing imports, persists locally, and supplements missing audio/images without wiping prior sections', () => {
    const memoryMap = new Map()
    const fakeStorage = {
      getItem: key => (memoryMap.has(key) ? memoryMap.get(key) : null),
      setItem: (key, val) => memoryMap.set(key, String(val)),
    }

    const r1Json = JSON.stringify({
      book: 14,
      test: 1,
      section: 'R1',
      passage: 'Verified local reading text.',
      questions: makeQuestions(1, 13, 'gap'),
    })
    const l2Json = JSON.stringify({
      book: 14,
      test: 1,
      section: 'L2',
      transcript: 'Verified local listening transcript.',
      questions: makeQuestions(11, 20, 'gap'),
    })
    const w1Json = JSON.stringify({
      book: 14,
      test: 1,
      section: 'W1',
      prompt: 'Summarise the bar chart below.',
    })

    const firstBatch = inspectImportBatch([
      { name: 'R1.json', webkitRelativePath: 'Cam14/Test1/R1.json', content: r1Json },
      { name: 'L2.json', webkitRelativePath: 'Cam14/Test1/L2.json', content: l2Json },
      { name: 'W1.json', webkitRelativePath: 'Cam14/Test1/W1.json', content: w1Json },
    ])

    const committed = commitImportBatch(firstBatch, {}, { storage: fakeStorage })
    expect(committed.committedCount).toBe(3)
    expect(memoryMap.has(CAMBRIDGE_IMPORTS_STORAGE_KEY)).toBe(true)

    const loaded = loadCambridgeImports(fakeStorage)
    expect(loaded['c14-t1'].sections.R1.verificationStatus).toBe('verified')
    expect(loaded['c14-t1'].sections.W1.verificationStatus).toBe('needs-review')
    expect(loaded['c14-t1'].sections.L2.audioVerified).toBe(false)

    // Re-importing the exact same R1 must be flagged as duplicate
    const reimport = inspectImportBatch(
      [{ name: 'R1.json', webkitRelativePath: 'Cam14/Test1/R1.json', content: r1Json }],
      loaded,
    )
    expect(reimport.duplicates).toHaveLength(1)
    expect(reimport.canCommit).toBe(false)

    // Supplement A-grade audio for L2 and chart image for W1 without wiping R1
    const afterAudio = attachSupplementMedia(loaded['c14-t1'], {
      name: 'C14_T1_L2.mp3',
      mimeType: 'audio/mpeg',
      section: 'L2',
      durationSeconds: 410,
      audioGrade: 'A',
    })
    expect(afterAudio.sections.R1.verificationStatus).toBe('verified')
    expect(afterAudio.sections.R1.questions).toHaveLength(13)
    expect(afterAudio.sections.L2.audioVerified).toBe(true)
    expect(afterAudio.sections.L2.audioGrade).toBe('A')
    expect(afterAudio.sections.L2.questions).toHaveLength(10)

    const afterImage = attachSupplementMedia(afterAudio, {
      name: 'C14_T1_W1_chart.png',
      mimeType: 'image/png',
      section: 'W1',
      size: 24576,
    })
    expect(afterImage.sections.W1.images).toHaveLength(1)
    expect(afterImage.sections.W1.verificationStatus).toBe('verified')
    expect(afterImage.sections.R1.questions).toHaveLength(13)
    expect(afterImage.sections.L2.audioVerified).toBe(true)

    // Verify deterministic pure-JS hash and save helper
    expect(computeContentHash('abc')).toBe(computeContentHash('abc'))
    expect(computeContentHash('abc')).not.toBe(computeContentHash('abd'))
    expect(saveCambridgeImports({ 'c14-t1': afterImage }, fakeStorage)).toBe(true)
    expect(loadCambridgeImports(fakeStorage)['c14-t1'].sections.W1.verificationStatus).toBe('verified')
  })
})
