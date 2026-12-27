import {createPlanner,retry,spellingHint} from '../domain/spellingCoach.js'
import Pronunciation from './Pronunciation.jsx'
import {memo,useEffect,useMemo,useRef,useState} from 'react'
import {firstListen,listenStats,rateText,append,decks,evaluate,timeFor,dueMistakes,practiceLimit,pronounce,sample} from '../domain/speedDictation.js'
import {browserSpeechAvailable,englishVoices,localAccent} from '../ai/tts.js'
import {offlineAvailable,speakOfflineFirst} from '../dictation/offline.js'
import {Atlas,WordTable,Segment,regular,initial} from './WordAtlas.jsx'
import {Button} from '../components/ui.jsx'
import license from '../data/listeningWords.LICENSE.txt?raw'

const shortDeck='英式省音'
const reductions=[
  ['dictionary','ˈdɪkʃənri'], ['secretary','ˈsekrətri'], ['military','ˈmɪlɪtri'],
  ['ordinary','ˈɔːdɪnri'], ['secondary','ˈsekəndri'], ['category','ˈkætɪɡri']
].map(([say,ipa])=>({id:say,say,key:say,ipa:'/'+ipa+'/'}))
const storage='irl-speed-dictation-v1'
const seconds=n=>n==null?'—':(n/1000).toFixed(2)+'s'
const empty={words:{},rows:[],runs:[]}
const read=()=>JSON.parse(localStorage.getItem(storage)||'null')||empty
const summary=rows=>rateText(firstListen(rows))
const normalized=word=>word.trim().toLowerCase().replace(/\s+/g,' ')
const CompletedWords=memo(function CompletedWords({rows,pending}){
  const list=useRef(null)
  useEffect(()=>{if(list.current)list.current.scrollTop=0},[rows.length])
  return <section className="completed-words" aria-label="本轮已练">
    <header><strong>本轮已练</strong><span>{rows.length} 次</span></header>
    <ol ref={list} tabIndex={0} aria-label="已练单词，最近在前">
      {!rows.length&&<li>完成第一词后，在这里回看。</li>}
      {rows.map((r,i)=>{
        const hidden=pending.has(normalized(r.word))
        const status=r.mode==='学习'?(r.correct?'正确':'错拼'):r.skipped?'跳过':r.expired?'超时':!r.correct?'错拼':r.slow?'慢对':r.plays>1?'重听答对':r.retry?'回练答对':r.clean?'首拼正确':'改对'
        return <li key={rows.length-i}>
          <div><strong>{hidden?'待回练 · 暂隐':r.word}</strong>
            <span data-good={!!r.clean&&!r.slow}>{status}</span></div>
          <small>#{rows.length-i} {seconds(r.finish)}{!hidden&&r.firstWrong&&r.firstWrong!=='未填写'&&!pending.has(normalized(r.firstWrong))?' 初写 '+r.firstWrong:''}</small>
        </li>
      })}
    </ol>
  </section>
})
const noHistory={}
export default function SpeedDictation({dueOnly=false,known=noHistory,custom,accent:mainAccent='en-US',rate,voiceName:mainVoice,accents=[],onAccent}){
  const [log,setLog]=useState(read)
  const [personal,load]=useState([])
  const pools=useMemo(()=>decks(known,custom,log.words,personal,log.rows),[known,custom,log.words,personal,log.rows])
  const [source,choose]=useState(()=>dueOnly||pools.错题本.length?'错题本':pools['已掌握抽测'].length?'已掌握抽测':'跨册重复')
  const [mode,setMode]=useState(dueOnly?'测试':'练习')
  const [group,filter]=useState(dueOnly?'隔天复测':'常规')
  const [base,setBase]=useState(10)
  const [letter,setLetter]=useState('')
  const book=source==='错题本'
  const blind=book&&group==='隔天复测'&&mode==='测试'
  const [lastBlind,setLastBlind]=useState(null)
  const practice=mode==='练习'
  const replayable=practice||mode==='学习'
  const repeats=replayable?([2,3].includes(log.repeats)?log.repeats:1):1
  const auto=practice||mode==='测试'
  const [style,setStyle]=useState('混合')
  const [ordered,order]=useState(false)
  const [cycle,setCycle]=useState(true)
  const shift=useRef(null)
  const inOrder=!blind&&ordered&&(book||source==='词组 Unit 1')
  const [size,setSize]=useState(20)
  const [error,warn]=useState('')
  const [active,show]=useState(null)
  const [now,tick]=useState(0)
  const session=useRef(null)
  const input=useRef(null)
  const current=useRef(log)
  const available=browserSpeechAvailable()
  const [tab,view]=useState('听写')
  const [category,setCategory]=useState('常规')
  const [tableLetter,setTableLetter]=useState('')
  const [topic,setTopic]=useState(0)
  const [sound,setSound]=useState(null)
  const soundName=sound?'发音 · '+sound.title:''
  const [selection,selectWords]=useState([])
  const [expanded,expand]=useState(false)
  const [playing,mark]=useState(null)
  const preview=useRef(null)
  const clipStop=useRef(null)
  function stopClip(){clipStop.current?.();clipStop.current=null}
  function cancelSpeech(){stopClip();window.speechSynthesis.cancel()}
  function speakOut(u,word){
    stopClip()
    clipStop.current=speakOfflineFirst(u.text,{
      word,
      accent:u.lang||accent,
      rate:u.rate||rate,
      onStart:()=>u.onstart?.(),
      onEnd:()=>u.onend?.(),
      onError:()=>u.onerror?.({type:'error'}),
      onFallback:()=>{window.speechSynthesis.speak(u)},
    })
  }
  const words=useMemo(()=>{
    const recent=new Map(log.rows.map(r=>[r.id||r.word.toLowerCase(),r]))
    const mistakes=new Map(pools.错题本.map(w=>[w.id,w]))
    const combined=new Map((personal.length?personal:pools['听力填空']).map(w=>[w.id,w]))
    for(const w of pools['AI 复盘词汇']||[])combined.set(w.id,w)
    return [...combined.values()].map(w=>{
      const m=mistakes.get(w.id)
      return {...w,passed:recent.get(w.id)?.correct??w.passed,misses:m?.misses||0,wrong:m?.wrong||w.mistake}
    })
  },[personal,pools,log.rows])
  const familiar=useMemo(()=>[...new Set([
    ...words.filter(w=>w.passed).map(w=>w.say.toLowerCase()),
    ...Object.keys(known).filter(w=>known[w]?.streak>=3)
  ])],[words,known])
  const planner=useMemo(()=>createPlanner(familiar,log.plansV1),[familiar,log.plansV1])
  const normal=useMemo(()=>words.filter(regular),[words])
  const decksShown={...pools,...(sound?{[soundName]:sound.items.map(w=>{
    if(!['aluminium','aluminum'].includes(w.id))return w
    const say=mainAccent==='en-US'?'aluminum':'aluminium'
    return {...w,say,key:say,id:say}
  })}:{}),[shortDeck]:reductions,...(selection.length?{'筛选词表':selection}:{})}
  const reduced=source===shortDeck&&tab==='听写'
  const accent=reduced?'en-GB':mainAccent
  const voiceName=reduced?'Daniel':mainVoice
  const daniel=()=>localAccent(englishVoices('en-GB'),'en-GB').find(v=>/^Daniel(?:$| )/.test(v.name))
  const ready=!reduced||!!daniel()
  const previousDeck=useRef(source)
  const selectDeck=name=>{
    silence()
    warn('')
    if(name===shortDeck&&source!==shortDeck)previousDeck.current=source
    choose(name)
  }

  function silence(){
    if(preview.current){preview.current=null;cancelSpeech();mark(null)}
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(()=>()=>{if(preview.current){preview.current=null;cancelSpeech()}},[])
  function listen(w){
    const same=preview.current&&playing===w.id
    silence()
    if(same)return
    const voices=available?localAccent(englishVoices(accent),accent):[]
    const voice=reduced?daniel():voices.find(v=>v.name===voiceName)||voices[0]
    if(!voice&&!offlineAvailable()){warn('未找到所选地区的本地英语声音');return}
    warn('')
    const u=new SpeechSynthesisUtterance(pronounce(w,style))
    if(voice){u.voice=voice;u.lang=voice.lang}else u.lang=accent
    u.rate=rate
    preview.current=u
    mark(w.id)
    u.onend=u.onerror=e=>{
      if(preview.current!==u)return
      preview.current=null
      mark(null)
      if(e?.type==='error')warn('朗读失败，请重试。')
    }
    speakOut(u,w.say)
  }
  const due=dueMistakes(pools.错题本,Date.now())
  const list=group==='隔天复测'?due:pools.错题本.filter(w=>group==='已过关'?w.level===5:
    w.level<5&&(group==='全部'||(group==='常规'?regular(w):!regular(w))))
  const pool=book?list.filter(w=>blind||w.say.toUpperCase().startsWith(letter)):decksShown[source]
  useEffect(()=>{
    const bridge=window.webkit?.messageHandlers?.bank
    if(!bridge)return
    let mounted=true
    bridge.postMessage({op:'personalWords'}).then(raw=>{
      if(!mounted)return
      const records=JSON.parse(raw)
      if(!records?.length)return
      load(records)
      if(!session.current&&!dueOnly&&records.some(w=>w.passed===false||w.errors))choose(prev=>prev===shortDeck||prev.startsWith('发音 · ')?prev:'错题本')
      else if(!session.current&&!dueOnly&&records.some(w=>w.passed))choose(prev=>prev===shortDeck||prev.startsWith('发音 · ')?prev:'已答对复测')
    }).catch(()=>{if(mounted)warn('个人词表加载失败，公共词表仍可用。')})
    return ()=>{mounted=false}
  },[dueOnly])
  const latest=log.runs.at(-1)
  const results=useMemo(()=>latest?log.rows.slice(latest.offset):[],[latest,log.rows])
  const completed=useMemo(()=>results.slice().reverse(),[results])
  const timed=mode!=='学习'
  function clearPlayback(s){
    clearTimeout(s.repeatTimer)
    s.speech=null
    s.pending=null
    cancelSpeech()
  }
  function stop(message=''){
    if(session.current){
      const s=session.current
      session.current=null
      clearPlayback(s)
    }
    show(null)
    warn(message)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(()=>()=>{if(session.current){const s=session.current;session.current=null;clearPlayback(s)}},[])
  function save(next){
    try{
      localStorage.setItem(storage,JSON.stringify(next))
      current.current=next
      setLog(next)
      return true
    }catch{
      stop('存储空间不足，本题未保存，训练已停止。')
      return false
    }
  }
  function repeat(s,num){
    const row=s.open[0]
    if(!replayable||session.current!==s||row?.num!==num)return
    clearPlayback(s)
    const u=new SpeechSynthesisUtterance(row.spoken)
    if(s.voice){u.voice=s.voice;u.lang=s.voice.lang}else u.lang=s.accent||accent
    u.rate=rate
    s.speech=u
    u.onstart=()=>{
      if(session.current!==s||s.speech!==u)return
      const currentRow=s.open[0]
      currentRow.plays++
      currentRow.sounding=true
      show({...currentRow,count:s.items.length})
    }
    trackEnd(s,u)
    speakOut(u,row.item?.say||row.item?.word||row.spoken)
    input.current?.focus()
  }
  function trackEnd(s,u,num=s.open[0]?.num){
    u.onend=()=>{
      if(session.current!==s||s.speech!==u)return
      const row=s.open.find(r=>r.num===num)
      s.speech=null
      if(!row)return
      row.sounding=false
      row.start??=performance.now()
      tick(performance.now())
      if(row===s.open[0])show({...row,count:s.items.length})
      if(replayable&&!row.coach&&row.plays<repeats)s.repeatTimer=setTimeout(()=>repeat(s,row.num),800)
    }
    u.onerror=()=>{
      if(session.current===s&&s.speech===u)stop('本地朗读出错，已停止。未交卷的词不计分。')
    }
  }
  function play(s){
    if(s.pending||s.cursor>=s.items.length)return
    const item=s.items[s.cursor]
    const spoken=pronounce(item,style)
    const utterance=new SpeechSynthesisUtterance(spoken)
    const voices=localAccent(englishVoices(accent),accent)
    const voice=reduced?daniel():voices.find(v=>v.name===voiceName)||voices[0]
    if(!voice&&!offlineAvailable()){stop('未找到所选地区的本地英语声音，请检查系统的英语朗读设置后重试。本题不计分。');return}
    if(voice){utterance.voice=voice;utterance.lang=voice.lang}else utterance.lang=accent
    utterance.rate=rate
    s.voice=voice
    s.pending=utterance
    s.requested=performance.now()
    utterance.onstart=()=>{
      if(session.current!==s||s.pending!==utterance)return
      s.pending=null
      const start=performance.now()
      s.open.push({item,spoken,start:null,onset:start,plays:1,sounding:true,limit:auto?practiceLimit(item,base):timeFor(item),value:'',edits:0,first:null,finish:null,num:++s.cursor})
      tick(start)
      show({...s.open[0],count:s.items.length,ahead:s.open.length>1})
    }
    s.speech=utterance
    trackEnd(s,utterance,s.cursor+1)
    speakOut(utterance,item.say)
  }
  function begin(){
    if(!ready||!available||!pool.length||session.current)return
    silence()
    const items=inOrder?pool.slice(0,size):sample(pool,size)
    const prior=current.current
    const run={source,accent,voiceName,mode,repeats,delayed:blind,at:Date.now(),offset:prior.rows.length,count:items.length}
    if(!save({...prior,runs:[...prior.runs.filter(r=>r.offset<prior.rows.length),run]}))return
    setLastBlind(blind?run.at:null)
    const s={attempted:new Set(),pendingWords:new Set(),planner,slowRetries:new Set(),misses:new Map(),coached:new Set(),items,cursor:0,open:[],pending:null,accent}
    session.current=s
    warn('')
    cancelSpeech()
    show({waiting:true})
    play(s)
  }
  function advance(s){
    if(s.open.length)show({...s.open[0],count:s.items.length})
    else if(s.cursor<s.items.length){
      show({waiting:true})
      play(s)
    }else stop()
  }
  function submit(skip=false){
    const s=session.current
    if(!s?.open.length)return
    const row=s.open[0]
    if(row.coach){
      if(!skip&&!evaluate(row,mode).correct)return
      clearPlayback(s)
      if(!skip&&row.coach<3){
        row.coach++
        row.value=''
        show({...row,count:s.items.length})
        repeat(s,row.num)
      }else{
        s.open.shift()
        advance(s)
      }
      return
    }
    // The key event may beat the 40 ms timer tick at the deadline.
    if(timed&&row.start!=null&&performance.now()-row.start>=row.limit){
      row.expired=true
      if(practice)row.firstWrong??=row.value||'未填写'
    }
    const verdict=evaluate(row,mode)
    const id=row.item.id||row.item.say
    const looping=practice&&cycle&&!s.coached.has(id)
    const failed=skip||!verdict.correct||verdict.review||row.expired
    const slowOnly=verdict.slow&&verdict.clean&&!skip
    const newCheck=!skip&&!verdict.correct&&row.lastCheck!==row.value
    if(looping&&failed&&!slowOnly&&(!row.counted||newCheck)){
      s.misses.set(id,(s.misses.get(id)||0)+1)
      row.counted=true
      row.lastCheck=row.value
    }
    const coach=looping&&s.misses.get(id)>=3
    if(practice&&!skip&&!verdict.correct&&!coach){
      row.firstWrong??=row.value||'未填写'
      row.invalid=true
      show({...row,count:s.items.length})
      input.current?.focus()
      return
    }
    if(replayable)clearPlayback(s)
    s.open.shift()
    const word=normalized(row.item.say)
    const retrying=s.attempted.has(word)
    s.attempted.add(word)
    const trial={...verdict,skipped:skip,retry:retrying,review:failed||row.plays>1||retrying,...(source===soundName?{soundTopic:sound.title,reference:row.item.reference}:{}),...(reduced?{reduction:true}:{}),accent,voiceName:s.voice?.name,book,plays:row.plays,at:Date.now()}
    const next=append(current.current,trial)
    const wrong=verdict.correct?row.firstWrong:row.value||row.firstWrong
    const hint=(verdict.review||coach)&&spellingHint(row.item.say,wrong,s.planner)
    if(hint?.hook)next.plansV1=s.planner.snapshot()
    if(looping&&failed&&(!slowOnly||!s.slowRetries.has(id))){
      if(slowOnly)s.slowRetries.add(id)
      retry(s.items,s.cursor,row.item)
      next.runs=[...next.runs.slice(0,-1),{...next.runs.at(-1),count:s.items.length}]
    }
    // Snapshot before advancing. Keep the answer hidden from scheduling until
    // the blind retry is submitted, including the speech startup interval.
    s.pendingWords=new Set(s.items.slice(s.cursor).map(item=>normalized(item.say)))
    if(!save(next))return
    if(coach){
      s.coached.add(id)
      const copy={...row,coach:1,hint,value:'',expired:false,invalid:false,plays:0}
      s.open.unshift(copy)
      show({...copy,count:s.items.length})
      repeat(s,row.num)
    }else advance(s)
  }
  const layout=log.layout==='专注'?'专注':'列表'
  const historyVisible=replayable&&layout==='列表'
  const layoutSwitch=replayable&&<Segment label="听写布局" items={['专注','列表']} value={layout} change={value=>{
    if(value!==layout)save({...current.current,layout:value})
    input.current?.focus()
  }}/>
  const live=!!active
  const handler=useRef()
  handler.current=()=>{
    const s=session.current
    if(!s)return
    const time=performance.now()
    if(s.pending&&time-s.requested>5000){stop('朗读未启动，本题未计分。请检查本地语音后重试。');return}
    const row=s.open[0]
    if(!row||row.coach)return
    if(row.start==null){
      if(time-row.onset>30000)stop('朗读未结束，本题未计分。请检查本地声音。')
      return
    }
    tick(time)
    if(practice&&time-row.start>=row.limit){
      if(!row.expired){
        row.expired=true
        row.firstWrong??=row.value||'未填写'
        show({...row,count:s.items.length})
      }
    }else if(timed&&time-row.start>=row.limit)submit()
    else if(mode==='连续'&&s.open.length===1&&time-row.start>=row.limit*0.65)play(s)
  }
  useEffect(()=>{
    if(!live)return
    const timer=setInterval(()=>handler.current(),40)
    return ()=>clearInterval(timer)
  },[live])
  useEffect(()=>{input.current?.focus()},[active?.num,active?.coach])
  function edit(e){
    const previous=session.current?.open[0]
    if(!previous||previous.num!==active.num)return
    const row={...previous}
    if(row.coach){
      row.value=e.target.value
      session.current.open[0]=row
      show({...active,value:row.value})
      if(!e.nativeEvent.isComposing&&evaluate(row,mode).correct)submit()
      return
    }
    const t=row.start==null?0:Math.round(performance.now()-row.start)
    if(timed&&t>=row.limit&&!practice){submit();return}
    if(practice&&t>=row.limit){row.expired=true;row.firstWrong??=row.value||'未填写'}
    row.invalid=false
    const text=e.target.value
    if(!text.startsWith(row.value)||e.nativeEvent.inputType?.startsWith('delete')){
      if(row.value)row.firstWrong??=row.value
      row.edits++
    }
    row.first??=t
    row.finish=t
    row.value=text
    session.current.open[0]=row
    if(auto&&!e.nativeEvent.isComposing&&evaluate(row,mode).correct){submit();return}
    show({...active,...row})
  }
  const remaining=active&&!active.waiting?active.start==null?active.limit:Math.max(0,active.limit-now+active.start):0
  return <section className="studio">
    <header className="studio-head"><h1>拼写听写</h1>
      {!live&&!dueOnly&&<Segment items={['听写','单词表','发音专项']} value={tab} label="听写视图" change={v=>{silence();view(v)}}/>}
      {live&&layoutSwitch}
      <small>{voiceName||'等待加载'} · {rate||1}×</small>
    </header>
    {!live&&!reduced&&accents.length>0&&<div className="filters flex flex-wrap items-center gap-2" aria-label="口音专项">
      {accents.map(a=><Button key={a.lang} variant={a.lang===accent?'primary':'subtle'}
        aria-pressed={a.lang===accent} disabled={!a.ready}
        onClick={()=>{silence();warn('');onAccent(a.lang)}}>{a.label}{a.ready?'':' · 未安装'}</Button>)}
      <Button variant="ghost" disabled={!voiceName}
        onClick={()=>listen({id:'accent-demo',say:'The train leaves at half past eight on Thursday.'})}>
        {playing==='accent-demo'?'停止试听':'试听口音'}</Button>
      <small>本口音首听 · {rateText(listenStats(log,r=>r.accent===accent))}</small>
    </div>}
    {!live&&tab==='发音专项'&&<Pronunciation index={topic} select={i=>{silence();setTopic(i)}} accent={accent}
      ready={available&&!!voiceName} listen={listen} playing={playing} rows={log.rows}
      train={(items,title)=>{setSound({items,title});selectDeck('发音 · '+title);setSize(items.length);setMode('练习');view('听写')}}/>}
    {!live&&tab==='单词表'&&<WordTable words={words} listen={listen} playing={playing}
      stars={log.stars||[]} toggle={id=>{const stars=log.stars||[];save({...log,stars:stars.includes(id)?stars.filter(x=>x!==id):[...stars,id]})}}
      letters={[...new Set(normal.map(initial))].sort()} letter={tableLetter} setLetter={setTableLetter}
      category={category} setCategory={setCategory}
      train={items=>{silence();selectWords(items);choose('筛选词表');view('听写')}}/>}
    {!live&&tab==='听写'&&<div className="setup">
      <div className="filters">
        {!dueOnly&&<Button variant={reduced?'primary':'subtle'} aria-pressed={reduced} onClick={()=>selectDeck(reduced?previousDeck.current:shortDeck)}>{reduced?'退出英式省音':'英式省音 · 6 词'}</Button>}
        {!dueOnly&&pools['AI 复盘词汇']&&<button aria-pressed={source==='AI 复盘词汇'} onClick={()=>selectDeck('AI 复盘词汇')}>AI 复盘词汇 · {pools['AI 复盘词汇'].length}</button>}
        {!dueOnly&&<select aria-label="训练词库"  value={source} onChange={e=>selectDeck(e.target.value)}>
          {Object.entries(decksShown).map(([name,list])=><option key={name} value={name}>{name} · {list.length}</option>)}
        </select>}
        <Segment items={['练习','测试','连续','学习']} value={mode} label="训练模式" change={setMode}/>
        {!dueOnly&&<small>上轮首听限时正确率 <b>{summary(results)}</b></small>}
      </div>
      {source===soundName&&<p>当前口音按系统声音朗读，具体变体以真人示范为准。完整拼写判分，结束后显示对照。</p>}
      {reduced&&<div className="book-block">
        <p>听三拍，写全词 · 英式 Daniel 合成音 · 专项首听 {rateText(listenStats(log,r=>r.reduction))}</p>
        {!ready&&<p role="alert">未找到本地英式 Daniel，专项暂停。请先安装该声音，或切回普通词库。</p>}
        <details><summary className="cursor-pointer">练前对照 · 只看短读音标</summary>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {reductions.map(w=><Button key={w.id} variant="subtle" disabled={!ready} onClick={()=>listen(w)}>{playing===w.id?'■':'▶'} {w.say} {w.ipa}</Button>)}
          </div>
          <p>dictionary 听成 DIK · shən · ree，n 后直接接 r。弱读形式因说话人而异。</p>
          <a className="underline" href="https://easyenglishwithjames.com/pronounce/dictionary/" target="_blank" rel="noreferrer">真人对照 · James 读 dictionary ↗</a>
        </details>
      </div>}
      {book&&<div className="book-block">
        <div className="flex flex-wrap items-center gap-2">{!dueOnly&&['常规','其他','全部','隔天复测','已过关'].map(g=>
          <Button key={g} aria-pressed={group===g} variant={group===g?'primary':'subtle'} onClick={()=>{filter(g);setLetter('')}}>{g}{g==='隔天复测'?' · '+due.length:''}</Button>)}
          {!blind&&<select aria-label="错题首字母" className="rounded-lg bg-surface p-2" value={letter} onChange={e=>setLetter(e.target.value)}>
            <option value="">全部首字母</option>
            {[...new Set(list.map(w=>w.say[0].toUpperCase()))].sort().map(l=><option key={l}>{l}</option>)}
          </select>}
          <b>{pool.length} 词</b>
        </div>
        {group==='隔天复测'&&<p>上次作答满 24 小时后出现，优先复测错词和慢词。{blind?'盲测随机播放一遍，交卷后查看拼写。':'切换到测试模式可记录隔日首听成绩。'}</p>}
        {dueOnly&&!pool.length&&<p role="status">现在没有到期词，全部处理完了。<a href="/ielts">返回今日</a></p>}
      </div>}
      {(book?pool.some(w=>['例题','号码'].includes(w.category)):['筛选词表','电话例题','电话与编号','未考核','个人全部','复习队列','已答对复测','最近错拼','曾错后答对'].includes(source))&&<div className="flex flex-wrap items-center gap-2">
        <span>号码读法</span>{['逐位','连读','混合'].map(v=><Button key={v} variant={style===v?'primary':'subtle'} aria-pressed={style===v} onClick={()=>setStyle(v)}>{v}</Button>)}
        <small>长号码分组停顿。逐位念 zero，连读用 oh、double、triple。保留开头的 0，分组空格不计。</small>
      </div>}
      {source==='数字与数量'&&<small>整数按数值读，小数点后逐位读，百分号读 percent。</small>}
      <div className="flex flex-wrap gap-4">
      {layoutSwitch}
      {book&&!blind&&<label><input type="checkbox" checked={ordered} onChange={e=>order(e.target.checked)}/> 按列表顺序</label>}
      {practice&&<label><input type="checkbox" checked={cycle} onChange={e=>setCycle(e.target.checked)}/> 随机回练 · 三错跟写</label>}
      </div>
      {source==='词组 Unit 1'&&<label><input type="checkbox" checked={ordered} onChange={e=>order(e.target.checked)}/> 按原表顺序练习 · 以完整词组判分</label>}
      <div className="filters controls">
        {auto&&<label>起步 <select aria-label="起步秒数" className="rounded-lg bg-surface p-2" value={base} onChange={e=>setBase(Number(e.target.value))}>{[12,10,9,8,7,6].map(n=><option key={n} value={n}>{n} 秒</option>)}</select></label>}
        <select aria-label="抽测数量"  className="rounded-lg border border-border-soft bg-surface p-2" value={reduced?Math.min(size,6):size} onChange={e=>setSize(Number(e.target.value))}>
          {(reduced?[5,6]:[...new Set([size,5,6,7,10,20,30,50,74])].sort((a,b)=>a-b)).map(n=><option key={n} value={n}>{n} 词</option>)}
        </select>
        {replayable&&<Segment items={['1 遍','2 遍','3 遍']} label="每词自动播放" value={repeats+' 遍'} change={v=>save({...log,repeats:parseInt(v,10)})}/>}
        <Button className="launch" disabled={!ready||!pool.length||!available||(accents.length>0&&!voiceName)} onClick={begin}>{inOrder?'顺序开始':'随机开始'} · {Math.min(pool.length,size)} 词</Button>
      </div>
      <p className="text-sm text-fg-muted">{mode==='学习'?'不限时，按回车交卷，不计入限时正确率。':mode==='连续'?'当前词时限过 65% 后播放下一词，继续写上一词，回车切换。每词首遍播完起计。':practice?'首遍播完计时，重听不重置。写对即换词，超时可继续改。':'播完一遍开始计时，写对即换词，超时自动换词。'}</p>
      {book&&!pool.length&&letter&&<p>这一组没有待练错词。<button onClick={()=>{setTableLetter(letter);setCategory('常规');view('单词表')}}>查看 {letter} 组单词</button></p>}
      {book&&group==='常规'&&<Atlas words={normal} letter={letter} select={setLetter}/>}
      {book&&!blind&&<details onToggle={e=>expand(e.currentTarget.open)}><summary className="cursor-pointer">查看错题列表 · 开始后隐藏</summary>
          <div className="max-h-64 overflow-auto"><table className="w-full text-left text-sm">
            <thead><tr>{['正确拼写','曾经写成','错次','下次时限'].map(h=><th key={h}>{h}</th>)}</tr></thead>
            <tbody>{expanded&&pool.map(w=><tr key={w.id} className="border-b border-border-soft"><td className="py-2"><button aria-label={'试听 '+w.say} onClick={()=>listen(w)}>{playing===w.id?'Ⅱ':'▶'}</button> {w.say}<small className="block text-fg-muted">{w.meaning}</small></td>
              <td>{w.wrong||'—'}</td><td>{w.misses}</td><td>{mode==='学习'?'不限时':seconds(auto?practiceLimit(w,base):timeFor(w))}</td></tr>)}</tbody>
          </table></div>
        </details>}
      <details><summary>计时与复习规则</summary>
      {practice&&cycle&&<p>错拼、慢答或跳过后，随机隔 2–5 题再听，余题不足时排在末尾。同词本轮累计三次失误就跟写三遍，最后再盲听一次。跟写不计分。</p>}
      {auto&&<p className="text-xs text-fg-muted">以 7 个字符为准，每字符微调 0.25 秒。{book&&'每个词在练习或测试中无修改、用时不超过八成写对，下一次缩短 1 秒，最多缩短 4 秒。'}长号码另留朗读时间。</p>}
      {source==='已答对复测'&&<p>从原表中已答对的词盲抽。曾经答对的词里，有多少能在一次播放后迅速写对？</p>}
      {source==='已掌握抽测'&&<p>从连续正确三次的单词中随机抽样，保留原掌握记录。{!pool.length&&'当前没有符合条件的本机记录。'}</p>}
      <p className="text-xs text-fg-muted">本地英语合成音 · 无修改且在时限内答对才计首拼。超过时限的 80% 才写对、修改过或未写对，都会进入复习。错题本快速首拼正确 5 次过关。每轮每词只取第一次，重听、跳过、改写或超时均不算首听答对。学习、跟写、回练及缺少播放次数的旧记录不计入。累计首听 {rateText(listenStats(log))}</p></details>
    </div>}
    {error&&<p role="alert">{error}</p>}
    {live&&<div className={historyVisible?'drill-split':''}>
      <div className="focus-drill" data-late={!!active.expired}>
      <header><span>{source} / {mode}</span>
        <b>{active.waiting?'准备中':active.num+' / '+active.count}</b>
        <button type="button" onClick={()=>stop()}>结束本轮</button></header>
      {active.waiting?<p className="wait-voice">等待语音开始…</p>:<>
        {active.coach?<div className="my-5 grid gap-2" aria-live="polite">
          <small>听音跟写 · {active.coach} / 3 · 不计分</small>
          <strong className="text-3xl">{active.hint.left}<mark>{active.hint.change}</mark>{active.hint.right}</strong>
          {active.hint.diff&&<p>拼写修正 {active.hint.diff}</p>}
          {active.hint.hook&&<p>{active.hint.hook}</p>}
          {active.item.meaning&&<small>{active.item.meaning}</small>}
        </div>:<>
        <div className="play-clock" style={{'--left':(timed?remaining/active.limit:1)*360+'deg'}}>
          <div><span>{timed?(remaining/1000).toFixed(1):'∞'}</span><small>{timed?'秒':'不限时'}</small></div>
        </div>
        <div className="listen-state" aria-live="polite">
          {active.ahead?'下一词已播，先完成本词':active.expired?'已超时 · 可以继续改，写对自动换词':active.invalid?'还没拼对，请继续改':
            replayable?<><span className="level-bars" data-playing={active.sounding} aria-hidden="true"><i/><i/><i/><i/><i/></span>
            {active.sounding?'正在播放':'已播放'} {active.plays} 遍{active.plays<repeats?' · 共 '+repeats+' 遍':''}</>:'听音拼写'}
        </div>
        </>}
        <input placeholder={active.coach?'照着拼写，写对自动继续':'听到后直接输入'} style={active.expired||active.invalid?{borderColor:'#e5484d',color:'#e5484d',backgroundColor:'#e5484d12'}:undefined} ref={input} className="w-full rounded-xl border border-border-soft bg-surface p-4 text-xl" aria-label="即时拼写答案" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} value={active.value} onPaste={e=>e.preventDefault()} onDrop={e=>e.preventDefault()} onChange={edit} onBlur={()=>{shift.current=null}} onKeyUp={e=>{
          if(e.key!=='Shift')return
          const alone=shift.current===active.num
          shift.current=null
          if(alone&&replayable&&!e.nativeEvent.isComposing)repeat(session.current,active.num)
        }} onKeyDown={e=>{
          if(e.repeat&&e.key==='Shift')return
          const plain=!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.nativeEvent.isComposing
          shift.current=plain&&e.key==='Shift'?active.num:null
          if(plain&&practice&&e.key==='Tab'&&!e.shiftKey){
            e.preventDefault()
            if(!e.repeat)submit(true)
            return
          }
          if(replayable&&e.altKey&&e.code==='KeyR'){e.preventDefault();if(!e.repeat)repeat(session.current,active.num);return}
          const row=session.current?.open[0]
          if(row&&row.first==null&&e.key.length===1&&!e.metaKey&&!e.ctrlKey&&!e.altKey){
            session.current.open[0]={...row,first:row.start==null?0:Math.round(performance.now()-row.start)}
          }
          if(e.key==='Enter'&&!e.repeat&&!e.nativeEvent.isComposing){e.preventDefault();submit()}
        }}/>
        <div className="drill-actions">
        {replayable&&<Button variant="subtle" aria-label="重听本词" title="重听本词 · 单按 Shift" onClick={()=>repeat(session.current,active.num)}>↻ 重听 <kbd>Shift</kbd></Button>}
        <Button onClick={()=>submit()}>{practice?'检查 · Enter':'提交 · Enter'}</Button>
        {practice&&<Button variant="subtle" onClick={()=>submit(true)} aria-label="跳过">{active.coach?'跳过跟写':'跳过'} <kbd>Tab</kbd></Button>}
        </div>
      </>}
      </div>
      {historyVisible&&<CompletedWords rows={completed} pending={session.current.pendingWords}/>}
    </div>}
    {!live&&tab==='听写'&&latest&&(!blind||latest.at===lastBlind)&&<div className="overflow-x-auto">
      <p className="my-2">上轮 · {latest.source} · {latest.mode} · 完成 {results.length}/{latest.count} · 答对 {results.filter(r=>r.correct).length} · 慢对 {results.filter(r=>r.slow).length} · 首听限时 {summary(results)} · 首次多遍 {firstListen(results).replays} 词</p>
      <table className="w-full text-left text-sm"><thead><tr>{['目标词','输入','播放','首次输入','完成','修改','结果'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{results.map((r,index)=>{
          const hint=r.review&&spellingHint(r.word,r.firstWrong||r.value,planner)
          const item=personal.find(w=>w.id===(r.id||r.word.toLowerCase()))
          return <tr key={index}><td>{r.word}{r.reference&&<small className="block">{r.reference}</small>}{r.reduction&&<small className="block">{reductions.find(w=>w.say===r.word)?.ipa}</small>}
            {item&&<small className="block text-fg-muted">{[item.meaning,item.parts,item.source].filter(Boolean).join(' · ')}</small>}
            {r.spoken&&r.spoken!==r.word&&<small className="block">{r.spoken}</small>}
            {hint&&<small className="block">{[hint.diff,hint.hook].filter(Boolean).join(" · ")}</small>}
            {item?.mistake&&<small className="block">上次输入 · {item.mistake}</small>}
          </td><td>{r.firstWrong&&<small className="block">{r.firstWrong} →</small>}{r.value||'—'}</td><td>{r.plays||1} 遍</td><td>{seconds(r.first)}</td><td>{seconds(r.finish)}</td><td>{r.edits}</td><td>{r.skipped?'跳过':r.expired?(r.correct?'超时改对':'超时'):!r.correct?'未答对':r.slow?'慢对':r.edits?'改对':r.plays>1?'重听答对':r.retry?'回练答对':'正确'}</td></tr>})}</tbody></table>
    </div>}
    {!live&&log.runs.length>0&&<details className="mt-4"><summary>历次抽测 · {log.runs.length} 轮</summary>
      {log.runs.map((r,i)=>{
        const rows=log.rows.slice(r.offset,log.runs[i+1]?.offset)
        return <p key={r.at}>{new Date(r.at).toLocaleString()} · {r.source} · {r.mode} · {rows.length}/{r.count} · 首听限时 {summary(rows)}</p>
      }).reverse()}
    </details>}
    <details className="mt-4 text-xs text-fg-muted"><summary>词源及计分说明 · Jimmy Wu / MIT</summary>
      <p>听力填空按公开词表的剑桥 4–21 分组整理。跨册重复指至少两个分册收录，不代表考场频率。首次输入和最后一次编辑从首遍播完计算，提前输入记 0 秒。连续模式时限为 2.4 秒加每字符 0.4 秒，最长 15 秒。号码按 3.5 秒加每位 0.75 秒计时。</p>
      <pre className="whitespace-pre-wrap">{license}</pre>
    </details>
  </section>
}
