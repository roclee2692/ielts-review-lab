import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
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

  test('strict mode hides replay/seek; free mode exposes them', () => {
    const patch = makePatch()
    const { unmount } = render(<Listening exam={fixtureExam} strict data={{}} patch={patch} />)
    expect(screen.queryByRole('slider', { name: /seek/i })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Replay part' })).toBeNull()
    unmount()

    render(<Listening exam={fixtureExam} strict={false} data={{}} patch={patch} />)
    expect(screen.getByRole('slider', { name: /seek/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Replay part' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^Play Part/ })).toHaveLength(4)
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
