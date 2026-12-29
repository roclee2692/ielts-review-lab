// ReplayTranscript 复盘字幕：合成夹具 + StudyText/paperLibrary 桩，无真实音频/发声。
import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

const hoisted = vi.hoisted(() => ({ bundled: true }))

vi.mock('./StudyText.jsx', () => ({
  default: ({ text, focusText }) => (
    <span data-study-text data-focus={focusText ?? ''}>
      {/* 生词探针：模拟 StudyText 的 span[data-study-word]（非 <button>）挂在句内 */}
      <span data-study-word="probe">probe</span>
      {text}
    </span>
  ),
}))
vi.mock('./paperLibrary.js', () => ({
  isBundledPaper: () => hoisted.bundled,
}))

import ReplayTranscript from './ReplayTranscript.jsx'

const playStub = vi.fn(() => Promise.resolve())
const pauseStub = vi.fn()

// 全合成句子（无真实题目内容）：0–4s / 4–9s / 9–14s。
const SENTENCES = [
  { text: 'Alpha synthetic opener line.', start: 0, end: 4, zh: '合成开场句。' },
  { text: 'Bravo answer target sentence here.', start: 4, end: 9, zh: '答案目标句。' },
  { text: 'Charlie closing synthetic line.', start: 9, end: 14, zh: '合成结尾句。' },
]
const partFixture = {
  part: 1,
  title: 'Synthetic Part',
  sentences: SENTENCES,
  questions: [{ id: 'sq2', number: 12, type: 'gap', prompt: 'Word: ______', key: 'target', cueIndex: 1, quote: 'answer target' }],
}
const bundledExam = {
  id: 'c99-t9',
  glossary: { alpha: ['甲', 'ˈælfə', 1] },
  audioManifest: { reviewSeconds: 120, parts: [{ part: 1, file: 'c99-t9/part1.mp3', durationSec: 14 }] },
}
const question12 = { id: 'sq2', number: 12, type: 'gap', prompt: 'Word: ______', key: 'target', cueIndex: 1, quote: 'answer target' }

const audioEl = (container) => container.querySelector('audio')
const rowEl = (container, i) => container.querySelector(`[data-rt-index="${i}"]`)
const fireTime = (audio, t) => {
  audio.currentTime = t
  fireEvent(audio, new Event('timeupdate'))
}
const setSelect = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

// 合成布局：安装到 Element.prototype，让 useEffect 在 render 期间即可量到几何。
const installScrollLayout = ({ viewHeight, scrollHeight, rowHeight }) => {
  const proto = Element.prototype
  const prevRect = proto.getBoundingClientRect
  const prevScrollIntoView = proto.scrollIntoView
  const prevClientHeight = Object.getOwnPropertyDescriptor(proto, 'clientHeight')
  const prevScrollHeight = Object.getOwnPropertyDescriptor(proto, 'scrollHeight')
  const scrollIntoViewSpy = vi.fn()
  proto.scrollIntoView = scrollIntoViewSpy
  proto.getBoundingClientRect = function measureRect() {
    if (this.classList?.contains('rt-scroll')) {
      const top = 100
      return { top, bottom: top + viewHeight, height: viewHeight, left: 0, right: 320, width: 320, x: 0, y: top, toJSON() {} }
    }
    const idx = this.getAttribute?.('data-rt-index')
    if (idx != null) {
      const scroller = this.closest?.('.rt-scroll')
      const scrollTop = Number(scroller?.scrollTop) || 0
      const top = 100 + Number(idx) * rowHeight - scrollTop
      return { top, bottom: top + rowHeight, height: rowHeight, left: 0, right: 320, width: 320, x: 0, y: top, toJSON() {} }
    }
    return prevRect.call(this)
  }
  Object.defineProperty(proto, 'clientHeight', {
    configurable: true,
    get() {
      return this.classList?.contains('rt-scroll') ? viewHeight : 0
    },
  })
  Object.defineProperty(proto, 'scrollHeight', {
    configurable: true,
    get() {
      return this.classList?.contains('rt-scroll') ? scrollHeight : 0
    },
  })
  return {
    scrollIntoViewSpy,
    restore() {
      proto.getBoundingClientRect = prevRect
      if (prevScrollIntoView) proto.scrollIntoView = prevScrollIntoView
      else delete proto.scrollIntoView
      if (prevClientHeight) Object.defineProperty(proto, 'clientHeight', prevClientHeight)
      else delete proto.clientHeight
      if (prevScrollHeight) Object.defineProperty(proto, 'scrollHeight', prevScrollHeight)
      else delete proto.scrollHeight
    },
  }
}

