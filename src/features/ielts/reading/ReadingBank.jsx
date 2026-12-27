import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Notice, Select, TextInput } from '../components/ui.jsx'
import {
  CEFR_LEVELS, MARK_LABEL, MARK_TONE, READING_MARKS, TOPIC_LABEL, bankFacets, computeUserWordCounts,
  englishGloss, filterReadingBank, formatForms, ipaDisplay, readingOverview, recommendationScore,
} from '../domain/readingBank.js'
import { TRAINING_MODES } from '../domain/vocabSession.js'
import { HETERONYM_WORDS } from '../domain/bankAudit.js'
import { speakReadingWord, stopReadingSpeech } from './speak.js'
import VocabTrainer from './VocabTrainer.jsx'
import './reading.css'

const PAGE_SIZE = 24
const SORTS = [
  ['recommended', '综合推荐'],
  ['freq', '通用词频'],
  ['awl', 'AWL 子表'],
  ['alpha', '字母顺序'],
]
const SOURCES = [['all', '全部来源'], ['ielts', '雅思标签'], ['awl', 'AWL 学术词'], ['atlas', '带例句与搭配']]
const MARKS_FILTER = [
  ['all', '全部状态'],
  ['unmarked', '未标记'],
  ['queued', '复习队列中'],
  ['favorites', '我的收藏'],
  ['paused', '已暂停复习'],
  ['fuzzy', '模糊'],
  ['new', '陌生'],
  ['known', '已掌握'],
]
const STORAGE_VIEW_KEY = 'irl-reading-bank-view-v1'
const HETERONYM_SET = new Set(HETERONYM_WORDS)
const LEGACY_IPA_RE = /[ә^]/

function loadViewPrefs() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_VIEW_KEY) || 'null')
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function saveViewPrefs(prefs) {
  try { sessionStorage.setItem(STORAGE_VIEW_KEY, JSON.stringify(prefs)) } catch { /* ignore */ }
}

function audioBadgeText(status) {
  if (status === 'offline') return '离线音频'
  if (status === 'system-fallback') return '系统语音（离线缺失）'
  if (status === 'system') return '系统语音'
  if (status === 'error') return '播放失败'
  return ''
}

function IpaTags({ entry }) {
  const info = ipaDisplay(entry)
  if (!info.primary) return <span className="rb-ipa">暂无音标</span>
  if (LEGACY_IPA_RE.test(info.primary.value)) {
    return <span className="rb-ipa text-warning" title="该词回落到旧版 ECDICT 音标，可能含编码错误，待人工校对">旧音标待审</span>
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

function SourceLine({ entry }) {
  const parts = [entry.atlas ? '释义/例句/搭配：Word Atlas contributors — CC BY 4.0（已修改）' : '释义：ECDICT（MIT）']
  if (entry.wn) parts.push('英文释义/近义：WordNet 3.0')
  if (entry.ext) parts.push('例句/搭配：本项目原创')
  if (entry.tat) parts.push('例句：Tatoeba（CC BY 2.0 FR）')
  parts.push(entry.atlas ? '音标：Word Atlas（英/美）' : '音标：ipa-dict en_US（MIT）')
  if (entry.awl) parts.push('词表：Coxhead AWL')
  if (entry.bnc || entry.frq) parts.push(`通用语料词频 BNC ${entry.bnc || '—'} / COCA ${entry.frq || '—'}（非雅思考频）`)
  return <p className="text-[10px] leading-4 text-fg-faint">{parts.join(' · ')}</p>
}

function WordDetails({ entry, scoreInfo }) {
  const forms = formatForms(entry.forms)
  const senses = Array.isArray(entry.senses) ? entry.senses : []
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-surface-mid p-2.5 text-[11px] leading-5">
      {senses.length > 1 && (
        <div>
          <p className="font-bold text-fg">义项</p>
          <ul className="mt-0.5 space-y-0.5 text-fg-muted">
            {senses.map((sense, index) => (
              <li key={index}>{sense.p ? <b className="text-fg">{sense.p} </b> : null}{sense.z || sense.e}</li>
            ))}
          </ul>
        </div>
      )}
      {entry.ex?.length > 0 && (
        <div>
          <p className="font-bold text-fg">例句</p>
          {entry.ex.map((ex, index) => (
            <div key={index} className="mt-1">
              <p className="text-fg-muted">{ex.e}</p>
              {ex.z && <p className="text-fg-faint">{ex.z}</p>}
            </div>
          ))}
        </div>
      )}
      {entry.col?.length > 0 && (
        <div>
          <p className="font-bold text-fg">搭配</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {entry.col.map((col, index) => (
              <span key={index} className="rb-chip"><b>{col.p}</b>{col.z ? <small>{col.z}</small> : null}</span>
            ))}
          </div>
        </div>
      )}
      {(entry.syn?.length > 0 || entry.ant?.length > 0) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {entry.syn?.length > 0 && <p className="text-fg-muted"><b className="text-fg">近义{entry.wn && !entry.atlas ? '（WordNet，待辨析）' : ''}：</b>{entry.syn.join('、')}</p>}
          {entry.ant?.length > 0 && <p className="text-fg-muted"><b className="text-fg">反义：</b>{entry.ant.join('、')}</p>}
        </div>
      )}
      {entry.fam?.length > 0 && <p className="text-fg-muted"><b className="text-fg">词族：</b>{entry.fam.join('、')}</p>}
      {entry.tip && <p className="text-fg-muted"><b className="text-fg">辨析：</b>{entry.tip}</p>}
      {forms && <p className="text-fg-muted"><b className="text-fg">词形：</b>{forms}</p>}
      {scoreInfo?.reasons?.length > 0 && (
        <p className="text-fg-faint"><b className="text-fg">推荐权重（{scoreInfo.score}）：</b>{scoreInfo.reasons.map(r => `${r.label} ${r.points >= 0 ? '+' : ''}${r.points}`).join(' · ')}</p>
      )}
      <SourceLine entry={entry} />
    </div>
  )
}

