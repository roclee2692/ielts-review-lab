// PaperSection 单科外壳合成测试：全部为虚构小夹具，不含任何真实试卷内容。
// 覆盖：阅读进入即计时并隔离落盘、暂停冻结/返回暂停离开/重载恢复、
// 手动与到时结算恰好一次、写作末字符同步冲刷、听力预览→一次解锁→四段连播、
// 重新练习只清本单科键、成品重载直达结果页。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import PaperSection from './PaperSection.jsx'

const EXAM_ID = 'synth-paper-1'
const keyFor = (section) => `irl-paper-single:v1:${EXAM_ID}:${section}`
const FULL_SNAPSHOT_KEY = 'irl-exam-session-v2'

const readingExam = {
  id: EXAM_ID,
  title: 'Synthetic Reading Paper',
  isSyntheticSample: true,
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  reading: {
    totalQuestions: 3,
    passages: [{
      part: 1,
      title: 'Synthetic Passage',
      passage: 'A synthetic passage about coastal paths and harbour lights used only for component tests.',
      questions: [
        { id: 'sr1', number: 1, type: 'gap', prompt: 'Lights guided ships into the ______.', instruction: 'ONE WORD ONLY', key: 'alpha', explanation: 'synthetic note one' },
        { id: 'sr2', number: 2, type: 'mcq', prompt: 'What did the keeper do?', options: ['A. Synthetic wrong option', 'B. Synthetic right option'], key: 'B', explanation: 'synthetic note two' },
        { id: 'sr3', number: 3, type: 'tfng', prompt: 'The path stayed open all winter.', key: 'TRUE', explanation: 'synthetic note three' },
      ],
    }],
  },
}

const oneMinuteReadingExam = {
  ...readingExam,
  durationMinutes: { listening: 30, reading: 1, writing: 60 },
}

const writingExam = {
  id: EXAM_ID,
  title: 'Synthetic Writing Paper',
  isSyntheticSample: true,
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  writing: {
    task1: { id: 'sw1', taskNumber: 1, minWords: 3, title: 'Synthetic Task 1', prompt: 'Summarise the synthetic chart about harbour visits.' },
    task2: { id: 'sw2', taskNumber: 2, minWords: 2, title: 'Synthetic Task 2', prompt: 'Discuss the synthetic claim about coastal paths.' },
  },
}

const oneMinuteWritingExam = {
  ...writingExam,
  durationMinutes: { listening: 30, reading: 60, writing: 1 },
}

const listeningExam = {
  id: EXAM_ID,
  title: 'Synthetic Listening Paper',
  isSyntheticSample: true,
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  listening: {
    totalQuestions: 4,
    parts: [1, 2, 3, 4].map((n) => ({
      part: n,
      title: `Synthetic Listening Part ${n}`,
      questions: [{
        id: `sl${n}`,
        number: n,
        type: n === 2 ? 'mcq' : 'gap',
        prompt: `Synthetic listening prompt ${n}: ______.`,
        ...(n === 2 ? { options: ['A. Synthetic one', 'B. Synthetic two'] } : {}),
        key: n === 1 ? 'alpha' : 'B',
      }],
    })),
  },
}

const combinedExam = {
  ...readingExam,
  writing: writingExam.writing,
  listening: listeningExam.listening,
}

const playStub = vi.fn(() => Promise.resolve())
const pauseStub = vi.fn()

const stored = (section) => JSON.parse(localStorage.getItem(keyFor(section)) ?? 'null')
const headerTimer = () => screen.getByRole('timer', { name: /剩余时间/ })
const mainAudio = () => document.querySelector('audio[aria-label="Listening playback"]')

