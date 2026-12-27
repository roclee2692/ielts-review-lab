/**
 * North-star metric: how often a cause shows up again after it first appeared.
 *
 * When type evidence is supplied, an absent cause only counts as a success
 * on scored work covering a relevant question type. Partial imports can
 * establish a recurrence, but absence from an imported list proves nothing.
 * Untyped callers retain the legacy same-subject definition.
 *
 * `recentRate` uses only the last `recent` later sessions, so a falling rate
 * shows up before the lifetime number moves.
 *
 * A session may carry `observed: false` when the caller knows nothing reliable
 * was observed in it (no score, no confirmed cause, no type evidence); such
 * sessions are excluded from the later denominators entirely. A session may
 * also carry `unconfirmedTypes`: question types where it saw work but the
 * cause attribution was never learner-confirmed; those types cannot prove
 * absence of a recurrence, so such sessions are not clean denominators.
 */

/** @typedef {{ id: string, module: string, createdAt: number, questionTypes?: string[], origin?: string, observed?: boolean, unconfirmedTypes?: string[] }} RecurrenceSession */
/** @typedef {{ reviewId: string, module: string, cause: string, type?: string }} RecurrenceMistake */
/**
 * @typedef {{
 *   module: string, cause: string, firstSeen: number,
 *   sessionsAfter: number, recurred: number, rate: number|null,
 *   recentSessions: number, recentRate: number|null,
 * }} RecurrenceRow
 */

const UNCLASSIFIED = new Set(['', '待归类'])

/**
 * @param {RecurrenceSession[]} sessions
 * @param {RecurrenceMistake[]} mistakes
 * @param {{ recent?: number }} [options]
 * @returns {RecurrenceRow[]}
 */
export function causeRecurrence(sessions, mistakes, options = {}) {
  const span = Math.max(1, Number(options.recent) || 5)
  const ordered = [...(sessions || [])]
    .filter(session => session && session.id)
    .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
  const index = new Map(ordered.map((session, i) => [session.id, i]))

  /** @type {Map<string, Set<string>>} session id → causes in it */
  const causesBySession = new Map()
  for (const mistake of mistakes || []) {
    const cause = String(mistake?.cause ?? '').trim()
    if (UNCLASSIFIED.has(cause) || !index.has(mistake.reviewId)) continue
    if (!causesBySession.has(mistake.reviewId)) causesBySession.set(mistake.reviewId, new Set())
    causesBySession.get(mistake.reviewId).add(cause)
  }

  /** @type {Map<string, { module: string, cause: string, first: number }>} */
  const firsts = new Map()
  ordered.forEach((session, i) => {
    for (const cause of causesBySession.get(session.id) || []) {
      const key = `${session.module}\u0000${cause}`
      if (!firsts.has(key)) firsts.set(key, { module: session.module, cause, first: i })
    }
  })

  /** @type {RecurrenceRow[]} */
  const rows = []
  for (const { module, cause, first } of firsts.values()) {
    const relevant = new Set(mistakes.filter(m => m.reviewId === ordered[first].id && m.cause === cause && m.type).map(m=>m.type))
    const later = ordered.slice(first + 1).filter(session => {
      if (session.observed === false) return false
      if (session.module !== module) return false
      if (causesBySession.get(session.id)?.has(cause)) return true
      if (session.origin === 'ai') return false
      if (!relevant.size) return !session.questionTypes
      // 题型覆盖只是必要条件：该题型上若只有未经本人确认的归因，
      // 就无法证明“未复发”，不能计入分母。
      if (!session.questionTypes?.some(type => relevant.has(type))) return false
      if (session.unconfirmedTypes?.some(type => relevant.has(type))) return false
      return true
    })
    const hits = later.map(session => causesBySession.get(session.id)?.has(cause) ? 1 : 0)
    const recent = hits.slice(-span)
    const sum = (/** @type {number[]} */ values) => values.reduce((total, value) => total + value, 0)
    rows.push({
      module,
      cause,
      firstSeen: Number(ordered[first].createdAt) || 0,
      sessionsAfter: later.length,
      recurred: sum(hits),
      rate: later.length ? sum(hits) / later.length : null,
      recentSessions: recent.length,
      recentRate: recent.length ? sum(recent) / recent.length : null,
    })
  }
  return rows.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.recurred - a.recurred)
}
