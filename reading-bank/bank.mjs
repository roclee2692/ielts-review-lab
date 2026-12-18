import {splitSample} from './parts.js'
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { passage, randomSet } from '../src/features/ielts/mock/exam.js'
import { evaluateQuestions, reviewStats } from '../src/features/ielts/domain/review.js'

export const sha = data => createHash('sha256').update(data).digest('hex')
const norm = s => s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
function check(ok, message) { if (!ok) throw Error(message) }

export const official = {
  kind:'official', title:'Marie Curie · IELTS Academic', part:1,
  url:'https://ielts.inspera.com/player/?assessmentRunId=189698592&context=exam',
  source:'https://ielts.org/take-a-test/preparation-resources/sample-test-questions/academic-test',
  license:'IELTS Partners · 个人非商业使用，仅外链答题卡',
  reference:'https://ielts.org/cdn/computer-delivered-sample-tests-academic-reading/ielts-academic-reading-computer-delivered-identifying-information-true-flase-not-given-answer-key.pdf',
  questions:['FALSE','NOT GIVEN','TRUE'].map((key,i)=>({
    prompt:'Marie Curie · Identifying Information · '+(i+1), key, type:'tfng',
    options:['TRUE','FALSE','NOT GIVEN'], values:['TRUE','FALSE','NOT GIVEN']
  }))
}

// Local answer sheets only. Keep question numbers from the official keys.
function sheet(title,part,run,slug,keys,first=1){
  return {
    kind:'official',title,part,source:official.source,license:official.license,
    url:'https://ielts.inspera.com/player/?assessmentRunId='+run+'&context=exam',
    reference:'https://ielts.org/cdn/computer-delivered-sample-tests-academic-reading/ielts-academic-reading-computer-delivered-'+slug+'-answer-key.pdf',
    questions:keys.map((key,i)=>({type:first===7?'matching':'gap',prompt:title+' · 原题 '+(i+first),key}))
  }
}
export const sheets=[
  official,
  sheet('Marie Curie · Note Completion',1,189731313,'note-completion',
    ['thorium','pitchblende','radium','soldiers','illness','neutron']),
  sheet('Dung Beetles · Table Completion',1,189698337,'table-completion',
    ['temperate','sub-tropical',['South African tunneling','South African tunnelling'],'early spring',
      ['two','2'].flatMap(a=>['five','5'].flatMap(b=>[a+' to '+b,a+'-'+b,a+' - '+b]))]),
  sheet('Rockets · Matching Features',1,189732026,'matching-features',
    [['A','the Chinese'],['A','the Chinese'],['B','the Indians'],['E','the Americans']],7),
  sheet('Plain English · Summary Completion',3,189698831,'summary-completion-selecting-words-from-text',
    ['frustration','first-time user','essential','special knowledge','legal formulations']),
  sheet('Language · Summary Completion',3,189699146,'summary-completion-selecting-from-list-of-words-or-phrases',
    ['material','fundamental','complex','easy']),
  sheet('Birds · Sentence Completion',2,189731169,'sentence-completion',
    ['theropods','collarbones','reptile','similarities','claw'])
]

// Retain short verbatim spans with independent agreement. Never substitute generated keys.
export function squad(bytes) {
  check(sha(bytes)==='95aa6a52d5d6a735563366753ca50492a658031da74f301ac5238b03966972c9','SQuAD v1.1 校验失败')
  const groups=[]
  for (const article of JSON.parse(bytes).data) {
    for (const [index,{context,qas}] of article.paragraphs.entries()) {
      const questions=[]
      for (const q of qas) {
        const spans=q.answers.filter(a=>context.slice(a.answer_start,a.answer_start+a.text.length)===a.text)
        const keys=[...new Set(spans.map(a=>a.text.trim()))]
        if (spans.length<2 || keys.some(k=>!k || k.split(/\s+/).length>6 || /[()/]/.test(k))) continue
        if (!keys.some(k=>spans.filter(a=>norm(a.text)===norm(k)).length>=2)) continue
        questions.push({origin:q.id,prompt:q.question,type:'gap',key:keys,offset:spans[0].answer_start})
      }
      const unique=new Map()
      for(const q of questions){
        const id=norm(q.prompt)
        if(!unique.has(id))unique.set(id,q)
        else if(unique.get(id)?.key.join('|')!==q.key.join('|'))unique.set(id,null)
      }
      const filtered=[...unique.values()].filter(Boolean)
      if(filtered.length>=3) groups.push({
        kind:'squad',title:article.title.replaceAll('_',' ')+' · '+(index+1),passage:context,
        source:'https://rajpurkar.github.io/SQuAD-explorer/',license:'SQuAD 1.1 dev · Rajpurkar et al. / Wikipedia contributors · CC BY-SA 4.0 · 筛选与格式转换',
        url:'https://en.wikipedia.org/wiki/'+encodeURIComponent(article.title),questions:filtered
      })
    }
  }
  return groups
}

