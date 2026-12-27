import LegacyView from './LegacyView.jsx'
import ClassicDictationPage from '../pages/ClassicDictationPage.jsx'
import { useEffect, useState } from 'react'
import { useDictationLab } from './useDictationLab.js'
import RoundView from './RoundView.jsx'
import SettlementView from './SettlementView.jsx'
import { IdleView, PlanPanel, SettingsPanel, StatsPanel } from './Panels.jsx'
import { PairPanel, SentencePanel } from './PracticeExtras.jsx'
import './dictation.css'

const TABS = [
  { id: 'train', label: '训练' },
  { id: 'plan', label: '复习计划' },
  { id: 'sentence', label: '句子填空' },
  { id: 'pairs', label: '相近词辨音' },
  { id: 'stats', label: '统计' },
  { id: 'settings', label: '设置' },
]

/**
 * IELTS Review Lab · 听写训练重设计
 * 首屏默认进入列表练习；练习 / 测试 / 结算 / 跟写 / 换声复测共用同一份
 * 本机记录。个人离线音频优先。
 */
export default function DictationLab() {
  const lab = useDictationLab()
  const [legacy,setLegacy]=useState(false)
  const [classic,setClassic]=useState(false)
  const [tab, setTab] = useState('train')
  const exitLegacy=()=>{setLegacy(false);setClassic(false);setTab('train')}
  const closeLegacy=()=>{lab.stopAudio();exitLegacy()}
  const active = lab.activeRound
  const live = !!active && active.stage === 'answering'
  const phase = live ? 'live' : active ? 'settled' : 'idle'

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, behavior: 'auto' })
    } catch {
      window.scrollTo(0, 0)
    }
  }, [tab, phase])

  return (
    <div className={`dlab${live ? ' is-live' : ''}`}>
      <button className="dlab-btn" onClick={()=>{
        if(classic)setClassic(false)
        else if(legacy)closeLegacy()
        else { lab.pauseForPreview();lab.stopAudio();setLegacy(true) }
      }}>{classic?'返回我的词表':legacy?'返回分轮听写':'我的词表与经典记录'}</button>
      {!legacy && (
        <label className="dlab-voice-pick">口音 <select aria-label="听写口音" className="dlab-btn"
          value={lab.settings.randomAccent?'random':lab.settings.accent}
          onChange={e=>lab.updateSettings(e.target.value==='random'?{randomAccent:true}:{randomAccent:false,accent:e.target.value})}>
          <option value="en-US">美音 · Jenny</option>
          <option value="en-GB">英音 · Sonia</option>
          <option value="en-AU">澳音 · Natasha</option>
          <option value="random">逐词随机</option>
        </select></label>
      )}
      {!legacy && (
        <small className="dlab-voice-source">
          {lab.offline?.checked
            ? (lab.offline.ready ? `离线音频 ${lab.offline.words} 条（缺口回退系统语音）` : '离线音频不可用 · 使用系统语音')
            : '正在检查离线音频…'}
          {lab.audioSource ? ` · 当前：${lab.audioSource}` : ''}
          {live ? ' · 切换从下一词生效' : ''}
        </small>
      )}
      {lab.saveError && (
        <div className="dlab-save-error" role="alert">
          <span>保存失败：当前现场仍保留在本页内存里，请先不要关闭或刷新。</span>
          <button type="button" className="dlab-btn subtle" onClick={() => lab.retrySave()}>重试保存</button>
        </div>
      )}

      {!live && !legacy && (
        <header className="dlab-head">
          <div className="dlab-brand">
            <span className="dlab-logo" aria-hidden="true"><i /><i /><i /><i /><i /></span>
            <div>
              <p className="dlab-eyebrow">IELTS REVIEW LAB · DICTATION LAB</p>
              <h1>听写训练 <span>练 · 测 · 跟写</span></h1>
            </div>
          </div>
          <nav className="dlab-tabs" aria-label="听写训练子页面">
            {TABS.map(item => (
              <button
                key={item.id}
                type="button"
                className="dlab-tab"
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </header>
      )}

      <div className="dlab-body">
        {legacy && classic ? <ClassicDictationPage /> : legacy ? <LegacyView lab={lab} close={exitLegacy} onClassic={()=>setClassic(true)}/> : live ? (
          <RoundView lab={lab} />
        ) : tab === 'train' ? (
          active ? <SettlementView lab={lab} onTab={setTab} /> : <IdleView lab={lab} onTab={setTab} />
        ) : tab === 'plan' ? (
          <PlanPanel lab={lab} />
        ) : tab === 'sentence' ? (
          <SentencePanel lab={lab} />
        ) : tab === 'pairs' ? (
          <PairPanel lab={lab} />
        ) : tab === 'stats' ? (
          <StatsPanel lab={lab} />
        ) : (
          <SettingsPanel lab={lab} />
        )}
      </div>

      {!live && !legacy && (
        <footer className="dlab-foot">
          <span>本地优先 · 学习记录只保存在此浏览器</span>
          <span>优先使用离线音频，缺失时使用系统语音</span>
          <span>不调用任何模型 API · 复制给 AI 只写剪贴板</span>
        </footer>
      )}

      {lab.notice && (
        <div className={`dlab-toast tone-${lab.notice.tone || 'info'}`} role="status" aria-live="polite">
          <span>{lab.notice.text}</span>
          <button type="button" aria-label="关闭提示" onClick={() => lab.clearNotice()}>×</button>
        </div>
      )}
    </div>
  )
}
