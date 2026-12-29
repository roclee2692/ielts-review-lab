import { useRef, useState } from 'react'
import './titlePlans.css'
import { parseTitlePlansJson, planTitles, sanitizeTitlePlans } from './titlePlans.js'

export const MAX_PLAN_FILE_BYTES = 128 * 1024

function bankHandler() {
  try {
    return window.webkit?.messageHandlers?.bank || null
  } catch {
    return null
  }
}

async function copyText(text) {
  // Clipboard first (same order as FullCompanion.copyReview), then the
  // native bank bridge, then the caller falls back to a local select box.
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to native
  }
  const bank = bankHandler()
  try {
    if (bank && typeof bank.postMessage === 'function') {
      if ((await bank.postMessage({ op: 'copyTitle', text })) === 'ok') return true
    }
  } catch {
    // fall through to local fallback
  }
  return false
}

async function readFileText(file) {
  if (typeof file.text === 'function') return file.text()
  if (typeof file.arrayBuffer === 'function') {
    return new TextDecoder().decode(await file.arrayBuffer())
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('read-failed'))
    reader.readAsText(file)
  })
}

function sameTitles(a, b) {
  if (!a || !b) return false
  const sameList = (x, y) =>
    Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((v, i) => v === y[i])
  return sameList(a.listening, b.listening) && sameList(a.reading, b.reading)
}

function formatMean(value) {
  return Number.isFinite(value) ? `${value}%` : null
}

