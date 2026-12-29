import {sessionKey,pulseKey,resumeSession,report,score,searchTerm,wholeScore,practiceSummary,withAttemptIds} from './companionReview.js'
import {cleanTitle,parseTitleGroup,firstTitleLine,archiveRun,hasMeaningfulWork} from './companionEdit.js'
import './bank.css'
import './companionEdit.css'
import FullCompanion from "./FullCompanion.jsx"
import BulkReview from '../components/BulkReview.jsx'
import { Link } from 'react-router-dom'
import {useState,useEffect,useRef} from 'react'
import { getExamSessionEngine } from '../exam/ExamSessionEngine.js'
const topics=['心象与认知','海洋传说','学生问题','嗅觉与疾病','火山测绘','美国社会','细菌与基因编辑','语言教育','法国社会','海岛度假村']
const months='january february march april may june july august september'.split(' ')
const sets=[...topics.map((t,i)=>[t,'https://ielts-up.com/reading/academic-reading-sample-'+(i+1)+'.1.html','https://ielts-up.com/listening/ielts-listening-sample-'+(i+5)+'.1.html']),...months.map((m,i)=>['2025 年 '+(i+1)+' 月 · Test 1','https://ieltsonlinetests.com/collection/ielts-mock-test-2025-'+m])]
const targets=['The Sunlight Soap Story','On Art and Artists']
const stamp=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')
const FULL_UI_KEY='pair.full.ui.v1'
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
    className="ce-mini" onClick={copy}>{status||caption||'复制'}</button>
}
function PasteClear({pasteLabel='粘贴',clearLabel='清空',onReplace,onClear,focusField,epoch=0,guardRef}){
  const [hint,setHint]=useState('')
  const aliveRef=useRef(true)
  const requestRef=useRef(0)
  const epochRef=useRef(epoch)
  useEffect(()=>{aliveRef.current=true;return ()=>{aliveRef.current=false}},[])
  useEffect(()=>{
    if(epochRef.current===epoch)return
    epochRef.current=epoch
    requestRef.current+=1
    setHint('')
  },[epoch])
  async function paste(){
    const request=++requestRef.current
    const startEpoch=epochRef.current
    const capturedGuard=guardRef?guardRef.current:undefined
    const isCurrent=()=>aliveRef.current&&requestRef.current===request&&epochRef.current===startEpoch&&(!guardRef||guardRef.current===capturedGuard)
    try{
      const text=await navigator.clipboard.readText()
      if(!isCurrent())return
      setHint('')
      if(!text||!text.trim()){if(focusField)focusField();return}
      onReplace(text)
      if(focusField)focusField()
    }catch{
      if(!isCurrent())return
      if(focusField)focusField()
      setHint('剪贴板读取被拒绝，请按 ⌘V / Ctrl+V 粘贴')
    }
  }
  return <>
    <button type="button" className="ce-mini" aria-label={pasteLabel} onClick={paste}>粘贴</button>
    <button type="button" className="ce-mini" aria-label={clearLabel} onClick={()=>{requestRef.current+=1;onClear();if(focusField)focusField()}}>清空</button>
    {hint&&<span role="status" className="ce-hint">{hint}</span>}
  </>
}
function SinglePracticePlan({onEnterFull}){
  const native=window.webkit?.messageHandlers?.bank
  const [done,mark]=useLocal('pair.done',{})
  const [sessions,storeRaw]=useLocal(sessionKey,initialSessions)
  const pasteEpochRef=useRef(0)
  const [pasteEpoch,setPasteEpoch]=useState(0)
  const invalidatePaste=()=>{pasteEpochRef.current+=1;setPasteEpoch(pasteEpochRef.current)}
  const store=next=>{invalidatePaste();storeRaw(next)}
  const [importing,setImporting]=useState(false)
  const [groupOpen,setGroupOpen]=useState(false)
  const [groupText,setGroupText]=useState('')
  const [groupError,setGroupError]=useState('')
  const [editUndo,setEditUndo]=useState(null)
  const titleRefs=useRef([])
  const notesRef=useRef(null)
  const analysisRef=useRef(null)
  const draftRef=useRef(null)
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
  const resetUndoEntry=history.find(h=>h.attemptId&&h.attemptId===sessions[mode+'ResetUndo'])||null
  function restart(){
    const prev={...snapshot,attemptId:snapshot.attemptId||'pair-'+crypto.randomUUID()}
    const next={...fresh(mode),mins:run.mins}
    if(hasMeaningfulWork(prev)){
      store({...sessions,[mode]:next,[historyKey]:archiveRun(history,{...prev,savedAt:Date.now()}),[mode+'ResetUndo']:prev.attemptId})
    }else{
      store({...sessions,[mode]:next})
    }
    setFilter('')
    setEditUndo(null)
    setGroupOpen(false)
    setGroupText('')
    setGroupError('')
  }
  function undoRestart(){
    if(!resetUndoEntry)return
    const restored={...resetUndoEntry,since:0,recovered:false}
    let hist=history.filter(h=>h.attemptId!==restored.attemptId)
    if(hasMeaningfulWork(sessions[mode]))hist=archiveRun(hist,{...sessions[mode],attemptId:sessions[mode].attemptId||'pair-'+crypto.randomUUID(),savedAt:Date.now()})
    store({...sessions,[mode]:restored,[historyKey]:hist,[mode+'ResetUndo']:null})
    setEditUndo(null)
    setGroupOpen(false)
    setGroupText('')
    setGroupError('')
  }
  function newPractice(){
    if(hasMeaningfulWork(run))store({...sessions,[mode]:fresh(mode),[historyKey]:archiveRun(history,{...run,attemptId:run.attemptId||'pair-'+crypto.randomUUID(),savedAt:Date.now()}),[mode+'ResetUndo']:null})
    else store({...sessions,[mode]:fresh(mode),[mode+'ResetUndo']:null})
    setFilter('')
    setEditUndo(null)
    setGroupOpen(false)
    setGroupText('')
    setGroupError('')
  }
  function focusTitle(i){
    const el=titleRefs.current[i]
    if(el){el.focus();if(el.select)el.select()}
  }
  function focusNotes(){if(notesRef.current)notesRef.current.focus()}
  function focusAnalysis(){if(analysisRef.current)analysisRef.current.focus()}
  function focusDraft(){if(draftRef.current)draftRef.current.focus()}
  function doEditUndo(){
    if(!editUndo||editUndo.mode!==modeRef.current){setEditUndo(null);return}
    const curMode=modeRef.current
    const cur=sessionsRef.current[curMode]
    store({...sessionsRef.current,[curMode]:{...cur,...editUndo.patch(cur),attemptId:cur.attemptId||'pair-'+crypto.randomUUID()}})
    setEditUndo(null)
  }
  function replaceTitle(i,value){
    const prev=run.names[i]||''
    setEditUndo({mode,label:'已替换或清空该行，',patch:cur=>({names:(cur.names||[]).map((t,j)=>j===i?prev:t)})})
    save({...run,names:run.names.map((t,j)=>j===i?value:t)})
  }
  function applyGroupNames(titles){
    const prevNames=run.names.slice()
    setEditUndo({mode,label:'已整组替换题名，',patch:()=>({names:prevNames})})
    save({...run,names:titles})
    setGroupOpen(false);setGroupText('');setGroupError('')
    focusTitle(0)
  }
  function clearAllTitles(){
    const prevNames=run.names.slice()
    setEditUndo({mode,label:'已清空全部题名，',patch:()=>({names:prevNames})})
    save({...run,names:run.names.map(()=> '')})
    focusTitle(0)
  }
  function handleTitlePaste(e,i){
    const text=e.clipboardData?e.clipboardData.getData('text'):''
    if(!text||!text.includes('\n')){
      const cleaned=cleanTitle(text)
      if(cleaned!==text.trim()){e.preventDefault();replaceTitle(i,cleaned)}
      return
    }
    e.preventDefault()
    const parsed=parseTitleGroup(text,config.size)
    if(parsed.ok)applyGroupNames(parsed.titles)
    else replaceTitle(i,firstTitleLine(text))
  }
  function applyGroup(){
    const parsed=parseTitleGroup(groupText,config.size)
    if(!parsed.ok){setGroupError(parsed.error);return}
    applyGroupNames(parsed.titles)
  }
  function replaceField(field,value){
    if(field==='draft'){
      const idx=index,prev=run.drafts?.[idx]||''
      setEditUndo({mode,label:'已替换或清空，',patch:cur=>({drafts:{...cur.drafts,[idx]:prev}})})
      save({...run,drafts:{...run.drafts,[idx]:value}})
    }else{
      const prev=run[field]||''
      setEditUndo({mode,label:'已替换或清空，',patch:()=>({[field]:prev})})
      save({...run,[field]:value})
    }
  }
  function enterFull(){
    if(run.since){
      change(run.index,false,!!run.finished)
      try{getExamSessionEngine().dispatch({type:'PAUSE'})}catch{/* engine unavailable */}
    }
    if(onEnterFull)onEnterFull()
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
  const [floatingTimer,setFloatingTimer]=useState(()=>getExamSessionEngine().getState().floatingTimerEnabled)
  useEffect(()=>()=>{if(pinned)window.webkit.messageHandlers.bank.postMessage({op:'pin',on:false})},[pinned])
  const runRef=useRef(run)
  const sessionsRef=useRef(sessions)
  const modeRef=useRef(mode)
  const lastEngineRevRef=useRef(-1)
  const didReconcileKeyRef=useRef('')
  runRef.current=run
  sessionsRef.current=sessions
  modeRef.current=mode

  // Sync companion state with the unified ExamSessionEngine (single authoritative timer; NEVER clears on unmount!).
  // If returning to /ielts/companion while the engine already owns this companion session, pull from engine
  // instead of dispatching START, so menu-bar switches, pauses, and difficultyMarks are NEVER clobbered.
  useEffect(()=>{
    const engine=getExamSessionEngine()
    const cur=engine.getState()
    const expectedId=run.attemptId||`companion-${mode}`
    const durationMs=mins*60*1000
    const sectionLabels=Array.from({length:config.size},(_,i)=>`${config.prefix}${i+1}`)
    const sectionElapsedMs=run.times.map(t=>Math.round(Math.max(0,t)*1000))
    const examTitle=run.names.filter(Boolean).join(' / ')||`伴随模式 · ${config.label}`
    const reconcileKey=`${mode}:${expectedId}`
    const engineOwnsSameCompanion=cur.environment==='companion'&&cur.subject===mode&&cur.sessionId===expectedId&&cur.durationMs===durationMs&&['running','paused','finished','expired'].includes(cur.status)

    if(engineOwnsSameCompanion){
      // First sync after mount or switching back to this subject: pull authoritative engine state INTO UI!
      if(didReconcileKeyRef.current!==reconcileKey){
        didReconcileKeyRef.current=reconcileKey
        lastEngineRevRef.current=cur.revision
        const wantRunning=cur.status==='running'
        const wantFinished=cur.status==='finished'||cur.status==='expired'
        const curRunning=Boolean(run.since)
        const curFinished=Boolean(run.finished)
        const engineTimes=cur.sectionElapsedMs.map(ms=>ms/1000)
        const timeDiff=engineTimes.some((t,i)=>Math.abs(t-(run.times[i]||0))>0.5)
        if(cur.currentSection!==index||wantRunning!==curRunning||wantFinished!==curFinished||timeDiff){
          const updated={
            ...run,
            attemptId:expectedId,
            index:cur.currentSection,
            times:engineTimes,
            since:wantRunning?Date.now():0,
            finished:wantFinished,
            finishedAt:wantFinished?(run.finishedAt||Date.now()):0,
            recovered:false,
          }
          store({...sessionsRef.current,[mode]:updated})
          tick(Date.now())
        }
        return
      }
      // Local UI initiated a change while engine already owns this session: dispatch incremental commands so
      // difficultyMarks, pauseCount, and totalPausedMs stay intact!
      let nextState=cur
      if(nextState.currentSection!==index){
        nextState=engine.dispatch({type:'SELECT_SECTION',payload:{section:index}})
      }
      if(finished&&nextState.status!=='finished'&&nextState.status!=='expired'){
        nextState=engine.dispatch({type:'FINISH'})
      }else if(!finished){
        if(since&&nextState.status==='paused'){
          nextState=engine.dispatch({type:'RESUME'})
        }else if(!since&&nextState.status==='running'){
          nextState=engine.dispatch({type:'PAUSE'})
        }
      }
      lastEngineRevRef.current=nextState.revision
      return
    }

    didReconcileKeyRef.current=reconcileKey
    const next=engine.dispatch({
      type:'START',
      payload:{
        sessionId:expectedId,
        subject:mode,
        examId:`companion-${mode}`,
        examTitle,
        environment:'companion',
        mode:'practice',
        durationMs,
        currentSection:index,
        sectionLabels,
        sectionElapsedMs,
        startPaused:!since&&!finished,
        finished:!!finished,
      },
    })
    lastEngineRevRef.current=next.revision
  },[mode,index,config.size,config.prefix,config.label,finished,mins,since,run.attemptId,run.names,run.times]) // eslint-disable-line react-hooks/exhaustive-deps

  // Subscribe to external macOS menu bar commands sent to ExamSessionEngine (PAUSE/RESUME/SELECT_SECTION/FINISH).
  useEffect(()=>{
    const engine=getExamSessionEngine()
    return engine.subscribe(next=>{
      setFloatingTimer(next.floatingTimerEnabled)
      if(next.environment!=='companion'||next.subject!==modeRef.current)return
      if(next.revision<=lastEngineRevRef.current)return
      const curRun=runRef.current
      const expectedId=curRun.attemptId||`companion-${modeRef.current}`
      if(next.sessionId!==expectedId)return
      lastEngineRevRef.current=next.revision
      const wantRunning=next.status==='running'
      const wantFinished=next.status==='finished'||next.status==='expired'
      const curRunning=Boolean(curRun.since)
      const curFinished=Boolean(curRun.finished)
      if(next.currentSection===curRun.index&&wantRunning===curRunning&&wantFinished===curFinished)return
      const times=next.sectionElapsedMs.map(ms=>ms/1000)
      const updated={
        ...curRun,
        attemptId:expectedId,
        index:next.currentSection,
        times,
        since:wantRunning?Date.now():0,
        finished:wantFinished,
        finishedAt:wantFinished?(curRun.finishedAt||Date.now()):0,
        recovered:false,
      }
      store({...sessionsRef.current,[modeRef.current]:updated})
      tick(Date.now())
    })
  },[]) // eslint-disable-line react-hooks/exhaustive-deps

  const elapsed=run.since?Math.max(0,(now-run.since)/1000):0
  const remaining=Math.max(0,run.mins*60-run.times.reduce((a,b)=>a+b,0)-elapsed)
  function change(index,running,finished=false,nextMode=mode){
    const times=run.times.slice()
    times[run.index]+=Math.min(Math.max(0,run.mins*60-times.reduce((a,b)=>a+b,0)),run.since?Math.max(0,(Date.now()-run.since)/1000):0)
    const next={...run,attemptId:run.attemptId||'pair-'+crypto.randomUUID(),
      finishedAt:finished?(run.finishedAt||Date.now()):0,recovered:false,finished,index,times,since:running?Date.now():0}
    if(mode===nextMode)save(next)
    else{setEditUndo(null);setGroupOpen(false);setGroupText('');setGroupError('');store({...sessions,active:nextMode,[mode]:next,[nextMode]:sessions[nextMode]||fresh(nextMode)})}
    tick(Date.now())
  }
  useEffect(()=>{const t=setInterval(()=>tick(Date.now()),500);return ()=>clearInterval(t)},[])
  const snapshot={...run,times:run.times.map((t,i)=>i===index?t+Math.min(budgetLeft,elapsed):t)}
  const whole=run.scoreMode==='whole'
  const result=run.results?.[index]||{}
  const fields=whole?wholeScore(run):result
  const updateResult=(k,v)=>save({...run,results:run.names.map((_,i)=>i===index?{...result,[k]:v}:run.results?.[i]||null)})
  const tabs=<div className="qb-tools">
    <button type="button" className="ce-full-btn" aria-label="全科计时" onClick={enterFull}>全科计时</button>
    {Object.entries(modes).map(([id,m])=>
    <button key={id} aria-pressed={mode===id} disabled={mode===id}
      onClick={()=>change(run.index,false,!!run.finished,id)}>{m.label}伴随</button>)}</div>
  return <div className={pinned?'qb companion pinned':'qb companion'}>
    {!pinned&&<><header><div><h1>伴随模式</h1></div>{native&&<Link to="/ielts/bank">本地题库 · 按篇组卷 →</Link>}</header>
    {tabs}
    {native&&<p>菜单栏可暂停/继续/切段；全屏隐藏菜单栏时可开启下方紧凑悬浮倒计时。</p>}
    {native&&<Link to="/ielts/jiufen">查看九分记录与错题 →</Link>}
    <p>切换科目暂停并保留进度。{mode==='writing'?'两篇共用总时间，草稿仅存本机。':mode==='listening'?'点 P1–P4 分段计时。':'点 P1–P3 分篇计时。'}</p>
    <div className="qb-tools">{native&&<button onClick={async()=>{if(await native.postMessage({op:'companionApp'})!=='ok')alert('请在应用程序中手动打开九分学长')}}>打开九分学长 ↗</button>}</div></>}
    {pinned&&tabs}
    {backupFailed&&<p role="alert">文件备份写入失败，当前仅保存在应用缓存，请及时复制。</p>}
    {failed&&<p role="alert">计时保存失败，请检查本地存储空间。</p>}
    {run.recovered&&<p>已按上次保存的进度暂停，点击开始计时继续。</p>}
    <div className="qb-card">
    <div className="qb-tools companion-timer"><b>{run.finished?"已结束":config.label+" · "+config.prefix+(run.index+1)} · {remaining?stamp(Math.ceil(remaining)):'时间到'}</b>
      {native&&<button onClick={async()=>{await window.webkit.messageHandlers.bank.postMessage({op:'pin',on:!pinned});pin(!pinned)}}>{pinned?'还原窗口':'置顶小窗 · 跟随全屏'}</button>}
      {native&&<button onClick={()=>{getExamSessionEngine().dispatch({type:'SET_FLOATING_TIMER',payload:{enabled:!floatingTimer}})}}>{floatingTimer?'关闭悬浮倒计时':'紧凑悬浮倒计时'}</button>}
      <button data-timer="-1" disabled={!remaining||!!run.finished} className="qb-primary" onClick={()=>change(run.index,!run.since)}>{run.since?'暂停':'开始计时'}</button>
      <button disabled={!!run.finished} onClick={()=>{change(run.index,false,true)}}>结束练习</button>
      <button aria-label="重计并清空本次练习" onClick={restart}>重计并清空</button>
      {resetUndoEntry&&<button type="button" className="ce-undo-btn" aria-label="撤销重计" onClick={undoRestart}>撤销重计</button>}</div>
    {editUndo&&<div className="qb-tools ce-undo" role="status"><span>{editUndo.label}可撤销。</span><button type="button" aria-label="撤销" onClick={doEditUndo}>撤销</button><button type="button" aria-label="关闭撤销提示" onClick={()=>setEditUndo(null)}>×</button></div>}
    {!pinned&&<div className="qb-tools">
      <button disabled={!!run.since} onClick={newPractice}>新建{config.label}练习</button>
      <label>分钟 <input type="number" min="1" max="180" disabled={!!run.since} value={run.mins} onChange={e=>save({...run,mins:Math.min(180,Math.max(1,+e.target.value))})}/></label></div>}
    <div className="qb-tools">
      <button type="button" aria-label="整组粘贴题名" onClick={()=>{setGroupOpen(o=>!o);setGroupError('')}}>整组粘贴</button>
      <button type="button" aria-label="清空全部题名" onClick={clearAllTitles}>清空全部</button>
    </div>
    {groupOpen&&<div className="ce-group-panel">
      <label>整组题名（每行一条，共 {config.size} 条）
        <textarea aria-label="整组粘贴标题" rows={config.size+1} value={groupText} onChange={e=>{invalidatePaste();setGroupText(e.target.value)}}
          placeholder={Array.from({length:config.size},(_,i)=>config.prefix+(i+1)+' 标题').join('\n')}/></label>
      {groupError&&<p role="alert" className="ce-hint">{groupError}</p>}
      <div className="qb-tools"><button type="button" className="qb-primary" onClick={applyGroup}>应用</button><button type="button" onClick={()=>{setGroupOpen(false);setGroupError('')}}>取消</button></div>
    </div>}
    {run.names.map((name,i)=><div className="qb-tools ce-title-row" key={i}><button data-timer={i} aria-pressed={i===run.index} onClick={()=>change(i,!!run.since&&!!remaining,!!run.finished)}>{config.prefix}{i+1} · {stamp(run.times[i]+(i===run.index?Math.min(elapsed,Math.max(0,run.mins*60-run.times.reduce((a,b)=>a+b,0))):0))}</button>
      <input ref={el=>{titleRefs.current[i]=el}} style={{flex:1,minWidth:0}} placeholder={mode==='writing'?(i?'大作文题目':'小作文题目'):mode==='listening'?'听力第 '+(i+1)+' 段名称':'阅读篇名'} value={name} onPaste={e=>handleTitlePaste(e,i)} onChange={e=>save({...run,names:run.names.map((t,j)=>i===j?e.target.value:t)})}/>
      <CopyTitle key={mode+':'+name} label={config.prefix+(i+1)} name={name} native={native}/>
      <PasteClear pasteLabel={'粘贴'+config.prefix+(i+1)+'题名'} clearLabel={'清空'+config.prefix+(i+1)+'题名'}
        onReplace={t=>replaceTitle(i,firstTitleLine(t))} onClear={()=>replaceTitle(i,'')} focusField={()=>focusTitle(i)} epoch={pasteEpoch} guardRef={pasteEpochRef}/>
    </div>)}
    {mode==='writing'&&<>
      <div className="qb-tools"><b>Task {index+1} · {draft.trim()?draft.trim().split(/\s+/).length:0} / {index?250:150} 词</b>
        <span>建议 {index?40:20} 分钟 · {run.times[index]+Math.min(elapsed,Math.max(0,mins*60-spent))>=(index?2400:1200)?'已到建议用时':'两篇共用倒计时'}</span>
        <CopyTitle key={'body'+index} name={draft} native={native} caption="复制正文"/>
        <CopyTitle key={'full'+index} name={draft.trim()&&run.names[index].trim()?'Task '+(index+1)+' · '+run.names[index].trim()+'\n\n'+draft:''} native={native} caption="复制题目和正文"/>
        <PasteClear pasteLabel="粘贴作文草稿" clearLabel="清空作文草稿" onReplace={t=>replaceField('draft',t)} onClear={()=>replaceField('draft','')} focusField={focusDraft} epoch={pasteEpoch} guardRef={pasteEpochRef}/>
      </div>
      <textarea ref={draftRef} rows={pinned?4:10} aria-label="作文草稿" placeholder="在这里写英文草稿，切换 Task 时自动保留" value={draft}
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
        <label><input type="checkbox" checked={!!run.exam} onChange={e=>save({...run,exam:e.target.checked})}/> 仅成绩标记：完整模考（整卷40题）</label>
      </div><div className="qb-tools">
        <label>{whole?'整卷':'P'+(index+1)} 答对 <input type="number" min="0" max="40" value={fields.correct??''} onChange={e=>whole?save({...run,whole:{total:'40',correct:e.target.value}}):updateResult('correct',e.target.value)}/></label>
        <label>总题 <input type="number" min="1" max={whole?40:39} readOnly={whole} value={fields.total??''} onChange={e=>updateResult('total',e.target.value)}/></label>
        <input aria-label="错题与错因" placeholder="错题号、错因，如 Q3 拼写" value={result.errors||''} onChange={e=>updateResult('errors',e.target.value)}/>
        <b>{score(run)}</b>
      </div><small>仅统计选中方式。结束练习后，同场完整模考的 40 题成绩才进入趋势。{run.finished&&<Link to="/ielts/sets"> 查看整套复盘 →</Link>}</small></> }
      <ReviewPreview run={snapshot} config={config}/>
    </>}
    <div className="qb-tools"><span>笔记</span>
      <PasteClear pasteLabel="粘贴笔记" clearLabel="清空笔记" onReplace={t=>replaceField('notes',t)} onClear={()=>replaceField('notes','')} focusField={focusNotes} epoch={pasteEpoch} guardRef={pasteEpochRef}/>
    </div>
    <textarea ref={notesRef} placeholder="本套作答、分数和复盘笔记"  value={run.notes||''} onChange={e=>save({...run,notes:e.target.value})}/>
    </div>
    {!pinned&&<><div className="qb-tools"><span>复盘分析</span>
      <PasteClear pasteLabel="粘贴复盘分析" clearLabel="清空复盘分析" onReplace={t=>replaceField('analysis',t)} onClear={()=>replaceField('analysis','')} focusField={focusAnalysis} epoch={pasteEpoch} guardRef={pasteEpochRef}/>
    </div><textarea ref={analysisRef} aria-label="复盘分析" rows={5} placeholder="写下自己的分析，或粘贴 AI 反馈和下次练习目标" value={run.analysis||''} onChange={e=>save({...run,analysis:e.target.value})}/>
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
export default function PracticePlan(){
  const [full,setFull]=useState(()=>{
    try{return localStorage.getItem(FULL_UI_KEY)==='1'}catch{return false}
  })
  function exitFull(){
    try{localStorage.removeItem(FULL_UI_KEY)}catch{/* storage unavailable */}
    setFull(false)
  }
  function enterFullMode(){
    try{localStorage.setItem(FULL_UI_KEY,'1')}catch{/* storage unavailable */}
    setFull(true)
  }
  if(full)return <FullCompanion onExit={exitFull}/>
  return <SinglePracticePlan onEnterFull={enterFullMode}/>
}
