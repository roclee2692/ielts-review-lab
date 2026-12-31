import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DictationLab from './DictationLab.jsx'
import { IeltsProvider } from '../context/IeltsContext.jsx'
import { MemoryRouter } from 'react-router-dom'

let view
let spoken = []

function installSpeech() {
  spoken = []
  spoken.voices = []
  let current = null
  const synth = {
    getVoices: () => [
      { name: 'Samantha', lang: 'en-US', localService: true },
      { name: 'Alex', lang: 'en-US', localService: true },
      { name: 'Daniel', lang: 'en-GB', localService: true },
      { name: 'Kate', lang: 'en-GB', localService: true },
      { name: 'Karen', lang: 'en-AU', localService: true },
      { name: 'Lee', lang: 'en-AU', localService: true },
    ],
    speak(utterance) {
      spoken.push(utterance.text)
      spoken.voices.push(utterance.voice?.name || '')
      current = utterance
      utterance.onstart?.()
      setTimeout(() => {
        if (current !== utterance) return
        current = null
        utterance.onend?.()
      }, 40)
    },
    cancel() {
      if (!current) return
      const old = current
      current = null
      try {
        old.onerror?.({ error: 'canceled' })
      } catch {
        /* ignore */
      }
    },
    addEventListener() {},
    removeEventListener() {},
  }
  vi.stubGlobal('speechSynthesis', synth)
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
}

const advance = ms => act(() => { vi.advanceTimersByTime(ms) })
const renderLab = () => {
  act(() => { view = render(<MemoryRouter><IeltsProvider><DictationLab /></IeltsProvider></MemoryRouter>) })
  if (!screen.queryByLabelText('听写答案')) {
    fireEvent.change(screen.getByLabelText('首字母'), { target: { value: 'D' } })
    fireEvent.click(screen.getByRole('button', { name: '开始训练' }))
  }
}
const currentInput = () => screen.getByLabelText('听写答案')
const saved = () => JSON.parse(localStorage.getItem('irl-dictation-lab-v1'))
const wid = value => String(value).trim().toLowerCase()

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  localStorage.setItem('irl-dictation-rhythm-v1', JSON.stringify({delay:0,replay:'wrong'}))
  installSpeech()
})

