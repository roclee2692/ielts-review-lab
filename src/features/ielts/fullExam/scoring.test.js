import { describe, expect, it } from 'vitest'
import {
  countWords,
  isCorrectAnswer,
  normType,
  normalizeText,
  scoreSection,
  writingEvidence,
} from './scoring.js'

const q = (over = {}) => ({ id: 'q1', number: 1, prompt: 'p', ...over })

describe('countWords', () => {
  it('counts empty and whitespace-only text as zero', () => {
    expect(countWords('')).toBe(0)
    expect(countWords(null)).toBe(0)
    expect(countWords('   \n\t  ')).toBe(0)
  })

  it('counts plain words separated by any whitespace', () => {
    expect(countWords('one two  three\nfour\tfive')).toBe(5)
  })

  it('counts comma thousand separators as one word', () => {
    expect(countWords('1,000 people')).toBe(2)
    expect(countWords('The dam holds 25,000,000 litres')).toBe(5)
  })

  it('counts decimals as one word', () => {
    expect(countWords('It rose by 3.5 per cent')).toBe(6)
    expect(countWords('3.14159 is pi')).toBe(3)
  })

  it('counts hyphenated compounds as one word', () => {
    expect(countWords('a state-of-the-art well-known mill')).toBe(4)
  })

  it('counts apostrophised words as one word', () => {
    expect(countWords("don't stop it’s fine")).toBe(4)
  })

  it('excludes standalone punctuation', () => {
    expect(countWords('— … . 。 " " ! ?')).toBe(0)
    expect(countWords('Wait — what…? Okay, go.')).toBe(4)
  })

  it('does not swallow trailing punctuation into the previous word', () => {
    // “end.” 是 1 个词；句点不属于词内。
    expect(countWords('The end.')).toBe(2)
    // “1,000.” 句点在词尾，不算新词。
    expect(countWords('About 1,000.')).toBe(2)
  })
})

describe('normalizeText / normType', () => {
  it('normalizes whitespace and case', () => {
    expect(normalizeText('  BS8   4TL ')).toBe('bs8 4tl')
  })

  it('maps variant type names to canonical scoring types and leaves sample types untouched', () => {
    expect(normType('TRUE-FALSE-NOTGIVEN')).toBe('tfng')
    expect(normType('yes-no-ng')).toBe('ynng')
    expect(normType('multiple-choice')).toBe('mcq')
    expect(normType('multi')).toBe('mcq-multi')
    expect(normType('flowchart')).toBe('flow-chart')
    expect(normType('tfng')).toBe('tfng')
    expect(normType('gap')).toBe('gap')
    expect(normType('matching')).toBe('matching')
  })
})

describe('isCorrectAnswer · 样卷 6 型不受影响', () => {
  it('tfng compares case-insensitively and only against the key', () => {
    expect(isCorrectAnswer(q({ type: 'tfng', key: 'TRUE' }), 'true')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'tfng', key: 'NOT GIVEN' }), 'not given')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'tfng', key: 'TRUE' }), 'FALSE')).toBe(false)
  })

  it('ynng stays on its own path', () => {
    expect(isCorrectAnswer(q({ type: 'ynng', key: 'NO' }), 'no')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'ynng', key: 'YES' }), 'true')).toBe(false)
  })

  it('gap supports “/” alternative keys with text normalization', () => {
    expect(isCorrectAnswer(q({ type: 'gap', key: '12/twelve' }), 'TWELVE')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: '12/twelve' }), '12')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: 'BS8 4TL/BS84TL' }), 'bs84tl')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: 'causeway' }), 'causeways')).toBe(false)
  })

  it('matching letter keys compare as normalized text', () => {
    expect(isCorrectAnswer(q({ type: 'matching', key: 'A' }), 'a')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'matching', key: 'vii' }), 'vii')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'matching', key: 'B' }), 'C')).toBe(false)
  })
})

describe('isCorrectAnswer · 类型归一与 A–Z 键', () => {
  it('mcq scores letters beyond E', () => {
    expect(isCorrectAnswer(q({ type: 'mcq', key: 'G' }), 'G')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'mcq', key: 'G' }), 'F')).toBe(false)
    expect(isCorrectAnswer(q({ type: 'mcq', key: 'F. Salt crusts' }), 'f')).toBe(true)
  })

  it('mcq-multi is order-insensitive and normalizes duplicates', () => {
    expect(isCorrectAnswer(q({ type: 'mcq-multi', key: 'B,D' }), 'D,B')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'mcq-multi', key: 'B,D' }), 'd, b')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'mcq-multi', key: 'B,D' }), 'B,D,B')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'mcq-multi', key: 'B,D' }), 'B,D,E')).toBe(false)
    expect(isCorrectAnswer(q({ type: 'mcq-multi', key: 'B,D' }), 'B')).toBe(false)
  })

  it('mcq-multi scores letters beyond E', () => {
    expect(isCorrectAnswer(q({ type: 'mcq-multi', key: 'F,H' }), 'H,F')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'mcq-multi', key: 'F,H' }), 'H,G')).toBe(false)
  })

  it('alias type names score on the same paths', () => {
    expect(isCorrectAnswer(q({ type: 'multiple-choice', key: 'B' }), 'B')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'multi', key: 'B,C' }), 'C,B')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'true-false-ng', key: 'FALSE' }), 'false')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'yes-no-notgiven', key: 'YES' }), 'yes')).toBe(true)
  })

  it('matching-family aliases keep text-key comparison (unaffected)', () => {
    expect(isCorrectAnswer(q({ type: 'match-headings', key: 'iii' }), 'iii')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'matching-headings', key: 'iii' }), 'iv')).toBe(false)
  })

  it('empty answers and empty keys never score', () => {
    expect(isCorrectAnswer(q({ type: 'gap', key: 'causeway' }), '')).toBe(false)
    expect(isCorrectAnswer(q({ type: 'gap', key: 'causeway' }), '   ')).toBe(false)
    expect(isCorrectAnswer(q({ type: 'gap', key: '' }), 'causeway')).toBe(false)
    expect(isCorrectAnswer(q({ type: 'gap', key: 'causeway' }), null)).toBe(false)
  })

  it('accepts numeric thousands separators equivalently, without broad lenience', () => {
    expect(isCorrectAnswer(q({ type: 'gap', key: '1,500' }), '1500')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: '1,500' }), '1,500')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: '1500' }), '1,500')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: '25,000,000' }), '25000000')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: '1,500/1500 metres' }), '1500')).toBe(true)
    expect(isCorrectAnswer(q({ type: 'gap', key: '1,500' }), '150')).toBe(false)
    expect(isCorrectAnswer(q({ type: 'gap', key: '1,500' }), '15,00')).toBe(false)
    expect(isCorrectAnswer(q({ type: 'gap', key: 'causeway' }), 'causeways')).toBe(false)
  })
})

