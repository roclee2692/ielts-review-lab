import { describe, expect, test } from 'vitest'
import {
  EXAM_RECORDS_STORAGE_KEY,
  attachImportedReview,
  computeBehavioralAnalytics,
  createExamSnapshot,
  loadExamRecords,
  saveExamSnapshot,
  updateSnapshotReflection,
} from './examRecord.js'

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get length() {
      return map.size
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
    clear() {
      map.clear()
    },
  }
}

function make40ReadingItems({ wrongCount = 8, blankCount = 1, flaggedCount = 3 } = {}) {
  return Array.from({ length: 40 }, (_, i) => {
    const number = String(i + 1)
    const sectionIndex = i < 13 ? 0 : i < 26 ? 1 : 2
    const isBlank = i >= 40 - blankCount
    const isWrong = i >= 40 - wrongCount
    const isFlagged = i < flaggedCount
    const type = i % 3 === 0 ? 'tfng' : i % 3 === 1 ? 'gap' : 'matching'
    return {
      id: `r-q${number}`,
      number,
      subject: 'reading',
      sectionIndex,
      type,
      prompt: `Reading question ${number}`,
      userAnswer: isBlank ? '' : (isWrong ? 'FALSE' : 'TRUE'),
      acceptedAnswers: ['TRUE'],
      correct: !isWrong,
      unanswered: isBlank,
      editCount: i === 35 ? 2 : 1,
      editHistory: i === 35
        ? [{ value: 'TRUE', elapsedMs: 600_000, correct: true }, { value: 'FALSE', elapsedMs: 3_400_000, correct: false }]
        : i === 10
          ? [{ value: 'FALSE', elapsedMs: 500_000, correct: false }, { value: 'TRUE', elapsedMs: 900_000, correct: true }]
          : [{ value: isBlank ? '' : (isWrong ? 'FALSE' : 'TRUE'), elapsedMs: i >= 37 ? 3_450_000 : 1_200_000 }],
      flagged: isFlagged,
      errorTag: isBlank ? 'EMPTY' : (isWrong ? 'MISMATCH' : null),
    }
  })
}

