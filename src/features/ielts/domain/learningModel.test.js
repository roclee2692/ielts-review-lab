import { describe, expect, test } from 'vitest'
import { buildAbilityProfile, classifyDictationItem, countGaps, dictationEvidence, topRecommendations, writingUsedWords } from './learningModel.js'

const NOW = 1_700_000_000_000

function dictationState() {
  return {
    rounds: [
      {
        id: 'r1', at: NOW - 1000, origin: 'initial',
        items: [
          { wordId: 'analyse', resolved: true, firstCorrect: true, answerMs: 3000, budgetMs: 10000, cause: null, resolvedAt: NOW - 900 },
          // Real UI blank/skipped with null cause must classify as listening FAIL, not pass!
          { wordId: 'abandon', resolved: true, firstCorrect: false, skipped: true, firstAnswer: '', cause: null, resolvedAt: NOW - 800 },
          // Real UI spelling failure with Chinese cause '拼错了'
          { wordId: 'environment', resolved: true, firstCorrect: false, firstAnswer: 'enviroment', cause: '拼错了', resolvedAt: NOW - 700 },
          // Slow pass (> 80% budget)
          { wordId: 'sustain', resolved: true, firstCorrect: true, answerMs: 9200, budgetMs: 10000, cause: null, resolvedAt: NOW - 650 },
          { wordId: 'audio-word', resolved: true, firstCorrect: false, cause: '音频可疑', resolvedAt: NOW - 600 },
        ],
      },
      {
        id: 'r2', at: NOW - 500, origin: 'voice',
        items: [{ wordId: 'ignored', resolved: true, firstCorrect: false, cause: '听错了' }],
      },
    ],
    contextTests: [{ passed: false, at: NOW - 200 }],
    activeRound: {
      id: 'r3', at: NOW - 100, origin: 'retest', stage: 'settled',
      items: [{ wordId: 'slip', resolved: true, firstCorrect: false, cause: '手滑', resolvedAt: NOW - 50 }],
    },
  }
}

const reading = {
  version: 2,
  favorites: [],
  autoQueued: ['abandon'],
  marks: { abandon: { level: 'fuzzy', at: 1 }, environment: { level: 'known', at: 2 }, sustain: { level: 'known', at: 2 }, analyse: { level: 'known', at: 3 } },
  items: {
    abandon: { w: 'abandon', zh: '放弃' },
    environment: { w: 'environment', zh: '环境' },
    sustain: { w: 'sustain', zh: '维持' },
    analyse: { w: 'analyse', zh: '分析' },
  },
  history: {
    environment: [{ at: 10, action: 'mark', level: 'known', latencyMs: 850, mode: 'quick' }],
    abandon: [{ at: 20, action: 'mark', level: 'fuzzy', latencyMs: 3200, mode: 'context' }],
  },
}

const drillState = {
  grammar: { 'tense-01': { attempts: 2, correct: 1, firstCorrect: false, lastCorrect: true } },
  writing: { 'translate-01': { attempts: 1, best: 0.5, firstAnswer: 'People should sustain and analyse the environment.', rewrite: 'People analyse data.' } },
  weak: {
    'grammar:tense-01': { kind: 'grammar', id: 'tense-01', title: '语法 · 时态', prompt: 'p', answer: 'a', at: 1 },
    'writing:translate-01': { kind: 'writing', id: 'translate-01', title: '句子 · 中译英', prompt: 'p', answer: 'a', at: 2 },
  },
}

