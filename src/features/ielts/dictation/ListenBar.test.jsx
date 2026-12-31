import { cleanup, fireEvent, render, screen, act, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { speakMock, pronounceMock } = vi.hoisted(() => ({
  speakMock: vi.fn(),
  pronounceMock: vi.fn(),
}))

vi.mock('./offline.js', () => ({
  speakOfflineFirst: speakMock,
  offlineBridge: () => null,
  playOffline: vi.fn(),
  probeOffline: vi.fn(async () => ({ checked: true, ready: false, words: 0, clips: 0, reason: 'no-bridge' })),
}))
vi.mock('../domain/speedDictation.js', () => ({ pronounce: pronounceMock }))

import { AccentButtons, stopListening } from './AccentButtons.jsx'
import ListenBar from './ListenBar.jsx'

const entries = [
  { id: 'a', word: 'alpha', meaning: '甲', category: '词汇' },
  { id: 'b', word: 'beta', meaning: '乙', category: '词汇' },
  { id: 'c', word: 'gamma', meaning: '丙', category: '词汇' },
]
const call = index => speakMock.mock.calls[index]
const opts = index => call(index)[1]
const end = index => act(() => { opts(index).onEnd?.() })

beforeEach(() => {
  localStorage.clear()
  speakMock.mockReset()
  pronounceMock.mockReset()
  pronounceMock.mockImplementation(item => `spoken:${item.say}`)
})
afterEach(() => {
  act(() => { stopListening() })
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AccentButtons', () => {
  it('plays 英→美 serially and ignores callbacks from switched rows', () => {
    render(<AccentButtons word="123" rate={1.25} />)
    fireEvent.click(screen.getByRole('button', { name: '英→美' }))
    expect(speakMock).toHaveBeenCalledTimes(1)
    expect(call(0)[0]).toBe('spoken:123')
    expect(pronounceMock).toHaveBeenCalledWith({ say: '123' })
    expect(opts(0)).toMatchObject({ accent: 'en-GB', rate: 1.25, word: '123' })
    end(0)
    expect(speakMock).toHaveBeenCalledTimes(2)
    expect(opts(1).accent).toBe('en-US')
    fireEvent.click(screen.getByRole('button', { name: '美' }))
    expect(speakMock).toHaveBeenCalledTimes(3)
    expect(opts(2).accent).toBe('en-US')
    end(1)
    expect(speakMock).toHaveBeenCalledTimes(3)
    fireEvent.click(screen.getByRole('button', { name: '英' }))
    expect(speakMock).toHaveBeenCalledTimes(4)
    expect(opts(3).accent).toBe('en-GB')
    end(2)
    expect(speakMock).toHaveBeenCalledTimes(4)
    fireEvent.click(screen.getByRole('button', { name: '澳' }))
    expect(speakMock).toHaveBeenCalledTimes(5)
    expect(opts(4).accent).toBe('en-AU')
  })

  it('falls back to the matching local system voice', () => {
    const speak = vi.fn(), cancel = vi.fn()
    const voices = [
      { name: 'Daniel', lang: 'en-GB', localService: true },
      { name: 'Samantha', lang: 'en-US', localService: true },
      { name: 'Karen', lang: 'en-AU', localService: true },
    ]
    vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak, cancel })
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
    speakMock.mockImplementation((text, options) => {
      options.onFallback?.('missing-clip')
      return () => {}
    })
    render(<AccentButtons word="12" rate={1} />)
    fireEvent.click(screen.getByRole('button', { name: '英' }))
    expect(speak.mock.calls[0][0].voice.lang).toBe('en-GB')
    fireEvent.click(screen.getByRole('button', { name: '澳' }))
    expect(speak.mock.calls[1][0].voice.lang).toBe('en-AU')
    expect(speak.mock.calls[1][0].text).toBe('spoken:12')
  })
})

