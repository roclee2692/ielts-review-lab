export const sessionKey='pair.subjects.v1'
export const pulseKey='pair.pulse.v1'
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
export function score(run){
  const pairs=(run.results||[]).filter(r=>r&&/^\d+$/.test(r.correct)&&/^\d+$/.test(r.total)&&+r.total>0&&+r.total<=40&&+r.correct<=+r.total)
  const hits=pairs.reduce((s,r)=>s+Number(r.correct),0)
  const total=pairs.reduce((s,r)=>s+Number(r.total),0)
  return total?'已录 '+pairs.length+' 段 · 答对 '+hits+'/'+total+' · '+(100*hits/total).toFixed(1)+'%':'未录入有效成绩'
}
export function report(run,config){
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
    else lines.push('答对/总题：'+(r.correct||'待填')+'/'+(r.total||'待填')+'；错题与错因：'+(r.errors||'待核对'))
  })
  if(run.notes)lines.push('作答与笔记\n'+run.notes)
  if(run.analysis)lines.push('已有复盘\n'+run.analysis)
  lines.push('请用中文按分段复盘。依据上面的数据区分事实和推测，缺材料时说明需要补什么，不要编造题目、答案或分数。'+
    (writing?'按任务回应、连贯衔接、词汇和语法分析，引用原句给最小修改。':'分析耗时和错因，按优先级给出具体改进方法。')+'最后给出下一次练习任务和验收标准。')
  return lines.join('\n')
}
