import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ACCENTS, accentLabel, aiCopyText, classifyRound, consecutiveFailures, estimateText, nextAccent, toPairTSV, toPlainList,
} from './core.js'
import { WORD_BY_ID } from './data.js'
import { buildMixedSelection, shrinkPreview } from './store.js'
import FollowWritePanel from './FollowWritePanel.jsx'
import MnemonicPanel from './MnemonicPanel.jsx'
import { copyText, diagnoseWithState, itemTag, pad2, pastWrongs } from './uiHelpers.js'

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'wrong', label: '错词' },
  { id: 'slow', label: '慢答' },
  { id: 'audio', label: '音频待核' },
]

function partnerOf(item) {
  return (WORD_BY_ID[item.wordId]?.confusable || []).map(id => WORD_BY_ID[id]?.word).filter(Boolean)[0]
}

export default function SettlementView({ lab, onTab }) {
  const round = lab.activeRound
  const settings = lab.settings
  const stats = useMemo(() => classifyRound(round, settings), [round, settings])
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState(() => new Set())
  const [expandedWord, setExpandedWord] = useState(null)
  const [mnemonicWord, setMnemonicWord] = useState(null)
  const [followScope, setFollowScope] = useState([])
  const [, setFollowDone] = useState({ count: 0 })
  const [followBanner, setFollowBanner] = useState(null)
  const [modal, setModal] = useState(null)
  const [nextMode, setNextMode] = useState(() => (lab.settings.nextStrategy === 'mixed' ? 'mixed' : 'shrink'))
  const [newCount, setNewCount] = useState(() => Number(lab.settings.mixedNew) || 0)
  const [knownCount, setKnownCount] = useState(() => Number(lab.settings.mixedKnown) || 0)
  const [listenRate, setListenRate] = useState(1)
  const [listenPasses, setListenPasses] = useState(1)
  const [listenShuffle, setListenShuffle] = useState(false)
  const listenShuffleRef = useRef(false)
  listenShuffleRef.current = listenShuffle
  const [player, setPlayer] = useState({ active: false, wordId: null, paused: false })
  const [flashId, setFlashId] = useState(null)

  const rowRefs = useRef({})
  const flashTimer = useRef(null)
  const playerRef = useRef({ seq: 0, timer: null, active: false, paused: false, list: [], index: 0, passes: 1, rate: 1 })
  const listenRateRef = useRef(listenRate)
  const listenPassesRef = useRef(listenPasses)
  listenRateRef.current = listenRate
  listenPassesRef.current = listenPasses

  const allItems = round.items.filter(item => item.resolved)
  const wrongItems = allItems.filter(item => !item.firstCorrect)
  const slowSet = new Set(stats.slowIds)
  const slowItems = allItems.filter(item => slowSet.has(item.wordId))
  const audioItems = allItems.filter(item => item.audioSuspect || item.cause === 'audio')
  const filteredRows = filter === 'all' ? allItems : filter === 'wrong' ? wrongItems : filter === 'slow' ? slowItems : audioItems
  const rowSignature = filteredRows.map(item => item.wordId).join('|')
  const defaultScopeIds = stats.defaultScopeIds.filter(id => allItems.some(item => item.wordId === id))
  const selectedOrdered = allItems.filter(item => selected.has(item.wordId)).map(item => item.wordId)
  const activeScopeIds = selectedOrdered.length ? selectedOrdered : defaultScopeIds
  const copyItems = selectedOrdered.length
    ? allItems.filter(item => selected.has(item.wordId))
    : defaultScopeIds.length
      ? allItems.filter(item => defaultScopeIds.includes(item.wordId))
      : allItems

  const queueForFilter = () => {
    if (filter === 'all') return wrongItems.length ? wrongItems : allItems
    return filteredRows
  }
  const queueLabel = filter === 'all'
    ? (wrongItems.length ? '连听错词' : '连听全部')
    : filter === 'wrong' ? '连听错词' : filter === 'slow' ? '连听慢答' : '连听音频待核'

  // ── follow-write (inline strengthen) ────────────────────────────────────
  function exitFollow() {
    const count = followDoneRef.current
    setExpandedWord(null)
    if (count > 0 && followScope.length) setFollowBanner({ count, scopeIds: [...followScope], complete: false })
    else setFollowBanner(null)
  }
  const followDoneRef = useRef(0)

  // ── continuous settlement playback ──────────────────────────────────────
  function stopContinuous(silent = false) {
    const st = playerRef.current
    st.seq += 1
    if (st.timer) {
      clearTimeout(st.timer)
      st.timer = null
    }
    if (st.active) lab.stopAudio()
    st.active = false
    st.paused = false
    setPlayer({ active: false, wordId: null, paused: false })
    void silent
  }

  function playRowAt(index, pass) {
    const st = playerRef.current
    if (!st.active) return
    if (index >= st.list.length) {
      st.active = false
      setPlayer({ active: false, wordId: null, paused: false })
      lab.notify('连听结束。', 'info')
      return
    }
    st.index = index
    const item = st.list[index]
    setPlayer(prev => ({ ...prev, active: true, paused: false, wordId: item.wordId }))
    const seq = st.seq + 1
    st.seq = seq
    const accent = item.accent || round.accent || settings.accent
    lab.playOne(item.word, {
      accent,
      offset: item.voiceOffset || 0,
      rate: st.rate,
      onEnd: () => {
        if (seq !== playerRef.current.seq || !playerRef.current.active || playerRef.current.paused) return
        if (pass + 1 < st.passes) {
          st.timer = setTimeout(() => {
            if (seq === playerRef.current.seq && playerRef.current.active && !playerRef.current.paused) playRowAt(index, pass + 1)
          }, 420)
        } else {
          st.timer = setTimeout(() => {
            if (seq === playerRef.current.seq && playerRef.current.active && !playerRef.current.paused) playRowAt(index + 1, 0)
          }, 680)
        }
      },
      onError: reason => {
        if (seq !== playerRef.current.seq) return
        lab.notify(reason === 'missing-voice' ? '连听中断：该口音声线缺失，可换口音或换筛选。' : '连听中断：本地朗读出错。', 'warn')
        stopContinuous(true)
      },
    })
  }

  function startContinuous(queue = queueForFilter(), startIndex = 0) {
    const st = playerRef.current
    st.seq += 1
    if (st.timer) {
      clearTimeout(st.timer)
      st.timer = null
    }
    if (!queue.length) {
      lab.notify('当前筛选没有可连听的词。', 'info')
      return
    }
    if (listenShuffleRef.current) {
      const shuffled = [...queue]
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
      }
      st.list = shuffled
    } else {
      st.list = queue
    }
    st.active = true
    st.paused = false
    st.passes = Number(listenPassesRef.current) || 1
    st.rate = Number(listenRateRef.current) || 1
    st.index = startIndex
    if (expandedWord) exitFollow()
    playRowAt(startIndex, 0)
  }

  function toggleContinuous() {
    const st = playerRef.current
    if (!st.active) {
      startContinuous()
      return
    }
    if (st.paused) {
      st.paused = false
      setPlayer(prev => ({ ...prev, paused: false }))
      playRowAt(st.index, 0)
      return
    }
    st.paused = true
    st.seq += 1
    if (st.timer) {
      clearTimeout(st.timer)
      st.timer = null
    }
    lab.stopAudio()
    setPlayer(prev => ({ ...prev, paused: true }))
  }

  function stepContinuous(delta) {
    const st = playerRef.current
    if (!st.active) return
    st.paused = false
    const next = (st.index + delta + st.list.length) % st.list.length
    setPlayer(prev => ({ ...prev, paused: false, wordId: st.list[next].wordId }))
    if (st.timer) {
      clearTimeout(st.timer)
      st.timer = null
    }
    playRowAt(next, 0)
  }

  // Follow the current filter: changing it while listening restarts the queue.
  useEffect(() => {
    const st = playerRef.current
    if (!st.active) return
    if (st.paused) return
    const queue = filter === 'all' ? (wrongItems.length ? wrongItems : allItems) : filteredRows
    if (!queue.length) {
      stopContinuous(true)
      return
    }
    startContinuous(queue, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, rowSignature, listenShuffle])

  useEffect(() => () => {
    const st = playerRef.current
    st.seq += 1
    if (st.timer) clearTimeout(st.timer)
    if (flashTimer.current) clearTimeout(flashTimer.current)
  }, [])

  // Keep the newly expanded inline practice row visible without moving the list unnecessarily.
  useEffect(() => {
    if (!expandedWord) return
    const el = rowRefs.current[expandedWord]
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [expandedWord])

  // Esc closes the preview dialog.
  useEffect(() => {
    if (!modal) return undefined
    const onKey = event => {
      if (event.key === 'Escape') setModal(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal])

  // ── row-level playback ──────────────────────────────────────────────────
  function rowPlay(item, accent) {
    if (playerRef.current.active) stopContinuous(true)
    if (expandedWord && expandedWord !== item.wordId) {
      setExpandedWord(null)
    }
    const cfgAccent = accent || item.accent || round.accent || settings.accent
    rowAccentRef.current[item.wordId] = cfgAccent
    lab.playOne(item.word, { accent: cfgAccent, offset: accent ? 0 : (item.voiceOffset || 0), rate: settings.rate })
  }
  const rowAccentRef = useRef({})

  function rowPlayPair(item, accent) {
    const partner = partnerOf(item)
    if (!partner) return
    if (playerRef.current.active) stopContinuous(true)
    if (expandedWord && expandedWord !== item.wordId) setExpandedWord(null)
    const cfgAccent = accent || item.accent || round.accent || settings.accent
    lab.playOne(item.word, {
      accent: cfgAccent,
      offset: 0,
      rate: settings.rate,
      onEnd: () => {
        lab.playOne(partner, { accent: cfgAccent, offset: 0, rate: settings.rate })
      },
    })
  }

  function openFollowScope(scopeIds, startId) {
    if (!scopeIds.length) return
    if (playerRef.current.active) stopContinuous(true)
    // eslint-disable-next-line react-hooks/immutability
    followDoneRef.current = 0
    setFollowScope(scopeIds)
    setFollowDone({ count: 0 })
    setFollowBanner(null)
    setExpandedWord(startId || scopeIds[0])
  }

  function openFollowRow(item) {
    if (expandedWord === item.wordId) {
      exitFollow()
      return
    }
    const scope = selectedOrdered.length
      ? selectedOrdered
      : defaultScopeIds.includes(item.wordId)
        ? defaultScopeIds
        : [item.wordId]
    openFollowScope(scope, item.wordId)
  }

  function runDiagnosis(item, diag) {
    if (!diag) return
    if (diag.target === 'follow') {
      if (playerRef.current.active) stopContinuous(true)
      openFollowScope([item.wordId], item.wordId)
      return
    }
    if (diag.target === 'pairs') { onTab?.('pairs'); return }
    if (diag.target === 'sentence') { onTab?.('sentence'); return }
    if (diag.target === 'budget') {
      const base = Number(settings.base) || 10
      if (base <= 8) { lab.notify('下轮基准已是 8 秒或更低，保持当前限时。', 'info'); return }
      const delta = 8 - base
      lab.updateSettings({ base: 8, min: Math.max(2, Number(settings.min) + delta), max: Number(settings.max) + delta })
      lab.notify('已把下轮基准压到 8 秒（上下限同步平移），再测一次看是否稳定。', 'info')
      return
    }
    if (diag.target === 'remove') { lab.toggleRemoved(item.wordId); return }
  }

  function handlePrimary() {
    if (!activeScopeIds.length) {
      lab.endAndSave()
      return
    }
    openFollowScope(activeScopeIds, activeScopeIds[0])
  }

  function handleFollowAdvance(nextId, reason) {
    if (reason === 'done') {
      // eslint-disable-next-line react-hooks/immutability
      followDoneRef.current += 1
      setFollowDone({ count: followDoneRef.current })
    }
    if (nextId) {
      setExpandedWord(nextId)
      return
    }
    const count = followDoneRef.current
    setExpandedWord(null)
    setFollowBanner({ count, scopeIds: [...followScope], complete: reason === 'done' })
  }

  // ── copy ────────────────────────────────────────────────────────────────
  async function copyPlain() {
    if (!copyItems.length) return
    const ok = await copyText(toPlainList(copyItems.map(item => ({ word: item.word }))))
    lab.notify(ok ? `已复制纯词表 ${copyItems.length} 词（每行一个，已按当前顺序去重）。` : '复制失败：浏览器未授权剪贴板。', ok ? 'success' : 'warn')
  }
  async function copyPairs() {
    if (!copyItems.length) return
    const ok = await copyText(toPairTSV(copyItems.map(item => ({ word: item.word, firstAnswer: item.firstAnswer }))))
    lab.notify(ok ? `已复制错拼对照 ${copyItems.length} 行（制表符分列，可贴入表格）。` : '复制失败：浏览器未授权剪贴板。', ok ? 'success' : 'warn')
  }
  function openAiCopy() {
    if (!copyItems.length) return
    const text = aiCopyText(copyItems.map(item => ({
      word: item.word,
      firstAnswer: item.firstAnswer,
      cause: item.cause || (item.audioSuspect ? '音频可疑' : ''),
    })))
    setModal({ type: 'ai', text })
  }

  // ── retest helpers ──────────────────────────────────────────────────────
  const baseAccent = settings.accent
  const accentCounts = lab.accentCounts || {}
  const otherAccent = nextAccent(baseAccent, Object.keys(accentCounts).filter(accent => accentCounts[accent] > 0))
  const samePersonOk = (accentCounts[baseAccent] || 0) >= 2
  const anyVoice = Object.values(accentCounts).some(count => count > 0)
  const retestIds = selectedOrdered.length ? selectedOrdered : undefined
  const retestCount = selectedOrdered.length || defaultScopeIds.length || stats.resolved

  const shrink = useMemo(() => shrinkPreview(lab.state), [lab.state])
  const mixed = useMemo(
    () => buildMixedSelection(lab.state, { newCount, knownCount }),
    [lab.state, newCount, knownCount],
  )

  const remaining = stats.total - stats.resolved

  function jumpToFirstWrong() {
    const target = allItems.find(item => !item.firstCorrect)
    if (!target) return
    setFilter('all')
    const run = () => {
      const el = rowRefs.current[target.wordId]
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      setFlashId(target.wordId)
      if (flashTimer.current) clearTimeout(flashTimer.current)
      flashTimer.current = setTimeout(() => setFlashId(null), 1600)
    }
    requestAnimationFrame(() => requestAnimationFrame(run))
  }

  function submitModalCopy() {
    if (!modal) return
    copyText(modal.text).then(ok => {
      lab.notify(ok ? '已复制给 AI 的文本（只写剪贴板，未发起任何网络请求）。' : '复制失败：浏览器未授权剪贴板。', ok ? 'success' : 'warn')
      if (ok) setModal(null)
    })
  }

  const scoreHead = stats.partial ? '阶段结算' : `${stats.complete ? '完成' : '已练'}`

  return (
    <section className="settle" aria-label={`第 ${round.no} 轮结算`}>
      <header className="settle-head">
        <div className="settle-head-main">
          <p className="settle-eyebrow">
            第 {round.no} 轮 · {round.mode === 'test' ? '测试' : '练习'}
            {round.note ? ` · ${round.note}` : ''}
            {stats.partial ? ' · 先练到这里' : ''}
          </p>
          <h2 className="settle-title">
            第 {round.no} 轮{scoreHead}
            <span className="settle-score">{stats.resolved} <i>/</i> {stats.total}</span>
          </h2>
          <p className="settle-summary">
            首答正确 <b>{stats.firstCorrect}</b>
            <span> · </span>
            首答错误 <b>{stats.firstWrong}</b>
            <span> · </span>
            其中已订正 <b>{stats.corrected}</b>
            {stats.slow > 0 && <><span> · </span>慢答 <b>{stats.slow}</b></>}
            {stats.skipped > 0 && <><span> · </span>跳过 <b>{stats.skipped}</b></>}
            {stats.audioPending > 0 && <><span> · </span>音频待核 <b>{stats.audioPending}</b></>}
          </p>
          <p className="settle-sub">
            限时首次拼写正确率{' '}
            <b className="settle-rate">
              {stats.timed.total ? `${Math.round((stats.timed.correct / stats.timed.total) * 100)}%（${stats.timed.correct}/${stats.timed.total}）` : stats.timed.unlimited ? '不限时轮次不计' : '暂无有效题'}
            </b>
            {stats.timed.excluded > 0 && <span> · 已排除 {stats.timed.excluded} 题（未播放/中断/音频隔离）</span>}
            {stats.partial && <span> · 只统计已作答的 {stats.resolved} 题</span>}
          </p>
        </div>
        {stats.partial && (
          <div className="settle-partial">
            <span>当前未交的输入仍是草稿；剩余 {remaining} 个词还没练。</span>
            <button type="button" className="dlab-btn primary" onClick={() => lab.resumePartial()}>
              续练剩余 {remaining} 个
            </button>
          </div>
        )}
      </header>

      {followBanner && (
        <div className="settle-follow-banner" role="status">
          <span>
            已跟写 <b>{followBanner.count}</b> 词
            {followBanner.scopeIds.length > followBanner.count ? `（范围 ${followBanner.scopeIds.length} 词）` : ''}
            {' · '}现在盲听 {followBanner.scopeIds.length} 词，或混合复测、收工。跟写不计入盲听成绩。
          </span>
          <div className="settle-banner-actions">
            <button type="button" className="dlab-btn primary" onClick={() => lab.startRetestRound(followBanner.scopeIds)}>
              ▶ 现在盲听 {followBanner.scopeIds.length} 词
            </button>
            <button type="button" className="dlab-btn subtle" onClick={() => lab.startMixedRound({ newCount, knownCount })}>
              混合复测
            </button>
            <button type="button" className="dlab-btn ghost" onClick={() => lab.endAndSave()}>收工并保存</button>
            <button type="button" className="dlab-btn ghost" onClick={() => setFollowBanner(null)} aria-label="关闭跟写完成提示">×</button>
          </div>
        </div>
      )}

      <div className="settle-replay" aria-label="回听工具栏">
        <button
          type="button"
          className="dlab-btn primary settle-listen-main"
          onClick={() => (playerRef.current.active ? toggleContinuous() : startContinuous())}
        >
          {player.active && !player.paused ? '⏸ 暂停' : `▶ ${queueLabel}`}
        </button>
        {player.active && (
          <>
            <button type="button" className="dlab-btn subtle" onClick={() => stepContinuous(-1)} aria-label="上一个">⏮ 上一个</button>
            <button type="button" className="dlab-btn subtle" onClick={() => stepContinuous(1)} aria-label="下一个">⏭ 下一个</button>
          </>
        )}
        <label className="settle-field">
          <span>语速</span>
          <select aria-label="连听语速" value={String(listenRate)} onChange={event => setListenRate(Number(event.target.value))}>
            {[0.85, 1, 1.25].map(value => <option key={value} value={String(value)}>{value === 1 ? '原速 1.0×' : `${value.toFixed(2)}×`}</option>)}
          </select>
        </label>
        <label className="settle-field">
          <span>每词</span>
          <select aria-label="连听每词遍数" value={String(listenPasses)} onChange={event => setListenPasses(Number(event.target.value))}>
            {[1, 2, 3].map(value => <option key={value} value={String(value)}>{value} 遍</option>)}
          </select>
        </label>
        <label className="settle-field" title="顺播或乱序连听，跟随当前筛选">
          <input type="checkbox" aria-label="连听乱序" checked={listenShuffle} onChange={event => setListenShuffle(event.target.checked)} />
          <span>乱序</span>
        </label>
        <span className="settle-replay-hint">点喇叭只试听；点词或勾选后操作。展开的行由跟写面板独占播放。</span>
        <div className="settle-copy" role="group" aria-label="复制工具">
          <button type="button" className="dlab-btn subtle" onClick={copyPlain} disabled={!copyItems.length}>复制纯词表</button>
          <button type="button" className="dlab-btn subtle" onClick={copyPairs} disabled={!copyItems.length}>复制错拼对照</button>
          <button type="button" className="dlab-btn subtle" onClick={openAiCopy} disabled={!copyItems.length}>复制给 AI…</button>
        </div>
      </div>

      {!stats.partial && (
        <div className="settle-next-inline" aria-label="下一轮选择">
          <div className="settle-next-head">
            <span className="settle-cap">下一轮怎么选</span>
            <div className="dlab-seg" role="group" aria-label="下一轮策略">
              <button type="button" aria-pressed={nextMode === 'shrink'} onClick={() => setNextMode('shrink')}>越刷越少</button>
              <button type="button" aria-pressed={nextMode === 'mixed'} onClick={() => setNextMode('mixed')}>混合乱序</button>
            </div>
            <span className="settle-next-desc">
              {nextMode === 'shrink'
                ? '只重听写还没独立答对的词，每轮重新打乱、不补词；清零即结束。'
                : '待练词 + 最近新学 + 已会词，打乱成一轮；作答时不显示类别，结算再揭晓并分开报分。'}
            </span>
            <label className="settle-field" title="下轮基准 10 → 8 → 6 秒，实际上下限同步平移">
              <span>下轮基准</span>
              <select
                aria-label="下轮基准秒数"
                value={String(settings.base)} 
                onChange={event => {
                  const nextBase = Number(event.target.value)
                  const delta = nextBase - Number(settings.base)
                  if (!Number.isFinite(delta) || delta === 0) return
                  lab.updateSettings({ base: nextBase, min: Math.max(2, Number(settings.min) + delta), max: Number(settings.max) + delta })
                  lab.notify(`下轮基准 ${nextBase} 秒：下限 ${Math.max(2, Number(settings.min) + delta)} 秒、上限 ${Number(settings.max) + delta} 秒（同步平移）。`, 'info')
                }}
              >
                {[...new Set([10, 8, 6, Number(settings.base)])].sort((a, b) => b - a).map(value => (
                  <option key={value} value={String(value)}>{value} 秒</option>
                ))}
              </select>
            </label>
          </div>
          {nextMode === 'shrink' ? (
            <div className="settle-next-body">
              <div className="settle-preview">
                <strong>{shrink.entries.length} 词</strong>
                <span>待练 {shrink.entries.length}</span>
                <span>{shrink.entries.length ? estimateText(shrink.entries, settings) : '—'}</span>
              </div>
              {lab.state.shrinkStall >= 1 && shrink.entries.length > 0 && (
                <p className="settle-hint warn">连续两轮没有减少：建议换「混合乱序」或明天继续，仍可手动再练。</p>
              )}
              {!shrink.entries.length && <p className="settle-hint">待练错词已清零。可以混合复测、自由试听或直接完成。</p>}
              <button
                type="button"
                className="dlab-btn primary"
                disabled={!shrink.entries.length}
                onClick={() => lab.startShrinkRound()}
              >
                开始越刷越少 · {shrink.entries.length} 词
              </button>
            </div>
          ) : (
            <div className="settle-next-body">
              <div className="settle-preview">
                <strong>{mixed.all.length} 词</strong>
                <span>目标 {mixed.targetIds.length} + 新学 {mixed.newWords.length} + 已会 {mixed.knownWords.length}</span>
                <span>{mixed.all.length ? estimateText(mixed.all, settings) : '—'}</span>
              </div>
              <div className="settle-mix-controls">
                <label className="settle-field">
                  <span>最近新学</span>
                  <select aria-label="新学词数量" value={String(newCount)} onChange={event => setNewCount(Number(event.target.value))}>
                    {[0, 1, 2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{n}{n > mixed.available.fresh ? `（只有 ${mixed.available.fresh}）` : ''}</option>)}
                  </select>
                </label>
                <label className="settle-field">
                  <span>已会词</span>
                  <select aria-label="已会词数量" value={String(knownCount)} onChange={event => setKnownCount(Number(event.target.value))}>
                    {[0, 1, 2, 3, 4, 5, 6].map(n => <option key={n} value={String(n)}>{n}{n > mixed.available.known ? `（只有 ${mixed.available.known}）` : ''}</option>)}
                  </select>
                </label>
              </div>
              {(mixed.shortfall.new > 0 || mixed.shortfall.known > 0 || mixed.targetIds.length === 0) && (
                <p className="settle-hint">
                  来源不足就缩短：
                  {mixed.shortfall.new > 0 && ` 最近新学少 ${mixed.shortfall.new} 个（近七天学过的非目标词只有 ${mixed.available.fresh} 个）`}
                  {mixed.shortfall.known > 0 && ` 已会词少 ${mixed.shortfall.known} 个（可抽 ${mixed.available.known} 个）`}
                  {mixed.targetIds.length === 0 && ' 待练目标是 0，可在左侧勾选错词或先完成听写'}
                  。来源不足不补重复项。
                </p>
              )}
              <button
                type="button"
                className="dlab-btn primary"
                disabled={!mixed.all.length}
                onClick={() => lab.startMixedRound({ newCount, knownCount })}
              >
                确认并开始混合乱序 · {mixed.all.length} 词
              </button>
              <p className="settle-fineprint">混入词出错只提供勾选，不会自动扩大原任务；目标词与混入词分开报分。</p>
            </div>
          )}
        </div>
      )}

      <div className="settle-toolbar">
        <div className="settle-filters" role="tablist" aria-label="结算筛选">
          {FILTERS.map(tab => {
            const count = tab.id === 'all' ? stats.resolved : tab.id === 'wrong' ? stats.firstWrong : tab.id === 'slow' ? stats.slow : stats.audioPending
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                className="settle-filter"
                onClick={() => setFilter(tab.id)}
              >
                {tab.label} <b>{count}</b>
              </button>
            )
          })}
        </div>
        {stats.firstWrong > 0 && (
          <button type="button" className="dlab-btn subtle" onClick={jumpToFirstWrong}>跳到首个错词 ↓</button>
        )}
      </div>

      <div className="settle-selection">
        <button
          type="button"
          className="dlab-btn primary"
          onClick={handlePrimary}
        >
          {activeScopeIds.length
            ? (selectedOrdered.length ? `强化所选 ${selectedOrdered.length} 词` : `强化错词 ${defaultScopeIds.length} 词`)
            : '完成'}
        </button>
        {selectedOrdered.length > 0 && (
          <button type="button" className="dlab-btn ghost" onClick={() => setSelected(new Set())}>清空选择（恢复错词范围）</button>
        )}
        <span className="settle-selection-note">
          {activeScopeIds.length
            ? `范围：${selectedOrdered.length ? '勾选的词' : '本轮首答错及跳过，排除手滑、音频待核与已移出'}（${activeScopeIds.length}）· 默认每词写对 3 遍，可改 1/5/∞`
            : '无错词：可直接完成，仍可自由试听、勾选任意行练习或混合复测。'}
        </span>
        {round.origin === 'mixed' && (() => {
          const mixedWrongIds = round.mixedIds.filter(id => {
            const item = round.items.find(entry => entry.wordId === id)
            return item && item.resolved && !item.firstCorrect && selected.has(id)
          })
          if (!mixedWrongIds.length || round.targetIds.includes(mixedWrongIds[0])) return null
          return (
            <button type="button" className="dlab-btn subtle" onClick={() => lab.addMixedToQueue(mixedWrongIds)}>
              把选中的 {mixedWrongIds.length} 个混入错词加入下轮目标
            </button>
          )
        })()}
      </div>

      <div className="settle-grid">
        <div className="settle-list-col">
          <ol className="settle-list" aria-label="本轮已答词条">
            {filteredRows.length === 0 && (
              <li className="settle-empty">
                {filter === 'audio' ? '没有音频待核的样本。' : filter === 'slow' ? '本轮没有慢答。' : filter === 'wrong' ? '本轮没有错词。' : '还没有已答记录。'}
              </li>
            )}
            {filteredRows.map(item => {
              const i = round.items.indexOf(item)
              const tag = itemTag(item, settings)
              const fav = (lab.state.favorites || []).includes(item.wordId)
              const wrong = !item.firstCorrect && !item.skipped
              const historyWrongs = pastWrongs(lab.state.rounds, item.wordId, round.id)
              const partner = partnerOf(item)
              const isExpanded = expandedWord === item.wordId
              const canRemove = !item.firstCorrect || item.removedFromNext
              const scopeIndex = followScope.indexOf(item.wordId)
              const isMixedRound = round.origin === 'mixed'
              const diag = diagnoseWithState(lab.state, round, item)
              return (
                <li
                  key={item.wordId}
                  ref={el => { if (el) rowRefs.current[item.wordId] = el; else delete rowRefs.current[item.wordId] }}
                  className={`settle-row${isExpanded ? ' is-expanded' : ''}${flashId === item.wordId ? ' is-flash' : ''}${item.removedFromNext ? ' is-removed' : ''}`}
                  data-settle-word={item.wordId}
                >
                  <div className="settle-row-head">
                    <input
                      type="checkbox"
                      className="settle-check"
                      aria-label={`选择 ${item.word}`}
                      checked={selected.has(item.wordId)}
                      onChange={event => {
                        setSelected(prev => {
                          const next = new Set(prev)
                          if (event.target.checked) next.add(item.wordId)
                          else next.delete(item.wordId)
                          return next
                        })
                      }}
                    />
                    <button
                      type="button"
                      className="settle-row-main"
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? '收起' : '展开跟写'} ${item.word}`}
                      onClick={() => openFollowRow(item)}
                    >
                      <span className="settle-idx">{pad2(i + 1)}</span>
                      <span className="settle-answer">
                        <span className="settle-answer-line">
                          {wrong ? (
                            <>
                              <s className="dlab-wrong">{item.firstAnswer || '（空）'}</s>
                              <span className="dlab-arrow-sep" aria-hidden="true"> → </span>
                              <strong className="dlab-correct">{item.word}</strong>
                            </>
                          ) : (
                            <strong className="dlab-correct">{item.word}</strong>
                          )}
                        </span>
                        <span className="settle-answer-meta">
                          {item.meaning && <span className="dlab-meaning">{item.meaning}</span>}
                          {isMixedRound && (
                            <span className="settle-badge mixed">{(round.targetIds || []).includes(item.wordId) ? '目标词' : '混入词'}</span>
                          )}
                          {item.removedFromNext && <span className="settle-badge removed">已移出下轮</span>}
                          {item.cause && <span className="settle-badge cause">{item.cause}</span>}
                          {item.audioSuspect && <span className="settle-badge audio">音频待核 · 已隔离</span>}
                          {item.early && <span className="settle-badge">提前完成</span>}
                          {consecutiveFailures(lab.state.rounds, round, item.wordId) >= 3 && (
                            <span className="settle-badge warn" title="同词跨三轮独立首答失败：建议展开跟写三遍（可跳过）">
                              连续 {consecutiveFailures(lab.state.rounds, round, item.wordId)} 轮首答失败
                            </span>
                          )}
                          {historyWrongs.length > 0 && (
                            <span className="settle-history" title={`历史错拼：${historyWrongs.map(h => h.text).join('、')}`}>
                              历史错拼：{historyWrongs.slice(-2).map(h => h.text).join('、')}{historyWrongs.length > 2 ? ` 等 ${historyWrongs.length} 次` : ''}
                            </span>
                          )}
                          {diag && (
                            <span className={`settle-diagnosis tone-${diag.type}`} title={diag.reason}>
                              诊断：{diag.label} → 建议：{diag.action}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="settle-tag dlab-tag" data-tone={tag.tone}>{tag.label}</span>
                    </button>
                    <div className="settle-row-side">
                      {!isExpanded && (
                        <div className="settle-listen" role="group" aria-label={`${item.word} 的试听与对听`}>
                          <button type="button" className="dlab-icon-btn" aria-label={`播放原音 ${item.word}`} onClick={() => rowPlay(item)}>▶ 原音</button>
                          {ACCENTS.map(acc => {
                            const missing = !accentCounts[acc.lang]
                            return (
                              <button
                                key={acc.lang}
                                type="button"
                                className="settle-accent"
                                disabled={missing}
                                title={missing ? `${acc.label}声线缺失` : `用${acc.label}对听 ${item.word}`}
                                aria-label={`${acc.label}对听 ${item.word}`}
                                onClick={() => rowPlay(item, acc.lang)}
                              >
                                {acc.short}
                              </button>
                            )
                          })}
                          {partner && (
                            <button type="button" className="settle-accent" title={`${item.word} / ${partner}`} onClick={() => rowPlayPair(item)}>⇄ 相近词</button>
                          )}
                        </div>
                      )}
                      <div className="settle-row-side2">
                        {wrong && (
                          <button
                            type="button"
                            className="dlab-icon-btn settle-mnemonic-btn"
                            aria-expanded={mnemonicWord === item.wordId}
                            aria-label={`${mnemonicWord === item.wordId ? '收起' : '查看'} ${item.word} 的拼写助记`}
                            onClick={() => setMnemonicWord(mnemonicWord === item.wordId ? null : item.wordId)}
                          >
                            助记
                          </button>
                        )}
                        {diag && ['follow', 'pairs', 'sentence', 'budget'].includes(diag.target) && (
                          <button type="button" className="dlab-icon-btn settle-diagnose-btn" onClick={() => runDiagnosis(item, diag)} title={diag.reason}>
                            按建议练
                          </button>
                        )}
                        <button
                          type="button"
                          className="dlab-star"
                          aria-pressed={fav}
                          aria-label={fav ? `取消收藏 ${item.word}` : `收藏 ${item.word}`}
                          onClick={() => lab.toggleFavorite(item.wordId)}
                        >
                          {fav ? '★' : '☆'}
                        </button>
                        {canRemove && (
                          <button type="button" className="dlab-icon-btn" onClick={() => lab.toggleRemoved(item.wordId)}>
                            {item.removedFromNext ? '撤销移出' : '移出下轮'}
                          </button>
                        )}
                        {item.audioSuspect && (
                          <button type="button" className="dlab-icon-btn" onClick={() => lab.undoAudioReport(item.wordId)}>撤销报告</button>
                        )}
                      </div>
                    </div>
                  </div>

                  {mnemonicWord === item.wordId && (
                    <MnemonicPanel lab={lab} item={item} onClose={() => setMnemonicWord(null)} />
                  )}

                  {isExpanded && (
                    <div className="settle-follow">
                      <FollowWritePanel
                        key={`${round.id}-${item.wordId}-${scopeIndex}`}
                        lab={lab}
                        round={round}
                        item={item}
                        scope={followScope}
                        scopeIndex={Math.max(0, scopeIndex)}
                        onAdvance={handleFollowAdvance}
                        onExit={exitFollow}
                        onCopy={copyText}
                        defaultStages={consecutiveFailures(lab.state.rounds, round, item.wordId) >= 3}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>

        <aside className="settle-side" aria-label="重听写与换声复测">
          {!stats.partial && (
            <div className="settle-card">
              <h3>直接重听写</h3>
              <p>跳过跟写，用本轮错词直接开一轮无提示听写（测试模式，结束后统一揭晓）。</p>
              <button type="button" className="dlab-btn subtle" onClick={() => lab.startRetestRound(retestIds)} disabled={!stats.resolved}>
                ▶ 直接重听写 · {retestCount} 词
              </button>
              {!defaultScopeIds.length && !selectedOrdered.length && stats.resolved > 0 && (
                <p className="settle-fineprint">当前没有错词：将盲听本轮已答的 {stats.resolved} 个词。</p>
              )}
            </div>
          )}

          {!stats.partial && (
            <div className="settle-card">
              <h3>换声复测</h3>
              <p>测试新开一轮，结束后全部揭晓。先听原音建立印象，再换一个因素复测；看过答案后的回练单独记录，不计入独立首答。</p>
              <div className="settle-voice-grid">
                <button
                  type="button"
                  className="dlab-btn subtle"
                  disabled={!samePersonOk}
                  title={!samePersonOk ? '同口音只有 1 个可用声线' : '同口音换一位说话人'}
                  onClick={() => lab.startVoiceRetestRound('samePerson', retestIds)}
                >
                  同口音换人{samePersonOk ? '' : ' · 仅 1 声线'}
                </button>
                <button
                  type="button"
                  className="dlab-btn subtle"
                  disabled={!otherAccent}
                  title={!otherAccent ? '没有其他可用口音' : `换到${accentLabel(otherAccent)}`}
                  onClick={() => lab.startVoiceRetestRound('accent', retestIds)}
                >
                  换口音{otherAccent ? ` · ${accentLabel(otherAccent)}` : ' · 无'}
                </button>
                <button
                  type="button"
                  className="dlab-btn subtle"
                  disabled={!anyVoice}
                  onClick={() => lab.startVoiceRetestRound('mixed', retestIds)}
                >
                  混合口音
                </button>
                <button
                  type="button"
                  className="dlab-btn subtle"
                  disabled={!lab.supported}
                  title="沿用原声线，每词预算收紧到 80%"
                  onClick={() => lab.startVoiceRetestRound('timed', retestIds)}
                >
                  限时挑战 · 0.8×
                </button>
              </div>
              <p className="settle-fineprint">口语辨析只在有可用声线时开放；缺失的口音不会冒充存在。</p>
            </div>
          )}

          <div className="settle-card">
            <h3>结束这一轮</h3>
            <p>
              {stats.partial
                ? `先练到这里只统计已答的 ${stats.resolved} 题；结束并保存会放弃剩余 ${remaining} 个未练词，完整记录仍可回看。`
                : '结束后本轮记录进入历史，可在「复习计划」里逐轮回看、试听每轮全部词。'}
            </p>
            <button type="button" className="dlab-btn ghost" onClick={() => lab.endAndSave()}>结束并保存</button>
          </div>
        </aside>
      </div>

      {modal?.type === 'ai' && (
        <div className="dlab-modal-backdrop" onClick={() => setModal(null)}>
          <div
            className="dlab-modal"
            role="dialog"
            aria-modal="true"
            aria-label="复制给 AI 预览"
            onClick={event => event.stopPropagation()}
          >
            <header>
              <h3>复制给 AI · 先预览，再写剪贴板</h3>
              <button type="button" className="dlab-btn ghost" onClick={() => setModal(null)}>关闭</button>
            </header>
            <p className="dlab-modal-note">
              仅包含所选目标词、错拼和错因；默认省略个人笔记与来源原文。这里只写入剪贴板，不会发起任何网络请求，也不调用模型。
            </p>
            <pre className="dlab-modal-text">{modal.text}</pre>
            <footer>
              <button type="button" className="dlab-btn primary" onClick={submitModalCopy}>复制到剪贴板</button>
              <button type="button" className="dlab-btn subtle" onClick={() => setModal(null)}>取消</button>
            </footer>
          </div>
        </div>
      )}
    </section>
  )
}