export function authorized(input) {
  check(Array.isArray(input)&&input.length,'请提供阅读材料数组')
  return input.map(raw=>{
    check(raw.source?.trim() && raw.license?.trim() && raw.allowReuse===true,'请填写来源、使用依据并确认可重组')
    const item=passage(raw)
    check(new Set(item.questions.map(q=>norm(q.prompt))).size===item.questions.length,'同篇题干重复')
    return {...item,kind:'own',source:raw.source,license:raw.license}
  })
}

export function openBank(path) {
  const db=new DatabaseSync(path)
  db.exec(`CREATE TABLE IF NOT EXISTS materials(id TEXT PRIMARY KEY,body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY,body TEXT NOT NULL);`)
  const originals=globalThis.localPapers||[]
  const papers=originals.concat(originals.flatMap(splitSample))
  const extra=()=>papers
  const getMaterial=id=>extra().find(p=>p.id===id)??JSON.parse(db.prepare('SELECT body FROM materials WHERE id=?').get(id).body)
  const rows=()=>extra().concat(db.prepare('SELECT id,body FROM materials').all().map(r=>({...JSON.parse(r.body),id:r.id}))).filter(m=>m.kind!=='squad')
  const history=()=>db.prepare('SELECT body FROM attempts ORDER BY rowid DESC').all().map(r=>JSON.parse(r.body))
  function ingest(items){
    let added=0
    db.exec('BEGIN IMMEDIATE')
    try {
      const insert=db.prepare('INSERT OR IGNORE INTO materials VALUES (?,?)')
      const get=db.prepare('SELECT body FROM materials WHERE id=?')
      for (const m of items) {
        const id=sha(norm(m.passage||m.url))
        const body=JSON.stringify(m)
        if(insert.run(id,body).changes) added++
        else check(get.get(id).body===body,'同一原文存在不同版本或答案，已回滚本批次')
      }
      db.exec('COMMIT')
      return {added,duplicates:items.length-added,total:items.reduce((n,m)=>n+m.questions.length,0)}
    } catch(e){db.exec('ROLLBACK');throw e}
  }
  function store(s){
    db.prepare('INSERT OR REPLACE INTO attempts VALUES (?,?)').run(s.id,JSON.stringify(s))
  }
  function view(s) {
    const parts=s.ids.map(getMaterial)
    let n=0
    return {...s,parts:parts.map((p,i)=>{
      const questions=p.questions.map(q=>({...q,id:'q'+(++n),number:String(n)}))
      const {reference,questions:unused,lines,cues,ends,...material}=p
      if(p.kind==='audio')delete material.passage
      if(!s.done) return {...material,questions:questions.map(({id,number,prompt,type,options,values,instruction,page})=>({id,number,prompt,type,options,values,instruction,page}))}
      const results=evaluateQuestions(questions,s.answers)
      if(['paperL','partL','paperR','partR'].includes(p.kind)){
        const tidy=t=>String(t||'').toLowerCase().replace(/(\d),(?=\d)/g,'$1').replace(/[–—]/g,'-').replace(/\s+/g,' ').trim()
        const used=new Set()
        for(const [idx,q] of results.entries()){
          const pair=q.pair?[q.pair-1,q.pair]:[idx]
          const a=tidy(s.answers[q.id])
          const target=pair.find(j=>!used.has(j)&&[questions[j].key].flat().some(k=>tidy(k)===a))
          q.correct=target!==undefined
          if(q.correct)used.add(target)
          q.key=questions[target??idx].key
          if(q.pair){q.explanation='两空顺序不限，同一答案只计一次。'+questions[target??idx].explanation}
          q.cause=q.correct?'':a?'答案不匹配':'未作答'
          if(['paperL','partL'].includes(p.kind)){
            const t=questions[target??idx]
            q.line=t.line;q.last=t.last;q.quote=lines.slice(t.line,t.last+1).join(' ')
          }
        }
      }
      if(p.kind==='squad') for(const q of results){
        const pos=Array.from(p.passage).slice(0,q.offset).join('').length
        const before=p.passage.slice(0,pos)
        const after=pos+q.key[0].length
        const start=Math.max(0,before.search(/[^.!?]*$/))
        const next=p.passage.slice(after).search(/[.!?](?=\s|$)/)
        q.quote=p.passage.slice(start,next<0?undefined:after+next+1).trim()
        q.offset16=pos
        q.explanation='原文摘录题 · 以下为标注位置，无人工解析。'
      }
      if(p.kind==='audio') for(const q of results){
        q.quote=lines[q.line];q.from=cues[q.line];q.to=cues[q.line+1]
      }
      return {...material,reference,lines,cues,ends,questions:results,...reviewStats(results),module:['audio','paperL','partL'].includes(p.kind)?'listening':'reading',id:s.id+'-'+i,
        source:p.title,createdAt:s.done,elapsedSeconds:parts.length===1?Math.round((s.done-s.start)/1000):0}
    })}
  }
  function act({op,id,ids,answers,revision,minutes=0,kind,unseen=false}) {
    const now=Date.now()
    const all=history().filter(s=>getMaterial(s.ids[0]).kind!=='squad')
    const active=all.find(x=>!x.done)
    if(active?.end && now>=active.end){active.done=active.end;store(active)}
    const used=new Set(all.filter(s=>s.done).flatMap(s=>s.ids))
    if(op==='list') return {
      items:rows().map(({id,title,kind,questions})=>({id,title,kind,count:questions.length,used:used.has(id)})),
      history:all.slice(0,30).map(({id,start,done,ids})=>({id,start,done,title:ids.map(k=>getMaterial(k).title).join(' / ')}))
    }
    if(op==='start'){
      check(!active||active.done,'已有未交卷练习，请先继续作答')
      const pool=rows().filter(m=>m.kind===kind&&(!unseen||!used.has(m.id)))
      if(!ids) ids=[pool[Math.floor(Math.random()*pool.length)]?.id]
      if(ids==='full'){
        check(kind==='own','该来源不支持整卷')
        ids=randomSet(pool).map(p=>p.id)
        minutes=60
      }
      check(Array.isArray(ids)&&ids.length>0&&ids.length<=12&&new Set(ids).size===ids.length&&ids.every(k=>pool.some(p=>p.id===k)),'材料不足或重复，请修改筛选条件')
      check(Number.isInteger(minutes)&&minutes>=0&&minutes<=180,'时限须为 0–180 分钟')
      const s={id:randomUUID(),ids,start:now,end:minutes?now+minutes*60000:null,answers:{},revision:0}
      store(s);return view(s)
    }
    const s=all.find(a=>a.id===id)
    check(s,'未找到练习')
    if(op==='get'||s.done)return view(s)
    check(['save','submit'].includes(op)&&s.revision===revision,'进度已改变，请刷新后继续')
    check(answers&&Object.entries(answers).every(([k,v])=>/^q\d{1,4}$/.test(k)&&typeof v==='string'&&v.length<=500),'答案格式错误')
    s.answers=answers;s.revision++
    if(op==='submit')s.done=now
    store(s)
    return op==='save'?{revision:s.revision}:view(s)
  }
  return {ingest,act,close:()=>db.close()}
}
