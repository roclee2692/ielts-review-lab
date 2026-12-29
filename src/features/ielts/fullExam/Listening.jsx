import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LISTENING_AUDIO_MANIFEST as MANIFEST } from './audioManifest.js'
import { isBundledPaper } from './paperLibrary.js'
import { resolveSliceAudioSource } from './slicePractice.js'
import ListeningDeviceCheck from './ListeningDeviceCheck.jsx'
import NativeCompletion, { completionGroups } from './NativeCompletion.jsx'
import './Listening.css'

export { ListeningDeviceCheck as DeviceCheck }

// 资源定位：web 端走 Vite BASE_URL；mac 壳用 WKWebView loadFileURL(dist/index.html)，
// BASE_URL 为 '/' 时会指到文件系统根，file 协议下必须相对 index.html 解析。
const audioUrl = (file) => {
  const base = import.meta.env.BASE_URL || '/'
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') {
    const rel = base === '/' ? '' : base.replace(/^\/+/, '')
    return `${rel}${rel && !rel.endsWith('/') ? '/' : ''}ielts-exam/${file}`
  }
  return `${base}ielts-exam/${file}`
}

const clampVolume = (v) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : 1)
const fmt = (sec) => {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// 导入真题只接受本机自有音频（本地 objectURL blob: 或 data:audio），绝不外呼。
const isSafeImportedAudio = (url) => {
  const s = String(url ?? '')
  if (!s) return false
  if (s.startsWith('blob:')) return true
  return s.startsWith('data:audio/')
}

// 长样板卷（original-coasts-01）的音频是打包进 public/ielts-exam/ 的固定资产：
// 只接受相对路径（可含一层子目录如 full/partN.m4a），绝不接受远程 URL 或越界路径。
const TRUSTED_ASSET_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*\.m4a$/
const isTrustedAssetFile = (file) =>
  typeof file === 'string' && !file.includes('..') && TRUSTED_ASSET_FILE_RE.test(file)

// 长样板卷（original-coasts-01）必须用 exam.audioManifest 的 full/partN.m4a（短清单 part1.m4a 会放错片段），
// 且绝不回退到内置短清单；不可信的 file 按缺音频处理（可见错误，不回退、不外呼）。
const LONG_SAMPLE_ID = 'original-coasts-01'
const isLongSampleExam = (exam, sample) =>
  Boolean(sample) && exam?.id === LONG_SAMPLE_ID && exam?.isSyntheticSample === true

// 内置试卷（paperLibrary.js 精确身份校验通过才可信）：音频清单只认本机相对路径
// `<id>/partN.mp3`（打包进 public/ielts-exam/ 的固定资产），绝不接受远程/越界路径，
// 也绝不回退到合成样板音频。伪造的同 id 导入对象过不了 isBundledPaper 身份校验。
const isBundledAudioFile = (file, examId, partNum) =>
  typeof examId === 'string' && examId !== '' && file === `${examId}/part${partNum}.mp3`

// 题目配图（figureUrl）：只接受本地 data URL 栅格图（png/jpeg/gif/webp 的 base64），
// 绝不接受远程 URL、SVG data URI 或 javascript: 等可执行/外呼来源。
const FIGURE_URL_RE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=_-]+$/
const safeFigureUrl = (url) => {
  if (typeof url !== 'string') return ''
  const cleaned = url.trim().replace(/\s/g, '')
  return FIGURE_URL_RE.test(cleaned) ? cleaned : ''
}

const LISTENING_TYPE_ALIASES = {
  'true-false-notgiven': 'tfng',
  'true-false-ng': 'tfng',
  'yes-no-notgiven': 'ynng',
  'yes-no-ng': 'ynng',
  'multiple-choice': 'mcq',
  'single-choice': 'mcq',
  'multiple-answers': 'mcq-multi',
  'multi-select': 'mcq-multi',
  'choose-two': 'mcq-multi',
  'matching-headings': 'matching',
  'matching-information': 'matching',
  'matching-features': 'matching',
  'matching-endings': 'matching',
}
const normListeningType = (raw) => {
  const s = String(raw ?? '').toLowerCase().trim()
  return LISTENING_TYPE_ALIASES[s] ?? s
}

const optionText = (option) => {
  if (typeof option === 'string') return option
  if (option && typeof option === 'object') return String(option.text ?? option.label ?? option.value ?? '')
  return String(option ?? '')
}

// 题面文本安全归一：清掉规范化后残留的竖线分隔、模板花括号与 Markdown 星号，
// 只保留文字本身（绝不注入原始 HTML，也不显示答案键等字段）。
const cleanInlineChars = (text) =>
  String(text ?? '')
    .replace(/\|+/g, ' ')
    .replace(/[{}]/g, '')
const plainDisplayText = (value) =>
  cleanInlineChars(Array.isArray(value) ? value.map((v) => String(v ?? '')).join(' ') : String(value ?? ''))
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const instructionString = (value) => {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value.instruction : value
  return Array.isArray(v) ? v.map((x) => String(x ?? '')).join(' ') : String(v ?? '')
}
const instructionKey = (value) => plainDisplayText(instructionString(value))

// Part heading de-duplication: real papers often carry titles like
// "Part 1 · Part 1 · Topic" or a bare "Part 1". The Part switcher already
// shows the current part, so strip repeated leading "Part N" labels and
// suppress a heading that is nothing but the part label.
function strippedPartTitle(part) {
  const raw = String(part?.title ?? '').trim()
  const n = Number(part?.part)
  if (!raw || !Number.isFinite(n)) return raw
  let t = raw
  for (;;) {
    const m = t.match(new RegExp(`^Part\\s+${n}\\b\\s*([·:\\-—])?\\s*(.*)$`, 'i'))
    if (!m) break
    const rest = (m[2] ?? '').trim()
    if (!rest) { t = ''; break }
    if (m[1] || new RegExp(`^Part\\s+${n}\\b`, 'i').test(rest)) { t = rest; continue }
    break
  }
  if (!t || plainDisplayText(t).toLowerCase() === `part ${n}`) return ''
  return t
}

// React 安全的内联富文本：**bold** → <strong>，*italic* → <em>；其余文本清竖线/花括号/残星。
function RichText({ text }) {
  const raw = String(text ?? '')
  const nodes = []
  const pushPlain = (s) => {
    const cleaned = cleanInlineChars(s).replace(/\*/g, '')
    if (cleaned) nodes.push(cleaned)
  }
  const re = /\*\*([^*]+?)\*\*|\*([^*]+?)\*/g
  let last = 0
  let m
  let k = 0
  while ((m = re.exec(raw)) !== null) {
    pushPlain(raw.slice(last, m.index))
    const inner = cleanInlineChars(m[1] ?? m[2] ?? '')
    nodes.push(
      m[1] !== undefined ? (
        <strong key={k++}>{inner}</strong>
      ) : (
        <em key={k++}>{inner}</em>
      ),
    )
    last = m.index + m[0].length
  }
  pushPlain(raw.slice(last))
  return <>{nodes}</>
}

// 选项作答值：优先取 "A. …" / "iii. …" 的显式标号；无标号纯文本选项按位置回退字母，
// 保证选择第二项存下的是 'B' 而非文本首字母（与 Reading 的 optionValue 语义一致）。
function optionLetter(option, i) {
  const text = optionText(option).trim().replace(/^\*+/, '').trim()
  const letter = text.match(/^([A-Z])(?:[.)、:：]|\s+|$)/)
  if (letter) return letter[1]
  const roman = text.match(/^([ivxl]+)[.)、:：]/i)
  if (roman) return roman[1].toLowerCase()
  if (/^[A-Za-z]$/.test(text)) return text.toUpperCase()
  return String.fromCharCode(65 + i)
}

