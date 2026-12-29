import { describe, it, expect } from 'vitest'
import {
  STAGES,
  advanceExpired,
  applyPastedTitles,
  archiveSummary,
  buildReviewText,
  buildSummary,
  createFullState,
  effectiveTimesMs,
  finishAll,
  finishSubject,
  isBlankFullState,
  nextPart,
  pauseFull,
  prepareReset,
  resetBlank,
  resumeFull,
  sanitizeFullState,
  selectPart,
  stageRemainingMs,
  startFull,
  totalRemainingMs,
  wordCount,
} from './fullCompanion.js'

const MIN = 60_000
const oneMin = { listening: 1, reading: 1, writing: 1 }

describe('fullCompanion defaults', () => {
  it('defaults to 32+60+60 with 4L/3R/2W parts', () => {
    const s = createFullState()
    expect(s.durationsMin).toEqual({ listening: 32, reading: 60, writing: 60 })
    expect(STAGES.map((x) => x.count)).toEqual([4, 3, 2])
    expect(totalRemainingMs(s, Date.now())).toBe(152 * MIN)
  })
})

describe('expiry / overrun across stage transition (fake wall clock)', () => {
  it('carries overrun into the next stage first part without resetting', () => {
    const t0 = 1_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 's1' }), t0)
    // 90s after start: listening (60s) expired 30s ago
    s = advanceExpired(s, t0 + 90_000)
    expect(s.stageIndex).toBe(1)
    expect(s.partIndex).toBe(0)
    expect(s.status).toBe('running')
    expect(s.timesMs.listening.reduce((a, b) => a + b, 0)).toBe(MIN)
    expect(s.timesMs.reading[0]).toBe(30_000)
    expect(s.overrunMs).toBe(0)
    // total remaining preserved: 30s reading left + 60s writing
    expect(totalRemainingMs(s, t0 + 90_000)).toBe(90_000)
    expect(stageRemainingMs(s, t0 + 90_000)).toBe(30_000)
  })

  it('cascades through multiple stages and finishes at the last expiry', () => {
    const t0 = 2_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 's2' }), t0)
    s = advanceExpired(s, t0 + 170_000)
    expect(s.stageIndex).toBe(2)
    expect(s.timesMs.writing[0]).toBe(50_000)
    s = advanceExpired(s, t0 + 190_000)
    expect(s.status).toBe('finished')
    expect(s.overrunMs).toBe(10_000)
    expect(s.timesMs.writing.reduce((a, b) => a + b, 0)).toBe(MIN)
  })

  it('does not double-charge paused time', () => {
    const t0 = 3_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 's3' }), t0)
    s = pauseFull(s, t0 + 10_000)
    expect(s.timesMs.listening[0]).toBe(10_000)
    s = resumeFull(s, t0 + 100_000)
    const times = effectiveTimesMs(s, t0 + 105_000)
    expect(times.listening[0]).toBe(15_000)
    expect(stageRemainingMs(s, t0 + 105_000)).toBe(45_000)
  })

  it('early finish subject and next part fold the live segment', () => {
    const t0 = 4_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 's4' }), t0)
    s = nextPart(s, t0 + 5_000)
    expect(s.partIndex).toBe(1)
    expect(s.timesMs.listening[0]).toBe(5_000)
    s = finishSubject(s, t0 + 8_000)
    expect(s.stageIndex).toBe(1)
    expect(s.partIndex).toBe(0)
    expect(s.timesMs.listening[1]).toBe(3_000)
    expect(s.timesMs.reading[0]).toBe(0)
  })
})

describe('cross-day / interrupted pause', () => {
  const DAY = 86_400_000

  it('does not charge the paused interval across a day boundary', () => {
    const t0 = 10_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'd1' }), t0)
    s = pauseFull(s, t0 + 10_000)
    // simulate an interrupted pause persisted the previous day and reloaded
    const reloaded = sanitizeFullState(JSON.parse(JSON.stringify(s)))
    expect(reloaded.status).toBe('paused')
    expect(reloaded.segmentStartWall).toBeNull()
    const resumed = resumeFull(reloaded, t0 + DAY)
    expect(effectiveTimesMs(resumed, t0 + DAY + 5_000).listening[0]).toBe(15_000)
  })

  it('a running segment crossing midnight still advances and cascades', () => {
    const t0 = 20_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'd2' }), t0)
    s = advanceExpired(s, t0 + DAY + 190_000)
    expect(s.status).toBe('finished')
    expect(s.timesMs.listening.reduce((a, b) => a + b, 0) + s.timesMs.reading.reduce((a, b) => a + b, 0) + s.timesMs.writing.reduce((a, b) => a + b, 0)).toBe(3 * MIN)
  })
})

