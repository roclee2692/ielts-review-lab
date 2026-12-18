import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { compose, randomSet, passage, start, change, grade, labels, types } from './exam.js'
import sample from './sample.json'
import { loadMaterials, saveReviewSummary } from '../storage.js'
import { useIelts } from '../context/IeltsContext.jsx'
import { mistakeFromResult } from '../domain/review.js'
import { addMistakeRecords } from '../../../services/storage/MistakesStore.js'
import { downloadJson } from '../download.js'
import './mock.css'

const builtin=sample.map(passage)
const read=(name,fallback)=>{
  try {return JSON.parse(localStorage.getItem('ielts.mock.'+name)) ?? fallback} catch {return fallback}
}
function save(name,data){
  localStorage.setItem('ielts.mock.'+name,JSON.stringify(data))
}
function clock(ms){
  const s=Math.max(0,Math.ceil(ms/1000))
  return [Math.floor(s/60),s%60].map(v=>String(v).padStart(2,'0')).join(':')
}
function bank(){
  const pool=builtin.slice()
  for(const row of [...read('bank',[]),...loadMaterials().filter(p=>p.module==='reading')]){
    try{
      const p=passage(row)
      if(!pool.some(x=>x.passage===p.passage)) pool.push(p)
    }catch { /* Partial review records cannot be used as exam questions. */ }
  }
  return pool
}

function Builder({begin,previous}){
  const [pool,setPool]=useState(bank)
  const [picks,setPicks]=useState(builtin)
  const [fresh,setFresh]=useState(false)
  const [message,tell]=useState('')
  const [form,edit]=useState(null)
  const used=read('used',[])
  const count=picks.reduce((n,p)=>n+p.questions.length,0)
  function add(data){
    const rows=(Array.isArray(data)?data:[data]).map(passage)
    const next=pool.slice()
    for(const p of rows) {
      if(next.some(a=>a.passage===p.passage)) continue
      next.push(p)
    }
    if(next.length===pool.length) throw Error('没有新增文章，请检查内容是否重复。')
    save('bank',[...read('bank',[]),...next.slice(pool.length)])
    setPool(next)
    if(rows.length===3 && rows.every((p,i)=>!p.part||p.part===i+1) && new Set(rows.map(p=>p.passage)).size===3){
      setPicks(rows.map(p=>next.find(x=>x.passage===p.passage)))
    }
    tell('已导入 '+(next.length-pool.length)+' 篇，可在下方选择。')
    edit(null)
  }
  return <div className="mock-builder">
    <div className="mb-head"><div><small>ACADEMIC READING</small><h1>阅读模考</h1></div>
      <button onClick={()=>downloadJson('reading-sample.json',sample)}>下载样卷模板</button></div>
    <div className="mb-hero">
      <small>IELTS REVIEW LAB  /  READING</small>
      <h2>60 <span>分钟</span> 3 <span>篇</span> 40 <span>题</span></h2>
      <p>自由切换三篇文章，交卷后统一判分。关窗或休眠仍计时，重新打开可续答。</p>
      <button className="launch" onClick={()=>{try{compose(picks);begin(picks)}catch(e){tell(e.message)}}}>开始考试 →</button>
      <span className="mb-count">已选 {count} / 40 题</span>
    </div>
    <div className="mb-head"><h3>本场试卷</h3><div className="mb-tools">
      <label><input type="checkbox" checked={fresh} onChange={e=>setFresh(e.target.checked)}/> 随机时仅未做</label>
      <button onClick={()=>{try{const next=randomSet(pool,fresh?pool.filter(p=>used.includes(p.title)).map(p=>p.passage):[]);setPicks(next);tell(next.every((p,i)=>p.passage===picks[i].passage)?'抽中当前组合。可导入更多材料。':'') }catch(e){tell(e.message)}}}>随机组卷</button></div></div>
    {message&&<p role="status">{message}</p>}
    {picks.map((p,i)=><div className="mb-row" key={i}>
      <strong>0{i+1}</strong><div><select aria-label={'Passage '+(i+1)} value={pool.indexOf(p)} onChange={e=>{setPicks(picks.map((a,j)=>j===i?pool[+e.target.value]:a));tell('')}}>
      {pool.map((x,j)=>(!x.part||x.part===i+1)&&<option value={j} key={j}>{x.title} {used.includes(x.title)?' · 已做':''}</option>)}</select>
      <p>{builtin.includes(p)?'原创样卷 · 非真题':'本地材料'} {[...new Set(p.questions.map(q=>types[q.type]))].join(' / ')}</p></div>
      <span>{p.questions.length} 题</span></div>)}
    <div className="mb-head"><h3>本地题库 · {pool.length} 篇</h3><div className="mb-tools">
      <button onClick={()=>edit(form?null:{title:'',passage:'',questionsText:'',answersText:'',part:0})}>{form?'收起录入':'粘贴文章与题目'}</button>
      <label className="mb-file">导入 JSON<input type="file" accept=".json,application/json" onChange={async e=>{
        const f=e.target.files[0]; e.target.value=''
        if(!f) return
        try{if(f.size>2000000) throw Error('单个文件请控制在 2 MB 内');add(JSON.parse(await f.text()))}catch(err){tell(err.message)}
      }}/></label></div></div>
    <p>自动列出阅读复盘中有完整正文、题干和答案的材料。只导入有权使用的内容，试卷留在本机。</p>
    {form&&<div className="mb-form">
      <select aria-label="篇次" value={form.part} onChange={e=>edit({...form,part:+e.target.value})}>{['不限篇次','Passage 1','Passage 2','Passage 3'].map((s,i)=><option value={i} key={s}>{s}</option>)}</select>
      {Object.entries({title:'文章标题',passage:'英文原文，段落之间留空行',questionsText:'题目，每题一行。可加入 Write TRUE, FALSE or NOT GIVEN. 等分组说明。',answersText:'答案册，每行一个题号和答案，例如 1 TRUE'}).map(([key,label])=><textarea aria-label={label} key={key} rows={key==='title'?1:5} placeholder={label} value={form[key]} onChange={e=>edit({...form,[key]:e.target.value})}/>)}
      <button onClick={()=>{try{add(form)}catch(e){tell(e.message)}}}>校验并加入题库</button>
    </div>}
    {previous&&<button onClick={previous}>查看上次交卷结果</button>}
  </div>
}

