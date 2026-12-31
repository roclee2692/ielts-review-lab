import { useEffect, useRef, useState } from 'react'
import { speakOfflineFirst } from './offline.js'
import { pronounce } from '../domain/speedDictation.js'
import './listenBar.css'

export const ROW_ACCENTS = [
  { key: 'gb', label: '英', accents: ['en-GB'], title: '英音' },
  { key: 'us', label: '美', accents: ['en-US'], title: '美音' },
  { key: 'mix', label: '英→美', accents: ['en-GB', 'en-US'], title: '英音后接美音' },
  { key: 'au', label: '澳', accents: ['en-AU'], title: '澳音' },
]

const PREFERRED = {
  'en-us': ['Samantha', 'Alex', 'Ava', 'Allison', 'Tom', 'Fred', 'Kathy'],
  'en-gb': ['Daniel', 'Kate', 'Serena', 'Oliver', 'Arthur'],
  'en-au': ['Karen', 'Lee', 'Matilda', 'Catherine'],
}

let generation = 0
let activeSession = null
let rowSeq = 0
const listeners = new Set()

function notify() {
  const snapshot = activeSession
    ? { id: activeSession.id, owner: activeSession.owner, key: activeSession.key }
    : null
  for (const listener of [...listeners]) {
    try { listener(snapshot) } catch { /* ignore subscriber errors */ }
  }
}

export function subscribeListening(listener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function cancelSystemSpeech() {
  try {
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel?.()
  } catch { /* ignore cancel errors */ }
}

function closeSession(session, external) {
  if (!session || activeSession !== session) return false
  generation += 1
  session.stopped = true
  if (session.timer) {
    clearTimeout(session.timer)
    session.timer = null
  }
  const cleanup = session.cleanup
  session.cleanup = null
  try { cleanup?.() } catch { /* ignore cleanup errors */ }
  activeSession = null
  cancelSystemSpeech()
  notify()
  if (external) {
    try { session.onStop?.(session) } catch { /* ignore owner errors */ }
  }
  return true
}

export function isCurrentSession(session) {
  return !!session && !session.stopped && activeSession === session && session.id === generation
}

export function stopListening() {
  const session = activeSession
  if (session) return closeSession(session, true)
  generation += 1
  cancelSystemSpeech()
  return false
}

export function beginListening(owner, { key = '', onStop } = {}) {
  stopListening()
  generation += 1
  const session = {
    id: generation,
    owner,
    key,
    stopped: false,
    cleanup: null,
    timer: null,
    onStop,
  }
  activeSession = session
  notify()
  return session
}

export function cancelListening(session) {
  return closeSession(session, false)
}

export function endListening(session) {
  if (!session || activeSession !== session) return false
  generation += 1
  session.stopped = true
  if (session.timer) {
    clearTimeout(session.timer)
    session.timer = null
  }
  session.cleanup = null
  activeSession = null
  notify()
  return true
}

export function scheduleListening(session, ms, callback) {
  if (!isCurrentSession(session)) return false
  if (session.timer) clearTimeout(session.timer)
  session.timer = setTimeout(() => {
    session.timer = null
    if (isCurrentSession(session)) callback()
  }, Math.max(0, Number(ms) || 0))
  return true
}

function toSpeechItem(payload) {
  if (payload && typeof payload === 'object') {
    const item = { say: String(payload.word ?? payload.say ?? payload.text ?? '') }
    if (payload.category !== undefined) item.category = payload.category
    if (payload.key !== undefined) item.key = payload.key
    return item
  }
  return { say: String(payload ?? '') }
}

function spokenText(item) {
  try {
    const value = pronounce(item)
    return value ? String(value) : item.say
  } catch {
    return item.say
  }
}

function speechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

function pickLocalVoice(accent) {
  try {
    const voices = (typeof window !== 'undefined' ? window.speechSynthesis?.getVoices?.() : []) || []
    const wanted = String(accent || 'en-US').replace('_', '-').toLowerCase()
    const norm = voice => String(voice?.lang || '').replace('_', '-').toLowerCase()
    const matches = voices.filter(voice => voice && norm(voice) === wanted)
    if (!matches.length) return null
    const local = matches.filter(voice => voice.localService)
    const pool = local.length ? local : matches
    const preferred = PREFERRED[wanted] || []
    const rank = voice => {
      const index = preferred.findIndex(name => String(voice.name || '').startsWith(name))
      return index === -1 ? 99 : index
    }
    return [...pool].sort((a, b) => rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || '')))[0]
  } catch {
    return null
  }
}

