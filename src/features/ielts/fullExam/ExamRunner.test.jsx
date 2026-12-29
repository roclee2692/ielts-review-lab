// ExamRunner 外壳的聚焦测试（使用真实兄弟组件：Listening/Reading/Writing/
// ListeningDeviceCheck/FullExamBar/audioManifest/scoring/EvidencePanel，覆盖真实接线）：
// - 音量默认 0.8（Number(null) 不再被当成 0 静音）；损坏值回落默认
// - startingRef 在回到预检后复位（第二次开考可用）
// - 严格模式听力音频未播完禁止提前结束；练习模式不受限
// - 结束本部分二次确认可取消、随阶段流转自动复位
// - 持久化过期先于任何子组件挂载结算：阅读结束 75 分钟后刷新直达成绩页；
//   听力检查期溢出同样按墙钟结算并标记 stageExpired
// - 练习模式暂停冻结听力检查期（存剩余值，恢复重设 reviewDeadline）
// - 交卷归档失败可见可重试；归档未成功绝不清掉本次记录（快照保留）
// - 跨标签页：另一窗口持有锁 → 只读等待遮罩，可返回选卷；持有者崩溃后自动/手动接管
// - FullExamBar（Mac 原生命令桥）只在考试进行阶段挂载
// - AI 复盘提示词：只做技能复盘、含真实题干、样卷解析非官方、「未知≠不会」；
//   剪贴板降级文本跨次运行不残留
import { describe, expect, test, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
vi.mock('./paperLibrary.js', () => ({
  // 模拟注册表精确身份：仅带 __fixtureBundled 标记的合成夹具对象可信（生产代码只调用 isBundledPaper）。
  isBundledPaper: exam => exam?.__fixtureBundled === true,
  getBundledPaper: () => null,
  BUNDLED_PAPERS: [],
  UNIT_PAPERS: [],
}))

import ExamRunner from './ExamRunner.jsx'
import { LISTENING_AUDIO_MANIFEST } from './audioManifest.js'
import { C14_T1_SAMPLE_EXAM as EXAM } from '../cambridge/c14t1Sample.js'
import {
  PAIRED_STAGES,
  startExam,
  advance,
  saveSnapshot,
  loadSnapshot,
  loadAttemptHistory,
  saveAttemptRecord,
  stageDurationMs,
  EXAM_HISTORY_KEY,
  EXAM_SNAPSHOT_KEY,
} from './conductor.js'

const MIN = 60 * 1000

const renderRunner = (onBack = vi.fn()) => {
  const utils = render(<ExamRunner exam={EXAM} onBack={onBack} />)
  return { ...utils, onBack }
}

const primeSnapshot = saveSnapshot

function makeRunningState({ strict = true, base = Date.now() } = {}) {
  return startExam({ exam: EXAM, strict, wallNow: () => base })
}

function makeFinishedState({ base = Date.now() - 120 * MIN } = {}) {
  let state = startExam({ exam: EXAM, strict: true, wallNow: () => base })
  state = advance(state, { fromStage: 'listening', wallNow: () => base + 5 * MIN })
  state = advance(state, { fromStage: 'reading', wallNow: () => base + 5 * MIN })
  return advance(state, { fromStage: 'writing', exam: EXAM, wallNow: () => base + 65 * MIN })
}

// 阅读阶段、阅读 deadline 已过 75 分钟（模拟交卷后休眠）。
function makeReadingExpiredState({ overflowMin = 75 } = {}) {
  const base = Date.now() - (65 + overflowMin) * MIN
  let state = startExam({ exam: EXAM, strict: true, wallNow: () => base })
  state = advance(state, { fromStage: 'listening', wallNow: () => base + 5 * MIN })
  return state // reading deadline = base + 65min = now - overflowMin*min
}

function makeListeningReviewState({ strict = true, deadlineOffsetMs } = {}) {
  const state = startExam({ exam: EXAM, strict, wallNow: () => Date.now() })
  return {
    ...state,
    data: {
      ...state.data,
      listening: {
        ...state.data.listening,
        audioDone: true,
        reviewDeadline: deadlineOffsetMs == null ? Date.now() + 2 * MIN : deadlineOffsetMs,
      },
    },
  }
}

// 真实试音流程：jsdom 不触发 audio 的 playing 事件，测试里手工派发。
function completeDeviceCheck() {
  const audio = document.querySelector('.cxl-device audio')
  expect(audio).toBeTruthy()
  fireEvent(audio, new Event('playing'))
  fireEvent.click(screen.getByRole('button', { name: 'I hear it — confirm' }))
}

const startExamNow = () => {
  completeDeviceCheck()
  fireEvent.click(screen.getByRole('button', { name: '开始考试' }))
}
const stageOf = () => document.querySelector('.exam-runner')?.getAttribute('data-stage')
const stageMounted = () => Boolean(document.querySelector('.exam-stage')?.firstElementChild)

beforeEach(() => {
  window.localStorage.clear()
  delete window.__ieltsExamCommand
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve())
  window.HTMLMediaElement.prototype.pause = vi.fn(() => {})
})

afterEach(() => {
  cleanup()
  delete window.__ieltsExamCommand
  vi.restoreAllMocks()
})

// 锁获取是异步的（真实浏览器里 Web Locks 也是异步授予）：
// 需要阶段界面时用这个 helper 等锁到手。
const awaitLock = () => waitFor(() => expect(stageOf()).toBeTruthy())