afterEach(() => {
  if (view) view.unmount()
  view = undefined
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('DictationLab · 首屏列表练习', () => {
  it('starts in list practice, hides the current answer, gives first-mistake feedback and settles partially', () => {
    renderLab()
    advance(50)
    expect(spoken).toHaveLength(1)
    const target1 = spoken[0]
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    expect(screen.getByText('计时中')).toBeTruthy()
    // The current answer and future words are not rendered before reveal.
    expect(document.querySelector('.dlab').textContent).not.toContain(target1)
    expect(document.querySelectorAll('.dlab-future').length).toBe(9)

    const input = currentInput()
    expect(document.activeElement).toBe(input)

    // First wrong answer: inline feedback, input kept, automatic replay of the correct word.
    fireEvent.change(input, { target: { value: 'zzzz' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('zzzz')
    expect(screen.getByLabelText(`正确拼写 ${target1}`)).toBeTruthy()
    expect(spoken[spoken.length - 1]).toBe(target1)
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    expect(saved().activeRound.items[0]).toMatchObject({ firstAnswer: 'zzzz', firstCorrect: false, resolved: false })

    // Correcting the original word in place records 已订正 and auto-advances without Enter.
    fireEvent.change(input, { target: { value: target1 } })
    expect(screen.getByText('已答 1 / 10')).toBeTruthy()
    const firstRow = document.querySelector('.dlab-answered')
    expect(firstRow.textContent).toContain('zzzz')
    expect(firstRow.textContent).toContain(target1)
    expect(firstRow.textContent).toContain('已订正')
    expect(saved().activeRound.items[0]).toMatchObject({ firstCorrect: false, corrected: true, resolved: true })
    expect(spoken[spoken.length - 1]).not.toBe(target1)

    // Second word: exact match auto-passes while typing (no Enter needed).
    advance(50)
    const target2 = spoken[spoken.length - 1]
    fireEvent.change(currentInput(), { target: { value: target2 } })
    expect(screen.getByText('已答 2 / 10')).toBeTruthy()
    expect(document.querySelectorAll('.dlab-answered')[1].textContent).toContain('一次写对')

    // Third word: Tab skips and counts as resolved, with the draft kept.
    advance(50)
    const target3 = spoken[spoken.length - 1]
    fireEvent.change(currentInput(), { target: { value: 'draft3' } })
    fireEvent.keyDown(currentInput(), { key: 'Tab' })
    expect(screen.getByText('已答 3 / 10')).toBeTruthy()
    expect(document.querySelectorAll('.dlab-answered')[2].textContent).toContain('跳过')
    expect(saved().activeRound.items[2]).toMatchObject({ skipped: true, firstAnswer: 'draft3', firstCorrect: false, resolved: true })
    expect(spoken[spoken.length - 1]).not.toBe(target3)
    advance(50)
    // Leave an unsubmitted draft on the 4th question before settling early.
    fireEvent.change(currentInput(), { target: { value: 'draft' } })

    // 先练到这里 → partial settlement covering only the 3 resolved questions.
    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    expect(screen.getByText(/阶段结算/)).toBeTruthy()
    expect(document.querySelector('.settle-sub').textContent).toContain('只统计已作答的 3 题')
    expect(document.querySelector('.settle-rate').textContent).toContain('1/3')
    expect(screen.getByRole('button', { name: /续练剩余 7 个/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /强化 2 词/ })).toBeTruthy()
    const afterSettle = saved()
    expect(afterSettle.activeRound).toMatchObject({ stage: 'settled', partial: true })
    expect(afterSettle.activeRound.items.filter(item => item.resolved)).toHaveLength(3)
    expect(afterSettle.queue.sort()).toEqual([wid(target1), wid(target3)].sort())

    // Resume the remaining 7 with the draft still intact on the unanswered current question.
    fireEvent.click(screen.getByRole('button', { name: /续练剩余 7 个/ }))
    expect(screen.getByText('已答 3 / 10')).toBeTruthy()
    expect(screen.getByRole('button', { name: '列表' })).toBeTruthy()
    expect(saved().activeRound).toMatchObject({ stage: 'answering', partial: false })
    advance(50)
    expect(currentInput().value).toBe('draft')
  })

  it('runs a full round, reports 100% timed accuracy and turns the primary action into 完成', () => {
    renderLab()
    advance(50)
    for (let i = 0; i < 10; i++) {
      advance(50)
      const target = spoken[spoken.length - 1]
      fireEvent.change(currentInput(), { target: { value: target } })
      if (i < 9) expect(screen.getByText(`已答 ${i + 1} / 10`)).toBeTruthy()
    }
    expect(screen.getByText(/第 1 轮完成/)).toBeTruthy()
    expect(document.querySelector('.settle-score').textContent.replace(/\s+/g, ' ').trim()).toBe('10 / 10')
    expect(document.querySelector('.settle-summary').textContent).toContain('首答正确 10')
    expect(document.querySelector('.settle-rate').textContent).toContain('100%（10/10）')
    expect(screen.getByRole('button', { name: '完成' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /开始越刷越少 · 0 词/ }).disabled).toBe(true)

    // 混合乱序 preview: 0 targets + 0 recent-new + 3 known = 3 words.
    fireEvent.click(screen.getByRole('button', { name: '混合乱序' }))
    expect(document.querySelector('.settle-preview').textContent).toContain('目标 0 + 新学 0 + 已会 3')
    const startMixed = screen.getByRole('button', { name: /确认并开始混合乱序 · 3 词/ })
    expect(startMixed.disabled).toBe(false)
    fireEvent.click(startMixed)
    expect(screen.getByText('已答 0 / 3')).toBeTruthy()
    expect(saved().activeRound).toMatchObject({ origin: 'mixed', mode: 'practice' })
    expect(saved().activeRound.items).toHaveLength(3)
    expect(saved().rounds).toHaveLength(1)
    expect(saved().rounds[0]).toMatchObject({ no: 1, stage: 'settled' })
  })
})

describe('DictationLab · 强化跟写与直接重听写', () => {
  it('strengthens wrong words inline with type-to-advance reps, then starts a blind retest', () => {
    renderLab()
    advance(50)
    // Build three resolved items: 1 wrong+corrected, 1 correct, 1 skipped → 2 default targets.
    const target1 = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'zzzz' } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    fireEvent.change(currentInput(), { target: { value: target1 } })
    advance(50)
    const target2 = spoken[spoken.length - 1]
    fireEvent.change(currentInput(), { target: { value: target2 } })
    advance(50)
    const target3 = spoken[spoken.length - 1]
    fireEvent.keyDown(currentInput(), { key: 'Tab' })
    advance(50)

    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    expect(document.querySelector('.settle-summary').textContent).toContain('首答错误 1')
    fireEvent.click(screen.getByRole('tab', { name: '跳过 1' }))
    expect(document.querySelectorAll('.settle-row')).toHaveLength(1)
    expect(document.querySelector('.settle-row').textContent).toContain(target3)
    expect(screen.getByRole('button', { name: '强化 1 词' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '全部 3' }))
    const strengthen = screen.getByRole('button', { name: /强化 2 词/ })
    fireEvent.click(strengthen)
    advance(60)

    // First target auto-plays and opens inline without hiding the settlement list.
    expect(document.querySelector('.fw-word').textContent).toBe(target1)
    expect(document.querySelector('.settle').textContent).toContain('首答正确')
    expect(document.querySelector('.fw-scope').textContent).toContain('词 1 / 2')
    const fwInput = screen.getByLabelText('跟写输入')
    expect(document.activeElement).toBe(fwInput)

    // Three typed repetitions; every correct full match clears and advances the dots.
    for (let rep = 1; rep <= 3; rep++) {
      fireEvent.change(fwInput, { target: { value: target1[0] } })
      fireEvent.change(fwInput, { target: { value: target1 } })
      expect(document.querySelector('.fw-count').textContent).toContain(`${rep} / 3`)
      if (rep < 3) expect(fwInput.value).toBe('')
    }
    advance(600)
    // Second target is now expanded and playing.
    expect(document.querySelector('.fw-word').textContent).toBe(target3)
    expect(document.querySelector('.fw-scope').textContent).toContain('词 2 / 2')
    expect(spoken[spoken.length - 1]).toBe(target3)
    const fwInput2 = screen.getByLabelText('跟写输入')
    for (let rep = 1; rep <= 3; rep++) {
      fireEvent.change(fwInput2, { target: { value: target3[0] } })
      fireEvent.change(fwInput2, { target: { value: target3 } })
    }
    advance(600)
    // Last word done: panel closes and the settlement banner offers the next moves.
    expect(screen.queryByLabelText('跟写输入')).toBeNull()
    const banner = document.querySelector('.settle-follow-banner')
    expect(banner.textContent).toContain('已跟写')
    expect(banner.textContent).toContain('2')
    expect(banner.textContent).toContain('现在盲听 2 词')

    // Blind retest: new test round, entered before the audio ends (early) is allowed.
    fireEvent.click(screen.getByRole('button', { name: /现在盲听 2 词/ }))
    expect(screen.getByText('已答 0 / 2')).toBeTruthy()
    expect(saved().activeRound).toMatchObject({ origin: 'retest', mode: 'test' })
    expect(spoken[spoken.length - 1]).toBe(target1)
    advance(50)
    // Test mode does not auto-judge while typing; Enter submits.
    fireEvent.change(currentInput(), { target: { value: target1 } })
    expect(screen.getByText('已答 0 / 2')).toBeTruthy()
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    expect(screen.getByText('已答 1 / 2')).toBeTruthy()
    advance(50)
    fireEvent.change(currentInput(), { target: { value: 'nope' } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    expect(screen.getByText(/第 2 轮完成/)).toBeTruthy()
    expect(document.querySelector('.settle-summary').textContent).toContain('首答错误 1')
    // Shrinking queue keeps only the failed target.
    expect(saved().queue).toEqual([wid(target3)])
    expect(screen.getByRole('button', { name: /开始越刷越少 · 1 词/ }).disabled).toBe(false)
  })

  it('runs the skippable three-stage drill: full word → tricky fragment → masked, with audio kept on', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'zzzz' } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    fireEvent.change(currentInput(), { target: { value: target } })
    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    fireEvent.click(screen.getByRole('button', { name: /强化错词 1 词/ }))
    advance(60)

    // Default follow-write stays on single-word reps; the learner can switch to three stages.
    expect(screen.getByRole('button', { name: '三阶段听写' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '三阶段听写' }))
    expect(document.querySelector('.fw-cap').textContent).toContain('三阶段 1/3')
    expect(document.querySelector('.fw-word').textContent).toBe(target)
    expect(document.querySelectorAll('.fw-stage[data-state]')).toHaveLength(3)
    const fwInput = () => screen.getByLabelText('跟写输入')

    // Stage 1 → 2: full word becomes a dotted word with only the tricky fragment visible.
    fireEvent.change(fwInput(), { target: { value: target } })
    advance(200)
    expect(document.querySelector('.fw-cap').textContent).toContain('三阶段 2/3')
    expect(document.querySelector('.fw-fragment').textContent).toContain('·')
    expect(document.querySelector('.fw-fragment mark')).toBeTruthy()
    expect(document.querySelector('.fw-word').textContent).not.toBe(target)
    expect(fwInput().value).toBe('')

    // Stage 2 → 3: spelling hints disappear completely.
    fireEvent.change(fwInput(), { target: { value: target } })
    advance(200)
    expect(document.querySelector('.fw-cap').textContent).toContain('三阶段 3/3')
    expect(document.querySelector('.fw-word')).toBeNull()
    expect(document.querySelector('.fw-hint')).toBeNull()
    expect(document.querySelector('.fw').getAttribute('aria-label')).toContain('已遮住拼写')

    // Stage 3 done → the last word finishes and offers the blind retest.
    fireEvent.change(fwInput(), { target: { value: target } })
    advance(600)
    expect(screen.queryByLabelText('跟写输入')).toBeNull()
    expect(document.querySelector('.settle-follow-banner').textContent).toContain('已跟写 1 词')
  })
})

describe('DictationLab · 错因诊断与建议', () => {
  it('keeps the cause learner-owned, supports clearing and inline follow-write', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'zzzz' } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    fireEvent.change(currentInput(), { target: { value: target } })
    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    expect(saved().activeRound.items[0].cause).toBeFalsy()
    expect(document.querySelector('.settle-diagnosis')).toBeNull()
    fireEvent.click(screen.getByLabelText('标记 '+target+' 的错因'))
    fireEvent.click(screen.getByRole('button',{name:'拼错了'}))
    expect(saved().activeRound.items[0].cause).toBe('拼错了')
    fireEvent.click(screen.getByRole('button',{name:'清除原因'}))
    expect(saved().activeRound.items[0].cause).toBeFalsy()
    fireEvent.click(screen.getByLabelText('标记 '+target+' 的错因'))
    fireEvent.click(screen.getByRole('button',{name:'跟写这个词'}))
    advance(60)
    expect(screen.getByLabelText('跟写输入')).toBeTruthy()
  })
})

describe('DictationLab · 超时与看答案', () => {
  it('keeps the answer hidden at timeout, lets the learner reveal or keep typing, and records corrections', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'wrng' } })
    advance(20000)
    expect(screen.getByText(/已超时：输入已保留，可以继续盲写/)).toBeTruthy()
    expect(document.querySelector('.dlab').textContent).not.toContain(target)
    expect(currentInput().value).toBe('wrng')
    expect(saved().activeRound.items[0]).toMatchObject({ expired: true, revealed: false, resolved: false })

    // Reveal shows the diff + meaning, but the first answer stays locked as wrong.
    fireEvent.click(screen.getByRole('button', { name: /^看答案/ }))
    expect(screen.getByLabelText(`正确拼写 ${target}`)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /^继续/ })[0])
    expect(screen.getByText('已答 1 / 10')).toBeTruthy()
    expect(document.querySelectorAll('.dlab-answered')[0].textContent).toContain('超时')
    expect(document.querySelectorAll('.dlab-answered')[0].textContent).not.toContain('已订正')
    expect(saved().activeRound.items[0]).toMatchObject({ expired: true, revealed: true, corrected: false, firstCorrect: false, resolved: true })

    // Second item: keep typing blind after timeout and write it correctly → 已订正.
    advance(50)
    const target2 = spoken[spoken.length - 1]
    fireEvent.change(currentInput(), { target: { value: 'x' } })
    advance(20000)
    expect(document.querySelector('.dlab').textContent).not.toContain(target2)
    fireEvent.change(currentInput(), { target: { value: target2 } })
    expect(screen.getByText('已答 2 / 10')).toBeTruthy()
    expect(saved().activeRound.items[1]).toMatchObject({ expired: true, corrected: true, firstCorrect: false, resolved: true })
    expect(document.querySelectorAll('.dlab-answered')[1].textContent).toContain('已订正')
  })

  it('reveals only at timeout via plain ArrowDown, refocuses the input, and lets plain Enter continue even after editing a wrong draft', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    const input = currentInput()
    fireEvent.change(input, { target: { value: 'wrng' } })
    // Before the timeout, ↓ must not reveal anything.
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(document.querySelector('.dlab').textContent).not.toContain(target)
    advance(20000)
    expect(screen.getByText(/已超时：输入已保留，可以继续盲写/)).toBeTruthy()
    // Modifier combos never reveal.
    fireEvent.keyDown(input, { key: 'ArrowDown', shiftKey: true })
    expect(document.querySelector('.dlab').textContent).not.toContain(target)
    // Plain ↓ reveals; the answer box keeps focus (no stale focus).
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(screen.getByLabelText(`正确拼写 ${target}`)).toBeTruthy()
    advance(60)
    expect(document.activeElement).toBe(input)
    expect(saved().activeRound.items[0]).toMatchObject({ expired: true, revealed: true, resolved: false })
    // Repeated (held) or IME Enter must not advance.
    fireEvent.keyDown(input, { key: 'Enter', repeat: true })
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    // Plain Enter continues, first result stays frozen.
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('已答 1 / 10')).toBeTruthy()
    expect(saved().activeRound.items[0]).toMatchObject({ expired: true, revealed: true, corrected: false, resolved: true })

    // Direct Enter at timeout: editing another wrong draft still just continues.
    advance(50)
    fireEvent.change(currentInput(), { target: { value: 'x' } })
    advance(20000)
    fireEvent.change(currentInput(), { target: { value: 'stillwrong' } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    expect(screen.getByText('已答 2 / 10')).toBeTruthy()
    expect(saved().activeRound.items[1]).toMatchObject({ expired: true, revealed: false, corrected: false, resolved: true })
  })

  it('reveals the timeout answer via the 看答案 button and returns focus to the answer box', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'wrng' } })
    advance(20000)
    fireEvent.click(screen.getByRole('button', { name: /^看答案/ }))
    expect(screen.getByLabelText(`正确拼写 ${target}`)).toBeTruthy()
    advance(60)
    expect(document.activeElement).toBe(currentInput())
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    expect(screen.getByText('已答 1 / 10')).toBeTruthy()
  })

  it('hides the ↓ hint and keeps ArrowDown from revealing when shortcuts are disabled', () => {
    localStorage.setItem('irl-dictation-lab-v1', JSON.stringify({ settings: { shortcuts: false } }))
    renderLab()
    advance(50)
    const target = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'wrng' } })
    advance(20000)
    const revealBtn = screen.getByRole('button', { name: /^看答案/ })
    expect(revealBtn.textContent).not.toContain('↓')
    expect(revealBtn.getAttribute('aria-keyshortcuts')).toBeNull()
    fireEvent.keyDown(currentInput(), { key: 'ArrowDown' })
    expect(document.querySelector('.dlab').textContent).not.toContain(target)
    // Enter continue still works with shortcuts off (Enter is not an extra shortcut).
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    expect(screen.getByText('已答 1 / 10')).toBeTruthy()
  })
})


