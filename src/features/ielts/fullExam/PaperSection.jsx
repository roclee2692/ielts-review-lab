// 单科练习外壳（PaperSection）：同一张已校验试卷的听力/阅读/写作单项。
// - 直接复用 Listening / Reading / Writing 三个既有舞台与 scoring.js 判分，不使用 iframe；
// - 只写本单科隔离键 `irl-paper-single:v1:<exam.id>:<section>`，绝不触碰整卷快照键；
// - 阅读/写作进入即计时；听力直接挂载真实交互舞台（preview/holdAudio 暂存：只定位首段音频
//   不播放、可浏览/作答），点一次原生「开始听力」在同一手势内显式起播后四段自动连播，
//   非严格模式保留暂停/重播；头部只有计时、暂停/继续、未答、提交、返回一排紧凑控件；
// - 到时与手动提交共用唯一一次结算守卫；返回视为「暂停离开」，进度与剩余时间冻结，
//   重新进入（或刷新）从隔离键恢复；交卷后显示逐题复盘，可重新练习（只清本单科键）。
// - 分篇直达 initialIndex（LocalUnitPicker 零基部分下标）：
//   · 精选听读（kind==='paired' 且整数下标）是真正的单篇练习：只挂该 Part/Passage
//     的纯切片视图（原题号/id/音频条目不变），独立快照键
//     `irl-paper-single:v1:<id>:<section>:slice<index>` 与整卷进度互不串扰，
//     判分总题数即该篇题数；听力仍走 preview/holdAudio 暂存（点「开始听力」前不播放）；
//   · 其余旧卷（含 unit/full/无 kind）沿用原直达跳转：仅改写 data.index 并落盘标记，
//     已存答案/计时/阶段原样保留，同一目标刷新后凭标记不覆盖用户此后浏览的位置；
// - 本地听力计时以清单实际总时长（各段 durationSec 之和 + 检查期，显式 0 保留）
//   为准优先于名义分钟数，手动重播不被旧 deadline 半路切断（见 patch）；
// - 真实本地卷（isSyntheticSample !== true）的听/读交卷后直接全高挂载真实 StudyReview
//   （懒加载：提交前模块与生词标记绝不进入考中界面），外壳头部是唯一的标题+统计行
//   （返回试卷 / 互斥的正确·错·未答·用时 / 重新练习），StudyReview 以 embedded 挂载
//   只保留一条工具行，不再有第二条摘要栏；合成样卷与写作维持原紧凑结果列表。
//   写作 data.plans 经通用 patch 收集（计划与作文草稿分键、不计词数）。单科为自由练习：
//   写作以非 strict 挂载，默认展开可打字的引导计划；strict 全模考的空白便笺口径归
//   ExamRunner 持有，本外壳不放宽、也不改 IME/存储/词数口径。
//   交卷统计仍为唯一标题行：完整 40 题的听/读在同一行追加估分（见 estimatedBandLabel）。

import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Listening from './Listening.jsx'
import Reading from './Reading.jsx'
import Writing, { normalizeWritingTasks } from './Writing.jsx'
import { countWords, isCorrectAnswer, scoreSection, writingEvidence } from './scoring.js'
import { flattenQuestions, stageDurationMs } from './conductor.js'
import {
  actualListeningDurationMs,
  createPairedSlice,
  manifestPartDurationMs,
  manifestReviewDurationMs,
} from './slicePractice.js'
import { rawToBand } from '../core/bands.js'
import './PaperSection.css'

const SECTIONS = new Set(['listening', 'reading', 'writing'])
const SECTION_LABELS = { listening: '听力', reading: '阅读', writing: '写作' }
const SNAPSHOT_PREFIX = 'irl-paper-single:v1:'

// 懒加载真实复盘组件：仅交卷后的结果区引用它，考中（严格）绝不触发模块加载，
// 生词标记/译文/答案解析因此不可能提前出现在考中界面。加载或渲染失败时由
// 错误边界回落到本文件原有紧凑结果列表，成绩与重练入口不丢失。
const StudyReview = lazy(() => import('./StudyReview.jsx'))

class StudyReviewBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    // 静默回落到原结果列表：复盘模块异常绝不能让已交卷成绩页白屏
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

// 真实本地卷：内置/导入卷均显式标记 isSyntheticSample:false；未标记的本地卷
// （如精选听读）同样按真实卷复盘。仅明确的合成样卷保留原紧凑列表口径。
function isRealLocalExam(exam) {
  return exam?.isSyntheticSample !== true
}

const ESTIMATED_BAND_TOOLTIP = '仅供练习参考，实际换算随试卷而异'