// 连续同组判定（与 Reading 的 newGroup 口径一致，并把 answerGroup 纳入组边界）：
// instruction 相同、题型相同、answerGroup 相同的一串题视为同一组——组内 instruction
// 只出现一次、同一 figureUrl 只展示一次、组内共享的 options 可供组内缺 options 的题继承。
function buildQuestionMeta(questions) {
  const list = Array.isArray(questions) ? questions : []
  const groups = []
  list.forEach((q, i) => {
    const prev = list[i - 1]
    const isNewGroup =
      !prev ||
      normListeningType(prev?.type) !== normListeningType(q?.type) ||
      instructionKey(prev) !== instructionKey(q) ||
      String(prev?.answerGroup ?? '') !== String(q?.answerGroup ?? '')
    if (isNewGroup) groups.push([])
    groups[groups.length - 1].push(i)
  })
  const meta = new Array(list.length).fill(null)
  // 同一 Part 内重复的 instruction 与同一张配图只展示第一次（控件仍逐题保留），
  // 避免规范化题面把同一说明/示意图在每道题上重复撑高页面。
  const seenFigures = new Set()
  const seenInstructions = new Set()
  for (const group of groups) {
    const optionsIndex = group.find((i) => Array.isArray(list[i]?.options) && list[i].options.length > 0)
    const groupOptions = optionsIndex == null ? null : list[optionsIndex].options
    group.forEach((qIndex) => {
      const q = list[qIndex]
      const figureUrl = safeFigureUrl(q?.figureUrl)
      const showFigure = Boolean(figureUrl) && !seenFigures.has(figureUrl)
      if (showFigure) seenFigures.add(figureUrl)
      const instrKey = instructionKey(q)
      const showInstruction = Boolean(instrKey) && !seenInstructions.has(instrKey)
      if (showInstruction) seenInstructions.add(instrKey)
      meta[qIndex] = {
        showInstruction,
        effectiveOptions: Array.isArray(q?.options) && q.options.length > 0 ? q.options : groupOptions,
        figureUrl,
        showFigure,
      }
    })
  }
  return meta
}

// 地图匹配组的安全准入：选项必须从 A 起连续，且每项去掉自身标号后只剩对应字母
// （如 "A" 或 "A. A"），避免把带描述文字的普通 matching/mcq 选项误收进答案表。
function bareLetterChoices(options) {
  if (!Array.isArray(options) || options.length < 2 || options.length > 26) return null
  const letters = []
  for (let i = 0; i < options.length; i += 1) {
    const expected = String.fromCharCode(65 + i)
    const raw = optionText(options[i]).trim().replace(/^\*+|\*+$/g, '').trim()
    let letter = ''
    if (/^[A-Za-z]$/.test(raw)) {
      letter = raw.toUpperCase()
    } else {
      const match = raw.match(/^([A-Za-z])\s*[.)、:：]\s*([A-Za-z])$/) ?? raw.match(/^([A-Za-z])\s+([A-Za-z])$/)
      if (match && match[1].toUpperCase() === match[2].toUpperCase()) letter = match[1].toUpperCase()
    }
    if (letter !== expected) return null
    letters.push(letter)
  }
  return letters
}

// 仅把“安全 data:image 配图 + 连续 matching + 同套纯字母选项”的题段合成地图组；
// 其余题（无图、非 matching、选项带文字、图不安全）继续走旧逐题渲染，互不影响。
function findMapGroups(questions, meta, completionByNumber) {
  const list = Array.isArray(questions) ? questions : []
  const groups = []
  const isCompletion = (q, index) => completionByNumber?.has(q?.number ?? index + 1)
  for (let i = 0; i < list.length; i += 1) {
    const q = list[i]
    const m = meta?.[i]
    if (!q || !m || isCompletion(q, i)) continue
    if (normListeningType(q?.type) !== 'matching') continue
    const figureUrl = m.figureUrl
    if (!figureUrl || !m.showFigure) continue
    const letters = bareLetterChoices(m.effectiveOptions ?? q?.options)
    if (!letters) continue
    const instrKey = instructionKey(q)
    const indices = [i]
    for (let j = i + 1; j < list.length; j += 1) {
      const next = list[j]
      const nextMeta = meta?.[j]
      if (!next || !nextMeta || isCompletion(next, j)) break
      if (normListeningType(next?.type) !== 'matching') break
      if (instructionKey(next) !== instrKey) break
      const nextLetters = bareLetterChoices(nextMeta.effectiveOptions ?? next?.options)
      if (!nextLetters || nextLetters.join('') !== letters.join('')) break
      if (nextMeta.figureUrl && nextMeta.figureUrl !== figureUrl) break
      indices.push(j)
    }
    if (indices.length >= 2) {
      groups.push({ start: i, indices, figureUrl, letters })
      i = indices[indices.length - 1]
    }
  }
  return groups
}

// 统一 Part 形状：part / partNumber 都归一为 1–4 的整数并按序排列。
const normalizeParts = (exam) => {
  const raw = Array.isArray(exam?.listening?.parts) ? exam.listening.parts : []
  return raw
    .map((p, i) => {
      const num = Math.floor(Number(p?.part ?? p?.partNumber ?? i + 1))
      return { ...p, part: Number.isFinite(num) && num >= 1 ? Math.min(4, num) : i + 1 }
    })
    .sort((a, b) => a.part - b.part)
}

/**
 * 听力考试舞台（Listening stage）。
 *
 * Props 契约（与 Reading/Writing 一致，由考试壳注入）：
 * - exam       考试对象（本组件只读 exam.listening.parts / exam.isSyntheticSample）
 * - strict     严格机考模式：只播一遍、不能拖动/重播；且不显示 is-cue 高亮（不得用时间点提示答案位置）
 * - data       本阶段持久数据 { answers, flags, index, audioCursor, audioDone, reviewDeadline }
 * - patch      patch(partialObject) 同步浅合并持久化；本组件持有以上键的写权
 * - onComplete 复习倒计时归零后回调，恰好触发一次
 * - paused     父层全局暂停：暂停播放并冻结复习倒计时；父层负责在恢复时平移 data.reviewDeadline
 *              （绝对时间戳，暂停期间不变、恢复时前移），本组件实时跟随该 prop
 * - volume     0–1
 * - preview / holdAudio 预览暂存：挂载时只定位（加载）首个 Part 的本地音频但绝不播放，
 *              题目可浏览/作答；用户点「开始听力」在同一手势内显式 audio.play() 后才释放
 *              （WKWebView 下尤其需要这次显式激活），并回调 onPreviewStart/onStart（若有）。
 *              两 props 任一为真即暂存；不传则保持旧行为：挂载即按断点自动播放。
 *
 * 音频来源：合成样板考试（exam.isSyntheticSample）按 audioManifest 播放本地 TTS 音频并可用其
 * cue 高亮（仅非严格模式）；导入的剑桥真题使用 exam.listening.parts[].audioUrl（仅限本地 blob:
 * 或 data:audio），缺音频时显示可见错误与重试，绝不回退到样板音频，也不自动跳到下一 Part。
 *
 * 播放模型：4 段音频无缝顺序播放；audioCursor={part, offsetSec} 随播放节流写入 patch，
 * 刷新后从断点续播。自动换 Part 时仅当用户仍停留在刚播完的 Part 才跟随视角，主动跳走过则不打扰。
 * 音频结束后进入 120s 检查期（绝对 deadline 持久化，刷新不重置，暂停时冻结），归零调 onComplete。
 */
