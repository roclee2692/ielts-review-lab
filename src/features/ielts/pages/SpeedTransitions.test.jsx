import {it,expect,vi,beforeEach,afterEach} from 'vitest'
import {render,screen,fireEvent,act,cleanup} from '@testing-library/react'
import SpeedDictation from './SpeedDictation.jsx'

const ITEMS=[
  {id:'orbit',say:'orbit',key:'orbit',meaning:'测试词：轨道'},
  {id:'planet',say:'planet',key:'planet',meaning:'测试词：行星'},
  {id:'wonder',say:'wonder',key:'wonder',meaning:'测试词：惊奇'},
]
const LOG='irl-speed-dictation-v1'
const RESUME='irl-speed-dictation-resume-v1'
const RHYTHM='irl-dictation-rhythm-v1'
const rows=()=>JSON.parse(localStorage.getItem(LOG)||'{"rows":[]}').rows

function harness(auto=false){
  const clock={t:0}
  const speak=vi.fn(u=>{if(auto){u.onstart?.();u.onend?.()}})
  const cancel=vi.fn()
  const voices=[
    {name:'Samantha',lang:'en-US',localService:true,default:true},
    {name:'Daniel',lang:'en-GB',localService:true},
  ]
  vi.stubGlobal('speechSynthesis',{speak,cancel,getVoices:()=>voices})
  vi.stubGlobal('SpeechSynthesisUtterance',class{constructor(text){this.text=text;this.rate=1}})
  vi.spyOn(performance,'now').mockImplementation(()=>clock.t)
  const advance=ms=>act(()=>{clock.t+=ms;vi.advanceTimersByTime(ms)})
  return {clock,speak,cancel,advance}
}

async function launch(mode='连续',items=ITEMS.slice(0,2)){
  const page=render(<SpeedDictation launch={{items,mode,title:'demo'}} accent="en-US" voiceName="Samantha" rate={1}/>)
  await act(async()=>{})
  return page
}

const begin=u=>act(()=>u.onstart())
const finish=u=>act(()=>u.onend())
const field=()=>screen.getByLabelText('即时拼写答案')

beforeEach(()=>{
  localStorage.clear()
  vi.useFakeTimers()
})

afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
})

it('waits for a longer correct replay, counts one play, and ignores stale callbacks',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:1000,replay:'always',meanings:false}))
  const h=harness()
  await launch('练习')
  const u1=h.speak.mock.calls[0][0]
  expect(u1.text).toBe('orbit')
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(100)
  fireEvent.change(field(),{target:{value:'orbit'}})
  expect(rows()).toHaveLength(0)
  expect(screen.getByText(/短暂停留后自动继续/)).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(2)
  const replay=h.speak.mock.calls[1][0]
  expect(replay.text).toBe('orbit')
  begin(replay)
  h.advance(999)
  expect(rows()).toHaveLength(0)
  expect(h.speak).toHaveBeenCalledTimes(2)
  h.advance(201)
  expect(rows()).toHaveLength(0)
  expect(h.speak).toHaveBeenCalledTimes(2)
  finish(replay)
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',plays:1,correct:true,clean:true,mode:'练习'})
  expect(rows()[0].firstWrong).toBeUndefined()
  expect(h.speak).toHaveBeenCalledTimes(3)
  expect(h.speak.mock.calls[2][0].text).toBe('planet')
  expect(screen.queryByText(/短暂停留后自动继续/)).toBeNull()
  act(()=>replay.onend())
  expect(rows()).toHaveLength(1)
  expect(h.speak).toHaveBeenCalledTimes(3)
})

it('stops pending feedback by scoring once without launching the next clip',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:1000,replay:'off',meanings:false}))
  const h=harness()
  await launch('练习',ITEMS)
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  finish(u1)
  h.advance(100)
  fireEvent.change(field(),{target:{value:'orbit'}})
  expect(screen.getByText(/短暂停留后自动继续/)).toBeTruthy()
  fireEvent.click(screen.getByText('结束本轮'))
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',plays:1,correct:true,clean:true})
  h.advance(5000)
  expect(rows()).toHaveLength(1)
  expect(h.speak).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(RESUME)).not.toBeNull()
})

it('stops waiting when resumed audio never starts',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:0,replay:'off',meanings:false}))
  const h=harness()
  await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(500)
  fireEvent.click(screen.getByText('暂停'))
  h.advance(1000)
  fireEvent.click(screen.getByText('继续'))
  expect(h.speak).toHaveBeenCalledTimes(2)
  h.advance(5100)
  expect(screen.queryByLabelText('即时拼写答案')).toBeNull()
  expect(screen.getByRole('alert').textContent).toMatch(/朗读未启动/)
})

it('writes a small draft per keystroke and restores it on immediate remount',async()=>{
  const h=harness()
  const items=Array.from({length:120},(_,i)=>({id:'w'+i,say:'w'+i,key:'w'+i}))
  const page=await launch('连续',items)
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(100)
  const setItem=vi.spyOn(Storage.prototype,'setItem')
  fireEvent.change(field(),{target:{value:'or'}})
  const writes=setItem.mock.calls.map(([key,value])=>[key,value])
  expect(writes.filter(([key])=>key===RESUME)).toHaveLength(0)
  expect(writes.some(([key,value])=>key!==RESUME&&JSON.parse(value).value==='or'&&!value.includes('"items"'))).toBe(true)
  setItem.mockRestore()
  page.unmount()
  render(<SpeedDictation custom={[]} known={{}} accent="en-US" voiceName="Samantha" rate={1}/>)
  expect(screen.getByText(/有未完成的听写：demo · 连续 · 120 词/)).toBeTruthy()
  fireEvent.click(screen.getByText('继续上次'))
  expect(field().value).toBe('or')
})

