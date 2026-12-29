import { describe, expect, it, vi } from 'vitest'
import { useCallback, useEffect, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import Writing, { countWritingWords, normalizeWritingTasks } from './Writing.jsx'

// 输入草稿按 rAF 合并冲刷（delay 0 连打不逐键触发 React/patch）：
// 测试里推进一帧等价于真实浏览器两次按键之间的刷新点。
async function flushWritingFrame() {
  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(() => resolve()))
  })
}

// 全部为原创合成内容，不依赖样卷文件（样卷统一由 ../cambridge/c14t1Sample.js 提供）。
const exam = {
  title: 'Synthetic Writing Exam',
  writing: {
    task1: {
      id: 'w1',
      taskNumber: 1,
      minWords: 150,
      title: 'Task 1 · Synthetic bar chart',
      prompt: 'Summarise the synthetic chart.',
      chartSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    },
    task2: {
      id: 'w2',
      taskNumber: 2,
      minWords: 250,
      title: 'Task 2 · Synthetic essay',
      prompt: 'Discuss both synthetic views.',
    },
  },
}

const baseData = { answers: {}, flags: {}, index: 0 }

function renderWriting(props = {}) {
  const patch = vi.fn()
  const utils = render(
    <Writing exam={exam} strict data={baseData} patch={patch} remaining={1800} paused={false} volume={0.5} {...props} />,
  )
  return { patch, ...utils }
}

// 迷你持久层：像真实监考外壳一样保存 data 并浅合并 patch。
function MergingHarness({ initialData = {} }) {
  const [data, setData] = useState(initialData)
  const patch = useCallback(part => setData(prev => ({ ...prev, ...part })), [])
  return <Writing exam={exam} strict data={data} patch={patch} remaining={1800} paused={false} volume={0.5} />
}

