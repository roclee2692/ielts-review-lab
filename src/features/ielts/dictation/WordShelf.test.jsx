import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WordShelf from './WordShelf.jsx'

const fx = vi.hoisted(() => ({ bank: [], legacy: [] }))

vi.mock('./store.js', () => ({
  bankEntries: state => [
    ...fx.bank,
    ...(state.customWords || []).map(item => ({
      id: String(item.word || '').trim().toLowerCase(),
      word: String(item.word || '').trim(),
      meaning: item.meaning || '',
      custom: true,
    })),
  ],
}))
vi.mock('./LegacyView.jsx', () => ({
  legacyData: () => ({ entries: fx.legacy, rows: [], runs: [] }),
}))
vi.mock('./meaning.js', () => ({
  meaningFor: (_word, existing) => existing || '',
}))
vi.mock('./AccentButtons.jsx', () => ({
  AccentButtons: () => null,
  stopListening: () => {},
}))
vi.mock('./ListenBar.jsx', async () => {
  const React = await import('react')
  return {
    default: ({ entries }) => React.createElement(
      'div',
      { 'data-testid': 'listen-scope', 'data-words': entries.map(entry => entry.word).join(',') },
      entries.length,
    ),
  }
})

function createLab({ state = {}, ...methods } = {}) {
  const lab = {
    state: {
      customWords: [],
      favorites: [],
      rounds: [],
      queue: [],
      words: {},
      quarantine: {},
      ...state,
      settings: { meanings: {}, shelfWords: [], rate: 1, ...(state.settings || {}) },
    },
    importCustomWords: vi.fn(words => {
      const existing = new Set([
        ...fx.bank.map(entry => entry.id),
        ...fx.legacy.map(entry => entry.id || String(entry.word).toLowerCase()),
        ...lab.state.customWords.map(item => String(item.word || '').trim().toLowerCase()),
      ])
      const added = []
      for (const word of words) {
        const id = String(word).trim().toLowerCase()
        if (!id || existing.has(id)) continue
        existing.add(id)
        added.push({ word: String(word).trim(), meaning: '' })
      }
      lab.state = { ...lab.state, customWords: [...lab.state.customWords, ...added] }
      return added.length
    }),
    updateSettings: vi.fn(patch => {
      lab.state = { ...lab.state, settings: { ...lab.state.settings, ...patch } }
    }),
    notify: vi.fn(),
    toggleFavorite: vi.fn(),
    ...methods,
  }
  return lab
}

