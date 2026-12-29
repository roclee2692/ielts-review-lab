// ReviewMount 聚焦测试：合成夹具（isSyntheticSample:false 仅模拟真实本地卷形状，
// 内容全为虚构短句），用真实组件与真实头部按钮走完「作答 → 提交/结束本部分 →
// 成绩/复盘」路径，验证真实 StudyReview 的挂载位置与考中零泄漏：
// - PaperSection 阅读/听力：头部「提交」后直接全高 StudyReview（无中间长表），
//   外壳头部提供唯一的「返回试卷」/成绩/重新练习行（复盘 embedded 只留工具行）；提交前复盘与生词标记均未出现。
// - ExamRunner 整卷：成绩页分数卡「逐题精听/逐题精读」打开 StudyReview，
//   其返回回到原成绩页；保留复制/退出/返回选卷/新一轮，显示实际分数与用时。
// - PaperSection 写作：单科自由练习默认展开可打字引导计划，data.plans 经通用 patch
//   收集进快照且不计入词数（strict 全模考仍由 ExamRunner/Writing 的空白便笺口径覆盖）。
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import PaperSection from './PaperSection.jsx'
import ExamRunner from './ExamRunner.jsx'

const EXAM_ID = 'synth-review-mount-1'
const keyFor = (section) => `irl-paper-single:v1:${EXAM_ID}:${section}`
const stored = (section) => JSON.parse(localStorage.getItem(keyFor(section)) ?? 'null')

const glossary = {
  harbor: ['海港', '/hɑːr.bər/', 2],
  tidal: ['潮汐的', null, 2],
}

const readingPart = {
  title: 'Synthetic Harbour Passage',
  passage: 'The harbor shelters small boats.\n\nTidal patterns shape the harbour walls.',
  translations: [
    { text: 'The harbor shelters small boats.', zh: '海港庇护小船。' },
    { text: 'Tidal patterns shape the harbour walls.', zh: '潮汐规律塑造海港墙。' },
  ],
  questions: [
    {
      id: 'rm-r1', number: 1, type: 'gap',
      prompt: 'Small boats are sheltered by the ______.',
      instruction: 'ONE WORD ONLY',
      key: 'harbor',
      quote: 'harbor shelters small boats',
      quoteZh: '海港庇护小船',
      reasonZh: '定位句主语直接给出答案词。',
    },
    {
      id: 'rm-r2', number: 2, type: 'tfng',
      prompt: 'Tidal patterns shape the harbour walls.',
      key: 'TRUE',
      quote: 'Tidal patterns shape the harbour walls',
      reasonZh: '题干与定位句一致。',
    },
  ],
}

const listeningPart = {
  part: 1,
  // 本地 blob 音频占位：满足导入卷音频安全校验，测试中从不真正播放（play 已 stub）
  audioUrl: 'blob:synthetic-review-mount-part1',
  title: 'Synthetic Harbour Tour',
  transcript: 'Welcome to the harbour tour. The tour begins at noon at the harbor desk.',
  sentences: [
    { text: 'Welcome to the harbour tour.', start: 0, end: 2, zh: '欢迎参加海港参观。' },
    { text: 'The tour begins at noon at the harbor desk.', start: 2, end: 5, zh: '参观于中午在海港服务台开始。' },
  ],
  questions: [
    {
      id: 'rm-l1', number: 1, type: 'gap',
      prompt: 'The tour begins at ______.',
      key: 'noon',
      cueIndex: 1,
      reasonZh: '定位句直接给出时间。',
    },
  ],
}

const readingExam = {
  id: EXAM_ID,
  title: 'Synthetic Local Reading',
  isSyntheticSample: false,
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  glossary,
  reading: { passages: [readingPart] },
}

const listeningExam = {
  id: EXAM_ID,
  title: 'Synthetic Local Listening',
  isSyntheticSample: false,
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  glossary,
  listening: { parts: [listeningPart] },
}

