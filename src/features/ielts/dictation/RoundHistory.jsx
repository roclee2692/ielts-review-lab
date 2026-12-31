import { useEffect, useMemo, useRef, useState } from 'react'
import { meaningFor } from './meaning.js'
import { AccentButtons } from './AccentButtons.jsx'
import ListenBar from './ListenBar.jsx'
import './history.css'

const FILTERS = ['全部', '错词', '超时']
const MODES = ['练习', '连续', '测试']
const PAGE_SIZE = 8
const SPEED_KEY = 'irl-speed-dictation-v1'
const KEYBOARD_KEY = 'irl-ielts-dictation'

const str = value => String(value ?? '').trim()
const norm = value => str(value).toLowerCase().replace(/\s+/g, ' ')

function finite(value) {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function meaningOf(word, fallback = '') {
  try {
    const found = meaningFor(word)
    if (typeof found === 'string' && found.trim()) return found.trim()
  } catch {
    /* keep the stored fallback */
  }
  return str(fallback)
}

function categoryOf(category, word) {
  const label = str(category)
  if (label) return label
  const text = str(word)
  return /^[0-9][0-9\s-]*$/.test(text) && /\d/.test(text) ? 'number' : ''
}

function deriveResult({ resolved = true, skipped = false, expired = false, correct = false, corrected = false, hadFirstWrong = false }) {
  if (skipped) return '跳过'
  if (!resolved) return '未练'
  if (expired) return '超时'
  if (corrected) return '订正'
  if (correct) return hadFirstWrong ? '订正' : '正确'
  return '错'
}

function formatWhen(value) {
  const stamp = finite(value)
  if (stamp == null || stamp <= 0) return '—'
  const date = new Date(stamp)
  const pad = number => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatMs(value) {
  const ms = finite(value)
  if (ms == null) return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`
}

function isWrongRow(row) {
  return row.result === '错' || row.result === '订正'
}

function isSkipRow(row) {
  return row.result === '跳过'
}

function isTimeoutRow(row) {
  return row.result === '超时'
}

function isUnpracticedRow(row) {
  return row.result === '未练'
}

function isSubmittedRow(row) {
  return row.submitted === true
}

function labRow(item, round) {
  const word = str(item.word)
  const resolved = !!item.resolved
  const skipped = !!item.skipped
  const expired = !!item.expired
  const correct = item.firstCorrect === true
  const answer = resolved && item.firstAnswer != null ? String(item.firstAnswer) : ''
  const corrected = !!item.corrected
  const firstWrong = resolved && !skipped && (!correct || corrected) ? answer : ''
  const result = deriveResult({ resolved, skipped, expired, correct, corrected, hadFirstWrong: !!firstWrong })
  return {
    id: str(item.wordId) || norm(word),
    word,
    meaning: meaningOf(word, item.meaning),
    category: categoryOf(item.category, word),
    correct: resolved ? correct : null,
    firstWrong,
    answer,
    result,
    resolved,
    skipped,
    submitted: resolved && !skipped,
    plays: finite(item.plays),
    durationMs: finite(item.answerMs) ?? finite(item.elapsed),
    recordedAt: finite(item.resolvedAt) ?? finite(round.at) ?? finite(round.settledAt),
    clock: {
      source: 'lab',
      firstMs: finite(item.firstKeyMs),
      usedMs: finite(item.answerMs) ?? finite(item.elapsed),
      limitMs: finite(item.budgetMs),
      edits: finite(item.edits),
      plays: finite(item.plays),
      extraReplays: finite(item.extraReplays),
      at: finite(item.resolvedAt) ?? finite(item.at) ?? finite(round.at),
    },
    note: '',
  }
}

function speedRow(row, runItem, run) {
  const word = str(row.word) || str(runItem?.say) || str(runItem?.word) || str(row.id)
  const id = str(row.id) || str(runItem?.id) || norm(word)
  const skipped = !!row.skipped
  const expired = !!row.expired
  const correct = row.correct === true
  const rawWrong = str(row.firstWrong)
  const hadFirstWrong = rawWrong !== ''
  const firstWrongText = rawWrong === '未填写' ? '' : rawWrong
  const answer = row.value == null ? '' : String(row.value)
  const firstWrong = firstWrongText || (!correct && !skipped && !expired ? answer : '')
  const corrected = correct && (hadFirstWrong || !!row.retry)
  const result = deriveResult({ resolved: true, skipped, expired, correct, corrected, hadFirstWrong })
  return {
    id,
    word,
    meaning: meaningOf(word, row.meaning ?? runItem?.meaning),
    category: categoryOf(row.category ?? runItem?.category, word),
    correct,
    firstWrong,
    answer,
    result,
    resolved: true,
    skipped,
    submitted: !skipped,
    plays: finite(row.plays),
    durationMs: finite(row.finish),
    recordedAt: finite(row.at) ?? finite(run.at),
    clock: {
      source: 'speed',
      firstMs: finite(row.first),
      usedMs: finite(row.finish),
      limitMs: finite(row.limit),
      edits: finite(row.edits),
      plays: finite(row.plays),
      retry: !!row.retry,
      mode: str(row.mode),
      at: finite(row.at) ?? finite(run.at),
    },
    note: '',
  }
}

function unsubmittedSpeedRow(runItem, run) {
  const word = str(runItem.say) || str(runItem.word) || str(runItem.id)
  return {
    id: str(runItem.id) || norm(word),
    word,
    meaning: meaningOf(word, runItem.meaning),
    category: categoryOf(runItem.category, word),
    correct: null,
    firstWrong: '',
    answer: '',
    result: '未练',
    resolved: false,
    skipped: false,
    submitted: false,
    plays: null,
    durationMs: null,
    recordedAt: finite(run.at),
    clock: { source: 'speed', at: finite(run.at) },
    note: '',
  }
}

function keyboardRow(key, entry) {
  const word = str(entry.word) || str(entry.say) || str(key)
  const id = str(entry.id) || str(key) || norm(word)
  const attempts = Math.max(0, Math.trunc(finite(entry.attempts) ?? 0))
  const correctCount = Math.max(0, Math.trunc(finite(entry.correct) ?? 0))
  const streak = Math.max(0, Math.trunc(finite(entry.streak) ?? 0))
  const wrongCount = Math.max(0, attempts - correctCount)
  let result = '未练'
  if (attempts > 0) result = wrongCount > 0 ? (streak > 0 ? '订正' : '错') : '正确'
  const recordedAt = finite(entry.lastAt)
  return {
    id,
    word,
    meaning: meaningOf(word, entry.meaning),
    category: categoryOf(entry.category, word),
    correct: attempts > 0 ? result !== '错' : null,
    firstWrong: '',
    answer: '',
    result,
    resolved: attempts > 0,
    skipped: false,
    submitted: attempts > 0,
    plays: null,
    durationMs: null,
    attempts,
    correctCount,
    wrongCount,
    recordedAt,
    clock: { source: 'keyboard', at: recordedAt, attempts, correct: correctCount },
    note: attempts > 0 ? `对 ${correctCount}/${attempts} · 错 ${wrongCount}` : '',
  }
}

function entriesFromRows(rows) {
  const entries = []
  const seen = new Set()
  for (const row of rows) {
    const word = str(row.word)
    if (!word) continue
    const id = str(row.id) || norm(word)
    const key = norm(word) || norm(id)
    if (seen.has(key)) continue
    seen.add(key)
    entries.push({ id, word, meaning: str(row.meaning) || meaningOf(word), category: str(row.category) })
  }
  return entries
}

function makeGroup({ id, kind, label, at, rows }) {
  const keyed = rows.map((row, index) => ({ ...row, key: `${id}:${index}`, ordinal: index + 1 }))
  return {
    id,
    kind,
    label,
    at: finite(at) ?? 0,
    count: keyed.length,
    rows: keyed,
    entries: entriesFromRows(keyed),
  }
}

function buildLabGroups(roundsInput, activeRound) {
  const rounds = Array.isArray(roundsInput) ? roundsInput : []
  const groups = []
  const seen = new Set()
  const add = (round, fallbackId) => {
    if (!round || typeof round !== 'object') return
    const id = `lab:${round.id ?? fallbackId}`
    if (seen.has(id)) return
    seen.add(id)
    const items = Array.isArray(round.items) ? round.items : []
    const rows = items.filter(item => item && typeof item === 'object').map(item => labRow(item, round))
    const at = finite(round.at) ?? finite(round.settledAt) ?? 0
    const no = round.no != null ? `第 ${round.no} 轮` : '分轮听写'
    const kind = round.origin === 'voice' ? '换声复测' : round.mode === 'test' ? '测试' : round.origin === 'mixed' ? '混合练习' : '练习'
    groups.push(makeGroup({ id, kind: 'lab', label: `${no} · ${kind}`, at, rows }))
  }
  rounds.forEach((round, index) => add(round, `round-${index}`))
  if (activeRound && activeRound.stage === 'settled') add(activeRound, 'active')
  return groups
}

function buildSpeedGroups(raw) {
  if (!raw || typeof raw !== 'object') return []
  const rows = Array.isArray(raw.rows) ? raw.rows : []
  const runs = Array.isArray(raw.runs) ? raw.runs : []
  const groups = []
  if (!runs.length) {
    if (!rows.length) return groups
    const built = rows.map(row => speedRow(row || {}, null, {}))
    const at = built.reduce((max, row) => Math.max(max, row.recordedAt ?? 0), 0)
    groups.push(makeGroup({ id: 'speed:legacy', kind: 'speed', label: '旧听写记录', at, rows: built }))
    return groups
  }
  runs.forEach((run, index) => {
    if (!run || typeof run !== 'object') return
    const offset = finite(run.offset)
    const start = offset == null ? 0 : Math.max(0, Math.min(rows.length, Math.trunc(offset)))
    const nextOffset = finite(runs[index + 1]?.offset)
    const end = nextOffset == null ? rows.length : Math.max(start, Math.min(rows.length, Math.trunc(nextOffset)))
    const range = rows.slice(start, end)
    const items = Array.isArray(run.items) ? run.items : []
    const built = []
    if (items.length) {
      const used = new Set()
      items.forEach(item => {
        if (!item || typeof item !== 'object') return
        const itemId = norm(item.id)
        const itemWord = norm(item.say ?? item.word ?? item.id)
        let match = -1
        for (let i = 0; i < range.length; i += 1) {
          if (!used.has(i) && itemId && norm(range[i]?.id) === itemId) { match = i; break }
        }
        if (match < 0) {
          for (let i = 0; i < range.length; i += 1) {
            if (!used.has(i) && itemWord && norm(range[i]?.word) === itemWord) { match = i; break }
          }
        }
        if (match >= 0) {
          used.add(match)
          built.push(speedRow(range[match] || {}, item, run))
        } else {
          built.push(unsubmittedSpeedRow(item, run))
        }
      })
      range.forEach((row, i) => {
        if (!used.has(i)) built.push(speedRow(row || {}, null, run))
      })
    } else {
      range.forEach(row => built.push(speedRow(row || {}, null, run)))
    }
    if (!built.length) return
    const at = finite(run.at) ?? built.reduce((max, row) => Math.max(max, row.recordedAt ?? 0), 0)
    const mode = str(run.mode) || '练习'
    const source = str(run.source)
    const label = `${run.title ? '听写' : '旧听写'} · 第 ${index + 1} 轮 · ${mode}${source ? ` · ${source}` : ''}`
    groups.push(makeGroup({ id: `speed:${run.at ?? 'run'}:${index}`, kind: 'speed', label, at, rows: built }))
  })
  return groups
}

function buildKeyboardGroups(raw) {
  const words = raw && typeof raw === 'object' && raw.words && typeof raw.words === 'object' ? raw.words : null
  if (!words) return []
  const rows = []
  Object.entries(words).forEach(([key, entry]) => {
    if (!entry || typeof entry !== 'object') return
    const word = str(entry.word) || str(entry.say) || str(key)
    if (word) rows.push(keyboardRow(key, entry))
  })
  if (!rows.length) return []
  const at = rows.reduce((max, row) => Math.max(max, row.recordedAt ?? 0), 0)
  return [makeGroup({ id: 'keyboard', kind: 'keyboard', label: '键盘听写 · 历史', at, rows })]
}

function readStoredGroups() {
  if (typeof localStorage === 'undefined') return []
  const read = key => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }
  return [...buildSpeedGroups(read(SPEED_KEY)), ...buildKeyboardGroups(read(KEYBOARD_KEY))]
}

function clockDetails(row) {
  const clock = row.clock || {}
  const items = []
  if (clock.source === 'keyboard') {
    if (row.attempts != null) items.push(['作答次数', row.attempts])
    if (row.correctCount != null) items.push(['答对', row.correctCount])
    if (row.wrongCount != null) items.push(['答错', row.wrongCount])
  } else {
    if (clock.firstMs != null) items.push(['首次按键/书写', formatMs(clock.firstMs)])
    if (clock.usedMs != null) items.push(['用时', formatMs(clock.usedMs)])
    if (clock.limitMs != null) items.push(['原始限时', formatMs(clock.limitMs)])
    if (clock.edits != null) items.push(['改字', clock.edits])
    if (clock.plays != null) items.push(['播放', `${clock.plays} 遍`])
    if (clock.extraReplays != null && clock.extraReplays > 0) items.push(['额外重听', clock.extraReplays])
    if (clock.retry) items.push(['回练记录', '是'])
    if (clock.mode) items.push(['旧模式', clock.mode])
  }
  if (clock.at != null) items.push(['记录时间', formatWhen(clock.at)])
  return items
}

function AnswerCell({ row }) {
  if (row.result === '未练') {
    return <span className="rh-answer-cell"><span className="rh-muted">—</span></span>
  }
  const wrong = row.firstWrong || row.answer
  let content
  if (row.result === '正确' || row.result === '跳过') {
    content = <span className="rh-muted">{row.answer || '—'}</span>
  } else if (row.result === '订正') {
    content = <span><span className="rh-wrong">{wrong || '—'}</span><span className="rh-arrow"> → </span><span className="rh-right">{row.word}</span></span>
  } else {
    content = wrong ? <span className="rh-wrong">{wrong}</span> : <span className="rh-muted">（空）</span>
  }
  return (
    <span className="rh-answer-cell">
      {content}
      {row.note && <small className="rh-note">{row.note}</small>}
    </span>
  )
}

export default function RoundHistory({ lab, onStart }) {
  const rounds = lab?.state?.rounds
  const activeRound = lab?.activeRound
  const rate = lab?.settings?.rate
  const [storedGroups, setStoredGroups] = useState(readStoredGroups)
  const [groupId, setGroupId] = useState('')
  const [filter, setFilter] = useState('全部')
  const [mode, setMode] = useState('练习')
  const [selected, setSelected] = useState(() => new Set())
  const [page, setPage] = useState(1)
  const headerRef = useRef(null)

  useEffect(() => {
    setStoredGroups(readStoredGroups())
  }, [rounds, activeRound])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const refresh = () => setStoredGroups(readStoredGroups())
    window.addEventListener?.('storage', refresh)
    return () => window.removeEventListener?.('storage', refresh)
  }, [])

  const groups = useMemo(() => {
    const all = [...buildLabGroups(rounds, activeRound), ...storedGroups]
    return all
      .map((group, order) => ({ ...group, order }))
      .sort((left, right) => (right.at || 0) - (left.at || 0) || left.order - right.order)
  }, [rounds, activeRound, storedGroups])

  useEffect(() => {
    if (!groups.length) {
      if (groupId) setGroupId('')
      return
    }
    if (!groups.some(group => group.id === groupId)) setGroupId(groups[0].id)
  }, [groups, groupId])

  const activeGroup = groups.find(group => group.id === groupId) || groups[0] || null
  const activeRows = activeGroup?.rows || []
  const submittedCount = activeRows.filter(isSubmittedRow).length
  const skippedCount = activeRows.filter(isSkipRow).length
  const unpracticedCount = activeRows.filter(isUnpracticedRow).length
  const counts = {
    全部: activeRows.length,
    错词: activeRows.filter(isWrongRow).length,
    超时: activeRows.filter(isTimeoutRow).length,
  }
  const filteredRows = filter === '全部'
    ? activeRows
    : filter === '错词'
      ? activeRows.filter(isWrongRow)
      : activeRows.filter(isTimeoutRow)
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageRows = filteredRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [activeGroup?.id, filter])

  const selectedRows = activeRows.filter(row => selected.has(row.key))
  const allFilteredSelected = filteredRows.length > 0 && filteredRows.every(row => selected.has(row.key))
  const someFilteredSelected = filteredRows.some(row => selected.has(row.key))

  useEffect(() => {
    if (headerRef.current) headerRef.current.indeterminate = someFilteredSelected && !allFilteredSelected
  }, [someFilteredSelected, allFilteredSelected])

  const toggleRow = key => {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleAll = () => {
    setSelected(previous => {
      const next = new Set(previous)
      filteredRows.forEach(row => {
        if (allFilteredSelected) next.delete(row.key)
        else next.add(row.key)
      })
      return next
    })
  }

  const selectedEntries = entriesFromRows(selectedRows)
  const filteredEntries = entriesFromRows(filteredRows)
  const previewRows = (selectedRows.length ? selectedRows : filteredRows).filter(row => !isUnpracticedRow(row))
  const previewEntries = entriesFromRows(previewRows)

  const start = rows => {
    const entries = entriesFromRows(rows)
    if (entries.length) onStart?.(entries, mode)
  }

  return (
    <section className="rh" aria-label="历史记录">
      <header className="rh-head">
        <div className="rh-title">
          <h3>历史记录</h3>
          <p>本地已保存轮次与旧记录 · 最新在前</p>
        </div>
        {groups.length > 0 && (
          <label className="rh-picker">
            <span>轮次</span>
            <select aria-label="选择历史轮次" value={activeGroup?.id || ''} onChange={event => setGroupId(event.target.value)}>
              {groups.map(group => (
                <option key={group.id} value={group.id}>
                  {`${group.label} · ${formatWhen(group.at)} · ${group.count} 词`}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>

      {!activeGroup ? (
        <p className="rh-empty">还没有已保存的历史记录。完成并保存一轮后，可在这里按轮次回看和重练。</p>
      ) : (
        <>
          <div className="rh-meta">
            <strong>{activeGroup.label}</strong>
            <span>{formatWhen(activeGroup.at)}</span>
            <span>共 {activeGroup.count} 词</span>
            <span className="rh-progress">已练 {submittedCount} / {activeGroup.count}</span>
            <span>错词 {counts.错词} · 跳过 {skippedCount} · 超时 {counts.超时}</span>
            {unpracticedCount > 0 && <span>未练 {unpracticedCount}</span>}
            {selectedRows.length > 0 && <span className="rh-picked">已勾选 {selectedRows.length}</span>}
          </div>

          <div className="rh-toolbar">
            <div className="rh-filters" role="group" aria-label="筛选记录">
              {FILTERS.map(item => (
                <button key={item} type="button" className="rh-btn" aria-pressed={filter === item} onClick={() => setFilter(item)}>
                  {item}<b>{counts[item]}</b>
                </button>
              ))}
            </div>
            <div className="rh-modes" role="group" aria-label="重练模式">
              {MODES.map(item => (
                <button key={item} type="button" className="rh-btn" aria-pressed={mode === item} onClick={() => setMode(item)}>
                  {item}
                </button>
              ))}
            </div>
            <div className="rh-actions">
              <button type="button" className="rh-btn primary" disabled={!activeRows.length} onClick={() => start(activeRows)}>原组再练</button>
              {counts.错词 > 0 && (
                <button type="button" className="rh-btn" onClick={() => start(activeRows.filter(isWrongRow))}>只练错词</button>
              )}
              {skippedCount > 0 && (
                <button type="button" className="rh-btn" onClick={() => start(activeRows.filter(isSkipRow))}>只练跳过</button>
              )}
              {counts.超时 > 0 && (
                <button type="button" className="rh-btn" onClick={() => start(activeRows.filter(isTimeoutRow))}>只练超时</button>
              )}
              {selectedRows.length > 0 && (
                <button type="button" className="rh-btn" onClick={() => start(selectedRows)}>勾选重练</button>
              )}
            </div>
          </div>

          <div className="rh-replay">
            {previewEntries.length > 0
              ? <ListenBar entries={previewEntries} rate={rate} />
              : <small className="rh-muted">当前没有可回放的词。</small>}
            <small className="rh-replay-note">
              {selectedEntries.length ? `已勾选 ${selectedEntries.length} 词` : `${filter} · ${filteredEntries.length} 词`}
            </small>
          </div>

          <div className="rh-table-wrap">
            <table className="rh-table" role="table" aria-label={`${activeGroup.label} 历史记录`}>
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader" className="rh-check">
                    <input
                      ref={headerRef}
                      type="checkbox"
                      aria-label="全选当前筛选"
                      checked={allFilteredSelected}
                      onChange={toggleAll}
                    />
                  </th>
                  <th scope="col" role="columnheader">单词 · 发音</th>
                  <th scope="col" role="columnheader">释义</th>
                  <th scope="col" role="columnheader">结果</th>
                  <th scope="col" role="columnheader">作答</th>
                  <th scope="col" role="columnheader">统计</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {pageRows.map(row => {
                  const masked = isUnpracticedRow(row)
                  const details = masked ? [] : clockDetails(row)
                  const rowLabel = masked ? `选择第 ${row.ordinal} 个未练词` : `选择 ${row.word}`
                  return (
                    <tr key={row.key} data-result={row.result} role="row" className={masked ? 'rh-row-masked' : undefined}>
                      <td role="cell" className="rh-check">
                        <input
                          type="checkbox"
                          aria-label={rowLabel}
                          checked={selected.has(row.key)}
                          onChange={() => toggleRow(row.key)}
                        />
                      </td>
                      <td role="cell" className="rh-word" data-label="单词">
                        {masked ? <span className="rh-muted">—</span> : (
                          <>
                            <strong>{row.word}</strong>
                            <AccentButtons word={row.word} rate={rate} />
                          </>
                        )}
                      </td>
                      <td role="cell" className="rh-meaning" data-label="释义">
                        {masked ? <span className="rh-muted">—</span> : (lab?.settings?.meanings?.[norm(row.word)] || row.meaning || '—')}
                      </td>
                      <td role="cell" className="rh-result" data-label="结果">
                        <span className="rh-tag" data-result={row.result}>{row.result}</span>
                      </td>
                      <td role="cell" className="rh-answer" data-label="作答">
                        {masked ? <span className="rh-muted">—</span> : <AnswerCell row={row} />}
                      </td>
                      <td role="cell" className="rh-more-cell" data-label="统计">
                        {masked ? <span className="rh-muted">—</span> : (
                          <details className="rh-more">
                            <summary>更多</summary>
                            <dl className="rh-more-list">
                              <div>
                                <dt>已听次数</dt>
                                <dd className="rh-plays">{row.plays == null ? '—' : `${row.plays} 遍`}</dd>
                              </div>
                              <div>
                                <dt>用时</dt>
                                <dd className="rh-time">{row.durationMs == null ? '—' : formatMs(row.durationMs)}</dd>
                              </div>
                              {details.map(([label, value]) => (
                                <div key={label}>
                                  <dt>{label}</dt>
                                  <dd>{value}</dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                        )}
                      </td>
                    </tr>
                  )
                })}
                {!pageRows.length && (
                  <tr role="row">
                    <td role="cell" colSpan={6} className="rh-none">当前筛选下没有记录。</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {pageCount > 1 && (
            <nav className="rh-pager" aria-label="历史记录分页">
              <button type="button" className="rh-btn" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>上一页</button>
              <span>第 {currentPage} / {pageCount} 页</span>
              <button type="button" className="rh-btn" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>下一页</button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}
