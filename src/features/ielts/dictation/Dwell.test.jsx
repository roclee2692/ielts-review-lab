import { loadState } from './store.js'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useDictationLab from './useDictationLab.js'

let view
let spoken
let current

function installSpeech() {
  spoken = []
  current = null
  const synth = {
    getVoices: () => [
      { name: 'Samantha', lang: 'en-US', localService: true },
      { name: 'Daniel', lang: 'en-GB', localService: true },
    ],
    speak(utterance) {
      spoken.push(utterance.text)
      current = utterance
      utterance.onstart?.()
    },
    cancel() {
      if (!current) return
      const old = current
      current = null
      try { old.onerror?.({ error: 'canceled' }) } catch { /* ignore */ }
    },
    addEventListener() {},
    removeEventListener() {},
  }
  vi.stubGlobal('speechSynthesis', synth)
  vi.stubGlobal('SpeechSynthesisUtterance', class {
    constructor(text) { this.text = text }
  })
}

const advance = ms => act(() => { vi.advanceTimersByTime(ms) })
const endClip = () => {
  const old = current
  if (!old) return
  current = null
  act(() => { old.onend?.() })
}
const mount = () => {
  view = renderHook(() => useDictationLab({ autoStart: false }))
  return view
}
const start = (size = 2) => {
  act(() => { view.result.current.startFreshRound({ size, plannedReplays: 1 }) })
}
const rhythm = value => localStorage.setItem('irl-dictation-rhythm-v1', JSON.stringify(value))

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  rhythm({ delay: 1000, replay: 'wrong' })
  installSpeech()
})

