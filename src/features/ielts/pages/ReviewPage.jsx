import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useIelts, useReviewQueue } from '../context/IeltsContext.jsx'
import { applyReadingMark, normalizeReadingState, toggleReadingPaused } from '../domain/readingBank.js'
import { removeWeak } from '../domain/sentenceTraining.js'
import { Badge, Button, EmptyState, Notice, PageHeader, Panel, SectionTitle, StatTile } from '../components/ui.jsx'

const KIND_LABEL = { mistake: '错题', replacement: '替换', vocab: '词块', reading: '阅读词', grammar: '语法', writing: '句子' }
const KIND_TONE = { mistake: 'danger', replacement: 'accent', vocab: 'info', reading: 'success', grammar: 'warning', writing: 'accent' }
const GRADE_LABEL = { again: '忘了', hard: '模糊', good: '记住', easy: '很熟' }
const GRADE_KEYS = ['again', 'hard', 'good', 'easy']

export default function ReviewPage() {
  const { vocabState, gradeReviewItem, promoteReviewEntry, updateVocab, updateDrillState } = useIelts()
  const queue = useReviewQueue()
  const [params] = useSearchParams()
  const [causeFilter, setCauseFilter] = useState(() => params.get('cause') || '')
  const [revealed, setRevealed] = useState({})
  const [focusKey, setFocusKey] = useState('')
  const [message, setMessage] = useState('')

  const visibleDue = causeFilter
    ? queue.due.filter(item => item.kind !== 'mistake' ? false : item.cause === causeFilter)
    : queue.due

  const activeItem = visibleDue.find(item => item.key === focusKey) || visibleDue[0] || null

  const grade = useCallback((item, value) => {
    gradeReviewItem(item, value)
    // 阅读词：记住/很熟 → 已掌握并按掌握调整调度；忘了/模糊 → 模糊保留在队列。
    if (item.kind === 'reading') {
      const reading = normalizeReadingState(vocabState.reading)
      const snap = reading.items[item.sourceId]
      if (snap) updateVocab({ reading: applyReadingMark(reading, snap, value === 'good' || value === 'easy' ? 'known' : 'fuzzy') })
    }
    // 语法/句子错题：记住或很熟后移出待复测队列；忘了或模糊则保留继续复测。
    if (item.kind === 'grammar' || item.kind === 'writing') {
      if (value === 'good' || value === 'easy') updateDrillState(previous => removeWeak(previous, item.key))
    }
    setMessage(`已记录“${item.title}”：${GRADE_LABEL[value]}。下次到期日已写入本地计划。`)
  }, [gradeReviewItem, vocabState.reading, updateVocab, updateDrillState])

  const pauseReading = useCallback(item => {
    const reading = normalizeReadingState(vocabState.reading)
    updateVocab({ reading: toggleReadingPaused(reading, reading.items[item.sourceId] || item.sourceId) })
    promoteReviewEntry('reading', item.sourceId)
    setMessage(`已暂停“${item.title}”的自动复习，可随时在阅读词库恢复。`)
  }, [vocabState.reading, updateVocab, promoteReviewEntry])

  // Keyboard flow: Space/Enter reveals the active card, 1-4 grades it immediately.
  useEffect(() => {
    const onKeyDown = event => {
      if (!activeItem) return
      const tag = event.target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.metaKey || event.ctrlKey || event.altKey) return
      if (!revealed[activeItem.key] && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault()
        setRevealed(previous => ({ ...previous, [activeItem.key]: true }))
        return
      }
      if (revealed[activeItem.key] && ['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault()
        grade(activeItem, GRADE_KEYS[Number(event.key) - 1])
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeItem, revealed, grade])

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="SPACED REVIEW"
        title="今日复习"
        description="统一队列 · 支持键盘操作（Space/Enter 显示答案，1 忘了 · 2 模糊 · 3 记住 · 4 很熟）。"
        actions={<Link to="/ielts/mistakes" className="btn-ghost text-xs">查看错题库</Link>}
      />

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-6">
        <StatTile label="今天到期" value={queue.totalDue} tone={queue.totalDue ? 'danger' : 'success'} />
        <StatTile label="错题" value={queue.counts.mistake} tone="danger" hint="按错因分组" />
        <StatTile label="替换对" value={queue.counts.replacement} tone="accent" />
        <StatTile label="收藏词块" value={queue.counts.vocab} tone="info" />
        <StatTile label="阅读词" value={queue.counts.reading} tone="success" hint="待巩固 / 自动复习" />
        <StatTile label="语法 / 句子" value={queue.counts.grammar + queue.counts.writing} tone="accent" hint="错题复测" />
      </div>

      {message && <Notice tone="success">{message}</Notice>}

      {queue.mistakeGroups.length > 0 && (
        <Panel>
          <SectionTitle title="错因复练计划" hint="今天到期的错题，按错因聚合" />
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setCauseFilter('')} className={`rounded-full border px-3 py-1.5 text-xs ${!causeFilter ? 'border-accent-border bg-accent-soft text-accent' : 'border-border-soft bg-surface text-fg-muted'}`}>全部错因</button>
            {queue.mistakeGroups.map(group => (
              <button key={group.cause} onClick={() => setCauseFilter(group.cause)} className={`rounded-full border px-3 py-1.5 text-xs ${causeFilter === group.cause ? 'border-danger/50 bg-danger/10 text-danger' : 'border-border-soft bg-surface text-fg-muted'}`}>
                {group.cause} · {group.count}
              </button>
            ))}
          </div>
        </Panel>
      )}

      {visibleDue.length === 0 ? (
        <EmptyState icon="✓" title="今天没有到期内容" action={<><Link to="/ielts/mistakes" className="btn-ghost text-xs">去错题库</Link><Link to="/ielts/vocab?tab=reading" className="btn-primary text-xs">去阅读词库</Link></>}>
          标记模糊/陌生词、收入替换库或产生错题后，会自动进入今天的复习队列。
        </EmptyState>
      ) : (
        <div className="space-y-2.5">
          {visibleDue.map(item => {
            const isActive = activeItem?.key === item.key
            return (
              <Panel key={item.key} className={isActive ? 'border-accent-border' : ''}>
                <div className="flex flex-wrap items-start justify-between gap-3" onClick={() => setFocusKey(item.key)}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={KIND_TONE[item.kind]}>{KIND_LABEL[item.kind]}</Badge>
                      {item.cause && <Badge tone="warning">{item.cause}</Badge>}
                      <span className="text-[10px] text-fg-faint">{item.context}</span>
                      {isActive && <Badge tone="info">当前快捷键目标</Badge>}
                    </div>
                    <p className="mt-2 text-sm font-semibold leading-6 text-fg">{item.prompt}</p>
                    {!revealed[item.key] && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <Button variant="subtle" className="text-xs" onClick={() => { setFocusKey(item.key); setRevealed(previous => ({ ...previous, [item.key]: true })) }}>先回忆，显示答案</Button>
                        {item.kind === 'reading' && <Button variant="ghost" className="text-xs" onClick={() => pauseReading(item)}>暂停复习</Button>}
                      </div>
                    )}
                    {revealed[item.key] && (
                      <div className="mt-2.5 rounded-xl border border-success/25 bg-success/5 p-3">
                        <p className="text-[10px] font-bold text-success">答案 / 复习要点</p>
                        <p className="mt-1 whitespace-pre-wrap text-xs leading-6 text-fg-muted">{item.answer || '未保存答案'}</p>
                        {item.reflection && <p className="mt-2 border-t border-border-soft pt-2 text-[11px] leading-5 text-fg-faint">上次反思：{item.reflection}</p>}
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          {GRADE_KEYS.map((value, index) => (
                            <Button key={value} variant={value === 'good' ? 'primary' : 'subtle'} className="text-xs" onClick={() => grade(item, value)}>
                              {GRADE_LABEL[value]}<span aria-hidden="true" className="ml-1 opacity-60">{index + 1}</span>
                            </Button>
                          ))}
                          {item.kind === 'reading' && <Button variant="ghost" className="text-xs" onClick={() => pauseReading(item)}>暂停复习</Button>}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </Panel>
            )
          })}
        </div>
      )}

      <Panel>
        <SectionTitle title="接下来" hint={`${queue.upcoming.length} 项已安排`} />
        {queue.upcoming.length === 0 ? <p className="text-xs text-fg-faint">还没有未来复习项。</p> : (
          <div className="space-y-1.5">
            {queue.upcoming.slice(0, 12).map(item => (
              <div key={item.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 truncate text-fg-muted"><Badge tone={KIND_TONE[item.kind]}>{KIND_LABEL[item.kind]}</Badge> {item.title}</span>
                <span className="font-mono text-[10px] text-fg-faint">{item.schedule.dueDate}</span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  )
}
