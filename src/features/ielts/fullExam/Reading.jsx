// 雅思机考 · Reading 阶段组件（fullExam/ 子模块，自 web 原型移植）
// Props 契约（由共享外壳传入，保持原型不变）：
//   { exam, strict, data, patch, remaining, onComplete, paused, volume }
// data 形如 { answers:{[q.id]:string}, flags:{[q.id]:bool}, notes:{[q.id]:string},
//             marks:{[passageIndex]:[[start,end,colorIdx],...]}, index:0, split:50, size:17 }
// patch(partialObject) 为同步浅合并持久化；计时/交卷按钮归共享外壳所有，这里不重复渲染，
// 也不在 remaining 归零时自行 onComplete（截止与自动交卷由外壳唯一持有）。
// 题型适配器：除样卷 6 型（tfng/ynng/gap/summary/table/diagram 句式、matching、mcq、mcq-multi）外，
// 另含匹配家族（headings/information/features/endings → 下拉选择）、补全家族
// （sentence-completion/short-answer/note-completion/flow-chart → 文本框或词库下拉）、
// 结构化表格题（q.table，控件内嵌单元格）、示意图标注题（q.svg，消毒后以 img data URI 渲染），
// 以及未知题型兜底文本框。作答值仍为字符串（字母/罗马数字/词），与 scoring.js 约定一致。
import { useEffect, useMemo, useRef, useState } from 'react'
import './Reading.css'
import NativeCompletion, { completionGroups } from './NativeCompletion.jsx'

const TFNG = ['TRUE', 'FALSE', 'NOT GIVEN']
const YNNG = ['YES', 'NO', 'NOT GIVEN']
const MARK_COLORS = ['#fde68a', '#bbf7d0', '#bfdbfe']

const MATCHING_TYPES = new Set(['matching-headings', 'matching-information', 'matching-features', 'matching-endings'])
const COMPLETION_TYPES = new Set(['gap', 'summary', 'table', 'diagram', 'sentence-completion', 'short-answer', 'note-completion', 'flow-chart'])

// 常见变体题型名归一化（样卷 6 型名保持原样不受影响）。
const TYPE_ALIASES = {
  heading: 'matching-headings',
  headings: 'matching-headings',
  'matching-heading': 'matching-headings',
  'match-headings': 'matching-headings',
  'list-of-headings': 'matching-headings',
  information: 'matching-information',
  'which-paragraph': 'matching-information',
  'locate-information': 'matching-information',
  feature: 'matching-features',
  features: 'matching-features',
  people: 'matching-features',
  'matching-people': 'matching-features',
  ending: 'matching-endings',
  endings: 'matching-endings',
  'sentence-endings': 'matching-endings',
  'matching-sentence-endings': 'matching-endings',
  sentence: 'sentence-completion',
  'complete-sentences': 'sentence-completion',
  'short-answers': 'short-answer',
  shortanswer: 'short-answer',
  'short answer': 'short-answer',
  note: 'note-completion',
  notes: 'note-completion',
  'notes-completion': 'note-completion',
  flowchart: 'flow-chart',
  'flow chart': 'flow-chart',
}
function normType(raw) {
  const s = String(raw ?? '').toLowerCase().trim()
  return TYPE_ALIASES[s] ?? s
}

const FALLBACK_INSTRUCTION = {
  tfng: 'Do the following statements agree with the information given in the reading passage? Choose TRUE, FALSE or NOT GIVEN.',
  ynng: 'Do the following statements agree with the claims of the writer? Choose YES, NO or NOT GIVEN.',
  matching: 'Match each item with the correct letter from the options.',
  mcq: 'Choose the correct letter A–D.',
  'mcq-multi': 'Choose TWO letters from the options.',
  gap: 'Complete the sentences. Choose NO MORE THAN ONE WORD AND/OR A NUMBER from the passage.',
  summary: 'Complete the summary. Choose NO MORE THAN TWO WORDS from the passage.',
  table: 'Complete the table below. Choose NO MORE THAN TWO WORDS from the passage.',
  diagram: 'Label the diagram below. Choose NO MORE THAN TWO WORDS from the passage.',
  'matching-headings': 'Choose the correct heading for each paragraph from the list of headings below.',
  'matching-information': 'Which paragraph contains the following information?',
  'matching-features': 'Match each statement with the correct person, place or feature from the options.',
  'matching-endings': 'Complete each sentence with the correct ending from the options.',
  'sentence-completion': 'Complete the sentences below. Choose NO MORE THAN TWO WORDS from the passage.',
  'short-answer': 'Answer the questions below. Choose NO MORE THAN THREE WORDS AND/OR A NUMBER from the passage.',
  'note-completion': 'Complete the notes below. Choose words from the passage or the word bank.',
  'flow-chart': 'Complete the flow chart below. Choose words from the passage or the word bank.',
}

