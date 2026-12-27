import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import ExamWorkspace from './ExamWorkspace.jsx'
import {
  EXAM_SESSION_STORAGE_KEY,
  getExamSessionEngine,
  resetExamSessionEngine,
} from './ExamSessionEngine.js'
import { EXAM_RECORDS_STORAGE_KEY, loadExamRecords } from './examRecord.js'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'

const WRITING_DRAFTS_KEY = 'irl-cbt-writing-drafts-v1'

beforeEach(() => {
  localStorage.clear()
  resetExamSessionEngine()
})

afterEach(() => {
  cleanup()
  resetExamSessionEngine()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('ExamWorkspace — Reading CBT', () => {
  it('supports split pane resize (keyboard, mouse drag, double-click reset) and font size clamping', () => {
    const onActiveChange = vi.fn()
    const { container } = render(
      <ExamWorkspace initialSubject="reading" mode="strict" onActiveChange={onActiveChange} />
    )

    expect(onActiveChange).toHaveBeenCalledWith(true)

    const workspace = container.querySelector('.cbt-workspace')
    const separator = screen.getByRole('separator', { name: '调整阅读分栏比例' })
    expect(separator.getAttribute('aria-valuenow')).toBe('50')

    // Keyboard resize
    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    expect(separator.getAttribute('aria-valuenow')).toBe('47')
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator.getAttribute('aria-valuenow')).toBe('50')

    // Mouse drag resize
    const splitEl = container.querySelector('.cbt-split')
    vi.spyOn(splitEl, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 600,
      right: 1000,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    fireEvent.mouseDown(separator, { button: 0, clientX: 500 })
    fireEvent.mouseMove(window, { clientX: 640 })
    fireEvent.mouseUp(window)
    expect(separator.getAttribute('aria-valuenow')).toBe('64')

    // Double-click resets to 50%
    fireEvent.doubleClick(separator)
    expect(separator.getAttribute('aria-valuenow')).toBe('50')

    // Font size controls (14px–23px)
    const shrinkBtn = screen.getByRole('button', { name: '缩小字号' })
    const growBtn = screen.getByRole('button', { name: '放大字号' })
    expect(workspace.style.getPropertyValue('--cbt-font-size')).toBe('16px')

    for (let i = 0; i < 10; i += 1) fireEvent.click(shrinkBtn)
    expect(workspace.style.getPropertyValue('--cbt-font-size')).toBe('14px')
    expect(shrinkBtn.disabled).toBe(true)

    for (let i = 0; i < 15; i += 1) fireEvent.click(growBtn)
    expect(workspace.style.getPropertyValue('--cbt-font-size')).toBe('23px')
    expect(growBtn.disabled).toBe(true)
  })

  it('supports text selection highlight, click-to-remove, notes, flags, scroll preservation, and hides answers in strict mode', () => {
    const { container } = render(<ExamWorkspace initialSubject="reading" mode="strict" />)

    // Strict mode NEVER leaks explanation text or answer keys in DOM before submit
    const q1 = C14_T1_SAMPLE_EXAM.reading.passages[0].questions[0]
    expect(container.textContent).not.toContain(q1.explanation)
    expect(container.textContent).not.toContain(C14_T1_SAMPLE_EXAM.reading.passages[0].questions[12].explanation)

    // Text selection highlight in Passage 1
    const prose = container.querySelector('.cbt-prose')
    const textNode = prose.firstChild
    const mockRange = document.createRange()
    mockRange.setStart(textNode, 4)
    mockRange.setEnd(textNode, 18)
    const selSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      isCollapsed: false,
      getRangeAt: () => mockRange,
      removeAllRanges: vi.fn(),
    })

    fireEvent.mouseUp(prose)
    const highlightBtn = screen.getByRole('button', { name: '高亮选中文字' })
    fireEvent.click(highlightBtn)
    selSpy.mockRestore()

    const markEl = container.querySelector('.cbt-prose mark')
    expect(markEl).toBeTruthy()
    const highlightedText = markEl.textContent

    // Answer Q1, flag Q1, add note on Q1
    const q1Card = document.getElementById(q1.id)
    fireEvent.click(within(q1Card).getByLabelText('FALSE'))
    const flagBtn = screen.getByRole('button', { name: '标记第 1 题' })
    fireEvent.click(flagBtn)
    expect(flagBtn.getAttribute('aria-pressed')).toBe('true')
    expect(flagBtn.textContent).toBe('★')

    const noteArea = screen.getByLabelText('第 1 题笔记')
    fireEvent.change(noteArea, { target: { value: 'Paragraph A mentions automatic gates' } })
    expect(within(q1Card).getByText('查看笔记')).toBeTruthy()

    // Scroll both Passage 1 left & right panes, then switch to Passage 2 and back
    const leftPane = screen.getByTestId('reading-passage-pane')
    const rightPane = screen.getByTestId('reading-questions-pane')
    leftPane.scrollTop = 240
    fireEvent.scroll(leftPane)
    rightPane.scrollTop = 310
    fireEvent.scroll(rightPane)

    fireEvent.click(screen.getByRole('button', { name: /Passage 2/i }))
    expect(screen.getByText(/Passive Water Harvesting/i)).toBeTruthy()
    expect(container.querySelector('.cbt-prose mark')).toBeNull()

    // Switch back to Passage 1 — highlights, answers, flags, notes, and scroll positions are all preserved!
    fireEvent.click(screen.getByRole('button', { name: /Passage 1/i }))
    expect(screen.getByText(/The Quiet Revival of Tidal Mills/i)).toBeTruthy()
    expect(leftPane.scrollTop).toBe(240)
    expect(rightPane.scrollTop).toBe(310)
    expect(container.querySelector('.cbt-prose mark')?.textContent).toBe(highlightedText)
    expect(within(document.getElementById(q1.id)).getByLabelText('FALSE').checked).toBe(true)

    // Click mark removes highlight
    fireEvent.click(container.querySelector('.cbt-prose mark'))
    expect(container.querySelector('.cbt-prose mark')).toBeNull()
  })

  it('toggles compact floating timer and displays engine persistError and clockAnomaly alerts visibly', () => {
    render(<ExamWorkspace initialSubject="reading" mode="strict" />)

    // Floating timer OFF by default
    expect(screen.queryByTestId('floating-timer')).toBeNull()

    // Toggle ON via checkbox -> dispatches SET_FLOATING_TIMER
    const toggle = screen.getByLabelText('紧凑悬浮倒计时')
    fireEvent.click(toggle)
    expect(screen.getByTestId('floating-timer')).toBeTruthy()

    // Close via floating timer button
    fireEvent.click(screen.getByRole('button', { name: '关闭悬浮倒计时' }))
    expect(screen.queryByTestId('floating-timer')).toBeNull()

    // Trigger clockAnomaly via RESTORE with backward wall clock jump
    const engine = getExamSessionEngine()
    const current = engine.getState()
    act(() => {
      engine.dispatch({
        type: 'RESTORE',
        payload: {
          ...current,
          status: 'running',
          lastCheckpointAt: Date.now() + 60_000,
        },
      })
    })
    expect(screen.getByTestId('clock-anomaly-alert')).toBeTruthy()

    // Trigger persistError by forcing localStorage.setItem to throw during an engine update
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    act(() => {
      engine.dispatch({ type: 'SET_FLOATING_TIMER', payload: { enabled: true } })
    })
    expect(screen.getByTestId('persist-error-alert')).toBeTruthy()
    setItemSpy.mockRestore()
  })
})

