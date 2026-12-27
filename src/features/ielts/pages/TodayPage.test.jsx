import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, test } from 'vitest'
import TodayPage from './TodayPage.jsx'
import { IeltsProvider } from '../context/IeltsContext.jsx'

function renderToday() {
  return render(
    <MemoryRouter initialEntries={['/ielts']}>
      <IeltsProvider>
        <TodayPage />
      </IeltsProvider>
    </MemoryRouter>,
  )
}

describe('TodayPage 完整模考 CTA', () => {
  test('primary CTA links to the full exam with the unified-submission pipeline', () => {
    renderToday()
    const cta = screen.getByRole('link', { name: '完整模考：听力、阅读、写作，统一交卷' })
    expect(cta.getAttribute('href')).toBe('/ielts/exam')
    expect(cta.textContent).toContain('完整模考')
    expect(cta.textContent).toContain('听力 → 阅读 → 写作 · 统一交卷')
  })

  test('CTA sits directly under the page heading, above the companion banner', () => {
    const { container } = renderToday()
    const view = container.querySelector('.day-view')
    const children = Array.from(view.children)
    expect(children[0].className).toContain('day-heading')
    expect(children[1].className).toContain('day-exam-cta')
    expect(children[2].className).toContain('day-banner')
  })

  test('existing companion entry stays untouched', () => {
    renderToday()
    expect(screen.queryAllByRole('link', { name: /打开伴随|继续练习/ }).length).toBeGreaterThan(0)
  })
})
