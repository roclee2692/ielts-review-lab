import { reviewTerms } from '../domain/bulkReview.js'
import { pronounce } from '../domain/speedDictation.js'
import SpeedDictation from './SpeedDictation.jsx'
import '../dictation/desk.css'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useIelts } from '../context/IeltsContext.jsx'
import { browserSpeechAvailable, englishVoices, localAccent, speakWithBrowser } from '../ai/tts.js'
import { offlineAvailable, speakOfflineFirst } from '../dictation/offline.js'
import { judgeAnswer } from '../core/index.js'
import { buildDictationList, parseCustomWords } from '../domain/dictation.js'
import {
  DICTATION_CAUSE_OPTIONS,
  DICTATION_SETTINGS_KEY,
  DICTATION_SOURCES,
  buildFrequentWords,
  buildHistoryWords,
  causeLabel,
  causeOf,
  clearSessionSnapshot,
  dedupeById,
  diffText,
  dueFirst,
  isDue,
  loadDictationSettings,
  loadSessionSnapshot,
  nextIndexAfter,
  recordAttempt,
  reviveQueue,
  saveDictationSettings,
  saveSessionSnapshot,
  setDictationCause,
  sourceLabel,
} from '../domain/dictationSession.js'
import { IELTS_KEYS, loadIeltsValue, saveIeltsValue } from '../../../services/storage/IeltsStore.js'
import { Badge, Button, EmptyState, Field, Notice, Panel, SectionTitle, TextArea, TextInput } from '../components/ui.jsx'

const ACCENTS = [
  { lang: 'en-GB', label: '英音' },
  { lang: 'en-US', label: '美音' },
  { lang: 'en-AU', label: '澳音' },
  { lang: 'en-IN', label: '印度英语' },
]

const clampRate = value => Math.min(1.2, Math.max(0.5, Number(value) || 0.85))
const pickSource = id => (DICTATION_SOURCES.some(source => source.id === id) ? id : '')
// 上一词的结果随快照恢复时只接受结构完整的记录，坏数据当没有。
const reviveChecked = checked => (
  checked && typeof checked === 'object' && typeof checked.expected === 'string' && typeof checked.typed === 'string'
    ? { ...checked, wordId: checked.wordId || '' }
    : null
)

/**
 * 拼写听写：把听力里“听到了但写错”的词集中重写。
 * 声音优先来自本机离线神经语音，缺词回退系统语音；不用 key、不联网；没有真题音频（版权）。
 * 顶部是快速连续听写；下面是经典键盘听写：三个词源（历史错题 / 自己加的 / 跨册高频词库）、
 * 回车一次提交并自动进入下一词（播放+聚焦）、上一词结果与可改错因留在页面上、
 * 最后一个词明确结束（可回练错词、重选词源），设置与中断进度（含已输入的答案）持久化。
 */
