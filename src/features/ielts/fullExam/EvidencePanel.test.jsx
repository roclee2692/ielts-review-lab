// EvidencePanel 聚焦测试（教学协议 v2 · 学习证据复盘）。
// 全部为原创合成内容，不使用 exam/sample.js，不依赖真实考试材料。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import EvidencePanel, {
  attemptRefOf,
  buildEvidence,
  evidenceStorageKey,
  EVIDENCE_SCHEMA,
  MICRO_RETRY_MAX_MS,
  PROTOCOL_VERSION,
} from './EvidencePanel.jsx'

// —— 合成小卷：听力 1 题（答对）、阅读 2 题（未答 / 答错）、写作 1 篇 ——
const EXAM = {
  id: 'synthetic-evidence-exam',
  examModule: 'Academic',
  title: 'Synthetic Evidence Exam',
  listening: {
    parts: [
      {
        part: 1,
        title: 'Synthetic Listening Part One',
        transcript: 'Speaker: synthetic listening line one.',
        cueTimestamps: [{ q: 3, quote: 'synthetic cue quote three' }],
        questions: [
          {
            id: 'lq3',
            number: 3,
            type: 'mcq',
            prompt: 'Synthetic listening prompt?',
            options: ['A. one', 'B. two', 'C. three'],
            instruction: 'Choose ONE letter A-C',
            key: 'B',
            explanation: 'Synthetic listening explanation',
          },
        ],
      },
    ],
  },
  reading: {
    passages: [
      {
        part: 1,
        title: 'Synthetic Passage One',
        passage: 'A   Synthetic paragraph alpha body text.\n\nB   Synthetic paragraph beta body text.',
        questions: [
          {
            id: 'rq1',
            number: 1,
            type: 'gap',
            prompt: 'Synthetic gap prompt ______.',
            instruction: 'ONE WORD ONLY',
            key: 'alphakey',
            paragraph: 'A',
            quote: 'Synthetic paragraph alpha body text',
            explanation: 'Synthetic reading explanation',
          },
          {
            id: 'rq2',
            number: 2,
            type: 'tfng',
            prompt: 'Synthetic tfng prompt.',
            instruction: 'TRUE, FALSE, or NOT GIVEN',
            key: 'TRUE',
            paragraph: 'B',
            quote: '',
            explanation: '',
          },
        ],
      },
    ],
  },
  writing: {
    task1: { id: 'wq1', taskNumber: 1, minWords: 150, title: 'Writing Task 1' },
  },
}

function makeState() {
  return {
    version: 1,
    examId: 'synthetic-evidence-exam',
    phase: 'finished',
    submittedAt: 1_700_000_000_000,
    data: {
      listening: { answers: { lq3: 'B' }, flags: {}, index: 0, notes: '' },
      reading: { answers: { rq1: '', rq2: 'FALSE' }, flags: {}, index: 0, notes: '' },
      writing: { answers: { wq1: 'one two three' }, flags: {}, index: 0, notes: '' },
    },
    results: {
      listening: { total: 1, correct: 1, items: [] },
      reading: { total: 2, correct: 0, items: [] },
      writing: [
        { id: 'wq1', taskNumber: 1, title: 'Writing Task 1', prompt: '', text: '', words: 3, minWords: 150, met: false },
      ],
      stageSeconds: { listening: 600, reading: 1200, writing: 1500 },
      expired: { listening: false, reading: false, writing: false },
    },
  }
}

const renderPanel = (state = makeState()) => render(<EvidencePanel state={state} exam={EXAM} />)

const expand = testId => fireEvent.click(screen.getByTestId(testId))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.localStorage.clear()
})

