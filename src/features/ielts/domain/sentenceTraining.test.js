import { describe, expect, test } from 'vitest'
import { ALL_GRAMMAR, GRAMMAR_BY_ID } from '../data/grammar.js'
import { ALL_WRITING_DRILLS, WRITING_DRILL_BY_ID } from '../data/writingDrills.js'
import {
  WRITING_EVAL_RULE_VERSION,
  addWeak, analyzeWriting, applyAiWritingEvaluation, applyWritingSelfGrade, checkGrammarItem, checkWritingChoice,
  clearDrillDraft, compareRewrite, drillSummary, emptyDrillState, grammarAnswerText, grammarHasResponse,
  grammarWeakEntry, isValidOptionIndex, isWeak, normalizeDrillState, recommendNextGrammarItem,
  recommendNextWritingItem, recordGrammarAttempt, recordWritingAttempt, referenceOverlap, removeWeak,
  saveDrillDraft, saveRewrite, shuffleOptions, weakDrills, weakKey, wordCount, writingWeakEntry,
} from './sentenceTraining.js'
import { verifyExtractedClaims } from './dataRelationCheck.js'

const IRRELEVANT_CAT = 'The cat sat on the mat and watched the rain outside the kitchen window all afternoon without moving once.'

describe('strict domain-layer input validation (P0-4)', () => {
  test('isValidOptionIndex rejects null, strings, booleans, NaN, floats and out-of-range indices', () => {
    for (const bad of [null, undefined, '', ' ', '0', '1', false, true, NaN, Infinity, -1, 1.5, 4, 99, {}, []]) {
      expect(isValidOptionIndex(bad, 4), String(bad)).toBe(false)
    }
    expect(isValidOptionIndex(0, 4)).toBe(true)
    expect(isValidOptionIndex(3, 4)).toBe(true)
  })

  test('checkGrammarItem never marks null, empty string or out-of-range indices correct', () => {
    for (const item of ALL_GRAMMAR) {
      for (const bad of [null, undefined, '', '   ', false, true, NaN, -1, 99]) {
        expect(checkGrammarItem(item, bad).correct, `${item.id}:${String(bad)}`).toBe(false)
        expect(grammarHasResponse(item, bad), `has:${item.id}:${String(bad)}`).toBe(false)
      }
      expect(checkGrammarItem(item, '0').correct, `${item.id}:str0`).toBe(false)
      if (item.kind !== 'cloze') expect(grammarHasResponse(item, '0'), `has:${item.id}:str0`).toBe(false)
    }
    const analysis = GRAMMAR_BY_ID['long-01']
    expect(checkGrammarItem(analysis, [null, 1, 1]).correct).toBe(false)
    expect(checkGrammarItem(analysis, [1, 1]).correct).toBe(false)
    expect(checkGrammarItem(analysis, [1, 1, 99]).correct).toBe(false)
  })

  test('checkWritingChoice never marks null, empty string or invalid indices correct', () => {
    for (const item of ALL_WRITING_DRILLS.filter(d => d.kind === 'choice')) {
      for (const bad of [null, undefined, '', '0', false, -1, 99, NaN]) {
        expect(checkWritingChoice(item, bad).correct, `${item.id}:${String(bad)}`).toBe(false)
      }
      expect(checkWritingChoice(item, item.answer).correct).toBe(true)
    }
  })
})

