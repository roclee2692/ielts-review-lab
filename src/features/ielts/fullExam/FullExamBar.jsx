// 全程机考（听力 → 阅读 → 写作）与原生菜单栏计时器的桥接条。
// 自身不渲染任何界面：负责把 conductor 状态映射成 op:"examState" 推给原生 TimerBar，
// 并在挂载期间接管 window.__ieltsExamCommand，让菜单栏按钮直达本运行器。
//
// Props 契约（ExamRunner 仅在考试进行中渲染本组件）：
// - state         fullExam/conductor 的会话状态（stageIndex / data[stage].index / durations /
//                 deadline / pausedRemainingMs / strict / attemptId / examTitle / phase）
// - paused        是否处于暂停（练习模式才有）
// - onTogglePause()  练习模式暂停/继续；严格模式下原生命令会被忽略
// - onSection(index) 在当前阶段内切换展示的 section（听力 part / 阅读 passage / 写作 task）
// - exam          可选；传入试卷对象后，合成样板卷（isSyntheticSample）的听力可按
//                 LISTENING_AUDIO_MANIFEST 显示真实倒计时；不给则听力退化为已用时/仅段号
//
// 听力计时来源优先级：
// 1. data.listening.reviewDeadline（墙钟，音频播完后的检查期截止时间）
// 2. data.listening.audioCursor {part, offsetSec} + 音频清单（仅限样板卷，防止长卷/导入卷误用）
// 3. 都不可用时：有 cursor 显示当前 part 已用时（timeDisplay:"elapsed"），否则只显示段号（"hidden"）

import { useEffect, useRef } from 'react'
import { setExamBridgeSuppressed } from '../exam/ExamSessionEngine.js'

const FULL_EXAM_STAGES = ['listening', 'reading', 'writing']

const DEFAULT_STAGE_SECTIONS = {
  listening: { count: 4, labels: ['Part 1', 'Part 2', 'Part 3', 'Part 4'] },
  reading: { count: 3, labels: ['Passage 1', 'Passage 2', 'Passage 3'] },
  writing: { count: 2, labels: ['Task 1', 'Task 2'] },
}

// Vite 会把 glob 解析为构建期查找：清单文件存在就自动打包，两个位置都还不存在时
// 得到空对象，本组件按「无清单」退化，构建不会失败。
const audioManifestModules = import.meta.glob(
  ['../exam/audioManifest.js', './audioManifest.js'],
  { eager: true, import: 'LISTENING_AUDIO_MANIFEST' },
)
const BUNDLED_AUDIO_MANIFEST = Object.values(audioManifestModules).find(Boolean) ?? null

let audioManifestOverride = null

/** 测试与嵌入方注入音频清单用；传 null 恢复为构建期内置清单。 */
export function setFullExamAudioManifest(manifest) {
  audioManifestOverride = manifest ?? null
}

// 原生端按 sessionId + revision 去重：跨挂载单调递增，重挂同一场考试也不会被忽略。
let nativeRevision = 0

function stageOf(state) {
  return FULL_EXAM_STAGES[state?.stageIndex] ?? 'listening'
}

function clampIndex(value, count) {
  const parsed = Math.trunc(Number(value))
  const base = Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  return Math.min(base, Math.max(count - 1, 0))
}

function stageSections(state, exam) {
  const stage = stageOf(state)
  if (exam) {
    if (stage === 'listening') {
      const parts = Array.isArray(exam.listening?.parts) ? exam.listening.parts : null
      if (parts && parts.length > 0) {
        return { count: parts.length, labels: parts.map((_, i) => `Part ${i + 1}`) }
      }
    } else if (stage === 'reading') {
      const passages = Array.isArray(exam.reading?.passages) ? exam.reading.passages : null
      if (passages && passages.length > 0) {
        return { count: passages.length, labels: passages.map((_, i) => `Passage ${i + 1}`) }
      }
    } else {
      const tasks = Array.isArray(exam.writing?.tasks)
        ? exam.writing.tasks
        : [exam.writing?.task1, exam.writing?.task2].filter(Boolean)
      if (tasks.length > 0) {
        return { count: tasks.length, labels: tasks.map((_, i) => `Task ${i + 1}`) }
      }
    }
  }
  return DEFAULT_STAGE_SECTIONS[stage]
}

