import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import FullExamBar, { setFullExamAudioManifest } from './FullExamBar.jsx'
import { getExamSessionEngine, resetExamSessionEngine } from '../exam/ExamSessionEngine.js'

const NOW = 1_700_000_000_000

function installBridge() {
  const posts = []
  window.webkit = {
    messageHandlers: {
      bank: {
        postMessage: (msg) => {
          posts.push(msg)
          return Promise.resolve('ok')
        },
      },
    },
  }
  return posts
}

function makeState(overrides = {}) {
  return {
    version: 1,
    attemptId: 'att-1',
    examId: 'C14_SAMPLE',
    examTitle: '样卷模考',
    strict: true,
    phase: 'running',
    stageIndex: 1,
    durations: { listening: 30 * 60_000, reading: 60 * 60_000, writing: 60 * 60_000 },
    stageStartedAt: { listening: NOW, reading: NOW, writing: null },
    stageFinishedAt: { listening: NOW, reading: null, writing: null },
    stageExpired: { listening: false, reading: false, writing: false },
    deadline: { listening: null, reading: NOW + 60 * 60_000, writing: null },
    pausedAt: null,
    pausedRemainingMs: null,
    data: {
      listening: { answers: {}, flags: {}, index: 0, notes: '', audioCursor: null, audioDone: false, reviewDeadline: null },
      reading: { answers: {}, flags: {}, index: 1, notes: '' },
      writing: { answers: {}, flags: {}, index: 0, notes: '' },
    },
    submittedAt: null,
    results: null,
    ...overrides,
  }
}

function renderBar(state, handlers = {}, extraProps = {}) {
  const props = {
    state,
    paused: false,
    onTogglePause: handlers.onTogglePause ?? vi.fn(),
    onSection: handlers.onSection ?? vi.fn(),
    ...extraProps,
  }
  const utils = render(<FullExamBar {...props} />)
  return { ...utils, props }
}

function lastExamState(posts) {
  const examPosts = posts.filter((msg) => msg?.op === 'examState')
  return examPosts[examPosts.length - 1]?.state ?? null
}

