import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import './onlineRoom.css'

const PART_RANGES = { L: 4, R: 3, W: 2 }

function clampInt(raw, lo, hi, fallback) {
  const n = Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isInteger(n) || n < lo || n > hi) return fallback
  return n
}

export function parseOnlineParams(searchParams) {
  const book = clampInt(searchParams.get('book'), 11, 14, 14)
  const test = clampInt(searchParams.get('test'), 1, 4, 1)
  const rawSkill = String(searchParams.get('S') || 'L').toUpperCase()
  const skill = Object.hasOwn(PART_RANGES, rawSkill) ? rawSkill : 'L'
  const part = clampInt(searchParams.get('part'), 1, PART_RANGES[skill], 1)
  return { book, test, skill, part }
}

export function onlineExternalUrl(book, test) {
  return `https://cambridgeielts.org/cambridge-ielts-${book}/test-${test}`
}

// 内置 room 页在渲染后只回传标识（book/test/skill/part），永不回传答案或任意 URL。
export const ROOM_VIEW_MESSAGE_TYPE = 'cambridge-room:view'

function sameViewIds(a, b) {
  return (
    a.book === b.book && a.test === b.test && a.skill === b.skill && a.part === b.part
  )
}

// Strict identifier: an integer (or canonical digit string) inside the range, nothing else.
function strictViewInt(value, lo, hi) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= lo && value <= hi) return value
  if (typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)) {
    const n = Number(value)
    if (n >= lo && n <= hi) return n
  }
  return null
}

/**
 * Validate a message allegedly from the local room iframe.
 * Requires the exact contentWindow of our iframe and an origin matching the
 * local page (file: opaque origin 'null' is allowed only for that exact source).
 * Returns clamped identifiers only — never any URL from the message payload.
 */
export function parseRoomViewMessage(event, expectedSource, expectedOrigin) {
  if (!event || !expectedSource || event.source !== expectedSource) return null
  if (expectedOrigin === 'null') {
    if (event.origin !== 'null' && event.origin !== '') return null
  } else if (!expectedOrigin || event.origin !== expectedOrigin) {
    return null
  }
  const data = event.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  if (data.type !== undefined && data.type !== ROOM_VIEW_MESSAGE_TYPE) return null
  for (const key of ['url', 'href', 'answers', 'answer']) {
    if (key in data) return null
  }
  const book = strictViewInt(data.book, 11, 14)
  const test = strictViewInt(data.test, 1, 4)
  const skill = data.skill ?? data.S
  if (book == null || test == null || !Object.hasOwn(PART_RANGES, skill)) return null
  const part = strictViewInt(data.part, 1, PART_RANGES[skill])
  if (part == null) return null
  return { book, test, skill, part }
}

function localExpectedOrigin() {
  if (typeof window === 'undefined') return ''
  return window.location?.protocol === 'file:' ? 'null' : window.location.origin || ''
}

// 与 Listening.jsx 同一资源定位规则：web 走 BASE_URL；mac 壳经 file:// 加载 dist/index.html，
// BASE_URL('/') 会指到文件系统根，file 协议下必须相对 index.html 解析。
export function onlineRoomSrc({ book, test, skill, part }) {
  const rel = `cambridge-room/index.html?book=${book}&test=${test}&S=${skill}&part=${part}&open=1`
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') return rel
  const base = import.meta.env?.BASE_URL || '/'
  return `${base.replace(/\/+$/, '')}/${rel}`
}

/**
 * 在线自习室外框：只负责路由参数、返回与外部原页备用链接。
 * 计时、答题卡、本地持久化全部由内置 cambridge-room 页面自身负责；
 * 本组件不读写正式模考会话、不触发自动恢复、不把在线页面计入已导入/官方成绩。
 */
export default function OnlineRoom() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const frameRef = useRef(null)
  const [frameFailed, setFrameFailed] = useState(false)
  const urlIds = parseOnlineParams(searchParams)
  // The iframe src/key follow frameIds, NOT the live URL ids: a selection made
  // inside the room only rewrites the outer URL (replace), so the child frame
  // (and any audio playing in it) is never recreated for inner changes.
  // An outer navigation while mounted (ids differing from what the inner frame
  // last reported) does repoint the frame, preserving direct-link behaviour.
  const [frameIds, setFrameIds] = useState(urlIds)
  const [prevUrlIds, setPrevUrlIds] = useState(urlIds)
  const innerIdsRef = useRef(urlIds)
  const liveRef = useRef({ urlIds, location })
  liveRef.current = { urlIds, location }
  if (!sameViewIds(prevUrlIds, urlIds)) {
    setPrevUrlIds(urlIds)
    if (!sameViewIds(urlIds, innerIdsRef.current)) {
      innerIdsRef.current = urlIds
      setFrameIds(urlIds)
      setFrameFailed(false)
    }
  }
  const { book, test } = urlIds
  const externalUrl = onlineExternalUrl(book, test)

  useEffect(() => {
    const onMessage = event => {
      const ids = parseRoomViewMessage(
        event,
        frameRef.current?.contentWindow,
        localExpectedOrigin(),
      )
      if (!ids) return
      innerIdsRef.current = ids
      if (sameViewIds(ids, liveRef.current.urlIds)) return
      const loc = liveRef.current.location
      const search = `?book=${ids.book}&test=${ids.test}&S=${ids.skill}&part=${ids.part}`
      // replace (not push) + preserved location.state: history depth/back are
      // untouched. Navigating via the Router (pathname/search/hash from
      // useLocation) keeps both BrowserRouter URLs and HashRouter/file hashes.
      navigate(
        { pathname: loc.pathname, search, hash: loc.hash },
        { replace: true, state: loc.state },
      )
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [navigate])

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.state?.idx > 0) navigate(-1)
    else navigate('/ielts/cambridge')
  }

  return (
    <main className="online-room" data-testid="online-room">
      <header className="online-room-head">
        <button type="button" className="online-room-back" data-testid="online-room-back" onClick={handleBack}>
          ← 返回在线功能
        </button>
        <span className="online-room-source" data-testid="online-room-disclosure">
          第三方题页 · 需联网 | 请在右侧作答，自动保存到本机
        </span>
        <a
          className="online-room-external"
          data-testid="online-room-external"
          href={externalUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          题目原页↗
        </a>
      </header>

      {frameFailed && (
        <p className="online-room-fallback" data-testid="online-room-fallback" role="status">
          内置在线页未能加载，请点上方「题目原页↗」打开，或返回选择本地卷。
        </p>
      )}

      <div className="online-room-framewrap">
        <iframe
          ref={frameRef}
          key={`online-room:${frameIds.book}:${frameIds.test}:${frameIds.skill}:${frameIds.part}`}
          className="online-room-frame"
          data-testid="online-room-frame"
          title={`剑${book} Test ${test}（第三方在线原页）`}
          src={onlineRoomSrc(frameIds)}
          loading="eager"
          referrerPolicy="no-referrer"
          onError={() => setFrameFailed(true)}
        />
      </div>
    </main>
  )
}
