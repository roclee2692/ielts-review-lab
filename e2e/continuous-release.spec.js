import { expect, test } from '@playwright/test'
import { C14_T1_SAMPLE_EXAM } from '../src/features/ielts/cambridge/c14t1Sample.js'
import { scoreSection, writingEvidence } from '../src/features/ielts/fullExam/scoring.js'

// Q1 continuous-release · 真实 UI 端到端验收（当前工作树，本地合成样卷，离线静音）。
// 只测 /ielts 首页 CTA → /ielts/exam（FullExamHome + ExamRunner + fullExam 组件）。
// 两处加速均显式标注：
//   1) 听力音频 playbackRate=16 + defaultPlaybackRate=16（真实 AAC 解码、真实 ended 事件链）；
//   2) 听后检查期/超时流转用 Playwright 模拟时钟 fastForward（标注 SIMULATED CLOCK）。
// 不使用 test.skip、不在 reload 时清空 localStorage、不依赖真实剪贴板内容或持久 profile。

const EXAM = C14_T1_SAMPLE_EXAM
const listeningQuestions = EXAM.listening.parts.flatMap((p) => p.questions)
const readingQuestions = EXAM.reading.passages.flatMap((p) => p.questions)
const idByNumber = (questions) => Object.fromEntries(questions.map((q) => [q.number, q.id]))

const LISTENING_ANSWERS = {
  1: 'Aldridge', 3: 'Saturday', 8: 'B',
  11: 'A', 12: 'B', 19: 'B,D',
  21: 'B', 25: 'B,D',
  31: 'four', 32: 'hydrophone',
}
const READING_ANSWERS = {
  1: 'FALSE', 2: 'FALSE', 3: 'TRUE', 7: 'causeway', 8: 'head',
  14: 'D', 19: 'B', 23: 'A,C',
  27: 'NO', 33: 'A', 39: 'ambiguity',
}

const toAnswersById = (byNumber, questions) =>
  Object.fromEntries(Object.entries(byNumber).map(([num, value]) => [idByNumber(questions)[Number(num)], value]))

const EXPECTED_LISTENING = scoreSection(listeningQuestions, toAnswersById(LISTENING_ANSWERS, listeningQuestions))
const EXPECTED_READING = scoreSection(readingQuestions, toAnswersById(READING_ANSWERS, readingQuestions))

const TASK1_ESSAY = [
  'The bar chart illustrates the share of electricity generated from renewable sources in three coastal cities between 2015 and 2025.',
  'Overall, all three cities became greener over the decade, and Harbourton recorded the most dramatic growth, overtaking Cliffbay by the end of the period.',
  'In 2015, Cliffbay was the leader with 34 percent, followed by Harbourton at 22 percent, while Saltmarsh lagged far behind at only 14 percent.',
  'By 2020 the gaps had narrowed: Cliffbay reached 48 percent, Harbourton climbed to 41 percent, and Saltmarsh almost doubled its share to 29 percent.',
  'The most striking change happened after 2020, when Harbourton surged to 68 percent in 2025, becoming the clear leader, whereas Cliffbay grew more slowly and finished at 59 percent.',
  'Saltmarsh also continued its steady rise, ending the decade at 54 percent, nearly four times its starting level.',
  'In summary, renewable electricity expanded in every city, with Harbourton showing the fastest acceleration and Saltmarsh the lowest but still substantial baseline.',
].join(' ')

