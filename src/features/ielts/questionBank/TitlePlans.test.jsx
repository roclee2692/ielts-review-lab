import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import TitlePlans from './TitlePlans.jsx'
import FullCompanion from './FullCompanion.jsx'
import { resetExamSessionEngine } from '../exam/ExamSessionEngine.js'
import { FULL_OWNER_SESSION_KEY } from './fullCompanion.js'

const KEY = 'pair.full.session.v1'

function dummyPlans() {
  return {
    version: 1,
    sets: [
      {
        id: '01', tier: '起步', listeningMean: 66.2, readingMean: 63.1, extra: 'drop',
        listening: ['Dummy L1', 'Dummy L2', 'Dummy L3', 'Dummy L4'],
        reading: ['Dummy R1', 'Dummy R2', 'Dummy R3'],
      },
      {
        id: '02', tier: '冲刺',
        listening: ['Second L1', 'Second L2', 'Second L3', 'Second L4'],
        reading: ['Second R1', 'Second R2', 'Second R3'],
      },
    ],
  }
}

function setBank(postMessage) {
  window.webkit = { messageHandlers: { bank: { postMessage } } }
}

function cleanFull() {
  localStorage.removeItem(KEY)
  localStorage.removeItem('pair.subjects.v1')
  sessionStorage.removeItem(FULL_OWNER_SESSION_KEY)
  resetExamSessionEngine()
}

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') },
  })
})

afterEach(() => {
  delete window.webkit
  cleanFull()
  vi.restoreAllMocks()
})

