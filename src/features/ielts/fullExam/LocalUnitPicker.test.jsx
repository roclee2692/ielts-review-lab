// LocalUnitPicker 隔离测试：全部合成夹具（400 篇目录亦为程序生成），不读真实试卷。
// 仅验证本组件契约：实际按篇 + 精选逐部分枚举、标题多语别名搜索、科别/Part 筛选、
// 分页限行、点击回调携带父卷与零基 initialIndex、无真实题目的候选绝不占行。
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./paperLibrary.js', () => ({
  BUNDLED_PAPERS: [],
  UNIT_PAPERS: [],
  getBundledPaper: () => null,
  isBundledPaper: () => false,
}))

import LocalUnitPicker from './LocalUnitPicker.jsx'

const qs = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i + 1}` }))

function makeListeningUnit(n, extra = {}) {
  const id = `p${String(n).padStart(12, '0')}`
  return {
    id,
    kind: 'unit',
    section: 'listening',
    title: `Catalog Unit ${n}`,
    subtitle: `Catalog Source Detail ${n}`,
    source: 'fixture-source',
    originLabel: '按篇练习',
    isSyntheticSample: false,
    durationMinutes: { listening: 10 },
    audioManifest: { reviewSeconds: 120, parts: [{ part: 1, file: `${id}/part1.mp3`, durationSec: 60 }] },
    listening: {
      totalQuestions: 10,
      parts: [{
        part: 1,
        originalPart: ((n - 1) % 4) + 1,
        title: `Material Title ${n}`,
        questions: qs(`u${n}`, 10),
      }],
    },
    ...extra,
  }
}

function makeReadingUnit(n, extra = {}) {
  const id = `p${String(n + 500).padStart(12, '0')}`
  return {
    id,
    kind: 'unit',
    section: 'reading',
    title: `Reading Unit ${n}`,
    source: 'fixture-source',
    originLabel: '按篇练习',
    isSyntheticSample: false,
    durationMinutes: { reading: 20 },
    reading: {
      totalQuestions: 12,
      passages: [{
        part: 1,
        originalPart: ((n - 1) % 3) + 1,
        title: `Reading Material ${n}`,
        questions: qs(`r${n}`, 12),
      }],
    },
    ...extra,
  }
}

const pairedPaper = {
  id: 'j02',
  kind: 'paired',
  title: '精选听读 02',
  source: 'fixture-source',
  originLabel: '精选听读',
  isSyntheticSample: false,
  durationMinutes: { listening: 30, reading: 60 },
  listening: {
    totalQuestions: 40,
    parts: [1, 2].map(part => ({
      part,
      title: `Paired Part ${part} Material`,
      ...(part === 2 ? { sourceTitle: 'Paired Second Source', titleCn: '精选之二', topic: 'paired-topic' } : {}),
      questions: qs(`j02-l${part}`, 10),
    })),
  },
  reading: {
    totalQuestions: 40,
    passages: [{
      part: 1,
      title: 'Paired Reading Material',
      originalTitle: 'Paired Reading Original',
      questions: qs('j02-r1', 13),
    }],
  },
}

const fullPaperFixture = {
  id: 'c99-t1',
  title: 'Fixture Full Paper',
  source: 'fixture-source',
  originLabel: '第三方整理',
  book: 99,
  test: 1,
  isSyntheticSample: false,
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  listening: { totalQuestions: 40, parts: [{ part: 1, title: 'Should Not Enumerate', questions: qs('f', 10) }] },
  reading: { totalQuestions: 40, passages: [{ part: 1, title: 'Full Passage', questions: qs('fr', 13) }] },
  writing: { task1: {}, task2: {} },
}

afterEach(() => {
  cleanup()
  try { globalThis.localStorage?.clear() } catch { /* 无存储环境忽略 */ }
})

describe('LocalUnitPicker catalogue', () => {
  it('enumerates real units plus each paired part, and never presents unvalidated candidates', () => {
    const validListening = makeListeningUnit(1)
    const validReading = makeReadingUnit(1)
    const titleOnly = { id: 'p999999999999', kind: 'unit', section: 'listening', title: 'Title Only Fixture' }
    const emptyParts = {
      ...makeListeningUnit(2),
      id: 'p888888888888',
      listening: { totalQuestions: 10, parts: [] },
    }
    render(
      <LocalUnitPicker
        units={[validListening, validReading, titleOnly, emptyParts]}
        pairedPapers={[pairedPaper, fullPaperFixture]}
        onOpen={() => {}}
      />,
    )

    // 2 篇有效按篇 + 精选听力 2 部分 + 精选阅读 1 篇 = 5；空候选与整卷绝不占行。
    expect(screen.getByTestId('local-unit-count').textContent).toContain('5')
    expect(screen.getByTestId(`local-unit-${validListening.id}-listening-0`)).toBeTruthy()
    expect(screen.getByTestId(`local-unit-${validReading.id}-reading-0`)).toBeTruthy()
    expect(screen.getByTestId('local-unit-j02-listening-1')).toBeTruthy()
    expect(screen.getByTestId('local-unit-j02-reading-0')).toBeTruthy()
    expect(screen.queryByTestId('local-unit-p999999999999-listening-0')).toBeNull()
    expect(screen.queryByTestId('local-unit-p888888888888-listening-0')).toBeNull()
    expect(screen.queryByTestId('local-unit-c99-t1-listening-0')).toBeNull()
  })

  it('searches English, Chinese and alias titles, clears search, and filters by section and Part', () => {
    const climate = makeListeningUnit(3, {
      listening: {
        totalQuestions: 10,
        parts: [{
          part: 1,
          originalPart: 2,
          title: 'Climate Material',
          sourceTitle: 'Climate Original Title',
          titleCn: '气候材料',
          topic: 'climate',
          questions: qs('climate', 10),
        }],
      },
    })
    const ocean = makeReadingUnit(3, {
      reading: {
        totalQuestions: 12,
        passages: [{
          part: 1,
          originalPart: 1,
          title: 'Ocean Material',
          originalTitle: 'Ocean Original',
          titleCn: '海洋材料',
          questions: qs('ocean', 12),
        }],
      },
    })
    render(<LocalUnitPicker units={[climate, ocean]} pairedPapers={[pairedPaper]} onOpen={() => {}} />)

    // 中文别名（titleCn）与英文别名（sourceTitle / originalTitle）都应命中。
    fireEvent.change(screen.getByTestId('local-unit-search'), { target: { value: '气候' } })
    expect(screen.getByTestId('local-unit-count').textContent).toContain('1')
    expect(screen.getByTestId(`local-unit-${climate.id}-listening-0`)).toBeTruthy()
    expect(screen.queryByTestId(`local-unit-${ocean.id}-reading-0`)).toBeNull()

    fireEvent.click(screen.getByTestId('local-unit-clear-search'))
    fireEvent.change(screen.getByTestId('local-unit-search'), { target: { value: 'Paired Second Source' } })
    expect(screen.getByTestId('local-unit-count').textContent).toContain('1')
    expect(screen.getByTestId('local-unit-j02-listening-1')).toBeTruthy()

    fireEvent.click(screen.getByTestId('local-unit-clear-search'))
    fireEvent.click(screen.getByTestId('local-unit-section-reading'))
    expect(screen.queryByTestId(`local-unit-${climate.id}-listening-0`)).toBeNull()
    expect(screen.getByTestId(`local-unit-${ocean.id}-reading-0`)).toBeTruthy()
    expect(screen.getByTestId('local-unit-j02-reading-0')).toBeTruthy()

    // Part 筛选：听力 Part 2 只留原 Part 为 2 的听力材料（按篇 originalPart 与精选第 2 部分）。
    fireEvent.click(screen.getByTestId('local-unit-section-all'))
    fireEvent.change(screen.getByTestId('local-unit-part-filter'), { target: { value: 'listening-2' } })
    expect(screen.getByTestId('local-unit-count').textContent).toContain('2')
    expect(screen.getByTestId(`local-unit-${climate.id}-listening-0`)).toBeTruthy()
    expect(screen.getByTestId('local-unit-j02-listening-1')).toBeTruthy()
    expect(screen.queryByTestId(`local-unit-${ocean.id}-reading-0`)).toBeNull()
  })

  it('keeps a 400-item catalogue paginated to 30 rows per page', () => {
    const units = Array.from({ length: 400 }, (_, i) => makeListeningUnit(i + 1))
    render(<LocalUnitPicker units={units} pairedPapers={[]} onOpen={() => {}} />)

    expect(screen.getByTestId('local-unit-count').textContent).toContain('400')
    expect(screen.getAllByTestId(/^local-unit-p\d+-/).length).toBe(30)
    expect(screen.getByTestId('local-unit-page').textContent).toContain('第 1 / 14 页')
    expect(screen.getByTestId('local-unit-prev-page')).toHaveProperty('disabled', true)

    fireEvent.click(screen.getByTestId('local-unit-next-page'))
    expect(screen.getByTestId('local-unit-page').textContent).toContain('第 2 / 14 页')
    expect(screen.getAllByTestId(/^local-unit-p\d+-/).length).toBe(30)
    expect(screen.getByTestId(`local-unit-${units[30].id}-listening-0`)).toBeTruthy()
    expect(screen.queryByTestId(`local-unit-${units[0].id}-listening-0`)).toBeNull()

    fireEvent.click(screen.getByTestId('local-unit-prev-page'))
    expect(screen.getByTestId('local-unit-page').textContent).toContain('第 1 / 14 页')

    // 搜索后回到第一页且计数为筛选结果；单页结果不再显示分页器。
    fireEvent.click(screen.getByTestId('local-unit-next-page'))
    fireEvent.change(screen.getByTestId('local-unit-search'), { target: { value: 'Catalog Unit 400' } })
    expect(screen.getByTestId('local-unit-count').textContent).toContain('1')
    expect(screen.getByTestId(`local-unit-${units[399].id}-listening-0`)).toBeTruthy()
    expect(screen.queryByTestId('local-unit-pagination')).toBeNull()
    expect(screen.queryByTestId('local-unit-page')).toBeNull()
    expect(screen.queryByTestId('local-unit-prev-page')).toBeNull()
    expect(screen.queryByTestId('local-unit-next-page')).toBeNull()
  })

  it('reports parent exam, section and zero-based initialIndex on open', () => {
    const onOpen = vi.fn()
    const unit = makeReadingUnit(7)
    render(<LocalUnitPicker units={[unit]} pairedPapers={[pairedPaper]} onOpen={onOpen} />)

    fireEvent.click(screen.getByTestId('local-unit-j02-listening-1'))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({
      exam: pairedPaper,
      section: 'listening',
      initialIndex: 1,
    }))

    // 行右侧直接动作本身也可点击打开同一目标。
    onOpen.mockClear()
    fireEvent.click(screen.getByTestId('local-unit-action-j02-listening-1'))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({
      exam: pairedPaper,
      section: 'listening',
      initialIndex: 1,
    }))

    onOpen.mockClear()
    fireEvent.click(screen.getByTestId(`local-unit-${unit.id}-reading-0`))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({
      exam: unit,
      section: 'reading',
      initialIndex: 0,
    }))
  })

  it('annotates standalone units from their whole-section key with direct action labels', () => {
    const unit = makeReadingUnit(11)
    globalThis.localStorage?.setItem(
      `irl-paper-single:v1:${unit.id}:reading`,
      JSON.stringify({
        version: 1, examId: unit.id, section: 'reading', phase: 'finished',
        data: { answers: {} }, results: { correct: 9, total: 12 },
      }),
    )
    // 按篇不从 slice 键取值：同 id 的 slice0 快照不参与按篇显示。
    globalThis.localStorage?.setItem(
      `irl-paper-single:v1:${unit.id}:reading:slice0`,
      JSON.stringify({
        version: 1, examId: unit.id, section: 'reading', sliceIndex: 0, phase: 'finished',
        data: { answers: {} }, results: { correct: 1, total: 12 },
      }),
    )
    render(<LocalUnitPicker units={[unit]} onOpen={() => {}} />)
    const row = screen.getByTestId(`local-unit-${unit.id}-reading-0`)
    expect(row.getAttribute('data-progress')).toBe('finished')
    expect(row.textContent).toContain(unit.title)
    expect(screen.getByTestId(`local-unit-action-${unit.id}-reading-0`).textContent).toBe('查看解析·9/12')
    expect(row.textContent).not.toContain('完成')
  })

  it('reads paired progress strictly from slice<initialIndex>, never falling back to the whole parent key', () => {
    // 整卷单科键即便已有满分，也绝不标到任何精选逐部分行。
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j02:listening',
      JSON.stringify({
        version: 1, examId: 'j02', section: 'listening', phase: 'finished',
        data: { answers: {} }, results: { correct: 40, total: 40 },
      }),
    )
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j02:reading',
      JSON.stringify({
        version: 1, examId: 'j02', section: 'reading', phase: 'finished',
        data: { answers: {} }, results: { correct: 40, total: 40 },
      }),
    )
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j02:listening:slice0',
      JSON.stringify({
        version: 1, examId: 'j02', section: 'listening', sliceIndex: 0, phase: 'paused',
        data: { answers: {} }, results: null,
      }),
    )
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j02:listening:slice1',
      JSON.stringify({
        version: 1, examId: 'j02', section: 'listening', sliceIndex: 1, phase: 'finished',
        data: { answers: {} }, results: { correct: 2, total: 10 },
      }),
    )
    // slice 键内容若与键下标不符（slice0 却写 sliceIndex:1）按无进度处理。
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j02:reading:slice0',
      JSON.stringify({
        version: 1, examId: 'j02', section: 'reading', sliceIndex: 1, phase: 'finished',
        data: { answers: {} }, results: { correct: 9, total: 13 },
      }),
    )
    const first = render(<LocalUnitPicker units={[]} pairedPapers={[pairedPaper]} onOpen={() => {}} />)
    expect(screen.getByTestId('local-unit-j02-listening-0').getAttribute('data-progress')).toBe('running')
    expect(screen.getByTestId('local-unit-action-j02-listening-0').textContent).toBe('继续')
    expect(screen.getByTestId('local-unit-j02-listening-1').getAttribute('data-progress')).toBe('finished')
    expect(screen.getByTestId('local-unit-action-j02-listening-1').textContent).toBe('查看解析·2/10')
    expect(screen.getByTestId('local-unit-j02-reading-0').getAttribute('data-progress')).toBe('none')
    expect(screen.getByTestId('local-unit-action-j02-reading-0').textContent).toBe('开始练习')
    first.unmount()

    // 重载后仍按各自 slice 键展示最新真实分数（不串用整卷 40/40）。
    globalThis.localStorage?.setItem(
      'irl-paper-single:v1:j02:listening:slice1',
      JSON.stringify({
        version: 1, examId: 'j02', section: 'listening', sliceIndex: 1, phase: 'finished',
        data: { answers: {} }, results: { correct: 8, total: 10 },
      }),
    )
    render(<LocalUnitPicker units={[]} pairedPapers={[pairedPaper]} onOpen={() => {}} />)
    expect(screen.getByTestId('local-unit-action-j02-listening-1').textContent).toBe('查看解析·8/10')
    expect(screen.getByTestId('local-unit-j02-listening-1').textContent).not.toContain('40/40')
  })

  it('shows 开始练习 / 继续 / 查看解析·score actions per row, keeps titles, strips qualityType and hides single-page pager', () => {
    const freshUnit = makeReadingUnit(21)
    const runningUnit = makeListeningUnit(22)
    const scoredUnit = makeListeningUnit(23)
    const unscoredUnit = makeReadingUnit(24)
    scoredUnit.listening.parts[0].qualityType = 'ready'
    const readyPaired = {
      ...pairedPaper,
      listening: {
        ...pairedPaper.listening,
        parts: pairedPaper.listening.parts.map(part => ({ ...part, qualityType: 'ready' })),
      },
    }
    globalThis.localStorage?.setItem(
      `irl-paper-single:v1:${runningUnit.id}:listening`,
      JSON.stringify({
        version: 1, examId: runningUnit.id, section: 'listening', phase: 'running',
        data: {}, results: null,
      }),
    )
    globalThis.localStorage?.setItem(
      `irl-paper-single:v1:${scoredUnit.id}:listening`,
      JSON.stringify({
        version: 1, examId: scoredUnit.id, section: 'listening', phase: 'finished',
        data: {}, results: { correct: 2, total: 10 },
      }),
    )
    globalThis.localStorage?.setItem(
      `irl-paper-single:v1:${unscoredUnit.id}:reading`,
      JSON.stringify({
        version: 1, examId: unscoredUnit.id, section: 'reading', phase: 'finished',
        data: {}, results: null,
      }),
    )
    render(
      <LocalUnitPicker
        units={[freshUnit, runningUnit, scoredUnit, unscoredUnit]}
        pairedPapers={[readyPaired]}
        onOpen={() => {}}
      />,
    )

    const expectAction = (entryId, section, index, label, state) => {
      const row = screen.getByTestId(`local-unit-${entryId}-${section}-${index}`)
      expect(row.getAttribute('data-progress')).toBe(state)
      const action = screen.getByTestId(`local-unit-action-${entryId}-${section}-${index}`)
      expect(action.textContent).toBe(label)
      expect(row.textContent).toContain(label)
      return row
    }
    expectAction(freshUnit.id, 'reading', 0, '开始练习', 'none')
    expectAction(runningUnit.id, 'listening', 0, '继续', 'running')
    const scoredRow = expectAction(scoredUnit.id, 'listening', 0, '查看解析·2/10', 'finished')
    expectAction(unscoredUnit.id, 'reading', 0, '查看解析', 'finished')
    expectAction('j02', 'listening', 1, '开始练习', 'none')

    // 有用标题保留，原始 qualityType 不进入可见文本也不参与搜索。
    expect(scoredRow.textContent).toContain(scoredUnit.title)
    expect(scoredRow.textContent).toContain('Material Title 23')
    expect(screen.getByTestId('local-unit-j02-listening-1').textContent).toContain('Paired Second Source')
    expect(screen.getByTestId('local-unit-picker').textContent).not.toMatch(/\bready\b/i)
    expect(screen.queryByTestId('local-unit-pagination')).toBeNull()

    fireEvent.change(screen.getByTestId('local-unit-search'), { target: { value: 'ready' } })
    expect(screen.getByTestId('local-unit-count').textContent).toContain('0')
    expect(screen.getByTestId('local-unit-empty')).toBeTruthy()
    expect(screen.queryByTestId('local-unit-pagination')).toBeNull()
  })

  it('shows an honest empty state when nothing matches', () => {
    render(<LocalUnitPicker units={[makeListeningUnit(9)]} pairedPapers={[]} onOpen={() => {}} />)
    fireEvent.change(screen.getByTestId('local-unit-search'), { target: { value: '不存在的合成词条zzz' } })
    expect(screen.getByTestId('local-unit-empty')).toBeTruthy()
    expect(screen.getByTestId('local-unit-count').textContent).toContain('0')
  })
})
