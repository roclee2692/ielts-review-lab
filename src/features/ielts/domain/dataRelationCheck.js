// Structured numeric-relation verification for IELTS Task 1 trend & compare drills.
//
// Core rule: co-occurrence of numbers and keywords is NEVER enough to pass.
// Every constraint is derived from the item's raw source data (`dataSpec`),
// independently of `reference`. When a claim cannot be parsed reliably, this
// module returns `uncertain: true` so the caller downgrades the verdict to
// `needs-review` rather than silently marking the item passed or clearing weak.

const NUMBER_REPLACEMENTS = [
  [/\ba\s+quarter\b|\bone\s+quarter\b/gi, '25%'],
  [/\bthree\s+quarters\b/gi, '75%'],
  [/\bhalf\b/gi, '50%'],
  [/\bseventy[- ]five\s+percent\b/gi, '75%'],
  [/\bseventy\s+percent\b/gi, '70%'],
  [/\bsixty[- ]five\s+percent\b/gi, '65%'],
  [/\bsixty\s+percent\b/gi, '60%'],
  [/\bfifty[- ]five\s+percent\b/gi, '55%'],
  [/\bfifty\s+percent\b/gi, '50%'],
  [/\bforty[- ]five\s+percent\b/gi, '45%'],
  [/\bforty\s+percent\b/gi, '40%'],
  [/\bthirty[- ]five\s+percent\b/gi, '35%'],
  [/\bthirty\s+percent\b/gi, '30%'],
  [/\btwenty[- ]five\s+percent\b/gi, '25%'],
  [/\btwenty\s+percent\b/gi, '20%'],
  [/\bfifteen\s+percent\b/gi, '15%'],
  [/\btwelve\s+percent\b/gi, '12%'],
  [/\bfive\s+percent\b/gi, '5%'],
  [/\beighty\s+percent\b/gi, '80%'],
  [/\bninety\s+percent\b/gi, '90%'],
  [/\bone\s+hundred\s+percent\b/gi, '100%'],
  [/\btwo\s+hundred\s+percent\b/gi, '200%'],
  [/\bthree\s+hundred\s+percent\b/gi, '300%'],
  [/\bfour\s+hundred\s+percent\b/gi, '400%'],
  [/\bfive\s+percentage\s+points?\b/gi, '5 pp'],
  [/\bten\s+percentage\s+points?\b/gi, '10 pp'],
  [/\bfifteen\s+percentage\s+points?\b/gi, '15 pp'],
  [/\btwenty[- ]five\s+percentage\s+points?\b/gi, '25 pp'],
  [/\btwenty\s+percentage\s+points?\b/gi, '20 pp'],
  [/\bthirty[- ]five\s+percentage\s+points?\b/gi, '35 pp'],
  [/\bthirty\s+percentage\s+points?\b/gi, '30 pp'],
  [/\bforty[- ]five\s+percentage\s+points?\b/gi, '45 pp'],
  [/\bforty\s+percentage\s+points?\b/gi, '40 pp'],
  [/\bfifty\s+percentage\s+points?\b/gi, '50 pp'],
  [/\bsixty\s+percentage\s+points?\b/gi, '60 pp'],
  [/\bseventy\s+percentage\s+points?\b/gi, '70 pp'],
  [/\beighty\s+percentage\s+points?\b/gi, '80 pp'],
  [/\bninety\s+percentage\s+points?\b/gi, '90 pp'],
  [/\b(\d+(?:\.\d+)?)\s*(?:percent|per\s+cent)\b(?!\s+points?)/gi, '$1%'],
  [/\b(\d+(?:\.\d+)?)\s*(?:percentage\s+points?|percent\s+points?|pp)\b/gi, '$1 pp'],
  [/\b(\d+(?:\.\d+)?)\s*(?:bn|billion)\b/gi, '$1 billion'],
  [/\b(\d+(?:\.\d+)?)\s*(?:m|million)\b(?![a-z])/gi, '$1 million'],
  [/\b(\d+(?:\.\d+)?)\s*(?:kg|kilograms?|kilos?)\b/gi, '$1 kg'],
  [/\b(\d+(?:\.\d+)?)\s*(?:hrs?|hours?)\b/gi, '$1 hour'],
  // Normalize common English word-numbers and symbolic multipliers (`4x`, `4×`, `fourfold`, `four times`) uniformly.
  [/\btwo[- ]?fold\b/gi, '2-fold'],
  [/\bthree[- ]?fold\b/gi, '3-fold'],
  [/\bfour[- ]?fold\b/gi, '4-fold'],
  [/\bfive[- ]?fold\b/gi, '5-fold'],
  [/\bsix[- ]?fold\b/gi, '6-fold'],
  [/\bseven[- ]?fold\b/gi, '7-fold'],
  [/\beight[- ]?fold\b/gi, '8-fold'],
  [/\bnine[- ]?fold\b/gi, '9-fold'],
  [/\bten[- ]?fold\b/gi, '10-fold'],
  [/\beleven[- ]?fold\b/gi, '11-fold'],
  [/\btwelve[- ]?fold\b/gi, '12-fold'],
  [/\bquadrupl(?:e|ed|es|ing)\b/gi, '4-fold'],
  [/\bquintupl(?:e|ed|es|ing)\b/gi, '5-fold'],
  [/\bsextupl(?:e|ed|es|ing)\b/gi, '6-fold'],
  [/\btwo\s+times\b/gi, '2 times'],
  [/\bthree\s+times\b/gi, '3 times'],
  [/\bfour\s+times\b/gi, '4 times'],
  [/\bfive\s+times\b/gi, '5 times'],
  [/\bsix\s+times\b/gi, '6 times'],
  [/\bseven\s+times\b/gi, '7 times'],
  [/\beight\s+times\b/gi, '8 times'],
  [/\bnine\s+times\b/gi, '9 times'],
  [/\bten\s+times\b/gi, '10 times'],
  [/\beleven\s+times\b/gi, '11 times'],
  [/\btwelve\s+times\b/gi, '12 times'],
  [/\b(\d+(?:\.\d+)?)\s*[x×](?![a-z0-9])/gi, '$1-fold'],
]

export function normalizeNumericText(text) {
  let out = String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
  for (const [re, rep] of NUMBER_REPLACEMENTS) out = out.replace(re, rep)
  return out
}

const UP_RE = /\b(?:rose|rise|risen|rising|rises|increas(?:e|es|ed|ing)|grew|grow|grows|growing|growth|climb(?:s|ed|ing)?|surg(?:e|es|ed|ing)|jump(?:s|ed|ing)?|recover(?:s|ed|ing)?|rebound(?:s|ed|ing)?)\b/i
const DOWN_RE = /\b(?:fell|fall|falls|falling|declin(?:e|es|ed|ing)|drop(?:s|ped|ping)?|decreas(?:e|es|ed|ing)|plung(?:e|es|ed|ing)|slump(?:s|ed|ing)?|dip(?:s|ped|ping)?|halv(?:e|es|ed|ing)|shrink|shrank)\b/i
const FLAT_RE = /\b(?:level(?:l)?ed\s+off|plateau(?:s|ed|ing)?|remain(?:s|ed)?\s+(?:stable|unchanged|steady|constant|flat)|stay(?:s|ed)?\s+(?:at|stable|unchanged|the\s+same))\b/i
const MAX_RE = /\b(?:largest|highest|biggest|greatest|most\s+common|most\s+popular|top|peak(?:ed|s)?\s+at)\b/i
const MIN_RE = /\b(?:smallest|lowest|least|fewest)\b/i
const YEAR_RE = /\b(19\d{2}|20\d{2})\b/g

// Split on sentence boundaries (never on decimal points like 1.5 or 8.5!) and contrast/relative markers.
const CLAUSE_SPLIT_RE = /(?<!\d)\.(?!\d)|[;!?]+|\b(?:whereas|while|compared\s+(?:with|to)|in\s+contrast|after\s+which|before\s+(?:rising|falling|dropping|declining|increasing|climbing|recovering|growing|levelling|leveling))\b|\band\s+(?=in\s+\d{4}\b)|,\s*(?=(?:followed\s+by|which\s+|who\s+|and\s+(?:then\s+)?(?:the|other|gas|coal|renewable|rural|urban|girls?|boys?|product|country|city|it|that)\b))/gi

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function aliasMatches(text, aliases = []) {
  return aliases.some(alias => {
    const clean = String(alias || '').toLowerCase().trim()
    if (!clean) return false
    const pattern = new RegExp(`\\b${escapeRegExp(clean).replace(/\s+/g, '\\s+')}\\b`, 'i')
    return pattern.test(text)
  })
}

function aliasPosition(text, aliases = []) {
  let best = -1
  for (const alias of aliases) {
    const clean = String(alias || '').toLowerCase().trim()
    if (!clean) continue
    const match = new RegExp(`\\b${escapeRegExp(clean).replace(/\s+/g, '\\s+')}\\b`, 'i').exec(text)
    if (match && (best === -1 || match.index < best)) best = match.index
  }
  return best
}

function extractValues(segment, expectedUnit = '') {
  const out = []
  const re = /\b(\d+(?:\.\d+)?)\s*(%|pp|billion|million|kg|hour)?(?![a-z0-9])/gi
  let m
  while ((m = re.exec(segment)) !== null) {
    const num = Number(m[1])
    const unit = (m[2] || '').toLowerCase()
    if (!unit && Number.isInteger(num) && num >= 1900 && num <= 2099) continue
    out.push({ raw: m[0].trim(), value: num, unit: unit || (expectedUnit === 'none' ? '' : ''), index: m.index, end: m.index + m[0].length })
  }
  return out
}

