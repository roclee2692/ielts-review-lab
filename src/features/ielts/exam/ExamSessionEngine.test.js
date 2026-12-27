import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import {
  EXAM_SESSION_STORAGE_KEY,
  PERSIST_ERROR_MESSAGE,
  SUBJECT_CONFIGS,
  createExamSessionEngine,
  getExamSessionEngine,
  resetExamSessionEngine,
} from './ExamSessionEngine.js'
import { useExamSession } from './useExamSession.js'

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
  }
}

describe('ExamSessionEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    resetExamSessionEngine()
  })

  afterEach(() => {
    resetExamSessionEngine()
    localStorage.clear()
    delete window.__ieltsExamCommand
    delete window.webkit
    vi.useRealTimers()
  })

  it('exports subject configs for reading, listening, and writing', () => {
    expect(EXAM_SESSION_STORAGE_KEY).toBe('irl-exam-session-v1')
    expect(SUBJECT_CONFIGS.reading).toMatchObject({
      sectionCount: 3,
      sectionLabels: ['Passage 1', 'Passage 2', 'Passage 3'],
      durationMs: 60 * 60 * 1000,
    })
    expect(SUBJECT_CONFIGS.listening).toMatchObject({
      sectionCount: 4,
      sectionLabels: ['Part 1', 'Part 2', 'Part 3', 'Part 4'],
      durationMs: 30 * 60 * 1000,
    })
    expect(SUBJECT_CONFIGS.writing).toMatchObject({
      sectionCount: 2,
      sectionLabels: ['Task 1', 'Task 2'],
      durationMs: 60 * 60 * 1000,
    })
  })

  it('handles full command lifecycle across sections, questions, difficulty marks, replays, floating timer, finish, and reset', () => {
    let mono = 10_000
    let wall = 1_700_000_000_000
    const storage = createMemoryStorage()
    const engine = createExamSessionEngine({
      storage,
      monotonicNow: () => mono,
      wallNow: () => wall,
    })

    const initial = engine.getState()
    expect(initial.status).toBe('idle')
    expect(initial.floatingTimerEnabled).toBe(false)
    expect(initial.revision).toBe(0)

    const started = engine.dispatch({
      type: 'START',
      payload: {
        subject: 'listening',
        examId: 'cam14-t1',
        examTitle: 'Cambridge 14 · Test 1',
        environment: 'companion',
        mode: 'practice',
      },
    })
    expect(started.status).toBe('running')
    expect(started.sessionId).toBeTruthy()
    expect(started.subject).toBe('listening')
    expect(started.examId).toBe('cam14-t1')
    expect(started.examTitle).toBe('Cambridge 14 · Test 1')
    expect(started.environment).toBe('companion')
    expect(started.mode).toBe('practice')
    expect(started.sectionCount).toBe(4)
    expect(started.sectionLabels).toEqual(['Part 1', 'Part 2', 'Part 3', 'Part 4'])
    expect(started.durationMs).toBe(30 * 60 * 1000)
    expect(started.remainingMs).toBe(30 * 60 * 1000)
    expect(started.sectionElapsedMs).toEqual([0, 0, 0, 0])

    mono += 45_000
    wall += 45_000
    const qSelected = engine.dispatch({ type: 'SELECT_QUESTION', payload: { question: 7 } })
    expect(qSelected.currentQuestion).toBe(7)
    expect(qSelected.elapsedMs).toBe(45_000)
    expect(qSelected.sectionElapsedMs).toEqual([45_000, 0, 0, 0])

    const marked = engine.dispatch({ type: 'MARK_DIFFICULTY', payload: { note: 'map directions' } })
    expect(marked.difficultyMarks).toHaveLength(1)
    expect(marked.difficultyMarks[0]).toMatchObject({
      section: 0,
      question: 7,
      atElapsedMs: 45_000,
      wallAt: wall,
      note: 'map directions',
    })

    const replayed = engine.dispatch({ type: 'RECORD_REPLAY' })
    expect(replayed.replays).toEqual([{ section: 0, atElapsedMs: 45_000, wallAt: wall }])
    expect(replayed.interrupted).toBe(false) // practice mode does not flag strict interruption

    const nextSec = engine.dispatch({ type: 'NEXT_SECTION' })
    expect(nextSec.currentSection).toBe(1)

    mono += 15_000
    wall += 15_000
    const jumpSec = engine.dispatch({ type: 'SELECT_SECTION', payload: { section: 3 } })
    expect(jumpSec.currentSection).toBe(3)
    expect(jumpSec.sectionElapsedMs).toEqual([45_000, 15_000, 0, 0])
    expect(jumpSec.elapsedMs).toBe(60_000)

    const prevSec = engine.dispatch({ type: 'PREVIOUS_SECTION' })
    expect(prevSec.currentSection).toBe(2)

    const floatingOn = engine.dispatch({ type: 'SET_FLOATING_TIMER', payload: { enabled: true } })
    expect(floatingOn.floatingTimerEnabled).toBe(true)

    const paused = engine.dispatch({ type: 'PAUSE' })
    expect(paused.status).toBe('paused')
    expect(paused.pauseCount).toBe(1)
    expect(paused.deadline).toBeNull()
    expect(paused.interrupted).toBe(false)

    mono += 12_000
    wall += 12_000
    const resumed = engine.dispatch({ type: 'RESUME' })
    expect(resumed.status).toBe('running')
    expect(resumed.totalPausedMs).toBe(12_000)
    expect(resumed.elapsedMs).toBe(60_000)

    mono += 10_000
    wall += 10_000
    const finished = engine.dispatch({ type: 'FINISH' })
    expect(finished.status).toBe('finished')
    expect(finished.elapsedMs).toBe(70_000)
    expect(finished.remainingMs).toBe(30 * 60 * 1000 - 70_000)
    expect(finished.sectionElapsedMs).toEqual([45_000, 15_000, 10_000, 0])
    expect(finished.deadline).toBeNull()

    const reset = engine.dispatch({ type: 'RESET' })
    expect(reset.status).toBe('idle')
    expect(reset.sessionId).toBeNull()
    expect(reset.elapsedMs).toBe(0)
    expect(reset.floatingTimerEnabled).toBe(false)
    expect(storage.getItem(EXAM_SESSION_STORAGE_KEY)).toBeNull()

    engine.destroy()
  })

  it('uses a single monotonic clock immune to wall-clock jumps while running', () => {
    let mono = 5_000
    let wall = 1_700_000_000_000
    const storage = createMemoryStorage()
    const engine = createExamSessionEngine({
      storage,
      monotonicNow: () => mono,
      wallNow: () => wall,
    })

    engine.dispatch({
      type: 'START',
      payload: { subject: 'reading', durationMs: 60_000 },
    })

    // Simulate system wall clock jumping forward by +2 hours while monotonic only advances 1s
    mono += 1_000
    wall += 2 * 60 * 60 * 1000
    vi.advanceTimersByTime(1000)

    let snap = engine.getState()
    expect(snap.status).toBe('running')
    expect(snap.elapsedMs).toBe(1_000)
    expect(snap.remainingMs).toBe(59_000)
    expect(snap.sectionElapsedMs).toEqual([1_000, 0, 0])

    // Simulate system wall clock jumping backward by -3 hours while monotonic advances 2s
    mono += 2_000
    wall -= 3 * 60 * 60 * 1000
    vi.advanceTimersByTime(1000)

    snap = engine.getState()
    expect(snap.status).toBe('running')
    expect(snap.elapsedMs).toBe(3_000)
    expect(snap.remainingMs).toBe(57_000)
    expect(snap.sectionElapsedMs).toEqual([3_000, 0, 0])

    // Advance past duration -> expires cleanly
    mono += 60_000
    wall += 60_000
    vi.advanceTimersByTime(1000)

    snap = engine.getState()
    expect(snap.status).toBe('expired')
    expect(snap.elapsedMs).toBe(60_000)
    expect(snap.remainingMs).toBe(0)
    expect(snap.deadline).toBeNull()

    engine.destroy()
  })

  it('persists on every command and 1s checkpoint, and surfaces persistError on storage failure', () => {
    let mono = 1_000
    let wall = 1_700_000_000_000
    let failWrites = false
    const inner = createMemoryStorage()
    const storage = {
      getItem: (k) => inner.getItem(k),
      removeItem: (k) => inner.removeItem(k),
      setItem: (k, v) => {
        if (failWrites) throw new Error('QuotaExceededError')
        inner.setItem(k, v)
      },
    }

    const engine = createExamSessionEngine({
      storage,
      monotonicNow: () => mono,
      wallNow: () => wall,
    })

    engine.dispatch({ type: 'START', payload: { subject: 'writing', examTitle: 'Mock W1' } })
    const savedStart = JSON.parse(inner.getItem(EXAM_SESSION_STORAGE_KEY))
    expect(savedStart.examTitle).toBe('Mock W1')
    expect(savedStart.lastCheckpointAt).toBe(wall)
    expect(engine.getState().persistError).toBeNull()

    // Periodic 1000ms checkpoint persists updated progress
    mono += 1_000
    wall += 1_000
    vi.advanceTimersByTime(1000)
    const savedTick = JSON.parse(inner.getItem(EXAM_SESSION_STORAGE_KEY))
    expect(savedTick.elapsedMs).toBe(1_000)
    expect(savedTick.lastCheckpointAt).toBe(wall)

    // Storage throws on write -> surfaces explicit persistError without stopping timer
    failWrites = true
    mono += 1_000
    wall += 1_000
    vi.advanceTimersByTime(1000)
    expect(engine.getState().persistError).toBe(PERSIST_ERROR_MESSAGE)
    expect(engine.getState().elapsedMs).toBe(2_000)
    expect(engine.getState().status).toBe('running')

    // Storage recovers -> clears persistError on next write
    failWrites = false
    engine.dispatch({ type: 'SELECT_SECTION', payload: { section: 1 } })
    expect(engine.getState().persistError).toBeNull()
    expect(JSON.parse(inner.getItem(EXAM_SESSION_STORAGE_KEY)).currentSection).toBe(1)

    engine.destroy()
  })

  it('detects backward wall-clock anomaly on RESTORE and pauses safely with 0 delta', () => {
    let mono = 1_000
    let wall = 1_700_000_500_000
    const storage = createMemoryStorage()

    const first = createExamSessionEngine({
      storage,
      monotonicNow: () => mono,
      wallNow: () => wall,
    })
    first.dispatch({ type: 'START', payload: { subject: 'reading', examTitle: 'Cam 15 T2' } })
    mono += 30_000
    wall += 30_000
    vi.advanceTimersByTime(1000)
    first.destroy()

    // Wall clock jumped backwards by 2 minutes (-120_000ms < -5000ms) before reload
    const restoredWall = wall - 120_000
    const second = createExamSessionEngine({
      storage,
      monotonicNow: () => 500,
      wallNow: () => restoredWall,
    })
    const recovered = second.dispatch({ type: 'RESTORE' })
    expect(recovered.status).toBe('paused')
    expect(recovered.clockAnomaly).toBe('clock-backward')
    expect(recovered.elapsedMs).toBe(30_000)
    expect(recovered.remainingMs).toBe(60 * 60 * 1000 - 30_000)
    expect(recovered.deadline).toBeNull()

    second.destroy()
  })

  it('handles sleep/crash recovery (>5m) by clamping delta to remaining budget and pausing safely', () => {
    let mono = 1_000
    let wall = 1_700_000_000_000
    const storage = createMemoryStorage()

    const first = createExamSessionEngine({
      storage,
      monotonicNow: () => mono,
      wallNow: () => wall,
    })
    first.dispatch({
      type: 'START',
      payload: { subject: 'reading', durationMs: 20 * 60 * 1000, examTitle: 'Sleep Test' },
    })
    mono += 60_000
    wall += 60_000
    vi.advanceTimersByTime(1000)
    first.destroy()

    // Case 1: slept 10 minutes (600_000ms > 300_000ms), 19m remained -> 10m added, paused safely
    const second = createExamSessionEngine({
      storage,
      monotonicNow: () => 100,
      wallNow: () => wall + 10 * 60 * 1000,
    })
    const recovered = second.dispatch({ type: 'RESTORE' })
    expect(recovered.status).toBe('paused')
    expect(recovered.clockAnomaly).toBe('sleep-or-crash-recovered')
    expect(recovered.elapsedMs).toBe(11 * 60 * 1000)
    expect(recovered.remainingMs).toBe(9 * 60 * 1000)
    second.destroy()

    // Case 2: slept 2 hours (> remaining budget) -> clamped to exact durationMs, expires with anomaly tag
    const storage2 = createMemoryStorage()
    const third = createExamSessionEngine({
      storage: storage2,
      monotonicNow: () => 100,
      wallNow: () => wall,
    })
    third.dispatch({
      type: 'START',
      payload: { subject: 'reading', durationMs: 10 * 60 * 1000 },
    })
    third.destroy()

    const fourth = createExamSessionEngine({
      storage: storage2,
      monotonicNow: () => 100,
      wallNow: () => wall + 2 * 60 * 60 * 1000,
    })
    const expiredRecovery = fourth.dispatch({ type: 'RESTORE' })
    expect(expiredRecovery.status).toBe('expired')
    expect(expiredRecovery.clockAnomaly).toBe('sleep-or-crash-recovered')
    expect(expiredRecovery.elapsedMs).toBe(10 * 60 * 1000)
    expect(expiredRecovery.remainingMs).toBe(0)
    fourth.destroy()
  })

  it('tracks strict mode interruptions on PAUSE and RECORD_REPLAY without silently polluting scores', () => {
    let mono = 2_000
    let wall = 1_700_000_000_000
    const storage = createMemoryStorage()
    const engine = createExamSessionEngine({
      storage,
      monotonicNow: () => mono,
      wallNow: () => wall,
    })

    engine.dispatch({
      type: 'START',
      payload: { subject: 'listening', mode: 'strict', examTitle: 'Strict L1' },
    })
    expect(engine.getState().interrupted).toBe(false)

    // Strict PAUSE logs pauseCount + interrupted = true
    mono += 5_000
    wall += 5_000
    engine.dispatch({ type: 'PAUSE' })
    expect(engine.getState().pauseCount).toBe(1)
    expect(engine.getState().interrupted).toBe(true)

    mono += 8_000
    wall += 8_000
    engine.dispatch({ type: 'RESUME' })
    expect(engine.getState().totalPausedMs).toBe(8_000)
    expect(engine.getState().interrupted).toBe(true)

    // Fresh strict session: RECORD_REPLAY alone also sets interrupted = true
    engine.dispatch({
      type: 'START',
      payload: { subject: 'listening', mode: 'strict', examTitle: 'Strict L2' },
    })
    expect(engine.getState().interrupted).toBe(false)
    expect(engine.getState().pauseCount).toBe(0)

    mono += 4_000
    wall += 4_000
    engine.dispatch({ type: 'RECORD_REPLAY' })
    expect(engine.getState().replays).toHaveLength(1)
    expect(engine.getState().interrupted).toBe(true)

    engine.destroy()
  })

  it('continues running seamlessly on quick RESTORE (<5m) and clamps section/pause edge cases', () => {
    let mono = 1_000
    let wall = 1_700_000_000_000
    const storage = createMemoryStorage()

    const first = createExamSessionEngine({
      storage,
      monotonicNow: () => mono,
      wallNow: () => wall,
    })
    const seen = []
    const unsub = first.subscribe((s) => seen.push(s.revision))

    first.dispatch({ type: 'START', payload: { subject: 'reading', durationMs: 600_000 } })
    // PREVIOUS_SECTION at 0 is a no-op
    const revBeforeNoop = first.getState().revision
    first.dispatch({ type: 'PREVIOUS_SECTION' })
    expect(first.getState().currentSection).toBe(0)
    expect(first.getState().revision).toBe(revBeforeNoop)

    mono += 10_000
    wall += 10_000
    vi.advanceTimersByTime(1000)
    unsub()
    const countAfterUnsub = seen.length
    first.dispatch({ type: 'NEXT_SECTION' })
    expect(seen.length).toBe(countAfterUnsub)
    first.destroy()

    // Quick reload 15 seconds later (< 300_000ms) -> stays running, adds 15s to section 1
    const second = createExamSessionEngine({
      storage,
      monotonicNow: () => 500,
      wallNow: () => wall + 15_000,
    })
    const restored = second.dispatch({ type: 'RESTORE' })
    expect(restored.status).toBe('running')
    expect(restored.clockAnomaly).toBeNull()
    expect(restored.currentSection).toBe(1)
    expect(restored.sectionElapsedMs).toEqual([10_000, 15_000, 0])
    expect(restored.elapsedMs).toBe(25_000)

    // FINISH while paused accumulates pause duration into totalPausedMs
    second.dispatch({ type: 'PAUSE' })
    const pausedWall = wall + 15_000
    const third = createExamSessionEngine({
      storage,
      monotonicNow: () => 500,
      wallNow: () => pausedWall + 7_000,
    })
    third.dispatch({ type: 'RESTORE' })
    const finished = third.dispatch({ type: 'FINISH' })
    expect(finished.status).toBe('finished')
    expect(finished.totalPausedMs).toBe(7_000)

    second.destroy()
    third.destroy()
  })

  it('dispatches via window.__ieltsExamCommand and syncs native examState independent of React mount lifecycle', () => {
    const posted = []
    window.webkit = {
      messageHandlers: {
        bank: {
          postMessage: (msg) => {
            posted.push(msg)
            return Promise.resolve('ok')
          },
        },
      },
    }

    function TestProbe() {
      const { state } = useExamSession()
      return createElement(
        'div',
        null,
        createElement('span', { 'data-testid': 'status' }, state.status),
        createElement('span', { 'data-testid': 'section' }, String(state.currentSection)),
        createElement('span', { 'data-testid': 'marks' }, String(state.difficultyMarks.length)),
      )
    }

    const view = render(createElement(TestProbe))
    expect(typeof window.__ieltsExamCommand).toBe('function')
    expect(screen.getByTestId('status').textContent).toBe('idle')

    act(() => {
      window.__ieltsExamCommand({
        type: 'START',
        payload: { subject: 'reading', examTitle: 'Cambridge 14 · Test 1', environment: 'native' },
      })
    })
    expect(screen.getByTestId('status').textContent).toBe('running')

    // Unmount React component completely — command bus, 1s tick, and native sync MUST keep working!
    view.unmount()

    const countBeforeTick = posted.filter((m) => m.op === 'examState').length
    vi.advanceTimersByTime(1000)
    expect(posted.filter((m) => m.op === 'examState').length).toBeGreaterThan(countBeforeTick)

    // Supports both object and JSON string command payloads
    const afterSection = window.__ieltsExamCommand(
      JSON.stringify({ type: 'SELECT_SECTION', payload: { section: 2 } }),
    )
    expect(afterSection.currentSection).toBe(2)

    const afterMark = window.__ieltsExamCommand({ type: 'MARK_DIFFICULTY', payload: { note: 'hard TFNG' } })
    expect(afterMark.difficultyMarks).toHaveLength(1)

    const afterPause = window.__ieltsExamCommand({ type: 'PAUSE' })
    expect(afterPause.status).toBe('paused')
    expect(afterPause.interrupted).toBe(true)

    const engine = getExamSessionEngine()
    expect(engine.getState().currentSection).toBe(2)
    expect(engine.getState().status).toBe('paused')

    const examStateMsgs = posted.filter((m) => m.op === 'examState')
    expect(examStateMsgs.length).toBeGreaterThanOrEqual(5)
    const latest = examStateMsgs[examStateMsgs.length - 1].state
    expect(latest).toMatchObject({
      subject: 'reading',
      examTitle: 'Cambridge 14 · Test 1',
      currentSection: 2,
      sectionCount: 3,
      sectionLabels: ['Passage 1', 'Passage 2', 'Passage 3'],
      status: 'paused',
      difficultyCount: 1,
      floatingTimerEnabled: false,
    })

    // Re-mounting a fresh React component immediately reads the updated state from engine
    const remounted = render(createElement(TestProbe))
    expect(screen.getByTestId('status').textContent).toBe('paused')
    expect(screen.getByTestId('section').textContent).toBe('2')
    expect(screen.getByTestId('marks').textContent).toBe('1')
    remounted.unmount()
  })
})
