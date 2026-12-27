import { useCallback, useEffect, useState } from 'react'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import {
  decodeAudioDuration,
  isSupportedAudioFile,
  listImportedPapers,
  loadImportedPaper,
  matchAudioFileToPart,
  revokeExamAudioUrls,
  saveImportedPaper,
  validateStructuredJson,
} from './fullPaperImport.js'
import './fullPaperImport.css'

const BOOKS = [11, 12, 13, 14]
const AUDIO_ACCEPT = '.mp3,.m4a,.wav,audio/*'

// 可下载模板：基于原创合成样板 c14t1（原创模板/非真题），仅示范字段结构，
// 必须通过当前 validateStructuredJson 校验，并明确提示需要 4 段 L1–L4 本地音频。
export function buildTemplateJson() {
  return JSON.stringify({
    readme: [
      '整卷导入模板（基于原创合成样板 c14t1 —— 原创模板/非真题，不含任何剑桥真题内容）。',
      '1. 请将下列字段逐项替换为你本机自有的正版试卷内容（Cambridge 11–14，Test 1–4）。',
      '2. 保持结构不变：listening.parts（4 部分 × 10 题，编号 1–40 连续）、reading.passages（3 篇，编号 1–40 连续）、writing.task1 + task2。',
      '3. 支持题型：gap、mcq、mcq-multi、matching、tfng、ynng。每道题需要唯一且非空的 id、题干 prompt 与答案 key。',
      '4. 所有 SVG 图形必须完全自包含：不得引用外部 URL，不得包含脚本或事件处理。',
      '5. 将四段听力录音分别导出为文件名含 L1、L2、L3、L4 的 mp3/m4a/wav 文件，与 JSON 一起选择导入（共 4 段音频，缺一不可）。',
      '6. 不得直接发布该合成样板内容；它仅用于展示字段结构。',
    ].join('\n'),
    requiredAudioFiles: ['L1', 'L2', 'L3', 'L4'],
    book: 14,
    test: 1,
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    ...C14_T1_SAMPLE_EXAM,
  }, null, 2)
}