describe('音量默认 0.8（Number(null) 不再静音）', () => {
  test('未存过音量 → 考试头默认 80%；已存 0 保持 0；损坏值回落 80%', async () => {
    primeSnapshot(makeRunningState({ strict: false }))
    renderRunner()
    await waitFor(() => expect(screen.getByLabelText('播放音量')).toBeTruthy())
    expect(screen.getByLabelText('播放音量').value).toBe('80')
    cleanup()

    primeSnapshot(makeRunningState({ strict: false, base: Date.now() - MIN }))
    window.localStorage.setItem('irl-exam-volume', '0')
    renderRunner()
    await waitFor(() => expect(screen.getByLabelText('播放音量')).toBeTruthy())
    expect(screen.getByLabelText('播放音量').value).toBe('0')
    cleanup()

    primeSnapshot(makeRunningState({ strict: false, base: Date.now() - 2 * MIN }))
    window.localStorage.setItem('irl-exam-volume', 'not-a-number')
    renderRunner()
    await waitFor(() => expect(screen.getByLabelText('播放音量')).toBeTruthy())
    expect(screen.getByLabelText('播放音量').value).toBe('80')
  })
})

describe('startingRef 复位：回到预检后第二次开考可用', () => {
  test('开考 → 放弃回预检 → 再次开考正常进入听力', async () => {
    renderRunner()
    startExamNow()
    await awaitLock()
    expect(stageOf()).toBe('listening')
    expect(stageMounted()).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '放弃' }))
    fireEvent.click(screen.getByRole('button', { name: '确认放弃？' }))
    expect(screen.getByRole('button', { name: '开始考试' })).toBeTruthy()

    startExamNow()
    await awaitLock()
    expect(stageOf()).toBe('listening') // 回归：旧代码 startingRef 未复位时这里仍是预检
  })
})

describe('严格模式无音频绕过', () => {
  test('严格模式听力音频未播完 → 结束听力禁用；练习模式不受限', async () => {
    primeSnapshot(makeRunningState({ strict: true }))
    renderRunner()
    await awaitLock()
    expect(screen.getByRole('button', { name: /结束听力/ }).disabled).toBe(true)
    cleanup()

    primeSnapshot(makeRunningState({ strict: false, base: Date.now() - MIN }))
    renderRunner()
    await awaitLock()
    expect(screen.getByRole('button', { name: /结束听力/ }).disabled).toBe(false)
  })
})

