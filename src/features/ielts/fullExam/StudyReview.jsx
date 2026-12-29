// StudyReview：交卷后复盘（仅提交后挂载）。左栏阅读原文 / 听力回放字幕，
// 右栏原题与逐题解析，底部单行题号导航。证据只用题目真实字段（quote /
// cueIndex 句 / quoteZh 等），缺失时明确标注「待核对」，绝不编造引用；
// NOT GIVEN 无定位句时也不虚构。逐题笔记按 卷+题 自动存本机 localStorage。
// 无 AI、无网络、无远程资源；官方公开样题仅内置可信 mlp24，其余为第三方社区转写。

import { useEffect, useMemo, useRef, useState } from 'react'
import StudyText from './StudyText.jsx'
import StudyLexicon from './StudyLexicon.jsx'
import ReplayTranscript from './ReplayTranscript.jsx'
import { normType, scoreSection } from './scoring.js'
import { rawToBand } from '../core/bands.js'
import { isBundledPaper } from './paperLibrary.js'
import { resolvePassageAnnotations, splitParagraphSpans } from './studyAnnotations.js'
import ReviewQuestions, {
  buildOptionsInfo,
  cleanInline,
  resolveAnswerText,
} from './ReviewQuestions.jsx'
import './StudyReview.css'

const ESTIMATED_BAND_TOOLTIP = '仅供练习参考，实际换算随试卷而异'

// 仅完整 40 题的听力/阅读在（非 embedded 的）标题统计行追加估分；分篇与写作不估分。
// embedded 时外层外壳（PaperSection 头部）是唯一标题+统计行，本组件不重复渲染。
function estimatedBandLabel(section, correct, total) {
  if (total !== 40 || !Number.isInteger(correct) || correct < 0 || correct > 40) return null
  if (section !== 'listening' && section !== 'reading') return null
  try {
    return `估分 ${rawToBand(section === 'listening' ? 'listening' : 'reading-academic', correct).toFixed(1)}`
  } catch {
    return null
  }
}

const SECTION_LABELS = { listening: '听力', reading: '阅读' }
const FIGURE_URL_RE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=_-]+$/
const NOTES_PREFIX = 'irl-study-review-notes:v1:'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

