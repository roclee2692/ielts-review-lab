import { useEffect, useRef, useState } from 'react'
import './fullCompanion.css'
import {
  FULL_EXAM_LOCK_KEY,
  FULL_OWNER_SESSION_KEY,
  FULL_SESSION_KEY,
  STAGES,
  advanceExpired,
  applyPastedTitles,
  buildReviewText,
  buildSummary,
  archiveSummary,
  clearSubjectTitles,
  clearTitle,
  clampMinutes,
  createFullState,
  effectiveTimesMs,
  finishAll,
  finishSubject,
  formatMs,
  isBlankFullState,
  liveSegmentMs,
  nextPart,
  parseTitleLines,
  partLabel,
  pauseFull,
  prepareReset,
  resumeFull,
  sanitizeFullState,
  selectPart,
  setTitle,
  stageSessionId,
  startFull,
  subjectDurationMs,
  totalRemainingMs,
  wordCount,
} from './fullCompanion.js'
import { getExamSessionEngine } from '../exam/ExamSessionEngine.js'
import { createExamLock } from '../fullExam/sessionLock.js'
import TitlePlans from './TitlePlans.jsx'

function newToken() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return `fc-${globalThis.crypto.randomUUID()}`
  return `fc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function loadInitial() {
  try {
    const raw = localStorage.getItem(FULL_SESSION_KEY)
    if (!raw) return createFullState()
    const parsed = sanitizeFullState(JSON.parse(raw))
    if (!parsed) return createFullState()
    const advanced = advanceExpired(parsed, Date.now())
    return advanced.status === 'finished' ? archiveSummary(advanced, Date.now()) : advanced
  } catch {
    return createFullState()
  }
}

export default function FullCompanion({ onExit } = {}) {
  // Cross-tab ownership via the tested exam lock under a companion-only key
  // (never the formal-exam lock key). Creating the lock object writes
  // nothing; acquisition happens in an effect. The owner id is reused from
  // per-tab sessionStorage when present so a same-tab reload adopts its own
  // previous lock instead of false-blocking itself, while another tab
  // (separate sessionStorage) presents a different owner and is blocked.
  const [examLock] = useState(() => {
    let ownerId = ''
    try {
      ownerId = sessionStorage.getItem(FULL_OWNER_SESSION_KEY) || ''
    } catch {
      // storage unavailable: fall through to a fresh in-memory owner id
    }
    if (!ownerId) ownerId = newToken()
    return { lock: createExamLock({ key: FULL_EXAM_LOCK_KEY, ownerId }), ownerId }
  })
  const [lockState, setLockState] = useState('pending') // pending | held | blocked
  const lockStateRef = useRef('pending')
  function applyLockState(next) {
    lockStateRef.current = next
    setLockState(next)
  }
  const locked = lockState === 'blocked'

  const [state, setState] = useState(loadInitial)
  const [now, setNow] = useState(() => Date.now())
  const [saveError, setSaveError] = useState(false)
  const [hint, setHint] = useState('')
  const [pasteMsg, setPasteMsg] = useState('')
  const [groupText, setGroupText] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  // Restore a persisted reset-undo snapshot after reload when the loaded
  // session is the blank fresh attempt carrying it in the same session object.
  const [canUndo, setCanUndo] = useState(() => !!state.undoSnapshot)
  const stateRef = useRef(state)
  stateRef.current = state
  const undoRef = useRef(state.undoSnapshot || null)
  // Async clipboard-paste guard: every commit (edit/reset/undo/apply) and
  // every new paste bumps this token, and leaving bumps it too, so a paste
  // resolving late can never overwrite newer state.
  const pasteTokenRef = useRef(0)
  const mountedRef = useRef(true)
  const lastRevRef = useRef(-1)
  const reconciledRef = useRef(false)
  const titleRefs = useRef({})

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      pasteTokenRef.current += 1
    }
  }, [])

  // Synchronous owner-only persistence. Used where a React state update may
  // be discarded by an immediate unmount (exit), so storage and the ref
  // always hold the latest committed state before any ancestor unmounts us.
  function persistNow(next) {
    try {
      localStorage.setItem(FULL_SESSION_KEY, JSON.stringify(next))
      setSaveError(false)
      return true
    } catch {
      setSaveError(true)
      return false
    }
  }

  function commit(next) {
    if (!next) return stateRef.current
    pasteTokenRef.current += 1
    const finalState = next.status === 'finished' ? archiveSummary(next, Date.now()) : next
    stateRef.current = finalState
    setState(finalState)
    return finalState
  }

  // Persist immediately on every change once we own the lock; never touch
  // single-subject keys, and a blocked/pending tab never writes at all.
  useEffect(() => {
    if (lockState !== 'held') return
    persistNow(state)
  }, [state, lockState])

  // Pagehide / hidden checkpoint so a reload always sees the latest anchor.
  // commit() keeps stateRef current synchronously, so a checkpoint before
  // the first tick (or before a pending render) still persists the newest
  // state instead of resurrecting the previous render's snapshot.
  useEffect(() => {
    function checkpoint() {
      if (lockStateRef.current !== 'held') return
      persistNow(stateRef.current)
      try {
        getExamSessionEngine().flushCheckpoint()
      } catch {
        // ignore
      }
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden') checkpoint()
    }
    window.addEventListener('pagehide', checkpoint)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', checkpoint)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Acquire the cross-tab lock in an effect (never during render). Controls
  // render optimistically while pending so the no-other-owner case stays
  // immediately usable; only a refused acquisition switches to read-only.
  // On unmount/pagehide the owner persists its latest state synchronously
  // and releases, so a same-tab reload can re-acquire at once (adopting the
  // reused owner id when the fallback record somehow survived).
  useEffect(() => {
    const { lock, ownerId } = examLock
    let cancelled = false
    try {
      if (sessionStorage.getItem(FULL_OWNER_SESSION_KEY) !== ownerId) {
        sessionStorage.setItem(FULL_OWNER_SESSION_KEY, ownerId)
      }
    } catch {
      // per-tab identity is best-effort; the lock itself still applies
    }
    function acquire() {
      let pending
      try {
        pending = lock.acquire()
      } catch {
        if (!cancelled) applyLockState('blocked')
        return
      }
      if (lock.isHeld()) applyLockState('held') // fallback path grants synchronously
      Promise.resolve(pending).then(
        (ok) => {
          if (!cancelled) applyLockState(ok ? 'held' : 'blocked')
        },
        () => {
          if (!cancelled) applyLockState(lock.isHeld() ? 'held' : 'blocked')
        },
      )
    }
    acquire()
    function onPageHide() {
      lock.release()
    }
    function onPageShow() {
      if (lockStateRef.current !== 'held') acquire()
    }
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      cancelled = true
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      if (lockStateRef.current === 'held') persistNow(stateRef.current)
      lock.release()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the shared engine mirroring the current full stage (never a second
  // simultaneous single exam: starting a stage replaces the engine session).
  useEffect(() => {
    if (lockState !== 'held') return
    const st = state
    const expected = stageSessionId(st)
    let engine
    try {
      engine = getExamSessionEngine()
    } catch {
      return
    }
    const cur = engine.getState()
    if (st.status === 'finished') {
      // Match any engine session belonging to this full session.
      const ownEngineSession =
        cur.sessionId === expected || cur.sessionId.startsWith(`${st.sessionId}:`)
      if (ownEngineSession && (cur.status === 'running' || cur.status === 'paused')) {
        lastRevRef.current = engine.dispatch({ type: 'FINISH' }).revision
      }
      return
    }
    if (st.status === 'idle') return
    const stage = STAGES[st.stageIndex]
    if (cur.sessionId !== expected || cur.subject !== stage.subject) {
      const title = (st.titles[stage.subject][st.partIndex] || '').trim()
      const next = engine.dispatch({
        type: 'START',
        payload: {
          sessionId: expected,
          subject: stage.subject,
          examId: `full-${st.sessionId}`,
          examTitle: title ? `全科 · ${stage.label} ${partLabel(st.stageIndex, st.partIndex)} · ${title}` : `全科 · ${stage.label}`,
          environment: 'companion',
          mode: 'practice',
          durationMs: subjectDurationMs(st, st.stageIndex),
          currentSection: st.partIndex,
          sectionElapsedMs: st.timesMs[stage.subject].slice(),
          startPaused: st.status === 'paused',
        },
      })
      lastRevRef.current = next.revision
      return
    }
    if (cur.status === 'expired') {
      const adv = advanceExpired(st, Date.now())
      if (adv !== st) commit(adv)
      return
    }
    let next = cur
    if (cur.status === 'running' && st.status === 'paused') next = engine.dispatch({ type: 'PAUSE' })
    else if (cur.status === 'paused' && st.status === 'running') next = engine.dispatch({ type: 'RESUME' })
    else if (
      (cur.status === 'running' || cur.status === 'paused') &&
      cur.currentSection !== st.partIndex
    ) {
      next = engine.dispatch({ type: 'SELECT_SECTION', payload: { section: st.partIndex } })
    }
    if (next !== cur) lastRevRef.current = next.revision
  }, [state, lockState])

  // One-time reconcile: menu-bar commands may have acted while this page was
  // away; prefer the engine's folded times for that stage over wall folding.
  useEffect(() => {
    if (lockState !== 'held' || reconciledRef.current) return
    reconciledRef.current = true
    const st = stateRef.current
    if (st.status === 'idle' || st.status === 'finished') return
    let engine
    try {
      engine = getExamSessionEngine()
    } catch {
      return
    }
    const cur = engine.getState()
    if (cur.sessionId !== stageSessionId(st)) return
    lastRevRef.current = cur.revision
    const stage = STAGES[st.stageIndex]
    const base = { ...st, timesMs: { ...st.timesMs, [stage.subject]: cur.sectionElapsedMs.slice() } }
    if (cur.status === 'expired' && st.status === 'running') {
      commit(advanceExpired(st, Date.now()))
    } else if (cur.status === 'paused' && st.status === 'running') {
      commit({ ...base, status: 'paused', segmentStartWall: null, pausedAt: Date.now(), partIndex: cur.currentSection })
    } else if (cur.status === 'running' && st.status === 'paused') {
      commit({ ...base, status: 'running', segmentStartWall: Date.now(), pausedAt: null, partIndex: cur.currentSection })
    } else if (
      (cur.status === 'running' || cur.status === 'paused') &&
      cur.currentSection !== st.partIndex
    ) {
      commit({
        ...base,
        partIndex: cur.currentSection,
        segmentStartWall: cur.status === 'running' ? Date.now() : null,
        status: cur.status,
      })
    }
  }, [lockState])

  // External (native menu) commands arrive through the engine subscription.
  useEffect(() => {
    if (lockState !== 'held') return
    let engine
    try {
      engine = getExamSessionEngine()
    } catch {
      return
    }
    return engine.subscribe((next) => {
      const st = stateRef.current
      if (st.status !== 'running' && st.status !== 'paused') return
      if (next.sessionId !== stageSessionId(st)) return
      if (next.revision <= lastRevRef.current) return
      lastRevRef.current = next.revision
      const ts = Date.now()
      if (next.status === 'expired') {
        commit(advanceExpired(st, ts))
      } else if (next.status === 'paused' && st.status === 'running') {
        commit(pauseFull(st, ts))
      } else if (next.status === 'running' && st.status === 'paused') {
        commit(resumeFull(st, ts))
      } else if (next.status === 'finished') {
        commit(finishAll(st, ts))
      } else if (
        (next.status === 'running' || next.status === 'paused') &&
        next.currentSection !== st.partIndex
      ) {
        commit(selectPart(st, next.currentSection, ts))
      }
    })
  }, [lockState])

  // Tick: refresh clocks and catch natural expiries. Lock heartbeat is
  // owned by createExamLock itself (fallback mode); no storage writes here.
  useEffect(() => {
    const timer = setInterval(() => {
      const ts = Date.now()
      setNow(ts)
      if (lockStateRef.current !== 'held') return
      const st = stateRef.current
      if (st.status === 'running') {
        const adv = advanceExpired(st, ts)
        if (adv !== st) commit(adv)
      }
    }, 500)
    return () => clearInterval(timer)
  }, [])

  const stage = STAGES[state.stageIndex]
  const effTimes = effectiveTimesMs(state, now)
  const stageElapsed = effTimes[stage.subject].reduce((a, b) => a + b, 0)
  const stageRem = state.status === 'finished' ? 0 : Math.max(0, subjectDurationMs(state, state.stageIndex) - stageElapsed)
  const totalRem = totalRemainingMs(state, now)
  const currentTitle = state.titles[stage.subject][state.partIndex] || ''
  const active = state.status === 'running' || state.status === 'paused'
  const finished = state.status === 'finished'
  const liveNow = liveSegmentMs(state, now)

  function handlePrimary() {
    const ts = Date.now()
    if (state.status === 'idle') commit(startFull(state, ts))
    else if (state.status === 'running') commit(pauseFull(state, ts))
    else if (state.status === 'paused') commit(resumeFull(state, ts))
  }

  function handleExit() {
    pasteTokenRef.current += 1
    const ts = Date.now()
    const current = stateRef.current
    // Leaving while running must never silently erase the session: fold the
    // live segment up to this instant, pause the native engine, and persist
    // synchronously BEFORE onExit can unmount us and discard the setState.
    // An already-paused/idle/finished latest state is likewise flushed now,
    // so edits made in the same tick as the exit click are not lost.
    const exiting =
      current.status === 'running'
        ? pauseFull(current, ts)
        : current.status === 'finished'
          ? archiveSummary(current, ts)
          : current
    if (lockStateRef.current === 'held') persistNow(exiting)
    if (exiting !== current) commit(exiting)
    if (current.status === 'running' || exiting.status === 'finished') {
      try {
        const engine = getExamSessionEngine()
        const engineState = engine.getState()
        if (
          engineState.sessionId === stageSessionId(current) &&
          (engineState.status === 'running' || engineState.status === 'paused')
        ) {
          lastRevRef.current = engine.dispatch({ type: 'PAUSE' }).revision
        }
      } catch {
        // ignore
      }
    }
    if (typeof onExit === 'function') onExit()
  }

  function handleReset() {
    pasteTokenRef.current += 1
    const ts = Date.now()
    const prev = stateRef.current
    // Pause/archive the previous run at this instant; the undo snapshot is
    // frozen (never a live `running` anchor), so undo cannot charge the
    // intervening blank-session time or resurrect a stale finished session
    // over the fresh one through the engine subscription.
    const { snapshot, fresh } = prepareReset(prev, ts)
    undoRef.current = snapshot
    setCanUndo(true)
    setPasteMsg('')
    setGroupText('')
    // Clear our native session synchronously so the old engine clock stops
    // ticking behind the blank UI. A native session that is not ours (a
    // single-subject exam) is left untouched. Recording the RESET revision
    // before committing prevents the subscription/sync effects from
    // looping the old session back over the fresh identity.
    try {
      const engine = getExamSessionEngine()
      const cur = engine.getState()
      if (cur.sessionId === stageSessionId(prev) || cur.sessionId === stageSessionId(snapshot)) {
        lastRevRef.current = engine.dispatch({ type: 'RESET', payload: { subject: 'listening' } }).revision
      }
    } catch {
      // ignore: the sync effect will still replace/start the fresh session
    }
    commit(fresh)
  }

  function handleUndo() {
    const snapshotRaw = undoRef.current || stateRef.current.undoSnapshot || null
    if (!snapshotRaw) return
    // Never overwrite new work entered on the fresh attempt after the reset:
    // undo is only available while that attempt is still blank. The snapshot
    // is kept, so clearing back to blank makes undo available again.
    if (!isBlankFullState(stateRef.current, Date.now())) return
    pasteTokenRef.current += 1
    undoRef.current = null
    setCanUndo(false)
    setGroupText('')
    // Defensive: snapshots from prepareReset are already frozen; if a
    // running snapshot ever slips through, pause it now rather than
    // restoring a stale anchor that would charge all intervening time.
    const pausedSnapshot =
      snapshotRaw.status === 'running' ? pauseFull(snapshotRaw, Date.now()) : snapshotRaw
    const snapshot = { ...pausedSnapshot, undoSnapshot: null }
    const freshState = stateRef.current
    // Align the native engine with the restored identity synchronously
    // (paused/finished starters, or RESET back to idle) so the menu state
    // matches the restored UI and no stale engine session keeps ticking.
    try {
      const engine = getExamSessionEngine()
      const cur = engine.getState()
      if (snapshot.status === 'idle') {
        if (cur.sessionId === stageSessionId(freshState)) {
          lastRevRef.current = engine.dispatch({ type: 'RESET', payload: { subject: 'listening' } }).revision
        }
      } else if (snapshot.status === 'paused' || snapshot.status === 'finished') {
        const stage = STAGES[snapshot.stageIndex]
        const title = (snapshot.titles[stage.subject][snapshot.partIndex] || '').trim()
        const applied = engine.dispatch({
          type: 'START',
          payload: {
            sessionId: stageSessionId(snapshot),
            subject: stage.subject,
            examId: `full-${snapshot.sessionId}`,
            examTitle: title ? `全科 · ${stage.label} ${partLabel(snapshot.stageIndex, snapshot.partIndex)} · ${title}` : `全科 · ${stage.label}`,
            environment: 'companion',
            mode: 'practice',
            durationMs: subjectDurationMs(snapshot, snapshot.stageIndex),
            currentSection: snapshot.partIndex,
            sectionElapsedMs: snapshot.timesMs[stage.subject].slice(),
            startPaused: snapshot.status === 'paused',
            finished: snapshot.status === 'finished',
          },
        })
        lastRevRef.current = applied.revision
      }
    } catch {
      // ignore: the sync effect reconciles on the next render
    }
    commit(snapshot)
  }

  function distributePaste(subject, partIndex, text) {
    const lines = parseTitleLines(text)
    if (lines.length >= 9 && subject === 'listening' && partIndex === 0) {
      const r = applyPastedTitles(stateRef.current, 'all', text)
      commit(r.state)
      setPasteMsg(`已粘贴 ${r.applied}/9 个标题`)
      return
    }
    if (lines.length === 7 && subject === 'listening' && partIndex === 0) {
      // Exactly like the 听读7行 plan: L4 + R3, writing titles retained.
      const r = applyPastedTitles(stateRef.current, 'all', text)
      commit(r.state)
      setPasteMsg('已粘贴 7 个标题（4 听力 + 3 阅读）')
      return
    }
    if (lines.length > 1) {
      const r = applyPastedTitles(stateRef.current, subject, text, partIndex)
      commit(r.state)
      setPasteMsg(`已粘贴 ${r.applied} 个标题`)
      return
    }
    commit(setTitle(stateRef.current, subject, partIndex, (text || '').trim()))
    setPasteMsg('已粘贴标题')
  }

  async function pasteViaButton(subject, partIndex) {
    setHint('')
    setPasteMsg('')
    const myToken = ++pasteTokenRef.current
    const stale = () => !mountedRef.current || pasteTokenRef.current !== myToken
    try {
      const text = await navigator.clipboard.readText()
      // Discard a paste that resolved after a reset/undo/edit/another paste
      // or after leaving: any of those bumped the token or unmounted us.
      if (stale()) return
      if (!text || !text.trim()) throw new Error('empty')
      distributePaste(subject, partIndex, text)
    } catch {
      if (stale()) return
      const el = titleRefs.current[`${subject}:${partIndex}`]
      if (el) {
        el.focus()
        el.select()
      }
      setHint('无法自动读取剪贴板：已定位到该标题输入框，请按 ⌘V 粘贴')
    }
  }

  function onTitlePaste(e, subject, partIndex) {
    const text = e.clipboardData ? e.clipboardData.getData('text') : ''
    if (parseTitleLines(text).length > 1) {
      e.preventDefault()
      distributePaste(subject, partIndex, text)
    }
  }

  // TitlePlans fill: replaces only listening/reading titles through the
  // local setTitle setter. Times, drafts, notes, scores/archive, writing
  // titles and the active stage are all carried over untouched.
  function applyPlanTitles(listening, reading) {
    const cur = stateRef.current
    if (cur.status === 'running' || cur.status === 'finished') return
    let next = cur
    ;(listening || []).slice(0, 4).forEach((t, i) => {
      next = setTitle(next, 'listening', i, typeof t === 'string' ? t : '')
    })
    ;(reading || []).slice(0, 3).forEach((t, i) => {
      next = setTitle(next, 'reading', i, typeof t === 'string' ? t : '')
    })
    commit(next)
  }

  function applyGroup7() {
    const lines = parseTitleLines(groupText)
    if (lines.length !== 7) {
      setPasteMsg('没有可用的标题行：每行一个标题')
      return
    }
    let next = stateRef.current
    lines.slice(0, 4).forEach((t, i) => {
      next = setTitle(next, 'listening', i, t)
    })
    lines.slice(4, 7).forEach((t, i) => {
      next = setTitle(next, 'reading', i, t)
    })
    commit(next)
    setPasteMsg('已应用听读 7 项（4 听力 + 3 阅读）')
  }

  function applyGroup(target) {
    const r = applyPastedTitles(stateRef.current, target, groupText)
    if (!r.applied) {
      setPasteMsg('没有可用的标题行：每行一个标题')
      return
    }
    commit(r.state)
    setPasteMsg(`已应用 ${r.applied}/${r.expected} 个标题`)
  }

  async function copyReview() {
    const text = buildReviewText(stateRef.current, Date.now())
    setCopyStatus('')
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text)
      } else {
        const bank = window.webkit?.messageHandlers?.bank
        if (!bank || (await bank.postMessage({ op: 'copyTitle', text })) !== 'ok') throw new Error('no-native')
      }
      setCopyStatus('已复制全科复盘')
    } catch {
      try {
        const bank = window.webkit?.messageHandlers?.bank
        if (bank && (await bank.postMessage({ op: 'copyTitle', text })) === 'ok') {
          setCopyStatus('已复制全科复盘')
          return
        }
      } catch {
        // fall through
      }
      setCopyStatus('复制失败：请在下方摘要中手动复制')
    }
  }

  if (locked) {
    return (
      <div className="fc">
        <header>
          <h1>全科计时</h1>
          <button type="button" onClick={() => onExit && onExit()}>返回单科</button>
        </header>
        <p className="fc-alert" role="alert">全科计时已在另一个窗口打开，本窗口只读。</p>
      </div>
    )
  }

  return (
    <div className="fc">
      <header>
        <h1>全科计时 · 听力+阅读+写作</h1>
        <button type="button" onClick={handleExit}>返回单科</button>
      </header>

      {saveError && <p className="fc-alert" role="alert">保存失败：本地存储可能已满，请先复制复盘备份。当前修改未写入存储。</p>}

      <div className="fc-card">
        <div className="fc-current">
          {finished
            ? '全科已结束'
            : `当前：${stage.label} · ${partLabel(state.stageIndex, state.partIndex)}${currentTitle ? ` · ${currentTitle}` : ''}`}
        </div>
        <div className="fc-clocks">
          <span>全科剩余 <b>{formatMs(totalRem)}</b></span>
          <span>{stage.label}剩余 <b>{formatMs(stageRem)}</b></span>
          <span>本科目已用 {formatMs(stageElapsed)}</span>
          <span>{state.status === 'running' ? '计时中' : state.status === 'paused' ? '已暂停' : state.status === 'finished' ? '已结束' : '未开始'}</span>
        </div>
        <div className="fc-row" style={{ marginTop: 10 }}>
          <button type="button" className="fc-primary" disabled={finished} onClick={handlePrimary}>
            {state.status === 'idle' ? '开始全科' : state.status === 'running' ? '暂停' : state.status === 'paused' ? '继续全科' : '已结束'}
          </button>
          <button
            type="button"
            disabled={!active || state.partIndex >= stage.count - 1}
            onClick={() => commit(nextPart(stateRef.current, Date.now()))}
          >
            下一段
          </button>
          <button type="button" disabled={!active} onClick={() => commit(finishSubject(stateRef.current, Date.now()))}>
            结束本科目
          </button>
          <button type="button" disabled={!active && !finished} onClick={() => commit(finishAll(stateRef.current, Date.now()))}>
            结束全科
          </button>
          <button type="button" onClick={handleReset}>全科重计并清空</button>
          {canUndo && (
            <button type="button" disabled={!isBlankFullState(state, now)} onClick={handleUndo}>撤销重计</button>
          )}
        </div>
        {canUndo && <span> 空白时可以撤销，填写新内容后暂停撤销。</span>}
      </div>

      <TitlePlans
        titles={state.titles}
        disabled={state.status === 'running' || finished}
        onApplyTitles={applyPlanTitles}
      />

      <div className="fc-card" aria-label="各科目进度">
        {STAGES.map((s, si) => (
          <div className="fc-stage-row" key={s.subject}>
            <span className="fc-stage-label">
              {s.label} {si === state.stageIndex && !finished ? '● ' : ''}
              {formatMs(effTimes[s.subject].reduce((a, b) => a + b, 0))} / {formatMs(subjectDurationMs(state, si))}
            </span>
            {Array.from({ length: s.count }, (_, pi) => {
              const isCurrent = si === state.stageIndex && pi === state.partIndex && !finished
              return (
                <button
                  key={pi}
                  type="button"
                  className={`fc-seg${isCurrent ? ' fc-seg-current' : ''}`}
                  aria-pressed={isCurrent}
                  aria-current={isCurrent ? 'true' : undefined}
                  aria-label={`${s.label} ${partLabel(si, pi)}${state.titles[s.subject][pi] ? ' · ' + state.titles[s.subject][pi] : ''}`}
                  disabled={si !== state.stageIndex || finished || state.status === 'idle'}
                  style={isCurrent ? { fontWeight: 700, background: 'rgba(127,127,127,0.28)', outline: '2px solid currentColor', outlineOffset: 1 } : undefined}
                  onClick={() => commit(selectPart(stateRef.current, pi, Date.now()))}
                >
                  {isCurrent ? '● ' : ''}
                  {s.short}
                  {pi + 1}
                  <small>{formatMs(effTimes[s.subject][pi])}</small>
                </button>
              )
            })}
          </div>
        ))}
        <small>点击段落可切换本节；超时会自动进入下一科目并把溢出计入下一科，不清零。</small>
      </div>

      <div className="fc-card">
        <div className="fc-row">
          {STAGES.map((s) => (
            <label key={s.subject}>
              {s.label}分钟{' '}
              <input
                type="number"
                min="1"
                max="180"
                aria-label={`${s.label}时长（分钟）`}
                disabled={state.status === 'running'}
                value={state.durationsMin[s.subject]}
                onChange={(e) =>
                  commit({
                    ...stateRef.current,
                    durationsMin: {
                      ...stateRef.current.durationsMin,
                      [s.subject]: clampMinutes(e.target.value, stateRef.current.durationsMin[s.subject]),
                    },
                  })
                }
              />
            </label>
          ))}
          <small>听力默认 32 分钟，可改；设置自动记住。</small>
        </div>
      </div>

      <div className="fc-card">
        <details>
          <summary>批量粘贴标题（听力 4 行 / 阅读 3 行 / 写作 2 行，或全部 9 行）</summary>
          <textarea
            aria-label="批量粘贴标题"
            rows={4}
            placeholder={'每行一个标题：听力 4 行 / 阅读 3 行 / 写作 2 行，或全部 9 行（听力→阅读→写作）'}
            value={groupText}
            onChange={(e) => setGroupText(e.target.value)}
          />
          <div className="fc-row" style={{ marginTop: 8 }}>
            <button type="button" onClick={() => applyGroup('listening')}>应用到听力（4行）</button>
            <button type="button" onClick={() => applyGroup('reading')}>应用到阅读（3行）</button>
            <button type="button" onClick={() => applyGroup('writing')}>应用到写作（2行）</button>
            <button type="button" onClick={() => applyGroup('all')}>应用全部9行</button>
            {parseTitleLines(groupText).length === 7 && (
              <button type="button" onClick={applyGroup7}>应用听读7行</button>
            )}
          </div>
        </details>
        {(pasteMsg || hint) && (
          <p aria-live="polite">
            {pasteMsg}
            {hint ? ` ${hint}` : ''}
          </p>
        )}
      </div>

      {STAGES.map((s, si) => (
        <fieldset key={s.subject}>
          <legend>
            {s.label}标题{' '}
            <button
              type="button"
              aria-label={`清空${s.label}全部标题`}
              disabled={!state.titles[s.subject].some(Boolean)}
              onClick={() => commit(clearSubjectTitles(stateRef.current, s.subject))}
            >
              清空本组
            </button>
          </legend>
          {state.titles[s.subject].map((title, pi) => (
            <div className="fc-row" key={pi}>
              <span>{partLabel(si, pi)} · {formatMs(effTimes[s.subject][pi])}</span>
              <input
                className="fc-title-input"
                aria-label={`${s.label} ${partLabel(si, pi)} 题目`}
                placeholder={s.subject === 'writing' ? (pi ? '大作文题目' : '小作文题目') : `${partLabel(si, pi)} 名称`}
                value={title}
                ref={(el) => {
                  if (el) titleRefs.current[`${s.subject}:${pi}`] = el
                }}
                onChange={(e) => commit(setTitle(stateRef.current, s.subject, pi, e.target.value))}
                onPaste={(e) => onTitlePaste(e, s.subject, pi)}
              />
              <button
                type="button"
                aria-label={`粘贴${s.label} ${partLabel(si, pi)} 标题`}
                onClick={() => pasteViaButton(s.subject, pi)}
              >
                粘贴
              </button>
              <button
                type="button"
                aria-label={`清空${s.label} ${partLabel(si, pi)} 标题`}
                disabled={!title}
                onClick={() => commit(clearTitle(stateRef.current, s.subject, pi))}
              >
                清空
              </button>
            </div>
          ))}
        </fieldset>
      ))}

      <div className="fc-card">
        <h2>写作草稿</h2>
        <div className="fc-row">
          <b>Task 1 · {wordCount(state.drafts.task1)} / 150 词</b>
          <b>Task 2 · {wordCount(state.drafts.task2)} / 250 词</b>
          {stage.subject === 'writing' && !finished && <span>当前写作已用 {formatMs(stageElapsed)}</span>}
        </div>
        <label>
          Task 1 草稿
          <textarea
            aria-label="写作 Task 1 草稿"
            rows={6}
            placeholder="小作文草稿"
            value={state.drafts.task1}
            onChange={(e) => commit({ ...stateRef.current, drafts: { ...stateRef.current.drafts, task1: e.target.value } })}
          />
        </label>
        <label>
          Task 2 草稿
          <textarea
            aria-label="写作 Task 2 草稿"
            rows={8}
            placeholder="大作文草稿"
            value={state.drafts.task2}
            onChange={(e) => commit({ ...stateRef.current, drafts: { ...stateRef.current.drafts, task2: e.target.value } })}
          />
        </label>
        <label>
          全科笔记
          <textarea
            aria-label="全科笔记"
            rows={4}
            placeholder="本套作答、分数和复盘笔记"
            value={state.notes}
            onChange={(e) => commit({ ...stateRef.current, notes: e.target.value })}
          />
        </label>
      </div>

      <div className="fc-card">
        <div className="fc-row">
          <button type="button" className="fc-primary" onClick={copyReview}>复制全科复盘</button>
          {copyStatus && <span aria-live="polite">{copyStatus}</span>}
        </div>
        {finished ? (
          <>
            <h2>全科小结</h2>
            <pre>{buildSummary(state, now)}</pre>
          </>
        ) : (
          <details>
            <summary>预览复盘 · 只复制，不自动发送</summary>
            <pre>{buildReviewText(state, now)}</pre>
          </details>
        )}
        <small>计时不会控制外部音频或切题。当前段已运行 {formatMs(liveNow)}。</small>
      </div>
    </div>
  )
}

// re-export for convenience with createFullState used by hosts/tests
export { createFullState }
