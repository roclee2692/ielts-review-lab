import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './StudyText.css'
import {
  tokenize, resolveGloss, findFocusRange, isAutoMarked, normalizeWord, lookupCandidates, parseGlossEntry,
  readStudyState, toggleStudyFavorite, setStudyKnown, isStudyFavorite, isStudyKnown,
} from './studyWords.js'

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)) }

/**
 * Inline post-exam study text: glossed words are lightweight spans (event
 * delegation, one tooltip node) — no button per word. Dragging to select
 * text stays normal; a click without drag pins the tooltip and never
 * propagates to a playback parent. No lookup/network/speech on mount.
 * Optional annotations (exam highlights / selection notes) wrap text
 * without replacing gloss, known, favorite or focus-highlight markup.
 */
export default function StudyText({ text, glossary, markWords = false, focusText = '', annotations = [] }) {
  const rootRef = useRef(null)
  const dragRef = useRef(null) // {x,y}
  const [study, setStudy] = useState(() => { try { return readStudyState() } catch { return { favorites: [], known: new Set() } } })
  const [hoverWord, setHoverWord] = useState(null) // resolved + anchor el
  const [pinnedWord, setPinnedWord] = useState(null)
  const [activeNote, setActiveNote] = useState(null)
  const knownSet = study.known

  const normMap = useMemo(() => {
    const m = new Map()
    if (glossary && typeof glossary === 'object') for (const k of Object.keys(glossary)) m.set(normalizeWord(k), k)
    return m
  }, [glossary])
  const cacheRef = useRef(new Map())
  const resolve = useCallback((surface) => {
    const cache = cacheRef.current
    if (cache.__g !== glossary) { cache.clear(); cache.__g = glossary }
    const cacheKey = normalizeWord(surface)
    if (cache.has(cacheKey)) return cache.get(cacheKey)
    let r = null
    for (const cand of lookupCandidates(surface)) {
      const rawKey = normMap.get(cand)
      if (rawKey) { const p = parseGlossEntry(glossary?.[rawKey]); if (p) { r = { key: rawKey, surface: cacheKey, ...p }; break } }
    }
    cache.set(cacheKey, r)
    return r
  }, [glossary, normMap])

  const cleanAnnotations = useMemo(() => {
    const src = typeof text === 'string' ? text : ''
    const list = Array.isArray(annotations) ? annotations : []
    const out = []
    list.forEach((ann, idx) => {
      if (!ann || typeof ann !== 'object') return
      const start = Number(ann.start)
      const end = Number(ann.end)
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > src.length || end <= start) return
      if (ann.kind !== 'mark' && ann.kind !== 'note') return
      const color = typeof ann.color === 'string' && /^#[0-9a-f]{6}$/i.test(ann.color) ? ann.color : ''
      if (ann.kind === 'mark' && !color) return
      out.push({
        key: String(ann.key ?? `${ann.kind}:${idx}:${start}-${end}`),
        kind: ann.kind,
        start,
        end,
        color,
        note: ann.kind === 'note' ? String(ann.note ?? '').trim() : '',
      })
    })
    return out
  }, [text, annotations])

  const segments = useMemo(() => {
    const src = typeof text === 'string' ? text : ''
    const tokens = tokenize(src)
    const focus = findFocusRange(src, focusText)
    const breaks = new Set([0, src.length])
    for (const t of tokens) { breaks.add(t.start); breaks.add(t.end) }
    if (focus) { breaks.add(focus[0]); breaks.add(focus[1]) }
    for (const ann of cleanAnnotations) { breaks.add(ann.start); breaks.add(ann.end) }
    const sorted = [...breaks].sort((a, b) => a - b)
    const out = []
    for (let i = 0; i + 1 < sorted.length; i++) {
      const s = sorted[i]; const e = sorted[i + 1]
      if (e <= s) continue
      const tok = tokens.find(t => s >= t.start && s < t.end) || null
      const slice = src.slice(s, e)
      const resolved = tok?.isWord ? resolve(slice) : null
      // Only whole-token word slices carry gloss identity; sub-token focus
      // slices inherit the full token's gloss so clicks still resolve.
      const tokenResolved = tok?.isWord ? resolve(tok.text) : null
      out.push({
        key: `${s}-${e}`, text: slice, start: s, end: e,
        isWord: !!tok?.isWord, resolved: tokenResolved || resolved,
        inFocus: !!focus && s >= focus[0] && e <= focus[1],
        annotations: cleanAnnotations.filter((ann) => ann.start <= s && ann.end >= e),
      })
    }
    return out
  }, [text, focusText, resolve, cleanAnnotations])

  const active = pinnedWord || hoverWord

  const suppressFocusRef = useRef(false)
  const closeAll = useCallback(() => { setPinnedWord(null); setHoverWord(null); setActiveNote(null) }, [])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && (pinnedWord || hoverWord || activeNote)) {
        e.preventDefault(); closeAll()
        if (pinnedWord) {
          // Return focus to the source word without reopening via its focus handler.
          suppressFocusRef.current = true
          try { pinnedWord?.el?.focus?.() } catch { /* noop */ }
          setTimeout(() => { suppressFocusRef.current = false }, 0)
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [pinnedWord, hoverWord, activeNote, closeAll])

  useEffect(() => {
    if (activeNote && !cleanAnnotations.some((ann) => ann.key === activeNote.key && ann.note)) {
      setActiveNote(null)
    }
  }, [cleanAnnotations, activeNote])

  const wordFromEvent = (e) => {
    const el = e.target?.closest?.('[data-study-word]')
    if (!el || !rootRef.current?.contains(el)) return null
    const key = el.getAttribute('data-study-word')
    const resolved = resolve(key)
    if (!resolved) return null
    return { el, resolved }
  }
  const hasActiveSelection = () => {
    try { const s = window.getSelection?.(); return !!s && !s.isCollapsed && String(s).length > 0 } catch { return false }
  }

  const onMouseOver = (e) => {
    if (pinnedWord || dragRef.current || hasActiveSelection()) return
    const w = wordFromEvent(e)
    setHoverWord(w ? { el: w.el, resolved: w.resolved, key: w.resolved.key } : null)
  }
  const onMouseLeave = () => { if (!pinnedWord) setHoverWord(null) }
  const onFocus = (e) => {
    if (suppressFocusRef.current) return
    const w = wordFromEvent(e)
    if (w) setHoverWord({ el: w.el, resolved: w.resolved, key: w.resolved.key })
  }
  const onBlur = (e) => {
    if (!pinnedWord && !rootRef.current?.contains(e.relatedTarget)) setHoverWord(null)
  }
  const onPointerDown = (e) => {
    dragRef.current = { x: e.clientX || 0, y: e.clientY || 0 }
    const w = wordFromEvent(e)
    if (w) e.stopPropagation() // click must not trigger playback parent; selection still works
  }
  const onClick = (e) => {
    const w = wordFromEvent(e)
    if (!w) return
    e.stopPropagation()
    e.preventDefault?.()
    // drag-select that moved: leave selection alone, don't pin
    const d = dragRef.current
    const moved = d ? Math.hypot((e.clientX || 0) - d.x, (e.clientY || 0) - d.y) : 0
    dragRef.current = null
    if (moved > 6 || hasActiveSelection()) return
    setPinnedWord(prev => (prev?.resolved?.key === w.resolved.key ? null : { el: w.el, resolved: w.resolved, key: w.resolved.key }))
  }
  const onPointerUp = () => { /* keep dragRef until click decides */ setTimeout(() => { dragRef.current = null }, 0) }
  const onKeyDown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const w = wordFromEvent(e)
    if (!w) return
    e.preventDefault(); e.stopPropagation()
    setPinnedWord(prev => (prev?.resolved?.key === w.resolved.key ? null : { el: w.el, resolved: w.resolved, key: w.resolved.key }))
  }

  const toggleNote = (e, ann) => {
    e.preventDefault?.()
    e.stopPropagation()
    const el = e.currentTarget
    setActiveNote((prev) => (prev?.key === ann.key ? null : { key: ann.key, note: ann.note, el }))
  }

  const onToggleFavorite = () => {
    if (!active) return
    const next = toggleStudyFavorite(active.resolved)
    setStudy(next)
  }
  const onToggleKnown = () => {
    if (!active) return
    const k = normalize(active.resolved.key)
    const next = setStudyKnown(active.resolved, !knownSet.has(k))
    setStudy(next)
  }
  function normalize(v) { return String(v || '').toLowerCase() }

  // tooltip geometry (single node, absolute inside relative root)
  const tipStyle = useMemo(() => {
    if (!active?.el || typeof active.el.getBoundingClientRect !== 'function') return { visibility: 'hidden' }
    const root = rootRef.current
    const r = active.el.getBoundingClientRect()
    const rootRect = root?.getBoundingClientRect?.()
    const baseLeft = rootRect ? r.left - rootRect.left + (root?.scrollLeft || 0) : r.left
    const baseTop = rootRect ? r.bottom - rootRect.top + (root?.scrollTop || 0) : r.bottom
    const width = 240
    const maxLeft = Math.max(0, (rootRect?.width || width) - width)
    return { left: clamp(baseLeft, 0, maxLeft), top: Math.max(0, baseTop + 6) }
  }, [active])

  const noteStyle = useMemo(() => {
    if (!activeNote?.el || typeof activeNote.el.getBoundingClientRect !== 'function') return { visibility: 'hidden' }
    const root = rootRef.current
    const r = activeNote.el.getBoundingClientRect()
    const rootRect = root?.getBoundingClientRect?.()
    const baseLeft = rootRect ? r.left - rootRect.left + (root?.scrollLeft || 0) : r.left
    const baseTop = rootRect ? r.bottom - rootRect.top + (root?.scrollTop || 0) : r.bottom
    const width = 260
    const maxLeft = Math.max(0, (rootRect?.width || width) - width)
    return { left: clamp(baseLeft, 0, maxLeft), top: Math.max(0, baseTop + 6) }
  }, [activeNote])

  const activeNoteAnn = activeNote
    ? cleanAnnotations.find((ann) => ann.key === activeNote.key && ann.note)
    : null

  if (!text) return null

  return (
    <span
      ref={rootRef}
      className="studytext"
      onMouseOver={onMouseOver}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {segments.map(seg => {
        const focusNode = seg.inFocus
          ? <mark className="studytext-focus" data-focus="1">{seg.text}</mark>
          : seg.text
        let node
        if (!seg.isWord) {
          node = seg.inFocus
            ? <mark key={seg.key} className="studytext-focus" data-focus="1">{seg.text}</mark>
            : seg.text
        } else {
          const res = seg.resolved
          const marked = markWords && res && isAutoMarked(res, knownSet)
          const known = res && isStudyKnown(study, res.key)
          const fav = res && isStudyFavorite(study, res.key)
          if (!res) {
            node = seg.inFocus
              ? <mark key={seg.key} className="studytext-focus" data-focus="1">{seg.text}</mark>
              : <span key={seg.key}>{focusNode}</span>
          } else {
            node = (
              <span
                key={seg.key}
                className={`studytext-word${marked ? ' is-marked' : ''}${known ? ' is-known' : ''}${fav ? ' is-fav' : ''}`}
                data-study-word={res.key}
                data-gloss-key={res.key}
                tabIndex={0}
                role="button"
                aria-label={`${seg.text}：${res.zh}`}
                title={res.zh}
              >
                {focusNode}
                {fav ? <span className="studytext-star" aria-hidden="true">★</span> : null}
              </span>
            )
          }
        }
        if (seg.annotations.length === 0) return node
        return seg.annotations.reduceRight((child, ann) => {
          const isNote = ann.kind === 'note'
          const showNoteBtn = isNote && ann.note && seg.start === ann.start
          const cls = 'studytext-annot'
            + (isNote ? ' is-note' : ' is-mark')
            + (!isNote && seg.inFocus ? ' is-focus' : '')
            + (isNote && ann.note ? ' has-note' : '')
          const style = isNote ? undefined : { '--study-ann-color': ann.color }
          return (
            <span
              key={`${seg.key}:${ann.key}`}
              className={cls}
              style={style}
              data-study-annot={ann.kind}
              title={isNote && ann.note ? ann.note : undefined}
            >
              {child}
              {showNoteBtn ? (
                <button
                  type="button"
                  className="studytext-note-btn"
                  aria-label="查看标注笔记"
                  aria-expanded={activeNote?.key === ann.key}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => toggleNote(e, ann)}
                />
              ) : null}
            </span>
          )
        }, node)
      })}
      {active ? (
        <span
          className="studytext-tip"
          role="dialog"
          aria-label={`${active.resolved.surface} 释义`}
          style={tipStyle}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="studytext-tip-head">
            <strong>{active.resolved.key}</strong>
            {active.resolved.ipa ? <span className="studytext-ipa">/{active.resolved.ipa.replace(/^\//, '').replace(/\/$/, '')}/</span> : null}
            {active.resolved.band >= 2 ? <span className="studytext-band">{active.resolved.band === 3 ? '较难词' : '学术词'}</span> : null}
          </span>
          <span className="studytext-zh">{active.resolved.zh}</span>
          <span className="studytext-tip-actions">
            <button type="button" className="studytext-btn" aria-pressed={isStudyFavorite(study, active.resolved.key)} onClick={onToggleFavorite}>
              {isStudyFavorite(study, active.resolved.key) ? '★ 已收藏 · 取消收藏' : '☆ 收藏'}
            </button>
            <button type="button" className="studytext-btn" aria-pressed={isStudyKnown(study, active.resolved.key)} onClick={onToggleKnown}>
              {isStudyKnown(study, active.resolved.key) ? '已认识 ✓（取消）' : '已认识'}
            </button>
            <button type="button" className="studytext-btn studytext-btn-close" aria-label="关闭释义" onClick={closeAll}>✕</button>
          </span>
        </span>
      ) : null}
      {activeNoteAnn ? (
        <span
          className="studytext-note-pop"
          role="note"
          aria-label="标注笔记"
          style={noteStyle}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
        >
          <span className="studytext-note-text">{activeNoteAnn.note}</span>
          <button
            type="button"
            className="studytext-note-close"
            aria-label="关闭标注笔记"
            onClick={(e) => { e.stopPropagation(); setActiveNote(null) }}
          >×</button>
        </span>
      ) : null}
    </span>
  )
}

/** Accessible glossary panel for post-exam review. Props: { glossary }. */
export function StudyLexicon({ glossary } = {}) {
  const [study, setStudy] = useState(() => { try { return readStudyState() } catch { return { favorites: [], known: new Set() } } })
  const [, force] = useState(0)
  useEffect(() => { setStudy(readStudyState()) }, [])
  const items = study.favorites
  const toggleFav = (word) => {
    const resolved = resolveGloss(glossary, word) || { key: word, zh: items.find(f => f.word === word)?.zh || '', ipa: items.find(f => f.word === word)?.ipa || '', band: 0, surface: word }
    setStudy(toggleStudyFavorite(resolved)); force(x => x + 1)
  }
  const toggleKnown = (word) => {
    const resolved = resolveGloss(glossary, word) || { key: word, zh: items.find(f => f.word === word)?.zh || '', ipa: items.find(f => f.word === word)?.ipa || '', band: 0, surface: word }
    setStudy(setStudyKnown(resolved, !study.known.has(word))); force(x => x + 1)
  }
  return (
    <section className="study-lexicon" aria-label="生词本">
      <h3 className="study-lexicon-title">生词本（最近收藏）</h3>
      {items.length === 0 ? (
        <p className="study-lexicon-empty">尚未收藏单词。在原文中点击单词并选择「收藏」后会出现在这里。</p>
      ) : (
        <ul className="study-lexicon-list">
          {items.map(item => {
            const glossed = resolveGloss(glossary, item.word)
            const zh = glossed?.zh || item.zh
            const ipa = glossed?.ipa || item.ipa
            const known = study.known.has(item.word)
            return (
              <li key={item.word} className="study-lexicon-item">
                <span className="study-lexicon-word">{item.word}</span>
                {ipa ? <span className="studytext-ipa">/{String(ipa).replace(/^\//, '').replace(/\/$/, '')}/</span> : null}
                {zh ? <span className="study-lexicon-zh">{zh}</span> : null}
                <label className="study-lexicon-known">
                  <input type="checkbox" checked={known} onChange={() => toggleKnown(item.word)} aria-label={`已认识 ${item.word}`} />
                  已认识
                </label>
                <button type="button" className="studytext-btn" onClick={() => toggleFav(item.word)} aria-label={`移除收藏 ${item.word}`}>移除收藏</button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