describe('TitlePlans unit (synthetic only)', () => {
  it('does not load on mount; native load on click shows count, groups and 7 copy buttons', async () => {
    const postMessage = vi.fn(async (msg) => {
      if (msg.op === 'companionTitlePlans') return JSON.stringify(dummyPlans())
      if (msg.op === 'copyTitle') return 'ok'
      return null
    })
    setBank(postMessage)
    const onApplyTitles = vi.fn()
    render(
      <TitlePlans
        titles={{ listening: ['old1', 'old2', 'old3', 'old4'], reading: ['oldR1', 'oldR2', 'oldR3'] }}
        onApplyTitles={onApplyTitles}
      />,
    )
    expect(screen.getByText('九分学长 · 听读选题单')).toBeTruthy()
    expect(screen.getByText('题名需在九分学长搜题，非原卷。')).toBeTruthy()
    expect(postMessage).not.toHaveBeenCalled()
    expect(screen.queryByText(/共 2 组/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    expect(postMessage).toHaveBeenCalledWith({ op: 'companionTitlePlans' })
    expect(screen.getByText(/听力 4.*阅读 3/)).toBeTruthy()
    // Means are platform average percentage correct (already percent), not scores.
    expect(screen.getByText(/听力平台平均正确率 66\.2%/)).toBeTruthy()
    expect(screen.getByText(/阅读平台平均正确率 63\.1%/)).toBeTruthy()
    expect(screen.queryByText(/均分/)).toBeNull()
    expect(screen.getByText('听力 · 4 篇')).toBeTruthy()
    expect(screen.getByText('阅读 · 3 篇')).toBeTruthy()
    expect(screen.queryByText('听力（L4）')).toBeNull()
    expect(screen.queryByText('阅读（R3）')).toBeNull()
    expect(screen.getAllByRole('button', { name: '复制题名' })).toHaveLength(7)
    expect(screen.getByText('Dummy L1')).toBeTruthy()
    expect(screen.queryByText(/drop/)).toBeNull()

    // switch group
    fireEvent.change(screen.getByLabelText('选择选题组'), { target: { value: '02' } })
    expect(screen.getByText('Second R3')).toBeTruthy()

    // single-click copy (clipboard path)
    fireEvent.click(screen.getAllByRole('button', { name: '复制题名' })[0])
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Second L1'))

    // fill then undo with snapshot of old titles
    fireEvent.click(screen.getByRole('button', { name: '填入听读 7 项' }))
    expect(onApplyTitles).toHaveBeenCalledWith(
      ['Second L1', 'Second L2', 'Second L3', 'Second L4'],
      ['Second R1', 'Second R2', 'Second R3'],
    )
    fireEvent.click(screen.getByRole('button', { name: '撤销填入' }))
    expect(onApplyTitles).toHaveBeenLastCalledWith(
      ['old1', 'old2', 'old3', 'old4'],
      ['oldR1', 'oldR2', 'oldR3'],
    )
  })

  it('auto-loads on first open without extra click; reopen and retry keep selection', async () => {
    const postMessage = vi.fn(async (msg) => {
      if (msg.op === 'companionTitlePlans') return JSON.stringify(dummyPlans())
      return 'ok'
    })
    setBank(postMessage)
    render(<TitlePlans titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    expect(postMessage).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('九分学长 · 听读选题单'))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    const companionCalls = () =>
      postMessage.mock.calls.filter(([m]) => m.op === 'companionTitlePlans').length
    expect(companionCalls()).toBe(1)

    fireEvent.change(screen.getByLabelText('选择选题组'), { target: { value: '02' } })
    expect(screen.getByLabelText('选择选题组').value).toBe('02')

    // Close + reopen must neither reload nor reset the chosen group.
    const details = screen.getByText('九分学长 · 听读选题单').closest('details')
    details.open = false
    fireEvent(details, new window.Event('toggle'))
    details.open = true
    fireEvent(details, new window.Event('toggle'))
    fireEvent.click(screen.getByText('九分学长 · 听读选题单'))
    expect(screen.getByLabelText('选择选题组').value).toBe('02')
    expect(companionCalls()).toBe(1)

    // Explicit retry reloads but still preserves the existing selection.
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(companionCalls()).toBe(2))
    expect(screen.getByLabelText('选择选题组').value).toBe('02')
  })

  it('auto-open is silent when no native bridge exists (no "null" text)', async () => {
    render(<TitlePlans titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    fireEvent.click(screen.getByText('九分学长 · 听读选题单'))
    expect(screen.queryByText('null')).toBeNull()
    expect(screen.queryByText(/未检测到原生题库/)).toBeNull()
    expect(screen.getByLabelText('选择本地 JSON 选题单文件')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '填入听读 7 项' })).toBeNull()
  })

  it('treats a literal "null" native answer as absent, without rendering "null"', async () => {
    setBank(vi.fn(async () => 'null'))
    render(<TitlePlans titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/原生题库暂无选题单/)).toBeTruthy())
    expect(screen.queryByText('null')).toBeNull()
    expect(screen.queryByText(/选题单数据无效/)).toBeNull()
    expect(screen.queryByRole('button', { name: '填入听读 7 项' })).toBeNull()
  })

  it('late native result does not clobber a newer local file upload', async () => {
    let resolveNative
    setBank(vi.fn(() => new Promise((resolve) => { resolveNative = resolve })))
    render(<TitlePlans titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    fireEvent.click(screen.getByText('九分学长 · 听读选题单')) // auto-load now in flight

    const goodFile = new File([JSON.stringify(dummyPlans())], 'plans.json', { type: 'application/json' })
    fireEvent.change(screen.getByLabelText('选择本地 JSON 选题单文件'), { target: { files: [goodFile] } })
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    expect(screen.getByText('Dummy L1')).toBeTruthy()

    resolveNative(JSON.stringify({
      version: 1,
      sets: [{
        id: '99',
        listening: ['Late L1', 'Late L2', 'Late L3', 'Late L4'],
        reading: ['Late R1', 'Late R2', 'Late R3'],
      }],
    }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.getByText('Dummy L1')).toBeTruthy()
    expect(screen.queryByText('Late L1')).toBeNull()
  })

  it('undo does not overwrite a manual edit made after fill', async () => {
    setBank(vi.fn(async (msg) => (msg.op === 'companionTitlePlans' ? JSON.stringify(dummyPlans()) : 'ok')))
    const onApplyTitles = vi.fn()
    const oldTitles = {
      listening: ['old1', 'old2', 'old3', 'old4'],
      reading: ['oldR1', 'oldR2', 'oldR3'],
    }
    const { rerender } = render(<TitlePlans titles={oldTitles} onApplyTitles={onApplyTitles} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '填入听读 7 项' }))
    expect(onApplyTitles).toHaveBeenCalledTimes(1)

    // Parent now echoes a manual edit to one filled title.
    rerender(
      <TitlePlans
        titles={{
          listening: ['Dummy L1', 'Manual L2', 'Dummy L3', 'Dummy L4'],
          reading: ['Dummy R1', 'Dummy R2', 'Dummy R3'],
        }}
        onApplyTitles={onApplyTitles}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '撤销填入' }))
    expect(screen.getByText(/未撤销填入/)).toBeTruthy()
    expect(onApplyTitles).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '撤销填入' })).toBeNull()
  })

  it('handles native rejection and null without crashing; fill stays absent', async () => {
    setBank(vi.fn(async () => { throw new Error('native down') }))
    render(<TitlePlans titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/原生题库加载失败/)).toBeTruthy())
    expect(screen.queryByRole('button', { name: '填入听读 7 项' })).toBeNull()
  })

  it('no native bank: prompt points to local JSON file', async () => {
    render(<TitlePlans titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/未检测到原生题库/)).toBeTruthy())
  })

  it('loads a valid local JSON file and rejects invalid and >128K files', async () => {
    const onApplyTitles = vi.fn()
    render(<TitlePlans titles={{ listening: ['o', 'o', 'o', 'o'], reading: ['o', 'o', 'o'] }} onApplyTitles={onApplyTitles} />)
    const input = screen.getByLabelText('选择本地 JSON 选题单文件')
    expect(input.getAttribute('accept')).toContain('.json')

    const bad = new File([JSON.stringify({ version: 9, sets: [] })], 'bad.json', { type: 'application/json' })
    fireEvent.change(input, { target: { files: [bad] } })
    await waitFor(() => expect(screen.getByText(/选题单数据无效/)).toBeTruthy())

    const goodFile = new File([JSON.stringify(dummyPlans())], 'plans.json', { type: 'application/json' })
    fireEvent.change(input, { target: { files: [goodFile] } })
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())

    const big = new File(['x'.repeat(128 * 1024 + 1)], 'big.json', { type: 'application/json' })
    fireEvent.change(input, { target: { files: [big] } })
    await waitFor(() => expect(screen.getByText(/超过 128K/)).toBeTruthy())
  })

  it('copy falls back to native then to selectable local text', async () => {
    navigator.clipboard.writeText = vi.fn(async () => { throw new Error('denied') })
    setBank(vi.fn(async (msg) => (msg.op === 'companionTitlePlans' ? JSON.stringify(dummyPlans()) : 'nope')))
    render(<TitlePlans titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    fireEvent.click(screen.getAllByRole('button', { name: '复制题名' })[0])
    await waitFor(() => expect(screen.getByLabelText('待复制题名（已选中）').value).toBe('Dummy L1'))
  })

  it('disabled prop disables fill', async () => {
    setBank(vi.fn(async () => JSON.stringify(dummyPlans())))
    render(<TitlePlans disabled titles={{ listening: ['', '', '', ''], reading: ['', '', ''] }} onApplyTitles={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    expect(screen.getByRole('button', { name: '填入听读 7 项' }).disabled).toBe(true)
  })
})

describe('TitlePlans in FullCompanion (synthetic only)', () => {
  it('fill replaces only L/R titles, preserves drafts/notes/writing/times, undo restores', async () => {
    cleanFull()
    setBank(vi.fn(async (msg) => (msg.op === 'companionTitlePlans' ? JSON.stringify(dummyPlans()) : 'ok')))
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'Old L1' } })
    fireEvent.change(screen.getByLabelText('写作 Task 1 草稿'), { target: { value: 'my draft one' } })
    fireEvent.change(screen.getByLabelText('全科笔记'), { target: { value: 'my notes' } })
    fireEvent.change(screen.getByLabelText('写作 Task 1 题目'), { target: { value: 'Keep writing title' } })
    const before = JSON.parse(localStorage.getItem(KEY) || '{}')

    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '填入听读 7 项' }))

    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Dummy L1')
    expect(screen.getByLabelText('听力 Part 4 题目').value).toBe('Dummy L4')
    expect(screen.getByLabelText('阅读 P1 题目').value).toBe('Dummy R1')
    expect(screen.getByLabelText('阅读 P3 题目').value).toBe('Dummy R3')
    expect(screen.getByLabelText('写作 Task 1 题目').value).toBe('Keep writing title')
    expect(screen.getByLabelText('写作 Task 1 草稿').value).toBe('my draft one')
    expect(screen.getByLabelText('全科笔记').value).toBe('my notes')
    const after = JSON.parse(localStorage.getItem(KEY))
    expect(after.timesMs).toEqual(before.timesMs)
    expect(after.status).toBe(before.status)
    expect(after.stageIndex).toBe(before.stageIndex)
    expect(after.writing).toBeUndefined()

    fireEvent.click(screen.getByRole('button', { name: '撤销填入' }))
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Old L1')
    expect(screen.getByLabelText('阅读 P1 题目').value).toBe('')
    expect(screen.getByLabelText('写作 Task 1 草稿').value).toBe('my draft one')
    view.unmount()
  })

  it('fill is disabled while running', async () => {
    cleanFull()
    setBank(vi.fn(async () => JSON.stringify(dummyPlans())))
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '开始全科' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '填入听读 7 项' }).disabled).toBe(true))
    view.unmount()
  })

  it('undo after a manual title edit preserves the manual edit', async () => {
    cleanFull()
    setBank(vi.fn(async (msg) => (msg.op === 'companionTitlePlans' ? JSON.stringify(dummyPlans()) : 'ok')))
    const view = render(<FullCompanion onExit={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '加载九分学长选题单' }))
    await waitFor(() => expect(screen.getByText(/共 2 组/)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '填入听读 7 项' }))
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('Dummy L1')

    fireEvent.change(screen.getByLabelText('听力 Part 1 题目'), { target: { value: 'My manual L1' } })
    fireEvent.click(screen.getByRole('button', { name: '撤销填入' }))
    expect(screen.getByLabelText('听力 Part 1 题目').value).toBe('My manual L1')
    expect(screen.getByLabelText('听力 Part 2 题目').value).toBe('Dummy L2')
    view.unmount()
  })

  it('bulk paste shows 应用听读7行 only at 7 lines and fills only L/R', () => {
    cleanFull()
    const view = render(<FullCompanion onExit={() => {}} />)
    const box = screen.getByLabelText('批量粘贴标题')
    fireEvent.change(box, { target: { value: 'A1\nA2\nA3' } })
    expect(screen.queryByRole('button', { name: '应用听读7行' })).toBeNull()
    fireEvent.change(box, {
      target: { value: 'Bulk L1\nBulk L2\nBulk L3\nBulk L4\nBulk R1\nBulk R2\nBulk R3' },
    })
    fireEvent.click(screen.getByRole('button', { name: '应用听读7行' }))
    expect(screen.getByLabelText('听力 Part 4 题目').value).toBe('Bulk L4')
    expect(screen.getByLabelText('阅读 P3 题目').value).toBe('Bulk R3')
    expect(screen.getByLabelText('写作 Task 1 题目').value).toBe('')
    expect(screen.getByLabelText('写作 Task 2 题目').value).toBe('')
    view.unmount()
  })
})
