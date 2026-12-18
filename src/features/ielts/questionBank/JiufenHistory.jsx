import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import './bank.css'
import {searchTerm} from './companionReview.js'

const native=window.webkit?.messageHandlers?.bank
async function load(){
  const data=JSON.parse(await native.postMessage({op:'jiufenHistory'}))
  if(!data)return null
  if(!Array.isArray(data.rows)||!data.days||!Object.values(data.days).every(Number.isInteger)||
    !data.rows.every(r=>Array.isArray(r)&&Object.hasOwn(data.days,r[0])&&typeof r[3]==='string'&&Number.isFinite(r[4])&&
      (r[5]==null||r[5].every(Number.isInteger))))throw Error('记录格式不正确')
  return data
}

const keyName='pair.jiufen.v1'
function promptFor([d,t,k,title,percent,missed,count],note){
  return [d+' '+t+' · '+k+' · '+title,'搜索词：IELTS '+k+' '+searchTerm(title),
    '正确率 '+percent+'%'+(count?' · 共 '+count+' 题':''),
    missed==null?'错题号待核对':missed.length?'错题 '+missed.map(n=>'Q'+n).join('、'):'全部正确',
    note||''].join('\n')
}
function Copy({text,label}){
  const [message,show]=useState('')
  return <button onClick={async()=>{
    try{
      const result=await native.postMessage({op:'copyTitle',text:'请根据以下雅思练习记录复盘，区分事实与推测。缺少原题时不要编造答案，请列出还需补充的材料、重点错因和下次训练计划。\n'+text})
      show(result==='ok'?'已复制':'复制失败')
    }catch{show('复制失败')}
    setTimeout(()=>show(''),1500)
  }}>{message||label}</button>
}

export default function JiufenHistory(){
  const [reviews,update]=useState(()=>JSON.parse(localStorage.getItem(keyName)||'{}'))
  const [failure,failed]=useState(false)
  const recordId=r=>JSON.stringify(r.slice(0,4))
  function saveReview(row,text){
    const next={...reviews,savedAt:Date.now(),[recordId(row)]:text}
    try{
      const value=JSON.stringify(next)
      localStorage.setItem(keyName,value)
      update(next)
      native.postMessage({op:'checkpoint',key:keyName,text:value}).then(v=>failed(v!=='ok')).catch(()=>failed(true))
    }catch{failed(true)}
  }
  const [data,set]=useState(),[err,warn]=useState('')
  const [date,day]=useState(''),[kind,subject]=useState(''),[term,search]=useState(''),[wrong,filter]=useState(false)
  const [jump,setJump]=useState({key:'',busy:false,message:''})
  async function review(date,time,subject,title){
    const key=date+time+title
    setJump({key,busy:true,message:'正在定位本次练习…'})
    try{
      const message=await native.postMessage({op:'jiufenReview',date,time,subject,title})
      setJump({key,busy:false,message})
    }catch{setJump({key,busy:false,message:'定位失败，请在九分学长的听阅历史中查看。'})}
  }
  async function reload(){
    try{set(await load());warn('')}catch{warn('无法读取本地记录，请检查文件格式。')}
  }
  useEffect(()=>{reload()},[])
  const days=Object.keys(data?.days||{}).sort().reverse()
  const rows=data?.rows||[]
  const checked=rows.filter(r=>r[5]!=null)
  const total=days.reduce((a,d)=>a+data.days[d],0)
  const visible=rows.filter(r=>(!date||date===r[0])&&(!kind||kind===r[2])&&r[3].toLowerCase().includes(term.trim().toLowerCase())&&(!wrong||r[5]?.length))
  return <div className="qb">
    <header><div><small>九分学长 · 本机快照</small><h1>听阅历史与错题</h1></div><Link to="/ielts/companion">伴随模式</Link></header>
    <div className="qb-tools"><button onClick={reload}>重读本地记录</button>
      <button onClick={()=>native.postMessage({op:'companionApp'})}>打开九分学长 ↗</button></div>
    {err&&<p role="alert">{err}</p>}
    {data===null&&<p>本机暂无九分记录。</p>}
    {data&&<>
      <div className="qb-card"><h2>{days.length} 天 · {total} 篇 · 共做 {data.questions} 题</h2>
        <p>已读取 {rows.length} 篇成绩，已核对 {checked.length} 篇的逐题结果，共 {checked.reduce((sum,r)=>sum+r[5].length,0)} 道错题（含重做）。</p>
        <p>本地快照不会自动更新。定位使用 macOS 辅助功能，请先打开九分学长并返回目录。若弹出 Review 模式选择，点击「进入 Review 页面」。也可手动选择「统计 → 听阅历史 → 对应日期 → 查看上次结果」。</p>
      </div>
      <div className="qb-tools"><button aria-pressed={!date} onClick={()=>day('')}>全部日期</button>
        {days.map(d=><button key={d} aria-pressed={date===d} onClick={()=>day(d)}>{d.slice(5)} · {data.days[d]} 篇</button>)}</div>
      <div className="qb-tools"><input placeholder="搜索篇名" value={term} onChange={e=>search(e.target.value)}/>
        {['','听力','阅读'].map(k=><button key={k} aria-pressed={kind===k} onClick={()=>subject(k)}>{k||'全部科目'}</button>)}
        <label><input type="checkbox" checked={wrong} onChange={()=>filter(!wrong)}/> 只看已核对的错题</label></div>
      {failure&&<p role="alert">存档异常，请先复制备份。</p>}
      {visible.length>0&&<Copy label={'复制筛选结果给 AI · '+visible.length+' 篇'} text={visible.map(row=>promptFor(row,reviews[recordId(row)])).join('\n\n')}/>}
      {!visible.length&&<p>当前筛选下暂无已读取的记录。</p>}
      {visible.map(([d,t,k,title,percent,missed,count],i)=><div className="qb-card" key={d+t+title+i}>
        <small>{d} · {t} · {k}</small><h2>{title} {percent}%</h2>
        {count&&missed&&<small>答对 {count-missed.length} / {count}</small>}
        <p>{missed==null?'错题号待核对':missed.length?'错题 '+missed.map(n=>'Q'+n).join(' · '):'全部正确'}</p>
        <details><summary>复盘分析 · 本地自动保存</summary>
          <textarea aria-label={title+' 复盘分析'} value={reviews[recordId(visible[i])]||''} onChange={e=>saveReview(visible[i],e.target.value)}/>
        </details>
        <Copy label="复制给 AI" text={promptFor(visible[i],reviews[recordId(visible[i])])}/>
        <button className="jiufen-jump" disabled={jump.busy} onClick={()=>review(d,t,k,title)}>打开本次解析 ↗</button>
        {jump.key===d+t+title&&<p role="status">{jump.message}</p>}
      </div>)}
    </>}
  </div>
}
