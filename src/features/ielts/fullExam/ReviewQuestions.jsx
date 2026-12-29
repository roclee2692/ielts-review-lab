// ReviewQuestions：复盘右上「原题」只读区（机考原位形态）。
// 按题型成组渲染完整原题（不截断）、就地显示我的作答与对错：
// - completion 组：复用 NativeCompletion 导出的 completionGroups 解析整组内容，
//   {{n}} 槽位原位换成只读作答钮（题号 + 我的答案 + ✓/✕/○），点击切换到该题；
// - matching/map 共享选项组：紧凑「行 × 选项」矩阵，绿色 ✓ 为参考答案、
//   红色圆点为你的选择，点行切换题并由父层滚动证据与解析；
// - 其余题型：同一连续组（同题型 + 同指令 + 同 answerGroup）的各题完整列出，
//   选项只读、正确绿、误选红，选中题题号带 aria-current。
// 无任何可编辑作答控件；不渲染原始题型代码与 [Qn] 标记。

import { useEffect, useRef, useState } from 'react'
import { completionGroups } from './NativeCompletion.jsx'
import { normType, normalizeText } from './scoring.js'
import './ReviewQuestions.css'

// 内部题型码只译为对考生有用的中文短名；未知码不外露原始代码。
const TYPE_LABELS = {
  mcq: '选择题',
  'mcq-multi': '多选题',
  gap: '填空题',
  tfng: '判断题',
  ynng: '判断题',
  matching: '匹配题',
  'matching-headings': '标题匹配',
  'matching-information': '信息匹配',
  'matching-features': '特征匹配',
  'matching-endings': '句子匹配',
  'matching-sentence': '句子匹配',
  'matching-sentence-endings': '句子匹配',
  paragraph: '段落匹配题',
  map: '地图匹配题',
  diagram: '图示匹配题',
  table: '表格匹配题',
}
export const rqTypeLabel = (q) => TYPE_LABELS[normType(q?.type)] ?? ''

const MATCHING_TYPES = new Set([
  'matching', 'matching-headings', 'matching-information', 'matching-features',
  'matching-endings', 'matching-sentence', 'matching-sentence-endings',
  'paragraph', 'map', 'diagram', 'table',
])
const TFNG_LABELS = ['TRUE', 'FALSE', 'NOT GIVEN']
const YNNG_LABELS = ['YES', 'NO', 'NOT GIVEN']
const SLOT_RE = /\{\{\s*(\d+)\s*\}\}/g

// 与 Reading/NativeCompletion 同口径的题干卫生：花括号模板还原、双竖线与星号不进 UI。
export function cleanInline(text) {
  let s = String(text ?? '')
  s = s.replace(/\{\{\s*(\d+)\s*\}\}/g, '($1)')
  s = s.replace(/\{\s*(\(\d+\))\s*\}/g, '$1')
  s = s.replace(/\{(_+)\}/g, '$1')
  s = s.replace(/\{\s*(\d+)\s*\}/g, '($1)')
  s = s.replace(/\{([^{}]+)\}/g, '$1')
  s = s.replace(/\|{2,}/g, ' ')
  s = s.replace(/[{}]/g, '')
  return s.replace(/\*/g, '')
}

// 题干/证据里的转写标记（[Q1] 之类）不进复盘 UI。
function stripBracketLabels(text) {
  return String(text ?? '').replace(/\[\s*(?:Q\s*)?\d+\s*\]/gi, ' ').replace(/\s+/g, ' ').trim()
}
const cleanPromptText = (text) => stripBracketLabels(cleanInline(text))

function optionValue(option, i) {
  const m = String(option).match(/^([A-Z]+|[ivxl]+)[.)、:：\s]/)
  return m ? m[1] : String.fromCharCode(65 + i)
}

function optionDisplay(option) {
  return cleanInline(option).replace(/^([A-Z]+|[ivxl]+)[.)、:：]\s*/, '').trim()
}

