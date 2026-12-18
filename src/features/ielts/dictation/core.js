// Pure rules for the dictation redesign. No DOM, no storage, no network.

export const DAY = 86400000

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))

export const pad2 = n => String(n).padStart(2, '0')

/** Local calendar day, not UTC, so "tomorrow" matches the learner's clock. */
export function dateStr(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function addDays(day, count) {
  const [y, m, d] = String(day).split('-').map(Number)
  const date = new Date(y, m - 1, d + count)
  return dateStr(date)
}

export function daysBetween(from, to) {
  const [ay, am, ad] = String(from).split('-').map(Number)
  const [by, bm, bd] = String(to).split('-').map(Number)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / DAY)
}

export function tidy(text) {
  return String(text ?? '').trim().replace(/\s+/g, ' ')
}

/** Comparison form: case-insensitive, surrounding and repeated spaces ignored. */
export function norm(text) {
  return tidy(text).toLowerCase()
}

export function isNumberWord(word) {
  const text = String(word || '').trim()
  return /^[0-9][0-9\s-]*$/.test(text) && /\d/.test(text)
}

/**
 * Time budget in ms. Base 10 s; each non-space character above 7 adds 0.35 s,
 * each below subtracts 0.35 s; clamped to 7–16 s. Numbers are configured by
 * digit count instead (base 3 s + 1.2 s per digit, same clamp).
 */
export function wordBudgetMs(word, settings = {}) {
  const s = { base: 10, perChar: 0.35, min: 7, max: 16, numberBase: 3, numberPerDigit: 1.2, ...settings }
  const text = String(word || '').trim()
  let seconds
  if (isNumberWord(text)) {
    const digits = (text.match(/\d/g) || []).length
    seconds = s.numberBase + digits * s.numberPerDigit
  } else {
    const chars = text.replace(/\s/g, '').length
    seconds = s.base + (chars - 7) * s.perChar
  }
  return Math.round(clamp(seconds, s.min, s.max) * 1000)
}

/** Compare typed spelling to the target. Number items ignore internal spaces. */
export function isCorrectAnswer(word, typed, { category } = {}) {
  const target = norm(word)
  const given = norm(typed)
  if (!given) return false
  if (category === 'number' || isNumberWord(word)) {
    return target.replace(/\s/g, '') === given.replace(/\s/g, '')
  }
  return target === given
}

/**
 * First/last common spelling parts. Used for `annivers[e → a]ry`:
 * left + [got → want] + right. Indices are case-insensitive while the parts
 * keep the learner's and the target's original casing.
 */
