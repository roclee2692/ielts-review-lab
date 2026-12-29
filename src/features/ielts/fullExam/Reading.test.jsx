// Reading 阶段组件的聚焦测试（fullExam/，自 web 原型移植并按本仓库样卷调整）。
// 样卷统一引用 ../cambridge/c14t1Sample.js 的 C14_T1_SAMPLE_EXAM（不再拷贝 sample.js）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import Reading from './Reading.jsx'
import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'

// —— 合成小型样卷：3 篇 × 12 题，覆盖全部常见题型 ——
// 注意：文章正文刻意避开任何 key 词，便于断言「不泄漏答案」。
const P1 = {
  part: 1,
  section: 'R1',
  title: 'Sample Passage One',
  passage: [
    'A   Alpha text describes coastal structures beside an estuary channel.',
    'B   Beta text explains how workers scheduled their shifts across the week.',
    'C   Gamma text records how walls were repaired in the medieval period.',
  ].join('\n\n'),
  questions: [
    { id: 'q1', number: 1, type: 'gap', prompt: 'Water sat behind a stone ______.', instruction: 'ONE WORD ONLY', key: 'causeway', explanation: 'SECRET-LEAK-1' },
    { id: 'q2', number: 2, type: 'tfng', prompt: 'Gates closed by themselves.', key: 'TRUE', explanation: 'SECRET-LEAK-2' },
    { id: 'q3', number: 3, type: 'tfng', prompt: 'Workers earned high wages.', key: 'NOT GIVEN', explanation: 'SECRET-LEAK-3' },
    { id: 'q4', number: 4, type: 'matching', prompt: 'Why two nearby sites differed', options: ['A', 'B', 'C'], instruction: 'Which paragraph contains the information?', key: 'A', explanation: 'SECRET-LEAK-4' },
    { id: 'q5', number: 5, type: 'gap', prompt: 'Walls were repaired with lime ______.', key: 'mortar', explanation: 'SECRET-LEAK-5' },
  ],
}
const P2 = {
  part: 2,
  section: 'R2',
  title: 'Sample Passage Two',
  passage: 'A   Delta text about fog collectors in dry coastal regions.\n\nB   Epsilon text about maintenance costs in mountain villages.',
  questions: [
    { id: 'q6', number: 6, type: 'mcq', prompt: 'What happened to early nets?', options: ['A. Wind tore them', 'B. Buyers refused them', 'C. Rivers flooded them', 'D. Insects ate them'], key: 'A', explanation: 'SECRET-LEAK-6' },
    { id: 'q7', number: 7, type: 'mcq-multi', prompt: 'Which TWO repairs were needed?', options: ['A. New guy ropes', 'B. Painted frames', 'C. Longer troughs', 'D. Steel meshes', 'E. Wider gates'], key: 'A,D', explanation: 'SECRET-LEAK-7' },
    { id: 'q8', number: 8, type: 'gap', prompt: 'Villages kept tools in a shared ______.', key: 'shed', explanation: 'SECRET-LEAK-8' },
  ],
}
const P3 = {
  part: 3,
  section: 'R3',
  title: 'Sample Passage Three',
  passage: 'A   Zeta text about newsroom metrics and reader behaviour.\n\nB   Eta text about survey limitations online.',
  questions: [
    { id: 'q9', number: 9, type: 'ynng', prompt: 'The writer thinks single metrics mislead.', key: 'YES', explanation: 'SECRET-LEAK-9' },
    { id: 'q10', number: 10, type: 'ynng', prompt: 'Local guides earn more than national news.', key: 'NOT GIVEN', explanation: 'SECRET-LEAK-10' },
    { id: 'q11', number: 11, type: 'matching', prompt: 'Dwell time may reward confusion', options: ['A. Hannah L.', 'B. Dev P.', 'C. Nadia O.', 'D. Tomas N.'], instruction: 'Match each statement with the correct researcher.', key: 'B', explanation: 'SECRET-LEAK-11' },
    { id: 'q12', number: 12, type: 'gap', prompt: 'Headlines drifted toward ______.', key: 'ambiguity', explanation: 'SECRET-LEAK-12' },
  ],
}
const EXAM = { reading: { passages: [P1, P2, P3], totalQuestions: 12 } }

// 迷你持久层：模拟外壳的同步浅合并 patch。
function Harness({ initialData = {}, ...props }) {
  const [state, setState] = useState(initialData)
  const patch = (partial) => setState((s) => ({ ...s, ...partial }))
  return (
    <div style={{ height: 600 }}>
      <Reading exam={props.exam ?? EXAM} data={state} patch={patch} strict={props.strict}
        paused={props.paused} remaining={props.remaining} onComplete={props.onComplete} />
    </div>
  )
}

