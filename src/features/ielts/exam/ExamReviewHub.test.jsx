import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { IeltsProvider } from '../context/IeltsContext.jsx'
import { readingFields } from '../domain/bulkReview.js'
import { MISTAKE_KEYS } from '../../../services/storage/MistakesStore.js'
import { createExamSnapshot } from './examRecord.js'
import ExamReviewHub from './ExamReviewHub.jsx'

function buildSampleSnapshot(overrides = {}) {
  const items = Array.from({ length: 40 }, (_, i) => {
    const num = String(i + 1)
    const sectionIndex = i < 13 ? 0 : i < 26 ? 1 : 2
    const isBlank = i === 39
    const isWrong = i >= 32
    return {
      id: `q${num}`,
      number: num,
      subject: 'reading',
      sectionIndex,
      type: i % 2 === 0 ? 'tfng' : 'gap',
      prompt: `Sample question ${num}`,
      userAnswer: isBlank ? '' : (isWrong ? 'FALSE' : 'TRUE'),
      acceptedAnswers: ['TRUE'],
      correct: !isWrong,
      unanswered: isBlank,
      editCount: i === 33 ? 2 : 1,
      changedRightToWrong: i === 33,
      changedWrongToRight: i === 5,
      flagged: i === 33 || i === 34,
      answeredInLast5Min: i >= 37,
      errorTag: isBlank ? 'EMPTY' : (isWrong ? 'MISMATCH' : null),
    }
  })

  return createExamSnapshot({
    attemptId: 'hub-attempt-01',
    examId: 'c19-t1-r',
    source: 'Cambridge 19 Test 1',
    tier: 'S',
    qualityStatus: 'verified',
    setCode: 'C19T1',
    title: '剑 19 Test 1 阅读模考',
    subject: 'reading',
    environment: 'native',
    mode: 'strict',
    durationMs: 3_600_000,
    totalElapsedMs: 3_480_000,
    sectionTimings: [
      { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_020_000, correct: 13, total: 13 },
      { index: 1, subject: 'reading', label: 'Passage 2', elapsedMs: 1_160_000, correct: 13, total: 13 },
      { index: 2, subject: 'reading', label: 'Passage 3', elapsedMs: 1_300_000, correct: 6, total: 14 },
    ],
    items,
    difficultyMarks: [{ section: 3, question: 34, atElapsedMs: 3_120_000, note: '段意匹配犹豫太久' }],
    pauseCount: 1,
    totalPausedMs: 60_000,
    interrupted: true,
    reflection: '第三篇时间分配失衡',
    ...overrides,
  })
}

function buildValidReadingReviewMarkdown() {
  const fields = {
    题目来源: 'C19 Test 1 Passage 3 首做',
    题型: '判断题',
    结果状态: '确认失分',
    依据状态: '明确事实',
    失分数: '1',
    用时: '—',
    问题: '把原文局部条件当成全体结论',
    弱点: '范围词核查不严',
    失分点: '改选翻车',
    我的答案: 'FALSE',
    重做答案: '—',
    正确答案: 'TRUE',
    主错因: '限定条件遗漏',
    次错因: '—',
    题干关键点: '核心限定词核对',
    原文关键证据: 'The study confirmed the primary hypothesis.',
    同义替换: 'confirmed ↔ verified',
    具体原因: '最后五分钟匆忙修改了原本正确的选项。',
    我的反思: '第三篇时间分配失衡',
    独立诊断: '改选缺少新证据支撑。',
    重复模式: '—',
    关联案例: '—',
    验证状态: '首次发现',
    下次行动: '改选判断题前必须重新划出原文冲突词。',
  }
  return [
    '```markdown',
    '# 阅读复盘｜C19 Test 1 阅读模考',
    '## Q34',
    ...readingFields.map(k => `- ${k}：${fields[k]}`),
    '- 错词：hypothesis｜hypothetis｜假设',
    '```',
  ].join('\n')
}

function renderHub(props) {
  return render(
    <MemoryRouter initialEntries={['/ielts/exam']}>
      <IeltsProvider>
        <ExamReviewHub {...props} />
      </IeltsProvider>
    </MemoryRouter>,
  )
}