describe('结束本部分确认：可取消、流转后自动复位', () => {
  test('取消清掉确认；确认后推进到阅读且确认不复存', async () => {
    primeSnapshot(makeRunningState({ strict: false }))
    renderRunner()
    await awaitLock()
    expect(stageOf()).toBe('listening')

    fireEvent.click(screen.getByRole('button', { name: /结束听力/ }))
    expect(screen.getByRole('status')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('status')).toBeNull()
    expect(stageOf()).toBe('listening')

    fireEvent.click(screen.getByRole('button', { name: /结束听力/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束听力？' }))
    await awaitLock()
    expect(stageOf()).toBe('reading')
    expect(stageMounted()).toBe(true)
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('持久化过期先于子组件挂载结算', () => {
  test('阅读结束后 75 分钟刷新 → 直达成绩页，阶段组件从未挂载', async () => {
    primeSnapshot(makeReadingExpiredState({ overflowMin: 75 }))
    renderRunner()
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    expect(document.querySelector('.exam-stage')).toBeNull()
    // 链式结算已归档：阅读与写作都标记为超时自动交卷
    await waitFor(() => expect(loadAttemptHistory()).toHaveLength(1))
    const history = loadAttemptHistory()
    expect(history[0].results.expired.reading).toBe(true)
    expect(history[0].results.expired.writing).toBe(true)
  })

  test('听力检查期溢出刷新 → 结算到阅读并标记 stageExpired.listening', async () => {
    primeSnapshot(makeListeningReviewState({ strict: true, deadlineOffsetMs: Date.now() - 3 * MIN }))
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('reading'))
    await waitFor(() => expect(loadSnapshot()).not.toBeNull())
    const saved = JSON.parse(window.localStorage.getItem(EXAM_SNAPSHOT_KEY))
    expect(saved.stageExpired.listening).toBe(true)
    expect(saved.deadline.reading).toBeGreaterThan(Date.now()) // 溢出只从阅读配额里扣，未过期
  })

  test('练习模式暂停冻结听力检查期：存剩余值，恢复按剩余值重设 reviewDeadline', async () => {
    const deadline = Date.now() + 2 * MIN
    primeSnapshot(makeListeningReviewState({ strict: false, deadlineOffsetMs: deadline }))
    renderRunner()
    await awaitLock()
    fireEvent.click(screen.getByRole('button', { name: '暂停' }))

    await waitFor(() => {
      const pausedSnap = loadSnapshot()
      expect(pausedSnap?.pausedAt).not.toBeNull()
      expect(pausedSnap.pausedRemainingMs).toBeGreaterThan((2 * MIN) - 5000)
    })

    // 暂停遮罩与共享头各有一个继续按钮，点其一即可
    fireEvent.click(screen.getAllByRole('button', { name: '继续考试' })[0])
    await waitFor(() => {
      const resumedSnap = loadSnapshot()
      expect(resumedSnap.pausedAt).toBeNull()
      const remaining = resumedSnap.pausedRemainingMs
      expect(resumedSnap.data.listening.reviewDeadline).toBeGreaterThan(Date.now() + remaining - 5000)
    })
  })
})

describe('当前进度保存失败可见可重试', () => {
  test('快照写入失败 → 可见告警；恢复后重试成功 → 告警消失', async () => {
    const original = Storage.prototype.setItem
    primeSnapshot(makeRunningState({ strict: false }))
    const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === EXAM_SNAPSHOT_KEY) throw new Error('quota exceeded')
      return original.call(this, key, value)
    })
    renderRunner()
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(screen.getByRole('alert').textContent).toContain('考试进度保存失败')
    expect(screen.getByRole('alert').textContent).toContain('quota exceeded')

    failing.mockImplementation(original)
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})

describe('交卷归档失败：可见、可重试，且未保存前绝不清记录', () => {
  test('归档失败 → 成绩页可见重试；点退出被拦截、快照保留；重试成功后退出才清快照', async () => {
    const original = Storage.prototype.setItem
    const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === EXAM_HISTORY_KEY) throw new Error('quota exceeded')
      return original.call(this, key, value)
    })
    const finished = makeFinishedState()
    primeSnapshot(finished)
    renderRunner()
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(screen.getByRole('alert').textContent).toContain('历史成绩保存失败')

    // 归档未成功：退出被拦截，快照必须还在（清掉就再也没有这份成绩）
    fireEvent.click(screen.getByRole('button', { name: '退出并清除草稿（历史成绩保留）' }))
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(loadSnapshot()?.attemptId).toBe(finished.attemptId)

    // 恢复存储 → 重试归档成功 → 退出放行且清快照
    failing.mockImplementation(original)
    fireEvent.click(screen.getByRole('button', { name: '重试归档' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(loadAttemptHistory()).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '退出并清除草稿（历史成绩保留）' }))
    expect(screen.getByRole('button', { name: '开始考试' })).toBeTruthy()
    expect(loadSnapshot()).toBeNull()
  })
})

describe('跨标签页会话锁（同源双标签页）', () => {
  // 所有试卷共用一把锁：键派生自共享快照键，不按 exam.id 分键
  const lockOwnerKey = `${EXAM_SNAPSHOT_KEY}::lock::owner`

  test('另一窗口持有锁 → 只读等待遮罩，不挂阶段组件；返回选卷可用', async () => {
    window.localStorage.setItem(lockOwnerKey, JSON.stringify({ ownerId: 'tab-other', heartbeatAt: Date.now() }))
    primeSnapshot(makeRunningState({ strict: false }))
    const { onBack } = renderRunner()
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeTruthy())
    expect(stageMounted()).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '返回选卷' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  test('锁未到手：不渲染阶段组件（不自动播放）、不挂命令桥', async () => {
    // 永不授予的 Web Lock：锁一直处于获取中
    vi.stubGlobal('navigator', { locks: { request: () => new Promise(() => {}) } })
    primeSnapshot(makeRunningState({ strict: false }))
    renderRunner()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(stageMounted()).toBe(false)
    expect(window.__ieltsExamCommand).toBeUndefined()
    cleanup()
    vi.unstubAllGlobals()
  })

  test('持有者崩溃（心跳过期）→ 本窗口自动接管并正常进入阶段', async () => {
    window.localStorage.setItem(lockOwnerKey, JSON.stringify({ ownerId: 'tab-dead', heartbeatAt: Date.now() - 60_000 }))
    primeSnapshot(makeRunningState({ strict: false }))
    renderRunner()
    // 挂载时的 acquire 即完成过期接管，无需人工干预
    await waitFor(() => expect(stageOf()).toBe('listening'))
    expect(stageMounted()).toBe(true)
    // 手动接管入口仍然有语义：对新鲜的他窗锁先阻塞，心跳过期后点「接管考试」进入
    window.localStorage.setItem(lockOwnerKey, JSON.stringify({ ownerId: 'tab-other', heartbeatAt: Date.now() }))
    cleanup()
    renderRunner()
    await waitFor(() => expect(screen.getByRole('button', { name: '接管考试' })).toBeTruthy())
    const stale = JSON.parse(window.localStorage.getItem(lockOwnerKey))
    stale.heartbeatAt -= 60_000
    window.localStorage.setItem(lockOwnerKey, JSON.stringify(stale))
    fireEvent.click(screen.getByRole('button', { name: '接管考试' }))
    await waitFor(() => expect(stageOf()).toBe('listening'))
  })
})

describe('FullExamBar（Mac 原生命令桥）只在考试进行阶段挂载', () => {
  test('预检与成绩页不接管命令桥；进行中独占 window.__ieltsExamCommand', async () => {
    renderRunner()
    expect(window.__ieltsExamCommand).toBeUndefined() // 预检
    fireEvent.click(screen.getByRole('radio', { name: /练习模式/ }))
    startExamNow()
    await waitFor(() => expect(typeof window.__ieltsExamCommand).toBe('function'))
    // 暂停走共享头，桥保持挂载（原生菜单栏接收暂停命令）
    fireEvent.click(screen.getByRole('button', { name: '暂停' }))
    expect(loadSnapshot()?.pausedAt).not.toBeNull()
    expect(typeof window.__ieltsExamCommand).toBe('function')
    // 练习模式继续 → 双击结束三个阶段 → 成绩页卸载命令桥
    fireEvent.click(screen.getAllByRole('button', { name: '继续考试' })[0])
    for (const stage of ['听力', '阅读', '写作']) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`结束${stage}`) }))
      fireEvent.click(screen.getByRole('button', { name: `确认结束${stage}？` }))
    }
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    await waitFor(() => expect(window.__ieltsExamCommand).toBeUndefined())
  })
})

