// 内置试卷（bundled paper）播放器聚焦测试： Listening/Reading 对本地打包试卷的
// 音频清单路径、题干/指令/配图呈现与 answerGroup 成对题的独立作答。
// 全部使用虚构合成夹具，不含任何真实试卷内容；paperLibrary 以身份校验的
// 替身模块注入（isBundledPaper 按夹具标记模拟精确身份）。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import Listening from './Listening.jsx'
import Reading from './Reading.jsx'

vi.mock('./paperLibrary.js', () => ({
  BUNDLED_PAPERS: [],
  getBundledPaper: () => null,
  isBundledPaper: (exam) => Boolean(exam?.__isBundledFixtureForTest),
}))

const PNG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAAAASUVORK5CYII='
const PNG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const playStub = vi.fn(() => Promise.resolve())
const pauseStub = vi.fn()
const mainAudio = () => document.querySelector('audio[aria-label="Listening playback"]')

// 虚构内置试卷夹具：2 个 Part，覆盖 gap / mcq（带题干+同组配图）/ answerGroup 成对题 / 无字母前缀选项。
function bundledListeningExam(overrides = {}) {
  return {
    id: 'test-bundled',
    title: 'Synthetic Bundled Fixture',
    source: 'synthetic test fixture',
    originLabel: '第三方整理',
    isSyntheticSample: false,
    __isBundledFixtureForTest: true,
    audioManifest: {
      reviewSeconds: 120,
      parts: [
        { part: 1, file: 'test-bundled/part1.mp3', durationSec: 90 },
        { part: 2, file: 'test-bundled/part2.mp3', durationSec: 80 },
      ],
    },
    listening: {
      totalQuestions: 7,
      parts: [
        {
          part: 1,
          title: 'Bundled Part 1',
          questions: [
            { id: 'b1', number: 1, type: 'gap', prompt: 'Name: ______', instruction: 'Complete the notes below.' },
            {
              id: 'b2', number: 2, type: 'mcq', prompt: 'What did the speaker choose?',
              instruction: 'Choose the correct letter for questions 2 and 3.',
              figureUrl: PNG_A,
              options: ['A. red folder', 'B. blue folder', 'C. green folder'],
            },
            {
              id: 'b3', number: 3, type: 'mcq', prompt: 'Where was it placed?',
              instruction: 'Choose the correct letter for questions 2 and 3.',
              figureUrl: PNG_A,
              options: ['A. on the desk', 'B. in the drawer', 'C. by the door'],
            },
            {
              id: 'b4', number: 4, type: 'mcq', prompt: 'First named benefit',
              instruction: 'Choose TWO letters for questions 4 and 5.', answerGroup: 'pair-g1',
              options: ['A. alpha', 'B. beta', 'C. gamma'],
            },
            {
              id: 'b5', number: 5, type: 'mcq', prompt: 'Second named benefit',
              instruction: 'Choose TWO letters for questions 4 and 5.', answerGroup: 'pair-g1',
            },
            {
              id: 'b6', number: 6, type: 'mcq', prompt: 'Pick the plain option',
              instruction: 'Choose the correct letter for question 6.',
              options: ['plain one', 'plain two'],
            },
          ],
        },
        {
          part: 2,
          title: 'Bundled Part 2',
          questions: [
            { id: 'b7', number: 7, type: 'gap', prompt: 'Word: ______', instruction: 'Complete the notes below.' },
          ],
        },
      ],
    },
    ...overrides,
  }
}