describe('fullExam/Writing', () => {
  it('渲染任务导航与第一篇题干，初始字数 0/150', () => {
    renderWriting()
    expect(screen.getByRole('button', { name: 'Task 1 · 0/150 词' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Task 2 · 0/250 词' })).toBeTruthy()
    expect(screen.getByText('Summarise the synthetic chart.')).toBeTruthy()
    expect(screen.getByTestId('writing-word-count').textContent).toContain('0 / 150')
  })

  it('标题已含 Task 1 时不重复渲染 WRITING TASK 1 kicker；标题无任务字样时 kicker 只出现一次', () => {
    renderWriting()
    // fixture 标题为 "Task 1 · Synthetic bar chart"：kicker 不应再重复一遍
    expect(screen.queryByText('WRITING TASK 1')).toBeNull()
    expect(screen.getByText('Task 1 · Synthetic bar chart')).toBeTruthy()
  })

  it('标题不含任务字样时 kicker 恰好出现一次', () => {
    const plainTitleExam = {
      ...exam,
      writing: {
        ...exam.writing,
        task1: { ...exam.writing.task1, title: 'Synthetic chart only' },
      },
    }
    render(<Writing exam={plainTitleExam} strict data={baseData} patch={() => {}} />)
    expect(screen.getAllByText('WRITING TASK 1')).toHaveLength(1)
  })

  it('输入经 patch 浅合并保存，answers 以 task.id 为键', async () => {
    const { patch } = renderWriting()
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'one two three' } })
    await flushWritingFrame()
    // 冲刷携带全部任务草稿的完整快照（另一任务未输入为空串）。
    expect(patch).toHaveBeenCalledWith({ answers: { w1: 'one two three', w2: '' } })
    // 第二次输入保留其他任务的已有草稿。
    patch.mockClear()
    fireEvent.change(area, { target: { value: 'one two three four' } })
    await flushWritingFrame()
    expect(patch).toHaveBeenCalledWith({ answers: { w1: 'one two three four', w2: '' } })
  })

  it('字数随外部 data 更新，达标后 data-met 翻转', () => {
    const { rerender } = renderWriting()
    const essay = Array.from({ length: 150 }, (_, i) => `w${i}`).join(' ')
    rerender(
      <Writing exam={exam} strict data={{ ...baseData, answers: { w1: essay } }} patch={() => {}} remaining={1800} paused={false} volume={0.5} />,
    )
    const count = screen.getByTestId('writing-word-count')
    expect(count.textContent).toContain('150 / 150')
    expect(count.getAttribute('data-met')).toBe('true')
  })

  it('字数走通用 countWords 口径：千分位/小数/连字符一个词，独立标点不计', async () => {
    renderWriting()
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'About 1,000 visitors rose by 3.5 per cent — a state-of-the-art result…' } })
    await flushWritingFrame()
    // About / 1,000 / visitors / rose / by / 3.5 / per / cent / a / state-of-the-art / result → 11
    expect(screen.getByTestId('writing-word-count').textContent).toContain('11 / 150')
  })

  it('strict 关闭拼写检查与自动纠错；非 strict 打开', () => {
    const { rerender } = renderWriting()
    let area = screen.getByLabelText('Writing Task 1 作文输入区')
    expect(area.getAttribute('spellcheck')).toBe('false')
    expect(area.getAttribute('autocorrect')).toBe('off')
    rerender(
      <Writing exam={exam} strict={false} data={baseData} patch={() => {}} remaining={1800} paused={false} volume={0.5} />,
    )
    area = screen.getByLabelText('Writing Task 1 作文输入区')
    expect(area.getAttribute('spellcheck')).toBe('true')
    expect(area.getAttribute('autocorrect')).toBe('on')
  })

  it('图表以消毒后的 img data URI 渲染，绝不内联原始 SVG', () => {
    renderWriting()
    const canvas = document.querySelector('.exam-writing-figure-canvas')
    expect(canvas.querySelector('svg')).toBeNull()
    const img = canvas.querySelector('img')
    expect(img).toBeTruthy()
    const src = img.getAttribute('src')
    expect(src.startsWith('data:image/svg+xml')).toBe(true)
    const decoded = decodeURIComponent(src)
    expect(decoded).toContain('<rect')
    expect(decoded).not.toMatch(/<script/i)
    expect(decoded).not.toContain('onload')
    expect(decoded).not.toContain('javascript:')
  })

  it('图表缩放有边界：100% 起步，可放大到上限并重置', () => {
    renderWriting()
    const level = screen.getByTestId('diagram-zoom-level')
    expect(level.textContent).toBe('100%')
    const zoomIn = screen.getByLabelText('放大图表')
    fireEvent.click(zoomIn)
    expect(level.textContent).toBe('120%')
    fireEvent.click(screen.getByLabelText('缩小图表'))
    expect(level.textContent).toBe('100%')
    expect(screen.getByLabelText('缩小图表').disabled).toBe(true)
    for (let i = 0; i < 10; i += 1) fireEvent.click(zoomIn)
    expect(level.textContent).toBe('220%')
    expect(zoomIn.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText('重置缩放'))
    expect(level.textContent).toBe('100%')
  })

  it('切换任务走 patch，切回后恢复光标位置', () => {
    render(<MergingHarness />)
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'hello world' } })
    area.setSelectionRange(3, 5)
    fireEvent.keyUp(area) // onKeyUp 会捕获当前光标位置

    fireEvent.click(screen.getByRole('button', { name: 'Task 2 · 0/250 词' }))
    expect(screen.getByText('Discuss both synthetic views.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Task 1 · 2\/150/ }))
    const restored = screen.getByLabelText('Writing Task 1 作文输入区')
    expect(restored.value).toBe('hello world')
    expect(restored.selectionStart).toBe(3)
    expect(restored.selectionEnd).toBe(5)
  })

  it('快速连打不丢字：受控值逐步增长，绝不回退、不触发更新深度崩溃', async () => {
    render(<MergingHarness />)
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    const words = []
    for (let i = 0; i < 60; i += 1) {
      words.push(`w${i}`)
      fireEvent.change(area, { target: { value: words.join(' ') } })
      expect(area.value).toBe(words.join(' '))
    }
    await flushWritingFrame()
    expect(screen.getByTestId('writing-word-count').textContent).toContain('60 / 150')
  })

  it('外壳延迟落账时切任务打字：另一篇草稿不被旧 answers 覆盖丢失', async () => {
    // 外壳把 patch 扣在队列里，凑满两笔才合并提交，制造“第一笔迟迟未落账”的窗口。
    let queue = []
    function LaggyShell() {
      const [data, setData] = useState(baseData)
      const patch = useCallback(part => {
        queue = [...queue, part]
        // 打字落账延迟；切换任务（含 index）立即落账，模拟真实外壳行为。
        if (queue.length >= 2 || part.index !== undefined) {
          const merged = queue.reduce((acc, part) => ({ ...acc, ...part }), {})
          queue = []
          setData(prev => ({ ...prev, ...merged }))
        }
      }, [])
      return <Writing exam={exam} strict data={data} patch={patch} remaining={1800} paused={false} volume={0.5} />
    }
    render(<LaggyShell />)
    const area1 = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area1, { target: { value: 'alpha draft' } }) // patch #1 被扣住
    fireEvent.click(screen.getByRole('button', { name: 'Task 2 · 0/250 词' })) // patch #2 触发合并落账
    const area2 = screen.getByLabelText('Writing Task 2 作文输入区')
    fireEvent.change(area2, { target: { value: 'beta draft' } }) // patch #3 被扣住，本地即时显示
    await flushWritingFrame()
    expect(area2.value).toBe('beta draft')
    expect(screen.getByRole('button', { name: 'Task 2 · 2/250 词' })).toBeTruthy()

    // 切回第一篇：两笔一起落账，两个草稿都完整（Task 2 以导航词数与再次切换验证）。
    fireEvent.click(screen.getByRole('button', { name: 'Task 1 · 2/150 词' }))
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe('alpha draft')
    expect(screen.getByRole('button', { name: 'Task 2 · 2/250 词' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Task 2 · 2/250 词' }))
    expect(screen.getByLabelText('Writing Task 2 作文输入区').value).toBe('beta draft')
  })

  it('刷新/重挂载后从持久 answers 恢复全文', () => {
    const persisted = { w1: 'one two three', w2: 'four five' }
    const { unmount } = render(
      <Writing exam={exam} strict data={{ ...baseData, answers: persisted }} patch={() => {}} remaining={1800} paused={false} volume={0.5} />,
    )
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe('one two three')
    unmount()
    render(
      <Writing exam={exam} strict data={{ ...baseData, answers: persisted }} patch={() => {}} remaining={1800} paused={false} volume={0.5} />,
    )
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe('one two three')
    expect(screen.getByTestId('writing-word-count').textContent).toContain('3 / 150')
  })

  it('paused 时禁写并显示暂停徽标，不重复渲染计时器', () => {
    renderWriting({ paused: true })
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    expect(area.readOnly).toBe(true)
    expect(screen.getByText('已暂停')).toBeTruthy()
    // 计时由上层持有：舞台内不出现倒计时文本。
    expect(screen.queryByText(/剩余|倒计时/)).toBeNull()
  })

  it('严格模式展开计划后仍不出现任何教学内容（只有中性空白草稿）', () => {
    renderWriting({ strict: true })
    fireEvent.click(screen.getByRole('button', { name: '计划' }))
    expect(screen.getByLabelText('草稿便笺')).toBeTruthy()
    expect(screen.queryByText(/首段|Overview|结尾|checklist|建议.*立场|论证链|比较分组/)).toBeNull()
    expect(screen.queryByLabelText(/结构与 Overview|论证链|我的立场/)).toBeNull()
  })

  it('没有写作任务时给出空态', () => {
    render(<Writing exam={{ writing: {} }} strict data={baseData} patch={() => {}} />)
    expect(screen.getByText('本场考试没有写作任务。')).toBeTruthy()
  })
})