describe('ExamReviewHub', () => {
  let fetchSpy

  beforeEach(() => {
    localStorage.clear()
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('ExamReviewHub must never auto-send network requests')
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  test('renders score card, badges, interrupted notice, behavioral analytics table, edit flips, and zero network calls', () => {
    const snapshot = buildSampleSnapshot()
    const history = [
      createExamSnapshot({
        attemptId: 'h1', subject: 'reading', totalElapsedMs: 3_300_000,
        sectionTimings: [
          { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_000_000 },
          { index: 1, subject: 'reading', label: 'Passage 2', elapsedMs: 1_100_000 },
          { index: 2, subject: 'reading', label: 'Passage 3', elapsedMs: 1_200_000 },
        ],
        createdAt: 1000,
      }),
      createExamSnapshot({
        attemptId: 'h2', subject: 'reading', totalElapsedMs: 3_100_000,
        sectionTimings: [
          { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 900_000 },
          { index: 1, subject: 'reading', label: 'Passage 2', elapsedMs: 1_100_000 },
          { index: 2, subject: 'reading', label: 'Passage 3', elapsedMs: 1_100_000 },
        ],
        createdAt: 2000,
      }),
    ]

    renderHub({ snapshot, history })

    expect(screen.getByText('剑 19 Test 1 阅读模考')).toBeTruthy()
    expect(screen.getByText('32 / 40')).toBeTruthy()
    expect(screen.getByText('7.0')).toBeTruthy()
    expect(screen.getByText('估算，非官方成绩')).toBeTruthy()
    expect(screen.getByText(/分级 S · 已核验/)).toBeTruthy()
    expect(screen.getByText('严格模考')).toBeTruthy()
    expect(screen.getByText('本次考试过程存在中断')).toBeTruthy()
    expect(screen.getByText('段意匹配犹豫太久')).toBeTruthy()
    expect(screen.getByText('修改后由对变错')).toBeTruthy()
    expect(screen.getByText('修改后由错变对')).toBeTruthy()
    expect(screen.getByText('已对比最近 2 次同科历史记录。')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('supports copy preview, clipboard success/failure feedback, native webkit bridge, and reflection update', async () => {
    const snapshot = buildSampleSnapshot()
    const onUpdateReflection = vi.fn()
    const onAddToWeakPractice = vi.fn()
    const onRetake = vi.fn()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    renderHub({ snapshot, onUpdateReflection, onAddToWeakPractice, onRetake })

    // Verify exact preview matches prompt and reflects live reflection updates
    const reflectionInput = screen.getByLabelText('本次考试个人反思')
    fireEvent.change(reflectionInput, { target: { value: '最新反思：先做细节题再做主旨题' } })
    fireEvent.click(screen.getByRole('button', { name: '保存反思' }))
    expect(onUpdateReflection).toHaveBeenCalledWith('hub-attempt-01', '最新反思：先做细节题再做主旨题')

    const preview = screen.getByTestId('ai-prompt-preview')
    expect(preview.textContent).toContain('最新反思：先做细节题再做主旨题')
    expect(preview.textContent).toContain('14. 单一 Markdown 代码块输出')

    // Clipboard success path
    fireEvent.click(screen.getByRole('button', { name: '复制完整 AI 复盘' }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1)
    })
    expect(writeText.mock.calls[0][0]).toBe(preview.textContent)
    expect(screen.getByText(/已复制「完整 AI 复盘」/)).toBeTruthy()

    // Variant switch to wrong-only updates preview & copies wrong-only prompt
    fireEvent.click(screen.getByRole('button', { name: '复制错题' }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(2)
    })
    expect(writeText.mock.calls[1][0]).toContain('仅错题与疑难题复盘')

    // Clipboard failure path shows clear failure status
    writeText.mockRejectedValueOnce(new Error('Clipboard denied'))
    fireEvent.click(screen.getByRole('button', { name: '复制精简 AI 复盘' }))
    expect(await screen.findByText(/复制失败（精简 AI 复盘）/)).toBeTruthy()

    // Native WebKit bridge path takes precedence when available
    const postMessage = vi.fn().mockResolvedValue('ok')
    vi.stubGlobal('webkit', { messageHandlers: { bank: { postMessage } } })
    fireEvent.click(screen.getByRole('button', { name: '复制当前分段' }))
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ op: 'copyTitle' }))
    })
    expect(screen.getByText(/已复制「当前分段 AI 复盘」/)).toBeTruthy()

    // Weak practice and retake buttons
    fireEvent.click(screen.getByRole('button', { name: '加入专项复习' }))
    expect(onAddToWeakPractice).toHaveBeenCalledWith(expect.objectContaining({ attemptId: 'hub-attempt-01' }))
    fireEvent.click(screen.getByRole('button', { name: '重新训练' }))
    expect(onRetake).toHaveBeenCalledWith(snapshot)

    // Export Markdown and JSON buttons trigger local downloads without network calls
    const createObjectURL = vi.fn(() => 'blob:local-export')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    fireEvent.click(screen.getByRole('button', { name: '导出 Markdown' }))
    expect(screen.getByText('已导出 Markdown 复盘报告。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '导出 JSON' }))
    expect(screen.getByText('已导出脱敏 JSON 考试快照。')).toBeTruthy()
    expect(createObjectURL).toHaveBeenCalledTimes(2)
    expect(revokeObjectURL).toHaveBeenCalledTimes(2)
    expect(anchorClick).toHaveBeenCalledTimes(2)

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('imports AI Markdown through embedded BulkReview with dedup and triggers onImportReview', async () => {
    const snapshot = buildSampleSnapshot()
    const onImportReview = vi.fn()
    renderHub({ snapshot, onImportReview })

    const markdown = buildValidReadingReviewMarkdown()
    const pasteBox = screen.getByLabelText('粘贴 AI 复盘 Markdown')

    // First import succeeds
    fireEvent.change(pasteBox, { target: { value: markdown } })
    expect(screen.getByText(/新增 1 条 · 错拼 1 个/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '确认入库 · 1 条' }))

    await waitFor(() => {
      expect(onImportReview).toHaveBeenCalledWith(
        'hub-attempt-01',
        expect.objectContaining({ module: 'reading', count: 1, termCount: 1 }),
      )
    })
    const savedStore = JSON.parse(localStorage.getItem(MISTAKE_KEYS.unified))
    expect(savedStore.records).toHaveLength(1)
    expect(savedStore.records[0].metadata.attemptId).toBe('hub-attempt-01')

    // Re-pasting identical Markdown MUST skip as duplicate with zero double counting
    fireEvent.change(pasteBox, { target: { value: markdown } })
    expect(screen.getByText('已保存的 1 条将跳过。')).toBeTruthy()
    expect(screen.getByRole('button', { name: '确认入库 · 0 条' }).disabled).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('companion snapshot shows null-honest 未采集 labels and companion notice', () => {
    const companionSnap = createExamSnapshot({
      attemptId: 'comp-hub-1',
      title: '伴随计时阅读记录',
      subject: 'reading',
      environment: 'companion',
      mode: 'practice',
      sectionTimings: [{ index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 960_000, correct: 11, total: 13 }],
    })

    renderHub({ snapshot: companionSnap })
    expect(screen.getByText('伴随计时模式数据说明')).toBeTruthy()
    expect(screen.getAllByText('未采集').length).toBeGreaterThanOrEqual(3)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test('full-exam snapshot handles overlapping section indices across subjects cleanly', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    const fullSnap = createExamSnapshot({
      attemptId: 'full-hub-1',
      title: 'C19 全科模考',
      subject: 'full',
      environment: 'native',
      mode: 'strict',
      sectionTimings: [
        { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_000_000, correct: 10, total: 13 },
        { index: 0, subject: 'listening', label: 'Part 1', elapsedMs: 600_000, correct: 8, total: 10 },
      ],
      items: [
        { id: 'r1', number: '1', subject: 'reading', sectionIndex: 0, type: 'tfng', prompt: 'Reading P1 Q1', userAnswer: 'TRUE', acceptedAnswers: ['TRUE'], correct: true },
        { id: 'l1', number: '1', subject: 'listening', sectionIndex: 0, type: 'gap', prompt: 'Listening P1 Q1', userAnswer: 'libary', acceptedAnswers: ['library'], correct: false, errorTag: 'SPELLING' },
      ],
      writingTasks: [{ taskNumber: 1, prompt: 'Describe the chart.', text: 'The chart shows steady growth.', elapsedMs: 1_200_000 }],
    })

    renderHub({ snapshot: fullSnap })

    fireEvent.change(screen.getByLabelText('当前分段选择'), { target: { value: 'listening:0' } })
    fireEvent.click(screen.getByRole('button', { name: '复制当前分段' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('Listening P1 Q1')
    expect(writeText.mock.calls[0][0]).toContain('# 听力复盘｜')
    expect(writeText.mock.calls[0][0]).not.toContain('Reading P1 Q1')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
