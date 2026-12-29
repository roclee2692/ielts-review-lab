// FullExamHome 隔离测试：conductor / ExamRunner / PaperSection / FullPaperImport /
// longSample 及 paperLibrary 均为兄弟工位文件，这里一律 mock，只验证本组件契约。
// 夹具全部为合成数据，不含任何真实试卷内容。
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { loadSnapshotMock, windowEvents, seenExams } = vi.hoisted(() => ({
  loadSnapshotMock: vi.fn(),
  windowEvents: [],
  seenExams: [],
}))

vi.mock('./conductor.js', () => ({ loadSnapshot: loadSnapshotMock }))

vi.mock('./ExamRunner.jsx', () => ({
  default: function StubRunner({ exam, onBack }) {
    seenExams.push(exam)
    return (
      <div data-testid="stub-runner" data-exam-id={exam?.id ?? ''}>
        <button type="button" data-testid="stub-runner-back" onClick={onBack}>返回首页</button>
      </div>
    )
  },
}))

vi.mock('./PaperSection.jsx', () => ({
  default: function StubPaperSection({ exam, section, onBack, initialIndex }) {
    seenExams.push(exam)
    return (
      <div
        data-testid="stub-paper-section"
        data-exam-id={exam?.id ?? ''}
        data-section={section ?? ''}
        data-initial-index={initialIndex ?? ''}
      >
        <button type="button" data-testid="stub-section-back" onClick={onBack}>返回书架</button>
      </div>
    )
  },
}))

vi.mock('./FullPaperImport.jsx', () => ({
  default: function StubImport({ onSelect, resumeId }) {
    return (
      <div data-testid="stub-import" data-resume-id={resumeId ?? ''}>
        <button
          type="button"
          data-testid="stub-import-select"
          onClick={() => onSelect({ id: 'imported-exam-fixture', title: 'Imported paper' })}
        >
          选择导入卷
        </button>
      </div>
    )
  },
}))

vi.mock('./longSample.js', () => ({
  LONG_SAMPLE: {
    id: 'original-coasts-01',
    title: '完整模考 · 海岸与城市',
    isSyntheticSample: true,
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    listening: { totalQuestions: 40, parts: [{}, {}, {}, {}] },
    reading: { totalQuestions: 40, passages: [{}, {}, {}] },
    writing: { task1: {}, task2: {} },
  },
}))

vi.mock('../cambridge/c14t1Sample.js', () => ({
  C14_T1_SAMPLE_EXAM: {
    id: 'sample-c14-t1-template',
    title: '快速体验样卷（原创合成 · fixture）',
    isSyntheticSample: true,
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    listening: { totalQuestions: 40, parts: [{}, {}, {}, {}] },
    reading: { totalQuestions: 40, passages: [{}, {}, {}] },
    writing: { task1: {}, task2: {} },
  },
}))

