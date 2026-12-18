import { evaluateQuestions, reviewStats } from '../domain/review.js'
import { rawToBand } from '../core/bands.js'
import { buildQuestionsFromBoxes } from '../domain/entry.js'

export const duration = 3600000
export const labels = { tfng: ['TRUE','FALSE','NOT GIVEN'], ynng: ['YES','NO','NOT GIVEN'] }
export const types = { gap:'填空', tfng:'判断', ynng:'观点判断', mcq:'单选', matching:'匹配', 'mcq-multi':'多选' }
export function passage(raw) {
  const title = String(raw.title || raw.source || '').trim()
  const text = String(raw.passage || '').trim()
  const part = Number(raw.part || 0)
  if (!title || !text || ![0,1,2,3].includes(part)) throw Error('请提供标题、正文和正确的篇次（1–3 或 0 通用）。')
  let items = raw.questions
  if (!items && raw.answersText) {
    const parsed = buildQuestionsFromBoxes(raw)
    if (parsed.warnings.length) throw Error(parsed.warnings.join(' · '))
    items = parsed.questions
  }
  if (!Array.isArray(items) || !items.length || items.length > 38) throw Error(title + ' 缺少有效题目')
  const questions = items.map((q,i) => {
    const type = q.type || 'gap'
    const key = Array.isArray(q.key) ? q.key.join(type === 'mcq-multi' ? ',' : '/') : String(q.key ?? '').trim()
    const options = labels[type] || (Array.isArray(q.options) ? q.options.map(String) : [])
    const fail = () => {throw Error(title + ' 第 ' + (i+1) + ' 题请检查题型、题干、选项或答案')}
    if (!Object.hasOwn(types,type) || !q.prompt?.trim() || !key || key.length>200 || (key.match(/\(/g)||[]).length>5) fail()
    if (labels[type] && !options.includes(key.toUpperCase())) fail()
    if (type.startsWith('mcq') && options.length<2) fail()
    const values = options.map((s,j)=>labels[type] ? s : (s.match(/^([A-Z]|[ivx]+)[.)、:：\s]/)?.[1] || String.fromCharCode(65+j)))
    if (options.length && (new Set(values).size!==options.length || key.split(/[,/，]/).some(k=>!values.some(v=>v.toUpperCase()===k.trim().toUpperCase())))) fail()
    return {type, prompt:q.prompt.trim(), options, values, instruction:String(q.instruction || ''), key, explanation:String(q.explanation||'')}
  })
  return { title, passage:text, part, questions }
}
export function compose(parts) {
  if (parts.length!==3 || new Set(parts.map(p=>p.passage)).size!==3 || parts.some((p,i)=>p.part && p.part!==i+1)) throw Error('请按篇次选择三篇不同的文章')
  let n=0
  const paper=parts.map((p,i)=>({...p,questions:p.questions.map(q=>({...q,id:'p'+i+'q'+(++n),number:String(n)}))}))
  if(n!==40) throw Error('当前共 '+n+' 题，整卷需要 40 题')
  return paper
}
export function randomSet(pool, used=[], random=Math.random) {
  const bins=[1,2,3].map(n=>pool.filter(p=>(!p.part || p.part===n) && !used.includes(p.passage)))
  const last=new Map()
  for(const p of bins[2]) {
    const k=p.questions.length
    if(!last.has(k)) last.set(k,[])
    last.get(k).push(p)
  }
  for(const bin of bins) for(let i=bin.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1))
    ;[bin[i],bin[j]]=[bin[j],bin[i]]
  }
  for(const a of bins[0]) for(const b of bins[1]){
    if(a.passage===b.passage) continue
    const choices=(last.get(40-a.questions.length-b.questions.length)||[]).filter(p=>p.passage!==a.passage && p.passage!==b.passage)
    if(choices.length) return [a,b,choices[Math.floor(random()*choices.length)]]
  }
  throw Error('找不到三篇共 40 题的组合。请补充材料或取消「仅未做」。')
}
export function start(parts,now=Date.now()){
  return {paper:compose(parts),start:now,end:now+duration,part:0,entered:now,times:[0,0,0],answers:{},flags:{},notes:{},marks:{},scroll:{},done:false}
}
export function change(s,patch,now=Date.now()){
  if(s.done) return s
  const expired=now>=s.end
  const update=expired ? {done:true} : patch
  if (!update.done && update.part===undefined) return {...s,...update}
  const at=Math.min(now,s.end)
  const times=s.times.slice()
  times[s.part]+=Math.max(0,at-s.entered)
  return {...s,...update,entered:at,times,expired}
}
export function grade(s){
  if(!s.done) throw Error('交卷后才能判分')
  const parts=s.paper.map((p,i)=>{
    const results=evaluateQuestions(p.questions,s.answers)
    return {...reviewStats(results),results,source:'模考 '+s.start+' Passage '+(i+1),title:p.title,partNumber:i+1,id:'mock-'+s.start+'-'+i,module:'reading',createdAt:s.entered,elapsedSeconds:Math.round(s.times[i]/1000)}
  })
  const correct=parts.reduce((n,p)=>n+p.correct,0)
  return {parts,correct,band:rawToBand('reading-academic',correct)}
}
