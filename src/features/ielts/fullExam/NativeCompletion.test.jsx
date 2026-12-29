// NativeCompletion 聚焦测试：全部使用合成虚构内容（无真实试卷文本/答案）。
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import NativeCompletion, { completionGroups } from './NativeCompletion.jsx'

const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII='

const QS = [1, 2, 3, 4, 5].map((n) => ({
  id: 's' + n,
  number: n,
  type: 'note-completion',
  prompt: 'Synthetic stem ' + n,
  key: 'SECRET-KEY-' + n,
  explanation: 'SECRET-EXP-' + n,
}))

const GROUP = {
  id: 'syn-group',
  type: 'completion',
  range: [1, 5],
  instructions: ['Complete the synthetic notes. **Choose ONE WORD ONLY**.'],
  content: [
    { t: 'h', text: 'Synthetic **harbour** notes' },
    { t: 'sub', text: 'Tide section' },
    { t: 'p', text: 'The gate opens at {{1}} and *closes* daily.' },
    { t: 'li', text: 'Moored boats use {{2}}' },
    { t: 'li', text: 'Staff carry {{3}}' },
    { t: 'note', text: 'Recorder note for {{4}}' },
    {
      t: 'table',
      header: 1,
      rows: [
        ['Item', 'Value'],
        ['Width', '{{5}} metres'],
      ],
    },
  ],
}

function renderNC(overrides = {}) {
  const props = {
    group: GROUP,
    questions: QS,
    answers: {},
    flags: {},
    notes: {},
    onAnswer: vi.fn(),
    onFlag: vi.fn(),
    disabled: false,
    subject: 'reading',
    ...overrides,
  }
  const utils = render(<NativeCompletion {...props} />)
  return { ...utils, props }
}

describe('completionGroups validation', () => {
  it('maps every ranged number to a well-formed completion group', () => {
    const map = completionGroups([GROUP], QS)
    expect(map.size).toBe(5)
    for (let n = 1; n <= 5; n += 1) expect(map.get(n)).toBe(GROUP)
  })

  it('ignores non-completion groups', () => {
    const other = { ...GROUP, type: 'matching', range: [1, 5] }
    expect(completionGroups([other], QS).size).toBe(0)
  })

  it('omits a group with a duplicated slot', () => {
    const dup = {
      type: 'completion',
      range: [1, 2],
      instructions: 'Synthetic',
      content: [{ t: 'p', text: 'One {{1}} and again {{1}}' }],
    }
    expect(completionGroups([dup], QS).size).toBe(0)
  })

  it('omits a group with a missing slot or a question number', () => {
    const missingSlot = {
      type: 'completion',
      range: [1, 3],
      instructions: 'Synthetic',
      content: [{ t: 'p', text: 'Only {{1}} and {{2}} here' }],
    }
    expect(completionGroups([missingSlot], QS).size).toBe(0)
    // Slot present for 1..3 but the question list lacks number 2.
    const sparse = QS.filter((q) => q.number !== 2)
    const full = {
      type: 'completion',
      range: [1, 3],
      instructions: 'Synthetic',
      content: [{ t: 'p', text: '{{1}} {{2}} {{3}}' }],
    }
    expect(completionGroups([full], sparse).size).toBe(0)
  })

  it('omits a group with an out-of-range slot or a malformed range', () => {
    const out = {
      type: 'completion',
      range: [1, 2],
      instructions: 'Synthetic',
      content: [{ t: 'p', text: '{{1}} and {{4}}' }],
    }
    expect(completionGroups([out], QS).size).toBe(0)
    const badRange = { ...out, range: [2, 1], content: [{ t: 'p', text: '{{1}} {{2}}' }] }
    expect(completionGroups([badRange], QS).size).toBe(0)
    const stringRange = { ...out, range: ['1', 2], content: [{ t: 'p', text: '{{1}} {{2}}' }] }
    expect(completionGroups([stringRange], QS).size).toBe(0)
  })

  it('omits malformed table blocks and text blocks', () => {
    const badTable = {
      type: 'completion',
      range: [1, 1],
      instructions: 'Synthetic',
      content: [{ t: 'table', header: 0, rows: 'not-rows' }],
    }
    expect(completionGroups([badTable], QS).size).toBe(0)
    const badCell = {
      type: 'completion',
      range: [1, 1],
      instructions: 'Synthetic',
      content: [{ t: 'table', header: 0, rows: [[42]] }],
    }
    expect(completionGroups([badCell], QS).size).toBe(0)
    const badText = {
      type: 'completion',
      range: [1, 1],
      instructions: 'Synthetic',
      content: [{ t: 'p' }],
    }
    expect(completionGroups([badText], QS).size).toBe(0)
    const unknownBlock = {
      type: 'completion',
      range: [1, 1],
      instructions: 'Synthetic',
      content: [{ t: 'video', text: '{{1}}' }],
    }
    expect(completionGroups([unknownBlock], QS).size).toBe(0)
  })

  it('drops overlapping groups entirely so slots never render twice', () => {
    const a = {
      type: 'completion',
      range: [1, 2],
      instructions: 'Synthetic A',
      content: [{ t: 'p', text: '{{1}} {{2}}' }],
    }
    const b = {
      type: 'completion',
      range: [2, 3],
      instructions: 'Synthetic B',
      content: [{ t: 'p', text: '{{2}} {{3}}' }],
    }
    const map = completionGroups([a, b], QS)
    expect(map.size).toBe(0)
  })

  it('returns an empty map for non-array inputs and duplicated question numbers', () => {
    expect(completionGroups(null, QS).size).toBe(0)
    expect(completionGroups([GROUP], null).size).toBe(0)
    const dupQ = [...QS, { ...QS[0] }]
    expect(completionGroups([GROUP], dupQ).size).toBe(0)
  })
})

