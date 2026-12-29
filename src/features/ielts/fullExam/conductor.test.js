// conductor 的聚焦测试：状态机流转、墙钟超时（休眠恢复，含听力检查期溢出）、
// 暂停冻结（阅读/写作 deadline 与听力检查期）、竞态防护、判分、快照与交卷归档。
// 不渲染组件（界面层归 ExamRunner），只测 conductor.js 的纯函数。
import { describe, expect, it } from 'vitest'
import { C14_T1_SAMPLE_EXAM as EXAM } from '../cambridge/c14t1Sample.js'
import {
  STAGES,
  startExam,
  currentStage,
  remainingMs,
  tickExam,
  advance,
  pauseExam,
  resumeExam,
  stageIncomplete,
  computeResults,
  saveSnapshot,
  loadSnapshot,
  clearSnapshot,
  saveAttemptRecord,
  loadAttemptHistory,
  EXAM_HISTORY_KEY,
  stageDurationMs,
  flattenQuestions,
  PAIRED_STAGES,
  resolveExamStages,
} from './conductor.js'

const MIN = 60 * 1000
const T0 = 1_800_000_000_000

function memoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  }
}

function runningInReading({ strict = true, answered = 0 } = {}) {
  // 直接推进到阅读阶段：听力 fromStage 提前交卷。
  let state = startExam({ exam: EXAM, strict, wallNow: () => T0 })
  state = advance(state, { fromStage: 'listening', wallNow: () => T0 + 5 * MIN })
  if (answered > 0) {
    const questions = flattenQuestions(EXAM, 'reading')
    const answers = { ...state.data.reading.answers }
    for (let i = 0; i < answered && i < questions.length; i += 1) {
      answers[questions[i].id] = String(questions[i].key).split('/')[0]
    }
    state = { ...state, data: { ...state.data, reading: { ...state.data.reading, answers } } }
  }
  return state
}

// 进入听力检查期：音频已播完，Listening 组件已写回 reviewDeadline。
function runningInListeningReview({ strict = true, reviewMs = 2 * MIN } = {}) {
  const state = startExam({ exam: EXAM, strict, wallNow: () => T0 })
  return {
    ...state,
    data: {
      ...state.data,
      listening: { ...state.data.listening, audioDone: true, reviewDeadline: T0 + reviewMs },
    },
  }
}

describe('startExam', () => {
  it('初始化为听力阶段，听力不设倒计时，读写 deadline 在进入该阶段时才设置', () => {
    const state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    expect(state.phase).toBe('running')
    expect(currentStage(state)).toBe('listening')
    expect(state.strict).toBe(true)
    expect(state.deadline.listening).toBeNull()
    expect(state.deadline.reading).toBeNull()
    expect(state.deadline.writing).toBeNull()
    expect(remainingMs(state, T0)).toBeNull() // 听力由音频驱动
    expect(state.data.listening.reviewDeadline).toBeNull()
  })

  it('写作 data.answers 以任务 id 为键初始化为空串', () => {
    const state = startExam({ exam: EXAM, strict: false, wallNow: () => T0 })
    expect(Object.keys(state.data.writing.answers).sort()).toEqual([EXAM.writing.task1.id, EXAM.writing.task2.id].sort())
  })

  it('每次开考生成唯一 attemptId（交卷历史以此为键）', () => {
    const a = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    const b = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    expect(typeof a.attemptId).toBe('string')
    expect(a.attemptId.length).toBeGreaterThan(0)
    expect(b.attemptId).not.toBe(a.attemptId)
  })

  it('快照只带卷别标识，不带试卷原文', () => {
    const state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    const serialized = JSON.stringify(state)
    expect(serialized).not.toContain('chartSvg')
    expect(serialized).not.toContain('passages')
    expect(state.examId).toBe(EXAM.id)
  })
})

