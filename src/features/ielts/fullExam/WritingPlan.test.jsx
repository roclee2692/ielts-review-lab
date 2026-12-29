import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import WritingPlan, {
  WRITING_PLAN_FIELDS_STRICT,
  WRITING_PLAN_FIELDS_TASK1,
  WRITING_PLAN_FIELDS_TASK2,
  getWritingPlanFields,
} from './WritingPlan.jsx'

describe('fullExam/WritingPlan 字段结构', () => {
  it('Task 1 给结构与 Overview、比较分组、关键数据与单位三项', () => {
    expect(WRITING_PLAN_FIELDS_TASK1.map(f => f.id)).toEqual(['overview', 'groups', 'data'])
    expect(getWritingPlanFields(1)).toBe(WRITING_PLAN_FIELDS_TASK1)
    render(<WritingPlan taskNumber={1} value={{ overview: '总体上升' }} onChange={() => {}} />)
    expect(screen.getByLabelText('结构与 Overview')).toBeTruthy()
    expect(screen.getByLabelText('比较分组')).toBeTruthy()
    expect(screen.getByLabelText('关键数据与单位')).toBeTruthy()
    expect(screen.getByLabelText('结构与 Overview').value).toBe('总体上升')
  })

  it('Task 2 给改写、立场、两条论证链、回应另一方观点与可选结尾', () => {
    expect(WRITING_PLAN_FIELDS_TASK2.map(f => f.id)).toEqual([
      'paraphrase', 'position', 'chain1', 'chain2', 'otherView', 'conclusion',
    ])
    expect(getWritingPlanFields(2)).toBe(WRITING_PLAN_FIELDS_TASK2)
    render(<WritingPlan taskNumber={2} value={{ position: '部分同意' }} onChange={() => {}} />)
    expect(screen.getByLabelText('改写题目（问题）')).toBeTruthy()
    expect(screen.getByLabelText('我的立场').value).toBe('部分同意')
    expect(screen.getByLabelText('论证链 1')).toBeTruthy()
    expect(screen.getByLabelText('论证链 2')).toBeTruthy()
    expect(screen.getByLabelText('回应另一方观点')).toBeTruthy()
    expect(screen.getByLabelText('结尾（可选）')).toBeTruthy()
    // 论证链提示含例子与因果，与既有 t2-outline 训练口径一致。
    expect(screen.getByLabelText('论证链 1').getAttribute('placeholder')).toContain('例子')
    expect(screen.getByLabelText('论证链 1').getAttribute('placeholder')).toContain('因果')
  })

  it('strict 只给中性空白草稿便笺：无提示、无占位、关拼写检查', () => {
    expect(getWritingPlanFields(2, true)).toBe(WRITING_PLAN_FIELDS_STRICT)
    render(<WritingPlan taskNumber={2} strict value={{ scratch: '便笺内容' }} onChange={() => {}} />)
    const scratch = screen.getByLabelText('草稿便笺')
    expect(scratch.value).toBe('便笺内容')
    expect(scratch.getAttribute('placeholder')).toBe('')
    expect(scratch.getAttribute('spellcheck')).toBe('false')
    expect(scratch.getAttribute('autocorrect')).toBe('off')
    expect(screen.queryByLabelText(/论证链|立场|Overview|比较分组/)).toBeNull()
    expect(screen.queryByText(/例子|因果|回扣/)).toBeNull()
  })

  it('输入按字段回调 onChange，失焦与组词结束分别回调', () => {
    const onChange = vi.fn()
    const onBlur = vi.fn()
    const onCompositionStart = vi.fn()
    const onCompositionEnd = vi.fn()
    render(
      <WritingPlan
        taskNumber={1}
        value={{}}
        onChange={onChange}
        onBlur={onBlur}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
      />,
    )
    const area = screen.getByLabelText('比较分组')
    fireEvent.change(area, { target: { value: '上升组与下降组' } })
    expect(onChange).toHaveBeenCalledWith('groups', '上升组与下降组')
    fireEvent.compositionStart(area)
    expect(onCompositionStart).toHaveBeenCalled()
    fireEvent.compositionEnd(area)
    expect(onCompositionEnd).toHaveBeenCalled()
    fireEvent.blur(area)
    expect(onBlur).toHaveBeenCalled()
  })

  it('paused 时全部计划输入只读', () => {
    render(<WritingPlan taskNumber={2} paused value={{}} onChange={() => {}} />)
    expect(screen.getByLabelText('论证链 1').readOnly).toBe(true)
    expect(screen.getByLabelText('我的立场').readOnly).toBe(true)
  })

  it('收起按钮回调 onClose；open=false 时不渲染字段', () => {
    const onClose = vi.fn()
    const { rerender } = render(<WritingPlan taskNumber={1} value={{}} onChange={() => {}} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('收起写作计划'))
    expect(onClose).toHaveBeenCalledTimes(1)
    rerender(<WritingPlan taskNumber={1} value={{}} open={false} onChange={() => {}} />)
    expect(screen.queryByLabelText('结构与 Overview')).toBeNull()
  })
})
