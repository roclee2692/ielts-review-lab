import { beforeEach, describe, expect, test, vi } from 'vitest'

const mockSpeakOfflineFirst = vi.fn()
const mockOfflineAvailable = vi.fn()

vi.mock('../dictation/offline.js', () => ({
  offlineAvailable: () => mockOfflineAvailable(),
  speakOfflineFirst: (...args) => mockSpeakOfflineFirst(...args),
}))

import { speakReadingWord, stopReadingSpeech } from './speak.js'

describe('reading/speak crosstalk prevention and honest fallback status (P2)', () => {
  let cancelSpy
  let speakSpy

  beforeEach(() => {
    vi.clearAllMocks()
    cancelSpy = vi.fn()
    speakSpy = vi.fn()
    window.speechSynthesis = { cancel: cancelSpy, speak: speakSpy }
    globalThis.SpeechSynthesisUtterance = class {
      constructor(text) { this.text = text }
    }
  })

  test('cancels previous offline clip on rapid consecutive clicks', () => {
    const stops = []
    mockOfflineAvailable.mockReturnValue(true)
    mockSpeakOfflineFirst.mockImplementation(() => {
      const stop = vi.fn()
      stops.push(stop)
      return stop
    })

    speakReadingWord('first', { accent: 'en-GB' })
    speakReadingWord('second', { accent: 'en-GB' })
    expect(stops).toHaveLength(2)
    expect(stops[0]).toHaveBeenCalledTimes(1)
    expect(stops[1]).not.toHaveBeenCalled()

    stopReadingSpeech()
    expect(stops[1]).toHaveBeenCalledTimes(1)
    expect(cancelSpy).toHaveBeenCalled()
  })

  test('reports system-fallback honestly when offline clip is missing, ignoring stale callbacks', () => {
    const callbacks = []
    mockOfflineAvailable.mockReturnValue(true)
    mockSpeakOfflineFirst.mockImplementation((_text, opts) => {
      callbacks.push(opts)
      return vi.fn()
    })
    const statuses = []

    speakReadingWord('rareword', { onStatus: s => statuses.push(s) })
    speakReadingWord('newword', { onStatus: s => statuses.push(s) })

    // Stale fallback from first word must be ignored!
    callbacks[0].onFallback('missing-clip')
    expect(statuses).toEqual([])
    expect(speakSpy).not.toHaveBeenCalled()

    // Active word fallback triggers system speech and reports honest fallback status.
    callbacks[1].onFallback('missing-clip')
    expect(statuses).toEqual(['system-fallback'])
    expect(speakSpy).toHaveBeenCalledTimes(1)
  })
})