// 仅完整 40 题的听力/阅读估分：分篇（unit）与写作绝不给估分；换算走 core/bands 既有锚点，
// 不按卷面总题数声明、只认实际判分的 total/correct。
function estimatedBandLabel(section, correct, total) {
  if (total !== 40 || !Number.isInteger(correct) || correct < 0 || correct > 40) return null
  if (section !== 'listening' && section !== 'reading') return null
  try {
    return `估分 ${rawToBand(section === 'listening' ? 'listening' : 'reading-academic', correct).toFixed(1)}`
  } catch {
    return null
  }
}

function durationMsFor(exam, section) {
  // 本地听力：清单实际时长（每段 durationSec 之和 + 检查期，显式 0 照单保留）
  // 优先于名义分钟数——真实录音可达 33+ 分钟，拿 30 分钟名义值计时会在
  // 第三、四段播途中被自动交卷切断。任一段缺真实时长时回落名义回退链。
  // 阅读/写作口径不变（分篇阅读的单篇预算已由切片的 durationMinutes 折算）。
  if (section === 'listening') {
    const actualMs = actualListeningDurationMs(exam?.audioManifest)
    if (actualMs != null) return actualMs
  }
  const explicit = Number(exam?.durationMinutes?.[section])
  if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit * 60_000)
  return stageDurationMs(exam, section)
}

// 手动重播的补时（毫秒）：单科自由练习里用户点 Replay/Play part 重听一段时，
// 旧 deadline 若已不足以覆盖这一遍就会中途切断。只认舞台 patch 的两个可靠
// 信号且各恰好触发一次（触发后 data 已翻转，再次 patch 不重复补时）：
// ① audioDone 由真翻假（播完后重播，此时 effective.audioDone=false）；
// ② 同段或更早段的 audioCursor 归零重播（offsetSec 0 且上一游标偏移 >0）。
// 顺序自动换段（下一 Part、offset 0）与恢复入场（游标原位）都不补时。
// 补时量 = 该段清单时长 + 检查期；无清单时长的卷不补（沿用原 deadline）。
function replayExtensionMs(exam, section, base, effective) {
  if (section !== 'listening' || !base?.started || !effective) return 0
  const prev = base.data ?? {}
  const partNumber = Math.floor(Number(effective.audioCursor?.part))
  if (!Number.isFinite(partNumber) || partNumber < 1) return 0
  const partMs = manifestPartDurationMs(exam?.audioManifest, partNumber)
  if (partMs == null) return 0
  const finishedReplay = prev.audioDone === true && effective.audioDone === false
  const prevOffset = Number(prev.audioCursor?.offsetSec)
  const prevPart = Math.floor(Number(prev.audioCursor?.part))
  const restartReplay = !finishedReplay
    && Number(effective.audioCursor?.offsetSec) === 0
    && Number.isFinite(prevOffset) && prevOffset > 0
    && Number.isFinite(prevPart) && partNumber <= prevPart
  if (!finishedReplay && !restartReplay) return 0
  return partMs + manifestReviewDurationMs(exam?.audioManifest)
}

function createDefaultData(exam, section) {
  if (section === 'writing') {
    const answers = {}
    for (const task of normalizeWritingTasks(exam)) answers[task.id] = ''
    // plans 与 answers 分键：Writing 经通用 patch 送来的 { plans } 原样收集进快照，
    // 恢复时由 loadInitialSnapshot 的默认合并保留，绝不计入词数或写作证据。
    return { answers, flags: {}, index: 0, plans: {} }
  }
  if (section === 'listening') {
    return { answers: {}, flags: {}, index: 0, audioCursor: null, audioDone: false, reviewDeadline: null }
  }
  return { answers: {}, flags: {}, notes: {}, marks: {}, index: 0, split: 50, size: 17 }
}

function freshSnapshot(exam, section, durationMs, sliceIndex = null) {
  const running = section !== 'listening'
  return {
    version: 1,
    examId: exam?.id ?? '',
    examTitle: exam?.title ?? '',
    section,
    sliceIndex,
    phase: 'running',
    started: running,
    deadline: running ? Date.now() + durationMs : null,
    remainingMs: null,
    pausedAt: null,
    submittedAt: null,
    expired: false,
    data: createDefaultData(exam, section),
    results: null,
  }
}