const proseTextNodes = (root) =>
  Array.from(root.querySelectorAll('.rx-prose span, .rx-prose mark'))
    .flatMap((el) => Array.from(el.childNodes).filter((n) => n.nodeType === 3))

// 跨文本节点构造 [start, end] 字符偏移选区（高亮被分段后依然可用）。
function selectRange(container, start, end) {
  const nodes = proseTextNodes(container)
  const range = document.createRange()
  let acc = 0
  let started = false
  for (const tn of nodes) {
    const len = tn.textContent.length
    if (!started && start < acc + len) {
      range.setStart(tn, start - acc)
      started = true
    }
    if (started) {
      if (end <= acc + len) {
        range.setEnd(tn, end - acc)
        break
      }
    }
    acc += len
  }
  const sel = window.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
  fireEvent.mouseUp(container.querySelector('.rx-prose'))
}

// jsdom 没有 scrollIntoView：记录调用目标，便于断言跳题定位到正确的题。
const originalScrollIntoView = Element.prototype.scrollIntoView

afterEach(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView
})

describe('exam Reading stage', () => {
  it('renders three passage tabs and only the current passage numbers', () => {
    const { container } = render(<Harness />)
    expect(screen.getAllByText(/^Passage \d/)).toHaveLength(3)
    // Only passage 1 (5 questions) numbers are in the slim footer; inactive
    // passages stay visible as compact "Passage n · a/b" buttons.
    expect(container.querySelectorAll('.rx-num')).toHaveLength(5)
    expect(screen.getByText('Passage 2 · 0/3')).toBeTruthy()
    expect(screen.getByText('Passage 3 · 0/4')).toBeTruthy()
    expect(screen.queryByLabelText('Question 6, not answered')).toBeNull()
    expect(screen.getByText(/Answered 0\/12/)).toBeTruthy()
    expect(screen.getByText('Reading · Passage 1 of 3')).toBeTruthy()
    fireEvent.click(screen.getByText('Passage 2 · 0/3'))
    expect(container.querySelectorAll('.rx-num')).toHaveLength(3)
    expect(screen.getByLabelText('Question 6, not answered')).toBeTruthy()
  })

  it('records gap answers and merges without dropping sibling fields', () => {
    render(<Harness initialData={{ answers: { q5: 'mortar' }, flags: { q2: true } }} />)
    const input = screen.getByLabelText('Answer 1')
    fireEvent.change(input, { target: { value: 'dam' } })
    expect(input.value).toBe('dam')
    // 浅合并后兄弟字段仍在
    expect(screen.getByText(/Answered 2\/12/)).toBeTruthy()
    expect(screen.getByLabelText('Flag question 2').getAttribute('aria-pressed')).toBe('true')
  })

  it('tfng radios select one option per question', () => {
    const { container } = render(<Harness />)
    const block = container.querySelector('#rxq-q2')
    const radio = within(block).getByLabelText('TRUE')
    fireEvent.click(radio)
    expect(radio.checked).toBe(true)
    expect(radio.closest('label').className).toContain('rx-picked')
  })

  it('mcq-multi toggles letters on and off', () => {
    const { container } = render(<Harness />)
    fireEvent.click(screen.getByText(/^Passage 2 ·/)) // q7 在第二篇
    const block = container.querySelector('#rxq-q7')
    const a = within(block).getByLabelText('A. New guy ropes')
    const d = within(block).getByLabelText('D. Steel meshes')
    fireEvent.click(a)
    fireEvent.click(d)
    expect(a.checked).toBe(true)
    expect(d.checked).toBe(true)
    fireEvent.click(a)
    expect(a.checked).toBe(false)
    expect(d.checked).toBe(true)
  })

  it('toggles review flags by button and Alt+F on the focused question', () => {
    const { container } = render(<Harness />)
    const flag1 = screen.getByLabelText('Flag question 1')
    fireEvent.click(flag1)
    expect(flag1.getAttribute('aria-pressed')).toBe('true')
    expect(flag1.textContent).toBe('★')
    // Alt+F 作用于最近聚焦的题（radio 输入可聚焦）
    within(container.querySelector('#rxq-q2')).getByLabelText('FALSE').focus()
    fireEvent.keyDown(container.querySelector('.rx'), { altKey: true, key: 'f' })
    expect(screen.getByLabelText('Flag question 2').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/Flagged 2/)).toBeTruthy()
  })

  it('persists per-question notes', () => {
    render(<Harness />)
    fireEvent.click(screen.getAllByText('Notes')[0])
    const area = screen.getByLabelText('Note for question 1')
    fireEvent.change(area, { target: { value: 'check paragraph A again' } })
    expect(area.value).toBe('check paragraph A again')
    expect(screen.getByText('View note')).toBeTruthy()
  })

  it('adds multicolor highlights from text selection and removes on click', () => {
    const { container } = render(<Harness />)
    selectRange(container, 6, 30)
    expect(container.querySelectorAll('.rx-swatch')).toHaveLength(3)
    fireEvent.click(screen.getByLabelText('Highlight colour 1'))
    let marks = container.querySelectorAll('.rx-mark')
    expect(marks).toHaveLength(1)
    expect(marks[0].style.background).toBe('rgb(253, 230, 138)')
    // 后段选区换另一种颜色（跨高亮分段后的文本节点）
    selectRange(container, 180, 210)
    fireEvent.click(screen.getByLabelText('Highlight colour 2'))
    marks = container.querySelectorAll('.rx-mark')
    expect(marks).toHaveLength(2)
    expect(marks[1].style.background).toBe('rgb(187, 247, 208)')
    // 点击高亮删除
    fireEvent.click(marks[0])
    expect(container.querySelectorAll('.rx-mark')).toHaveLength(1)
  })

  it('drops a pending selection when switching passages (no stale highlight toolbar)', () => {
    const { container } = render(<Harness />)
    selectRange(container, 6, 30)
    expect(screen.getByRole('toolbar', { name: 'Highlight colour' })).toBeTruthy()
    fireEvent.click(screen.getByText(/^Passage 2 ·/))
    // 悬挂选区属于第一篇的偏移，切文后必须作废
    expect(screen.queryByRole('toolbar', { name: 'Highlight colour' })).toBeNull()
    // 回到第一篇也不复活旧选区，且未落下任何高亮
    fireEvent.click(screen.getByText(/^Passage 1 ·/))
    expect(screen.queryByRole('toolbar', { name: 'Highlight colour' })).toBeNull()
    expect(container.querySelectorAll('.rx-mark')).toHaveLength(0)
  })

  it('applies highlights per passage: a mark made in passage 2 never lands in passage 1', () => {
    const { container } = render(<Harness />)
    selectRange(container, 6, 30)
    fireEvent.click(screen.getByLabelText('Highlight colour 1'))
    expect(container.querySelectorAll('.rx-mark')).toHaveLength(1)
    fireEvent.click(screen.getByText(/^Passage 2 ·/))
    expect(container.querySelectorAll('.rx-mark')).toHaveLength(0)
    // 在第二篇做全新选区（旧偏移已作废，只能来自新选区）
    selectRange(container, 4, 20)
    fireEvent.click(screen.getByLabelText('Highlight colour 2'))
    const mark2 = container.querySelectorAll('.rx-mark')
    expect(mark2).toHaveLength(1)
    expect(mark2[0].style.background).toBe('rgb(187, 247, 208)')
    // 第一篇的高亮保持原样，第二篇的高亮不串场
    fireEvent.click(screen.getByText(/^Passage 1 ·/))
    const marks = container.querySelectorAll('.rx-mark')
    expect(marks).toHaveLength(1)
    expect(marks[0].style.background).toBe('rgb(253, 230, 138)')
  })

  it('anchored selection note saves, renders with its snippet, and can be removed; A− floors at 16px', () => {
    const { container } = render(<Harness />)
    selectRange(container, 6, 30)
    fireEvent.click(screen.getByLabelText('Add note to selection'))
    fireEvent.change(screen.getByLabelText('Note for selection'), { target: { value: 'check this claim' } })
    fireEvent.click(screen.getByLabelText('Save selection note'))
    expect(screen.getByText(/check this claim/)).toBeTruthy()
    expect(container.querySelectorAll('.rx-selnotes li')).toHaveLength(1)
    fireEvent.click(screen.getByLabelText('Remove selection note'))
    expect(container.querySelectorAll('.rx-selnotes li')).toHaveLength(0)
    // A− works down to the 16px floor and never below it
    fireEvent.click(screen.getByLabelText('Decrease font size'))
    expect(container.querySelector('.rx').style.getPropertyValue('--rx-size')).toBe('16px')
    fireEvent.click(screen.getByLabelText('Decrease font size'))
    expect(container.querySelector('.rx').style.getPropertyValue('--rx-size')).toBe('16px')
  })

  it('drags the divider and persists a clamped split', () => {
    const { container } = render(<Harness />)
    const divider = container.querySelector('.rx-divider')
    fireEvent.pointerDown(divider, { pointerId: 1, clientX: 500 })
    fireEvent.pointerMove(divider, { pointerId: 1, clientX: 600 })
    fireEvent.pointerUp(divider, { pointerId: 1, clientX: 600 })
    // jsdom 无布局：宽度回退 1000 → 600/1000 = 60%
    expect(container.querySelector('.rx-passage').style.flexBasis).toBe('60%')
  })

  it('switches passages via tabs and the Alt+2 keyboard shortcut', () => {
    const { container } = render(<Harness />)
    fireEvent.keyDown(container.querySelector('.rx'), { altKey: true, key: '2' })
    expect(screen.getByText('Reading · Passage 2 of 3')).toBeTruthy()
    fireEvent.click(screen.getByText(/^Passage 3 ·/))
    expect(screen.getByText('Reading · Passage 3 of 3')).toBeTruthy()
  })

  it('jumps across passages to the correct question (scroll target is the new passage question)', async () => {
    const scrolled = []
    Element.prototype.scrollIntoView = vi.fn(function target() { scrolled.push(this.id) })
    const { container } = render(<Harness />)
    // q6 在第二篇：先点紧凑的 Passage 2 按钮切文，再点其号码跳题定位到 rxq-q6
    fireEvent.click(screen.getByText(/^Passage 2 ·/))
    fireEvent.click(screen.getByLabelText('Question 6, not answered'))
    expect(screen.getByText('Reading · Passage 2 of 3')).toBeTruthy()
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
    expect(scrolled).toEqual(['rxq-q6'])
    expect(container.querySelector('#rxq-q6')).toBeTruthy()
    // 同篇内跳题直接滚动，不重复切换文章
    scrolled.length = 0
    fireEvent.click(screen.getByLabelText('Question 8, not answered'))
    expect(screen.getByText('Reading · Passage 2 of 3')).toBeTruthy()
    expect(scrolled).toEqual(['rxq-q8'])
  })

  it('disables controls while paused', () => {
    const { container } = render(<Harness paused />)
    expect(container.querySelector('.rx').getAttribute('data-paused')).toBe('true')
    expect(screen.getByLabelText('Answer 1').disabled).toBe(true)
    expect(screen.getByLabelText('Flag question 1').disabled).toBe(true)
  })

  it('never leaks keys or explanations into the UI', () => {
    const { container } = render(<Harness />)
    const text = container.textContent
    expect(text).not.toContain('SECRET-LEAK')
    expect(text).not.toContain('causeway')
    expect(text).not.toContain('mortar')
    expect(text).not.toContain('ambiguity')
    expect(text).not.toContain('Paragraph A')
  })

  it('runs the full synthetic sample (3 passages × 40 questions) without leakage', () => {
    const { container } = render(<Harness exam={C14_T1_SAMPLE_EXAM} />)
    const firstCount = C14_T1_SAMPLE_EXAM.reading.passages[0].questions.length
    expect(container.querySelectorAll('.rx-num')).toHaveLength(firstCount)
    expect(firstCount).toBeLessThan(40)
    expect(screen.getByText(/Answered 0\/40/)).toBeTruthy()
    expect(screen.getByText('Reading · Passage 1 of 3')).toBeTruthy()
    // 题型冒烟：TFNG 单选组、多选组、匹配组均按样卷渲染（仅当前文章的题在 DOM 中）
    expect(within(container.querySelector('#rxq-c14s-r2')).getByLabelText('TRUE')).toBeTruthy()
    fireEvent.click(screen.getByText(/^Passage 2 ·/))
    expect(within(container.querySelector('#rxq-c14s-r23')).getByLabelText('A. Cold ocean currents')).toBeTruthy()
    fireEvent.click(screen.getByText(/^Passage 3 ·/))
    expect(within(container.querySelector('#rxq-c14s-r32')).getByLabelText('A. Hannah Lindholm')).toBeTruthy()
    // 不泄漏：解析文本与听力答案绝不出现在阅读界面
    const text = container.textContent
    expect(text).not.toContain('states working hours shifted')
    expect(text).not.toContain('hydrophone')
    expect(text).not.toContain('recesses')
  })

  it('never auto-completes from the child: the shell alone owns the deadline', () => {
    const onComplete = vi.fn()
    const { rerender } = render(<Harness remaining={5} onComplete={onComplete} />)
    rerender(<Harness remaining={0} onComplete={onComplete} />)
    rerender(<Harness remaining={-1} onComplete={onComplete} />)
    expect(onComplete).not.toHaveBeenCalled()
  })
})

