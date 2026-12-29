import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Listening, { DeviceCheck } from './Listening.jsx'
import { LISTENING_AUDIO_MANIFEST as MANIFEST } from './audioManifest.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = path.resolve(HERE, '..', '..', '..', '..', 'public', 'ielts-exam')

// jsdom 不实现媒体播放；这里用可控桩替代，个别用例再覆写。
const playStub = vi.fn(() => Promise.resolve())
const pauseStub = vi.fn()

// 与壳层 sample 数据解耦的最小考试夹具（4 个 Part，覆盖全部题型）。
const q = (id, number, type, extra = {}) => ({ id, number, type, instruction: 'test instruction', ...extra })
const fixtureExam = {
  isSyntheticSample: true,
  listening: {
    parts: [
      { part: 1, title: 'Fixture Part 1', questions: [q('f1', 1, 'gap', { prompt: 'Name: ______' }), q('f2', 2, 'mcq', { prompt: 'Pick one', options: ['A. one', 'B. two', 'C. three'] })] },
      { part: 2, title: 'Fixture Part 2', questions: [q('f3', 3, 'matching', { prompt: 'Match', options: ['A', 'B', 'C'] }), q('f4', 4, 'mcq-multi', { prompt: 'Pick two', options: ['A. alpha', 'B. beta', 'C. gamma'] })] },
      { part: 3, title: 'Fixture Part 3', questions: [q('f5', 5, 'gap', { prompt: 'Word: ______' })] },
      { part: 4, title: 'Fixture Part 4', questions: [q('f6', 6, 'gap', { prompt: 'Last: ______' })] },
    ],
  },
}

// 40 题夹具：每 Part 10 道连续编号题，覆盖底部导航展开与进度。
const tenPerPartExam = {
  isSyntheticSample: true,
  listening: {
    parts: [1, 2, 3, 4].map((part) => ({
      part,
      title: `Synthetic Part ${part}`,
      questions: Array.from({ length: 10 }, (_, i) => {
        const n = (part - 1) * 10 + i + 1
        return q(`t${n}`, n, 'gap', { prompt: `Synthetic prompt ${n}: ______` })
      }),
    })),
  },
}

// 合成地图题夹具：安全内联图 + 仅字母选项的连续 matching 段，绝不使用真实试卷题面。
const MAP_FIGURE = 'data:image/png;base64,AAAA'
const MAP_OPTIONS = ['A. A', 'B. B', 'C. C', 'D. D', 'E. E', 'F. F', 'G. G', 'H. H']
const syntheticMapExam = {
  isSyntheticSample: true,
  listening: {
    parts: [
      {
        part: 1,
        title: 'Synthetic Warm-up Part',
        questions: [q('warm1', 1, 'gap', { prompt: 'Warm-up: ______', instruction: 'Complete the warm-up.' })],
      },
      {
        part: 2,
        title: 'Synthetic Map Part',
        questions: [
          ...Array.from({ length: 6 }, (_, i) =>
            q(`map${11 + i}`, 11 + i, 'matching', {
              prompt: `Synthetic stop ${i + 1}`,
              instruction: 'Label the synthetic plan.',
              options: [...MAP_OPTIONS],
              ...(i === 0 ? { figureUrl: MAP_FIGURE, figureLabel: 'Synthetic site plan' } : {}),
              key: i === 0 ? 'D' : 'H',
              reasonZh: 'HIDDEN_REASON_Z',
              quote: 'HIDDEN_QUOTE_Z',
              trapZh: 'HIDDEN_TRAP_Z',
            }),
          ),
          q('map21', 21, 'mcq', {
            prompt: 'Synthetic follow-up',
            instruction: 'Choose one synthetic follow-up.',
            options: ['A. alpha', 'B. beta'],
            key: 'B',
          }),
        ],
      },
    ],
  },
}

const legacyGuardExam = {
  isSyntheticSample: true,
  listening: {
    parts: [{
      part: 1,
      title: 'Synthetic Legacy Guard Part',
      questions: [
        q('guard1', 1, 'gap', { prompt: 'Before: ______', instruction: 'Complete the warm-up.' }),
        q('guard2', 2, 'matching', {
          prompt: 'Unsafe stop 1',
          instruction: 'Label the unsafe plan.',
          options: [...MAP_OPTIONS],
          figureUrl: 'https://example.invalid/plan.png',
        }),
        q('guard3', 3, 'matching', {
          prompt: 'Unsafe stop 2',
          instruction: 'Label the unsafe plan.',
          options: [...MAP_OPTIONS],
        }),
        q('guard4', 4, 'matching', {
          prompt: 'Descriptive stop 1',
          instruction: 'Match the descriptive list.',
          options: ['A. alpha', 'B. beta', 'C. gamma'],
          figureUrl: MAP_FIGURE,
        }),
        q('guard5', 5, 'matching', {
          prompt: 'Descriptive stop 2',
          instruction: 'Match the descriptive list.',
          options: ['A. alpha', 'B. beta', 'C. gamma'],
        }),
        q('guard6', 6, 'mcq', {
          prompt: 'Bare mcq',
          instruction: 'Choose one bare.',
          options: [...MAP_OPTIONS],
          figureUrl: MAP_FIGURE,
        }),
      ],
    }],
  },
}

// 导入真题：partNumber 形状 + 本地音频。
const importedExam = {
  listening: {
    parts: [
      { partNumber: 1, title: 'Imported Part 1', audioUrl: 'blob:local-audio', questions: [q('i1', 1, 'gap', { prompt: 'Name: ______' })] },
      { partNumber: 2, title: 'Imported Part 2', questions: [q('i2', 2, 'gap', { prompt: 'Word: ______' })] },
    ],
  },
}

function makePatch() {
  return vi.fn()
}

const mainAudio = () => document.querySelector('audio[aria-label="Listening playback"]')

