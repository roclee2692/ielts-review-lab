// Local speech synthesis only. No network, no keys, no recording upload.
// Every utterance carries a token; stale callbacks are ignored by the caller.
import { offlineBridge, playOffline, probeOffline } from './offline.js'
import { useCallback, useEffect, useRef, useState } from 'react'

export const ACCENT_ORDER = ['en-US', 'en-GB', 'en-AU']

export function speechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

export function listVoices() {
  try {
    return window.speechSynthesis?.getVoices?.() || []
  } catch {
    return []
  }
}

export function normLang(lang) {
  return String(lang || '').replace('_', '-').toLowerCase()
}

const PREFERRED = {
  'en-us': ['Samantha', 'Alex', 'Ava', 'Allison', 'Tom', 'Fred', 'Kathy'],
  'en-gb': ['Daniel', 'Kate', 'Serena', 'Oliver', 'Arthur'],
  'en-au': ['Karen', 'Lee', 'Matilda', 'Catherine'],
}

/** Voices for an accent, offline/local voices first, preferred names first. */
export function accentVoices(accent, voices = listVoices()) {
  const wanted = normLang(accent)
  const matches = (voices || []).filter(voice => voice && normLang(voice.lang) === wanted)
  if (!matches.length) return []
  const local = matches.filter(voice => voice.localService)
  const pool = local.length ? local : matches
  const pref = PREFERRED[wanted] || []
  const rank = voice => {
    const index = pref.findIndex(name => String(voice.name || '').startsWith(name))
    return index === -1 ? 99 : index
  }
  return [...pool].sort((a, b) => rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || '')))
}

export function accentAvailability(voices = listVoices()) {
  return Object.fromEntries(ACCENT_ORDER.map(accent => [accent, accentVoices(accent, voices).length]))
}

export function pickVoice(voices, { accent = 'en-US', offset = 0, voiceName = '' } = {}) {
  const candidates = accentVoices(accent, voices)
  if (!candidates.length) return null
  if (voiceName) {
    return candidates.find(voice => voice.name === voiceName) || candidates[offset % candidates.length]
  }
  return candidates[((offset || 0) % candidates.length + candidates.length) % candidates.length]
}

export function useSpeech() {
  const supported = speechSupported()
  const [voices, setVoices] = useState(() => (supported ? listVoices() : []))
  const clip = useRef(null)
  const [source, setSource] = useState('')
  const [offline, setOffline] = useState({ checked: false, ready: false, words: 0, clips: 0 })
  const tokenRef = useRef(0)
  const retryRef = useRef(null)
  const wakeRef = useRef(null)

  useEffect(() => {
    if (!supported) return undefined
    const load = () => {
      const next = listVoices()
      wakeRef.current?.()
      setVoices(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    load()
    const synth = window.speechSynthesis
    synth.addEventListener?.('voiceschanged', load)
    // Some browsers only populate voices after the first tick or first speak.
    const timers = [setTimeout(load, 250), setTimeout(load, 1200)]
    return () => {
      clip.current?.()
      wakeRef.current = null
      clearTimeout(retryRef.current)
      synth.removeEventListener?.('voiceschanged', load)
      timers.forEach(clearTimeout)
      try { synth.cancel?.() } catch { /* ignore unmount cancel error */ }
    }
  }, [supported])

  useEffect(() => {
    let alive = true
    probeOffline().then(info => { if (alive) setOffline(info) })
    return () => { alive = false }
  }, [])

  const cancel = useCallback(() => {
    wakeRef.current = null
    clip.current?.()
    tokenRef.current += 1
    if (retryRef.current) {
      clearTimeout(retryRef.current)
      retryRef.current = null
    }
    try {
      window.speechSynthesis?.cancel()
    } catch {
      /* nothing to cancel */
    }
  }, [])

  /**
   * Speak text locally. Returns an integer token. Callbacks only fire for the
   * latest utterance and never for canceled/interrupted ones.
   */
  const speak = useCallback((text, opts = {}) => {
    clip.current?.()
    const token = ++tokenRef.current
    const { accent = 'en-US', offset = 0, voiceName = '', rate = 1, onStart, onEnd, onError } = opts
    if (!supported) {
      onError?.('unsupported', token)
      return token
    }
    clearTimeout(retryRef.current)
    retryRef.current = null
    wakeRef.current = null
    const play = voice => {
      if (tokenRef.current !== token) return
      if (!voice) return onError?.('missing-voice', token)
      let utterance
      try {
        utterance = new SpeechSynthesisUtterance(String(text))
      } catch {
        return onError?.('unsupported', token)
      }
      utterance.voice = voice
      utterance.lang = voice.lang || accent
      utterance.rate = rate
      let done = false
      utterance.onstart = () => {
        if (tokenRef.current !== token) return
        onStart?.(token)
      }
      utterance.onend = () => {
        if (done) return
        done = true
        if (tokenRef.current !== token) return
        onEnd?.(token)
      }
      utterance.onerror = event => {
        if (done) return
        done = true
        if (tokenRef.current !== token) return
        const reason = event?.error || 'speech-error'
        if (reason === 'canceled' || reason === 'interrupted') return
        onError?.(reason, token)
      }
      try {
        window.speechSynthesis.cancel()
        window.speechSynthesis.speak(utterance)
      } catch {
        onError?.('speak-failed', token)
      }
    }
    const resolveVoice = () => pickVoice(listVoices(), { accent, offset, voiceName })
    const deadline = Date.now() + 5000
    const attempt = () => {
      if (tokenRef.current !== token) return
      clearTimeout(retryRef.current)
      const voice = resolveVoice()
      if (voice || Date.now() >= deadline) {
        wakeRef.current = null
        retryRef.current = null
        play(voice)
      } else {
        wakeRef.current = attempt
        retryRef.current = setTimeout(attempt, 220)
      }
    }
    const system = (fallback = false) => {
      setSource(fallback ? '系统语音（离线缺失回退）' : '系统语音')
      attempt()
    }
    // Voice retests (offset / explicit voice) always use system voices; normal
    // playback prefers the offline pack and says so when it has to fall back.
    if (offset || voiceName || !offlineBridge()) system()
    else if (offline.checked && !offline.ready) system(true)
    else clip.current = playOffline(opts.word || text, accent, rate, () => {
      setSource('离线 · ' + accent)
      onStart?.(token)
    }, () => onEnd?.(token), () => system(true), () => onError?.('audio-error', token))
    return token
  }, [supported, offline.checked, offline.ready])

  return { supported, voices, speak, cancel, source, offline }
}