// 清单里至少有一个 Part 带真实时长才算可用（导入卷缺音频的 Part durationSec 为 0）。
function manifestHasDurations(manifest) {
  const parts = Array.isArray(manifest?.parts) ? manifest.parts : []
  return parts.some((entry) => Number(entry?.durationSec) > 0)
}

// 试卷自带清单：长样板卷（original-coasts-01 的 full/partN.m4a 长清单）与本地导入卷
// （解码出的真实时长清单）都走这里，覆盖内置短清单与外部 override。
function examOwnedAudioManifest(exam) {
  const manifest = exam?.audioManifest
  if (!manifest || !manifestHasDurations(manifest)) return null
  const parts = Array.isArray(exam?.listening?.parts) ? exam.listening.parts : null
  const manifestParts = Array.isArray(manifest.parts) ? manifest.parts : null
  if (!parts || !manifestParts || parts.length !== manifestParts.length) return null
  return manifest
}

// 听力时长清单优先级：
// 1. exam.audioManifest（长卷/导入卷自带，按其真实时长计算）
// 2. 构建期内置短清单 + 外部 override——仅限未自带清单的合成样板卷，
//    且段数对得上；长样板卷绝不借用短样板时长（会显示错误的剩余时间）。
function usableAudioManifest(exam) {
  if (!exam) return null
  const owned = examOwnedAudioManifest(exam)
  if (owned) return owned
  if (exam.isSyntheticSample !== true || exam.id === 'original-coasts-01') return null
  const manifest = audioManifestOverride ?? BUNDLED_AUDIO_MANIFEST
  if (!manifest || manifest.isSyntheticSample !== true) return null
  const parts = Array.isArray(exam.listening?.parts) ? exam.listening.parts : null
  const manifestParts = Array.isArray(manifest.parts) ? manifest.parts : null
  if (!parts || !manifestParts || parts.length !== manifestParts.length) return null
  return manifest
}

function computeListeningTiming(state, exam, nowMs) {
  const data = state?.data?.listening ?? {}
  const deadline = Number(data.reviewDeadline)
  if (Number.isFinite(deadline) && deadline > 0) {
    return { timeDisplay: 'remaining', remainingMs: Math.max(0, Math.round(deadline - nowMs)) }
  }

  const cursor = data.audioCursor ?? null
  const part = Math.trunc(Number(cursor?.part))
  const offsetSec = Number(cursor?.offsetSec)
  const hasCursor = Number.isInteger(part) && part >= 1 && Number.isFinite(offsetSec) && offsetSec >= 0

  const manifest = usableAudioManifest(exam)
  if (manifest && hasCursor) {
    const parts = manifest.parts ?? []
    const current = parts.find((entry) => Number(entry?.part) === part)
    const durationSec = Number(current?.durationSec)
    // durationSec<=0 表示该 Part 没有可信时长（如导入卷缺音频）：退回已用时显示，不编造剩余时间。
    if (Number.isFinite(durationSec) && durationSec > 0) {
      const laterPartsMs = parts
        .filter((entry) => Number(entry?.part) > part)
        .reduce((sum, entry) => sum + Math.max(0, Number(entry.durationSec) || 0) * 1000, 0)
      const reviewSeconds = Math.max(0, Number(manifest.reviewSeconds) || 0)
      const currentLeftMs = Math.max(0, durationSec * 1000 - Math.max(0, offsetSec) * 1000)
      return {
        timeDisplay: 'remaining',
        remainingMs: Math.round(currentLeftMs + laterPartsMs + reviewSeconds * 1000),
        cursorPart: part,
        cursorOffsetMs: Math.round(offsetSec * 1000),
      }
    }
  }

  if (hasCursor) {
    return { timeDisplay: 'elapsed', cursorPart: part, cursorOffsetMs: Math.round(offsetSec * 1000) }
  }
  return { timeDisplay: 'hidden' }
}