// —— 扩展题型适配器：匹配家族 / 补全家族 / 词库 / 表格 / 示意图 / 未知题型兜底 ——
const X_PASSAGE = {
  part: 1,
  section: 'RX',
  title: 'Adapter Passage',
  passage: 'A   Kelp canopy ecology text.\n\nB   Harvesting history text.\n\nC   Restoration projects text.\n\nD   Grazing thresholds text.',
  questions: [
    { id: 'x1', number: 1, type: 'matching-headings', prompt: 'Paragraph A', options: ['i. Kelp canopy ecology', 'ii. Harvesting history', 'iii. Restoration projects'], instruction: 'Choose the correct heading for each paragraph', key: 'i', explanation: 'SECRET-LEAK-X1' },
    { id: 'x2', number: 2, type: 'matching-information', prompt: 'Mention of a banned harvesting method', options: ['A', 'B', 'C', 'D'], instruction: 'Which paragraph contains the information?', key: 'B', explanation: 'SECRET-LEAK-X2' },
    { id: 'x3', number: 3, type: 'matching-features', prompt: 'Discovered the grazing threshold', options: ['A. Dr. Moor', 'B. Dr. Reyes', 'C. Dr. Tan'], instruction: 'Match each statement with the correct researcher', key: 'A', explanation: 'SECRET-LEAK-X3' },
    { id: 'x4', number: 4, type: 'matching-endings', prompt: 'Kelp forests shelter …', options: ['A. hundreds of species', 'B. deep-sea vents', 'C. polar ice sheets'], instruction: 'Complete each sentence with the correct ending', key: 'A', explanation: 'SECRET-LEAK-X4' },
    { id: 'x5', number: 5, type: 'sentence-completion', prompt: 'Divers keep urchin numbers below a critical ______.', instruction: 'ONE WORD ONLY', key: 'threshold', explanation: 'SECRET-LEAK-X5' },
    { id: 'x6', number: 6, type: 'short-answer', prompt: 'Which animal was reintroduced first?', instruction: 'ONE WORD ONLY', key: 'otter', explanation: 'SECRET-LEAK-X6' },
    { id: 'x7', number: 7, type: 'note-completion', prompt: 'Canopy density fell after severe ______', instruction: 'Complete the notes using the word bank', wordBank: ['storms', 'fishing', 'disease', 'sunlight'], key: 'storms', explanation: 'SECRET-LEAK-X7' },
    { id: 'x8', number: 8, type: 'flow-chart', prompt: 'Spores settle, then the ______ anchors to rock', options: ['A. blade', 'B. holdfast', 'C. frond'], instruction: 'Complete the flow chart', key: 'B', explanation: 'SECRET-LEAK-X8' },
    { id: 'x9', number: 9, type: 'summary', prompt: 'Warming water weakens the part that anchors kelp: ______', instruction: 'Complete the summary using the word bank', wordBank: ['anchor-roots', 'blades', 'buoys'], key: 'anchor-roots', explanation: 'SECRET-LEAK-X9' },
    { id: 'x10', number: 10, type: 'table', prompt: '', instruction: 'Complete the table below', key: 'canopy', table: { columns: ['Threat', 'Effect'], rows: [[{ text: 'Warmer water' }, { qid: 'x10' }], [{ text: 'Urchin boom' }, { qid: 'x11' }]] }, explanation: 'SECRET-LEAK-X10' },
    { id: 'x11', number: 11, type: 'table', prompt: '', key: 'grazing', explanation: 'SECRET-LEAK-X11' },
    { id: 'x12', number: 12, type: 'diagram', prompt: 'Label part ① of the kelp plant', svg: '<svg viewBox="0 0 100 40" xmlns="http://www.w3.org/2000/svg"><text x="5" y="20">① anchor plate</text><circle cx="80" cy="20" r="10" fill="#bfdbfe" onload="steal()" /><script>steal()</script></svg>', instruction: 'Label the diagram below', key: 'holdfast', explanation: 'SECRET-LEAK-X12' },
    { id: 'x13', number: 13, type: 'mystery-sorting', prompt: 'Unknown format question?', key: 'anything', explanation: 'SECRET-LEAK-X13' },
  ],
}
const X_EXAM = { reading: { passages: [X_PASSAGE], totalQuestions: 13 } }