describe('返回选卷（onBack）', () => {
  test('预检页可见并调用 onBack', () => {
    const { onBack } = renderRunner()
    fireEvent.click(screen.getByRole('button', { name: '返回选卷' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  test('成绩页可见并调用 onBack（不清除本次记录）', async () => {
    primeSnapshot(makeFinishedState())
    const { onBack } = renderRunner()
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    // 三阶段整卷成绩：仅听/读两卡估分，写作词数卡绝不估分。
    expect(document.querySelectorAll('.exam-scorecard-band')).toHaveLength(2)
    expect(screen.queryByText(/写作 Task.*估分/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '返回选卷' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(loadSnapshot()?.attemptId).toBeTruthy() // 成绩记录不因返回选卷而丢失
  })
})

describe('交卷历史按 attemptId 归档（新卷不清旧成绩）', () => {
  test('交卷后写入历史；退回预检可见；重开新卷历史仍在', async () => {
    const finished = makeFinishedState()
    primeSnapshot(finished)
    renderRunner()
    expect(screen.getByText('模考成绩')).toBeTruthy()

    const readHistory = () => JSON.parse(window.localStorage.getItem(EXAM_HISTORY_KEY) ?? '[]')
    await waitFor(() => expect(readHistory()).toHaveLength(1))
    expect(readHistory()[0].attemptId).toBe(finished.attemptId)

    fireEvent.click(screen.getByRole('button', { name: '退出并清除草稿（历史成绩保留）' }))
    expect(screen.getByText('历史成绩')).toBeTruthy()
    const historyItems = [...document.querySelectorAll('.exam-history-item')].map(li => li.textContent)
    expect(historyItems).toHaveLength(1)
    expect(historyItems[0]).toContain('听力 0/40')
    expect(historyItems[0]).toContain('阅读 0/40')

    startExamNow()
    await awaitLock()
    expect(stageOf()).toBe('listening')
    expect(readHistory()).toHaveLength(1)
    expect(readHistory()[0].attemptId).toBe(finished.attemptId)
  })
})

describe('AI 复盘提示词：真实题干、样卷解析非官方、未知≠不会', () => {
  test('提示词含真实题干与样卷解析标注，禁止心理推断与「未知=不会」', async () => {
    const firstPrompt = EXAM.listening.parts[0].questions[0].prompt
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })
    primeSnapshot(makeFinishedState())
    renderRunner()
    fireEvent.click(screen.getByRole('button', { name: '复制 AI 复盘提示词' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const text = writeText.mock.calls[0][0]
    expect(text).toContain('不得做任何关于情绪、心态、性格、动机或学习能力的推断')
    expect(text).toContain('不归因到心态、性格或能力水平')
    expect(text).toContain('「未知」只表示当时未能确定答案，不等于「不会」')
    expect(text).toContain('样卷解析')
    expect(text).toContain('非官方')
    expect(text).not.toContain('官方解释')
    expect(text).toContain(firstPrompt) // 包含系统记录的真实题干
    cleanup()
  })

  test('剪贴板不可用 → 降级文本框；重新开考后残留文本被隐藏', async () => {
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText: vi.fn(() => Promise.reject(new Error('denied'))) },
      configurable: true,
    })
    primeSnapshot(makeFinishedState())
    renderRunner()
    fireEvent.click(screen.getByRole('button', { name: '复制 AI 复盘提示词' }))
    await waitFor(() => expect(document.querySelector('.exam-prompt-fallback')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '退出并清除草稿（历史成绩保留）' }))
    startExamNow()
    await awaitLock()
    expect(document.querySelector('.exam-prompt-fallback')).toBeNull() // 跨次运行不残留
    cleanup()
  })
})

describe('预检页明示样板听力时长与检查期', () => {
  test('显示音频总时长与 2 分钟检查期', () => {
    // 期望值不写死：按生产逻辑从导入的 LISTENING_AUDIO_MANIFEST 时长独立算出
    // （总秒数四舍五入 → 分/秒，与 effectiveAudioManifest + fmtSpokenSeconds 一致），
    // 再与渲染标签做精确比对；录音更新后清单变了，这个期望会自动跟着对上。
    const totalSec = Math.round(
      LISTENING_AUDIO_MANIFEST.parts.reduce((sum, part) => sum + (Number(part.durationSec) || 0), 0),
    )
    const minutes = Math.floor(totalSec / 60)
    const seconds = totalSec % 60
    const expectedLabel = seconds === 0
      ? `${minutes} 分钟`
      : minutes > 0
        ? `${minutes} 分 ${seconds} 秒`
        : `${seconds} 秒`
    renderRunner()
    expect(screen.getByText(new RegExp(`样板音频共 ${expectedLabel}`))).toBeTruthy()
    expect(screen.getByText(/2 分钟 检查期/)).toBeTruthy()
  })

  test('非样板卷按自身 audioManifest 取时长与检查期，无真实时长才回落样板', () => {
    const longExam = {
      ...EXAM,
      id: 'long-fixture',
      isSyntheticSample: false,
      audioManifest: {
        reviewSeconds: 90,
        parts: [1, 2, 3, 4].map(part => ({ part, durationSec: 420, cues: [] })),
      },
    }
    const { unmount } = render(<ExamRunner exam={longExam} />)
    expect(screen.getByText(/音频共 28 分钟/)).toBeTruthy()
    expect(screen.getByText(/1 分 30 秒 检查期/)).toBeTruthy()
    unmount()
    // 无真实时长的导入卷：回落样板清单并明示是估计
    const bareExam = { ...EXAM, id: 'bare-fixture', isSyntheticSample: false, audioManifest: { reviewSeconds: 120, parts: [{ part: 1, durationSec: 0, cues: [] }] } }
    const { unmount: unmount2 } = render(<ExamRunner exam={bareExam} />)
    expect(screen.getByText(/暂以样板音频估/)).toBeTruthy()
    unmount2()
  })
})

describe('锁到手之前绝不清快照；锁键全卷共用', () => {
  test('异卷进行中：锁到手也绝不清除/覆盖，停下说明并可返回选卷恢复原卷', async () => {
    const foreign = { ...makeRunningState({ strict: false }), examId: 'other-paper' }
    primeSnapshot(foreign)
    const { onBack } = renderRunner()
    startExamNow()
    // 前置断言保留：锁到手前旧快照仍在（绝不在拿到锁之前清）
    expect(loadSnapshot()?.examId).toBe('other-paper')
    expect(loadSnapshot()?.attemptId).toBe(foreign.attemptId)
    // 锁到手后 reconcile 发现异卷进行中进度：不再像旧实现那样 clearSnapshot 开新考，
    // 而是保留原进度、本窗口不开考，并给出中文说明与返回入口
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeTruthy())
    expect(screen.getByRole('alertdialog').textContent).toContain('另一份试卷还有未完成的进度')
    expect(screen.getByRole('alertdialog').textContent).toContain('没有清除或覆盖它')
    expect(loadSnapshot()?.examId).toBe('other-paper')
    expect(loadSnapshot()?.attemptId).toBe(foreign.attemptId)
    expect(stageMounted()).toBe(false)
    expect(loadAttemptHistory()).toEqual([])
    // 锁键派生自共享快照键，所有试卷同一把锁（离开回预检后锁随之交还，故在此刻断言）
    expect(window.localStorage.getItem(`${EXAM_SNAPSHOT_KEY}::lock::owner`)).toBeTruthy()
    // 返回选卷可达且不清除原卷进度（随后打开原卷即可恢复）
    fireEvent.click(screen.getByRole('button', { name: '返回选卷' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(loadSnapshot()?.attemptId).toBe(foreign.attemptId)
  })

  test('异卷已交卷未归档：同样绝不清除/覆盖/抢归档，返回预检也不清原进度', async () => {
    const foreignFinished = { ...makeFinishedState(), examId: 'other-paper' }
    primeSnapshot(foreignFinished)
    renderRunner()
    startExamNow()
    expect(loadSnapshot()?.attemptId).toBe(foreignFinished.attemptId)
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeTruthy())
    expect(screen.getByRole('alertdialog').textContent).toContain('已交卷但尚未归档保存')
    expect(loadSnapshot()?.attemptId).toBe(foreignFinished.attemptId)
    expect(loadSnapshot()?.examId).toBe('other-paper')
    expect(loadAttemptHistory()).toEqual([]) // 没有把异卷成绩抢着归档，也没有归档本窗口新考
    expect(stageMounted()).toBe(false)
    // 返回预检的路同样保留原进度，页面上可再次开始（届时仍会停下说明，不成死路）
    fireEvent.click(screen.getByRole('button', { name: /返回预检/ }))
    expect(screen.getByRole('button', { name: '开始考试' })).toBeTruthy()
    expect(loadSnapshot()?.attemptId).toBe(foreignFinished.attemptId)
  })

  test('异卷已完整归档：持锁后才允许清草稿并开本卷新考，历史成绩保留', async () => {
    const foreignFinished = { ...makeFinishedState(), examId: 'other-paper' }
    primeSnapshot(foreignFinished)
    expect(saveAttemptRecord(foreignFinished).ok).toBe(true) // 旧卷已妥善归档进历史
    renderRunner()
    startExamNow()
    // 锁到手前仍不清除（意图明确也要在锁下执行）
    expect(loadSnapshot()?.attemptId).toBe(foreignFinished.attemptId)
    await waitFor(() => expect(stageOf()).toBe('listening'))
    const now = loadSnapshot()
    expect(now.examId).toBe(EXAM.id)
    expect(now.attemptId).not.toBe(foreignFinished.attemptId)
    expect(loadAttemptHistory().map(item => item.attemptId)).toContain(foreignFinished.attemptId)
  })

  test('等锁期间不播种时钟：锁授予时刻才开始计时且等待期不落盘', async () => {
    let grantLock = null
    vi.stubGlobal('navigator', {
      locks: {
        request: (name, options, callback) => new Promise(() => {
          grantLock = () => callback({})
        }),
      },
    })
    try {
      renderRunner()
      startExamNow()
      await new Promise(resolve => setTimeout(resolve, 80))
      expect(stageMounted()).toBe(false)
      expect(loadSnapshot()).toBeNull() // 未持锁的占位状态绝不落盘
      const grantedAt = Date.now()
      grantLock()
      await waitFor(() => expect(stageOf()).toBe('listening'))
      const saved = loadSnapshot()
      expect(saved?.examId).toBe(EXAM.id)
      // 点击「开始考试」时播种的旧时钟必须被弃用：开始时刻不早于授予时刻
      expect(saved.stageStartedAt.listening).toBeGreaterThanOrEqual(grantedAt - 5)
    } finally {
      cleanup()
      vi.unstubAllGlobals()
    }
  })

  test('pagehide 交还锁并暂停写入；pageshow 重新获取并以存储快照为准恢复他人进度', async () => {
    const attemptA = makeRunningState({ strict: false })
    primeSnapshot(attemptA)
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('listening'))

    // 本窗口「离开」期间：另一窗口写入了自己的进度（阅读阶段）
    const attemptB = advance(makeRunningState({ strict: true }), { fromStage: 'listening', wallNow: () => Date.now() })
    primeSnapshot(attemptB)

    fireEvent(window, new Event('pagehide'))
    expect(window.localStorage.getItem(`${EXAM_SNAPSHOT_KEY}::lock::owner`)).toBeNull()

    fireEvent(window, new Event('pageshow'))
    // 恢复后以存储为准：进入 B 的阅读阶段，且 B 的快照未被 A 覆盖
    await waitFor(() => expect(loadSnapshot()?.attemptId).toBe(attemptB.attemptId))
    await waitFor(() => expect(stageOf()).toBe('reading'))
  })
})

describe('听力检查期到点：按存储 deadline 精确结算', () => {
  test('Listening.onComplete → 以 reviewDeadline 结算进入阅读并标记 expired', async () => {
    const reviewDeadline = Date.now() + 300
    const listening = {
      ...makeRunningState({ strict: true }),
      data: {
        ...makeRunningState().data,
        listening: { answers: {}, flags: {}, index: 0, notes: '', audioDone: true, reviewDeadline },
      },
    }
    primeSnapshot(listening)
    renderRunner()
    await waitFor(() => expect(loadSnapshot()?.stageIndex).toBe(1))
    const saved = loadSnapshot()
    expect(saved.stageExpired.listening).toBe(true)
    expect(saved.deadline.reading).toBe(reviewDeadline + stageDurationMs(EXAM, 'reading'))
  })
})

describe('成绩页同时可见快照保存失败', () => {
  test('快照写入失败在成绩页可见且可重试', async () => {
    const finished = makeFinishedState()
    primeSnapshot(finished)
    const original = Storage.prototype.setItem
    const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === EXAM_SNAPSHOT_KEY) throw new Error('quota exceeded')
      return original.call(this, key, value)
    })
    renderRunner()
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('考试进度保存失败'))
    expect(screen.getByRole('button', { name: '重试保存' })).toBeTruthy()
    failing.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(loadSnapshot()).toBeTruthy()
  })
})

