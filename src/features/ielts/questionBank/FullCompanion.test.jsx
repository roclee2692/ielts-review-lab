import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import FullCompanion from './FullCompanion.jsx'
import { getExamSessionEngine, resetExamSessionEngine } from '../exam/ExamSessionEngine.js'
import { FULL_EXAM_LOCK_KEY, FULL_OWNER_SESSION_KEY } from './fullCompanion.js'

const KEY = 'pair.full.session.v1'
const LOCK = 'pair.full.lock.v1'
const OWNER_RECORD = `${FULL_EXAM_LOCK_KEY}::owner`

function clean() {
  localStorage.removeItem(KEY)
  localStorage.removeItem('pair.subjects.v1')
  localStorage.removeItem(OWNER_RECORD)
  sessionStorage.removeItem(LOCK)
  sessionStorage.removeItem(FULL_OWNER_SESSION_KEY)
  resetExamSessionEngine()
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  clean()
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async () => {}), readText: vi.fn(async () => 'Trip') },
  })
})

afterEach(() => {
  clean()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('FullCompanion integration', () => {
  it('shows all subjects at a glance, starts via the shared engine, pauses/resumes and advances', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    expect(screen.getByText(/当前：听力/)).toBeTruthy()
    expect(screen.getByLabelText('听力 Part 1 题目')).toBeTruthy()
    expect(screen.getByLabelText('阅读 P3 题目')).toBeTruthy()
    expect(screen.getByLabelText('写作 Task 2 题目')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    await waitFor(() => expect(getExamSessionEngine().getState().status).toBe('running'))
    expect(getExamSessionEngine().getState().subject).toBe('listening')
    let saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('running')
    expect(saved.segmentStartWall).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '暂停' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).status).toBe('paused'))
    expect(getExamSessionEngine().getState().status).toBe('paused')

    fireEvent.click(screen.getByRole('button', { name: '继续全科' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).status).toBe('running'))

    fireEvent.click(screen.getByRole('button', { name: '下一段' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).partIndex).toBe(1))
    expect(getExamSessionEngine().getState().currentSection).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: '结束本科目' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).stageIndex).toBe(1))
    expect(screen.getByText(/当前：阅读/)).toBeTruthy()
    expect(getExamSessionEngine().getState().subject).toBe('reading')
    view.unmount()
  })

  it('restores a running snapshot on reload and preserves stage overrun', () => {
    const now = Date.now()
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        sessionId: 'seed-1',
        status: 'running',
        stageIndex: 0,
        partIndex: 1,
        durationsMin: { listening: 1, reading: 1, writing: 1 },
        titles: { listening: ['Trip', '', '', ''], reading: ['', '', ''], writing: ['', ''] },
        timesMs: { listening: [0, 0, 0, 0], reading: [0, 0, 0], writing: [0, 0] },
        drafts: { task1: '', task2: '' },
        notes: '',
        segmentStartWall: now - 90_000,
        pausedAt: null,
        overrunMs: 0,
        startedAt: now - 90_000,
        finishedAt: null,
        archive: null,
        history: [],
        createdAt: now - 90_000,
        updatedAt: now - 90_000,
      }),
    )
    const view = render(<FullCompanion onExit={() => {}} />)
    expect(screen.getByText(/当前：阅读/)).toBeTruthy()
    const saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.stageIndex).toBe(1)
    expect(saved.timesMs.listening.reduce((a, b) => a + b, 0)).toBe(60_000)
    expect(saved.timesMs.reading[0]).toBeGreaterThanOrEqual(30_000)
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Trip')
    view.unmount()
  })

  it('title clear, paste button and group paste work with mocks; clipboard failure falls back to focus hint', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    const input = screen.getByLabelText('听力 Part 1 题目')
    fireEvent.change(input, { target: { value: 'Old' } })
    fireEvent.click(screen.getByRole('button', { name: '清空听力 Part 1 标题' }))
    expect(input.value).toBe('')

    fireEvent.click(screen.getByRole('button', { name: '粘贴听力 Part 1 标题' }))
    await waitFor(() => expect(input.value).toBe('Trip'))

    fireEvent.change(screen.getByLabelText('批量粘贴标题'), { target: { value: 'R1\nR2\nR3' } })
    fireEvent.click(screen.getByRole('button', { name: '应用到阅读（3行）' }))
    expect(screen.getByLabelText('阅读 P2 题目').value).toBe('R2')

    navigator.clipboard.readText = vi.fn(async () => {
      throw new Error('denied')
    })
    fireEvent.click(screen.getByRole('button', { name: '粘贴阅读 P1 标题' }))
    await waitFor(() => expect(screen.getByText(/⌘V/)).toBeTruthy())
    view.unmount()
  })

  it('writing drafts keep separate live word counts', () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('写作 Task 1 草稿'), { target: { value: 'one two three' } })
    expect(screen.getByText(/Task 1 · 3 \/ 150 词/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('写作 Task 2 草稿'), { target: { value: 'alpha beta' } })
    expect(screen.getByText(/Task 2 · 2 \/ 250 词/)).toBeTruthy()
    view.unmount()
  })

  it('finish archives summary once, reset blanks with inline undo, and exit pauses', async () => {
    const onExit = vi.fn()
    const view = render(<FullCompanion onExit={onExit} />)
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    const input = screen.getByLabelText('听力 Part 1 题目')
    fireEvent.change(input, { target: { value: 'Trip' } })

    fireEvent.click(screen.getByRole('button', { name: '返回单科' }))
    expect(onExit).toHaveBeenCalled()
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).status).toBe('paused'))
    expect(getExamSessionEngine().getState().status).toBe('paused')

    fireEvent.click(screen.getByRole('button', { name: '继续全科' }))
    fireEvent.click(screen.getByRole('button', { name: '结束全科' }))
    await waitFor(() => expect(screen.getByText('全科小结')).toBeTruthy())
    let saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('finished')
    expect(saved.history).toHaveLength(1)
    expect(saved.archive.summary).toContain('Trip')

    fireEvent.click(screen.getByRole('button', { name: '复制全科复盘' }))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled())
    expect(String(navigator.clipboard.writeText.mock.calls[0][0])).toContain('Trip')

    fireEvent.click(screen.getByRole('button', { name: '全科重计并清空' }))
    await waitFor(() => expect(screen.getByLabelText('听力 Part 1 题目').value).toBe(''))
    saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('paused')
    expect(saved.durationsMin.listening).toBe(32)
    expect(saved.history).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '撤销重计' }))
    await waitFor(() => expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Trip'))
    view.unmount()
  })

  it('shows a visible alert when local saving fails', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'X' } })
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(screen.getByRole('alert').textContent).toContain('保存失败')
    spy.mockRestore()
    view.unmount()
  })

  it('second simultaneous mount is read-only guarded', async () => {
    const first = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Keep' } })
    const before = localStorage.getItem(KEY)
    // a real second tab has its own (empty) sessionStorage owner identity
    sessionStorage.removeItem(FULL_OWNER_SESSION_KEY)
    const second = render(<FullCompanion onExit={() => {}} />)
    await waitFor(() => expect(within(second.container).getByText(/另一个窗口/)).toBeTruthy())
    expect(within(second.container).queryByRole('button', { name: '开始全科' })).toBeNull()
    // the blocked tab must never overwrite the owner's persisted session
    expect(localStorage.getItem(KEY)).toBe(before)
    second.unmount()
    first.unmount()
  })

  it('ignores a stale preexisting legacy session lock and stays usable', async () => {
    sessionStorage.setItem(LOCK, JSON.stringify({ token: 'other-tab', at: Date.now() }))
    const view = render(<FullCompanion onExit={() => {}} />)
    expect(screen.getByRole('button', { name: '开始全科' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    await waitFor(() => expect(getExamSessionEngine().getState().status).toBe('running'))
    view.unmount()
  })

  it('same-tab reload re-acquires its own lock (no false self-block)', async () => {
    const first = render(<FullCompanion onExit={() => {}} />)
    first.unmount()
    const second = render(<FullCompanion onExit={() => {}} />)
    expect(screen.getByRole('button', { name: '开始全科' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    await waitFor(() => expect(getExamSessionEngine().getState().status).toBe('running'))
    second.unmount()
  })

  it('takes over after the previous owner record goes stale (lost ownership)', async () => {
    localStorage.setItem(OWNER_RECORD, JSON.stringify({ ownerId: 'dead-tab', heartbeatAt: Date.now() - 60_000 }))
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    await waitFor(() => expect(getExamSessionEngine().getState().status).toBe('running'))
    expect(JSON.parse(localStorage.getItem(OWNER_RECORD)).ownerId).not.toBe('dead-tab')
    view.unmount()
  })

  it('exit that immediately unmounts still persists the paused session synchronously', () => {
    function Harness() {
      const [show, setShow] = useState(true)
      return show ? <FullCompanion onExit={() => setShow(false)} /> : <div>单科页</div>
    }
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Trip' } })
    fireEvent.click(screen.getByRole('button', { name: '返回单科' }))
    // no waiting: onExit unmounted us during the click, storage must already hold the pause
    expect(screen.getByText('单科页')).toBeTruthy()
    const saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('paused')
    expect(saved.segmentStartWall).toBeNull()
    expect(saved.titles.listening[0]).toBe('Trip')
  })

  it('pagehide before the first tick persists the running anchor', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    fireEvent(window, new Event('pagehide'))
    const saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('running')
    expect(saved.segmentStartWall).toBeTruthy()
    view.unmount()
  })

  it('running reset stops the native clock, clears the group box, undo restores paused frozen', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    await waitFor(() => expect(getExamSessionEngine().getState().status).toBe('running'))
    const oldSessionId = getExamSessionEngine().getState().sessionId
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Trip' } })
    fireEvent.change(screen.getByLabelText('批量粘贴标题'), { target: { value: 'G1\nG2' } })

    fireEvent.click(screen.getByRole('button', { name: '全科重计并清空' }))
    const engineAfterReset = getExamSessionEngine().getState()
    expect(engineAfterReset.status).not.toBe('running')
    expect(engineAfterReset.sessionId).not.toBe(oldSessionId)
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('')
    expect(screen.getByLabelText('批量粘贴标题').value).toBe('')
    let saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('paused')
    expect(saved.segmentStartWall).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '撤销重计' }))
    await waitFor(() => expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Trip'))
    saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('paused')
    expect(saved.segmentStartWall).toBeNull()
    expect(getExamSessionEngine().getState().status).toBe('paused')
    view.unmount()
  })

  it('native engine pause/resume commands drive the companion state', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).status).toBe('running'))

    getExamSessionEngine().dispatch({ type: 'PAUSE' })
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).status).toBe('paused'))

    getExamSessionEngine().dispatch({ type: 'RESUME' })
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY)).status).toBe('running'))
    view.unmount()
  })

  it('group paste lives in a collapsed details before the title wall; current section highlighted', () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    const group = screen.getByLabelText('批量粘贴标题')
    const details = group.closest('details')
    expect(details).toBeTruthy()
    expect(details.open).toBe(false)
    const firstFieldset = document.querySelector('fieldset')
    expect(details.compareDocumentPosition(firstFieldset) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const current = screen.getByRole('button', { name: '听力 Part 1' })
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(current.className).toContain('fc-seg-current')
    view.unmount()
  })

  it('reset undo persists across reload when blank, held in the same session object', async () => {
    const first = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Trip' } })
    fireEvent.click(screen.getByRole('button', { name: '全科重计并清空' }))
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(KEY)).undoSnapshot?.titles.listening[0]).toBe('Trip'),
    )
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('')
    first.unmount()

    render(<FullCompanion onExit={() => {}} />)
    const undo = screen.getByRole('button', { name: '撤销重计' })
    expect(undo.disabled).toBe(false)
    fireEvent.click(undo)
    await waitFor(() => expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Trip'))
  })

  it('empty double reset keeps undo recovery (does not snapshot the blank)', () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Trip' } })
    fireEvent.click(screen.getByRole('button', { name: '全科重计并清空' }))
    fireEvent.click(screen.getByRole('button', { name: '全科重计并清空' }))
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '撤销重计' }))
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Trip')
    view.unmount()
  })

  it('undo never overwrites new work entered after reset; clearing back to blank re-enables it', () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    const input = screen.getByLabelText('听力 Part 1 题目')
    fireEvent.change(input, { target: { value: 'Trip' } })
    fireEvent.click(screen.getByRole('button', { name: '全科重计并清空' }))
    fireEvent.change(input, { target: { value: 'New' } })
    const undo = screen.getByRole('button', { name: '撤销重计' })
    expect(undo.disabled).toBe(true)
    fireEvent.click(undo)
    expect(input.value).toBe('New')

    fireEvent.change(input, { target: { value: '' } })
    expect(screen.getByRole('button', { name: '撤销重计' }).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '撤销重计' }))
    expect(input.value).toBe('Trip')
    view.unmount()
  })

  it('async clipboard paste resolving after reset is discarded', async () => {
    const d = deferred()
    navigator.clipboard.readText = vi.fn(() => d.promise)
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Old' } })
    fireEvent.click(screen.getByRole('button', { name: '粘贴听力 Part 1 标题' }))
    fireEvent.click(screen.getByRole('button', { name: '全科重计并清空' }))
    d.resolve('StalePaste')
    await flush()
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('')
    view.unmount()
  })

  it('async clipboard paste resolving after an edit is discarded', async () => {
    const d = deferred()
    navigator.clipboard.readText = vi.fn(() => d.promise)
    const view = render(<FullCompanion onExit={() => {}} />)
    const input = screen.getByLabelText('听力 Part 1 题目')
    fireEvent.click(screen.getByRole('button', { name: '粘贴听力 Part 1 标题' }))
    fireEvent.change(input, { target: { value: 'Edited' } })
    d.resolve('StalePaste')
    await flush()
    expect(input.value).toBe('Edited')
    view.unmount()
  })

  it('async clipboard paste resolving after another paste does not overwrite it', async () => {
    const d1 = deferred()
    const d2 = deferred()
    let calls = 0
    navigator.clipboard.readText = vi.fn(() => {
      calls += 1
      return calls === 1 ? d1.promise : d2.promise
    })
    const view = render(<FullCompanion onExit={() => {}} />)
    const input = screen.getByLabelText('听力 Part 1 题目')
    fireEvent.click(screen.getByRole('button', { name: '粘贴听力 Part 1 标题' }))
    fireEvent.click(screen.getByRole('button', { name: '粘贴听力 Part 1 标题' }))
    d2.resolve('Good')
    await waitFor(() => expect(input.value).toBe('Good'))
    d1.resolve('StaleFirst')
    await flush()
    expect(input.value).toBe('Good')
    view.unmount()
  })

  it('async clipboard paste resolving after leaving is discarded', async () => {
    const d = deferred()
    navigator.clipboard.readText = vi.fn(() => d.promise)
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '粘贴听力 Part 1 标题' }))
    view.unmount()
    d.resolve('StalePaste')
    await flush()
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
    expect(saved?.titles?.listening?.[0] || '').toBe('')
  })

  it('direct 7-line paste from L1 distributes L4+R3 and retains writing titles', async () => {
    navigator.clipboard.readText = vi.fn(async () => 'L1\nL2\nL3\nL4\nR1\nR2\nR3')
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('写作 Task 1 题目'), { target: { value: 'KeepW' } })
    fireEvent.click(screen.getByRole('button', { name: '粘贴听力 Part 1 标题' }))
    await waitFor(() => expect(screen.getByLabelText('听力 Part 4 题目').value).toBe('L4'))
    expect(screen.getByLabelText('阅读 P3 题目').value).toBe('R3')
    expect(screen.getByLabelText('写作 Task 1 题目').value).toBe('KeepW')
    expect(screen.getByLabelText('写作 Task 2 题目').value).toBe('')
    expect(screen.getByText(/已粘贴 7 个标题/)).toBeTruthy()
    view.unmount()
  })

  it('advancing to writing then finishing manually retains stage 2 (writing), finished status and 00:00 remaining clocks, and finishes the engine session', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    fireEvent.click(screen.getByRole('button', { name: '结束本科目' }))
    await waitFor(() => expect(screen.getByText(/当前：阅读/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '结束本科目' }))
    await waitFor(() => expect(screen.getByText(/当前：写作/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '结束本科目' }))
    await waitFor(() => expect(screen.getByText('全科小结')).toBeTruthy())
    const saved = JSON.parse(localStorage.getItem(KEY))
    expect(saved.status).toBe('finished')
    expect(saved.stageIndex).toBe(2)
    expect(saved.partIndex).toBe(0)
    await waitFor(() => expect(getExamSessionEngine().getState().status).toBe('finished'))
    await waitFor(() => {
      const clocks = view.container.querySelector('.fc-clocks')
      expect(clocks).toBeTruthy()
      const remaining = [...clocks.querySelectorAll('b')].map((b) => b.textContent)
      expect(remaining).toEqual(['00:00', '00:00'])
      expect(clocks.textContent).toMatch(/本科目已用 (?:\d+:)?\d{2}:\d{2}/)
      expect(clocks.textContent).toContain('已结束')
    })
    view.unmount()
  })

  it('复制全科复盘 includes the Chinese AI instructions', async () => {
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Trip' } })
    fireEvent.click(screen.getByRole('button', { name: '复制全科复盘' }))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled())
    const text = String(navigator.clipboard.writeText.mock.calls[0][0])
    expect(text).toContain('Trip')
    expect(text).toContain('客观分析')
    expect(text).toContain('不要推断原因')
    expect(text).toContain('不要编造结果')
    expect(text).toContain('不要强制反思')
    expect(text).toContain('不要自动上传')
    view.unmount()
  })
})
