// StudyReview 合成测试：全部虚构短句，无真实试卷内容。
// ReplayTranscript 用 vi.mock 隔离音频（绝不播放）；StudyText/StudyLexicon 用真实实现。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StudyReview from './StudyReview.jsx'
import { scoreSection } from './scoring.js'

const trustedPaperRef = vi.hoisted(() => ({ current: null }))
vi.mock('./paperLibrary.js', () => ({
  isBundledPaper: (exam) => exam != null && exam === trustedPaperRef.current,
}))

vi.mock('./ReplayTranscript.jsx', async () => {
  const React = await import('react')
  function MockReplay({ part, question, showTranslation, markWords, showEvidence, fontSize, hideOriginal }) {
    return React.createElement(
      'div',
      {
        'data-testid': 'replay-transcript',
        'data-part': part?.part ?? '',
        'data-qid': question?.id ?? '',
        'data-cue': question?.cueIndex ?? '',
        'data-zh': String(showTranslation),
        'data-mark': String(markWords),
        'data-evidence': String(showEvidence),
        'data-font': String(fontSize ?? ''),
        'data-hide-original': String(Boolean(hideOriginal)),
      },
      part?.transcript ?? '',
    )
  }
  return { default: MockReplay }
})

const glossary = {
  harbor: ['海港', '/ˈhɑː.bər/', 2],
  tidal: ['潮汐的', null, 2],
}

const readingExam = {
  id: 'synth-read-1',
  title: 'Synthetic Reading Review',
  glossary,
  reading: {
    passages: [
      {
        title: 'Passage One',
        passage: 'The harbor shelters small boats.\n\nTidal patterns shape the harbor.',
        translations: [
          { text: 'The harbor shelters small boats.', zh: '海港庇护小船。' },
          { text: 'Tidal patterns shape the harbor.', zh: '潮汐规律塑造海港。' },
        ],
        questions: [
          {
            id: 'r1', number: 1, type: 'mcq',
            instruction: 'Choose the correct answer.',
            prompt: 'What shelters small boats?',
            options: ['A. The lighthouse', 'B. The harbor'],
            key: 'B',
            quote: 'shelters small boats',
            quoteZh: '庇护小船',
            reasonZh: '定位句主语是海港。',
            trapZh: '注意 shelters 的主语被偷换时最易错。',
          },
          {
            id: 'r2', number: 2, type: 'tfng',
            prompt: 'Tidal patterns shape the harbor.',
            key: 'TRUE',
            quote: 'Tidal patterns shape the harbor',
            reasonZh: '题干与定位句一致。',
          },
          {
            id: 'r3', number: 3, type: 'tfng',
            prompt: 'The harbor is closed at night.',
            key: 'NOT GIVEN',
            reasonZh: '原文未提及夜间关闭。',
          },
        ],
      },
      {
        title: 'Passage Two',
        passage: 'A second synthetic passage about gardens.',
        translations: [
          { text: 'A second synthetic passage about gardens.', zh: '第二篇合成文章讲花园。' },
        ],
        questions: [
          {
            id: 'r4', number: 14, type: 'gap',
            prompt: 'The passage is about ______.',
            key: 'gardens',
            quote: 'passage about gardens',
            explanation: '定位句直接给出主题词。',
          },
        ],
      },
    ],
  },
}

const readingAnswers = { r1: 'A', r2: 'TRUE', r3: 'FALSE', r4: 'gardens' }

function readingResults(exam = readingExam, answers = readingAnswers) {
  const questions = exam.reading.passages.flatMap((p) => p.questions)
  return scoreSection(questions, answers)
}

function renderReading(overrides = {}) {
  const exam = overrides.exam ?? readingExam
  const answers = overrides.answers ?? readingAnswers
  return render(
    <StudyReview
      exam={exam}
      section="reading"
      results={readingResults(exam, answers)}
      data={overrides.data ?? { answers, flags: { r3: true }, notes: { r2: '已核对定位句' }, index: 0 }}
      elapsedSeconds={overrides.elapsedSeconds ?? 754}
      onBack={overrides.onBack ?? (() => {})}
    />,
  )
}

const listeningExam = {
  id: 'synth-listen-1',
  title: 'Synthetic Listening Review',
  glossary,
  listening: {
    parts: [
      {
        part: 1,
        transcript: 'Welcome to the library tour.',
        sentences: [
          { text: 'Welcome to the library.', start: 0, end: 2, zh: '欢迎来到图书馆。' },
          { text: 'The tour begins at noon at the harbor desk.', start: 2, end: 5, zh: '参观从中午在海港服务台开始。' },
        ],
        questions: [
          {
            id: 'l1', number: 1, type: 'mcq',
            prompt: 'When does the tour begin?',
            options: ['A. At dawn', 'B. At noon'],
            key: 'B',
            cueIndex: 1,
          },
        ],
      },
      {
        part: 2,
        transcript: 'Ticket prices are posted at the gate.',
        sentences: [
          { text: 'Tickets cost five coins.', start: 0, end: 2, zh: '门票五枚硬币。' },
        ],
        questions: [
          {
            id: 'l2', number: 11, type: 'gap',
            prompt: 'Tickets cost ______ coins.',
            key: 'five',
            quote: 'Tickets cost five coins',
            quoteZh: '门票五枚硬币',
            reasonZh: '定位句直接给出数字。',
          },
        ],
      },
    ],
  },
}

const listeningAnswers = { l1: 'A', l2: 'five' }

function renderListening() {
  const questions = listeningExam.listening.parts.flatMap((p) => p.questions)
  return render(
    <StudyReview
      exam={listeningExam}
      section="listening"
      results={scoreSection(questions, listeningAnswers)}
      data={{ answers: listeningAnswers, flags: {}, notes: {}, index: 0 }}
      elapsedSeconds={312}
      onBack={() => {}}
    />,
  )
}

beforeEach(() => {
  globalThis.localStorage?.clear()
  trustedPaperRef.current = null
})

