// Shared native completion renderer for Listening and Reading (fullExam/).
// A "native completion" group carries its own flowing content (notes / table /
// summary / flow-chart) with {{n}} slots embedded in the text. This component
// renders that content as written and replaces each slot in place with the
// numbered answer control for that question, instead of splitting the group
// into detached per-question stems.
//
// Props:
//   group      raw group object ({ type:'completion', range:[lo,hi],
//              instructions, options?, content:[...] })
//   questions  full question list for the part/passage (section-wide numbers)
//   answers    { [question.id]: string }
//   flags      { [question.id]: bool }
//   onAnswer   (id, value) => void
//   onFlag     (id) => void
//   disabled   bool (paused / review lock)
//   subject    'listening' | 'reading'
//   onNote?    (id, value) => void — when omitted, no note control is rendered
//   notes?     { [question.id]: string }
//
// Each blank wrapper carries data-qid={question.id} and id={question.id} so a
// parent number-navigation jump can scroll straight to the slot; the input /
// select inside is labelled "Answer {number}" and the inline flag button is
// labelled "Flag question {number}" (same conventions as Reading/Listening).
import './NativeCompletion.css'

const TEXT_BLOCKS = new Set(['p', 'li', 'sub', 'h', 'note', 'flow'])
const SLOT_RE = /\{\{\s*(\d+)\s*\}\}/g
const FIGURE_URL_RE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=_-]+$/

function safeFigureUrl(url) {
  if (typeof url !== 'string') return ''
  const cleaned = url.trim().replace(/\s/g, '')
  return FIGURE_URL_RE.test(cleaned) ? cleaned : ''
}

function questionNumber(q) {
  const n = Number(q?.number)
  return Number.isInteger(n) ? n : null
}

// --- text hygiene -----------------------------------------------------------
// Strip template braces and repeated pipes, then render **bold** / *italic*
// as real elements. No raw HTML and no leftover Markdown asterisks reach the
// UI: unmatched markers are dropped, brace fragments become their inner text
// ({{5}} -> (5), {______} -> ______).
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

function plainText(text) {
  return cleanMarkers(text).replace(/\*/g, '')
}

// Split on *italic* (already-split-on-** segments); stray asterisks removed.
function renderItalic(segment, keyPrefix) {
  return String(segment)
    .split(/\*([^*]+?)\*/g)
    .map((part, i) => {
      if (i % 2 === 1) return <em key={keyPrefix + 'i' + i}>{part}</em>
      return part.replace(/\*/g, '')
    })
}

function renderInline(text, keyPrefix = '') {
  const cleaned = cleanMarkers(text)
  return cleaned
    .split(/\*\*([^*]+?)\*\*/g)
    .map((part, i) => {
      if (i % 2 === 1) {
        return <strong key={keyPrefix + 'b' + i}>{renderItalic(part, keyPrefix + 'b' + i + '-')}</strong>
      }
      return renderItalic(part, keyPrefix + 's' + i + '-')
    })
}

// --- group validation -------------------------------------------------------

function extractSlots(group) {
  const slots = []
  for (const block of group.content) {
    if (block.t === 'table') {
      for (const row of block.rows) {
        for (const cell of row) {
          for (const m of String(cell).matchAll(SLOT_RE)) slots.push(Number(m[1]))
        }
      }
    } else {
      for (const m of String(block.text).matchAll(SLOT_RE)) slots.push(Number(m[1]))
    }
  }
  return slots
}

