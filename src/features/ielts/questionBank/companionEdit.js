// Pure helpers for companion title/notes editing. No clipboard, storage or engine access.

function stripPrefixPrefix(s) {
  return s
    .replace(/^(?:task\s*\d+|p\d+)\s*(?:[.、:：\-—–·])?\s+/i, '')
    .replace(/^\(?\d{1,2}\)?\s*[.、:：]\s*/, '')
    .replace(/^[•\-*]\s+/, '')
}

export function cleanTitle(raw) {
  let s = String(raw ?? '')
  if (s.includes('\t')) {
    const parts = s.split('\t').map(x => x.trim()).filter(Boolean)
    if (parts.length) s = parts[parts.length - 1]
  } else {
    s = s.trim()
  }
  return stripPrefixPrefix(s).trim()
}

const PURE_PREFIX = /^(?:task\s*\d+|p\d+|\d{1,2})\.?$/i

export function parseTitleGroup(text, count) {
  const raw = String(text ?? '')
  if (!raw.trim()) return { ok: false, error: '内容为空，无法应用。' }
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean)
  let titles
  if (lines.length === 1 && lines[0].includes('\t')) {
    titles = lines[0].split('\t').map(x => x.trim()).filter(x => x && !PURE_PREFIX.test(x)).map(cleanTitle)
  } else {
    titles = lines.map(cleanTitle)
  }
  const nonempty = titles.filter(Boolean)
  if (titles.length !== count || nonempty.length !== count) {
    return { ok: false, error: `需要恰好 ${count} 条非空题名，收到 ${nonempty.length} 条，未应用。` }
  }
  return { ok: true, titles }
}

export function firstTitleLine(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean)
  if (!lines.length) return ''
  // A single tab-separated line pasted into one row: take the real title field.
  if (lines.length === 1 && lines[0].includes('\t')) {
    const fields = lines[0].split('\t').map(x => x.trim()).filter(x => x && !PURE_PREFIX.test(x))
    if (fields.length) return cleanTitle(fields[fields.length - 1])
  }
  return cleanTitle(lines[0])
}

export function hasMeaningfulWork(run) {
  if (!run) return false
  return Boolean(
    run.finished || run.whole || run.exam ||
    (run.names || []).some(Boolean) ||
    Object.values(run.drafts || {}).some(Boolean) ||
    run.notes || run.analysis ||
    (run.results || []).some(r => r && (r.correct || r.total || r.errors)) ||
    (run.times || []).some(Boolean)
  )
}

export function archiveRun(history, entry) {
  const list = Array.isArray(history) ? history : []
  if (entry?.attemptId && list.some(h => h.attemptId === entry.attemptId)) return list
  return [entry, ...list]
}
