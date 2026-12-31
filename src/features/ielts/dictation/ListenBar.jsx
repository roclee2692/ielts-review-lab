import { useEffect, useRef, useState } from 'react'
import {
  beginListening,
  cancelListening,
  endListening,
  playListening,
  scheduleListening,
  stopListening,
} from './AccentButtons.jsx'
import './listenBar.css'

const ACCENT_MODES = [
  { key: 'mix', label: '英→美', accents: ['en-GB', 'en-US'] },
  { key: 'gb', label: '英', accents: ['en-GB'] },
  { key: 'us', label: '美', accents: ['en-US'] },
  { key: 'au', label: '澳', accents: ['en-AU'] },
]
const ACCENT_STEPS = Object.fromEntries(ACCENT_MODES.map(mode => [mode.key, mode.accents]))
const REPEAT_OPTIONS = ['1', '2', '3', '无限']
const STORE_PREFIX = 'ielts.dlab.listenBar.v1.'
const memoryStore = new Map()
let barSeq = 0

function entryId(entry, index) {
  return entry && typeof entry === 'object' ? entry.id ?? index : index
}
function entryWord(entry) {
  if (entry && typeof entry === 'object') return String(entry.word ?? entry.say ?? '')
  return String(entry ?? '')
}
function entryMeaning(entry) {
  return entry && typeof entry === 'object' ? String(entry.meaning ?? '') : ''
}
function listSignature(entries) {
  const data = (Array.isArray(entries) ? entries : []).map((entry, index) => [
    entryId(entry, index),
    entryWord(entry),
    entryMeaning(entry),
    entry && typeof entry === 'object' ? String(entry.category ?? '') : '',
  ])
  const text = JSON.stringify(data)
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}
function readSavedIndex(signature, length) {
  if (!length) return null
  const key = STORE_PREFIX + signature
  let canUseStorage
  let raw = null
  try {
    canUseStorage = typeof window !== 'undefined' && !!window.localStorage
    if (canUseStorage) raw = window.localStorage.getItem(key)
  } catch {
    canUseStorage = false
  }
  let data
  if (canUseStorage) {
    if (raw == null) return null
    try { data = JSON.parse(raw) } catch { return null }
  } else {
    data = memoryStore.get(signature) || null
  }
  const index = Number(data?.index)
  if (!Number.isInteger(index)) return null
  return Math.max(0, Math.min(length - 1, index))
}
function saveIndex(signature, index) {
  const value = { index }
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    window.localStorage.setItem(STORE_PREFIX + signature, JSON.stringify(value))
  } catch {
    memoryStore.set(signature, value)
  }
}
function repeatCountOf(value) {
  return value === '无限' ? Infinity : Math.max(1, Number(value) || 1)
}
function createInitialState(signature, list) {
  const saved = readSavedIndex(signature, list.length)
  return {
    accent: 'mix',
    interval: '1',
    repeat: '1',
    showMeanings: false,
    index: saved ?? 0,
    cycle: 0,
    status: saved != null ? 'paused' : 'idle',
  }
}