function extractYears(segment) {
  const years = []
  let m
  YEAR_RE.lastIndex = 0
  while ((m = YEAR_RE.exec(segment)) !== null) {
    years.push({ year: Number(m[1]), index: m.index, end: m.index + m[0].length })
  }
  return years
}

function closeTo(a, b, tol = 0.01) {
  return Math.abs(a - b) <= Math.max(tol, Math.abs(b) * 0.01)
}

function splitClauses(norm) {
  return norm.split(CLAUSE_SPLIT_RE).map(s => s.trim()).filter(Boolean)
}

/** Check direct ratio/multiple assertions in text ("A is more than twice B", "from X to Y, more than tripling"). */
function checkRatioClaims(norm, spec, issues, flags, details) {
  const unit = spec.unit || ''
  let checked = 0

  // Pattern 1: "<numA> ... [modifier] (twice|double|two times|triple|three times|threefold|half) ... <numB>"
  const pairRe = /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:%|billion|million|kg|hour)?(?:[^.;]|\.(?=\d)){0,35}?\b(more\s+than|over|above|almost|nearly|close\s+to|approximately|about|around|roughly|exactly|less\s+than|under)?\s*(twice|double|two\s+times|triple|three\s+times|threefold|half)(?:\s+(?:as\s+(?:much|many|high|large|long)\s+as|the\s+(?:figure|rate|share|amount|number)\s+(?:for|of)|that\s+of))?(?:[^.;]|\.(?=\d)){0,55}?(?<![\d.])(\d+(?:\.\d+)?)\s*(?:%|billion|million|kg|hour)?/gi
  let m
  while ((m = pairRe.exec(norm)) !== null) {
    const a = Number(m[1])
    const mod = (m[2] || '').replace(/\s+/g, ' ').trim()
    const mult = m[3].replace(/\s+/g, ' ').trim()
    const b = Number(m[4])
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) continue
    if ((a >= 1900 && a <= 2099) || (b >= 1900 && b <= 2099)) continue
    checked += 1
    const ratio = a / b
    const ok = verifyMultiplier(ratio, mod, mult)
    if (!ok) {
      flags.push('invalid-multiple')
      issues.push(`倍数关系错误：${a} 相对 ${b} 为 ${ratio.toFixed(2)}×，不符合“${[mod, mult].filter(Boolean).join(' ')}”`)
    } else {
      details.push(`倍数验证通过：${a}/${b} = ${ratio.toFixed(2)}×（${[mod, mult].filter(Boolean).join(' ')}）`)
    }
  }

  // Pattern 2: "from <numX> ... to <numY>, [modifier] (doubl*|tripl*)"
  const deltaMultRe = /\bfrom\s+(\d+(?:\.\d+)?)\s*(?:%|billion|million|kg|hour)?(?:\s+in\s+\d{4})?\s+to\s+(\d+(?:\.\d+)?)\s*(?:%|billion|million|kg|hour)?(?:[^.;]|\.(?=\d)){0,40}?\b(more\s+than|over|above|almost|nearly|approximately|about|around|roughly|less\s+than|under)?\s*(doubl(?:e|ed|ing)|tripl(?:e|ed|ing)|quadrupl(?:e|ed|ing)|halv(?:e|ed|ing))\b/gi
  while ((m = deltaMultRe.exec(norm)) !== null) {
    const x = Number(m[1])
    const y = Number(m[2])
    const mod = (m[3] || '').replace(/\s+/g, ' ').trim()
    const verb = m[4].toLowerCase()
    if (!Number.isFinite(x) || !Number.isFinite(y) || x === 0) continue
    const ratio = y / x
    const mult = verb.startsWith('doubl') ? 'twice' : verb.startsWith('tripl') ? 'triple' : verb.startsWith('quadrupl') ? 'quadruple' : 'half'
    checked += 1
    const ok = verifyMultiplier(ratio, mod, mult)
    if (!ok) {
      flags.push('invalid-multiple')
      issues.push(`变化倍数错误：从 ${x} 到 ${y} 为 ${ratio.toFixed(2)}×，不符合“${[mod, verb].filter(Boolean).join(' ')}”`)
    } else {
      details.push(`变化倍数验证通过：${x}→${y} = ${ratio.toFixed(2)}×`)
    }
  }

  // Pattern 3: Reverse phrasing "<entityA> ... [mod] (twice|double|triple) ... <entityB>" without inline numbers adjacent
  if (checked === 0 && spec.series?.length >= 2) {
    const revRe = /\b(more\s+than|over|almost|nearly|about|around|less\s+than|under)?\s*(twice|double|two\s+times|triple|three\s+times|half)\b/i
    const hit = revRe.exec(norm)
    if (hit) {
      const mod = (hit[1] || '').replace(/\s+/g, ' ').trim()
      const mult = hit[2].replace(/\s+/g, ' ').trim()
      // Match entities around the multiplier phrase.
      const before = norm.slice(0, hit.index)
      const after = norm.slice(hit.index + hit[0].length)
      const entityBefore = [...spec.series]
        .filter(s => aliasMatches(before, s.aliases))
        .sort((a, b) => aliasPosition(before.split('').reverse().join(''), a.aliases.map(x => x.split('').reverse().join(''))) - aliasPosition(before.split('').reverse().join(''), b.aliases.map(x => x.split('').reverse().join(''))))[0]
      const entityAfter = spec.series
        .filter(s => s !== entityBefore && aliasMatches(after, s.aliases))
        .sort((a, b) => aliasPosition(after, a.aliases) - aliasPosition(after, b.aliases))[0]
      if (entityBefore && entityAfter && entityBefore.points?.length === 1 && entityAfter.points?.length === 1) {
        const a = entityBefore.points[0].value
        const b = entityAfter.points[0].value
        if (b !== 0) {
          checked += 1
          const ratio = a / b
          if (!verifyMultiplier(ratio, mod, mult)) {
            flags.push('invalid-multiple')
            issues.push(`主体倍数错误：${entityBefore.entity}(${a}${unit}) 相对 ${entityAfter.entity}(${b}${unit}) 为 ${ratio.toFixed(2)}×，不符合“${[mod, mult].filter(Boolean).join(' ')}”`)
          }
        }
      }
    }
  }

  // Pattern 4 is now handled by the unified deterministic `checkDeltaClaims` validator below.
  return checked
}

const MOD_PATTERN = '(more\\s+than|over|above|almost|nearly|close\\s+to|approximately|about|around|roughly|exactly|less\\s+than|under|below)'

