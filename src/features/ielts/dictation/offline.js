// Offline neural voice pack bridge (macOS native `bank` handler, op `wordClip`).
// Clips live in ~/Library/Application Support/IELTS Review Lab/voices-v1 as
// <hash>-<REGION>.mp3 plus index.json.
// Includes a bounded in-memory LRU cache to cut replay / switching latency.

const MAX_CACHE_ENTRIES = 64
const clipCache = new Map()

function cacheKey(word, region) {
  return `${region}:${word}`
}

function getCached(word, region) {
  const key = cacheKey(word, region)
  if (!clipCache.has(key)) return null
  const value = clipCache.get(key)
  // Refresh LRU recency.
  clipCache.delete(key)
  clipCache.set(key, value)
  return value
}

function setCached(word, region, data) {
  if (!data) return
  const key = cacheKey(word, region)
  if (clipCache.has(key)) clipCache.delete(key)
  clipCache.set(key, data)
  if (clipCache.size > MAX_CACHE_ENTRIES) {
    const oldest = clipCache.keys().next().value
    if (oldest !== undefined) clipCache.delete(oldest)
  }
}

export function clearOfflineCache() {
  clipCache.clear()
}

export function offlineBridge() {
  return typeof window !== 'undefined' ? window.webkit?.messageHandlers?.bank : null
}

export function offlineAvailable() {
  return !!(offlineBridge() && typeof window !== 'undefined' && window.Audio)
}

/** Ask the native side whether index.json and every referenced clip are present. */
export async function probeOffline() {
  const bank = offlineBridge()
  if (!bank) return { checked: true, ready: false, words: 0, clips: 0, reason: 'no-bridge' }
  try {
    const raw = await bank.postMessage({ op: 'wordBank' })
    const info = raw ? JSON.parse(raw) : null
    return {
      checked: true,
      ready: !!info?.ready,
      words: Number(info?.words) || 0,
      clips: Number(info?.clips) || 0,
      reason: info?.reason || '',
    }
  } catch {
    return { checked: true, ready: false, words: 0, clips: 0, reason: 'probe-failed' }
  }
}

async function fetchClip(word, region) {
  const bank = offlineBridge()
  if (!bank) return ''
  const norm = String(word || '').trim().replace(/\s+/g, ' ').toLowerCase()
  if (!norm) return ''
  const hit = getCached(norm, region)
  if (hit) return hit
  const data = await bank.postMessage({ op: 'wordClip', word: norm, region })
  if (data) setCached(norm, region, data)
  return data || ''
}

/** Best-effort preload for upcoming words so rapid card switching feels instant. */
export function preloadOffline(words = [], accent = 'en-US') {
  if (!offlineBridge()) return
  const region = String(accent || 'en-US').split('-')[1] || 'US'
  for (const word of (words || []).slice(0, 6)) {
    const norm = String(word || '').trim().replace(/\s+/g, ' ').toLowerCase()
    if (!norm || getCached(norm, region)) continue
    fetchClip(norm, region).catch(() => {})
  }
}

export function playOffline(text, accent, rate, start, end, fallback, error) {
  const bank = offlineBridge()
  if (!bank || !window.Audio) {
    fallback()
    return () => {}
  }
  let stopped = false, playing = false, audio
  const stop = () => {
    stopped = true
    clearTimeout(timeout)
    if (audio) {
      audio.onplaying = audio.onended = audio.onerror = null
      audio.pause()
      audio = null
    }
  }
  const fail = () => {
    if (stopped) return
    stop()
    if (playing) error()
    else fallback()
  }
  const timeout = setTimeout(fail, 3000)
  async function load() {
    const word = String(text || '').trim().replace(/\s+/g, ' ').toLowerCase()
    const region = String(accent || 'en-US').split('-')[1] || 'US'
    const data = await fetchClip(word, region)
    if (stopped) return
    if (!data) return fail()
    audio = new Audio('data:audio/mpeg;base64,' + data)
    audio.playbackRate = rate
    audio.onplaying = () => {
      if (playing || stopped) return
      clearTimeout(timeout)
      playing = true
      start()
    }
    audio.onended = () => {
      if (stopped) return
      if (!playing) return fail()
      stop()
      end()
    }
    audio.onerror = fail
    await audio.play()
  }
  load().catch(fail)
  return stop
}

/**
 * Speak through the offline pack when the native bridge exists; otherwise (or
 * when the clip is missing) call `fallback`. Returns a stop handle.
 */
export function speakOfflineFirst(text, { word, accent = 'en-US', rate = 1, onStart, onEnd, onError, onFallback } = {}) {
  if (!offlineAvailable()) {
    onFallback?.('no-bridge')
    return () => {}
  }
  return playOffline(
    word || text,
    accent,
    rate,
    () => onStart?.(),
    () => onEnd?.(),
    () => onFallback?.('missing-clip'),
    () => onError?.(),
  )
}