describe('createExamSnapshot immutability and null-honesty', () => {
  test('auto-generates unique attemptIds, computes summary & band, and deep-freezes all nested structures', () => {
    const sourceItems = make40ReadingItems({ wrongCount: 8, blankCount: 1, flaggedCount: 3 })
    const input = {
      examId: 'cam19-t1-r',
      source: 'Cambridge 19 Test 1',
      tier: 'S',
      qualityStatus: 'verified',
      version: '1.0',
      setCode: 'C19T1',
      title: 'Cambridge 19 Test 1 Reading',
      subject: 'reading',
      environment: 'native',
      mode: 'strict',
      startedAt: 1_700_000_000_000,
      finishedAt: 1_700_003_500_000,
      durationMs: 3_600_000,
      sectionTimings: [
        { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_000_000 },
        { index: 1, subject: 'reading', label: 'Passage 2', elapsedMs: 1_200_000 },
        { index: 2, subject: 'reading', label: 'Passage 3', elapsedMs: 1_300_000 },
      ],
      items: sourceItems,
      difficultyMarks: [{ section: 3, question: 36, atElapsedMs: 3_100_000, note: '定位模糊' }],
      pauseCount: 0,
      totalPausedMs: 0,
      interrupted: false,
      reflection: '第三篇结尾时间紧',
      // Defensive check: credentials passed accidentally must be dropped
      apiKey: 'sk-should-not-persist',
    }

    const snap1 = createExamSnapshot(input)
    const snap2 = createExamSnapshot(input)

    expect(snap1.attemptId).toBeTruthy()
    expect(snap2.attemptId).toBeTruthy()
    expect(snap1.attemptId).not.toBe(snap2.attemptId)
    expect(snap1.apiKey).toBeUndefined()

    expect(snap1.summary).toEqual({
      totalQuestions: 40,
      correctCount: 32,
      wrongCount: 8,
      unansweredCount: 1,
      flaggedCount: 3,
      estimatedBand: 7,
    })
    expect(snap1.totalElapsedMs).toBe(3_500_000)

    // Edit-flip and last-5-minute derivations from editHistory + durationMs
    expect(snap1.items[35].changedRightToWrong).toBe(true)
    expect(snap1.items[35].changedWrongToRight).toBe(false)
    expect(snap1.items[35].answeredInLast5Min).toBe(true)
    expect(snap1.items[10].changedWrongToRight).toBe(true)
    expect(snap1.items[10].changedRightToWrong).toBe(false)
    expect(snap1.items[10].answeredInLast5Min).toBe(false)

    // Deep freeze verification
    expect(Object.isFrozen(snap1)).toBe(true)
    expect(Object.isFrozen(snap1.summary)).toBe(true)
    expect(Object.isFrozen(snap1.items)).toBe(true)
    expect(Object.isFrozen(snap1.items[0])).toBe(true)
    expect(Object.isFrozen(snap1.items[0].acceptedAnswers)).toBe(true)
    expect(Object.isFrozen(snap1.items[35].editHistory)).toBe(true)
    expect(Object.isFrozen(snap1.sectionTimings[0])).toBe(true)
    expect(Object.isFrozen(snap1.difficultyMarks[0])).toBe(true)

    expect(() => { snap1.title = 'hacked' }).toThrow(TypeError)
    expect(() => { snap1.summary.correctCount = 40 }).toThrow(TypeError)
    expect(() => { snap1.items[0].userAnswer = 'HACK' }).toThrow(TypeError)
    expect(() => { snap1.items.push({}) }).toThrow(TypeError)

    // Mutating original input after creation must not alter snapshot
    sourceItems[0].userAnswer = 'MUTATED'
    expect(snap1.items[0].userAnswer).toBe('TRUE')
  })

  test('companion environment keeps every uncollected field strictly null (never fake 0 or false)', () => {
    const companionSnap = createExamSnapshot({
      attemptId: 'comp-1',
      title: '伴随计时阅读 P1',
      subject: 'reading',
      environment: 'companion',
      mode: 'practice',
      sectionTimings: [
        { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_140_000, correct: 10, total: 13 },
      ],
      items: [
        { id: 'c-q1', number: '1', subject: 'reading', sectionIndex: 0, type: 'tfng', prompt: 'Q1 stem' },
      ],
      reflection: '外部做完只记了总时间',
    })

    expect(companionSnap.environment).toBe('companion')
    expect(companionSnap.startedAt).toBeNull()
    expect(companionSnap.finishedAt).toBeNull()
    expect(companionSnap.durationMs).toBeNull()
    expect(companionSnap.pauseCount).toBeNull()
    expect(companionSnap.totalPausedMs).toBeNull()
    expect(companionSnap.replays).toBeNull()
    expect(companionSnap.interrupted).toBeNull()
    expect(companionSnap.summary.estimatedBand).toBeNull()
    expect(companionSnap.summary.unansweredCount).toBeNull()
    expect(companionSnap.summary.flaggedCount).toBeNull()

    const item = companionSnap.items[0]
    expect(item.userAnswer).toBeNull()
    expect(item.acceptedAnswers).toBeNull()
    expect(item.correct).toBeNull()
    expect(item.unanswered).toBeNull()
    expect(item.editCount).toBeNull()
    expect(item.editHistory).toBeNull()
    expect(item.flagged).toBeNull()
    expect(item.changedRightToWrong).toBeNull()
    expect(item.changedWrongToRight).toBeNull()
    expect(item.answeredInLast5Min).toBeNull()
    expect(item.errorTag).toBeNull()

    const analytics = computeBehavioralAnalytics(companionSnap, [])
    expect(analytics.sectionTimings[0].recentAvgElapsedMs).toBeNull()
    expect(analytics.sectionTimings[0].deltaFromAvgMs).toBeNull()
    expect(analytics.last5MinErrors).toBeNull()
    expect(analytics.changedRightToWrong).toBeNull()
    expect(analytics.changedWrongToRight).toBeNull()
    expect(analytics.listeningSpellingErrors).toBeNull()
    expect(analytics.blankCount).toBeNull()
    expect(analytics.flaggedCount).toBeNull()
    expect(analytics.difficultyMarkCount).toBeNull()
    expect(analytics.historyCount).toBe(0)
    expect(analytics.insufficientHistory).toBe(true)
  })
})