describe('prepareReset freezes the previous run', () => {
  it('running reset snapshots paused at the reset instant, never a live anchor', () => {
    const t0 = 30_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'rr1' }), t0)
    const { snapshot, fresh } = prepareReset(s, t0 + 12_000)
    expect(snapshot.status).toBe('paused')
    expect(snapshot.segmentStartWall).toBeNull()
    expect(snapshot.timesMs.listening[0]).toBe(12_000)
    expect(fresh.status).toBe('paused')
    expect(fresh.sessionId).not.toBe('rr1')
    expect(fresh.timesMs.listening).toEqual([0, 0, 0, 0])
    // restoring the snapshot a day later charges none of the intervening time
    const restored = resumeFull(snapshot, t0 + 86_400_000)
    expect(effectiveTimesMs(restored, t0 + 86_400_000 + 3_000).listening[0]).toBe(15_000)
  })

  it('finished reset archives exactly once and preserves history into the fresh state', () => {
    const t0 = 40_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'rr2' }), t0)
    s = { ...s, status: 'finished', segmentStartWall: null, timesMs: { ...s.timesMs, listening: [1000, 0, 0, 0] } }
    const { snapshot, fresh } = prepareReset(s, t0 + 1000)
    expect(snapshot.history).toHaveLength(1)
    expect(fresh.history).toHaveLength(1)
    expect(fresh.archive).toBeNull()
  })
})

describe('stale actions at the exact deadline', () => {
  it('finishSubject/nextPart/selectPart from the prior phase do not jump past the auto-entered subject', () => {
    const t0 = 50_000_000
    const listening = startFull(
      createFullState({ now: t0, durationsMin: oneMin, sessionId: 'dl1' }),
      t0,
    )
    const finished = finishSubject(listening, t0 + MIN)
    expect(finished.stageIndex).toBe(1)
    expect(finished.partIndex).toBe(0)
    expect(finished.timesMs.reading[0]).toBe(0)
    expect(finished.timesMs.writing).toEqual([0, 0])

    const after = finishSubject(listening, t0 + MIN + 5_000)
    expect(after.stageIndex).toBe(1)
    expect(after.partIndex).toBe(0)
    expect(after.timesMs.reading[0]).toBe(5_000)

    const nxt = nextPart(listening, t0 + MIN)
    expect(nxt.stageIndex).toBe(1)
    expect(nxt.partIndex).toBe(0)

    const inPart3 = selectPart(listening, 2, t0 + 1_000)
    const sel = selectPart(inPart3, 3, t0 + MIN)
    expect(sel.stageIndex).toBe(1)
    expect(sel.partIndex).toBe(0)
  })

  it('actions before the deadline still apply within the same phase', () => {
    const t0 = 55_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'dl2' }), t0)
    s = selectPart(s, 2, t0 + 1_000)
    expect(s.partIndex).toBe(2)
    s = nextPart(s, t0 + 2_000)
    expect(s.stageIndex).toBe(0)
    expect(s.partIndex).toBe(3)
  })
})