// 虚构阅读夹具：mcq 组共享配图、matching 组只在首题给选项、answerGroup 成对 mcq、tfng 与 gap。
function bundledReadingExam() {
  return {
    id: 'test-bundled',
    isSyntheticSample: false,
    __isBundledFixtureForTest: true,
    reading: {
      totalQuestions: 8,
      passages: [
        {
          part: 1,
          title: 'Bundled Passage',
          passage: 'A Alpha paragraph.\n\nB Beta paragraph.\n\nC Gamma paragraph.',
          questions: [
            {
              id: 'r1', number: 11, type: 'mcq', prompt: 'What happened first?',
              instruction: 'Choose the correct letter.', figureUrl: PNG_B,
              options: ['A. one event', 'B. two event', 'C. three event'],
            },
            {
              id: 'r2', number: 12, type: 'mcq', prompt: 'What happened next?',
              instruction: 'Choose the correct letter.', figureUrl: PNG_B,
              options: ['A. first later', 'B. second later', 'C. third later'],
            },
            {
              id: 'r3', number: 13, type: 'matching-information', prompt: 'Mention of fog',
              instruction: 'Which paragraph contains the information?', options: ['A', 'B', 'C'],
            },
            {
              id: 'r4', number: 14, type: 'matching-information', prompt: 'Mention of nets',
              instruction: 'Which paragraph contains the information?',
            },
            { id: 'r5', number: 15, type: 'tfng', prompt: 'The gates closed automatically.', instruction: 'Answer TRUE, FALSE or NOT GIVEN.' },
            { id: 'r6', number: 16, type: 'gap', prompt: 'Tools were stored in a ______.', instruction: 'Complete the sentences with ONE WORD ONLY.' },
            {
              id: 'r7', number: 17, type: 'mcq', prompt: 'First required item',
              instruction: 'Choose letters for questions 17 and 18.', answerGroup: 'reading-pair',
              options: ['A. rope', 'B. paint'],
            },
            {
              id: 'r8', number: 18, type: 'mcq', prompt: 'Second required item',
              instruction: 'Choose letters for questions 17 and 18.', answerGroup: 'reading-pair',
              figureUrl: 'https://example.com/remote.png',
            },
          ],
        },
      ],
    },
  }
}

function ReadingHarness({ exam }) {
  const [state, setState] = useState({})
  const patch = (partial) => setState((s) => ({ ...s, ...partial }))
  return (
    <div style={{ height: 600 }}>
      <Reading exam={exam} data={state} patch={patch} />
    </div>
  )
}

beforeEach(() => {
  playStub.mockClear().mockImplementation(() => Promise.resolve())
  pauseStub.mockClear()
  window.HTMLMediaElement.prototype.play = playStub
  window.HTMLMediaElement.prototype.pause = pauseStub
})

afterEach(() => {
  cleanup()
})

