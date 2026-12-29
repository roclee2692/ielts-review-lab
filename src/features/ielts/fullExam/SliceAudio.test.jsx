// 分篇切片音频信任集成测试：真实 createPairedSlice 造出的切片外壳在
// 注册表精确身份下必然不直接可信（isBundledPaper(slice) === false），
// 只有回溯到创建时的原始整卷且整卷在注册表中、条目/Part/文件路径
// 全部精确匹配时，Listening 与复盘 ReplayTranscript 才放行原音频文件。
// 全部虚构夹具（无真实试卷内容）；paperLibrary 以精确对象身份替身
// 模拟注册表（仅被登记的原卷对象可信），StudyText 以桩渲染。
// 媒体 play 全部打桩：本文件只验 src 解析与播放守卫，绝不真实发声。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

const hoisted = vi.hoisted(() => ({ registered: new Set() }))

vi.mock('./paperLibrary.js', () => ({
  BUNDLED_PAPERS: [],
  getBundledPaper: () => null,
  isBundledPaper: (exam) => hoisted.registered.has(exam),
}))
vi.mock('./StudyText.jsx', () => ({
  default: ({ text }) => <span>{text}</span>,
}))

import Listening from './Listening.jsx'
import ReplayTranscript from './ReplayTranscript.jsx'
import { isBundledPaper } from './paperLibrary.js'
import { createPairedSlice, resolveSliceAudioSource } from './slicePractice.js'

const playStub = vi.fn(() => Promise.resolve())
const pauseStub = vi.fn()
const mainAudio = () => document.querySelector('audio[aria-label="Listening playback"]')
const preloadSrcs = () => [...document.querySelectorAll('audio.cxl-preload')].map((a) => a.getAttribute('src'))

function syntheticPart(part, startNumber) {
  return {
    part,
    title: `Synthetic Part ${part}`,
    sentences: [
      { text: `Synthetic part ${part} opening line.`, start: 0, end: 4 },
      { text: `Synthetic part ${part} middle line.`, start: 4, end: 9 },
      { text: `Synthetic part ${part} closing line.`, start: 9, end: 14 },
    ],
    questions: [0, 1].map((i) => ({
      id: `syn-p${part}-q${startNumber + i}`,
      number: startNumber + i,
      type: 'gap',
      prompt: `Synthetic blank ${startNumber + i}: ______.`,
      cueIndex: 1,
      quote: 'middle line',
    })),
  }
}

function syntheticPairedParent() {
  return {
    id: 'synslice01',
    kind: 'paired',
    title: 'Synthetic Paired Fixture',
    isSyntheticSample: false,
    durationMinutes: { listening: 30, reading: 60 },
    listening: {
      totalQuestions: 8,
      parts: [syntheticPart(1, 1), syntheticPart(2, 11), syntheticPart(3, 21), syntheticPart(4, 31)],
    },
    audioManifest: {
      reviewSeconds: 120,
      parts: [1, 2, 3, 4].map((part) => ({
        part,
        file: `synslice01/part${part}.mp3`,
        durationSec: 100 + part,
      })),
    },
  }
}

function renderListeningPreview(exam, data = {}) {
  const patch = vi.fn()
  const onPreviewStart = vi.fn()
  render(
    <Listening
      exam={exam}
      strict={false}
      preview
      holdAudio
      data={{ index: 0, audioDone: false, audioCursor: null, ...data }}
      patch={patch}
      onPreviewStart={onPreviewStart}
    />,
  )
  return { patch, onPreviewStart }
}

beforeEach(() => {
  hoisted.registered.clear()
  playStub.mockClear().mockImplementation(() => Promise.resolve())
  pauseStub.mockClear()
  window.HTMLMediaElement.prototype.play = playStub
  window.HTMLMediaElement.prototype.pause = pauseStub
})

afterEach(() => {
  cleanup()
})

describe('real paired slice audio trust', () => {
  test('Listening: Part 2 slice (index 1, browse 0, cursor part 2) emits the original part2 file only after explicit start', () => {
    const parent = syntheticPairedParent()
    hoisted.registered.add(parent)
    const slice = createPairedSlice(parent, 'listening', 1)
    // 外壳本身不在注册表内；溯源精确回到原卷与原条目。
    expect(isBundledPaper(parent)).toBe(true)
    expect(isBundledPaper(slice.exam)).toBe(false)
    expect(resolveSliceAudioSource(slice.exam)).toEqual({
      parent,
      index: 1,
      part: 2,
      entry: parent.audioManifest.parts[1],
    })

    const { patch, onPreviewStart } = renderListeningPreview(slice.exam, {
      audioCursor: { part: 2, offsetSec: 5 },
    })
    // 预览暂存：只定位不播放，src 已是原 Part 2 文件（不是重编号 part1）。
    expect(mainAudio().getAttribute('src')).toContain('ielts-exam/synslice01/part2.mp3')
    expect(preloadSrcs()).toEqual([expect.stringContaining('ielts-exam/synslice01/part2.mp3')])
    expect(screen.getByText('Local audio')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Answer for question 11')).toBeTruthy()
    expect(playStub).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(mainAudio().getAttribute('src')).toContain('ielts-exam/synslice01/part2.mp3')
    expect(onPreviewStart).toHaveBeenCalled()
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.audioCursor?.part === 2 && a.audioCursor?.offsetSec === 5)).toBe(true)
  })

  test('ReplayTranscript: Part 2 slice enables review playback of the original file, never autoplays on mount', () => {
    const parent = syntheticPairedParent()
    hoisted.registered.add(parent)
    const slice = createPairedSlice(parent, 'listening', 1)
    const part = slice.exam.listening.parts[0]
    const { container } = render(
      <ReplayTranscript exam={slice.exam} part={part} question={part.questions[0]} showEvidence />,
    )
    expect(screen.queryByText(/本地音频不可用/)).toBeNull()
    expect(screen.getByRole('button', { name: '播放' })).not.toHaveProperty('disabled', true)
    expect(playStub).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '播放' }))
    expect(playStub).toHaveBeenCalledTimes(1)
    expect(container.querySelector('audio').getAttribute('src')).toContain('synslice01/part2.mp3')
  })

  test('ReplayTranscript rejects a mismatched part against the slice part number', () => {
    const parent = syntheticPairedParent()
    hoisted.registered.add(parent)
    const slice = createPairedSlice(parent, 'listening', 1)
    render(
      <ReplayTranscript exam={slice.exam} part={parent.listening.parts[0]} question={parent.listening.parts[0].questions[0]} />,
    )
    expect(screen.getByText(/本地音频不可用/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '播放' })).toHaveProperty('disabled', true)
    expect(playStub).not.toHaveBeenCalled()
  })
})