const clampSplit = (n) => Math.min(80, Math.max(20, Math.round(n)))
// Body text never below 16px (readability floor on the exam screen); A− still works down to it.
const clampSize = (n) => Math.min(23, Math.max(16, Math.round(n)))

// 从 "A. xxx" / "i. xxx" 选项文本提取作答值；纯 "A" 选项按位置回退为字母。
function optionValue(option, i) {
  const m = String(option).match(/^([A-Z]+|[ivxl]+)[.)、:：\s]/)
  return m ? m[1] : String.fromCharCode(65 + i)
}

// q.svg / 内联图形安全过滤（去 script、foreignObject、on* 事件与 javascript: 协议）。
function sanitizeSvg(svg) {
  if (typeof svg !== 'string') return ''
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
}

// 导入的 SVG 一律不经 dangerouslySetInnerHTML 内联，而是消毒后编码为 img data URI：
// <img> 加载的 SVG 不执行脚本、不触发事件处理器，杜绝导入数据注入。
function svgToDataUri(svg) {
  const safe = sanitizeSvg(svg)
  if (!safe) return ''
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(safe)
}

// 题目配图（figureUrl）：只接受本地 data URL 栅格图（png/jpeg/gif/webp 的 base64），
// 绝不接受远程 URL、SVG data URI 或 javascript: 等外呼/可执行来源。
const FIGURE_URL_RE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=_-]+$/
function safeFigureUrl(url) {
  if (typeof url !== 'string') return ''
  const cleaned = url.trim().replace(/\s/g, '')
  return FIGURE_URL_RE.test(cleaned) ? cleaned : ''
}

// 题干/说明文本卫生：模板花括号与重复竖线不进 UI——{______} 还原为下划线空位，
// {(5)} / {{5}} / {5} 还原为 (5) 的题号引用，其余 {…} 取内文；**bold** / *italic*
// 以真实元素渲染，未配对的星号直接去掉（与 NativeCompletion 同口径）。
function cleanMarkers(text) {
  let s = String(text ?? '')
  s = s.replace(/\{\{\s*(\d+)\s*\}\}/g, '($1)')
  s = s.replace(/\{\s*(\(\d+\))\s*\}/g, '$1')
  s = s.replace(/\{(_+)\}/g, '$1')
  s = s.replace(/\{\s*(\d+)\s*\}/g, '($1)')
  s = s.replace(/\{([^{}]+)\}/g, '$1')
  s = s.replace(/\|{2,}/g, ' ')
  s = s.replace(/[{}]/g, '')
  return s
}

function plainClean(text) {
  return cleanMarkers(text).replace(/\*/g, '')
}

function renderItalic(segment, keyPrefix) {
  return String(segment).split(/\*([^*]+?)\*/g).map((part, i) => {
    if (i % 2 === 1) return <em key={keyPrefix + 'i' + i}>{part}</em>
    return part.replace(/\*/g, '')
  })
}

function InlineText({ text }) {
  return (
    <>
      {cleanMarkers(text).split(/\*\*([^*]+?)\*\*/g).map((part, i) => (
        i % 2 === 1
          ? <strong key={'b' + i}>{renderItalic(part, 'b' + i + '-')}</strong>
          : renderItalic(part, 's' + i + '-')
      ))}
    </>
  )
}

// 连续同组划分（与题头 instruction 的 newGroup 口径一致，并把 answerGroup 纳入组边界）：
// 组内共享的 options/wordBank 供组内缺该字段的题继承（如 matching 组只在首题列选项）；
// 同一 figureUrl 在组内只展示一次，不同组的同图可再次展示。
function buildPassageMeta(questions) {
  const list = Array.isArray(questions) ? questions : []
  const groups = []
  list.forEach((q, i) => {
    const prev = list[i - 1]
    const isNewGroup =
      !prev ||
      normType(prev?.type) !== normType(q?.type) ||
      String(prev?.instruction ?? '') !== String(q?.instruction ?? '') ||
      String(prev?.answerGroup ?? '') !== String(q?.answerGroup ?? '')
    if (isNewGroup) groups.push([])
    groups[groups.length - 1].push(i)
  })
  const meta = new Array(list.length).fill(null)
  for (const group of groups) {
    const firstWith = (key) => {
      const idx = group.find((i) => Array.isArray(list[i]?.[key]) && list[i][key].length > 0)
      return idx == null ? null : list[idx][key]
    }
    const groupOptions = firstWith('options')
    const groupWordBank = firstWith('wordBank')
    const seenFigures = new Set()
    for (const qIndex of group) {
      const q = list[qIndex]
      const figureUrl = safeFigureUrl(q?.figureUrl)
      const showFigureUrl = Boolean(figureUrl) && !seenFigures.has(figureUrl)
      if (showFigureUrl) seenFigures.add(figureUrl)
      meta[qIndex] = {
        effectiveOptions: Array.isArray(q?.options) && q.options.length > 0 ? q.options : groupOptions,
        effectiveWordBank: Array.isArray(q?.wordBank) && q.wordBank.length > 0 ? q.wordBank : groupWordBank,
        figureUrl,
        showFigureUrl,
      }
    }
  }
  return meta
}

