import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LISTENING_AUDIO_MANIFEST as MANIFEST } from './audioManifest.js'
import ListeningDeviceCheck from './ListeningDeviceCheck.jsx'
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
 *
 * 音频来源：合成样板考试（exam.isSyntheticSample）按 audioManifest 播放本地 TTS 音频并可用其
 * cue 高亮（仅非严格模式）；导入的剑桥真题使用 exam.listening.parts[].audioUrl（仅限本地 blob:
 * 或 data:audio），缺音频时显示可见错误与重试，绝不回退到样板音频，也不自动跳到下一 Part。
 *
 * 播放模型：4 段音频无缝顺序播放；audioCursor={part, offsetSec} 随播放节流写入 patch，
 * 刷新后从断点续播。自动换 Part 时仅当用户仍停留在刚播完的 Part 才跟随视角，主动跳走过则不打扰。
 * 音频结束后进入 120s 检查期（绝对 deadline 持久化，刷新不重置，暂停时冻结），归零调 onComplete。
 */
export default function Listening({ exam, strict = true, data, patch, onComplete, paused, volume = 1 }) {
  const parts = useMemo(() => normalizeParts(exam), [exam])
  const isSampleExam = Boolean(exam?.isSyntheticSample || exam?.listening?.isSyntheticSample)
  const longLocked = isLongSampleExam(exam, isSampleExam)
  // 长样板卷只认 exam.audioManifest（清单未生成时各 Part 走缺音频错误路径，绝不借用短样板片段）。
  const longManifest = longLocked && Array.isArray(exam?.audioManifest?.parts) ? exam.audioManifest : null
  const activeManifest = useMemo(
    () => (longLocked ? longManifest ?? { parts: [] } : MANIFEST),
    [longLocked, longManifest],
  )
  const activeReviewSeconds = longLocked
    ? Number.isFinite(Number(exam?.audioManifest?.reviewSeconds)) && Number(exam?.audioManifest?.reviewSeconds) > 0
      ? Math.round(Number(exam?.audioManifest?.reviewSeconds))
      : MANIFEST.reviewSeconds
    : MANIFEST.reviewSeconds
  const manifestByPart = useMemo(() => {
    const map = new Map()
    for (const entry of activeManifest.parts) map.set(entry.part, entry)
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
  const [playingPart, setPlayingPart] = useState(() => (safeData.audioDone ? null : safeData.audioCursor?.part ?? null))
  const [blocked, setBlocked] = useState(false)
  const [missingPart, setMissingPart] = useState(null)
  const [playhead, setPlayhead] = useState(0)
  const [reviewLeft, setReviewLeft] = useState(null)
  const [audioFinished, setAudioFinished] = useState(() => Boolean(safeData.audioDone))

  const audioRef = useRef(null)
  // 本组件拥有的持久化键的“最新本地值”，patch 时整体提交，避免 data prop 滞后导致旧值回写。
  const stageRef = useRef({
    answers: { ...(safeData.answers ?? {}) },
    flags: { ...(safeData.flags ?? {}) },
    index: clampIndex(safeData.index, parts.length),
    audioCursor: safeData.audioCursor ?? null,
    audioDone: Boolean(safeData.audioDone),
    reviewDeadline: safeData.reviewDeadline ?? null,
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
    const next = { ...stageRef.current.answers, [questionId]: value }
    setAnswers(next)
    stagePatch({ answers: next })
  }
  const toggleFlag = (questionId) => {
    const next = { ...stageRef.current.flags, [questionId]: !stageRef.current.flags[questionId] }
    setFlags(next)
    stagePatch({ flags: next })
  }
  const gotoPart = (index) => {
    const clamped = clampIndex(index, parts.length)
    setBrowseIndex(clamped)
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
      stageRef.current.index = propIndex
    }
  }, [safeData.index, parts.length])

  const resolvePartAudio = useCallback(
    (partNum) => {
      const part = partByNumber.get(partNum)
      if (part && isSafeImportedAudio(part.audioUrl)) return { src: part.audioUrl, entry: null }
      if (isSampleExam) {
        const entry = manifestByPart.get(partNum)
        // 逐条校验固定资产路径（长卷 full/partN.m4a；短卷 partN.m4a）；不可信按缺音频处理。
        if (entry && isTrustedAssetFile(entry.file)) return { src: audioUrl(entry.file), entry }
      }
      return { src: '', entry: null }
    },
    [isSampleExam, manifestByPart, partByNumber],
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
  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    if (!stageRef.current.audioDone) {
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
  }, [activeReviewSeconds, partByNumber, parts, startPlayback, stagePatch])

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
    } else if (playingPart && !blocked) {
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
    const offset = target === cursor?.part ? cursor?.offsetSec ?? 0 : 0
    startPlayback(target, offset)
  }

  const seek = (sec) => {
    const audio = audioRef.current
    if (!audio || strict || !playingPart) return
    audio.currentTime = sec
    setPlayhead(sec)
    stagePatch({ audioCursor: { part: playingPart, offsetSec: sec } })
  }

  const playingEntry = playingPart ? resolvePartAudio(playingPart).entry : null
  const browsePart = parts[browseIndex]
  const browseSampleEntry = isSampleExam && browsePart ? manifestByPart.get(browsePart.part) : null
  const browseHasImportedAudio = Boolean(browsePart && isSafeImportedAudio(browsePart.audioUrl))
  // 严格模式不做 is-cue 高亮：cue 的时间点会提示答案位置。导入真题一律不用样板 cue。
  const activeCue = useMemo(() => {
    if (strict || !playingPart || browseIndex !== partIndex(playingPart)) return null
    const entry = manifestByPart.get(playingPart)
    if (!entry) return null
    const cue = entry.cues.find((c) => playhead >= c.startSec && playhead < c.endSec)
    return cue ?? null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strict, playingPart, browseIndex, manifestByPart, playhead])

  if (!browsePart) return null

  return (
    <div className={`cxl-root ${strict ? 'cxl-strict' : 'cxl-free'}`}>
      {/* 逐 Part 预加载，保证多段音频无缝衔接（仅样板卷，且只预载可信固定资产） */}
      {isSampleExam &&
        activeManifest.parts
          .filter((p) => isTrustedAssetFile(p.file))
          .map((p) => (
            <audio key={p.part} src={audioUrl(p.file)} preload="auto" aria-hidden="true" tabIndex={-1} className="cxl-preload" />
          ))}
      <audio
        ref={audioRef}
        preload="auto"
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        aria-label="Listening playback"
      />

      {/* 阶段小节导航：浏览索引与播放中的 Part 相互独立 */}
      <nav className="cxl-nav" aria-label="Listening parts">
        {parts.map((part, i) => {
          const qs = part.questions ?? []
          const answered = qs.filter((q) => hasAnswer(answers[q.id])).length
          const flagged = qs.filter((q) => flags[q.id]).length
          const isPlaying = playingPart === part.part
          return (
            <button
              key={`${part.part}-${i}`}
              type="button"
              className={`cxl-nav-part ${i === browseIndex ? 'is-active' : ''}`}
              aria-current={i === browseIndex ? 'true' : undefined}
              onClick={() => gotoPart(i)}
            >
              <span className="cxl-nav-name">Part {part.part}</span>
              <span className="cxl-nav-meta">
                {answered}/{qs.length}
                {flagged > 0 ? ` ⚑${flagged}` : ''}
                {isPlaying ? <span className="cxl-nav-live" title="Audio playing here" /> : null}
              </span>
            </button>
          )
        })}
      </nav>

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

      {/* 播放条：严格模式只显示状态；自由模式提供播放/拖动/重播 */}
      <div className="cxl-player">
        {playingPart ? (
          <>
            <span className="cxl-player-part">Playing Part {playingPart}</span>
            <span className="cxl-player-time">
              {fmt(playhead)} / {fmt(playingEntry?.durationSec ?? 0)}
            </span>
            {!strict && (
              <>
                <input
                  type="range"
                  className="cxl-seek"
                  min="0"
                  max={Math.max(1, playingEntry?.durationSec ?? 1)}
                  step="0.5"
                  value={Math.min(playhead, playingEntry?.durationSec ?? playhead)}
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
          <div className="cxl-free-jump">
            {parts.map((p) => (
              <button
                key={p.part}
                type="button"
                className={`cxl-btn ${playingPart === p.part ? 'is-on' : ''}`}
                onClick={() => startPlayback(p.part, 0)}
              >
                Play Part {p.part}
              </button>
            ))}
          </div>
        )}
      </div>

      {reviewLeft !== null && (
        <p className="cxl-review" role="timer" aria-live="polite">
          Check your answers — {fmt(reviewLeft)} remaining
        </p>
      )}

      {/* 当前浏览 Part 的题目区 */}
      <section className="cxl-part" aria-label={`Part ${browsePart.part} questions`}>
        <header className="cxl-part-head">
          <h2 className="cxl-part-title">{browsePart.title}</h2>
          {browseSampleEntry ? (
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
          {(browsePart.questions ?? []).map((question) => (
            <li
              key={question.id}
              className={`cxl-question ${activeCue?.q === question.number ? 'is-cue' : ''}`}
            >
              <div className="cxl-q-head">
                <span className="cxl-q-num">{question.number}</span>
                <span className="cxl-q-instruction">{question.instruction}</span>
                <button
                  type="button"
                  className={`cxl-flag ${flags[question.id] ? 'is-flagged' : ''}`}
                  aria-pressed={Boolean(flags[question.id])}
                  aria-label={`Flag question ${question.number}`}
                  title="Flag for review"
                  onClick={() => toggleFlag(question.id)}
                >
                  ⚑
                </button>
              </div>
              <QuestionBody
                question={question}
                value={answers[question.id] ?? ''}
                onChange={(value) => setAnswer(question.id, value)}
              />
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

function QuestionBody({ question, value, onChange }) {
  if (question.type === 'gap') {
    const [before, after = ''] = String(question.prompt).split('______')
    return (
      <div className="cxl-q-body">
        <span>{before}</span>
        <input
          type="text"
          className="cxl-input"
          value={value}
          aria-label={`Answer for question ${question.number}`}
          onChange={(event) => onChange(event.target.value)}
        />
        <span>{after}</span>
      </div>
    )
  }
  if (question.type === 'mcq' || question.type === 'matching') {
    return (
      <div className="cxl-q-body cxl-choices" role="radiogroup" aria-label={`Question ${question.number}`}>
        {(question.options ?? []).map((option) => {
          const letter = String(option).charAt(0)
          return (
            <label key={letter} className={`cxl-choice ${value === letter ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name={question.id}
                value={letter}
                checked={value === letter}
                aria-label={String(option)}
                onChange={() => onChange(letter)}
              />
              <span>{option}</span>
            </label>
          )
        })}
      </div>
    )
  }
  if (question.type === 'mcq-multi') {
    const selected = new Set(String(value).split(',').filter(Boolean))
    const commit = (set) => onChange([...set].sort().join(','))
    return (
      <div className="cxl-q-body cxl-choices" aria-label={`Question ${question.number}`}>
        {(question.options ?? []).map((option) => {
          const letter = String(option).charAt(0)
          return (
            <label key={letter} className={`cxl-choice ${selected.has(letter) ? 'is-selected' : ''}`}>
              <input
                type="checkbox"
                checked={selected.has(letter)}
                aria-label={String(option)}
                onChange={(event) => {
                  const next = new Set(selected)
                  if (event.target.checked) next.add(letter)
                  else next.delete(letter)
                  commit(next)
                }}
              />
              <span>{option}</span>
            </label>
          )
        })}
      </div>
    )
  }
  return null
}

const hasAnswer = (v) => v !== undefined && v !== null && String(v).trim() !== ''

function clampIndex(index, total) {
  const n = Number(index)
  if (!Number.isFinite(n) || total <= 0) return 0
  return Math.min(total - 1, Math.max(0, Math.floor(n)))
}