export default function ClassicDictationPage({ surface, initialTab = '', onLiveChange } = {}) {
  const { records, allRecords } = useIelts()
  const dueOnly = new URLSearchParams(useLocation().search).get('drill') === 'due'
  const [history, setHistory] = useState(() => loadIeltsValue(IELTS_KEYS.dictation, { version: 1, words: {} }))
  // 设置与上次中断的会话从本机恢复；老用户口音从 irl-accent 迁移。
  const [seed] = useState(() => {
    const saved = loadDictationSettings()
    if (typeof localStorage !== 'undefined' && !localStorage.getItem(DICTATION_SETTINGS_KEY)) {
      const legacy = localStorage.getItem('irl-accent')
      if (legacy) saved.accent = legacy
    }
    return saved
  })
  // 已练完的快照不算“中断”：不提供继续入口，也不再把结束状态写成中断。
  const [resume] = useState(() => {
    const saved = loadSessionSnapshot()
    return saved && !saved.ended ? saved : null
  })
  // 快照队列先过 revive：滤掉坏项（含历史 bug 存进来的嵌套数组幻影项）再算进度，
  // 全是坏项的陈旧快照不当作“可以继续”。
  const [resumeQueue] = useState(() => reviveQueue(resume?.queue))
  const hasResume = resumeQueue.length > 0
  const resumeAt = Math.max(0, Math.min(resume?.index ?? 0, resumeQueue.length - 1))
  const [showResume, setShowResume] = useState(hasResume)
  const [customText, setCustomText] = useState(seed.customText || '')
  const [autoplay, setAutoplay] = useState(seed.autoplay !== false)
  // 断点恢复优先于设置：上次练到哪个词源、什么语速口音，回来还是原样。
  const [source, setSource] = useState(() => pickSource(resume?.source) || pickSource(seed.source) || 'mistakes')
  const [accent, setAccent] = useState(() => ACCENTS.find(a => a.lang === (resume?.accent || seed.accent))?.lang || 'en-US')
  const [rate, setRate] = useState(() => clampRate(resume?.rate ?? seed.rate))
  const [installed, setVoices] = useState([])
  const voices = localAccent(installed, accent)
  const [manualVoice, setVoiceName] = useState(seed.voice || '')
  const autoVoice = voices[0]
  const preferred = voices.find(v => v.name === manualVoice) || autoVoice
  const voiceName = preferred?.name || ''
  const canOffline = offlineAvailable()
  // 中断恢复：有快照就按原队列与进度继续；否则跟随实时队列。
  const [queue, setQueue] = useState(() => hasResume ? resumeQueue : null)
  const [started, setStarted] = useState(false)
  const [ended, setEnded] = useState(false)
  const [index, setIndex] = useState(() => hasResume ? resumeAt : 0)
  const [session, setSession] = useState(() => resume?.session ?? { right: 0, wrong: 0 })
  const [wrongIds, setWrongIds] = useState(() => resume?.wrongIds ?? [])
  const [answer, setAnswer] = useState(() => (typeof resume?.answer === 'string' ? resume.answer : ''))
  const [checked, setChecked] = useState(() => reviveChecked(resume?.checked))
  const inputRef = useRef(null)
  const supported = browserSpeechAvailable()

  // 离开本页就收尾：取消还在播的离线/系统语音、清掉待执行的播放/聚焦定时器，
  // 之后的回调一律不再执行，避免偷焦点或偷声音。
  const aliveRef = useRef(true)
  const timersRef = useRef([])
  const later = (fn, ms = 0) => {
    const id = setTimeout(() => {
      timersRef.current = timersRef.current.filter(timer => timer !== id)
      if (aliveRef.current) fn()
    }, ms)
    timersRef.current.push(id)
    return id
  }
  const clipRef = useRef(null)
  const stopClip = () => { clipRef.current?.(); clipRef.current = null }
  useEffect(() => {
    // StrictMode 挂载→卸载→重挂时，重挂要把存活标记置回 true，
    // 否则卸载清理留下的 false 会让之后所有 later() 的聚焦/播放全部失效。
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      timersRef.current.forEach(clearTimeout)
      timersRef.current = []
      stopClip()
      window.speechSynthesis?.cancel?.()
    }
  }, [])

  useEffect(() => {
    if (!supported) return undefined
    const load = () => setVoices(englishVoices(accent).filter(v => v.localService))
    load()
    window.speechSynthesis.addEventListener?.('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', load)
  }, [accent, supported])

  // 设置（口音/语速/发音人/自选词/自动播放/词源）随改随存，下次打开原样恢复。
  useEffect(() => {
    try { saveDictationSettings({ accent, rate, voice: manualVoice, customText, autoplay, source }) } catch { /* 存储不可用时忽略 */ }
  }, [accent, rate, manualVoice, customText, autoplay, source])

  // Order is fixed for the session (from the history at page load); otherwise
  // every answer would re-sort the list and “下一个” could skip or repeat words.
  const [startHistory] = useState(history)
  // 键盘听写词源的四股原料：复盘/历史错题、键盘听写答错过的词（不需要复盘记录）、
  // 自己加的词、listeningWords 跨册高频词库。
  const { baseList, customSource, frequentSource } = useMemo(() => {
    const fromMistakes = buildDictationList(records, startHistory)
    const custom = parseCustomWords(customText)
    const terms = reviewTerms(allRecords)
    return {
      // 默认词源（保持原有行为）：复盘词 + 自选词 + 历史错题，也喂给快速连续听写。
      baseList: dueFirst(dedupeById(terms, custom, fromMistakes, buildHistoryWords(startHistory)), startHistory),
      customSource: dueFirst(dedupeById(custom), startHistory),
      frequentSource: dueFirst(dedupeById(buildFrequentWordsCached()), startHistory),
    }
  }, [records, allRecords, startHistory, customText])
  const sourceList = source === 'custom' ? customSource : source === 'frequent' ? frequentSource : baseList
  // 开始后队列被钉住：中途改自选词文本不影响本轮。
  const list = queue ?? sourceList
  const current = list[Math.min(index, Math.max(0, list.length - 1))]

  // 会话快照：刷新/中断后按当前队列与进度原样恢复（含已输入的答案、语速口音与词源）。
  // 已结束的一轮不再存中断快照；结束时快照立即清除。
  useEffect(() => {
    if (!started || ended || !list.length) return
    saveSessionSnapshot({
      index: Math.min(index, list.length - 1),
      session, wrongIds, queue: list,
      answer, checked, ended, rate, accent, source,
    })
  }, [list, index, session, wrongIds, answer, checked, ended, rate, accent, source, started])
  useEffect(() => {
    if (started && ended) clearSessionSnapshot()
  }, [started, ended])

  // 优先本机离线神经语音，缺词或没有桥接时回退系统语音；返回停止句柄用于清理。
  const speakItem = useCallback((item, { slow = false } = {}) => {
    if (!item || (!preferred && !canOffline)) return
    const useRate = slow ? 0.6 : rate
    const lang = preferred?.lang || accent
    stopClip()
    window.speechSynthesis?.cancel?.()
    clipRef.current = speakOfflineFirst(pronounce(item), {
      word: item.say || item.word || item.id,
      accent: lang,
      rate: useRate,
      onFallback: () => { if (preferred) speakWithBrowser(pronounce(item), { lang: preferred.lang, rate: useRate, voiceName }) },
    })
  }, [preferred, canOffline, rate, accent, voiceName])
  const say = () => speakItem(current)

  // 回车一次：判分记录后，上一词的结果（差异对照 + 可改错因）留在页面上，
  // 同时自动进入下一词、播放并保持输入框焦点；最后一个词明确结束，不再回绕。
  const submit = () => {
    if (ended || !current || !answer.trim()) return
    const verdict = judgeAnswer({ type: 'gap', key: current.key }, answer)
    const next = recordAttempt(history, current.id, verdict.correct)
    setHistory(next)
    saveIeltsValue(IELTS_KEYS.dictation, next)
    if (verdict.correct) {
      setWrongIds(previous => previous.filter(id => id !== current.id))
    } else {
      setWrongIds(previous => previous.includes(current.id) ? previous : [...previous, current.id])
    }
    // 差异对照要拿到作答时的原文，随判定一起存；换下一词后仍显示为“上一词”。
    setChecked({ ...verdict, expected: current.say, typed: answer, wordId: current.id })
    setSession(previous => ({ right: previous.right + (verdict.correct ? 1 : 0), wrong: previous.wrong + (verdict.correct ? 0 : 1) }))
    advance()
  }

  const advance = () => {
    const nextIndex = nextIndexAfter(index, list.length)
    setAnswer('')
    if (nextIndex === null) { setEnded(true); return }
    setIndex(nextIndex)
    later(() => inputRef.current?.focus())
    if (autoplay) later(() => speakItem(list[nextIndex]), 80)
  }

  // 开始/继续/重置都是显式可见的入口：开始按当前词源钉住队列起一轮，继续接上次中断，重置清掉重来。
  const start = () => {
    setQueue(sourceList.slice())
    setIndex(0)
    setSession({ right: 0, wrong: 0 })
    setWrongIds([])
    setAnswer('')
    setChecked(null)
    setEnded(false)
    setStarted(true)
    setShowResume(false)
    later(() => inputRef.current?.focus())
    if (autoplay) later(() => speakItem(sourceList[0]), 80)
  }
  const continueSession = () => {
    setStarted(true)
    setShowResume(false)
    later(() => inputRef.current?.focus())
    if (autoplay && current) later(() => speakItem(current), 80)
  }
  const restart = () => {
    clearSessionSnapshot()
    start()
  }

  // 回练错词：把本轮答错的词组成一个小队列，从第一词重新开始，本轮对错计数清零。
  const retryMistakes = () => {
    const items = wrongIds.map(id => list.find(word => word.id === id)).filter(Boolean)
    if (!items.length) return
    setQueue(items)
    setIndex(0)
    setSession({ right: 0, wrong: 0 })
    setWrongIds([])
    setAnswer('')
    setChecked(null)
    setEnded(false)
    setStarted(true)
    setShowResume(false)
    later(() => inputRef.current?.focus())
    if (autoplay) later(() => speakItem(items[0]), 80)
  }

  const applyAccent = useCallback(lang => {
    stopClip()
    window.speechSynthesis?.cancel?.()
    setVoiceName('')
    setAccent(lang)
    localStorage.setItem('irl-accent', lang)
  }, [])

  // 错因跟着“上一词”的结果走：下一词作答时也能回头改上一个词的错因。
  // 学习者可以确认、改成别的档位，或显式清除（不猜、不静默抹掉旧确认）。
  const learnerCause = checked?.wordId ? causeOf(history, checked.wordId) : ''
  const applyCause = causeId => {
    if (!checked?.wordId) return
    const next = setDictationCause(history, checked.wordId, causeId)
    setHistory(next)
    saveIeltsValue(IELTS_KEYS.dictation, next)
  }

  // 快捷键：Alt+R 重听 · Alt+↑/↓ 语速 · Alt+←/→ 口音（不干扰普通输入）。
  // 处理器放在 ref 里，监听只挂一次，内部始终读取最新状态（与 SpeedDictation 同款写法）。
  const cycleAccent = useCallback(direction => {
    const at = ACCENTS.findIndex(a => a.lang === accent)
    const next = ACCENTS[(at + direction + ACCENTS.length) % ACCENTS.length]
    applyAccent(next.lang)
  }, [accent, applyAccent])
  // 快速连续听写（本页上方）有自己的 Alt+R 与口音逻辑：焦点落在那个区域时
  // 这里的全局快捷键必须让路，否则一次 Alt+R 会重听两个词、口音一次切两档。
  const quickSectionRef = useRef(null)
  const keyHandler = useRef(() => {})
  keyHandler.current = event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent?.isComposing) return
    if (quickSectionRef.current?.contains(event.target)) return
    // 经典听写没在练（未开始或已结束）时不占全局快捷键。
    if (!started || ended) return
    if (event.code === 'KeyR') { event.preventDefault(); say() }
    else if (event.code === 'ArrowUp') { event.preventDefault(); setRate(value => Math.min(1.2, Math.round((value + 0.05) * 100) / 100)) }
    else if (event.code === 'ArrowDown') { event.preventDefault(); setRate(value => Math.max(0.5, Math.round((value - 0.05) * 100) / 100)) }
    else if (event.code === 'ArrowRight') { event.preventDefault(); cycleAccent(1) }
    else if (event.code === 'ArrowLeft') { event.preventDefault(); cycleAccent(-1) }
  }
  useEffect(() => {
    const onKey = event => keyHandler.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const diffSegments = checked && !checked.correct ? diffText(checked.expected, checked.typed) : []
  const position = Math.min(index + 1, list.length)
  // 上一词的结果：进入下一词（或练完结束）后仍然可见，差异对照与错因都可以再看再改。
  const lastResultBlock = checked && (
    <>
      <Notice tone={checked.correct ? 'success' : 'danger'} title={checked.correct ? `上一词 · 对了：${checked.expected}` : '上一词 · 再看一眼'}>
        {!checked.correct && (
          <>
            应为：{checked.expected}
            {diffSegments.length > 0 && (
              <span className="mt-1 block" aria-label="答案对照">
                {diffSegments.map((seg, i) => seg.type === 'same'
                  ? <span key={i}>{seg.text}</span>
                  : seg.type === 'missing'
                    ? <del key={i} title="漏写">{seg.text}</del>
                    : <ins key={i} title="多写">{seg.text}</ins>)}
              </span>
            )}
          </>
        )}
      </Notice>
      {!checked.correct && (
        <div role="group" aria-label="确认错因（可再改）" className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-fg-muted">上一词错因（可再改）：</span>
          {DICTATION_CAUSE_OPTIONS.map(option => (
            <Button
              key={option.id}
              variant={learnerCause === option.id ? 'primary' : 'subtle'}
              aria-pressed={learnerCause === option.id}
              onClick={() => applyCause(option.id)}
            >{option.label}</Button>
          ))}
          <Button variant="ghost" aria-pressed={!learnerCause} onClick={() => applyCause('')}>清除错因</Button>
        </div>
      )}
    </>
  )

  // 一轮结束后可以重新选词源：换词源即收起结束面板，回到开始前的状态。
  const onSourceChange = event => {
    const next = pickSource(event.target.value)
    setSource(next)
    if (ended) {
      setQueue(null)
      setStarted(false)
      setEnded(false)
      setIndex(0)
      setSession({ right: 0, wrong: 0 })
      setWrongIds([])
      setAnswer('')
      setChecked(null)
      setShowResume(false)
    }
  }

  const embedded = surface === 'keys' || surface === 'speed'
  const showSpeed = surface !== 'keys'
  const showKeys = !dueOnly && surface !== 'speed' && (surface === 'keys' || !surface)

  return (
    <div className="space-y-5">
      {showSpeed && <section aria-label="快速连续听写" ref={quickSectionRef} className={surface === 'speed' ? 'desk-speed-embed' : undefined}>
        {!embedded && <SectionTitle title="快速连续听写" hint={dueOnly ? '隔日盲测 · 只测到期词，播一遍写一遍。' : '限时连续拼写的进阶练法；经典键盘听写在下面。'} />}
        <SpeedDictation initialTab={initialTab} onLiveChange={onLiveChange} key={String(dueOnly)} dueOnly={dueOnly} known={history.words} custom={baseList} accent={accent} rate={rate} voiceName={voiceName}
          accents={ACCENTS.map(a => ({ ...a, ready: localAccent(installed, a.lang).length > 0 || canOffline }))}
          onAccent={applyAccent} />
      </section>}
      {/* 隔日盲测入口只出现到期专用面板：经典区与自选词表都不展示，避免练前泄露词面。 */}
      {showKeys && <section aria-label="经典听写">
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <Panel>
            <SectionTitle title="经典听写 · 键盘听写" hint="选好词源点开始：听音写词，回车一次提交并自动进入下一词。" />
            {!supported && <Notice tone="warning" title="这个浏览器不支持朗读">换 Chrome、Edge 或 Safari 就能用。也可以以后在设置里接自己 key 的第三方语音合成（接口已预留）。</Notice>}
            <Notice tone="info" title="声音从哪来">优先播放本机离线神经语音（美音 Jenny / 英音 Sonia / 澳音 Natasha），缺词时回退系统自带英文语音；不用 key，没有真题原音，练的是“听到能写对”。</Notice>
            {showResume && hasResume && (
              <Notice tone="info" title="上次练到一半">
                进度 {resumeAt + 1}/{resumeQueue.length}，队列、已输入的答案和语音设置都按原样恢复了。
              </Notice>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1 text-xs text-fg-muted">
                词源
                <select
                  aria-label="听写词源"
                  className="rounded-lg border border-border-soft bg-surface px-2 py-1.5 text-xs text-fg"
                  value={source}
                  disabled={started && !ended}
                  onChange={onSourceChange}
                >
                  {DICTATION_SOURCES.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </label>
              {!started ? (
                <>
                  <Button onClick={start} disabled={!list.length}>开始练习</Button>
                  {showResume && hasResume && <Button variant="subtle" onClick={continueSession}>继续上次 · {resumeAt + 1}/{resumeQueue.length}</Button>}
                </>
              ) : (
                <>
                  <Badge>{position} / {list.length}</Badge>
                  {!ended && <Badge>{sourceLabel(source)}</Badge>}
                  <Button variant="ghost" onClick={restart}>重新开始</Button>
                </>
              )}
            </div>

            {list.length === 0 ? (
              <EmptyState icon="✎" title="这个词源还没有要练的词">
                {source === 'custom' ? '在右边自己加几个词就能开始。' : source === 'frequent' ? '高频词库是空的？正常情况不会；先练别的词源。' : '听力 / 阅读复盘里因为拼写、单复数、数字日期丢的分会自动进来；也可以在右边自己加。'}
                {/* 没有复盘记录也能立刻开始：直接在这里敲词，词会进“默认 + 自己加的”两个词源。 */}
                {source === 'mistakes' && (
                  <div className="mx-auto mt-3 w-full max-w-md text-left">
                    <TextArea rows={3} aria-label="快速自己加词" value={customText} onChange={event => setCustomText(event.target.value)} placeholder={'accommodation\nWednesday\n15th February'} />
                    <p className="mt-1 text-[11px] text-fg-faint">每行一个词，敲完点“开始练习”；这些词也会存进右边的自选词列表。</p>
                  </div>
                )}
              </EmptyState>
            ) : !started ? (
              <EmptyState icon="▶" title="选好词源，点“开始练习”">
                回车提交后自动播放下一词并保持焦点；上一词的对错、差异对照和错因会留在页面上，随时可改。
              </EmptyState>
            ) : ended ? (
              <div className="space-y-4">
                {lastResultBlock}
                <Notice tone="info" title="练习结束">
                  这是最后一个词，本轮到这里：对 {session.right} · 错 {session.wrong}。
                  <span className="ml-2 inline-flex gap-2">
                    {wrongIds.length > 0 && <Button onClick={retryMistakes}>回练错词 · {wrongIds.length}</Button>}
                    <Button variant="ghost" onClick={restart}>重新开始</Button>
                  </span>
                </Notice>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {current.cause && <Badge tone="warning">{causeLabel(current.cause) || current.cause}</Badge>}
                  {current.source && <Badge>{current.source}</Badge>}
                  {isDue(history, current.id) && <Badge tone="warning">到期重练</Badge>}
                  {(history.words?.[current.id]?.streak || 0) >= 3 && <Badge tone="success">已连续写对 {history.words[current.id].streak} 次</Badge>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={say} disabled={!preferred && !canOffline}>▶ 播放</Button>
                  <Button variant="subtle" onClick={() => speakItem(current, { slow: true })} disabled={!preferred && !canOffline}>慢速再听</Button>
                </div>
                <Field label="听到什么写什么" hint="回车一次：提交后自动进入下一词并播放。上一词的结果留在下面，错因随时可改。快捷键 · Alt+R 重听 · Alt+↑/↓ 语速 · Alt+←/→ 口音。">
                  <TextInput
                    ref={inputRef}
                    aria-label="听写答案"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={answer}
                    onChange={event => setAnswer(event.target.value)}
                    onKeyDown={event => {
                      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                      submit()
                    }}
                  />
                </Field>
                {/* 上一词的结果：进入下一词后仍然可见，差异对照与错因都可以再看再改。 */}
                {lastResultBlock}
                <div className="flex gap-2">
                  <Button variant="subtle" onClick={submit} disabled={!answer.trim()}>提交</Button>
                  <Button variant="ghost" onClick={advance}>下一个</Button>
                </div>
                <p className="text-[11px] text-fg-faint">本轮：对 {session.right} · 错 {session.wrong}{wrongIds.length ? ` · 待回练错词 ${wrongIds.length}` : ''}</p>
              </div>
            )}
          </Panel>

          <aside className="space-y-4">
            <Panel>
              <SectionTitle title="声音" />
              <div className="space-y-2">
                {voices.length > 0 && (
                  <select aria-label="语音" className="w-full rounded-lg border border-border-soft bg-surface px-2 py-1.5 text-xs text-fg" value={manualVoice} onChange={event => setVoiceName(event.target.value)}>
                    <option value="">自动选择 · {autoVoice.name}</option>
                    {voices.map((voice, i) => <option key={voice.name + i} value={voice.name}>{voice.name} · {voice.lang}</option>)}
                  </select>
                )}
                {supported && voices.length === 0 && <p className="text-xs text-fg-muted">系统语音还在加载，或当前口音没有本地语音；稍等一下，或在上方换个口音。</p>}
                <Field label={`语速 ${rate.toFixed(2)}`}>
                  <input type="range" min="0.5" max="1.2" step="0.05" value={rate} onChange={event => setRate(Number(event.target.value))} className="w-full" aria-label="语速" />
                </Field>
                <label className="flex items-center gap-2 text-xs text-fg-muted">
                  <input type="checkbox" checked={autoplay} onChange={event => setAutoplay(event.target.checked)} aria-label="回车后自动播放下一词" />
                  回车后自动播放下一词
                </label>
              </div>
            </Panel>
            <Panel>
              <SectionTitle title="自己加词" hint="每行一个，或用逗号隔开。自动保存，刷新后还在。" />
              <TextArea rows={4} aria-label="自己加词" value={customText} onChange={event => setCustomText(event.target.value)} placeholder={'accommodation\nWednesday\n15th February'} />
            </Panel>
          </aside>
        </div>
      </section>}
      {!embedded && (
        <div className="flex gap-4">
          <Link className="text-sm text-fg-muted" to="/ielts">← 返回今日</Link>
          <Link className="text-sm text-fg-muted" to="/ielts/listening">← 听力复盘</Link>
        </div>
      )}
    </div>
  )
}

// listeningWords.json 只解析一次；模块级缓存避免每次渲染重复构建高频词库。
let frequentCache = null
function buildFrequentWordsCached() {
  if (!frequentCache) frequentCache = buildFrequentWords()
  return frequentCache
}
