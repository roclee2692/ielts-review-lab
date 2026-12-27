import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, test } from 'vitest'
import IeltsShell from './IeltsShell.jsx'
import { IeltsProvider } from './context/IeltsContext.jsx'
import { getExamSessionEngine, resetExamSessionEngine } from './exam/ExamSessionEngine.js'

function renderShell(route = '/ielts') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <IeltsProvider>
        <IeltsShell>
          <div>page-content</div>
        </IeltsShell>
      </IeltsProvider>
    </MemoryRouter>,
  )
}

describe('IeltsShell 进行中计时徽标去向', () => {
  afterEach(() => {
    resetExamSessionEngine()
  })

  test('a paused native single-subject session resumes from /ielts/cambridge', () => {
    getExamSessionEngine().dispatch({
      type: 'START',
      payload: { subject: 'reading', examId: 'cam14-t1', examTitle: 'Cambridge 14 · Test 1', environment: 'native' },
    })
    getExamSessionEngine().dispatch({ type: 'PAUSE' })
    renderShell('/ielts')
    const badge = screen.getByTitle('点击返回当前进行中的考试/伴随计时')
    expect(badge.getAttribute('href')).toBe('/ielts/cambridge')
  })

  test('companion sessions keep going to /ielts/companion', () => {
    getExamSessionEngine().dispatch({
      type: 'START',
      payload: { subject: 'listening', examId: 'cam14-t1', examTitle: 'Cambridge 14 · Test 1', environment: 'companion' },
    })
    getExamSessionEngine().dispatch({ type: 'PAUSE' })
    renderShell('/ielts')
    const badge = screen.getByTitle('点击返回当前进行中的考试/伴随计时')
    expect(badge.getAttribute('href')).toBe('/ielts/companion')
  })
})
