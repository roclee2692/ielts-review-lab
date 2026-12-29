import {it,expect,vi,afterEach} from 'vitest'
import {render,screen,fireEvent,act} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'
import PracticePlan from './PracticePlan.jsx'
import {getExamSessionEngine,resetExamSessionEngine} from '../exam/ExamSessionEngine.js'

vi.mock('./FullCompanion.jsx',()=>({default:({onExit})=>(
  <div data-testid="full-stub"><span>全科计时桩</span><button onClick={onExit}>返回单科</button></div>
)}))

const SOLAR='Solar Garden Workshop 晴园工作坊'
const RIVER='River Lantern Festival 河灯庆典游行'
const MARKET='Market Stall Stories'
const HARBOR='Harbor Seal Survey'
function mockClipboard(text,deny=false){
  const readText=deny?vi.fn(async()=>{throw Error('denied')}):vi.fn(async()=>text)
  Object.defineProperty(navigator,'clipboard',{value:{readText,writeText:vi.fn(async()=>{})},configurable:true})
  return readText
}
function mockDeferredClipboard(){
  let resolve,reject
  const promise=new Promise((res,rej)=>{resolve=res;reject=rej})
  const readText=vi.fn(()=>promise)
  Object.defineProperty(navigator,'clipboard',{value:{readText,writeText:vi.fn(async()=>{})},configurable:true})
  return {readText,resolve,reject}
}
function cleanKeys(){
  localStorage.removeItem('pair.subjects.v1')
  localStorage.removeItem('pair.run')
  localStorage.removeItem('pair.pulse.v1')
  localStorage.removeItem('pair.full.ui.v1')
  localStorage.removeItem('pair.done')
  resetExamSessionEngine()
}
afterEach(()=>{cleanKeys()})

it('keeps prior listening progress paused and restores both writing drafts',()=>{
  localStorage.setItem('pair.run',JSON.stringify({names:['Trip','','',''],mins:30,times:[0,0,0,0],index:0,since:Date.now()-5000}))
  const open=()=>render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const click=name=>fireEvent.click(screen.getByRole('button',{name}))
  const draft=()=>screen.getByLabelText('作文草稿')
  const first=open()
  expect(screen.getByDisplayValue('Trip')).toBeTruthy()
  click('作文伴随')
  const {listening}=JSON.parse(localStorage.getItem('pair.subjects.v1'))
  expect(listening.since).toBe(0)
  expect(listening.times[0]).toBeGreaterThanOrEqual(5)
  fireEvent.change(draft(),{target:{value:'First report'}})
  click(/^Task 2/)
  expect(draft().value).toBe('')
  fireEvent.change(draft(),{target:{value:'Second essay'}})
  first.unmount()
  const second=open()
  expect(draft().value).toBe('Second essay')
  click(/^Task 1/)
  expect(draft().value).toBe('First report')
  click('听力伴随')
  expect(screen.getByDisplayValue('Trip')).toBeTruthy()
  second.unmount()
  localStorage.removeItem('pair.run')
  localStorage.removeItem('pair.subjects.v1')
})

it('copies only the selected title, including version and Chinese, without changing progress',async()=>{
  const calls=[]
  const previous=window.webkit
  window.webkit={messageHandlers:{bank:{postMessage:async msg=>{
    if(msg.op==='copyTitle')calls.push(msg.text)
    return 'ok'
  }}}}
  const page=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  try{
    const copy=()=>screen.getByRole('button',{name:'复制P2题名'})
    expect(copy().disabled).toBe(true)
    const title='Watching The Tide V2 观潮体验（版本二）'
    fireEvent.change(screen.getAllByPlaceholderText('阅读篇名')[1],{target:{value:' '+title+' '}})
    fireEvent.click(screen.getByText('开始计时'))
    const state=localStorage.getItem('pair.subjects.v1')
    fireEvent.click(copy())
    await screen.findByText('已复制')
    expect(calls).toEqual([title])
    expect(localStorage.getItem('pair.subjects.v1')).toBe(state)
  }finally{
    page.unmount()
    window.webkit=previous
    localStorage.removeItem('pair.subjects.v1')
  }
})