function Response({ q, value, disabled, onAnswer }) {
  const type = normType(q.type)
  const textBox = (
    <input className="rx-input" type="text" autoComplete="off" spellCheck="false" maxLength={120}
      disabled={disabled} value={value} aria-label={'Answer ' + q.number}
      onChange={(e) => onAnswer(e.target.value)} />
  )
  if (type === 'tfng' || type === 'ynng') {
    const labels = type === 'tfng' ? TFNG : YNNG
    return (
      <div className="rx-inline" role="radiogroup" aria-label={'Answer ' + q.number}>
        {labels.map((lab) => (
          <label key={lab} className={'rx-choice' + (value === lab ? ' rx-picked' : '')}>
            <input type="radio" name={q.id} disabled={disabled} checked={value === lab}
              onChange={() => onAnswer(lab)} /> {lab}
          </label>
        ))}
      </div>
    )
  }
  // 匹配家族：每题一个下拉（真实机考同款交互）；无选项时退回文本框。
  if (MATCHING_TYPES.has(type)) {
    if (Array.isArray(q.options) && q.options.length) {
      const values = q.options.map(optionValue)
      return (
        <select className="rx-input" value={value} disabled={disabled} aria-label={'Answer ' + q.number}
          onChange={(e) => onAnswer(e.target.value)}>
          <option value="">— choose —</option>
          {q.options.map((opt, i) => <option key={i} value={values[i]}>{plainClean(opt)}</option>)}
        </select>
      )
    }
    return textBox
  }
  // 补全家族：有选项用下拉，有词库用词库下拉（值=词本身），否则文本框。
  if (COMPLETION_TYPES.has(type)) {
    if (Array.isArray(q.options) && q.options.length) {
      const values = q.options.map(optionValue)
      return (
        <select className="rx-input" value={value} disabled={disabled} aria-label={'Answer ' + q.number}
          onChange={(e) => onAnswer(e.target.value)}>
          <option value="">— choose —</option>
          {q.options.map((opt, i) => <option key={values[i]} value={values[i]}>{plainClean(opt)}</option>)}
        </select>
      )
    }
    if (Array.isArray(q.wordBank) && q.wordBank.length) {
      return (
        <select className="rx-input" value={value} disabled={disabled} aria-label={'Answer ' + q.number}
          onChange={(e) => onAnswer(e.target.value)}>
          <option value="">— choose —</option>
          {q.wordBank.map((w, i) => <option key={i} value={String(w)}>{plainClean(w)}</option>)}
        </select>
      )
    }
    return textBox
  }
  const multi = type === 'mcq-multi'
  const selected = String(value || '').split(',').filter(Boolean)
  const options = q.options ?? []
  // 未知题型 / 缺选项题型：兜底为文本框（旧行为渲染空组，无作答途径）。
  if (!options.length) return textBox
  const values = options.map(optionValue)
  return (
    <div className="rx-inline" role="group" aria-label={'Answer ' + q.number}>
      {options.map((opt, i) => {
        const v = values[i]
        const active = selected.includes(v)
        return (
          <label key={v} className={'rx-choice rx-block' + (active ? ' rx-picked' : '')}>
            <input type={multi ? 'checkbox' : 'radio'} name={q.id} disabled={disabled} checked={active}
              onChange={() => onAnswer(multi
                ? (active ? selected.filter((x) => x !== v) : [...selected, v]).sort().join(',')
                : v)} />
            {' '}<InlineText text={opt} />
          </label>
        )
      })}
    </div>
  )
}

