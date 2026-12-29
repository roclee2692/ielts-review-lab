import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CambridgeHub from './CambridgeHub.jsx'
import { CAMBRIDGE_IMPORTS_STORAGE_KEY } from './localImporter.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  try { localStorage.clear() } catch { /* ignore */ }
  localStorage.removeItem(CAMBRIDGE_IMPORTS_STORAGE_KEY)
})

function DestinationProbe() {
  const location = useLocation()
  return <div data-testid="destination">{`${location.pathname}${location.search}`}</div>
}

function renderHubInRouter(entry = '/ielts/cambridge') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/ielts/cambridge" element={<CambridgeHub importedTests={{}} />} />
        <Route path="/ielts/online" element={<DestinationProbe />} />
        <Route path="/ielts/exam" element={<DestinationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('CambridgeHub without the online exam surface', () => {
  it('renders no online entry points, outbound exam links, or frames, while keeping local inventory and importer', () => {
    const { container } = renderHubInRouter()

    // Honest local-import inventory and the importer remain.
    expect(screen.getByTestId('cambridge-honest-summary').textContent).toContain('已核验真题 0/16')
    expect(screen.getByLabelText('选择本地剑桥题库文件')).toBeTruthy()
    expect(screen.getByTestId('cambridge-test-card-c14-t1')).toBeTruthy()

    // Every online affordance is gone.
    expect(document.body.textContent).not.toContain('在线开考')
    expect(screen.queryByTestId('cambridge-online-quickstart-start')).toBeNull()
    expect(screen.queryByTestId('cambridge-online-quickstart')).toBeNull()
    expect(screen.queryByTestId('cambridge-online-c14-t1')).toBeNull()
    expect(screen.queryByTestId('cambridge-online-external-c14-t1')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()

    const hrefs = Array.from(container.querySelectorAll('a')).map(a => a.getAttribute('href') || '')
    expect(hrefs.some(href => href.includes('/ielts/online'))).toBe(false)
    expect(hrefs.some(href => href.includes('cambridgeielts.org'))).toBe(false)
  })

  it('renders the hub without a Router and still shows no online links', () => {
    const { container } = render(<CambridgeHub importedTests={{}} />)
    expect(document.body.textContent).not.toContain('在线开考')
    expect(container.querySelector('iframe')).toBeNull()
    const hrefs = Array.from(container.querySelectorAll('a')).map(a => a.getAttribute('href') || '')
    expect(hrefs.some(href => href.includes('/ielts/online'))).toBe(false)
    expect(hrefs.some(href => href.includes('cambridgeielts.org'))).toBe(false)
  })

  it('keeps the sample title a real string and local status explicit (no false Tier S header)', () => {
    renderHubInRouter()
    expect(screen.getAllByText(/本地未导入/).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toContain('Tier S')
    const sampleTitle = screen.getByText(/Cambridge 14 · Test 1 结构样板（原创合成，非真题）/)
    expect(sampleTitle.textContent).not.toBe('undefined')
    expect(sampleTitle.textContent).toContain('Cambridge 14 · Test 1')
  })
})

describe('CambridgeHub 旧答题卡备份 details', () => {
  it('does not read legacy drafts until requested, then exports them on click without mutating records', async () => {
    localStorage.setItem('cambridge-room:v1:14:1:L:answers', JSON.stringify({ 1: 'alpha' }))
    localStorage.setItem('unrelated:key', 'keep-me')

    const getSpy = vi.spyOn(Storage.prototype, 'getItem')
    renderHubInRouter()

    const details = screen.getByTestId('legacy-draft-backup')
    expect(details.tagName).toBe('DETAILS')
    expect(details.querySelector('summary').textContent).toContain('旧答题卡备份')

    // No legacy draft read happens on render.
    const legacyReadsBefore = getSpy.mock.calls.filter(([k]) => String(k).startsWith('cambridge-room:v1:'))
    expect(legacyReadsBefore).toHaveLength(0)
    expect(screen.queryByTestId('legacy-draft-backup-status')).toBeNull()

    let blobSeen = null
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: blob => { blobSeen = blob; return 'blob:stub' },
    })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    fireEvent.click(screen.getByTestId('legacy-draft-export-btn'))

    expect(blobSeen).toBeTruthy()
    const exported = JSON.parse(await blobSeen.text())
    expect(exported.drafts['cambridge-room:v1:14:1:L:answers']).toEqual({ 1: 'alpha' })
    expect(exported.drafts['unrelated:key']).toBeUndefined()
    expect(screen.getByTestId('legacy-draft-backup-status').textContent).toContain('已导出 1 项')

    // Original records are preserved exactly.
    expect(localStorage.getItem('cambridge-room:v1:14:1:L:answers')).toBe(JSON.stringify({ 1: 'alpha' }))
    expect(localStorage.getItem('unrelated:key')).toBe('keep-me')
    getSpy.mockRestore()
  })

  it('reports when no legacy drafts exist and creates no download', () => {
    const createSpy = vi.fn(() => 'blob:stub')
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createSpy })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
    renderHubInRouter()
    fireEvent.click(screen.getByTestId('legacy-draft-export-btn'))
    expect(screen.getByTestId('legacy-draft-backup-status').textContent).toContain('未找到')
    expect(createSpy).not.toHaveBeenCalled()
  })
})
