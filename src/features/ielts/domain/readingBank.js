// Pure helpers for the reading word bank (阅读词库), three-level marking,
// decoupled bookmarks vs review queue, honest frequency/priority labeling,
// and accent-aware IPA formatting.

export const READING_MARKS = Object.freeze(['known', 'fuzzy', 'new'])

export const MARK_LABEL = Object.freeze({ known: '已掌握', fuzzy: '模糊', new: '陌生' })
export const MARK_TONE = Object.freeze({ known: 'success', fuzzy: 'warning', new: 'danger' })

export const TOPIC_LABEL = Object.freeze({
  daily: '日常', society: '社会', thinking: '思维', nature: '自然', work: '工作', health: '健康',
  education: '教育', emotion: '情感', science: '科学', travel: '旅行', economy: '经济', arts: '艺术',
  technology: '科技', government: '政府', city: '城市', environment: '环境', history: '历史',
  sport: '运动', media: '媒体',
})

export const CEFR_LEVELS = Object.freeze(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'])

const EXCHANGE_LABELS = Object.freeze({
  p: '过去式', d: '过去分词', i: '现在分词', 3: '第三人称单数', s: '复数', r: '比较级', t: '最高级', 0: '原形', 1: '原形',
})

const MAX_HISTORY_PER_WORD = 20

export function emptyReadingState() {
  return { version: 2, favorites: [], autoQueued: [], paused: {}, marks: {}, items: {}, history: {} }
}

function appendHistory(history, id, event) {
  const list = Array.isArray(history[id]) ? history[id] : []
  return { ...history, [id]: [...list, event].slice(-MAX_HISTORY_PER_WORD) }
}

/** Compact snapshot kept for the review queue so it never needs the full bank. */
export function snapshotOf(entry) {
  const snap = { w: String(entry?.w || ''), zh: String(entry?.zh || '') }
  if (entry?.ipa) snap.ipa = String(entry.ipa)
  if (entry?.ipaUs) snap.ipaUs = String(entry.ipaUs)
  if (entry?.atlas) snap.atlas = 1
  return snap
}

/**
 * Normalise whatever is stored under `vocabulary.reading` into v2 shape.
 * Legacy v1 data (no `version: 2`) keeps bookmarks in `favorites`, migrates
 * non-`known` legacy `favorites` into `autoQueued` so previously queued items
 * are preserved, and stops `known` words from staying stuck in auto-review.
 */
export function normalizeReadingState(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const marks = {}
  for (const [id, mark] of Object.entries(raw.marks && typeof raw.marks === 'object' && !Array.isArray(raw.marks) ? raw.marks : {})) {
    const level = typeof mark === 'string' ? mark : mark?.level
    if (!READING_MARKS.includes(level)) continue
    marks[id] = { level, at: Number(mark?.at) || 0 }
  }
  const items = {}
  for (const [id, snap] of Object.entries(raw.items && typeof raw.items === 'object' && !Array.isArray(raw.items) ? raw.items : {})) {
    if (!snap || typeof snap !== 'object' || !snap.w) continue
    items[id] = snapshotOf(snap)
  }
  const rawFavorites = Array.isArray(raw.favorites)
    ? [...new Set(raw.favorites.filter(id => typeof id === 'string' && items[id]))]
    : []
  const paused = {}
  for (const [id, flag] of Object.entries(raw.paused && typeof raw.paused === 'object' && !Array.isArray(raw.paused) ? raw.paused : {})) {
    if (!flag) continue
    paused[id] = typeof flag === 'number' ? flag : Number(flag?.at) || 1
  }
  const history = {}
  for (const [id, list] of Object.entries(raw.history && typeof raw.history === 'object' && !Array.isArray(raw.history) ? raw.history : {})) {
    if (!Array.isArray(list)) continue
    const cleaned = list
      .filter(ev => ev && typeof ev === 'object' && typeof ev.action === 'string')
      .map(ev => ({
        at: Number(ev.at) || 0,
        action: ev.action,
        ...(READING_MARKS.includes(ev.level) ? { level: ev.level } : {}),
        ...(Number.isFinite(ev.latencyMs) ? { latencyMs: Math.round(ev.latencyMs) } : {}),
        ...(typeof ev.mode === 'string' ? { mode: ev.mode } : {}),
      }))
      .slice(-MAX_HISTORY_PER_WORD)
    if (cleaned.length) history[id] = cleaned
  }

  let autoQueued
  if (raw.version === 2 && Array.isArray(raw.autoQueued)) {
    autoQueued = [...new Set(raw.autoQueued.filter(id => typeof id === 'string' && items[id]))]
  } else {
    // Legacy v1 migration: keep bookmarks untouched; auto-queue non-known legacy entries.
    autoQueued = rawFavorites.filter(id => marks[id]?.level !== 'known')
    for (const [id, mark] of Object.entries(marks)) {
      if ((mark.level === 'fuzzy' || mark.level === 'new') && items[id] && !autoQueued.includes(id)) {
        autoQueued.push(id)
      }
    }
  }

  return { version: 2, favorites: rawFavorites, autoQueued, paused, marks, items, history }
}

/** True when a word should actively appear in spaced review (queued and not paused). */
export function isReadingWordInReview(state, id) {
  const normalized = normalizeReadingState(state)
  return normalized.autoQueued.includes(id) && !normalized.paused[id]
}

/**
 * Mark a word 已掌握 / 模糊 / 陌生.
 * - Does NOT touch user bookmarks (`favorites`).
 * - `fuzzy` / `new` automatically enter `autoQueued` and unpause.
 * - `known` removes the word from `autoQueued` (mastered words stop flooding due review).
 * - Always appends to `history` (preserving learning trace even if unstarred).
 */
export function applyReadingMark(state, entry, level, at = Date.now(), meta = {}) {
  if (!READING_MARKS.includes(level) || !entry?.w) return normalizeReadingState(state)
  const next = normalizeReadingState(state)
  const id = entry.w
  const items = { ...next.items, [id]: { ...(next.items[id] || {}), ...snapshotOf(entry) } }
  const marks = { ...next.marks, [id]: { level, at } }
  const paused = { ...next.paused }
  let autoQueued = next.autoQueued
  if (level === 'known') {
    autoQueued = autoQueued.filter(item => item !== id)
  } else {
    if (!autoQueued.includes(id)) autoQueued = [...autoQueued, id]
    delete paused[id]
  }
  const event = { at, action: 'mark', level }
  if (Number.isFinite(meta.latencyMs)) event.latencyMs = Math.round(meta.latencyMs)
  if (typeof meta.mode === 'string') event.mode = meta.mode
  const history = appendHistory(next.history, id, event)
  return { ...next, autoQueued, paused, marks, items, history }
}

/** Remove the level mark while preserving bookmarks, queue status and learning history. */
export function clearReadingMark(state, id, at = Date.now()) {
  const next = normalizeReadingState(state)
  const marks = { ...next.marks }
  const hadMark = !!marks[id]
  delete marks[id]
  const history = hadMark ? appendHistory(next.history, id, { at, action: 'clear-mark' }) : next.history
  const stillReferenced = next.favorites.includes(id) || next.autoQueued.includes(id) || !!next.paused[id] || !!history[id]?.length
  if (stillReferenced) return { ...next, marks, history }
  const items = { ...next.items }
  delete items[id]
  return { ...next, marks, items, history }
}

/**
 * User bookmark toggle ONLY. Never alters mastery level, auto-review queue,
 * paused status, or learning history.
 */
export function toggleReadingFavorite(state, entry, at = Date.now()) {
  if (!entry?.w) return normalizeReadingState(state)
  const next = normalizeReadingState(state)
  const id = entry.w
  if (next.favorites.includes(id)) {
    const favorites = next.favorites.filter(item => item !== id)
    const history = appendHistory(next.history, id, { at, action: 'unstar' })
    return { ...next, favorites, history }
  }
  return {
    ...next,
    favorites: [...next.favorites, id],
    items: { ...next.items, [id]: { ...(next.items[id] || {}), ...snapshotOf(entry) } },
    history: appendHistory(next.history, id, { at, action: 'star' }),
  }
}

/** Pause or resume spaced review for a word without clearing bookmarks, marks or history. */
export function toggleReadingPaused(state, entry, at = Date.now()) {
  const id = typeof entry === 'string' ? entry : entry?.w
  if (!id) return normalizeReadingState(state)
  const next = normalizeReadingState(state)
  const paused = { ...next.paused }
  const items = typeof entry === 'object' && entry?.w
    ? { ...next.items, [id]: { ...(next.items[id] || {}), ...snapshotOf(entry) } }
    : next.items
  let action
  if (paused[id]) {
    delete paused[id]
    action = 'resume-review'
  } else {
    paused[id] = at
    action = 'pause-review'
  }
  return { ...next, paused, items, history: appendHistory(next.history, id, { at, action }) }
}

/** Explicitly add or remove a word from the spaced-review queue independent of bookmarking. */
export function setReadingQueued(state, entry, queued, at = Date.now()) {
  const id = typeof entry === 'string' ? entry : entry?.w
  if (!id) return normalizeReadingState(state)
  const next = normalizeReadingState(state)
  const items = typeof entry === 'object' && entry?.w
    ? { ...next.items, [id]: { ...(next.items[id] || {}), ...snapshotOf(entry) } }
    : next.items
  const paused = { ...next.paused }
  let autoQueued = next.autoQueued
  if (queued) {
    if (!autoQueued.includes(id)) autoQueued = [...autoQueued, id]
    delete paused[id]
  } else {
    autoQueued = autoQueued.filter(item => item !== id)
  }
  return {
    ...next,
    autoQueued,
    paused,
    items,
    history: appendHistory(next.history, id, { at, action: queued ? 'queue-add' : 'queue-remove' }),
  }
}

/**
 * Accent-aware IPA display labels.
 * Non-Atlas entries come from ipa-dict `en_US` (American IPA) — never display
 * them unlabelled alongside Atlas UK IPA.
 */
export function ipaDisplay(entry) {
  if (!entry?.ipa) return { primary: null, secondary: null }
  if (entry.atlas) {
    return {
      primary: { label: 'UK', value: String(entry.ipa) },
      secondary: entry.ipaUs ? { label: 'US', value: String(entry.ipaUs) } : null,
    }
  }
  if (entry.ipaUs) {
    return {
      primary: { label: 'UK', value: String(entry.ipa) },
      secondary: { label: 'US', value: String(entry.ipaUs) },
    }
  }
  // No atlas flag and no ipaUs: sourced from ipa-dict en_US.
  return { primary: { label: 'US', value: String(entry.ipa) }, secondary: null }
}

/** Lower rank = more frequent in general BNC/COCA corpora (NOT IELTS exam frequency). */
export function frequencyRank(entry) {
  const values = [entry?.bnc, entry?.frq].filter(value => Number.isFinite(value) && value > 0)
  return values.length ? Math.min(...values) : Infinity
}

/**
 * Count how many times each reading-bank word actually appears in the
 * learner's practiced reading mistake records (honest personal frequency).
 */
export function computeUserWordCounts(records = []) {
  const counts = {}
  for (const record of records || []) {
    if (record?.domain !== 'ielts' || record?.module !== 'reading') continue
    const parts = [record.questionSummary, record.correctAnswer, record.reflection, record.locationHint, record.evidence]
    for (const pair of record.synonyms || []) parts.push(pair?.question, pair?.passage)
    const text = parts.filter(Boolean).join(' ')
    const tokens = new Set(String(text).toLowerCase().replace(/[^a-z' -]+/g, ' ').split(/\s+/).map(token => token.replace(/^['-]+|['-]+$/g, '')).filter(token => token.length > 3))
    for (const token of tokens) counts[token] = (counts[token] || 0) + 1
  }
  return counts
}

/**
 * Transparent composite priority score with explicit reasons. Never fabricates
 * official IELTS exam frequency: every point comes from verifiable fields.
 */
export function recommendationScore(entry, { reading = {}, userCounts = {} } = {}) {
  const reasons = []
  let score = 0
  if (entry?.awl) {
    const pts = entry.awl <= 5 ? 30 : 24
    score += pts
    reasons.push({ label: `AWL 子表 ${entry.awl}`, points: pts })
  }
  if (entry?.ielts) {
    score += 18
    reasons.push({ label: 'ECDICT 雅思标签', points: 18 })
  }
  const rank = frequencyRank(entry)
  if (Number.isFinite(rank)) {
    const pts = rank <= 1500 ? 25 : rank <= 3500 ? 20 : rank <= 6000 ? 14 : rank <= 10000 ? 8 : 3
    score += pts
    reasons.push({ label: `通用词频 #${rank}`, points: pts })
  }
  const userHits = Number(userCounts?.[entry?.w]) || 0
  if (userHits > 0) {
    const pts = Math.min(40, userHits * 20)
    score += pts
    reasons.push({ label: `个人复盘出现 ${userHits} 次`, points: pts })
  }
  const level = reading?.marks?.[entry?.w]?.level
  if (level === 'new') { score += 18; reasons.push({ label: '标记：陌生', points: 18 }) }
  else if (level === 'fuzzy') { score += 14; reasons.push({ label: '标记：模糊', points: 14 }) }
  else if (level === 'known') { score -= 25; reasons.push({ label: '已掌握（降权）', points: -25 }) }
  return { score, reasons }
}

/** Turn ECDICT exchange codes (d:abandoned/p:abandoned/i:abandoning) into readable text. */
export function formatForms(exchange) {
  if (!exchange) return ''
  const order = ['p', 'd', 'i', '3', 's', 'r', 't', '0', '1']
  const parts = String(exchange).split('/').map(part => {
    const [code, ...rest] = part.split(':')
    return { code, value: rest.join(':').trim() }
  })
  const byValue = new Map()
  for (const code of order) {
    for (const part of parts) {
      if (part.code !== code || !part.value) continue
      const entry = byValue.get(part.value) || { labels: [], rank: order.indexOf(code) }
      const label = EXCHANGE_LABELS[code]
      if (!entry.labels.includes(label)) entry.labels.push(label)
      byValue.set(part.value, entry)
    }
  }
  return [...byValue.entries()]
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([value, entry]) => `${entry.labels.join(' / ')} ${value}`)
    .join(' · ')
}

export function firstSense(entry) {
  return Array.isArray(entry?.senses) && entry.senses.length ? entry.senses[0] : null
}

export function englishGloss(entry) {
  return firstSense(entry)?.e || ''
}

export function rootClassLabel(value) {
  const text = String(value || '')
  if (text === 'root') return '词根'
  if (text === 'prefix') return '前缀'
  if (text.includes('suffix')) {
    const kind = text.replace(/-forming suffix/, '').replace(/\band\b/g, '/').replace(/-/g, ' ')
    const map = { noun: '名词', adjective: '形容词', verb: '动词', adverb: '副词' }
    const parts = kind.split('/').map(part => map[part.trim()] || part.trim()).filter(Boolean)
    return `${parts.join(' / ')}后缀`
  }
  return text || '词根'
}

function matchesQuery(entry, needle) {
  if (entry.w.includes(needle)) return true
  if (String(entry.zh || '').toLowerCase().includes(needle)) return true
  if (String(entry.tip || '').toLowerCase().includes(needle)) return true
  for (const sense of entry.senses || []) {
    if (String(sense.z || '').toLowerCase().includes(needle) || String(sense.e || '').toLowerCase().includes(needle)) return true
  }
  for (const col of entry.col || []) {
    if (String(col.p || '').toLowerCase().includes(needle) || String(col.z || '').toLowerCase().includes(needle)) return true
  }
  for (const ex of entry.ex || []) {
    if (String(ex.e || '').toLowerCase().includes(needle) || String(ex.z || '').toLowerCase().includes(needle)) return true
  }
  for (const list of [entry.syn, entry.ant, entry.fam]) {
    if (list?.some(item => String(item).toLowerCase().includes(needle))) return true
  }
  return false
}

/**
 * Filter and sort the bank. `mark` accepts all | unmarked | favorites | queued | paused | known | fuzzy | new.
 * `sort` accepts recommended | freq | alpha | awl.
 */
export function filterReadingBank(bank, options = {}, reading = {}, extra = {}) {
  const { query = '', source = 'all', topic = 'all', cefr = 'all', awl = 'all', mark = 'all', sort = 'freq' } = options
  const needle = String(query || '').trim().toLowerCase()
  const state = normalizeReadingState(reading)
  const marks = state.marks
  const favorites = new Set(state.favorites)
  const queued = new Set(state.autoQueued)
  const userCounts = extra?.userCounts || {}
  const list = []
  for (const entry of bank || []) {
    if (source === 'ielts' && !entry.ielts) continue
    if (source === 'awl' && !entry.awl) continue
    if (source === 'atlas' && !entry.ex) continue
    if (topic !== 'all' && entry.topic !== topic) continue
    if (cefr !== 'all' && entry.cefr !== cefr) continue
    if (awl !== 'all' && entry.awl !== Number(awl)) continue
    if (mark === 'favorites' && !favorites.has(entry.w)) continue
    if (mark === 'queued' && !(queued.has(entry.w) && !state.paused[entry.w])) continue
    if (mark === 'paused' && !state.paused[entry.w]) continue
    if (mark === 'unmarked' && marks[entry.w]) continue
    if (READING_MARKS.includes(mark) && marks[entry.w]?.level !== mark) continue
    if (needle && !matchesQuery(entry, needle)) continue
    list.push(entry)
  }
  const byAlpha = (a, b) => a.w.localeCompare(b.w, 'en')
  const matchRank = entry => (!needle ? 0 : entry.w === needle ? 0 : entry.w.startsWith(needle) ? 1 : 2)
  if (sort === 'alpha') {
    list.sort((a, b) => matchRank(a) - matchRank(b) || byAlpha(a, b))
  } else if (sort === 'awl') {
    list.sort((a, b) => matchRank(a) - matchRank(b) || (a.awl || 99) - (b.awl || 99) || frequencyRank(a) - frequencyRank(b) || byAlpha(a, b))
  } else if (sort === 'recommended') {
    const scoreMap = new Map()
    for (const entry of list) scoreMap.set(entry.w, recommendationScore(entry, { reading: state, userCounts }).score)
    list.sort((a, b) => matchRank(a) - matchRank(b) || scoreMap.get(b.w) - scoreMap.get(a.w) || frequencyRank(a) - frequencyRank(b) || byAlpha(a, b))
  } else {
    list.sort((a, b) => matchRank(a) - matchRank(b) || frequencyRank(a) - frequencyRank(b) || byAlpha(a, b))
  }
  return list
}

/** Counts used by the header, filters and learning-profile panel. */
export function readingOverview(bank, reading) {
  const state = normalizeReadingState(reading)
  const total = (bank || []).length
  const counts = { known: 0, fuzzy: 0, new: 0 }
  for (const mark of Object.values(state.marks)) if (counts[mark.level] != null) counts[mark.level] += 1
  const queued = state.autoQueued.filter(id => !state.paused[id]).length
  const paused = Object.keys(state.paused).length
  return {
    total,
    known: counts.known,
    fuzzy: counts.fuzzy,
    new: counts.new,
    marked: counts.known + counts.fuzzy + counts.new,
    unmarked: Math.max(0, total - (counts.known + counts.fuzzy + counts.new)),
    favorites: state.favorites.length,
    queued,
    paused,
  }
}

/** Unique values present in the bank, for compact filter selects. */
export function bankFacets(bank) {
  const topics = new Set()
  const cefr = new Set()
  for (const entry of bank || []) {
    if (entry.topic) topics.add(entry.topic)
    if (entry.cefr) cefr.add(entry.cefr)
  }
  return {
    topics: Object.keys(TOPIC_LABEL).filter(topic => topics.has(topic)).concat([...topics].filter(topic => !TOPIC_LABEL[topic]).sort()),
    cefr: CEFR_LEVELS.filter(level => cefr.has(level)),
  }
}

/**
 * Link reading-review mistakes back to the word bank: pulls headwords that
 * appear in the learner's wrong reading records so they can be reviewed/marked.
 */
export function linkedReadingWords(bank, records = [], limit = 12) {
  const known = new Set((bank || []).map(entry => entry.w))
  const counts = computeUserWordCounts(records)
  return Object.entries(counts)
    .filter(([word]) => known.has(word))
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, 'en'))
    .slice(0, limit)
}