describe('grammar checking and option shuffling', () => {
  test('choice and error items are checked by canonical option index', () => {
    const choice = GRAMMAR_BY_ID['tense-01']
    expect(checkGrammarItem(choice, 2)).toMatchObject({ correct: true, expected: 'had been collecting' })
    expect(checkGrammarItem(choice, 0)).toMatchObject({ correct: false })
    const error = GRAMMAR_BY_ID['agreement-01']
    expect(checkGrammarItem(error, 2).correct).toBe(true)
    expect(grammarAnswerText(error)).toBe('错在：have risen')
  })

  test('cloze accepts listed forms regardless of case, spacing and end punctuation', () => {
    const cloze = GRAMMAR_BY_ID['tense-03']
    expect(checkGrammarItem(cloze, '  has   received. ').correct).toBe(true)
    expect(checkGrammarItem(cloze, 'Has received').correct).toBe(true)
    expect(checkGrammarItem(cloze, 'received')).toMatchObject({ correct: false, expected: 'has received' })
    expect(grammarHasResponse(cloze, '   ')).toBe(false)
    expect(grammarHasResponse(cloze, 'has received')).toBe(true)
  })

  test('long-sentence analysis requires every step and reports partial scores', () => {
    const item = GRAMMAR_BY_ID['long-01']
    expect(grammarHasResponse(item, [1, 1])).toBe(false)
    expect(grammarHasResponse(item, [1, 1, 1])).toBe(true)
    const partial = checkGrammarItem(item, [0, 1, 2])
    expect(partial).toMatchObject({ correct: false, score: 1, total: 3 })
    expect(partial.details[0]).toMatchObject({ correct: false, chosen: 'the researchers acknowledged', expected: 'they argued' })
    expect(partial.details[1].correct).toBe(true)
    const full = checkGrammarItem(item, [1, 1, 1])
    expect(full).toMatchObject({ correct: true, score: 3, total: 3 })
    expect(full.expected).toContain('they argued')
  })

  test('shuffleOptions preserves originalIndex mapping deterministically', () => {
    const opts = ['A', 'B', 'C', 'D']
    const s1 = shuffleOptions(opts, 'tense-01:0')
    const s2 = shuffleOptions(opts, 'tense-01:0')
    expect(s1).toEqual(s2)
    expect(s1.map(x => x.originalIndex).sort()).toEqual([0, 1, 2, 3])
    expect(s1.every(x => opts[x.originalIndex] === x.text)).toBe(true)
  })
})