beforeEach(() => {
  localStorage.clear()
  playStub.mockClear().mockImplementation(() => Promise.resolve())
  pauseStub.mockClear()
  window.HTMLMediaElement.prototype.play = playStub
  window.HTMLMediaElement.prototype.pause = pauseStub
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('PaperSection reading', () => {
  test('opens passage and questions immediately with a 60-minute countdown, saves only its own key', () => {
    const { container } = render(<PaperSection exam={readingExam} section="reading" onBack={vi.fn()} />)
    expect(screen.getByText('Synthetic Passage')).toBeTruthy()
    expect(screen.getByLabelText('Answer 1')).toBeTruthy()
    expect(headerTimer().textContent).toBe('1:00:00')
    expect(screen.getByText('未答 3')).toBeTruthy()
    expect(container.querySelector('iframe')).toBeNull()
    // 考中不泄漏解析
    expect(screen.queryByText('synthetic note one')).toBeNull()

    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })
    expect(screen.getByText('未答 2')).toBeTruthy()
    const snap = stored('reading')
    expect(snap.examId).toBe(EXAM_ID)
    expect(snap.section).toBe('reading')
    expect(snap.phase).toBe('running')
    expect(snap.data.answers.sr1).toBe('alpha')
    expect(typeof snap.deadline).toBe('number')
    expect(localStorage.getItem(FULL_SNAPSHOT_KEY)).toBeNull()
  })

  test('manual submit scores locally, shows the real review once, and survives reload as results', () => {
    const exam = readingExam
    const { container, unmount } = render(<PaperSection exam={exam} section="reading" onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: ' alpha ' } })
    fireEvent.click(screen.getByLabelText('A. Synthetic wrong option'))
    fireEvent.click(screen.getByLabelText('TRUE'))
    expect(screen.getByText('未答 0')).toBeTruthy()

    const submit = screen.getByRole('button', { name: '提交' })
    fireEvent.click(submit)
    expect(screen.getByText('2/3')).toBeTruthy()
    // 不满 40 题（分篇/专项）绝不估分。
    expect(screen.queryByText(/估分/)).toBeNull()
    expect(screen.getByText(/你的答案：\s*alpha/)).toBeTruthy()
    expect(screen.getByText('正确答案：B')).toBeTruthy()
    expect(screen.getByText('synthetic note two')).toBeTruthy()
    expect(within(container.querySelector('.ps-results')).getAllByText('对')).toHaveLength(2)
    expect(screen.queryByLabelText('Answer 1')).toBeNull()

    const firstSubmittedAt = stored('reading').submittedAt
    fireEvent.click(submit) // 二次点击（已卸载节点）不得改动成绩
    expect(stored('reading').submittedAt).toBe(firstSubmittedAt)
    expect(stored('reading').phase).toBe('finished')

    unmount()
    render(<PaperSection exam={exam} section="reading" onBack={vi.fn()} />)
    expect(screen.getByText('2/3')).toBeTruthy()
    expect(screen.getByText(/你的答案：\s*alpha/)).toBeTruthy()
    expect(screen.queryByLabelText('Answer 1')).toBeNull()
  })

  test('pause freezes the countdown and input; resume continues without losing the draft', () => {
    vi.useFakeTimers()
    try {
      render(<PaperSection exam={oneMinuteReadingExam} section="reading" onBack={vi.fn()} />)
      act(() => { vi.advanceTimersByTime(10_000) })
      fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })
      fireEvent.click(screen.getByRole('button', { name: '暂停' }))

      expect(screen.getByLabelText('Answer 1').disabled).toBe(true)
      expect(headerTimer().textContent).toBe('00:50')
      expect(document.querySelector('.ps-paused-veil')).toBeTruthy()

      act(() => { vi.advanceTimersByTime(120_000) })
      expect(headerTimer().textContent).toBe('00:50')
      expect(screen.queryByText('时间到，自动交卷')).toBeNull()
      expect(screen.getByLabelText('Answer 1').value).toBe('alpha')

      fireEvent.click(screen.getByRole('button', { name: '继续' }))
      expect(screen.getByLabelText('Answer 1').disabled).toBe(false)
      act(() => { vi.advanceTimersByTime(51_000) })
      expect(screen.getByText('时间到，自动交卷')).toBeTruthy()
      expect(screen.getByText('1/3')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  test('timed expiry submits exactly once', () => {
    vi.useFakeTimers()
    try {
      render(<PaperSection exam={oneMinuteReadingExam} section="reading" onBack={vi.fn()} />)
      fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'wrongword' } })
      act(() => { vi.advanceTimersByTime(61_000) })
      expect(screen.getByText('时间到，自动交卷')).toBeTruthy()
      expect(screen.getByText('0/3')).toBeTruthy()
      const submittedAt = stored('reading').submittedAt
      act(() => { vi.advanceTimersByTime(120_000) })
      expect(stored('reading').submittedAt).toBe(submittedAt)
    } finally {
      vi.useRealTimers()
    }
  })

  test('deliberate leave pauses and persists; re-entry recovers draft, position and frozen timer', () => {
    const onBack = vi.fn()
    const { unmount } = render(<PaperSection exam={readingExam} section="reading" onBack={onBack} />)
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    const snap = stored('reading')
    expect(snap.phase).toBe('paused')
    expect(snap.data.answers.sr1).toBe('alpha')
    unmount()

    render(<PaperSection exam={readingExam} section="reading" onBack={vi.fn()} />)
    expect(screen.getByLabelText('Answer 1').value).toBe('alpha')
    expect(screen.getByLabelText('Answer 1').disabled).toBe(true)
    expect(screen.getByRole('button', { name: '继续' })).toBeTruthy()
    expect(headerTimer().textContent).toBe('1:00:00')
  })

  test('answerGroup either-order pair scores both blanks when the two answers are swapped', () => {
    const pairExam = {
      id: EXAM_ID,
      title: 'Synthetic Pair Paper',
      isSyntheticSample: true,
      durationMinutes: { listening: 30, reading: 60, writing: 60 },
      reading: {
        totalQuestions: 2,
        passages: [{
          part: 1,
          title: 'Synthetic Pair Passage',
          passage: 'A synthetic passage mentioning alpha and beta items in sequence for pair scoring.',
          questions: [
            { id: 'sp1', number: 1, type: 'gap', prompt: 'First pair blank: ______.', key: 'alpha', answerGroup: 'pair-1' },
            { id: 'sp2', number: 2, type: 'gap', prompt: 'Second pair blank: ______.', key: 'beta', answerGroup: 'pair-1' },
          ],
        }],
      },
    }
    render(<PaperSection exam={pairExam} section="reading" onBack={vi.fn()} />)
    // 交换填入：按 either-order 规则两空皆得分。
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'beta' } })
    fireEvent.change(screen.getByLabelText('Answer 2'), { target: { value: 'alpha' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('2/2')).toBeTruthy()
  })

  test('retry clears only this section key and leaves full snapshot and other sections untouched', () => {
    const fullKeep = JSON.stringify({ keep: 'full' })
    const writingKeep = JSON.stringify({ keep: 'writing' })
    localStorage.setItem(FULL_SNAPSHOT_KEY, fullKeep)
    localStorage.setItem(keyFor('writing'), writingKeep)

    render(<PaperSection exam={readingExam} section="reading" onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('1/3')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '重新练习' }))
    expect(screen.getByLabelText('Answer 1').value).toBe('')
    expect(screen.getByText('未答 3')).toBeTruthy()
    expect(stored('reading').phase).toBe('running')
    expect(stored('reading').results).toBeNull()
    expect(localStorage.getItem(FULL_SNAPSHOT_KEY)).toBe(fullKeep)
    expect(localStorage.getItem(keyFor('writing'))).toBe(writingKeep)
  })
})

