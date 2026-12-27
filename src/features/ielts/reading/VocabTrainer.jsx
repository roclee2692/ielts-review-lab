import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Notice, Select } from '../components/ui.jsx'
import {
  MARK_LABEL, MARK_TONE, READING_MARKS, firstSense, ipaDisplay,
} from '../domain/readingBank.js'
import {
  BUDGET_OPTIONS_MIN, buildVocabSession, summarizeVocabSession,
} from '../domain/vocabSession.js'
import { HETERONYM_WORDS } from '../domain/bankAudit.js'
import { preloadOffline } from '../dictation/offline.js'
import { speakReadingWord, stopReadingSpeech } from './speak.js'

const HETERONYM_SET = new Set(HETERONYM_WORDS)
const LEGACY_IPA_RE = /[ә^]/

function formatIpaBadges(entry) {
  const info = ipaDisplay(entry)
  if (!info.primary) return <span className="rb-ipa">暂无音标</span>
  if (LEGACY_IPA_RE.test(info.primary.value)) {
    return <span className="rb-ipa" title="来源为旧版 ECDICT 音标，可能含编码错误">旧音标待审</span>
  }
  return (
    <>
      <span className="rb-ipa" title={`${info.primary.label} 音标`}>{info.primary.label} /{info.primary.value}/</span>
      {info.secondary && !LEGACY_IPA_RE.test(info.secondary.value) && (
        <span className="rb-ipa" title="美式音标">US /{info.secondary.value}/</span>
      )}
    </>
  )
}

function formatAudioSource(status) {
  if (status === 'offline') return '离线神经语音'
  if (status === 'system-fallback') return '系统语音（离线缺失回退）'
  if (status === 'system') return '系统语音'
  if (status === 'error') return '播放失败'
  return ''
}

function highlightWord(sentence, word) {
  if (!sentence || !word) return sentence
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = String(sentence).split(new RegExp(`(\\b${escaped}\\w*\\b)`, 'gi'))
  return parts.map((part, i) => (
    new RegExp(`^${escaped}\\w*$`, 'i').test(part)
      ? <mark key={i} className="rb-highlight">{part}</mark>
      : <span key={i}>{part}</span>
  ))
}

const MODE_META = {
  quick: { title: '快速扫词', hint: '看词回忆 → Enter/Space 显示释义 → 1 已掌握 / 2 模糊 / 3 陌生 · S 朗读 · F 收藏 · P 暂停' },
  context: { title: '阅读语境', hint: '结合自然例句猜词义 → Enter/Space 显示解析 → 1 已掌握 / 2 模糊 / 3 陌生 · S 朗读' },
  synonym: { title: '同义替换', hint: '原文/题干表达匹配 · 1–4 直接选择 · Enter 进入下一题' },
  weak: { title: '个人弱点', hint: '聚合阅读复盘错词、待复习词与听写薄弱词 · 1 已掌握 / 2 模糊 / 3 陌生' },
}

