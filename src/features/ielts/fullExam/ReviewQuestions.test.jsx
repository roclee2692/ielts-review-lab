// ReviewQuestions 合成测试：全部虚构短句，直接以 entries 形状渲染，
// 验证原位分组形态（completion 槽位 / matching 矩阵 / 成组列出）与只读语义。

import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ReviewQuestions from './ReviewQuestions.jsx'

function entry(q, answer, correct) {
  return {
    q,
    item: { id: q.id, number: q.number, answer, key: q.key ?? '', correct: Boolean(correct) },
  }
}

const matchingOpts = ['A. Alpha', 'B. Beta', 'C. Gamma']
const matchingEntries = [
  entry({
    id: 'm11', number: 11, type: 'matching', instruction: 'Choose the correct letter.',
    prompt: 'Where is the alpha desk?', options: matchingOpts, key: 'A',
  }, 'B', false),
  entry({
    id: 'm12', number: 12, type: 'matching', instruction: 'Choose the correct letter.',
    prompt: 'Where is the beta desk?', options: matchingOpts, key: 'B',
  }, 'B', true),
  entry({
    id: 'm13', number: 13, type: 'matching', instruction: 'Choose the correct letter.',
    prompt: 'Where is the gamma desk?', options: matchingOpts, key: 'C',
  }, '', false),
]

describe('ReviewQuestions matching matrix', () => {
  it('renders rows x shared options with green reference, red selection, dot and aria-current', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const fig = 'data:image/png;base64,iVBORw0KGgo='
    const { container } = render(
      <ReviewQuestions entries={matchingEntries} selectedId="m11" onSelect={onSelect} figureUrl={fig} />,
    )
    expect(container.querySelector('img.rq-figure')?.getAttribute('src')).toBe(fig)
    const matrix = container.querySelector('.rq-matrix')
    expect(matrix).toBeTruthy()
    expect([...matrix.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['题目', 'A', 'B', 'C'])
    const rows = [...matrix.querySelectorAll('tbody tr')]
    expect(rows).toHaveLength(3)
    // 第 11 题：A 参考（绿 ✓）、B 我的选择（红）
    expect(rows[0].querySelectorAll('td')[0].className).toContain('is-correct')
    expect(rows[0].querySelectorAll('td')[0].textContent).toContain('✓')
    expect(rows[0].querySelectorAll('td')[1].className).toContain('is-wrong')
    // 第 12 题：B 是我的且正确（绿 + 圆点 + is-mine）
    expect(rows[1].querySelectorAll('td')[1].className).toContain('is-correct')
    expect(rows[1].querySelectorAll('td')[1].className).toContain('is-mine')
    expect(rows[1].querySelectorAll('td')[1].querySelector('.rq-dot')).toBeTruthy()
    // 选中行 aria-current 在行按钮上
    const currentBtn = screen.getByRole('button', { name: '原题第 11 题，回答错误' })
    expect(currentBtn.getAttribute('aria-current')).toBe('true')
    // 点行按钮切换题目（父层负责滚动证据/解析）
    await user.click(screen.getByRole('button', { name: '原题第 13 题，未作答' }))
    expect(onSelect).toHaveBeenCalledWith('m13')
    // 无可编辑作答控件
    expect(container.querySelectorAll('input, select, textarea')).toHaveLength(0)
    // 原始题型码不外露
    expect(screen.queryByText('matching')).toBeNull()
  })
})

describe('ReviewQuestions grouped list (other types)', () => {
  const longPrompt = 'A very long synthetic stem that must stay complete in the review pane without any truncation by ellipsis or slash splitting at all.'
  const entries = [
    entry({
      id: 'q21', number: 21, type: 'mcq', instruction: 'Choose the correct answer.',
      prompt: longPrompt, options: ['A. First shade', 'B. Second shade'], key: 'B',
    }, 'A', false),
    entry({
      id: 'q22', number: 22, type: 'mcq', instruction: 'Choose the correct answer.',
      prompt: 'Which shade is deeper?', options: ['A. Pale shade', 'B. Deep shade'], key: 'B',
    }, 'B', true),
  ]

  it('shows complete prompts for the whole consecutive group and marks choices read-only', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const { container } = render(
      <ReviewQuestions entries={entries} selectedId="q21" onSelect={onSelect} />,
    )
    expect(screen.getByText(longPrompt)).toBeTruthy()
    expect(screen.getByText('Which shade is deeper?')).toBeTruthy()
    expect(container.querySelectorAll('.rq-qblock')).toHaveLength(2)
    // 选中题块选项标记：A 红（我的）、B 绿（参考）
    const firstBlock = container.querySelector('[data-qid="q21"]')
    const items = [...firstBlock.querySelectorAll('.rq-option')]
    expect(items[0].className).toContain('is-wrong')
    expect(items[1].className).toContain('is-correct')
    // 指令只出现一次（组级），不随每题重复
    expect(screen.getAllByText('Choose the correct answer.')).toHaveLength(1)
    // 点第二题题号切换
    await user.click(screen.getByRole('button', { name: '原题第 22 题，回答正确' }))
    expect(onSelect).toHaveBeenCalledWith('q22')
    expect(container.querySelectorAll('input, select, textarea')).toHaveLength(0)
  })

  it('gap question without options shows the inline answer with status icon', () => {
    const gapEntries = [
      entry({
        id: 'g31', number: 31, type: 'gap', instruction: 'ONE WORD ONLY',
        prompt: 'The tickets cost ______ coins.', key: 'five',
      }, 'seven', false),
    ]
    const { container } = render(
      <ReviewQuestions entries={gapEntries} selectedId="g31" onSelect={vi.fn()} />,
    )
    const inline = container.querySelector('.rq-inline-answer')
    expect(inline.textContent).toContain('我的答案')
    expect(inline.textContent).toContain('seven')
    expect(inline.textContent).toContain('✕')
    expect(screen.getByText('填空题')).toBeTruthy()
    expect(screen.queryByText('gap')).toBeNull()
  })
})

