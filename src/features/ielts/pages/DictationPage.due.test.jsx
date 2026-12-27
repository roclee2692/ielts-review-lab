import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// 只测隔日盲测路由（?drill=due）：上下文给空记录，Dictation Lab 桩掉做对照。
vi.mock('../context/IeltsContext.jsx', () => ({
  useIelts: () => ({ records: [], allRecords: [] }),
}))
vi.mock('../dictation/DictationLab.jsx', () => ({ default: () => <div data-testid="dictation-lab" /> }))

import DictationPage from './DictationPage.jsx'

const speak = vi.fn()
const seedRow = (word, at) => ({
  id: word, word, key: word, value: word.slice(0, -1) + 'x', finish: 3000, limit: 9000,
  mode: '练习', book: true, plays: 1, at, edits: 0, clean: false, correct: false,
})
const seed = rows => localStorage.setItem('irl-speed-dictation-v1', JSON.stringify({
  rows, words: {}, runs: rows.length ? [{ source: '错题本', at: rows[0].at, mode: '练习', offset: 0, count: rows.length }] : [],
}))

const renderAt = path => render(<MemoryRouter initialEntries={[path]}><DictationPage /></MemoryRouter>)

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

describe('隔日盲测路由（?drill=due）', () => {
  it('due 路由进入到期专用盲测面板：测试模式已选中，无词库/词表/首字母入口，未到期与到期词面都不泄露', () => {
    seed([seedRow('meadow', Date.now() - 86401000), seedRow('clock', Date.now())])
    const page = renderAt('/ielts/dictation?drill=due')
    try {
      expect(screen.queryByTestId('dictation-lab')).toBeNull()
      expect(screen.getByRole('button', { name: '测试', exact: true }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByText(/盲测随机播放一遍/)).toBeTruthy()
      expect(screen.queryByLabelText('训练词库')).toBeNull()
      expect(screen.queryByLabelText('错题首字母')).toBeNull()
      expect(screen.queryByRole('button', { name: '隔天复测' })).toBeNull()
      expect(screen.queryByText('单词表')).toBeNull()
      expect(screen.queryByText(/经典听写 · 键盘听写/)).toBeNull()
      expect(screen.queryByText(/查看错题列表/)).toBeNull()
      const text = document.querySelector('main')?.textContent ?? document.body.textContent
      expect(text).not.toMatch(/meadow|medow|clock/)
      expect(screen.getByText(/随机开始 · 1 词/)).toBeTruthy()
    } finally { page.unmount() }
  })

  it('没有到期词时给出自然出口：提示为空并提供返回入口', () => {
    seed([seedRow('clock', Date.now())])
    const page = renderAt('/ielts/dictation?drill=due')
    try {
      expect(screen.getByRole('status').textContent).toContain('现在没有到期词')
      expect(screen.getByRole('link', { name: '返回今日' }).getAttribute('href')).toBe('/ielts')
    } finally { page.unmount() }
  })

  it('不带 drill 仍渲染 Dictation Lab，正常路径不变', () => {
    seed([seedRow('meadow', Date.now() - 86401000)])
    const page = renderAt('/ielts/dictation')
    try {
      expect(screen.getByTestId('dictation-lab')).toBeTruthy()
    } finally { page.unmount() }
  })
})
