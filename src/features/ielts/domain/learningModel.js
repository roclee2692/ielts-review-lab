// Unified 6-dimension learning profile.
// Every metric is computed strictly from persisted evidence (never static fake
// percentages). When a dimension has 0 observations it reports 'unseen' / null.
//
// Dimensions:
//   1. reading   — 阅读识义 (reading-bank marks + quick/context drill accuracy/latency)
//   2. listening — 听力辨认 (dictation discrimination + speed dictation first listen)
//   3. spelling  — 拼写速度 (dictation spelling accuracy + answerMs / budgetMs speed ratio)
//   4. writing   — 主动调用 (words produced in writing drills & rewrites)
//   5. grammar   — 语法应用 (per-topic accuracy, preserving first attempts)
//   6. context   — 句子语境理解 (reading context drills + sentence-cloze + long-sentence analysis)

import { ALL_GRAMMAR, GRAMMAR_TOPICS } from '../data/grammar.js'
import { allCompletedRounds } from '../dictation/store.js'
import { normalizeReadingState } from './readingBank.js'
import { normalizeDrillState } from './sentenceTraining.js'

export const ABILITIES = Object.freeze([
  { id: 'reading', label: '阅读识义', hint: '看到词能认出意思' },
  { id: 'listening', label: '听力辨认', hint: '听到能分辨出这个词（含首听辨音）' },
  { id: 'spelling', label: '拼写速度', hint: '听到能准确且在限时内拼写出来' },
  { id: 'writing', label: '主动调用', hint: '写作句练里能主动用出这个词' },
  { id: 'grammar', label: '语法应用', hint: '各语法专题的作答准确率' },
  { id: 'context', label: '语境理解', hint: '语境猜词、句子填空与长难句分析' },
])

const READING_STATUS = { known: '已掌握', fuzzy: '模糊', new: '陌生', unseen: '未测' }
const PASS_STATUS = { pass: '通过', assisted: '辅助过', slow: '偏慢', fail: '未过', unseen: '未测' }
const WRITING_STATUS = { used: '用过', unseen: '未用' }
const MIN_SUFFICIENT_SAMPLE = 5

export function abilityLabel(ability, status) {
  if (ability === 'reading') return READING_STATUS[status] || status
  if (ability === 'listening' || ability === 'spelling' || ability === 'context') return PASS_STATUS[status] || status
  if (ability === 'writing') return WRITING_STATUS[status] || status
  return status
}

// Legacy synthetic tokens ('unrecognized', 'heard-other') are kept alongside real
// UI causes stored by dictation/useDictationLab.js ('听错了', '句中漏听', etc.).
const NOT_HEARD_CAUSES = new Set(['unrecognized', 'heard-other', '听错了', '句中漏听', '完全没听出来', '听成另一个词'])
const SPELLING_ONLY_CAUSES = new Set(['spelling', '拼错了', '手滑'])

function normWord(value) {
  return String(value || '').trim().toLowerCase()
}

/**
 * Derive whether a dictation failure was a listening gap or spelling gap from
 * actual item fields (not just `cause` string — real rounds leave `cause` null
 * or store Chinese labels from CAUSES).
 */