describe('末字符同步落盘（pagehide/交卷早于 rAF）', () => {
  it('pagehide 早于 rAF：末字符经 syncCommit 同步落盘，绝不滞留在待冲刷队列', async () => {
    const syncCommit = vi.fn()
    renderWriting({ syncCommit })
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'survives the closing frame' } })
    // 不等 rAF 直接关页：同步冲刷必须已经携带完整末字符
    fireEvent(window, new Event('pagehide'))
    expect(syncCommit).toHaveBeenCalledWith({ answers: { w1: 'survives the closing frame', w2: '' } })
  })

  it('stageFlushRef 桥：外壳在超时/交卷前可触发同步冲刷（含最后输入的完整文本）', () => {
    const syncCommit = vi.fn()
    const stageFlushRef = { current: null }
    renderWriting({ syncCommit, stageFlushRef })
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'bridge flush keeps last char' } })
    expect(stageFlushRef.current).toBeTypeOf('function')
    stageFlushRef.current()
    expect(syncCommit).toHaveBeenCalledWith({ answers: { w1: 'bridge flush keeps last char', w2: '' } })
  })

  it('无待冲刷时桥与 pagehide 均零开销（不触发 syncCommit）', () => {
    const syncCommit = vi.fn()
    const stageFlushRef = { current: null }
    renderWriting({ syncCommit, stageFlushRef })
    fireEvent(window, new Event('pagehide'))
    stageFlushRef.current()
    expect(syncCommit).not.toHaveBeenCalled()
  })

  it('每次输入立即同步落盘，不等 rAF 或外壳回显', () => {
    const syncCommit = vi.fn()
    renderWriting({ syncCommit })
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'immediate tail' } })
    expect(syncCommit).toHaveBeenCalledWith({ answers: { w1: 'immediate tail', w2: '' } })
  })

  it('外壳已回显最新全文但尚未落盘：pagehide 仍保住末字符（强制 lost-tail 路径）', async () => {
    // 外壳 patch 立即把最新值回显进 data，却不负责持久化；
    // 持久化只由 syncCommit 承担，模拟 React 状态已更新、useEffect 落盘尚未发生的窗口。
    const persisted = { value: { w1: '', w2: '' } }
    function EchoWithoutPersistShell() {
      const [data, setData] = useState(baseData)
      const shellPatch = useCallback(part => setData(prev => ({ ...prev, ...part })), [])
      const syncCommit = useCallback(part => {
        if (part.answers) persisted.value = { ...part.answers }
      }, [])
      return (
        <Writing
          exam={exam}
          strict
          data={data}
          patch={shellPatch}
          syncCommit={syncCommit}
          remaining={1800}
          paused={false}
          volume={0.5}
        />
      )
    }
    render(<EchoWithoutPersistShell />)
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'trail chars before reload' } })
    await flushWritingFrame()
    // 旧实现：rAF 已把全文回显给外壳，但同步落盘要等离开时机；
    // 若此刻刷新且 pagehide 因「外部已等值」提前返回，尾部字符就丢失。
    expect(persisted.value).toEqual({ w1: 'trail chars before reload', w2: '' })
    fireEvent(window, new Event('pagehide'))
    expect(persisted.value).toEqual({ w1: 'trail chars before reload', w2: '' })
    expect(area.value).toBe('trail chars before reload')
  })
})

