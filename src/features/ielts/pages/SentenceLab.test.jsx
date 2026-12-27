import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { IeltsProvider } from '../context/IeltsContext.jsx'
import { WRITING_DRILL_BY_ID } from '../data/writingDrills.js'
import { WRITING_EVAL_RULE_VERSION } from '../domain/sentenceTraining.js'
import { SEMANTIC_CACHE_KEY, buildSemanticCacheKey, writeSemanticCache } from '../ai/semanticCache.js'
import SentenceLab from './SentenceLab.jsx'
import WritingPage from './WritingPage.jsx'

function renderLab(ui = <SentenceLab />, entry = '/ielts/writing?mode=sentences') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <IeltsProvider>{ui}</IeltsProvider>
    </MemoryRouter>,
  )
}

const savedDrills = () => JSON.parse(localStorage.getItem('irl-ielts-sentence-drills') || 'null')

function itemVersionOf(item) {
  return JSON.stringify({
    ref: item?.reference || '',
    spec: item?.dataSpec || null,
    checks: item?.checks || [],
  })
}

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeSemanticFetchResponse(payload) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify(payload) } }],
    }),
  }
}

function configureSyntheticApiSettings() {
  localStorage.setItem('irl-ielts-settings', JSON.stringify({
    apiKey: 'test-key',
    provider: 'deepseek',
    model: 'deepseek-chat',
    baseUrl: 'https://api.deepseek.com/v1',
    transport: 'direct',
    strictness: 'standard',
  }))
}

