/**
 * FullExamHome — /ielts/exam「模考」本地试卷架（纯 UI 层）。
 *
 * 一页平铺本地试卷：真实内置卷（BUNDLED_PAPERS）按册倒序、同册套号升序，
 * 每行永久直达听力 / 阅读 / 写作单科（PaperSection）与整套开考（ExamRunner）；
 * 精选听读（kind=paired，无写作）给听力 / 阅读两科，外加仅可信完整卷的
 * 「听读连考」整卷入口（ExamRunner 两阶段：听力 → 阅读后直接交卷，无写作）。
 * 末尾一行原创合成长卷
 * 「海岸与城市」与精简时长「快速体验」文字入口（只在全部试卷页签）。
 * 页签只列实际存在类别（剑N / 精选听读 / 分篇练习）；分篇练习目录交给
 * LocalUnitPicker（UNIT_PAPERS 按篇卷 + 精选父卷逐部分，绝不计入整卷计数）。
 * 单科按钮进度只读 PaperSection 隔离键快照
 * `irl-paper-single:v1:<exam.id>:<section>` 展示未练 / 继续 / 查看解析；
 * 整卷恢复状态仍来自 ./conductor.js。
 * 每次书架点击以 replace 写入规范化 ?paper=&section=（分篇直达另带 &index=零基部分下标，
 * 刷新后精确恢复到同一篇/同一部分），返回书架时只清除这三个参数，参数不变不会自动重开。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import ExamRunner from './ExamRunner.jsx'
import PaperSection from './PaperSection.jsx'
import FullPaperImport from './FullPaperImport.jsx'
import { loadSnapshot } from './conductor.js'
import { revokeExamAudioUrls } from './fullPaperImport.js'
import { LONG_SAMPLE } from './longSample.js'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import { BUNDLED_PAPERS, UNIT_PAPERS, getBundledPaper, isBundledPaper } from './paperLibrary.js'
import LocalUnitPicker, { buildLocalUnitEntries } from './LocalUnitPicker.jsx'
import './fullExamHome.css'

const RUNNING_STATUSES = new Set(['running', 'in_progress', 'in-progress', 'paused', 'active', 'ongoing'])
const FINISHED_STATUSES = new Set(['finished', 'completed', 'submitted', 'done', 'graded'])
const SINGLE_SECTIONS = new Set(['listening', 'reading', 'writing'])
const DEEP_LINK_SECTIONS = new Set(['listening', 'reading', 'writing', 'full'])
const SECTION_LABELS = { listening: '听力', reading: '阅读', writing: '写作' }
// 与 PaperSection.jsx 的 SNAPSHOT_PREFIX 保持一致（只读其形状，不写该键）。
const SINGLE_SNAPSHOT_PREFIX = 'irl-paper-single:v1:'

function normalizeStatus(raw, attempt) {
  const status = String(raw || '').toLowerCase()
  if (RUNNING_STATUSES.has(status)) return 'running'
  if (FINISHED_STATUSES.has(status)) return 'finished'
  if (attempt && (attempt.finishedAt || attempt.submittedAt || attempt.completedAt)) return 'finished'
  if (attempt && attempt.running === true) return 'running'
  // 未知状态一律按“仅展示、不自动开考”处理，避免误恢复或误开新卷。
  return 'finished'
}

function normalizeAttempt(raw) {
  if (!raw || typeof raw !== 'object') return null
  const examId = raw.examId || raw.exam_id || raw.exam?.id || (typeof raw.id === 'string' ? raw.id : '') || ''
  if (!examId) return null
  return {
    examId,
    status: normalizeStatus(raw.status || raw.state || raw.phase, raw),
    title: raw.title || raw.exam?.title || '',
  }
}

function normalizeAttempts(snapshot) {
  if (!snapshot) return []
  if (Array.isArray(snapshot)) return snapshot.map(normalizeAttempt).filter(Boolean)
  if (Array.isArray(snapshot.attempts)) return snapshot.attempts.map(normalizeAttempt).filter(Boolean)
  if (Array.isArray(snapshot.records)) return snapshot.records.map(normalizeAttempt).filter(Boolean)
  if (Array.isArray(snapshot.history)) return snapshot.history.map(normalizeAttempt).filter(Boolean)
  const finished = Array.isArray(snapshot.finished)
    ? snapshot.finished.map(normalizeAttempt).filter(Boolean)
    : []
  const running = normalizeAttempt(snapshot.running || snapshot.current)
  if (running) return [running, ...finished]
  const single = normalizeAttempt(snapshot)
  return single ? [single, ...finished] : finished
}

function resolveExamById(examId) {
  if (!examId) return null
  // 内置真卷只认 paperLibrary 的精确对象，伪造同 id 导入卷过不了身份校验。
  try {
    const bundled = getBundledPaper(examId)
    if (bundled) return bundled
  } catch {
    // 注册表未就绪时继续按下列常量解析，不拦截首页。
  }
  if (LONG_SAMPLE && LONG_SAMPLE.id === examId) return LONG_SAMPLE
  if (C14_T1_SAMPLE_EXAM && C14_T1_SAMPLE_EXAM.id === examId) return C14_T1_SAMPLE_EXAM
  return null
}

// 按篇卷唯一科别：优先声明的 section，其次“恰好只带某一科”推断；两者都缺席则无科可开。
function unitDeclaredSection(exam) {
  if (!exam || exam.kind !== 'unit') return null
  if (exam.section === 'listening' || exam.section === 'reading') return exam.section
  const hasListening = Boolean(exam.listening)
  const hasReading = Boolean(exam.reading)
  if (hasListening === hasReading) return null
  return hasListening ? 'listening' : 'reading'
}

function parseDeepLink(params) {
  const paperId = params?.get?.('paper') || ''
  const section = params?.get?.('section') || ''
  if (!paperId || !DEEP_LINK_SECTIONS.has(section)) return null
  // 按篇卷 id 不在 BUNDLED_PAPERS 数组内，只经 getBundledPaper 解析（resolveExamById 首选）。
  const exam = resolveExamById(paperId)
  if (!exam) return null
  // 无写作卷的写作深链接不强行开考；整卷深链接仅对有写作的标准卷与
  // 可信完整听读连考卷放行——部分导入残卷没有写作也绝不进连考路径。
  if (section === 'writing' && !writingTaskCount(exam)) return null
  if (section === 'full' && !writingTaskCount(exam) && !isTrustedPaired(exam)) return null
  // 按篇卷只有声明的那一科：异科深链接不强行开考。
  const declaredUnitSection = unitDeclaredSection(exam)
  if (exam?.kind === 'unit') {
    if (!declaredUnitSection || section !== declaredUnitSection) return null
  }
  // 分篇直达下标（?index=）须为该科真实部分数组内的零基下标；缺席/非法/越界
  // 一律按未指定处理（PaperSection 恢复已存位置），绝不夹到别的部分冒充直达。
  let initialIndex
  if (exam?.kind === 'unit') {
    initialIndex = 0
  } else if (section === 'listening' || section === 'reading') {
    const rawIndex = params?.get?.('index') || ''
    if (/^\d+$/.test(rawIndex)) {
      const parsedIndex = Number(rawIndex)
      if (parsedIndex < groupCountForSection(exam, section)) initialIndex = parsedIndex
    }
  }
  return {
    exam,
    section,
    key: `${paperId}:${section}:${initialIndex ?? ''}`,
    initialIndex,
  }
}

// 开考 / 单科前把内置卷换回注册表里的精确对象（身份校验在 PaperSection 内复核）。
function canonicalExam(exam) {
  if (!exam || typeof exam !== 'object') return null
  try {
    if (isBundledPaper(exam)) return exam
    if (exam.id) {
      const bundled = getBundledPaper(exam.id)
      if (bundled) return bundled
    }
  } catch {
    // 注册表未就绪时原样使用已知常量卷（长卷 / 快速卷）。
  }
  return exam
}

// 只读 PaperSection 单科隔离键的已存快照（绝不写、绝不读整卷 conductor 键）：
// 键形为 `irl-paper-single:v1:<exam.id>:<section>`，快照内 version/examId/section
// 三者任一不符都按未练处理，避免把别的卷的已交卷误标到当前卷。
// 结果：{ kind:'none' } | { kind:'running' } | { kind:'finished', correct?, total? }
// 听/读已交卷带 results.correct/total 时展示紧凑分数；写作结果为证据数组，不伪造分数。
function readSingleProgress(examId, section) {
  if (!examId || !SINGLE_SECTIONS.has(section)) return { kind: 'none' }
  let parsed
  try {
    const raw = globalThis.localStorage?.getItem(`${SINGLE_SNAPSHOT_PREFIX}${examId}:${section}`)
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    return { kind: 'none' }
  }
  if (
    !parsed || typeof parsed !== 'object'
    || parsed.version !== 1
    || parsed.examId !== examId
    || parsed.section !== section
    || !['running', 'paused', 'finished'].includes(parsed.phase)
  ) {
    return { kind: 'none' }
  }
  if (parsed.phase !== 'finished') return { kind: 'running' }
  const results = parsed.results
  if (
    section !== 'writing'
    && results && typeof results === 'object' && !Array.isArray(results)
    && Number.isFinite(Number(results.correct)) && Number.isFinite(Number(results.total))
    && results.total != null && results.correct != null
  ) {
    return { kind: 'finished', correct: Number(results.correct), total: Number(results.total) }
  }
  return { kind: 'finished' }
}

function sectionProgress(exam, section) {
  const progress = readSingleProgress(exam?.id, section)
  const label = SECTION_LABELS[section] || '单科'
  if (progress.kind === 'finished') {
    return {
      kind: 'finished',
      text: progress.correct != null
        ? `${label} · 查看解析 ${progress.correct}/${progress.total}`
        : `${label} · 查看解析`,
    }
  }
  if (progress.kind === 'running') return { kind: 'running', text: `${label} · 继续` }
  return { kind: 'none', text: `${label} · 未练` }
}

function sumQuestionArrays(groups) {
  if (!Array.isArray(groups)) return 0
  return groups.reduce((sum, group) => sum + (Array.isArray(group?.questions) ? group.questions.length : 0), 0)
}

function sectionQuestionCount(exam, sectionKey, groupKey) {
  const section = exam?.[sectionKey]
  if (!section || typeof section !== 'object') return null
  const counted = sumQuestionArrays(section[groupKey])
  if (counted > 0) return counted
  return Number.isFinite(Number(section.totalQuestions)) && section.totalQuestions != null
    ? Number(section.totalQuestions)
    : null
}

function writingTaskCount(exam) {
  const writing = exam?.writing
  if (!writing || typeof writing !== 'object') return null
  const pair = [writing.task1, writing.task2].filter(Boolean).length
  if (pair) return pair
  if (Array.isArray(writing.tasks) && writing.tasks.length) return writing.tasks.length
  return null
}

// 精选听读自定义练习：kind=paired / 来源「精选听读」/ j01…j20 编号（书号必然缺席，不宣称剑桥）。
function isPairedPractice(exam) {
  if (!exam || typeof exam !== 'object') return false
  if (exam.kind === 'paired') return true
  if (exam.originLabel === '精选听读') return true
  return /^j\d+$/i.test(String(exam.id || ''))
}

// 可信听读连考门禁：只认注册表里的精确对象（isBundledPaper）且 kind=paired、
// 听力 / 阅读实数皆为 40 的完整卷。长得像的导入残卷/伪造同名对象一律不可信，
// 绝不因「没有写作」就被当成连考入口或深链接放行。
function isTrustedPaired(exam) {
  if (!exam || typeof exam !== 'object' || exam.kind !== 'paired') return false
  try {
    if (!isBundledPaper(exam)) return false
  } catch {
    return false
  }
  return Number(sectionQuestionCount(exam, 'listening', 'parts')) === 40
    && Number(sectionQuestionCount(exam, 'reading', 'passages')) === 40
}

function groupCountForSection(exam, section) {
  if (section === 'listening') return Array.isArray(exam?.listening?.parts) ? exam.listening.parts.length : 0
  if (section === 'reading') return Array.isArray(exam?.reading?.passages) ? exam.reading.passages.length : 0
  return 0
}

// 只读整卷快照键（conductor 的 irl-exam-session-v2）判连考进度：examId/phase 不符按未练，
// 绝不写该键、绝不调用 loadSnapshot（书架已有一次恢复调用，重复读会干扰其计数语义）。
const FULL_SNAPSHOT_KEY = 'irl-exam-session-v2'

function readFullProgress(examId) {
  if (!examId) return 'none'
  let parsed
  try {
    const raw = globalThis.localStorage?.getItem(FULL_SNAPSHOT_KEY)
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    return 'none'
  }
  if (!parsed || typeof parsed !== 'object' || parsed.version !== 1 || parsed.examId !== examId) return 'none'
  if (parsed.phase === 'running') return 'running'
  if (parsed.phase === 'finished') return 'finished'
  return 'none'
}

// 无真实题目的空标题不占行：完整卷三科须数得出题目 / 任务；
// 精选听读无写作，但听力 / 阅读须为已校验的 40 / 40，才占行。
function hasRealQuestions(exam) {
  if (!exam || typeof exam !== 'object' || !exam.id) return false
  const listening = sectionQuestionCount(exam, 'listening', 'parts')
  const reading = sectionQuestionCount(exam, 'reading', 'passages')
  if (isPairedPractice(exam)) return Number(listening) === 40 && Number(reading) === 40
  const writing = writingTaskCount(exam)
  return Number(listening) > 0 && Number(reading) > 0 && Number(writing) > 0
}

function bookNumber(exam) {
  const book = Number(exam?.book)
  return Number.isFinite(book) && book > 0 ? book : null
}

function testNumber(exam) {
  const test = Number(exam?.test)
  return Number.isFinite(test) && test > 0 ? test : null
}

// Cambridge 卷在前：按册号降序、同册按套号升序（14 从 Test 1 起、依次排列）；
// 其余真实卷与精选听读保持注册表原序。
function sortBundledPapers(papers) {
  const cambridge = []
  const others = []
  papers.forEach((exam, index) => {
    const entry = { exam, index }
    if (bookNumber(exam) != null) cambridge.push(entry)
    else others.push(entry)
  })
  cambridge.sort((a, b) => {
    if (bookNumber(a.exam) !== bookNumber(b.exam)) return bookNumber(b.exam) - bookNumber(a.exam)
    if (testNumber(a.exam) !== testNumber(b.exam)) return (testNumber(a.exam) || 0) - (testNumber(b.exam) || 0)
    return a.index - b.index
  })
  return [...cambridge.map(entry => entry.exam), ...others.map(entry => entry.exam)]
}

// 印刷套号：Cambridge 12 的存储索引 1–4 对应书内印刷 Test 5–8；
// 试卷 id 与筛选/排序仍用存储索引，只把展示标题换成印刷号（标题已是印刷号则原样保留）。
function paperDisplayTitle(exam) {
  const title = typeof exam?.title === 'string' ? exam.title.trim() : ''
  const book = bookNumber(exam)
  const test = testNumber(exam)
  if (book === 12 && test != null && test >= 1 && test <= 4) {
    const printed = test + 4
    const match = title.match(/Test\s*(\d+)/i)
    if (match) {
      const shown = Number(match[1])
      if (shown === printed) return title
      if (shown === test) return title.replace(/Test\s*\d+/i, `Test ${printed}`)
      return title
    }
    return title ? `${title} · Test ${printed}` : `Cambridge 12 · Test ${printed}`
  }
  return title || exam?.id || ''
}

// 行内唯一线索：优先阅读 Passage 1 的文章标题，其次听力 Part 1 标题；
// 都缺席时才回退来源标注，避免每行重复品牌 / 题量 / 时长。
function rowClue(exam) {
  const clean = value => (typeof value === 'string' ? value.trim() : '')
  const title = paperDisplayTitle(exam)
  const passageTitle = clean(exam?.reading?.passages?.[0]?.title)
  if (passageTitle && passageTitle !== title) return passageTitle
  const partTitle = clean(exam?.listening?.parts?.[0]?.title)
  if (partTitle && partTitle !== title) return partTitle
  const origin = clean(exam?.originLabel) || (exam?.isSyntheticSample ? '原创合成样卷' : '')
  if (origin && !title.includes(origin)) return origin
  return ''
}

export default function FullExamHome() {
  const [searchParams, setSearchParams] = useSearchParams()
  // 深链接只在挂载时读一次作为初始直达（参数变化时由下方 effect 按新 key 再读一次）；
  // 书架点击以 replace 回写规范化参数，返回时只清除 paper/section 两个参数。
  const [deepLink] = useState(() => parseDeepLink(searchParams))
  const handledDeepLinkKey = useRef(deepLink?.key || '')
  const [activeExam, setActiveExam] = useState(() => (deepLink?.section === 'full' ? deepLink.exam : null))
  const [singlePaper, setSinglePaper] = useState(() =>
    deepLink && deepLink.section !== 'full'
      ? { exam: deepLink.exam, section: deepLink.section, initialIndex: deepLink.initialIndex }
      : null,
  )
  const [recoverId, setRecoverId] = useState('')
  const [bookTab, setBookTab] = useState('all')

  const bundledPapers = useMemo(() => {
    const list = Array.isArray(BUNDLED_PAPERS) ? BUNDLED_PAPERS.filter(hasRealQuestions) : []
    return sortBundledPapers(list)
  }, [])

  const books = useMemo(() => {
    const present = [...new Set(bundledPapers.map(bookNumber).filter(book => book != null))]
    return present.sort((a, b) => b - a)
  }, [bundledPapers])

  const hasPaired = useMemo(() => bundledPapers.some(isPairedPractice), [bundledPapers])

  // 按篇注册表缺席旧 mock 时退回空表；目录实际条目由 LocalUnitPicker 同一门禁枚举，
  // 页签只在真有可练材料时出现（按篇卷与精选逐部分合计）。
  const unitPapers = useMemo(() => (Array.isArray(UNIT_PAPERS) ? UNIT_PAPERS : []), [])
  const hasUnitCatalogue = useMemo(() => {
    try {
      return buildLocalUnitEntries(unitPapers, bundledPapers).length > 0
    } catch {
      return false
    }
  }, [unitPapers, bundledPapers])

  const isUnitsTab = bookTab === 'units'
  const isAllTab = bookTab === 'all'
    || (bookTab !== 'paired' && !isUnitsTab && !books.includes(Number(bookTab)))

  const filteredPapers = useMemo(() => {
    if (isUnitsTab) return []
    if (bookTab === 'paired') return bundledPapers.filter(isPairedPractice)
    if (bookTab === 'all' || !books.includes(Number(bookTab))) return bundledPapers
    return bundledPapers.filter(exam => bookNumber(exam) === Number(bookTab))
  }, [bundledPapers, bookTab, books, isUnitsTab])

  // 书架点击：先登记已处理 key（参数 effect 不会重复开），再 replace 写入规范参数，
  // 其它查询参数原样保留。导入卷不走此路径（其 blob 音频无法跨刷新恢复）。
  const persistDeepLink = useCallback((paperId, section, initialIndex) => {
    const hasIndex = Number.isInteger(initialIndex) && initialIndex >= 0
    handledDeepLinkKey.current = `${paperId}:${section}:${hasIndex ? initialIndex : ''}`
    const next = new URLSearchParams(searchParams)
    next.delete('paper')
    next.delete('section')
    next.delete('index')
    next.set('paper', paperId)
    next.set('section', section)
    if (hasIndex) next.set('index', String(initialIndex))
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const paperParam = searchParams.get('paper') || ''
  const sectionParam = searchParams.get('section') || ''

  // 组件挂载期间被站内链接改到新深链接时，按新 key 打开一次；同一 key 不重复触发，
  // 页面内 onBack 返回书架后也不会因参数未变而自动重开。
  useEffect(() => {
    if (!paperParam || !sectionParam) return
    const parsed = parseDeepLink(searchParams)
    const key = parsed?.key || `${paperParam}:${sectionParam}:`
    if (key === handledDeepLinkKey.current) return
    handledDeepLinkKey.current = key
    if (!parsed) return
    setRecoverId('')
    if (parsed.section === 'full') {
      setSinglePaper(null)
      setActiveExam(parsed.exam)
    } else {
      setActiveExam(null)
      setSinglePaper({ exam: parsed.exam, section: parsed.section, initialIndex: parsed.initialIndex })
    }
  }, [paperParam, sectionParam, searchParams])

  const applySnapshot = useCallback(snapshot => {
    const attempts = normalizeAttempts(snapshot)
    if (!attempts.length) return
    const running = attempts.find(attempt => attempt.status === 'running')
    if (running) {
      const match = resolveExamById(running.examId)
      if (match) {
        setSinglePaper(null)
        setActiveExam(match)
      } else {
        // 未导入的套题：交给 FullPaperImport 按 resumeId 恢复，绝不退回别的卷。
        setRecoverId(running.examId)
      }
      return
    }
    // 已交卷（finished）也要在刷新后恢复：可解析的卷直接挂载 runner，
    // ExamRunner 会按 examId 恢复快照并展示成绩页，不会重新开考。
    const finished = attempts.find(attempt => attempt.status === 'finished')
    if (finished) {
      const match = resolveExamById(finished.examId)
      if (match) {
        setSinglePaper(null)
        setActiveExam(match)
      } else {
        setRecoverId(finished.examId)
      }
    }
  }, [])

  useEffect(() => {
    // 显式深链接优先：跳过快照自动恢复（存档数据本身不清除，返回书架后仍可继续）。
    if (deepLink) return undefined
    let cancelled = false
    try {
      Promise.resolve(loadSnapshot())
        .then(snapshot => {
          if (!cancelled) applySnapshot(snapshot)
        })
        .catch(() => {
          // 无快照 / conductor 未就绪时不拦截首页，正常展示试卷架。
        })
    } catch {
      // 同步抛错同样不拦截首页。
    }
    return () => {
      cancelled = true
    }
  }, [applySnapshot, deepLink])

  const examIsActive = Boolean(activeExam || singlePaper)
  // 用 useLayoutEffect：runner / 单科页挂载的同一帧、绘制之前就同步 examActive，
  // 否则被动 useEffect 晚一拍，恢复场景下工具栏/侧栏会短暂可见。
  useLayoutEffect(() => {
    if (!examIsActive || typeof document === 'undefined') return undefined
    document.documentElement.dataset.examActive = 'true'
    // Shell 同时监听 window 与 document，两边都通知，避免工具栏/侧栏残留。
    window.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: true } }))
    document.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: true } }))
    return () => {
      delete document.documentElement.dataset.examActive
      window.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: false } }))
      document.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: false } }))
    }
  }, [examIsActive])

  const handleOpenFull = useCallback(exam => {
    const canonical = canonicalExam(exam)
    if (!canonical || typeof canonical !== 'object' || !canonical.id) return
    // 标准整卷须有写作任务；无写作时只有可信完整听读连考卷可走整卷入口，
    // 其余无写作卷（部分导入等）绝不在此放行（导入卷走 handleImportSelect 原路径）。
    if (!writingTaskCount(canonical) && !isTrustedPaired(canonical)) return
    setRecoverId('')
    setSinglePaper(null)
    setActiveExam(canonical)
    persistDeepLink(canonical.id, 'full')
  }, [persistDeepLink])

  const handleOpenSingle = useCallback((exam, section, initialIndex) => {
    if (!SINGLE_SECTIONS.has(section)) return
    const canonical = canonicalExam(exam)
    if (!canonical || typeof canonical !== 'object' || !canonical.id) return
    if (section === 'writing' && !writingTaskCount(canonical)) return
    const normalizedIndex = Number.isInteger(initialIndex) && initialIndex >= 0 ? initialIndex : undefined
    setRecoverId('')
    setActiveExam(null)
    setSinglePaper({
      exam: canonical,
      section,
      initialIndex: normalizedIndex,
    })
    persistDeepLink(canonical.id, section, normalizedIndex)
  }, [persistDeepLink])

  // 分篇命中：按篇卷以自身（getBundledPaper 精确对象）打开 index 0；
  // 精选逐部分以父卷打开，initialIndex 为该部分在本科数组中的零基下标。
  const handleOpenUnit = useCallback(entry => {
    const exam = entry?.exam
    const section = entry?.section
    if (!exam || typeof exam !== 'object' || !exam.id || !SINGLE_SECTIONS.has(section) || section === 'writing') return
    if (exam.kind === 'unit') {
      const declared = unitDeclaredSection(exam)
      if (!declared || section !== declared) return
    }
    const initialIndex = Number.isInteger(entry?.initialIndex) && entry.initialIndex >= 0
      ? entry.initialIndex
      : 0
    handleOpenSingle(exam, section, initialIndex)
  }, [handleOpenSingle])

  // 只卸载 runner / 单科页，不触碰任何作答数据；真正恢复/放弃由 conductor 与 runner 决定。
  // 返回书架只清除 paper/section/index 三参（其它参数保留、replace 不增历史），
  // 已交卷的单科就此停留在书架，不会因参数未变被强制重新进入。
  const handleBack = useCallback(() => {
    setActiveExam(null)
    setSinglePaper(null)
    if (!searchParams.has('paper') && !searchParams.has('section') && !searchParams.has('index')) return
    const next = new URLSearchParams(searchParams)
    next.delete('paper')
    next.delete('section')
    next.delete('index')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const handleQuickStart = useCallback(() => handleOpenFull(C14_T1_SAMPLE_EXAM), [handleOpenFull])

  // 导入卷原样交给 runner：它带着本次导入的本地音频对象地址，
  // 不做内置卷的身份替换（同 id 的伪造导入也绝不能被换成内置卷冒充恢复）。
  const handleImportSelect = useCallback(exam => {
    if (!exam || typeof exam !== 'object' || !exam.id) return
    setRecoverId('')
    setSinglePaper(null)
    setActiveExam(exam)
  }, [])

  // Blob URL 生命周期：导入卷的音频 URL 是 loadImportedPaper 现场创建的 objectURL。
  // 只在明确离开（退出 runner、切换卷或整页卸载）时回收；挂载期间绝不 revoke，
  // 否则刷新前的播放会中断。revokeExamAudioUrls 只处理 blob: 前缀，样板卷静态路径不受影响。
  useEffect(() => {
    return () => {
      if (activeExam) revokeExamAudioUrls(activeExam)
      if (singlePaper?.exam) revokeExamAudioUrls(singlePaper.exam)
    }
  }, [activeExam, singlePaper])

  if (activeExam) {
    return (
      <div className="fex-stage" data-testid="fex-stage">
        <ExamRunner exam={activeExam} onBack={handleBack} />
      </div>
    )
  }

  if (singlePaper) {
    return (
      <div className="fex-stage" data-testid="fex-stage">
        <PaperSection
          exam={singlePaper.exam}
          section={singlePaper.section}
          initialIndex={singlePaper.initialIndex}
          onBack={handleBack}
        />
      </div>
    )
  }

  const longExam = LONG_SAMPLE && hasRealQuestions(LONG_SAMPLE) ? LONG_SAMPLE : null

  function renderRow(exam, { isLongRow = false } = {}) {
    const clue = rowClue(exam)
    const canWriting = Boolean(writingTaskCount(exam))
    // 整卷入口共用同一只读整卷进度（readFullProgress，不写键）：
    // 可信完整听读卷（无写作）保留「听读连考」文案；标准完整卷在未练 / 进行中 / 已交卷
    // 分别显示「整套开考 / 继续模考 / 查看整卷解析」。不可信的无写作卷不渲染该入口。
    const trustedPaired = !canWriting && isTrustedPaired(exam)
    const canFull = canWriting || trustedPaired
    const fullProgress = canFull ? readFullProgress(exam.id) : 'none'
    const fullLabel = trustedPaired
      ? (fullProgress === 'running' ? '听读连考 · 继续' : fullProgress === 'finished' ? '听读连考 · 查看解析' : '听读连考')
      : (fullProgress === 'running' ? '继续模考' : fullProgress === 'finished' ? '查看整卷解析' : '整套开考')
    // 每次渲染实时读单科隔离键：返回书架后已交卷分数立刻刷新，不吃旧缓存。
    const listeningProgress = sectionProgress(exam, 'listening')
    const readingProgress = sectionProgress(exam, 'reading')
    const writingProgress = sectionProgress(exam, 'writing')
    const fullButton = (
      <button
        type="button"
        className="fex-row-btn fex-row-btn--full"
        data-testid={isLongRow ? 'fex-start-long' : `paper-${exam.id}-full`}
        data-progress={canFull ? fullProgress : undefined}
        onClick={() => handleOpenFull(exam)}
      >
        {fullLabel}
      </button>
    )
    return (
      <section key={exam.id} className="fex-row" data-testid={`paper-row-${exam.id}`}>
        <div className="fex-row-title">
          <h2>{paperDisplayTitle(exam)}</h2>
          {clue && <p className="fex-row-clue">{clue}</p>}
          {isLongRow && (
            <>
              <p className="fex-disclaimer" data-testid="fex-disclaimer">
                海岸与城市与快速体验为 100% 原创合成样卷，非剑桥官方真题。
              </p>
              <p className="fex-quick-line">
                <span>精简时长体验</span>
                <button
                  type="button"
                  className="fex-quick-btn"
                  data-testid="fex-start-quick"
                  disabled={!C14_T1_SAMPLE_EXAM}
                  onClick={handleQuickStart}
                >
                  快速体验
                </button>
              </p>
            </>
          )}
        </div>
        <div className="fex-row-actions">
          <button
            type="button"
            className="fex-row-btn"
            data-testid={`paper-${exam.id}-listening`}
            data-progress={listeningProgress.kind}
            onClick={() => handleOpenSingle(exam, 'listening')}
          >
            {listeningProgress.text}
          </button>
          <button
            type="button"
            className="fex-row-btn"
            data-testid={`paper-${exam.id}-reading`}
            data-progress={readingProgress.kind}
            onClick={() => handleOpenSingle(exam, 'reading')}
          >
            {readingProgress.text}
          </button>
          {canWriting && (
            <button
              type="button"
              className="fex-row-btn"
              data-testid={`paper-${exam.id}-writing`}
              data-progress={writingProgress.kind}
              onClick={() => handleOpenSingle(exam, 'writing')}
            >
              {writingProgress.text}
            </button>
          )}
          {canFull && (isLongRow ? (
            // 旧版整卷入口 fex-start-full 与新约定 paper-<id>-full 并存：
            // 同一按钮只能有一个 data-testid，外层别名仅在点击落在别名本身时转发。
            <span
              className="fex-row-alias"
              data-testid="fex-start-full"
              onClick={event => {
                if (event.target === event.currentTarget) handleOpenFull(exam)
              }}
            >
              <span
                className="fex-row-alias"
                data-testid={`paper-${exam.id}-full`}
                onClick={event => {
                  if (event.target === event.currentTarget) handleOpenFull(exam)
                }}
              >
                {fullButton}
              </span>
            </span>
          ) : (
            fullButton
          ))}
        </div>
      </section>
    )
  }

  // 整卷计数只数当前可见整卷行 + 原创长卷（全部页签）；按篇卷永不计入。
  const visibleCount = filteredPapers.length + (longExam && isAllTab ? 1 : 0)

  return (
    <main className="fex-home" data-testid="fex-home">
      <div className="fex-shelf-head">
        <h1>选择试卷</h1>
        {!isUnitsTab && visibleCount > 0 && (
          <p className="fex-count">共 {visibleCount} 套本地试卷</p>
        )}
      </div>

      {(books.length > 0 || hasPaired || hasUnitCatalogue) && (
        <div className="fex-tabs" role="group" aria-label="筛选本地试卷">
          <button
            type="button"
            className="fex-tab"
            data-testid="fex-book-tab-all"
            aria-pressed={isAllTab}
            onClick={() => setBookTab('all')}
          >
            全部试卷
          </button>
          {books.map(book => (
            <button
              key={book}
              type="button"
              className="fex-tab"
              data-testid={`fex-book-tab-${book}`}
              aria-pressed={Number(bookTab) === book}
              onClick={() => setBookTab(book)}
            >
              {`剑${book}`}
            </button>
          ))}
          {hasPaired && (
            <button
              type="button"
              className="fex-tab"
              data-testid="fex-book-tab-paired"
              aria-pressed={bookTab === 'paired'}
              onClick={() => setBookTab('paired')}
            >
              精选听读
            </button>
          )}
          {hasUnitCatalogue && (
            <button
              type="button"
              className="fex-tab"
              data-testid="fex-book-tab-units"
              aria-pressed={isUnitsTab}
              onClick={() => setBookTab('units')}
            >
              分篇练习
            </button>
          )}
        </div>
      )}

      {recoverId && (
        <section className="fex-recover" data-testid="fex-recover">
          <h2>检测到未恢复的整卷记录</h2>
          <p>
            上次的试卷（{recoverId}）尚未导入本机，可能是进行中的作答或已交卷的成绩。
            请在下方重新导入该套题以恢复进度或查看成绩；已保存的数据不会被清除，
            在此之前不会开始任何新卷。
          </p>
        </section>
      )}

      {!isUnitsTab && bundledPapers.length > 0 && (
        <div className="fex-cols" aria-hidden="true">
          <span className="fex-cols-title">试卷</span>
          <div className="fex-cols-actions">
            <span>听力</span>
            <span>阅读</span>
            <span>写作</span>
            <span />
          </div>
        </div>
      )}

      {isUnitsTab ? (
        <LocalUnitPicker units={unitPapers} pairedPapers={bundledPapers} onOpen={handleOpenUnit} />
      ) : (
        <div className="fex-rows">
          {filteredPapers.map(exam => renderRow(exam))}
          {filteredPapers.length === 0 && bundledPapers.length > 0 && (
            <p className="fex-empty">该册暂无试卷</p>
          )}
          {bundledPapers.length === 0 && <p className="fex-empty">本地试卷暂未收录</p>}
          {longExam && isAllTab && renderRow(longExam, { isLongRow: true })}
        </div>
      )}

      <section className="fex-import" data-testid="fex-import-slot">
        <details
          className="fex-import-details"
          data-testid="fex-import-details"
          open={recoverId ? true : undefined}
        >
          <summary className="fex-import-title">本地导入</summary>
          <p className="fex-import-sub">导入已保存的结构化试卷与本地音频后，即可在此整卷开考。</p>
          <FullPaperImport resumeId={recoverId || undefined} onSelect={handleImportSelect} />
        </details>
      </section>
    </main>
  )
}