function fmtClock(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const mm = String(m).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${String(r).padStart(2, '0')}` : `${mm}:${String(r).padStart(2, '0')}`
}

function safeFigureUrl(url) {
  const cleaned = String(url ?? '').trim().replace(/\s/g, '')
  return FIGURE_URL_RE.test(cleaned) ? cleaned : ''
}

// 组内共享 options/wordBank 继承（matching 组只在首题列选项时其余题同样可复盘）。
function effectiveQuestions(questions) {
  const list = Array.isArray(questions) ? questions : []
  const groups = []
  list.forEach((q, i) => {
    const prev = list[i - 1]
    const isNewGroup = !prev
      || normType(prev?.type) !== normType(q?.type)
      || String(prev?.instruction ?? '') !== String(q?.instruction ?? '')
      || String(prev?.answerGroup ?? '') !== String(q?.answerGroup ?? '')
    if (isNewGroup) groups.push([])
    groups[groups.length - 1].push(i)
  })
  const out = list.map((q) => ({ ...(q ?? {}) }))
  for (const group of groups) {
    const firstWithArray = (key) => {
      const idx = group.find((i) => Array.isArray(list[i]?.[key]) && list[i][key].length > 0)
      return idx == null ? null : list[idx][key]
    }
    // figureUrl 是字符串 URL 不是数组：只在首题挂图的匹配组（如地图首题带图）
    // 必须整组继承，否则后续题复盘看不到原图。
    const firstWithString = (key) => {
      const idx = group.find((i) => typeof list[i]?.[key] === 'string' && list[i][key].trim() !== '')
      return idx == null ? null : list[idx][key]
    }
    const groupOptions = firstWithArray('options')
    const groupWordBank = firstWithArray('wordBank')
    // 配图/表格/地图常只挂在组内首题：整组继承同一 figureUrl，后续题同样展示原图。
    const groupFigureUrl = firstWithString('figureUrl')
    for (const i of group) {
      if (!Array.isArray(out[i].options) || out[i].options.length === 0) out[i].options = groupOptions ?? out[i].options
      if (!Array.isArray(out[i].wordBank) || out[i].wordBank.length === 0) out[i].wordBank = groupWordBank ?? out[i].wordBank
      if (!String(out[i].figureUrl ?? '').trim() && groupFigureUrl) out[i].figureUrl = groupFigureUrl
    }
  }
  return out
}

// 题干卫生、选项结构与答案解析文本统一由 ReviewQuestions 提供并在此复用
// （cleanInline / buildOptionsInfo / resolveAnswerText）。

function readStoredNotes(examId) {
  if (!examId) return {}
  try {
    const raw = globalThis.localStorage?.getItem(`${NOTES_PREFIX}${examId}`)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function initialNotes(examId, data, initialQid) {
  const fromData = (data?.notes && typeof data.notes === 'object' && !Array.isArray(data.notes))
    ? data.notes
    : {}
  const merged = { ...fromData }
  if (typeof data?.notes === 'string' && data.notes.trim() !== '' && initialQid) {
    merged[initialQid] = data.notes
  }
  return { ...merged, ...readStoredNotes(examId) }
}

// 听力支撑原句的参考译文：只取 quoteZh 或定位 cue（跨多句时合并各句 zh）；
// 绝不回退 q.translation —— 那是题干译文，不是与证据匹配的译文。
function listeningEvidenceZh(question, sentences) {
  const quoteZh = String(question?.quoteZh ?? '').trim()
  if (quoteZh) return quoteZh
  if (!Array.isArray(sentences) || sentences.length === 0) return ''
  const zhOf = (s) => String(s?.zh ?? '').trim()
  const cueIdx = Number(question?.cueIndex)
  const cueValid = Number.isInteger(cueIdx) && cueIdx >= 0 && cueIdx < sentences.length
  const quote = String(question?.quote ?? '').replace(/\s+/g, ' ').trim()
  if (quote) {
    let joined = ''
    const spans = []
    sentences.forEach((s, i) => {
      const t = String(s?.text ?? '').replace(/\s+/g, ' ').trim()
      const start = joined ? joined.length + 1 : 0
      spans.push({ start, end: start + t.length, index: i })
      joined = joined ? `${joined} ${t}` : t
    })
    const toRow = (pos) => spans.find((sp) => pos >= sp.start && pos <= sp.end)?.index ?? -1
    let firstHit = null
    let from = 0
    for (;;) {
      const at = joined.indexOf(quote, from)
      if (at < 0) break
      const startRow = toRow(at)
      const endRow = toRow(at + quote.length - 1)
      if (startRow >= 0 && endRow >= startRow) {
        const hit = { start: startRow, end: endRow }
        if (cueValid && cueIdx >= startRow && cueIdx <= endRow) { firstHit = hit; break }
        firstHit ??= hit
      }
      from = at + 1
    }
    if (firstHit) {
      return sentences.slice(firstHit.start, firstHit.end + 1).map(zhOf).filter(Boolean).join('')
    }
  }
  return cueValid ? zhOf(sentences[cueIdx]) : ''
}

function evidenceDisplay(text, isListening) {
  let s = String(text ?? '').replace(/\[\s*(?:Q\s*)?\d+\s*\]/gi, ' ')
  if (isListening) s = s.replace(/^\s*[A-Z]{2,20}\s*:\s*/, '')
  return s.replace(/\s+/g, ' ').trim()
}

function normLiteral(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

function normQuoteTail(text) {
  return normLiteral(text)
    .replace(/^["'“”‘’《》「」『』【】]+|["'“”‘’《》「」『』【】]+$/g, '')
    .replace(/[。.；;，,]+$/g, '')
    .trim()
}

// 临时生成文本里已有定位后缀「定位（原文定位）：quote」时，若同一 quote 已在
// 证据区原文展示，则仅在显示层隐藏重复后缀（绝不修改原始数据）。
function stripRedundantLocator(text, evidence) {
  const src = String(text ?? '').trim()
  const ev = normQuoteTail(evidence)
  if (!src || !ev) return src
  const markerRe = /定位\s*[（(]\s*原文定位\s*[）)]/g
  let last = null
  let m
  while ((m = markerRe.exec(src))) last = m
  if (!last) return src
  const tail = src.slice(last.index + last[0].length)
    .replace(/^[\s:：,，.。;；、\-–—…]+/, '')
    .replace(/^(?:原文|原句|引文)\s*[:：]\s*/, '')
    .replace(/^["'“”‘’《》「」『』【】]+|["'“”‘’《》「」『』【】]+$/g, '')
    .trim()
  if (normQuoteTail(tail) !== ev) return src
  const prefix = src.slice(0, last.index).replace(/[\s:：,，;；、\-–—]+$/, '').trim()
  return prefix || src
}

export default function StudyReview({ exam, section, results, data, elapsedSeconds, seconds, onBack, onRetry, embedded = false }) {
  const isListening = section === 'listening'
  const examId = typeof exam?.id === 'string' ? exam.id : ''
  const glossary = exam?.glossary
  const elapsed = elapsedSeconds ?? seconds

  const containers = useMemo(() => {
    if (isListening) return Array.isArray(exam?.listening?.parts) ? exam.listening.parts : []
    return Array.isArray(exam?.reading?.passages) ? exam.reading.passages : []
  }, [exam, isListening])

  // 全部题目（带有效选项）+ 每题所属容器，顺序即试卷顺序。
  const entries = useMemo(() => {
    const out = []
    containers.forEach((container, containerIndex) => {
      const questions = effectiveQuestions(container?.questions)
      questions.forEach((q, indexInContainer) => {
        if (!q?.id) return
        out.push({ q, containerIndex, indexInContainer, container })
      })
    })
    return out
  }, [containers])

  const scored = useMemo(() => {
    if (results && Array.isArray(results.items)) return results
    return scoreSection(entries.map((e) => e.q), data?.answers ?? {})
  }, [results, entries, data])

  const itemById = useMemo(() => {
    const map = new Map()
    const items = Array.isArray(scored?.items) ? scored.items : []
    items.forEach((item) => { if (item?.id) map.set(item.id, item) })
    return map
  }, [scored])

  const enrichedEntries = useMemo(() => entries.map((entry) => {
    const item = itemById.get(entry.q.id) ?? {
      id: entry.q.id,
      number: entry.q.number,
      answer: data?.answers?.[entry.q.id] ?? '',
      key: entry.q.key ?? '',
      correct: false,
    }
    return { ...entry, item }
  }), [entries, itemById, data])

  // 互斥统计：正确 / 已答错 / 未答 三者不重叠且之和为总题数。
  // （旧口径「错 = 非正确」会把未答再算一次，出现 1 错 + 39 未答显示成错 40。）
  const blankCount = enrichedEntries.filter((e) => String(e.item.answer ?? '').trim() === '').length
  const wrongCount = enrichedEntries.filter(
    (e) => !e.item.correct && String(e.item.answer ?? '').trim() !== '',
  ).length
  const correctCount = enrichedEntries.length > 0
    ? enrichedEntries.filter((e) => e.item.correct).length
    : (Number.isFinite(Number(scored?.correct)) ? Number(scored.correct) : 0)
  const totalCount = enrichedEntries.length > 0
    ? enrichedEntries.length
    : (Number.isFinite(Number(scored?.total)) ? Number(scored.total) : 0)
  const estimatedBand = estimatedBandLabel(section, correctCount, totalCount)

  const pickInitialId = (list, idx) => {
    if (Number.isInteger(idx) && idx >= 0 && idx < list.length) return list[idx].q.id
    const firstWrong = list.find((e) => !e.item.correct)
    return (firstWrong ?? list[0])?.q.id ?? null
  }

  const initialSelectedId = useMemo(
    () => pickInitialId(enrichedEntries, data?.index),
    // 仅挂载时取初始题：后续 data.index 变化不夺焦。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const [selectedId, setSelectedId] = useState(initialSelectedId)
  const [notes, setNotes] = useState(() => initialNotes(examId, data, initialSelectedId))
  const [fontSize, setFontSize] = useState(17)
  const [showTranslation, setShowTranslation] = useState(true)
  const [showOriginal, setShowOriginal] = useState(true)
  const [showAnnotations, setShowAnnotations] = useState(true)
  const [markWords, setMarkWords] = useState(true)
  const [showAnalysis, setShowAnalysis] = useState(true)
  const [showLexicon, setShowLexicon] = useState(false)
  const [wrongOnly, setWrongOnly] = useState(false)
  const [analysisCollapsed, setAnalysisCollapsed] = useState(false)
  const [analysisPct, setAnalysisPct] = useState(44)
  const leftRef = useRef(null)
  const rightColRef = useRef(null)
  const numRowRef = useRef(null)
  const questionRef = useRef(null)
  const analysisRef = useRef(null)
  const noteRef = useRef(null)
  const [noteFocusTick, setNoteFocusTick] = useState(0)

  // 父层换卷/换科时重置选中与笔记种子（渲染期调整，与 PaperSection 同口径）。
  const identity = `${examId}:${isListening ? 'listening' : 'reading'}`
  const [prevIdentity, setPrevIdentity] = useState(identity)
  if (identity !== prevIdentity) {
    setPrevIdentity(identity)
    const nextId = pickInitialId(enrichedEntries, data?.index)
    setSelectedId(nextId)
    setNotes(initialNotes(examId, data, nextId))
  }

  // 笔记自动保存：按 卷 隔离的 map，键为题目 id。
  useEffect(() => {
    if (!examId) return
    try {
      globalThis.localStorage?.setItem(`${NOTES_PREFIX}${examId}`, JSON.stringify(notes))
    } catch { /* 本机存储不可用时笔记仅保留在当前页面状态 */ }
  }, [notes, examId])

  const selectedEntry = enrichedEntries.find((e) => e.q.id === selectedId)
    ?? enrichedEntries.find((e) => !e.item.correct)
    ?? enrichedEntries[0]
    ?? null
  const selectedQ = selectedEntry?.q ?? null
  const selectedItem = selectedEntry?.item ?? null
  const containerIndex = selectedEntry?.containerIndex ?? 0
  const currentContainer = containers[containerIndex] ?? null
  const containerEntries = enrichedEntries.filter((e) => e.containerIndex === containerIndex)
  const visibleEntries = wrongOnly
    ? containerEntries.filter((e) => !e.item.correct)
    : containerEntries
  const wrongEntries = enrichedEntries.filter((e) => !e.item.correct)

  const selectQuestion = (qid) => { if (qid) setSelectedId(qid) }

  const stepIn = (list, dir, wrap = true) => {
    if (list.length === 0) return
    const idx = list.findIndex((e) => e.q.id === selectedQ?.id)
    let next
    if (idx === -1) next = dir > 0 ? 0 : list.length - 1
    else if (wrap) next = (idx + dir + list.length) % list.length
    else next = clamp(idx + dir, 0, list.length - 1)
    selectQuestion(list[next].q.id)
  }

  const toggleWrongOnly = (v) => {
    setWrongOnly(v)
    if (v && selectedItem?.correct && wrongEntries.length > 0) {
      selectQuestion(wrongEntries[0].q.id)
    }
  }

  const switchContainer = (ci) => {
    const inContainer = enrichedEntries.filter((e) => e.containerIndex === ci)
    if (inContainer.length === 0) return
    const target = (wrongOnly ? inContainer.find((e) => !e.item.correct) : null) ?? inContainer[0]
    selectQuestion(target.q.id)
  }

  // 阅读定位：选中题变化后把原文中的定位高亮滚到可见中央（仅真实命中的 mark）。
  useEffect(() => {
    if (isListening || !selectedQ?.quote) return
    const el = leftRef.current?.querySelector?.('mark[data-focus="1"]')
    try { el?.scrollIntoView?.({ block: 'center' }) } catch { /* jsdom/旧浏览器无滚动时静默 */ }
  }, [isListening, selectedQ, containerIndex])

  // 底部题号条：切题后把当前题号（含旗标题）横滚到可见范围，与左栏证据行同步。
  useEffect(() => {
    const el = numRowRef.current?.querySelector?.('.sr-num.is-current')
    try { el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) } catch { /* jsdom/旧浏览器无滚动时静默 */ }
  }, [selectedQ?.id, containerIndex, wrongOnly])

  // 右上原题区：切题后只把当前题（行/槽位/题块）滚到可见范围。
  // 矩阵行只滚矩阵自己的滚动容器，绝不把上方地图或整个页面滚出视野。
  useEffect(() => {
    if (!selectedQ?.id) return
    const qid = globalThis.CSS?.escape ? globalThis.CSS.escape(String(selectedQ.id)) : String(selectedQ.id)
    const el = questionRef.current?.querySelector?.(`[data-qid="${qid}"]`)
    if (!el) return
    const matrixScroller = typeof el.closest === 'function' ? el.closest('[data-rq-matrix-scroll]') : null
    if (matrixScroller) {
      const sr = matrixScroller.getBoundingClientRect?.()
      const er = el.getBoundingClientRect?.()
      if (sr && er && sr.height > 0) {
        if (er.top < sr.top) matrixScroller.scrollTop -= sr.top - er.top
        else if (er.bottom > sr.bottom) matrixScroller.scrollTop += er.bottom - sr.bottom
      }
      return
    }
    try { el.scrollIntoView?.({ block: 'nearest' }) } catch { /* jsdom/旧浏览器无滚动时静默 */ }
  }, [selectedQ?.id, containerIndex])

  // 切题时解析区回到顶部：解题依据先可见，不停在上一题的笔记处。
  useEffect(() => {
    const el = analysisRef.current
    if (el) {
      try { el.scrollTop = 0 } catch { /* jsdom 无布局时静默 */ }
    }
  }, [selectedQ?.id, containerIndex])

  // 解析头「写笔记」直达：只滚解析窗格让笔记完整居中，焦点不触发外层跳动。
  useEffect(() => {
    if (!noteFocusTick) return
    const el = noteRef.current
    const pane = analysisRef.current
    if (el && pane) {
      const nr = el.getBoundingClientRect?.()
      const pr = pane.getBoundingClientRect?.()
      if (nr && pr && pr.height > 0) {
        const top = pane.scrollTop + (nr.top - pr.top) - (pane.clientHeight - nr.height) / 2
        const maxTop = Math.max(0, pane.scrollHeight - pane.clientHeight)
        try { pane.scrollTop = clamp(top, 0, maxTop) } catch { /* jsdom 无布局时静默 */ }
      }
    }
    try { el?.focus?.({ preventScroll: true }) } catch { try { el?.focus?.() } catch { /* 非可聚焦环境静默 */ } }
  }, [noteFocusTick])

  const jumpToNote = () => {
    setShowAnalysis(true)
    setAnalysisCollapsed(false)
    setNoteFocusTick((n) => n + 1)
  }

  // 解析区拖拽分隔条（指针 + 键盘）。
  const onDividerDown = (e) => {
    if (analysisCollapsed) return
    e.preventDefault?.()
    const startY = e.clientY || 0
    const startPct = analysisPct
    const height = rightColRef.current?.getBoundingClientRect?.().height || 0
    if (!height) return
    const onMove = (ev) => {
      setAnalysisPct(clamp(startPct - ((ev.clientY || 0) - startY) / height * 100, 18, 78))
    }
    const onUp = () => {
      globalThis.removeEventListener?.('pointermove', onMove)
      globalThis.removeEventListener?.('pointerup', onUp)
    }
    globalThis.addEventListener?.('pointermove', onMove)
    globalThis.addEventListener?.('pointerup', onUp)
  }

  const onNoteChange = (value) => {
    if (!selectedQ?.id) return
    setNotes((prev) => ({ ...prev, [selectedQ.id]: value }))
  }

  // ---- 当前题派生信息 ----
  const optionsInfo = useMemo(
    () => buildOptionsInfo(selectedQ),
    [selectedQ],
  )
  const isMulti = normType(selectedQ?.type) === 'mcq-multi'
  const keyRaw = String(selectedItem?.key ?? selectedQ?.key ?? '')
  const keyAlts = keyRaw.split('/').map((s) => s.trim()).filter(Boolean)
  const studentRaw = String(selectedItem?.answer ?? data?.answers?.[selectedQ?.id] ?? '')
  const answered = studentRaw.trim() !== ''
  const isCorrect = Boolean(selectedItem?.correct)
  const correctDisplay = resolveAnswerText(keyRaw, optionsInfo, { multi: isMulti })
  const studentDisplay = answered
    ? resolveAnswerText(studentRaw, optionsInfo, { multi: isMulti, altSeparator: ', ' })
    : ''

  const cueSentence = (() => {
    if (!isListening || !selectedQ) return null
    const idx = Number(selectedQ.cueIndex)
    const sentences = currentContainer?.sentences
    if (!Number.isInteger(idx) || idx < 0 || !Array.isArray(sentences)) return null
    const sentence = sentences[idx]
    return sentence && typeof sentence.text === 'string' ? sentence : null
  })()

  const evidenceText = String(selectedQ?.quote ?? '').trim()
    || String(cueSentence?.text ?? '').trim()
  // 展示卫生：转写标记 [Qn] 与听力说话人标签不进证据区；定位匹配也用清洗后的文本。
  const evidenceDisplayText = evidenceDisplay(evidenceText, isListening)
  const passageClean = !isListening ? cleanInline(currentContainer?.passage ?? '') : ''
  const transcriptText = isListening
    ? normLiteral(
      Array.isArray(currentContainer?.sentences) && currentContainer.sentences.length > 0
        ? currentContainer.sentences.map((s) => String(s?.text ?? '')).join(' ')
        : currentContainer?.transcript ?? '',
    )
    : ''
  const sourceTextForMatch = normLiteral(isListening ? transcriptText : passageClean)
  const quoteForMatch = evidenceDisplay(
    String(selectedQ?.quote ?? '').trim() || String(cueSentence?.text ?? '').trim(),
    isListening,
  )
  const quoteLiteralMatch = Boolean(
    quoteForMatch && sourceTextForMatch.includes(quoteForMatch),
  )
  const isNotGivenKey = keyAlts.some((alt) => alt.toUpperCase() === 'NOT GIVEN')
  // 证据来源只显示考生态友好标签：原始代码（passage/transcript 等）绝不原样进 UI。
  // 有明确原文/录音稿定位来源且 quote 与来源逐字匹配才称「支撑原句」；
  // 非逐字匹配、相关语境、未标注来源、NOT GIVEN 只能作相关原文供核对，不作证明。
  const evidenceMeta = (() => {
    if (!evidenceText) return { kind: 'missing', label: '' }
    const rawSource = typeof selectedQ?.quoteSource === 'string' ? selectedQ.quoteSource.trim() : ''
    const compactSource = rawSource.replace(/\s+/g, '')
    const isLocalSource = compactSource.includes('本地校订')
    const proofLabel = (
      compactSource === '原文定位' || compactSource === '官方样题行号定位' || compactSource === 'passage'
    ) ? '原文定位' : (
      compactSource === '录音稿定位' || compactSource === '依据录音稿定位'
        || compactSource === '录音稿题号定位' || compactSource === 'transcript'
    ) ? '录音定位' : ''
    if (isNotGivenKey) {
      return { kind: 'context', label: isLocalSource ? '本地校订' : '相关语境，需核对' }
    }
    if (isLocalSource) {
      return { kind: quoteLiteralMatch ? 'proof' : 'context', label: '本地校订' }
    }
    if (proofLabel) {
      return quoteLiteralMatch
        ? { kind: 'proof', label: proofLabel }
        : { kind: 'context', label: '相关语境，需核对' }
    }
    if (compactSource === '相关语境') return { kind: 'context', label: '相关语境，需核对' }
    if (rawSource) return { kind: 'context', label: '未标注来源，需核对' }
    if (!isListening && quoteLiteralMatch) return { kind: 'proof', label: '原文定位' }
    if (isListening) return { kind: 'context', label: '自动匹配，需核对' }
    return { kind: 'context', label: '未标注来源，需核对' }
  })()
  const evidenceTitle = evidenceMeta.kind === 'proof' ? '支撑原句' : '相关原文'
  // quoteZh 缺失时只用定位 cue 本身的 zh（听力跨句合并）；绝不用 q.translation
  // （那是题干译文，与支撑原句不匹配，会误导核对）。
  const evidenceZh = isListening
    ? listeningEvidenceZh(selectedQ, currentContainer?.sentences)
    : String(selectedQ?.quoteZh ?? '').trim()
  const rawExplanation = String(selectedQ?.reasonZh ?? '').trim()
    || String(selectedQ?.explanation ?? '').trim()
    || String(selectedItem?.explanation ?? '').trim()
  // 仅当同一 quote 已在证据区展示时，才隐藏临时解析里重复的定位后缀。
  const explanationText = evidenceDisplayText
    ? stripRedundantLocator(rawExplanation, evidenceDisplayText)
    : rawExplanation
  const briefText = String(selectedQ?.briefZh ?? '').trim()
  const showFullDetails = Boolean(briefText && explanationText)
  const trapText = String(selectedQ?.trapZh ?? '').trim()
  // 配图扫描：本题无图时依次在同组题、本容器同题型/同组中找首张图（只在首题挂图的匹配组）。
  const groupFigureUrl = (() => {
    const direct = safeFigureUrl(selectedQ?.figureUrl)
    if (direct) return direct
    // 容器分组对象上挂的图（figureUrl/image/figure）同样传播到组内各题。
    const selNum = Number(selectedQ?.number)
    const containerGroups = Array.isArray(currentContainer?.groups) ? currentContainer.groups : []
    const groupObj = containerGroups.find((g) => Array.isArray(g?.range) && g.range.length === 2
      && Number.isInteger(selNum) && selNum >= g.range[0] && selNum <= g.range[1])
    const fromGroupObj = safeFigureUrl(groupObj?.figureUrl) || safeFigureUrl(groupObj?.image) || safeFigureUrl(groupObj?.figure)
    if (fromGroupObj) return fromGroupObj
    const pool = [
      ...containerEntries.map((e) => e.q),
      ...(Array.isArray(currentContainer?.questions) ? currentContainer.questions : []),
    ]
    const sameGroup = pool.find((q) => q.id !== selectedQ?.id
      && normType(q?.type) === normType(selectedQ?.type)
      && String(q?.answerGroup ?? '') !== ''
      && String(q?.answerGroup ?? '') === String(selectedQ?.answerGroup ?? '')
      && safeFigureUrl(q?.figureUrl))
    if (sameGroup) return safeFigureUrl(sameGroup.figureUrl)
    // 连续同组（同题型 + 同指令）首题配图：与 effectiveQuestions 的分组口径一致。
    const idx = containerEntries.findIndex((e) => e.q.id === selectedQ?.id)
    if (idx > 0) {
      for (let j = idx - 1; j >= 0; j -= 1) {
        const sib = containerEntries[j].q
        const next = containerEntries[j + 1]?.q
        if (normType(sib?.type) !== normType(next?.type)
          || String(sib?.instruction ?? '') !== String(next?.instruction ?? '')) break
        const url = safeFigureUrl(sib?.figureUrl)
        if (url) return url
      }
    }
    return ''
  })()
  const figureUrl = groupFigureUrl
  const statusText = isCorrect ? '回答正确' : (answered ? '回答错误' : '未作答')
  const noteValue = selectedQ?.id ? String(notes[selectedQ.id] ?? '') : ''

  // ---- 阅读左栏段落与译文对齐 ----
  // 段落带清洗后全文偏移；考中 marks / selection notes 也按同一全文偏移映射。
  const paragraphSpans = useMemo(
    () => (isListening ? [] : splitParagraphSpans(passageClean)),
    [isListening, passageClean],
  )
  const paragraphs = useMemo(() => paragraphSpans.map((span) => span.text), [paragraphSpans])
  const readingAnnotations = useMemo(() => {
    if (isListening) return { byParagraph: [], hasAny: false, markCount: 0, noteCount: 0 }
    return resolvePassageAnnotations({
      passage: passageClean,
      blocks: paragraphSpans,
      marks: data?.marks?.[containerIndex],
      notes: data?.notes,
      passageIndex: containerIndex,
    })
  }, [isListening, passageClean, paragraphSpans, data?.marks, data?.notes, containerIndex])
  const translations = useMemo(() => {
    if (isListening) return []
    const raw = Array.isArray(currentContainer?.translations) ? currentContainer.translations : []
    return raw.map((t) => ({
      text: cleanInline(t?.text ?? ''),
      zh: String(t?.zh ?? ''),
    })).filter((t) => t.zh.trim() !== '')
  }, [isListening, currentContainer])

  const paragraphZh = (index, paragraphText) => {
    if (!showTranslation || translations.length === 0) return ''
    const exact = translations.find((t) => t.text.trim() !== '' && t.text.trim() === paragraphText.trim())
    if (exact) return exact.zh
    if (translations.length === paragraphs.length) return translations[index]?.zh ?? ''
    return ''
  }

  // 底部选择器短标签：Part N / Passage N；全称只进 title 提示，不占底部宽度。
  const containerShortLabel = (container, i) => {
    if (isListening) {
      const partNum = Number(container?.part ?? container?.partNumber)
      return `Part ${Number.isFinite(partNum) && partNum > 0 ? partNum : i + 1}`
    }
    return `Passage ${i + 1}`
  }
  const containerFullLabel = (container, i) => {
    const short = containerShortLabel(container, i)
    const name = String(container?.title || container?.name || '').trim()
    if (!name || name.toLowerCase() === short.toLowerCase()) return short
    return name.toLowerCase().startsWith(short.toLowerCase()) ? name : `${short} · ${name}`
  }
  const containerLabel = containerShortLabel

  // 右上原题区的分组/矩阵/槽位渲染统一由 ReviewQuestions 负责（见 sr-question）。

  const examTitle = String(exam?.title ?? exam?.name ?? exam?.id ?? '试卷')
  // 仅内置注册表的同一试卷对象可标为官方公开样题；伪造同 id 导入对象一律不打标。
  const isOfficial = examId === 'mlp24' && isBundledPaper(exam)

  const toggleBtn = (pressed, onClick, label, title) => (
    <button
      type="button"
      className={'sr-toggle' + (pressed ? ' is-on' : '')}
      aria-pressed={pressed}
      title={title}
      onClick={onClick}
    >{label}</button>
  )

  const renderStatusIcon = (entry) => {
    if (entry.item.correct) return '✓'
    return String(entry.item.answer ?? '').trim() !== '' ? '✕' : '○'
  }
  const statusAria = (entry) => {
    if (entry.item.correct) return '回答正确'
    return String(entry.item.answer ?? '').trim() !== '' ? '回答错误' : '未作答'
  }

  return (
    <div className="sr-root" style={{ '--sr-font-size': `${fontSize}px` }}>
      {/* 单行标题+统计（~40px）；嵌入外壳时由外壳统一提供，避免标题/分数三处重复。 */}
      {!embedded && (
        <header className="sr-header">
          <div className="sr-head-left">
            {typeof onBack === 'function' && (
              <button type="button" className="sr-back" onClick={onBack} aria-label="返回">‹ 返回</button>
            )}
            <div className="sr-head-title" title={examTitle}>
              <strong className="sr-exam-title">{examTitle}</strong>
              <span className="sr-section-label">{SECTION_LABELS[section] ?? '科目'}复盘</span>
              <span
                className={'sr-chip' + (isOfficial ? ' is-official' : '')}
                title={isOfficial ? '内置可信官方公开样题，非官方逐题解析' : undefined}
              >
                {isOfficial ? '官方公开样题' : '第三方社区转写'}
              </span>
            </div>
          </div>
          <div className="sr-head-mid" aria-label="成绩统计">
            <span className="sr-score">正确 {correctCount}/{totalCount}</span>
            {estimatedBand && <span className="sr-estimated-band" title={ESTIMATED_BAND_TOOLTIP}>{estimatedBand}</span>}
            <span className="sr-counts">错 {wrongCount} · 未答 {blankCount}</span>
            <span className="sr-elapsed">用时 {elapsed != null && Number.isFinite(Number(elapsed)) ? fmtClock(elapsed) : '—'}</span>
          </div>
          {typeof onRetry === 'function' && (
            <button type="button" className="sr-retry" onClick={onRetry}>重新练习</button>
          )}
        </header>
      )}
      {/* 唯一一条次级工具行：横向可滚，不与标题/底部争夺高度。 */}
      <div className="sr-toolbar" role="toolbar" aria-label="复盘工具">
        <span className="sr-zoom" role="group" aria-label="字号">
          <button type="button" aria-label="减小字号" onClick={() => setFontSize((v) => clamp(v - 1, 12, 24))}>A−</button>
          <span aria-hidden="true">{fontSize}</span>
          <button type="button" aria-label="增大字号" onClick={() => setFontSize((v) => clamp(v + 1, 12, 24))}>A+</button>
        </span>
        {toggleBtn(wrongOnly, () => toggleWrongOnly(!wrongOnly), '只看错题', '只看错题（含未答）')}
        {toggleBtn(showOriginal, () => setShowOriginal((v) => !v), '原文')}
        {toggleBtn(showTranslation, () => setShowTranslation((v) => !v), '译文')}
        {!isListening && readingAnnotations.hasAny && toggleBtn(
          showAnnotations,
          () => setShowAnnotations((v) => !v),
          '我的标注',
          '显示或隐藏考中标注',
        )}
        {toggleBtn(markWords, () => setMarkWords((v) => !v), '单词标记')}
        {toggleBtn(showLexicon, () => setShowLexicon((v) => !v), '生词本')}
        {toggleBtn(showAnalysis, () => setShowAnalysis((v) => !v), '答案解析')}
        {embedded && typeof onRetry === 'function' && (
          <button type="button" className="sr-retry" onClick={onRetry}>重新练习</button>
        )}
      </div>

      {showLexicon && (
        <div className="sr-lexicon-panel">
          <StudyLexicon glossary={glossary} />
        </div>
      )}

      {enrichedEntries.length === 0 ? (
        <main className="sr-empty">
          <p>暂无可复盘的题目。</p>
          {typeof onBack === 'function' && (
            <button type="button" className="sr-back" onClick={onBack}>返回</button>
          )}
        </main>
      ) : (
        <>
          <div className="sr-body">
            {isListening ? (
              <div className="sr-left sr-left--listening">
                {currentContainer ? (
                  <ReplayTranscript
                    exam={exam}
                    part={currentContainer}
                    question={selectedQ}
                    showTranslation={showTranslation}
                    markWords={markWords}
                    showEvidence
                    fontSize={fontSize}
                    hideOriginal={!showOriginal}
                  />
                ) : <p className="sr-empty-text">暂无听力材料。</p>}
              </div>
            ) : (
              <section className="sr-left sr-left--reading" ref={leftRef} aria-label="阅读原文">
                <h2 className="sr-passage-title">{String(currentContainer?.title ?? `Passage ${containerIndex + 1}`)}</h2>
                {paragraphs.length === 0 ? (
                  <p className="sr-empty-text">暂无原文。</p>
                ) : paragraphs.map((paragraph, i) => (
                  <div className="sr-para" key={i} data-para-index={i}>
                    <p className={`sr-para-text${showOriginal ? '' : ' is-original-hidden'}`}>
                      <span {...(showOriginal ? {} : { inert: true })}>
                        <StudyText
                          text={paragraph}
                          glossary={glossary}
                          markWords={markWords}
                          focusText={String(selectedQ?.quote ?? '')}
                          annotations={showAnnotations ? (readingAnnotations.byParagraph[i] ?? []) : []}
                        />
                      </span>
                    </p>
                    {paragraphZh(i, paragraph) && (
                      <p className="sr-para-zh">
                        <span className="sr-zh-label">参考译文</span>
                        {paragraphZh(i, paragraph)}
                      </p>
                    )}
                  </div>
                ))}
              </section>
            )}

            <aside className="sr-right" ref={rightColRef}>
              <section className="sr-question" ref={questionRef} aria-label="原题">
                <ReviewQuestions
                  entries={containerEntries}
                  selectedId={selectedQ?.id}
                  onSelect={selectQuestion}
                  figureUrl={figureUrl}
                  groups={currentContainer?.groups}
                  flagged={Boolean(data?.flags?.[selectedQ?.id])}
                />
              </section>

              <div
                className="sr-divider"
                role="separator"
                aria-orientation="horizontal"
                aria-label="调整解析区高度"
                tabIndex={0}
                onDoubleClick={() => setAnalysisPct(44)}
                onPointerDown={onDividerDown}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') { e.preventDefault(); setAnalysisPct((v) => clamp(v + 4, 18, 78)) }
                  if (e.key === 'ArrowDown') { e.preventDefault(); setAnalysisPct((v) => clamp(v - 4, 18, 78)) }
                }}
              />

              {!showAnalysis && (
                <button
                  type="button"
                  className="sr-analysis-reopen"
                  onClick={() => setShowAnalysis(true)}
                >
                  展开解析
                </button>
              )}

              {showAnalysis && (
                <section
                  className={'sr-analysis' + (analysisCollapsed ? ' is-collapsed' : '')}
                  style={analysisCollapsed ? undefined : { height: `${analysisPct}%` }}
                  aria-label="解析"
                  ref={analysisRef}
                >
                  <div className="sr-analysis-head">
                    <h3 className="sr-analysis-title">解析</h3>
                    <span className="sr-nav-btns">
                      <button
                        type="button"
                        className="sr-note-jump"
                        aria-controls="sr-note-input"
                        onClick={jumpToNote}
                      >写笔记</button>
                      <button
                        type="button"
                        className="sr-collapse-btn"
                        aria-expanded={!analysisCollapsed}
                        onClick={() => setAnalysisCollapsed((v) => !v)}
                      >{analysisCollapsed ? '展开解析' : '收起解析'}</button>
                    </span>
                  </div>
                  {!analysisCollapsed && (
                    <div className="sr-analysis-body">
                      <div className="sr-answer-row">
                        <p className="sr-answer-line">
                          <span className="sr-answer-label">参考答案</span>
                          <span className="sr-answer-value is-correct">{correctDisplay || '—'}</span>
                        </p>
                        <p className="sr-answer-line">
                          <span className="sr-answer-label">我的答案</span>
                          <span className={'sr-answer-value' + (isCorrect ? ' is-correct' : answered ? ' is-wrong' : ' is-blank')}>
                            {answered ? studentDisplay : '未作答'}
                          </span>
                          <span className={'sr-answer-status' + (isCorrect ? ' is-correct' : answered ? ' is-wrong' : ' is-blank')} aria-hidden="true">
                            {renderStatusIcon(selectedEntry ?? { item: selectedItem ?? {} })}
                          </span>
                          <span className="sr-sr-only">（{statusText}）</span>
                        </p>
                      </div>

                      <div className="sr-explain">
                        <h4 className="sr-block-title">解题依据</h4>
                        {briefText ? (
                          <>
                            <p className="sr-explain-text">{briefText}</p>
                            {trapText && (
                              <p className="sr-trap">
                                <span className="sr-zh-label">易混点</span>
                                {trapText}
                              </p>
                            )}
                            {showFullDetails && (
                              <details className="sr-explain-details">
                                <summary>查看完整解析</summary>
                                <p className="sr-explain-full">{explanationText}</p>
                              </details>
                            )}
                          </>
                        ) : (
                          <>
                            {rawExplanation
                              ? <p className="sr-explain-text">{explanationText}</p>
                              : <p className="sr-explain-text is-muted">暂无解析。</p>}
                            {trapText && (
                              <p className="sr-trap">
                                <span className="sr-zh-label">易混点</span>
                                {trapText}
                              </p>
                            )}
                          </>
                        )}
                      </div>

                      <div className="sr-evidence">
                        <h4 className="sr-block-title">
                          {evidenceTitle}
                          {evidenceDisplayText && evidenceMeta.label && (
                            <span className="sr-source-note">{evidenceMeta.label}</span>
                          )}
                          {!evidenceDisplayText && <span className="sr-source-note is-pending">待核对</span>}
                        </h4>
                        {evidenceDisplayText ? (
                          <p className="sr-evidence-quote">
                            <StudyText
                              text={evidenceDisplayText}
                              glossary={glossary}
                              markWords={markWords}
                              focusText={evidenceDisplayText}
                            />
                          </p>
                        ) : (
                          <p className="sr-evidence-missing">
                            待核对：本题缺少可核对的原文定位。
                            {isNotGivenKey && ' NOT GIVEN 表示原文未给出相关信息，无直接定位句可核对。'}
                          </p>
                        )}
                        {!evidenceDisplayText && selectedQ?.paragraph && (
                          <p className="sr-evidence-hint">题目标注段落：{String(selectedQ.paragraph)}</p>
                        )}
                        {showTranslation && evidenceZh && evidenceDisplayText && (
                          <p className="sr-evidence-zh">
                            <span className="sr-zh-label">参考译文</span>
                            {evidenceZh}
                          </p>
                        )}
                      </div>

                      <div className="sr-note">
                        <label className="sr-note-label" htmlFor="sr-note-input">写笔记</label>
                        <textarea
                          id="sr-note-input"
                          ref={noteRef}
                          className="sr-note-input"
                          value={noteValue}
                          placeholder="记下错因、定位句或生词…"
                          aria-label={`第 ${selectedQ?.number ?? ''} 题笔记`}
                          onChange={(e) => onNoteChange(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </section>
              )}
            </aside>
          </div>

          <footer className="sr-bottomnav">
            <div className="sr-partswitch" role="group" aria-label="选择部分">
              {containers.map((container, i) => (
                <button
                  key={i}
                  type="button"
                  className={'sr-part-btn' + (i === containerIndex ? ' is-current' : '')}
                  aria-pressed={i === containerIndex}
                  title={containerFullLabel(container, i)}
                  aria-label={containerLabel(container, i)}
                  onClick={() => switchContainer(i)}
                >{containerLabel(container, i)}</button>
              ))}
            </div>
            <nav className="sr-numrow" ref={numRowRef} aria-label="题目导航">
              {visibleEntries.length === 0 ? (
                <span className="sr-numrow-empty">本部分暂无错题</span>
              ) : visibleEntries.map((entry) => {
                const st = entry.item.correct ? 'correct' : (String(entry.item.answer ?? '').trim() !== '' ? 'wrong' : 'blank')
                const isCurrent = entry.q.id === selectedQ?.id
                return (
                  <button
                    key={entry.q.id}
                    type="button"
                    className={'sr-num is-' + st + (isCurrent ? ' is-current' : '')}
                    aria-current={isCurrent ? 'true' : undefined}
                    aria-label={`第 ${entry.q.number} 题，${statusAria(entry)}`}
                    onClick={() => selectQuestion(entry.q.id)}
                  >
                    <span className="sr-num-bar" aria-hidden="true" />
                    <span className="sr-num-label">{entry.q.number}</span>
                    <span className="sr-num-mark" aria-hidden="true">{renderStatusIcon(entry)}</span>
                    {Boolean(data?.flags?.[entry.q.id]) && (
                      <span className="sr-num-flag" aria-label="已标记">🚩</span>
                    )}
                  </button>
                )
              })}
            </nav>
            <div className="sr-wrongnav">
              <button
                type="button"
                aria-label="上一错题"
                disabled={wrongEntries.length === 0}
                onClick={() => stepIn(wrongEntries, -1)}
              >‹ 上一错题</button>
              <button
                type="button"
                aria-label="下一错题"
                disabled={wrongEntries.length === 0}
                onClick={() => stepIn(wrongEntries, 1)}
              >下一错题 ›</button>
            </div>
          </footer>
        </>
      )}
    </div>
  )
}