const TASK2_ESSAY = [
  'Some people believe that cities with limited cultural budgets should prioritise free online digital archives over small neighbourhood libraries, and I completely disagree with this view because physical libraries serve communities in ways that no website can replace.',
  'First, neighbourhood libraries provide an equalising physical space. Children from crowded homes, elderly residents without computers, and job seekers preparing applications all rely on quiet reading rooms, reference desks and free internet terminals that an online archive simply cannot offer.',
  'A digital archive demands a device, a stable connection and digital skills, which are exactly the resources the most vulnerable residents lack, so a purely online investment would widen the very gap it claims to close.',
  'Second, libraries offer human services alongside their collections: librarians help newcomers find reliable information, run story hours for children, and host homework clubs and language exchanges that build durable social trust across generations.',
  'An archive is a warehouse of files; a library is a community institution with trained staff who actively teach, guide and mediate between citizens and knowledge.',
  'Third, small libraries anchor neighbourhood identity, because their meeting rooms host citizen assemblies, tutoring circles and exhibitions, and these gatherings create civic habits that no server rack can replicate.',
  'Admittedly, digital archives are cheaper per user and open around the clock, so municipalities should certainly keep investing in them as a complement to physical branches.',
  'However, replacing buildings with servers would abandon the residents who need public culture the most, and the savings would be tiny compared with the social cost.',
  'In conclusion, rather than choosing between the two, city budgets should protect neighbourhood libraries first and let digital archives extend their reach, because a city that funds only what is cheapest online will discover too late that its most dependent readers have nowhere left to go.',
].join(' ')

const writingTaskIds = [EXAM.writing.task1.id, EXAM.writing.task2.id]
const EXPECTED_WRITING = writingEvidence(EXAM.writing, {
  [writingTaskIds[0]]: TASK1_ESSAY,
  [writingTaskIds[1]]: TASK2_ESSAY,
})

const parseClockSeconds = (text) => {
  const parts = String(text).trim().split(':').map(Number)
  if (parts.some(Number.isNaN)) return null
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

// 只放行本地回环，其余请求全部断掉（离线隔离，无任何外呼）。
async function isolate(page) {
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(url)) return route.continue()
    return route.abort()
  })
}

// 首次加载时打标记并按需种子化主题；同 context 内后续 reload 绝不清空（会话快照必须存活）。
async function bootstrapStorage(page, seed = {}) {
  await page.addInitScript((seedData) => {
    if (!localStorage.getItem('cr-bootstrapped')) {
      localStorage.setItem('cr-bootstrapped', '1')
      for (const [key, value] of Object.entries(seedData || {})) localStorage.setItem(key, value)
    }
  }, seed)
}

// 真实入口：/ielts 首页 CTA「完整模考」→ /ielts/exam 整卷模考首页。
async function enterViaHomeCta(page) {
  await page.goto('/ielts')
  const cta = page.locator('a.day-exam-cta')
  await expect(cta).toBeVisible()
  await cta.click()
  await expect(page).toHaveURL(/\/ielts\/exam/)
  await expect(page.getByTestId('fex-home')).toBeVisible()
}

async function openHome(page) {
  await page.goto('/ielts/exam')
  await expect(page.getByTestId('fex-home')).toBeVisible()
}

// 预检：真实 8 秒试音（playing 事件后确认可用）→ 开始考试。
async function runDeviceCheck(page) {
  await expect
    .poll(() => page.locator('.cxl-device audio').evaluate((el) => el.duration), {
      message: '试音片段应为真实 8 秒 AAC',
      timeout: 20_000,
    })
    .toBeGreaterThan(7)
  expect(await page.locator('.cxl-device audio').evaluate((el) => el.duration)).toBeLessThan(9.5)
  await page.getByRole('button', { name: 'Play sound check' }).click()
  const confirm = page.getByRole('button', { name: 'I hear it — confirm' })
  await expect(confirm).toBeEnabled({ timeout: 20_000 })
  await confirm.click()
}

async function startQuickExam(page) {
  await page.getByTestId('fex-start-quick').click()
  await expect(page.getByRole('heading', { name: '机考模考' })).toBeVisible()
  await runDeviceCheck(page)
  const start = page.getByRole('button', { name: '开始考试' })
  await expect(start).toBeEnabled()
  await start.click()
  await expect(page.locator('.exam-runner[data-stage="listening"]')).toBeVisible()
}

async function startFullExam(page) {
  await page.getByTestId('fex-start-full').click()
  await expect(page.getByRole('heading', { name: '机考模考' })).toBeVisible()
  await runDeviceCheck(page)
  const start = page.getByRole('button', { name: '开始考试' })
  await expect(start).toBeEnabled()
  await start.click()
  await expect(page.locator('.exam-runner[data-stage="listening"]')).toBeVisible()
}