vi.mock('./paperLibrary.js', () => {
  // 注册表顺序故意打乱：书架须按册号降序、同册套号升序重排。
  const papers = [
    {
      id: 'c14-t2',
      title: 'Cambridge 14 · Test 2 · fixture',
      source: 'fixture-source',
      originLabel: '第三方整理',
      book: 14,
      test: 2,
      isSyntheticSample: false,
      durationMinutes: { listening: 30, reading: 60, writing: 60 },
      listening: { totalQuestions: 40, parts: [{}] },
      reading: { totalQuestions: 40, passages: [{ title: 'Fixture Passage C14T2' }] },
      writing: { task1: {}, task2: {} },
    },
    {
      id: 'mlp24',
      title: '官方公开样题 2024 · fixture',
      source: 'fixture-source',
      originLabel: '官方公开样题',
      isSyntheticSample: false,
      durationMinutes: { listening: 30, reading: 60, writing: 60 },
      listening: { totalQuestions: 40, parts: [{}] },
      reading: { totalQuestions: 40, passages: [{ title: 'Fixture Passage MLP' }] },
      writing: { task1: {}, task2: {} },
    },
    {
      id: 'c12-t1',
      title: 'Cambridge 12 · Test 1 · fixture',
      source: 'fixture-source',
      originLabel: '第三方整理',
      book: 12,
      test: 1,
      isSyntheticSample: false,
      durationMinutes: { listening: 30, reading: 60, writing: 60 },
      listening: { totalQuestions: 40, parts: [{}] },
      reading: { totalQuestions: 40, passages: [{ title: 'Fixture Passage C12T1' }] },
      writing: { task1: {}, task2: {} },
    },
    {
      id: 'j01',
      title: '精选听读 01',
      source: 'fixture-source',
      originLabel: '精选听读',
      kind: 'paired',
      isSyntheticSample: false,
      durationMinutes: { listening: 30, reading: 60 },
      listening: {
        totalQuestions: 40,
        parts: [1, 2, 3, 4].map(part => ({
          part,
          title: part === 2 ? 'Paired Listening Part Two Fixture' : `Paired Listening Part ${part} Fixture`,
          ...(part === 2
            ? { sourceTitle: 'Paired Source Two', titleCn: '精选第二篇', topic: 'fixture-topic-two' }
            : {}),
          questions: Array.from({ length: 10 }, (_, i) => ({ id: `j01-l${part}-${i + 1}` })),
        })),
      },
      reading: {
        totalQuestions: 40,
        passages: [1, 2, 3].map(part => ({
          part,
          title: part === 1 ? 'Fixture Passage Paired' : `Paired Passage ${part} Fixture`,
          ...(part === 2
            ? { sourceTitle: 'Paired Passage Source Two', titleCn: '精选阅读第二篇' }
            : {}),
          questions: Array.from({ length: part === 3 ? 14 : 13 }, (_, i) => ({ id: `j01-r${part}-${i + 1}` })),
        })),
      },
    },
    {
      id: 'c13-t2',
      title: 'Cambridge 13 · Test 2 · fixture',
      source: 'fixture-source',
      originLabel: '第三方整理',
      book: 13,
      test: 2,
      isSyntheticSample: false,
      durationMinutes: { listening: 30, reading: 60, writing: 60 },
      listening: { totalQuestions: 40, parts: [{}] },
      reading: { totalQuestions: 40, passages: [{ title: 'Fixture Passage C13T2' }] },
      writing: { task1: {}, task2: {} },
    },
    {
      id: 'c14-t1',
      title: 'Cambridge 14 · Test 1 · fixture',
      source: 'fixture-source',
      originLabel: '第三方整理',
      book: 14,
      test: 1,
      isSyntheticSample: false,
      durationMinutes: { listening: 30, reading: 60, writing: 60 },
      listening: { totalQuestions: 40, parts: [{}] },
      reading: { totalQuestions: 40, passages: [{ title: 'Fixture Passage C14T1' }] },
      writing: { task1: {}, task2: {} },
    },
  ]
  // 按篇练习（合成夹具）：不在 BUNDLED_PAPERS 内，只经 getBundledPaper / UNIT_PAPERS 解析。
  const units = [
    {
      id: 'p111111111111',
      kind: 'unit',
      section: 'listening',
      title: 'Synthetic Listening Climate Unit',
      subtitle: 'Fixture Listening Source Detail',
      source: 'fixture-source',
      originLabel: '按篇练习',
      isSyntheticSample: false,
      durationMinutes: { listening: 10 },
      audioManifest: { reviewSeconds: 120, parts: [{ part: 1, file: 'p111111111111/part1.mp3', durationSec: 120 }] },
      listening: {
        totalQuestions: 10,
        parts: [{
          part: 1,
          originalPart: 2,
          title: 'Climate Talk Fixture',
          sourceTitle: 'Climate Talk Original',
          titleCn: '气候讲座',
          topic: 'climate',
          questions: Array.from({ length: 10 }, (_, i) => ({ id: `unit-l-${i + 1}` })),
        }],
      },
    },
    {
      id: 'p222222222222',
      kind: 'unit',
      section: 'reading',
      title: 'Synthetic Reading Oceans Unit',
      subtitle: 'Fixture Reading Source Detail',
      source: 'fixture-source',
      originLabel: '按篇练习',
      isSyntheticSample: false,
      durationMinutes: { reading: 20 },
      reading: {
        totalQuestions: 12,
        passages: [{
          part: 1,
          originalPart: 1,
          title: 'Ocean Currents Fixture',
          originalTitle: 'Ocean Currents Original',
          titleCn: '洋流',
          questions: Array.from({ length: 12 }, (_, i) => ({ id: `unit-r-${i + 1}` })),
        }],
      },
    },
  ]
  const allPapers = [...papers, ...units]
  return {
    BUNDLED_PAPERS: papers,
    UNIT_PAPERS: units,
    getBundledPaper: id => allPapers.find(paper => paper.id === id) ?? null,
    isBundledPaper: exam => allPapers.includes(exam),
  }
})

import FullExamHome from './FullExamHome.jsx'
import { BUNDLED_PAPERS, UNIT_PAPERS } from './paperLibrary.js'

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="location-probe">{`${loc.pathname}${loc.search}`}</div>
}

function renderHome(entry = '/ielts/exam') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LocationProbe />
      <FullExamHome />
    </MemoryRouter>,
  )
}

function probe() {
  return screen.getByTestId('location-probe').textContent
}

function bundledById(id) {
  return BUNDLED_PAPERS.find(paper => paper.id === id)
}

function resetExamActive() {
  delete document.documentElement.dataset.examActive
  windowEvents.length = 0
}

afterEach(() => {
  cleanup()
  resetExamActive()
  loadSnapshotMock.mockReset()
  seenExams.length = 0
  try { globalThis.localStorage?.clear() } catch { /* jsdom 无存储时忽略 */ }
})

function seedSingleSnapshot(examId, section, phase, results) {
  globalThis.localStorage?.setItem(
    `irl-paper-single:v1:${examId}:${section}`,
    JSON.stringify({
      version: 1,
      examId,
      section,
      phase,
      data: { answers: {} },
      ...(results ? { results } : {}),
    }),
  )
}

