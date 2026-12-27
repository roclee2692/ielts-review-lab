import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import JiufenIndexPage from './JiufenIndexPage.jsx'
import { JIUFEN_INDEX_STORAGE_KEY } from './jiufenParser.js'
import { REQUIRED_DOMAINS } from './setBuilder.js'

const TIER_A_SCORES = {
  answerAccuracyAndEvidence: 28,
  structureAuthenticity: 19,
  materialNaturalness: 14,
  materialCompleteness: 14,
  distractorQuality: 9,
  difficultyDiscrimination: 4,
  sourceTraceability: 5,
}

function makeQuestions(count, prefix) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-q${i + 1}`,
    prompt: `Synthetic prompt ${i + 1}`,
    answer: `ans-${i + 1}`,
  }))
}

function makeSyntheticSetPool() {
  const pool = []
  for (let p = 1; p <= 3; p += 1) {
    const qCount = p === 3 ? 14 : 13
    const id = `ui-r-p${p}`
    pool.push({
      id,
      subject: 'reading',
      part: p,
      titleEn: `UI Reading P${p}`,
      titleZh: `界面阅读第 ${p} 篇`,
      domain: REQUIRED_DOMAINS[p],
      hasFullContent: true,
      passage: `Synthetic UI reading passage ${p} with complete text and arguments.`,
      questions: makeQuestions(qCount, id),
      answers: Array.from({ length: qCount }, (_, i) => `ans-${i + 1}`),
      questionCount: qCount,
      rubricScores: { ...TIER_A_SCORES },
      practiced: false,
    })
  }
  const accents = ['GB', 'US', 'AU', 'GB']
  for (let p = 1; p <= 4; p += 1) {
    const id = `ui-l-p${p}`
    pool.push({
      id,
      subject: 'listening',
      part: p,
      titleEn: `UI Listening Part ${p}`,
      domain: REQUIRED_DOMAINS[p + 3],
      accent: accents[p - 1],
      hasFullContent: true,
      transcript: `Synthetic UI listening transcript for part ${p}.`,
      questions: makeQuestions(10, id),
      answers: Array.from({ length: 10 }, (_, i) => `ans-${i + 1}`),
      questionCount: 10,
      rubricScores: { ...TIER_A_SCORES },
      practiced: false,
    })
  }
  for (let t = 1; t <= 2; t += 1) {
    pool.push({
      id: `ui-w-t${t}`,
      subject: 'writing',
      part: t,
      titleEn: `UI Writing Task ${t}`,
      domain: REQUIRED_DOMAINS[t + 7],
      hasFullContent: true,
      prompt: `Synthetic writing prompt for task ${t}.`,
      modelAnswer: `Synthetic model essay for task ${t}.`,
      rubricScores: { ...TIER_A_SCORES },
      practiced: false,
    })
  }
  // Extra P3 replacement with wrong question count (12Q) and one valid replacement (14Q)
  pool.push({
    id: 'ui-r-p3-bad12',
    subject: 'reading',
    part: 3,
    titleEn: 'Short Replacement P3',
    domain: 'science',
    hasFullContent: true,
    passage: 'Synthetic short replacement reading passage with only 12 questions.',
    questions: makeQuestions(12, 'ui-r-p3-bad12'),
    answers: Array.from({ length: 12 }, (_, i) => `ans-${i + 1}`),
    questionCount: 12,
    rubricScores: { ...TIER_A_SCORES },
    practiced: false,
  })
  pool.push({
    id: 'ui-r-p3-good14',
    subject: 'reading',
    part: 3,
    titleEn: 'Valid Replacement P3',
    domain: 'science',
    hasFullContent: true,
    passage: 'Synthetic valid replacement reading passage with exact 14 questions.',
    questions: makeQuestions(14, 'ui-r-p3-good14'),
    answers: Array.from({ length: 14 }, (_, i) => `ans-${i + 1}`),
    questionCount: 14,
    rubricScores: { ...TIER_A_SCORES },
    practiced: false,
  })
  return pool
}

describe('JiufenIndexPage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('renders privacy notice, cleans pasted Jiufen text, displays warnings and dashes for missing scores, and saves locally', () => {
    render(<JiufenIndexPage />)

    expect(screen.getByText('导入的个人练习记录仅存于本机浏览器存储，绝不提交到代码仓库。')).toBeTruthy()

    const pasted = [
      'P1 Urban Beekeeping 城市养蜂 (V1) 超高频 平均正确率 72% 未做',
      'P1 Urban Beekeeping 城市养蜂 (V2) 平均正确率 --',
      'P2 Cognitive Bias 认知偏差 [机经] 平均 60% 已做 80%',
      'P3 The Secret Life of',
    ].join('\n')

    fireEvent.change(screen.getByLabelText('粘贴九分题库文本'), { target: { value: pasted } })
    fireEvent.click(screen.getByRole('button', { name: '清洗并预览' }))

    expect(screen.getAllByText('Urban Beekeeping')).toHaveLength(2)
    expect(screen.getByText('V1')).toBeTruthy()
    expect(screen.getByText('V2')).toBeTruthy()
    expect(screen.getByText('机经/回忆')).toBeTruthy()
    expect(screen.getByText('72%')).toBeTruthy()
    expect(screen.getByText('80%')).toBeTruthy()
    expect(screen.getByText('截断与清洗提示')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '保存到本机' }))
    expect(screen.getByText(/已保存 4 条索引到本机浏览器存储/)).toBeTruthy()
    expect(localStorage.getItem(JIUFEN_INDEX_STORAGE_KEY)).toContain('Urban Beekeeping')

    // Switch to dedup tab and verify V1/V2 version family is shown and not merged
    fireEvent.click(screen.getByRole('tab', { name: '去重与版本关系' }))
    expect(screen.getByText(/versionGroup: urban beekeeping/)).toBeTruthy()
    expect(screen.getByText('禁止合并')).toBeTruthy()

    // Switch to quality tab and verify title-only entries are strictly 未评估
    fireEvent.click(screen.getByRole('tab', { name: '质量审计' }))
    expect(screen.getAllByText('未评估').length).toBeGreaterThanOrEqual(4)
    expect(screen.getAllByText('仅有标题或统计信息，缺少完整原文/音频/题目与答案，无法打质量分。').length).toBe(4)

    // Switch to builder tab and verify honest 0 / 20 completion count
    fireEvent.click(screen.getByRole('tab', { name: '20 套精选组卷' }))
    expect(screen.getAllByText('0 / 20').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/尚缺 20 套/)).toBeTruthy()
  })

  it('displays rubric breakdown for full-content items and runs live single-slot replacement audit', () => {
    const pool = [
      ...makeSyntheticSetPool(),
      {
        id: 'ui-ko-item',
        subject: 'reading',
        part: 1,
        titleEn: 'Knocked Out Reading',
        hasFullContent: true,
        passage: 'Synthetic reading passage with ambiguous answer key.',
        questions: makeQuestions(13, 'ui-ko'),
        answers: Array.from({ length: 13 }, (_, i) => `ans-${i + 1}`),
        knockouts: ['ambiguous-answers'],
        rubricScores: { ...TIER_A_SCORES },
      },
    ]

    render(<JiufenIndexPage initialPool={pool} initialTab="quality" />)

    // Quality tab shows Tier A and hard knockout override
    expect(screen.getByText('Knocked Out Reading')).toBeTruthy()
    expect(screen.getAllByText('硬门槛淘汰').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('答案存在歧义')).toBeTruthy()
    expect(screen.getAllByText('93 / 100').length).toBeGreaterThanOrEqual(1)

    // Builder tab shows honest 1 / 20 + shortfall report + live single-slot replacement
    fireEvent.click(screen.getByRole('tab', { name: '20 套精选组卷' }))
    expect(screen.getAllByText('1 / 20').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/尚缺 19 套/)).toBeTruthy()

    // Try replacing Reading P3 (slot 2) with 12Q passage -> caught immediately!
    fireEvent.change(screen.getByLabelText('替换槽位'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('替换候选材料'), { target: { value: 'ui-r-p3-bad12' } })
    fireEvent.click(screen.getByRole('button', { name: '执行替换并审计' }))
    expect(screen.getByText('槽位替换审计未通过（已拦截）')).toBeTruthy()
    expect(screen.getByText(/阅读总题数必须为 40 题，当前为 38 题/)).toBeTruthy()

    // Replace Reading P3 (slot 2) with valid 14Q passage -> passes audit!
    fireEvent.change(screen.getByLabelText('替换候选材料'), { target: { value: 'ui-r-p3-good14' } })
    fireEvent.click(screen.getByRole('button', { name: '执行替换并审计' }))
    expect(screen.getByText('槽位替换审计通过')).toBeTruthy()
    expect(screen.getByText(/Valid Replacement P3 \(14Q\)/)).toBeTruthy()
  })
})