async function waitAudioFinished(page) {
  // ACCELERATED MEDIA ×16：defaultPlaybackRate 一并设置，跨 Part 换 src 后仍保持 16 倍
  //（媒体 load 算法会把 playbackRate 重置回 defaultPlaybackRate）。个别换 Part 边界浏览器
  // 可能重新夹紧速率，轮询期间发现偏离就重新设定，保证 4 段音频全程 16 倍真实解码。
  await expect
    .poll(async () => {
      const rate = await mainAudio(page).evaluate((el) => {
        if (el.playbackRate !== 16) {
          el.playbackRate = 16
          el.defaultPlaybackRate = 16
        }
        return el.playbackRate
      })
      expect(rate).toBe(16)
      return page.getByText('Audio finished — answer review time.').isVisible()
    }, { message: '4 段音频应以 16x 播完进入检查期', timeout: 120_000 })
    .toBe(true)
}

const mainAudio = (page) => page.locator('audio[aria-label="Listening playback"]')
const audioTime = (page) => mainAudio(page).evaluate((el) => el.currentTime)
const stageRoot = (page, stage) => page.locator(`.exam-runner[data-stage="${stage}"]`)
const timer = (page) => page.locator('.exam-timer')

async function accelerateAudio(page) {
  await expect(page.getByText('Playing Part 1')).toBeVisible({ timeout: 20_000 })
  await expect
    .poll(() => audioTime(page), { message: '真实音频解码后 currentTime 应前进', timeout: 20_000 })
    .toBeGreaterThan(0.3)
  // ACCELERATED MEDIA ×16：defaultPlaybackRate 一并设置，跨 Part 换 src 后仍保持 16 倍
  //（媒体 load 算法会把 playbackRate 重置回 defaultPlaybackRate）。
  await mainAudio(page).evaluate((el) => { el.playbackRate = 16; el.defaultPlaybackRate = 16 })
  expect(await mainAudio(page).evaluate((el) => el.playbackRate)).toBe(16)
}

async function finishStage(page, label) {
  const btn = page.getByRole('button', { name: new RegExp(`^结束${label}`) })
  await expect(btn).toBeEnabled()
  await btn.click()
  await page.getByRole('button', { name: `确认结束${label}？` }).click()
}

// —— 听力控件 ——
const lGap = (page, n) => page.getByLabel(`Answer for question ${n}`, { exact: true })
const lRadio = (page, n, letter) =>
  page.getByRole('radiogroup', { name: `Question ${n}` }).getByRole('radio', { name: new RegExp(`^${letter}\\b`) })
const lCheckbox = (page, n, letter) =>
  page.getByLabel(`Question ${n}`).getByRole('checkbox', { name: new RegExp(`^${letter}\\b`) })
const lFlag = (page, n) => page.getByRole('button', { name: `Flag question ${n}`, exact: true })
const lPartNav = (page, n) => page.getByRole('button', { name: new RegExp(`^Part ${n}\\b`) })

// —— 阅读控件 ——
const rAnswer = (page, n) => page.getByLabel(`Answer ${n}`, { exact: true })
const rRadio = (page, n, label, { exact = false } = {}) =>
  page.locator(`[aria-label="Answer ${n}"]`).getByRole('radio', { name: label, exact })
const rCheckbox = (page, n, letter) =>
  page.locator(`[aria-label="Answer ${n}"]`).getByRole('checkbox', { name: new RegExp(`^${letter}\\b`) })
const rFlag = (page, n) => page.getByRole('button', { name: `Flag question ${n}`, exact: true })
const rNote = (page, n) => page.getByLabel(`Note for question ${n}`, { exact: true })
const rPassageNav = (page, n) => page.getByRole('button', { name: new RegExp(`^Passage ${n} · `) })

// —— 写作控件 ——
const writingNav = (page, taskNumber) => page.getByRole('button', { name: new RegExp(`^Task ${taskNumber} · `) })
const writingBox = (page, taskNumber) => page.getByLabel(`Writing Task ${taskNumber} 作文输入区`)
const wordCount = (page) => page.getByTestId('writing-word-count')