describe('锁重读收养：同 attempt 的存储编辑绝不回退到陈旧内存', () => {
  const lockOwnerKey = `${EXAM_SNAPSHOT_KEY}::lock::owner`
  const withListeningAnswer = (state, value) => ({
    ...state,
    data: {
      ...state.data,
      listening: { ...state.data.listening, answers: { ...(state.data.listening?.answers ?? {}), q1: value } },
    },
  })

  test('pagehide 后同 attempt 存储被他窗补写：重新获取时收养存储（含编辑）', async () => {
    const attempt = makeRunningState({ strict: false })
    primeSnapshot(attempt)
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('listening'))
    fireEvent(window, new Event('pagehide'))
    // 另一窗口接管同一 attempt 并补写答案后崩溃：存储比本窗口内存新
    primeSnapshot(withListeningAnswer(attempt, 'adopted-edit'))
    fireEvent(window, new Event('pageshow'))
    await waitFor(() => expect(stageOf()).toBe('listening'))
    // 给至少一个保存周期留时间：陈旧内存覆盖会在这里把编辑抹掉
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(loadSnapshot()?.attemptId).toBe(attempt.attemptId)
    expect(loadSnapshot()?.data?.listening?.answers?.q1).toBe('adopted-edit')
  })

  test('开新考不抹掉同卷进行中快照：锁到手后收养该进度而非开新考', async () => {
    renderRunner()
    completeDeviceCheck()
    // 预检期间另一窗口写入了同卷进行中快照（竞态预检）：点击开始后绝不能清掉它
    const attempt = withListeningAnswer(makeRunningState({ strict: false }), 'keep-me')
    primeSnapshot(attempt)
    fireEvent.click(screen.getByRole('button', { name: '开始考试' }))
    // startPending 绝不能清掉同卷 running 快照：收养并继续这份进度
    await waitFor(() => expect(stageOf()).toBe('listening'))
    expect(loadSnapshot()?.attemptId).toBe(attempt.attemptId)
    expect(loadSnapshot()?.data?.listening?.answers?.q1).toBe('keep-me')
  })

  test('手动接管按钮同样先重读存储：同 attempt 的他窗编辑保留', async () => {
    const attempt = makeRunningState({ strict: false })
    primeSnapshot(attempt)
    window.localStorage.setItem(lockOwnerKey, JSON.stringify({ ownerId: 'tab-other', heartbeatAt: Date.now() }))
    renderRunner()
    await waitFor(() => expect(screen.getByRole('button', { name: '接管考试' })).toBeTruthy())
    // 他窗接管同一 attempt 补写后崩溃，存储更新；持有者心跳过期
    primeSnapshot(withListeningAnswer(attempt, 'takeover-edit'))
    const stale = JSON.parse(window.localStorage.getItem(lockOwnerKey))
    stale.heartbeatAt -= 60_000
    window.localStorage.setItem(lockOwnerKey, JSON.stringify(stale))
    fireEvent.click(screen.getByRole('button', { name: '接管考试' }))
    await waitFor(() => expect(stageOf()).toBe('listening'))
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(loadSnapshot()?.data?.listening?.answers?.q1).toBe('takeover-edit')
  })
})

