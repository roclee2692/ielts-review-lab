import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { expandAcceptedAnswers, judgeAnswer } from '../core/judge.js'
import { rawToBand } from '../core/bands.js'
import { IeltsProvider, useIelts } from '../context/IeltsContext.jsx'
import { useExamSession } from './useExamSession.js'
import {
  attachImportedReview,
  createExamSnapshot,
  loadExamRecords,
  saveExamSnapshot,
  updateSnapshotReflection,
} from './examRecord.js'
import ExamReviewHub from './ExamReviewHub.jsx'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import './examWorkspace.css'

const WRITING_DRAFTS_KEY = 'irl-cbt-writing-drafts-v1'
const CBT_PROGRESS_KEY = 'irl-cbt-progress-v1'
const CONTINUOUS_STAGES = ['listening', 'reading', 'writing']
const SPEED_OPTIONS = [0.75, 1, 1.25]
const MIN_FONT_SIZE = 14
const MAX_FONT_SIZE = 23
const MIN_SPLIT = 28
const MAX_SPLIT = 72
const MIN_ZOOM = 100
const MAX_ZOOM = 220
const ZOOM_STEP = 20
const LAST_FIVE_MIN_MS = 5 * 60 * 1000

const SUBJECT_LABELS = {
  listening: '听力',
  reading: '阅读',
  writing: '写作',
}

const SUBJECT_EN_LABELS = {
  listening: 'Listening',
  reading: 'Academic Reading',
  writing: 'Academic Writing',
}

const DEFAULT_INSTRUCTIONS = {
  tfng: 'Do the following statements agree with the information given in the text? Choose TRUE, FALSE or NOT GIVEN.',
  ynng: 'Do the following statements agree with the views of the writer? Choose YES, NO or NOT GIVEN.',
  matching: 'Match each statement with the correct option.',
  mcq: 'Choose the correct letter.',
  'mcq-multi': 'Choose ALL required letters.',
  gap: 'Complete the notes / sentences below.',
}

const FIXED_TYPE_OPTIONS = {
  tfng: ['TRUE', 'FALSE', 'NOT GIVEN'],
  ynng: ['YES', 'NO', 'NOT GIVEN'],
}

function formatClock(ms) {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0
  const totalSec = Math.ceil(safeMs / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function countWritingWords(text) {
  const trimmed = String(text ?? '').trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).filter(Boolean).length
}

function sanitizeSvg(svg) {
  if (typeof svg !== 'string') return ''
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
}

function safeBand(subject, correct, total) {
  if (!total || total < 37 || total > 40) return null
  const moduleKey = subject === 'listening' ? 'listening' : 'reading-academic'
  const clamped = Math.max(0, Math.min(40, Math.round(correct)))
  try {
    return rawToBand(moduleKey, clamped)
  } catch {
    return null
  }
}

function addHighlightRange(marks, [start, end]) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return marks
  const sorted = [...marks, [start, end]].sort((a, b) => a[0] - b[0])
  const merged = []
  for (const [s, e] of sorted) {
    const prev = merged[merged.length - 1]
    if (!prev || s > prev[1]) merged.push([s, e])
    else prev[1] = Math.max(prev[1], e)
  }
  return merged
}

function normalizeQuestionType(rawType) {
  const lowered = String(rawType || 'gap').toLowerCase().trim()
  if (lowered === 'multi' || lowered === 'multi-select' || lowered === 'mcq_multi') return 'mcq-multi'
  if (lowered === 'fill' || lowered === 'completion' || lowered === 'short-answer' || lowered === 'gap-fill') return 'gap'
  if (lowered === 'match' || lowered === 'map' || lowered === 'heading') return 'matching'
  return lowered
}

function normalizeQuestion(raw, subject, partNumber, fallbackNumber) {
  const type = normalizeQuestionType(raw?.type)
  const number = raw?.number ?? fallbackNumber
  const id = String(raw?.id || `${subject}-p${partNumber}-q${number}`)
  const fixedOptions = FIXED_TYPE_OPTIONS[type]
  let options = []
  let values = []

  if (fixedOptions) {
    options = fixedOptions
    values = fixedOptions
  } else if (Array.isArray(raw?.options) && raw.options.length > 0) {
    options = raw.options.map((opt) =>
      typeof opt === 'object' && opt !== null ? String(opt.label ?? opt.value ?? '') : String(opt)
    )
    if (Array.isArray(raw?.values) && raw.values.length === options.length) {
      values = raw.values.map(String)
    } else {
      values = raw.options.map((opt, idx) => {
        if (typeof opt === 'object' && opt !== null && opt.value != null) return String(opt.value)
        const str = String(opt).trim()
        const prefixMatch = str.match(/^([A-Z]|[ivx]+)(?:[.)、:：\s]|$)/i)
        if (prefixMatch) return prefixMatch[1]
        if (type === 'mcq' || type === 'mcq-multi') return String.fromCharCode(65 + idx)
        return str
      })
    }
  }

  return {
    id,
    number,
    partNumber,
    type,
    instruction: String(raw?.instruction || ''),
    prompt: String(raw?.prompt || raw?.stem || raw?.question || ''),
    options,
    values,
    key: raw?.key ?? raw?.answer ?? '',
    explanation: String(raw?.explanation || ''),
    evidence: String(raw?.evidence || raw?.quote || ''),
  }
}

function normalizeReadingParts(exam) {
  const rawPassages = Array.isArray(exam?.reading?.passages) ? exam.reading.passages : []
  let runningNumber = 1
  return rawPassages.map((p, pIdx) => {
    const partNumber = p?.partNumber ?? p?.part ?? pIdx + 1
    const rawQuestions = Array.isArray(p?.questions) ? p.questions : []
    const questions = rawQuestions.map((q) => {
      const normalized = normalizeQuestion(q, 'reading', partNumber, runningNumber)
      runningNumber += 1
      return normalized
    })
    return {
      partNumber,
      title: String(p?.title || `Passage ${partNumber}`),
      passage: String(p?.passage || ''),
      questions,
    }
  })
}

function normalizeListeningParts(exam) {
  const rawParts = Array.isArray(exam?.listening?.parts) ? exam.listening.parts : []
  let runningNumber = 1
  return rawParts.map((p, pIdx) => {
    const partNumber = p?.partNumber ?? p?.part ?? pIdx + 1
    const rawQuestions = Array.isArray(p?.questions) ? p.questions : []
    const questions = rawQuestions.map((q) => {
      const normalized = normalizeQuestion(q, 'listening', partNumber, runningNumber)
      runningNumber += 1
      return normalized
    })
    return {
      partNumber,
      title: String(p?.title || `Part ${partNumber}`),
      audioUrl: p?.audioUrl || '',
      audioGrade: p?.audioGrade || exam?.listening?.audioGrade || exam?.audioGrade || '',
      audioNotice: String(p?.audioNotice || ''),
      transcript: String(p?.transcript || ''),
      mapSvg: p?.mapSvg || p?.diagramSvg || '',
      imageUrl: p?.imageUrl || '',
      questions,
    }
  })
}

function normalizeWritingTasks(exam) {
  const rawTasks = Array.isArray(exam?.writing?.tasks)
    ? exam.writing.tasks
    : [exam?.writing?.task1, exam?.writing?.task2].filter(Boolean)

  return rawTasks.map((t, idx) => {
    const taskNumber = t?.taskNumber ?? idx + 1
    return {
      taskNumber,
      title: String(t?.title || `Task ${taskNumber}`),
      prompt: String(t?.prompt || ''),
      minWords: Number(t?.minWords || (taskNumber === 1 ? 150 : 250)),
      chartSvg: t?.chartSvg || t?.diagramSvg || '',
      imageUrl: t?.imageUrl || '',
    }
  })
}

function buildProgressKey(examId, continuous, initialSubject, mode) {
  return `${examId || 'default'}:${continuous ? 'full' : initialSubject}:${mode}`
}