export default function ListenBar({ entries, rate = 1 }) {
  const list = Array.isArray(entries) ? entries : []
  const signature = listSignature(list)
  const [owner] = useState(() => `listenbar-${++barSeq}`)
  const [player, setPlayer] = useState(() => createInitialState(signature, list))
  const playerRef = useRef(player)
  playerRef.current = player
  const entriesRef = useRef(list)
  entriesRef.current = list
  const rateRef = useRef(rate)
  const numericRate = Number(rate)
  rateRef.current = Number.isFinite(numericRate) && numericRate > 0 ? numericRate : 1
  const signatureRef = useRef(signature)
  const sessionRef = useRef(null)
  const mountedRef = useRef(false)

  function updatePlayer(patch) {
    const next = { ...playerRef.current, ...patch }
    playerRef.current = next
    setPlayer(next)
    return next
  }
  function persist(index) {
    saveIndex(signatureRef.current, index)
  }
  function clearOwnSession() {
    const session = sessionRef.current
    sessionRef.current = null
    if (session) cancelListening(session)
  }
  function finishQueue(session, index) {
    if (sessionRef.current === session) {
      sessionRef.current = null
      endListening(session)
    }
    if (!mountedRef.current) return
    updatePlayer({ index, cycle: 0, status: 'idle' })
    try { localStorage.removeItem(STORE_PREFIX + signatureRef.current) } catch { /* volatile */ }
    memoryStore.delete(signatureRef.current)
  }
  function afterWord(session, index, cycle) {
    if (!mountedRef.current || sessionRef.current !== session) return
    const current = playerRef.current
    if (current.status !== 'playing') return
    const currentList = entriesRef.current
    let nextIndex = index
    let nextCycle = cycle
    if (index + 1 < currentList.length) {
      nextIndex = index + 1
    } else {
      nextCycle = cycle + 1
      const repeatCount = repeatCountOf(current.repeat)
      if (Number.isFinite(repeatCount) && nextCycle >= repeatCount) {
        finishQueue(session, index)
        return
      }
      nextIndex = 0
    }
    updatePlayer({ index: nextIndex, cycle: nextCycle })
    persist(nextIndex)
    const seconds = Number(current.interval)
    const delay = Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : 0
    scheduleListening(session, delay, () => {
      if (!mountedRef.current || sessionRef.current !== session) return
      if (playerRef.current.status !== 'playing') return
      playAt(session, nextIndex, nextCycle)
    })
  }
  function playAt(session, index, cycle) {
    if (!mountedRef.current || sessionRef.current !== session) return
    if (playerRef.current.status !== 'playing') return
    const currentList = entriesRef.current
    const entry = currentList[index]
    if (!entry) {
      finishQueue(session, index)
      return
    }
    const steps = ACCENT_STEPS[playerRef.current.accent] || ACCENT_STEPS.mix
    const started = playListening(session, entry, steps, {
      rate: rateRef.current,
      onEnd: () => {
        if (!mountedRef.current || sessionRef.current !== session) return
        if (playerRef.current.status !== 'playing') return
        afterWord(session, index, cycle)
      },
      onError: () => {
        if (sessionRef.current === session) sessionRef.current = null
        if (!mountedRef.current) return
        const current = playerRef.current
        updatePlayer({ status: 'paused' })
        persist(current.index)
      },
    })
    if (!started && sessionRef.current === session) {
      clearOwnSession()
      updatePlayer({ status: 'paused' })
      persist(playerRef.current.index)
    }
  }
  function startEngine(index, cycle) {
    const currentList = entriesRef.current
    if (!currentList.length) return
    clearOwnSession()
    const session = beginListening(owner, {
      key: signatureRef.current,
      onStop: stopped => {
        if (sessionRef.current !== stopped) return
        sessionRef.current = null
        if (!mountedRef.current) return
        const current = playerRef.current
        updatePlayer({ status: 'paused' })
        persist(current.index)
      },
    })
    sessionRef.current = session
    const maxIndex = currentList.length - 1
    const nextIndex = Math.max(0, Math.min(maxIndex, Number.isFinite(index) ? index : 0))
    const nextCycle = Number.isFinite(cycle) && cycle >= 0 ? cycle : 0
    updatePlayer({ index: nextIndex, cycle: nextCycle, status: 'playing' })
    persist(nextIndex)
    playAt(session, nextIndex, nextCycle)
  }
  function startFirst() {
    if (!entriesRef.current.length) return
    startEngine(0, 0)
  }
  function togglePlayback() {
    if (!entriesRef.current.length) return
    const current = playerRef.current
    if (current.status === 'playing') {
      clearOwnSession()
      updatePlayer({ status: 'paused' })
      persist(current.index)
      return
    }
    const repeatCount = repeatCountOf(current.repeat)
    const cycle = Number.isFinite(repeatCount) && current.cycle >= repeatCount ? 0 : current.cycle
    startEngine(current.index, cycle)
  }
  function chooseAccent(key) {
    const current = playerRef.current
    if (current.accent === key) return
    if (current.status === 'playing') {
      updatePlayer({ accent: key })
      startEngine(current.index, current.cycle)
    } else {
      updatePlayer({ accent: key })
    }
  }
  function jump(delta) {
    const currentList = entriesRef.current
    if (!currentList.length) return
    const current = playerRef.current
    const next = Math.max(0, Math.min(currentList.length - 1, current.index + delta))
    if (next === current.index) return
    clearOwnSession()
    if (current.status === 'playing') {
      startEngine(next, current.cycle)
    } else {
      updatePlayer({ index: next, status: current.status === 'idle' ? 'paused' : current.status })
      persist(next)
    }
  }
  function stopPlayback() {
    clearOwnSession()
    stopListening()
    if (!mountedRef.current) return
    const current = playerRef.current
    updatePlayer({ status: 'idle' })
    persist(current.index)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearOwnSession()
    }
  }, [])
  useEffect(() => {
    if (signatureRef.current === signature) return
    clearOwnSession()
    stopListening()
    signatureRef.current = signature
    const currentList = entriesRef.current
    const saved = readSavedIndex(signature, currentList.length)
    updatePlayer({ index: saved ?? 0, cycle: 0, status: saved != null ? 'paused' : 'idle' })
  }, [signature])

  const length = list.length
  const maxIndex = length ? length - 1 : 0
  const rawIndex = Number.isFinite(player.index) ? player.index : 0
  const index = Math.max(0, Math.min(maxIndex, rawIndex))
  const currentEntry = length ? list[index] : null
  const word = currentEntry ? entryWord(currentEntry) : '—'
  const meaning = currentEntry ? entryMeaning(currentEntry) : ''
  const progress = length ? `${index + 1} / ${length}` : '0 / 0'
  const playing = player.status === 'playing'

  return (
    <div className="dlab-listenbar" data-status={player.status} data-accent={player.accent}>
      <button type="button" className="dlab-listenbar-btn is-primary" disabled={!length} onClick={startFirst}>连听 {length} 词</button>
      <span className="dlab-accents dlab-listenbar-accents" role="group" aria-label="连听口音">
        {ACCENT_MODES.map(mode => (
          <button
            key={mode.key}
            type="button"
            className="dlab-accent-btn"
            aria-pressed={player.accent === mode.key}
            onClick={() => chooseAccent(mode.key)}
          >{mode.label}</button>
        ))}
      </span>
      <button type="button" hidden={player.status === "idle"} className="dlab-listenbar-btn" disabled={!length} onClick={togglePlayback}>{playing ? '暂停' : '继续'}</button>
      <button type="button" className="dlab-listenbar-btn" disabled={!length || index <= 0} onClick={() => jump(-1)}>上一词</button>
      <button type="button" className="dlab-listenbar-btn" disabled={!length || index >= maxIndex} onClick={() => jump(1)}>下一词</button>
      <span className="dlab-listenbar-progress" aria-label="当前进度">{progress}</span>
      <span className="dlab-listenbar-word" title={word}>{word}</span>
      <label className="dlab-listenbar-field">
        <span>间隔</span>
        <input
          type="number"
          aria-label="间隔"
          min="0"
          step="0.5"
          value={player.interval}
          onChange={event => updatePlayer({ interval: event.target.value })}
        />
        <span>秒</span>
      </label>
      <label className="dlab-listenbar-field">
        <span>重复</span>
        <select aria-label="重复" value={player.repeat} onChange={event => updatePlayer({ repeat: event.target.value })}>
          {REPEAT_OPTIONS.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <button type="button" className="dlab-listenbar-btn" onClick={stopPlayback}>停止</button>
      <label className="dlab-listenbar-field">
        <input
          type="checkbox"
          aria-label="显示释义"
          checked={player.showMeanings}
          onChange={event => updatePlayer({ showMeanings: event.target.checked })}
        />
        <span>显示释义</span>
      </label>
      {player.showMeanings && meaning ? <span className="dlab-listenbar-meaning">{meaning}</span> : null}
    </div>
  )
}
