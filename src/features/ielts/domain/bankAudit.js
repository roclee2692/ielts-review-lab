// Pure ESM data-quality audit rules for readingBank.json and wordRoots.json.
// Zero Node-only imports so Vitest (jsdom) and browser tooling can run them directly.

export const HETERONYM_WORDS = new Set([
  'abstract', 'abuse', 'addict', 'address', 'advocate', 'affix', 'aggregate',
  'alloy', 'ally', 'alternate', 'animate', 'annex', 'appropriate', 'approximate',
  'articulate', 'associate', 'attribute', 'bass', 'bow', 'close', 'combat',
  'combine', 'commune', 'compact', 'compound', 'compress', 'concert', 'conduct',
  'conflict', 'conjure', 'console', 'consummate', 'content', 'contest', 'contract',
  'contrast', 'converse', 'convert', 'convict', 'coordinate', 'decrease', 'default',
  'defect', 'delegate', 'deliberate', 'desert', 'desolate', 'detail', 'digest',
  'discard', 'discount', 'dove', 'duplicate', 'elaborate', 'entrance', 'envelop',
  'escort', 'estimate', 'excuse', 'exploit', 'export', 'extract', 'ferment',
  'finance', 'frequent', 'graduate', 'house', 'impact', 'import', 'incense',
  'incline', 'increase', 'insert', 'insult', 'intern', 'intimate', 'intrigue',
  'invalid', 'laminate', 'lead', 'live', 'mandate', 'minute', 'misread', 'moderate',
  'object', 'offset', 'overflow', 'overlap', 'perfect', 'permit', 'polish',
  'precipitate', 'present', 'proceed', 'produce', 'progress', 'project', 'protest',
  'read', 'rebel', 'rebound', 'recall', 'recap', 'record', 'recount', 'recreate', 'redress',
  'refund', 'refuse', 'reject', 'relapse', 'remake', 'replay', 'reprint', 'reroute',
  'resume', 'retail', 'retake', 'rethink', 'rewrite', 'row', 'segment', 'separate',
  'sewer', 'sow', 'subject', 'sublet', 'survey', 'suspect', 'syndicate', 'tear',
  'torment', 'transfer', 'transplant', 'transport', 'update', 'upgrade', 'uplift',
  'upset', 'use', 'wind', 'wound',
])

const SEVERITY_RANK = { high: 0, medium: 1, low: 2 }
const STATUS_RANK = { confirmed: 0, 'needs-review': 1 }

// Negative lookbehinds prevent triphthongs/sequences like /aɪə/ and /oʊə/
// from falsely matching UK-only /ɪə/ or /ʊə/.
const UK_ONLY_IPA_RE = /(ɒ|əʊ|(?<!a)ɪə|eə|(?<![oa])ʊə)/g
const US_ONLY_IPA_RE = /(ɹ|ɚ|ɝ|oʊ)/g

const COMBINING_CARON_RE = /\u032c/g
const NON_IPA_BAD_CHAR_RE = /[^a-zɑæɒɔəɚɛɜɝɪʊʌθðʃʒŋɡɫɾɹʔˈˌː. -]/g
const VOWEL_NUCLEUS_RE = /(?:eɪ|aɪ|ɔɪ|aʊ|əʊ|oʊ|ɪə|eə|ʊə|[aiɪeɛæɑɒɔouʊʌəɜɝɚ]+)/g
const DUAL_IPA_SPLIT_RE = /[/;]|,\s*(?=[ˈˌ/a-zɑæɒɔəɚɛɜɝɪʊʌθðʃʒŋɡɫɾɹ])/

const HTML_ENTITY_RE = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/i
const ANGLE_BRACKET_RE = /[<>]/
const INFLECTED_LEAK_RE = /(?:名词复数|的复数|的过去式|过去式[、，及与）)]|过去式$|过去分词|现在分词|第三人称单数|的比较级|的最高级)/
const AWL_DERIV_PREFIX_RE = /^(?:un|in|im|il|ir|dis|non|re|mis|pre|post|over|under|sub|super|inter|intra|trans|anti|ab|auto|bi|co|com|con|de|ex|extra|hyper|hypo|micro|macro|mega|mid|mini|mono|multi|neo|out|para|poly|pro|pseudo|semi|tele|tri|ultra|uni|en|em)/

