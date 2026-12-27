import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useIelts } from '../context/IeltsContext.jsx'
import { loadState as loadDictationState } from '../dictation/store.js'
import { IELTS_KEYS, loadIeltsValue } from '../../../services/storage/IeltsStore.js'
import { ABILITIES, abilityLabel, buildAbilityProfile } from '../domain/learningModel.js'
import { Badge, Button, Notice } from '../components/ui.jsx'
import './reading.css'

const TONE = { known: 'success', fuzzy: 'warning', new: 'danger', pass: 'success', assisted: 'info', slow: 'warning', fail: 'danger', used: 'accent', unseen: 'neutral' }
const PAGE = 30
const WORD_COLS = ['reading', 'listening', 'spelling', 'writing', 'context']

function Metric({ label, value, hint, tone = 'accent' }) {
  const color = { accent: 'text-accent', success: 'text-success', danger: 'text-danger', warning: 'text-warning' }[tone] || 'text-accent'
  return (
    <div className="rounded-xl border border-border-soft bg-surface p-3">
      <p className="text-[10px] font-semibold text-fg-faint">{label}</p>
      <p className={`mt-1 text-lg font-extrabold tracking-tight ${color}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[10px] leading-4 text-fg-faint">{hint}</p>}
    </div>
  )
}

export default function AbilityProfile() {
  const { vocabState, drillState } = useIelts()
  const dictationState = useMemo(() => loadDictationState(), [])
  const speedState = useMemo(() => loadIeltsValue(IELTS_KEYS.speed, null), [])
  const profile = useMemo(
    () => buildAbilityProfile({ reading: vocabState.reading, drillState, dictationState, speedState }),
    [vocabState.reading, drillState, dictationState, speedState],
  )
  const [limit, setLimit] = useState(PAGE)
  const { wordCounts, grammar, context, dimensions, recommendations, words } = profile
  const shown = words.slice(0, limit)
  const empty = wordCounts.tracked === 0 && grammar.attempts === 0 && context.attempts === 0 && profile.writing.attempts === 0
  const pct = rate => (rate == null ? '—' : `${Math.round(rate * 100)}%`)

  if (empty) {
    return (
      <Notice tone="info" title="还没有能力记录">
        先到“阅读词库”标记几个词、完成一轮听写，或在“写作训练 → 语法与句子”做几道题。之后这里会按六维真实证据（阅读识义 / 听力辨认 / 拼写速度 / 主动调用 / 语法应用 / 语境理解）分别汇总，不展示虚构百分比。
      </Notice>
    )
  }

  return (
    <div className="space-y-4">
      {/* 6 real-evidence dimension tiles */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {dimensions.map(dim => (
          <Metric
            key={dim.id}
            label={dim.label}
            value={dim.observed > 0 ? (dim.metric || `${dim.observed} 条`) : '未测'}
            tone={dim.observed > 0 ? (dim.id === 'reading' ? 'success' : dim.id === 'spelling' && profile.summary.spellingFail > 0 ? 'warning' : 'accent') : 'accent'}
            hint={
              dim.observed > 0
                ? `${dim.sufficient ? `基于 ${dim.observed} 条独立记录` : `样本不足（${dim.observed}/${dim.minSample || 5}，仅供参考）`}${dim.note ? ` · ${dim.note}` : ''}`
                : '暂无实测记录'
            }
          />
        ))}
      </div>

      <section className="rounded-xl border border-border-soft bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">下一步练什么</h3>
          <span className="text-[10px] text-fg-faint">只根据真实错题与能力缺口推荐（例如：读得出、听得懂但拼错 → 只推拼写）</span>
        </div>
        {recommendations.length === 0 ? (
          <p className="mt-2 text-xs text-fg-muted">目前没有需要优先补的缺口。做一轮新听写、语境题或写作句子后，这里会更新建议。</p>
        ) : (
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            {recommendations.map(item => (
              <div key={item.id} className="rb-rec flex items-start justify-between gap-3 rounded-lg border border-border-soft bg-surface-mid p-3" data-tone={item.tone}>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-fg">{item.title}</p>
                  <p className="mt-1 text-[11px] leading-5 text-fg-muted">{item.detail}</p>
                </div>
                <Link to={item.to} className="btn-ghost shrink-0 text-xs">{item.action} →</Link>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border-soft bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">单词能力矩阵</h3>
          <span className="text-[10px] text-fg-faint">追踪 {wordCounts.tracked} 词 · 主动写作已用 {wordCounts.writing.used} 词</span>
        </div>
        <p className="mt-1 text-[11px] leading-5 text-fg-muted">同一词在各维度独立记录；没有测过的维度显示“未测”，并标出针对性推荐训练方式。</p>
        <div className="mt-3 overflow-x-auto">
          <div className="min-w-[680px]">
            <div className="grid grid-cols-[minmax(0,1fr)_repeat(5,72px)_148px] gap-2 border-b border-border-soft pb-1.5 text-[10px] font-semibold text-fg-faint">
              <span>词</span>
              {WORD_COLS.map(col => {
                const ab = ABILITIES.find(item => item.id === col)
                return <span key={col} className="text-center" title={ab?.hint}>{ab?.label}</span>
              })}
              <span>针对建议</span>
            </div>
            {shown.map(entry => (
              <div key={entry.word} className="grid grid-cols-[minmax(0,1fr)_repeat(5,72px)_148px] items-center gap-2 border-b border-border-soft py-1.5 last:border-b-0">
                <span className="min-w-0 truncate">
                  <b className="text-xs font-bold text-fg">{entry.word}</b>
                  {entry.zh && <span className="ml-1.5 text-[10px] text-fg-faint">{entry.zh.slice(0, 14)}</span>}
                  {entry.latencyMs != null && <span className="ml-1.5 font-mono text-[9px] text-fg-faint">{(entry.latencyMs / 1000).toFixed(1)}s</span>}
                </span>
                {WORD_COLS.map(col => {
                  const status = entry.abilities[col]
                  return (
                    <span key={col} className="text-center">
                      <Badge tone={TONE[status] || 'neutral'}>{abilityLabel(col, status)}</Badge>
                    </span>
                  )
                })}
                <span className="truncate text-[10px] text-fg-muted">{entry.recommendedMode || '—'}</span>
              </div>
            ))}
          </div>
        </div>
        {words.length > limit && (
          <div className="mt-2 text-center">
            <Button variant="subtle" className="text-xs" onClick={() => setLimit(value => value + PAGE)}>显示更多（还有 {words.length - limit} 词）</Button>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border-soft bg-surface p-3.5">
        <h3 className="text-sm font-bold text-fg">语法专题掌握（含首次作答率）</h3>
        {grammar.attempts === 0 ? (
          <p className="mt-2 text-xs text-fg-faint">还没有语法作答记录。去“写作训练 → 语法与句子”做几题后，这里会按专题显示正确率。</p>
        ) : (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {grammar.byTopic.filter(row => row.attempts > 0).map(row => (
              <div key={row.topic} className="rounded-lg bg-surface-mid p-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <b className="text-fg">{row.topicTitle}</b>
                  <span className="text-fg-muted">
                    {row.firstAttempts
                      ? `首答 ${row.firstCorrect}/${row.firstAttempts}（${pct(row.firstRate)}）${row.attempts !== row.firstAttempts ? ` · 含重刷 ${row.correct}/${row.attempts}（${pct(row.practiceRate)}）` : ''}`
                      : `${row.correct} / ${row.attempts} 题 · ${pct(row.practiceRate)}`}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-strong">
                  <div className={`h-full rounded-full ${row.rate >= 0.7 ? 'bg-success' : 'bg-warning'}`} style={{ width: `${Math.round((row.rate || 0) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