describe('exam/EvidencePanel · 紧凑可展开复盘', () => {
  it('交卷后渲染紧凑总览，未展开时不显示题干', () => {
    renderPanel()
    expect(screen.getByText(/听力 1\/1 · 阅读 0\/2/)).toBeTruthy()
    expect(screen.queryByText('Synthetic gap prompt ______.')).toBeNull()
    expect(screen.getByTestId('evidence-row-reading:rq1').textContent).toContain('未答')
    expect(screen.getByTestId('evidence-row-listening:lq3').textContent).toContain('答对')
  })

  it('展开显示原题 + 真实原文语境 + 原答 + 正确答案键 + 讲解', () => {
    renderPanel()
    expand('evidence-row-reading:rq1')
    expect(screen.getByText('Synthetic gap prompt ______.')).toBeTruthy()
    expect(screen.getByText(/原文第 A 段：Synthetic paragraph alpha body text\./)).toBeTruthy()
    expect(screen.getByText(/原文定位引用：Synthetic paragraph alpha body text/)).toBeTruthy()
    expect(screen.getByTestId('response-reading:rq1').textContent).toContain('未作答（跳过）')
    expect(screen.getByText('正确答案键：alphakey')).toBeTruthy()
    expect(screen.getByText(/讲解\/证据：Synthetic reading explanation/)).toBeTruthy()
  })

  it('听力题回看使用真实 cue 引用', () => {
    renderPanel()
    expand('evidence-row-listening:lq3')
    expect(screen.getByText(/原文定位引用：synthetic cue quote three/)).toBeTruthy()
    expect(screen.getByTestId('response-listening:lq3').textContent).toContain('原答：B')
  })

  it('引用与讲解缺失时标注 uncertainty，不硬配证据', () => {
    renderPanel()
    expand('evidence-row-reading:rq2')
    expect(screen.getByTestId('evidence-missing').textContent).toMatch(/证据不完整.*uncertainty/)
  })

  it('写作只显示词数证据，无归因与微练', () => {
    renderPanel()
    expect(screen.getByText(/写作 Task 1 · 3\/150 词 · 未达最低词数/)).toBeTruthy()
    expect(screen.queryByTestId('retry-start-writing:wq1')).toBeNull()
  })

  it('未交卷（无 results）只给空态', () => {
    const state = makeState()
    delete state.results
    render(<EvidencePanel state={state} exam={EXAM} />)
    expect(screen.getByText(/交卷后才会邀请复盘/)).toBeTruthy()
  })
})

describe('exam/EvidencePanel · 本人归因（自愿、可编辑、可撤回）', () => {
  it('初始为可跳过的一次提问；跳过后保留未知且不作推断', () => {
    renderPanel()
    expand('evidence-row-reading:rq1')
    expect(screen.getByText(/当时你是怎么选的？/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '跳过' }))
    expect(screen.getByTestId('attribution-reading:rq1').textContent).toMatch(/未知 · 不作推断/)
    // 跳过 = 未知：匿名导出中不进入本人归因统计。
    expect(screen.getByTestId('evidence-json').textContent).toContain('"attributionConfirmed": 0')
  })

  it('确认后进入本人自述（来源标注），可撤回；撤回后不计入统计', () => {
    renderPanel()
    expand('evidence-row-reading:rq1')
    fireEvent.change(screen.getByLabelText('本人归因输入（Q1）'), { target: { value: '我以为原文说了来源' } })
    fireEvent.click(screen.getByTestId('confirm-attribution-reading:rq1'))
    expect(screen.getByTestId('attribution-reading:rq1').textContent).toContain('本人归因 · 已确认')
    expect(screen.getByTestId('attribution-reading:rq1').textContent).toContain('我以为原文说了来源')
    expect(screen.getByTestId('evidence-json').textContent).toContain('"attributionConfirmed": 1')
    expect(screen.getByTestId('evidence-json').textContent).toContain('"source": "self-report"')

    fireEvent.click(screen.getByRole('button', { name: '撤回归因' }))
    expect(screen.getByTestId('attribution-reading:rq1').textContent).toContain('已撤回')
    expect(screen.getByTestId('evidence-json').textContent).toContain('"attributionWithdrawn": 1')
    expect(screen.getByTestId('evidence-json').textContent).not.toContain('"source": "self-report"')
  })

  it('空文本点确认视为跳过，不产生自述', () => {
    renderPanel()
    expand('evidence-row-reading:rq1')
    fireEvent.click(screen.getByTestId('confirm-attribution-reading:rq1'))
    expect(screen.getByTestId('attribution-reading:rq1').textContent).toMatch(/未知 · 不作推断/)
  })
})