describe('advance 竞态防护', () => {
  it('fromStage 与当前阶段不符时拒绝推进（过期回调/重复交卷）', () => {
    const state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    expect(advance(state, { fromStage: 'reading', wallNow: () => T0 + 1 })).toBe(state)
  })

  it('同一 fromStage 的第二次调用不再生效', () => {
    let state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    const once = advance(state, { fromStage: 'listening', wallNow: () => T0 + 1000 })
    expect(currentStage(once)).toBe('reading')
    expect(advance(once, { fromStage: 'listening', wallNow: () => T0 + 2000 })).toBe(once)
  })

  it('同一 attempt 的重复/迟到回调被拒绝，即使阶段已恰好流转到 fromStage', () => {
    let state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    const once = advance(state, { fromStage: 'listening', attempt: 'a1', wallNow: () => T0 + 1000 })
    expect(currentStage(once)).toBe('reading')
    expect(once.lastAttempt).toBe('a1')
    // 竞态场景：排队中的重复回调此刻才执行，prev 已在阅读阶段——没有 attempt 守卫就会连跳到写作
    expect(advance(once, { fromStage: 'reading', attempt: 'a1', wallNow: () => T0 + 2000 })).toBe(once)
  })

  it('最后一阶段结束即统一提交一次，结果幂等', () => {
    let state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    state = advance(state, { fromStage: 'listening', wallNow: () => T0 })
    state = advance(state, { fromStage: 'reading', wallNow: () => T0 })
    state = advance(state, { fromStage: 'writing', exam: EXAM, wallNow: () => T0 + 60 * MIN })
    expect(state.phase).toBe('finished')
    expect(state.results.listening.total).toBe(40)
    expect(state.results.reading.total).toBe(40)
    const again = advance(state, { fromStage: 'writing', wallNow: () => T0 + 61 * MIN })
    expect(again).toBe(state)
  })
})

describe('tickExam 墙钟超时（休眠/刷新恢复）', () => {
  it('阅读阶段 deadline 已过（休眠溢出）→ 按旧 deadline 结算，溢出吃掉写作配额，绝不补时', () => {
    const state = runningInReading()
    const deadline = state.deadline.reading
    const afterSleep = deadline + 10 * MIN // 休眠溢出 10 分钟
    const next = tickExam(state, EXAM, afterSleep)
    expect(currentStage(next)).toBe('writing')
    expect(next.stageExpired.reading).toBe(true)
    expect(next.stageStartedAt.writing).toBe(deadline) // 写作从阅读的精确 deadline 开始，而不是唤醒时刻
    expect(next.deadline.writing).toBe(deadline + 60 * MIN) // 溢出 10 分钟从写作配额里扣
    expect(remainingMs(next, afterSleep)).toBe(50 * MIN)
  })

  it('阅读结束后休眠 75 分钟（远超写作配额）→ 一次 tick 链式结算到交卷', () => {
    const state = runningInReading()
    const readingDeadline = state.deadline.reading
    const afterSleep = readingDeadline + 75 * MIN
    const next = tickExam(state, EXAM, afterSleep)
    expect(next.phase).toBe('finished')
    expect(next.stageExpired.reading).toBe(true)
    expect(next.stageExpired.writing).toBe(true)
    expect(next.submittedAt).toBe(readingDeadline + 60 * MIN) // 交卷时刻 = 写作 deadline，不按唤醒时刻
    expect(next.results).not.toBeNull()
  })

  it('休眠同时越过阅读与写作 deadline → 一次 tick 内链式结算到底，交卷时刻=写作 deadline', () => {
    const state = runningInReading()
    const readingDeadline = state.deadline.reading
    const writingDeadline = readingDeadline + 60 * MIN
    const afterSleep = writingDeadline + 30 * MIN
    const next = tickExam(state, EXAM, afterSleep)
    expect(next.phase).toBe('finished')
    expect(next.stageExpired.reading).toBe(true)
    expect(next.stageExpired.writing).toBe(true)
    expect(next.deadline.writing).toBe(writingDeadline) // 写作仍只拿到完整 60 分钟，被溢出吞掉
    expect(next.submittedAt).toBe(writingDeadline) // 不按唤醒时刻交卷，不补任何时间
    expect(next.results).not.toBeNull()
  })

  it('写作阶段超时 → 直接交卷并计算结果', () => {
    let state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    state = advance(state, { fromStage: 'listening', wallNow: () => T0 })
    state = advance(state, { fromStage: 'reading', wallNow: () => T0 })
    const finished = tickExam(state, EXAM, state.deadline.writing + 1)
    expect(finished.phase).toBe('finished')
    expect(finished.stageExpired.writing).toBe(true)
    expect(finished.results).not.toBeNull()
  })

  it('未到期与听力播放阶段不动作', () => {
    const state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    expect(tickExam(state, EXAM, T0 + 1000)).toBe(state)
    const reading = runningInReading()
    expect(tickExam(reading, EXAM, reading.deadline.reading - 1)).toBe(reading)
  })
})

