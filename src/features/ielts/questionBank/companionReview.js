import { loadIeltsValue } from '../../../services/storage/IeltsStore.js'
import { reviewPrompt } from '../domain/bulkReview.js'
export const sessionKey='pair.subjects.v1'
export const pulseKey='pair.pulse.v1'
// Serialize these identities on the next edit. Until then an old session
// must resolve to the same key when switching between review and practice.
export function withAttemptIds(state){
  const next={...state}
  for(const mode of ['reading','listening','writing']){
    const run=state[mode]
    if(run&&!run.attemptId)next[mode]={...run,attemptId:'pair-legacy-'+mode+'-'+(state.savedAt||run.since||0)}
  }
  return next
}
export function resumeSession(state,pulse){
  const row=state[state.active]
  if(!row?.since||(!state.savedAt&&pulse?.since!==row.since))return state
  const last=pulse?.since===row.since?pulse.at:state.savedAt
  const budget=Math.max(0,row.mins*60-row.times.reduce((a,b)=>a+b,0))
  const seconds=Math.max(0,Math.min(budget,((last||row.since)-row.since)/1000))
  return {...state,[state.active]:{...row,since:0,recovered:true,
    times:row.times.map((n,i)=>i===row.index?n+seconds:n)}}
}
export function searchTerm(name){
  const full=name.trim()
  return full.replace(/\s*[（(]?\p{Script=Han}.*$/u,'').trim()||full
}
const valid=r=>r&&/^\d+$/.test(r.correct)&&/^\d+$/.test(r.total)&&+r.total>0&&+r.total<=40&&+r.correct<=+r.total
// Version 0.8 allowed a whole score to be typed into a single part.
export function wholeScore(run){
  if(run.whole)return run.whole
  const legacy=(run.results||[]).filter(r=>valid(r)&&+r.total===40)
  return legacy.length===1?{total:'40',correct:String(legacy[0].correct)}:{total:'40'}
}
export function scoreInfo(run){
  if(run.scoreMode==='whole'){
    const whole=wholeScore(run)
    return valid(whole)&&+whole.total===40
      ?{hits:+whole.correct,total:40,whole:true}
      :{error:'请填写整卷答对数（0–40）'}
  }
  const rows=run.results||[]
  const pairs=rows.filter(valid)
  const hits=pairs.reduce((sum,r)=>sum+Number(r.correct),0)
  const total=pairs.reduce((sum,r)=>sum+Number(r.total),0)
  if(total>40||pairs.some(p=>+p.total===40))return {error:'分篇不能填整卷成绩，请切换到整卷或修改分篇记录'}
  const invalid=rows.some(r=>r&&(r.correct||r.total)&&!valid(r))
  return {hits,total,count:pairs.length,invalid}
}
export function score(run){
  const {hits,total,count,whole,error,invalid}=scoreInfo(run)
  if(error)return error
  if(!total)return invalid?'请核对答对数与题量':'未录入有效成绩'
  return (whole?'整卷':'已录 '+count+' 段')+' · 答对 '+hits+'/'+total+' · '+(100*hits/total).toFixed(1)+'%'+(invalid?' · 有未计入的无效成绩':'')
}

// A companion score always belongs to its own run. Editing a finished score
// updates that same entry; a new practice gets its own identity.
export function completedCompanion(state=loadIeltsValue(sessionKey,{}), mistakes=[]){
  const records=[]
  const causes=new Map()
  for(const record of mistakes){
    const id=record.metadata?.attemptId
    if(!id||!record.metadata.bulk||!record.errorCause||record.domain!=='ielts')continue
    if(record.metadata.kind!=='答案不同'&&!(record.metadata.loss>0))continue
    const key=record.module+'|'+id
    if(!causes.has(key))causes.set(key,[])
    causes.get(key).push({cause:record.errorCause,count:1})
  }
  for(const module of ['reading','listening']){
    const history=state[module+'History']
    for(const run of [state[module],...(Array.isArray(history)?history:[])]){
      if(!run?.finished||!run.finishedAt||!run.attemptId)continue
      const info=scoreInfo(run)
      if(!info.total||info.invalid||info.error)continue
      const title=run.names.filter(Boolean).join(' / ')||'伴随练习'
      const base={attemptId:run.attemptId,attemptTitle:title,module,origin:'companion',createdAt:run.finishedAt,
        eligible:!!run.exam && info.total===40,attemptSeconds:Math.round(run.times.reduce((a,b)=>a+b,0))}
      const attemptCauses=causes.get(module+'|'+run.attemptId)||[]
      if(info.whole)records.push({...base,attemptCauses,elapsedSeconds:base.attemptSeconds,source:title,id:run.attemptId,fullPaper:true,total:40,correct:info.hits,wrong:40-info.hits})
      else (run.results||[]).forEach((r,i)=>{
        if(valid(r))records.push({...base,attemptCauses,id:run.attemptId+'-'+i,source:run.names[i]||'P'+(i+1),partNumber:i+1,
          elapsedSeconds:Math.round(run.times[i]),total:+r.total,correct:+r.correct,wrong:r.total-r.correct})
      })
    }
  }
  return records
}
export function practiceSummary(run,config){
  const writing=config.label==='作文'
  const total=run.times.reduce((a,b)=>a+b,0)
  const lines=['雅思'+config.label+'复盘 · 用时 '+Math.floor(total/60)+' 分 '+Math.floor(total%60)+' 秒 / '+run.mins+' 分钟']
  if(!writing)lines.push(score(run))
  run.names.forEach((title,i)=>{
    const part=config.prefix+(i+1),r=run.results?.[i]||{}
    const draft=run.drafts?.[i]?.trim()
    lines.push(part+' '+(title||'未填题名')+' · '+Math.floor(run.times[i])+' 秒')
    if(title.trim())lines.push('搜索词：IELTS '+config.label+' '+searchTerm(title))
    if(writing)lines.push(draft?draft.split(/\s+/).length+' 词\n'+draft:'未提供正文')
    else if(run.scoreMode==='whole')lines.push('错题与错因：'+(r.errors||'待核对'))
    else lines.push('答对/总题：'+(r.correct??'待填')+'/'+(r.total||'待填')+'；错题与错因：'+(r.errors||'待核对'))
  })
  if(run.notes)lines.push('作答与笔记\n'+run.notes)
  if(run.analysis)lines.push('已有复盘\n'+run.analysis)
  return lines.join('\n')
}
export function report(run,config){
  const data=practiceSummary(run,config)
  if(config.label!=='作文')return reviewPrompt(config.label==='听力'?'listening':'reading',data)
  const lines=[data]
  lines.push('请用中文按分段复盘。依据上面的数据区分事实和推测，缺材料时说明需要补什么，不要编造题目、答案或分数。'+
    '按任务回应、连贯衔接、词汇和语法分析，引用原句给最小修改。最后给出下一次练习任务和验收标准。')
  return lines.join('\n')
}
