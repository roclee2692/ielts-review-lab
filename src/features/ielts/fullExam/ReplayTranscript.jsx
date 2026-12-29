// 听力复盘字幕列（交卷后专用）：原文滚动字幕 + 紧凑单段播放器。
// - 契约：{exam, part, question, showTranslation, markWords, showEvidence, fontSize}
//   part 为 exam.listening.parts 中的对象；question 为当前选中题（cueIndex 为 part 内零基句序）。
// - 绝不自动播放：挂载、切题、切 Part、普通浏览都不发声；只有显式播放交互
//   （播放按钮、点句、键盘回车、答案句、播放中的上一句/下一句）才调用 play()。
//   卸载、切 Part、标签页隐藏、音频错误都会停止。
// - 音频只认 paperLibrary 精确身份的内置卷（isBundledPaper），且清单条目必须精确为
//   `<id>/partN.mp3`；相对路径解析与 Listening.jsx 一致（file: 相对 index.html，web 走 BASE_URL）。
// - 无有效时间码时退回纯文本字幕：不伪造时间、不按比例推测定位，只能手动选句与整段播放。
// - 证据标记只来自题目真实字段：cueIndex 结构化定位优先，其次 quote 子串精确匹配
//   （自动匹配明确标注需核对）；从不编造引用。

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import StudyText from './StudyText.jsx'
import { isBundledPaper } from './paperLibrary.js'
import { resolveSliceAudioSource } from './slicePractice.js'
import './ReplayTranscript.css'

// 资源定位：与 Listening.jsx 同口径（file: 下相对 index.html，web 端走 BASE_URL）。
const audioUrl = (file) => {
  const base = import.meta.env.BASE_URL || '/'
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') {
    const rel = base === '/' ? '' : base.replace(/^\/+/, '')
    return `${rel}${rel && !rel.endsWith('/') ? '/' : ''}ielts-exam/${file}`
  }
  return `${base}ielts-exam/${file}`
}

const fmt = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const setPlaybackRate = (audio, rate) => {
  try {
    if (audio) audio.playbackRate = rate
  } catch {
    /* 个别环境无此属性时忽略，不影响播放本身 */
  }
}

const clampFontSize = (v) => {
  const n = Math.round(Number(v))
  // 与 StudyReview 的 A−/A+ 缩放同上限（12–24），避免听力列在 19px 后不再放大。
  return Number.isFinite(n) ? Math.min(24, Math.max(12, n)) : 14
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]
const REPEAT_OPTIONS = [
  { value: '1', label: '1 次' },
  { value: '2', label: '2 次' },
  { value: '3', label: '3 次' },
  { value: '5', label: '5 次' },
  { value: 'Infinity', label: '无限' },
]
const GAP_OPTIONS = [
  { value: '0', label: '0 秒' },
  { value: '0.5', label: '0.5 秒' },
  { value: '1', label: '1 秒' },
  { value: '2', label: '2 秒' },
]