// 对象型选项（{key,text}）与字符串选项统一为 {value, display, raw}。
function optionInfoOf(option, i) {
  if (option && typeof option === 'object' && option.key != null) {
    const value = String(option.key)
    const display = cleanInline(option.text ?? option.key)
    return { value, display, raw: display }
  }
  return {
    value: optionValue(option, i),
    display: optionDisplay(option),
    raw: String(option ?? ''),
  }
}

// 选项结构表：{value（字母/词）, display（去标签文本）, raw}
export function buildOptionsInfo(question) {
  const type = normType(question?.type)
  if (type === 'tfng') return TFNG_LABELS.map((lab) => ({ value: lab, display: lab, raw: lab }))
  if (type === 'ynng') return YNNG_LABELS.map((lab) => ({ value: lab, display: lab, raw: lab }))
  if (Array.isArray(question?.options) && question.options.length > 0) {
    return question.options.map((opt, i) => optionInfoOf(opt, i))
  }
  if (Array.isArray(question?.wordBank) && question.wordBank.length > 0) {
    return question.wordBank.map((w) => ({ value: String(w), display: cleanInline(w), raw: String(w ?? '') }))
  }
  return []
}

export function lettersOf(raw) {
  return String(raw ?? '').toUpperCase().match(/[A-Z]/g) || []
}

export function optionMatches(info, token) {
  const t = String(token ?? '').trim()
  if (!t || !info) return false
  if (String(info.value).toUpperCase() === t.toUpperCase()) return true
  if (normalizeText(info.display) === normalizeText(t)) return true
  if (normalizeText(info.raw) === normalizeText(t)) return true
  if (normalizeText(optionDisplay(info.raw)) === normalizeText(t)) return true
  return false
}

// 把答案键/作答解析成可读文本：命中选项时显示「字母. 选项文本」，否则原文 token。
export function resolveAnswerText(raw, optionsInfo, { multi = false, altSeparator = ' / ' } = {}) {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  const resolveToken = (token) => {
    const t = String(token).trim()
    if (!t) return ''
    if (multi) {
      const letters = lettersOf(t)
      if (letters.length > 0 && /^[A-Z,\s]+$/i.test(t)) {
        return letters.map((letter) => {
          const hit = optionsInfo.find((info) => String(info.value).toUpperCase() === letter)
          return hit ? `${hit.value}. ${hit.display}` : letter
        }).join(', ')
      }
    }
    const hit = optionsInfo.find((info) => optionMatches(info, t))
    if (hit) return hit.value === hit.display ? hit.display : `${hit.value}. ${hit.display}`
    return t
  }
  if (multi) return resolveToken(text)
  return text.split('/').map(resolveToken).filter(Boolean).join(altSeparator)
}

const answerRawOf = (entry) => String(entry?.item?.answer ?? '')
const keyRawOf = (entry) => String(entry?.item?.key ?? entry?.q?.key ?? '')

function statusOf(entry) {
  if (entry?.item?.correct) return { key: 'correct', label: '回答正确', icon: '✓' }
  if (answerRawOf(entry).trim() !== '') return { key: 'wrong', label: '回答错误', icon: '✕' }
  return { key: 'blank', label: '未作答', icon: '○' }
}

function optionState(entry, info) {
  const multi = normType(entry?.q?.type) === 'mcq-multi'
  const kalts = keyRawOf(entry).split('/').map((s) => s.trim()).filter(Boolean)
  const kletters = new Set(kalts.flatMap((alt) => lettersOf(alt)))
  const ans = answerRawOf(entry)
  const aletters = new Set(lettersOf(ans))
  const correct = multi
    ? kletters.has(String(info.value).toUpperCase())
    : kalts.some((alt) => optionMatches(info, alt))
  const mine = ans.trim() !== '' && (multi
    ? aletters.has(String(info.value).toUpperCase())
    : ans.split(',').some((tok) => optionMatches(info, tok.trim())))
  return { correct, mine: Boolean(mine) }
}

function resolvedAnswer(entry) {
  const raw = answerRawOf(entry)
  if (raw.trim() === '') return ''
  const infos = buildOptionsInfo(entry.q)
  return resolveAnswerText(raw, infos, {
    multi: normType(entry.q?.type) === 'mcq-multi',
    altSeparator: ', ',
  })
}

