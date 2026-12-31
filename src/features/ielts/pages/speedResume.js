// Compact, additive checkpoint store. The main training log stays untouched.
const resumeKey = 'irl-speed-dictation-resume-v1'

export function readSpeedCheckpoint() {
  try {
    const raw = localStorage.getItem(resumeKey)
    if (!raw) return null
    const value = JSON.parse(raw)
    if (!value || value.v !== 1 || !Array.isArray(value.items) || !value.items.length) return null
    if (!Array.isArray(value.open)) return null
    return value
  } catch {
    return null
  }
}

export function writeSpeedCheckpoint(value) {
  try {
    localStorage.setItem(resumeKey, JSON.stringify({ ...value, v: 1, at: Date.now() }))
    return true
  } catch {
    return false
  }
}

export function clearSpeedCheckpoint() {
  try {
    localStorage.removeItem(resumeKey)
  } catch { /* Storage may be unavailable. */ }
}
