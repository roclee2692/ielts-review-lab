import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import React from 'react'
import Listening from './Listening.jsx'
import Reading from './Reading.jsx'
import Writing from './Writing.jsx'
import ListeningDeviceCheck from './ListeningDeviceCheck.jsx'
import FullExamBar from './FullExamBar.jsx'
import { LISTENING_AUDIO_MANIFEST as AUDIO_MANIFEST } from './audioManifest.js'
import { C14_T1_SAMPLE_EXAM as DEFAULT_EXAM } from '../cambridge/c14t1Sample.js'
import { isBundledPaper } from './paperLibrary.js'
import {
  STAGES,
  STAGE_LABELS,
  resolveExamStages,
  stagesForState,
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
  EXAM_SNAPSHOT_KEY,
} from './conductor.js'
import { createExamLock } from './sessionLock.js'
import { rawToBand } from '../core/bands.js'
import './runner.css'

const ESTIMATED_BAND_TOOLTIP = '仅供练习参考，实际换算随试卷而异'

// 仅完整 40 题的听力/阅读在成绩卡内追加估分：写作卡与不足 40 题的卷绝不估分；
// 换算走 core/bands 既有锚点，只认实际判分的 total/correct。
function estimatedBandLabel(section, correct, total) {
  if (total !== 40 || !Number.isInteger(correct) || correct < 0 || correct > 40) return null
  if (section !== 'listening' && section !== 'reading') return null
  try {
    return `估分 ${rawToBand(section === 'listening' ? 'listening' : 'reading-academic', correct).toFixed(1)}`
  } catch {
    return null
  }
}

// E3 正在编写 EvidencePanel.jsx（仅结果页使用）；文件就绪前优雅降级为不渲染，不阻塞成绩展示。
// 懒加载只能兜住 import 失败，兜不住渲染期抛错（如兄弟模块仍在开发中）——
// 成绩页绝不因证据面板崩溃而白屏，所以再加一层错误边界。
class EvidenceBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    // 静默降级：证据面板缺失不影响成绩展示
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

const EvidencePanel = lazy(() =>
  import('./EvidencePanel.jsx')
    .then(m => ({ default: m.default }))
    .catch(() => ({ default: () => null })),
)

// 交卷后逐题复盘（真实 StudyReview）：同样懒加载，考试进行中（尤其严格模式）
// 绝不触发其模块加载，生词/译文/答案不可能提前泄漏到考中界面。仅成绩页
// 「逐题精听 / 逐题精读」按钮挂载它，失败时由边界回落为留在成绩页的提示。
const StudyReview = lazy(() => import('./StudyReview.jsx'))

class StudyReviewBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    // 复盘加载失败不影响成绩页：回落提示并允许返回原成绩视图
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

// 逐题精听/精读按钮不按卷别设门：StudyReview 按真实 results/data 驱动渲染，
// 来源芯片口径归 StudyReview 自身（官方已核验仅 mlp24，其余为第三方社区转写）。

// 机考模考外壳（共享壳 A，全流程版）：
// - 考前预检（试音 + 严格/练习模式）→ 听力 → 阅读 → 写作 → 统一结果页
// - 默认卷来自 ../cambridge/c14t1Sample.js；传入 exam prop 可整体替换当前试卷（判分/预检/结果页都用它）
// - onBack prop 返回选卷页：预检页与结果页都提供可见的「返回选卷」
// - 共享计时头（倒计时、音量、结束本部分按钮、练习模式暂停）归本壳所有，各阶段组件不重复渲染
// - FullExamBar（Mac 原生计时/工具条集成）只在考试进行阶段渲染，预检与结果页不出现
// - 听力 remaining=null（音频驱动，组件内自管检查期 reviewDeadline）；阅读/写作用墙钟剩余秒数
// - 恢复快照时先按墙钟结算持久化的超时（含听力检查期溢出），再做任何子组件挂载：
//   阅读结束后休眠 75 分钟也必须直接进成绩页，绝不把过期状态挂给阶段组件
// - 跨标签页用会话锁保证同一份试卷只有一个窗口写入进度（Web Locks，回退心跳接管）
// - 每次作答即持久化快照；交卷归档失败可见可重试，归档未成功绝不清掉本次记录

const VOLUME_KEY = 'irl-exam-volume'
const DEFAULT_VOLUME = 0.8

// 跨标签页会话锁统一挂在共享快照键下：所有试卷共用一把锁（同一时刻整仓只有一个窗口能写快照），
// 不按 exam.id 分键，避免 A 卷持锁时 B 卷窗口又写同一份快照。
const EXAM_LOCK_KEY = `${EXAM_SNAPSHOT_KEY}::lock`

// 预检时长/检查期一律取自当前试卷自己的 audioManifest；没有可用时长的
// （如尚未挂音频的本地导入卷）才回落到短样板清单，绝不给长卷套短样板的数字。
function effectiveAudioManifest(exam) {
  const parts = exam?.audioManifest?.parts ?? []
  const hasRealDuration = parts.some(part => Number(part.durationSec) > 0)
  const manifest = hasRealDuration ? exam.audioManifest : AUDIO_MANIFEST
  const totalSec = Math.round(
    (manifest.parts ?? []).reduce((sum, part) => sum + (Number(part.durationSec) || 0), 0),
  )
  const reviewSec = Number(manifest.reviewSeconds)
  return {
    manifest,
    totalSec,
    reviewSec: Number.isFinite(reviewSec) && reviewSec > 0 ? reviewSec : AUDIO_MANIFEST.reviewSeconds,
    usingFallback: !hasRealDuration,
  }
}

// 写作逐键同步落盘会先于 React 状态更新把最新 answers/plans 写入快照与 stateRef；
// 后续由滞后 React 状态触发的保存 effect 必须叠加这份最新写作数据，绝不能把快照写回旧值。
// 仅在当前仍在同一 attempt 的写作进行阶段时生效，交卷/换卷/接管后不参与。
function applyWritingSyncOverlay(state, overlay) {
  if (!state || !overlay) return state
  if (state.phase !== 'running' || currentStage(state) !== 'writing') return state
  if (!overlay.attemptId || overlay.attemptId !== state.attemptId) return state
  const writing = state.data?.writing
  if (!writing) return state
  const answers = overlay.answers !== undefined ? overlay.answers : writing.answers
  const plans = overlay.plans !== undefined ? overlay.plans : writing.plans
  if (answers === writing.answers && plans === writing.plans) return state
  return {
    ...state,
    data: {
      ...state.data,
      writing: {
        ...writing,
        ...(answers !== undefined ? { answers } : {}),
        ...(plans !== undefined ? { plans } : {}),
      },
    },
  }
}

