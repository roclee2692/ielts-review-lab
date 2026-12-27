import { useEffect, useRef, useState } from 'react'
import LegacyPanel from './LegacyPanel.jsx'
import { mistakeList, pronounce } from '../domain/speedDictation.js'
import { norm } from './core.js'
import { pickRandom } from './store.js'

export function legacyData(personal, log, known) {
  const rows = log.rows || []
  const errors = mistakeList(personal, known, rows)
  const merged = new Map()
  function add(w, error) {
    if (!w.say) return
    const id = norm(w.say)
    const prev = merged.get(id)
    const numbered = /^0[0-9 ]{6,}$/.test(w.say) || ['号码','例题'].includes(w.category)
    merged.set(id, {
      id, word:w.say, meaning:w.meaning || prev?.meaning || '',
      category:numbered?'number':prev?.category,
      wrong:!!(prev?.wrong || error?.misses || w.errors || w.passed===false),
      pending:!!(prev?.pending || error?.pending || error?.needsCheck),
      mistake:error?.wrong || prev?.mistake || w.mistake || '',
    })
  }
  personal.forEach(w=>add(w))
  Object.keys(known).forEach(say=>add({say}))
  rows.forEach(r=>add({say:r.word}))
  errors.forEach(w=>add(w,w))
  return {entries:[...merged.values()],rows:[...rows].reverse(),runs:[...(log.runs||[])].reverse()}
}

export default function LegacyView({lab, close, onClassic}) {
  const [data,setData]=useState(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    async function read(){
      const log=JSON.parse(localStorage.getItem('irl-speed-dictation-v1')||'{}')||{}
      const known=JSON.parse(localStorage.getItem('irl-ielts-dictation')||'{}')?.words||{}
      const bridge=window.webkit?.messageHandlers?.bank
      let words=[]
      try {
        if(bridge) words=JSON.parse(await bridge.postMessage({op:'personalWords'}))||[]
      } catch { if(active)setError('个人词表读取失败，可返回后重试。') }
      if(active)setData(legacyData(words,log,known))
    }
    read().catch(()=>{if(active)setError('旧记录读取失败，原数据已保留。')})
    return ()=>{active=false}
  },[])
  const train=entries=>{
    if(!entries.length)return
    if(lab.trainLegacy(pickRandom(entries,10)))close()
  }
  const accentCursor = useRef(0)
  const nextAccent = () => {
    if (!lab.settings.randomAccent) return lab.settings.accent
    const order = ['en-US', 'en-GB', 'en-AU']
    const accent = order[accentCursor.current % order.length]
    accentCursor.current += 1
    return accent
  }
  return <section className="dlab"><h2>我的词表与经典记录</h2>
    <p>这里显示原词表和历史成绩。新的作答计入分轮统计。</p>
    {onClassic && <p><button type="button" className="dlab-btn" onClick={onClassic}>经典听写模式</button> <small>旧版练习 / 测试 / 连续 / 学习模式与发音专项</small></p>}
    {error && <p role="alert">{error}</p>}
    {data?<LegacyPanel {...data} onTrain={train} onPlay={word=>lab.playOne(pronounce({say:word}),{word,accent:nextAccent()})}/>:!error && '正在读取…'}
  </section>
}