describe('no fallback for forged or unsafe slice audio', () => {
  test('a forged clone with the valid id plays nothing in either player', () => {
    const parent = syntheticPairedParent()
    hoisted.registered.add(parent)
    const slice = createPairedSlice(parent, 'listening', 1)
    const forged = {
      ...slice.exam,
      audioManifest: {
        ...slice.exam.audioManifest,
        parts: [{ ...slice.exam.audioManifest.parts[0] }],
      },
    }
    expect(isBundledPaper(forged)).toBe(false)
    expect(resolveSliceAudioSource(forged)).toBeNull()

    renderListeningPreview(forged)
    expect(screen.getByRole('alert').textContent).toMatch(/Part 2/)
    expect(mainAudio().getAttribute('src') ?? '').not.toContain('.mp3')
    expect(document.querySelector('audio[src*=".m4a"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).not.toHaveBeenCalled()
    cleanup()

    render(
      <ReplayTranscript exam={forged} part={slice.exam.listening.parts[0]} question={slice.exam.listening.parts[0].questions[0]} />,
    )
    expect(screen.getByText(/本地音频不可用/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '播放' })).toHaveProperty('disabled', true)
    expect(playStub).not.toHaveBeenCalled()
  })

  test('a dot-path entry from a registered parent is rejected by Listening with no fallback', () => {
    const parent = syntheticPairedParent()
    parent.audioManifest.parts[1] = { ...parent.audioManifest.parts[1], file: '../escape.mp3' }
    hoisted.registered.add(parent)
    const slice = createPairedSlice(parent, 'listening', 1)
    renderListeningPreview(slice.exam)
    expect(screen.getByRole('alert').textContent).toMatch(/Part 2/)
    expect(screen.getByText('Audio unavailable')).toBeTruthy()
    expect(document.querySelector('audio[src*="escape"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).not.toHaveBeenCalled()
  })

  test('an offsite entry from a registered parent is rejected by ReplayTranscript', () => {
    const parent = syntheticPairedParent()
    parent.audioManifest.parts[1] = { ...parent.audioManifest.parts[1], file: 'https://example.com/part2.mp3' }
    hoisted.registered.add(parent)
    const slice = createPairedSlice(parent, 'listening', 1)
    const { container } = render(
      <ReplayTranscript exam={slice.exam} part={slice.exam.listening.parts[0]} question={slice.exam.listening.parts[0].questions[0]} />,
    )
    expect(screen.getByText(/本地音频不可用/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '播放' })).toHaveProperty('disabled', true)
    expect(container.querySelector('audio').getAttribute('src')).toBeNull()
    expect(playStub).not.toHaveBeenCalled()
  })
})

describe('standalone unit part plays directly', () => {
  test('kind unit containing only Part 3 plays its original part3 file in both players', () => {
    const unit = {
      id: 'synunit01',
      kind: 'unit',
      title: 'Synthetic Unit Fixture',
      isSyntheticSample: false,
      listening: { totalQuestions: 2, parts: [syntheticPart(3, 21)] },
      audioManifest: {
        reviewSeconds: 120,
        parts: [{ part: 3, file: 'synunit01/part3.mp3', durationSec: 103 }],
      },
    }
    hoisted.registered.add(unit)
    // 按篇整卷不走分篇切片：direct 精确身份路径原样生效。
    expect(createPairedSlice(unit, 'listening', 0)).toBeNull()
    expect(resolveSliceAudioSource(unit)).toBeNull()

    renderListeningPreview(unit)
    expect(mainAudio().getAttribute('src')).toContain('ielts-exam/synunit01/part3.mp3')
    expect(screen.getByText('Local audio')).toBeTruthy()
    expect(playStub).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalledTimes(1)
    cleanup()

    playStub.mockClear()
    const part = unit.listening.parts[0]
    const { container } = render(
      <ReplayTranscript exam={unit} part={part} question={part.questions[0]} />,
    )
    expect(screen.getByRole('button', { name: '播放' })).not.toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: '播放' }))
    expect(container.querySelector('audio').getAttribute('src')).toContain('synunit01/part3.mp3')
  })
})