function buildExamBarPayload({ state, paused, exam, nowMs, sectionElapsed, frozenListening }) {
  if (!state || state.phase === 'finished') return null
  const stage = stageOf(state)
  const sections = stageSections(state, exam)
  const stageData = state?.data?.[stage] ?? {}
  const currentSection = clampIndex(stageData.index ?? 0, sections.count)

  const stageDurationMs = Math.max(60_000, Math.round(Number(state?.durations?.[stage]) || 0))
  const sectionElapsedMs = Array.from({ length: sections.count }, (_, i) => Math.max(0, Math.round(sectionElapsed[i] ?? 0)))

  let timing
  if (stage === 'listening') {
    const frozen = frozenListening
    timing = paused && frozen && frozen.stageIndex === (state?.stageIndex ?? 0) && frozen.timing
      ? frozen.timing
      : computeListeningTiming(state, exam, nowMs)
  } else {
    timing = { timeDisplay: 'remaining' }
  }

  let remainingMs
  if (stage === 'listening') {
    remainingMs = timing.remainingMs ?? stageDurationMs
  } else if (paused) {
    remainingMs = Math.max(0, Math.round(Number(state?.pausedRemainingMs) || 0))
  } else {
    const deadline = Number(state?.deadline?.[stage])
    remainingMs = Number.isFinite(deadline) && deadline > 0
      ? Math.max(0, Math.round(deadline - nowMs))
      : stageDurationMs
  }
  const durationMs = Math.max(stageDurationMs, remainingMs)

  if (timing.cursorPart != null) {
    const cursorIndex = timing.cursorPart - 1
    if (cursorIndex >= 0 && cursorIndex < sectionElapsedMs.length) {
      sectionElapsedMs[cursorIndex] = timing.cursorOffsetMs ?? sectionElapsedMs[cursorIndex]
    }
  }

  return {
    sessionId: `fullexam:${state.attemptId || 'session'}`,
    revision: null, // 由调用方补上，保证跨挂载单调
    subject: stage,
    examId: state.examId ?? null,
    examTitle: state.examTitle ?? '',
    environment: 'native',
    mode: state.strict ? 'strict' : 'practice',
    currentSection,
    sectionCount: sections.count,
    sectionLabels: sections.labels.slice(),
    durationMs,
    elapsedMs: Math.max(0, durationMs - remainingMs),
    remainingMs,
    sectionElapsedMs,
    deadline: state?.deadline?.[stage] ?? null,
    status: paused ? 'paused' : 'running',
    difficultyCount: 0,
    interrupted: false,
    clockAnomaly: null,
    fullExam: true,
    timeDisplay: timing.timeDisplay,
  }
}

