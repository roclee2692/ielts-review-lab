import { useEffect, useMemo, useState } from 'react'
import {
  ACCENTS, classifyRound, dateStr, parseWordList, weeklySuggestion,
} from './core.js'
import { DEFAULT_SETTINGS } from './data.js'
import { allCompletedRounds, availableEntries, bankEntries, collectWordStats, entryFor } from './store.js'
import { aggregateStats, buildWeekly, fmtDateTime, fmtSec, itemTag, masteryStats, pad2 } from './uiHelpers.js'

// ── Idle: 没有进行中的轮次 ──────────────────────────────────────────────────

export function IdleView({ lab, onTab }) {
  const settings = lab.settings
  const pool = availableEntries(lab.state)
  const [size, setSize] = useState(() => String(settings.bankSize))
  const [mode, setMode] = useState('practice')
  const [replays, setReplays] = useState(() => (settings.plannedReplays === Infinity ? 'infinity' : String(settings.plannedReplays)))
  const queueN = (lab.state.queue || []).length
  const rounds = lab.state.rounds || []
  const recent = [...rounds].reverse().slice(0, 5)

  const start = () => {
    const count = size === 'all' ? 'all' : Number(size)
    lab.startFreshRound({ size: count, mode, plannedReplays: replays === 'infinity' ? Infinity : Number(replays) })
  }

  return (
    <section className="idle" aria-label="开始听写训练">
      <div className="idle-hero">
        <p className="ctx-eyebrow">IELTS REVIEW LAB · DICTATION</p>
        <h2>练的时候，错一次就看清、听清。<br /><span>测的时候，隔一轮、换个声音，看看自己还认不认得。</span></h2>
        <p className="dlab-lead">
          首屏默认进入列表练习：每行永久显示本轮正确词，只遮当前未揭晓的答案与未来题；第一次错就原地给出差异、释义和发音。
          声音优先使用本机离线神经语音（美音 Jenny / 英音 Sonia / 澳音 Natasha），缺失时回退到系统合成音；都不是真题原音，没有合法句音时明确标缺口，不用 TTS 冒充。
        </p>
      </div>

      <div className="idle-grid">
        <div className="idle-card">
          <h3>开始一轮新的听写</h3>
          <div className="idle-form">
            <label className="fw-field">
              <span>词数</span>
              <select aria-label="新一轮词数" value={size} onChange={event => setSize(event.target.value)}>
                {[5, 10, 20].map(n => <option key={n} value={String(n)}>{n} 词</option>)}
                <option value="all">整组（{pool.length} 词）</option>
              </select>
            </label>
            <label className="fw-field">
              <span>模式</span>
              <select aria-label="新一轮模式" value={mode} onChange={event => setMode(event.target.value)}>
                <option value="practice">练习 · 错了立刻反馈</option>
                <option value="test">测试 · 交卷后统一揭晓</option>
              </select>
            </label>
            <label className="fw-field">
              <span>每词播放</span>
              <select aria-label="新一轮每词播放次数" value={replays} onChange={event => setReplays(event.target.value)}>
                <option value="1">1 遍</option>
                <option value="2">2 遍</option>
                <option value="3">3 遍</option>
                <option value="infinity">不限时循环</option>
              </select>
            </label>
            <button type="button" className="dlab-btn primary" onClick={start}>开始列表听写 · {size === 'all' ? pool.length : Math.min(Number(size) || 10, pool.length)} 词</button>
          </div>
          <p className="dlab-fineprint">
            轮次开始时固定题序和分母，任何错词都不插回本轮；只有明确开新轮才换题序。
            默认随机 10 词，可在设置里改默认值。当前可用词库 {pool.length} 词（已排除暂停、移出与隔离项）。
          </p>
          {queueN > 0 && (
            <div className="idle-queue">
              <span>待练队列里还有 <b>{queueN}</b> 个错词。</span>
              <button type="button" className="dlab-btn subtle" onClick={() => lab.startShrinkFromQueue()}>▶ 越刷越少 · 重听写这 {queueN} 词</button>
            </div>
          )}
        </div>

        <div className="idle-card">
          <h3>最近轮次</h3>
          {recent.length === 0 ? (
            <p className="dlab-fineprint">还没有保存过轮次。完成一轮后，这里可以回看。</p>
          ) : (
            <ul className="idle-rounds">
              {recent.map(round => {
                const st = classifyRound(round, settings)
                return (
                  <li key={round.id}>
                    <span className="idle-round-no">第 {round.no} 轮</span>
                    <span className="idle-round-meta">{st.partial ? `阶段 ${st.resolved}/${st.total}` : `${st.resolved}/${st.total}`} · 首答对 {st.firstCorrect} · {round.origin === 'voice' ? '换声复测' : round.mode === 'test' ? '测试' : '练习'} · {fmtDateTime(round.at)}</span>
                    <button type="button" className="dlab-btn ghost" onClick={() => onTab?.('plan')}>去回看</button>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="idle-links">
            <button type="button" className="dlab-btn subtle" onClick={() => onTab?.('sentence')}>句子填空 →</button>
            <button type="button" className="dlab-btn subtle" onClick={() => onTab?.('pairs')}>相近词辨音 →</button>
            <button type="button" className="dlab-btn subtle" onClick={() => onTab?.('stats')}>统计与每周建议 →</button>
          </div>
        </div>
      </div>

      <div className="idle-facts">
        <span><b>本地优先</b> 学习记录只保存在当前浏览器；不联网、不调用模型 API。</span>
        <span><b>语音说明</b> 个人词表优先播放本机离线神经语音（Jenny / Sonia / Natasha），缺失词回退系统合成音；训练模拟句与辨音样本由系统合成音生成，均不代表真题原音。</span>
        <span><b>不可用即标出</b> 某个口音没有声线时会明确缺失，不用别的口音冒充；未播放的题不计入限时统计。</span>
      </div>
    </section>
  )
}

// ── Plan: 复习计划、预算、每周建议、自选词、音频隔离、轮次回看 ──────────────

function HistoryViewer({ lab }) {
  const rounds = useMemo(() => lab.state.rounds || [], [lab.state.rounds])
  const [roundId, setRoundId] = useState(() => rounds[rounds.length - 1]?.id || '')
  const [accentOverride, setAccentOverride] = useState('')
  useEffect(() => {
    if (!rounds.some(round => round.id === roundId)) setRoundId(rounds[rounds.length - 1]?.id || '')
  }, [rounds, roundId])
  const round = rounds.find(entry => entry.id === roundId)
  if (!round) return <p className="dlab-fineprint">还没有已保存的轮次。结束并保存一轮后，可在这里逐轮回看并试听每个词。</p>
  const st = classifyRound(round, lab.settings)
  const resolved = round.items.filter(item => item.resolved)
  return (
    <div className="hist">
      <div className="hist-controls">
        <label className="fw-field">
          <span>回看轮次</span>
          <select aria-label="回看轮次" value={roundId} onChange={event => setRoundId(event.target.value)}>
            {[...rounds].reverse().map(entry => (
              <option key={entry.id} value={entry.id}>
                第 {entry.no} 轮 · {entry.partial ? `阶段 ${entry.items.filter(i => i.resolved).length}/${entry.items.length}` : `${entry.items.length} 词`} · {entry.origin === 'voice' ? '换声复测' : entry.mode === 'test' ? '测试' : '练习'} · {fmtDateTime(entry.at)}
              </option>
            ))}
          </select>
        </label>
        <label className="fw-field">
          <span>回听口音</span>
          <select aria-label="回听口音" value={accentOverride} onChange={event => setAccentOverride(event.target.value)}>
            <option value="">原音（按当时声线）</option>
            {ACCENTS.map(acc => <option key={acc.lang} value={acc.lang}>{acc.label}{(lab.accentCounts?.[acc.lang] || 0) ? '' : ' · 缺失'}</option>)}
          </select>
        </label>
        <span className="hist-meta">
          {round.note || (round.mode === 'test' ? '测试' : '练习')} · 首答正确 {st.firstCorrect} / {st.resolved} · 已订正 {st.corrected} · 音频待核 {st.audioPending}
        </span>
      </div>
      <ol className="hist-list">
        {resolved.map((item, i) => {
          const idx = round.items.indexOf(item)
          const tag = itemTag(item, lab.settings)
          return (
            <li key={`${round.id}-${item.wordId}-${i}`} className="hist-row">
              <span className="settle-idx">{pad2(idx + 1)}</span>
              <span className="hist-answer">
                {!item.firstCorrect && !item.skipped ? (
                  <><s className="dlab-wrong">{item.firstAnswer || '（空）'}</s><span> → </span><strong className="dlab-correct">{item.word}</strong></>
                ) : <strong className="dlab-correct">{item.word}</strong>}
                {item.meaning && <small> · {item.meaning}</small>}
                {item.cause && <span className="settle-badge cause">{item.cause}</span>}
                {item.audioSuspect && <span className="settle-badge audio">音频待核</span>}
              </span>
              <span className="dlab-tag" data-tone={tag.tone}>{tag.label}</span>
              <button
                type="button"
                className="dlab-icon-btn"
                aria-label={`试听第 ${round.no} 轮 ${item.word}`}
                onClick={() => lab.playOne(item.word, {
                  accent: accentOverride || item.accent || round.accent || lab.settings.accent,
                  offset: 0,
                  rate: lab.settings.rate,
                })}
              >
                ▶ 试听
              </button>
            </li>
          )
        })}
      </ol>
      <p className="dlab-fineprint">即使第 3 轮只剩 3 个词，也能在这里点听第 1 轮的全部词；轮次结果不会被后续轮次覆盖。</p>
    </div>
  )
}

export function PlanPanel({ lab }) {
  const state = lab.state
  const settings = lab.settings
  const todayLabel = dateStr()
  const statsMap = useMemo(() => collectWordStats(state), [state])
  const busy = !!state.activeRound
  const [rowDates, setRowDates] = useState({})
  const [pasteText, setPasteText] = useState('')
  const [pastePreview, setPastePreview] = useState(null)
  const [addedCount, setAddedCount] = useState(null)

  const weekly = useMemo(() => buildWeekly(state), [state])
  const suggestion = useMemo(() => weeklySuggestion(weekly), [weekly])
  const agg = useMemo(() => aggregateStats(state), [state])
  const regular = agg.rows[0]

  const completedToday = allCompletedRounds(state).filter(round => round.at && dateStr(new Date(round.at)) === todayLabel && round.origin !== 'voice')
  const isolatedMs = completedToday.reduce((sum, round) => sum + round.items.reduce((s, item) => s + (item.resolved && item.answerMs ? item.answerMs : 0), 0), 0)
  const contextMins = (state.contextTests || []).filter(test => test.kind === 'sentence' && dateStr(new Date(test.at)) === todayLabel).reduce((sum, test) => sum + (Number(test.minutes) || 0), 0)
  const isolatedBudget = Math.max(0, (Number(settings.dailyBudget) || 20) - (Number(settings.contextBudget) || 15))

  const wordIds = [...new Set([...Object.keys(state.words || {}), ...Object.keys(statsMap), ...(state.queue || [])])]
    .filter(id => statsMap[id] || state.words[id] || (state.queue || []).includes(id))
  const planRows = wordIds.map(id => {
    const entry = entryFor(state, id)
    const ws = { status: 'new', due: null, locked: false, paused: false, removed: false, fails: 0, passes: 0, reason: '', ...(state.words?.[id] || {}) }
    return { id, entry, ws, st: statsMap[id] || null }
  }).sort((a, b) => {
    const da = a.ws.removed || a.ws.paused ? '9999' : (a.ws.due || '9998')
    const db = b.ws.removed || b.ws.paused ? '9999' : (b.ws.due || '9998')
    return da.localeCompare(db) || b.ws.fails - a.ws.fails || a.entry.word.localeCompare(b.entry.word)
  })
  const quarantine = Object.entries(state.quarantine || {})
  const customWords = state.customWords || []

  const previewPaste = () => {
    const parsed = parseWordList(pasteText)
    const existing = new Set(bankEntries(state).map(entry => entry.id))
    const fresh = parsed.words.filter(word => !existing.has(word.key))
    const already = parsed.words.filter(word => existing.has(word.key)).map(word => word.word)
    setPastePreview({ total: parsed.total, fresh, duplicates: parsed.duplicates, already })
    setAddedCount(null)
  }

  const confirmPaste = () => {
    if (!pastePreview?.fresh.length) return
    const count = lab.importCustomWords(pastePreview.fresh.map(word => word.word))
    setAddedCount(count)
    setPastePreview(null)
    setPasteText('')
  }

  const weeklyKeys = Object.keys(weekly).sort()
  const timedContexts = (state.contextTests || []).filter(test => test.kind === 'sentence' && test.timed !== false)
  const contextCorrect = timedContexts.reduce((sum, test) => sum + test.correct, 0)
  const contextTotal = timedContexts.reduce((sum, test) => sum + test.total, 0)

  return (
    <section className="plan" aria-label="复习计划与预算">
      <div className="plan-head">
        <div>
          <p className="ctx-eyebrow">PLAN & BUDGET</p>
          <h2>复习计划 · 先解决刚才没听准的词</h2>
          <p className="dlab-lead">用户指定的日期、暂停或移出永远优先于默认调度；调度器只给建议与理由，不擅自确认错因。</p>
        </div>
        <div className="plan-stats">
          <div><strong>{state.queue.length}</strong><span>待练队列</span></div>
          <div><strong>{planRows.filter(row => row.ws.due && !row.ws.paused && !row.ws.removed && row.ws.due <= todayLabel).length}</strong><span>今日到期</span></div>
          <div><strong>{planRows.filter(row => row.ws.status === 'known' && !row.ws.removed).length}</strong><span>已会词</span></div>
          <div><strong>{state.rounds.length}</strong><span>已保存轮次</span></div>
        </div>
      </div>

      {busy && (
        <p className="dlab-warning" role="status">
          当前有进行中的轮次（或刚结算还没「结束并保存」）。完成本轮并保存后，才能调整下面每个词的复习安排；现在可以查看。
        </p>
      )}

      <div className="plan-grid">
        <div className="plan-card plan-budget">
          <h3>今日预算与每周建议</h3>
          <div className="budget-meters">
            <div className="budget-row">
              <span>孤词时间</span>
              <div className="budget-bar"><span style={{ width: `${Math.min(100, (isolatedMs / 60000 / Math.max(1, isolatedBudget)) * 100)}%` }} /></div>
              <b>{(isolatedMs / 60000).toFixed(1)} / {isolatedBudget} 分钟</b>
            </div>
            <div className="budget-row">
              <span>语境时间</span>
              <div className="budget-bar context"><span style={{ width: `${Math.min(100, (contextMins / Math.max(1, Number(settings.contextBudget) || 15)) * 100)}%` }} /></div>
              <b>{contextMins.toFixed(1)} / {Number(settings.contextBudget) || 15} 分钟</b>
            </div>
          </div>
          <p className="dlab-fineprint">
            每日示例预算 {settings.dailyBudget} 分钟：先留 {settings.contextBudget} 分钟给语境（一段没听过的雅思材料，原速一次，不看文本不暂停），余下最多 {isolatedBudget} 分钟给孤词与错词。
            今日任务溢出顺延，允许手动加练，无需清空积压。
          </p>
          <div className="weekly-card" data-status={suggestion.status}>
            <div className="weekly-head">
              <span className="ctx-cap">每周只给一个调整建议</span>
              <span className="ctx-badge">{suggestion.status === 'insufficient' ? '证据不足' : suggestion.status === 'adjust' ? '建议调整' : '维持当前计划'}</span>
            </div>
            <p>{suggestion.text}</p>
            <dl className="weekly-metrics">
              <div><dt>新材料首听</dt><dd>{contextTotal ? `${contextCorrect}/${contextTotal}` : '—'}</dd></div>
              <div><dt>每十空因拼写丢分</dt><dd>—<small>待句子错因记录</small></dd></div>
              <div><dt>写上一空漏下一空</dt><dd>—<small>待连续两空记录</small></dd></div>
              <div><dt>孤词平均作答</dt><dd>{regular?.avgAnswerMs != null ? fmtSec(regular.avgAnswerMs) : '—'}</dd></div>
            </dl>
            <p className="dlab-fineprint">
              四周试验（进行中）：第一周记录基线；第二、三周把相似错词随机分组，同样用时比较「孤词盲写」与「短句填空」，用没见过的新句做延迟抽测；第四周用新段落复核。
              当前每周数据：{weeklyKeys.length ? weeklyKeys.slice(-2).map(key => `${key} 孤词 ${weekly[key].isolatedCorrect}/${weekly[key].isolatedTotal} · 语境 ${weekly[key].contextCorrect}/${weekly[key].contextTotal}`).join('；') : '暂无'}。
            </p>
          </div>
        </div>

        <div className="plan-card plan-quarantine">
          <h3>音频待核（已隔离）</h3>
          {quarantine.length === 0 ? (
            <p className="dlab-fineprint">没有隔离的音频样本。结算时把某个词标为「音频可疑」会暂停该样本，不给词增加失败记录，可随时撤销。</p>
          ) : (
            <ul className="quarantine-list">
              {quarantine.map(([wordId, report]) => (
                <li key={wordId}>
                  <span><b>{entryFor(state, wordId).word}</b> <small>{fmtDateTime(report.at)} · {report.note}</small></span>
                  <button type="button" className="dlab-btn subtle" onClick={() => lab.undoAudioReport(wordId)}>撤销报告</button>
                </li>
              ))}
            </ul>
          )}
          <h3 className="plan-subhead">自选词与粘贴回导</h3>
          <p className="dlab-fineprint">粘贴纯词表（每行一个，或用逗号分隔）：预览重复项与未匹配项后再加入；复制或粘贴都不增加成绩。</p>
          <textarea
            className="dlab-textarea"
            aria-label="粘贴词表"
            rows={3}
            value={pasteText}
            onChange={event => { setPasteText(event.target.value); setPastePreview(null) }}
            placeholder={'accommodation\nWednesday\nquestionnaire'}
          />
          <div className="paste-actions">
            <button type="button" className="dlab-btn subtle" onClick={previewPaste} disabled={!pasteText.trim()}>预览</button>
            {pastePreview && (
              <button type="button" className="dlab-btn primary" onClick={confirmPaste} disabled={!pastePreview.fresh.length}>
                加入自选词 {pastePreview.fresh.length} 个
              </button>
            )}
          </div>
          {pastePreview && (
            <div className="paste-preview" role="status">
              <p>共 {pastePreview.total} 项：可加入 <b>{pastePreview.fresh.length}</b> · 已存在 {pastePreview.already.length} · 表内重复 {pastePreview.duplicates.length} · 未匹配/跳过 {pastePreview.already.length + pastePreview.duplicates.length}</p>
              {pastePreview.fresh.length > 0 && <p className="dlab-fineprint">将加入：{pastePreview.fresh.map(word => word.word).join('、')}</p>}
              {(pastePreview.already.length > 0 || pastePreview.duplicates.length > 0) && (
                <p className="dlab-fineprint">不重复加入：{[...pastePreview.already, ...pastePreview.duplicates].join('、')}</p>
              )}
            </div>
          )}
          {addedCount != null && <p className="dlab-fineprint" role="status">已加入 {addedCount} 个自选词；它们会出现在新轮的随机词池里。</p>}
          {customWords.length > 0 && (
            <p className="dlab-fineprint">自选词（{customWords.length}）：{customWords.map(word => word.word).join('、')}</p>
          )}
        </div>
      </div>

      <div className="plan-card plan-table-card">
        <h3>逐词复习计划与调度</h3>
        <p className="dlab-fineprint">
          首次进入跨日复习：次日测一次；独立通过 → 隔三天在新句里测一次；成功 → 退出常规队列（已会），后续只从已会词抽查。
          失败只重排失败的能力；没有新句素材时标「句中待验证」，不无限续排孤词。慢但独立答对可以退出本轮，另列速度建议。
        </p>
        {planRows.length === 0 ? (
          <p className="dlab-fineprint">还没有词进入计划。完成一轮听写后，错词会按默认调度出现在这里。</p>
        ) : (
          <ul className="plan-list">
            {planRows.map(({ id, entry, ws, st }) => {
              const stateLabel = ws.removed ? '已移出' : ws.paused ? '已暂停' : (ws.due ? (ws.due <= todayLabel ? '今日到期' : '已排期') : ws.status === 'known' ? '已会' : ws.reason ? '已安排' : '新词')
              const reviewLabel = { new: '新词', learning: '学习中', review1: '次日复测', review2: '新句复测', known: '已会', paused: '已暂停', removed: '已移出' }[ws.status] || ws.status
              return (
                <li key={id} className="plan-row" data-status={ws.removed ? 'removed' : ws.paused ? 'paused' : ws.due && ws.due <= todayLabel ? 'due' : ''}>
                  <div className="plan-word">
                    <strong>{entry.word}</strong>
                    {entry.meaning && <small>{entry.meaning}</small>}
                    <span className="plan-record">
                      {st ? `首答 ${st.passes}/${st.attempts} · 错 ${st.fails}` : '尚未作答'}
                      {ws.locked && <b> · 已锁定</b>}
                    </span>
                  </div>
                  <div className="plan-due">
                    <span className={`settle-badge ${ws.due && ws.due <= todayLabel && !ws.paused && !ws.removed ? 'due' : ''}`}>{stateLabel} · {reviewLabel}</span>
                    <span className="plan-date">{ws.due ? `到期 ${ws.due}` : '未排期'}</span>
                    <small className="plan-reason">{ws.reason || '尚无独立结果；首次错后默认次日复测'}</small>
                  </div>
                  <div className="plan-actions">
                    <select
                      aria-label={`安排 ${entry.word}`}
                      disabled={busy}
                      value=""
                      onChange={event => {
                        const action = event.target.value
                        if (!action) return
                        if (action === 'custom' && !rowDates[id]) {
                          lab.notify('先在旁边的日期框选日期，再选择「自定日期」。', 'warn')
                          return
                        }
                        lab.scheduleWord(id, action, { date: rowDates[id] })
                      }}
                    >
                      <option value="">选择安排…</option>
                      <option value="today">现在再练</option>
                      <option value="tomorrow">明天</option>
                      <option value="plus3">三天后</option>
                      <option value="custom">自定日期</option>
                      <option value="pause">暂停</option>
                      <option value="remove">移出并撤销</option>
                      {ws.locked && <option value="undo">撤销我的安排</option>}
                    </select>
                    <input
                      type="date"
                      aria-label={`自定日期 ${entry.word}`}
                      disabled={busy}
                      value={rowDates[id] || ''}
                      onChange={event => setRowDates(prev => ({ ...prev, [id]: event.target.value }))}
                    />
                    {ws.removed && <button type="button" className="dlab-btn subtle" disabled={busy} onClick={() => lab.scheduleWord(id, 'undo')}>撤销移出</button>}
                    {ws.paused && <button type="button" className="dlab-btn subtle" disabled={busy} onClick={() => lab.scheduleWord(id, 'undo')}>恢复</button>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="plan-card plan-table-card">
        <h3>轮次回看 · 每一轮的词都还能听</h3>
        <HistoryViewer lab={lab} />
      </div>
    </section>
  )
}

// ── Stats ───────────────────────────────────────────────────────────────────

export function StatsPanel({ lab }) {
  const state = lab.state
  const agg = useMemo(() => aggregateStats(state), [state])
  const mastery = useMemo(() => masteryStats(state), [state])
  const weekly = useMemo(() => buildWeekly(state), [state])
  const suggestion = weeklySuggestion(weekly)
  const rounds = allCompletedRounds(state)

  const byPlays = useMemo(() => {
    const groups = {}
    for (const round of rounds) {
      if (round.origin === 'voice') continue
      const label = round.plannedReplays === Infinity ? '不限时循环' : `${round.plannedReplays} 遍`
      const bucket = groups[label] || { label, resolved: 0, valid: 0, timedCorrect: 0, firstCorrect: 0 }
      for (const item of round.items) {
        if (!item.resolved) continue
        bucket.resolved += 1
        if (item.firstCorrect) bucket.firstCorrect += 1
        const valid = round.plannedReplays !== Infinity && item.audioStarted && !item.audioSuspect && !item.systemInterrupted
        if (valid) {
          bucket.valid += 1
          if (item.firstCorrect && !item.expired && !item.skipped && !item.revealed && !item.edits && !item.extraReplays && item.answerMs <= item.budgetMs) bucket.timedCorrect += 1
        }
      }
      groups[label] = bucket
    }
    return Object.values(groups)
  }, [rounds])

  const regular = agg.rows[0]
  const voiceRow = agg.rows.find(row => row.id === 'voice')
  const accentShift = regular.valid && voiceRow?.valid
    ? { regularRate: regular.timedRate, voiceRate: voiceRow.timedRate, delta: Math.round((regular.timedRate - voiceRow.timedRate) * 100), regularN: regular.valid, voiceN: voiceRow.valid }
    : null
  const pct = value => (value == null ? '—' : `${Math.round(value * 100)}%`)

  return (
    <section className="stats" aria-label="统计与每周建议">
      <div className="stats-head">
        <div>
          <p className="ctx-eyebrow">METRICS</p>
          <h2>只把独立、未提示的首答算进成绩</h2>
          <p className="dlab-lead">
            限时首次拼写正确率 = 限时内首次交答正确、未修改、未额外重听且未揭晓的题数 ÷ 本轮有效限时题数。
            超时、主动跳过计入分母；未播放、系统中断和已隔离音频排除并显示数量。分母为零显示「暂无有效题」。
          </p>
        </div>
      </div>

      <div className="stats-cards">
        <div className="stat-card">
          <span>限时首次拼写正确率</span>
          <strong>{regular.valid ? pct(regular.timedRate) : '暂无有效题'}</strong>
          <small>{regular.timedCorrect} / {regular.valid} 有效题 · 排除 {regular.excluded}</small>
        </div>
        <div className="stat-card">
          <span>普通首答正确率</span>
          <strong>{pct(regular.ordinaryRate)}</strong>
          <small>{regular.firstCorrect} / {regular.resolved} 已作答题</small>
        </div>
        <div className="stat-card">
          <span>订正率</span>
          <strong>{pct(regular.correctionRate)}</strong>
          <small>{regular.corrected} / {regular.wrong} 首答错</small>
        </div>
        <div className="stat-card">
          <span>平均首次按键</span>
          <strong>{regular.avgFirstKeyMs != null ? fmtSec(regular.avgFirstKeyMs) : '—'}</strong>
          <small>首遍开声起算 · 平均作答 {regular.avgAnswerMs != null ? fmtSec(regular.avgAnswerMs) : '—'}</small>
        </div>
        <div className="stat-card">
          <span>今日从「会拼」到「听到就能写」</span>
          <strong>{mastery.todayConversions} 词</strong>
          <small>今日独立首答通过 {mastery.todayPasses} 题 · 作答用时约 {mastery.todayMinutes} 分钟</small>
        </div>
        <div className="stat-card">
          <span>7 天后独立复测正确率</span>
          <strong>{mastery.delayedRate != null ? pct(mastery.delayedRate) : '样本不足'}</strong>
          <small>{mastery.delayedTests ? `${mastery.delayedPasses} / ${mastery.delayedTests} 词（失败后隔 ≥7 天再测）` : '还没有失败 7 天后的复测记录'}</small>
        </div>
      </div>

      <div className="stats-card">
        <h3>分组对比</h3>
        <div className="stats-table-wrap">
          <table className="stats-table">
            <thead>
              <tr><th>分组</th><th>已答</th><th>有效限时题</th><th>限时首答</th><th>普通首答</th><th>订正率</th><th>首键均值</th></tr>
            </thead>
            <tbody>
              {agg.rows.map(row => (
                <tr key={row.id}>
                  <th scope="row">{row.label}</th>
                  <td>{row.resolved}</td>
                  <td>{row.valid}<small>{row.excluded ? `（排除 ${row.excluded}）` : ''}</small></td>
                  <td className="num">{row.valid ? `${pct(row.timedRate)}` : '暂无有效题'}{row.valid > 0 && <small>{row.timedCorrect}/{row.valid}</small>}</td>
                  <td className="num">{pct(row.ordinaryRate)}<small>{row.firstCorrect}/{row.resolved}</small></td>
                  <td className="num">{pct(row.correctionRate)}</td>
                  <td className="num">{row.avgFirstKeyMs != null ? fmtSec(row.avgFirstKeyMs) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {accentShift && (
          <p className="stats-shift">
            换口音后限时首答变化：常规 {pct(accentShift.regularRate)}（{accentShift.regularN} 题）→ 换声复测 {pct(accentShift.voiceRate)}（{accentShift.voiceN} 题），
            {accentShift.delta > 0 ? `下降 ${accentShift.delta} 个百分点` : accentShift.delta < 0 ? `提升 ${Math.abs(accentShift.delta)} 个百分点` : '持平'}。
          </p>
        )}
        <p className="dlab-fineprint">练习、测试、越刷越少、直接重听写、混合乱序（目标词 / 混入词分开）与换声复测分别统计；跟写、回练、试听不进入上表。换声复测单独记录，不冲抵独立首答。</p>
      </div>

      <div className="stats-two">
        <div className="stats-card">
          <h3>按口音 · 按每词播放遍数</h3>
          <div className="stats-table-wrap">
            <table className="stats-table compact">
              <thead><tr><th>口音</th><th>已答</th><th>有效</th><th>限时首答</th><th>普通首答</th><th>平均作答</th></tr></thead>
              <tbody>
                {agg.byAccent.length === 0 && <tr><td colSpan={6}>还没有记录</td></tr>}
                {agg.byAccent.map(row => (
                  <tr key={row.accent}>
                    <th scope="row">{ACCENTS.find(acc => acc.lang === row.accent)?.label || row.accent}</th>
                    <td>{row.resolved}</td>
                    <td>{row.valid}</td>
                    <td className="num">{row.valid ? pct(row.timedCorrect / row.valid) : '—'}</td>
                    <td className="num">{pct(row.firstCorrect / row.resolved)}</td>
                    <td className="num">{row.avgAnswerMs != null ? fmtSec(row.avgAnswerMs) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="stats-table compact">
              <thead><tr><th>每词播放</th><th>已答</th><th>有效</th><th>限时首答</th><th>普通首答</th></tr></thead>
              <tbody>
                {byPlays.length === 0 && <tr><td colSpan={5}>还没有记录</td></tr>}
                {byPlays.map(row => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.resolved}</td>
                    <td>{row.valid}</td>
                    <td className="num">{row.valid ? pct(row.timedCorrect / row.valid) : '—'}</td>
                    <td className="num">{pct(row.firstCorrect / row.resolved)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="stats-card">
          <h3>每周建议</h3>
          <div className="weekly-card" data-status={suggestion.status}>
            <div className="weekly-head">
              <span className="ctx-cap">只给一个调整建议</span>
              <span className="ctx-badge">{suggestion.status === 'insufficient' ? '证据不足' : suggestion.status === 'adjust' ? '建议调整' : '维持当前计划'}</span>
            </div>
            <p>{suggestion.text}</p>
          </div>
          <details className="stats-formula">
            <summary>计算口径与排除项</summary>
            <ul>
              <li>限时首答正确：在预算内首次交答、拼写正确、未修改、未额外重听、未看答案；提前完成单独标记且计入。</li>
              <li>计入分母：超时、主动跳过；排除：未播放（音频缺失）、系统中断、已隔离音频。</li>
              <li>首键时间从首遍开声算；作答用时从计划播放结束算；暂停时间扣除；重听不重置时限。</li>
              <li>慢答：写对但作答用时超过预算的 {Math.round((lab.settings.slowRatio ?? 0.8) * 100)}%。慢而独立答对可退出本轮，另列速度建议。</li>
              <li>跟写/回练、看答案后的订正、换声复测均不抬高独立测试成绩；连续两轮没减少会建议换练法。</li>
            </ul>
          </details>
        </div>
      </div>
    </section>
  )
}

// ── Settings ────────────────────────────────────────────────────────────────

function NumField({ label, value, onChange, min, max, step = 1, suffix, hint }) {
  return (
    <label className="settings-field">
      <span>{label}</span>
      <span className="settings-input-wrap">
        <input
          type="number"
          aria-label={label}
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={event => {
            const next = Number(event.target.value)
            if (!Number.isFinite(next)) return
            onChange(Math.min(max, Math.max(min, next)))
          }}
        />
        {suffix && <i>{suffix}</i>}
      </span>
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function SettingsPanel({ lab }) {
  const settings = lab.settings
  const [confirming, setConfirming] = useState(false)

  const exportJson = () => {
    try {
      const blob = new Blob([JSON.stringify(lab.state, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'ielts-dictation-lab.json'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      lab.notify('已导出本机听写数据 JSON（只保存在本机）。', 'success')
    } catch {
      lab.notify('导出失败：浏览器不支持本地下载。', 'warn')
    }
  }

  const voiceEntries = ACCENTS.map(acc => ({ ...acc, count: lab.accentCounts?.[acc.lang] || 0 }))

  return (
    <section className="settings" aria-label="听写设置">
      <div className="settings-head">
        <p className="ctx-eyebrow">SETTINGS</p>
        <h2>本地设置 · 只保存在这台设备</h2>
        <p className="dlab-lead">声音优先播放本机离线神经语音包（美音 Jenny / 英音 Sonia / 澳音 Natasha），缺失时回退系统本地合成并在顶部标出来源；默认关闭云端生成，不上传学习历史或错词。API 密钥与本原型无关——这里没有任何密钥输入框。</p>
      </div>

      <div className="settings-grid">
        <div className="plan-card">
          <h3>本地声线</h3>
          <ul className="voice-list">
            {voiceEntries.map(acc => (
              <li key={acc.lang} data-missing={acc.count === 0}>
                <b>{acc.label}</b>
                <span>{acc.count > 0 ? `${acc.count} 个可用本地声线` : '缺失（系统未安装）'}</span>
              </li>
            ))}
          </ul>
          <p className="dlab-fineprint" aria-live="polite">
            {lab.offline?.checked
              ? (lab.offline.ready
                ? `离线神经语音包：已就绪（${lab.offline.words} 条词/句 · ${lab.offline.clips} 条音频）`
                : `离线神经语音包：不可用（${lab.offline.reason || '未就绪'}），播放会回退系统语音`)
              : '正在检查离线神经语音包…'}
            {lab.audioSource ? ` · 当前播放来源：${lab.audioSource}` : ''}
          </p>
          <p className="dlab-fineprint">
            澳音并非所有系统都自带；缺失时会明确标出，不会用其他口音冒充。换人 / 换口音复测只在有可用声线时开放。
            「同声重读」不等于换人；合成音也不是真题原音。
          </p>
          <label className="settings-field">
            <span>默认口音</span>
            <select
              aria-label="默认口音"
              value={settings.accent}
              onChange={event => lab.updateSettings({ accent: event.target.value })}
            >
              {ACCENTS.map(acc => (
                <option key={acc.lang} value={acc.lang} disabled={!lab.accentCounts?.[acc.lang] && settings.accent !== acc.lang}>
                  {acc.label}{lab.accentCounts?.[acc.lang] ? '' : ' · 缺失'}
                </option>
              ))}
            </select>
          </label>
          <label className="settings-check">
            <input type="checkbox" checked={settings.shortcuts} onChange={event => lab.updateSettings({ shortcuts: event.target.checked })} />
            <span>启用快捷键：Enter 检查/继续 · 单按 Shift 重听 · Tab 跳过 · ↓ 超时后看答案 · Alt+R 重听（Shift+Tab 始终是常规导航）</span>
          </label>
        </div>

        <div className="plan-card">
          <h3>训练默认值</h3>
          <div className="settings-fields">
            <label className="settings-field">
              <span>每轮词数</span>
              <select aria-label="默认每轮词数" value={String(settings.bankSize)} onChange={event => lab.updateSettings({ bankSize: Number(event.target.value) })}>
                {[5, 10, 20].map(n => <option key={n} value={String(n)}>{n} 词</option>)}
              </select>
            </label>
            <label className="settings-field">
              <span>默认播放遍数</span>
              <select
                aria-label="默认播放遍数"
                value={settings.plannedReplays === Infinity ? 'infinity' : String(settings.plannedReplays)}
                onChange={event => lab.updateSettings({ plannedReplays: event.target.value === 'infinity' ? Infinity : Number(event.target.value) })}
              >
                <option value="1">1 遍</option>
                <option value="2">2 遍</option>
                <option value="3">3 遍</option>
                <option value="infinity">不限时循环</option>
              </select>
            </label>
            <label className="settings-field">
              <span>默认语速</span>
              <select aria-label="默认语速" value={String(settings.rate)} onChange={event => lab.updateSettings({ rate: Number(event.target.value) })}>
                {[0.75, 0.85, 1, 1.15].map(value => <option key={value} value={String(value)}>{value.toFixed(2)}×</option>)}
              </select>
            </label>
            <label className="settings-field">
              <span>跟写默认遍数</span>
              <select aria-label="跟写默认遍数" value={String(settings.followReps)} onChange={event => lab.updateSettings({ followReps: Number(event.target.value) })}>
                {[1, 3, 5].map(value => <option key={value} value={String(value)}>{value} 遍</option>)}
              </select>
            </label>
            <label className="settings-field">
              <span>循环默认间隔</span>
              <select aria-label="循环默认间隔" value={String(settings.loopInterval)} onChange={event => lab.updateSettings({ loopInterval: Number(event.target.value) })}>
                {[0.5, 1, 2, 3, 5].map(value => <option key={value} value={String(value)}>{value} 秒</option>)}
              </select>
            </label>
          </div>
          <p className="dlab-fineprint">默认每词写对 3 遍（跟写）；间隔只影响展开跟写面板的循环与「写对重读」，不影响主轮计时。</p>
        </div>

        <div className="plan-card">
          <h3>计时预算（初始参数，可调）</h3>
          <div className="settings-fields">
            <NumField label="基准秒数" value={settings.base} min={6} max={14} step={0.5} suffix="秒" onChange={value => lab.updateSettings({ base: value })} hint="默认 10 秒" />
            <NumField label="每字符增减" value={settings.perChar} min={0.1} max={0.8} step={0.05} suffix="秒" onChange={value => lab.updateSettings({ perChar: value })} hint="以 7 个非空字符为界，默认 0.35 秒" />
            <NumField label="下限" value={settings.min} min={2} max={12} step={0.5} suffix="秒" onChange={value => lab.updateSettings({ min: value })} />
            <NumField label="上限" value={settings.max} min={8} max={24} step={1} suffix="秒" onChange={value => lab.updateSettings({ max: value })} />
            <NumField label="号码基准" value={settings.numberBase} min={0} max={10} step={0.5} suffix="秒" onChange={value => lab.updateSettings({ numberBase: value })} hint="号码按位数单独配置" />
            <NumField label="号码每位" value={settings.numberPerDigit} min={0.4} max={2.5} step={0.1} suffix="秒" onChange={value => lab.updateSettings({ numberPerDigit: value })} />
            <NumField label="慢答阈值" value={Math.round((settings.slowRatio ?? 0.8) * 100)} min={50} max={100} step={5} suffix="%" onChange={value => lab.updateSettings({ slowRatio: value / 100 })} hint="超过预算的该比例算慢答" />
          </div>
          <p className="dlab-fineprint">预算 = 基准 +（非空字符数 − 7）× 每字符秒数，限制在下限与上限之间；新设置只影响之后开始的轮次和题目。</p>
        </div>

        <div className="plan-card">
          <h3>每日预算</h3>
          <div className="settings-fields">
            <NumField label="每日总预算" value={settings.dailyBudget} min={5} max={90} step={5} suffix="分钟" onChange={value => lab.updateSettings({ dailyBudget: value })} />
            <NumField label="语境预算" value={settings.contextBudget} min={0} max={60} step={5} suffix="分钟" onChange={value => lab.updateSettings({ contextBudget: value })} hint="先留语境时间，余下给孤词" />
          </div>
          <p className="dlab-fineprint">修改只影响预算展示与每周建议，不会阻止加练或自动清空积压。</p>

          <h3 className="plan-subhead">云端生成与模型 API</h3>
          <p className="dlab-fineprint">
            当前版本仅本地运行：不调用任何模型或语音 API，也不上传学习记录。推荐排序在本地完成；「复制给 AI」只写剪贴板。
            公共模型可用于人工审核后的合成小样，但不代表拥有真题或词典录音的分发权；本原型未接入该能力。
          </p>

          <h3 className="plan-subhead">数据</h3>
          <div className="settings-data-actions">
            <button type="button" className="dlab-btn subtle" onClick={exportJson}>导出本机数据 JSON</button>
            <button type="button" className="dlab-btn subtle" onClick={() => { lab.updateSettings({ ...DEFAULT_SETTINGS }); lab.notify('已恢复默认参数。', 'success') }}>恢复默认参数</button>
            {!confirming ? (
              <button type="button" className="dlab-btn ghost" onClick={() => setConfirming(true)}>清空本机听写数据…</button>
            ) : (
              <>
                <button type="button" className="dlab-btn danger" onClick={() => { lab.resetAll(); setConfirming(false) }}>确认清空（不可恢复）</button>
                <button type="button" className="dlab-btn ghost" onClick={() => setConfirming(false)}>取消</button>
              </>
            )}
          </div>
          <p className="dlab-fineprint">数据存在此浏览器的 localStorage（键：{`irl-dictation-lab-v1`}）。清空不会影响其他雅思模块的数据。</p>
        </div>
      </div>
    </section>
  )
}

