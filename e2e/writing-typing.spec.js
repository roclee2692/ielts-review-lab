import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { C14_T1_SAMPLE_EXAM } from '../src/features/ielts/cambridge/c14t1Sample.js'
import { advance, startExam } from '../src/features/ielts/fullExam/conductor.js'

// ZType · 写作打字可靠性验收（delay 6ms / 0ms / 粘贴 / 切任务 / 刷新恢复）。
// 服务的是本次运行现场构建、vite preview 提供的最新产物（端口 5428），
// 并在测试内核对「页面实际加载的 bundle == 构建清单里的 bundle」。
// 直接种子化整卷 conductor 状态（startExam + 两次 advance）落在写作阶段；
// 只在全新上下文（快照键不存在）时种子化，刷新恢复走真实快照，绝不 clear。
const EXAM = C14_T1_SAMPLE_EXAM
const SNAPSHOT_KEY = 'irl-exam-session-v2'
// scratch 目录由 writing-typing.config.js 解析并通过 WT_JOB_DIR 共享给本 spec
//（config 是唯一事实源）。env 缺失（绕过 config 直接跑 spec）时退回 tmp 下的
// 固定名并让 manifest 校验显式报错，绝不指向任何历史 /private 任务目录。
const JOB = process.env.WT_JOB_DIR || path.join(os.tmpdir(), 'ielts-writing-typing-scratch')

const TASK1_ESSAY = [
  'The bar chart illustrates the share of electricity generated from renewable sources in three coastal cities between 2015 and 2025.',
  'Overall, all three cities became greener over the decade, and Harbourton recorded the most dramatic growth, overtaking Cliffbay by the end of the period.',
  'In 2015, Cliffbay was the leader with 34 percent, followed by Harbourton at 22 percent, while Saltmarsh lagged far behind at only 14 percent.',
  'By 2020 the gaps had narrowed: Cliffbay reached 48 percent, Harbourton climbed to 41 percent, and Saltmarsh almost doubled its share to 29 percent.',
  'The most striking change happened after 2020, when Harbourton surged to 68 percent in 2025, becoming the clear leader, whereas Cliffbay grew more slowly and finished at 59 percent.',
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

const PASTE_ESSAY = 'Pasted sentence one arrives verbatim. Pasted sentence two must survive every keystroke guarantee unharmed.'

const writingNav = (page, taskNumber) => page.getByRole('button', { name: new RegExp(`^Task ${taskNumber} · `) })
const writingBox = (page, taskNumber) => page.getByLabel(`Writing Task ${taskNumber} 作文输入区`)
const wordCount = (page) => page.getByTestId('writing-word-count')

function writingStageState() {
  // 与线上完全一致的传导链：startExam → advance(听力) → advance(阅读) → 写作阶段
  let state = startExam({ exam: EXAM, strict: false })
  state = advance(state, { fromStage: 'listening', exam: EXAM })
  state = advance(state, { fromStage: 'reading', exam: EXAM })
  return state
}

async function isolate(page) {
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(url)) return route.continue()
    return route.abort()
  })
}

test.describe('writing typing reliability · 现场构建生产产物', () => {
  let pageErrors

  test.beforeEach(async ({ page }) => {
    pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(String(err?.stack || err)))
    await isolate(page)
    await page.addInitScript(([key, stateJson]) => {
      // 只在快照键缺失时种子化：刷新/恢复必须走上一幕真实留下的快照，
      // 绝不在每次导航时 clear+重种（那会抹掉恢复路径本身的验证）。
      if (!localStorage.getItem(key)) localStorage.setItem(key, stateJson)
    }, [SNAPSHOT_KEY, JSON.stringify(writingStageState())])
    await page.goto('/ielts/exam')
    // 服务端交付的就是本次构建清单里的 bundle：防历史构建混入的 HTTP 级证明。
    const servedScriptName = await page.evaluate(() => {
      const src = document.querySelector('script[type="module"]')?.getAttribute('src') ?? ''
      return src.split('/').pop()
    })
    const manifest = JSON.parse(readFileSync(path.join(JOB, 'built-manifest.json'), 'utf8'))
    expect(servedScriptName, '服务端必须交付本次构建的 bundle').toBe(manifest.builtScriptName)
    // 快照 examId 与样卷一致 → ExamRunner 挂载即恢复，直接进入写作舞台
    await expect(page.locator('.exam-runner[data-stage="writing"]')).toBeVisible()
    await expect(writingNav(page, 1)).toBeVisible()
  })

  async function expectNoPageErrors() {
    expect(pageErrors, `页面错误：\n${pageErrors.join('\n---\n')}`).toEqual([])
  }

  test('Task1 150词 delay6 逐字不丢 → 切 Task2 250词 delay6 → 互切后逐字一致', async ({ page }) => {
    await contextClipboard(page)
    const box1 = writingBox(page, 1)
    await box1.pressSequentially(TASK1_ESSAY, { delay: 6, timeout: 90_000 })
    await expect(box1).toHaveValue(TASK1_ESSAY)
    await expect(wordCount(page)).toContainText('/ 150')

    await writingNav(page, 2).click()
    const box2 = writingBox(page, 2)
    await box2.pressSequentially(TASK2_ESSAY, { delay: 6, timeout: 120_000 })
    await expect(box2).toHaveValue(TASK2_ESSAY)
    await expect(wordCount(page)).toContainText('/ 250')

    // 往返互切：受控值不回退、不丢字
    await writingNav(page, 1).click()
    await expect(writingBox(page, 1)).toHaveValue(TASK1_ESSAY)
    await writingNav(page, 2).click()
    await expect(writingBox(page, 2)).toHaveValue(TASK2_ESSAY)
    await expectNoPageErrors()
  })

  test('Task2 delay0 极速连打不丢字，粘贴插入逐字保留', async ({ page }) => {
    await contextClipboard(page)
    // 新上下文从 Task 1 起步，先切到 Task 2 再做极速连打。
    await writingNav(page, 2).click()
    const box2 = writingBox(page, 2)
    await box2.pressSequentially(TASK2_ESSAY, { delay: 0, timeout: 120_000 })
    await expect(box2).toHaveValue(TASK2_ESSAY)

    // 中段粘贴：光标置于句中，剪贴板内容必须逐字插入
    await box2.evaluate((el) => { el.setSelectionRange(40, 40) })
    await page.evaluate((text) => navigator.clipboard.writeText(text), PASTE_ESSAY)
    await box2.press('ControlOrMeta+v')
    await expect(box2).toHaveValue(TASK2_ESSAY.slice(0, 40) + PASTE_ESSAY + TASK2_ESSAY.slice(40))
    await expectNoPageErrors()
  })

  test('打满两篇后刷新：快照恢复，两篇作文逐字一致，光标/字数可用', async ({ page }) => {
    const box1 = writingBox(page, 1)
    await box1.pressSequentially(TASK1_ESSAY, { delay: 6, timeout: 90_000 })
    await writingNav(page, 2).click()
    const box2 = writingBox(page, 2)
    await box2.pressSequentially(TASK2_ESSAY, { delay: 0, timeout: 120_000 })
    await expect(box2).toHaveValue(TASK2_ESSAY)

    await page.reload()
    await expect(page.locator('.exam-runner[data-stage="writing"]')).toBeVisible()
    await expect(writingBox(page, 2)).toHaveValue(TASK2_ESSAY)
    await writingNav(page, 1).click()
    await expect(writingBox(page, 1)).toHaveValue(TASK1_ESSAY)
    await expect(wordCount(page)).toContainText('/ 150')
    await expectNoPageErrors()
  })
})

async function contextClipboard(page) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
}
