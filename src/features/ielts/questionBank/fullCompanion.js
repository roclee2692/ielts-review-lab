// Pure logic for 全科计时 (full LRW companion). All times are milliseconds.
// Wall-clock model: a running segment is anchored at segmentStartWall; elapsed
// is derived from Date.now(), so reload / hidden-tab catch-up preserves overrun
// without double-charging paused time (paused segments have no anchor).

export const FULL_SESSION_KEY = 'pair.full.session.v1'
// Legacy per-tab sessionStorage key. No longer used for locking: sessionStorage
// is per-tab (separate tabs never saw each other) yet survives a same-tab
// reload, so it both failed to lock other tabs and locked its own tab forever.
export const FULL_LOCK_KEY = 'pair.full.lock.v1'
// Distinct cross-tab lock key (localStorage owner record via createExamLock).
// Must never collide with the formal exam lock key.
export const FULL_EXAM_LOCK_KEY = 'irl-full-companion-lock:v1'
// Per-tab owner identity kept in sessionStorage so a same-tab reload reuses
// the owner id and adopts its own lock instead of being blocked by it, while
// a different tab (different sessionStorage) gets a different owner id.
export const FULL_OWNER_SESSION_KEY = 'pair.full.owner.v1'

export const DEFAULT_DURATIONS_MIN = Object.freeze({ listening: 32, reading: 60, writing: 60 })

export const STAGES = Object.freeze([
  Object.freeze({ subject: 'listening', label: '听力', short: 'L', count: 4 }),
  Object.freeze({ subject: 'reading', label: '阅读', short: 'R', count: 3 }),
  Object.freeze({ subject: 'writing', label: '写作', short: 'T', count: 2 }),
])

export function partLabel(stageIndex, partIndex) {
  const stage = STAGES[stageIndex] || STAGES[0]
  if (stage.subject === 'listening') return `Part ${partIndex + 1}`
  if (stage.subject === 'reading') return `P${partIndex + 1}`
  return `Task ${partIndex + 1}`
}

export function stageSessionId(state) {
  const stage = STAGES[state.stageIndex] || STAGES[0]
  return `${state.sessionId}:${stage.subject}`
}