beforeEach(() => {
  hoisted.bundled = true
  playStub.mockClear().mockImplementation(() => Promise.resolve())
  pauseStub.mockClear()
  window.HTMLMediaElement.prototype.play = playStub
  window.HTMLMediaElement.prototype.pause = pauseStub
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  // visibilityState 可能被个别用例改写，恢复默认可见。
  try {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  } catch {
    /* 忽略 */
  }
})

describe('ReplayTranscript rendering', () => {
  test('renders sentences, hides zh by default, never plays on mount; evidence from cueIndex', () => {
    const { container } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={question12} showEvidence markWords={false} />,
    )
    expect(playStub).not.toHaveBeenCalled()
    expect(screen.getByText(/Alpha synthetic opener/)).toBeTruthy()
    expect(screen.queryByText('合成开场句。')).toBeNull()
    expect(rowEl(container, 1).className).toContain('is-evidence')
    expect(rowEl(container, 1).className).toContain('is-active')
    expect(screen.getByText('Q12')).toBeTruthy()
    expect(screen.getByText(/原文定位/)).toBeTruthy()
    expect(screen.queryByText(/自动匹配/)).toBeNull()
    // 证据焦点透传给 StudyText（仅证据句携带 quote）。
    const studies = container.querySelectorAll('[data-study-text]')
    expect(studies[1].getAttribute('data-focus')).toBe('answer target')
    expect(studies[0].getAttribute('data-focus')).toBe('')
  })

  test('showTranslation renders zh under sentences', () => {
    render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} showTranslation />)
    expect(screen.getByText('合成开场句。')).toBeTruthy()
    expect(screen.getByText('答案目标句。')).toBeTruthy()
  })

  test('quote-only evidence is marked auto-match needing check; absent quote marks nothing', () => {
    const autoQ = { id: 'sq9', number: 9, type: 'gap', prompt: 'W: ______', key: 'target', quote: 'answer target' }
    const { container, rerender } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={autoQ} showEvidence />,
    )
    expect(rowEl(container, 1).className).toContain('is-evidence')
    expect(screen.getByText(/自动匹配，需核对/)).toBeTruthy()
    playStub.mockClear()
    rerender(
      <ReplayTranscript
        exam={bundledExam}
        part={partFixture}
        question={{ id: 'sq8', number: 8, type: 'gap', prompt: 'W: ______', key: 'x', quote: 'no such synthetic words' }}
        showEvidence
      />,
    )
    expect(container.querySelector('.rt-evidence-badge')).toBeNull()
    expect(playStub).not.toHaveBeenCalled()
  })

  test('changing question jumps highlight without sound', () => {
    const { container, rerender } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={question12} showEvidence />,
    )
    playStub.mockClear()
    rerender(
      <ReplayTranscript
        exam={bundledExam}
        part={partFixture}
        question={{ id: 'sq3', number: 13, type: 'gap', prompt: 'W: ______', key: 'line', cueIndex: 2 }}
        showEvidence
      />,
    )
    expect(playStub).not.toHaveBeenCalled()
    expect(rowEl(container, 2).className).toContain('is-active')
    expect(rowEl(container, 2).className).toContain('is-evidence')
  })
})