const writingExam = {
  id: EXAM_ID,
  title: 'Synthetic Local Writing',
  isSyntheticSample: false,
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  writing: {
    task1: { id: 'rm-w1', taskNumber: 1, minWords: 2, title: 'Synthetic Task 1', prompt: 'Summarise the synthetic chart about harbour visits.' },
    task2: { id: 'rm-w2', taskNumber: 2, minWords: 2, title: 'Synthetic Task 2', prompt: 'Discuss the synthetic claim about coastal paths.' },
  },
}

const fullExam = {
  id: EXAM_ID,
  title: 'Synthetic Local Full Paper',
  isSyntheticSample: false,
  disclaimer: 'Synthetic fixture for mount tests only.',
  durationMinutes: { listening: 30, reading: 60, writing: 60 },
  glossary,
  listening: { parts: [listeningPart] },
  reading: { passages: [readingPart] },
  writing: {
    task1: { id: 'rm-w1', taskNumber: 1, minWords: 2, title: 'Synthetic Task 1', prompt: 'Summarise the synthetic chart about harbour visits.' },
    task2: { id: 'rm-w2', taskNumber: 2, minWords: 2, title: 'Synthetic Task 2', prompt: 'Discuss the synthetic claim about coastal paths.' },
  },
}

const playStub = vi.fn(() => Promise.resolve())
const pauseStub = vi.fn()

