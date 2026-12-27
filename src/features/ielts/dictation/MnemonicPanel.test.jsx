import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, test } from 'vitest'
import { IeltsProvider } from '../context/IeltsContext.jsx'
import MnemonicPanel from './MnemonicPanel.jsx'

const lab = { state: { rounds: [] }, activeRound: null }

function renderPanel(item) {
  return render(
    <MemoryRouter>
      <IeltsProvider>
        <MnemonicPanel lab={lab} item={item} onClose={() => {}} />
      </IeltsProvider>
    </MemoryRouter>,
  )
}

describe('MnemonicPanel', () => {
  beforeEach(() => localStorage.clear())

  test('shows offline chunks, curated note, diff against the wrong spelling and similar words', async () => {
    renderPanel({ wordId: 'accommodation', word: 'accommodation', meaning: '住宿', parts: ['AC', 'COMMOD', 'ATION'], note: '双 c 双 m：a-cc-o-mm-odation', firstAnswer: 'acomodation' })
    expect(screen.getByText('拼写助记 · accommodation')).toBeTruthy()
    expect(screen.getByText('AC')).toBeTruthy()
    expect(screen.getByText('COMMOD')).toBeTruthy()
    expect(screen.getByText('ATION')).toBeTruthy()
    expect(screen.getByText('双 c 双 m：a-cc-o-mm-odation')).toBeTruthy()
    expect(screen.getByText('acomodation')).toBeTruthy()
    expect(screen.getByText(/差异：/)).toBeTruthy()
    // Word roots table is loaded lazily; the hint row always renders something.
    await waitFor(() => expect(screen.getAllByText(/词根词缀表里没有直接匹配|（词根）|（前缀）|（后缀）/).length).toBeGreaterThan(0))
  })

  test('uses the roots table for a word with a matching root and offers AI mnemonic via the confirmation modal', async () => {
    localStorage.setItem('irl-ielts-settings', JSON.stringify({ apiKey: 'test-key', provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' }))
    renderPanel({ wordId: 'anniversary', word: 'anniversary', meaning: '周年纪念日', parts: ['ANNIVERS', 'ARY'], note: '末尾是 ary', firstAnswer: 'aniversary' })
    await waitFor(() => expect(screen.getByText(/ann, enn/)).toBeTruthy())
    expect(screen.getByText(/year/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '用 AI 生成助记' }))
    await waitFor(() => expect(screen.getByText('发送给模型前确认')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '使用模拟反馈' }))
    await waitFor(() => expect(screen.getByText('AI 助记')).toBeTruthy())
    expect(screen.getByText('模拟反馈（未调用模型）')).toBeTruthy()
    expect(screen.getByText(/模拟助记：把 anniversary 拆成/)).toBeTruthy()
    expect(screen.getAllByText(/aniversary/).length).toBeGreaterThan(0)
  })

  test('shows the offline hint and no AI button when no API key is configured', () => {
    renderPanel({ wordId: 'government', word: 'government', meaning: '政府', parts: ['GOVERN', 'MENT'], firstAnswer: '' })
    expect(screen.getByText(/在设置里配置自己的模型 API 后可生成 AI 联想助记/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '用 AI 生成助记' })).toBeNull()
  })
})
