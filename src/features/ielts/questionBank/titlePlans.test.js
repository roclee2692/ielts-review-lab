import { describe, expect, it } from 'vitest'
import { parseTitlePlansJson, planTitles, sanitizeTitlePlans } from './titlePlans.js'

const good = (id = '01') => ({
  id,
  listening: ['L one', 'L two', 'L three', 'L four'],
  reading: ['R one', 'R two', 'R three'],
  tier: '起步',
  listeningMean: 66.2,
  readingMean: 63.1,
})

describe('titlePlans validation (synthetic only)', () => {
  it('accepts 2 dummy groups and strips unknown fields', () => {
    const out = sanitizeTitlePlans({
      version: 1,
      extraTop: 'drop-me',
      sets: [
        { ...good('01'), evil: '<img src=x onerror=alert(1)>', nested: { a: 1 } },
        { ...good('02'), listeningMean: 70 },
      ],
    })
    expect(out.sets).toHaveLength(2)
    expect(out.sets[0]).toEqual({
      id: '01',
      listening: ['L one', 'L two', 'L three', 'L four'],
      reading: ['R one', 'R two', 'R three'],
      tier: '起步',
      listeningMean: 66.2,
      readingMean: 63.1,
    })
    expect(JSON.stringify(out)).not.toContain('evil')
    expect(JSON.stringify(out)).not.toContain('onerror')
    expect(planTitles(out.sets[0])).toHaveLength(7)
  })

  it('parses a JSON string and rejects broken JSON', () => {
    expect(parseTitlePlansJson(JSON.stringify({ version: 1, sets: [good()] })).sets).toHaveLength(1)
    expect(parseTitlePlansJson('{nope')).toBeNull()
    expect(parseTitlePlansJson('')).toBeNull()
    expect(parseTitlePlansJson(null)).toBeNull()
  })

  it('rejects wrong version and 0 or >40 groups', () => {
    expect(sanitizeTitlePlans({ version: 2, sets: [good()] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [] })).toBeNull()
    const many = Array.from({ length: 41 }, (_, i) => good(String(i + 1).padStart(2, '0')))
    expect(sanitizeTitlePlans({ version: 1, sets: many })).toBeNull()
    const forty = many.slice(0, 40)
    expect(sanitizeTitlePlans({ version: 1, sets: forty }).sets).toHaveLength(40)
  })

  it('rejects duplicate ids, wrong counts, empty/oversize/control titles', () => {
    expect(sanitizeTitlePlans({ version: 1, sets: [good('01'), good('01')] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), listening: ['a', 'b', 'c'] }] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), reading: ['a', 'b', 'c', 'd'] }] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), listening: ['a', ' ', 'c', 'd'] }] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), reading: ['a', 'x'.repeat(201), 'c'] }] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), listening: ['a', 'b\nc', 'c', 'd'] }] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), id: '  ' }] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), id: 1 }] })).toBeNull()
    expect(sanitizeTitlePlans({ version: 1, sets: [{ ...good(), listening: 'nope' }] })).toBeNull()
  })

  it('drops non-finite or out-of-range means and invalid tier, keeps valid numbers', () => {
    const out = sanitizeTitlePlans({
      version: 1,
      sets: [{ ...good(), tier: '', listeningMean: Number.POSITIVE_INFINITY, readingMean: '63' }],
    })
    expect(out.sets[0].tier).toBeUndefined()
    expect(out.sets[0].listeningMean).toBeUndefined()
    expect(out.sets[0].readingMean).toBeUndefined()
    const out2 = sanitizeTitlePlans({ version: 1, sets: [{ ...good(), listeningMean: Number.NaN, readingMean: 101 }] })
    expect(out2.sets[0].listeningMean).toBeUndefined()
    expect(out2.sets[0].readingMean).toBeUndefined()
  })

  it('trims surrounding whitespace on ids and titles', () => {
    const out = sanitizeTitlePlans({
      version: 1,
      sets: [{ id: ' 01 ', listening: [' a ', 'b', 'c', 'd'], reading: [' e', 'f ', 'g'] }],
    })
    expect(out.sets[0].id).toBe('01')
    expect(out.sets[0].listening[0]).toBe('a')
  })
})