afterEach(() => {
  if (view) view.unmount()
  view = undefined
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('Dwell hold timing', () => {
  it('expires exactly one second from correct input when the first clip ends early, and advances once', () => {
    mount()
    start()
    const word = view.result.current.activeRound.items[0].word
    expect(spoken).toHaveLength(1)
    act(() => { view.result.current.changeDraft(word) })
    expect(view.result.current.activeRound.hold).toMatchObject({ remaining: 1000, replay: false })
    advance(400)
    endClip()
    expect(view.result.current.activeRound.cursor).toBe(0)
    advance(599)
    expect(view.result.current.activeRound.cursor).toBe(0)
    expect(spoken).toHaveLength(1)
    advance(1)
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(view.result.current.activeRound.items[0].resolved).toBe(true)
    expect(spoken).toHaveLength(2)
    advance(5000)
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(spoken).toHaveLength(2)
  })

  it('does not truncate a first clip that outlives the hold deadline', () => {
    mount()
    start()
    const word = view.result.current.activeRound.items[0].word
    act(() => { view.result.current.changeDraft(word) })
    advance(1200)
    expect(view.result.current.activeRound.cursor).toBe(0)
    expect(spoken).toHaveLength(1)
    endClip()
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(spoken).toHaveLength(2)
    advance(1000)
    expect(view.result.current.activeRound.cursor).toBe(1)
  })

  it('keeps the original deadline across an early optional replay and waits for a replay that ends late', () => {
    rhythm({ delay: 1000, replay: 'always' })
    mount()
    start()
    const word = view.result.current.activeRound.items[0].word
    act(() => { view.result.current.changeDraft(word) })
    advance(200)
    endClip()
    expect(spoken).toHaveLength(2)
    advance(500)
    endClip()
    expect(view.result.current.activeRound.cursor).toBe(0)
    advance(299)
    expect(view.result.current.activeRound.cursor).toBe(0)
    advance(1)
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(spoken).toHaveLength(3)

    view.unmount()
    view = undefined
    localStorage.clear()
    rhythm({ delay: 1000, replay: 'always' })
    mount()
    start()
    const word2 = view.result.current.activeRound.items[0].word
    act(() => { view.result.current.changeDraft(word2) })
    advance(200)
    endClip()
    expect(spoken).toHaveLength(5)
    advance(1000)
    expect(view.result.current.activeRound.cursor).toBe(0)
    endClip()
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(spoken).toHaveLength(6)
  })

  it('preserves the absolute deadline when replaying early or mid-hold', () => {
    mount()
    start()
    const word = view.result.current.activeRound.items[0].word
    endClip()
    act(() => { view.result.current.changeDraft(word) })
    advance(200)
    act(() => { view.result.current.replayHeld() })
    expect(view.result.current.activeRound.hold.replay).toBe(true)
    expect(spoken).toHaveLength(2)
    advance(300)
    endClip()
    expect(view.result.current.activeRound.cursor).toBe(0)
    advance(499)
    expect(view.result.current.activeRound.cursor).toBe(0)
    advance(1)
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(spoken).toHaveLength(3)
  })

  it('keeps the remaining time across reload without stale callbacks', () => {
    mount()
    start()
    const word = view.result.current.activeRound.items[0].word
    act(() => { view.result.current.changeDraft(word) })
    advance(300)
    view.unmount()
    view = undefined
    mount()
    expect(view.result.current.activeRound.paused).toBe(true)
    expect(view.result.current.activeRound.hold.remaining).toBe(700)
    act(() => { view.result.current.resumeCurrent() })
    advance(699)
    expect(view.result.current.activeRound.cursor).toBe(0)
    advance(1)
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(spoken).toHaveLength(2)
    advance(1000)
    expect(view.result.current.activeRound.cursor).toBe(1)
  })

  it('supports zero delay, manual delay, and clears obsolete notices on beginItem', () => {
    rhythm({ delay: 0, replay: 'wrong' })
    mount()
    start()
    endClip()
    const word = view.result.current.activeRound.items[0].word
    act(() => { view.result.current.changeDraft(word) })
    expect(view.result.current.activeRound.cursor).toBe(1)

    view.unmount()
    view = undefined
    localStorage.clear()
    rhythm({ delay: -1, replay: 'wrong' })
    mount()
    start(3)
    endClip()
    const manualWord = view.result.current.activeRound.items[0].word
    act(() => { view.result.current.changeDraft(manualWord) })
    advance(5000)
    expect(view.result.current.activeRound.cursor).toBe(0)
    act(() => { view.result.current.submitEnter() })
    expect(view.result.current.activeRound.cursor).toBe(1)
    expect(view.result.current.activeRound.items[0].resolved).toBe(true)

    const budget = view.result.current.activeRound.items[1].budgetMs
    endClip()
    expect(typeof budget).toBe('number')
    advance(budget + 100)
    expect(view.result.current.activeRound.items[1].expired).toBe(true)
    // RoundView already carries the timeout message beside the retained draft.
    expect(view.result.current.notice).toBeNull()
    act(() => { view.result.current.revealAnswer() })
    expect(view.result.current.notice?.text).toMatch(/已揭晓答案/)
    act(() => { view.result.current.continueAfterWrong() })
    expect(view.result.current.notice).toBeNull()
    advance(4600)
    expect(view.result.current.notice).toBeNull()
  })

  it('flushes an unfinished draft on unmount and keeps it out of synchronous keystroke saves', () => {
    mount()
    start()
    act(() => { view.result.current.changeDraft('draft') })
    expect(view.result.current.activeRound.items[0].draft).toBe('draft')
    expect(loadState().activeRound.items[0].draft).toBe('draft')
    const key = 'irl-dictation-lab-draft-v1'
    const draft = JSON.parse(localStorage.getItem(key))
    expect(draft).not.toHaveProperty('items')
    for (const mismatch of [{ cursor: 9 }, { wordId: 'another' }, { id: 'old-round' }, { firstAnswer: 'old' }]) {
      localStorage.setItem(key, JSON.stringify({ ...draft, ...mismatch }))
      expect(loadState().activeRound.items[0].draft).not.toBe('draft')
    }
    localStorage.setItem(key, '{')
    expect(loadState().activeRound.id).toBe(view.result.current.activeRound.id)
    expect(JSON.parse(localStorage.getItem('irl-dictation-lab-v1')).activeRound.items[0].draft).not.toBe('draft')
    view.unmount()
    view = undefined
    expect(JSON.parse(localStorage.getItem('irl-dictation-lab-v1')).activeRound.items[0].draft).toBe('draft')
    expect(localStorage.getItem(key)).toBeNull()
  })
})
