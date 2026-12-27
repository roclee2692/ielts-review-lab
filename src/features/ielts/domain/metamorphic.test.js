import { describe, expect, test } from 'vitest'
import { ALL_WRITING_DRILLS, WRITING_DRILL_BY_ID } from '../data/writingDrills.js'
import {
  analyzeWriting, applyAiWritingEvaluation, applyWritingSelfGrade, emptyDrillState,
  recordWritingAttempt, saveDrillDraft, weakKey,
} from './sentenceTraining.js'
import { verifyExtractedClaims } from './dataRelationCheck.js'

describe('Metamorphic Testing: semantic-preserving and error-preserving transformations', () => {
  const t1 = WRITING_DRILL_BY_ID['trend-01'] // 2010: 20% -> 2020: 60% (online shopping)
  const c2 = WRITING_DRILL_BY_ID['compare-02'] // Women: Product A 60%, Product B 45%
  const c4 = WRITING_DRILL_BY_ID['compare-04'] // 2000->2020: urban 30%->55%, rural 70%->45%
  const p2 = WRITING_DRILL_BY_ID['process-02'] // coffee: pick -> dry -> roast -> grind -> brew

  test('MR-1 (Synonym invariance): valid synonyms preserve non-weak evaluation across paraphrases', () => {
    const validParaphrases = [
      'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, tripling over the decade.',
      'The share of online shopping increased dramatically from 20% in 2010 to 60% in 2020, a threefold rise over the decade.',
      'Online shopping climbed steadily from 20% in 2010 to 60% in 2020, a gain of 40 percentage points.',
      'The percentage of online shopping grew sharply from 20% in 2010 to 60% in 2020, representing a 200% increase.',
      'Online shopping grew from 20% in 2010 to 60% in 2020, a gain of 200% over the decade.',
      'Online shopping rose sharply from 20% in 2010 to 60% in 2020, a 200% boost over the decade.',
      'Online shopping surged from 20% in 2010 to 60% in 2020, reaching 300% of its 2010 level.',
      'Online shopping rose from 20% in 2010 to 60% in 2020, a 3x jump and more than doubling over the decade.',
    ]
    for (const sentence of validParaphrases) {
      const res = analyzeWriting(t1, sentence)
      expect(res.weak, sentence).toBe(false)
      expect(res.layers.dataRelation.status, sentence).toBe('pass')
      expect(res.flags, sentence).toEqual([])
    }
  })

  test('MR-2 (Error invariance across arbitrary phrasings): wrong pp or wrong multiplier ALWAYS fails regardless of noun/verb', () => {
    const wrongPpPhrasings = [
      'an increase of 60 percentage points',
      'a gain of 60 percentage points',
      'a leap of 60 percentage points',
      'a shift of 60 pp',
      'an expansion of sixty percentage points',
      '60 percentage points higher',
      'an increase of more than 40 percentage points',
      'a gain of less than 40 percentage points',
    ]
    for (const phrase of wrongPpPhrasings) {
      const txt = `The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, ${phrase} over the decade.`
      const res = analyzeWriting(t1, txt)
      expect(res.verdict, phrase).not.toBe('pass')
      expect(res.weak, phrase).toBe(true)
      expect(res.flags, phrase).toContain('invalid-difference')
    }

    const wrongMultipliers = [
      'a fourfold increase',
      'a fivefold rise',
      'a 4-fold jump',
      'a 4x rise',
      'a 4× jump',
      'quadrupling',
      'growing four times',
      'growing seven times',
      'a tenfold leap',
      'doubling',
      'halving',
      'more than tripling',
    ]
    for (const phrase of wrongMultipliers) {
      const txt = `The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, ${phrase} over the decade.`
      const res = analyzeWriting(t1, txt)
      expect(res.verdict, phrase).not.toBe('pass')
      expect(res.weak, phrase).toBe(true)
      expect(res.flags, phrase).toContain('invalid-multiple')
    }

    // Wrong relative-% phrasings with arbitrary nouns (not just "increase") MUST fail rather than matching raw 60% or ratio 300%!
    const wrongRelPctPhrasings = [
      ['a gain of 60%', 'invalid-percent-change'],
      ['a leap of 60%', 'invalid-percent-change'],
      ['a 60% gain', 'invalid-percent-change'],
      ['up by 60%', 'invalid-percent-change'],
      ['a gain of 300%', 'invalid-percent-change'],
      ['a 300% boost', 'invalid-percent-change'],
      ['a gain of 40%', 'percent-vs-pp'],
      ['a 40% boost', 'percent-vs-pp'],
      ['jumped by 40%', 'percent-vs-pp'],
    ]
    for (const [phrase, expectedFlag] of wrongRelPctPhrasings) {
      const txt = `The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, ${phrase} over the decade.`
      const res = analyzeWriting(t1, txt)
      expect(res.verdict, phrase).not.toBe('pass')
      expect(res.weak, phrase).toBe(true)
      expect(res.flags, phrase).toContain(expectedFlag)
    }

    // Wrong direction inside a valid-magnitude pp phrasing ("a loss of 40 pp" on an upward trend) MUST fail!
    const dirConflict = analyzeWriting(t1, 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a loss of 40 percentage points over the decade.')
    expect(dirConflict.weak).toBe(true)
    expect(dirConflict.flags).toContain('numeric-direction-contradiction')
  })

  test('MR-3 (Unaccounted numeric fail-closed): extra unverified percentage/value downgrades to needs-review, NEVER pass', () => {
    const strange = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, while reaching 73% in some areas.'
    const res = analyzeWriting(t1, strange)
    expect(res.verdict).not.toBe('pass')
    expect(res.flags).toContain('unverified-numeric-claim')

    // Even a derived number (200%) in an unrecognized/ambiguous construction MUST NOT pass blindly without typed verification!
    const ambiguous = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, marking 200% overall.'
    const resAmb = analyzeWriting(t1, ambiguous)
    expect(resAmb.verdict).toBe('needs-review')
    expect(resAmb.flags).toContain('unverified-numeric-claim')
  })

  test('MR-4 (Digit <-> word number invariance): digit and spelled-out numbers yield equivalent verdicts', () => {
    const digitOk = analyzeWriting(t1, 'Online shopping increased from 20% in 2010 to 60% in 2020, a gain of 40 percentage points.')
    const wordOk = analyzeWriting(t1, 'Online shopping increased from twenty percent in 2010 to sixty percent in 2020, a gain of forty percentage points.')
    expect(digitOk.verdict).toBe(wordOk.verdict)
    expect(digitOk.weak).toBe(false)

    const digitBad = analyzeWriting(t1, 'Online shopping increased from 20% in 2010 to 60% in 2020, a gain of 60 percentage points.')
    const wordBad = analyzeWriting(t1, 'Online shopping increased from twenty percent in 2010 to sixty percent in 2020, a gain of sixty percentage points.')
    expect(digitBad.weak).toBe(true)
    expect(wordBad.weak).toBe(true)
    expect(digitBad.flags).toContain('invalid-difference')
    expect(wordBad.flags).toContain('invalid-difference')
  })

  test('MR-5 (Active <-> passive conversion): valid active/passive shifts preserve content coverage without false weak', () => {
    const passiveRef = analyzeWriting(p2, p2.reference)
    const passiveAlt = analyzeWriting(p2, 'First, coffee beans are picked and dried in the sun. Next, the dried beans are roasted and ground before finally being brewed into coffee.')
    expect(passiveRef.weak).toBe(false)
    expect(passiveAlt.weak).toBe(false)

    const para1 = WRITING_DRILL_BY_ID['paraphrase-01']
    const passiveView = analyzeWriting(para1, para1.reference)
    const activeView = analyzeWriting(para1, 'Many people argue that higher education should be free for all students.')
    expect(passiveView.weak).toBe(false)
    expect(activeView.weak).toBe(false)
  })

  test('MR-6 (Subject, time, negation & reverse comparison invariance): flips ALWAYS block pass', () => {
    // Subject swap: Women -> Men
    expect(analyzeWriting(c2, c2.reference.replace('Women', 'Men')).weak).toBe(true)
    // Entity swap: urban <-> rural values swapped
    const swapUrbanRural = analyzeWriting(c4, 'The urban population fell from 70% in 2000 to 45% in 2020, whereas the rural population rose from 30% to 55%.')
    expect(swapUrbanRural.weak).toBe(true)
    // Time swap: 2010 <-> 2020
    const swapYears = analyzeWriting(t1, 'The proportion of people shopping online rose sharply from 20% in 2020 to 60% in 2010, tripling over the decade.')
    expect(swapYears.weak).toBe(true)
    // Negation inversion
    const negated = analyzeWriting(WRITING_DRILL_BY_ID['translate-02'], 'Governments should never invest in public transport to reduce traffic congestion in cities.')
    expect(negated.weak).toBe(true)
    // Reverse comparison on compare-01
    const reverseCmp = analyzeWriting(WRITING_DRILL_BY_ID['compare-01'], 'Girls spent 1.5 hours exercising, almost twice as much as boys at 0.8 hours.')
    expect(reverseCmp.weak).toBe(true)
  })

  test('MR-7 (Global non-auto-clear invariant): offline rules NEVER auto-remove weak across ALL 54 open writing items', () => {
    const openItems = ALL_WRITING_DRILLS.filter(d => d.kind === 'open')
    expect(openItems).toHaveLength(54)
    for (const item of openItems) {
      const s0 = recordWritingAttempt(emptyDrillState(), item, 'bad', 100).state
      expect(s0.weak[weakKey('writing', item.id)], item.id).toBeTruthy()
      // Even submitting the exact reference offline MUST NOT silently clear weak!
      const s1 = recordWritingAttempt(s0, item, item.reference, 200)
      expect(s1.state.weak[weakKey('writing', item.id)], `offline must not auto-clear ${item.id}`).toBeTruthy()
      expect(s1.result.canAutoClearWeak).toBe(false)
    }
    // Explicit manual self-grade DOES retain user authority to confirm mastery:
    const s0 = recordWritingAttempt(emptyDrillState(), t1, 'bad', 100).state
    const manualGood = applyWritingSelfGrade(s0, t1, 'good', 300)
    expect(manualGood.weak[weakKey('writing', t1.id)]).toBeUndefined()
  })

  test('MR-8 (Hybrid AI claim extraction + deterministic local math): AI cannot override bad math or partial extraction, real verified pass can clear weak', () => {
    const ctx = `${t1.source} ${t1.reference}`
    const bad60Answer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 60 percentage points over the decade.'
    const bad4xAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.'
    const goodAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 40 percentage points over the decade.'

    const subBad60 = recordWritingAttempt(emptyDrillState(), t1, bad60Answer, 100)
    expect(subBad60.state.weak[weakKey('writing', t1.id)]).toBeTruthy()

    // Case A: AI claims `consistent` with high confidence, BUT extracted claim says 60 pp -> local math MUST FAIL & keep weak!
    const badAiClaims = [
      { subject: 'online shopping', value: '60', unit: 'pp', timeframe: '2010-2020', comparison: 'percentage_points', direction: 'up' },
    ]
    const localFail = verifyExtractedClaims(t1.dataSpec, badAiClaims, ctx, bad60Answer)
    expect(localFail.status).toBe('fail')
    expect(localFail.flags).toContain('invalid-difference')
    const afterBadAi = applyAiWritingEvaluation(
      subBad60.state,
      t1,
      { extractedClaims: badAiClaims, semanticConsistency: 'consistent', confidence: 0.95 },
      localFail,
      { itemId: t1.id, attemptId: subBad60.attemptId, answerText: bad60Answer, mock: false, independent: true },
      150,
    )
    expect(afterBadAi.weak[weakKey('writing', t1.id)]).toBeTruthy()

    // Case B: AI extracts fourfold (4x) OR extracts only partial 2010: 20% on a fourfold answer -> local math MUST FAIL!
    const badFourfold = verifyExtractedClaims(t1.dataSpec, [
      { subject: 'online shopping', value: '4', unit: 'fold', timeframe: '2010-2020', comparison: 'multiple', direction: 'up' },
    ], ctx, bad4xAnswer)
    expect(badFourfold.status).toBe('fail')
    expect(badFourfold.flags).toContain('invalid-multiple')

    const subBad4x = recordWritingAttempt(subBad60.state, t1, bad4xAnswer, 170)
    const partialOn4x = verifyExtractedClaims(t1.dataSpec, [
      { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
    ], ctx, bad4xAnswer)
    expect(partialOn4x.status).toBe('fail')
    expect(partialOn4x.flags).toContain('invalid-multiple')
    const afterPartial4x = applyAiWritingEvaluation(
      subBad4x.state,
      t1,
      { extractedClaims: [{ subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' }], semanticConsistency: 'consistent', confidence: 0.96 },
      partialOn4x,
      { itemId: t1.id, attemptId: subBad4x.attemptId, answerText: bad4xAnswer, mock: false, independent: true },
      180,
    )
    expect(afterPartial4x.weak[weakKey('writing', t1.id)]).toBeTruthy()

    // Record a valid independent retry (weak remains until verified AI+math pass)
    const subGood = recordWritingAttempt(subBad4x.state, t1, goodAnswer, 200)
    expect(subGood.state.weak[weakKey('writing', t1.id)]).toBeTruthy()

    // Case C: Partial extraction (missing 2020: 60%) on valid answer -> insufficient, NEVER clears weak!
    const partialOnlyClaims = [
      { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
      { subject: 'online shopping', value: '40', unit: 'pp', timeframe: '2010-2020', comparison: 'percentage_points', direction: 'up' },
    ]
    const localPartial = verifyExtractedClaims(t1.dataSpec, partialOnlyClaims, ctx, goodAnswer)
    expect(localPartial.status).toBe('insufficient')
    expect(localPartial.flags).toContain('incomplete-extracted-claims')
    const afterPartial = applyAiWritingEvaluation(
      subGood.state,
      t1,
      { extractedClaims: partialOnlyClaims, semanticConsistency: 'consistent', confidence: 0.95 },
      localPartial,
      { itemId: t1.id, attemptId: subGood.attemptId, answerText: goodAnswer, mock: false, independent: true },
      220,
    )
    expect(afterPartial.weak[weakKey('writing', t1.id)]).toBeTruthy()

    // Full coverage claims for trend-01 (both 2010: 20% and 2020: 60%, plus 40 pp)
    const validClaims = [
      { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
      { subject: 'online shopping', value: '60', unit: '%', timeframe: '2020', comparison: 'level', direction: 'up' },
      { subject: 'online shopping', value: '40', unit: 'pp', timeframe: '2010-2020', comparison: 'percentage_points', direction: 'up' },
    ]
    const localPass = verifyExtractedClaims(t1.dataSpec, validClaims, ctx, goodAnswer)
    expect(localPass.status).toBe('pass')
    expect(localPass.coverage).toEqual({ covered: 2, total: 2 })

    // Case D: Mock AI output NEVER clears weak!
    const afterMock = applyAiWritingEvaluation(
      subGood.state,
      t1,
      { extractedClaims: validClaims, semanticConsistency: 'consistent', confidence: 0.95 },
      localPass,
      { itemId: t1.id, attemptId: subGood.attemptId, answerText: goodAnswer, mock: true, independent: true },
      250,
    )
    expect(afterMock.weak[weakKey('writing', t1.id)]).toBeTruthy()

    // Case E: Non-independent attempt NEVER clears weak even if AI + local math pass!
    const subAssisted = recordWritingAttempt(subBad4x.state, t1, goodAnswer, 255, { viewedHint: true })
    const afterAssisted = applyAiWritingEvaluation(
      subAssisted.state,
      t1,
      { extractedClaims: validClaims, semanticConsistency: 'consistent', confidence: 0.92 },
      localPass,
      { itemId: t1.id, attemptId: subAssisted.attemptId, answerText: goodAnswer, mock: false, independent: true },
      260,
    )
    expect(afterAssisted.weak[weakKey('writing', t1.id)]).toBeTruthy()

    // Case F: Real + independent + high-confidence + complete local math PASS + matching attemptId clears weak!
    const afterReal = applyAiWritingEvaluation(
      subGood.state,
      t1,
      { extractedClaims: validClaims, semanticConsistency: 'consistent', confidence: 0.92 },
      localPass,
      { itemId: t1.id, attemptId: subGood.attemptId, answerText: goodAnswer, mock: false, independent: true },
      300,
    )
    expect(afterReal.weak[weakKey('writing', t1.id)]).toBeUndefined()
  })

  test('MR-9 (Monotonic assistance lifecycle): draft restore on same attemptId can NEVER reset viewedHint or viewedOldAnswer to false', () => {
    const key = weakKey('writing', 'translate-01')
    let state = saveDrillDraft(emptyDrillState(), key, {
      attemptId: 'att-100', sessionMode: 'retest', viewedHint: true, viewedOldAnswer: false, text: '',
    }, 10)
    expect(state.drafts[key]).toMatchObject({ attemptId: 'att-100', sessionMode: 'retest', viewedHint: true, viewedOldAnswer: false })

    // Simulate reload/typing flushing `viewedHint: false` on same attemptId -> monotonic guard MUST keep `true`!
    state = saveDrillDraft(state, key, {
      attemptId: 'att-100', text: 'typed after reload', viewedHint: false,
    }, 20)
    expect(state.drafts[key].viewedHint).toBe(true)
    expect(state.drafts[key].text).toBe('typed after reload')

    // Starting a BRAND-NEW attemptId cleanly resets assistance flags AND never leaks old rewrite/locked state!
    state = saveDrillDraft(state, key, {
      attemptId: 'att-100', rewrite: 'old attempt rewrite', locked: true, stage: 'rewrite',
    }, 25)
    state = saveDrillDraft(state, key, {
      attemptId: 'att-200', sessionMode: 'fresh', text: '', viewedHint: false, viewedOldAnswer: false,
    }, 30)
    expect(state.drafts[key]).toMatchObject({
      attemptId: 'att-200', sessionMode: 'fresh', text: '', rewrite: '', secondRewrite: '', locked: false, stage: 'draft', viewedHint: false, viewedOldAnswer: false,
    })
  })
})