export default function Listening({
  exam,
  strict = true,
  data,
  patch,
  onComplete,
  paused,
  volume = 1,
  preview = false,
  holdAudio = false,
  onPreviewStart,
  onStart,
}) {
  const parts = useMemo(() => normalizeParts(exam), [exam])
  const isSampleExam = Boolean(exam?.isSyntheticSample || exam?.listening?.isSyntheticSample)
  const longLocked = isLongSampleExam(exam, isSampleExam)
  // 内置试卷：只认 paperLibrary 的精确身份（伪造导入同 id/同清单也不可信），
  // 且只认 exam.audioManifest 里的 `<id>/partN.mp3`，绝不回退合成样板清单。
  // 分篇切片外壳是新对象、必过不了精确身份校验：仅当它能经
  // resolveSliceAudioSource 取回创建时的原始整卷、且该原卷通过
  // isBundledPaper 精确校验时，才按内置卷处理——且只认溯源里与选中
  // Part 精确对应的同一清单条目（仍按原卷 id 的文件白名单复核）。
  const sliceSource = resolveSliceAudioSource(exam)
  const trustedParent = sliceSource && isBundledPaper?.(sliceSource.parent)
    ? sliceSource.parent
    : null
  const bundled = Boolean(isBundledPaper?.(exam)) || Boolean(trustedParent)
  const bundledId = trustedParent ? trustedParent.id : exam?.id
  const sliceAudioEntry = trustedParent && sliceSource?.entry
    && isBundledAudioFile(sliceSource.entry.file, trustedParent.id, sliceSource.part)
    ? sliceSource.entry
    : null
  const bundledManifest = bundled && Array.isArray(exam?.audioManifest?.parts) ? exam.audioManifest : null
  // 长样板卷只认 exam.audioManifest（清单未生成时各 Part 走缺音频错误路径，绝不借用短样板片段）。
  const longManifest = longLocked && Array.isArray(exam?.audioManifest?.parts) ? exam.audioManifest : null
  const activeManifest = useMemo(
    () => (bundled ? bundledManifest ?? { parts: [] } : longLocked ? longManifest ?? { parts: [] } : MANIFEST),
    [bundled, bundledManifest, longLocked, longManifest],
  )
  const activeReviewSeconds =
    (bundled || longLocked) && Number.isFinite(Number(exam?.audioManifest?.reviewSeconds)) && Number(exam?.audioManifest?.reviewSeconds) > 0
      ? Math.round(Number(exam?.audioManifest?.reviewSeconds))
      : MANIFEST.reviewSeconds
  const manifestByPart = useMemo(() => {
    const map = new Map()
    ;(activeManifest.parts ?? []).forEach((entry, index) => {
      const num = Math.floor(Number(entry?.part))
      map.set(Number.isFinite(num) ? num : index + 1, entry)
    })
    return map
  }, [activeManifest])
  const partByNumber = useMemo(() => {
    const map = new Map()
    for (const p of parts) if (!map.has(p.part)) map.set(p.part, p)
    return map
  }, [parts])
  const partIndex = useCallback((num) => parts.findIndex((p) => p.part === num), [parts])

  const safeData = data ?? {}
  const [answers, setAnswers] = useState(() => ({ ...(safeData.answers ?? {}) }))
  const [flags, setFlags] = useState(() => ({ ...(safeData.flags ?? {}) }))
  const [browseIndex, setBrowseIndex] = useState(() => clampIndex(safeData.index, parts.length))
  const [focusedQuestionId, setFocusedQuestionId] = useState(null)
  const partScrollRef = useRef(null)
  // 预览暂存挂载时不把断点 Part 视为“正在播放”（否则恢复条/导航点会误报且暂停效应会误起播）。
  const [playingPart, setPlayingPart] = useState(() =>
    preview || holdAudio || safeData.audioDone ? null : safeData.audioCursor?.part ?? null,
  )
  const [blocked, setBlocked] = useState(false)
  const [missingPart, setMissingPart] = useState(null)
  const [playhead, setPlayhead] = useState(0)
  const [liveDuration, setLiveDuration] = useState(null)
  const [reviewLeft, setReviewLeft] = useState(null)
  const [audioFinished, setAudioFinished] = useState(() => Boolean(safeData.audioDone))
  const clampFontSize = (v) => {
    const n = Math.round(Number(v))
    return Number.isFinite(n) ? Math.min(19, Math.max(16, n)) : 17
  }
  const [fontSize, setFontSize] = useState(() => clampFontSize(safeData.size))
  const fontSizeRef = useRef(clampFontSize(safeData.size))
  // 预览暂存：released 表示本次挂载已由用户点击显式释放播放（一次性）。
  const [released, setReleased] = useState(false)
  const releasedRef = useRef(false)
  const holdRequested = Boolean(preview || holdAudio)
  const holdEffective = holdRequested && !released
  const holdEffectiveRef = useRef(holdEffective)
  holdEffectiveRef.current = holdEffective

  const audioRef = useRef(null)
  // 本组件拥有的持久化键的“最新本地值”，patch 时整体提交，避免 data prop 滞后导致旧值回写。
  const stageRef = useRef({
    answers: { ...(safeData.answers ?? {}) },
    flags: { ...(safeData.flags ?? {}) },
    index: clampIndex(safeData.index, parts.length),
    audioCursor: safeData.audioCursor ?? null,
    audioDone: Boolean(safeData.audioDone),
    reviewDeadline: safeData.reviewDeadline ?? null,
    size: clampFontSize(safeData.size),
  })
  const patchRef = useRef(patch)
  patchRef.current = patch
  const pausedRef = useRef(Boolean(paused))
  pausedRef.current = Boolean(paused)
  const browseIndexRef = useRef(browseIndex)
  browseIndexRef.current = browseIndex
  const lastCursorSaveRef = useRef(0)
  const completedRef = useRef(false)
  const reviewDeadlineRef = useRef(safeData.reviewDeadline ?? null)
  const startedRef = useRef(false)

  const stagePatch = useCallback((partial) => {
    Object.assign(stageRef.current, partial)
    patchRef.current?.({ ...stageRef.current })
  }, [])

  const setAnswer = (questionId, value) => {
    if (pausedRef.current) return
    const next = { ...stageRef.current.answers, [questionId]: value }
    setAnswers(next)
    stagePatch({ answers: next })
  }
  const toggleFlag = (questionId) => {
    if (pausedRef.current) return
    const next = { ...stageRef.current.flags, [questionId]: !stageRef.current.flags[questionId] }
    setFlags(next)
    stagePatch({ flags: next })
  }
  const changeFontSize = (delta) => {
    if (pausedRef.current) return
    const next = clampFontSize(fontSizeRef.current + delta)
    if (next === fontSizeRef.current) return
    fontSizeRef.current = next
    setFontSize(next)
    stagePatch({ size: next })
  }
  const gotoPart = (index) => {
    const clamped = clampIndex(index, parts.length)
    setBrowseIndex(clamped)
    setFocusedQuestionId(null)
    stagePatch({ index: clamped })
  }

  // 原生菜单栏经壳层 onSection 直接改写 data.index（不经过本组件 gotoPart）。
  // 这里只吸收外部写入并切换浏览位置：绝不调用 startPlayback，不打断正在播放的音频。
  const lastSyncedIndexRef = useRef(clampIndex(safeData.index, parts.length))
  useEffect(() => {
    const propIndex = clampIndex(safeData.index, parts.length)
    if (propIndex === lastSyncedIndexRef.current) return
    lastSyncedIndexRef.current = propIndex
    if (propIndex !== browseIndexRef.current) {
      setBrowseIndex(propIndex)
      setFocusedQuestionId(null)
      stageRef.current.index = propIndex
    }
  }, [safeData.index, parts.length])

  const resolvePartAudio = useCallback(
    (partNum) => {
      if (bundled) {
        // 真分篇切片：只认溯源中选中 Part 的同一原清单条目（原文件如
        // part2.mp3、绝不按切片内下标重编号），条目缺失/路径不合白名单
        // 一律缺音频，绝不回退样板或导入音频。
        if (trustedParent && sliceSource) {
          if (partNum !== sliceSource.part || !sliceAudioEntry) return { src: '', entry: null }
          return { src: audioUrl(sliceAudioEntry.file), entry: sliceAudioEntry }
        }
        const entry = manifestByPart.get(partNum)
        // 内置试卷只认清单里精确的 `<id>/partN.mp3`；清单缺失/不可信时按缺音频处理，
        // 绝不回退合成样板音频，也不借用普通导入的 audioUrl。
        if (entry && isBundledAudioFile(entry.file, bundledId, entry.part ?? partNum)) {
          return { src: audioUrl(entry.file), entry }
        }
        return { src: '', entry: null }
      }
      const part = partByNumber.get(partNum)
      if (part && isSafeImportedAudio(part.audioUrl)) return { src: part.audioUrl, entry: null }
      if (isSampleExam) {
        const entry = manifestByPart.get(partNum)
        // 逐条校验固定资产路径（长卷 full/partN.m4a；短卷 partN.m4a）；不可信按缺音频处理。
        if (entry && isTrustedAssetFile(entry.file)) return { src: audioUrl(entry.file), entry }
      }
      return { src: '', entry: null }
    },
    [bundled, bundledId, isSampleExam, manifestByPart, partByNumber, sliceAudioEntry, sliceSource, trustedParent],
  )

  const startPlayback = useCallback(
    (partNum, offsetSec = 0) => {
      const audio = audioRef.current
      if (!audio || !partByNumber.has(partNum)) return
      const resolved = resolvePartAudio(partNum)
      if (!resolved.src) {
        // 导入真题缺音频：不得回退样板音频，也不自动跳过，交给用户重试。
        setPlayingPart(null)
        setPlayhead(0)
        setMissingPart(partNum)
        return
      }
      setMissingPart(null)
      setBlocked(false)
      setPlayingPart(partNum)
      setPlayhead(offsetSec)
      setLiveDuration(null)
      setAudioFinished(false)
      stagePatch({ audioCursor: { part: partNum, offsetSec }, audioDone: false })
      audio.src = resolved.src
      audio.volume = clampVolume(volume)
      const applyOffset = () => {
        try {
          audio.currentTime = offsetSec
        } catch {
          /* 个别浏览器在无元数据时抛错，忽略 */
        }
      }
      if (offsetSec > 0) {
        // 规范允许在 HAVE_NOTHING 时设置 currentTime（记为默认起点，元数据到达后生效）；
        // 再挂一次 loadedmetadata 兜底，双保险确保断点位置不丢。
        applyOffset()
        if (audio.readyState < 1) audio.addEventListener('loadedmetadata', applyOffset, { once: true })
      }
      Promise.resolve(audio.play?.()).catch((err) => {
        // 暂停/切换资源引发的预期 AbortError 不是播放被浏览器拦截，不得宣告 blocked。
        if (err?.name === 'AbortError' || pausedRef.current) return
        setBlocked(true)
      })
    },
    [partByNumber, resolvePartAudio, stagePatch, volume],
  )

  // 预览暂存的“只加载不播放”：把首个 Part 的本地音频定位到主 <audio> 上做预检，
  // 不写播放断点、不调用 play()。缺音频时给出可见错误，绝不回退样板音频。
  const loadPartWithoutPlaying = useCallback(
    (partNum) => {
      const audio = audioRef.current
      if (!audio || !partByNumber.has(partNum)) return
      const resolved = resolvePartAudio(partNum)
      audio.volume = clampVolume(volume)
      if (!resolved.src) {
        setPlayingPart(null)
        setPlayhead(0)
        setMissingPart(partNum)
        return
      }
      setMissingPart(null)
      if (audio.getAttribute('src') !== resolved.src) audio.src = resolved.src
    },
    [partByNumber, resolvePartAudio, volume],
  )

  const finishAudio = useCallback(() => {
    const audio = audioRef.current
    audio?.pause()
    setPlayingPart(null)
    setPlayhead(0)
    setMissingPart(null)
    const deadline = Date.now() + activeReviewSeconds * 1000
    reviewDeadlineRef.current = deadline
    setReviewLeft(activeReviewSeconds)
    setAudioFinished(true)
    stagePatch({ audioDone: true, audioCursor: null, reviewDeadline: deadline })
  }, [activeReviewSeconds, stagePatch])

  const complete = useCallback(() => {
    if (completedRef.current) return
    completedRef.current = true
    reviewDeadlineRef.current = null
    setReviewLeft(null)
    stagePatch({ reviewDeadline: null })
    onComplete?.()
  }, [onComplete, stagePatch])

  // 挂载引导：未播完 → 从断点续播（自动播放失败给出重试）；已播完 → 恢复复习倒计时。
  // 预览暂存（preview/holdAudio）：只加载首个 Part 不播放，等用户点「开始听力」显式释放。
  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    if (!stageRef.current.audioDone) {
      if (holdRequested && !releasedRef.current) {
        loadPartWithoutPlaying(parts[0]?.part ?? 1)
        return
      }
      const cursor = stageRef.current.audioCursor
      const savedPart = partByNumber.has(cursor?.part) ? cursor.part : parts[0]?.part
      startPlayback(savedPart ?? 1, partByNumber.has(cursor?.part) ? cursor?.offsetSec ?? 0 : 0)
      return
    }
    if (!stageRef.current.reviewDeadline) {
      const deadline = Date.now() + activeReviewSeconds * 1000
      reviewDeadlineRef.current = deadline
      setReviewLeft(activeReviewSeconds)
      stagePatch({ reviewDeadline: deadline })
    }
    // 复习倒计时由下面的 interval effect 接管
  }, [activeReviewSeconds, holdRequested, loadPartWithoutPlaying, partByNumber, parts, startPlayback, stagePatch])

  // 父层把 preview/holdAudio 从真改假（且不是本组件点击释放）：视为父层要求开始播放，
  // 从断点/首段起播。点击释放路径已先置 releasedRef，本效应不会重复起播。
  const prevHoldRequestedRef = useRef(holdRequested)
  useEffect(() => {
    const prevHold = prevHoldRequestedRef.current
    prevHoldRequestedRef.current = holdRequested
    if (!prevHold || holdRequested || releasedRef.current) return
    if (stageRef.current.audioDone) return
    const cursor = stageRef.current.audioCursor
    const target = partByNumber.has(cursor?.part) ? cursor.part : parts[0]?.part
    if (target == null) return
    startPlayback(target, partByNumber.has(cursor?.part) ? cursor?.offsetSec ?? 0 : 0)
  }, [holdRequested, partByNumber, parts, startPlayback])

  // 复习倒计时：以持久化的绝对 deadline 为准，刷新/重渲染都不会重置；
  // 父层暂停期间冻结（恢复时由父层平移 deadline），父层更新 prop 后立即跟随。
  useEffect(() => {
    // 只吸收非空的 prop deadline（父层恢复时前移的绝对时间戳）；
    // 本地刚创建/已置空的 deadline 不被滞后的 prop 回写覆盖。
    const propDeadline = safeData.reviewDeadline ?? null
    if (propDeadline !== null) reviewDeadlineRef.current = propDeadline
    if (audioFinished) {
      const deadline = reviewDeadlineRef.current
      // 暂停期间也照 prop 显示冻结值；推进与归零完成由下面的 tick 在非暂停时处理。
      if (deadline) setReviewLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    }
  }, [safeData.reviewDeadline, audioFinished])
  useEffect(() => {
    if (!audioFinished) return undefined
    const evaluate = () => {
      if (pausedRef.current) return
      const deadline = reviewDeadlineRef.current
      if (!deadline) {
        setReviewLeft(null)
        return
      }
      const left = Math.ceil((deadline - Date.now()) / 1000)
      if (left <= 0) complete()
      else setReviewLeft(left)
    }
    evaluate()
    const id = setInterval(evaluate, 250)
    return () => clearInterval(id)
  }, [audioFinished, complete])

  // 音量与全局暂停跟随父层的注入值。
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = clampVolume(volume)
  }, [volume])
  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    if (paused) {
      audio.pause()
    } else if (!holdEffectiveRef.current && playingPart && !blocked) {
      Promise.resolve(audio.play?.()).catch((err) => {
        if (err?.name === 'AbortError' || pausedRef.current) return
        setBlocked(true)
      })
    }
  }, [paused]) // eslint-disable-line react-hooks/exhaustive-deps

  // 卸载前尽量把播放位置写回持久层。
  useEffect(
    () => () => {
      const audio = audioRef.current
      if (audio && stageRef.current.audioCursor && !stageRef.current.audioDone) {
        stageRef.current.audioCursor = { part: stageRef.current.audioCursor.part, offsetSec: audio.currentTime || 0 }
        patchRef.current?.({ ...stageRef.current })
      }
    },
    [],
  )

  // 元数据到达后以真实 duration 为准（清单 durationSec 仅作播前兜底显示/进度上限）。
  const handleLoadedMetadata = () => {
    const audio = audioRef.current
    if (!audio || !playingPart) return
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setLiveDuration({ part: playingPart, sec: audio.duration })
    }
  }

  const handleTimeUpdate = () => {
    const audio = audioRef.current
    if (!audio) return
    setPlayhead(audio.currentTime)
    const now = Date.now()
    if (now - lastCursorSaveRef.current > 2000 && playingPart) {
      lastCursorSaveRef.current = now
      stagePatch({ audioCursor: { part: playingPart, offsetSec: audio.currentTime } })
    }
  }

  const handleEnded = () => {
    if (!playingPart) return
    const idx = partIndex(playingPart)
    if (idx >= 0 && idx < parts.length - 1) {
      const next = parts[idx + 1]
      // 仅当用户仍停留在刚播完的 Part 才跟随换页；主动跳走到别处则不打扰。
      if (browseIndexRef.current === idx) gotoPart(idx + 1)
      startPlayback(next.part, 0)
    } else {
      finishAudio()
    }
  }

  const retryCurrent = () => {
    const cursor = stageRef.current.audioCursor
    const target = playingPart ?? missingPart ?? (partByNumber.has(cursor?.part) ? cursor.part : parts[0]?.part)
    if (!target) return
    // 仍处预览暂存：重试只重新定位音频（预检），绝不越过「开始听力」自动发声。
    if (holdRequested && !releasedRef.current) {
      loadPartWithoutPlaying(target)
      return
    }
    const offset = target === cursor?.part ? cursor?.offsetSec ?? 0 : 0
    startPlayback(target, offset)
  }

  // 「开始听力」点击：在同一次用户手势内对已定位的 <audio> 显式 play()（WKWebView 需要），
  // 再通知父层开始计时。父层随后把 preview 翻假也不会重播（released 已置位）。
  const handlePreviewStart = () => {
    if (releasedRef.current || pausedRef.current) return
    const audio = audioRef.current
    const wasPreview = Boolean(preview)
    releasedRef.current = true
    setReleased(true)
    if (!audio) {
      if (wasPreview) (onPreviewStart ?? onStart)?.()
      return
    }
    const cursor = stageRef.current.audioCursor
    const hasCursor = partByNumber.has(cursor?.part) && !stageRef.current.audioDone
    const target = hasCursor ? cursor.part : parts[0]?.part
    if (target == null) {
      if (wasPreview) (onPreviewStart ?? onStart)?.()
      return
    }
    const offsetSec = hasCursor ? cursor?.offsetSec ?? 0 : 0
    const resolved = resolvePartAudio(target)
    if (!resolved.src) {
      setPlayingPart(null)
      setPlayhead(0)
      setMissingPart(target)
      if (wasPreview) (onPreviewStart ?? onStart)?.()
      return
    }
    setMissingPart(null)
    setBlocked(false)
    setPlayingPart(target)
    setPlayhead(offsetSec)
    setLiveDuration(null)
    setAudioFinished(false)
    stagePatch({ audioCursor: { part: target, offsetSec }, audioDone: false })
    if (audio.getAttribute('src') !== resolved.src) audio.src = resolved.src
    audio.volume = clampVolume(volume)
    if (offsetSec > 0) {
      const applyOffset = () => {
        try {
          audio.currentTime = offsetSec
        } catch {
          /* 无元数据时忽略，loadedmetadata 兜底 */
        }
      }
      applyOffset()
      if (audio.readyState < 1) audio.addEventListener('loadedmetadata', applyOffset, { once: true })
    }
    try {
      Promise.resolve(audio.play?.()).catch((err) => {
        if (err?.name === 'AbortError' || pausedRef.current) return
        setBlocked(true)
      })
    } catch {
      setBlocked(true)
    }
    if (wasPreview) (onPreviewStart ?? onStart)?.()
  }

  const seek = (sec) => {
    const audio = audioRef.current
    if (!audio || strict || !playingPart) return
    audio.currentTime = sec
    setPlayhead(sec)
    stagePatch({ audioCursor: { part: playingPart, offsetSec: sec } })
  }

  const playingEntry = playingPart ? resolvePartAudio(playingPart).entry : null
  const playingDurationSec =
    liveDuration && liveDuration.part === playingPart && Number.isFinite(liveDuration.sec)
      ? liveDuration.sec
      : playingEntry?.durationSec
  const browsePart = parts[browseIndex]
  const browseSampleEntry = isSampleExam && browsePart ? manifestByPart.get(browsePart.part) : null
  const browseBundledEntry = bundled && browsePart ? manifestByPart.get(browsePart.part) ?? null : null
  const browseHasBundledAudio = trustedParent && sliceSource
    ? Boolean(sliceAudioEntry && browsePart?.part === sliceSource.part)
    : Boolean(
      browseBundledEntry && isBundledAudioFile(browseBundledEntry.file, bundledId, browseBundledEntry.part ?? browsePart.part),
    )
  const browseHasImportedAudio = Boolean(browsePart && !bundled && isSafeImportedAudio(browsePart.audioUrl))
  const browseQuestionMeta = buildQuestionMeta(browsePart?.questions ?? [])
  // 严格模式不做 is-cue 高亮：cue 的时间点会提示答案位置。导入/内置真题一律不用样板 cue，
  // 且清单条目可能没有 cues 数组（内置 mp3 清单即无 cues）——缺失时静默跳过，绝不抛错。
  const activeCue = useMemo(() => {
    if (strict || !isSampleExam || !playingPart || browseIndex !== partIndex(playingPart)) return null
    const entry = manifestByPart.get(playingPart)
    if (!entry || !Array.isArray(entry.cues)) return null
    const cue = entry.cues.find(
      (c) => Number.isFinite(c?.startSec) && Number.isFinite(c?.endSec) && playhead >= c.startSec && playhead < c.endSec,
    )
    return cue ?? null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strict, isSampleExam, playingPart, browseIndex, manifestByPart, playhead])

  // 原生补全组（part.groups）：completionGroups 返回 question.number → 补全组 的 Map；
  // 无 groups 的旧卷/样板卷返回空 Map，全部走旧逐题渲染。防御式：异常即空，绝不白屏。
  const completionByNumber = useMemo(() => {
    try {
      const result = completionGroups(browsePart?.groups, browsePart?.questions ?? [])
      return result instanceof Map ? result : new Map()
    } catch {
      return new Map()
    }
  }, [browsePart])
  const renderedCompletionGroups = new Set()
  // 预加载只含可信条目：切片只预载溯源的同一原条目（白名单通过时），
  // 直达内置卷/样板卷维持原清单过滤口径。
  const preloadEntries = bundled
    ? (trustedParent && sliceSource
      ? (sliceAudioEntry ? [sliceAudioEntry] : [])
      : (activeManifest.parts ?? []).filter((p) => isBundledAudioFile(p.file, bundledId, p.part)))
    : isSampleExam
      ? (activeManifest.parts ?? []).filter((p) => isTrustedAssetFile(p.file))
      : []

  const jumpToQuestion = (question) => {
    const scroller = partScrollRef.current
    if (!scroller) return
    const qid = String(question.id)
    const host = [...scroller.querySelectorAll('.nc-blank[data-qid], .cxl-question[data-qid]')]
      .find((el) => el.getAttribute('data-qid') === qid)
    const control = host?.querySelector('input:not([type="hidden"]), select, textarea')
    if (!control) return
    const box = control.getBoundingClientRect?.()
    const view = scroller.getBoundingClientRect?.()
    if (box && view && view.height > 0 && (box.height > 0 || box.width > 0)) {
      scroller.scrollTop += box.top + box.height / 2 - (view.top + view.height / 2)
    } else {
      control.scrollIntoView?.({ block: 'center' })
    }
    setFocusedQuestionId(qid)
    control.focus?.({ preventScroll: true })
  }

  if (!browsePart) return null

  const partQuestions = browsePart.questions ?? []
  const mapGroups = findMapGroups(partQuestions, browseQuestionMeta, completionByNumber)
  const mapGroupByStart = new Map()
  const mapGroupMember = new Set()
  for (const group of mapGroups) {
    mapGroupByStart.set(group.start, group)
    for (const index of group.indices) mapGroupMember.add(index)
  }

  return (
    <div
      className={`cxl-root ${strict ? 'cxl-strict' : 'cxl-free'}`}
      style={{ '--cxl-size': `${fontSize}px` }}
      data-preview={holdEffective || undefined}
    >
      {/* 逐 Part 预加载，保证多段音频无缝衔接（样板卷/内置卷，且只预载可信固定资产） */}
      {preloadEntries.map((p, i) => (
        <audio key={p.part ?? i} src={audioUrl(p.file)} preload="auto" aria-hidden="true" tabIndex={-1} className="cxl-preload" />
      ))}
      <audio
        ref={audioRef}
        preload="auto"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onDurationChange={handleLoadedMetadata}
        onEnded={handleEnded}
        aria-label="Listening playback"
      />

      {paused && <p className="cxl-paused-banner" role="status">Exam paused — playback suspended.</p>}
      {blocked && (
        <div className="cxl-blocked" role="alert">
          <p>The browser blocked automatic audio playback. Press retry to continue from where you left off.</p>
          <button type="button" className="cxl-btn cxl-btn-primary" onClick={retryCurrent}>
            Retry playback
          </button>
        </div>
      )}
      {missingPart != null && (
        <div className="cxl-blocked" role="alert">
          <p>
            Audio for Part {missingPart} is not available in this exam. Nothing is playing — restore the
            local audio file, then retry. No sample audio is substituted.
          </p>
          <button type="button" className="cxl-btn cxl-btn-primary" onClick={retryCurrent}>
            Retry
          </button>
        </div>
      )}

      {/* 预览暂存条：sticky 常驻，一次点击在同一手势内显式起播；暂存期间底部导航仍可浏览/预检 */}
      {holdEffective ? (
        <div className="cxl-preview-bar">
          <span className="cxl-preview-note">先浏览题目，点开始后播放录音。</span>
          <button
            type="button"
            className="cxl-btn cxl-btn-primary cxl-preview-start"
            disabled={paused}
            onClick={handlePreviewStart}
          >
            开始听力
          </button>
        </div>
      ) : (
      /* 播放条：严格模式只显示状态；自由模式提供播放/拖动/重播 */
      <div className="cxl-player">
        {playingPart ? (
          <>
            <span className="cxl-player-part">Playing Part {playingPart}</span>
            <span className="cxl-player-time">
              {fmt(playhead)} / {fmt(playingDurationSec ?? 0)}
            </span>
            {!strict && (
              <>
                <input
                  type="range"
                  className="cxl-seek"
                  min="0"
                  max={Math.max(1, playingDurationSec ?? 1)}
                  step="0.5"
                  value={Math.min(playhead, playingDurationSec ?? playhead)}
                  aria-label="Seek within part"
                  onChange={(e) => seek(Number(e.target.value))}
                />
                <button type="button" className="cxl-btn" onClick={() => startPlayback(playingPart, 0)}>
                  Replay part
                </button>
                <button type="button" className="cxl-btn" onClick={() => seek(0)}>
                  Back to 0:00
                </button>
              </>
            )}
          </>
        ) : (
          <span className="cxl-player-status">
            {audioFinished ? 'Audio finished — answer review time.' : 'Preparing audio…'}
          </span>
        )}
        {!strict && (
          <label className="cxl-play-select">
            Play part
            <select
              aria-label="Play part"
              value={playingPart ?? ''}
              disabled={Boolean(paused)}
              onChange={(e) => {
                const n = Number(e.target.value)
                if (Number.isFinite(n) && n >= 1) startPlayback(n, 0)
              }}
            >
              <option value="">Part…</option>
              {parts.map((p) => (
                <option key={p.part} value={p.part}>Play Part {p.part}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      )}

      {reviewLeft !== null && (
        <p className="cxl-review" role="timer" aria-live="polite">
          Check your answers — {fmt(reviewLeft)} remaining
        </p>
      )}

      {/* 当前浏览 Part 的题目区 */}
      <section
        className="cxl-part"
        ref={partScrollRef}
        aria-label={`Part ${browsePart.part} questions`}
        onFocusCapture={(event) => {
          const qid = event.target.closest?.('[data-qid]')?.getAttribute('data-qid')
          if (qid) setFocusedQuestionId(qid)
        }}
      >
        <header className="cxl-part-head">
          {strippedPartTitle(browsePart) ? (
            <h2 className="cxl-part-title"><RichText text={strippedPartTitle(browsePart)} /></h2>
          ) : null}
          {bundled ? (
            browseHasBundledAudio ? (
              <span
                className="cxl-sr-only"
                title={[exam?.originLabel, exam?.source].filter(Boolean).join(' · ') || 'Local audio bundled with this paper'}
              >
                Local audio
              </span>
            ) : (
              <span className="cxl-chip" title="No local audio for this part in the bundled paper">
                Audio unavailable
              </span>
            )
          ) : browseSampleEntry ? (
            <span className="cxl-chip" title="Original synthetic sample audio (Kokoro TTS, US/GB voices, no Australian voice), not official recording">
              Sample TTS audio
            </span>
          ) : browseHasImportedAudio ? (
            <span className="cxl-chip" title="Local audio bundled with this imported exam">
              Imported audio
            </span>
          ) : (
            <span className="cxl-chip" title="No local audio for this part in the imported exam">
              Audio unavailable
            </span>
          )}
        </header>
        {browseSampleEntry && browsePart.diagramSvg ? (
          <div
            className="cxl-diagram"
            // 仅渲染随样板自带的原创 SVG 平面图；导入真题的 markup 一律不直接注入 DOM。
            dangerouslySetInnerHTML={{ __html: browsePart.diagramSvg }}
          />
        ) : null}
        <ol className="cxl-questions">
          {partQuestions.map((question, qIndex) => {
            const meta = browseQuestionMeta[qIndex]
            const qNum = question.number ?? qIndex + 1
            const mapGroup = mapGroupByStart.get(qIndex)
            if (mapGroup) {
              const anchor = partQuestions[mapGroup.start]
              const anchorNum = anchor.number ?? mapGroup.start + 1
              const lastIndex = mapGroup.indices[mapGroup.indices.length - 1]
              const lastNum = partQuestions[lastIndex]?.number ?? lastIndex + 1
              const groupInstruction = meta?.showInstruction ? instructionString(anchor) : ''
              return (
                <li key={`map-group-${anchor.id ?? mapGroup.start}`} className="cxl-map-group">
                  {groupInstruction ? (
                    <div className="cxl-q-instruction cxl-map-instruction">
                      <RichText text={groupInstruction} />
                    </div>
                  ) : null}
                  <div className="cxl-map-grid">
                    <div
                      className="cxl-figure cxl-map-figure"
                      role="img"
                      aria-label={anchor.figureLabel || `Figure for question ${anchorNum}`}
                    >
                      <img src={mapGroup.figureUrl} alt="" draggable="false" />
                    </div>
                    <div className="cxl-map-table-wrap">
                      <table className="cxl-map-table">
                        <caption className="cxl-sr-only">
                          Map choices for questions {anchorNum} to {lastNum}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Question</th>
                            {mapGroup.letters.map((letter) => (
                              <th key={letter} scope="col">{letter}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {mapGroup.indices.map((index) => {
                            const rowQuestion = partQuestions[index]
                            const rowNum = rowQuestion.number ?? index + 1
                            const selected = answers[rowQuestion.id] ?? ''
                            const isFlagged = Boolean(flags[rowQuestion.id])
                            const prompt = rowQuestion.prompt == null ? '' : String(rowQuestion.prompt)
                            return (
                              <tr
                                key={rowQuestion.id}
                                data-qid={String(rowQuestion.id)}
                                className={`cxl-question cxl-map-row${activeCue?.q === rowQuestion.number ? ' is-cue' : ''}`}
                              >
                                <th scope="row" className="cxl-map-qcell">
                                  <div className="cxl-map-qhead">
                                    <span className="cxl-q-num">{rowNum}</span>
                                    {prompt ? (
                                      <span className="cxl-map-prompt"><RichText text={prompt} /></span>
                                    ) : null}
                                    <button
                                      type="button"
                                      className={`cxl-flag ${isFlagged ? 'is-flagged' : ''}`}
                                      aria-pressed={isFlagged}
                                      aria-label={`Flag question ${rowNum}`}
                                      title="Flag for review"
                                      disabled={paused}
                                      onClick={() => toggleFlag(rowQuestion.id)}
                                    >
                                      ⚑
                                    </button>
                                  </div>
                                </th>
                                {mapGroup.letters.map((letter) => (
                                  <td key={letter} className="cxl-map-cell">
                                    <label className={`cxl-map-choice ${selected === letter ? 'is-selected' : ''}`}>
                                      <input
                                        type="radio"
                                        name={rowQuestion.id}
                                        value={letter}
                                        checked={selected === letter}
                                        disabled={Boolean(paused)}
                                        aria-label={`Question ${rowNum}, option ${letter}`}
                                        onChange={() => setAnswer(rowQuestion.id, letter)}
                                      />
                                    </label>
                                  </td>
                                ))}
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </li>
              )
            }
            if (mapGroupMember.has(qIndex)) return null
            // 原生补全组：同一组的所有题号只在首题处渲染一次完整组，其余题号整题省略，
            // 绝不显示其逐题旧字段（旧 prompt/选项/输入框），避免同一空出现两个输入框。
            const completionGroup = completionByNumber.get(question.number ?? qNum)
            if (completionGroup) {
              const groupKey = completionGroup.id ?? completionGroup
              if (renderedCompletionGroups.has(groupKey)) return null
              renderedCompletionGroups.add(groupKey)
              return (
                <li key={question.id} className="cxl-question cxl-completion-question">
                  <div className="cxl-completion">
                    <NativeCompletion
                      group={completionGroup}
                      questions={browsePart.questions ?? []}
                      answers={answers}
                      flags={flags}
                      onAnswer={(id, value) => setAnswer(id, value)}
                      onFlag={(id) => toggleFlag(id)}
                      disabled={Boolean(paused)}
                      subject="listening"
                    />
                  </div>
                </li>
              )
            }
            return (
              <li
                key={question.id}
                data-qid={String(question.id)}
                className={`cxl-question ${activeCue?.q === question.number ? 'is-cue' : ''}`}
              >
                <div className="cxl-q-head">
                  <span className="cxl-q-num">{qNum}</span>
                  {meta?.showInstruction && instructionString(question) ? (
                    <span className="cxl-q-instruction">
                      <RichText text={instructionString(question)} />
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className={`cxl-flag ${flags[question.id] ? 'is-flagged' : ''}`}
                    aria-pressed={Boolean(flags[question.id])}
                    aria-label={`Flag question ${qNum}`}
                    title="Flag for review"
                    disabled={paused}
                    onClick={() => toggleFlag(question.id)}
                  >
                    ⚑
                  </button>
                </div>
                {meta?.showFigure && meta.figureUrl ? (
                  <div
                    className="cxl-figure"
                    role="img"
                    aria-label={question.figureLabel || `Figure for question ${qNum}`}
                  >
                    <img src={meta.figureUrl} alt="" draggable="false" />
                  </div>
                ) : null}
                <QuestionBody
                  question={{ ...question, options: meta?.effectiveOptions ?? question.options }}
                  value={answers[question.id] ?? ''}
                  disabled={Boolean(paused)}
                  onChange={(value) => setAnswer(question.id, value)}
                />
              </li>
            )
          })}
        </ol>
      </section>

      <footer className="cxl-footer">
        <nav className="cxl-nav" aria-label="Listening parts">
          {parts.map((part, i) => {
            const qs = part.questions ?? []
            let answered = 0
            let flagged = 0
            for (const q of qs) {
              if (hasAnswer(answers[q.id])) answered += 1
              if (flags[q.id]) flagged += 1
            }
            const isCurrentPart = i === browseIndex
            const isPlaying = playingPart === part.part
            return (
              <div key={`${part.part}-${i}`} className="cxl-nav-group">
                <button
                  type="button"
                  className={`cxl-nav-part ${isCurrentPart ? 'is-active' : ''}`}
                  aria-current={isCurrentPart ? 'true' : undefined}
                  onClick={() => gotoPart(i)}
                >
                  <span className="cxl-nav-name">Part {part.part}</span>
                  <span className="cxl-nav-meta">
                    {answered}/{qs.length}
                    {flagged > 0 ? ` ⚑${flagged}` : ''}
                    {isPlaying ? <span className="cxl-nav-live" title="Audio playing here" /> : null}
                  </span>
                </button>
                {isCurrentPart && (
                  <div className="cxl-nav-nums" role="group" aria-label={`Part ${part.part} questions`}>
                    {qs.map((question, qIndex) => {
                      const qNum = question.number ?? qIndex + 1
                      const isAnswered = hasAnswer(answers[question.id])
                      const isFlagged = Boolean(flags[question.id])
                      const isFocused = focusedQuestionId === String(question.id)
                      return (
                        <button
                          key={question.id ?? qIndex}
                          type="button"
                          className={`cxl-nav-num${isFocused ? ' is-current' : ''}${isAnswered ? ' is-answered' : ''}${isFlagged ? ' is-flagged' : ''}`}
                          aria-label={`Question ${qNum}${isAnswered ? ', answered' : ', not answered'}${isFlagged ? ', flagged' : ''}`}
                          aria-current={isFocused ? 'true' : undefined}
                          onClick={() => jumpToQuestion(question)}
                        >
                          {qNum}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
          <span className="cxl-zoom">
            <button
              type="button"
              className="cxl-btn cxl-zoom-btn"
              aria-label="Decrease font size"
              disabled={paused}
              onClick={() => changeFontSize(-1)}
            >
              A−
            </button>
            <button
              type="button"
              className="cxl-btn cxl-zoom-btn"
              aria-label="Increase font size"
              disabled={paused}
              onClick={() => changeFontSize(1)}
            >
              A+
            </button>
          </span>
        </nav>
      </footer>
    </div>
  )
}

const TEXT_TYPES = new Set([
  'gap',
  'sentence-completion',
  'short-answer',
  'note-completion',
  'summary',
  'table',
  'diagram',
  'flow-chart',
])

// 题干占位归一：{______}/______ 为本空位，{(5)}/{{5}}/{5} 为（本/他）题号引用。
// 输出分段：text 原文、blank 空位、number 题号（渲染为“(n)”纯文本）。花括号绝不外露。
function promptSegments(prompt) {
  const raw = String(prompt ?? '')
  const re = /\{\s*_{2,}\s*\}|\{\{\s*(\d+)\s*\}\}|\{\s*\(?\s*(\d+)\s*\)?\s*\}|_{2,}/g
  const segments = []
  let last = 0
  let m
  while ((m = re.exec(raw)) !== null) {
    if (m.index > last) segments.push({ kind: 'text', text: raw.slice(last, m.index) })
    if (/_/.test(m[0])) segments.push({ kind: 'blank' })
    else {
      const digits = m[0].match(/\d+/)?.[0]
      segments.push({ kind: 'number', text: digits ? `(${digits})` : '' })
    }
    last = m.index + m[0].length
  }
  if (last < raw.length) segments.push({ kind: 'text', text: raw.slice(last) })
  return segments
}

function QuestionBody({ question, value, onChange, disabled = false }) {
  const type = normListeningType(question.type)
  const prompt = question.prompt == null ? '' : String(question.prompt)
  const segments = promptSegments(prompt)
  // 选择类题干：空位记号只渲染为视觉空白（不产生第二个输入框），题号引用保留为 (n)。
  const promptBlock = prompt ? (
    <p className="cxl-q-prompt">
      {segments.map((seg, i) =>
        seg.kind === 'blank' ? (
          <span key={i} className="cxl-blank" aria-hidden="true" />
        ) : seg.kind === 'number' ? (
          <span key={i}>{seg.text}</span>
        ) : (
          <RichText key={i} text={seg.text} />
        ),
      )}
    </p>
  ) : null

  if (type === 'tfng' || type === 'ynng') {
    const labels = type === 'tfng' ? ['TRUE', 'FALSE', 'NOT GIVEN'] : ['YES', 'NO', 'NOT GIVEN']
    return (
      <div className="cxl-q-body">
        {promptBlock}
        <div className="cxl-choices-inline" role="radiogroup" aria-label={`Question ${question.number}`}>
          {labels.map((lab) => (
            <label key={lab} className={`cxl-choice ${value === lab ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name={question.id}
                value={lab}
                checked={value === lab}
                disabled={disabled}
                aria-label={lab}
                onChange={() => onChange(lab)}
              />
              <span>{lab}</span>
            </label>
          ))}
        </div>
      </div>
    )
  }

  const options = Array.isArray(question.options) ? question.options : []
  const isChoiceType =
    type === 'mcq' || type === 'matching' || type === 'mcq-multi' || TEXT_TYPES.has(type)
  if (options.length > 0 && (type === 'mcq' || type === 'matching' || type === 'mcq-multi' || isChoiceType)) {
    // 选择题：题干（prompt）必须与选项一起出现且只出现一次；instruction 由题头统一渲染，不在此重复。
    // answerGroup 成对题共用一组选项时，仍按每题独立 radio 组作答（name=question.id），
    // 两题分别存单个字母到各自字段，不合并成多选。
    if (type === 'mcq-multi') {
      const selected = new Set(String(value).split(',').filter(Boolean))
      const commit = (set) => onChange([...set].sort().join(','))
      return (
        <div className="cxl-q-body cxl-choices" aria-label={`Question ${question.number}`}>
          {promptBlock}
          {options.map((option, i) => {
            const letter = optionLetter(option, i)
            const text = optionText(option)
            return (
              <label key={`${letter}-${i}`} className={`cxl-choice ${selected.has(letter) ? 'is-selected' : ''}`}>
                <input
                  type="checkbox"
                  checked={selected.has(letter)}
                  disabled={disabled}
                  aria-label={plainDisplayText(text)}
                  onChange={(event) => {
                    const next = new Set(selected)
                    if (event.target.checked) next.add(letter)
                    else next.delete(letter)
                    commit(next)
                  }}
                />
                <span>
                  <RichText text={text} />
                </span>
              </label>
            )
          })}
        </div>
      )
    }
    return (
      <div className="cxl-q-body cxl-choices" role="radiogroup" aria-label={`Question ${question.number}`}>
        {promptBlock}
        {options.map((option, i) => {
          const letter = optionLetter(option, i)
          const text = optionText(option)
          return (
            <label key={`${letter}-${i}`} className={`cxl-choice ${value === letter ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name={question.id}
                value={letter}
                checked={value === letter}
                disabled={disabled}
                aria-label={plainDisplayText(text)}
                onChange={() => onChange(letter)}
              />
              <span>
                <RichText text={text} />
              </span>
            </label>
          )
        })}
      </div>
    )
  }

  // 填空/文本题：第一个空位记号内嵌输入框（题干只渲染一次、绝不出现两个绑同一题的输入框）；
  // 其余空位记号只渲染视觉空白；无空位记号时输入框跟在题干之后。题号引用渲染为 (n)。
  const firstBlankIndex = segments.findIndex((seg) => seg.kind === 'blank')
  const answerInput = (
    <input
      type="text"
      className="cxl-input"
      value={value}
      disabled={disabled}
      aria-label={`Answer for question ${question.number}`}
      onChange={(event) => onChange(event.target.value)}
    />
  )
  return (
    <div className="cxl-q-body">
      {segments.map((seg, i) => {
        if (seg.kind === 'blank') {
          return i === firstBlankIndex ? (
            <span key={i}>{answerInput}</span>
          ) : (
            <span key={i} className="cxl-blank" aria-hidden="true" />
          )
        }
        if (seg.kind === 'number') return <span key={i}>{seg.text}</span>
        return <RichText key={i} text={seg.text} />
      })}
      {firstBlankIndex === -1 && answerInput}
    </div>
  )
}

const hasAnswer = (v) => v !== undefined && v !== null && String(v).trim() !== ''

function clampIndex(index, total) {
  const n = Number(index)
  if (!Number.isFinite(n) || total <= 0) return 0
  return Math.min(total - 1, Math.max(0, Math.floor(n)))
}
