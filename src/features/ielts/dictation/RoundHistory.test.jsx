import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RoundHistory from './RoundHistory.jsx'

vi.mock('./meaning.js', () => ({ meaningFor: word => `中:${word}` }))
vi.mock('./AccentButtons.jsx', () => ({
  AccentButtons: ({ word, rate }) => <div data-testid="accents">{`${word}@${rate}`}</div>,
}))
vi.mock('./ListenBar.jsx', () => ({
  default: ({ entries, rate }) => <div data-testid="listen">{`${entries.map(entry => entry.word).join('|')}@${rate}`}</div>,
}))

const renderHistory = (lab, onStart = vi.fn()) => render(
  <div className="dlab">
    <RoundHistory lab={lab} onStart={onStart} />
  </div>,
)

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

const labWith = (rounds, activeRound = null, rate = 0.85) => ({
  state: { rounds },
  activeRound,
  settings: { rate },
})

const round = (id, no, at, items, extra = {}) => ({
  id,
  no,
  at,
  stage: 'settled',
  mode: 'practice',
  origin: 'initial',
  items,
  ...extra,
})

describe('RoundHistory', () => {
  it('shows settled lab rounds and settled active round latest first, and ignores a live active round', () => {
    const older = round('r1', 1, Date.UTC(2025, 0, 1, 8, 0), [
      { wordId: 'apple', word: 'apple', meaning: '苹果', resolved: true, firstCorrect: true, firstAnswer: 'apple', plays: 1, answerMs: 1200, budgetMs: 7000, firstKeyMs: 400, edits: 0, resolvedAt: Date.UTC(2025, 0, 1, 8, 0, 2) },
      { wordId: 'berry', word: 'berry', meaning: '浆果', resolved: true, firstCorrect: false, corrected: true, firstAnswer: 'berrry', plays: 2, answerMs: 3000, budgetMs: 7000, edits: 2, resolvedAt: Date.UTC(2025, 0, 1, 8, 0, 5) },
    ])
    const settled = round('r2', 2, Date.UTC(2025, 0, 2, 8, 0), [
      { wordId: 'cat', word: 'cat', meaning: '猫', resolved: true, firstCorrect: true, expired: true, firstAnswer: 'cat', plays: 1, answerMs: 8000, budgetMs: 7000, resolvedAt: Date.UTC(2025, 0, 2, 8, 0, 3) },
      { wordId: 'dog', word: 'dog', meaning: '狗', resolved: true, firstCorrect: false, corrected: false, skipped: true, firstAnswer: '', plays: 0, budgetMs: 7000, resolvedAt: Date.UTC(2025, 0, 2, 8, 0, 5) },
      { wordId: 'egg', word: 'egg', meaning: '蛋', resolved: false, draft: 'eg', plays: 1, budgetMs: 7000 },
    ])
    const { rerender, container } = renderHistory(labWith([older], settled, 0.9))

    const select = screen.getByLabelText('选择历史轮次')
    const options = within(select).getAllByRole('option')
    expect(options).toHaveLength(2)
    expect(options[0].textContent).toMatch(/^第 2 轮 · 练习 · .* · 3 词$/)
    expect(screen.getByText('中:cat')).toBeTruthy()
    const dogRow = screen.getByLabelText('选择 dog').closest('tr')
    expect(within(dogRow).getByText('跳过')).toBeTruthy()
    expect(within(dogRow).queryByText('未答')).toBeNull()
    const eggRow = screen.getByLabelText('选择第 3 个未练词').closest('tr')
    expect(within(eggRow).getByText('未练')).toBeTruthy()
    expect(within(eggRow).queryByText('未答')).toBeNull()
    expect(screen.queryByText('egg')).toBeNull()
    expect(screen.queryByText('中:egg')).toBeNull()

    fireEvent.change(select, { target: { value: options[1].value } })
    expect(screen.getByText('中:apple')).toBeTruthy()
    const berryRow = screen.getByLabelText('选择 berry').closest('tr')
    expect(within(berryRow).getByText('订正')).toBeTruthy()
    expect(within(berryRow).getByText('berrry')).toBeTruthy()
    expect(within(berryRow).getByText('中:berry')).toBeTruthy()
    const details = [...container.querySelectorAll('details')]
    expect(details.length).toBeGreaterThan(0)
    expect(details.every(item => !item.open)).toBe(true)

    const live = round('r3', 3, Date.UTC(2025, 0, 3, 8, 0), [
      { wordId: 'liveword', word: 'liveword', resolved: false },
    ], { stage: 'answering' })
    rerender(<div className="dlab"><RoundHistory lab={labWith([older], live, 0.9)} onStart={vi.fn()} /></div>)
    expect(screen.queryByText('liveword')).toBeNull()
    expect(within(screen.getByLabelText('选择历史轮次')).getAllByRole('option')).toHaveLength(1)
  })

  it('reads legacy rows/runs via offsets and optional keyboard history, masking unsubmitted originals as 未练', () => {
    localStorage.setItem('irl-speed-dictation-v1', JSON.stringify({
      rows: [
        { id: 'apple', word: 'apple', correct: true, value: 'apple', plays: 1, first: 500, finish: 1200, limit: 7000, edits: 0, at: 1001, mode: '练习' },
        { id: 'berry', word: 'berry', correct: false, value: 'berrry', firstWrong: 'berrry', plays: 2, first: 600, finish: 3000, limit: 7000, edits: 2, at: 1002, mode: '练习' },
        { id: 'cherry', word: 'cherry', correct: false, value: '', expired: true, plays: 1, first: 100, finish: 7000, limit: 7000, edits: 0, at: 1003, mode: '练习' },
      ],
      runs: [{
        at: 9000,
        source: 'fake-run',
        mode: '练习',
        offset: 0,
        count: 4,
        items: [
          { say: 'apple', id: 'apple', key: 'apple' },
          { say: 'berry', id: 'berry', key: 'berry' },
          { say: 'cherry', id: 'cherry', key: 'cherry' },
          { say: 'date', id: 'date', key: 'date' },
        ],
      }],
    }))
    localStorage.setItem('irl-ielts-dictation', JSON.stringify({
      version: 1,
      words: {
        echo: { attempts: 2, correct: 1, streak: 1, lastAt: 12000 },
        fox: { attempts: 1, correct: 0, streak: 0, lastAt: 11000 },
      },
    }))
    renderHistory(labWith([], null, 0.8))

    const select = screen.getByLabelText('选择历史轮次')
    const options = within(select).getAllByRole('option')
    expect(options.map(option => option.textContent)).toEqual([
      expect.stringMatching(/^键盘听写 · 历史 · .* · 2 词$/),
      expect.stringMatching(/^旧听写 · 第 1 轮 · 练习 · fake-run · .* · 4 词$/),
    ])
    fireEvent.change(select, { target: { value: options[1].value } })

    expect(screen.getByTestId('listen').textContent).toBe('apple|berry|cherry@0.8')
    expect(screen.queryByLabelText('选择 date')).toBeNull()
    expect(screen.queryByText('date')).toBeNull()
    expect(screen.queryByText('中:date')).toBeNull()
    const dateRow = screen.getByLabelText('选择第 4 个未练词').closest('tr')
    expect(within(dateRow).getByText('未练')).toBeTruthy()
    expect(within(dateRow).queryByText('未答')).toBeNull()
    expect(within(dateRow).getAllByText('—').length).toBeGreaterThan(0)
    expect(within(screen.getByLabelText('选择 berry').closest('tr')).getByText('错')).toBeTruthy()
    expect(within(screen.getByLabelText('选择 cherry').closest('tr')).getByText('超时')).toBeTruthy()
    expect(screen.getByLabelText('选择 berry').closest('tr').querySelector('.rh-plays').textContent).toBe('2 遍')
    expect(screen.getByLabelText('选择 apple').closest('tr').querySelector('.rh-time').textContent).toBe('1.20s')

    fireEvent.change(select, { target: { value: options[0].value } })
    expect(within(screen.getByLabelText('选择 echo').closest('tr')).getByText('订正')).toBeTruthy()
    expect(within(screen.getByLabelText('选择 fox').closest('tr')).getByText('错')).toBeTruthy()
    expect(screen.getByText('对 1/2 · 错 1')).toBeTruthy()
  })

  it('filters, selects, dedupes entries in order and starts with the chosen Chinese mode', () => {
    localStorage.setItem('irl-speed-dictation-v1', JSON.stringify({
      rows: [
        { id: 'apple', word: 'apple', correct: true, value: 'apple', plays: 1, first: 500, finish: 1200, limit: 7000, edits: 0, at: 1001, mode: '练习' },
        { id: 'berry', word: 'berry', correct: false, value: 'berrry', firstWrong: 'berrry', plays: 2, first: 600, finish: 3000, limit: 7000, edits: 2, at: 1002, mode: '练习' },
        { id: 'cherry', word: 'cherry', correct: false, value: '', expired: true, plays: 1, first: 100, finish: 7000, limit: 7000, edits: 0, at: 1003, mode: '练习' },
        { id: 'apple', word: 'apple', correct: false, value: 'appel', firstWrong: 'appel', plays: 2, first: 500, finish: 2100, limit: 7000, edits: 1, at: 1004, mode: '练习' },
      ],
      runs: [{
        at: 9000,
        source: 'fake-run',
        mode: '练习',
        offset: 0,
        count: 4,
        items: [
          { say: 'apple', id: 'apple', key: 'apple' },
          { say: 'berry', id: 'berry', key: 'berry' },
          { say: 'cherry', id: 'cherry', key: 'cherry' },
          { say: 'date', id: 'date', key: 'date' },
        ],
      }],
    }))
    const onStart = vi.fn()
    renderHistory(labWith([], null, 0.85), onStart)

    expect(screen.getByTestId('listen').textContent).toBe('apple|berry|cherry@0.85')
    expect(screen.getAllByTestId('accents').map(el=>el.textContent)).toContain('apple@0.85')
    expect(screen.queryByRole('button', { name: '只练跳过' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^错词/ }))
    expect(screen.queryByText('date')).toBeNull()
    expect(screen.getByText('berry')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '原组再练' }))
    expect(onStart).toHaveBeenLastCalledWith([
      { id: 'apple', word: 'apple', meaning: '中:apple', category: '' },
      { id: 'berry', word: 'berry', meaning: '中:berry', category: '' },
      { id: 'cherry', word: 'cherry', meaning: '中:cherry', category: '' },
      { id: 'date', word: 'date', meaning: '中:date', category: '' },
    ], '练习')

    fireEvent.click(screen.getByRole('button', { name: '只练错词' }))
    expect(onStart).toHaveBeenLastCalledWith([
      { id: 'berry', word: 'berry', meaning: '中:berry', category: '' },
      { id: 'apple', word: 'apple', meaning: '中:apple', category: '' },
    ], '练习')

    fireEvent.click(screen.getByRole('button', { name: /^超时/ }))
    fireEvent.click(screen.getByRole('button', { name: '只练超时' }))
    expect(onStart).toHaveBeenLastCalledWith([
      { id: 'cherry', word: 'cherry', meaning: '中:cherry', category: '' },
    ], '练习')

    fireEvent.click(screen.getByRole('button', { name: /^全部/ }))
    fireEvent.click(screen.getByLabelText('选择第 4 个未练词'))
    fireEvent.click(screen.getAllByLabelText('选择 apple')[0])
    expect(screen.getByTestId('listen').textContent).toBe('apple@0.85')
    expect(screen.getAllByTestId('accents').map(el=>el.textContent)).toContain('apple@0.85')
    expect(screen.getByText('已勾选 2 词')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '测试' }))
    fireEvent.click(screen.getByRole('button', { name: '勾选重练' }))
    expect(onStart).toHaveBeenLastCalledWith([
      { id: 'apple', word: 'apple', meaning: '中:apple', category: '' },
      { id: 'date', word: 'date', meaning: '中:date', category: '' },
    ], '测试')

    fireEvent.click(screen.getByRole('button', { name: '连续' }))
    fireEvent.click(screen.getByRole('button', { name: '原组再练' }))
    expect(onStart).toHaveBeenLastCalledWith(expect.any(Array), '连续')
  })

  it('distinguishes skip from errors, keeps the first wrong, and offers 只练跳过 only when needed', () => {
    const correctItems = Array.from({ length: 8 }, (_, index) => {
      const word = `word${index + 1}`
      return {
        wordId: word,
        word,
        resolved: true,
        firstCorrect: true,
        firstAnswer: word,
        plays: 1,
        answerMs: 1000,
        budgetMs: 7000,
      }
    })
    const items = [
      ...correctItems,
      {
        wordId: 'wrongfix',
        word: 'wrongfix',
        resolved: true,
        firstCorrect: false,
        corrected: true,
        firstAnswer: 'wrngfix',
        plays: 1,
        answerMs: 2000,
        budgetMs: 7000,
      },
      {
        wordId: 'skippedword',
        word: 'skippedword',
        resolved: true,
        firstCorrect: false,
        skipped: true,
        firstAnswer: '',
        skippedDraft: '',
        plays: 0,
        answerMs: 0,
        budgetMs: 7000,
      },
    ]
    const onStart = vi.fn()
    renderHistory(labWith([round('r10', 10, Date.UTC(2025, 4, 1, 8, 0), items)], null, 0.85), onStart)

    const meta = document.querySelector('.rh-meta')
    expect(meta.textContent).toContain('已练 9 / 10')
    expect(meta.textContent).toContain('错词 1')
    expect(meta.textContent).toContain('跳过 1')
    expect(meta.textContent).toContain('超时 0')
    expect(screen.queryByText('未答')).toBeNull()
    expect(screen.getByRole('button', { name: /^错词/ }).textContent).toBe('错词1')

    fireEvent.click(screen.getByRole('button', { name: '下一页' }))
    const fixedRow = screen.getByLabelText('选择 wrongfix').closest('tr')
    expect(within(fixedRow).getByText('订正')).toBeTruthy()
    expect(within(fixedRow).getByText('wrngfix')).toBeTruthy()
    expect(fixedRow.textContent).toContain('→')

    const skippedRow = screen.getByLabelText('选择 skippedword').closest('tr')
    expect(within(skippedRow).getByText('跳过')).toBeTruthy()
    expect(within(skippedRow).queryByText('未答')).toBeNull()
    expect(skippedRow.getAttribute('data-result')).toBe('跳过')

    fireEvent.click(screen.getByRole('button', { name: /^错词/ }))
    expect(screen.queryByLabelText('选择 skippedword')).toBeNull()
    expect(screen.getByLabelText('选择 wrongfix')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '只练错词' }))
    expect(onStart).toHaveBeenLastCalledWith([
      { id: 'wrongfix', word: 'wrongfix', meaning: '中:wrongfix', category: '' },
    ], '练习')
    fireEvent.click(screen.getByRole('button', { name: '只练跳过' }))
    expect(onStart).toHaveBeenLastCalledWith([
      { id: 'skippedword', word: 'skippedword', meaning: '中:skippedword', category: '' },
    ], '练习')
  })

  it('shows submitted progress and masks untouched words in a partial round while preserving 原组再练', () => {
    const items = Array.from({ length: 109 }, (_, index) => {
      const word = `word${index + 1}`
      if (index === 0) {
        return { wordId: word, word, resolved: true, firstCorrect: true, firstAnswer: word, plays: 1, answerMs: 800, budgetMs: 7000 }
      }
      if (index === 1) {
        return { wordId: word, word, resolved: true, firstCorrect: false, firstAnswer: `${word}-bad`, plays: 1, answerMs: 1500, budgetMs: 7000 }
      }
      return { wordId: word, word, resolved: false, draft: index === 2 ? 'leaked' : '', plays: 1, budgetMs: 7000 }
    })
    const onStart = vi.fn()
    renderHistory(labWith([round('r4', 4, Date.UTC(2025, 5, 1, 8, 0), items)], null, 0.9), onStart)

    const meta = document.querySelector('.rh-meta')
    expect(meta.textContent).toContain('已练 2 / 109')
    expect(meta.textContent).toContain('未练 107')
    expect(meta.textContent).toContain('跳过 0')
    expect(screen.queryByText('未答')).toBeNull()
    expect(screen.queryByText('word3')).toBeNull()
    expect(screen.queryByText('中:word3')).toBeNull()
    expect(screen.queryByLabelText('选择 word3')).toBeNull()
    expect(screen.getByLabelText('选择第 3 个未练词')).toBeTruthy()
    expect(screen.getByTestId('listen').textContent).toBe('word1|word2@0.9')
    expect(screen.getByRole('table', { name: '第 4 轮 · 练习 历史记录' })).toBeTruthy()
    expect(screen.getAllByRole('columnheader')).toHaveLength(6)
    expect(screen.getAllByRole('checkbox').every(box => !!box.getAttribute('aria-label'))).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '原组再练' }))
    const lastCall = onStart.mock.calls[onStart.mock.calls.length - 1]
    expect(lastCall[1]).toBe('练习')
    expect(lastCall[0]).toHaveLength(109)
    expect(lastCall[0][0].word).toBe('word1')
    expect(lastCall[0][2].word).toBe('word3')
    expect(lastCall[0][108].word).toBe('word109')
  })
})
