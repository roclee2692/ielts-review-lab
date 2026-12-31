import {scheduleFeedback} from '../dictation/feedbackClock.js'
import {createPlanner,retry,spellingHint} from '../domain/spellingCoach.js'
import Pronunciation from './Pronunciation.jsx'
import {memo,useLayoutEffect,useEffect,useMemo,useRef,useState} from 'react'
import {firstListen,listenStats,rateText,append,decks,evaluate,timeFor,dueMistakes,practiceLimit,pronounce,sample} from '../domain/speedDictation.js'
import {browserSpeechAvailable,englishVoices,localAccent} from '../ai/tts.js'
import {offlineAvailable,speakOfflineFirst} from '../dictation/offline.js'
import {Atlas,WordTable,Segment,regular,initial} from './WordAtlas.jsx'
import {Button} from '../components/ui.jsx'
import license from '../data/listeningWords.LICENSE.txt?raw'
import {readRhythm} from '../dictation/rhythm.js'
import {RhythmControls} from '../dictation/Rhythm.jsx'
import {meaningFor} from '../dictation/meaning.js'
import {AccentButtons,stopListening} from '../dictation/AccentButtons.jsx'
import {readSpeedCheckpoint,writeSpeedCheckpoint,writeSpeedDraft,clearSpeedCheckpoint} from './speedResume.js'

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
const meaningsFor=row=>{
  const item=row?.item
  if(!item)return ''
  const existing=item.meaning||''
  try{return meaningFor(item.say||item.word||item.key||'',existing)||existing}catch{return existing}
}
const compactItem=w=>{
  const out={id:w.id??w.say,say:w.say,key:w.key??w.say}
  for(const k of ['meaning','category','level','reference','mistake','passed'])if(w[k]!=null)out[k]=w[k]
  return out
}
function ContinuousWords({items,rows,open}){
  const list=useRef(null)
  const current=open[0]
  const currentNumber=current?.num||rows.length+1
  const lo=Math.max(0,currentNumber-9)
  useLayoutEffect(()=>{
    const box=list.current
    const target=box?.querySelector('[data-status="active"]')
    if(box&&target){
      const a=box.getBoundingClientRect(), b=target.getBoundingClientRect()
      if(b.bottom+54>a.bottom||b.top<a.top)box.scrollTop+=b.top-a.top-box.clientHeight*0.4
    }
  },[currentNumber])
  return <section className="completed-words" aria-label="本轮已练">
    <header><strong>本轮已练</strong><span>{rows.length} / {items.length}</span></header>
    <ol ref={list} tabIndex={0} aria-label="连续听写列表">
      {items.slice(lo,currentNumber+12).map((item,offset)=>{
        const i=lo+offset
        const row=rows[i]
        if(row){
          const status=row.mode==='学习'?(row.correct?'正确':'错拼'):row.skipped?'跳过':row.expired?'超时':!row.correct?'错拼':row.slow?'慢对':row.plays>1?'重听答对':row.retry?'回练答对':row.clean?'首拼正确':'改对'
          return <li key={i} data-status="done">
            <div><strong>{row.word}</strong><span data-good={!!row.clean&&!row.slow}>{status}</span></div>
            <small>#{i+1} {seconds(row.finish)} {meaningFor(row.word,item.meaning)}{row.firstWrong&&row.firstWrong!=='未填写'?' 初写 '+row.firstWrong:''}</small>
          </li>
        }
        const orow=open.find(r=>r.num===i+1)
        if(orow){
          const status=orow===current?(orow.sounding?'正在听':'正在写'):'正在听'
          return <li key={i} data-status="active">
            <div><strong>{status}</strong><span>{orow===current?'当前':'预听'}</span></div>
            <small>#{i+1} · 暂隐</small>
          </li>
        }
        return <li key={i} data-status="future">
          <div><strong>待听写</strong><span>#{i+1}</span></div>
          <small>答案暂隐</small>
        </li>
      })}
    </ol>
  </section>
}
const CompletedWords=memo(function CompletedWords({rows,pending}){
  const list=useRef(null)
  const [limit,setLimit]=useState(HISTORY_LIMIT)
  const shown=rows.slice(0,limit)
  useEffect(()=>{if(list.current)list.current.scrollTop=0},[rows.length])
  return <section className="completed-words" aria-label="本轮已练">
    <header><strong>本轮已练</strong><span>{rows.length} 次</span></header>
    {rows.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+HISTORY_LIMIT)}>再看前 {Math.min(HISTORY_LIMIT,rows.length-limit)} 条</button>}
    <ol ref={list} tabIndex={0} aria-label="已练单词，最近在前">
      {!rows.length&&<li>完成第一词后，在这里回看。</li>}
      {shown.map((r,i)=>{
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
const HISTORY_LIMIT=50
const WRONG_LIST_LIMIT=50
const noHistory={}
const noCustom=[]
export default function SpeedDictation({dueOnly=false,known=noHistory,custom=noCustom,accent:mainAccent='en-US',rate,voiceName:mainVoice,accents=[],onAccent,launch,onLiveChange,initialTab='听写',onFinish}){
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
  const [tab,view]=useState(initialTab || '听写')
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
  const [resultLimit,setResultLimit]=useState(HISTORY_LIMIT)
  const [poolLimit,setPoolLimit]=useState(WRONG_LIST_LIMIT)
  const shownResults=results.slice(0,resultLimit)
  const [voicesTick,bumpVoices]=useState(0)
  const [launchPreparing,setLaunchPreparing]=useState(!!launch)
  const [resumeInfo,setResumeInfo]=useState(()=>dueOnly?null:readSpeedCheckpoint())
  const launched=useRef(false)
  const notifyLive=useRef(onLiveChange)
  notifyLive.current=onLiveChange
  const liveNotified=useRef(false)


  useEffect(()=>{
    if(!browserSpeechAvailable())return
    const synth=window.speechSynthesis
    const bump=()=>bumpVoices(v=>v+1)
    synth.addEventListener?.('voiceschanged',bump)
    return ()=>synth.removeEventListener?.('voiceschanged',bump)
  },[])

  function pickVoice(lang,preferred,short){
    if(!browserSpeechAvailable())return null
    const voices=localAccent(englishVoices(lang),lang)
    if(short)return voices.find(v=>/^Daniel(?:$| )/.test(v.name))||null
    return voices.find(v=>v.name===preferred)||voices[0]||null
  }
  function readPrefs(){
    const raw=readRhythm()||{}
    return {delay:typeof raw.delay==='number'?raw.delay:0,replay:raw.replay||'off',meanings:raw.meanings!==false}
  }
  function paint(s){
    if(!s||s.done){show(null);return}
    if(s.open.length){
      const row=s.open[0]
      const fb=s.feedback&&s.feedback.num===row.num
      show({...row,count:s.items.length,ahead:s.open.length>1,paused:!!s.paused,feedback:!!fb,feedbackUntil:fb?s.feedback.until:null,source:s.source,title:s.title,mode:s.mode})
    }else{
      show({waiting:true,count:s.items.length,paused:!!s.paused,source:s.source,title:s.title,mode:s.mode})
    }
  }
  function stash(s){
    if(!s||s.done||s.blind)return
    const now=s.paused&&s.pausedAt?s.pausedAt:performance.now()
    const open=s.open.map(row=>({
      num:row.num,spoken:row.spoken,itemIndex:s.items.indexOf(row.item),
      limit:row.limit,plays:row.plays,value:row.value,edits:row.edits,first:row.first,finish:row.finish,
      firstWrong:row.firstWrong,expired:!!row.expired,invalid:!!row.invalid,coach:row.coach||0,counted:!!row.counted,
      lastCheck:row.lastCheck,started:row.start!=null,
      remain:row.start!=null?Math.max(0,row.limit-(now-row.start)):null,
      onsetLeft:row.start==null&&row.onset!=null?Math.max(0,30000-(now-row.onset)):null,
    }))
    const persisted=writeSpeedCheckpoint({
      mode:s.mode,source:s.source,title:s.title,accent:s.accent,voiceName:s.voiceName,reduced:!!s.reduced,book:!!s.book,
      style:s.style,base:s.base,repeats:s.repeats,rate:s.rate,soundName:s.soundName||null,soundTitle:s.soundTitle||'',
      runAt:s.runAt,items:s.compact||s.items.map(compactItem),cursor:s.cursor,open,pending:s.paused?s.resumeAudio?.kind==='pending':!!s.pending,
      feedback:s.feedback?{num:s.feedback.num,untilLeft:s.feedback.until==null?null:Math.max(0,s.feedback.until-now)}:null,
      attempted:[...s.attempted],coached:[...s.coached],misses:[...s.misses],slowRetries:[...s.slowRetries],
      pendingWords:[...s.pendingWords],cycle:!!s.cycle,prefs:s.prefs,wasPaused:!!s.paused,
    })
    if(!persisted && !s.warned){s.warned=true;warn('存储空间不足，当前进度暂无法恢复。')}
  }
  function saveDraft(s){
    const row=s?.open?.[0]
    if(!s||s.done||s.blind||!row)return
    const ok=writeSpeedDraft({runAt:s.runAt,num:row.num,value:row.value,edits:row.edits,first:row.first,finish:row.finish,
      invalid:!!row.invalid,expired:!!row.expired,firstWrong:row.firstWrong??null})
    if(!ok)stash(s)
  }
  function makeSession(items,runMode,title,opts={}){
    const short=opts.launch?false:reduced
    const sAccent=short?'en-GB':mainAccent
    const sVoiceName=short?'Daniel':mainVoice
    const sPractice=runMode==='练习'
    const sLearn=runMode==='学习'
    const sSource=opts.launch?(title||'记录'):source
    return {
      mode:runMode,practice:sPractice,test:runMode==='测试',continuous:runMode==='连续',
      timed:runMode!=='学习',replayable:sPractice||sLearn,auto:sPractice||runMode==='测试',
      items,compact:items.map(compactItem),source:sSource,title:title||'',accent:sAccent,voiceName:sVoiceName,voice:pickVoice(sAccent,sVoiceName,short),
      reduced:short,book:opts.launch?false:!!book,
      soundName:opts.launch?null:(source===soundName?soundName:null),
      soundTitle:opts.launch?'':(source===soundName?sound?.title:''),
      style,base,repeats:sPractice||sLearn?repeats:1,rate:typeof rate==='number'?rate:1,
      cycle,prefs:readPrefs(),planner,
      cursor:0,open:[],pending:null,speech:null,awaitStart:null,requested:0,
      attempted:new Set(),coached:new Set(),slowRetries:new Set(),misses:new Map(),pendingWords:new Set(),
      repeatTimer:null,repeatDue:null,repeatNum:null,pausedRepeat:null,
      needNext:false,finishAfterAudio:false,resumeAudio:null,paused:false,pausedAt:null,
      feedback:null,feedbackReplay:null,enterLocked:false,done:false,blind:!!opts.blind,runAt:Date.now(),
    }
  }
  function startSession(items,runMode,title,opts={}){
    const s=makeSession(items,runMode,title,opts)
    const prior=current.current
    stopListening()
    const words=items.map(compactItem)
    const run={source:s.source,title:title||s.source,items:words,accent:s.accent,voiceName:s.voiceName,mode:runMode,repeats:s.repeats,delayed:!!opts.blind,at:s.runAt,offset:prior.rows.length,count:items.length}
    if(!save({...prior,runs:[...prior.runs.filter(r=>r.offset<prior.rows.length),run]}))return false
    if(!s.blind)clearSpeedCheckpoint()
    setResumeInfo(null)
    setLastBlind(opts.launch?null:(opts.blind?run.at:null))
    session.current=s
    warn('')
    cancelSpeech()
    show({waiting:true,count:s.items.length,source:s.source,title:s.title,mode:s.mode,paused:false})
    stash(s)
    play(s)
    return true
  }
  function cancelFeedback(s){
    s.cancelFeedback?.()
    s.cancelFeedback=null
  }
  function clearPlayback(s){
    if(!s)return
    clearTimeout(s.repeatTimer);s.repeatTimer=null;s.repeatDue=null
    s.speech=null
    s.pending=null
    s.awaitStart=null
    cancelSpeech()
  }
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
  function stop(message='',keep=false){
    const s=session.current
    if(keep&&s?.feedback && !s.paused) {
      s.endOnSubmit=true
      finishFeedback(s)
      return
    }
    if(s){
      if(keep && (s.open.length || s.cursor < s.items.length))stash(s)
      else keep=false
      cancelFeedback(s)
      s.done=true
      session.current=null
      s.feedback=null
      clearPlayback(s)
    }
    show(null)
    if(!keep&&!s?.blind)clearSpeedCheckpoint()
    setResumeInfo(keep?readSpeedCheckpoint():null)
    warn(message)
    if(!message && s)onFinish?.()
  }
  useEffect(()=>()=>{
    const s=session.current
    if(s){
      stash(s)
      cancelFeedback(s)
      session.current=null
      s.done=true
      clearPlayback(s)
    }
    // The session owns the pending utterance and its cancellation token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[])
  function repeat(s,num,feedbackPlayback=false){
    if(!s||!s.replayable||session.current!==s||s.paused||s.done)return
    if(s.feedback&&!feedbackPlayback)return
    const row=s.open[0]
    if(row?.num!==num)return
    clearTimeout(s.repeatTimer);s.repeatTimer=null;s.repeatDue=null
    clearPlayback(s)
    const u=new SpeechSynthesisUtterance(row.spoken)
    if(s.voice){u.voice=s.voice;u.lang=s.voice.lang}else u.lang=s.accent
    u.rate=s.rate
    u._kind=feedbackPlayback?'feedback':'repeat';u._num=num
    s.speech=u
    s.awaitStart=u
    s.requested=performance.now()
    u.onstart=()=>{
      if(session.current!==s||s.paused||s.speech!==u)return
      if(s.awaitStart===u)s.awaitStart=null
      const currentRow=s.open.find(r=>r.num===num)
      if(!currentRow)return
      if(!feedbackPlayback)currentRow.plays=(currentRow.plays||0)+1
      currentRow.sounding=true
      paint(s)
    }
    bindEnd(s,u,num)
    speakOut(u,row.item?.say||row.item?.word||row.spoken)
    if(!s.feedback&&!s.paused)input.current?.focus()
  }
  function bindEnd(s,u,num){
    u.onend=()=>endUtterance(s,u,num)
    u.onerror=()=>{
      if(session.current!==s||s.paused||s.speech!==u)return
      if(s.awaitStart===u)s.awaitStart=null
      if(u._kind==='feedback'){endUtterance(s,u,num);return}
      stop('本地朗读出错，已暂停。未交卷的词不计分。',true)
    }
  }
  function endUtterance(s,u,num){
    if(session.current!==s||s.paused||s.speech!==u)return
    s.speech=null
    if(s.awaitStart===u)s.awaitStart=null
    const now=performance.now()
    const row=s.open.find(r=>r.num===num)
    if(row){
      row.sounding=false
      row.start??=now
      tick(now)
      if(s.feedbackReplay?.num===num){
        s.feedbackReplay=null
        if(row===s.open[0]&&!row.coach){
          repeat(s,row.num,true)
          if(!s.done)stash(s)
          return
        }
      }
      if(row===s.open[0])paint(s)
      if(s.feedback?.until!=null&&now>=s.feedback.until){finishFeedback(s);return}
      if(s.replayable && u._kind!=='feedback'&&!row.coach&&!s.feedback&&row.plays<s.repeats&&row===s.open[0]){
        s.repeatNum=row.num
        s.repeatDue=now+800
        s.repeatTimer=setTimeout(()=>{s.repeatTimer=null;s.repeatDue=null;repeat(s,row.num)},800)
      }
    }
    if(s.finishAfterAudio&&!s.open.length){
      s.finishAfterAudio=false
      stop()
      return
    }
    if(s.needNext&&!s.open.length&&s.cursor<s.items.length&&!s.pending&&!s.speech){
      s.needNext=false
      play(s)
    }
    if(!s.done)stash(s)
  }
  function play(s){
    if(!s||session.current!==s||s.paused||s.done||s.pending||s.speech||s.cursor>=s.items.length)return false
    const item=s.items[s.cursor]
    if(!s.voice)s.voice=pickVoice(s.accent,s.voiceName,s.reduced)
    if(!s.voice&&!offlineAvailable()){
      stop('未找到所选地区的本地英语声音，请检查系统的英语朗读设置后重试。本题不计分。')
      return false
    }
    const spoken=pronounce(item,s.style)
    const u=new SpeechSynthesisUtterance(spoken)
    if(s.voice){u.voice=s.voice;u.lang=s.voice.lang}else u.lang=s.accent
    u.rate=s.rate
    const num=s.cursor+1
    u._kind='first';u._num=num
    s.pending=u
    s.speech=u
    s.awaitStart=u
    s.requested=performance.now()
    u.onstart=()=>{
      if(session.current!==s||s.paused||s.pending!==u)return
      if(s.awaitStart===u)s.awaitStart=null
      s.pending=null
      s.needNext=false
      const start=performance.now()
      s.open.push({item,spoken,start:null,onset:start,plays:1,sounding:true,limit:s.auto?practiceLimit(item,s.base):timeFor(item),value:'',edits:0,first:null,finish:null,num})
      s.cursor=Math.max(s.cursor,num)
      tick(start)
      paint(s)
      stash(s)
    }
    bindEnd(s,u,num)
    speakOut(u,item.say??item.word??spoken)
    return true
  }
  function restartFirstAudio(s,num){
    if(!s||session.current!==s||s.paused||s.done||s.pending||s.speech)return false
    const row=s.open.find(r=>r.num===num)
    if(!row)return false
    if(!s.voice)s.voice=pickVoice(s.accent,s.voiceName,s.reduced)
    if(!s.voice&&!offlineAvailable()){
      stop('未找到所选地区的本地英语声音，请检查系统的英语朗读设置后重试。本题不计分。')
      return false
    }
    const u=new SpeechSynthesisUtterance(row.spoken)
    if(s.voice){u.voice=s.voice;u.lang=s.voice.lang}else u.lang=s.accent
    u.rate=s.rate
    u._kind='first';u._num=num
    s.speech=u
    s.awaitStart=u
    s.requested=performance.now()
    row.sounding=true
    row.onset=performance.now()
    paint(s)
    u.onstart=()=>{
      if(session.current!==s||s.paused||s.speech!==u)return
      if(s.awaitStart===u)s.awaitStart=null
      row.sounding=true
      paint(s)
    }
    bindEnd(s,u,num)
    speakOut(u,row.item?.say||row.item?.word||row.spoken)
    return true
  }
  function begin(){
    if(!ready||!available||!pool.length||session.current)return
    silence()
    const count=size==='全部'?pool.length:Math.min(pool.length,Number(size)||0)
    if(!count)return
    const items=inOrder?pool.slice(0,count):sample(pool,count)
    const runMode=['连续','练习','学习','测试'].includes(mode)?mode:'练习'
    startSession(items,runMode,'',{blind,book})
  }
  function advance(s){
    if(!s||session.current!==s||s.done)return
    if(s.open.length){paint(s);return}
    if(s.cursor<s.items.length){
      if(s.pending||s.speech){
        s.needNext=true
        show({waiting:true,paused:!!s.paused,count:s.items.length,source:s.source,title:s.title,mode:s.mode})
        return
      }
      show({waiting:true,paused:!!s.paused,count:s.items.length,source:s.source,title:s.title,mode:s.mode})
      play(s)
      return
    }
    if(s.pending||s.speech){
      s.finishAfterAudio=true
      show({waiting:true,paused:!!s.paused,count:s.items.length,source:s.source,title:s.title,mode:s.mode})
      return
    }
    stop()
  }
  function queueFeedbackReplay(s,row,correct){
    const replay=s.prefs?.replay
    const want=replay==='always'||(replay==='wrong'&&!correct)
    if(!want||!s.practice||!s.replayable||row.coach)return
    if(row.start==null&&(s.speech||s.pending)){
      s.feedbackReplay={num:row.num}
      return
    }
    repeat(s,row.num,true)
  }
  function armFeedback(s){
    cancelFeedback(s)
    const f=s.feedback
    if(!f||f.until==null||session.current!==s||s.paused||s.done)return
    const left=f.until-performance.now()
    if(left>0){
      s.cancelFeedback=scheduleFeedback(Math.min(2000,Math.ceil(left)),()=>{
        if(s.feedback===f&&!s.paused&&session.current===s)armFeedback(s)
      })
    }else if(!s.speech&&!s.pending){
      finishFeedback(s)
    }
  }
  function finishFeedback(s){
    if(!s||session.current!==s||s.paused||!s.feedback)return
    cancelFeedback(s)
    const f=s.feedback
    if(s.open[0]?.num!==f.num){s.feedback=null;return}
    s.feedback=null
    s.feedbackReplay=null
    submit(false,true)
  }
  function submit(skip=false,force=false){
    const s=session.current
    if(!s||s.done||s.paused||!s.open.length)return
    if(s.feedback&&!force)return
    const row=s.open[0]
    if(row.coach){
      if(!skip&&!evaluate(row,s.mode).correct)return
      clearPlayback(s)
      if(!skip&&row.coach<3){
        row.coach++
        row.value=''
        paint(s)
        repeat(s,row.num)
        if(!s.done)stash(s)
      }else{
        s.open.shift()
        s.enterLocked=true
        advance(s)
        if(!s.done)stash(s)
      }
      return
    }
    if(!force&&s.timed&&row.start!=null&&performance.now()-row.start>=row.limit){
      row.expired=true
      if(s.practice)row.firstWrong??=row.value||'未填写'
    }
    const verdict=evaluate(row,s.mode)
    const id=row.item.id||row.item.say
    const looping=s.practice&&s.cycle&&!s.coached.has(id)
    const failed=skip||!verdict.correct||verdict.review||row.expired
    const slowOnly=verdict.slow&&verdict.clean&&!skip
    const newCheck=!skip&&!verdict.correct&&row.lastCheck!==row.value
    if(looping&&failed&&!slowOnly&&(!row.counted||newCheck)){
      s.misses.set(id,(s.misses.get(id)||0)+1)
      row.counted=true
      row.lastCheck=row.value
    }
    const coach=looping&&s.misses.get(id)>=3
    if(s.practice&&!skip&&!verdict.correct&&!coach){
      if(!row.value.trim())return
      row.firstWrong??=row.value||'未填写'
      row.invalid=true
      paint(s)
      input.current?.focus()
      queueFeedbackReplay(s,row,false)
      stash(s)
      return
    }
    if(s.practice&&!skip&&verdict.correct&&!coach&&!force){
      const delay=Number(s.prefs?.delay)
      if(delay!==0||s.prefs?.replay==='always'){
        clearTimeout(s.repeatTimer);s.repeatTimer=null;s.repeatDue=null
        row.invalid=false
        const now=performance.now()
        s.feedback={started:now,num:row.num,until:Number.isFinite(delay)&&delay>=0?now+delay:null}
        paint(s)
        queueFeedbackReplay(s,row,true)
        if(!s.done&&s.feedback){stash(s);armFeedback(s)}
        return
      }
    }
    clearTimeout(s.repeatTimer);s.repeatTimer=null;s.repeatDue=null
    const firstPlaying=s.speech&&s.speech._kind==='first'&&s.speech._num===row.num&&row.start==null
    if(s.replayable&&!firstPlaying){
      clearPlayback(s)
    }
    if(s.feedbackReplay?.num===row.num)s.feedbackReplay=null
    s.open.shift()
    s.enterLocked=true
    const word=normalized(row.item.say)
    const retrying=s.attempted.has(word)
    s.attempted.add(word)
    const trial={...verdict,meaning:row.item.meaning,skipped:skip,retry:retrying,review:failed||row.plays>1||retrying,
      ...(s.soundName&&s.source===s.soundName?{soundTopic:s.soundTitle,reference:row.item.reference}:{}),
      ...(s.reduced?{reduction:true}:{}),accent:s.accent,voiceName:s.voice?.name,book:s.book,plays:row.plays,at:Date.now()}
    const next=append(current.current,trial)
    const wrong=verdict.correct?row.firstWrong:row.value||row.firstWrong
    const hint=(verdict.review||coach)&&spellingHint(row.item.say,wrong,s.planner)
    if(hint?.hook)next.plansV1=s.planner.snapshot()
    if(looping&&failed&&(!slowOnly||!s.slowRetries.has(id))){
      if(slowOnly)s.slowRetries.add(id)
      s.compact=null
      retry(s.items,s.cursor,row.item)
      next.runs=[...next.runs.slice(0,-1),{...next.runs.at(-1),count:s.items.length}]
    }
    s.pendingWords=new Set(s.items.slice(s.cursor).map(item=>normalized(item.say)))
    if(!save(next))return
    if(s.endOnSubmit){
      stop('',s.cursor<s.items.length)
      return
    }
    if(coach){
      s.coached.add(id)
      const copy={...row,coach:1,hint,value:'',expired:false,invalid:false,plays:0}
      s.open.unshift(copy)
      paint(s)
      repeat(s,row.num)
      if(!s.done)stash(s)
    }else{
      advance(s)
      if(!s.done)stash(s)
    }
  }
  function pauseSession(){
    const s=session.current
    if(!s||s.paused||s.done)return
    const now=performance.now()
    cancelFeedback(s)
    s.paused=true
    s.pausedAt=now
    if(s.repeatTimer){
      clearTimeout(s.repeatTimer);s.repeatTimer=null
      if(s.repeatDue!=null&&s.repeatNum!=null)s.pausedRepeat={num:s.repeatNum,left:Math.max(0,s.repeatDue-now)}
      s.repeatDue=null
    }
    s.resumeAudio=null
    if(s.pending){
      s.resumeAudio={kind:'pending'}
      s.pending=null
      s.speech=null
    }else if(s.speech){
      const u=s.speech
      s.speech=null
      if(s.feedback&&(u._kind==='feedback'||s.feedbackReplay)){
        s.resumeAudio={kind:'feedback',num:u._num}
        s.feedbackReplay=null
      }else if(u._kind==='first'&&!s.feedback){
        const row=s.open.find(r=>r.num===u._num)
        s.resumeAudio=row?{kind:'first',num:u._num}:{kind:'next'}
      }
    }else if(!s.feedback&&s.needNext&&!s.open.length&&s.cursor<s.items.length){
      s.resumeAudio={kind:'next'}
    }
    s.awaitStart=null
    s.requested=0
    s.open=s.open.map(row=>({...row,sounding:false}))
    cancelSpeech()
    tick(now)
    paint(s)
    stash(s)
  }
  function resumeSession(){
    const s=session.current
    if(!s||!s.paused||s.done)return
    const now=performance.now()
    const delta=Math.max(0,now-(s.pausedAt??now))
    s.paused=false
    s.pausedAt=null
    s.open=s.open.map(row=>({...row,
      start:row.start==null?null:row.start+delta,
      onset:row.onset==null?null:row.onset+delta,
    }))
    if(s.feedback?.until!=null)s.feedback={...s.feedback,until:s.feedback.until+delta,started:(s.feedback.started??now)+delta}
    if(s.requested)s.requested+=delta
    tick(now)
    const ra=s.resumeAudio
    s.resumeAudio=null
    const pr=s.pausedRepeat
    s.pausedRepeat=null
    if(pr){
      s.repeatNum=pr.num
      s.repeatDue=now+pr.left
      s.repeatTimer=setTimeout(()=>{s.repeatTimer=null;s.repeatDue=null;repeat(s,pr.num)},pr.left)
    }
    paint(s)
    if(ra?.kind==='feedback'&&s.feedback){
      repeat(s,ra.num,true)
    }else if(ra?.kind==='first'){
      if(!restartFirstAudio(s,ra.num)&&!s.open.length&&s.cursor<s.items.length)play(s)
    }else if((ra?.kind==='pending'||ra?.kind==='next')&&s.cursor<s.items.length){
      play(s)
    }
    if(s.finishAfterAudio&&!s.open.length&&!s.speech&&!s.pending){s.finishAfterAudio=false;stop();return}
    if(!s.done)stash(s)
    if(s.feedback)armFeedback(s)
    input.current?.focus()
  }
  function togglePause(){
    const s=session.current
    if(!s)return
    if(s.paused)resumeSession()
    else pauseSession()
  }
  function resumeFromSaved(){
    const cp=resumeInfo
    if(!cp||session.current)return
    if(!available){warn('当前环境无法朗读，暂不能继续。');return}
    const logNow=current.current
    if(!logNow?.runs?.length||logNow.runs.at(-1)?.at!==cp.runAt||!Array.isArray(cp.items)||!cp.items.length){
      clearSpeedCheckpoint();setResumeInfo(null);warn('未找到对应的未完成记录。');return
    }
    const runMode=['连续','练习','学习','测试'].includes(cp.mode)?cp.mode:'练习'
    const items=cp.items.map(w=>({...w,id:w.id??w.say,key:w.key??w.say}))
    const now=performance.now()
    const open=(Array.isArray(cp.open)?cp.open:[]).map(r=>{
      const idx=Number.isInteger(r.itemIndex)&&r.itemIndex>=0&&r.itemIndex<items.length?r.itemIndex:0
      const row={...r,item:items[idx],spoken:r.spoken||items[idx]?.say||'',start:null,onset:null,sounding:false}
      delete row.started;delete row.remain;delete row.onsetLeft;delete row.itemIndex
      if(r.started){
        const limit=Number(row.limit)||0
        row.start=now-(limit-Math.max(0,Math.min(limit,Number(r.remain??limit))))
      }else row.onset=now
      row.expired=!!r.expired;row.invalid=!!r.invalid;row.coach=r.coach||0;row.counted=!!r.counted
      if(row.coach)row.hint=spellingHint(row.item.say,row.firstWrong||'',planner)||{left:row.item.say,change:'',right:''}
      row.plays=r.plays??0;row.edits=r.edits??0;row.value=r.value??'';row.first=r.first??null;row.finish=r.finish??null
      return row
    })
    const pr=cp.prefs||{}
    const prefs={delay:typeof pr.delay==='number'?pr.delay:0,replay:pr.replay||'off',meanings:pr.meanings!==false}
    const isPractice=runMode==='练习',isLearn=runMode==='学习'
    const s={
      mode:runMode,practice:isPractice,test:runMode==='测试',continuous:runMode==='连续',
      timed:runMode!=='学习',replayable:isPractice||isLearn,auto:isPractice||runMode==='测试',
      items,compact:items.map(compactItem),source:cp.source||'记录',title:cp.title||'',accent:cp.accent||(cp.reduced?'en-GB':mainAccent),voiceName:cp.voiceName||(cp.reduced?'Daniel':mainVoice),
      voice:null,reduced:!!cp.reduced,book:!!cp.book,soundName:cp.soundName||null,soundTitle:cp.soundTitle||'',
      style:cp.style||'混合',base:Number(cp.base)||10,repeats:Number(cp.repeats)||1,rate:Number(cp.rate)||(typeof rate==='number'?rate:1),
      cycle:cp.cycle!==false,prefs,planner,
      cursor:Number(cp.cursor)||0,open,pending:null,speech:null,awaitStart:null,requested:0,
      attempted:new Set(cp.attempted||[]),coached:new Set(cp.coached||[]),slowRetries:new Set(cp.slowRetries||[]),misses:new Map(cp.misses||[]),pendingWords:new Set(cp.pendingWords||[]),
      repeatTimer:null,repeatDue:null,repeatNum:null,pausedRepeat:null,needNext:false,finishAfterAudio:false,resumeAudio:null,
      paused:true,pausedAt:now,feedback:null,feedbackReplay:null,enterLocked:false,done:false,runAt:cp.runAt,blind:false,
    }
    s.voice=pickVoice(s.accent,s.voiceName,s.reduced)
    if(cp.feedback&&open[0]&&cp.feedback.num===open[0].num){
      s.feedback={started:now,num:cp.feedback.num,until:cp.feedback.untilLeft==null?null:now+Math.max(0,Number(cp.feedback.untilLeft))}
    }
    if(!s.feedback){
      const firstRow=open.find(r=>r.start==null)
      if(firstRow)s.resumeAudio={kind:'first',num:firstRow.num}
      else if(cp.pending||(!open.length&&s.cursor<s.items.length))s.resumeAudio={kind:'pending'}
      if(firstRow)firstRow.sounding=true
    }
    session.current=s
    setMode(runMode)
    setResumeInfo(null)
    resumeSession()
  }

  const layout=log.layout==='专注'?'专注':'列表'
  const canList=mode==='练习'||mode==='学习'||mode==='连续'
  const layoutSwitch=canList&&<Segment label="听写布局" items={['专注','列表']} value={layout} change={value=>{
    if(value!==layout)save({...current.current,layout:value})
    input.current?.focus()
  }}/>
  const live=!!active
  const liveMode=active?.mode||mode
  const livePractice=liveMode==='练习'
  const liveReplayable=liveMode==='练习'||liveMode==='学习'
  const liveTimed=liveMode!=='学习'
  const liveCanList=liveReplayable||liveMode==='连续'
  const historyVisible=liveCanList&&layout==='列表'
  const handler=useRef()
  handler.current=()=>{
    const s=session.current
    if(!s||s.paused||s.done)return
    const time=performance.now()
    if(s.pending&&time-s.requested>5000){stop('朗读未启动，本题未计分。请检查本地语音后重试。',true);return}
    if(s.feedback){
      const stalled=s.awaitStart&&s.speech===s.awaitStart&&time-s.requested>5000
      if(s.speech&&(stalled||time-s.requested>30000))clearPlayback(s)
      if(!s.speech&&!s.pending&&s.feedback.until!=null&&time>=s.feedback.until)finishFeedback(s)
      return
    }
    if(s.awaitStart&&s.speech===s.awaitStart&&time-s.requested>5000){
      const u=s.awaitStart
      if(u._kind==='first'&&s.open.some(r=>r.num===u._num)){
        stop('朗读未启动，本题未计分。请检查本地语音后重试。',true)
        return
      }
      clearPlayback(s)
      paint(s)
      if(!s.done)stash(s)
      return
    }
    if(!s.open.length){
      if(s.finishAfterAudio&&!s.speech&&!s.pending){s.finishAfterAudio=false;stop();return}
      if(s.needNext&&s.cursor<s.items.length&&!s.speech&&!s.pending){s.needNext=false;play(s);return}
    }
    const row=s.open[0]
    if(!row||row.coach)return
    if(row.start==null){
      if(time-row.onset>30000)stop('朗读未结束，本题未计分。请检查本地声音。',true)
      return
    }
    tick(time)
    if(s.practice&&time-row.start>=row.limit){
      if(!row.expired){
        row.expired=true
        row.firstWrong??=row.value||'未填写'
        paint(s)
        stash(s)
      }
    }else if(s.timed&&time-row.start>=row.limit)submit()
    else if(s.mode==='连续'&&s.open.length===1&&time-row.start>=row.limit*0.65&&!s.pending&&!s.speech)play(s)
  }
  useEffect(()=>{
    if(!live)return
    const timer=setInterval(()=>handler.current(),40)
    return ()=>clearInterval(timer)
  },[live])
  const canFocus=!!active&&!active.paused&&!active.waiting
  useLayoutEffect(()=>{if(canFocus)input.current?.focus({preventScroll:true})},[active?.num,active?.coach,canFocus])
  useEffect(()=>{
    if(liveNotified.current===live)return
    liveNotified.current=live
    notifyLive.current?.(live)
  },[live])
  useEffect(()=>()=>{
    if(liveNotified.current){liveNotified.current=false;notifyLive.current?.(false)}
  },[])
  useEffect(()=>{
    const onHide=()=>{const s=session.current;if(s&&!s.done)stash(s)}
    window.addEventListener('pagehide',onHide)
    return ()=>window.removeEventListener('pagehide',onHide)
  },[])
  useEffect(()=>{
    if(!launch||launched.current)return
    let cancelled=false
    Promise.resolve().then(()=>{
      if(cancelled||launched.current||session.current)return
      if(launch.resume){
        launched.current=true
        setLaunchPreparing(false)
        resumeFromSaved()
        return
      }
      const rawItems=Array.isArray(launch.items)?launch.items:[]
      const items=rawItems.map((w,i)=>({...w,id:w.id??w.say??String(i),say:w.say??w.key??w.id??'',key:w.key??w.say??w.id??''})).filter(w=>w.say)
      if(!items.length){launched.current=true;setLaunchPreparing(false);return}
      const runMode=['连续','练习','学习','测试'].includes(launch.mode)?launch.mode:'连续'
      if(!browserSpeechAvailable()&&!offlineAvailable()){launched.current=true;setLaunchPreparing(false);warn('当前环境无法朗读。');return}
      const lang=reduced?'en-GB':mainAccent
      const voice=pickVoice(lang,reduced?'Daniel':mainVoice,reduced)
      if(!voice&&!offlineAvailable()){
        setLaunchPreparing(false)
        warn('所选声音未就绪，请检查本地语音或切换口音。')
        return
      }
      launched.current=true
      setLaunchPreparing(false)
      setMode(runMode)
      silence()
      warn('')
      startSession(items,runMode,typeof launch.title==='string'?launch.title:'',{launch:true})
    })
    return ()=>{cancelled=true}
    // Only launch once for this mount. The callbacks are synchronous closures of that render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[launch,voicesTick,reduced,mainAccent,mainVoice])
  function edit(e){
    const s=session.current
    const previous=s?.open[0]
    if(!s||!previous||previous.num!==active.num||s.paused||s.feedback)return
    s.enterLocked=false
    const row={...previous}
    if(row.coach){
      row.value=e.target.value
      s.open[0]=row
      show({...active,...row})
      if(!e.nativeEvent.isComposing&&evaluate(row,s.mode).correct)submit()
      else saveDraft(s)
      return
    }
    const t=row.start==null?0:Math.round(performance.now()-row.start)
    if(s.timed&&t>=row.limit&&!s.practice){submit();return}
    if(s.practice&&t>=row.limit){row.expired=true;row.firstWrong??=row.value||'未填写'}
    row.invalid=false
    const text=e.target.value
    if(!text.startsWith(row.value)||e.nativeEvent.inputType?.startsWith('delete')){
      if(row.value)row.firstWrong??=row.value
      row.edits++
    }
    row.first??=t
    row.finish=t
    row.value=text
    s.open[0]=row
    if(s.auto&&!e.nativeEvent.isComposing&&evaluate(row,s.mode).correct){submit();return}
    paint(s)
    saveDraft(s)
  }
  const remaining=active&&!active.waiting?active.start==null?active.limit:Math.max(0,active.limit-(active.feedback?active.finish:now-active.start)):0
  const prefs=session.current?.prefs || readRhythm()
  const activeMeaning=active&&!active.waiting&&!active.coach&&(active.feedback||active.invalid)?meaningsFor(active):''
  const sizeOptions=[...new Set([...(size!=='全部'&&Number.isFinite(Number(size))?[Number(size)]:[]),5,6,7,10,20,30,50,74])].sort((a,b)=>a-b)
  const countFor=size==='全部'?pool.length:Math.min(pool.length,Number(size)||0)
  if(!live&&launch&&launchPreparing)return <section className="studio">
    <header className="studio-head"><h1>拼写听写</h1><small>正在准备听写…</small></header>
  </section>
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
      train={items=>{silence();selectWords(items);setSize(items.length);choose('筛选词表');view('听写')}}/>}
    {!live&&tab==='听写'&&<div className="setup">
      {resumeInfo&&<div className="book-block" role="status">
        <p>有未完成的听写：{resumeInfo.title||resumeInfo.source||'上次练习'} · {resumeInfo.mode} · {resumeInfo.items?.length||0} 词{resumeInfo.wasPaused?' · 已暂停':''}</p>
        <Button onClick={resumeFromSaved}>继续上次</Button>
        <Button variant="subtle" onClick={()=>{clearSpeedCheckpoint();setResumeInfo(null)}}>放弃上次</Button>
      </div>}
      <div className="filters">
        {!dueOnly&&<Button variant={reduced?'primary':'subtle'} aria-pressed={reduced} onClick={()=>selectDeck(reduced?previousDeck.current:shortDeck)}>{reduced?'退出英式省音':'英式省音 · 6 词'}</Button>}
        {!dueOnly&&pools['AI 复盘词汇']&&<button aria-pressed={source==='AI 复盘词汇'} onClick={()=>selectDeck('AI 复盘词汇')}>AI 复盘词汇 · {pools['AI 复盘词汇'].length}</button>}
        {!dueOnly&&<select aria-label="训练词库"  value={source} onChange={e=>selectDeck(e.target.value)}>
          {Object.entries(decksShown).map(([name,list])=><option key={name} value={name}>{name} · {list.length}</option>)}
        </select>}
        <Segment items={['练习','测试','连续','学习']} value={mode} label="训练模式" change={setMode}/>
        {!dueOnly&&<small>上轮首听限时正确率 <b>{summary(results)}</b></small>}
      </div>
      <RhythmControls/>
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
        <select aria-label="抽测数量"  className="rounded-lg border border-border-soft bg-surface p-2" value={reduced?(typeof size==='number'?Math.min(size,6):6):size} onChange={e=>{const value=e.target.value;setSize(value==='全部'?'全部':Number(value))}}>
          {reduced?[5,6].map(n=><option key={n} value={n}>{n} 词</option>):<>
            {sizeOptions.map(n=><option key={n} value={n}>{n} 词</option>)}
            <option value="全部">全部</option>
          </>}
        </select>
        {replayable&&<Segment items={['1 遍','2 遍','3 遍']} label="每词自动播放" value={repeats+' 遍'} change={v=>save({...log,repeats:parseInt(v,10)})}/>}
        <Button className="launch" disabled={!ready||!pool.length||!available||(accents.length>0&&!voiceName)} onClick={begin}>{inOrder?'顺序开始':'随机开始'} · {countFor} 词</Button>
      </div>
      <p className="text-sm text-fg-muted">{mode==='学习'?'不限时，按回车交卷，不计入限时正确率。':mode==='连续'?'当前词时限过 65% 后播放下一词，继续写上一词，回车切换。每词首遍播完起计。':practice?'首遍播完计时，重听不重置。写对即换词，超时可继续改。':'播完一遍开始计时，写对即换词，超时自动换词。'}</p>
      {book&&!pool.length&&letter&&<p>这一组没有待练错词。<button onClick={()=>{setTableLetter(letter);setCategory('常规');view('单词表')}}>查看 {letter} 组单词</button></p>}
      {book&&group==='常规'&&<Atlas words={normal} letter={letter} select={setLetter}/>}
      {book&&!blind&&<details onToggle={e=>expand(e.currentTarget.open)}><summary className="cursor-pointer">查看错题列表 · 开始后隐藏</summary>
          <div className="max-h-64 overflow-auto"><table className="w-full text-left text-sm">
            <thead><tr>{['正确拼写','曾经写成','错次','下次时限'].map(h=><th key={h}>{h}</th>)}</tr></thead>
            <tbody>{expanded&&pool.slice(0,poolLimit).map(w=><tr key={w.id} className="border-b border-border-soft"><td className="py-2"><button aria-label={'试听 '+w.say} onClick={()=>listen(w)}>{playing===w.id?'Ⅱ':'▶'}</button> {w.say}<small className="block text-fg-muted">{w.meaning}</small></td>
              <td>{w.wrong||'—'}</td><td>{w.misses}</td><td>{mode==='学习'?'不限时':seconds(auto?practiceLimit(w,base):timeFor(w))}</td></tr>)}</tbody>
          </table>{expanded&&pool.length>poolLimit&&<Button variant="subtle" onClick={()=>setPoolLimit(n=>n+WRONG_LIST_LIMIT)}>更多错词 · {poolLimit}/{pool.length}</Button>}</div>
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
      <div className="focus-drill" data-mode={liveMode} data-late={!!active.expired&&!active.feedback} data-success={!!active.feedback}>
      <header><span>{active.title||active.source||source} · {active.mode||mode}</span>
        <b>{active.waiting?'准备中':active.num+' / '+active.count}</b>
        <div style={{justifySelf:'end'}}>
          <button type="button" onClick={togglePause}>{active.paused?'继续':'暂停'}</button>
          <button type="button" onClick={()=>stop('',true)}>结束本轮</button>
        </div></header>
      {active.waiting?<p className="wait-voice">{active.paused?'已暂停，点击继续恢复。':'等待语音开始…'}</p>:<>
        {active.coach&&<div className="my-5 grid gap-2" aria-live="polite">
          <small>听音跟写 · {active.coach} / 3 · 不计分</small>
          <strong className="text-3xl">{active.hint.left}<mark>{active.hint.change}</mark>{active.hint.right}</strong>
          {active.hint.diff&&<p>拼写修正 {active.hint.diff}</p>}
          {active.hint.hook&&<p>{active.hint.hook}</p>}
          {active.item.meaning&&<small>{active.item.meaning}</small>}
        </div>}
        {!active.coach&&<div className="listen-state" aria-live="polite">
          {active.paused?'已暂停 · 草稿已保留':active.feedback?'已记录':active.ahead?'下一词已播，先完成本词':active.expired?'已超时 · 可以继续改，写对自动换词':active.invalid?'还没拼对，请继续改':
            liveReplayable?<><span className="level-bars" data-playing={active.sounding} aria-hidden="true"><i/><i/><i/><i/><i/></span>
            {active.sounding?'正在播放':'已播放'} {active.plays} 遍{active.plays<(session.current?.repeats||repeats)?' · 共 '+(session.current?.repeats||repeats)+' 遍':''}</>:'听音拼写'}
          {liveTimed&&<small> {active.paused?'已暂停':(remaining/1000).toFixed(1)+'s'}</small>}
        </div>}
        {!active.coach && livePractice && <div className="speed-response" role="status">
          {active.feedback ? <>
            <strong>✓ {active.firstWrong ? '已订正' : '正确'} · {active.item.say}</strong>
            {prefs.meanings && activeMeaning && <p>{activeMeaning}</p>}
            <small>{active.feedbackUntil==null?'按 Enter 继续':'短暂停留后自动继续，可按 Enter 跳过'}</small>
          </> : active.invalid ? <>
            <s>{active.value || '（空）'}</s> → <strong>{active.item.say}</strong>
            {prefs.meanings && activeMeaning && <p>{activeMeaning}</p>}
            <small>留在本词订正，或按 Tab 跳过。</small>
          </> : null}
        </div>}
        <input placeholder={active.coach?'照着拼写，写对自动继续':active.paused?'已暂停':active.feedback?'已记录':'听到后直接输入'} style={active.expired||active.invalid?{borderColor:'#e5484d',color:'#e5484d',backgroundColor:'#e5484d12'}:undefined} ref={input} className="w-full rounded-xl border border-border-soft bg-surface p-4 text-xl" aria-label="即时拼写答案" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} disabled={!!active.paused} readOnly={!!active.feedback} value={active.value} onPaste={e=>e.preventDefault()} onDrop={e=>e.preventDefault()} onChange={edit} onBlur={()=>{shift.current=null}} onKeyUp={e=>{
          if(e.key!=='Shift')return
          const alone=shift.current===active.num
          shift.current=null
          if(alone&&liveReplayable&&!session.current?.feedback&&!e.nativeEvent.isComposing)repeat(session.current,active.num)
        }} onKeyDown={e=>{
          if(e.repeat&&e.key==='Shift')return
          const s=session.current
          const plain=!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.nativeEvent.isComposing
          shift.current=plain&&e.key==='Shift'?active.num:null
          if(plain&&s?.practice&&e.key==='Tab'&&!e.shiftKey){
            e.preventDefault()
            if(!e.repeat&&!s.paused&&!s.feedback)submit(true)
            return
          }
          if(s?.replayable&&e.altKey&&e.code==='KeyR'){e.preventDefault();if(!e.repeat&&!s.paused&&!s.feedback)repeat(s,active.num);return}
          const row=s?.open[0]
          if(row&&row.first==null&&e.key.length===1&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!s.paused&&!s.feedback){
            s.open[0]={...row,first:row.start==null?0:Math.round(performance.now()-row.start)}
          }
          if(e.key==='Enter'&&!e.repeat&&!e.nativeEvent.isComposing){
            e.preventDefault()
            if(!s||s.paused||e.ctrlKey||e.shiftKey||e.altKey||e.metaKey||e.nativeEvent.keyCode===229)return
            if(s.feedback){finishFeedback(s);return}
            if(s.enterLocked)return
            submit()
          }
        }}/>

        <div className="drill-actions">
        {liveReplayable&&!active.feedback&&<Button variant="subtle" aria-label="重听本词" title="重听本词 · 单按 Shift" onClick={()=>repeat(session.current,active.num)}>↻ 重听 <kbd>Shift</kbd></Button>}
        {active.feedback?<Button onClick={()=>finishFeedback(session.current)} disabled={!!active.paused}>继续 · Enter</Button>:<Button onClick={()=>submit()} disabled={!!active.paused}>{livePractice?'检查 · Enter':'提交 · Enter'}</Button>}
        {livePractice&&!active.feedback&&<Button variant="subtle" onClick={()=>submit(true)} aria-label="跳过">{active.coach?'跳过跟写':'跳过'} <kbd>Tab</kbd></Button>}
        </div>
      </>}
      </div>
      {historyVisible&&(liveMode==='连续'?<ContinuousWords items={session.current?.items||[]} rows={results} open={session.current?.open||[]}/>:<CompletedWords rows={completed} pending={session.current?.pendingWords}/>)}
    </div>}
    {!live&&tab==='听写'&&latest&&(!blind||latest.at===lastBlind)&&<div className="overflow-x-auto">
      <p className="my-2">上轮 · {latest.title||latest.source} · {latest.mode} · 完成 {results.length}/{latest.count} · 答对 {results.filter(r=>r.correct).length} · 慢对 {results.filter(r=>r.slow).length} · 首听限时 {summary(results)} · 首次多遍 {firstListen(results).replays} 词</p>
      {results.length>resultLimit&&<Button variant="subtle" onClick={()=>setResultLimit(n=>n+HISTORY_LIMIT)}>更多结果 · {resultLimit}/{results.length}</Button>}
      <table className="w-full text-left text-sm"><thead><tr>{['目标词','输入','已听次数','首次输入','完成','修改','结果'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{shownResults.map((r,index)=>{
          const hint=r.review&&spellingHint(r.word,r.firstWrong||r.value,planner)
          const item=personal.find(w=>w.id===(r.id||r.word.toLowerCase()))
          const meaning=meaningFor(r.word,r.meaning||item?.meaning)
          return <tr key={index}><td><AccentButtons word={r.word} rate={rate}/>{r.word}{r.reference&&<small className="block">{r.reference}</small>}{r.reduction&&<small className="block">{reductions.find(w=>w.say===r.word)?.ipa}</small>}
            {(item||meaning)&&<small className="block text-fg-muted">{[meaning,item?.parts,item?.source].filter(Boolean).join(' · ')}</small>}
            {r.spoken&&r.spoken!==r.word&&<small className="block">{r.spoken}</small>}
            {hint&&<small className="block">{[hint.diff,hint.hook].filter(Boolean).join(" · ")}</small>}
            {item?.mistake&&<small className="block">上次输入 · {item.mistake}</small>}
          </td><td>{r.firstWrong&&<small className="block">{r.firstWrong} →</small>}{r.value||'—'}</td><td>{r.plays||1} 遍</td><td>{seconds(r.first)}</td><td>{seconds(r.finish)}</td><td>{r.edits}</td><td>{r.skipped?'跳过':r.expired?(r.correct?'超时改对':'超时'):!r.correct?'未答对':r.slow?'慢对':r.edits?'改对':r.plays>1?'重听答对':r.retry?'回练答对':'正确'}</td></tr>})}</tbody></table>
    </div>}
    {!live&&log.runs.length>0&&<details className="mt-4"><summary>历次抽测 · {log.runs.length} 轮</summary>
      {log.runs.map((r,i)=>{
        const rows=log.rows.slice(r.offset,log.runs[i+1]?.offset)
        return <p key={r.at}>{new Date(r.at).toLocaleString()} · {r.title||r.source} · {r.mode} · {rows.length}/{r.count} · 首听限时 {summary(rows)}</p>
      }).reverse()}
    </details>}
    <details className="mt-4 text-xs text-fg-muted"><summary>词源及计分说明 · Jimmy Wu / MIT</summary>
      <p>听力填空按公开词表的剑桥 4–21 分组整理。跨册重复指至少两个分册收录，不代表考场频率。首次输入和最后一次编辑从首遍播完计算，提前输入记 0 秒。连续模式时限为 2.4 秒加每字符 0.4 秒，最长 15 秒。号码按 3.5 秒加每位 0.75 秒计时。</p>
      <pre className="whitespace-pre-wrap">{license}</pre>
    </details>
  </section>
}
