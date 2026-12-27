// FullExamHome 隔离测试：conductor / ExamRunner / FullPaperImport / longSample
// 均为并行工位的兄弟文件，这里一律 mock，只验证本组件的 UI 契约。
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { loadSnapshotMock, windowEvents } = vi.hoisted(() => ({
  loadSnapshotMock: vi.fn(),
  windowEvents: [],
}))

vi.mock('./conductor.js', () => ({ loadSnapshot: loadSnapshotMock }))

vi.mock('./ExamRunner.jsx', () => ({
  default: function StubRunner({ exam, onBack }) {
    return (
      <div data-testid="stub-runner" data-exam-id={exam?.id ?? ''}>
        <button type="button" data-testid="stub-runner-back" onClick={onBack}>返回首页</button>
      </div>
    )
  },
}))

vi.mock('./FullPaperImport.jsx', () => ({
  default: function StubImport({ onSelect, resumeId }) {
    return (
      <div data-testid="stub-import" data-resume-id={resumeId ?? ''}>
        <button
          type="button"
          data-testid="stub-import-select"
          onClick={() => onSelect({ id: 'imported-exam-fixture', title: 'Imported paper' })}
        >
          选择导入卷
        </button>
      </div>
    )
  },
}))

vi.mock('./longSample.js', () => ({
  LONG_SAMPLE: {
    id: 'long-sample-fixture',
    title: '完整学术卷（原创合成 · fixture）',
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    listening: { totalQuestions: 40, parts: [{}, {}, {}, {}] },
    reading: { totalQuestions: 40, passages: [{}, {}, {}] },
    writing: { task1: {}, task2: {} },
  },
}))

vi.mock('../cambridge/c14t1Sample.js', () => ({
  C14_T1_SAMPLE_EXAM: {
    id: 'sample-c14-t1-template',
    title: 'Cambridge 14 · Test 1 结构样板（原创合成，非真题）',
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    listening: { totalQuestions: 40, parts: [{}, {}, {}, {}] },
    reading: { totalQuestions: 40, passages: [{}, {}, {}] },
    writing: { task1: {}, task2: {} },
  },
}))

import FullExamHome from './FullExamHome.jsx'
import { LISTENING_AUDIO_MANIFEST } from './audioManifest.js'

function renderHome() {
  return render(
    <MemoryRouter initialEntries={['/ielts/exam']}>
      <FullExamHome />
    </MemoryRouter>,
  )
}

function resetExamActive() {
  delete document.documentElement.dataset.examActive
  windowEvents.length = 0
}

afterEach(() => {
  cleanup()
  resetExamActive()
  loadSnapshotMock.mockReset()
})