function XHarness({ initialData = {}, paused = false }) {
  const [state, setState] = useState(initialData)
  const patch = (partial) => setState((s) => ({ ...s, ...partial }))
  return (
    <div style={{ height: 600 }}>
      <Reading exam={X_EXAM} data={state} patch={patch} paused={paused} />
    </div>
  )
}

describe('exam Reading extended type adapters', () => {
  it('renders matching-headings as a select with a shared legend shown once', () => {
    const { container } = render(<XHarness />)
    const block = container.querySelector('#rxq-x1')
    const legend = within(block).getAllByText(/Kelp canopy ecology|Harvesting history|Restoration projects/)
    expect(legend.length).toBeGreaterThan(0)
    expect(within(block).getByText('iii. Restoration projects')).toBeTruthy()
    const select = within(block).getByLabelText('Answer 1')
    expect(select.tagName).toBe('SELECT')
    fireEvent.change(select, { target: { value: 'iii' } })
    expect(select.value).toBe('iii')
    expect(screen.getByText(/Answered 1\/13/)).toBeTruthy()
  })

  it('records matching-information, matching-features and matching-endings letter answers', () => {
    const { container } = render(<XHarness />)
    fireEvent.change(within(container.querySelector('#rxq-x2')).getByLabelText('Answer 2'), { target: { value: 'B' } })
    fireEvent.change(within(container.querySelector('#rxq-x3')).getByLabelText('Answer 3'), { target: { value: 'A' } })
    fireEvent.change(within(container.querySelector('#rxq-x4')).getByLabelText('Answer 4'), { target: { value: 'A' } })
    expect(screen.getByText(/Answered 3\/13/)).toBeTruthy()
    // 同一特征可被多题复用（下拉不清空其他题）
    expect(within(container.querySelector('#rxq-x3')).getByLabelText('Answer 3').value).toBe('A')
  })

  it('accepts typed answers for sentence completion and short answer', () => {
    const { container } = render(<XHarness />)
    fireEvent.change(within(container.querySelector('#rxq-x5')).getByLabelText('Answer 5'), { target: { value: 'line' } })
    fireEvent.change(within(container.querySelector('#rxq-x6')).getByLabelText('Answer 6'), { target: { value: '42' } })
    expect(within(container.querySelector('#rxq-x5')).getByLabelText('Answer 5').value).toBe('line')
    expect(screen.getByText(/Answered 2\/13/)).toBeTruthy()
  })

  it('shows each word bank once per group and selects words from it', () => {
    const { container } = render(<XHarness />)
    const bank7 = within(container.querySelector('#rxq-x7')).getByText('Word Bank').closest('.rx-wordbank')
    expect(within(bank7).getByText('storms')).toBeTruthy()
    // 第二个词库组（summary）独立渲染一次
    const bank9 = within(container.querySelector('#rxq-x9')).getByText('Word Bank').closest('.rx-wordbank')
    expect(within(bank9).getByText('blades')).toBeTruthy()
    const select = within(container.querySelector('#rxq-x7')).getByLabelText('Answer 7')
    expect(select.tagName).toBe('SELECT')
    fireEvent.change(select, { target: { value: 'disease' } })
    expect(select.value).toBe('disease')
    expect(screen.getByText(/Answered 1\/13/)).toBeTruthy()
  })

  it('renders flow-chart options as a select', () => {
    const { container } = render(<XHarness />)
    const select = within(container.querySelector('#rxq-x8')).getByLabelText('Answer 8')
    fireEvent.change(select, { target: { value: 'B' } })
    expect(select.value).toBe('B')
  })

  it('renders a real table with embedded controls and no duplicate control for embedded questions', () => {
    const { container } = render(<XHarness />)
    const table = container.querySelector('.rx-table')
    expect(table).toBeTruthy()
    expect(within(table).getByText('Threat')).toBeTruthy()
    expect(within(table).getByText('Warmer water')).toBeTruthy()
    expect(within(table).getByText('Urchin boom')).toBeTruthy()
    // 锚题自身作答控件内嵌在表格里，题干外不再重复
    expect(within(container.querySelector('#rxq-x10')).getByLabelText('Answer 10').closest('.rx-table')).toBeTruthy()
    expect(within(container.querySelector('#rxq-x10')).queryAllByText('Answer entered in the table above.')).toHaveLength(0)
    // 被引用题只保留题干/旗标/笔记，不再出现第二个作答控件
    expect(within(container.querySelector('#rxq-x11')).queryByLabelText('Answer 11')).toBeNull()
    expect(within(container.querySelector('#rxq-x11')).getByText('Answer entered in the table above.')).toBeTruthy()
    fireEvent.change(within(table).getByLabelText('Answer 11'), { target: { value: 'barrens' } })
    expect(screen.getByText(/Answered 1\/13/)).toBeTruthy()
  })

  it('renders an imported diagram as a sanitized img data URI, never raw inline SVG', () => {
    const { container } = render(<XHarness />)
    const figure = container.querySelector('.rx-figure')
    expect(figure).toBeTruthy()
    // 不经 dangerouslySetInnerHTML 内联：DOM 中无 <svg>/<script>/on* 属性
    expect(figure.querySelector('svg')).toBeNull()
    expect(figure.querySelector('script')).toBeNull()
    expect(figure.innerHTML).not.toContain('<svg')
    const img = figure.querySelector('img')
    expect(img).toBeTruthy()
    const src = img.getAttribute('src')
    expect(src.startsWith('data:image/svg+xml')).toBe(true)
    const decoded = decodeURIComponent(src)
    // 图形内容保留（样例中的静态 circle），危险片段被剥除
    expect(decoded).toContain('<circle')
    expect(decoded).not.toMatch(/<script/i)
    expect(decoded).not.toContain('onload')
    expect(decoded).not.toContain('javascript:')
    const input = within(container.querySelector('#rxq-x12')).getByLabelText('Answer 12')
    fireEvent.change(input, { target: { value: 'holdfast' } })
    expect(input.value).toBe('holdfast')
  })

  it('falls back to a text box for unknown types with no options', () => {
    const { container } = render(<XHarness />)
    const block = container.querySelector('#rxq-x13')
    const input = within(block).getByLabelText('Answer 13')
    expect(input.tagName).toBe('INPUT')
    fireEvent.change(input, { target: { value: 'sorted list' } })
    expect(input.value).toBe('sorted list')
    expect(screen.getByText(/Answered 1\/13/)).toBeTruthy()
  })

  it('keeps flags and notes working on adapter questions and disables them while paused', () => {
    const { container } = render(<XHarness />)
    fireEvent.click(within(container.querySelector('#rxq-x1')).getByLabelText('Flag question 1'))
    expect(within(container.querySelector('#rxq-x1')).getByLabelText('Flag question 1').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(container.querySelector('#rxq-x1')).getByText('Notes'))
    fireEvent.change(within(container.querySelector('#rxq-x1')).getByLabelText('Note for question 1'), { target: { value: 'heading iii fits best' } })
    expect(within(container.querySelector('#rxq-x1')).getByLabelText('Note for question 1').value).toBe('heading iii fits best')
    expect(within(container.querySelector('#rxq-x1')).getByText('View note')).toBeTruthy()
  })

  it('disables adapter controls while paused', () => {
    const { container } = render(<XHarness paused />)
    expect(within(container.querySelector('#rxq-x1')).getByLabelText('Answer 1').disabled).toBe(true)
    expect(within(container.querySelector('#rxq-x5')).getByLabelText('Answer 5').disabled).toBe(true)
    expect(within(container.querySelector('#rxq-x13')).getByLabelText('Answer 13').disabled).toBe(true)
  })

  it('restores each pane’s independent scroll position after switching passages', () => {
    const { container } = render(<Harness />)
    const left = container.querySelector('.rx-passage')
    const right = container.querySelector('.rx-questions')
    left.scrollTop = 120
    right.scrollTop = 80
    fireEvent.click(screen.getByText(/^Passage 2 ·/))
    // 切到第 2 篇后两个窗格恢复各自的（默认 0）位置
    expect(left.scrollTop).toBe(0)
    expect(right.scrollTop).toBe(0)
    fireEvent.click(screen.getByText(/^Passage 1 ·/))
    expect(left.scrollTop).toBe(120)
    expect(right.scrollTop).toBe(80)
  })

  it('never leaks keys or explanations from adapter questions', () => {
    const { container } = render(<XHarness />)
    const text = container.textContent
    expect(text).not.toContain('SECRET-LEAK')
    expect(text).not.toContain('barrens')
    expect(text).not.toContain('anything')
  })
})