const resultsRoot = (page) => page.locator('.exam-results')
const scorecard = (page, label) => page.locator('.exam-scorecard').filter({ hasText: label })

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, `横向溢出 ${overflow}px`).toBeLessThanOrEqual(0)
}

test.describe('continuous-release · 整卷模考真实流程', () => {
  test('快速卷全流程：首页 CTA → 7m49 快速卷 → 8s 试音 → 严格听力 16x → 假时钟复核 121s → 三篇阅读 → 写作 → 一次交卷判分', async ({ page, context }) => {
    await isolate(page)
    await bootstrapStorage(page)
    // SIMULATED CLOCK：shouldAdvanceTime 让页面时间照常流动；音频播放仍是真实时钟。
    await page.clock.install({ time: new Date('2026-01-05T09:00:00'), shouldAdvanceTime: true })

    await enterViaHomeCta(page)

    // 紧凑版式（1.0.2）：旧 fex-card-quick 卡片与「7 分 49 秒」时长文案已移除
    //（产品单测断言 fex-card-quick 不存在），快速入口改为试卷行内「快速体验」按钮；
    // 入口等价性由标题 + 按钮可见可点 + 免责声明核对，下游仍走同一快速卷全流程。
    await expect(page.getByRole('heading', { name: '选择试卷' })).toBeVisible()
    await expect(page.getByRole('heading', { name: /完整模考/ })).toBeVisible()
    await expect(page.getByTestId('fex-start-quick')).toBeVisible()
    await expect(page.getByTestId('fex-start-quick')).toBeEnabled()
    await expect(page.getByRole('button', { name: '快速体验' })).toBeVisible()
    await page.getByTestId('fex-disclaimer').waitFor({ state: 'visible' })
    await expect(page.getByTestId('fex-disclaimer')).toContainText('原创合成')

    await startQuickExam(page)

    // 严格模式（无暂停、无拖动进度条），且音频未播完不能提前结束听力。
    await expect(page.getByRole('button', { name: '暂停' })).toHaveCount(0)
    await expect(page.locator('.cxl-seek')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^结束听力/ })).toBeDisabled()
    await expect(timer(page)).toHaveText('听力 · 由音频控制')
    await expect(page.locator('.exam-stagetab[data-current="true"]')).toHaveText(/听力/)

    await accelerateAudio(page)

    // Part 1：键盘输入填空 + 单选 + 标记。
    await lGap(page, 1).pressSequentially('Aldridge')
    await expect(lGap(page, 1)).toHaveValue('Aldridge')
    await lGap(page, 3).pressSequentially('Saturday')
    await lRadio(page, 8, 'B').check()
    await lFlag(page, 1).click()
    await expect(lFlag(page, 1)).toHaveAttribute('aria-pressed', 'true')

    // Part 2（真实 ended 事件链换 Part，播放中可浏览任意 Part 作答）。
    await lPartNav(page, 2).click()
    await lRadio(page, 11, 'A', { exact: true }).check()
    await expect(page.getByText('Playing Part 2')).toBeVisible({ timeout: 60_000 })
    await lRadio(page, 12, 'B', { exact: true }).check()
    await lCheckbox(page, 19, 'B').check()
    await lCheckbox(page, 19, 'D').check()

    // Part 3 + Part 4。
    await lPartNav(page, 3).click()
    await lRadio(page, 21, 'B', { exact: true }).check()
    await lCheckbox(page, 25, 'B').check()
    await lCheckbox(page, 25, 'D').check()
    await lPartNav(page, 4).click()
    await lGap(page, 31).pressSequentially('four')
    await lGap(page, 32).pressSequentially('hydrophone')

    // 4 段真实音频播完（469s ÷ 16 ≈ 29s 真实时间）→ 检查期。
    await waitAudioFinished(page)

    // SIMULATED CLOCK：检查期 120s，快进 121s 触发自动流转。
    await expect(page.locator('.cxl-review')).toContainText('remaining')
    await page.clock.fastForward('00:02:01')
    await expect(stageRoot(page, 'reading')).toBeVisible({ timeout: 20_000 })

    // ---- 阅读：Passage 1（判断 + 填空 + 标记 + 笔记 + 高亮）----
    const readingClockBefore = parseClockSeconds((await timer(page).textContent()) ?? '')
    expect(readingClockBefore, '阅读阶段应显示倒计时').not.toBeNull()
    await expect(page.locator('.rx-label')).toHaveText(/Passage 1 of 3/)
    await rRadio(page, 1, 'FALSE', { exact: true }).check()
    await rRadio(page, 2, 'FALSE', { exact: true }).check()
    await rRadio(page, 3, 'TRUE', { exact: true }).check()
    await rAnswer(page, 7).pressSequentially('causeway')
    await rAnswer(page, 8).pressSequentially('head')
    await rFlag(page, 3).click()
    await expect(rFlag(page, 3)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.rx-status')).toContainText('Flagged 1')
    await page.locator('#rxq-c14s-r3 details summary').click()
    await rNote(page, 3).fill('contrast: tidal mills survive drought')
    await expect(rNote(page, 3)).toHaveValue('contrast: tidal mills survive drought')

    // 跨段高亮：三击选中第一段文字 → 选色工具条 → 高亮持久化。
    await page.locator('.rx-prose').click({ clickCount: 3 })
    await expect(page.getByRole('toolbar', { name: 'Highlight colour' })).toBeVisible()
    await page.getByRole('button', { name: 'Highlight colour 2' }).click()
    await expect(page.locator('.rx-mark')).toHaveCount(1)

    // Passage 2（匹配下拉 + 单选 + 多选）。
    await rPassageNav(page, 2).click()
    await expect(page.locator('.rx-label')).toHaveText(/Passage 2 of 3/)
    await rRadio(page, 14, 'D', { exact: true }).check()
    await rRadio(page, 19, /^B\b/).check()
    await rCheckbox(page, 23, 'A').check()
    await rCheckbox(page, 23, 'C').check()

    // Passage 3（判断 + 匹配下拉 + 填空）。
    await rPassageNav(page, 3).click()
    await expect(page.locator('.rx-label')).toHaveText(/Passage 3 of 3/)
    await rRadio(page, 27, 'NO', { exact: true }).check()
    await rRadio(page, 33, /^A\b/).check()
    await rAnswer(page, 39).pressSequentially('ambiguity')

    // 刷新恢复：答案、标记、笔记、高亮与剩余时间全部存活（壁钟级漂移 ≤3s）。
    const clockBeforeReload = parseClockSeconds((await timer(page).textContent()) ?? '')
    await page.reload()
    await expect(stageRoot(page, 'reading')).toBeVisible()
    await expect(page.locator('.rx-label')).toHaveText(/Passage 3 of 3/)
    await rPassageNav(page, 1).click()
    await expect(rAnswer(page, 7)).toHaveValue('causeway')
    await expect(rRadio(page, 1, 'FALSE', { exact: true })).toBeChecked()
    await expect(rFlag(page, 3)).toHaveAttribute('aria-pressed', 'true')
    await expect(rNote(page, 3)).toHaveValue('contrast: tidal mills survive drought')
    await expect(page.locator('.rx-mark')).toHaveCount(1)
    const clockAfterReload = parseClockSeconds((await timer(page).textContent()) ?? '')
    expect(Math.abs(clockBeforeReload - clockAfterReload), '刷新后剩余时间不应跳变').toBeLessThanOrEqual(3)

    await finishStage(page, '阅读')
    await expect(stageRoot(page, 'writing')).toBeVisible()

    // ---- 写作：长文逐键输入（6ms 步进抗共享计时头重渲染丢字符），任务切换互不串稿 ----
    const box1 = writingBox(page, 1)
    await box1.click()
    await box1.pressSequentially(TASK1_ESSAY, { delay: 6, timeout: 90_000 })
    await expect(wordCount(page)).toHaveAttribute('data-met', 'true')
    const words1 = Number((await wordCount(page).textContent()).match(/(\d+) \/ 150/)?.[1])
    expect(words1).toBeGreaterThanOrEqual(150)

    await writingNav(page, 2).click()
    const box2 = writingBox(page, 2)
    await box2.click()
    await box2.pressSequentially(TASK2_ESSAY, { delay: 6, timeout: 90_000 })
    await expect(wordCount(page)).toHaveAttribute('data-met', 'true')
    const words2 = Number((await wordCount(page).textContent()).match(/(\d+) \/ 250/)?.[1])
    expect(words2).toBeGreaterThanOrEqual(250)

    // 任务切换后草稿内容逐字保留。
    await writingNav(page, 1).click()
    await expect(writingBox(page, 1)).toHaveValue(TASK1_ESSAY)
    await writingNav(page, 2).click()
    await expect(writingBox(page, 2)).toHaveValue(TASK2_ESSAY)

    // 写作中途刷新：恢复到写作阶段且第二篇草稿完整。
    await page.reload()
    await expect(stageRoot(page, 'writing')).toBeVisible()
    await expect(writingBox(page, 2)).toHaveValue(TASK2_ESSAY)

    await finishStage(page, '写作')

    // ---- 成绩：一次交卷判分，与本地 scoreSection/writingEvidence 预期逐字一致 ----
    await expect(resultsRoot(page)).toBeVisible()
    await expect(page.getByRole('heading', { name: '模考成绩' })).toBeVisible()
    const expectedListeningText = `${EXPECTED_LISTENING.correct}/${EXPECTED_LISTENING.total}`
    const expectedReadingText = `${EXPECTED_READING.correct}/${EXPECTED_READING.total}`
    // 紧凑成绩卡（1.0.2）：卡面文案变为「听力x/40估分 …用时 …逐题精读」，整卡精确文本断言
    // 改为包含分数子串（同一分数值、同 denom，仍由本地 scoreSection/writingEvidence 预期把关）。
    await expect(scorecard(page, '听力')).toContainText(`听力${expectedListeningText}`)
    await expect(scorecard(page, '阅读')).toContainText(`阅读${expectedReadingText}`)
    for (const evidence of EXPECTED_WRITING) {
      await expect(scorecard(page, `写作 Task ${evidence.taskNumber}`))
        .toContainText(`写作 Task ${evidence.taskNumber}${evidence.words}/${evidence.minWords} 词`)
      await expect(scorecard(page, `写作 Task ${evidence.taskNumber}`).locator('[data-met="true"]')).toBeVisible()
    }
    expect(await resultsRoot(page).count()).toBe(1)
    await expect(page.locator('.exam-review-table tbody tr[data-correct="true"]').first()).toBeVisible()

    // 提示词逻辑：剪贴板权限已授予（headless 测试上下文，非用户真实剪贴板），复制按钮成功翻转。
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:5321' })
    const copyBtn = page.getByRole('button', { name: '复制 AI 复盘提示词' })
    await copyBtn.click()
    await expect(page.getByRole('button', { name: '已复制 AI 复盘提示词' })).toBeVisible()
    await expect(page.locator('.exam-prompt-fallback')).toHaveCount(0)

    // 结果刷新保留。
    const listeningScoreText = await scorecard(page, '听力').textContent()
    const readingScoreText = await scorecard(page, '阅读').textContent()
    await page.reload()
    await expect(resultsRoot(page)).toBeVisible()
    await expect(scorecard(page, '听力')).toHaveText(listeningScoreText ?? '')
    await expect(scorecard(page, '阅读')).toHaveText(readingScoreText ?? '')
  })

  test('完整长卷冒烟：完整入口真实可用，first part 长音频静音真实解码播放', async ({ page }) => {
    await isolate(page)
    await bootstrapStorage(page, { 'lab-appearance': 'dark' })
    await openHome(page)

    // 紧凑版式（1.0.2）：旧 fex-card-full 卡片与「完整学术卷 / 约 2 小时 30 分」文案已移除
    //（产品单测断言 fex-card-full 不存在），完整入口为试卷行内「整套开考」按钮
    //（fex-start-full 为别名 span，包 fex-start-long 本体）；入口等价性由标题 + 按钮核对，
    // 下游仍走完整卷（长音频源由下方 full/part1.m4a 断言把关）。
    await expect(page.getByRole('heading', { name: '选择试卷' })).toBeVisible()
    await expect(page.getByRole('heading', { name: /完整模考/ })).toBeVisible()
    await expect(page.getByTestId('fex-start-full')).toBeVisible()
    await expect(page.getByTestId('fex-start-full')).toBeEnabled()
    await expect(page.getByRole('button', { name: '整套开考' })).toBeVisible()
    await expect(page.getByTestId('fex-disclaimer')).toContainText('原创合成')

    // 暗色主题 + 桌面宽度无横向溢出（完整入口基本版式检查）。
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
    await expectNoHorizontalOverflow(page)

    await startFullExam(page)
    await expect(page.getByText('Playing Part 1')).toBeVisible({ timeout: 20_000 })

    // 长样板卷必须用自带长清单 full/part1.m4a（绝不混用短清单），静音下真实解码。
    const src = await mainAudio(page).evaluate((el) => el.currentSrc)
    expect(src).toMatch(/ielts-exam\/full\/part1\.m4a$/)
    await expect
      .poll(() => audioTime(page), { message: '长版 Part 1 currentTime 应真实前进', timeout: 20_000 })
      .toBeGreaterThan(0.3)
  })

  test('两标签页锁：第二个窗口只读等待，原窗口关闭后可接管', async ({ page }) => {
    await isolate(page)
    await bootstrapStorage(page)
    await openHome(page)
    await startQuickExam(page)
    await expect(page.getByText('Playing Part 1')).toBeVisible({ timeout: 20_000 })

    // 第二个标签页打开同一份卷：检测到运行中的快照 → 直接进入会话 → 被锁挡成只读等待。
    const pageB = await page.context().newPage()
    await isolate(pageB)
    await pageB.goto('/ielts/exam')
    const veil = pageB.getByRole('alertdialog', { name: '试卷在其他窗口打开' })
    await expect(veil).toBeVisible()
    await expect(veil).toContainText('该试卷正在另一个窗口中进行')
    await expect(veil.getByRole('button', { name: '接管考试' })).toBeVisible()

    // 原窗口关闭 → Web Lock 释放 → 接管成功进入作答。
    await page.close()
    await veil.getByRole('button', { name: '接管考试' }).click()
    await expect(stageRoot(pageB, 'listening')).toBeVisible()
    await expect(pageB.getByRole('alertdialog', { name: '试卷在其他窗口打开' })).toHaveCount(0)
    await pageB.close()
  })

  test('交卷归档失败可见可重试：storage 注入失败 → 错误横幅 → 解除后重试归档成功', async ({ page }) => {
    await isolate(page)
    await bootstrapStorage(page)
    // 不改产品源码：注入 Storage.setItem，对归档键抛 QuotaExceededError（快照键不受影响）。
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      globalThis.__crOrigSetItem = original
      Storage.prototype.setItem = function patched(key, value) {
        if (key === 'irl-exam-history-v1') {
          throw new DOMException('QuotaExceededError', 'QuotaExceededError')
        }
        return original.call(this, key, value)
      }
    })
    await openHome(page)

    // 练习模式快速到达写作（练习模式允许提前结束听力）。
    await page.getByTestId('fex-start-quick').click()
    await expect(page.getByRole('heading', { name: '机考模考' })).toBeVisible()
    await page.getByRole('radio', { name: /练习模式/ }).check()
    await runDeviceCheck(page)
    await page.getByRole('button', { name: '开始考试' }).click()
    await expect(stageRoot(page, 'listening')).toBeVisible()
    await finishStage(page, '听力')
    await finishStage(page, '阅读')

    // 写作输入少量内容后交卷。
    const box1 = writingBox(page, 1)
    await box1.click()
    await box1.pressSequentially('The chart shows renewable electricity in three cities, rising steadily across the decade shown.', { delay: 4 })
    await writingNav(page, 2).click()
    const box2 = writingBox(page, 2)
    await box2.click()
    await box2.pressSequentially('Libraries and digital archives serve different needs, and both deserve public funding.', { delay: 4 })
    await finishStage(page, '写作')

    // 归档失败必须可见、可重试，且成绩本身正常展示。
    await expect(resultsRoot(page)).toBeVisible()
    const archiveAlert = page.locator('.exam-saveerror[role="alert"]')
    await expect(archiveAlert).toContainText('历史成绩保存失败')
    await expect(archiveAlert.getByRole('button', { name: '重试归档' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('irl-exam-history-v1'))).toBeNull()

    // 解除存储故障后重试归档：错误消失，历史落盘。
    await page.evaluate(() => {
      Storage.prototype.setItem = globalThis.__crOrigSetItem
    })
    await archiveAlert.getByRole('button', { name: '重试归档' }).click()
    await expect(page.locator('.exam-saveerror[role="alert"]')).toHaveCount(0)
    const history = await page.evaluate(() => JSON.parse(localStorage.getItem('irl-exam-history-v1') ?? '[]'))
    expect(Array.isArray(history)).toBe(true)
    expect(history.length).toBeGreaterThanOrEqual(1)
    expect(history[0].examId).toBe(EXAM.id)
  })

  test('超时恢复：离开路由后墙钟越过阅读/写作期限，返回时已按旧期限链式自动交卷（SIMULATED CLOCK）', async ({ page }) => {
    await isolate(page)
    await bootstrapStorage(page)
    await page.clock.install({ time: new Date('2026-01-05T09:00:00'), shouldAdvanceTime: true })
    await openHome(page)

    await startQuickExam(page)
    await accelerateAudio(page)
    await waitAudioFinished(page)
    await page.clock.fastForward('00:02:01')
    await expect(stageRoot(page, 'reading')).toBeVisible({ timeout: 20_000 })

    // 离开考试路由（快照持久化），再快进 2 小时 5 分：越过阅读期限与其后顺延 60 分钟的写作期限。
    await page.goto('/ielts')
    await expect(page.locator('a.day-exam-cta')).toBeVisible()
    await page.clock.fastForward('02:05:00')

    // 返回 /ielts/exam：挂载恢复快照 → 按真实旧期限结算 → 链式自动交卷出成绩。
    await page.goto('/ielts/exam')
    await expect(resultsRoot(page)).toBeVisible({ timeout: 20_000 })
    // 2h05m 越过阅读期限与其后顺延 60 分钟的写作期限 → 三段全部按旧期限标记为到时自动交卷。
    await expect(page.locator('.exam-results-sub')).toContainText('听力、阅读、写作到时自动交卷')
    // 紧凑成绩卡含「估分/用时/逐题精读」后缀，精确文本改为包含分数（见快速卷同一适配）。
    await expect(scorecard(page, '阅读')).toContainText('阅读0/40')
    await expect(scorecard(page, '听力')).toContainText('听力0/40')
  })

  test('375px 窄屏：整卷首页与考试会话暗/亮主题均无横向溢出', async ({ page }) => {
    await isolate(page)
    await bootstrapStorage(page, { 'lab-appearance': 'dark' })
    await page.setViewportSize({ width: 375, height: 667 })
    await openHome(page)
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
    await expectNoHorizontalOverflow(page)

    // 亮色（不清空存储，仅覆写主题键后刷新）。
    await page.evaluate(() => localStorage.setItem('lab-appearance', 'light'))
    await page.reload()
    await expect(page.getByTestId('fex-home')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
    await expectNoHorizontalOverflow(page)

    // 窄屏真实进入考试会话（试音 → 开始 → 听力舞台）。
    await startQuickExam(page)
    await expect(page.getByText('Playing Part 1')).toBeVisible({ timeout: 20_000 })
    await expectNoHorizontalOverflow(page)
  })
})
