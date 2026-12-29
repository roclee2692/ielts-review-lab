import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HashRouter, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import OnlineRoom, { parseRoomViewMessage } from './OnlineRoom.jsx'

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
      {`${loc.pathname}${loc.search}${loc.hash}|${JSON.stringify(loc.state ?? null)}`}
    </div>
  )
}

function renderRoom(entry, routerProps = {}) {
  return render(
    <MemoryRouter initialEntries={Array.isArray(entry) ? entry : [entry]} {...routerProps}>
      <LocationProbe />
      <Routes>
        <Route path="/ielts/online" element={<OnlineRoom />} />
        <Route path="/ielts/cambridge" element={<div data-testid="cambridge-page">剑桥中心</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

function dispatchRoomMessage(frame, data, { source, origin } = {}) {
  const event = new MessageEvent('message', {
    data,
    origin: origin ?? window.location.origin,
  })
  Object.defineProperty(event, 'source', {
    value: source !== undefined ? source : frame.contentWindow,
    configurable: true,
  })
  act(() => { window.dispatchEvent(event) })
}

const innerView = (overrides = {}) => ({
  type: 'cambridge-room:view',
  book: 13,
  test: 2,
  skill: 'R',
  part: 2,
  ...overrides,
})

describe('OnlineRoom', () => {
  it('defaults to book 14 test 1 listening part 1 with the bundled room file', () => {
    renderRoom('/ielts/online')
    const frame = screen.getByTestId('online-room-frame')
    expect(frame.getAttribute('src')).toContain('cambridge-room/index.html?book=14&test=1&S=L&part=1&open=1')
    expect(screen.getByTestId('online-room-disclosure').textContent)
      .toContain('第三方题页 · 需联网 | 请在右侧作答，自动保存到本机')
  })

  it('parses book/test/S/part from search and points the external fallback at the exact test page', () => {
    renderRoom('/ielts/online?book=13&test=2&S=R&part=2')
    const frame = screen.getByTestId('online-room-frame')
    expect(frame.getAttribute('src')).toContain('cambridge-room/index.html?book=13&test=2&S=R&part=2&open=1')
    expect(screen.getByTestId('online-room-external').getAttribute('href'))
      .toBe('https://cambridgeielts.org/cambridge-ielts-13/test-2')
  })

  it('clamps out-of-range parameters to safe defaults', () => {
    renderRoom('/ielts/online?book=99&test=0&S=X&part=9')
    const frame = screen.getByTestId('online-room-frame')
    expect(frame.getAttribute('src')).toContain('cambridge-room/index.html?book=14&test=1&S=L&part=1&open=1')
  })

  it('returns to the Cambridge hub without any exam session side effects', () => {
    renderRoom('/ielts/online?book=14&test=1')
    fireEvent.click(screen.getByTestId('online-room-back'))
    expect(screen.getByTestId('cambridge-page')).toBeTruthy()
  })

  it('syncs outer URL and external link from an inner selection without recreating the frame', () => {
    renderRoom('/ielts/online?book=14&test=1&S=L&part=1')
    const frame = screen.getByTestId('online-room-frame')
    const srcBefore = frame.getAttribute('src')
    expect(frame.getAttribute('sandbox')).toBeNull() // sandbox belongs to the remote subframe only

    dispatchRoomMessage(frame, innerView())

    expect(screen.getByTestId('location-probe').textContent)
      .toContain('/ielts/online?book=13&test=2&S=R&part=2')
    expect(screen.getByTestId('online-room-external').getAttribute('href'))
      .toBe('https://cambridgeielts.org/cambridge-ielts-13/test-2')
    // Same DOM node, same src/key: replacing the outer URL must not reload the child.
    expect(screen.getByTestId('online-room-frame')).toBe(frame)
    expect(frame.getAttribute('src')).toBe(srcBefore)
  })

  it('ignores inner messages from a wrong source or wrong origin', () => {
    renderRoom('/ielts/online?book=14&test=1&S=L&part=1')
    const frame = screen.getByTestId('online-room-frame')

    dispatchRoomMessage(frame, innerView(), { source: window })
    dispatchRoomMessage(frame, innerView(), { origin: 'https://evil.example' })

    expect(screen.getByTestId('location-probe').textContent)
      .toContain('/ielts/online?book=14&test=1&S=L&part=1')
    expect(screen.getByTestId('online-room-external').getAttribute('href'))
      .toBe('https://cambridgeielts.org/cambridge-ielts-14/test-1')
  })

  it('rejects non-strict identifiers and arbitrary-URL payloads', () => {
    renderRoom('/ielts/online?book=14&test=1&S=L&part=1')
    const frame = screen.getByTestId('online-room-frame')

    dispatchRoomMessage(frame, innerView({ book: '13abc' }))
    dispatchRoomMessage(frame, innerView({ book: 99 }))
    dispatchRoomMessage(frame, innerView({ part: 4 })) // R has only 3 parts
    dispatchRoomMessage(frame, innerView({ skill: 'X' }))
    dispatchRoomMessage(frame, innerView({ url: 'https://evil.example/x' }))
    dispatchRoomMessage(frame, innerView({ answers: { 1: 'leaked' } }))

    expect(screen.getByTestId('location-probe').textContent)
      .toContain('/ielts/online?book=14&test=1&S=L&part=1')
  })

  it('validates the file: opaque origin only for the exact local source', () => {
    const source = {}
    const data = { book: 13, test: 2, skill: 'R', part: 2 }
    expect(parseRoomViewMessage({ source, origin: 'null', data }, source, 'null'))
      .toEqual({ book: 13, test: 2, skill: 'R', part: 2 })
    expect(parseRoomViewMessage({ source, origin: '', data }, source, 'null'))
      .toEqual({ book: 13, test: 2, skill: 'R', part: 2 })
    expect(parseRoomViewMessage({ source, origin: 'https://evil.example', data }, source, 'null'))
      .toBeNull()
    expect(parseRoomViewMessage({ source, origin: 'null', data }, {}, 'null')).toBeNull()
    expect(parseRoomViewMessage({ source, origin: window.location.origin, data }, source, window.location.origin))
      .toEqual({ book: 13, test: 2, skill: 'R', part: 2 })
  })

  it('preserves router state while syncing (replace, not a push)', () => {
    renderRoom(
      [{ pathname: '/ielts/online', search: '?book=14&test=1&S=L&part=1', state: { from: 'hub', marker: 7 } }],
    )
    const frame = screen.getByTestId('online-room-frame')
    dispatchRoomMessage(frame, innerView())
    expect(screen.getByTestId('location-probe').textContent).toContain('?book=13&test=2&S=R&part=2')
    expect(screen.getByTestId('location-probe').textContent).toContain('"marker":7')
  })

  it('keeps HashRouter file hashes in sync instead of rewriting the pathname', () => {
    window.history.replaceState(null, '', '/#/ielts/online?book=14&test=1&S=L&part=1')
    render(
      <HashRouter>
        <Routes>
          <Route path="/ielts/online" element={<OnlineRoom />} />
        </Routes>
      </HashRouter>,
    )
    const frame = screen.getByTestId('online-room-frame')
    dispatchRoomMessage(frame, innerView())
    expect(window.location.hash).toContain('/ielts/online?book=13&test=2&S=R&part=2')
    expect(screen.getByTestId('online-room-frame')).toBe(frame)
  })

  it('repoints the frame on an outer navigation while mounted', () => {
    function GoOther() {
      const navigate = useNavigate()
      return (
        <button
          type="button"
          data-testid="go-other"
          onClick={() => navigate('/ielts/online?book=12&test=3&S=W&part=2')}
        >
          go
        </button>
      )
    }
    render(
      <MemoryRouter initialEntries={['/ielts/online?book=14&test=1&S=L&part=1']}>
        <Routes>
          <Route path="/ielts/online" element={<><OnlineRoom /><GoOther /></>} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByTestId('go-other'))
    expect(screen.getByTestId('online-room-frame').getAttribute('src'))
      .toContain('cambridge-room/index.html?book=12&test=3&S=W&part=2&open=1')
  })
})

// ---------- inner room.js (stub DOM only; no remote, clipboard GUI or audio) ----------

function roomFixtureHtml() {
  const opts = (vals, label) => vals.map(v => `<option value="${v}">${label} ${v}</option>`).join('')
  return `
    <div id="layout">
      <select id="bookSel">${opts([11, 12, 13, 14], '剑')}</select>
      <select id="testSel">${opts([1, 2, 3, 4], 'Test')}</select>
      <button type="button" data-skill="L">听力</button>
      <button type="button" data-skill="R">阅读</button>
      <button type="button" data-skill="W">写作</button>
      <div id="partSeg"></div>
      <div id="timerSkillLabel"></div><div id="timerDisplay"></div><div id="totalRemaining"></div>
      <button type="button" id="timerToggle"></button><button type="button" id="endPhaseBtn"></button>
      <div id="timerMinis"></div>
      <input id="durL" type="number"><input id="durR" type="number"><input id="durW" type="number">
      <div id="fullNote"></div>
      <button type="button" id="foldBtn"></button><button type="button" id="themeBtn"></button>
      <button type="button" id="fullTimerToggle"></button><div id="fullTimerBar"></div>
      <div id="framePlaceholder"><button type="button" id="openFrameBtn">打开</button></div>
      <div id="frameBar"><span id="frameTarget"></span><button type="button" id="reloadFrameBtn">重新加载</button></div>
      <div id="targetDesc"></div>
      <a id="externalLink" href="#">external</a><a id="externalLink2" href="#">external2</a>
      <div id="frameWrap"></div>
      <div id="saveNote"></div>
      <div id="allToggleWrap"><label><input id="showAll40" type="checkbox">全部40题</label></div>
      <h2 id="panelTitle"></h2>
      <div id="answerGrid"></div>
      <div id="writingBox">
        <div id="writingField1"><textarea id="essay1"></textarea><div id="wordCount1"></div></div>
        <div id="writingField2"><textarea id="essay2"></textarea><div id="wordCount2"></div></div>
      </div>
      <div id="totals"></div>
      <textarea id="summaryBox"></textarea>
      <button type="button" id="clearBtn">清空</button>
      <button type="button" id="undoClearBtn">撤销清空</button>
      <button type="button" id="undoResetBtn">撤销重计</button>
      <button type="button" id="resetBtn">重计</button>
      <textarea id="pasteBox"></textarea>
      <button type="button" id="pasteBtn">粘贴</button>
      <button type="button" id="applyPasteBtn">应用粘贴</button>
      <div id="pasteNote"></div>
      <button type="button" id="downloadBtn">下载本地答案</button>
      <button type="button" id="copyBtn">复制为复盘文本</button>
    </div>`
}

function loadRoom(search = '?book=14&test=1&S=L&part=1&open=1') {
  vi.useFakeTimers()
  document.body.innerHTML = roomFixtureHtml()
  window.history.replaceState(null, '', `/cambridge-room/index.html${search}`)
  const messages = []
  vi.spyOn(window, 'postMessage').mockImplementation((msg, origin) => {
    messages.push({ msg, origin })
  })
  new Function(roomSource)()
  return { messages }
}

function seedFullTimer(overrides = {}) {
  const phase = (extra = {}) => ({ acc: 0, startedAt: null, done: false, ...extra })
  window.localStorage.setItem(
    'cambridge-room:v1:14:1:fulltimer',
    JSON.stringify({
      durations: { L: 32 * 60, R: 60 * 60, W: 60 * 60 },
      current: 'L',
      ...overrides,
      phases: { L: phase(), R: phase(), W: phase(), ...(overrides.phases || {}) },
    }),
  )
}

describe('cambridge-room room.js', () => {
  it('posts identifier-only view messages after render', () => {
    const { messages } = loadRoom()
    expect(messages.length).toBeGreaterThan(0)
    const first = messages[messages.length - 1]
    expect(first.msg).toEqual({
      type: 'cambridge-room:view', book: 14, test: 1, skill: 'L', part: 1,
    })
    expect(first.origin).toBe(window.location.origin)

    fireEvent.click(document.querySelector('[data-skill="R"]'))
    const after = messages[messages.length - 1]
    expect(after.msg).toEqual({
      type: 'cambridge-room:view', book: 14, test: 1, skill: 'R', part: 1,
    })
    for (const seen of messages) {
      expect(Object.keys(seen.msg).sort()).toEqual(['book', 'part', 'skill', 'test', 'type'])
    }
  })

  it('sandboxes the remote subframe, keeps the same-selection frame, and remounts on reload/reset', () => {
    loadRoom()
    const wrap = document.getElementById('frameWrap')
    const first = wrap.querySelector('iframe')
    expect(first).toBeTruthy()
    expect(first.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-forms')
    expect(first.getAttribute('allow')).toBeNull() // never autoplay
    expect(first.src).toContain('cambridgeielts.org/cambridge-ielts-14/test-1/listening/section-1')

    fireEvent.click(document.querySelector('[data-skill="L"]')) // currently selected skill
    expect(wrap.querySelector('iframe')).toBe(first)
    fireEvent.click(document.querySelectorAll('#partSeg button')[0]) // currently selected part
    expect(wrap.querySelector('iframe')).toBe(first)

    fireEvent.click(document.querySelectorAll('#partSeg button')[1]) // different part remounts
    const second = wrap.querySelector('iframe')
    expect(second).not.toBe(first)
    expect(second.src).toContain('listening/section-2')

    fireEvent.click(document.getElementById('reloadFrameBtn')) // explicit reload remounts
    const third = wrap.querySelector('iframe')
    expect(third).not.toBe(second)

    fireEvent.click(document.querySelectorAll('#partSeg button')[0]) // back to part 1
    const fourth = wrap.querySelector('iframe')
    expect(fourth).not.toBe(third)
    fireEvent.click(document.getElementById('resetBtn')) // explicit reset remounts even at same URL
    expect(wrap.querySelector('iframe')).not.toBe(fourth)
  })

  it('adds a neutral review prompt and per-skill elapsed to the copy text; download stays factual', async () => {
    // Seed before load: the room reads its timer from storage at startup.
    window.localStorage.setItem('cambridge-room:v1:14:1:L:answers', JSON.stringify({ 1: 'alpha' }))
    seedFullTimer({
      current: null,
      phases: {
        L: { acc: 120000, startedAt: null, done: false },
        W: { acc: 3661000, startedAt: null, done: false },
      },
    })
    loadRoom()
    const copied = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: txt => { copied.push(txt); return Promise.resolve() } },
    })
    fireEvent.click(document.getElementById('copyBtn'))
    expect(copied).toHaveLength(1)
    const copyText = copied[0]
    expect(copyText).toContain('请帮我复盘以下雅思本地练习记录')
    expect(copyText).toContain('听力（L）：已用 02:00')
    expect(copyText).toContain('阅读（R）：已用 00:00')
    expect(copyText).toContain('写作（W）：已用 1:01:01')
    expect(copyText).toContain('== Listening 本地答案 ==')
    expect(copyText).not.toContain('==40')
    expect(copyText).not.toContain('诊断')

    let blobSeen = null
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: blob => { blobSeen = blob; return 'blob:stub' },
    })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(document.getElementById('downloadBtn'))
    expect(blobSeen).toBeTruthy()
    const downloadText = await blobSeen.text()
    expect(downloadText).not.toContain('请帮我复盘以下雅思本地练习记录')
    expect(downloadText).not.toContain('==40')
    expect(downloadText).toContain('== Listening 本地答案 ==')
    expect(downloadText).toContain('已用 02:00')
  })

  it('catches up an expired phase on refresh and keeps a valid R2 last view', () => {
    vi.useFakeTimers()
    const now = Date.now()
    seedFullTimer({
      current: 'L',
      phases: {
        // Listening expired while away; Reading became current at the boundary.
        L: { acc: 0, startedAt: now - 32 * 60 * 1000 - 5000, done: false },
      },
    })
    window.localStorage.setItem(
      'cambridge-room:v1:14:1:last-view',
      JSON.stringify({ skill: 'R', part: 2 }),
    )
    const { messages } = loadRoom() // default entry ?S=L&part=1, not deliberate
    expect(messages[messages.length - 1].msg).toMatchObject({ skill: 'R', part: 2 })
    expect(document.querySelector('[data-skill="R"]').getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelectorAll('#partSeg button')[1].getAttribute('aria-pressed')).toBe('true')
    expect(document.getElementById('frameWrap').querySelector('iframe').src)
      .toContain('reading/passage-2')
  })

  it('catches up on refresh without overriding a deliberate valid R2 URL view', () => {
    vi.useFakeTimers()
    const now = Date.now()
    seedFullTimer({
      current: 'L',
      phases: {
        L: { acc: 0, startedAt: now - 32 * 60 * 1000 - 5000, done: false },
      },
    })
    const { messages } = loadRoom('?book=14&test=1&S=R&part=2&open=1')
    expect(messages[messages.length - 1].msg).toMatchObject({ skill: 'R', part: 2 })
    expect(document.querySelectorAll('#partSeg button')[1].getAttribute('aria-pressed')).toBe('true')
  })
})