export default function VocabTrainer({
  mode,
  bank,
  filteredEntries,
  readingState,
  records,
  replacements,
  dictationWeakWords,
  budgetMinutes,
  setBudgetMinutes,
  sampleMastered,
  setSampleMastered,
  accent,
  onMark,
  onToggleFavorite,
  onTogglePaused,
  onExit,
  initialCards = null,
}) {
  const [roundKey, setRoundKey] = useState(0)
  const [overrideCards, setOverrideCards] = useState(initialCards)
  const session = useMemo(() => {
    if (overrideCards) return { mode, cards: overrideCards, budgetMinutes, sampledMastered: 0 }
    return buildVocabSession(bank, {
      mode,
      reading: readingState,
      records,
      replacements,
      dictationWeakWords,
      filteredEntries: mode === 'quick' || mode === 'context' || mode === 'synonym' ? filteredEntries : bank,
      budgetMinutes,
      sampleMastered,
    })
    // Re-roll only when explicitly requested (roundKey/mode/budget/sampleMastered), NOT on every mark click!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundKey, mode, budgetMinutes, sampleMastered, overrideCards])

  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [picked, setPicked] = useState(null)
  const [results, setResults] = useState([])
  const [audioStatus, setAudioStatus] = useState('')
  const [elapsedSec, setElapsedSec] = useState(0)
  const cardStartRef = useRef(Date.now())
  const boxRef = useRef(null)

  const cards = session.cards
  const card = index < cards.length ? cards[index] : null
  const isSynonym = mode === 'synonym'
  const meta = MODE_META[mode] || MODE_META.quick

  useEffect(() => {
    const start = Date.now()
    const id = setInterval(() => setElapsedSec(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(id)
  }, [roundKey, mode])

  useEffect(() => () => stopReadingSpeech(), [])

  useEffect(() => {
    if (!card) return
    cardStartRef.current = performance.now ? performance.now() : Date.now()
    boxRef.current?.focus({ preventScroll: true })
    // Best-effort preload for next few offline clips.
    const upcoming = cards.slice(index, index + 4).map(c => c.word).filter(Boolean)
    if (upcoming.length) preloadOffline(upcoming, accent)
  }, [card, index, cards, accent])

  const play = useCallback(word => {
    if (!word) return
    speakReadingWord(word, { accent, rate: 0.9, onStatus: status => setAudioStatus(status) })
  }, [accent])

  const latencyNow = () => {
    const now = performance.now ? performance.now() : Date.now()
    return Math.max(0, Math.round(now - cardStartRef.current))
  }

  const rateWord = useCallback(level => {
    if (!card?.entry) return
    const ms = latencyNow()
    onMark(card.entry, level, { latencyMs: ms, mode })
    setResults(prev => [...prev, { word: card.word, level, latencyMs: ms, entry: card.entry }])
    setRevealed(false)
    setPicked(null)
    setIndex(v => v + 1)
  }, [card, onMark, mode])

  const answerSynonym = useCallback(optionIndex => {
    if (!card || picked != null) return
    const ms = latencyNow()
    const correct = optionIndex === card.answer
    setPicked(optionIndex)
    setResults(prev => [...prev, { word: card.word, correct, latencyMs: ms, entry: card.entry || null }])
    if (card.entry && !correct) onMark(card.entry, 'fuzzy', { latencyMs: ms, mode: 'synonym' })
  }, [card, picked, onMark])

  const nextCard = useCallback(() => {
    setPicked(null)
    setRevealed(false)
    setIndex(v => v + 1)
  }, [])

  const startWeakRetry = () => {
    const summary = summarizeVocabSession(results)
    const weakSet = new Set(summary.weakWords)
    const nextCards = cards.filter(c => weakSet.has(c.word))
    if (!nextCards.length) return
    setOverrideCards(nextCards)
    setResults([])
    setIndex(0)
    setRevealed(false)
    setPicked(null)
    setRoundKey(v => v + 1)
  }

  const continueRound = () => {
    setOverrideCards(null)
    setResults([])
    setIndex(0)
    setRevealed(false)
    setPicked(null)
    setRoundKey(v => v + 1)
  }

  const onKeyDown = event => {
    if (!card) return
    const tag = event.target?.tagName
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return
    if (event.key === 'Escape') { event.preventDefault(); onExit(); return }
    if (isSynonym) {
      if (picked == null && ['1', '2', '3', '4'].includes(event.key)) {
        const idx = Number(event.key) - 1
        if (idx < card.options.length) { event.preventDefault(); answerSynonym(idx) }
        return
      }
      if (picked != null && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        nextCard()
      }
      return
    }
    if (event.key.toLowerCase() === 's') { event.preventDefault(); play(card.word); return }
    if (event.key.toLowerCase() === 'f' && card.entry) { event.preventDefault(); onToggleFavorite(card.entry); return }
    if (event.key.toLowerCase() === 'p' && card.entry) { event.preventDefault(); onTogglePaused(card.entry); return }
    if (!revealed && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      setRevealed(true)
      return
    }
    if (revealed && ['1', '2', '3'].includes(event.key)) {
      event.preventDefault()
      rateWord(READING_MARKS[Number(event.key) - 1])
    }
  }

  const budgetSec = budgetMinutes * 60
  const overBudget = elapsedSec >= budgetSec
  const summary = useMemo(() => summarizeVocabSession(results), [results])
  const fmtClock = sec => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`

  if (!cards.length) {
    return (
      <Notice tone="info" title={`暂无可用于「${meta.title}」的词`}>
        {mode === 'weak'
          ? '目前没有待复习词、阅读错词或听写薄弱词。先在词库浏览中标记“模糊 / 陌生”或完成一次阅读复盘。'
          : mode === 'context'
            ? '当前筛选下没有带例句且未稳定掌握的词。可放宽筛选或勾选“抽检已掌握”。'
            : '当前筛选下没有可练词（已稳定掌握的简单词默认跳过，避免重复刷词）。'}
        <div className="mt-2"><Button variant="subtle" className="text-xs" onClick={onExit}>返回词库浏览</Button></div>
      </Notice>
    )
  }

  if (!card) {
    return (
      <div className="rounded-xl border border-border-soft bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-fg">{meta.title} · 本轮结算</h3>
          <span className="font-mono text-xs text-fg-faint">用时 {fmtClock(elapsedSec)}</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg bg-surface-mid p-2.5 text-center">
            <p className="text-[10px] text-fg-faint">完成词数</p>
            <p className="mt-0.5 text-lg font-extrabold text-fg">{summary.total}</p>
          </div>
          {isSynonym ? (
            <>
              <div className="rounded-lg bg-surface-mid p-2.5 text-center"><p className="text-[10px] text-fg-faint">答对</p><p className="mt-0.5 text-lg font-extrabold text-success">{summary.counts.correct}</p></div>
              <div className="rounded-lg bg-surface-mid p-2.5 text-center"><p className="text-[10px] text-fg-faint">答错</p><p className="mt-0.5 text-lg font-extrabold text-danger">{summary.counts.wrong}</p></div>
            </>
          ) : (
            <>
              <div className="rounded-lg bg-surface-mid p-2.5 text-center"><p className="text-[10px] text-fg-faint">已掌握 / 模糊 / 陌生</p><p className="mt-0.5 text-sm font-extrabold text-fg">{summary.counts.known} / {summary.counts.fuzzy} / {summary.counts.new}</p></div>
              <div className="rounded-lg bg-surface-mid p-2.5 text-center"><p className="text-[10px] text-fg-faint">中位识别耗时</p><p className="mt-0.5 text-lg font-extrabold text-accent">{summary.medianLatencyMs != null ? `${(summary.medianLatencyMs / 1000).toFixed(1)}s` : '—'}</p></div>
            </>
          )}
          <div className="rounded-lg bg-surface-mid p-2.5 text-center">
            <p className="text-[10px] text-fg-faint">薄弱词</p>
            <p className="mt-0.5 text-lg font-extrabold text-warning">{summary.weakWords.length}</p>
          </div>
        </div>
        {summary.slowest.length > 0 && (
          <p className="mt-3 text-[11px] text-fg-muted">
            耗时最长：{summary.slowest.map(s => `${s.word} (${(s.latencyMs / 1000).toFixed(1)}s)`).join(' · ')}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {summary.weakWords.length > 0 && <Button variant="subtle" className="text-xs" onClick={startWeakRetry}>只复测本轮薄弱 ({summary.weakWords.length})</Button>}
          <Button className="text-xs" onClick={continueRound}>继续学习下一轮</Button>
          <Button variant="ghost" className="text-xs" onClick={onExit}>返回词库</Button>
        </div>
      </div>
    )
  }

  const entry = card.entry
  const mark = entry ? readingState.marks[entry.w]?.level : ''
  const isFav = entry ? readingState.favorites.includes(entry.w) : false
  const isPaused = entry ? !!readingState.paused[entry.w] : false
  const heteronym = entry && HETERONYM_SET.has(entry.w)

  return (
    <div
      ref={boxRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label="阅读词自测"
      className="rb-quiz rounded-xl border border-accent-border bg-surface p-4 outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">{meta.title}</Badge>
          <span className="font-mono">{index + 1} / {cards.length}</span>
          {session.sampledMastered > 0 && <Badge tone="info">含 {session.sampledMastered} 词已掌握抽检</Badge>}
          <span className={`font-mono ${overBudget ? 'text-warning font-bold' : 'text-fg-faint'}`}>{fmtClock(elapsedSec)} / {budgetMinutes}:00{overBudget ? '（已达预算）' : ''}</span>
          {audioStatus && <Badge tone={audioStatus === 'offline' ? 'success' : audioStatus === 'error' ? 'danger' : 'warning'}>{formatAudioSource(audioStatus)}</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={String(budgetMinutes)} onChange={e => setBudgetMinutes(Number(e.target.value))} aria-label="每日时间预算" className="w-auto py-1 text-[11px]">
            {BUDGET_OPTIONS_MIN.map(m => <option key={m} value={String(m)}>预算 {m} 分钟</option>)}
          </Select>
          {(mode === 'quick' || mode === 'context') && (
            <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-fg-faint">
              <input type="checkbox" checked={sampleMastered} onChange={e => setSampleMastered(e.target.checked)} />
              抽检已掌握
            </label>
          )}
          <button type="button" className="rb-link" onClick={onExit}>退出</button>
        </div>
      </div>

      <p className="mt-1.5 text-[10px] text-fg-faint">{meta.hint}</p>

      {isSynonym ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge>{card.sourceLabel}</Badge>
            <p className="text-base font-extrabold text-fg">{card.prompt}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {card.options.map((opt, i) => {
              const state = picked == null ? '' : i === card.answer ? 'right' : picked === i ? 'wrong' : ''
              return (
                <button key={i} type="button" className="s-option" data-state={state} disabled={picked != null} onClick={() => answerSynonym(i)}>
                  <span className="mr-1.5 font-mono text-fg-faint">{i + 1}.</span>{opt}
                </button>
              )
            })}
          </div>
          {picked != null && (
            <div className="rounded-lg bg-surface-mid p-3 text-xs leading-5 text-fg-muted">
              <b className={picked === card.answer ? 'text-success' : 'text-danger'}>{picked === card.answer ? '✓ 匹配正确' : '✗ 匹配错误'}</b>
              <p className="mt-1">{card.explanation}</p>
              <Button className="mt-2 text-xs" onClick={nextCard}>{index + 1 >= cards.length ? '查看结算' : '下一题 (Enter)'}</Button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <strong className="text-2xl font-extrabold tracking-tight text-fg">{entry.w}</strong>
            {formatIpaBadges(entry)}
            <button type="button" className="rb-icon" aria-label={`朗读 ${entry.w}`} onClick={() => play(entry.w)}>▶</button>
            <button type="button" className="rb-icon" aria-label={isFav ? `取消收藏 ${entry.w}` : `收藏 ${entry.w}`} aria-pressed={isFav} title="收藏（仅作书签，不强制入队）" onClick={() => onToggleFavorite(entry)}>{isFav ? '★' : '☆'}</button>
            {entry.awl ? <Badge tone="accent">AWL {entry.awl}</Badge> : null}
            {heteronym && <Badge tone="warning" title="不同词性重音或读音不同，当前音频为单音播报">多音词</Badge>}
            {card.isMasteredSample && <Badge tone="info">随机抽检</Badge>}
            {mark ? <Badge tone={MARK_TONE[mark]}>当前：{MARK_LABEL[mark]}</Badge> : null}
            {isPaused && <Badge>已暂停复习</Badge>}
          </div>

          {card.reasons?.length > 0 && (
            <p className="mt-1 text-[10px] text-fg-faint">推荐依据：{card.reasons.map(r => r.label).join(' · ')}</p>
          )}

          {mode === 'context' && entry.ex?.[0]?.e && (
            <p className="mt-3 rounded-lg border border-border-soft bg-surface-mid px-3 py-2.5 text-sm leading-6 text-fg">
              {highlightWord(entry.ex[0].e, entry.w)}
            </p>
          )}

          {!revealed ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button className="text-xs" onClick={() => setRevealed(true)}>显示释义 (Enter)</Button>
              <Button variant="ghost" className="text-xs" onClick={() => onTogglePaused(entry)}>{isPaused ? '恢复复习 (P)' : '暂停复习 (P)'}</Button>
            </div>
          ) : (
            <div className="mt-3 rounded-lg bg-surface-mid p-3">
              <p className="text-sm font-semibold text-fg">{entry.zh}</p>
              {firstSense(entry)?.e ? <p className="mt-1 text-[11px] leading-5 text-fg-muted">{firstSense(entry).e}</p> : null}
              {entry.ex?.[0] && (
                <p className="mt-2 text-[11px] italic leading-5 text-fg-muted">
                  {entry.ex[0].e}{entry.ex[0].z ? `（${entry.ex[0].z}）` : ''}
                </p>
              )}
              {entry.syn?.length > 0 && <p className="mt-1 text-[11px] text-fg-faint">近义：{entry.syn.slice(0, 5).join('、')}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {READING_MARKS.map((level, i) => (
                  <button key={level} type="button" className="rb-mark" data-level={level} onClick={() => rateWord(level)}>
                    {i + 1} · {MARK_LABEL[level]}
                  </button>
                ))}
                <button type="button" className="rb-link ml-auto" onClick={() => onTogglePaused(entry)}>{isPaused ? '恢复复习' : '暂停复习'}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