describe('FullExamHome shelf', () => {
  it('renders one flat local shelf: books descending, tests ascending, then official/paired, then the original long row', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()

    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '选择试卷' })).toBeTruthy()
    // 计数含可见的原创长卷行：6 套内置卷 + 1 行原创 = 7。
    expect(screen.getByTestId('fex-home').textContent).toContain('共 7 套本地试卷')

    // 旧在线入口、旧大面板卡片、旧版单科页脚链接全部下线。
    expect(screen.queryByTestId('fex-online-entry')).toBeNull()
    expect(screen.queryByTestId('fex-card-full')).toBeNull()
    expect(screen.queryByTestId('fex-card-quick')).toBeNull()
    expect(screen.queryByTestId('fex-legacy-link')).toBeNull()

    // 行序：册号降序、同册套号升序；其余真实卷保持注册表原序，原创长卷最后且仅一行。
    const rows = screen.getAllByTestId(/^paper-row-/).map(node => node.getAttribute('data-testid'))
    expect(rows).toEqual([
      'paper-row-c14-t1',
      'paper-row-c14-t2',
      'paper-row-c13-t2',
      'paper-row-c12-t1',
      'paper-row-mlp24',
      'paper-row-j01',
      'paper-row-original-coasts-01',
    ])

    // 完整卷每行永久直达四科动作；精选听读（无写作）只给听力 / 阅读。
    for (const id of ['c14-t1', 'c14-t2', 'c13-t2', 'c12-t1', 'mlp24', 'original-coasts-01']) {
      expect(screen.getByTestId(`paper-${id}-listening`).textContent).toContain('听力')
      expect(screen.getByTestId(`paper-${id}-listening`).textContent).toContain('未练')
      expect(screen.getByTestId(`paper-${id}-reading`).textContent).toContain('阅读')
      expect(screen.getByTestId(`paper-${id}-writing`).textContent).toContain('写作')
      expect(screen.getByTestId(`paper-${id}-full`).textContent).toBe('整套开考')
    }
    expect(screen.getByTestId('paper-j01-listening').textContent).toContain('听力')
    expect(screen.getByTestId('paper-j01-reading').textContent).toContain('阅读')
    expect(screen.queryByTestId('paper-j01-writing')).toBeNull()
    // 可信完整听读卷多一个「听读连考」整卷入口（无写作），按钮原文即连考而非整套开考。
    expect(screen.getByTestId('paper-j01-full').textContent).toBe('听读连考')

    // 单行标题 + 阅读 P1 线索，不再重复品牌 / 题量 / 时长。
    const mlpRow = screen.getByTestId('paper-row-mlp24')
    expect(mlpRow.textContent).toContain('官方公开样题')
    expect(mlpRow.textContent).toContain('Fixture Passage MLP')
    expect(mlpRow.textContent).not.toContain('听力 40 题')
    expect(mlpRow.textContent).not.toContain('阅读 40 题')
    const c14Row = screen.getByTestId('paper-row-c14-t1')
    expect(c14Row.textContent).toContain('Cambridge 14 · Test 1')
    expect(c14Row.textContent).toContain('Fixture Passage C14T1')
    expect(c14Row.textContent).not.toContain('第三方整理')
    expect(c14Row.textContent).not.toContain('听力 40 题')
    // C12 存储索引 1 展示印刷 Test 5，id 别名不变。
    const c12Row = screen.getByTestId('paper-row-c12-t1')
    expect(c12Row.textContent).toContain('Cambridge 12 · Test 5')
    expect(c12Row.textContent).not.toContain('· Test 1')
    expect(c12Row.textContent).toContain('Fixture Passage C12T1')
    const pairedRow = screen.getByTestId('paper-row-j01')
    expect(pairedRow.textContent).toContain('Fixture Passage Paired')
    expect(pairedRow.textContent).not.toContain('Cambridge')

    // 原创长卷诚实标注 + 快速体验只是行内小文字入口，不冒充剑桥卷。
    expect(screen.getByTestId('fex-disclaimer').textContent).toContain('100% 原创合成样卷')
    expect(screen.getByTestId('fex-disclaimer').textContent).toContain('非剑桥官方真题')
    const longRow = screen.getByTestId('paper-row-original-coasts-01')
    expect(longRow.textContent).toContain('海岸与城市')
    expect(longRow.textContent).toContain('原创合成样卷')
    expect(screen.getByTestId('fex-start-long').textContent).toBe('整套开考')
    expect(screen.getByTestId('fex-start-quick').textContent).toBe('快速体验')

    // 导入槽位可达，空快照不拦截任何入口、不自动开考。
    expect(screen.getByTestId('stub-import')).toBeTruthy()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
  })

  it('filters bundled rows by book tabs that reflect only present books, plus the paired category', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()

    expect(screen.getByTestId('fex-book-tab-all')).toBeTruthy()
    expect(screen.getByTestId('fex-book-tab-14')).toBeTruthy()
    expect(screen.getByTestId('fex-book-tab-13')).toBeTruthy()
    expect(screen.getByTestId('fex-book-tab-12')).toBeTruthy()
    expect(screen.queryByTestId('fex-book-tab-11')).toBeNull()
    expect(screen.getByTestId('fex-book-tab-paired')).toBeTruthy()
    expect(screen.getByTestId('fex-book-tab-paired').textContent).toBe('精选听读')
    // 分篇练习页签仅在有按篇 / 精选材料时出现；剑11 无卷则不出现（标签用「剑N」）。
    const unitsTab = screen.getByTestId('fex-book-tab-units')
    expect(unitsTab.textContent).toBe('分篇练习')
    expect(screen.getByTestId('fex-book-tab-14').textContent).toBe('剑14')

    fireEvent.click(screen.getByTestId('fex-book-tab-13'))
    expect(screen.queryByTestId('paper-row-c14-t1')).toBeNull()
    expect(screen.queryByTestId('paper-row-mlp24')).toBeNull()
    expect(screen.queryByTestId('paper-row-j01')).toBeNull()
    expect(screen.getByTestId('paper-row-c13-t2')).toBeTruthy()
    // 原创长卷原始 CTA 只在「全部试卷」页签出现于实际试卷之后；筛选页签不展示。
    expect(screen.queryByTestId('paper-row-original-coasts-01')).toBeNull()
    expect(screen.queryByTestId('fex-start-long')).toBeNull()
    expect(screen.getByTestId('fex-home').textContent).toContain('共 1 套本地试卷')

    fireEvent.click(screen.getByTestId('fex-book-tab-paired'))
    expect(screen.getByTestId('fex-book-tab-paired').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('fex-book-tab-all').getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByTestId('paper-row-c13-t2')).toBeNull()
    expect(screen.getByTestId('paper-row-j01')).toBeTruthy()
    expect(screen.queryByTestId('paper-row-original-coasts-01')).toBeNull()
    expect(screen.getByTestId('fex-home').textContent).toContain('共 1 套本地试卷')

    fireEvent.click(screen.getByTestId('fex-book-tab-all'))
    expect(screen.getByTestId('paper-row-c14-t1')).toBeTruthy()
    expect(screen.getByTestId('paper-row-mlp24')).toBeTruthy()
    expect(screen.getByTestId('fex-home').textContent).toContain('共 7 套本地试卷')
  })

  it('starts a bundled paper full exam via ExamRunner and restores chrome on safe back', () => {
    loadSnapshotMock.mockResolvedValue(null)
    const onEvent = event => windowEvents.push(event.detail?.active)
    window.addEventListener('ielts-exam-active', onEvent)

    renderHome()
    fireEvent.click(screen.getByTestId('paper-mlp24-full'))

    const runner = screen.getByTestId('stub-runner')
    expect(runner.getAttribute('data-exam-id')).toBe('mlp24')
    // 点击即以 replace 写入规范 URL，且传入的是注册表同一对象（canonical identity）。
    expect(probe()).toBe('/ielts/exam?paper=mlp24&section=full')
    expect(seenExams.some(exam => exam === bundledById('mlp24'))).toBe(true)
    expect(document.documentElement.dataset.examActive).toBe('true')
    expect(windowEvents.at(-1)).toBe(true)

    fireEvent.click(screen.getByTestId('stub-runner-back'))
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(probe()).toBe('/ielts/exam')
    expect(document.documentElement.dataset.examActive).toBeUndefined()
    expect(windowEvents.at(-1)).toBe(false)

    window.removeEventListener('ielts-exam-active', onEvent)
  })

  it('opens a single section via PaperSection with exam, section and onBack', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()
    fireEvent.click(screen.getByTestId('paper-c14-t1-reading'))

    const sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('c14-t1')
    expect(sectionPage.getAttribute('data-section')).toBe('reading')
    expect(probe()).toBe('/ielts/exam?paper=c14-t1&section=reading')
    expect(seenExams.some(exam => exam === bundledById('c14-t1'))).toBe(true)
    expect(document.documentElement.dataset.examActive).toBe('true')
    expect(screen.queryByTestId('stub-runner')).toBeNull()

    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(probe()).toBe('/ielts/exam')
    expect(document.documentElement.dataset.examActive).toBeUndefined()
  })

  it('restores a shelf click directly on reload, then Back clears only paper/section and stays on the shelf', () => {
    loadSnapshotMock.mockResolvedValue(null)
    const { unmount } = renderHome()
    fireEvent.click(screen.getByTestId('paper-c12-t1-reading'))
    expect(screen.getByTestId('stub-paper-section').getAttribute('data-exam-id')).toBe('c12-t1')
    expect(seenExams.some(exam => exam === bundledById('c12-t1'))).toBe(true)
    const url = probe()
    expect(url).toBe('/ielts/exam?paper=c12-t1&section=reading')

    // 模拟刷新：以点击写入的 URL 重新挂载，直接进同一单科，不走快照恢复。
    unmount()
    loadSnapshotMock.mockClear()
    seenExams.length = 0
    renderHome(url)
    const sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('c12-t1')
    expect(sectionPage.getAttribute('data-section')).toBe('reading')
    expect(seenExams.some(exam => exam === bundledById('c12-t1'))).toBe(true)
    expect(loadSnapshotMock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(probe()).toBe('/ielts/exam')
  })

  it('clears only paper/section on back and keeps unrelated params', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome('/ielts/exam?keep=1&paper=mlp24&section=reading')
    expect(screen.getByTestId('stub-paper-section')).toBeTruthy()
    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(probe()).toBe('/ielts/exam?keep=1')
  })

  it('keeps legacy full/quick buttons working: fex-start-long, paper-<long>-full, fex-start-full and the quick text link', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()

    fireEvent.click(screen.getByTestId('fex-start-long'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('original-coasts-01')
    expect(probe()).toBe('/ielts/exam?paper=original-coasts-01&section=full')
    fireEvent.click(screen.getByTestId('stub-runner-back'))
    expect(probe()).toBe('/ielts/exam')

    fireEvent.click(screen.getByTestId('paper-original-coasts-01-full'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('original-coasts-01')
    fireEvent.click(screen.getByTestId('stub-runner-back'))

    fireEvent.click(screen.getByTestId('fex-start-full'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('original-coasts-01')
    fireEvent.click(screen.getByTestId('stub-runner-back'))

    fireEvent.click(screen.getByTestId('fex-start-quick'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('sample-c14-t1-template')
    expect(probe()).toBe('/ielts/exam?paper=sample-c14-t1-template&section=full')
  })

  it('opens a long-paper single section through its permanent row action', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()
    fireEvent.click(screen.getByTestId('paper-original-coasts-01-listening'))

    const sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('original-coasts-01')
    expect(sectionPage.getAttribute('data-section')).toBe('listening')
    expect(probe()).toBe('/ielts/exam?paper=original-coasts-01&section=listening')
  })

  it('opens paired practice from the shelf with canonical identity and persisted URL', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()
    fireEvent.click(screen.getByTestId('paper-j01-listening'))

    const sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('j01')
    expect(sectionPage.getAttribute('data-section')).toBe('listening')
    expect(seenExams.some(exam => exam === bundledById('j01'))).toBe(true)
    expect(probe()).toBe('/ielts/exam?paper=j01&section=listening')

    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(probe()).toBe('/ielts/exam')
    expect(screen.getByTestId('fex-home')).toBeTruthy()
  })

  it('opens trusted paired via the 听读连考 entry into ExamRunner and annotates its full progress', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    const { unmount } = renderHome()
    // 无整卷进度时原文为「听读连考」；点击走与标准整卷相同的 ExamRunner 路由与 full 深链接。
    expect(screen.getByTestId('paper-j01-full').textContent).toBe('听读连考')
    fireEvent.click(screen.getByTestId('paper-j01-full'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('j01')
    expect(seenExams.some(exam => exam === bundledById('j01'))).toBe(true)
    expect(probe()).toBe('/ielts/exam?paper=j01&section=full')
    fireEvent.click(screen.getByTestId('stub-runner-back'))
    expect(probe()).toBe('/ielts/exam')
    unmount()

    // 进行中的整卷快照（同卷）→「听读连考 · 继续」；已交卷 →「听读连考 · 查看解析」。
    globalThis.localStorage?.setItem('irl-exam-session-v2', JSON.stringify({
      version: 1, examId: 'j01', phase: 'running', stageIndex: 1,
      data: { listening: {}, reading: {}, writing: {} },
    }))
    const runningView = renderHome()
    expect(screen.getByTestId('paper-j01-full').textContent).toBe('听读连考 · 继续')
    expect(screen.getByTestId('paper-j01-full').getAttribute('data-progress')).toBe('running')
    runningView.unmount()

    globalThis.localStorage?.setItem('irl-exam-session-v2', JSON.stringify({
      version: 1, examId: 'j01', phase: 'finished', stageIndex: 1,
      data: { listening: {}, reading: {}, writing: {} },
    }))
    renderHome()
    expect(screen.getByTestId('paper-j01-full').textContent).toBe('听读连考 · 查看解析')
  })
})

describe('FullExamHome deep links', () => {
  it('opens the requested single section for a supported bundled paper id on mount', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome('/ielts/exam?paper=mlp24&section=reading')

    const sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('mlp24')
    expect(sectionPage.getAttribute('data-section')).toBe('reading')
    expect(document.documentElement.dataset.examActive).toBe('true')
    // 显式深链接优先：不走快照自动恢复。
    expect(loadSnapshotMock).not.toHaveBeenCalled()

    // 返回书架后不因 URL 参数未变而自动重开（参数已被清除）。
    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(probe()).toBe('/ielts/exam')
    expect(document.documentElement.dataset.examActive).toBeUndefined()
    await waitFor(() => expect(screen.queryByTestId('stub-paper-section')).toBeNull())
  })

  it('opens paired practice listening/reading deep links but ignores its writing deep link', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    const { unmount } = renderHome('/ielts/exam?paper=j01&section=reading')
    expect(screen.getByTestId('stub-paper-section').getAttribute('data-exam-id')).toBe('j01')
    expect(screen.getByTestId('stub-paper-section').getAttribute('data-section')).toBe('reading')
    expect(seenExams.some(exam => exam === bundledById('j01'))).toBe(true)
    unmount()

    loadSnapshotMock.mockClear()
    const writingView = renderHome('/ielts/exam?paper=j01&section=writing')
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
    writingView.unmount()
  })

  it('opens the trusted paired full deep link as listening+reading ExamRunner (no writing)', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome('/ielts/exam?paper=j01&section=full')

    const runner = screen.getByTestId('stub-runner')
    expect(runner.getAttribute('data-exam-id')).toBe('j01')
    expect(seenExams.some(exam => exam === bundledById('j01'))).toBe(true)
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    expect(loadSnapshotMock).not.toHaveBeenCalled()
  })

  it('restores the exact paired part from an index deep link on reload; out-of-range index falls back', () => {
    loadSnapshotMock.mockResolvedValue(null)
    const first = renderHome('/ielts/exam?paper=j01&section=listening&index=1')
    let sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('j01')
    expect(sectionPage.getAttribute('data-section')).toBe('listening')
    expect(sectionPage.getAttribute('data-initial-index')).toBe('1')
    first.unmount()

    // 越界 index 不冒充直达：仍打开该科，但不指定部分（由已存位置决定）。
    renderHome('/ielts/exam?paper=j01&section=listening&index=99')
    sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('j01')
    expect(sectionPage.getAttribute('data-initial-index')).toBe('')
  })

  it('opens the full ExamRunner for section=full deep links', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome('/ielts/exam?paper=c14-t1&section=full')

    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('c14-t1')
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
  })

  it('ignores deep links with an unknown paper id and falls back to the shelf with snapshot recovery intact', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome('/ielts/exam?paper=not-a-real-paper&section=reading')

    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
  })

  it('ignores deep links with an unsupported section', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome('/ielts/exam?paper=mlp24&section=speaking')

    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
  })
})

