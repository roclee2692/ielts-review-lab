// 机考写作舞台（fullExam/Writing，自 web 原型移植）。只负责写作本阶段：任务切换导航、
// 题干与安全图表、作文输入与字数、光标/滚动恢复、经 patch 的自动保存。
// 共用倒计时与“结束本阶段”按钮由上层持有，这里绝不重复渲染；
// strict 模式关拼写检查/自动纠错，全程无任何教学与 AI 内容（计划区只给中性空白草稿）。
// 词数统计统一走 scoring.countWords（千分位/小数/连字符一个词，独立标点不计）。
// 输入采用「本地草稿即时态 + patch 持久化」：快速连打不经过等待外壳重渲染，
// 每次都携带全部任务草稿做浅合并，切换任务/外壳延迟提交都不会丢字。
// 动笔前的写作计划（WritingPlan）以独立的 data.plans 字段经同样的 patch 语义
// 按「外壳快照（attempt）+ 任务 id」隔离保存与恢复：不进入 answers、不计词数、
// 不进复制文本，也不进交卷后的 AI/证据材料。

import { useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import { countWords } from './scoring.js'
import WritingPlan from './WritingPlan.jsx'
import './writing.css'

const MIN_ZOOM = 100
const MAX_ZOOM = 220
const ZOOM_STEP = 20

/** 兼容原型导出名：统一委托给 scoring.countWords。 */
export function countWritingWords(text) {
  return countWords(text)
}

/** 复用同源实现：去掉脚本/事件处理器等不安全片段，只留纯图形 SVG。 */
function sanitizeSvg(svg) {
  if (typeof svg !== 'string') return ''
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '')
}

// 导入的 SVG 不经 dangerouslySetInnerHTML 内联：消毒后编码为 img data URI，
// <img> 加载的 SVG 不执行脚本、不触发事件处理器。
function svgToDataUri(svg) {
  const safe = sanitizeSvg(svg)
  if (!safe) return ''
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(safe)
}

/** 向外壳暴露同步冲刷入口；仅由 React effect 生命周期调用。 */
function attachStageFlush(stageFlushRef, flushStage) {
  if (!stageFlushRef) return undefined
  stageFlushRef.current = flushStage
  return () => {
    if (stageFlushRef.current === flushStage) stageFlushRef.current = null
  }
}

/**
 * 记住本挂载送出的回答对象（精确引用身份，非字符串历史）。
 * 外壳（ExamRunner makePatch/commitWritingSync）原样保留 patch.answers 的引用，
 * 故迟到的自家回声可按对象身份确定性识别，与已送出多少帧无关；
 * 外部恢复快照是他处新建的对象，必然不在此集合内。有界于引用本身（WeakSet 可回收）。
 */
function rememberSentAnswers(sentAnswersRef, lastSentRef, answers) {
  sentAnswersRef.current.add(answers)
  for (const [id, value] of Object.entries(answers)) {
    lastSentRef.current[id] = String(value ?? '')
  }
}

/** 计划记录规范化：只保留字符串字段，非对象一律当作空计划。 */
function normalizePlanRecord(record) {
  if (!record || typeof record !== 'object') return {}
  const normalized = {}
  for (const [fieldId, value] of Object.entries(record)) {
    normalized[fieldId] = String(value ?? '')
  }
  return normalized
}

function planRecordsEqual(a, b) {
  const left = normalizePlanRecord(a)
  const right = normalizePlanRecord(b)
  const leftKeys = Object.keys(left)
  if (leftKeys.length !== Object.keys(right).length) return false
  return leftKeys.every(fieldId => left[fieldId] === String(right[fieldId] ?? ''))
}

function clonePlans(plans) {
  const cloned = {}
  for (const [taskId, record] of Object.entries(plans ?? {})) {
    cloned[taskId] = normalizePlanRecord(record)
  }
  return cloned
}

