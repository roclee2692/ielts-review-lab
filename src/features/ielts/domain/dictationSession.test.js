import { beforeEach, describe, expect, it } from 'vitest'
import {
  DICTATION_SETTINGS_KEY,
  DICTATION_SESSION_KEY,
  buildHistoryWords,
  causeLabel,
  clearSessionSnapshot,
  dedupeById,
  diffText,
  dueFirst,
  isDue,
  loadDictationSettings,
  loadSessionSnapshot,
  recordAttempt,
  reviveQueue,
  saveDictationSettings,
  saveSessionSnapshot,
  setDictationCause,
} from './dictationSession.js'

beforeEach(() => {
  localStorage.removeItem(DICTATION_SETTINGS_KEY)
  localStorage.removeItem(DICTATION_SESSION_KEY)
})

describe('recordAttempt 排期', () => {
  it('答错未确认错因时按 1 小时到期，并累计 recordDictation 的次数', () => {
    const before = Date.now()
    const next = recordAttempt({ version: 1, words: {} }, 'rain', false)
    const entry = next.words.rain
    expect(entry.attempts).toBe(1)
    expect(entry.correct).toBe(0)
    expect(entry.streak).toBe(0)
    expect(entry.cause).toBe('')
    expect(entry.nextDueAt).toBeGreaterThanOrEqual(before + 60 * 60 * 1000)
    expect(entry.nextDueAt).toBeLessThanOrEqual(Date.now() + 60 * 60 * 1000)
  })

  it('答错并确认错因后按档位到期：不会 24h、手误 10min', () => {
    const unknown = recordAttempt({ version: 1, words: {} }, 'rain', false, 'unknown')
    expect(unknown.words.rain.cause).toBe('unknown')
    expect(unknown.words.rain.nextDueAt).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000)
    const skip = recordAttempt({ version: 1, words: {} }, 'snow', false, 'skip')
    expect(skip.words.snow.cause).toBe('skip')
    expect(skip.words.snow.nextDueAt).toBeLessThan(Date.now() + 11 * 60 * 1000)
  })

  it('答对清空错因与到期时间，并续上连胜', () => {
    const wrong = recordAttempt({ version: 1, words: {} }, 'rain', false, 'unknown')
    const right = recordAttempt(wrong, 'rain', true)
    expect(right.words.rain).toMatchObject({ attempts: 2, correct: 1, streak: 1, cause: '', nextDueAt: 0 })
  })

  it('再次答错且未给新错因时，保留学习者此前确认的错因，不静默清掉也不猜', () => {
    const confirmed = recordAttempt({ version: 1, words: {} }, 'rain', false)
    const kept = setDictationCause(confirmed, 'rain', 'listen')
    const again = recordAttempt(kept, 'rain', false)
    expect(again.words.rain.cause).toBe('listen')
    expect(again.words.rain.nextDueAt).toBeGreaterThanOrEqual(Date.now() + 23 * 60 * 60 * 1000)
    expect(again.words.rain.attempts).toBe(2)
    // 系统没有确认过的错因（如 ''）不会被当成新错因覆盖。
    const guessed = recordAttempt(kept, 'rain', false, 'made-up')
    expect(guessed.words.rain.cause).toBe('listen')
  })

  it('答错并给出新错因时以新错因为准', () => {
    const confirmed = setDictationCause(recordAttempt({ version: 1, words: {} }, 'rain', false), 'rain', 'listen')
    const updated = recordAttempt(confirmed, 'rain', false, 'skip')
    expect(updated.words.rain.cause).toBe('skip')
    expect(updated.words.rain.nextDueAt).toBeLessThan(Date.now() + 11 * 60 * 1000)
  })

  it('setDictationCause 只改错因与排期，不新增作答次数', () => {
    const base = recordAttempt({ version: 1, words: {} }, 'rain', false)
    const edited = setDictationCause(base, 'rain', 'unknown')
    expect(edited.words.rain).toMatchObject({ attempts: 1, cause: 'unknown' })
    expect(edited.words.rain.nextDueAt).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000)
    // 再改成手误，到期时间跟着缩短；传未知错因等于清空。
    const skipped = setDictationCause(edited, 'rain', 'skip')
    expect(skipped.words.rain.cause).toBe('skip')
    expect(setDictationCause(base, 'rain', 'nope').words.rain.cause).toBe('')
  })

  it('学习者显式清除错因：错因与到期时间一起清掉', () => {
    const confirmed = setDictationCause(recordAttempt({ version: 1, words: {} }, 'rain', false), 'rain', 'unknown')
    const cleared = setDictationCause(confirmed, 'rain', '')
    expect(cleared.words.rain).toMatchObject({ attempts: 1, cause: '', nextDueAt: 0 })
  })

  it('错因细分五类：听辨/拼写/遗忘隔天，不确定先按 1 小时，未知错因仍被拒收', () => {
    const now = Date.now()
    for (const cause of ['listen', 'spelling', 'forgot']) {
      const next = setDictationCause({ version: 1, words: {} }, 'rain', cause)
      expect(next.words.rain.cause).toBe(cause)
      expect(next.words.rain.nextDueAt).toBeGreaterThanOrEqual(now + 23 * 60 * 60 * 1000)
      expect(next.words.rain.attempts).toBeUndefined() // 只改错因，不记作答次数
    }
    const unsure = setDictationCause({ version: 1, words: {} }, 'rain', 'unsure')
    expect(unsure.words.rain.cause).toBe('unsure')
    expect(unsure.words.rain.nextDueAt).toBeLessThan(now + 2 * 60 * 60 * 1000)
    // 学习者错因档位可辨：新五类 + 原有手误/不会，未知返回空。
    expect(causeLabel('listen')).toContain('听辨')
    expect(causeLabel('spelling')).toContain('拼写')
    expect(causeLabel('forgot')).toContain('遗忘')
    expect(causeLabel('unsure')).toContain('不确定')
    expect(causeLabel('skip')).toBe('手误 · 已会')
    expect(causeLabel('unknown')).toBe('不会 · 待学')
    expect(causeLabel('nope')).toBe('')
  })

  it('isDue 与 dueFirst：到期的排最前，其余保持原顺序', () => {
    const now = Date.now()
    const history = { version: 1, words: { due: { nextDueAt: now - 1000 }, later: { nextDueAt: now + 60 * 60 * 1000 }, never: { nextDueAt: 0 } } }
    expect(isDue(history, 'due', now)).toBe(true)
    expect(isDue(history, 'later', now)).toBe(false)
    expect(isDue(history, 'never', now)).toBe(false)
    const list = [{ id: 'later' }, { id: 'due' }, { id: 'never' }, { id: 'due2' }]
    history.words.due2 = { nextDueAt: now - 5000 }
    expect(dueFirst(list, history, now).map(w => w.id)).toEqual(['due', 'due2', 'later', 'never'])
  })
})