function readCbtProgress(progressKey) {
  try {
    const raw = localStorage.getItem(CBT_PROGRESS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    const entry = parsed?.[progressKey]
    return entry && typeof entry === 'object' ? entry : null
  } catch {
    return null
  }
}

function persistCbtProgress(progressKey, snapshot) {
  try {
    let parsed = {}
    try {
      const existing = localStorage.getItem(CBT_PROGRESS_KEY)
      if (existing) parsed = JSON.parse(existing) || {}
    } catch {
      parsed = {}
    }
    parsed[progressKey] = {
      ...snapshot,
      updatedAt: Date.now(),
    }
    localStorage.setItem(CBT_PROGRESS_KEY, JSON.stringify(parsed))
  } catch {
    // Ignore quota errors for secondary objective progress cache
  }
}

function clearCbtProgress(progressKey) {
  try {
    const existing = localStorage.getItem(CBT_PROGRESS_KEY)
    if (!existing) return
    const parsed = JSON.parse(existing) || {}
    if (Object.hasOwn(parsed, progressKey)) {
      delete parsed[progressKey]
      if (Object.keys(parsed).length === 0) localStorage.removeItem(CBT_PROGRESS_KEY)
      else localStorage.setItem(CBT_PROGRESS_KEY, JSON.stringify(parsed))
    }
  } catch {
    // Ignore storage errors
  }
}

function readWritingDrafts(examId) {
  try {
    const raw = localStorage.getItem(WRITING_DRAFTS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    const entry = parsed?.[examId]
    if (!entry) return {}
    if (entry.tasks && typeof entry.tasks === 'object') return entry.tasks
    return {
      0: String(entry.task1 || ''),
      1: String(entry.task2 || ''),
    }
  } catch {
    return {}
  }
}

function persistWritingDrafts(examId, taskMap) {
  try {
    let parsed = {}
    try {
      const existing = localStorage.getItem(WRITING_DRAFTS_KEY)
      if (existing) parsed = JSON.parse(existing) || {}
    } catch {
      parsed = {}
    }
    parsed[examId] = {
      tasks: taskMap,
      task1: String(taskMap[0] || ''),
      task2: String(taskMap[1] || ''),
      updatedAt: Date.now(),
    }
    localStorage.setItem(WRITING_DRAFTS_KEY, JSON.stringify(parsed))
    return ''
  } catch {
    return '写作草稿本地自动保存失败，请及时复制备份。'
  }
}

function audioGradeLabel(part, exam) {
  const grade = String(part?.audioGrade || exam?.audioGrade || '').trim().toUpperCase()
  const hasAudio = Boolean(part?.audioUrl)
  if (!hasAudio && (exam?.isSyntheticSample || grade === 'C')) {
    return { text: 'C 级合成/样板音频 · 缺少音频', tone: 'warn' }
  }
  if (!hasAudio) {
    return { text: '缺少音频', tone: 'warn' }
  }
  if (exam?.isSyntheticSample || grade === 'C') {
    return { text: 'C 级合成/样板音频', tone: 'warn' }
  }
  if (grade === 'A' || grade === 'B') {
    return { text: `${grade} 级音频`, tone: 'ok' }
  }
  return { text: '本地音频就绪', tone: 'muted' }
}

function toAcceptedAnswersList(key) {
  if (Array.isArray(key)) {
    return key.flatMap((entry) => expandAcceptedAnswers(String(entry ?? ''))).filter(Boolean)
  }
  return expandAcceptedAnswers(String(key ?? '')).filter(Boolean)
}

function buildReplaySummary(replaysList, hasListening) {
  if (!Array.isArray(replaysList) || replaysList.length === 0) {
    return hasListening ? 0 : null
  }
  const counts = {}
  for (const entry of replaysList) {
    const secIdx = Number.isFinite(Number(entry?.section)) ? Number(entry.section) : 0
    const key = `Part ${secIdx + 1}`
    counts[key] = (counts[key] || 0) + 1
  }
  return counts
}

function evaluateObjectiveStage({
  subject,
  parts,
  answers,
  flags,
  notes,
  editHistory,
  engineState,
}) {
  const durationMs = Number(
    engineState?.durationMs || (subject === 'listening' ? 30 * 60 * 1000 : 60 * 60 * 1000)
  )
  const elapsedMs = Number(engineState?.elapsedMs || 0)
  const items = []
  let correctCount = 0
  let answeredCount = 0
  let flaggedCount = 0
  const sectionLabelPrefix = subject === 'listening' ? 'Part' : 'Passage'

  const sectionTimings = parts.map((part, pIdx) => {
    let partCorrect = 0
    for (const q of part.questions) {
      const userAnswer = String(answers[q.id] ?? '')
      const trimmed = userAnswer.trim()
      const unanswered = trimmed.length === 0
      if (!unanswered) answeredCount += 1
      const flagged = Boolean(flags[q.id])
      if (flagged) flaggedCount += 1

      const judged = judgeAnswer(
        { type: q.type, key: q.key, instruction: q.instruction },
        userAnswer
      )
      if (judged.correct) {
        correctCount += 1
        partCorrect += 1
      }

      const rawHistory = Array.isArray(editHistory[q.id]) ? editHistory[q.id] : []
      const annotatedHistory = rawHistory.map((entry) => {
        const entryVal = String(entry?.value ?? '')
        const entryCorrect = entryVal.trim()
          ? judgeAnswer({ type: q.type, key: q.key, instruction: q.instruction }, entryVal).correct
          : false
        return {
          value: entryVal,
          at: entry?.at,
          elapsedMs: Number(entry?.atElapsedMs ?? entry?.elapsedMs ?? 0),
          atElapsedMs: Number(entry?.atElapsedMs ?? entry?.elapsedMs ?? 0),
          correct: entryCorrect,
        }
      })

      const nonEmptyHistory = annotatedHistory.filter((entry) => entry.value.trim() !== '')
      const lastEntry = nonEmptyHistory.at(-1) || null
      const answeredAtElapsedMs = lastEntry ? lastEntry.elapsedMs : null
      const answeredInLast5Min = Boolean(
        !unanswered &&
          answeredAtElapsedMs !== null &&
          durationMs - answeredAtElapsedMs <= LAST_FIVE_MIN_MS
      )

      const priorHistory = nonEmptyHistory.slice(0, -1)
      const changedRightToWrong =
        !judged.correct && priorHistory.some((entry) => entry.correct === true)
      const changedWrongToRight =
        judged.correct && priorHistory.some((entry) => entry.correct === false)

      items.push({
        id: q.id,
        number: String(q.number),
        subject,
        sectionIndex: pIdx,
        type: q.type,
        prompt: q.prompt,
        userAnswer,
        acceptedAnswers: toAcceptedAnswersList(q.key),
        correct: judged.correct,
        unanswered,
        editCount: nonEmptyHistory.length,
        editHistory: annotatedHistory,
        flagged,
        changedRightToWrong,
        changedWrongToRight,
        answeredAtElapsedMs,
        answeredInLast5Min,
        errorTag: judged.errors[0] || null,
        errors: judged.errors,
        note: String(notes[q.id] ?? ''),
      })
    }

    return {
      index: pIdx,
      subject,
      label: engineState?.sectionLabels?.[pIdx] || `${sectionLabelPrefix} ${part.partNumber}`,
      elapsedMs: Number(engineState?.sectionElapsedMs?.[pIdx] ?? 0),
      correct: partCorrect,
      total: part.questions.length,
    }
  })

  const totalQuestions = items.length
  const band = safeBand(subject, correctCount, totalQuestions)

  return {
    subject,
    startedAt: engineState?.startedAt ?? null,
    durationMs,
    elapsedMs,
    sectionTimings,
    items,
    totalQuestions,
    correctCount,
    wrongCount: Math.max(0, totalQuestions - correctCount),
    unansweredCount: Math.max(0, totalQuestions - answeredCount),
    flaggedCount,
    estimatedBand: band,
    pauseCount: Number(engineState?.pauseCount || 0),
    totalPausedMs: Number(engineState?.totalPausedMs || 0),
    replays: Array.isArray(engineState?.replays) ? [...engineState.replays] : [],
    interrupted: Boolean(engineState?.interrupted),
    clockAnomaly: engineState?.clockAnomaly ?? null,
    difficultyMarks: Array.isArray(engineState?.difficultyMarks)
      ? engineState.difficultyMarks.map((m) => ({ ...m }))
      : [],
  }
}

function evaluateWritingStage({ tasks, essays, engineState }) {
  const durationMs = Number(engineState?.durationMs || 60 * 60 * 1000)
  const elapsedMs = Number(engineState?.elapsedMs || 0)

  const writingTasks = tasks.map((task, idx) => {
    const text = String(essays[idx] ?? '')
    return {
      taskNumber: task.taskNumber,
      prompt: task.prompt,
      text,
      wordCount: countWritingWords(text),
      elapsedMs: Number(engineState?.sectionElapsedMs?.[idx] ?? 0),
    }
  })

  const sectionTimings = tasks.map((task, idx) => ({
    index: idx,
    subject: 'writing',
    label: engineState?.sectionLabels?.[idx] || `Task ${task.taskNumber}`,
    elapsedMs: Number(engineState?.sectionElapsedMs?.[idx] ?? 0),
    correct: null,
    total: null,
  }))

  return {
    subject: 'writing',
    startedAt: engineState?.startedAt ?? null,
    durationMs,
    elapsedMs,
    sectionTimings,
    writingTasks,
    pauseCount: Number(engineState?.pauseCount || 0),
    totalPausedMs: Number(engineState?.totalPausedMs || 0),
    replays: [],
    interrupted: Boolean(engineState?.interrupted),
    clockAnomaly: engineState?.clockAnomaly ?? null,
    difficultyMarks: Array.isArray(engineState?.difficultyMarks)
      ? engineState.difficultyMarks.map((m) => ({ ...m }))
      : [],
  }
}

/**
 * Allows ExamReviewHub (which uses BulkReview -> useIelts) to render safely
 * both inside the full IeltsApp shell AND standalone in isolated tests/previews.
 */
function SafeReviewProvider({ children }) {
  let hasContext = true
  try {
    useIelts()
  } catch {
    hasContext = false
  }
  return hasContext ? children : <IeltsProvider>{children}</IeltsProvider>
}

function ReadingPassagePanel({ passage, partNumber, title, marks, onChangeMarks }) {
  const proseRef = useRef(null)
  const [selectionRange, setSelectionRange] = useState(null)

  const handleSelectText = useCallback(() => {
    const sel = window.getSelection?.()
    if (!sel || !sel.rangeCount || sel.isCollapsed) {
      setSelectionRange(null)
      return
    }
    const range = sel.getRangeAt(0)
    const root = proseRef.current
    if (!root || !root.contains(range.commonAncestorContainer)) {
      setSelectionRange(null)
      return
    }
    const prefix = range.cloneRange()
    prefix.selectNodeContents(root)
    prefix.setEnd(range.startContainer, range.startOffset)
    const start = prefix.toString().length
    const length = range.toString().length
    if (length > 0) {
      setSelectionRange([start, start + length])
    } else {
      setSelectionRange(null)
    }
  }, [])

  const applyHighlight = useCallback(() => {
    if (!selectionRange) return
    onChangeMarks(addHighlightRange(marks, selectionRange))
    setSelectionRange(null)
    try {
      window.getSelection?.()?.removeAllRanges?.()
    } catch {
      // ignore selection clear errors
    }
  }, [marks, onChangeMarks, selectionRange])

  const removeHighlight = useCallback(
    (startOffset) => {
      onChangeMarks(marks.filter(([s]) => s !== startOffset))
    },
    [marks, onChangeMarks]
  )

  return (
    <>
      <span className="cbt-kicker">READING PASSAGE {partNumber}</span>
      <h1 className="cbt-passage-title">{title}</h1>
      <div className="cbt-highlight-bar">
        <span>
          {selectionRange ? '已选中文本，可添加高亮' : '选中原文可高亮 · 点击高亮块取消'}
        </span>
        <div className="cbt-font-controls">
          {selectionRange && (
            <button
              type="button"
              className="cbt-highlight-btn"
              onClick={applyHighlight}
            >
              高亮选中文字
            </button>
          )}
          {marks.length > 0 && (
            <button
              type="button"
              className="cbt-btn-ghost"
              onClick={() => onChangeMarks([])}
            >
              清除高亮 ({marks.length})
            </button>
          )}
        </div>
      </div>
      <div
        ref={proseRef}
        className="cbt-prose"
        onMouseUp={handleSelectText}
        onKeyUp={handleSelectText}
      >
        {marks.map(([start, end], idx) => (
          <span key={`${start}-${end}`}>
            {passage.slice(idx ? marks[idx - 1][1] : 0, start)}
            <mark
              title="点击取消高亮"
              onClick={() => removeHighlight(start)}
            >
              {passage.slice(start, end)}
            </mark>
          </span>
        ))}
        {passage.slice(marks.at(-1)?.[1] ?? 0)}
      </div>
    </>
  )
}

function QuestionControl({ question, value, onAnswer, isStrict }) {
  if (!question.options.length) {
    return (
      <input
        type="text"
        className="cbt-gap-input"
        autoComplete="off"
        spellCheck={!isStrict}
        autoCorrect={isStrict ? 'off' : 'on'}
        autoCapitalize="off"
        maxLength={140}
        aria-label={`Answer ${question.number}`}
        placeholder="输入答案"
        value={value}
        onChange={(e) => onAnswer(e.target.value)}
      />
    )
  }

  const isMulti = question.type === 'mcq-multi'
  const selectedValues = value
    ? value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    : []
  const isInline =
    Boolean(FIXED_TYPE_OPTIONS[question.type]) || question.type === 'matching'

  return (
    <div className={`cbt-options ${isInline ? 'cbt-options--inline' : ''}`}>
      {question.options.map((optionText, idx) => {
        const optionVal = question.values[idx] ?? optionText
        const active = selectedValues.includes(optionVal)
        return (
          <label
            key={`${question.id}-${optionVal}-${idx}`}
            className="cbt-option-label"
            data-selected={active ? 'true' : 'false'}
          >
            <input
              type={isMulti ? 'checkbox' : 'radio'}
              name={question.id}
              value={optionVal}
              checked={active}
              onChange={() => {
                if (isMulti) {
                  const next = active
                    ? selectedValues.filter((item) => item !== optionVal)
                    : [...selectedValues, optionVal]
                  onAnswer(next.join(','))
                } else {
                  onAnswer(optionVal)
                }
              }}
            />
            <span>{optionText}</span>
          </label>
        )
      })}
    </div>
  )
}

function DiagramPanel({ title, svg, imageUrl, zoom, onZoomChange }) {
  const safeSvg = useMemo(() => sanitizeSvg(svg), [svg])

  return (
    <div className="cbt-diagram-card">
      <div className="cbt-diagram-toolbar">
        <strong>{title}</strong>
        <div className="cbt-zoom-controls">
          <button
            type="button"
            aria-label="缩小图表"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => onZoomChange(Math.max(MIN_ZOOM, zoom - ZOOM_STEP))}
          >
            −
          </button>
          <span className="cbt-badge cbt-badge--muted" data-testid="diagram-zoom-level">
            {zoom}%
          </span>
          <button
            type="button"
            aria-label="放大图表"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => onZoomChange(Math.min(MAX_ZOOM, zoom + ZOOM_STEP))}
          >
            +
          </button>
          <button
            type="button"
            aria-label="重置缩放"
            onClick={() => onZoomChange(MIN_ZOOM)}
          >
            重置
          </button>
        </div>
      </div>
      <div className="cbt-diagram-viewport">
        <div
          className="cbt-diagram-canvas"
          data-zoom={zoom}
          style={{ width: `${zoom}%` }}
        >
          {typeof svg === 'string' && safeSvg ? (
            <div dangerouslySetInnerHTML={{ __html: safeSvg }} />
          ) : svg ? (
            svg
          ) : imageUrl ? (
            <img src={imageUrl} alt={title} />
          ) : null}
        </div>
      </div>
    </div>
  )
}

