import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, test, vi } from 'vitest'

vi.mock('../fullExam/paperLibrary.js', () => ({
  BUNDLED_PAPERS: [
    { id: 'c14-t1', title: 'Cambridge 14 Test 1', book: 14, test: 1 },
    { id: 'mlp24', title: 'Synthetic Offline 24' },
    { id: 'c12-t1', title: 'Cambridge 12 Test 1', book: 12, test: 1 },
    { id: 'j01', title: 'Fixture Paired ListenRead', kind: 'paired', originLabel: '精选听读' },
    { id: 'c9-t2', title: 'Cambridge 9 Test 2', book: 9, test: 2 },
    { id: 'c11-t4', title: 'Cambridge 11 Test 4', book: 11, test: 4 },
  ],
}))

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

describe('TodayPage 模考 CTA', () => {
  test('primary CTA links to the full exam with the unified-submission pipeline', () => {
    renderToday()
    const cta = screen.getByTestId('day-exam-cta')
    expect(cta.getAttribute('href')).toBe('/ielts/exam')
    expect(screen.getByRole('link', { name: '模考：听力、阅读、写作，统一交卷' })).toBe(cta)
    expect(cta.textContent).toContain('模考')
    expect(cta.textContent).toContain('听力 → 阅读 → 写作 · 统一交卷')
    expect(cta.textContent).toContain('查看全部')
    expect(cta.querySelector('strong')?.textContent).toBe('模考')
  })

  test('exam CTA and offline papers form one compact block above the companion banner', () => {
    const { container } = renderToday()
    const view = container.querySelector('.day-view')
    const children = Array.from(view.children)
    expect(children[0].className).toContain('day-heading')
    expect(children[1].className).toContain('day-papers')
    expect(children[2].className).toContain('day-banner')
    const block = container.querySelector('.day-papers')
    const cta = screen.getByTestId('day-exam-cta')
    expect(block.contains(cta)).toBe(true)
    // 单块内只有一个指向 /ielts/exam 的查看全部入口（CTA 本身），无第二个标题/链接。
    const examLinks = Array.from(block.querySelectorAll('a[href="/ielts/exam"]'))
    expect(examLinks).toHaveLength(1)
    expect(examLinks[0]).toBe(cta)
    expect(block.querySelector('header')).toBeNull()
  })

  test('shows at most four bundled papers with one-click section links', () => {
    renderToday()
    expect(screen.getByText('剑14 · Test 1')).toBeTruthy()
    expect(screen.getByText('Synthetic Offline 24')).toBeTruthy()
    // C12 存储索引 1 显示印刷 Test 5，链接 id 仍为 c12-t1。
    expect(screen.getByText('剑12 · Test 5')).toBeTruthy()
    expect(screen.getByText('Fixture Paired ListenRead')).toBeTruthy()
    // 精选听读无写作：全卷 / 写作链接只出现 3 次，听力 / 阅读含精选听读共 4 次。
    expect(screen.getAllByRole('link', { name: '全卷' })).toHaveLength(3)
    expect(screen.getAllByRole('link', { name: '写作' })).toHaveLength(3)
    expect(screen.getAllByRole('link', { name: '听力' })).toHaveLength(4)
    expect(screen.getAllByRole('link', { name: '阅读' })).toHaveLength(4)
    expect(screen.getAllByRole('link', { name: '全卷' })[0].getAttribute('href'))
      .toBe('/ielts/exam?paper=c14-t1&section=full')
    expect(screen.getAllByRole('link', { name: '听力' })[0].getAttribute('href'))
      .toBe('/ielts/exam?paper=c14-t1&section=listening')
    expect(screen.getAllByRole('link', { name: '阅读' })[0].getAttribute('href'))
      .toBe('/ielts/exam?paper=c14-t1&section=reading')
    expect(screen.getAllByRole('link', { name: '写作' })[0].getAttribute('href'))
      .toBe('/ielts/exam?paper=c14-t1&section=writing')
    expect(screen.getAllByRole('link', { name: '全卷' })[1].getAttribute('href'))
      .toBe('/ielts/exam?paper=mlp24&section=full')
    const hrefs = screen.getAllByRole('link').map(a => a.getAttribute('href') || '')
    expect(hrefs).toContain('/ielts/exam?paper=c12-t1&section=reading')
    expect(hrefs).toContain('/ielts/exam?paper=j01&section=listening')
    expect(hrefs).toContain('/ielts/exam?paper=j01&section=reading')
    expect(hrefs.some(href => href.includes('j01&section=writing') || href.includes('j01&section=full'))).toBe(false)
    expect(hrefs.some(href => href.includes('c11-t4'))).toBe(false)
    expect(hrefs.some(href => href.includes('c9-t2'))).toBe(false)
  })

  test('existing companion entry stays untouched', () => {
    renderToday()
    expect(screen.queryAllByRole('link', { name: /打开伴随|继续练习/ }).length).toBeGreaterThan(0)
    expect(document.querySelector('.day-start')).toBeTruthy()
  })
})
