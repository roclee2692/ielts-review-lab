import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, test } from 'vitest'
import { IeltsProvider } from '../context/IeltsContext.jsx'
import ReviewPage from './ReviewPage.jsx'

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/ielts/review']}>
      <IeltsProvider>
        <ReviewPage />
      </IeltsProvider>
    </MemoryRouter>,
  )
}

describe('ReviewPage reading words', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('irl-ielts-vocabulary', JSON.stringify({
      favorites: [],
      custom: [],
      reading: {
        favorites: ['abandon'],
        marks: { abandon: { level: 'fuzzy', at: 1 } },
        items: { abandon: { w: 'abandon', zh: '遗弃；放弃', ipa: 'əˈbændən' } },
      },
    }))
  })

  test('shows a queued reading word and syncs the review grade back to its three-level mark', async () => {
    renderPage()
    expect(screen.getAllByText('阅读词').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText(/“abandon” 的中文意思是什么？/)).toBeTruthy()
    expect(screen.getByText('阅读词汇')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '先回忆，显示答案' }))
    expect(screen.getByText(/遗弃；放弃 · (?:UK|US) \/əˈbændən\//)).toBeTruthy()

    // "记住" = good: schedule moves forward and the word becomes 已掌握.
    fireEvent.click(screen.getByRole('button', { name: '记住' }))
    await waitFor(() => {
      const vocab = JSON.parse(localStorage.getItem('irl-ielts-vocabulary'))
      expect(vocab.reading.marks.abandon.level).toBe('known')
    })
    const schedule = JSON.parse(localStorage.getItem('irl-ielts-review-schedule'))
    expect(schedule.items['reading:abandon']).toMatchObject({ kind: 'reading', sourceId: 'abandon', lastGrade: 'good' })
    expect(screen.getByText(/已记录“abandon”：记住/)).toBeTruthy()
  })

  test('grading a weak grammar item as 记住 clears it from the retest queue', async () => {
    localStorage.clear()
    localStorage.setItem('irl-ielts-sentence-drills', JSON.stringify({
      grammar: {},
      writing: {},
      weak: { 'grammar:tense-01': { kind: 'grammar', id: 'tense-01', title: '语法 · 时态', prompt: 'By the time the survey was published…', answer: 'had been collecting', at: 1 } },
    }))
    renderPage()
    expect(screen.getByText('By the time the survey was published…')).toBeTruthy()
    expect(screen.getAllByText('语法').length).toBeGreaterThanOrEqual(1)
    fireEvent.click(screen.getByRole('button', { name: '先回忆，显示答案' }))
    expect(screen.getByText('had been collecting')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '记住' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem('irl-ielts-sentence-drills')).weak['grammar:tense-01']).toBeUndefined())
  })
})
