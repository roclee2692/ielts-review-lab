import { test, expect } from '@playwright/test'

// QH historical-release：历史用户 17 项核查的独立回归（VERSION FREEZE STEP 4）。
// 范围约定：
// - 完整模考、详细 EvidencePanel、模板导入、经典键盘听写细节 → 姐妹 QA 覆盖；这里只做入口级门禁。
// - 阅读/听力复盘、归并答案册、整套与间隔复习、分轮听写/跟写、3 篇旧模考、伴随 AI 复盘粘贴
//   由 e2e/ielts.spec.js、e2e/mock.spec.js、e2e/dictation-lab.spec.js 覆盖（同配置 QH_PRIOR=1 回归）。
// - 本文件只补既有套件未覆盖的缺口；所有 UI 文案均为原创测试数据，不使用真题。
test.describe.configure({ mode: 'serial' })

test.setTimeout(90_000)

// 与 ielts.spec.js 相同的隔离前提：每个用例起始时一次性清空存储 + 确定性时钟起点。
// sessionStorage 标记保证同一标签页后续导航不再清空，跨页面写入的记录得以保留。
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('qh-cleared')) return
    try { localStorage.clear() } catch { /* ignore */ }
    try { sessionStorage.clear() } catch { /* ignore */ }
    try { sessionStorage.setItem('qh-cleared', '1') } catch { /* ignore */ }
  })
})

// 无 API Key 时讲解走模拟反馈：确认弹窗 → 使用模拟反馈。
async function chooseMock(page) {
  await expect(page.getByRole('dialog', { name: '发送给模型前确认' })).toBeVisible()
  await expect(page.getByRole('button', { name: '需要配置模型' })).toBeDisabled()
  await page.getByRole('button', { name: '使用模拟反馈' }).click()
}

test('做题方法：平行阅读法在列，可新建自定义方法并设为当前使用', async ({ page }) => {
  await page.goto('/ielts/methods')
  await expect(page.getByRole('heading', { name: '做题方法' })).toBeVisible()
  // 平行阅读法可能不是默认启用项，先展开“其他方法”再断言在列。
  const otherSummary = page.getByText(/^其他阅读方法/)
  if (await otherSummary.count()) await otherSummary.click()
  await expect(page.getByRole('heading', { name: '平行阅读法' })).toBeVisible()

  await page.getByRole('button', { name: '＋ 写我自己的阅读方法' }).click()
  await page.getByLabel('方法名').fill('E2E 自创三遍法')
  await page.getByLabel('方法简介').fill('先题后文，三遍定位，专为自创示例设计。')
  await page.getByLabel('步骤').fill('## ① 先读题\n- 圈出定位词\n## ② 带题读文\n- 每段停下核对')
  await page.getByLabel('之前与现在').fill('通读全文再做题 => 先读题圈定位词')
  await page.getByLabel('原则').fill('只依据原文作答')
  await page.getByLabel('执行指标').fill('无效回读次数 | 往回翻但没找到新证据的次数')
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('已保存。下次复盘时就按这个版本讲题。')).toBeVisible()
  // 新方法未启用时收在“其他方法”里，展开后再核对内容。
  const otherSummary2 = page.getByText(/^其他阅读方法/)
  if (await otherSummary2.count()) await otherSummary2.click()
  await expect(page.getByRole('heading', { name: 'E2E 自创三遍法' })).toBeVisible()

  const customPanel = page.getByRole('heading', { name: 'E2E 自创三遍法' }).locator('..')
  await customPanel.getByRole('button', { name: '用这个方法' }).click()
  await expect(page.getByText('当前使用').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'E2E 自创三遍法' })).toBeVisible()
  await expect(page.getByText('只依据原文作答')).toBeVisible()
  await expect(page.getByText('执行指标：无效回读次数', { exact: true })).toBeVisible()
})

