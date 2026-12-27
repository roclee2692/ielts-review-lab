// 经典听写会话支持：设置与中断恢复的持久化、间隔到期调度、答案差异对照、
// 学习者可改的错因确认（只保留“手误/不会”两档 + 学习者细分档位）。纯函数 + 明确的本地 key，
// 不改动 domain/dictation.js 的既有行为，判分仍走 core/judge。

import { readJson, writeJson, removeKey } from '../../../services/storage/JsonStore.js'
import { recordDictation } from './dictation.js'
import listeningWords from '../data/listeningWords.json'

export const DICTATION_SETTINGS_KEY = 'irl-dictation-settings-v1'
export const DICTATION_SESSION_KEY = 'irl-dictation-session-v1'

export const DEFAULT_DICTATION_SETTINGS = Object.freeze({
  accent: 'en-US',
  rate: 0.85,
  voice: '',
  customText: '',
  autoplay: true,
  source: 'mistakes',
})

export function loadDictationSettings() {
  const saved = readJson(DICTATION_SETTINGS_KEY, null)
  return { ...DEFAULT_DICTATION_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) }
}

/** @returns {typeof DEFAULT_DICTATION_SETTINGS} merged settings */
export function saveDictationSettings(patch) {
  const next = { ...loadDictationSettings(), ...patch }
  writeJson(DICTATION_SETTINGS_KEY, next)
  return next
}

/**
 * 错因档位：原有两档（手误/不会）保留原名原序，其余由学习者自行细分——
 * 听辨（听错音）、拼写（记错形）、遗忘（想不起）、不确定（犹豫）。
 * 只有学习者能在页面上确认/更改（setDictationCause），系统不自动赋值。
 */
export const DICTATION_CAUSE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'skip', label: '手误 · 已会' }),
  Object.freeze({ id: 'unknown', label: '不会 · 待学' }),
  Object.freeze({ id: 'listen', label: '听辨 · 听错音' }),
  Object.freeze({ id: 'spelling', label: '拼写 · 写错形' }),
  Object.freeze({ id: 'forgot', label: '遗忘 · 想不起' }),
  Object.freeze({ id: 'unsure', label: '不确定 · 犹豫' }),
])

/** 键盘听写的三个词源：历史错题、自己加的词、listeningWords 跨册高频词库。 */
export const DICTATION_SOURCES = Object.freeze([
  Object.freeze({ id: 'mistakes', label: '历史错题与复盘' }),
  Object.freeze({ id: 'custom', label: '自己加的词' }),
  Object.freeze({ id: 'frequent', label: '高频词库 · 跨册' }),
])

/** @param {string} id @returns {string} label for a source id ('' if unknown) */
export function sourceLabel(id) {
  return DICTATION_SOURCES.find(source => source.id === id)?.label || ''
}

/**
 * 高频词库：listeningWords.json 里跨两册以上出现的词，按跨册数排前（同数按字母序），
 * 作为键盘听写与历史错题、自选词并列的第三个词源。纯函数，方便测试。
 * @param {Record<string, [string[], string[]]>} [rows]
 * @param {number} [limit]
 */
export function buildFrequentWords(rows = listeningWords, limit = 150) {
  return Object.entries(rows)
    .filter(([, value]) => Array.isArray(value?.[0]) && value[0].length >= 2)
    .sort((a, b) => b[1][0].length - a[1][0].length || a[0].localeCompare(b[0]))
    .slice(0, Math.max(0, limit))
    .map(([say, [books, topics]]) => ({
      id: say.toLowerCase(),
      say,
      key: say,
      source: topics?.length ? `高频词库 · ${topics[0]}` : '高频词库',
      cause: '',
      streak: 0,
      books: books.length,
    }))
}

/**
 * 按 id 去重合并多股词源：先出现的组优先保留，组内与组间都按 id 去重；
 * 展开嵌套数组（历史版本漏写展开符会把整个数组当一项存进队列/列表），
 * 丢弃没有字符串 id 的坏项。显式词源（自选词/高频词库）想保留与其它词源的
 * 重叠时，单独对它自己调用即可。
 * @param {Array<any>} [...groups]
 * @returns {Array<object>} 扁平、按 id 唯一的列表（保持原有相对顺序）
 */
export function dedupeById(...groups) {
  const seen = new Set()
  const out = []
  const walk = value => {
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id) return
    if (seen.has(value.id)) return
    seen.add(value.id)
    out.push(value)
  }
  groups.forEach(walk)
  return out
}

/**
 * 键盘听写的历史错词：只看本地答题史（不依赖复盘记录），
 * 挑出答错过且还没连对三次的词，让“历史错题与复盘”词源也能重练以前的键盘听写错词。
 * 历史里只存 id（小写原文），朗读与判分都用它。
 * @param {{ words?: Record<string, any> }} [history]
 */
export function buildHistoryWords(history) {
  return Object.entries(history?.words || {})
    .filter(([id, entry]) => (
      typeof id === 'string' && id
      && entry && typeof entry === 'object'
      && (entry.attempts || 0) > (entry.correct || 0)
      && (entry.streak || 0) < 3
    ))
    .map(([id, entry]) => ({
      id,
      say: id,
      key: id,
      source: '历史错题',
      cause: entry.cause || '',
      streak: entry.streak || 0,
    }))
}

