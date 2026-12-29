import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useIelts, useReviewQueue } from '../context/IeltsContext.jsx'
import { IELTS_KEYS, loadIeltsValue } from '../../../services/storage/IeltsStore.js'
import { loadReviewSummaries, reviewRecurrence, loadWritingProgress } from '../storage.js'
import { isConfirmedCause } from '../domain/review.js'
import { buildTestSetReports } from '../domain/testSets.js'
import { resumeSession, completedCompanion } from '../questionBank/companionReview.js'
import { buildAbilityProfile, topRecommendations } from '../domain/learningModel.js'
import { loadState as loadDictationState } from '../dictation/store.js'
import { dueMistakes, listenStats, mistakeList, rateText } from '../domain/speedDictation.js'
import { getWritingLadder } from '../core/index.js'
import { BUNDLED_PAPERS } from '../fullExam/paperLibrary.js'
import './today.css'

const labels={reading:'阅读',listening:'听力',writing:'作文'}
const SECTIONS=[['full','全卷'],['listening','听力'],['reading','阅读'],['writing','写作']]
function printedTest(paper){
  // Cambridge 12 存储索引 1–4 对应印刷 Test 5–8；id 与链接仍用存储索引。
  return paper?.book===12&&paper?.test>=1&&paper?.test<=4?paper.test+4:paper?.test
}
function paperLabel(paper){
  if(paper?.book!=null&&paper?.test!=null)return `剑${paper.book} · Test ${printedTest(paper)}`
  return paper?.title||paper?.id||''
}
function paperSecondaryTitle(paper,label){
  const title=typeof paper?.title==='string'?paper.title.trim():''
  if(!title||title===label)return ''
  if(paper?.book!=null&&paper?.test!=null&&title.includes(String(paper.book))&&(title.includes(String(paper.test))||title.includes(String(printedTest(paper)))))return ''
  return title
}
function isPairedPaper(paper){
  return paper?.kind==='paired'||paper?.originLabel==='精选听读'||/^j\d+$/i.test(String(paper?.id||''))
}
function sectionsForPaper(paper){
  return isPairedPaper(paper)?SECTIONS.filter(([section])=>section==='listening'||section==='reading'):SECTIONS
}
const clock=seconds=>[Math.floor(seconds/60),Math.floor(seconds%60)].map(n=>String(n).padStart(2,'0')).join(':')

function currentWork(){
  const state=resumeSession(loadIeltsValue(IELTS_KEYS.sessions,{}),loadIeltsValue(IELTS_KEYS.pulse,null))
  const run=state[state.active]
  if(!run || run.finished || (!run.names.some(Boolean) && !run.times.some(Boolean) && !run.recovered &&
    !run.notes && !run.analysis && !run.whole && !run.results?.some(Boolean) && !Object.values(run.drafts||{}).some(Boolean)))return null
  const remaining=Math.max(0,run.mins*60-run.times.reduce((s,t)=>s+t,0))
  return {run,subject:state.active,remaining}
}

