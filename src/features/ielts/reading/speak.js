// Pronounce a single reading-bank word: offline neural clip when present,
// otherwise system voice. Always cancels the previous utterance/clip so rapid
// switching or route changes never produce overlapping audio (串音), and reports
// the ACTUAL source used via `onStatus` ('offline' | 'system-fallback' | 'system' | 'error' | 'none').

import { offlineAvailable, speakOfflineFirst } from '../dictation/offline.js'

let activeStop = null
let activeToken = 0

export function stopReadingSpeech() {
  activeToken += 1
  if (activeStop) {
    try { activeStop() } catch { /* already stopped */ }
    activeStop = null
  }
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel()
    }
  } catch { /* ignore in tests */ }
}

function speakSystem(word, accent, rate, token, onStatus) {
  try {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : null
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      if (token === activeToken) onStatus?.('none')
      return false
    }
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(word)
    utterance.lang = accent
    utterance.rate = rate
    synth.speak(utterance)
    return true
  } catch {
    if (token === activeToken) onStatus?.('error')
    return false
  }
}

/** @returns {'pending'|'system'|'none'} */
export function speakReadingWord(word, { accent = 'en-GB', rate = 0.9, onStatus } = {}) {
  const text = String(word || '').trim()
  if (!text) {
    onStatus?.('none')
    return 'none'
  }
  stopReadingSpeech()
  const token = activeToken
  if (offlineAvailable()) {
    activeStop = speakOfflineFirst(text, {
      word: text,
      accent,
      rate,
      onStart: () => {
        if (token === activeToken) onStatus?.('offline')
      },
      onEnd: () => {
        if (token === activeToken) activeStop = null
      },
      onFallback: () => {
        if (token !== activeToken) return
        activeStop = null
        const ok = speakSystem(text, accent, rate, token, onStatus)
        onStatus?.(ok ? 'system-fallback' : 'none')
      },
      onError: () => {
        if (token !== activeToken) return
        activeStop = null
        onStatus?.('error')
      },
    })
    return 'pending'
  }
  const ok = speakSystem(text, accent, rate, token, onStatus)
  onStatus?.(ok ? 'system' : 'none')
  return ok ? 'system' : 'none'
}