describe('草稿合并与失焦冲刷（外壳重渲染/回声/恢复）', () => {
  it('外壳重渲染但外部回答未变：待冲刷输入全文保留，rAF 冲刷仍送完整草稿', async () => {
    const { rerender, patch } = renderWriting()
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'typed but not flushed' } })
    rerender(
      <Writing exam={exam} strict data={{ ...baseData, answers: { w1: '', w2: '' } }} patch={patch} remaining={1800} paused={false} volume={0.5} />,
    )
    expect(area.value).toBe('typed but not flushed')
    await flushWritingFrame()
    expect(patch).toHaveBeenCalledWith({ answers: { w1: 'typed but not flushed', w2: '' } })
  })

  it('外部恢复新快照：陈旧未冲刷草稿让位，其他任务外部改动同时合并', () => {
    const { rerender, patch } = renderWriting()
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'stale local draft' } })
    rerender(
      <Writing exam={exam} strict data={{ ...baseData, answers: { w1: 'restored from store', w2: 'other task' } }} patch={patch} remaining={1800} paused={false} volume={0.5} />,
    )
    expect(area.value).toBe('restored from store')
    expect(screen.getByRole('button', { name: 'Task 2 · 2/250 词' })).toBeTruthy()
  })

  it('外壳回声落后于继续输入时不回退：保留更新的本地草稿', async () => {
    const { rerender, patch } = renderWriting()
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'echo' } })
    await flushWritingFrame()
    patch.mockClear()
    fireEvent.change(area, { target: { value: 'echo plus newer' } })
    rerender(
      <Writing exam={exam} strict data={{ ...baseData, answers: { w1: 'echo', w2: '' } }} patch={patch} remaining={1800} paused={false} volume={0.5} />,
    )
    expect(area.value).toBe('echo plus newer')
    await flushWritingFrame()
    expect(patch).toHaveBeenCalledWith({ answers: { w1: 'echo plus newer', w2: '' } })
  })

  it('元素失焦与窗口 blur 均同步落盘，不等 rAF', () => {
    const syncCommit = vi.fn()
    renderWriting({ syncCommit })
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'blur flushes this' } })
    fireEvent.blur(area)
    expect(syncCommit).toHaveBeenCalledWith({ answers: { w1: 'blur flushes this', w2: '' } })
    syncCommit.mockClear()
    fireEvent.change(area, { target: { value: 'window blur flushes this' } })
    fireEvent(window, new Event('blur'))
    expect(syncCommit).toHaveBeenCalledWith({ answers: { w1: 'window blur flushes this', w2: '' } })
  })
})