// —— 原生补全组整合（builder 附加的 passage.groups）+ 兜底题干规范化 ——
// 合成虚构内容：组内 {{1}}..{{3}} 槽位；题 4 为经典兜底，prompt 含模板标记。
const N_EXAM = {
  reading: {
    totalQuestions: 4,
    passages: [{
      part: 1,
      section: 'RN',
      title: 'Synthetic **harbour** Passage',
      passage: 'A   Synthetic alpha text about a tidal gate.\n\nB   Synthetic beta text about moored boats.',
      groups: [{
        id: 'syn-native',
        type: 'completion',
        range: [1, 3],
        instructions: ['Complete the synthetic notes. **Choose ONE WORD ONLY**.'],
        content: [
          { t: 'h', text: 'Synthetic tide notes' },
          { t: 'p', text: 'The gate opens at {{1}}.' },
          { t: 'li', text: 'Moored boats use {{2}}' },
          {
            t: 'table',
            header: 0,
            rows: [['Width', '{{3}} metres']],
          },
        ],
      }],
      questions: [
        { id: 'n1', number: 1, type: 'note-completion', prompt: 'Gate opens at ______', instruction: 'Complete the synthetic notes.', key: 'SECRET-N1', explanation: 'SECRET-N1X' },
        { id: 'n2', number: 2, type: 'note-completion', prompt: 'Boats use ______', instruction: 'Complete the synthetic notes.', key: 'SECRET-N2', explanation: 'SECRET-N2X' },
        { id: 'n3', number: 3, type: 'note-completion', prompt: 'Width ______', instruction: 'Complete the synthetic notes.', key: 'SECRET-N3', explanation: 'SECRET-N3X' },
        { id: 'n4', number: 4, type: 'gap', prompt: 'Fallback **stem** {______} links to {(1)} || end', instruction: 'ONE WORD ONLY', key: 'SECRET-N4', explanation: 'SECRET-N4X' },
      ],
    }],
  },
}