const fmtClock = (sec) => {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(r).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

const fmtMinutes = (ms) => {
  if (ms == null) return '—'
  return `${Math.max(1, Math.round(ms / 60000))} 分钟`
}

const fmtSpokenSeconds = (sec) => {
  const s = Math.max(0, Math.round(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  if (r === 0) return `${m} 分钟`
  return m > 0 ? `${m} 分 ${r} 秒` : `${r} 秒`
}

function readStoredVolume() {
  try {
    const raw = globalThis.localStorage?.getItem(VOLUME_KEY)
    // Number(null) === 0：未存过音量时必须走默认值，而不是被当成 0（静音）
    const n = raw == null || raw === '' ? NaN : Number(raw)
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : DEFAULT_VOLUME
  } catch {
    return DEFAULT_VOLUME
  }
}

function clampVolume(v) {
  // Number(null) === 0：空值/缺参回落默认音量 0.8，绝不能静音
  const n = v == null || v === '' ? NaN : Number(v)
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : DEFAULT_VOLUME
}

// 结果页可复制的 AI 复盘提示词：只包含系统真实记录（题干/答案/标准答案/解析/词数）。
// 来源披露按试卷实际字段推导：样板卷明示原创合成；本地导入卷引用其 source 标注；
// 来源未知的卷只用中性描述，绝不替考生编造出处或权威性。
function buildAiPrompt(state, results, exam) {
  // 无写作证据（可信听读两阶段）时提示词里不出现写作项，绝不提示本卷有写作。
  const hasWriting = Array.isArray(results?.writing) && results.writing.length > 0
  const isSample = exam?.isSyntheticSample === true
  const sourceDesc = isSample
    ? '原创合成样卷（非官方真题）'
    : exam?.source
      ? `本地导入卷（来源标注：${exam.source}；解析非官方）`
      : '本地试卷（来源未标注，请勿推测出处与权威性）'
  const lines = []
  lines.push('你是我的雅思复盘教练。我刚在本地「机考模考」完成一套本地试卷。')
  lines.push('以下是系统记录的真实作答与标准答案，请只基于这些数据复盘：不重新出题、不联网、不虚构任何未提供的信息（缺资料一律写「未提供」）。')
  lines.push('复盘只做语言与应试技能层面的分析（审题、定位、同义替换、时间分配、语言表达）。')
  lines.push('下面的「样卷解析」是试卷自带/编写者自拟的解析，只能引用，不得当成官方评分依据。')
  lines.push('关于我的现场标记：「未知」只表示当时未能确定答案，不等于「不会」；')
  lines.push('不得把未知/未作答推断成能力缺陷，不得做任何关于情绪、心态、性格、动机或学习能力的推断，也不得猜测我未提供的原因。')
  lines.push('')
  lines.push(`卷别：${exam.title}（${sourceDesc}）`)
  lines.push(`模式：${state.strict ? '严格模考' : '练习模式'}`)
  lines.push(`成绩：听力 ${results.listening.correct}/${results.listening.total}，阅读 ${results.reading.correct}/${results.reading.total}${hasWriting ? `；写作词数 ${results.writing.map(w => `Task ${w.taskNumber} ${w.words}/${w.minWords} 词`).join('，')}` : ''}。`)
  const used = (hasWriting ? STAGES : ['listening', 'reading']).map(s => `${STAGE_LABELS[s]} ${fmtMinutes((results.stageSeconds?.[s] ?? 0) * 1000)}`).join('，')
  lines.push(`用时：${used}。`)
  lines.push('')

  const section = (label, items) => {
    lines.push(`【${label}】`)
    for (const item of items) {
      lines.push(`${item.number}. [${item.type}] 题干：${item.prompt}`)
      lines.push(`   我的答案：${item.answer === '' ? '（未作答）' : item.answer} | 正确答案：${item.key} | 结果：${item.correct ? '对' : '错'}${item.explanation ? ` | 样卷解析：${item.explanation}` : ''}`)
    }
    lines.push('')
  }
  section(`听力作答（${results.listening.total} 题）`, results.listening.items)
  section(`阅读作答（${results.reading.total} 题）`, results.reading.items)

  if (hasWriting) {
    lines.push('【写作原文】')
    for (const task of results.writing) {
      lines.push(`Task ${task.taskNumber} 题目：${task.prompt}`)
      lines.push(`Task ${task.taskNumber}（${task.words}/${task.minWords} 词，${task.met ? '达标' : '未达标'}）：`)
      lines.push(task.text === '' ? '（未作答）' : task.text)
      lines.push('')
    }
  }

  lines.push('请完成：')
  lines.push('1. 逐题复盘错题：题干关键点、定位思路与同义替换，只引用上面给出的题干与样卷解析，不得编造原文。')
  lines.push('2. 归纳 2–3 个可迁移的技能薄弱点（只归因到方法与技能，不归因到心态、性格或能力水平），每个配一个下次考试时几秒内可执行的检查动作。')
  if (hasWriting) {
    lines.push('3. 写作只做任务回应/结构/语言三方面的定性反馈，不估计官方分数。')
    lines.push('4. 我会另行对部分题目补充现场标记：「未知」= 当时未能确定，「改动」= 考场内改过答案，「跳过」= 没时间做直接交卷；我未说明的错题一律按「未知」处理，并明确标注这是推测，且「未知」不代表「不会」。')
  } else {
    lines.push('3. 我会另行对部分题目补充现场标记：「未知」= 当时未能确定，「改动」= 考场内改过答案，「跳过」= 没时间做直接交卷；我未说明的错题一律按「未知」处理，并明确标注这是推测，且「未知」不代表「不会」。')
  }
  return lines.join('\n')
}

export default function ExamRunner({ exam = DEFAULT_EXAM, onBack }) {
  // screen: 'loading'（恢复快照中）| 'preflight' | 'session'
  const [screen, setScreen] = useState('loading')
  const [state, setState] = useState(null)
  const [strict, setStrict] = useState(true)
  const [deviceReady, setDeviceReady] = useState(false)
  const [volume, setVolume] = useState(readStoredVolume)
  const [now, setNow] = useState(() => Date.now())
  const [saveError, setSaveError] = useState(null)
  const [archiveError, setArchiveError] = useState(null)
  const [confirmFinish, setConfirmFinish] = useState(false)
  const [confirmQuit, setConfirmQuit] = useState(false)
  const [copied, setCopied] = useState(false)
  const [promptFallback, setPromptFallback] = useState(null)
  const [history, setHistory] = useState([])
  const [lockState, setLockState] = useState('idle') // idle | acquiring | held | blocked
  // 快照已被清除/换成其他试卷时本窗口内存进度过期：明示给用户，可重读或显式继续（覆盖）
  const [staleNotice, setStaleNotice] = useState(null)
  // 存储里是另一份试卷尚在进行中/已交卷未归档的进度：本窗口绝不能覆盖它，
  // 只能停下并提示返回选卷打开那份原卷（见 foreignNotice 遮罩）。
  const [foreignNotice, setForeignNotice] = useState(null)
  const [sessionEpoch, setSessionEpoch] = useState(0) // pageshow（bfcache 恢复）时重建锁
  const startingRef = useRef(false)
  const attemptSeqRef = useRef(0)
  const archivedRef = useRef(null)
  const lockRef = useRef(null)
  const stateRef = useRef(null)
  const writingOverlayRef = useRef(null)
  const saveErrorRef = useRef(saveError)
  const applySaveError = useCallback(nextError => {
    if (saveErrorRef.current === nextError) return
    saveErrorRef.current = nextError
    setSaveError(nextError)
  }, [])
  const startPendingRef = useRef(false)
  const reconcileRef = useRef(null)
  // 写作舞台注册的同步冲刷桥：超时结算/手动交卷/pagehide 交锁前先把待冲刷草稿落盘（#末字符丢失）
  const stageFlushRef = useRef(null)
  const flushStageBeforeAdvance = useCallback(() => {
    stageFlushRef.current?.()
  }, [])
  const lockOwnerIdRef = useRef(null)
  const staleNoticeRef = useRef(staleNotice)
  staleNoticeRef.current = staleNotice
  const foreignNoticeRef = useRef(foreignNotice)
  foreignNoticeRef.current = foreignNotice
  stateRef.current = applyWritingSyncOverlay(state, writingOverlayRef.current)
  const audioTiming = useMemo(() => effectiveAudioManifest(exam), [exam])
  // 可信听读连考：只认注册表精确对象（isBundledPaper）且 kind=paired 的完整 40/40 卷。
  // 结构相近的导入残卷（缺写作）isBundledPaper 为假，永远走标准三阶段，绝不进入本路径。
  const trustedPaired = (() => {
    try {
      return Boolean(isBundledPaper(exam) && exam?.kind === 'paired')
    } catch {
      return false
    }
  })()
  const derivedStages = useMemo(
    () => resolveExamStages(exam, { trustedPaired }),
    [exam, trustedPaired],
  )
  const isPairedRun = derivedStages.length < STAGES.length
  // 恢复快照时阶段表以 derived 为准做门禁：非可信卷若快照自带两阶段表（伪造/移植），
  // 拉回标准三阶段；可信卷的自带阶段表（或旧三阶段遗留进度）原样保留，进度不丢。
  const sanitizeRestored = useCallback(saved => {
    if (!saved || trustedPaired) return saved
    return stagesForState(saved).length === STAGES.length ? saved : { ...saved, stages: [...STAGES] }
  }, [trustedPaired])

  // 挂载时恢复快照（仅同卷）。恢复后第一步：按当前墙钟结算持久化的超时
  //（含听力检查期溢出），过期直接流转/交卷，然后才允许任何阶段组件挂载。
  useEffect(() => {
    const saved = loadSnapshot()
    if (saved && saved.examId === exam.id) {
      const settled = tickExam(sanitizeRestored(saved), exam, Date.now())
      setState(settled)
      setStrict(Boolean(settled.strict))
      setScreen('session')
    } else {
      setScreen('preflight')
    }
    // 仅挂载时执行一次；exam 用 prop 传入，运行中不响应换卷
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 持有锁（首次获取或接管）后的第一件事：重读当前存储的快照，再允许任何写入。
  // 防止陈旧窗口在快照已被完成/清除/换成别的尝试时盲目覆盖。
  const reconcileOnLock = useCallback(() => {
    // 重新取锁必须以存储快照为准：先丢弃本挂载此前逐键同步的写作覆盖层。
    writingOverlayRef.current = null
    const saved = loadSnapshot()
    if (startPendingRef.current) {
      startPendingRef.current = false
      // 新开考（此刻已持有锁）：若存储里还有同卷「进行中 / 未归档完成」的快照
      //（另一窗口可能刚崩溃或还没来得及归档），绝不能抹掉——收养那份进度，
      // 本窗口的「开新考」让位于数据保全。
      if (saved && saved.examId === exam.id && (saved.phase === 'running' || saved.phase === 'finished')) {
        const settled = tickExam(sanitizeRestored(saved), exam, Date.now())
        stateRef.current = settled
        setState(settled)
        setStrict(Boolean(settled.strict))
        setStaleNotice(null)
        setForeignNotice(null)
        return
      }
      if (saved && saved.examId !== exam.id) {
        // 异卷快照：进行中、或已交卷但还没归档进历史的，都绝不能清掉/覆盖——
        // 另一窗口关掉（锁已易手）或导入另一份卷时误开新考，就会把那份
        // 完整考试连同未归档成绩一起抹掉。只有异卷已交卷且成绩已完整归档
        // 在历史里，清掉草稿快照才没有任何损失，可以在本锁下放心开新考。
        const archived = saved.phase === 'finished'
          && Boolean(saved.attemptId)
          && loadAttemptHistory().some(item => item.attemptId === saved.attemptId && item.results)
        if (!archived) {
          startingRef.current = false
          stateRef.current = null
          setState(null)
          setStaleNotice(null)
          setForeignNotice({
            examId: saved.examId,
            examTitle: saved.examTitle || '',
            phase: saved.phase,
          })
          return
        }
        clearSnapshot()
      }
      // 允许开新考（无旧快照，或异卷旧卷已完整归档）：此刻才真正持锁，
      // 在此重新播种考试时钟——点击「开始考试」时若长时间等锁，等待时长
      // 绝不能算进用时（未持锁期间阶段组件根本没挂载）。
      const pending = stateRef.current
      const fresh = startExam({ exam, strict: pending?.strict ?? strict, stages: derivedStages })
      stateRef.current = fresh
      setState(fresh)
      setStaleNotice(null)
      setForeignNotice(null)
      return
    }
    if (!saved || saved.examId !== exam.id) {
      if (saved) {
        // 本窗口运行中被换成了异卷快照：同理绝不能拿本窗口陈旧内存覆盖回去，
        // 连「继续使用本窗口」都不给——停在本窗口并提示返回选卷恢复原卷。
        stateRef.current = null
        setState(null)
        setStaleNotice(null)
        setForeignNotice({
          examId: saved.examId,
          examTitle: saved.examTitle || '',
          phase: saved.phase,
        })
        return
      }
      setStaleNotice('本地进度快照已被清除（可能已在此前窗口退出），本窗口的进度已过期。')
      return
    }
    const current = stateRef.current
    if (current && current.attemptId === saved.attemptId) {
      const savedText = JSON.stringify(saved)
      if (savedText === JSON.stringify(current)) {
        // 仍是自己的进度（如休眠唤醒）：按当前墙钟补结算，可能已超时
        setState(prev => (prev && prev.attemptId === saved.attemptId ? tickExam(prev, exam, Date.now()) : prev))
        setStaleNotice(null)
        setForeignNotice(null)
        return
      }
      // 同一 attempt 但存储与本窗口内存不一致：未持锁期间本窗口不可能产生
      // 未持久化的新编辑，所以存储的那份一定更新（另一窗口接管补写过）。
      // 以持久快照为准收养，绝不拿陈旧内存覆盖掉别人的编辑。
      const settled = tickExam(sanitizeRestored(saved), exam, Date.now())
      stateRef.current = settled
      setState(settled)
      setStrict(Boolean(settled.strict))
      setStaleNotice(null)
      setForeignNotice(null)
      return
    }
    // 接管另一窗口/另一次尝试的进度：以存储为准恢复，绝不覆盖
    const settled = tickExam(sanitizeRestored(saved), exam, Date.now())
    stateRef.current = settled
    setState(settled)
    setStrict(Boolean(settled.strict))
    setStaleNotice(null)
    setForeignNotice(null)
  }, [exam, strict, sanitizeRestored, derivedStages])
  reconcileRef.current = reconcileOnLock

  // 会话期获取跨标签页锁（所有试卷共用同一把锁）；被占用则阻塞写入并给出接管入口。
  useEffect(() => {
    if (screen !== 'session') return undefined
    const ownerId = `tab-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`
    const lock = createExamLock({ key: EXAM_LOCK_KEY, ownerId })
    lockRef.current = lock
    lockOwnerIdRef.current = ownerId
    setLockState('acquiring')
    let cancelled = false
    const adopt = ok => {
      if (cancelled) return
      setLockState(ok ? 'held' : 'blocked')
      if (ok) reconcileRef.current?.()
    }
    lock.acquire().then(adopt)
    // blocked 时周期性探测接管（另一窗口崩溃/关闭后锁即可用）
    const probe = setInterval(() => {
      if (cancelled) return
      if (lock.isHeld()) {
        setLockState(prev => (prev === 'held' ? prev : 'held'))
        return
      }
      lock.acquire().then(adopt)
    }, 10_000)
    // pagehide：先同步冲刷待写草稿（此时锁仍归本窗），再立刻交还锁（含在途请求），
    // 快照留在本地，其他窗口可接管；bfcache 恢复（pageshow）时重建锁并重读快照后再继续写。
    const onHide = () => {
      flushStageBeforeAdvance()
      cancelled = true
      clearInterval(probe)
      lock.release()
      if (lockRef.current === lock) {
        lockRef.current = null
        lockOwnerIdRef.current = null
      }
      // 立即停止一切写入/计时，直到 pageshow 重新拿到锁并重读快照
      setLockState(prev => (prev === 'held' ? 'acquiring' : prev))
    }
    const onShow = () => {
      if (cancelled) setSessionEpoch(n => n + 1)
    }
    window.addEventListener('pagehide', onHide)
    window.addEventListener('pageshow', onShow)
    return () => {
      cancelled = true
      clearInterval(probe)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('pageshow', onShow)
      lock.release()
      if (lockRef.current === lock) {
        lockRef.current = null
        lockOwnerIdRef.current = null
      }
    }
  }, [screen, exam.id, sessionEpoch, flushStageBeforeAdvance])

  const isOwner = lockState === 'held'

  // 写权限双重校验：本地 isHeld 可能滞后于回退锁的易主（旧心跳尚未到点），
  // 回退模式下必须核对持久 owner 记录确实还是本窗口，陈旧标签页绝不落盘。
  const hasWriteAuthority = useCallback(() => {
    const lock = lockRef.current
    if (!lock?.isHeld()) return false
    if (lock.mode?.() !== 'fallback') return true
    try {
      const raw = globalThis.localStorage?.getItem(`${EXAM_LOCK_KEY}::owner`)
      const record = raw ? JSON.parse(raw) : null
      return Boolean(record && record.ownerId && record.ownerId === lockOwnerIdRef.current)
    } catch {
      return false
    }
  }, [])

  // 每次状态变化即持久化（作答/流转/暂停都走这里），失败给出可重试提示。
  // 非锁持有者不写入：两个窗口同时写快照会互相覆盖（最后写入者胜）。
  // 进度过期（快照已被清/换卷）时同样不写，直到用户显式选择继续。
  useEffect(() => {
    if (!state || !isOwner || staleNotice || foreignNotice) return
    // React state 可能滞后一个批次（pagehide/接管切换瞬间排队的旧 setState），
    // 再以锁对象的实时持有状态兜底，绝不让旧批次带旧锁身份写入。
    if (!hasWriteAuthority()) return
    // stateRef 含逐键同步落盘的最新媒体草稿，避免滞后 React 状态覆盖快照。
    const res = saveSnapshot(stateRef.current ?? state)
    applySaveError(res.error ?? null)
  }, [state, isOwner, staleNotice, foreignNotice, hasWriteAuthority, applySaveError])

  // 交卷即归档：按唯一 attemptId 存入本地历史。失败必须可见可重试，
  // 且归档未成功前绝不清快照（清掉就再也没有这份成绩）。
  // 归档按 attemptId 幂等，即使本窗口进度已过期也允许补交（不覆盖他人数据）。
  useEffect(() => {
    if (!state || state.phase !== 'finished' || !state.attemptId || !isOwner || foreignNotice) return
    if (!hasWriteAuthority()) return
    if (archivedRef.current === state.attemptId) return
    const res = saveAttemptRecord(state)
    if (res.ok) {
      archivedRef.current = state.attemptId
      setArchiveError(null)
    } else {
      setArchiveError(res.error || '历史成绩保存失败。')
    }
  }, [state, isOwner, foreignNotice, hasWriteAuthority])

  const retryArchive = useCallback(() => {
    if (!state || state.phase !== 'finished' || !state.attemptId) return
    if (!hasWriteAuthority()) return
    const res = saveAttemptRecord(state)
    if (res.ok) {
      archivedRef.current = state.attemptId
      setArchiveError(null)
    } else {
      setArchiveError(res.error || '历史成绩保存失败。')
    }
  }, [state, hasWriteAuthority])

  // 阶段流转/交卷后清掉挂起的二次确认（结束/放弃），旧确认绝不带到新阶段。
  useEffect(() => {
    setConfirmFinish(false)
    setConfirmQuit(false)
  }, [state?.stageIndex, state?.phase])

  // 预检页加载交卷历史（仅本卷，按 attemptId 归档，最新在前）。
  useEffect(() => {
    if (screen === 'preflight') {
      setHistory(loadAttemptHistory().filter(item => item.examId === exam.id))
    }
  }, [screen, exam.id])

  // 每秒墙钟 tick：超时自动流转；休眠/后台恢复后先立即补一次，溢出时间带入下一阶段。
  const phase = state?.phase
  useEffect(() => {
    if (phase !== 'running' || !isOwner || staleNotice || foreignNotice) return undefined
    const beat = () => {
      // 锁不在手（pagehide/接管切换）或已被他窗接管时绝不能再推进/结算，防止旧批次覆盖他人进度
      if (!hasWriteAuthority()) return
      setNow(Date.now())
      // 结算可能在本帧把写作流转/交卷：先把待冲刷草稿同步落盘（无待冲刷时零开销）
      flushStageBeforeAdvance()
      setState(prev => (prev && prev.phase === 'running' ? tickExam(prev, exam, Date.now()) : prev))
    }
    beat()
    const id = setInterval(beat, 1000)
    const onWake = () => beat()
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [phase, isOwner, staleNotice, foreignNotice, exam, flushStageBeforeAdvance, hasWriteAuthority])

  // 各阶段独立的 patch：合并时校验阶段仍为当前阶段，过期组件的异步写入直接丢弃。
  const makePatch = useCallback(stageName => partial => {
    // 异卷保护中或未真正持锁的窗口：阶段输入一律丢弃，绝不产生可落盘的陈旧变更
    if (foreignNoticeRef.current || !hasWriteAuthority()) return
    setState(prev => {
      if (!prev || prev.phase !== 'running' || currentStage(prev) !== stageName) return prev
      return { ...prev, data: { ...prev.data, [stageName]: { ...prev.data[stageName], ...partial } } }
    })
  }, [hasWriteAuthority])

  // 同步落盘（pagehide/超时/手动交卷瞬间 React 可能不再处理 setState 批次）：
  // 把写作最新草稿直接合并进当前状态、写持久快照并同步 stateRef，让后续的
  // 流转/结算从最新事实出发。非持锁者绝不写（盲写会覆盖接管窗口的进度）。
  // render=false 用于逐键持久化：不触发外壳 React 重渲染，后续状态 effect 通过覆盖层
  // 与 stateRef 沿用这份最新草稿，既即时保存又不把连打推入更新深度上限。
  const writeWritingSync = useCallback((partial, { render = true } = {}) => {
    const base = stateRef.current
    if (!base || base.phase !== 'running' || currentStage(base) !== 'writing') return false
    if (staleNoticeRef.current || foreignNoticeRef.current) return false
    if (!hasWriteAuthority()) return false
    // 保留写作舞台送出 answers 对象的引用身份（其值已含全部任务草稿时）：
    // 舞台据此以 WeakSet 确定性识别自家回声，迟到任意帧的回显都不会被误判为
    // 外部恢复而回退更新的输入；缺键时才浅合并兜底。
    const baseAnswers = base.data.writing?.answers ?? {}
    const partialAnswers = partial?.answers
    const mergedAnswers = partialAnswers && Object.keys(baseAnswers).every(id => id in partialAnswers)
      ? partialAnswers
      : { ...baseAnswers, ...partialAnswers }
    const next = {
      ...base,
      data: {
        ...base.data,
        writing: {
          ...base.data.writing,
          ...partial,
          answers: mergedAnswers,
        },
      },
    }
    const res = saveSnapshot(next)
    stateRef.current = next
    writingOverlayRef.current = {
      attemptId: next.attemptId,
      answers: next.data.writing?.answers,
      plans: next.data.writing?.plans,
    }
    if (render) setState(next)
    applySaveError(res.error ?? null)
    return res.ok
  }, [applySaveError, hasWriteAuthority])
  const commitWritingSync = useCallback(partial => {
    writeWritingSync(partial, { render: true })
  }, [writeWritingSync])
  const persistWritingSync = useCallback(partial => {
    writeWritingSync(partial, { render: false })
  }, [writeWritingSync])

  const patches = useMemo(() => Object.fromEntries(STAGES.map(s => [s, makePatch(s)])), [makePatch])

  // 推进/交卷：发起阶段与尝试号在调用点捕获，绝不在 updater 里用 prev 重算 fromStage
  //（否则排队的重复/迟到回调会以「新阶段」再推进一次，造成连跳）。同一 attempt 只生效一次。
  // settleStoredDeadline：听力检查期到点回调（Listening.onComplete）按存储的精确
  // reviewDeadline 结算并标记 expired；手动「结束本部分」才用当前墙钟。
  const doAdvance = useCallback((fromStage, { expired = false, attempt = null, settleStoredDeadline = false } = {}) => {
    // 未持锁/异卷保护中：迟到的阶段回调（音频播完、计时到点）绝不推进本窗口状态
    if (foreignNoticeRef.current || !hasWriteAuthority()) return
    // 手动结束/检查期到点同样先同步落盘写作草稿，末字符绝不滞留在 rAF 队列里
    flushStageBeforeAdvance()
    setState(prev => {
      if (!prev || prev.phase !== 'running') return prev
      let wallNow = Date.now
      if (settleStoredDeadline) {
        // Listening 在归零回调前会把 reviewDeadline 清空（stagePatch 排在同一批里），
        // 所以从最后一次已提交的状态取存储的精确 deadline，而不是 updater 里的 prev。
        const committed = stateRef.current ?? prev
        const stage = currentStage(prev)
        const settleAt = committed.data?.listening?.reviewDeadline ?? committed.deadline?.[stage] ?? null
        if (settleAt != null) wallNow = () => settleAt
      }
      return advance(prev, { fromStage, expired: Boolean(expired), exam, wallNow, attempt })
    })
  }, [exam, flushStageBeforeAdvance, hasWriteAuthority])

  const nextAttempt = useCallback(() => `adv-${Date.now().toString(36)}-${++attemptSeqRef.current}`, [])

  const startExamNow = useCallback(() => {
    if (startingRef.current) return
    startingRef.current = true
    // 绝不在拿到锁之前清快照：旧快照可能属于另一窗口的进行中考试。
    // 标记待启动，锁到手后的 reconcile 才清旧写新。
    startPendingRef.current = true
    setForeignNotice(null)
    // 此刻只是待启动的占位状态：时钟在真正持锁的 reconcile 里重新播种，
    // 等锁期间的时长绝不计入考试用时，占位状态也不会在持锁前落盘。
    setState(startExam({ exam, strict, stages: derivedStages }))
    setConfirmFinish(false)
    setConfirmQuit(false)
    setCopied(false)
    setPromptFallback(null) // 跨次运行不残留上一次的 AI 降级文本
    setArchiveError(null)
    setScreen('session')
  }, [exam, strict, derivedStages])

  // 异卷保护时的离开：只收起本窗口，绝不清除存储里那份原卷的快照。
  const leavePreservingSnapshot = useCallback(() => {
    startingRef.current = false
    startPendingRef.current = false
    stateRef.current = null
    setState(null)
    setForeignNotice(null)
    setStaleNotice(null)
    setDeviceReady(false)
    setConfirmQuit(false)
    setConfirmFinish(false)
    setCopied(false)
    setPromptFallback(null)
    setArchiveError(null)
    applySaveError(null)
    setScreen('preflight')
  }, [applySaveError])

  const quitToPreflight = useCallback(() => {
    // 只有当前确实持有锁、且快照确属本卷（或已不存在）时才清：显式放弃本卷要清自己的，
    // 但异卷保护中/快照已被换成别卷时绝不越权清除他人进度。
    if (hasWriteAuthority() && !foreignNoticeRef.current) {
      const savedNow = loadSnapshot()
      if (!savedNow || savedNow.examId === exam.id || savedNow.attemptId === stateRef.current?.attemptId) {
        clearSnapshot()
      }
    }
    startingRef.current = false // 回到预检后允许再次开考，否则第二次「开始考试」会被旧守卫吞掉
    startPendingRef.current = false
    setState(null)
    setDeviceReady(false)
    setConfirmQuit(false)
    setConfirmFinish(false)
    setCopied(false)
    setPromptFallback(null)
    setArchiveError(null)
    applySaveError(null)
    setScreen('preflight')
  }, [hasWriteAuthority, exam.id, applySaveError])

  // 结果页退出：归档未成功的成绩绝不随快照一起清掉——先重试归档，成功才允许清除。
  const exitResults = useCallback(() => {
    if (state && state.phase === 'finished' && state.attemptId && archivedRef.current !== state.attemptId && hasWriteAuthority()) {
      const res = saveAttemptRecord(state)
      if (!res.ok) {
        setArchiveError(res.error || '历史成绩保存失败。')
        return
      }
      archivedRef.current = state.attemptId
      setArchiveError(null)
    }
    quitToPreflight()
  }, [state, quitToPreflight, hasWriteAuthority])

  const togglePause = useCallback(() => {
    if (foreignNoticeRef.current || !hasWriteAuthority()) return
    setState(prev => {
      if (!prev || prev.phase !== 'running') return prev
      return prev.pausedAt != null ? resumeExam(prev) : pauseExam(prev)
    })
  }, [hasWriteAuthority])

  const changeVolume = useCallback(value => {
    const next = clampVolume(value)
    setVolume(next)
    try {
      globalThis.localStorage?.setItem(VOLUME_KEY, String(next))
    } catch {
      // 存储不可用时音量只保留在内存
    }
  }, [])

  const copyAiPrompt = useCallback(async () => {
    if (!state) return
    const results = state.results ?? computeResults(state, exam)
    const text = buildAiPrompt(state, results, exam)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      // 剪贴板不可用：降级为选中展示框由用户手动复制
      setCopied(false)
      setPromptFallback(text)
    }
  }, [state, exam])

  const retrySave = useCallback(() => {
    if (!state || staleNoticeRef.current || foreignNoticeRef.current || !hasWriteAuthority()) return
    const res = saveSnapshot(stateRef.current ?? state)
    applySaveError(res.error ?? null)
  }, [state, hasWriteAuthority, applySaveError])

  const backToPaperList = useCallback(() => {
    if (typeof onBack === 'function') onBack()
  }, [onBack])

  if (screen === 'loading') {
    return <div className="exam-runner"><p className="exam-loading">正在恢复模考进度…</p></div>
  }

  if (screen === 'preflight') {
    return (
      <div className="exam-runner">
        <section className="exam-preflight" aria-label="机考模考预检">
          <header className="exam-preflight-head">
            <h1>机考模考</h1>
            <p className="exam-preflight-sub">{exam.title}</p>
            <p className="exam-preflight-note">{exam.disclaimer}</p>
          </header>
          <div className="exam-preflight-body">
            <fieldset className="exam-mode">
              <legend>考试模式</legend>
              <label className="exam-mode-option">
                <input type="radio" name="exam-mode" checked={strict} onChange={() => setStrict(true)} />
                <span><strong>严格模考</strong> · 全程不可暂停，到时自动交卷，贴近真实考场。</span>
              </label>
              <label className="exam-mode-option">
                <input type="radio" name="exam-mode" checked={!strict} onChange={() => setStrict(false)} />
                <span><strong>练习模式</strong> · 可随时暂停，适合熟悉流程。</span>
              </label>
            </fieldset>
            <ListeningDeviceCheck volume={volume} onVolume={changeVolume} onReady={() => setDeviceReady(true)} />
            <ul className="exam-preflight-rules">
              <li>流程：听力（{exam.isSyntheticSample ? '样板' : ''}音频共 {fmtSpokenSeconds(audioTiming.totalSec)}{audioTiming.usingFallback ? '，暂以样板音频估' : ''}，播完后 {fmtSpokenSeconds(audioTiming.reviewSec)} 检查期，随后自动进入）→ 阅读 {Number.isFinite(Number(exam.durationMinutes?.reading)) && Number(exam.durationMinutes?.reading) > 0 ? Number(exam.durationMinutes.reading) : 60} 分钟{isPairedRun ? '，阅读结束后直接交卷（本套无写作）' : ' → 写作 60 分钟'}。</li>
              <li>进度每作答一次即保存在本机，页面刷新或休眠后自动恢复，超时会按真实时间自动交卷流转。</li>
              <li>同一份试卷同一时间只允许一个窗口作答，在其他窗口打开会进入只读等待。</li>
              <li>考中不提供 AI 与教学提示；全部交卷后统一出成绩与复盘材料。</li>
            </ul>
            {history.length > 0 && (
              <div className="exam-history" aria-label="历史成绩">
                <h2 className="exam-history-title">历史成绩</h2>
                <ul className="exam-history-list">
                  {[...history]
                    .sort((a, b) => (b.submittedAt ?? 0) - (a.submittedAt ?? 0))
                    .map(item => (
                      <li key={item.attemptId} className="exam-history-item">
                        <span>{new Date(item.submittedAt ?? 0).toLocaleString()}</span>
                        <span>{item.strict ? '严格模考' : '练习模式'}</span>
                        <span>听力 {item.results?.listening?.correct ?? 0}/{item.results?.listening?.total ?? 0}</span>
                        <span>阅读 {item.results?.reading?.correct ?? 0}/{item.results?.reading?.total ?? 0}</span>
                      </li>
                    ))}
                </ul>
              </div>
            )}
            <div className="exam-preflight-actions">
              <button type="button" className="exam-btn exam-btn-primary" disabled={!deviceReady} onClick={startExamNow}>
                开始考试
              </button>
              {!deviceReady && <span className="exam-preflight-hint">请先完成上方试音确认。</span>}
              {onBack && (
                <button type="button" className="exam-btn" onClick={backToPaperList}>返回选卷</button>
              )}
            </div>
          </div>
        </section>
      </div>
    )
  }

  // ---- 会话中（考试或已交卷） ----
  if (foreignNotice && !state) {
    // 异卷保护：另一份试卷的进度还在进行中/已交卷未归档。本窗口没有开始新考，
    // 也没有清除或覆盖那份进度；返回选卷后打开那份原卷即可继续/查看成绩，
    // 待它妥善保存（进行中交卷归档或明确放弃）后再回来开始本卷。
    const foreignTitle = foreignNotice.examTitle || '其他试卷'
    return (
      <div className="exam-runner">
        <div className="exam-lockveil" role="alertdialog" aria-label="另一份试卷的进度已保留">
          <div className="exam-lockveil-card">
            <p className="exam-lockveil-title">另一份试卷还有未完成的进度，已为你保留</p>
            <p className="exam-lockveil-text">
              本机保存着「{foreignTitle}」{foreignNotice.phase === 'finished' ? '已交卷但尚未归档保存的模考' : '正在进行中的模考'}。
              为避免丢失那份作答，本窗口没有开始新考试，也没有清除或覆盖它。
              请返回选卷，打开那份试卷继续作答或查看成绩；等它妥善保存后，再回来开始本卷。
            </p>
            <div className="exam-lockveil-actions">
              {onBack && (
                <button
                  type="button"
                  className="exam-btn exam-btn-primary"
                  onClick={() => {
                    leavePreservingSnapshot()
                    backToPaperList()
                  }}
                >
                  返回选卷
                </button>
              )}
              <button type="button" className="exam-btn" onClick={leavePreservingSnapshot}>
                返回预检（不清除原卷进度）
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (lockState === 'blocked') {
    // 跨标签页冲突：另一窗口正在本卷作答。绝不写入，等心跳过期后可接管。
    return (
      <div className="exam-runner">
        <div className="exam-lockveil" role="alertdialog" aria-label="试卷在其他窗口打开">
          <div className="exam-lockveil-card">
            <p className="exam-lockveil-title">该试卷正在另一个窗口中进行</p>
            <p className="exam-lockveil-text">为避免互相覆盖进度，本窗口暂以只读等待。若另一窗口已关闭，可点击「接管考试」继续。</p>
            <div className="exam-lockveil-actions">
              <button type="button" className="exam-btn" onClick={() => {
                const lock = lockRef.current
                if (!lock) return
                // 显式接管与自动接管走同一条路：到手后必须先重读存储快照再继续，
                // 绝不带着本窗口的陈旧内存直接渲染/写入。
                lock.acquire().then(ok => {
                  if (!ok) {
                    setLockState('blocked')
                    return
                  }
                  setLockState('held')
                  reconcileRef.current?.()
                })
              }}>
                接管考试
              </button>
              {onBack && <button type="button" className="exam-btn" onClick={backToPaperList}>返回选卷</button>}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const running = state.phase === 'running'
  const stage = currentStage(state)
  const activeStages = stagesForState(state)
  const paused = state.pausedAt != null

  // 锁未到手（获取中）：绝不渲染阶段组件（听力会自动播放音频），也不挂命令桥。
  if (running && !isOwner) {
    return (
      <div className="exam-runner">
        <div className="exam-lockveil" role="status" aria-label="正在获取考试锁">
          <div className="exam-lockveil-card">
            <p className="exam-lockveil-title">正在获取考试锁…</p>
            <p className="exam-lockveil-text">确认本机没有其他窗口正在同一份模考中作答。</p>
          </div>
        </div>
      </div>
    )
  }

  if (!running && state.phase === 'finished') {
    return (
      <ResultsView
        key={state.attemptId}
        state={state}
        exam={exam}
        copied={copied}
        promptFallback={promptFallback}
        saveError={saveError}
        archiveError={archiveError}
        onCopy={copyAiPrompt}
        onRetrySave={retrySave}
        onRetryArchive={retryArchive}
        onExit={exitResults}
        onBack={onBack ? backToPaperList : null}
      />
    )
  }

  const remainingSec = (() => {
    const ms = remainingMs(state, now)
    return ms == null ? null : Math.ceil(ms / 1000)
  })()
  const missing = stageIncomplete(state, exam)
  const stagePatch = patches[stage]
  // 严格模式：听力音频未播完不允许提前结束本部分（无音频绕过）；练习模式不受限。
  const listeningLocked = stage === 'listening' && Boolean(state.strict) && !state.data.listening.audioDone
  const stageProps = {
    exam,
    strict,
    data: state.data[stage],
    patch: stagePatch,
    remaining: stage === 'listening' ? null : remainingSec,
    // 听力检查期到点（onComplete 唯一来源）：按存储 deadline 结算并标记超时；
    // 阅读/写作不经过此回调（自动交卷由外壳 tick 唯一持有）。
    onComplete: () => doAdvance(stage, {
      attempt: nextAttempt(),
      expired: stage === 'listening',
      settleStoredDeadline: stage === 'listening',
    }),
    paused,
    volume,
  }

  return (
    <div className="exam-runner" data-stage={stage} data-paused={paused || undefined}>
      <header className="exam-header">
        <div className="exam-header-brand">
          <span className="exam-header-title">机考模考</span>
          <span className="exam-header-sub">{state.strict ? '严格模考' : '练习模式'}</span>
        </div>
        <ol className="exam-stagetabs" aria-label="考试阶段">
          {activeStages.map((name, idx) => (
            <li
              key={name}
              className="exam-stagetab"
              data-current={name === stage || undefined}
              data-done={idx < state.stageIndex || undefined}
              aria-current={name === stage ? 'step' : undefined}
            >
              {STAGE_LABELS[name]}
            </li>
          ))}
        </ol>
        <div className="exam-timer" data-low={remainingSec != null && remainingSec <= 300 || undefined}>
          {stage === 'listening' ? (paused ? '已暂停' : '听力 · 由音频控制') : paused ? '已暂停' : fmtClock(remainingSec ?? 0)}
        </div>
        <label className="exam-volume">
          <span>音量</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(volume * 100)}
            aria-label="播放音量"
            onChange={e => changeVolume(Number(e.target.value) / 100)}
          />
        </label>
        {!strict && (
          <button type="button" className="exam-btn" onClick={togglePause}>
            {paused ? '继续考试' : '暂停'}
          </button>
        )}
        <button
          type="button"
          className="exam-btn exam-btn-finish"
          disabled={listeningLocked}
          title={listeningLocked ? '严格模式下音频未播完，不能提前结束听力' : undefined}
          onClick={() => {
            if (listeningLocked) return
            if (confirmFinish) doAdvance(stage, { attempt: nextAttempt() })
            else setConfirmFinish(true)
          }}
        >
          {confirmFinish
            ? `确认结束${STAGE_LABELS[stage]}？`
            : `结束${STAGE_LABELS[stage]}${missing.length > 0 ? `（未完成 ${missing.length} 项）` : ''}`}
        </button>
        {confirmFinish && (
          <button type="button" className="exam-btn" onClick={() => setConfirmFinish(false)}>取消</button>
        )}
        <button
          type="button"
          className="exam-btn exam-btn-quit"
          onClick={() => { if (confirmQuit) quitToPreflight(); else setConfirmQuit(true) }}
        >
          {confirmQuit ? '确认放弃？' : '放弃'}
        </button>
        {confirmQuit && (
          <button type="button" className="exam-btn" onClick={() => setConfirmQuit(false)}>取消放弃</button>
        )}
      </header>
      {running && (
        <FullExamBar
          state={state}
          paused={paused}
          exam={exam}
          onTogglePause={togglePause}
          onSection={index => stagePatch({ index })}
        />
      )}
      {confirmFinish && (
        <p className="exam-confirm-note" role="status">
          {missing.length > 0 ? `还有 ${missing.length} 项未完成：${missing.join('、')}。再点一次「结束${STAGE_LABELS[stage]}」确认交卷本部分。` : `再点一次「结束${STAGE_LABELS[stage]}」确认交卷本部分。`}
        </p>
      )}
      {staleNotice && (
        <div className="exam-saveerror exam-stale" role="alert">
          <span>{staleNotice}</span>
          <button type="button" className="exam-btn" onClick={() => reconcileRef.current?.()}>重新读取进度</button>
          <button type="button" className="exam-btn" onClick={() => setStaleNotice(null)}>继续使用本窗口</button>
        </div>
      )}
      {saveError && (
        <div className="exam-saveerror" role="alert">
          <span>{saveError}</span>
          <button type="button" className="exam-btn" onClick={retrySave}>重试保存</button>
        </div>
      )}
      <main className="exam-stage">
        {stage === 'listening' && <Listening {...stageProps} />}
        {stage === 'reading' && <Reading {...stageProps} />}
        {stage === 'writing' && (
          <Writing
            // 真实所有权/生命周期变化（同 attempt 于 pageshow 重取锁收养新快照、换 attempt）
            // 才重挂载舞台：新挂载以存储answers为初始草稿，本挂载内用户输入为权威、
            // 外壳回声永不回退。常规 tick/patch 不改 key，不丢光标与未冲刷草稿。
            key={`${state.attemptId}:${sessionEpoch}`}
            {...stageProps}
            stageFlushRef={stageFlushRef}
            syncCommit={commitWritingSync}
            syncPersist={persistWritingSync}
          />
        )}
      </main>
      {paused && (
        <div className="exam-pauseveil" role="status">
          <div className="exam-pauseveil-card">
            <p className="exam-pauseveil-title">考试已暂停</p>
            <p className="exam-pauseveil-text">剩余时间已冻结，点击下方继续。</p>
            <button type="button" className="exam-btn exam-btn-primary" onClick={togglePause}>继续考试</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---- 结果页：40/40 计分 + 写作词数 + 逐题证据（题干/答案/样卷解析）+ 可复制 AI 提示词 ----

function ResultsView({ state, exam, copied, promptFallback, saveError, archiveError, onCopy, onRetrySave, onRetryArchive, onExit, onBack }) {
  // 逐题复盘当前科（null = 原成绩页）：「返回」只回到本成绩页，不卸载整卷成绩。
  const [reviewSection, setReviewSection] = useState(null)
  const results = state.results ?? computeResults(state, exam)
  if (!results) {
    return (
      <div className="exam-runner">
        <section className="exam-results">
          <h1>考试已结束</h1>
          <p>成绩数据缺失。请返回重新开始。</p>
          <button type="button" className="exam-btn exam-btn-primary" onClick={onExit}>返回</button>
        </section>
      </div>
    )
  }
  const expiredLabels = Object.entries(results.expired ?? {})
    .filter(([, value]) => value)
    .map(([name]) => STAGE_LABELS[name])
  // 无写作证据即听读两阶段：不渲染写作卡/证据节，不计写作时长（更不伪造写作分）。
  const hasWritingEvidence = Array.isArray(results.writing) && results.writing.length > 0
  // 实际用时只报 conductor 记录的各阶段秒数之和；缺失即不报，绝不推算等级/分数。
  const stageSeconds = results.stageSeconds ?? {}
  const elapsedStages = hasWritingEvidence ? STAGES : ['listening', 'reading']
  const totalElapsedSeconds = elapsedStages.every(name => Number.isFinite(Number(stageSeconds[name])) && stageSeconds[name] != null)
    ? elapsedStages.reduce((sum, name) => sum + Number(stageSeconds[name]), 0)
    : null
  const listeningBandLabel = estimatedBandLabel('listening', results.listening?.correct, results.listening?.total)
  const readingBandLabel = estimatedBandLabel('reading', results.reading?.correct, results.reading?.total)
  // 逐题精听 / 逐题精读：全高替换为真实 StudyReview，返回回到原成绩页（不触发重考/清快照）。
  // 不自动播放：回放字幕由 StudyReview 内组件按用户手势控制。
  if (reviewSection && results[reviewSection]) {
    return (
      <div className="exam-runner exam-runner--review">
        <div className="exam-review-host">
          <StudyReviewBoundary
            fallback={(
              <div className="exam-review-fallback">
                <p>复盘载入失败，成绩不受影响。</p>
                <button type="button" className="exam-btn" onClick={() => setReviewSection(null)}>返回成绩</button>
              </div>
            )}
          >
            <Suspense fallback={<p className="exam-review-loading">正在载入复盘…</p>}>
              <StudyReview
                exam={exam}
                section={reviewSection}
                results={results[reviewSection]}
                data={state.data?.[reviewSection]}
                elapsedSeconds={stageSeconds[reviewSection] ?? undefined}
                onBack={() => setReviewSection(null)}
              />
            </Suspense>
          </StudyReviewBoundary>
        </div>
      </div>
    )
  }

  return (
    <div className="exam-runner">
      <section className="exam-results" aria-label="模考结果">
        <header className="exam-results-head">
          <h1>模考成绩</h1>
          <p className="exam-results-sub">{exam.title} · {state.strict ? '严格模考' : '练习模式'}{totalElapsedSeconds != null ? ` · 用时 ${fmtClock(totalElapsedSeconds)}` : ''}{expiredLabels.length > 0 ? ` · ${expiredLabels.join('、')}到时自动交卷` : ''}</p>
        </header>
        <div className="exam-scorecards">
          <div className="exam-scorecard">
            <span className="exam-scorecard-label">听力</span>
            <span className="exam-scorecard-value">{results.listening.correct}/{results.listening.total}</span>
            {listeningBandLabel && (
              <span className="exam-scorecard-band" title={ESTIMATED_BAND_TOOLTIP}>{listeningBandLabel}</span>
            )}
            {Number.isFinite(Number(stageSeconds.listening)) && stageSeconds.listening != null && (
              <span className="exam-scorecard-elapsed">用时 {fmtClock(stageSeconds.listening)}</span>
            )}
            {results.listening.total > 0 && (
              <button type="button" className="exam-btn exam-scorecard-btn" onClick={() => setReviewSection('listening')}>
                逐题精听
              </button>
            )}
          </div>
          <div className="exam-scorecard">
            <span className="exam-scorecard-label">阅读</span>
            <span className="exam-scorecard-value">{results.reading.correct}/{results.reading.total}</span>
            {readingBandLabel && (
              <span className="exam-scorecard-band" title={ESTIMATED_BAND_TOOLTIP}>{readingBandLabel}</span>
            )}
            {Number.isFinite(Number(stageSeconds.reading)) && stageSeconds.reading != null && (
              <span className="exam-scorecard-elapsed">用时 {fmtClock(stageSeconds.reading)}</span>
            )}
            {results.reading.total > 0 && (
              <button type="button" className="exam-btn exam-scorecard-btn" onClick={() => setReviewSection('reading')}>
                逐题精读
              </button>
            )}
          </div>
          {hasWritingEvidence && results.writing.map(task => (
            <div className="exam-scorecard" key={task.id}>
              <span className="exam-scorecard-label">写作 Task {task.taskNumber}</span>
              <span className="exam-scorecard-value" data-met={task.met || undefined}>{task.words}/{task.minWords} 词</span>
            </div>
          ))}
        </div>
        <div className="exam-results-actions">
          <button type="button" className="exam-btn exam-btn-primary" onClick={onCopy}>
            {copied ? '已复制 AI 复盘提示词' : '复制 AI 复盘提示词'}
          </button>
          {/* 新一轮 = 走与退出相同的归档后回预检路径（归档未成功时 onExit 会拦截并提示重试） */}
          <button type="button" className="exam-btn" onClick={onExit}>新一轮</button>
          {/* 退出只清草稿快照；已归档成绩保留在「历史成绩」里，文案必须说清这一点 */}
          <button type="button" className="exam-btn" onClick={onExit}>退出并清除草稿（历史成绩保留）</button>
          {onBack && <button type="button" className="exam-btn" onClick={onBack}>返回选卷</button>}
        </div>
        {saveError && (
          <div className="exam-saveerror" role="alert">
            <span>{saveError}</span>
            <button type="button" className="exam-btn" onClick={onRetrySave}>重试保存</button>
          </div>
        )}
        {archiveError && (
          <div className="exam-saveerror" role="alert">
            <span>{archiveError}</span>
            <button type="button" className="exam-btn" onClick={onRetryArchive}>重试归档</button>
          </div>
        )}
        {promptFallback && (
          <textarea className="exam-prompt-fallback" readOnly value={promptFallback} rows={10} onFocus={e => e.currentTarget.select()} />
        )}
        <details className="exam-review" open>
          <summary>听力逐题证据（{results.listening.correct}/{results.listening.total}）</summary>
          <ReviewTable items={results.listening.items} />
        </details>
        <details className="exam-review" open>
          <summary>阅读逐题证据（{results.reading.correct}/{results.reading.total}）</summary>
          <ReviewTable items={results.reading.items} />
        </details>
        {hasWritingEvidence && (
          <details className="exam-review" open>
            <summary>写作原文与词数证据</summary>
            {results.writing.map(task => (
              <div className="exam-writing-evidence" key={task.id}>
                <p className="exam-writing-evidence-head">
                  Task {task.taskNumber} · {task.words}/{task.minWords} 词 · {task.met ? '达标' : '未达标'}
                </p>
                <p className="exam-writing-evidence-prompt">{task.prompt}</p>
                <pre className="exam-writing-evidence-text">{task.text === '' ? '（未作答）' : task.text}</pre>
              </div>
            ))}
          </details>
        )}
        {/* 仅结果页渲染的证据面板（E3 提供）；缺失或渲染失败时降级为不渲染 */}
        <Suspense fallback={null}>
          <EvidenceBoundary>
            <EvidencePanel state={state} exam={exam} />
          </EvidenceBoundary>
        </Suspense>
      </section>
    </div>
  )
}

function ReviewTable({ items }) {
  return (
    <table className="exam-review-table">
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">题目</th>
          <th scope="col">我的答案</th>
          <th scope="col">正确答案</th>
          <th scope="col">样卷解析</th>
        </tr>
      </thead>
      <tbody>
        {items.map(item => (
          <tr key={item.id} data-correct={item.correct || undefined}>
            <td>{item.number}</td>
            <td>{item.prompt}</td>
            <td>{item.answer === '' ? '（未作答）' : item.answer}</td>
            <td>{item.key}</td>
            <td>{item.explanation || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