it('preserves menu-bar section switches, pauseCount, and difficultyMarks across leave/return and local clicks',()=>{
  resetExamSessionEngine()
  localStorage.removeItem('pair.subjects.v1')
  localStorage.removeItem('pair.run')
  const first=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.click(screen.getByText('开始计时'))
  const engine=getExamSessionEngine()
  expect(engine.getState().status).toBe('running')

  // Leave companion page completely (unmount)
  first.unmount()

  // Simulate macOS menu bar controlling engine while companion page is unmounted
  engine.dispatch({type:'PAUSE'})
  engine.dispatch({type:'SELECT_SECTION',payload:{section:1}})
  engine.dispatch({type:'MARK_DIFFICULTY',payload:{note:'away-mark'}})
  engine.dispatch({type:'RESUME'})
  expect(engine.getState().currentSection).toBe(1)
  expect(engine.getState().difficultyMarks).toHaveLength(1)
  expect(engine.getState().pauseCount).toBe(1)

  // Return to companion page: MUST pull from engine instead of clobbering it with START!
  const second=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  expect(engine.getState().currentSection).toBe(1)
  expect(engine.getState().status).toBe('running')
  expect(engine.getState().difficultyMarks).toHaveLength(1)
  expect(engine.getState().pauseCount).toBe(1)
  expect(screen.getByRole('button',{name:/^P2/}).getAttribute('aria-pressed')).toBe('true')

  // Clicking local Pause while mounted must dispatch incremental PAUSE, keeping difficultyMarks intact
  fireEvent.click(screen.getByText('暂停'))
  expect(engine.getState().status).toBe('paused')
  expect(engine.getState().difficultyMarks).toHaveLength(1)
  expect(engine.getState().pauseCount).toBe(2)

  second.unmount()
  resetExamSessionEngine()
  localStorage.removeItem('pair.subjects.v1')
})

it('unlocks a timed-out writing session and preserves both tasks on new practice',async()=>{
  const calls=[]
  const previous=window.webkit
  window.webkit={messageHandlers:{bank:{postMessage:async msg=>{
    if(msg.op==='copyTitle')calls.push(msg.text)
    return 'ok'
  }}}}
  const writing={names:['Chart','City life'],drafts:['Report','First line.\nSecond line.'],mins:60,times:[1200,0],index:1,since:Date.now()-2500000}
  localStorage.setItem('pair.subjects.v1',JSON.stringify({active:'writing',writing}))
  const page=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  try{
    const start=screen.getByText('新建作文练习')
    expect(start.disabled).toBe(false)
    fireEvent.click(screen.getByLabelText('复制Task 2题名'))
    fireEvent.click(screen.getByText('复制正文'))
    fireEvent.click(screen.getByText('复制题目和正文'))
    await screen.findAllByText('已复制')
    expect(calls).toEqual(['City life',writing.drafts[1],'Task 2 · City life\n\n'+writing.drafts[1]])
    fireEvent.click(start)
    expect(screen.getByLabelText('作文草稿').value).toBe('')
    const saved=JSON.parse(localStorage.getItem('pair.subjects.v1'))
    expect(saved.writingHistory[0].drafts).toEqual(writing.drafts)
    expect(saved.writingHistory[0].times).toEqual([1200,2400])
    expect(screen.getByText('Report')).toBeTruthy()
  }finally{
    page.unmount()
    window.webkit=previous
    localStorage.removeItem('pair.subjects.v1')
  }
})