export function diffParts(target, typed) {
  const want = tidy(target)
  const got = tidy(typed)
  const a = want.toLowerCase()
  const b = got.toLowerCase()
  let start = 0
  const shortest = Math.min(a.length, b.length)
  while (start < shortest && a[start] === b[start]) start++
  let end = 0
  while (end < shortest - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return {
    left: want.slice(0, start),
    right: end ? want.slice(want.length - end) : '',
    want: want.slice(start, want.length - end),
    got: got.slice(start, got.length - end),
    changed: a.slice(start, a.length - end) !== b.slice(start, b.length - end),
  }
}

export function diffText(target, typed) {
  const d = diffParts(target, typed)
  if (!tidy(typed)) return `∅ → ${d.left}[${d.want}]${d.right}`
  if (!d.changed) return d.left + d.want + d.right
  return `${d.left}[${d.got || '∅'} → ${d.want}]${d.right}`
}

/** Hint from a curated entry, or a plain diff fallback for custom words. */
export function hintFor(word, typed, entry) {
  const parts = entry?.parts?.length ? entry.parts : null
  return {
    parts: parts || [tidy(word)],
    partsText: parts ? parts.join(' + ') : tidy(word),
    note: entry?.note || '',
    diff: diffText(word, typed),
  }
}

/** Parse pasted word lists: one per line, or separated by commas/semicolons. */
export function parseWordList(text) {
  const raw = String(text || '').split(/[\n,;，；]+/).map(tidy).filter(Boolean)
  const seen = new Set()
  const words = []
  const duplicates = []
  for (const word of raw) {
    const key = norm(word)
    if (seen.has(key)) {
      if (!duplicates.includes(word)) duplicates.push(word)
      continue
    }
    seen.add(key)
    words.push({ word, key })
  }
  return { words, duplicates, total: raw.length }
}

/** Plain list: one word per line, deduplicated in current order. */
export function toPlainList(words) {
  const seen = new Set()
  const out = []
  for (const item of words) {
    const word = typeof item === 'string' ? tidy(item) : tidy(item.word)
    const key = norm(word)
    if (!word || seen.has(key)) continue
    seen.add(key)
    out.push(word)
  }
  return out.join('\n')
}

/** Wrong/right pairs as TSV that can be pasted into a spreadsheet. */
export function toPairTSV(items) {
  const rows = items.map(item => {
    const item_word = typeof item === 'string' ? tidy(item) : tidy(item.word)
    const wrong = typeof item === 'string' ? '' : tidy(item.firstAnswer ?? item.wrong ?? '')
    return `${item_word}\t${wrong || '（未作答）'}`
  })
  return ['正确拼写\t我的作答', ...rows].join('\n')
}

/**
 * Clipboard text for a model. Previewed before copying; personal notes,
 * source passages and audio are never included. Copying never calls a network.
 */
export function aiCopyText(items) {
  const lines = items.map((item, index) => {
    const word = tidy(item.word)
    const wrong = tidy(item.firstAnswer ?? item.wrong ?? '')
    const cause = tidy(item.cause || '未标记')
    return `${index + 1}. ${word} — 我的错拼：${wrong || '（未作答/跳过）'} — 错因：${cause}`
  })
  return [
    `雅思听写强化请求（${items.length} 词）`,
    '',
    '目标词与我的原始作答：',
    ...lines,
    '',
    '训练要求：请围绕以上目标词，各给一组短听写练习（正确拼写、易错位置、一个能还原整词的记忆锚点，以及 1 个短句语境）。不要编造我的个人笔记或原文出处。',
    '',
    '（仅包含所选目标词、错拼和错因；不含个人笔记、来源原文或录音。）',
  ].join('\n')
}

export function percentText(correct, total) {
  if (!total) return '—'
  return `${Math.round((correct / total) * 100)}%（${correct}/${total}）`
}

export function median(values) {
  const list = values.filter(Number.isFinite).slice().sort((a, b) => a - b)
  if (!list.length) return null
  const mid = Math.floor(list.length / 2)
  return list.length % 2 ? list[mid] : Math.round((list[mid - 1] + list[mid]) / 2)
}

/** A first-try pass that still counts as independent (slow is allowed; timed-out is not). */
export function independentPass(item) {
  return !!(item && item.firstCorrect && !item.expired && !item.skipped && !item.revealed)
}

/** Items that belong to the default "next round / strengthen" candidate set. */
export function isDefaultScope(item) {
  return !item.firstCorrect && item.cause !== '手滑' && item.cause !== 'audio' && !item.removedFromNext && !item.audioSuspect
}

/**
 * Classify a round (or the resolved prefix of a partial one). Settlement
 * always calls this on current items, so removals, causes and corrections
 * stay live without rewriting history.
 */
export function classifyRound(round, settings = {}) {
  const s = { slowRatio: 0.8, ...settings }
  const all = round.items
  const resolved = all.filter(item => item.resolved)
  const partial = resolved.length < all.length
  const firstCorrect = resolved.filter(item => item.firstCorrect)
  const wrong = resolved.filter(item => !item.firstCorrect)
  const corrected = resolved.filter(item => !item.firstCorrect && item.corrected)
  const skipped = resolved.filter(item => item.skipped)
  const revealed = resolved.filter(item => item.revealed)
  const audioPending = resolved.filter(item => item.cause === 'audio' || item.audioSuspect)
  const slip = resolved.filter(item => item.cause === '手滑')
  const removed = resolved.filter(item => item.removedFromNext)
  const slow = firstCorrect.filter(item => !item.expired && item.answerMs != null && item.answerMs > s.slowRatio * item.budgetMs)
  const defaultWrong = resolved.filter(isDefaultScope)

  const unlimited = !!(round.plannedReplays === Infinity || round.plannedReplays === 'infinity' || round.unlimited)
  const valid = unlimited ? [] : resolved.filter(item => item.audioStarted && !item.audioSuspect && !item.systemInterrupted && item.timedValid !== false)
  const validSet = new Set(valid)
  const excluded = resolved.filter(item => !validSet.has(item))
  const timedNumer = valid.filter(item =>
    item.firstCorrect && !item.expired && !item.skipped && !item.revealed &&
    !item.edits && !item.extraReplays && item.answerMs != null && item.answerMs <= item.budgetMs
  )

  const firstKeys = resolved.map(item => item.firstKeyMs).filter(Number.isFinite)
  const answerTimes = resolved.map(item => item.answerMs).filter(Number.isFinite)

  return {
    total: all.length,
    resolved: resolved.length,
    partial,
    complete: resolved.length === all.length && !partial,
    firstCorrect: firstCorrect.length,
    firstWrong: wrong.length,
    corrected: corrected.length,
    skipped: skipped.length,
    revealed: revealed.length,
    slow: slow.length,
    audioPending: audioPending.length,
    slip: slip.length,
    removed: removed.length,
    ordinary: { correct: firstCorrect.length, total: resolved.length },
    correctionRate: wrong.length ? corrected.length / wrong.length : null,
    timed: {
      correct: timedNumer.length,
      total: valid.length,
      excluded: excluded.length,
      unlimited,
      validIds: valid.map(item => item.wordId),
    },
    avgFirstKeyMs: firstKeys.length ? Math.round(firstKeys.reduce((a, b) => a + b, 0) / firstKeys.length) : null,
    avgAnswerMs: answerTimes.length ? Math.round(answerTimes.reduce((a, b) => a + b, 0) / answerTimes.length) : null,
    defaultScopeIds: defaultWrong.map(item => item.wordId),
    wrongIds: wrong.map(item => item.wordId),
    correctedIds: corrected.map(item => item.wordId),
    slowIds: slow.map(item => item.wordId),
    audioPendingIds: audioPending.map(item => item.wordId),
    skippedIds: skipped.map(item => item.wordId),
    revealedIds: revealed.map(item => item.wordId),
  }
}

/**
 * Update the shrinking queue for the target words of a settled round.
 * Independent pass removes; failure / skip / timeout keeps; 手滑, audio
 * quarantine and manual removal leave the queue (history keeps the score).
 */
export function updateQueue(prevQueue, round, targetIds) {
  const queue = new Set(prevQueue || [])
  for (const id of targetIds || []) {
    const item = round.items.find(entry => entry.wordId === id)
    if (!item || !item.resolved) {
      queue.add(id)
      continue
    }
    const leave = item.cause === '手滑' || item.cause === 'audio' || item.audioSuspect || item.removedFromNext
    if (leave || independentPass(item)) queue.delete(id)
    else queue.add(id)
  }
  return [...queue]
}

/** Preview of a mixed round: target + recent-new + known, deduped in that order. */
export function mixRoundWords({ targets = [], newWords = [], knownWords = [] }) {
  const seen = new Set()
  const pick = (list) => {
    const out = []
    for (const word of list) {
      if (!word || seen.has(word.id)) continue
      seen.add(word.id)
      out.push(word)
    }
    return out
  }
  const targetWords = pick(targets)
  const fresh = pick(newWords)
  const known = pick(knownWords)
  return { targetWords, newWords: fresh, knownWords: known, all: [...targetWords, ...fresh, ...known] }
}

/** Rough countdown estimate shown before confirming a round. */
export function estimateSeconds(words, settings = {}) {
  return words.reduce((sum, word) => sum + 1.1 + (wordBudgetMs(word.word || word, settings) / 1000) * 0.65, 0)
}

export function estimateText(words, settings = {}) {
  const seconds = Math.round(estimateSeconds(words, settings))
  if (seconds < 60) return `约 ${Math.max(1, seconds)} 秒`
  return `约 ${Math.ceil(seconds / 60)} 分钟`
}

// ── Schedule ──────────────────────────────────────────────────────────────

export function freshWordState() {
  return { status: 'new', due: null, locked: false, paused: false, removed: false, fails: 0, passes: 0, reason: '', sentencePending: false }
}

const userReasons = {
  today: '你指定：现在再练',
  tomorrow: '你指定：明天再练',
  plus3: '你指定：三天后',
  custom: '你指定了日期',
  pause: '你已暂停这个词',
  remove: '你已把它移出计划（可撤销）',
}

/** User scheduling controls always win over the scheduler. */
export function applySchedule(wordState, action, { today = dateStr(), date } = {}) {
  const ws = { ...freshWordState(), ...wordState }
  if (action === 'undo') {
    const defaultDue = ws.status === 'review1' ? addDays(today, 1) : ws.status === 'review2' ? addDays(today, 3) : null
    return { ...ws, locked: false, paused: false, removed: false, due: defaultDue, reason: '已撤销你的安排，交回默认调度' }
  }
  if (action === 'pause') return { ...ws, paused: true, locked: true, due: null, reason: userReasons.pause }
  if (action === 'remove') return { ...ws, removed: true, locked: true, due: null, reason: userReasons.remove }
  const due = action === 'today' ? today : action === 'tomorrow' ? addDays(today, 1) : action === 'plus3' ? addDays(today, 3) : action === 'custom' ? date : ws.due
  if (!due) return ws
  return { ...ws, due, paused: false, removed: false, locked: true, status: ws.status === 'new' ? 'review1' : ws.status, reason: userReasons[action] || '你指定了日期' }
}

/**
 * Exit rules for cross-day review:
 * - first entry: next-day check; independent pass → 3 days later in a new sentence;
 * - pass in the new sentence → leave the regular queue (known);
 * - fail → only the failed stage is rescheduled for tomorrow;
 * - no new sentence material → "句中待验证", recheck after 3 days, don't loop daily;
 * - a user-locked schedule is never changed here.
 */
export function reviewOutcome(wordState, pass, { today = dateStr(), hasNewSentence = true } = {}) {
  const ws = { ...freshWordState(), ...wordState }
  if (ws.locked || ws.paused || ws.removed) return ws
  const next = { ...ws }
  if (pass) {
    next.passes = (ws.passes || 0) + 1
    if (ws.status === 'new' || ws.status === 'learning') {
      return { ...next, status: 'known', due: null, reason: '首次独立通过：退出常规队列，后续从已会词抽查' }
    }
    if (ws.status === 'review1') {
      if (!hasNewSentence) return { ...next, due: addDays(today, 3), sentencePending: true, reason: '独立通过但暂无新句素材：句中待验证，三天后再试' }
      return { ...next, status: 'review2', due: addDays(today, 3), sentencePending: false, reason: '次日复测独立通过：三天后在新句里再测一次' }
    }
    if (ws.status === 'review2') {
      if (ws.sentencePending || !hasNewSentence) return { ...next, due: addDays(today, 3), sentencePending: true, reason: '新句素材未就绪：句中待验证，不无限续排孤词' }
      return { ...next, status: 'known', due: null, reason: '跨日新句复测通过：退出常规队列' }
    }
    return { ...next, status: 'known', due: null, reason: '已会词抽查通过' }
  }
  next.fails = (ws.fails || 0) + 1
  if (ws.status === 'new' || ws.status === 'learning') {
    return { ...next, status: 'review1', due: addDays(today, 1), reason: '首次独立失败：明天先辨音/复测，成功后再加语境' }
  }
  if (ws.status === 'review1') {
    return { ...next, due: addDays(today, 1), reason: '次日复测未过：只重排失败项，明天再测' }
  }
  if (ws.status === 'review2') {
    return { ...next, status: 'review1', due: addDays(today, 1), reason: '新句复测未过：回到次日复测，重排失败的能力' }
  }
  return { ...next, status: 'review1', due: addDays(today, 1), reason: '已会词抽查失败：重新进入次日复测' }
}

export function dueWords(state, today = dateStr()) {
  const out = []
  for (const [wordId, ws] of Object.entries(state.words || {})) {
    if (ws.removed || ws.paused) continue
    if (ws.due && ws.due <= today) out.push(wordId)
  }
  return out
}

// ── Weekly review: one suggestion, evidence or an explicit gap ────────────

/**
 * state.weekly = { [weekStart]: { isolatedCorrect, isolatedTotal, contextCorrect,
 * contextTotal, passageFirstCorrect, passageTotal, contextMinutes } }
 * Only at least two comparable weeks with enough items produce a suggestion.
 */
export function weeklySuggestion(weekly) {
  const weeks = Object.keys(weekly || {}).sort().slice(-2)
  if (weeks.length < 2) {
    return { status: 'insufficient', text: '证据不足：至少需要连续两周、题量相近的陌生材料先听记录。当前只按默认顺序练。' }
  }
  const [a, b] = weeks.map(key => weekly[key])
  const enough = w => w && w.isolatedTotal >= 8 && w.contextTotal >= 6
  if (!enough(a) || !enough(b)) {
    return { status: 'insufficient', text: '证据不足：连续两周的孤词或整段题量不足（孤词≥8、语境≥6 才比较）。不调整计划。' }
  }
  const rate = (c, t) => (t ? c / t : 0)
  const isoA = rate(a.isolatedCorrect, a.isolatedTotal)
  const isoB = rate(b.isolatedCorrect, b.isolatedTotal)
  const ctxA = rate(a.contextCorrect, a.contextTotal)
  const ctxB = rate(b.contextCorrect, b.contextTotal)
  const delta = (x, y) => `${Math.round((y - x) * 100) >= 0 ? '+' : ''}${Math.round((y - x) * 100)} 个百分点`
  const base = `孤词 ${percentText(b.isolatedCorrect, b.isolatedTotal)}（${delta(isoA, isoB)}），语境 ${percentText(b.contextCorrect, b.contextTotal)}（${delta(ctxA, ctxB)}）`
  if (isoB - isoA >= 0.05 && ctxB - ctxA < 0.03) {
    return { status: 'adjust', text: `连续两周孤词上升（${base}），同类整段没有改善。建议把一半孤词时间转给最常失分的语境场景；可拒绝或恢复旧计划。` }
  }
  if (isoB < isoA && ctxB >= ctxA) {
    return { status: 'keep', text: `孤词回落但语境没有退步（${base}）。保持当前分配，先检查错因与样本。` }
  }
  return { status: 'keep', text: `两项同步变化（${base}）。维持当前计划，下周再看。` }
}

// ── Voice / copy helpers ──────────────────────────────────────────────────

export const ACCENTS = [
  { lang: 'en-US', label: '美音', short: '美' },
  { lang: 'en-GB', label: '英音', short: '英' },
  { lang: 'en-AU', label: '澳音', short: '澳' },
]

export function accentLabel(lang) {
  return ACCENTS.find(a => a.lang === lang)?.label || lang || '未知口音'
}

export function nextAccent(lang, available) {
  const order = ['en-US', 'en-GB', 'en-AU']
  const start = Math.max(0, order.indexOf(lang))
  for (let i = 1; i < order.length; i++) {
    const candidate = order[(start + i) % order.length]
    if (available.includes(candidate)) return candidate
  }
  return null
}
