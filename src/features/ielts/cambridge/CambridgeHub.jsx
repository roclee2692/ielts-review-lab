import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'

// 本中心可能被无 Router 的隔离场景直接渲染：有 Router 时用 Link（hash/browser 双模式正确），
// 无 Router 时退回普通锚点，保证组件契约不依赖外层挂载方式。
function OnlineLink({ to, className, testId, 'data-testid': dataTestId, children }) {
  const inRouter = useInRouterContext()
  // Callers pass data-testid in JSX; also accept the legacy testId prop.
  const resolvedTestId = dataTestId ?? testId
  if (!inRouter) {
    return <a className={className} data-testid={resolvedTestId} href={to}>{children}</a>
  }
  return <Link className={className} data-testid={resolvedTestId} to={to}>{children}</Link>
}
import {
  Badge,
  Button,
  Collapsible,
  Notice,
  PageHeader,
  Panel,
  SectionTitle,
  Select,
  StatTile,
} from '../components/ui.jsx'
import { C14_T1_SAMPLE_EXAM } from './c14t1Sample.js'
import {
  attachSupplementMedia,
  buildExamBundleFromImportedTest,
  commitImportBatch,
  inspectImportBatch,
  loadCambridgeImports,
  readBrowserFilesToDescriptors,
  saveCambridgeImports,
} from './localImporter.js'
import {
  AUDIO_GRADES,
  CAMBRIDGE_11_14_CATALOG,
  CAMBRIDGE_21_OPTIONAL_CATALOG,
  CAMBRIDGE_POLICY,
  OFFICIAL_REFERENCE_SOURCES,
  groupCatalogByTest,
  summarizeCambridgeInventory,
} from './sourceCatalog.js'

const STATUS_BADGE = Object.freeze({
  verified: { label: '已核验', tone: 'success' },
  'ocr-review-required': { label: '需OCR复核', tone: 'warning' },
  'needs-review': { label: '待补全/复核', tone: 'warning' },
  unimported: { label: '本地未导入', tone: 'neutral' },
  incomplete: { label: '部分导入', tone: 'warning' },
})

const LAUNCH_MODES = Object.freeze([
  { id: 'full', label: '全科连续模考 (L→R→W)', sequence: ['listening', 'reading', 'writing'], variant: 'primary' },
  { id: 'reading', label: '单科阅读 (40题)', sequence: ['reading'], variant: 'subtle' },
  { id: 'listening', label: '单科听力 (40题)', sequence: ['listening'], variant: 'subtle' },
  { id: 'writing', label: '单科写作 (T1+T2)', sequence: ['writing'], variant: 'subtle' },
])