describe('FullExamHome snapshot recovery', () => {
  it('auto-resumes a running attempt of a bundled paper without wiping state', async () => {
    loadSnapshotMock.mockResolvedValue({
      attempts: [{ examId: 'c14-t1', status: 'running', title: 'fixture' }],
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('stub-runner')).toBeTruthy())
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('c14-t1')
    await waitFor(() => expect(document.documentElement.dataset.examActive).toBe('true'))
    // 绝不自动开另一张卷。
    expect(screen.queryByTestId('fex-start-long')).toBeNull()
  })

  it('auto-resumes a running quick-template attempt by its known id', async () => {
    loadSnapshotMock.mockResolvedValue({
      attempts: [{ examId: 'sample-c14-t1-template', status: 'running' }],
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('stub-runner')).toBeTruthy())
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('sample-c14-t1-template')
  })

  it('asks FullPaperImport to resume an unknown running id and never falls back to another exam', async () => {
    loadSnapshotMock.mockResolvedValue({
      attempts: [{ examId: 'user-imported-c12-t3', status: 'running' }],
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('fex-recover')).toBeTruthy())
    expect(screen.getByTestId('fex-recover').textContent).toContain('user-imported-c12-t3')
    expect(screen.getByTestId('stub-import').getAttribute('data-resume-id')).toBe('user-imported-c12-t3')
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    // 不自动开考：长卷整卷按钮仍在但未被触发，等待用户导入匹配卷。
    expect(screen.getByTestId('fex-start-long')).toBeTruthy()

    // 导入匹配套题后恢复运行，恢复提示随之撤销。
    fireEvent.click(screen.getByTestId('stub-import-select'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('imported-exam-fixture')
    expect(screen.queryByTestId('fex-recover')).toBeNull()
  })

  it('shows results on refresh for a finished snapshot of the long sample, and returning home does not re-loop', async () => {
    loadSnapshotMock.mockResolvedValue({
      version: 1,
      examId: 'original-coasts-01',
      phase: 'finished',
      stageIndex: 2,
      data: { listening: {}, reading: {}, writing: {} },
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('stub-runner')).toBeTruthy())
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('original-coasts-01')
    await waitFor(() => expect(document.documentElement.dataset.examActive).toBe('true'))

    // 返回选卷后回到首页，且不因快照仍为 finished 而再次自动挂载（防循环）；
    // 下一次开考由用户点击按钮触发，startExam 会清掉旧快照，允许干净开新卷。
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByTestId('stub-runner-back'))
    expect(screen.queryByTestId('stub-runner')).toBeNull()
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(probe()).toBe('/ielts/exam')
    expect(loadSnapshotMock).toHaveBeenCalledTimes(1)
  })

  it('asks FullPaperImport to recover a finished imported paper after reload', async () => {
    loadSnapshotMock.mockResolvedValue({
      version: 1,
      examId: 'user-imported-c12-t3',
      phase: 'finished',
      stageIndex: 2,
      data: { listening: {}, reading: {}, writing: {} },
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('fex-recover')).toBeTruthy())
    expect(screen.getByTestId('fex-recover').textContent).toContain('user-imported-c12-t3')
    expect(screen.getByTestId('stub-import').getAttribute('data-resume-id')).toBe('user-imported-c12-t3')
    expect(screen.queryByTestId('stub-runner')).toBeNull()
  })

  it('auto-resumes from the real conductor snapshot shape (version 1, phase running)', async () => {
    loadSnapshotMock.mockResolvedValue({
      version: 1,
      examId: 'original-coasts-01',
      phase: 'running',
      stageIndex: 1,
      data: { listening: {}, reading: {}, writing: {} },
    })
    renderHome()

    await waitFor(() => expect(screen.getByTestId('stub-runner')).toBeTruthy())
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('original-coasts-01')
    await waitFor(() => expect(document.documentElement.dataset.examActive).toBe('true'))
  })

  it('keeps the shelf usable when loadSnapshot rejects', async () => {
    loadSnapshotMock.mockRejectedValue(new Error('conductor unavailable'))
    renderHome()

    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.getByTestId('fex-start-long')).toBeTruthy()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
  })

  it('cleans up examActive signal when unmounted mid-exam', () => {
    loadSnapshotMock.mockResolvedValue(null)
    const onEvent = event => windowEvents.push(event.detail?.active)
    window.addEventListener('ielts-exam-active', onEvent)

    const { unmount } = renderHome()
    fireEvent.click(screen.getByTestId('fex-start-long'))
    expect(document.documentElement.dataset.examActive).toBe('true')

    unmount()
    expect(document.documentElement.dataset.examActive).toBeUndefined()
    expect(windowEvents.at(-1)).toBe(false)

    window.removeEventListener('ielts-exam-active', onEvent)
  })
})

