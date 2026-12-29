/**
 * FullExamHome — /ielts/exam 整卷模考首页（纯 UI 层）。
 * 只负责选择样卷 / 接收导入卷并挂载 ./ExamRunner.jsx；
 * 作答进度与恢复状态一律来自 ./conductor.js，本组件不直接读写存储。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import ExamRunner from './ExamRunner.jsx'
import FullPaperImport from './FullPaperImport.jsx'
import { loadSnapshot } from './conductor.js'
import { revokeExamAudioUrls } from './fullPaperImport.js'
import { LISTENING_AUDIO_MANIFEST } from './audioManifest.js'
import { LONG_SAMPLE } from './longSample.js'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import './fullExamHome.css'

const RUNNING_STATUSES = new Set(['running', 'in_progress', 'in-progress', 'paused', 'active', 'ongoing'])
const FINISHED_STATUSES = new Set(['finished', 'completed', 'submitted', 'done', 'graded'])

function normalizeStatus(raw, attempt) {
  const status = String(raw || '').toLowerCase()
  if (RUNNING_STATUSES.has(status)) return 'running'
  if (FINISHED_STATUSES.has(status)) return 'finished'
  if (attempt && (attempt.finishedAt || attempt.submittedAt || attempt.completedAt)) return 'finished'
  if (attempt && attempt.running === true) return 'running'
  // 未知状态一律按“仅展示、不自动开考”处理，避免误恢复或误开新卷。
  return 'finished'
}

function normalizeAttempt(raw) {
  if (!raw || typeof raw !== 'object') return null
  const examId = raw.examId || raw.exam_id || raw.exam?.id || (typeof raw.id === 'string' ? raw.id : '') || ''
  if (!examId) return null
  return {
    examId,
    status: normalizeStatus(raw.status || raw.state || raw.phase, raw),
    title: raw.title || raw.exam?.title || '',
  }
}

function normalizeAttempts(snapshot) {
  if (!snapshot) return []
  if (Array.isArray(snapshot)) return snapshot.map(normalizeAttempt).filter(Boolean)
  if (Array.isArray(snapshot.attempts)) return snapshot.attempts.map(normalizeAttempt).filter(Boolean)
  if (Array.isArray(snapshot.records)) return snapshot.records.map(normalizeAttempt).filter(Boolean)
  if (Array.isArray(snapshot.history)) return snapshot.history.map(normalizeAttempt).filter(Boolean)
  const finished = Array.isArray(snapshot.finished)
    ? snapshot.finished.map(normalizeAttempt).filter(Boolean)
    : []
  const running = normalizeAttempt(snapshot.running || snapshot.current)
  if (running) return [running, ...finished]
  const single = normalizeAttempt(snapshot)
  return single ? [single, ...finished] : finished
}

function resolveExamById(examId) {
  if (!examId) return null
  if (LONG_SAMPLE && LONG_SAMPLE.id === examId) return LONG_SAMPLE
  if (C14_T1_SAMPLE_EXAM && C14_T1_SAMPLE_EXAM.id === examId) return C14_T1_SAMPLE_EXAM
  return null
}

function formatSeconds(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const minutes = Math.floor(sec / 60)
  const rest = sec % 60
  return minutes ? `${minutes} 分 ${String(rest).padStart(2, '0')} 秒` : `${rest} 秒`
}

function formatTotalMinutes(minutes) {
  const total = Math.round(Number(minutes) || 0)
  if (total <= 0) return ''
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (hours && rest) return `约 ${hours} 小时 ${rest} 分`
  if (hours) return `约 ${hours} 小时`
  return `约 ${rest} 分钟`
}

function quickListeningSummary() {
  const parts = Array.isArray(LISTENING_AUDIO_MANIFEST?.parts) ? LISTENING_AUDIO_MANIFEST.parts : []
  const audioSec = parts.reduce((sum, part) => sum + (Number(part?.durationSec) || 0), 0)
  if (!audioSec) return null
  const reviewSec = Number(LISTENING_AUDIO_MANIFEST?.reviewSeconds) || 0
  const reviewText = reviewSec ? ` · 誊写检查 ${Math.round(reviewSec / 60)} 分钟` : ''
  return {
    audioSec,
    totalMinutes: (audioSec + reviewSec) / 60,
    text: `录音 ${formatSeconds(audioSec)}${reviewText}`,
  }
}

function writingTaskCount(writing) {
  if (!writing || typeof writing !== 'object') return null
  const pair = [writing.task1, writing.task2].filter(Boolean).length
  if (pair) return pair
  if (Array.isArray(writing.tasks) && writing.tasks.length) return writing.tasks.length
  return null
}

function buildSectionRows(exam, quickAudio) {
  if (!exam) return []
  const durations = exam.durationMinutes || {}
  const listening = exam.listening || {}
  const reading = exam.reading || {}
  const writing = exam.writing || {}
  const rows = []

  const listeningBits = []
  if (quickAudio) listeningBits.push(quickAudio.text)
  else if (durations.listening != null) listeningBits.push(`${Math.round(durations.listening)} 分钟`)
  if (Array.isArray(listening.parts) && listening.parts.length) listeningBits.push(`${listening.parts.length} 段录音`)
  if (listening.totalQuestions != null) listeningBits.push(`${listening.totalQuestions} 题`)
  if (listeningBits.length) rows.push(['听力', listeningBits])

  const readingBits = []
  if (durations.reading != null) readingBits.push(`${Math.round(durations.reading)} 分钟`)
  if (Array.isArray(reading.passages) && reading.passages.length) readingBits.push(`${reading.passages.length} 篇文章`)
  if (reading.totalQuestions != null) readingBits.push(`${reading.totalQuestions} 题`)
  if (readingBits.length) rows.push(['阅读', readingBits])

  const writingBits = []
  if (durations.writing != null) writingBits.push(`${Math.round(durations.writing)} 分钟`)
  const tasks = writingTaskCount(writing)
  if (tasks) writingBits.push(`${tasks} 篇作文`)
  if (writingBits.length) rows.push(['写作', writingBits])

  return rows
}

function examTotalMinutes(exam, quickAudio) {
  if (!exam) return 0
  const durations = exam.durationMinutes || {}
  const listening = quickAudio ? quickAudio.totalMinutes : Number(durations.listening) || 0
  return listening + (Number(durations.reading) || 0) + (Number(durations.writing) || 0)
}

export default function FullExamHome() {
  const [activeExam, setActiveExam] = useState(null)
  const [recoverId, setRecoverId] = useState('')
  const [onlineBook, setOnlineBook] = useState(14)
  const [onlineTest, setOnlineTest] = useState(1)

  const quickAudio = useMemo(() => quickListeningSummary(), [])

  const applySnapshot = useCallback(snapshot => {
    const attempts = normalizeAttempts(snapshot)
    if (!attempts.length) return
    const running = attempts.find(attempt => attempt.status === 'running')
    if (running) {
      const match = resolveExamById(running.examId)
      if (match) {
        setActiveExam(match)
      } else {
        // 未导入的套题：交给 FullPaperImport 按 resumeId 恢复，绝不退回别的卷。
        setRecoverId(running.examId)
      }
      return
    }
    // 已交卷（finished）也要在刷新后恢复：可解析的卷直接挂载 runner，
    // ExamRunner 会按 examId 恢复快照并展示成绩页，不会重新开考。
    const finished = attempts.find(attempt => attempt.status === 'finished')
    if (finished) {
      const match = resolveExamById(finished.examId)
      if (match) setActiveExam(match)
      else setRecoverId(finished.examId)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    try {
      Promise.resolve(loadSnapshot())
        .then(snapshot => {
          if (!cancelled) applySnapshot(snapshot)
        })
        .catch(() => {
          // 无快照 / conductor 未就绪时不拦截首页，正常展示两个入口。
        })
    } catch {
      // 同步抛错同样不拦截首页。
    }
    return () => {
      cancelled = true
    }
  }, [applySnapshot])

  const examIsActive = Boolean(activeExam)
  // 用 useLayoutEffect：runner 挂载的同一帧、绘制之前就同步 examActive，
  // 否则被动 useEffect 晚一拍，恢复场景下工具栏/侧栏会短暂可见。
  useLayoutEffect(() => {
    if (!examIsActive || typeof document === 'undefined') return undefined
    document.documentElement.dataset.examActive = 'true'
    // Shell 同时监听 window 与 document，两边都通知，避免工具栏/侧栏残留。
    window.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: true } }))
    document.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: true } }))
    return () => {
      delete document.documentElement.dataset.examActive
      window.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: false } }))
      document.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: false } }))
    }
  }, [examIsActive])

  const handleSelectExam = useCallback(exam => {
    if (!exam || typeof exam !== 'object' || !exam.id) return
    setRecoverId('')
    setActiveExam(exam)
  }, [])

  // 只卸载 runner，不触碰任何作答数据；真正恢复/放弃由 conductor 与 runner 决定。
  const handleRunnerBack = useCallback(() => setActiveExam(null), [])

  // Blob URL 生命周期：导入卷的音频 URL 是 loadImportedPaper 现场创建的 objectURL。
  // 只在明确离开（退出 runner、切换卷或整页卸载）时回收；runner 挂载期间绝不 revoke，
  // 否则刷新前的播放会中断。revokeExamAudioUrls 只处理 blob: 前缀，样板卷静态路径不受影响。
  useEffect(() => {
    return () => {
      if (activeExam) revokeExamAudioUrls(activeExam)
    }
  }, [activeExam])

  const panels = useMemo(() => ([
    {
      key: 'full',
      testId: 'fex-card-full',
      buttonTestId: 'fex-start-full',
      className: 'fex-panel--primary',
      chip: '推荐',
      total: formatTotalMinutes(examTotalMinutes(LONG_SAMPLE)),
      title: '完整学术卷',
      subtitle: LONG_SAMPLE?.title || '同一份原创合成样卷的完整时长版本',
      exam: LONG_SAMPLE,
      quickAudio: null,
      buttonLabel: '开始完整模考',
      disabledLabel: '完整样卷未就绪',
      hint: '一键开考 · 按听力 → 阅读 → 写作顺序连续进行',
    },
    {
      key: 'quick',
      testId: 'fex-card-quick',
      buttonTestId: 'fex-start-quick',
      className: 'fex-panel--quick',
      chip: '快速',
      total: formatTotalMinutes(examTotalMinutes(C14_T1_SAMPLE_EXAM, quickAudio)),
      title: '快速体验卷',
      subtitle: C14_T1_SAMPLE_EXAM?.title || '同一份原创合成样卷的精简时长版本',
      exam: C14_T1_SAMPLE_EXAM,
      quickAudio,
      buttonLabel: '开始快速体验',
      disabledLabel: '快速样卷未就绪',
      hint: '一键开考 · 同一份原创样卷的精简时长版本',
    },
  ]), [quickAudio])

  if (activeExam) {
    return (
      <div className="fex-stage" data-testid="fex-stage">
        <ExamRunner exam={activeExam} onBack={handleRunnerBack} />
      </div>
    )
  }

  return (
    <main className="fex-home" data-testid="fex-home">
      <header className="fex-head">
        <p className="fex-eyebrow">IELTS Academic · 整卷模考</p>
        <h1>整卷模考</h1>
        <p className="fex-lede">
          一次连续完成听力、阅读与写作，交卷后自动生成本机复盘档案。
        </p>
      </header>

      <section className="fex-online" data-testid="fex-online-entry">
        <div>
          <h2>剑桥 11–14 · 在线做题</h2>
          <p data-testid="fex-online-disclosure">
            在线题源由第三方提供 · 需联网 · 本地答题卡（不计入本地已导入 / 官方真题成绩，不影响正式模考恢复）
          </p>
        </div>
        <div className="fex-online-controls">
          <label>
            册
            <select
              aria-label="在线题源册号"
              data-testid="fex-online-book"
              value={onlineBook}
              onChange={e => setOnlineBook(Number(e.target.value))}
            >
              {[11, 12, 13, 14].map(book => <option key={book} value={book}>剑 {book}</option>)}
            </select>
          </label>
          <label>
            Test
            <select
              aria-label="在线题源套号"
              data-testid="fex-online-test"
              value={onlineTest}
              onChange={e => setOnlineTest(Number(e.target.value))}
            >
              {[1, 2, 3, 4].map(test => <option key={test} value={test}>Test {test}</option>)}
            </select>
          </label>
          <Link
            className="fex-btn-primary"
            data-testid="fex-online-start"
            to={`/ielts/online?book=${onlineBook}&test=${onlineTest}`}
          >
            在线开考
          </Link>
        </div>
      </section>

      <p className="fex-note" data-testid="fex-disclaimer">
        下方两个入口是<b>同一份 100% 原创合成样卷</b>的两种时长，仅用于跑通真实机考流程：
        均非剑桥官方真题，不计入已核验真题成绩。
      </p>

      {recoverId && (
        <section className="fex-recover" data-testid="fex-recover">
          <h2>检测到未恢复的整卷记录</h2>
          <p>
            上次的试卷（{recoverId}）尚未导入本机，可能是进行中的作答或已交卷的成绩。
            请在下方重新导入该套题以恢复进度或查看成绩；已保存的数据不会被清除，
            在此之前不会开始任何新卷。
          </p>
        </section>
      )}

      {panels.map(panel => {
        const rows = buildSectionRows(panel.exam, panel.quickAudio)
        const disabled = !panel.exam
        return (
          <section
            key={panel.key}
            className={`fex-panel ${panel.className}`}
            data-testid={panel.testId}
          >
            <div className="fex-panel-body">
              <p className="fex-kicker">
                <span className="fex-chip">{panel.chip}</span>
                {panel.total && <span className="fex-kicker-total">{panel.total}</span>}
              </p>
              <h2>{panel.title}</h2>
              {panel.subtitle && <p className="fex-panel-sub">{panel.subtitle}</p>}
              {rows.length > 0 && (
                <ul className="fex-meta">
                  {rows.map(([label, bits]) => (
                    <li key={label}>
                      <strong>{label}</strong>
                      <span>{bits.join(' · ')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="fex-panel-action">
              <button
                type="button"
                className={panel.key === 'full' ? 'fex-btn-primary' : 'fex-btn-secondary'}
                data-testid={panel.buttonTestId}
                disabled={disabled}
                onClick={() => handleSelectExam(panel.exam)}
              >
                {disabled ? panel.disabledLabel : panel.buttonLabel}
              </button>
              <p className="fex-btn-hint">{panel.hint}</p>
            </div>
          </section>
        )
      })}

      <section className="fex-import" data-testid="fex-import-slot">
        <div className="fex-section-head">
          <h2>本地导入</h2>
          <p>导入本机已保存的 Cambridge 11–14 结构化试卷与 4 段本地音频后，即可在此整卷开考。</p>
        </div>
        <FullPaperImport resumeId={recoverId || undefined} onSelect={handleSelectExam} />
      </section>

      <footer className="fex-foot">
        <Link className="fex-legacy-link" data-testid="fex-legacy-link" to="/ielts/cambridge">
          单科练习与历史复盘请前往剑桥模考中心 →
        </Link>
      </footer>
    </main>
  )
}
