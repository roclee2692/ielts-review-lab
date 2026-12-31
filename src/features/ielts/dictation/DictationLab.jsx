import { readSpeedCheckpoint } from '../pages/speedResume.js'
import { useIelts } from '../context/IeltsContext.jsx'
import { reviewTerms } from '../domain/bulkReview.js'
import ClassicDictationPage from '../pages/ClassicDictationPage.jsx'
import SpeedDictation from '../pages/SpeedDictation.jsx'
import { useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useDictationLab } from './useDictationLab.js'
import { accentVoices } from './audio.js'
import RoundView from './RoundView.jsx'
import SettlementView from './SettlementView.jsx'
import WordShelf from './WordShelf.jsx'
import RoundHistory from './RoundHistory.jsx'
import { IdleView, PlanPanel, SettingsPanel, StatsPanel } from './Panels.jsx'
import { PairPanel, SentencePanel } from './PracticeExtras.jsx'
import { RhythmControls } from './Rhythm.jsx'
import { stopListening } from './AccentButtons.jsx'
import './dictation.css'
import './desk.css'
import './workbench.css'

const HOOK_OPTIONS = { autoStart: false }
const ACCENTS = [
  { value: 'en-US', label: '美音 · Jenny' },
  { value: 'en-GB', label: '英音 · Sonia' },
  { value: 'en-AU', label: '澳音 · Natasha' },
]

/**
 * 听写训练工作台：词表 / 记录为主页，练法与单项收进一个紧凑菜单。
 * 开练后只呈现当前任务；进行中的分轮只挂 RoundView，结算留在结算页，
 * 返回词表时归档；经典快速/键盘/发音专项按 surface 单区嵌入。
 */