function isWellFormedCompletion(group, byNumberCounts) {
  if (!group || typeof group !== 'object' || group.type !== 'completion') return false
  const range = group.range
  if (!Array.isArray(range) || range.length !== 2) return false
  const [lo, hi] = range
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo > hi) return false
  if (!Array.isArray(group.content) || group.content.length === 0) return false
  for (const block of group.content) {
    if (!block || typeof block !== 'object') return false
    if (block.t === 'table') {
      if (block.header !== undefined && block.header !== null && block.header !== 0 && block.header !== 1) return false
      if (!Array.isArray(block.rows) || block.rows.length === 0) return false
      for (const row of block.rows) {
        if (!Array.isArray(row) || row.length === 0) return false
        if (row.some((cell) => typeof cell !== 'string')) return false
      }
    } else if (TEXT_BLOCKS.has(block.t)) {
      if (typeof block.text !== 'string') return false
    } else {
      return false
    }
  }
  // Every slot in [lo,hi] visible exactly once, no extras, no missing.
  const slots = extractSlots(group)
  if (slots.length !== hi - lo + 1) return false
  const seen = new Set()
  for (const n of slots) {
    if (n < lo || n > hi || seen.has(n)) return false
    seen.add(n)
  }
  for (let n = lo; n <= hi; n += 1) {
    if (!seen.has(n)) return false
    // The question list must supply each ranged number exactly once.
    if (byNumberCounts.get(n) !== 1) return false
  }
  return true
}

// Map of question.number -> group for every well-formed completion group.
// Malformed groups and any group involved in an overlapping claim are
// omitted entirely, so the parent's classic per-question fallback stays
// responsible for those numbers (and slots are never rendered twice).
export function completionGroups(groups, questions) {
  const result = new Map()
  if (!Array.isArray(groups) || !Array.isArray(questions)) return result
  const byNumberCounts = new Map()
  for (const q of questions) {
    const n = questionNumber(q)
    if (n == null || q?.id == null || String(q.id) === '') continue
    byNumberCounts.set(n, (byNumberCounts.get(n) ?? 0) + 1)
  }
  const candidates = groups.filter((g) => isWellFormedCompletion(g, byNumberCounts))
  const claimCounts = new Map()
  for (const g of candidates) {
    for (let n = g.range[0]; n <= g.range[1]; n += 1) {
      claimCounts.set(n, (claimCounts.get(n) ?? 0) + 1)
    }
  }
  for (const g of candidates) {
    let contested = false
    for (let n = g.range[0]; n <= g.range[1]; n += 1) {
      if ((claimCounts.get(n) ?? 0) > 1) contested = true
    }
    if (contested) continue
    for (let n = g.range[0]; n <= g.range[1]; n += 1) result.set(n, g)
  }
  return result
}

// --- answer controls --------------------------------------------------------

function optionValue(option, i) {
  const m = String(option).match(/^([A-Z]+|[ivxl]+)[.)、:：\s]/)
  return m ? m[1] : String.fromCharCode(65 + i)
}

// Normalise a select's choices to [{ value, label }] or null for a text box.
// Priority mirrors Reading: group options, then the question's options, then
// its word bank (values are the words themselves).
function selectChoices(group, q) {
  const fromObjects = (list) => list
    .map((opt) => {
      if (opt && typeof opt === 'object' && opt.key != null) {
        const value = String(opt.key)
        const text = plainText(opt.text ?? opt.key)
        return { value, label: text === value ? text : `${value}. ${text}` }
      }
      return null
    })
    .filter(Boolean)
  if (Array.isArray(group?.options) && group.options.length) {
    const objs = fromObjects(group.options)
    if (objs.length === group.options.length) return objs
    if (objs.length) return objs
    return group.options.map((opt, i) => ({
      value: optionValue(opt, i),
      label: plainText(opt),
    }))
  }
  if (Array.isArray(q?.options) && q.options.length) {
    const objs = fromObjects(q.options)
    if (objs.length === q.options.length) return objs
    return q.options.map((opt, i) => ({
      value: optionValue(opt, i),
      label: plainText(opt),
    }))
  }
  if (Array.isArray(q?.wordBank) && q.wordBank.length) {
    return q.wordBank.map((w) => ({ value: String(w), label: plainText(w) }))
  }
  return null
}

