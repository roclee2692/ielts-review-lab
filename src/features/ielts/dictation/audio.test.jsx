import { renderHook, act } from '@testing-library/react'
import { it, expect, vi, afterEach } from 'vitest'
import { useSpeech } from './audio.js'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
it('starts and finishes a late voice exactly once and ignores replaced playback', () => {
  vi.useFakeTimers()
  let voices = []
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak, cancel() {}, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('SpeechSynthesisUtterance', class {})
  const { result, unmount } = renderHook(useSpeech)
  const onStart = vi.fn(), onEnd = vi.fn()
  result.current.speak('old', { onEnd })
  result.current.speak('new', { onStart, onEnd })
  voices = [{ name: 'Samantha', lang: 'en-US', localService: true }]
  act(() => vi.advanceTimersByTime(220))
  expect(speak).toHaveBeenCalledTimes(1)
  const u = speak.mock.calls[0][0]
  u.onstart()
  expect(onStart).toHaveBeenCalledOnce()
  expect(onEnd).not.toHaveBeenCalled()
  u.onend()
  u.onend()
  expect(onEnd).toHaveBeenCalledOnce()
  unmount()
})