/** 支持 writing.tasks 数组或 task1/task2 字段，并补齐缺省字段。 */
export function normalizeWritingTasks(exam) {
  const raw = Array.isArray(exam?.writing?.tasks)
    ? exam.writing.tasks
    : [exam?.writing?.task1, exam?.writing?.task2].filter(Boolean)
  return raw.map((task, idx) => ({
    ...task,
    id: task.id ?? `writing-task-${idx + 1}`,
    taskNumber: task.taskNumber ?? idx + 1,
    minWords: task.minWords ?? (idx === 0 ? 150 : 250),
  }))
}

function ChartFigure({ title, svg, imageUrl, zoom, onZoomChange }) {
  const figureSrc = useMemo(() => (typeof svg === 'string' ? svgToDataUri(svg) : ''), [svg])
  return (
    <figure className="exam-writing-figure">
      <div className="exam-writing-figure-bar">
        <strong>{title}</strong>
        <div className="exam-writing-zoom">
          <button type="button" aria-label="缩小图表" disabled={zoom <= MIN_ZOOM}
            onClick={() => onZoomChange(Math.max(MIN_ZOOM, zoom - ZOOM_STEP))}>−</button>
          <span data-testid="diagram-zoom-level">{zoom}%</span>
          <button type="button" aria-label="放大图表" disabled={zoom >= MAX_ZOOM}
            onClick={() => onZoomChange(Math.min(MAX_ZOOM, zoom + ZOOM_STEP))}>+</button>
          <button type="button" aria-label="重置缩放" onClick={() => onZoomChange(MIN_ZOOM)}>重置</button>
        </div>
      </div>
      <div className="exam-writing-figure-view" tabIndex={0}>
        <div className="exam-writing-figure-canvas" data-zoom={zoom} style={{ width: `${zoom}%` }}>
          {figureSrc ? (
            <img src={figureSrc} alt={title} draggable="false" />
          ) : svg ? (
            svg
          ) : imageUrl ? (
            <img src={imageUrl} alt={title} />
          ) : null}
        </div>
      </div>
    </figure>
  )
}