function Blank({ q, group, answers, flags, notes, onAnswer, onFlag, onNote, disabled }) {
  const value = String(answers?.[q.id] ?? '')
  const choices = selectChoices(group, q)
  const controlDisabled = Boolean(disabled || !onAnswer)
  return (
    <span className="nc-blank" data-qid={String(q.id)} data-qnum={q.number} id={String(q.id)}>
      <span className="nc-num" aria-hidden="true">{q.number}</span>
      {choices ? (
        <select className="nc-input nc-select" value={value} disabled={controlDisabled}
          aria-label={'Answer ' + q.number}
          onChange={(e) => onAnswer(q.id, e.target.value)}>
          <option value="">— choose —</option>
          {choices.map((c, i) => (
            <option key={c.value + '-' + i} value={c.value}>{c.label}</option>
          ))}
        </select>
      ) : (
        <input className="nc-input" type="text" autoComplete="off" spellCheck="false" maxLength={120}
          disabled={controlDisabled} value={value} aria-label={'Answer ' + q.number}
          style={{ width: `${Math.min(24, Math.max(7, value.length + 4))}ch` }}
          onChange={(e) => onAnswer(q.id, e.target.value)} />
      )}
      {onFlag && (
        <button type="button" className={'nc-flag' + (flags?.[q.id] ? ' nc-flagged' : '')}
          aria-pressed={Boolean(flags?.[q.id])} aria-label={'Flag question ' + q.number}
          disabled={disabled} onClick={() => onFlag(q.id)}>
          {flags?.[q.id] ? '★' : '☆'}
        </button>
      )}
      {value !== '' && onAnswer && (
        <button type="button" className="nc-clear" aria-label={'Clear answer ' + q.number}
          title="Clear answer" disabled={disabled} onClick={() => onAnswer(q.id, '')}>
          ×
        </button>
      )}
      {onNote && (
        <details className="nc-note">
          <summary>{notes?.[q.id] ? 'View note' : 'Notes'}</summary>
          <textarea className="nc-notetext" rows={3} maxLength={1500} disabled={disabled}
            aria-label={'Note for question ' + q.number} value={notes?.[q.id] ?? ''}
            onChange={(e) => onNote(q.id, e.target.value)} />
        </details>
      )}
    </span>
  )
}

// Render a text fragment with {{n}} slots replaced in place by their blanks.
function renderSlotText(text, ctx, keyPrefix) {
  const parts = String(text).split(/\{\{\s*(\d+)\s*\}\}/g)
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      const q = ctx.byNumber.get(Number(part))
      if (!q) return <span key={keyPrefix + 's' + i} className="nc-num">{part}</span>
      return (
        <Blank key={keyPrefix + 's' + i} q={q} group={ctx.group} answers={ctx.answers}
          flags={ctx.flags} notes={ctx.notes} onAnswer={ctx.onAnswer} onFlag={ctx.onFlag}
          onNote={ctx.onNote} disabled={ctx.disabled} />
      )
    }
    return <span key={keyPrefix + 't' + i}>{renderInline(part, keyPrefix + 't' + i + '-')}</span>
  })
}

function renderTable(block, ctx, key) {
  const rows = block.rows
  const headerRows = block.header === 1 ? 1 : 0
  const renderRow = (row, r, cells) => (
    <tr key={r}>
      {row.map((cell, c) => {
        const content = renderSlotText(cell, ctx, `tb${key}-${r}-${c}-`)
        return cells === 'th'
          ? <th key={c} scope="col">{content}</th>
          : <td key={c}>{content}</td>
      })}
    </tr>
  )
  return (
    <table key={key} className="nc-table">
      {headerRows > 0 && <thead>{rows.slice(0, headerRows).map((row, r) => renderRow(row, r, 'th'))}</thead>}
      <tbody>
        {rows.slice(headerRows).map((row, r) => renderRow(row, headerRows + r, 'td'))}
      </tbody>
    </table>
  )
}

