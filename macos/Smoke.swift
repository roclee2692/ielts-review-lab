extension Lab {
    static let testScript = #"""
    const wait=ms=>new Promise(r=>setTimeout(r,ms))
    const until=async (fn,msg)=>{document.title=msg;for(let i=0;i<100;i++){if(fn())return;await wait(80)}throw Error(msg+' '+document.body.innerText.slice(-180))}
    const find=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t)
    const api=async data=>JSON.parse(await window.webkit.messageHandlers.bank.postMessage(data))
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
      location.hash='/ielts/dictation'
      await until(()=>find('AI 复盘词汇 · 1'),'deduplicated terms')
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
        await until(()=>find('发音专项'),'sound tab')
        find('发音专项').click()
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
    if((await bar(-1)).trim()!=='L1 30:00')throw Error('listening menu')
    await checkCopy('Horseback Trip')
    if(!find('暂停'))throw Error('copy paused timer')
    await wait(250)
    await bar(3)
    await until(()=>document.querySelector('[data-timer="3"][aria-pressed=true]'),'listening switch')
    find('作文伴随').click()
    await until(()=>document.querySelector('[aria-label="作文草稿"]'),'writing draft')
    await wait(180)
    if((await bar(1)).trim()!=='T1 60:00')throw Error('writing menu')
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
    if((await bar(-1)).trim()!=='R1 60:00')throw Error('menu initial')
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
    location.hash='/ielts/dictation'
    await until(()=>find('连续')&&find('学习'),'dictation route')
    const side=document.querySelector('#lab-nav')
    if(innerWidth>=960){
      const sideWidth=()=>Math.round(side.getBoundingClientRect().width)
      await until(()=>sideWidth()===144,'sidebar default')
      document.querySelector('.rail-toggle').click()
      await until(()=>sideWidth()===56,'sidebar compact')
      document.querySelector('.rail-grip').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))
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
}