describe('DictationLab · 恢复、越刷越少与换声复测', () => {
  it('restores an unanswered question and its draft after reload, waiting for explicit resume', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'draft' } })
    view.unmount()
    spoken.length = 0
    spoken.voices.length = 0
    act(() => { view = render(<MemoryRouter><IeltsProvider><DictationLab /></IeltsProvider></MemoryRouter>) })
    expect(screen.getByText(/已恢复上次未提交的作答/)).toBeTruthy()
    expect(currentInput().value).toBe('draft')
    expect(spoken).toHaveLength(0)
    expect(screen.queryByText('计时中')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /续听并计时/ }))
    expect(spoken[0]).toBe(target)
    advance(50)
    expect(screen.getByText('计时中')).toBeTruthy()
    expect(currentInput().value).toBe('draft')
  })

  it('starts a 越刷越少 round from the remaining queue and clears it after an independent pass', () => {
    renderLab()
    advance(50)
    const target1 = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'zzzz' } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    fireEvent.click(screen.getAllByRole('button', { name: /^继续/ })[0])
    expect(screen.getByText('已答 1 / 10')).toBeTruthy()
    for (let i = 1; i < 10; i++) {
      advance(50)
      const target = spoken[spoken.length - 1]
      fireEvent.change(currentInput(), { target: { value: target } })
    }
    expect(screen.getByText(/第 1 轮完成/)).toBeTruthy()
    expect(document.querySelector('.settle-preview').textContent).toContain('待练 1')
    expect(saved().queue).toEqual([wid(target1)])
    fireEvent.click(screen.getByRole('button', { name: /开始越刷越少 · 1 词/ }))
    expect(screen.getByText('已答 0 / 1')).toBeTruthy()
    expect(saved().activeRound).toMatchObject({ origin: 'shrink', targetIds: [wid(target1)] })
    expect(saved().rounds).toHaveLength(1)
    expect(spoken[spoken.length - 1]).toBe(target1)
    advance(50)
    fireEvent.change(currentInput(), { target: { value: target1 } })
    expect(screen.getByText(/第 2 轮完成/)).toBeTruthy()
    expect(saved().queue).toEqual([])
    expect(saved().activeRound).toMatchObject({ origin: 'shrink', stage: 'settled' })
    expect(document.querySelector('.settle-preview').textContent).toContain('待练 0')
  })

  it('opens 换声复测 in test mode with another voice and keeps voice retests out of the regular schedule', () => {
    renderLab()
    advance(50)
    for (let i = 0; i < 10; i++) {
      advance(50)
      const target = spoken[spoken.length - 1]
      fireEvent.change(currentInput(), { target: { value: target } })
    }
    expect(screen.getByText(/第 1 轮完成/)).toBeTruthy()
    // Regular round: same US voice; voice retest "同口音换人" picks the second US voice (Alex).
    expect(spoken.voices[0]).toBe('Samantha')
    fireEvent.click(screen.getByRole('button', { name: /同口音换人/ }))
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    expect(saved().activeRound).toMatchObject({ origin: 'voice', mode: 'test', voicePlan: { mode: 'samePerson' } })
    expect(saved().rounds).toHaveLength(1)
    expect(spoken.voices[spoken.voices.length - 1]).toBe('Alex')
    for (let i = 0; i < 10; i++) {
      advance(50)
      const target = spoken[spoken.length - 1]
      fireEvent.change(currentInput(), { target: { value: target } })
      expect(screen.getByText(`已答 ${i} / 10`)).toBeTruthy()
      fireEvent.keyDown(currentInput(), { key: 'Enter' })
    }
    expect(screen.getByText(/第 2 轮完成/)).toBeTruthy()
    expect(document.querySelector('.settle-summary').textContent).toContain('首答正确 10')
    // Changing only the accent: US → GB picks Daniel for the next test round.
    fireEvent.click(screen.getByRole('button', { name: /换口音 · 英音/ }))
    expect(saved().activeRound).toMatchObject({ origin: 'voice', mode: 'test', voicePlan: { mode: 'accent', accent: 'en-GB' } })
    advance(50)
    expect(spoken.voices[spoken.voices.length - 1]).toBe('Daniel')
    // Answer one, settle partially, then save: voice retests never rewrite the schedule.
    fireEvent.change(currentInput(), { target: { value: spoken[spoken.length - 1] } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    expect(screen.getByText(/阶段结算/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /结束并保存/ })[0])
    const final = saved()
    expect(final.activeRound).toBeNull()
    expect(final.rounds.at(-1)).toMatchObject({ origin: 'voice', partial: true })
    expect(final.queue).toEqual([])
    expect(Object.values(final.words).every(ws => ws.status === 'known')).toBe(true)
    expect(Object.keys(final.words)).toHaveLength(10)
  })
})