beforeEach(() => {
  playStub.mockClear().mockImplementation(() => Promise.resolve())
  pauseStub.mockClear()
  window.HTMLMediaElement.prototype.play = playStub
  window.HTMLMediaElement.prototype.pause = pauseStub
})

afterEach(() => {
  cleanup()
  // 防止某个用例超时后假定时器泄漏到后续用例
  vi.useRealTimers()
})

describe('listening audio assets + manifest', () => {
  test('four parts and device check exist on disk with sane durations and cues', () => {
    expect(MANIFEST.parts).toHaveLength(4)
    const files = ['device-check.m4a', ...MANIFEST.parts.map((p) => p.file)]
    for (const file of files) {
      expect(fs.existsSync(path.join(PUBLIC_DIR, file)), file).toBe(true)
    }
    for (const part of MANIFEST.parts) {
      expect(part.durationSec).toBeGreaterThan(20)
      expect(part.cues).toHaveLength(10)
      let lastStart = -1
      for (const cue of part.cues) {
        expect(cue.startSec).toBeGreaterThanOrEqual(0)
        expect(cue.endSec).toBeLessThanOrEqual(part.durationSec)
        expect(cue.endSec).toBeGreaterThan(cue.startSec)
        expect(cue.startSec).toBeGreaterThanOrEqual(lastStart)
        lastStart = cue.startSec
      }
    }
    expect(MANIFEST.deviceCheck.durationSec).toBeGreaterThan(2)
    expect(MANIFEST.reviewSeconds).toBe(120)
  })
})