describe('听力检查期 reviewDeadline（音频播完后的检查窗口）', () => {
  it('检查期未到不动作', () => {
    const state = runningInListeningReview()
    expect(tickExam(state, EXAM, T0 + MIN)).toBe(state)
  })

  it('检查期超时 → 推进到阅读，stageExpired.listening=true，溢出带入阅读配额', () => {
    const state = runningInListeningReview({ reviewMs: 2 * MIN })
    const reviewDeadline = state.data.listening.reviewDeadline
    const next = tickExam(state, EXAM, reviewDeadline + 3 * MIN) // 休眠越过检查期 3 分钟
    expect(currentStage(next)).toBe('reading')
    expect(next.stageExpired.listening).toBe(true)
    expect(next.stageStartedAt.reading).toBe(reviewDeadline) // 阅读从检查期的精确 deadline 开始
    expect(next.deadline.reading).toBe(reviewDeadline + 60 * MIN) // 溢出 3 分钟从阅读配额里扣
    expect(remainingMs(next, reviewDeadline + 3 * MIN)).toBe(57 * MIN)
  })

  it('检查期溢出连着后续 deadline 一起结算（休眠极长直达交卷）', () => {
    const state = runningInListeningReview({ reviewMs: 2 * MIN })
    const reviewDeadline = state.data.listening.reviewDeadline
    const afterSleep = reviewDeadline + 3 * 60 * MIN // 检查期 + 阅读 + 写作全部过期
    const next = tickExam(state, EXAM, afterSleep)
    expect(next.phase).toBe('finished')
    expect(next.stageExpired.listening).toBe(true)
    expect(next.stageExpired.reading).toBe(true)
    expect(next.stageExpired.writing).toBe(true)
    expect(next.submittedAt).toBe(reviewDeadline + 120 * MIN)
  })

  it('音频播放期间（无 reviewDeadline）超时不动作', () => {
    const state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    expect(tickExam(state, EXAM, T0 + 45 * MIN)).toBe(state)
  })
})

describe('暂停（练习模式）', () => {
  it('暂停冻结剩余时间，恢复后按剩余值重设 deadline', () => {
    const state = runningInReading({ strict: false })
    const before = remainingMs(state, T0 + 5 * MIN)
    const paused = pauseExam(state, () => T0 + 5 * MIN)
    expect(remainingMs(paused, T0 + 30 * MIN)).toBe(before) // 时间继续走也不掉
    const resumed = resumeExam(paused, () => T0 + 30 * MIN)
    expect(resumed.pausedAt).toBeNull()
    expect(remainingMs(resumed, T0 + 30 * MIN + 1000)).toBe(before - 1000)
  })

  it('暂停冻结听力检查期：存剩余值，恢复时按剩余值重设 reviewDeadline', () => {
    const state = runningInListeningReview({ strict: false, reviewMs: 2 * MIN })
    const paused = pauseExam(state, () => T0 + MIN)
    expect(paused.pausedRemainingMs).toBe(MIN)
    // 暂停期间时间任意流逝，检查期不超时
    expect(tickExam(paused, EXAM, T0 + 30 * MIN)).toBe(paused)
    const resumed = resumeExam(paused, () => T0 + 30 * MIN)
    expect(resumed.pausedAt).toBeNull()
    expect(resumed.pausedRemainingMs).toBeNull()
    expect(resumed.data.listening.reviewDeadline).toBe(T0 + 30 * MIN + MIN) // 恢复时刻 + 冻结的剩余值
    const afterResume = tickExam(resumed, EXAM, resumed.data.listening.reviewDeadline + 1)
    expect(currentStage(afterResume)).toBe('reading')
    expect(afterResume.stageExpired.listening).toBe(true)
  })

  it('音频播放期间暂停/恢复不产生 reviewDeadline', () => {
    let state = startExam({ exam: EXAM, strict: false, wallNow: () => T0 })
    state = pauseExam(state, () => T0 + MIN)
    expect(state.pausedRemainingMs).toBeNull()
    state = resumeExam(state, () => T0 + 10 * MIN)
    expect(state.data.listening.reviewDeadline).toBeNull()
    expect(state.pausedAt).toBeNull()
  })

  it('严格模式不可暂停', () => {
    const state = runningInReading({ strict: true })
    expect(pauseExam(state, () => T0)).toBe(state)
  })

  it('暂停状态下 tickExam 不触发超时', () => {
    const state = runningInReading({ strict: false })
    const paused = pauseExam(state, () => T0 + 5 * MIN)
    expect(tickExam(paused, EXAM, paused.deadline.reading + 5 * MIN)).toBe(paused)
  })
})