// 结构化表格题：cell 为字符串（静态文本）或 { qid }（内嵌该题的作答控件）。
function QuestionTable({ table, questions, answers, disabled, onAnswer }) {
  const byId = new Map((questions ?? []).map((item) => [String(item.id), item]))
  const columns = Array.isArray(table?.columns) ? table.columns : []
  const rows = Array.isArray(table?.rows) ? table.rows : []
  return (
    <table className="rx-table">
      {columns.length > 0 && (
        <thead>
          <tr>{columns.map((c, i) => <th key={i} scope="col"><InlineText text={String(c ?? '')} /></th>)}</tr>
        </thead>
      )}
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {(Array.isArray(row) ? row : [row]).map((cell, c) => {
              const qid = cell && typeof cell === 'object' && cell.qid != null ? String(cell.qid) : null
              const ref = qid ? byId.get(qid) : null
              if (ref) {
                return (
                  <td key={c}>
                    <Response q={ref} value={answers[ref.id] ?? ''} disabled={disabled}
                      onAnswer={(v) => onAnswer(ref.id, v)} />
                  </td>
                )
              }
              const text = cell && typeof cell === 'object' ? String(cell.text ?? '') : String(cell ?? '')
              return <td key={c}><InlineText text={text} /></td>
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function Reading({
  exam,
  // eslint-disable-next-line no-unused-vars -- shell contract; header is now hint-free
  strict = false, data = {}, patch,
  // remaining / onComplete 仅为外壳 props 契约保留：截止计时与自动交卷由外壳唯一持有，
  // 本舞台不再在 remaining 归零时自行 onComplete（避免双重交卷）。
  // eslint-disable-next-line no-unused-vars -- 契约兼容，见上
  remaining = null, onComplete,
  paused = false, volume = 1,
}) {
  const passages = useMemo(() => exam?.reading?.passages ?? [], [exam])
  const total = useMemo(
    () => passages.reduce((n, p) => n + (p.questions?.length ?? 0), 0),
    [passages],
  )
  const safeIndex = Math.min(Math.max(Math.trunc(Number(data.index) || 0), 0), Math.max(passages.length - 1, 0))
  const passage = passages[safeIndex]
  const answers = data.answers ?? {}
  const flags = data.flags ?? {}
  const notes = data.notes ?? {}
  const marks = data.marks ?? {}
  const split = clampSplit(Number(data.split) || 50)
  const size = clampSize(Number(data.size) || 17)
  const set = patch ?? (() => {})

  const leftRef = useRef(null)
  const rightRef = useRef(null)
  const proseRef = useRef(null)
  const bodyRef = useRef(null)
  const scrollMemo = useRef({})
  const focusedQ = useRef(null)
  const dragging = useRef(false)
  const pendingJump = useRef(null)
  const [liveSplit, setLiveSplit] = useState(null)
  const [selection, setSelection] = useState(null) // 悬挂中的文字选区 [start, end]
  const [selRect, setSelRect] = useState(null) // 选区在视口中的位置（浮动工具条锚点）
  const [noteDraftOpen, setNoteDraftOpen] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')

  // 切换文章后恢复两个窗格各自的滚动位置。
  useEffect(() => {
    const left = leftRef.current
    const right = rightRef.current
    if (!left || !right) return
    const [a, b] = scrollMemo.current[safeIndex] ?? [0, 0]
    left.scrollTop = a
    right.scrollTop = b
  }, [safeIndex])

  // 悬挂选区是针对当前文章的偏移：切文后旧偏移作废，必须丢弃，避免高亮落到新文章。
  useEffect(() => {
    setSelection(null)
    setSelRect(null)
    setNoteDraftOpen(false)
    setNoteDraft('')
  }, [safeIndex])

  // 跨文章跳题：等新文章渲染提交后再滚动定位（外壳经 patch 异步更新 index）。
  useEffect(() => {
    if (!pendingJump.current) return
    const qid = pendingJump.current
    pendingJump.current = null
    requestAnimationFrame(() => {
      findQuestionEl(qid)?.scrollIntoView?.({ block: 'start' })
    })
  }, [safeIndex])

  function answer(qid, v) { set({ answers: { ...answers, [qid]: v } }) }
  function flag(qid) { set({ flags: { ...flags, [qid]: !flags[qid] } }) }
  function note(qid, v) { set({ notes: { ...notes, [qid]: v } }) }

  function keepScroll() {
    if (leftRef.current && rightRef.current) {
      scrollMemo.current[safeIndex] = [leftRef.current.scrollTop, rightRef.current.scrollTop]
    }
  }
  function go(i) {
    if (!passages[i] || i === safeIndex) return
    keepScroll()
    set({ index: i })
  }
  // 跳题定位：原生补全组的题没有独立题块，优先落到组内 {{n}} 空位本身，
  // 其余题仍落到 rxq-{id} 题块（原生组被跳过的题保留空锚点兜底）。
  function findQuestionEl(qid) {
    for (const el of document.querySelectorAll('.nc-blank[data-qid]')) {
      if (el.getAttribute('data-qid') === String(qid)) return el
    }
    return document.getElementById('rxq-' + qid)
  }

  function jump(qid) {
    const target = passages.findIndex((p) => p.questions?.some((q) => q.id === qid))
    if (target < 0) return
    const scrollTo = () => findQuestionEl(qid)?.scrollIntoView?.({ block: 'start' })
    if (target !== safeIndex) {
      keepScroll()
      pendingJump.current = qid
      set({ index: target })
    } else {
      scrollTo()
    }
  }

  function onKeyDown(e) {
    if (!e.altKey || paused) return
    const k = e.key.toLowerCase()
    if (k === '1' || k === '2' || k === '3') { e.preventDefault(); go(Number(k) - 1); return }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      go(safeIndex + (e.key === 'ArrowRight' ? 1 : -1))
      return
    }
    if (k === 'f' && focusedQ.current) { e.preventDefault(); flag(focusedQ.current) }
  }

  // —— 拖拽分隔条（拖动中走本地 state，松手才持久化）——
  function onDividerDown(e) {
    if (paused) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragging.current = true
    setLiveSplit(split)
  }
  function onDividerMove(e) {
    if (!dragging.current) return
    const rect = bodyRef.current?.getBoundingClientRect()
    const width = rect?.width || 1000
    setLiveSplit(clampSplit(((e.clientX - (rect?.left ?? 0)) / width) * 100))
  }
  function onDividerUp() {
    if (!dragging.current) return
    dragging.current = false
    if (liveSplit != null) set({ split: liveSplit })
    setLiveSplit(null)
  }

  // —— 划选高亮（多色持久化）——
  function readSelection() {
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount || sel.isCollapsed || !proseRef.current) {
      setSelection(null); setSelRect(null); setNoteDraftOpen(false); return
    }
    const range = sel.getRangeAt(0)
    if (!proseRef.current.contains(range.commonAncestorContainer)) {
      setSelection(null); setSelRect(null); setNoteDraftOpen(false); return
    }
    const text = range.toString()
    if (!text) { setSelection(null); setSelRect(null); setNoteDraftOpen(false); return }
    const prefix = range.cloneRange()
    prefix.selectNodeContents(proseRef.current)
    prefix.setEnd(range.startContainer, range.startOffset)
    const a = prefix.toString().length
    setSelection([a, a + text.length])
    // Anchor the floating toolbar to the selection (mouse or keyboard selection).
    try {
      const r = range.getBoundingClientRect()
      if (r && (r.width || r.height || r.top || r.left)) setSelRect({ top: r.top, left: r.left, bottom: r.bottom })
      else setSelRect({ top: 0, left: 0, bottom: 0 })
    } catch { setSelRect(null) }
    setNoteDraftOpen(false)
    setNoteDraft('')
  }
  function addMark(colorIdx) {
    if (!selection) return
    const [a, b] = selection
    const list = (marks[safeIndex] ?? []).filter(([x, y]) => y <= a || x >= b)
    list.push([a, b, colorIdx])
    list.sort((p, q) => p[0] - q[0])
    set({ marks: { ...marks, [safeIndex]: list } })
    setSelection(null); setSelRect(null); setNoteDraftOpen(false)
    window.getSelection()?.removeAllRanges()
  }
  // Anchored selection note: stored in the existing notes map under a
  // passage-scoped key (__sel_<passage>_<start>_<end>) so it persists through
  // the same notes channel as per-question notes, without colliding with qids.
  const selNoteKey = (a, b) => `__sel_${safeIndex}_${a}_${b}`
  function saveSelectionNote() {
    if (!selection || !noteDraft.trim()) return
    const [a, b] = selection
    set({ notes: { ...notes, [selNoteKey(a, b)]: noteDraft.trim() } })
    setSelection(null); setSelRect(null); setNoteDraftOpen(false); setNoteDraft('')
    window.getSelection()?.removeAllRanges()
  }
  function removeSelectionNote(key) {
    const next = { ...notes }
    delete next[key]
    set({ notes: next })
  }
  function removeMark(start) {
    set({ marks: { ...marks, [safeIndex]: (marks[safeIndex] ?? []).filter((m) => m[0] !== start) } })
  }
  function clearMarks() {
    if ((marks[safeIndex] ?? []).length) set({ marks: { ...marks, [safeIndex]: [] } })
  }

  function renderPassageText() {
    const text = passage.passage ?? ''
    const list = marks[safeIndex] ?? []
    const out = []
    let cursor = 0
    list.forEach(([a, b, c], i) => {
      if (a > cursor) out.push(<span key={'t' + i}><InlineText text={text.slice(cursor, a)} /></span>)
      out.push(
        <mark key={'m' + a} className="rx-mark" title="Click or press Enter to remove highlight"
          tabIndex={0} role="button" aria-label="Remove highlight"
          style={{ background: MARK_COLORS[c % MARK_COLORS.length] }}
          onClick={() => removeMark(a)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); removeMark(a) } }}>
          <InlineText text={text.slice(a, b)} />
        </mark>,
      )
      cursor = b
    })
    out.push(<span key="tail"><InlineText text={text.slice(cursor)} /></span>)
    return out
  }

  if (!passage) {
    return (
      <section className="rx" data-paused={String(paused)} data-volume={String(volume ?? 1)}>
        <p className="rx-empty">Reading passages are not available for this exam.</p>
      </section>
    )
  }

  const answered = (id) => String(answers[id] ?? '').trim() !== ''
  const answeredCount = passages.reduce(
    (n, p) => n + (p.questions ?? []).filter((q) => answered(q.id)).length, 0)
  const flaggedCount = passages.reduce(
    (n, p) => n + (p.questions ?? []).filter((q) => flags[q.id]).length, 0)
  const effectiveSplit = liveSplit ?? split
  const passageMarks = marks[safeIndex] ?? []
  const selNotePrefix = `__sel_${safeIndex}_`
  const selectionNotes = Object.entries(notes)
    .filter(([k, v]) => k.startsWith(selNotePrefix) && String(v ?? '').trim() !== '')
    .sort(([a], [b]) => Number(a.split('_')[4] ?? 0) - Number(b.split('_')[4] ?? 0))
  const selSnippet = (key) => {
    const parts = key.split('_')
    const a = Number(parts[4]); const b = Number(parts[5])
    if (!Number.isFinite(a) || !Number.isFinite(b)) return ''
    return String(passage.passage ?? '').slice(a, b).replace(/\s+/g, ' ').trim().slice(0, 80)
  }
  const selBarStyle = selRect
    ? {
        top: Math.max(8, (selRect.top || 0) - 52),
        left: Math.min(Math.max(8, selRect.left || 0), Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 1024) - 300)),
      }
    : { top: 8, left: 8 }

  // —— 结构化表格 / 示意图的渲染锚点与内嵌题集合（每次渲染重算，题量小开销可忽略）——
  const tableAnchors = new Set()
  const embeddedQids = new Set()
  const figureUris = new Map()
  for (const q of passage.questions ?? []) {
    const rows = Array.isArray(q?.table?.rows) ? q.table.rows : null
    if (rows) {
      tableAnchors.add(q.id)
      rows.flat().forEach((cell) => {
        if (cell && typeof cell === 'object' && cell.qid != null) embeddedQids.add(String(cell.qid))
      })
    }
    const svgKey = q?.svg != null ? String(q.svg) : ''
    if (svgKey.trim() !== '' && !figureUris.has(svgKey)) {
      figureUris.set(svgKey, svgToDataUri(svgKey))
    }
  }
  const passageMeta = buildPassageMeta(passage.questions ?? [])
  const effectiveQuestions = (passage.questions ?? []).map((q, i) => ({
    ...q,
    options: passageMeta[i]?.effectiveOptions ?? q.options,
    wordBank: passageMeta[i]?.effectiveWordBank ?? q.wordBank,
  }))
  // 校验通过的原生补全组（number -> group）：组内仅首题渲染一次整合块，其余题
  // 跳过独立题干、只留空锚点保住 rxq-{id} 跳转兼容；未通过校验的组不进此表，
  // 继续走下方经典题干+控件兜底。
  const nativeByNumber = completionGroups(passage.groups, passage.questions ?? [])

  return (
    <section className="rx" style={{ '--rx-size': size + 'px' }} data-paused={String(paused)}
      data-volume={String(volume ?? 1)} onKeyDown={onKeyDown} aria-label="IELTS Academic Reading">
      <div className="rx-topbar">
        <strong className="rx-label">Reading · Passage {safeIndex + 1} of {passages.length}</strong>
        <div className="rx-tools">
          <button type="button" aria-label="Decrease font size" disabled={paused}
            onClick={() => set({ size: clampSize(size - 1) })}>A−</button>
          <button type="button" aria-label="Increase font size" disabled={paused}
            onClick={() => set({ size: clampSize(size + 1) })}>A+</button>
          {passageMarks.length > 0 && (
            <button type="button" className="rx-ghost" disabled={paused} onClick={clearMarks}>
              Clear highlights ({passageMarks.length})
            </button>
          )}
        </div>
      </div>
      {selection && (
        <div className="rx-seltools" role="toolbar" aria-label="Highlight colour" style={selBarStyle}>
          <span>Highlight:</span>
          {MARK_COLORS.map((c, i) => (
            <button key={c} type="button" className="rx-swatch" style={{ background: c }}
              disabled={paused} aria-label={'Highlight colour ' + (i + 1)}
              onClick={() => addMark(i)} />
          ))}
          <button type="button" className="rx-ghost" disabled={paused}
            aria-label="Add note to selection" onClick={() => setNoteDraftOpen((v) => !v)}>
            Note
          </button>
          <button type="button" className="rx-ghost" disabled={paused}
            onClick={() => { setSelection(null); setSelRect(null); setNoteDraftOpen(false); window.getSelection()?.removeAllRanges() }}>
            Cancel
          </button>
          {noteDraftOpen && (
            <span className="rx-selnote-editor">
              <textarea className="rx-note rx-selnote-input" rows={2} maxLength={1500} disabled={paused}
                aria-label="Note for selection" placeholder="Note for the selected text…"
                value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} />
              <button type="button" className="rx-ghost" disabled={paused || !noteDraft.trim()}
                aria-label="Save selection note" onClick={saveSelectionNote}>Save note</button>
            </span>
          )}
        </div>
      )}

      <div className={'rx-body' + (paused ? ' rx-frozen' : '')} ref={bodyRef}>
        <article className="rx-pane rx-passage" style={{ flexBasis: effectiveSplit + '%' }} ref={leftRef}>
          <h2 className="rx-title"><InlineText text={passage.title ?? ''} /></h2>
          <div className="rx-prose" ref={proseRef} onMouseUp={readSelection} onKeyUp={readSelection}>
            {renderPassageText()}
          </div>
          {selectionNotes.length > 0 && (
            <ul className="rx-selnotes" aria-label="Selection notes">
              {selectionNotes.map(([key, value]) => (
                <li key={key}>
                  <span className="rx-selnotes-text">
                    {selSnippet(key) ? <q>{selSnippet(key)}</q> : null} {String(value)}
                  </span>
                  <button type="button" className="rx-ghost" disabled={paused}
                    aria-label="Remove selection note" onClick={() => removeSelectionNote(key)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </article>

        <div className="rx-divider" role="separator" aria-orientation="vertical"
          aria-label="Resize reading and questions panes" tabIndex={0}
          onDoubleClick={() => set({ split: 50 })}
          onPointerDown={onDividerDown} onPointerMove={onDividerMove}
          onPointerUp={onDividerUp} onPointerCancel={onDividerUp} />

        <aside className="rx-pane rx-questions" ref={rightRef}
          onFocusCapture={(e) => {
            const qid = e.target.closest?.('[data-qid]')?.getAttribute('data-qid')
            if (qid) focusedQ.current = qid
          }}>
          {passage.questions.map((q, j) => {
            const prev = passage.questions[j - 1]
            const type = normType(q.type)
            const newGroup = !prev || normType(prev.type) !== type || prev.instruction !== q.instruction
            const isAnchor = tableAnchors.has(q.id)
            const isEmbedded = embeddedQids.has(String(q.id))
            const svgKey = q?.svg != null ? String(q.svg) : ''
            const showFigure = svgKey.trim() !== '' && figureUris.get(svgKey) && svgFirstOwner(passage, svgKey) === q.id
            const meta = passageMeta[j]
            const effOptions = meta?.effectiveOptions ?? q.options
            const effWordBank = meta?.effectiveWordBank ?? q.wordBank
            const legendOptions = MATCHING_TYPES.has(type) && Array.isArray(effOptions) && effOptions.length > 0
              && effOptions.some((opt, i) => optionValue(opt, i) !== String(opt).trim())
            const nativeGroup = nativeByNumber.get(Number(q.number))
            if (nativeGroup) {
              const firstNative = passage.questions.findIndex(
                (other) => nativeByNumber.get(Number(other.number)) === nativeGroup,
              )
              if (j === firstNative) {
                return (
                  <div key={q.id} id={'rxq-' + q.id} data-qid={q.id} className="rx-question rx-native">
                    <NativeCompletion group={nativeGroup} questions={effectiveQuestions}
                      answers={answers} flags={flags} notes={notes}
                      onAnswer={answer} onFlag={flag} onNote={note}
                      disabled={paused} subject="reading" />
                  </div>
                )
              }
              return <div key={q.id} id={'rxq-' + q.id} data-qid={q.id} className="rx-native-anchor" aria-hidden="true" />
            }
            return (
              <div key={q.id} id={'rxq-' + q.id} data-qid={q.id} className="rx-question">
                {newGroup && (
                  <h3 className="rx-instruction"><InlineText text={q.instruction || FALLBACK_INSTRUCTION[type] || 'Answer the question below.'} /></h3>
                )}
                {newGroup && legendOptions && (
                  <div className="rx-legend" aria-label={'Options for question ' + q.number}>
                    {effOptions.map((opt, i) => {
                      const v = optionValue(opt, i)
                      const stripped = String(opt).replace(/^(?:[A-Z]+|[ivxl]+)[.)、:：]?\s*/, '')
                      const text = stripped && stripped !== v ? stripped : String(opt)
                      return <div key={i}><b>{v}</b><span><InlineText text={text} /></span></div>
                    })}
                  </div>
                )}
                {newGroup && COMPLETION_TYPES.has(type) && Array.isArray(effWordBank) && effWordBank.length > 0 && (
                  <div className="rx-wordbank" role="list" aria-label="Word bank">
                    <b>Word Bank</b>
                    {effWordBank.map((w, i) => <span key={i} role="listitem"><InlineText text={String(w)} /></span>)}
                  </div>
                )}
                {showFigure && (
                  <div className="rx-figure" role="img"
                    aria-label={q.figureLabel || 'Diagram for question ' + q.number}>
                    <img src={figureUris.get(svgKey)} alt="" draggable="false" />
                  </div>
                )}
                {meta?.showFigureUrl && meta.figureUrl && (
                  <div className="rx-figure" role="img"
                    aria-label={q.figureLabel || 'Diagram for question ' + q.number}>
                    <img src={meta.figureUrl} alt="" draggable="false" />
                  </div>
                )}
                <div className="rx-stem">
                  <b className="rx-qnum" aria-hidden="true">{q.number}</b>
                  <span className="rx-prompt"><InlineText text={q.prompt ?? ''} /></span>
                  <button type="button" className={'rx-flagbtn' + (flags[q.id] ? ' rx-flagged' : '')}
                    aria-pressed={!!flags[q.id]} aria-label={'Flag question ' + q.number}
                    disabled={paused} onClick={() => flag(q.id)}>
                    {flags[q.id] ? '★' : '☆'}
                  </button>
                </div>
                {isAnchor && (
                  <QuestionTable table={q.table} questions={effectiveQuestions} answers={answers}
                    disabled={paused} onAnswer={answer} />
                )}
                {!isEmbedded && !isAnchor && (
                  <Response q={{ ...q, options: effOptions, wordBank: effWordBank }} value={answers[q.id] ?? ''} disabled={paused} onAnswer={(v) => answer(q.id, v)} />
                )}
                {isEmbedded && !isAnchor && (
                  <p className="rx-embednote">Answer entered in the table above.</p>
                )}
                <div className="rx-qactions">
                  <details>
                    <summary>{notes[q.id] ? 'View note' : 'Notes'}</summary>
                    <textarea className="rx-note" rows={3} maxLength={1500} disabled={paused}
                      aria-label={'Note for question ' + q.number} value={notes[q.id] ?? ''}
                      onChange={(e) => note(q.id, e.target.value)} />
                  </details>
                  {answered(q.id) && (
                    <button type="button" className="rx-ghost" disabled={paused}
                      onClick={() => answer(q.id, '')}>Clear</button>
                  )}
                </div>
              </div>
            )
          })}
        </aside>
      </div>

      <footer className="rx-nav">
        <div className="rx-status">
          Answered {answeredCount}/{total} · Flagged {flaggedCount}
        </div>
        <nav className="rx-navgroups" aria-label="Question navigation">
          {passages.map((p, i) => {
            const qs = p.questions ?? []
            const pAnswered = qs.filter((q) => answered(q.id)).length
            const isCurrent = i === safeIndex
            return (
              <div key={i} className={'rx-navgroup' + (isCurrent ? ' rx-on' : '')}>
                <button type="button" className="rx-partbtn" aria-current={isCurrent ? 'true' : undefined}
                  aria-label={'Passage ' + (i + 1) + ' · ' + pAnswered + '/' + qs.length}
                  onClick={() => go(i)}>
                  Passage {i + 1} · {pAnswered}/{qs.length}
                </button>
                {isCurrent && (
                  <div className="rx-nums">
                    {qs.map((q) => (
                      <button key={q.id} type="button"
                        className={'rx-num' + (answered(q.id) ? ' rx-answered' : '') + (flags[q.id] ? ' rx-flagged' : '')}
                        aria-label={'Question ' + q.number + (answered(q.id) ? ', answered' : ', not answered') + (flags[q.id] ? ', flagged' : '')}
                        onClick={() => jump(q.id)}>
                        {q.number}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
      </footer>
    </section>
  )
}

// 同一 SVG 只在首次出现的题上渲染一次（与原 svgFirst 语义一致）。
function svgFirstOwner(passage, svgKey) {
  for (const q of passage.questions ?? []) {
    if (String(q?.svg ?? '') === svgKey) return q.id
  }
  return null
}