describe('StudyReview reading', () => {
  it('shows slim header with score, elapsed seconds, counters and provenance chip', () => {
    renderReading()
    expect(screen.getByText('Synthetic Reading Review')).toBeTruthy()
    expect(screen.getByText('阅读复盘')).toBeTruthy()
    expect(screen.getByText('正确 2/4')).toBeTruthy()
    // 仅 4 题的分篇复盘绝不估分。
    expect(screen.queryByText(/估分/)).toBeNull()
    expect(screen.getByText('错 2 · 未答 0')).toBeTruthy()
    expect(screen.getByText('用时 12:34')).toBeTruthy()
    expect(screen.getByText('第三方社区转写')).toBeTruthy()
    expect(screen.queryByText('官方公开样题')).toBeNull()
  })

  it('labels only the exact trusted bundled sample, never arbitrary mlp24 imports', () => {
    const fakeImport = { ...readingExam, id: 'mlp24' }
    const questions = fakeImport.reading.passages.flatMap((p) => p.questions)
    const first = render(
      <StudyReview
        exam={fakeImport}
        section="reading"
        results={scoreSection(questions, readingAnswers)}
        data={{ answers: readingAnswers, index: 0 }}
        elapsedSeconds={60}
        onBack={() => {}}
      />,
    )
    expect(screen.queryByText('官方公开样题')).toBeNull()
    expect(screen.getByText('第三方社区转写')).toBeTruthy()
    first.unmount()

    const trusted = { ...readingExam, id: 'mlp24' }
    trustedPaperRef.current = trusted
    render(
      <StudyReview
        exam={trusted}
        section="reading"
        results={scoreSection(questions, readingAnswers)}
        data={{ answers: readingAnswers, index: 0 }}
        elapsedSeconds={60}
        onBack={() => {}}
      />,
    )
    const chip = screen.getByText('官方公开样题')
    expect(chip.className).toContain('is-official')
    expect(chip.getAttribute('title')).toContain('非官方逐题解析')
    expect(screen.queryByText('官方已核验')).toBeNull()
  })

  it('initial question: wrong option pink, correct option green, evidence highlighted in article', async () => {
    const { container } = renderReading()
    // 选项着色：A 是作答（错，粉红），B 是参考答案（绿）
    const optionA = screen.getByText('The lighthouse').closest('li')
    const optionB = screen.getByText('The harbor').closest('li')
    expect(optionA.className).toContain('is-wrong')
    expect(optionB.className).toContain('is-correct')
    // 参考答案/你的答案解析为选项全文本
    expect(screen.getByText('B. The harbor')).toBeTruthy()
    expect(screen.getByText('A. The lighthouse')).toBeTruthy()
    // 证据块 + 译文 + 解析 + 易错提示
    expect(screen.getByText('庇护小船')).toBeTruthy()
    expect(screen.getByText('定位句主语是海港。')).toBeTruthy()
    expect(screen.getByText(/注意 shelters 的主语/)).toBeTruthy()
    // 左栏原文真实 quote 高亮（StudyText 按词分段，拼接即定位句）
    const left = container.querySelector('.sr-left')
    const focusText = [...left.querySelectorAll('mark[data-focus="1"]')]
      .map((m) => m.textContent).join('')
    expect(focusText).toBe('shelters small boats')
    // 段落译文（与段落对齐）
    expect(screen.getByText('海港庇护小船。')).toBeTruthy()
    // 词汇标记：harbor band2 在 markWords 默认开时可查
    expect(container.querySelector('[data-study-word="harbor"]')).toBeTruthy()
  })

  it('clicking a number jumps to that question and moves the highlight', async () => {
    const user = userEvent.setup()
    const { container } = renderReading()
    await user.click(screen.getByRole('button', { name: '第 2 题，回答正确' }))
    expect(container.querySelector('.rq-status')?.textContent).toContain('回答正确')
    expect(screen.getByText('题干与定位句一致。')).toBeTruthy()
    const left = container.querySelector('.sr-left')
    const focusText = [...left.querySelectorAll('mark[data-focus="1"]')]
      .map((m) => m.textContent).join('')
    expect(focusText).toBe('Tidal patterns shape the harbor')
  })

  it('NOT GIVEN without quote flags 待核对 and never fabricates evidence', async () => {
    const user = userEvent.setup()
    renderReading()
    await user.click(screen.getByRole('button', { name: '第 3 题，回答错误' }))
    expect(screen.getAllByText(/待核对/).length).toBeGreaterThan(0)
    expect(screen.getByText(/NOT GIVEN 表示原文未给出相关信息/)).toBeTruthy()
    expect(screen.getByText('原文未提及夜间关闭。')).toBeTruthy()
    // 已标记旗标出现在题头与导航
    expect(screen.getAllByLabelText('已标记').length).toBeGreaterThan(0)
  })

  it('wrong-only toggle filters numbers and next-wrong wraps across questions', async () => {
    const user = userEvent.setup()
    renderReading()
    await user.click(screen.getByRole('button', { name: '第 3 题，回答错误' }))
    await user.click(screen.getByRole('button', { name: '只看错题' }))
    // 导航只剩错题号（当前 Passage2 的 14 不在当前部分，先在 Passage One 内）
    expect(screen.queryByRole('button', { name: '第 2 题，回答正确' })).toBeNull()
    expect(screen.getByRole('button', { name: '第 3 题，回答错误' })).toBeTruthy()
    // 下一错题从第 3 题绕回第 1 题；上一错题再绕回第 3 题
    await user.click(screen.getByRole('button', { name: '下一错题' }))
    expect(screen.getByText('What shelters small boats?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '上一错题' }))
    expect(screen.getByText('The harbor is closed at night.')).toBeTruthy()
  })

  it('bottom row: only current passage numbers; passage switch changes part', async () => {
    const user = userEvent.setup()
    const { container } = renderReading()
    const nav = screen.getByRole('navigation', { name: '题目导航' })
    expect(within(nav).getByRole('button', { name: '第 1 题，回答错误' })).toBeTruthy()
    expect(within(nav).queryByRole('button', { name: /14/ })).toBeNull()

    const passageBtn = screen.getByRole('button', { name: 'Passage 2' })
    expect(passageBtn.title).toContain('Passage Two')
    await user.click(passageBtn)
    expect(container.textContent).toContain('A second synthetic passage about gardens.')
    expect(within(nav).getByRole('button', { name: '第 14 题，回答正确' })).toBeTruthy()
    expect(container.querySelector('.sr-answer-row')?.textContent).toContain('gardens')
    const left = container.querySelector('.sr-left')
    const focusText = [...left.querySelectorAll('mark[data-focus="1"]')]
      .map((m) => m.textContent).join('')
    expect(focusText).toBe('passage about gardens')
  })

  it('per-question notes persist per paper+question and seed from data.notes', async () => {
    const user = userEvent.setup()
    renderReading()
    const noteBox = screen.getByLabelText('第 1 题笔记')
    await user.type(noteBox, '主语别看反')
    await user.click(screen.getByRole('button', { name: '第 2 题，回答正确' }))
    // data.notes 预置的第 2 题笔记可见
    expect(screen.getByLabelText('第 2 题笔记').value).toBe('已核对定位句')
    await user.click(screen.getByRole('button', { name: '第 1 题，回答错误' }))
    expect(screen.getByLabelText('第 1 题笔记').value).toContain('主语别看反')
    const saved = globalThis.localStorage.getItem('irl-study-review-notes:v1:synth-read-1')
    expect(saved).toContain('主语别看反')
  })

  it('zoom, translation toggle, lexicon panel, analysis collapse and answers toggle work', async () => {
    const user = userEvent.setup()
    renderReading()
    await user.click(screen.getByRole('button', { name: '增大字号' }))
    expect(screen.getByText('18')).toBeTruthy()

    // 译文关：段落参考译文消失
    await user.click(screen.getByRole('button', { name: '译文' }))
    expect(screen.queryByText('海港庇护小船。')).toBeNull()
    await user.click(screen.getByRole('button', { name: '译文' }))
    expect(screen.getByText('海港庇护小船。')).toBeTruthy()

    // 生词本面板（真实 StudyLexicon）
    await user.click(screen.getByRole('button', { name: '生词本' }))
    expect(screen.getByText(/生词本（最近收藏）/)).toBeTruthy()

    // 解析折叠
    await user.click(screen.getByRole('button', { name: '收起解析' }))
    expect(screen.queryByText('定位句主语是海港。')).toBeNull()
    await user.click(screen.getByRole('button', { name: '展开解析' }))
    expect(screen.getByText('定位句主语是海港。')).toBeTruthy()

    // 答案解析总开关关：解析区整体隐藏
    await user.click(screen.getByRole('button', { name: '答案解析' }))
    expect(screen.queryByText('定位句主语是海港。')).toBeNull()
  })

  it('back button calls onBack; empty exam renders contained empty state', () => {
    const onBack = vi.fn()
    renderReading({ onBack })
    screen.getByRole('button', { name: '返回' }).click()
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('complete 40-question reading shows 估分 6.5 with tooltip in header; embedded hides the duplicate heading row', () => {
    const questions = Array.from({ length: 40 }, (_, i) => ({
      id: `b${i + 1}`, number: i + 1, type: 'gap',
      prompt: `Synthetic forty blank ${i + 1}: ______.`, key: 'alpha',
    }))
    const exam = {
      id: 'synth-forty-read-1',
      title: 'Synthetic Forty Reading Review',
      glossary,
      reading: {
        passages: [{
          title: 'Synthetic Forty Passage',
          passage: 'A synthetic passage mentioning alpha items in sequence for forty-question tests.',
          questions,
        }],
      },
    }
    const answers = Object.fromEntries(questions.map((q, i) => [q.id, i < 27 ? 'alpha' : 'wrongword']))
    const data = { answers, flags: {}, notes: {}, index: 0 }
    const results = scoreSection(questions, answers)
    const { container, unmount } = render(
      <StudyReview exam={exam} section="reading" results={results} data={data} elapsedSeconds={754} onBack={() => {}} />,
    )
    expect(screen.getByText('正确 27/40')).toBeTruthy()
    expect(screen.getByText('用时 12:34')).toBeTruthy()
    const band = screen.getByText('估分 6.5')
    expect(band.getAttribute('title')).toBe('仅供练习参考，实际换算随试卷而异')
    expect(band.className).toContain('sr-estimated-band')
    expect(container.querySelector('.sr-head-mid')?.textContent).toContain('估分 6.5')
    unmount()

    render(
      <StudyReview exam={exam} section="reading" results={results} data={data} elapsedSeconds={754} embedded />,
    )
    // embedded：不渲染第二条标题/统计行（估分由外层唯一标题行承载），只留工具行。
    expect(screen.queryByText(/估分/)).toBeNull()
    expect(screen.queryByText('正确 27/40')).toBeNull()
    expect(screen.getByRole('toolbar', { name: '复盘工具' })).toBeTruthy()
    cleanup()
  })

  it('renders empty state without crashing when there are no questions', () => {
    render(
      <StudyReview
        exam={{ id: 'synth-empty', title: 'Empty', reading: { passages: [] } }}
        section="reading"
        results={{ correct: 0, total: 0, items: [] }}
        data={{ answers: {} }}
        elapsedSeconds={5}
        onBack={() => {}}
      />,
    )
    expect(screen.getByText('暂无可复盘的题目。')).toBeTruthy()
    expect(screen.getByText('正确 0/0')).toBeTruthy()
  })
})

describe('StudyReview listening', () => {
  it('embeds ReplayTranscript on the left with the selected question and evidence from cueIndex', () => {
    const { container } = renderListening()
    const replay = screen.getByTestId('replay-transcript')
    expect(replay.dataset.part).toBe('1')
    expect(replay.dataset.qid).toBe('l1')
    expect(replay.dataset.cue).toBe('1')
    expect(replay.dataset.evidence).toBe('true')
    expect(replay.dataset.font).toBe('17')
    expect(screen.getByText('正确 1/2')).toBeTruthy()
    expect(screen.getByText('用时 05:12')).toBeTruthy()
    // cueIndex 句作证据并标注自动匹配；cue 译文作参考译文（证据经 StudyText 分词渲染）
    expect(container.querySelector('.sr-evidence-quote')?.textContent)
      .toContain('The tour begins at noon at the harbor desk.')
    expect(screen.getByText('自动匹配，需核对')).toBeTruthy()
    expect(screen.getByText('参观从中午在海港服务台开始。')).toBeTruthy()
    // 原题在右：错选 A 粉红、正确 B 绿色
    expect(screen.getByText('At dawn').closest('li').className).toContain('is-wrong')
    expect(screen.getByText('At noon').closest('li').className).toContain('is-correct')
  })

  it('complete 40-question listening shows 估分 6.5 (26 correct) with tooltip', () => {
    const gapQs = (part) => Array.from({ length: 10 }, (_, i) => {
      const n = (part - 1) * 10 + i + 1
      return { id: `lb${n}`, number: n, type: 'gap', prompt: `Synthetic listening blank ${n}: ______.`, key: 'alpha' }
    })
    const exam = {
      id: 'synth-forty-listen-1',
      title: 'Synthetic Forty Listening Review',
      glossary,
      listening: {
        parts: [1, 2, 3, 4].map((part) => ({
          part,
          transcript: 'Synthetic transcript sentence about alpha items.',
          sentences: [{ text: 'Synthetic transcript sentence about alpha items.', start: 0, end: 2, zh: '合成字幕句。' }],
          questions: gapQs(part),
        })),
      },
    }
    const questions = exam.listening.parts.flatMap((p) => p.questions)
    const answers = Object.fromEntries(questions.map((q, i) => [q.id, i < 26 ? 'alpha' : 'wrongword']))
    render(
      <StudyReview
        exam={exam}
        section="listening"
        results={scoreSection(questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={1800}
        onBack={() => {}}
      />,
    )
    expect(screen.getByText('正确 26/40')).toBeTruthy()
    const band = screen.getByText('估分 6.5')
    expect(band.getAttribute('title')).toBe('仅供练习参考，实际换算随试卷而异')
  })

  it('part switch in bottom row swaps replay part and shows only current part numbers', async () => {
    const user = userEvent.setup()
    renderListening()
    const nav = screen.getByRole('navigation', { name: '题目导航' })
    expect(within(nav).getByRole('button', { name: '第 1 题，回答错误' })).toBeTruthy()
    expect(within(nav).queryByRole('button', { name: /11/ })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Part 2' }))
    const replay = screen.getByTestId('replay-transcript')
    expect(replay.dataset.part).toBe('2')
    expect(replay.dataset.qid).toBe('l2')
    expect(within(nav).getByRole('button', { name: '第 11 题，回答正确' })).toBeTruthy()
    expect(screen.getByText('定位句直接给出数字。')).toBeTruthy()
    expect(screen.getByText('门票五枚硬币')).toBeTruthy()
  })
})

describe('StudyReview linked answer pane + evidence translation rules', () => {
  it('answer pane labels: 原题区 aria, 我的答案 / 参考答案 / 解题依据 / 支撑原句 / 易混点', () => {
    const { container } = renderReading()
    expect(container.querySelector('.sr-question')?.getAttribute('aria-label')).toBe('原题')
    expect(screen.getByText('我的答案')).toBeTruthy()
    expect(screen.getByText('参考答案')).toBeTruthy()
    expect(screen.getByText('解题依据')).toBeTruthy()
    expect(screen.getByText('支撑原句')).toBeTruthy()
    expect(screen.getByText('易混点')).toBeTruthy()
    // 结构化原文定位仍明确标注（与支撑原句标题并存）
    expect(screen.getAllByText('原文定位').length).toBeGreaterThan(0)
  })

  it('quoteZh missing never uses q.translation (stem translation) as evidence zh', () => {
    const q1 = readingExam.reading.passages[0].questions[0]
    const exam = {
      ...readingExam,
      reading: {
        passages: [{
          ...readingExam.reading.passages[0],
          questions: [{ ...q1, quoteZh: '', translation: 'STEMONLYTRANSLATION' }],
        }],
      },
    }
    const answers = { r1: 'A' }
    const { container } = render(
      <StudyReview
        exam={exam}
        section="reading"
        results={scoreSection(exam.reading.passages[0].questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={60}
        onBack={() => {}}
      />,
    )
    expect(screen.queryByText(/STEMONLYTRANSLATION/)).toBeNull()
    expect(container.querySelector('.sr-evidence-zh')).toBeNull()
    // 段落参考译文是独立对齐内容，不受影响
    expect(screen.getByText('海港庇护小船。')).toBeTruthy()
  })

  it('listening: multi-cue evidence zh joins spanned cues, ignoring stem translation', () => {
    const exam = {
      id: 'synth-listen-multi',
      title: 'Synthetic Listening Multi',
      glossary,
      listening: {
        parts: [{
          part: 1,
          transcript: 'Synthetic multi cue transcript.',
          sentences: [
            { text: 'Synthetic welcome line.', start: 0, end: 2, zh: '欢迎句。' },
            { text: 'The path by the lake that', start: 2, end: 5, zh: '湖边小径，' },
            { text: 'lies beyond the pines.', start: 5, end: 8, zh: '在松树之后。' },
          ],
          questions: [{
            id: 'lm1', number: 12, type: 'gap',
            prompt: 'Beyond the lake: ______',
            key: 'pines',
            cueIndex: 1,
            quote: 'lake that lies beyond',
            translation: 'STEMONLY2',
            reasonZh: '连读定位句在松树之后。',
          }],
        }],
      },
    }
    const answers = { lm1: 'pines' }
    const { container } = render(
      <StudyReview
        exam={exam}
        section="listening"
        results={scoreSection(exam.listening.parts[0].questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={30}
        onBack={() => {}}
      />,
    )
    expect(container.querySelector('.sr-evidence-quote')?.textContent).toContain('lake that lies beyond')
    expect(container.querySelector('.sr-evidence-zh')?.textContent).toContain('湖边小径，在松树之后。')
    expect(screen.queryByText(/STEMONLY2/)).toBeNull()
  })

  it('原文 toggle hides the reading original and passes hideOriginal to replay', async () => {
    const user = userEvent.setup()
    const readingView = renderReading()
    const { container } = readingView
    await user.click(screen.getByRole('button', { name: '原文' }))
    expect(container.querySelector('.sr-para-text')?.className).toContain('is-original-hidden')
    await user.click(screen.getByRole('button', { name: '原文' }))
    expect(container.querySelector('.sr-para-text')?.className).not.toContain('is-original-hidden')
    readingView.unmount()

    renderListening()
    expect(screen.getByTestId('replay-transcript').dataset.hideOriginal).toBe('false')
    await user.click(screen.getByRole('button', { name: '原文' }))
    expect(screen.getByTestId('replay-transcript').dataset.hideOriginal).toBe('true')
  })

  it('number strip scrolls the current number into view when the question changes', async () => {
    const user = userEvent.setup()
    const scrollSpy = vi.fn()
    const proto = Element.prototype
    const prevScroll = proto.scrollIntoView
    proto.scrollIntoView = scrollSpy
    try {
      renderReading()
      scrollSpy.mockClear()
      await user.click(screen.getByRole('button', { name: '第 2 题，回答正确' }))
      const calls = scrollSpy.mock.calls.map((c) => c[0] ?? {})
      expect(calls.some((arg) => arg.inline === 'nearest')).toBe(true)
    } finally {
      if (prevScroll) proto.scrollIntoView = prevScroll
      else delete proto.scrollIntoView
    }
  })

  it('analysis master-off leaves a reopen bar that restores the pane', async () => {
    const user = userEvent.setup()
    renderReading()
    await user.click(screen.getByRole('button', { name: '答案解析' }))
    expect(screen.queryByText('定位句主语是海港。')).toBeNull()
    await user.click(screen.getByRole('button', { name: '展开解析' }))
    expect(screen.getByText('定位句主语是海港。')).toBeTruthy()
  })

  it('disjoint stats: one wrong + blanks are not double-counted as wrong', () => {
    const exam = {
      ...readingExam,
      reading: {
        passages: [{
          ...readingExam.reading.passages[0],
          questions: [
            { id: 'd1', number: 1, type: 'gap', prompt: 'Alpha ______.', key: 'alpha' },
            { id: 'd2', number: 2, type: 'gap', prompt: 'Beta ______.', key: 'beta' },
            { id: 'd3', number: 3, type: 'gap', prompt: 'Gamma ______.', key: 'gamma' },
          ],
        }],
      },
    }
    const answers = { d1: 'wrongword' }
    render(
      <StudyReview
        exam={exam}
        section="reading"
        results={scoreSection(exam.reading.passages[0].questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={10}
        onBack={() => {}}
      />,
    )
    expect(screen.getByText('正确 0/3')).toBeTruthy()
    expect(screen.getByText('错 1 · 未答 2')).toBeTruthy()
    // 内部题型码译为中文，不外露 gap
    expect(screen.getByText('填空题')).toBeTruthy()
    expect(screen.queryByText('gap')).toBeNull()
  })

  it('matching group: figure on first question shows on later questions, matrix marks mine/correct', async () => {
    const user = userEvent.setup()
    const fig = 'data:image/png;base64,iVBORw0KGgo='
    const exam = {
      id: 'synth-match-1',
      title: 'Synthetic Matching Review',
      glossary,
      reading: {
        passages: [{
          title: 'Synthetic Map Passage',
          passage: 'The annex sits beside the synthetic stores.\n\nThe kiosk faces the synthetic yard.',
          questions: [
            {
              id: 'm1', number: 8, type: 'matching', answerGroup: 'map1',
              instruction: 'Choose the correct letter for each room.',
              prompt: 'Where is the annex? ______',
              options: ['A. Stores', 'B. Yard', 'C. Kiosk'],
              key: 'A', figureUrl: fig, quote: 'annex sits beside the synthetic stores',
            },
            {
              id: 'm2', number: 9, type: 'matching', answerGroup: 'map1',
              instruction: 'Choose the correct letter for each room.',
              prompt: 'Where is the kiosk? ______',
              options: ['A. Stores', 'B. Yard', 'C. Kiosk'],
              key: 'C', quote: 'kiosk faces the synthetic yard',
            },
          ],
        }],
      },
    }
    const answers = { m1: 'B', m2: 'C' }
    const { container } = render(
      <StudyReview
        exam={exam}
        section="reading"
        results={scoreSection(exam.reading.passages[0].questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={20}
        onBack={() => {}}
      />,
    )
    await user.click(screen.getByRole('button', { name: '第 9 题，回答正确' }))
    const figure = container.querySelector('img.rq-figure')
    expect(figure?.getAttribute('src')).toBe(fig)
    const matrix = container.querySelector('.rq-matrix')
    expect(matrix).toBeTruthy()
    expect(container.querySelector('.rq-matrix-wrap')?.textContent).toContain('本组答案对照')
    // 第 8 题：A 绿（✓ 参考答案）、B 红（✕ 你的选择）；第 9 题：C 是你的且正确。
    const rows = [...matrix.querySelectorAll('tbody tr')]
    expect(rows[0].querySelectorAll('td')[0].className).toContain('is-correct')
    expect(rows[0].querySelectorAll('td')[1].className).toContain('is-wrong')
    expect(rows[1].querySelectorAll('td')[2].className).toContain('is-correct')
    expect(rows[1].querySelectorAll('td')[2].className).toContain('is-mine')
    // 原始题型码不外露
    expect(screen.queryByText('matching')).toBeNull()
  })

  it('embedded mode hides duplicate title/stats header but keeps the single tool row', () => {
    render(
      <StudyReview
        exam={readingExam}
        section="reading"
        results={readingResults()}
        data={{ answers: readingAnswers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={754}
        embedded
        onRetry={() => {}}
      />,
    )
    expect(screen.queryByText('Synthetic Reading Review')).toBeNull()
    expect(screen.queryByText('正确 2/4')).toBeNull()
    expect(screen.queryByText(/估分/)).toBeNull()
    expect(screen.getByRole('toolbar', { name: '复盘工具' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '只看错题' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '重新练习' })).toBeTruthy()
  })
})

describe('StudyReview ReviewQuestions rework', () => {
  it('figure on first sibling only (no answerGroup) still shows on later matching questions', async () => {
    const user = userEvent.setup()
    const fig = 'data:image/png;base64,iVBORw0KGgo='
    const opts = ['A. Alpha', 'B. Beta', 'C. Gamma', 'D. Delta', 'E. Epsilon', 'F. Zeta', 'G. Eta', 'H. Theta']
    const mk = (id, number, prompt, key, extra = {}) => ({
      id, number, type: 'matching', instruction: 'Choose the correct letter.',
      prompt, options: opts, key, ...extra,
    })
    const exam = {
      id: 'synth-figprop-1',
      title: 'Synthetic Figure Propagation',
      glossary,
      reading: {
        passages: [{
          title: 'Synthetic Map Passage',
          passage: 'Synthetic places alpha beta and gamma are marked in order.',
          questions: [
            mk('f11', 11, 'Alpha place ______', 'A', { figureUrl: fig }),
            mk('f12', 12, 'Beta place ______', 'A'),
            mk('f13', 13, 'Gamma place ______', 'C'),
          ],
        }],
      },
    }
    const questions = exam.reading.passages[0].questions
    const answers = { f11: 'B', f12: 'A' }
    const { container } = render(
      <StudyReview
        exam={exam}
        section="reading"
        results={scoreSection(questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={30}
        onBack={() => {}}
      />,
    )
    // A–H 共 8 列矩阵：第 11 题 A 绿对、B 红错
    const matrix = container.querySelector('.rq-matrix')
    expect(matrix).toBeTruthy()
    expect(matrix.querySelectorAll('thead th')).toHaveLength(9)
    const rows = [...matrix.querySelectorAll('tbody tr')]
    expect(rows).toHaveLength(3)
    expect(rows[0].querySelectorAll('td')[0].className).toContain('is-correct')
    expect(rows[0].querySelectorAll('td')[1].className).toContain('is-wrong')
    // 切到最后一题：首题配图必须传播过来
    await user.click(screen.getByRole('button', { name: '第 13 题，未作答' }))
    expect(container.querySelector('img.rq-figure')?.getAttribute('src')).toBe(fig)
    // 点矩阵行按钮切回第 12 题，解析随之切换
    await user.click(screen.getByRole('button', { name: '原题第 12 题，回答正确' }))
    expect(container.querySelector('.sr-answer-row')?.textContent).toContain('A. Alpha')
    expect(container.querySelector('.rq-matrix tr.is-current')?.getAttribute('data-qid')).toBe('f12')
  })

  it('completion group renders in situ read-only slots with inline answers and statuses', async () => {
    const user = userEvent.setup()
    const exam = {
      id: 'synth-completion-1',
      title: 'Synthetic Completion Review',
      glossary,
      reading: {
        passages: [{
          title: 'Synthetic Notes Passage',
          passage: 'The annex beside the synthetic stores faces the yard.',
          questions: [
            {
              id: 'c5', number: 5, type: 'gap', prompt: 'Annex ______ stores.',
              key: 'beside the synthetic', quote: 'beside the synthetic stores',
              reasonZh: '定位句给出 annex 旁的地点。',
            },
            {
              id: 'c6', number: 6, type: 'gap', prompt: 'Yard ______.',
              key: 'yard', quote: 'faces the yard', reasonZh: '定位句给出 yard。',
            },
          ],
          groups: [{
            id: 'cg1', type: 'completion', range: [5, 6],
            instructions: 'Complete the notes with words from the passage.',
            content: [
              { t: 'h', text: 'Synthetic notes' },
              {
                t: 'table', header: 1,
                rows: [
                  ['Place', 'Note'],
                  ['Annex', 'beside the synthetic stores {{5}}'],
                  ['Yard', 'faces the {{6}}'],
                ],
              },
            ],
          }],
        }],
      },
    }
    const questions = exam.reading.passages[0].questions
    const answers = { c5: 'near' }
    const { container } = render(
      <StudyReview
        exam={exam}
        section="reading"
        results={scoreSection(questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={30}
        onBack={() => {}}
      />,
    )
    const top = container.querySelector('.sr-question')
    expect(top.querySelector('.rq-table')).toBeTruthy()
    expect(top.querySelectorAll('input, select, textarea')).toHaveLength(0)
    const slot5 = screen.getByRole('button', { name: /原题第 5 题，回答错误/ })
    expect(slot5.textContent).toContain('near')
    expect(slot5.textContent).toContain('✕')
    const slot6 = screen.getByRole('button', { name: /原题第 6 题，未作答/ })
    expect(slot6.textContent).toContain('○')
    await user.click(slot6)
    expect(screen.getByText('定位句给出 yard。')).toBeTruthy()
    expect(slot6.getAttribute('aria-current')).toBe('true')
  })

  it('analysis order: 解题依据 + 易混点 first below the answer line, then evidence, then notes', () => {
    const { container } = renderReading()
    const body = container.querySelector('.sr-analysis-body')
    const text = body.textContent
    const iAnswer = text.indexOf('参考答案')
    const iExplain = text.indexOf('解题依据')
    const iTrap = text.indexOf('易混点')
    const iEvidence = text.indexOf('支撑原句')
    const iNote = text.indexOf('写笔记')
    expect(iAnswer).toBeGreaterThanOrEqual(0)
    expect(iExplain).toBeGreaterThan(iAnswer)
    expect(iTrap).toBeGreaterThan(iExplain)
    expect(iEvidence).toBeGreaterThan(iTrap)
    expect(iNote).toBeGreaterThan(iEvidence)
    // 解析区不再重复上一题/下一题（翻题只走底部条与下一错题）
    expect(screen.queryByRole('button', { name: '上一题' })).toBeNull()
    expect(screen.queryByRole('button', { name: '下一题' })).toBeNull()
    expect(screen.getByRole('button', { name: '下一错题' })).toBeTruthy()
  })

  it('raw quoteSource code is hidden and [Qn] markers are stripped from evidence', () => {
    const q1 = readingExam.reading.passages[0].questions[0]
    const exam = {
      ...readingExam,
      reading: {
        passages: [{
          ...readingExam.reading.passages[0],
          questions: [{ ...q1, quoteSource: 'passage', quote: '[Q3] shelters small boats' }],
        }],
      },
    }
    const answers = { r1: 'A' }
    const { container } = render(
      <StudyReview
        exam={exam}
        section="reading"
        results={scoreSection(exam.reading.passages[0].questions, answers)}
        data={{ answers, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={60}
        onBack={() => {}}
      />,
    )
    expect(screen.getByText('支撑原句')).toBeTruthy()
    expect(screen.getAllByText('原文定位').length).toBeGreaterThan(0)
    expect(screen.queryByText('passage')).toBeNull()
    const quote = container.querySelector('.sr-evidence-quote')
    expect(quote?.textContent).toContain('shelters small boats')
    expect(quote?.textContent).not.toMatch(/\[Q3\]/)
  })

  it('listening cue-only evidence is labeled related context, not proof', () => {
    renderListening()
    expect(screen.getByText('相关原文')).toBeTruthy()
    expect(screen.getByText('自动匹配，需核对')).toBeTruthy()
    expect(screen.queryByText('支撑原句')).toBeNull()
  })

  it('changing question resets the analysis pane scroll to the top', async () => {
    const user = userEvent.setup()
    const { container } = renderReading()
    const analysis = container.querySelector('.sr-analysis')
    Object.defineProperty(analysis, 'scrollTop', { value: 120, writable: true, configurable: true })
    await user.click(screen.getByRole('button', { name: '第 2 题，回答正确' }))
    expect(analysis.scrollTop).toBe(0)
  })

  it('footer jump scrolls the selected original question into view in the top pane', async () => {
    const user = userEvent.setup()
    const calls = []
    const proto = Element.prototype
    const prevScroll = proto.scrollIntoView
    proto.scrollIntoView = function scrollIntoView(arg) {
      calls.push({ qid: this.getAttribute?.('data-qid'), arg })
    }
    try {
      const { container } = renderReading()
      calls.length = 0
      await user.click(screen.getByRole('button', { name: '第 3 题，回答错误' }))
      expect(calls.some((c) => c.qid === 'r3' && c.arg?.block === 'nearest')).toBe(true)
      expect(container.querySelector('.sr-question [data-qid="r3"]')).toBeTruthy()
    } finally {
      if (prevScroll) proto.scrollIntoView = prevScroll
      else delete proto.scrollIntoView
    }
  })
})

describe('StudyReview brief, provenance, compact toolbar and note jump', () => {
  function renderQuestion({ q, section = 'reading', passage = readingExam.reading.passages[0].passage, answers }) {
    const exam = section === 'listening'
      ? {
        id: 'synth-listen-custom',
        title: 'Synthetic Listen',
        glossary,
        listening: {
          parts: [{
            part: 1,
            transcript: 'Tickets cost five coins.',
            sentences: [{ text: 'Tickets cost five coins.', start: 0, end: 5, zh: '门票五枚硬币。' }],
            questions: [q],
          }],
        },
      }
      : {
        id: 'synth-read-custom',
        title: 'Synthetic Read',
        glossary,
        reading: {
          passages: [{ title: 'Passage One', passage, translations: [], questions: [q] }],
        },
      }
    const ans = answers ?? { [q.id]: q.key }
    return render(
      <StudyReview
        exam={exam}
        section={section}
        results={scoreSection([q], ans)}
        data={{ answers: ans, flags: {}, notes: {}, index: 0 }}
        elapsedSeconds={12}
        onBack={() => {}}
      />,
    )
  }

  it('briefZh shows concise why + distinct trap at top, keeps original reason in native details, no mutation', () => {
    const q = {
      ...readingExam.reading.passages[0].questions[0],
      briefZh: '主语是海港。',
      reasonZh: '原解析：shelters 的主语是 harbor。',
      trapZh: '不要把 shelters 的主语看成 boats。',
    }
    const snapshot = JSON.stringify(q)
    const first = renderQuestion({ q })
    const body = first.container.querySelector('.sr-analysis-body')
    expect(body.querySelector('.sr-explain-text')?.textContent).toBe('主语是海港。')
    expect(body.textContent.indexOf('主语是海港。')).toBeLessThan(body.textContent.indexOf('支撑原句'))
    expect(body.querySelector('.sr-trap')?.textContent).toContain('不要把 shelters 的主语看成 boats。')
    const details = body.querySelector('details.sr-explain-details')
    expect(details).toBeTruthy()
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')?.textContent).toBe('查看完整解析')
    expect(details.querySelector('.sr-explain-full')?.textContent).toBe('原解析：shelters 的主语是 harbor。')
    expect(JSON.stringify(q)).toBe(snapshot)
    first.unmount()
    // 无 briefZh 的旧题仍完整显示原解析与易混点。
    renderQuestion({ q: { ...readingExam.reading.passages[0].questions[0] } })
    expect(document.querySelector('.sr-explain-text')?.textContent).toBe('定位句主语是海港。')
    expect(document.querySelector('details.sr-explain-details')).toBeNull()
    expect(document.querySelector('.sr-trap')?.textContent).toContain('注意 shelters 的主语')
  })

  it('hides redundant 定位（原文定位）quote suffix only when the same quote is already shown', () => {
    const q = {
      ...readingExam.reading.passages[0].questions[0],
      reasonZh: '定位句主语是海港。定位（原文定位）：shelters small boats',
    }
    const first = renderQuestion({ q })
    const text = first.container.querySelector('.sr-explain-text')?.textContent
    expect(text).toBe('定位句主语是海港。')
    expect(text).not.toContain('定位（原文定位）')
    first.unmount()
    renderQuestion({
      q: { ...q, quote: 'not in passage', reasonZh: '定位句主语是海港。定位（原文定位）：shelters small boats' },
    })
    expect(document.querySelector('.sr-explain-text')?.textContent).toContain('定位（原文定位）：shelters small boats')
  })

  it.each(['录音稿定位', '依据录音稿定位', '录音稿题号定位'])(
    'recorded source %s with literal quote is labeled 录音定位 proof, not automatic',
    (quoteSource) => {
      const q = { ...listeningExam.listening.parts[1].questions[0], quoteSource }
      const { container, unmount } = renderQuestion({ q, section: 'listening' })
      expect(screen.getByText('支撑原句')).toBeTruthy()
      expect(container.querySelector('.sr-source-note')?.textContent).toBe('录音定位')
      expect(screen.queryByText('自动匹配，需核对')).toBeNull()
      unmount()
    },
  )

  it('nonliteral recorded or reading sources stay related context; 本地校订 always visible; NOT GIVEN related', () => {
    const qListen = { ...listeningExam.listening.parts[1].questions[0], quote: 'Tickets cost nine coins', quoteSource: '录音稿定位' }
    const r1 = renderQuestion({ q: qListen, section: 'listening' })
    expect(screen.getByText('相关原文')).toBeTruthy()
    expect(screen.queryByText('支撑原句')).toBeNull()
    expect(r1.container.querySelector('.sr-source-note')?.textContent).toBe('相关语境，需核对')
    expect(screen.queryByText('录音定位')).toBeNull()
    r1.unmount()

    const qRead = readingExam.reading.passages[0].questions[0]
    const r2 = renderQuestion({ q: { ...qRead, quoteSource: '官方样题行号定位' } })
    expect(r2.container.querySelector('.sr-source-note')?.textContent).toBe('原文定位')
    expect(screen.getByText('支撑原句')).toBeTruthy()
    r2.unmount()

    const r3 = renderQuestion({ q: { ...qRead, quoteSource: '官方样题行号定位', quote: 'absent wording' } })
    expect(screen.getByText('相关原文')).toBeTruthy()
    expect(r3.container.querySelector('.sr-source-note')?.textContent).toBe('相关语境，需核对')
    r3.unmount()

    const r4 = renderQuestion({ q: { ...qRead, quoteSource: '本地校订', quote: 'local edited phrase absent' } })
    expect(screen.getByText('相关原文')).toBeTruthy()
    expect(r4.container.querySelector('.sr-source-note')?.textContent).toBe('本地校订')
    r4.unmount()

    const notGiven = { ...readingExam.reading.passages[0].questions[2], quote: 'shelters small boats', quoteSource: '原文定位' }
    const r5 = renderQuestion({ q: notGiven, answers: { r3: 'FALSE' } })
    expect(screen.getByText('相关原文')).toBeTruthy()
    expect(screen.queryByText('支撑原句')).toBeNull()
    expect(r5.container.querySelector('.sr-source-note')?.textContent).toBe('相关语境，需核对')
    r5.unmount()
  })

  it('analysis-head 写笔记 button expands collapsed pane, focuses note box on one click, and persists notes', async () => {
    const user = userEvent.setup()
    renderReading()
    await user.click(screen.getByRole('button', { name: '收起解析' }))
    expect(screen.queryByLabelText('第 1 题笔记')).toBeNull()
    await user.click(within(document.querySelector('.sr-analysis-head')).getByRole('button', { name: '写笔记' }))
    const noteBox = screen.getByLabelText('第 1 题笔记')
    expect(document.activeElement).toBe(noteBox)
    await user.type(noteBox, '定位主语')
    expect(globalThis.localStorage.getItem('irl-study-review-notes:v1:synth-read-1')).toContain('定位主语')
    await user.click(screen.getByRole('button', { name: '第 2 题，回答正确' }))
    await user.click(screen.getByRole('button', { name: '第 1 题，回答错误' }))
    expect(screen.getByLabelText('第 1 题笔记').value).toContain('定位主语')
  })

  it('compact toolbar preserves exact toggle hooks, aria-pressed state and keyboard activation', async () => {
    const user = userEvent.setup()
    renderReading()
    const toolbar = screen.getByRole('toolbar', { name: '复盘工具' })
    for (const name of ['只看错题', '原文', '译文', '单词标记', '生词本', '答案解析']) {
      expect(within(toolbar).getByRole('button', { name }).className).toContain('sr-toggle')
    }
    expect(within(toolbar).getByRole('button', { name: '只看错题' }).getAttribute('aria-pressed')).toBe('false')
    const translation = within(toolbar).getByRole('button', { name: '译文' })
    expect(translation.getAttribute('aria-pressed')).toBe('true')
    expect(within(toolbar).getByRole('group', { name: '字号' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '减小字号' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '增大字号' })).toBeTruthy()
    translation.focus()
    await user.keyboard('{Enter}')
    expect(translation.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('StudyReview my annotations', () => {
  const annotationPassage = '\nThe harbor shelters small boats.\n\n  The harbor waits.  \n\nThe harbor shelters small boats.\n'
  const firstHarbor = annotationPassage.indexOf('harbor')
  const secondHarbor = annotationPassage.indexOf('harbor', firstHarbor + 1)
  const lastHarbor = annotationPassage.lastIndexOf('harbor')
  const noteStart = annotationPassage.indexOf('small boats')
  const noteEnd = secondHarbor + 'harbor'.length
  const noteKey = `__sel_0_${noteStart}_${noteEnd}`
  const markEnd = lastHarbor + 'harbor shelters small boats'.length
  const annotationNote = '跨段选择笔记'

  const annotationExam = {
    id: 'synth-ann-1',
    title: 'Synthetic Annotation Review',
    glossary,
    reading: {
      passages: [
        {
          title: 'Passage One',
          passage: annotationPassage,
          translations: [
            { text: 'The harbor shelters small boats.', zh: '海港庇护小船。' },
            { text: 'The harbor waits.', zh: '海港等待着。' },
          ],
          questions: [{
            id: 'a1', number: 1, type: 'tfng',
            prompt: 'The harbor shelters small boats.',
            key: 'TRUE',
            quote: 'shelters small boats',
            reasonZh: '合成定位句。',
          }],
        },
        {
          title: 'Passage Two',
          passage: 'A quiet garden without annotations.',
          translations: [],
          questions: [{
            id: 'a2', number: 2, type: 'tfng',
            prompt: 'The garden is quiet.',
            key: 'TRUE',
            quote: 'quiet garden',
            reasonZh: '合成定位句。',
          }],
        },
      ],
    },
  }

  function renderAnnotations(overrides = {}) {
    const answers = { a1: 'TRUE', a2: 'TRUE' }
    const results = scoreSection(annotationExam.reading.passages.flatMap((p) => p.questions), answers)
    const data = overrides.data ?? {
      answers,
      flags: {},
      marks: { 0: [[lastHarbor, markEnd, 2]], 1: [] },
      notes: { a1: '逐题笔记保留', [noteKey]: annotationNote },
      index: 0,
    }
    return render(
      <StudyReview
        exam={overrides.exam ?? annotationExam}
        section="reading"
        results={results}
        data={data}
        elapsedSeconds={20}
        onBack={() => {}}
      />,
    )
  }

  it('restores repeated-text mark, multi-paragraph selection note, toggle and per-question note', async () => {
    const user = userEvent.setup()
    const { container } = renderAnnotations()
    const paragraphTexts = () => [...container.querySelectorAll('.sr-para-text')].map((el) => el.textContent)
    const expectedTexts = [
      'The harbor shelters small boats.',
      'The harbor waits.',
      'The harbor shelters small boats.',
    ]
    expect(paragraphTexts()).toEqual(expectedTexts)

    const toolbar = screen.getByRole('toolbar', { name: '复盘工具' })
    const toggle = within(toolbar).getByRole('button', { name: '我的标注' })
    expect(toggle.className).toContain('sr-toggle')
    expect(toggle.getAttribute('aria-pressed')).toBe('true')

    // Repeated text: only the selected last occurrence is annotated, in original colour #bfdbfe.
    const marksOf = (index) => [...container.querySelectorAll(
      `.sr-para[data-para-index="${index}"] [data-study-annot="mark"]`,
    )]
    expect(marksOf(0)).toHaveLength(0)
    expect(marksOf(1)).toHaveLength(0)
    const lastMarks = marksOf(2)
    expect(lastMarks.map((el) => el.textContent).join('')).toBe('harbor shelters small boats')
    expect(lastMarks.every((el) => el.style.getPropertyValue('--study-ann-color') === '#bfdbfe')).toBe(true)
    const harborMark = lastMarks.find((el) => el.textContent === 'harbor')
    expect(harborMark.className).not.toContain('is-focus')
    expect(lastMarks.some((el) => el.className.includes('is-focus'))).toBe(true)
    // Answer focus stays gold + independent annotation underline; gloss class stays.
    const focusMarks = [...container.querySelectorAll('.sr-para[data-para-index="2"] mark[data-focus="1"]')]
    expect(focusMarks.map((m) => m.textContent).join('')).toBe('shelters small boats')
    expect(focusMarks.every((m) => m.className.includes('studytext-focus'))).toBe(true)
    const annotatedWord = container.querySelector(
      '.sr-para[data-para-index="2"] [data-study-annot="mark"] [data-study-word="harbor"]',
    )
    expect(annotatedWord?.className).toContain('is-marked')

    // Multi-paragraph selection note highlights both paragraph edges, not the whole span/other paragraph.
    const notesOf = (index) => [...container.querySelectorAll(
      `.sr-para[data-para-index="${index}"] [data-study-annot="note"]`,
    )]
    expect(notesOf(0).map((el) => el.textContent).join('')).toBe('small boats.')
    expect(notesOf(1).map((el) => el.textContent).join('')).toBe('The harbor')
    expect(notesOf(2)).toHaveLength(0)
    expect(notesOf(0)[0].getAttribute('title')).toBe(annotationNote)
    const noteBtn = screen.getByRole('button', { name: '查看标注笔记' })
    await user.click(noteBtn)
    expect(document.querySelector('.studytext-note-pop')?.textContent).toContain(annotationNote)
    await user.click(screen.getByRole('button', { name: '关闭标注笔记' }))
    expect(document.querySelector('.studytext-note-pop')).toBeNull()

    // Per-question note is preserved while toggling annotations; paragraph text never reflows/gains glyphs.
    const noteBox = screen.getByLabelText('第 1 题笔记')
    expect(noteBox.value).toBe('逐题笔记保留')
    await user.type(noteBox, '补充')
    expect(noteBox.value).toBe('逐题笔记保留补充')
    await user.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelectorAll('[data-study-annot]')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: '查看标注笔记' })).toBeNull()
    expect(paragraphTexts()).toEqual(expectedTexts)
    expect(screen.getByLabelText('第 1 题笔记').value).toBe('逐题笔记保留补充')
    expect(container.querySelectorAll('.sr-para[data-para-index="2"] mark[data-focus="1"]').length).toBeGreaterThan(0)
    await user.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(marksOf(2).map((el) => el.textContent).join('')).toBe('harbor shelters small boats')
    expect(paragraphTexts()).toEqual(expectedTexts)
    expect(JSON.parse(localStorage.getItem('irl-study-review-notes:v1:synth-ann-1'))).toMatchObject({
      a1: '逐题笔记保留补充',
      [noteKey]: annotationNote,
    })

    // Toggle only appears where annotations exist for the currently shown passage.
    await user.click(screen.getByRole('button', { name: 'Passage 2' }))
    expect(screen.queryByRole('button', { name: '我的标注' })).toBeNull()
    expect(container.querySelector('[data-study-annot]')).toBeNull()
  })

  it('omits the toggle without annotations and never anchors invalid/stale offsets', () => {
    const plain = renderReading({ data: { answers: readingAnswers, notes: { r2: '已核对定位句' }, index: 0 } })
    expect(screen.queryByRole('button', { name: '我的标注' })).toBeNull()
    plain.unmount()
    const listen = renderListening()
    expect(screen.queryByRole('button', { name: '我的标注' })).toBeNull()
    listen.unmount()

    const exam = {
      id: 'synth-ann-invalid',
      title: 'Synthetic Invalid Annotation Review',
      reading: {
        passages: [{
          title: 'Passage One',
          passage: 'Alpha beta gamma.',
          questions: [{
            id: 'iv1', number: 1, type: 'tfng',
            prompt: 'Alpha beta gamma.', key: 'TRUE', quote: 'Alpha', reasonZh: '合成定位句。',
          }],
        }],
      },
    }
    const { container } = render(
      <StudyReview
        exam={exam}
        section="reading"
        results={scoreSection(exam.reading.passages[0].questions, { iv1: 'TRUE' })}
        data={{
          answers: { iv1: 'TRUE' },
          marks: { 0: [[900, 910, 1]] },
          notes: { __sel_0_100_110: '越界笔记', iv1: '保留逐题笔记' },
          index: 0,
        }}
        elapsedSeconds={5}
        onBack={() => {}}
      />,
    )
    expect(screen.queryByRole('button', { name: '我的标注' })).toBeNull()
    expect(container.querySelector('[data-study-annot]')).toBeNull()
    expect(container.querySelector('.sr-para-text')?.textContent).toBe('Alpha beta gamma.')
    expect(screen.getByLabelText('第 1 题笔记').value).toBe('保留逐题笔记')
  })
})
