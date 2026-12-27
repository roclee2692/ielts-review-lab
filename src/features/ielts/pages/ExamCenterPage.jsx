import { useCallback, useEffect, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import CambridgeHub from '../cambridge/CambridgeHub.jsx'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import {
  buildExamBundleFromImportedTest,
  loadCambridgeImports,
  saveCambridgeImports,
} from '../cambridge/localImporter.js'
import ExamWorkspace from '../exam/ExamWorkspace.jsx'
import ExamReviewHub from '../exam/ExamReviewHub.jsx'
import { useExamSession } from '../exam/useExamSession.js'
import { attachImportedReview, loadExamRecords, updateSnapshotReflection } from '../exam/examRecord.js'
import { JiufenIndexPage } from '../jiufenIndex/JiufenIndexPage.jsx'
import { Badge, Button, Notice } from '../components/ui.jsx'

const CENTER_TABS = [
  ['cambridge', 'S 级 · Cambridge 11–14'],
  ['curated', 'A/B 级 · 精选 20 套与九分索引'],
  ['history', '模考记录与复盘'],
]

function notifyShellExamActive(active) {
  if (typeof document !== 'undefined') {
    if (active) document.documentElement.dataset.examActive = 'true'
    else delete document.documentElement.dataset.examActive
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ielts-exam-active', { detail: { active: Boolean(active) } }))
  }
}

function resolveExamById(examId, importedTests) {
  if (!examId || examId === C14_T1_SAMPLE_EXAM.id) return C14_T1_SAMPLE_EXAM
  const imported = importedTests?.[examId]
  return imported ? buildExamBundleFromImportedTest(imported) : null
}

function formatClock(ms) {
  const sec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000))
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
}