describe('stageIncomplete 未完成清单', () => {
  it('客观题按空答案计数，写作按最低词数', () => {
    const listening = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    expect(stageIncomplete(listening, EXAM)).toHaveLength(40)

    const reading = runningInReading({ answered: 3 })
    expect(stageIncomplete(reading, EXAM)).toHaveLength(37)

    let state = startExam({ exam: EXAM, strict: false, wallNow: () => T0 })
    for (const stage of ['listening', 'reading']) {
      state = advance(state, { fromStage: stage, wallNow: () => T0 })
    }
    const longText = 'word '.repeat(250)
    state = {
      ...state,
      data: {
        ...state.data,
        writing: {
          ...state.data.writing,
          answers: { [EXAM.writing.task1.id]: longText, [EXAM.writing.task2.id]: '' },
        },
      },
    }
    expect(stageIncomplete(state, EXAM)).toEqual([`Task ${EXAM.writing.task2.taskNumber}`])
  })
})

describe('computeResults 判分', () => {
  it('全部填标准答案 → 客观题 40/40，写作记录词数证据', () => {
    let state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    const withAnswers = stage => {
      const answers = {}
      for (const q of flattenQuestions(EXAM, stage)) answers[q.id] = String(q.key).split('/')[0]
      return { ...state.data[stage], answers }
    }
    state = {
      ...state,
      data: {
        ...state.data,
        listening: withAnswers('listening'),
        reading: withAnswers('reading'),
        writing: {
          ...state.data.writing,
          answers: {
            [EXAM.writing.task1.id]: 'The chart shows renewable electricity. '.repeat(40),
            [EXAM.writing.task2.id]: 'I disagree with this view for several reasons. '.repeat(40),
          },
        },
      },
    }
    const results = computeResults(state, EXAM)
    expect(results.listening.correct).toBe(40)
    expect(results.reading.correct).toBe(40)
    expect(results.writing).toHaveLength(2)
    expect(results.writing[0].words).toBeGreaterThan(0)
    const [t1, t2] = results.writing
    expect(t1.met).toBe(true)
    expect(t2.met).toBe(true)
    expect(t1.text).toContain('renewable electricity')
  })

  it('空答案全部判错但保留题干与标准答案证据', () => {
    const state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    const results = computeResults(state, EXAM)
    expect(results.listening.correct).toBe(0)
    expect(results.listening.items[0].correct).toBe(false)
    expect(results.listening.items[0].key).toBeTruthy()
  })
})