describe('Listening stage', () => {
  test('renders part nav; gap answer and flag are patched with merged stage objects', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} volume={0.8} />)

    for (let p = 1; p <= 4; p++) expect(screen.getByText(`Part ${p}`)).toBeTruthy()

    const input = screen.getByLabelText('Answer for question 1')
    fireEvent.change(input, { target: { value: 'Aldridge' } })
    const answerPatch = patch.mock.calls.map((c) => c[0]).find((arg) => arg.answers?.f1 === 'Aldridge')
    expect(answerPatch).toBeTruthy()
    expect(answerPatch.answers.f2).toBeUndefined()

    fireEvent.click(screen.getByLabelText('Flag question 1'))
    const flagPatch = patch.mock.calls.map((c) => c[0]).find((arg) => arg.flags?.f1 === true)
    expect(flagPatch).toBeTruthy()
  })

  test('shapes part and partNumber into 1-4 and plays manifest order', () => {
    const patch = makePatch()
    const shapeExam = {
      isSyntheticSample: true,
      listening: {
        parts: [
          { partNumber: 2, title: 'Shaped 2', questions: [q('s2', 11, 'gap', { prompt: 'X: ______' })] },
          { part: 1, title: 'Shaped 1', questions: [q('s1', 1, 'gap', { prompt: 'Y: ______' })] },
        ],
      },
    }
    render(<Listening exam={shapeExam} strict data={{}} patch={patch} />)
    const navNames = screen.getAllByText(/^Part \d$/).map((n) => n.textContent)
    expect(navNames).toEqual(['Part 1', 'Part 2'])
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
  })

  test('bottom question nav sits in the footer, expands ten consecutive numbers for the current part only', () => {
    const patch = makePatch()
    render(<Listening exam={tenPerPartExam} strict data={{}} patch={patch} />)
    const root = document.querySelector('.cxl-root')
    const nav = screen.getByRole('navigation', { name: 'Listening parts' })
    const footer = nav.closest('footer.cxl-footer')
    const part = root.querySelector('.cxl-part')
    expect(footer).toBeTruthy()
    expect(root.lastElementChild).toBe(footer)
    expect([...root.children].indexOf(footer)).toBeGreaterThan([...root.children].indexOf(part))

    let parts = [...nav.querySelectorAll('.cxl-nav-part')]
    expect(parts).toHaveLength(4)
    expect(parts[0].textContent).toContain('Part 1')
    expect(parts[0].textContent).toContain('0/10')
    expect(parts[1].textContent).toContain('Part 2')
    expect(parts[1].textContent).toContain('0/10')
    expect(parts[0].getAttribute('aria-current')).toBe('true')
    expect([...nav.querySelectorAll('.cxl-nav-nums .cxl-nav-num')].map((b) => b.textContent))
      .toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])

    fireEvent.click(parts[1])
    parts = [...nav.querySelectorAll('.cxl-nav-part')]
    expect(parts[1].getAttribute('aria-current')).toBe('true')
    expect(parts[0].getAttribute('aria-current')).toBeNull()
    expect([...nav.querySelectorAll('.cxl-nav-nums .cxl-nav-num')].map((b) => b.textContent))
      .toEqual(['11', '12', '13', '14', '15', '16', '17', '18', '19', '20'])
    expect(screen.getByRole('button', { name: /^Question 11,/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Question 1,/ })).toBeNull()
  })

  test('question nav reflects focus, answered and flag states without correctness and updates progress', () => {
    const patch = makePatch()
    render(<Listening exam={tenPerPartExam} strict data={{}} patch={patch} />)
    const nav = screen.getByRole('navigation', { name: 'Listening parts' })
    const q1 = screen.getByRole('button', { name: /^Question 1,/ })
    const q2 = screen.getByRole('button', { name: /^Question 2,/ })
    expect(q1.getAttribute('aria-label')).toBe('Question 1, not answered')
    expect(q1.className).not.toMatch(/correct|right|wrong/i)

    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'alpha' } })
    expect(q1.className).toContain('is-answered')
    expect(q1.getAttribute('aria-label')).toBe('Question 1, answered')
    fireEvent.click(screen.getByLabelText('Flag question 1'))
    expect(q1.className).toContain('is-flagged')
    expect(q1.getAttribute('aria-label')).toBe('Question 1, answered, flagged')
    expect(nav.querySelector('.cxl-nav-part.is-active').textContent).toContain('1/10')

    fireEvent.focus(screen.getByLabelText('Answer for question 2'))
    expect(q2.className).toContain('is-current')
    expect(q2.getAttribute('aria-current')).toBe('true')
    expect(q2.getAttribute('aria-label')).toBe('Question 2, not answered')
    expect(nav.textContent).not.toMatch(/correct|incorrect|right|wrong/i)
  })

  test('question nav jumps within the scroll area and focuses radio/blank without selecting or playback side effects', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    const scrollSpy = vi.fn()
    const originalScroll = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollSpy
    try {
      const calls = playStub.mock.calls.length
      const src = mainAudio().getAttribute('src')

      fireEvent.click(screen.getByRole('button', { name: /^Question 2,/ }))
      const radio = screen.getByLabelText('A. one')
      expect(document.activeElement).toBe(radio)
      expect(radio.checked).toBe(false)
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'center' })
      expect(patch.mock.calls.some((c) => c[0].answers?.f2 != null)).toBe(false)

      scrollSpy.mockClear()
      fireEvent.click(screen.getByRole('button', { name: /^Question 1,/ }))
      const blank = screen.getByLabelText('Answer for question 1')
      expect(document.activeElement).toBe(blank)
      expect(blank.value).toBe('')
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'center' })
      expect(playStub.mock.calls.length).toBe(calls)
      expect(mainAudio().getAttribute('src')).toBe(src)
    } finally {
      if (originalScroll === undefined) delete Element.prototype.scrollIntoView
      else Element.prototype.scrollIntoView = originalScroll
    }
  })

  test('question nav focuses a native completion select without changing its selection', () => {
    const patch = makePatch()
    const selectExam = {
      isSyntheticSample: true,
      listening: {
        parts: [{
          part: 1,
          title: 'Synthetic Select Part',
          groups: [{
            id: 'synthetic-select-group',
            type: 'completion',
            range: [1, 2],
            instructions: 'Choose synthetic options.',
            options: ['A. alpha', 'B. beta'],
            content: [{ t: 'p', text: 'Pick {{1}} and {{2}}.' }],
          }],
          questions: [q('sel1', 1, 'gap'), q('sel2', 2, 'gap')],
        }],
      },
    }
    const scrollSpy = vi.fn()
    const originalScroll = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollSpy
    try {
      render(<Listening exam={selectExam} strict data={{}} patch={patch} />)
      const calls = playStub.mock.calls.length
      fireEvent.click(screen.getByRole('button', { name: /^Question 2,/ }))
      const select = screen.getByLabelText('Answer 2')
      expect(select.tagName).toBe('SELECT')
      expect(document.activeElement).toBe(select)
      expect(select.value).toBe('')
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'center' })
      expect(patch.mock.calls.every((c) => Object.keys(c[0].answers ?? {}).length === 0)).toBe(true)
      expect(playStub.mock.calls.length).toBe(calls)
    } finally {
      if (originalScroll === undefined) delete Element.prototype.scrollIntoView
      else Element.prototype.scrollIntoView = originalScroll
    }
  })

  test('mcq stores a letter; mcq-multi stores sorted letters; matching stores letter', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)

    fireEvent.click(screen.getByLabelText('C. three'))
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.f2 === 'C')).toBe(true)

    // matching 与 mcq-multi 在 Part 2，先切过去
    fireEvent.click(screen.getByText('Part 2'))
    const boxC = screen.getByLabelText('C. gamma')
    const boxA = screen.getByLabelText('A. alpha')
    fireEvent.click(boxC) // C
    fireEvent.click(boxA) // A → 应排序为 A,C
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.f4 === 'A,C')).toBe(true)
  })

  test('strict mode hides replay/seek; free mode exposes them via one compact play-part select', () => {
    const patch = makePatch()
    const { unmount } = render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    expect(screen.queryByRole('slider', { name: /seek/i })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Replay part' })).toBeNull()
    expect(screen.queryByLabelText('Play part')).toBeNull()
    unmount()

    render(<Listening exam={fixtureExam} strict={false} data={{}} patch={patch} />)
    expect(screen.getByRole('slider', { name: /seek/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Replay part' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Back to 0:00' })).toBeTruthy()
    // No four large duplicate Play buttons: one small select instead.
    expect(screen.queryAllByRole('button', { name: /^Play Part/ })).toHaveLength(0)
    const sel = screen.getByLabelText('Play part')
    expect([...sel.querySelectorAll('option')].filter((o) => o.value !== '')).toHaveLength(4)
    fireEvent.change(sel, { target: { value: '3' } })
    expect(mainAudio().getAttribute('src')).toContain('part3.m4a')
  })

  test('part heading de-duplicates "Part 1 · Part 1" titles and suppresses a bare Part label', () => {
    const patch = makePatch()
    const dupExam = {
      isSyntheticSample: true,
      listening: {
        parts: [
          { part: 1, title: 'Part 1 · Part 1 · Fixture topic', questions: [q('d1', 1, 'gap', { prompt: 'X: ______' })] },
          { part: 2, title: 'Part 2', questions: [q('d2', 2, 'gap', { prompt: 'Y: ______' })] },
        ],
      },
    }
    render(<Listening exam={dupExam} strict data={{}} patch={patch} />)
    expect(screen.getByText('Fixture topic')).toBeTruthy()
    expect(screen.queryByText(/Part 1 · Part 1/)).toBeNull()
    fireEvent.click(screen.getByText('Part 2'))
    expect(document.querySelector('.cxl-part-title')).toBeNull()
    expect(screen.getByLabelText('Answer for question 2')).toBeTruthy()
  })

  test('strict mode never shows is-cue highlight; free mode highlights the current cue', () => {
    const patch = makePatch()
    const q1Cue = MANIFEST.parts[0].cues.find((c) => c.q === 1)
    const cueMidSec = (q1Cue.startSec + q1Cue.endSec) / 2 // Part 1 cue q1 真实区间中点
    const { unmount } = render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    let audio = mainAudio()
    audio.currentTime = cueMidSec
    fireEvent(audio, new Event('timeupdate'))
    expect(document.querySelector('.cxl-question.is-cue')).toBeNull()
    unmount()

    render(<Listening exam={fixtureExam} strict={false} data={{}} patch={patch} />)
    audio = mainAudio()
    audio.currentTime = cueMidSec
    fireEvent(audio, new Event('timeupdate'))
    const cue = document.querySelector('.cxl-question.is-cue .cxl-q-num')
    expect(cue).toBeTruthy()
    expect(cue.textContent).toBe('1')
  })

  test('starts at saved cursor: resumes part 3 at 12s without restarting from part 1', () => {
    const patch = makePatch()
    render(
      <Listening
        exam={fixtureExam}
        strict
        data={{ audioCursor: { part: 3, offsetSec: 12 } }}
        patch={patch}
      />,
    )
    expect(mainAudio().src).toContain('part3.m4a')
    expect(mainAudio().currentTime).toBe(12)
    expect(playStub).toHaveBeenCalled()
  })

  test('browser autoplay block surfaces a visible retry that restarts playback', async () => {
    playStub.mockImplementation(() => Promise.reject(new DOMException('blocked', 'NotAllowedError')))
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    const retry = await screen.findByRole('button', { name: /retry playback/i })
    const calls = playStub.mock.calls.length
    fireEvent.click(retry)
    expect(playStub.mock.calls.length).toBeGreaterThan(calls)
  })

  test('sequential playback: ended on part N starts part N+1 on the same element', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    const audio = mainAudio()
    expect(audio.src).toContain('part1.m4a')
    fireEvent(audio, new Event('ended'))
    expect(audio.src).toContain('part2.m4a')
    fireEvent(audio, new Event('ended'))
    expect(audio.src).toContain('part3.m4a')
  })

  test('auto-advance follows the view only while it is still browsing the finished part', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    const audio = mainAudio()
    expect(screen.getByText('Fixture Part 1')).toBeTruthy()

    // 仍停留在 Part 1 → 自动跟随到 Part 2
    fireEvent(audio, new Event('ended'))
    expect(audio.src).toContain('part2.m4a')
    expect(screen.getByText('Fixture Part 2')).toBeTruthy()

    // 主动跳走到 Part 4 → 换 Part 不抢走视角
    fireEvent.click(screen.getByText('Part 4'))
    expect(screen.getByText('Fixture Part 4')).toBeTruthy()
    fireEvent(audio, new Event('ended'))
    expect(audio.src).toContain('part3.m4a')
    expect(screen.getByText('Fixture Part 4')).toBeTruthy()
  })

  test('after the last part: review deadline is persisted, countdown shown, onComplete at zero', async () => {
    vi.useFakeTimers()
    try {
      const patch = makePatch()
      const onComplete = vi.fn()
      render(<Listening exam={fixtureExam} strict data={{}} patch={patch} onComplete={onComplete} />)
      const audio = mainAudio()
      for (let i = 0; i < 4; i++) fireEvent(audio, new Event('ended'))
      const finish = patch.mock.calls.map((c) => c[0]).find((a) => a.audioDone === true)
      expect(finish).toBeTruthy()
      expect(finish.reviewDeadline).toBeGreaterThan(Date.now())
      expect(screen.getByRole('timer').textContent).toMatch(/2:00 remaining/)
      vi.advanceTimersByTime(121_000)
      // 注意：RTL 的 waitFor 在 vitest 假定时器下不会触发（无 jest 全局可推进时钟），
      // 而 complete() 在 advance 内同步执行，直接断言即可。
      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(patch.mock.calls.map((c) => c[0]).some((a) => a.reviewDeadline === null)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('paused freezes the review countdown; parent-moved deadline is respected on resume', () => {
    vi.useFakeTimers()
    try {
      const patch = makePatch()
      const onComplete = vi.fn()
      const ui = (paused, deadline) => (
        <Listening
          exam={fixtureExam}
          strict
          paused={paused}
          data={{ audioDone: true, reviewDeadline: deadline }}
          patch={patch}
          onComplete={onComplete}
        />
      )
      const { rerender } = render(ui(true, Date.now() + 60_000))
      // 音频不得重新开始
      expect(mainAudio().src === '' || mainAudio().src.endsWith('/')).toBe(true)
      expect(screen.getByRole('timer').textContent).toMatch(/1:00 remaining/)

      vi.advanceTimersByTime(10_000)
      expect(screen.getByRole('timer').textContent).toMatch(/1:00 remaining/) // 暂停期间冻结
      expect(onComplete).not.toHaveBeenCalled()

      // 父层恢复时把绝对 deadline 前移 10s（仍是 60s）→ 组件实时跟随新 prop
      rerender(ui(false, Date.now() + 60_000))
      expect(screen.getByRole('timer').textContent).toMatch(/1:00 remaining/)
      vi.advanceTimersByTime(60_500)
      expect(onComplete).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test('refresh during review: expired deadline completes immediately, future deadline keeps counting', async () => {
    const onComplete = vi.fn()
    render(
      <Listening
        exam={fixtureExam}
        strict
        data={{ audioDone: true, reviewDeadline: Date.now() - 5 }}
        patch={makePatch()}
        onComplete={onComplete}
      />,
    )
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    // 音频不得重新开始
    expect(mainAudio().src === '' || mainAudio().src.endsWith('/')).toBe(true)
    cleanup()

    render(
      <Listening
        exam={fixtureExam}
        strict
        data={{ audioDone: true, reviewDeadline: Date.now() + 115_000 }}
        patch={makePatch()}
        onComplete={onComplete}
      />,
    )
    expect(screen.getByRole('timer').textContent).toMatch(/1:5\d remaining/)
    expect(onComplete).toHaveBeenCalledTimes(1) // 未新增
  })

  test('browse index is independent from the playing part', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    expect(screen.getByText('Fixture Part 1')).toBeTruthy()
    fireEvent.click(screen.getByText('Part 4'))
    expect(screen.getByText('Fixture Part 4')).toBeTruthy()
    const audio = mainAudio()
    expect(audio.src).toContain('part1.m4a') // 播放未被打断
    expect(screen.getByTitle('Audio playing here').closest('button').textContent).toContain('Part 1')
    const navPatch = patch.mock.calls.map((c) => c[0]).find((a) => a.index === 3)
    expect(navPatch).toBeTruthy()
  })

  test('preview/holdAudio loads the first part without playing; one explicit start click plays', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict={false} preview data={{}} patch={patch} />)
    expect(playStub).not.toHaveBeenCalled()
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
    expect(screen.getAllByRole('button', { name: '开始听力' })).toHaveLength(1)
    expect(screen.queryAllByRole('button', { name: /^Play Part/ })).toHaveLength(0)

    // 音频未播前可浏览/作答，播放仍不启动、主音频仍定位首段。
    fireEvent.click(screen.getByText('Part 2'))
    expect(screen.getByText('Fixture Part 2')).toBeTruthy()
    expect(playStub).not.toHaveBeenCalled()
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
    fireEvent.click(screen.getByLabelText('C'))
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.f3 === 'C')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: '开始听力' })).toBeNull()
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
  })

  test('holdAudio alias also holds playback until the explicit start click', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict={false} holdAudio data={{}} patch={patch} />)
    expect(playStub).not.toHaveBeenCalled()
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: '开始听力' })).toBeNull()
  })

  test('completion group renders once through NativeCompletion and omits legacy per-question fields', () => {
    const patch = makePatch()
    const groupedExam = {
      isSyntheticSample: true,
      listening: {
        parts: [
          {
            part: 1,
            title: 'Grouped Part 1',
            groups: [{
              id: 'synthetic-group-1',
              type: 'completion',
              range: [1, 2],
              instructions: 'Complete the synthetic table.',
              content: [
                { t: 'table', header: 1, rows: [['Field', 'Value'], ['Name', '{{1}}'], ['City', '{{2}}']] },
              ],
            }],
            questions: [
              q('g1', 1, 'gap', { prompt: 'Legacy synthetic one ______', key: 'secretone' }),
              q('g2', 2, 'gap', { prompt: 'Legacy synthetic two ______', key: 'secrettwo' }),
            ],
          },
          { part: 2, title: 'Grouped Part 2', questions: [q('g3', 3, 'gap', { prompt: 'Solo synthetic: ______' })] },
        ],
      },
    }
    render(<Listening exam={groupedExam} strict data={{}} patch={patch} />)
    expect(document.querySelectorAll('.nc')).toHaveLength(1)
    expect(document.querySelector('[data-group-id="synthetic-group-1"]')).toBeTruthy()
    expect(screen.queryByText(/Legacy synthetic one/)).toBeNull()
    expect(screen.queryByText(/Legacy synthetic two/)).toBeNull()
    expect(screen.queryByLabelText('Answer for question 1')).toBeNull()
    expect(document.body.textContent).not.toContain('secretone')
    expect(document.body.textContent).not.toContain('secrettwo')

    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.g1 === 'alpha')).toBe(true)
    fireEvent.change(screen.getByLabelText('Answer 2'), { target: { value: 'beta' } })
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.g2 === 'beta')).toBe(true)
    fireEvent.click(screen.getByLabelText('Flag question 2'))
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.flags?.g2 === true)).toBe(true)

    fireEvent.click(screen.getByText('Part 2'))
    expect(screen.queryByLabelText('Answer 1')).toBeNull()
    expect(screen.getByLabelText('Answer for question 3')).toBeTruthy()
  })

  test('legacy prompt/instruction/options clean markdown, braces, pipes and number references without spoilers', () => {
    const patch = makePatch()
    const messyExam = {
      isSyntheticSample: true,
      listening: {
        parts: [{
          part: 1,
          title: 'Messy Part 1',
          questions: [
            q('m1', 1, 'gap', {
              instruction: '**Choose** one | synthetic instruction',
              prompt: '**Bold** synthetic *note* {(2)} | route: {______} || end',
              key: 'secretword',
            }),
            q('m2', 2, 'mcq', {
              prompt: 'Pick {(1)} synthetic',
              options: ['**A. alpha choice**', 'B. synthetic | choice'],
              key: 'B',
            }),
          ],
        }],
      },
    }
    render(<Listening exam={messyExam} strict data={{}} patch={patch} />)
    const li1 = screen.getByLabelText('Answer for question 1').closest('li')
    const text1 = li1.textContent
    expect(text1).toContain('Bold')
    expect(text1).toContain('note')
    expect(text1).toContain('Choose')
    expect(text1).toContain('synthetic instruction')
    expect(text1).toContain('(2)')
    expect(text1).toContain('route:')
    expect(text1).toContain('end')
    expect(text1).not.toContain('*')
    expect(text1).not.toContain('{')
    expect(text1).not.toContain('}')
    expect(text1).not.toContain('|')
    expect(text1).not.toContain('______')
    expect([...li1.querySelectorAll('strong')].map((n) => n.textContent)).toContain('Bold')
    expect([...li1.querySelectorAll('em')].map((n) => n.textContent)).toContain('note')
    expect(document.body.textContent).not.toContain('secretword')
    expect(screen.getAllByLabelText('Answer for question 1')).toHaveLength(1)

    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'alpha' } })
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.m1 === 'alpha')).toBe(true)
    fireEvent.click(screen.getByLabelText('A. alpha choice'))
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.m2 === 'A')).toBe(true)
    expect(screen.getByText(/Pick/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('{(1)}')
  })

  test('repeated instruction and figure show once per part while every control remains', () => {
    const patch = makePatch()
    const fig = 'data:image/png;base64,AAAA'
    const exam = {
      isSyntheticSample: true,
      listening: {
        parts: [{
          part: 1,
          title: 'Repeated Part 1',
          questions: [1, 2, 3].map((n) => q(`r${n}`, n, 'gap', {
            instruction: 'Same synthetic instruction',
            prompt: `Synthetic ${n}: ______`,
            figureUrl: fig,
          })),
        }],
      },
    }
    render(<Listening exam={exam} strict data={{}} patch={patch} />)
    expect(screen.getAllByText('Same synthetic instruction')).toHaveLength(1)
    expect(document.querySelectorAll('.cxl-figure img')).toHaveLength(1)
    for (let n = 1; n <= 3; n += 1) {
      expect(screen.getByLabelText(`Answer for question ${n}`)).toBeTruthy()
      expect(screen.getByLabelText(`Flag question ${n}`)).toBeTruthy()
    }
    fireEvent.change(screen.getByLabelText('Answer for question 3'), { target: { value: 'gamma' } })
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.r3 === 'gamma')).toBe(true)
  })

  test('groups a safe figure+matching run into one map with shared letter headings and one row per question', () => {
    const patch = makePatch()
    render(<Listening exam={syntheticMapExam} strict data={{}} patch={patch} />)
    fireEvent.click(screen.getByText('Part 2'))

    const group = document.querySelector('.cxl-map-group')
    expect(group).toBeTruthy()
    expect(document.querySelectorAll('.cxl-map-group')).toHaveLength(1)

    const grid = group.querySelector('.cxl-map-grid')
    const figure = grid.querySelector('.cxl-figure[role="img"]')
    const table = grid.querySelector('table')
    expect(figure).toBeTruthy()
    expect(table).toBeTruthy()
    expect(figure.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(group.querySelectorAll('.cxl-figure')).toHaveLength(1)
    expect(figure.getAttribute('aria-label')).toBe('Synthetic site plan')
    expect(figure.querySelector('img').getAttribute('src')).toBe(MAP_FIGURE)

    expect([...table.querySelectorAll('thead th')].map((th) => th.textContent.trim()))
      .toEqual(['Question', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'])
    expect(table.querySelectorAll('thead')).toHaveLength(1)

    const rows = [...table.querySelectorAll('tbody .cxl-question[data-qid]')]
    expect(rows).toHaveLength(6)
    expect(rows.map((row) => row.getAttribute('data-qid')))
      .toEqual(Array.from({ length: 6 }, (_, i) => `map${11 + i}`))
    expect(rows.map((row) => row.querySelector('.cxl-q-num').textContent))
      .toEqual(['11', '12', '13', '14', '15', '16'])
    expect(rows.map((row) => row.querySelector('th[scope="row"]').textContent))
      .toEqual(Array.from({ length: 6 }, (_, i) => expect.stringContaining(`Synthetic stop ${i + 1}`)))

    for (let i = 0; i < 6; i += 1) {
      const n = 11 + i
      const row = rows[i]
      const labels = [...row.querySelectorAll('label')]
      expect(labels).toHaveLength(8)
      labels.forEach((label, optionIndex) => {
        const input = label.querySelector('input[type="radio"]')
        expect(input).toBeTruthy()
        expect(input.value).toBe(String.fromCharCode(65 + optionIndex))
        expect(input.getAttribute('aria-label')).toBe(`Question ${n}, option ${String.fromCharCode(65 + optionIndex)}`)
        expect(input.checked).toBe(false)
      })
      expect(screen.getByLabelText(`Flag question ${n}`).closest('.cxl-question[data-qid]')).toBe(row)
    }

    expect(screen.getAllByText('Label the synthetic plan.')).toHaveLength(1)
    expect(screen.getByLabelText('A. alpha')).toBeTruthy()
    expect(group.querySelectorAll('[data-key]')).toHaveLength(0)
    expect(document.body.textContent).not.toMatch(/HIDDEN_/)
    expect(document.body.textContent).not.toMatch(/\b(correct|incorrect|wrong|right)\b/i)
  })

  test('map table answers by ordinary labels and keyboard, keeps footer navigation without playback side effects', async () => {
    const user = userEvent.setup()
    const patch = makePatch()
    render(<Listening exam={syntheticMapExam} strict data={{}} patch={patch} />)
    fireEvent.click(screen.getByText('Part 2'))

    const row11 = document.querySelector('.cxl-question[data-qid="map11"]')
    const radioC = screen.getByLabelText('Question 11, option C')
    expect(radioC.closest('label')).toBeTruthy()
    await user.click(radioC)
    expect(radioC.checked).toBe(true)
    expect(patch.mock.calls.some((call) => call[0].answers?.map11 === 'C')).toBe(true)
    expect(row11.querySelectorAll('input[type="radio"]:checked')).toHaveLength(1)

    const radioB = screen.getByLabelText('Question 12, option B')
    act(() => radioB.focus())
    await user.keyboard(' ')
    expect(radioB.checked).toBe(true)
    expect(patch.mock.calls.some((call) => call[0].answers?.map12 === 'B')).toBe(true)

    const root = document.querySelector('.cxl-root')
    const footer = root.querySelector('footer.cxl-footer')
    expect(root.lastElementChild).toBe(footer)
    expect(footer.contains(screen.getByRole('navigation', { name: 'Listening parts' }))).toBe(true)

    const calls = playStub.mock.calls.length
    const src = mainAudio().getAttribute('src')
    fireEvent.click(screen.getByRole('button', { name: /^Question 16,/ }))
    const radio16 = screen.getByLabelText('Question 16, option A')
    expect(document.activeElement).toBe(radio16)
    expect(patch.mock.calls.some((call) => call[0].answers?.map16 != null)).toBe(false)
    expect(playStub.mock.calls.length).toBe(calls)
    expect(mainAudio().getAttribute('src')).toBe(src)

    fireEvent.click(screen.getByLabelText('Flag question 11'))
    expect(patch.mock.calls.some((call) => call[0].flags?.map11 === true)).toBe(true)
    expect(document.body.textContent).not.toMatch(/HIDDEN_/)
  })

  test('does not group unsafe figures, descriptive choices or non-matching types and preserves legacy flows', () => {
    const patch = makePatch()
    render(<Listening exam={legacyGuardExam} strict data={{}} patch={patch} />)

    expect(document.querySelector('.cxl-map-group')).toBeNull()
    expect(document.querySelectorAll('.cxl-figure[role="img"]')).toHaveLength(1)
    expect(document.querySelector('img[src^="https://example.invalid"]')).toBeNull()
    expect(document.querySelector('.cxl-map-table')).toBeNull()
    expect(document.querySelectorAll('.cxl-q-body').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Label the unsafe plan.')).toHaveLength(1)
    expect(screen.getAllByText('Match the descriptive list.')).toHaveLength(1)

    const input = screen.getByLabelText('Answer for question 1')
    fireEvent.change(input, { target: { value: 'synthetic-before' } })
    expect(patch.mock.calls.some((call) => call[0].answers?.guard1 === 'synthetic-before')).toBe(true)

    const guard4Radio = document.querySelector('.cxl-question[data-qid="guard4"] input[type="radio"][value="A"]')
    expect(guard4Radio).toBeTruthy()
    fireEvent.click(guard4Radio.closest('label'))
    expect(patch.mock.calls.some((call) => call[0].answers?.guard4 === 'A')).toBe(true)
    expect(document.body.textContent).not.toMatch(/HIDDEN_/)
  })

  test('A-/A+ zoom scales the shared root font-size variable used by questions', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    const root = document.querySelector('.cxl-root')
    expect(root.style.getPropertyValue('--cxl-size')).toBe('17px')
    fireEvent.click(screen.getByRole('button', { name: 'Increase font size' }))
    expect(root.style.getPropertyValue('--cxl-size')).toBe('18px')
    fireEvent.click(screen.getByRole('button', { name: 'Increase font size' }))
    expect(root.style.getPropertyValue('--cxl-size')).toBe('19px')
    fireEvent.click(screen.getByRole('button', { name: 'Decrease font size' }))
    expect(root.style.getPropertyValue('--cxl-size')).toBe('18px')
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.size === 18)).toBe(true)
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Decrease font size' }))
    expect(root.style.getPropertyValue('--cxl-size')).toBe('16px')
    expect(screen.getByLabelText('Answer for question 1')).toBeTruthy()
  })

  test('paused disables legacy inputs and flag buttons', () => {
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict paused data={{}} patch={patch} />)
    expect(screen.getByLabelText('Answer for question 1').disabled).toBe(true)
    expect(screen.getByLabelText('Flag question 1').disabled).toBe(true)
  })

  test('imported exam plays its own local audio; no sample preload, no sample chip, no sample cues', () => {
    const patch = makePatch()
    render(<Listening exam={importedExam} strict data={{}} patch={patch} />)
    expect(mainAudio().getAttribute('src')).toBe('blob:local-audio')
    expect(document.querySelectorAll('audio.cxl-preload')).toHaveLength(0)
    expect(screen.queryByText('Sample TTS audio')).toBeNull()
    expect(screen.getByText('Imported audio')).toBeTruthy()

    // 导入真题不做样板 cue 高亮
    const audio = mainAudio()
    audio.currentTime = 21
    fireEvent(audio, new Event('timeupdate'))
    expect(document.querySelector('.cxl-question.is-cue')).toBeNull()
  })

  test('imported part without audio: visible error, no sample fallback, retry without auto progression', () => {
    const patch = makePatch()
    render(<Listening exam={importedExam} strict data={{}} patch={patch} />)
    const audio = mainAudio()
    fireEvent(audio, new Event('ended')) // Part 1 → Part 2 无音频
    expect(screen.getByRole('alert').textContent).toMatch(/Part 2/)
    expect(audio.getAttribute('src')).toBe('blob:local-audio') // 未被换成样板 part2.m4a
    expect(document.querySelectorAll('audio.cxl-preload')).toHaveLength(0)

    const calls = playStub.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(playStub.mock.calls.length).toBe(calls) // 无音频可播，不会自动前进
    expect(screen.getByRole('alert').textContent).toMatch(/Part 2/)
  })

  test('unsafe imported audioUrl (remote https) is rejected, never played nor substituted', () => {
    const patch = makePatch()
    const unsafeExam = {
      listening: {
        parts: [{ part: 1, title: 'Remote', audioUrl: 'https://cdn.example.com/part1.mp3', questions: [q('u1', 1, 'gap', { prompt: 'X: ______' })] }],
      },
    }
    render(<Listening exam={unsafeExam} strict data={{}} patch={patch} />)
    expect(screen.getByRole('alert').textContent).toMatch(/Part 1/)
    expect(playStub).not.toHaveBeenCalled()
    expect(document.querySelectorAll('audio.cxl-preload')).toHaveLength(0)
    expect(document.querySelector('audio[src*="part1.m4a"]')).toBeNull()
  })
})