describe('computeBehavioralAnalytics', () => {
  test('computes section timing averages, last-5-min errors, edit flips, question types, and suggestions', () => {
    const current = createExamSnapshot({
      attemptId: 'att-curr',
      subject: 'reading',
      environment: 'native',
      durationMs: 3_600_000,
      totalElapsedMs: 3_540_000,
      sectionTimings: [
        { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_020_000, correct: 12, total: 13 },
        { index: 1, subject: 'reading', label: 'Passage 2', elapsedMs: 1_120_000, correct: 10, total: 13 },
        { index: 2, subject: 'reading', label: 'Passage 3', elapsedMs: 1_400_000, correct: 8, total: 14 },
      ],
      items: make40ReadingItems({ wrongCount: 10, blankCount: 2, flaggedCount: 4 }),
      createdAt: 3000,
    })

    const hist1 = createExamSnapshot({
      attemptId: 'att-h1',
      subject: 'reading',
      totalElapsedMs: 3_300_000,
      sectionTimings: [
        { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_000_000 },
        { index: 1, subject: 'reading', label: 'Passage 2', elapsedMs: 1_100_000 },
        { index: 2, subject: 'reading', label: 'Passage 3', elapsedMs: 1_200_000 },
      ],
      createdAt: 1000,
    })

    const hist2 = createExamSnapshot({
      attemptId: 'att-h2',
      subject: 'reading',
      totalElapsedMs: 3_100_000,
      sectionTimings: [
        { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 900_000 },
        { index: 1, subject: 'reading', label: 'Passage 2', elapsedMs: 1_100_000 },
        { index: 2, subject: 'reading', label: 'Passage 3', elapsedMs: 1_100_000 },
      ],
      createdAt: 2000,
    })

    // Include `current` inside historyRecords to verify self-exclusion
    const analytics = computeBehavioralAnalytics(current, [current, hist1, hist2])

    expect(analytics.historyCount).toBe(2)
    expect(analytics.insufficientHistory).toBe(false)
    expect(analytics.recentAvgTotalElapsedMs).toBe(3_200_000)
    expect(analytics.totalElapsedDeltaMs).toBe(340_000)

    expect(analytics.sectionTimings[0].recentAvgElapsedMs).toBe(950_000)
    expect(analytics.sectionTimings[0].deltaFromAvgMs).toBe(70_000)
    expect(analytics.sectionTimings[2].recentAvgElapsedMs).toBe(1_150_000)
    expect(analytics.sectionTimings[2].deltaFromAvgMs).toBe(250_000)

    expect(analytics.changedRightToWrong).toBe(1)
    expect(analytics.changedWrongToRight).toBe(1)
    expect(analytics.last5MinErrors).toBe(4) // Q36 (idx 35) + Q38,39,40 (idx 37,38,39)
    expect(analytics.blankCount).toBe(2)
    expect(analytics.flaggedCount).toBe(4)
    expect(analytics.listeningSpellingErrors).toBeNull()
    expect(analytics.questionTypeBreakdown.reduce((s, r) => s + r.total, 0)).toBe(40)
    expect(analytics.questionTypeBreakdown.reduce((s, r) => s + r.wrong, 0)).toBe(10)
    expect(analytics.nextFocusSuggestions.some(s => s.includes('最后 5 分钟'))).toBe(true)
    expect(analytics.nextFocusSuggestions.some(s => s.includes('由对改错'))).toBe(true)
    expect(analytics.nextFocusSuggestions.some(s => s.includes('Passage 3'))).toBe(true)
  })

  test('counts listening spelling errors via rule tag and edit distance while ignoring simple plurals', () => {
    const listeningSnap = createExamSnapshot({
      attemptId: 'list-1',
      subject: 'listening',
      items: [
        {
          id: 'l1', number: '1', subject: 'listening', sectionIndex: 0, type: 'gap',
          userAnswer: 'accomodation', acceptedAnswers: ['accommodation'], correct: false, errorTag: 'SPELLING',
        },
        {
          id: 'l2', number: '2', subject: 'listening', sectionIndex: 0, type: 'gap',
          userAnswer: 'libary', acceptedAnswers: ['library'], correct: false,
        },
        {
          id: 'l3', number: '3', subject: 'listening', sectionIndex: 0, type: 'gap',
          userAnswer: 'student', acceptedAnswers: ['students'], correct: false, errorTag: 'PLURAL',
        },
        {
          id: 'l4', number: '4', subject: 'listening', sectionIndex: 0, type: 'mcq',
          userAnswer: 'A', acceptedAnswers: ['C'], correct: false,
        },
        {
          id: 'l5', number: '5', subject: 'listening', sectionIndex: 0, type: 'gap',
          userAnswer: 'museum', acceptedAnswers: ['museum'], correct: true,
        },
      ],
    })

    const analytics = computeBehavioralAnalytics(listeningSnap, [])
    expect(analytics.listeningSpellingErrors).toBe(2)
    expect(analytics.listeningSpellingErrorItems.map(i => i.number)).toEqual(['1', '2'])
    expect(analytics.nextFocusSuggestions.some(s => s.includes('听力拼写'))).toBe(true)
  })
})

