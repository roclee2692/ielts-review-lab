import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StrictMode } from 'react'

// 只测经典键盘听写本身：上下文给空记录，快速连续听写桩掉（不在本测试范围）。
vi.mock('../context/IeltsContext.jsx', () => ({
  useIelts: () => ({ records: [], allRecords: [] }),
}))
vi.mock('./SpeedDictation.jsx', () => ({ default: () => null }))

import ClassicDictationPage from './ClassicDictationPage.jsx'
import { DICTATION_SETTINGS_KEY, buildFrequentWords, nextIndexAfter } from '../domain/dictationSession.js'

const speak = vi.fn()
const renderPage = () => render(<MemoryRouter initialEntries={['/ielts/dictation']}><ClassicDictationPage /></MemoryRouter>)
// 与应用挂载方式一致：StrictMode（挂载→卸载→重挂），复现真实环境。
const renderPageStrict = () => render(
  <StrictMode><MemoryRouter initialEntries={['/ielts/dictation']}><ClassicDictationPage /></MemoryRouter></StrictMode>,
)

beforeEach(() => {
  localStorage.clear()
  speak.mockClear()
  vi.stubGlobal('speechSynthesis', {
    cancel: vi.fn(),
    speak,
    getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true, default: true }],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
})

describe('词源与推进的纯函数', () => {
  it('buildFrequentWords 只收跨两册以上的词，按跨册数排前并限量', () => {
    const words = buildFrequentWords({ rare: [[4], []], rain: [[4, 5], []], tax: [[6, 15, 21], ['金融与银行']] }, 2)
    expect(words.map(w => w.id)).toEqual(['tax', 'rain'])
    expect(words[0]).toMatchObject({ say: 'tax', key: 'tax', source: '高频词库 · 金融与银行' })
    expect(words[1].source).toBe('高频词库')
  })

  it('nextIndexAfter 到队尾返回 null：明确结束，不再回绕', () => {
    expect(nextIndexAfter(0, 3)).toBe(1)
    expect(nextIndexAfter(2, 3)).toBeNull()
    expect(nextIndexAfter(0, 0)).toBeNull()
  })
})