describe('ExamWorkspace — Listening CBT', () => {
  it('navigates all 4 parts, zooms Part 2 map SVG, hides transcript in strict mode, and records replay interruption', () => {
    const { container } = render(<ExamWorkspace initialSubject="listening" mode="strict" />)

    // 4-part nav + 40-question navigator
    expect(screen.getByRole('button', { name: /Part 1/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Part 2/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Part 3/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Part 4/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Question 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Question 40' })).toBeTruthy()

    // Honest audioGrade badge (C-grade synthetic without audioUrl)
    expect(screen.getByTestId('audio-grade-badge').textContent).toMatch(/C 级合成\/样板音频/)
    expect(screen.getByTestId('audio-grade-badge').textContent).toMatch(/缺少音频/)

    // Strict mode: NEVER renders transcript or transcript toggle or speed buttons
    expect(screen.queryByRole('button', { name: /显示听力原文/ })).toBeNull()
    expect(screen.queryByTestId('listening-transcript')).toBeNull()
    expect(container.textContent).not.toContain('Avon Estuary Volunteer Desk')
    expect(screen.queryByRole('button', { name: '1.25×' })).toBeNull()

    // Replay in strict mode marks interrupted = true via RECORD_REPLAY
    fireEvent.click(screen.getByRole('button', { name: /重播/ }))
    expect(screen.getByTestId('interrupted-badge')).toBeTruthy()
    expect(getExamSessionEngine().getState().interrupted).toBe(true)
    expect(getExamSessionEngine().getState().replays.length).toBe(1)

    // Switch to Part 2 -> zoomable map SVG renders
    fireEvent.click(screen.getByRole('button', { name: /Part 2/i }))
    expect(container.querySelector('.cbt-diagram-canvas svg')).toBeTruthy()
    expect(screen.getByTestId('diagram-zoom-level').textContent).toBe('100%')

    fireEvent.click(screen.getByRole('button', { name: '放大图表' }))
    expect(screen.getByTestId('diagram-zoom-level').textContent).toBe('120%')

    for (let i = 0; i < 8; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: '放大图表' }))
    }
    expect(screen.getByTestId('diagram-zoom-level').textContent).toBe('220%')

    fireEvent.click(screen.getByRole('button', { name: '重置缩放' }))
    expect(screen.getByTestId('diagram-zoom-level').textContent).toBe('100%')

    // Supports matching and multi-select (mcq-multi)
    const q19Card = document.getElementById('c14s-l19')
    fireEvent.click(within(q19Card).getByLabelText(/North Pond boardwalk/))
    fireEvent.click(within(q19Card).getByLabelText(/Canoe dock/))
    expect(within(q19Card).getByLabelText(/North Pond boardwalk/).checked).toBe(true)
    expect(within(q19Card).getByLabelText(/Canoe dock/).checked).toBe(true)
  })

  it('allows replay, playback speed controls, transcript toggle, and safe TTS in practice mode', () => {
    render(<ExamWorkspace initialSubject="listening" mode="practice" />)

    // Speed buttons available in practice mode
    const speed125 = screen.getByRole('button', { name: '1.25×' })
    const speed075 = screen.getByRole('button', { name: '0.75×' })
    fireEvent.click(speed125)
    expect(speed125.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(speed075)
    expect(speed075.getAttribute('aria-pressed')).toBe('true')

    // Transcript toggle shows and hides transcript
    expect(screen.queryByTestId('listening-transcript')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '显示听力原文' }))
    expect(screen.getByTestId('listening-transcript').textContent).toContain(
      'Avon Estuary Volunteer Desk'
    )
    fireEvent.click(screen.getByRole('button', { name: '隐藏听力原文' }))
    expect(screen.queryByTestId('listening-transcript')).toBeNull()

    // Safe TTS preview button does not crash in jsdom where speechSynthesis is undefined
    const ttsBtn = screen.getByRole('button', { name: '浏览器 TTS 试听' })
    expect(() => fireEvent.click(ttsBtn)).not.toThrow()

    // Practice replay records replay without marking strict interruption
    fireEvent.click(screen.getByRole('button', { name: '重播本段' }))
    expect(getExamSessionEngine().getState().replays.length).toBe(1)
    expect(getExamSessionEngine().getState().interrupted).toBe(false)
  })
})