export default function ExamCenterPage() {
  const [params, setParams] = useSearchParams()
  const { pathname } = useLocation()
  // /ielts/curated and /ielts/cambridge share this page; an explicit ?tab= wins,
  // otherwise the pathname picks the entry tab.
  const routeTab = pathname.replace(/\/+$/, '') === '/ielts/curated' ? 'curated' : 'cambridge'
  const initialTab = CENTER_TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : routeTab
  const [tab, setTab] = useState(initialTab)
  const [importedTests, setImportedTests] = useState(() => loadCambridgeImports())
  const [records, setRecords] = useState(() => loadExamRecords())
  const { state: examSession, dispatch: dispatchExam } = useExamSession()
  const [pausedRun, setPausedRun] = useState(null)
  const [retakeNotice, setRetakeNotice] = useState('')
  const [activeRun, setActiveRun] = useState(() => {
    if (params.get('launch') !== 'sample') return null
    const scope = params.get('subject') || 'reading'
    const mode = params.get('mode') === 'practice' ? 'practice' : 'strict'
    return {
      exam: C14_T1_SAMPLE_EXAM,
      initialSubject: scope === 'full' ? 'listening' : scope,
      continuous: scope === 'full',
      mode,
      resumeOnEnter: false,
    }
  })
  const [selectedReviewId, setSelectedReviewId] = useState('')

  useEffect(() => () => notifyShellExamActive(false), [])

  const handleImportsChange = useCallback(next => {
    setImportedTests(next)
    saveCambridgeImports(next)
  }, [])

  const handleTabChange = nextTab => {
    setTab(nextTab)
    const next = new URLSearchParams(params)
    next.set('tab', nextTab)
    setParams(next, { replace: true })
  }

  // The two routes share one mounted component; follow the pathname entry unless
  // the URL carries an explicit tab choice.
  useEffect(() => {
    if (!CENTER_TABS.some(([id]) => id === params.get('tab'))) setTab(routeTab)
  }, [routeTab, params])

  const handleStartExam = useCallback(payload => {
    const exam = payload?.exam || C14_T1_SAMPLE_EXAM
    const scope = payload?.scope || 'reading'
    const mode = payload?.mode === 'practice' ? 'practice' : 'strict'
    setSelectedReviewId('')
    setRetakeNotice('')
    setPausedRun(null)
    setActiveRun({
      exam,
      initialSubject: scope === 'full' ? 'listening' : scope,
      continuous: scope === 'full',
      mode,
      resumeOnEnter: false,
    })
  }, [])

  const handleFinishSnapshot = useCallback(() => {
    setPausedRun(null)
    setRecords(loadExamRecords())
  }, [])

  const handleUpdateReflection = useCallback((attemptId, text) => {
    updateSnapshotReflection(attemptId, text)
    setRecords(loadExamRecords())
  }, [])

  const handleImportReview = useCallback((attemptId, meta) => {
    attachImportedReview(attemptId, meta)
    setRecords(loadExamRecords())
  }, [])

  const hasResumableNativeSession =
    !activeRun &&
    examSession?.environment === 'native' &&
    (examSession.status === 'running' || examSession.status === 'paused')
  const resumableExam = hasResumableNativeSession
    ? pausedRun?.exam || resolveExamById(examSession.examId, importedTests)
    : null

  const handleResumeNativeSession = useCallback(() => {
    if (!resumableExam) return
    setSelectedReviewId('')
    setRetakeNotice('')
    setActiveRun(
      pausedRun
        ? { ...pausedRun, resumeOnEnter: true }
        : {
            exam: resumableExam,
            initialSubject: examSession.subject || 'reading',
            continuous: false,
            mode: examSession.mode === 'practice' ? 'practice' : 'strict',
            resumeOnEnter: true,
          },
    )
  }, [resumableExam, pausedRun, examSession])

  const handleAbandonNativeSession = useCallback(() => {
    dispatchExam({ type: 'RESET' })
    setPausedRun(null)
    try {
      localStorage.removeItem('irl-cbt-progress-v1')
    } catch {
      // ignore storage errors
    }
  }, [dispatchExam])

  if (activeRun) {
    return (
      <ExamWorkspace
        exam={activeRun.exam}
        initialSubject={activeRun.initialSubject}
        continuous={activeRun.continuous}
        mode={activeRun.mode}
        resumeOnEnter={Boolean(activeRun.resumeOnEnter)}
        onFinishSnapshot={handleFinishSnapshot}
        onActiveChange={notifyShellExamActive}
        onExit={() => {
          notifyShellExamActive(false)
          setPausedRun(activeRun)
          setActiveRun(null)
          setRecords(loadExamRecords())
        }}
      />
    )
  }

  const selectedSnapshot = selectedReviewId ? records.find(r => r.attemptId === selectedReviewId) : null
  if (selectedSnapshot) {
    return (
      <ExamReviewHub
        snapshot={selectedSnapshot}
        history={records}
        onUpdateReflection={handleUpdateReflection}
        onImportReview={handleImportReview}
        onRetake={() => {
          const matchedExam = resolveExamById(selectedSnapshot.examId, importedTests)
          if (!matchedExam) {
            setSelectedReviewId('')
            setRetakeNotice(
              `未在本机找到原套题「${selectedSnapshot.title || selectedSnapshot.examId}」的完整题库数据，请先在剑桥真题中心重新导入后再重考。`,
            )
            return
          }
          setSelectedReviewId('')
          setRetakeNotice('')
          setPausedRun(null)
          setActiveRun({
            exam: matchedExam,
            initialSubject: selectedSnapshot.subject === 'full' ? 'listening' : selectedSnapshot.subject,
            continuous: selectedSnapshot.subject === 'full',
            mode: selectedSnapshot.mode === 'practice' ? 'practice' : 'strict',
            resumeOnEnter: false,
          })
        }}
        onBack={() => setSelectedReviewId('')}
      />
    )
  }

  return (
    <div className="space-y-4">
      {hasResumableNativeSession && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent-border bg-accent-soft/60 px-4 py-3">
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-fg">
              进行中的模考已暂停：{examSession.examTitle || examSession.examId} · 剩余 {formatClock(examSession.remainingMs)}
            </p>
            <p className="text-[11px] text-fg-muted">
              答题记录、高亮与剩余时间已保留，可继续作答或放弃并重置计时器。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {resumableExam && (
              <Button size="sm" onClick={handleResumeNativeSession}>继续模考</Button>
            )}
            <Button size="sm" variant="subtle" onClick={handleAbandonNativeSession}>放弃并重置计时</Button>
          </div>
        </div>
      )}

      {retakeNotice && (
        <Notice tone="warning" title="无法直接重考原套题">
          {retakeNotice}
        </Notice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-fg-faint">IELTS Review Lab · v1.0</p>
          <h1 className="text-lg font-bold text-fg">独立模考与智能复盘中心</h1>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="模考中心分区">
          {CENTER_TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => handleTabChange(id)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                tab === id
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-border-soft bg-surface text-fg-muted hover:border-border-strong'
              }`}
            >
              {label}{id === 'history' && records.length > 0 ? ` (${records.length})` : ''}
            </button>
          ))}
        </div>
      </div>

      {tab === 'cambridge' && (
        <CambridgeHub
          onStartExam={handleStartExam}
          importedTests={importedTests}
          onImportsChange={handleImportsChange}
        />
      )}

      {tab === 'curated' && <JiufenIndexPage />}

      {tab === 'history' && (
        <div className="space-y-3">
          {records.length === 0 ? (
            <div className="rounded-xl border border-border-soft bg-surface p-5 text-xs text-fg-muted">
              暂无模考提交快照。可在「S 级 · Cambridge 11–14」启动 C14-T1 结构样板或导入授权本地真题，交卷后自动生成不可变复盘档案。
            </div>
          ) : (
            records.map(rec => (
              <div key={rec.attemptId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-soft bg-surface p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-sm text-fg">{rec.title || rec.examId}</strong>
                    <Badge tone={rec.tier === 'S' ? 'accent' : rec.tier === 'sample' ? 'warning' : 'neutral'}>
                      {rec.tier === 'sample' ? '结构样板' : `${rec.tier} 级`}
                    </Badge>
                    <Badge tone={rec.mode === 'strict' ? 'info' : 'neutral'}>{rec.mode === 'strict' ? '严格模考' : '练习模式'}</Badge>
                    {rec.interrupted && <Badge tone="warning">含中断记录</Badge>}
                  </div>
                  <p className="text-xs text-fg-muted">
                    {new Date(rec.createdAt).toLocaleString('zh-CN')} · 科目：{rec.subject} ·
                    {rec.summary?.totalQuestions != null ? ` 客观题 ${rec.summary.correctCount ?? 0}/${rec.summary.totalQuestions}` : ' 主观/伴随记录'}
                    {rec.summary?.estimatedBand != null ? ` · 参考 Band ${rec.summary.estimatedBand}` : ''}
                  </p>
                </div>
                <Button variant="subtle" className="text-xs" onClick={() => setSelectedReviewId(rec.attemptId)}>
                  打开复盘与 AI 提示词 →
                </Button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