function uid() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return `full-${globalThis.crypto.randomUUID()}`
  return `full-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function blankTitles() {
  return { listening: Array(4).fill(''), reading: Array(3).fill(''), writing: Array(2).fill('') }
}
function blankTimes() {
  return { listening: Array(4).fill(0), reading: Array(3).fill(0), writing: Array(2).fill(0) }
}
function cloneTimes(times) {
  return { listening: times.listening.slice(), reading: times.reading.slice(), writing: times.writing.slice() }
}
function cloneTitles(titles) {
  return { listening: titles.listening.slice(), reading: titles.reading.slice(), writing: titles.writing.slice() }
}

export function clampMinutes(value, fallback) {
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(180, Math.max(1, n))
}

export function createFullState(options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const d = options.durationsMin || {}
  return {
    version: 1,
    sessionId: typeof options.sessionId === 'string' && options.sessionId ? options.sessionId : uid(),
    status: 'idle',
    stageIndex: 0,
    partIndex: 0,
    durationsMin: {
      listening: clampMinutes(d.listening, DEFAULT_DURATIONS_MIN.listening),
      reading: clampMinutes(d.reading, DEFAULT_DURATIONS_MIN.reading),
      writing: clampMinutes(d.writing, DEFAULT_DURATIONS_MIN.writing),
    },
    titles: blankTitles(),
    timesMs: blankTimes(),
    drafts: { task1: '', task2: '' },
    notes: '',
    segmentStartWall: null,
    pausedAt: null,
    overrunMs: 0,
    startedAt: null,
    finishedAt: null,
    archive: null,
    // Frozen pre-reset run carried inside the fresh blank session object so
    // 撤销重计 survives a same-tab reload (same FULL_SESSION_KEY record, same
    // cross-tab lock). Null on ordinary/worked states and stripped nested.
    undoSnapshot: null,
    history: [],
    createdAt: now,
    updatedAt: now,
  }
}

function cleanArray(value, count, fallbackItem) {
  const out = Array(count).fill(fallbackItem)
  if (Array.isArray(value)) {
    for (let i = 0; i < count; i += 1) {
      if (typeof value[i] === typeof fallbackItem) out[i] = value[i]
    }
  }
  return out
}

export function sanitizeFullState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const base = createFullState({ now: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now() })
  base.sessionId = typeof raw.sessionId === 'string' && raw.sessionId ? raw.sessionId : base.sessionId
  base.status = ['idle', 'running', 'paused', 'finished'].includes(raw.status) ? raw.status : 'idle'
  base.stageIndex = Math.min(2, Math.max(0, Math.trunc(Number(raw.stageIndex)) || 0))
  base.partIndex = Math.min(
    (STAGES[base.stageIndex]?.count || 1) - 1,
    Math.max(0, Math.trunc(Number(raw.partIndex)) || 0),
  )
  const d = raw.durationsMin && typeof raw.durationsMin === 'object' ? raw.durationsMin : {}
  base.durationsMin = {
    listening: clampMinutes(d.listening, DEFAULT_DURATIONS_MIN.listening),
    reading: clampMinutes(d.reading, DEFAULT_DURATIONS_MIN.reading),
    writing: clampMinutes(d.writing, DEFAULT_DURATIONS_MIN.writing),
  }
  const t = raw.titles && typeof raw.titles === 'object' ? raw.titles : {}
  base.titles = {
    listening: cleanArray(t.listening, 4, ''),
    reading: cleanArray(t.reading, 3, ''),
    writing: cleanArray(t.writing, 2, ''),
  }
  const tm = raw.timesMs && typeof raw.timesMs === 'object' ? raw.timesMs : {}
  const cleanTimes = (arr, count) =>
    cleanArray(arr, count, 0).map((v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0))
  base.timesMs = {
    listening: cleanTimes(tm.listening, 4),
    reading: cleanTimes(tm.reading, 3),
    writing: cleanTimes(tm.writing, 2),
  }
  const dr = raw.drafts && typeof raw.drafts === 'object' ? raw.drafts : {}
  base.drafts = {
    task1: typeof dr.task1 === 'string' ? dr.task1 : '',
    task2: typeof dr.task2 === 'string' ? dr.task2 : '',
  }
  base.notes = typeof raw.notes === 'string' ? raw.notes : ''
  base.segmentStartWall =
    base.status === 'running' && Number.isFinite(raw.segmentStartWall) ? Math.round(raw.segmentStartWall) : null
  if (base.status === 'running' && base.segmentStartWall === null) base.segmentStartWall = Date.now()
  base.pausedAt = Number.isFinite(raw.pausedAt) ? Math.round(raw.pausedAt) : null
  base.overrunMs = Number.isFinite(raw.overrunMs) && raw.overrunMs > 0 ? Math.round(raw.overrunMs) : 0
  base.startedAt = Number.isFinite(raw.startedAt) ? Math.round(raw.startedAt) : null
  base.finishedAt = Number.isFinite(raw.finishedAt) ? Math.round(raw.finishedAt) : null
  base.archive =
    raw.archive && typeof raw.archive === 'object' && typeof raw.archive.sessionId === 'string'
      ? raw.archive
      : null
  base.history = Array.isArray(raw.history)
    ? raw.history.filter((h) => h && typeof h === 'object' && typeof h.sessionId === 'string')
    : []
  // Preserve a carried reset-undo snapshot (one level only: strip any nested
  // snapshot BEFORE recursing so depth is actually limited, and the snapshot
  // itself never carries a further snapshot, so restore cannot loop).
  base.undoSnapshot = null
  if (raw.undoSnapshot && typeof raw.undoSnapshot === 'object' && !Array.isArray(raw.undoSnapshot)) {
    const snap = sanitizeFullState({ ...raw.undoSnapshot, undoSnapshot: null })
    if (snap) base.undoSnapshot = { ...snap, undoSnapshot: null }
  }
  base.createdAt = Number.isFinite(raw.createdAt) ? Math.round(raw.createdAt) : base.createdAt
  base.updatedAt = Number.isFinite(raw.updatedAt) ? Math.round(raw.updatedAt) : base.createdAt
  return base
}

// ---------- derived times ----------

export function subjectDurationMs(state, stageIndex) {
  const stage = STAGES[stageIndex] || STAGES[0]
  return (state.durationsMin[stage.subject] || DEFAULT_DURATIONS_MIN[stage.subject]) * 60 * 1000
}

export function subjectElapsedMs(state, stageIndex) {
  const stage = STAGES[stageIndex] || STAGES[0]
  return state.timesMs[stage.subject].reduce((a, b) => a + b, 0)
}

export function liveSegmentMs(state, now) {
  if (state.status !== 'running' || state.segmentStartWall === null) return 0
  return Math.max(0, now - state.segmentStartWall)
}

export function effectiveTimesMs(state, now) {
  const times = cloneTimes(state.timesMs)
  if (state.status === 'running' && state.segmentStartWall !== null) {
    const stage = STAGES[state.stageIndex]
    times[stage.subject][state.partIndex] += Math.max(0, now - state.segmentStartWall)
  }
  return times
}

export function stageRemainingMs(state, now) {
  if (state.status === 'finished') return 0
  const times = effectiveTimesMs(state, now)
  const stage = STAGES[state.stageIndex]
  const elapsed = times[stage.subject].reduce((a, b) => a + b, 0)
  return subjectDurationMs(state, state.stageIndex) - elapsed
}

export function totalRemainingMs(state, now) {
  if (state.status === 'finished') return 0
  let total = stageRemainingMs(state, now)
  for (let i = state.stageIndex + 1; i < STAGES.length; i += 1) {
    total += subjectDurationMs(state, i) - subjectElapsedMs(state, i)
  }
  return Math.max(0, total)
}

export function formatMs(ms) {
  const totalSec = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

// ---------- transitions (immutable) ----------

function touch(state, now) {
  return { ...state, updatedAt: now }
}

// Fold the live segment into the current part, capped so the subject never
// exceeds its planned duration here; excess is reported via `excessMs`.
function foldLive(state, now) {
  const times = cloneTimes(state.timesMs)
  const extra = liveSegmentMs(state, now)
  if (extra <= 0 || state.status !== 'running') return { times, excessMs: 0, extraMs: 0 }
  const stage = STAGES[state.stageIndex]
  const room = Math.max(0, subjectDurationMs(state, state.stageIndex) - subjectElapsedMs(state, state.stageIndex))
  const applied = Math.min(extra, room)
  times[stage.subject][state.partIndex] += applied
  return { times, excessMs: extra - applied, extraMs: extra }
}

export function startFull(state, now) {
  if (state.status === 'running' || state.status === 'finished') return state
  return touch(
    {
      ...state,
      status: 'running',
      startedAt: state.startedAt ?? now,
      segmentStartWall: now,
      pausedAt: null,
    },
    now,
  )
}

export function pauseFull(state, now) {
  const advanced = advanceExpired(state, now)
  if (advanced.status !== 'running') return advanced
  const { times } = foldLive(advanced, now)
  return touch(
    { ...advanced, timesMs: times, status: 'paused', segmentStartWall: null, pausedAt: now },
    now,
  )
}

export function resumeFull(state, now) {
  if (state.status !== 'paused') return state
  return touch({ ...state, status: 'running', segmentStartWall: now, pausedAt: null }, now)
}

// Advance through every stage whose wall-clock budget is exhausted. Overrun
// past a stage is carried into the next stage's first part (never reset, never
// lost), and cascades if still beyond the next budget. Paused time is not
// charged because a paused segment has no anchor.
export function advanceExpired(state, now) {
  if (state.status !== 'running') return state
  let cur = state
  let guard = 0
  while (cur.status === 'running' && guard < 10) {
    guard += 1
    if (stageRemainingMs(cur, now) > 0) break
    const { times, excessMs: foldExcess } = foldLive(cur, now)
    const stageKey = STAGES[cur.stageIndex].subject
    const duration = subjectDurationMs(cur, cur.stageIndex)
    // A previous carry may already push this stage past its budget; trim that
    // much back off this stage and forward it (plus any fresh live excess).
    let trim = 0
    const sumAfterFold = times[stageKey].reduce((a, b) => a + b, 0)
    if (sumAfterFold > duration) {
      trim = sumAfterFold - duration
      let left = trim
      for (let i = cur.partIndex; i >= 0 && left > 0; i -= 1) {
        const take = Math.min(times[stageKey][i], left)
        times[stageKey][i] -= take
        left -= take
      }
      for (let i = times[stageKey].length - 1; i >= 0 && left > 0; i -= 1) {
        const take = Math.min(times[stageKey][i], left)
        times[stageKey][i] -= take
        left -= take
      }
    }
    const excessMs = trim + foldExcess
    const isLast = cur.stageIndex >= STAGES.length - 1
    if (isLast) {
      cur = touch(
        {
          ...cur,
          timesMs: times,
          overrunMs: cur.overrunMs + excessMs,
          status: 'finished',
          finishedAt: now,
          segmentStartWall: null,
          pausedAt: null,
        },
        now,
      )
      break
    }
    const nextStage = STAGES[cur.stageIndex + 1]
    const nextTimes = cloneTimes(times)
    nextTimes[nextStage.subject][0] += excessMs
    cur = touch(
      {
        ...cur,
        timesMs: nextTimes,
        stageIndex: cur.stageIndex + 1,
        partIndex: 0,
        segmentStartWall: now,
      },
      now,
    )
    // loop: carried overrun may already exhaust the new stage (extra is now 0)
  }
  return cur
}

export function nextPart(state, now) {
  const originStageIndex = state.stageIndex
  const advanced = advanceExpired(state, now)
  if (advanced.status === 'finished') return advanced
  // Stale action intended for the prior phase at the exact deadline: the
  // auto-advance already entered the next subject at part 0; applying the
  // prior phase's "next part" there would skip its first part.
  if (advanced.stageIndex !== originStageIndex) return advanced
  const stage = STAGES[advanced.stageIndex]
  if (advanced.partIndex >= stage.count - 1) return advanced
  const { times } = foldLive(advanced, now)
  return touch(
    {
      ...advanced,
      timesMs: times,
      partIndex: advanced.partIndex + 1,
      segmentStartWall: advanced.status === 'running' ? now : advanced.segmentStartWall,
    },
    now,
  )
}

export function selectPart(state, partIndex, now) {
  const originStageIndex = state.stageIndex
  const advanced = advanceExpired(state, now)
  if (advanced.status === 'finished') return advanced
  // A part index chosen in the prior phase must not be applied to the newly
  // auto-entered subject (it would jump that subject to a later part).
  if (advanced.stageIndex !== originStageIndex) return advanced
  const stage = STAGES[advanced.stageIndex]
  const target = Math.min(stage.count - 1, Math.max(0, Math.trunc(Number(partIndex)) || 0))
  if (target === advanced.partIndex) return advanced
  const { times } = foldLive(advanced, now)
  return touch(
    {
      ...advanced,
      timesMs: times,
      partIndex: target,
      segmentStartWall: advanced.status === 'running' ? now : advanced.segmentStartWall,
    },
    now,
  )
}

export function finishSubject(state, now) {
  const originStageIndex = state.stageIndex
  const advanced = advanceExpired(state, now)
  if (advanced.status === 'finished') return advanced
  // Stale "end this subject" from the prior phase at the exact deadline must
  // not also end the newly auto-entered subject and jump past it.
  if (advanced.stageIndex !== originStageIndex) return advanced
  const { times } = foldLive(advanced, now)
  if (advanced.stageIndex >= STAGES.length - 1) {
    // Ending writing early: finished, retaining the actual writing stage/part.
    return touch(
      {
        ...advanced,
        timesMs: times,
        status: 'finished',
        finishedAt: now,
        segmentStartWall: null,
        pausedAt: null,
      },
      now,
    )
  }
  return touch(
    {
      ...advanced,
      timesMs: times,
      stageIndex: advanced.stageIndex + 1,
      partIndex: 0,
      segmentStartWall: advanced.status === 'running' ? now : advanced.segmentStartWall,
    },
    now,
  )
}

export function finishAll(state, now) {
  const advanced = advanceExpired(state, now)
  if (advanced.status === 'finished') return advanced
  const { times } = foldLive(advanced, now)
  // Finished from any stage: retain the actual stage/part (timer shows 0).
  return touch(
    {
      ...advanced,
      timesMs: times,
      status: 'finished',
      finishedAt: now,
      segmentStartWall: null,
      pausedAt: null,
    },
    now,
  )
}

// A fresh post-reset attempt with nothing entered yet: not started, no live
// segment, no titles/drafts/notes and no charged time. Undo may only restore
// over such a blank attempt — never over new work entered after the reset —
// and an empty reset issued while blank must keep the earlier snapshot.
export function isBlankFullState(state, now = Date.now()) {
  if (!state || typeof state !== 'object') return false
  if (state.status !== 'idle' && state.status !== 'paused') return false
  if (state.startedAt !== null && state.startedAt !== undefined) return false
  if (state.stageIndex !== 0 || state.partIndex !== 0) return false
  if (state.overrunMs) return false
  const titles = state.titles || {}
  for (const stage of STAGES) {
    const list = titles[stage.subject]
    if (Array.isArray(list) && list.some((t) => typeof t === 'string' && t.trim())) return false
  }
  if ((state.drafts?.task1 || '').trim() || (state.drafts?.task2 || '').trim()) return false
  if ((state.notes || '').trim()) return false
  if (!state.timesMs || STAGES.some((s) => !Array.isArray(state.timesMs[s.subject]))) return false
  const times = effectiveTimesMs(state, now)
  for (const stage of STAGES) {
    if (times[stage.subject].some((ms) => ms > 0)) return false
  }
  return true
}

function carriedUndoSnapshot(state, now) {
  if (!state?.undoSnapshot || !isBlankFullState(state, now)) return null
  const snap = sanitizeFullState(state.undoSnapshot)
  return snap ? { ...snap, undoSnapshot: null } : null
}

// Freeze the run being replaced at the reset instant and build the fresh
// blank attempt. The undo snapshot is never left `running`: restoring it
// later must not charge the intervening (blank-session) time through a stale
// segmentStartWall anchor, and a finished run is archived exactly once so
// its history survives into the fresh state.
export function prepareReset(state, now) {
  const advanced = advanceExpired(state, now)
  // Empty double reset: resetting an already-blank fresh attempt must keep
  // the earlier recovery snapshot instead of replacing it with the blank.
  const preserved = carriedUndoSnapshot(advanced, now)
  const frozen =
    advanced.status === 'running'
      ? pauseFull(advanced, now)
      : advanced.status === 'finished'
        ? archiveSummary(advanced, now)
        : advanced
  const snapshot = preserved || { ...frozen, undoSnapshot: null }
  return { snapshot, fresh: resetBlank(snapshot, now) }
}

export function resetBlank(state, now) {
  const archived = state.status === 'finished' ? archiveSummary(state, now) : state
  // Same-session carried snapshot for the fresh state: an existing recovery
  // snapshot when resetting a blank attempt, otherwise the run just frozen.
  const undoSnapshot = carriedUndoSnapshot(state, now) || { ...archived, undoSnapshot: null }
  const fresh = createFullState({
    now,
    durationsMin: state.durationsMin,
    sessionId: uid(),
  })
  return {
    ...fresh,
    status: 'paused',
    pausedAt: now,
    history: archived.history ? archived.history.slice() : [],
    undoSnapshot,
  }
}

// ---------- titles / paste ----------

export function parseTitleLines(text) {
  if (typeof text !== 'string') return []
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function applyPastedTitles(state, target, text, startPart = 0) {
  const lines = parseTitleLines(text)
  if (!lines.length) return { state, applied: 0, expected: target === 'all' ? 9 : STAGES.find((s) => s.subject === target)?.count }
  const titles = cloneTitles(state.titles)
  let applied = 0
  // Direct 7-line paste at L1 distributes exactly like the 听读7行 plan:
  // 4 listening + 3 reading, writing titles retained (lines run out before
  // writing in the sequential loop below).
  const fromL1Seven =
    target === 'listening' && lines.length === 7 && (Math.trunc(Number(startPart)) || 0) === 0
  if (target === 'all' || fromL1Seven) {
    const order = ['listening', 'reading', 'writing']
    let lineIdx = 0
    for (const subject of order) {
      for (let i = 0; i < titles[subject].length && lineIdx < lines.length; i += 1) {
        titles[subject][i] = lines[lineIdx]
        lineIdx += 1
        applied += 1
      }
      if (lineIdx >= lines.length) break
    }
    return { state: touch({ ...state, titles }, state.updatedAt), applied, expected: target === 'all' ? 9 : 7 }
  }
  const stage = STAGES.find((s) => s.subject === target)
  if (!stage) return { state, applied: 0, expected: 0 }
  const from = Math.min(stage.count - 1, Math.max(0, Math.trunc(Number(startPart)) || 0))
  for (let i = from; i < stage.count && applied < lines.length; i += 1) {
    titles[target][i] = lines[applied]
    applied += 1
  }
  return { state: touch({ ...state, titles }, state.updatedAt), applied, expected: stage.count }
}

export function setTitle(state, subject, partIndex, value) {
  const stage = STAGES.find((s) => s.subject === subject)
  if (!stage || partIndex < 0 || partIndex >= stage.count) return state
  const titles = cloneTitles(state.titles)
  titles[subject][partIndex] = typeof value === 'string' ? value : ''
  return { ...state, titles }
}

export function clearTitle(state, subject, partIndex) {
  return setTitle(state, subject, partIndex, '')
}

export function clearSubjectTitles(state, subject) {
  const stage = STAGES.find((s) => s.subject === subject)
  if (!stage) return state
  const titles = cloneTitles(state.titles)
  titles[subject] = Array(stage.count).fill('')
  return { ...state, titles }
}

// ---------- word count / summary / archive ----------

export function wordCount(text) {
  if (typeof text !== 'string' || !text.trim()) return 0
  return text.trim().split(/\s+/).filter(Boolean).length
}

export function buildSummary(state, now = Date.now()) {
  const times = effectiveTimesMs(state, now)
  const lines = ['全科计时复盘 LRW']
  const totalUsed = STAGES.reduce(
    (sum, s) => sum + times[s.subject].reduce((a, b) => a + b, 0),
    0,
  )
  lines.push(`总用时 ${formatMs(totalUsed)}${state.overrunMs > 0 ? ` · 超时 ${formatMs(state.overrunMs)}` : ''}`)
  STAGES.forEach((stage, si) => {
    const dur = formatMs(subjectDurationMs(state, si))
    lines.push(`${stage.label}（计划 ${dur}）`)
    times[stage.subject].forEach((ms, pi) => {
      let line = `  ${partLabel(si, pi)} ${formatMs(ms)} · ${state.titles[stage.subject][pi] || '（未填）'}`
      if (stage.subject === 'writing') {
        const draft = state.drafts[pi === 0 ? 'task1' : 'task2'] || ''
        line += ` · ${wordCount(draft)}词`
      }
      lines.push(line)
    })
  })
  return lines.join('\n')
}

export function buildReviewText(state, now = Date.now()) {
  const parts = [buildSummary(state, now)]
  if (state.drafts.task1.trim() || state.drafts.task2.trim()) {
    parts.push('', '写作草稿')
    if (state.drafts.task1.trim()) parts.push(`Task 1\n${state.drafts.task1}`)
    if (state.drafts.task2.trim()) parts.push(`Task 2\n${state.drafts.task2}`)
  }
  if (state.notes.trim()) parts.push('', `笔记\n${state.notes}`)
  parts.push('', 'AI复盘要求：仅根据上面的计时与作答事实客观分析，给出恰好1条优先建议；缺失数据请注明，不要推断原因、不要归因，不要编造结果，不要强制反思，不要自动上传。')
  return parts.join('\n')
}

export function archiveSummary(state, now = Date.now()) {
  if (state.archive && state.archive.sessionId === state.sessionId) return state
  const entry = { sessionId: state.sessionId, at: now, summary: buildSummary(state, now) }
  return {
    ...state,
    archive: entry,
    history: [...(state.history || []), entry],
  }
}