it('bounds completed history rows for a large practice queue',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:0,replay:'off',meanings:false}))
  const h=harness(true)
  const items=Array.from({length:70},(_,i)=>({...ITEMS[0],id:'orbit'+i}))
  const page=await launch('练习',items)
  for(let i=0;i<60;i++){
    expect(field()).toBeTruthy()
    fireEvent.change(field(),{target:{value:'orbit'}})
  }
  expect(rows()).toHaveLength(60)
  expect(h.speak).toHaveBeenCalledTimes(61)
  const history=page.container.querySelectorAll('.completed-words li')
  expect(history.length).toBeLessThanOrEqual(50)
  expect(history.length).toBeGreaterThan(0)
  fireEvent.click(screen.getByText('结束本轮'))
  expect(rows()).toHaveLength(60)
  expect(page.container.querySelectorAll('table tbody tr').length).toBe(50)
  fireEvent.click(screen.getByText(/更多结果/))
  expect(page.container.querySelectorAll('table tbody tr').length).toBe(60)
})

it('ignores replay shortcuts during correct feedback so no extra play or clip is counted',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:1000,replay:'off',meanings:false}))
  const h=harness()
  await launch('练习')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  finish(u1)
  h.advance(100)
  fireEvent.change(field(),{target:{value:'orbit'}})
  expect(screen.getByText(/短暂停留后自动继续/)).toBeTruthy()
  fireEvent.keyDown(field(),{key:'Shift'})
  fireEvent.keyUp(field(),{key:'Shift'})
  expect(h.speak).toHaveBeenCalledTimes(1)
  h.advance(1000)
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',plays:1,correct:true,clean:true})
  expect(h.speak).toHaveBeenCalledTimes(2)
  expect(h.speak.mock.calls[1][0].text).toBe('planet')
})

it('zero dwell still honours explicit replay and advances when it ends',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:0,replay:'always',meanings:false}))
  const h=harness()
  await launch('练习')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  finish(u1)
  h.advance(100)
  fireEvent.change(field(),{target:{value:'orbit'}})
  expect(rows()).toHaveLength(0)
  const replay=h.speak.mock.calls[1][0]
  expect(replay.text).toBe('orbit')
  begin(replay)
  h.advance(250)
  expect(rows()).toHaveLength(0)
  finish(replay)
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',plays:1,correct:true,clean:true})
  expect(h.speak).toHaveBeenCalledTimes(3)
  expect(h.speak.mock.calls[2][0].text).toBe('planet')
})

it('keeps 65% prefetch plus Enter from duplicating or restarting the next clip',async()=>{
  const h=harness()
  await launch('连续',ITEMS)
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(2860)
  expect(h.speak).toHaveBeenCalledTimes(2)
  const u2=h.speak.mock.calls[1][0]
  expect(u2.text).toBe('planet')
  fireEvent.keyDown(field(),{key:'Enter'})
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit'})
  expect(h.speak).toHaveBeenCalledTimes(2)
  begin(u2)
  expect(screen.getByText('2 / 3')).toBeTruthy()
  expect(field()).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(2)
})

it('pauses and resumes a prefetched 65% clip once while preserving the draft',async()=>{
  const h=harness()
  await launch('连续',ITEMS)
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  fireEvent.change(field(),{target:{value:'or'}})
  h.advance(2860)
  expect(h.speak).toHaveBeenCalledTimes(2)
  const u2=h.speak.mock.calls[1][0]
  expect(u2.text).toBe('planet')
  begin(u2)
  fireEvent.click(screen.getByText('暂停'))
  expect(screen.getByText(/已暂停 · 草稿已保留/)).toBeTruthy()
  h.advance(4000)
  expect(h.speak).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByText('继续'))
  expect(h.speak).toHaveBeenCalledTimes(3)
  const restarted=h.speak.mock.calls[2][0]
  expect(restarted.text).toBe('planet')
  expect(field().value).toBe('or')
  act(()=>u2.onend())
  expect(h.speak).toHaveBeenCalledTimes(3)
  expect(rows()).toHaveLength(0)
  begin(restarted)
  h.advance(200)
  finish(restarted)
  fireEvent.keyDown(field(),{key:'Enter'})
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',value:'or'})
  expect(screen.getByText('2 / 3')).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(3)
})

it('pauses and resumes a pending 65% prefetch without starting it twice',async()=>{
  const h=harness()
  await launch('连续',ITEMS)
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(2860)
  expect(h.speak).toHaveBeenCalledTimes(2)
  const stale=h.speak.mock.calls[1][0]
  expect(stale.text).toBe('planet')
  fireEvent.click(screen.getByText('暂停'))
  h.advance(1200)
  fireEvent.click(screen.getByText('继续'))
  expect(h.speak).toHaveBeenCalledTimes(3)
  const u2=h.speak.mock.calls[2][0]
  expect(u2.text).toBe('planet')
  begin(stale)
  expect(screen.getByText('1 / 3')).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(3)
  begin(u2)
  expect(screen.getByText('1 / 3')).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(3)
  fireEvent.keyDown(field(),{key:'Enter'})
  expect(rows()).toHaveLength(1)
  expect(screen.getByText('2 / 3')).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(3)
})