describe('写作末字符同步落盘（早于流转/交锁）', () => {
  function writingStage() {
    let state = startExam({ exam: EXAM, strict: false, wallNow: () => Date.now() })
    state = advance(state, { fromStage: 'listening', exam: EXAM })
    return advance(state, { fromStage: 'reading', exam: EXAM })
  }

  test('手动结束写作：最后一个 rAF 未跑的字符也进快照与成绩', async () => {
    primeSnapshot(writingStage())
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('writing'))
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'final char before submit' } })
    fireEvent.click(screen.getByRole('button', { name: /结束写作/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束写作？' }))
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    expect(loadSnapshot()?.data?.writing?.answers?.[EXAM.writing.task1.id]).toBe('final char before submit')
  })

  test('pagehide 瞬间：先同步冲刷草稿再交锁，快照含末字符', async () => {
    primeSnapshot(writingStage())
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('writing'))
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'pagehide keeps this' } })
    fireEvent(window, new Event('pagehide'))
    expect(loadSnapshot()?.data?.writing?.answers?.[EXAM.writing.task1.id]).toBe('pagehide keeps this')
    // 锁已交还，其他窗口可接管
    expect(window.localStorage.getItem(`${EXAM_SNAPSHOT_KEY}::lock::owner`)).toBeNull()
  })

  test('每次输入即同步写快照：不等 rAF/React 回显，末字符已在持久快照中', async () => {
    primeSnapshot(writingStage())
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('writing'))
    const taskId = EXAM.writing.task1.id
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'instant tail' } })
    expect(loadSnapshot()?.data?.writing?.answers?.[taskId]).toBe('instant tail')
    fireEvent.change(area, { target: { value: 'instant tail plus more' } })
    expect(loadSnapshot()?.data?.writing?.answers?.[taskId]).toBe('instant tail plus more')
  })

  test('写作中暂停：滞后 React 状态不覆盖已同步落盘的最新草稿，暂停快照仍含末字符', async () => {
    primeSnapshot(writingStage())
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('writing'))
    const taskId = EXAM.writing.task1.id
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'tail before pause' } })
    fireEvent.click(screen.getByRole('button', { name: '暂停' }))
    await waitFor(() => expect(loadSnapshot()?.pausedAt).not.toBeNull())
    expect(loadSnapshot()?.data?.writing?.answers?.[taskId]).toBe('tail before pause')
  })
})