describe('exam/EvidencePanel · buildEvidence 纯函数（版本化最小匿名导出）', () => {
  it('输出协议版本、匿名引用与最小计数，两次调用结果一致（纯）', () => {
    const state = makeState()
    const a = buildEvidence(state, EXAM, {}, null, new Date(0))
    const b = buildEvidence(state, EXAM, {}, null, new Date(0))
    expect(a).toEqual(b)
    expect(a.schema).toBe(EVIDENCE_SCHEMA)
    expect(a.protocolVersion).toBe(PROTOCOL_VERSION)
    expect(a.attempt.ref).toBe(attemptRefOf(state))
    expect(a.counts).toMatchObject({ objectiveTotal: 3, answered: 2, correct: 1, incorrect: 1, unanswered: 1 })
    expect(a.events.every(event => event.hintLevel === 'none')).toBe(true)
  })

  it('不泄漏任何原文/题干/答案键/讲解/身份；归因只保留确认状态与来源', () => {
    const state = makeState()
    const evidence = buildEvidence(state, EXAM, {
      'reading:rq1': { confirmed: true, text: '我以为原文说了来源', revisions: 2 },
    })
    const json = JSON.stringify(evidence)
    // 原文 / 题干 / 答案键 / 原答 / 讲解 / 身份引用一律不出现。
    for (const secret of [
      'Synthetic', 'alphakey', 'FALSE', 'synthetic cue quote', 'explanation',
      'synthetic-evidence-exam', '我以为原文说了来源',
    ]) {
      expect(json).not.toContain(secret)
    }
    const confirmedEvent = evidence.events.find(event => event.attribution.status === 'confirmed')
    expect(confirmedEvent).toMatchObject({
      attribution: { status: 'confirmed', source: 'self-report', revisions: 2 },
      outcome: 'unanswered',
    })
  })

  it('微练事件记录有效时间与退出理由，退出理由只允许 timeout/user-exit', () => {
    const evidence = buildEvidence(makeState(), EXAM, {}, {
      sessions: [
        { questionRef: 'L-qx', stage: 'listening', effectiveMs: 12_345, exitReason: 'timeout' },
        { questionRef: 'R-qy', stage: 'reading', effectiveMs: 500, exitReason: 'user-exit' },
      ],
    })
    const retries = evidence.events.filter(event => event.observationType === 'micro-retry')
    expect(retries).toMatchObject([
      { exitReason: 'timeout', effectiveSeconds: 12 },
      { exitReason: 'user-exit', effectiveSeconds: 1 },
    ])
  })
})

describe('exam/EvidencePanel · 本地持久化（按唯一尝试分键 + 存储错误处理）', () => {
  it('确认与撤回状态按尝试键持久化，重挂载后仍保留', () => {
    const state = makeState()
    const { unmount } = renderPanel(state)
    expand('evidence-row-reading:rq1')
    fireEvent.change(screen.getByLabelText('本人归因输入（Q1）'), { target: { value: '点错了' } })
    fireEvent.click(screen.getByTestId('confirm-attribution-reading:rq1'))
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved.attributions['reading:rq1']).toMatchObject({ confirmed: true, text: '点错了' })
    expect(saved.microRetry.budgetMs).toBe(MICRO_RETRY_MAX_MS)
    unmount()

    renderPanel(state)
    expand('evidence-row-reading:rq1')
    expect(screen.getByTestId('attribution-reading:rq1').textContent).toContain('本人归因 · 已确认')
  })

  it('存储写入失败时重试并暴露错误横幅', () => {
    const failing = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => {},
    }
    vi.stubGlobal('localStorage', failing)
    renderPanel()
    expand('evidence-row-reading:rq1')
    fireEvent.change(screen.getByLabelText('本人归因输入（Q1）'), { target: { value: '点错了' } })
    fireEvent.click(screen.getByTestId('confirm-attribution-reading:rq1'))
    expect(screen.getByTestId('evidence-save-error').textContent).toContain('学习证据保存失败')
    expect(screen.getByTestId('evidence-save-error').textContent).toContain('QuotaExceededError')
  })
})