describe('dictation classification & 6-dimension ability model (P1)', () => {
  test('classifies real UI causes, skipped/expired blanks and slow passes accurately', () => {
    expect(classifyDictationItem({ firstCorrect: true, answerMs: 4000, budgetMs: 10000 })).toMatchObject({ listening: 'pass', spelling: 'pass' })
    expect(classifyDictationItem({ firstCorrect: true, answerMs: 9000, budgetMs: 10000 })).toMatchObject({ listening: 'pass', spelling: 'slow' })
    expect(classifyDictationItem({ firstCorrect: false, skipped: true, cause: null })).toMatchObject({ listening: 'fail', spelling: 'fail' })
    expect(classifyDictationItem({ firstCorrect: false, firstAnswer: 'enviroment', cause: '拼错了' })).toMatchObject({ listening: 'pass', spelling: 'fail' })
    expect(classifyDictationItem({ firstCorrect: false, firstAnswer: 'adapt', cause: '听错了' })).toMatchObject({ listening: 'fail', spelling: 'fail' })
    expect(classifyDictationItem({ firstCorrect: false, firstAnswer: 'adapt', cause: null, wordId: 'adopt' }, new Set(['adapt']))).toMatchObject({ listening: 'fail', spelling: 'fail' })
  })

  test('environment example: known reading + passed listening + failed spelling prioritizes spelling training', () => {
    const profile = buildAbilityProfile({ reading, drillState, dictationState: dictationState(), now: NOW })
    const byWord = Object.fromEntries(profile.words.map(entry => [entry.word, entry]))
    expect(byWord.environment.abilities).toMatchObject({ reading: 'known', listening: 'pass', spelling: 'fail', writing: 'used' })
    expect(byWord.environment.recommendedMode).toContain('拼写训练')
    expect(byWord.abandon.abilities).toMatchObject({ reading: 'fuzzy', listening: 'fail', spelling: 'fail', context: 'fail' })
    expect(byWord.sustain.abilities.spelling).toBe('slow')
    expect(byWord['audio-word']).toBeUndefined()
    expect(byWord.ignored).toBeUndefined()

    const spellRec = profile.recommendations.find(r => r.id === 'spelling')
    expect(spellRec.title).toContain('拼写')
    expect(spellRec.detail).toContain('environment')
    expect(profile.dimensions.map(d => d.id)).toEqual(['reading', 'listening', 'spelling', 'writing', 'grammar', 'context'])
    expect(profile.context.attempts).toBe(2) // 1 reading context + 1 dictation contextTest
    expect(topRecommendations(profile, 2)[0].id).toBe('spelling')
    expect(countGaps(profile)).toMatchObject({ heardNotSpelled: 2, bothWeak: 1 })
  })

  test('dictationEvidence and writingUsedWords work on real records and null inputs', () => {
    const evidence = dictationEvidence(dictationState())
    expect(Object.keys(evidence).sort()).toEqual(['abandon', 'analyse', 'environment', 'slip', 'sustain'])
    expect(dictationEvidence(null)).toEqual({})
    const used = writingUsedWords(drillState)
    expect(used.has('environment')).toBe(true)
    expect(used.has('sustain')).toBe(true)
  })

  test('empty profile reports zero observations and zero fake percentages', () => {
    const profile = buildAbilityProfile({ reading: undefined, drillState: undefined, dictationState: null, now: NOW })
    expect(profile.wordCounts.tracked).toBe(0)
    expect(profile.dimensions.every(d => d.observed === 0)).toBe(true)
    expect(profile.dimensions.every(d => d.sufficient === false)).toBe(true)
    expect(profile.recommendations).toEqual([])
  })

  test('P1-2 anti-gaming: repeat-drilling cannot inflate grammar accuracy, revealed/replayed items cannot count as independent mastery', () => {
    // 1 grammar item wrong on first attempt, repeated 9 times right -> firstRate/rate MUST be 0%, NOT 90%!
    const gamedDrills = {
      grammar: { 'tense-01': { attempts: 10, correct: 9, firstCorrect: false, lastCorrect: true } },
      writing: {},
      weak: {},
    }
    const gamedDictation = {
      rounds: [{
        id: 'r-adv', at: NOW - 100, origin: 'initial',
        items: [
          { wordId: 'revealed-word', resolved: true, firstCorrect: true, revealed: true, cause: null, resolvedAt: NOW - 90 },
          { wordId: 'replayed-word', resolved: true, firstCorrect: true, extraReplays: 2, answerMs: 3000, budgetMs: 10000, cause: null, resolvedAt: NOW - 80 },
          { wordId: 'corrected-word', resolved: true, firstCorrect: false, corrected: true, firstAnswer: 'corret', cause: '拼错了', resolvedAt: NOW - 70 },
        ],
      }],
      contextTests: [{ passed: true, slowUsed: true, at: NOW - 50 }],
    }
    const profile = buildAbilityProfile({ reading: undefined, drillState: gamedDrills, dictationState: gamedDictation, now: NOW })
    const byWord = Object.fromEntries(profile.words.map(entry => [entry.word, entry]))

    expect(profile.grammar.firstAttempts).toBe(1)
    expect(profile.grammar.firstRate).toBe(0)
    expect(profile.grammar.rate).toBe(0)
    expect(profile.grammar.practiceRate).toBe(0.9)
    expect(profile.dimensions.find(d => d.id === 'grammar')).toMatchObject({ observed: 1, sufficient: false, metric: '首答 0%' })

    // Revealed -> FAIL (never pass!)
    expect(byWord['revealed-word'].abilities).toMatchObject({ listening: 'fail', spelling: 'fail' })
    expect(byWord['revealed-word'].dictation.passes).toBe(0)
    // Extra replay -> assisted (separate from independent pass!)
    expect(byWord['replayed-word'].abilities).toMatchObject({ listening: 'assisted', spelling: 'assisted' })
    expect(byWord['replayed-word'].dictation.passes).toBe(0)
    expect(byWord['replayed-word'].dictation.assistedPasses).toBe(1)
    // Corrected after error -> spelling still fail!
    expect(byWord['corrected-word'].abilities.spelling).toBe('fail')
    // Context test using slow playback -> NOT counted as independent pass!
    expect(profile.context.passed).toBe(0)
    expect(profile.context.assisted).toBe(1)
  })
})