function renderContent(group, ctx) {
  const blocks = group.content
  const out = []
  let i = 0
  while (i < blocks.length) {
    const block = blocks[i]
    if (block.t === 'li' || block.t === 'flow') {
      const kind = block.t
      const items = []
      while (i < blocks.length && blocks[i].t === kind) {
        items.push(blocks[i])
        i += 1
      }
      const Tag = kind === 'li' ? 'ul' : 'ol'
      out.push(
        <Tag key={out.length} className={kind === 'li' ? 'nc-list' : 'nc-flow'}>
          {items.map((item, j) => (
            <li key={j}>{renderSlotText(item.text, ctx, `run-${out.length}-${j}-`)}</li>
          ))}
        </Tag>,
      )
    } else if (block.t === 'table') {
      out.push(renderTable(block, ctx, out.length))
      i += 1
    } else if (block.t === 'h') {
      out.push(<h4 key={out.length} className="nc-heading">{renderSlotText(block.text, ctx, `h-${out.length}-`)}</h4>)
      i += 1
    } else if (block.t === 'sub') {
      out.push(<h5 key={out.length} className="nc-sub">{renderSlotText(block.text, ctx, `sub-${out.length}-`)}</h5>)
      i += 1
    } else if (block.t === 'note') {
      out.push(<p key={out.length} className="nc-noteblock">{renderSlotText(block.text, ctx, `note-${out.length}-`)}</p>)
      i += 1
    } else {
      out.push(<p key={out.length}>{renderSlotText(block.text ?? '', ctx, `p-${out.length}-`)}</p>)
      i += 1
    }
  }
  return out
}

function instructionsOf(group) {
  const raw = group?.instructions ?? group?.instruction
  const list = Array.isArray(raw) ? raw : raw != null ? [raw] : []
  return list.map((line) => String(line)).filter((line) => line.trim() !== '')
}

// Normalised key for duplicate-heading detection: text only, collapsed
// whitespace, no trailing separator/punctuation, case-insensitive.
function titleKey(text) {
  return plainText(text).replace(/\s+/g, ' ').trim().replace(/[·:—\-.\s]+$/g, '').toLowerCase()
}

// Drop repeated instruction lines (same normalised text) keeping the first.
function dedupeLines(lines) {
  const seen = new Set()
  const out = []
  for (const line of lines) {
    const k = titleKey(line)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(line)
  }
  return out
}

function collectFigures(group, rangedQuestions) {
  const urls = []
  const seen = new Set()
  const push = (u) => {
    const safe = safeFigureUrl(u)
    if (safe && !seen.has(safe)) {
      seen.add(safe)
      urls.push(safe)
    }
  }
  push(group?.figureUrl)
  push(group?.image)
  push(group?.figure)
  for (const q of rangedQuestions) push(q?.figureUrl)
  return urls
}

function wordBankOf(group, rangedQuestions) {
  if (Array.isArray(group?.options) && group.options.length) {
    const objs = group.options.map((opt, i) => {
      if (opt && typeof opt === 'object' && opt.key != null) {
        const value = String(opt.key)
        const text = plainText(opt.text ?? opt.key)
        return { value, label: text === value ? text : `${value}. ${text}` }
      }
      return { value: optionValue(opt, i), label: plainText(opt) }
    })
    return objs
  }
  for (const q of rangedQuestions) {
    if (Array.isArray(q?.wordBank) && q.wordBank.length) {
      return q.wordBank.map((w) => ({ value: String(w), label: plainText(w) }))
    }
  }
  return null
}

