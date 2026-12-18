import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useIelts } from '../context/IeltsContext.jsx'
import { mistakeFromResult } from '../domain/review.js'
import { saveReviewSummary } from '../storage.js'
import { addMistakeRecords } from '../../../services/storage/MistakesStore.js'
import {Chips,Slot,Track,Article} from './StudyTools.jsx'
import ReviewPanel from './ReviewPanel.jsx'
import './bank.css'
const native=window.webkit?.messageHandlers?.bank

async function api(data) {
  if(native){
    const body=JSON.parse(await native.postMessage(data))
    if(body.error)throw Error(body.error)
    return body
  }
  const response=await fetch('/reading-api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(!response.headers.get('content-type')?.includes('application/json')) throw Error('请在雅思仓库运行 npm run bank，再打开 http://127.0.0.1:4317/ielts/bank')
  const body=await response.json()
  if(!response.ok) throw Error(body.error||'本地服务未连接')
  return body
}
const sources={paperL:'官方听力',paperR:'官方阅读',official:'官方样题',own:'我的材料',...(native?{partR:'阅读分篇',partL:'听力分段',audio:'听力匹配'}:{})}
const outside={target:'_blank',rel:'noreferrer'}

function Library({data,open}){
  const [kind,setKind]=useState(native?'partR':'official')
  const [term,search]=useState('')
  const [ids,choose]=useState([])
  const [minutes,time]=useState(0)
  const [unseen,filter]=useState(false)
  const pool=data.items.filter(m=>m.kind===kind&&(!unseen||!m.used)&&m.title.toLowerCase().includes(term.toLowerCase()))
  const current=data.history.find(h=>!h.done)
  const start=selection=>open({op:'start',kind,ids:selection,minutes,unseen})
  return <>
    <header><div><small>READING / LOCAL LIBRARY</small><h1>{native?'练习题库':'阅读题库'}</h1></div>
      <span>{pool.length} 篇 · {pool.reduce((sum,m)=>sum+m.count,0)} 题</span></header>
    <div className="qb-tools"><Link to="/ielts/companion">伴随模式 · 九分学长计时</Link>{native&&<>本地历年真题 0 套 · 官方样卷 1 套
      <button disabled={!!current} onClick={()=>open({op:'start',kind:'paperR',minutes:60})}>阅读 40 题</button>
      <button disabled={!!current} onClick={()=>open({op:'start',kind:'paperL'})}>听力 40 题</button></>}</div>
    {current&&<div className="qb-card"><b>{current.title}</b> <button className="qb-primary" onClick={()=>open({op:'get',id:current.id})}>继续作答</button></div>}
    <div className="qb-tools">{Object.entries(sources).filter(([k])=>!k.startsWith("paper")).map(([k,label])=><button key={k} aria-pressed={kind===k} onClick={()=>{setKind(k);choose([]);search('');filter(false)}}>{label}</button>)}</div>
    <p>{kind==='audio'?'内置原创合成录音，也可导入自己的材料 · 拖动选项卡片，交卷后逐句精听与复盘。':kind==='official'?'IELTS Partners 官方样题 · 在原站阅读题面，在这里作答。需联网。':kind.startsWith('part')?'官方无障碍样卷 · 勾选下方标题，按勾选顺序组卷。题面保留原卷题号。':native?'导入有权重组的阅读材料。':'使用有权重组的 JSON 材料。运行 npm run bank:import -- 文件路径 后刷新。'}</p>
    <div className="qb-tools"><input aria-label="筛选标题" placeholder="按标题筛选" value={term} onChange={e=>{search(e.target.value);choose([])}}/>
      <label><input type="checkbox" checked={unseen} onChange={()=>{filter(!unseen);choose([])}}/> 仅未做</label>
      <label>限时 <input type="number" min="0" max="180" value={minutes} onChange={e=>time(Number(e.target.value))}/> 分钟，0 不限时</label></div>
    <div className="qb-card">
      <div className="qb-tools"><button className="qb-primary" disabled={!!current||!pool.length} onClick={()=>start(ids.length?ids:[pool[Math.floor(Math.random()*pool.length)].id])}>{ids.length?'开始练习 · '+ids.length+' 篇':'随机练一篇'}</button>
        {native&&kind==='own'&&<button onClick={()=>open({op:'pickFile'})}>导入 JSON</button>}
        {native&&kind==='audio'&&<button onClick={()=>open({op:'pickAudio'})}>导入听力与录音</button>}
        {kind==='own'&&<button disabled={!!current||!!term} onClick={()=>start('full')}>随机整卷 · 3 篇 40 题</button>}
        <span>最多选 12 篇</span></div>
      <div className="qb-list">{pool.map(m=><label key={m.id}>
        <input type="checkbox" checked={ids.includes(m.id)} disabled={!ids.includes(m.id)&&ids.length>=12} onChange={()=>choose(ids.includes(m.id)?ids.filter(x=>x!==m.id):[...ids,m.id])}/>
        <b>{m.title}</b><span>{m.used?'已做 · ':''}{m.count} 题</span></label>)}
        {!pool.length&&<p>没有匹配的材料，请调整筛选或导入题源。</p>}</div>
    </div>
    <h2>最近练习</h2>
    {data.history.filter(h=>h.done).map(h=><div key={h.id} className="qb-tools"><button onClick={()=>open({op:'get',id:h.id})}>查看复盘</button>{new Date(h.start).toLocaleString()} · {h.title}</div>)}
  </>
}

function Session({session,back}){
  const [s,set]=useState(session)
  const [index,pick]=useState(0)
  const [status,note]=useState('已保存')
  const [busy,lock]=useState(false)
  const [now,tick]=useState(Date.now())
  const [synced,sync]=useState(false)
  const {refreshRecords}=useIelts()
  const queue=useRef(Promise.resolve()),revision=useRef(s.revision),sequence=useRef(0)
  const [width,resize]=useState(50)
  const [review,show]=useState(false)
  const [choice,select]=useState('')
  const [focus,locate]=useState(null)
  const player=useRef(null),stopAt=useRef(null)
  function replay(from,to){
    stopAt.current={from,to}
    player.current.currentTime=from
    player.current.play().catch(()=>note('请点击播放'))
  }
  const part=s.parts[index]
  const match=part.questions.find(q=>q.type==='matching'&&q.options?.length)
  const shared=match&&part.questions.every(q=>q.type!=='matching'||JSON.stringify(q.options)===JSON.stringify(match.options))
  const questions=s.parts.flatMap(p=>p.questions)
  const remaining=Math.max(0,Math.ceil((s.end-now)/1000))
  function write(answers,submit=false){
    const seq=++sequence.current
    if(submit)lock(true)
    note('保存中…')
    queue.current=queue.current.then(async()=>{
      const result=await api({op:submit?'submit':'save',id:s.id,revision:revision.current,answers})
      revision.current=result.revision
      if(result.done){set(result);lock(false)}
      if(seq===sequence.current)note('已保存')
    }).catch(e=>{note('未保存 · '+e.message);lock(false)})
  }
  useEffect(()=>{
    if(!s.end||s.done)return
    const timer=setInterval(()=>tick(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[s.end,s.done])
  useEffect(()=>{
    if(s.end&&!remaining&&!s.done&&!busy&&status==='已保存')write(s.answers,true)
  })
  function answer(q,value){
    const answers={...s.answers,[q.id]:value}
    set({...s,answers});write(answers)
  }
  function publish(){
    const errors=[]
    for(const p of s.parts){
      const fullPaper=['paperR','paperL'].includes(p.kind)
      const timedSet=s.parts.length===3 && s.parts.every(q=>q.kind==='own') && s.end-s.start===3600000
      saveReviewSummary({...p, origin:'bank', attemptId:s.id, fullPaper,
        eligible: p.kind==='paperR'||timedSet,
        attemptTitle:s.parts.map(q=>q.title).join(' / '),
        attemptSeconds:Math.round((s.done-s.start)/1000),
        partNumber:timedSet?s.parts.indexOf(p)+1:p.part,
      })
      for(const q of p.questions)if(!q.correct)errors.push(mistakeFromResult(p,q,{locationHint:p.title,whyKeyCorrect:q.explanation,locationQuote:q.quote,evidenceVerified:q.quote?true:null}))
    }
    if(errors.length)addMistakeRecords(errors)
    refreshRecords();sync(true)
  }
  if(review)return <ReviewPanel part={part} answers={s.answers} elapsed={Math.round((s.done-s.start)/1000)} back={()=>show(false)} publish={()=>{publish();show(false)}}/>
  const count=questions.filter(q=>s.done?q.correct:s.answers[q.id]?.trim()).length
  return <>
    <header><div><small>{sources[part.kind]} / {s.done?'答对':'已答'} {count} / {questions.length}</small><h1>{part.title}</h1></div>
      <button disabled={busy||(!s.done&&status!=='已保存')} onClick={back}>返回题库</button></header>
    <div className="qb-tools">
      {s.parts.map((p,i)=><button key={i} aria-pressed={i===index} onClick={()=>{pick(i);locate(null);select('')}}>第 {i+1} 篇</button>)}
      {s.done?<>{(part.passage||part.lines)&&<button onClick={()=>show(true)}>逐题回顾</button>}{synced?<Link to="/ielts/review">进入今日复习 →</Link>:<button className="qb-primary" onClick={publish}>同步到复盘与错题库</button>}
        {part.reference&&<a href={part.reference} {...outside}>官方答案</a>}</>:<>
        {s.end&&<b>{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</b>}
        <span role="status">{status}</span>
        <button className="qb-primary" disabled={busy} onClick={()=>{if(count===questions.length||window.confirm('仍有未答题，确认交卷？'))write(s.answers,true)}}>交卷</button></>}
    </div>
    <div className="qb-columns" style={{'--split':width+'%'}}><article className="qb-card">
      {['paperL','partL'].includes(part.kind)&&<><p>官方无障碍样卷 · 两遍录音，交卷后查看机器转写。</p><audio key={part.id} controls src="./65.mp3" onLoadedMetadata={e=>{if(part.clipStart)e.currentTarget.currentTime=part.clipStart}} onTimeUpdate={e=>{
        const player=e.currentTarget
        if(!part.clipEnd)return
        if(player.currentTime<part.clipStart-.2)player.currentTime=part.clipStart
        if(player.currentTime>=part.clipEnd){player.pause();player.currentTime=part.clipStart}
      }}/><button onClick={()=>api({op:'booklet',name:'63'})}>打开原题册</button></>}
      {['paperR','partR'].includes(part.kind)&&<button onClick={()=>api({op:'booklet',name:'56'})}>打开原题册</button>}
      {part.kind==='audio'?<Track part={part} player={player} key={part.audio} stopAt={stopAt} replay={replay}
        clearClip={()=>{stopAt.current=null}} setSpeed={v=>{player.current.playbackRate=v}}
        restart={()=>{stopAt.current=null;player.current.currentTime=0;return player.current.play()}}/>:part.kind==='official'?<><h2>Academic Reading · Part {part.part}</h2><p>打开官方题面，按原题号在这里作答。判断题选择标签，匹配题输入字母，其余题填写完整单词或短语。</p>
        <a {...outside} href={part.url}>打开官方机考题面 ↗</a><p><a {...outside} href={part.source}>备用入口 · 在 Academic Reading 中选择对应题型</a></p></>:
        <Article text={part.passage} focus={focus}/>}
      {shared&&!s.done&&<Chips question={match} choice={choice} pick={select} locked={busy}/>}
      <p>{part.license}</p>
    </article>
    <div role="separator" tabIndex={0} aria-label="调整左右栏宽度" aria-orientation="vertical" aria-valuemin={30} aria-valuemax={70} aria-valuenow={width} className="qb-divider"
      onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e=>{
        if(!e.currentTarget.hasPointerCapture(e.pointerId))return
        const box=e.currentTarget.parentElement.getBoundingClientRect()
        resize(Math.min(70,Math.max(30,Math.round((e.clientX-box.left)/box.width*100))))
      }} onDoubleClick={()=>resize(50)}
      onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key))resize(Math.min(70,Math.max(30,width+(e.key==='ArrowLeft'?-3:3))))}}/>
    <section className="qb-card">
      {part.questions.map((q,j)=><fieldset key={q.id}><legend>{q.number}. {q.prompt}</legend>
        {part.pages&&part.questions[j-1]?.page!==q.page&&<div style={{whiteSpace:'pre-wrap',fontSize:16,lineHeight:1.7}}>{part.pages[q.page]}</div>}
        {q.instruction&&<p>{q.instruction}</p>}
        {q.type==='matching'&&q.options?.length?<>{!shared&&!s.done&&<Chips question={q} choice={choice} pick={select} locked={busy}/>}
          <Slot question={q} answer={answer} value={s.answers[q.id]} choice={choice} locked={!!s.done||busy}/></>:q.options?.length?q.options.map((option,i)=>{
          const value=q.values[i],multi=q.type==='mcq-multi',selected=(s.answers[q.id]||'').split(',').filter(Boolean)
          return <label key={value}><input type={multi?'checkbox':'radio'} name={q.id} disabled={!!s.done||busy} checked={selected.includes(value)}
            onChange={()=>answer(q,multi?(selected.includes(value)?selected.filter(v=>v!==value):[...selected,value]).join(','):value)}/> {option}</label>
        }):<input aria-label={'答案 '+q.number} disabled={!!s.done||busy} maxLength={500} value={s.answers[q.id]||''} onChange={e=>answer(q,e.target.value)}/>}
        {s.done&&<div className="qb-feedback"><b>{q.correct?'正确':'需复习'}</b> · 参考答案 {Array.isArray(q.key)?q.key.join(' / '):q.key}
          {q.quote&&<><blockquote>{q.quote}</blockquote>{part.kind==='audio'?<button onClick={()=>replay(q.from,q.to)}>回放答案句</button>:<button onClick={()=>locate({...q})}>定位原文</button>}</>}
          {q.explanation?<p>{q.explanation}</p>:<p>本题未附解析</p>}</div>}
      </fieldset>)}
    </section></div>
  </>
}

export default function BankPage(){
  const [data,set]=useState(null),[error,warn]=useState('')
  async function open(request){
    warn('')
    try{
      if(['pickFile','pickAudio'].includes(request.op)){
        const result=await api(request)
        if(result.added!==undefined)warn('已导入 '+result.added+' 篇，跳过重复 '+result.duplicates+' 篇。')
        request={op:'list'}
      }
      const result=await api(request);set(result)
      if(result.items&&request.restore){
        const active=result.history.find(h=>!h.done)
        if(active)set(await api({op:'get',id:active.id}))
      }
    }catch(e){warn(e.message)}
  }
  useEffect(()=>{open({op:'list',restore:false})},[])
  return <div className="qb">{error&&<p role="alert">{error}{!native&&' · 本地题库启动命令为 npm run bank'}</p>}
    {data?.items?<Library data={data} open={open}/>:data?<Session key={data.id} session={data} back={()=>open({op:'list'})}/>:!error&&'正在读取本地题库…'}</div>
}
