import words from '../data/listeningWords.json'
import {judgeAnswer} from '../core/index.js'

export const library=Object.entries(words).map(([say,[books,topics]])=>({say,id:say,key:say,books,topics}))
export function decks(known,custom,stats,personal=[],rows=[]){
  const pool=new Map([...library,...custom,...personal].map(w=>[w.id,w]))
  for(const id of new Set([...Object.keys(known),...Object.keys(stats)])){
    if(!pool.has(id))pool.set(id,{id,say:id,key:stats[id]?.key||id})
  }
  const merged=[]
  const byWord=new Map(personal.map(w=>[w.say.toLowerCase(),w]))
  for(const term of custom.filter(w=>w.bulk)){
    const existing=byWord.get(term.say.toLowerCase())
    const word=existing?{...existing,passed:term.errors?false:existing.passed,bulk:true,errors:(existing.errors||0)+term.errors,
      mistake:term.mistake||existing.mistake,meaning:term.meaning||existing.meaning}:term
    if(existing&&existing.id!==term.id)pool.delete(term.id)
    pool.set(word.id,word)
    merged.push(word)
  }
  const all=[...pool.values()]
  return {
    错题本:mistakeList(all,known,rows),
    ...(merged.length?{'AI 复盘词汇':merged}:{}),
    ...(personal.length?{
      '已答对复测':personal.filter(w=>w.passed),
      '曾错后答对':personal.filter(w=>w.passed&&w.errors),
      '最近错拼':personal.filter(w=>w.passed===false),
      '未考核':personal.filter(w=>w.passed==null),
      ...Object.fromEntries([['电话例题','例题'],['电话与编号','号码'],['人名地名等','专名'],['数字与数量','数量'],['日期与时间','时间'],['词组 Unit 1','词组']].map(([label,id])=>[label,personal.filter(w=>w.category===id)])),
      '个人全部':personal
    }:{}),
    '已掌握抽测':all.filter(w=>known[w.id]?.streak>=3||stats[w.id]?.streak>=3),
    '复习队列':all.filter(w=>stats[w.id]?.review),
    '跨册重复':library.filter(w=>w.books.length>=2),
    '听力填空':library.filter(w=>w.books.length),
    '听力词组':library.filter(w=>w.books.length&&w.say.includes(' ')),
    '主题拓展':library.filter(w=>w.topics.length),
    '错题与自选':custom
  }
}
export function sample(pool,count){
  const a=[...pool]
  for(let i=a.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    ;[a[i],a[j]]=[a[j],a[i]]
  }
  const used=new Set()
  return a.filter(w=>{
    const key=w.say.trim().toLowerCase()
    if(used.has(key))return false
    used.add(key)
    return true
  }).slice(0,count)
}
export const limitMs=word=>Math.min(15000,2400+word.trim().length*400)
const digits='zero one two three four five six seven eight nine'.split(' ')
export const isCode=item=>['例题','号码'].includes(item.category)||
  (!item.category&&/^0[\d ]{6,}$/.test(item.say.trim()))
const small=[...digits,...'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')]
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
function cardinal(n){
  if(n<20)return small[n]
  if(n<100)return tens[Math.floor(n/10)]+(n%10?' '+small[n%10]:'')
  const unit=n>=1000000?1000000:n>=1000?1000:100
  const rest=n%unit
  return cardinal(Math.floor(n/unit))+({100:' hundred',1000:' thousand',1000000:' million'})[unit]+
    (rest?(rest<100?' and ':' ')+cardinal(rest):'')
}
function quantity(item){
  if(item.category&&item.category!=='数量')return item.say
  const match=item.say.trim().match(/^(0|[1-9]\d{0,8}|[1-9]\d{0,2}(?:,\d{3}){1,2})(?:\.(\d+))?(%)?( .+)?$/)
  if(!match)return item.say
  const [,whole,fraction,percent,unit='']=match
  if(/^ (January|February|March|April|May|June|July|August|September|October|November|December|am|pm)\b/i.test(unit))return item.say
  return cardinal(Number(whole.replaceAll(',','')))+(fraction?' point '+[...fraction].map(c=>digits[c]).join(' '):'')+
    (percent?' percent':'')+unit
}
function groups(text){
  if(!/^\d{7,}$/.test(text))return text.split(/\s+/)
  const chunks=[]
  while(text.length>4){
    const size=text.length%4===0||text.length===11?4:3
    chunks.push(text.slice(0,size))
    text=text.slice(size)
  }
  return [...chunks,text]
}
export function pronounce(item,style='混合',random=Math.random){
  if(!isCode(item))return quantity(item)
  const zero=style==='连读'||(style==='混合'&&random()<0.5)?'oh':'zero'
  return groups(item.say.toUpperCase().trim()).map(group=>{
    const parts=[]
    for(let i=0;i<group.length;){
      const c=group[i]
      if(!/\d/.test(c)){parts.push(c==='O'?'letter O':c==='A'?'letter A':c);i++;continue}
      const word=c==='0'?zero:digits[Number(c)]
      let n=1
      if(style==='连读'||(style==='混合'&&random()<0.5)){
        while(n<3&&group[i+n]===c)n++
      }
      parts.push((n===3?'triple ':n===2?'double ':'')+word)
      i+=n
    }
    return parts.join(' ')
  }).join(', ')
}
export const timeFor=item=>isCode(item)?3500+item.say.replace(/\s/g,'').length*750:limitMs(item.say)
export function evaluate(row,mode){
  const {item,value,edits,first,finish}=row
  const limit=row.limit??timeFor(item)
  const correct=isCode(item)
    ? value.replace(/\s/g,'').toUpperCase()===item.key.replace(/\s/g,'').toUpperCase()
    : !!value.trim()&&judgeAnswer({type:'gap',key:item.key},value).correct
  const timed=mode!=='学习'
  const slow=timed&&correct&&finish>limit*0.8
  const clean=timed&&correct&&!edits&&!row.firstWrong&&!row.expired&&finish<=limit
  return {id:item.id,spoken:row.spoken,word:item.say,key:item.key,value,edits,first,finish,correct,slow,clean,limit,mode,
    firstWrong:row.firstWrong,expired:row.expired,review:!correct||slow||edits>0||!!row.firstWrong}
}
export function firstListenCorrect(row){
  return row.mode!=='学习' && !!row.clean && row.correct && !row.skipped && !row.firstWrong &&
    !row.expired && !row.edits && row.plays===1 && Number.isFinite(row.finish) && row.finish<=row.limit
}