function resolvedKey(entry) {
  const infos = buildOptionsInfo(entry.q)
  return resolveAnswerText(keyRawOf(entry), infos, {
    multi: normType(entry.q?.type) === 'mcq-multi',
  })
}

// --- completion 原位渲染（复用 NativeCompletion 的 completionGroups 解析）---

function renderRich(segment, keyPrefix) {
  const cleaned = stripBracketLabels(segment)
  return cleaned
    .split(/\*\*([^*]+?)\*\*/g)
    .map((part, i) => {
      if (i % 2 === 1) return <strong key={keyPrefix + 'b' + i}>{part.replace(/\*/g, '')}</strong>
      return <span key={keyPrefix + 's' + i}>{part.replace(/\*/g, '')}</span>
    })
}

function SlotButton({ entry, isCurrent, onSelect }) {
  const st = statusOf(entry)
  const mine = resolvedAnswer(entry)
  const correctText = resolvedKey(entry)
  const cls = 'rq-slot is-' + st.key + (isCurrent ? ' is-current' : '')
  const label = `原题第 ${entry.q.number} 题，${st.label}`
    + (mine ? `，我的答案：${mine}` : '，未作答')
    + (correctText ? `，参考答案：${correctText}` : '')
  return (
    <button
      type="button"
      className={cls}
      data-qid={String(entry.q.id)}
      aria-current={isCurrent ? 'true' : undefined}
      aria-label={label}
      onClick={() => onSelect?.(entry.q.id)}
    >
      <span className="rq-slot-num" aria-hidden="true">{entry.q.number}</span>
      <span className="rq-slot-answer">{mine || '未作答'}</span>
      <span className={'rq-slot-mark is-' + st.key} aria-hidden="true">{st.icon}</span>
    </button>
  )
}

function renderSlotText(text, ctx, keyPrefix) {
  const parts = String(text).split(SLOT_RE)
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      const entry = ctx.byNumber.get(Number(part))
      if (!entry) return <span key={keyPrefix + 'n' + i} className="rq-slot-num">{part}</span>
      return (
        <SlotButton
          key={keyPrefix + 's' + i}
          entry={entry}
          isCurrent={entry.q.id === ctx.selectedId}
          onSelect={ctx.onSelect}
        />
      )
    }
    return <span key={keyPrefix + 't' + i}>{renderRich(part, keyPrefix + 't' + i + '-')}</span>
  })
}

const TEXT_BLOCKS = new Set(['p', 'li', 'sub', 'h', 'note', 'flow'])

function renderCompletionContent(group, ctx) {
  const blocks = Array.isArray(group?.content) ? group.content : []
  const out = []
  let i = 0
  while (i < blocks.length) {
    const block = blocks[i]
    if (!block || typeof block !== 'object') { i += 1; continue }
    if (block.t === 'li' || block.t === 'flow') {
      const kind = block.t
      const items = []
      while (i < blocks.length && blocks[i]?.t === kind) { items.push(blocks[i]); i += 1 }
      const Tag = kind === 'li' ? 'ul' : 'ol'
      out.push(
        <Tag key={out.length} className={kind === 'li' ? 'rq-list' : 'rq-flow'}>
          {items.map((item, j) => (
            <li key={j}>{renderSlotText(item.text ?? '', ctx, `run-${out.length}-${j}-`)}</li>
          ))}
        </Tag>,
      )
    } else if (block.t === 'table' && Array.isArray(block.rows)) {
      const headerRows = block.header === 1 ? 1 : 0
      const renderRow = (row, r, cells) => (
        <tr key={r}>
          {(Array.isArray(row) ? row : []).map((cell, c) => {
            const content = renderSlotText(String(cell ?? ''), ctx, `tb-${out.length}-${r}-${c}-`)
            return cells === 'th'
              ? <th key={c} scope="col">{content}</th>
              : <td key={c}>{content}</td>
          })}
        </tr>
      )
      out.push(
        <table key={out.length} className="rq-table">
          {headerRows > 0 && <thead>{block.rows.slice(0, headerRows).map((row, r) => renderRow(row, r, 'th'))}</thead>}
          <tbody>{block.rows.slice(headerRows).map((row, r) => renderRow(row, headerRows + r, 'td'))}</tbody>
        </table>,
      )
      i += 1
    } else if (block.t === 'h') {
      out.push(<h4 key={out.length} className="rq-heading">{renderSlotText(block.text ?? '', ctx, `h-${out.length}-`)}</h4>)
      i += 1
    } else if (block.t === 'sub') {
      out.push(<h5 key={out.length} className="rq-sub">{renderSlotText(block.text ?? '', ctx, `sub-${out.length}-`)}</h5>)
      i += 1
    } else if (block.t === 'note') {
      out.push(<p key={out.length} className="rq-note">{renderSlotText(block.text ?? '', ctx, `note-${out.length}-`)}</p>)
      i += 1
    } else if (TEXT_BLOCKS.has(block.t) || typeof block.text === 'string') {
      out.push(<p key={out.length}>{renderSlotText(block.text ?? '', ctx, `p-${out.length}-`)}</p>)
      i += 1
    } else {
      i += 1
    }
  }
  return out
}