// 无 sentences 时按段落/句末拆分 transcript 纯文本（只做阅读回退，不生成时间码）。
function splitTranscript(transcript) {
  const raw = String(transcript ?? '').trim()
  if (!raw) return []
  const rows = []
  for (const block of raw.split(/\n\s*\n+/)) {
    const paragraph = block.replace(/\s*\n\s*/g, ' ').trim()
    if (!paragraph) continue
    const parts = paragraph.match(/[^.!?]+[.!?]+["']?\s*|[^.!?]+$/g) ?? [paragraph]
    for (const piece of parts) {
      const text = piece.trim()
      if (text) rows.push(text)
    }
  }
  return rows
}

// 一行字幕：保留 raw 下标，保证 question.cueIndex（part.sentences 零基）可直接对位。
function normalizeRows(part) {
  const rawSentences = Array.isArray(part?.sentences) ? part.sentences : null
  if (rawSentences && rawSentences.length > 0) {
    return {
      fromSentences: true,
      rows: rawSentences.map((s, i) => {
        const start = Number(s?.start)
        const end = Number(s?.end)
        const hasTiming = Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start
        return {
          index: i,
          text: String(s?.text ?? ''),
          zh: typeof s?.zh === 'string' ? s.zh.trim() : '',
          start: hasTiming ? start : null,
          end: hasTiming ? end : null,
          hasTiming,
        }
      }),
    }
  }
  return {
    fromSentences: false,
    rows: splitTranscript(part?.transcript).map((text, i) => ({
      index: i,
      text,
      zh: '',
      start: null,
      end: null,
      hasTiming: false,
    })),
  }
}

const normalizeForMatch = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

// 左列字幕不显示题号方括号标记（如 [Q12]）：只在展示层去掉，匹配仍用原始文本；
// 题号仅作证据行右侧的视觉标签与顶部定位提示。
const stripQuestionTags = (text) => {
  const raw = String(text ?? '')
  if (!/\[\s*Q\s*\d+\s*\]/i.test(raw)) return raw
  return raw.replace(/\s*\[\s*Q\s*\d+\s*\]/gi, ' ').replace(/\s+/g, ' ').trim()
}

// quote 可能跨多条 cue（如句末 that + 下一句续接）：把各句文本以空格拼接后
// 子串检索，再把命中区间映射回它实际跨越的句序范围 [start, end]。
function findQuoteSpans(quote, rows) {
  const needle = normalizeForMatch(quote)
  if (!needle || rows.length === 0) return []
  let joined = ''
  const spans = []
  rows.forEach((r, i) => {
    const t = normalizeForMatch(r.text)
    const start = joined ? joined.length + 1 : 0
    spans.push({ start, end: start + t.length, index: i })
    joined = joined ? `${joined} ${t}` : t
  })
  const out = []
  let from = 0
  for (;;) {
    const at = joined.indexOf(needle, from)
    if (at < 0) break
    const last = at + needle.length - 1
    const toRow = (pos) => spans.find((s) => pos >= s.start && pos <= s.end)?.index ?? -1
    const startRow = toRow(at)
    const endRow = toRow(last)
    if (startRow >= 0 && endRow >= startRow) out.push({ start: startRow, end: endRow })
    from = at + 1
    if (out.length >= 20) break
  }
  return out
}

// 证据范围定位：cueIndex（结构化）优先锚定，quote 命中若包含该 cue 则整段跨句
// 范围作为证据窗（答案句播放不切断被引用的后续 cue）；quote 与 cueIndex 不相交
// 时信任结构化 cueIndex。无 cueIndex 时 quote 跨句命中记为自动匹配，需核对。
// 返回 {index: start, start, end, auto}，index 保留给既有单句引用点。
function findEvidenceRange(question, rows, fromSentences) {
  const none = { index: -1, start: -1, end: -1, auto: false }
  if (!question || rows.length === 0) return none
  const cueIndex = question.cueIndex
  const cueValid = fromSentences
    && Number.isInteger(cueIndex)
    && cueIndex >= 0
    && cueIndex < rows.length
  const spans = findQuoteSpans(question.quote, rows)
  if (cueValid) {
    const covering = spans.find((s) => cueIndex >= s.start && cueIndex <= s.end)
      ?? spans.find((s) => s.start === cueIndex)
    if (covering) {
      return { index: covering.start, start: covering.start, end: covering.end, auto: false }
    }
    return { index: cueIndex, start: cueIndex, end: cueIndex, auto: false }
  }
  if (spans.length > 0) {
    const s = spans[0]
    return { index: s.start, start: s.start, end: s.end, auto: true }
  }
  return none
}

export default function ReplayTranscript({
  exam,
  part,
  question,
  showTranslation = false,
  markWords = false,
  showEvidence = false,
  fontSize,
  // 可选受控「隐藏原文」：不传时保持组件内本地切换（既有契约不变）。
  hideOriginal = false,
}) {
  const audioRef = useRef(null)
  const scrollRef = useRef(null)
  const rowRefs = useRef(new Map())
  const tokenRef = useRef(0)
  const isPlayingRef = useRef(false)
  const segIndexRef = useRef(-1)
  const repeatCountRef = useRef(1)
  const gapTimerRef = useRef(null)
  const pendingSeekRef = useRef(null)
  const segmentEndingRef = useRef(false)
  // 显式范围播放窗（答案句多 cue / 连前一句）：{from,to} 闭区间；null 为既有单句逻辑。
  // 暂停保留该窗以便续播；切 Part/切题/手动拖动/步进离开时清除。
  const rangeRef = useRef(null)
  const playerRef = useRef(null)
  const moreBtnRef = useRef(null)
  const moreMenuId = useId().replace(/:/g, '')

  const [selectedIndex, setSelectedIndex] = useState(-1)
  const [timedIndex, setTimedIndex] = useState(-1)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playhead, setPlayhead] = useState(0)
  const [liveDuration, setLiveDuration] = useState(null)
  const [audioError, setAudioError] = useState('')
  const [mode, setMode] = useState('continuous')
  const [repeat, setRepeat] = useState(2)
  const [gap, setGap] = useState(0.5)
  const [speed, setSpeed] = useState(1)
  const [autoFollow, setAutoFollow] = useState(true)
  const [hideOriginalLocal, setHideOriginalLocal] = useState(Boolean(hideOriginal))
  const [showZh, setShowZh] = useState(Boolean(showTranslation))
  const [menuOpen, setMenuOpen] = useState(false)

  const playbackRef = useRef({ mode, repeat, gap })
  playbackRef.current = { mode, repeat, gap }
  const speedRef = useRef(speed)
  speedRef.current = speed

  const rowsInfo = useMemo(() => normalizeRows(part), [part])
  const rows = rowsInfo.rows
  const hasAnyTiming = useMemo(() => rows.some((r) => r.hasTiming), [rows])

  const partNum = Math.floor(Number(part?.part ?? part?.partNumber))
  // 分篇切片外壳是新对象、必过不了精确身份校验：仅当它能经
  // resolveSliceAudioSource 取回创建时的原始整卷、且该原卷通过
  // isBundledPaper 精确校验时，才按内置卷处理（直达整卷/按篇口径不变）。
  const sliceSource = useMemo(() => {
    try {
      return resolveSliceAudioSource(exam)
    } catch {
      return null
    }
  }, [exam])
  const trustedParent = useMemo(() => {
    if (!sliceSource) return null
    try {
      return isBundledPaper?.(sliceSource.parent) ? sliceSource.parent : null
    } catch {
      return null
    }
  }, [sliceSource])
  const bundled = useMemo(() => {
    try {
      return Boolean(isBundledPaper?.(exam)) || Boolean(trustedParent)
    } catch {
      return Boolean(trustedParent)
    }
  }, [exam, trustedParent])

  const examId = exam?.id
  const examManifest = exam?.audioManifest
  const trustedId = trustedParent ? trustedParent.id : examId
  // 唯一可信音频：内置卷身份 + 清单条目精确路径，绝不接受其它来源、不回退样板音频。
  // 切片只认溯源中选中 Part 的同一原条目及其原文件（part 号不重编号）。
  const { resolvedSrc, manifestDuration } = useMemo(() => {
    if (!bundled || typeof trustedId !== 'string' || !trustedId || !Number.isInteger(partNum) || partNum < 1) {
      return { resolvedSrc: '', manifestDuration: null }
    }
    if (trustedParent && sliceSource) {
      if (partNum !== sliceSource.part || !sliceSource.entry
        || sliceSource.entry.file !== `${trustedId}/part${sliceSource.part}.mp3`) {
        return { resolvedSrc: '', manifestDuration: null }
      }
      const d = Number(sliceSource.entry.durationSec)
      return {
        resolvedSrc: audioUrl(sliceSource.entry.file),
        manifestDuration: Number.isFinite(d) && d > 0 ? d : null,
      }
    }
    const entry = (Array.isArray(examManifest?.parts) ? examManifest.parts : []).find(
      (e) => Math.floor(Number(e?.part)) === partNum,
    )
    if (!entry || entry.file !== `${trustedId}/part${partNum}.mp3`) {
      return { resolvedSrc: '', manifestDuration: null }
    }
    const d = Number(entry.durationSec)
    return {
      resolvedSrc: audioUrl(entry.file),
      manifestDuration: Number.isFinite(d) && d > 0 ? d : null,
    }
  }, [bundled, examManifest, partNum, sliceSource, trustedId, trustedParent])

  const lastTimedEnd = useMemo(() => {
    let max = 0
    for (const r of rows) if (r.hasTiming) max = Math.max(max, r.end)
    return max > 0 ? max : null
  }, [rows])

  const duration = liveDuration ?? manifestDuration ?? lastTimedEnd ?? 0

  const evidence = useMemo(
    () => findEvidenceRange(question, rows, rowsInfo.fromSentences),
    [question, rows, rowsInfo.fromSentences],
  )

  const displayIndex = isPlaying && hasAnyTiming && timedIndex >= 0 ? timedIndex : selectedIndex

  const scrollRowIntoView = useCallback((index) => {
    const el = rowRefs.current.get(index)
    if (!el || typeof el.scrollIntoView !== 'function') return
    try {
      el.scrollIntoView({ block: 'nearest' })
    } catch {
      /* jsdom 等无布局环境忽略 */
    }
  }, [])

  // 证据窗整体滚动：只改字幕滚动容器 scrollTop，绝不带动外层页面。
  // 整组能放进视口时居中；放不下时把起点留在上方并保留少量上下文。
  const scrollSpanIntoView = useCallback((startIndex, endIndex) => {
    const scroller = scrollRef.current
    const first = rowRefs.current.get(startIndex)
    const last = rowRefs.current.get(Number.isInteger(endIndex) ? endIndex : startIndex) ?? first
    if (!scroller || !first || !last) return
    const scrollTop = Number(scroller.scrollTop) || 0
    let viewHeight = Number(scroller.clientHeight) || 0
    let startTop = NaN
    let endBottom = NaN
    try {
      const scrollerRect = scroller.getBoundingClientRect?.()
      const firstRect = first.getBoundingClientRect?.()
      const lastRect = last.getBoundingClientRect?.()
      if (scrollerRect && firstRect && lastRect) {
        if (!(viewHeight > 0) && Number.isFinite(scrollerRect.height)) viewHeight = scrollerRect.height
        if (Number.isFinite(scrollerRect.top) && Number.isFinite(firstRect.top) && Number.isFinite(lastRect.bottom)) {
          const measuredStart = firstRect.top - scrollerRect.top + scrollTop
          const measuredEnd = lastRect.bottom - scrollerRect.top + scrollTop
          if (measuredEnd > measuredStart) {
            startTop = measuredStart
            endBottom = measuredEnd
          }
        }
      }
    } catch {
      /* 无布局环境回退 offset 度量 */
    }
    if (!(endBottom > startTop)) {
      const firstTop = Number(first.offsetTop) || 0
      const firstHeight = Number(first.offsetHeight) || 0
      const lastTop = Number(last.offsetTop) || firstTop
      const lastHeight = Number(last.offsetHeight) || firstHeight
      startTop = firstTop
      endBottom = lastTop + lastHeight
    }
    if (!(viewHeight > 0) || !(endBottom > startTop)) return
    const spanHeight = endBottom - startTop
    const maxScroll = Math.max(0, (Number(scroller.scrollHeight) || 0) - viewHeight)
    const target = spanHeight <= viewHeight
      ? startTop - (viewHeight - spanHeight) / 2
      : startTop - Math.min(12, viewHeight / 2)
    scroller.scrollTop = Math.max(0, Math.min(target, maxScroll))
  }, [])

  const clearGapTimer = useCallback(() => {
    if (gapTimerRef.current != null) {
      clearTimeout(gapTimerRef.current)
      gapTimerRef.current = null
    }
  }, [])

  // 停止播放并令所有在途异步事件失效（token 递增）：暂停本身不重置位置，便于续播。
  const stopPlayback = useCallback(() => {
    tokenRef.current += 1
    clearGapTimer()
    pendingSeekRef.current = null
    segmentEndingRef.current = false
    isPlayingRef.current = false
    setIsPlaying(false)
    try {
      audioRef.current?.pause()
    } catch {
      /* 忽略 */
    }
  }, [clearGapTimer])

  // 句末/窗末停播：先暂停再钉住底层精确句尾，避免落进下一句。
  const stopAtCueEnd = useCallback((end) => {
    const endTime = Math.max(0, Number(end) || 0)
    stopPlayback()
    const audio = audioRef.current
    if (audio) {
      try {
        audio.currentTime = endTime
      } catch {
        /* 无元数据时忽略 */
      }
    }
    setPlayhead(endTime)
  }, [stopPlayback])

  // 卸载与标签页隐藏都必须停声（隐藏时保留位置，之后只能由显式播放恢复）。
  // 卸载清理中 ref 可能已被置空，故在此捕获元素本体再暂停。
  useEffect(() => {
    const audio = audioRef.current
    return () => {
      tokenRef.current += 1
      if (gapTimerRef.current != null) clearTimeout(gapTimerRef.current)
      try {
        audio?.pause()
      } catch {
        /* 忽略 */
      }
    }
  }, [])
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && isPlayingRef.current) stopPlayback()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [stopPlayback])

  // 切 Part：停声并复位（绝不自动播放新 Part）。
  const partRef = useRef(part)
  useEffect(() => {
    if (partRef.current === part) return
    partRef.current = part
    stopPlayback()
    setPlayhead(0)
    setLiveDuration(null)
    setTimedIndex(-1)
    setSelectedIndex(-1)
    segIndexRef.current = -1
    repeatCountRef.current = 1
    rangeRef.current = null
    setMenuOpen(false)
  }, [part, stopPlayback])

  // 精听设置菜单：点击外部关闭；Escape 关闭并把焦点还给开关按钮（见播放器 onKeyDown）。
  useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event) => {
      if (playerRef.current && !playerRef.current.contains(event.target)) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [menuOpen])

  const handlePlayerKeyDown = (event) => {
    if (event.key === 'Escape' && menuOpen) {
      event.preventDefault()
      setMenuOpen(false)
      moreBtnRef.current?.focus?.()
    }
  }

  // 父层译文开关变化时同步；之后本地切换不被回写覆盖。
  const prevShowTranslationRef = useRef(showTranslation)
  useEffect(() => {
    if (prevShowTranslationRef.current !== showTranslation) {
      prevShowTranslationRef.current = showTranslation
      setShowZh(Boolean(showTranslation))
    }
  }, [showTranslation])

  // 父层隐藏原文开关同口径同步；之后本地切换不被回写覆盖。
  const prevHideOriginalRef = useRef(hideOriginal)
  useEffect(() => {
    if (prevHideOriginalRef.current !== hideOriginal) {
      prevHideOriginalRef.current = hideOriginal
      setHideOriginalLocal(Boolean(hideOriginal))
    }
  }, [hideOriginal])

  // 切题：只跳到答案句高亮并滚动，绝不定位音频、绝不发声。
  const questionKey = question ? `${question.id ?? ''}|${question.number ?? ''}|${question.cueIndex ?? ''}|${question.quote ?? ''}` : ''
  useEffect(() => {
    // 切题即放弃旧题的范围窗，但不停止正在播放的音频（与既有切题静默口径一致）。
    rangeRef.current = null
    if (evidence.index < 0) return
    setSelectedIndex(evidence.index)
    if (!isPlayingRef.current) segIndexRef.current = evidence.index
    scrollSpanIntoView(evidence.start, evidence.end)
  }, [questionKey, evidence.index, evidence.start, evidence.end, rows, scrollSpanIntoView])

  // 元数据到达后应用待定的定位（无元数据时 seek 可能被忽略，双保险）。
  const applyPendingSeek = useCallback(() => {
    const pending = pendingSeekRef.current
    const audio = audioRef.current
    if (!pending || !audio) return
    if (audio.readyState < 1) return
    pendingSeekRef.current = null
    try {
      audio.currentTime = pending.time
    } catch {
      /* 忽略 */
    }
    setPlayhead(pending.time)
  }, [])

  const seekAudio = useCallback(
    (audio, time, token) => {
      if (!audio) return
      const target = Math.max(0, Number(time) || 0)
      try {
        audio.currentTime = target
      } catch {
        /* 无元数据时靠 pendingSeek 兜底 */
      }
      if (audio.readyState < 1) pendingSeekRef.current = { token, time: target }
      setPlayhead(target)
    },
    [],
  )

  const callPlay = useCallback((token) => {
    const audio = audioRef.current
    if (!audio) return
    try {
      Promise.resolve(audio.play?.()).catch((err) => {
        if (token !== tokenRef.current) return
        if (err?.name === 'AbortError') return
        stopPlayback()
        setAudioError('播放被浏览器拦截，请按播放键重试。')
      })
    } catch {
      if (token === tokenRef.current) {
        stopPlayback()
        setAudioError('播放被浏览器拦截，请按播放键重试。')
      }
    }
  }, [stopPlayback])

  // 从第 index 句开始播放（显式播放交互专用；点句/播放中步进共用）。
  // keepRange=true 仅供范围窗内部推进：保留 rangeRef 与整窗 repeatCount，不按单句重置。
  const playSentence = useCallback(
    (index, options = {}) => {
      const row = rows[index]
      if (!row) return
      const audio = audioRef.current
      setSelectedIndex(index)
      setTimedIndex(index)
      segIndexRef.current = index
      if (options?.keepRange !== true) {
        rangeRef.current = null
        repeatCountRef.current = 1
      }
      segmentEndingRef.current = false
      if (!resolvedSrc || !audio) return // 无可信音频：仅选句，走下方不可用提示
      tokenRef.current += 1
      const token = tokenRef.current
      clearGapTimer()
      pendingSeekRef.current = null
      setAudioError('')
      if (audio.getAttribute('src') !== resolvedSrc) audio.src = resolvedSrc
      setPlaybackRate(audio, speedRef.current)
      if (row.hasTiming) seekAudio(audio, row.start, token)
      else if (audio.ended) seekAudio(audio, 0, token)
      isPlayingRef.current = true
      setIsPlaying(true)
      callPlay(token)
    },
    [rows, resolvedSrc, clearGapTimer, seekAudio, callPlay],
  )

  // 范围播放（显式点击答案句/连前一句专用）：设窗 [from, to] 后从 from 起播；
  // 段尾在窗内逐句推进（间隔生效），到窗末才按整窗重复次数循环整窗，循环满
  // 停在窗末、绝不越窗续播到下一句。无可信音频时仅选首句不发声（与单句一致）。
  const playRange = useCallback(
    (from, to) => {
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from) return
      rangeRef.current = { from, to }
      playSentence(from, { keepRange: true })
      // playSentence 在 keepRange 下不重置 repeatCount；范围起播必须从第 1 轮计。
      repeatCountRef.current = 1
    },
    [playSentence],
  )

  // 主播放/暂停：暂停保留位置；续播若已滑出当前句范围则回到该句开头。
  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (isPlayingRef.current) {
      stopPlayback()
      return
    }
    if (!resolvedSrc || !audio) return
    const index = segIndexRef.current >= 0 ? segIndexRef.current : selectedIndex
    const row = index >= 0 ? rows[index] : null
    tokenRef.current += 1
    const token = tokenRef.current
    clearGapTimer()
    pendingSeekRef.current = null
    segmentEndingRef.current = false
    setAudioError('')
    if (audio.getAttribute('src') !== resolvedSrc) audio.src = resolvedSrc
    setPlaybackRate(audio, speedRef.current)
    const t = Number(audio.currentTime) || 0
    const range = rangeRef.current
    const rangeFromRow = range ? rows[range.from] : null
    const rangeToRow = range ? rows[range.to] : null
    let rangeRestarted = false
    if (
      range && rangeFromRow?.hasTiming && rangeToRow?.hasTiming
      && (audio.ended || !(t >= rangeFromRow.start && t < rangeToRow.end))
    ) {
      // 范围窗已播完/位置在窗外：续播从窗首整窗重开（重复计数复位），不单播窗末句。
      seekAudio(audio, rangeFromRow.start, token)
      segIndexRef.current = range.from
      repeatCountRef.current = 1
      rangeRestarted = true
    } else if (row?.hasTiming && !(t >= row.start && t < row.end)) {
      seekAudio(audio, row.start, token)
      repeatCountRef.current = 1
    } else if (audio.ended) {
      seekAudio(audio, row?.hasTiming ? row.start : 0, token)
      repeatCountRef.current = 1
    }
    if (index >= 0 && !rangeRestarted) segIndexRef.current = index
    isPlayingRef.current = true
    setIsPlaying(true)
    callPlay(token)
  }, [resolvedSrc, rows, selectedIndex, clearGapTimer, seekAudio, callPlay, stopPlayback])

  // 上一句/下一句：播放中继续播放新句；暂停时只静默定位，不发声。
  const stepSentence = useCallback(
    (delta) => {
      if (rows.length === 0) return
      const base = segIndexRef.current >= 0 ? segIndexRef.current : selectedIndex
      const from = base >= 0 ? base : delta > 0 ? -1 : 0
      const next = Math.min(rows.length - 1, Math.max(0, from + delta))
      if (next === base) return
      if (isPlayingRef.current) {
        playSentence(next)
        return
      }
      setSelectedIndex(next)
      segIndexRef.current = next
      repeatCountRef.current = 1
      rangeRef.current = null
      const row = rows[next]
      const audio = audioRef.current
      if (row?.hasTiming && resolvedSrc && audio) {
        tokenRef.current += 1
        clearGapTimer()
        seekAudio(audio, row.start, tokenRef.current)
      }
    },
    [rows, selectedIndex, playSentence, resolvedSrc, clearGapTimer, seekAudio],
  )

  // 段尾处理：重复未满 → 间隔后重播本句；连续模式 → 间隔后下一句；单句/末句 → 停住。
  const handleSegmentEnd = useCallback(() => {
    if (!isPlayingRef.current || segmentEndingRef.current) return
    const index = segIndexRef.current
    const row = rows[index]
    if (!row?.hasTiming) return
    segmentEndingRef.current = true
    const { mode: curMode, repeat: curRepeat, gap: curGap } = playbackRef.current
    const limit = curRepeat === Infinity ? Infinity : Math.max(1, Math.floor(Number(curRepeat) || 1))

    const schedule = (fn) => {
      clearGapTimer()
      if (curGap > 0) {
        // 真正静默间隔：立即暂停底层音频并钉在句尾，保持 isPlaying 意图以便定时续播。
        // 令牌不变；用户暂停/拖动/切题会 clearGapTimer + 递增令牌，使回调失效。
        const audio = audioRef.current
        if (audio) {
          try {
            audio.pause()
          } catch {
            /* 忽略 */
          }
          try {
            audio.currentTime = row.end
          } catch {
            /* 忽略 */
          }
        }
        setPlayhead(row.end)
        const tokenAtSchedule = tokenRef.current
        gapTimerRef.current = setTimeout(() => {
          gapTimerRef.current = null
          if (tokenAtSchedule !== tokenRef.current || !isPlayingRef.current) return
          segmentEndingRef.current = false
          fn()
        }, curGap * 1000)
      } else {
        segmentEndingRef.current = false
        fn()
      }
    }

    // 范围窗（答案句多 cue / 连前一句）：窗内逐句推进（间隔同样生效）；
    // 到窗末句才按「重复」整窗循环，循环满停在窗末，绝不越窗进入下一句。
    const range = rangeRef.current
    if (range && index >= range.from && index <= range.to) {
      if (index < range.to) {
        schedule(() => playSentence(index + 1, { keepRange: true }))
        return
      }
      if (repeatCountRef.current < limit) {
        repeatCountRef.current += 1
        schedule(() => playSentence(range.from, { keepRange: true }))
        return
      }
      rangeRef.current = null
      stopAtCueEnd(row.end)
      return
    }

    if (repeatCountRef.current < limit) {
      repeatCountRef.current += 1
      schedule(() => {
        const audio = audioRef.current
        if (!audio || !resolvedSrc) return
        tokenRef.current += 1
        const token = tokenRef.current
        setTimedIndex(index)
        seekAudio(audio, row.start, token)
        callPlay(token)
      })
      return
    }
    if (curMode === 'continuous' && index < rows.length - 1) {
      schedule(() => playSentence(index + 1))
      return
    }
    stopAtCueEnd(row.end)
  }, [rows, resolvedSrc, clearGapTimer, seekAudio, callPlay, playSentence, stopAtCueEnd])

  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    if (Number.isFinite(audio.duration) && audio.duration > 0) setLiveDuration(audio.duration)
    applyPendingSeek()
  }, [applyPendingSeek])

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    const t = Number(audio.currentTime) || 0
    setPlayhead(t)
    if (hasAnyTiming) {
      const hit = rows.findIndex((r) => r.hasTiming && t >= r.start && t < r.end)
      if (hit >= 0) setTimedIndex((prev) => (prev === hit ? prev : hit))
    }
    if (!isPlayingRef.current) return
    const row = rows[segIndexRef.current]
    if (row?.hasTiming && t >= row.end) handleSegmentEnd()
  }, [rows, hasAnyTiming, handleSegmentEnd])

  const handleEnded = useCallback(() => {
    if (!isPlayingRef.current) return
    const row = rows[segIndexRef.current]
    if (row?.hasTiming) {
      handleSegmentEnd()
    } else {
      stopPlayback()
    }
  }, [rows, handleSegmentEnd, stopPlayback])

  const handleAudioError = useCallback(() => {
    if (!resolvedSrc) return
    stopPlayback()
    setAudioError('音频加载失败：本地文件可能缺失或不可读。字幕仍可阅读。')
  }, [resolvedSrc, stopPlayback])

  // 拖动进度条：只定位，不改变播放/暂停状态（暂停时拖动无声）。
  const handleSeek = (value) => {
    const audio = audioRef.current
    if (!audio || !resolvedSrc) return
    const target = Math.max(0, Math.min(Number(value) || 0, duration > 0 ? duration : Number(value) || 0))
    const wasWaitingGap = isPlayingRef.current && gapTimerRef.current != null
    tokenRef.current += 1
    const token = tokenRef.current
    clearGapTimer()
    segmentEndingRef.current = false
    rangeRef.current = null
    seekAudio(audio, target, token)
    if (hasAnyTiming) {
      const hit = rows.findIndex((r) => r.hasTiming && target >= r.start && target < r.end)
      if (hit >= 0) {
        segIndexRef.current = hit
        setSelectedIndex(hit)
        repeatCountRef.current = 1
      }
    }
    if (wasWaitingGap) callPlay(token)
  }

  const handleSpeed = (value) => {
    const next = Number(value)
    if (!Number.isFinite(next)) return
    setSpeed(next)
    speedRef.current = next
    setPlaybackRate(audioRef.current, next)
  }

  // 点句播放：忽略来自单词查词等内嵌交互元素的点击。StudyText 的生词是
  // span[data-study-word]（非 <button>），必须显式排除，否则点词查义会误触整句播放；
  // 拖选文本后的松开点击（selection 非空）同样不触发播放。
  const isInteractiveTarget = (target) => target instanceof Element
    && Boolean(target.closest('button, a, input, select, textarea, [data-study-word], .studytext-word, .studytext-tip'))
  const hasActiveSelection = () => {
    try {
      const s = window.getSelection?.()
      return Boolean(s && !s.isCollapsed && String(s).length > 0)
    } catch {
      return false
    }
  }
  const handleRowClick = (event, index) => {
    if (isInteractiveTarget(event.target) || hasActiveSelection()) return
    playSentence(index)
  }

  const handleRowKeyDown = (event, index) => {
    if (isInteractiveTarget(event.target)) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      playSentence(index)
    }
  }

  // 播放跟随：仅播放中且开启跟随时滚动到当前句（手动关闭后不再打扰阅读位置）。
  const followIndexRef = useRef(-1)
  useEffect(() => {
    if (!autoFollow || !isPlaying || !hasAnyTiming || timedIndex < 0) return
    if (followIndexRef.current === timedIndex) return
    followIndexRef.current = timedIndex
    scrollRowIntoView(timedIndex)
  }, [autoFollow, isPlaying, hasAnyTiming, timedIndex, scrollRowIntoView])

  const glossary = exam?.glossary
  const partLabel = Number.isInteger(partNum) && partNum >= 1 ? `Part ${partNum}` : 'Listening'
  // 标题去重：「Part 1」标签后不再跟同名标题（Part 1 / Part 1: xxx 只显示后半）。
  const rawPartTitle = String(part?.title ?? '').trim()
  const partTitle = (() => {
    if (!rawPartTitle || rawPartTitle.toLowerCase() === partLabel.toLowerCase()) return ''
    const prefix = new RegExp(`^${partLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s:：·\\-]+`, 'i')
    return rawPartTitle.replace(prefix, '').trim()
  })()
  const canPlay = Boolean(resolvedSrc)
  const showUnavailable = !resolvedSrc && rows.length > 0
  const playerStatus = showUnavailable ? '本地音频不可用，仅供阅读。' : audioError

  return (
    <section
      className="rt-root"
      aria-label="听力复盘字幕"
      style={{ '--rt-size': `${clampFontSize(fontSize)}px` }}
    >
      <div className="rt-head">
        <span className="rt-part-label">{partLabel}</span>
        {partTitle ? <span className="rt-part-title" title={rawPartTitle}>{partTitle}</span> : null}
        {showEvidence && question && evidence.index >= 0 ? (
          <span className="rt-evidence-note">
            原文定位 · Q{question.number}
            {evidence.end > evidence.start ? ` · 第 ${evidence.start + 1}–${evidence.end + 1} 句` : ''}
            {evidence.auto ? ' · 自动匹配，需核对' : ''}
          </span>
        ) : null}
      </div>

      <div className="rt-scroll" ref={scrollRef}>
        {rows.length === 0 ? (
          <p className="rt-empty">本段暂无字幕文本。</p>
        ) : (
          rows.map((row) => {
            const isActive = row.index === displayIndex
            const isEvidenceRow = showEvidence && evidence.start >= 0
              && row.index >= evidence.start && row.index <= evidence.end
            const rowClass = [
              'rt-row',
              isActive ? 'is-active' : '',
              isEvidenceRow ? 'is-evidence' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <div
                key={row.index}
                ref={(el) => {
                  if (el) rowRefs.current.set(row.index, el)
                  else rowRefs.current.delete(row.index)
                }}
                className={rowClass}
                data-rt-index={row.index}
                tabIndex={0}
                role="button"
                aria-label={`第 ${row.index + 1} 句${row.hasTiming ? '' : '（无时间码）'}`}
                aria-current={isActive ? 'true' : undefined}
                onClick={(e) => handleRowClick(e, row.index)}
                onKeyDown={(e) => handleRowKeyDown(e, row.index)}
              >
                <span className="rt-row-num" aria-hidden="true">
                  {row.index + 1}
                </span>
                <button
                  type="button"
                  className="rt-row-play"
                  aria-label={`播放第 ${row.index + 1} 句`}
                  title="点哪播哪：播放本句"
                  disabled={!canPlay}
                  onClick={(e) => {
                    e.stopPropagation()
                    playSentence(row.index)
                  }}
                >
                  ▶
                </button>
                <span className="rt-row-body">
                  <span
                    className={`rt-row-en${hideOriginalLocal ? ' is-original-hidden' : ''}`}
                    {...(hideOriginalLocal ? { inert: true } : {})}
                  >
                    <StudyText text={stripQuestionTags(row.text)} glossary={glossary} markWords={markWords} focusText={isEvidenceRow ? String(question?.quote ?? '') : ''} />
                  </span>
                  {showZh && row.zh ? (
                    <span className="rt-zh" lang="zh-CN" aria-label={`参考译文：${row.zh}`}>
                      {row.zh}
                    </span>
                  ) : null}
                </span>
                {isEvidenceRow && row.index === evidence.start ? (
                  <span className="rt-evidence-badge" title="原文定位">
                    Q{question?.number}
                  </span>
                ) : null}
              </div>
            )
          })
        )}
      </div>

      <div className="rt-player" ref={playerRef} onKeyDown={handlePlayerKeyDown}>
        <div className="rt-player-main">
          <button
            type="button"
            className="rt-play-btn"
            onClick={togglePlay}
            disabled={!canPlay}
            aria-label={isPlaying ? '暂停' : '播放'}
            title={canPlay ? (isPlaying ? '暂停' : '播放') : '本卷无本地音频，仅供阅读'}
          >
            {isPlaying ? '❚❚' : '▶'}
          </button>
          <span className="rt-time" aria-live="off">
            {fmt(playhead)} / {fmt(duration)}
          </span>
          <input
            type="range"
            className="rt-seek"
            min="0"
            max={Math.max(1, duration)}
            step="0.1"
            value={Math.min(playhead, Math.max(1, duration))}
            disabled={!canPlay}
            aria-label="播放进度"
            onChange={(e) => handleSeek(Number(e.target.value))}
          />
          <button
            type="button"
            className="rt-btn rt-step-btn"
            onClick={() => stepSentence(-1)}
            disabled={rows.length === 0}
            aria-label="上一句"
            title="上一句"
          >
            <span aria-hidden="true">⏮</span> 上一句
          </button>
          <button
            type="button"
            className="rt-btn rt-step-btn"
            onClick={() => stepSentence(1)}
            disabled={rows.length === 0}
            aria-label="下一句"
            title="下一句"
          >
            <span aria-hidden="true">⏭</span> 下一句
          </button>
        </div>

        <div className="rt-player-row">
          <button
            type="button"
            className="rt-btn rt-answer-btn"
            onClick={() => evidence.index >= 0 && playRange(evidence.start, evidence.end)}
            disabled={evidence.index < 0 || !canPlay}
            aria-label={question ? `播放答案句（第 ${question.number} 题）` : '播放答案句'}
            title={evidence.end > evidence.start ? '跳到定位原句起点并连播到原句末尾' : '跳到本题答案句并播放'}
          >
            答案句
          </button>
          <span className="rt-seg" role="group" aria-label="播放模式">
            <button
              type="button"
              className={`rt-btn${mode === 'single' ? ' is-on' : ''}`}
              aria-pressed={mode === 'single'}
              onClick={() => setMode('single')}
            >
              单句
            </button>
            <button
              type="button"
              className={`rt-btn${mode === 'continuous' ? ' is-on' : ''}`}
              aria-pressed={mode === 'continuous'}
              onClick={() => setMode('continuous')}
            >
              连续
            </button>
          </span>
          <label className="rt-field">
            <span className="rt-field-label">速度</span>
            <select
              className="rt-select"
              value={String(speed)}
              aria-label="播放速度"
              onChange={(e) => handleSpeed(e.target.value)}
            >
              {SPEEDS.map((s) => (
                <option key={s} value={String(s)}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
          <label className="rt-field">
            <span className="rt-field-label">重复</span>
            <select
              className="rt-select"
              value={String(repeat)}
              aria-label="重复次数"
              onChange={(e) => setRepeat(e.target.value === 'Infinity' ? Infinity : Number(e.target.value))}
            >
              {REPEAT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            ref={moreBtnRef}
            className="rt-btn rt-more-btn"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={moreMenuId}
            aria-label="更多设置"
            onClick={() => setMenuOpen((v) => !v)}
          >
            更多设置
          </button>
        </div>

        {playerStatus ? (
          <p
            className={`rt-status-row${audioError && !showUnavailable ? ' is-error' : ''}`}
            {...(audioError && !showUnavailable ? { role: 'alert' } : {})}
            title={playerStatus}
          >
            {playerStatus}
          </p>
        ) : null}

        <div
          className="rt-more-menu"
          id={moreMenuId}
          role="menu"
          aria-label="精听设置"
          hidden={!menuOpen}
        >
          <div className="rt-more-title">精听设置</div>
          <label className="rt-more-row">
            <span className="rt-more-label">间隔</span>
            <select
              className="rt-select"
              value={String(gap)}
              aria-label="循环间隔（秒）"
              onChange={(e) => setGap(Number(e.target.value))}
            >
              {GAP_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={autoFollow}
            className={`rt-more-item${autoFollow ? ' is-on' : ''}`}
            onClick={() => setAutoFollow((v) => !v)}
            title="播放时自动滚动到当前句"
          >
            跟随字幕
          </button>
          <button
            type="button"
            role="menuitem"
            className="rt-more-item"
            onClick={() => {
              if (evidence.start <= 0) return
              const prevTimed = Boolean(rows[evidence.start - 1]?.hasTiming)
              setMenuOpen(false)
              playRange(prevTimed ? evidence.start - 1 : evidence.start, evidence.end)
            }}
            disabled={evidence.index < 0 || evidence.start <= 0 || !canPlay}
            aria-label={question ? `连前一句播放（第 ${question.number} 题）` : '连前一句播放'}
            title={evidence.start === 0 ? '已是第一句，无前一句可连' : '从答案定位的前一句起，连播到答案句末尾'}
          >
            连前一句
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={hideOriginalLocal}
            className={`rt-more-item${hideOriginalLocal ? ' is-on' : ''}`}
            onClick={() => setHideOriginalLocal((v) => !v)}
            title="暂时隐藏英文原文（自测）"
          >
            暂时隐藏原文
          </button>
        </div>
      </div>
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={handleLoadedMetadata}
        onDurationChange={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        onError={handleAudioError}
        aria-label="复盘播放"
      />
    </section>
  )
}
