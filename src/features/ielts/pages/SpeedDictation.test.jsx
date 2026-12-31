import {beforeEach,afterEach} from 'vitest'
import {it,expect,vi} from 'vitest'
import {render,screen,fireEvent,act} from '@testing-library/react'
import SpeedDictation from './SpeedDictation.jsx'

// The legacy immediate-feedback suite exercises the explicit zero-dwell mode.
function instant() {
  localStorage.setItem('irl-dictation-rhythm-v1', JSON.stringify({ delay:0, replay:'off' }))
}
beforeEach(instant)
afterEach(() => { localStorage.removeItem('irl-dictation-rhythm-v1'); localStorage.removeItem('irl-speed-dictation-resume-v1') })

it('counts from audio end, advances on timeout and saves the actual edit count',()=>{
  vi.useFakeTimers()
  const play=vi.fn(u=>u.onstart())
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:play,getVoices:()=>[{lang:'en-GB',localService:true}]})
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(text){this.text=text}})
  const page=render(<SpeedDictation custom={[]} known={{rain:{streak:3},snow:{streak:3}}} accent="en-GB" rate={1}/>)
  const advance=ms=>act(()=>vi.advanceTimersByTime(ms))
  try{
    fireEvent.click(screen.getByText('测试'))
    fireEvent.click(screen.getByText(/随机开始/))
    expect(play).toHaveBeenCalledTimes(1)
    advance(11000)
    expect(play).toHaveBeenCalledTimes(1)
    act(()=>play.mock.calls[0][0].onend())
    advance(9320)
    expect(play).toHaveBeenCalledTimes(2)
    expect(screen.queryByLabelText('本轮已练')).toBeNull()
    const word=play.mock.calls[1][0].text
    const field=screen.getByLabelText('即时拼写答案')
    act(()=>play.mock.calls[1][0].onend())
    advance(300)
    fireEvent.keyDown(field,{key:'b'})
    fireEvent.change(field,{target:{value:'b'}})
    advance(100)
    fireEvent.change(field,{target:{value:''}})
    advance(400)
    fireEvent.change(field,{target:{value:word}})

    const rows=JSON.parse(localStorage.getItem('irl-speed-dictation-v1')).rows
    expect(rows[0]).toMatchObject({value:'',review:true,first:null})
    expect(rows[1]).toMatchObject({correct:true,edits:1,first:300,finish:800,clean:false,review:true})
  }finally{
    page.unmount()
    localStorage.removeItem('irl-speed-dictation-v1')
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

it('stays on red timeout and saves a correction before automatically advancing',()=>{
  vi.useFakeTimers()
  const play=vi.fn(u=>u.onstart())
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:play,getVoices:()=>[{lang:'en-US',localService:true}]})
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(text){this.text=text}})
  const page=render(<SpeedDictation custom={[]} known={{rain:{attempts:1,correct:0},snow:{attempts:1,correct:0}}} accent="en-US" rate={1}/>)
  try{
    fireEvent.click(screen.getByText('1 遍'))
    fireEvent.click(screen.getByLabelText('按列表顺序'))
    fireEvent.click(screen.getByText(/顺序开始/))
    const field=screen.getByLabelText('即时拼写答案')
    act(()=>play.mock.calls[0][0].onend())
    fireEvent.change(field,{target:{value:'ran'}})
    fireEvent.keyDown(field,{key:'Enter'})
    expect(screen.getByText(/还没拼对/)).toBeTruthy()
    act(()=>vi.advanceTimersByTime(11000))
    expect(screen.getByText(/已超时/)).toBeTruthy()
    expect(play).toHaveBeenCalledTimes(1)
    fireEvent.change(field,{target:{value:'rain'}})
    expect(play).toHaveBeenCalledTimes(2)
    const row=JSON.parse(localStorage.getItem('irl-speed-dictation-v1')).rows[0]
    const history=screen.getByLabelText('本轮已练')
    expect(history.textContent).not.toContain('rain')
    expect(history.textContent).toContain('待回练')
    expect(history.textContent).toContain('超时')
    expect(history.textContent).not.toContain('snow')
    expect(row).toMatchObject({correct:true,clean:false,review:true,expired:true,firstWrong:'ran',limit:9250})
  }finally{
    page.unmount()
    localStorage.removeItem('irl-speed-dictation-v1')
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

it.each([1,2,3])('plays %i times without resetting time or edits, cancels pending repeats',n=>{
  vi.useFakeTimers()
  const play=vi.fn(u=>u.onstart())
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:play,getVoices:()=>[{lang:'en-US',localService:true,name:'Samantha'}]})
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(text){this.text=text}})
  const page=render(<SpeedDictation custom={[]} known={{rain:{attempts:1,correct:0},snow:{attempts:1,correct:0}}}/>)
  const end=()=>act(()=>play.mock.calls.at(-1)[0].onend())
  const wait=ms=>act(()=>vi.advanceTimersByTime(ms))
  try{
    fireEvent.click(screen.getByText(n+' 遍'))
    fireEvent.click(screen.getByLabelText('按列表顺序'))
    fireEvent.click(screen.getByText(/顺序开始/))
    const field=screen.getByLabelText('即时拼写答案')
    wait(100)
    fireEvent.change(field,{target:{value:'ra'}})
    for(let i=0;i<n;i++){end();wait(900)}
    expect(play.mock.calls.map(([u])=>u.text)).toEqual(Array(n).fill('rain'))
    fireEvent.click(screen.getByLabelText('重听本词'))
    expect(field.value).toBe('ra')
    expect(document.activeElement).toBe(field)
    expect(play).toHaveBeenCalledTimes(n+1)
    fireEvent.change(field,{target:{value:'rain'}})
    const saved=JSON.parse(localStorage.getItem('irl-speed-dictation-v1'))
    expect(saved.rows[0]).toMatchObject({plays:n+1,first:0,finish:n*900,correct:true})
    expect(play.mock.calls.at(-1)[0].text).toBe('snow')
    end()
    fireEvent.click(screen.getByText('结束本轮'))
    wait(2000)
    expect(play).toHaveBeenCalledTimes(n+2)
  }finally{
    page.unmount()
    localStorage.removeItem('irl-speed-dictation-v1')
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

import {localAccent} from '../ai/tts.js'
it('restricts pronunciation to the chosen local region',()=>{
  const voices=['en_US','en_GB','en-AU','en-IN'].map((lang,i)=>({lang,name:['Samantha','Daniel','Karen','Aman'][i],localService:true}))
  const list=[{lang:'en-US',name:'Other',localService:true},...voices,{lang:'en-IN',localService:false}]
  for(const v of voices)expect(localAccent(list,v.lang.replace('_','-'))[0]).toEqual(v)
  expect(localAccent(list,'en-IN')).toHaveLength(1)
  expect(localAccent(list,'en-CA')).toEqual([])
})

it('uses only Daniel for short forms and checks complete spellings',()=>{
  const voices=[{lang:'en-US',name:'Samantha',localService:true}]
  const play=vi.fn(u=>u.onstart?.())
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:play,getVoices:()=>voices})
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(text){this.text=text}})
  localStorage.clear(); instant()
  const page=render(<SpeedDictation custom={[]} voiceName="Samantha" rate={0.85}/>)
  try{
    fireEvent.click(screen.getByText('英式省音 · 6 词'))
    expect(page.container.querySelector('.launch').disabled).toBe(true)
    voices.push({lang:'en-GB',name:'Daniel',localService:true})
    fireEvent.click(screen.getByText('测试'))
    fireEvent.click(page.container.querySelector('.launch'))
    const u=play.mock.calls[0][0]
    expect(u.voice.name).toBe('Daniel')
    const field=screen.getByLabelText('即时拼写答案')
    fireEvent.change(field,{target:{value:u.text.slice(0,-1)}})
    expect(play).toHaveBeenCalledTimes(1)
    fireEvent.change(field,{target:{value:u.text}})
    // Record early input, then wait for completion. A stale second callback cannot double-submit.
    expect(play).toHaveBeenCalledTimes(1)
    act(()=>u.onend())
    expect(play).toHaveBeenCalledTimes(2)
    act(()=>u.onend())
    expect(play).toHaveBeenCalledTimes(2)
    const row=JSON.parse(localStorage.getItem('irl-speed-dictation-v1')).rows[0]
    expect(row).toMatchObject({word:u.text,correct:true,reduction:true,accent:'en-GB'})
  }finally{page.unmount();vi.unstubAllGlobals();localStorage.clear()}
})