describe('SentenceLab grammar and writing drills', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  test('checks a grammar choice instantly, explains it, preserves first attempt and queues the mistake', async () => {
    renderLab()
    expect(screen.getAllByText(/By the time the survey was published/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'collected' }))
    fireEvent.click(screen.getByRole('button', { name: '提交答案' }))

    expect(screen.getByText('回答错误')).toBeTruthy()
    expect(screen.getByText('had been collecting', { selector: 'b' })).toBeTruthy()
    expect(screen.getByText(/解析：/)).toBeTruthy()
    await waitFor(() => expect(savedDrills().weak['grammar:tense-01']).toMatchObject({ kind: 'grammar', id: 'tense-01', answer: 'had been collecting' }))
    expect(savedDrills().grammar['tense-01']).toMatchObject({ attempts: 1, correct: 0, firstCorrect: false, lastCorrect: false })
    expect(screen.getByRole('button', { name: /新场景迁移/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '下一题' }))
    expect(screen.getAllByText(/When the government announced the new policy/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'has already attracted' }))
    fireEvent.click(screen.getByRole('button', { name: '提交答案' }))
    expect(screen.getByText('回答正确')).toBeTruthy()
    await waitFor(() => expect(savedDrills().grammar['tense-02']).toMatchObject({ attempts: 1, correct: 1, firstCorrect: true, lastCorrect: true }))
  })

  test('filters weak grammar items and handles long-sentence analysis steps', () => {
    localStorage.setItem('irl-ielts-sentence-drills', JSON.stringify({
      grammar: {},
      writing: {},
      weak: { 'grammar:long-01': { kind: 'grammar', id: 'long-01', title: '语法 · 长难句分析', prompt: 'Although the researchers…', answer: 'they argued', at: 1 } },
    }))
    renderLab()
    fireEvent.change(screen.getByLabelText('语法专题'), { target: { value: 'longsentence' } })
    expect(screen.getAllByText(/Although the researchers acknowledged/).length).toBeGreaterThan(0)
    const steps = screen.getAllByRole('button', { name: 'they argued' })
    fireEvent.click(steps[0])
    fireEvent.click(screen.getByRole('button', { name: '宾语从句' }))
    fireEvent.click(screen.getByRole('button', { name: '原因' }))
    fireEvent.click(screen.getByRole('button', { name: '提交答案' }))
    expect(screen.getByText('回答正确')).toBeTruthy()
    expect(screen.getByText('句子拆解')).toBeTruthy()
    expect(savedDrills().weak['grammar:long-01']).toBeUndefined()
  })

  test('writing drills show 4-dimension honest offline feedback, preserve first attempt and support second rewrite', async () => {
    renderLab()
    fireEvent.click(screen.getByRole('tab', { name: '写作句子' }))
    fireEvent.change(screen.getByLabelText('写作句子题型'), { target: { value: 'translate' } })
    expect(screen.getAllByText('越来越多的人选择在网上购物，这给传统商店带来了巨大压力。').length).toBeGreaterThan(0)

    const reference = 'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: reference } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(screen.getByText(/四层写作评价/)).toBeTruthy()
    expect(screen.getByText('初检未见硬冲突')).toBeTruthy()
    expect(screen.getByText(/规则要点命中 100%/)).toBeTruthy()
    expect(screen.getByText('1. 本地形式检查')).toBeTruthy()
    expect(screen.getByText('保留的首次作答：')).toBeTruthy()
    expect(screen.getByText(/规则未发现错误不代表语义正确/)).toBeTruthy()
    await waitFor(() => expect(savedDrills().writing['translate-01']).toMatchObject({ attempts: 1, firstAnswer: reference, lastScore: 1 }))

    fireEvent.change(screen.getByLabelText('对照参考后重写'), { target: { value: 'More and more people now shop online, which puts great pressure on traditional stores.' } })
    fireEvent.click(screen.getByRole('button', { name: '保存重写' }))
    expect(screen.getByText(/重写前 18 词 → 重写后 14 词/)).toBeTruthy()
    await waitFor(() => expect(savedDrills().writing['translate-01'].rewrite).toContain('More and more people now shop online'))
    // Second rewrite unlocks after first rewrite!
    fireEvent.change(screen.getByLabelText('二次改写'), { target: { value: 'Online shopping is increasingly popular, putting great strain on physical stores.' } })
    fireEvent.click(screen.getByRole('button', { name: '保存二次改写' }))
    await waitFor(() => expect(savedDrills().writing['translate-01'].secondRewrite).toContain('physical stores'))
    expect(savedDrills().writing['translate-01'].firstAnswer).toBe(reference)
  })

  test('a weak open writing answer enters the retest queue and closed chinglish items are checked', async () => {
    renderLab()
    fireEvent.click(screen.getByRole('tab', { name: '写作句子' }))
    fireEvent.change(screen.getByLabelText('写作句子题型'), { target: { value: 'translate' } })
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: 'People buy online.' } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    await waitFor(() => expect(savedDrills().weak['writing:translate-01']).toMatchObject({ kind: 'writing', id: 'translate-01' }))
    expect(screen.getByText('已在间隔复测队列')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('写作句子题型'), { target: { value: 'chinglish' } })
    expect(screen.getByText(/With the development of society/)).toBeTruthy()
    const wrong = screen.getByRole('button', { name: /Along with society development/ })
    fireEvent.click(wrong)
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(screen.getByText('回答错误')).toBeTruthy()
    await waitFor(() => expect(savedDrills().weak['writing:chinglish-01']).toBeTruthy())
  })

  test('AI feedback goes through the dedicated sentence template and the confirmation modal', async () => {
    localStorage.setItem('irl-ielts-settings', JSON.stringify({ apiKey: 'test-key', provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' }))
    renderLab()
    fireEvent.click(screen.getByRole('tab', { name: '写作句子' }))
    fireEvent.change(screen.getByLabelText('写作句子题型'), { target: { value: 'translate' } })
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: 'More and more people buy things online.' } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    fireEvent.click(screen.getByRole('button', { name: '用 AI 批改' }))
    await waitFor(() => expect(screen.getByText('发送给模型前确认')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '使用模拟反馈' }))
    await waitFor(() => expect(screen.getByText('AI 批改')).toBeTruthy())
    expect(screen.getByText('模拟反馈（未调用模型）')).toBeTruthy()
  })

  test('WritingPage keeps the writing ladder and exposes the sentence lab as a tab', async () => {
    renderLab(<WritingPage />)
    expect(screen.getByRole('tab', { name: '语法与句子' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: '语法训练' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '写作训练' }))
    await waitFor(() => expect(screen.getByText('训练路径')).toBeTruthy())
    expect(screen.getByText('打开知识卡片')).toBeTruthy()
  })

  test('P0-3: flushes rewrite and secondRewrite drafts within 250ms debounce on unmount and restores exact stage', () => {
    const view = renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    const draft = 'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: draft } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(screen.getByLabelText('对照参考后重写')).toBeTruthy()

    // Type rewrite and unmount IMMEDIATELY (before the 250ms debounce fires!)
    fireEvent.change(screen.getByLabelText('对照参考后重写'), { target: { value: 'More shoppers buy online now, putting strain on shops.' } })
    view.unmount()

    const saved = savedDrills().drafts['writing:translate-01']
    expect(saved.locked).toBe(true)
    expect(saved.stage).toBe('rewrite')
    expect(saved.text).toBe(draft)
    expect(saved.rewrite).toBe('More shoppers buy online now, putting strain on shops.')

    // Remount directly to same URL -> must restore straight into feedback + rewrite textarea!
    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    expect(screen.getByText(/已恢复上次草稿（对照参考后重写）/)).toBeTruthy()
    expect(screen.getByLabelText('对照参考后重写').value).toBe('More shoppers buy online now, putting strain on shops.')
  })

  test('P0-3: saving one rewrite stage never clears another unsaved stage and schedules delayed retest', () => {
    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    const draft = 'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: draft } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))

    // Edit BOTH rewrite and secondRewrite, then manually save ONLY rewrite (before 250ms debounce!)
    fireEvent.change(screen.getByLabelText('对照参考后重写'), { target: { value: 'First rewrite draft text.' } })
    fireEvent.change(screen.getByLabelText('二次改写'), { target: { value: 'Unsaved second rewrite text.' } })
    fireEvent.click(screen.getByRole('button', { name: '保存重写' }))

    const drills = savedDrills()
    expect(drills.writing['translate-01'].rewrite).toBe('First rewrite draft text.')
    expect(drills.drafts['writing:translate-01'].rewrite).toBe('')
    expect(drills.drafts['writing:translate-01'].secondRewrite).toBe('Unsaved second rewrite text.')
    expect(drills.drafts['writing:translate-01'].locked).toBe(true)

    const sched = JSON.parse(localStorage.getItem('irl-ielts-review-schedule') || '{}')
    expect(sched.items['writing:translate-01'].delayedRetest).toBe(true)
    expect(screen.getByText('已安排 3 天后延迟复测')).toBeTruthy()
  })

  test('P0-3: switching writing items preserves both drafts independently', () => {
    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: 'Online shopping puts pressure on traditional stores.' } })

    const secondBtn = screen.getByRole('button', { name: /政府应该投资公共交通/ })
    fireEvent.click(secondBtn)
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: 'Governments should fund public transport.' } })

    const firstBtn = screen.getByRole('button', { name: /越来越多的人选择在网上购物/ })
    fireEvent.click(firstBtn)

    const drafts = savedDrills().drafts
    expect(drafts['writing:translate-01'].text).toBe('Online shopping puts pressure on traditional stores.')
    expect(drafts['writing:translate-02'].text).toBe('Governments should fund public transport.')
    expect(screen.getByLabelText('我的句子').value).toBe('Online shopping puts pressure on traditional stores.')
  })

  test('P0-3: simulated +3 days closed loop isolates due retest from old feedback, records attemptId/hint/independence, and blocks double submit', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-19T12:00:00'))

    const day0 = renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    const firstText = 'People buy online.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: firstText } })
    // Rapid double-submit must record strictly 1 attempt!
    const submitBtn = screen.getByRole('button', { name: '提交并看反馈' })
    fireEvent.click(submitBtn)
    fireEvent.click(submitBtn)

    expect(savedDrills().writing['translate-01'].attempts).toBe(1)
    expect(savedDrills().weak['writing:translate-01']).toBeTruthy()
    const firstAttemptId = savedDrills().writing['translate-01'].history[0].attemptId
    expect(firstAttemptId).toBeTruthy()

    // Save rewrite -> schedules real delayed retest +3 days (2026-12-22)
    fireEvent.change(screen.getByLabelText('对照参考后重写'), { target: { value: 'An increasing number of shoppers buy online, putting pressure on shops.' } })
    fireEvent.click(screen.getByRole('button', { name: '保存重写' }))
    const sched = JSON.parse(localStorage.getItem('irl-ielts-review-schedule') || '{}')
    expect(sched.items['writing:translate-01'].dueDate).toBe('2026-12-22')
    day0.unmount()

    // Advance simulated clock by 3 full days -> item is now DUE for isolated retest!
    vi.setSystemTime(new Date('2026-12-22T12:00:00'))
    const day3 = renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')

    // Must start BLANK in isolated retest mode even though Day 0 left draft.locked = true!
    expect(screen.getByText('独立复测中（旧答案已隐藏）')).toBeTruthy()
    expect(screen.getByLabelText('我的句子').value).toBe('')
    expect(screen.queryByText('保留的首次作答：')).toBeNull()
    expect(screen.queryByText(/参考表达/)).toBeNull()
    expect(screen.queryByText(firstText)).toBeNull()

    // Toggle hint -> records viewedHint = true and does NOT leak the reference sentence
    fireEvent.click(screen.getByRole('button', { name: /查看提示/ }))
    expect(screen.getByText(/结构提示/)).toBeTruthy()
    expect(screen.queryByText('An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.')).toBeNull()

    // Submit retest with hint -> unique attemptId, independent = false, firstAnswer preserved, weak NOT auto-cleared!
    const refText = 'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: refText } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    const afterHintRetest = savedDrills().writing['translate-01']
    expect(afterHintRetest.attempts).toBe(2)
    expect(afterHintRetest.firstAnswer).toBe(firstText)
    expect(afterHintRetest.history).toHaveLength(2)
    expect(afterHintRetest.history[1].attemptId).not.toBe(firstAttemptId)
    expect(afterHintRetest.history[1]).toMatchObject({ mode: 'retest', viewedHint: true, viewedOldAnswer: false, independent: false })
    expect(savedDrills().weak['writing:translate-01']).toBeTruthy()

    // Click 重新独立作答 -> blank box again, no old answer/reference, submit independently.
    // Offline rules still do NOT auto-clear weak; learner confirms mastery explicitly via self-grade!
    fireEvent.click(screen.getByRole('button', { name: '重新独立作答' }))
    expect(screen.getByLabelText('我的句子').value).toBe('')
    expect(screen.queryByText(/参考表达/)).toBeNull()
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: refText } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))

    const afterFresh = savedDrills().writing['translate-01']
    expect(afterFresh.attempts).toBe(3)
    expect(afterFresh.firstAnswer).toBe(firstText)
    expect(afterFresh.history).toHaveLength(3)
    expect(afterFresh.history[2]).toMatchObject({ mode: 'fresh', viewedHint: false, viewedOldAnswer: false, independent: true })
    expect(savedDrills().weak['writing:translate-01']).toBeTruthy()

    // Explicit self-grade "基本掌握（3天）" clears weak while scheduling next +3d review.
    fireEvent.click(screen.getByRole('button', { name: '基本掌握（3天）' }))
    expect(savedDrills().weak['writing:translate-01']).toBeUndefined()

    // Open 查看历史作答 -> shows all 3 attempts & pinned firstAnswer!
    fireEvent.click(screen.getByRole('button', { name: /查看历史作答/ }))
    expect(screen.getByLabelText('历史作答记录')).toBeTruthy()
    expect(screen.getByText(firstAttemptId)).toBeTruthy()
    day3.unmount()
  })

  test('Round 5: viewing hint and old history before reload/page-switch persists attemptId/viewedHint/viewedOldAnswer/sessionMode and protects firstAnswer', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-19T12:00:00'))
    const day0 = renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: 'People buy online.' } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    fireEvent.change(screen.getByLabelText('对照参考后重写'), { target: { value: 'Online shopping puts pressure on traditional stores.' } })
    fireEvent.click(screen.getByRole('button', { name: '保存重写' }))
    day0.unmount()

    // Advance +3 days -> enter due retest -> view hint AND history BEFORE typing -> unmount (simulate reload/restart!)
    vi.setSystemTime(new Date('2026-12-22T12:00:00'))
    const visit1 = renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    fireEvent.click(screen.getByRole('button', { name: /查看提示/ }))
    fireEvent.click(screen.getByRole('button', { name: /查看历史作答/ }))
    expect(screen.getByText('已查看提示（记非独立）')).toBeTruthy()
    expect(screen.getByText('已参考旧答案（记非独立）')).toBeTruthy()
    const persistedAttemptId = savedDrills().drafts['writing:translate-01'].attemptId
    expect(savedDrills().drafts['writing:translate-01']).toMatchObject({
      sessionMode: 'retest', viewedHint: true, viewedOldAnswer: true, rewrite: '', secondRewrite: '', locked: false,
    })
    visit1.unmount()

    // Remount after simulated restart -> MUST still show both assistance flags & preserve same attemptId!
    const visit2 = renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=translate-01')
    expect(screen.getByText('已查看提示（记非独立）')).toBeTruthy()
    expect(screen.getByText('已参考旧答案（记非独立）')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: 'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.' } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))

    const rec = savedDrills().writing['translate-01']
    expect(rec.firstAnswer).toBe('People buy online.')
    const latest = rec.history.at(-1)
    expect(latest.attemptId).toBe(persistedAttemptId)
    expect(latest.viewedHint).toBe(true)
    expect(latest.viewedOldAnswer).toBe(true)
    expect(latest.independent).toBe(false)
    expect(latest.mode).toBe('retest')
    visit2.unmount()
  })

  test('Round 5: structured AI semantic eval runs local math check, enforces confirmation/mock without paid call, and applies cache respecting independence', async () => {
    const trendItem = WRITING_DRILL_BY_ID['trend-01']
    const itemVersion = itemVersionOf(trendItem)
    const badAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 60 percentage points over the decade.'
    const goodAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 40 percentage points over the decade.'
    const badCacheKey = buildSemanticCacheKey({
      itemId: 'trend-01',
      itemVersion,
      answer: badAnswer,
      ruleVersion: WRITING_EVAL_RULE_VERSION,
      provider: 'deepseek',
      model: 'deepseek-chat',
      strictness: 'standard',
    })
    const goodCacheKey = buildSemanticCacheKey({
      itemId: 'trend-01',
      itemVersion,
      answer: goodAnswer,
      ruleVersion: WRITING_EVAL_RULE_VERSION,
      provider: 'deepseek',
      model: 'deepseek-chat',
      strictness: 'standard',
    })
    writeSemanticCache(badCacheKey, {
      data: {
        extractedClaims: [{ subject: 'online shopping', value: '60', unit: 'pp', timeframe: '2010-2020', comparison: 'percentage_points', direction: 'up' }],
        semanticConsistency: 'consistent',
        grammarIssues: [],
        correction: 'Use 40 percentage points instead of 60.',
        explanation: 'Cached AI semantic analysis.',
        confidence: 0.9,
      },
    })
    writeSemanticCache(goodCacheKey, {
      data: {
        extractedClaims: [
          { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
          { subject: 'online shopping', value: '60', unit: '%', timeframe: '2020', comparison: 'level', direction: 'up' },
          { subject: 'online shopping', value: '40', unit: 'pp', timeframe: '2010-2020', comparison: 'percentage_points', direction: 'up' },
        ],
        semanticConsistency: 'consistent',
        grammarIssues: [],
        correction: '',
        explanation: 'Accurate paraphrase.',
        confidence: 0.92,
      },
    })

    // Privacy invariant: NO plaintext essay text appears in localStorage keys or cache index keys!
    expect(badCacheKey).not.toContain('shopping online')
    expect(goodCacheKey).not.toContain('shopping online')
    for (let i = 0; i < localStorage.length; i += 1) {
      const storageKey = localStorage.key(i) || ''
      expect(storageKey).not.toContain('shopping online')
      expect(storageKey).not.toContain('percentage points')
    }
    const storedCache = JSON.parse(localStorage.getItem(SEMANTIC_CACHE_KEY) || '{}')
    for (const cacheEntryKey of Object.keys(storedCache)) {
      expect(cacheEntryKey).not.toContain('shopping online')
      expect(cacheEntryKey).not.toContain('percentage points')
    }

    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=trend-01')
    // 1. Submit bad answer -> weak queued; cached AI says consistent, BUT local math catches 60 pp & keeps weak!
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: badAnswer } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))

    await waitFor(() => expect(screen.getByText('已命中缓存 · 未重复调用')).toBeTruthy())
    expect(screen.queryByText('发送给模型前确认')).toBeNull()
    expect(screen.getByText('本地数学核验：发现冲突')).toBeTruthy()
    expect(screen.getByText(/AI 提取声明数值错误（百分点）/)).toBeTruthy()
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()

    // 2. Start fresh attempt, view hint (non-independent), submit good answer -> cached pass MUST NOT clear weak!
    fireEvent.click(screen.getByRole('button', { name: '重新独立作答' }))
    fireEvent.click(screen.getByRole('button', { name: /查看提示/ }))
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: goodAnswer } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))
    await waitFor(() => expect(screen.getByText(/本地数学核验：通过（\d+ 项）/)).toBeTruthy())
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()

    // 3. Start clean independent attempt, submit good answer -> offline keeps weak, then cached verified AI+math clears weak without modal!
    fireEvent.click(screen.getByRole('button', { name: '重新独立作答' }))
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: goodAnswer } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))
    await waitFor(() => expect(savedDrills().weak['writing:trend-01']).toBeUndefined())
    expect(screen.queryByText('发送给模型前确认')).toBeNull()

    // 4. Uncached answer -> opens confirmation modal; choosing mock completes safely without external call!
    fireEvent.click(screen.getByRole('button', { name: '重新独立作答' }))
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: 'The share of online shoppers tripled from 20% in 2010 to 60% in 2020.' } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))
    await waitFor(() => expect(screen.getByText('发送给模型前确认')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '使用模拟反馈' }))
    await waitFor(() => expect(screen.getByText('模拟评估（未调用模型）')).toBeTruthy())
  })

  test('v0.9.5 A->B race: late consistent response for Answer A is discarded and never clears weak for bad Answer B', async () => {
    configureSyntheticApiSettings()
    const deferredA = createDeferred()
    const fetchMock = vi.fn(() => deferredA.promise)
    vi.stubGlobal('fetch', fetchMock)

    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=trend-01')

    // Submit valid Answer A and start slow AI evaluation through confirmation modal.
    const answerA = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, tripling over the decade.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: answerA } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))
    await waitFor(() => expect(screen.getByText('发送给模型前确认')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '确认发送' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    // Before A resolves, start a fresh attempt and submit bad Answer B (`fourfold`, enters weak).
    fireEvent.click(screen.getByRole('button', { name: '重新独立作答' }))
    const answerB = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: answerB } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()
    expect(Object.keys(savedDrills().weak)).toHaveLength(1)

    // Now resolve A's late consistent 0.96 response.
    deferredA.resolve(makeSemanticFetchResponse({
      extractedClaims: [
        { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
        { subject: 'online shopping', value: '60', unit: '%', timeframe: '2020', comparison: 'level', direction: 'up' },
        { subject: 'online shopping', value: '3', unit: 'times', timeframe: '2010-2020', comparison: 'multiple', direction: 'up' },
      ],
      semanticConsistency: 'consistent',
      grammarIssues: [],
      correction: '',
      explanation: 'STALE_CONSISTENT_FEEDBACK_FROM_A',
      confidence: 0.96,
    }))

    await waitFor(() => expect(screen.queryByText('发送给模型前确认')).toBeNull())
    expect(screen.queryByText('STALE_CONSISTENT_FEEDBACK_FROM_A')).toBeNull()
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()
    expect(Object.keys(savedDrills().weak)).toHaveLength(1)
    expect(savedDrills().writing['trend-01'].lastAiEval).toBeUndefined()
  })

  test('v0.9.5 B->A reverse race: late contradictory response for bad Answer A never re-adds weak or pollutes mastered Answer B', async () => {
    configureSyntheticApiSettings()
    const deferredBad = createDeferred()
    const fetchMock = vi.fn(() => deferredBad.promise)
    vi.stubGlobal('fetch', fetchMock)

    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=trend-01')

    // Submit bad Answer A and start slow AI evaluation.
    const badAnswerA = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: badAnswerA } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))
    await waitFor(() => expect(screen.getByText('发送给模型前确认')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '确认发送' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    // Switch to fresh attempt, submit valid Answer B (`40 pp`), and confirm mastery via self-grade.
    fireEvent.click(screen.getByRole('button', { name: '重新独立作答' }))
    const validAnswerB = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a gain of 40 percentage points over the decade.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: validAnswerB } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    fireEvent.click(screen.getByRole('button', { name: '基本掌握（3天）' }))
    expect(savedDrills().weak['writing:trend-01']).toBeUndefined()

    // Resolve A's late contradictory response.
    deferredBad.resolve(makeSemanticFetchResponse({
      extractedClaims: [
        { subject: 'online shopping', value: '4', unit: 'times', timeframe: '2010-2020', comparison: 'multiple', direction: 'up' },
      ],
      semanticConsistency: 'contradictory',
      grammarIssues: [],
      correction: 'Use tripling instead of fourfold.',
      explanation: 'STALE_CONTRADICTORY_FEEDBACK_FROM_A',
      confidence: 0.94,
    }))

    await waitFor(() => expect(screen.queryByText('发送给模型前确认')).toBeNull())
    expect(screen.queryByText('STALE_CONTRADICTORY_FEEDBACK_FROM_A')).toBeNull()
    expect(savedDrills().weak['writing:trend-01']).toBeUndefined()
    expect(savedDrills().writing['trend-01'].lastAiEval).toBeUndefined()
  })

  test('v0.9.5 cross-item switch: slow AI response for trend-01 never renders on or mutates translate-01', async () => {
    configureSyntheticApiSettings()
    const deferredTrend = createDeferred()
    const fetchMock = vi.fn(() => deferredTrend.promise)
    vi.stubGlobal('fetch', fetchMock)

    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=trend-01')

    fireEvent.change(screen.getByLabelText('我的句子'), {
      target: { value: 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, tripling over the decade.' },
    })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))
    await waitFor(() => expect(screen.getByText('发送给模型前确认')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '确认发送' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    // Switch to translate-01 before trend-01 resolves, and submit an answer there so feedback area is mounted.
    fireEvent.click(screen.getByRole('button', { name: /越来越多的人选择在网上购物/ }))
    expect(screen.getAllByText('越来越多的人选择在网上购物，这给传统商店带来了巨大压力。').length).toBeGreaterThan(0)
    fireEvent.change(screen.getByLabelText('我的句子'), {
      target: { value: 'An increasing number of people are choosing to shop online, which has put enormous pressure on traditional stores.' },
    })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))

    // Resolve trend-01's delayed response.
    deferredTrend.resolve(makeSemanticFetchResponse({
      extractedClaims: [
        { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
        { subject: 'online shopping', value: '60', unit: '%', timeframe: '2020', comparison: 'level', direction: 'up' },
      ],
      semanticConsistency: 'consistent',
      grammarIssues: [],
      correction: '',
      explanation: 'STALE_CROSS_ITEM_FEEDBACK_FROM_TREND_01',
      confidence: 0.95,
    }))

    await waitFor(() => expect(screen.queryByText('发送给模型前确认')).toBeNull())
    expect(screen.queryByText('STALE_CROSS_ITEM_FEEDBACK_FROM_TREND_01')).toBeNull()
    expect(screen.queryByText('语义一致')).toBeNull()
    expect(savedDrills().writing['translate-01'].lastAiEval).toBeUndefined()
    expect(savedDrills().writing['trend-01'].lastAiEval).toBeUndefined()
  })

  test('v0.9.5 partial extraction attack: AI returning only 2010 20% with consistent/0.96 is blocked locally and keeps weak for fourfold answer', async () => {
    configureSyntheticApiSettings()
    const deferredPartial = createDeferred()
    const fetchMock = vi.fn(() => deferredPartial.promise)
    vi.stubGlobal('fetch', fetchMock)

    renderLab(<SentenceLab />, '/ielts/writing?mode=sentences&tab=writing&item=trend-01')

    const fourfoldAnswer = 'The proportion of people shopping online rose sharply from 20% in 2010 to 60% in 2020, a fourfold increase over the decade.'
    fireEvent.change(screen.getByLabelText('我的句子'), { target: { value: fourfoldAnswer } })
    fireEvent.click(screen.getByRole('button', { name: '提交并看反馈' }))
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'AI 结构化语义评估' }))
    await waitFor(() => expect(screen.getByText('发送给模型前确认')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '确认发送' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    deferredPartial.resolve(makeSemanticFetchResponse({
      extractedClaims: [
        { subject: 'online shopping', value: '20', unit: '%', timeframe: '2010', comparison: 'level', direction: 'up' },
      ],
      semanticConsistency: 'consistent',
      grammarIssues: [],
      correction: '',
      explanation: 'Partial extraction omitting fourfold claim.',
      confidence: 0.96,
    }))

    await waitFor(() => expect(screen.getByText('Partial extraction omitting fourfold claim.')).toBeTruthy())
    expect(screen.getByText(/本地数学核验：(发现冲突|提取不完整（未清错）)/)).toBeTruthy()
    expect(screen.queryByText(/本地数学核验：通过/)).toBeNull()
    expect(savedDrills().weak['writing:trend-01']).toBeTruthy()
  })
})