describe('diffText 字符对照', () => {
  it('完全一致只产出 same 段', () => {
    expect(diffText('rain', 'rain')).toEqual([{ type: 'same', text: 'rain' }])
  })

  it('少写的字母记 missing，多写的记 extra', () => {
    expect(diffText('rain', 'ran')).toEqual([
      { type: 'same', text: 'ra' },
      { type: 'missing', text: 'i' },
      { type: 'same', text: 'n' },
    ])
    expect(diffText('ran', 'rann')).toEqual([
      { type: 'same', text: 'ran' },
      { type: 'extra', text: 'n' },
    ])
  })

  it('空输入与全错的极端情况', () => {
    expect(diffText('rain', '')).toEqual([{ type: 'missing', text: 'rain' }])
    expect(diffText('', 'xyz')).toEqual([{ type: 'extra', text: 'xyz' }])
    expect(diffText('', '')).toEqual([])
    // 完全不同时以 missing 为主（保住更长一侧的原文）。
    const segments = diffText('abc', 'xyz')
    expect(segments.some(s => s.type === 'same')).toBe(false)
    expect(segments.filter(s => s.type === 'missing').map(s => s.text).join('')).toBe('abc')
  })
})

describe('设置与会话快照持久化', () => {
  it('设置保存后可合并读取', () => {
    expect(loadDictationSettings()).toMatchObject({ accent: 'en-US', rate: 0.85, autoplay: true })
    saveDictationSettings({ accent: 'en-GB', rate: 1 })
    expect(loadDictationSettings()).toMatchObject({ accent: 'en-GB', rate: 1, autoplay: true, customText: '' })
  })

  it('会话快照保存、读取、清除', () => {
    expect(loadSessionSnapshot()).toBeNull()
    saveSessionSnapshot({ index: 3, session: { right: 2, wrong: 1 }, wrongIds: ['a'], queue: [{ id: 'a', say: 'a', key: 'a' }] })
    const snap = loadSessionSnapshot()
    expect(snap).toMatchObject({ version: 1, index: 3, session: { right: 2, wrong: 1 }, wrongIds: ['a'] })
    expect(snap.queue).toHaveLength(1)
    clearSessionSnapshot()
    expect(loadSessionSnapshot()).toBeNull()
  })

  it('reviveQueue 过滤坏数据并补默认字段', () => {
    expect(reviveQueue([{ id: 'a', say: 'a', key: 'a', streak: 2 }, null, { say: '  ' }, { say: 'ok' }]))
      .toEqual([
        { id: 'a', say: 'a', key: 'a', streak: 2, cause: '', source: '' },
        { say: 'ok', streak: 0, cause: '', source: '' },
      ])
    expect(reviveQueue('nope')).toEqual([])
  })

  it('reviveQueue 丢弃嵌套数组幻影项（历史 baseList bug 可能把它存进快照）', () => {
    const phantom = [{ id: 'x', say: 'x', key: 'x' }, [{ id: 'nested', say: 'nested' }]]
    expect(reviveQueue(phantom)).toEqual([{ id: 'x', say: 'x', key: 'x', streak: 0, cause: '', source: '' }])
  })

  it('causeLabel 认识两个档位，未知返回空', () => {
    expect(causeLabel('skip')).not.toBe('')
    expect(causeLabel('unknown')).not.toBe('')
    expect(causeLabel('nope')).toBe('')
  })
})