describe('FullExamHome per-section progress (PaperSection single-section storage)', () => {
  it('labels unpractised / in-progress / review sections from irl-paper-single snapshots, with compact score', () => {
    loadSnapshotMock.mockResolvedValue(null)
    seedSingleSnapshot('c14-t1', 'listening', 'finished', { correct: 32, total: 40, items: [] })
    seedSingleSnapshot('c14-t1', 'reading', 'running', null)
    seedSingleSnapshot('c14-t1', 'writing', 'paused', null)
    seedSingleSnapshot('mlp24', 'reading', 'finished', [{ met: true }])
    renderHome()

    expect(screen.getByTestId('paper-c14-t1-listening').textContent).toContain('查看解析')
    expect(screen.getByTestId('paper-c14-t1-listening').textContent).toContain('32/40')
    expect(screen.getByTestId('paper-c14-t1-reading').textContent).toContain('继续')
    expect(screen.getByTestId('paper-c14-t1-writing').textContent).toContain('继续')
    // 写作无对错计数：只给查看解析，不伪造分数。
    expect(screen.getByTestId('paper-mlp24-reading').textContent).toContain('查看解析')
    expect(screen.getByTestId('paper-mlp24-listening').textContent).toContain('未练')
    expect(screen.getByTestId('paper-c13-t2-listening').textContent).toContain('未练')
  })

  it('does not label a different paper finished from a mismatched snapshot, and refreshes after return', () => {
    loadSnapshotMock.mockResolvedValue(null)
    // 键是 mlp24 但快照内 examId 是别套卷：绝不能标成已完成。
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:mlp24:listening',
      JSON.stringify({ version: 1, examId: 'c13-t2', section: 'listening', phase: 'finished', data: { answers: {} }, results: { correct: 40, total: 40 } }),
    )
    seedSingleSnapshot('mlp24', 'reading', 'running', null)
    renderHome()
    expect(screen.getByTestId('paper-mlp24-listening').textContent).toContain('未练')
    expect(screen.getByTestId('paper-mlp24-listening').textContent).not.toContain('查看解析')
    expect(screen.getByTestId('paper-mlp24-reading').textContent).toContain('继续')

    // 进入阅读单科后由 PaperSection 写入已交卷快照（此处模拟其落盘），返回书架应立刻显示解析与分数。
    fireEvent.click(screen.getByTestId('paper-mlp24-reading'))
    expect(screen.getByTestId('stub-paper-section')).toBeTruthy()
    seedSingleSnapshot('mlp24', 'reading', 'finished', { correct: 18, total: 40, items: [] })
    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(screen.getByTestId('paper-mlp24-reading').textContent).toContain('查看解析')
    expect(screen.getByTestId('paper-mlp24-reading').textContent).toContain('18/40')
  })

  it('labels standard full rows 整套开考 / 继续模考 / 查看整卷解析 from the read-only full snapshot', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    const runningPayload = JSON.stringify({
      version: 1, examId: 'c14-t1', phase: 'running', stageIndex: 1,
      data: { listening: {}, reading: {}, writing: {} },
    })
    globalThis.localStorage?.setItem('irl-exam-session-v2', runningPayload)
    const runningView = renderHome()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))

    const runningFull = screen.getByTestId('paper-c14-t1-full')
    expect(runningFull.textContent).toBe('继续模考')
    expect(runningFull.getAttribute('data-progress')).toBe('running')
    // 其它标准卷与精选连考不被同键快照误标，既有选择器保持不变。
    expect(screen.getByTestId('paper-c14-t2-full').textContent).toBe('整套开考')
    expect(screen.getByTestId('paper-c14-t2-full').getAttribute('data-progress')).toBe('none')
    expect(screen.getByTestId('paper-j01-full').textContent).toBe('听读连考')
    expect(screen.getByTestId('paper-j01-full').getAttribute('data-progress')).toBe('none')
    expect(globalThis.localStorage?.getItem('irl-exam-session-v2')).toBe(runningPayload)
    runningView.unmount()

    loadSnapshotMock.mockClear()
    const finishedPayload = JSON.stringify({
      version: 1, examId: 'c14-t1', phase: 'finished', stageIndex: 2,
      data: { listening: {}, reading: {}, writing: {} },
    })
    globalThis.localStorage?.setItem('irl-exam-session-v2', finishedPayload)
    renderHome()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))
    const finishedFull = screen.getByTestId('paper-c14-t1-full')
    expect(finishedFull.textContent).toBe('查看整卷解析')
    expect(finishedFull.getAttribute('data-progress')).toBe('finished')
    expect(globalThis.localStorage?.getItem('irl-exam-session-v2')).toBe(finishedPayload)

    // 保留既有整卷选择器：点击后仍进 ExamRunner，不因文案变化而改变路由。
    fireEvent.click(finishedFull)
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('c14-t1')
    expect(probe()).toBe('/ielts/exam?paper=c14-t1&section=full')
  })

  it('labels the original long full row from the same snapshot while keeping legacy selectors', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    const payload = JSON.stringify({
      version: 1, examId: 'original-coasts-01', phase: 'running', stageIndex: 1,
      data: { listening: {}, reading: {}, writing: {} },
    })
    globalThis.localStorage?.setItem('irl-exam-session-v2', payload)
    renderHome()
    await waitFor(() => expect(loadSnapshotMock).toHaveBeenCalledTimes(1))

    const longFull = screen.getByTestId('fex-start-long')
    expect(longFull.textContent).toBe('继续模考')
    expect(longFull.getAttribute('data-progress')).toBe('running')
    expect(screen.getByTestId('paper-original-coasts-01-full')).toBeTruthy()
    expect(screen.getByTestId('fex-start-full')).toBeTruthy()
    expect(globalThis.localStorage?.getItem('irl-exam-session-v2')).toBe(payload)
  })

  it('keeps secondary import inside a compact details element while the import select still works', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()
    const slot = screen.getByTestId('fex-import-slot')
    expect(slot.querySelector('details')).toBeTruthy()
    expect(slot.querySelector('summary')?.textContent).toContain('本地导入')
    expect(screen.getByTestId('stub-import').closest('details')).toBeTruthy()
    fireEvent.click(screen.getByTestId('stub-import-select'))
    expect(screen.getByTestId('stub-runner').getAttribute('data-exam-id')).toBe('imported-exam-fixture')
  })
})

