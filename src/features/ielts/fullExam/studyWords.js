// Pure helpers + local persistence for post-exam word review (Gloss).
// Glossary shape (private mediatex dictionary):
//   exam.glossary: { [lowercaseWord]: [shortChinese, ipa?, band?] }
//   band 1 = basic (never auto-marked), 2 = academic, 3 = uncommon.
// Persistence reuses the existing app vocabulary schema when safe:
//   localStorage 'irl-ielts-vocabulary' -> { reading: { version:2, favorites,
//   marks:{word:{level:'known'}}, items:{word:{w,zh,ipa?}}, ... } }
// plus a small own-key mirror for timestamps/recent ordering. Nothing is
// written until the learner explicitly clicks a control. No network, no
// speech, no private data reads beyond the learner's own local word state.

import {
  normalizeReadingState,
  toggleReadingFavorite,
  applyReadingMark,
  clearReadingMark,
} from '../domain/readingBank.js'

export const STUDY_WORDS_STORAGE_KEY = 'irl-full-exam-study-words:v1'
export const VOCAB_STORAGE_KEY = 'irl-ielts-vocabulary'

/** Normalise a surface word for lookup: curly apostrophe -> straight, lower-case. */
export function normalizeWord(raw) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[‘’]/g, "'").toLowerCase().replace(/^-+|-+$/g, '')
}

/** Candidate dictionary keys for a surface form, most specific first. */
export function lookupCandidates(raw) {
  const w = normalizeWord(raw)
  if (!w) return []
  const out = []
  const push = v => { if (v && !out.includes(v)) out.push(v) }
  push(w)
  // possessive / contraction tail: children's -> children, harbour's -> harbour
  if (w.endsWith("'s")) push(w.slice(0, -2))
  const base = w.endsWith("'s") ? w.slice(0, -2) : w
  // plural / verb inflections (conservative, dictionary hit still required)
  if (base.endsWith('ies') && base.length > 3) push(base.slice(0, -3) + 'y')
  if (base.endsWith('ves') && base.length > 3) { push(base.slice(0, -3) + 'fe'); push(base.slice(0, -3) + 'f') }
  if (/(oes|ches|shes|sses|xes|zes)$/.test(base)) push(base.slice(0, -2))
  if (base.endsWith('es') && base.length > 2) push(base.slice(0, -2))
  if (base.endsWith('s') && !base.endsWith('ss') && base.length > 1) push(base.slice(0, -1))
  if (base.endsWith('ied') && base.length > 3) push(base.slice(0, -3) + 'y')
  if (base.endsWith('ed') && base.length > 2) { push(base.slice(0, -1)); push(base.slice(0, -2)) }
  if (base.endsWith('ing') && base.length > 4) {
    push(base.slice(0, -3)); push(base.slice(0, -3) + 'e')
    const stem = base.slice(0, -3)
    if (stem.length >= 2 && stem[stem.length - 1] === stem[stem.length - 2]) push(stem.slice(0, -1))
  }
  if (base.endsWith('ier') && base.length > 3) push(base.slice(0, -3) + 'y')
  if (base.endsWith('iest') && base.length > 4) push(base.slice(0, -4) + 'y')
  if (base.endsWith('er') && base.length > 3) push(base.slice(0, -2))
  if (base.endsWith('est') && base.length > 4) push(base.slice(0, -3))
  return out
}

/** Parse one glossary value into { zh, ipa, band } (band 0 = unknown/basic-1 handling by caller). */
export function parseGlossEntry(value) {
  if (!Array.isArray(value)) return null
  const zh = typeof value[0] === 'string' ? value[0].trim() : ''
  if (!zh) return null
  const ipa = typeof value[1] === 'string' && value[1].trim() ? value[1].trim() : ''
  const band = Number(value[2])
  return { zh, ipa, band: Number.isFinite(band) ? Math.min(3, Math.max(1, Math.round(band))) : 0 }
}

/**
 * Resolve a surface word against glossary.
 * Returns { key, surface, zh, ipa, band } or null.
 */
export function resolveGloss(glossary, raw) {
  if (!glossary || typeof glossary !== 'object') return null
  const surface = normalizeWord(raw)
  if (!surface) return null
  for (const key of lookupCandidates(surface)) {
    if (Object.prototype.hasOwnProperty.call(glossary, key)) {
      const parsed = parseGlossEntry(glossary[key])
      if (parsed) return { key, surface, ...parsed }
    }
    // glossary keys are documented lowercase; tolerate mixed-case keys once
    const rawKey = Object.keys(glossary).find(k => normalizeWord(k) === key)
    if (rawKey) {
      const parsed = parseGlossEntry(glossary[rawKey])
      if (parsed) return { key, surface, ...parsed }
    }
  }
  return null
}