export default function TodayPage(){
  const {records,vocabState,drillState}=useIelts()
  const queue=useReviewQueue()
  const [now,tick]=useState(Date.now)
  useEffect(()=>{
    const id=setInterval(()=>tick(Date.now()),60000)
    return ()=>clearInterval(id)
  },[])
  const sessions=loadReviewSummaries()
  const speed=loadIeltsValue(IELTS_KEYS.speed,{rows:[],runs:[]})
  const due=dueMistakes(mistakeList([],{},speed.rows),now)
  const delayed=listenStats(speed,(_,r)=>r.delayed)
  const scores=listenStats(speed)
  const active=currentWork()
  const mock=loadIeltsValue(IELTS_KEYS.mock,null)
  const submissions=loadWritingProgress().submissions
  const draft=Object.entries(loadIeltsValue(IELTS_KEYS.drafts,{}))
    .filter(([id,d])=>d.text?.trim()&&(
      submissions?.[id]?.draft!==d.text||submissions[id].at<d.at
    )).sort((a,b)=>b[1].at-a[1].at)[0]
  // 到期错题一条不少；但作为“错因建议”展示的标签只用本人确认过的错因。
  const confirmedCauses=new Set(records.filter(isConfirmedCause).map(record=>String(record.errorCause||'').trim()))
  const issue=queue.mistakeGroups.find(group=>confirmedCauses.has(group.cause))
  const focus=reviewRecurrence(records,sessions).find(item=>item.recurred>0)
  const reminders=[]
  if(mock&&!mock.done)reminders.push(['阅读分篇',mock.end<=now?'时间已到，查看交卷结果':'返回未交卷的练习','/ielts/mock'])
  if(due.length)reminders.push(['隔日盲测',due.length+' 个词已满 24 小时，只播一遍','/ielts/dictation?drill=due'])
  if(issue)reminders.push([issue.cause,issue.count+' 道到期错题，先独立重做','/ielts/review?cause='+encodeURIComponent(issue.cause)])
  if(queue.totalDue>(issue?.count||0))reminders.push(['全部到期任务',queue.totalDue+' 项 · 错题、替换和收藏词块','/ielts/review'])
  if(draft)reminders.push(['继续写作',getWritingLadder().find(step=>step.id===draft[0])?.title||'已保存的草稿','/ielts/writing?step='+encodeURIComponent(draft[0])])
  const profile=buildAbilityProfile({reading:vocabState.reading,drillState,dictationState:loadDictationState(),now})
  for(const advice of topRecommendations(profile,2))reminders.push([advice.title,advice.detail,advice.to])
  const recent=buildTestSetReports(completedCompanion()).sort((a,b)=>b.latestAt-a.latestAt)[0]
  const first=sessions[0]
  const subtitle=active?labels[active.subject]+' · '+(active.subject==='writing'?'Task ':'P')+(active.run.index+1):'阅读 / 听力 / 写作'
  const papers=(Array.isArray(BUNDLED_PAPERS)?BUNDLED_PAPERS:[]).filter(paper=>paper?.id).slice(0,4)
  return <div className="day-view">
    <header className="day-heading"><h1>今日训练</h1><time>{new Date(now).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})}</time></header>
    <section className="day-papers" aria-label="离线试卷">
      <Link to="/ielts/exam" className="day-exam-cta" data-testid="day-exam-cta" aria-label="模考：听力、阅读、写作，统一交卷">
        <strong>模考</strong>
        <small>听力 → 阅读 → 写作 · 统一交卷</small>
        <span>查看全部 →</span>
      </Link>
      {papers.map(paper=>{
        const label=paperLabel(paper)
        const secondary=paperSecondaryTitle(paper,label)
        return <div className="day-paper-row" key={paper.id}>
          <span className="day-paper-title"><b>{label}</b>{secondary&&<small>{secondary}</small>}</span>
          <span className="day-paper-links">{sectionsForPaper(paper).map(([section,text])=><Link key={section} to={`/ielts/exam?paper=${encodeURIComponent(paper.id)}&section=${section}`}>{text}</Link>)}</span>
        </div>
      })}
    </section>
    <section className="day-banner" aria-label="伴随练习">
      <div><small>{subtitle}</small>
        <h2>{active?active.run.names[active.run.index]||'继续上次练习':'伴随模式'}</h2>
        <p>{active?(active.remaining?'已暂停 · 剩余 '+clock(Math.ceil(active.remaining)):'时间已到 · 可补录成绩和错因'):'选好题目，在这里分篇计时、记录成绩。'}</p>
      </div>
      {active&&<div className="day-times">{active.run.times.map((n,i)=><div key={i} data-current={i===active.run.index}>
        <span>{active.subject==='writing'?'Task ':'P'}{i+1}</span> <b>{clock(n)}</b>
      </div>)}</div>}
      <Link className="day-start" to="/ielts/companion">{active?'继续练习':'打开伴随'} <span>→</span></Link>
    </section>
    <div className="day-grid">
      <section className="day-panel">
        <header><h2>今天该复习</h2><Link to="/ielts/review">复习计划 →</Link></header>
        {reminders.length?reminders.map(([title,detail,path],i)=><Link key={path+'-'+i} className="day-task" to={path}>
          <span className="day-index">{String(i+1).padStart(2,'0')}</span>
          <span><b>{title}</b><small>{detail}</small></span><span>↗</span>
        </Link>):<div className="day-clear"><b>今天没有到期任务</b><p>完成一轮听写或导入复盘后，需要巩固的内容会出现在这里。</p></div>}
        <div className="day-actions"><Link to="/ielts/dictation">拼写听写</Link><Link to="/ielts/reading">阅读复盘</Link><Link to="/ielts/listening">听力复盘</Link><Link to="/ielts/bank">练习题库</Link></div>
      </section>
      <section className="day-panel">
        <header><h2>训练反馈</h2><Link to="/ielts/analysis">详细分析 →</Link></header>
        <div className="day-metric"><span>隔日首听正确率</span><b>{delayed.total?rateText(delayed):'待复测'}</b></div>
        <div className="day-metric"><span>累计首听限时正确率</span><b>{scores.total?rateText(scores):'待训练'}</b></div>
        <Link className="day-evidence" to="/ielts/mistakes"><small>反复出现的错因</small>
        {focus?<><b>{focus.cause}</b><p>{labels[focus.module]} · 本人确认的错因，后续 {focus.sessionsAfter} 次可比复盘中出现 {focus.recurred} 次</p></>:<p>还没有本人确认后重复出现的错因。</p>}</Link>
      </section>
    </div>
    {recent&&<Link to={'/ielts/sets?attempt='+encodeURIComponent(recent.id)} className="day-recent">
      <span>最近伴随 · {labels[recent.module]}</span><b>{recent.title}</b><span>{recent.correct} / {recent.total} →</span>
    </Link>}
    {first&&<Link to="/ielts/mistakes" className="day-recent"><span>最近复盘</span><b>{first.source}</b><span>{first.origin==='ai'?'AI · '+first.entryCount+' 条':first.correct+' / '+first.total} →</span></Link>}
  </div>
}
