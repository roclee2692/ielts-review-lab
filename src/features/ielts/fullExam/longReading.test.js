import { describe, it, expect } from 'vitest'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import { LONG_READING_PASSAGES } from './longReading.js'

const wordCount = (text) => text.split(/\s+/).filter(Boolean).length

describe('longReading · 完整模考长版阅读', () => {
  it('keeps three passages and 40 original questions untouched', () => {
    expect(LONG_READING_PASSAGES).toHaveLength(3)
    const base = C14_T1_SAMPLE_EXAM.reading.passages
    LONG_READING_PASSAGES.forEach((p, i) => {
      expect(p.questions).toBe(base[i].questions)
      expect(p.title).toBe(base[i].title)
      // A–F 段原文逐字保留，扩展内容只追加在后
      expect(p.passage.startsWith(base[i].passage)).toBe(true)
    })
    expect(
      LONG_READING_PASSAGES.reduce((n, p) => n + p.questions.length, 0),
    ).toBe(40)
  })

  it('expands to full-length word budget (740–860 each, 2200–2600 total)', () => {
    const counts = LONG_READING_PASSAGES.map((p) => wordCount(p.passage))
    counts.forEach((c) => {
      expect(c).toBeGreaterThanOrEqual(740)
      expect(c).toBeLessThanOrEqual(860)
    })
    const total = counts.reduce((a, b) => a + b, 0)
    expect(total).toBeGreaterThanOrEqual(2200)
    expect(total).toBeLessThanOrEqual(2600)
  })

  it('still supports every original answer key and quote span', () => {
    for (const passage of LONG_READING_PASSAGES) {
      for (const q of passage.questions) {
        if (q.quote) {
          expect(passage.passage.includes(q.quote), `${q.id} quote locates in expanded passage`).toBe(true)
        }
        if (q.type === 'gap') {
          const primary = q.key.split('/')[0]
          expect(q.quote, `${q.id} quote contains key`).toContain(primary)
          expect(passage.passage.includes(primary), `${q.id} key ${primary} in passage`).toBe(true)
        }
      }
    }
  })
})