describe('NativeCompletion rendering', () => {
  it('renders integrated notes/table with one numbered blank per slot in place', () => {
    const { container } = renderNC()
    expect(container.querySelector('.nc')).toBeTruthy()
    expect(container.querySelector('.nc').getAttribute('data-subject')).toBe('reading')
    for (let n = 1; n <= 5; n += 1) {
      const input = screen.getByLabelText('Answer ' + n)
      expect(input.tagName).toBe('INPUT')
      input.closest('.nc-blank')
      expect(input.closest('.nc-blank')).toBeTruthy()
    }
    // list bullets, heading hierarchy and table header row are preserved
    expect(container.querySelectorAll('.nc-list li')).toHaveLength(2)
    expect(container.querySelector('h4.nc-heading').textContent).toContain('harbour')
    expect(container.querySelector('h5.nc-sub').textContent).toContain('Tide section')
    const ths = container.querySelectorAll('.nc-table th')
    expect(ths).toHaveLength(2)
    expect(ths[0].textContent).toBe('Item')
    expect(container.querySelector('.nc-table td').textContent).toContain('Width')
    // group instructions render once with their formatting
    const strong = screen.getByText('Choose ONE WORD ONLY')
    expect(strong.tagName).toBe('STRONG')
    expect(screen.getByText('closes').tagName).toBe('EM')
  })

  it('leaves no template braces, markdown asterisks, pipes or answer leaks', () => {
    const { container } = renderNC()
    const text = container.textContent
    expect(text).not.toContain('{{')
    expect(text).not.toContain('**')
    expect(text).not.toContain('||')
    expect(text).not.toContain('SECRET-KEY')
    expect(text).not.toContain('SECRET-EXP')
    expect(container.innerHTML).not.toContain('{{')
  })

  it('reports answers, flags and clears through the callbacks', () => {
    const onAnswer = vi.fn()
    const onFlag = vi.fn()
    renderNC({ onAnswer, onFlag, answers: { s2: 'rope' }, flags: { s3: true } })
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'dawn' } })
    expect(onAnswer).toHaveBeenCalledWith('s1', 'dawn')
    const flag3 = screen.getByLabelText('Flag question 3')
    expect(flag3.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(flag3)
    expect(onFlag).toHaveBeenCalledWith('s3')
    fireEvent.click(screen.getByLabelText('Clear answer 2'))
    expect(onAnswer).toHaveBeenCalledWith('s2', '')
  })

  it('gives every blank a jump target via data-qid and id', () => {
    const { container } = renderNC()
    const blank = container.querySelector('[data-qid="s3"]')
    expect(blank).toBeTruthy()
    expect(blank.id).toBe('s3')
    expect(blank.getAttribute('data-qnum')).toBe('3')
    expect(document.getElementById('s3')).toBe(blank)
  })

  it('renders per-question notes only when onNote is supplied', () => {
    const { container, rerender } = renderNC()
    expect(screen.queryByLabelText('Note for question 1')).toBeNull()
    const onNote = vi.fn()
    rerender(
      <NativeCompletion group={GROUP} questions={QS} answers={{}} flags={{}}
        notes={{ s1: 'first check' }} onAnswer={vi.fn()} onFlag={vi.fn()}
        onNote={onNote} disabled={false} subject="reading" />,
    )
    expect(screen.getByText('View note')).toBeTruthy()
    fireEvent.click(screen.getAllByText('Notes')[0])
    const area = screen.getByLabelText('Note for question 2')
    fireEvent.change(area, { target: { value: 'second check' } })
    expect(onNote).toHaveBeenCalledWith('s2', 'second check')
    expect(container.querySelector('.nc-note')).toBeTruthy()
  })

  it('uses selects from group options with keys as values and a word bank', () => {
    const qs = QS.slice(0, 2)
    const group = {
      type: 'completion',
      range: [1, 2],
      instructions: 'Pick from the synthetic bank.',
      options: [
        { key: 'A', text: 'alpha word' },
        { key: 'B', text: 'beta word' },
      ],
      content: [{ t: 'p', text: 'Pick {{1}} then {{2}}' }],
    }
    const { props } = renderNC({ group, questions: qs })
    const select = screen.getByLabelText('Answer 1')
    expect(select.tagName).toBe('SELECT')
    fireEvent.change(select, { target: { value: 'B' } })
    expect(props.onAnswer).toHaveBeenCalledWith('s1', 'B')
    // 两个空位的下拉选项 + 词库图例各保留一份选项文本
    expect(screen.getAllByText('A. alpha word')).toHaveLength(3)
    expect(screen.getByText('Word Bank')).toBeTruthy()
  })

  it('renders a safe raster figure once and ignores remote figure URLs', () => {
    const withFigure = QS.map((q, i) => (i === 0 ? { ...q, figureUrl: PNG_1PX } : q))
    const { container } = renderNC({ questions: withFigure })
    const img = container.querySelector('.nc-figure img')
    expect(img).toBeTruthy()
    expect(img.getAttribute('src')).toBe(PNG_1PX)
    const remote = QS.map((q) => ({ ...q, figureUrl: 'https://example.invalid/diagram.png' }))
    const second = renderNC({ questions: remote })
    expect(second.container.querySelector('.nc-figure img')).toBeNull()
  })

  it('disables blanks, flags and notes while disabled', () => {
    renderNC({ disabled: true, onNote: vi.fn() })
    expect(screen.getByLabelText('Answer 1').disabled).toBe(true)
    expect(screen.getByLabelText('Flag question 1').disabled).toBe(true)
  })

  it('renders flow-chart blocks as an ordered list with blanks inside', () => {
    const qs = QS.slice(0, 2)
    const group = {
      type: 'completion',
      range: [1, 2],
      instructions: 'Complete the synthetic flow chart.',
      content: [
        { t: 'flow', text: 'Seed lands, then {{1}} forms' },
        { t: 'flow', text: 'Roots anchor at {{2}}' },
      ],
    }
    const { container } = renderNC({ group, questions: qs, subject: 'listening' })
    expect(container.querySelectorAll('.nc-flow li')).toHaveLength(2)
    expect(screen.getByLabelText('Answer 2')).toBeTruthy()
    expect(container.querySelector('.nc').getAttribute('data-subject')).toBe('listening')
  })
})

