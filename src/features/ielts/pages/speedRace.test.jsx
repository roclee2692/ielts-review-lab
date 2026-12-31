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

function harness(){
  const clock={t:0}
  const speak=vi.fn()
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

it('early Enter before onend keeps the first clip alive and starts the next word after it ends',async()=>{
  const h=harness()
  await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  expect(u1.text).toBe('orbit')
  begin(u1)
  h.advance(500)
  const cancels=h.cancel.mock.calls.length
  fireEvent.keyDown(field(),{key:'Enter'})
  expect(h.cancel.mock.calls.length).toBe(cancels)
  expect(h.speak).toHaveBeenCalledTimes(1)
  expect(screen.queryByLabelText('即时拼写答案')).toBeNull()
  h.advance(1000)
  expect(h.speak).toHaveBeenCalledTimes(1)
  finish(u1)
  expect(h.speak).toHaveBeenCalledTimes(2)
  const u2=h.speak.mock.calls[1][0]
  expect(u2.text).toBe('planet')
  begin(u2)
  fireEvent.change(field(),{target:{value:'planet'}})
  fireEvent.keyDown(field(),{key:'Enter'})
  expect(rows().map(r=>r.word)).toEqual(['orbit','planet'])
  expect(rows()[1].correct).toBe(true)
})

it('prefetches once at 65% and never duplicates the next word',async()=>{
  const h=harness()
  await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(2800)
  expect(h.speak).toHaveBeenCalledTimes(1)
  h.advance(60)
  expect(h.speak).toHaveBeenCalledTimes(2)
  const u2=h.speak.mock.calls[1][0]
  expect(u2.text).toBe('planet')
  h.advance(400)
  expect(h.speak).toHaveBeenCalledTimes(2)
  begin(u2)
  h.advance(400)
  expect(h.speak).toHaveBeenCalledTimes(2)
  expect(h.speak.mock.calls.map(call=>call[0].text)).toEqual(['orbit','planet'])
})

it('drafts the old word without resetting the prefetched word clock',async()=>{
  const h=harness()
  await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(2860)
  const u2=h.speak.mock.calls[1][0]
  expect(u2.text).toBe('planet')
  begin(u2)
  h.advance(200)
  finish(u2)
  h.advance(500)
  fireEvent.change(field(),{target:{value:'or'}})
  expect(field().value).toBe('or')
  expect(h.speak).toHaveBeenCalledTimes(2)
  h.advance(500)
  fireEvent.keyDown(field(),{key:'Enter'})
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',value:'or'})
  h.advance(3840)
  expect(rows()).toHaveLength(2)
  expect(rows()[1].word).toBe('planet')
})

it('freezes both the onset and answer clocks while paused',async()=>{
  const h=harness()
  await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(5000)
  fireEvent.click(screen.getByText('暂停'))
  expect(screen.getByText(/已暂停 · 草稿已保留/)).toBeTruthy()
  h.advance(40000)
  expect(h.speak).toHaveBeenCalledTimes(1)
  expect(rows()).toHaveLength(0)
  fireEvent.click(screen.getByText('继续'))
  expect(h.speak).toHaveBeenCalledTimes(2)
  const restarted=h.speak.mock.calls[1][0]
  expect(restarted.text).toBe('orbit')
  expect(field().disabled).toBe(false)
  h.advance(1000)
  expect(field()).toBeTruthy()
  expect(rows()).toHaveLength(0)
  begin(restarted)
  finish(restarted)
  h.advance(1000)
  expect(screen.getByText(/3\.4s/)).toBeTruthy()
  fireEvent.click(screen.getByText('暂停'))
  expect(field().disabled).toBe(true)
  h.advance(20000)
  expect(field().disabled).toBe(true)
  expect(rows()).toHaveLength(0)
  fireEvent.click(screen.getByText('继续'))
  expect(rows()).toHaveLength(0)
  expect(h.speak).toHaveBeenCalledTimes(2)
  expect(screen.getByText(/3\.4s/)).toBeTruthy()
  h.advance(3300)
  expect(rows()).toHaveLength(0)
  expect(field()).toBeTruthy()
  h.advance(200)
  expect(rows()).toHaveLength(1)
  expect(rows()[0].expired).toBe(true)
})

it('ignores stale onend from a paused clip before and after resume',async()=>{
  const h=harness()
  await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(1000)
  fireEvent.click(screen.getByText('暂停'))
  act(()=>u1.onend())
  expect(screen.getByText(/已暂停 · 草稿已保留/)).toBeTruthy()
  h.advance(2000)
  fireEvent.click(screen.getByText('继续'))
  expect(h.speak).toHaveBeenCalledTimes(2)
  const restarted=h.speak.mock.calls[1][0]
  expect(restarted.text).toBe('orbit')
  act(()=>u1.onend())
  h.advance(5000)
  expect(rows()).toHaveLength(0)
  expect(field()).toBeTruthy()
  finish(restarted)
  h.advance(100)
  fireEvent.change(field(),{target:{value:'orbit'}})
  fireEvent.keyDown(field(),{key:'Enter'})
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',correct:true})
})

it('stops scoring and restores the frozen snapshot after remount',async()=>{
  const h=harness()
  const page=await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(2860)
  const u2=h.speak.mock.calls[1][0]
  begin(u2)
  h.advance(200)
  finish(u2)
  h.advance(100)
  fireEvent.change(field(),{target:{value:'or'}})
  fireEvent.click(screen.getByText('结束本轮'))
  expect(screen.queryByLabelText('即时拼写答案')).toBeNull()
  expect(localStorage.getItem(RESUME)).not.toBeNull()
  expect(rows()).toHaveLength(0)
  act(()=>u1.onend())
  act(()=>u2.onend())
  h.advance(20000)
  expect(rows()).toHaveLength(0)
  expect(h.speak).toHaveBeenCalledTimes(2)
  page.unmount()
  render(<SpeedDictation custom={[]} known={{}} accent="en-US" voiceName="Samantha" rate={1}/>)
  expect(screen.getByText(/有未完成的听写：demo · 连续 · 2 词/)).toBeTruthy()
  fireEvent.click(screen.getByText('继续上次'))
  expect(field().value).toBe('or')
  expect(screen.getByText(/1\.2s/)).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(2)
  expect(rows()).toHaveLength(0)
  h.advance(1240)
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',value:'or',expired:true})
})

it('restores the current draft and remaining clock after remount',async()=>{
  const h=harness()
  const page=await launch('连续')
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(1000)
  fireEvent.change(field(),{target:{value:'or'}})
  h.advance(500)
  expect(field().value).toBe('or')
  expect(screen.getByText(/2\.9s/)).toBeTruthy()
  page.unmount()
  expect(JSON.parse(localStorage.getItem(RESUME)).open[0]).toMatchObject({value:'or',started:true,remain:2900})
  render(<SpeedDictation custom={[]} known={{}} accent="en-US" voiceName="Samantha" rate={1}/>)
  expect(screen.getByText(/有未完成的听写：demo · 连续 · 2 词/)).toBeTruthy()
  fireEvent.click(screen.getByText('继续上次'))
  expect(field().value).toBe('or')
  expect(screen.getByText(/2\.9s/)).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(1)
  expect(rows()).toHaveLength(0)
  h.advance(2900)
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',value:'or',expired:true})
})

it('launches practice with 1000ms feedback and records one first play per word',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:1000,replay:'off',meanings:false}))
  const h=harness()
  await launch('练习')
  const u1=h.speak.mock.calls[0][0]
  expect(u1.text).toBe('orbit')
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(1000)
  fireEvent.change(field(),{target:{value:'orbit'}})
  expect(rows()).toHaveLength(0)
  expect(screen.getByText(/短暂停留后自动继续/)).toBeTruthy()
  expect(field().readOnly).toBe(true)
  expect(h.speak).toHaveBeenCalledTimes(1)
  h.advance(999)
  expect(rows()).toHaveLength(0)
  expect(screen.getByText(/短暂停留后自动继续/)).toBeTruthy()
  expect(h.speak).toHaveBeenCalledTimes(1)
  h.advance(21)
  expect(h.speak).toHaveBeenCalledTimes(2)
  const u2=h.speak.mock.calls[1][0]
  expect(u2.text).toBe('planet')
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',plays:1,correct:true,clean:true,mode:'练习'})
  expect(screen.queryByText(/短暂停留后自动继续/)).toBeNull()
  begin(u2)
  h.advance(100)
  finish(u2)
  h.advance(1000)
  fireEvent.change(field(),{target:{value:'planet'}})
  expect(rows()).toHaveLength(1)
  h.advance(999)
  expect(rows()).toHaveLength(1)
  h.advance(21)
  expect(rows()).toHaveLength(2)
  expect(h.speak).toHaveBeenCalledTimes(2)
  expect(rows()[1]).toMatchObject({word:'planet',plays:1,correct:true,clean:true,mode:'练习'})
  expect(screen.getAllByText(/100%（2\/2）/).length).toBeGreaterThan(0)
})