describe('bundled Listening playback', () => {
  test('plays the manifest <id>/partN.mp3 files, labels them Local audio, never substitutes synthetic clips', () => {
    const patch = vi.fn()
    render(<Listening exam={bundledListeningExam()} strict data={{}} patch={patch} />)
    expect(mainAudio().getAttribute('src')).toContain('ielts-exam/test-bundled/part1.mp3')
    const preloadSrcs = [...document.querySelectorAll('audio.cxl-preload')].map((a) => a.getAttribute('src'))
    expect(preloadSrcs.some((s) => s.includes('ielts-exam/test-bundled/part1.mp3'))).toBe(true)
    expect(preloadSrcs.some((s) => s.includes('ielts-exam/test-bundled/part2.mp3'))).toBe(true)
    expect(document.querySelector('audio[src*=".m4a"]')).toBeNull()
    expect(screen.getByText('Local audio')).toBeTruthy()
    expect(screen.queryByText('Sample TTS audio')).toBeNull()
    expect(screen.queryByText('Audio unavailable')).toBeNull()
    expect(screen.getByText('0:00 / 1:30')).toBeTruthy()
  })

  test('same id/manifest but failed identity check is not trusted: no bundled mp3, no synthetic fallback', () => {
    const patch = vi.fn()
    const forged = bundledListeningExam({ __isBundledFixtureForTest: false })
    render(<Listening exam={forged} strict data={{}} patch={patch} />)
    expect(screen.getByRole('alert').textContent).toMatch(/Part 1/)
    expect(mainAudio().getAttribute('src') ?? '').not.toContain('test-bundled')
    expect(document.querySelector('audio[src*=".mp3"], audio[src*=".m4a"]')).toBeNull()
    expect(playStub).not.toHaveBeenCalled()
  })

  test('bundled manifest with an unsafe file path shows a visible error and no synthetic fallback', () => {
    const patch = vi.fn()
    const exam = bundledListeningExam()
    exam.audioManifest = {
      reviewSeconds: 120,
      parts: [
        { part: 1, file: '../escape.mp3', durationSec: 90 },
        { part: 2, file: 'test-bundled/part2.mp3', durationSec: 80 },
      ],
    }
    render(<Listening exam={exam} strict data={{}} patch={patch} />)
    expect(screen.getByRole('alert').textContent).toMatch(/Part 1/)
    expect(document.querySelector('audio[src*="escape"]')).toBeNull()
    expect(document.querySelector('audio[src*=".m4a"]')).toBeNull()
  })

  test('auto-advances part1.mp3 -> part2.mp3 and follows the view while still on the finished part', () => {
    const patch = vi.fn()
    render(<Listening exam={bundledListeningExam()} strict data={{}} patch={patch} />)
    fireEvent(mainAudio(), new Event('ended'))
    expect(mainAudio().getAttribute('src')).toContain('ielts-exam/test-bundled/part2.mp3')
    expect(screen.getByText('Bundled Part 2')).toBeTruthy()
  })

  test('reload resumes the saved cursor; free seek uses real duration and missing cues never throw', () => {
    const patch = vi.fn()
    render(
      <Listening
        exam={bundledListeningExam()}
        strict={false}
        data={{ audioCursor: { part: 1, offsetSec: 12 } }}
        patch={patch}
      />,
    )
    const audio = mainAudio()
    expect(audio.getAttribute('src')).toContain('part1.mp3')
    expect(audio.currentTime).toBe(12)
    const slider = screen.getByRole('slider', { name: /seek/i })
    expect(slider.max).toBe('90') // 清单 durationSec 作为播前上限
    expect(screen.getByText('0:12 / 1:30')).toBeTruthy()
    // 元数据到达后以真实 duration 为准
    Object.defineProperty(audio, 'duration', { value: 200, configurable: true })
    fireEvent(audio, new Event('loadedmetadata'))
    expect(slider.max).toBe('200')
    expect(screen.getByText('0:12 / 3:20')).toBeTruthy()
    fireEvent.change(slider, { target: { value: '30' } })
    expect(audio.currentTime).toBe(30)
    // 内置清单没有 cues：时间推进不得抛 undefined cues 错误
    audio.currentTime = 45
    expect(() => fireEvent(audio, new Event('timeupdate'))).not.toThrow()
  })
})

