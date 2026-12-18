import {useEffect,useState} from 'react'

export function Chips({question,pick,choice,locked}){
  return <div className="qb-chips">{question.options.map((text,i)=>{
    const v=question.values[i]
    return <button type="button" key={v} data-chip={v} disabled={locked} draggable={!locked}
      aria-pressed={choice===v} onClick={()=>pick(v)}
      onDragStart={e=>{pick(v);e.dataTransfer.setData('text/plain',v);e.dataTransfer.effectAllowed='copy'}}>{text}</button>
  })}</div>
}
export function Slot({question:q,answer,value,choice,locked}){
  const [over,hover]=useState(false)
  function assign(v){if(!locked&&q.values.includes(v))answer(q,v)}
  return <div className="qb-slot">
    <button data-slot={q.id} aria-label={'匹配 '+q.number} disabled={locked} className={over?'over':''}
      onClick={()=>assign(choice)} onDragOver={e=>{e.preventDefault();hover(true);e.dataTransfer.dropEffect='copy'}}
      onDragLeave={()=>hover(false)} onDrop={e=>{e.preventDefault();hover(false);assign(e.dataTransfer.getData('text/plain'))}}>
      {value?q.options[q.values.indexOf(value)]:'拖到这里，或先选卡片再点这里'}</button>
    {value&&!locked&&<button onClick={()=>answer(q,'')} aria-label={'清除 '+q.number}>×</button>}
  </div>
}
export function Track({part,player,stopAt,replay,clearClip,setSpeed,restart}){
  const [speed,rate]=useState(1)
  const [loop,repeat]=useState(false)
  const [error,warn]=useState('')
  const [src,load]=useState(part.audio==='riverside.wav'?'./riverside.wav':undefined)
  useEffect(()=>{
    if(part.audio==='riverside.wav')return
    window.webkit.messageHandlers.bank.postMessage({op:'media',token:part.audio}).then(load).catch(()=>warn('无法读取已导入的录音'))
  },[part.audio])
  return <>
    <small>LISTENING · 地点匹配</small><h2>听录音，把活动与地点配对</h2>
    <audio ref={player} controls preload="auto" src={src} onError={()=>warn('音频加载失败')}
      onTimeUpdate={e=>{
        const p=e.currentTarget, clip=stopAt.current
        if(clip&&p.currentTime>=clip.to){
          if(loop)p.currentTime=clip.from
          else{p.pause();clearClip()}
        }
      }}/>
    <div className="qb-tools">{[0.75,1,1.25,1.5].map(n=><button key={n} aria-pressed={speed===n} onClick={()=>{setSpeed(n);rate(n)}}>{n}×</button>)}
      <button onClick={()=>{restart().catch(()=>warn('请点播放按钮'))}}>从头播放</button></div>
    {error&&<p role="alert">{error}</p>}
    {part.lines&&<><label><input type="checkbox" checked={loop} onChange={()=>repeat(!loop)}/> 循环选中句</label>
      {part.lines.map((line,i)=><button key={i} className="qb-line" onClick={()=>replay(part.cues[i],part.cues[i+1])}>▷ {line}</button>)}</>}
  </>
}

export function Article({text,focus}){
  if(!focus?.quote)return <div className="qb-text">{text}</div>
  const start=text.lastIndexOf(focus.quote,focus.offset16)
  if(start<0)return <div className="qb-text">{text}</div>
  const end=focus.offset16+focus.key[0].length
  return <div className="qb-text">{text.slice(0,start)}
    <mark ref={node=>node?.scrollIntoView({block:'center'})}>{text.slice(start,focus.offset16)}<strong>{text.slice(focus.offset16,end)}</strong>{text.slice(end,start+focus.quote.length)}</mark>
    {text.slice(start+focus.quote.length)}</div>
}