// 判分结果形状与 conductor/scoring 对齐：听/读为 scoreSection 结果，写作为 writingEvidence 数组。
// answerGroup 成对题为「either-order」：两空键不同、顺序可交换计分（各 1 分）。
// scoreSection 按题号直判会误杀交换填法，这里在其结果上做成对校正：
// 两题答案与对方的键互相吻合时两题皆对，其余情形保持直判结果不变。
function computeSectionResults(exam, section, data) {
  if (section === 'writing') {
    const tasks = normalizeWritingTasks(exam)
    if (Array.isArray(exam?.writing?.tasks)) {
      return tasks.map((task) => {
        const text = String(data?.answers?.[task.id] ?? '')
        const words = countWords(text)
        return {
          id: task.id,
          taskNumber: task.taskNumber,
          title: task.title,
          prompt: task.prompt,
          text,
          words,
          minWords: task.minWords,
          met: words >= task.minWords,
        }
      })
    }
    return writingEvidence(exam?.writing, data?.answers ?? {})
  }
  const questions = flattenQuestions(exam, section)
  const scored = scoreSection(questions, data?.answers ?? {})
  const items = scored.items.map((item) => ({ ...item }))
  const byId = new Map(questions.map((q, index) => [q.id, { q, index }]))
  const groups = new Map()
  for (const q of questions) {
    const group = typeof q.answerGroup === 'string' ? q.answerGroup.trim() : ''
    if (!group) continue
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(q)
  }
  for (const members of groups.values()) {
    if (members.length !== 2) continue
    const [qa, qb] = members
    const answerA = data?.answers?.[qa.id] ?? ''
    const answerB = data?.answers?.[qb.id] ?? ''
    if (isCorrectAnswer(qa, answerB) && isCorrectAnswer(qb, answerA)) {
      items[byId.get(qa.id).index].correct = true
      items[byId.get(qb.id).index].correct = true
    }
  }
  return { ...scored, items, correct: items.filter((item) => item.correct).length }
}