describe('迟到回声确定性与在途 patch 落盘（RC1 回归）', () => {
  it('外壳延迟 12+ 帧后返回最旧自家 answers 对象：不回退更新输入（含重复内容与跨任务）', async () => {
    // 同挂载延迟外壳：patch 全部扣在队列里，只有切任务(index)时才合并落账；
    // 回声按 exact 对象引用返回（与真实 ExamRunner makePatch 一致）。
    let queue = []
    const echoControl = { applyAt: () => {} }
    function DelayedShell() {
      const [data, setData] = useState(baseData)
      const patch = useCallback(part => {
        queue = [...queue, part]
        if (part.index !== undefined) {
          const merged = queue.reduce((acc, p) => ({ ...acc, ...p }), {})
          queue = []
          setData(prev => ({ ...prev, ...merged }))
        }
      }, [])
      useEffect(() => {
        echoControl.applyAt = (idx) => {
          const part = queue[idx]
          setData(prev => ({ ...prev, answers: part.answers }))
        }
      }, [])
      return <Writing exam={exam} strict data={data} patch={patch} remaining={1800} paused={false} volume={0.5} />
    }
    render(<DelayedShell />)
    const area1 = screen.getByLabelText('Writing Task 1 作文输入区')
    const repeats = n => Array.from({ length: n }, () => 'repeat').join(' ')
    // 12+ 次已冲刷草稿（每次一帧，patch 被外壳扣住未回显）
    for (let i = 1; i <= 12; i += 1) {
      fireEvent.change(area1, { target: { value: repeats(i) } })
      await flushWritingFrame()
    }
    expect(queue.length).toBe(12)
    // 继续输入更新值（待冲刷），此时外壳返回最旧的第 1 帧回声对象
    fireEvent.change(area1, { target: { value: repeats(13) } })
    act(() => echoControl.applyAt(0))
    expect(area1.value).toBe(repeats(13))
    // 重复内容：删回第 1 帧同值并冲刷，再输入更新值，返回同一最旧回声仍不回退
    fireEvent.change(area1, { target: { value: repeats(1) } })
    await flushWritingFrame()
    fireEvent.change(area1, { target: { value: repeats(2) } })
    act(() => echoControl.applyAt(0))
    expect(area1.value).toBe(repeats(2))

    // 跨任务：切到 Task 2 后同样 12+ 帧在途 + 未冲刷更新值，最旧回声不回退本任务
    fireEvent.click(screen.getByRole('button', { name: 'Task 2 · 0/250 词' }))
    const area2 = screen.getByLabelText('Writing Task 2 作文输入区')
    for (let i = 1; i <= 12; i += 1) {
      fireEvent.change(area2, { target: { value: repeats(i).replaceAll('repeat', 'beta') } })
      await flushWritingFrame()
    }
    fireEvent.change(area2, { target: { value: repeats(13).replaceAll('repeat', 'beta') } })
    act(() => echoControl.applyAt(0))
    expect(area2.value).toBe(repeats(13).replaceAll('repeat', 'beta'))
    // 切回 Task 1：第一篇更新草稿仍完整
    fireEvent.click(screen.getByRole('button', { name: /Task 1 ·/ }))
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe(repeats(2))
  })

  it('rAF 已冲刷但外壳未回显：桥与 pagehide 仍经 syncCommit 落盘；回显确认后零开销', async () => {
    const syncCommit = vi.fn()
    const stageFlushRef = { current: null }
    const { rerender, patch } = renderWriting({ syncCommit, stageFlushRef })
    const area = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(area, { target: { value: 'frame flushed tail' } })
    // 逐键同步落盘已在输入时发生（见上一组回归）；此处只验证在途帧的桥/pagehide 落盘。
    syncCommit.mockClear()
    await flushWritingFrame() // patch 已发出，pending=false，外壳尚未回显
    expect(syncCommit).not.toHaveBeenCalled()
    stageFlushRef.current?.()
    expect(syncCommit).toHaveBeenCalledWith({ answers: { w1: 'frame flushed tail', w2: '' } })
    syncCommit.mockClear()
    fireEvent(window, new Event('pagehide'))
    expect(syncCommit).toHaveBeenCalledWith({ answers: { w1: 'frame flushed tail', w2: '' } })
    // 外壳回显同值后确认落盘：桥与 pagehide 恢复零开销
    rerender(
      <Writing exam={exam} strict data={{ ...baseData, answers: { w1: 'frame flushed tail', w2: '' } }} patch={patch} remaining={1800} paused={false} volume={0.5} syncCommit={syncCommit} stageFlushRef={stageFlushRef} />,
    )
    syncCommit.mockClear()
    stageFlushRef.current?.()
    fireEvent(window, new Event('pagehide'))
    expect(syncCommit).not.toHaveBeenCalled()
  })
})