/** should this glossed word get the dotted academic/uncommon underline? */
export function isAutoMarked(resolved, knownWords) {
  if (!resolved) return false
  if (!(resolved.band === 2 || resolved.band === 3)) return false // band 1 basic / unknown never auto-marked
  const known = knownWords instanceof Set ? knownWords : new Set(knownWords || [])
  return !known.has(resolved.key)
}

const WORD_RE = /[A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z]/g

/** Tokenise text into word / separator tokens with original offsets. */
export function tokenize(text) {
  const src = typeof text === 'string' ? text : ''
  const tokens = []
  let last = 0
  WORD_RE.lastIndex = 0
  let m
  while ((m = WORD_RE.exec(src)) !== null) {
    if (m.index > last) tokens.push({ text: src.slice(last, m.index), start: last, end: m.index, isWord: false })
    tokens.push({ text: m[0], start: m.index, end: m.index + m[0].length, isWord: true })
    last = m.index + m[0].length
  }
  if (last < src.length) tokens.push({ text: src.slice(last), start: last, end: src.length, isWord: false })
  return tokens
}

function buildNormalized(text) {
  // Keep [a-z0-9'] and single spaces; drop other punctuation; map to original offsets.
  const src = typeof text === 'string' ? text : ''
  let norm = ''
  const map = [] // norm index -> orig index
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (ch === '‘' || ch === '’') { norm += "'"; map.push(i); continue }
    const low = ch.toLowerCase()
    if (/[a-z0-9']/.test(low)) { norm += low; map.push(i); continue }
    if (/\s/.test(ch)) {
      if (norm && !norm.endsWith(' ')) { norm += ' '; map.push(i) }
      continue
    }
    // other punctuation dropped (so focus matches across , . ; : etc.)
  }
  return { norm: norm.trim(), map }
}

/**
 * Find focusText in text robustly across casing/punctuation/apostrophe style.
 * Returns [start, end) in original offsets, or null. Never invents a match:
 * falls back to a whole-word token-sequence match only.
 */
export function findFocusRange(text, focusText) {
  if (typeof text !== 'string' || typeof focusText !== 'string' || !focusText.trim()) return null
  const a = buildNormalized(text)
  const b = buildNormalized(focusText)
  if (!b.norm) return null
  const idx = a.norm.indexOf(b.norm)
  if (idx >= 0) {
    const start = a.map[idx]
    const lastNorm = idx + b.norm.length - 1
    const endOrig = a.map[lastNorm]
    if (start != null && endOrig != null) return [start, endOrig + 1]
  }
  // Token-sequence fallback (handles dropped punctuation at boundaries)
  const textWords = tokenize(text).filter(t => t.isWord)
  const focusWords = tokenize(focusText).filter(t => t.isWord).map(t => normalizeWord(t.text))
  if (!focusWords.length || focusWords.length > textWords.length) return null
  const norm = textWords.map(t => normalizeWord(t.text))
  for (let i = 0; i + focusWords.length <= norm.length; i++) {
    if (focusWords.every((w, j) => norm[i + j] === w)) {
      return [textWords[i].start, textWords[i + focusWords.length - 1].end]
    }
  }
  return null
}

// ---------------------------------------------------------------- storage ---
function defaultStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}
function readJson(storage, key) {
  try {
    const raw = storage?.getItem?.(key)
    if (!raw) return null
    const v = JSON.parse(raw)
    return v && typeof v === 'object' ? v : null
  } catch { return null }
}
function writeJson(storage, key, value) {
  try { storage?.setItem?.(key, JSON.stringify(value)) } catch { /* full/blocked: keep in-memory UI state */ }
}
function entrySnapshot(resolved) {
  if (!resolved?.key) return null
  return { w: resolved.key, zh: resolved.zh, ...(resolved.ipa ? { ipa: resolved.ipa } : {}) }
}

/**
 * Read learner word state: own mirror merged with existing vocab reading state.
 * favorites: [{word, zh, ipa, band, at}] recent-first; known: Set<string> (keys).
 */