describe('PaperSection estimated band (complete 40 only)', () => {
  const makeReading40 = (isSyntheticSample) => ({
    id: EXAM_ID,
    title: 'Synthetic Forty Reading',
    isSyntheticSample,
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    reading: {
      totalQuestions: 40,
      passages: [{
        part: 1,
        title: 'Synthetic Forty Passage',
        passage: 'A synthetic passage mentioning alpha items in sequence for forty-question band tests.',
        questions: Array.from({ length: 40 }, (_, i) => ({
          id: `sf${i + 1}`, number: i + 1, type: 'gap',
          prompt: `Synthetic forty blank ${i + 1}: ______.`, key: 'alpha',
        })),
      }],
    },
  })

  const answerFirst27RightRestWrong = () => {
    for (let n = 1; n <= 40; n += 1) {
      fireEvent.change(screen.getByLabelText(`Answer ${n}`), { target: { value: n <= 27 ? 'alpha' : 'wrongword' } })
    }
  }

  test('synthetic complete-40 reading shows measured score plus 估分 6.5 with practice-only tooltip', () => {
    render(<PaperSection exam={makeReading40(true)} section="reading" onBack={vi.fn()} />)
    answerFirst27RightRestWrong()
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('27/40')).toBeTruthy()
    const band = screen.getByText('估分 6.5')
    expect(band.getAttribute('title')).toBe('仅供练习参考，实际换算随试卷而异')
    expect(band.className).toContain('ps-scorecard-band')
  })

  test('real-local complete-40 reading: single header stats row carries the band once, embedded review adds no second heading', async () => {
    const { container } = render(<PaperSection exam={makeReading40(false)} section="reading" onBack={vi.fn()} />)
    answerFirst27RightRestWrong()
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(await screen.findByRole('toolbar', { name: '复盘工具' })).toBeTruthy()
    const stats = screen.getByLabelText('成绩统计')
    expect(stats.textContent).toContain('正确 27/40')
    expect(stats.textContent).toContain('用时')
    expect(screen.getAllByText('估分 6.5')).toHaveLength(1)
    const band = container.querySelector('.ps-estimated-band')
    expect(band?.textContent).toBe('估分 6.5')
    expect(band?.getAttribute('title')).toBe('仅供练习参考，实际换算随试卷而异')
    // embedded 复盘不渲染第二条标题/统计行，也不另加顶层返回。
    expect(container.querySelector('.sr-header')).toBeNull()
    expect(screen.getAllByRole('button', { name: '返回试卷' })).toHaveLength(1)
  })
})