test('错题库：复发率、错因确认与撤回，复盘报告三张表与整份复制', async ({ page }) => {
  await page.goto('/ielts/reading')
  await page.getByText('手动复盘 · 做题方法与规则判分').click()
  await page.getByRole('button', { name: '载入原创示例（非真题）' }).click()
  await page.getByRole('button', { name: '识别并判题' }).click()
  await expect(page.getByText('对 1 · 错 3')).toBeVisible()

  // 复盘报告三张表：错题表 · 同义替换表 · 难词短语表，整份可复制。
  await expect(page.getByText('错题表 · 同义替换表 · 难词短语表')).toBeVisible()
  await page.getByRole('button', { name: '复制整份' }).click()
  await expect(page.locator('text=/已复制|浏览器不允许直接复制/').first()).toBeVisible()
  await page.getByRole('button', { name: '复制同义替换表' }).click()
  await expect(page.locator('text=/已复制|浏览器不允许直接复制/').first()).toBeVisible()
  const report = await page.getByLabel('复盘报告 Markdown').inputValue()
  expect(report).toContain('## 错题表')
  expect(report).toContain('## 同义替换表')
  expect(report).toContain('## 难词短语表')

  // 错因确认后进入复发率；撤回确认后错因保留但退出统计证据。
  await page.getByLabel('第 2 题错因').selectOption('同义替换没识别')
  await page.goto('/ielts/mistakes')
  await expect(page.getByRole('heading', { name: '错题库与弱点画像' })).toBeVisible()
  await expect(page.getByText('本人确认 1 条')).toBeVisible()
  await expect(page.getByRole('row', { name: /同义替换没识别/ })).toBeVisible()
  await page.getByRole('button', { name: '撤回确认' }).first().click()
  await expect(page.getByText('未确认').first()).toBeVisible()
  await expect(page.getByText('尚无本人确认的错因')).toBeVisible()
  // 撤回是显式动作：错因文本保留，可再次确认。
  await page.getByRole('button', { name: '确认此错因' }).first().click()
  await expect(page.getByText('本人确认 1 条')).toBeVisible()
})

