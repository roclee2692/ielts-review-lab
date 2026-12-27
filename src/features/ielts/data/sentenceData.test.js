import { describe, expect, test } from 'vitest'
import { ALL_GRAMMAR, GRAMMAR_BY_ID, GRAMMAR_TOPICS } from './grammar.js'
import { ALL_WRITING_DRILLS, WRITING_DRILLS, WRITING_DRILL_TYPES } from './writingDrills.js'

const REQUIRED_TOPICS = ['tense', 'agreement', 'nonfinite', 'clause', 'article', 'preposition', 'subjunctive', 'parallel', 'longsentence', 'logic', 'reference']
const REQUIRED_DRILL_TYPES = ['upgrade', 'paraphrase', 'translate', 'develop', 'causal', 'concede', 'trend', 'compare', 'process', 'chinglish']

describe('grammar dataset', () => {
  test('covers all required topics with at least five original items each and unique ids', () => {
    expect(GRAMMAR_TOPICS.map(topic => topic.id)).toEqual(REQUIRED_TOPICS)
    expect(new Set(ALL_GRAMMAR.map(item => item.id)).size).toBe(ALL_GRAMMAR.length)
    expect(ALL_GRAMMAR.length).toBe(97)
    for (const topic of GRAMMAR_TOPICS) {
      expect(topic.items.length, topic.id).toBeGreaterThanOrEqual(5)
      expect(topic.description.length).toBeGreaterThan(8)
    }
    expect(Object.keys(GRAMMAR_BY_ID).length).toBe(ALL_GRAMMAR.length)
  })

  test('every closed item has a valid answer, explanation and rule', () => {
    for (const item of ALL_GRAMMAR) {
      expect(item.explanation.length, item.id).toBeGreaterThan(10)
      expect(item.rule.length, item.id).toBeGreaterThan(4)
      if (item.kind === 'choice' || item.kind === 'error') {
        expect(item.options.length, item.id).toBeGreaterThanOrEqual(3)
        expect(new Set(item.options).size, item.id).toBe(item.options.length)
        expect(Number.isInteger(item.answer) && item.answer >= 0 && item.answer < item.options.length, item.id).toBe(true)
      } else if (item.kind === 'cloze') {
        expect(item.accept.length, item.id).toBeGreaterThan(0)
        expect(item.display, item.id).toBeTruthy()
        expect(item.prompt, item.id).toContain('___')
      } else if (item.kind === 'analysis') {
        expect(item.sentence.split(' ').length, item.id).toBeGreaterThan(18)
        expect(item.steps.length, item.id).toBeGreaterThanOrEqual(2)
        for (const step of item.steps) {
          expect(step.options.length).toBeGreaterThanOrEqual(3)
          expect(Number.isInteger(step.answer) && step.answer >= 0 && step.answer < step.options.length).toBe(true)
          expect(step.explanation.length).toBeGreaterThan(6)
        }
        expect(item.chunks.length).toBeGreaterThanOrEqual(3)
        expect(item.translation).toMatch(/[\u3400-\u9fff]/)
      } else {
        throw new Error(`unknown grammar kind: ${item.kind}`)
      }
    }
  })
})

