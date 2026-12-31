import { fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RoundView from './RoundView.jsx'
import WordDiff from './WordDiff.jsx'

const baseItem = (overrides = {}) => ({
  wordId: 'w1', word: 'dance', category: 'word', draft: '', firstAnswer: null, firstCorrect: false,
  resolved: false, skipped: false, expired: false, revealed: false, budgetMs: 10000, timerRunning: false,
  timerStarted: null, sounding: false, plays: 0, elapsed: 0, meaning: '', ...overrides,
})

const baseRound = (items, overrides = {}) => ({
  id: 'r1', no: 1, mode: 'practice', stage: 'answering', cursor: 0, items, accent: 'en-US', plannedReplays: 1, ...overrides,
})

function Harness({ initialRound }) {
  const [round, setRound] = useState(initialRound)
  const lab = {
    activeRound: round,
    settings: { accent: 'en-US', rate: 1, shortcuts: true, meanings: {} },
    now: 0,
    accentCounts: { 'en-US': 1 },
    state: { favorites: [], rounds: [], quarantine: {} },
    submitEnter: () => setRound(r => ({
      ...r,
      items: r.items.map((x, i) => i === r.cursor ? { ...x, firstAnswer: x.draft, firstCorrect: false } : x),
    })),
    changeDraft: value => setRound(r => ({
      ...r,
      items: r.items.map((x, i) => i === r.cursor ? { ...x, draft: value } : x),
    })),
  }
  return <RoundView lab={lab} />
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('WordDiff', () => {
  it('renders the full wrong answer struck through and the full target with differing letters highlighted', () => {
    const { container } = render(<WordDiff word="dance" typed="dence" />)
    const diff = container.querySelector('.dlab-diff')
    expect(diff.getAttribute('aria-label')).toBe('正确拼写 dance')
    const got = container.querySelector('.dlab-diff-got')
    const want = container.querySelector('.dlab-diff-want')
    expect(got.tagName).toBe('S')
    expect(got.textContent).toBe('dence')
    expect(want.textContent).toBe('dance')
    expect([...container.querySelectorAll('.dlab-diff-mark')].map(node => node.textContent)).toEqual(['e', 'a'])
  })

  it('renders empty and markup-like answers as text only', () => {
    const { container, rerender } = render(<WordDiff word="dance" typed="" />)
    expect(container.querySelector('.dlab-diff-got').textContent).toBe('（空）')
    rerender(<WordDiff word="dance" typed="<img src=x onerror=alert(1)>" />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('.dlab-diff-got').textContent).toBe('<img src=x onerror=alert(1)>')
  })
})

describe('RoundView wrong-answer selection', () => {
  it('selects the wrong draft once after Enter and does not reselect while correcting', () => {
    localStorage.setItem('irl-dictation-rhythm-v1', JSON.stringify({ delay: 0, replay: 'wrong' }))
    const selectSpy = vi.spyOn(HTMLInputElement.prototype, 'select')
    const { container } = render(<Harness initialRound={baseRound([baseItem({ draft: 'dence' }), baseItem({ wordId: 'w2', word: 'table' })])} />)
    const input = container.querySelector('input.dlab-input')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('dence')
    expect(selectSpy).toHaveBeenCalledTimes(1)
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(5)
    expect(container.querySelector('.dlab-feedback .dlab-diff-got').textContent).toBe('dence')
    expect(container.querySelector('.dlab-feedback .dlab-diff-want').textContent).toBe('dance')
    fireEvent.change(input, { target: { value: 'danc' } })
    expect(selectSpy).toHaveBeenCalledTimes(1)
  })

  it('does not auto-select a timeout-blind draft', () => {
    const selectSpy = vi.spyOn(HTMLInputElement.prototype, 'select')
    const { container } = render(<Harness initialRound={baseRound([baseItem({ draft: 'wrng', firstAnswer: 'wrng', expired: true })])} />)
    expect(document.activeElement).toBe(container.querySelector('input.dlab-input'))
    expect(selectSpy).not.toHaveBeenCalled()
  })

  it('selects a revealed timeout draft once it is no longer blind', () => {
    const selectSpy = vi.spyOn(HTMLInputElement.prototype, 'select')
    const { container } = render(<Harness initialRound={baseRound([baseItem({ draft: 'wrng', firstAnswer: 'wrng', expired: true, revealed: true })])} />)
    expect(selectSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector('input.dlab-input').selectionEnd).toBe(4)
  })
})