describe('写作计划（计划 ↔ 写作）', () => {
  it('非 strict 默认展开计划：独立 plans patch 落盘，不进 answers、不计词数', async () => {
    const { patch } = renderWriting({ strict: false })
    const overview = screen.getByLabelText('结构与 Overview')
    expect(screen.getByLabelText('比较分组')).toBeTruthy()
    expect(screen.getByLabelText('关键数据与单位')).toBeTruthy()
    fireEvent.change(overview, { target: { value: 'overall rising trend' } })
    await flushWritingFrame()
    expect(patch).toHaveBeenCalledWith({ plans: { w1: { overview: 'overall rising trend' }, w2: {} } })
    expect(patch.mock.calls.some(([part]) => JSON.stringify(part.answers ?? '').includes('overall rising')))
      .toBe(false)
    expect(screen.getByTestId('writing-word-count').textContent).toContain('0 / 150')
    expect(screen.getByRole('button', { name: 'Task 1 · 0/150 词' })).toBeTruthy()
  })

  it('Task 2 计划字段齐备', () => {
    const { rerender, patch } = renderWriting({ strict: false })
    rerender(
      <Writing exam={exam} strict={false} data={{ ...baseData, index: 1 }} patch={patch} remaining={1800} paused={false} volume={0.5} />,
    )
    expect(screen.getByLabelText('改写题目（问题）')).toBeTruthy()
    expect(screen.getByLabelText('我的立场')).toBeTruthy()
    expect(screen.getByLabelText('论证链 1')).toBeTruthy()
    expect(screen.getByLabelText('论证链 2')).toBeTruthy()
    expect(screen.getByLabelText('回应另一方观点')).toBeTruthy()
    expect(screen.getByLabelText('结尾（可选）')).toBeTruthy()
  })

  it('计划↔写作切换与收起：来回切换保留计划文本与作文草稿', async () => {
    renderWriting({ strict: false })
    const essay = screen.getByLabelText('Writing Task 1 作文输入区')
    fireEvent.change(essay, { target: { value: 'essay draft body' } })
    fireEvent.change(screen.getByLabelText('结构与 Overview'), { target: { value: 'plan note here' } })
    await flushWritingFrame()
    fireEvent.click(screen.getByRole('button', { name: '写作' }))
    expect(screen.queryByLabelText('结构与 Overview')).toBeNull()
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe('essay draft body')
    fireEvent.click(screen.getByRole('button', { name: '计划' }))
    expect(screen.getByLabelText('结构与 Overview').value).toBe('plan note here')
    fireEvent.click(screen.getByLabelText('收起写作计划'))
    expect(screen.queryByLabelText('结构与 Overview')).toBeNull()
    expect(screen.getByRole('button', { name: '写作' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('切任务前未冲刷的计划同步落盘：两篇计划与草稿各自完整', async () => {
    function MergeShell() {
      const [data, setData] = useState(baseData)
      const patch = useCallback(part => setData(prev => ({ ...prev, ...part })), [])
      return <Writing exam={exam} strict={false} data={data} patch={patch} remaining={1800} paused={false} volume={0.5} />
    }
    render(<MergeShell />)
    fireEvent.change(screen.getByLabelText('结构与 Overview'), { target: { value: 'task one plan' } })
    fireEvent.change(screen.getByLabelText('Writing Task 1 作文输入区'), { target: { value: 'task one essay' } })
    // 不等 rAF 直接切任务：同步冲刷必须保住计划与作文
    fireEvent.click(screen.getByRole('button', { name: 'Task 2 · 0/250 词' }))
    fireEvent.change(screen.getByLabelText('论证链 1'), { target: { value: 'task two chain' } })
    await flushWritingFrame()
    fireEvent.click(screen.getByRole('button', { name: /Task 1 ·/ }))
    expect(screen.getByLabelText('结构与 Overview').value).toBe('task one plan')
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe('task one essay')
    fireEvent.click(screen.getByRole('button', { name: /Task 2 · 0\/250/ }))
    expect(screen.getByLabelText('论证链 1').value).toBe('task two chain')
  })

  it('外部恢复快照：data.plans 覆盖显示且与恢复作文各自独立', () => {
    const { rerender, patch } = renderWriting({ strict: false })
    rerender(
      <Writing
        exam={exam}
        strict={false}
        data={{ ...baseData, answers: { w1: 'restored essay' }, plans: { w1: { overview: 'restored plan' } } }}
        patch={patch}
        remaining={1800}
        paused={false}
        volume={0.5}
      />,
    )
    expect(screen.getByLabelText('结构与 Overview').value).toBe('restored plan')
    expect(screen.getByLabelText('Writing Task 1 作文输入区').value).toBe('restored essay')
    expect(screen.getByTestId('writing-word-count').textContent).toContain('2 / 150')
  })

  it('strict 默认收起；展开只有空白便笺、无提示无拼写检查，切换后保留', async () => {
    const { patch } = renderWriting({ strict: true })
    expect(screen.queryByLabelText('草稿便笺')).toBeNull()
    expect(screen.getByRole('button', { name: '写作' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '计划' }))
    const scratch = screen.getByLabelText('草稿便笺')
    expect(scratch.getAttribute('placeholder')).toBe('')
    expect(scratch.getAttribute('spellcheck')).toBe('false')
    expect(scratch.getAttribute('autocorrect')).toBe('off')
    fireEvent.change(scratch, { target: { value: 'neutral note' } })
    await flushWritingFrame()
    expect(patch).toHaveBeenCalledWith({ plans: { w1: { scratch: 'neutral note' }, w2: {} } })
    expect(screen.getByTestId('writing-word-count').textContent).toContain('0 / 150')
    fireEvent.click(screen.getByRole('button', { name: '写作' }))
    fireEvent.click(screen.getByRole('button', { name: '计划' }))
    expect(screen.getByLabelText('草稿便笺').value).toBe('neutral note')
  })

  it('IME 组词期间不逐键同步落盘，compositionend 立即同步最新计划', () => {
    const syncCommit = vi.fn()
    renderWriting({ strict: false, syncCommit })
    const overview = screen.getByLabelText('结构与 Overview')
    fireEvent.compositionStart(overview)
    fireEvent.change(overview, { target: { value: 'ni' } })
    fireEvent.change(overview, { target: { value: '你好' } })
    expect(syncCommit).not.toHaveBeenCalled()
    fireEvent.compositionEnd(overview)
    expect(syncCommit).toHaveBeenCalledWith({ plans: { w1: { overview: '你好' }, w2: {} } })
  })

  it('IME 组词期间不落盘，组词结束才统一冲刷计划', async () => {
    const { patch } = renderWriting({ strict: false })
    const overview = screen.getByLabelText('结构与 Overview')
    fireEvent.compositionStart(overview)
    fireEvent.change(overview, { target: { value: 'composing text' } })
    await flushWritingFrame()
    expect(patch.mock.calls.some(([part]) => part.plans !== undefined)).toBe(false)
    fireEvent.compositionEnd(overview)
    await flushWritingFrame()
    expect(patch).toHaveBeenCalledWith({ plans: { w1: { overview: 'composing text' }, w2: {} } })
  })

  it('pagehide 早于 rAF：计划经 syncCommit 同步落盘', async () => {
    const syncCommit = vi.fn()
    renderWriting({ strict: false, syncCommit })
    fireEvent.change(screen.getByLabelText('结构与 Overview'), { target: { value: 'last frame plan' } })
    fireEvent(window, new Event('pagehide'))
    expect(syncCommit).toHaveBeenCalledWith({ plans: { w1: { overview: 'last frame plan' }, w2: {} } })
  })

  it('paused 时计划只读且已写内容不丢', async () => {
    const { rerender, patch } = renderWriting({ strict: false })
    fireEvent.change(screen.getByLabelText('结构与 Overview'), { target: { value: 'pause keeps plan' } })
    await flushWritingFrame()
    rerender(
      <Writing exam={exam} strict={false} data={baseData} patch={patch} remaining={1800} paused volume={0.5} />,
    )
    const overview = screen.getByLabelText('结构与 Overview')
    expect(overview.readOnly).toBe(true)
    expect(overview.value).toBe('pause keeps plan')
  })

  it('复制只含作文：计划文本绝不进入剪贴板', async () => {
    const writeText = vi.fn(async () => {})
    const originalClipboard = navigator.clipboard
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      renderWriting({ strict: false })
      fireEvent.change(screen.getByLabelText('结构与 Overview'), { target: { value: 'secret plan phrase' } })
      fireEvent.change(screen.getByLabelText('Writing Task 1 作文输入区'), { target: { value: 'visible essay body words' } })
      await flushWritingFrame()
      fireEvent.click(screen.getByRole('button', { name: '复制题目和完整作文' }))
      await flushWritingFrame()
      expect(writeText).toHaveBeenCalledTimes(1)
      const copied = String(writeText.mock.calls[0][0])
      expect(copied).toContain('visible essay body words')
      expect(copied).not.toContain('secret plan phrase')
    } finally {
      Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true })
    }
  })
})

describe('writing 工具函数', () => {
  it('countWritingWords 委托通用 countWords（空白分词为其子集）', () => {
    expect(countWritingWords('')).toBe(0)
    expect(countWritingWords('   \n  ')).toBe(0)
    expect(countWritingWords('one two  three\nfour')).toBe(4)
    expect(countWritingWords('1,000 visitors, 3.5 per cent, well-known — done.')).toBe(7)
  })

  it('normalizeWritingTasks 兼容 task1/task2 与 tasks 数组，并补默认字段', () => {
    expect(normalizeWritingTasks(exam).map(t => t.id)).toEqual(['w1', 'w2'])
    const arrayForm = normalizeWritingTasks({ writing: { tasks: [{ id: 'x', prompt: 'p' }] } })
    expect(arrayForm[0]).toMatchObject({ id: 'x', taskNumber: 1, minWords: 150 })
  })
})