describe('honest offline writing evaluation (P0-1)', () => {
  const item = WRITING_DRILL_BY_ID['translate-01']

  test('EVERY one of the 54 open writing items marks the irrelevant cat sentence as weak', () => {
    const open = ALL_WRITING_DRILLS.filter(d => d.kind === 'open')
    expect(open).toHaveLength(54)
    const falsePasses = open.filter(d => !analyzeWriting(d, IRRELEVANT_CAT).weak)
    expect(falsePasses.map(d => d.id)).toEqual([])
  })

  test('form checks never inflate content coverage', () => {
    const analysis = analyzeWriting(WRITING_DRILL_BY_ID['process-02'], IRRELEVANT_CAT)
    expect(analysis.form.ok).toBe(true)
    expect(analysis.semantic.coverage).toBe(0)
    expect(analysis.coverage).toBeLessThan(0.25)
    expect(analysis.weak).toBe(true)
    expect(analysis.verdict).toBe('weak')
    expect(analysis.disclaimer).toContain('离线规则')
  })

  test('catches keyword stuffing, negation inversion, reversed trend and out-of-order steps', () => {
    const p2 = WRITING_DRILL_BY_ID['process-02']
    const stuffed = analyzeWriting(p2, 'coffee bean pick dry roast grind brew first then next finally drink')
    expect(stuffed.weak).toBe(true)
    expect(stuffed.flags).toContain('keyword-stuffing')

    const reversed = analyzeWriting(p2, 'First, coffee beans are brewed to produce the drink. Then they are ground and roasted. Finally, they are dried and picked.')
    expect(reversed.weak).toBe(true)
    expect(reversed.flags).toContain('step-order')

    const t1 = WRITING_DRILL_BY_ID['trend-01']
    const flipped = analyzeWriting(t1, 'The proportion of people shopping online fell sharply from 20% in 2010 to 60% in 2020.')
    expect(flipped.weak).toBe(true)
    expect(flipped.flags).toContain('direction-inversion')

    const missingData = analyzeWriting(t1, 'The proportion of people shopping online rose sharply over the decade and increased rapidly.')
    expect(missingData.weak).toBe(true)
    expect(missingData.flags).toContain('missing-data')

    const negated = analyzeWriting(WRITING_DRILL_BY_ID['translate-02'], 'Governments should not invest in public transport because it cannot reduce traffic congestion in cities.')
    expect(negated.weak).toBe(true)
    expect(negated.flags).toContain('negation-inversion')
  })

  test('supports valid paraphrases and returns needs-review when uncertain', () => {
    const paraphrase = 'More and more people buy things online. This puts huge pressure on traditional shops.'
    const analysis = analyzeWriting(item, paraphrase)
    expect(analysis.weak).toBe(false)
    expect(['pass', 'needs-review']).toContain(analysis.verdict)
    expect(analysis.semantic.checks.every(c => c.ok)).toBe(true)
    expect(paraphrase).not.toBe(item.reference)
    // Short function token "as" must not match inside "has".
    const decoy = analyzeWriting(WRITING_DRILL_BY_ID['upgrade-01'], 'It has many shop close.')
    expect(decoy.checks.find(check => check.label === '因果/时间衔接').ok).toBe(false)
  })

  test('missing units produce a partial/needs-review result instead of silently passing', () => {
    const c2 = WRITING_DRILL_BY_ID['compare-02']
    const noUnit = analyzeWriting(c2, 'Women make up 60 of users of Product A, compared with 45 for Product B.')
    expect(noUnit.flags).toContain('missing-unit')
  })

  test('flags leftover Chinese and missing end punctuation in form group', () => {
    const analysis = analyzeWriting(item, '越来越多的人 online shopping which puts pressure on stores')
    expect(analysis.form.checks.find(check => check.label === '没有残留中文').ok).toBe(false)
    expect(analysis.form.checks.find(check => check.label === '句末标点完整').ok).toBe(false)
  })

  test('rewrite comparison and reference overlap are informational helpers', () => {
    expect(compareRewrite('One short line.', 'One much longer rewritten line here.')).toEqual({ wordsBefore: 3, wordsAfter: 6, delta: 3, changed: true })
    expect(compareRewrite('Same text.', 'Same   text.')).toMatchObject({ changed: false })
    expect(wordCount('')).toBe(0)
    expect(referenceOverlap('An increasing number of people shop online.', 'An increasing number of people are choosing to shop online.')).toBeGreaterThan(0.5)
    expect(referenceOverlap('', 'anything')).toBe(0)
  })
})