it('preserves menu-bar section switches, pauseCount, and difficultyMarks across leave/return and local clicks',()=>{
  resetExamSessionEngine()
  localStorage.removeItem('pair.subjects.v1')
  localStorage.removeItem('pair.run')
  const first=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.click(screen.getByText('开始计时'))
  const engine=getExamSessionEngine()
  expect(engine.getState().status).toBe('running')

  // Leave companion page completely (unmount)
  first.unmount()

  // Simulate macOS menu bar controlling engine while companion page is unmounted
  engine.dispatch({type:'PAUSE'})
  engine.dispatch({type:'SELECT_SECTION',payload:{section:1}})
  engine.dispatch({type:'MARK_DIFFICULTY',payload:{note:'away-mark'}})
  engine.dispatch({type:'RESUME'})
  expect(engine.getState().currentSection).toBe(1)
  expect(engine.getState().difficultyMarks).toHaveLength(1)
  expect(engine.getState().pauseCount).toBe(1)

  // Return to companion page: MUST pull from engine instead of clobbering it with START!
  const second=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  expect(engine.getState().currentSection).toBe(1)
  expect(engine.getState().status).toBe('running')
  expect(engine.getState().difficultyMarks).toHaveLength(1)
  expect(engine.getState().pauseCount).toBe(1)
  expect(screen.getByRole('button',{name:/^P2/}).getAttribute('aria-pressed')).toBe('true')

  // Clicking local Pause while mounted must dispatch incremental PAUSE, keeping difficultyMarks intact
  fireEvent.click(screen.getByText('暂停'))
  expect(engine.getState().status).toBe('paused')
  expect(engine.getState().difficultyMarks).toHaveLength(1)
  expect(engine.getState().pauseCount).toBe(2)

  second.unmount()
  resetExamSessionEngine()
  localStorage.removeItem('pair.subjects.v1')
})