describe('ReplayTranscript evidence scrolling', () => {
  const longSentences = Array.from({ length: 10 }, (_, i) => ({
    text: `Synthetic row ${i + 1} content`,
    start: i * 2,
    end: i * 2 + 2,
    zh: '',
  }))
  const longPart = { part: 1, title: 'Synthetic Long', sentences: longSentences, questions: [] }
  const longExam = {
    id: 'c99-t9',
    audioManifest: { parts: [{ part: 1, file: 'c99-t9/part1.mp3', durationSec: 20 }] },
  }
  const spanQ = {
    id: 'lq42', number: 42, type: 'gap', prompt: 'Word: ______', key: 'row', cueIndex: 3,
    quote: 'Synthetic row 4 content Synthetic row 5 content Synthetic row 6 content',
  }

  test('centers a fitting multi-row evidence span inside the transcript scroll pane only', () => {
    const layout = installScrollLayout({ viewHeight: 200, scrollHeight: 400, rowHeight: 40 })
    try {
      const { container } = render(
        <ReplayTranscript exam={longExam} part={longPart} question={spanQ} showEvidence />,
      )
      const scroller = container.querySelector('.rt-scroll')
      // Evidence rows 3..5 occupy content y=120..240 (height 120) in a 200px pane: center => 80.
      expect(scroller.scrollTop).toBe(80)
      expect(layout.scrollIntoViewSpy).not.toHaveBeenCalled()
      expect(window.scrollY).toBe(0)
      expect(rowEl(container, 3).className).toContain('is-evidence')
      expect(rowEl(container, 4).className).toContain('is-evidence')
      expect(rowEl(container, 5).className).toContain('is-evidence')
    } finally {
      layout.restore()
    }
  })

  test('evidence span taller than the pane reveals its start with context above', () => {
    const tallQ = {
      id: 'lq43', number: 43, type: 'gap', prompt: 'Word: ______', key: 'row', cueIndex: 2,
      quote: 'Synthetic row 3 content Synthetic row 4 content Synthetic row 5 content Synthetic row 6 content Synthetic row 7 content',
    }
    const layout = installScrollLayout({ viewHeight: 100, scrollHeight: 400, rowHeight: 40 })
    try {
      const { container } = render(
        <ReplayTranscript exam={longExam} part={longPart} question={tallQ} showEvidence />,
      )
      const scroller = container.querySelector('.rt-scroll')
      // Evidence rows 2..6 start at y=80 and are taller than 100px: reveal start with 12px context.
      expect(scroller.scrollTop).toBe(68)
      expect(layout.scrollIntoViewSpy).not.toHaveBeenCalled()
      expect(rowEl(container, 2).className).toContain('is-evidence')
      expect(rowEl(container, 6).className).toContain('is-evidence')
    } finally {
      layout.restore()
    }
  })
})