function Response({q,value,answer}){
  if(!q.options.length) return <input autoComplete="off" spellCheck="false" maxLength={140} aria-label={'Answer '+q.number} value={value} onChange={e=>answer(e.target.value)}/>
  const multi=q.type==='mcq-multi'
  const selected=value.split(',').filter(Boolean)
  return <div className={labels[q.type]||q.type==='matching'?'mx-inline':''}>{q.options.map((opt,i)=>{
    const v=q.values[i], active=selected.includes(v)
    return <label key={v} className={active?'mx-picked':''}><input type={multi?'checkbox':'radio'} name={q.id} checked={active} onChange={()=>answer(multi?(active?selected.filter(a=>a!==v):[...selected,v]).join(','):v)}/> {opt}</label>
  })}</div>
}
function TextPanel({text,marks,update}){
  const body=useRef(null)
  const [selection,setSelection]=useState(null)
  function select(){
    const sel=window.getSelection()
    if(!sel.rangeCount || sel.isCollapsed) return setSelection(null)
    const range=sel.getRangeAt(0)
    if(!body.current.contains(range.commonAncestorContainer)) return
    const prefix=range.cloneRange()
    prefix.selectNodeContents(body.current)
    prefix.setEnd(range.startContainer,range.startOffset)
    const a=prefix.toString().length,b=a+range.toString().length
    setSelection([a,b])
  }
  return <>
    <div className="mx-high">{selection?<button onClick={()=>{
      const [a,b]=selection
      update([...marks.filter(([x,y])=>y<=a||x>=b),[a,b]].sort((x,y)=>x[0]-y[0]))
      setSelection(null); window.getSelection().removeAllRanges()
    }}>高亮选中文字</button>:'选中文字可高亮 · 点击高亮取消'}</div>
    <div className="mx-prose" ref={body} onMouseUp={select}>{marks.map(([a,b],i)=><span key={a}>{text.slice(i?marks[i-1][1]:0,a)}<mark onClick={()=>update(marks.filter(([x])=>x!==a))}>{text.slice(a,b)}</mark></span>)}{text.slice(marks.at(-1)?.[1]||0)}</div>
  </>
}
function Desk({s,send}){
  const [now,tick]=useState(Date.now)
  const [dialog,show]=useState(false)
  const [size,resize]=useState(17)
  const left=useRef(null),right=useRef(null)
  const p=s.paper[s.part]
  const done=Object.values(s.answers).filter(x=>x.trim()).length
  const flagged=Object.values(s.flags).filter(Boolean).length
  useEffect(()=>{
    const check=()=>{const t=Date.now();tick(t);if(t>=s.end) send({done:true})}
    const id=setInterval(check,300)
    window.addEventListener('focus',check)
    document.addEventListener('visibilitychange',check)
    return ()=>{clearInterval(id);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check)}
  },[s.end,send])
  function go(i,id){
    if(i!==s.part){
      send({part:i,scroll:{...s.scroll,[s.part]:[left.current.scrollTop,right.current.scrollTop]}})
    }
    requestAnimationFrame(()=>{
      if(!left.current) return
      if(i!==s.part) {
        const [a,b]=s.scroll[i]||[0,0]
        left.current.scrollTop=a; right.current.scrollTop=b
      }
      if(id) document.getElementById(id)?.scrollIntoView({block:'start'})
    })
  }
  function patch(k,id,value){send({[k]:{...s[k],[id]:value}})}
  return <section className="mx" style={{'--size':size+'px'}}>
    <header><strong>IELTS Lab <span>Academic Reading</span></strong>
      <time className={s.end-now<=300000?'mx-late':''}>{clock(s.end-now)}</time>
      <div><button aria-label="缩小字号" onClick={()=>resize(Math.max(14,size-1))}>A−</button><button aria-label="放大字号" onClick={()=>resize(Math.min(23,size+1))}>A+</button>
      <button className="mx-main" onClick={()=>show(true)}>交卷</button></div>
    </header>
    <div className="mx-body">
      <article ref={left}><small>READING PASSAGE {s.part+1}</small><h1>{p.title}</h1>
        <TextPanel key={s.part} text={p.passage} marks={s.marks[s.part]||[]} update={m=>patch('marks',s.part,m)}/>
      </article>
      <aside ref={right}>{p.questions.map((q,j)=>{
        const prev=p.questions[j-1]
        const group=!prev||prev.type!==q.type||prev.instruction!==q.instruction
        return <div key={q.id} id={q.id} className="mx-question">
          {group&&<h3>{q.instruction||({tfng:'Do the following statements agree with the information in the text?',ynng:'Do the statements agree with the views of the writer?',matching:'Which paragraph contains the following information?',mcq:'Choose the correct letter.',gap:'Complete the sentences.','mcq-multi':'Select all required answers.'})[q.type]}</h3>}
          <div className="mx-stem"><b>{q.number}</b><span>{q.prompt}</span>
            <button aria-label={'Flag '+q.number} aria-pressed={!!s.flags[q.id]} onClick={()=>patch('flags',q.id,!s.flags[q.id])}>{s.flags[q.id]?'★':'☆'}</button></div>
          <Response q={q} value={s.answers[q.id]||''} answer={v=>patch('answers',q.id,v)}/>
          <div className="mx-actions"><details><summary>{s.notes[q.id]?'查看笔记':'笔记'}</summary><textarea aria-label={'Note '+q.number} value={s.notes[q.id]||''} maxLength={1500} onChange={e=>patch('notes',q.id,e.target.value)}/></details>
          {s.answers[q.id]&&<button onClick={()=>patch('answers',q.id,'')}>清空</button>}</div>
        </div>
      })}</aside>
    </div>
    <footer><div className="mx-info">已答 {done} / 40 · ★ {flagged} · 切换文章不暂停</div>
      <nav>{s.paper.map((a,i)=><div className={i===s.part?'mx-on':''} key={i}>
        <button className="mx-part" onClick={()=>go(i)}>Passage {i+1} {a.questions.filter(q=>s.answers[q.id]?.trim()).length}/{a.questions.length}</button>
        <div>{a.questions.map(q=><button aria-label={'Question '+q.number} className={(s.answers[q.id]?.trim()?'mx-answered ':'')+(s.flags[q.id]?'mx-flag':'')} key={q.id} onClick={()=>go(i,q.id)}>{q.number}</button>)}</div>
      </div>)}</nav>
    </footer>
    {dialog&&<div className="mx-cover"><div role="dialog" aria-modal="true" aria-label="确认交卷">
      <h2>结束本场考试？</h2><p>还有 {40-done} 题未答，{flagged} 题已标记。交卷后无法修改。</p>
      <button autoFocus onClick={()=>show(false)}>继续检查</button> <button className="mx-main" onClick={()=>send({done:true})}>确认交卷</button>
    </div></div>}
  </section>
}

