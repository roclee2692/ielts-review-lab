import {sessionKey,pulseKey,resumeSession,report,score,searchTerm,wholeScore,practiceSummary,withAttemptIds} from './companionReview.js'
import './bank.css'
import BulkReview from '../components/BulkReview.jsx'
import { Link } from 'react-router-dom'
import {useState,useEffect} from 'react'
const topics=['心象与认知','海洋传说','学生问题','嗅觉与疾病','火山测绘','美国社会','细菌与基因编辑','语言教育','法国社会','海岛度假村']
const months='january february march april may june july august september'.split(' ')
const sets=[...topics.map((t,i)=>[t,'https://ielts-up.com/reading/academic-reading-sample-'+(i+1)+'.1.html','https://ielts-up.com/listening/ielts-listening-sample-'+(i+5)+'.1.html']),...months.map((m,i)=>['2025 年 '+(i+1)+' 月 · Test 1','https://ieltsonlinetests.com/collection/ielts-mock-test-2025-'+m])]
const targets=['The Sunlight Soap Story','On Art and Artists']
const stamp=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')
function readSaved(key){
  if(window.reviewDisk&&(key===sessionKey||key===pulseKey)){
    const raw=window.reviewDisk.load(key)
    if(raw===false)throw Error('读取存档失败')
    return raw
  }
  return localStorage.getItem(key)
}
function persist(key,text){
  if(window.reviewDisk&&(key===sessionKey||key===pulseKey)){
    if(!window.reviewDisk.save(key,text))throw Error('保存失败')
  }else{
    localStorage.setItem(key,text)
    const bridge=window.webkit?.messageHandlers?.bank
    if(bridge&&(key===sessionKey||key===pulseKey)){
      bridge.postMessage({op:'checkpoint',key,text}).catch(()=>window.dispatchEvent(new Event('backup-failed')))
    }
  }
}
function useLocal(key,initial){
  const [value,set]=useState(()=>{
    const raw=readSaved(key)
    const data=raw?JSON.parse(raw):typeof initial==='function'?initial():initial
    if(key!==sessionKey)return data
    return resumeSession(withAttemptIds(data),JSON.parse(readSaved(pulseKey)||'null'))
  })
  return [value,next=>{
    try{
      const data=key===sessionKey?{...next,savedAt:Date.now()}:next
      const text=JSON.stringify(data)
      persist(key,text)
      set(data)
    }catch{alert('本机保存失败，请先复制备份。当前修改没有写入存储。')}
  }]
}
const modes={
  reading:{label:'阅读',size:3,mins:60,prefix:'P'},
  listening:{label:'听力',size:4,mins:30,prefix:'P'},
  writing:{label:'作文',size:2,mins:60,prefix:'Task '}
}
function fresh(mode){
  const {size,mins}=modes[mode]
  return {attemptId:'pair-'+crypto.randomUUID(),names:Array(size).fill(''),mins,times:Array(size).fill(0),index:0}
}
function initialSessions(){
  const old=JSON.parse(localStorage.getItem('pair.run')||'null')
  const active=old?.names?.length===4?'listening':'reading'
  return {active,[active]:old||fresh(active)}
}
function ReviewPreview({run,config}){
  return <details className="review-preview">
    <summary>预览整套复盘 · 只复制，不自动发送</summary>
    <pre>{practiceSummary(run,config)}</pre>
    <details><summary>查看发给 AI 的完整内容</summary><pre>{report(run,config)}</pre></details>
  </details>
}
function CopyTitle({name,label,native,caption}){
  const [status,setStatus]=useState('')
  useEffect(()=>{
    if(!status)return
    const timer=setTimeout(()=>setStatus(''),1600)
    return ()=>clearTimeout(timer)
  },[status])
  const text=caption?name:name.trim()
  async function copy(){
    try{
      if(native){
        if(await native.postMessage({op:'copyTitle',text})!=='ok')throw Error()
      }else await navigator.clipboard.writeText(text)
      setStatus('已复制')
    }catch{
      setStatus('复制失败')
    }
  }
  return <button type="button" disabled={!text.trim()} aria-label={caption||'复制'+label+'题名'} aria-live="polite"
    style={{minWidth:'5em',whiteSpace:'nowrap'}} onClick={copy}>{status||caption||'复制'}</button>
}
export default function PracticePlan(){
  const native=window.webkit?.messageHandlers?.bank
  const [done,mark]=useLocal('pair.done',{})
  const [sessions,store]=useLocal(sessionKey,initialSessions)
  const [importing,setImporting]=useState(false)
  const [now,tick]=useState(Date.now())
  const mode=sessions.active,config=modes[mode],stored=sessions[mode]
  const [backupFailed,notify]=useState(false)
  useEffect(()=>{
    const failure=()=>notify(true)
    window.addEventListener('backup-failed',failure)
    return ()=>window.removeEventListener('backup-failed',failure)
  },[])
  const budgetLeft=Math.max(0,stored.mins*60-stored.times.reduce((a,b)=>a+b,0))
  const expired=stored.since && now>=stored.since+budgetLeft*1000
  const run=expired?{...stored,since:0,times:stored.times.map((v,i)=>i===stored.index?v+budgetLeft:v)}:stored
  const historyKey=mode+'History'
  const history=sessions[historyKey]||[]
  const [filter,setFilter]=useState('')
  const [failed,setFailed]=useState(false)
  function restart(){
    if(run.finished){
      if(!confirm('将已结束的练习存档，保留题名和时长设置，重新开始一轮空白练习？'))return
      const next={...fresh(mode),names:run.names,mins:run.mins}
      store({...sessions,[mode]:next,[historyKey]:[{...run,savedAt:Date.now()},...history]})
    }else if(!(since||spent)||confirm('重置本次计时？题名、正文和笔记会保留。')){
      save({...run,finished:false,finishedAt:0,recovered:false,times:run.times.map(()=>0),since:0,index:0})
    }
  }
  function newPractice(){
    const hasWork=run.names.some(Boolean)||Object.values(run.drafts||{}).some(Boolean)||run.notes||run.analysis||run.results?.some(Boolean)||run.times.some(Boolean)
    if(hasWork||run.whole)store({...sessions,[mode]:fresh(mode),[historyKey]:[{...run,savedAt:Date.now()},...history]})
    else save(fresh(mode))
    setFilter('')
  }
  const save=next=>store({...sessions,[mode]:{...next,attemptId:next.attemptId||'pair-'+crypto.randomUUID()}})
  const draft=run.drafts?.[run.index]||''
  const spent=run.times.reduce((a,b)=>a+b,0)
  const {index,mins,since,finished}=run
  useEffect(()=>{
    if(!since)return
    function checkpoint(){
      try{
        const text=JSON.stringify({since,at:Date.now()})
        persist(pulseKey,text)
        setFailed(false)
      }catch{setFailed(true)}
    }
    checkpoint()
    const timer=setInterval(checkpoint,1000)
    window.addEventListener('pagehide',checkpoint)
    return ()=>{clearInterval(timer);window.removeEventListener('pagehide',checkpoint);checkpoint()}
  },[since])
  const [pinned,pin]=useState(false)
  useEffect(()=>()=>{if(pinned)window.webkit.messageHandlers.bank.postMessage({op:'pin',on:false})},[pinned])
  useEffect(()=>{
    if(!native)return
    const budget=Math.max(0,mins*60-spent)
    native.postMessage({op:'timer',here:true,mode,index,count:config.size,finished:!!finished,
      seconds:Math.ceil(budget),deadline:since?since+budget*1000:null})
  },[native,mode,index,config.size,finished,spent,mins,since])
  useEffect(()=>()=>{native?.postMessage({op:'timer',here:false})},[native])

  const elapsed=run.since?Math.max(0,(now-run.since)/1000):0
  const remaining=Math.max(0,run.mins*60-run.times.reduce((a,b)=>a+b,0)-elapsed)
  function change(index,running,finished=false,nextMode=mode){
    const times=run.times.slice()
    times[run.index]+=Math.min(Math.max(0,run.mins*60-times.reduce((a,b)=>a+b,0)),run.since?Math.max(0,(Date.now()-run.since)/1000):0)
    const next={...run,attemptId:run.attemptId||'pair-'+crypto.randomUUID(),
      finishedAt:finished?(run.finishedAt||Date.now()):0,recovered:false,finished,index,times,since:running?Date.now():0}
    if(mode===nextMode)save(next)
    else store({...sessions,active:nextMode,[mode]:next,[nextMode]:sessions[nextMode]||fresh(nextMode)})
    tick(Date.now())
  }
  useEffect(()=>{const t=setInterval(()=>tick(Date.now()),500);return ()=>clearInterval(t)},[])
  const snapshot={...run,times:run.times.map((t,i)=>i===index?t+Math.min(budgetLeft,elapsed):t)}
  const whole=run.scoreMode==='whole'
  const result=run.results?.[index]||{}
  const fields=whole?wholeScore(run):result
  const updateResult=(k,v)=>save({...run,results:run.names.map((_,i)=>i===index?{...result,[k]:v}:run.results?.[i]||null)})
  const tabs=<div className="qb-tools">{Object.entries(modes).map(([id,m])=>
    <button key={id} aria-pressed={mode===id} disabled={mode===id}
      onClick={()=>change(run.index,false,!!run.finished,id)}>{m.label}伴随</button>)}</div>
  return <div className={pinned?'qb companion pinned':'qb companion'}>
    {!pinned&&<><header><div><h1>伴随模式</h1></div>{native&&<Link to="/ielts/bank">本地题库 · 按篇组卷 →</Link>}</header>
    {tabs}
    {native&&<p>屏幕顶部菜单栏显示倒计时，点击计时器可暂停或切篇。全屏时移到屏幕上沿可显示隐藏的菜单栏。</p>}
    {native&&<Link to="/ielts/jiufen">查看九分记录与错题 →</Link>}
    <p>切换科目会暂停当前计时，保留各科进度。{mode==='writing'?'小作文和大作文共用总时间，可在这里写草稿或在九分学长作答。草稿仅保存在本机，新建练习时自动存档。':mode==='listening'?'在九分学长播放录音，点击 P1–P4 分段计时。计时器不会控制音频。':'点击 P1–P3 分篇计时。'}</p>
    <div className="qb-tools">{native&&<button onClick={async()=>{if(await native.postMessage({op:'companionApp'})!=='ok')alert('请在应用程序中手动打开九分学长')}}>打开九分学长 ↗</button>}</div></>}
    {pinned&&tabs}
    {backupFailed&&<p role="alert">文件备份写入失败，当前仅保存在应用缓存，请及时复制。</p>}
    {failed&&<p role="alert">计时保存失败，请检查本地存储空间。</p>}
    {run.recovered&&<p>已按上次保存的进度暂停，点击开始计时继续。</p>}
    <div className="qb-card">
    <div className="qb-tools companion-timer"><b>{run.finished?"已结束":config.label+" · "+config.prefix+(run.index+1)} · {remaining?stamp(Math.ceil(remaining)):'时间到'}</b>
      {native&&<button onClick={async()=>{await window.webkit.messageHandlers.bank.postMessage({op:'pin',on:!pinned});pin(!pinned)}}>{pinned?'还原窗口':'置顶小窗 · 跟随全屏'}</button>}
      <button data-timer="-1" disabled={!remaining||!!run.finished} className="qb-primary" onClick={()=>change(run.index,!run.since)}>{run.since?'暂停':'开始计时'}</button>
      <button disabled={!!run.finished} onClick={()=>{change(run.index,false,true)}}>结束练习</button>
      <button onClick={restart}>重计</button></div>
    {!pinned&&<div className="qb-tools">
      <button disabled={!!run.since} onClick={newPractice}>新建{config.label}练习</button>
      <label>分钟 <input type="number" min="1" max="180" disabled={!!run.since} value={run.mins} onChange={e=>save({...run,mins:Math.min(180,Math.max(1,+e.target.value))})}/></label></div>}
    {run.names.map((name,i)=><div className="qb-tools" key={i}><button data-timer={i} aria-pressed={i===run.index} onClick={()=>change(i,!!run.since&&!!remaining,!!run.finished)}>{config.prefix}{i+1} · {stamp(run.times[i]+(i===run.index?Math.min(elapsed,Math.max(0,run.mins*60-run.times.reduce((a,b)=>a+b,0))):0))}</button>
      <input style={{flex:1,minWidth:0}} placeholder={mode==='writing'?(i?'大作文题目':'小作文题目'):mode==='listening'?'听力第 '+(i+1)+' 段名称':'阅读篇名'} value={name} onChange={e=>save({...run,names:run.names.map((t,j)=>i===j?e.target.value:t)})}/>
      <CopyTitle key={mode+':'+name} label={config.prefix+(i+1)} name={name} native={native}/>
    </div>)}
    {mode==='writing'&&<>
      <div className="qb-tools"><b>Task {index+1} · {draft.trim()?draft.trim().split(/\s+/).length:0} / {index?250:150} 词</b>
        <span>建议 {index?40:20} 分钟 · {run.times[index]+Math.min(elapsed,Math.max(0,mins*60-spent))>=(index?2400:1200)?'已到建议用时':'两篇共用倒计时'}</span>
        <CopyTitle key={'body'+index} name={draft} native={native} caption="复制正文"/>
        <CopyTitle key={'full'+index} name={draft.trim()&&run.names[index].trim()?'Task '+(index+1)+' · '+run.names[index].trim()+'\n\n'+draft:''} native={native} caption="复制题目和正文"/>
      </div>
      <textarea rows={pinned?4:10} aria-label="作文草稿" placeholder="在这里写英文草稿，切换 Task 时自动保留" value={draft}
        onChange={e=>save({...run,drafts:{...run.drafts,[index]:e.target.value}})}/>
    </>}
    {!pinned&&<>
      <div className="qb-tools">
        <b>复盘分析 · {config.prefix}{index+1}</b>
        <CopyTitle name={searchTerm(run.names[index])} caption="复制搜索词" native={native}/>
        <CopyTitle name={report(snapshot,config)} caption="复制给 AI" native={native}/>
      </div>
      {mode!=='writing'&&<><div className="qb-tools">
        <button aria-pressed={!whole} onClick={()=>save({...run,scoreMode:'parts'})}>分篇成绩</button>
        <button aria-pressed={whole} onClick={()=>save({...run,scoreMode:'whole'})}>整卷成绩</button>
        <label><input type="checkbox" checked={!!run.exam} onChange={e=>save({...run,exam:e.target.checked})}/> 本场完整模考</label>
      </div><div className="qb-tools">
        <label>{whole?'整卷':'P'+(index+1)} 答对 <input type="number" min="0" max="40" value={fields.correct??''} onChange={e=>whole?save({...run,whole:{total:'40',correct:e.target.value}}):updateResult('correct',e.target.value)}/></label>
        <label>总题 <input type="number" min="1" max={whole?40:39} readOnly={whole} value={fields.total??''} onChange={e=>updateResult('total',e.target.value)}/></label>
        <input aria-label="错题与错因" placeholder="错题号、错因，如 Q3 拼写" value={result.errors||''} onChange={e=>updateResult('errors',e.target.value)}/>
        <b>{score(run)}</b>
      </div><small>仅统计选中方式。结束练习后，同场完整模考的 40 题成绩才进入趋势。{run.finished&&<Link to="/ielts/sets"> 查看整套复盘 →</Link>}</small></> }
      <ReviewPreview run={snapshot} config={config}/>
    </>}
    <textarea placeholder="本套作答、分数和复盘笔记"  value={run.notes||''} onChange={e=>save({...run,notes:e.target.value})}/>
    </div>
    {!pinned&&<><textarea aria-label="复盘分析" rows={5} placeholder="写下自己的分析，或粘贴 AI 反馈和下次练习目标" value={run.analysis||''} onChange={e=>save({...run,analysis:e.target.value})}/>
    <small>{failed?'保存异常':'编辑时自动保存在本机 · 新建练习时整套归档'}</small></>}
    {!pinned&&mode!=='writing'&&<details key={mode} onToggle={e=>{if(e.currentTarget.open)setImporting(true)}}><summary>粘贴 AI 复盘 · 关联本次练习</summary>
      {importing&&<BulkReview key={run.attemptId} module={mode} attemptId={run.attemptId} compact />}
    </details>}
    {!pinned&&history.length>0&&<details><summary>{config.label}存档 · {history.length} 套</summary>
      <input placeholder="搜索题目、笔记或复盘" value={filter} onChange={e=>setFilter(e.target.value)}/>
      {history.filter(entry=>JSON.stringify(entry).toLowerCase().includes(filter.trim().toLowerCase())).map(entry=><details key={entry.savedAt} className="qb-card">
        <summary>{new Date(entry.savedAt).toLocaleString()} · {entry.names.filter(Boolean).join(' / ')||'未命名'}</summary>
        <CopyTitle name={report(entry,config)} caption="复制存档给 AI" native={native}/>
        {mode!=='writing'&&<pre style={{whiteSpace:'pre-wrap'}}>{practiceSummary(entry,config)}</pre>}
        {mode==='writing'&&entry.names.map((title,i)=><div key={i}>
          <div className="qb-tools"><b>Task {i+1} · {title} · {stamp(entry.times[i])}</b>
            <CopyTitle name={entry.drafts?.[i]||''} native={native} caption="复制存档正文"/></div>
          <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{entry.drafts?.[i]||'未填写'}</p>
        </div>)}
        {mode==='writing'&&entry.analysis&&<p>{entry.analysis}</p>}
        {mode==='writing'&&entry.notes&&<p style={{whiteSpace:'pre-wrap'}}>笔记 · {entry.notes}</p>}
      </details>)}
    </details>}
    {!window.reviewDisk&&!pinned&&mode!=='writing'&&<details><summary>外站练习链接 · 需联网</summary>
      <h2>先练这两篇 · 考场日期未证实</h2>
      {targets.map((t,i)=><p key={t}><a target="_blank" rel="noreferrer" href={'https://recentieltsreading.com/tests/'+t.toLowerCase().replaceAll(' ','-')+'/'}>{t} ↗</a> {i?'P3 · 段落匹配与摘要':'P1 · 判断与笔记填空'}</p>)}
      <h2>外站模拟练习 · Academic</h2>
      <p>02–11 为 IELTS-up 自配套题。12–20 选 IELTS Online Tests 每月第一套，可能要求登录。外站原地作答，完成后手动勾选。</p>
      {sets.map(([t,r,l],i)=><div className="qb-tools" key={t}><b>{String(i+2).padStart(2,'0')} · {t}</b>
        <a target="_blank" rel="noreferrer" href={r}>{l?'阅读 '+(i+1):'阅读 + 听力 ↗'}</a>
        {l&&<a target="_blank" rel="noreferrer" href={l}>听力 {i+5}</a>}
        {['读','听'].map(k=><label key={k}><input type="checkbox" checked={!!done[i+k]} onChange={()=>mark({...done,[i+k]:!done[i+k]})}/>{k}</label>)}</div>)}
    </details>}
  </div>
}
