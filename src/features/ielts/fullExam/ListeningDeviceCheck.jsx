import { useEffect, useRef, useState } from 'react'
import { LISTENING_AUDIO_MANIFEST } from './audioManifest.js'
import './Listening.css'

// 与 Listening.jsx 同一资源定位规则：web 走 BASE_URL；mac 壳经 file:// 加载 dist/index.html，
// BASE_URL('/') 会指到文件系统根，file 协议下必须相对 index.html 解析。
const audioUrl = (file) => {
  const base = import.meta.env.BASE_URL || '/'
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') {
    const rel = base === '/' ? '' : base.replace(/^\/+/, '')
    return `${rel}${rel && !rel.endsWith('/') ? '/' : ''}ielts-exam/${file}`
  }
  return `${base}ielts-exam/${file}`
}

/**
 * 听力设备试音（正式开考前由外层考试壳调用）。
 *
 * 约定：只有当音频真的开始出声（`playing` 事件）且音量大于 0 后，确认按钮才可用；
 * 此时 onReady(true) 表示“用户听到了声音且确认音量”。音量拉到 0 时不得确认。
 * 自动播放被浏览器拦截时给出可见的重试按钮，绝不静默失败。
 */
export default function ListeningDeviceCheck({ volume = 1, onVolume, onReady }) {
  const audioRef = useRef(null)
  const heardRef = useRef(false)
  const [heard, setHeard] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const clamped = clampVolume(volume)
  const volumeSilent = clamped <= 0

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = clampVolume(volume)
  }, [volume])

  const play = async () => {
    setBlocked(false)
    const audio = audioRef.current
    if (!audio) return
    audio.currentTime = 0
    audio.volume = clampVolume(volume)
    try {
      await audio.play()
      // play() resolve 也可能只是“开始加载”，真正出声以 playing 事件为准。
    } catch {
      setBlocked(true)
    }
  }

  const handlePlaying = () => {
    if (heardRef.current) return
    heardRef.current = true
    setHeard(true)
  }

  const confirm = () => {
    if (!heardRef.current || volumeSilent) return
    audioRef.current?.pause()
    onReady?.(true)
  }

  return (
    <div className="cxl-device" role="group" aria-label="Listening device check">
      <p className="cxl-device-title">Sound check</p>
      <p className="cxl-device-text">
        Play the sample clip. If the voice is clear, adjust the volume, then confirm. Use headphones if you have
        them.
      </p>
      <audio
        ref={audioRef}
        src={audioUrl(LISTENING_AUDIO_MANIFEST.deviceCheck.file)}
        preload="auto"
        onPlaying={handlePlaying}
      />
      <div className="cxl-device-controls">
        <button type="button" className="cxl-btn" onClick={play}>Play sound check</button>
        <label className="cxl-volume">
          <span>Volume</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(clamped * 100)}
            aria-label="Playback volume"
            onChange={(event) => onVolume?.(Number(event.target.value) / 100)}
          />
          <span className="cxl-volume-value">{Math.round(clamped * 100)}%</span>
        </label>
        <button type="button" className="cxl-btn cxl-btn-primary" disabled={!heard || volumeSilent} onClick={confirm}>
          I hear it — confirm
        </button>
      </div>
      {blocked && (
        <p className="cxl-blocked" role="alert">
          The browser blocked automatic playback. Press “Play sound check” again to start it manually.
        </p>
      )}
      {volumeSilent && <p className="cxl-device-hint">Volume is at 0% — raise it above zero before confirming.</p>}
      {!heard && !blocked && !volumeSilent && (
        <p className="cxl-device-hint">Waiting for the clip to play before confirmation is possible.</p>
      )}
    </div>
  )
}

function clampVolume(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return 1
  return Math.min(1, Math.max(0, n))
}