describe('写作重新取锁收养与陈旧标签页绝不写入', () => {
  const lockOwnerKey = `${EXAM_SNAPSHOT_KEY}::lock::owner`
  function writingStage() {
    let state = startExam({ exam: EXAM, strict: false, wallNow: () => Date.now() })
    state = advance(state, { fromStage: 'listening', exam: EXAM })
    return advance(state, { fromStage: 'reading', exam: EXAM })
  }
  const withWritingAnswer = (state, value) => ({
    ...state,
    data: {
      ...state.data,
      writing: {
        ...state.data.writing,
        answers: { ...(state.data.writing?.answers ?? {}), [EXAM.writing.task1.id]: value },
      },
    },
  })

  test('pagehide 后同 attempt 存储被写作改写：pageshow 重取锁收养该编辑而非旧草稿', async () => {
    const base = writingStage()
    primeSnapshot(base)
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('writing'))
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'local stale draft' } })
    fireEvent(window, new Event('pagehide'))
    primeSnapshot(withWritingAnswer(base, 'other window writing'))
    fireEvent(window, new Event('pageshow'))
    await waitFor(() => expect(stageOf()).toBe('writing'))
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe('other window writing')
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(loadSnapshot()?.data?.writing?.answers?.[EXAM.writing.task1.id]).toBe('other window writing')
  })

  test('同卷回退锁被他窗接管后：旧标签页的冲刷/保存/交锁绝不覆盖新快照或新锁主', async () => {
    const base = writingStage()
    primeSnapshot(base)
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('writing'))
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'stale tab pending' } })
    primeSnapshot(withWritingAnswer(base, 'newer owner progress'))
    window.localStorage.setItem(lockOwnerKey, JSON.stringify({ ownerId: 'tab-other', heartbeatAt: Date.now() }))
    fireEvent(window, new Event('pagehide'))
    expect(loadSnapshot()?.data?.writing?.answers?.[EXAM.writing.task1.id]).toBe('newer owner progress')
    expect(JSON.parse(window.localStorage.getItem(lockOwnerKey)).ownerId).toBe('tab-other')
  })

  test('被接管后的陈旧标签页：逐键同步写入同样受限，绝不覆盖新主快照或锁主', async () => {
    const base = writingStage()
    primeSnapshot(base)
    renderRunner()
    await waitFor(() => expect(stageOf()).toBe('writing'))
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'stale local draft' } })
    primeSnapshot(withWritingAnswer(base, 'newer owner progress'))
    window.localStorage.setItem(lockOwnerKey, JSON.stringify({ ownerId: 'tab-other', heartbeatAt: Date.now() }))
    fireEvent.change(area, { target: { value: 'stale tab types after takeover' } })
    expect(loadSnapshot()?.data?.writing?.answers?.[EXAM.writing.task1.id]).toBe('newer owner progress')
    expect(JSON.parse(window.localStorage.getItem(lockOwnerKey)).ownerId).toBe('tab-other')
  })
})

describe('导入卷恢复与跨卷接管竞态', () => {
  const lockOwnerKey = `${EXAM_SNAPSHOT_KEY}::lock::owner`
  const importedExam = {
    ...EXAM,
    id: 'imported-fixture',
    isSyntheticSample: false,
    audioManifest: { reviewSeconds: 120, parts: [{ part: 1, durationSec: 0, cues: [] }] },
  }

  test('导入卷按自身 examId 恢复同卷快照（不被当成异卷丢弃）', async () => {
    const own = { ...makeRunningState({ strict: false }), examId: importedExam.id }
    primeSnapshot(own)
    render(<ExamRunner exam={importedExam} onBack={vi.fn()} />)
    await waitFor(() => expect(stageOf()).toBe('listening'))
    expect(loadSnapshot()?.attemptId).toBe(own.attemptId)
  })

  test('锁被他窗持有时开本卷：只能等待，接管到手后发现异卷未归档仍停下保留', async () => {
    const foreign = { ...makeRunningState({ strict: false }), examId: 'other-paper' }
    primeSnapshot(foreign)
    window.localStorage.setItem(lockOwnerKey, JSON.stringify({ ownerId: 'tab-other', heartbeatAt: Date.now() }))
    renderRunner()
    startExamNow()
    // 未持锁：只读等待遮罩，阶段不挂载、异卷快照纹丝不动
    await waitFor(() => expect(screen.getByRole('button', { name: '接管考试' })).toBeTruthy())
    expect(stageMounted()).toBe(false)
    expect(loadSnapshot()?.attemptId).toBe(foreign.attemptId)
    // 旧持有者已关闭（心跳过期）→ 接管成功，但 reconcile 仍须发现异卷进行中并停下
    const stale = JSON.parse(window.localStorage.getItem(lockOwnerKey))
    stale.heartbeatAt -= 60_000
    window.localStorage.setItem(lockOwnerKey, JSON.stringify(stale))
    fireEvent.click(screen.getByRole('button', { name: '接管考试' }))
    await waitFor(() => expect(screen.getByRole('alertdialog').textContent).toContain('没有清除或覆盖它'))
    expect(loadSnapshot()?.attemptId).toBe(foreign.attemptId)
    expect(stageMounted()).toBe(false)
  })
})