function WordCard({
  entry, mark, favorite, queued, paused, hidden, userCount, scoreInfo,
  onReveal, onMark, onToggleFavorite, onTogglePaused, onToggleQueued, onSpeak,
}) {
  const gloss = englishGloss(entry)
  const isHeteronym = HETERONYM_SET.has(entry.w)
  return (
    <article className="rb-card flex h-full flex-col rounded-xl border border-border-soft bg-surface p-3" data-mark={mark || ''}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="text-base font-extrabold text-fg">{entry.w}</h3>
            <IpaTags entry={entry} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {entry.awl ? <Badge tone="accent">AWL {entry.awl}</Badge> : null}
            {entry.ielts ? <Badge>雅思</Badge> : null}
            {entry.cefr ? <Badge tone="info">{entry.cefr}</Badge> : null}
            {entry.topic ? <Badge>{TOPIC_LABEL[entry.topic] || entry.topic}</Badge> : null}
            {userCount > 0 ? <Badge tone="warning" title="该词在你已记录的阅读错题中出现次数">错题 ×{userCount}</Badge> : null}
            {isHeteronym ? <Badge tone="warning" title="多音/异读词：当前单音播报，请按词性确认重音">多音词</Badge> : null}
            {mark ? <Badge tone={MARK_TONE[mark]}>{MARK_LABEL[mark]}</Badge> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" className="rb-icon" aria-label={`朗读 ${entry.w}`} title="朗读（离线音频优先，缺失时回退系统语音）" onClick={() => onSpeak(entry.w)}>▶</button>
          <button type="button" className="rb-icon" aria-label={favorite ? `取消收藏 ${entry.w}` : `收藏 ${entry.w}`} aria-pressed={favorite} title={favorite ? '已收藏（仅书签，不删除学习记录）' : '收藏到书签'} onClick={() => onToggleFavorite(entry)}>{favorite ? '★' : '☆'}</button>
        </div>
      </div>

      {hidden ? (
        <button type="button" className="rb-hidden mt-2 w-full rounded-lg border border-dashed border-border-soft px-3 py-2 text-left text-xs text-fg-faint hover:border-border-strong" onClick={() => onReveal(entry.w)}>释义已遮住 · 点击显示</button>
      ) : (
        <div className="mt-2 flex-1">
          <p className="text-xs font-semibold leading-5 text-accent">{entry.zh}</p>
          {gloss ? <p className="mt-0.5 text-[11px] leading-5 text-fg-muted">{gloss}</p> : null}
          <details className="rb-more mt-1">
            <summary className="cursor-pointer text-[11px] text-fg-faint">例句、搭配与词族</summary>
            <WordDetails entry={entry} scoreInfo={scoreInfo} />
          </details>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {READING_MARKS.map(level => (
          <button
            key={level}
            type="button"
            className="rb-mark"
            data-level={level}
            aria-pressed={mark === level}
            title={level === 'known' ? '已掌握：记录水平并移出自动复习队列' : `${MARK_LABEL[level]}：自动加入间隔复习`}
            onClick={() => onMark(entry, mark === level ? null : level)}
          >{MARK_LABEL[level]}</button>
        ))}
        <span className="ml-auto flex items-center gap-1">
          {queued && !paused && (
            <button type="button" className="rb-queue-pill" data-active="true" title="已在复习队列，点击暂停复习" onClick={() => onTogglePaused?.(entry)}>复习中 · 暂停</button>
          )}
          {paused && (
            <button type="button" className="rb-queue-pill" data-paused="true" title="已暂停复习，点击恢复" onClick={() => onTogglePaused?.(entry)}>已暂停</button>
          )}
          {!queued && !paused && (
            <button type="button" className="rb-queue-pill" title="手动加入间隔复习（独立于收藏）" onClick={() => onToggleQueued?.(entry, true)}>＋复习</button>
          )}
        </span>
      </div>
    </article>
  )
}

export default function ReadingBank({
  bank,
  readingState,
  query,
  setQuery,
  records = [],
  replacements = [],
  dictationWeakWords = [],
  onMark,
  onMarkMany,
  onToggleFavorite,
  onTogglePaused,
  onToggleQueued,
  linkedWords = [],
  sourceNote,
  initialMode = 'browse',
}) {
  const saved = useMemo(() => loadViewPrefs(), [])
  const [source, setSource] = useState(saved.source || 'all')
  const [topic, setTopic] = useState(saved.topic || 'all')
  const [cefr, setCefr] = useState(saved.cefr || 'all')
  const [awl, setAwl] = useState(saved.awl || 'all')
  const [markFilter, setMarkFilter] = useState(saved.markFilter || 'all')
  const [sort, setSort] = useState(saved.sort || 'freq')
  const [filtersOpen, setFiltersOpen] = useState(!!saved.filtersOpen)
  const [hideAll, setHideAll] = useState(false)
  const [revealed, setRevealed] = useState({})
  const [page, setPage] = useState(Number(saved.page) || 0)
  const [mode, setMode] = useState(initialMode || saved.mode || 'browse')
  const [budgetMinutes, setBudgetMinutes] = useState(Number(saved.budgetMinutes) || 10)
  const [sampleMastered, setSampleMastered] = useState(saved.sampleMastered !== false)
  const [accent, setAccent] = useState(saved.accent || 'en-GB')
  const [audioStatus, setAudioStatus] = useState('')

  useEffect(() => {
    if (initialMode && initialMode !== 'browse') setMode(initialMode)
  }, [initialMode])

  useEffect(() => {
    saveViewPrefs({ source, topic, cefr, awl, markFilter, sort, filtersOpen, page, mode, budgetMinutes, sampleMastered, accent })
  }, [source, topic, cefr, awl, markFilter, sort, filtersOpen, page, mode, budgetMinutes, sampleMastered, accent])

  useEffect(() => () => stopReadingSpeech(), [])

  const byWord = useMemo(() => new Map((bank || []).map(entry => [entry.w, entry])), [bank])
  const userCounts = useMemo(() => computeUserWordCounts(records), [records])
  const list = useMemo(
    () => (bank ? filterReadingBank(bank, { query, source, topic, cefr, awl, mark: markFilter, sort }, readingState, { userCounts }) : []),
    [bank, query, source, topic, cefr, awl, markFilter, sort, readingState, userCounts],
  )
  const facets = useMemo(() => bankFacets(bank || []), [bank])
  const overview = useMemo(() => readingOverview(bank || [], readingState), [bank, readingState])
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const visible = list.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE)

  // Reset to page 0 only when filter inputs change (not on initial mount restoration).
  const filterKey = `${query}|${source}|${topic}|${cefr}|${awl}|${markFilter}|${sort}`
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  useEffect(() => {
    if (prevFilterKey !== filterKey) {
      setPrevFilterKey(filterKey)
      setPage(0)
    }
  }, [filterKey, prevFilterKey])

  if (!bank) return <Notice tone="info">正在载入阅读词库…</Notice>

  const favorites = new Set(readingState.favorites)
  const queuedSet = new Set(readingState.autoQueued)
  const reveal = word => setRevealed(previous => ({ ...previous, [word]: true }))
  const linkedEntries = linkedWords.map(item => byWord.get(item.word)).filter(Boolean)
  const activeExtraFilters = [source !== 'all', topic !== 'all', cefr !== 'all', awl !== 'all'].filter(Boolean).length
  const handleSpeak = word => speakReadingWord(word, { accent, rate: 0.9, onStatus: status => setAudioStatus(status) })

  return (
    <div className="space-y-3">
      {/* Compact mode selector: Browse + 4 training modes */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="阅读词汇训练模式">
          {TRAINING_MODES.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={mode === item.id}
              onClick={() => setMode(item.id)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${mode === item.id ? 'border-accent-border bg-accent-soft text-accent' : 'border-border-soft bg-surface text-fg-muted hover:border-border-strong'}`}
            >
              {item.label}
              {item.id === 'weak' && overview.queued > 0 ? ` (${overview.queued})` : ''}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-faint">
          <div className="w-[104px] shrink-0">
            <Select value={accent} onChange={e => setAccent(e.target.value)} aria-label="朗读口音" className="py-1 text-[11px]">
              <option value="en-GB">英音 UK</option>
              <option value="en-US">美音 US</option>
              <option value="en-AU">澳音 AU</option>
            </Select>
          </div>
          {audioStatus && <Badge tone={audioStatus === 'offline' ? 'success' : audioStatus === 'error' ? 'danger' : 'warning'}>{audioBadgeText(audioStatus)}</Badge>}
        </div>
      </div>

      {mode !== 'browse' ? (
        <VocabTrainer
          mode={mode}
          bank={bank}
          filteredEntries={list}
          readingState={readingState}
          records={records}
          replacements={replacements}
          dictationWeakWords={dictationWeakWords}
          budgetMinutes={budgetMinutes}
          setBudgetMinutes={setBudgetMinutes}
          sampleMastered={sampleMastered}
          setSampleMastered={setSampleMastered}
          accent={accent}
          onMark={onMark}
          onToggleFavorite={onToggleFavorite}
          onTogglePaused={onTogglePaused}
          onExit={() => setMode('browse')}
        />
      ) : (
        <>
          {linkedWords.length > 0 && (
            <div className="rounded-xl border border-border-soft bg-surface px-3 py-2 text-[11px] leading-5 text-fg-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><b className="text-fg">阅读复盘错词关联：</b>{linkedWords.length} 个词库词</span>
                <Button variant="subtle" className="py-1 text-[11px]" onClick={() => onMarkMany?.(linkedEntries, 'new')}>全部标为陌生</Button>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {linkedWords.map(item => (
                  <button key={item.word} type="button" className="rb-chip rb-chip-hit" title="查看这个词" onClick={() => setQuery(item.word)}>{item.word}{item.count > 1 ? ` ×${item.count}` : ''}</button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-border-soft bg-surface p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[180px] flex-1">
                <TextInput value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索英文、中文、例句或搭配" aria-label="搜索阅读词库" />
              </div>
              <div className="w-[126px] shrink-0">
                <Select value={markFilter} onChange={event => setMarkFilter(event.target.value)} aria-label="标记筛选">
                  {MARKS_FILTER.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </div>
              <div className="w-[116px] shrink-0">
                <Select value={sort} onChange={event => setSort(event.target.value)} aria-label="排序方式">
                  {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
              </div>
              <Button variant={filtersOpen || activeExtraFilters ? 'subtle' : 'ghost'} className="text-xs" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(v => !v)}>
                筛选{activeExtraFilters ? ` (${activeExtraFilters})` : ''}
              </Button>
              <Button variant={hideAll ? 'primary' : 'subtle'} className="text-xs" aria-pressed={hideAll} onClick={() => { setHideAll(value => !value); setRevealed({}) }}>{hideAll ? '释义已遮住' : '遮住释义'}</Button>
              <Button variant="subtle" className="text-xs" disabled={!list.length} onClick={() => setMode('quick')}>开始自测</Button>
            </div>
            {filtersOpen && (
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border-soft pt-2 sm:grid-cols-4">
                <Select value={source} onChange={event => setSource(event.target.value)} aria-label="词库来源">
                  {SOURCES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Select>
                <Select value={topic} onChange={event => setTopic(event.target.value)} aria-label="主题分类">
                  <option value="all">全部主题</option>
                  {facets.topics.map(item => <option key={item} value={item}>{TOPIC_LABEL[item] || item}</option>)}
                </Select>
                <Select value={cefr} onChange={event => setCefr(event.target.value)} aria-label="CEFR 等级">
                  <option value="all">全部等级</option>
                  {CEFR_LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
                </Select>
                <Select value={awl} onChange={event => setAwl(event.target.value)} aria-label="AWL 子表">
                  <option value="all">AWL 全部子表</option>
                  {Array.from({ length: 10 }, (_, i) => i + 1).map(n => <option key={n} value={String(n)}>AWL 子表 {n}</option>)}
                </Select>
              </div>
            )}
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-faint">
              <span>共 {overview.total} 词 · 筛选出 <b className="text-fg-muted">{list.length}</b> 词 · 掌握 {overview.known} · 模糊 {overview.fuzzy} · 陌生 {overview.new} · 复习队列 {overview.queued} · 收藏 {overview.favorites}</span>
              <span>{sort === 'recommended' ? '综合推荐 = AWL + 雅思标签 + 通用词频 + 个人错词 + 未掌握加权' : sort === 'freq' ? '通用词频：BNC / COCA 较靠前者（非雅思考频）' : ''}</span>
            </div>
          </div>

          {list.length === 0 ? (
            <Notice tone="warning">没有匹配的词。可以换关键词、重置筛选，或在“词块库”自定义导入。</Notice>
          ) : (
            <>
              <div className="grid gap-2.5 md:grid-cols-2">
                {visible.map(entry => (
                  <WordCard
                    key={entry.w}
                    entry={entry}
                    mark={readingState.marks[entry.w]?.level || ''}
                    favorite={favorites.has(entry.w)}
                    queued={queuedSet.has(entry.w)}
                    paused={!!readingState.paused[entry.w]}
                    hidden={hideAll && !revealed[entry.w]}
                    userCount={userCounts[entry.w] || 0}
                    scoreInfo={recommendationScore(entry, { reading: readingState, userCounts })}
                    onReveal={reveal}
                    onMark={onMark}
                    onToggleFavorite={onToggleFavorite}
                    onTogglePaused={onTogglePaused}
                    onToggleQueued={onToggleQueued}
                    onSpeak={handleSpeak}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
                <span>第 {current + 1} / {pages} 页 · 按 {SORTS.find(([value]) => value === sort)?.[1]} 排序</span>
                <div className="flex items-center gap-2">
                  <Button variant="subtle" className="text-xs" disabled={current === 0} onClick={() => setPage(current - 1)}>上一页</Button>
                  <Button variant="subtle" className="text-xs" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</Button>
                </div>
              </div>
            </>
          )}

          <p className="text-[10px] leading-4 text-fg-faint">
            {sourceNote || '词库来源：ECDICT（MIT）· AWL（Coxhead 2000）· Word Atlas contributors — CC BY 4.0（已修改：合并词头并补入 B1+ 词、去音标斜杠、拆分搭配）· ipa-dict en_US（MIT）· WordNet 3.0 · Tatoeba（CC BY 2.0 FR）· 原创例句与搭配'}
          </p>
        </>
      )}
    </div>
  )
}