function playSystemFallback(session, step, finish) {
  if (!isCurrentSession(session)) return
  if (!speechSupported()) return finish(false, 'unsupported')
  const voice = pickLocalVoice(step.accent)
  if (!voice) return finish(false, 'missing-voice')
  const Utterance = typeof SpeechSynthesisUtterance !== 'undefined' ? SpeechSynthesisUtterance : window.SpeechSynthesisUtterance
  let utterance
  try { utterance = new Utterance(step.text) } catch { return finish(false, 'unsupported') }
  utterance.voice = voice
  utterance.lang = voice.lang || step.accent
  utterance.rate = step.rate
  let done = false
  const settle = (ok, reason) => {
    if (done) return
    done = true
    if (!isCurrentSession(session)) return
    finish(ok, reason)
  }
  utterance.onstart = () => {}
  utterance.onend = () => settle(true)
  utterance.onerror = event => {
    const reason = event?.error || 'speech-error'
    if (reason === 'canceled' || reason === 'interrupted') return
    settle(false, reason)
  }
  const cleanup = () => {
    done = true
    utterance.onstart = utterance.onend = utterance.onerror = null
    cancelSystemSpeech()
  }
  session.cleanup = cleanup
  try {
    cancelSystemSpeech()
    window.speechSynthesis.speak(utterance)
  } catch {
    settle(false, 'speak-failed')
  }
  if (done && session.cleanup === cleanup) session.cleanup = null
}

function startAccent(session, step, onDone, onError) {
  if (!isCurrentSession(session)) return
  let settled = false
  let fallback = false
  let stopOffline = null
  const cleanupOffline = () => {
    if (typeof stopOffline === 'function') {
      try { stopOffline() } catch { /* ignore stop errors */ }
    }
  }
  const finish = (ok, reason) => {
    if (settled) return
    settled = true
    session.cleanup = null
    if (!isCurrentSession(session)) return
    if (ok) onDone()
    else onError?.(reason)
  }
  const fallbackToSystem = () => {
    if (settled || fallback || !isCurrentSession(session)) return
    fallback = true
    cleanupOffline()
    session.cleanup = null
    playSystemFallback(session, step, finish)
  }
  try {
    stopOffline = speakOfflineFirst(step.text, {
      word: step.word,
      accent: step.accent,
      rate: step.rate,
      onStart: () => {},
      onEnd: () => { if (isCurrentSession(session)) finish(true) },
      onError: () => { if (isCurrentSession(session)) fallbackToSystem('audio-error') },
      onFallback: reason => { if (isCurrentSession(session)) fallbackToSystem(reason) },
    })
  } catch {
    fallbackToSystem('exception')
    return
  }
  if (!settled && !fallback) {
    const stop = stopOffline
    session.cleanup = () => {
      settled = true
      if (typeof stop === 'function') {
        try { stop() } catch { /* ignore stop errors */ }
      }
    }
  }
}

export function playListening(session, payload, accents, options = {}) {
  if (!isCurrentSession(session)) return false
  const item = toSpeechItem(payload)
  if (!item.say.trim()) return false
  const accentList = (Array.isArray(accents) ? accents : [accents]).filter(Boolean)
  if (!accentList.length) return false
  const requestedRate = Number(options.rate)
  const rate = Number.isFinite(requestedRate) && requestedRate > 0 ? requestedRate : 1
  const text = spokenText(item)
  let index = 0
  const fail = reason => {
    if (!isCurrentSession(session)) return
    closeSession(session, false)
    options.onError?.(reason)
  }
  const next = () => {
    if (!isCurrentSession(session)) return
    if (index >= accentList.length) {
      options.onEnd?.()
      return
    }
    const accent = accentList[index++]
    startAccent(session, { text, word: item.say, accent, rate }, next, fail)
  }
  next()
  return true
}

export function AccentButtons({ word, rate = 1 }) {
  const [owner] = useState(() => `row-${++rowSeq}`)
  const [active, setActive] = useState('')
  const sessionRef = useRef(null)
  const mountedRef = useRef(false)
  const item = toSpeechItem(word)
  const wordKey = `${item.say}\u0001${item.category ?? ''}`
  const wordKeyRef = useRef(wordKey)

  useEffect(() => {
    mountedRef.current = true
    const unsubscribe = subscribeListening(snapshot => {
      if (!mountedRef.current) return
      setActive(snapshot && snapshot.owner === owner ? snapshot.key : '')
    })
    return () => {
      mountedRef.current = false
      unsubscribe()
      const session = sessionRef.current
      sessionRef.current = null
      if (session) cancelListening(session)
    }
  }, [owner])

  useEffect(() => {
    if (wordKeyRef.current === wordKey) return
    wordKeyRef.current = wordKey
    const session = sessionRef.current
    sessionRef.current = null
    if (session) cancelListening(session)
  }, [wordKey])

  const play = key => {
    const spec = ROW_ACCENTS.find(entry => entry.key === key)
    if (!spec || !item.say.trim()) return
    const session = beginListening(owner, { key })
    sessionRef.current = session
    playListening(session, item, spec.accents, {
      rate,
      onEnd: () => {
        if (sessionRef.current !== session) return
        sessionRef.current = null
        endListening(session)
      },
      onError: () => {
        if (sessionRef.current === session) sessionRef.current = null
      },
    })
  }

  return (
    <span className="dlab-accents" role="group" aria-label="单词语音">
      {ROW_ACCENTS.map(spec => (
        <button
          key={spec.key}
          type="button"
          className="dlab-accent-btn"
          aria-pressed={active === spec.key}
          title={spec.title}
          disabled={!item.say.trim()}
          onClick={() => play(spec.key)}
        >{spec.label}</button>
      ))}
    </span>
  )
}
