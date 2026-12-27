import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, test } from 'vitest'
import { IeltsProvider } from '../context/IeltsContext.jsx'
import DashboardPage from './DashboardPage.jsx'
import MistakesPage from './MistakesPage.jsx'
import TodayPage from './TodayPage.jsx'
import ReviewPage from './ReviewPage.jsx'
import VocabPage from './VocabPage.jsx'

function seedAllSixKinds() {
  localStorage.setItem('irl-mistake-records', JSON.stringify({
    version: 2,
    algorithmScores: {},
    records: [{
      id: 'm1', domain: 'ielts', module: 'reading', source: 'Test 1',
      questionSummary: 'Q1', correctAnswer: 'TRUE', errorCause: '定位失败', createdAt: Date.now(),
    }],
  }))
  localStorage.setItem('irl-ielts-replacements', JSON.stringify([
    { id: 'buy→purchase', question: 'buy', passage: 'purchase', createdAt: Date.now() },
  ]))
  localStorage.setItem('irl-ielts-vocabulary', JSON.stringify({
    favorites: ['t1-01'],
    custom: [],
    reading: {
      version: 2,
      favorites: [],
      autoQueued: ['abandon'],
      marks: { abandon: { level: 'fuzzy', at: 1 } },
      items: { abandon: { w: 'abandon', zh: '放弃', ipa: 'əˈbændən', atlas: 1 } },
    },
  }))
  localStorage.setItem('irl-ielts-sentence-drills', JSON.stringify({
    grammar: {},
    writing: {},
    weak: {
      'grammar:tense-01': { kind: 'grammar', id: 'tense-01', title: '语法 · 时态', prompt: 'By the time…', answer: 'had been collecting', at: 1 },
      'writing:translate-01': { kind: 'writing', id: 'translate-01', title: '句子 · 中译英', prompt: '翻译…', answer: 'An increasing number…', at: 2 },
    },
  }))
}

function renderWithProvider(ui, route = '/ielts') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <IeltsProvider>{ui}</IeltsProvider>
    </MemoryRouter>,
  )
}

describe('unified review queue count consistency (P0-2)', () => {
  beforeEach(() => {
    localStorage.clear()
    seedAllSixKinds()
  })

  test('Dashboard, Mistakes, Today, Review and Vocab ALL report totalDue = 6', () => {
    // Expected: 1 mistake + 1 replacement + 1 vocab + 1 reading + 1 grammar + 1 writing = 6
    const d = renderWithProvider(<DashboardPage />, '/ielts/analysis')
    expect(screen.getByText('6')).toBeTruthy()
    expect(screen.getByText(/错题 1 · 替换 1 · 词汇 2 · 句练 2/)).toBeTruthy()
    d.unmount()

    const m = renderWithProvider(<MistakesPage />, '/ielts/mistakes')
    expect(screen.getByRole('link', { name: '今日复习 6' })).toBeTruthy()
    m.unmount()

    const t = renderWithProvider(<TodayPage />, '/ielts')
    expect(screen.getByText(/6 项/)).toBeTruthy()
    t.unmount()

    const r = renderWithProvider(<ReviewPage />, '/ielts/review')
    expect(screen.getByText('6')).toBeTruthy()
    r.unmount()

    const v = renderWithProvider(<VocabPage />, '/ielts/vocab')
    expect(screen.getByRole('link', { name: '今日复习 6' })).toBeTruthy()
    v.unmount()
  })
})