describe('exam/EvidencePanel · 一技一练（单层 · 300s 预算 · 原答不变）', () => {
  it('开始微练显示倒计时与草稿区；提前退出回原题，预算扣减并持久化，一技一次', () => {
    const state = makeState()
    const stateSnapshot = JSON.stringify(state)
    const { unmount } = renderPanel(state)
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    expect(screen.getByTestId('retry-session')).toBeTruthy()
    expect(screen.getByTestId('retry-countdown').textContent).toContain('300 秒')
    expect(screen.getByText('原答（不变）：B')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('微练草稿区（不改变已提交答案）'), { target: { value: 'scratch only' } })
    fireEvent.click(screen.getByTestId('retry-exit'))

    expect(screen.queryByTestId('retry-session')).toBeNull()
    expect(screen.getByTestId('response-listening:lq3').textContent).toContain('原答：B')
    expect(JSON.stringify(state)).toBe(stateSnapshot) // 组件不改动已提交答案
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved.microRetry.used['listening:lq3']).toBe(true)
    expect(saved.microRetry.budgetMs).toBeLessThanOrEqual(MICRO_RETRY_MAX_MS)
    expect(screen.getByRole('button', { name: '已用微练（一技一练）' }).disabled).toBe(true)
    unmount()

    // 刷新/重试共用同一尝试的预算与使用记录。
    renderPanel(state)
    expand('evidence-row-listening:lq3')
    expect(screen.getByRole('button', { name: '已用微练（一技一练）' }).disabled).toBe(true)
  })

  it('到限（300s）自动恢复原题，退出理由 timeout 入证据，零预算直接返回', () => {
    vi.useFakeTimers()
    const state = makeState()
    renderPanel(state)
    expand('evidence-row-reading:rq1')
    fireEvent.click(screen.getByTestId('retry-start-reading:rq1'))
    act(() => { vi.advanceTimersByTime(MICRO_RETRY_MAX_MS + 1_000) })

    expect(screen.queryByTestId('retry-session')).toBeNull()
    expect(screen.getByTestId('evidence-json').textContent).toMatch(/"exitReason":\s*"timeout"/)
    // 练过的题一技一次；其余题零预算直接返回，均不可再开。
    expect(screen.getByRole('button', { name: '已用微练（一技一练）' }).disabled).toBe(true)
    expand('evidence-row-reading:rq2')
    expect(screen.getAllByRole('button', { name: '零预算，直接返回' }).every(button => button.disabled)).toBe(true)
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved.microRetry.budgetMs).toBe(0)
  })

  it('微练进行中不允许嵌套开第二个微练', () => {
    renderPanel()
    expand('evidence-row-reading:rq1')
    expand('evidence-row-reading:rq2')
    fireEvent.click(screen.getByTestId('retry-start-reading:rq1'))
    expect(screen.getAllByTestId(/retry-start-/).every(button => button.disabled)).toBe(true)
    expect(screen.getAllByTestId('retry-session')).toHaveLength(1)
  })
})

describe('exam/EvidencePanel · 匿名导出 UI（仅预览/复制，无网络）', () => {
  it('预览为版本化 JSON；剪贴板不可用时给出手动复制回退', async () => {
    renderPanel()
    const preview = screen.getByTestId('evidence-json').textContent
    expect(JSON.parse(preview).schema).toBe(EVIDENCE_SCHEMA)
    fireEvent.click(screen.getByTestId('copy-evidence'))
    expect(await screen.findByTestId('copy-state').then(el => el.textContent)).toMatch(/复制失败/)
  })
})