it('重计并清空 resets populated running work with fresh identity, undo restores paused, remount stays blank',()=>{
  cleanKeys()
  const seed={active:'reading',reading:{attemptId:'pair-seed-1',names:[SOLAR,RIVER,MARKET],mins:45,times:[60,30,0],index:1,since:Date.now(),notes:'seed notes',analysis:'seed analysis',exam:true,whole:{total:'40',correct:'30'},results:[{correct:'10',total:'13',errors:'Q3'}],scoreMode:'whole'}}
  localStorage.setItem('pair.subjects.v1',JSON.stringify(seed))
  const open=()=>render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const first=open()
  expect(screen.getByDisplayValue(SOLAR)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  let saved=JSON.parse(localStorage.getItem('pair.subjects.v1'))
  expect(saved.reading.names).toEqual(['','',''])
  expect(saved.reading.times).toEqual([0,0,0])
  expect(saved.reading.since).toBeFalsy()
  expect(saved.reading.finished).toBeFalsy()
  expect(saved.reading.notes).toBeFalsy()
  expect(saved.reading.analysis).toBeFalsy()
  expect(saved.reading.exam).toBeFalsy()
  expect(saved.reading.whole).toBeFalsy()
  expect(saved.reading.results).toBeFalsy()
  expect(saved.reading.mins).toBe(45)
  expect(saved.reading.attemptId).not.toBe('pair-seed-1')
  const freshId=saved.reading.attemptId
  expect(getExamSessionEngine().getState().sessionId).toBe(freshId)
  expect(getExamSessionEngine().getState().status).toBe('paused')
  // Undo: single click, previous restored paused, timer retained
  fireEvent.click(screen.getByRole('button',{name:'撤销重计'}))
  saved=JSON.parse(localStorage.getItem('pair.subjects.v1'))
  expect(saved.reading.names).toEqual([SOLAR,RIVER,MARKET])
  expect(saved.reading.notes).toBe('seed notes')
  expect(saved.reading.since).toBeFalsy()
  expect(saved.reading.times[0]).toBeGreaterThanOrEqual(60)
  expect(saved.reading.times[1]).toBeGreaterThanOrEqual(30)
  // Reset again then remount: fresh identity must not pull stale names from engine
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  const freshId2=JSON.parse(localStorage.getItem('pair.subjects.v1')).reading.attemptId
  const hist=JSON.parse(localStorage.getItem('pair.subjects.v1')).readingHistory||[]
  expect(new Set(hist.map(h=>h.attemptId)).size).toBe(hist.length)
  first.unmount()
  open()
  expect(screen.getAllByPlaceholderText('阅读篇名').map(i=>i.value)).toEqual(['','',''])
  expect(getExamSessionEngine().getState().sessionId).toBe(freshId2)
  expect(screen.queryByDisplayValue(SOLAR)).toBeNull()
})

it('重计并清空 on finished session needs no confirm and clears both writing drafts; undo restores them',()=>{
  cleanKeys()
  const seed={active:'writing',writing:{attemptId:'pair-seed-w',names:['Chart','City life'],drafts:['Report one','Essay two'],mins:60,times:[600,300],index:0,finished:true,finishedAt:Date.now(),notes:'w notes'}}
  localStorage.setItem('pair.subjects.v1',JSON.stringify(seed))
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  expect(screen.getByLabelText('作文草稿').value).toBe('')
  const saved=JSON.parse(localStorage.getItem('pair.subjects.v1'))
  expect(saved.writing.names).toEqual(['',''])
  expect(saved.writing.drafts).toBeFalsy()
  expect(saved.writing.notes).toBeFalsy()
  fireEvent.click(screen.getByRole('button',{name:'撤销重计'}))
  expect(screen.getByLabelText('作文草稿').value).toBe('Report one')
  fireEvent.click(screen.getByRole('button',{name:/^Task 2/}))
  expect(screen.getByLabelText('作文草稿').value).toBe('Essay two')
})

it('title paste/clear per row, group paste validation, keyboard multiline paste, denied hint+focus',async()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const inputs=()=>screen.getAllByPlaceholderText('阅读篇名')
  mockClipboard(SOLAR)
  fireEvent.click(screen.getByRole('button',{name:'粘贴P2题名'}))
  await screen.findByDisplayValue(SOLAR)
  expect(inputs()[1].value).toBe(SOLAR)
  expect(inputs()[0].value).toBe('')
  expect(document.activeElement).toBe(inputs()[1])
  fireEvent.click(screen.getByRole('button',{name:'清空P2题名'}))
  expect(inputs()[1].value).toBe('')
  fireEvent.click(screen.getByRole('button',{name:'撤销',exact:true}))
  expect(inputs()[1].value).toBe(SOLAR)
  // Group paste: prefixed + tab-separated lines, bilingual preserved
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  fireEvent.change(screen.getByLabelText('整组粘贴标题'),{target:{value:'P1 '+SOLAR+'\nP2\t'+RIVER+'\n3. '+MARKET}})
  fireEvent.click(screen.getByRole('button',{name:'应用'}))
  expect(inputs().map(i=>i.value)).toEqual([SOLAR,RIVER,MARKET])
  // Invalid group: exact count enforced, unchanged
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  fireEvent.change(screen.getByLabelText('整组粘贴标题'),{target:{value:SOLAR+'\n'+RIVER}})
  fireEvent.click(screen.getByRole('button',{name:'应用'}))
  expect(screen.getByRole('alert').textContent).toContain('恰好 3 条')
  expect(inputs().map(i=>i.value)).toEqual([SOLAR,RIVER,MARKET])
  fireEvent.click(screen.getByRole('button',{name:'取消'}))
  // Keyboard multiline paste into first title distributes
  fireEvent.paste(inputs()[0],{clipboardData:{getData:()=>'P1 '+MARKET+'\nP2 '+HARBOR+'\nP3 '+SOLAR}})
  expect(inputs().map(i=>i.value)).toEqual([MARKET,HARBOR,SOLAR])
  // Denied clipboard: hint + focus/select, value unchanged
  mockClipboard('',true)
  fireEvent.click(screen.getByRole('button',{name:'粘贴P3题名'}))
  expect(await screen.findByText(/Ctrl\+V/)).toBeTruthy()
  expect(document.activeElement).toBe(inputs()[2])
  expect(inputs()[2].value).toBe(SOLAR)
  // Group clear + undo
  fireEvent.click(screen.getByRole('button',{name:'清空全部题名'}))
  expect(inputs().map(i=>i.value)).toEqual(['','',''])
  fireEvent.click(screen.getByRole('button',{name:'撤销',exact:true}))
  expect(inputs().map(i=>i.value)).toEqual([MARKET,HARBOR,SOLAR])
})