describe('ReplayTranscript playback', () => {
  test('sentence click plays from sentence start with trusted bundled src', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText(/Bravo answer target/))
    expect(playStub).toHaveBeenCalledTimes(1)
    const audio = audioEl(container)
    expect(audio.getAttribute('src')).toContain('ielts-exam/c99-t9/part1.mp3')
    expect(audio.currentTime).toBe(4)
    expect(screen.getByLabelText('暂停')).toBeTruthy()
  })

  test('keyboard Enter on a row plays that sentence', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.keyDown(rowEl(container, 2), { key: 'Enter' })
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(9)
  })

  test('answer-sentence button jumps and replays the cue sentence', () => {
    const { container } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={question12} showEvidence />,
    )
    playStub.mockClear()
    fireEvent.click(screen.getByLabelText(/播放答案句/))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(4)
  })

  test('single mode with repeat 1 stops at segment end', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText('单句'))
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).toHaveBeenCalledTimes(1)
    pauseStub.mockClear()
    fireTime(audioEl(container), 4.2)
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(4)
  })

  test('continuous mode advances to the next sentence at segment end', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).toHaveBeenCalledTimes(1)
    fireTime(audioEl(container), 4.2)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(4)
    expect(rowEl(container, 1).className).toContain('is-active')
  })

  test('repeat 2 replays the segment once, then stops in single mode', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText('单句'))
    setSelect('重复次数', '2')
    setSelect('循环间隔（秒）', '0')
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    fireTime(audioEl(container), 4.2)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(0)
    pauseStub.mockClear()
    fireTime(audioEl(container), 4.2)
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(2)
  })

  test('loop gap delays the repeat until the interval elapses', () => {
    vi.useFakeTimers()
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText('单句'))
    setSelect('重复次数', '2')
    setSelect('循环间隔（秒）', '1')
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).toHaveBeenCalledTimes(1)
    fireTime(audioEl(container), 4.2)
    expect(playStub).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(0)
  })

  test('gap immediately pauses underlying audio at cue end and keeps playing intention', () => {
    vi.useFakeTimers()
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText('单句'))
    setSelect('重复次数', '2')
    setSelect('循环间隔（秒）', '1')
    playStub.mockClear()
    pauseStub.mockClear()
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).toHaveBeenCalledTimes(1)
    fireTime(audioEl(container), 4.2)
    expect(pauseStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(4)
    expect(screen.getByLabelText('暂停')).toBeTruthy()
    expect(playStub).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(999)
    expect(playStub).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(0)
  })

  test('user pause during scheduled gap cancels pending replay/advance', () => {
    vi.useFakeTimers()
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '1')
    playStub.mockClear()
    pauseStub.mockClear()
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    fireTime(audioEl(container), 4.2)
    expect(screen.getByLabelText('暂停')).toBeTruthy()
    expect(pauseStub).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText('暂停'))
    expect(screen.getByLabelText('播放')).toBeTruthy()
    expect(pauseStub).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(5000)
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(4)
  })

  test('explicit sentence start updates active row immediately before timeupdate', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    fireTime(audioEl(container), 1)
    expect(rowEl(container, 0).className).toContain('is-active')
    fireEvent.click(screen.getByText(/Charlie closing/))
    expect(audioEl(container).currentTime).toBe(9)
    expect(rowEl(container, 2).className).toContain('is-active')
    expect(rowEl(container, 0).className).not.toContain('is-active')
  })

  test('continuous mode stops at the last cue instead of advancing', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    fireEvent.click(screen.getByText(/Charlie closing/))
    expect(playStub).toHaveBeenCalledTimes(1)
    pauseStub.mockClear()
    fireTime(audioEl(container), 14.1)
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(1)
  })

  test('prev/next while paused select and seek silently (no play call)', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText(/Bravo answer target/))
    fireEvent.click(screen.getByLabelText('暂停'))
    expect(playStub).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText('下一句'))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(9)
    expect(rowEl(container, 2).className).toContain('is-active')
  })

  test('seek drag while paused moves playhead without playing', () => {
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.change(screen.getByLabelText('播放进度'), { target: { value: '9.5' } })
    expect(playStub).not.toHaveBeenCalled()
    expect(audioEl(container).currentTime).toBe(9.5)
    expect(rowEl(container, 2).className).toContain('is-active')
  })

  test('unmount pauses playback', () => {
    const { container, unmount } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={null} />,
    )
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).toHaveBeenCalledTimes(1)
    pauseStub.mockClear()
    unmount()
    expect(pauseStub).toHaveBeenCalled()
    expect(container).toBeTruthy()
  })

  test('hiding the tab pauses playback', () => {
    render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).toHaveBeenCalledTimes(1)
    pauseStub.mockClear()
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(pauseStub).toHaveBeenCalled()
  })

  test('part switch stops sound and resets position without autoplay', () => {
    const part2 = { ...partFixture, part: 2, sentences: SENTENCES }
    const exam2 = {
      ...bundledExam,
      audioManifest: {
        reviewSeconds: 120,
        parts: [
          { part: 1, file: 'c99-t9/part1.mp3', durationSec: 14 },
          { part: 2, file: 'c99-t9/part2.mp3', durationSec: 14 },
        ],
      },
    }
    const { rerender } = render(<ReplayTranscript exam={exam2} part={partFixture} question={null} />)
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).toHaveBeenCalledTimes(1)
    pauseStub.mockClear()
    rerender(<ReplayTranscript exam={exam2} part={part2} question={null} />)
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(1)
  })

  test('auto-follow scrolls during playback and stops when opted out', () => {
    const scrollSpy = vi.fn()
    const proto = Element.prototype
    const prevScroll = proto.scrollIntoView
    proto.scrollIntoView = scrollSpy
    try {
      const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={null} />)
      setSelect('重复次数', '1')
      setSelect('循环间隔（秒）', '0')
      fireEvent.click(screen.getByText(/Alpha synthetic/))
      scrollSpy.mockClear()
      fireTime(audioEl(container), 4.2)
      expect(scrollSpy).toHaveBeenCalled()
      // 关闭跟随后再播放到段尾推进：不应再滚动。
      fireEvent.click(screen.getByText('跟随字幕'))
      fireEvent.click(screen.getByText(/Alpha synthetic/))
      scrollSpy.mockClear()
      fireTime(audioEl(container), 4.2)
      expect(scrollSpy).not.toHaveBeenCalled()
    } finally {
      if (prevScroll) proto.scrollIntoView = prevScroll
      else delete proto.scrollIntoView
    }
  })
})

