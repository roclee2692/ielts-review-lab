import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ACCENTS } from './core.js'
import WordDiff from './WordDiff.jsx'
import { WORD_BY_ID } from './data.js'
import { meaningFor } from './meaning.js'
import { RhythmControls } from './Rhythm.jsx'
import { readRhythm } from './rhythm.js'
import { elapsedOf } from './useDictationLab.js'
import { itemTag, pad2 } from './uiHelpers.js'

const LAYOUT_KEY = 'irl-dlab-layout'

function loadLayout() {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'focus' ? 'focus' : 'list'
  } catch {
    return 'list'
  }
}

function accentCfg(item, round, settings) {
  return { accent: item.accent || round.accent || settings.accent, offset: item.voiceOffset || 0 }
}

/** Play one word, or alternate word + confusable partner ("对听"). */
function useRowPlayback(lab, item, round) {
  const settings = lab.settings
  const base = accentCfg(item, round, settings)
  const partner = (WORD_BY_ID[item.wordId]?.confusable || [])
    .map(id => WORD_BY_ID[id]?.word)
    .filter(Boolean)[0]
  const play = (accent = base.accent, offset = 0) => {
    lab.previewFromRound(item.word, { accent, offset, rate: settings.rate })
  }
  const playPair = (accent = base.accent) => {
    if (!partner) return
    lab.previewFromRound(item.word, {
      accent, offset: 0, rate: settings.rate,
      onEnd: () => {
        lab.playOne(partner, { accent, offset: 0, rate: settings.rate })
      },
    })
  }
  return { base, partner, play, playPair }
}