it('notes, analysis and writing draft support paste/clear with undo and focus (mock clipboard only)',async()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  mockClipboard('Synthetic note 笔记')
  fireEvent.click(screen.getByRole('button',{name:'粘贴笔记'}))
  await screen.findByDisplayValue('Synthetic note 笔记')
  expect(screen.getByPlaceholderText('本套作答、分数和复盘笔记').value).toBe('Synthetic note 笔记')
  fireEvent.click(screen.getByRole('button',{name:'清空笔记'}))
  expect(screen.getByPlaceholderText('本套作答、分数和复盘笔记').value).toBe('')
  expect(document.activeElement).toBe(screen.getByPlaceholderText('本套作答、分数和复盘笔记'))
  fireEvent.click(screen.getByRole('button',{name:'撤销',exact:true}))
  expect(screen.getByPlaceholderText('本套作答、分数和复盘笔记').value).toBe('Synthetic note 笔记')
  mockClipboard('Synthetic analysis 分析')
  fireEvent.click(screen.getByRole('button',{name:'粘贴复盘分析'}))
  await screen.findByDisplayValue('Synthetic analysis 分析')
  expect(screen.getByLabelText('复盘分析').value).toBe('Synthetic analysis 分析')
  fireEvent.click(screen.getByRole('button',{name:'清空复盘分析'}))
  expect(screen.getByLabelText('复盘分析').value).toBe('')
  fireEvent.click(screen.getByRole('button',{name:'作文伴随'}))
  mockClipboard('My synthetic essay draft')
  fireEvent.click(screen.getByRole('button',{name:'粘贴作文草稿'}))
  await screen.findByDisplayValue('My synthetic essay draft')
  expect(screen.getByLabelText('作文草稿').value).toBe('My synthetic essay draft')
  fireEvent.click(screen.getByRole('button',{name:'清空作文草稿'}))
  expect(screen.getByLabelText('作文草稿').value).toBe('')
  expect(document.activeElement).toBe(screen.getByLabelText('作文草稿'))
})

it('full-companion button pauses single, sets flag, mounts only FullCompanion; exit clears flag; preset flag renders full',()=>{
  cleanKeys()
  const page=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.click(screen.getByText('开始计时'))
  expect(getExamSessionEngine().getState().status).toBe('running')
  fireEvent.click(screen.getByRole('button',{name:'全科计时'}))
  expect(screen.getByTestId('full-stub')).toBeTruthy()
  expect(screen.queryByPlaceholderText('阅读篇名')).toBeNull()
  expect(localStorage.getItem('pair.full.ui.v1')).toBe('1')
  expect(getExamSessionEngine().getState().status).toBe('paused')
  fireEvent.click(screen.getByRole('button',{name:'返回单科'}))
  expect(localStorage.getItem('pair.full.ui.v1')).toBeNull()
  expect(screen.getAllByPlaceholderText('阅读篇名')).toHaveLength(3)
  expect(screen.getByText('开始计时')).toBeTruthy()
  page.unmount()
  cleanKeys()
  localStorage.setItem('pair.full.ui.v1','1')
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  expect(screen.getByTestId('full-stub')).toBeTruthy()
  expect(screen.queryByPlaceholderText('阅读篇名')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'返回单科'}))
  expect(screen.getAllByPlaceholderText('阅读篇名')).toHaveLength(3)
})

it('restart clears bulk group text and error so reopening does not restore earlier input',()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  fireEvent.change(screen.getByLabelText('整组粘贴标题'),{target:{value:SOLAR+'\n'+RIVER}})
  fireEvent.click(screen.getByRole('button',{name:'应用'}))
  expect(screen.getByRole('alert').textContent).toContain('恰好 3 条')
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  expect(screen.queryByLabelText('整组粘贴标题')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  expect(screen.getByLabelText('整组粘贴标题').value).toBe('')
  expect(screen.queryByText(/恰好 3 条/)).toBeNull()
})

it('new practice clears bulk group text',()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  fireEvent.change(screen.getByLabelText('整组粘贴标题'),{target:{value:SOLAR+'\n'+RIVER+'\n'+MARKET}})
  fireEvent.click(screen.getByText('新建阅读练习'))
  expect(screen.queryByLabelText('整组粘贴标题')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  expect(screen.getByLabelText('整组粘贴标题').value).toBe('')
})