export function readStudyState(storage = defaultStorage()) {
  const own = readJson(storage, STUDY_WORDS_STORAGE_KEY) || {}
  const favMap = new Map()
  const known = new Set()
  const addFav = (word, zh = '', ipa = '', band = 0, at = 0) => {
    const key = normalizeWord(word)
    if (!key) return
    const prev = favMap.get(key)
    favMap.set(key, { word: key, zh: zh || prev?.zh || '', ipa: ipa || prev?.ipa || '', band: band || prev?.band || 0, at: at || prev?.at || 0 })
  }
  if (Array.isArray(own.favorites)) for (const f of own.favorites) {
    if (typeof f === 'string') addFav(f)
    else if (f && typeof f === 'object') addFav(f.word || f.w, f.zh, f.ipa, f.band, f.at)
  }
  if (Array.isArray(own.known)) for (const w of own.known) { const k = normalizeWord(w); if (k) known.add(k) }
  // existing app vocabulary (reading bank) — read-only schema reuse
  const vocab = readJson(storage, VOCAB_STORAGE_KEY) || {}
  const reading = normalizeReadingState(vocab.reading)
  for (const id of reading.favorites) {
    const item = reading.items[id] || {}
    addFav(id, item.zh, item.ipa, 0, 0)
  }
  for (const [id, mark] of Object.entries(reading.marks)) if (mark?.level === 'known') known.add(id)
  const favorites = [...favMap.values()].sort((a, b) => (b.at || 0) - (a.at || 0))
  return { favorites, known }
}

function writeOwnState(storage, state) {
  writeJson(storage, STUDY_WORDS_STORAGE_KEY, {
    favorites: state.favorites,
    known: [...state.known],
  })
}
function updateVocabReading(storage, mutator) {
  const vocab = readJson(storage, VOCAB_STORAGE_KEY) || {}
  const nextReading = mutator(normalizeReadingState(vocab.reading))
  writeJson(storage, VOCAB_STORAGE_KEY, { ...vocab, reading: nextReading })
  return nextReading
}

/** Toggle favorite (explicit user action only). Returns fresh state. */
export function toggleStudyFavorite(resolved, storage = defaultStorage()) {
  const snap = entrySnapshot(resolved)
  if (!snap) return readStudyState(storage)
  if (!storage) return readStudyState(storage)
  const at = Date.now()
  const wasFavorite = readStudyState(storage).favorites.some(f => f.word === snap.w)
  updateVocabReading(storage, st => toggleReadingFavorite(st, snap, at))
  const fresh = readStudyState(storage)
  // Own mirror must reflect the toggle outcome (removal included), with a
  // timestamp for recent-first ordering when adding.
  const favorites = wasFavorite
    ? fresh.favorites.filter(f => f.word !== snap.w)
    : [{ word: snap.w, zh: resolved.zh, ipa: resolved.ipa || '', band: resolved.band || 0, at },
       ...fresh.favorites.filter(f => f.word !== snap.w)]
  const next = { favorites, known: fresh.known }
  writeOwnState(storage, next)
  // Re-read through the merge so callers see exactly what persisted state reports;
  // the own mirror written above already encodes the removal/addition.
  return next
}

/** Set/clear 已认识 override (explicit user action only). Returns fresh state. */
export function setStudyKnown(resolvedOrWord, knownFlag, storage = defaultStorage()) {
  const key = typeof resolvedOrWord === 'string' ? normalizeWord(resolvedOrWord) : resolvedOrWord?.key
  if (!key) return readStudyState(storage)
  const resolved = typeof resolvedOrWord === 'object' ? resolvedOrWord : null
  const snap = resolved ? entrySnapshot(resolved) : { w: key, zh: '' }
  const at = Date.now()
  if (storage) {
    if (knownFlag) updateVocabReading(storage, st => applyReadingMark(st, snap.w && snap.zh ? snap : { ...snap, zh: snap.zh || key }, 'known', at))
    else updateVocabReading(storage, st => clearReadingMark(st, key, at))
    const next = readStudyState(storage)
    if (knownFlag) next.known.add(key); else next.known.delete(key)
    writeOwnState(storage, next)
    return next
  }
  return readStudyState(storage)
}

export function isStudyFavorite(state, key) {
  const k = normalizeWord(key)
  return !!state?.favorites?.some(f => f.word === k)
}
export function isStudyKnown(state, key) {
  const k = normalizeWord(key)
  return !!state?.known?.has?.(k)
}
