import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Notice, Select, TextInput } from '../components/ui.jsx'
import { rootClassLabel } from '../domain/readingBank.js'
import './reading.css'

const PAGE_SIZE = 36
const CLASSES = [['all', '全部'], ['root', '词根'], ['prefix', '前缀'], ['suffix', '后缀']]

function classGroup(item) {
  if (item.c === 'root') return 'root'
  if (item.c === 'prefix') return 'prefix'
  return 'suffix'
}

export default function RootsPanel({ roots, onLookup }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [page, setPage] = useState(0)

  const list = useMemo(() => {
    const needle = String(query || '').trim().toLowerCase()
    return (roots || []).filter(item => {
      if (group !== 'all' && classGroup(item) !== group) return false
      if (!needle) return true
      return [item.r, item.m, item.o, item.f, ...(item.ex || []), ...(item.h || [])].some(value => String(value || '').toLowerCase().includes(needle))
    })
  }, [roots, query, group])
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const visible = list.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE)

  useEffect(() => { setPage(0) }, [query, group])

  if (!roots) return <Notice tone="info">正在载入词根词缀表…</Notice>

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_150px]">
        <TextInput value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索词根、含义或例词（如 spect、-tion、life）" aria-label="搜索词根词缀" />
        <Select value={group} onChange={event => setGroup(event.target.value)} aria-label="词根词缀类别">
          {CLASSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
      </div>
      <p className="text-[11px] text-fg-faint">共 {roots.length} 条 · 当前 {list.length} 条 · 来源 ECDICT wordroot.txt（MIT）。点例词可直接跳到阅读词库查看该词。</p>

      {list.length === 0 ? <Notice tone="warning">没有匹配的词根或词缀。</Notice> : (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visible.map(item => (
              <article key={item.r} className="rounded-xl border border-border-soft bg-surface p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-extrabold text-fg">{item.r}</h3>
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge tone={classGroup(item) === 'root' ? 'accent' : 'info'}>{rootClassLabel(item.c)}</Badge>
                    {item.o ? <Badge>{item.o}</Badge> : null}
                  </div>
                </div>
                <p className="mt-1.5 text-xs font-semibold leading-5 text-fg-muted">{item.m}</p>
                {item.f ? <p className="mt-1 text-[11px] leading-5 text-fg-faint">{item.f.trim()}</p> : null}
                {item.ex?.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.ex.map(word => {
                      const hit = (item.h || []).includes(String(word).toLowerCase())
                      return hit
                        ? <button key={word} type="button" className="rb-chip rb-chip-hit" title="在阅读词库中查看" onClick={() => onLookup(String(word).toLowerCase())}>{word}</button>
                        : <span key={word} className="rb-chip">{word}</span>
                    })}
                  </div>
                )}
              </article>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
            <span>第 {current + 1} / {pages} 页</span>
            <div className="flex items-center gap-2">
              <Button variant="subtle" className="text-xs" disabled={current === 0} onClick={() => setPage(current - 1)}>上一页</Button>
              <Button variant="subtle" className="text-xs" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</Button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