function ListenMenu({ lab, item, round }) {
  const { play, playPair, partner, base } = useRowPlayback(lab, item, round)
  const [open, setOpen] = useState(false)
  const counts = lab.accentCounts || {}
  return (
    <div className="dlab-listen">
      <button type="button" className="dlab-icon-btn" aria-label={`播放原音 ${item.word}`} onClick={() => play()}>
        ▶ 原音
      </button>
      <button type="button" className="dlab-icon-btn" aria-expanded={open} aria-label={`对听 ${item.word}`} onClick={() => setOpen(v => !v)}>
        ⇄ 对听
      </button>
      {open && (
        <div className="dlab-listen-pop" role="group" aria-label={`${item.word} 的对听选项`}>
          <span className="dlab-listen-cap">换口音听同一词</span>
          {ACCENTS.map(acc => {
            const missing = !counts[acc.lang]
            return (
              <button
                key={acc.lang}
                type="button"
                className="dlab-chip"
                disabled={missing}
                title={missing ? `${acc.label}声线缺失` : `用${acc.label}播放 ${item.word}`}
                onClick={() => play(acc.lang, 0)}
              >
                {acc.label}{missing ? ' · 缺失' : ''}
              </button>
            )
          })}
          {partner && (
            <button type="button" className="dlab-chip dlab-chip-wide" onClick={() => playPair(base.accent)}>
              ⇄ 相近词：{item.word} / {partner}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function AnsweredRow({ lab, item, index, round, rowRef, showMeanings }) {
  const tag = itemTag(item, lab.settings)
  const fav = (lab.state.favorites || []).includes(item.wordId)
  const wrong = !item.skipped && !item.firstCorrect
  // Test mode settles the whole round at once: every previous answer stays masked
  // until settlement, so Tab/skip and controls cannot leak the word mid-round.
  const blind = round.mode === 'test' && round.stage === 'answering'
  if (blind) return <li className="dlab-row dlab-answered">
    <div className="dlab-idx">{pad2(index + 1)}</div>
    <span className="dlab-mask" aria-label="测试结束后揭晓">已提交</span>
  </li>
  const meaning = !blind && showMeanings ? meaningFor(item.word, item.meaning) : ''
  return (
    <li className="dlab-row dlab-answered" ref={rowRef} data-word-id={blind ? undefined : item.wordId} data-tone={tag.tone}>
      <div className="dlab-idx">{pad2(index + 1)}</div>
      <div className="dlab-answer">
        <div className="dlab-answer-line">
          {wrong ? (
            <>
              <s className="dlab-wrong">{item.firstAnswer || '（空）'}</s>
              <span className="dlab-arrow-sep" aria-hidden="true"> → </span>
              <strong className={blind ? 'dlab-mask' : 'dlab-correct'} aria-label={blind ? '测试结束后揭晓' : undefined}>{blind ? '■'.repeat(8) : item.word}</strong>
            </>
          ) : (
            <strong className={blind ? 'dlab-mask' : 'dlab-correct'} aria-label={blind ? '测试结束后揭晓' : undefined}>{blind ? '■'.repeat(8) : item.word}</strong>
          )}
        </div>
        <div className="dlab-answer-meta">
          {meaning && <span className="dlab-meaning">{meaning}</span>}
          {item.cause && <span className="dlab-mini-tag">{item.cause}</span>}
          {item.audioSuspect && <span className="dlab-mini-tag warn">音频待核</span>}
          {item.early && <span className="dlab-mini-tag">提前完成</span>}
          {item.expired && item.firstCorrect && <span className="dlab-mini-tag warn">超时写对</span>}
        </div>
      </div>
      <div className="dlab-row-side">
        <span className="dlab-tag" data-tone={tag.tone}>{tag.label}</span>
        <div className="dlab-row-actions">
          {!blind && <ListenMenu lab={lab} item={item} round={round} />}
          <button
            type="button"
            className="dlab-star"
            aria-pressed={fav}
            aria-label={blind ? (fav ? '取消收藏' : '收藏') : (fav ? `取消收藏 ${item.word}` : `收藏 ${item.word}`)}
            onClick={() => lab.toggleFavorite(item.wordId)}
          >
            {fav ? '★' : '☆'}
          </button>
        </div>
      </div>
    </li>
  )
}

function FutureRow({ index }) {
  return (
    <li className="dlab-row dlab-future" aria-hidden="true">
      <div className="dlab-idx">{pad2(index + 1)}</div>
      <div className="dlab-skeleton" />
      <div className="dlab-skeleton short" />
      <span className="dlab-future-label">待听</span>
    </li>
  )
}

export default function RoundView({ lab }) {
  const round = lab.activeRound
  const { settings, now } = lab
  const [layout, setLayout] = useState(loadLayout)
  const [showAll, setShowAll] = useState(false)
  const [away, setAway] = useState(false)
  const [composing, setComposing] = useState(false)
  const composingRef = useRef(false)
  const shiftRef = useRef(null)
  const inputRef = useRef(null)
  const currentRowRef = useRef(null)
  const awayRef = useRef(false)
  const scrollGuardRef = useRef(0)
  const roundRef = useRef(null)
  const bottomBarRef = useRef(null)
  const selectedWrongRef = useRef(null)

  const index = round.cursor
  const item = round.items[index]
  const resolvedCount = round.items.filter(entry => entry.resolved).length
  const total = round.items.length
  const isTest = round.mode === 'test'
  const hold = !!round.hold && !!item
  let streak = 0
  if (hold && item.firstCorrect) {
    for (let i = index; i >= 0 && round.items[i].firstCorrect; i--) streak++
  }
  const showMeanings = readRhythm().meanings
  const unlimited = round.unlimited || round.plannedReplays === Infinity
  const plannedLabel = unlimited ? '∞' : String(round.plannedReplays)

  const openAnswer = !!item && item.firstAnswer !== null && !item.resolved
  const feedbackOpen = openAnswer || hold
  const waitingResume = !!item && item.needsResume && !item.resolved && !round.paused
  const paused = !!round.paused
  const elapsed = item ? elapsedOf(item, now) : 0
  const remaining = item ? Math.max(0, item.budgetMs - elapsed) : 0
  const pct = item ? Math.min(1, elapsed / item.budgetMs) : 0
  const timeoutOpen = openAnswer && !hold && !isTest && item.expired && !item.revealed && !item.firstCorrect
  const currentMeaning = item && showMeanings ? meaningFor(item.word, item.meaning) : ''
  const wrongFeedbackKey = item && openAnswer && !hold && !isTest && !timeoutOpen && !item.firstCorrect && !item.resolved
    ? `${round.id}:${round.cursor}`
    : null

  // Reset transient UI when the round or question changes.
  useEffect(() => {
    shiftRef.current = null
    composingRef.current = false
    setComposing(false)
  }, [round.id, round.cursor])

  useEffect(() => {
    const handler = () => {
      if (layout !== 'list') return
      if (Date.now() < scrollGuardRef.current) return
      const el = currentRowRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const visible = rect.bottom > 96 && rect.top < window.innerHeight - 120
      awayRef.current = !visible
      setAway(!visible)
    }
    window.addEventListener('scroll', handler, { passive: true })
    return () => window.removeEventListener('scroll', handler)
  }, [layout, round.id])

  useLayoutEffect(() => {
    const bar = bottomBarRef.current
    const clear = Math.ceil((bar?.getBoundingClientRect?.().height || 0) + 16)
    roundRef.current?.style.setProperty('--dlab-bottom-clear', `${clear}px`)
    if (layout !== 'list') {
      awayRef.current = false
      setAway(false)
      return
    }
    if (awayRef.current) return
    const el = currentRowRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.top >= 106 && rect.bottom <= window.innerHeight - Math.max(76, clear)) return
    scrollGuardRef.current = Date.now() + 650
    el.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
  }, [round.cursor, round.id, layout, feedbackOpen])

  useLayoutEffect(() => {
    const bar = bottomBarRef.current
    const root = roundRef.current
    if (!bar || !root || typeof ResizeObserver === 'undefined') return undefined
    const sync = () => root.style.setProperty('--dlab-bottom-clear', `${Math.ceil(bar.getBoundingClientRect().height + 16)}px`)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (paused || waitingResume) return
    if (layout === 'list' && awayRef.current) return
    inputRef.current?.focus({ preventScroll: true })
  }, [round.cursor, round.id, paused, waitingResume, layout, item?.revealed])

  useLayoutEffect(() => {
    if (!wrongFeedbackKey || paused || waitingResume) return
    if (selectedWrongRef.current === wrongFeedbackKey) return
    selectedWrongRef.current = wrongFeedbackKey
    if (composingRef.current || composing) return
    const input = inputRef.current
    if (!input || input.disabled || input.readOnly) return
    input.focus({ preventScroll: true })
    input.select()
  }, [wrongFeedbackKey, composing, paused, waitingResume])

  const changeLayout = next => {
    if (next === layout) return
    setLayout(next)
    try {
      localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      /* preference only */
    }
  }

  const backToCurrent = () => {
    awayRef.current = false
    setAway(false)
    scrollGuardRef.current = Date.now() + 650
    currentRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    inputRef.current?.focus({ preventScroll: true })
  }

  const replay = () => {
    if (!item || item.resolved || paused || waitingResume) return
    if (hold) {
      lab.replayHeld()
      return
    }
    if (item.firstAnswer !== null) {
      lab.playOne(item.word, {
        word: item.word,
        accent: item.accent || round.accent || settings.accent,
        offset: item.voiceOffset || 0,
        rate: settings.rate,
      })
      return
    }
    lab.replayCurrent()
  }

  const onKeyDown = event => {
    const native = event.nativeEvent
    if (composingRef.current || composing || native?.isComposing || native?.keyCode === 229) {
      // IME keydowns must not leave a stale "clean Shift" for keyup to replay.
      if (shiftRef.current) shiftRef.current.clean = false
      return
    }
    // Any other keydown (plain or modified) means Shift was not tapped alone.
    if (event.key !== 'Shift' && shiftRef.current) shiftRef.current.clean = false
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.repeat) return
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      if (paused || waitingResume) return
      // In practice feedback (incl. timeout-open), Enter means 继续 — same as the button;
      // the first answer stays frozen and typing the correct word still auto-corrects.
      if (hold || (openAnswer && !isTest)) lab.continueAfterWrong()
      else lab.submitEnter()
      return
    }
    if (event.key === 'ArrowDown') {
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      if (!settings.shortcuts || !timeoutOpen) return
      event.preventDefault()
      if (!event.repeat) lab.revealAnswer()
      return
    }
    if (event.key === 'Tab') {
      if (event.shiftKey || !settings.shortcuts) {
        shiftRef.current = null
        return
      }
      if (paused || waitingResume) return
      event.preventDefault()
      if (!event.repeat) lab.skipCurrent()
      return
    }
    if (event.key === 'Shift' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (!event.repeat) shiftRef.current = { clean: true }
      return
    }
    if (shiftRef.current) shiftRef.current.clean = false
    if (settings.shortcuts && event.altKey && event.code === 'KeyR') {
      event.preventDefault()
      if (!event.repeat) replay()
    }
  }

  const onKeyUp = event => {
    if (event.key !== 'Shift') return
    const single = shiftRef.current?.clean
    shiftRef.current = null
    if (single && settings.shortcuts && !composingRef.current) replay()
  }

  const prevResolved = round.items
    .slice(0, index)
    .map((entry, i) => ({ entry, i }))
    .reverse()
    .find(({ entry }) => entry.resolved)

  const answered = round.items.map((entry, i) => ({ entry, i })).filter(({ entry }) => entry.resolved)
  const windowPad = 12
  const lo = total > 80 ? Math.max(0, index - windowPad) : 0
  const hi = total > 80 ? Math.min(total - 1, index + windowPad) : total - 1

  const statusLabel = paused
    ? (round.pauseReason === 'audio' ? '音频不可用，已暂停' : '已暂停')
    : waitingResume
      ? '待续听'
      : openAnswer
        ? (item.firstCorrect ? '时间到 · 拼写正确' : item.revealed ? '已揭晓答案' : item.expired ? '已超时 · 输入已保留' : '首答已锁定')
        : item?.timerRunning
          ? '计时中'
          : item?.audioUnavailable
            ? '音频缺失'
            : item?.sounding
              ? `正在播放 ${Math.min(item.plays || 1, unlimited ? 99 : round.plannedReplays)} / ${plannedLabel}`
              : '准备播放'

  const currentCard = (
    <div
      className="dlab-row dlab-current"
      ref={currentRowRef}
      data-current="true"
      data-success={hold || undefined}
      data-open={feedbackOpen ? 'true' : 'false'}
      data-expired={item?.expired ? 'true' : 'false'}
      aria-current="step"
    >
      <div className="dlab-idx">
        {pad2(index + 1)}
        <span className="dlab-idx-total">/ {pad2(total)}</span>
      </div>
      <div className="dlab-current-main">
        {!feedbackOpen && (
          <div className="dlab-now">
            <span className="dlab-live-dot" data-on={item?.sounding && !paused} aria-hidden="true"><i /><i /><i /><i /></span>
            <span className="dlab-now-label" aria-live="polite">{statusLabel}</span>
            <span className="dlab-mask" aria-label="当前题答案尚未揭晓" role="img">{'■'.repeat(8)}</span>
            {!unlimited && (
              <span className="dlab-clock" data-low={remaining <= item.budgetMs * 0.2} data-running={item.timerRunning}>
                {item.timerRunning || item.timerStarted ? `${(remaining / 1000).toFixed(1)}s` : '播完起计'}
              </span>
            )}
            {unlimited && <span className="dlab-clock">∞ 不限时</span>}
          </div>
        )}

        {feedbackOpen && (
          <div className="dlab-feedback" role="status" aria-live="polite">
            {hold ? (
              <div className="dlab-feedback-line">
                <strong className="dlab-correct">{item.firstCorrect ? (streak >= 2 ? '✓ 连对 ' + streak + ' 词' : '✓ 正确') : '✓ 已订正'}</strong>
                {' '}
                <strong>{item.word}</strong>
                {currentMeaning && <span className="dlab-meaning"> · {currentMeaning}</span>}
              </div>
            ) : timeoutOpen ? (
              <div className="dlab-feedback-line">
                <span className="dlab-feedback-note">已超时：输入已保留，可以继续盲写；或看答案后订正。</span>
              </div>
            ) : item.skipped ? (
              <div className="dlab-feedback-line">已跳过，正确词：<strong className="dlab-correct">{item.word}</strong>{currentMeaning && <span className="dlab-meaning"> · {currentMeaning}</span>}</div>
            ) : item.firstCorrect ? (
              <div className="dlab-feedback-line">
                <strong className="dlab-correct">{item.word}</strong>
                {currentMeaning && <span className="dlab-meaning"> · {currentMeaning}</span>}
                <span className="dlab-feedback-note">时间到：拼写正确，但超时不计入限时首答。</span>
              </div>
            ) : (
              <>
                <div className="dlab-feedback-line">
                  <WordDiff word={item.word} typed={item.firstAnswer} />
                  {currentMeaning && <span className="dlab-meaning">{currentMeaning}</span>}
                </div>
                <p className="dlab-feedback-note">
                  {item.expired || item.revealed ? '已看答案，本题首答锁定；订正记为「已订正」。' : '对照高亮，改成正确拼写会自动继续；或按「继续」。'}
                </p>
              </>
            )}
            {timeoutOpen && (
              <div className="dlab-feedback-actions">
                <button
                  type="button"
                  className="dlab-btn subtle"
                  aria-keyshortcuts={settings.shortcuts ? 'ArrowDown' : undefined}
                  onClick={() => {
                    lab.revealAnswer()
                    inputRef.current?.focus({ preventScroll: true })
                  }}
                >
                  看答案{settings.shortcuts && <kbd>↓</kbd>}
                </button>
                <button type="button" className="dlab-btn primary" aria-keyshortcuts="Enter" onClick={() => lab.continueAfterWrong()}>
                  继续 <kbd>Enter</kbd>
                </button>
              </div>
            )}
          </div>
        )}

        <div className="dlab-input-wrap">
          <input
            ref={inputRef}
            className="dlab-input"
            aria-label="听写答案"
            aria-keyshortcuts="Enter"
            placeholder={openAnswer ? '改成正确拼写会自动继续' : isTest ? '听到什么写什么（不即时判对错）' : '听到什么写什么'}
            value={item?.draft ?? ''}
            readOnly={hold}
            disabled={paused || waitingResume || !item || item.resolved}
            onChange={event => lab.changeDraft(event.target.value, { composing: composingRef.current })}
            onCompositionStart={() => {
              composingRef.current = true
              setComposing(true)
            }}
            onCompositionEnd={event => {
              composingRef.current = false
              setComposing(false)
              lab.changeDraft(event.currentTarget.value, { composing: false })
            }}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
            onBlur={() => {
              shiftRef.current = null
            }}
            onPaste={event => {
              event.preventDefault()
              const text = event.clipboardData?.getData('text') || ''
              lab.changeDraft((item?.draft || '') + text, { pasted: true })
            }}
            onDrop={event => event.preventDefault()}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
          />
          {!unlimited && (
            <div className="dlab-budget" aria-hidden="true">
              <span style={{ width: `${pct * 100}%` }} data-over={remaining <= 0} />
            </div>
          )}
        </div>

        <div className="dlab-current-actions">
          {feedbackOpen ? (
            <>
              <button type="button" className="dlab-btn subtle" onClick={replay}>
                ↻ 再听 <kbd>Shift</kbd>
              </button>
              {!timeoutOpen && (
                <button type="button" className="dlab-btn primary" aria-keyshortcuts="Enter" onClick={() => lab.continueAfterWrong()}>
                  继续 <kbd>Enter</kbd>
                </button>
              )}
            </>
          ) : (
            <>
              <button type="button" className="dlab-btn subtle" onClick={replay} disabled={paused || waitingResume}>
                ↻ 重听 <kbd>Shift</kbd>
              </button>
              <button type="button" className="dlab-btn primary" onClick={() => lab.submitEnter()} disabled={paused || waitingResume}>
                {isTest ? '提交' : '检查'} <kbd>Enter</kbd>
              </button>
              <button type="button" className="dlab-btn ghost" onClick={() => lab.skipCurrent()} disabled={paused || waitingResume}>
                跳过 <kbd>Tab</kbd>
              </button>
            </>
          )}
          <span className="dlab-current-note">
            {isTest ? '测试模式：交卷后统一揭晓，不即时提示。' : hold ? (item.corrected ? '订正完成，保留首答记录。' : '按 Enter 可提前继续。') : openAnswer ? '首答不改分：写对记为「已订正」。' : '完整匹配会自动过题；Enter 可随时检查。'}
          </span>
        </div>
      </div>
      <div className="dlab-row-side dlab-current-side">
        <span className="dlab-tag" data-tone="info">{isTest ? '测试' : '练习'}</span>
        {item?.budgetMs != null && <span className="dlab-budget-label">预算 {(item.budgetMs / 1000).toFixed(1)}s</span>}
        {!feedbackOpen && <span className="dlab-meta-small">播放 {item?.plays || 0} 次</span>}
      </div>
    </div>
  )

  return (
    <section ref={roundRef} className={`dlab-round dlab-layout-${layout}`} aria-label={`第 ${round.no} 轮听写`}>
      <header className="dlab-topbar">
        <div className="dlab-topbar-left">
          <h1 className="dlab-round-chip">第 {round.no} 轮</h1>
          <span className="dlab-mode-chip" data-mode={round.mode}>{isTest ? '测试' : '练习'}</span>
          {round.note && <span className="dlab-round-note">{round.note}</span>}
        </div>
        <div className="dlab-progress" aria-label={`已答 ${resolvedCount} / ${total}`}>
          <div className="dlab-progress-track"><span style={{ width: `${total ? (resolvedCount / total) * 100 : 0}%` }} /></div>
          <b>已答 {resolvedCount} / {total}</b>
        </div>
        <div className="dlab-topbar-right">
          <RhythmControls />
          <button
            type="button"
            className="dlab-btn ghost"
            onClick={() => lab.pauseForPreview()}
            disabled={paused || waitingResume || !item || item.resolved}
          >
            暂停
          </button>
          <div className="dlab-seg" role="group" aria-label="显示方式">
            <button type="button" aria-pressed={layout === 'list'} onClick={() => changeLayout('list')}>列表</button>
            <button type="button" aria-pressed={layout === 'focus'} onClick={() => changeLayout('focus')}>专注</button>
          </div>
          <button type="button" className="dlab-btn ghost" onClick={() => lab.settleActive()}>
            先练到这里
          </button>
        </div>
      </header>

      {paused && (
        <div className="dlab-banner pause" role="status">
          <div>
            <strong>{round.pauseReason === 'audio' ? (item?.audioError || '音频不可用') : '已暂停当前题，草稿已保留。'}</strong>
            <span>
              {round.pauseReason === 'audio'
                ? (ACCENTS.some(acc => lab.accentCounts?.[acc.lang] > 0)
                  ? '换一个可用口音/声线重试；未播放的题不计入限时统计。'
                  : '系统里还没有可用的英语合成声线。安装后重试；未播放的题不计入限时统计，也可跳过或直接输入。')
                : '点「继续」从原进度恢复。'}
            </span>
          </div>
          {round.pauseReason === 'audio' && (
            <div className="dlab-banner-actions" role="group" aria-label="换声重试">
              {ACCENTS.filter(acc => lab.accentCounts?.[acc.lang] > 0).map(acc => (
                <button key={acc.lang} type="button" className="dlab-chip" onClick={() => lab.retryWithAccent(acc.lang)}>
                  用{acc.label}重试
                </button>
              ))}
            </div>
          )}
          <button type="button" className="dlab-btn primary" onClick={() => lab.resumeCurrent()}>继续</button>
        </div>
      )}

      {waitingResume && !paused && (
        <div className="dlab-banner resume" role="status">
          <div>
            <strong>已恢复上次未提交的作答。</strong>
            <span>草稿已保留；主动续听后才重新计时。</span>
          </div>
          <button type="button" className="dlab-btn primary" onClick={() => lab.resumeCurrent()}>▶ 续听并计时</button>
        </div>
      )}

      {layout === 'list' ? (
        <ol className="dlab-list" aria-label="本轮词条">
          {round.items.slice(lo, hi + 1).map((entry, offset) => {
            const i = lo + offset
            if (i < index) {
              if (!entry.resolved) return null
              return <AnsweredRow key={`${round.id}-${i}`} lab={lab} item={entry} index={i} round={round} showMeanings={showMeanings} />
            }
            if (i === index) return <li key={`${round.id}-current`} className="dlab-current-slot">{currentCard}</li>
            if (isTest) return null
            return <FutureRow key={`${round.id}-${i}`} index={i} />
          })}
        </ol>
      ) : (
        <div className="dlab-focus">
          <div className="dlab-focus-card">{currentCard}</div>
          {prevResolved && (
            <div className="dlab-focus-prev">
              <span className="dlab-focus-cap">上一题</span>
              <ol className="dlab-list dlab-list-compact">
                <AnsweredRow lab={lab} item={prevResolved.entry} index={prevResolved.i} round={round} showMeanings={showMeanings} />
              </ol>
            </div>
          )}
          <div className="dlab-focus-extra">
            <button type="button" className="dlab-btn subtle" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
              {showAll ? '收起已答记录' : `展开全部已答记录（${resolvedCount}）`}
            </button>
            {showAll && (
              <ol className="dlab-list dlab-list-compact" aria-label="本轮已答记录">
                {answered.map(({ entry, i }) => (
                  <AnsweredRow key={`${round.id}-focus-${i}`} lab={lab} item={entry} index={i} round={round} showMeanings={showMeanings} />
                ))}
                {!answered.length && <li className="dlab-empty-line">还没有已答记录。</li>}
              </ol>
            )}
          </div>
        </div>
      )}

      {away && layout === 'list' && (
        <button type="button" className="dlab-back-current" onClick={backToCurrent}>
          ↑ 回到当前题 · 第 {index + 1} 题
        </button>
      )}

      <footer ref={bottomBarRef} className="dlab-bottombar" aria-label="本轮播放与键盘设置">
        <label className="dlab-bottom-field">
          <span>每词播放</span>
          <select
            aria-label="本轮每词播放次数"
            value={unlimited ? 'infinity' : String(round.plannedReplays)}
            onChange={event => lab.setReplays(event.target.value === 'infinity' ? Infinity : Number(event.target.value))}
          >
            <option value="1">1 遍</option>
            <option value="2">2 遍</option>
            <option value="3">3 遍</option>
            <option value="infinity">不限时循环</option>
          </select>
        </label>
        <label className="dlab-bottom-field">
          <span>语速</span>
          <select aria-label="语速" value={String(settings.rate)} onChange={event => lab.updateSettings({ rate: Number(event.target.value) })}>
            {[...new Set([0.75, 0.85, 1, 1.25, Number(settings.rate)])].sort((a, b) => a - b).map(rate => (
              <option key={rate} value={String(rate)}>{rate.toFixed(2)}×</option>
            ))}
          </select>
        </label>
        <div className="dlab-keys" aria-label="键盘提示">
          {settings.shortcuts ? (
            <>
              <span><kbd>Enter</kbd> 检查 / 继续</span>
              <span><kbd>Shift</kbd> 轻按重听</span>
              <span><kbd>Tab</kbd> 跳过</span>
              <span><kbd>↓</kbd> 超时后看答案</span>
              <span><kbd>Shift</kbd>+<kbd>Tab</kbd> 常规导航</span>
            </>
          ) : (
            <span>快捷键已关闭（可在设置里重新开启）</span>
          )}
        </div>
        <span className="dlab-voice-status">
          原声：{ACCENTS.find(acc => acc.lang === (item?.accent || round.accent || settings.accent))?.label || '本地合成音'}
          {composing ? ' · 输入法组字中' : ''}
        </span>
      </footer>
    </section>
  )
}