describe('NativeCompletion duplicate title / placeholder guards', () => {
  it('suppresses a group title that duplicates the first heading (table/list order preserved)', () => {
    const group = { ...GROUP, title: 'Synthetic harbour notes' }
    const { container } = renderNC({ group })
    const occurrences = container.querySelector('.nc').textContent.match(/Synthetic harbour notes/g) ?? []
    expect(occurrences).toHaveLength(1)
    // Tables, bullet list and inline blanks still render in content order.
    expect(container.querySelectorAll('.nc-list li')).toHaveLength(2)
    expect(container.querySelector('.nc-table td').textContent).toContain('Width')
    expect(screen.getByLabelText('Answer 5')).toBeTruthy()
  })

  it('fallback strips a sole trailing placeholder instead of duplicating the blank control', () => {
    const qs = [{ id: 'p1', number: 1, type: 'gap', prompt: 'Width ______' }]
    const group = {
      type: 'completion', range: [1, 1], instructions: 'Synthetic.',
      content: [{ t: 'p', text: 'Dup {{1}} {{1}}' }],
    }
    const { container } = renderNC({ group, questions: qs })
    expect(container.querySelector('.nc-fallback')).toBeTruthy()
    expect(container.textContent).not.toContain('______')
    expect(container.textContent).toContain('Width')
    expect(screen.getAllByLabelText('Answer 1')).toHaveLength(1)
  })
})

describe('NativeCompletion fallback for malformed groups', () => {
  it('stacks cleaned stems with exactly one control each and no markers', () => {
    const qs = [
      { id: 'f1', number: 1, type: 'gap', prompt: 'Alpha {______} gate', key: 'SECRET-F1' },
      { id: 'f2', number: 2, type: 'gap', prompt: '**Bold** stem refers to {(1)} || tail', key: 'SECRET-F2' },
    ]
    const group = {
      type: 'completion',
      range: [1, 2],
      instructions: 'Synthetic fallback instructions.',
      content: [{ t: 'p', text: 'Duplicated {{1}} and {{1}}' }],
    }
    const { container } = renderNC({ group, questions: qs })
    expect(container.querySelector('.nc-fallback')).toBeTruthy()
    expect(screen.getAllByLabelText('Answer 1')).toHaveLength(1)
    expect(screen.getAllByLabelText('Answer 2')).toHaveLength(1)
    const text = container.textContent
    expect(text).not.toContain('{')
    expect(text).not.toContain('**')
    expect(text).not.toContain('||')
    expect(text).not.toContain('SECRET-F')
    expect(text).toContain('______')
    expect(text).toContain('(1)')
    expect(within(container).getByText('Bold').tagName).toBe('STRONG')
  })
})