/**
 * Enter 一次：提交后自动前进。返回下一位置；null 表示已到队尾（明确结束，不再回绕）。
 * @param {number} index @param {number} length
 */
export function nextIndexAfter(index, length) {
  return index + 1 < length ? index + 1 : null
}

const KNOWN_CAUSES = new Set(DICTATION_CAUSE_OPTIONS.map(option => option.id))

/** @param {string} id @returns {string} label for a cause id ('' if unknown) */
export function causeLabel(id) {
  return DICTATION_CAUSE_OPTIONS.find(option => option.id === id)?.label || ''
}

/** 间隔重练：手误 10 分钟；不确定先按 1 小时；听辨/拼写/遗忘与“不会”一样隔天 24 小时。 */
export const DUE_DELAYS_MS = Object.freeze({
  skip: 10 * 60 * 1000,
  unsure: 60 * 60 * 1000,
  unknown: 24 * 60 * 60 * 1000,
  listen: 24 * 60 * 60 * 1000,
  spelling: 24 * 60 * 60 * 1000,
  forgot: 24 * 60 * 60 * 1000,
  none: 60 * 60 * 1000,
})

export function nextDueAt(cause) {
  return Date.now() + (DUE_DELAYS_MS[cause] ?? DUE_DELAYS_MS.none)
}

/**
 * 记一次作答：在 recordDictation 的次数统计之上，附加错因与下次到期时间。
 * 答对会清掉错因与到期时间；答错按本轮确认的错因排期——本轮没给新错因时
 * 保留学习者此前确认过的错因，不静默清掉也不猜测。
 */
export function recordAttempt(history, id, correct, cause = '') {
  const previous = history?.words?.[id] || {}
  const previousCause = KNOWN_CAUSES.has(previous.cause) ? previous.cause : ''
  const next = recordDictation(history, id, correct)
  const words = { ...next.words }
  const entry = { ...words[id] }
  if (correct) {
    entry.cause = ''
    entry.nextDueAt = 0
  } else {
    entry.cause = KNOWN_CAUSES.has(cause) ? cause : previousCause
    entry.nextDueAt = nextDueAt(entry.cause)
  }
  words[id] = entry
  return { ...next, words }
}

/**
 * 只改错因与排期，不新增作答次数（学习者事后确认/更改用）。
 * 空错因（或未知错因）等于学习者显式清除：错因与到期时间一起清掉。
 */
export function setDictationCause(history, id, cause) {
  const words = { ...(history?.words || {}) }
  const previous = words[id] || {}
  const normalized = KNOWN_CAUSES.has(cause) ? cause : ''
  words[id] = {
    ...previous,
    cause: normalized,
    nextDueAt: normalized ? nextDueAt(normalized) : 0,
  }
  return { version: history?.version ?? 1, words }
}

export function causeOf(history, id) {
  return history?.words?.[id]?.cause || ''
}

export function isDue(history, id, now = Date.now()) {
  const dueAt = history?.words?.[id]?.nextDueAt || 0
  return dueAt > 0 && dueAt <= now
}

/** 到期的排最前（先到期先练），其余保持原有相对顺序（sort 稳定）。 */
export function dueFirst(list, history, now = Date.now()) {
  const rank = item => (isDue(history, item?.id, now) ? 0 : 1)
  return [...(list || [])].sort((a, b) => rank(a) - rank(b))
}

/** 字符级对照：该写没写的记 missing，多写的记 extra，其余 same（连续段合并）。 */
export function diffText(expected, typed) {
  const a = String(expected ?? '')
  const b = String(typed ?? '')
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const segments = []
  const push = (type, text) => {
    if (!text) return
    const last = segments[segments.length - 1]
    if (last && last.type === type) last.text += text
    else segments.push({ type, text })
  }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('same', a[i])
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push('missing', a[i])
      i += 1
    } else {
      push('extra', b[j])
      j += 1
    }
  }
  push('missing', a.slice(i))
  push('extra', b.slice(j))
  return segments
}

/** 会话快照：页面刷新/中断后按原队列与进度恢复。 */
export function saveSessionSnapshot(snapshot) {
  return writeJson(DICTATION_SESSION_KEY, { version: 1, at: Date.now(), ...snapshot })
}

export function loadSessionSnapshot() {
  const snap = readJson(DICTATION_SESSION_KEY, null)
  return snap && Array.isArray(snap.queue) ? snap : null
}

export function clearSessionSnapshot() {
  removeKey(DICTATION_SESSION_KEY)
}

/** 快照队列自带 say/key 等字段，恢复时不依赖当次的错题记录。 */
export function reviveQueue(queue) {
  return (Array.isArray(queue) ? queue : [])
    .filter(item => item && typeof item.say === 'string' && item.say.trim())
    .map(item => ({ streak: 0, cause: '', source: '', ...item }))
}
