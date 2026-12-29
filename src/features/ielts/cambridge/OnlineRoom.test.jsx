import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Synthetic bundled papers only: the redirect must accept a real
// BUNDLED_PAPERS entry (via getBundledPaper) and reject everything absent.
const { syntheticPapers } = vi.hoisted(() => {
  const mk = id => ({ id, title: `Synthetic bundled paper ${id}`, isSyntheticSample: false })
  return { syntheticPapers: ['c14-t1', 'c12-t1', 'c12-t2', 'c12-t3', 'c12-t4'].map(mk) }
})

vi.mock('../fullExam/paperLibrary.js', () => ({
  BUNDLED_PAPERS: syntheticPapers,
  getBundledPaper: id => syntheticPapers.find(paper => paper.id === id) ?? null,
  isBundledPaper: exam => syntheticPapers.includes(exam),
}))

import OnlineRoom, {
  legacyOnlineRedirectTarget,
  parseLegacyOnlineParams,
} from './OnlineRoom.jsx'

const roomHtml = readFileSync(join(process.cwd(), 'public/cambridge-room/index.html'), 'utf8')
const roomSource = readFileSync(join(process.cwd(), 'public/cambridge-room/room.js'), 'utf8')

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  try { window.localStorage.clear() } catch { /* ignore */ }
  try { window.history.replaceState(null, '', '/') } catch { /* ignore */ }
})

function LocationProbe() {
  const loc = useLocation()
  return (
    <div data-testid="location-probe">
      {`${loc.pathname}${loc.search}`}
    </div>
  )
}

