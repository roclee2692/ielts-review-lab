import {it,expect,vi} from 'vitest'
import {render,fireEvent} from '@testing-library/react'
import {Atlas,WordTable} from './WordAtlas.jsx'

const words=[{id:'ant',say:'ant',passed:true},{id:'red',say:'red',passed:false,wrong:'read',meaning:'红色',misses:1}]
it('ranks by misses and makes each letter selectable',()=>{
  const select=vi.fn()
  const ui=render(<Atlas words={words} letter="" select={select}/>)
  const first=ui.getAllByRole('button')[0]
  fireEvent.click(first)
  expect(select).toHaveBeenCalledWith('R')
  ui.unmount()
})
it('filters by earlier spelling and hands only visible words to training',()=>{
  const listen=vi.fn(),train=vi.fn(),toggle=vi.fn()
  const ui=render(<WordTable words={words} stars={[]} letters={['A','R']} category="常规" letter="" listen={listen} train={train} toggle={toggle}/>)
  fireEvent.change(ui.getByLabelText('搜索词表'),{target:{value:'read'}})
  fireEvent.click(ui.getByLabelText('朗读 red'))
  fireEvent.click(ui.getByLabelText('收藏 red'))
  fireEvent.click(ui.getByText('听写筛选结果 →'))
  expect(listen).toHaveBeenCalledWith(words[1])
  expect(toggle).toHaveBeenCalledWith('red')
  expect(train).toHaveBeenCalledWith([words[1]])
  ui.unmount()
})
