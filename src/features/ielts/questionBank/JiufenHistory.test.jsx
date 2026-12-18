import {it,expect,vi} from 'vitest'
import {render,screen,fireEvent} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'

it('distinguishes partial history from verified wrong question numbers',async()=>{
  const sample={days:{'2026-01-01':3},questions:30,rows:[
    ['2026-01-01','10:00','听力','Fixture A',50],
    ['2026-01-01','11:00','阅读','Fixture B',90,[4]]
  ]}
  const postMessage=vi.fn(async msg=>msg.op==='jiufenHistory'?JSON.stringify(sample):'已进入答题回顾')
  vi.stubGlobal('webkit',{messageHandlers:{bank:{postMessage}}})
  try{
    const {default:Page}=await import('./JiufenHistory.jsx')
    render(<MemoryRouter><Page/></MemoryRouter>)
    expect(await screen.findByText(/已读取 2 篇成绩/)).toBeTruthy()
    expect(screen.getByText('错题号待核对')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('只看已核对的错题'))
    expect(screen.queryByText(/Fixture A/)).toBeNull()
    expect(screen.getByText(/Q4/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Fixture B 复盘分析'),{target:{value:'check paraphrase'}})
    expect(localStorage.getItem('pair.jiufen.v1')).toContain('check paraphrase')
    fireEvent.click(screen.getByText('复制给 AI'))
    const copied=postMessage.mock.calls.find(([m])=>m.op==='copyTitle')[0].text
    expect(copied).toContain('Q4')
    expect(copied).toContain('check paraphrase')
    expect(copied).not.toContain('Fixture A')
    fireEvent.click(screen.getByText(/打开本次解析/))
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(postMessage).toHaveBeenCalledWith({op:'jiufenReview',date:'2026-01-01',time:'11:00',subject:'阅读',title:'Fixture B'})
  }finally{localStorage.removeItem('pair.jiufen.v1');vi.unstubAllGlobals()}
})
