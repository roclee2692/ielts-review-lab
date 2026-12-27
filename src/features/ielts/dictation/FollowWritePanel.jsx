import { useEffect, useRef, useState } from 'react'
import { ACCENTS, accentLabel, diffText, isCorrectAnswer, tidy, trickyFragment } from './core.js'
import { pastWrongs } from './uiHelpers.js'

const INF = Infinity
const REP_OPTIONS = [1, 3, 5, INF]
const INTERVAL_PRESETS = [0.5, 1, 2, 3, 5]

function suffixText(text) {
  const clean = tidy(text)
  if (clean.length <= 5) return clean || '∅'
  return `…${clean.slice(-4)}`
}

export default function FollowWritePanel({ lab, round, item, scope, scopeIndex, onAdvance, onExit, onCopy, defaultStages = false }) {
  const settings = lab.settings
  const defaultReps = [1, 3, 5].includes(Number(settings.followReps)) ? Number(settings.followReps) : 3
  const [repsTarget, setRepsTarget] = useState(defaultReps)
  const [done, setDone] = useState(0)
  const [attempts, setAttempts] = useState([])
  const [value, setValue] = useState('')
  const [masked, setMasked] = useState(false)
  const [stagesOn, setStagesOn] = useState(!!defaultStages)
  const [stage, setStage] = useState(0)
  const [loopOn, setLoopOn] = useState(false)
  const [intervalSec, setIntervalSec] = useState(() => Number(settings.loopInterval) || 2)
  const [customInterval, setCustomInterval] = useState(false)
  const [accent, setAccent] = useState(() => item.accent || round.accent || settings.accent)
  const [rate, setRate] = useState(Number(settings.rate) || 0.85)
  const [playing, setPlaying] = useState(false)
  const [advancing, setAdvancing] = useState(false)
  const [moreCauses, setMoreCauses] = useState(false)

  const mountedRef = useRef(false)
  const doneRef = useRef(0)
  const repsTargetRef = useRef(defaultReps)
  const stagesOnRef = useRef(!!defaultStages)
  const stageRef = useRef(0)
  const inputRef = useRef(null)
  const composingRef = useRef(false)
  const lockRef = useRef(false)
  const lastSuccessRef = useRef('')
  const lastSuccessAtRef = useRef(0)
  const lastWrongRef = useRef('')
  const gapTimerRef = useRef(null)
  const advanceTimerRef = useRef(null)
  const replayQueuedRef = useRef(false)
  const loopRef = useRef(false)
  const intervalRef = useRef(intervalSec)
  const playingRef = useRef(false)
  const ownsAudioRef = useRef(false)
  const advancingRef = useRef(false)
  const startedRef = useRef(false)
  const playOnceRef = useRef(() => {})
  const accentRef = useRef(accent)
  const rateRef = useRef(rate)
  const stopTokenRef = useRef(lab.stopAudioToken)
  stopTokenRef.current = lab.stopAudioToken
  const lastTokenRef = useRef(0)
  accentRef.current = accent
  rateRef.current = rate
  intervalRef.current = intervalSec

  const intervalMs = () => Math.max(0.1, Math.min(60, Number(intervalRef.current) || 2)) * 1000

  function clearGap() {
    if (gapTimerRef.current) {
      clearTimeout(gapTimerRef.current)
      gapTimerRef.current = null
    }
  }

  function stopOwnAudio() {
    clearGap()
    replayQueuedRef.current = false
    if (ownsAudioRef.current) {
      ownsAudioRef.current = false
      stopTokenRef.current?.(lastTokenRef.current)
    }
    playingRef.current = false
    setPlaying(false)
  }

  function armTimer(ms, reason) {
    clearGap()
    gapTimerRef.current = setTimeout(() => {
      gapTimerRef.current = null
      if (!mountedRef.current || advancingRef.current) return
      if (reason === 'loop' && !loopRef.current) return
      replayQueuedRef.current = false
      playOnceRef.current()
    }, ms)
  }

  function playOnce() {
    if (!mountedRef.current) return
    ownsAudioRef.current = true
    playingRef.current = true
    setPlaying(true)
    lastTokenRef.current = lab.playOne(item.word, {
      accent: accentRef.current,
      offset: 0,
      rate: rateRef.current,
      onStart: () => {
        if (mountedRef.current) setPlaying(true)
      },
      onEnd: () => {
        ownsAudioRef.current = false
        playingRef.current = false
        if (!mountedRef.current) return
        setPlaying(false)
        if (advancingRef.current) return
        if (loopRef.current) armTimer(intervalMs(), 'loop')
        else if (replayQueuedRef.current) armTimer(intervalMs(), 'replay')
      },
      onError: reason => {
        ownsAudioRef.current = false
        playingRef.current = false
        if (!mountedRef.current) return
        setPlaying(false)
        if (reason === 'missing-voice') lab.notify(`未找到「${accentLabel(accentRef.current)}」的本地声线，可换一种口音。`, 'warn')
        else if (reason === 'unsupported') lab.notify('当前浏览器不支持本地语音。', 'warn')
        else lab.notify('本地朗读出错，请重试或换个口音。', 'warn')
      },
    })
  }
  playOnceRef.current = playOnce

  function clearAdvanceTimer() {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current)
      advanceTimerRef.current = null
    }
  }

  function finishWord(reason) {
    clearGap()
    clearAdvanceTimer()
    replayQueuedRef.current = false
    if (ownsAudioRef.current) {
      ownsAudioRef.current = false
      stopTokenRef.current?.(lastTokenRef.current)
    }
    playingRef.current = false
    setPlaying(false)
    const nextId = scope[scopeIndex + 1] || null
    onAdvance(nextId, reason)
  }

  function triggerAdvance() {
    if (advancingRef.current) return
    advancingRef.current = true
    setAdvancing(true)
    loopRef.current = false
    setLoopOn(false)
    stopOwnAudio()
    clearAdvanceTimer()
    advanceTimerRef.current = setTimeout(() => {
      advanceTimerRef.current = null
      advancingRef.current = false
      if (!mountedRef.current) return
      setAdvancing(false)
      finishWord('done')
    }, 480)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearGap()
      clearAdvanceTimer()
      if (ownsAudioRef.current) {
        ownsAudioRef.current = false
        stopTokenRef.current?.(lastTokenRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    playOnceRef.current()
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 40)
  }, [])

  const togglePlay = () => {
    if (playingRef.current) {
      loopRef.current = false
      setLoopOn(false)
      stopOwnAudio()
    } else {
      playOnce()
    }
  }

  const toggleLoop = () => {
    const next = !loopRef.current
    loopRef.current = next
    setLoopOn(next)
    replayQueuedRef.current = false
    if (next) {
      if (!playingRef.current) playOnce()
    } else {
      clearGap()
    }
  }

  const requestReplay = () => {
    if (advancingRef.current) return
    if (loopRef.current) return
    if (playingRef.current) {
      replayQueuedRef.current = true
      return
    }
    armTimer(intervalMs(), 'replay')
  }

  const changeReps = next => {
    repsTargetRef.current = next
    setRepsTarget(next)
    if (next !== INF && doneRef.current >= next) {
      triggerAdvance()
    } else if (next === INF && advancingRef.current) {
      clearAdvanceTimer()
      advancingRef.current = false
      setAdvancing(false)
    }
  }

  const toggleStages = () => {
    const next = !stagesOnRef.current
    stagesOnRef.current = next
    setStagesOn(next)
    stageRef.current = 0
    setStage(0)
    doneRef.current = 0
    setDone(0)
    lockRef.current = false
    lastWrongRef.current = ''
    setValue('')
    if (inputRef.current) inputRef.current.value = ''
    if (next && !playingRef.current) playOnce()
  }

  const handleChange = (raw, { evaluating = false } = {}) => {
    if (advancingRef.current) return
    setValue(raw)
    if (!evaluating && composingRef.current) return
    if (!raw) return
    const correct = isCorrectAnswer(item.word, raw, { category: item.category })
    if (correct) {
      // Ignore duplicate events from the same successful value, but allow a new
      // full-word composition that arrives after the input has been cleared.
      if (lockRef.current && raw === lastSuccessRef.current && Date.now() - lastSuccessAtRef.current < 150) return
      lockRef.current = true
      lastSuccessRef.current = raw
      lastSuccessAtRef.current = Date.now()
      const nextDone = doneRef.current + 1
      doneRef.current = nextDone
      setDone(nextDone)
      setAttempts(prev => [...prev, { text: tidy(raw), ok: true }].slice(-12))
      lastWrongRef.current = ''
      setValue('')
      if (inputRef.current) inputRef.current.value = ''
      if (stagesOnRef.current) {
        const nextStage = stageRef.current + 1
        if (nextStage >= 3) {
          triggerAdvance()
        } else {
          stageRef.current = nextStage
          setStage(nextStage)
          requestReplay()
        }
        return
      }
      const target = repsTargetRef.current
      if (nextDone >= target) {
        triggerAdvance()
      } else {
        requestReplay()
      }
      return
    }
    lockRef.current = false
    if (raw !== lastWrongRef.current) {
      lastWrongRef.current = raw
      setAttempts(prev => [...prev, { text: tidy(raw), ok: false }].slice(-12))
    }
  }

  const changeInterval = raw => {
    const next = Math.max(0.1, Math.min(60, Number(raw) || 2))
    setIntervalSec(next)
    intervalRef.current = next
  }

  const copyWord = async () => {
    if (masked) return
    const ok = await onCopy?.(item.word)
    if (ok !== false) lab.notify(`已复制正确拼写：${item.word}`, 'success')
  }

  const historyList = [
    ...(item.firstAnswer && !item.firstCorrect ? [{ text: item.firstAnswer, roundNo: round.no }] : []),
    ...pastWrongs(lab.state.rounds, item.wordId, round.id).map(entryWrong => ({ text: entryWrong.text, roundNo: entryWrong.roundNo })),
  ]

  const wrong = !!value && !isCorrectAnswer(item.word, value, { category: item.category })
  const fragment = trickyFragment(item.word, item.parts, historyList.map(entry => entry.text))
  const hideAll = stagesOn ? stage === 2 : masked
  const showFull = stagesOn ? stage === 0 : !masked
  const showFragment = stagesOn && stage === 1
  const stageNames = ['看词跟写', '只看易错片段', '遮词听写']
  const copyDisabled = hideAll || (stagesOn && stage > 0)
  const inputPlaceholder = stagesOn
    ? ['看词跟写：写对自动进入只看易错片段', '只看易错片段：写对自动进入遮词听写', '遮词听写：写对自动继续'][stage]
    : masked ? '遮词听写：写对自动继续' : '听音拼写，写对自动继续（不用按 Enter）'
  const repsLabel = repsTarget === INF ? '∞' : repsTarget
  const dots = repsTarget === INF
    ? `${'●'.repeat(Math.min(done, 12))}${done > 12 ? '…' : ''} ∞`
    : Array.from({ length: Math.min(repsTarget, 12) }, (_, i) => (i < done ? '●' : '○')).join(' ')
  const partsText = item.parts?.length ? item.parts.join(' + ') : item.word
  const visibleCauses = moreCauses ? ['听错了', '拼错了', '手滑', '句中漏听', '不确定', '音频可疑'] : ['听错了', '拼错了', '手滑']

  const accentAvailable = lang => (lab.accentCounts?.[lang] || 0) > 0

  return (
    <div className="fw" aria-label={`跟写强化 ${hideAll ? '已遮住拼写' : stagesOn ? `三阶段 ${stage + 1}/3 ${stageNames[stage]}` : item.word}`}>
      <div className="fw-head">
        <span className="fw-cap">跟写强化 · {stagesOn ? `三阶段 ${stage + 1}/3 · ${stageNames[stage]}` : masked ? '遮词听写' : '看词跟写'}</span>
        {showFull && (
          <strong className="fw-word" aria-label={`目标词 ${item.word}`}>{item.word}</strong>
        )}
        {showFragment && (
          <strong className="fw-word fw-fragment" aria-label="易错片段">
            {fragment ? (
              <>
                {'·'.repeat(fragment.start)}
                <mark>{fragment.text}</mark>
                {'·'.repeat(Math.max(0, item.word.length - fragment.end))}
              </>
            ) : '·'.repeat(item.word.length)}
          </strong>
        )}
        <span className="fw-meaning-inline">{hideAll ? '拼写、拆分、释义和历史已隐藏' : showFragment ? (fragment ? '只显示易错片段，其余遮住' : '没有可靠拆法：只保留差异提示') : item.meaning}</span>
        <button type="button" className="dlab-btn subtle fw-copy" onClick={copyWord} disabled={copyDisabled} title={copyDisabled ? '先显示拼写' : '复制正确拼写'}>
          复制拼写
        </button>
      </div>

      <div className="fw-controls">
        <button type="button" className="dlab-btn subtle" onClick={togglePlay} aria-label={playing ? '停止跟写播放' : '播放原音'}>
          {playing ? '■ 停止' : '▶ 原音'}
        </button>
        <button type="button" className="dlab-btn subtle" aria-pressed={loopOn} onClick={toggleLoop} title="循环播放，打字不打断节奏">
          ↻ 循环 {loopOn ? '∞ 开' : '关'}
        </button>
        <label className="fw-field">
          <span>间隔</span>
          <select
            aria-label="循环间隔"
            value={customInterval ? 'custom' : String(intervalSec)}
            onChange={event => {
              if (event.target.value === 'custom') {
                setCustomInterval(true)
              } else {
                setCustomInterval(false)
                changeInterval(event.target.value)
              }
            }}
          >
            {[...new Set([...INTERVAL_PRESETS, ...(INTERVAL_PRESETS.includes(intervalSec) ? [] : [intervalSec])])].sort((a, b) => a - b).map(sec => (
              <option key={sec} value={String(sec)}>{sec} 秒</option>
            ))}
            <option value="custom">自定义</option>
          </select>
        </label>
        {customInterval && (
          <label className="fw-field">
            <span className="dlab-sr">自定义间隔（秒）</span>
            <input
              type="number"
              aria-label="自定义间隔秒数"
              min="0.1"
              max="60"
              step="0.1"
              value={intervalSec}
              onChange={event => changeInterval(event.target.value)}
              style={{ width: '4.6rem' }}
            />
          </label>
        )}
        <label className="fw-field">
          <span>口音</span>
          <select aria-label="跟写口音" value={accent} onChange={event => setAccent(event.target.value)}>
            {ACCENTS.map(acc => (
              <option key={acc.lang} value={acc.lang} disabled={!accentAvailable(acc.lang) && acc.lang !== accent}>
                {acc.label}{!accentAvailable(acc.lang) ? ' · 缺失' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="fw-field">
          <span>语速</span>
          <select aria-label="跟写语速" value={String(rate)} onChange={event => setRate(Number(event.target.value))}>
            {[...new Set([0.75, 0.85, 1, 1.25, Number(rate)])].sort((a, b) => a - b).map(value => (
              <option key={value} value={String(value)}>{value.toFixed(2)}×</option>
            ))}
          </select>
        </label>
        {!stagesOn && (
          <button type="button" className="dlab-btn subtle" aria-pressed={masked} onClick={() => setMasked(m => !m)}>
            {masked ? '显示提示' : '遮住拼写'}
          </button>
        )}
        <button type="button" className="dlab-btn subtle" aria-pressed={stagesOn} onClick={toggleStages} title="看词跟写 → 只看易错片段 → 遮词听写，每步都有声音">
          三阶段听写
        </button>
      </div>

      {showFull && (
        <div className="fw-hint">
          <span className="fw-parts">{partsText}</span>
          {item.note && <span className="fw-note"> · {item.note}</span>}
        </div>
      )}
      {showFragment && (
        <div className="fw-hint">
          <span className="fw-parts">
            {fragment ? <>只看易错片段：<mark>{fragment.text}</mark></> : '找不到可靠拆法：只保留差异提示，直接尝试遮词听写。'}
          </span>
        </div>
      )}
      {showFull && historyList.length > 0 && (
        <div className="fw-history">
          历史错拼：{historyList.map((entryWrong, i) => (
            <span key={i} className="fw-history-item">{entryWrong.text}<small>（第 {entryWrong.roundNo} 轮）</small>{i < historyList.length - 1 ? '；' : ''}</span>
          ))}
        </div>
      )}

      <div className="fw-input-wrap">
        <input
          ref={inputRef}
          className="dlab-input fw-input"
          aria-label="跟写输入"
          placeholder={inputPlaceholder}
          value={value}
          disabled={advancing}
          onChange={event => handleChange(event.target.value)}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={event => {
            composingRef.current = false
            handleChange(event.currentTarget.value, { evaluating: true })
          }}
          onPaste={event => {
            event.preventDefault()
            lab.notify('跟写不粘贴：直接拼写才会累计遍数。', 'info')
          }}
          onDrop={event => event.preventDefault()}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {advancing && <span className="fw-advancing">已写对，切到下一词…</span>}
      </div>
      {wrong && (
        <div className="fw-diff" role="status">
          {hideAll ? '还不对：再听一遍再试，已完成的阶段不会清零。' : `差异：${diffText(item.word, value)} 对照提示后再试，已完成的遍数不会清零。`}
        </div>
      )}

      <div className="fw-progress">
        <span className="fw-cap">跟写</span>
        {stagesOn ? (
          <div className="fw-stages" role="group" aria-label="跟写三阶段">
            {['看词', '易错片段', '遮词'].map((label, i) => (
              <span
                key={label}
                className="fw-stage"
                data-state={i < stage ? 'done' : i === stage ? 'now' : 'todo'}
                aria-current={i === stage ? 'step' : undefined}
              >
                {i + 1} {label}
              </span>
            ))}
          </div>
        ) : (
          <div className="fw-reps" role="group" aria-label="每词跟写遍数">
            {REP_OPTIONS.map(option => (
              <button
                key={String(option)}
                type="button"
                aria-pressed={repsTarget === option}
                onClick={() => changeReps(option)}
              >
                {option === INF ? '∞' : option}
              </button>
            ))}
          </div>
        )}
        <span className="fw-dots" aria-hidden="true">{stagesOn ? ['看词', '易错片段', '遮词'].map((_, i) => (i < stage ? '●' : '○')).join(' ') : dots}</span>
        <span className="fw-count" aria-live="polite">{stagesOn ? `${stage} / 3` : `${done} / ${repsLabel}`}</span>
        <span className="fw-scope">词 {scopeIndex + 1} / {scope.length}</span>
        <button type="button" className="dlab-btn subtle fw-next" onClick={() => finishWord('next')} disabled={advancing}>
          下一词 →
        </button>
      </div>

      <div className="fw-log">
        <span className="fw-cap">刚才三次</span>
        {attempts.length === 0 ? (
          <span className="fw-log-empty">写对会记到这里；错误保留原地修改。</span>
        ) : (
          attempts.slice(-3).map((attempt, i) => (
            <span key={`${attempt.text}-${i}-${attempts.length}`} className="fw-attempt" data-ok={attempt.ok}>
              {suffixText(attempt.text)} <b>{attempt.ok ? '✓' : '×'}</b>
            </span>
          ))
        )}
        <small>只记跟写，不计入盲听成绩</small>
      </div>

      <div className="fw-bottom">
        <div className="fw-classify" role="group" aria-label="错因标记（不改变首答）">
          <span className="fw-cap">错因</span>
          {visibleCauses.map(cause => (
            <button
              key={cause}
              type="button"
              className="fw-cause"
              aria-pressed={item.cause === cause}
              onClick={() => lab.setCause(item.wordId, cause)}
            >
              {cause}{item.cause === cause ? ' ✓' : ''}
            </button>
          ))}
          {!moreCauses && (
            <button type="button" className="fw-cause fw-more" onClick={() => setMoreCauses(true)}>更多…</button>
          )}
          {item.audioSuspect && (
            <button type="button" className="fw-cause" onClick={() => lab.undoAudioReport(item.wordId)}>撤销音频报告</button>
          )}
        </div>
        <label className="fw-field fw-plan">
          <span className="dlab-sr">该词后续安排</span>
          <select
            aria-label="该词后续安排"
            value={item.nextPlan?.action || ''}
            onChange={event => lab.setNextPlan(item.wordId, event.target.value || null, item.nextPlan?.date)}
          >
            <option value="">后续：按默认调度</option>
            <option value="today">现在再练</option>
            <option value="tomorrow">明天盲写</option>
            <option value="plus3">三天后</option>
            <option value="pause">暂停</option>
            <option value="remove">移出并撤销</option>
          </select>
        </label>
        <button type="button" className="dlab-btn ghost fw-exit" onClick={onExit}>退出跟写</button>
      </div>
    </div>
  )
}