describe('经典键盘听写页面', () => {
  it('顶部有快速连续听写入口，经典区可见词源三选与开始/继续', () => {
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: true, source: 'mistakes' }))
    localStorage.setItem('irl-dictation-session-v1', JSON.stringify({
      version: 1, index: 1, session: { right: 1, wrong: 0 }, wrongIds: [],
      queue: [{ id: 'rain', say: 'rain', key: 'rain' }, { id: 'snow', say: 'snow', key: 'snow' }],
      source: 'mistakes',
    }))
    renderPage()
    expect(screen.getByLabelText('快速连续听写')).toBeTruthy()
    expect(screen.getByText('经典听写 · 键盘听写')).toBeTruthy()
    const source = screen.getByLabelText('听写词源')
    expect(source.options).toHaveLength(3)
    expect(screen.getByText('开始练习')).toBeTruthy()
    expect(screen.getByText(/继续上次 · 2\/2/)).toBeTruthy()
  })

  it('练完的快照不算中断：不出现继续入口，也不出现“上次练到一半”', () => {
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: true, source: 'mistakes' }))
    localStorage.setItem('irl-dictation-session-v1', JSON.stringify({
      version: 1, index: 1, session: { right: 1, wrong: 1 }, wrongIds: ['snow'], ended: true,
      queue: [{ id: 'rain', say: 'rain', key: 'rain' }, { id: 'snow', say: 'snow', key: 'snow' }],
      source: 'mistakes',
    }))
    renderPage()
    expect(screen.queryByText(/继续上次/)).toBeNull()
    expect(screen.queryByText('上次练到一半')).toBeNull()
    expect(screen.getByText('开始练习')).toBeTruthy()
  })

  it('自选词源：回车一次提交即自动前进并播放，上一词结果与差异对照保留，最后一词明确结束', () => {
    vi.useFakeTimers()
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: true, source: 'custom', customText: 'rain\nsnow' }))
    const page = renderPage()
    const advance = ms => act(() => vi.advanceTimersByTime(ms))
    try {
      fireEvent.click(screen.getByText('开始练习'))
      advance(100)
      expect(screen.getByText('1 / 2')).toBeTruthy()
      expect(document.activeElement).toBe(screen.getByLabelText('听写答案'))
      expect(speak).toHaveBeenCalledTimes(1)

      const field = screen.getByLabelText('听写答案')
      fireEvent.change(field, { target: { value: 'rain' } })
      fireEvent.keyDown(field, { key: 'Enter' })
      advance(100)
      // 回车一次：判分、自动进入下一词、自动播放、焦点保持；上一词结果留在页面上。
      expect(screen.getByText('2 / 2')).toBeTruthy()
      expect(speak).toHaveBeenCalledTimes(2)
      expect(screen.getByLabelText('听写答案')).toBe(document.activeElement)
      expect(screen.getByText(/上一词 · 对了：rain/)).toBeTruthy()
      expect(screen.getByLabelText('听写答案').value).toBe('')
      expect(JSON.parse(localStorage.getItem('irl-dictation-session-v1')).index).toBe(1)

      // 第二词答错：差异对照可见、错因可改；已是最后一个词，明确结束不回绕。
      fireEvent.change(screen.getByLabelText('听写答案'), { target: { value: 'snx' } })
      fireEvent.keyDown(screen.getByLabelText('听写答案'), { key: 'Enter' })
      expect(screen.getByText('练习结束')).toBeTruthy()
      expect(screen.getByText(/应为：snow/)).toBeTruthy()
      expect(screen.getByLabelText('答案对照').textContent).toContain('snow')
      expect(screen.getByLabelText('确认错因（可再改）')).toBeTruthy()
      expect(screen.getByText(/回练错词 · 1/)).toBeTruthy()
      // 明确结束：输入框收起，不再回绕到第一个词。
      expect(screen.queryByLabelText('听写答案')).toBeNull()
      expect(screen.getByText('2 / 2')).toBeTruthy()
    } finally {
      page.unmount()
      vi.useRealTimers()
    }
  })

  it('开始时队列被钉住：本轮中途改自选词不影响本轮队列', () => {
    vi.useFakeTimers()
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: false, source: 'custom', customText: 'rain\nsnow' }))
    const page = renderPage()
    try {
      fireEvent.click(screen.getByText('开始练习'))
      expect(screen.getByText('1 / 2')).toBeTruthy()
      // 中途往自选词里加一个新词：本轮仍是原来的 2 个词。
      fireEvent.change(screen.getByLabelText('自己加词'), { target: { value: 'rain\nsnow\nwind' } })
      expect(screen.getByText('1 / 2')).toBeTruthy()
      fireEvent.change(screen.getByLabelText('听写答案'), { target: { value: 'rain' } })
      fireEvent.keyDown(screen.getByLabelText('听写答案'), { key: 'Enter' })
      expect(screen.getByText('2 / 2')).toBeTruthy()
      // 中途加词没有进入本轮队列：第二词还是 snow，判分结果也是对照 snow 的。
      expect(screen.getByText(/上一词 · 对了：rain/)).toBeTruthy()
      fireEvent.change(screen.getByLabelText('听写答案'), { target: { value: 'snx' } })
      fireEvent.keyDown(screen.getByLabelText('听写答案'), { key: 'Enter' })
      expect(screen.getByText('练习结束')).toBeTruthy()
      expect(screen.getByText(/应为：snow/)).toBeTruthy()
    } finally {
      page.unmount()
      vi.useRealTimers()
    }
  })

  it('一轮结束后：快照清除、可重选词源，换词源回到开始前的状态', () => {
    vi.useFakeTimers()
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: false, source: 'custom', customText: 'rain' }))
    const page = renderPage()
    try {
      fireEvent.click(screen.getByText('开始练习'))
      expect(screen.getByText('1 / 1')).toBeTruthy()
      // 进行中：快照在存。
      expect(JSON.parse(localStorage.getItem('irl-dictation-session-v1')).index).toBe(0)
      fireEvent.change(screen.getByLabelText('听写答案'), { target: { value: 'xxx' } })
      fireEvent.keyDown(screen.getByLabelText('听写答案'), { key: 'Enter' })
      expect(screen.getByText('练习结束')).toBeTruthy()
      // 结束即清快照：刷新回来不会被当成“上次练到一半”。
      expect(localStorage.getItem('irl-dictation-session-v1')).toBeNull()
      // 结束后词源可选：换一个词源就回到开始前状态，可用新词源重新开始。
      expect(screen.getByLabelText('听写词源')).toHaveProperty('disabled', false)
      fireEvent.change(screen.getByLabelText('自己加词'), { target: { value: 'rain\nsnow\nwind' } })
      fireEvent.change(screen.getByLabelText('听写词源'), { target: { value: 'custom' } })
      expect(screen.getByText('开始练习')).toBeTruthy()
      fireEvent.click(screen.getByText('开始练习'))
      expect(screen.getByText('1 / 3')).toBeTruthy()
    } finally {
      page.unmount()
      vi.useRealTimers()
    }
  })

  it('回练错词：本轮对错计数清零后重新开始', () => {
    vi.useFakeTimers()
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: false, source: 'custom', customText: 'rain\nsnow' }))
    const page = renderPage()
    try {
      fireEvent.click(screen.getByText('开始练习'))
      fireEvent.change(screen.getByLabelText('听写答案'), { target: { value: 'xxx' } })
      fireEvent.keyDown(screen.getByLabelText('听写答案'), { key: 'Enter' })
      fireEvent.change(screen.getByLabelText('听写答案'), { target: { value: 'yyy' } })
      fireEvent.keyDown(screen.getByLabelText('听写答案'), { key: 'Enter' })
      expect(screen.getByText('练习结束')).toBeTruthy()
      expect(screen.getByText(/错 2/)).toBeTruthy()
      fireEvent.click(screen.getByText(/回练错词 · 2/))
      // 回练是一轮新的练习：计数清零，不再带着上一轮的对错。
      expect(screen.getByText('1 / 2')).toBeTruthy()
      expect(screen.getByText(/对 0 · 错 0/)).toBeTruthy()
    } finally {
      page.unmount()
      vi.useRealTimers()
    }
  })

  it('陈旧快照里的无效队列不当作“继续上次”：全坏项时不出现继续入口', () => {
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: true, source: 'mistakes' }))
    localStorage.setItem('irl-dictation-session-v1', JSON.stringify({
      version: 1, index: 1, session: { right: 0, wrong: 0 }, wrongIds: [],
      // 历史 baseList bug 存进来的嵌套数组 + 空白项，revive 后一个不剩。
      queue: [['nested'], { say: '  ' }, null],
      source: 'mistakes',
    }))
    renderPage()
    expect(screen.queryByText(/继续上次/)).toBeNull()
    expect(screen.queryByText('上次练到一半')).toBeNull()
    expect(screen.getByText('开始练习')).toBeTruthy()
  })

  it('快照队列混合有效与无效项：按 revive 后的有效词数显示进度', () => {
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: true, source: 'mistakes' }))
    localStorage.setItem('irl-dictation-session-v1', JSON.stringify({
      version: 1, index: 0, session: { right: 0, wrong: 0 }, wrongIds: [],
      queue: [{ id: 'rain', say: 'rain', key: 'rain' }, ['nested'], { say: ' ' }],
      source: 'mistakes',
    }))
    renderPage()
    expect(screen.getByText(/继续上次 · 1\/1/)).toBeTruthy()
  })

  it('没有任何记录时也能直接敲键盘加词开始：空态里就有输入框', () => {
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: true, source: 'mistakes' }))
    renderPage()
    expect(screen.getByText('这个词源还没有要练的词')).toBeTruthy()
    const quickAdd = screen.getByLabelText('快速自己加词')
    expect(screen.getByText('开始练习')).toHaveProperty('disabled', true)
    fireEvent.change(quickAdd, { target: { value: 'rain\nsnow' } })
    // 敲进去的词立即进入默认词源，“开始练习”随之可用。
    expect(screen.getByText('开始练习')).toHaveProperty('disabled', false)
    expect(screen.queryByText('这个词源还没有要练的词')).toBeNull()
  })

  it('StrictMode 下（与应用挂载一致）：开始即自动聚焦播放，回车后下一词照样聚焦播放', () => {
    vi.useFakeTimers()
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: true, source: 'custom', customText: 'rain\nsnow' }))
    const page = renderPageStrict()
    const advance = ms => act(() => vi.advanceTimersByTime(ms))
    try {
      // StrictMode 首次渲染即卸载重挂，存活标记必须被 effect 置回 true，
      // 否则之后所有 later()（聚焦/播放）都被吞掉。
      fireEvent.click(screen.getByText('开始练习'))
      advance(100)
      expect(screen.getByText('1 / 2')).toBeTruthy()
      expect(document.activeElement).toBe(screen.getByLabelText('听写答案'))
      expect(speak).toHaveBeenCalledTimes(1)

      // 回车一次提交：自动进入下一词，焦点与播放都要正常。
      fireEvent.change(screen.getByLabelText('听写答案'), { target: { value: 'rain' } })
      fireEvent.keyDown(screen.getByLabelText('听写答案'), { key: 'Enter' })
      advance(100)
      expect(screen.getByText('2 / 2')).toBeTruthy()
      expect(speak).toHaveBeenCalledTimes(2)
      expect(document.activeElement).toBe(screen.getByLabelText('听写答案'))
    } finally {
      page.unmount()
      vi.useRealTimers()
    }
  })

  it('快捷键避让：焦点在快速连续听写区域时不触发经典听写的 Alt 快捷键', () => {
    vi.useFakeTimers()
    localStorage.setItem(DICTATION_SETTINGS_KEY, JSON.stringify({ accent: 'en-US', rate: 0.85, autoplay: false, source: 'custom', customText: 'rain' }))
    const page = renderPage()
    const advance = ms => act(() => vi.advanceTimersByTime(ms))
    try {
      fireEvent.click(screen.getByText('开始练习'))
      advance(100)
      const field = screen.getByLabelText('听写答案')
      // 经典听写进行中：Alt+R 重听当前词，正常生效。
      fireEvent.keyDown(field, { key: 'r', code: 'KeyR', altKey: true })
      expect(speak).toHaveBeenCalledTimes(1)
      // 焦点落在快速连续听写区域（那里有自己的 Alt+R）：全局快捷键让路，不再重复播放。
      fireEvent.keyDown(screen.getByLabelText('快速连续听写'), { key: 'r', code: 'KeyR', altKey: true })
      expect(speak).toHaveBeenCalledTimes(1)
      // 本轮练完（明确结束）后同样不占全局快捷键。
      fireEvent.change(field, { target: { value: 'xxx' } })
      fireEvent.keyDown(field, { key: 'Enter' })
      expect(screen.getByText('练习结束')).toBeTruthy()
      fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR', altKey: true })
      expect(speak).toHaveBeenCalledTimes(1)
    } finally {
      page.unmount()
      vi.useRealTimers()
    }
  })
})