describe('exam/EvidencePanel · 争议隔离（R3）', () => {
  it('隔离争议按钮可见可达；隔离后本题退出训练、原始成绩标注不可修改', () => {
    renderPanel()
    expand('evidence-row-reading:rq1')
    const toggle = screen.getByTestId('dispute-toggle-reading:rq1')
    expect(toggle.textContent).toBe('隔离争议')
    fireEvent.click(toggle)
    expect(screen.getByTestId('dispute-toggle-reading:rq1').textContent).toBe('撤销隔离')
    expect(screen.getByTestId('dispute-toggle-reading:rq1').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('dispute-note-reading:rq1').textContent).toContain('退出训练')
    const start = screen.getByTestId('retry-start-reading:rq1')
    expect(start.textContent).toBe('已隔离争议，不进入训练')
    expect(start.disabled).toBe(true)
    expect(screen.getByTestId('raw-score-immutable').textContent).toMatch(/原始成绩（不可修改）/)
    const evidence = JSON.parse(screen.getByTestId('evidence-json').textContent)
    expect(evidence.counts.disputeQuarantined).toBe(1)
    expect(evidence.counts.excludedFromTraining).toBe(1)
    expect(evidence.events.find(event => event.dispute === 'quarantined').excludedFromTraining).toBe(true)
  })

  it('隔离立即中止进行中的微练（dispute-exit 落盘恰好一次，预算扣减）', () => {
    renderPanel()
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    expect(screen.getByTestId('retry-session')).toBeTruthy()
    // 直接 toggle 路径：记一次 dispute-exit，不落 user-exit。
    fireEvent.click(screen.getByTestId('dispute-toggle-listening:lq3'))
    expect(screen.queryByTestId('retry-session')).toBeNull()
    const state = makeState()
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved.microRetry.sessions).toHaveLength(1)
    expect(saved.microRetry.sessions[0].exitReason).toBe('dispute-exit')
    expect(saved.microRetry.budgetMs).toBeLessThan(MICRO_RETRY_MAX_MS)
    expect(saved.disputes['listening:lq3'].quarantined).toBe(true)
    // 争议按钮路径（exitWithDispute）同样只落一次 dispute-exit，不叠加 user-exit。
    expand('evidence-row-reading:rq2')
    fireEvent.click(screen.getByTestId('retry-start-reading:rq2'))
    fireEvent.click(screen.getByTestId('retry-dispute-exit'))
    const saved2 = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved2.microRetry.sessions.filter(session => session.exitReason === 'dispute-exit')).toHaveLength(2)
    expect(saved2.microRetry.sessions.filter(session => session.exitReason === 'user-exit')).toHaveLength(0)
  })

  it('撤销隔离恢复可选性，状态持久化；争议不携带文本进导出', () => {
    const state = makeState()
    const { unmount } = renderPanel(state)
    expand('evidence-row-reading:rq2')
    fireEvent.click(screen.getByTestId('dispute-toggle-reading:rq2'))
    fireEvent.click(screen.getByTestId('dispute-toggle-reading:rq2')) // 撤销隔离
    expect(screen.getByTestId('dispute-toggle-reading:rq2').textContent).toBe('隔离争议')
    unmount()
    renderPanel(state)
    expand('evidence-row-reading:rq2')
    expect(screen.getByTestId('dispute-toggle-reading:rq2').textContent).toBe('隔离争议') // 撤销后未隔离
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved.disputes['reading:rq2']).toMatchObject({ quarantined: false, restored: true })
    const json = JSON.parse(screen.getByTestId('evidence-json').textContent)
    expect(json.counts.disputeRestored).toBe(1)
    expect(json.events.every(event => !('disputeText' in event))).toBe(true)
  })
})

describe('exam/EvidencePanel · 快照回原题与独立窗口（R3）', () => {
  it('回原题：原行展开、焦点回到原题行、原答不变', () => {
    const state = makeState()
    const stateSnapshot = JSON.stringify(state)
    renderPanel(state)
    expand('evidence-row-reading:rq1')
    fireEvent.click(screen.getByTestId('retry-start-reading:rq1'))
    expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true')
    fireEvent.click(screen.getByTestId('retry-exit'))
    const row = screen.getByTestId('evidence-row-reading:rq1')
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(row)
    expect(JSON.stringify(state)).toBe(stateSnapshot) // 原答/原题从未被改动
    expect(screen.getByTestId('response-reading:rq1').textContent).toContain('未作答')
  })

  it('Esc 关闭独立窗口，退出理由 user-exit；原答保持不变', () => {
    renderPanel()
    expand('evidence-row-reading:rq2')
    fireEvent.click(screen.getByTestId('retry-start-reading:rq2'))
    fireEvent.keyDown(screen.getByTestId('retry-overlay'), { key: 'Escape' })
    expect(screen.queryByTestId('retry-session')).toBeNull()
    const evidence = JSON.parse(screen.getByTestId('evidence-json').textContent)
    expect(evidence.events.filter(event => event.observationType === 'micro-retry')[0].exitReason).toBe('user-exit')
  })

  it('微练窗口原答取快照 originalAnswer，不随 props 上的后来修改变化', () => {
    const state = makeState()
    const { rerender } = renderPanel(state)
    expand('evidence-row-reading:rq1')
    fireEvent.click(screen.getByTestId('retry-start-reading:rq1'))
    expect(screen.getByTestId('retry-session').textContent).toContain('原答（不变）：未作答')
    // 同一尝试内该题后来有了答案：overlay 仍显示开始微练时的快照原答。
    const modified = makeState()
    modified.data.reading.answers.rq1 = 'alphakey'
    rerender(<EvidencePanel state={modified} exam={EXAM} />)
    expect(screen.getByTestId('retry-session').textContent).toContain('原答（不变）：未作答')
    fireEvent.click(screen.getByTestId('retry-exit'))
  })
})