describe('long sample manifest integration (original-coasts-01)', () => {
  const longManifestParts = [1, 2, 3, 4].map((n) => ({
    part: n,
    file: `full/part${n}.m4a`,
    durationSec: 600 + n,
    cues: [],
  }))
  const longExam = (manifest = { reviewSeconds: 90, parts: longManifestParts }) => ({
    id: 'original-coasts-01',
    isSyntheticSample: true,
    audioManifest: manifest,
    listening: {
      parts: [1, 2, 3, 4].map((n) => ({
        part: n,
        title: `Long Part ${n}`,
        questions: [q(`L${n}`, n, 'gap', { prompt: 'X: ______' })],
      })),
    },
  })

  test('long sample resolves full/partN.m4a from exam.audioManifest, never the short manifest clips', () => {
    const patch = makePatch()
    render(<Listening exam={longExam()} strict data={{}} patch={patch} />)
    expect(mainAudio().getAttribute('src')).toContain('ielts-exam/full/part1.m4a')
    const preloadSrcs = [...document.querySelectorAll('audio.cxl-preload')].map((a) => a.getAttribute('src'))
    expect(preloadSrcs).toHaveLength(4)
    for (let n = 1; n <= 4; n++) {
      expect(preloadSrcs.some((s) => s.includes(`ielts-exam/full/part${n}.m4a`))).toBe(true)
    }
    // 短样板的 part1.m4a 与长卷的 full/part1.m4a 不得混淆
    expect(preloadSrcs.some((s) => s.endsWith('ielts-exam/part1.m4a'))).toBe(false)

    // 顺序播放推进到 Part 2 仍走长清单路径
    fireEvent(mainAudio(), new Event('ended'))
    expect(mainAudio().getAttribute('src')).toContain('ielts-exam/full/part2.m4a')
  })

  test('long sample review period uses its own manifest reviewSeconds', () => {
    const patch = makePatch()
    render(<Listening exam={longExam()} strict data={{}} patch={patch} />)
    const audio = mainAudio()
    fireEvent(audio, new Event('ended'))
    fireEvent(audio, new Event('ended'))
    fireEvent(audio, new Event('ended'))
    fireEvent(audio, new Event('ended'))
    const deadlinePatch = patch.mock.calls.map((c) => c[0]).find((a) => typeof a.reviewDeadline === 'number')
    expect(deadlinePatch).toBeTruthy()
    expect(deadlinePatch.reviewDeadline - Date.now()).toBeCloseTo(90_000, -3)
  })

  test('long sample with an untrusted manifest file: visible error, no fallback to the short manifest, no remote path', () => {
    const patch = makePatch()
    const badParts = longManifestParts.map((p) => (p.part === 2 ? { ...p, file: '../../escape.m4a' } : p))
    render(<Listening exam={longExam({ reviewSeconds: 90, parts: badParts })} strict data={{}} patch={patch} />)
    const audio = mainAudio()
    expect(audio.getAttribute('src')).toContain('full/part1.m4a')
    fireEvent(audio, new Event('ended'))
    // Part 2 文件不可信：不回退到短清单 part2.m4a，也不加载远程/越界路径
    expect(screen.getByRole('alert').textContent).toMatch(/Part 2/)
    expect(audio.getAttribute('src')).not.toContain('escape')
    expect(document.querySelectorAll('audio.cxl-preload')).toHaveLength(3)
    expect(document.querySelectorAll('audio.cxl-preload[src*="escape"]')).toHaveLength(0)
  })

  test('parent-updated data.index (native bar section) switches view without replaying audio', () => {
    const patch = makePatch()
    const { rerender } = render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    const callsAfterMount = playStub.mock.calls.length
    const srcBefore = mainAudio().getAttribute('src')

    rerender(<Listening exam={fixtureExam} strict data={{ index: 2, audioCursor: { part: 1, offsetSec: 3 } }} patch={patch} />)

    expect(screen.getByText('Fixture Part 3')).toBeTruthy()
    expect(playStub.mock.calls.length).toBe(callsAfterMount)
    expect(mainAudio().getAttribute('src')).toBe(srcBefore)
  })

  test('expected media abort (AbortError) does not announce the blocked state', async () => {
    playStub.mockImplementation(() => Promise.reject(new DOMException('interrupted', 'AbortError')))
    const patch = makePatch()
    render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    await waitFor(() => expect(playStub).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /retry playback/i })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('DeviceCheck', () => {
  test('confirm unlocks only after audio actually plays; volume changes report through onVolume', async () => {
    const onReady = vi.fn()
    const onVolume = vi.fn()
    render(<DeviceCheck volume={0.5} onVolume={onVolume} onReady={onReady} />)

    const confirm = screen.getByRole('button', { name: /confirm/i })
    expect(confirm.disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /play sound check/i }))
    const audio = document.querySelector('.cxl-device audio')
    fireEvent(audio, new Event('playing'))
    expect(confirm.disabled).toBe(false)

    const slider = screen.getByLabelText('Playback volume')
    fireEvent.change(slider, { target: { value: '70' } })
    expect(onVolume).toHaveBeenCalledWith(0.7)

    fireEvent.click(confirm)
    expect(onReady).toHaveBeenCalledWith(true)
  })

  test('volume 0 can never be confirmed, even after the clip plays', () => {
    const onReady = vi.fn()
    // volume 由父层受控：用带 state 的宿主组件模拟真实父层回调。
    function Host() {
      const [vol, setVol] = useState(0)
      return <DeviceCheck volume={vol} onVolume={setVol} onReady={onReady} />
    }
    render(<Host />)
    const confirm = screen.getByRole('button', { name: /confirm/i })
    expect(confirm.disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /play sound check/i }))
    const audio = document.querySelector('.cxl-device audio')
    fireEvent(audio, new Event('playing'))
    expect(confirm.disabled).toBe(true) // 听到了但音量为 0 → 不得确认
    expect(screen.getByText(/Volume is at 0%/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Playback volume'), { target: { value: '40' } })
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)
    expect(onReady).toHaveBeenCalledWith(true)
  })

  test('blocked play shows a visible retry', async () => {
    playStub.mockImplementation(() => Promise.reject(new DOMException('blocked', 'NotAllowedError')))
    render(<DeviceCheck volume={1} onVolume={vi.fn()} onReady={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /play sound check/i }))
    expect(await screen.findByRole('alert')).toBeTruthy()
  })
})
