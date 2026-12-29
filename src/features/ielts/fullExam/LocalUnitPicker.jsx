/**
 * LocalUnitPicker — 「分篇练习」目录（FullExamHome 的 units 页签内容）。
 *
 * 目录只来自两类真实材料，绝不凭纯标题造行：
 * - UNIT_PAPERS 按篇卷：每卷恰一科一片，打开 index 0；
 * - 精选听读（kind=paired）父卷的每一真实听力 Part / 阅读 Passage：
 *   点击时以父卷 + 该部分零基下标 initialIndex 交给 PaperSection。
 * 搜索覆盖英文/中文标题与别名字段（title/subtitle/detail/sourceTitle/
 * originalTitle/titleCn/topic/aliases 等）；可按听力/阅读与 Part 筛选；
 * 每页只渲染 30 行，400 篇目录也不卡顿。每行须有真实部分对象（且题目
 * 数组非空，或单部分卷带总题数），空候选一律不占行。
 * props（均可选，缺省读 paperLibrary 注册表）：
 *   units / unitPapers、pairedPapers / papers / bundledPapers、
 *   onOpen(entry)（兼容 onSelect / onEnter），entry 含 exam/section/initialIndex。
 */
import { useMemo, useState } from 'react'
import { BUNDLED_PAPERS, UNIT_PAPERS } from './paperLibrary.js'
import './LocalUnitPicker.css'

export const LOCAL_UNIT_PAGE_SIZE = 30

const SECTION_LABELS = { listening: '听力', reading: '阅读' }
const SECTION_GROUPS = { listening: 'parts', reading: 'passages' }

function cleanText(value) {
  if (typeof value === 'string') return value.trim()
  if (value == null) return ''
  return String(value).trim()
}

function firstText(owner, fields) {
  for (const field of fields) {
    const text = cleanText(owner?.[field])
    if (text) return text
  }
  return ''
}