describe('storage persistence, duplicate attempt rejection, and safe wrapper updates', () => {
  test('saves snapshot once, rejects duplicate attemptId without overwriting, and isolates reflection/import updates', () => {
    const storage = createMemoryStorage()
    const original = createExamSnapshot({
      attemptId: 'fixed-attempt-001',
      title: 'C19 Test 2 Reading',
      subject: 'reading',
      sectionTimings: [{ index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 900_000, correct: 11, total: 13 }],
      items: [
        {
          id: 'q1', number: '1', subject: 'reading', sectionIndex: 0, type: 'tfng',
          userAnswer: 'FALSE', acceptedAnswers: ['TRUE'], correct: false, unanswered: false, flagged: true,
        },
      ],
      reflection: '初始反思',
    })

    const firstSave = saveExamSnapshot(original, storage)
    expect(firstSave.saved).toBe(true)
    expect(loadExamRecords(storage)).toHaveLength(1)

    // Attempt to overwrite with same attemptId and altered score/answers must be rejected
    const tampered = createExamSnapshot({
      ...original,
      items: [
        {
          id: 'q1', number: '1', subject: 'reading', sectionIndex: 0, type: 'tfng',
          userAnswer: 'TRUE', acceptedAnswers: ['TRUE'], correct: true, unanswered: false, flagged: false,
        },
      ],
    })
    const duplicateSave = saveExamSnapshot(tampered, storage)
    expect(duplicateSave.saved).toBe(false)
    expect(duplicateSave.reason).toBe('duplicate-attempt')

    const loaded = loadExamRecords(storage)
    expect(loaded).toHaveLength(1)
    expect(loaded[0].items[0].userAnswer).toBe('FALSE')
    expect(loaded[0].items[0].correct).toBe(false)
    expect(Object.isFrozen(loaded[0])).toBe(true)

    // Reflection update modifies ONLY reflection, never original answers or summary
    const reflRes = updateSnapshotReflection('fixed-attempt-001', '复盘后补充：忽略了题干限定词', storage)
    expect(reflRes.updated).toBe(true)
    expect(reflRes.record.reflection).toBe('复盘后补充：忽略了题干限定词')
    expect(reflRes.record.items).toEqual(original.items)
    expect(reflRes.record.summary).toEqual(original.summary)

    // Attach imported review metadata and reject duplicate import id
    const attach1 = attachImportedReview('fixed-attempt-001', {
      id: 'imp-1',
      module: 'reading',
      source: 'C19 Test 2',
      count: 2,
      termCount: 3,
      recordIds: ['rec-1', 'rec-2'],
    }, storage)
    expect(attach1.updated).toBe(true)
    expect(attach1.record.importedReviews).toHaveLength(1)
    expect(attach1.record.items).toEqual(original.items)

    const attachDup = attachImportedReview('fixed-attempt-001', {
      id: 'imp-1',
      module: 'reading',
      count: 2,
      recordIds: ['rec-1', 'rec-2'],
    }, storage)
    expect(attachDup.updated).toBe(false)
    expect(attachDup.reason).toBe('duplicate-import')

    expect(updateSnapshotReflection('missing-id', 'x', storage)).toMatchObject({ updated: false, reason: 'not-found' })
    expect(attachImportedReview('missing-id', { id: 'x' }, storage)).toMatchObject({ updated: false, reason: 'not-found' })
  })

  test('handles null/broken storage safely without crashing (Node 24/26 storage quirks)', () => {
    expect(loadExamRecords(null)).toEqual([])
    expect(saveExamSnapshot({ title: 'No storage' }, null)).toMatchObject({ saved: false, reason: 'storage-unavailable' })

    const brokenStorage = {
      getItem() { throw new Error('SecurityError: localStorage unavailable') },
      setItem() { throw new Error('SecurityError: localStorage unavailable') },
    }
    expect(loadExamRecords(brokenStorage)).toEqual([])

    const corruptStorage = createMemoryStorage({ [EXAM_RECORDS_STORAGE_KEY]: '{not valid json' })
    expect(loadExamRecords(corruptStorage)).toEqual([])
  })
})