describe('blank fresh attempt and carried reset undo', () => {
  it('empty double reset keeps the earlier recovery snapshot', () => {
    const t0 = 60_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'ub1' }), t0)
    s = { ...s, titles: { ...s.titles, listening: ['Trip', '', '', ''] } }
    const first = prepareReset(s, t0 + 10_000)
    expect(isBlankFullState(first.fresh, t0 + 10_000)).toBe(true)
    expect(first.fresh.undoSnapshot?.titles.listening[0]).toBe('Trip')
    expect(first.fresh.undoSnapshot?.undoSnapshot).toBeNull()

    const second = prepareReset(first.fresh, t0 + 20_000)
    expect(second.snapshot.titles.listening[0]).toBe('Trip')
    expect(second.fresh.undoSnapshot?.titles.listening[0]).toBe('Trip')
    expect(isBlankFullState(second.fresh, t0 + 20_000)).toBe(true)

    // carried snapshot survives a JSON round-trip (page reload) via sanitize
    const reloaded = sanitizeFullState(JSON.parse(JSON.stringify(first.fresh)))
    expect(reloaded.undoSnapshot?.titles.listening[0]).toBe('Trip')
    expect(reloaded.undoSnapshot?.undoSnapshot).toBeNull()
    expect(isBlankFullState(reloaded, t0 + 30_000)).toBe(true)
  })

  it('new work on the fresh attempt is not blank, and a legit reset snapshots that new work', () => {
    const t0 = 65_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'ub2' }), t0)
    s = { ...s, titles: { ...s.titles, listening: ['Old', '', '', ''] } }
    const { fresh } = prepareReset(s, t0 + 5_000)
    const dirty = { ...fresh, titles: { ...fresh.titles, listening: ['New', '', '', ''] } }
    expect(isBlankFullState(dirty, t0 + 6_000)).toBe(false)
    const again = prepareReset(dirty, t0 + 7_000)
    expect(again.snapshot.titles.listening[0]).toBe('New')
    expect(again.fresh.undoSnapshot?.titles.listening[0]).toBe('New')
  })
})

describe('ending writing early retains the actual stage and shows 0 remaining', () => {
  it('finishSubject/finishAll on writing finish at stage 2/part 0 with 0 stage remaining', () => {
    const t0 = 70_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'w-end' }), t0)
    s = finishSubject(s, t0 + 1_000)
    s = finishSubject(s, t0 + 2_000)
    expect(s.stageIndex).toBe(2)
    expect(s.partIndex).toBe(0)
    const done = finishSubject(s, t0 + 3_000)
    expect(done.status).toBe('finished')
    expect(done.stageIndex).toBe(2)
    expect(done.partIndex).toBe(0)
    expect(done.timesMs.writing[0]).toBe(1_000)
    expect(stageRemainingMs(done, t0 + 3_000)).toBe(0)

    const doneAll = finishAll(s, t0 + 4_000)
    expect(doneAll.status).toBe('finished')
    expect(doneAll.stageIndex).toBe(2)
    expect(doneAll.partIndex).toBe(0)
    expect(stageRemainingMs(doneAll, t0 + 4_000)).toBe(0)

    // Any finished run (here ended from listening) also shows 0 remaining.
    let early = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'w-end-early' }), t0)
    early = selectPart(early, 2, t0 + 1_000)
    const earlyDone = finishAll(early, t0 + 2_000)
    expect(earlyDone.stageIndex).toBe(0)
    expect(earlyDone.partIndex).toBe(2)
    expect(stageRemainingMs(earlyDone, t0 + 2_000)).toBe(0)
  })
})

describe('title paste parsing', () => {
  it('applies plain 4L / 3R / 2W and all 9 lines', () => {
    let s = createFullState({ sessionId: 'p1' })
    s = applyPastedTitles(s, 'listening', 'L1\nL2\nL3\nL4').state
    expect(s.titles.listening).toEqual(['L1', 'L2', 'L3', 'L4'])
    s = applyPastedTitles(s, 'reading', 'R1\nR2\nR3').state
    expect(s.titles.reading).toEqual(['R1', 'R2', 'R3'])
    s = applyPastedTitles(s, 'writing', 'W1\nW2').state
    expect(s.titles.writing).toEqual(['W1', 'W2'])
    const all = applyPastedTitles(createFullState({ sessionId: 'p2' }), 'all', 'a\nb\nc\nd\ne\nf\ng\nh\ni')
    expect(all.applied).toBe(9)
    expect(all.state.titles.writing).toEqual(['h', 'i'])
  })

  it('distributes multiline paste starting at the target part', () => {
    const s = applyPastedTitles(createFullState({ sessionId: 'p3' }), 'listening', 'X\nY', 2).state
    expect(s.titles.listening).toEqual(['', '', 'X', 'Y'])
  })

  it('7-line paste from L1 distributes L4+R3 exactly like the plan, retaining writing', () => {
    let s = createFullState({ sessionId: 'p7' })
    s = { ...s, titles: { ...s.titles, writing: ['KeepW1', 'KeepW2'] } }
    const r = applyPastedTitles(s, 'listening', 'L1\nL2\nL3\nL4\nR1\nR2\nR3', 0)
    expect(r.applied).toBe(7)
    expect(r.state.titles.listening).toEqual(['L1', 'L2', 'L3', 'L4'])
    expect(r.state.titles.reading).toEqual(['R1', 'R2', 'R3'])
    expect(r.state.titles.writing).toEqual(['KeepW1', 'KeepW2'])
  })
})