export function classifyDictationItem(item, bankWords = null) {
  if (!item) return { listening: 'unseen', spelling: 'unseen', speedRatio: null, independent: false, assisted: false }
  const ratio = Number.isFinite(item.answerMs) && Number.isFinite(item.budgetMs) && item.budgetMs > 0
    ? item.answerMs / item.budgetMs
    : null
  const usedHelp = !!item.revealed || (item.extraReplays || 0) > 0 || !!item.usedSlow || !!item.slowUsed
  const cleanFirst = !!item.firstCorrect && !item.skipped && !item.revealed && !item.expired
  if (cleanFirst) {
    const slow = ratio != null && ratio > 0.8
    if (usedHelp) {
      // Replay / slow playback helped: separate from independent first-listen mastery!
      return { listening: 'assisted', spelling: slow ? 'slow' : 'assisted', speedRatio: ratio, independent: false, assisted: true }
    }
    return { listening: 'pass', spelling: slow ? 'slow' : 'pass', speedRatio: ratio, independent: true, assisted: false }
  }
  const cause = String(item.cause || '').trim()
  if (NOT_HEARD_CAUSES.has(cause)) return { listening: 'fail', spelling: 'fail', speedRatio: ratio, independent: false, assisted: !!item.corrected || usedHelp }
  if (SPELLING_ONLY_CAUSES.has(cause)) return { listening: 'pass', spelling: 'fail', speedRatio: ratio, independent: false, assisted: !!item.corrected || usedHelp }
  // Real rounds often leave `cause` null: infer from skipped/expired/revealed/blank vs wrong spelling.
  const typed = normWord(item.firstAnswer)
  if (item.skipped || item.expired || item.revealed || (item.firstAnswer != null && !typed)) {
    return { listening: 'fail', spelling: 'fail', speedRatio: ratio, independent: false, assisted: !!item.corrected || usedHelp }
  }
  if (typed && typed !== normWord(item.wordId) && bankWords?.has(typed)) {
    return { listening: 'fail', spelling: 'fail', speedRatio: ratio, independent: false, assisted: !!item.corrected || usedHelp }
  }
  return { listening: 'pass', spelling: 'fail', speedRatio: ratio, independent: false, assisted: !!item.corrected || usedHelp }
}

/**
 * Per-word evidence from the dictation lab + optional speed-dictation history.
 */
export function dictationEvidence(state, bankWords = null) {
  const evidence = {}
  if (!state || typeof state !== 'object') return evidence
  for (const round of allCompletedRounds(state)) {
    if (round.origin === 'voice') continue
    for (const item of round.items || []) {
      if (!item.resolved || item.cause === 'audio' || item.cause === '音频可疑' || item.audioSuspect) continue
      const id = normWord(item.wordId)
      if (!id) continue
      const cls = classifyDictationItem(item, bankWords)
      const entry = evidence[id] || {
        attempts: 0, passes: 0, assistedPasses: 0, fails: 0, slowCount: 0,
        lastFirstCorrect: false, lastCause: '', lastListening: 'unseen', lastSpelling: 'unseen',
        speedRatios: [], lastAt: 0,
      }
      entry.attempts += 1
      if (cls.independent) entry.passes += 1
      else if (cls.assisted && item.firstCorrect && !item.skipped && !item.revealed && !item.expired) entry.assistedPasses += 1
      else entry.fails += 1
      if (cls.spelling === 'slow') entry.slowCount += 1
      if (cls.speedRatio != null) entry.speedRatios.push(cls.speedRatio)
      entry.lastFirstCorrect = !!cls.independent
      entry.lastCause = item.cause || ''
      entry.lastListening = cls.listening
      entry.lastSpelling = cls.spelling
      entry.lastAt = Math.max(entry.lastAt, item.resolvedAt || round.at || 0)
      evidence[id] = entry
    }
  }
  return evidence
}

/** Extract per-word evidence from speed dictation (`irl-speed-dictation-v1`). */
export function speedEvidence(speedState) {
  const map = {}
  const rows = Array.isArray(speedState?.rows) ? speedState.rows : []
  for (const row of rows) {
    if (!row || typeof row.word !== 'string' || row.mode === '学习') continue
    const id = normWord(row.word)
    if (!id) continue
    const entry = map[id] || { attempts: 0, passes: 0, lastAt: 0, lastClean: false }
    entry.attempts += 1
    const ok = !!row.clean
    if (ok) entry.passes += 1
    entry.lastClean = ok
    entry.lastAt = Math.max(entry.lastAt, Number(row.at) || 0)
    map[id] = entry
  }
  return map
}

function dictationAbilities(entry) {
  if (!entry) return { listening: 'unseen', spelling: 'unseen' }
  return { listening: entry.lastListening, spelling: entry.lastSpelling }
}