it('switching mode clears bulk group text',()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  fireEvent.change(screen.getByLabelText('整组粘贴标题'),{target:{value:SOLAR+'\n'+RIVER+'\n'+MARKET}})
  fireEvent.click(screen.getByRole('button',{name:'作文伴随'}))
  fireEvent.click(screen.getByRole('button',{name:'阅读伴随'}))
  expect(screen.queryByLabelText('整组粘贴标题')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  expect(screen.getByLabelText('整组粘贴标题').value).toBe('')
})

it('undoing restart clears bulk group text',()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  fireEvent.change(screen.getAllByPlaceholderText('阅读篇名')[0],{target:{value:SOLAR}})
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  fireEvent.change(screen.getByLabelText('整组粘贴标题'),{target:{value:RIVER+'\n'+MARKET+'\n'+HARBOR}})
  fireEvent.click(screen.getByRole('button',{name:'撤销重计'}))
  expect(screen.queryByLabelText('整组粘贴标题')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'整组粘贴题名'}))
  expect(screen.getByLabelText('整组粘贴标题').value).toBe('')
})

it('stale clipboard read after restart cannot write old names, notes, or resurrect obsolete run',async()=>{
  cleanKeys()
  const seed={active:'reading',reading:{attemptId:'pair-stale-seed',names:[SOLAR,RIVER,MARKET],mins:45,times:[60,30,0],index:1,notes:'seed notes',analysis:'seed analysis'}}
  localStorage.setItem('pair.subjects.v1',JSON.stringify(seed))
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const clip=mockDeferredClipboard()
  fireEvent.click(screen.getByRole('button',{name:'粘贴P1题名'}))
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  const inputs=()=>screen.getAllByPlaceholderText('阅读篇名')
  fireEvent.change(inputs()[0],{target:{value:'Invented New Title 新编题名'}})
  await act(async()=>{clip.resolve('Stale Clipboard Title 旧剪贴板题名')})
  expect(inputs().map(i=>i.value)).toEqual(['Invented New Title 新编题名','',''])
  const saved=JSON.parse(localStorage.getItem('pair.subjects.v1'))
  expect(saved.reading.names).toEqual(['Invented New Title 新编题名','',''])
  expect(saved.reading.times).toEqual([0,0,0])
  expect(saved.reading.notes).toBeFalsy()
  expect(saved.reading.analysis).toBeFalsy()
  expect(screen.queryByRole('button',{name:'撤销',exact:true})).toBeNull()
})

it('stale clipboard read after unmount cannot persist obsolete run on remount',async()=>{
  cleanKeys()
  const page=render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const clip=mockDeferredClipboard()
  fireEvent.click(screen.getByRole('button',{name:'粘贴P1题名'}))
  page.unmount()
  await act(async()=>{clip.resolve('Stale Clipboard Title 旧剪贴板题名')})
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  expect(screen.getAllByPlaceholderText('阅读篇名').map(i=>i.value)).toEqual(['','',''])
})

it('stale clipboard read after another edit does not overwrite new input',async()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const clip=mockDeferredClipboard()
  fireEvent.click(screen.getByRole('button',{name:'粘贴P2题名'}))
  const inputs=()=>screen.getAllByPlaceholderText('阅读篇名')
  fireEvent.change(inputs()[1],{target:{value:'Typed While Waiting 输入中题名'}})
  await act(async()=>{clip.resolve('Stale Clipboard Title 旧剪贴板题名')})
  expect(inputs().map(i=>i.value)).toEqual(['','Typed While Waiting 输入中题名',''])
})

it('stale clipboard read after mode switch cannot write back to previous mode',async()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const clip=mockDeferredClipboard()
  fireEvent.click(screen.getByRole('button',{name:'粘贴P1题名'}))
  fireEvent.click(screen.getByRole('button',{name:'听力伴随'}))
  fireEvent.change(screen.getByPlaceholderText('听力第 1 段名称'),{target:{value:'Listening New Title 听力新题名'}})
  await act(async()=>{clip.resolve('Stale Clipboard Title 旧剪贴板题名')})
  expect(screen.getByPlaceholderText('听力第 1 段名称').value).toBe('Listening New Title 听力新题名')
  fireEvent.click(screen.getByRole('button',{name:'阅读伴随'}))
  expect(screen.getAllByPlaceholderText('阅读篇名').map(i=>i.value)).toEqual(['','',''])
})

