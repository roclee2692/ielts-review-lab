import { scheduleFeedback } from './feedbackClock.js'
import { readRhythm } from './rhythm.js'
import { pronounce } from '../domain/speedDictation.js'
// Session engine for the dictation lab: round lifecycle, playback sequence,
// timers, persistence. Audio callbacks are guarded by a monotonically
// increasing play token so stale callbacks can never start a timer or
// advance a question.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { accentAvailability, listVoices, useSpeech } from './audio.js'
import { offlineAvailable } from './offline.js'
import { accentLabel, nextAccent, pickAccent, previousAccent } from './core.js'
import {
  applySchedule, classifyRound, dateStr, estimateSeconds, freshWordState, independentPass,
  isCorrectAnswer, norm, tidy,
} from './core.js'
import {
  archiveActiveState, availableEntries, bankEntries, buildMixedSelection, clearDraft, clone,
  entryFor, freshState, loadState, makeRound, normalizeSize, pickRandom, recomputeOutcomes, saveDraft, saveState,
  shrinkPreview, shuffle, startRoundInState, STORAGE_KEY,
} from './store.js'

const AUTO_GAP = 420
const LOOP_GAP = 700
const DRAFT_SAVE_DELAY = 200

function holdNow() {
  const perf = globalThis.performance
  return perf && typeof perf.now === 'function' ? perf.now() : Date.now()
}

// Offline pack ships one clip per accent; treat those accents as available even
// when the system has no local voice installed. Only when the probe confirmed
// the index and every clip.
function mergeOfflineCounts(counts, offlineReady) {
  if (!offlineReady) return counts
  for (const accent of ['en-US', 'en-GB', 'en-AU']) counts[accent] = Math.max(counts[accent] || 0, 1)
  return counts
}

export function elapsedOf(item, at = Date.now()) {
  if (!item) return 0
  return (item.elapsed || 0) + (item.timerRunning && item.timerStart ? Math.max(0, at - item.timerStart) : 0)
}

