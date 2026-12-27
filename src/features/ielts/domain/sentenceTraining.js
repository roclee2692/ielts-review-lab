// Pure rules for grammar and writing-sentence training (P2) and the spaced
// retest bridge.
//
// Design principles (second-round audit):
// 1. Strict domain-layer input validation — null, '', booleans, NaN and
//    out-of-range indices can never pass as option index 0.
// 2. Open writing evaluation strictly separates:
//    - form (word count, leftover Chinese, end punctuation) — NEVER inflates
//      semantic/task coverage!
//    - task (process steps + order, data values + units + direction + objects)
//    - semantic (content/meaning checks with simple inflections)
//    - grammar (basic finite-clause/structure cues, clearly marked limited)
// 3. Explicit red-flag guards: irrelevant text, keyword stuffing, negation
//    inversion, direction reversal, missing critical numbers, wrong step order.
// 4. Honest verdict: 'pass' | 'weak' | 'needs-review'. Offline rules never
//    claim to perform full semantic scoring or IELTS band grading.
// 5. First-attempt preservation, draft autosave helpers, deterministic option
//    shuffling, and unseen-sentence transfer recommendations.

import { ALL_GRAMMAR, GRAMMAR_BY_ID } from '../data/grammar.js'
import { ALL_WRITING_DRILLS, WRITING_DRILL_BY_ID } from '../data/writingDrills.js'
import { HARD_DATA_ERROR_FLAGS, normalizeNumericText, verifyDataRelations, verifyExtractedClaims } from './dataRelationCheck.js'

export const WRITING_EVAL_RULE_VERSION = '0.9.5-eval-1'

const LOCAL_HARD_CONFLICT_FLAGS = new Set([
  ...HARD_DATA_ERROR_FLAGS,
  'negation-inversion',
  'direction-inversion',
  'step-order',
])

const MATH_STATUS_RANK = {
  'not-applicable': 0,
  pass: 1,
  uncertain: 2,
  insufficient: 3,
  fail: 4,
}

function normalizeMathStatus(status, hasDataSpec) {
  if (status === 'fail' || status === 'insufficient' || status === 'uncertain' || status === 'pass') return status
  if (status === 'not-applicable') return hasDataSpec ? 'insufficient' : 'not-applicable'
  return hasDataSpec ? 'insufficient' : 'not-applicable'
}

function stricterMathStatus(a, b) {
  return (MATH_STATUS_RANK[b] ?? 0) > (MATH_STATUS_RANK[a] ?? 0) ? b : a
}

export function emptyDrillState() {
  return { grammar: {}, writing: {}, weak: {}, drafts: {} }
}

function normalizeDrafts(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object') continue
    const text = typeof value.text === 'string' ? value.text : ''
    const rewrite = typeof value.rewrite === 'string' ? value.rewrite : ''
    const secondRewrite = typeof value.secondRewrite === 'string' ? value.secondRewrite : ''
    const stage = typeof value.stage === 'string' ? value.stage : 'draft'
    const locked = value.locked === true
    const attemptId = typeof value.attemptId === 'string' ? value.attemptId : ''
    const sessionMode = typeof value.sessionMode === 'string' ? value.sessionMode : ''
    const viewedHint = value.viewedHint === true
    const viewedOldAnswer = value.viewedOldAnswer === true
    const hasLifecycle = viewedHint || viewedOldAnswer || sessionMode === 'retest' || sessionMode === 'fresh'
    if (!text && !rewrite && !secondRewrite && !locked && !hasLifecycle) continue
    out[key] = {
      text, rewrite, secondRewrite, stage, locked,
      attemptId, sessionMode, viewedHint, viewedOldAnswer,
      updatedAt: Number(value.updatedAt) || 0,
    }
  }
  return out
}

export function normalizeDrillState(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const grammar = raw.grammar && typeof raw.grammar === 'object' && !Array.isArray(raw.grammar) ? { ...raw.grammar } : {}
  const writing = raw.writing && typeof raw.writing === 'object' && !Array.isArray(raw.writing) ? { ...raw.writing } : {}
  const weak = {}
  for (const [key, entry] of Object.entries(raw.weak && typeof raw.weak === 'object' && !Array.isArray(raw.weak) ? raw.weak : {})) {
    if (!entry || typeof entry !== 'object' || !entry.id) continue
    if (!['grammar', 'writing'].includes(entry.kind)) continue
    weak[key] = {
      kind: entry.kind,
      id: String(entry.id),
      title: String(entry.title || ''),
      prompt: String(entry.prompt || ''),
      answer: String(entry.answer || ''),
      at: Number(entry.at) || 0,
    }
  }
  const drafts = normalizeDrafts(raw.drafts)
  return { grammar, writing, weak, drafts }
}

export function weakKey(kind, id) {
  return `${kind}:${id}`
}

export function normalizeText(text) {
  return String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
}