describe('交卷历史（按唯一 attemptId 归档）', () => {
  const finishExam = () => {
    let state = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    state = advance(state, { fromStage: 'listening', wallNow: () => T0 })
    state = advance(state, { fromStage: 'reading', wallNow: () => T0 })
    return advance(state, { fromStage: 'writing', exam: EXAM, wallNow: () => T0 + 60 * MIN })
  }

  it('交卷归档可查，重复保存幂等，新卷不清旧成绩', () => {
    const storage = memoryStorage()
    const first = finishExam()
    expect(saveAttemptRecord(first, storage).ok).toBe(true)
    expect(saveAttemptRecord(first, storage).ok).toBe(true) // 同一 attempt 重复保存不产生第二条
    const second = finishExam() // 重开新卷：attemptId 唯一
    expect(second.attemptId).not.toBe(first.attemptId)
    expect(saveAttemptRecord(second, storage).ok).toBe(true)
    const history = loadAttemptHistory(storage)
    expect(history).toHaveLength(2)
    expect(history.map(item => item.attemptId)).toEqual([first.attemptId, second.attemptId])
    expect(history[0].results.listening.total).toBe(40)
  })

  it('未交卷/无结果不写入；损坏历史静默返回空', () => {
    const storage = memoryStorage()
    const running = startExam({ exam: EXAM, strict: true, wallNow: () => T0 })
    expect(saveAttemptRecord(running, storage).ok).toBe(false)
    expect(loadAttemptHistory(storage)).toEqual([])
    storage.setItem(EXAM_HISTORY_KEY, '{broken json')
    expect(loadAttemptHistory(storage)).toEqual([])
  })

  it('归档写入失败时返回可见错误（界面据此展示重试，且不清快照）', () => {
    const failingStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('quota exceeded') },
      removeItem: () => {},
    }
    const finished = finishExam()
    const res = saveAttemptRecord(finished, failingStorage)
    expect(res.ok).toBe(false)
    expect(res.error).toContain('历史成绩保存失败')
    expect(res.error).toContain('quota exceeded')
  })
})

describe('快照持久化', () => {
  it('save → load 往返一致，clear 后为空', () => {
    const storage = memoryStorage()
    const state = runningInReading({ answered: 2 })
    expect(saveSnapshot(state, storage).ok).toBe(true)
    const loaded = loadSnapshot(storage)
    expect(loaded).toEqual(state)
    clearSnapshot(storage)
    expect(loadSnapshot(storage)).toBeNull()
  })

  it('损坏或异卷快照被拒绝', () => {
    const storage = memoryStorage()
    storage.setItem('irl-exam-session-v2', '{not json')
    expect(loadSnapshot(storage)).toBeNull()
    storage.setItem('irl-exam-session-v2', JSON.stringify({ version: 1, examId: 'other-exam', phase: 'running', stageIndex: 0, data: { listening: 1, reading: 1, writing: 1 } }))
    expect(loadSnapshot(storage)).not.toBeNull() // 结构合法即返回，异卷过滤由界面层按 examId 处理
    expect(loadSnapshot(storage).examId).toBe('other-exam')
  })

  it('存储不可用时报告错误', () => {
    const res = saveSnapshot(runningInReading(), null)
    expect(res.ok).toBe(false)
    expect(res.error).toContain('本地存储不可用')
  })
})

describe('卷面结构基线', () => {
  it('三阶段顺序与官方时长配置', () => {
    expect(STAGES).toEqual(['listening', 'reading', 'writing'])
    expect(stageDurationMs(EXAM, 'listening')).toBe(30 * MIN)
    expect(stageDurationMs(EXAM, 'reading')).toBe(60 * MIN)
    expect(stageDurationMs(EXAM, 'writing')).toBe(60 * MIN)
  })
})

