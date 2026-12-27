import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_IELTS_SETTINGS,
  IELTS_KEYS,
  loadIeltsSettings,
  loadIeltsValue,
  saveIeltsSettings,
  saveIeltsValue,
} from '../../../services/storage/IeltsStore.js'
import { loadMistakeStore } from '../../../services/storage/MistakesStore.js'
import { buildRequestPreview, invokeTemplate } from '../ai/client.js'
import { buildMockOutput } from '../ai/mock.js'
import { appendModelAudit, updateAuditEvidence, verifyTemplateEvidence } from '../ai/auditLog.js'
import { Button, Modal, Notice } from '../components/ui.jsx'
import {
  applyReviewGrade, buildReviewQueue, dateKey, emptyReviewSchedule, normalizeReviewSchedule,
  promoteScheduleForMastery, scheduleDelayedRetestEntry,
} from '../domain/spacedRepetition.js'
import { emptyReadingState } from '../domain/readingBank.js'
import {
  clearDrillDraftField, emptyDrillState, grammarWeakEntry, normalizeDrillState, saveDrillDraft,
  weakDrills, writingWeakEntry,
} from '../domain/sentenceTraining.js'

const IeltsContext = createContext(null)

export function IeltsProvider({ children }) {
  const [settings, setSettingsState] = useState(() => ({ ...DEFAULT_IELTS_SETTINGS, ...loadIeltsSettings() }))
  const [records, setRecords] = useState(() => loadMistakeStore().records)
  const [vocabState, setVocabState] = useState(() => loadIeltsValue(IELTS_KEYS.vocab, { favorites: [], custom: [] }))
  const [replacements, setReplacements] = useState(() => loadIeltsValue(IELTS_KEYS.replacements, []))
  const [knowledgeState, setKnowledgeState] = useState(() => loadIeltsValue(IELTS_KEYS.knowledge, { notes: [], edited: {} }))
  const [reviewSchedule, setReviewSchedule] = useState(() => normalizeReviewSchedule(loadIeltsValue(IELTS_KEYS.reviewSchedule, emptyReviewSchedule())))
  const [drillState, setDrillState] = useState(() => normalizeDrillState(loadIeltsValue(IELTS_KEYS.drills, emptyDrillState())))
  const drillStateRef = useRef(drillState)
  const scheduleRef = useRef(reviewSchedule)
  drillStateRef.current = drillState
  scheduleRef.current = reviewSchedule
  const [todayKey, setTodayKey] = useState(() => dateKey())
  useEffect(() => {
    const id = setInterval(() => {
      const nextKey = dateKey()
      setTodayKey(prev => (prev === nextKey ? prev : nextKey))
    }, 60000)
    return () => clearInterval(id)
  }, [])
  const [modelRequest, setModelRequest] = useState(null)
  const [modelError, setModelError] = useState('')
  const [modelBusy, setModelBusy] = useState(false)
  // 多轮追问时每条都弹确认太打断。用户可以选“这次打开期间不再询问”：只存在内存里，刷新即恢复。
  const [skipConfirm, setSkipConfirm] = useState('') // '' | 'real' | 'mock'
  const [rememberChoice, setRememberChoice] = useState(false)

  const updateSettings = useCallback(patch => {
    const next = saveIeltsSettings(patch)
    setSettingsState(next)
    return next
  }, [])

  const refreshRecords = useCallback(() => {
    const next = loadMistakeStore().records
    setRecords(next)
    return next
  }, [])

  const updateVocab = useCallback(patch => {
    setVocabState(previous => {
      const next = { ...previous, ...patch }
      saveIeltsValue(IELTS_KEYS.vocab, next)
      return next
    })
  }, [])

  const addReplacement = useCallback(pair => {
    setReplacements(previous => {
      const id = `${pair.question}→${pair.passage}`
      if (previous.some(item => item.id === id)) return previous
      const next = [{ ...pair, id, createdAt: Date.now() }, ...previous]
      saveIeltsValue(IELTS_KEYS.replacements, next)
      return next
    })
  }, [])

  const updateKnowledge = useCallback(patch => {
    setKnowledgeState(previous => {
      const next = { ...previous, ...patch }
      saveIeltsValue(IELTS_KEYS.knowledge, next)
      return next
    })
  }, [])

  const replaceReviewSchedule = useCallback(schedule => {
    const next = normalizeReviewSchedule(schedule)
    scheduleRef.current = next
    saveIeltsValue(IELTS_KEYS.reviewSchedule, next)
    setReviewSchedule(next)
    return next
  }, [])

  // Synchronous ref-backed persistence avoids React 18 batching drops on rapid exit / pagehide.
  const updateDrillState = useCallback(updater => {
    const previous = drillStateRef.current
    const next = normalizeDrillState(typeof updater === 'function' ? updater(previous) : updater)
    drillStateRef.current = next
    saveIeltsValue(IELTS_KEYS.drills, next)
    setDrillState(next)
    return next
  }, [])

  const flushDrillDraft = useCallback((key, patch) => {
    if (!key || !patch) return drillStateRef.current
    const base = normalizeDrillState(drillStateRef.current)
    const next = saveDrillDraft(base, key, patch)
    drillStateRef.current = next
    saveIeltsValue(IELTS_KEYS.drills, next)
    setDrillState(next)
    return next
  }, [])

  const clearDrillDraftFieldNow = useCallback((key, field) => {
    if (!key || !field) return drillStateRef.current
    const base = normalizeDrillState(drillStateRef.current)
    const next = clearDrillDraftField(base, key, field)
    drillStateRef.current = next
    saveIeltsValue(IELTS_KEYS.drills, next)
    setDrillState(next)
    return next
  }, [])

  const scheduleDelayedRetest = useCallback((kind, item, days = 3) => {
    if (!item?.id || !['grammar', 'writing'].includes(kind)) return scheduleRef.current
    const entry = kind === 'grammar' ? grammarWeakEntry(item) : writingWeakEntry(item)
    const next = scheduleDelayedRetestEntry(scheduleRef.current, kind, item.id, {
      title: entry?.title || item.id,
      prompt: entry?.prompt || '',
      answer: entry?.answer || '',
    }, days)
    scheduleRef.current = next
    saveIeltsValue(IELTS_KEYS.reviewSchedule, next)
    setReviewSchedule(next)
    return next
  }, [])

  const resetLearnerCollections = useCallback(() => {
    setVocabState({ favorites: [], custom: [], reading: emptyReadingState() })
    setReplacements([])
    setKnowledgeState({ notes: [], edited: {} })
    const empty = emptyDrillState()
    drillStateRef.current = empty
    setDrillState(empty)
  }, [])

  const gradeReviewItem = useCallback((item, grade) => {
    setReviewSchedule(previous => {
      const next = applyReviewGrade(previous, item, grade)
      saveIeltsValue(IELTS_KEYS.reviewSchedule, next)
      return next
    })
  }, [])

  const promoteReviewEntry = useCallback((kind, sourceId) => {
    setReviewSchedule(previous => {
      const next = promoteScheduleForMastery(previous, kind, sourceId)
      if (next === previous) return previous
      saveIeltsValue(IELTS_KEYS.reviewSchedule, next)
      return next
    })
  }, [])

  const runReal = useCallback(async (templateId, variables) => {
    const result = await invokeTemplate(templateId, variables, {
      settings,
      onAudit: event => appendModelAudit(event),
    })
    if (result.meta?.auditId) {
      const verification = verifyTemplateEvidence(templateId, variables, result.data)
      if (verification) updateAuditEvidence(result.meta.auditId, verification)
    }
    return result
  }, [settings])

  const requestModel = useCallback((templateId, variables) => new Promise(resolve => {
    try {
      const preview = buildRequestPreview(templateId, variables, settings)
      setModelError('')
      if (skipConfirm === 'mock' || (skipConfirm === 'real' && !settings.apiKey)) {
        resolve(buildMockOutput(templateId, variables))
        return
      }
      if (skipConfirm === 'real') {
        runReal(templateId, variables).then(resolve, error => {
          // A failure falls back to the dialog so the learner sees the error and can retry.
          setModelError(error.message)
          setModelRequest({ preview, variables, resolve })
        })
        return
      }
      setModelRequest({ preview, variables, resolve })
    } catch (error) {
      setModelError(error.message)
      resolve(null)
    }
  }), [settings, skipConfirm, runReal])

  const closeModel = useCallback(() => {
    if (modelBusy) return
    modelRequest?.resolve(null)
    setModelRequest(null)
    setModelError('')
  }, [modelBusy, modelRequest])

  const confirmModel = async () => {
    if (!modelRequest) return
    setModelBusy(true)
    setModelError('')
    try {
      const result = await runReal(modelRequest.preview.templateId, modelRequest.variables)
      if (rememberChoice) setSkipConfirm('real')
      modelRequest.resolve(result)
      setModelRequest(null)
    } catch (error) {
      setModelError(error.message)
    } finally {
      setModelBusy(false)
    }
  }

  const useMock = () => {
    if (!modelRequest) return
    try {
      const result = buildMockOutput(modelRequest.preview.templateId, modelRequest.variables)
      if (rememberChoice) setSkipConfirm('mock')
      modelRequest.resolve(result)
      setModelRequest(null)
      setModelError('')
    } catch (error) {
      setModelError(error.message)
    }
  }

  const visibleRecords = useMemo(
    () => records.filter(r => !r.metadata?.kind || !r.metadata?.bulk || r.metadata.kind === '答案不同' || r.metadata.loss > 0),
    [records],
  )

  // Single canonical review queue shared by Dashboard, Mistakes, Today, Review and Vocab.
  const reviewQueue = useMemo(() => buildReviewQueue({
    records: visibleRecords,
    replacements,
    vocabulary: vocabState,
    drills: weakDrills(drillState),
    schedule: reviewSchedule,
    now: new Date(`${todayKey}T12:00:00`),
  }), [visibleRecords, replacements, vocabState, drillState, reviewSchedule, todayKey])

  const value = useMemo(() => ({
    skipConfirm,
    resumeConfirm: () => { setSkipConfirm(''); setRememberChoice(false) },
    settings,
    updateSettings,
    allRecords: records,
    records: visibleRecords,
    refreshRecords,
    vocabState,
    updateVocab,
    replacements,
    addReplacement,
    knowledgeState,
    updateKnowledge,
    reviewSchedule,
    reviewQueue,
    replaceReviewSchedule,
    resetLearnerCollections,
    gradeReviewItem,
    promoteReviewEntry,
    scheduleDelayedRetest,
    drillState,
    updateDrillState,
    flushDrillDraft,
    clearDrillDraftFieldNow,
    requestModel,
    hasKey: !!settings.apiKey,
  }), [settings, updateSettings, records, visibleRecords, refreshRecords, vocabState, updateVocab, replacements, addReplacement, knowledgeState, updateKnowledge, reviewSchedule, reviewQueue, replaceReviewSchedule, resetLearnerCollections, gradeReviewItem, promoteReviewEntry, scheduleDelayedRetest, drillState, updateDrillState, flushDrillDraft, clearDrillDraftFieldNow, requestModel, skipConfirm])

  return (
    <IeltsContext.Provider value={value}>
      {children}
      <Modal
        open={!!modelRequest}
        title="发送给模型前确认"
        onClose={closeModel}
        width="max-w-3xl"
        footer={(
          <>
            <Button variant="ghost" onClick={closeModel} disabled={modelBusy}>取消</Button>
            <Button variant="subtle" onClick={useMock} disabled={modelBusy}>使用模拟反馈</Button>
            <Button onClick={confirmModel} disabled={!settings.apiKey || modelBusy}>
              {modelBusy ? '请求中…' : settings.apiKey ? '确认发送' : '需要配置模型'}
            </Button>
          </>
        )}
      >
        {modelRequest && (
          <div className="space-y-3 text-xs leading-6 text-fg-muted">
            <Notice tone="warning" title="将发送到模型服务商">
              本次会发送模板 <code>{modelRequest.preview.templateId}</code> v{modelRequest.preview.templateVersion} 的变量，包括你录入的原文/文稿、题目、答案和作答。
              {modelRequest.preview.transport === 'proxy' ? ' 本次经站内 /api/ielts/llm 仅转发，不保存请求内容。' : ' 本次由浏览器直接请求服务商。'}
            </Notice>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-border-soft bg-surface p-3">服务商：{modelRequest.preview.provider}</div>
              <div className="rounded-lg border border-border-soft bg-surface p-3">模型：{modelRequest.preview.model}</div>
              <div className="rounded-lg border border-border-soft bg-surface p-3">模板用途：{modelRequest.preview.purpose}</div>
              <div className="rounded-lg border border-border-soft bg-surface p-3">约 {modelRequest.preview.characterCount} 字符</div>
            </div>
            <details className="rounded-xl border border-border-soft bg-surface p-3">
              <summary className="cursor-pointer font-semibold text-fg">展开查看完整发送内容</summary>
              <div className="mt-3 space-y-3">
                {modelRequest.preview.messages.map((message, index) => (
                  <div key={index}>
                    <p className="font-semibold text-fg">{message.role === 'system' ? '系统约束' : '发送内容'}</p>
                    <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-bg p-3 font-mono text-[11px] leading-5 text-fg-muted">{message.content}</pre>
                  </div>
                ))}
              </div>
            </details>
            {!settings.apiKey && <Notice tone="danger">没有 API key。你仍可使用明确标注的模拟反馈完成流程，或先去设置配置自己的 key。</Notice>}
            {modelError && <Notice tone="danger" title="本次请求失败">{modelError}</Notice>}
            <label className="flex items-start gap-2 text-[11px] leading-5 text-fg-muted">
              <input type="checkbox" className="mt-1" checked={rememberChoice} onChange={event => setRememberChoice(event.target.checked)} />
              这次打开期间不再询问，按这次的选择直接处理（适合连续追问；刷新页面后恢复询问，顶栏可随时恢复）。
            </label>
            <p className="text-[11px] text-fg-faint">API key 只保存在本机浏览器；请求预览与日志不会写入模型 key。</p>
          </div>
        )}
      </Modal>
    </IeltsContext.Provider>
  )
}

export function useIelts() {
  const value = useContext(IeltsContext)
  if (!value) throw new Error('useIelts must be used inside IeltsProvider')
  return value
}

/** Canonical review queue shared across every entry page (never drift counts). */
export function useReviewQueue() {
  return useIelts().reviewQueue
}