function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function tokenize(text) {
  return String(text || '').toLowerCase().replace(/[^a-z' -]+/g, ' ').split(/\s+/).map(token => token.replace(/^['-]+|['-]+$/g, '')).filter(token => token.length > 1)
}

/** Words the learner actually produced in writing drills (first draft + rewrite + second rewrite). */
export function writingUsedWords(drillState) {
  const state = normalizeDrillState(drillState)
  const used = new Set()
  for (const record of Object.values(state.writing)) {
    for (const token of tokenize(record.firstAnswer)) used.add(token)
    for (const token of tokenize(record.lastAnswer)) used.add(token)
    for (const token of tokenize(record.rewrite)) used.add(token)
    for (const token of tokenize(record.secondRewrite)) used.add(token)
  }
  return used
}

function grammarAndContextSection(drillState, readingState, dictationState) {
  const state = normalizeDrillState(drillState)
  const byTopic = GRAMMAR_TOPICS.map(topic => {
    const items = ALL_GRAMMAR.filter(item => item.topic === topic.id)
    let attempts = 0
    let correct = 0
    let firstAttempts = 0
    let firstCorrect = 0
    for (const item of items) {
      const record = state.grammar[item.id]
      if (!record) continue
      attempts += record.attempts || 0
      correct += record.correct || 0
      if (record.firstCorrect != null) {
        firstAttempts += 1
        if (record.firstCorrect) firstCorrect += 1
      }
    }
    const wrong = attempts - correct
    return {
      topic: topic.id,
      topicTitle: topic.title,
      attempts,
      correct,
      wrong,
      firstAttempts,
      firstCorrect,
      // Primary accuracy uses unique first attempts so repeat-drilling cannot inflate mastery.
      rate: firstAttempts ? firstCorrect / firstAttempts : (attempts ? correct / attempts : null),
      practiceRate: attempts ? correct / attempts : null,
      firstRate: firstAttempts ? firstCorrect / firstAttempts : null,
    }
  })
  const attempts = byTopic.reduce((sum, row) => sum + row.attempts, 0)
  const correct = byTopic.reduce((sum, row) => sum + row.correct, 0)
  const firstAttempts = byTopic.reduce((sum, row) => sum + row.firstAttempts, 0)
  const firstCorrect = byTopic.reduce((sum, row) => sum + row.firstCorrect, 0)
  const grammarRate = firstAttempts ? firstCorrect / firstAttempts : (attempts ? correct / attempts : null)
  const practiceRate = attempts ? correct / attempts : null
  const weakTopics = byTopic.filter(row => row.wrong > 0).sort((a, b) => b.wrong - a.wrong || a.topic.localeCompare(b.topic))
  const grammarWeak = Object.keys(state.weak).filter(key => key.startsWith('grammar:')).length
  const writingWeak = Object.keys(state.weak).filter(key => key.startsWith('writing:')).length
  const writingAttempts = Object.values(state.writing).reduce((sum, record) => sum + (record.attempts || 0), 0)

  // Context comprehension evidence: unique first attempts for long-sentence analysis + reading context + independent dictation cloze
  const longTopic = byTopic.find(row => row.topic === 'longsentence') || { attempts: 0, correct: 0, firstAttempts: 0, firstCorrect: 0 }
  const longDenom = longTopic.firstAttempts || longTopic.attempts
  const longNum = longTopic.firstAttempts ? longTopic.firstCorrect : longTopic.correct
  const contextEvents = Object.values(readingState.history || {}).flat().filter(ev => ev.mode === 'context')
  const contextReadingPass = contextEvents.filter(ev => ev.level === 'known').length
  const contextDictationTests = Array.isArray(dictationState?.contextTests) ? dictationState.contextTests : []
  const contextDictPass = contextDictationTests.filter(t => (t.passed || t.correct) && !t.slowUsed && !t.usedSlow).length
  const contextDictAssisted = contextDictationTests.filter(t => (t.passed || t.correct) && (t.slowUsed || t.usedSlow)).length
  const contextAttempts = longDenom + contextEvents.length + contextDictationTests.length
  const contextPassed = longNum + contextReadingPass + contextDictPass

  return {
    grammar: {
      attempts, correct, wrong: attempts - correct,
      firstAttempts, firstCorrect,
      rate: grammarRate,
      firstRate: firstAttempts ? firstCorrect / firstAttempts : null,
      practiceRate,
      byTopic, weakTopics, weakCount: grammarWeak,
    },
    writing: { attempts: writingAttempts, weakCount: writingWeak, usedWords: writingUsedWords(state).size },
    context: {
      attempts: contextAttempts,
      passed: contextPassed,
      assisted: contextDictAssisted,
      rate: contextAttempts ? contextPassed / contextAttempts : null,
      sources: {
        longSentence: { attempts: longDenom, correct: longNum, totalRetries: longTopic.attempts },
        readingContext: { attempts: contextEvents.length, passed: contextReadingPass },
        dictationCloze: { attempts: contextDictationTests.length, passed: contextDictPass, assisted: contextDictAssisted },
      },
    },
  }
}

/**
 * Build the 6-dimension ability profile and evidence-driven recommendations.
 * Never fabricates scores when evidence is absent (`null` / `'unseen'`).
 */
export function buildAbilityProfile({ reading, drillState, dictationState, speedState = null, now = Date.now() } = {}) {
  const readingState = normalizeReadingState(reading)
  const drills = normalizeDrillState(drillState)
  const used = writingUsedWords(drills)
  const bankWordSet = new Set([
    ...Object.keys(readingState.items || {}).map(normWord),
    ...Object.keys(readingState.marks || {}).map(normWord),
  ])
  const dictationStats = dictationEvidence(dictationState, bankWordSet.size ? bankWordSet : null)
  const speedStats = speedEvidence(speedState)

  const words = new Map()
  const ensure = word => {
    const key = normWord(word)
    if (!words.has(key)) {
      words.set(key, {
        word: key,
        zh: readingState.items[word]?.zh || readingState.items[key]?.zh || '',
        ipa: readingState.items[word]?.ipa || readingState.items[key]?.ipa || '',
        abilities: { reading: 'unseen', listening: 'unseen', spelling: 'unseen', writing: 'unseen', context: 'unseen' },
        recommendedMode: '',
        latencyMs: null,
        speedRatio: null,
        dictation: null,
      })
    }
    return words.get(key)
  }

  for (const [word, mark] of Object.entries(readingState.marks)) ensure(word).abilities.reading = mark.level
  for (const word of readingState.favorites) ensure(word)
  for (const word of readingState.autoQueued) ensure(word)

  // Compute reading recognition latency & context-mode accuracy from real history events.
  for (const [word, events] of Object.entries(readingState.history || {})) {
    const entry = ensure(word)
    const latencies = events.map(ev => ev.latencyMs).filter(v => Number.isFinite(v) && v >= 0)
    if (latencies.length) entry.latencyMs = Math.round(median(latencies))
    const ctxEvents = events.filter(ev => ev.mode === 'context' && ev.level)
    if (ctxEvents.length) {
      const latest = ctxEvents[ctxEvents.length - 1]
      entry.abilities.context = latest.level === 'known' ? 'pass' : 'fail'
    }
  }

  const allSpeedRatios = []
  for (const [word, stat] of Object.entries(dictationStats)) {
    const entry = ensure(word)
    const medRatio = median(stat.speedRatios)
    if (medRatio != null) allSpeedRatios.push(medRatio)
    entry.speedRatio = medRatio != null ? Number(medRatio.toFixed(2)) : null
    entry.dictation = {
      attempts: stat.attempts,
      passes: stat.passes,
      assistedPasses: stat.assistedPasses,
      fails: stat.fails,
      slowCount: stat.slowCount,
      lastFirstCorrect: stat.lastFirstCorrect,
      lastCause: stat.lastCause,
    }
    Object.assign(entry.abilities, dictationAbilities(stat))
  }

  for (const [word, stat] of Object.entries(speedStats)) {
    const entry = ensure(word)
    if (entry.abilities.listening === 'unseen') {
      entry.abilities.listening = stat.lastClean ? 'pass' : 'fail'
    }
    if (entry.abilities.spelling === 'unseen' && !stat.lastClean) {
      entry.abilities.spelling = 'fail'
    }
  }

  for (const word of used) {
    if (words.has(word)) words.get(word).abilities.writing = 'used'
  }

  // Per-word targeted training suggestion (e.g. environment: reading known + listening pass + spelling fail → 拼写训练).
  for (const entry of words.values()) {
    const a = entry.abilities
    if (a.spelling === 'fail' && a.reading === 'known' && a.listening === 'pass') entry.recommendedMode = '拼写训练（减少重复看释义）'
    else if (a.spelling === 'slow' && a.reading === 'known') entry.recommendedMode = '压缩限时拼写'
    else if (a.reading === 'known' && a.listening === 'fail') entry.recommendedMode = '听力辨音训练'
    else if ((a.reading === 'fuzzy' || a.reading === 'new') && a.listening === 'fail') entry.recommendedMode = '音义拼同步听写'
    else if (a.reading === 'fuzzy' || a.reading === 'new') entry.recommendedMode = '语境 / 间隔复习'
    else if (a.context === 'fail') entry.recommendedMode = '阅读语境强化'
    else if (a.reading === 'known' && a.listening === 'pass' && a.spelling === 'pass' && a.writing === 'unseen') entry.recommendedMode = '写作主动调用'
  }

  const list = [...words.values()]
  const count = (ability, status) => list.filter(entry => entry.abilities[ability] === status).length
  const wordCounts = {
    tracked: list.length,
    reading: { known: count('reading', 'known'), fuzzy: count('reading', 'fuzzy'), new: count('reading', 'new'), unseen: count('reading', 'unseen') },
    listening: { pass: count('listening', 'pass'), assisted: count('listening', 'assisted'), fail: count('listening', 'fail'), unseen: count('listening', 'unseen') },
    spelling: { pass: count('spelling', 'pass'), assisted: count('spelling', 'assisted'), slow: count('spelling', 'slow'), fail: count('spelling', 'fail'), unseen: count('spelling', 'unseen') },
    writing: { used: count('writing', 'used'), unseen: count('writing', 'unseen') },
    context: { pass: count('context', 'pass'), fail: count('context', 'fail'), unseen: count('context', 'unseen') },
  }

  const gapScore = entry => {
    const a = entry.abilities
    let score = 0
    if (a.reading === 'fuzzy' || a.reading === 'new') score += 3
    if (a.listening === 'fail') score += 3
    if (a.spelling === 'fail') score += 3
    if (a.spelling === 'slow') score += 2
    if (a.context === 'fail') score += 2
    if (a.reading === 'known' && a.listening === 'fail') score += 2
    if (a.listening === 'pass' && a.spelling === 'fail') score += 2
    if (a.reading === 'known' && a.listening === 'pass' && a.spelling === 'pass') score -= 1
    if (a.writing === 'used') score -= 1
    return score
  }
  list.sort((a, b) => gapScore(b) - gapScore(a) || a.word.localeCompare(b.word, 'en'))

  const { grammar, writing, context } = grammarAndContextSection(drills, readingState, dictationState)
  const recommendations = []
  const readingDue = wordCounts.reading.fuzzy + wordCounts.reading.new
  if (readingDue > 0) {
    recommendations.push({
      id: 'reading-review', tone: 'accent', priority: 40 + readingDue,
      title: '阅读词待巩固',
      detail: `${wordCounts.reading.fuzzy} 个模糊、${wordCounts.reading.new} 个陌生（已自动进入间隔复习）`,
      action: '去弱点训练', to: '/ielts/vocab?tab=reading&mode=weak',
    })
  }
  const bothWeak = list.filter(entry => (entry.abilities.reading === 'fuzzy' || entry.abilities.reading === 'new') && entry.abilities.listening === 'fail').map(entry => entry.word)
  if (bothWeak.length > 0) {
    recommendations.push({
      id: 'reading-listening', tone: 'warning', priority: 70 + bothWeak.length,
      title: '阅读模糊，听写也没过',
      detail: `${bothWeak.slice(0, 5).join('、')}${bothWeak.length > 5 ? ' 等' : ''} · 共 ${bothWeak.length} 词：先用听写把声音和拼写绑定`,
      action: '去听写训练', to: '/ielts/dictation',
    })
  }
  const heardNotSpelled = list.filter(entry => entry.abilities.reading === 'known' && entry.abilities.listening === 'pass' && entry.abilities.spelling === 'fail').map(entry => entry.word)
  if (heardNotSpelled.length > 0) {
    recommendations.push({
      id: 'spelling', tone: 'info', priority: 82 + heardNotSpelled.length,
      title: '阅读与听力已过，优先练拼写',
      detail: `${heardNotSpelled.slice(0, 5).join('、')}${heardNotSpelled.length > 5 ? ' 等' : ''} · 共 ${heardNotSpelled.length} 词：减少重复看释义，直接做拼写听写`,
      action: '去拼写听写', to: '/ielts/dictation',
    })
  }
  const spellingSlow = list.filter(entry => entry.abilities.spelling === 'slow').map(entry => entry.word)
  if (spellingSlow.length > 0) {
    recommendations.push({
      id: 'spelling-speed', tone: 'info', priority: 58 + spellingSlow.length,
      title: '会拼但速度偏慢',
      detail: `${spellingSlow.slice(0, 5).join('、')}${spellingSlow.length > 5 ? ' 等' : ''} · 耗时超过预算 80%，建议压缩限时再测`,
      action: '去限时听写', to: '/ielts/dictation',
    })
  }
  const readNotHeard = list.filter(entry => entry.abilities.reading === 'known' && entry.abilities.listening === 'fail').map(entry => entry.word)
  if (readNotHeard.length > 0) {
    recommendations.push({
      id: 'listening-gap', tone: 'warning', priority: 68 + readNotHeard.length,
      title: '阅读认识，听不出来',
      detail: `${readNotHeard.slice(0, 5).join('、')}${readNotHeard.length > 5 ? ' 等' : ''} · 共 ${readNotHeard.length} 词：练多口音辨音`,
      action: '去辨音听写', to: '/ielts/dictation',
    })
  }
  if (context.attempts > 0 && context.rate != null && context.rate < 0.7) {
    recommendations.push({
      id: 'context', tone: 'warning', priority: 62 + (context.attempts - context.passed),
      title: '语境理解偏弱',
      detail: `语境题与长难句共 ${context.passed}/${context.attempts} 通过（${Math.round(context.rate * 100)}%）`,
      action: '去阅读语境', to: '/ielts/vocab?tab=reading&mode=context',
    })
  }
  if (grammar.weakTopics.length > 0) {
    const top = grammar.weakTopics[0]
    recommendations.push({
      id: 'grammar', tone: 'warning', priority: 75 + top.wrong,
      title: `语法薄弱：${top.topicTitle}`,
      detail: `错 ${top.wrong} 题 · 正确率 ${Math.round(top.rate * 100)}%${grammar.weakTopics.length > 1 ? `，另有 ${grammar.weakTopics.length - 1} 个专题有错题` : ''}`,
      action: '去语法训练', to: `/ielts/writing?mode=sentences&topic=${encodeURIComponent(top.topic)}`,
    })
  }
  if (writing.weakCount > 0) {
    recommendations.push({
      id: 'writing', tone: 'accent', priority: 55 + writing.weakCount,
      title: '写作句子待复测',
      detail: `${writing.weakCount} 道句子题需要对照参考重写后再复测`,
      action: '去写作句子', to: '/ielts/writing?mode=sentences&tab=writing',
    })
  }
  recommendations.sort((a, b) => b.priority - a.priority)

  const readingObs = wordCounts.reading.known + wordCounts.reading.fuzzy + wordCounts.reading.new
  const listeningObs = wordCounts.listening.pass + wordCounts.listening.assisted + wordCounts.listening.fail
  const spellingObs = wordCounts.spelling.pass + wordCounts.spelling.assisted + wordCounts.spelling.slow + wordCounts.spelling.fail
  const grammarObs = grammar.firstAttempts || grammar.attempts
  const avgLatencies = list.map(e => e.latencyMs).filter(v => v != null)
  return {
    generatedAt: now,
    words: list,
    wordCounts,
    grammar,
    writing,
    context,
    recommendations,
    dimensions: [
      { id: 'reading', label: '阅读识义', observed: readingObs, minSample: MIN_SUFFICIENT_SAMPLE, sufficient: readingObs >= MIN_SUFFICIENT_SAMPLE, metric: avgLatencies.length ? `中位 ${Math.round(median(avgLatencies))}ms` : null },
      { id: 'listening', label: '听力辨认', observed: listeningObs, minSample: MIN_SUFFICIENT_SAMPLE, sufficient: listeningObs >= MIN_SUFFICIENT_SAMPLE, metric: listeningObs ? `${Math.round(wordCounts.listening.pass / listeningObs * 100)}% 独立过` : null, note: wordCounts.listening.assisted ? `另有 ${wordCounts.listening.assisted} 词依赖重听/慢速` : null },
      { id: 'spelling', label: '拼写速度', observed: spellingObs, minSample: MIN_SUFFICIENT_SAMPLE, sufficient: spellingObs >= MIN_SUFFICIENT_SAMPLE, metric: allSpeedRatios.length ? `中位占预算 ${Math.round(median(allSpeedRatios) * 100)}%` : null, note: wordCounts.spelling.assisted ? `另有 ${wordCounts.spelling.assisted} 词属辅助通过` : null },
      { id: 'writing', label: '主动调用', observed: writing.attempts, minSample: MIN_SUFFICIENT_SAMPLE, sufficient: writing.attempts >= MIN_SUFFICIENT_SAMPLE, metric: `${wordCounts.writing.used} 词已用` },
      { id: 'grammar', label: '语法应用', observed: grammarObs, minSample: MIN_SUFFICIENT_SAMPLE, sufficient: grammarObs >= MIN_SUFFICIENT_SAMPLE, metric: grammar.rate != null ? `首答 ${Math.round(grammar.rate * 100)}%` : null, note: grammar.practiceRate != null && grammar.attempts !== grammarObs ? `含重刷练习 ${Math.round(grammar.practiceRate * 100)}%（${grammar.attempts} 次）` : null },
      { id: 'context', label: '语境理解', observed: context.attempts, minSample: MIN_SUFFICIENT_SAMPLE, sufficient: context.attempts >= MIN_SUFFICIENT_SAMPLE, metric: context.rate != null ? `${Math.round(context.rate * 100)}% 独立过` : null, note: context.assisted ? `另有 ${context.assisted} 次使用慢速辅助` : null },
    ],
    summary: {
      trackedWords: wordCounts.tracked,
      readingDue,
      listeningFail: wordCounts.listening.fail,
      listeningAssisted: wordCounts.listening.assisted,
      spellingFail: wordCounts.spelling.fail,
      spellingSlow: wordCounts.spelling.slow,
      writingUsed: wordCounts.writing.used,
      grammarRate: grammar.rate,
      grammarPracticeRate: grammar.practiceRate,
      contextRate: context.rate,
      weakTotal: Object.keys(drills.weak).length,
    },
  }
}

/** Short "today" reminders for TodayPage, derived from the same profile. */
export function topRecommendations(profile, limit = 2) {
  return (profile?.recommendations || []).slice(0, Math.max(0, limit))
}

/** Gap breakdown helper for diagnostics and tests. */
export function countGaps(profile) {
  const list = profile?.words || []
  return {
    readNotHeard: list.filter(entry => entry.abilities.reading === 'known' && entry.abilities.listening === 'fail').length,
    heardNotSpelled: list.filter(entry => entry.abilities.listening === 'pass' && entry.abilities.spelling === 'fail').length,
    bothWeak: list.filter(entry => (entry.abilities.reading === 'fuzzy' || entry.abilities.reading === 'new') && entry.abilities.listening === 'fail').length,
    assistedCount: list.filter(entry => entry.abilities.listening === 'assisted' || entry.abilities.spelling === 'assisted').length,
  }
}