it('lets early continue advance once while each feedback counts as one first play',async()=>{
  localStorage.setItem(RHYTHM,JSON.stringify({delay:1000,replay:'off',meanings:false}))
  const h=harness()
  await launch('练习',ITEMS)
  const u1=h.speak.mock.calls[0][0]
  begin(u1)
  h.advance(100)
  finish(u1)
  h.advance(500)
  fireEvent.change(field(),{target:{value:'orbit'}})
  expect(rows()).toHaveLength(0)
  h.advance(500)
  fireEvent.click(screen.getByText('继续 · Enter'))
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({word:'orbit',plays:1,correct:true,clean:true,mode:'练习'})
  expect(h.speak).toHaveBeenCalledTimes(2)
  const u2=h.speak.mock.calls[1][0]
  expect(u2.text).toBe('planet')
  begin(u2)
  h.advance(500)
  expect(rows()).toHaveLength(1)
  expect(h.speak).toHaveBeenCalledTimes(2)
  expect(screen.getByText('2 / 3')).toBeTruthy()
  h.advance(100)
  finish(u2)
  h.advance(500)
  fireEvent.change(field(),{target:{value:'planet'}})
  h.advance(100)
  fireEvent.click(screen.getByText('继续 · Enter'))
  expect(rows()).toHaveLength(2)
  expect(h.speak).toHaveBeenCalledTimes(3)
  const u3=h.speak.mock.calls[2][0]
  expect(u3.text).toBe('wonder')
  begin(u3)
  h.advance(1000)
  expect(rows()).toHaveLength(2)
  expect(h.speak).toHaveBeenCalledTimes(3)
  expect(screen.getByText('3 / 3')).toBeTruthy()
  h.advance(100)
  finish(u3)
  h.advance(500)
  fireEvent.change(field(),{target:{value:'wonder'}})
  h.advance(100)
  fireEvent.click(screen.getByText('继续 · Enter'))
  expect(rows()).toHaveLength(3)
  expect(h.speak).toHaveBeenCalledTimes(3)
  expect(rows().map(r=>({word:r.word,plays:r.plays,correct:r.correct,clean:r.clean,mode:r.mode}))).toEqual([
    {word:'orbit',plays:1,correct:true,clean:true,mode:'练习'},
    {word:'planet',plays:1,correct:true,clean:true,mode:'练习'},
    {word:'wonder',plays:1,correct:true,clean:true,mode:'练习'},
  ])
  h.advance(2000)
  expect(rows()).toHaveLength(3)
  expect(h.speak).toHaveBeenCalledTimes(3)
})