export function stripPunctuation(text) {
  return normalizeText(text).replace(/^[\s.,!?;:"']+|[\s.,!?;:"']+$/g, '').trim()
}

export function wordCount(text) {
  const value = String(text || '').trim()
  return value ? value.split(/\s+/).length : 0
}

/** Strict option-index validator: rejects null, '', '0', booleans, NaN, floats and out-of-range indices. */
export function isValidOptionIndex(response, optionCount) {
  if (typeof response !== 'number' || !Number.isInteger(response)) return false
  if (response < 0) return false
  if (typeof optionCount === 'number' && Number.isInteger(optionCount) && response >= optionCount) return false
  return true
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function phrasePattern(phrase) {
  const clean = String(phrase || '').toLowerCase().trim()
  if (!clean) return null
  const escaped = escapeRegExp(clean).replace(/\s+/g, '\\s+')
  const prefix = /^[a-z0-9]/i.test(clean) ? '\\b' : ''
  // Short function tokens like "as" must match strictly (no "ass"/"has" or inflection).
  const allowInflect = /[a-z0-9]$/i.test(clean) && (clean.includes(' ') || clean.length >= 4)
  const suffix = allowInflect ? '(?:s|es|ed|d|ing|ly|e|er|est)?\\b' : /[a-z0-9]$/i.test(clean) ? '\\b' : ''
  try {
    return new RegExp(`${prefix}${escaped}${suffix}`, 'i')
  } catch {
    return null
  }
}

function phraseHit(normalized, phrase) {
  const clean = String(phrase || '').toLowerCase().trim()
  if (!clean) return false
  const regex = phrasePattern(clean)
  if (!regex) return normalized.includes(clean)
  return regex.test(normalized)
}

function phraseIndex(normalized, phrase) {
  const clean = String(phrase || '').toLowerCase().trim()
  if (!clean) return -1
  const regex = phrasePattern(clean)
  if (!regex) return normalized.indexOf(clean)
  const match = regex.exec(normalized)
  return match ? match.index : -1
}

/** Deterministic seeded PRNG (Mulberry32) for repeatable per-attempt option shuffling. */
function seededRandom(seedInput) {
  let seed = 0
  const text = String(seedInput ?? '0')
  for (let i = 0; i < text.length; i += 1) seed = (Math.imul(31, seed) + text.charCodeAt(i)) | 0
  let state = seed >>> 0 || 1
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Shuffle MCQ options while tracking each item's original canonical index, so
 * grading stays deterministic and learners cannot memorize option positions.
 */
export function shuffleOptions(options = [], seed = '0') {
  const list = (Array.isArray(options) ? options : []).map((text, originalIndex) => ({ text, originalIndex }))
  const rand = seededRandom(seed)
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

/** Correct answer text shown after a grammar item is submitted. */
export function grammarAnswerText(item) {
  if (!item) return ''
  if (item.kind === 'analysis') return item.steps.map((step, index) => `${index + 1}. ${step.options[step.answer]}`).join('；')
  if (item.kind === 'cloze') return item.display || item.accept?.[0] || ''
  const answer = item.options?.[item.answer] ?? ''
  return item.kind === 'error' ? `错在：${answer}` : answer
}

/**
 * Check a grammar item. `response` is a numeric option index (choice/error),
 * a non-empty string (cloze) or an array of option indices (analysis steps).
 * Rejects null, '', booleans, NaN and out-of-range indices.
 */
export function checkGrammarItem(item, response) {
  if (!item || typeof item !== 'object') return { correct: false, expected: '', invalid: true }
  if (item.kind === 'analysis') {
    const steps = Array.isArray(item.steps) ? item.steps : []
    const answers = Array.isArray(response) && response.length === steps.length ? response : []
    const details = steps.map((step, index) => {
      const optionCount = Array.isArray(step.options) ? step.options.length : 0
      const raw = answers[index]
      const valid = isValidOptionIndex(raw, optionCount)
      const correct = valid && raw === step.answer
      return {
        correct,
        valid,
        chosen: valid ? (step.options[raw] ?? '') : '',
        expected: step.options?.[step.answer] ?? '',
        explanation: step.explanation,
      }
    })
    const score = details.filter(detail => detail.correct).length
    return {
      correct: steps.length > 0 && details.every(detail => detail.correct),
      invalid: details.some(detail => !detail.valid),
      details,
      score,
      total: details.length,
      expected: grammarAnswerText(item),
    }
  }
  if (item.kind === 'cloze') {
    if (typeof response !== 'string') return { correct: false, expected: grammarAnswerText(item), invalid: true }
    const value = stripPunctuation(response)
    const accept = (item.accept || []).map(stripPunctuation).filter(Boolean)
    return { correct: !!value && accept.includes(value), invalid: !value, expected: grammarAnswerText(item) }
  }
  const optionCount = Array.isArray(item.options) ? item.options.length : 0
  if (!isValidOptionIndex(response, optionCount)) {
    return { correct: false, invalid: true, expected: grammarAnswerText(item) }
  }
  return { correct: response === item.answer, invalid: false, expected: grammarAnswerText(item) }
}

/** True when the learner has supplied a valid answer that can be submitted. */
export function grammarHasResponse(item, response) {
  if (!item || typeof item !== 'object') return false
  if (item.kind === 'analysis') {
    const steps = Array.isArray(item.steps) ? item.steps : []
    return steps.length > 0
      && Array.isArray(response)
      && response.length === steps.length
      && steps.every((step, index) => isValidOptionIndex(response[index], Array.isArray(step.options) ? step.options.length : 0))
  }
  if (item.kind === 'cloze') return typeof response === 'string' && !!response.trim()
  return isValidOptionIndex(response, Array.isArray(item.options) ? item.options.length : 0)
}

/** Check a closed writing drill (中式英语纠正) with strict index validation. */
export function checkWritingChoice(item, response) {
  const optionCount = Array.isArray(item?.options) ? item.options.length : 0
  const expected = item?.options?.[item?.answer] ?? ''
  if (!isValidOptionIndex(response, optionCount)) {
    return { correct: false, invalid: true, expected }
  }
  return { correct: response === item.answer, invalid: false, expected }
}

// ── Open-ended writing evaluation helpers ──────────────────────────────────

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'from', 'with',
  'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its', 'this', 'that', 'these',
  'those', 'they', 'them', 'their', 'we', 'our', 'you', 'your', 'he', 'she', 'his', 'her', 'into',
  'onto', 'over', 'than', 'then', 'when', 'while', 'which', 'who', 'where', 'there', 'here',
  'more', 'most', 'very', 'also', 'can', 'will', 'would', 'should', 'could', 'may', 'might',
])

const FINITE_VERB_RE = /\b(is|are|was|were|am|be|been|has|have|had|do|does|did|can|could|will|would|should|may|might|must|ought|need|rose|fell|grew|dropped|declined|decreased|increased|climbed|peaked|recovered|doubled|tripled|stood|spent|made|make|makes|take|takes|took|use|uses|used|think|thinks|believe|believes|argue|argues|put|puts|give|gives|gave|help|helps|reduce|reduces|improve|improves|protect|protects|benefit|benefits|allow|allows|save|saves|pay|pays|fill|fills|upload|uploads|send|sends|sent|attract|attracts|close|closes|build|built|shop|shops|buy|buys|work|works|cook|cooks|choose|chooses|value|values|lack|lacks|force|forces|become|becomes|became|remain|remains|remained|stay|stays|stayed|reach|reaches|reached|represent|represents|account|accounts|comprise|comprises|consider|considers|considered|create|creates|lead|leads|led|cause|causes|produce|produces|provide|provides|encourage|encourages|persuade|persuades|restrict|restricts|ban|bans|abolish|abolished|report|reported|cut|cuts|collect|collects|collected|wash|washed|melt|melted|ground|grind|roast|roasted|brew|brewed|dry|dried|pick|picked|harvest|harvested|bake|baked|sort|sorted|mould|molded|moulded|store|stored|filter|filtered|carry|carried|water|waters|turn|turned|struggle|struggles|end|ends|depend|depends|ignore|ignores|expose|exposed)\b/i

const PASSIVE_RE = /\b(?:is|are|was|were|been|being|get|gets|got)\s+(?:\w+ly\s+)?(?:\w+ed|ground|built|made|sent|cut|put|done|grown|shown|seen|taken|given|written|drawn|sold|kept|held|left|brought|bought|caught|taught|thought|found|heard|lost|paid|read|said|spent|told|understood|won)\b/i

const NEGATION_RE = /\b(?:not|never|no|hardly|rarely|seldom|without|neither|nor|fail(?:s|ed)?\s+to|unable\s+to|refus(?:e|es|ed)\s+to|don't|doesn't|didn't|won't|wouldn't|can't|cannot|shouldn't|couldn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't)\b/i

const UP_WORDS_RE = /\b(?:rose|rise|risen|rising|rises|increas(?:e|es|ed|ing)|grew|grow|grows|growing|growth|climb(?:s|ed|ing)?|surg(?:e|es|ed|ing)|jump(?:s|ed|ing)?|doubl(?:e|es|ed|ing)|tripl(?:e|es|ed|ing)|threefold|twofold|recover(?:s|ed|ing)?|rebound(?:s|ed|ing)?|peak(?:s|ed|ing)?|higher)\b/i
const DOWN_WORDS_RE = /\b(?:fell|fall|falls|falling|declin(?:e|es|ed|ing)|drop(?:s|ped|ping)?|decreas(?:e|es|ed|ing)|plung(?:e|es|ed|ing)|slump(?:s|ed|ing)?|dip(?:s|ped|ping)?|halv(?:e|es|ed|ing)|lower|shrink|shrank|cut|reduc(?:e|es|ed|ing|tion))\b/i
const FLAT_WORDS_RE = /\b(?:level(?:l)?ed\s+off|plateau(?:s|ed|ing)?|remain(?:s|ed)?\s+(?:stable|unchanged|steady|constant|flat)|stay(?:s|ed)?\s+(?:at|stable|unchanged|the\s+same)|unchanged|flat|constant)\b/i

const SEQUENCE_CONNECTORS = [
  { label: 'first', re: /\b(?:first(?:ly)?|initially|to begin|at the beginning|starts?\s+by|begins?\s+by)\b/i },
  { label: 'once/when', re: /\b(?:once\s+(?:the|they|it|this|these|a|an)\b|when\s+(?:the|they|it|this|these|a|an)\b)/i },
  { label: 'then/next', re: /\b(?:then|next|subsequently|afterward(?:s)?|following\s+(?:this|that)|in the next stage|from which|after which)\b/i },
  { label: 'after/before', re: /\b(?:after\s+(?:this|that|\w+ing|the\b|water|roasting|washing|sorting|melting|filtering|paying)|before\s+(?:being|\w+ing|the\b|it|they))\b/i },
  { label: 'finally', re: /\b(?:finally|lastly|eventually|in the final stage)\b/i },
]

const BACKWARD_LINK_RE = /\b(?:before|prior to|earlier|previously)\b/i

const STRUCTURE_LABEL_RE = /(?:顺序|被动|衔接|对比结构|比较结构|因果|让步|反驳|转折|目的|非限制|定语从句|趋势动词|修饰|举例|解释理由|占比表达|倍数|句型)/

const NUMBER_WORD_MAP = [
  [/\ba\s+quarter\b|\bone\s+quarter\b/gi, '25%'],
  [/\bhalf\b/gi, '50%'],
  [/\bseventy\s+percent\b/gi, '70%'],
  [/\btwenty\s+percent\b/gi, '20%'],
  [/\bthirty\s+percent\b/gi, '30%'],
  [/\bforty\s+percent\b/gi, '40%'],
  [/\bfifty\s+percent\b/gi, '50%'],
  [/\bsixty\s+percent\b/gi, '60%'],
  [/\bforty[- ]five\s+percent\b/gi, '45%'],
  [/\btwelve\s+percent\b/gi, '12%'],
  [/\bfive\s+percent\b/gi, '5%'],
  [/\b(\d+(?:\.\d+)?)\s*percent\b/gi, '$1%'],
  [/\b(\d+(?:\.\d+)?)\s*bn\b/gi, '$1 billion'],
  [/\b(\d+(?:\.\d+)?)\s*m\b(?![a-z])/gi, '$1 million'],
  [/\b(\d+(?:\.\d+)?)\s*kg\b/gi, '$1 kg'],
  [/\b(\d+(?:\.\d+)?)\s*kilograms?\b/gi, '$1 kg'],
  [/\b(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)\b/gi, '$1 hour'],
]

function normalizeNumbers(text) {
  let out = normalizeText(text)
  for (const [re, rep] of NUMBER_WORD_MAP) out = out.replace(re, rep)
  return out
}

const UNIT_TOKENS = new Set(['kg', 'kilogram', 'kilograms', 'bn', 'billion', 'million', 'percent', 'hour', 'hours', 'hr', 'hrs'])

function contentTokens(normalized) {
  return normalized
    .replace(/[^a-z0-9' -]+/g, ' ')
    .split(/\s+/)
    .map(t => t.replace(/^['-]+|['-]+$/g, ''))
    .filter(t => t.length >= 2 && !STOPWORDS.has(t) && !UNIT_TOKENS.has(t) && !/^\d+(?:\.\d+)?%?$/.test(t))
}

function hasFiniteClauseCue(raw) {
  if (FINITE_VERB_RE.test(raw) || PASSIVE_RE.test(raw)) return true
  // Also accept general inflected English verbs (e.g. watched, played, stayed) so
  // grammatically complete irrelevant sentences fail on CONTENT, not a false "no verb" warning.
  return /\b(?:[a-z]{3,}ed|sat|ran|went|came|saw|ate|drank|slept|read|wrote|spoke|drove|walked|looked|lived|worked|bought|sold|felt|kept|left|told|said|knew|heard|found|thought|brought|caught|taught|won|lost|held|stood|understood|began|became|paid)\b/i.test(raw)
}

function hasKeywordStuffing(raw, normalized, words) {
  const allTokens = normalized.replace(/[^a-z0-9' -]+/g, ' ').split(/\s+/).filter(Boolean)
  const tokens = contentTokens(normalized)
  const counts = new Map()
  for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1)
  const maxRepeat = counts.size ? Math.max(...counts.values()) : 0
  const diversity = tokens.length ? counts.size / tokens.length : 0
  const funcCount = allTokens.filter(t => STOPWORDS.has(t)).length
  const funcRatio = allTokens.length ? funcCount / allTokens.length : 0
  const hasClause = hasFiniteClauseCue(raw)
  const repeatedStuffing = tokens.length >= 6 && (diversity < 0.5 || (maxRepeat >= 4 && maxRepeat / tokens.length > 0.3))
  const noGrammarGlue = allTokens.length >= 9 && funcRatio < 0.14
  const commaList = (raw.match(/,|\/|→|;/g) || []).length >= 4 && !hasClause
  const noVerb = words >= 8 && !hasClause
  if (repeatedStuffing) return { flagged: true, reason: `实词重复率偏高（不重复占比 ${Math.round(diversity * 100)}%），疑似堆砌关键词。` }
  if (noGrammarGlue) return { flagged: true, reason: '缺少基本功能词和句子衔接，疑似堆砌关键词列表。' }
  if (commaList || noVerb) return { flagged: true, reason: '未检测到完整谓语结构，疑似仅列出关键词或碎片短语。' }
  return { flagged: false, reason: '' }
}

/** Check if any matched phrase in a non-negated reference check is negated in the learner answer. */
function detectNegationInversion(normalized, referenceNorm, semanticChecks) {
  const inversions = []
  for (const check of semanticChecks) {
    const matched = (check.any || []).find(phrase => {
      const clean = String(phrase || '').toLowerCase().trim()
      return clean.length >= 3 && phraseHit(normalized, clean)
    })
    if (!matched) continue
    const learnerIdx = phraseIndex(normalized, matched)
    const refIdx = phraseIndex(referenceNorm, matched)
    if (learnerIdx < 0) continue
    const learnerPrefix = normalized.slice(Math.max(0, learnerIdx - 32), learnerIdx)
    const refPrefix = refIdx >= 0 ? referenceNorm.slice(Math.max(0, refIdx - 32), refIdx) : ''
    const learnerNeg = NEGATION_RE.test(learnerPrefix)
    const refNeg = NEGATION_RE.test(refPrefix)
    if (learnerNeg && !refNeg && !NEGATION_RE.test(referenceNorm)) {
      inversions.push(matched.trim())
    }
  }
  return inversions
}

function evaluateProcessTask(item, normalized, raw) {
  const taskChecks = []
  const flags = []
  const steps = Array.isArray(item.steps) ? item.steps : []
  const hitConnectors = SEQUENCE_CONNECTORS.filter(c => c.re.test(raw))
  taskChecks.push({
    label: '顺序衔接词（≥2 类或完整流程句）',
    ok: hitConnectors.length >= 2 || (hitConnectors.length >= 1 && steps.length > 0 && PASSIVE_RE.test(raw)),
    detail: hitConnectors.length
      ? `检测到：${hitConnectors.map(c => c.label).join('、')}`
      : '未检测到明显的流程衔接词（如 first / then / after that / finally）',
  })
  if (steps.length > 0) {
    const found = []
    for (let i = 0; i < steps.length; i += 1) {
      let earliest = -1
      for (const term of steps[i]) {
        const idx = phraseIndex(normalized, term)
        if (idx >= 0 && (earliest === -1 || idx < earliest)) earliest = idx
      }
      if (earliest >= 0) found.push({ step: i, pos: earliest, sample: steps[i][0] })
    }
    const minSteps = Math.max(2, Math.ceil(steps.length * 0.6))
    const enoughSteps = found.length >= minSteps
    taskChecks.push({
      label: '关键流程步骤覆盖',
      ok: enoughSteps,
      detail: `命中 ${found.length} / ${steps.length} 个步骤（建议至少覆盖 ${minSteps} 个）`,
    })
    if (!enoughSteps) flags.push('missing-steps')

    // Order check: ignore swaps explained by explicit backward words ("before X, Y" / "X before Y").
    let orderErrors = 0
    for (let a = 0; a < found.length; a += 1) {
      for (let b = a + 1; b < found.length; b += 1) {
        if (found[a].step < found[b].step && found[a].pos > found[b].pos) {
          const between = normalized.slice(found[b].pos, found[a].pos)
          if (!BACKWARD_LINK_RE.test(between)) orderErrors += 1
        }
      }
    }
    const orderOk = found.length >= 2 && orderErrors === 0
    taskChecks.push({
      label: '步骤先后顺序',
      ok: found.length < 2 ? false : orderOk,
      detail: found.length < 2
        ? '命中步骤不足，无法判断顺序'
        : orderOk
          ? '提及步骤的顺序与流程图一致'
          : `检测到 ${orderErrors} 处顺序颠倒（请核对流程先后关系）`,
    })
    if (orderErrors > 0) flags.push('step-order')
  }
  return { checks: taskChecks, flags }
}

function evaluateDataTask(item, normalized, raw) {
  const spec = item.dataSpec
  if (!spec) return { checks: [], flags: [] }
  const normNum = normalizeNumbers(raw)
  const taskChecks = []
  const flags = []

  // Required numbers / percentages / years
  const required = Array.isArray(spec.required) ? spec.required : []
  if (required.length) {
    const missing = []
    let hitCount = 0
    for (const group of required) {
      const hit = group.some(token => {
        const clean = String(token).toLowerCase()
        if (/^\d+(?:\.\d+)?%$/.test(clean)) return normNum.includes(clean)
        const pattern = new RegExp(`(?<!\\d)${escapeRegExp(clean).replace(/\\s+/g, '\\s*')}(?!\\d)`, 'i')
        return pattern.test(normNum) || pattern.test(normalized)
      })
      if (hit) hitCount += 1
      else missing.push(group[0])
    }
    const ok = hitCount === required.length
    const severe = hitCount < Math.ceil(required.length * 0.5)
    taskChecks.push({
      label: '关键数据与年份完整',
      ok,
      detail: ok ? `全部 ${required.length} 个关键数值已出现` : `缺少 ${missing.slice(0, 4).join('、')}${missing.length > 4 ? ' 等' : ''}（命中 ${hitCount}/${required.length}）`,
    })
    if (severe) flags.push('missing-data')
    else if (!ok) flags.push('partial-data')
  }

  // Unit check (if required values include %, kg, billion, million, hour)
  if (spec.unit) {
    let unitOk = false
    if (spec.unit === '%') unitOk = /%|percent|per cent|quarter|half/i.test(raw)
    else if (spec.unit === 'kg') unitOk = /\b(?:kg|kilograms?|kilos?)\b/i.test(raw)
    else if (spec.unit === 'billion') unitOk = /\b(?:billion|bn)\b/i.test(raw) || /\b[789]\d(?:\.\d+)?\b/.test(raw)
    else if (spec.unit === 'million') unitOk = /\b(?:million|m)\b/i.test(raw) || /\b[23]\d0\b/.test(raw)
    else if (spec.unit === 'hour') unitOk = /\b(?:hours?|hrs?)\b/i.test(raw)
    taskChecks.push({
      label: '单位与量级',
      ok: unitOk,
      detail: unitOk ? `已体现单位/量级（${spec.unit}）` : `未检测到单位“${spec.unit}”，请核对数值是否漏写单位`,
    })
    if (!unitOk) flags.push('missing-unit')
  }

  // Trend direction / polarity reversal check
  if (spec.direction) {
    const hasUp = UP_WORDS_RE.test(raw)
    const hasDown = DOWN_WORDS_RE.test(raw)
    const hasFlat = FLAT_WORDS_RE.test(raw)
    let dirOk = false
    let dirDetail = ''
    if (spec.direction === 'up') {
      if (hasDown && !hasUp) { dirDetail = '方向疑似写反：题目要求描述上升，但只检测到下降词'; flags.push('direction-inversion') }
      else if (hasUp && !hasDown) { dirOk = true; dirDetail = '趋势方向正确（上升）' }
      else if (hasUp && hasDown) { dirDetail = '同时出现上升和下降词，请确认没有写反趋势'; flags.push('direction-ambiguous') }
      else dirDetail = '未检测到上升趋势词（如 rose / increased / climbed）'
    } else if (spec.direction === 'down-flat') {
      if (hasUp && !hasDown) { dirDetail = '方向疑似写反：题目为先降后平'; flags.push('direction-inversion') }
      else if (hasDown && hasFlat) { dirOk = true; dirDetail = '已同时覆盖下降和趋平' }
      else dirDetail = '请同时写出“下降”（fell/declined）和“趋平”（levelled off/remained stable）'
    } else if (spec.direction === 'both') {
      dirOk = hasUp && hasDown
      dirDetail = dirOk ? '已同时体现上升与下降变化' : '对比双方包含相反趋势，需要同时出现上升和下降表达'
    }
    taskChecks.push({ label: '变化方向', ok: dirOk, detail: dirDetail })
  }

  // Comparison objects
  const objects = Array.isArray(spec.objects) ? spec.objects : []
  if (objects.length) {
    const missingObj = []
    for (const group of objects) {
      if (!group.some(term => phraseHit(normalized, term))) missingObj.push(group[0])
    }
    const objOk = missingObj.length === 0
    taskChecks.push({
      label: '比较对象',
      ok: objOk,
      detail: objOk ? '关键比较对象已全部提及' : `缺少必要主体/对象：${missingObj.join('、')}`,
    })
    // Any missing required subject/object prevents a false `pass` (e.g. Women -> Men in compare-02).
    if (!objOk) flags.push('missing-object')
  }

  // Structured deterministic relation verification (subject polarity, bindings, pp/%, multiples, ranking)
  const rel = verifyDataRelations(spec, raw, `${item.source || ''} ${item.reference || ''}`)
  taskChecks.push(...rel.checks)
  flags.push(...rel.flags)

  return { checks: taskChecks, flags, uncertain: rel.uncertain, relationIssues: rel.issues }
}

/**
 * Structured offline feedback for open writing drills.
 * Form checks (word count, Chinese chars, end punctuation) NEVER contribute to
 * semantic/task coverage. Returns an honest verdict: 'pass' | 'weak' | 'needs-review'.
 */
export function analyzeWriting(item, text) {
  const raw = String(text || '').trim()
  const normalized = normalizeText(raw)
  const referenceNorm = normalizeText(item?.reference || '')
  const words = wordCount(raw)
  const minWords = Number(item?.minWords) || 8
  const flags = []

  // 1. Form checks (separate from content coverage!)
  const hasChinese = /[\u3400-\u9fff]/.test(raw)
  const hasEnding = /[.!?]$/.test(raw)
  const formChecks = [
    { label: '达到最低词数', ok: words >= minWords, detail: words >= minWords ? `${words} 词（≥ ${minWords}）` : `目前 ${words} 词，建议至少 ${minWords} 词` },
    { label: '没有残留中文', ok: !hasChinese, detail: hasChinese ? '句子里还留着中文，请全部用英文表达' : '全部为英文' },
    { label: '句末标点完整', ok: hasEnding, detail: hasEnding ? '已用句号/问号/感叹号收尾' : '建议补上句末标点' },
  ]
  const form = {
    checks: formChecks,
    passed: formChecks.filter(c => c.ok).length,
    total: formChecks.length,
    ok: formChecks.every(c => c.ok),
  }

  // 2. Semantic & structure checks from item.checks (normalize digit <-> English word numbers consistently)
  const numericNorm = normalizeNumericText(raw)
  const itemChecks = Array.isArray(item?.checks) ? item.checks : []
  const semanticItems = []
  const structureItems = []
  for (const check of itemChecks) {
    const hit = (check.any || []).some(phrase => phraseHit(normalized, phrase) || phraseHit(numericNorm, phrase))
    const entry = {
      label: check.label,
      ok: hit,
      detail: hit ? '已覆盖' : `可尝试：${(check.any || []).slice(0, 3).join(' / ')}`,
      any: check.any || [],
    }
    if (STRUCTURE_LABEL_RE.test(check.label)) structureItems.push(entry)
    else semanticItems.push(entry)
  }

  // 3. Task-specific checks (process steps/order, data numbers/units/direction/objects)
  let taskExtra = { checks: [], flags: [] }
  if (item?.type === 'process') taskExtra = evaluateProcessTask(item, normalized, raw)
  else if (item?.type === 'trend' || item?.type === 'compare') taskExtra = evaluateDataTask(item, normalized, raw)
  flags.push(...taskExtra.flags)

  // 4. Grammar / surface clause checks (limited heuristic)
  const hasClause = hasFiniteClauseCue(raw)
  const grammarChecks = [
    { label: '检测到谓语/动词结构', ok: hasClause, detail: hasClause ? '包含基本谓语或被动结构' : '未检测到明显谓语动词（离线检查有限）' },
  ]
  if (item?.type === 'process' && item.id !== 'process-03') {
    const hasPassive = PASSIVE_RE.test(raw)
    grammarChecks.push({ label: '流程图被动语态', ok: hasPassive, detail: hasPassive ? '检测到被动结构（be + 过去分词）' : '流程图通常优先使用一般现在时被动语态' })
  }
  const grammar = {
    checks: grammarChecks,
    passed: grammarChecks.filter(c => c.ok).length,
    total: grammarChecks.length,
    ok: grammarChecks.every(c => c.ok),
  }

  // 5. Anti-gaming / polarity red flags
  const stuffing = raw ? hasKeywordStuffing(raw, normalized, words) : { flagged: false, reason: '' }
  if (stuffing.flagged) flags.push('keyword-stuffing')
  const negInversions = raw ? detectNegationInversion(normalized, referenceNorm, semanticItems) : []
  if (negInversions.length) flags.push('negation-inversion')

  const coreChecks = [...semanticItems, ...structureItems].map(({ label, ok, detail }) => ({ label, ok, detail }))
  const semanticTotal = semanticItems.length
  const semanticPassed = semanticItems.filter(c => c.ok).length
  const semanticCoverage = semanticTotal ? semanticPassed / semanticTotal : (coreChecks.length ? coreChecks.filter(c => c.ok).length / coreChecks.length : 0)

  const taskChecks = [...taskExtra.checks]
  const taskTotal = taskChecks.length
  const taskPassed = taskChecks.filter(c => c.ok).length
  const taskCoverage = taskTotal ? taskPassed / taskTotal : semanticCoverage

  const allContentChecks = [...coreChecks, ...taskChecks]
  const contentPassed = allContentChecks.filter(c => c.ok).length
  const contentTotal = allContentChecks.length
  const contentCoverage = contentTotal ? contentPassed / contentTotal : 0

  // Hard deterministic gate: form checks NEVER save wrong subjects, numbers or logic.
  const dataHardError = flags.some(f => HARD_DATA_ERROR_FLAGS.includes(f))
  const severeRedFlag = !raw
    || words < Math.max(4, Math.ceil(minWords * 0.55))
    || stuffing.flagged
    || negInversions.length > 0
    || dataHardError
    || flags.includes('direction-inversion')
    || flags.includes('missing-steps')
    || flags.includes('step-order')
    || flags.includes('missing-data')
    || flags.includes('missing-object')
    || (semanticTotal > 0 && semanticPassed === 0)
    || (semanticTotal >= 2 && semanticCoverage < 0.5)

  let verdict = 'pass'
  let weak = false
  if (severeRedFlag || contentCoverage < 0.5) {
    verdict = 'weak'
    weak = true
  } else if (
    taskExtra.uncertain
    || contentCoverage < 0.78
    || flags.includes('partial-data')
    || flags.includes('missing-unit')
    || flags.includes('direction-ambiguous')
    || !hasClause
  ) {
    verdict = 'needs-review'
    weak = false
  }

  const warnings = []
  if (stuffing.flagged) warnings.push(stuffing.reason)
  if (negInversions.length) warnings.push(`检测到可能的否定反转（涉及：${negInversions.join('、')}），请确认是否与题干原意一致。`)
  if (flags.includes('direction-inversion')) warnings.push('图表趋势方向疑似写反，请核对上升/下降表述。')
  if (flags.includes('step-order')) warnings.push('流程步骤顺序疑似颠倒，请对照原始流程箭头检查。')
  if (flags.includes('missing-data')) warnings.push('缺失多个关键数值，Task 1 必须准确汇报核心数据。')
  for (const issue of taskExtra.relationIssues || []) warnings.push(issue)

  // Combined flat checks kept for existing UI/consumers (content checks clearly tagged first).
  const checks = [
    ...allContentChecks.map(c => ({ ...c, group: 'content' })),
    ...formChecks.map(c => ({ ...c, group: 'form' })),
  ]

  const isDeterministicTask = Boolean(item?.dataSpec || item?.type === 'process')
  const dataRelationStatus = !isDeterministicTask
    ? 'not-applicable'
    : (dataHardError || flags.includes('direction-inversion') || flags.includes('missing-steps') || flags.includes('step-order') || flags.includes('missing-data') || flags.includes('missing-object'))
      ? 'fail'
      : (taskExtra.uncertain || flags.includes('partial-data') || flags.includes('missing-unit') || flags.includes('direction-ambiguous'))
        ? 'uncertain'
        : 'pass'

  // Explicit 4-layer architecture (P1-1): never present keyword hit rate as semantic mastery.
  const layers = {
    form: {
      label: '本地形式检查',
      checks: formChecks,
      passed: form.passed,
      total: form.total,
      ok: form.ok,
      note: '仅检查词数、残留中文与句末标点，绝不代表内容正确或掌握。',
    },
    dataRelation: {
      label: '确定性数据与主体检查',
      applicable: isDeterministicTask,
      status: dataRelationStatus,
      checks: taskChecks,
      flags: [...new Set(flags)],
      issues: taskExtra.relationIssues || [],
    },
    aiSemantic: {
      label: '可选 AI 语义评价',
      status: 'not-run',
      note: '如需评判同义改写、逻辑论证和语法地道度，请按需调用 AI 批改。',
    },
    selfReview: {
      label: '用户自评与复习调度',
      recommended: verdict === 'needs-review',
      options: ['again', 'hard', 'good', 'easy'],
    },
  }

  return {
    empty: !raw,
    words,
    // `coverage` strictly reflects deterministic rule/check hits (NOT semantic accuracy!).
    coverage: contentCoverage,
    ruleMatchRate: contentCoverage,
    offlineOnly: true,
    canAutoClearWeak: false,
    passed: contentPassed,
    total: contentTotal,
    checks,
    form,
    semantic: { checks: semanticItems.map(({ label, ok, detail }) => ({ label, ok, detail })), passed: semanticPassed, total: semanticTotal, coverage: semanticCoverage },
    task: { checks: taskChecks, passed: taskPassed, total: taskTotal, coverage: taskCoverage },
    structure: { checks: structureItems.map(({ label, ok, detail }) => ({ label, ok, detail })), passed: structureItems.filter(c => c.ok).length, total: structureItems.length },
    grammar,
    layers,
    flags: [...new Set(flags)],
    warnings,
    verdict,
    needsReview: verdict === 'needs-review',
    weak,
    disclaimer: '离线规则仅做形式检查与确定性数学/主体校验；规则未发现错误不代表语义正确，不会自动移除开放题薄弱项。请结合 AI 语义评估或人工自评确认掌握。',
  }
}

/** Compare the first draft with the self-rewrite after seeing the reference. */
export function compareRewrite(first, second) {
  const before = wordCount(first)
  const after = wordCount(second)
  return { wordsBefore: before, wordsAfter: after, delta: after - before, changed: normalizeText(first) !== normalizeText(second) }
}

/** Simple token overlap with the reference, shown as information only. */
export function referenceOverlap(text, reference) {
  const tokens = value => new Set(normalizeText(value).replace(/[^a-z0-9' ]+/g, ' ').split(' ').filter(token => token.length > 2))
  const a = tokens(text)
  const b = tokens(reference)
  if (!a.size || !b.size) return 0
  let shared = 0
  for (const token of a) if (b.has(token)) shared += 1
  return shared / b.size
}

export function grammarWeakEntry(item) {
  const byId = GRAMMAR_BY_ID[item?.id]
  const source = byId || item
  if (!source) return null
  return {
    kind: 'grammar',
    id: source.id,
    title: `语法 · ${source.topicTitle || source.topic || ''}`,
    prompt: source.kind === 'analysis' ? source.sentence : source.prompt,
    answer: grammarAnswerText(source),
  }
}

export function writingWeakEntry(item) {
  const source = WRITING_DRILL_BY_ID[item?.id] || item
  if (!source) return null
  return {
    kind: 'writing',
    id: source.id,
    title: `句子 · ${source.typeTitle || source.type || ''}`,
    prompt: source.source ? `${source.prompt}\n${source.source}` : source.prompt,
    answer: source.reference,
  }
}

export function addWeak(state, entry, at = Date.now()) {
  if (!entry) return state
  const next = normalizeDrillState(state)
  return { ...next, weak: { ...next.weak, [weakKey(entry.kind, entry.id)]: { ...entry, at } } }
}

export function removeWeak(state, key) {
  const next = normalizeDrillState(state)
  if (!next.weak[key]) return next
  const weak = { ...next.weak }
  delete weak[key]
  return { ...next, weak }
}

export function isWeak(state, kind, id) {
  return !!normalizeDrillState(state).weak[weakKey(kind, id)]
}

/**
 * Save or merge unsaved draft & attempt lifecycle fields without wiping other stages.
 * Monotonic assistance guard: within the same `attemptId`, `viewedHint` and `viewedOldAnswer`
 * can NEVER be downgraded from `true` back to `false` by a page reload or draft restore.
 */
export function saveDrillDraft(state, key, patch, at = Date.now()) {
  const next = normalizeDrillState(state)
  const drafts = { ...next.drafts }
  const current = drafts[key] || {
    text: '', rewrite: '', secondRewrite: '', stage: 'draft', locked: false,
    attemptId: '', sessionMode: '', viewedHint: false, viewedOldAnswer: false, updatedAt: 0,
  }
  const incomingAttemptId = Object.hasOwn(patch, 'attemptId') ? String(patch.attemptId ?? '') : current.attemptId
  const sameAttempt = !incomingAttemptId || !current.attemptId || incomingAttemptId === current.attemptId
  const base = sameAttempt
    ? current
    : {
      text: '', rewrite: '', secondRewrite: '', stage: 'draft', locked: false,
      attemptId: incomingAttemptId, sessionMode: '', viewedHint: false, viewedOldAnswer: false, updatedAt: 0,
    }
  const nextViewedHint = sameAttempt
    ? Boolean(base.viewedHint || patch.viewedHint === true)
    : patch.viewedHint === true
  const nextViewedOld = sameAttempt
    ? Boolean(base.viewedOldAnswer || patch.viewedOldAnswer === true)
    : patch.viewedOldAnswer === true
  const merged = {
    text: Object.hasOwn(patch, 'text') ? String(patch.text ?? '') : base.text,
    rewrite: Object.hasOwn(patch, 'rewrite') ? String(patch.rewrite ?? '') : base.rewrite,
    secondRewrite: Object.hasOwn(patch, 'secondRewrite') ? String(patch.secondRewrite ?? '') : base.secondRewrite,
    stage: Object.hasOwn(patch, 'stage') && typeof patch.stage === 'string' ? patch.stage : base.stage,
    locked: Object.hasOwn(patch, 'locked') ? patch.locked === true : base.locked,
    attemptId: incomingAttemptId,
    sessionMode: Object.hasOwn(patch, 'sessionMode') ? String(patch.sessionMode ?? '') : base.sessionMode,
    viewedHint: nextViewedHint,
    viewedOldAnswer: nextViewedOld,
    updatedAt: at,
  }
  const hasLifecycle = merged.viewedHint || merged.viewedOldAnswer || merged.sessionMode === 'retest' || merged.sessionMode === 'fresh'
  if (!merged.text && !merged.rewrite && !merged.secondRewrite && !merged.locked && !hasLifecycle) delete drafts[key]
  else drafts[key] = merged
  return { ...next, drafts }
}

/** Clear only a single draft field (e.g. after manually saving rewrite) while preserving all other unsaved stages and lifecycle metadata. */
export function clearDrillDraftField(state, key, field) {
  const next = normalizeDrillState(state)
  const current = next.drafts[key]
  if (!current) return next
  const drafts = { ...next.drafts }
  const updated = { ...current, [field]: '' }
  const hasLifecycle = updated.viewedHint || updated.viewedOldAnswer || updated.sessionMode === 'retest' || updated.sessionMode === 'fresh'
  if (!updated.text && !updated.rewrite && !updated.secondRewrite && !updated.locked && !hasLifecycle) delete drafts[key]
  else drafts[key] = updated
  return { ...next, drafts }
}

export function clearDrillDraft(state, key) {
  const next = normalizeDrillState(state)
  if (!next.drafts[key]) return next
  const drafts = { ...next.drafts }
  delete drafts[key]
  return { ...next, drafts }
}

let attemptSeq = 0
export function makeAttemptId(at = Date.now()) {
  attemptSeq += 1
  return `att-${at}-${attemptSeq}-${Math.random().toString(36).slice(2, 6)}`
}

/**
 * Save a grammar attempt while ALWAYS preserving firstAnswer/firstCorrect/firstAt
 * and keeping full immutable history (each attempt carries its own attemptId).
 */
export function recordGrammarAttempt(state, item, result, response, at = Date.now(), meta = {}) {
  const next = normalizeDrillState(state)
  const previous = next.grammar[item.id] || { attempts: 0, correct: 0 }
  const isFirst = !previous.attempts || previous.firstAt == null
  const viewedHint = Boolean(meta.viewedHint)
  const viewedOldAnswer = Boolean(meta.viewedOldAnswer)
  const independent = !viewedHint && !viewedOldAnswer
  const attemptId = meta.attemptId || makeAttemptId(at)
  const mode = meta.mode || (isFirst ? 'initial' : 'practice')
  const history = [...(Array.isArray(previous.history) ? previous.history : []), {
    attemptId, at, mode, correct: !!result.correct, answer: response, viewedHint, viewedOldAnswer, independent,
  }]
  const updated = {
    ...next,
    grammar: {
      ...next.grammar,
      [item.id]: {
        ...previous,
        attempts: (previous.attempts || 0) + 1,
        correct: (previous.correct || 0) + (result.correct ? 1 : 0),
        firstAt: isFirst ? at : previous.firstAt,
        firstCorrect: isFirst ? !!result.correct : previous.firstCorrect,
        firstAnswer: isFirst ? response : previous.firstAnswer,
        lastAt: at,
        lastAttemptId: attemptId,
        lastCorrect: !!result.correct,
        lastAnswer: response,
        history,
      },
    },
  }
  const key = weakKey('grammar', item.id)
  if (!result.correct) return addWeak(updated, grammarWeakEntry(item), at)
  // Only an independent correct retest clears `weak`.
  return (updated.weak[key] && independent) ? removeWeak(updated, key) : updated
}

/**
 * Save a writing attempt (closed or open) while ALWAYS preserving the first
 * attempt (`firstAnswer`, `firstScore`, `firstVerdict`, `firstAt`) and full
 * immutable history with unique `attemptId`, `viewedHint`, `viewedOldAnswer`, `independent`.
 */
export function recordWritingAttempt(state, item, response, at = Date.now(), meta = {}) {
  const next = normalizeDrillState(state)
  const previous = next.writing[item.id] || { attempts: 0, best: 0, lastAt: 0, lastScore: 0, lastAnswer: '', rewrite: '' }
  const isFirst = !previous.attempts || previous.firstAt == null
  const viewedHint = Boolean(meta.viewedHint)
  const viewedOldAnswer = Boolean(meta.viewedOldAnswer)
  const independent = !viewedHint && !viewedOldAnswer
  const attemptId = meta.attemptId || makeAttemptId(at)
  const mode = meta.mode || (isFirst ? 'initial' : 'practice')
  const key = weakKey('writing', item.id)
  if (item.kind === 'choice') {
    const result = checkWritingChoice(item, response)
    const score = result.correct ? 1 : 0
    const verdict = result.correct ? 'pass' : 'weak'
    const history = [...(Array.isArray(previous.history) ? previous.history : []), {
      attemptId, at, mode, score, correct: result.correct, verdict, answer: response, viewedHint, viewedOldAnswer, independent,
    }]
    const updated = {
      ...next,
      writing: {
        ...next.writing,
        [item.id]: {
          ...previous,
          attempts: (previous.attempts || 0) + 1,
          best: Math.max(previous.best || 0, score),
          firstAt: isFirst ? at : previous.firstAt,
          firstScore: isFirst ? score : previous.firstScore,
          firstCorrect: isFirst ? result.correct : previous.firstCorrect,
          firstVerdict: isFirst ? verdict : previous.firstVerdict,
          firstAnswer: isFirst ? response : previous.firstAnswer,
          lastAt: at,
          lastAttemptId: attemptId,
          lastScore: score,
          lastVerdict: verdict,
          lastAnswer: response,
          lastCorrect: result.correct,
          history,
        },
      },
    }
    if (!result.correct) return { state: addWeak(updated, writingWeakEntry(item), at), result, attemptId }
    return { state: (updated.weak[key] && independent) ? removeWeak(updated, key) : updated, result, attemptId }
  }
  const analysis = analyzeWriting(item, response)
  const text = String(response || '')
  const history = [...(Array.isArray(previous.history) ? previous.history : []), {
    attemptId, at, mode, score: analysis.coverage, verdict: analysis.verdict, answer: text, viewedHint, viewedOldAnswer, independent,
  }]
  const updated = {
    ...next,
    writing: {
      ...next.writing,
      [item.id]: {
        ...previous,
        attempts: (previous.attempts || 0) + 1,
        best: Math.max(previous.best || 0, analysis.coverage),
        firstAt: isFirst ? at : previous.firstAt,
        firstScore: isFirst ? analysis.coverage : previous.firstScore,
        firstVerdict: isFirst ? analysis.verdict : previous.firstVerdict,
        firstAnswer: isFirst ? text : previous.firstAnswer,
        lastAt: at,
        lastAttemptId: attemptId,
        lastScore: analysis.coverage,
        lastVerdict: analysis.verdict,
        lastAnswer: text,
        stage: 'feedback',
        history,
      },
    },
  }
  let stateOut = updated
  if (analysis.weak) stateOut = addWeak(stateOut, writingWeakEntry(item), at)
  // Core invariant (Round 5): offline rules on open-ended writing NEVER prove semantic
  // mastery and MUST NEVER auto-remove an existing weak item. Mastery is only confirmed
  // by explicit learner self-grade (`applyWritingSelfGrade`) or a real structured AI
  // evaluation backed by local deterministic math verification (`applyAiWritingEvaluation`).
  return { state: stateOut, result: analysis, attemptId }
}

/**
 * Apply a structured AI semantic evaluation verified locally by `verifyExtractedClaims`.
 * Strictly gated by itemId, committed attemptId, committed answerText, duplicate/out-of-order
 * guards, history independence, and deterministic local conflict checks.
 * Only a REAL (non-mock), independent, high-confidence (`>= 0.7`), semantically consistent
 * evaluation with zero local conflicts and complete local math verification may clear `weak`.
 */
export function applyAiWritingEvaluation(state, item, aiData, localMath, meta = {}, at = Date.now()) {
  const next = normalizeDrillState(state)
  if (!item?.id || !aiData || typeof aiData !== 'object' || Array.isArray(aiData)) return next
  const safeMeta = meta && typeof meta === 'object' ? meta : {}
  const prev = next.writing[item.id]
  if (!prev || typeof prev !== 'object') return next

  // Strict itemId, attemptId, and committed answerText gating
  if (safeMeta.itemId && safeMeta.itemId !== item.id) return next
  const metaAttemptId = typeof safeMeta.attemptId === 'string' ? safeMeta.attemptId.trim() : ''
  const committedAttemptId = typeof prev.lastAttemptId === 'string' ? prev.lastAttemptId.trim() : ''
  if (!metaAttemptId || !committedAttemptId || metaAttemptId !== committedAttemptId) return next

  const committedAnswer = String(prev.lastAnswer || '')
  if (typeof safeMeta.answerText === 'string' && normalizeText(safeMeta.answerText) !== normalizeText(committedAnswer)) {
    return next
  }

  // Duplicate / older evaluation guard for the same attemptId
  if (prev.lastAiEval && prev.lastAiEval.attemptId === metaAttemptId) {
    if (!prev.lastAiEval.mock && !safeMeta.forceRefresh) return next
    if (at < (prev.lastAiEval.at || 0)) return next
  }

  const mock = Boolean(safeMeta.mock)
  const history = Array.isArray(prev.history) ? prev.history : []
  const matchedHistory = [...history].reverse().find(entry => entry && entry.attemptId === metaAttemptId)
  const historyAssisted = Boolean(
    matchedHistory && (
      matchedHistory.independent === false
      || matchedHistory.viewedHint === true
      || matchedHistory.viewedOldAnswer === true
    )
  )
  const independent = safeMeta.independent !== false
    && !safeMeta.viewedHint
    && !safeMeta.viewedOldAnswer
    && !historyAssisted

  // Hard local conflict always wins: independently audit committed answer
  const localAnalysis = analyzeWriting(item, committedAnswer)
  const localFlags = Array.isArray(localAnalysis.flags) ? localAnalysis.flags : []
  const hasLocalHardConflict = localAnalysis.layers?.dataRelation?.status === 'fail'
    || localFlags.some(f => LOCAL_HARD_CONFLICT_FLAGS.has(f))

  const hasDataSpec = Boolean(item.dataSpec && typeof item.dataSpec === 'object')
  const contextText = `${item.source || ''} ${item.reference || ''}`

  let effectiveMathStatus = hasDataSpec ? 'insufficient' : 'not-applicable'
  if (hasDataSpec) {
    if (!localMath) {
      const computed = verifyExtractedClaims(item.dataSpec, aiData.extractedClaims, contextText, committedAnswer)
      effectiveMathStatus = normalizeMathStatus(computed.status, true)
    } else {
      effectiveMathStatus = normalizeMathStatus(localMath.status, true)
      if (Array.isArray(aiData.extractedClaims)) {
        const rechecked = verifyExtractedClaims(item.dataSpec, aiData.extractedClaims, contextText, committedAnswer)
        effectiveMathStatus = stricterMathStatus(effectiveMathStatus, normalizeMathStatus(rechecked.status, true))
      } else if (localAnalysis.layers?.dataRelation?.status === 'uncertain' && effectiveMathStatus === 'pass') {
        effectiveMathStatus = 'insufficient'
      }
    }
  } else if (localMath?.status) {
    effectiveMathStatus = normalizeMathStatus(localMath.status, false)
  }

  if (hasLocalHardConflict) {
    effectiveMathStatus = 'fail'
  }

  const consistency = String(aiData.semanticConsistency || 'uncertain')
  const rawConf = Number(aiData.confidence)
  const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : 0
  const mathPassable = hasDataSpec
    ? effectiveMathStatus === 'pass'
    : (effectiveMathStatus === 'pass' || effectiveMathStatus === 'not-applicable')
  const verifiedPass = !mock
    && independent
    && !hasLocalHardConflict
    && consistency === 'consistent'
    && confidence >= 0.7
    && mathPassable
  const verifiedFail = !mock && (effectiveMathStatus === 'fail' || consistency === 'contradictory')

  const key = weakKey('writing', item.id)
  const updated = {
    ...next,
    writing: {
      ...next.writing,
      [item.id]: {
        ...prev,
        lastAiEval: {
          at,
          mock,
          independent,
          semanticConsistency: consistency,
          confidence,
          localMathStatus: effectiveMathStatus,
          verifiedPass,
          attemptId: metaAttemptId,
          ruleVersion: WRITING_EVAL_RULE_VERSION,
        },
      },
    },
  }
  if (verifiedFail) return addWeak(updated, writingWeakEntry(item), at)
  if (verifiedPass && updated.weak[key]) return removeWeak(updated, key)
  return updated
}

/** Explicit learner self-review action for open writing drills (separate from offline rule pass/weak). */
export function applyWritingSelfGrade(state, item, grade, at = Date.now()) {
  if (!item?.id || !['again', 'hard', 'good', 'easy'].includes(grade)) return normalizeDrillState(state)
  const next = normalizeDrillState(state)
  const key = weakKey('writing', item.id)
  const prev = next.writing[item.id] || { attempts: 0, best: 0, lastAt: 0, lastScore: 0, lastAnswer: '', rewrite: '' }
  const withSelf = {
    ...next,
    writing: {
      ...next.writing,
      [item.id]: { ...prev, selfGrade: grade, selfGradeAt: at },
    },
  }
  if (grade === 'again' || grade === 'hard') return addWeak(withSelf, writingWeakEntry(item), at)
  return withSelf.weak[key] ? removeWeak(withSelf, key) : withSelf
}

/** Save the learner's first or second self-rewrite after feedback (without overwriting firstAnswer!). */
export function saveRewrite(state, itemId, rewrite, at = Date.now(), slot = 'rewrite') {
  const next = normalizeDrillState(state)
  const previous = next.writing[itemId] || { attempts: 0, best: 0, lastAt: 0, lastScore: 0, lastAnswer: '', rewrite: '' }
  const field = slot === 'second' ? 'secondRewrite' : 'rewrite'
  const atField = slot === 'second' ? 'secondRewriteAt' : 'rewriteAt'
  return {
    ...next,
    writing: {
      ...next.writing,
      [itemId]: {
        ...previous,
        [field]: String(rewrite || ''),
        [atField]: at,
        stage: slot === 'second' ? 'retest-ready' : 'rewritten',
      },
    },
  }
}

/** Recommend an unseen transfer item matching the same topic, falling back to weakest topic. */
export function recommendNextGrammarItem(state, currentItem = null, pool = ALL_GRAMMAR) {
  const normalized = normalizeDrillState(state)
  const candidates = (pool || []).filter(item => item.id !== currentItem?.id)
  if (!candidates.length) return null
  if (currentItem) {
    const unseenSameTopic = candidates.find(item => item.topic === currentItem.topic && !normalized.grammar[item.id]?.attempts)
    if (unseenSameTopic) return { item: unseenSameTopic, reason: `同专题新句迁移（${currentItem.topicTitle || currentItem.topic}）` }
    const otherSameTopic = candidates.find(item => item.topic === currentItem.topic && normalized.grammar[item.id]?.lastCorrect === false)
    if (otherSameTopic) return { item: otherSameTopic, reason: '同专题待巩固错题' }
  }
  const unseen = candidates.find(item => !normalized.grammar[item.id]?.attempts)
  if (unseen) return { item: unseen, reason: '未练新题' }
  const weak = candidates.find(item => normalized.weak[weakKey('grammar', item.id)])
  if (weak) return { item: weak, reason: '待复测错题' }
  return { item: candidates[0], reason: '顺序下一题' }
}

/** Recommend an unseen transfer writing prompt of the same type, or next weak/unseen item. */
export function recommendNextWritingItem(state, currentItem = null, pool = ALL_WRITING_DRILLS) {
  const normalized = normalizeDrillState(state)
  const candidates = (pool || []).filter(item => item.id !== currentItem?.id)
  if (!candidates.length) return null
  if (currentItem) {
    const unseenSameType = candidates.find(item => item.type === currentItem.type && !normalized.writing[item.id]?.attempts)
    if (unseenSameType) return { item: unseenSameType, reason: `同题型新场景迁移（${currentItem.typeTitle || currentItem.type}）` }
    const weakSameType = candidates.find(item => item.type === currentItem.type && normalized.weak[weakKey('writing', item.id)])
    if (weakSameType) return { item: weakSameType, reason: '同题型待复测' }
  }
  const unseen = candidates.find(item => !normalized.writing[item.id]?.attempts)
  if (unseen) return { item: unseen, reason: '未练新场景' }
  const weak = candidates.find(item => normalized.weak[weakKey('writing', item.id)])
  if (weak) return { item: weak, reason: '待复测表达' }
  return { item: candidates[0], reason: '顺序下一题' }
}

/** Flatten weak entries for buildReviewQueue(). */
export function weakDrills(state) {
  return Object.values(normalizeDrillState(state).weak)
}

/** Per-topic and per-type progress summary for the lab header and learning profile. */
export function drillSummary(state) {
  const next = normalizeDrillState(state)
  const grammar = Object.values(next.grammar)
  const writing = Object.values(next.writing)
  return {
    grammarAttempts: grammar.reduce((sum, entry) => sum + (entry.attempts || 0), 0),
    grammarCorrect: grammar.reduce((sum, entry) => sum + (entry.correct || 0), 0),
    writingAttempts: writing.reduce((sum, entry) => sum + (entry.attempts || 0), 0),
    weak: Object.keys(next.weak).length,
  }
}
