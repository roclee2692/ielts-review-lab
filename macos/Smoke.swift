extension Lab {
    // Smoke-only document-start silence guard (registered in main.swift only when
    // smoke || fullExamSmoke). Page-world, main-frame, file: documents only.
    // Every HTMLMediaElement path (element play(), parser/React-inserted nodes via
    // MutationObserver, and detached `new Audio()`) is forced muted=true/volume=0
    // and later unmute attempts are coerced back, without touching system volume.
    // Speech: the wrapper sits UNDER later test spies (they capture synth.speak,
    // install their own wrapper, and call ours), so voice/event observations and
    // real timing survive while the forwarded utterance always has volume=0.
    // The full-exam script's pre-existing deterministic speech substitute replaces
    // window.speechSynthesis wholesale later and is unaffected (never forwards to
    // real TTS); this guard never fabricates a voice or a spoken result.
    static let smokeSilenceScript = #"""
    (()=>{try{if(location.protocol!=='file:')return}catch{return}
    const forceMedia=el=>{try{el.muted=true}catch{}try{el.volume=0}catch{}};
    try{
      const proto=HTMLMediaElement.prototype;
      const mutedDesc=Object.getOwnPropertyDescriptor(proto,'muted');
      if(mutedDesc?.set&&mutedDesc?.get){try{Object.defineProperty(proto,'muted',{configurable:true,enumerable:mutedDesc.enumerable,get(){return true},set(){try{mutedDesc.set.call(this,true)}catch{}}})}catch{}}
      const volumeDesc=Object.getOwnPropertyDescriptor(proto,'volume');
      if(volumeDesc?.set&&volumeDesc?.get){try{Object.defineProperty(proto,'volume',{configurable:true,enumerable:volumeDesc.enumerable,get(){return 0},set(){try{volumeDesc.set.call(this,0)}catch{}}})}catch{}}
      const nativePlay=proto.play;
      if(typeof nativePlay==='function'){try{proto.play=function(){forceMedia(this);return nativePlay.call(this)}}catch{}}
      try{document.querySelectorAll?.('audio,video').forEach(forceMedia)}catch{}
      try{
        const onMediaPlay=e=>{if(e.target instanceof HTMLMediaElement)forceMedia(e.target)};
        document.addEventListener('play',onMediaPlay,true);
        document.addEventListener('playing',onMediaPlay,true);
      }catch{}
      try{
        const NativeAudio=window.Audio;
        if(typeof NativeAudio==='function'){
          const SilentAudio=function(...args){const a=new NativeAudio(...args);forceMedia(a);return a};
          SilentAudio.prototype=NativeAudio.prototype;
          window.Audio=SilentAudio;
        }
      }catch{}
      try{
        const rootNode=document.documentElement||document;
        if(window.MutationObserver&&rootNode)new window.MutationObserver(records=>{for(const r of records||[])for(const n of r.addedNodes||[]){if(n.nodeType!==1)continue;if(n instanceof HTMLMediaElement)forceMedia(n);else if(n.querySelectorAll)n.querySelectorAll('audio,video').forEach(forceMedia)}}).observe(rootNode,{childList:true,subtree:true});
      }catch{}
    }catch{}
    try{
      const synth=window.speechSynthesis;
      if(synth&&typeof synth.speak==='function'){
        const originalSpeak=synth.speak;
        synth.speak=utterance=>{try{if(utterance)utterance.volume=0}catch{}return originalSpeak.call(synth,utterance)};
      }
    }catch{}
    })()
    """#

    static let draftWriteScript = #"""
    const wait=ms=>new Promise(r=>setTimeout(r,ms))
    const until=async (fn,msg)=>{document.title=msg;for(let i=0;i<200;i++){if(fn())return;await wait(80)}throw Error(msg+' '+document.body.innerText.slice(-180))}
    const setValue=(el,value)=>{
      const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value)
      el.dispatchEvent(new Event('input',{bubbles:true}))
    }
    await until(()=>document.querySelector('.day-start'),'home')
    location.hash='/ielts/writing?mode=sentences&tab=writing&item=translate-01'
    await until(()=>document.querySelector('[aria-label="我的句子"]'),'writing item')
    const draft='An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.'
    setValue(document.querySelector('[aria-label="我的句子"]'),draft)
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='提交并看反馈').click()
    await until(()=>document.querySelector('[aria-label="对照参考后重写"]'),'rewrite box')
    setValue(document.querySelector('[aria-label="对照参考后重写"]'),'Native rewrite unsaved draft text.')
    await until(()=>document.querySelector('[aria-label="二次改写"]'),'second rewrite box')
    setValue(document.querySelector('[aria-label="二次改写"]'),'Native second rewrite unsaved text.')
    // Intentionally return immediately (< 250ms debounce) so WKWebView reload tests real pagehide/unmount flush!
    return 'reload'
    """#

    static let draftVerifyScript = #"""
    const wait=ms=>new Promise(r=>setTimeout(r,ms))
    const until=async (fn,msg)=>{document.title=msg;for(let i=0;i<200;i++){if(fn())return;await wait(80)}throw Error(msg+' '+document.body.innerText.slice(-180))}
    await until(()=>document.querySelector('[aria-label="对照参考后重写"]'),'recovered rewrite')
    const r1=document.querySelector('[aria-label="对照参考后重写"]').value
    const r2=document.querySelector('[aria-label="二次改写"]').value
    if(r1!=='Native rewrite unsaved draft text.')throw Error('rewrite lost: '+r1)
    if(r2!=='Native second rewrite unsaved text.')throw Error('secondRewrite lost: '+r2)
    if(!document.body.innerText.includes('已恢复上次草稿'))throw Error('missing recovery badge')
    // Save only first rewrite; secondRewrite draft MUST stay intact AND delayed retest scheduled!
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='保存重写').click()
    await until(()=>document.body.innerText.includes('已安排 3 天后延迟复测'),'delayed retest badge')
    const drills=JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')||'{}')
    const sched=JSON.parse(localStorage.getItem('irl-ielts-review-schedule')||'{}')
    if(drills.writing?.['translate-01']?.rewrite!=='Native rewrite unsaved draft text.')throw Error('rewrite not saved')
    if(drills.drafts?.['writing:translate-01']?.rewrite!=='')throw Error('rewrite draft not cleared')
    if(drills.drafts?.['writing:translate-01']?.secondRewrite!=='Native second rewrite unsaved text.')throw Error('secondRewrite wiped')
    if(!sched.items?.['writing:translate-01']?.delayedRetest)throw Error('delayed retest not scheduled')
    // Also verify fresh attempt + viewedHint + viewedOldAnswer persistence across route switch (cannot be laundered!)
    const setValue=(el,value)=>{
      const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value)
      el.dispatchEvent(new Event('input',{bubbles:true}))
    }
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='重新独立作答').click()
    await until(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes('查看提示')),'fresh hint button')
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.includes('查看提示')).click()
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.includes('查看历史作答')).click()
    await until(()=>document.body.innerText.includes('已查看提示（记非独立）')&&document.body.innerText.includes('已参考旧答案（记非独立）'),'assist badges')
    const beforeSwitch=JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')||'{}').drafts?.['writing:translate-01']
    if(!beforeSwitch?.viewedHint||!beforeSwitch?.viewedOldAnswer||!beforeSwitch?.attemptId||beforeSwitch?.sessionMode!=='fresh')throw Error('assist lifecycle not persisted: '+JSON.stringify(beforeSwitch))
    // Switch route away and back -> MUST preserve attemptId, viewedHint, viewedOldAnswer!
    location.hash='/ielts'
    await until(()=>document.querySelector('.day-heading')||document.querySelector('.day-start'),'away route')
    location.hash='/ielts/writing?mode=sentences&tab=writing&item=translate-01'
    await until(()=>document.body.innerText.includes('已查看提示（记非独立）')&&document.body.innerText.includes('已参考旧答案（记非独立）'),'restored assist badges')
    setValue(document.querySelector('[aria-label="我的句子"]'),'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.')
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='提交并看反馈').click()
    await until(()=>JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')||'{}').writing?.['translate-01']?.history?.length>=2,'second history saved')
    const rec=JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')||'{}').writing['translate-01']
    const latest=rec.history[rec.history.length-1]
    if(latest.attemptId!==beforeSwitch.attemptId||!latest.viewedHint||!latest.viewedOldAnswer||latest.independent!==false)throw Error('assist laundered: '+JSON.stringify(latest))
    if(rec.firstAnswer!=='An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.')throw Error('firstAnswer overwritten')
    // Also verify trend-01 counterexamples in live native WKWebView (60 pp + fourfold -> weak; offline ref never auto-clears weak)
    location.hash='/ielts'
    await until(()=>document.querySelector('.day-start'),'before trend-01')
    location.hash='/ielts/writing?mode=sentences&tab=writing&item=trend-01'
    await until(()=>document.body.innerText.includes('2010–2020'),'trend-01 loaded')
    setValue(document.querySelector('[aria-label="我的句子"]'),'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 60 percentage points over the decade.')
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='提交并看反馈').click()
    await until(()=>document.body.innerText.includes('待强化（已入复测）'),'trend-01 60pp weak')
    if(!JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')||'{}').weak?.['writing:trend-01'])throw Error('trend-01 60pp not weak')
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='重新独立作答').click()
    await until(()=>document.querySelector('[aria-label="我的句子"]')?.value==='','trend-01 blank')
    setValue(document.querySelector('[aria-label="我的句子"]'),'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.')
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='提交并看反馈').click()
    await until(()=>document.body.innerText.includes('待强化（已入复测）'),'trend-01 fourfold weak')
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='重新独立作答').click()
    await until(()=>document.querySelector('[aria-label="我的句子"]')?.value==='','trend-01 blank 2')
    setValue(document.querySelector('[aria-label="我的句子"]'),'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, tripling over the decade.')
    ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='提交并看反馈').click()
    await until(()=>document.body.innerText.includes('初检未见硬冲突'),'trend-01 valid ref')
    if(!JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')||'{}').weak?.['writing:trend-01'])throw Error('offline auto-cleared trend-01 weak!')
    return 'draft-recovery OK reload<250ms · rewrite+secondRewrite restored · single-field clear · delayed retest +3d · hint+history lifecycle persisted · trend-01 60pp/fourfold/no-autoclear OK'
    """#

    static let defaultTestScript = #"""
    const wait=ms=>new Promise(r=>setTimeout(r,ms))
    const until=async (fn,msg)=>{document.title=msg;for(let i=0;i<200;i++){if(fn())return;await wait(80)}throw Error(msg+' '+document.body.innerText.slice(-180))}
    const find=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t)
    const api=async data=>JSON.parse(await window.webkit.messageHandlers.bank.postMessage(data))

    if(\#(CommandLine.arguments.contains("--v1-exam-live") ? "true" : "false")){
      await until(()=>document.querySelector('.day-start'),'v1 home')
      const examCmd=async payload=>JSON.parse(await window.webkit.messageHandlers.bank.postMessage({op:'examTestCommand',...payload}))
      const setVal=(el,value)=>{
        const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value)
        el.dispatchEvent(new Event('input',{bubbles:true}))
      }
      // 1. Start Reading, Listening, Writing companion sessions via ExamCenter/Companion & verify menu bar AFTER leaving page!
      location.hash='/ielts/companion'
      await until(()=>find('开始计时'),'v1 companion ready')
      find('开始计时').click()
      await wait(250)
      // Navigate completely AWAY to /ielts/vocab -> companion page is UNMOUNTED!
      location.hash='/ielts/vocab'
      await until(()=>document.body.innerText.includes('高频')||document.body.innerText.includes('词汇'),'v1 away vocab')
      const inspectR=await examCmd({action:'INSPECT'})
      if(!inspectR.title.includes('R1')||inspectR.status!=='running')throw Error('v1 reading bar away: '+JSON.stringify(inspectR))
      const pausedR=await examCmd({action:'PAUSE'})
      await wait(160)
      const afterPause=await examCmd({action:'INSPECT'})
      if(afterPause.status!=='paused'||!afterPause.title.includes('⏸'))throw Error('v1 pause away failed: '+JSON.stringify([pausedR,afterPause]))
      await examCmd({action:'RESUME'})
      await wait(160)
      await examCmd({action:'SELECT_SECTION',section:1})
      await wait(160)
      await examCmd({action:'MARK_DIFFICULTY',note:'smoke-mark'})
      await wait(160)
      const afterSwitch=await examCmd({action:'INSPECT'})
      if(afterSwitch.currentSection!==1||!afterSwitch.title.includes('R2'))throw Error('v1 section switch away failed: '+JSON.stringify(afterSwitch))
      // Return to /ielts/companion -> MUST preserve R2 & running state without clobbering engine!
      location.hash='/ielts/companion'
      await until(()=>find('暂停'),'v1 return companion')
      await wait(160)
      const afterReturn=await examCmd({action:'INSPECT'})
      if(afterReturn.currentSection!==1||afterReturn.status!=='running'||!afterReturn.title.includes('R2'))throw Error('v1 return companion clobbered engine: '+JSON.stringify(afterReturn))
      // Compact floating timer backup: OFF by default -> toggle ON -> toggle OFF cleanly
      if(afterSwitch.floatingEnabled!==false)throw Error('v1 floating must default off')
      await examCmd({action:'SET_FLOATING_TIMER',enabled:true})
      await wait(120)
      const floatOn=await examCmd({action:'INSPECT'})
      if(!floatOn.floatingEnabled)throw Error('v1 floating enable failed')
      await examCmd({action:'SET_FLOATING_TIMER',enabled:false})
      await wait(120)
      await examCmd({action:'FINISH'})
      await wait(160)
      // Also verify Listening (L1) & Writing (T1) menu bar titles via direct structured command
      window.__ieltsExamCommand({type:'START',payload:{subject:'listening',examId:'smoke-l',examTitle:'Smoke Listening',environment:'native',mode:'strict'}})
      await wait(160)
      const barL=await examCmd({action:'INSPECT'})
      if(!barL.title.includes('L1'))throw Error('v1 listening bar failed: '+JSON.stringify(barL))
      window.__ieltsExamCommand({type:'START',payload:{subject:'writing',examId:'smoke-w',examTitle:'Smoke Writing',environment:'native',mode:'strict'}})
      await wait(160)
      const barW=await examCmd({action:'INSPECT'})
      if(!barW.title.includes('T1'))throw Error('v1 writing bar failed: '+JSON.stringify(barW))
      window.__ieltsExamCommand({type:'RESET'})
      await wait(120)

      // 2. Open /ielts/cambridge (legacy entry moved off /ielts/exam, now FullExamHome) -> verify honest 0/16 Cambridge count
      location.hash='/ielts/cambridge'
      await until(()=>document.body.innerText.includes('独立模考与智能复盘中心')&&document.body.innerText.includes('0/16'),'v1 exam center')
      const launchR=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('单科阅读'))
      if(!launchR)throw Error('v1 missing sample reading launcher')
      launchR.click()
      await until(()=>document.querySelector('.cbt-workspace')&&!document.querySelector('#lab-nav'),'v1 cbt distraction-free')
      await examCmd({action:'SELECT_SECTION',section:1})
      await wait(160)
      const cbtInspect=await examCmd({action:'INSPECT'})
      if(cbtInspect.currentSection!==1||!cbtInspect.title.includes('R2'))throw Error('v1 cbt menu section sync: '+JSON.stringify(cbtInspect))
      const submitBtn=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='交卷')
      submitBtn.click()
      await until(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='确认交卷'),'v1 submit confirm dialog')
      ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='确认交卷').click()
      await until(()=>document.body.innerText.includes('复制完整 AI 复盘'),'v1 review hub rendered')
      ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='复制完整 AI 复盘').click()
      await until(()=>document.body.innerText.includes('已复制'),'v1 ai prompt copied')
      const savedRecords=JSON.parse(localStorage.getItem('irl-exam-records-v1')||'[]')
      if(!savedRecords.length||savedRecords[0].tier!=='sample')throw Error('v1 snapshot missing')

      // 3. Open /ielts/curated -> synthetic Jiufen paste cleaning & honest 0/20 gap report
      location.hash='/ielts/curated'
      await until(()=>document.body.innerText.includes('导入的个人练习记录仅存于本机浏览器存储'),'v1 curated page')
      const pasteBox=document.querySelector('textarea')
      setVal(pasteBox,'P1 Urban Farming V1 城市农业 平均正确率 68%\nP1 Urban Farming V2 城市农业 平均正确率 --')
      const parseBtn=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('清洗并预览'))
      if(!parseBtn)throw Error('v1 missing parse button')
      parseBtn.click()
      await until(()=>document.body.innerText.includes('Urban Farming')&&document.body.innerText.includes('V1')&&document.body.innerText.includes('V2'),'v1 parsed jiufen rows')
      const builderTab=[...document.querySelectorAll('[role="tab"]')].find(b=>b.textContent.includes('20 套精选组卷'))
      if(!builderTab)throw Error('v1 missing builder tab')
      builderTab.click()
      await until(()=>document.body.innerText.includes('0/20'),'v1 honest 0/20 gap')
      return 'v1-exam-live OK away-menu(R/L/W+pause+section+mark+float) · C14-T1 CBT→ReviewHub→AICopy · snapshot · curated 0/20 OK'
    }
    if(\#(CommandLine.arguments.contains("--learning-live") ? "true" : "false")){
      await until(()=>document.querySelector('.day-start'),'home')
      const setValue=(el,value)=>{
        const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value)
        el.dispatchEvent(new Event('input',{bubbles:true}))
      }
      location.hash='/ielts/vocab?tab=reading'
      await until(()=>document.body.innerText.includes('共 7452 词'),'reading bank')
      setValue(document.querySelector('[aria-label="搜索阅读词库"]'),'abandon')
      await until(()=>[...document.querySelectorAll('h3')].some(h=>h.textContent==='abandon'),'reading search')
      const card=[...document.querySelectorAll('article')].find(a=>a.querySelector('h3')?.textContent==='abandon')
      if(!card)throw Error('reading card')
      ;[...card.querySelectorAll('button')].find(b=>b.textContent.trim()==='模糊').click()
      await until(()=>JSON.parse(localStorage.getItem('irl-ielts-vocabulary')||'{}').reading?.autoQueued?.includes('abandon'),'reading mark')
      ;[...document.querySelectorAll('[role="tab"]')].find(b=>b.textContent.trim()==='能力档案').click()
      await until(()=>document.body.innerText.includes('单词能力矩阵')&&document.body.innerText.includes('下一步练什么'),'ability profile')
      if(!document.body.innerText.includes('阅读词待巩固'))throw Error('profile recommendation')
      location.hash='/ielts/writing?mode=sentences'
      await until(()=>[...document.querySelectorAll('[role="tab"]')].some(b=>b.textContent.trim()==='语法训练'),'sentence lab')
      await until(()=>document.body.innerText.includes('By the time the survey was published'),'grammar item')
      ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='collected').click()
      await wait(150)
      ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='提交答案').click()
      await until(()=>document.body.innerText.includes('回答错误')&&JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')||'{}').weak?.['grammar:tense-01'],'grammar feedback')
      ;[...document.querySelectorAll('[role="tab"]')].find(b=>b.textContent.trim()==='写作句子').click()
      await until(()=>document.querySelector('[aria-label="写作句子题型"]'),'writing tab')
      const typeSel=document.querySelector('[aria-label="写作句子题型"]')
      typeSel.value='translate'
      typeSel.dispatchEvent(new Event('change',{bubbles:true}))
      await until(()=>document.querySelector('[aria-label="我的句子"]'),'translate item')
      setValue(document.querySelector('[aria-label="我的句子"]'),'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.')
      ;[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='提交并看反馈').click()
      await until(()=>document.body.innerText.includes('四层写作评价')&&document.body.innerText.includes('规则要点命中 100%'),'writing feedback')
      return 'learning OK reading 7452 · mark→review · profile · grammar retest · writing 100%'
    }
    if(\#(CommandLine.arguments.contains("--voice-live") ? "true" : "false")){
      await until(()=>document.querySelector('.day-start'),'home')
      const bank=window.webkit.messageHandlers.bank
      const clips=[]
      for(const region of ['US','GB','AU']){
        const data=await bank.postMessage({op:'wordClip',word:'ball',region})
        if(!data||clips.includes(data))throw Error('missing or duplicate '+region)
        clips.push(data)
        const audio=new Audio('data:audio/mpeg;base64,'+data)
        await new Promise((resolve,reject)=>{
          audio.onended=resolve
          audio.onerror=()=>reject(Error(region))
          audio.play().catch(reject)
        })
      }
      if(await bank.postMessage({op:'wordClip',word:'ball',region:'../'}))throw Error('region')
      const bankInfo=JSON.parse(await bank.postMessage({op:'wordBank'}))
      if(!bankInfo.ready||bankInfo.words<2600||bankInfo.clips!==bankInfo.words*3)throw Error('wordBank '+JSON.stringify(bankInfo))
      if(!await bank.postMessage({op:'wordClip',word:'sustainable',region:'GB'}))throw Error('reading clip')
      localStorage.setItem('irl-dictation-rhythm-v1',JSON.stringify({delay:0,replay:'wrong',meanings:true}))
      location.hash='/ielts/dictation'
      await until(()=>document.querySelector('.ws-shelf')&&document.querySelector('[aria-label="搜索"]'),'access')
      await wait(250)
      const sel=document.querySelector('[aria-label="听写口音"]')
      sel.value='random'
      sel.dispatchEvent(new Event('change',{bubbles:true}))
      await wait(180)
      const accentChoice=sel.value
      const search=document.querySelector('[aria-label="搜索"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'ball')
      search.dispatchEvent(new Event('input',{bubbles:true}))
      await wait(200)
      await until(()=>document.querySelectorAll('.ws-row').length>=2,'import')
      const Native=window.Audio, heard=[]
      const running=()=>document.querySelector('.dlab-clock[data-running="true"]')
      let early=false, ends=0
      window.Audio=function(url){
        const a=new Native(url)
        a.addEventListener('playing',()=>{if(!heard.length&&running())early=true;heard.push(url)})
        a.addEventListener('ended',()=>ends++)
        return a
      }
      document.querySelector('[aria-label="开始训练"]').click()
      await until(()=>ends&&running(),'offline countdown')
      if(early||accentChoice!=='random')throw Error('early or mode')
      const input=()=>document.querySelector('[aria-label="听写答案"]')
      const key=(type,key)=>input().dispatchEvent(new KeyboardEvent(type,{key,bubbles:true,cancelable:true}))
      key('keydown','Shift')
      key('keyup','Shift')
      await until(()=>ends>=2,'repeat')
      if(heard[0]!==heard[1])throw Error('changed voice')
      key('keydown','Tab')
      await until(()=>heard.length>=3,'skip')
      return 'voices OK US GB AU random replay clock skip · wordBank '+bankInfo.words+'/'+bankInfo.clips
    }
    if(\#(CommandLine.arguments.contains("--sync-live") ? "true" : "false")){
      await until(()=>document.querySelector('.day-start'),'home')
      const words=await api({op:'personalWords'})
      if(!words.length)throw Error('empty')
      localStorage.setItem('irl-speed-dictation-v1',JSON.stringify({rows:[{word:'sample',value:'smple',correct:false,at:1}],runs:[{at:1,count:1,mode:'practice'}]}))
      localStorage.setItem('irl-dictation-rhythm-v1',JSON.stringify({delay:0,replay:'wrong',meanings:true}))
      const wordOf=row=>String(typeof row==='string'?row:(row?.say??row?.word??row?.id??'')).trim()
      const personalSet=new Set(words.map(wordOf).map(w=>w.toLowerCase()).filter(Boolean))
      const expectedPersonal=personalSet.size
      const expectedLegacy=expectedPersonal+(personalSet.has('sample')?0:1)
      location.hash='/ielts/dictation'
      await until(()=>document.querySelector('.ws-shelf')&&document.querySelector('[aria-label="来源"]'),'access')
      await wait(250)
      const sourceSel=()=>document.querySelector('[aria-label="来源"]')
      const setSource=value=>{const el=sourceSel(); el.value=value; el.dispatchEvent(new Event('change',{bubbles:true}))}
      const meta=()=>document.querySelector('.ws-meta')?.innerText||''
      const shownCount=()=>{const m=meta().match(/当前\s*(\d+)\s*个结果/); return m?Number(m[1]):-1}
      const rows=()=>[...document.querySelectorAll('.ws-row')]
      await until(()=>shownCount()>=0,'shelf meta')
      setSource('personal')
      await until(()=>shownCount()===expectedPersonal&&rows().length===Math.min(20,expectedPersonal),'personal count '+meta())
      const personalCount=shownCount()
      setSource('legacy')
      await until(()=>shownCount()===expectedLegacy&&rows().length===Math.min(20,expectedLegacy),'legacy count '+meta())
      const legacyCount=shownCount()
      const search=document.querySelector('[aria-label="搜索"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'sample')
      search.dispatchEvent(new Event('input',{bubbles:true}))
      await until(()=>rows().some(r=>r.querySelector('.ws-word')?.textContent==='sample'),'legacy sample row')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'')
      search.dispatchEvent(new Event('input',{bubbles:true}))
      setSource('all')
      await until(()=>shownCount()===expectedLegacy&&rows().length===Math.min(20,expectedLegacy),'all count '+meta())
      const allCount=shownCount()
      setSource('personal')
      await until(()=>shownCount()===personalCount&&rows().length===Math.min(20,personalCount),'personal reset')
      rows()[0].querySelector('.ws-check').click()
      await until(()=>document.querySelector('.ws-selected-note')?.textContent.includes('已选 1 词'),'select personal word')
      document.querySelector('[aria-label="开始训练"]').click()
      await until(()=>document.querySelector('.dlab-clock[data-running="true"]'),'review clock')
      return [words.length,'全部('+allCount+')','个人词表('+personalCount+')','经典记录('+legacyCount+')','training started'].join(' ')
    }
    if(\#(CommandLine.arguments.contains("--lab-live") ? "true" : "false")){
      await until(()=>document.querySelector('.day-start'),'home')
      const synth=window.speechSynthesis, speak=synth.speak.bind(synth)
      const input=()=>document.querySelector('[aria-label="听写答案"]')
      const running=()=>document.querySelector('.dlab-clock[data-running="true"]')
      let start=0,end=0,early=false,voice=''
      synth.speak=u=>{
        voice=u.voice?.name
        u.addEventListener('start',()=>{start++; if(start===1)early=!!running()})
        u.addEventListener('end',()=>end++)
        speak(u)
      }
      localStorage.setItem('irl-dictation-rhythm-v1',JSON.stringify({delay:0,replay:'wrong',meanings:true}))
      location.hash='/ielts/dictation'
      await until(()=>document.querySelector('.ws-shelf')&&document.querySelectorAll('.ws-check').length>=2,'shelf rows')
      await wait(250)
      await until(()=>document.querySelectorAll('.ws-check').length>=2,'shelf rows ready')
      for(let i=0;i<2;i++)document.querySelectorAll('.ws-check')[i].click()
      await until(()=>document.querySelector('.ws-selected-note')?.textContent.includes('已选 2 词'),'select two')
      document.querySelector('[aria-label="开始训练"]').click()
      for(let i=0;i<18;i++){
        if(input()&&start&&end&&running())break
        document.title=JSON.stringify([!!input(),start,end,voice,document.querySelector('.dlab-clock')?.textContent,synth.getVoices().length,document.querySelector('.dlab')?.innerText.slice(-90)])
        await wait(400)
      }
      if(!input()||!start||!end||!running())throw Error('voice or clock '+document.title)
      const clock=running().textContent
      await wait(400)
      if(early||running()?.textContent===clock)throw Error('invalid countdown')
      input().dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}))
      await until(()=>find('先练到这里')&&start>=2,'skip')
      find('先练到这里').click()
      await until(()=>document.querySelector('.settle'),'settlement')
      const go=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('强化错词'))
      if(!go)throw Error('no review')
      go.click()
      const fw=()=>document.querySelector('[aria-label="跟写输入"]')
      await until(()=>fw()&&document.activeElement===fw(),'focus')
      const word=document.querySelector('.fw-word').textContent.trim()
      for(let n=0;n<3;n++){
        const el=fw()
        for(let i=1;i<=word.length;i++){
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,word.slice(0,i))
        el.dispatchEvent(new Event('input',{bubbles:true}))
        await wait(35)
        }
        await wait(165)
        if(n<2 && (fw().value||document.activeElement!==fw()))throw Error('auto-clear')
      }
      await until(()=>document.body.innerText.includes('已跟写'),'finish three')
      return [voice,start,end,'clock, skip, settlement, focus, three repetitions OK'].join(' ')
    }
    await until(()=>document.querySelector('.day-start'),'today')
    if(!document.querySelector('.day-heading')?.textContent.includes('今日训练'))throw Error('today missing')
    document.querySelector('.day-start').click()
    await until(()=>find('置顶小窗 · 跟随全屏')&&find('打开九分学长 ↗'),'companion home')
    if(!document.querySelector('h1')?.textContent.includes('伴随模式'))throw Error('home')
    const tested=[]
    if(\#(CommandLine.arguments.contains("--dictation-only") ? "true" : "false")){
      const bar=document.querySelector('.companion-timer')
      const card=bar.closest('.qb-card')
      const spacer=document.createElement('div')
      spacer.style.height='130vh'
      card.append(spacer)
      const initialTop=bar.getBoundingClientRect().top
      let scroll=card.parentElement
      while(scroll!==document.documentElement&&!(scroll.scrollHeight>scroll.clientHeight&&/auto|scroll/.test(getComputedStyle(scroll).overflowY)))scroll=scroll.parentElement
      const toolbar=document.querySelector('.lab-toolbar')
      const adjust=label=>document.querySelector('[aria-label="'+label+'"]').click()
      for(const zoom of [100,80,150]){
        adjust('还原缩放')
        await until(()=>find('100%'),'reset scale')
        for(let i=0;i<Math.abs(zoom-100)/10;i++){
          adjust(zoom>100?'放大':'缩小')
          await wait(40)
        }
        await until(()=>find(zoom+'%'),'toolbar zoom')
        scroll.scrollTop=initialTop+450
        await wait(150)
        const rect=toolbar.getBoundingClientRect()
        const top=bar.getBoundingClientRect().top
        const sidebar=document.querySelector('.rail-content').getBoundingClientRect()
        if(Math.abs(rect.top)>1||rect.height>41||Math.abs(top-rect.bottom)>2||sidebar.top<rect.bottom-1||scroll.scrollTop<100)
          throw Error('toolbar scroll '+[zoom,rect.top,rect.height,top,sidebar.top,scroll.scrollTop])
      }
      adjust('还原缩放')
      scroll.scrollTop=0
      spacer.remove()
      location.hash='/ielts/dictation'
      const launch=()=>document.querySelector('.studio .launch')
      await until(()=>launch()&&!launch().disabled&&find('1 遍'),'dictation setup')
      find('1 遍').click()
      await until(()=>find('1 遍').getAttribute('aria-pressed')==='true','one play')
      const synth=window.speechSynthesis,speak=synth.speak.bind(synth)
      let starts=0,ends=0,voice
      synth.speak=u=>{
        voice=u.voice?.name
        u.volume=0
        u.addEventListener('start',()=>starts++)
        u.addEventListener('end',()=>ends++)
        speak(u)
      }
      launch().click()
      const field=()=>document.querySelector('[aria-label="即时拼写答案"]')
      const clock=()=>Number(document.querySelector('.play-clock span')?.textContent)
      await until(()=>field()&&starts===1,'native speech')
      const first=clock()
      find('专注').click()
      await until(()=>!document.querySelector('.completed-words'),'focus layout')
      find('列表').click()
      await until(()=>document.querySelector('.completed-words'),'list layout')
      if(starts!==1||document.activeElement!==field())throw Error('layout interrupted drill')
      await until(()=>ends===1&&clock()<first,'clock after audio')
      const key=(key,type='keydown')=>field().dispatchEvent(new KeyboardEvent(type,{key,bubbles:true,cancelable:true}))
      key('Shift');key('Shift','keyup')
      await until(()=>starts===2,'Shift replay')
      const before=document.querySelector('.focus-drill header b').textContent
      const handled=!key('Tab')
      const expected='2 / '+(Number(before.split('/')[1])+1)
      for(let i=0;i<10&&starts<3;i++)await wait(250)
      const after=document.querySelector('.focus-drill header b')?.textContent
      if(!handled||starts!==3||after!==expected)throw Error(['Tab',handled,starts,ends,before,after,expected,document.querySelector('.studio [role="alert"]')?.textContent].join('|'))
      const history=document.querySelector('.completed-words ol')
      if(!history||history.children.length!==1||!history.innerText.includes('跳过')||!history.innerText.includes('暂隐')||history.clientHeight<100)throw Error('completed list')
      if(document.querySelector('.drill-split').scrollWidth>document.querySelector('.drill-split').clientWidth+2)throw Error('drill overflow')
      find('结束本轮').click()
      await until(()=>launch(),'stop')
      return voice+' native speech, clock, Shift, Tab, retry, history, toolbar and sticky timer at 80/100/150% OK'
    }
    async function verifyReview(){
      location.hash='/ielts/methods'
      await until(()=>document.querySelector('.method-import'),'method entry')
      document.querySelector('.method-import').open=true
      await until(()=>find('复制阅读方法提示词'),'method prompt')
      for(const [module,label] of [['reading','阅读'],['listening','听力']]){
        find('复制'+label+'方法提示词').click()
        await until(()=>document.body.innerText.includes('已复制'+label+'方法提示词'),'method clipboard')
        const box=document.querySelector('[aria-label="粘贴方法 JSON"]')
        const sample={module,title:label+'测试方法',summary:'先看关系',steps:[{title:'核对',points:['找动作']}],principles:['看范围'],fixes:[],metrics:[{label:'回查',hint:'每次回查'}]}
        const fill=()=>{
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,JSON.stringify(sample))
          box.dispatchEvent(new Event('input',{bubbles:true}))
        }
        fill()
        await until(()=>find('添加到方法库'),'method preview')
        find('添加到方法库').click()
        await until(()=>document.body.innerText.includes('已添加「'+sample.title+'」'),'method persistence')
        fill()
        await until(()=>find('添加到方法库'),'repeat method')
        find('添加到方法库').click()
        await until(()=>document.body.innerText.includes('已有同名方法'),'duplicate')
      }
      for(const [route,subject] of [['reading','阅读'],['listening','听力']]){
        location.hash='/ielts/'+route
        await until(()=>find('复制 AI 复盘提示词')&&document.querySelector('h1')?.textContent===subject+'复盘','review entry')
        find('复制 AI 复盘提示词').click()
        await until(()=>document.querySelector('.bulk-review')?.innerText.includes('已复制'),'prompt copy')
        const md='# '+subject+'复盘｜Fixture\n## Q2\n- 问题：拼写\n- 我的答案：orchard tree\n- 正确答案：orchard trees\n- 具体原因：漏写词尾\n- 错词：orchard trees｜orchard tree｜果树'
        const area=document.querySelector('[aria-label="粘贴 AI 复盘 Markdown"]')
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area,md)
        area.dispatchEvent(new Event('input',{bubbles:true}))
        await until(()=>find('确认入库 · 1 条'),'review preview')
        find('确认入库 · 1 条').click()
        await until(()=>document.querySelector('.bulk-review')?.innerText.includes('已保存 1 条'),'review saved')
      }
      location.hash='/ielts/mistakes'
      await until(()=>document.body.innerText.includes('orchard trees'),'mistakes list')
      localStorage.setItem('irl-dictation-rhythm-v1',JSON.stringify({delay:0,replay:'wrong',meanings:true}))
      location.hash='/ielts/dictation'
      await until(()=>find('练法 / 单项'),'dictation route')
      find('练法 / 单项').click()
      await until(()=>find('练法 / 单项').getAttribute('aria-expanded')==='true','dictation menu')
      await until(()=>find('快速连续听写'),'speed entry')
      find('快速连续听写').click()
      await until(()=>document.querySelector('.studio')&&find('AI 复盘词汇 · 1'),'deduplicated terms')
      const synth=window.speechSynthesis
      const speak=synth.speak.bind(synth)
      synth.speak=u=>{
        u.volume=0
        u.onstart=()=>tested.push(u.voice.lang+' '+u.voice.name)
        speak(u)
      }
      try{
        for(const [label,region] of [['英音','gb'],['澳音','au'],['印度英语','in'],['美音','us']]){
          await until(()=>find(label)&&!find(label).disabled,label+' availability')
          find(label).click()
          await until(()=>find(label).getAttribute('aria-pressed')==='true'&&find('试听口音')&&!find('试听口音').disabled,'select '+label)
          const n=tested.length
          find('试听口音').click()
          await until(()=>tested.length>n,'start '+label)
          if(!tested[n].toLowerCase().replace('_','-').startsWith('en-'+region))throw Error('wrong accent '+tested[n])
        }
        find('英式省音 · 6 词').click()
        await until(()=>find('退出英式省音'),'reduction entry')
        const panel=document.querySelector('.studio .book-block details')
        panel.open=true
        const n=tested.length
        panel.querySelector('button').click()
        await until(()=>tested.length>n,'short dictionary')
        if(!tested[n].includes('Daniel'))throw Error('short voice')
        find('退出英式省音').click()
        const soundTab=()=>[...document.querySelectorAll('.studio button')].find(b=>b.textContent.trim()==='发音专项')
        await until(()=>soundTab(),'sound tab')
        soundTab().click()
        await until(()=>document.querySelectorAll('.sound-topics button').length===10,'topics')
        const list=document.querySelectorAll('.sound-topics button')
        for(const [i,count] of [15,21,16,12,7,20,11,4,11,38].entries()){
          list[i].click()
          await until(()=>list[i].getAttribute('aria-pressed')==='true'&&document.querySelectorAll('.sounds tbody tr').length===count,'sound topic '+i)
        }
        find('遮住拼写').click()
        await until(()=>find('查看拼写'),'hide spelling')
        find('查看拼写').click()
        await until(()=>document.querySelector('.sounds strong')?.textContent==='battery','reveal')
        list[6].click()
        await until(()=>find('去限时听写 · 11 词')&&document.querySelector('.sounds').innerText.includes('ˈtʃuːzdeɪ'),'Tuesday')
        find('去限时听写 · 11 词').click()
        await until(()=>document.querySelector('[aria-label="训练词库"]')?.value.includes('/j/'),'sound deck')
      }finally{synth.cancel();synth.speak=speak}

    }
    if(\#(CommandLine.arguments.contains("--review-only") ? "true" : "false")){
      await verifyReview()
      return tested.join(', ')+' 10 topics 155 entries, hide and drill, Method import + duplicate protection, reading and listening review prompts, import, archive and dictation OK'
    }
    const historyData=await api({op:'jiufenHistory'})
    document.querySelector('.companion a[href*="jiufen"]').click()
    await until(()=>document.body.innerText.includes('听阅历史与错题'),'history route')
    if(historyData){
      await until(()=>document.body.innerText.includes('已读取 '+historyData.rows.length+' 篇成绩'),'history count')
      if(!historyData.rows.every(r=>document.body.innerText.includes(r[3])))throw Error('missing record')
      const jumps=document.querySelectorAll('.jiufen-jump')
      if(jumps.length!==historyData.rows.length)throw Error('missing jump')
      if(historyData.rows.length && \#(CommandLine.arguments.contains("--check-jump") ? "true" : "false")){
        const target=\#(CommandLine.arguments.contains("--check-repeat") ? 3 : 0)
        jumps[target].click()
        await until(()=>document.querySelector('[role=status]')&&!jumps[0].disabled,'jump')
        return document.querySelector('[role=status]').textContent
      }
      const test=historyData.rows.find(r=>r[5]?.length)
      if(test&&!document.body.innerText.includes('Q'+test[5][0]))throw Error('missing wrong question')
    }else await until(()=>document.body.innerText.includes('本机暂无九分记录'),'empty history')
    document.querySelector('.qb header a').click()
    await until(()=>find('置顶小窗 · 跟随全屏'),'history return')
    const list=await api({op:'list'})
    if(list.items.some(m=>m.kind==='squad'))throw Error('wiki')
    const checkCopy=async (title,label='P2',active=0)=>{
      const button=()=>document.querySelector('[aria-label="复制'+label+'题名"]')
      if(!button()?.disabled)throw Error('empty title')
      const field=button().previousElementSibling
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,title)
      field.dispatchEvent(new Event('input',{bubbles:true}))
      await until(()=>!button().disabled,'title input')
      button().click()
      await until(()=>button().textContent==='已复制','pasteboard')
      if(!document.querySelector('[data-timer="'+active+'"][aria-pressed=true]'))throw Error('copy switched timer')
    }
    const analysis=document.querySelector('[aria-label="复盘分析"]')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(analysis,'Review fixture')
    analysis.dispatchEvent(new Event('input',{bubbles:true}))
    await until(()=>localStorage.getItem('pair.subjects.v1')?.includes('Review fixture'),'autosave')
    const saved=await api({op:'checkpoint',key:'pair.subjects.v1'})
    if(saved.reading.analysis!=='Review fixture')throw Error('review disk')
    const prompt=find('复制给 AI')
    prompt.click()
    await until(()=>prompt.textContent==='已复制','AI copy')

    await checkCopy('Seeing In The Sea V2 海中视觉（版本二）')
    find('置顶小窗 · 跟随全屏').click()
    await until(()=>find('还原窗口'),'pin')
    const bar=command=>window.webkit.messageHandlers.bank.postMessage({op:'testBar',command})
    find('听力伴随').click()
    await until(()=>document.querySelector('[data-timer="3"]'),'four listening parts')
    await wait(180)
    if(!(await bar(-1)).includes('L1 30:00'))throw Error('listening menu')
    await checkCopy('Horseback Trip')
    if(!find('暂停'))throw Error('copy paused timer')
    await wait(250)
    await bar(3)
    await until(()=>document.querySelector('[data-timer="3"][aria-pressed=true]'),'listening switch')
    find('作文伴随').click()
    await until(()=>document.querySelector('[aria-label="作文草稿"]'),'writing draft')
    await wait(180)
    if(!(await bar(1)).includes('T1 60:00'))throw Error('writing menu')
    await until(()=>document.body.innerText.includes('Task 2 · 0 / 250'),'writing switch')
    await checkCopy('City life','Task 2',1)
    const essay=document.querySelector('[aria-label="作文草稿"]')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(essay,'First line.\nSecond line.')
    essay.dispatchEvent(new Event('input',{bubbles:true}))
    await until(()=>!find('复制题目和正文')?.disabled && document.body.innerText.includes('4 / 250'),'essay ready')
    for(const label of ['复制正文','复制题目和正文']){
      const button=find(label)
      button.click()
      await until(()=>button.textContent==='已复制',label)
    }
    find('听力伴随').click()
    await until(()=>find('开始计时')&&document.querySelector('[data-timer="3"][aria-pressed=true]'),'listening restore')
    find('阅读伴随').click()
    await wait(250)
    if(!(await bar(-1)).includes('R1 60:00'))throw Error('menu initial')
    await until(()=>find('暂停'),'timer')
    await wait(1300)
    if(!(await bar(1)).includes('59:'))throw Error('menu countdown')
    await until(()=>document.querySelector('.companion button[data-timer][aria-pressed=true]')?.textContent.startsWith('P2'),'switch')
    await bar(-1)
    await until(()=>find('开始计时'),'paused')
    find('结束练习').click()
    await until(()=>document.body.innerText.includes('已结束'),'finished')
    find('还原窗口').click()
    await until(()=>find('置顶小窗 · 跟随全屏'),'unpin')
    document.querySelector('.companion a').click()
    await until(()=>find('听力 40 题'),'bank')
    find('听力 40 题').click()
    await until(()=>document.querySelectorAll('fieldset').length===40,'official')
    const mediaTest=document.querySelector('audio')
    await mediaTest.play();await until(()=>mediaTest.currentTime>0.1,'mp3');mediaTest.pause()
    const testId=(await api({op:'list'})).history[0].id
    const submitted=await api({op:'submit',id:testId,revision:0,answers:{q1:'People',q25:'C',q26:'B'}})
    if(submitted.parts[0].correct!==3)throw Error('pair')
    find('返回题库').click()
    await until(()=>find('查看复盘'),'history')
    find('查看复盘').click()
    await until(()=>find('逐题回顾'),'result')
    find('逐题回顾').click()
    await until(()=>document.querySelectorAll('.review-panel nav button').length===40,'review')
    document.querySelectorAll('.review-panel nav button')[9].click()
    await until(()=>document.querySelector('.review-panel audio').currentTime>500,'seek')
    find('返回成绩').click()
    await until(()=>find('返回题库'),'back')
    find('返回题库').click()
    await until(()=>find('听力匹配'),'library2')
    find('听力匹配').click()
    await wait(180)
    find('随机练一篇').click()
    await until(()=>document.querySelector('audio'),'audio')
    const media=document.querySelector('audio')
    await media.play()
    await until(()=>media.currentTime>0.1,'play')
    media.pause()
    const session=await api({op:'get',id:(await api({op:'list'})).history[0].id})
    if(/"lines"|"key"|"explanation"|"cues"/.test(JSON.stringify(session)))throw Error('leak')
    const drag=new DataTransfer()
    document.querySelector('[data-chip="A"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:drag}))
    document.querySelector('[data-slot]').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:drag}))
    await until(()=>document.querySelector('[data-slot]').textContent.includes('Gallery'),'drop')
    document.querySelector('[aria-label="清除 1"]').click()
    await wait(90)
    const divider=document.querySelector('.qb-divider')
    divider.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))
    await until(()=>divider.getAttribute('aria-valuenow')==='53','divider')
    for(const [i,k] of ['B','C','A','E'].entries()){
      document.querySelector('[data-chip="'+k+'"]').click()
      await wait(80)
      document.querySelectorAll('[data-slot]')[i].click()
      await wait(120)
    }
    await until(()=>document.body.innerText.includes('已答 4 / 4'),'matching')
    find('交卷').click()
    await until(()=>document.body.innerText.includes('答对 3 / 4'),'grading')
    find('回放答案句').click()
    await until(()=>media.currentTime>14,'cue')
    media.pause()
    find('同步到复盘与错题库').click()
    await until(()=>document.body.innerText.includes('进入今日复习'),'review')
    for(const kind of ['partR','partL']){
      const ids=list.items.filter(m=>m.kind===kind).map(m=>m.id)
      const read=await api({op:'start',kind,ids})
      if(read.parts.length!==(kind==='partR'?3:4)||read.parts.flatMap(p=>p.questions).length!==40)throw Error('split')
      if(/"lines"|"key"|"explanation"|"cues"/.test(JSON.stringify(read)))throw Error('leak split')
      const grade=await api({op:'submit',id:read.id,revision:0,answers:{}})
      if(!grade.parts.every(p=>p.questions.every(q=>q.line==null||(p.lines||p.passage.split('\n'))[q.line])))throw Error('line')
    }
    localStorage.setItem('irl-dictation-rhythm-v1',JSON.stringify({delay:0,replay:'wrong',meanings:true}))
    location.hash='/ielts/dictation'
    await until(()=>find('练法 / 单项'),'dictation route')
    find('练法 / 单项').click()
    await until(()=>find('练法 / 单项').getAttribute('aria-expanded')==='true','dictation menu')
    await until(()=>find('快速连续听写'),'speed entry')
    find('快速连续听写').click()
    await until(()=>document.querySelector('.studio')&&find('连续')&&find('学习'),'dictation route')
    const side=document.querySelector('#lab-nav')
    if(innerWidth>=960){
      const sideWidth=()=>Math.round(side.getBoundingClientRect().width)
      const finishSideAnim=()=>{try{side.getAnimations().forEach(a=>a.finish())}catch{}}
      await until(()=>sideWidth()===144,'sidebar default')
      document.querySelector('.rail-toggle').click()
      await until(()=>side.getAttribute('data-small')==='true','sidebar toggle state')
      if(document.hidden||sideWidth()!==56)finishSideAnim()
      await until(()=>sideWidth()===56,'sidebar compact')
      document.querySelector('.rail-grip').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))
      await until(()=>side.getAttribute('data-small')==='false','sidebar restore state')
      if(document.hidden||sideWidth()!==144)finishSideAnim()
      await until(()=>sideWidth()===144,'restore sidebar')
    }
    const randomButton=()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('随机开始'))
    await until(()=>window.speechSynthesis?.getVoices().some(v=>v.localService&&/^en/i.test(v.lang)),'local voice')
    const originalSpeak=window.speechSynthesis.speak.bind(window.speechSynthesis)
    let starts=0, spoken=0, actualVoice="",wordStarted=false
    window.speechSynthesis.speak=u=>{
      actualVoice=u.voice?.name;u.volume=0;spoken++
      u.addEventListener('start',()=>{wordStarted=true;starts++})
      originalSpeak(u)
    }
    const NativeAudio=window.Audio
    window.Audio=function(url){
      const a=new NativeAudio(url)
      let counted=false
      const count=()=>{if(counted)return;counted=true;wordStarted=true;starts++;spoken++}
      a.addEventListener('playing',count)
      const origPlay=a.play.bind(a)
      a.play=()=>{const p=origPlay();if(p&&p.then)p.then(()=>setTimeout(count,0)).catch(()=>{});return p}
      return a
    }
    const deck=()=>document.querySelector('[aria-label="训练词库"]')
    const selectDeck=name=>{
      deck().value=name
      deck().dispatchEvent(new Event('change',{bubbles:true}))
    }
    if(\#(CommandLine.arguments.contains("--check-words") ? "true" : "false")){
      const imported=await api({op:'personalWords'})
      await until(()=>deck()?.value==='错题本'&&document.querySelectorAll('.letter-grid button').length===25,'personal deck')
      if(!deck().textContent.includes('错题本 · '+imported.filter(w=>w.passed===false||w.errors>0).length))throw Error('personal errors')
      const press=label=>document.querySelector('[aria-label="'+label+'"]').click()
      press('放大')
      await until(()=>find('110%'),'zoom')
      press('还原缩放')
      document.querySelector('.letter-grid button').click()
      await until(()=>document.querySelector('[aria-label="错题首字母"]').value,'letter')
      find('单词表').click()
      await until(()=>document.querySelector('.speaker'),'word table')
      document.querySelector('.speaker').click()
      await until(()=>wordStarted,'preview speech')
      document.querySelector('.star').click()
      await until(()=>document.querySelector('.star[aria-pressed=true]'),'favorite')
      const status=document.querySelector('[aria-label="状态"]')
      status.value='只看收藏'
      status.dispatchEvent(new Event('change',{bubbles:true}))
      await until(()=>document.querySelectorAll('.speaker').length===1,'favorites filter')
      find('听写筛选结果 →').click()
      await until(()=>deck()?.value==='筛选词表','filter to drill')
      if(!deck().textContent.includes('筛选词表 · 1'))throw Error('filter count')
      selectDeck('电话例题')
      await until(()=>find('连读'),'number options')
      find('连读').click()
      selectDeck('跨册重复')
      await until(()=>randomButton(),'random deck')
    }
    if(\#(CommandLine.arguments.contains("--check-words") ? "true" : "false")){
      find('3 遍').click()
      await until(()=>find('3 遍')?.getAttribute('aria-pressed')==='true','select repeats')
      starts=0
      randomButton().click()
      await until(()=>starts===3,'three audio starts')
      const answer=document.querySelector('[aria-label="即时拼写答案"]')
      const clock=document.querySelector('.play-clock span').textContent
      document.querySelector('[aria-label="重听本词"]').click()
      await until(()=>starts===4,'manual replay')
      if(answer!==document.activeElement||Number(document.querySelector('.play-clock span').textContent)>Number(clock))throw Error('replay focus or clock')
      find('结束本轮').click()
      await until(()=>randomButton(),'exit practice')
    }
    spoken=0
    find('连续').click()
    await wait(100)
    randomButton().click()
    await until(()=>document.querySelector('[aria-label="即时拼写答案"]'),'speech start')
    await until(()=>document.body.innerText.includes('下一词已播'),'overlap')
    if(spoken!==2)throw Error('unexpected replay')
    find('提交 · Enter').click()
    await until(()=>document.body.innerText.includes('2 / 20'),'second answer')
    find('结束本轮').click()
    await until(()=>deck()?.querySelector('option[value="复习队列"]')?.textContent==='复习队列 · 1','queue')
    if(\#(CommandLine.arguments.contains("--check-samantha") ? "true" : "false")&&!/^Samantha/i.test(actualVoice))throw Error('Unexpected voice '+actualVoice)
    await verifyReview()
    return actualVoice+' bulk reading/listening, terms, local speech, overlap, queue, History '+(historyData?.rows.length||0)+' records, review disk + AI copy, title + essay copy (main + pinned), Menu countdown, switch, pause, companion startup, pin, timer, switch, finish, MP3, grading, review, 3 reading + 4 listening parts OK'
    """#

    // Dedicated silent companion QA (--smoke-test --companion-qa only): real
    // clicks in the existing isolated non-persistent WK smoke. It drives the
    // native bridge groups load through the UI, checks only counts/booleans
    // at runtime, and never echoes plan titles or user data.
    static let companionQAScript = #"""
    const wait=ms=>new Promise(r=>setTimeout(r,ms))
    const until=async (fn,msg)=>{document.title=msg;for(let i=0;i<250;i++){try{const v=fn();if(v)return v}catch{}await wait(80)}throw Error(msg)}
    const btn=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t)
    const setVal=(el,value)=>{const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))}
    await until(()=>document.querySelector('.day-start'),'companion-qa home')
    location.hash='/ielts/companion'
    ;(await until(()=>document.querySelector('button[aria-label="全科计时"]'),'companion entry')).click()
    const summary=await until(()=>[...document.querySelectorAll('summary')].find(s=>s.textContent.includes('九分学长 · 听读选题单')),'title plans summary')
    const details=summary.closest('details')
    if(!details)throw Error('title plans details missing')
    if(!details.open)summary.click()
    await until(()=>details.open,'title plans open')
    const planSel=()=>document.querySelector('select[aria-label="选择选题组"]')
    await until(()=>planSel()&&planSel().options.length===20,'bundled plans count')
    const planCount=planSel().options.length
    const sel=planSel()
    const lastVal=sel.options[sel.options.length-1].value
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(sel,lastVal)
    sel.dispatchEvent(new Event('input',{bubbles:true}))
    sel.dispatchEvent(new Event('change',{bubbles:true}))
    const planRows=()=>[...document.querySelectorAll('.tp-title-row .tp-title-text')]
    await until(()=>planSel()&&planSel().value===lastVal&&planRows().length===7&&planRows().every(e=>e.textContent.trim()),'last plan group')
    ;(await until(()=>{const b=btn('填入听读 7 项');return b&&!b.disabled?b:null},'fill 7 button')).click()
    const titleInputs=()=>[...document.querySelectorAll('.fc-title-input')]
    await until(()=>titleInputs().length===9&&titleInputs().slice(0,7).every(i=>i.value.trim()),'filled 7 titles')
    const filled7=titleInputs().slice(0,7).map(i=>i.value)
    const name1='QA synthetic Task 1 title',name2='QA synthetic Task 2 title'
    const draft1='QA synthetic Task 1 draft for silent companion verification.',draft2='QA synthetic Task 2 draft for silent companion verification.'
    const setWhen=async (get,value,msg)=>{setVal(await until(get,msg),value);await until(()=>get()&&get().value===value,msg)}
    await setWhen(()=>document.querySelector('input[placeholder="小作文题目"]'),name1,'synthetic Task 1 name')
    await setWhen(()=>document.querySelector('input[placeholder="大作文题目"]'),name2,'synthetic Task 2 name')
    await setWhen(()=>document.querySelector('[aria-label="写作 Task 1 草稿"]'),draft1,'synthetic Task 1 draft')
    await setWhen(()=>document.querySelector('[aria-label="写作 Task 2 草稿"]'),draft2,'synthetic Task 2 draft')
    ;(await until(()=>btn('全科重计并清空'),'reset button')).click()
    await until(()=>titleInputs().length===9&&titleInputs().every(i=>i.value==='')&&document.querySelector('[aria-label="写作 Task 1 草稿"]')?.value===''&&document.querySelector('[aria-label="写作 Task 2 草稿"]')?.value===''&&document.querySelector('[aria-label="全科笔记"]')?.value==='','reset all blank')
    ;(await until(()=>btn('撤销重计'),'undo reset button')).click()
    await until(()=>{const t=titleInputs().map(i=>i.value);return t.length===9&&t.slice(0,7).every((v,i)=>v===filled7[i])&&t[7]===name1&&t[8]===name2&&document.querySelector('[aria-label="写作 Task 1 草稿"]')?.value===draft1&&document.querySelector('[aria-label="写作 Task 2 草稿"]')?.value===draft2},'undo restores all')
    // Offline shelf only (no playing, no start clicks): the exam shelf must
    // offer its local controls with no online CTA/links or remote frames;
    // the legacy /ielts/cambridge shelf is a local inventory, not online cards.
    const remoteFrames=()=>[...document.querySelectorAll('iframe')].some(f=>/^https?:/i.test(f.getAttribute('src')||''))
    const onlineLinks=()=>[...document.querySelectorAll('a[href*="/ielts/online"]')]
    location.hash='/ielts/exam'
    await until(()=>document.querySelector('[data-testid="fex-home"]'),'exam offline shelf')
    if(onlineLinks().length)throw Error('exam online links still present')
    if(remoteFrames())throw Error('exam remote iframe present')
    if(!document.querySelector('[data-testid="fex-import-details"]'))throw Error('local import slot missing')
    if(!/^#\/ielts\/exam(?:[/?#]|$)/.test(location.hash))throw Error('exam shelf navigated away')
    location.hash='/ielts/cambridge'
    await until(()=>document.querySelector('[data-testid="cambridge-honest-summary"]'),'cambridge offline shelf')
    if(onlineLinks().length)throw Error('cambridge online links still present')
    if(remoteFrames())throw Error('cambridge remote iframe present')
    return 'companion-qa OK plans='+planCount+' filled7=true synthetic=true resetBlank=true undoRestored=true offlineShelf=true onlineLinks=0'
    """#

    static var testScript: String {
        (CommandLine.arguments.contains("--smoke-test") && CommandLine.arguments.contains("--companion-qa")) ? companionQAScript : defaultTestScript
    }

    // Thunder Relay M1 · 全流程静默原生验收（--full-exam-smoke / --continuous-smoke）。
    // 仅在非持久隔离 WKWebView 中运行：无 JS 弹窗、不激活 App、不读任何用户数据。
    // 加速与静音均已显式标注：所有媒体元素级 muted=true（SILENT MEDIA，非系统静音，
    // 设备试音的 playing 事件仍会触发）；听力 playbackRate=16（ACCELERATED MEDIA，
    // 真实解码与真实 ended 事件链，仅播放速度加快）。
    static let fullExamSmokeScript = #"""
    const wait=ms=>new Promise(r=>setTimeout(r,ms))
    // 有界分步诊断：iters 控制单步上限（×100ms），失败即抛出并携带 document.title 阶段信息，
    // 不再等 140s 全局兜底。默认 800（80s），关键步骤按预算收紧（见下方调用）。
    const until=async (fn,msg,iters=800)=>{document.title=msg;for(let i=0;i<iters;i++){const v=fn();if(v)return v;await wait(100)}throw Error(msg+' | '+document.body.innerText.slice(-200))}
    const find=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t)
    const byText=re=>{const b=[...document.querySelectorAll('button')].find(x=>re.test(x.textContent.trim()));if(!b)throw Error('missing button '+re);return b}
    // ASYNC CONFIRM：确认按钮由 React 在点击结束后异步渲染，必须轮询等待而非同步查找
    const hasBtn=re=>[...document.querySelectorAll('button')].some(x=>re.test(x.textContent.trim()))
    const confirmWhen=async(re,msg)=>{await until(()=>hasBtn(re),msg);await wait(80);byText(re).click()}
    const setVal=(el,value)=>{const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}))}
    const press=(el,k)=>el.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}))
    const examCmd=async payload=>JSON.parse(await window.webkit.messageHandlers.bank.postMessage({op:'examTestCommand',...payload}))
    // SILENT MEDIA：元素级静音（设备试音仍触发 playing 事件，音量保持 1 以允许确认）
    const nativePlay=HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play=function(){this.muted=true;return nativePlay.call(this)}
    const mark=m=>{document.title=m}
    try{

    // 1. 真实入口：首页 → /ielts/exam（FullExamHome）→ 快速体验卷（合成样卷）
    await until(()=>document.querySelector('.day-start'),'home')
    location.hash='/ielts/exam'
    await until(()=>document.querySelector('[data-testid="fex-home"]'),'full exam home')
    mark('click quick start')
    document.querySelector('[data-testid="fex-start-quick"]').click()
    await until(()=>document.querySelector('.exam-preflight'),'preflight')

    // 2. 设备试音：真实音频解码，currentTime 必须真实前进（REAL DECODE），确认后开考
    const deviceAudio=document.querySelector('.cxl-device audio')
    if(!deviceAudio)throw Error('device check audio missing')
    byText(/^Play sound check$/).click()
    let last=null,advanced=false
    for(let i=0;i<150&&!advanced;i++){const t=deviceAudio.currentTime;if(last===null)last=t;else if(t>last+0.15)advanced=true;await wait(100)}
    if(!advanced)throw Error('device check currentTime did not advance')
    const confirmBtn=byText(/^I hear it — confirm$/)
    await until(()=>!confirmBtn.disabled,'device confirm enabled')
    confirmBtn.click()
    const strictRadio=document.querySelector('input[name="exam-mode"]')
    if(!strictRadio.checked)strictRadio.click()
    await until(()=>document.querySelector('input[name="exam-mode"]').checked,'strict mode')
    const startBtn=byText(/^开始考试$/)
    await until(()=>!startBtn.disabled,'start enabled')
    startBtn.click()
    await until(()=>document.querySelector('.exam-runner[data-stage="listening"]'),'listening stage')

    // 3. 原生菜单栏计时条：examState 推送后 INSPECT 必须报告运行中的整卷会话
    await until(()=>!!window.__ieltsExamCommand,'exam bar bridge')
    await wait(300)
    const bar=await examCmd({action:'INSPECT'})
    if(bar.status!=='running'||!bar.title||bar.currentSection!==0)throw Error('native bar '+JSON.stringify(bar))

    // 4. 听力：首题真实作答 + 标记；主音轨 16 倍速（ACCELERATED MEDIA），播完前严格模式锁结束键
    const mainAudio=document.querySelector('audio[aria-label="Listening playback"]')
    if(!mainAudio)throw Error('listening audio missing')
    const gap1=()=>document.querySelector('[aria-label="Answer for question 1"]')
    await until(()=>gap1(),'listening q1 input')
    mark('set gap1')
    setVal(gap1(),'Aldridge')
    const flag1=document.querySelector('[aria-label="Flag question 1"]')
    if(!flag1)throw Error('listening flag missing')
    flag1.click()
    await until(()=>flag1.getAttribute('aria-pressed')==='true','listening flag on')
    await until(()=>document.body.innerText.includes('Playing Part 1'),'part1 playing')
    // 严格模式：不提供 seek / 重播 / 暂停控件
    if(document.querySelector('.cxl-seek')||[...document.querySelectorAll('button')].some(b=>/^(Replay part|Back to 0:00|暂停)$/.test(b.textContent.trim())))throw Error('strict mode exposed seek/replay/pause')
    const t0=mainAudio.currentTime
    await wait(1200)
    if(!(mainAudio.currentTime>t0))throw Error('listening currentTime frozen')
    mainAudio.playbackRate=16
    mainAudio.defaultPlaybackRate=16
    const finishBtn=()=>byText(/^结束听力/)
    await until(()=>finishBtn().disabled,'strict listening locked before audio done')
    await until(()=>document.body.innerText.includes('Audio finished — answer review time.'),'audio finished')
    await until(()=>!finishBtn().disabled,'strict listening unlocked')
    finishBtn().click()
    await confirmWhen(/^确认结束听力？$/,'confirm listening dialog')
    await until(()=>document.querySelector('.exam-runner[data-stage="reading"]'),'reading stage')

    // 5. 阅读：真实作答两空 + 标记，倒计时头存在，然后真实控件交棒
    const rAnswer=n=>document.querySelector('[aria-label="Answer '+n+'"]')
    await until(()=>rAnswer(7),'reading inputs')
    mark('set r7')
    setVal(rAnswer(7),'causeway')
    const rFlag3=document.querySelector('[aria-label="Flag question 3"]')
    if(rFlag3){rFlag3.click();await until(()=>rFlag3.getAttribute('aria-pressed')==='true','reading flag on')}
    const rFinish=()=>byText(/^结束阅读/)
    rFinish().click()
    await confirmWhen(/^确认结束阅读？$/,'confirm reading dialog')
    await until(()=>document.querySelector('.exam-runner[data-stage="writing"]'),'writing stage')

    // 6. 写作：两篇任务真实输入（短文，仅验证流转与词数计数，不追求达标），交卷
    const wBox=n=>document.querySelector('[aria-label="Writing Task '+n+' 作文输入区"]')
    mark('set w1')
    setVal(wBox(1),'The chart shows renewable electricity in three coastal cities from 2015 to 2025. Overall every city became greener, and Harbourton grew fastest, overtaking Cliffbay by the end of the period while Saltmarsh rose steadily from a low base.')
    await until(()=>document.querySelector('[data-testid="writing-word-count"]').textContent.includes('/ 150 词'),'writing count 1')
    byText(/^Task 2 · /).click()
    await until(()=>wBox(2),'writing task 2')
    mark('set w2')
    setVal(wBox(2),'Some people argue cities should fund digital archives instead of small libraries. I disagree: libraries offer physical space, staff guidance and community identity that websites cannot replace, so budgets should protect them first and treat archives as a complement rather than a substitute for real public culture.')
    const wFinish=()=>byText(/^结束写作/)
    wFinish().click()
    await confirmWhen(/^确认结束写作？$/,'confirm writing dialog')
    await until(()=>document.querySelector('.exam-results'),'unified results')

    // 7. 统一结果页：三张成绩卡 + 逐题证据
    const cards=[...document.querySelectorAll('.exam-scorecard')].map(c=>c.textContent)
    if(!cards.some(c=>c.includes('听力')&&/\/40/.test(c)))throw Error('listening scorecard '+JSON.stringify(cards))
    if(!cards.some(c=>c.includes('阅读')&&/\/40/.test(c)))throw Error('reading scorecard '+JSON.stringify(cards))
    if(!cards.some(c=>c.includes('写作 Task 1')&&c.includes('词')))throw Error('writing scorecard '+JSON.stringify(cards))
    if(!document.querySelector('.exam-review'))throw Error('review evidence missing')

    // 8. 听写限时快捷键（真实练习）：等待真实限时到期 → ↓ 看答案 → Enter 继续
    // 隔离档案本身没有任何词表数据，旧词表视图会得到空筛选结果导致卡死；
    // 在进入听写前，仅于本隔离 WKWebView 内注入合成种子（ball/baseball），
    // 不读不写任何用户档案数据。发音为本地静音 test double（见下方
    // speechSynthesis 替身，模拟 e2e/dictation-lab.spec.js 的确定性哑音），
    // 不触发系统 TTS 发声，不改系统音量；限时计时器为真实倒计时。
    localStorage.setItem('irl-ielts-dictation',JSON.stringify({version:1,words:{
      ball:{attempts:1,correct:0,streak:0},
      baseball:{attempts:1,correct:0,streak:0},
    }}))
    localStorage.setItem('irl-dictation-rhythm-v1',JSON.stringify({delay:0,replay:'wrong',meanings:true}))
    if(!window.__nativeSpeech)window.__nativeSpeech=window.speechSynthesis
    // 与 e2e/dictation-lab.spec.js 一致：必须同时替换 SpeechSynthesisUtterance。
    // 真实原生类的 .voice setter 会拒绝假 voice 对象（TypeError），audio.js 的
    // speak 失败后听写练习永不开始（此前 'Smoke timeout dictation running' 的根因）。
    try{Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class FakeUtterance{constructor(text){this.text=text}},configurable:true})}catch{}
    try{Object.defineProperty(window,'speechSynthesis',{value:{
      // 与 e2e/dictation-lab.spec.js 相同的确定性本地声库；audio.js 按口音
      // 匹配声库，空列表会在 5s 后报 missing-voice 导致练习永不开始。
      getVoices:()=>[
        {name:'Samantha',lang:'en-US',localService:true},
        {name:'Daniel',lang:'en-GB',localService:true},
        {name:'Karen',lang:'en-AU',localService:true},
      ],
      speak(u){window.__speechSpoken=(window.__speechSpoken||[])+1;u.onstart?.();setTimeout(()=>u.onend?.(),120)},
      cancel(){},addEventListener(){},removeEventListener(){},
    },configurable:true})}catch{}
    location.hash='/ielts/dictation'
    await until(()=>document.querySelector('.ws-shelf')&&document.querySelector('[aria-label="搜索"]'),'dictation access',80)
    const search=document.querySelector('[aria-label="搜索"]')
    mark('set search')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'ball')
    search.dispatchEvent(new Event('input',{bubbles:true}))
    await wait(200)
    mark('find shelf hits')
    const hits=()=>[...document.querySelectorAll('.ws-row .ws-word')].filter(w=>/^(ball|baseball)$/.test(w.textContent.trim())).length
    // FAIL FAST：种子必须带来 2 个真实命中；显式勾选后从词表开始训练
    await until(()=>hits()===2,'seeded 2 hits, got '+hits()+': '+document.body.innerText.slice(-160),80)
    for(const label of ['选择 ball','选择 baseball']){
      const box=document.querySelector('[aria-label="'+label+'"]')
      if(!box)throw Error('missing '+label)
      box.click()
    }
    await until(()=>document.querySelector('.ws-selected-note')?.textContent.includes('已选 2 词'),'selected 2 shelf words',80)
    if(!/本次训练 2 词/.test(document.querySelector('.ws-train-count')?.getAttribute('aria-label')||''))throw Error('train count')
    document.querySelector('[aria-label="开始训练"]').click()
    const input=()=>document.querySelector('[aria-label="听写答案"]')
    const currentRow=()=>document.querySelector('.dlab-row.dlab-current')
    await until(()=>input()&&document.querySelector('.dlab-clock[data-running="true"]'),'dictation running',80)
    // 真实限时（约 10s 预算）自然到期，不作弊
    // 真实限时（约 10s 预算）自然到期，不作弊；步级上限 24s
    await until(()=>currentRow()&&currentRow().dataset.open==='true'&&currentRow().dataset.expired==='true','timeout opened',240)
    await until(()=>document.body.innerText.includes('已超时'),'timeout feedback',80)
    press(input(),'ArrowDown')
    await until(()=>document.body.innerText.includes('已看答案'),'arrowdown reveal',80)
    press(input(),'Enter')
    await until(()=>document.body.innerText.includes('已答 1 /'),'enter continued',80)

    return 'fullExam smoke OK home→quick sample strict→device check(real decode, muted)→native bar→L(real 16x audio, q1, flag, strict lock)→R(answers+flag)→W(2 tasks)→results(3 cards+evidence)→dictation real timeout ↓reveal Enter OK'
    }catch(e){throw Error('STEP['+document.title+'] '+e.message)}
    """#
}