function NHarness({ initialData = {}, paused = false }) {
  const [state, setState] = useState(initialData)
  const patch = (partial) => setState((s) => ({ ...s, ...partial }))
  return (
    <div style={{ height: 600 }}>
      <Reading exam={N_EXAM} data={state} patch={patch} paused={paused} />
    </div>
  )
}

describe('exam Reading native completion integration', () => {
  it('renders the native group once with inline blanks and no duplicated stems', () => {
    const { container } = render(<NHarness />)
    expect(container.querySelectorAll('.nc')).toHaveLength(1)
    const nc = container.querySelector('.nc')
    for (let n = 1; n <= 3; n += 1) {
      const input = screen.getByLabelText('Answer ' + n)
      expect(nc.contains(input)).toBe(true)
      expect(screen.getAllByLabelText('Answer ' + n)).toHaveLength(1)
    }
    // 组说明只出现一次；被跳过的题不重复题干控件，但 anchors 仍在
    expect(container.textContent.split('Complete the synthetic notes.').length - 1).toBe(1)
    expect(container.querySelector('#rxq-n2')).toBeTruthy()
    expect(container.querySelector('#rxq-n3')).toBeTruthy()
    expect(within(container.querySelector('#rxq-n2')).queryByLabelText('Answer 2')).toBeNull()
    expect(container.querySelector('.nc-table td').textContent).toContain('Width')
    const text = container.textContent
    expect(text).not.toContain('{{')
    expect(text).not.toContain('**')
    expect(text).not.toContain('SECRET-N')
  })

  it('answers, flags and notes work inline inside the native group', () => {
    render(<NHarness />)
    fireEvent.change(screen.getByLabelText('Answer 2'), { target: { value: 'ropes' } })
    expect(screen.getByText(/Answered 1\/4/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Flag question 2'))
    expect(screen.getByLabelText('Flag question 2').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/Flagged 1/)).toBeTruthy()
    fireEvent.click(screen.getAllByText('Notes')[2])
    fireEvent.change(screen.getByLabelText('Note for question 3'), { target: { value: 'check width unit' } })
    expect(screen.getByLabelText('Note for question 3').value).toBe('check width unit')
  })

  it('jumps from the footer number straight to the inline blank', async () => {
    const scrolled = []
    Element.prototype.scrollIntoView = vi.fn(function target() { scrolled.push(this) })
    render(<NHarness />)
    fireEvent.click(screen.getByLabelText('Question 2, not answered'))
    expect(scrolled).toHaveLength(1)
    expect(scrolled[0].getAttribute('data-qid')).toBe('n2')
    expect(scrolled[0].className).toContain('nc-blank')
  })

  it('normalises fallback stems: braces, pipes and asterisks never reach the UI', () => {
    const { container } = render(<NHarness />)
    const block = container.querySelector('#rxq-n4')
    const text = block.textContent
    expect(text).not.toContain('{')
    expect(text).not.toContain('**')
    expect(text).not.toContain('||')
    expect(text).toContain('______')
    expect(text).toContain('(1)')
    expect(within(block).getByText('stem').tagName).toBe('STRONG')
    // 经典兜底仍是题干 + 单个控件（不把模板槽位变成第二个输入）
    expect(within(block).getAllByLabelText('Answer 4')).toHaveLength(1)
    expect(block.textContent).not.toContain('SECRET-N4')
  })

  it('disables native blanks while paused and keeps zoom on the stage size', () => {
    const { container } = render(<NHarness />)
    fireEvent.click(screen.getByLabelText('Increase font size'))
    expect(container.querySelector('.rx').style.getPropertyValue('--rx-size')).toBe('18px')
    const pausedRender = render(<NHarness paused />)
    expect(pausedRender.container.querySelector('.nc').querySelectorAll('input:disabled')).toHaveLength(3)
  })

  it('keeps a single compact footer with the passage selector and numbers', () => {
    const { container } = render(<NHarness />)
    const footers = container.querySelectorAll('.rx-nav')
    expect(footers).toHaveLength(1)
    expect(within(footers[0]).getByText(/^Passage 1 ·/)).toBeTruthy()
    expect(footers[0].querySelectorAll('.rx-num')).toHaveLength(4)
    expect(within(footers[0]).getByText(/Answered 0\/4/)).toBeTruthy()
  })
})