function distinctTexts(values) {
  const seen = new Set()
  const out = []
  for (const value of values) {
    const text = cleanText(value)
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

function normalizeSearchText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\s\-_·,，。.:：;；'"“”‘’()（）【】[\]<>《》/\\|]+/g, '')
}

function isPairedPractice(exam) {
  if (!exam || typeof exam !== 'object') return false
  if (exam.kind === 'paired') return true
  if (exam.originLabel === '精选听读') return true
  return /^j\d+$/i.test(String(exam.id || ''))
}

function groupList(exam, section) {
  const groups = exam?.[section]?.[SECTION_GROUPS[section]]
  return Array.isArray(groups) ? groups : []
}

function unitSection(exam) {
  if (exam?.section === 'listening' || exam?.section === 'reading') return exam.section
  const hasListening = Boolean(exam?.listening) && groupList(exam, 'listening').length > 0
  const hasReading = Boolean(exam?.reading) && groupList(exam, 'reading').length > 0
  if (hasListening === hasReading) return null
  return hasListening ? 'listening' : 'reading'
}

function materialPartNumber(material, fallbackIndex) {
  for (const candidate of [material?.originalPart, material?.part]) {
    const num = Number(candidate)
    if (Number.isInteger(num) && num > 0) return num
  }
  return fallbackIndex + 1
}

// 真实部分门禁：部分对象须存在；题目数组若给出须非空，单部分卷可用总题数佐证。
function materialPresentable(exam, section, material) {
  if (!material || typeof material !== 'object' || Array.isArray(material)) return false
  if (Array.isArray(material.questions)) {
    if (material.questions.length > 0) return true
    const total = Number(exam?.[section]?.totalQuestions)
    return groupList(exam, section).length === 1 && Number.isFinite(total) && total > 0
  }
  const total = Number(exam?.[section]?.totalQuestions)
  return Number.isFinite(total) && total > 0
}

function materialQuestionCount(exam, section, material) {
  if (Array.isArray(material?.questions) && material.questions.length > 0) return material.questions.length
  if (groupList(exam, section).length === 1) {
    const total = Number(exam?.[section]?.totalQuestions)
    if (Number.isFinite(total) && total > 0) return total
  }
  return null
}

// 与书架同一只读口径：PaperSection 隔离键按 entry 类型精确取值。
// - 精选逐部分（entry.kind==='paired'）只读 `...:<id>:<section>:slice<index>`
//   （index 为 entry.initialIndex 零基下标），绝不回退整卷单科键；
// - 按篇（kind==='unit'）沿用既有整科键 `...:<id>:<section>`。
// 快照内 version/examId/section/sliceIndex 任一不符按无进度处理，绝不把别卷/别篇进度标到本行。
const SINGLE_SNAPSHOT_PREFIX = 'irl-paper-single:v1:'

function entrySnapshotTarget(entry) {
  const examId = entry?.exam?.id
  const section = entry?.section
  if (!examId || (section !== 'listening' && section !== 'reading')) return null
  if (entry.kind === 'paired') {
    const index = entry.initialIndex
    if (!Number.isInteger(index) || index < 0) return null
    return {
      examId,
      section,
      sliceIndex: index,
      key: `${SINGLE_SNAPSHOT_PREFIX}${examId}:${section}:slice${index}`,
    }
  }
  return {
    examId,
    section,
    sliceIndex: null,
    key: `${SINGLE_SNAPSHOT_PREFIX}${examId}:${section}`,
  }
}

function readEntryProgress(entry) {
  const target = entrySnapshotTarget(entry)
  if (!target) return null
  let parsed
  try {
    const raw = globalThis.localStorage?.getItem(target.key)
    parsed = raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
  if (
    !parsed || typeof parsed !== 'object'
    || parsed.version !== 1
    || parsed.examId !== target.examId
    || parsed.section !== target.section
    || !['running', 'paused', 'finished'].includes(parsed.phase)
    || (target.sliceIndex != null && parsed.sliceIndex !== target.sliceIndex)
  ) {
    return null
  }
  if (parsed.phase !== 'finished') return { kind: 'running', text: '继续' }
  const results = parsed.results
  if (
    results && typeof results === 'object' && !Array.isArray(results)
    && results.correct != null && results.total != null
    && Number.isFinite(Number(results.correct)) && Number.isFinite(Number(results.total))
  ) {
    const correct = Number(results.correct)
    const total = Number(results.total)
    return { kind: 'finished', text: `查看解析·${correct}/${total}`, correct, total }
  }
  return { kind: 'finished', text: '查看解析' }
}

function partLabel(section, partNumber) {
  return section === 'listening' ? `Part ${partNumber}` : `Passage ${partNumber}`
}

function buildEntry({ exam, section, material, index, kind }) {
  const partNumber = materialPartNumber(material, index)
  const count = materialQuestionCount(exam, section, material)
  const examTitle = cleanText(exam.title)
  const primaryUnit = cleanText(exam.title) || firstText(material, ['title', 'sourceTitle', 'originalTitle', 'titleCn'])
  const primaryPaired = firstText(material, ['title', 'sourceTitle', 'originalTitle', 'titleCn'])
    || (examTitle ? `${examTitle} · ${SECTION_LABELS[section]} ${partLabel(section, partNumber)}` : `${SECTION_LABELS[section]} ${partLabel(section, partNumber)}`)
  const title = kind === 'unit' ? (primaryUnit || primaryPaired) : primaryPaired
  const detailTexts = kind === 'unit'
    ? distinctTexts([
        cleanText(exam.subtitle),
        cleanText(exam.detail),
        cleanText(material.title),
        cleanText(material.subtitle),
        cleanText(material.detail),
        cleanText(material.sourceTitle),
        cleanText(material.originalTitle),
        cleanText(material.titleCn),
        cleanText(material.topic),
      ]).filter(text => text !== title)
    : distinctTexts([
        cleanText(material.title),
        cleanText(material.sourceTitle),
        cleanText(material.originalTitle),
        cleanText(material.titleCn),
        cleanText(material.topic),
      ]).filter(text => text !== title)
  const metaTexts = distinctTexts(kind === 'unit'
    ? [SECTION_LABELS[section], partLabel(section, partNumber), count ? `${count} 题` : '', '按篇练习']
    : [examTitle, SECTION_LABELS[section], partLabel(section, partNumber), count ? `${count} 题` : ''])
  // 搜索串：标题/别名字段与科别、篇号别名写法一并拼入（listening / 阅读 / Part 2 / 第2部分）。
  const searchable = [
    ...distinctTexts([
      examTitle,
      cleanText(exam.subtitle),
      cleanText(exam.detail),
      cleanText(exam.source),
      cleanText(material.title),
      cleanText(material.subtitle),
      cleanText(material.detail),
      cleanText(material.sourceTitle),
      cleanText(material.originalTitle),
      cleanText(material.titleCn),
      cleanText(material.topic),
      cleanText(material.sourceId),
      ...(Array.isArray(exam.aliases) ? exam.aliases.map(cleanText) : []),
      ...(Array.isArray(material.aliases) ? material.aliases.map(cleanText) : []),
      section,
      SECTION_LABELS[section],
      partLabel(section, partNumber),
      `Part ${partNumber}`,
      `第${partNumber}部分`,
      `第${partNumber}篇`,
      kind === 'unit' ? '按篇练习' : '精选听读',
    ]),
  ].join(' ')
  return {
    key: `${exam.id}:${section}:${index}`,
    exam,
    section,
    initialIndex: index,
    index,
    partNumber,
    kind,
    material,
    title,
    detail: detailTexts.join(' · '),
    meta: metaTexts.join(' · '),
    searchText: normalizeSearchText(searchable),
  }
}

export function buildLocalUnitEntries(units, pairedPapers) {
  const entries = []
  const seen = new Set()
  const push = entry => {
    if (seen.has(entry.key)) return
    seen.add(entry.key)
    entries.push(entry)
  }
  const unitList = Array.isArray(units) ? units : []
  for (const exam of unitList) {
    if (!exam || typeof exam !== 'object' || typeof exam.id !== 'string' || !exam.id) continue
    const section = unitSection(exam)
    if (!section) continue
    const material = groupList(exam, section)[0]
    if (!materialPresentable(exam, section, material)) continue
    push(buildEntry({ exam, section, material, index: 0, kind: 'unit' }))
  }
  const pairedList = Array.isArray(pairedPapers) ? pairedPapers : []
  for (const exam of pairedList) {
    if (!isPairedPractice(exam)) continue
    for (const section of ['listening', 'reading']) {
      groupList(exam, section).forEach((material, index) => {
        if (!materialPresentable(exam, section, material)) return
        push(buildEntry({ exam, section, material, index, kind: 'paired' }))
      })
    }
  }
  return entries
}

export default function LocalUnitPicker({
  units,
  unitPapers,
  pairedPapers,
  papers,
  bundledPapers,
  onOpen,
  onSelect,
  onEnter,
}) {
  const [query, setQuery] = useState('')
  const [sectionFilter, setSectionFilter] = useState('all')
  const [partFilter, setPartFilter] = useState('all')
  const [page, setPage] = useState(1)

  const entries = useMemo(() => buildLocalUnitEntries(
    units ?? unitPapers ?? (Array.isArray(UNIT_PAPERS) ? UNIT_PAPERS : []),
    pairedPapers ?? papers ?? bundledPapers ?? (Array.isArray(BUNDLED_PAPERS) ? BUNDLED_PAPERS : []),
  ), [units, unitPapers, pairedPapers, papers, bundledPapers])

  const filtered = useMemo(() => {
    const tokens = query.trim().split(/\s+/).map(normalizeSearchText).filter(Boolean)
    return entries.filter(entry => {
      if (sectionFilter !== 'all' && entry.section !== sectionFilter) return false
      if (partFilter !== 'all' && `${entry.section}-${entry.partNumber}` !== partFilter) return false
      if (tokens.length && !tokens.every(token => entry.searchText.includes(token))) return false
      return true
    })
  }, [entries, query, sectionFilter, partFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / LOCAL_UNIT_PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageEntries = filtered.slice((currentPage - 1) * LOCAL_UNIT_PAGE_SIZE, currentPage * LOCAL_UNIT_PAGE_SIZE)
  const handleOpen = onOpen ?? onSelect ?? onEnter

  function changeQuery(value) {
    setQuery(value)
    setPage(1)
  }

  function changeSection(next) {
    setSectionFilter(next)
    setPage(1)
    // 科别与已选 Part 不匹配时退回全部分篇，避免空目录误导。
    if (next !== 'all' && partFilter !== 'all' && !partFilter.startsWith(`${next}-`)) setPartFilter('all')
  }

  return (
    <section className="local-unit-picker" data-testid="local-unit-picker" aria-label="分篇练习">
      <div className="lu-controls">
        <div className="lu-search">
          <input
            type="search"
            className="lu-search-input"
            data-testid="local-unit-search"
            aria-label="搜索分篇练习标题"
            placeholder="搜索标题（英文 / 中文）"
            value={query}
            onChange={event => changeQuery(event.target.value)}
          />
          {query && (
            <button
              type="button"
              className="lu-btn"
              data-testid="local-unit-clear-search"
              onClick={() => changeQuery('')}
            >
              清除搜索
            </button>
          )}
        </div>
        <div className="lu-filter-group" role="group" aria-label="按科筛选">
          {[['all', '全部'], ['listening', '听力'], ['reading', '阅读']].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="lu-btn"
              data-testid={`local-unit-section-${value}`}
              aria-pressed={sectionFilter === value}
              onClick={() => changeSection(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="lu-part-filter">
          <span>篇目</span>
          <select
            className="lu-part-select"
            data-testid="local-unit-part-filter"
            aria-label="按 Part 筛选"
            value={partFilter}
            onChange={event => { setPartFilter(event.target.value); setPage(1) }}
          >
            <option value="all">全部 Part</option>
            {[1, 2, 3, 4].map(num => (
              <option key={`listening-${num}`} value={`listening-${num}`}>{`听力 Part ${num}`}</option>
            ))}
            {[1, 2, 3].map(num => (
              <option key={`reading-${num}`} value={`reading-${num}`}>{`阅读 Passage ${num}`}</option>
            ))}
          </select>
        </label>
      </div>

      <p className="lu-count" data-testid="local-unit-count">
        {filtered.length === entries.length
          ? `共 ${entries.length} 篇可练习`
          : `共 ${filtered.length} 篇（全部 ${entries.length} 篇）`}
      </p>

      {pageEntries.length > 0 ? (
        <ul className="lu-list">
          {pageEntries.map(entry => {
            const progress = readEntryProgress(entry)
            const actionLabel = progress?.text ?? '开始练习'
            const rowTestId = `local-unit-${entry.exam.id}-${entry.section}-${entry.initialIndex}`
            return (
              <li key={entry.key} className="lu-item">
                <button
                  type="button"
                  className="lu-row"
                  data-testid={rowTestId}
                  data-exam-id={entry.exam.id}
                  data-section={entry.section}
                  data-initial-index={entry.initialIndex}
                  data-progress={progress?.kind ?? 'none'}
                  onClick={() => handleOpen?.(entry)}
                >
                  <span className="lu-row-main">
                    <span className="lu-row-title">{entry.title}</span>
                    {entry.detail && <span className="lu-row-detail">{entry.detail}</span>}
                    <span className="lu-row-meta">{entry.meta}</span>
                  </span>
                  <span
                    className="lu-row-action"
                    data-testid={`local-unit-action-${entry.exam.id}-${entry.section}-${entry.initialIndex}`}
                  >
                    {actionLabel}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="lu-empty" data-testid="local-unit-empty">没有匹配的分篇练习</p>
      )}

      {totalPages > 1 && (
        <div className="lu-pagination" data-testid="local-unit-pagination">
          <button
            type="button"
            className="lu-btn"
            data-testid="local-unit-prev-page"
            disabled={currentPage <= 1}
            onClick={() => setPage(p => Math.max(1, Math.min(p, totalPages) - 1))}
          >
            上一页
          </button>
          <span className="lu-page-info" data-testid="local-unit-page">
            {`第 ${currentPage} / ${totalPages} 页`}
          </span>
          <button
            type="button"
            className="lu-btn"
            data-testid="local-unit-next-page"
            disabled={currentPage >= totalPages}
            onClick={() => setPage(p => Math.min(totalPages, Math.min(p, totalPages) + 1))}
          >
            下一页
          </button>
        </div>
      )}
    </section>
  )
}
