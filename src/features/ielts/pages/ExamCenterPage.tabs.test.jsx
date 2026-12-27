import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import ExamCenterPage from './ExamCenterPage.jsx'

// The tabs under test are the routing entry points; the heavy tab bodies have
// their own dedicated tests.
vi.mock('../cambridge/CambridgeHub.jsx', () => ({ default: () => <div>cambridge-tab-body</div> }))
vi.mock('../jiufenIndex/JiufenIndexPage.jsx', () => ({ JiufenIndexPage: () => <div>curated-tab-body</div> }))
vi.mock('../exam/ExamWorkspace.jsx', () => ({ default: () => <div>workspace</div> }))
vi.mock('../exam/ExamReviewHub.jsx', () => ({ default: () => <div>review</div> }))

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/ielts/:center" element={<ExamCenterPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const selectedTab = () => {
  const tabs = screen.getByRole('tablist', { name: '模考中心分区' })
  return tabs.querySelector('[aria-selected=true]').textContent
}

describe('ExamCenterPage 入口分区', () => {
  afterEach(() => {
    window.localStorage.removeItem('irl-cbt-progress-v1')
  })

  test('/ielts/curated defaults to the curated tab without ?tab=', () => {
    renderAt('/ielts/curated')
    expect(selectedTab()).toContain('九分索引')
    expect(screen.getByText('curated-tab-body')).toBeTruthy()
  })

  test('/ielts/cambridge keeps the S 级 Cambridge tab as the default', () => {
    renderAt('/ielts/cambridge')
    expect(selectedTab()).toContain('Cambridge 11–14')
    expect(screen.getByText('cambridge-tab-body')).toBeTruthy()
  })

  test('an explicit ?tab= still wins over the pathname default', () => {
    renderAt('/ielts/curated?tab=history')
    expect(selectedTab()).toContain('模考记录')
  })

  test('an unknown ?tab= falls back to the pathname default, not always cambridge', () => {
    renderAt('/ielts/curated?tab=nope')
    expect(selectedTab()).toContain('九分索引')
  })
})

describe('ExamCenterPage 路由切换', () => {
  function Switcher({ to }) {
    const navigate = useNavigate()
    return <button type="button" onClick={() => navigate(to)}>go</button>
  }

  test('moving between the two routes re-syncs the default tab while mounted', async () => {
    render(
      <MemoryRouter initialEntries={['/ielts/cambridge']}>
        <Routes>
          <Route path="/ielts/:center" element={
            <>
              <Switcher to="/ielts/curated" />
              <ExamCenterPage />
            </>
          } />
        </Routes>
      </MemoryRouter>,
    )
    expect(selectedTab()).toContain('Cambridge 11–14')
    fireEvent.click(screen.getByRole('button', { name: 'go' }))
    await waitFor(() => expect(selectedTab()).toContain('九分索引'))
  })
})
