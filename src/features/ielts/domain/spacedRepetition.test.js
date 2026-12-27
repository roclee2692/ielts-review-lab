import { describe, expect, test } from 'vitest'
import {
  REVIEW_INTERVALS_DAYS,
  applyReviewGrade,
  buildReviewQueue,
  createScheduleEntry,
  dateKey,
  gradeScheduleEntry,
  isReviewDue,
  reviewKey,
} from './spacedRepetition.js'

const NOW = new Date('2026-10-23T09:30:00Z')

describe('spaced repetition schedule', () => {
  test('intervals are deterministic and grade transitions follow the documented rule', () => {
    expect(REVIEW_INTERVALS_DAYS).toEqual([1, 3, 7, 14, 30])
    const initial = createScheduleEntry('mistake', 'm1', NOW)
    expect(initial).toMatchObject({ stage: 0, dueDate: '2026-10-23', lapses: 0 })
    expect(isReviewDue(initial, NOW)).toBe(true)

    const good = gradeScheduleEntry(initial, 'good', NOW)
    expect(good).toMatchObject({ stage: 1, dueDate: '2026-10-24', lastGrade: 'good' })
    const again = gradeScheduleEntry(good, 'again', NOW)
    expect(again).toMatchObject({ stage: 0, dueDate: '2026-10-24', lapses: 1 })
    const hard = gradeScheduleEntry(good, 'hard', NOW)
    expect(hard).toMatchObject({ stage: 1, dueDate: '2026-10-24' })
    const easy = gradeScheduleEntry(initial, 'easy', NOW)
    expect(easy).toMatchObject({ stage: 2, dueDate: '2026-10-26' })
    const mature = [1, 2, 3, 4, 5].reduce(entry => gradeScheduleEntry(entry, 'good', NOW), initial)
    expect(mature).toMatchObject({ stage: 5, dueDate: '2026-11-22' })
    expect(() => gradeScheduleEntry(initial, 'unknown')).toThrow()
  })

  test('review dates roll over correctly across a month boundary', () => {
    const entry = gradeScheduleEntry(createScheduleEntry('vocab', 'v1', new Date('2026-10-30T10:00:00Z')), 'good', new Date('2026-10-30T10:00:00Z'))
    expect(entry.dueDate).toBe('2026-10-31')
    const next = gradeScheduleEntry(entry, 'good', new Date('2026-10-31T10:00:00Z'))
    expect(next.dueDate).toBe('2026-11-03')
  })

  test('persisting a grade updates only the matching schedule key', () => {
    const item = { key: reviewKey('vocab', 'v1'), kind: 'vocab', sourceId: 'v1' }
    const next = applyReviewGrade({ version: 1, items: { other: { stage: 2 } } }, item, 'good', NOW)
    expect(next.items.other).toEqual({ stage: 2 })
    expect(next.items[item.key]).toMatchObject({ stage: 1, sourceId: 'v1' })
  })
})