export default function FullExamBar({ state, paused = false, onTogglePause, onSection, exam }) {
  const stateRef = useRef(state)
  stateRef.current = state
  const propsRef = useRef({})
  propsRef.current = { paused, onTogglePause, onSection, exam }

  const sectionElapsedRef = useRef({ stageIndex: null, sections: [] })
  const lastPushAtRef = useRef(0)
  const frozenListeningRef = useRef(null)
  const lastAttemptIdRef = useRef(null)
  const lastPayloadRef = useRef(null)

  const postToNative = (payload) => {
    const bank = globalThis.window?.webkit?.messageHandlers?.bank
    if (!bank || typeof bank.postMessage !== 'function' || !payload) return
    try {
      const maybePromise = bank.postMessage({ op: 'examState', state: payload })
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {})
      }
    } catch {
      // 原生桥不可用只影响菜单栏显示，不能打断考试本身。
    }
  }

  const pushRef = useRef(null)
  if (pushRef.current === null) {
    pushRef.current = (forceIdle = false) => {
      const current = { ...propsRef.current, state: stateRef.current }
      if (!current.state) return
      nativeRevision += 1

      let payload
      if (forceIdle) {
        payload = lastPayloadRef.current
          ? {
              ...lastPayloadRef.current,
              revision: nativeRevision,
              status: 'idle',
              remainingMs: lastPayloadRef.current.durationMs,
              timeDisplay: 'remaining',
            }
          : null
      } else {
        const nowMs = Date.now()
        const stageIndex = Number.isInteger(current.state.stageIndex) ? current.state.stageIndex : 0

        // 换卷（新 attemptId）时清空上一场的段落用时缓存与听力冻结值，避免串场。
        if (lastAttemptIdRef.current !== (current.state.attemptId ?? null)) {
          lastAttemptIdRef.current = current.state.attemptId ?? null
          sectionElapsedRef.current = { stageIndex: null, sections: [] }
          frozenListeningRef.current = null
        }

        // 按展示位置累计各段用时：只在运行中累计，暂停与跨阶段切换时冻结/重置。
        const elapsed = sectionElapsedRef.current
        if (elapsed.stageIndex !== stageIndex) {
          elapsed.stageIndex = stageIndex
          elapsed.sections = []
        }
        if (!current.paused && lastPushAtRef.current > 0) {
          const deltaMs = Math.min(Math.max(nowMs - lastPushAtRef.current, 0), 60_000)
          const sections = stageSections(current.state, current.exam)
          let index = clampIndex(current.state?.data?.[stageOf(current.state)]?.index ?? 0, sections.count)
          // 听力阶段按正在播放的 Part 累计（浏览位置只是查看，不代表音频走到哪）。
          if (stageOf(current.state) === 'listening') {
            const cursorPart = Math.trunc(Number(current.state?.data?.listening?.audioCursor?.part))
            if (Number.isInteger(cursorPart) && cursorPart >= 1 && cursorPart <= sections.count) {
              index = cursorPart - 1
            }
          }
          elapsed.sections[index] = (elapsed.sections[index] ?? 0) + deltaMs
        }
        lastPushAtRef.current = nowMs

        payload = buildExamBarPayload({
          state: current.state,
          paused: current.paused,
          exam: current.exam,
          nowMs,
          sectionElapsed: elapsed.sections,
          frozenListening: frozenListeningRef.current,
        })

        const stage = stageOf(current.state)
        if (stage === 'listening' && payload) {
          if (current.paused) {
            if (frozenListeningRef.current?.stageIndex !== stageIndex) {
              frozenListeningRef.current = { stageIndex, timing: payload.timeDisplay === 'remaining' ? { timeDisplay: 'remaining', remainingMs: payload.remainingMs } : null }
            }
          } else {
            frozenListeningRef.current = null
          }
        }
      }
      if (!payload) return
      payload.revision = nativeRevision
      lastPayloadRef.current = payload
      postToNative(payload)
    }
  }

  const commandRef = useRef(null)
  if (commandRef.current === null) {
    commandRef.current = (cmd) => {
      const state = stateRef.current
      const { onTogglePause: toggle, onSection: select } = propsRef.current
      if (!state || state.phase !== 'running') return null
      const type = cmd?.type
      const strict = Boolean(state.strict)
      const stage = stageOf(state)
      const count = stageSections(state, propsRef.current.exam).count
      const currentSection = clampIndex(state?.data?.[stage]?.index ?? 0, count)

      if (type === 'PAUSE' || type === 'RESUME' || type === 'TOGGLE_PAUSE') {
        if (strict) return null
        toggle?.()
        return null
      }
      if (type === 'SELECT_SECTION') {
        const target = Math.trunc(Number(cmd?.payload?.section))
        if (!Number.isFinite(target) || target < 0 || target >= count) return null
        if (strict && target !== currentSection) return null
        select?.(target)
        return null
      }
      if (type === 'PREVIOUS_SECTION' || type === 'NEXT_SECTION') {
        if (strict) return null
        const target = type === 'NEXT_SECTION' ? currentSection + 1 : currentSection - 1
        if (target < 0 || target >= count) return null
        select?.(target)
        return null
      }
      // MARK_DIFFICULTY / RECORD_REPLAY / FINISH / SET_FLOATING_TIMER 等一概不下发：
      // 严格机考不允许任何捷径，练习模式的结束/标记也一律在应用内完成。
      return null
    }
  }

  // 挂载期间接管命令桥并独占原生菜单栏：单科/伴随引擎的推送在此期间静默。
  useEffect(() => {
    const previousCommand = globalThis.window?.__ieltsExamCommand
    globalThis.window.__ieltsExamCommand = (cmd) => commandRef.current(cmd)
    setExamBridgeSuppressed(true)
    pushRef.current()

    const intervalId = globalThis.setInterval(() => pushRef.current(), 1000)
    return () => {
      globalThis.clearInterval(intervalId)
      pushRef.current(true)
      if (typeof previousCommand === 'function') {
        globalThis.window.__ieltsExamCommand = previousCommand
      } else {
        delete globalThis.window.__ieltsExamCommand
      }
      setExamBridgeSuppressed(false)
    }
  }, [])

  // 每次 conductor 状态变化（渲染）都把最新映射推给原生；间隔推送负责墙钟走时与音频续播校正。
  useEffect(() => {
    pushRef.current()
  })

  return null
}