// Classic stacked fallback (used only when this component is handed a group
// that completionGroups would omit): cleaned stem, one control per question,
// inline flag / note. Parents normally handle omitted groups themselves.
function Fallback({ group, questions, answers, flags, notes, onAnswer, onFlag, onNote, disabled }) {
  const range = Array.isArray(group?.range) && group.range.length === 2
    && Number.isInteger(group.range[0]) && Number.isInteger(group.range[1])
    ? group.range
    : null
  const list = (Array.isArray(questions) ? questions : []).filter(
    (q) => !range || (questionNumber(q) != null && questionNumber(q) >= range[0] && questionNumber(q) <= range[1]),
  )
  const lines = group ? dedupeLines(instructionsOf(group)) : []
  return (
    <div className="nc nc-fallback">
      {lines.map((line, i) => (
        <p key={i} className="nc-instructions">{renderInline(line, 'fb-i' + i + '-')}</p>
      ))}
      {list.map((q) => {
        // A trailing/sole blank placeholder would duplicate the inline blank
        // control that follows it; strip it (mid-sentence placeholders stay).
        const promptText = q.prompt
          ? String(q.prompt).replace(/\{\s*_{2,}\s*\}\s*$|_{2,}\s*$/, (m) => (plainText(String(q.prompt).replace(m, '')).trim() ? '' : m))
          : q.prompt
        const showPrompt = Boolean(promptText && plainText(promptText).trim() && !/^\{?\s*_{2,}\s*\}?$/.test(String(promptText).trim()))
        return (
        <div key={String(q.id)} className="nc-fallbackq" data-qid={String(q.id)} id={String(q.id)}>
          <span className="nc-num" aria-hidden="true">{q.number}</span>
          {showPrompt ? <span className="nc-prompt">{renderInline(promptText, 'fb-p' + q.id + '-')}</span> : null}
          <Blank q={q} group={group} answers={answers} flags={flags} notes={notes}
            onAnswer={onAnswer} onFlag={onFlag} onNote={onNote} disabled={disabled} />
        </div>
        )
      })}
    </div>
  )
}

export default function NativeCompletion({
  group, questions = [], answers = {}, flags = {}, notes = {},
  onAnswer, onFlag, disabled = false, subject = 'reading', onNote,
}) {
  const list = Array.isArray(questions) ? questions : []
  const valid = group ? completionGroups([group], list).size > 0 : false
  if (!group || !valid) {
    return (
      <Fallback group={group} questions={list} answers={answers} flags={flags} notes={notes}
        onAnswer={onAnswer} onFlag={onFlag} onNote={onNote} disabled={disabled} />
    )
  }

  const byNumber = new Map()
  for (const q of list) {
    const n = questionNumber(q)
    if (n != null) byNumber.set(n, q)
  }
  const [lo, hi] = group.range
  const ranged = []
  for (let n = lo; n <= hi; n += 1) ranged.push(byNumber.get(n))
  const figures = collectFigures(group, ranged)
  const bank = wordBankOf(group, ranged)
  const lines = dedupeLines(instructionsOf(group))
  const titleText = typeof group.title === 'string' ? plainText(group.title) : ''
  const titleK = titleKey(group.title ?? '')
  const dupOfHeading = group.content.some(
    (b) => (b.t === 'h' || b.t === 'sub') && titleK && titleKey(b.text ?? '') === titleK,
  )
  const dupOfInstruction = lines.some((line) => titleK && titleKey(line) === titleK)
  const showTitle = titleText && !dupOfHeading && !dupOfInstruction
  const ctx = { group, byNumber, answers, flags, notes, onAnswer, onFlag, onNote, disabled }

  return (
    <div className={`nc nc-${subject}`} data-subject={subject}
      data-group-id={group.id != null ? String(group.id) : undefined}>
      {lines.map((line, i) => (
        <p key={'ins' + i} className="nc-instructions">{renderInline(line, 'ins' + i + '-')}</p>
      ))}
      {showTitle ? <h4 className="nc-heading">{renderInline(group.title, 'title-')}</h4> : null}
      {figures.map((src, i) => (
        <div key={'fig' + i} className="nc-figure" role="img"
          aria-label={'Diagram for questions ' + lo + ' to ' + hi}>
          <img src={src} alt="" draggable="false" />
        </div>
      ))}
      {bank && bank.length > 0 && (
        <div className="nc-wordbank" role="list" aria-label="Word bank">
          <b>Word Bank</b>
          {bank.map((c, i) => <span key={c.value + '-' + i} role="listitem">{c.label}</span>)}
        </div>
      )}
      {renderContent(group, ctx)}
    </div>
  )
}
