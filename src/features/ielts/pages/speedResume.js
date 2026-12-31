// Compact, additive checkpoint store. The main training log stays untouched.
const resumeKey = 'irl-speed-dictation-resume-v1'
const draftKey = 'irl-speed-dictation-draft-v1'
const draftFields = ['value', 'edits', 'first', 'finish', 'invalid', 'expired', 'firstWrong']

export function readSpeedCheckpoint() {
  try {
    const raw = localStorage.getItem(resumeKey)
    if (!raw) return null
    const value = JSON.parse(raw)
    if (!value || value.v !== 1 || !Array.isArray(value.items) || !value.items.length) return null
    if (!Array.isArray(value.open)) return null
    let draft = null
    try { draft = JSON.parse(localStorage.getItem(draftKey) || 'null') } catch { draft = null }
    const open = value.open[0]
    if (draft && open && draft.runAt === value.runAt && open.num === draft.num) {
      const merged = { ...open }
      for (const key of draftFields) if (key in draft) merged[key] = draft[key]
      value.open[0] = merged
    }
    return value
  } catch {
    return null
  }
}

export function writeSpeedDraft(value) {
  try {
    localStorage.setItem(draftKey, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function writeSpeedCheckpoint(value) {
  try {
    localStorage.setItem(resumeKey, JSON.stringify({ ...value, v: 1, at: Date.now() }))
    try { localStorage.removeItem(draftKey) } catch { /* Draft cleanup is best-effort. */ }
    return true
  } catch {
    return false
  }
}

export function clearSpeedCheckpoint() {
  try {
    localStorage.removeItem(resumeKey)
    localStorage.removeItem(draftKey)
  } catch { /* Storage may be unavailable. */ }
}
