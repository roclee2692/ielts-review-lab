import { describe, expect, test } from 'vitest'
import { WRITING_DRILL_BY_ID } from '../data/writingDrills.js'
import { analyzeWriting, recordWritingAttempt, emptyDrillState } from './sentenceTraining.js'
import { verifyDataRelations, verifyExtractedClaims, verifyMultiplier } from './dataRelationCheck.js'

describe('dataRelationCheck structured numeric verification', () => {
  test('verifyMultiplier handles strict bounds, approximations, and exact tripling', () => {
    // 20% -> 60% = exact 3.0x: "tripling" passes, "more than tripling" MUST fail!
    expect(verifyMultiplier(3, '', 'triple')).toBe(true)
    expect(verifyMultiplier(3, 'more than', 'triple')).toBe(false)
    expect(verifyMultiplier(3, 'over', 'triple')).toBe(false)
    expect(verifyMultiplier(3.1, 'more than', 'triple')).toBe(true)
    // 1.5 / 0.8 = 1.875x: "almost twice" passes; 0.8 / 1.5 = 0.533x fails
    expect(verifyMultiplier(1.5 / 0.8, 'almost', 'twice')).toBe(true)
    expect(verifyMultiplier(0.8 / 1.5, 'almost', 'twice')).toBe(false)
    // 12 / 30 = 0.4x: "more than twice" fails; 30 / 12 = 2.5x passes
    expect(verifyMultiplier(12 / 30, 'more than', 'twice')).toBe(false)
    expect(verifyMultiplier(30 / 12, 'more than', 'twice')).toBe(true)
    // 0.8 / 1.5 = 0.533x: "roughly half" passes
    expect(verifyMultiplier(0.8 / 1.5, 'roughly', 'half')).toBe(true)
  })

  test('blocks all four Codex counterexamples (both full-entity and short forms)', () => {
    const c1 = WRITING_DRILL_BY_ID['compare-01']
    for (const bad of [
      'Boys spent 0.8 hours exercising, almost twice as much as girls, who spent 1.5 hours.',
      '0.8 hours is almost twice 1.5 hours.',
    ]) {
      const res = analyzeWriting(c1, bad)
      expect(res.weak, bad).toBe(true)
      expect(res.verdict, bad).toBe('weak')
      expect(res.flags, bad).toContain('invalid-multiple')
    }

    const c3 = WRITING_DRILL_BY_ID['compare-03']
    const badC3 = analyzeWriting(c3, 'Coal was the largest source at 5%, while other sources accounted for 40%.')
    expect(badC3.weak).toBe(true)
    expect(badC3.flags).toContain('ranking-error')
    expect(badC3.flags).toContain('entity-value-mismatch')

    const c6 = WRITING_DRILL_BY_ID['compare-06']
    for (const bad of [
      'In Country A the share was 12%, which is more than twice the 30% recorded in Country B.',
      '12% is more than twice 30%.',
    ]) {
      const res = analyzeWriting(c6, bad)
      expect(res.weak, bad).toBe(true)
      expect(res.flags, bad).toContain('invalid-multiple')
    }

    const t1 = WRITING_DRILL_BY_ID['trend-01']
    const badT1 = analyzeWriting(t1, 'The proportion rose from 60% in 2010 to 20% in 2020.')
    expect(badT1.weak).toBe(true)
    expect(badT1.flags).toContain('numeric-direction-contradiction')
    expect(badT1.flags).toContain('year-value-mismatch')
  })

  test('blocks entity swap, year swap, ranking inversion, wrong multiple, temporal inversion, percent vs pp', () => {
    // Entity swap on compare-02
    const c2 = analyzeWriting(WRITING_DRILL_BY_ID['compare-02'], 'Women account for 45% of users of Product A, compared with 60% for Product B.')
    expect(c2.weak).toBe(true)
    expect(c2.flags).toContain('entity-value-mismatch')

    // Ranking inversion on compare-03 (followed by)
    const c3Seq = analyzeWriting(WRITING_DRILL_BY_ID['compare-03'], 'Coal accounted for 40%, followed by gas at 25% and renewables at 30%.')
    expect(c3Seq.weak).toBe(true)
    expect(c3Seq.flags).toContain('ranking-error')

    // Year swap with "in YEAR ... VALUE" phrasing on trend-01
    const t1Year = analyzeWriting(WRITING_DRILL_BY_ID['trend-01'], 'In 2010 online shopping was 60% and in 2020 it was 20%.')
    expect(t1Year.weak).toBe(true)
    expect(t1Year.flags).toContain('year-value-mismatch')

    // "more than tripling" on exact 3x (20% -> 60%)
    const t1Mult = analyzeWriting(WRITING_DRILL_BY_ID['trend-01'], 'Online shopping rose from 20% in 2010 to 60% in 2020, more than tripling over the decade.')
    expect(t1Mult.weak).toBe(true)
    expect(t1Mult.flags).toContain('invalid-multiple')

    // Temporal inversion ("between 2020 and 2010")
    const t1Time = analyzeWriting(WRITING_DRILL_BY_ID['trend-01'], 'Online shopping rose from 60% to 20% between 2020 and 2010.')
    expect(t1Time.weak).toBe(true)
    expect(t1Time.flags).toContain('temporal-order-error')
    expect(t1Time.flags).toContain('numeric-direction-contradiction')

    // Trailing participle contradiction
    const t6Trail = analyzeWriting(WRITING_DRILL_BY_ID['trend-06'], 'Average consumption went from 50 kg in 2015 to 40 kg in 2020, rising over the period.')
    expect(t6Trail.weak).toBe(true)
    expect(t6Trail.flags).toContain('numeric-direction-contradiction')

    // Decimal peak ranking error on trend-04
    const t4 = analyzeWriting(WRITING_DRILL_BY_ID['trend-04'], 'Sales peaked at 7 billion in 2018, lower than 9 billion in 2016 and 8.5 billion in 2017.')
    expect(t4.weak).toBe(true)
    expect(t4.flags).toContain('ranking-error')
    expect(t4.flags).toContain('year-value-mismatch')

    // Percent vs percentage points confusion
    const c4 = analyzeWriting(WRITING_DRILL_BY_ID['compare-04'], 'Public transport rose by 25 percent from 30% to 55%, while car use fell by 25 percent from 70% to 45%.')
    expect(c4.weak).toBe(true)
    expect(c4.flags).toContain('percent-vs-pp')

    // Year swap on trend-05
    const t5 = analyzeWriting(WRITING_DRILL_BY_ID['trend-05'], 'Book sales rose from 5 billion in 2010 to 6.5 billion in 2015 and then fell to 4 billion in 2020.')
    expect(t5.weak).toBe(true)
    expect(t5.flags).toContain('year-value-mismatch')

    // Entity/direction swap on trend-03
    const t3 = analyzeWriting(WRITING_DRILL_BY_ID['trend-03'], 'Between 2000 and 2020, coffee consumption in Country A fell from 5 kg to 2 kg, while Country B rose from 3 kg to 4 kg.')
    expect(t3.weak).toBe(true)
    expect(t3.flags).toContain('numeric-direction-contradiction')
  })

  test('accepts valid paraphrases with legal approximations and decimal numbers', () => {
    const t1 = analyzeWriting(WRITING_DRILL_BY_ID['trend-01'], 'Online shopping increased from 20% in 2010 to 60% in 2020, tripling over the period.')
    expect(t1.verdict).toBe('pass')
    expect(t1.weak).toBe(false)

    const c3 = analyzeWriting(WRITING_DRILL_BY_ID['compare-03'], 'Coal generated 40% of power, followed by renewables at 30%, gas at a quarter and other sources at 5%.')
    expect(c3.verdict).toBe('pass')
    expect(c3.weak).toBe(false)

    const t4 = analyzeWriting(WRITING_DRILL_BY_ID['trend-04'], 'Exports peaked at 9 billion in 2018, dropped to 7 billion in 2019 and then recovered to 8.5 billion in 2020.')
    expect(t4.verdict).toBe('pass')
    expect(t4.flags).toEqual([])
  })

  test('marks unparseable co-occurring numbers as uncertain / needs-review and NEVER clears weak', () => {
    const item = WRITING_DRILL_BY_ID['trend-01']
    const rel = verifyDataRelations(item.dataSpec, 'Regarding online shopping, figures such as 20% and 60% appeared for 2010 and 2020 with a rise.')
    expect(rel.uncertain).toBe(true)

    const first = recordWritingAttempt(emptyDrillState(), item, 'The proportion rose from 60% in 2010 to 20% in 2020.', 1000)
    expect(first.state.weak['writing:trend-01']).toBeTruthy()

    const retry = recordWritingAttempt(first.state, item, 'Regarding online shopping, figures such as 20% and 60% appeared for 2010 and 2020 with a rise.', 2000)
    expect(retry.result.verdict).toBe('needs-review')
    expect(retry.state.weak['writing:trend-01']).toBeTruthy()
  })

  test('P0-1: blocks subject polarity swaps (women/men, boys/girls, imports/exports, urban/rural, support/oppose, products/countries)', () => {
    // compare-02 exact Codex counterexample: Women -> Men
    const c2 = WRITING_DRILL_BY_ID['compare-02']
    const womenToMen = analyzeWriting(c2, c2.reference.replace('Women', 'Men'))
    expect(womenToMen.weak).toBe(true)
    expect(womenToMen.verdict).toBe('weak')
    expect(womenToMen.flags).toContain('missing-object')
    expect(womenToMen.flags).toContain('subject-conflict')

    // Product A <-> Product B swap
    const prodSwap = analyzeWriting(c2, 'Women make up 60% of users of Product B, compared with 45% for Product A.')
    expect(prodSwap.weak).toBe(true)
    expect(prodSwap.flags).toContain('entity-value-mismatch')

    // Boys <-> Girls swap on compare-01
    const genderGroupSwap = analyzeWriting(WRITING_DRILL_BY_ID['compare-01'], 'Girls spent an average of 1.5 hours a day exercising, almost twice as much as boys, who spent only 0.8 hours.')
    expect(genderGroupSwap.weak).toBe(true)
    expect(genderGroupSwap.flags).toContain('entity-value-mismatch')

    // Country A <-> Country B swap on compare-06
    const countrySwap = analyzeWriting(WRITING_DRILL_BY_ID['compare-06'], 'Renewable sources accounted for 30% of electricity generation in Country B, more than twice the figure for Country A, which stood at 12%.')
    expect(countrySwap.weak).toBe(true)
    expect(countrySwap.flags).toContain('entity-value-mismatch')

    // Imports <-> Exports swap on trend-04
    const tradeSwap = analyzeWriting(WRITING_DRILL_BY_ID['trend-04'], 'Imports peaked at 9 billion in 2018, dropped to 7 billion in 2019 and then recovered to 8.5 billion in 2020.')
    expect(tradeSwap.weak).toBe(true)
    expect(tradeSwap.flags).toContain('subject-conflict')

    // Urban <-> Rural polarity conflict
    const urbanSpec = { unit: '%', objects: [['urban']], series: [{ entity: 'urban', aliases: ['urban'], points: [{ year: 2010, value: 30 }, { year: 2020, value: 55 }] }] }
    const urbanRes = verifyDataRelations(urbanSpec, 'Rural population rose from 30% in 2010 to 55% in 2020.', 'urban population rose from 30% to 55%')
    expect(urbanRes.flags).toContain('subject-conflict')

    // Support <-> Oppose polarity conflict
    const supportSpec = { unit: '%', objects: [['support']], series: [{ entity: 'support', aliases: ['support'], points: [{ year: 2010, value: 40 }, { year: 2020, value: 65 }] }] }
    const supportRes = verifyDataRelations(supportSpec, 'Those who oppose the policy rose from 40% in 2010 to 65% in 2020.', 'support for the policy rose from 40% to 65%')
    expect(supportRes.flags).toContain('subject-conflict')
  })

  test('P0-2: distinguishes percentage points (+40 pp), relative change (+200%), and ratio of original (300%)', () => {
    const t1 = WRITING_DRILL_BY_ID['trend-01']
    const sub = phrase => t1.reference.replace('tripling over the decade.', phrase)

    // Exact Codex counterexample: 60 pp MUST fail (correct is 40 pp)
    const bad60 = analyzeWriting(t1, sub('an increase of 60 percentage points over the decade.'))
    expect(bad60.weak).toBe(true)
    expect(bad60.flags).toContain('invalid-difference')

    const badSixty = analyzeWriting(t1, sub('an increase of sixty percentage points over the decade.'))
    expect(badSixty.weak).toBe(true)
    expect(badSixty.flags).toContain('invalid-difference')

    // Correct forms: 40 pp, 200% increase, 300% of 2010 level
    expect(analyzeWriting(t1, sub('an increase of 40 percentage points over the decade.')).verdict).toBe('pass')
    expect(analyzeWriting(t1, sub('a 200% increase over the decade.')).verdict).toBe('pass')
    expect(analyzeWriting(t1, sub('reaching 300% of its 2010 level.')).verdict).toBe('pass')
    expect(analyzeWriting(t1, sub('an increase of more than 35 percentage points over the decade.')).verdict).toBe('pass')

    // Confusions & wrong bounds
    expect(analyzeWriting(t1, 'Online shopping rose by 40% from 20% in 2010 to 60% in 2020.').flags).toContain('percent-vs-pp')
    expect(analyzeWriting(t1, sub('an increase of 40% over the decade.')).flags).toContain('percent-vs-pp')
    expect(analyzeWriting(t1, sub('a 300% increase over the decade.')).flags).toContain('invalid-percent-change')
    expect(analyzeWriting(t1, sub('reaching 200% of its 2010 level.')).flags).toContain('invalid-multiple')
    expect(analyzeWriting(t1, sub('an increase of more than 40 percentage points over the decade.')).flags).toContain('invalid-difference')
    expect(analyzeWriting(t1, sub('an increase of less than 40 percentage points over the decade.')).flags).toContain('invalid-difference')
    expect(analyzeWriting(t1, sub('a drop of 40 percentage points over the decade.')).flags).toContain('numeric-direction-contradiction')

    // Four-layer architecture honesty check (P1-1)
    expect(bad60.layers.form.label).toBe('本地形式检查')
    expect(bad60.layers.dataRelation.status).toBe('fail')
    expect(bad60.layers.aiSemantic.status).toBe('not-run')
    expect(bad60.layers.selfReview.options).toEqual(['again', 'hard', 'good', 'easy'])
  })

  test('v0.9.5 Repro 1: trend-01 blocks a gain of 60 percentage points and a fourfold increase and records weak', () => {
    const t1 = WRITING_DRILL_BY_ID['trend-01']
    const bad60Gain = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 60 percentage points over the decade.'
    const badFourfold = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.'

    const r60 = recordWritingAttempt(emptyDrillState(), t1, bad60Gain, 1000)
    expect(r60.result.weak).toBe(true)
    expect(r60.result.verdict).toBe('weak')
    expect(r60.result.flags).toContain('invalid-difference')
    expect(r60.result.layers.dataRelation.status).toBe('fail')
    expect(r60.state.weak['writing:trend-01']).toBeTruthy()

    const r4x = recordWritingAttempt(emptyDrillState(), t1, badFourfold, 2000)
    expect(r4x.result.weak).toBe(true)
    expect(r4x.result.verdict).toBe('weak')
    expect(r4x.result.flags).toContain('invalid-multiple')
    expect(r4x.result.layers.dataRelation.status).toBe('fail')
    expect(r4x.state.weak['writing:trend-01']).toBeTruthy()
  })

  test('v0.9.5 verifyExtractedClaims: 4 statuses, raw hard-conflict priority, completeness gate, and raw uncertainty downgrade', () => {
    const t1 = WRITING_DRILL_BY_ID['trend-01']
    const ctx = `${t1.source} ${t1.reference}`
    const goodAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 40 percentage points over the decade.'
    const fourfoldAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.'
    const only2010 = [
      { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
    ]
    const fullT1 = [
      { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
      { subject: 'online shopping', value: '60', unit: '%', timeframe: '2020', comparison: 'level', direction: 'up' },
    ]

    // 1. not-applicable when spec missing
    expect(verifyExtractedClaims(null, only2010, ctx, goodAnswer)).toMatchObject({ status: 'not-applicable', checkedCount: 0 })

    // 2. Hard math conflict priority: raw fourfold answer MUST return fail even when AI only extracts 2010: 20% or []
    const rawFailPartial = verifyExtractedClaims(t1.dataSpec, only2010, ctx, fourfoldAnswer)
    expect(rawFailPartial.status).toBe('fail')
    expect(rawFailPartial.flags).toContain('invalid-multiple')

    const rawFailEmpty = verifyExtractedClaims(t1.dataSpec, [], ctx, fourfoldAnswer)
    expect(rawFailEmpty.status).toBe('fail')
    expect(rawFailEmpty.flags).toContain('invalid-multiple')

    // 3. Empty or unmapped extractedClaims -> insufficient
    const emptyRes = verifyExtractedClaims(t1.dataSpec, [], ctx, goodAnswer)
    expect(emptyRes.status).toBe('insufficient')
    expect(emptyRes.flags).toContain('no-extracted-claims')

    const unmappedRes = verifyExtractedClaims(t1.dataSpec, [
      { subject: 'online shopping', value: 'N/A', unit: '', timeframe: '', comparison: 'note', direction: 'none' },
    ], ctx, goodAnswer)
    expect(unmappedRes.status).toBe('insufficient')
    expect(unmappedRes.flags).toContain('unmapped-claims')

    // 4. Incomplete extraction gate: ONLY 2010: 20% -> insufficient with incomplete-extracted-claims & Chinese issue
    const partialRes = verifyExtractedClaims(t1.dataSpec, only2010, ctx, goodAnswer)
    expect(partialRes.status).toBe('insufficient')
    expect(partialRes.coverage).toEqual({ covered: 1, total: 2 })
    expect(partialRes.flags).toContain('incomplete-extracted-claims')
    expect(partialRes.issues.join(' ')).toMatch(/未完整覆盖|缺失/)

    // Valid pp delta alone does NOT cover missing 2020 endpoint
    const partialPlusPp = verifyExtractedClaims(t1.dataSpec, [
      ...only2010,
      { subject: 'online shopping', value: '40', unit: 'pp', timeframe: '2010-2020', comparison: 'percentage_points', direction: 'up' },
    ], ctx, goodAnswer)
    expect(partialPlusPp.status).toBe('insufficient')
    expect(partialPlusPp.coverage).toEqual({ covered: 1, total: 2 })
    expect(partialPlusPp.flags).toContain('incomplete-extracted-claims')

    // Duplicate 2010 claims cannot spoof 2/2 coverage
    const duplicatePartial = verifyExtractedClaims(t1.dataSpec, [...only2010, ...only2010], ctx, goodAnswer)
    expect(duplicatePartial.status).toBe('insufficient')
    expect(duplicatePartial.coverage).toEqual({ covered: 1, total: 2 })

    // Missing years on multi-point time series cannot pass completeness gate
    const noYearsRes = verifyExtractedClaims(t1.dataSpec, [
      { subject: 'online shopping', value: '20', unit: '%', timeframe: '', comparison: 'level', direction: 'up' },
      { subject: 'online shopping', value: '60', unit: '%', timeframe: '', comparison: 'level', direction: 'up' },
    ], ctx, goodAnswer)
    expect(noYearsRes.status).toBe('insufficient')
    expect(noYearsRes.flags).toContain('incomplete-extracted-claims')

    // 5. Raw answer with unverified extra number (uncertain: true) CANNOT pass even with full claims
    const uncertainAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, while reaching 73% in some areas.'
    const downgraded = verifyExtractedClaims(t1.dataSpec, fullT1, ctx, uncertainAnswer)
    expect(downgraded.status).toBe('insufficient')
    expect(downgraded.flags).toContain('unverified-numeric-claim')

    // 6. Complete extraction + clean answer -> pass with full coverage
    const passRes = verifyExtractedClaims(t1.dataSpec, [
      ...fullT1,
      { subject: 'online shopping', value: '40', unit: 'pp', timeframe: '2010-2020', comparison: 'percentage_points', direction: 'up' },
    ], ctx, goodAnswer)
    expect(passRes.status).toBe('pass')
    expect(passRes.coverage).toEqual({ covered: 2, total: 2 })
    expect(passRes.issues).toEqual([])
    expect(passRes.flags).toEqual([])
    expect(passRes.checkedCount).toBeGreaterThanOrEqual(2)
  })

  test('v0.9.5 verifyExtractedClaims handles multi-entity, static, and flat multi-year series completeness', () => {
    // compare-02: both Product A and Product B must be covered
    const c2 = WRITING_DRILL_BY_ID['compare-02']
    const c2Partial = verifyExtractedClaims(c2.dataSpec, [
      { subject: 'Product A', value: '60', unit: '%', timeframe: '', comparison: 'level', direction: 'none' },
    ], `${c2.source} ${c2.reference}`, c2.reference)
    expect(c2Partial.status).toBe('insufficient')
    expect(c2Partial.coverage).toEqual({ covered: 1, total: 2 })

    const c2Full = verifyExtractedClaims(c2.dataSpec, [
      { subject: 'Product A', value: '60', unit: '%', timeframe: '', comparison: 'level', direction: 'none' },
      { subject: 'Product B', value: '45', unit: '%', timeframe: '', comparison: 'level', direction: 'none' },
    ], `${c2.source} ${c2.reference}`, c2.reference)
    expect(c2Full.status).toBe('pass')
    expect(c2Full.coverage).toEqual({ covered: 2, total: 2 })

    // trend-02: 2015: 50%, 2020: 35%, 2025: 35% (flat 2020-2025 covers both endpoints)
    const t2 = WRITING_DRILL_BY_ID['trend-02']
    const t2FlatPass = verifyExtractedClaims(t2.dataSpec, [
      { subject: 'private car', value: '50', unit: '%', timeframe: '2015', comparison: 'level', direction: 'down' },
      { subject: 'private car', value: '35', unit: '%', timeframe: '2020-2025', comparison: 'level', direction: 'flat' },
    ], `${t2.source} ${t2.reference}`, t2.reference)
    expect(t2FlatPass.status).toBe('pass')
    expect(t2FlatPass.coverage).toEqual({ covered: 3, total: 3 })

    // compare-03: 4 static entities with max/min + echoed chart year 2020
    const c3 = WRITING_DRILL_BY_ID['compare-03']
    const c3Full = verifyExtractedClaims(c3.dataSpec, [
      { subject: 'coal', value: '40', unit: '%', timeframe: '2020', comparison: 'max', direction: 'none' },
      { subject: 'renewables', value: '30', unit: '%', timeframe: '2020', comparison: 'level', direction: 'none' },
      { subject: 'gas', value: '25', unit: '%', timeframe: '2020', comparison: 'level', direction: 'none' },
      { subject: 'other sources', value: '5', unit: '%', timeframe: '2020', comparison: 'min', direction: 'none' },
    ], `${c3.source} ${c3.reference}`, c3.reference)
    expect(c3Full.status).toBe('pass')
    expect(c3Full.coverage).toEqual({ covered: 4, total: 4 })

    // compare-06: single-point timed entities pass even if AI omits year
    const c6 = WRITING_DRILL_BY_ID['compare-06']
    const c6Full = verifyExtractedClaims(c6.dataSpec, [
      { subject: 'Country A', value: '30', unit: '%', timeframe: '', comparison: 'level', direction: 'none' },
      { subject: 'Country B', value: '12', unit: '%', timeframe: '', comparison: 'level', direction: 'none' },
    ], `${c6.source} ${c6.reference}`, c6.reference)
    expect(c6Full.status).toBe('pass')
    expect(c6Full.coverage).toEqual({ covered: 2, total: 2 })
  })
})