export default function ExamWorkspace({
  exam = C14_T1_SAMPLE_EXAM,
  initialSubject = 'reading',
  continuous = false,
  mode = 'strict',
  resumeOnEnter = false,
  onFinishSnapshot,
  onExit,
  onActiveChange,
}) {
  const activeExam = exam || C14_T1_SAMPLE_EXAM
  const effectiveMode = mode === 'practice' ? 'practice' : 'strict'
  const isStrict = effectiveMode === 'strict'
  const progressKey = buildProgressKey(activeExam?.id, continuous, initialSubject, effectiveMode)
  const restoredProgressRef = useRef(undefined)
  if (restoredProgressRef.current === undefined) {
    restoredProgressRef.current = readCbtProgress(progressKey)
  }

  const stageList = useMemo(
    () => (continuous ? CONTINUOUS_STAGES : [initialSubject]),
    [continuous, initialSubject]
  )

  const [phase, setPhase] = useState('exam') // 'exam' | 'review'
  const [stageIndex, setStageIndex] = useState(() => {
    const saved = restoredProgressRef.current?.stageIndex
    return Number.isInteger(saved) && saved >= 0 && saved < (continuous ? 3 : 1) ? saved : 0
  })
  const [runNonce, setRunNonce] = useState(0)
  const [stageBanner, setStageBanner] = useState('')
  const [showSubmitDialog, setShowSubmitDialog] = useState(false)
  const [completedSnapshot, setCompletedSnapshot] = useState(null)
  const [snapshotHistory, setSnapshotHistory] = useState(() => loadExamRecords())

  const activeSubject = stageList[Math.min(stageIndex, stageList.length - 1)] || 'reading'

  const { state, dispatch, engine } = useExamSession()

  const readingParts = useMemo(() => normalizeReadingParts(activeExam), [activeExam])
  const listeningParts = useMemo(() => normalizeListeningParts(activeExam), [activeExam])
  const writingTasks = useMemo(() => normalizeWritingTasks(activeExam), [activeExam])

  const sectionCount = useMemo(() => {
    if (activeSubject === 'reading') return Math.max(1, readingParts.length)
    if (activeSubject === 'listening') return Math.max(1, listeningParts.length)
    return Math.max(1, writingTasks.length)
  }, [activeSubject, readingParts.length, listeningParts.length, writingTasks.length])

  const activeSection = Math.max(
    0,
    Math.min(sectionCount - 1, Number(state?.currentSection ?? 0))
  )

  // Shared UI preferences & per-subject state
  const [fontSize, setFontSize] = useState(16)
  const [splitRatio, setSplitRatio] = useState(50)
  const [draggingSplit, setDraggingSplit] = useState(false)
  const [currentQuestionId, setCurrentQuestionId] = useState(null)
  const [showMenuGuide, setShowMenuGuide] = useState(true)

  // Reading / Listening answers, flags, notes, highlights, edit histories (restored from localStorage on reload/resume)
  const [answersBySubject, setAnswersBySubject] = useState(() => ({
    reading: restoredProgressRef.current?.answersBySubject?.reading || {},
    listening: restoredProgressRef.current?.answersBySubject?.listening || {},
  }))
  const [flagsBySubject, setFlagsBySubject] = useState(() => ({
    reading: restoredProgressRef.current?.flagsBySubject?.reading || {},
    listening: restoredProgressRef.current?.flagsBySubject?.listening || {},
  }))
  const [notesBySubject, setNotesBySubject] = useState(() => ({
    reading: restoredProgressRef.current?.notesBySubject?.reading || {},
    listening: restoredProgressRef.current?.notesBySubject?.listening || {},
  }))
  const [editHistoryBySubject, setEditHistoryBySubject] = useState(() => ({
    reading: restoredProgressRef.current?.editHistoryBySubject?.reading || {},
    listening: restoredProgressRef.current?.editHistoryBySubject?.listening || {},
  }))
  const [marksByPassage, setMarksByPassage] = useState(
    () => restoredProgressRef.current?.marksByPassage || {}
  )

  // Listening audio & map state
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [audioTime, setAudioTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [showTranscript, setShowTranscript] = useState(false)
  const [ttsSpeaking, setTtsSpeaking] = useState(false)
  const [mapZoom, setMapZoom] = useState(MIN_ZOOM)
  const audioRef = useRef(null)
  const audioHasPlayedPartRef = useRef({})

  // Writing essays, chart zoom, draft save error, copy feedback
  const [essays, setEssays] = useState(() => readWritingDrafts(activeExam?.id || 'default'))
  const [writingSaveError, setWritingSaveError] = useState('')
  const [writingCopyStatus, setWritingCopyStatus] = useState('') // '' | 'copied' | 'failed'
  const [chartZoom, setChartZoom] = useState(MIN_ZOOM)

  // Refs for scroll/cursor preservation & split dragging
  const splitContainerRef = useRef(null)
  const readingLeftRef = useRef(null)
  const readingRightRef = useRef(null)
  const readingScrollRef = useRef({})
  const writingTextareaRef = useRef(null)
  const writingViewStateRef = useRef({})
  const completedStagesRef = useRef({})
  const finalizedSessionsRef = useRef(new Set())
  const pendingScrollQuestionRef = useRef(null)

  // Reset drafts when switching to a different exam id
  useEffect(() => {
    setEssays(readWritingDrafts(activeExam?.id || 'default'))
  }, [activeExam?.id])

  // Notify shell whether an active CBT exam is running
  useEffect(() => {
    onActiveChange?.(phase === 'exam')
  }, [phase, onActiveChange])

  useEffect(() => {
    return () => {
      onActiveChange?.(false)
      try {
        if (typeof window !== 'undefined' && window.speechSynthesis) {
          window.speechSynthesis.cancel()
        }
      } catch {
        // ignore speech synthesis teardown errors
      }
    }
  }, [onActiveChange])

  // Persist CBT Reading/Listening answers, flags, notes, highlights & stageIndex for crash/reload recovery
  const latestProgressRef = useRef(null)
  latestProgressRef.current = {
    answersBySubject,
    flagsBySubject,
    notesBySubject,
    editHistoryBySubject,
    marksByPassage,
    stageIndex,
  }

  useEffect(() => {
    if (phase !== 'exam') return
    persistCbtProgress(progressKey, latestProgressRef.current)
  }, [phase, progressKey, answersBySubject, flagsBySubject, notesBySubject, editHistoryBySubject, marksByPassage, stageIndex])

  useEffect(() => {
    if (phase !== 'exam' || typeof window === 'undefined') return undefined
    const flush = () => persistCbtProgress(progressKey, latestProgressRef.current)
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
    }
  }, [phase, progressKey])

  // Start or resume ExamSessionEngine whenever entering exam phase for a stage/run
  useEffect(() => {
    if (phase !== 'exam') return
    const targetExamId = activeExam?.id || 'ielts-exam'
    const cur = engine?.getState?.()
    const matchesExistingNative =
      runNonce === 0 &&
      cur &&
      cur.environment === 'native' &&
      cur.examId === targetExamId &&
      cur.subject === activeSubject &&
      (cur.status === 'running' || cur.status === 'paused')

    if (matchesExistingNative) {
      if (resumeOnEnter && cur.status === 'paused') {
        dispatch({ type: 'RESUME' })
      }
      return
    }

    dispatch({
      type: 'START',
      payload: {
        subject: activeSubject,
        examId: targetExamId,
        examTitle: activeExam?.title || 'IELTS 模考',
        environment: 'native',
        mode: effectiveMode,
      },
    })
  }, [phase, activeSubject, activeExam?.id, activeExam?.title, effectiveMode, runNonce, resumeOnEnter, engine, dispatch])

  // Sync current question if engine reports currentQuestion
  useEffect(() => {
    if (!state?.currentQuestion) return
    const parts =
      activeSubject === 'reading'
        ? readingParts
        : activeSubject === 'listening'
          ? listeningParts
          : []
    for (const part of parts) {
      const found = part.questions.find(
        (q) =>
          String(q.number) === String(state.currentQuestion) ||
          q.id === state.currentQuestion
      )
      if (found) {
        setCurrentQuestionId(found.id)
        break
      }
    }
  }, [state?.currentQuestion, activeSubject, readingParts, listeningParts])

  // Restore Reading scroll position on section switch (click OR menu bar SELECT_SECTION)
  useLayoutEffect(() => {
    if (phase !== 'exam' || activeSubject !== 'reading') return
    const saved = readingScrollRef.current[activeSection] || [0, 0]
    if (readingLeftRef.current) readingLeftRef.current.scrollTop = saved[0]
    if (readingRightRef.current) readingRightRef.current.scrollTop = saved[1]
    if (pendingScrollQuestionRef.current) {
      const qEl = document.getElementById(pendingScrollQuestionRef.current)
      pendingScrollQuestionRef.current = null
      qEl?.scrollIntoView?.({ block: 'start' })
    }
  }, [phase, activeSubject, activeSection])

  // Restore Writing cursor selectionStart/selectionEnd & textarea scrollTop on Task 1 <-> Task 2 switch
  useLayoutEffect(() => {
    if (phase !== 'exam' || activeSubject !== 'writing') return
    const el = writingTextareaRef.current
    if (!el) return
    const saved = writingViewStateRef.current[activeSection]
    if (!saved) {
      el.scrollTop = 0
      return
    }
    el.scrollTop = Number(saved.scrollTop || 0)
    const maxLen = el.value.length
    const start = Math.max(0, Math.min(maxLen, Number(saved.selectionStart ?? 0)))
    const end = Math.max(start, Math.min(maxLen, Number(saved.selectionEnd ?? start)))
    try {
      el.setSelectionRange(start, end)
    } catch {
      // ignore if element cannot accept selection range
    }
  }, [phase, activeSubject, activeSection])

  // Stop TTS / reset local audio UI state when switching listening parts
  useEffect(() => {
    setAudioPlaying(false)
    setAudioTime(0)
    setAudioDuration(0)
    setTtsSpeaking(false)
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel()
      }
    } catch {
      // ignore
    }
  }, [activeSubject, activeSection])

  // Keep audio element playbackRate synchronized (strict mode always 1x)
  useEffect(() => {
    const rate = isStrict ? 1 : playbackRate
    if (audioRef.current) {
      audioRef.current.playbackRate = rate
    }
  }, [isStrict, playbackRate, activeSection])

  const captureReadingScroll = useCallback((sectionIdx) => {
    readingScrollRef.current[sectionIdx] = [
      readingLeftRef.current?.scrollTop ?? 0,
      readingRightRef.current?.scrollTop ?? 0,
    ]
  }, [])

  const captureWritingView = useCallback((taskIdx) => {
    const el = writingTextareaRef.current
    if (!el) return
    writingViewStateRef.current[taskIdx] = {
      selectionStart: el.selectionStart ?? 0,
      selectionEnd: el.selectionEnd ?? 0,
      scrollTop: el.scrollTop ?? 0,
    }
  }, [])

  const switchSection = useCallback(
    (nextSection, questionId = null) => {
      const clamped = Math.max(0, Math.min(sectionCount - 1, Number(nextSection)))
      if (activeSubject === 'reading') {
        captureReadingScroll(activeSection)
      } else if (activeSubject === 'writing') {
        captureWritingView(activeSection)
      }
      if (questionId) {
        setCurrentQuestionId(questionId)
        if (clamped === activeSection) {
          document.getElementById(questionId)?.scrollIntoView?.({ block: 'start' })
        } else {
          pendingScrollQuestionRef.current = questionId
        }
      }
      if (clamped !== activeSection) {
        dispatch({ type: 'SELECT_SECTION', payload: { section: clamped } })
      }
    },
    [sectionCount, activeSubject, activeSection, captureReadingScroll, captureWritingView, dispatch]
  )

  // Split divider drag handlers
  const handleDividerMouseDown = useCallback((e) => {
    if (e.button !== 0) return
    e.preventDefault()
    setDraggingSplit(true)
    const handleMove = (moveEvent) => {
      const box = splitContainerRef.current?.getBoundingClientRect()
      if (!box || box.width <= 0) return
      const pct = ((moveEvent.clientX - box.left) / box.width) * 100
      setSplitRatio(Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, pct)))
    }
    const handleUp = () => {
      setDraggingSplit(false)
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
    }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
  }, [])

  const handleDividerKeyDown = useCallback((e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setSplitRatio((prev) => Math.max(MIN_SPLIT, prev - 3))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      setSplitRatio((prev) => Math.min(MAX_SPLIT, prev + 3))
    } else if (e.key === 'Home') {
      e.preventDefault()
      setSplitRatio(MIN_SPLIT)
    } else if (e.key === 'End') {
      e.preventDefault()
      setSplitRatio(MAX_SPLIT)
    } else if (e.key === '0' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setSplitRatio(50)
    }
  }, [])

  // Active subject state accessors
  const activeAnswers = useMemo(
    () => (activeSubject === 'listening' ? answersBySubject.listening : answersBySubject.reading),
    [activeSubject, answersBySubject]
  )
  const activeFlags = useMemo(
    () => (activeSubject === 'listening' ? flagsBySubject.listening : flagsBySubject.reading),
    [activeSubject, flagsBySubject]
  )
  const activeNotes = useMemo(
    () => (activeSubject === 'listening' ? notesBySubject.listening : notesBySubject.reading),
    [activeSubject, notesBySubject]
  )

  const handleAnswerChange = useCallback(
    (subject, question, nextValue) => {
      const valueStr = String(nextValue ?? '')
      const nowElapsedMs = Number(engine?.getState?.()?.elapsedMs ?? state?.elapsedMs ?? 0)
      const nowWall = Date.now()
      setCurrentQuestionId(question.id)
      setAnswersBySubject((prev) => ({
        ...prev,
        [subject]: { ...prev[subject], [question.id]: valueStr },
      }))
      setEditHistoryBySubject((prev) => {
        const subjectHist = prev[subject] || {}
        const qHist = subjectHist[question.id] || []
        const last = qHist.at(-1)
        if (last && last.value === valueStr) return prev
        return {
          ...prev,
          [subject]: {
            ...subjectHist,
            [question.id]: [
              ...qHist,
              { value: valueStr, at: nowWall, atElapsedMs: nowElapsedMs, elapsedMs: nowElapsedMs },
            ],
          },
        }
      })
    },
    [engine, state?.elapsedMs]
  )

  const handleToggleFlag = useCallback(
    (subject, question, sectionIdx) => {
      const nextFlagged = !flagsBySubject[subject]?.[question.id]
      setFlagsBySubject((prev) => ({
        ...prev,
        [subject]: { ...prev[subject], [question.id]: nextFlagged },
      }))
      if (nextFlagged) {
        dispatch({
          type: 'MARK_DIFFICULTY',
          payload: {
            section: sectionIdx,
            question: question.number,
            note: notesBySubject[subject]?.[question.id] || '',
          },
        })
      }
    },
    [dispatch, flagsBySubject, notesBySubject]
  )

  const handleNoteChange = useCallback((subject, questionId, text) => {
    setNotesBySubject((prev) => ({
      ...prev,
      [subject]: { ...prev[subject], [questionId]: text },
    }))
  }, [])

  // Writing handlers
  const handleEssayChange = useCallback(
    (taskIdx, nextValue, textareaEl) => {
      if (textareaEl) {
        writingViewStateRef.current[taskIdx] = {
          selectionStart: textareaEl.selectionStart ?? nextValue.length,
          selectionEnd: textareaEl.selectionEnd ?? nextValue.length,
          scrollTop: textareaEl.scrollTop ?? 0,
        }
      }
      setEssays((prev) => {
        const updated = { ...prev, [taskIdx]: nextValue }
        const err = persistWritingDrafts(activeExam?.id || 'default', updated)
        setWritingSaveError(err)
        return updated
      })
    },
    [activeExam?.id]
  )

  const handleCopyWriting = useCallback(async () => {
    const blocks = writingTasks.map((task, idx) => {
      const text = String(essays[idx] ?? '').trim()
      const wc = countWritingWords(text)
      return [
        `=== ${task.title} (建议 ≥ ${task.minWords} 词，当前 ${wc} 词) ===`,
        `题目：\n${task.prompt}`,
        `作文：\n${text || '（未作答）'}`,
      ].join('\n\n')
    })
    const fullText = `${activeExam?.title || 'IELTS Writing'}\n\n${blocks.join('\n\n')}`

    try {
      const nativeBank = typeof window !== 'undefined' ? window.webkit?.messageHandlers?.bank : null
      if (nativeBank && typeof nativeBank.postMessage === 'function') {
        await nativeBank.postMessage({ op: 'copyTitle', text: fullText })
        setWritingCopyStatus('copied')
        return
      }
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullText)
        setWritingCopyStatus('copied')
        return
      }
      if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
        const temp = document.createElement('textarea')
        temp.value = fullText
        temp.setAttribute('readonly', '')
        temp.style.position = 'fixed'
        temp.style.opacity = '0'
        document.body.appendChild(temp)
        temp.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(temp)
        if (ok) {
          setWritingCopyStatus('copied')
          return
        }
      }
      setWritingCopyStatus('failed')
    } catch {
      setWritingCopyStatus('failed')
    }
  }, [writingTasks, essays, activeExam?.title])

  // Listening audio handlers
  const currentListeningPart = listeningParts[activeSection] || null

  // Bidirectional sync: pausing/finishing/expiring exam timer (via CBT bar OR macOS menu bar)
  // immediately pauses active Listening <audio> and cancels practice TTS.
  useEffect(() => {
    if (phase !== 'exam' || activeSubject !== 'listening') return
    if (state?.status !== 'paused' && state?.status !== 'finished' && state?.status !== 'expired') {
      return
    }
    const el = audioRef.current
    if (el && !el.paused) {
      try {
        el.pause?.()
      } catch {
        // ignore audio pause errors in jsdom
      }
    }
    setAudioPlaying(false)
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel()
      }
    } catch {
      // ignore speech synthesis cancel errors
    }
    setTtsSpeaking(false)
  }, [phase, activeSubject, state?.status])

  const handleAudioPlayPause = useCallback(() => {
    const el = audioRef.current
    if (!el) return
    if (el.paused) {
      if (audioHasPlayedPartRef.current[activeSection] && el.currentTime === 0) {
        dispatch({ type: 'RECORD_REPLAY', payload: { section: activeSection } })
      }
      audioHasPlayedPartRef.current[activeSection] = true
      const curStatus = engine?.getState?.()?.status || state?.status
      if (curStatus === 'paused') {
        dispatch({ type: 'RESUME' })
      }
      const playPromise = el.play?.()
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {})
      }
      setAudioPlaying(true)
    } else {
      el.pause?.()
      setAudioPlaying(false)
      if (isStrict) {
        dispatch({ type: 'PAUSE' })
      }
    }
  }, [activeSection, dispatch, engine, isStrict, state?.status])

  const handleAudioReplay = useCallback(() => {
    dispatch({ type: 'RECORD_REPLAY', payload: { section: activeSection } })
    const curStatus = engine?.getState?.()?.status || state?.status
    if (curStatus === 'paused') {
      dispatch({ type: 'RESUME' })
    }
    const el = audioRef.current
    if (el) {
      try {
        el.currentTime = 0
        const playPromise = el.play?.()
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {})
        }
        setAudioPlaying(true)
      } catch {
        // ignore audio seek issues in jsdom
      }
    }
  }, [activeSection, dispatch, engine, state?.status])

  const handlePracticeTtsToggle = useCallback(() => {
    if (isStrict || !currentListeningPart) return
    try {
      if (
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        typeof window.SpeechSynthesisUtterance !== 'function'
      ) {
        return
      }
      if (ttsSpeaking) {
        window.speechSynthesis.cancel()
        setTtsSpeaking(false)
        return
      }
      const text = currentListeningPart.transcript || currentListeningPart.title
      if (!text) return
      window.speechSynthesis.cancel()
      const utterance = new window.SpeechSynthesisUtterance(text)
      utterance.lang = 'en-GB'
      utterance.rate = playbackRate
      utterance.onend = () => setTtsSpeaking(false)
      utterance.onerror = () => setTtsSpeaking(false)
      setTtsSpeaking(true)
      window.speechSynthesis.speak(utterance)
    } catch {
      setTtsSpeaking(false)
    }
  }, [isStrict, currentListeningPart, ttsSpeaking, playbackRate])

  // Stage completion & immutable snapshot creation
  const finalizeCurrentStage = useCallback(
    (sourceEngineState) => {
      const latestState = sourceEngineState || engine?.getState?.() || state || {}
      const sessionKey = `${runNonce}:${activeSubject}:${latestState.sessionId || 'local'}`
      if (finalizedSessionsRef.current.has(sessionKey)) return
      finalizedSessionsRef.current.add(sessionKey)

      setShowSubmitDialog(false)

      let stageResult
      if (activeSubject === 'reading') {
        stageResult = evaluateObjectiveStage({
          subject: 'reading',
          parts: readingParts,
          answers: answersBySubject.reading,
          flags: flagsBySubject.reading,
          notes: notesBySubject.reading,
          editHistory: editHistoryBySubject.reading,
          engineState: latestState,
        })
      } else if (activeSubject === 'listening') {
        stageResult = evaluateObjectiveStage({
          subject: 'listening',
          parts: listeningParts,
          answers: answersBySubject.listening,
          flags: flagsBySubject.listening,
          notes: notesBySubject.listening,
          editHistory: editHistoryBySubject.listening,
          engineState: latestState,
        })
      } else {
        stageResult = evaluateWritingStage({
          tasks: writingTasks,
          essays,
          engineState: latestState,
        })
      }

      completedStagesRef.current = {
        ...completedStagesRef.current,
        [activeSubject]: stageResult,
      }

      // Continuous L -> R -> W: advance sequentially until Writing completes
      if (continuous && stageIndex + 1 < stageList.length) {
        const nextIdx = stageIndex + 1
        const nextSubject = stageList[nextIdx]
        setStageBanner(
          `${SUBJECT_LABELS[activeSubject]}已交卷，已自动进入${SUBJECT_LABELS[nextSubject]}`
        )
        setCurrentQuestionId(null)
        setStageIndex(nextIdx)
        return
      }

      // Aggregate all completed stages into one unified immutable snapshot
      const stages = completedStagesRef.current
      const orderedStages = stageList.map((key) => stages[key]).filter(Boolean)
      const finishedAt = Date.now()
      const validStartedAts = orderedStages
        .map((s) => s.startedAt)
        .filter((v) => typeof v === 'number' && Number.isFinite(v))
      const startedAt = validStartedAts.length > 0 ? Math.min(...validStartedAts) : finishedAt

      const durationMs = orderedStages.reduce((sum, s) => sum + Number(s.durationMs || 0), 0)
      const totalElapsedMs = orderedStages.reduce((sum, s) => sum + Number(s.elapsedMs || 0), 0)
      const pauseCount = orderedStages.reduce((sum, s) => sum + Number(s.pauseCount || 0), 0)
      const totalPausedMs = orderedStages.reduce((sum, s) => sum + Number(s.totalPausedMs || 0), 0)
      const interrupted = orderedStages.some((s) => Boolean(s.interrupted))
      const allReplays = orderedStages.flatMap((s) => (Array.isArray(s.replays) ? s.replays : []))
      const allDifficultyMarks = orderedStages.flatMap((s) =>
        Array.isArray(s.difficultyMarks) ? s.difficultyMarks : []
      )
      const allSectionTimings = orderedStages.flatMap((s) =>
        Array.isArray(s.sectionTimings) ? s.sectionTimings : []
      )
      const allItems = orderedStages.flatMap((s) => (Array.isArray(s.items) ? s.items : []))
      const allWritingTasks = stages.writing?.writingTasks || []
      const hasListening = Boolean(stages.listening)

      const snapshotInput = {
        examId: activeExam?.id || 'ielts-exam',
        source: activeExam?.source || activeExam?.subtitle || activeExam?.title || 'IELTS 模考',
        tier: activeExam?.tier || (activeExam?.isSyntheticSample ? 'sample' : 'sample'),
        qualityStatus:
          activeExam?.qualityStatus || (activeExam?.isSyntheticSample ? 'sample' : 'unverified'),
        version: activeExam?.version || null,
        setCode: activeExam?.setCode || activeExam?.id || null,
        title: activeExam?.title || 'IELTS 模考',
        subject: continuous ? 'full' : activeSubject,
        environment: 'native',
        mode: effectiveMode,
        createdAt: finishedAt,
        startedAt,
        finishedAt,
        durationMs,
        totalElapsedMs,
        sectionTimings: allSectionTimings,
        items: allItems,
        writingTasks: allWritingTasks,
        difficultyMarks: allDifficultyMarks,
        pauseCount,
        totalPausedMs,
        replays: buildReplaySummary(allReplays, hasListening),
        interrupted,
        reflection: '',
      }

      const created = createExamSnapshot(snapshotInput)
      const saveResult = saveExamSnapshot(created)
      const finalSnapshot = saveResult?.record || created
      const refreshedHistory = loadExamRecords()
      const mergedHistory = refreshedHistory.some(
        (entry) => entry?.attemptId === finalSnapshot.attemptId
      )
        ? refreshedHistory
        : [finalSnapshot, ...refreshedHistory]

      clearCbtProgress(progressKey)
      setCompletedSnapshot(finalSnapshot)
      setSnapshotHistory(mergedHistory)
      setPhase('review')
      onFinishSnapshot?.(finalSnapshot)
    },
    [
      engine,
      state,
      runNonce,
      activeSubject,
      readingParts,
      listeningParts,
      writingTasks,
      answersBySubject,
      flagsBySubject,
      notesBySubject,
      editHistoryBySubject,
      essays,
      continuous,
      stageIndex,
      stageList,
      activeExam,
      effectiveMode,
      progressKey,
      onFinishSnapshot,
    ]
  )

  // Auto-finalize when ExamSessionEngine transitions to finished or expired
  useEffect(() => {
    if (phase !== 'exam') return
    if (state?.status !== 'finished' && state?.status !== 'expired') return
    if (state?.subject && state.subject !== activeSubject) return
    finalizeCurrentStage(state)
  }, [phase, state, activeSubject, finalizeCurrentStage])

  const handleConfirmSubmit = useCallback(() => {
    dispatch({ type: 'FINISH' })
    const latest = engine?.getState?.() || { ...state, status: 'finished' }
    finalizeCurrentStage(latest)
  }, [dispatch, engine, state, finalizeCurrentStage])

  const handleUpdateReflection = useCallback((attemptId, reflection) => {
    const res = updateSnapshotReflection(attemptId, reflection)
    const updatedRecord = res?.record || null
    setCompletedSnapshot((prev) => {
      if (!prev) return prev
      if (updatedRecord) return updatedRecord
      return createExamSnapshot({ ...prev, reflection: String(reflection ?? '') })
    })
    setSnapshotHistory((prev) =>
      prev.map((item) => {
        if (!item || item.attemptId !== attemptId) return item
        return updatedRecord || createExamSnapshot({ ...item, reflection: String(reflection ?? '') })
      })
    )
  }, [])

  const handleImportReview = useCallback((attemptId, importMeta) => {
    const res = attachImportedReview(attemptId, importMeta)
    if (!res?.record) return
    setCompletedSnapshot((prev) =>
      prev?.attemptId === attemptId ? res.record : prev
    )
    setSnapshotHistory((prev) =>
      prev.map((item) => (item?.attemptId === attemptId ? res.record : item))
    )
  }, [])

  const handleRetake = useCallback(() => {
    clearCbtProgress(progressKey)
    completedStagesRef.current = {}
    finalizedSessionsRef.current = new Set()
    readingScrollRef.current = {}
    writingViewStateRef.current = {}
    audioHasPlayedPartRef.current = {}
    setAnswersBySubject({ reading: {}, listening: {} })
    setFlagsBySubject({ reading: {}, listening: {} })
    setNotesBySubject({ reading: {}, listening: {} })
    setEditHistoryBySubject({ reading: {}, listening: {} })
    setMarksByPassage({})
    setStageBanner('')
    setCurrentQuestionId(null)
    setCompletedSnapshot(null)
    setStageIndex(0)
    setPhase('exam')
    setRunNonce((n) => n + 1)
    dispatch({ type: 'RESET' })
  }, [dispatch, progressKey])

  const handleBackFromReview = useCallback(() => {
    onActiveChange?.(false)
    if (typeof onExit === 'function') {
      onExit()
    } else {
      handleRetake()
    }
  }, [onActiveChange, onExit, handleRetake])

  // Render ExamReviewHub immediately after final submit
  if (phase === 'review' && completedSnapshot) {
    return (
      <div className="cbt-review-shell" data-testid="exam-review-shell">
        <SafeReviewProvider>
          <ExamReviewHub
            snapshot={completedSnapshot}
            history={snapshotHistory}
            onUpdateReflection={handleUpdateReflection}
            onImportReview={handleImportReview}
            onRetake={handleRetake}
            onBack={handleBackFromReview}
          />
        </SafeReviewProvider>
      </div>
    )
  }

  // Active exam calculations
  const activeObjectiveParts =
    activeSubject === 'reading'
      ? readingParts
      : activeSubject === 'listening'
        ? listeningParts
        : []
  const totalObjectiveQuestions = activeObjectiveParts.reduce(
    (sum, p) => sum + p.questions.length,
    0
  )
  const answeredObjectiveCount = activeObjectiveParts.reduce(
    (sum, p) =>
      sum + p.questions.filter((q) => String(activeAnswers[q.id] || '').trim()).length,
    0
  )
  const flaggedObjectiveCount = activeObjectiveParts.reduce(
    (sum, p) => sum + p.questions.filter((q) => Boolean(activeFlags[q.id])).length,
    0
  )
  const unansweredObjectiveCount = Math.max(0, totalObjectiveQuestions - answeredObjectiveCount)

  const remainingMs = Number(state?.remainingMs ?? state?.durationMs ?? 0)
  const isLate = remainingMs <= LAST_FIVE_MIN_MS
  const isPaused = state?.status === 'paused'
  const floatingTimerEnabled = Boolean(state?.floatingTimerEnabled)

  const activeReadingPassage = readingParts[activeSection] || null
  const activeWritingTask = writingTasks[activeSection] || null
  const activeWritingText = String(essays[activeSection] ?? '')
  const activeWritingWordCount = countWritingWords(activeWritingText)
  const writingUnansweredTasks = writingTasks.filter(
    (_, idx) => countWritingWords(essays[idx]) === 0
  ).length

  const currentAudioBadge =
    activeSubject === 'listening' ? audioGradeLabel(currentListeningPart, activeExam) : null

  const renderQuestionList = (subject, questions, sectionIdx) => (
    <div className="cbt-question-list">
      {questions.map((q, idx) => {
        const prev = questions[idx - 1]
        const showGroupHeader =
          !prev || prev.type !== q.type || prev.instruction !== q.instruction
        const answerValue = String(activeAnswers[q.id] ?? '')
        const isFlagged = Boolean(activeFlags[q.id])
        const noteText = String(activeNotes[q.id] ?? '')

        return (
          <div key={q.id}>
            {showGroupHeader && (
              <h3 className="cbt-question-group-header">
                {q.instruction || DEFAULT_INSTRUCTIONS[q.type] || DEFAULT_INSTRUCTIONS.gap}
              </h3>
            )}
            <div
              id={q.id}
              className="cbt-question-card"
              data-current={currentQuestionId === q.id ? 'true' : 'false'}
              onClick={() => setCurrentQuestionId(q.id)}
            >
              <div className="cbt-question-stem">
                <b className="cbt-q-num">{q.number}</b>
                <span className="cbt-q-prompt">{q.prompt}</span>
                <button
                  type="button"
                  className="cbt-flag-btn"
                  aria-label={`标记第 ${q.number} 题`}
                  aria-pressed={isFlagged}
                  title={isFlagged ? '取消标记' : '标记此题'}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleToggleFlag(subject, q, sectionIdx)
                  }}
                >
                  {isFlagged ? '★' : '☆'}
                </button>
              </div>

              <QuestionControl
                question={q}
                value={answerValue}
                isStrict={isStrict}
                onAnswer={(val) => handleAnswerChange(subject, q, val)}
              />

              <div className="cbt-q-actions">
                <details className="cbt-note-drawer">
                  <summary>{noteText ? '查看笔记' : '笔记'}</summary>
                  <textarea
                    aria-label={`第 ${q.number} 题笔记`}
                    maxLength={1500}
                    placeholder="记录定位线索或排除思路…"
                    value={noteText}
                    onChange={(e) => handleNoteChange(subject, q.id, e.target.value)}
                  />
                </details>
                {answerValue && (
                  <button
                    type="button"
                    className="cbt-btn-ghost"
                    onClick={() => handleAnswerChange(subject, q, '')}
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )

  return (
    <section
      className="cbt-workspace"
      data-exam-active="true"
      data-subject={activeSubject}
      data-mode={effectiveMode}
      style={{ '--cbt-font-size': `${fontSize}px`, '--split-left': `${splitRatio}%` }}
      aria-label={`IELTS ${SUBJECT_LABELS[activeSubject]}机考界面`}
    >
      {/* Top Bar */}
      <header className="cbt-header">
        <div className="cbt-brand-group">
          <span className="cbt-brand-title">
            IELTS Lab · {SUBJECT_LABELS[activeSubject]}
          </span>
          <span className="cbt-badge">{SUBJECT_EN_LABELS[activeSubject]}</span>
          <span className={`cbt-badge ${isStrict ? 'cbt-badge--muted' : 'cbt-badge--ok'}`}>
            {isStrict ? '严格考试模式' : '练习模式'}
          </span>
          {activeExam?.title && (
            <span className="cbt-exam-title" title={activeExam.title}>
              {activeExam.title}
            </span>
          )}
          {continuous && (
            <div className="cbt-stage-pill" aria-label="连考阶段进度">
              {stageList.map((stage, idx) => {
                const stageState =
                  idx < stageIndex ? 'done' : idx === stageIndex ? 'active' : 'pending'
                return (
                  <span key={stage} className="cbt-stage-item" data-stage-state={stageState}>
                    {SUBJECT_LABELS[stage]}
                    {stageState === 'done' ? ' ✓' : ''}
                    {idx < stageList.length - 1 && (
                      <span className="cbt-stage-arrow" aria-hidden="true">
                        {' → '}
                      </span>
                    )}
                  </span>
                )
              })}
            </div>
          )}
        </div>

        <div className="cbt-timer-cluster">
          <time
            className={`cbt-timer ${isLate ? 'cbt-timer--late' : ''} ${isPaused ? 'cbt-timer--paused' : ''}`}
            data-testid="exam-timer"
            aria-label="剩余时间"
          >
            {formatClock(remainingMs)}
          </time>
          {state?.interrupted && (
            <span className="cbt-badge cbt-badge--warn" data-testid="interrupted-badge">
              已记录中断
            </span>
          )}
          <button
            type="button"
            className="cbt-btn-ghost"
            onClick={() => dispatch({ type: isPaused ? 'RESUME' : 'PAUSE' })}
          >
            {isPaused ? '继续计时' : '暂停'}
          </button>
        </div>

        <div className="cbt-header-actions">
          <div className="cbt-font-controls" role="group" aria-label="字号调整">
            <button
              type="button"
              aria-label="缩小字号"
              disabled={fontSize <= MIN_FONT_SIZE}
              onClick={() => setFontSize((prev) => Math.max(MIN_FONT_SIZE, prev - 1))}
            >
              A−
            </button>
            <button
              type="button"
              aria-label="放大字号"
              disabled={fontSize >= MAX_FONT_SIZE}
              onClick={() => setFontSize((prev) => Math.min(MAX_FONT_SIZE, prev + 1))}
            >
              A+
            </button>
          </div>

          <label className="cbt-toggle-label">
            <input
              type="checkbox"
              checked={floatingTimerEnabled}
              onChange={(e) =>
                dispatch({
                  type: 'SET_FLOATING_TIMER',
                  payload: { enabled: e.target.checked },
                })
              }
            />
            <span>紧凑悬浮倒计时</span>
          </label>

          {onExit && (
            <button
              type="button"
              className="cbt-btn-ghost"
              onClick={() => {
                if (engine?.getState?.()?.status === 'running') {
                  dispatch({ type: 'PAUSE' })
                }
                persistCbtProgress(progressKey, latestProgressRef.current)
                onActiveChange?.(false)
                onExit()
              }}
            >
              暂停并退出
            </button>
          )}

          <button
            type="button"
            className="cbt-btn-primary"
            onClick={() => setShowSubmitDialog(true)}
          >
            交卷
          </button>
        </div>
      </header>

      {/* Notice & Engine Alert Strip */}
      <div className="cbt-notices">
        {showMenuGuide && (
          <div className="cbt-notice-row">
            <span>
              macOS 全屏提示：顶部菜单栏可直接切换篇次、暂停计时或结束交卷；专注期间已隐藏侧边导航。
            </span>
            <button
              type="button"
              className="cbt-btn-ghost"
              onClick={() => setShowMenuGuide(false)}
            >
              隐藏提示
            </button>
          </div>
        )}

        {stageBanner && (
          <div className="cbt-stage-banner" role="status">
            {stageBanner}
          </div>
        )}

        {state?.persistError && (
          <div className="cbt-alert" role="alert" data-testid="persist-error-alert">
            <span>
              会话保存异常：
              {typeof state.persistError === 'string'
                ? state.persistError
                : '本地存储受限，请勿刷新或关闭窗口。'}
            </span>
          </div>
        )}

        {state?.clockAnomaly && (
          <div className="cbt-alert" role="alert" data-testid="clock-anomaly-alert">
            <span>
              检测到系统时钟异常（休眠、切后台或时间跳变）：
              {typeof state.clockAnomaly === 'string'
                ? state.clockAnomaly
                : '已按引擎校正计时并记录状态。'}
            </span>
          </div>
        )}

        {writingSaveError && activeSubject === 'writing' && (
          <div className="cbt-alert" role="alert">
            <span>{writingSaveError}</span>
          </div>
        )}
      </div>

      {/* Main CBT Stage Body */}
      <main className="cbt-main">
        {/* READING CBT */}
        {activeSubject === 'reading' && activeReadingPassage && (
          <div
            ref={splitContainerRef}
            className="cbt-split"
            data-dragging={draggingSplit ? 'true' : 'false'}
          >
            <article
              ref={readingLeftRef}
              className="cbt-pane cbt-passage-pane"
              data-testid="reading-passage-pane"
              onScroll={() => captureReadingScroll(activeSection)}
            >
              <ReadingPassagePanel
                key={activeSection}
                partNumber={activeReadingPassage.partNumber}
                title={activeReadingPassage.title}
                passage={activeReadingPassage.passage}
                marks={marksByPassage[activeSection] || []}
                onChangeMarks={(nextMarks) =>
                  setMarksByPassage((prev) => ({ ...prev, [activeSection]: nextMarks }))
                }
              />
            </article>

            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整阅读分栏比例"
              aria-valuemin={MIN_SPLIT}
              aria-valuemax={MAX_SPLIT}
              aria-valuenow={Math.round(splitRatio)}
              tabIndex={0}
              className="cbt-divider"
              onMouseDown={handleDividerMouseDown}
              onKeyDown={handleDividerKeyDown}
              onDoubleClick={() => setSplitRatio(50)}
            />

            <aside
              ref={readingRightRef}
              className="cbt-pane cbt-questions-pane"
              data-testid="reading-questions-pane"
              onScroll={() => captureReadingScroll(activeSection)}
            >
              {renderQuestionList('reading', activeReadingPassage.questions, activeSection)}
            </aside>
          </div>
        )}

        {/* LISTENING CBT */}
        {activeSubject === 'listening' && currentListeningPart && (
          <div className="cbt-listening-wrap">
            <div className="cbt-audio-bar" data-testid="listening-audio-bar">
              <div className="cbt-audio-controls">
                <strong>
                  Part {currentListeningPart.partNumber} · {currentListeningPart.title}
                </strong>
                {currentAudioBadge && (
                  <span
                    className={`cbt-badge cbt-badge--${currentAudioBadge.tone}`}
                    data-testid="audio-grade-badge"
                  >
                    {currentAudioBadge.text}
                  </span>
                )}

                {currentListeningPart.audioUrl ? (
                  <>
                    <audio
                      ref={audioRef}
                      src={currentListeningPart.audioUrl}
                      preload="metadata"
                      onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime || 0)}
                      onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
                      onEnded={() => setAudioPlaying(false)}
                    />
                    <button type="button" onClick={handleAudioPlayPause}>
                      {audioPlaying ? '暂停音频' : '播放音频'}
                    </button>
                    <input
                      type="range"
                      className="cbt-audio-progress"
                      aria-label="音频进度"
                      min={0}
                      max={Math.max(1, Math.round(audioDuration))}
                      value={Math.min(
                        Math.round(audioTime),
                        Math.max(1, Math.round(audioDuration))
                      )}
                      disabled={isStrict}
                      onChange={(e) => {
                        if (isStrict || !audioRef.current) return
                        const nextTime = Number(e.target.value)
                        if (nextTime < audioRef.current.currentTime) {
                          dispatch({
                            type: 'RECORD_REPLAY',
                            payload: { section: activeSection },
                          })
                        }
                        audioRef.current.currentTime = nextTime
                        setAudioTime(nextTime)
                      }}
                    />
                    <span className="cbt-audio-time">
                      {formatClock(audioTime * 1000)} / {formatClock(audioDuration * 1000)}
                    </span>
                  </>
                ) : (
                  !isStrict && (
                    <button type="button" onClick={handlePracticeTtsToggle}>
                      {ttsSpeaking ? '停止语音试听' : '浏览器 TTS 试听'}
                    </button>
                  )
                )}
              </div>

              <div className="cbt-audio-controls">
                {isStrict ? (
                  <>
                    <button type="button" onClick={handleAudioReplay}>
                      重播（将记中断）
                    </button>
                    <span className="cbt-badge cbt-badge--muted">
                      严考模式 · 交卷前隐藏原文与答案
                    </span>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={handleAudioReplay}>
                      重播本段
                    </button>
                    <div className="cbt-speed-group" role="group" aria-label="播放倍速">
                      {SPEED_OPTIONS.map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          className="cbt-speed-btn"
                          aria-pressed={playbackRate === rate}
                          onClick={() => setPlaybackRate(rate)}
                        >
                          {rate}×
                        </button>
                      ))}
                    </div>
                    {currentListeningPart.transcript && (
                      <button
                        type="button"
                        aria-pressed={showTranscript}
                        onClick={() => setShowTranscript((prev) => !prev)}
                      >
                        {showTranscript ? '隐藏听力原文' : '显示听力原文'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="cbt-listening-body">
              {currentListeningPart.mapSvg || currentListeningPart.imageUrl ? (
                <div
                  ref={splitContainerRef}
                  className="cbt-split"
                  data-dragging={draggingSplit ? 'true' : 'false'}
                >
                  <div className="cbt-pane cbt-left-pane">
                    <DiagramPanel
                      title={`Part ${currentListeningPart.partNumber} 地图 / 图表`}
                      svg={currentListeningPart.mapSvg}
                      imageUrl={currentListeningPart.imageUrl}
                      zoom={mapZoom}
                      onZoomChange={setMapZoom}
                    />
                  </div>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="调整图表与题目分栏比例"
                    aria-valuemin={MIN_SPLIT}
                    aria-valuemax={MAX_SPLIT}
                    aria-valuenow={Math.round(splitRatio)}
                    tabIndex={0}
                    className="cbt-divider"
                    onMouseDown={handleDividerMouseDown}
                    onKeyDown={handleDividerKeyDown}
                    onDoubleClick={() => setSplitRatio(50)}
                  />
                  <div className="cbt-pane cbt-right-pane">
                    {!isStrict && showTranscript && currentListeningPart.transcript && (
                      <section className="cbt-transcript-box" data-testid="listening-transcript">
                        <h3>Part {currentListeningPart.partNumber} 听力原文（练习模式）</h3>
                        <div className="cbt-transcript-text">
                          {currentListeningPart.transcript}
                        </div>
                      </section>
                    )}
                    {renderQuestionList('listening', currentListeningPart.questions, activeSection)}
                  </div>
                </div>
              ) : (
                <div className="cbt-listening-single">
                  <div className="cbt-listening-single-inner">
                    {!isStrict && showTranscript && currentListeningPart.transcript && (
                      <section className="cbt-transcript-box" data-testid="listening-transcript">
                        <h3>Part {currentListeningPart.partNumber} 听力原文（练习模式）</h3>
                        <div className="cbt-transcript-text">
                          {currentListeningPart.transcript}
                        </div>
                      </section>
                    )}
                    {renderQuestionList('listening', currentListeningPart.questions, activeSection)}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* WRITING CBT */}
        {activeSubject === 'writing' && activeWritingTask && (
          <div
            ref={splitContainerRef}
            className="cbt-split"
            data-dragging={draggingSplit ? 'true' : 'false'}
          >
            <article className="cbt-pane cbt-left-pane">
              <span className="cbt-kicker">WRITING TASK {activeWritingTask.taskNumber}</span>
              <h1 className="cbt-passage-title">{activeWritingTask.title}</h1>
              <span className="cbt-badge cbt-badge--muted">
                建议不少于 {activeWritingTask.minWords} 词 · 共用 60 分钟总计时
              </span>
              <div className="cbt-writing-prompt-text">{activeWritingTask.prompt}</div>
              {(activeWritingTask.chartSvg || activeWritingTask.imageUrl) && (
                <DiagramPanel
                  title={`Task ${activeWritingTask.taskNumber} 图表`}
                  svg={activeWritingTask.chartSvg}
                  imageUrl={activeWritingTask.imageUrl}
                  zoom={chartZoom}
                  onZoomChange={setChartZoom}
                />
              )}
            </article>

            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整题干与写作区分栏比例"
              aria-valuemin={MIN_SPLIT}
              aria-valuemax={MAX_SPLIT}
              aria-valuenow={Math.round(splitRatio)}
              tabIndex={0}
              className="cbt-divider"
              onMouseDown={handleDividerMouseDown}
              onKeyDown={handleDividerKeyDown}
              onDoubleClick={() => setSplitRatio(50)}
            />

            <div className="cbt-pane cbt-right-pane">
              <div className="cbt-writing-editor-pane">
                <div className="cbt-writing-meta">
                  <span
                    className="cbt-word-count"
                    data-testid="writing-word-count"
                    data-met={
                      activeWritingWordCount >= activeWritingTask.minWords ? 'true' : 'false'
                    }
                  >
                    当前字数：{activeWritingWordCount} / {activeWritingTask.minWords} 词
                  </span>
                  <div className="cbt-header-actions">
                    <span className="cbt-badge cbt-badge--muted">
                      {isStrict ? '拼写检查已关闭' : '草稿已自动保存'}
                    </span>
                    <button type="button" onClick={handleCopyWriting}>
                      复制题目和完整作文
                    </button>
                    {writingCopyStatus === 'copied' && (
                      <span className="cbt-badge cbt-badge--ok" role="status">
                        已复制
                      </span>
                    )}
                    {writingCopyStatus === 'failed' && (
                      <span className="cbt-badge cbt-badge--warn" role="alert">
                        复制失败
                      </span>
                    )}
                  </div>
                </div>

                <textarea
                  ref={writingTextareaRef}
                  className="cbt-writing-textarea"
                  aria-label={`Writing Task ${activeWritingTask.taskNumber} 作文输入区`}
                  placeholder={`在此输入 Task ${activeWritingTask.taskNumber} 作文内容…`}
                  spellCheck={!isStrict}
                  autoCorrect={isStrict ? 'off' : 'on'}
                  autoCapitalize={isStrict ? 'off' : 'sentences'}
                  autoComplete="off"
                  value={activeWritingText}
                  onChange={(e) => handleEssayChange(activeSection, e.target.value, e.target)}
                  onScroll={() => captureWritingView(activeSection)}
                  onSelect={() => captureWritingView(activeSection)}
                  onKeyUp={() => captureWritingView(activeSection)}
                  onClick={() => captureWritingView(activeSection)}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Navigation Bar */}
      <footer className="cbt-footer">
        {activeSubject === 'writing' ? (
          <>
            <div className="cbt-footer-summary">
              <span>
                Task 1：{countWritingWords(essays[0])} 词 · Task 2：{countWritingWords(essays[1])} 词
              </span>
              <span>切换任务自动保留光标位置与滚动位置 · 共享 60 分钟计时器</span>
            </div>
            <nav className="cbt-nav-strip" aria-label="写作任务切换">
              {writingTasks.map((task, idx) => (
                <div
                  key={task.taskNumber}
                  className="cbt-nav-section"
                  data-active={idx === activeSection ? 'true' : 'false'}
                >
                  <button
                    type="button"
                    className="cbt-section-tab"
                    aria-current={idx === activeSection ? 'true' : undefined}
                    onClick={() => switchSection(idx)}
                  >
                    Task {task.taskNumber} · {countWritingWords(essays[idx])} / {task.minWords} 词
                  </button>
                </div>
              ))}
            </nav>
          </>
        ) : (
          <>
            <div className="cbt-footer-summary">
              <span>
                已答 {answeredObjectiveCount} / {totalObjectiveQuestions} · ★ 已标记{' '}
                {flaggedObjectiveCount}
              </span>
              <span>切换篇次自动保留作答进度与滚动位置</span>
            </div>
            <nav
              className="cbt-nav-strip"
              aria-label={activeSubject === 'reading' ? '阅读题号导航' : '听力题号导航'}
            >
              {activeObjectiveParts.map((part, pIdx) => {
                const partAnswered = part.questions.filter((q) =>
                  String(activeAnswers[q.id] || '').trim()
                ).length
                const sectionPrefix = activeSubject === 'reading' ? 'Passage' : 'Part'
                return (
                  <div
                    key={part.partNumber}
                    className="cbt-nav-section"
                    data-active={pIdx === activeSection ? 'true' : 'false'}
                  >
                    <button
                      type="button"
                      className="cbt-section-tab"
                      aria-current={pIdx === activeSection ? 'true' : undefined}
                      onClick={() => switchSection(pIdx)}
                    >
                      {sectionPrefix} {part.partNumber} ({partAnswered}/{part.questions.length})
                    </button>
                    <div className="cbt-qnav-grid">
                      {part.questions.map((q) => {
                        const isAnswered = Boolean(String(activeAnswers[q.id] || '').trim())
                        const isFlagged = Boolean(activeFlags[q.id])
                        const isCurrent = currentQuestionId === q.id
                        return (
                          <button
                            key={q.id}
                            type="button"
                            aria-label={`Question ${q.number}`}
                            className={[
                              'cbt-qnav-btn',
                              isAnswered ? 'cbt-qnav-answered' : '',
                              isFlagged ? 'cbt-qnav-flagged' : '',
                              isCurrent ? 'cbt-qnav-current' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            onClick={() => {
                              dispatch({
                                type: 'SELECT_QUESTION',
                                payload: { question: q.number, section: pIdx },
                              })
                              switchSection(pIdx, q.id)
                            }}
                          >
                            {q.number}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </nav>
          </>
        )}
      </footer>

      {/* Compact Floating Countdown (OFF by default, toggled via SET_FLOATING_TIMER) */}
      {floatingTimerEnabled && (
        <aside
          className="cbt-floating-timer"
          data-testid="floating-timer"
          data-late={isLate ? 'true' : 'false'}
          aria-label="紧凑悬浮倒计时"
        >
          <span>
            {state?.sectionLabels?.[activeSection] ||
              `${SUBJECT_LABELS[activeSubject]} #${activeSection + 1}`}
          </span>
          <strong>{formatClock(remainingMs)}</strong>
          <button
            type="button"
            className="cbt-btn-ghost"
            aria-label="关闭悬浮倒计时"
            onClick={() =>
              dispatch({ type: 'SET_FLOATING_TIMER', payload: { enabled: false } })
            }
          >
            ×
          </button>
        </aside>
      )}

      {/* Pre-submit Confirmation Dialog */}
      {showSubmitDialog && (
        <div className="cbt-modal-backdrop">
          <div role="dialog" aria-modal="true" aria-label="确认交卷" className="cbt-modal">
            <h2>
              {continuous && stageIndex + 1 < stageList.length
                ? `提交${SUBJECT_LABELS[activeSubject]}并进入${SUBJECT_LABELS[stageList[stageIndex + 1]]}？`
                : '确认结束本场考试并交卷？'}
            </h2>
            {activeSubject === 'writing' ? (
              <p>
                Task 1 已写 {countWritingWords(essays[0])} 词，Task 2 已写{' '}
                {countWritingWords(essays[1])} 词
                {writingUnansweredTasks > 0
                  ? `（仍有 ${writingUnansweredTasks} 项任务未动笔）`
                  : ''}
                。交卷后将生成不可篡改的考试快照。
              </p>
            ) : (
              <p>
                还有 {unansweredObjectiveCount} 题未答，{flaggedObjectiveCount} 题已标记。交卷后无法修改。
              </p>
            )}
            <div className="cbt-modal-actions">
              <button
                type="button"
                autoFocus
                onClick={() => setShowSubmitDialog(false)}
              >
                继续检查
              </button>
              <button
                type="button"
                className="cbt-btn-primary"
                onClick={handleConfirmSubmit}
              >
                确认交卷
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