describe('FullExamHome', () => {
  it('renders both lengths of the same original sample with honest disclaimer and no gating when snapshot is empty', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()

    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.getByTestId('fex-disclaimer').textContent).toContain('同一份 100% 原创合成样卷')
    expect(screen.getByTestId('fex-disclaimer').textContent).toContain('非剑桥官方真题')

    const fullCard = screen.getByTestId('fex-card-full')
    const quickCard = screen.getByTestId('fex-card-quick')
    expect(fullCard.textContent).toContain('完整学术卷')
    expect(fullCard.textContent).toContain('听力')
    expect(screen.getByRole('button', { name: '开始完整模考' })).toBeTruthy()
    expect(quickCard.textContent).toContain('快速体验卷')
    expect(screen.getByRole('button', { name: '开始快速体验' })).toBeTruthy()

    // 快速卷听力时长来自本地音频清单（约 7 分 49 秒录音 + 2 分钟誊写）。
    const audioSec = LISTENING_AUDIO_MANIFEST.parts.reduce((sum, p) => sum + p.durationSec, 0)
    const minutes = Math.floor(audioSec / 60)
    const seconds = Math.round(audioSec % 60)
    expect(quickCard.textContent).toContain(
      `录音 ${minutes} 分 ${String(seconds).padStart(2, '0')} 秒 · 誊写检查 2 分钟`,
    )
    expect(quickCard.textContent).toContain('同一份原创样卷的精简时长版本')

    // 导入槽位与旧版单科入口就位；空快照不拦截任何入口。
    expect(screen.getByTestId('stub-import')).toBeTruthy()
    const legacy = screen.getByTestId('fex-legacy-link')
    expect(legacy.getAttribute('href')).toBe('/ielts/cambridge')

    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('stub-runner')).toBeNull()
  })

  it('starts the full-length paper on primary click and restores chrome on safe back', () => {
    loadSnapshotMock.mockResolvedValue(null)
    const onEvent = event => windowEvents.push(event.detail?.active)
    window.addEventListener('ielts-exam-active', onEvent)

    renderHome()
    fireEvent.click(screen.getByTestId('fex-start-full'))

    const runner = screen.getByTestId('stub-runner')
    expect(runner.getAttribute('data-exam-id')).toBe('long-sample-fixture')
    expect(document.documentElement.dataset.examActive).toBe('true')
    expect(windowEvents.at(-1)).toBe(true)

    fireEvent.click(screen.getByTestId('stub-runner-back'))
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(document.documentElement.dataset.examActive).toBeUndefined()
    expect(windowEvents.at(-1)).toBe(false)

    window.removeEventListener('ielts-exam-active', onEvent)
  })

  it('starts the quick sample on secondary click', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()
    fireEvent.click(screen.getByTestId('fex-start-quick'))

    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('sample-c14-t1-template')
  })

  it('auto-resumes a running attempt whose id matches a known sample without wiping state', async () => {
    loadSnapshotMock.mockResolvedValue({
      attempts: [{ examId: 'sample-c14-t1-template', status: 'running', title: '快速体验卷' }],
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('stub-runner')).toBeTruthy())
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('sample-c14-t1-template')
    await waitFor(() => expect(document.documentElement.dataset.examActive).toBe('true'))
    // 绝不自动开另一张卷。
    expect(screen.queryByTestId('fex-start-full')).toBeNull()
  })

  it('asks FullPaperImport to resume an unknown running id and never falls back to another exam', async () => {
    loadSnapshotMock.mockResolvedValue({
      attempts: [{ examId: 'user-imported-c12-t3', status: 'running' }],
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('fex-recover')).toBeTruthy())
    expect(screen.getByTestId('fex-recover').textContent).toContain('user-imported-c12-t3')
    expect(screen.getByTestId('stub-import').getAttribute('data-resume-id')).toBe('user-imported-c12-t3')
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    // 不自动开考：主按钮仍在但未被触发，等待用户导入匹配卷。
    expect(screen.getByTestId('fex-start-full')).toBeTruthy()

    // 导入匹配套题后恢复运行，恢复提示随之撤销。
    fireEvent.click(screen.getByTestId('stub-import-select'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('imported-exam-fixture')
    expect(screen.queryByTestId('fex-recover')).toBeNull()
  })

  it('shows results on refresh for a finished snapshot of a known sample, and returning home does not re-loop', async () => {
    loadSnapshotMock.mockResolvedValue({
      version: 1,
      examId: 'long-sample-fixture',
      phase: 'finished',
      stageIndex: 2,
      data: { listening: {}, reading: {}, writing: {} },
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('stub-runner')).toBeTruthy())
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('long-sample-fixture')
    await waitFor(() => expect(document.documentElement.dataset.examActive).toBe('true'))

    // 返回选卷后回到首页，且不因快照仍为 finished 而再次自动挂载（防循环）；
    // 下一次开考由用户点击按钮触发，startExam 会清掉旧快照，允许干净开新卷。
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByTestId('stub-runner-back'))
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(loadSnapshotMock).toHaveBeenCalledTimes(1)
  })

  it('asks FullPaperImport to recover a finished imported paper after reload', async () => {
    loadSnapshotMock.mockResolvedValue({
      version: 1,
      examId: 'user-imported-c12-t3',
      phase: 'finished',
      stageIndex: 2,
      data: { listening: {}, reading: {}, writing: {} },
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('fex-recover')).toBeTruthy())
    expect(screen.getByTestId('fex-recover').textContent).toContain('user-imported-c12-t3')
    expect(screen.getByTestId('stub-import').getAttribute('data-resume-id')).toBe('user-imported-c12-t3')
    expect(screen.queryByTestId('stub-runner')).toBeNull()
  })

  it('auto-resumes from the real conductor snapshot shape (version 1, phase running)', async () => {
    loadSnapshotMock.mockResolvedValue({
      version: 1,
      examId: 'long-sample-fixture',
      phase: 'running',
      stageIndex: 1,
      data: { listening: {}, reading: {}, writing: {} },
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('stub-runner')).toBeTruthy())
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('long-sample-fixture')
    await waitFor(() => expect(document.documentElement.dataset.examActive).toBe('true'))
  })

  it('keeps the home usable when loadSnapshot rejects', async () => {
    loadSnapshotMock.mockRejectedValue(new Error('conductor unavailable'))
    renderHome()

    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.getByRole('button', { name: '开始完整模考' })).toBeTruthy()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
  })

  it('cleans up examActive signal when unmounted mid-exam', () => {
    loadSnapshotMock.mockResolvedValue(null)
    const onEvent = event => windowEvents.push(event.detail?.active)
    window.addEventListener('ielts-exam-active', onEvent)

    const { unmount } = renderHome()
    fireEvent.click(screen.getByTestId('fex-start-full'))
    expect(document.documentElement.dataset.examActive).toBe('true')

    unmount()
    expect(document.documentElement.dataset.examActive).toBeUndefined()
    expect(windowEvents.at(-1)).toBe(false)

    window.removeEventListener('ielts-exam-active', onEvent)
  })
})