export default function TitlePlans({ titles, getTitles, disabled = false, onApplyTitles } = {}) {
  const [plans, setPlans] = useState(null)
  const [selectedId, setSelectedId] = useState('')
  const [msg, setMsg] = useState('')
  const [copyMsg, setCopyMsg] = useState('')
  const [fallbackText, setFallbackText] = useState('')
  const [undoSnapshot, setUndoSnapshot] = useState(null)
  const fallbackRef = useRef(null)
  // Race guards: every load (auto-open, explicit retry, local file) takes a
  // sequence number; only the newest request may apply its result. The
  // auto-load-on-first-open attempt fires at most once per mount, and a
  // successful load from any source satisfies it, so reopening the details
  // never reloads or clobbers the user's current group selection.
  const requestSeqRef = useRef(0)
  const inFlightRef = useRef(0)
  const autoAttemptedRef = useRef(false)

  const sets = plans?.sets || []
  const selected = sets.find((s) => s.id === selectedId) || sets[0] || null
  const all7 = selected ? planTitles(selected) : []

  function currentLR() {
    let t = titles || null
    try {
      const fromGetter = typeof getTitles === 'function' ? getTitles() : null
      if (fromGetter) t = fromGetter
    } catch {
      // keep the titles prop snapshot
    }
    return {
      listening: t?.listening ? [...t.listening] : ['', '', '', ''],
      reading: t?.reading ? [...t.reading] : ['', '', ''],
    }
  }

  function adopt(parsed, sourceMsg) {
    if (!parsed) {
      setMsg('选题单数据无效：版本、组数或题名不符合要求，未填入任何内容。')
      return false
    }
    setPlans(parsed)
    // Preserve the user's group when it still exists in the new data
    // (retry / reopen must not reset them to the first group).
    setSelectedId((prev) =>
      parsed.sets.some((s) => s.id === prev) ? prev : parsed.sets[0].id,
    )
    setUndoSnapshot(null)
    autoAttemptedRef.current = true
    setMsg(sourceMsg || `已加载 ${parsed.sets.length} 组选题单。`)
    return true
  }

  async function loadNative({ auto = false } = {}) {
    const requestSeq = ++requestSeqRef.current
    inFlightRef.current = requestSeq
    const isCurrent = () => requestSeq === requestSeqRef.current
    const finish = () => {
      if (inFlightRef.current === requestSeq) inFlightRef.current = 0
    }
    setMsg('')
    setCopyMsg('')
    const bank = bankHandler()
    if (!bank || typeof bank.postMessage !== 'function') {
      finish()
      // Auto-load on first open only fires when a native bridge is
      // available; when absent stay silent (no "null" noise) and let the
      // explicit button / local JSON file remain the user-driven paths.
      if (!auto) setMsg('未检测到原生题库：请选择本地 JSON 文件（128K 以内）。')
      return
    }
    let raw
    try {
      raw = await bank.postMessage({ op: 'companionTitlePlans' })
    } catch {
      finish()
      if (isCurrent()) setMsg('原生题库加载失败：请选择本地 JSON 文件（128K 以内）。')
      return
    }
    finish()
    if (!isCurrent()) return
    // Native absent/empty answers: actual null/undefined, empty text, or
    // the literal strings "null"/"undefined" some bridges return. Treat
    // all as "no/native plans yet" (never invalid-data, never rendered).
    const rawText = typeof raw === 'string' ? raw.trim() : null
    if (
      raw === null ||
      raw === undefined ||
      rawText === '' ||
      rawText === 'null' ||
      rawText === 'undefined'
    ) {
      setMsg('原生题库暂无选题单：请选择本地 JSON 文件（128K 以内）。')
      return
    }
    const parsed = typeof raw === 'string' ? parseTitlePlansJson(raw) : sanitizeTitlePlans(raw)
    adopt(parsed, parsed ? `已加载 ${parsed.sets.length} 组选题单。` : '')
  }

  function maybeAutoLoad() {
    if (autoAttemptedRef.current || inFlightRef.current) return
    autoAttemptedRef.current = true
    void loadNative({ auto: true })
  }

  function handleToggle(e) {
    if (e.currentTarget.open) maybeAutoLoad()
  }

  async function onFile(e) {
    const file = e.target.files && e.target.files[0]
    // Always reset so picking the same file again re-fires a change.
    e.target.value = ''
    if (!file) return
    // A user-chosen file is the newest intent: invalidate any in-flight
    // native/auto load so its late result cannot clobber this upload.
    const requestSeq = ++requestSeqRef.current
    inFlightRef.current = requestSeq
    const isCurrent = () => requestSeq === requestSeqRef.current
    const finish = () => {
      if (inFlightRef.current === requestSeq) inFlightRef.current = 0
    }
    setMsg('')
    if (typeof file.size === 'number' && file.size > MAX_PLAN_FILE_BYTES) {
      finish()
      setMsg('文件超过 128K，未加载。')
      return
    }
    let text
    try {
      text = await readFileText(file)
    } catch {
      finish()
      if (isCurrent()) setMsg('文件读取失败，未加载。')
      return
    }
    finish()
    if (!isCurrent()) return
    if (typeof text === 'string' && text.length > MAX_PLAN_FILE_BYTES) {
      setMsg('文件超过 128K，未加载。')
      return
    }
    adopt(parseTitlePlansJson(text), '')
  }

  async function handleCopy(text) {
    setCopyMsg('')
    setFallbackText('')
    if (await copyText(text)) {
      setCopyMsg('已复制题名')
      return
    }
    setFallbackText(text)
    setCopyMsg('自动复制失败：已选中下方文本，请手动复制（⌘C）。')
    setTimeout(() => {
      const el = fallbackRef.current
      if (el) {
        el.focus()
        el.select()
      }
    }, 0)
  }

  function handleFill() {
    if (!selected || disabled || typeof onApplyTitles !== 'function') return
    const snapshot = currentLR()
    const applied = { listening: [...selected.listening], reading: [...selected.reading] }
    onApplyTitles([...applied.listening], [...applied.reading])
    setUndoSnapshot({ before: snapshot, applied })
    setMsg('已填入听读 7 项（未更改计时、草稿、笔记与当前阶段）。')
  }

  function handleUndo() {
    if (!undoSnapshot?.before || disabled || typeof onApplyTitles !== 'function') return
    // Undo may only restore the pre-fill titles while the current titles
    // are still exactly what this fill applied (or, when a parent never
    // echoed the fill back, still the pre-fill titles). If the user has
    // since edited or reset any listening/reading title, the current
    // value differs from both and undo must never overwrite it.
    const current = currentLR()
    if (!sameTitles(current, undoSnapshot.applied) && !sameTitles(current, undoSnapshot.before)) {
      setUndoSnapshot(null)
      setMsg('听读题名已在填入后手动修改或重置，未撤销填入，以免覆盖你的修改。')
      return
    }
    onApplyTitles([...undoSnapshot.before.listening], [...undoSnapshot.before.reading])
    setUndoSnapshot(null)
    setMsg('已撤销填入，恢复填入前的听读题名。')
  }

  return (
    <div className="fc-card tp-card">
      <details onToggle={handleToggle}>
        <summary onClick={maybeAutoLoad}>
          <strong>九分学长 · 听读选题单</strong>
        </summary>
        <div className="tp-body">
          <small className="tp-note">题名需在九分学长搜题，非原卷。</small>
          <div className="tp-row">
            <button type="button" onClick={() => void loadNative()}>加载九分学长选题单</button>
            <label>
              选择本地 JSON 文件{' '}
              <input type="file" accept=".json,application/json" aria-label="选择本地 JSON 选题单文件" onChange={onFile} />
            </label>
          </div>
          {msg && <p aria-live="polite">{msg}</p>}
          {sets.length > 0 && (
            <>
              <div className="tp-row">
                <span>共 {sets.length} 组</span>
                <label>
                  选题组{' '}
                  <select aria-label="选择选题组" value={selected?.id || ''} onChange={(e) => setSelectedId(e.target.value)}>
                    {sets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id}
                        {s.tier ? ` · ${s.tier}` : ''}
                        {formatMean(s.listeningMean) ? ` · 听 ${formatMean(s.listeningMean)}` : ''}
                        {formatMean(s.readingMean) ? ` · 读 ${formatMean(s.readingMean)}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {selected && (
                  <span>
                    第 {selected.id} 组 · 听力 {selected.listening.length} 篇 · 阅读 {selected.reading.length} 篇
                    {selected.tier ? ` · ${selected.tier}` : ''}
                    {formatMean(selected.listeningMean)
                      ? ` · 听力平台平均正确率 ${formatMean(selected.listeningMean)}`
                      : ''}
                    {formatMean(selected.readingMean)
                      ? ` · 阅读平台平均正确率 ${formatMean(selected.readingMean)}`
                      : ''}
                  </span>
                )}
              </div>
              <div>
                <div>听力 · {selected?.listening.length ?? 4} 篇</div>
                {selected?.listening.map((title, i) => (
                  <div className="tp-title-row" key={`l${i}`}>
                    <span>L{i + 1}</span>
                    <span className="tp-title-text">{title}</span>
                    <button type="button" onClick={() => handleCopy(title)}>复制题名</button>
                  </div>
                ))}
                <div>阅读 · {selected?.reading.length ?? 3} 篇</div>
                {selected?.reading.map((title, i) => (
                  <div className="tp-title-row" key={`r${i}`}>
                    <span>R{i + 1}</span>
                    <span className="tp-title-text">{title}</span>
                    <button type="button" onClick={() => handleCopy(title)}>复制题名</button>
                  </div>
                ))}
              </div>
              <div className="tp-row">
                <button type="button" onClick={() => handleCopy(all7.join('\n'))}>复制全部 7 个题名</button>
                <button type="button" disabled={disabled || !selected} onClick={handleFill}>填入听读 7 项</button>
                {undoSnapshot && (
                  <button type="button" disabled={disabled} onClick={handleUndo}>撤销填入</button>
                )}
              </div>
            </>
          )}
          {copyMsg && <p aria-live="polite">{copyMsg}</p>}
          {fallbackText && (
            <textarea
              className="tp-fallback"
              aria-label="待复制题名（已选中）"
              rows={2}
              readOnly
              value={fallbackText}
              ref={fallbackRef}
              onFocus={(e) => e.target.select()}
            />
          )}
        </div>
      </details>
    </div>
  )
}
