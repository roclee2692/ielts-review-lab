// Restore Reading exam-time highlights / selection notes in StudyReview.
// Reading stores marks as [start, end, colorIdx] and notes as
// __sel_<passage>_<start>_<end>. Those offsets are against the full cleaned
// passage (the .rx-prose textContent). StudyReview renders trimmed paragraphs,
// so ranges are intersected with exact paragraph spans from the same cleaned
// passage; invalid or ambiguous ranges are skipped rather than guessed.

export const STUDY_MARK_COLORS = ['#fde68a', '#bbf7d0', '#bfdbfe']

const SEL_NOTE_RE = /^__sel_(\d+)_(\d+)_(\d+)$/

export function splitParagraphSpans(cleaned) {
  const src = typeof cleaned === 'string' ? cleaned : ''
  const spans = []
  const sep = /\n\s*\n+/g
  let cursor = 0
  const pushBlock = (from, to) => {
    if (to <= from) return
    const raw = src.slice(from, to)
    const lead = raw.length - raw.trimStart().length
    const trail = raw.length - raw.trimEnd().length
    const start = from + lead
    const end = to - trail
    if (end <= start) return
    spans.push({ text: src.slice(start, end), start, end })
  }
  let match
  while ((match = sep.exec(src)) !== null) {
    pushBlock(cursor, match.index)
    cursor = sep.lastIndex
  }
  pushBlock(cursor, src.length)
  return spans
}

function toOffset(value) {
  const n = Number(value)
  return Number.isInteger(n) ? n : null
}

function resolveColor(raw) {
  if (typeof raw === 'string') {
    const exact = STUDY_MARK_COLORS.indexOf(raw.toLowerCase())
    if (exact >= 0) return { color: STUDY_MARK_COLORS[exact], colorIdx: exact }
  }
  const idx = toOffset(raw ?? 0)
  if (idx == null || idx < 0) return { color: STUDY_MARK_COLORS[0], colorIdx: 0 }
  const slot = idx % STUDY_MARK_COLORS.length
  return { color: STUDY_MARK_COLORS[slot], colorIdx: slot }
}

export function resolvePassageAnnotations({ passage, blocks, marks, notes, passageIndex }) {
  const full = typeof passage === 'string' ? passage : ''
  const sourceBlocks = Array.isArray(blocks) ? blocks : splitParagraphSpans(full)
  const usableBlocks = sourceBlocks.filter((block) => (
    block
    && Number.isInteger(block.start)
    && Number.isInteger(block.end)
    && block.start >= 0
    && block.end <= full.length
    && block.end > block.start
    && full.slice(block.start, block.end) === block.text
  ))
  const byParagraph = usableBlocks.map(() => [])
  let markCount = 0
  let noteCount = 0

  const addRange = (startRaw, endRaw, makeAnnotation) => {
    const start = toOffset(startRaw)
    const end = toOffset(endRaw)
    if (start == null || end == null || start < 0 || end > full.length || end <= start) return 0
    let added = 0
    let first = true
    usableBlocks.forEach((block, blockIndex) => {
      const from = Math.max(start, block.start)
      const to = Math.min(end, block.end)
      if (to <= from) return
      const localStart = from - block.start
      const localEnd = to - block.start
      byParagraph[blockIndex].push(makeAnnotation({
        start: localStart,
        end: localEnd,
        first,
        blockIndex,
      }))
      first = false
      added += 1
    })
    return added
  }

  if (Array.isArray(marks)) {
    marks.forEach((entry, index) => {
      if (!Array.isArray(entry)) return
      const { color, colorIdx } = resolveColor(entry[2])
      const added = addRange(entry[0], entry[1], ({ start, end, blockIndex }) => ({
        kind: 'mark',
        key: `m${index}:${blockIndex}:${start}-${end}`,
        start,
        end,
        color,
        colorIdx,
      }))
      if (added > 0) markCount += 1
    })
  }

  const noteMap = notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : {}
  Object.entries(noteMap).forEach(([key, value]) => {
    const match = SEL_NOTE_RE.exec(key)
    if (!match) return
    if (Number(match[1]) !== Number(passageIndex)) return
    const note = String(value ?? '').trim()
    if (!note) return
    const added = addRange(match[2], match[3], ({ start, end, first, blockIndex }) => ({
      kind: 'note',
      key: `n:${key}:${blockIndex}`,
      start,
      end,
      note: first ? note : '',
    }))
    if (added > 0) noteCount += 1
  })

  byParagraph.forEach((list) => list.sort((a, b) => (
    a.start - b.start || (a.kind === b.kind ? 0 : a.kind === 'mark' ? -1 : 1)
  )))

  return {
    byParagraph,
    hasAny: markCount + noteCount > 0,
    markCount,
    noteCount,
  }
}