beforeEach(() => {
  localStorage.clear()
  fx.bank = []
  fx.legacy = []
})
afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('WordShelf 自选词', () => {
  it('keeps builtin and legacy members in 自选词, imports only novel words, and accounts for duplicates', () => {
    fx.bank = [
      { id: 'printers', word: 'printers', meaning: '打印机', custom: false },
      { id: 'savings', word: 'savings', meaning: '储蓄', custom: false },
    ]
    const onStart = vi.fn()
    const lab = createLab()
    const view = render(<WordShelf lab={lab} onStart={onStart} />)
    const details = view.container.querySelector('details.ws-import')
    details.open = true
    const textarea = screen.getByLabelText('粘贴添加自选词')
    fireEvent.change(textarea, { target: { value: 'dried, documentation, printers, articles, savings, campus radio, dried' } })
    fireEvent.click(screen.getByRole('button', { name: '添加自选词' }))

    expect(lab.importCustomWords).toHaveBeenCalledTimes(1)
    expect(lab.importCustomWords).toHaveBeenCalledWith(['dried', 'documentation', 'articles', 'campus radio'])
    expect(lab.updateSettings).toHaveBeenCalledWith({
      shelfWords: ['dried', 'documentation', 'printers', 'articles', 'savings', 'campus radio'],
    })
    expect(screen.getByLabelText('来源').value).toBe('custom')
    expect(screen.getByRole('option', { name: '自选词 · 6' })).toBeTruthy()
    expect(details.open).toBe(false)
    expect(screen.getByLabelText('粘贴添加自选词').value).toBe('')
    const rows = [...view.container.querySelectorAll('.ws-row')]
    expect(rows).toHaveLength(6)
    expect(rows.map(row => row.querySelector('.ws-word').textContent).sort()).toEqual(
      ['articles', 'campus radio', 'documentation', 'dried', 'printers', 'savings'].sort(),
    )
    expect(screen.getByText('打印机')).toBeTruthy()
    expect(screen.getByText('储蓄')).toBeTruthy()
    const [message, tone] = lab.notify.mock.calls.at(-1)
    expect(tone).toBe('success')
    expect(message).toContain('新增导入 4 个')
    expect(message).toContain('已有 2 个')
    expect(message).toContain('重复 1 个')
    expect(screen.getByRole('button', { name: '开始训练' }).textContent).toContain('开始 · 6 词')
    expect(screen.getByTestId('listen-scope').textContent).toBe('6')
    fireEvent.click(screen.getByRole('button', { name: '开始训练' }))
    const [started, mode] = onStart.mock.calls[0]
    expect(started.map(entry => entry.word).sort()).toEqual(
      ['articles', 'campus radio', 'documentation', 'dried', 'printers', 'savings'].sort(),
    )
    expect(mode).toBe('练习')
  })

  it('retains legacy membership, existing meanings, and current selection without duplicates', () => {
    fx.bank = [{ id: 'printers', word: 'printers', meaning: '打印机', custom: false }]
    fx.legacy = [{ id: 'savings', word: 'savings', meaning: '储蓄' }]
    const lab = createLab({
      state: {
        settings: { shelfWords: ['printers'] },
        customWords: [{ word: 'dried', meaning: '干燥的' }],
      },
    })
    const view = render(<WordShelf lab={lab} initial={{ selected: ['printers'] }} />)
    const details = view.container.querySelector('details.ws-import')
    details.open = true
    fireEvent.change(screen.getByLabelText('粘贴添加自选词'), { target: { value: 'dried, savings, printers, DRIED' } })
    fireEvent.click(screen.getByRole('button', { name: '添加自选词' }))

    expect(lab.importCustomWords).not.toHaveBeenCalled()
    expect(lab.updateSettings).toHaveBeenCalledWith({ shelfWords: ['printers', 'dried', 'savings'] })
    expect(screen.getByLabelText('来源').value).toBe('custom')
    expect(view.container.querySelectorAll('.ws-row')).toHaveLength(3)
    expect(screen.getByText('打印机')).toBeTruthy()
    expect(screen.getByText('储蓄')).toBeTruthy()
    expect(screen.getByText('干燥的')).toBeTruthy()
    expect(view.container.querySelector('input[aria-label="选择 printers"]').checked).toBe(true)
    expect(screen.getByRole('button', { name: '开始训练' }).textContent).toContain('开始 · 1 词')
    expect(screen.getByTestId('listen-scope').textContent).toBe('1')
    expect(lab.notify.mock.calls.at(-1)[0]).toContain('新增导入 0 个')
    expect(lab.notify.mock.calls.at(-1)[0]).toContain('已有 3 个')
  })

  it('keeps 109 selected words, training count, and listen scope consistent while paginating', () => {
    fx.bank = Array.from({ length: 109 }, (_, i) => {
      const word = `word${String(i).padStart(3, '0')}`
      return { id: word, word, meaning: '', custom: false }
    })
    const lab = createLab({ state: { words: { word000: { paused: true } } } })
    const view = render(<WordShelf lab={lab} />)
    fireEvent.click(screen.getByRole('button', { name: '全选结果' }))

    expect(screen.getByText('已选 109 词 · 已排除暂停或隔离词')).toBeTruthy()
    expect(screen.getByRole('option', { name: '已选 109' })).toBeTruthy()
    expect(screen.getByLabelText('本次训练 108 词')).toBeTruthy()
    expect(screen.getByRole('button', { name: '开始训练' }).textContent).toContain('开始 · 108 词')
    expect(screen.getByTestId('listen-scope').textContent).toBe('108')

    const search = screen.getByLabelText('搜索')
    search.focus()
    const list = view.container.querySelector('.ws-list')
    list.scrollTop = 180
    fireEvent.click(screen.getByRole('button', { name: '下一页' }))

    expect(screen.getByText('第 2 / 6 页')).toBeTruthy()
    expect(view.container.querySelector('.ws-list').scrollTop).toBe(0)
    expect(document.activeElement).toBe(search)
    expect(screen.getByRole('option', { name: '已选 109' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '开始训练' }).textContent).toContain('开始 · 108 词')
    expect(screen.getByTestId('listen-scope').textContent).toBe('108')
  })

  it('honors explicit initial order, count, and page index', () => {
    const words = Array.from({ length: 25 }, (_, i) => `item${String(i + 1).padStart(2, '0')}`)
    const lab = createLab({ state: { settings: { shelfWords: words } } })
    const view = render(<WordShelf lab={lab} initial={{ source: 'custom', order: 'alpha', count: '10', page: 2 }} />)

    expect(screen.getByLabelText('来源').value).toBe('custom')
    expect(screen.getByLabelText('训练数量').value).toBe('10')
    expect(screen.getByText('第 2 / 2 页')).toBeTruthy()
    const names = [...view.container.querySelectorAll('.ws-word')].map(node => node.textContent)
    expect(names).toEqual(words.slice(20))
    expect(screen.getByRole('button', { name: '开始训练' }).textContent).toContain('开始 · 10 词')
    expect(screen.getByTestId('listen-scope').textContent).toBe('10')
  })
})