// Keep the original row for every distinct word per run. Run offsets also
// support old recordings that have no explicit "retry" marker.
export function firstListen(rows){
  const unique=new Map()
  for(const r of rows){
    if(r.mode==='学习'||r.coach||r.retry)continue
    const key=r.word.trim().toLowerCase().replace(/\s+/g,' ')
    if(!unique.has(key))unique.set(key,r)
  }
  const trials=[...unique.values()].filter(r=>Number.isInteger(r.plays)&&r.plays>0)
  return {total:trials.length,correct:trials.filter(firstListenCorrect).length,
    replays:trials.filter(r=>r.plays>1).length}
}
export function listenStats(log,include=()=>true) {
  const counts={total:0,correct:0,replays:0}
  for(const [i,run] of log.runs.entries()){
    const first=firstListen(log.rows.slice(run.offset,log.runs[i+1]?.offset).filter(r=>include(r,run)))
    for(const key of Object.keys(counts))counts[key]+=first[key]
  }
  return counts
}
export function rateText({total,correct}){
  return total?Math.round(100*correct/total)+'%（'+correct+'/'+total+'）':'—'
}
export function append(log,trial){
  const id=trial.id||trial.word.toLowerCase()
  const prev=log.words[id]
  const good=trial.clean&&!trial.slow&&!trial.skipped&&!trial.retry&&!(trial.plays>1)
  const item={key:trial.key,review:trial.review||(!good&&!!prev?.review),streak:good?(prev?.streak||0)+1:0}
  return {...log,words:{...log.words,[id]:item},rows:[...log.rows,trial]}
}

// Rebuild from immutable imports and saved attempts, including pre-notebook sessions.
export function mistakeList(all,known,rows){
  const byId=new Map(all.map(w=>[w.id,w]))
  const entries=new Map()
  function include(w){
    if(!entries.has(w.id))entries.set(w.id,{...w,level:0,last:0,wrong:w.mistake,
      misses:Math.max(w.errors||0,w.passed===false?1:0)+(known[w.id]?.attempts-known[w.id]?.correct||0),
      pending:w.passed===false||known[w.id]?.streak===0})
    return entries.get(w.id)
  }
  for(const w of all){
    const old=known[w.id]
    if(w.passed===false||w.errors>0||old?.attempts>old?.correct)include(w)
  }
  for(const r of rows){
    const id=r.id||r.word.toLowerCase()
    const fragile=r.mode!=='学习'&&(r.slow||r.edits>0||r.plays>1)
    if(fragile)include(byId.get(id)||{id,say:r.word,key:r.key})
    if(!r.correct||r.firstWrong||r.expired||r.skipped){
      const entry=include(byId.get(id)||{id,say:r.word,key:r.key})
      entry.wrong=r.firstWrong||r.value||'未填写'
      entry.misses++
      entry.pending=true
      entry.level=Math.max(0,entry.level-1)
    }
    const entry=entries.get(id)
    if(!entry)continue
    entry.last=r.at||0
    entry.needsCheck=!r.clean||fragile||r.mode==='学习'||r.skipped||r.retry
    if(entry.needsCheck&&entry.level===5)entry.level=4
    if(r.correct&&!entry.needsCheck){
      entry.pending=false
      if(r.book&&['练习','测试'].includes(r.mode))entry.level=Math.min(5,entry.level+1)
    }
  }
  return [...entries.values()].sort((a,b)=>a.last-b.last||Number(b.pending)-Number(a.pending)||b.misses-a.misses||a.say.localeCompare(b.say,'en'))
}

export function practiceLimit(item,base=10){
  const length=item.say.replace(/\s/g,'').length
  const adjustment=Math.max(-1000,Math.min(3000,(length-7)*250))
  const ms=Math.max(4000,(base-Math.min(4,item.level||0))*1000+adjustment)
  return isCode(item)?Math.max(ms,timeFor(item)):ms
}

export function dueMistakes(words,now){
  return words.filter(w=>w.last>0&&now-w.last>=86400000&&w.level<5)
    .sort((a,b)=>Number(b.needsCheck)-Number(a.needsCheck)||a.last-b.last)
}