function renderLegacy(entry) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LocationProbe />
      <Routes>
        <Route path="/ielts/online" element={<OnlineRoom />} />
        <Route path="/ielts/exam" element={<div data-testid="exam-page">模考</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('legacy /ielts/online redirect', () => {
  it('maps book=14&test=1&S=R to the local reading paper with replace, no frame or outbound link', () => {
    const { container } = renderLegacy('/ielts/online?book=14&test=1&S=R')
    expect(screen.getByTestId('exam-page')).toBeTruthy()
    expect(screen.getByTestId('location-probe').textContent).toBe('/ielts/exam?paper=c14-t1&section=reading')
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
  })

  it('maps S=L to listening, S=W to writing, and a missing S to listening (never full)', () => {
    const cases = [
      ['/ielts/online?book=14&test=1&S=L', '/ielts/exam?paper=c14-t1&section=listening'],
      ['/ielts/online?book=14&test=1&S=W', '/ielts/exam?paper=c14-t1&section=writing'],
      ['/ielts/online?book=14&test=1', '/ielts/exam?paper=c14-t1&section=listening'],
    ]
    for (const [entry, expected] of cases) {
      const { unmount } = renderLegacy(entry)
      expect(screen.getByTestId('location-probe').textContent).toBe(expected)
      expect(screen.getByTestId('location-probe').textContent).not.toContain('section=full')
      unmount()
    }
  })

  it('normalises Cambridge 12 Test 1..4 to local c12-t1..c12-t4 regardless of display titles', () => {
    for (const test of [1, 2, 3, 4]) {
      const { unmount } = renderLegacy(`/ielts/online?book=12&test=${test}&S=R`)
      expect(screen.getByTestId('location-probe').textContent)
        .toBe(`/ielts/exam?paper=c12-t${test}&section=reading`)
      unmount()
    }
  })

  it('rejects absent papers by redirecting to the plain local exam destination', () => {
    renderLegacy('/ielts/online?book=11&test=1&S=R')
    expect(screen.getByTestId('location-probe').textContent).toBe('/ielts/exam')
    expect(screen.getByTestId('location-probe').textContent).not.toContain('paper=')
  })

  it('preserves previously entered local drafts untouched through the redirect', () => {
    window.localStorage.setItem('cambridge-room:v1:14:1:L:answers', JSON.stringify({ 1: 'alpha' }))
    window.localStorage.setItem('cambridge-room:v1:14:1:W:1', JSON.stringify('draft essay'))
    window.localStorage.setItem('unrelated:key', 'keep-me')
    renderLegacy('/ielts/online?book=14&test=1&S=R')
    expect(screen.getByTestId('location-probe').textContent).toContain('/ielts/exam?paper=c14-t1')
    expect(window.localStorage.getItem('cambridge-room:v1:14:1:L:answers')).toBe(JSON.stringify({ 1: 'alpha' }))
    expect(window.localStorage.getItem('cambridge-room:v1:14:1:W:1')).toBe(JSON.stringify('draft essay'))
    expect(window.localStorage.getItem('unrelated:key')).toBe('keep-me')
  })

  it('parses params and resolves targets with an injected synthetic resolver', () => {
    const params = new URLSearchParams('book=12&test=3&S=W')
    expect(parseLegacyOnlineParams(params)).toEqual({
      book: 12, test: 3, section: 'writing', paperId: 'c12-t3',
    })
    expect(legacyOnlineRedirectTarget(params, id => ({ id })))
      .toBe('/ielts/exam?paper=c12-t3&section=writing')
    expect(legacyOnlineRedirectTarget(params, () => null)).toBe('/ielts/exam')
    expect(legacyOnlineRedirectTarget(new URLSearchParams('book=12&test=2&S=r'), id => ({ id })))
      .toBe('/ielts/exam?paper=c12-t2&section=reading')
  })
})

// ---------- public cambridge-room: offline legacy draft recovery/export only ----------

function roomFixtureHtml() {
  return `
    <button type="button" id="scanBtn">读取本机旧答题卡</button>
    <button type="button" id="exportBtn" disabled>导出备份</button>
    <p id="status" role="status">尚未读取。点击「读取本机旧答题卡」后才会访问本机存储。</p>
    <ul id="draftList"></ul>`
}

function loadRoomTool() {
  document.body.innerHTML = roomFixtureHtml()
  new Function(roomSource)()
}

describe('cambridge-room offline recovery tool', () => {
  it('contains no frame, external link, network call, audio, or storage mutation', () => {
    const combined = `${roomHtml}\n${roomSource}`
    expect(combined).not.toContain('<iframe')
    expect(combined).not.toContain('cambridgeielts.org')
    expect(combined).not.toContain('https://')
    expect(combined).not.toContain('http://')
    expect(combined).not.toContain('fetch(')
    expect(combined).not.toContain('XMLHttpRequest')
    expect(combined).not.toContain('setItem')
    expect(combined).not.toContain('removeItem')
    expect(combined.toLowerCase()).not.toContain('<audio')
    expect(roomHtml).not.toContain('href="http')
  })

  it('does not read local storage before the scan click, then exports drafts without mutating them', async () => {
    window.localStorage.setItem('cambridge-room:v1:14:1:L:answers', JSON.stringify({ 1: 'alpha' }))
    window.localStorage.setItem('cambridge-room:v1:14:1:summary', JSON.stringify('note'))
    window.localStorage.setItem('unrelated:key', 'keep-me')

    const getSpy = vi.spyOn(Storage.prototype, 'getItem')
    loadRoomTool()

    const legacyReadsBefore = getSpy.mock.calls.filter(([k]) => String(k).startsWith('cambridge-room:v1:'))
    expect(legacyReadsBefore).toHaveLength(0)
    expect(document.getElementById('draftList').children).toHaveLength(0)
    expect(document.getElementById('status').textContent).toContain('尚未读取')

    fireEvent.click(document.getElementById('scanBtn'))
    const listed = Array.from(document.getElementById('draftList').children).map(li => li.textContent)
    expect(listed).toContain('cambridge-room:v1:14:1:L:answers')
    expect(listed).toContain('cambridge-room:v1:14:1:summary')
    expect(listed).not.toContain('unrelated:key')
    expect(document.getElementById('status').textContent).toContain('已找到 2 项')
    expect(document.getElementById('exportBtn').disabled).toBe(false)

    let blobSeen = null
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: blob => { blobSeen = blob; return 'blob:stub' },
    })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(document.getElementById('exportBtn'))

    expect(blobSeen).toBeTruthy()
    const exported = JSON.parse(await blobSeen.text())
    expect(exported.drafts['cambridge-room:v1:14:1:L:answers']).toEqual({ 1: 'alpha' })
    expect(exported.drafts['cambridge-room:v1:14:1:summary']).toBe('note')
    expect(exported.drafts['unrelated:key']).toBeUndefined()

    expect(window.localStorage.getItem('cambridge-room:v1:14:1:L:answers')).toBe(JSON.stringify({ 1: 'alpha' }))
    expect(window.localStorage.getItem('cambridge-room:v1:14:1:summary')).toBe(JSON.stringify('note'))
    expect(window.localStorage.getItem('unrelated:key')).toBe('keep-me')
    getSpy.mockRestore()
  })

  it('reports an empty result without enabling export when no legacy drafts exist', () => {
    loadRoomTool()
    fireEvent.click(document.getElementById('scanBtn'))
    expect(document.getElementById('status').textContent).toContain('未找到')
    expect(document.getElementById('exportBtn').disabled).toBe(true)
  })
})
