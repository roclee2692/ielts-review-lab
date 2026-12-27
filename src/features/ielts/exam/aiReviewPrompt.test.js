import { describe, expect, test } from 'vitest'
import {
  parseReview,
  planImport,
  readingFields,
  reviewPrompt,
  reviewTerms,
  saveReview,
} from '../domain/bulkReview.js'
import {
  LISTENING_CAUSES,
  READING_CAUSES,
  TYPE_LABELS,
} from '../data/causes.js'
import { MISTAKE_KEYS } from '../../../services/storage/MistakesStore.js'
import { createExamSnapshot } from './examRecord.js'
import {
  AI_REVIEW_RULES,
  buildAiReviewPrompt,
  buildImportSchemaReference,
  commitAiReviewImport,
  exportSnapshotJson,
  exportSnapshotMarkdown,
  previewAiReviewImport,
} from './aiReviewPrompt.js'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, String(value)) },
    removeItem(key) { map.delete(key) },
  }
}

describe('buildImportSchemaReference dynamic alignment with bulkReview & causes', () => {
  test('reading schema includes every readingFields item in exact order, every READING_CAUSES item, and TYPE_LABELS', () => {
    const schema = buildImportSchemaReference('reading')

    expect(schema).toContain(readingFields.join(' → '))
    for (const field of readingFields) {
      expect(schema).toContain(`- ${field}：`)
    }
    for (const cause of READING_CAUSES) {
      expect(schema).toContain(cause)
    }
    for (const label of Object.values(TYPE_LABELS)) {
      expect(schema).toContain(label.split(' ')[0])
    }
    expect(schema).toContain('确认失分')
    expect(schema).toContain('明确事实')
    expect(schema).toContain('待归类')
    // Ensure live sync with reviewPrompt('reading')
    expect(reviewPrompt('reading')).toContain('结果状态：')
  })

  test('listening schema includes every LISTENING_CAUSES item and live listening fields', () => {
    const schema = buildImportSchemaReference('listening')
    for (const cause of LISTENING_CAUSES) {
      expect(schema).toContain(cause)
    }
    expect(schema).toContain('# 听力复盘｜')
    expect(schema).toContain('- 篇目：')
    expect(schema).toContain('- 错因：')
    expect(schema).toContain('- 错词：')
  })

  test('writing and full schemas render expected module protocols', () => {
    const writingSchema = buildImportSchemaReference('writing')
    expect(writingSchema).toContain('任务回应')
    expect(writingSchema).toContain('不整篇重写')

    const fullSchema = buildImportSchemaReference('full')
    expect(fullSchema).toContain('# 阅读复盘｜')
    expect(fullSchema).toContain('# 听力复盘｜')
  })
})