describe('ListenBar', () => {
  it('plays serial accents, pauses during interval and does not autoplay on next/prev', () => {
    vi.useFakeTimers()
    render(<ListenBar entries={entries} rate={1} />)
    fireEvent.click(screen.getByRole('button', { name: '连听 3 词' }))
    expect(speakMock).toHaveBeenCalledTimes(1)
    expect(call(0)[0]).toBe('spoken:alpha')
    expect(opts(0)).toMatchObject({ accent: 'en-GB', word: 'alpha', rate: 1 })
    expect(pronounceMock).toHaveBeenCalledWith(expect.objectContaining({ say: 'alpha', category: '词汇' }))
    end(0)
    expect(speakMock).toHaveBeenCalledTimes(2)
    expect(opts(1).accent).toBe('en-US')
    end(1)
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '暂停' }))
    act(() => { vi.advanceTimersByTime(5000) })
    expect(speakMock).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '下一词' }))
    expect(screen.getByText('3 / 3')).toBeTruthy()
    expect(speakMock).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '上一词' }))
    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect(speakMock).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    expect(speakMock).toHaveBeenCalledTimes(3)
    expect(call(2)[0]).toBe('spoken:beta')
    expect(opts(2).accent).toBe('en-GB')
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    end(2)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(speakMock).toHaveBeenCalledTimes(3)
  })

  it('repeats the whole list the chosen number of times and toggles meanings', () => {
    vi.useFakeTimers()
    const two = entries.slice(0, 2)
    render(<ListenBar entries={two} rate={1} />)
    fireEvent.change(screen.getByLabelText('重复'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('间隔'), { target: { value: '0' } })
    expect(screen.queryByText('甲')).toBeNull()
    fireEvent.click(screen.getByLabelText('显示释义'))
    expect(screen.getByText('甲')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '连听 2 词' }))
    for (let word = 0; word < 4; word++) {
      const before = speakMock.mock.calls.length
      expect(before).toBe(word * 2 + 1)
      end(before - 1)
      end(before)
      act(() => { vi.advanceTimersByTime(0) })
    }
    expect(speakMock.mock.calls.map(entry => entry[0])).toEqual([
      'spoken:alpha', 'spoken:alpha', 'spoken:beta', 'spoken:beta',
      'spoken:alpha', 'spoken:alpha', 'spoken:beta', 'spoken:beta',
    ])
    act(() => { vi.advanceTimersByTime(5000) })
    expect(speakMock).toHaveBeenCalledTimes(8)
  })

  it('continues last position after reopening the matching list, resetting on changed content', () => {
    vi.useFakeTimers()
    const first = render(<ListenBar entries={entries} rate={1} />)
    fireEvent.click(screen.getByRole('button', { name: '连听 3 词' }))
    const before = speakMock.mock.calls.length
    end(before - 1)
    end(before)
    expect(screen.getByText('2 / 3')).toBeTruthy()
    first.unmount()
    expect(speakMock).toHaveBeenCalledTimes(2)
    act(() => { vi.advanceTimersByTime(5000) })
    expect(speakMock).toHaveBeenCalledTimes(2)
    const second = render(<ListenBar entries={entries} rate={1} />)
    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect(speakMock).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    expect(speakMock).toHaveBeenCalledTimes(3)
    expect(call(2)[0]).toBe('spoken:beta')
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    second.rerender(<ListenBar entries={entries.slice(0, 2)} rate={1} />)
    expect(screen.getByText('1 / 2')).toBeTruthy()
    expect(speakMock).toHaveBeenCalledTimes(3)
  })

  it('keeps queue and row pronunciation exclusive and cancels late callbacks', () => {
    vi.useFakeTimers()
    render(<><AccentButtons word="alpha" rate={1} /><ListenBar entries={entries} rate={1} /></>)
    fireEvent.click(screen.getByRole('button', { name: '连听 3 词' }))
    expect(speakMock).toHaveBeenCalledTimes(1)
    const oldQueueEnd = opts(0).onEnd
    const rowGroup = screen.getByRole('group', { name: '单词语音' })
    fireEvent.click(within(rowGroup).getByRole('button', { name: '英' }))
    expect(speakMock).toHaveBeenCalledTimes(2)
    expect(opts(1).accent).toBe('en-GB')
    act(() => { oldQueueEnd?.() })
    expect(speakMock).toHaveBeenCalledTimes(2)
    act(() => { stopListening() })
    const oldRowEnd = opts(1).onEnd
    act(() => { oldRowEnd?.() })
    expect(speakMock).toHaveBeenCalledTimes(2)
  })
})