it('second paste request supersedes first pending read for same field',async()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  let resolveFirst
  const first=new Promise(res=>{resolveFirst=res})
  const readText=vi.fn().mockImplementationOnce(()=>first).mockResolvedValue('Second Paste Title 第二次粘贴题名')
  Object.defineProperty(navigator,'clipboard',{value:{readText,writeText:vi.fn(async()=>{})},configurable:true})
  fireEvent.click(screen.getByRole('button',{name:'粘贴P1题名'}))
  fireEvent.click(screen.getByRole('button',{name:'粘贴P1题名'}))
  await screen.findByDisplayValue('Second Paste Title 第二次粘贴题名')
  await act(async()=>{resolveFirst('First Paste Title 第一次粘贴题名')})
  expect(screen.getAllByPlaceholderText('阅读篇名')[0].value).toBe('Second Paste Title 第二次粘贴题名')
})

it('empty clipboard result does not clear current input',async()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const inputs=()=>screen.getAllByPlaceholderText('阅读篇名')
  fireEvent.change(inputs()[0],{target:{value:'Invented Kept Title 保留题名'}})
  mockClipboard('')
  fireEvent.click(screen.getByRole('button',{name:'粘贴P1题名'}))
  await act(async()=>{})
  expect(inputs()[0].value).toBe('Invented Kept Title 保留题名')
  expect(document.activeElement).toBe(inputs()[0])
})

it('stale denied clipboard read after restart shows no hint',async()=>{
  cleanKeys()
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const clip=mockDeferredClipboard()
  fireEvent.click(screen.getByRole('button',{name:'粘贴P1题名'}))
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  await act(async()=>{clip.reject(Error('denied'))})
  expect(screen.queryByText(/Ctrl\+V/)).toBeNull()
  expect(screen.getAllByPlaceholderText('阅读篇名').map(i=>i.value)).toEqual(['','',''])
})

it('stale notes paste after restart and stale draft paste after task switch cannot write old fields',async()=>{
  cleanKeys()
  const seed={active:'reading',reading:{attemptId:'pair-stale-fields',names:[SOLAR],mins:45,times:[10,0,0],index:0,notes:'seed notes'}}
  seed.reading.names=[SOLAR,RIVER,MARKET]
  localStorage.setItem('pair.subjects.v1',JSON.stringify(seed))
  render(<MemoryRouter><PracticePlan/></MemoryRouter>)
  const notesClip=mockDeferredClipboard()
  fireEvent.click(screen.getByRole('button',{name:'粘贴笔记'}))
  fireEvent.click(screen.getByRole('button',{name:'重计并清空本次练习'}))
  fireEvent.change(screen.getByPlaceholderText('本套作答、分数和复盘笔记'),{target:{value:'New notes 新笔记'}})
  await act(async()=>{notesClip.resolve('Stale Notes 旧笔记')})
  expect(screen.getByPlaceholderText('本套作答、分数和复盘笔记').value).toBe('New notes 新笔记')
  fireEvent.click(screen.getByRole('button',{name:'作文伴随'}))
  const draftClip=mockDeferredClipboard()
  fireEvent.click(screen.getByRole('button',{name:'粘贴作文草稿'}))
  fireEvent.click(screen.getByRole('button',{name:/^Task 2/}))
  fireEvent.change(screen.getByLabelText('作文草稿'),{target:{value:'Typed task two draft 第二篇新草稿'}})
  await act(async()=>{draftClip.resolve('Stale Draft 旧草稿')})
  expect(screen.getByLabelText('作文草稿').value).toBe('Typed task two draft 第二篇新草稿')
  fireEvent.click(screen.getByRole('button',{name:/^Task 1/}))
  expect(screen.getByLabelText('作文草稿').value).toBe('')
})