describe('ExamWorkspace — Writing CBT', () => {
  it('shares a 60m timer, updates live word counts, autosaves drafts, preserves cursor/scroll on Task 1 <-> Task 2 switch, enforces strict spellCheck=false, and copies essay', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    })

    render(<ExamWorkspace initialSubject="writing" mode="strict" />)

    // Shared 60-minute timer
    expect(screen.getByTestId('exam-timer').textContent).toBe('60:00')
    expect(getExamSessionEngine().getState().durationMs).toBe(60 * 60 * 1000)

    const textarea1 = screen.getByLabelText('Writing Task 1 作文输入区')
    expect(textarea1.getAttribute('spellcheck')).toBe('false')
    expect(textarea1.getAttribute('autocorrect')).toBe('off')
    expect(textarea1.getAttribute('autocapitalize')).toBe('off')

    // Type into Task 1, set cursor & scrollTop
    const t1Draft = 'The bar chart compares renewable electricity shares across three coastal cities over ten years.'
    fireEvent.change(textarea1, { target: { value: t1Draft } })
    expect(screen.getByTestId('writing-word-count').textContent).toContain('当前字数：14 / 150 词')

    textarea1.scrollTop = 95
    textarea1.setSelectionRange(12, 22)
    fireEvent.scroll(textarea1)
    fireEvent.select(textarea1)

    // Verify localStorage autosave under irl-cbt-writing-drafts-v1
    const savedRaw = localStorage.getItem(WRITING_DRAFTS_KEY)
    expect(savedRaw).toBeTruthy()
    expect(JSON.parse(savedRaw)[C14_T1_SAMPLE_EXAM.id].task1).toBe(t1Draft)

    // Switch to Task 2
    fireEvent.click(screen.getByRole('button', { name: /Task 2/i }))
    const textarea2 = screen.getByLabelText('Writing Task 2 作文输入区')
    const t2Draft = 'Digital archives widen public access while community libraries remain vital civic spaces.'
    fireEvent.change(textarea2, { target: { value: t2Draft } })
    expect(screen.getByTestId('writing-word-count').textContent).toContain('当前字数：12 / 250 词')

    textarea2.scrollTop = 140
    textarea2.setSelectionRange(8, 16)
    fireEvent.scroll(textarea2)
    fireEvent.select(textarea2)

    // Switch back to Task 1 — cursor position and scrollTop are preserved!
    fireEvent.click(screen.getByRole('button', { name: /Task 1/i }))
    const restoredT1 = screen.getByLabelText('Writing Task 1 作文输入区')
    expect(restoredT1.value).toBe(t1Draft)
    expect(restoredT1.scrollTop).toBe(95)
    expect(restoredT1.selectionStart).toBe(12)
    expect(restoredT1.selectionEnd).toBe(22)

    // Switch back to Task 2 — Task 2 cursor and scrollTop also preserved!
    fireEvent.click(screen.getByRole('button', { name: /Task 2/i }))
    const restoredT2 = screen.getByLabelText('Writing Task 2 作文输入区')
    expect(restoredT2.value).toBe(t2Draft)
    expect(restoredT2.scrollTop).toBe(140)
    expect(restoredT2.selectionStart).toBe(8)
    expect(restoredT2.selectionEnd).toBe(16)

    // One-click copy success feedback
    fireEvent.click(screen.getByRole('button', { name: '复制题目和完整作文' }))
    await waitFor(() => {
      expect(screen.getByText('已复制')).toBeTruthy()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    expect(writeTextMock.mock.calls[0][0]).toContain(t1Draft)
    expect(writeTextMock.mock.calls[0][0]).toContain(t2Draft)

    // Copy failure feedback when clipboard rejects
    writeTextMock.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(screen.getByRole('button', { name: '复制题目和完整作文' }))
    await waitFor(() => {
      expect(screen.getByText('复制失败')).toBeTruthy()
    })
  })
})