export default function DictationLab() {
  const lab = useDictationLab(HOOK_OPTIONS)
  const navigate = useNavigate()
  const { allRecords } = useIelts()
  const reviewWords = useMemo(() => reviewTerms(allRecords || []), [allRecords])
  const [homeTab, setHomeTab] = useState('shelf')
  const [panel, setPanel] = useState(null)
  const [speedLaunch, setSpeedLaunch] = useState(null)
  const [speedLive, setSpeedLive] = useState(false)
  const [resumeSpeed, setResumeSpeed] = useState(readSpeedCheckpoint)
  const [menuOpen, setMenuOpen] = useState(false)
  const [shelfSeed] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('irl-shelf-selection-v1')) }
    catch { return null }
  })
  const shelfSeedRef = useRef(shelfSeed)
  const menuRef = useRef(null)
  const deskRef = useRef(null)
  const speedSeqRef = useRef(0)

  const active = lab.activeRound
  const live = active?.stage === 'answering'
  const settled = !!active && !live
  const preserveListPosition = live && active.cursor > 0
  const accent = ACCENTS.some(item => item.value === lab.settings?.accent) ? lab.settings.accent : 'en-US'
  const rate = Number.isFinite(Number(lab.settings?.rate)) ? Number(lab.settings.rate) : 1
  const voiceName = (() => {
    const voices = lab.voices || []
    const direct = accentVoices(accent, voices)[0]?.name
    if (direct) return direct
    for (const fallback of ['en-US', 'en-GB', 'en-AU']) {
      const found = accentVoices(fallback, voices)[0]?.name
      if (found) return found
    }
    return ''
  })()

  const silence = useCallback(() => {
    try { stopListening?.() } catch { /* ignore audio stop errors */ }
    try { lab.stopAudio?.() } catch { /* ignore engine stop errors */ }
  }, [lab])

  const closeMenu = useCallback(() => setMenuOpen(false), [])

  useEffect(() => {
    if (!menuOpen) return undefined
    const outside = event => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false)
    }
    const escape = event => { if (event.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('click', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('click', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menuOpen])

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return undefined
    const cls = 'desk-dictation-live'
    document.body.classList.toggle(cls, live || speedLive)
    return () => document.body.classList.remove(cls)
  }, [live, speedLive])

  useLayoutEffect(() => {
    // The app shell owns scrolling. A long round must not leave the next
    // screen scrolled past the toolbar. Preserve a restored list's current row.
    if (preserveListPosition) return
    let owner = deskRef.current?.parentElement
    while (owner) {
      if (owner.scrollTop > 0) owner.scrollTop = 0
      owner = owner.parentElement
    }
  }, [homeTab, panel, live, settled, speedLive, speedLaunch?.key, preserveListPosition])

  useEffect(() => {
    if (live) {
      setPanel(null)
      // Ending an unanswered redo must lead to the shelf with its resume action.
      setHomeTab('shelf')
    }
  }, [live])

  const goHome = useCallback(tab => {
    silence()
    if (lab.activeRound?.stage === 'settled') lab.endAndSave?.()
    lab.clearNotice?.()
    setPanel(null)
    setSpeedLaunch(null)
    setSpeedLive(false)
    setResumeSpeed(readSpeedCheckpoint())
    setHomeTab(tab === 'history' ? 'history' : 'shelf')
  }, [lab, silence])

  const openPanel = useCallback(next => {
    silence()
    setSpeedLaunch(null)
    setSpeedLive(false)
    setResumeSpeed(readSpeedCheckpoint())
    if (lab.activeRound?.stage === 'settled') lab.endAndSave()
    lab.clearNotice?.()
    setPanel(next || null)
  }, [lab, silence])

  const handleTab = useCallback(tab => {
    if (!tab || tab === 'train') {
      lab.clearNotice?.()
      setPanel(null)
      return
    }
    openPanel(tab)
  }, [lab, openPanel])

  const handleShelfPage = useCallback(page => {
    if (page !== 'due') return
    silence()
    lab.clearNotice?.()
    navigate('/ielts/dictation?drill=due')
  }, [lab, navigate, silence])

  const rememberShelf = useCallback(snapshot => {
    shelfSeedRef.current = snapshot
    try { sessionStorage.setItem('irl-shelf-selection-v1', JSON.stringify(snapshot)) }
    catch { /* The in-memory selection still works when storage is full. */ }
  }, [])

  const handleStart = useCallback((entries, mode) => {
    silence()
    setMenuOpen(false)
    lab.clearNotice?.()
    const raw = Array.isArray(entries)
      ? entries
      : Array.isArray(entries?.entries)
        ? entries.entries
        : Array.isArray(entries?.items)
          ? entries.items
          : []
    const list = raw.map(item => {
      if (typeof item === 'string') {
        const word = item.trim()
        return word ? { id: word.toLowerCase(), word, meaning: '', category: '' } : null
      }
      if (!item || typeof item !== 'object') return null
      const word = String(item.word ?? item.say ?? item.key ?? '').trim()
      if (!word) return null
      return {
        ...item,
        id: item.id ?? item.wordId ?? word.toLowerCase(),
        word,
        meaning: item.meaning ?? '',
        category: item.category ?? '',
      }
    }).filter(Boolean)
    if (!list.length) return
    const label = typeof mode === 'string' && mode ? mode : '练习'
    if (label === '练习' || label === '测试' || label === 'practice' || label === 'test') {
      setPanel(null)
      setSpeedLaunch(null)
      setSpeedLive(false)
      lab.startFromShelf?.(list, label === '测试' || label === 'test' ? 'test' : 'practice')
      return
    }
    const speedMode = label === '快速练习' ? '练习' : (label === '学习' || label === '连续' ? label : '练习')
    const items = list.map(entry => ({
      id: entry.id,
      say: entry.word,
      key: entry.key || entry.word,
      meaning: entry.meaning ?? '',
      category: entry.category ?? '',
    }))
    setPanel(null)
    setSpeedLive(false)
    speedSeqRef.current += 1
    setSpeedLaunch({
      key: `shelf-${speedSeqRef.current}`,
      launch: { items, mode: speedMode, title: '筛选词表' },
    })
  }, [lab, silence])

  const handleSpeedLive = useCallback(value => {
    setSpeedLive(!!value)
    if (value) lab.clearNotice?.()
  }, [lab])

  const choosePanel = next => {
    closeMenu()
    openPanel(next)
  }

  const notice = lab.notice
  const suppressSavedNotice = !!notice && lab.saveError && notice.tone === 'success' && /保存/.test(notice.text || '')
  const visibleNotice = notice && !suppressSavedNotice ? notice : null
  const inlineNotice = visibleNotice?.tone === 'success' ? visibleNotice : null
  const toastNotice = visibleNotice && visibleNotice.tone !== 'success' ? visibleNotice : null
  const dismissNotice = () => { if (lab.notice) lab.clearNotice?.() }

  const body = live ? (
    <RoundView lab={lab} />
  ) : panel === 'keys' ? (
    <ClassicDictationPage key="keys" surface="keys" />
  ) : panel === 'speed' ? (
    <ClassicDictationPage key="speed" surface="speed" onLiveChange={handleSpeedLive} />
  ) : panel === 'pronounce' ? (
    <ClassicDictationPage key="pronounce" surface="speed" onLiveChange={handleSpeedLive} initialTab="发音专项" />
  ) : panel === 'idle' ? (
    <IdleView lab={lab} onTab={handleTab} />
  ) : panel === 'plan' ? (
    <PlanPanel lab={lab} />
  ) : panel === 'settings' ? (
    <SettingsPanel lab={lab} />
  ) : panel === 'sentence' ? (
    <SentencePanel lab={lab} />
  ) : panel === 'pairs' ? (
    <PairPanel lab={lab} />
  ) : panel === 'stats' ? (
    <StatsPanel lab={lab} />
  ) : speedLaunch ? (
    <div className={`desk-speed-direct${speedLive ? ' is-live' : ''}`}>
      <SpeedDictation
        key={speedLaunch.key}
        launch={speedLaunch.launch}
        onFinish={()=>goHome('history')}
        accent={accent}
        rate={rate}
        voiceName={voiceName}
        onLiveChange={handleSpeedLive}
      />
    </div>
  ) : settled ? (
    <SettlementView lab={lab} onTab={handleTab} />
  ) : homeTab === 'history' ? (
    <RoundHistory lab={lab} onStart={handleStart} />
  ) : (
    <WordShelf
      lab={lab}
      onStart={handleStart}
      reviewWords={reviewWords}
      onPage={handleShelfPage}
      initial={shelfSeedRef.current || undefined}
      remember={rememberShelf}
    />
  )

  return (
    <div
      ref={deskRef}
      className={`dlab desk${live || speedLive ? ' is-live' : ''}`}
      onClickCapture={dismissNotice}
      onKeyDownCapture={dismissNotice}
      onInputCapture={dismissNotice}
      onChangeCapture={dismissNotice}
    >
      {!live && !speedLive && (
        <header className="desk-top">
          <div className="desk-heading">
            <h1>听写</h1>
            <nav className="desk-tabs" aria-label="听写首页">
            <button
              type="button"
              className="desk-tab"
              aria-current={!panel && homeTab === 'shelf' ? 'page' : undefined}
              onClick={() => goHome('shelf')}
            >词表</button>
            <button
              type="button"
              className="desk-tab"
              aria-current={!panel && homeTab === 'history' ? 'page' : undefined}
              onClick={() => goHome('history')}
            >记录</button>
            </nav>
            {inlineNotice && (
              <div className="desk-inline-notice" role="status" aria-live="polite">
                <span title={inlineNotice.text}>{inlineNotice.text}</span>
                <button type="button" aria-label="关闭提示" onClick={() => lab.clearNotice?.()}>×</button>
              </div>
            )}
          </div>
          <div className="desk-controls">
            {!['speed','keys','pronounce'].includes(panel) && <label className="desk-accent">
              <span>口音</span>
              <select
                aria-label="听写口音"
                value={lab.settings?.randomAccent ? 'random' : accent}
                onChange={event => {
                  silence()
                  const value = event.target.value
                  lab.updateSettings(value === 'random'
                    ? { randomAccent: true }
                    : { randomAccent: false, accent: value })
                }}
              >
                {ACCENTS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                <option value="random">逐词随机</option>
              </select>
            </label>}
            <RhythmControls />
            <div className={`desk-menu${menuOpen ? ' is-open' : ''}`} ref={menuRef}>
              <button
                type="button"
                className="desk-menu-toggle"
                aria-haspopup="true"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(open => !open)}
              >练法 / 单项</button>
              <div className="desk-menu-pop">
                <div className="desk-menu-group" role="group" aria-label="练法">
                  <span className="desk-menu-title">练法</span>
                  <button type="button" onClick={() => choosePanel('speed')}>快速连续听写</button>
                  <button type="button" onClick={() => choosePanel('keys')}>键盘听写</button>
                  <button type="button" onClick={() => choosePanel('pronounce')}>发音专项</button>
                </div>
                <div className="desk-menu-group" role="group" aria-label="单项">
                  <span className="desk-menu-title">单项</span>
                  <button type="button" onClick={() => choosePanel('idle')}>手动分轮</button>
                  <button type="button" onClick={() => choosePanel('sentence')}>句子填空</button>
                  <button type="button" onClick={() => choosePanel('pairs')}>相近词辨音</button>
                  <button type="button" onClick={() => choosePanel('stats')}>统计</button>
                  <button type="button" onClick={() => choosePanel('plan')}>复习计划</button>
                  <button type="button" onClick={() => choosePanel('settings')}>设置</button>
                </div>
              </div>
            </div>
          </div>
        </header>
      )}

      {lab.saveError && (
        <div className="dlab-save-error" role="alert">
          <span>保存失败：当前现场仍保留在本页内存里，请先不要关闭或刷新。</span>
          <button type="button" className="dlab-btn subtle" onClick={() => lab.retrySave()}>重试保存</button>
        </div>
      )}

      {!live && !speedLive && !panel && !settled && !speedLaunch && resumeSpeed && (
        <div className="desk-resume">
          <span>{resumeSpeed.mode} · {resumeSpeed.title || resumeSpeed.source} · 第 {resumeSpeed.open[0]?.num ?? Math.min(resumeSpeed.cursor + 1, resumeSpeed.items.length)} / {resumeSpeed.items.length} 词</span>
          <button className="dlab-btn subtle" onClick={() => {
            silence()
            lab.clearNotice?.()
            setSpeedLaunch({key:'resume-' + resumeSpeed.runAt, launch:{resume:true}})
          }}>继续上次</button>
        </div>
      )}
      <div className="desk-body">{body}</div>

      {toastNotice && (
        <div className={`dlab-toast tone-${toastNotice.tone || 'info'}`} role="status" aria-live="polite">
          <span>{toastNotice.text}</span>
          <button type="button" aria-label="关闭提示" onClick={() => lab.clearNotice()}>×</button>
        </div>
      )}
    </div>
  )
}