/** Single deterministic numeric-bound comparator shared by pp, relative %, ratio-%, and absolute diffs. */
export function verifyNumericBound(actual, stated, modifier = '', relTol = 0.02, absTol = 0.25) {
  if (!Number.isFinite(actual) || !Number.isFinite(stated)) return false
  const mod = String(modifier || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (mod === 'more than' || mod === 'over' || mod === 'above') return actual > stated + 1e-6
  if (mod === 'less than' || mod === 'under' || mod === 'below') return actual < stated - 1e-6
  if (mod === 'almost' || mod === 'nearly' || mod === 'close to') return actual >= stated * 0.85 && actual <= stated * 1.03
  if (mod === 'about' || mod === 'around' || mod === 'approximately' || mod === 'roughly') {
    return Math.abs(actual - stated) <= Math.max(absTol, Math.abs(stated) * 0.12)
  }
  return Math.abs(actual - stated) <= Math.max(absTol, Math.abs(stated) * relTol)
}

const OPPOSING_SUBJECT_PAIRS = [
  { label: '女性/男性', a: ['women', 'woman', 'female', 'females'], b: ['men', 'man', 'male', 'males'] },
  { label: '女生/男生', a: ['girls', 'girl'], b: ['boys', 'boy'] },
  { label: '进口/出口', a: ['import', 'imports', 'imported', 'importing'], b: ['export', 'exports', 'exported', 'exporting'] },
  { label: '城市/农村', a: ['urban', 'city', 'cities'], b: ['rural', 'countryside'] },
  { label: '支持/反对', a: ['support', 'supports', 'supported', 'supporting', 'supporters', 'proponents', 'in favour', 'in favor', 'agree', 'agrees'], b: ['oppose', 'opposes', 'opposed', 'opposing', 'opponents', 'against', 'disagree', 'disagrees'] },
]

/** Detect opposing-subject polarity swaps (e.g. Women -> Men, Imports -> Exports) against required spec/reference context. */
function checkSubjectConflicts(norm, spec, contextText, issues, flags, details) {
  const expectedNorm = normalizeNumericText(contextText || '')
  const objText = (spec.objects || []).flat().join(' ')
  const fullExpected = `${expectedNorm} ${objText}`.toLowerCase()
  if (!fullExpected.trim()) return 0
  let checked = 0
  for (const pair of OPPOSING_SUBJECT_PAIRS) {
    const expHasA = aliasMatches(fullExpected, pair.a)
    const expHasB = aliasMatches(fullExpected, pair.b)
    // Only flag when the task unambiguously expects ONLY one side of the pair.
    if (expHasA && !expHasB) {
      checked += 1
      if (aliasMatches(norm, pair.b)) {
        flags.push('subject-conflict')
        issues.push(`主体语义冲突（${pair.label}）：题干要求描述 ${pair.a[0]}，句中误写为 ${pair.b.find(t => aliasMatches(norm, [t])) || pair.b[0]}`)
      } else if (aliasMatches(norm, pair.a)) {
        details.push(`主体核验通过：${pair.a[0]}`)
      }
    } else if (expHasB && !expHasA) {
      checked += 1
      if (aliasMatches(norm, pair.a)) {
        flags.push('subject-conflict')
        issues.push(`主体语义冲突（${pair.label}）：题干要求描述 ${pair.b[0]}，句中误写为 ${pair.a.find(t => aliasMatches(norm, [t])) || pair.a[0]}`)
      } else if (aliasMatches(norm, pair.b)) {
        details.push(`主体核验通过：${pair.b[0]}`)
      }
    }
  }
  return checked
}

/** Build exact numeric transition candidates (absDiff, relPct, ratioPct) from raw `spec.series`. */
function buildDeltaCandidates(spec) {
  const list = []
  for (const s of spec.series || []) {
    const pts = [...(s.points || [])].filter(p => Number.isFinite(p.value))
    if (pts.some(p => p.year != null)) pts.sort((a, b) => (a.year ?? 0) - (b.year ?? 0))
    if (pts.length >= 2) {
      const pairs = []
      for (let i = 0; i < pts.length; i += 1) {
        for (let j = i + 1; j < pts.length; j += 1) pairs.push([pts[i], pts[j]])
      }
      for (const [p0, p1] of pairs) {
        const diff = p1.value - p0.value
        const mag = Math.abs(diff)
        list.push({
          entity: s.entity,
          aliases: s.aliases || [],
          from: p0.value,
          to: p1.value,
          diff,
          mag,
          dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat',
          relPct: p0.value !== 0 ? (mag / p0.value) * 100 : null,
          ratioPct: p0.value !== 0 ? (p1.value / p0.value) * 100 : null,
        })
      }
    }
  }
  // Static cross-entity differences (e.g. compare-02: 60% vs 45% = 15 pp gap)
  if (!list.length && (spec.series?.length || 0) >= 2) {
    const singles = spec.series.filter(s => s.points?.length === 1 && Number.isFinite(s.points[0].value))
    for (let i = 0; i < singles.length; i += 1) {
      for (let j = i + 1; j < singles.length; j += 1) {
        const a = singles[i].points[0].value
        const b = singles[j].points[0].value
        const mag = Math.abs(a - b)
        list.push({
          entity: `${singles[i].entity} vs ${singles[j].entity}`,
          aliases: [...(singles[i].aliases || []), ...(singles[j].aliases || [])],
          from: b,
          to: a,
          diff: a - b,
          mag,
          dir: a > b ? 'up' : a < b ? 'down' : 'flat',
          relPct: b !== 0 ? (mag / b) * 100 : null,
          ratioPct: b !== 0 ? (a / b) * 100 : null,
          isCrossEntity: true,
        })
      }
    }
  }
  return list
}

function pickRelevantDeltas(candidates, clause) {
  const matched = candidates.filter(c => !c.isCrossEntity && aliasMatches(clause, c.aliases))
  return matched.length ? matched : candidates
}

// Closed set of static level nouns (never delta/change claims when used as "a <noun> of X%" or "a X% <noun>").
const STATIC_LEVEL_NOUNS = new Set([
  'proportion', 'share', 'percentage', 'rate', 'figure', 'level', 'total', 'average', 'peak',
  'minimum', 'maximum', 'value', 'amount', 'score', 'mark', 'part', 'majority', 'minority',
  'fraction', 'portion', 'segment', 'slice', 'number', 'users', 'respondents', 'population',
  'electricity', 'generation', 'consumption', 'sales', 'exports', 'imports', 'output',
  'spending', 'funding', 'income', 'budget', 'cost', 'price', 'people', 'students',
  'women', 'men', 'boys', 'girls', 'households', 'journeys', 'trips', 'group', 'category',
  'source', 'sources', 'sector', 'market', 'base', 'baseline',
])

const NEUTRAL_AFTER_PCT = new Set([
  'of', 'in', 'for', 'at', 'from', 'to', 'by', 'and', 'or', 'but', 'while', 'whereas',
  'compared', 'than', 'who', 'which', 'that', 'with', 'over', 'during', 'between',
  'until', 'before', 'after', 'as', 'on', 'per', 'was', 'were', 'is', 'are', 'the', 'a', 'an',
])

const LOCAL_UP_CUE_RE = /\b(?:rose|ris(?:e|es|en|ing)|increas(?:e|es|ed|ing)|grow(?:s|ing|th)?|grew|gain(?:s|ed|ing)?|climb(?:s|ed|ing)?|surg(?:e|es|ed|ing)|jump(?:s|ed|ing)?|leap(?:s|ed|t|ing)?|boost(?:s|ed|ing)?|expan(?:d|ds|ded|ding|sion)|uplift|uptick|spike(?:s|d)?|higher|more|greater|up)\b/i
const LOCAL_DOWN_CUE_RE = /\b(?:drop(?:s|ped|ping)?|fall(?:s|ing)?|fell|declin(?:e|es|ed|ing)|decreas(?:e|es|ed|ing)|reduc(?:e|es|ed|ing|tion)|loss(?:es)?|cut(?:s|ting)?|dip(?:s|ped|ping)?|slump(?:s|ed|ing)?|plung(?:e|es|ed|ing)|shrink(?:s|ing|age)?|shrank|lower|less|fewer|smaller|down)\b/i

function spansOverlap(spans, start, end) {
  return spans.some(([s, e]) => start < e && end > s)
}

function checkLocalDirection(windowText, pool, label, issues, flags) {
  const timed = pool.filter(c => !c.isCrossEntity)
  if (!timed.length) return true
  const saysUp = LOCAL_UP_CUE_RE.test(windowText)
  const saysDown = LOCAL_DOWN_CUE_RE.test(windowText)
  if (saysUp && !saysDown && timed.every(c => c.dir === 'down')) {
    flags.push('numeric-direction-contradiction')
    issues.push(`方向错误：${label} 语境表述为上升，但原始数据为下降`)
    return false
  }
  if (saysDown && !saysUp && timed.every(c => c.dir === 'up')) {
    flags.push('numeric-direction-contradiction')
    issues.push(`方向错误：${label} 语境表述为下降，但原始数据为上升`)
    return false
  }
  return true
}

/**
 * Unified syntactic numeric-claim verifier and fail-closed auditor.
 * Classifies EVERY pp, ratio-of-base %, relative-change %, non-% diff, and multiplier
 * claim by syntactic structure (not a fixed synonym whitelist), tracks verified token
 * spans, and downgrades any remaining unverified unit-bearing number to `needs-review`.
 */
function checkDeltaClaims(norm, spec, issues, flags, details, verifiedSpans = []) {
  const unit = spec.unit || ''
  const candidates = buildDeltaCandidates(spec)
  if (!candidates.length) return 0
  let checked = 0

  // Map clause slices with exact character offsets in `norm` so verified spans align cleanly.
  const clauses = splitClauses(norm)
  let searchFrom = 0
  const positionedClauses = clauses.map(clause => {
    const idx = norm.indexOf(clause, searchFrom)
    const offset = idx >= 0 ? idx : searchFrom
    searchFrom = offset + clause.length
    return { text: clause, offset }
  })

  for (const { text: clause, offset } of positionedClauses) {
    const pool = pickRelevantDeltas(candidates, clause)
    let m

    // A. Percentage-point claims (`unit === '%'`): ANY "<mod>? <N> pp" regardless of preceding noun/verb!
    if (unit === '%') {
      const anyPpRe = new RegExp(`(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*pp\\b`, 'gi')
      while ((m = anyPpRe.exec(clause)) !== null) {
        const mod = m[1] || ''
        const stated = Number(m[2])
        if (!Number.isFinite(stated)) continue
        const absStart = offset + m.index
        const absEnd = absStart + m[0].length
        checked += 1
        const matched = pool.filter(c => verifyNumericBound(c.mag, stated, mod, 0.02, 0.5))
        if (!matched.length) {
          flags.push('invalid-difference')
          const expected = [...new Set(pool.map(c => `${c.mag} pp（${c.from}%→${c.to}%）`))].slice(0, 2).join(' / ')
          const msg = `百分点计算错误：句中写为 ${[mod, `${stated} pp`].filter(Boolean).join(' ')}，原始数据差值应为 ${expected}`
          if (!issues.some(x => x.includes(`${stated} pp`))) issues.push(msg)
        } else {
          const localCtx = clause.slice(Math.max(0, m.index - 24), Math.min(clause.length, m.index + m[0].length + 18))
          checkLocalDirection(localCtx, matched, `${stated} pp`, issues, flags)
          verifiedSpans.push([absStart, absEnd])
          details.push(`百分点验证通过：${[mod, `${stated} pp`].filter(Boolean).join(' ')}`)
        }
      }

      // B. Proportion-of-original claims: "<mod>? <N>% of (its|the|their) (2010|original|initial|previous|starting|earlier|base|former)"
      const ratioPctRe = new RegExp(`(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*%\\s+of\\s+(?:its|the|their)\\s+(?:\\d{4}|original|initial|previous|starting|earlier|base|former)\\b`, 'gi')
      while ((m = ratioPctRe.exec(clause)) !== null) {
        const mod = m[1] || ''
        const stated = Number(m[2])
        if (!Number.isFinite(stated)) continue
        const absStart = offset + m.index
        const absEnd = absStart + m[0].length
        checked += 1
        const ratioPool = pool.filter(c => c.ratioPct != null && !c.isCrossEntity)
        const matched = ratioPool.filter(c => verifyNumericBound(c.ratioPct, stated, mod, 0.03, 1.0))
        if (!matched.length) {
          flags.push('invalid-multiple')
          const expected = [...new Set(ratioPool.map(c => `${Math.round(c.ratioPct)}%（${c.from}%→${c.to}%）`))].slice(0, 2).join(' / ')
          issues.push(`倍数百分比错误：句中写为达到原来的 ${[mod, `${stated}%`].filter(Boolean).join(' ')}，实际应为 ${expected}`)
        } else {
          verifiedSpans.push([absStart, absEnd])
          details.push(`倍数百分比验证通过：${[mod, `${stated}%`].filter(Boolean).join(' ')}`)
        }
      }

      // C. Unified relative percentage-change claims (syntactic, NOT noun-whitelist):
      //    C1: "by <mod>? <N>%" or "(up|down) <mod>? <N>%"
      //    C2: "(a|an) [adj] <noun> of <mod>? <N>%" where <noun> is NOT a static level noun (proportion/share/rate/peak/...)
      //    C3: "(a|an) <mod>? <N>% <noun>" where <noun> is NOT a static level noun or neutral word
      //    C4: "<mod>? <N>% (higher|lower|more|less|greater|smaller|larger|above|below|up|down)"
      const verifyRelPct = (stated, mod, absStart, absEnd, localCtx) => {
        if (!Number.isFinite(stated) || spansOverlap(verifiedSpans, absStart, absEnd)) return
        checked += 1
        const relPool = pool.filter(c => c.relPct != null)
        const matchedRel = relPool.filter(c => verifyNumericBound(c.relPct, stated, mod, 0.03, 1.0))
        if (!matchedRel.length) {
          const matchedPp = relPool.some(c => verifyNumericBound(c.mag, stated, '', 0.02, 0.5))
          if (matchedPp) {
            flags.push('percent-vs-pp')
            const ex = relPool[0]
            issues.push(`混淆“%”与“百分点”：从 ${ex.from}% 到 ${ex.to}% 差值为 ${ex.mag} 个百分点（percentage points），相对变化率为 ${Math.round(ex.relPct)}%`)
          } else {
            flags.push('invalid-percent-change')
            const expected = [...new Set(relPool.map(c => `${Math.round(c.relPct)}%（${c.from}%→${c.to}%）`))].slice(0, 2).join(' / ')
            issues.push(`相对增减百分比错误：句中写为 ${[mod, `${stated}%`].filter(Boolean).join(' ')}，实际相对变化约为 ${expected}`)
          }
        } else {
          checkLocalDirection(localCtx, matchedRel, `${stated}%`, issues, flags)
          verifiedSpans.push([absStart, absEnd])
          details.push(`相对百分比验证通过：${[mod, `${stated}%`].filter(Boolean).join(' ')}`)
        }
      }

      const relByRe = new RegExp(`(?:\\bby|(?:^|[,;(]|\\b(?:is|are|was|were|been|went|going|moved|moving)\\s+)(?:up|down)(?:\\s+by)?)\\s+(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*%(?!\\s*pp)`, 'gi')
      while ((m = relByRe.exec(clause)) !== null) {
        const localCtx = clause.slice(Math.max(0, m.index - 24), Math.min(clause.length, m.index + m[0].length + 14))
        verifyRelPct(Number(m[2]), m[1] || '', offset + m.index, offset + m.index + m[0].length, localCtx)
      }

      const relNounOfRe = new RegExp(`\\b(?:a|an)\\s+(?:[a-z-]+\\s+)?([a-z]+)\\s+of\\s+(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*%(?!\\s*pp)`, 'gi')
      while ((m = relNounOfRe.exec(clause)) !== null) {
        const headNoun = m[1].toLowerCase()
        if (STATIC_LEVEL_NOUNS.has(headNoun) || NEUTRAL_AFTER_PCT.has(headNoun)) continue
        const localCtx = clause.slice(Math.max(0, m.index - 12), Math.min(clause.length, m.index + m[0].length + 14))
        verifyRelPct(Number(m[3]), m[2] || '', offset + m.index, offset + m.index + m[0].length, localCtx)
      }

      const relArtPctNounRe = new RegExp(`\\b(?:a|an)\\s+(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*%\\s+([a-z]+)\\b`, 'gi')
      while ((m = relArtPctNounRe.exec(clause)) !== null) {
        const followNoun = m[3].toLowerCase()
        if (STATIC_LEVEL_NOUNS.has(followNoun) || NEUTRAL_AFTER_PCT.has(followNoun)) continue
        const localCtx = clause.slice(Math.max(0, m.index - 12), Math.min(clause.length, m.index + m[0].length + 14))
        verifyRelPct(Number(m[2]), m[1] || '', offset + m.index, offset + m.index + m[0].length, localCtx)
      }

      const relCompRe = new RegExp(`(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*%\\s+(higher|lower|more|less|greater|smaller|larger|above|below|up|down)\\b`, 'gi')
      while ((m = relCompRe.exec(clause)) !== null) {
        const localCtx = clause.slice(Math.max(0, m.index - 12), Math.min(clause.length, m.index + m[0].length + 12))
        verifyRelPct(Number(m[2]), m[1] || '', offset + m.index, offset + m.index + m[0].length, localCtx)
      }
    } else if (unit) {
      // D. Unified absolute difference claims for non-% units (kg, billion, million, hour)
      const verifyAbsDiff = (stated, mod, absStart, absEnd, localCtx) => {
        if (!Number.isFinite(stated) || spansOverlap(verifiedSpans, absStart, absEnd)) return
        checked += 1
        const matched = pool.filter(c => verifyNumericBound(c.mag, stated, mod, 0.02, 0.05))
        if (!matched.length) {
          flags.push('invalid-difference')
          const expected = [...new Set(pool.map(c => `${Number(c.mag.toFixed(2))} ${unit}`))].slice(0, 2).join(' / ')
          issues.push(`差值计算错误：句中写为 ${[mod, `${stated} ${unit}`].filter(Boolean).join(' ')}，实际差值应为 ${expected}`)
        } else {
          checkLocalDirection(localCtx, matched, `${stated} ${unit}`, issues, flags)
          verifiedSpans.push([absStart, absEnd])
          details.push(`差值验证通过：${[mod, `${stated} ${unit}`].filter(Boolean).join(' ')}`)
        }
      }

      const diffByRe = new RegExp(`\\bby\\s+(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*${escapeRegExp(unit)}\\b`, 'gi')
      while ((m = diffByRe.exec(clause)) !== null) {
        const localCtx = clause.slice(Math.max(0, m.index - 24), Math.min(clause.length, m.index + m[0].length + 12))
        verifyAbsDiff(Number(m[2]), m[1] || '', offset + m.index, offset + m.index + m[0].length, localCtx)
      }

      const diffNounOfRe = new RegExp(`\\b(?:a|an)\\s+(?:[a-z-]+\\s+)?([a-z]+)\\s+of\\s+(?:${MOD_PATTERN}\\s+)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*${escapeRegExp(unit)}\\b`, 'gi')
      while ((m = diffNounOfRe.exec(clause)) !== null) {
        const headNoun = m[1].toLowerCase()
        if (STATIC_LEVEL_NOUNS.has(headNoun) || NEUTRAL_AFTER_PCT.has(headNoun)) continue
        const localCtx = clause.slice(Math.max(0, m.index - 12), Math.min(clause.length, m.index + m[0].length + 12))
        verifyAbsDiff(Number(m[3]), m[2] || '', offset + m.index, offset + m.index + m[0].length, localCtx)
      }
    }
  }
  return checked
}

export function verifyMultiplier(ratio, modifier = '', multWord = '') {
  const mod = String(modifier || '').trim().toLowerCase()
  const mult = String(multWord || '').trim().toLowerCase()
  const numericTarget = typeof multWord === 'number' && Number.isFinite(multWord)
    ? multWord
    : mult === 'half'
      ? 0.5
      : (mult === 'triple' || mult === 'three times' || mult === 'threefold' || mult === '3-fold' || mult === '3 times')
        ? 3
        : (mult === 'quadruple' || mult === 'fourfold' || mult === '4-fold' || mult === '4 times')
          ? 4
          : (mult === 'quintuple' || mult === 'fivefold' || mult === '5-fold' || mult === '5 times')
            ? 5
            : (/^(\d+(?:\.\d+)?)(?:-fold|\s*times)?$/.test(mult) ? Number(mult.match(/^(\d+(?:\.\d+)?)/)[1]) : 2)
  const target = numericTarget
  if (mod === 'more than' || mod === 'over' || mod === 'above') return ratio > target + 1e-9
  if (mod === 'less than' || mod === 'under' || mod === 'below') return ratio > 0 && ratio < target - 1e-9
  if (mod === 'almost' || mod === 'nearly' || mod === 'close to') return ratio >= target * 0.8 && ratio <= target * 1.03
  if (mod === 'about' || mod === 'around' || mod === 'approximately' || mod === 'roughly') return ratio >= target * 0.85 && ratio <= target * 1.15
  return ratio >= target * 0.9 && ratio <= target * 1.1
}

/** Check `from X [in Y1] to Z [in Y2]` numeric direction & temporal order. */
function checkFromToSegments(norm, spec, issues, flags, details) {
  // Check "between Y1 and Y2" temporal ordering anywhere in the sentence.
  const betweenRe = /\bbetween\s+(19\d{2}|20\d{2})\s+and\s+(19\d{2}|20\d{2})\b/gi
  let bm
  while ((bm = betweenRe.exec(norm)) !== null) {
    const startYear = Number(bm[1])
    const endYear = Number(bm[2])
    if (startYear > endYear) {
      flags.push('temporal-order-error')
      issues.push(`年份顺序错误：between ${startYear} and ${endYear} 时间倒置`)
    }
  }

  const fromToRe = /((?:[^.;]|\.(?=\d)){0,75}?)\bfrom\s+(\d+(?:\.\d+)?)\s*(%|billion|million|kg|hour)?(?:\s+in\s+(\d{4}))?\s+to\s+(\d+(?:\.\d+)?)\s*(%|billion|million|kg|hour)?(?:\s+in\s+(\d{4}))?/gi
  let m
  let count = 0
  while ((m = fromToRe.exec(norm)) !== null) {
    const prefix = m[1]
    const x = Number(m[2])
    const y1 = m[4] ? Number(m[4]) : null
    const y = Number(m[5])
    const y2 = m[7] ? Number(m[7]) : null
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    count += 1
    // Temporal ordering
    if (y1 != null && y2 != null && y1 > y2) {
      flags.push('temporal-order-error')
      issues.push(`年份顺序错误：from ${y1} to ${y2} 时间倒置`)
    }
    // Check direction verb vs actual numeric change (both leading verb and trailing participle like ", rising over the period")
    const afterText = norm.slice(m.index + m[0].length, m.index + m[0].length + 28)
    const trailingUp = /^,\s*(?:rising|increasing|growing|climbing|surging)\b/i.test(afterText)
    const trailingDown = /^,\s*(?:falling|declining|dropping|decreasing|shrinking)\b/i.test(afterText)
    const trailingFlat = /^,\s*(?:remaining\s+(?:stable|unchanged|flat)|levell?ing\s+off)\b/i.test(afterText)
    const saysUp = UP_RE.test(prefix) || trailingUp
    const saysDown = DOWN_RE.test(prefix) || trailingDown
    const saysFlat = FLAT_RE.test(prefix) || trailingFlat
    if (saysUp && !saysDown && y < x) {
      flags.push('numeric-direction-contradiction')
      issues.push(`方向与数值矛盾：动词表示上升，但数值从 ${x} 降至 ${y}`)
    } else if (saysDown && !saysUp && y > x) {
      flags.push('numeric-direction-contradiction')
      issues.push(`方向与数值矛盾：动词表示下降，但数值从 ${x} 升至 ${y}`)
    } else if (saysFlat && Math.abs(y - x) > 0.01) {
      flags.push('numeric-direction-contradiction')
      issues.push(`方向与数值矛盾：动词表示持平，但数值从 ${x} 变为 ${y}`)
    } else if ((saysUp && y > x) || (saysDown && y < x) || (saysFlat && closeTo(x, y))) {
      details.push(`趋势数值一致：${x} → ${y}`)
    }

    // Bind against expected series if single unambiguous entity appears in prefix
    const matchingSeries = (spec.series || []).filter(s => aliasMatches(prefix, s.aliases))
    if (matchingSeries.length === 1) {
      const target = matchingSeries[0]
      if (y1 != null) {
        const pt1 = (target.points || []).find(p => p.year === y1)
        if (pt1 && !closeTo(x, pt1.value)) {
          flags.push('year-value-mismatch')
          issues.push(`年份与数值不符：${target.entity} 在 ${y1} 年应为 ${pt1.value}${spec.unit || ''}，句中写为 ${x}`)
        }
      }
      if (y2 != null) {
        const pt2 = (target.points || []).find(p => p.year === y2)
        if (pt2 && !closeTo(y, pt2.value)) {
          flags.push('year-value-mismatch')
          issues.push(`年份与数值不符：${target.entity} 在 ${y2} 年应为 ${pt2.value}${spec.unit || ''}，句中写为 ${y}`)
        }
      }
      // Check entity start/end value mismatch even without inline years.
      // When the series has chronological points, `from X to Y` without reversed years
      // must follow the actual chronological start -> end order (so `from 5 to 2` fails on `2 -> 5`).
      const timedPts = (target.points || []).filter(p => p.year != null).sort((a, b) => a.year - b.year)
      const validVals = (target.points || []).map(p => p.value)
      if (validVals.length && (!validVals.some(v => closeTo(x, v)) || !validVals.some(v => closeTo(y, v)))) {
        flags.push('entity-value-mismatch')
        issues.push(`主体与数值不匹配：${target.entity} 应对应 [${validVals.join(', ')}]，句中写为 ${x} → ${y}`)
      } else if (y1 == null && y2 == null && timedPts.length >= 2) {
        const startIdx = timedPts.findIndex(p => closeTo(x, p.value))
        const endIdx = timedPts.findIndex((p, idx) => idx > startIdx && closeTo(y, p.value))
        if (startIdx >= 0 && endIdx < 0 && timedPts.some(p => closeTo(y, p.value))) {
          flags.push('numeric-direction-contradiction')
          issues.push(`趋势方向与原始时序不符：${target.entity} 实际为 ${timedPts.map(p => `${p.year}:${p.value}`).join(' → ')}，句中写成 ${x} → ${y}`)
        }
      }
    }
  }
  return count
}

function lastAliasPosition(text, aliases = []) {
  let latest = -1
  for (const alias of aliases) {
    const clean = String(alias || '').toLowerCase().trim()
    if (!clean) continue
    const re = new RegExp(`\\b${escapeRegExp(clean).replace(/\s+/g, '\\s+')}\\b`, 'gi')
    let match
    while ((match = re.exec(text)) !== null) {
      if (match.index > latest) latest = match.index
    }
  }
  return latest
}

/** Check entity ↔ value binding, year ↔ value binding, max/min and ranking inside each clause. */
function checkBindingsAndRankings(norm, spec, issues, flags, details) {
  const unit = spec.unit || ''
  const series = spec.series || []
  const clauses = splitClauses(norm)
  let boundPairs = 0
  let lastEntity = null

  for (const clause of clauses) {
    const vals = extractValues(clause, unit)
    const years = extractYears(clause)

    let matchedEntities = series.filter(s => aliasMatches(clause, s.aliases))
    if (!matchedEntities.length && /^(?:which|who|and\s+that)\b/i.test(clause) && lastEntity) {
      matchedEntities = [lastEntity]
    }
    if (matchedEntities.length >= 1) {
      // Track the most recently mentioned entity in the clause so trailing relative clauses
      // (e.g. "Boys ... 1.5 hours, almost twice girls, who spent 0.8 hours") inherit the right subject.
      lastEntity = [...matchedEntities].sort((a, b) => lastAliasPosition(clause, b.aliases) - lastAliasPosition(clause, a.aliases))[0]
    }
    if (!vals.length) continue

    // Check max/min claims against raw source min/max
    if (spec.max && MAX_RE.test(clause)) {
      const localVal = vals[0].value
      if (!closeTo(localVal, spec.max.value)) {
        flags.push('ranking-error')
        issues.push(`最大值错误：原始数据最大项为 ${spec.max.entity}（${spec.max.value}${unit}），句中将 ${localVal}${unit} 标为最大`)
      } else {
        details.push(`最大值核验通过：${spec.max.value}${unit}`)
      }
      if (series.length) {
        const claimed = series.filter(s => aliasMatches(clause, s.aliases))
        if (claimed.length === 1 && !closeTo(Math.max(...claimed[0].points.map(p => p.value)), spec.max.value)) {
          flags.push('ranking-error')
          issues.push(`最大主体错误：${claimed[0].entity} 并非最大项（最大为 ${spec.max.entity}）`)
        }
      }
    }
    if (spec.min && MIN_RE.test(clause)) {
      const localVal = vals[0].value
      if (!closeTo(localVal, spec.min.value)) {
        flags.push('ranking-error')
        issues.push(`最小值错误：原始数据最小项为 ${spec.min.entity}（${spec.min.value}${unit}），句中将 ${localVal}${unit} 标为最小`)
      }
    }

    // Check exact entity ↔ single-value binding when a clause unambiguously names 1 entity & 1 value
    if (matchedEntities.length === 1 && vals.length === 1) {
      const ent = matchedEntities[0]
      const val = vals[0].value
      const allowed = ent.points.map(p => p.value)
      if (allowed.length) {
        boundPairs += 1
        if (years.length === 1) {
          const yearPt = ent.points.find(p => p.year === years[0].year)
          if (yearPt && !closeTo(val, yearPt.value)) {
            flags.push('year-value-mismatch')
            issues.push(`年份与数值绑定错误：${ent.entity} 在 ${years[0].year} 年应为 ${yearPt.value}${unit}，句中为 ${val}${unit}`)
          }
        } else if (!allowed.some(v => closeTo(val, v))) {
          flags.push('entity-value-mismatch')
          issues.push(`主体与数值绑定错误：${ent.entity} 应为 ${allowed.join('/')}${unit}，句中写成 ${val}${unit}`)
        } else {
          details.push(`绑定通过：${ent.entity} ↔ ${val}${unit}`)
        }
      }
    } else if (series.length === 1 && years.length === 1 && vals.length === 1) {
      // Single-series time chart: year ↔ value binding
      const ent = series[0]
      const yearPt = ent.points.find(p => p.year === years[0].year)
      if (yearPt) {
        boundPairs += 1
        if (!closeTo(vals[0].value, yearPt.value)) {
          flags.push('year-value-mismatch')
          issues.push(`年份与数值绑定错误：${years[0].year} 年应为 ${yearPt.value}${unit}，句中写成 ${vals[0].value}${unit}`)
        } else {
          details.push(`年份绑定通过：${years[0].year} ↔ ${vals[0].value}${unit}`)
        }
      }
    } else if (vals.length >= 1 && matchedEntities.length >= 2) {
      // Handle compact inline patterns like "Product A 60%, Product B 45%" or
      // "Boys spent 1.5 hours exercising, almost twice as much as girls".
      // Pair each entity to its nearest following value if it occurs before the next entity.
      for (const ent of matchedEntities) {
        const pos = aliasPosition(clause, ent.aliases)
        const nextVal = vals.find(v => v.index > pos)
        if (!nextVal) continue
        const nextEntityPos = Math.min(...matchedEntities.filter(o => o !== ent).map(o => aliasPosition(clause, o.aliases)).filter(p => p > pos), Infinity)
        if (nextVal.index < nextEntityPos) {
          const allowed = ent.points.map(p => p.value)
          if (allowed.length) {
            boundPairs += 1
            if (!allowed.some(v => closeTo(nextVal.value, v))) {
              flags.push('entity-value-mismatch')
              issues.push(`主体与数值绑定错误：${ent.entity} 应为 ${allowed.join('/')}${unit}，句中写成 ${nextVal.value}${unit}`)
            } else {
              details.push(`绑定通过：${ent.entity} ↔ ${nextVal.value}${unit}`)
            }
          }
        }
      }
    }
  }

  // Ranking order check: "A ... followed by B[, C ...]" — verify descending order across the sequence!
  if (spec.ranking?.length >= 2) {
    const followMatch = /((?:[^.;]|\.(?=\d))+?)\bfollowed\s+by\b((?:[^.;]|\.(?=\d))+)/i.exec(norm)
    if (followMatch) {
      const seqEntities = []
      const leadPos = spec.ranking
        .filter(r => aliasMatches(followMatch[1], r.aliases))
        .map(r => ({ ent: r, pos: aliasPosition(followMatch[1], r.aliases) }))
        .sort((a, b) => b.pos - a.pos)[0]
      if (leadPos) seqEntities.push(leadPos.ent)
      const tailHits = spec.ranking
        .filter(r => aliasMatches(followMatch[2], r.aliases))
        .map(r => ({ ent: r, pos: aliasPosition(followMatch[2], r.aliases) }))
        .sort((a, b) => a.pos - b.pos)
        .map(item => item.ent)
      seqEntities.push(...tailHits)
      for (let i = 0; i + 1 < seqEntities.length; i += 1) {
        const aEnt = seqEntities[i]
        const bEnt = seqEntities[i + 1]
        if (aEnt.value < bEnt.value) {
          flags.push('ranking-error')
          issues.push(`排序错误：${aEnt.entity}(${aEnt.value}${unit}) 小于 ${bEnt.entity}(${bEnt.value}${unit})，不能排在其前面`)
        }
      }
    }
  }

  // Single-series year↔value proximity check (handles BOTH "VALUE in YEAR" AND "in YEAR ... VALUE")
  if (series.length === 1 && series[0].points.length >= 2) {
    const pts = series[0].points.filter(p => p.year != null)
    const vals = extractValues(norm, unit)
    const years = extractYears(norm)
    if (pts.length >= 2 && vals.length && years.length) {
      for (const y of years) {
        const expectedPt = pts.find(p => p.year === y.year)
        if (!expectedPt) continue
        const before = norm.slice(Math.max(0, y.index - 18), y.index)
        if (/\bin\s*$/i.test(before)) {
          const nearby = [...vals].filter(v => v.end <= y.index && y.index - v.end <= 10).sort((a, b) => b.end - a.end)[0]
          if (nearby) {
            boundPairs += 1
            if (!closeTo(nearby.value, expectedPt.value)) {
              flags.push('year-value-mismatch')
              issues.push(`年份与数值绑定错误：${y.year} 年应为 ${expectedPt.value}${unit}，句中写成 ${nearby.value}${unit}`)
            }
          }
        } else {
          const nearbyAfter = vals.find(v => v.index >= y.end && v.index - y.end <= 36)
          const hasAnotherYearBetween = years.some(o => o.index > y.index && nearbyAfter && o.index < nearbyAfter.index)
          if (nearbyAfter && !hasAnotherYearBetween) {
            boundPairs += 1
            if (!closeTo(nearbyAfter.value, expectedPt.value)) {
              flags.push('year-value-mismatch')
              issues.push(`年份与数值绑定错误：${y.year} 年应为 ${expectedPt.value}${unit}，句中写成 ${nearbyAfter.value}${unit}`)
            }
          }
        }
      }
    }
  }

  return boundPairs
}

/**
 * Fail-closed audit of EVERY multiplier (-fold / N times / Nx / double / triple / halved)
 * and EVERY unconsumed unit-bearing numeric token not matched to a raw data point.
 * Any provably wrong multiplier is a hard error; any unconsumed non-raw numeric token
 * forces `uncertain = true` (`needs-review`) so unknown phrasings can NEVER slip through as `pass`.
 */
function auditUnaccountedNumericClaims(norm, spec, issues, flags, details, verifiedSpans = []) {
  const candidates = buildDeltaCandidates(spec)
  const unit = spec.unit || ''
  let audited = 0
  let unverified = false

  // 1. Audit EVERY multiplier expression ("4-fold", "fourfold", "4x", "quadrupled", "4 times", "tripling", "doubled", "halved")
  // against all valid ratios derivable from `spec.series` (time-series end/start and cross-entity a/b).
  const allRatios = []
  for (const c of candidates) {
    if (c.from > 0 && c.to > 0) {
      allRatios.push(c.to / c.from)
      if (c.isCrossEntity) allRatios.push(c.from / c.to)
    }
  }
  if (allRatios.length) {
    const anyMultRe = new RegExp(`(?:${MOD_PATTERN}\\s+)?(?:(\\d+(?:\\.\\d+)?)-fold|(\\d+(?:\\.\\d+)?)\\s+times|\\b(doubl(?:e|ed|es|ing)|tripl(?:e|ed|es|ing)|twice|halv(?:e|ed|es|ing))\\b)`, 'gi')
    let m
    while ((m = anyMultRe.exec(norm)) !== null) {
      const mod = m[1] || ''
      let factor = null
      const label = m[0].trim()
      if (m[2]) factor = Number(m[2])
      else if (m[3]) factor = Number(m[3])
      else if (m[4]) {
        const w = m[4].toLowerCase()
        factor = w.startsWith('halv') ? 0.5 : w.startsWith('tripl') ? 3 : 2
      }
      if (!Number.isFinite(factor) || factor <= 0) continue
      audited += 1
      const ok = allRatios.some(r => verifyMultiplier(r, mod, factor))
      if (!ok) {
        flags.push('invalid-multiple')
        const expected = [...new Set(allRatios.filter(r => r >= 0.1).map(r => `${Number(r.toFixed(2))}×`))].slice(0, 2).join(' / ')
        const msg = `倍数关系错误：句中写为“${label}”（约 ${factor}×），原始数据实际倍数为 ${expected || '不匹配'}`
        if (!issues.some(x => x.includes(label))) issues.push(msg)
      } else {
        details.push(`倍数核验通过：${label}`)
      }
    }
  }

  // 2. Strict fail-closed check for ANY unconsumed numeric value with the task's unit (or `%`):
  //    ONLY raw source data points (`allowedPoints`) are accepted without a typed claim verification;
  //    derived values (40 pp, 200%, 300%) MUST have been verified by Pass A/B/C/D into `verifiedSpans`!
  const allowedPoints = (spec.series || []).flatMap(s => (s.points || []).map(p => p.value)).filter(Number.isFinite)
  const allVals = extractValues(norm, unit)
  for (const tok of allVals) {
    if (tok.unit === 'pp') continue // strictly audited in checkDeltaClaims Pass A
    if (spansOverlap(verifiedSpans, tok.index, tok.end)) continue // already verified as valid relPct / ratioPct / absDiff
    if (!tok.unit && unit) continue // plain integers like "1 day", "10 years" aren't unit-bearing data claims
    if (tok.unit && unit && tok.unit !== unit && tok.unit !== '%') continue
    const matchesPoint = allowedPoints.some(v => closeTo(tok.value, v, 0.05))
    if (!matchesPoint) {
      unverified = true
      flags.push('unverified-numeric-claim')
      issues.push(`未能在原始数据中核实数值“${tok.raw}”，已降级为“需要进一步评估”（不自动通过）。`)
    }
  }

  return { audited, unverified }
}

export const HARD_DATA_ERROR_FLAGS = Object.freeze([
  'subject-conflict',
  'entity-value-mismatch',
  'year-value-mismatch',
  'numeric-direction-contradiction',
  'ranking-error',
  'invalid-multiple',
  'invalid-difference',
  'invalid-percent-change',
  'temporal-order-error',
  'percent-vs-pp',
])

function parseNumericClaimValue(rawVal) {
  if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : NaN
  if (rawVal == null) return NaN
  const cleaned = String(rawVal).replace(/,/g, '').trim()
  if (!cleaned) return NaN
  const matches = cleaned.match(/-?\d+(?:\.\d+)?/g)
  if (!matches || matches.length !== 1) return NaN
  const num = Number(matches[0])
  return Number.isFinite(num) ? num : NaN
}

function seriesPointKey(entity, pt) {
  const year = pt?.year != null ? Number(pt.year) : null
  return `${String(entity || '').trim().toLowerCase()}|${year ?? 'static'}|${pt?.value}`
}

function buildRequiredSeriesPoints(spec) {
  const requiredPoints = []
  const seenKeys = new Set()
  const series = Array.isArray(spec?.series) ? spec.series : []
  for (let sIdx = 0; sIdx < series.length; sIdx += 1) {
    const s = series[sIdx]
    const entity = String(s?.entity || '').trim()
    const points = Array.isArray(s?.points) ? s.points : []
    for (let pIdx = 0; pIdx < points.length; pIdx += 1) {
      const pt = points[pIdx]
      if (!Number.isFinite(pt?.value)) continue
      const year = pt.year != null ? Number(pt.year) : null
      const key = seriesPointKey(entity, { year, value: pt.value })
      if (seenKeys.has(key)) continue
      seenKeys.add(key)
      requiredPoints.push({ key, seriesIndex: sIdx, pointIndex: pIdx, entity, year, value: pt.value })
    }
  }
  return requiredPoints
}

/**
 * Deterministic local math verifier for AI-extracted structured claims (`extractedClaims`).
 * AI parses natural language into structured tuples; local code verifies ALL math against `dataSpec`.
 *
 * Returns one of 4 statuses:
 * - 'not-applicable': no `dataSpec`
 * - 'fail': deterministic conflict in raw `answerText` or in any extracted claim
 * - 'insufficient': missing, unmapped, or incomplete extracted claims, or uncertain raw answer (NEVER pass)
 * - 'pass': zero conflicts AND every distinct data point in `spec.series` is covered
 */
export function verifyExtractedClaims(spec, extractedClaims = [], contextText = '', answerText = '') {
  if (!spec || typeof spec !== 'object') {
    return { status: 'not-applicable', checkedCount: 0, coverage: { covered: 0, total: 0 }, issues: [], flags: [] }
  }

  const series = Array.isArray(spec.series) ? spec.series : []
  const requiredPoints = buildRequiredSeriesPoints(spec)
  const totalPoints = requiredPoints.length

  // Hard math conflict priority: audit raw answerText first if provided.
  const rawAnswer = typeof answerText === 'string' ? answerText.trim() : ''
  const rawRel = rawAnswer ? verifyDataRelations(spec, rawAnswer, contextText) : null
  const rawHardFlags = rawRel ? rawRel.flags.filter(f => HARD_DATA_ERROR_FLAGS.includes(f)) : []

  const claims = Array.isArray(extractedClaims) ? extractedClaims.filter(c => c && typeof c === 'object') : []
  if (rawHardFlags.length > 0 && !claims.length) {
    return {
      status: 'fail',
      checkedCount: Math.max(1, rawHardFlags.length),
      coverage: { covered: 0, total: totalPoints },
      issues: rawRel.issues.length ? [...rawRel.issues] : ['原文存在确定性数学或主体冲突。'],
      flags: [...new Set(rawRel.flags)],
    }
  }
  if (!claims.length) {
    const extraIssues = rawRel?.uncertain ? (rawRel.issues || []) : []
    const extraFlags = rawRel?.uncertain ? (rawRel.flags || []) : []
    return {
      status: 'insufficient',
      checkedCount: 0,
      coverage: { covered: 0, total: totalPoints },
      issues: [...extraIssues, 'AI 未提取到可核验的数值声明，信息不足，无法判定通过。'],
      flags: [...new Set([...extraFlags, 'no-extracted-claims'])],
    }
  }

  const issues = rawHardFlags.length > 0
    ? (rawRel.issues.length ? [...rawRel.issues] : ['原文存在确定性数学或主体冲突。'])
    : []
  const flags = rawHardFlags.length > 0 ? [...rawRel.flags] : []
  const candidates = buildDeltaCandidates(spec)
  const unit = spec.unit || ''
  const coveredKeys = new Set()
  let checkedCount = rawHardFlags.length > 0 ? Math.max(1, rawHardFlags.length) : 0

  // Check subject polarity conflicts across extracted subjects
  const subjectBag = claims.map(c => String(c.subject || '')).join(' ')
  checkSubjectConflicts(normalizeNumericText(subjectBag), spec, contextText, issues, flags, [])

  const verifyAndCoverSeriesPoint = (targetSeries, val, yearsInTf, dir, comp) => {
    const pts = Array.isArray(targetSeries?.points) ? targetSeries.points : []
    if (!pts.length) return false
    const hasTimedPoints = pts.some(p => p.year != null)
    const isFlatClaim = dir === 'flat' || comp === 'flat' || comp === 'unchanged' || comp === 'stable' || comp === 'constant'

    if (yearsInTf.length === 1) {
      const targetYear = yearsInTf[0]
      const pt = pts.find(p => p.year === targetYear)
      if (pt) {
        if (!closeTo(val, pt.value)) {
          flags.push('year-value-mismatch')
          issues.push(`AI 提取年份数值错误：${targetSeries.entity} 在 ${targetYear} 年应为 ${pt.value}${unit}，声明为 ${val}`)
        } else {
          coveredKeys.add(seriesPointKey(targetSeries.entity, pt))
        }
        return true
      }
      if (!hasTimedPoints && pts.length === 1) {
        if (!closeTo(val, pts[0].value)) {
          flags.push('entity-value-mismatch')
          issues.push(`AI 提取主体数值错误：${targetSeries.entity} 应为 ${pts[0].value}${unit}，声明为 ${val}`)
        } else {
          coveredKeys.add(seriesPointKey(targetSeries.entity, pts[0]))
        }
        return true
      }
      const allowed = pts.map(p => p.value)
      if (allowed.length && !allowed.some(v => closeTo(val, v))) {
        flags.push('year-value-mismatch')
        issues.push(`AI 提取年份数值错误：${targetSeries.entity} 在 ${targetYear} 年不存在对应数值 ${val}${unit}`)
        return true
      }
      return false
    }

    if (yearsInTf.length >= 2) {
      if (hasTimedPoints && isFlatClaim) {
        const matchedPts = pts.filter(p => yearsInTf.includes(p.year))
        if (matchedPts.length > 0) {
          let allMatch = true
          for (const pt of matchedPts) {
            if (!closeTo(val, pt.value)) {
              allMatch = false
              flags.push('year-value-mismatch')
              issues.push(`AI 提取年份数值错误：${targetSeries.entity} 在 ${pt.year} 年应为 ${pt.value}${unit}，声明为 ${val}`)
            }
          }
          if (allMatch) {
            for (const pt of matchedPts) coveredKeys.add(seriesPointKey(targetSeries.entity, pt))
          }
          return true
        }
      }
      if (!hasTimedPoints && pts.length === 1) {
        if (!closeTo(val, pts[0].value)) {
          flags.push('entity-value-mismatch')
          issues.push(`AI 提取主体数值错误：${targetSeries.entity} 应为 ${pts[0].value}${unit}，声明为 ${val}`)
        } else {
          coveredKeys.add(seriesPointKey(targetSeries.entity, pts[0]))
        }
        return true
      }
      const allowed = pts.map(p => p.value)
      if (allowed.length && !allowed.some(v => closeTo(val, v))) {
        flags.push('entity-value-mismatch')
        issues.push(`AI 提取主体数值错误：${targetSeries.entity} 应为 ${allowed.join('/')}${unit}，声明为 ${val}`)
      }
      return true
    }

    const allowed = pts.map(p => p.value)
    if (allowed.length && !allowed.some(v => closeTo(val, v))) {
      flags.push('entity-value-mismatch')
      issues.push(`AI 提取主体数值错误：${targetSeries.entity} 应为 ${allowed.join('/')}${unit}，声明为 ${val}`)
      return true
    }
    if (pts.length === 1) {
      coveredKeys.add(seriesPointKey(targetSeries.entity, pts[0]))
    } else if (!hasTimedPoints) {
      for (const pt of pts) {
        if (closeTo(val, pt.value)) coveredKeys.add(seriesPointKey(targetSeries.entity, pt))
      }
    }
    return true
  }

  for (const claim of claims) {
    const subj = String(claim.subject || '').trim()
    const subjNorm = normalizeNumericText(subj)
    const rawVal = claim.value
    const rawValStr = String(rawVal ?? '')
    const val = parseNumericClaimValue(rawVal)
    const cUnit = String(claim.unit || '').trim().toLowerCase()
    const comp = String(claim.comparison || '').trim().toLowerCase()
    const dir = String(claim.direction || '').trim().toLowerCase()
    const tf = String(claim.timeframe || '').trim()
    const yearsInTf = [...tf.matchAll(/\b(19\d{2}|20\d{2})\b/g)].map(m => Number(m[1]))

    // Match series entity when unambiguous
    const matchedSeries = series.filter(s => aliasMatches(subjNorm, s.aliases) || subjNorm === s.entity.toLowerCase())
    const targetSeries = matchedSeries.length === 1 ? matchedSeries[0] : (series.length === 1 ? series[0] : null)
    const pool = targetSeries
      ? candidates.filter(c => c.entity === targetSeries.entity)
      : candidates

    // 1. Temporal ordering in timeframe (e.g. "2020-2010")
    if (yearsInTf.length >= 2 && yearsInTf[0] > yearsInTf[1]) {
      flags.push('temporal-order-error')
      issues.push(`时间顺序错误：${tf}`)
    }

    // 2. Derived delta / ratio / multiplier claims (never satisfy raw endpoint coverage by themselves)
    const isPp = cUnit === 'pp'
      || cUnit.includes('percentage point')
      || comp.includes('percentage_point')
      || /(?:^|_)pp(?:$|_)/.test(comp)
      || /\b(?:pp|percentage\s+points?)\b/i.test(rawValStr)
    const isDiff = comp === 'difference' || comp === 'delta' || comp === 'absolute_difference'
    const isRelPct = comp === 'relative_change' || comp === 'percentage_change' || comp === 'relative_increase' || comp === 'relative_decrease'
    const isRatioPct = comp === 'ratio_percent' || comp === 'percent_of_original'
    const isMult = comp === 'multiple'
      || comp === 'ratio'
      || cUnit === 'x'
      || cUnit === '×'
      || cUnit === 'fold'
      || cUnit === '-fold'
      || cUnit === 'times'
      || /\b\d+(?:\.\d+)?\s*(?:x|×|-?fold|times)\b/i.test(rawValStr)

    if (Number.isFinite(val)) {
      if (isPp || (isDiff && unit === '%')) {
        checkedCount += 1
        const mag = Math.abs(val)
        const ok = pool.some(c => verifyNumericBound(c.mag, mag, '', 0.02, 0.5) && !(val < 0 && !c.isCrossEntity && c.dir === 'up'))
        if (!ok) {
          flags.push('invalid-difference')
          issues.push(`AI 提取声明数值错误（百分点）：${subj || '数据'} 声明 ${val} pp，原始差值为 ${pool.map(c => `${c.mag} pp`).join('/')}`)
        }
      } else if (isDiff && unit) {
        checkedCount += 1
        const mag = Math.abs(val)
        const ok = pool.some(c => verifyNumericBound(c.mag, mag, '', 0.02, 0.05) && !(val < 0 && !c.isCrossEntity && c.dir === 'up'))
        if (!ok) {
          flags.push('invalid-difference')
          issues.push(`AI 提取声明差值错误：${subj || '数据'} 声明 ${val} ${cUnit || unit}，原始差值为 ${pool.map(c => `${Number(c.mag.toFixed(2))} ${unit}`).join('/')}`)
        }
      } else if (isRelPct) {
        checkedCount += 1
        const mag = Math.abs(val)
        const relPool = pool.filter(c => c.relPct != null)
        const ok = relPool.some(c => verifyNumericBound(c.relPct, mag, '', 0.03, 1.0) && !(val < 0 && !c.isCrossEntity && c.dir === 'up'))
        if (!ok) {
          const isConfusedPp = relPool.some(c => verifyNumericBound(c.mag, mag, '', 0.02, 0.5))
          flags.push(isConfusedPp ? 'percent-vs-pp' : 'invalid-percent-change')
          issues.push(`AI 提取声明相对变化错误：${subj || '数据'} 声明 ${val}%，实际相对变化为 ${relPool.map(c => `${Math.round(c.relPct)}%`).join('/')}`)
        }
      } else if (isRatioPct) {
        checkedCount += 1
        const rPool = pool.filter(c => c.ratioPct != null)
        if (!rPool.some(c => verifyNumericBound(c.ratioPct, val, '', 0.03, 1.0))) {
          flags.push('invalid-multiple')
          issues.push(`AI 提取声明比例错误：${subj || '数据'} 声明达到原值 ${val}%，实际为 ${rPool.map(c => `${Math.round(c.ratioPct)}%`).join('/')}`)
        }
      } else if (isMult) {
        checkedCount += 1
        const ratios = pool.flatMap(c => (c.from > 0 && c.to > 0 ? (c.isCrossEntity ? [c.to / c.from, c.from / c.to] : [c.to / c.from]) : []))
        if (!(val > 0 && ratios.some(r => verifyMultiplier(r, '', val)))) {
          flags.push('invalid-multiple')
          issues.push(`AI 提取声明倍数错误：${subj || '数据'} 声明 ${val}×，实际倍数为 ${ratios.filter(r => r >= 1).map(r => `${Number(r.toFixed(2))}×`).join('/')}`)
        }
      } else if (comp === 'max' && spec.max) {
        checkedCount += 1
        if (!closeTo(val, spec.max.value)) {
          flags.push('ranking-error')
          issues.push(`AI 提取声明最大值错误：声明 ${val}，原始最大值为 ${spec.max.value}`)
        } else if (targetSeries) {
          verifyAndCoverSeriesPoint(targetSeries, val, yearsInTf, dir, comp)
        }
      } else if (comp === 'min' && spec.min) {
        checkedCount += 1
        if (!closeTo(val, spec.min.value)) {
          flags.push('ranking-error')
          issues.push(`AI 提取声明最小值错误：声明 ${val}，原始最小值为 ${spec.min.value}`)
        } else if (targetSeries) {
          verifyAndCoverSeriesPoint(targetSeries, val, yearsInTf, dir, comp)
        }
      } else if (targetSeries) {
        if (verifyAndCoverSeriesPoint(targetSeries, val, yearsInTf, dir, comp)) {
          checkedCount += 1
        }
      }
    }

    // 3. Direction consistency
    if ((dir === 'up' || dir === 'increase' || dir === 'rise') && pool.length && pool.filter(c => !c.isCrossEntity).length) {
      checkedCount += 1
      if (pool.filter(c => !c.isCrossEntity).every(c => c.dir === 'down')) {
        flags.push('numeric-direction-contradiction')
        issues.push(`AI 提取方向错误：${subj || '数据'} 声明上升，原始数据为下降`)
      }
    } else if ((dir === 'down' || dir === 'decrease' || dir === 'fall') && pool.length && pool.filter(c => !c.isCrossEntity).length) {
      checkedCount += 1
      if (pool.filter(c => !c.isCrossEntity).every(c => c.dir === 'up')) {
        flags.push('numeric-direction-contradiction')
        issues.push(`AI 提取方向错误：${subj || '数据'} 声明下降，原始数据为上升`)
      }
    }
  }

  const uniqueFlags = [...new Set(flags)]
  if (uniqueFlags.length > 0) {
    return {
      status: 'fail',
      checkedCount,
      coverage: { covered: coveredKeys.size, total: totalPoints },
      issues,
      flags: uniqueFlags,
    }
  }
  if (checkedCount === 0) {
    const extraIssues = rawRel?.uncertain ? (rawRel.issues || []) : []
    const extraFlags = rawRel?.uncertain ? (rawRel.flags || []) : []
    return {
      status: 'insufficient',
      checkedCount: 0,
      coverage: { covered: coveredKeys.size, total: totalPoints },
      issues: [...extraIssues, '提取的声明未能映射到原始数据项，信息不足，需人工确认。'],
      flags: [...new Set([...extraFlags, 'unmapped-claims'])],
    }
  }
  if (totalPoints > 0 && coveredKeys.size < totalPoints) {
    const missingPts = requiredPoints.filter(p => !coveredKeys.has(p.key))
    const missingDesc = missingPts
      .slice(0, 4)
      .map(p => `${p.entity}${p.year != null ? ` ${p.year}年` : ''} ${p.value}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`)
      .join('、')
    const extraIssues = rawRel?.uncertain ? (rawRel.issues || []) : []
    const extraFlags = rawRel?.uncertain ? (rawRel.flags || []) : []
    return {
      status: 'insufficient',
      checkedCount,
      coverage: { covered: coveredKeys.size, total: totalPoints },
      issues: [
        ...extraIssues,
        `AI 提取的声明未完整覆盖原始数据点（已覆盖 ${coveredKeys.size}/${totalPoints}，缺失：${missingDesc}${missingPts.length > 4 ? ' 等' : ''}），无法判定通过。`,
      ],
      flags: [...new Set([...extraFlags, 'incomplete-extracted-claims'])],
    }
  }
  if (rawRel?.uncertain) {
    return {
      status: 'insufficient',
      checkedCount,
      coverage: { covered: coveredKeys.size, total: totalPoints },
      issues: rawRel.issues.length ? [...rawRel.issues] : ['原文存在未核实数值或绑定不确定项，信息不足，无法判定通过。'],
      flags: [...new Set(rawRel.flags.length ? rawRel.flags : ['raw-answer-uncertain'])],
    }
  }
  return {
    status: 'pass',
    checkedCount,
    coverage: { covered: coveredKeys.size, total: totalPoints },
    issues: [],
    flags: [],
  }
}

/**
 * Main entrypoint for structured Task 1 numeric relation verification.
 * Returns { checks, flags, issues, uncertain }.
 */
export function verifyDataRelations(spec, rawText, contextText = '') {
  if (!spec || typeof spec !== 'object') return { checks: [], flags: [], issues: [], uncertain: false }
  const norm = normalizeNumericText(rawText)
  const flags = []
  const issues = []
  const details = []

  const verifiedSpans = []
  const subjectCount = checkSubjectConflicts(norm, spec, contextText, issues, flags, details)
  const ratioCount = checkRatioClaims(norm, spec, issues, flags, details)
  const deltaCount = checkDeltaClaims(norm, spec, issues, flags, details, verifiedSpans)
  const fromToCount = checkFromToSegments(norm, spec, issues, flags, details)
  const boundPairs = checkBindingsAndRankings(norm, spec, issues, flags, details)
  const extraAudit = auditUnaccountedNumericClaims(norm, spec, issues, flags, details, verifiedSpans)

  const uniqueFlags = [...new Set(flags)]
  const hasHardError = uniqueFlags.some(f => HARD_DATA_ERROR_FLAGS.includes(f))

  // Uncertainty rule (fail-closed):
  // 1) If a task has >=2 series or time-bound points and <2 bindings verified -> uncertain.
  // 2) If ANY extra numeric/unit value in the answer couldn't be verified -> uncertain (never `pass`!).
  const needsBindings = (spec.series?.length || 0) >= 2 || (spec.series?.[0]?.points?.filter(p => p.year != null).length || 0) >= 2
  const verifiedTotal = ratioCount + deltaCount + fromToCount + boundPairs + extraAudit.audited
  const uncertain = !hasHardError && (extraAudit.unverified || (needsBindings && verifiedTotal < 2))

  const checks = []
  if (hasHardError) {
    checks.push({
      label: '确定性数据与主体关系校验',
      ok: false,
      detail: issues.join('；'),
    })
  } else if (uncertain) {
    checks.push({
      label: '确定性数据与主体关系校验',
      ok: false,
      detail: issues.length ? issues.join('；') : '离线规则未能可靠绑定所有主体/年份与数值，需要进一步评估（未自动判通过）。',
    })
  } else if (verifiedTotal + subjectCount > 0) {
    checks.push({
      label: '确定性数据与主体关系校验',
      ok: true,
      detail: details.slice(0, 3).join('；') || `已核验 ${verifiedTotal + subjectCount} 处关系`,
    })
  }

  return { checks, flags: uniqueFlags, issues, uncertain }
}
