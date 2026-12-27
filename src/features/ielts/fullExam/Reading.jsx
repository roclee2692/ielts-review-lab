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

const TFNG = ['TRUE', 'FALSE', 'NOT GIVEN']
const YNNG = ['YES', 'NO', 'NOT GIVEN']
const MARK_COLORS = ['#fde68a', '#bbf7d0', '#bfdbfe', '#fbcfe8']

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
const clampSize = (n) => Math.min(23, Math.max(13, Math.round(n)))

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
          {q.options.map((opt, i) => <option key={i} value={values[i]}>{opt}</option>)}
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
          {q.options.map((opt, i) => <option key={values[i]} value={values[i]}>{opt}</option>)}
        </select>
      )
    }
    if (Array.isArray(q.wordBank) && q.wordBank.length) {
      return (
        <select className="rx-input" value={value} disabled={disabled} aria-label={'Answer ' + q.number}
          onChange={(e) => onAnswer(e.target.value)}>
          <option value="">— choose —</option>
          {q.wordBank.map((w, i) => <option key={i} value={String(w)}>{String(w)}</option>)}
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
            {' '}{opt}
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
          <tr>{columns.map((c, i) => <th key={i} scope="col">{String(c ?? '')}</th>)}</tr>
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
              return <td key={c}>{text}</td>
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function Reading({
  exam, strict = false, data = {}, patch,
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
  }, [safeIndex])

  // 跨文章跳题：等新文章渲染提交后再滚动定位（外壳经 patch 异步更新 index）。
  useEffect(() => {
    if (!pendingJump.current) return
    const qid = pendingJump.current
    pendingJump.current = null
    requestAnimationFrame(() => {
      document.getElementById('rxq-' + qid)?.scrollIntoView?.({ block: 'start' })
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
  function jump(qid) {
    const target = passages.findIndex((p) => p.questions?.some((q) => q.id === qid))
    if (target < 0) return
    const scrollTo = () => document.getElementById('rxq-' + qid)?.scrollIntoView?.({ block: 'start' })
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
    if (!sel || !sel.rangeCount || sel.isCollapsed || !proseRef.current) return setSelection(null)
    const range = sel.getRangeAt(0)
    if (!proseRef.current.contains(range.commonAncestorContainer)) return setSelection(null)
    const text = range.toString()
    if (!text) return setSelection(null)
    const prefix = range.cloneRange()
    prefix.selectNodeContents(proseRef.current)
    prefix.setEnd(range.startContainer, range.startOffset)
    const a = prefix.toString().length
    setSelection([a, a + text.length])
  }
  function addMark(colorIdx) {
    if (!selection) return
    const [a, b] = selection
    const list = (marks[safeIndex] ?? []).filter(([x, y]) => y <= a || x >= b)
    list.push([a, b, colorIdx])
    list.sort((p, q) => p[0] - q[0])
    set({ marks: { ...marks, [safeIndex]: list } })
    setSelection(null)
    window.getSelection()?.removeAllRanges()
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
      if (a > cursor) out.push(<span key={'t' + i}>{text.slice(cursor, a)}</span>)
      out.push(
        <mark key={'m' + a} className="rx-mark" title="Click to remove highlight"
          style={{ background: MARK_COLORS[c % MARK_COLORS.length] }}
          onClick={() => removeMark(a)}>
          {text.slice(a, b)}
        </mark>,
      )
      cursor = b
    })
    out.push(<span key="tail">{text.slice(cursor)}</span>)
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
        {selection && (
          <div className="rx-hightools" role="toolbar" aria-label="Highlight colour">
            <span>Highlight:</span>
            {MARK_COLORS.map((c, i) => (
              <button key={c} type="button" className="rx-swatch" style={{ background: c }}
                disabled={paused} aria-label={'Highlight colour ' + (i + 1)}
                onClick={() => addMark(i)} />
            ))}
            <button type="button" className="rx-ghost" disabled={paused}
              onClick={() => { setSelection(null); window.getSelection()?.removeAllRanges() }}>
              Cancel
            </button>
          </div>
        )}
        {!strict && (
          <p className="rx-hint">
            Shortcuts: Alt+1/2/3 switch passage · Alt+←/→ prev/next · Alt+F flag focused question ·
            select text to highlight · drag the divider to resize panes
          </p>
        )}
      </div>

      <div className={'rx-body' + (paused ? ' rx-frozen' : '')} ref={bodyRef}>
        <article className="rx-pane rx-passage" style={{ flexBasis: effectiveSplit + '%' }} ref={leftRef}>
          <h2 className="rx-title">{passage.title}</h2>
          <div className="rx-prose" ref={proseRef} onMouseUp={readSelection}>
            {renderPassageText()}
          </div>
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
            const legendOptions = MATCHING_TYPES.has(type) && Array.isArray(q.options) && q.options.length > 0
              && q.options.some((opt, i) => optionValue(opt, i) !== String(opt).trim())
            return (
              <div key={q.id} id={'rxq-' + q.id} data-qid={q.id} className="rx-question">
                {newGroup && (
                  <h3 className="rx-instruction">{q.instruction || FALLBACK_INSTRUCTION[type] || 'Answer the question below.'}</h3>
                )}
                {newGroup && legendOptions && (
                  <div className="rx-legend" aria-label={'Options for question ' + q.number}>
                    {q.options.map((opt, i) => {
                      const v = optionValue(opt, i)
                      const stripped = String(opt).replace(/^(?:[A-Z]+|[ivxl]+)[.)、:：]?\s*/, '')
                      const text = stripped && stripped !== v ? stripped : String(opt)
                      return <div key={i}><b>{v}</b><span>{text}</span></div>
                    })}
                  </div>
                )}
                {newGroup && COMPLETION_TYPES.has(type) && Array.isArray(q.wordBank) && q.wordBank.length > 0 && (
                  <div className="rx-wordbank" role="list" aria-label="Word bank">
                    <b>Word Bank</b>
                    {q.wordBank.map((w, i) => <span key={i} role="listitem">{String(w)}</span>)}
                  </div>
                )}
                {showFigure && (
                  <div className="rx-figure" role="img"
                    aria-label={q.figureLabel || 'Diagram for question ' + q.number}>
                    <img src={figureUris.get(svgKey)} alt="" draggable="false" />
                  </div>
                )}
                <div className="rx-stem">
                  <b className="rx-qnum" aria-hidden="true">{q.number}</b>
                  <span className="rx-prompt">{q.prompt}</span>
                  <button type="button" className={'rx-flagbtn' + (flags[q.id] ? ' rx-flagged' : '')}
                    aria-pressed={!!flags[q.id]} aria-label={'Flag question ' + q.number}
                    disabled={paused} onClick={() => flag(q.id)}>
                    {flags[q.id] ? '★' : '☆'}
                  </button>
                </div>
                {isAnchor && (
                  <QuestionTable table={q.table} questions={passage.questions} answers={answers}
                    disabled={paused} onAnswer={answer} />
                )}
                {!isEmbedded && !isAnchor && (
                  <Response q={q} value={answers[q.id] ?? ''} disabled={paused} onAnswer={(v) => answer(q.id, v)} />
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
          {passages.map((p, i) => (
            <div key={i} className={'rx-navgroup' + (i === safeIndex ? ' rx-on' : '')}>
              <button type="button" className="rx-partbtn" aria-current={i === safeIndex ? 'true' : undefined}
                onClick={() => go(i)}>
                Passage {i + 1} · {(p.questions ?? []).filter((q) => answered(q.id)).length}/{p.questions?.length ?? 0}
              </button>
              <div className="rx-nums">
                {(p.questions ?? []).map((q) => (
                  <button key={q.id} type="button"
                    className={'rx-num' + (answered(q.id) ? ' rx-answered' : '') + (flags[q.id] ? ' rx-flagged' : '')}
                    aria-label={'Question ' + q.number + (answered(q.id) ? ', answered' : ', not answered') + (flags[q.id] ? ', flagged' : '')}
                    onClick={() => jump(q.id)}>
                    {q.number}
                  </button>
                ))}
              </div>
            </div>
          ))}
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