function Result({s,back,send}){
  const {parts,correct,band}=grade(s)
  const {refreshRecords}=useIelts()
  const [selected,pick]=useState(0)
  const [wrong,filter]=useState(false)
  const part=parts[selected]
  function sync(){
    const errors=[]
    for(const p of parts){
      saveReviewSummary({...p, origin:'mock', attemptId:'mock-'+s.start})
      for(const q of p.results) if(!q.correct) errors.push(mistakeFromResult(p,q,{locationHint:q.explanation}))
    }
    if(errors.length) addMistakeRecords(errors)
    refreshRecords()
    send({synced:true})
  }
  return <div className="mock-builder">
    <div className="mb-head"><h1>{s.expired?'时间到，已交卷':'模考结果'}</h1><button onClick={back}>返回组卷</button></div>
    <div className="mb-hero"><small>ACADEMIC READING / {clock(s.entered-s.start)}</small><h2>{correct} / 40 <span>参考 Band {band.toFixed(1)}</span></h2>
    <p>仅按原始分估算，非官方成绩。同步后未答题也会计入错题。</p>
    {s.synced?<Link to="/ielts/sets">已同步 · 查看整套复盘 →</Link>:<button className="launch" onClick={sync}>同步到整套复盘与错题库</button>}</div>
    <div className="mb-head"><div className="mb-tools">{parts.map((p,i)=><button aria-pressed={i===selected} key={i} onClick={()=>pick(i)}>P{i+1} {p.correct}/{p.total} {clock(s.times[i])}</button>)}</div><label><input type="checkbox" checked={wrong} onChange={e=>filter(e.target.checked)}/> 仅错题</label></div>
    <h3>{part.title}</h3>
    <details><summary>展开原文与高亮</summary><TextPanel key={selected} text={s.paper[selected].passage} marks={s.marks[selected]||[]} update={marks=>send({marks:{...s.marks,[selected]:marks}})}/></details>
    {part.results.filter(q=>!wrong||!q.correct).map(q=><div className="mb-review" key={q.id}><strong>{s.flags[q.id]?'★ ':''}{q.number}. {q.prompt}</strong>
      {q.options.length && !labels[q.type]?<p>{q.options.join(' ')}</p>:null}
      <div className={q.correct?'mb-good':'mb-bad'}>{q.correct?'✓':'✗'} {q.userAnswer||'未答'} · 答案 {q.key}</div>
      <p>{q.explanation} {s.notes[q.id]&&' 笔记 · '+s.notes[q.id]}</p>
    </div>)}
  </div>
}
export default function MockPage(){
  const [s,set]=useState(()=>{const last=read('run',null);return last&&!last.done?change(last,{}):last})
  const [building,build]=useState(()=>!s||s.done)
  const [error,warn]=useState('')
  useEffect(()=>{
    if(!s)return
    try{
      save('run',s)
      if(s.done)save('used',[...new Set([...read('used',[]),...s.paper.map(p=>p.title)])])
      warn('')
    }catch{warn('本地空间不足，自动保存失败，请勿关闭窗口。')}
  },[s])
  function send(patch){set(prev=>prev.done?{...prev,...patch}:change(prev,patch))}
  return <>
    {error&&<div className="mx-alert" role="alert">{error}</div>}
    {building?<Builder previous={s?.done?()=>build(false):null} begin={parts=>{
      const next=start(parts)
      save('run',next)
      set(next);build(false)
    }}/>:s.done?<Result s={s} send={send} back={()=>build(true)}/>:<Desk s={s} send={send}/>}
  </>
}