describe('exam/EvidencePanel · 刷新/关闭不重发预算（R3）', () => {
  it('微练中途刷新：开始已落盘，恢复时扣减预算并记一次，不重发 5 分钟', () => {
    const state = makeState()
    const { unmount } = renderPanel(state)
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    // 模拟刷新：不点退出直接卸载（active 会话已在开始时落盘）。
    unmount()
    const before = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(before.microRetry.active.itemId).toBe('listening:lq3')

    renderPanel(state) // 刷新后重挂载
    expect(screen.queryByTestId('retry-session')).toBeNull()
    const after = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(after.microRetry.active).toBeNull()
    expect(after.microRetry.used['listening:lq3']).toBe(true)
    expect(after.microRetry.budgetMs).toBeLessThanOrEqual(MICRO_RETRY_MAX_MS)
    expect(after.microRetry.sessions).toHaveLength(1)
    // 恢复定位：原行展开且不可再开。
    expect(screen.getByTestId('evidence-row-listening:lq3').getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: '已用微练（一技一练）' }).disabled).toBe(true)
    // 崩溃/刷新恢复是非自愿退出：记 interrupted，不是 user-exit，也不重发预算。
    expect(after.microRetry.sessions[0].exitReason).toBe('interrupted')
  })

  it('刷新恢复：预算已耗尽记 timeout，否则记 interrupted；均只落一次终态', () => {
    const state = makeState()
    const key = evidenceStorageKey(state)
    // 预算耗尽：active 已流逝满 totalMs → timeout。
    const totalMs = MICRO_RETRY_MAX_MS
    const startedAt = Date.now() - totalMs - 500
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      attributions: {},
      microRetry: {
        budgetMs: totalMs,
        used: {},
        sessions: [],
        active: {
          itemId: 'reading:rq1', questionRef: 'R-q1', stage: 'reading',
          startedAt, totalMs,
          snapshot: { focusId: '', originalAnswer: '' },
        },
      },
      disputes: {},
    }))
    renderPanel(state)
    let saved = JSON.parse(window.localStorage.getItem(key))
    expect(saved.microRetry.sessions).toHaveLength(1)
    expect(saved.microRetry.sessions[0].exitReason).toBe('timeout')
    expect(saved.microRetry.budgetMs).toBe(0)

    // 未耗尽：只流逝一部分 → interrupted，且不重发 5 分钟预算。
    window.localStorage.clear()
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      attributions: {},
      microRetry: {
        budgetMs: totalMs,
        used: {},
        sessions: [],
        active: {
          itemId: 'reading:rq2', questionRef: 'R-q2', stage: 'reading',
          startedAt: Date.now() - 30_000, totalMs,
          snapshot: { focusId: '', originalAnswer: 'FALSE' },
        },
      },
      disputes: {},
    }))
    renderPanel(state)
    saved = JSON.parse(window.localStorage.getItem(key))
    expect(saved.microRetry.sessions).toHaveLength(1)
    expect(saved.microRetry.sessions[0].exitReason).toBe('interrupted')
    expect(saved.microRetry.budgetMs).toBeLessThanOrEqual(totalMs - 30_000)
    expect(saved.microRetry.budgetMs).toBeGreaterThanOrEqual(totalMs - 31_000)
    expect(saved.microRetry.budgetMs).toBeLessThan(totalMs)
  })

  it('刷新恢复后原行展开、不可再开、非自愿退出不弹窗', () => {
    const state = makeState()
    const key = evidenceStorageKey(state)
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      attributions: {},
      microRetry: {
        budgetMs: MICRO_RETRY_MAX_MS,
        used: {},
        sessions: [],
        active: {
          itemId: 'listening:lq3', questionRef: 'L-q3', stage: 'listening',
          startedAt: Date.now() - 10_000, totalMs: MICRO_RETRY_MAX_MS,
          snapshot: { focusId: '', originalAnswer: 'B' },
        },
      },
      disputes: {},
    }))
    renderPanel(state)
    expect(screen.queryByTestId('retry-session')).toBeNull()
    expect(screen.getByTestId('evidence-row-listening:lq3').getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: '已用微练（一技一练）' }).disabled).toBe(true)
    const saved = JSON.parse(window.localStorage.getItem(key))
    expect(saved.microRetry.used['listening:lq3']).toBe(true)
  })

  it('刷新后材料变化：仅恢复定位，不回填旧快照上下文', () => {
    const state = makeState()
    const key = evidenceStorageKey(state)
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      attributions: {},
      microRetry: {
        budgetMs: MICRO_RETRY_MAX_MS - 1000,
        used: {},
        sessions: [],
        active: {
          itemId: 'reading:rq1',
          questionRef: 'R-q1',
          stage: 'reading',
          startedAt: Date.now() - 1000,
          totalMs: 300_000,
          snapshot: { materialRef: 'stale-material', prompt: 'old' },
        },
      },
      disputes: {},
    }))
    renderPanel(state)
    expect(screen.getByTestId('restore-notice').textContent).toContain('材料已变化')
    expect(screen.getByTestId('evidence-row-reading:rq1').getAttribute('aria-expanded')).toBe('true')
  })

  it('零预算：直接返回，不可开练', () => {
    const state = makeState()
    window.localStorage.setItem(evidenceStorageKey(state), JSON.stringify({
      version: 1,
      attributions: {},
      microRetry: { budgetMs: 0, used: {}, sessions: [] },
      disputes: {},
    }))
    renderPanel(state)
    expand('evidence-row-reading:rq1')
    const buttons = screen.getAllByRole('button', { name: '零预算，直接返回' })
    expect(buttons.length).toBeGreaterThan(0)
    expect(buttons.every(button => button.disabled)).toBe(true)
    expect(screen.getByText('微练预算已用完，直接返回原题。')).toBeTruthy()
  })
})