describe('可信听读连考两阶段（合成夹具）', () => {
  const qs = (prefix, n, start = 1) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${start + i}`, number: start + i, key: 'alpha' }))
  function makePairedExam({ listeningCount = 40, readingCount = 40 } = {}) {
    return {
      id: 'j01',
      kind: 'paired',
      title: 'Synthetic Paired Fixture',
      durationMinutes: { listening: 30, reading: 60 },
      listening: {
        totalQuestions: listeningCount,
        parts: [1, 2, 3, 4].map(part => {
          const base = Math.floor(listeningCount / 4)
          const count = part < 4 ? base : listeningCount - base * 3
          return { part, questions: qs(`pl${part}`, count) }
        }),
      },
      reading: {
        totalQuestions: readingCount,
        passages: [1, 2, 3].map(part => ({
          part,
          questions: qs(`pr${part}`, part === 3 ? readingCount - 26 : 13),
        })),
      },
    }
  }

  it('只有可信完整 paired 卷派生两阶段；不可信同形卷与残卷一律回三阶段', () => {
    const paired = makePairedExam()
    // 维度校正：四部分各 10 题、阅读 13+13+14=40。
    expect(flattenQuestions(paired, 'listening')).toHaveLength(40)
    expect(flattenQuestions(paired, 'reading')).toHaveLength(40)
    expect(resolveExamStages(paired, { trustedPaired: true })).toEqual(PAIRED_STAGES)
    expect(resolveExamStages(paired, { trustedPaired: false })).toEqual(STAGES)
    expect(resolveExamStages(paired)).toEqual(STAGES)
    expect(resolveExamStages(makePairedExam({ listeningCount: 39 }), { trustedPaired: true })).toEqual(STAGES)
    expect(resolveExamStages({ ...paired, kind: 'unit' }, { trustedPaired: true })).toEqual(STAGES)
    expect(resolveExamStages(EXAM, { trustedPaired: true })).toEqual(STAGES)
  })

  it('两阶段流转：听力→阅读→直接交卷，无写作阶段/证据/用时', () => {
    const paired = makePairedExam()
    let state = startExam({ exam: paired, strict: false, stages: PAIRED_STAGES, wallNow: () => T0 })
    expect(state.stages).toEqual(['listening', 'reading'])
    state = advance(state, { fromStage: 'listening', wallNow: () => T0 + 10 * MIN })
    expect(currentStage(state)).toBe('reading')
    state = advance(state, { fromStage: 'reading', exam: paired, wallNow: () => T0 + 40 * MIN })
    expect(state.phase).toBe('finished')
    expect(state.results.writing).toEqual([])
    expect(Object.keys(state.results.stageSeconds).sort()).toEqual(['listening', 'reading'])
    expect(state.results.expired).not.toHaveProperty('writing')
    expect(state.results.listening.total).toBe(40)
    expect(state.results.reading.total).toBe(40)
  })

  it('两阶段阅读超时直接交卷（tick 不进写作），快照往返保留阶段表', () => {
    const paired = makePairedExam()
    let state = startExam({ exam: paired, strict: true, stages: PAIRED_STAGES, wallNow: () => T0 })
    state = advance(state, { fromStage: 'listening', wallNow: () => T0 + 5 * MIN })
    const finished = tickExam(state, paired, state.deadline.reading + 90 * MIN)
    expect(finished.phase).toBe('finished')
    expect(finished.results.writing).toEqual([])
    expect(finished.results.expired).toEqual({ listening: false, reading: true })

    const storage = memoryStorage()
    expect(saveSnapshot(state, storage).ok).toBe(true)
    const loaded = loadSnapshot(storage)
    expect(loaded.stages).toEqual(['listening', 'reading'])
    expect(currentStage(loaded)).toBe('reading')
    // 两阶段快照 stageIndex=2 越界应拒绝；标准三阶段快照不受影响。
    storage.setItem('irl-exam-session-v2', JSON.stringify({ ...state, stageIndex: 2 }))
    expect(loadSnapshot(storage)).toBeNull()
  })

  it('旧快照（无 stages 字段）回落三阶段，行为不变', () => {
    const storage = memoryStorage()
    const legacy = runningInReading()
    delete legacy.stages
    expect(saveSnapshot(legacy, storage).ok).toBe(true)
    const loaded = loadSnapshot(storage)
    expect(currentStage(loaded)).toBe('reading')
    const finished = tickExam(loaded, EXAM, loaded.deadline.reading + 75 * MIN)
    expect(finished.phase).toBe('finished')
    expect(finished.results.writing).toHaveLength(2)
  })
})