describe('ReplayTranscript fallbacks', () => {
  test('non-bundled exam: no trusted src, play disabled, clicks never sound', () => {
    hoisted.bundled = false
    const { container } = render(<ReplayTranscript exam={bundledExam} part={partFixture} question={question12} showEvidence />)
    expect(audioEl(container).getAttribute('src')).toBeNull()
    expect(screen.getByLabelText('播放').disabled).toBe(true)
    expect(screen.getByText(/本地音频不可用/)).toBeTruthy()
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).not.toHaveBeenCalled()
    expect(rowEl(container, 0).className).toContain('is-active')
  })

  test('bundled part without manifest entry: no src, no sound', () => {
    const examNoEntry = { ...bundledExam, audioManifest: { reviewSeconds: 120, parts: [] } }
    const { container } = render(<ReplayTranscript exam={examNoEntry} part={partFixture} question={null} />)
    expect(audioEl(container).getAttribute('src')).toBeNull()
    expect(screen.getByLabelText('播放').disabled).toBe(true)
    fireEvent.click(screen.getByText(/Alpha synthetic/))
    expect(playStub).not.toHaveBeenCalled()
  })

  test('no-cue transcript fallback renders lines and click selects without fabricated seek', () => {
    const barePart = {
      part: 1,
      transcript: 'First bare synthetic line. Second bare synthetic line here. Third bare line follows.',
      questions: [],
    }
    const { container } = render(<ReplayTranscript exam={bundledExam} part={barePart} question={null} />)
    expect(screen.getByText(/First bare synthetic line/)).toBeTruthy()
    expect(screen.getByText(/Third bare line/)).toBeTruthy()
    fireEvent.click(screen.getByText(/Second bare synthetic/))
    // 回退整段播放：不伪造时间定位，currentTime 不被改写。
    expect(audioEl(container).currentTime).toBe(0)
    expect(rowEl(container, 1).className).toContain('is-active')
  })
})

