import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { getBundledPaper } from '../fullExam/paperLibrary.js'

// Legacy online-exam URLs are kept only as redirects to the single local
// destination (/ielts/exam). There is no online exam page, no embedded frame
// and no outbound link here any more; any previously entered local drafts are
// left untouched in localStorage.
const SKILL_SECTION = Object.freeze({
  L: 'listening',
  R: 'reading',
  W: 'writing',
})

function clampInt(raw, lo, hi, fallback) {
  const n = Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isInteger(n) || n < lo || n > hi) return fallback
  return n
}

export function parseLegacyOnlineParams(searchParams) {
  const book = clampInt(searchParams.get('book'), 11, 14, 14)
  const test = clampInt(searchParams.get('test'), 1, 4, 1)
  const rawSkill = String(searchParams.get('S') || 'L').toUpperCase()
  const section = SKILL_SECTION[rawSkill] || 'listening'
  // The local id is normalised from book/test alone (e.g. Cambridge 12
  // Test 1..4 -> c12-t1..c12-t4), never derived from a display title.
  return { book, test, section, paperId: `c${book}-t${test}` }
}

export function legacyOnlineRedirectTarget(searchParams, resolvePaper = getBundledPaper) {
  const { paperId, section } = parseLegacyOnlineParams(searchParams)
  const paper = typeof resolvePaper === 'function' ? resolvePaper(paperId) : null
  if (!paper) return '/ielts/exam'
  return `/ielts/exam?paper=${encodeURIComponent(paperId)}&section=${section}`
}

export default function OnlineRoom() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const to = legacyOnlineRedirectTarget(searchParams)
  return <Navigate to={to} replace state={location.state} />
}