describe('ExamWorkspace — Submission, Behavioral Tracking, Continuous Flow & Menu Bar Commands', () => {
  it('shows pre-submit unanswered/flagged warning, submits immutable snapshot with edit-flip tracking, and renders ExamReviewHub', () => {
    const onFinishSnapshot = vi.fn()
    const onActiveChange = vi.fn()
    render(
      <ExamWorkspace
        initialSubject="reading"
        mode="strict"
        onFinishSnapshot={onFinishSnapshot}
        onActiveChange={onActiveChange}
      />
    )

    // Q1 key is FALSE: answer FALSE (right), then flip to TRUE (wrong) -> changedRightToWrong!
    const q1 = C14_T1_SAMPLE_EXAM.reading.passages[0].questions[0]
    const q1Card = document.getElementById(q1.id)
    fireEvent.click(within(q1Card).getByLabelText(q1.key))
    fireEvent.click(within(q1Card).getByLabelText('TRUE'))

    // Q2 key is FALSE: answer correctly
    const q2 = C14_T1_SAMPLE_EXAM.reading.passages[0].questions[1]
    const q2Card = document.getElementById(q2.id)
    fireEvent.click(within(q2Card).getByLabelText(q2.key))

    // Simulate entering last 5 minutes (56m elapsed of 60m) and answer Q4 wrongly -> answeredInLast5Min!
    const engine = getExamSessionEngine()
    const current = engine.getState()
    act(() => {
      engine.dispatch({
        type: 'RESTORE',
        payload: {
          ...current,
          status: 'running',
          elapsedMs: 56 * 60 * 1000,
          sectionElapsedMs: [56 * 60 * 1000, 0, 0],
          lastCheckpointAt: Date.now(),
        },
      })
    })
    const q4 = C14_T1_SAMPLE_EXAM.reading.passages[0].questions[3]
    const q4Card = document.getElementById(q4.id)
    fireEvent.click(within(q4Card).getByLabelText('TRUE'))

    // Flag Q3
    fireEvent.click(screen.getByRole('button', { name: '标记第 3 题' }))

    // Click 交卷 -> dialog shows unanswered & flagged count (40 - 3 answered = 37)
    fireEvent.click(screen.getByRole('button', { name: '交卷' }))
    const dialog = screen.getByRole('dialog', { name: '确认交卷' })
    expect(dialog.textContent).toContain('还有 37 题未答，1 题已标记')

    // Cancel returns to exam
    fireEvent.click(within(dialog).getByRole('button', { name: '继续检查' }))
    expect(screen.queryByRole('dialog', { name: '确认交卷' })).toBeNull()

    // Re-open & confirm submit
    fireEvent.click(screen.getByRole('button', { name: '交卷' }))
    fireEvent.click(screen.getByRole('button', { name: '确认交卷' }))

    // Renders ExamReviewHub immediately with immutable snapshot & behavioral metrics
    expect(screen.getByTestId('exam-review-shell')).toBeTruthy()
    expect(screen.getByText('EXAM REVIEW HUB')).toBeTruthy()
    expect(screen.getByText('1 / 40')).toBeTruthy()
    expect(screen.getByText('修改后由对变错')).toBeTruthy()
    expect(onActiveChange).toHaveBeenLastCalledWith(false)

    expect(onFinishSnapshot).toHaveBeenCalledTimes(1)
    const snapshot = onFinishSnapshot.mock.calls[0][0]
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(snapshot.summary.correctCount).toBe(1)
    expect(snapshot.summary.totalQuestions).toBe(40)
    expect(snapshot.summary.unansweredCount).toBe(37)
    expect(snapshot.summary.flaggedCount).toBe(1)

    const q1Item = snapshot.items.find((it) => it.id === q1.id)
    expect(q1Item.editCount).toBe(2)
    expect(q1Item.changedRightToWrong).toBe(true)
    expect(q1Item.correct).toBe(false)

    const q4Item = snapshot.items.find((it) => it.id === q4.id)
    expect(q4Item.answeredInLast5Min).toBe(true)
    expect(q4Item.correct).toBe(false)

    // Reflection update works without mutating original snapshot answers/scores
    const reflectionBox = screen.getByLabelText('本次考试个人反思')
    fireEvent.change(reflectionBox, { target: { value: '不要在最后五分钟无依据改选' } })
    fireEvent.click(screen.getByRole('button', { name: '保存反思' }))
    expect(screen.getByText(/已保存个人反思/)).toBeTruthy()

    // Persisted in exam records store with updated reflection
    const stored = loadExamRecords()
    expect(stored.length).toBe(1)
    expect(stored[0].attemptId).toBe(snapshot.attemptId)
    expect(stored[0].reflection).toBe('不要在最后五分钟无依据改选')
    expect(localStorage.getItem(EXAM_RECORDS_STORAGE_KEY)).toBeTruthy()

    // Retake resets back into active exam workspace
    fireEvent.click(screen.getByRole('button', { name: '重新训练' }))
    expect(screen.getByTestId('reading-passage-pane')).toBeTruthy()
    expect(onActiveChange).toHaveBeenLastCalledWith(true)
  })

  it('runs continuous Listening -> Reading -> Writing flow and aggregates into a unified full snapshot', () => {
    const onFinishSnapshot = vi.fn()
    render(
      <ExamWorkspace
        continuous
        mode="strict"
        onFinishSnapshot={onFinishSnapshot}
      />
    )

    // Starts at Listening with L -> R -> W stage pill
    const stagePill = screen.getByLabelText('连考阶段进度')
    expect(stagePill.textContent).toContain('听力')
    expect(stagePill.textContent).toContain('阅读')
    expect(stagePill.textContent).toContain('写作')
    expect(screen.getByTestId('listening-audio-bar')).toBeTruthy()

    // Answer Listening Q1 correctly (Aldridge) and submit stage 1
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'Aldridge' } })
    fireEvent.click(screen.getByRole('button', { name: '交卷' }))
    fireEvent.click(screen.getByRole('button', { name: '确认交卷' }))

    // Automatically transitions to Reading
    expect(screen.getByTestId('reading-passage-pane')).toBeTruthy()
    const rQ1 = C14_T1_SAMPLE_EXAM.reading.passages[0].questions[0]
    fireEvent.click(within(document.getElementById(rQ1.id)).getByLabelText('FALSE'))
    fireEvent.click(screen.getByRole('button', { name: '交卷' }))
    fireEvent.click(screen.getByRole('button', { name: '确认交卷' }))

    // Automatically transitions to Writing
    const task1Area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(task1Area, {
      target: { value: 'Renewable electricity production rose steadily in all three coastal cities.' },
    })
    fireEvent.click(screen.getByRole('button', { name: '交卷' }))
    fireEvent.click(screen.getByRole('button', { name: '确认交卷' }))

    // Final unified full snapshot rendered in ExamReviewHub
    expect(screen.getByTestId('exam-review-shell')).toBeTruthy()
    expect(onFinishSnapshot).toHaveBeenCalledTimes(1)
    const fullSnapshot = onFinishSnapshot.mock.calls[0][0]
    expect(fullSnapshot.subject).toBe('full')
    expect(fullSnapshot.items.length).toBe(80)
    expect(fullSnapshot.writingTasks.length).toBe(2)
    expect(fullSnapshot.writingTasks[0].wordCount).toBe(10)
    expect(fullSnapshot.summary.correctCount).toBe(2)
  })

  it('switches active passage/part directly via window.__ieltsExamCommand without clicking any DOM button', () => {
    const { unmount } = render(<ExamWorkspace initialSubject="reading" mode="strict" />)

    expect(screen.getByText(/The Quiet Revival of Tidal Mills/i)).toBeTruthy()
    expect(typeof window.__ieltsExamCommand).toBe('function')

    // Switch Passage 1 -> Passage 2 via macOS menu bar command hook
    act(() => {
      window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 1 } })
    })
    expect(screen.getByText(/Passive Water Harvesting/i)).toBeTruthy()

    // Switch Passage 2 -> Passage 3 via NEXT_SECTION
    act(() => {
      window.__ieltsExamCommand({ type: 'NEXT_SECTION' })
    })
    expect(screen.getByText(/Measuring Attention in Algorithmic Newsrooms/i)).toBeTruthy()

    // Verify persistence key was updated by engine
    expect(localStorage.getItem(EXAM_SESSION_STORAGE_KEY)).toBeTruthy()

    // Also verify Listening Part 1 -> Part 2 switch via window.__ieltsExamCommand
    unmount()
    resetExamSessionEngine()
    render(<ExamWorkspace initialSubject="listening" mode="strict" />)
    expect(screen.getByText(/Community River-Cleanup/i)).toBeTruthy()
    act(() => {
      window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 1 } })
    })
    expect(screen.getByText(/Orientation Tour of Northfen Wetland Reserve/i)).toBeTruthy()
  })

  it('synchronizes Listening audio and exam timer bidirectionally (audio play/pause/replay <-> menu bar pause)', () => {
    const examWithAudio = {
      ...C14_T1_SAMPLE_EXAM,
      id: 'c14-t1-audio-sync-test',
      listening: {
        ...C14_T1_SAMPLE_EXAM.listening,
        parts: C14_T1_SAMPLE_EXAM.listening.parts.map((part, idx) =>
          idx === 0 ? { ...part, audioUrl: 'file:///synthetic-part1.mp3', audioGrade: 'A' } : part
        ),
      },
    }

    const cancelSpy = vi.fn()
    const origSpeech = window.speechSynthesis
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { cancel: cancelSpy, speak: vi.fn() },
    })

    const { container, unmount } = render(
      <ExamWorkspace exam={examWithAudio} initialSubject="listening" mode="strict" />
    )
    const audioEl = container.querySelector('audio')
    expect(audioEl).toBeTruthy()

    let isPaused = true
    const playSpy = vi.fn(() => {
      isPaused = false
      return Promise.resolve()
    })
    const pauseSpy = vi.fn(() => {
      isPaused = true
    })
    Object.defineProperty(audioEl, 'paused', { configurable: true, get: () => isPaused })
    audioEl.play = playSpy
    audioEl.pause = pauseSpy

    const playBtn = screen.getByRole('button', { name: '播放音频' })
    fireEvent.click(playBtn)
    expect(playSpy).toHaveBeenCalledTimes(1)

    // Strict mode: pausing audio pauses exam timer
    fireEvent.click(screen.getByRole('button', { name: '暂停音频' }))
    expect(pauseSpy).toHaveBeenCalledTimes(1)
    expect(getExamSessionEngine().getState().status).toBe('paused')

    // Resuming audio via Play button MUST also resume exam timer
    fireEvent.click(screen.getByRole('button', { name: '播放音频' }))
    expect(getExamSessionEngine().getState().status).toBe('running')

    // Menu bar / engine PAUSE MUST pause <audio> and cancel speechSynthesis
    act(() => {
      window.__ieltsExamCommand({ type: 'PAUSE' })
    })
    expect(pauseSpy).toHaveBeenCalledTimes(2)
    expect(cancelSpy).toHaveBeenCalled()
    expect(getExamSessionEngine().getState().status).toBe('paused')

    // Replay while paused MUST resume exam timer
    fireEvent.click(screen.getByRole('button', { name: '重播（将记中断）' }))
    expect(getExamSessionEngine().getState().status).toBe('running')

    unmount()
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: origSpeech })
  })

  it('persists Reading answers/flags across reload without clobbering active engine state, and pauses cleanly on exit', () => {
    const onExit = vi.fn()
    const first = render(
      <ExamWorkspace initialSubject="reading" mode="strict" onExit={onExit} />
    )
    const q1 = C14_T1_SAMPLE_EXAM.reading.passages[0].questions[0]
    const q1Card = document.getElementById(q1.id)
    fireEvent.click(within(q1Card).getByLabelText('FALSE'))
    fireEvent.click(within(q1Card).getByRole('button', { name: '标记第 1 题' }))

    act(() => {
      window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 1 } })
      window.__ieltsExamCommand({ type: 'MARK_DIFFICULTY', payload: { note: 'hard-p2' } })
    })
    const sessionBeforeExit = getExamSessionEngine().getState()
    expect(sessionBeforeExit.currentSection).toBe(1)
    expect(sessionBeforeExit.difficultyMarks).toHaveLength(2)

    // Click 暂停并退出 -> pauses engine and preserves progress
    fireEvent.click(screen.getByRole('button', { name: '暂停并退出' }))
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(getExamSessionEngine().getState().status).toBe('paused')
    first.unmount()

    // Remount with resumeOnEnter -> restores Q1 answer & flag AND preserves engine sessionId/section/marks!
    const second = render(
      <ExamWorkspace initialSubject="reading" mode="strict" resumeOnEnter />
    )
    const afterResume = getExamSessionEngine().getState()
    expect(afterResume.sessionId).toBe(sessionBeforeExit.sessionId)
    expect(afterResume.status).toBe('running')
    expect(afterResume.currentSection).toBe(1)
    expect(afterResume.difficultyMarks).toHaveLength(2)

    // Switch back to Passage 1 and verify Q1 answer & flag survived!
    act(() => {
      window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 0 } })
    })
    const q1CardAfter = document.getElementById(q1.id)
    expect(within(q1CardAfter).getByLabelText('FALSE').checked).toBe(true)
    expect(within(q1CardAfter).getByRole('button', { name: '标记第 1 题' }).getAttribute('aria-pressed')).toBe('true')

    second.unmount()
  })
})