describe('dedupeById 展平去重', () => {
  it('展开嵌套数组、按 id 去重且先出现的组优先', () => {
    const terms = [{ id: 'rain', say: 'rain' }]
    const custom = [{ id: 'rain', say: 'rain' }, { id: 'snow', say: 'snow' }]
    const mistakes = [{ id: 'snow', say: 'snow' }, { id: 'wind', say: 'wind' }]
    // 复盘词 > 自选词 > 错题：rain 留 terms 的，snow 留 custom 的。
    expect(dedupeById(terms, custom, mistakes)).toEqual([
      { id: 'rain', say: 'rain' },
      { id: 'snow', say: 'snow' },
      { id: 'wind', say: 'wind' },
    ])
  })

  it('历史 bug 的嵌套数组被展平而不是当成一项，坏项直接丢弃', () => {
    // 漏写展开符时整组变成一个嵌套数组元素；展平后仍能取出有效项。
    const buggy = [[{ id: 'a', say: 'a' }, { id: 'b', say: 'b' }]]
    expect(dedupeById(buggy)).toEqual([{ id: 'a', say: 'a' }, { id: 'b', say: 'b' }])
    expect(dedupeById([null, 'str', { noId: true }, { id: '', say: 'x' }, { id: 'ok', say: 'ok' }]))
      .toEqual([{ id: 'ok', say: 'ok' }])
    expect(dedupeById(undefined, null)).toEqual([])
  })
})

describe('buildHistoryWords 键盘听写历史错词', () => {
  it('只收答错过且未连对三次的词，朗读与判分回退到 id 本身', () => {
    const history = {
      version: 1,
      words: {
        rain: { attempts: 3, correct: 1, streak: 0, cause: 'listen' },
        snow: { attempts: 3, correct: 3, streak: 3 }, // 连对三次算掌握
        wind: { attempts: 2, correct: 2, streak: 2 }, // 从没答错
        cloudy: { attempts: 1, correct: 0, streak: 0, cause: '' },
      },
    }
    expect(buildHistoryWords(history)).toEqual([
      { id: 'rain', say: 'rain', key: 'rain', source: '历史错题', cause: 'listen', streak: 0 },
      { id: 'cloudy', say: 'cloudy', key: 'cloudy', source: '历史错题', cause: '', streak: 0 },
    ])
  })

  it('空历史或坏结构返回空数组', () => {
    expect(buildHistoryWords()).toEqual([])
    expect(buildHistoryWords({})).toEqual([])
    expect(buildHistoryWords({ words: { bad: null, worse: 'str', empty: { attempts: 0, correct: 0 } } })).toEqual([])
  })
})