describe('scoreSection', () => {
  it('aggregates per-question results without exposing keys as correct-by-default', () => {
    const questions = [
      q({ id: 'a', number: 1, type: 'gap', key: 'shed', prompt: 'p1', explanation: 'e1' }),
      q({ id: 'b', number: 2, type: 'tfng', key: 'TRUE', prompt: 'p2' }),
      q({ id: 'c', number: 3, type: 'mcq', key: 'F', prompt: 'p3' }),
    ]
    const result = scoreSection(questions, { a: 'shed', b: 'true' })
    expect(result.total).toBe(3)
    expect(result.correct).toBe(2)
    expect(result.items.map(item => item.correct)).toEqual([true, true, false])
    expect(result.items[0]).toMatchObject({ id: 'a', answer: 'shed', key: 'shed', explanation: 'e1' })
  })

  it('scores a mirrored answerGroup pair in either order, one point each', () => {
    const questions = [
      q({ id: 'a', number: 5, type: 'mcq', key: 'A', prompt: 'p5', answerGroup: 'pair-1' }),
      q({ id: 'b', number: 6, type: 'mcq', key: 'B', prompt: 'p6', answerGroup: 'pair-1' }),
      q({ id: 'c', number: 7, type: 'gap', key: 'harbour', prompt: 'p7' }),
    ]
    const swapped = scoreSection(questions, { a: 'B', b: 'A', c: 'Harbour' })
    expect(swapped.correct).toBe(3)
    expect(swapped.items.map(item => item.correct)).toEqual([true, true, true])
    expect(swapped.items.map(item => item.answerGroup)).toEqual(['pair-1', 'pair-1', ''])

    const straight = scoreSection(questions, { a: 'A', b: 'B' })
    expect(straight.correct).toBe(2)
    expect(straight.items.map(item => item.correct)).toEqual([true, true, false])
  })

  it('never double-credits one answer value inside an answerGroup pair', () => {
    const questions = [
      q({ id: 'a', number: 5, type: 'gap', key: 'north', prompt: 'p5', answerGroup: 'pair-2' }),
      q({ id: 'b', number: 6, type: 'gap', key: 'south', prompt: 'p6', answerGroup: 'pair-2' }),
    ]
    const repeated = scoreSection(questions, { a: 'north', b: 'north' })
    expect(repeated.correct).toBe(1)
    expect(repeated.items.filter(item => item.correct)).toHaveLength(1)

    const oneRight = scoreSection(questions, { a: 'south', b: 'east' })
    expect(oneRight.correct).toBe(1)
  })

  it('honours "/" alternative keys when matching a swapped pair', () => {
    const questions = [
      q({ id: 'a', number: 5, type: 'gap', key: 'north/northern', prompt: 'p5', answerGroup: 'pair-3' }),
      q({ id: 'b', number: 6, type: 'gap', key: 'south', prompt: 'p6', answerGroup: 'pair-3' }),
    ]
    const result = scoreSection(questions, { a: 'south', b: 'northern' })
    expect(result.correct).toBe(2)
    expect(result.items.map(item => item.correct)).toEqual([true, true])
  })

  it('keeps ungrouped questions scored independently', () => {
    const questions = [
      q({ id: 'a', number: 1, type: 'gap', key: 'shed', prompt: 'p1' }),
      q({ id: 'b', number: 2, type: 'gap', key: 'shed', prompt: 'p2' }),
    ]
    const result = scoreSection(questions, { a: 'shed', b: 'shed' })
    expect(result.correct).toBe(2)
  })
})

describe('writingEvidence', () => {
  it('uses the common countWords rules for completion evidence', () => {
    const writing = {
      task1: { id: 'w1', taskNumber: 1, title: 'T1', prompt: 'p', minWords: 2 },
      task2: { id: 'w2', taskNumber: 2, title: 'T2', prompt: 'p', minWords: 3 },
    }
    const rows = writingEvidence(writing, {
      w1: 'Exactly 1,000 words were counted as one, so 4 total',
      w2: 'well-known 3.5 fine —',
    })
    expect(rows[0]).toMatchObject({ id: 'w1', words: 10, minWords: 2, met: true })
    expect(rows[1]).toMatchObject({ id: 'w2', words: 3, minWords: 3, met: true })
  })
})
