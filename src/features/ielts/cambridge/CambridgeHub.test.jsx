import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CambridgeHub from './CambridgeHub.jsx'
import { C14_T1_SAMPLE_EXAM } from './c14t1Sample.js'
import { CAMBRIDGE_IMPORTS_STORAGE_KEY } from './localImporter.js'

afterEach(() => {
  cleanup()
  localStorage.removeItem(CAMBRIDGE_IMPORTS_STORAGE_KEY)
})

function makeFile(name, content, type, relativePath = '') {
  const file = new File([content], name, { type })
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath || name })
  if (typeof file.text !== 'function') {
    file.text = async () => String(content)
  }
  return file
}

describe('CambridgeHub UI', () => {
  it('renders strictly honest 0/16 inventory count, 16-test checklist, Book filter, and optional C21 toggle', () => {
    render(<CambridgeHub importedTests={{}} />)

    expect(screen.getByTestId('cambridge-honest-summary').textContent).toContain(
      '已核验真题 0/16 套 · 已核验真实题目 0 题 · 已核验原声音频 0 段',
    )
    expect(screen.getAllByText(/剑桥 15–20 默认排除/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('link', { name: /IELTS Official · Academic Test Format/ })).toBeTruthy()

    // 16 Tier S test cards by default, C21 hidden by default
    expect(screen.getByTestId('cambridge-test-card-c11-t1')).toBeTruthy()
    expect(screen.getByTestId('cambridge-test-card-c14-t4')).toBeTruthy()
    expect(screen.queryByTestId('cambridge-test-card-c21-t3')).toBeNull()

    // Filter to Book 14 only
    fireEvent.click(screen.getByRole('button', { name: '剑 14' }))
    expect(screen.queryByTestId('cambridge-test-card-c11-t1')).toBeNull()
    expect(screen.getByTestId('cambridge-test-card-c14-t1')).toBeTruthy()

    // Enable optional Cambridge 21 slots
    fireEvent.click(screen.getByLabelText(/显示剑桥 21 可选槽位/))
    expect(screen.getByTestId('cambridge-test-card-c21-t3')).toBeTruthy()
    expect(screen.getByTestId('cambridge-test-card-c21-t4')).toBeTruthy()
  })

  it('launches C14-T1 synthetic sample across all 4 scopes with strict/practice toggle', () => {
    const onStartExam = vi.fn()
    render(<CambridgeHub importedTests={{}} onStartExam={onStartExam} />)

    expect(screen.getByText(/原创合成 · 非真题/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '全科连续模考 (L→R→W)' }))
    expect(onStartExam).toHaveBeenLastCalledWith(expect.objectContaining({
      exam: C14_T1_SAMPLE_EXAM,
      scope: 'full',
      sequence: ['listening', 'reading', 'writing'],
      mode: 'practice',
      strictMode: false,
    }))

    // Switch to strict mode and launch single modules
    fireEvent.click(screen.getByRole('button', { name: /严格计时模式/ }))
    fireEvent.click(screen.getByRole('button', { name: '单科阅读 (40题)' }))
    expect(onStartExam).toHaveBeenLastCalledWith(expect.objectContaining({
      exam: C14_T1_SAMPLE_EXAM,
      scope: 'reading',
      sequence: ['reading'],
      mode: 'strict',
      strictMode: true,
    }))

    fireEvent.click(screen.getByRole('button', { name: '单科听力 (40题)' }))
    expect(onStartExam).toHaveBeenLastCalledWith(expect.objectContaining({
      scope: 'listening',
      sequence: ['listening'],
    }))

    fireEvent.click(screen.getByRole('button', { name: '单科写作 (T1+T2)' }))
    expect(onStartExam).toHaveBeenLastCalledWith(expect.objectContaining({
      scope: 'writing',
      sequence: ['writing'],
    }))
  })

  it('previews JSON + scanned PDF + MP3 import diagnostics before committing, then commits on confirmation', async () => {
    const onImportsChange = vi.fn()
    render(<CambridgeHub importedTests={{}} onImportsChange={onImportsChange} />)

    const jsonPayload = JSON.stringify({
      book: 14,
      test: 1,
      section: 'R1',
      passage: 'Local verified passage text for preview test.',
      questions: Array.from({ length: 13 }, (_, idx) => ({
        number: idx + 1,
        type: 'gap',
        prompt: `Question ${idx + 1} ______`,
        key: `ans${idx + 1}`,
      })),
    })

    const jsonFile = makeFile('R1.json', jsonPayload, 'application/json', 'Cambridge 14/Test 1/R1.json')
    const scannedPdf = makeFile('R2_scan.pdf', '%PDF-1.4\n\x00\x01\x02', 'application/pdf', 'Cambridge 14/Test 1/R2_scan.pdf')
    const mp3File = makeFile('L1.mp3', 'fake-mp3-bytes', 'audio/mpeg', 'Cambridge 14/Test 1/L1.mp3')

    const input = screen.getByLabelText('选择本地剑桥题库文件')
    fireEvent.change(input, { target: { files: [jsonFile, scannedPdf, mp3File] } })

    const preview = await screen.findByTestId('import-preview-panel')
    expect(preview.textContent).toContain('导入预检报告（尚未入库，确认后写入本地）')
    expect(preview.textContent).toContain('R1.json')
    expect(preview.textContent).toContain('R2_scan.pdf')
    expect(preview.textContent).toContain('扫描件 PDF — 需要人工 OCR 复核')
    expect(preview.textContent).toContain('L1.mp3')
    expect(onImportsChange).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /确认入库/ }))

    await waitFor(() => {
      expect(onImportsChange).toHaveBeenCalledTimes(1)
    })
    const committedImports = onImportsChange.mock.calls[0][0]
    expect(committedImports['c14-t1'].sections.R1.verificationStatus).toBe('verified')
    expect(committedImports['c14-t1'].sections.R2.ocrReviewRequired).toBe(true)
    expect(committedImports['c14-t1'].sections.L1.audioGrade).toBe('A')
  })

  it('allows supplementing missing audio onto an already-imported test without wiping prior sections', async () => {
    const onImportsChange = vi.fn()
    const initialImports = {
      'c14-t1': {
        testId: 'c14-t1',
        book: 14,
        test: 1,
        sections: {
          R1: {
            id: 'c14-t1-r1',
            section: 'R1',
            subject: 'reading',
            contentHash: 'hash-r1',
            verificationStatus: 'verified',
            verifiedQuestionCount: 13,
            questions: Array.from({ length: 13 }, (_, i) => ({ number: i + 1, type: 'gap', prompt: `Q${i + 1}`, key: 'ok' })),
          },
          L2: {
            id: 'c14-t1-l2',
            section: 'L2',
            subject: 'listening',
            contentHash: 'hash-l2',
            verificationStatus: 'verified',
            verifiedQuestionCount: 10,
            audioGrade: null,
            audioVerified: false,
            questions: Array.from({ length: 10 }, (_, i) => ({ number: 11 + i, type: 'gap', prompt: `Q${11 + i}`, key: 'ok' })),
          },
        },
      },
    }

    render(<CambridgeHub importedTests={initialImports} onImportsChange={onImportsChange} />)
    expect(screen.getByTestId('cambridge-honest-summary').textContent).toContain('已核验真实题目 23 题 · 已核验原声音频 0 段')

    fireEvent.change(screen.getByLabelText('选择补传目标分区'), { target: { value: 'L2' } })
    const audioFile = makeFile('C14_T1_L2.mp3', 'mp3-audio-payload', 'audio/mpeg')
    fireEvent.change(screen.getByLabelText('上传补传媒体文件'), { target: { files: [audioFile] } })

    await waitFor(() => {
      expect(onImportsChange).toHaveBeenCalledTimes(1)
    })
    const updated = onImportsChange.mock.calls[0][0]
    expect(updated['c14-t1'].sections.R1.questions).toHaveLength(13)
    expect(updated['c14-t1'].sections.L2.audioVerified).toBe(true)
    expect(updated['c14-t1'].sections.L2.audioGrade).toBe('A')
  })

  it('renders launch button on imported real Cambridge test cards with authentic Tier S metadata', () => {
    const onStartExam = vi.fn()
    const initialImports = {
      'c13-t2': {
        testId: 'c13-t2',
        book: 13,
        test: 2,
        tier: 'S',
        isSyntheticSample: false,
        sections: {
          R1: {
            id: 'c13-t2-r1',
            section: 'R1',
            subject: 'reading',
            title: 'Imported Authentic Passage 1',
            passage: 'Authentic passage text imported locally by user.',
            verificationStatus: 'verified',
            questions: Array.from({ length: 13 }, (_, idx) => ({
              number: idx + 1,
              type: 'tfng',
              prompt: `Statement ${idx + 1}`,
              answer: 'TRUE',
            })),
          },
        },
      },
    }

    render(<CambridgeHub importedTests={initialImports} onStartExam={onStartExam} />)
    const card = screen.getByTestId('cambridge-test-card-c13-t2')
    const launchBtn = Array.from(card.querySelectorAll('button')).find(b => b.textContent.trim() === '阅读')
    expect(launchBtn).toBeTruthy()
    fireEvent.click(launchBtn)

    expect(onStartExam).toHaveBeenCalledTimes(1)
    const payload = onStartExam.mock.calls[0][0]
    expect(payload.scope).toBe('reading')
    expect(payload.exam.id).toBe('c13-t2')
    expect(payload.exam.tier).toBe('S')
    expect(payload.exam.isSyntheticSample).toBe(false)
    expect(payload.exam.reading.parts[0].questions).toHaveLength(13)
  })
})