import {pronunciationItem} from './Pronunciation.jsx'
import sounds from '../data/pronunciation.json'
it('keeps the ten topics, all table rows, keywords and clean spelling targets',()=>{
  expect(sounds.queries).toHaveLength(11)
  const groups=sounds.topics.map(t=>t.sections.flatMap(s=>s.rows))
  expect(groups.map(g=>g.length)).toEqual([15,21,16,12,7,20,11,4,11,38])
  const words=groups.flat().map(r=>pronunciationItem(r,'en-GB').say)
  for(const word of words)expect(word).toMatch(/^[A-Za-z' -]+$/)
  expect(words).toContain('teacher of English')
  expect(words).toContain('aluminium')
  expect(pronunciationItem(groups[8][9],'en-US').key).toBe('aluminum')
})
it('searches across sections and drills the selected words without IPA or gloss in the answer',()=>{
  const voice={lang:'en-AU',name:'Karen',localService:true}
  const play=vi.fn(u=>u.onstart?.())
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:play,getVoices:()=>[voice]})
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(text){this.text=text}})
  localStorage.clear(); instant()
  const page=render(<SpeedDictation custom={[]} accent="en-AU" voiceName="Karen" rate={0.85}/>)
  try{
    fireEvent.click(screen.getByText('发音专项'))
    const search=screen.getByLabelText('搜索全部发音')
    fireEvent.change(search,{target:{value:'battery'}})
    expect(page.container.querySelectorAll('.sounds tbody tr')).toHaveLength(3)
    expect(screen.getByText('去限时听写 · 1 词')).toBeTruthy()
    fireEvent.change(search,{target:{value:'Tuesday'}})
    expect(screen.getByText('/ˈtʃuːzdeɪ/')).toBeTruthy()
    fireEvent.click(screen.getByText('去限时听写 · 1 词'))
    fireEvent.click(page.container.querySelector('.launch'))
    expect(play.mock.calls[0][0].text).toBe('Tuesday')
    expect(page.container.textContent).not.toContain('Tuesday')
    fireEvent.change(screen.getByLabelText('即时拼写答案'),{target:{value:'Tuesday'}})
    expect(JSON.parse(localStorage.getItem('irl-speed-dictation-v1')).rows[0]).toMatchObject({word:'Tuesday',correct:true,accent:'en-AU',soundTopic:'搜索结果'})
  }finally{page.unmount();vi.unstubAllGlobals();localStorage.clear()}
})