describe('ReplayTranscript range playback（答案窗 + 连前一句）', () => {
  // 合成「that」跨句例：quote 尾跨第 2–3 句（索引 1–2），cueIndex 锚在第 2 句。
  const MULTI_SENTENCES = [
    { text: 'Welcome synthetic visitors here.', start: 0, end: 3, zh: '欢迎句。' },
    { text: 'The path goes by the lake that', start: 3, end: 6, zh: '小径经过湖边，' },
    { text: 'lies beyond the pine trees.', start: 6, end: 9, zh: '在松树之后。' },
    { text: 'Tea is served afterwards.', start: 9, end: 12, zh: '随后奉茶。' },
  ]
  const multiPart = { part: 1, title: 'Synthetic Multi', sentences: MULTI_SENTENCES, questions: [] }
  const multiExam = {
    id: 'c99-t9',
    glossary: {},
    audioManifest: { parts: [{ part: 1, file: 'c99-t9/part1.mp3', durationSec: 12 }] },
  }
  const multiQ = {
    id: 'mq12', number: 12, type: 'gap', prompt: 'Beyond: ______',
    key: 'pines', cueIndex: 1, quote: 'lake that lies beyond',
  }
  const renderMulti = () => render(
    <ReplayTranscript exam={multiExam} part={multiPart} question={multiQ} showEvidence />,
  )

  test('multi-cue quote highlights the whole span, one badge, silent on mount', () => {
    const { container } = renderMulti()
    expect(playStub).not.toHaveBeenCalled()
    expect(rowEl(container, 1).className).toContain('is-evidence')
    expect(rowEl(container, 2).className).toContain('is-evidence')
    expect(rowEl(container, 0).className).not.toContain('is-evidence')
    expect(rowEl(container, 3).className).not.toContain('is-evidence')
    expect(container.querySelectorAll('.rt-evidence-badge')).toHaveLength(1)
    expect(screen.getByText(/第 2–3 句/)).toBeTruthy()
    expect(screen.queryByText(/自动匹配/)).toBeNull()
    const studies = container.querySelectorAll('[data-study-text]')
    expect(studies[1].getAttribute('data-focus')).toBe('lake that lies beyond')
    expect(studies[2].getAttribute('data-focus')).toBe('lake that lies beyond')
    expect(studies[0].getAttribute('data-focus')).toBe('')
  })

  test('answer button plays the full multi-cue window and stops at its end', () => {
    const { container } = renderMulti()
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    playStub.mockClear()
    fireEvent.click(screen.getByLabelText(/播放答案句/))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(3)
    fireTime(audioEl(container), 6.2)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(6)
    expect(rowEl(container, 2).className).toContain('is-active')
    pauseStub.mockClear()
    fireTime(audioEl(container), 9.2)
    // 窗末停住，不越窗播到第 4 句（连续模式也不会）
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(2)
  })

  test('连前一句 seeks the previous cue and runs through the answer end', () => {
    const { container } = renderMulti()
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    playStub.mockClear()
    fireEvent.click(screen.getByLabelText(/连前一句/))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(0)
    fireTime(audioEl(container), 3.2)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(3)
    fireTime(audioEl(container), 6.2)
    expect(playStub).toHaveBeenCalledTimes(3)
    expect(audioEl(container).currentTime).toBe(6)
    pauseStub.mockClear()
    fireTime(audioEl(container), 9.2)
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(3)
  })

  test('range end snaps underlying currentTime to the precise window end', () => {
    const { container } = renderMulti()
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    playStub.mockClear()
    pauseStub.mockClear()
    fireEvent.click(screen.getByLabelText(/播放答案句/))
    fireTime(audioEl(container), 6.2)
    fireTime(audioEl(container), 9.6)
    expect(pauseStub).toHaveBeenCalled()
    expect(audioEl(container).currentTime).toBe(9)
    expect(playStub).toHaveBeenCalledTimes(2)
  })

  test('single-cue context window stops at answer end instead of advancing', () => {
    const { container } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={question12} showEvidence />,
    )
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    playStub.mockClear()
    fireEvent.click(screen.getByLabelText(/连前一句/))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(0)
    fireTime(audioEl(container), 4.2)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(4)
    pauseStub.mockClear()
    fireTime(audioEl(container), 9.2)
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(rowEl(container, 2).className).not.toContain('is-active')
  })

  test('repeat count loops the whole window, then stops at window end', () => {
    const { container } = renderMulti()
    setSelect('重复次数', '2')
    setSelect('循环间隔（秒）', '0')
    playStub.mockClear()
    fireEvent.click(screen.getByLabelText(/连前一句/))
    fireTime(audioEl(container), 3.2)
    fireTime(audioEl(container), 6.2)
    expect(playStub).toHaveBeenCalledTimes(3)
    fireTime(audioEl(container), 9.2)
    // 整窗第 2 轮：回到窗首重播
    expect(playStub).toHaveBeenCalledTimes(4)
    expect(audioEl(container).currentTime).toBe(0)
    fireTime(audioEl(container), 3.2)
    fireTime(audioEl(container), 6.2)
    expect(playStub).toHaveBeenCalledTimes(6)
    pauseStub.mockClear()
    fireTime(audioEl(container), 9.2)
    expect(pauseStub).toHaveBeenCalled()
    expect(playStub).toHaveBeenCalledTimes(6)
  })

  test('gap interval delays both in-window advance and window loop', () => {
    vi.useFakeTimers()
    const { container } = renderMulti()
    setSelect('重复次数', '2')
    setSelect('循环间隔（秒）', '1')
    playStub.mockClear()
    fireEvent.click(screen.getByLabelText(/连前一句/))
    expect(playStub).toHaveBeenCalledTimes(1)
    fireTime(audioEl(container), 3.2)
    expect(playStub).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(playStub).toHaveBeenCalledTimes(2)
    expect(audioEl(container).currentTime).toBe(3)
    fireTime(audioEl(container), 6.2)
    expect(playStub).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1000)
    expect(playStub).toHaveBeenCalledTimes(3)
    expect(audioEl(container).currentTime).toBe(6)
    fireTime(audioEl(container), 9.2)
    expect(playStub).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(1000)
    expect(playStub).toHaveBeenCalledTimes(4)
    expect(audioEl(container).currentTime).toBe(0)
  })

  test('first-cue evidence: 连前一句 disabled and silent, answer window still plays', () => {
    const firstQ = { id: 'fq1', number: 1, type: 'gap', prompt: 'W: ______', key: 'Alpha', cueIndex: 0, quote: 'Alpha synthetic' }
    const { container } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={firstQ} showEvidence />,
    )
    const ctxBtn = screen.getByLabelText(/连前一句/)
    expect(ctxBtn.disabled).toBe(true)
    playStub.mockClear()
    fireEvent.click(ctxBtn)
    expect(playStub).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText(/播放答案句/))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(0)
  })

  test('pause preserves the range window; resume continues inside it', () => {
    const { container } = renderMulti()
    setSelect('重复次数', '1')
    setSelect('循环间隔（秒）', '0')
    playStub.mockClear()
    fireEvent.click(screen.getByLabelText(/连前一句/))
    expect(playStub).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByLabelText('暂停'))
    fireEvent.click(screen.getByLabelText('播放'))
    expect(playStub).toHaveBeenCalledTimes(2)
    fireTime(audioEl(container), 3.2)
    expect(playStub).toHaveBeenCalledTimes(3)
    expect(audioEl(container).currentTime).toBe(3)
  })

  test('clicking or keying a gloss word never triggers sentence playback', () => {
    const { container } = render(
      <ReplayTranscript exam={bundledExam} part={partFixture} question={null} markWords />,
    )
    const probe = container.querySelector('[data-rt-index="1"] [data-study-word="probe"]')
    expect(probe).toBeTruthy()
    fireEvent.click(probe)
    expect(playStub).not.toHaveBeenCalled()
    fireEvent.keyDown(probe, { key: 'Enter' })
    expect(playStub).not.toHaveBeenCalled()
    // 句文本本身仍可点播（对照）
    fireEvent.click(screen.getByText(/Bravo answer target/))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(audioEl(container).currentTime).toBe(4)
  })
})