test('词汇训练：词根词缀与能力档案两个模块可用', async ({ page }) => {
  await page.goto('/ielts/vocab')
  await expect(page.getByRole('heading', { name: '词汇训练' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '词块库' })).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('tab', { name: '词根词缀' }).click()
  await expect(page.getByRole('tab', { name: '词根词缀' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: '词根词缀' })).toBeVisible()
  await expect(page.locator('main').getByText(/词根|词缀/).first()).toBeVisible()

  await page.getByRole('tab', { name: '能力档案' }).click()
  await expect(page.getByRole('tab', { name: '能力档案' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('main').getByText(/能力|档案/).first()).toBeVisible()
})

test('口语训练：打字作答获取模拟反馈，全程无录音依赖', async ({ page }) => {
  await page.goto('/ielts/speaking')
  await expect(page.getByRole('heading', { name: '口语训练' })).toBeVisible()
  // 头像/录音不是本页交互：只有文字作答与朗读（无合成语音时显示降级徽章）。
  await expect(page.locator('main').getByText(/考官朗读|不支持朗读/).first()).toBeVisible()

  await expect(page.getByRole('button', { name: '获取口语反馈' })).toBeDisabled()
  await page.getByLabel('你的文字回答').fill('I prefer studying at home because it is quiet and I can control my schedule.')
  await page.getByRole('button', { name: '获取口语反馈' }).click()
  await chooseMock(page)
  await expect(page.getByText('模拟反馈（未调用模型）')).toBeVisible()
  await expect(page.getByRole('heading', { name: '像聊天一样的反馈' })).toBeVisible()
  await expect(page.getByText('你想说的意思，母语者常这么说')).toBeVisible()
  await expect(page.getByText('只能由文字判断的部分')).toBeVisible()
  await expect(page.getByText('三项文字估算不是官方分数')).toBeVisible()

  // 最近练习落库，Part 切换保留话题。
  await page.reload()
  await expect(page.getByText('最近练习')).toBeVisible()
  await page.getByRole('button', { name: 'Part 2' }).click()
  await expect(page.getByText('Part 2 计时')).toBeVisible()
})

test('写作：语法与句子训练模式可进入，答题前提交被禁用', async ({ page }) => {
  await page.goto('/ielts/writing?mode=sentences')
  await expect(page.getByRole('tab', { name: '语法与句子' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: '写作训练', level: 1 })).toBeVisible()
  await expect(page.getByText(/语法专项.*写作句子训练/)).toBeVisible()

  // 语法训练默认选中第一题：未作答时提交被禁用（真实条件 UI 门禁）。
  await expect(page.getByRole('button', { name: '提交答案' })).toBeDisabled()

  // 真实交互：选一道填空题，作答并提交，得到判分结果。
  await page.getByRole('button', { name: /填空/ }).first().click()
  const gap = page.getByLabel('填空答案')
  await expect(gap).toBeVisible()
  await gap.fill('received')
  await expect(page.getByRole('button', { name: '提交答案' })).toBeEnabled()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText(/回答正确|回答错误/).first()).toBeVisible()

  await page.getByRole('tab', { name: '写作句子' }).click()
  await expect(page.getByRole('tab', { name: '写作句子' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('写作句子题型')).toBeVisible()
})

test('模考中心：Cambridge 11–14 导入槽位默认未导入，20 套精选组卷尚缺 20 套', async ({ page }) => {
  await page.goto('/ielts/cambridge')
  await expect(page.getByRole('tab', { name: 'S 级 · Cambridge 11–14' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('未导入').first()).toBeVisible()
  await expect(page.getByText(/原创合成/).first()).toBeVisible()

  // 20 套精选组卷：空库时全部缺失，绝不补 0。
  await page.goto('/ielts/curated')
  await expect(page.getByRole('tab', { name: 'A/B 级 · 精选 20 套与九分索引' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '20 套精选组卷' }).click()
  await expect(page.getByText(/尚缺 20 套/)).toBeVisible()
  await expect(page.getByRole('tab', { name: '20 套精选组卷' })).toHaveAttribute('aria-selected', 'true')

  // 模考记录页在无快照时给出明确空态。
  await page.getByRole('tab', { name: '模考记录与复盘' }).click()
  await expect(page.getByText('暂无模考提交快照')).toBeVisible()
})

test('伴随模式：阅读/听力/写作三科控制可切换，计时与篇名录入可用', async ({ page }) => {
  await page.goto('/ielts/companion')
  await expect(page.getByRole('heading', { name: '伴随模式' })).toBeVisible()
  await expect(page.getByPlaceholder('阅读篇名').first()).toBeVisible()

  await page.getByRole('button', { name: '听力伴随' }).click()
  await expect(page.getByPlaceholder(/听力第 1 段名称/)).toBeVisible()
  await page.getByRole('button', { name: '作文伴随' }).click()
  await expect(page.getByPlaceholder('小作文题目')).toBeVisible()
  await expect(page.getByPlaceholder('大作文题目')).toBeVisible()

  // 回到阅读：录入篇名 → 开始计时 → 计时器进入可暂停状态。
  await page.getByRole('button', { name: '阅读伴随' }).click()
  await page.getByPlaceholder('阅读篇名').first().fill('E2E 伴随示例篇')
  await page.getByRole('button', { name: '开始计时' }).click()
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible()
  await expect(page.locator('main').getByText(/剩余|:/).first()).toBeVisible()
  // 分篇/整卷成绩切换控件存在。
  await expect(page.getByRole('button', { name: '分篇成绩' })).toBeVisible()
  await expect(page.getByRole('button', { name: '整卷成绩' })).toBeVisible()
})

test('词表直达键盘听写与快速听写，任一时刻只渲染一个面板', async ({page}) => {
  await page.goto('/ielts/dictation', {waitUntil:'domcontentloaded'})
  await expect(page.getByRole('button',{name:'开始训练'})).toBeVisible()
  const menu = page.getByRole('button',{name:'练法 / 单项'})
  await menu.click()
  await page.getByRole('button',{name:'键盘听写',exact:true}).click()
  await expect(page.getByLabel('听写词源')).toBeVisible()
  await expect(page.locator('.studio')).toHaveCount(0)
  await menu.click()
  await page.getByRole('button',{name:'快速连续听写',exact:true}).click()
  await expect(page.getByLabel('训练词库')).toBeVisible()
  await expect(page.getByLabel('听写词源')).toHaveCount(0)
  await page.locator('.desk-tabs').getByText('词表',{exact:true}).click()
  await expect(page.getByLabel('首字母',{exact:true})).toBeVisible()
})