describe('可信听读连考（合成 paired 夹具，40/40）', () => {
  const gapQs = (prefix, count, startNumber) => Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${startNumber + i}`,
    number: startNumber + i,
    type: 'gap',
    prompt: `${prefix} synthetic prompt ${startNumber + i}: ______.`,
    key: 'alpha',
  }))
  function makePairedFixture({ id = 'j01', bundled = true } = {}) {
    return {
      id,
      kind: 'paired',
      title: 'Synthetic Paired Fixture',
      source: 'fixture-source',
      isSyntheticSample: false,
      ...(bundled ? { __fixtureBundled: true } : {}),
      durationMinutes: { listening: 30, reading: 60 },
      audioManifest: {
        reviewSeconds: 120,
        parts: [1, 2, 3, 4].map(part => ({ part, file: `${id}/part${part}.mp3`, durationSec: 60 })),
      },
      listening: {
        totalQuestions: 40,
        parts: [1, 2, 3, 4].map(part => ({
          part,
          title: `Synthetic Paired Listening Part ${part}`,
          questions: gapQs(`paired-l${part}`, 10, (part - 1) * 10 + 1),
        })),
      },
      reading: {
        totalQuestions: 40,
        passages: [1, 2, 3].map(part => ({
          part,
          title: `Synthetic Paired Passage ${part}`,
          passage: 'A synthetic passage about coastal paths and harbour lights used only for component tests of paired listening and reading flow.',
          questions: gapQs(`paired-r${part}`, part === 3 ? 14 : 13, part === 1 ? 1 : part === 2 ? 14 : 27),
        })),
      },
    }
  }
  const stageTabTexts = () => [...document.querySelectorAll('.exam-stagetab')].map(node => node.textContent)

  test('可信 paired：预检明示无写作，听力→阅读直接交卷，成绩与 AI 提示词均无写作项', async () => {
    const paired = makePairedFixture()
    render(<ExamRunner exam={paired} onBack={vi.fn()} />)
    expect(screen.getByText(/阅读结束后直接交卷（本套无写作）/)).toBeTruthy()
    expect(screen.queryByText(/写作 60 分钟/)).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /练习模式/ }))
    startExamNow()
    await awaitLock()
    expect(stageOf()).toBe('listening')
    expect(stageTabTexts()).toEqual(['听力', '阅读'])

    fireEvent.click(screen.getByRole('button', { name: /结束听力/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束听力？' }))
    await waitFor(() => expect(stageOf()).toBe('reading'))

    fireEvent.click(screen.getByRole('button', { name: /结束阅读/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束阅读？' }))
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    expect(screen.queryByText(/写作 Task/)).toBeNull()
    expect(document.querySelector('.exam-writing-evidence')).toBeNull()
    // 完整 40/40 的听/读成绩卡：实测分 + 用时之外追加估分（本夹具 0 对 → 估分 0.0），
    // 每卡带练习参考 tooltip；无写作卡，故全页恰好两处估分。
    expect(screen.getAllByText('0/40')).toHaveLength(2)
    const bandEls = [...document.querySelectorAll('.exam-scorecard-band')]
    expect(bandEls.map(el => el.textContent)).toEqual(['估分 0.0', '估分 0.0'])
    expect(bandEls.every(el => el.getAttribute('title') === '仅供练习参考，实际换算随试卷而异')).toBe(true)

    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })
    fireEvent.click(screen.getByRole('button', { name: '复制 AI 复盘提示词' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const promptText = writeText.mock.calls[0][0]
    expect(promptText).toContain('听力作答（40 题）')
    expect(promptText).not.toContain('写作原文')
    expect(promptText).not.toContain('写作词数')
    expect(promptText).not.toContain('写作 60')

    await waitFor(() => expect(loadAttemptHistory()).toHaveLength(1))
    expect(loadAttemptHistory()[0].results.writing).toEqual([])
    expect(Object.keys(loadAttemptHistory()[0].results.stageSeconds).sort()).toEqual(['listening', 'reading'])
  })

  test('可信 paired 快照恢复：阅读阶段重入直达阅读，交卷后退出清草稿但保留无写作历史', async () => {
    const paired = makePairedFixture()
    let state = startExam({ exam: paired, strict: false, stages: PAIRED_STAGES, wallNow: () => Date.now() })
    state = advance(state, { fromStage: 'listening', wallNow: () => Date.now() })
    primeSnapshot(state)
    render(<ExamRunner exam={paired} onBack={vi.fn()} />)
    await waitFor(() => expect(stageOf()).toBe('reading'))
    expect(stageTabTexts()).toEqual(['听力', '阅读'])

    fireEvent.click(screen.getByRole('button', { name: /结束阅读/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束阅读？' }))
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    await waitFor(() => expect(loadAttemptHistory()).toHaveLength(1))

    fireEvent.click(screen.getByRole('button', { name: '退出并清除草稿（历史成绩保留）' }))
    expect(screen.getByRole('button', { name: '开始考试' })).toBeTruthy()
    expect(loadSnapshot()).toBeNull()
    expect(loadAttemptHistory()[0].results.writing).toEqual([])
  })

  test('同形不可信残卷（缺写作）绝不进连考路径：仍走标准三阶段', async () => {
    const partial = makePairedFixture({ id: 'imported-partial-fixture', bundled: false })
    render(<ExamRunner exam={partial} onBack={vi.fn()} />)
    expect(screen.getByText(/写作 60 分钟/)).toBeTruthy()
    expect(screen.queryByText(/本套无写作/)).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /练习模式/ }))
    startExamNow()
    await awaitLock()
    expect(stageOf()).toBe('listening')
    expect(stageTabTexts()).toEqual(['听力', '阅读', '写作'])
    expect(loadSnapshot()?.stages).toEqual(['listening', 'reading', 'writing'])
  })
})