export function useDictationLab({ autoStart = true } = {}) {
  const speech = useSpeech()
  const speechRef = useRef(speech)
  speechRef.current = speech

  const [state, setState] = useState(() => loadState())
  const stateRef = useRef(state)
  const [now, setNow] = useState(() => Date.now())
  const [notice, setNoticeState] = useState(null)
  const noticeTimer = useRef(null)
  const pendingSaveRef = useRef(null)
  const deferredSaveRef = useRef(false)
  const [saveError, setSaveError] = useState(false)
  const playTokenRef = useRef(0)
  const holdRef = useRef(null)
  // Never reuse a completion callback after pausing or changing the active word.
  const clearHold = useCallback(() => {
    holdRef.current?.timer?.()
    clearTimeout(holdRef.current?.watchdog)
    holdRef.current = null
  }, [])
  const gapTimerRef = useRef(null)
  const bootRef = useRef(false)
  const mountedRef = useRef(true)
  const tickRef = useRef(() => {})

  const clearNotice = useCallback(() => {
    if (noticeTimer.current) {
      clearTimeout(noticeTimer.current)
      noticeTimer.current = null
    }
    setNoticeState(null)
  }, [])

  const notify = useCallback((text, tone = 'info') => {
    if (noticeTimer.current) {
      clearTimeout(noticeTimer.current)
      noticeTimer.current = null
    }
    setNoticeState(text ? { text, tone } : null)
    if (text) {
      noticeTimer.current = setTimeout(() => {
        noticeTimer.current = null
        setNoticeState(null)
      }, 4600)
    }
  }, [])

  const flushDeferredSave = useCallback(() => {
    if (pendingSaveRef.current) {
      clearTimeout(pendingSaveRef.current)
      pendingSaveRef.current = null
    }
    if (!deferredSaveRef.current) return true
    deferredSaveRef.current = false
    const ok = saveState(stateRef.current)
    if (mountedRef.current) setSaveError(!ok)
    return ok
  }, [])

  const scheduleDeferredSave = useCallback(() => {
    deferredSaveRef.current = true
    if (pendingSaveRef.current) clearTimeout(pendingSaveRef.current)
    pendingSaveRef.current = setTimeout(() => {
      pendingSaveRef.current = null
      flushDeferredSave()
    }, DRAFT_SAVE_DELAY)
  }, [flushDeferredSave])

  useEffect(() => {
    mountedRef.current = true
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('pagehide', flushDeferredSave)
    }
    return () => {
      mountedRef.current = false
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('pagehide', flushDeferredSave)
      }
      clearHold()
      if (noticeTimer.current) {
        clearTimeout(noticeTimer.current)
        noticeTimer.current = null
      }
      if (gapTimerRef.current) clearTimeout(gapTimerRef.current)
      flushDeferredSave()
    }
  }, [clearHold, flushDeferredSave])

  const commit = useCallback((nextOrFn, { defer = false } = {}) => {
    const prev = stateRef.current
    const next = typeof nextOrFn === 'function' ? nextOrFn(prev) : nextOrFn
    stateRef.current = next
    setState(next)
    if (defer && saveDraft(next.activeRound)) {
      scheduleDeferredSave()
      return true
    }
    if (pendingSaveRef.current) {
      clearTimeout(pendingSaveRef.current)
      pendingSaveRef.current = null
    }
    deferredSaveRef.current = false
    const ok = saveState(next)
    setSaveError(!ok)
    return ok
  }, [scheduleDeferredSave])

  const cancelAudio = useCallback(() => {
    clearHold()
    playTokenRef.current += 1
    if (gapTimerRef.current) {
      clearTimeout(gapTimerRef.current)
      gapTimerRef.current = null
    }
    speechRef.current.cancel()
  }, [clearHold])

  // ── helpers ──────────────────────────────────────────────────────────────

  const copyRound = round => ({ ...round, items: round.items.map(item => ({ ...item })) })

  const commitRound = (prev, round, extra = {}) => {
    let next = { ...prev, ...extra, activeRound: round }
    if (round.stage === 'settled') next = recomputeOutcomes(next)
    return commit(next)
  }

  const alive = (token, roundId, index) => {
    if (!mountedRef.current || token !== playTokenRef.current) return false
    const round = stateRef.current.activeRound
    return !!(round && round.id === roundId && round.stage === 'answering' && !round.paused &&
      round.cursor === index && round.items[index] && !round.items[index].resolved)
  }

  function cfgFor(round, index) {
    const plan = round.voicePlan
    const settings = stateRef.current.settings
    const base = settings.accent || round.accent
    if (!plan) {
      const item = round.items[index]
      const locked = item.firstSoundAt != null && item.accent ? item.accent : ''
      // Balanced random: one of each accent per block of three; retests prefer a
      // different accent than the one this word was last heard in.
      const accent = pickAccent({
        index,
        plan: round.accentPlan,
        lastAccent: previousAccent(stateRef.current.rounds, item.wordId, round.id),
        random: !!settings.randomAccent,
        base,
        locked,
      })
      return { accent, offset: round.voiceOffset || 0 }
    }
    if (plan.mode === 'timed') return { accent: round.accent || base, offset: round.voiceOffset || 0 }
    if (plan.mode === 'samePerson') return { accent: base, offset: (round.voiceOffset || 0) + 1 }
    if (plan.mode === 'accent') return { accent: plan.accent || base, offset: 0 }
    if (plan.mode === 'mixed') {
      const counts = accentAvailability(listVoices())
      const order = [base, ...['en-US', 'en-GB', 'en-AU'].filter(accent => accent !== base)]
      const usable = order.filter(accent => counts[accent] > 0)
      const cycle = usable.length ? usable : [base]
      return { accent: cycle[index % cycle.length], offset: Math.floor(index / cycle.length) }
    }
    return { accent: base, offset: round.voiceOffset || 0 }
  }

  function advanceRound(round) {
    delete round.hold
    round.paused = false
    round.pauseReason = ''
    round.feedbackOpen = false
    if (round.cursor + 1 >= round.items.length) {
      round.stage = 'settled'
      round.partial = false
      round.settledAt = Date.now()
      round.cursor = round.items.length
      return true
    }
    round.cursor += 1
    return false
  }

  // A practice answer stays on its own line until both the optional dwell
  // and the spoken word finish. Feedback never increments the attempt counters.
  function holdAnswer(st, round, waitForClip = false) {
    const index = round.cursor
    const item = round.items[index]
    const prefs = readRhythm()
    const resumed = round.hold != null
    const delay = resumed ? round.hold.remaining : prefs.delay
    const replay = resumed ? !!round.hold.replay : prefs.replay === 'always'
    const manual = delay < 0
    const wall = Date.now()
    const deadline = manual ? Infinity : holdNow() + Math.max(0, delay)
    clearHold()
    clearTimeout(gapTimerRef.current)
    gapTimerRef.current = null
    item.timerRunning = false
    item.timerStart = null
    item.sounding = false
    round.hold = manual
      ? { remaining: -1, replay }
      : { remaining: Math.max(0, delay), replay, deadlineAt: wall + Math.max(0, delay) }
    round.feedbackOpen = true
    const gate = {
      deadline, timer: null, watchdog: null, voiceDone: false,
      waiting: true, replay, run: 0,
    }
    holdRef.current = gate
    commitRound(st, round)
    const valid = () => {
      const current = stateRef.current.activeRound
      return mountedRef.current && holdRef.current === gate && current?.id === round.id &&
        current.cursor === index && !current.paused && current.stage === 'answering'
    }
    const finish = () => {
      if (!valid() || manual) return
      const left = gate.deadline - holdNow()
      if (left > 0) {
        if (gate.timer == null) {
          gate.timer = scheduleFeedback(Math.min(2000, Math.ceil(left)), () => {
            gate.timer = null
            finish()
          })
        }
        return
      }
      if (gate.timer != null) {
        gate.timer()
        gate.timer = null
      }
      if (gate.voiceDone) continueAfterWrong()
    }
    const done = () => {
      if (!valid() || gate.voiceDone) return
      gate.voiceDone = true
      if (gate.watchdog) {
        clearTimeout(gate.watchdog)
        gate.watchdog = null
      }
      finish()
    }
    const playReplay = () => {
      if (!valid()) return
      gate.voiceDone = false
      const run = ++gate.run
      if (gate.watchdog) clearTimeout(gate.watchdog)
      gate.watchdog = setTimeout(done, 30000)
      playFeedback(round.id, index, () => {
        if (gate.run === run) done()
      })
    }
    gate.afterFirst = () => {
      if (!valid() || !gate.waiting) return
      gate.waiting = false
      if (gate.watchdog) {
        clearTimeout(gate.watchdog)
        gate.watchdog = null
      }
      if (!gate.replay) return done()
      playReplay()
    }
    gate.replayNow = () => {
      if (!valid() || gate.waiting) return
      if (gate.timer != null) {
        gate.timer()
        gate.timer = null
      }
      gate.replay = true
      playReplay()
    }
    // Arm the hold independently of audio. Only the later completion may advance.
    finish()
    if (waitForClip) gate.watchdog = setTimeout(done, 30000)
    if (!waitForClip) gate.afterFirst()
  }

  function replayHeld() {
    const st = stateRef.current
    const r = st.activeRound
    const gate = holdRef.current
    if (!r?.hold || r.paused || !gate || gate.waiting) return
    const idx = r.cursor
    const item = r.items[idx]
    if (!item || item.resolved) return
    const round = copyRound(r)
    round.hold = { ...r.hold, replay: true }
    commitRound(st, round)
    gate.replayNow()
  }

  function playFeedback(roundId, index, done) {
    if (!done && readRhythm().replay === 'off') return
    const st = stateRef.current
    const round = st.activeRound
    if (!round || round.id !== roundId) return
    const item = round.items[index]
    if (!item) return
    const cfg = cfgFor(round, index)
    playTokenRef.current += 1
    if (gapTimerRef.current) {
      clearTimeout(gapTimerRef.current)
      gapTimerRef.current = null
    }
    speechRef.current.cancel()
    speechRef.current.speak(item.category==='number'?pronounce({say:item.word}):item.word, {
      onEnd: done, onError: done,
      word: item.word,
      accent: cfg.accent,
      offset: cfg.offset,
      rate: st.settings.rate ?? 1,
    })
  }

  // ── playback ─────────────────────────────────────────────────────────────

  function handleAudioError(roundId, index, reason) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.id !== roundId || round0.stage !== 'answering' || round0.cursor !== index) return
    cancelAudio()
    const round = copyRound(round0)
    const item = round.items[index]
    if (!item || item.resolved) return
    const cfg = cfgFor(round, index)
    item.sounding = false
    if (reason === 'missing-voice' || reason === 'unsupported') {
      item.audioUnavailable = true
      item.audioError = reason === 'missing-voice'
        ? `未找到「${accentLabel(cfg.accent)}」的本地声线`
        : '当前浏览器不支持本地语音'
    } else {
      item.audioError = '本地朗读出错，已暂停本题（不计入限时统计）'
      item.systemInterrupted = true
    }
    round.paused = true
    round.pauseReason = 'audio'
    commit({ ...st, activeRound: round })
    notify(`${item.audioError}。可换一个口音或声线后重试。`, 'warn')
  }

  function launchPlay(roundId, index, { manual = false } = {}) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.id !== roundId || round0.stage !== 'answering' || round0.paused || round0.cursor !== index) return
    const item0 = round0.items[index]
    if (!item0 || item0.resolved) return
    const token = playTokenRef.current
    const cfg = cfgFor(round0, index)
    speechRef.current.speak(item0.category==='number'?pronounce({say:item0.word}):item0.word, {
      word: item0.word,
      accent: cfg.accent,
      offset: cfg.offset,
      rate: st.settings.rate ?? 1,
      onStart: () => {
        if (!alive(token, roundId, index)) return
        const s2 = stateRef.current
        const r2 = s2.activeRound
        if (!r2 || r2.hold) return
        const round = copyRound(r2)
        const item = round.items[index]
        if (!item || item.resolved) return
        const at = Date.now()
        item.plays = (item.plays || 0) + 1
        if (manual) item.extraReplays = (item.extraReplays || 0) + 1
        else item.autoPlays = (item.autoPlays || 0) + 1
        item.sounding = true
        item.audioStarted = true
        item.audioUnavailable = false
        item.audioError = ''
        if (item.firstSoundAt == null || (!manual && item.autoPlays === 1)) item.firstSoundAt = at
        item.accent = cfg.accent
        item.voiceOffset = cfg.offset
        commitRound(s2, round)
        setNow(at)
      },
      onEnd: () => {
        if (!alive(token, roundId, index)) return
        const held = holdRef.current
        if (held) {
          if (held.waiting) held.afterFirst()
          return
        }
        afterPlayEnd(roundId, index, token, manual)
      },
      onError: reason => {
        if (!alive(token, roundId, index)) return
        const held = holdRef.current
        if (held) {
          if (held.waiting) held.afterFirst()
          return
        }
        handleAudioError(roundId, index, reason)
      },
    })
  }

  function afterPlayEnd(roundId, index, token, manual) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.id !== roundId || round0.stage !== 'answering' || round0.paused || round0.cursor !== index) return
    const round = copyRound(round0)
    const item = round.items[index]
    if (!item || item.resolved) return
    item.sounding = false
    const planned = round.plannedReplays
    const infinite = planned === Infinity || round.unlimited
    if (infinite) {
      commitRound(st, round)
      gapTimerRef.current = setTimeout(() => {
        gapTimerRef.current = null
        if (token !== playTokenRef.current) return
        launchPlay(roundId, index, { manual: false })
      }, LOOP_GAP)
      return
    }
    if (!manual && item.plays < planned) {
      commitRound(st, round)
      gapTimerRef.current = setTimeout(() => {
        gapTimerRef.current = null
        if (token !== playTokenRef.current) return
        launchPlay(roundId, index, { manual: false })
      }, AUTO_GAP)
      return
    }
    if (!item.timerStarted && item.firstAnswer === null) {
      item.timerStarted = true
      item.timerRunning = true
      item.timerStart = Date.now()
      item.elapsed = item.elapsed || 0
      commitRound(st, round)
      setNow(Date.now())
      return
    }
    commitRound(st, round)
  }

  function beginItem(roundId, index) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.id !== roundId || round0.stage !== 'answering' || round0.paused || round0.cursor !== index) return
    clearNotice()
    cancelAudio()
    const round = copyRound(round0)
    const item = round.items[index]
    if (!item || item.resolved) return
    if (item.firstAnswer !== null) {
      // Reopened feedback / timeout state: nothing to play automatically.
      item.sounding = false
      item.needsResume = false
      commitRound(st, round)
      return
    }
    round.items[index] = {
      ...item,
      plays: 0,
      autoPlays: 0,
      extraReplays: 0,
      sounding: false,
      firstSoundAt: null,
      firstKeyMs: null,
      audioStarted: false,
      audioUnavailable: false,
      audioError: '',
      systemInterrupted: false,
      needsResume: false,
      timerStarted: false,
      timerRunning: false,
      timerStart: null,
      elapsed: 0,
      answerMs: null,
    }
    commitRound(st, round)
    launchPlay(roundId, index, { manual: false })
  }

  // ── timer ────────────────────────────────────────────────────────────────

  function handleTimeout(roundId, index, elapsed) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.id !== roundId || round0.stage !== 'answering' || round0.paused || round0.cursor !== index) return
    const item0 = round0.items[index]
    if (!item0 || item0.resolved || item0.firstAnswer !== null) return
    cancelAudio()
    const round = copyRound(round0)
    const item = round.items[index]
    const at = Date.now()
    item.elapsed = elapsed
    item.timerRunning = false
    item.timerStart = null
    item.sounding = false
    item.expired = true
    const draft = tidy(item.draft)
    item.firstAnswer = draft
    item.firstCorrect = isCorrectAnswer(item.word, draft, { category: item.category })
    item.answerMs = Math.round(elapsed)
    if (round.mode === 'test') {
      item.resolved = true
      item.resolvedAt = at
      const finished = advanceRound(round)
      commitRound(st, round)
      if (!finished) beginItem(round.id, round.cursor)
      setNow(at)
      return
    }
    round.feedbackOpen = false
    commitRound(st, round)
    setNow(at)
  }

  function tick() {
    const at = Date.now()
    setNow(at)
    const st = stateRef.current
    const round = st.activeRound
    if (!round || round.stage !== 'answering' || round.paused) return
    const item = round.items[round.cursor]
    if (!item || item.resolved || !item.timerRunning || !item.timerStart) return
    const elapsed = elapsedOf(item, at)
    if (elapsed >= item.budgetMs) handleTimeout(round.id, round.cursor, elapsed)
  }
  tickRef.current = tick

  const timerRunning = !!(state.activeRound && state.activeRound.stage === 'answering' &&
    state.activeRound.items[state.activeRound.cursor]?.timerRunning)
  useEffect(() => {
    if (!timerRunning) return undefined
    const id = setInterval(() => tickRef.current(), 100)
    return () => clearInterval(id)
  }, [timerRunning, state.activeRound?.id, state.activeRound?.cursor])

  // ── answering ────────────────────────────────────────────────────────────

  function submitEnter() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering' || round0.paused) return
    const idx = round0.cursor
    if (round0.hold) return continueAfterWrong()
    const item0 = round0.items[idx]
    if (!item0 || item0.resolved) return
    const at = Date.now()
    const round = copyRound(round0)
    const item = round.items[idx]
    const draft = tidy(item.draft)

    if (item.firstAnswer !== null) {
      // Feedback or timeout-open state: Enter corrects with the original word, or continues.
      if (item.firstCorrect) {
        item.resolved = true
        item.resolvedAt = at
      } else if (!draft || norm(draft) === norm(item.firstAnswer)) {
        item.resolved = true
        item.resolvedAt = at
      } else if (isCorrectAnswer(item.word, draft, { category: item.category })) {
        item.corrected = true
        item.resolved = true
        item.resolvedAt = at
      } else {
        notify('还没写对：对照高亮再试，或点「继续」保留首答。', 'warn')
        return
      }
      if (item.timerRunning && item.timerStart) item.elapsed = elapsedOf(item, at)
      item.timerRunning = false
      item.timerStart = null
      item.sounding = false
      cancelAudio()
      const finished = advanceRound(round)
      commitRound(st, round)
      if (!finished) beginItem(round.id, round.cursor)
      else setNow(at)
      return
    }

    if (!draft) {
      notify('先写出你听到的词，或按 Tab 跳过。', 'warn')
      return
    }
    const correct = isCorrectAnswer(item.word, draft, { category: item.category })
    item.firstAnswer = draft
    item.firstCorrect = correct
    if (item.timerStarted) {
      item.elapsed = elapsedOf(item, at)
      item.answerMs = Math.round(item.elapsed)
    } else {
      item.answerMs = 0
      item.early = true
    }
    item.timerRunning = false
    item.timerStart = null
    item.sounding = false
    if (correct && round.mode === 'practice') return holdAnswer(st, round, !!item0.sounding)
    cancelAudio()

    if (correct) {
      item.resolved = true
      item.resolvedAt = at
      const finished = advanceRound(round)
      commitRound(st, round)
      if (!finished) beginItem(round.id, round.cursor)
      else setNow(at)
      return
    }
    if (round.mode === 'test') {
      item.resolved = true
      item.resolvedAt = at
      const finished = advanceRound(round)
      commitRound(st, round)
      if (!finished) beginItem(round.id, round.cursor)
      else setNow(at)
      return
    }
    // Practice: first mistake opens inline feedback immediately, keeps the input.
    round.feedbackOpen = true
    commitRound(st, round)
    setNow(at)
    playFeedback(round.id, idx)
  }

  function continueAfterWrong() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering' || round0.paused) return
    const idx = round0.cursor
    const item0 = round0.items[idx]
    if (!item0 || item0.resolved || item0.firstAnswer === null) return
    const at = Date.now()
    const round = copyRound(round0)
    const item = round.items[idx]
    if (item.timerRunning && item.timerStart) item.elapsed = elapsedOf(item, at)
    item.timerRunning = false
    item.timerStart = null
    item.sounding = false
    item.resolved = true
    item.resolvedAt = at
    cancelAudio()
    const finished = advanceRound(round)
    commitRound(st, round)
    if (!finished) beginItem(round.id, round.cursor)
    else setNow(at)
  }

  function skipCurrent() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering' || round0.paused) return
    const idx = round0.cursor
    const item0 = round0.items[idx]
    if (!item0 || item0.resolved) return
    const at = Date.now()
    const round = copyRound(round0)
    const item = round.items[idx]
    if (item.firstAnswer === null) {
      if (item.timerStarted) {
        item.elapsed = elapsedOf(item, at)
        item.answerMs = Math.round(item.elapsed)
      } else {
        item.answerMs = 0
        item.early = true
      }
      item.firstAnswer = tidy(item.draft)
      item.firstCorrect = false
      item.skipped = true
      item.skippedDraft = item.draft
    }
    item.timerRunning = false
    item.timerStart = null
    item.sounding = false
    item.resolved = true
    item.resolvedAt = at
    cancelAudio()
    const finished = advanceRound(round)
    commitRound(st, round)
    if (!finished) beginItem(round.id, round.cursor)
    else setNow(at)
  }

  function revealAnswer() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering' || round0.paused) return
    const idx = round0.cursor
    const item0 = round0.items[idx]
    if (!item0 || item0.resolved || item0.firstAnswer === null || item0.firstCorrect) return
    const round = copyRound(round0)
    round.items[idx].revealed = true
    round.feedbackOpen = true
    round.items[idx].sounding = false
    round.items[idx].timerRunning = false
    round.items[idx].timerStart = null
    cancelAudio()
    commitRound(st, round)
    playFeedback(round.id, idx)
    notify('已揭晓答案：本题首答已锁定，订正不算首答正确。', 'info')
  }

  function changeDraft(value, { composing = false, pasted = false } = {}) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering' || round0.paused || round0.hold) return
    const idx = round0.cursor
    const item0 = round0.items[idx]
    if (!item0 || item0.resolved) return
    const at = Date.now()
    const round = { ...round0, items: round0.items.slice() }
    const item = { ...round.items[idx] }
    round.items[idx] = item
    const prev = item.draft
    if (value !== prev) {
      if (item.firstAnswer === null && !composing) {
        if (pasted) item.edits = (item.edits || 0) + 1
        else if (prev.length > 0) {
          const appendedOne = value.length === prev.length + 1 && value.startsWith(prev)
          if (!appendedOne) item.edits = (item.edits || 0) + 1
        }
        if (item.firstKeyMs == null && prev.length === 0 && value.length > 0 && item.firstSoundAt != null) {
          item.firstKeyMs = Math.max(0, at - item.firstSoundAt)
        }
      }
      item.draft = value.slice(0, 160)
    }
    const draft = item.draft
    if (!composing && !item.resolved && round.mode === 'practice' && isCorrectAnswer(item.word, draft, { category: item.category })) {
      if (item.firstAnswer === null) {
        item.firstAnswer = tidy(draft)
        item.firstCorrect = true
        if (item.timerStarted) {
          item.elapsed = elapsedOf(item, at)
          item.answerMs = Math.round(item.elapsed)
        } else {
          item.answerMs = 0
          item.early = true
        }
        item.timerRunning = false
        item.timerStart = null
        item.sounding = false
        return holdAnswer(st, round, !!item0.sounding)
      }
      if (item.firstAnswer !== null && !item.firstCorrect) {
        item.corrected = true
        if (item.timerRunning && item.timerStart) item.elapsed = elapsedOf(item, at)
        item.timerRunning = false
        item.timerStart = null
        item.sounding = false
        return holdAnswer(st, round, !!item0.sounding)
      }
    }
    commit({ ...st, activeRound: round }, { defer: true })
  }

  // ── pause / preview / manual replay ──────────────────────────────────────

  function replayCurrent() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering' || round0.paused) return
    const idx = round0.cursor
    const item0 = round0.items[idx]
    if (!item0 || item0.resolved || item0.firstAnswer !== null) return
    if (gapTimerRef.current) {
      clearTimeout(gapTimerRef.current)
      gapTimerRef.current = null
    }
    playTokenRef.current += 1
    speechRef.current.cancel()
    launchPlay(round0.id, idx, { manual: true })
  }

  function pauseForPreview() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering' || round0.paused) return false
    const item0 = round0.items[round0.cursor]
    if (!item0 || item0.resolved) return false
    const at = Date.now()
    const round = copyRound(round0)
    const item = round.items[round.cursor]
    if (item.timerRunning && item.timerStart) {
      item.elapsed = elapsedOf(item, at)
      item.timerStarted = true
    }
    item.timerRunning = false
    item.timerStart = null
    item.sounding = false
    round.paused = true
    round.pauseReason = 'preview'
    if (round.hold && holdRef.current && round.hold.remaining >= 0) {
      round.hold = { ...round.hold, remaining: Math.max(0, holdRef.current.deadline - holdNow()),
        replay: round.hold.replay && !holdRef.current.voiceDone }
      delete round.hold.deadlineAt
    }
    cancelAudio()
    commitRound(st, round)
    setNow(at)
    return true
  }

  function playOne(text, opts = {}) {
    if (gapTimerRef.current) {
      clearTimeout(gapTimerRef.current)
      gapTimerRef.current = null
    }
    playTokenRef.current += 1
    const token = playTokenRef.current
    speechRef.current.cancel()
    speechRef.current.speak(text, {
      word: opts.word,
      accent: opts.accent || 'en-US',
      offset: opts.offset || 0,
      voiceName: opts.voiceName || '',
      rate: opts.rate ?? stateRef.current.settings.rate ?? 1,
      onStart: () => {
        if (token === playTokenRef.current) opts.onStart?.()
      },
      onEnd: () => {
        if (token === playTokenRef.current) opts.onEnd?.()
      },
      onError: reason => {
        if (token === playTokenRef.current) opts.onError?.(reason)
      },
    })
    return token
  }

  /** Preview from inside a live round: pauses the current timer first, keeps the draft. */
  function previewFromRound(text, opts = {}) {
    pauseForPreview()
    return playOne(text, opts)
  }

  function resumeCurrent() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering') return
    const item0 = round0.items[round0.cursor]
    if (!item0 || item0.resolved) return
    const at = Date.now()
    const round = copyRound(round0)
    const item = round.items[round.cursor]
    if (round.paused) {
      round.paused = false
      round.pauseReason = ''
      if (round.hold) return holdAnswer(st, round)
      if (item.firstAnswer !== null) {
        commitRound(st, round)
        return
      }
      if (item.timerStarted) {
        item.timerRunning = true
        item.timerStart = at
        item.sounding = false
        item.audioError = ''
        commitRound(st, round)
        setNow(at)
        return
      }
      commitRound(st, round)
      beginItem(round.id, round.cursor)
      return
    }
    if (item.needsResume) {
      item.needsResume = false
      if (item.firstAnswer !== null) {
        commitRound(st, round)
        return
      }
      commitRound(st, round)
      beginItem(round.id, round.cursor)
    }
  }

  // ── round boundaries ─────────────────────────────────────────────────────

  function settleActive() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering') return
    cancelAudio()
    const at = Date.now()
    const round = copyRound(round0)
    let cur = round.items[round.cursor]
    if (cur && !cur.resolved && cur.firstAnswer !== null) {
      cur.resolved = true
      cur.resolvedAt = at
      cur.sounding = false
      delete round.hold
      cur = round.items[++round.cursor]
    }
    const resolved = round.items.filter(item => item.resolved).length
    if (!resolved) {
      commit({ ...st, activeRound: null, parkedRound: round })
      return
    }
    if (cur && !cur.resolved) {
      cur.sounding = false
      cur.timerRunning = false
      cur.timerStart = null
    }
    round.stage = 'settled'
    round.partial = resolved < round.items.length
    round.settledAt = at
    round.paused = false
    round.pauseReason = ''
    round.feedbackOpen = false
    commitRound(st, round)
    setNow(at)
  }

  function resumePartial() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'settled' || !round0.partial) return
    cancelAudio()
    let cursor = round0.cursor
    if (cursor >= round0.items.length || round0.items[cursor]?.resolved) {
      cursor = round0.items.findIndex(item => !item.resolved)
    }
    if (cursor < 0) return
    const round = copyRound(round0)
    round.stage = 'answering'
    round.partial = false
    round.settledAt = null
    round.paused = false
    round.pauseReason = ''
    round.cursor = cursor
    const cur = round.items[cursor]
    cur.sounding = false
    cur.timerRunning = false
    cur.timerStart = null
    if (cur.firstAnswer === null) {
      cur.needsResume = true
      cur.plays = 0
      cur.autoPlays = 0
      cur.elapsed = 0
      cur.timerStarted = false
      cur.timerRunning = false
      cur.timerStart = null
      cur.firstSoundAt = null
      cur.answerMs = null
    }
    const next = {
      ...st,
      activeRound: round,
      words: clone(round.wordsBefore || st.words),
      queue: [...(round.queueBefore || st.queue)],
    }
    commit(next)
    if (cur.firstAnswer === null) beginItem(round.id, cursor)
  }

  function startSpec(spec) {
    let st = stateRef.current
    const prevRound = st.activeRound
    let entries = [...(spec.entries || [])]
    // Cross-round adjacency guard: the last word of the previous round should
    // not become the first word of the next round.
    if (!spec.preserveOrder && prevRound && entries.length > 1) {
      const lastId = [...prevRound.items].reverse().find(item => item.resolved)?.wordId
      if (lastId && entries[0].id === lastId) entries = [...entries.slice(1), entries[0]]
    }
    if (st.activeRound) {
      if (st.activeRound.stage !== 'settled') return false
      st = archiveActiveState(st)
    }
    const round = makeRound(st, { ...spec, entries, at: Date.now() })
    if (!round.items.length) {
      notify('没有可用的词，先检查词库或隔离项。', 'warn')
      return false
    }
    cancelAudio()
    const next = startRoundInState(st, round)
    commit(next)
    setNow(Date.now())
    beginItem(round.id, 0)
    return true
  }

  function startFromShelf(entries, mode = 'practice') {
    if (!entries?.length) return false
    const { settings } = stateRef.current
    return startSpec({ entries, mode, origin: 'initial', preserveOrder: true,
      plannedReplays: mode === 'test' ? 1 : settings.plannedReplays, note: '我的词表' })
  }

  function resumeParked() {
    const st = stateRef.current
    if (!st.parkedRound || st.activeRound) return
    const round = copyRound(st.parkedRound)
    round.wordsBefore = clone(st.words)
    round.queueBefore = [...st.queue]
    round.paused = false
    round.items[round.cursor].needsResume = false
    commit({ ...st, parkedRound: null, activeRound: round })
    beginItem(round.id, round.cursor)
  }

  function trainLegacy(entries) {
    const r=stateRef.current.activeRound
    if (r?.stage==='answering') {
      if (r.items.some(i=>i.resolved || i.firstAnswer!==null || i.draft)) {
        notify('请返回当前轮，先结算或完成未提交的作答。','warn')
        return false
      }
      cancelAudio()
      commit({...stateRef.current,activeRound:null})
    }
    return startFreshRound({entries,note:'我的词表'})
  }

  function startFreshRound(opts = {}) {
    const st0 = stateRef.current
    if (st0.activeRound && st0.activeRound.stage !== 'settled') return false
    const settings = st0.settings
    const pool = availableEntries(st0)
    const count = normalizeSize(opts.size ?? settings.bankSize, pool.length)
    const entries = opts.entries || pickRandom(pool, count)
    return startSpec({
      entries,
      mode: opts.mode || 'practice',
      plannedReplays: opts.plannedReplays ?? settings.plannedReplays,
      origin: 'initial',
      note: opts.note || '',
    })
  }

  function startShrinkRound() {
    let st = recomputeOutcomes(stateRef.current)
    const prev = st.activeRound
    if (!prev || prev.stage !== 'settled') return false
    const sel = shrinkPreview(st)
    if (!sel.entries.length) {
      notify('没有待练错词了，可以直接完成。', 'info')
      return false
    }
    const stall = prev.origin === 'shrink' && sel.entries.length >= (prev.targetIds?.length || 0)
    st = { ...st, shrinkStall: stall ? (st.shrinkStall || 0) + 1 : 0 }
    stateRef.current = st
    // 每轮重新打乱，不补词；目标集合不变。
    const entries = shuffle(sel.entries)
    return startSpec({
      entries,
      mode: 'practice',
      plannedReplays: st.settings.plannedReplays,
      origin: 'shrink',
      targetIds: entries.map(entry => entry.id),
      note: `越刷越少 · 待练 ${sel.ids.length} 词`,
    })
  }

  function startMixedRound({ newCount, knownCount } = {}) {
    let st = recomputeOutcomes(stateRef.current)
    if (!st.activeRound || st.activeRound.stage !== 'settled') return false
    stateRef.current = st
    const mix = { newCount: newCount ?? st.settings.mixedNew, knownCount: knownCount ?? st.settings.mixedKnown }
    const sel = buildMixedSelection(st, mix)
    if (!sel.all.length) {
      notify('现在没有可混合的词：最近新学和已会词都还是空的。', 'info')
      return false
    }
    return startSpec({
      entries: sel.all,
      mode: 'practice',
      plannedReplays: st.settings.plannedReplays,
      origin: 'mixed',
      targetIds: sel.targetIds,
      mixedIds: sel.mixedIds,
      note: `混合乱序 · ${sel.targetIds.length} + ${sel.newWords.length} + ${sel.knownWords.length}`,
    })
  }

  function scopeIds(selectionIds) {
    const st = recomputeOutcomes(stateRef.current)
    const round = st.activeRound
    if (!round || round.stage !== 'settled') return { st, ids: [] }
    stateRef.current = st
    if (selectionIds && selectionIds.length) return { st, ids: selectionIds }
    const stats = classifyRound(round, st.settings)
    if (round.origin === 'mixed' && round.targetIds?.length) {
      return { st, ids: round.targetIds.filter(id => round.items.some(item => item.wordId === id && !item.firstCorrect)) }
    }
    return { st, ids: stats.defaultScopeIds }
  }

  function startRetestRound(selectionIds) {
    const { st, ids: rawIds } = scopeIds(selectionIds)
    const round = st.activeRound
    if (!round) return false
    let ids = rawIds.filter(id => !st.quarantine?.[id])
    if (!ids.length && !selectionIds?.length) {
      // Nothing wrong: blind re-dictation of this round's answered words.
      ids = round.items.filter(item => item.resolved).map(item => item.wordId)
    }
    const entries = ids.map(id => entryFor(st, id)).filter(entry => !st.quarantine?.[entry.id])
    if (!entries.length) {
      notify('没有可重听写的词。', 'info')
      return false
    }
    return startSpec({
      entries,
      mode: 'test',
      plannedReplays: 1,
      origin: 'retest',
      targetIds: entries.map(entry => entry.id),
      note: '直接重听写 · 盲听',
    })
  }

  function startVoiceRetestRound(voiceMode, selectionIds) {
    const { st, ids: rawIds } = scopeIds(selectionIds)
    const round = st.activeRound
    if (!round) return false
    let ids = rawIds.filter(id => !st.quarantine?.[id])
    if (!ids.length && !selectionIds?.length) {
      ids = round.items.filter(item => item.resolved).map(item => item.wordId)
    }
    const entries = ids.map(id => entryFor(st, id)).filter(entry => !st.quarantine?.[entry.id])
    if (!entries.length) {
      notify('没有可复测的词。', 'info')
      return false
    }
    const base = st.settings.accent
    const counts = mergeOfflineCounts(accentAvailability(listVoices()), speech.offline?.ready ?? offlineAvailable())
    let voicePlan
    let label
    let budgetFactor = 1
    if (voiceMode === 'samePerson') {
      voicePlan = { mode: 'samePerson' }
      label = '同口音换人'
    } else if (voiceMode === 'accent') {
      const other = nextAccent(base, Object.keys(counts).filter(accent => counts[accent] > 0))
      if (!other) {
        notify('没有其他可用口音：请先在系统里安装另一种英语声线。', 'warn')
        return false
      }
      voicePlan = { mode: 'accent', accent: other }
      label = `换口音 · ${accentLabel(other)}`
    } else if (voiceMode === 'mixed') {
      voicePlan = { mode: 'mixed' }
      label = '混合口音'
    } else if (voiceMode === 'timed') {
      voicePlan = { mode: 'timed' }
      budgetFactor = 0.8
      label = '限时挑战 · 0.8 倍预算'
    } else {
      return false
    }
    return startSpec({
      entries,
      mode: 'test',
      plannedReplays: 1,
      budgetFactor,
      origin: 'voice',
      targetIds: entries.map(entry => entry.id),
      voicePlan,
      note: `换声复测 · ${label}`,
    })
  }

  function endAndSave() {
    let st = recomputeOutcomes(stateRef.current)
    if (!st.activeRound || st.activeRound.stage !== 'settled') return
    cancelAudio()
    stateRef.current = st
    const next = archiveActiveState(st)
    commit(next)
    notify('本轮已保存。可在「复习计划」回看，或开始下一轮。', 'success')
  }

  // ── settlement controls ──────────────────────────────────────────────────

  function mutateSettledItem(wordId, mutate) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'settled') return null
    const round = copyRound(round0)
    const item = round.items.find(entry => entry.wordId === wordId)
    if (!item) return null
    const result = mutate(item, round)
    commitRound(st, round)
    return result ?? item
  }

  function setCause(wordId, cause) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'settled') return
    const round = copyRound(round0)
    const item = round.items.find(entry => entry.wordId === wordId)
    if (!item) return
    const nextCause = item.cause === cause ? null : cause
    item.cause = nextCause
    item.audioSuspect = nextCause === 'audio'
    const quarantine = { ...(st.quarantine || {}) }
    if (nextCause === 'audio') quarantine[wordId] = { at: Date.now(), note: '用户报告：音频可疑（待人工复核）' }
    else if (item.cause !== 'audio') delete quarantine[wordId]
    let next = recomputeOutcomes({ ...st, activeRound: round, quarantine })
    next = {
      ...next,
      audioReports: nextCause === 'audio'
        ? [...(next.audioReports || []), { wordId, word: item.word, at: Date.now(), note: '音频可疑（用户报告，待复核）' }]
        : next.audioReports,
    }
    commit(next)
    notify(nextCause === 'audio' ? '已隔离本次音频：不计错词、不进下轮，可随时撤销。' : nextCause === '手滑' ? '已标记手滑：保留原始失分，不新增跨日任务。' : '已更新错因。', 'info')
  }

  function toggleRemoved(wordId) {
    let message = ''
    mutateSettledItem(wordId, item => {
      item.removedFromNext = !item.removedFromNext
      message = item.removedFromNext ? '已移出下轮（仍可回听，历史保留，可撤销）' : '已撤销移出，重新加入下轮候选'
    })
    if (message) notify(message, 'info')
  }

  function toggleFavorite(wordId) {
    commit(prev => {
      const has = (prev.favorites || []).includes(wordId)
      return { ...prev, favorites: has ? prev.favorites.filter(id => id !== wordId) : [...(prev.favorites || []), wordId] }
    })
  }

  function addMixedToQueue(ids) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'settled' || round0.origin !== 'mixed') return
    const round = copyRound(round0)
    const allowed = ids.filter(id => round.mixedIds.includes(id))
    if (!allowed.length) return
    round.targetIds = [...new Set([...round.targetIds, ...allowed])]
    commitRound(st, round)
    notify(`已把 ${allowed.length} 个混入错词加入下轮目标。`, 'success')
  }

  function undoAudioReport(wordId) {
    const st = stateRef.current
    const quarantine = { ...(st.quarantine || {}) }
    delete quarantine[wordId]
    let next = { ...st, quarantine }
    const round0 = st.activeRound
    if (round0 && round0.stage === 'settled') {
      const round = copyRound(round0)
      for (const item of round.items) {
        if (item.wordId === wordId) {
          if (item.cause === 'audio') item.cause = null
          item.audioSuspect = false
        }
      }
      next = recomputeOutcomes({ ...next, activeRound: round })
      commit(next)
    } else {
      commit(next)
    }
    notify('已撤销音频报告，恢复该词。', 'info')
  }

  function scheduleWord(wordId, action, opts = {}) {
    const st = stateRef.current
    if (st.activeRound) {
      notify('当前轮次还没保存。先完成本轮或结束并保存，再调整复习计划。', 'warn')
      return false
    }
    const ws = applySchedule(st.words[wordId] || freshWordState(), action, { today: dateStr(new Date()), date: opts.date })
    commit({ ...st, words: { ...st.words, [wordId]: ws } })
    notify(`已安排「${entryFor(st, wordId).word}」：${ws.reason}`, 'success')
    return true
  }

  function importCustomWords(words) {
    let added = []
    commit(prev => {
      const existing = new Set(bankEntries(prev).map(entry => entry.id))
      added = []
      for (const word of words) {
        const key = norm(word)
        if (!key || existing.has(key)) continue
        existing.add(key)
        added.push({ word: tidy(word), meaning: '' })
      }
      if (!added.length) return prev
      return { ...prev, customWords: [...prev.customWords, ...added] }
    })
    if (added.length) notify(`已加入 ${added.length} 个自选词。`, 'success')
    else notify('没有新词可加入：全部重复或为空。', 'info')
    return added.length
  }

  function updateSettings(patch) {
    commit(prev => ({ ...prev, settings: { ...prev.settings, ...patch } }))
  }

  function addContextTest(entry) {
    commit(prev => ({ ...prev, contextTests: [...(prev.contextTests || []), { ...entry, at: Date.now() }].slice(-300) }))
  }

  function addPairLog(entry) {
    commit(prev => ({ ...prev, pairLog: [...(prev.pairLog || []), { ...entry, at: Date.now() }].slice(-400) }))
  }

  function retryWithAccent(accent) {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering') return
    const round = copyRound(round0)
    const item = round.items[round.cursor]
    if (!item || item.resolved || item.firstAnswer !== null) return
    round.accent = accent
    round.paused = false
    round.pauseReason = ''
    item.audioUnavailable = false
    item.audioError = ''
    item.systemInterrupted = false
    item.sounding = false
    item.plays = 0
    item.autoPlays = 0
    item.elapsed = 0
    item.timerStarted = false
    item.timerRunning = false
    item.timerStart = null
    item.firstSoundAt = null
    commit({ ...st, activeRound: round })
    beginItem(round.id, round.cursor)
  }

  function setReplays(value) {
    const replays = value === Infinity || value === 'infinity' || value === '∞' ? Infinity : Math.max(1, Number(value) || 1)
    const st = stateRef.current
    const round0 = st.activeRound
    const settings = { ...st.settings, plannedReplays: replays }
    if (round0 && round0.stage === 'answering') {
      const round = copyRound(round0)
      round.plannedReplays = replays
      round.unlimited = replays === Infinity
      commitRound({ ...st, settings }, round)
      return
    }
    commit({ ...st, settings })
  }

  function setNextPlan(wordId, action, date) {
    mutateSettledItem(wordId, item => {
      if (!action) item.nextPlan = null
      else item.nextPlan = { action, date: date || '' }
    })
  }

  function startShrinkFromQueue() {
    const st = stateRef.current
    if (st.activeRound) return false
    const entries = []
    const ids = []
    for (const id of st.queue || []) {
      if (st.quarantine?.[id]) continue
      const ws = st.words?.[id]
      if (ws?.removed || ws?.paused) continue
      entries.push(entryFor(st, id))
      ids.push(id)
    }
    if (!entries.length) {
      notify('待练队列是空的。', 'info')
      return false
    }
    const shuffled = shuffle(entries)
    return startSpec({
      entries: shuffled,
      mode: 'practice',
      plannedReplays: st.settings.plannedReplays,
      origin: 'shrink',
      targetIds: shuffled.map(entry => entry.id),
      note: `越刷越少 · 待练 ${ids.length} 词`,
    })
  }

  function stopAudioToken(token) {
    if (token === playTokenRef.current) cancelAudio()
  }

  function retrySave() {
    const ok = saveState(stateRef.current)
    setSaveError(!ok)
    notify(ok ? '已重新保存。' : '仍然无法保存：浏览器存储不可用或已满，请保留本页并清理空间。', ok ? 'success' : 'warn')
  }

  function resetAll() {
    cancelAudio()
    if (pendingSaveRef.current) {
      clearTimeout(pendingSaveRef.current)
      pendingSaveRef.current = null
    }
    deferredSaveRef.current = false
    const fresh = freshState()
    stateRef.current = fresh
    setState(fresh)
    try {
      clearDraft()
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* ignore */
    }
    setSaveError(false)
    notify('已清空本机听写数据。', 'info')
  }

  // ── restore / first screen ───────────────────────────────────────────────

  function restoreActive() {
    const st = stateRef.current
    const round0 = st.activeRound
    if (!round0 || round0.stage !== 'answering') return
    cancelAudio()
    const round = copyRound(round0)
    const item = round.items[round.cursor]
    if (item && !item.resolved && item.firstAnswer === null) {
      item.needsResume = true
      item.sounding = false
      item.timerRunning = false
      item.timerStart = null
      item.elapsed = 0
      item.timerStarted = false
      item.plays = 0
      item.autoPlays = 0
      item.firstSoundAt = null
      item.firstKeyMs = null
      item.answerMs = null
    } else if (item) {
      item.sounding = false
      item.timerRunning = false
      item.timerStart = null
    }
    if (round.hold && round.hold.remaining >= 0 && Number.isFinite(round.hold.deadlineAt)) {
      round.hold = { ...round.hold, remaining: Math.max(0, round.hold.deadlineAt - Date.now()) }
      delete round.hold.deadlineAt
    }
    round.paused = !!round.hold
    round.pauseReason = round.hold ? 'feedback' : ''
    commit({ ...st, activeRound: round })
  }

  useEffect(() => {
    if (bootRef.current) return
    bootRef.current = true
    const st = stateRef.current
    if (st.activeRound) {
      restoreActive()
    } else if (autoStart && !st.parkedRound && !(st.rounds || []).length) {
      startFreshRound({})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const activeRound = state.activeRound
  const offlineReady = speech.offline?.ready ?? false
  const accentCounts = useMemo(() => mergeOfflineCounts(accentAvailability(speech.voices), offlineReady), [speech.voices, offlineReady])

  return {
    state, settings: state.settings, activeRound, now, notice, saveError,
    audioSource: speech.source, offline: speech.offline, supported: speech.supported, voices: speech.voices, accentCounts,
    elapsedOf,
    notify, clearNotice, retrySave, stopAudio: cancelAudio, stopAudioToken,
    submitEnter, changeDraft, skipCurrent, continueAfterWrong, revealAnswer,
    replayCurrent, previewFromRound, playOne, resumeCurrent, retryWithAccent, setReplays,
    settleActive, resumePartial, endAndSave,
    trainLegacy, startFromShelf, resumeParked, replayHeld, pauseForPreview, startFreshRound, startShrinkRound, startMixedRound, startRetestRound, startVoiceRetestRound,
    startShrinkFromQueue,
    setCause, toggleRemoved, toggleFavorite, addMixedToQueue, undoAudioReport, scheduleWord, setNextPlan,
    importCustomWords, updateSettings, resetAll, addContextTest, addPairLog,
    // exposed for tests / panels
    effectiveStats: () => {
      const r = stateRef.current.activeRound
      return r ? classifyRound(r, stateRef.current.settings) : null
    },
    estimateSeconds,
    independentPass,
  }
}

export default useDictationLab
