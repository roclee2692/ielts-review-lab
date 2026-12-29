import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import IeltsShell from './IeltsShell.jsx'
import { IeltsProvider } from './context/IeltsContext.jsx'

function renderShell(route = '/ielts') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <IeltsProvider>
        <IeltsShell>
          <div>page-content</div>
          <RouteProbe />
        </IeltsShell>
      </IeltsProvider>
    </MemoryRouter>,
  )
}

function RouteProbe() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate('/ielts/reading')}>离开考试</button>
}

const examEvent = active => new CustomEvent('ielts-exam-active', { detail: { active } })

describe('IeltsShell 模考入口', () => {
  beforeEach(() => {
    delete document.documentElement.dataset.examActive
  })
  afterEach(() => {
    delete document.documentElement.dataset.examActive
  })

  test('模考 is the exact label of the first rail link, before the collapsed groups', () => {
    renderShell('/ielts')
    const examLink = screen.getByRole('link', { name: '模考' })
    expect(examLink.getAttribute('href')).toBe('/ielts/exam')
    expect(examLink.getAttribute('title')).toBe('模考')
    const nav = screen.getByRole('navigation', { name: '雅思模块导航' })
    const firstLink = nav.querySelector('a')
    expect(firstLink).toBe(examLink)
    const firstGroupButton = nav.querySelector('button')
    expect(firstGroupButton).not.toBeNull()
    expect(nav.querySelectorAll('a,button').length).toBeGreaterThan(0)
    expect(
      Array.from(nav.querySelectorAll('a,button')).indexOf(examLink),
    ).toBeLessThan(
      Array.from(nav.querySelectorAll('a,button')).indexOf(firstGroupButton),
    )
    // No duplicate exam products: advanced routes keep their wiring under 练习 with new labels.
    expect(screen.queryByRole('link', { name: '模考中心' })).toBeNull()
    expect(screen.queryByRole('link', { name: '阅读模考' })).toBeNull()
    expect(screen.queryByText('精选模考')).toBeNull()
    expect(screen.getByRole('link', { name: '本地练习' }).getAttribute('href')).toBe('/ielts/cambridge')
    expect(screen.getByRole('link', { name: '阅读分篇' }).getAttribute('href')).toBe('/ielts/mock')
    expect(screen.getByRole('link', { name: '导入与组卷' }).getAttribute('href')).toBe('/ielts/curated')
    const examLinks = screen.getAllByRole('link', { name: '模考' })
    expect(examLinks).toHaveLength(1)
  })

  test('a saved pin cannot duplicate the permanent 模考 link', () => {
    localStorage.setItem('lab-pins', JSON.stringify(['/ielts/exam', '/ielts/companion']))
    renderShell('/ielts')
    const nav = screen.getByRole('navigation', { name: '雅思模块导航' })
    const examHrefs = Array.from(nav.querySelectorAll('a')).filter(a => a.getAttribute('href') === '/ielts/exam')
    expect(examHrefs).toHaveLength(1)
    localStorage.removeItem('lab-pins')
  })

  test('rail keeps the exact label text and tooltip when collapsed to icon width', () => {
    renderShell('/ielts/exam')
    // Collapse through the real toolbar toggle (storage-backed state is unavailable in jsdom).
    fireEvent.click(screen.getByRole('button', { name: '收起侧栏' }))
    const examLink = screen.getByRole('link', { name: '模考' })
    expect(examLink.className).toContain('rail-exam-cta')
    expect(examLink.getAttribute('aria-current')).toBe('page')
    const label = examLink.querySelector('span')
    expect(label?.textContent).toBe('模考')
  })

  test('nav no longer claims 精选20套', () => {
    renderShell('/ielts')
    expect(screen.queryByText('精选20套')).toBeNull()
    expect(screen.getByRole('link', { name: '导入与组卷' })).toBeTruthy()
  })

  test('document event ielts-exam-active hides toolbar and rail, then restores them', () => {
    const { container } = renderShell('/ielts')
    expect(container.querySelector('.lab-toolbar')).toBeTruthy()
    expect(container.querySelector('#lab-nav')).toBeTruthy()

    fireEvent(document, examEvent(true))
    expect(container.querySelector('.lab-toolbar')).toBeNull()
    expect(container.querySelector('#lab-nav')).toBeNull()
    expect(screen.getByText('page-content')).toBeTruthy()

    fireEvent(document, examEvent(false))
    expect(container.querySelector('.lab-toolbar')).toBeTruthy()
    expect(container.querySelector('#lab-nav')).toBeTruthy()
  })

  test('legacy window event still toggles the exam chrome', () => {
    const { container } = renderShell('/ielts')
    fireEvent(window, examEvent(true))
    expect(container.querySelector('.lab-toolbar')).toBeNull()
    fireEvent(window, examEvent(false))
    expect(container.querySelector('.lab-toolbar')).toBeTruthy()
  })

  test('leaving the exam route restores the chrome even without a closing event', () => {
    const { container } = renderShell('/ielts/exam')
    fireEvent(document, examEvent(true))
    expect(container.querySelector('.lab-toolbar')).toBeNull()
    fireEvent.click(screen.getByText('离开考试'))
    expect(container.querySelector('.lab-toolbar')).toBeTruthy()
    expect(container.querySelector('#lab-nav')).toBeTruthy()
  })

  test('children do not remount when the exam-active flag flips', () => {
    const { container } = renderShell('/ielts')
    const main = container.querySelector('main')
    const marker = document.createElement('i')
    marker.dataset.mountProbe = 'true'
    main.appendChild(marker)

    fireEvent(document, examEvent(true))
    expect(container.querySelector('[data-mount-probe]')).toBe(marker)
    fireEvent(document, examEvent(false))
    expect(container.querySelector('[data-mount-probe]')).toBe(marker)
  })
})