function groupInstructionLines(group) {
  const raw = group?.instructions ?? group?.instruction
  const list = Array.isArray(raw) ? raw : raw != null ? [raw] : []
  const seen = new Set()
  const out = []
  for (const line of list.map((l) => stripBracketLabels(cleanInline(l))).filter(Boolean)) {
    const k = line.replace(/\s+/g, ' ').toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(line)
  }
  return out
}

function wordBankLabels(group, rangedEntries) {
  if (Array.isArray(group?.options) && group.options.length > 0) {
    const objs = group.options.map((opt, i) => optionInfoOf(opt, i))
    return objs.map((o) => (o.value === o.display ? o.display : `${o.value}. ${o.display}`))
  }
  for (const entry of rangedEntries) {
    if (Array.isArray(entry.q?.wordBank) && entry.q.wordBank.length > 0) {
      return entry.q.wordBank.map((w) => cleanInline(w))
    }
  }
  return []
}

// --- 主组件 ---

export default function ReviewQuestions({
  entries = [],
  selectedId,
  onSelect,
  figureUrl = '',
  groups = [],
  flagged = false,
}) {
  const list = Array.isArray(entries) ? entries : []
  const selectedEntry = list.find((e) => e.q?.id === selectedId) ?? list[0] ?? null
  const selectedQ = selectedEntry?.q ?? null

  const [figureOpen, setFigureOpen] = useState(false)
  const figureTriggerRef = useRef(null)
  const figureOverlayRef = useRef(null)
  const figureCloseRef = useRef(null)
  const figurePaneScrollRef = useRef(0)

  useEffect(() => {
    if (!figureOpen || !figureUrl) return undefined
    const overlay = figureOverlayRef.current
    if (!overlay) return undefined
    const trigger = figureTriggerRef.current
    const pane = typeof overlay.closest === 'function' ? overlay.closest('.sr-question') : null
    if (pane) {
      figurePaneScrollRef.current = pane.scrollTop || 0
      pane.scrollTop = 0
      pane.classList?.add('is-rq-figure-open')
    }
    try { figureCloseRef.current?.focus?.({ preventScroll: true }) } catch { try { figureCloseRef.current?.focus?.() } catch { /* 无焦点环境静默 */ } }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault?.()
        setFigureOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(overlay.querySelectorAll?.('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])
      if (focusable.length === 0) {
        event.preventDefault?.()
        try { overlay.focus?.() } catch { /* 无焦点环境静默 */ }
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      const inside = typeof overlay.contains === 'function' && overlay.contains(active)
      if (event.shiftKey) {
        if (!inside || active === first) { event.preventDefault?.(); last.focus?.() }
      } else if (!inside || active === last) {
        event.preventDefault?.()
        first.focus?.()
      }
    }
    document.addEventListener?.('keydown', onKeyDown)
    return () => {
      document.removeEventListener?.('keydown', onKeyDown)
      if (pane) {
        pane.classList?.remove('is-rq-figure-open')
        pane.scrollTop = figurePaneScrollRef.current
      }
      const active = document.activeElement
      const canRestore = trigger && trigger.isConnected !== false
        && (!active || active === document.body || (typeof overlay.contains === 'function' && overlay.contains(active)))
      if (canRestore) {
        try { trigger.focus?.({ preventScroll: true }) } catch { try { trigger.focus?.() } catch { /* 无焦点环境静默 */ } }
      }
    }
  }, [figureOpen, figureUrl])

  const openFigure = (event) => {
    figureTriggerRef.current = event?.currentTarget ?? null
    setFigureOpen(true)
  }

  // entries 由父层每次渲染重建，规模小（单部分 ≤14 题），直接计算即可。
  const completionMap = completionGroups(Array.isArray(groups) ? groups : [], list.map((e) => e.q))
  const selectedNumber = Number(selectedQ?.number)
  const completionGroup = Number.isInteger(selectedNumber)
    ? (completionMap.get(selectedNumber) ?? null)
    : null
  const byNumber = new Map()
  for (const entry of list) {
    const n = Number(entry.q?.number)
    if (Number.isInteger(n)) byNumber.set(n, entry)
  }

  // 连续组：同题型 + 同指令 + 同 answerGroup（与入选 effectiveQuestions 分组同口径）。
  const runEntries = (() => {
    if (!selectedEntry) return []
    const idx = list.findIndex((e) => e.q?.id === selectedEntry.q.id)
    if (idx < 0) return []
    const sameAs = (a, b) => normType(a?.type) === normType(b?.type)
      && String(a?.instruction ?? '') === String(b?.instruction ?? '')
      && String(a?.answerGroup ?? '') === String(b?.answerGroup ?? '')
    let lo = idx
    while (lo > 0 && sameAs(list[lo - 1].q, list[lo].q)) lo -= 1
    let hi = idx
    while (hi < list.length - 1 && sameAs(list[hi].q, list[hi + 1].q)) hi += 1
    return list.slice(lo, hi + 1)
  })()

  const sharedInfos = runEntries.length === 0 ? [] : buildOptionsInfo(runEntries[0].q)

  const showMatrix = Boolean(
    !completionGroup
    && selectedEntry
    && runEntries.length >= 2
    && MATCHING_TYPES.has(normType(selectedQ?.type))
    && sharedInfos.length >= 2
    && runEntries.every((entry) => {
      const infos = buildOptionsInfo(entry.q)
      return infos.length === sharedInfos.length
        && infos.every((info, i) => info.value === sharedInfos[i].value && info.display === sharedInfos[i].display)
    }),
  )

  if (!selectedEntry || !selectedQ) return null
  const selStatus = statusOf(selectedEntry)
  const typeLabel = rqTypeLabel(selectedQ)

  const instructionLines = completionGroup
    ? groupInstructionLines(completionGroup)
    : (() => {
      const ins = cleanPromptText(selectedQ.instruction ?? '')
      const prompt = cleanPromptText(selectedQ.prompt ?? '')
      if (!ins) return []
      if (prompt && normalizeText(ins) === normalizeText(prompt)) return []
      return [ins]
    })()

  const completionEntries = completionGroup
    ? (() => {
      const [lo, hi] = completionGroup.range
      const out = []
      for (let n = lo; n <= hi; n += 1) { const e = byNumber.get(n); if (e) out.push(e) }
      return out
    })()
    : []
  const bankLabels = completionGroup ? wordBankLabels(completionGroup, completionEntries) : []

  const renderOptionRow = (entry, info, i) => {
    const st = optionState(entry, info)
    const cls = 'rq-option'
      + (st.correct ? ' is-correct' : '')
      + (st.mine && !st.correct ? ' is-wrong' : '')
      + (st.mine && st.correct ? ' is-mine' : '')
    return (
      <li key={`${info.value}-${i}`} className={cls}>
        <span className={'rq-radio' + (st.mine ? ' is-mine' : '')} aria-hidden="true" />
        <span className="rq-option-label">{info.value}</span>
        <span className="rq-option-text">{info.display}</span>
        {st.correct && <span className="rq-option-mark is-correct" aria-hidden="true">✓</span>}
        {st.mine && !st.correct && <span className="rq-option-mark is-wrong" aria-hidden="true">✕</span>}
        {st.correct && <span className="rq-sr-only">（参考答案）</span>}
        {st.mine && <span className="rq-sr-only">（你的选择）</span>}
      </li>
    )
  }

  const renderGroupedQuestion = (entry) => {
    const q = entry.q
    const st = statusOf(entry)
    const isCurrent = q.id === selectedQ.id
    const infos = buildOptionsInfo(q)
    const type = normType(q?.type)
    const inlineOptions = infos.length > 0 && (type === 'tfng' || type === 'ynng' || Array.isArray(q?.wordBank))
    const mine = resolvedAnswer(entry)
    return (
      <div key={q.id} className={'rq-qblock' + (isCurrent ? ' is-selected' : '')} data-qid={String(q.id)}>
        <div className="rq-qline">
          <button
            type="button"
            className={'rq-qnum is-' + st.key + (isCurrent ? ' is-current' : '')}
            aria-current={isCurrent ? 'true' : undefined}
            aria-label={`原题第 ${q.number} 题，${st.label}`}
            onClick={() => onSelect?.(q.id)}
          >
            <span aria-hidden="true">{q.number}</span>
            <span className={'rq-qnum-mark is-' + st.key} aria-hidden="true">{st.icon}</span>
          </button>
          <span className="rq-prompt">{cleanPromptText(q.prompt ?? '') || '(无题干)'}</span>
        </div>
        {infos.length > 0 ? (
          <ul className={'rq-options' + (inlineOptions ? ' is-inline' : '')} aria-label={`第 ${q.number} 题选项`}>
            {infos.map((info, i) => renderOptionRow(entry, info, i))}
          </ul>
        ) : (
          <p className="rq-inline-answer">
            <span className="rq-inline-label">我的答案</span>
            <strong className={'rq-inline-value is-' + st.key}>{mine || '未作答'}</strong>
            <span className={'rq-inline-mark is-' + st.key} aria-hidden="true">{st.icon}</span>
            <span className="rq-sr-only">（{st.label}）</span>
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="rq-root">
      <div className="rq-head">
        <span className="rq-qnum-label">第 {selectedQ.number ?? '—'} 题</span>
        {typeLabel && <span className="rq-type">{typeLabel}</span>}
        <span className={'rq-status is-' + selStatus.key}>
          <span aria-hidden="true">{selStatus.icon} </span>{selStatus.label}
        </span>
        {flagged && <span className="rq-flag" aria-label="已标记" title="已标记">🚩</span>}
      </div>

      {instructionLines.map((line, i) => (
        <p key={i} className="rq-instruction">{line}</p>
      ))}

      {!showMatrix && figureUrl && (
        <img className="rq-figure" src={figureUrl} alt="题目配图" />
      )}

      {completionGroup ? (
        <div className="rq-completion" data-completion-group="">
          {bankLabels.length > 0 && (
            <div className="rq-wordbank" role="list" aria-label="词库">
              <b>词库</b>
              {bankLabels.map((label, i) => <span key={i} role="listitem">{label}</span>)}
            </div>
          )}
          {renderCompletionContent(completionGroup, { byNumber, selectedId: selectedQ.id, onSelect })}
        </div>
      ) : showMatrix ? (
        <div className={'rq-matrix-layout' + (figureUrl ? ' has-figure' : '')}>
          {figureUrl && (
            <div className="rq-figure-side">
              <button
                type="button"
                className="rq-figure-btn"
                aria-label="放大题目原图"
                aria-haspopup="dialog"
                aria-expanded={figureOpen}
                aria-controls="rq-figure-overlay"
                title="放大题目原图"
                onClick={openFigure}
              >
                <img className="rq-figure rq-figure-thumb" src={figureUrl} alt="题目配图" />
              </button>
              <span className="rq-figure-caption" aria-hidden="true">点击放大</span>
            </div>
          )}
          <div className="rq-matrix-wrap">
            <div className="rq-matrix-head">
              <h3 className="rq-matrix-title">本组答案对照</h3>
              {figureUrl && (
                <button
                  type="button"
                  className="rq-figure-toggle"
                  aria-haspopup="dialog"
                  aria-expanded={figureOpen}
                  aria-controls="rq-figure-overlay"
                  onClick={openFigure}
                >原图</button>
              )}
            </div>
            <div className="rq-matrix-scroll" data-rq-matrix-scroll="">
              <table className="rq-matrix" aria-label="本组答案对照">
                <thead>
                  <tr>
                    <th scope="col">题目</th>
                    {sharedInfos.map((info, i) => (
                      <th key={`h-${info.value}-${i}`} scope="col" title={info.display !== info.value ? info.display : undefined}>
                        {info.value}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runEntries.map((entry) => {
                    const q = entry.q
                    const st = statusOf(entry)
                    const isCurrent = q.id === selectedQ.id
                    return (
                      <tr
                        key={q.id}
                        data-qid={String(q.id)}
                        className={isCurrent ? 'is-current' : undefined}
                        onClick={() => onSelect?.(q.id)}
                      >
                        <th scope="row">
                          <button
                            type="button"
                            className="rq-rowbtn"
                            aria-current={isCurrent ? 'true' : undefined}
                            aria-label={`原题第 ${q.number} 题，${st.label}`}
                            onClick={() => onSelect?.(q.id)}
                          >
                            <span className="rq-rownum">{q.number}</span>
                            <span className="rq-rowprompt">{cleanPromptText(q.prompt ?? '')}</span>
                            <span className={'rq-rowmark is-' + st.key} aria-hidden="true">{st.icon}</span>
                          </button>
                        </th>
                        {sharedInfos.map((info, i) => {
                          const cell = optionState(entry, info)
                          const cls = 'rq-matrix-cell'
                            + (cell.correct ? ' is-correct' : '')
                            + (cell.mine && !cell.correct ? ' is-wrong' : '')
                            + (cell.mine && cell.correct ? ' is-mine' : '')
                          const cellLabel = cell.correct
                            ? (cell.mine ? '参考答案，你的选择' : '参考答案')
                            : (cell.mine ? '你的选择' : '未选')
                          return (
                            <td key={`${q.id}-${info.value}-${i}`} className={cls}>
                              {cell.correct && <span className="rq-tick" aria-hidden="true">✓</span>}
                              {cell.mine && <span className={'rq-dot' + (cell.correct ? ' is-correct' : '')} aria-hidden="true" />}
                              {!cell.correct && !cell.mine && <span className="rq-empty-cell" aria-hidden="true">·</span>}
                              <span className="rq-sr-only">{cellLabel}</span>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="rq-legend">
              <span><span className="rq-tick is-correct" aria-hidden="true">✓</span> 参考答案</span>
              <span><span className="rq-dot" aria-hidden="true" /> 你的选择</span>
            </p>
          </div>
        </div>
      ) : (
        <div className="rq-group">
          {runEntries.map((entry) => renderGroupedQuestion(entry))}
        </div>
      )}

      {figureOpen && figureUrl && (
        <div
          id="rq-figure-overlay"
          className="rq-figure-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="题目配图原图"
          ref={figureOverlayRef}
          tabIndex={-1}
        >
          <div className="rq-figure-overlay-bar">
            <span className="rq-figure-overlay-title">题目配图</span>
            <button
              type="button"
              className="rq-figure-close"
              ref={figureCloseRef}
              onClick={() => setFigureOpen(false)}
            >关闭原图</button>
          </div>
          <div className="rq-figure-overlay-canvas">
            <img className="rq-figure-overlay-img" src={figureUrl} alt="题目配图原图" />
          </div>
        </div>
      )}
    </div>
  )
}
