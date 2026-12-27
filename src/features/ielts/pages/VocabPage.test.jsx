import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, test } from 'vitest'
import { IeltsProvider } from '../context/IeltsContext.jsx'
import VocabPage from './VocabPage.jsx'

function renderPage(entry = '/ielts/vocab') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <IeltsProvider>
        <VocabPage />
      </IeltsProvider>
    </MemoryRouter>,
  )
}

const savedVocab = () => JSON.parse(localStorage.getItem('irl-ielts-vocabulary') || '{}')

describe('VocabPage reading bank integration', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
  })

  test('keeps the phrase bank first and opens the lazily loaded reading bank with honest labels', async () => {
    renderPage()
    expect(screen.getByRole('heading', { name: '词汇训练' })).toBeTruthy()
    expect(screen.getByText('edge upwards')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '词块库' }).getAttribute('aria-selected')).toBe('true')

    fireEvent.click(screen.getByRole('tab', { name: /阅读词库/ }))
    await waitFor(() => expect(screen.getByText(/共 7452 词/)).toBeTruthy(), { timeout: 5000 })
    // Sort dropdown MUST NOT claim "考频优先"!
    const sortSelect = screen.getByLabelText('排序方式')
    expect(within(sortSelect).queryByText('考频优先')).toBeNull()
    expect(within(sortSelect).getByText('通用词频')).toBeTruthy()
    expect(within(sortSelect).getByText('综合推荐')).toBeTruthy()

    // Non-Atlas US-only word must label its IPA as US.
    fireEvent.change(screen.getByLabelText('搜索阅读词库'), { target: { value: 'abbreviation' } })
    const abbrCard = (await screen.findByRole('heading', { name: 'abbreviation' })).closest('article')
    expect(within(abbrCard).getByText(/US \//)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('搜索阅读词库'), { target: { value: 'abandon' } })
    const card = (await screen.findByRole('heading', { name: 'abandon' })).closest('article')
    expect(within(card).getByText('AWL 8')).toBeTruthy()
    expect(within(card).getByText('B2')).toBeTruthy()
    expect(within(card).getByText(/UK \/əˈbændən\//)).toBeTruthy()
    expect(within(card).getAllByText(/遗弃/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Word Atlas contributors — CC BY 4.0/).length).toBeGreaterThan(0)
  })

  test('marking fuzzy auto-queues WITHOUT polluting favorites; pause and unstar are decoupled', async () => {
    renderPage('/ielts/vocab?tab=reading')
    await waitFor(() => expect(screen.getByText(/共 7452 词/)).toBeTruthy(), { timeout: 5000 })

    fireEvent.change(screen.getByLabelText('搜索阅读词库'), { target: { value: 'sustainable' } })
    const card = (await screen.findByRole('heading', { name: 'sustainable' })).closest('article')
    fireEvent.click(within(card).getByRole('button', { name: '模糊' }))

    await waitFor(() => expect(savedVocab().reading?.autoQueued).toEqual(['sustainable']))
    expect(savedVocab().reading.favorites).toEqual([]) // Bookmark stays untouched!
    expect(savedVocab().reading.marks.sustainable.level).toBe('fuzzy')
    expect(screen.getByRole('tab', { name: /阅读词库 · 复习 1/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: /今日复习 1/ })).toBeTruthy()

    // Star explicitly, then unstar: auto-review queue and mark stay intact!
    fireEvent.click(within(card).getByRole('button', { name: /收藏 sustainable/ }))
    await waitFor(() => expect(savedVocab().reading.favorites).toEqual(['sustainable']))
    fireEvent.click(within(card).getByRole('button', { name: /取消收藏 sustainable/ }))
    await waitFor(() => expect(savedVocab().reading.favorites).toEqual([]))
    expect(savedVocab().reading.autoQueued).toEqual(['sustainable'])
    expect(savedVocab().reading.marks.sustainable.level).toBe('fuzzy')

    // Marking 已掌握 removes from auto-review queue.
    fireEvent.click(within(card).getByRole('button', { name: '已掌握' }))
    await waitFor(() => expect(savedVocab().reading.autoQueued).toEqual([]))
    expect(screen.getByRole('link', { name: /今日复习 0/ })).toBeTruthy()
  })

  test('hides meanings and runs the keyboard-driven 快速扫词 trainer with settlement', async () => {
    renderPage('/ielts/vocab?tab=reading')
    await waitFor(() => expect(screen.getByText(/共 7452 词/)).toBeTruthy(), { timeout: 5000 })
    fireEvent.change(screen.getByLabelText('搜索阅读词库'), { target: { value: 'abandon a vehicle' } })
    await screen.findByRole('heading', { name: 'abandon' })

    fireEvent.click(screen.getByRole('button', { name: '遮住释义' }))
    expect(screen.getByRole('button', { name: /点击显示/ })).toBeTruthy()
    expect(screen.queryByText(/遗弃/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /点击显示/ }))
    expect(screen.getAllByText(/遗弃/).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: '开始自测' }))
    const quiz = screen.getByLabelText('阅读词自测')
    expect(within(quiz).getByText(/1 \/ 1/)).toBeTruthy()
    fireEvent.keyDown(quiz, { key: 'Enter' })
    expect(within(quiz).getAllByText(/遗弃/).length).toBeGreaterThan(0)
    fireEvent.keyDown(quiz, { key: '2' })
    await waitFor(() => expect(savedVocab().reading.marks.abandon?.level).toBe('fuzzy'))
    expect(screen.getByText(/快速扫词 · 本轮结算/)).toBeTruthy()
    expect(screen.getByText(/中位识别耗时/)).toBeTruthy()
  })

  test('links reading-review wrong words to the reading bank and marks them in one click', async () => {
    localStorage.setItem('irl-mistake-records', JSON.stringify({
      version: 2,
      algorithmScores: {},
      records: [{
        id: 'r1', domain: 'ielts', module: 'reading', source: 'Test passage', questionSummary: 'The passage mentions sustainable urban planning',
        correctAnswer: 'sustainable', reflection: '', errorCause: '定位失败', createdAt: Date.now(),
      }],
    }))
    renderPage('/ielts/vocab?tab=reading')
    await waitFor(() => expect(screen.getByText(/共 7452 词/)).toBeTruthy(), { timeout: 5000 })
    expect(screen.getByText(/阅读复盘错词关联/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '全部标为陌生' }))
    await waitFor(() => {
      const vocab = savedVocab().reading
      expect(vocab.marks.sustainable.level).toBe('new')
      expect(vocab.marks.urban.level).toBe('new')
      expect(vocab.autoQueued).toEqual(expect.arrayContaining(['sustainable', 'urban']))
    })
    fireEvent.click(screen.getByRole('button', { name: 'sustainable' }))
    expect(screen.getByLabelText('搜索阅读词库').value).toBe('sustainable')
  })

  test('shows the 6-dimension ability profile with evidence-driven recommendations', async () => {
    const now = Date.now()
    localStorage.setItem('irl-ielts-vocabulary', JSON.stringify({
      favorites: ['abandon'],
      custom: [],
      reading: {
        version: 2,
        favorites: [],
        autoQueued: ['abandon'],
        marks: { abandon: { level: 'fuzzy', at: 1 }, sustain: { level: 'known', at: 2 } },
        items: { abandon: { w: 'abandon', zh: '放弃', ipa: 'əˈbændən' }, sustain: { w: 'sustain', zh: '维持' } },
      },
    }))
    localStorage.setItem('irl-ielts-sentence-drills', JSON.stringify({
      grammar: { 'tense-01': { attempts: 1, correct: 0, firstCorrect: false, lastCorrect: false } },
      writing: {},
      weak: { 'grammar:tense-01': { kind: 'grammar', id: 'tense-01', title: '语法 · 时态', prompt: 'p', answer: 'a', at: 1 } },
    }))
    localStorage.setItem('irl-dictation-lab-v1', JSON.stringify({
      version: 1,
      rounds: [{
        id: 'r1', at: now, origin: 'initial',
        items: [
          { wordId: 'abandon', resolved: true, firstCorrect: false, skipped: true, firstAnswer: '', cause: null, resolvedAt: now },
          { wordId: 'sustain', resolved: true, firstCorrect: false, firstAnswer: 'sustane', cause: '拼错了', resolvedAt: now },
        ],
      }],
      words: {},
      queue: [],
    }))
    renderPage('/ielts/vocab?tab=profile')
    expect(await screen.findByText('下一步练什么')).toBeTruthy()
    expect(screen.getByText('语法薄弱：时态')).toBeTruthy()
    expect(screen.getByText('阅读模糊，听写也没过')).toBeTruthy()
    expect(screen.getByText('阅读与听力已过，优先练拼写')).toBeTruthy()
    expect(screen.getByText('单词能力矩阵')).toBeTruthy()
    expect(screen.getAllByText('语境理解').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('拼写速度').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole('link', { name: /去语法训练/ }).getAttribute('href')).toContain('/ielts/writing?mode=sentences&topic=tense')
  })

  test('looks up a bank word from the roots tab', async () => {
    renderPage('/ielts/vocab?tab=roots')
    await waitFor(() => expect(screen.getByText(/共 611 条/)).toBeTruthy(), { timeout: 5000 })
    fireEvent.change(screen.getByLabelText('搜索词根词缀'), { target: { value: 'ann, enn' } })
    const rootCard = (await screen.findByRole('heading', { name: 'ann, enn' })).closest('article')
    fireEvent.click(within(rootCard).getByRole('button', { name: 'anniversary' }))
    await waitFor(() => expect(screen.getByLabelText('搜索阅读词库').value).toBe('anniversary'))
    await screen.findByRole('heading', { name: 'anniversary' })
  })
})