export default function FullPaperImport({ onSelect, resumeId }) {
  const [open, setOpen] = useState(false)
  const [papers, setPapers] = useState([])
  const [jsonFile, setJsonFile] = useState(null)
  const [audioFiles, setAudioFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState([])
  const [resumeMiss, setResumeMiss] = useState(false)

  const refreshList = useCallback(() => {
    listImportedPapers().then(setPapers).catch(() => setPapers([]))
  }, [])

  useEffect(() => {
    refreshList()
  }, [refreshList])

  // Resume：仅按精确 id 重开已导入试卷。找不到就明确报错，绝不静默回退到别的卷。
  useEffect(() => {
    if (!resumeId) return undefined
    let cancelled = false
    loadImportedPaper(resumeId).then((loaded) => {
      if (cancelled) {
        // StrictMode double-run: the discarded pass must not leak its blob URLs.
        if (loaded?.exam) revokeExamAudioUrls(loaded.exam)
        return
      }
      if (loaded?.exam && onSelect) {
        onSelect(loaded.exam)
      } else {
        setResumeMiss(true)
      }
    }).catch(() => { if (!cancelled) setResumeMiss(true) })
    return () => { cancelled = true }
  }, [resumeId, onSelect])

  // 音频 blob URL 的生命周期归 ExamRunner 所有：交给选卷页之后就绝不在本组件
  // 卸载时 revoke（考试音频可能还在播放），revoke 只能由明确替换流程触发。

  const openImported = useCallback(async (id) => {
    setErrors([])
    try {
      const loaded = await loadImportedPaper(id)
      if (loaded?.exam && onSelect) onSelect(loaded.exam)
      else setErrors([`无法打开已导入试卷 ${id}，请重新导入后再选。`])
    } catch (err) {
      setErrors([`打开已导入试卷失败：${err?.message || '本地存储读取错误'}。`])
    }
  }, [onSelect])

  const handleJsonChange = (e) => {
    setJsonFile(e.target.files?.[0] || null)
    setErrors([])
  }

  const handleAudioChange = (e) => {
    setAudioFiles(Array.from(e.target.files || []))
    setErrors([])
  }

  const handleImport = async () => {
    setErrors([])
    if (!jsonFile) {
      setErrors(['请先选择试卷 JSON 文件。'])
      return
    }
    if (audioFiles.length !== 4) {
      setErrors([`请选择恰好 4 段音频（文件名含 L1、L2、L3、L4，mp3/m4a/wav）；当前选择了 ${audioFiles.length} 个。`])
      return
    }
    const badAudio = audioFiles.filter((f) => !isSupportedAudioFile(f))
    if (badAudio.length > 0) {
      setErrors([`不支持的音频文件：${badAudio.map((f) => f.name).join('、')}。仅支持 mp3、m4a、wav。`])
      return
    }
    setBusy(true)
    try {
      let json
      try {
        json = JSON.parse(await jsonFile.text())
      } catch (err) {
        setErrors([`JSON 解析失败：${err.message}。请修正语法后重新导入。`])
        return
      }
      const { ok, exam, errors: validationErrors } = validateStructuredJson(json)
      if (!ok) {
        setErrors(validationErrors)
        return
      }
      const { matched, leftovers } = matchAudioFileToPart(audioFiles)
      const missingParts = [1, 2, 3, 4].filter((part) => !matched.has(part))
      if (missingParts.length > 0 || leftovers.length > 0) {
        const msgs = []
        if (missingParts.length > 0) {
          msgs.push(`听力 Part ${missingParts.join('、')} 没有匹配到音频。请将文件名包含 L1、L2、L3 或 L4（如 "c14t1-L1.mp3"）。`)
        }
        if (leftovers.length > 0) {
          msgs.push(`以下音频未被匹配，已忽略：${leftovers.map((f) => f.name).join('、')}。必须恰好提供 L1–L4 四段。`)
        }
        setErrors(msgs)
        return
      }
      const audioByPart = Object.fromEntries(matched)
      const durations = {}
      const decodeErrors = []
      for (let part = 1; part <= 4; part += 1) {
        const result = await decodeAudioDuration(audioByPart[part])
        if (result.ok) durations[part] = result.durationSec
        else decodeErrors.push(result.error)
      }
      if (decodeErrors.length > 0) {
        setErrors(decodeErrors)
        return
      }
      await saveImportedPaper({ exam, audioFiles: audioByPart, durations })
      refreshList()
      // Re-open the just-saved record so the exam handed to the runner carries
      // its real local Blob URLs and the persisted manifest (parts/durations).
      // The raw in-memory exam has no audioUrl; sending it would make first
      // mount fail while a reload later would work.
      let opened = false
      try {
        const loaded = await loadImportedPaper(exam.id)
        if (loaded?.exam) {
          opened = true
          if (onSelect) onSelect(loaded.exam)
        }
      } catch { /* fall through to the honest error below */ }
      if (!opened) {
        setErrors([`试卷已保存，但打开失败：${exam.id}。请在上方已导入列表中重新点击该套题进入。`])
      }
    } catch (err) {
      setErrors([`导入失败：${err?.message || '未知错误'}。`])
    } finally {
      setBusy(false)
    }
  }

  const handleDownloadTemplate = () => {
    const blob = new Blob([buildTemplateJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'full-paper-template.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  const importedBySlot = new Map(papers.map((p) => [`${p.book}-${p.test}`, p]))

  return (
    <section className={`fpi ${open ? 'fpi--open' : ''}`} aria-label="本地整卷导入">
      <button type="button" className="fpi__toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="fpi__toggle-title">本地导入整卷（Cambridge 11–14）</span>
        <span className="fpi__toggle-hint">{papers.length > 0 ? `已导入 ${papers.length} 套` : '尚未导入'}</span>
        <span className="fpi__toggle-arrow" aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>

      {resumeMiss && (
        <p className="fpi__error" role="alert">
          本机没有与 id <code>{resumeId}</code> 匹配的已导入试卷。未打开任何试卷，也不会回退到其他卷；请重新导入该套题后再继续。
        </p>
      )}

      {open && (
        <div className="fpi__body">
          <div className="fpi__slots">
            {BOOKS.map((book) => (
              [1, 2, 3, 4].map((test) => {
                const slot = importedBySlot.get(`${book}-${test}`)
                const key = `c${book}-t${test}`
                return slot ? (
                  <button
                    key={key}
                    type="button"
                    className="fpi__slot fpi__slot--imported"
                    onClick={() => openImported(slot.id)}
                    title={slot.title}
                  >
                    C{book} T{test} · {slot.title}
                  </button>
                ) : (
                  <span key={key} className="fpi__slot fpi__slot--empty">
                    C{book} T{test} · 未导入
                  </span>
                )
              })
            ))}
          </div>

          <div className="fpi__form">
            <label className="fpi__field">
              <span>试卷 JSON 文件（单个结构化文件）</span>
              <input type="file" accept=".json,application/json" onChange={handleJsonChange} />
            </label>
            <label className="fpi__field">
              <span>听力音频 — 恰好 4 段，文件名需含 L1、L2、L3、L4</span>
              <input type="file" multiple accept={AUDIO_ACCEPT} onChange={handleAudioChange} />
            </label>
            <div className="fpi__actions">
              <button type="button" className="fpi__btn fpi__btn--primary" disabled={busy} onClick={handleImport}>
                {busy ? '正在校验并导入…' : '校验并导入'}
              </button>
              <button type="button" className="fpi__btn" onClick={handleDownloadTemplate}>
                下载模板 JSON（原创模板 · 非真题）
              </button>
            </div>
            <p className="fpi__note">
              音频仅保存在本机 IndexedDB（不写入 localStorage），导入时会真实解码校验。
              模板基于原创合成样板，仅示范字段结构，不是剑桥真题内容。
            </p>
          </div>

          {errors.length > 0 && (
            <ul className="fpi__error" role="alert">
              {errors.map((msg) => <li key={msg}>{msg}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
