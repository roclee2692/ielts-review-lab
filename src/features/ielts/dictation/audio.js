// Local speech synthesis only. No network, no keys, no recording upload.
// Every utterance carries a token; stale callbacks are ignored by the caller.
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
  const tokenRef = useRef(0)
  const retryRef = useRef(null)

  useEffect(() => {
    if (!supported) return undefined
    const load = () => {
      const next = listVoices()
      setVoices(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    load()
    const synth = window.speechSynthesis
    synth.addEventListener?.('voiceschanged', load)
    // Some browsers only populate voices after the first tick or first speak.
    const timers = [setTimeout(load, 250), setTimeout(load, 1200)]
    return () => {
      synth.removeEventListener?.('voiceschanged', load)
      timers.forEach(clearTimeout)
    }
  }, [supported])

  const cancel = useCallback(() => {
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
    const token = ++tokenRef.current
    const { accent = 'en-US', offset = 0, voiceName = '', rate = 1, onStart, onEnd, onError } = opts
    if (!supported) {
      onError?.('unsupported', token)
      return token
    }
    let voice = pickVoice(listVoices(), { accent, offset, voiceName })
    let utterance
    try {
      utterance = new SpeechSynthesisUtterance(String(text))
    } catch {
      onError?.('unsupported', token)
      return token
    }
    if (!voice) {
      // Chrome may populate getVoices() shortly after load. Retry once before
      // declaring the accent missing, then report clearly instead of faking it.
      if (retryRef.current) clearTimeout(retryRef.current)
      retryRef.current = setTimeout(() => {
        retryRef.current = null
        if (tokenRef.current !== token) return
        const later = pickVoice(listVoices(), { accent, offset, voiceName })
        if (!later) {
          onError?.('missing-voice', token)
          return
        }
        try {
          utterance.voice = later
          utterance.lang = later.lang || accent
          utterance.rate = rate
          window.speechSynthesis.speak(utterance)
        } catch {
          onError?.('speak-failed', token)
        }
      }, 220)
      return token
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
    return token
  }, [supported])

  return { supported, voices, speak, cancel }
}