describe('writing drill dataset', () => {
  test('covers all required drill types with original items and unique ids', () => {
    expect(WRITING_DRILL_TYPES.map(type => type.id)).toEqual(REQUIRED_DRILL_TYPES)
    expect(new Set(WRITING_DRILLS.map(item => item.id)).size).toBe(WRITING_DRILLS.length)
    expect(WRITING_DRILLS.length).toBe(61)
    for (const type of WRITING_DRILL_TYPES) {
      const items = ALL_WRITING_DRILLS.filter(item => item.type === type.id)
      expect(items.length, type.id).toBeGreaterThanOrEqual(4)
      expect(items.every(item => item.task === type.task)).toBe(true)
    }
  })

  test('open drills carry a reference expression, coverage checks and explanation', () => {
    const open = ALL_WRITING_DRILLS.filter(item => item.kind === 'open')
    expect(open.length).toBe(54)
    for (const item of open) {
      expect(item.reference.length, item.id).toBeGreaterThan(30)
      expect(item.reference.split(' ').length, item.id).toBeGreaterThanOrEqual(item.minWords)
      expect(item.checks.length, item.id).toBeGreaterThanOrEqual(3)
      for (const check of item.checks) {
        expect(check.label.length).toBeGreaterThan(1)
        expect(check.any.length).toBeGreaterThan(0)
        expect(check.any.every(phrase => typeof phrase === 'string' && phrase.length >= 1)).toBe(true)
      }
      expect(item.explanation.length, item.id).toBeGreaterThan(8)
    }
  })

  test('every open drill reference passes its own offline checks', async () => {
    const { analyzeWriting } = await import('../domain/sentenceTraining.js')
    for (const item of ALL_WRITING_DRILLS.filter(entry => entry.kind === 'open')) {
      const analysis = analyzeWriting(item, item.reference)
      expect(analysis.coverage, `${item.id}: ${analysis.checks.filter(check => !check.ok).map(check => check.label).join(', ')}`).toBe(1)
      expect(analysis.weak, item.id).toBe(false)
    }
  })

  test('chinglish items are closed multiple choice with balanced answer positions', () => {
    const closed = ALL_WRITING_DRILLS.filter(item => item.kind === 'choice')
    expect(closed.length).toBe(7)
    const answers = new Set()
    for (const item of closed) {
      expect(item.options.length).toBe(3)
      expect(Number.isInteger(item.answer) && item.answer >= 0 && item.answer < item.options.length).toBe(true)
      answers.add(item.answer)
      expect(item.reference).toBe(item.options[item.answer])
      expect(item.explanation.length).toBeGreaterThan(15)
    }
    // Never lock every item to option A (index 0).
    expect(answers.size).toBeGreaterThanOrEqual(3)
  })

  test('trend and compare items satisfy mathematical truth independently of reference text', () => {
    const dataItems = ALL_WRITING_DRILLS.filter(item => item.dataSpec?.series)
    expect(dataItems.length).toBe(12)

    for (const item of dataItems) {
      const { series, max, min, ranking } = item.dataSpec
      const allPts = series.flatMap(s => (s.points || []).map(p => ({ entity: s.entity, ...p })))
      const vals = allPts.map(p => p.value)
      if (max) expect(max.value, `${item.id} max`).toBe(Math.max(...vals))
      if (min) expect(min.value, `${item.id} min`).toBe(Math.min(...vals))
      if (ranking) {
        for (let i = 0; i + 1 < ranking.length; i += 1) {
          expect(ranking[i].value, `${item.id} ranking[${i}]>=ranking[${i + 1}]`).toBeGreaterThanOrEqual(ranking[i + 1].value)
        }
      }
      // Every declared sum share in compare-03 must add to 100%
      if (item.id === 'compare-03') {
        expect(vals.reduce((sum, v) => sum + v, 0)).toBe(100)
      }
    }

    // Specific math claims audit (independent oracle from raw dataSpec):
    // trend-01: 20% -> 60% is EXACTLY 3x (tripling), NOT "more than tripling"!
    const t1 = WRITING_DRILLS.find(item => item.id === 'trend-01')
    const [p0, p1] = t1.dataSpec.series[0].points
    expect(p1.value / p0.value).toBe(3)
    expect(t1.reference.toLowerCase()).not.toContain('more than tripl')
    expect(t1.reference.toLowerCase()).toContain('tripl')

    // trend-03: Country A 2 -> 5 = 2.5x (> 2x, "more than doubled" is true); Country B 4 -> 3 (declined)
    const t3 = WRITING_DRILLS.find(item => item.id === 'trend-03')
    expect(t3.dataSpec.series[0].points[1].value / t3.dataSpec.series[0].points[0].value).toBe(2.5)
    expect(t3.dataSpec.series[1].points[1].value).toBeLessThan(t3.dataSpec.series[1].points[0].value)

    // compare-01: 1.5 / 0.8 = 1.875 ("almost twice" is true)
    const c1 = WRITING_DRILLS.find(item => item.id === 'compare-01')
    const c1Ratio = c1.dataSpec.series[0].points[0].value / c1.dataSpec.series[1].points[0].value
    expect(c1Ratio).toBeGreaterThanOrEqual(1.8)
    expect(c1Ratio).toBeLessThan(2)

    // compare-04: urban 30 -> 55 (+25pp), rural 70 -> 45 (-25pp)
    const c4 = WRITING_DRILLS.find(item => item.id === 'compare-04')
    expect(c4.dataSpec.series[0].points[1].value - c4.dataSpec.series[0].points[0].value).toBe(25)
    expect(c4.dataSpec.series[1].points[1].value - c4.dataSpec.series[1].points[0].value).toBe(-25)

    // compare-06: 30 / 12 = 2.5 (> 2x, "more than twice" is true)
    const c6 = WRITING_DRILLS.find(item => item.id === 'compare-06')
    expect(c6.dataSpec.series[0].points[0].value / c6.dataSpec.series[1].points[0].value).toBe(2.5)
  })
})