describe('buildReviewText AI instructions', () => {
  it('adds concise Chinese AI instructions without losing summary or drafts', () => {
    let s = createFullState({ sessionId: 'ai1' })
    s = applyPastedTitles(s, 'listening', 'Trip').state
    s = { ...s, drafts: { task1: 'one two', task2: '' } }
    const text = buildReviewText(s, Date.now())
    expect(text).toContain('Trip')
    expect(text).toContain('one two')
    expect(text).toContain('客观分析')
    expect(text).toContain('不要推断原因')
    expect(text).toContain('不要编造结果')
    expect(text).toContain('不要强制反思')
    expect(text).toContain('不要自动上传')
    expect(text).toContain('恰好1条优先建议')
    expect(text).toContain('事实')
    expect(text).toContain('缺失数据请注明')
    expect(text).toContain('不要归因')
  })
})

describe('reset / archive / word count / sanitize', () => {
  it('resetBlank keeps durations, blanks work, stays paused, archives finished history', () => {
    const t0 = 5_000_000
    let s = startFull(createFullState({ now: t0, durationsMin: oneMin, sessionId: 'r1' }), t0)
    s = { ...s, status: 'finished', segmentStartWall: null, timesMs: { ...s.timesMs, listening: [1000, 0, 0, 0] } }
    s = archiveSummary(s, t0)
    const fresh = resetBlank(s, t0 + 1000)
    expect(fresh.status).toBe('paused')
    expect(fresh.sessionId).not.toBe('r1')
    expect(fresh.durationsMin).toEqual(oneMin)
    expect(fresh.titles.listening).toEqual(['', '', '', ''])
    expect(fresh.history).toHaveLength(1)
    expect(fresh.archive).toBeNull()
  })

  it('archiveSummary is once-only per session', () => {
    const s = createFullState({ sessionId: 'a1' })
    const once = archiveSummary(s, 100)
    const twice = archiveSummary(once, 200)
    expect(twice.history).toHaveLength(1)
    expect(twice.archive.at).toBe(100)
  })

  it('word count and summary contain titles and per-part times', () => {
    expect(wordCount('  one two  three ')).toBe(3)
    expect(wordCount('')).toBe(0)
    let s = createFullState({ sessionId: 'w1' })
    s = applyPastedTitles(s, 'all', 'a\nb\nc\nd\ne\nf\ng\nh\ni').state
    s = { ...s, drafts: { task1: 'one two three', task2: '' }, status: 'finished', segmentStartWall: null }
    const summary = buildSummary(s, Date.now())
    expect(summary).toContain('Part 1')
    expect(summary).toContain('Task 1')
    expect(summary).toContain('3词')
  })

  it('sanitize clamps corrupt snapshots and restores a running anchor', () => {
    const s = sanitizeFullState({
      sessionId: 'x',
      status: 'running',
      stageIndex: 99,
      partIndex: -3,
      durationsMin: { listening: 9999 },
      titles: { listening: ['only'] },
      timesMs: { listening: [-5, 'bad', 1000] },
      segmentStartWall: 123,
    })
    expect(s.stageIndex).toBe(2)
    expect(s.partIndex).toBe(0)
    expect(s.durationsMin.listening).toBe(180)
    expect(s.durationsMin.reading).toBe(60)
    expect(s.titles.listening).toEqual(['only', '', '', ''])
    expect(s.timesMs.listening[2]).toBe(1000)
    expect(s.segmentStartWall).toBe(123)
    const deep = sanitizeFullState({
      sessionId: 'deep',
      undoSnapshot: { sessionId: 'lvl1', undoSnapshot: { sessionId: 'lvl2', undoSnapshot: { sessionId: 'lvl3' } } },
    })
    expect(deep.undoSnapshot?.sessionId).toBe('lvl1')
    expect(deep.undoSnapshot?.undoSnapshot).toBeNull()
    expect(sanitizeFullState(null)).toBeNull()
    expect(sanitizeFullState('nope')).toBeNull()
  })
})