describe('drill state, first-attempt preservation, drafts and transfer', () => {
  test('normalises malformed state including drafts', () => {
    expect(normalizeDrillState(null)).toEqual(emptyDrillState())
    const state = normalizeDrillState({
      grammar: { a: { attempts: 1 } },
      writing: [],
      weak: { 'grammar:a': { kind: 'grammar', id: 'a', title: 't', prompt: 'p', answer: 'x', at: 5 }, bad: { kind: 'nope', id: 'x' }, 'writing:b': { kind: 'writing', id: 'b' } },
      drafts: { 'writing:t1': { text: 'draft', rewrite: '', updatedAt: 10 }, empty: { text: '' } },
    })
    expect(state.grammar).toEqual({ a: { attempts: 1 } })
    expect(state.writing).toEqual({})
    expect(Object.keys(state.weak)).toEqual(['grammar:a', 'writing:b'])
    expect(Object.keys(state.drafts)).toEqual(['writing:t1'])
  })

  test('preserves first attempt on both grammar and writing retries', () => {
    const gItem = GRAMMAR_BY_ID['tense-01']
    let state = recordGrammarAttempt(emptyDrillState(), gItem, checkGrammarItem(gItem, 0), 0, 100)
    state = recordGrammarAttempt(state, gItem, checkGrammarItem(gItem, 2), 2, 200)
    expect(state.grammar[gItem.id]).toMatchObject({
      attempts: 2, correct: 1, firstCorrect: false, firstAnswer: 0, firstAt: 100, lastCorrect: true, lastAnswer: 2,
    })
    expect(state.grammar[gItem.id].history).toHaveLength(2)
    expect(isWeak(state, 'grammar', gItem.id)).toBe(false)

    const wItem = WRITING_DRILL_BY_ID['translate-02']
    const first = recordWritingAttempt(emptyDrillState(), wItem, 'Government should buses.', 100)
    expect(first.result.weak).toBe(true)
    const second = recordWritingAttempt(first.state, wItem, wItem.reference, 200)
    expect(second.state.writing[wItem.id]).toMatchObject({
      attempts: 2, firstAnswer: 'Government should buses.', firstVerdict: 'weak', firstAt: 100,
      lastAnswer: wItem.reference, lastVerdict: 'pass', best: 1,
    })
    // Round 5 invariant: offline open-writing check NEVER silently auto-clears weak.
    expect(isWeak(second.state, 'writing', wItem.id)).toBe(true)
  })

  test('closed writing drills respect rebalanced answers', () => {
    const item = WRITING_DRILL_BY_ID['chinglish-01']
    expect(item.answer).toBe(1)
    const wrong = recordWritingAttempt(emptyDrillState(), item, 0, 10)
    expect(wrong.result.correct).toBe(false)
    expect(isWeak(wrong.state, 'writing', item.id)).toBe(true)
    const right = recordWritingAttempt(wrong.state, item, item.answer, 20)
    expect(right.result.correct).toBe(true)
    expect(isWeak(right.state, 'writing', item.id)).toBe(false)
  })

  test('drafts, first/second rewrites and unseen-item transfer recommendations work cleanly', () => {
    const item = WRITING_DRILL_BY_ID['translate-01']
    let state = saveDrillDraft(emptyDrillState(), weakKey('writing', item.id), { text: 'wip sentence' }, 10)
    expect(state.drafts['writing:translate-01'].text).toBe('wip sentence')
    state = clearDrillDraft(state, weakKey('writing', item.id))
    expect(state.drafts['writing:translate-01']).toBeUndefined()

    state = saveRewrite(state, item.id, 'First rewrite.', 50, 'rewrite')
    state = saveRewrite(state, item.id, 'Second rewrite.', 60, 'second')
    expect(state.writing[item.id]).toMatchObject({ rewrite: 'First rewrite.', secondRewrite: 'Second rewrite.', stage: 'retest-ready' })

    const recW = recommendNextWritingItem(state, item)
    expect(recW.item.type).toBe(item.type)
    expect(recW.item.id).not.toBe(item.id)

    const gItem = GRAMMAR_BY_ID['tense-01']
    const recG = recommendNextGrammarItem(state, gItem)
    expect(recG.item.topic).toBe(gItem.topic)
    expect(recG.item.id).not.toBe(gItem.id)

    const added = addWeak(emptyDrillState(), writingWeakEntry(item), 10)
    expect(weakDrills(added)).toHaveLength(1)
    expect(removeWeak(added, weakKey('writing', item.id)).weak).toEqual({})
    expect(grammarWeakEntry(GRAMMAR_BY_ID['long-01']).prompt).toContain('Although the researchers')
    expect(drillSummary(state)).toMatchObject({ writingAttempts: 0, weak: 0 })
  })
})