describe('DictationLab · 键盘与重听计数', () => {
  it('never replays or acts on Shift+Enter, Shift+ArrowDown or other modified keys; a lone Shift still replays', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    const input = currentInput()
    expect(spoken).toHaveLength(1)
    // Shift+Enter must not submit, and releasing Shift afterwards must not replay.
    fireEvent.keyDown(input, { key: 'Shift' })
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    fireEvent.keyUp(input, { key: 'Shift' })
    expect(spoken).toHaveLength(1)
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    // Ctrl/Meta/Alt+Enter are ignored entirely (no submit).
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
    fireEvent.keyDown(input, { key: 'Enter', metaKey: true })
    fireEvent.keyDown(input, { key: 'Enter', altKey: true })
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    // Shift+ArrowDown neither reveals nor replays on Shift release.
    fireEvent.keyDown(input, { key: 'Shift' })
    fireEvent.keyDown(input, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyUp(input, { key: 'Shift' })
    expect(spoken).toHaveLength(1)
    expect(document.querySelector('.dlab').textContent).not.toContain(target)
    // A single Shift tap still replays once.
    fireEvent.keyDown(input, { key: 'Shift' })
    fireEvent.keyUp(input, { key: 'Shift' })
    expect(spoken).toHaveLength(2)
    expect(spoken[1]).toBe(target)
  })

  it('takes no replay, skip or submit action while waiting for an explicit resume', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    fireEvent.change(currentInput(), { target: { value: 'draft' } })
    view.unmount()
    spoken.length = 0
    spoken.voices.length = 0
    act(() => { view = render(<MemoryRouter><IeltsProvider><DictationLab /></IeltsProvider></MemoryRouter>) })
    expect(screen.getByText(/已恢复上次未提交的作答/)).toBeTruthy()
    const input = currentInput()
    // A Shift tap must not play audio before the learner resumes.
    fireEvent.keyDown(input, { key: 'Shift' })
    fireEvent.keyUp(input, { key: 'Shift' })
    expect(spoken).toHaveLength(0)
    // Tab must not skip and Enter must not submit while waiting.
    fireEvent.keyDown(input, { key: 'Tab' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText(/已恢复上次未提交的作答/)).toBeTruthy()
    expect(saved().activeRound.items[0]).toMatchObject({ resolved: false, needsResume: true })
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    // Resume still works from the button.
    fireEvent.click(screen.getByRole('button', { name: /续听并计时/ }))
    advance(50)
    expect(spoken[0]).toBe(target)
    expect(screen.getByText('计时中')).toBeTruthy()
  })

  it('masks skipped words in test mode until settlement', () => {
    renderLab()
    advance(50)
    // Answer one word, then leave the practice round to reach the idle panel.
    fireEvent.change(currentInput(), { target: { value: spoken[0] } })
    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    fireEvent.click(screen.getAllByRole('button', { name: /结束并保存/ })[0])
    expect(saved().activeRound).toBeNull()
    fireEvent.click(screen.getByText('练法 / 单项'))
    fireEvent.click(screen.getByText('手动分轮'))
    fireEvent.change(screen.getByLabelText('新一轮模式'), { target: { value: 'test' } })
    fireEvent.change(screen.getByLabelText('新一轮词数'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /开始列表听写/ }))
    expect(saved().activeRound).toMatchObject({ mode: 'test' })
    advance(50)
    const target = spoken[spoken.length - 1]
    expect(target).toBeTruthy()
    // Tab skip resolves the item but must not reveal the word before settlement.
    fireEvent.keyDown(currentInput(), { key: 'Tab' })
    expect(screen.getByText('已答 1 / 5')).toBeTruthy()
    expect(document.querySelector('.dlab').textContent).not.toContain(target)
    expect(document.querySelector('.dlab-answered .dlab-mask')).toBeTruthy()
    // No listen menu on the masked row: playing the audio would leak the word too.
    expect(screen.queryByRole('button', { name: `播放原音 ${target}` })).toBeNull()
  })

  it('replays on a single Shift tap, ignores shifted capitals and Shift+Tab, and excludes extra replays from timed accuracy', () => {
    renderLab()
    advance(50)
    const target = spoken[0]
    const input = currentInput()
    expect(spoken).toHaveLength(1)
    // Shift + letter (capital input) must not replay.
    fireEvent.keyDown(input, { key: 'Shift' })
    fireEvent.keyDown(input, { key: 'A', shiftKey: true })
    fireEvent.keyUp(input, { key: 'Shift' })
    expect(spoken).toHaveLength(1)
    // Shift+Tab stays a plain navigation combo: no skip and no replay.
    fireEvent.keyDown(input, { key: 'Shift' })
    fireEvent.keyDown(input, { key: 'Tab', shiftKey: true })
    fireEvent.keyUp(input, { key: 'Shift' })
    expect(spoken).toHaveLength(1)
    expect(screen.getByText('已答 0 / 10')).toBeTruthy()
    // A single Shift tap replays once and records one extra replay.
    fireEvent.keyDown(input, { key: 'Shift' })
    fireEvent.keyUp(input, { key: 'Shift' })
    expect(spoken).toHaveLength(2)
    expect(spoken[1]).toBe(target)
    expect(saved().activeRound.items[0]).toMatchObject({ extraReplays: 1, plays: 2 })
    advance(50)
    fireEvent.change(input, { target: { value: target } })
    expect(screen.getByText('已答 1 / 10')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    // Valid timed question, but the extra replay takes it out of the numerator.
    expect(document.querySelector('.settle-rate').textContent).toContain('0%（0/1）')
  })
})

describe('DictationLab · 拼写助记', () => {
  it('opens the mnemonic panel from a wrong settlement row', () => {
    renderLab()
    advance(50)
    fireEvent.change(currentInput(), { target: { value: 'zzzz' } })
    fireEvent.keyDown(currentInput(), { key: 'Enter' })
    fireEvent.click(screen.getAllByRole('button', { name: /^继续/ })[0])
    for (let i = 1; i < 10; i++) {
      advance(50)
      const target = spoken[spoken.length - 1]
      fireEvent.change(currentInput(), { target: { value: target } })
    }
    expect(screen.getByText(/第 1 轮完成/)).toBeTruthy()
    const buttons = screen.getAllByRole('button', { name: /查看 .* 的拼写助记/ })
    expect(buttons.length).toBeGreaterThan(0)
    fireEvent.click(buttons[0])
    expect(screen.getByText(/拼写助记 · /)).toBeTruthy()
    expect(screen.getByText('音节 / 词块拆分')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '关闭助记' }))
    expect(screen.queryByText(/拼写助记 · /)).toBeNull()
  })
})