describe('buildAiReviewPrompt 14 rules, variants, and null-honesty', () => {
  const richSnapshot = createExamSnapshot({
    attemptId: 'att-full-01',
    examId: 'c19-t1',
    source: 'Cambridge 19 Test 1',
    tier: 'S',
    qualityStatus: 'verified',
    version: '1.0',
    setCode: 'C19T1',
    title: '剑 19 Test 1 全科模考',
    subject: 'full',
    environment: 'native',
    mode: 'strict',
    startedAt: 1_700_000_000_000,
    finishedAt: 1_700_003_600_000,
    durationMs: 3_600_000,
    sectionTimings: [
      { index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_100_000, correct: 1, total: 2 },
      { index: 1, subject: 'listening', label: 'Part 1', elapsedMs: 700_000, correct: 0, total: 1 },
    ],
    items: [
      {
        id: 'r1', number: '1', subject: 'reading', sectionIndex: 0, type: 'tfng',
        prompt: 'The bridge was built before 1900.',
        userAnswer: 'TRUE', acceptedAnswers: ['TRUE'], correct: true, unanswered: false,
        editCount: 1, flagged: false, changedRightToWrong: false, changedWrongToRight: false, answeredInLast5Min: false,
      },
      {
        id: 'r2', number: '2', subject: 'reading', sectionIndex: 0, type: 'tfng',
        prompt: 'Local residents universally opposed the rail project.',
        userAnswer: 'TRUE', acceptedAnswers: ['FALSE'], correct: false, unanswered: false,
        editCount: 2,
        editHistory: [
          { value: 'FALSE', elapsedMs: 400_000, correct: true },
          { value: 'TRUE', elapsedMs: 3_400_000, correct: false },
        ],
        flagged: true, answeredInLast5Min: true, errorTag: 'MISMATCH',
      },
      {
        id: 'l1', number: '1', subject: 'listening', sectionIndex: 1, type: 'gap',
        prompt: 'Visitor parking fee is paid at the ___ desk.',
        userAnswer: 'recepton', acceptedAnswers: ['reception'], correct: false, unanswered: false,
        editCount: 1, flagged: false, changedRightToWrong: false, changedWrongToRight: false, answeredInLast5Min: false,
        errorTag: 'SPELLING',
      },
    ],
    writingTasks: [
      { taskNumber: 1, prompt: 'Summarize the bar chart.', text: 'The chart illustrates energy usage across three sectors.', elapsedMs: 1_150_000 },
    ],
    difficultyMarks: [{ section: 1, question: 2, atElapsedMs: 950_000, note: 'universally 限定没看清' }],
    pauseCount: 0,
    totalPausedMs: 0,
    replays: 1,
    interrupted: false,
    reflection: '阅读第 2 题最后 5 分钟改错，听力第 1 题拼漏字母 i。',
  })

  test('renders all 14 rules, populates all 6 sections with zero leftover placeholders, and respects variants', () => {
    expect(AI_REVIEW_RULES).toHaveLength(14)

    const fullPrompt = buildAiReviewPrompt(richSnapshot, { variant: 'full' })
    for (let i = 1; i <= 14; i += 1) {
      expect(fullPrompt).toContain(`${i}. `)
    }
    expect(fullPrompt).not.toMatch(/\{\{[A-Z_]+\}\}/)
    expect(fullPrompt).toContain('```markdown')
    expect(fullPrompt).toContain('剑 19 Test 1 全科模考')
    expect(fullPrompt).toContain('阅读第 2 题最后 5 分钟改错')
    expect(fullPrompt).toContain('The bridge was built before 1900.')
    expect(fullPrompt).toContain('Local residents universally opposed the rail project.')
    expect(fullPrompt).toContain('recepton')
    expect(fullPrompt).toContain('Summarize the bar chart.')
    expect(fullPrompt).toContain('修改轨迹：FALSE → TRUE')

    const wrongOnlyPrompt = buildAiReviewPrompt(richSnapshot, { variant: 'wrong-only' })
    expect(wrongOnlyPrompt).not.toContain('The bridge was built before 1900.')
    expect(wrongOnlyPrompt).toContain('已省略 1 道正常答对且未标星的题目')
    expect(wrongOnlyPrompt).toContain('Local residents universally opposed the rail project.')

    const compactPrompt = buildAiReviewPrompt(richSnapshot, { variant: 'compact' })
    expect(compactPrompt).toContain('精简 AI 复盘')
    expect(compactPrompt).not.toContain('The bridge was built before 1900.')

    const listeningSubjectPrompt = buildAiReviewPrompt(richSnapshot, { variant: 'subject', subject: 'listening' })
    expect(listeningSubjectPrompt).toContain('# 听力复盘｜')
    expect(listeningSubjectPrompt).toContain('recepton')
    expect(listeningSubjectPrompt).not.toContain('Local residents universally opposed')

    const section0Prompt = buildAiReviewPrompt(richSnapshot, { variant: 'section', subject: 'reading', sectionIndex: 0 })
    expect(section0Prompt).toContain('Passage 1')
    expect(section0Prompt).toContain('Local residents universally opposed')
    expect(section0Prompt).not.toContain('recepton')
  })

  test('renders missing/null companion telemetry explicitly as 未采集（null） without fabricating numbers', () => {
    const companion = createExamSnapshot({
      attemptId: 'comp-prompt-1',
      title: '伴随练习 C18 T3',
      subject: 'reading',
      environment: 'companion',
      mode: 'practice',
      sectionTimings: [{ index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_200_000, correct: 10, total: 13 }],
    })

    const prompt = buildAiReviewPrompt(companion, { variant: 'full' })
    expect(prompt).toContain('未采集（null）')
    expect(prompt).toContain('暂停次数 / 累计暂停时长：未采集（null） / 未采集（null）')
    expect(prompt).toContain('过程是否中断：未采集（null）')
    expect(prompt).toContain('最后 5 分钟失分数：未采集（null）')
    expect(prompt).toContain('改选翻转：由对变错 未采集（null）｜由错变对 未采集（null）')
    expect(prompt).toContain('历史样本不足')
  })
})