describe('FullExamBar', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    resetExamSessionEngine()
  })

  afterEach(() => {
    cleanup()
    setFullExamAudioManifest(null)
    resetExamSessionEngine()
    delete window.__ieltsExamCommand
    delete window.webkit
    vi.useRealTimers()
  })

  it('pushes full-exam examState for the displayed stage and section', () => {
    const posts = installBridge()
    renderBar(makeState())

    const state = lastExamState(posts)
    expect(state).toMatchObject({
      sessionId: 'fullexam:att-1',
      subject: 'reading',
      currentSection: 1,
      sectionCount: 3,
      sectionLabels: ['Passage 1', 'Passage 2', 'Passage 3'],
      status: 'running',
      mode: 'strict',
      fullExam: true,
      timeDisplay: 'remaining',
    })
    expect(state.revision).toBeGreaterThan(0)
    // 阅读 60 分钟 deadline 距现在整 1 小时
    expect(state.remainingMs).toBe(60 * 60_000)
  })

  it('strict mode only forwards selecting the displayed section', () => {
    installBridge()
    const handlers = { onTogglePause: vi.fn(), onSection: vi.fn() }
    renderBar(makeState(), handlers)

    expect(typeof window.__ieltsExamCommand).toBe('function')
    expect(window.__ieltsExamCommand({ type: 'PAUSE' })).toBeNull()
    expect(window.__ieltsExamCommand({ type: 'RESUME' })).toBeNull()
    expect(window.__ieltsExamCommand({ type: 'TOGGLE_PAUSE' })).toBeNull()
    expect(window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 0 } })).toBeNull()
    expect(window.__ieltsExamCommand({ type: 'PREVIOUS_SECTION' })).toBeNull()
    expect(window.__ieltsExamCommand({ type: 'NEXT_SECTION' })).toBeNull()
    expect(window.__ieltsExamCommand({ type: 'FINISH' })).toBeNull()
    expect(window.__ieltsExamCommand({ type: 'MARK_DIFFICULTY' })).toBeNull()
    expect(handlers.onTogglePause).not.toHaveBeenCalled()
    expect(handlers.onSection).not.toHaveBeenCalled()

    // 选中当前展示的 section 是被允许的（无副作用的重选）
    expect(window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 1 } })).toBeNull()
    expect(handlers.onSection).toHaveBeenCalledWith(1)
  })

  it('practice mode forwards pause/resume and section navigation', () => {
    installBridge()
    const handlers = { onTogglePause: vi.fn(), onSection: vi.fn() }
    renderBar(makeState({ strict: false }), handlers)

    expect(window.__ieltsExamCommand({ type: 'PAUSE' })).toBeNull()
    expect(handlers.onTogglePause).toHaveBeenCalledTimes(1)

    expect(window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 2 } })).toBeNull()
    expect(handlers.onSection).toHaveBeenCalledWith(2)

    handlers.onSection.mockClear()
    expect(window.__ieltsExamCommand({ type: 'NEXT_SECTION' })).toBeNull()
    expect(handlers.onSection).toHaveBeenCalledWith(2)
    expect(window.__ieltsExamCommand({ type: 'PREVIOUS_SECTION' })).toBeNull()
    expect(handlers.onSection).toHaveBeenCalledWith(0)

    // 越界导航不下发
    handlers.onSection.mockClear()
    expect(window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 9 } })).toBeNull()
    expect(handlers.onSection).not.toHaveBeenCalled()
  })

  it('pauses report status paused and frozen remaining for timed stages', () => {
    const posts = installBridge()
    const state = makeState({
      strict: false,
      pausedAt: NOW,
      pausedRemainingMs: 5 * 60_000,
    })
    renderBar(state, {}, { paused: true })

    expect(lastExamState(posts)).toMatchObject({
      subject: 'reading',
      status: 'paused',
      remainingMs: 5 * 60_000,
      mode: 'practice',
    })
  })

  it('maps listening review deadline to the countdown', () => {
    const posts = installBridge()
    renderBar(
      makeState({
        stageIndex: 0,
        data: {
          ...makeState().data,
          listening: { answers: {}, flags: {}, index: 2, audioCursor: { part: 4, offsetSec: 10 }, audioDone: true, reviewDeadline: NOW + 120_000 },
        },
      }),
    )

    expect(lastExamState(posts)).toMatchObject({
      subject: 'listening',
      currentSection: 2,
      status: 'running',
      timeDisplay: 'remaining',
      remainingMs: 120_000,
    })
  })

  it('derives listening countdown from audioCursor and the bundled manifest for the synthetic sample', () => {
    setFullExamAudioManifest({
      isSyntheticSample: true,
      reviewSeconds: 120,
      parts: [
        { part: 1, durationSec: 100 },
        { part: 2, durationSec: 200 },
        { part: 3, durationSec: 300 },
      ],
    })
    const posts = installBridge()
    const exam = { isSyntheticSample: true, listening: { parts: [{}, {}, {}] } }
    renderBar(
      makeState({
        stageIndex: 0,
        data: {
          ...makeState().data,
          listening: { answers: {}, flags: {}, index: 1, audioCursor: { part: 2, offsetSec: 50 }, audioDone: false, reviewDeadline: null },
        },
      }),
      {},
      { exam },
    )

    const state = lastExamState(posts)
    expect(state).toMatchObject({
      subject: 'listening',
      currentSection: 1,
      timeDisplay: 'remaining',
    })
    // 当前 part 剩余 150s + 后续 part 300s + 120s 检查期 = 570s
    expect(state.remainingMs).toBe(570_000)
    // 正在播放的 part 已用时写入对应段落用时
    expect(state.sectionElapsedMs[1]).toBe(50_000)
  })

  it('long sample uses exam.audioManifest durations, ignoring the bundled/override short manifest', () => {
    // 故意注入错误的短清单时长：长卷必须优先用自带 exam.audioManifest
    setFullExamAudioManifest({
      isSyntheticSample: true,
      reviewSeconds: 120,
      parts: [1, 2, 3, 4].map((p) => ({ part: p, durationSec: 100 })),
    })
    const posts = installBridge()
    const exam = {
      id: 'original-coasts-01',
      isSyntheticSample: true,
      audioManifest: { reviewSeconds: 90, parts: [1, 2, 3, 4].map((p) => ({ part: p, file: `full/part${p}.m4a`, durationSec: 600, cues: [] })) },
      listening: { parts: [{}, {}, {}, {}] },
    }
    renderBar(
      makeState({
        stageIndex: 0,
        data: {
          ...makeState().data,
          listening: { answers: {}, flags: {}, index: 0, audioCursor: { part: 2, offsetSec: 100 }, audioDone: false, reviewDeadline: null },
        },
      }),
      {},
      { exam },
    )

    const state = lastExamState(posts)
    expect(state).toMatchObject({ subject: 'listening', timeDisplay: 'remaining' })
    // 当前 part 剩余 500s + 后续 2×600s + 90s 检查期 = 1790s（而非短清单的 100s 时长）
    expect(state.remainingMs).toBe(1_790_000)
    expect(state.sectionElapsedMs[1]).toBe(100_000)
  })

  it('uses an imported exam’s own decoded audioManifest for the countdown', () => {
    const posts = installBridge()
    const exam = {
      id: 'IMPORTED',
      listening: { parts: [{}, {}, {}, {}] },
      audioManifest: { reviewSeconds: 120, parts: [1, 2, 3, 4].map((p) => ({ part: p, file: `audio${p}.m4a`, durationSec: 50 * p, cues: [] })) },
    }
    renderBar(
      makeState({
        stageIndex: 0,
        data: {
          ...makeState().data,
          listening: { answers: {}, flags: {}, index: 2, audioCursor: { part: 1, offsetSec: 10 }, audioDone: false, reviewDeadline: null },
        },
      }),
      {},
      { exam },
    )

    const state = lastExamState(posts)
    expect(state).toMatchObject({ subject: 'listening', timeDisplay: 'remaining' })
    // 40s 剩余 + 100+150+200 后续 + 120s 检查期 = 610s
    expect(state.remainingMs).toBe(610_000)
  })

  it('an imported manifest with all-zero durations falls back to elapsed, not a fake countdown', () => {
    const posts = installBridge()
    const exam = {
      id: 'IMPORTED',
      listening: { parts: [{}, {}, {}, {}] },
      audioManifest: { reviewSeconds: 120, parts: [1, 2, 3, 4].map((p) => ({ part: p, file: '', durationSec: 0, cues: [] })) },
    }
    renderBar(
      makeState({
        stageIndex: 0,
        data: {
          ...makeState().data,
          listening: { answers: {}, flags: {}, index: 0, audioCursor: { part: 1, offsetSec: 30 }, audioDone: false, reviewDeadline: null },
        },
      }),
      {},
      { exam },
    )

    expect(lastExamState(posts)).toMatchObject({ subject: 'listening', timeDisplay: 'elapsed' })
  })

  it('never borrows the sample manifest for imported exams and falls back to elapsed', () => {
    const posts = installBridge()
    const exam = { id: 'IMPORTED', listening: { parts: [{}, {}, {}] } }
    renderBar(
      makeState({
        stageIndex: 0,
        data: {
          ...makeState().data,
          listening: { answers: {}, flags: {}, index: 0, audioCursor: { part: 1, offsetSec: 30 }, audioDone: false, reviewDeadline: null },
        },
      }),
      {},
      { exam },
    )

    const state = lastExamState(posts)
    expect(state).toMatchObject({
      subject: 'listening',
      timeDisplay: 'elapsed',
      currentSection: 0,
    })
    expect(state.sectionElapsedMs[0]).toBe(30_000)
  })

  it('shows section only when the listening timeline is fully unknown', () => {
    const posts = installBridge()
    renderBar(makeState({ stageIndex: 0 }))

    expect(lastExamState(posts)).toMatchObject({
      subject: 'listening',
      timeDisplay: 'hidden',
    })
  })

  it('resets the native bar to idle and restores the command bridge on exit', () => {
    const posts = installBridge()
    const { unmount } = renderBar(makeState())
    expect(window.__ieltsExamCommand).toBeTypeOf('function')

    unmount()

    const final = lastExamState(posts)
    expect(final).toMatchObject({ sessionId: 'fullexam:att-1', status: 'idle' })
    expect(window.__ieltsExamCommand).toBeUndefined()
  })

  it('keeps the single-subject engine bridge silent while mounted and restores it after exit', () => {
    const posts = installBridge()
    const engine = getExamSessionEngine()
    const baseline = posts.length

    const { unmount } = renderBar(makeState())
    const afterMount = posts.length

    act(() => {
      engine.dispatch({ type: 'SET_FLOATING_TIMER', payload: { enabled: true } })
    })
    // 单科引擎的推送在全程机考期间被静默
    expect(posts.length).toBe(afterMount)

    unmount()

    // 退出后引擎重新接管：补推其当前状态，且命令桥回到引擎处理器
    expect(posts.length).toBeGreaterThan(afterMount)
    const enginePush = posts.find((msg) => msg?.op === 'examState' && msg.state?.sessionId == null)
    expect(enginePush).toBeTruthy()

    const beforeToggle = engine.getState().floatingTimerEnabled
    act(() => {
      window.__ieltsExamCommand({ type: 'SET_FLOATING_TIMER', payload: { enabled: !beforeToggle } })
    })
    expect(engine.getState().floatingTimerEnabled).toBe(!beforeToggle)
    expect(baseline).toBeGreaterThanOrEqual(0)
  })

  it('does not throw when the native bridge is missing', () => {
    renderBar(makeState())
    expect(() => window.__ieltsExamCommand({ type: 'PAUSE' })).not.toThrow()
    expect(() => window.__ieltsExamCommand({ type: 'SELECT_SECTION', payload: { section: 1 } })).not.toThrow()
  })
})