describe('today review queue', () => {
  const records = [
    { id: 'r1', domain: 'ielts', module: 'reading', source: 'Set A Passage 1', questionSummary: 'Q1', correctAnswer: 'TRUE', errorCause: '定位失败', locationHint: 'Paragraph A' },
    { id: 'l1', domain: 'ielts', module: 'listening', source: 'Set A Part 1', questionSummary: 'Q2', correctAnswer: 'nine', errorCause: '数字时间日期', reflection: '听成 eight' },
    { id: 'a1', domain: 'algorithm', questionSummary: 'not IELTS' },
  ]
  const replacements = [{ id: 'purchase→buy', question: 'purchase', passage: 'buy' }]
  const vocabulary = { favorites: ['t1-01'], custom: [] }

  test('new items are due today and grouped by cause; non-favorites and algorithm records are excluded', () => {
    const queue = buildReviewQueue({ records, replacements, vocabulary, now: NOW })
    expect(queue.totalDue).toBe(4)
    expect(queue.counts).toEqual({ mistake: 2, replacement: 1, vocab: 1, reading: 0, grammar: 0, writing: 0 })
    expect(queue.mistakeGroups.map(group => group.cause)).toEqual(['定位失败', '数字时间日期'])
    expect(queue.items.some(item => item.sourceId === 'a1')).toBe(false)
  })

  test('graded items move to upcoming with a persisted next date', () => {
    const first = buildReviewQueue({ records, replacements, vocabulary, now: NOW })
    const target = first.due.find(item => item.sourceId === 'r1')
    const schedule = applyReviewGrade({ version: 1, items: {} }, target, 'good', NOW)
    const second = buildReviewQueue({ records, replacements, vocabulary, schedule, now: NOW })
    expect(second.due.some(item => item.sourceId === 'r1')).toBe(false)
    expect(second.upcoming.find(item => item.sourceId === 'r1').schedule.dueDate).toBe('2026-10-24')
  })

  test('reading-bank autoQueued words enter review while favorites/known/paused stay out', () => {
    const reading = {
      version: 2,
      favorites: ['sustain'],
      autoQueued: ['abandon', 'paused-word'],
      paused: { 'paused-word': 10 },
      marks: { abandon: { level: 'fuzzy', at: 1 }, sustain: { level: 'known', at: 2 }, analyse: { level: 'new', at: 3 } },
      items: {
        abandon: { w: 'abandon', zh: '放弃；遗弃', ipa: 'əˈbændən', atlas: 1 },
        sustain: { w: 'sustain', zh: '维持' },
        analyse: { w: 'analyse', zh: '分析' },
        'paused-word': { w: 'paused-word', zh: '暂停词' },
      },
    }
    const queue = buildReviewQueue({ records: [], replacements: [], vocabulary: { favorites: [], custom: [], reading }, now: NOW })
    expect(queue.counts.reading).toBe(1)
    expect(queue.due.map(item => item.sourceId)).toEqual(['abandon'])
    expect(queue.items.some(item => item.sourceId === 'sustain')).toBe(false)
    expect(queue.items.some(item => item.sourceId === 'paused-word')).toBe(false)
    const abandon = queue.due[0]
    expect(abandon).toMatchObject({ kind: 'reading', title: 'abandon', cause: '阅读词汇', context: '阅读词库' })
    expect(abandon.answer).toContain('UK /əˈbændən/')
    const schedule = applyReviewGrade({ version: 1, items: {} }, abandon, 'good', NOW)
    const next = buildReviewQueue({ records: [], replacements: [], vocabulary: { favorites: [], custom: [], reading }, schedule, now: NOW })
    expect(next.due.some(item => item.sourceId === 'abandon')).toBe(false)
    expect(next.upcoming.find(item => item.sourceId === 'abandon').schedule.dueDate).toBe('2026-10-24')
  })

  test('weak grammar and writing drills enter the same queue with their own kinds', () => {
    const drills = [
      { kind: 'grammar', id: 'tense-01', title: '语法 · 时态', prompt: 'By the time…', answer: 'had been collecting' },
      { kind: 'writing', id: 'translate-01', title: '句子 · 中译英', prompt: '把下面的中文翻译成英文。', answer: 'An increasing number of people…' },
      { kind: 'unknown', id: 'x' },
    ]
    const queue = buildReviewQueue({ records: [], replacements: [], vocabulary: { favorites: [], custom: [] }, drills, now: NOW })
    expect(queue.counts).toMatchObject({ grammar: 1, writing: 1 })
    const grammar = queue.due.find(item => item.kind === 'grammar')
    expect(grammar).toMatchObject({ key: 'grammar:tense-01', sourceId: 'tense-01', cause: '语法', context: '语法与句子' })
    const writing = queue.due.find(item => item.kind === 'writing')
    expect(writing).toMatchObject({ key: 'writing:translate-01', cause: '句子写作' })
    const schedule = applyReviewGrade({ version: 1, items: {} }, grammar, 'good', NOW)
    const next = buildReviewQueue({ records: [], replacements: [], vocabulary: { favorites: [], custom: [] }, drills, schedule, now: NOW })
    expect(next.due.some(item => item.key === 'grammar:tense-01')).toBe(false)
    expect(next.upcoming.find(item => item.key === 'grammar:tense-01').schedule.dueDate).toBe('2026-10-24')
  })

  test('dateKey uses local calendar dates', () => {
    expect(dateKey(new Date('2026-01-02T23:59:00Z'))).toMatch(/^2026-01-0[23]$/)
  })
})