describe('end-to-end protocol round-trip: snapshot -> prompt -> simulated AI Markdown -> parseReview -> planImport -> saveReview -> reviewTerms -> dedup', () => {
  test('reading round-trip passes parseReview, extracts reviewTerms, saves once, and deduplicates exact re-import with zero duplicate errors', () => {
    const snapshot = createExamSnapshot({
      attemptId: 'rt-reading-01',
      source: 'Cambridge 19 Test 1',
      tier: 'S',
      qualityStatus: 'verified',
      setCode: 'C19T1',
      title: 'C19 Test 1 Passage 1',
      subject: 'reading',
      environment: 'native',
      mode: 'strict',
      durationMs: 3_600_000,
      sectionTimings: [{ index: 0, subject: 'reading', label: 'Passage 1', elapsedMs: 1_050_000, correct: 11, total: 13 }],
      items: [
        {
          id: 'p1q2', number: '2', subject: 'reading', sectionIndex: 0, type: 'tfng',
          prompt: 'Local residents universally opposed the new rail line.',
          userAnswer: 'TRUE', acceptedAnswers: ['FALSE'], correct: false, unanswered: false,
          editCount: 2, changedRightToWrong: true, changedWrongToRight: false, flagged: true, answeredInLast5Min: true,
        },
        {
          id: 'p1q7', number: '7', subject: 'reading', sectionIndex: 0, type: 'gap',
          prompt: 'Engineers reinforced the ___ before winter.',
          userAnswer: 'foundaton', acceptedAnswers: ['foundation'], correct: false, unanswered: false,
          editCount: 1, changedRightToWrong: false, changedWrongToRight: false, flagged: false, answeredInLast5Min: false,
          errorTag: 'SPELLING',
        },
      ],
      reflection: 'Q2 漏看 universally，Q7 漏写了字母 i。',
    })

    // Step 1: Generate live prompt and verify all 14 rules + live schema fields
    const prompt = buildAiReviewPrompt(snapshot, { variant: 'full' })
    for (let i = 1; i <= 14; i += 1) expect(prompt).toContain(`${i}. `)
    for (const field of readingFields) expect(prompt).toContain(`- ${field}：`)

    // Step 2: Simulated AI Markdown strictly obeying readingFields order & controlled causes
    const q2Values = {
      题目来源: 'C19 Test 1 Passage 1 首做',
      题型: '判断题',
      结果状态: '确认失分',
      依据状态: '明确事实',
      失分数: '1',
      用时: '—',
      问题: '忽略题干极端词 universally，误把部分反对判成全体反对',
      弱点: '判断题范围与程度限定核对不严',
      失分点: '最后 5 分钟无新证据将 FALSE 改为 TRUE',
      我的答案: 'TRUE',
      重做答案: '—',
      正确答案: 'FALSE',
      主错因: '限定条件遗漏',
      次错因: '范围或程度误判',
      题干关键点: 'universally opposed 表示“全体反对”',
      原文关键证据: 'While some residents voiced concerns, local businesses welcomed the rail line.',
      同义替换: 'some residents ↔ 非 universally',
      具体原因: '定位到居民反对句后未核对题干的 universally 限定，且最后 5 分钟改选翻车。',
      我的反思: 'Q2 漏看 universally',
      独立诊断: '属于无新证据二次改选叠加范围词遗漏，不仅是一次性粗心。',
      重复模式: '—',
      关联案例: '—',
      验证状态: '首次发现',
      下次行动: '遇到判断题出现 all/only/universally 时先画圈，改选前必须指认相反原文句。',
    }

    const q7Values = {
      题目来源: 'C19 Test 1 Passage 1 首做',
      题型: '填空题',
      结果状态: '确认失分',
      依据状态: '明确事实',
      失分数: '1',
      用时: '—',
      问题: '答案定位正确但抄写拼漏字母 i',
      弱点: '高频名词拼写检查缺失',
      失分点: '录入答案 foundaton 少写 i',
      我的答案: 'foundaton',
      重做答案: '—',
      正确答案: 'foundation',
      主错因: '拼写或格式',
      次错因: '抄写或录入错误',
      题干关键点: '名词单数，受 reinforced 支配',
      原文关键证据: 'crews reinforced the foundation ahead of frost',
      同义替换: 'before winter ↔ ahead of frost',
      具体原因: '已准确定位原文词但打字遗漏字母 i，交卷前未逐字母核对。',
      我的反思: 'Q7 漏写了字母 i',
      独立诊断: '属于纯粹抄写/拼写检查缺失，可通过 3 秒尾字回扫避免。',
      重复模式: '—',
      关联案例: '—',
      验证状态: '首次发现',
      下次行动: '填空题写完后立即用眼睛逐字母对照原文拼写 2 秒再跳下一题。',
    }

    const renderBlock = (ref, map, extraTerms) => [
      `## ${ref}`,
      ...readingFields.map(field => `- ${field}：${map[field]}`),
      ...extraTerms,
    ].join('\n')

    const simulatedAiMarkdown = [
      '```markdown',
      '# 阅读复盘｜C19 Test 1 Passage 1 2026-12-22',
      renderBlock('Q2', q2Values, ['- 错词：universally｜—｜普遍地、全体地']),
      renderBlock('Q7', q7Values, ['- 错词：foundation｜foundaton｜地基、基础']),
      '```',
    ].join('\n')

    // Step 3: Parse directly with bulkReview.parseReview
    const parsed = parseReview(simulatedAiMarkdown, 'reading')
    expect(parsed.errors).toEqual([])
    expect(parsed.records).toHaveLength(2)
    expect(parsed.records[0].metadata.loss).toBe(1)
    expect(parsed.records[1].metadata.loss).toBe(1)

    // Step 4: Plan import -> Save -> Extract reviewTerms
    const storage = createMemoryStorage()
    const firstPlan = planImport(parsed.records, [])
    expect(firstPlan.fresh).toHaveLength(2)
    expect(firstPlan.duplicates).toEqual([])
    expect(firstPlan.conflicts).toEqual([])

    const saved = saveReview(parsed.records, storage)
    expect(saved).toHaveLength(2)

    const terms = reviewTerms(saved)
    expect(terms).toHaveLength(2)
    expect(terms.find(t => t.id === 'foundation')).toMatchObject({ mistake: 'foundaton', errors: 1, passed: false })
    expect(terms.find(t => t.id === 'universally')).toMatchObject({ mistake: '', errors: 0, passed: null })

    // Step 5: Re-import exact same Markdown MUST produce fresh: [] and duplicates: [2], zero duplicate error counting
    const storedAfterFirst = JSON.parse(storage.getItem(MISTAKE_KEYS.unified)).records
    const secondPlan = planImport(parsed.records, storedAfterFirst)
    expect(secondPlan.fresh).toEqual([])
    expect(secondPlan.duplicates).toHaveLength(2)
    expect(secondPlan.conflicts).toEqual([])
    expect(() => saveReview(parsed.records, storage)).toThrow()

    // Confirm stored record count & term error count did NOT double-count
    const storedAfterSecond = JSON.parse(storage.getItem(MISTAKE_KEYS.unified)).records
    expect(storedAfterSecond).toHaveLength(2)
    expect(reviewTerms(storedAfterSecond).find(t => t.id === 'foundation').errors).toBe(1)
  })

  test('listening round-trip via previewAiReviewImport & commitAiReviewImport with attemptId dedup', () => {
    const storage = createMemoryStorage()
    const simulatedListeningMd = [
      '```markdown',
      '# 听力复盘｜C19 Test 1 Part 1',
      '## Q1',
      '- 篇目：Part 1 Library Tour',
      '- 场次：首做',
      '- 题型：填空题',
      '- 问题：拼写遗漏字母 i',
      '- 弱点：高频服务场所拼写不稳',
      '- 失分点：写成 recepton',
      '- 我的答案：recepton',
      '- 正确答案：reception',
      '- 错因：拼写或格式',
      '- 具体原因：听到了词义但速记时漏写字母 i。',
      '- 我的反思：拼写太急',
      '- 下次行动：听力最后检查时间逐词重读拼写音节。',
      '- 错词：reception｜recepton｜接待处',
      '```',
    ].join('\n')

    const preview1 = previewAiReviewImport(simulatedListeningMd, 'listening', {
      attemptId: 'att-list-99',
      existingRecords: [],
    })
    expect(preview1.errors).toEqual([])
    expect(preview1.fresh).toHaveLength(1)
    expect(preview1.terms).toHaveLength(1)

    const committed = commitAiReviewImport(simulatedListeningMd, 'listening', {
      attemptId: 'att-list-99',
      storage,
    })
    expect(committed.saved).toHaveLength(1)
    expect(committed.saved[0].metadata.attemptId).toBe('att-list-99')

    const existingRecords = JSON.parse(storage.getItem(MISTAKE_KEYS.unified)).records
    const preview2 = previewAiReviewImport(simulatedListeningMd, 'listening', {
      attemptId: 'att-list-99',
      existingRecords,
    })
    expect(preview2.fresh).toEqual([])
    expect(preview2.duplicates).toHaveLength(1)
  })
})