describe('exam/EvidencePanel · 显式退出终态（R4）', () => {
  it('buildEvidence：隔离题只计入 quarantined/excluded，不进入活跃个人统计（事件保留原始观察）', () => {
    const evidence = buildEvidence(makeState(), EXAM, {
      'listening:lq3': { confirmed: true, text: '自述', revisions: 1 },
    }, null, new Date(0), { 'listening:lq3': { quarantined: true, restored: false } })
    expect(evidence.counts).toMatchObject({
      objectiveTotal: 2,
      answered: 1, // 原本 2（lq3 已答），隔离后不计
      correct: 0, // lq3 答对，隔离后不计
      incorrect: 1,
      unanswered: 1,
      attributionConfirmed: 0, // 隔离题的自述不进归因统计
      disputeQuarantined: 1,
      excludedFromTraining: 1,
    })
    // 原始事件保留（原始成绩只读，导出事件不失真）。
    expect(evidence.events.filter(event => event.observationType === 'objective-response')).toHaveLength(3)
  })

  it('buildEvidence：终态退出理由逐字保留，未知理由回退 user-exit（兼容旧记录）', () => {
    const evidence = buildEvidence(makeState(), EXAM, {}, {
      sessions: [
        { questionRef: 'L-q1', stage: 'listening', effectiveMs: 1000, exitReason: 'submitted' },
        { questionRef: 'L-q2', stage: 'listening', effectiveMs: 1000, exitReason: 'completed' },
        { questionRef: 'L-q3', stage: 'listening', effectiveMs: 1000, exitReason: 'unknown-skip' },
        { questionRef: 'L-q4', stage: 'listening', effectiveMs: 1000, exitReason: 'dispute-exit' },
        { questionRef: 'L-q5', stage: 'listening', effectiveMs: 1000, exitReason: 'mystery' },
        { questionRef: 'L-q6', stage: 'listening', effectiveMs: 1000, exitReason: 'timeout' },
      ],
    })
    expect(
      evidence.events.filter(event => event.observationType === 'micro-retry').map(event => event.exitReason),
    ).toEqual(['submitted', 'completed', 'unknown-skip', 'dispute-exit', 'user-exit', 'timeout'])
  })

  it('独立窗口显示原题题干与选项（单焦点）', () => {
    renderPanel()
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    expect(screen.getByTestId('retry-original-prompt').textContent).toBe('Synthetic listening prompt?')
    expect(screen.getByRole('dialog').textContent).toContain('A. one')
    expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true')
  })

  it('自愿一次作答：提交即结束（submitted 终态），不判分、不改原答、不可再开', () => {
    const state = makeState()
    const stateSnapshot = JSON.stringify(state)
    renderPanel(state)
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    fireEvent.change(screen.getByTestId('retry-answer-input'), { target: { value: 'C' } })
    fireEvent.click(screen.getByTestId('retry-submit'))
    expect(screen.queryByTestId('retry-session')).toBeNull()
    expect(screen.getByTestId('response-listening:lq3').textContent).toContain('原答：B')
    expect(JSON.stringify(state)).toBe(stateSnapshot)
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved.microRetry.sessions).toHaveLength(1)
    expect(saved.microRetry.sessions[0].exitReason).toBe('submitted')
    const evidence = JSON.parse(screen.getByTestId('evidence-json').textContent)
    const retryEvent = evidence.events.find(event => event.observationType === 'micro-retry')
    expect(retryEvent.exitReason).toBe('submitted')
    expect(retryEvent.outcome).toBeNull() // 自由作答不判分，不标 graded success
    // 原行本就处于展开态（退出即回原题），直接核验不可再开。
    expect(screen.getByTestId('evidence-row-listening:lq3').getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: '已用微练（一技一练）' }).disabled).toBe(true)
  })

  it('已完成 / 不确定·跳过：显式终态一次结束，理由逐字入证据', () => {
    const state = makeState()
    renderPanel(state)
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    fireEvent.click(screen.getByTestId('retry-complete'))
    expect(JSON.parse(window.localStorage.getItem(evidenceStorageKey(state))).microRetry.sessions[0].exitReason).toBe('completed')

    expand('evidence-row-reading:rq2')
    fireEvent.click(screen.getByTestId('retry-start-reading:rq2'))
    fireEvent.click(screen.getByTestId('retry-unknown'))
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(state)))
    expect(saved.microRetry.sessions).toHaveLength(2)
    expect(saved.microRetry.sessions[1].exitReason).toBe('unknown-skip')
    expect(screen.queryByTestId('retry-session')).toBeNull()
  })

  it('隔离争议并退出：dispute-exit 终态只落盘一次，本题同时进入隔离', () => {
    renderPanel()
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    fireEvent.click(screen.getByTestId('retry-dispute-exit'))
    expect(screen.queryByTestId('retry-session')).toBeNull()
    const saved = JSON.parse(window.localStorage.getItem(evidenceStorageKey(makeState())))
    expect(saved.microRetry.sessions).toHaveLength(1) // 无 user-exit 双写
    expect(saved.microRetry.sessions[0].exitReason).toBe('dispute-exit')
    expect(saved.disputes['listening:lq3'].quarantined).toBe(true)
    expect(screen.getByTestId('dispute-toggle-listening:lq3').textContent).toBe('撤销隔离')
  })

  it('焦点圈定：Tab 在独立窗口内循环，不落到背景页面', () => {
    renderPanel()
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    const last = screen.getByTestId('retry-exit')
    last.focus()
    fireEvent.keyDown(screen.getByTestId('retry-overlay'), { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByLabelText('微练草稿区（不改变已提交答案）'))
    fireEvent.keyDown(screen.getByTestId('retry-overlay'), { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('快照保存失败如实提示，不谎报已保存', () => {
    const failing = {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => {},
    }
    vi.stubGlobal('localStorage', failing)
    renderPanel()
    expand('evidence-row-listening:lq3')
    fireEvent.click(screen.getByTestId('retry-start-listening:lq3'))
    const notice = screen.getByTestId('retry-save-error')
    expect(notice.textContent).toContain('保存失败')
    expect(notice.textContent).toContain('QuotaExceededError')
    expect(screen.getByTestId('retry-session').textContent).not.toContain('已保存')
  })

  it('旧版本快照无 materialRef：退回题干/答案键/引用比对，材料变化仍仅定位', () => {
    const state = makeState()
    const key = evidenceStorageKey(state)
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      attributions: {},
      microRetry: {
        budgetMs: MICRO_RETRY_MAX_MS,
        used: {},
        sessions: [],
        active: {
          itemId: 'reading:rq1',
          questionRef: 'R-q1',
          stage: 'reading',
          startedAt: Date.now() - 500,
          totalMs: 300_000,
          snapshot: { prompt: '旧版题干', key: 'alphakey', quote: 'Synthetic paragraph alpha body text' },
        },
      },
      disputes: {},
    }))
    renderPanel(state)
    expect(screen.getByTestId('restore-notice').textContent).toContain('材料已变化')
    expect(screen.getByTestId('evidence-row-reading:rq1').getAttribute('aria-expanded')).toBe('true')
  })
})
