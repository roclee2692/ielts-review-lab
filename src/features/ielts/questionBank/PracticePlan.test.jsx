import {it,expect} from 'vitest'
import {render,screen,fireEvent} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'
import PracticePlan from './PracticePlan.jsx'
import {getExamSessionEngine,resetExamSessionEngine} from '../exam/ExamSessionEngine.js'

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
    const title='Seeing In The Sea V2 海中视觉（版本二）'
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