describe('v0.9.5 AI writing evaluation gating, anti-pollution & safeguards', () => {
  const t1 = WRITING_DRILL_BY_ID['trend-01']
  const tr2 = WRITING_DRILL_BY_ID['translate-02']
  const p2 = WRITING_DRILL_BY_ID['process-02']
  const ctxT1 = `${t1.source} ${t1.reference}`
  const goodT1 = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 40 percentage points over the decade.'
  const bad60T1 = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 60 percentage points over the decade.'
  const bad4xT1 = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.'
  const completeClaimsT1 = [
    { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
    { subject: 'online shopping', value: '60', unit: '%', timeframe: '2020', comparison: 'level', direction: 'up' },
  ]
  const partialClaimsT1 = [
    { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
  ]

  test('exports WRITING_EVAL_RULE_VERSION = 0.9.5-eval-1', () => {
    expect(WRITING_EVAL_RULE_VERSION).toBe('0.9.5-eval-1')
  })

  test('Repro 2: out-of-order late eval (A-then-B and B-then-A), missing/mismatched ids, wrong answerText, and duplicate evals never pollute state', () => {
    // Forward: submit A (good), then submit B (bad -> weak=1); late A consistent eval MUST NOT clear B's weak!
    const subA = recordWritingAttempt(emptyDrillState(), t1, goodT1, 100)
    const subB = recordWritingAttempt(subA.state, t1, bad60T1, 200)
    expect(drillSummary(subB.state).weak).toBe(1)
    expect(isWeak(subB.state, 'writing', t1.id)).toBe(true)

    const mathA = verifyExtractedClaims(t1.dataSpec, completeClaimsT1, ctxT1, goodT1)
    expect(mathA.status).toBe('pass')
    const afterLateA = applyAiWritingEvaluation(
      subB.state,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 },
      mathA,
      { itemId: t1.id, attemptId: subA.attemptId, answerText: goodT1, mock: false, independent: true },
      250,
    )
    expect(drillSummary(afterLateA).weak).toBe(1)
    expect(isWeak(afterLateA, 'writing', t1.id)).toBe(true)
    expect(afterLateA.writing[t1.id].lastAiEval).toBeUndefined()

    // Reverse: submit A (bad -> weak=1), then submit B (good -> pass clears weak=0); late A fail eval MUST NOT pollute B!
    const badFirst = recordWritingAttempt(emptyDrillState(), t1, bad60T1, 100)
    const goodSecond = recordWritingAttempt(badFirst.state, t1, goodT1, 200)
    const clearedB = applyAiWritingEvaluation(
      goodSecond.state,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.92 },
      mathA,
      { itemId: t1.id, attemptId: goodSecond.attemptId, answerText: goodT1, mock: false, independent: true },
      300,
    )
    expect(isWeak(clearedB, 'writing', t1.id)).toBe(false)
    expect(clearedB.writing[t1.id].lastAiEval).toMatchObject({
      attemptId: goodSecond.attemptId,
      verifiedPass: true,
      localMathStatus: 'pass',
      ruleVersion: WRITING_EVAL_RULE_VERSION,
    })

    const mathBadA = verifyExtractedClaims(t1.dataSpec, [], ctxT1, bad60T1)
    const afterLateFailA = applyAiWritingEvaluation(
      clearedB,
      t1,
      { extractedClaims: [], semanticConsistency: 'contradictory', confidence: 0.95 },
      mathBadA,
      { itemId: t1.id, attemptId: badFirst.attemptId, answerText: bad60T1, mock: false, independent: true },
      350,
    )
    expect(isWeak(afterLateFailA, 'writing', t1.id)).toBe(false)
    expect(afterLateFailA.writing[t1.id].lastAiEval.attemptId).toBe(goodSecond.attemptId)
    expect(afterLateFailA.writing[t1.id].lastAiEval.verifiedPass).toBe(true)

    // Reverse variant where B has no AI eval yet (weak already cleared before B): late A fail eval MUST NOT re-add weak!
    const clearedManually = applyWritingSelfGrade(badFirst.state, t1, 'good', 150)
    const freshGoodB = recordWritingAttempt(clearedManually, t1, goodT1, 200)
    expect(isWeak(freshGoodB.state, 'writing', t1.id)).toBe(false)
    const afterLateFailOnFreshB = applyAiWritingEvaluation(
      freshGoodB.state,
      t1,
      { extractedClaims: [], semanticConsistency: 'contradictory', confidence: 0.99 },
      mathBadA,
      { itemId: t1.id, attemptId: badFirst.attemptId, mock: false, independent: true },
      260,
    )
    expect(isWeak(afterLateFailOnFreshB, 'writing', t1.id)).toBe(false)
    expect(afterLateFailOnFreshB.writing[t1.id].lastAiEval).toBeUndefined()

    // Missing attemptId, wrong itemId, wrong answerText, uncommitted item
    const baseWeak = recordWritingAttempt(badFirst.state, t1, goodT1, 200)
    const noAttemptId = applyAiWritingEvaluation(baseWeak.state, t1, { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 }, mathA, { mock: false, independent: true }, 300)
    expect(isWeak(noAttemptId, 'writing', t1.id)).toBe(true)
    expect(noAttemptId.writing[t1.id].lastAiEval).toBeUndefined()

    const wrongItemId = applyAiWritingEvaluation(baseWeak.state, t1, { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 }, mathA, { itemId: 'compare-02', attemptId: baseWeak.attemptId, mock: false, independent: true }, 300)
    expect(isWeak(wrongItemId, 'writing', t1.id)).toBe(true)
    expect(wrongItemId.writing[t1.id].lastAiEval).toBeUndefined()

    const wrongAnswer = applyAiWritingEvaluation(baseWeak.state, t1, { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 }, mathA, { itemId: t1.id, attemptId: baseWeak.attemptId, answerText: 'Different sentence.', mock: false, independent: true }, 300)
    expect(isWeak(wrongAnswer, 'writing', t1.id)).toBe(true)
    expect(wrongAnswer.writing[t1.id].lastAiEval).toBeUndefined()

    const uncommitted = applyAiWritingEvaluation(emptyDrillState(), t1, { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 }, mathA, { itemId: t1.id, attemptId: 'att-ghost', mock: false, independent: true }, 300)
    expect(uncommitted.writing[t1.id]).toBeUndefined()

    // Duplicate late eval for same attemptId (non-mock without forceRefresh) MUST NOT overwrite!
    const dupContradictory = applyAiWritingEvaluation(
      clearedB,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'contradictory', confidence: 0.99 },
      { status: 'fail' },
      { itemId: t1.id, attemptId: goodSecond.attemptId, mock: false, independent: true },
      400,
    )
    expect(isWeak(dupContradictory, 'writing', t1.id)).toBe(false)
    expect(dupContradictory.writing[t1.id].lastAiEval.verifiedPass).toBe(true)
    expect(dupContradictory.writing[t1.id].lastAiEval.at).toBe(300)

    // Older timestamp (at < lastAiEval.at) MUST NOT overwrite even with forceRefresh!
    const olderRefresh = applyAiWritingEvaluation(
      clearedB,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'contradictory', confidence: 0.99 },
      { status: 'fail' },
      { itemId: t1.id, attemptId: goodSecond.attemptId, mock: false, independent: true, forceRefresh: true },
      250,
    )
    expect(isWeak(olderRefresh, 'writing', t1.id)).toBe(false)
    expect(olderRefresh.writing[t1.id].lastAiEval.at).toBe(300)
  })

  test('Repro 3: answer with fourfold + AI extracting ONLY 2010: 20% (consistent, 0.96) NEVER clears weak', () => {
    const subFourfold = recordWritingAttempt(emptyDrillState(), t1, bad4xT1, 100)
    expect(isWeak(subFourfold.state, 'writing', t1.id)).toBe(true)

    const partialWithoutAnswer = verifyExtractedClaims(t1.dataSpec, partialClaimsT1, ctxT1)
    expect(partialWithoutAnswer.status).toBe('insufficient')
    expect(partialWithoutAnswer.flags).toContain('incomplete-extracted-claims')

    const withRawAnswer = verifyExtractedClaims(t1.dataSpec, partialClaimsT1, ctxT1, bad4xT1)
    expect(withRawAnswer.status).toBe('fail')
    expect(withRawAnswer.flags).toContain('invalid-multiple')

    // Even if localMath is omitted OR spoofed as pass, local hard conflict ALWAYS forces fail and keeps weak!
    for (const suppliedMath of [withRawAnswer, partialWithoutAnswer, null, { status: 'pass', checkedCount: 1 }]) {
      const res = applyAiWritingEvaluation(
        subFourfold.state,
        t1,
        { extractedClaims: partialClaimsT1, semanticConsistency: 'consistent', confidence: 0.96 },
        suppliedMath,
        { itemId: t1.id, attemptId: subFourfold.attemptId, answerText: bad4xT1, mock: false, independent: true },
        200,
      )
      expect(isWeak(res, 'writing', t1.id)).toBe(true)
      expect(res.writing[t1.id].lastAiEval.localMathStatus).toBe('fail')
      expect(res.writing[t1.id].lastAiEval.verifiedPass).toBe(false)
    }
  })

  test('Repro 4: valid independent answer + complete extractedClaims + consistent + >=0.7 + matching attemptId cleanly clears weak', () => {
    const fail1 = recordWritingAttempt(emptyDrillState(), t1, bad4xT1, 100)
    expect(isWeak(fail1.state, 'writing', t1.id)).toBe(true)

    const pass2 = recordWritingAttempt(fail1.state, t1, goodT1, 200)
    // Offline never auto-clears weak
    expect(isWeak(pass2.state, 'writing', t1.id)).toBe(true)

    const math = verifyExtractedClaims(t1.dataSpec, completeClaimsT1, ctxT1, goodT1)
    expect(math.status).toBe('pass')

    const cleared = applyAiWritingEvaluation(
      pass2.state,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.92 },
      math,
      { itemId: t1.id, attemptId: pass2.attemptId, answerText: goodT1, mock: false, independent: true },
      300,
    )
    expect(isWeak(cleared, 'writing', t1.id)).toBe(false)
    expect(cleared.writing[t1.id].lastAiEval).toMatchObject({
      verifiedPass: true,
      localMathStatus: 'pass',
      attemptId: pass2.attemptId,
      ruleVersion: WRITING_EVAL_RULE_VERSION,
    })

    // Non-data task positive path + local negation-inversion hard conflict guard
    const trFail = recordWritingAttempt(emptyDrillState(), tr2, 'Governments should not invest in public transport because it cannot reduce traffic congestion in cities.', 100)
    expect(isWeak(trFail.state, 'writing', tr2.id)).toBe(true)
    const blockedNeg = applyAiWritingEvaluation(
      trFail.state,
      tr2,
      { semanticConsistency: 'consistent', confidence: 0.95 },
      { status: 'not-applicable' },
      { itemId: tr2.id, attemptId: trFail.attemptId, mock: false, independent: true },
      150,
    )
    expect(isWeak(blockedNeg, 'writing', tr2.id)).toBe(true)
    expect(blockedNeg.writing[tr2.id].lastAiEval.localMathStatus).toBe('fail')

    const trGood = recordWritingAttempt(trFail.state, tr2, tr2.reference, 200)
    const trCleared = applyAiWritingEvaluation(
      trGood.state,
      tr2,
      { semanticConsistency: 'consistent', confidence: 0.88 },
      null,
      { itemId: tr2.id, attemptId: trGood.attemptId, mock: false, independent: true },
      250,
    )
    expect(isWeak(trCleared, 'writing', tr2.id)).toBe(false)
    expect(trCleared.writing[tr2.id].lastAiEval.localMathStatus).toBe('not-applicable')
  })

  test('Repro 5: assisted attempt (including history override), mock, low confidence, partial extraction, and step-order NEVER clear weak', () => {
    const startWeak = recordWritingAttempt(emptyDrillState(), t1, bad60T1, 100).state
    const fullMath = verifyExtractedClaims(t1.dataSpec, completeClaimsT1, ctxT1, goodT1)

    // 1. Assisted via viewedHint (even if caller tries to pass meta.independent = true!)
    const hinted = recordWritingAttempt(startWeak, t1, goodT1, 200, { viewedHint: true })
    const afterHinted = applyAiWritingEvaluation(
      hinted.state,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 },
      fullMath,
      { itemId: t1.id, attemptId: hinted.attemptId, mock: false, independent: true },
      250,
    )
    expect(isWeak(afterHinted, 'writing', t1.id)).toBe(true)
    expect(afterHinted.writing[t1.id].lastAiEval.independent).toBe(false)
    expect(afterHinted.writing[t1.id].lastAiEval.verifiedPass).toBe(false)

    // 2. Assisted via viewedOldAnswer
    const peeked = recordWritingAttempt(startWeak, t1, goodT1, 200, { viewedOldAnswer: true })
    const afterPeeked = applyAiWritingEvaluation(
      peeked.state,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 },
      fullMath,
      { itemId: t1.id, attemptId: peeked.attemptId, mock: false, independent: true },
      250,
    )
    expect(isWeak(afterPeeked, 'writing', t1.id)).toBe(true)
    expect(afterPeeked.writing[t1.id].lastAiEval.independent).toBe(false)

    // 3. Mock never clears weak, and a later real eval on same attemptId CAN still upgrade over mock!
    const cleanAttempt = recordWritingAttempt(startWeak, t1, goodT1, 200)
    const afterMock = applyAiWritingEvaluation(
      cleanAttempt.state,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 },
      fullMath,
      { itemId: t1.id, attemptId: cleanAttempt.attemptId, mock: true, independent: true },
      250,
    )
    expect(isWeak(afterMock, 'writing', t1.id)).toBe(true)
    const afterRealUpgrade = applyAiWritingEvaluation(
      afterMock,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.92 },
      fullMath,
      { itemId: t1.id, attemptId: cleanAttempt.attemptId, mock: false, independent: true },
      260,
    )
    expect(isWeak(afterRealUpgrade, 'writing', t1.id)).toBe(false)

    // 4. Low confidence (< 0.7) never clears weak
    const afterLowConf = applyAiWritingEvaluation(
      cleanAttempt.state,
      t1,
      { extractedClaims: completeClaimsT1, semanticConsistency: 'consistent', confidence: 0.69 },
      fullMath,
      { itemId: t1.id, attemptId: cleanAttempt.attemptId, mock: false, independent: true },
      250,
    )
    expect(isWeak(afterLowConf, 'writing', t1.id)).toBe(true)

    // 5. Partial extraction (insufficient) on valid answer NEVER clears weak
    const partialMath = verifyExtractedClaims(t1.dataSpec, partialClaimsT1, ctxT1, goodT1)
    expect(partialMath.status).toBe('insufficient')
    const afterPartial = applyAiWritingEvaluation(
      cleanAttempt.state,
      t1,
      { extractedClaims: partialClaimsT1, semanticConsistency: 'consistent', confidence: 0.95 },
      partialMath,
      { itemId: t1.id, attemptId: cleanAttempt.attemptId, mock: false, independent: true },
      250,
    )
    expect(isWeak(afterPartial, 'writing', t1.id)).toBe(true)
    expect(afterPartial.writing[t1.id].lastAiEval.localMathStatus).toBe('insufficient')

    // 6. Process step-order hard conflict blocks weak removal even when AI says consistent
    const badProcess = recordWritingAttempt(
      emptyDrillState(),
      p2,
      'First, coffee beans are brewed to produce the drink. Then they are ground and roasted. Finally, they are dried and picked.',
      100,
    )
    const afterBadProcessAi = applyAiWritingEvaluation(
      badProcess.state,
      p2,
      { semanticConsistency: 'consistent', confidence: 0.95 },
      { status: 'not-applicable' },
      { itemId: p2.id, attemptId: badProcess.attemptId, mock: false, independent: true },
      200,
    )
    expect(isWeak(afterBadProcessAi, 'writing', p2.id)).toBe(true)
    expect(afterBadProcessAi.writing[p2.id].lastAiEval.localMathStatus).toBe('fail')
  })
})
