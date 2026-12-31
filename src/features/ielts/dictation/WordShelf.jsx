import { useEffect, useMemo, useRef, useState } from 'react'
import { norm, parseWordList } from './core.js'
import { bankEntries } from './store.js'
import { legacyData } from './LegacyView.jsx'
import { decks, dueMistakes } from '../domain/speedDictation.js'
import { meaningFor } from './meaning.js'
import { AccentButtons, stopListening } from './AccentButtons.jsx'
import ListenBar from './ListenBar.jsx'
import './shelf.css'

const SPEED_KEY = 'irl-speed-dictation-v1'
const KNOWN_KEY = 'irl-ielts-dictation'
const PAGE_SIZE = 20
const MODES = ['练习', '连续', '测试', '学习', '快速练习']
const COUNTS = ['10', '20', '50', 'all']
const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))
const SOURCES = [
  { id: 'all', label: '全部' },
  { id: 'personal', label: '个人词表' },
  { id: 'wrong', label: '错词' },
  { id: 'pending', label: '待练' },
  { id: 'common', label: '听力词库' },
  { id: 'legacy', label: '经典记录' },
  { id: 'custom', label: '自选词' },
  { id: 'favorites', label: '收藏' },
  { id: 'due', label: '到期' },
  { id: 'ai', label: 'AI 复盘' },
]

function readJson(key, fallback) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function readLocalData() {
  const logRaw = readJson(SPEED_KEY, {})
  const log = {
    words: logRaw && typeof logRaw.words === 'object' && logRaw.words ? logRaw.words : {},
    stars: Array.isArray(logRaw?.stars) ? logRaw.stars : [],
    rows: Array.isArray(logRaw?.rows) ? logRaw.rows : [],
    runs: Array.isArray(logRaw?.runs) ? logRaw.runs : [],
  }
  const knownRaw = readJson(KNOWN_KEY, {})
  const known = knownRaw && typeof knownRaw.words === 'object' && knownRaw.words ? knownRaw.words : {}
  return { log, known }
}

function parsePersonalPayload(raw) {
  let data = raw
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw) } catch { return [] }
  }
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.words)) return data.words
  if (Array.isArray(data?.entries)) return data.entries
  return []
}

function normalizePersonal(rows) {
  const out = []
  for (const row of Array.isArray(rows) ? rows : []) {
    if (typeof row === 'string') {
      if (row.trim()) out.push({ id: norm(row), say: row, word: row })
      continue
    }
    if (!row || typeof row !== 'object') continue
    const say = row.say ?? row.word ?? row.id ?? ''
    if (!String(say).trim()) continue
    out.push({ ...row, say, word: row.word ?? say, id: row.id || norm(say) })
  }
  return out
}

function normalizeShelfWords(raw) {
  const out = []
  const seen = new Set()
  for (const item of Array.isArray(raw) ? raw : []) {
    const word = typeof item === 'string'
      ? item
      : item && typeof item === 'object'
        ? String(item.word ?? item.say ?? item.id ?? '')
        : ''
    const trimmed = word.trim()
    const id = norm(trimmed)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(trimmed)
  }
  return out
}

function firstLetter(word) {
  return String(word || '').trim().charAt(0).toUpperCase()
}