const INFORMAL_CONTRACTIONS_RE = /\b(?:i'm|i've|i'll|i'd|you're|you've|you'll|you'd|he's|she's|it's|we're|we've|we'll|we'd|they're|they've|they'll|they'd|don't|doesn't|didn't|can't|couldn't|won't|wouldn't|shouldn't|isn't|aren't|wasn't|weren't|hasn't|haven't|hadn't|let's|that's|there's|here's|what's|who's|ain't)\b/i
const INFORMAL_BANTER_RE = /\b(?:I|me|my|mine|myself|you|your|yours|Tom|Mary|John|Sami|Layla|Boston)\b/
const INFORMAL_SLANG_RE = /\b(?:hey|hi|hello|bye|yeah|yep|nope|gonna|wanna|gotta|kinda|sorta|awesome|cool|guys?|dude|okay|ok|oh|wow|oops|lol|ugh|huh)\b/i
const DIALOGUE_QUOTE_RE = /^["“']|["“'][^"”']{1,120}["”']/

const CJK_CHAR_RE = /[\u4e00-\u9fff]/g
const CJK_STOPWORDS = new Set([
  '的', '了', '和', '与', '或', '使', '让', '把', '被', '给', '向', '在', '对',
  '为', '以', '之', '有', '无', '不', '可', '能', '会', '地', '得', '着', '过',
  '等', '指', '尤', '人', '物', '事', '性', '化', '者', '学', '复', '数', '式',
  '词', '名', '动', '形', '副', '某', '一', '个', '种', '于', '而', '及', '其',
  '中', '上', '下', '大', '小', '多', '少', '出', '来', '去', '到', '说', '作',
  '做', '成', '用', '所', '从', '将', '很', '非', '常', '更', '最', '是', '比',
])

const COMMON_AFFIX_FRAGMENTS = new Set([
  '', 'a', 'ab', 'ac', 'ad', 'al', 'an', 'ant', 'ar', 'ary', 'ate', 'ation',
  'be', 'bi', 'co', 'com', 'con', 'de', 'dis', 'e', 'ed', 'en', 'ence', 'ent',
  'er', 'es', 'est', 'ex', 'fy', 'i', 'ial', 'ible', 'ic', 'ical', 'ice', 'id',
  'ie', 'ify', 'il', 'im', 'in', 'ing', 'ion', 'ious', 'ir', 'ise', 'ish', 'ism',
  'ist', 'it', 'ite', 'ity', 'ive', 'ize', 'less', 'ly', 'ment', 'mis', 'ness',
  'non', 'o', 'or', 'ory', 'os', 'ose', 'ous', 'out', 'over', 'per', 'pre',
  'pro', 're', 's', 'se', 'ship', 'sion', 'sub', 'super', 't', 'te', 'tion',
  'ty', 'u', 'un', 'under', 'up', 'ure', 'y',
])

const ROOT_GLUE_FALSE_POSITIVES = new Set(['e.g.', 'i.e.', 'etc.', 'vs.', 'cf.'])

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizePos(pos) {
  const clean = String(pos || '').trim().toLowerCase()
  if (!clean) return ''
  if (clean === 'vt.' || clean === 'vi.' || clean === 'v.' || clean === 'v') return 'v'
  if (clean === 'n.' || clean === 'pl.' || clean === 'n') return 'n'
  if (clean === 'adj.' || clean === 'a.' || clean === 'adj') return 'adj'
  if (clean === 'adv.' || clean === 'adv') return 'adv'
  return clean.replace(/\.$/, '')
}

function entryPosSet(entry) {
  const set = new Set()
  for (const sense of entry?.senses || []) {
    const pos = normalizePos(sense?.p)
    if (pos) set.add(pos)
  }
  return set
}

function parseForms(forms) {
  const map = new Map()
  if (!forms) return map
  for (const part of String(forms).split('/')) {
    const idx = part.indexOf(':')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (!key || !val) continue
    const list = map.get(key) || []
    list.push(val)
    map.set(key, list)
  }
  return map
}

function minPositiveRank(entry) {
  const ranks = [Number(entry?.bnc), Number(entry?.frq)].filter(n => Number.isFinite(n) && n > 0)
  return ranks.length ? Math.min(...ranks) : null
}

function extractCjkSet(text) {
  const out = new Set()
  const matches = String(text || '').match(CJK_CHAR_RE)
  if (!matches) return out
  for (const ch of matches) {
    if (!CJK_STOPWORDS.has(ch)) out.add(ch)
  }
  return out
}

function extractAnyCjkSet(text) {
  return new Set(String(text || '').match(CJK_CHAR_RE) || [])
}

function setsOverlap(a, b) {
  if (!a.size || !b.size) return false
  for (const item of a) if (b.has(item)) return true
  return false
}

function countVowelNuclei(ipa) {
  const stripped = String(ipa || '').replace(/[ˈˌː. /()-]/g, '')
  const matches = stripped.match(VOWEL_NUCLEUS_RE)
  return matches ? matches.length : 0
}

function hasDualIpa(ipa) {
  return DUAL_IPA_SPLIT_RE.test(String(ipa || ''))
}

function detectExamplePosHint(word, sentence) {
  const escaped = escapeRegex(word)
  const text = String(sentence || '')
  const verbCue = new RegExp(`\\b(?:to|will|would|shall|should|can|could|may|might|must|did|didn't|does|doesn't|do|don't)\\s+${escaped}\\b`, 'i')
  const inflectedVerbCue = new RegExp(`\\b${escaped}(?:ed|ing)\\b`, 'i')
  const nounAdjCue = new RegExp(`\\b(?:the|a|an|this|that|these|those|my|your|his|her|its|our|their|some|many|several|new|good|bad|great|high|low|main|big|small)\\s+(?:[a-z]+\\s+)?${escaped}\\b`, 'i')
  const ofCue = new RegExp(`\\b${escaped}\\s+of\\b`, 'i')
  if (verbCue.test(text) || inflectedVerbCue.test(text)) return 'v?'
  if (nounAdjCue.test(text) || ofCue.test(text)) return 'n/adj?'
  return ''
}

function buildAllowedForms(entry) {
  const word = String(entry?.w || '').trim().toLowerCase()
  const forms = new Set()
  if (!word) return forms
  forms.add(word)
  forms.add(word + 's')
  forms.add(word + 'es')
  forms.add(word + 'ed')
  forms.add(word + 'd')
  forms.add(word + 'ing')
  forms.add(word + 'er')
  forms.add(word + 'est')
  forms.add(word + 'ly')
  if (word.endsWith('y') && word.length > 2) {
    const stem = word.slice(0, -1)
    forms.add(stem + 'ies')
    forms.add(stem + 'ied')
    forms.add(stem + 'ier')
    forms.add(stem + 'iest')
    forms.add(stem + 'ily')
  }
  if (word.endsWith('e') && word.length > 2) {
    const stem = word.slice(0, -1)
    forms.add(stem + 'ing')
    forms.add(stem + 'ed')
    forms.add(stem + 'er')
    forms.add(stem + 'est')
    forms.add(stem + 'es')
    if (word.endsWith('le')) forms.add(stem + 'y')
  }
  if (word.endsWith('ic')) {
    forms.add(word + 'ally')
  }
  // Simple CVC consonant doubling (e.g. stop -> stopped, plan -> planning).
  if (word.length >= 3 && /[^aeiou][aeiou][bcdfglmnprstvz]$/.test(word)) {
    const last = word[word.length - 1]
    forms.add(word + last + 'ed')
    forms.add(word + last + 'ing')
    forms.add(word + last + 'er')
    forms.add(word + last + 'est')
  }
  const parsed = parseForms(entry?.forms)
  for (const [key, values] of parsed.entries()) {
    // Exclude '1' (affix suffix fragment like "1:s" in ECDICT exchange).
    if (key === '1') continue
    for (const val of values) forms.add(val.toLowerCase())
  }
  return forms
}

function exampleContainsHeadword(entry, sentence) {
  const tokens = String(sentence || '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .match(/[a-z]+(?:-[a-z]+)*/g) || []
  if (!tokens.length) return false
  const allowed = buildAllowedForms(entry)
  const word = String(entry?.w || '').trim().toLowerCase()
  for (const token of tokens) {
    if (allowed.has(token)) return true
    // Allow hyphenated derivatives containing the exact headword/form as a segment.
    if (token.includes('-')) {
      for (const part of token.split('-')) {
        if (allowed.has(part)) return true
      }
    }
    if (word.includes('-') && token === word.replace(/-/g, '')) return true
  }
  // Multi-segment hyphenated word split across spaces or punctuation.
  if (word.includes('-')) {
    const pattern = new RegExp(`\\b${escapeRegex(word).replace(/-/g, '[\\s-]+')}(?:s|es|ed|ing)?\\b`, 'i')
    if (pattern.test(sentence)) return true
  }
  return false
}

function normalizeSentence(sentence) {
  return String(sentence || '').toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '')
}

function countWords(sentence) {
  return String(sentence || '').trim().split(/\s+/).filter(Boolean).length
}

function commonPrefixLength(a, b) {
  const len = Math.min(a.length, b.length)
  let i = 0
  while (i < len && a[i] === b[i]) i++
  return i
}

function extractRootVariants(rawRoot) {
  return String(rawRoot || '')
    .split(/[,/]/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const noNum = part.replace(/\d+$/, '')
      const isPrefix = !noNum.startsWith('-') && noNum.endsWith('-')
      const isSuffix = noNum.startsWith('-') && !noNum.endsWith('-')
      const cleaned = noNum.replace(/[^a-zA-Z]/g, '').toLowerCase()
      return { raw: part, cleaned, isPrefix, isSuffix }
    })
    .filter(v => v.cleaned.length > 0)
}

function sortIssues(issues) {
  return issues.sort((a, b) => (
    (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9)
    || (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9)
    || a.rule.localeCompare(b.rule, 'en')
    || a.word.localeCompare(b.word, 'en')
    || a.field.localeCompare(b.field, 'en')
    || a.evidence.localeCompare(b.evidence, 'en')
  ))
}

function isLegacyEcdictPhonetic(ipa) {
  return /['^ә:]/.test(String(ipa || '')) || /^\./.test(String(ipa || ''))
}

function findRootGluedTokens(rootKey, fText) {
  const hits = []
  const trimmed = String(fText || '')
  if (rootKey) {
    const keyRe = new RegExp(`${escapeRegex(rootKey)}[a-zA-Z]`)
    const m = trimmed.match(keyRe)
    if (m) hits.push(m[0])
  }
  const camelMatch = trimmed.match(/\b[a-z]+[A-Z][a-z]+\b/g) || []
  for (const tok of camelMatch) {
    // Allow standard mixed-case identifiers like "IndoEuropean"? Rare; still report carefully.
    hits.push(tok)
  }
  const punctRe = /[.,;:!?][A-Za-z]/g
  let pm
  while ((pm = punctRe.exec(trimmed)) !== null) {
    const window = trimmed.slice(Math.max(0, pm.index - 2), pm.index + 3).toLowerCase()
    if (ROOT_GLUE_FALSE_POSITIVES.has(window.slice(0, 4)) || ROOT_GLUE_FALSE_POSITIVES.has(window.slice(1, 5))) continue
    // Ignore abbreviations such as e.g., i.e., a.m., p.m.
    if (/^[a-z]\.[a-z]$/.test(trimmed.slice(Math.max(0, pm.index - 1), pm.index + 2).toLowerCase())) continue
    hits.push(trimmed.slice(Math.max(0, pm.index - 6), pm.index + 8))
  }
  return [...new Set(hits)]
}

/**
 * Audit readingBank entries and wordRoots entries.
 * @param {Array<object>} bank
 * @param {Array<object>} [roots]
 * @param {{ expectedAwlCount?: number | null }} [options]
 */
export function auditReadingBank(bank, roots = [], options = {}) {
  const entries = Array.isArray(bank) ? bank : []
  const rootItems = Array.isArray(roots) ? roots : []
  const expectedAwlCount = options.expectedAwlCount === undefined ? 570 : options.expectedAwlCount

  const issues = []
  const usOnlyIpaWords = []
  const heteronyms = []
  const push = (item) => issues.push({ id: '', ...item })

  // Index bank by lowercase headword for cross-entry checks (synonyms, duplicates).
  const bankMap = new Map()
  const headwordCounts = new Map()
  for (const entry of entries) {
    const key = String(entry?.w || '').trim().toLowerCase()
    headwordCounts.set(key, (headwordCounts.get(key) || 0) + 1)
    if (!bankMap.has(key)) bankMap.set(key, entry)
  }

  // Track duplicates across example sentences.
  const exampleMap = new Map()
  const awlEntries = []
  const awlSublistByStem = new Map()

  for (const entry of entries) {
    const rawWord = String(entry?.w ?? '')
    const word = rawWord.trim().toLowerCase()
    const posSet = entryPosSet(entry)

    // o. integrity
    if (rawWord !== rawWord.trim()) {
      push({ word, field: 'w', rule: 'integrity', severity: 'medium', status: 'confirmed', evidence: `leading/trailing whitespace in headword: ${JSON.stringify(rawWord)}`, suggestion: 'trim headword' })
    }
    if (/[A-Z]/.test(rawWord)) {
      push({ word, field: 'w', rule: 'integrity', severity: 'high', status: 'confirmed', evidence: `non-lowercase headword: ${JSON.stringify(rawWord)}`, suggestion: 'lowercase headword' })
    }
    if ((headwordCounts.get(word) || 0) > 1) {
      push({ word, field: 'w', rule: 'integrity', severity: 'high', status: 'confirmed', evidence: `duplicate headword (case-insensitive count=${headwordCounts.get(word)})`, suggestion: 'deduplicate headword entries' })
    }
    for (const field of ['zh', 'ipa', 'ipaUs']) {
      const val = entry?.[field]
      if (typeof val === 'string' && val !== val.trim()) {
        push({ word, field, rule: 'integrity', severity: 'medium', status: 'confirmed', evidence: `leading/trailing whitespace in ${field}: ${JSON.stringify(val.slice(0, 60))}`, suggestion: `trim ${field}` })
      }
    }
    if (!entry?.zh || !String(entry.zh).trim()) {
      push({ word, field: 'zh', rule: 'integrity', severity: 'medium', status: 'confirmed', evidence: 'empty zh definition', suggestion: 'fill Chinese gloss' })
    }
    if (!Array.isArray(entry?.senses) || entry.senses.length === 0) {
      push({ word, field: 'senses', rule: 'integrity', severity: 'medium', status: 'confirmed', evidence: 'empty senses array', suggestion: 'populate at least one sense' })
    }
    if (!Array.isArray(entry?.ex) || entry.ex.length === 0) {
      push({ word, field: 'ex', rule: 'integrity', severity: 'low', status: 'confirmed', evidence: 'missing example sentences', suggestion: 'add example sentence' })
    }

    const textChecks = [
      ['w', entry?.w],
      ['zh', entry?.zh],
      ['tip', entry?.tip],
      ...((entry?.senses || []).flatMap((s, i) => [[`senses[${i}].z`, s?.z], [`senses[${i}].e`, s?.e]])),
      ...((entry?.ex || []).flatMap((x, i) => [[`ex[${i}].e`, x?.e], [`ex[${i}].z`, x?.z]])),
      ...((entry?.col || []).flatMap((c, i) => [[`col[${i}].p`, c?.p], [`col[${i}].z`, c?.z]])),
    ]
    for (const [field, val] of textChecks) {
      if (typeof val !== 'string' || !val) continue
      if (HTML_ENTITY_RE.test(val) || ANGLE_BRACKET_RE.test(val)) {
        push({ word, field, rule: 'integrity', severity: 'medium', status: 'confirmed', evidence: `HTML entity or angle bracket in ${field}: ${JSON.stringify(val.slice(0, 100))}`, suggestion: 'decode HTML entities or remove raw markup brackets' })
      }
      if (field === 'zh' && INFLECTED_LEAK_RE.test(val)) {
        push({ word, field, rule: 'integrity', severity: 'medium', status: 'confirmed', evidence: `inflected-form description leaked into zh: ${JSON.stringify(val.slice(0, 100))}`, suggestion: 'verify whether entry is an inflected form that should be excluded or cleaned' })
      }
    }

    // a. ipa-accent-unlabeled-us
    if (!entry?.atlas && entry?.ipa && !entry?.ipaUs) {
      usOnlyIpaWords.push(word)
      const legacy = isLegacyEcdictPhonetic(entry.ipa)
      push({
        word,
        field: 'ipa',
        rule: 'ipa-accent-unlabeled-us',
        severity: 'medium',
        status: 'confirmed',
        evidence: legacy
          ? `non-atlas entry with single ipa and no ipaUs: ${JSON.stringify(entry.ipa)} (looks like ECDICT legacy fallback phonetic rather than ipa-dict en_US)`
          : `non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: ${JSON.stringify(entry.ipa)}`,
        suggestion: legacy ? 'replace with ipa-dict en_US or mark accent clearly' : 'label as US IPA in UI or store under ipaUs',
      })
    }

    // b. ipa-accent-mixed & c. ipa-format-suspect & ipa-ascii-g
    for (const field of ['ipa', 'ipaUs']) {
      if (!(field in (entry || {})) || entry[field] === undefined) continue
      const ipa = entry[field]
      if (typeof ipa !== 'string' || !ipa.trim()) {
        push({ word, field, rule: 'ipa-format-suspect', severity: 'high', status: 'confirmed', evidence: `empty or whitespace ${field}`, suggestion: `populate valid ${field} or remove empty key` })
        continue
      }
      const trimmedIpa = ipa.trim()
      const ukMatches = [...new Set(trimmedIpa.match(UK_ONLY_IPA_RE) || [])]
      const usMatches = [...new Set(trimmedIpa.match(US_ONLY_IPA_RE) || [])]
      if (ukMatches.length > 0 && usMatches.length > 0) {
        push({ word, field, rule: 'ipa-accent-mixed', severity: 'high', status: 'confirmed', evidence: `${field}=${JSON.stringify(trimmedIpa)} mixes UK (${ukMatches.join(',')}) and US (${usMatches.join(',')}) symbols`, suggestion: 'separate UK and US transcriptions cleanly' })
      }
      if (trimmedIpa.includes('/')) {
        push({ word, field, rule: 'ipa-format-suspect', severity: 'medium', status: 'confirmed', evidence: `stray slash inside ${field}: ${JSON.stringify(trimmedIpa)}`, suggestion: 'split multiple pronunciations into structured POS-tagged fields and strip slashes' })
      }
      const nonIpaRaw = [...new Set(trimmedIpa.match(NON_IPA_BAD_CHAR_RE) || [])]
      const nonIpaHard = nonIpaRaw.filter(ch => ch !== '/' && ch !== '\u032c')
      const hasCaronBelow = COMBINING_CARON_RE.test(trimmedIpa)
      COMBINING_CARON_RE.lastIndex = 0
      if (nonIpaHard.length > 0) {
        const codes = nonIpaHard.map(ch => `${ch}(U+${ch.codePointAt(0).toString(16).toUpperCase()})`).join(' ')
        const severe = nonIpaHard.some(ch => /['^ә:]/.test(ch))
        push({ word, field, rule: 'ipa-format-suspect', severity: severe ? 'high' : 'medium', status: 'confirmed', evidence: `unexpected non-IPA char(s) in ${field}=${JSON.stringify(trimmedIpa)}: ${codes}`, suggestion: 'normalize to standard Unicode IPA symbols (e.g. ˈ, ː, ə, ɡ)' })
      } else if (hasCaronBelow) {
        push({ word, field, rule: 'ipa-format-suspect', severity: 'low', status: 'needs-review', evidence: `combining caron below (U+032C voiced flap diacritic) in ${field}=${JSON.stringify(trimmedIpa)}`, suggestion: 'confirm renderer displays U+032C cleanly or normalize to ɾ' })
      }
      if (trimmedIpa.includes('g')) {
        push({ word, field, rule: 'ipa-ascii-g', severity: 'low', status: 'confirmed', evidence: `ASCII 'g' (U+0067) used instead of IPA 'ɡ' (U+0261) in ${field}=${JSON.stringify(trimmedIpa)}`, suggestion: 'replace ASCII g with U+0261 ɡ' })
      }
      const nuclei = countVowelNuclei(trimmedIpa)
      const hasPrimaryStress = trimmedIpa.includes('ˈ') || trimmedIpa.includes("'")
      if (!hasPrimaryStress && !hasDualIpa(trimmedIpa) && (nuclei >= 3 || (word.length >= 8 && nuclei >= 2))) {
        push({ word, field, rule: 'ipa-format-suspect', severity: 'medium', status: 'needs-review', evidence: `missing primary stress mark ˈ on multi-syllable word (nuclei=${nuclei}, len=${word.length}): ${field}=${JSON.stringify(trimmedIpa)}`, suggestion: 'verify and add primary stress mark ˈ' })
      }
    }

    // d. heteronym-single-ipa
    if (HETERONYM_WORDS.has(word)) {
      const dual = hasDualIpa(entry?.ipa)
        || Boolean(entry?.ipaUs && hasDualIpa(entry.ipaUs))
        || (Array.isArray(entry?.ipaVariants) && entry.ipaVariants.length > 1)
        || (Array.isArray(entry?.ipaUsVariants) && entry.ipaUsVariants.length > 1)
      const firstEx = entry?.ex?.[0]?.e || ''
      const examplePosHint = firstEx ? detectExamplePosHint(word, firstEx) : ''
      const multiPos = posSet.size >= 2
      heteronyms.push({
        word,
        posList: [...posSet].sort(),
        ipa: entry?.ipa || '',
        ipaUs: entry?.ipaUs || '',
        hasDualIpaInString: dual,
        flaggedSingleIpa: multiPos && !dual,
        examplePosHint,
      })
      if (multiPos && !dual) {
        push({
          word,
          field: 'ipa',
          rule: 'heteronym-single-ipa',
          severity: 'medium',
          status: 'needs-review',
          evidence: `heteronym has multiple POS [${[...posSet].sort().join(', ')}] but only one ipa=${JSON.stringify(entry?.ipa || '')}${examplePosHint ? `; ex[0] hint=${examplePosHint}` : ''}`,
          suggestion: 'store POS-specific IPA pronunciations (e.g. noun vs verb stress)',
        })
      }
    }

    // e. example-missing-headword, f. example-length, g. example-tatoeba-informal, h. example-duplicate
    const examples = Array.isArray(entry?.ex) ? entry.ex : []
    for (let i = 0; i < examples.length; i++) {
      const text = String(examples[i]?.e || '')
      if (!text.trim()) {
        push({ word, field: `ex[${i}].e`, rule: 'integrity', severity: 'low', status: 'confirmed', evidence: 'empty example sentence text', suggestion: 'remove or populate example sentence' })
        continue
      }
      if (!exampleContainsHeadword(entry, text)) {
        push({ word, field: `ex[${i}].e`, rule: 'example-missing-headword', severity: 'medium', status: 'confirmed', evidence: `headword "${word}" (or inflections) not found in example: ${JSON.stringify(text.slice(0, 140))}`, suggestion: 'verify example matches headword or add missing irregular form' })
      }
      const wc = countWords(text)
      if (wc < 5 || wc > 35) {
        push({ word, field: `ex[${i}].e`, rule: 'example-length', severity: 'low', status: 'confirmed', evidence: `example length=${wc} words (outside 5..35): ${JSON.stringify(text.slice(0, 140))}`, suggestion: wc < 5 ? 'replace with fuller context sentence' : 'shorten sentence for readability' })
      }
      if (entry?.tat) {
        const flags = []
        if (INFORMAL_CONTRACTIONS_RE.test(text)) flags.push('contraction')
        if (/[!?]/.test(text)) flags.push('exclamation/question')
        if (DIALOGUE_QUOTE_RE.test(text)) flags.push('quote/dialogue')
        if (INFORMAL_BANTER_RE.test(text)) flags.push('1st/2nd-person-or-name')
        if (INFORMAL_SLANG_RE.test(text)) flags.push('informal-slang')
        if (flags.length > 0) {
          push({ word, field: `ex[${i}].e`, rule: 'example-tatoeba-informal', severity: 'low', status: 'needs-review', evidence: `Tatoeba example flags [${flags.join(', ')}]: ${JSON.stringify(text.slice(0, 140))}`, suggestion: 'review suitability for IELTS academic reading context' })
        }
      }
      const norm = normalizeSentence(text)
      if (norm) {
        const list = exampleMap.get(norm) || []
        if (!list.some(item => item.word === word)) list.push({ word, field: `ex[${i}].e`, raw: text })
        exampleMap.set(norm, list)
      }
    }

    // i. synonym-sense-mismatch
    const entryCjk = new Set()
    for (const sense of entry?.senses || []) {
      for (const ch of extractCjkSet(sense?.z)) entryCjk.add(ch)
    }
    if (!entryCjk.size) {
      for (const ch of extractCjkSet(entry?.zh)) entryCjk.add(ch)
    }
    for (const synRaw of entry?.syn || []) {
      const syn = String(synRaw || '').trim()
      if (!syn) continue
      if (/\s/.test(syn)) {
        push({ word, field: 'syn', rule: 'synonym-sense-mismatch', severity: 'low', status: 'needs-review', evidence: `multi-word synonym "${syn}"`, suggestion: 'prefer single-word synonyms or move phrase to collocations' })
        continue
      }
      const synEntry = bankMap.get(syn.toLowerCase())
      if (!synEntry) continue
      const synCjk = new Set()
      for (const sense of synEntry?.senses || []) {
        for (const ch of extractCjkSet(sense?.z)) synCjk.add(ch)
      }
      if (!synCjk.size) {
        for (const ch of extractCjkSet(synEntry?.zh)) synCjk.add(ch)
      }
      const synPos = entryPosSet(synEntry)
      const reasons = []
      if (entryCjk.size > 0 && synCjk.size > 0 && !setsOverlap(entryCjk, synCjk)) {
        reasons.push('zero CJK gloss overlap')
      }
      if (posSet.size > 0 && synPos.size > 0 && !setsOverlap(posSet, synPos)) {
        reasons.push(`no POS overlap ([${[...posSet].join(',')}] vs [${[...synPos].join(',')}])`)
      }
      const synRank = minPositiveRank(synEntry)
      if (synRank !== null && synRank > 25000) {
        reasons.push(`rare synonym rank=${synRank}`)
      }
      if (reasons.length > 0) {
        push({ word, field: 'syn', rule: 'synonym-sense-mismatch', severity: reasons.includes('zero CJK gloss overlap') ? 'medium' : 'low', status: 'needs-review', evidence: `syn="${syn}": ${reasons.join('; ')} (head="${String(entry?.zh || '').slice(0, 40)}" vs syn="${String(synEntry?.zh || '').slice(0, 40)}")`, suggestion: 'verify synonym aligns with target reading sense' })
      }
    }

    // k. collect AWL entries
    if (entry?.awl !== undefined && entry?.awl !== null) {
      awlEntries.push(entry)
      const sublist = entry.awl
      if (!Number.isInteger(sublist) || sublist < 1 || sublist > 10) {
        push({ word, field: 'awl', rule: 'awl-consistency', severity: 'high', status: 'confirmed', evidence: `invalid AWL sublist value: ${JSON.stringify(sublist)} (expected integer 1..10)`, suggestion: 'fix AWL sublist number' })
      } else {
        const stem = word.length > 5 ? word.slice(0, 5) : word
        const existing = awlSublistByStem.get(stem)
        if (existing && existing.sublist !== sublist && existing.word !== word && (existing.word.startsWith(word) || word.startsWith(existing.word))) {
          push({ word, field: 'awl', rule: 'awl-consistency', severity: 'low', status: 'needs-review', evidence: `potential duplicate/shared AWL stem across sublists: "${word}" (sublist ${sublist}) vs "${existing.word}" (sublist ${existing.sublist})`, suggestion: 'confirm headwords belong to distinct Coxhead AWL families' })
        } else if (!existing) {
          awlSublistByStem.set(stem, { word, sublist })
        }
      }
      for (const famRaw of entry?.fam || []) {
        const famWord = String(famRaw || '').replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase()
        if (!famWord || !/^[a-z]/.test(famWord)) continue
        const candidates = [famWord]
        const stripped = famWord.replace(AWL_DERIV_PREFIX_RE, '')
        if (stripped && stripped !== famWord) candidates.push(stripped)
        if (famWord.includes('-')) candidates.push(...famWord.split('-').filter(Boolean))
        let bestPrefix = 0
        for (const cand of candidates) {
          const pLen = commonPrefixLength(word, cand)
          if (pLen > bestPrefix) bestPrefix = pLen
        }
        const minExpected = Math.min(3, word.length, famWord.length)
        if (bestPrefix < minExpected) {
          push({ word, field: 'fam', rule: 'awl-consistency', severity: 'low', status: 'needs-review', evidence: `AWL fam item "${famWord}" shares only ${bestPrefix}-char prefix with "${word}"`, suggestion: 'verify morphological family relation' })
        }
      }
    }

    // l. source-zh-conflict
    if (entry?.zh && Array.isArray(entry?.senses) && entry.senses.length > 0) {
      const zhChars = extractAnyCjkSet(entry.zh)
      const senseChars = extractAnyCjkSet(entry.senses.map(s => s?.z || '').join(''))
      if (zhChars.size > 0 && senseChars.size > 0 && !setsOverlap(zhChars, senseChars)) {
        push({ word, field: 'zh', rule: 'source-zh-conflict', severity: 'high', status: 'confirmed', evidence: `zh has zero CJK overlap with senses[].z (zh=${JSON.stringify(String(entry.zh).slice(0, 60))}, senses=${JSON.stringify(entry.senses.map(s => s?.z || '').join(' | ').slice(0, 60))})`, suggestion: 'reconcile top-level zh with senses array' })
      }
      const seenSenseZ = new Set()
      for (let i = 0; i < entry.senses.length; i++) {
        const sz = String(entry.senses[i]?.z || '').trim()
        if (!sz) continue
        if (seenSenseZ.has(sz)) {
          push({ word, field: `senses[${i}].z`, rule: 'source-zh-conflict', severity: 'low', status: 'confirmed', evidence: `duplicate Chinese gloss across senses: ${JSON.stringify(sz.slice(0, 60))}`, suggestion: 'merge or distinguish repeated senses' })
        }
        seenSenseZ.add(sz)
      }
      if (entry.senses.length >= 2) {
        const byPos = new Map()
        for (const sense of entry.senses) {
          const p = normalizePos(sense?.p)
          const zSet = extractCjkSet(sense?.z)
          if (!p || !zSet.size) continue
          const list = byPos.get(p) || []
          list.push({ z: sense.z, set: zSet })
          byPos.set(p, list)
        }
        for (const [p, list] of byPos.entries()) {
          if (list.length < 2) continue
          let anyOverlap = false
          for (let i = 0; i < list.length && !anyOverlap; i++) {
            for (let j = i + 1; j < list.length; j++) {
              if (setsOverlap(list[i].set, list[j].set)) { anyOverlap = true; break }
            }
          }
          if (!anyOverlap) {
            push({ word, field: 'senses', rule: 'source-zh-conflict', severity: 'low', status: 'needs-review', evidence: `same-POS (${p}.) senses share zero CJK chars: ${JSON.stringify(list.map(x => x.z).join(' | ').slice(0, 100))}`, suggestion: 'confirm distinct polysemy/homonymy rather than misaligned source gloss' })
          }
        }
      }
    }

    // m. pos-forms-conflict
    const parsedForms = parseForms(entry?.forms)
    if (parsedForms.has('0')) {
      const isPluralRef = (parsedForms.get('1') || []).includes('s')
      const baseRefs = (parsedForms.get('0') || []).map(v => v.toLowerCase())
      const diffBase = baseRefs.some(b => b !== word)
      if (diffBase) {
        push({ word, field: 'forms', rule: 'pos-forms-conflict', severity: isPluralRef ? 'medium' : 'low', status: 'needs-review', evidence: `forms references base lemma "0:${baseRefs.join(',')}" (${entry.forms})${isPluralRef ? ' with plural marker 1:s' : ''} — may be inflected/derived form`, suggestion: 'verify whether entry should stay as standalone headword or be merged under its lemma' })
      }
    }
    if (parsedForms.size > 0 && posSet.size > 0) {
      const hasVerbForms = ['p', 'd', 'i', '3'].some(k => parsedForms.has(k))
      if (posSet.has('n') && !posSet.has('v') && hasVerbForms) {
        push({ word, field: 'forms', rule: 'pos-forms-conflict', severity: 'low', status: 'needs-review', evidence: `noun-only senses [${[...posSet].join(',')}] carry verb forms (${entry.forms})`, suggestion: 'check whether verb sense is missing from senses[] (conversion ambiguity)' })
      } else if (posSet.has('v') && !posSet.has('n') && parsedForms.has('s') && !hasVerbForms) {
        push({ word, field: 'forms', rule: 'pos-forms-conflict', severity: 'low', status: 'needs-review', evidence: `verb-only senses [${[...posSet].join(',')}] carry only plural s-form (${entry.forms})`, suggestion: 'check whether noun sense is missing from senses[]' })
      }
    }

    // n. cefr-frequency-mismatch
    const cefr = String(entry?.cefr || '').toUpperCase()
    const rank = minPositiveRank(entry)
    if (rank !== null) {
      if ((cefr === 'A1' || cefr === 'A2') && rank > 20000) {
        push({ word, field: 'cefr', rule: 'cefr-frequency-mismatch', severity: 'low', status: 'needs-review', evidence: `CEFR ${cefr} but min(bnc,frq)=${rank} (> 20000)`, suggestion: 'review CEFR level or frequency rank' })
      } else if (cefr === 'C2' && rank < 1000) {
        push({ word, field: 'cefr', rule: 'cefr-frequency-mismatch', severity: 'low', status: 'needs-review', evidence: `CEFR C2 but min(bnc,frq)=${rank} (< 1000)`, suggestion: 'review CEFR level or whether C2 applies only to a rare secondary sense' })
      }
    }
  }

  // h. example-duplicate
  for (const [, list] of exampleMap.entries()) {
    if (list.length <= 1) continue
    const words = list.map(item => item.word).sort()
    for (const item of list) {
      push({ word: item.word, field: item.field, rule: 'example-duplicate', severity: 'medium', status: 'confirmed', evidence: `duplicate example reused across ${words.length} words [${words.join(', ')}]: ${JSON.stringify(item.raw.slice(0, 120))}`, suggestion: 'replace duplicated sentence with word-specific example' })
    }
  }

  // k. AWL total count check
  if (expectedAwlCount !== null && awlEntries.length !== expectedAwlCount) {
    push({ word: '*', field: 'awl', rule: 'awl-consistency', severity: 'high', status: 'confirmed', evidence: `AWL entry count=${awlEntries.length}, expected ${expectedAwlCount}`, suggestion: 'check AWL source import completeness' })
  }

  // j. root-coincidence-suspect & root formatting defects
  for (const item of rootItems) {
    const rootKey = String(item?.r || '')
    const m = String(item?.m ?? '')
    const f = typeof item?.f === 'string' ? item.f : ''

    if (!m.trim()) {
      push({ word: rootKey, field: 'm', rule: 'root-coincidence-suspect', severity: 'medium', status: 'confirmed', evidence: `missing or empty root meaning in wordRoots.json for "${rootKey}"`, suggestion: 'fill root meaning' })
    }
    if (/[\r\n]/.test(m)) {
      push({ word: rootKey, field: 'm', rule: 'root-coincidence-suspect', severity: 'low', status: 'confirmed', evidence: `raw line break (\\r/\\n) in root meaning: ${JSON.stringify(m.slice(0, 80))}`, suggestion: 'trim/normalize whitespace' })
    }
    if (f) {
      if (/[\r\n]/.test(f)) {
        push({ word: rootKey, field: 'f', rule: 'root-coincidence-suspect', severity: 'low', status: 'confirmed', evidence: `raw line break (\\r/\\n) in root function note: ${JSON.stringify(f.slice(-30))}`, suggestion: 'strip trailing CR/LF in build-reading-bank.mjs' })
      }
      const glued = findRootGluedTokens(rootKey, f)
      if (glued.length > 0) {
        push({ word: rootKey, field: 'f', rule: 'root-coincidence-suspect', severity: 'medium', status: 'confirmed', evidence: `missing space / glued text in root function note: [${glued.slice(0, 4).join(', ')}]`, suggestion: 'normalize missing spaces from ECDICT wordroot.txt source HTML extraction' })
      }
      if (f.length >= 220) {
        const endsMidWord = /[a-zA-Z-]$/.test(f)
        push({ word: rootKey, field: 'f', rule: 'root-coincidence-suspect', severity: 'medium', status: 'confirmed', evidence: `root function note truncated at ${f.length} chars${endsMidWord ? ' (ends mid-word)' : ''}: ${JSON.stringify('...' + f.slice(-35))}`, suggestion: 'truncate at sentence boundary or raise 220-char limit in build-reading-bank.mjs' })
      }
    }

    const variants = extractRootVariants(rootKey).filter(v => v.cleaned.length > 0 && v.cleaned.length <= 3)
    if (variants.length > 0) {
      const checked = new Set()
      const candidates = [
        ...(item?.h || []).map(w => ({ w: String(w), source: 'h' })),
        ...(item?.ex || []).map(w => ({ w: String(w), source: 'ex' })),
      ]
      for (const { w, source } of candidates) {
        const lw = w.trim().toLowerCase()
        if (!lw || checked.has(lw)) continue
        checked.add(lw)
        for (const v of variants) {
          const idx = lw.indexOf(v.cleaned)
          if (idx < 0) continue
          const before = lw.slice(0, idx)
          const after = lw.slice(idx + v.cleaned.length)
          const isMidWord = idx > 0 && idx + v.cleaned.length < lw.length
          const isShortResidual = (v.isPrefix && after.length > 0 && after.length <= 2)
            || (v.isSuffix && before.length > 0 && before.length <= 2)
          const oddFragment = (v.isPrefix && before.length > 0 && !COMMON_AFFIX_FRAGMENTS.has(before))
            || (v.isSuffix && after.length > 0 && !COMMON_AFFIX_FRAGMENTS.has(after))
            || (isMidWord && !COMMON_AFFIX_FRAGMENTS.has(before) && !COMMON_AFFIX_FRAGMENTS.has(after))
          if (isMidWord || isShortResidual || oddFragment) {
            const tags = []
            if (isMidWord) tags.push('mid-word')
            if (isShortResidual) tags.push('short-residual')
            if (oddFragment) tags.push('non-affix-fragment')
            push({
              word: `${rootKey} -> ${lw}`,
              field: source,
              rule: 'root-coincidence-suspect',
              severity: 'low',
              status: 'needs-review',
              evidence: `short root "${v.raw}" (len=${v.cleaned.length}) matched inside "${lw}" [${tags.join(', ')}] leaving "${before}" | "${after}"`,
              suggestion: 'confirm etymological relation (not coincidental substring)',
            })
            break
          }
        }
      }
    }
  }

  sortIssues(issues)
  for (let i = 0; i < issues.length; i++) {
    issues[i].id = `${issues[i].rule}:${String(i + 1).padStart(5, '0')}`
  }

  usOnlyIpaWords.sort((a, b) => a.localeCompare(b, 'en'))
  heteronyms.sort((a, b) => a.word.localeCompare(b.word, 'en'))

  const byRule = {}
  const bySeverity = { high: 0, medium: 0, low: 0 }
  const byStatus = { confirmed: 0, 'needs-review': 0 }
  for (const issue of issues) {
    bySeverity[issue.severity] = (bySeverity[issue.severity] || 0) + 1
    byStatus[issue.status] = (byStatus[issue.status] || 0) + 1
    if (!byRule[issue.rule]) {
      byRule[issue.rule] = { total: 0, confirmed: 0, 'needs-review': 0, high: 0, medium: 0, low: 0 }
    }
    byRule[issue.rule].total++
    byRule[issue.rule][issue.status]++
    byRule[issue.rule][issue.severity]++
  }

  const summary = {
    totalEntries: entries.length,
    totalRoots: rootItems.length,
    totalIssues: issues.length,
    usOnlyIpaCount: usOnlyIpaWords.length,
    heteronymInBankCount: heteronyms.length,
    heteronymSingleIpaFlaggedCount: heteronyms.filter(h => h.flaggedSingleIpa).length,
    heteronymDualIpaInStringCount: heteronyms.filter(h => h.hasDualIpaInString).length,
    awlCount: awlEntries.length,
    bySeverity,
    byStatus,
    byRule,
  }

  return { summary, issues, heteronyms, usOnlyIpaWords }
}