export default function Writing({ exam, strict = false, data, patch, paused = false, syncCommit = null, syncPersist = null, stageFlushRef = null }) {
  // remaining / onComplete / volume 由上层计时器与音频模块负责，写作舞台不使用。
  const tasks = useMemo(() => normalizeWritingTasks(exam), [exam])
  const activeIndex = Math.min(Math.max(Number(data?.index ?? 0) || 0, 0), Math.max(0, tasks.length - 1))
  const activeId = tasks[activeIndex]?.id ?? ''
  const externalAnswers = useMemo(() => data?.answers ?? {}, [data?.answers])
  const externalAnswersRef = useRef(externalAnswers)
  externalAnswersRef.current = externalAnswers
  // 本地草稿是输入的即时事实源：挂载时以外壳持久值初始化。
  const [drafts, setDrafts] = useState(() => ({ ...externalAnswers }))
  // draftsRef 是输入的即时事实源：绝不能在每次渲染时用 React 状态回写（外壳每秒
  // tick / 确认弹层等重渲染会把「已打字但还没冲刷」的末尾字符清掉）。只在
  // draft 真正变更的两处（外部恢复、冲刷）同步维护。
  const draftsRef = useRef(drafts)
  const dirtyRef = useRef(new Set())
  // 外部已见值与最近一次送给外壳的值：用于区分「本挂载送出值的回声」与
  // 他窗/恢复写入的新快照，后者必须覆盖陈旧未冲刷草稿。
  const lastObservedExternalRef = useRef({ ...externalAnswers })
  // 本挂载送出的 answers 对象（引用身份）与每任务最近一次送出值（单值，有界于任务数）：
  // 前者识别迟到任意帧的自家回声，后者识别外壳重建对象后的等值回显；都不靠字符串历史。
  const sentAnswersRef = useRef(new WeakSet())
  const lastSentRef = useRef({})
  // 写作计划与作文草稿同构：本地即时态为输入事实源，经独立的 data.plans patch
  // 持久化到外壳快照（按 attempt 隔离、按 task.id 分键）。自由练习默认展开计划
  // （先计划后动笔），strict 默认收起只留可选的空白草稿入口。
  const externalPlans = useMemo(() => data?.plans ?? {}, [data?.plans])
  const externalPlansRef = useRef(externalPlans)
  externalPlansRef.current = externalPlans
  const [plans, setPlans] = useState(() => clonePlans(externalPlans))
  const plansRef = useRef(plans)
  const dirtyPlansRef = useRef(new Set())
  const lastObservedExternalPlansRef = useRef(clonePlans(externalPlans))
  const sentPlansRef = useRef(new WeakSet())
  const lastSentPlansRef = useRef({})
  const [planMode, setPlanMode] = useState(() => (strict ? 'write' : 'plan'))
  const composingPlansRef = useRef(false)
  const pendingPlanFlushRef = useRef(false)
  const planFlushHandleRef = useRef(null)
  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [copyStatus, setCopyStatus] = useState('')
  const textareaRef = useRef(null)
  const viewState = useRef({})
  const copyTimer = useRef(null)
  // delay 0 连打时每键一次 setState + patch 会把 React 推进更新深度上限（#185）。
  // 按键只推进 draftsRef（输入事实源），React 派生状态（字数/导航计数）与外壳
  // patch 合并到同一帧 rAF 焦.Flush；所有「可能离开本舞台」的时机同步 flush，
  // 绝不让末尾字符滞留在待冲刷队列里。
  const patchRef = useRef(patch)
  patchRef.current = patch
  // 同步落盘回调（外壳提供）：离开语境的冲刷直接写持久快照，末字符绝不滞留
  const syncCommitRef = useRef(syncCommit)
  syncCommitRef.current = syncCommit
  // 逐键同步落盘通道：同样受外壳所有权/阶段守卫，但不触发外壳 React 重渲染。
  const syncPersistRef = useRef(syncPersist)
  syncPersistRef.current = syncPersist
  const pendingFlushRef = useRef(false)
  const flushHandleRef = useRef(null)
  const flushRef = useRef(() => {})

  useEffect(() => {
    const ext = externalAnswersRef.current
    const prevExt = lastObservedExternalRef.current
    // 精确引用自家回声：本挂载送出的 answers 对象被外壳原样提交回来。
    // 任意迟到帧的回声都必须让位给更新的本地输入，绝不按字符串猜「新旧」。
    const ownEcho = sentAnswersRef.current.has(ext)
    let changed = false
    const next = { ...draftsRef.current }
    const applyToTextarea = (taskId, value) => {
      if (taskId !== activeId || !textareaRef.current) return
      const el = textareaRef.current
      el.value = value
      // 写回后恢复此前捕获的选区（夹紧到新文本长度），不留陈旧光标。
      const saved = viewState.current[taskId]
      if (saved) {
        try {
          el.setSelectionRange(Math.min(saved.start, value.length), Math.min(saved.end, value.length))
        } catch {
          // 某些环境不支持对受控输入设置选区，忽略即可。
        }
      }
    }
    for (const task of tasks) {
      const extVal = String(ext[task.id] ?? '')
      const prevExtVal = String(prevExt[task.id] ?? '')
      const localVal = next[task.id] !== undefined ? String(next[task.id]) : ''
      if (extVal === localVal) continue
      // 自家回声（任意迟到程度）：本地更新的输入是本挂载的权威，外壳快照不得回退它。
      if (ownEcho) continue
      if (dirtyRef.current.has(task.id)) {
        // 外壳重渲染但外部值未变，或外部值恰等于本挂载最近送出值（外壳重建对象后的
        // 等值回显）：都不是新快照，未冲刷草稿保留。
        if (extVal === prevExtVal) continue
        if (extVal === lastSentRef.current[task.id]) continue
        // 真正的新快照只可能来自他处新建状态（存储恢复/接管收养）：此时让位并解除脏标记，
        // 本地从此与该外部值对齐，后续输入重新置脏。
        next[task.id] = extVal
        changed = true
        dirtyRef.current.delete(task.id)
        applyToTextarea(task.id, extVal)
        continue
      }
      // 未置脏任务：外部值即事实源，跟随恢复/收养的新快照。
      next[task.id] = extVal
      changed = true
      applyToTextarea(task.id, extVal)
    }
    lastObservedExternalRef.current = { ...ext }
    if (changed) {
      draftsRef.current = next
      setDrafts(next)
    }
  }, [externalAnswers, tasks, activeId])

  // 计划的外部恢复与作文同语义：自家回声/等值回显不回退未冲刷输入，
  // 他处新建的恢复快照才覆盖陈旧的本地计划（逐任务、逐字段比较）。
  useEffect(() => {
    const ext = externalPlansRef.current
    const prevExt = lastObservedExternalPlansRef.current
    const ownEcho = sentPlansRef.current.has(ext)
    let changed = false
    const next = { ...plansRef.current }
    for (const task of tasks) {
      const extRecord = normalizePlanRecord(ext[task.id])
      const localRecord = normalizePlanRecord(next[task.id])
      if (planRecordsEqual(extRecord, localRecord)) continue
      if (ownEcho) continue
      if (dirtyPlansRef.current.has(task.id)) {
        if (planRecordsEqual(extRecord, prevExt[task.id])) continue
        if (planRecordsEqual(extRecord, lastSentPlansRef.current[task.id])) continue
        next[task.id] = extRecord
        changed = true
        dirtyPlansRef.current.delete(task.id)
        continue
      }
      next[task.id] = extRecord
      changed = true
    }
    lastObservedExternalPlansRef.current = clonePlans(ext)
    if (changed) {
      plansRef.current = next
      setPlans(next)
    }
  }, [externalPlans, tasks])

  const textOf = useCallback(taskId => {
    const local = draftsRef.current[taskId]
    return local !== undefined ? local : String(externalAnswersRef.current[taskId] ?? '')
  }, [])

  // 每次输入立即同步落盘最新全文：不等 rAF/React 回显，避免「外壳已回显但
  // 持久化尚未发生」时同步出口误判已落盘。生产环境下走 syncPersist（不触发布局重渲染），
  // 测试/旧调用方只提供 syncCommit 时回退到它。
  const persistDraftsSync = useCallback(sourceDrafts => {
    const merged = {}
    for (const task of tasks) {
      const local = sourceDrafts[task.id]
      merged[task.id] = local !== undefined ? String(local) : textOf(task.id)
    }
    const sentAnswers = { ...externalAnswersRef.current, ...merged }
    // 逐键落盘不刷新回声状态（lastSentRef 只记录真正发往外壳渲染帧的值）；
    // 生产通道 syncPersist 不回显该对象，测试回退 syncCommit 也不改变外部 data。
    const persist = syncPersistRef.current ?? syncCommitRef.current
    persist?.({ answers: sentAnswers })
  }, [tasks, textOf])

  // 同步冲刷：取消挂起的 rAF，把当前草稿一次性交给 React 派生状态与外壳 patch。
  // sync=true（切任务/卸载/隐藏/关页/交卷前）：React 批处理可能不再发生
  //（pagehide、超时交卷瞬间），由外壳把草稿直接合并进状态并同步写持久快照。
  const flushDrafts = useCallback((options = null) => {
    const sync = options === true || Boolean(options?.sync)
    if (flushHandleRef.current != null) {
      cancelAnimationFrame(flushHandleRef.current)
      flushHandleRef.current = null
    }
    // 除待冲刷(rAF 未跑)外，上一次 patch 已发出但外壳尚未回显也算未落盘：
    // 本地草稿与外部值不一致即未确认。同步出口（pagehide/失焦/切任务/交卷前）
    // 必须经 syncCommit 直接落盘，绝不因「rAF 刚跑过、patch 在途」漏掉末尾字符。
    const hasUnacked = tasks.some(
      task => textOf(task.id) !== String(externalAnswersRef.current[task.id] ?? ''),
    )
    if (!pendingFlushRef.current && !hasUnacked) return
    pendingFlushRef.current = false
    const merged = {}
    for (const task of tasks) merged[task.id] = textOf(task.id)
    // patch 与 syncCommit 共用同一 answers 对象：外壳回显时可按引用识别为自家回声。
    const sentAnswers = { ...externalAnswersRef.current, ...merged }
    rememberSentAnswers(sentAnswersRef, lastSentRef, sentAnswers)
    setDrafts({ ...draftsRef.current })
    patchRef.current?.({ answers: sentAnswers })
    if (sync) syncCommitRef.current?.({ answers: sentAnswers })
  }, [tasks, textOf])

  const planOf = useCallback(taskId => {
    const local = plansRef.current[taskId]
    return normalizePlanRecord(local !== undefined ? local : externalPlansRef.current[taskId])
  }, [])

  // 计划逐键同步落盘与作文同语义，组词期间由调用方暂缓，compositionend 再补刷。
  const persistPlansSync = useCallback(sourcePlans => {
    const merged = {}
    for (const task of tasks) {
      const local = sourcePlans[task.id] !== undefined
        ? sourcePlans[task.id]
        : plansRef.current[task.id] !== undefined
          ? plansRef.current[task.id]
          : externalPlansRef.current[task.id]
      merged[task.id] = normalizePlanRecord(local)
    }
    const sentPlans = { ...clonePlans(externalPlansRef.current), ...merged }
    const persist = syncPersistRef.current ?? syncCommitRef.current
    persist?.({ plans: sentPlans })
  }, [tasks])

  // 计划同步冲刷：与作文同一套 rAF 节流，但走独立的 { plans } patch，
  // 绝不混入 answers（词数/复制/AI 只读 answers）。无待冲刷且无未确认变更时零开销。
  const flushPlans = useCallback((options = null) => {
    const sync = options === true || Boolean(options?.sync)
    if (planFlushHandleRef.current != null) {
      cancelAnimationFrame(planFlushHandleRef.current)
      planFlushHandleRef.current = null
    }
    const hasUnacked = tasks.some(
      task => !planRecordsEqual(planOf(task.id), externalPlansRef.current[task.id]),
    )
    if (!pendingPlanFlushRef.current && !hasUnacked) return
    pendingPlanFlushRef.current = false
    const merged = {}
    for (const task of tasks) merged[task.id] = planOf(task.id)
    const sentPlans = { ...clonePlans(externalPlansRef.current), ...merged }
    sentPlansRef.current.add(sentPlans)
    for (const task of tasks) lastSentPlansRef.current[task.id] = { ...sentPlans[task.id] }
    setPlans({ ...plansRef.current })
    patchRef.current?.({ plans: sentPlans })
    if (sync) syncCommitRef.current?.({ plans: sentPlans })
  }, [tasks, planOf])

  // 离开舞台的统一冲刷同时照顾作文与计划：切任务/卸载/隐藏/关页/交卷桥/失焦共用。
  const flushStage = useCallback((options = null) => {
    flushDrafts(options)
    flushPlans(options)
  }, [flushDrafts, flushPlans])
  flushRef.current = flushStage

  const schedulePlanFlush = useCallback(() => {
    // IME 组词期间只更新本地即时态，组词结束再统一落盘，避免逐帧 patch 打断候选窗。
    if (composingPlansRef.current || pendingPlanFlushRef.current) return
    pendingPlanFlushRef.current = true
    planFlushHandleRef.current = requestAnimationFrame(() => {
      planFlushHandleRef.current = null
      flushPlans()
    })
  }, [flushPlans])

  const handlePlanChange = useCallback((fieldId, value) => {
    if (!activeId) return
    dirtyPlansRef.current.add(activeId)
    const next = { ...plansRef.current, [activeId]: { ...planOf(activeId), [fieldId]: String(value ?? '') } }
    plansRef.current = next
    setPlans(next)
    // IME 组词期间只更新本地即时态，组词结束（compositionend）立即同步落盘。
    if (!composingPlansRef.current) persistPlansSync(next)
    schedulePlanFlush()
  }, [activeId, planOf, persistPlansSync, schedulePlanFlush])

  // 暂停即同步落盘作文与计划：暂停遮罩之下绝不丢字。
  useEffect(() => {
    if (paused) flushRef.current({ sync: true })
  }, [paused])

  // 离开舞台的全部时机（切任务/卸载/隐藏/关页）同步落盘；pagehide 覆盖刷新。
  useEffect(() => {
    const flushNow = () => flushRef.current({ sync: true })
    document.addEventListener('visibilitychange', flushNow)
    window.addEventListener('pagehide', flushNow)
    window.addEventListener('blur', flushNow)
    return () => {
      document.removeEventListener('visibilitychange', flushNow)
      window.removeEventListener('pagehide', flushNow)
      window.removeEventListener('blur', flushNow)
      flushNow()
    }
  }, [])

  // 向外壳注册同步冲刷桥：超时结算/手动交卷（beat/doAdvance）前调用，
  // 保证最后一次输入先于流转写入持久快照。
  useEffect(() => {
    if (!stageFlushRef) return undefined
    return attachStageFlush(stageFlushRef, () => flushRef.current({ sync: true }))
  }, [stageFlushRef])

  const scheduleFlush = () => {
    if (pendingFlushRef.current) return
    pendingFlushRef.current = true
    flushHandleRef.current = requestAnimationFrame(() => {
      flushHandleRef.current = null
      flushDrafts()
    })
  }

  const text = textOf(activeId)
  const wordCount = countWords(text)
  const activeTask = tasks[activeIndex]

  const captureView = useCallback(() => {
    const el = textareaRef.current
    if (!el || !activeId) return
    viewState.current[activeId] = { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0, top: el.scrollTop }
  }, [activeId])

  // 切换 Task 后恢复上一次的光标与滚动位置。
  useLayoutEffect(() => {
    const el = textareaRef.current
    const saved = activeId ? viewState.current[activeId] : null
    if (!el || !saved) return
    try {
      el.setSelectionRange(saved.start, saved.end)
    } catch {
      // 某些环境不支持对受控输入设置选区，忽略即可。
    }
    el.scrollTop = saved.top
  }, [activeId])

  const handleChange = event => {
    const value = event.target.value
    captureView()
    dirtyRef.current.add(activeId)
    // 即时更新本地草稿引用（不等 React），patch 携带全部任务草稿：
    // 即使外壳还没提交上一次 patch，另一篇 Task 的草稿也不会被旧 answers 覆盖丢失。
    // React 状态与 patch 合并到 rAF 帧，delay 0 连打不再每键触发一次渲染。
    const nextDrafts = { ...draftsRef.current, [activeId]: value }
    draftsRef.current = nextDrafts
    persistDraftsSync(nextDrafts)
    scheduleFlush()
  }

  const switchTask = idx => {
    if (idx === activeIndex || !tasks[idx]) return
    // 离开当前任务：同步冲刷待写草稿与计划（sync 直接落盘），再连同 index 一次落盘。
    flushDrafts({ sync: true })
    flushPlans({ sync: true })
    captureView()
    const merged = {}
    for (const task of tasks) merged[task.id] = textOf(task.id)
    const sentAnswers = { ...externalAnswersRef.current, ...merged }
    rememberSentAnswers(sentAnswersRef, lastSentRef, sentAnswers)
    // 切换前把全部草稿一并落盘，保证外壳持久值永远完整。
    patch?.({ answers: sentAnswers, index: idx })
  }

  const handleCopy = async () => {
    const blocks = tasks.map(taskItem => (
      `Task ${taskItem.taskNumber}\n${taskItem.prompt ?? ''}\n\n${textOf(taskItem.id)}`
    ))
    const fullText = `${exam?.title || 'IELTS Writing'}\n\n${blocks.join('\n\n')}`
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(fullText)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    } finally {
      clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopyStatus(''), 2500)
    }
  }

  if (!tasks.length) {
    return (
      <section className="exam-writing" data-empty="true">
        <p className="exam-writing-empty">本场考试没有写作任务。</p>
      </section>
    )
  }

  return (
    <section className="exam-writing" data-paused={paused ? 'true' : undefined}>
      <nav className="exam-writing-nav" aria-label="写作任务切换">
        {tasks.map((taskItem, idx) => {
          const count = countWords(textOf(taskItem.id))
          return (
            <button
              key={taskItem.id}
              type="button"
              className="exam-writing-navbtn"
              aria-current={idx === activeIndex ? 'true' : undefined}
              data-active={idx === activeIndex ? 'true' : 'false'}
              onClick={() => switchTask(idx)}
            >
              Task {taskItem.taskNumber} · {count}/{taskItem.minWords} 词
            </button>
          )
        })}
      </nav>

      <div className="exam-writing-split">
        <article className="exam-writing-left">
          {!String(activeTask.title ?? '').trim()
          || !(new RegExp(`(writing\\s*)?task\\s*${activeTask.taskNumber}\\b`, 'i')).test(String(activeTask.title ?? '')) ? (
            <span className="exam-writing-kicker">WRITING TASK {activeTask.taskNumber}</span>
          ) : null}
          <h1 className="exam-writing-title">{activeTask.title}</h1>
          <p className="exam-writing-hint">
            建议不少于 {activeTask.minWords} 词 · 两个任务共用总时长
          </p>
          <div className="exam-writing-prompt">{activeTask.prompt}</div>
          {(activeTask.chartSvg || activeTask.imageUrl) && (
            <ChartFigure
              title={`Task ${activeTask.taskNumber} 图表`}
              svg={activeTask.chartSvg}
              imageUrl={activeTask.imageUrl}
              zoom={zoom}
              onZoomChange={setZoom}
            />
          )}
        </article>

        <div className="exam-writing-right" data-plan-open={planMode === 'plan' ? 'true' : undefined}>
          <div className="exam-writing-meta">
            <div className="exam-writing-plan-switch" role="group" aria-label="计划与写作切换">
              <button
                type="button"
                className="exam-writing-plan-switchbtn"
                aria-pressed={planMode === 'plan'}
                data-active={planMode === 'plan' ? 'true' : 'false'}
                onClick={() => setPlanMode('plan')}
              >
                计划
              </button>
              <button
                type="button"
                className="exam-writing-plan-switchbtn"
                aria-pressed={planMode === 'write'}
                data-active={planMode === 'write' ? 'true' : 'false'}
                onClick={() => setPlanMode('write')}
              >
                写作
              </button>
            </div>
            <span
              className="exam-writing-count"
              data-testid="writing-word-count"
              data-met={wordCount >= activeTask.minWords ? 'true' : 'false'}
            >
              当前字数：{wordCount} / {activeTask.minWords} 词
            </span>
            <span className="exam-writing-badge" data-tone={paused ? 'warn' : 'muted'}>
              {paused ? '已暂停' : strict ? '拼写检查已关闭' : '草稿已自动保存'}
            </span>
            <button type="button" className="exam-writing-copy" onClick={handleCopy}>
              复制题目和完整作文
            </button>
            {copyStatus === 'copied' && <span className="exam-writing-badge" data-tone="ok" role="status">已复制</span>}
            {copyStatus === 'failed' && <span className="exam-writing-badge" data-tone="warn" role="alert">复制失败</span>}
          </div>
          <WritingPlan
            taskNumber={activeTask.taskNumber}
            strict={strict}
            paused={paused}
            value={normalizePlanRecord(plans[activeId] ?? externalPlans[activeId])}
            open={planMode === 'plan'}
            onChange={handlePlanChange}
            onBlur={() => flushPlans({ sync: true })}
            onClose={() => setPlanMode('write')}
            onCompositionStart={() => { composingPlansRef.current = true }}
            onCompositionEnd={() => {
              composingPlansRef.current = false
              persistPlansSync(plansRef.current)
              schedulePlanFlush()
            }}
          />
          <textarea
            key={activeId}
            ref={textareaRef}
            className="exam-writing-textarea"
            aria-label={`Writing Task ${activeTask.taskNumber} 作文输入区`}
            placeholder={`在此输入 Task ${activeTask.taskNumber} 作文内容…`}
            spellCheck={!strict}
            autoCorrect={strict ? 'off' : 'on'}
            autoCapitalize={strict ? 'off' : 'sentences'}
            autoComplete="off"
            readOnly={paused}
            // 非受控（key 换任务重挂载）：受控值在重渲染落后于按键时会把 DOM 已插入的
            // 字符整体回滚（delay 0 连打实测丢字）。DOM 即输入事实源，state 只管字数/持久化。
            defaultValue={text}
            onChange={handleChange}
            onBlur={() => flushRef.current({ sync: true })}
            onScroll={captureView}
            onSelect={captureView}
            onKeyUp={captureView}
            onClick={captureView}
          />
        </div>
      </div>
    </section>
  )
}
