import { beforeEach, expect, test } from 'vitest'
import { addMistakeRecords, updateMistakeRecord, loadMistakeStore } from '../../../services/storage/MistakesStore.js'
import { reviewRecurrence } from '../storage.js'
import { buildWeaknessProfile } from './review.js'

const CAUSE = '同义替换没识别'
const OTHER = '定位失败'

const aiReview = (id, attemptId = id) => ({ id, attemptId, module: 'reading', origin: 'ai', source: '导入', createdAt: 1, total: null, correct: null, wrong: null, entryCount: 1, questionTypes: [] })

function seedRecord(id, { cause = CAUSE, source = 'model', attemptId, type = 'tfng' } = {}) {
  addMistakeRecords([{
    id, domain: 'ielts', module: 'reading', type, source: 'Test 1',
    questionSummary: 'q', userAnswer: 'a', correctAnswer: 'b',
    errorCause: cause, causeSource: source,
    createdAt: 1, metadata: { attemptId, reviewId: attemptId },
  }])
}

const records = () => loadMistakeStore().records.filter(r => r.domain === 'ielts')
const rateRows = () => reviewRecurrence(records(), [aiReview('a1'), aiReview('a2'), aiReview('a3')])

beforeEach(() => localStorage.clear())

test('AI-suggested causes alone never establish a personal recurrence rate', () => {
  seedRecord('m1', { attemptId: 'a1' })
  seedRecord('m2', { attemptId: 'a2', cause: OTHER })
  expect(rateRows()).toHaveLength(0)
})

test('the real record update path: confirming one suggested cause makes only that cause count', () => {
  seedRecord('m1', { attemptId: 'a1' })
  seedRecord('m2', { attemptId: 'a2', cause: OTHER })
  updateMistakeRecord('m1', { causeSource: 'user' })
  const rows = rateRows()
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ cause: CAUSE, rate: null, recurred: 0 })
})

test('the same user-confirmed cause in two distinct attempts is 100%, and duplicate attempt summaries are deduped', () => {
  seedRecord('m1', { attemptId: 'a1' })
  updateMistakeRecord('m1', { causeSource: 'user' })
  seedRecord('m2', { attemptId: 'a2' })
  updateMistakeRecord('m2', { causeSource: 'user' })
  const dedup = reviewRecurrence(records(), [aiReview('a2'), { ...aiReview('a2'), id: 'a2-copy' }])
  expect(dedup[0]).toMatchObject({ cause: CAUSE, recurred: 0, sessionsAfter: 0, rate: null })
  const rows = rateRows()
  expect(rows[0]).toMatchObject({ cause: CAUSE, recurred: 1, sessionsAfter: 1, rate: 1 })
})

test('a mixed archive keeps confirmed stats honest: model-only suggestions get no row, confirmed ones are not flattened to 0%', () => {
  seedRecord('m1', { attemptId: 'a1' })
  seedRecord('m2', { attemptId: 'a2' })
  seedRecord('m3', { attemptId: 'a2', cause: OTHER })
  updateMistakeRecord('m1', { causeSource: 'user' })
  updateMistakeRecord('m2', { causeSource: 'user' })
  const rows = rateRows()
  expect(rows).toHaveLength(1)
  expect(rows[0].rate).not.toBe(0)
  expect(rows[0]).toMatchObject({ cause: CAUSE, rate: 1 })
})

test('withdrawing a confirmation returns the cause to insufficient evidence, not a fake 0% recovery', () => {
  seedRecord('m1', { attemptId: 'a1' })
  updateMistakeRecord('m1', { causeSource: 'user' })
  seedRecord('m2', { attemptId: 'a2' })
  updateMistakeRecord('m2', { causeSource: 'user' })
  expect(rateRows()[0].rate).toBe(1)
  updateMistakeRecord('m2', { errorCause: CAUSE, causeSource: '' })
  expect(rateRows()[0]).toMatchObject({ cause: CAUSE, recurred: 0, sessionsAfter: 0, rate: null })
})