function loadInitialSnapshot(exam, section, key, durationMs, sliceIndex = null) {
  const fresh = freshSnapshot(exam, section, durationMs, sliceIndex)
  if (!key) return fresh
  const parsed = (() => {
    try {
      const raw = globalThis.localStorage?.getItem(key)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  })()
  if (
    !parsed || parsed.version !== 1 || parsed.examId !== exam?.id || parsed.section !== section
    || !parsed.data || typeof parsed.data !== 'object'
    || !['running', 'paused', 'finished'].includes(parsed.phase)
    // 分篇键里躺着别的篇下标的快照（或无下标冒充的旧快照）绝不串用。
    || (sliceIndex != null && parsed.sliceIndex !== sliceIndex)
  ) {
    return fresh
  }
  let snap = {
    ...fresh,
    ...parsed,
    data: { ...createDefaultData(exam, section), ...parsed.data },
    started: section === 'listening' ? Boolean(parsed.started) : true,
  }
  // 恢复时先按墙钟结算过期：计时中离开太久直接落到成绩页，绝不把过期状态挂给舞台。
  if (snap.phase === 'running' && snap.started && snap.deadline != null && Date.now() >= snap.deadline) {
    snap = {
      ...snap,
      phase: 'finished',
      deadline: null,
      remainingMs: 0,
      submittedAt: snap.submittedAt ?? snap.deadline,
      expired: true,
      // 到时结算：实际用时即本节配额（暂停已通过 deadline 前移扣除，不虚报）
      elapsedMs: typeof snap.elapsedMs === 'number' ? snap.elapsedMs : durationMs,
      results: snap.results ?? computeSectionResults(exam, section, snap.data),
    }
  }
  if (snap.phase === 'paused' && snap.remainingMs == null) {
    snap = { ...snap, remainingMs: durationMs }
  }
  if (snap.phase === 'finished' && !snap.results) {
    snap = { ...snap, results: computeSectionResults(exam, section, snap.data) }
  }
  return snap
}

function groupCountFor(exam, section) {
  if (section === 'listening') return Array.isArray(exam?.listening?.parts) ? exam.listening.parts.length : 0
  if (section === 'reading') return Array.isArray(exam?.reading?.passages) ? exam.reading.passages.length : 0
  if (section === 'writing') return normalizeWritingTasks(exam).length
  return 0
}

// 分篇直达跳转：把已加载（或新建）的快照指向目标部分，并把本次目标记进 data.appliedInitialIndex。
// - 已交卷快照不改（成绩页优先）；同一目标已应用过则原样返回——刷新后保留用户此后浏览的位置，
//   已存答案与计时（deadline/pausedAt 等）全程不触碰；新目标才再次改写 index 并重新标记。
function applyInitialJump(snap, exam, section, initialIndex) {
  if (!snap || !Number.isInteger(initialIndex) || initialIndex < 0) return snap
  if (snap.phase === 'finished') return snap
  if (snap.data?.appliedInitialIndex === initialIndex) return snap
  const count = groupCountFor(exam, section)
  if (count <= 0) return snap
  return {
    ...snap,
    data: {
      ...snap.data,
      index: Math.min(initialIndex, count - 1),
      appliedInitialIndex: initialIndex,
    },
  }
}

const fmtClock = (totalSec) => {
  const s = Math.max(0, Math.ceil(Number(totalSec) || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const mm = String(m).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${String(r).padStart(2, '0')}` : `${mm}:${String(r).padStart(2, '0')}`
}

const hasAnswer = (value) => String(value ?? '').trim() !== ''

function remainingLabel(exam, section, data) {
  if (section === 'writing') {
    const tasks = normalizeWritingTasks(exam)
    const short = tasks.filter(
      (task) => countWords(data?.answers?.[task.id] ?? '') < (task.minWords ?? 0),
    ).length
    return `未达标 ${short} 篇`
  }
  const questions = flattenQuestions(exam, section)
  const unanswered = questions.filter((q) => !hasAnswer(data?.answers?.[q.id])).length
  return `未答 ${unanswered}`
}

export default function PaperSection({ exam: sourceExam, section, initialIndex, onBack }) {
  const valid = Boolean(sourceExam?.id) && SECTIONS.has(section)
  const sectionLabel = SECTION_LABELS[section] ?? '科目'
  const normalizedInitialIndex = Number.isInteger(initialIndex) && initialIndex >= 0 ? initialIndex : undefined
  // 精选听读分篇（kind==='paired' + 整数下标）：只挂选中部分/篇的切片视图，后续
  // 判分/计时/舞台一律走切片副本；其余情形 slice 为 null、exam 原样不变。
  const slice = useMemo(
    () => (valid ? createPairedSlice(sourceExam, section, normalizedInitialIndex) : null),
    [sourceExam, section, normalizedInitialIndex, valid],
  )
  const exam = slice ? slice.exam : sourceExam
  const sliceIndex = slice ? slice.index : null
  const durationMs = useMemo(
    () => (valid ? durationMsFor(exam, section) : 0),
    [exam, section, valid],
  )
  // 分篇快照键在整卷单科键后加 `:slice<index>` 命名空间：同卷同科不同篇、
  // 与整卷进度互不覆盖；其余情形键形逐字不变（含 unit 既有进度键）。
  const storageKey = valid
    ? `${SNAPSHOT_PREFIX}${sourceExam.id}:${section}${slice ? `:slice${slice.index}` : ''}`
    : null
  const jumpIdentity = `${storageKey}|${normalizedInitialIndex ?? ''}`

  const [snapshot, setSnapshot] = useState(() => {
    if (!valid) return null
    const loaded = loadInitialSnapshot(exam, section, storageKey, durationMs, sliceIndex)
    // 切片篇内只有一组、index 恒 0，不走整卷直达跳转；旧卷直达口径不变。
    return slice ? loaded : applyInitialJump(loaded, exam, section, normalizedInitialIndex)
  })
  const [now, setNow] = useState(() => Date.now())
  const [saveError, setSaveError] = useState(null)
  const [retryEpoch, setRetryEpoch] = useState(0)
  const snapshotRef = useRef(snapshot)
  const submittedRef = useRef(Boolean(snapshot && snapshot.phase === 'finished'))
  const stageFlushRef = useRef(null)

  // 父层切换试卷/科目时本组件可能不卸载（仅深链参数变化）：按隔离键身份重置，
  // 渲染期调整 state，后续渲染即以新单科快照为准，绝不串科/串卷。
  // 同一卷/科下 initialIndex 变化（新的分篇直达目标）同样在此重定位：
  // 从隔离键重载快照（已存答案/计时俱在）再应用跳转，绝不新建快照丢进度。
  const [prevIdentity, setPrevIdentity] = useState(jumpIdentity)
  if (jumpIdentity !== prevIdentity) {
    setPrevIdentity(jumpIdentity)
    const loaded = valid ? loadInitialSnapshot(exam, section, storageKey, durationMs, sliceIndex) : null
    const initial = loaded
      ? (slice ? loaded : applyInitialJump(loaded, exam, section, normalizedInitialIndex))
      : null
    setSnapshot(initial)
    snapshotRef.current = initial
    submittedRef.current = Boolean(initial && initial.phase === 'finished')
    stageFlushRef.current = null
    setSaveError(null)
    setRetryEpoch(0)
  }

  const persist = useCallback((snap) => {
    if (!storageKey || !snap) return true
    try {
      globalThis.localStorage?.setItem(storageKey, JSON.stringify(snap))
      return true
    } catch (error) {
      setSaveError(`保存失败：${error?.message ?? String(error)}`)
      return false
    }
  }, [storageKey])

  // 唯一写入口：同步更新 ref（供 flush/交卷在 setState 前读到最新草稿）、state 与隔离键。
  const commit = useCallback((next) => {
    snapshotRef.current = next
    setSnapshot(next)
    if (persist(next)) setSaveError((prev) => (prev ? null : prev))
    return next
  }, [persist])

  // 挂载（或切换卷/科/直达目标）即把初始快照落盘（含恢复结算与跳转标记），
  // 保证未作答时刷新也能恢复计时状态与直达位置。
  useEffect(() => {
    if (snapshotRef.current) persist(snapshotRef.current)
  }, [storageKey, persist, jumpIdentity])

  const patch = useCallback((partial) => {
    if (!valid || !partial || typeof partial !== 'object') return
    const base = snapshotRef.current
    if (!base || base.phase === 'finished') return
    let effective = partial
    if (base.phase === 'paused') {
      // 暂停冻结作答：舞台控件多已禁用，但 Listening 的题面输入未禁用，
      // 故在写入口剥掉 answers/flags，只放行位置/游标类内部键。
      effective = { ...partial }
      delete effective.answers
      delete effective.flags
      if (Object.keys(effective).length === 0) return
    }
    const next = { ...base, data: { ...base.data, ...effective } }
    // 手动重播补时（恰好一次，见 replayExtensionMs）：把 deadline / 暂停剩余
    // 抬升到至少能覆盖这一遍重播 + 检查期，旧值更宽时保留旧值绝不缩短。
    const extensionMs = replayExtensionMs(exam, section, base, effective)
    if (extensionMs > 0) {
      if (base.phase === 'paused' && base.started) {
        next.remainingMs = Math.max(base.remainingMs ?? durationMs, extensionMs)
      } else if (base.deadline != null) {
        next.deadline = Math.max(base.deadline, Date.now() + extensionMs)
      }
    }
    commit(next)
  }, [commit, durationMs, exam, section, valid])

  // Writing 的同步落盘与普通 patch 同源：answers 对象引用原样保留，供其回声识别。
  const syncCommit = useCallback((partial) => {
    patch(partial)
  }, [patch])

  const flushWriting = useCallback(() => {
    try {
      stageFlushRef.current?.()
    } catch {
      // 冲刷失败不阻断交卷/离开：已落盘的持久草稿仍在隔离键中。
    }
  }, [])

  // 手动提交与到时自动交卷的唯一结算点：守卫 ref 保证恰好一次，
  // 先同步冲刷写作草稿再判分，成绩定格后 patch 一律拒写。
  const submitOnce = useCallback((expired = false) => {
    if (!valid || submittedRef.current) return
    const base = snapshotRef.current
    if (!base || base.phase === 'finished') return
    submittedRef.current = true
    flushWriting()
    const latest = snapshotRef.current
    if (!latest || latest.phase === 'finished') return
    // 实际用时（毫秒）在结算瞬间定格：配额 − 剩余（deadline 已含暂停前移，
    // 故暂停时长不计入）；未开始的听力为 0。绝不按配额假报提前交卷的用时。
    const submitAt = Date.now()
    const started = section === 'listening' ? Boolean(latest.started) : true
    const remainingAtSubmit = latest.deadline != null
      ? Math.max(0, latest.deadline - submitAt)
      : null
    const elapsedMs = started
      ? (remainingAtSubmit != null ? Math.max(0, durationMs - remainingAtSubmit) : durationMs)
      : 0
    commit({
      ...latest,
      phase: 'finished',
      started,
      deadline: null,
      remainingMs: 0,
      pausedAt: null,
      submittedAt: submitAt,
      elapsedMs,
      expired: Boolean(expired),
      results: computeSectionResults(exam, section, latest.data),
    })
  }, [commit, durationMs, exam, flushWriting, section, valid])
  const submitOnceRef = useRef(submitOnce)
  submitOnceRef.current = submitOnce

  const snapshotPhase = snapshot?.phase
  const snapshotStarted = snapshot?.started
  useEffect(() => {
    if (!valid || snapshotPhase !== 'running' || !snapshotStarted) return undefined
    const beat = () => {
      setNow(Date.now())
      const base = snapshotRef.current
      if (base?.phase === 'running' && base.deadline != null && Date.now() >= base.deadline) {
        submitOnceRef.current(true)
      }
    }
    beat()
    const id = setInterval(beat, 1000)
    window.addEventListener('focus', beat)
    document.addEventListener('visibilitychange', beat)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', beat)
      document.removeEventListener('visibilitychange', beat)
    }
  }, [snapshotPhase, snapshotStarted, valid])

  const pauseNow = useCallback(() => {
    const base = snapshotRef.current
    if (!base || base.phase !== 'running') return
    flushWriting()
    const latest = snapshotRef.current
    // 未开始的听力也可暂停（冻结未起算的计时，继续后仍停在预览态等「开始听力」）。
    const remaining = latest.started && latest.deadline != null
      ? Math.max(0, latest.deadline - Date.now())
      : (latest.remainingMs ?? durationMs)
    commit({
      ...latest,
      phase: 'paused',
      deadline: null,
      remainingMs: remaining,
      pausedAt: Date.now(),
    })
  }, [commit, durationMs, flushWriting])

  const resumeNow = useCallback(() => {
    const base = snapshotRef.current
    if (!base || base.phase !== 'paused') return
    const at = Date.now()
    const pausedFor = base.pausedAt != null ? Math.max(0, at - base.pausedAt) : 0
    let data = base.data
    // 听力检查期 deadline 同步前移暂停时长，避免恢复后被瞬间判过期。
    if (section === 'listening' && typeof data?.reviewDeadline === 'number' && pausedFor > 0) {
      data = { ...data, reviewDeadline: data.reviewDeadline + pausedFor }
    }
    commit({
      ...base,
      phase: 'running',
      // 未开始的听力恢复为未开始态（计时仍在「开始听力」时起算），其余按冻结剩余重设 deadline。
      deadline: base.started ? at + (base.remainingMs ?? durationMs) : null,
      remainingMs: null,
      pausedAt: null,
      data,
    })
    setNow(at)
  }, [commit, durationMs, section])

  const startListening = useCallback(() => {
    const base = snapshotRef.current
    if (!base || base.phase === 'finished' || base.started) return
    commit({
      ...base,
      phase: 'running',
      started: true,
      deadline: Date.now() + durationMs,
      remainingMs: null,
      pausedAt: null,
    })
    setNow(Date.now())
  }, [commit, durationMs])

  // 返回 = 暂停离开：先冲刷草稿并冻结计时落盘，再交给父层切走；成品（已交卷）直接离开。
  const handleBack = useCallback(() => {
    const base = snapshotRef.current
    if (base && base.phase === 'running') {
      if (base.started) {
        pauseNow()
      } else {
        commit({
          ...base,
          phase: 'paused',
          remainingMs: base.remainingMs ?? durationMs,
          pausedAt: Date.now(),
        })
      }
    }
    if (typeof onBack === 'function') onBack()
  }, [commit, durationMs, onBack, pauseNow])

  const retry = useCallback(() => {
    if (!valid) return
    flushWriting()
    try {
      if (storageKey) globalThis.localStorage?.removeItem(storageKey)
    } catch {
      // 存储不可用时仍在内存重置；下一次 commit 会重新尝试落盘。
    }
    submittedRef.current = false
    stageFlushRef.current = null
    setSaveError(null)
    // 重练仍落在本次目标上：切片留在本篇单篇视图，旧卷直达仍跳到目标部分。
    commit(slice
      ? freshSnapshot(exam, section, durationMs, sliceIndex)
      : applyInitialJump(freshSnapshot(exam, section, durationMs), exam, section, normalizedInitialIndex))
    setNow(Date.now())
    setRetryEpoch((n) => n + 1)
  }, [commit, exam, flushWriting, durationMs, normalizedInitialIndex, section, slice, sliceIndex, storageKey, valid])

  const retrySave = useCallback(() => {
    if (persist(snapshotRef.current)) setSaveError(null)
  }, [persist])

  if (!valid) {
    return (
      <div className="ps-root">
        <section className="ps-fallback" aria-label="单科练习不可用">
          <p>该科目暂不可用。</p>
          {typeof onBack === 'function' && (
            <button type="button" className="ps-btn" onClick={onBack}>返回</button>
          )}
        </section>
      </div>
    )
  }

  const finished = snapshot.phase === 'finished'
  const paused = snapshot.phase === 'paused'
  const started = section === 'listening' ? Boolean(snapshot.started) : true
  const remainingMs = finished
    ? 0
    : paused
      ? (snapshot.remainingMs ?? durationMs)
      : !started
        ? durationMs
        : snapshot.deadline != null
          ? Math.max(0, snapshot.deadline - now)
          : durationMs
  const remainingSec = Math.ceil(remainingMs / 1000)
  // 一等进度指示（听/读）：已答/总题数与紧邻的「未答」互补，不改变原有未答口径。
  const progress = !finished && section !== 'writing'
    ? (() => {
        const questions = flattenQuestions(exam, section)
        return {
          done: questions.filter((q) => hasAnswer(snapshot.data?.answers?.[q.id])).length,
          total: questions.length,
        }
      })()
    : null
  const stageProps = {
    exam,
    // 单科自由练习：听力保留重播、写作走非 strict 引导计划（可打字的字段计划，
    // data.plans 仍分键收集、不计词数）；阅读保持原 strict 口径（其舞台未用该值）。
    // strict 全模考规则由 ExamRunner 按整卷 strict 持有，此处不触碰。
    strict: section === 'reading',
    data: snapshot.data,
    patch,
    paused,
    volume: 1,
  }
  // 交卷后真实复盘的唯一标题+统计行：互斥的正确/已答错/未答（之和为总题数，用时只报实际 elapsedMs）。
  const finishedReview = finished && section !== 'writing' && isRealLocalExam(exam)
  const finishedStats = finishedReview
    ? (() => {
        const res = snapshot.results ?? computeSectionResults(exam, section, snapshot.data)
        const items = Array.isArray(res?.items) ? res.items : []
        const correct = items.length > 0
          ? items.filter((it) => it.correct).length
          : (Number(res?.correct) || 0)
        const blank = items.filter((it) => !hasAnswer(it.answer)).length
        const wrong = items.filter((it) => !it.correct && hasAnswer(it.answer)).length
        const total = items.length > 0 ? items.length : (Number(res?.total) || 0)
        const elapsedSec = elapsedSecondsFor(snapshot, exam, section)
        return {
          text: `正确 ${correct}/${total} · 错 ${wrong} · 未答 ${blank}`
            + (elapsedSec != null ? ` · 用时 ${fmtClock(elapsedSec)}` : ''),
          band: estimatedBandLabel(section, correct, total),
        }
      })()
    : null

  return (
    <div
      className="ps-root"
      data-section={section}
      data-phase={snapshot.phase}
      data-initial-index={normalizedInitialIndex ?? undefined}
      data-practice-slice={slice ? slice.index : undefined}
    >
      <header className="ps-header">
        {/* 交卷后离开目标明确为试卷列表：文案用「返回试卷」，与考中暂停离开的「返回」区分 */}
        <button type="button" className="ps-btn" onClick={handleBack}>{finished ? '返回试卷' : '返回'}</button>
        <span className="ps-title" title={exam.title}>
          {sectionLabel} · {exam.title}
        </span>
        {!finished && (
          <>
            <span
              className="ps-timer"
              role="timer"
              aria-label={`剩余时间 ${fmtClock(remainingSec)}`}
              data-low={remainingSec <= 300 && started && !paused || undefined}
            >
              {fmtClock(remainingSec)}
            </span>
            {paused ? (
              <button type="button" className="ps-btn" onClick={resumeNow}>继续</button>
            ) : (
              <button
                type="button"
                className="ps-btn"
                disabled={paused}
                onClick={pauseNow}
              >
                暂停
              </button>
            )}
            <span className="ps-remaining">{remainingLabel(exam, section, snapshot.data)}</span>
            {progress && (
              <span className="ps-progress" data-testid="ps-progress">
                {`已答 ${progress.done}/${progress.total}`}
              </span>
            )}
            <button type="button" className="ps-btn ps-btn-primary" onClick={() => submitOnce(false)}>
              提交
            </button>
          </>
        )}
        {finishedReview && finishedStats && (
          <>
            <span className="ps-header-stats" aria-label="成绩统计">{finishedStats.text}{finishedStats.band && (<> · <span className="ps-estimated-band" title={ESTIMATED_BAND_TOOLTIP}>{finishedStats.band}</span></>)}</span>
            {snapshot.expired && <span className="ps-results-expired">时间到，自动交卷</span>}
            <button type="button" className="ps-btn ps-btn-primary" onClick={retry}>重新练习</button>
          </>
        )}
      </header>

      {saveError && (
        <div className="ps-saveerror" role="alert">
          <span>{saveError}</span>
          <button type="button" className="ps-btn" onClick={retrySave}>重试保存</button>
        </div>
      )}

      {finished ? (
        section !== 'writing' && isRealLocalExam(exam) ? (
          <StudyReviewResult
            exam={exam}
            section={section}
            snapshot={snapshot}
            onBack={handleBack}
            onRetry={retry}
          />
        ) : (
          <ResultsView
            exam={exam}
            section={section}
            snapshot={snapshot}
            onBack={handleBack}
            onRetry={retry}
          />
        )
      ) : (
        <main className="ps-stage">
          {section === 'reading' && (
            <Reading
              key={`reading-${retryEpoch}`}
              {...stageProps}
              remaining={remainingSec}
              onComplete={() => submitOnce(true)}
            />
          )}
          {section === 'writing' && (
            <Writing
              key={`writing-${retryEpoch}`}
              {...stageProps}
              syncCommit={syncCommit}
              stageFlushRef={stageFlushRef}
            />
          )}
          {section === 'listening' && (
            <Listening
              key={`listening-${retryEpoch}`}
              {...stageProps}
              preview={!started}
              holdAudio
              onPreviewStart={startListening}
              onComplete={() => submitOnce(true)}
            />
          )}
          {paused && (
            <div className="ps-paused-veil" role="status">
              <span>已暂停</span>
            </div>
          )}
        </main>
      )}
    </div>
  )
}

function answerText(value) {
  const text = String(value ?? '').trim()
  return text === '' ? '（未作答）' : String(value)
}

// 交卷后真实复盘（仅真实本地卷的听/读）：直接全高挂载 StudyReview，不经中间长表。
// 外壳头部是唯一的标题+统计行（返回试卷 / 成绩 / 重新练习），故本层不另加摘要栏、
// 也不向 StudyReview 传 onBack（embedded 只留工具行，避免双导航与重复标题）。模块加载/
// 渲染失败时错误边界回落到下方原 ResultsView 紧凑列表，分数与重练不丢失。
function elapsedSecondsFor(snapshot, exam, section) {
  if (snapshot && typeof snapshot.elapsedMs === 'number' && Number.isFinite(snapshot.elapsedMs)) {
    return Math.round(Math.max(0, snapshot.elapsedMs) / 1000)
  }
  if (snapshot?.expired) return Math.round(durationMsFor(exam, section) / 1000)
  return undefined
}

function StudyReviewResult({ exam, section, snapshot, onBack, onRetry }) {
  const results = snapshot.results ?? computeSectionResults(exam, section, snapshot.data)
  const elapsedSeconds = elapsedSecondsFor(snapshot, exam, section)
  return (
    <div className="ps-review-wrap">
      <div className="ps-review-host">
        <StudyReviewBoundary
          fallback={<ResultsView exam={exam} section={section} snapshot={snapshot} onBack={onBack} onRetry={onRetry} suppressEstimatedBand />}
        >
          <Suspense fallback={<p className="ps-review-loading">正在载入复盘…</p>}>
            <StudyReview
              exam={exam}
              section={section}
              results={results}
              data={snapshot.data}
              elapsedSeconds={elapsedSeconds}
              embedded
            />
          </Suspense>
        </StudyReviewBoundary>
      </div>
    </div>
  )
}

// 原紧凑结果列表：合成样卷、写作与复盘加载失败回落时使用（不再作为真实本地卷听/读的中间页）。
function ResultsView({ exam, section, snapshot, onBack, onRetry, suppressEstimatedBand = false }) {
  const label = SECTION_LABELS[section]
  const results = snapshot.results
  // 合成样卷走本紧凑列表时，完整 40 题的听/读在得分卡内追加估分（同一卡片、不另起标题行）；
  // 复盘加载失败回落时外壳头部已显示估分，故 suppressEstimatedBand 避免同一行重复。
  const bandLabel = !suppressEstimatedBand && section !== 'writing'
    ? estimatedBandLabel(section, Number(results?.correct) || 0, Number(results?.total) || 0)
    : null
  return (
    <section className="ps-results" aria-label={`${label}结果`}>
      <header className="ps-results-head">
        <h2>{label}结果</h2>
        <span className="ps-results-title">{exam.title}</span>
        {snapshot.expired && <span className="ps-results-expired">时间到，自动交卷</span>}
      </header>

      {section === 'writing' ? (
        <>
          <div className="ps-scorecards">
            {(Array.isArray(results) ? results : []).map((task) => (
              <div className="ps-scorecard" key={task.id}>
                <span>Task {task.taskNumber}</span>
                <strong>{task.words}/{task.minWords} 词</strong>
                <span data-met={task.met || undefined}>{task.met ? '达标' : '未达标'}</span>
              </div>
            ))}
          </div>
          {(Array.isArray(results) ? results : []).map((task) => (
            <article className="ps-writing-review" key={task.id}>
              <h3>Task {task.taskNumber} · {task.words}/{task.minWords} 词 · {task.met ? '达标' : '未达标'}</h3>
              <p className="ps-writing-prompt">{task.prompt}</p>
              <pre className="ps-writing-text">{task.text === '' ? '（未作答）' : task.text}</pre>
            </article>
          ))}
        </>
      ) : (
        <>
          <div className="ps-scorecards">
            <div className="ps-scorecard">
              <span>{label}得分</span>
              <strong>{results?.correct ?? 0}/{results?.total ?? 0}</strong>
              {bandLabel && <span className="ps-scorecard-band" title={ESTIMATED_BAND_TOOLTIP}>{bandLabel}</span>}
            </div>
          </div>
          <ol className="ps-review-list">
            {(results?.items ?? []).map((item) => (
              <li key={item.id} className="ps-review-item" data-correct={item.correct || undefined}>
                <span className="ps-review-num">{item.number}</span>
                <span className="ps-review-prompt">{item.prompt}</span>
                <span>你的答案：{answerText(item.answer)}</span>
                <span>正确答案：{item.key}</span>
                <span data-result={item.correct ? 'correct' : 'wrong'}>{item.correct ? '对' : '错'}</span>
                {item.explanation ? <span className="ps-review-explanation">{item.explanation}</span> : null}
              </li>
            ))}
          </ol>
        </>
      )}

      <div className="ps-results-actions">
        <button type="button" className="ps-btn ps-btn-primary" onClick={onRetry}>重新练习</button>
        <button type="button" className="ps-btn" onClick={onBack}>返回</button>
      </div>
    </section>
  )
}
