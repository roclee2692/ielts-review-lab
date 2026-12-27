import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, test, vi } from 'vitest'
import IeltsApp from './IeltsApp.jsx'

// 只验证路由归属，不测试 FullExamHome 自身（那是它的专属测试的职责）。
vi.mock('./fullExam/FullExamHome.jsx', () => ({
  default: () => <div data-testid="full-exam-home" />,
}))

function renderApp(route) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <IeltsApp />
    </MemoryRouter>,
  )
}

describe('IeltsApp 路由', () => {
  test('/ielts/exam maps to the new FullExamHome', () => {
    renderApp('/ielts/exam')
    expect(screen.getByTestId('full-exam-home')).toBeTruthy()
  })

  test('/ielts/exam/ with a trailing slash maps to the same page', () => {
    renderApp('/ielts/exam/')
    expect(screen.getByTestId('full-exam-home')).toBeTruthy()
  })

  test('/ielts/cambridge keeps the legacy exam center', () => {
    renderApp('/ielts/cambridge')
    expect(screen.getByText('独立模考与智能复盘中心')).toBeTruthy()
  })

  test('/ielts/curated keeps the exam center with the curated tab reachable', () => {
    renderApp('/ielts/curated?tab=curated')
    expect(screen.getByText('独立模考与智能复盘中心')).toBeTruthy()
    const centerTabs = screen.getByRole('tablist', { name: '模考中心分区' })
    expect(centerTabs.querySelector('[aria-selected=true]').textContent).toContain('九分索引')
  })
})