test('unknown placeholders never count even when a learner confirms them', () => {
  for (const [id, cause] of [['m1', '不知道'], ['m2', '待归类'], ['m3', '未确认'], ['m4', '待复习']]) {
    seedRecord(id, { attemptId: 'a1', cause })
    updateMistakeRecord(id, { causeSource: 'user' })
  }
  seedRecord('m5', { attemptId: 'a2', cause: CAUSE })
  updateMistakeRecord('m5', { causeSource: 'user' })
  const rows = rateRows()
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ cause: CAUSE, rate: null, recurred: 0 })
})

test('a comparable scored clean outcome can count as no recurrence for a confirmed cause', () => {
  seedRecord('m1', { attemptId: 'a1' })
  updateMistakeRecord('m1', { causeSource: 'user' })
  const scored = { id: 's1', module: 'reading', origin: 'manual', createdAt: 2, total: 13, correct: 13, wrong: 0, questionTypes: ['tfng'] }
  const rows = reviewRecurrence(records(), [aiReview('a1'), scored])
  expect(rows[0]).toMatchObject({ cause: CAUSE, recurred: 0, sessionsAfter: 1, rate: 0 })
})

test('a scored later session whose only same-type cause is model advice is not proven absence, so the rate stays null', () => {
  seedRecord('m1', { attemptId: 's1' })
  updateMistakeRecord('m1', { causeSource: 'user' })
  seedRecord('m2', { attemptId: 's2' })
  const scored = [
    { id: 's1', module: 'reading', origin: 'manual', createdAt: 1, total: 13, correct: 10, questionTypes: ['tfng'] },
    { id: 's2', module: 'reading', origin: 'manual', createdAt: 2, total: 13, correct: 10, questionTypes: ['tfng'] },
  ]
  const rows = reviewRecurrence(records(), scored)
  expect(rows[0]).toMatchObject({ cause: CAUSE, sessionsAfter: 0, recurred: 0, rate: null })
})

test('disputed, withdrawn or skipped evidence can neither establish a cause nor count as no recurrence', () => {
  seedRecord('m1', { attemptId: 's1' })
  updateMistakeRecord('m1', { causeSource: 'user' })
  const disputed = [
    { id: 'd1', metadata: { attemptId: 's2', disputed: true } },
    { id: 'd2', disputed: true, metadata: { attemptId: 's3' } },
    { id: 'd3', status: 'withdrawn', metadata: { attemptId: 's4' } },
  ]
  for (const patch of disputed) {
    addMistakeRecords([{
      ...patch, domain: 'ielts', module: 'reading', type: 'tfng',
      source: 'Test 1', questionSummary: 'q', userAnswer: 'a', correctAnswer: 'b',
      errorCause: CAUSE, causeSource: 'user', createdAt: 2,
    }])
  }
  const scored = [1, 2, 3, 4].map(n => ({
    id: 's' + n, module: 'reading', origin: 'manual', createdAt: n, total: 13, correct: 10, questionTypes: ['tfng'],
  }))
  const rows = reviewRecurrence(records(), scored)
  expect(rows).toHaveLength(1)
  // 复发证据必须来自可比的已判分干净场次；有争议记录所在场次不算干净。
  expect(rows[0]).toMatchObject({ cause: CAUSE, sessionsAfter: 0, recurred: 0, rate: null })
})

test('reading and listening sessions sharing one attemptId stay separate evidence', () => {
  seedRecord('m1', { attemptId: 'shared' })
  updateMistakeRecord('m1', { causeSource: 'user' })
  const shared = module => ({ id: 'shared', attemptId: 'shared', module, origin: 'manual', createdAt: 1, total: 13, correct: 13, questionTypes: ['tfng'] })
  const rows = reviewRecurrence(records(), [shared('reading'), { ...shared('listening'), createdAt: 2 }])
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ module: 'reading', sessionsAfter: 0, rate: null })
})

test('the weakness profile keeps objective counts but only a confirmed cause can be the top cause', () => {
  seedRecord('m1', { attemptId: 'a1', cause: CAUSE })
  expect(buildWeaknessProfile(records())).toMatchObject({ total: 1, topCause: '', confirmedTotal: 0 })
  updateMistakeRecord('m1', { causeSource: 'user' })
  expect(buildWeaknessProfile(records())).toMatchObject({ topCause: CAUSE, confirmedTotal: 1, byCause: [[CAUSE, 1]] })
})
