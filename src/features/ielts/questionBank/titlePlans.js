// Strict, deterministic validation for hand-selected listening/reading
// title plans. Pure data only: unknown fields are stripped and nothing
// here renders HTML or touches the network/clipboard/storage.

const MAX_GROUPS = 40
const MAX_ID_LEN = 32
const MAX_TIER_LEN = 32
const MAX_TITLE_LEN = 200
function hasControlChar(s) {
  for (const ch of s) {
    const code = ch.codePointAt(0)
    if (code < 32 || code === 127) return true
  }
  return false
}

function boundedString(value, max) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > max || hasControlChar(trimmed)) return null
  return trimmed
}

function finiteMean(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  if (value < 0 || value > 100) return undefined
  return value
}

function sanitizeTitles(value, expected) {
  if (!Array.isArray(value) || value.length !== expected) return null
  const out = []
  for (const item of value) {
    const title = boundedString(item, MAX_TITLE_LEN)
    if (title === null) return null
    out.push(title)
  }
  return out
}

function sanitizeSet(raw, seenIds) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = boundedString(raw.id, MAX_ID_LEN)
  if (id === null || seenIds.has(id)) return null
  const listening = sanitizeTitles(raw.listening, 4)
  if (!listening) return null
  const reading = sanitizeTitles(raw.reading, 3)
  if (!reading) return null
  seenIds.add(id)
  // Only known fields survive; every other field is dropped.
  const set = { id, listening, reading }
  const tier = boundedString(raw.tier, MAX_TIER_LEN)
  if (tier !== null) set.tier = tier
  const listeningMean = finiteMean(raw.listeningMean)
  if (listeningMean !== undefined) set.listeningMean = listeningMean
  const readingMean = finiteMean(raw.readingMean)
  if (readingMean !== undefined) set.readingMean = readingMean
  return set
}

export function sanitizeTitlePlans(input) {
  let data = input
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data)
    } catch {
      return null
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  if (data.version !== 1) return null
  if (!Array.isArray(data.sets) || data.sets.length < 1 || data.sets.length > MAX_GROUPS) return null
  const seenIds = new Set()
  const sets = []
  for (const raw of data.sets) {
    const set = sanitizeSet(raw, seenIds)
    if (!set) return null
    sets.push(set)
  }
  if (!sets.length) return null
  return { version: 1, sets }
}

export function parseTitlePlansJson(text) {
  if (typeof text !== 'string' || !text.trim()) return null
  return sanitizeTitlePlans(text)
}

export function planTitles(set) {
  if (!set) return []
  return [...set.listening, ...set.reading]
}

export { MAX_GROUPS }
