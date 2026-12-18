import {useRef,useState,useEffect} from 'react'
export default function ReviewPanel({part,answers,back,publish,elapsed}){
  const [i,pick]=useState(0),[loop,repeat]=useState(false)
  const [now,tick]=useState(-1)
  const section=useRef(),track=useRef(),stop=useRef()
  const q=part.questions[i],list=part.lines||part.passage?.split('\n')||[]
  const audio=!!part.lines
  const pos=q.line??list.findIndex(t=>q.quote&&t.includes(q.quote))
  const note='notes.'+part.title+'.'+q.number
  function play(a,b=a){
    const p=track.current
    if(!p||a<0)return
    const from=Math.max(0,part.cues[a]-.25)
    stop.current={from,to:part.ends?.[b]??part.cues[b+1]}
    p.currentTime=from;p.play().catch(()=>{})
  }
  useEffect(()=>{section.current?.querySelector('mark')?.scrollIntoView({block:'center'})},[i])
  function select(){
    const s=window.getSelection()
    if(!s.rangeCount||s.isCollapsed)return
    const range=s.getRangeAt(0)
    const rows=Array.from(section.current.querySelectorAll('[data-row]')).filter(el=>range.intersectsNode(el))
    if(rows.length)play(+rows[0].dataset.row,+rows.at(-1).dataset.row)
  }
  const total=part.questions.length
  return <div className="review-panel">
    <header><b>{part.title} · 答题回顾</b><span>用时 {Math.floor(elapsed/60)} 分 {elapsed%60} 秒 ✓ {part.correct} × {total-part.correct}</span><button onClick={back}>返回成绩</button></header>
    <div>{audio?'机器转写或配套文稿 · 点击一句或拖选多句回放，识别可能有误':'原文定位 · 点击下方题号'} <button onClick={publish}>同步到复盘与错题库</button></div>
    <div className="workspace">
      <div ref={section} onMouseUp={audio?select:undefined}>
        {audio&&<div style={{position:'sticky',top:0,background:'white',paddingBottom:8}}>
          <audio src={'./'+part.audio} ref={track} controls onTimeUpdate={e=>{
            const p=e.currentTarget,c=stop.current
            if(c&&p.currentTime>=c.to){if(loop)p.currentTime=c.from;else{p.pause();stop.current=null}}
            tick(part.cues.findLastIndex(v=>v<=p.currentTime))
          }}/>
          <label><input type="checkbox" checked={loop} onChange={()=>repeat(!loop)}/> 循环选段</label>
          <button onClick={()=>{stop.current=null;track.current.play()}}>连续播放</button>
          {[.75,1,1.25,1.5].map(v=><button key={v} onClick={()=>{track.current.playbackRate=v}}>{v}×</button>)}</div>}
        {list.map((t,j)=><div key={j} data-row={j} style={{cursor:audio?'pointer':'auto',padding:'5px 6px',borderLeft:now===j?'4px solid #079bee':'4px solid transparent',whiteSpace:'pre-wrap'}} onClick={()=>{if(audio&&window.getSelection().isCollapsed)play(j)}}>
          {j===pos?<mark style={{scrollMarginTop:130}}>Q{q.number} {q.quote&&t.includes(q.quote)?<>{t.slice(0,t.indexOf(q.quote))}<strong>{q.quote}</strong>{t.slice(t.indexOf(q.quote)+q.quote.length)}</>:t}</mark>:t}
        </div>)}
      </div>
      <div><section key={i}><b>Q{q.number} {q.prompt}</b><p style={{color:q.correct?'green':'crimson'}}>你的答案 {answers[q.id]||'未作答'}</p>
        {part.pages&&<div style={{whiteSpace:'pre-wrap'}}>{part.pages[q.page]}</div>}
        {q.options?.join(' ')}</section>
        <section><b>参考答案 </b>{[q.key].flat().join(' / ')}
          {audio&&<button onClick={()=>play(pos,q.last??pos)}>回放答案句</button>}
          <p><b>解析与干扰 </b>{q.explanation||'未提供逐题解析'}</p>
          {q.quote&&<blockquote>{q.quote}</blockquote>}
          <textarea key={note} placeholder="写下错因或同义替换" defaultValue={localStorage.getItem(note)||''} onChange={e=>localStorage.setItem(note,e.target.value)}/>
        </section></div>
    </div>
    <nav>{part.questions.map((v,j)=><button key={j} aria-pressed={j===i} className={v.correct?'ok':'bad'} onClick={()=>{pick(j);if(audio)play(v.line,v.last??v.line)}}>{v.number}</button>)}</nav>
  </div>
}