describe('exportSnapshotMarkdown and exportSnapshotJson', () => {
  test('exports readable Markdown with null-honesty and exports sanitized JSON stripping credentials', () => {
    const snap = createExamSnapshot({
      attemptId: 'exp-1',
      title: '导出测试卷',
      subject: 'reading',
      environment: 'companion',
      reflection: '时间紧张',
    })

    const md = exportSnapshotMarkdown(snap)
    expect(md).toContain('# 导出测试卷')
    expect(md).toContain('未采集（null）')
    expect(md).toContain('时间紧张')

    // Inject synthetic nested secret keys to verify defensive stripping
    const rawWithSecrets = {
      ...snap,
      apiKey: 'sk-secret-value',
      ttsApiKey: 'tts-secret-value',
      nested: {
        authorization: 'Bearer abc',
        access_token: 'tok-999',
        safeField: 'keep-me',
      },
    }
    const jsonText = exportSnapshotJson(rawWithSecrets)
    const parsed = JSON.parse(jsonText)
    expect(jsonText).not.toContain('sk-secret-value')
    expect(jsonText).not.toContain('tts-secret-value')
    expect(jsonText).not.toContain('Bearer abc')
    expect(jsonText).not.toContain('tok-999')
    expect(parsed.nested.safeField).toBe('keep-me')
    expect(parsed.attemptId).toBe('exp-1')
  })
})
