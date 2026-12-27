import { useEffect, useRef, useState } from 'react'
import { ACCENTS, accentLabel, diffText, isCorrectAnswer, wordBudgetMs } from './core.js'
import { PAIRS, SENTENCES } from './data.js'
import { confusionCounts, discoverConfusablePairs } from './uiHelpers.js'

// ── 句子填空 ────────────────────────────────────────────────────────────────

function sentenceBudgetMs(sentence, settings) {
  const sum = sentence.blanks.reduce((total, blank) => total + wordBudgetMs(blank, settings), 0)
  return Math.round(Math.min(22000, Math.max(6000, sum * 0.75 + 2000)))
}

function filledSentence(sentence) {
  const lower = sentence.text.toLowerCase()
  const nodes = []
  let cursor = 0
  sentence.blanks.forEach((blank, i) => {
    const at = lower.indexOf(blank.toLowerCase(), cursor)
    if (at === -1) return
    if (at > cursor) nodes.push({ type: 'text', value: sentence.text.slice(cursor, at) })
    nodes.push({ type: 'blank', index: i, answer: blank })
    cursor = at + blank.length
  })
  if (cursor < sentence.text.length) nodes.push({ type: 'text', value: sentence.text.slice(cursor) })
  return nodes
}

function SentenceCard({ lab, sentence, index }) {
  const settings = lab.settings
  const [phase, setPhase] = useState('idle') // idle | slow | playing | answering | done
  const [inputs, setInputs] = useState(() => sentence.blanks.map(() => ''))
  const [usedSlow, setUsedSlow] = useState(false)
  const [overtime, setOvertime] = useState(false)
  const [deadline, setDeadline] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [result, setResult] = useState(null)
  const [audioNote, setAudioNote] = useState('')
  const [budgetMs, setBudgetMs] = useState(0)
  const tokenRef = useRef(0)
  const budgetRef = useRef(0)

  const answering = phase === 'answering'
  const remaining = Math.max(0, deadline - now)

  useEffect(() => {
    if (!answering) return undefined
    const id = setInterval(() => {
      const at = Date.now()
      setNow(at)
      if (at >= deadline) setOvertime(true)
    }, 100)
    return () => clearInterval(id)
  }, [answering, deadline])

  useEffect(() => () => {
    // Token-aware: only stops audio if this card is still the current speaker.
    lab.stopAudioToken?.(tokenRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const playing = phase === 'slow' || phase === 'playing'

  const stop = () => {
    tokenRef.current += 1
    lab.stopAudio()
  }

  const playSlow = () => {
    if (playing || phase === 'done') stop()
    setAudioNote('')
    setUsedSlow(true)
    setPhase('slow')
    const token = lab.playOne(sentence.text, {
      word: sentence.text,
      accent: 'en-GB',
      rate: 0.62,
      onEnd: () => {
        if (tokenRef.current === token) setPhase(prev => (prev === 'slow' ? 'idle' : prev))
      },
      onError: reason => {
        if (tokenRef.current !== token) return
        setPhase('idle')
        setAudioNote(reason === 'missing-voice' ? '未找到英音本地声线，无法慢速定位。' : '本地朗读出错，请重试。')
      },
    })
    tokenRef.current = token
  }

  const startOriginal = () => {
    if (result) return
    stop()
    const budget = sentenceBudgetMs(sentence, settings)
    budgetRef.current = budget
    setBudgetMs(budget)
    setOvertime(false)
    setAudioNote('')
    setInputs(sentence.blanks.map(() => ''))
    setPhase('playing')
    const token = lab.playOne(sentence.text, {
      word: sentence.text,
      accent: 'en-GB',
      rate: 1,
      onEnd: () => {
        if (tokenRef.current !== token) return
        const at = Date.now()
        setDeadline(at + budget)
        setNow(at)
        setPhase('answering')
      },
      onError: reason => {
        if (tokenRef.current !== token) return
        setPhase('idle')
        setAudioNote(reason === 'missing-voice' ? '未找到英音本地声线，无法播放原速题目。' : '本地朗读出错，请重试。')
      },
    })
    tokenRef.current = token
  }

  const submit = () => {
    if (!(phase === 'answering')) return
    const perBlank = sentence.blanks.map((blank, i) => {
      const typed = inputs[i] || ''
      return { blank, typed, correct: isCorrectAnswer(blank, typed) }
    })
    const correct = perBlank.filter(entry => entry.correct).length
    const elapsed = Math.max(0, budgetMs - remaining)
    const timed = !usedSlow && !overtime
    setResult({ correct, total: perBlank.length, perBlank, timed, elapsed, overtime, usedSlow })
    setPhase('done')
    lab.addContextTest({
      kind: 'sentence',
      id: sentence.id,
      correct,
      total: perBlank.length,
      timed,
      synthetic: !!sentence.synthetic,
      slowUsed: usedSlow,
      overtime,
      minutes: Number((elapsed / 60000).toFixed(3)),
    })
    lab.notify(`句子填空：${correct}/${perBlank.length}${timed ? ' · 计入原速限时记录' : ' · 本次不计入原速限时'}`, correct === perBlank.length ? 'success' : 'info')
  }

  const reset = () => {
    stop()
    setInputs(sentence.blanks.map(() => ''))
    setResult(null)
    setOvertime(false)
    setUsedSlow(false)
    setAudioNote('')
    setPhase('idle')
  }

  if (sentence.audioGap) {
    return (
      <article className="ctx-card ctx-gap" aria-label="句音缺口示例">
        <header className="ctx-head">
          <span className="ctx-index">0{index + 1}</span>
          <span className="ctx-badge warn">句音缺口</span>
          <span className="ctx-badge">未绑定合法录音</span>
        </header>
        <p className="ctx-gap-text">{sentence.note}</p>
        <p className="ctx-note">没有合法句音时，不用 TTS 冒充真题原音；也不生成假原文。导入你有权使用的句音与原文后再练。</p>
      </article>
    )
  }

  const nodes = filledSentence(sentence)

  return (
    <article className="ctx-card" aria-label={`句子填空 ${index + 1}`}>
      <header className="ctx-head">
        <span className="ctx-index">0{index + 1}</span>
        <span className="ctx-badge synthetic">训练模拟句 · 系统合成音</span>
        {sentence.tags.map(tag => <span key={tag} className="ctx-badge">{tag}</span>)}
        <span className="ctx-source">synthetic · 非真题原音</span>
      </header>

      <p className="ctx-sentence">
        {nodes.map((node, i) => {
          if (node.type === 'text') return <span key={i}>{node.value}</span>
          const value = inputs[node.index] ?? ''
          const done = phase === 'done' && result
          const blankResult = done ? result.perBlank[node.index] : null
          return (
            <input
              key={`blank-${node.index}-${i}`}
              className="ctx-blank"
              aria-label={`第 ${node.index + 1} 空`}
              value={value}
              disabled={phase !== 'answering'}
              data-result={blankResult ? (blankResult.correct ? 'good' : 'bad') : undefined}
              style={{ width: `${Math.max(6, Math.min(22, node.answer.length + 2))}ch` }}
              onChange={event => {
                const next = [...inputs]
                next[node.index] = event.target.value
                setInputs(next)
              }}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={phase === 'answering' ? '…' : '待填'}
            />
          )
        })}
      </p>

      <div className="ctx-controls">
        <button type="button" className="dlab-btn subtle" onClick={playSlow} disabled={phase === 'done' || phase === 'playing'}>
          {phase === 'slow' ? '慢速定位中…' : '慢速定位 0.62×'}
        </button>
        {phase === 'done' || phase === 'answering' ? (
          <button type="button" className="dlab-btn subtle" onClick={reset}>重做</button>
        ) : (
          <button type="button" className="dlab-btn primary" onClick={startOriginal} disabled={phase === 'slow' || phase === 'playing'}>
            {phase === 'playing' ? '播放中…' : phase === 'idle' ? '▶ 原速 1.0× 听写' : '▶ 原速 1.0× 听写'}
          </button>
        )}
        {phase === 'answering' && (
          <>
            <button type="button" className="dlab-btn primary" onClick={submit}>交卷</button>
            <span className="ctx-clock" data-low={remaining <= 2000}>
              {overtime ? '已超时 · 可继续作答（不计原速限时）' : `剩余 ${(remaining / 1000).toFixed(1)}s`}
            </span>
          </>
        )}
        {phase === 'slow' && <span className="ctx-clock">慢速定位只帮你听清位置，之后仍按原速完成填空</span>}
        {phase === 'playing' && <span className="ctx-clock">原速播放中；播完才开始计时</span>}
        {phase === 'idle' && budgetMs === 0 && <span className="ctx-clock">先「慢速定位」听一遍，再原速填空；也可直接原速</span>}
      </div>
      {audioNote && <p className="ctx-warning" role="alert">{audioNote}</p>}

      {phase === 'done' && result && (
        <div className="ctx-result" role="status">
          <div className="ctx-result-head">
            <strong>{result.correct} / {result.total}</strong>
            <span className={`ctx-badge ${result.timed ? 'good' : 'warn'}`}>
              {result.timed ? '计入原速限时首答' : result.usedSlow ? '用过慢速定位 · 不计原速限时' : '超时 · 不计原速限时'}
            </span>
            <span className="ctx-time">用时 {(result.elapsed / 1000).toFixed(1)}s / 预算 {(budgetMs / 1000).toFixed(1)}s</span>
          </div>
          <ul className="ctx-answers">
            {result.perBlank.map((entry, i) => (
              <li key={i} data-ok={entry.correct}>
                <span className="ctx-answer-label">第 {i + 1} 空</span>
                {entry.correct ? (
                  <strong>{entry.blank}</strong>
                ) : (
                  <>
                    <s>{entry.typed || '（空）'}</s>
                    <span aria-hidden="true"> → </span>
                    <strong>{entry.blank}</strong>
                    <small className="ctx-diff">{diffText(entry.blank, entry.typed)}</small>
                  </>
                )}
              </li>
            ))}
          </ul>
          {result.perBlank.length >= 2 && result.perBlank[0].correct === false && result.perBlank[1].correct === false && (
            <p className="ctx-hint">连续两空：写上空一可能让你漏掉空二 → 推荐做「连续填空训练」。这里不需要反复抄写整句。</p>
          )}
          <p className="ctx-note"><b>可观察的语音现象：</b>{sentence.note}</p>
          <details className="ctx-original">
            <summary>查看原句文本</summary>
            <p>{sentence.text}</p>
          </details>
        </div>
      )}
    </article>
  )
}

export function SentencePanel({ lab }) {
  return (
    <section className="ctx" aria-label="句子填空">
      <div className="ctx-intro">
        <div>
          <p className="ctx-eyebrow">SENTENCE CLOZE</p>
          <h2>句子填空 · 把单词迁移到真实听力</h2>
          <p className="dlab-lead">
            当单词盲写稳定、却在原句或连续听力里漏掉，就来这里练。每题只标一个真实语音难点；先慢速定位，再原速完成填空。
            慢速练习不计入原速限时首答成绩；错因由你确认或标为待判，不把写错答案事后硬解释成某个语音现象。
          </p>
        </div>
        <aside className="ctx-recommend" aria-label="今日推荐">
          <span className="ctx-cap">推荐 · 本地规则示例</span>
          <p>你能听懂单词，常漏弱读后的句尾。试做 3 个含功能词弱读的原速句子，约 4 分钟。</p>
          <small>按题目标签与近期记录在本地排序，不发送原始错词或个人笔记。</small>
        </aside>
      </div>
      <div className="ctx-list">
        {SENTENCES.map((sentence, i) => (
          <SentenceCard key={sentence.id} lab={lab} sentence={sentence} index={i} />
        ))}
      </div>
      <p className="dlab-fineprint">
        句音优先使用离线神经语音包里的合成句音（synthetic，与单词听写同一套声线），缺失时回退系统本地合成音；只作训练模拟句，不代表拥有真题或词典录音的分发权。
        本题库没有可用的合法真题句音，因此不冒充真题原音；没有句音的位置明确标为「句音缺口」。
      </p>
    </section>
  )
}

// ── 相近词与细微辨音 ────────────────────────────────────────────────────────

function PairCard({ lab, pair, evidence }) {
  const counts = lab.accentCounts || {}
  const availableAccents = ACCENTS.filter(acc => counts[acc.lang] > 0)
  const [accent, setAccent] = useState(availableAccents[0]?.lang || 'en-GB')
  const [target, setTarget] = useState(() => (Math.random() < 0.5 ? pair.a : pair.b))
  const [step, setStep] = useState('listen1') // listen1 | heard1 | retest | heard2 | finished
  const [choice1, setChoice1] = useState(null)
  const [choice2, setChoice2] = useState(null)
  const [clue, setClue] = useState('')
  const [note, setNote] = useState('')
  const [playing, setPlaying] = useState('')
  const tokenRef = useRef(0)
  const lastTokenRef = useRef(0)
  const loggedRef = useRef(false)

  const reset = (nextTarget) => {
    tokenRef.current += 1
    lab.stopAudio()
    setTarget(nextTarget ?? (Math.random() < 0.5 ? pair.a : pair.b))
    setStep('listen1')
    setChoice1(null)
    setChoice2(null)
    setClue('')
    setNote('')
    setPlaying('')
    loggedRef.current = false
  }

  useEffect(() => () => {
    lab.stopAudioToken?.(lastTokenRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const speakWord = (word, label, { offset = 0, rate = 0.95 } = {}) => {
    if (playing === label) {
      tokenRef.current += 1
      lab.stopAudio()
      setPlaying('')
      return
    }
    setNote('')
    setPlaying(label)
    const token = lab.playOne(word, {
      accent,
      offset,
      rate,
      onEnd: () => {
        if (tokenRef.current === token) setPlaying('')
      },
      onError: reason => {
        if (tokenRef.current !== token) return
        setPlaying('')
        setNote(reason === 'missing-voice' ? `未找到「${accentLabel(accent)}」声线，换一个口音或先安装声线。` : '本地朗读出错，请重试。')
      },
    })
    tokenRef.current = token
    lastTokenRef.current = token
  }

  const chooseFirst = choice => {
    if (step !== 'listen1' || !choice) return
    setChoice1(choice)
    setStep('heard1')
  }

  const chooseRetest = choice => {
    if (step !== 'retest' || !choice) return
    setChoice2(choice)
    setStep('heard2')
    if (!loggedRef.current) {
      loggedRef.current = true
      const correct1 = choice1 === target
      lab.addPairLog({ pairId: pair.id, word: target, accent, correct1, correct2: choice === target })
    }
  }

  const finishPair = () => setStep('finished')

  const retestOffset = step === 'retest' || step === 'heard2' || step === 'finished' ? 1 : 0
  const correct1 = choice1 === target
  const correct2 = choice2 === target
  const bothWrong = step !== 'listen1' && choice1 && choice2 && !correct1 && !correct2

  return (
    <article className="pair-card" aria-label={`相近词 ${pair.a} 与 ${pair.b}`}>
      <header className="pair-head">
        <div className="pair-words">
          <strong>{pair.a}</strong>
          <span className="pair-vs">/</span>
          <strong>{pair.b}</strong>
        </div>
        <div className="pair-badges">
          <span className={`ctx-badge ${evidence > 0 ? 'good' : ''}`}>
            {evidence > 0 ? `依据 ${evidence} 次独立混淆建议` : '示例词对 · 尚无你的独立混淆记录'}
          </span>
          <span className="ctx-badge warn">候选 · 合成音示例，待真人音源核验</span>
        </div>
      </header>

      <div className="pair-ipa">
        <span>{pair.a} <code>{pair.ipaA}</code></span>
        <span>{pair.b} <code>{pair.ipaB}</code></span>
        <small>词典 IPA 只是线索，不是音频审计；具体录音与说话人决定听到什么。</small>
      </div>

      <div className="pair-meta">
        <label className="fw-field">
          <span>口音</span>
          <select aria-label="辨音口音" value={accent} onChange={event => setAccent(event.target.value)}>
            {ACCENTS.map(acc => (
              <option key={acc.lang} value={acc.lang} disabled={!counts[acc.lang]}>{acc.label}{counts[acc.lang] ? '' : ' · 缺失'}</option>
            ))}
          </select>
        </label>
        <span className="pair-step-dot" data-on={step === 'listen1' || step === 'heard1'}>① 盲听选词</span>
        <span className="pair-step-dot" data-on={step === 'retest' || step === 'heard2' || step === 'finished'}>② 换人复测</span>
        <span className="pair-step-dot" data-on={step === 'finished'}>③ 记录线索</span>
      </div>

      {(step === 'listen1' || step === 'heard1') && (
        <div className="pair-stage">
          <p className="pair-instruction">
            {step === 'listen1' ? `只听一个词（可能是 ${pair.a} 或 ${pair.b}），别先看答案。` : `你选了 ${choice1}。${correct1 ? '听对了。' : `这次听到的是 ${target}。`}`}
          </p>
          <div className="pair-actions">
            <button type="button" className="dlab-btn primary" onClick={() => speakWord(target, 'first')} disabled={!availableAccents.length}>
              {playing === 'first' ? '■ 停止' : '▶ 播放（只听选词）'}
            </button>
            {step === 'listen1' && (
              <>
                <button type="button" className="dlab-btn subtle" onClick={() => chooseFirst(pair.a)}>{pair.a}</button>
                <button type="button" className="dlab-btn subtle" onClick={() => chooseFirst(pair.b)}>{pair.b}</button>
              </>
            )}
          </div>
          {step === 'heard1' && (
            <div className="pair-compare">
              <button type="button" className="dlab-btn subtle" onClick={() => speakWord(pair.a, 'cmp-a')}>{playing === 'cmp-a' ? '■ 停止' : `▶ 听 ${pair.a}`}</button>
              <button type="button" className="dlab-btn subtle" onClick={() => speakWord(pair.b, 'cmp-b')}>{playing === 'cmp-b' ? '■ 停止' : `▶ 听 ${pair.b}`}</button>
              <button type="button" className="dlab-btn primary" onClick={() => { setStep('retest'); setNote('') }}>换一位说话人再测 →</button>
            </div>
          )}
        </div>
      )}

      {(step === 'retest' || step === 'heard2') && (
        <div className="pair-stage">
          <p className="pair-instruction">
            {step === 'retest' ? '同一位说话人换人重读同一个词（只变说话人，不换词）。' : `你选了 ${choice2}。${correct2 ? '第二次也听对了。' : `第二次听到的仍是 ${target}。`}`}
          </p>
          <div className="pair-actions">
            <button type="button" className="dlab-btn primary" onClick={() => speakWord(target, 'second', { offset: retestOffset })} disabled={!availableAccents.length}>
              {playing === 'second' ? '■ 停止' : '▶ 换人读（同一个词）'}
            </button>
            {step === 'retest' && (
              <>
                <button type="button" className="dlab-btn subtle" onClick={() => chooseRetest(pair.a)}>{pair.a}</button>
                <button type="button" className="dlab-btn subtle" onClick={() => chooseRetest(pair.b)}>{pair.b}</button>
              </>
            )}
            {step === 'heard2' && (
              <button type="button" className="dlab-btn primary" onClick={finishPair}>看结果 →</button>
            )}
          </div>
          {step === 'retest' && <p className="pair-fineprint">若当前口音只安装了一位说话人，换人复测会沿用同一声线并明确提示。</p>}
        </div>
      )}

      {step === 'finished' && (
        <div className="pair-stage pair-result" role="status">
          <p>
            第一次：<b>{correct1 ? '✓ 正确' : `✗ 听成 ${choice1}`}</b>
            <span> · </span>
            换人复测：<b>{correct2 ? '✓ 正确' : `✗ 听成 ${choice2}`}</b>
          </p>
          {bothWrong ? (
            <p className="pair-verdict warn">换声后仍混淆：当前合成录音下可能无法可靠区分，建议改用短句语境，或跳过该对（不会把疑似坏录音当成你的缺点）。</p>
          ) : correct1 && correct2 ? (
            <p className="pair-verdict good">两次盲听都辨认正确，可以回到原句里验证迁移。</p>
          ) : (
            <p className="pair-verdict">有一次未辨认正确：先记下你实际依赖的线索，再换一个口音或句子复测。</p>
          )}
          <label className="pair-clue">
            <span>写下你的分辨线索（可选，只保存在本机）</span>
            <input
              value={clue}
              onChange={event => setClue(event.target.value)}
              placeholder={`例如：${pair.note.slice(0, 26)}…`}
              aria-label="分辨线索"
            />
          </label>
          <div className="pair-actions">
            <button type="button" className="dlab-btn primary" onClick={() => reset()}>再练一组（重新随机词）</button>
            <button type="button" className="dlab-btn subtle" onClick={() => lab.notify('已跳过该词对；它不会自动进入正式复习。', 'info')}>略过这一对</button>
          </div>
        </div>
      )}

      {note && <p className="ctx-warning" role="alert">{note}</p>}
      <p className="pair-note"><b>怎么听：</b>{pair.note}</p>
    </article>
  )
}

export function PairPanel({ lab }) {
  const counts = confusionCounts(lab.state)
  const pairLog = lab.state.pairLog || []
  const staticIds = new Set(PAIRS.map(pair => pair.id))
  const discovered = discoverConfusablePairs(lab.state).filter(pair => !staticIds.has(pair.id))
  return (
    <section className="pairs" aria-label="相近词与细微辨音">
      <div className="ctx-intro">
        <div>
          <p className="ctx-eyebrow">MINIMAL PAIRS</p>
          <h2>相近词与细微辨音</h2>
          <p className="dlab-lead">
            区分正字法相似和录音中真正可区分。只有你真实答错成另一个词，并且有可比音源，才建议成对练习；
            单次偶错先留作普通错题。录音由系统合成音分别生成两个词，绝不把同一段音频剪成两个标签让你猜。
          </p>
        </div>
        <aside className="ctx-recommend">
          <span className="ctx-cap">质量门槛</span>
          <p>音源核验没完成前，这些词对只作示例练习；通过审核前不会自动塞进正式复习。</p>
          <small>已记录 {pairLog.length} 次辨音练习；未完成人工盲听验收前不改默认声音。</small>
        </aside>
      </div>
      {discovered.length > 0 && (
        <div className="pair-auto" aria-label="根据你的错题自动发现">
          <h3 className="pair-auto-title">根据你的错题自动发现 <small>{discovered.length} 对</small></h3>
          <p className="dlab-lead">来自你真实写错的词：把听成另一个词的对子（权重更高）和拼写只差一两个字母、且都曾拼错的词放在一起。只作练习建议，不改变正式复习计划。</p>
          <div className="pair-list">
            {discovered.map(pair => <PairCard key={pair.id} lab={lab} pair={pair} evidence={pair.evidence} />)}
          </div>
        </div>
      )}
      <div className="pair-list">
        {PAIRS.map(pair => {
          const n = (counts[pair.a]?.[pair.b] || 0) + (counts[pair.b]?.[pair.a] || 0)
          return <PairCard key={pair.id} lab={lab} pair={pair} evidence={n} />
        })}
      </div>
      <p className="dlab-fineprint">
        使用提示：对真正同音或依当前录音无法区分的词，系统不会承诺孤立辨音，而会建议改用短语/句子语境或跳过。
        合成小样只用于建立听觉注意，不代表真人录音或词典发音；要入正式词对，需要先通过盲听质量门槛。
      </p>
    </section>
  )
}