import {createPlanner,spellingHint,retry} from '../domain/spellingCoach.js'
it('keeps the blind retry spaced, and isolates missing, extra and exchanged letters',()=>{
  const items=[1,2,3,4,5,6,7]
  retry(items,1,1)
  expect(items.lastIndexOf(1)).toBeGreaterThanOrEqual(3)
  expect(items.lastIndexOf(1)).toBeLessThanOrEqual(6)
  expect(spellingHint('audience','audiance')).toMatchObject({change:'e',diff:'a → e'})
  expect(spellingHint('rain','ran').diff).toBe('补上 i')
  expect(spellingHint('rain','rains').diff).toBe('去掉 s')
  expect(spellingHint('rainfall','rainfal',['rain']).hook).toBe('rain + fall')
})

it('shuffles by default, ignores Shift chords, retries Tab, coaches three times without scoring, ends with a blind check',()=>{
  const play=vi.fn(u=>{u.onstart();u.onend()})
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:play,getVoices:()=>[{lang:'en-US',localService:true}]})
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(text){this.text=text}})
  localStorage.clear(); instant()
  const page=render(<SpeedDictation custom={[]} known={{audience:{attempts:1,correct:0}}}/>)
  const field=()=>screen.getByLabelText('即时拼写答案')
  const key=(key,shiftKey=false)=>fireEvent.keyDown(field(),{key,shiftKey})
  const edit=value=>fireEvent.change(field(),{target:{value}})
  const rows=()=>JSON.parse(localStorage.getItem('irl-speed-dictation-v1')).rows
  try{
    fireEvent.click(screen.getByText('1 遍'))
    fireEvent.click(screen.getByText(/随机开始/))
    key('Shift',true);key('A',true);fireEvent.keyUp(field(),{key:'Shift'})
    expect(play).toHaveBeenCalledTimes(1)
    key('Shift',true);fireEvent.keyUp(field(),{key:'Shift'})
    expect(play).toHaveBeenCalledTimes(2)
    key('Tab')
    expect(rows()).toHaveLength(1)
    edit('audiance');key('Enter');key('Enter')
    expect(rows()).toHaveLength(1)
    edit('audiince');key('Enter')
    expect(screen.getByText(/观众保持安静/)).toBeTruthy()
    for(let i=1;i<=3;i++){
      expect(screen.getByText(new RegExp('听音跟写 · '+i))).toBeTruthy()
      edit('audience')
    }
    expect(play).toHaveBeenCalledTimes(7)
    expect(rows()).toHaveLength(2)
    expect(page.container.textContent).not.toContain('audience')
    key('Tab')
    expect(rows()).toHaveLength(3)
    expect(page.container.querySelector('.launch')).toBeTruthy()
  }finally{page.unmount();vi.unstubAllGlobals();localStorage.clear()}
})

