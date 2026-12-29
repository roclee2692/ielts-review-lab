import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import CambridgeHub from './CambridgeHub.jsx'
import { CAMBRIDGE_IMPORTS_STORAGE_KEY } from './localImporter.js'

afterEach(() => {
  cleanup()
  localStorage.removeItem(CAMBRIDGE_IMPORTS_STORAGE_KEY)
})

const EXPECTED_16 = [11, 12, 13, 14].flatMap(book =>
  [1, 2, 3, 4].map(test => ({ book, test, testId: `c${book}-t${test}` })),
)

function OnlineProbe() {
  const location = useLocation()
  return <div data-testid="online-destination">{`${location.pathname}${location.search}`}</div>
}

function renderHubInRouter(entry = '/ielts/cambridge') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/ielts/cambridge" element={<CambridgeHub importedTests={{}} />} />
        <Route path="/ielts/online" element={<OnlineProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('CambridgeHub online links (Pick16)', () => {
  it('renders the screenshot hub state without a false Tier S verification header, keeping local-import status explicit', () => {
    renderHubInRouter()

    // Local import status is stated honestly (0/16), not presented as verified Tier S.
    expect(screen.getByTestId('cambridge-honest-summary').textContent).toContain('已核验真题 0/16')
    expect(screen.getAllByText(/本地未导入/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Tier S/)).toBeNull()
    expect(document.body.textContent).not.toContain('Tier S')

    // Sample panel title is a real string, never "undefined".
    const sampleTitle = screen.getByText(/Cambridge 14 · Test 1 结构样板（原创合成，非真题）/)
    expect(sampleTitle.textContent).not.toBe('undefined')
    expect(sampleTitle.textContent).toContain('Cambridge 14 · Test 1')
  })

  it('forwards data-testid for the quick CTA (default C14 T1) and all sixteen card links with exact hrefs and labels', () => {
    renderHubInRouter()

    const quick = screen.getByTestId('cambridge-online-quickstart-start')
    expect(quick.tagName).toBe('A')
    expect(quick.textContent.trim()).toBe('在线开考')
    expect(quick.getAttribute('href')).toBe('/ielts/online?book=14&test=1')
    expect(quick.title).not.toBe('undefined')

    for (const { book, test, testId } of EXPECTED_16) {
      const link = screen.getByTestId(`cambridge-online-${testId}`)
      expect(link.tagName).toBe('A')
      expect(link.textContent.trim()).toBe('在线开考')
      expect(link.getAttribute('href')).toBe(`/ielts/online?book=${book}&test=${test}`)

      // Actual external anchor: exact match, no double slash / undefined segments.
      const external = screen.getByTestId(`cambridge-online-external-${testId}`)
      expect(external.textContent.trim()).toBe('外部原页备用')
      expect(external.getAttribute('href'))
        .toBe(`https://cambridgeielts.org/cambridge-ielts-${book}/test-${test}`)
      expect(external.getAttribute('target')).toBe('_blank')
      expect(external.getAttribute('rel')).toContain('noopener')
    }
  })

  it('clicking the quick CTA from /ielts/cambridge navigates once to the exact online route (C14 T1 default)', () => {
    renderHubInRouter('/ielts/cambridge')

    fireEvent.click(screen.getByTestId('cambridge-online-quickstart-start'))

    expect(screen.getByTestId('online-destination').textContent).toBe('/ielts/online?book=14&test=1')
    expect(screen.queryByTestId('cambridge-online-quickstart-start')).toBeNull()
  })

  it('clicking a card CTA navigates to that exact book/test online route', () => {
    renderHubInRouter('/ielts/cambridge')

    fireEvent.click(screen.getByTestId('cambridge-online-c13-t2'))

    expect(screen.getByTestId('online-destination').textContent).toBe('/ielts/online?book=13&test=2')
  })

  it('without a Router, the fallback anchor also forwards data-testid and the exact href', () => {
    render(<CambridgeHub importedTests={{}} />)

    const quick = screen.getByTestId('cambridge-online-quickstart-start')
    expect(quick.tagName).toBe('A')
    expect(quick.getAttribute('href')).toBe('/ielts/online?book=14&test=1')
    expect(screen.getByTestId('cambridge-online-c11-t1').getAttribute('href'))
      .toBe('/ielts/online?book=11&test=1')
    expect(screen.getByTestId('cambridge-online-external-c14-t4').getAttribute('href'))
      .toBe('https://cambridgeielts.org/cambridge-ielts-14/test-4')
  })
})