export default function CambridgeHub({ onStartExam, importedTests, onImportsChange }) {
  const [localImports, setLocalImports] = useState(() => loadCambridgeImports())
  const effectiveImports = importedTests ?? localImports

  const [examMode, setExamMode] = useState('practice')
  const [onlineBook, setOnlineBook] = useState(14)
  const [onlineTest, setOnlineTest] = useState(1)
  const [bookFilter, setBookFilter] = useState('all')
  const [showC21Optional, setShowC21Optional] = useState(false)

  const [previewBatch, setPreviewBatch] = useState(null)
  const [importFeedback, setImportFeedback] = useState(null)
  const [readingFiles, setReadingFiles] = useState(false)

  const [supplementTestId, setSupplementTestId] = useState('')
  const [supplementSection, setSupplementSection] = useState('L1')
  const [supplementStatus, setSupplementStatus] = useState(null)

  const dirInputRef = useRef(null)
  useEffect(() => {
    if (dirInputRef.current) {
      dirInputRef.current.setAttribute('webkitdirectory', '')
      dirInputRef.current.setAttribute('directory', '')
    }
  }, [])

  const inventory = useMemo(
    () => summarizeCambridgeInventory(CAMBRIDGE_11_14_CATALOG, effectiveImports),
    [effectiveImports],
  )

  const c21Groups = useMemo(() => groupCatalogByTest(CAMBRIDGE_21_OPTIONAL_CATALOG), [])
  const importedTestIds = useMemo(
    () => Object.keys(effectiveImports || {}).filter(id => effectiveImports[id]?.sections),
    [effectiveImports],
  )

  useEffect(() => {
    if (!supplementTestId && importedTestIds.length > 0) {
      setSupplementTestId(importedTestIds[0])
    }
  }, [importedTestIds, supplementTestId])

  const filteredTests = useMemo(() => {
    const core = inventory.perTest.filter(item =>
      bookFilter === 'all' ? true : item.book === Number(bookFilter),
    )
    if (!showC21Optional) return core
    const optionalTests = c21Groups.map(group => {
      const imported = effectiveImports?.[group.testId]
      const sectionStatuses = group.sections.map(slot => {
        const sec = imported?.sections?.[slot.section]
        let status = 'unimported'
        if (sec?.verificationStatus === 'verified' && (slot.subject !== 'listening' || sec.audioVerified)) {
          status = 'verified'
        } else if (sec?.ocrReviewRequired) {
          status = 'ocr-review-required'
        } else if (sec) {
          status = 'needs-review'
        }
        return {
          id: slot.id,
          section: slot.section,
          subject: slot.subject,
          status,
          audioGrade: sec?.audioGrade || sec?.audio?.grade || null,
          audioVerified: Boolean(sec?.audioVerified),
          questionTarget: slot.questionTarget,
        }
      })
      const verifiedCount = sectionStatuses.filter(s => s.status === 'verified').length
      const hasAny = sectionStatuses.some(s => s.status !== 'unimported')
      return {
        testId: group.testId,
        book: group.book,
        test: group.test,
        tier: 'optional',
        optional: true,
        complete: verifiedCount === sectionStatuses.length,
        status: verifiedCount === sectionStatuses.length ? 'verified' : (hasAny ? 'incomplete' : 'unimported'),
        verifiedSections: verifiedCount,
        totalSections: sectionStatuses.length,
        verifiedQuestions: 0,
        verifiedAudioTracks: sectionStatuses.filter(s => s.audioVerified).length,
        practiceAudioTracks: 0,
        missingSlots: sectionStatuses.length - verifiedCount,
        sectionStatuses,
      }
    })
    return [...core, ...optionalTests]
  }, [bookFilter, c21Groups, effectiveImports, inventory.perTest, showC21Optional])

  function applyImports(nextImports) {
    if (importedTests === undefined) {
      setLocalImports(nextImports)
    }
    saveCambridgeImports(nextImports)
    onImportsChange?.(nextImports)
  }

  function handleLaunchImported(importedBundle, scope) {
    const sequence = scope === 'full' ? ['listening', 'reading', 'writing'] : [scope]
    onStartExam?.({
      exam: importedBundle,
      scope,
      sequence,
      mode: examMode,
      strictMode: examMode === 'strict',
      audioGrade: importedBundle.audioGrade,
    })
  }

  function handleLaunchSample(launchSpec) {
    onStartExam?.({
      exam: C14_T1_SAMPLE_EXAM,
      scope: launchSpec.id,
      sequence: launchSpec.sequence,
      mode: examMode,
      strictMode: examMode === 'strict',
      audioGrade: C14_T1_SAMPLE_EXAM.audioGrade,
    })
  }

  async function handleSelectImportFiles(event) {
    const files = event.target.files
    if (!files || files.length === 0) return
    setReadingFiles(true)
    setImportFeedback(null)
    try {
      const descriptors = await readBrowserFilesToDescriptors(files)
      const batch = inspectImportBatch(descriptors, effectiveImports)
      setPreviewBatch(batch)
    } catch (error) {
      setImportFeedback({ tone: 'danger', message: `预检失败：${error.message}` })
    } finally {
      setReadingFiles(false)
      event.target.value = ''
    }
  }

  function handleCommitPreview() {
    if (!previewBatch || !previewBatch.canCommit) return
    const result = commitImportBatch(previewBatch, effectiveImports)
    applyImports(result.imports)
    setPreviewBatch(null)
    setImportFeedback({
      tone: 'success',
      message: `已完成本地入库：写入 ${result.committedCount} 项，跳过 ${result.skippedCount} 项。当前已核验真题 ${result.summary.verifiedRealTests}/${result.summary.targetTests} 套。`,
    })
  }

  async function handleSupplementUpload(event) {
    const file = event.target.files?.[0]
    if (!file || !supplementTestId) return
    setSupplementStatus(null)
    try {
      const [descriptor] = await readBrowserFilesToDescriptors([file])
      const target = effectiveImports[supplementTestId]
      if (!target) throw new Error(`未找到已导入的套题 ${supplementTestId}`)
      const updatedTest = attachSupplementMedia(target, {
        ...descriptor,
        section: supplementSection,
      })
      applyImports({ ...effectiveImports, [supplementTestId]: updatedTest })
      setSupplementStatus({
        tone: 'success',
        message: `已为 ${supplementTestId.toUpperCase()} · ${supplementSection} 补传媒体 ${file.name}（未覆盖已有文本与分区）。`,
      })
    } catch (error) {
      setSupplementStatus({ tone: 'danger', message: error.message })
    } finally {
      event.target.value = ''
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="CAMBRIDGE IELTS 11–14 · ACADEMIC ONLY"
        title="剑桥真题本地中心与多格式导入器"
        description="Academic 剑桥雅思 11–14（16 套：48 篇阅读 / 640 题、64 段听力 / 640 题、32 篇写作）。本仓库不含版权真题正文或原声，所有真实套题计数均按本地已导入且核验通过的数据诚实统计；「本地未导入」只表示本地尚无该套，不影响在线开考。"
      />

      {/* 0. 在线快速开始：无需导入即可开考（第三方题源，本地答题卡） */}
      <Panel>
        <SectionTitle
          title="剑桥 11–14 · 在线做题（无需导入）"
          hint="选好册与 Test 后一键在线开考；下方 16 张卡片也各有一键入口。"
          action={
            <OnlineLink
              className="btn-primary"
              data-testid="cambridge-online-quickstart-start"
              to={`/ielts/online?book=${onlineBook}&test=${onlineTest}`}
            >
              在线开考
            </OnlineLink>
          }
        />
        <div className="flex flex-wrap items-center gap-3" data-testid="cambridge-online-quickstart">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            册
            <Select
              aria-label="在线开考册号"
              data-testid="cambridge-online-book"
              value={onlineBook}
              onChange={e => setOnlineBook(Number(e.target.value))}
            >
              {[11, 12, 13, 14].map(book => <option key={book} value={book}>剑 {book}</option>)}
            </Select>
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            Test
            <Select
              aria-label="在线开考套号"
              data-testid="cambridge-online-test"
              value={onlineTest}
              onChange={e => setOnlineTest(Number(e.target.value))}
            >
              {[1, 2, 3, 4].map(test => <option key={test} value={test}>Test {test}</option>)}
            </Select>
          </label>
          <span className="text-xs font-semibold text-fg" data-testid="cambridge-online-disclosure">
            在线题源由第三方提供 · 需联网 · 本地答题卡
          </span>
          <span className="text-[11px] text-fg-faint">在线页不计入本地已导入 / 官方真题数；「未导入」指本地导入状态，与在线无关。</span>
        </div>
      </Panel>

      {/* 1. 本地库存诚实盘点看板 */}
      <Panel>
        <SectionTitle
          title="剑桥 11–14 本地库存盘点（严格排除本地未导入槽位、占位符与原创样板）"
          hint={`已核验真题 ${inventory.verifiedRealTests}/${inventory.targetTests} 套 · 已核验真实题目 ${inventory.verifiedRealQuestions} 题 · 已核验原声音频 ${inventory.verifiedRealAudioTracks} 段`}
          action={<Badge tone={inventory.verifiedRealTests > 0 ? 'success' : 'neutral'}>Academic Only</Badge>}
        />

        <p className="mb-3 rounded-xl border border-border-soft bg-surface-mid px-3.5 py-2.5 text-xs font-semibold text-fg" data-testid="cambridge-honest-summary">
          已核验真题 {inventory.verifiedRealTests}/{inventory.targetTests} 套 · 已核验真实题目 {inventory.verifiedRealQuestions} 题 · 已核验原声音频 {inventory.verifiedRealAudioTracks} 段
        </p>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile
            label="已核验真题套数（剑 11–14）"
            value={`${inventory.verifiedRealTests}/${inventory.targetTests}`}
            hint={`本地未导入 ${inventory.unimportedTests} 套 · 部分导入 ${inventory.incompleteTests} 套（在线开考不受本地导入状态影响）`}
            tone={inventory.verifiedRealTests > 0 ? 'success' : 'accent'}
          />
          <StatTile
            label="已核验真实题目"
            value={`${inventory.verifiedRealQuestions}`}
            hint={`目标 ${CAMBRIDGE_POLICY.tierS.readingQuestionsTarget} R + ${CAMBRIDGE_POLICY.tierS.listeningQuestionsTarget} L`}
            tone="info"
          />
          <StatTile
            label="已核验 A 级原声音频"
            value={`${inventory.verifiedRealAudioTracks}`}
            hint={`目标 ${CAMBRIDGE_POLICY.tierS.listeningPartsTarget} 段（B/C 级练习音频 ${inventory.practiceAudioTracks} 段不计入）`}
            tone="accent"
          />
          <StatTile
            label="待补全资源槽位"
            value={`${inventory.missingResourceSlots}/${inventory.totalResourceSlots}`}
            hint="每套含 R1–R3 · L1–L4 · W1–W2"
            tone={inventory.missingResourceSlots === 0 ? 'success' : 'danger'}
          />
        </div>

        <div className="mt-3">
          <Notice tone="info" title="题源边界与版权诚实声明">
            {CAMBRIDGE_POLICY.exclusionNote} {CAMBRIDGE_POLICY.copyrightNotice}
          </Notice>
        </div>
      </Panel>

      {/* 2. Cambridge 14 Test 1 结构样板启动区 */}
      <Panel>
        <SectionTitle
          title={C14_T1_SAMPLE_EXAM.title}
          hint="用于立即验证全科机考界面、计时与判分流程；明确标记为原创合成样板，绝不计入真题数。"
          action={
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="warning">原创合成 · 非真题</Badge>
              <Badge tone="neutral">{AUDIO_GRADES.C.shortLabel}</Badge>
            </div>
          }
        />

        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-soft bg-surface-mid px-3.5 py-2.5 text-xs">
          <div className="space-y-0.5 text-fg-muted">
            <p className="font-semibold text-fg">
              结构对齐：听力 4 Parts（40 题，Part 2 含原创 SVG 地图） + 阅读 3 Passages（40 题，覆盖六类题型） + 写作 Task 1（原创 SVG 柱图，≥150 词）&amp; Task 2（≥250 词）
            </p>
            <p className="text-[11px] text-fg-faint">{C14_T1_SAMPLE_EXAM.disclaimer}</p>
          </div>

          <div className="flex items-center gap-2" role="group" aria-label="模考模式切换">
            <button
              type="button"
              onClick={() => setExamMode('practice')}
              aria-pressed={examMode === 'practice'}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                examMode === 'practice'
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-border-soft bg-surface text-fg-muted'
              }`}
            >
              练习模式 (Practice)
            </button>
            <button
              type="button"
              onClick={() => setExamMode('strict')}
              aria-pressed={examMode === 'strict'}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                examMode === 'strict'
                  ? 'border-warning/40 bg-warning/15 text-warning'
                  : 'border-border-soft bg-surface text-fg-muted'
              }`}
            >
              严格计时模式 (Strict)
            </button>
          </div>
        </div>

        {examMode === 'strict' && (
          <div className="mb-3">
            <Notice tone="warning" title="严格计时提示">
              当前样板听力为 C 级合成语音（非 A 级正版原声），仅模拟严格倒计时与单次播放节奏，不计入正式原声模考成绩。
            </Notice>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {LAUNCH_MODES.map(spec => (
            <Button
              key={spec.id}
              variant={spec.variant}
              onClick={() => handleLaunchSample(spec)}
            >
              {spec.label}
            </Button>
          ))}
        </div>
      </Panel>

      {/* 3. 本地多格式目录/文件导入器（先预检再入库） */}
      <Panel>
        <SectionTitle
          title="本地目录 / 多格式文件导入器"
          hint="支持 PDF（自动区分文本型与扫描件）、TXT、JSON、MP3/M4A/WAV 音频与图表/地图图片；支持整本书目录选择，预检全部问题后再由你确认入库。"
        />

        <div className="flex flex-wrap items-center gap-3">
          <label className="btn-primary cursor-pointer text-xs">
            <span>{readingFiles ? '正在预检文件…' : '选择本地文件（可多选）'}</span>
            <input
              type="file"
              multiple
              aria-label="选择本地剑桥题库文件"
              accept=".pdf,.txt,.md,.json,.mp3,.m4a,.wav,.png,.jpg,.jpeg,.webp,.svg"
              className="sr-only"
              onChange={handleSelectImportFiles}
            />
          </label>

          <label className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-surface-mid px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent-border hover:bg-accent-soft hover:text-accent">
            <span>选择整本书目录</span>
            <input
              ref={dirInputRef}
              type="file"
              multiple
              aria-label="选择整本书目录"
              className="sr-only"
              onChange={handleSelectImportFiles}
            />
          </label>

          <span className="text-[11px] text-fg-faint">
            示例目录：`Cambridge 14/Test 1/R1.json`、`L1.mp3`、`W1_chart.png`
          </span>
        </div>

        {importFeedback && (
          <div className="mt-3">
            <Notice tone={importFeedback.tone}>{importFeedback.message}</Notice>
          </div>
        )}

        {previewBatch && (
          <div className="mt-4 space-y-3 rounded-xl border border-accent-border bg-surface-mid p-4" data-testid="import-preview-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg">导入预检报告（尚未入库，确认后写入本地）</h3>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="info">已识别 {previewBatch.recognized.length}</Badge>
                <Badge tone={previewBatch.missingQuestions.length ? 'warning' : 'success'}>缺题 {previewBatch.missingQuestions.length}</Badge>
                <Badge tone={previewBatch.duplicates.length ? 'warning' : 'neutral'}>重复 {previewBatch.duplicates.length}</Badge>
                <Badge tone={previewBatch.ocrReviewItems.length ? 'warning' : 'neutral'}>OCR复核 {previewBatch.ocrReviewItems.length}</Badge>
                <Badge tone={previewBatch.answerAnomalies.length ? 'danger' : 'success'}>答案异常 {previewBatch.answerAnomalies.length}</Badge>
                <Badge tone="accent">音频 {previewBatch.audioMatches.length}</Badge>
              </div>
            </div>

            {previewBatch.recognized.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-fg">已识别条目</p>
                <ul className="space-y-1 text-xs text-fg-muted">
                  {previewBatch.recognized.map((item, idx) => (
                    <li key={`${item.path}-${item.section || idx}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-soft bg-surface px-3 py-1.5">
                      <span>
                        <strong>{item.testId ? item.testId.toUpperCase() : '未定套号'}</strong>
                        {item.section ? ` · ${item.section}` : ''} — {item.fileName}
                        {item.kind === 'audio' ? `（音频分级 ${item.grade} · ${item.eligibleForOfficialExam ? '可原声模考' : '仅练习'}）` : ''}
                      </span>
                      <Badge tone={STATUS_BADGE[item.verificationStatus]?.tone || 'neutral'}>
                        {item.ocrReviewRequired ? '需OCR复核' : (STATUS_BADGE[item.verificationStatus]?.label || item.verificationStatus)}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {previewBatch.ocrReviewItems.length > 0 && (
              <Notice tone="warning" title="扫描件 PDF — 需要人工 OCR 复核">
                <ul className="list-disc space-y-1 pl-4">
                  {previewBatch.ocrReviewItems.map((item, idx) => (
                    <li key={`${item.path}-${idx}`}>{item.fileName}：{item.reason}</li>
                  ))}
                </ul>
              </Notice>
            )}

            {previewBatch.missingQuestions.length > 0 && (
              <Notice tone="warning" title="缺题检测">
                <ul className="list-disc space-y-1 pl-4">
                  {previewBatch.missingQuestions.map((item, idx) => (
                    <li key={`${item.path}-${idx}`}>
                      {item.testId || item.fileName} {item.section || ''}：期望 Q{item.expectedRange[0]}–Q{item.expectedRange[1]}，缺失题号 {item.missingNumbers.join(', ')}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}

            {previewBatch.answerAnomalies.length > 0 && (
              <Notice tone="danger" title="答案异常（系统不会自动篡改，请人工核对）">
                <ul className="list-disc space-y-1 pl-4">
                  {previewBatch.answerAnomalies.map((item, idx) => (
                    <li key={`${item.fileName}-${item.questionNumber}-${idx}`}>{item.fileName}：{item.message}</li>
                  ))}
                </ul>
              </Notice>
            )}

            {previewBatch.duplicates.length > 0 && (
              <Notice tone="info" title="重复文件已自动去重">
                <ul className="list-disc space-y-1 pl-4">
                  {previewBatch.duplicates.map((item, idx) => (
                    <li key={`${item.contentHash}-${idx}`}>{item.fileName}：{item.reason}（重复源：{item.duplicateOf}）</li>
                  ))}
                </ul>
              </Notice>
            )}

            {previewBatch.warnings.length > 0 && (
              <div className="rounded-lg border border-border-soft bg-surface px-3 py-2 text-[11px] text-fg-muted">
                <p className="mb-1 font-semibold text-fg">预检提示</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {previewBatch.warnings.map((warning, idx) => (
                    <li key={idx}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setPreviewBatch(null)}>取消预检</Button>
              <Button variant="primary" disabled={!previewBatch.canCommit} onClick={handleCommitPreview}>
                确认入库（写入本地）
              </Button>
            </div>
          </div>
        )}

        {/* 补传缺失音频 / 图片 */}
        <div className="mt-4 rounded-xl border border-border-soft bg-surface-mid p-3.5">
          <p className="mb-2 text-xs font-bold text-fg">补传缺失音频 / 图表图片（不覆盖已导入分区）</p>
          {importedTestIds.length === 0 ? (
            <p className="text-xs text-fg-faint">导入任意套题后，可在此针对该套题的 L1–L4 或 W1 单独补传 MP3/M4A/WAV 音频或图表图片。</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Select
                aria-label="选择补传目标套题"
                value={supplementTestId}
                onChange={e => setSupplementTestId(e.target.value)}
              >
                {importedTestIds.map(id => (
                  <option key={id} value={id}>{id.toUpperCase()}</option>
                ))}
              </Select>
              <Select
                aria-label="选择补传目标分区"
                value={supplementSection}
                onChange={e => setSupplementSection(e.target.value)}
              >
                {['L1', 'L2', 'L3', 'L4', 'W1', 'R1', 'R2', 'R3'].map(sec => (
                  <option key={sec} value={sec}>{sec}</option>
                ))}
              </Select>
              <label className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-border-strong bg-surface px-3 py-2 text-xs font-semibold text-fg hover:border-accent-border hover:text-accent">
                <span>选择补传音频 / 图片</span>
                <input
                  type="file"
                  aria-label="上传补传媒体文件"
                  accept=".mp3,.m4a,.wav,.png,.jpg,.jpeg,.webp,.svg"
                  className="sr-only"
                  onChange={handleSupplementUpload}
                />
              </label>
            </div>
          )}
          {supplementStatus && (
            <div className="mt-2">
              <Notice tone={supplementStatus.tone}>{supplementStatus.message}</Notice>
            </div>
          )}
        </div>
      </Panel>

      {/* 4. Cambridge 11–14 十六套清单 + 剑 21 可选槽位 */}
      <Panel>
        <SectionTitle
          title="Cambridge IELTS 11–14 Academic 十六套清单"
          hint="剑桥 15–20 默认排除；剑桥 21 保留 2 个可选槽位（c21-t3 / c21-t4，默认关闭）。"
        />

        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="按册筛选剑桥 11–14">
            {[
              { id: 'all', label: '全部 (11–14)' },
              { id: '11', label: '剑 11' },
              { id: '12', label: '剑 12' },
              { id: '13', label: '剑 13' },
              { id: '14', label: '剑 14' },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBookFilter(tab.id)}
                aria-pressed={bookFilter === tab.id}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  bookFilter === tab.id
                    ? 'border-accent-border bg-accent-soft text-accent'
                    : 'border-border-soft bg-surface text-fg-muted hover:text-fg'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-fg-muted">
            <input
              type="checkbox"
              checked={showC21Optional}
              onChange={e => setShowC21Optional(e.target.checked)}
            />
            <span>显示剑桥 21 可选槽位（Test 3 / Test 4）</span>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredTests.map(testItem => {
            const testBadge = STATUS_BADGE[testItem.status] || STATUS_BADGE.unimported
            return (
              <div
                key={testItem.testId}
                className="rounded-xl border border-border-soft bg-surface-mid p-3.5"
                data-testid={`cambridge-test-card-${testItem.testId}`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-fg">
                      Cambridge IELTS {testItem.book} Academic · Test {testItem.test}
                    </p>
                    <p className="text-[11px] text-fg-faint">
                      已核验分区 {testItem.verifiedSections}/{testItem.totalSections} · A级原声 {testItem.verifiedAudioTracks}/4
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={testItem.optional ? 'info' : 'accent'}>
                      {testItem.optional ? '可选槽位' : '剑 11–14'}
                    </Badge>
                    <Badge tone={testBadge.tone}>{testBadge.label}</Badge>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {testItem.sectionStatuses.map(sec => {
                    const secBadge = STATUS_BADGE[sec.status] || STATUS_BADGE.unimported
                    return (
                      <Badge
                        key={sec.id}
                        tone={secBadge.tone}
                        title={`${sec.section} · ${secBadge.label}${sec.audioGrade ? ` · 音频 ${sec.audioGrade} 级` : ''}`}
                      >
                        {sec.section}{sec.audioGrade ? `(${sec.audioGrade})` : ''}
                      </Badge>
                    )
                  })}
                </div>

                {!testItem.optional && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border-soft pt-2.5">
                    <OnlineLink
                      className="btn-primary"
                      data-testid={`cambridge-online-${testItem.testId}`}
                      to={`/ielts/online?book=${testItem.book}&test=${testItem.test}`}
                    >
                      在线开考
                    </OnlineLink>
                    <a
                      className="text-xs font-semibold text-accent underline-offset-2 hover:underline"
                      data-testid={`cambridge-online-external-${testItem.testId}`}
                      href={`https://cambridgeielts.org/cambridge-ielts-${testItem.book}/test-${testItem.test}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      外部原页备用
                    </a>
                    <span className="text-[11px] text-fg-faint">
                      在线开考无需本地导入；上方状态为本地导入状态。第三方题源 · 需联网 · 本地答题卡
                    </span>
                  </div>
                )}

                {(() => {
                  const importedBundle = buildExamBundleFromImportedTest(effectiveImports?.[testItem.testId])
                  if (!importedBundle) return null
                  return (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border-soft pt-2.5">
                      <span className="text-[11px] font-semibold text-fg-muted">启动已导入分区：</span>
                      {importedBundle.availableScopes.map(scope => (
                        <Button
                          key={scope}
                          size="xs"
                          variant={scope === 'full' ? 'primary' : 'subtle'}
                          onClick={() => handleLaunchImported(importedBundle, scope)}
                        >
                          {scope === 'full' ? '三科连续' : scope === 'reading' ? '阅读' : scope === 'listening' ? '听力' : '写作'}
                        </Button>
                      ))}
                    </div>
                  )
                })()}
              </div>
            )
          })}
        </div>
      </Panel>

      {/* 5. 音频分级标准与官方参考链接 */}
      <Panel>
        <SectionTitle
          title="音频分级标准（A / B / C）与官方参考索引"
          hint="仅登记公开官方格式文档与剑桥出版社书目页外链，严格遵守版权边界。"
        />

        <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {Object.values(AUDIO_GRADES).map(info => (
            <div key={info.grade} className="rounded-xl border border-border-soft bg-surface-mid p-3 text-xs">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-bold text-fg">{info.shortLabel}</span>
                <Badge tone={info.eligibleForOfficialExam ? 'success' : 'warning'}>
                  {info.eligibleForOfficialExam ? '可正式模考' : '仅练习'}
                </Badge>
              </div>
              <p className="leading-5 text-fg-muted">{info.label}</p>
            </div>
          ))}
        </div>

        <Collapsible title={`官方参考与正版书目索引（${OFFICIAL_REFERENCE_SOURCES.length} 条）`} defaultOpen>
          <ul className="space-y-2">
            {OFFICIAL_REFERENCE_SOURCES.map(ref => (
              <li key={ref.id} className="rounded-lg border border-border-soft bg-surface px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    href={ref.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-accent underline-offset-2 hover:underline"
                  >
                    {ref.name}
                  </a>
                  <Badge tone="neutral">{ref.category}</Badge>
                </div>
                <p className="mt-1 text-[11px] text-fg-muted">{ref.scope}</p>
                <p className="mt-0.5 text-[11px] text-fg-faint">{ref.license}</p>
              </li>
            ))}
          </ul>
        </Collapsible>
      </Panel>
    </div>
  )
}