describe('ReviewQuestions completion slots', () => {
  it('places read-only answer chips in situ inside native table content', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const qs = [
      entry({
        id: 's41', number: 41, type: 'gap', prompt: 'unused prompt one', key: 'alpha',
      }, 'alpha', true),
      entry({
        id: 's42', number: 42, type: 'gap', prompt: 'unused prompt two', key: 'beta',
      }, '', false),
    ]
    const groups = [{
      id: 'cg', type: 'completion', range: [41, 42],
      instructions: 'Complete the synthetic table.',
      content: [{
        t: 'table', header: 1,
        rows: [
          ['Item', 'Detail'],
          ['First item', 'value {{41}} here'],
          ['Second item', 'value {{42}} here'],
        ],
      }],
    }]
    const { container } = render(
      <ReviewQuestions
        entries={qs}
        selectedId="s41"
        onSelect={onSelect}
        groups={groups}
      />,
    )
    expect(container.querySelector('.rq-table')).toBeTruthy()
    const slot41 = screen.getByRole('button', { name: /原题第 41 题，回答正确/ })
    expect(slot41.textContent).toContain('41')
    expect(slot41.textContent).toContain('alpha')
    expect(slot41.textContent).toContain('✓')
    expect(slot41.getAttribute('aria-current')).toBe('true')
    const slot42 = screen.getByRole('button', { name: /原题第 42 题，未作答/ })
    expect(slot42.textContent).toContain('未作答')
    await user.click(slot42)
    expect(onSelect).toHaveBeenCalledWith('s42')
    expect(container.querySelectorAll('input, select, textarea')).toHaveLength(0)
  })
})

describe('ReviewQuestions figure controls', () => {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
  const options = letters.map((letter, i) => `${letter}. Synthetic option ${i + 1}`)
  const entries = Array.from({ length: 6 }, (_, i) => entry({
    id: `map${i + 1}`,
    number: 11 + i,
    type: 'map',
    instruction: 'Choose the correct letter.',
    prompt: `Synthetic map location ${i + 1}`,
    options,
    key: letters[i],
  }, letters[i], true))
  const fig = 'data:image/png;base64,iVBORw0KGgo='

  it('shows a contained map thumbnail plus 原图 toggle beside a 6x8 grid and opens an accessible pane dialog', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const { container } = render(
      <ReviewQuestions entries={entries} selectedId="map1" onSelect={onSelect} figureUrl={fig} />,
    )
    const thumb = screen.getByRole('button', { name: '放大题目原图' })
    expect(thumb.querySelector('img.rq-figure-thumb')?.getAttribute('src')).toBe(fig)
    const toggle = screen.getByRole('button', { name: '原图' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    const scroller = container.querySelector('[data-rq-matrix-scroll]')
    expect(scroller?.querySelectorAll('tbody tr')).toHaveLength(6)
    expect([...scroller.querySelectorAll('thead th')].map((th) => th.textContent))
      .toEqual(['题目', ...letters])
    expect(toggle.closest('.rq-matrix-wrap')?.contains(scroller)).toBe(true)

    await user.click(thumb)
    const dialog = screen.getByRole('dialog', { name: '题目配图原图' })
    expect(dialog.querySelector('.rq-figure-overlay-img')?.getAttribute('src')).toBe(fig)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '关闭原图' }))

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(thumb)

    await user.click(toggle)
    expect(screen.getByRole('dialog')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '关闭原图' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(toggle)

    await user.click(screen.getByRole('button', { name: '原题第 16 题，回答正确' }))
    expect(onSelect).toHaveBeenCalledWith('map6')
    expect(container.querySelectorAll('input, select, textarea')).toHaveLength(0)
  })
})