describe('PaperSection writing', () => {
  test('opens prompt and editor directly; submit flushes the last typed text before scoring', () => {
    render(<PaperSection exam={writingExam} section="writing" onBack={vi.fn()} />)
    expect(screen.getByText('Summarise the synthetic chart about harbour visits.')).toBeTruthy()
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'one two three' } })
    // 不等 rAF 直接提交：同步冲刷必须携带末尾文本。
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('3/3 词')).toBeTruthy()
    expect(screen.getByText('0/2 词')).toBeTruthy()
    expect(screen.getByText('one two three')).toBeTruthy()
    expect(stored('writing').data.answers.sw1).toBe('one two three')
    expect(localStorage.getItem(FULL_SNAPSHOT_KEY)).toBeNull()
  })

  test('single free writing defaults to the typed guided plan, not the strict scratchpad; plan stays out of word count', () => {
    render(<PaperSection exam={writingExam} section="writing" onBack={vi.fn()} />)
    // 自由单科写作：默认展开引导计划字段，绝无 strict 的空白「草稿便笺」。
    expect(screen.queryByLabelText('草稿便笺')).toBeNull()
    const overview = screen.getByLabelText('结构与 Overview')
    expect(screen.getByLabelText('比较分组')).toBeTruthy()
    expect(screen.getByLabelText('关键数据与单位')).toBeTruthy()
    fireEvent.change(overview, { target: { value: 'synthetic overview plan' } })
    fireEvent.blur(overview)
    const snap = stored('writing')
    expect(snap.data.plans.sw1.overview).toBe('synthetic overview plan')
    expect(snap.data.answers.sw1).toBe('')
    expect(screen.getByTestId('writing-word-count').textContent).toContain('0 / 3')

    // Task 2 同样给出引导字段；切换任务前计划已同步落盘。
    fireEvent.click(screen.getByRole('button', { name: /Task 2 · 0\/2 词/ }))
    expect(screen.getByLabelText('改写题目（问题）')).toBeTruthy()
    expect(screen.getByLabelText('我的立场')).toBeTruthy()
    expect(screen.getByLabelText('论证链 1')).toBeTruthy()
    expect(stored('writing').data.plans.sw1.overview).toBe('synthetic overview plan')

    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('0/3 词')).toBeTruthy()
    expect(screen.getByText('0/2 词')).toBeTruthy()
    // 写作绝不估分。
    expect(screen.queryByText(/估分/)).toBeNull()
  })

  test('timed expiry flushes the pending draft and auto-submits', () => {
    vi.useFakeTimers()
    try {
      render(<PaperSection exam={oneMinuteWritingExam} section="writing" onBack={vi.fn()} />)
      const area = screen.getByLabelText('Writing Task 1 作文输入区')
      fireEvent.change(area, { target: { value: 'alpha beta gamma' } })
      act(() => { vi.advanceTimersByTime(61_000) })
      expect(screen.getByText('时间到，自动交卷')).toBeTruthy()
      expect(screen.getByText('3/3 词')).toBeTruthy()
      expect(screen.getByText('alpha beta gamma')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('PaperSection listening', () => {
  test('real interactive Listening browses before audio without playing; one start click plays and advances', () => {
    const { container } = render(<PaperSection exam={listeningExam} section="listening" onBack={vi.fn()} />)
    // 同一真实舞台（按 Part 浏览），没有第二份只读预览列表把四段标题/题目全量重复铺开。
    expect(screen.getByText(/Synthetic listening prompt 1/)).toBeTruthy()
    expect(screen.queryByText(/Synthetic listening prompt 2/)).toBeNull()
    expect(screen.queryByText('听力题目预览')).toBeNull()
    expect(screen.getAllByRole('button', { name: '开始听力' })).toHaveLength(1)
    expect(container.querySelector('iframe')).toBeNull()
    // 预检：首段音频已定位但绝不播放，计时未起算。
    expect(mainAudio()).toBeTruthy()
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
    expect(playStub).not.toHaveBeenCalled()
    expect(stored('listening').started).toBe(false)
    expect(screen.getByText('未答 4')).toBeTruthy()

    // 起播前浏览到 Part 2 并真实作答（Mcq 选 B）
    fireEvent.click(screen.getByRole('button', { name: /Part 2/ }))
    expect(screen.getByText(/Synthetic listening prompt 2/)).toBeTruthy()
    expect(screen.queryByText(/Synthetic listening prompt 1/)).toBeNull()
    fireEvent.click(screen.getByLabelText('B. Synthetic two'))
    expect(stored('listening').data.answers.sl2).toBe('B')
    expect(playStub).not.toHaveBeenCalled()
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    const audio = mainAudio()
    expect(audio).toBeTruthy()
    expect(audio.getAttribute('src')).toContain('part1.m4a')
    expect(playStub).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: '开始听力' })).toBeNull()
    // 单科练习：非严格模式保留重播/任意 Part 播放，而不是播一遍锁死。
    expect(screen.getByRole('button', { name: 'Replay part' })).toBeTruthy()
    // 紧凑选择器（已替换 4 个 Play Part 大按钮）：单个 Play part 下拉含 4 个 Part 选项，
    // 其值即当前播放中的 Part；选段真的起播对应音频（不只断言控件存在）。
    expect(screen.queryAllByRole('button', { name: /^Play Part/ })).toHaveLength(0)
    const playSelect = screen.getByLabelText('Play part')
    expect(playSelect.tagName).toBe('SELECT')
    expect([...playSelect.querySelectorAll('option')].map((o) => o.textContent.trim()))
      .toEqual(['Part…', 'Play Part 1', 'Play Part 2', 'Play Part 3', 'Play Part 4'])
    expect(playSelect.value).toBe('1')
    expect(screen.getByText('Playing Part 1')).toBeTruthy()
    const playsBeforeSelect = playStub.mock.calls.length
    fireEvent.change(playSelect, { target: { value: '3' } })
    expect(playStub.mock.calls.length).toBeGreaterThan(playsBeforeSelect)
    expect(mainAudio().getAttribute('src')).toContain('part3.m4a')
    expect(screen.getByLabelText('Play part').value).toBe('3')
    expect(screen.getByText('Playing Part 3')).toBeTruthy()
    // 切回 Part 1，恢复下方「ended 依次推进」连播链的起点。
    fireEvent.change(screen.getByLabelText('Play part'), { target: { value: '1' } })
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
    expect(screen.getByLabelText('Play part').value).toBe('1')
    expect(screen.getByText('Playing Part 1')).toBeTruthy()

    fireEvent.click(screen.getByText('Part 1'))
    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'alpha' } })
    expect(stored('listening').data.answers.sl1).toBe('alpha')
    expect(stored('listening').started).toBe(true)
    expect(localStorage.getItem(FULL_SNAPSHOT_KEY)).toBeNull()

    for (let n = 2; n <= 4; n += 1) {
      fireEvent(audio, new Event('ended'))
      expect(audio.getAttribute('src')).toContain(`part${n}.m4a`)
    }

    // 交卷后判分与复盘仍可用（sl2 的 B 在此夹具中为正确答案键，sl1 为 alpha）。
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('2/4')).toBeTruthy()
    expect(screen.getByText(/你的答案：\s*alpha/)).toBeTruthy()
  })

  test('pause before start freezes the not-yet-started timer and resume returns to preview', () => {
    render(<PaperSection exam={listeningExam} section="listening" onBack={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '暂停' }))
    expect(document.querySelector('.ps-paused-veil')).toBeTruthy()
    expect(stored('listening').phase).toBe('paused')
    expect(stored('listening').started).toBe(false)
    expect(playStub).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    expect(document.querySelector('.ps-paused-veil')).toBeNull()
    expect(stored('listening').started).toBe(false)
    expect(screen.getByRole('button', { name: '开始听力' })).toBeTruthy()
    expect(playStub).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalled()
    expect(stored('listening').started).toBe(true)
  })

  test('re-entry with a started snapshot holds audio until an explicit click and keeps the original deadline', () => {
    const first = render(<PaperSection exam={listeningExam} section="listening" onBack={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    const deadline = stored('listening').deadline
    expect(typeof deadline).toBe('number')
    first.unmount()

    playStub.mockClear()
    render(<PaperSection exam={listeningExam} section="listening" onBack={vi.fn()} />)
    expect(playStub).not.toHaveBeenCalled()
    expect(mainAudio().getAttribute('src')).toContain('part1.m4a')
    expect(screen.getByRole('button', { name: '开始听力' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalled()
    expect(stored('listening').deadline).toBe(deadline)
  })

  test('completion group in single listening renders once via NativeCompletion with no legacy inputs', () => {
    const grouped = {
      ...listeningExam,
      listening: {
        totalQuestions: 4,
        parts: [
          {
            ...listeningExam.listening.parts[0],
            groups: [{
              id: 'synthetic-single-group',
              type: 'completion',
              range: [1, 2],
              instructions: 'Complete the synthetic form.',
              content: [{ t: 'p', text: 'Name {{1}} and city {{2}}' }],
            }],
            questions: [
              { id: 'sl1', number: 1, type: 'gap', prompt: 'Legacy synthetic one ______', key: 'alpha' },
              { id: 'sl2', number: 2, type: 'gap', prompt: 'Legacy synthetic two ______', key: 'beta' },
            ],
          },
          listeningExam.listening.parts[2],
          listeningExam.listening.parts[3],
        ],
      },
    }
    render(<PaperSection exam={grouped} section="listening" onBack={vi.fn()} />)
    expect(document.querySelectorAll('.nc')).toHaveLength(1)
    expect(screen.queryByLabelText('Answer for question 1')).toBeNull()
    expect(screen.queryByText(/Legacy synthetic one/)).toBeNull()
    expect(playStub).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })
    expect(stored('listening').data.answers.sl1).toBe('alpha')
    fireEvent.change(screen.getByLabelText('Answer 2'), { target: { value: 'beta' } })
    expect(stored('listening').data.answers.sl2).toBe('beta')
    expect(screen.getByText('未答 2')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('2/4')).toBeTruthy()
  })

  test('header pause suspends playback and resume continues; manual submit scores', () => {
    render(<PaperSection exam={listeningExam} section="listening" onBack={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'alpha' } })

    const pausesBefore = pauseStub.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: '暂停' }))
    expect(pauseStub.mock.calls.length).toBeGreaterThan(pausesBefore)
    expect(document.querySelector('.ps-paused-veil')).toBeTruthy()
    expect(stored('listening').phase).toBe('paused')

    fireEvent.click(screen.getByRole('button', { name: '继续' }))
    expect(document.querySelector('.ps-paused-veil')).toBeNull()
    expect(screen.queryByRole('button', { name: '开始听力' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('1/4')).toBeTruthy()
    expect(screen.getByText(/你的答案：\s*alpha/)).toBeTruthy()
  })

  test('audio review expiry auto-submits exactly once', () => {
    vi.useFakeTimers()
    try {
      render(<PaperSection exam={listeningExam} section="listening" onBack={vi.fn()} />)
      fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
      const audio = mainAudio()
      for (let i = 0; i < 4; i += 1) fireEvent(audio, new Event('ended'))
      expect(screen.getByText(/Check your answers/)).toBeTruthy()
      act(() => { vi.advanceTimersByTime(121_000) })
      expect(screen.getByText('时间到，自动交卷')).toBeTruthy()
      expect(screen.getByText('0/4')).toBeTruthy()
      const submittedAt = stored('listening').submittedAt
      act(() => { vi.advanceTimersByTime(60_000) })
      expect(stored('listening').submittedAt).toBe(submittedAt)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('PaperSection initialIndex direct drill jump', () => {
  const twoPassageExam = {
    id: EXAM_ID,
    title: 'Synthetic Two Passage Paper',
    isSyntheticSample: true,
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    reading: {
      totalQuestions: 4,
      passages: [
        {
          part: 1,
          title: 'Synthetic Passage One',
          passage: 'Synthetic first passage about harbour lights and coastal paths for tests.',
          questions: [
            { id: 'tp1', number: 1, type: 'gap', prompt: 'First passage blank: ______.', key: 'alpha' },
            { id: 'tp2', number: 2, type: 'gap', prompt: 'First passage second: ______.', key: 'beta' },
          ],
        },
        {
          part: 2,
          title: 'Synthetic Passage Two',
          passage: 'Synthetic second passage about tidal gates and harbour walls for tests.',
          questions: [
            { id: 'tp3', number: 3, type: 'gap', prompt: 'Second passage blank: ______.', key: 'gamma' },
            { id: 'tp4', number: 4, type: 'gap', prompt: 'Second passage second: ______.', key: 'delta' },
          ],
        },
      ],
    },
  }

  test('reading jump lands on the target passage without resetting saved answers or the timer', () => {
    const first = render(<PaperSection exam={twoPassageExam} section="reading" onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })
    expect(screen.getByTestId('ps-progress').textContent).toBe('已答 1/4')
    const deadlineBefore = stored('reading').deadline
    expect(typeof deadlineBefore).toBe('number')
    first.unmount()

    render(<PaperSection exam={twoPassageExam} section="reading" initialIndex={1} onBack={vi.fn()} />)
    expect(screen.getByText('Synthetic Passage Two')).toBeTruthy()
    expect(screen.queryByText('Synthetic Passage One')).toBeNull()
    expect(screen.getByLabelText('Answer 3')).toBeTruthy()
    // 已存答案与计时原样保留，只有浏览位置被直达目标改写。
    expect(stored('reading').data.answers.tp1).toBe('alpha')
    expect(stored('reading').deadline).toBe(deadlineBefore)
    expect(stored('reading').data.index).toBe(1)
    expect(stored('reading').data.appliedInitialIndex).toBe(1)
  })

  test('listening jump shows the target part held without playback, and reload keeps the browsed position', () => {
    const first = render(<PaperSection exam={listeningExam} section="listening" initialIndex={2} onBack={vi.fn()} />)
    expect(screen.getByText(/Synthetic listening prompt 3/)).toBeTruthy()
    expect(screen.queryByText(/Synthetic listening prompt 1/)).toBeNull()
    expect(playStub).not.toHaveBeenCalled()
    expect(stored('listening').started).toBe(false)
    expect(stored('listening').data.index).toBe(2)
    // 起播前在目标部分作答并落盘。
    fireEvent.change(screen.getByLabelText('Answer for question 3'), { target: { value: 'B' } })
    expect(stored('listening').data.answers.sl3).toBe('B')
    expect(playStub).not.toHaveBeenCalled()
    first.unmount()

    // 同一路由刷新：同一直达目标不再覆盖当前位置；用户浏览到 Part 4 后刷新仍停在 Part 4。
    const second = render(<PaperSection exam={listeningExam} section="listening" initialIndex={2} onBack={vi.fn()} />)
    expect(screen.getByText(/Synthetic listening prompt 3/)).toBeTruthy()
    expect(stored('listening').data.answers.sl3).toBe('B')
    expect(playStub).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Part 4/ }))
    expect(screen.getByText(/Synthetic listening prompt 4/)).toBeTruthy()
    second.unmount()

    render(<PaperSection exam={listeningExam} section="listening" initialIndex={2} onBack={vi.fn()} />)
    expect(screen.getByText(/Synthetic listening prompt 4/)).toBeTruthy()
    expect(screen.queryByText(/Synthetic listening prompt 3/)).toBeNull()
    expect(stored('listening').data.answers.sl3).toBe('B')
    expect(playStub).not.toHaveBeenCalled()
  })

  test('a new initialIndex while mounted re-jumps to the new part without losing drafts', () => {
    const { rerender } = render(<PaperSection exam={listeningExam} section="listening" initialIndex={0} onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'alpha' } })

    rerender(<PaperSection exam={listeningExam} section="listening" initialIndex={2} onBack={vi.fn()} />)
    expect(screen.getByText(/Synthetic listening prompt 3/)).toBeTruthy()
    expect(stored('listening').data.answers.sl1).toBe('alpha')
    expect(stored('listening').data.index).toBe(2)
    expect(playStub).not.toHaveBeenCalled()
  })
})