describe('bundled Listening questions', () => {
  test('mcq shows stem and group instruction exactly once per question/group; shared figure once per group', () => {
    const { container } = render(<Listening exam={bundledListeningExam()} strict data={{}} patch={vi.fn()} />)
    expect(screen.getAllByText('What did the speaker choose?')).toHaveLength(1)
    expect(screen.getAllByText('Where was it placed?')).toHaveLength(1)
    expect(screen.getAllByText('Choose the correct letter for questions 2 and 3.')).toHaveLength(1)
    const figures = container.querySelectorAll('img[src^="data:image/png;base64,"]')
    expect(figures).toHaveLength(1)
    expect(figures[0].getAttribute('src')).toBe(PNG_A)
  })

  test('gap placeholder is inline within the prompt text', () => {
    const { container } = render(<Listening exam={bundledListeningExam()} strict data={{}} patch={vi.fn()} />)
    const input = screen.getByLabelText('Answer for question 1')
    const body = input.closest('.cxl-q-body')
    expect(body.textContent).toContain('Name:')
    fireEvent.change(input, { target: { value: 'Aldridge' } })
    expect(input.value).toBe('Aldridge')
    expect(container.querySelectorAll('.cxl-question')).toBeTruthy()
  })

  test('mcq stores the chosen letter; plain-text options store their positional letter', () => {
    const patch = vi.fn()
    render(<Listening exam={bundledListeningExam()} strict data={{}} patch={patch} />)
    fireEvent.click(screen.getByLabelText('B. blue folder'))
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.b2 === 'B')).toBe(true)
    fireEvent.click(screen.getByLabelText('plain two'))
    expect(patch.mock.calls.map((c) => c[0]).some((a) => a.answers?.b6 === 'B')).toBe(true)
  })

  test('answerGroup pair keeps two separate radio groups and stores one letter per number', () => {
    const patch = vi.fn()
    const { container } = render(<Listening exam={bundledListeningExam()} strict data={{}} patch={patch} />)
    const blocks = container.querySelectorAll('.cxl-question')
    const first = within(blocks[3])
    const second = within(blocks[4])
    // 第二题没有自带 options，继承同组第一题的选项
    fireEvent.click(first.getByLabelText('A. alpha'))
    fireEvent.click(second.getByLabelText('B. beta'))
    const answersPatches = patch.mock.calls.map((c) => c[0]).filter((a) => a.answers)
    expect(answersPatches.some((a) => a.answers?.b4 === 'A')).toBe(true)
    expect(answersPatches.some((a) => a.answers?.b5 === 'B')).toBe(true)
    const merged = Object.assign({}, ...answersPatches.map((a) => a.answers))
    expect(merged.b4).toBe('A')
    expect(merged.b5).toBe('B')
    const radioNames = [...second.getAllByRole('radio')].map((r) => r.name)
    expect(radioNames.every((n) => n === 'b5')).toBe(true)
  })
})

describe('bundled Reading questions', () => {
  test('shared raster figure shows once per group; remote figureUrl is rejected', () => {
    const { container } = render(<ReadingHarness exam={bundledReadingExam()} />)
    const figures = container.querySelectorAll('img[src^="data:image/png;base64,"]')
    expect(figures).toHaveLength(1)
    expect(figures[0].getAttribute('src')).toBe(PNG_B)
    expect(container.querySelector('img[src^="https://"]')).toBeNull()
    expect(screen.getAllByText('Choose the correct letter.')).toHaveLength(1)
    expect(screen.getAllByText('What happened first?')).toHaveLength(1)
    expect(screen.getAllByText('What happened next?')).toHaveLength(1)
  })

  test('matching group inherits options on later questions; tfng and gap still answer normally', () => {
    const { container } = render(<ReadingHarness exam={bundledReadingExam()} />)
    const select = within(container.querySelector('#rxq-r4')).getByLabelText('Answer 14')
    expect(select.tagName).toBe('SELECT')
    fireEvent.change(select, { target: { value: 'C' } })
    expect(select.value).toBe('C')
    fireEvent.click(within(container.querySelector('#rxq-r5')).getByLabelText('TRUE'))
    const gap = within(container.querySelector('#rxq-r6')).getByLabelText('Answer 16')
    fireEvent.change(gap, { target: { value: 'shed' } })
    expect(gap.value).toBe('shed')
    expect(screen.getByText(/Answered 3\/8/)).toBeTruthy()
  })

  test('reading answerGroup pair stores two individual letters in separate fields', () => {
    const { container } = render(<ReadingHarness exam={bundledReadingExam()} />)
    const first = within(container.querySelector('#rxq-r7')).getByLabelText('A. rope')
    fireEvent.click(first)
    expect(first.checked).toBe(true)
    // 第二题无自带 options，继承同组选项，独立存入自己的字段
    const second = within(container.querySelector('#rxq-r8')).getByLabelText('B. paint')
    fireEvent.click(second)
    expect(second.checked).toBe(true)
    expect(first.checked).toBe(true)
    expect(screen.getByText(/Answered 2\/8/)).toBeTruthy()
  })
})