describe('FullExamHome 分篇练习 tab (LocalUnitPicker integration)', () => {
  it('exposes units + each paired part, searches by Chinese/English titles and filters by section', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()
    fireEvent.click(screen.getByTestId('fex-book-tab-units'))

    expect(screen.getByTestId('local-unit-picker')).toBeTruthy()
    expect(screen.queryByTestId('paper-row-c14-t1')).toBeNull()
    expect(screen.queryByTestId('paper-row-original-coasts-01')).toBeNull()
    // 目录计数：2 篇按篇 + 精选听读 4 听力部分 + 3 阅读篇 = 9；整卷计数不含按篇。
    expect(screen.getByTestId('local-unit-count').textContent).toContain('9')
    expect(screen.getByTestId('local-unit-p111111111111-listening-0').textContent).toContain('气候')
    expect(screen.getByTestId('local-unit-p111111111111-listening-0').textContent).toContain('Synthetic Listening Climate Unit')
    expect(screen.getByTestId('local-unit-p222222222222-reading-0').textContent).toContain('洋流')
    expect(screen.getByTestId('local-unit-j01-listening-1').textContent).toContain('Paired Source Two')

    // 中文题名搜索（titleCn 别名）只命中对应按篇。
    fireEvent.change(screen.getByTestId('local-unit-search'), { target: { value: '洋流' } })
    expect(screen.getByTestId('local-unit-count').textContent).toContain('1')
    expect(screen.queryByTestId('local-unit-p111111111111-listening-0')).toBeNull()
    // 清除搜索恢复全部目录。
    fireEvent.click(screen.getByTestId('local-unit-clear-search'))
    expect(screen.getByTestId('local-unit-count').textContent).toContain('9')

    // 按科筛选：阅读只剩按篇阅读 1 + 精选阅读 3。
    fireEvent.click(screen.getByTestId('local-unit-section-reading'))
    expect(screen.getByTestId('local-unit-count').textContent).toContain('4')
    expect(screen.queryByTestId('local-unit-p111111111111-listening-0')).toBeNull()
    expect(screen.getByTestId('local-unit-p222222222222-reading-0')).toBeTruthy()
  })

  it('opens a unit at index 0 and a paired part at its zero-based index via PaperSection initialIndex', () => {
    loadSnapshotMock.mockResolvedValue(null)
    renderHome()
    fireEvent.click(screen.getByTestId('fex-book-tab-units'))

    fireEvent.click(screen.getByTestId('local-unit-j01-listening-1'))
    let sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('j01')
    expect(sectionPage.getAttribute('data-section')).toBe('listening')
    expect(sectionPage.getAttribute('data-initial-index')).toBe('1')
    // 直达下标写入 URL：刷新后仍精确落到该部分；返回时三参一并清除。
    expect(probe()).toBe('/ielts/exam?paper=j01&section=listening&index=1')
    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(probe()).toBe('/ielts/exam')

    fireEvent.click(screen.getByTestId('fex-book-tab-units'))
    fireEvent.click(screen.getByTestId('local-unit-p111111111111-listening-0'))
    sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('p111111111111')
    expect(sectionPage.getAttribute('data-section')).toBe('listening')
    expect(sectionPage.getAttribute('data-initial-index')).toBe('0')
    expect(seenExams.some(exam => exam === UNIT_PAPERS[0])).toBe(true)
    expect(probe()).toBe('/ielts/exam?paper=p111111111111&section=listening&index=0')
    expect(BUNDLED_PAPERS.some(paper => paper.id === 'p111111111111')).toBe(false)
  })

  it('shows paired slice progress with its actual score on return and reload, ignoring the whole parent key', () => {
    loadSnapshotMock.mockResolvedValue(null)
    const first = renderHome()
    fireEvent.click(screen.getByTestId('fex-book-tab-units'))
    fireEvent.change(screen.getByTestId('local-unit-search'), { target: { value: 'Paired Listening Part Two' } })
    expect(screen.getByTestId('local-unit-count').textContent).toContain('1')
    expect(screen.queryByTestId('local-unit-pagination')).toBeNull()
    const row = screen.getByTestId('local-unit-j01-listening-1')
    expect(row.textContent).toContain('Paired Source Two')
    expect(row.textContent).not.toMatch(/\bready\b/i)

    fireEvent.click(row)
    expect(screen.getByTestId('stub-paper-section').getAttribute('data-initial-index')).toBe('1')
    expect(probe()).toBe('/ielts/exam?paper=j01&section=listening&index=1')
    // 模拟 PaperSection 交卷落盘：分篇键按 zero-based initialIndex 记实际分数。
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j01:listening',
      JSON.stringify({
        version: 1, examId: 'j01', section: 'listening', phase: 'finished',
        data: { answers: {} }, results: { correct: 40, total: 40 },
      }),
    )
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j01:listening:slice1',
      JSON.stringify({
        version: 1, examId: 'j01', section: 'listening', sliceIndex: 1, phase: 'finished',
        data: { answers: {} }, results: { correct: 2, total: 10 },
      }),
    )
    fireEvent.click(screen.getByTestId('stub-section-back'))
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.getByTestId('local-unit-action-j01-listening-1').textContent).toBe('查看解析·2/10')
    expect(screen.getByTestId('local-unit-action-j01-listening-0').textContent).toBe('开始练习')
    first.unmount()

    // 刷新后回到书架并重新进入分篇练习：同一 slice 键仍显示实际分数，不回落整卷 40/40。
    renderHome()
    fireEvent.click(screen.getByTestId('fex-book-tab-units'))
    expect(screen.getByTestId('local-unit-action-j01-listening-1').textContent).toBe('查看解析·2/10')
    expect(screen.getByTestId('local-unit-action-j01-listening-0').textContent).toBe('开始练习')
    expect(screen.queryByTestId('local-unit-pagination')).toBeNull()
  })

  it('resolves unit deep links through getBundledPaper and rejects the wrong unit section', async () => {
    loadSnapshotMock.mockResolvedValue(null)
    const first = renderHome('/ielts/exam?paper=p222222222222&section=reading')
    let sectionPage = screen.getByTestId('stub-paper-section')
    expect(sectionPage.getAttribute('data-exam-id')).toBe('p222222222222')
    expect(sectionPage.getAttribute('data-section')).toBe('reading')
    expect(sectionPage.getAttribute('data-initial-index')).toBe('0')
    first.unmount()

    renderHome('/ielts/exam?paper=p222222222222&section=listening')
    expect(screen.getByTestId('fex-home')).toBeTruthy()
    expect(screen.queryByTestId('stub-paper-section')).toBeNull()
  })
})