beforeEach(() => {
  localStorage.clear()
  playStub.mockClear().mockImplementation(() => Promise.resolve())
  pauseStub.mockClear()
  window.HTMLMediaElement.prototype.play = playStub
  window.HTMLMediaElement.prototype.pause = pauseStub
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('PaperSection reading → StudyReview (real local)', () => {
  test('strict running: review and glossary are not loaded before submit; header submit mounts StudyReview directly', async () => {
    const onBack = vi.fn()
    const { container } = render(<PaperSection exam={readingExam} section="reading" onBack={onBack} />)

    // 考中（严格）零泄漏：无复盘根、无生词标记、无答案/译文/解析文案
    expect(container.querySelector('.sr-root')).toBeNull()
    expect(container.querySelector('.studytext-word')).toBeNull()
    expect(screen.queryByText('参考答案')).toBeNull()
    expect(screen.queryByText('原文定位')).toBeNull()
    expect(screen.queryByText(/海港庇护小船/)).toBeNull()

    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'harbor' } })
    fireEvent.click(screen.getByLabelText('TRUE'))
    // 作答中依然不加载复盘
    expect(container.querySelector('.sr-root')).toBeNull()

    // 真实头部提交按钮
    fireEvent.click(screen.getByRole('button', { name: '提交' }))

    // 直接全高 StudyReview：唯一成绩行在外壳头部，复盘在宿主内（embedded 无重复标题），无中间长表
    // （先等懒加载复盘的工具行出现再断言分数/标记）
    expect(await screen.findByRole('toolbar', { name: '复盘工具' })).toBeTruthy()
    expect(screen.queryByText('阅读复盘')).toBeNull()
    expect(screen.getAllByText(/正确 2\/2/).length).toBeGreaterThan(0)
    expect(container.querySelector('.sr-root')).toBeTruthy()
    expect(container.querySelector('.ps-review-host > .sr-root')).toBeTruthy()
    expect(container.querySelector('.ps-review-list')).toBeNull()
    expect(container.querySelector('.ps-review-bar')).toBeNull()
    // 唯一标题+统计行在外壳头部：互斥的正确/错/未答，不再有第二条摘要栏重复成绩。
    expect(screen.getByText(/正确 2\/2 · 错 0 · 未答 0/)).toBeTruthy()
    // 仅 2 题不估分；embedded 复盘无第二标题行（头部统计由外壳唯一承载）。
    expect(screen.queryByText(/估分/)).toBeNull()
    expect(container.querySelector('.sr-header')).toBeNull()
    // 复盘内容：参考答案 / 原文定位 / 参考译文 + 生词标记（提交后才加载）
    expect(screen.getByText('参考答案')).toBeTruthy()
    expect(screen.getAllByText('原文定位').length).toBeGreaterThan(0)
    expect(screen.getAllByText('参考译文').length).toBeGreaterThan(0)
    expect(container.querySelector('.studytext-word')).toBeTruthy()
    // 头部唯一明确返回入口 + 重练能力
    expect(screen.getByRole('button', { name: '返回试卷' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '重新练习' })).toBeTruthy()

    // 重练回到考卷舞台且只清本单科键语义不变
    fireEvent.click(screen.getByRole('button', { name: '重新练习' }))
    expect(screen.getByLabelText('Answer 1')).toBeTruthy()
    expect(container.querySelector('.sr-root')).toBeNull()
    expect(stored('reading').phase).toBe('running')
  })

  test('finished reload mounts StudyReview again and 返回试卷 calls onBack', async () => {
    const first = render(<PaperSection exam={readingExam} section="reading" onBack={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'harbor' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(await screen.findByRole('toolbar', { name: '复盘工具' })).toBeTruthy()
    first.unmount()

    const onBack = vi.fn()
    const { container } = render(<PaperSection exam={readingExam} section="reading" onBack={onBack} />)
    expect(await screen.findByRole('toolbar', { name: '复盘工具' })).toBeTruthy()
    expect(screen.getAllByText(/正确 1\/2/).length).toBeGreaterThan(0)
    expect(container.querySelector('.sr-root')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '返回试卷' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})

describe('PaperSection listening → StudyReview (real local)', () => {
  test('no review before submit; after header submit transcript review mounts without autoplay, 返回试卷 works', async () => {
    const onBack = vi.fn()
    const { container } = render(<PaperSection exam={listeningExam} section="listening" onBack={onBack} />)
    expect(container.querySelector('.sr-root')).toBeNull()
    expect(screen.queryByText('听力复盘')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '开始听力' }))
    fireEvent.change(screen.getByLabelText('Answer for question 1'), { target: { value: 'noon' } })
    const playsBeforeSubmitReview = playStub.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(await screen.findByRole('toolbar', { name: '复盘工具' })).toBeTruthy()
    expect(screen.queryByText('听力复盘')).toBeNull()
    expect(container.querySelector('.sr-root')).toBeTruthy()
    expect(screen.getAllByText(/正确 1\/1/).length).toBeGreaterThan(0)
    // 字幕按词分段渲染，用宿主 textContent 核对句子完整出现
    expect(container.querySelector('.sr-root')?.textContent).toContain('The tour begins at noon at the harbor desk.')
    // 复盘挂载不自动起播（播放次数不增加）
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(playStub.mock.calls.length).toBe(playsBeforeSubmitReview)

    fireEvent.click(screen.getByRole('button', { name: '返回试卷' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})

describe('PaperSection writing plan patch (generic collect)', () => {
  test('guided plan { plans } patch persists per-task in snapshot without counting as essay words', () => {
    render(<PaperSection exam={writingExam} section="writing" onBack={vi.fn()} />)
    // 单科自由写作默认展开引导计划（无需先点「计划」），且没有 strict 空白便笺。
    expect(screen.queryByLabelText('草稿便笺')).toBeNull()
    const overview = screen.getByLabelText('结构与 Overview')
    expect(screen.getByLabelText('比较分组')).toBeTruthy()
    fireEvent.change(overview, { target: { value: 'synthetic plan outline' } })
    fireEvent.blur(overview)

    const snap = stored('writing')
    expect(snap.data.plans['rm-w1'].overview).toBe('synthetic plan outline')
    expect(snap.data.answers['rm-w1']).toBe('')

    // 交卷后计划仍在快照中，词数只按正文计算（两篇均为 0/2），写作不估分。
    fireEvent.click(screen.getByRole('button', { name: '提交' }))
    expect(screen.getAllByText('0/2 词')).toHaveLength(2)
    expect(screen.queryByText(/估分/)).toBeNull()
    expect(stored('writing').data.plans['rm-w1'].overview).toBe('synthetic plan outline')
  })
})

describe('ExamRunner full exam → StudyReview from scorecards', () => {
  const stageOf = () => document.querySelector('.exam-runner')?.getAttribute('data-stage')

  test('header end-section flow to results, then 逐题精读/精听 open full-height StudyReview and back returns to results', async () => {
    const onBack = vi.fn()
    const { container } = render(<ExamRunner exam={fullExam} onBack={onBack} />)

    // 预检（默认严格）：复盘未加载，试音确认 → 开始考试
    expect(container.querySelector('.sr-root')).toBeNull()
    const deviceAudio = document.querySelector('.cxl-device audio')
    expect(deviceAudio).toBeTruthy()
    fireEvent(deviceAudio, new Event('playing'))
    fireEvent.click(screen.getByRole('button', { name: 'I hear it — confirm' }))
    fireEvent.click(screen.getByRole('button', { name: '开始考试' }))
    await waitFor(() => expect(stageOf()).toBe('listening'))

    // 严格考中：无复盘/生词/答案泄漏
    expect(container.querySelector('.sr-root')).toBeNull()
    expect(container.querySelector('.studytext-word')).toBeNull()
    expect(screen.queryByText('参考答案')).toBeNull()

    // 听力播完（单段 ended）后头部按钮可用，双击确认结束本部分
    // 先等挂载引导真正起播（playingPart 就绪）再派发 ended，否则 handler 会忽略
    await waitFor(() => expect(playStub).toHaveBeenCalled())
    const audio = document.querySelector('audio[aria-label="Listening playback"]')
    expect(audio).toBeTruthy()
    fireEvent(audio, new Event('ended'))
    await waitFor(() => expect(screen.getByRole('button', { name: /结束听力/ }).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: /结束听力/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束听力？' }))
    await waitFor(() => expect(stageOf()).toBe('reading'))
    expect(container.querySelector('.sr-root')).toBeNull()

    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: 'harbor' } })
    fireEvent.click(screen.getByLabelText('TRUE'))
    fireEvent.click(screen.getByRole('button', { name: /结束阅读/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束阅读？' }))
    await waitFor(() => expect(stageOf()).toBe('writing'))

    fireEvent.change(screen.getByLabelText('Writing Task 1 作文输入区'), { target: { value: 'one two' } })
    fireEvent.click(screen.getByRole('button', { name: /结束写作/ }))
    fireEvent.click(screen.getByRole('button', { name: '确认结束写作？' }))

    // 成绩页：实际分数与用时、无推断等级，分数卡含逐题入口（考前/考中均无复盘挂载）
    expect(await screen.findByText('模考成绩')).toBeTruthy()
    expect(screen.getAllByText(/用时/).length).toBeGreaterThan(0)
    // 本夹具听/读各仅 2 题：不满 40 题绝不出现估分/Band 推断。
    expect(screen.queryByText(/Band|级分数|预估分数|估分/)).toBeNull()
    expect(container.querySelector('.sr-root')).toBeNull()
    const readBtn = screen.getByRole('button', { name: '逐题精读' })
    const listenBtn = screen.getByRole('button', { name: '逐题精听' })
    expect(readBtn).toBeTruthy()
    expect(listenBtn).toBeTruthy()

    // 逐题精读 → 全高 StudyReview；其返回回到原成绩页
    fireEvent.click(readBtn)
    expect(await screen.findByText('阅读复盘')).toBeTruthy()
    expect(container.querySelector('.exam-review-host > .sr-root')).toBeTruthy()
    expect(screen.getByText('参考答案')).toBeTruthy()
    expect(screen.getByText(/正确 2\/2/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())
    expect(container.querySelector('.sr-root')).toBeNull()

    // 逐题精听 → 字幕复盘，不自动播放
    const playsAtResults = playStub.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: '逐题精听' }))
    expect(await screen.findByText('听力复盘')).toBeTruthy()
    expect(container.querySelector('.sr-root')?.textContent).toContain('The tour begins at noon at the harbor desk.')
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(playStub.mock.calls.length).toBe(playsAtResults)
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    await waitFor(() => expect(screen.getByText('模考成绩')).toBeTruthy())

    // 原动作保留：返回选卷（onBack）与新一轮（回预检）
    fireEvent.click(screen.getByRole('button', { name: '返回选卷' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '新一轮' }))
    expect(await screen.findByRole('button', { name: '开始考试' })).toBeTruthy()
  })
})