function seededShuffle(list, seed) {
  const out = [...list]
  let state = (Number(seed) || 1) >>> 0
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function compareWords(a, b) {
  const numberLast = Number(/^\d/.test(a.word)) - Number(/^\d/.test(b.word))
  return numberLast || String(a.word || '').localeCompare(String(b.word || ''), 'en', { sensitivity: 'base' }) ||
    String(a.id || '').localeCompare(String(b.id || ''))
}

function orderEntries(list, order, seed) {
  const sorted = [...list].sort(compareWords)
  if (order !== 'shuffle') return sorted
  const shuffled = seededShuffle(sorted, seed)
  if (shuffled.length > 1 && shuffled.every((item, i) => item.id === sorted[i].id)) return shuffled.reverse()
  return shuffled
}

function buildShelfEntries(state, personalRows, local, reviewWords) {
  const scheduledState = state
  const meanings = state.settings?.meanings || {}
  const favoriteIds = [...(state.favorites || []), ...(local.log.stars || []).filter(id => typeof id === 'string')]
  const favorites = new Set(favoriteIds.map(id => norm(id)).filter(Boolean))

  let bank
  try { bank = bankEntries(scheduledState) || [] } catch { bank = [] }
  const customIds = new Set()
  for (const item of scheduledState.customWords) {
    const id = norm(item?.word ?? item?.say ?? item ?? '')
    if (id) customIds.add(id)
  }
  for (const entry of bank) if (entry.custom) customIds.add(norm(entry.word))
  const shelfWords = normalizeShelfWords(scheduledState.settings?.shelfWords)
  const shelfIds = new Set(shelfWords.map(word => norm(word)).filter(Boolean))

  let legacy = { entries: [], rows: [], runs: [] }
  try { legacy = legacyData(personalRows, local.log, local.known) || legacy } catch { legacy = { entries: [], rows: [], runs: [] } }
  const legacyEntries = Array.isArray(legacy.entries) ? legacy.entries : []

  let aiRows
  let dueRows
  try {
    const personalDeck = personalRows.map(row => ({ ...row, id: row.id || norm(row.say), key: row.key || row.say }))
    const customDeck = [
      ...reviewWords,
      ...scheduledState.customWords.map(item => {
        const word = item?.word ?? item?.say ?? item?.id ?? ''
        return { ...item, id: item?.id || norm(word), say: item?.say || word, word: item?.word || word, key: item?.key || word }
      }),
    ]
    const pools = decks(local.known, customDeck, local.log.words, personalDeck, local.log.rows) || {}
    aiRows = Array.isArray(pools['AI 复盘词汇']) ? pools['AI 复盘词汇'] : []
    const mistakes = Array.isArray(pools['错题本']) ? pools['错题本'] : []
    dueRows = dueMistakes(mistakes, Date.now())
  } catch {
    aiRows = []
    dueRows = []
  }

  let scheduleDue
  try { scheduleDue = readScheduleDue(scheduledState) } catch { scheduleDue = [] }

  const personalIds = new Set(personalRows.map(row => norm(row.say || row.word || row.id)).filter(Boolean))
  const legacyIds = new Set(legacyEntries.map(row => norm(row.word)).filter(Boolean))
  const aiIds = new Set(aiRows.map(row => norm(row.say || row.word || row.id)).filter(Boolean))
  const dueIds = new Set([
    ...scheduleDue.map(id => norm(id)).filter(Boolean),
    ...dueRows.map(row => norm(row.say || row.word || row.id)).filter(Boolean),
  ])

  const map = new Map()
  function addRow(raw, flags = {}) {
    if (!raw) return
    const rawWord = raw.word ?? raw.say ?? raw.id ?? ''
    const word = String(rawWord)
    const id = norm(word)
    if (!id) return
    const prev = map.get(id)
    const next = {
      ...(prev || {}),
      ...raw,
      ...flags,
      id,
      word: prev?.word ?? word,
      meaning: raw.meaning || prev?.meaning || '',
      category: raw.category || prev?.category || (raw.custom ? 'custom' : ''),
    }
    if (!next.category && next.custom) next.category = 'custom'
    map.set(id, next)
  }

  for (const row of personalRows) addRow(row, { personal: true })
  for (const row of legacyEntries) addRow(row, { legacy: true })
  for (const id of Object.keys(local.log.words || {})) addRow({ id, word: id, say: id }, { legacy: true, speed: true })
  for (const row of aiRows) addRow(row, { ai: true })
  for (const row of dueRows) addRow(row, { due: true })

  for (const entry of bank) {
    const id = norm(entry.word)
    const prior = map.get(id)
    if (prior) {
      prior.common = !entry.custom
      prior.custom = customIds.has(id)
      prior.meaning ||= entry.meaning
      prior.parts ||= entry.parts
      prior.note ||= entry.note
    } else addRow(entry, { common: !entry.custom })
  }
  for (const word of shelfWords) {
    const id = norm(word)
    if (!id) continue
    const prior = map.get(id)
    if (prior) prior.shelf = true
    else addRow({ word }, { shelf: true })
  }
  // A saved round can contain an imported word that is absent from the current bank.
  for (const round of state.rounds || []) {
    for (const attempt of round.items || []) {
      if (!attempt.resolved) continue
      const id = norm(attempt.word)
      if (!map.has(id)) addRow({ word: attempt.word, meaning: attempt.meaning, category: attempt.category })
      const entry = map.get(id)
      if (entry && !attempt.firstCorrect) entry.wrong = true
    }
  }
  const queued = new Set(state.queue || [])
  for (const id of dueIds) {
    if (!map.has(id)) addRow({ id, word: id }, { due: true })
  }

  const output = []
  for (const [id, entry] of map) {
    const key = entry.id || id
    const overrideRaw = meanings[key] ?? meanings[entry.word] ?? ''
    const override = typeof overrideRaw === 'string' ? overrideRaw.trim() : String(overrideRaw ?? '').trim()
    const existing = override || String(entry.meaning || '').trim()
    let resolved = existing
    if (typeof meaningFor === 'function') {
      try {
        const candidate = meaningFor(entry.word, existing)
        const text = typeof candidate === 'string' ? candidate : candidate?.meaning
        if (typeof text === 'string' && text.trim()) resolved = text
      } catch { /* keep existing meaning */ }
    }
    output.push({
      ...entry,
      id: key,
      word: String(entry.word),
      meaning: resolved || '',
      category: entry.category || (entry.custom ? 'custom' : ''),
      personal: entry.personal || personalIds.has(key),
      pending: entry.pending || queued.has(key),
      excluded: !!(state.quarantine?.[key] || state.words?.[key]?.paused || state.words?.[key]?.removed),
      legacy: entry.legacy || legacyIds.has(key),
      custom: !!(entry.custom || customIds.has(key)),
      shelf: !!(entry.shelf || entry.custom || customIds.has(key) || shelfIds.has(key)),
      favorite: favorites.has(key),
      due: !!(entry.due || dueIds.has(key)),
      ai: !!(entry.ai || aiIds.has(key)),
    })
  }
  return { entries: output, favorites }
}

function readScheduleDue(state) {
  try {
    const words = state.words && typeof state.words === 'object' ? state.words : {}
    const today = new Date()
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    return Object.entries(words)
      .filter(([, ws]) => ws && !ws.removed && !ws.paused && ws.due && ws.due <= date)
      .map(([id]) => id)
  } catch {
    return []
  }
}

const EMPTY_REVIEW = []
export default function WordShelf({ lab, onStart, onPage, initial, remember, reviewWords = EMPTY_REVIEW }) {
  const seed = initial && typeof initial === 'object' ? initial : {}
  const initialSelected = Array.isArray(seed.selected) ? seed.selected : Array.isArray(seed.selection) ? seed.selection : []
  const [source, setSource] = useState(() => (SOURCES.some(item => item.id === seed.source) ? seed.source : 'all'))
  const [letter, setLetter] = useState(() => {
    const value = typeof seed.letter === 'string' ? seed.letter.toUpperCase() : ''
    return LETTERS.includes(value) ? value : ''
  })
  const [query, setQuery] = useState(() => (typeof seed.query === 'string' ? seed.query : typeof seed.search === 'string' ? seed.search : ''))
  const [count, setCount] = useState(() => {
    const value = String(seed.count ?? seed.size ?? '')
    return COUNTS.includes(value) ? value : '10'
  })
  const [order, setOrder] = useState(() => (seed.order === 'shuffle' ? 'shuffle' : 'alpha'))
  const [mode, setMode] = useState(() => (MODES.includes(seed.mode) ? seed.mode : '练习'))
  const [page, setPage] = useState(() => {
    const value = Number(seed.page)
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 1
  })
  const [selected, setSelected] = useState(() => new Set(initialSelected.map(id => norm(id)).filter(Boolean)))
  const [shuffleSeed, setShuffleSeed] = useState(() => (Number.isFinite(Number(seed.seed)) ? Number(seed.seed) : 1))
  const [personalRows, setPersonalRows] = useState([])
  const [personalStatus, setPersonalStatus] = useState({ loading: false, error: '' })
  const [local] = useState(readLocalData)
  const [pasteText, setPasteText] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [meaningDraft, setMeaningDraft] = useState('')
  const listRef = useRef(null)
  const importRef = useRef(null)
  const [addStatus, setAddStatus] = useState('')

  useEffect(() => {
    let alive = true
    const bridge = typeof window !== 'undefined' ? window.webkit?.messageHandlers?.bank : null
    if (!bridge || typeof bridge.postMessage !== 'function') return undefined
    setPersonalStatus({ loading: true, error: '' })
    Promise.resolve()
      .then(() => bridge.postMessage({ op: 'personalWords' }))
      .then(raw => {
        if (!alive) return
        setPersonalRows(normalizePersonal(parsePersonalPayload(raw)))
        setPersonalStatus({ loading: false, error: '' })
      })
      .catch(() => {
        if (!alive) return
        setPersonalStatus({ loading: false, error: '个人词表读取失败，已显示本机可用词表。' })
      })
    return () => { alive = false }
  }, [])

  const data = useMemo(() => buildShelfEntries(lab.state, personalRows, local, reviewWords), [lab.state, personalRows, local, reviewWords])
  const { entries, favorites } = data
  const settings = lab?.settings || lab?.state?.settings || {}
  const rate = Number.isFinite(Number(settings.rate)) ? Number(settings.rate) : 0.85

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entries.filter(entry => {
      if (source === 'wrong' && !entry.wrong) return false
      if (source === 'pending' && !entry.pending) return false
      if (source === 'common' && !entry.common) return false
      if (source === 'personal' && !entry.personal) return false
      if (source === 'legacy' && !entry.legacy) return false
      if (source === 'custom' && !entry.shelf) return false
      if (source === 'favorites' && !entry.favorite && !favorites.has(entry.id)) return false
      if (source === 'due' && !entry.due) return false
      if (source === 'ai' && !entry.ai) return false
      if (letter && firstLetter(entry.word) !== letter) return false
      if (q) {
        const haystack = `${entry.word} ${entry.meaning || ''} ${entry.category || ''} ${entry.mistake || ''}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [entries, favorites, source, letter, query])

  const ordered = useMemo(() => orderEntries(filtered, order, shuffleSeed), [filtered, order, shuffleSeed])
  const selectedEntries = useMemo(() => {
    const picked = entries.filter(entry => selected.has(entry.id))
    return orderEntries(picked, order, shuffleSeed)
  }, [entries, selected, order, shuffleSeed])
  const trainEntries = useMemo(() => {
    const eligible = (selectedEntries.length ? selectedEntries : ordered).filter(entry => !entry.excluded)
    return selectedEntries.length || count === 'all' ? eligible : eligible.slice(0, Number(count) || 10)
  }, [selectedEntries, ordered, count])

  const totalPages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const pageEntries = useMemo(
    () => ordered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [ordered, currentPage],
  )

  useEffect(() => {
    if (page !== currentPage) setPage(currentPage)
  }, [page, currentPage])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [currentPage])

  useEffect(() => {
    if (typeof remember !== 'function') return
    remember({
      source,
      letter,
      query,
      count,
      order,
      mode,
      page: currentPage,
      selected: [...selected],
      seed: shuffleSeed,
    })
  }, [source, letter, query, count, order, mode, currentPage, selected, shuffleSeed, remember])

  const allResultsSelected = filtered.length > 0 && filtered.every(entry => selected.has(entry.id))
  const hasActiveFilter = source !== 'all' || letter !== '' || query.trim() !== ''

  const scrollListTop = () => {
    if (listRef.current) listRef.current.scrollTop = 0
  }
  const resetPage = () => {
    setPage(1)
    scrollListTop()
    // An explicit change of scope must not drill hidden selections.
    setSelected(new Set())
  }
  const toggleSelected = id => {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const toggleAllResults = () => {
    setSelected(prev => {
      const next = new Set(prev)
      if (filtered.length && filtered.every(entry => next.has(entry.id))) {
        for (const entry of filtered) next.delete(entry.id)
      } else {
        for (const entry of filtered) next.add(entry.id)
      }
      return next
    })
  }
  const clearFilters = () => {
    setSource('all')
    setLetter('')
    setQuery('')
    resetPage()
  }
  const clearSelection = () => setSelected(new Set())

  const addCustomWords = () => {
    const parsed = parseWordList(pasteText)
    if (!parsed.words.length) return
    const existingIds = new Set(entries.map(entry => entry.id))
    const existingCount = parsed.words.filter(item => existingIds.has(item.key)).length
    const novelWords = parsed.words.filter(item => !existingIds.has(item.key)).map(item => item.word)
    const currentShelf = normalizeShelfWords(lab?.state?.settings?.shelfWords ?? settings.shelfWords)
    const nextShelf = normalizeShelfWords([...currentShelf, ...parsed.words.map(item => item.word)])
    lab?.updateSettings?.({ shelfWords: nextShelf })
    let imported = 0
    if (novelWords.length && typeof lab?.importCustomWords === 'function') {
      const returned = lab.importCustomWords(novelWords)
      const count = Number(returned)
      imported = Number.isFinite(count) ? Math.max(0, count) : novelWords.length
    }
    const duplicateCount = Math.max(0, parsed.total - parsed.words.length)
    const message = `已加入自选词：新增导入 ${imported} 个，已有 ${existingCount} 个直接加入${duplicateCount ? `，重复 ${duplicateCount} 个已忽略` : ''}。`
    if (typeof lab?.notify === 'function') {
      setAddStatus('')
      lab.notify(message, 'success')
    } else {
      setAddStatus(message)
    }
    setPasteText('')
    if (importRef.current) importRef.current.open = false
    setSource('custom')
    setQuery('')
    setLetter('')
    setPage(1)
    scrollListTop()
  }

  const beginMeaning = entry => {
    setEditingId(entry.id)
    setMeaningDraft(entry.meaning || '')
  }
  const saveMeaning = entry => {
    const value = meaningDraft.trim()
    if (!value) { setEditingId(null); return }
    const current = lab?.settings?.meanings && typeof lab.settings.meanings === 'object'
      ? lab.settings.meanings
      : lab?.state?.settings?.meanings || {}
    lab?.updateSettings?.({ meanings: { ...current, [norm(entry.word)]: value } })
    setEditingId(null)
  }

  const start = () => {
    if (!trainEntries.length) return
    onStart?.(trainEntries.map(entry => ({ ...entry })), mode)
  }

  return (
    <section className="dlab ws-shelf" aria-label="词表">
      {lab.state.parkedRound && <button type="button" className="dlab-btn" onClick={() => {stopListening(); lab.resumeParked()}}>继续上次 · {lab.state.parkedRound.items.length} 词</button>}
      <div className="ws-bar" role="group" aria-label="词表筛选与开始">
        <label className="ws-field">
          <span className="ws-label">来源</span>
          <select aria-label="来源" value={source} onChange={event => { setSource(event.target.value); resetPage() }}>
            {SOURCES.map(item => <option key={item.id} value={item.id}>{item.label} · {item.id === 'all' ? entries.length : entries.filter(row => item.id === 'favorites' ? row.favorite : item.id === 'custom' ? row.shelf : row[item.id]).length}</option>)}
          </select>
        </label>
        <label className="ws-field ws-letter">
          <span className="ws-label">首字母</span>
          <select aria-label="首字母" value={letter} onChange={event => { setLetter(event.target.value); resetPage() }}>
            <option value="">全部</option>
            {LETTERS.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <div className="ws-search">
          <input
            type="search"
            aria-label="搜索"
            placeholder="搜索单词或释义"
            value={query}
            onChange={event => { setQuery(event.target.value); resetPage() }}
          />
        </div>
        <button
          type="button"
          className="ws-btn ws-select-all"
          aria-pressed={allResultsSelected}
          disabled={!filtered.length}
          onClick={toggleAllResults}
        >{allResultsSelected ? '取消全选' : '全选结果'}</button>
        <label className="ws-field">
          <span className="ws-label">数量</span>
          <select disabled={selectedEntries.length > 0} aria-label="训练数量" value={selectedEntries.length ? "selected" : count} onChange={event => setCount(event.target.value)}>
            {!!selectedEntries.length && <option value="selected">已选 {selectedEntries.length}</option>}
            {COUNTS.map(item => <option key={item} value={item}>{item === 'all' ? '全部' : item}</option>)}
          </select>
        </label>
        <label className="ws-field">
          <span className="ws-label">顺序</span>
          <select
            aria-label="顺序"
            value={order}
            onChange={event => {
              const next = event.target.value
              setOrder(next)
              if (next === 'shuffle') setShuffleSeed(value => value + 1)
              resetPage()
            }}
          >
            <option value="alpha">字母顺序</option>
            <option value="shuffle">随机打乱</option>
          </select>
        </label>
        <label className="ws-field">
          <span className="ws-label">练法</span>
          <select aria-label="练法" value={mode} onChange={event => setMode(event.target.value)}>
            {MODES.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <button type="button" className="ws-btn primary ws-start" aria-label="开始训练" disabled={personalStatus.loading || !trainEntries.length} onClick={start}>
          开始 · {trainEntries.length} 词
        </button>
      </div>

      <details className="ws-import" ref={importRef}><summary>＋ 添加单词</summary><div className="ws-add">
        <textarea
          className="ws-paste"
          rows={1}
          aria-label="粘贴添加自选词"
          placeholder="粘贴自选词，每行一个或用逗号分隔"
          value={pasteText}
          onChange={event => setPasteText(event.target.value)}
        />
        <button type="button" className="ws-btn ghost" disabled={!pasteText.trim()} onClick={addCustomWords}>添加自选词</button>
      </div></details>

      <div className="ws-meta">
        <span>{entries.length} 词 · 当前 {filtered.length} 个结果</span>
        {selectedEntries.length > 0 && (
          <span className="ws-selected-note">已选 {selectedEntries.length} 词{trainEntries.length < selectedEntries.length ? " · 已排除暂停或隔离词" : ""}</span>
        )}
        <span className="ws-train-count" aria-live="polite" aria-label={`本次训练 ${trainEntries.length} 词`}>本次训练 <b>{trainEntries.length}</b> 词</span>
        {selectedEntries.length > 0 && (
          <button type="button" className="ws-link" onClick={clearSelection}>清空选择</button>
        )}
        {typeof onPage === 'function' && (
          <button type="button" className="ws-link" onClick={() => onPage('due')}>到期盲测</button>
        )}
        {personalStatus.loading && <span className="ws-status">正在读取个人词表…</span>}
        {personalStatus.error && <span className="ws-status" role="status">{personalStatus.error}</span>}
        {addStatus && <span className="ws-status ws-import-status" role="status">{addStatus}</span>}
      </div>

      <ListenBar entries={trainEntries} rate={rate} />

      {!pageEntries.length ? (
        <div className="ws-empty" role="status">
          <p>{entries.length ? '没有匹配的单词，换个筛选条件试试。' : '词表还是空的，先粘贴添加自选词。'}</p>
          {hasActiveFilter && <button type="button" className="ws-btn" onClick={clearFilters}>清空筛选</button>}
        </div>
      ) : (
        <ul className="ws-list" ref={listRef}>
          {pageEntries.map(entry => (
            <li className="ws-row" key={entry.id} data-selected={selected.has(entry.id)}>
              <input
                type="checkbox"
                className="ws-check"
                aria-label={`选择 ${entry.word}`}
                checked={selected.has(entry.id)}
                onChange={() => toggleSelected(entry.id)}
              />
              <div className="ws-main">
                <strong className="ws-word">{entry.word}</strong>
              </div>
              <div className="ws-meaning-cell">
                {editingId === entry.id ? (
                  <form
                    className="ws-edit"
                    onSubmit={event => { event.preventDefault(); saveMeaning(entry) }}
                  >
                    <input
                      type="text"
                      aria-label={`为 ${entry.word} 补充释义`}
                      placeholder="输入中文释义"
                      value={meaningDraft}
                      autoFocus
                      onChange={event => setMeaningDraft(event.target.value)}
                      onKeyDown={event => { if (event.key === 'Escape') setEditingId(null) }}
                    />
                    <button type="submit" className="ws-btn primary">保存</button>
                    <button type="button" className="ws-btn ghost" onClick={() => setEditingId(null)}>取消</button>
                  </form>
                ) : (
                  <>
                    <span className={`ws-meaning${entry.meaning ? '' : ' is-empty'}`}>{entry.meaning || '暂无释义'}</span>
                    <button
                      type="button"
                      className={entry.meaning ? "ws-mini ws-edit-existing" : "ws-mini"}
                      aria-label={`补充 ${entry.word} 释义`}
                      onClick={() => beginMeaning(entry)}
                    >{entry.meaning ? '编辑' : '补充'}</button>
                  </>
                )}
              </div>
              <div className="ws-side">
                <button
                  type="button"
                  className="ws-star"
                  aria-label={`收藏 ${entry.word}`}
                  aria-pressed={entry.favorite}
                  onClick={() => lab?.toggleFavorite?.(entry.id)}
                >{entry.favorite ? '★' : '☆'}</button>
                <AccentButtons word={entry.word} rate={rate} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="ws-pager" aria-label="分页">
        <button type="button" className="ws-btn ghost" disabled={currentPage <= 1} onClick={() => { setPage(currentPage - 1); scrollListTop() }}>上一页</button>
        <span className="ws-page-no">第 {currentPage} / {totalPages} 页</span>
        <button type="button" className="ws-btn ghost" disabled={currentPage >= totalPages} onClick={() => { setPage(currentPage + 1); scrollListTop() }}>下一页</button>
      </div>
    </section>
  )
}
