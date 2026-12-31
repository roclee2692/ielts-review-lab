import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import DictationLab from './DictationLab.jsx'
import { IeltsProvider } from '../context/IeltsContext.jsx'

let view
let spoken = []

function installSpeech() {
  spoken = []
  let current = null
  const synth = {
    getVoices: () => [
      { name: 'Samantha', lang: 'en-US', localService: true },
      { name: 'Daniel', lang: 'en-GB', localService: true },
    ],
    speak(utterance) {
      spoken.push(utterance.text)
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
      try { old.onerror?.({ error: 'canceled' }) } catch { /* ignore */ }
    },
    addEventListener() {},
    removeEventListener() {},
  }
  vi.stubGlobal('speechSynthesis', synth)
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text } })
}

const advance = ms => act(() => { vi.advanceTimersByTime(ms) })
const renderLab = () => {
  act(() => {
    view = render(<MemoryRouter><IeltsProvider><DictationLab /></IeltsProvider></MemoryRouter>)
  })
}
const currentInput = () => screen.getByLabelText('听写答案')
const saved = () => JSON.parse(localStorage.getItem('irl-dictation-lab-v1'))
const startShelfRound = () => {
  fireEvent.change(screen.getByLabelText('首字母'), { target: { value: 'D' } })
  fireEvent.click(screen.getByRole('button', { name: '开始训练' }))
}
const finishRound = () => {
  advance(50)
  for (let i = 0; i < 10; i++) {
    advance(50)
    const target = spoken[spoken.length - 1]
    fireEvent.change(currentInput(), { target: { value: target } })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  localStorage.setItem('irl-dictation-rhythm-v1', JSON.stringify({ delay: 0, replay: 'wrong' }))
  installSpeech()
})

afterEach(() => {
  if (view) view.unmount()
  view = undefined
  vi.clearAllTimers()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('DictationLab · 保存反馈与导航清理', () => {
  it('shows saved feedback inline and clears it synchronously for the next round and while answering', () => {
    renderLab()
    startShelfRound()
    finishRound()
    expect(screen.getByText(/第 1 轮完成/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /结束并保存/ })[0])
    expect(screen.getByText(/本轮已保存/)).toBeTruthy()
    expect(document.querySelector('.desk-inline-notice')).toBeTruthy()
    expect(document.querySelector('.dlab-toast')).toBeNull()

    startShelfRound()
    expect(screen.queryByText(/本轮已保存/)).toBeNull()
    expect(document.querySelector('.desk-inline-notice')).toBeNull()
    const input = currentInput()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText(/先写出你听到的词/)).toBeTruthy()
    fireEvent.keyDown(input, { key: 'a' })
    expect(screen.queryByText(/先写出你听到的词/)).toBeNull()
  })

  it('preserves save errors, retries inline, and keeps Speed/keys clear of old lab feedback', () => {
    renderLab()
    startShelfRound()
    finishRound()
    const originalSetItem = Storage.prototype.setItem
    let failSave = false
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (failSave && key === 'irl-dictation-lab-v1') throw new Error('quota')
      return originalSetItem.call(this, key, value)
    })
    failSave = true
    fireEvent.click(screen.getAllByRole('button', { name: /结束并保存/ })[0])
    expect(screen.getByRole('alert').textContent).toContain('保存失败')
    expect(screen.queryByText(/本轮已保存/)).toBeNull()
    failSave = false
    fireEvent.click(screen.getByRole('button', { name: '重试保存' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/已重新保存/)).toBeTruthy()
    expect(document.querySelector('.dlab-toast')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '练法 / 单项' }))
    expect(screen.queryByText(/已重新保存/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '快速连续听写' }))
    expect(screen.queryByText(/已重新保存/)).toBeNull()
    expect(document.querySelector('.dlab-toast')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '练法 / 单项' }))
    fireEvent.click(screen.getByRole('button', { name: '键盘听写' }))
    expect(screen.queryByText(/已重新保存/)).toBeNull()
    expect(document.querySelector('.dlab-toast')).toBeNull()
  })

  it('saves a settled round on switching to Speed or keys without carrying a lab toast', () => {
    renderLab()
    startShelfRound()
    finishRound()
    expect(screen.getAllByRole('button', { name: /结束并保存/ }).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: '练法 / 单项' }))
    fireEvent.click(screen.getByRole('button', { name: '快速连续听写' }))
    expect(saved().activeRound).toBeNull()
    expect(screen.queryByText(/本轮已保存/)).toBeNull()
    expect(document.querySelector('.dlab-toast')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '练法 / 单项' }))
    fireEvent.click(screen.getByRole('button', { name: '键盘听写' }))
    expect(screen.queryByText(/本轮已保存/)).toBeNull()
    expect(document.querySelector('.dlab-toast')).toBeNull()
  })

  it('clears the idle panel state when a round starts so settlement can render', () => {
    renderLab()
    fireEvent.click(screen.getByRole('button', { name: '练法 / 单项' }))
    fireEvent.click(screen.getByRole('button', { name: '手动分轮' }))
    fireEvent.click(screen.getByRole('button', { name: /开始列表听写/ }))
    advance(50)
    const target = spoken[spoken.length - 1]
    fireEvent.change(currentInput(), { target: { value: target } })
    fireEvent.click(screen.getByRole('button', { name: '先练到这里' }))
    expect(screen.getByText(/阶段结算|第 1 轮完成/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /结束并保存/ })).toBeTruthy()
  })
})