describe('PaperSection switching and invalid input', () => {
  test('switching section without unmount resets to that section snapshot instead of leaking data', () => {
    const { rerender } = render(<PaperSection exam={combinedExam} section="reading" onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'alpha' } })

    rerender(<PaperSection exam={combinedExam} section="writing" onBack={vi.fn()} />)
    expect(screen.getByLabelText('Writing Task 1 作文输入区')).toBeTruthy()
    expect(screen.queryByLabelText('Answer 1')).toBeNull()
    expect(stored('writing').section).toBe('writing')
    expect(stored('reading').data.answers.sr1).toBe('alpha')
  })

  test('unknown section renders a compact fallback with return, writing nothing', () => {
    const onBack = vi.fn()
    render(<PaperSection exam={combinedExam} section="speaking" onBack={onBack} />)
    expect(screen.getByText('该科目暂不可用。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(localStorage.length).toBe(0)
  })
})

describe('PaperSection actual listening duration (local manifest)', () => {
  // 本地清单四段各 600s + 120s 检查期 = 2520s（42 分钟），远超名义 30 分钟：
  // 计时必须按实际音频放行，绝不在 1800s 提前自动交卷。
  const actualDurationExam = (reviewSeconds = 120) => ({
    ...listeningExam,
    id: EXAM_ID,
    title: 'Synthetic Actual Duration Listening',
    audioManifest: {
      reviewSeconds,
      parts: [1, 2, 3, 4].map((part) => ({ part, file: `synth/part${part}.mp3`, durationSec: 600 })),
    },
  })

  test('header timer uses manifest sum + reviewSeconds instead of the nominal 30 minutes', () => {
    render(<PaperSection exam={actualDurationExam()} section="listening" onBack={vi.fn()} />)
    expect(headerTimer().textContent).toBe('42:00')
  })

  test('explicit reviewSeconds 0 is honoured instead of falling back to 120', () => {
    render(<PaperSection exam={actualDurationExam(0)} section="listening" onBack={vi.fn()} />)
    expect(headerTimer().textContent).toBe('40:00')
  })

  test('started session is not auto-submitted at 1800s when the real audio runs 2520s', () => {
    vi.useFakeTimers()
    try {
      const { unmount } = render(<PaperSection exam={actualDurationExam()} section="listening" onBack={vi.fn()} />)
      fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
      const deadline = stored('listening').deadline
      expect(typeof deadline).toBe('number')
      act(() => { vi.advanceTimersByTime(1_801_000) })
      expect(screen.queryByText('时间到，自动交卷')).toBeNull()
      expect(screen.getByRole('button', { name: '提交' })).toBeTruthy()
      expect(stored('listening').phase).toBe('running')
      expect(stored('listening').deadline).toBe(deadline)
      act(() => { vi.advanceTimersByTime(720_000) })
      expect(screen.getByText('时间到，自动交卷')).toBeTruthy()
      expect(stored('listening').phase).toBe('finished')
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('PaperSection paired slice practice (分篇练习)', () => {
  const sliceKeyFor = (section, index) => `irl-paper-single:v1:${EXAM_ID}:${section}:slice${index}`
  const pairedListening = {
    id: EXAM_ID,
    kind: 'paired',
    title: 'Synthetic Paired Listening',
    isSyntheticSample: true,
    durationMinutes: { listening: 30, reading: 60 },
    listening: {
      totalQuestions: 40,
      parts: [1, 2, 3, 4].map((part) => ({
        part,
        title: `Synthetic Paired Part ${part}`,
        questions: Array.from({ length: 10 }, (_, i) => {
          const number = (part - 1) * 10 + i + 1
          return {
            id: `sp-l${number}`, number, type: 'gap',
            prompt: `Synthetic paired prompt ${number}: ______.`, key: 'alpha',
          }
        }),
      })),
    },
    audioManifest: {
      reviewSeconds: 120,
      parts: [1, 2, 3, 4].map((part) => ({ part, file: `${EXAM_ID}/part${part}.mp3`, durationSec: 600 })),
    },
  }

  const pairedReading = {
    id: EXAM_ID,
    kind: 'paired',
    title: 'Synthetic Paired Reading',
    isSyntheticSample: true,
    durationMinutes: { listening: 30, reading: 60 },
    reading: {
      totalQuestions: 40,
      passages: [
        { part: 1, count: 13, from: 1 },
        { part: 2, count: 13, from: 14 },
        { part: 3, count: 14, from: 27 },
      ].map(({ part, count, from }) => ({
        part,
        title: `Synthetic Paired Passage ${part}`,
        passage: `Synthetic paired passage ${part} about coastal paths and harbour lights for tests.`,
        questions: Array.from({ length: count }, (_, i) => ({
          id: `sp-r${from + i}`, number: from + i, type: 'gap',
          prompt: `Synthetic paired blank ${from + i}: ______.`, key: 'alpha',
        })),
      })),
    },
  }

  test('paired Part 2 drill: only questions 11-20, /10 on submit, unique slice storage across reload, no previous marks', () => {
    // 整卷旧进度（含 Part 2 已答）只留在整卷键里，分篇快照必须从零开始且不回写整卷键。
    const wholeSeed = JSON.stringify({
      version: 1, examId: EXAM_ID, section: 'listening', phase: 'running', started: false,
      deadline: null, remainingMs: null, pausedAt: null, submittedAt: null, expired: false,
      data: {
        answers: { 'sp-l11': 'alpha' }, flags: {}, index: 1,
        audioCursor: null, audioDone: false, reviewDeadline: null,
      },
      results: null,
    })
    localStorage.setItem(keyFor('listening'), wholeSeed)

    const first = render(<PaperSection exam={pairedListening} section="listening" initialIndex={1} onBack={vi.fn()} />)
    // 只看得到 Part 2（题号 11-20），其余部分与整卷 40 不出现。
    expect(screen.getByText(/Synthetic paired prompt 11/)).toBeTruthy()
    expect(screen.queryByText(/Synthetic paired prompt 1:/)).toBeNull()
    expect(screen.queryByText(/Synthetic paired prompt 21/)).toBeNull()
    expect(screen.getByRole('button', { name: /^Part 2/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Part 1/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Part 3/ })).toBeNull()
    expect(screen.getByText('未答 10')).toBeTruthy()
    expect(screen.getByTestId('ps-progress').textContent).toBe('已答 0/10')
    expect(headerTimer().textContent).toBe('12:00')
    // 无上次整卷作答残留。
    expect(screen.getByLabelText('Answer for question 11').value).toBe('')
    expect(playStub).not.toHaveBeenCalled()
    let snap = JSON.parse(localStorage.getItem(sliceKeyFor('listening', 1)) ?? 'null')
    expect(snap?.section).toBe('listening')
    expect(snap?.sliceIndex).toBe(1)
    expect(localStorage.getItem(keyFor('listening'))).toBe(wholeSeed)

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    expect(playStub).toHaveBeenCalled()
    expect(mainAudio().getAttribute('src')).toContain('part2.m4a')
    const playSelect = screen.getByLabelText('Play part')
    expect([...playSelect.querySelectorAll('option')].map((o) => o.textContent.trim()))
      .toEqual(['Part…', 'Play Part 2'])

    for (let n = 11; n <= 20; n += 1) {
      fireEvent.change(screen.getByLabelText(`Answer for question ${n}`), { target: { value: 'alpha' } })
    }
    expect(screen.getByText('未答 0')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('10/10')).toBeTruthy()
    expect(screen.queryByText(/估分/)).toBeNull()
    const reviewNums = [...first.container.querySelectorAll('.ps-review-num')].map((el) => el.textContent)
    expect(reviewNums).toEqual(Array.from({ length: 10 }, (_, i) => String(11 + i)))
    expect(localStorage.getItem(keyFor('listening'))).toBe(wholeSeed)
    first.unmount()

    // 重载仍是同一分篇快照（成绩页），不回落整卷。
    render(<PaperSection exam={pairedListening} section="listening" initialIndex={1} onBack={vi.fn()} />)
    expect(screen.getByText('10/10')).toBeTruthy()
    expect(screen.queryByLabelText('Answer for question 11')).toBeNull()
    snap = JSON.parse(localStorage.getItem(sliceKeyFor('listening', 1)) ?? 'null')
    expect(snap.phase).toBe('finished')
    expect(snap.results.total).toBe(10)
    expect(localStorage.getItem(keyFor('listening'))).toBe(wholeSeed)
  })

  test('switching the slice target while mounted loads that part own snapshot and keeps the other', () => {
    const { rerender } = render(<PaperSection exam={pairedListening} section="listening" initialIndex={1} onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Answer for question 11'), { target: { value: 'alpha' } })

    rerender(<PaperSection exam={pairedListening} section="listening" initialIndex={2} onBack={vi.fn()} />)
    expect(screen.getByText(/Synthetic paired prompt 21/)).toBeTruthy()
    expect(screen.queryByText(/Synthetic paired prompt 11/)).toBeNull()
    expect(screen.getByText('未答 10')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(sliceKeyFor('listening', 2)) ?? 'null')?.sliceIndex).toBe(2)

    rerender(<PaperSection exam={pairedListening} section="listening" initialIndex={1} onBack={vi.fn()} />)
    expect(screen.getByLabelText('Answer for question 11').value).toBe('alpha')
    expect(playStub).not.toHaveBeenCalled()
  })

  test('manual replay of the sliced part extends the deadline once and is not cut off at the old deadline', () => {
    vi.useFakeTimers()
    try {
      render(<PaperSection exam={pairedListening} section="listening" initialIndex={1} onBack={vi.fn()} />)
      const sliceStored = () => JSON.parse(localStorage.getItem(sliceKeyFor('listening', 1)) ?? 'null')
      fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
      const firstDeadline = sliceStored().deadline
      expect(typeof firstDeadline).toBe('number')
      // 单篇播完进入检查期；60s 后手动重播 Part 2（600s + 120s 检查期）。
      fireEvent(mainAudio(), new Event('ended'))
      expect(screen.getByText(/Check your answers/)).toBeTruthy()
      act(() => { vi.advanceTimersByTime(60_000) })
      fireEvent.change(screen.getByLabelText('Play part'), { target: { value: '2' } })
      expect(sliceStored().data.audioDone).toBe(false)
      expect(sliceStored().deadline).toBe(firstDeadline + 60_000)
      // 越过旧 deadline 仍不交卷；重播结束走检查期到期恰好结算一次。
      act(() => { vi.advanceTimersByTime(661_000) })
      expect(screen.queryByText('时间到，自动交卷')).toBeNull()
      expect(screen.getByRole('button', { name: '提交' })).toBeTruthy()
      fireEvent(mainAudio(), new Event('ended'))
      act(() => { vi.advanceTimersByTime(121_000) })
      expect(screen.getByText('时间到，自动交卷')).toBeTruthy()
      expect(screen.getByText('0/10')).toBeTruthy()
      const submittedAt = sliceStored().submittedAt
      act(() => { vi.advanceTimersByTime(60_000) })
      expect(sliceStored().submittedAt).toBe(submittedAt)
    } finally {
      vi.useRealTimers()
    }
  })

  test('paired passage 2 drill: only questions 14-26, /13 on submit, 20-minute timer, no leaked answer/note/mark', () => {
    const wholeSeed = JSON.stringify({
      version: 1, examId: EXAM_ID, section: 'reading', phase: 'running', started: true,
      deadline: Date.now() + 3_600_000, remainingMs: null, pausedAt: null, submittedAt: null, expired: false,
      data: {
        answers: { 'sp-r14': 'alpha' }, flags: {}, notes: { 'sp-r14': 'old synthetic note' },
        marks: { 1: [[0, 5, 0]] }, index: 1, split: 50, size: 17,
      },
      results: null,
    })
    localStorage.setItem(keyFor('reading'), wholeSeed)

    const first = render(<PaperSection exam={pairedReading} section="reading" initialIndex={1} onBack={vi.fn()} />)
    expect(screen.getByText('Synthetic Paired Passage 2')).toBeTruthy()
    expect(screen.queryByText('Synthetic Paired Passage 1')).toBeNull()
    expect(screen.queryByText('Synthetic Paired Passage 3')).toBeNull()
    expect(screen.getByLabelText('Answer 14')).toBeTruthy()
    expect(screen.queryByLabelText('Answer 1')).toBeNull()
    expect(screen.getByLabelText('Answer 14').value).toBe('')
    expect(screen.getByLabelText('Note for question 14').value).toBe('')
    expect(screen.getByText('未答 13')).toBeTruthy()
    expect(screen.getByTestId('ps-progress').textContent).toBe('已答 0/13')
    expect(headerTimer().textContent).toBe('20:00')

    fireEvent.change(screen.getByLabelText('Answer 14'), { target: { value: 'alpha' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('1/13')).toBeTruthy()
    expect(screen.queryByText(/估分/)).toBeNull()
    const reviewNums = [...first.container.querySelectorAll('.ps-review-num')].map((el) => el.textContent)
    expect(reviewNums).toEqual(Array.from({ length: 13 }, (_, i) => String(14 + i)))
    const snap = JSON.parse(localStorage.getItem(sliceKeyFor('reading', 1)) ?? 'null')
    expect(snap.results.total).toBe(13)
    expect(snap.data.notes).toEqual({})
    expect(snap.data.marks).toEqual({})
    expect(localStorage.getItem(keyFor('reading'))).toBe(wholeSeed)
    first.unmount()

    render(<PaperSection exam={pairedReading} section="reading" initialIndex={1} onBack={vi.fn()} />)
    expect(screen.getByText('1/13')).toBeTruthy()
    expect(localStorage.getItem(keyFor('reading'))).toBe(wholeSeed)
  })

  test('whole paired papers opened without an index still practice all 40 under the whole-paper key', () => {
    const { unmount } = render(<PaperSection exam={pairedListening} section="listening" onBack={vi.fn()} />)
    expect(screen.getByText('未答 40')).toBeTruthy()
    expect(screen.getByTestId('ps-progress').textContent).toBe('已答 0/40')
    expect(headerTimer().textContent).toBe('42:00')
    expect(screen.getByText(/Synthetic paired prompt 1:/)).toBeTruthy()
    const keys = Object.keys(localStorage)
    expect(keys.some((k) => k.includes(':slice'))).toBe(false)
    expect(JSON.parse(localStorage.getItem(keyFor('listening')) ?? 'null')?.sliceIndex ?? null).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getByText('0/40')).toBeTruthy()
    unmount()

    render(<PaperSection exam={pairedReading} section="reading" onBack={vi.fn()} />)
    expect(screen.getByText('未答 40')).toBeTruthy()
    expect(screen.getByTestId('ps-progress').textContent).toBe('已答 0/40')
    expect(headerTimer().textContent).toBe('1:00:00')
    expect(screen.getByRole('button', { name: /Passage 2/ })).toBeTruthy()
  })

  test('standalone unit exam with initialIndex 0 keeps the legacy whole-unit key and saved progress', () => {
    const unitExam = {
      id: EXAM_ID,
      kind: 'unit',
      section: 'reading',
      title: 'Synthetic Unit Reading',
      isSyntheticSample: true,
      durationMinutes: { listening: 30, reading: 20, writing: 60 },
      reading: {
        totalQuestions: 12,
        passages: [{
          part: 1,
          title: 'Synthetic Unit Passage',
          passage: 'Synthetic unit passage about coastal paths used only for component tests.',
          questions: Array.from({ length: 12 }, (_, i) => ({
            id: `su-r${i + 1}`, number: i + 1, type: 'gap',
            prompt: `Synthetic unit blank ${i + 1}: ______.`, key: 'alpha',
          })),
        }],
      },
    }
    localStorage.setItem(keyFor('reading'), JSON.stringify({
      version: 1, examId: EXAM_ID, section: 'reading', phase: 'running', started: true,
      deadline: Date.now() + 1_200_000, remainingMs: null, pausedAt: null, submittedAt: null, expired: false,
      data: { answers: { 'su-r1': 'alpha' }, flags: {}, notes: {}, marks: {}, index: 0, split: 50, size: 17 },
      results: null,
    }))

    render(<PaperSection exam={unitExam} section="reading" initialIndex={0} onBack={vi.fn()} />)
    expect(screen.getByLabelText('Answer 1').value).toBe('alpha')
    expect(screen.getByText('未答 11')).toBeTruthy()
    expect(headerTimer().textContent).toBe('20:00')
    expect(stored('reading').data.answers['su-r1']).toBe('alpha')
    expect(localStorage.getItem(sliceKeyFor('reading', 0))).toBeNull()
  })
})