it('prefers known pieces over a greedy prefix and reuses subproblems without mixing vocabularies',()=>{
  const plan=createPlanner(['rain','rainfalls','fall','snow','water','proof','sun','flower'])
  expect(plan('rainfallsnow')).toBe('rain + fall + snow')
  expect(plan('waterproofing')).toBe('water + proof + ing')
  expect(plan('sunflower')).toBe('sun + flower')
  expect(plan('rainfallsnow')).toBe('rain + fall + snow')
  expect(createPlanner([])('sunflower')).toBeUndefined()
  expect(plan('9:15')).toBeUndefined()
  expect(plan('a'.repeat(200))).toBeUndefined()
})

it('lists completed attempts newest first, hides the current retry and counts the deadline between ticks',()=>{
  vi.useFakeTimers()
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:u=>{u.onstart();u.onend()},getVoices:()=>[{lang:'en-US',localService:true}]})
  vi.stubGlobal('SpeechSynthesisUtterance',class {})
  localStorage.clear(); instant()
  const page=render(<SpeedDictation custom={[]} known={{rain:{attempts:1,correct:0},snow:{attempts:1,correct:0}}}/>)
  try{
    fireEvent.click(screen.getByText('1 遍'))
    fireEvent.click(screen.getByLabelText('按列表顺序'))
    fireEvent.click(screen.getByText(/顺序开始/))
    const skip=()=>fireEvent.keyDown(screen.getByLabelText('即时拼写答案'),{key:'Tab'})
    act(()=>vi.advanceTimersByTime(9251))
    skip()
    expect(JSON.parse(localStorage.getItem('irl-speed-dictation-v1')).rows[0].expired).toBe(true)
    skip()
    const items=page.container.querySelectorAll('.completed-words li')
    expect(items).toHaveLength(2)
    expect(items[0].textContent).not.toContain('snow')
    expect(items[1].textContent).toContain('暂隐')
    expect(page.container.textContent).not.toContain('rain')
  }finally{page.unmount();vi.useRealTimers();vi.unstubAllGlobals();localStorage.clear()}
})

it('restores exact plans, invalidates changed anchors and limits the persisted cache',()=>{
  const plan=createPlanner(['rain','bow','fish'])
  expect(plan('rainbowfish')).toBe('rain + bow + fish')
  const saved=JSON.parse(JSON.stringify(plan.snapshot()))
  expect(saved).toHaveLength(1)
  expect(createPlanner(['rain','bow','fish'],saved)('rainbowfish')).toBe('rain + bow + fish')
  expect(createPlanner(['rainbow','fish'],saved)('rainbowfish')).toBe('rainbow + fish')
  for(let i=0;i<160;i++)plan('rain'+String.fromCharCode(97+i%26,97+Math.floor(i/26)))
  expect(plan.snapshot()).toHaveLength(128)
})

it('switches layouts mid-word without restarting clock, persists focus, reveals history after retry',()=>{
  vi.useFakeTimers()
  const play=vi.fn(u=>{u.onstart();u.onend()})
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),speak:play,getVoices:()=>[{lang:'en-US',localService:true}]})
  vi.stubGlobal('SpeechSynthesisUtterance',class {})
  localStorage.clear(); instant()
  const mount=()=>render(<SpeedDictation custom={[]} known={{rain:{attempts:1,correct:0},snow:{attempts:1,correct:0},wind:{attempts:1,correct:0}}}/>)
  let page=mount()
  const click=t=>fireEvent.click(screen.getByText(t))
  const field=()=>screen.getByLabelText('即时拼写答案')
  const type=value=>fireEvent.change(field(),{target:{value}})
  try{
    click('1 遍');click('按列表顺序');click(/顺序开始/)
    fireEvent.keyDown(field(),{key:'Tab'})
    expect(screen.getByLabelText('本轮已练').textContent).not.toContain('rain')
    type('sn')
    act(()=>vi.advanceTimersByTime(1000))
    click('专注')
    expect(screen.queryByLabelText('本轮已练')).toBeNull()
    click('列表')
    expect(document.activeElement).toBe(field())
    expect(field().value).toBe('sn')
    expect(play).toHaveBeenCalledTimes(2)
    type('snow')
    expect(screen.getByLabelText('本轮已练').textContent).toContain('snow')
    expect(JSON.parse(localStorage.getItem('irl-speed-dictation-v1')).rows[1].finish).toBe(1000)
    type('wind')
    expect(screen.getByLabelText('本轮已练').textContent).not.toContain('rain')
    type('rain')
    expect(screen.getAllByText('rain').length).toBeGreaterThan(0)
    click('专注')
    page.unmount();page=mount()
    expect(screen.getByText('专注').getAttribute('aria-pressed')).toBe('true')
  }finally{page.unmount();vi.useRealTimers();vi.unstubAllGlobals();localStorage.clear()}
})
