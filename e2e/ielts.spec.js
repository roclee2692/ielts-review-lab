import { test, expect } from '@playwright/test'

test.describe.configure({ mode: 'serial' })

// Deterministic local speech stub for the dictation lab (no network, fake clock friendly).
async function stubDictationSpeech(page) {
  await page.addInitScript(() => {
    localStorage.clear()
    window.__speech = { spoken: [] }
    class FakeUtterance { constructor(text) { this.text = text } }
    window.SpeechSynthesisUtterance = FakeUtterance
    const voices = [
      { name: 'Samantha', lang: 'en-US', localService: true }, { name: 'Alex', lang: 'en-US', localService: true },
      { name: 'Daniel', lang: 'en-GB', localService: true }, { name: 'Kate', lang: 'en-GB', localService: true },
      { name: 'Karen', lang: 'en-AU', localService: true }, { name: 'Lee', lang: 'en-AU', localService: true },
    ]
    let current = null
    const synth = {
      getVoices: () => voices,
      speak(utterance) {
        window.__speech.spoken.push({ text: utterance.text, voice: utterance.voice?.name || '' })
        current = utterance
        utterance.onstart?.()
        setTimeout(() => { if (current === utterance) { current = null; utterance.onend?.() } }, 120)
      },
      cancel() { if (current) { const old = current; current = null; try { old.onerror?.({ error: 'canceled' }) } catch { /* ignore */ } } },
      addEventListener() {}, removeEventListener() {},
    }
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
  })
  await page.clock.install({ time: new Date('2026-12-18T10:00:00') })
}


test.setTimeout(60_000)

async function chooseMock(page) {
  await expect(page.getByRole('dialog', { name: '发送给模型前确认' })).toBeVisible()
  await expect(page.getByRole('button', { name: '需要配置模型' })).toBeDisabled()
  await page.getByRole('button', { name: '使用模拟反馈' }).click()
}

test('阅读复盘：三个框录入 → 先说处境 → 模拟讲解（引用逐字校验）→ 多轮追问', async ({ page }) => {
  await page.addInitScript(()=>localStorage.setItem('irl-ielts-methods', JSON.stringify({active:{reading:'parallel-reading'}, items:{}})))
  await page.goto('/ielts/reading')
  await page.getByText('手动复盘 · 做题方法与规则判分').click()
  await expect(page.getByText('平行阅读法').first()).toBeVisible()
  await page.getByRole('button', { name: '载入原创示例（非真题）' }).click()
  await page.getByRole('button', { name: '识别并判题' }).click()

  await expect(page.getByRole('heading', { name: '原创示例，非真题' })).toBeVisible()
  await expect(page.getByText('对 1 · 错 3')).toBeVisible()
  await expect(page.getByText('规则判定：单复数')).toBeVisible()

  await page.getByRole('group', { name: '第 3 题做题处境' }).getByRole('button', { name: '首次经过答案句没认出' }).click()
  await expect(page.getByLabel('第 3 题错因')).toHaveValue('同义替换没识别')
  await expect(page.getByLabel('首次经过答案句却没认出')).toHaveValue('1')

  await page.getByRole('button', { name: '② 讲这题' }).nth(1).click()
  await chooseMock(page)
  await expect(page.getByText('模拟反馈（未调用模型）').first()).toBeVisible()
  await expect(page.getByText('引用已逐字校验').first()).toBeVisible()
  await expect(page.getByText('按你点的处境：同义替换没识别')).toBeVisible()

  await page.getByLabel('第 3 题追问').fill('我当时以为 ladder 只是举例，为什么是答案？')
  await page.getByLabel('第 3 题追问').press('Enter')
  await chooseMock(page)
  await expect(page.getByText('我当时以为 ladder 只是举例，为什么是答案？')).toBeVisible()
  await expect(page.getByText('原文证据不足').first()).toBeVisible()

  const report = await page.getByLabel('复盘报告 Markdown').inputValue()
  expect(report).toContain('## 错题表')
  expect(report).toContain('| 3 | 单选题 | A | B | 同义替换没识别 | 按处境 |')
})

test('听力复盘：错题带中文反思，并标出推断依据', async ({ page }) => {
  await page.goto('/ielts/listening')
  await page.getByText('手动复盘 · 做题方法与规则判分').click()
  await page.getByRole('button', { name: '载入原创示例（非真题）' }).click()
  await page.getByRole('button', { name: '识别并判题' }).click()

  const reflection = page.getByPlaceholder('当时到底发生了什么？').first()
  await expect(reflection).toBeVisible()
  await reflection.fill('我把 eight 听成了 nine，后面改口时走神了。')
  await page.getByRole('button', { name: '保存反思' }).first().click()
  await page.getByRole('button', { name: '生成错题讲解' }).first().click()
  await chooseMock(page)

  await expect(page.getByText('模拟反馈（未调用模型）').first()).toBeVisible()
  await expect(page.getByText('推断', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('文稿定位已校验').first()).toBeVisible()
  await expect(page.getByText('推断依据').first()).toBeVisible()

  await page.goto('/ielts/mistakes')
  await expect(page.getByText('错题库与弱点画像')).toBeVisible()
  await expect(page.getByText(/我把 eight 听成了 nine/).first()).toBeVisible()
})

test('写作路径：直接地址不能越过锁定，提交反馈后解锁', async ({ page }) => {
  await page.goto('/ielts/writing?step=t1-overview')
  await expect(page.getByText('当前节点尚未解锁')).toBeVisible()
  await expect(page.getByRole('textbox', { name: /你的作答/ })).toHaveCount(0)

  await page.goto('/ielts/writing?step=t1-intro')
  const answer = page.getByRole('textbox', { name: /你的作答/ })
  await answer.fill('The line graph compares the percentage of commuters using four transport modes in a medium-sized city between 2000 and 2020.')
  await page.getByRole('button', { name: '提交并获取反馈' }).click()
  await chooseMock(page)
  await expect(page.getByRole('heading', { name: '训练反馈' })).toBeVisible()
  await expect(page.getByText('模拟反馈').first()).toBeVisible()

  await page.goto('/ielts')
  await expect(page.getByText('继续写作')).toHaveCount(0)
  await page.goto('/ielts/writing?step=t1-intro')
  await page.getByText('粘贴自己的题目').click()
  const prompt=page.getByPlaceholder(/粘贴你有权使用的题目/)
  await prompt.fill('Compare the two cities.')
  await answer.fill('The table compares two cities.')
  await page.goto('/ielts')
  await page.getByText('继续写作').click()
  await expect(answer).toHaveValue('The table compares two cities.')
  await expect(prompt).toHaveValue('Compare the two cities.')
  await page.getByRole('button', {name:'提交并获取反馈'}).click()
  await chooseMock(page)
  await page.getByText('历次提交 · 2 份').click()
  await page.reload()
  await page.getByText('历次提交 · 2 份').click()
  await page.locator('main details details > summary').last().click()
  await expect(page.getByText(/^The line graph compares the percentage/)).toBeVisible()
  await page.goto('/ielts/writing?step=t1-overview')
  await expect(page.getByText('当前节点尚未解锁')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: /你的作答/ })).toBeVisible()
})

test('375px 明暗主题下新页面可访问且不横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/ielts')
  const paths = ['/ielts', '/ielts/analysis', '/ielts/companion', '/ielts/methods', '/ielts/reading', '/ielts/listening', '/ielts/dictation', '/ielts/mistakes', '/ielts/sets', '/ielts/review', '/ielts/writing', '/ielts/speaking', '/ielts/vocab', '/ielts/settings']
  for (const theme of ['dark', 'light']) {
    await page.evaluate(value => localStorage.setItem('lab-appearance', value), theme)
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const path of paths) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `${path} overflows at 375px in ${theme}`).toBeLessThanOrEqual(1)
    }
  }
})

test('整套视图：归并三篇阅读、趋势、Markdown 导出与打印样式', async ({ page }) => {
  await page.goto('/ielts')
  await page.evaluate(() => {
    const now = Date.now()
    const make = (part, total, correct, offset) => ({
      id: `e2e-set-${part}`, attemptId: 'e2e-whole-sitting',
      module: 'reading',
      source: `E2E Set Passage ${part}`,
      partNumber: part,
      total,
      correct,
      wrong: total - correct,
      elapsedSeconds: 1200,
      createdAt: now - 100000 + offset,
      causeShares: total === correct ? [] : [{ cause: '同义替换没识别', count: total - correct, share: 1 }],
    })
    localStorage.setItem('irl-ielts-reviews', JSON.stringify([
      make(2, 13, 11, 2), make(1, 13, 10, 1), make(3, 14, 12, 3),
    ]))
  })
  await page.goto('/ielts/sets')
  await expect(page.getByRole('heading', { name: 'E2E Set' })).toBeVisible()
  await expect(page.getByText('估算 Band', { exact: true })).toBeVisible()
  await expect(page.getByText('7.5', { exact: true }).first()).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 Markdown' }).first().click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^ielts-set-report-.*\.md$/)

  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.topbar').first()).toBeHidden()
  await expect(page.getByRole('heading', { name: 'E2E Set' })).toBeVisible()
})

test('今日复习：按错因、替换与收藏词块建队列，评分后持久化', async ({ page }) => {
  await page.goto('/ielts')
  await page.evaluate(() => {
    localStorage.setItem('irl-mistake-records', JSON.stringify({
      version: 2,
      algorithmScores: {},
      migratedAt: Date.now(),
      records: [{
        id: 'ielts:e2e-review:q1', domain: 'ielts', module: 'reading', type: 'tfng',
        source: 'E2E Set Passage 1', questionSummary: 'The library closes early.',
        userAnswer: 'TRUE', correctAnswer: 'FALSE', errorCause: '定位失败',
        locationHint: 'Paragraph A', reflection: '', createdAt: Date.now(),
      }],
    }))
    localStorage.setItem('irl-ielts-vocabulary', JSON.stringify({ favorites: ['t1-01'], custom: [] }))
    localStorage.setItem('irl-ielts-replacements', JSON.stringify([{ id: 'purchase→buy', question: 'purchase', passage: 'buy' }]))
    localStorage.setItem('irl-ielts-review-schedule', JSON.stringify({ version: 1, items: {} }))
  })
  await page.goto('/ielts/review')
  await expect(page.getByRole('heading', { name: '今日复习' })).toBeVisible()
  await expect(page.getByText('定位失败').first()).toBeVisible()
  await expect(page.getByText('错题', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('替换', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('词块', { exact: true }).first()).toBeVisible()

  await page.getByRole('button', { name: '先回忆，显示答案' }).first().click()
  await page.getByRole('button', { name: '记住' }).first().click()
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('irl-ielts-review-schedule') || '{}').items || {}).length)).toBe(1)
  await page.reload()
  await expect(page.getByText('接下来')).toBeVisible()

  await page.goto('/ielts')
  await expect(page.getByText('今天该复习')).toBeVisible()
})

test('答案册和自己的答案一个框；题集库重做只补答案；错因进入复发率', async ({ page }) => {
  await page.goto('/ielts/reading')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByText('手动复盘 · 做题方法与规则判分').click()
  await page.getByLabel('来源').fill('自编 Test 1 Passage 1')
  await page.getByLabel('题目', { exact: true }).fill('Questions 1-2\nWrite TRUE, FALSE or NOT GIVEN.\n1 The garden opened before 2020.\n2 The council paid for it.\nQuestions 3\nWrite ONE WORD ONLY.\n3 Volunteers meet every Saturday ______.')
  await page.getByLabel('答案', { exact: true }).fill('1 TRUE ✓\n2 FALSE 我选NG\n3 morning | mornings')
  await page.getByRole('button', { name: '识别并判题' }).click()
  await expect(page.getByText('对 1 · 错 2')).toBeVisible()
  await expect(page.getByText('规则判定：单复数')).toBeVisible()
  await page.getByLabel('第 2 题错因').selectOption('判断题规则混淆（FALSE 与 NOT GIVEN）')

  // 重做：从题集库载入，答案框只有答案册，系统停下来问“你当时写的是？”
  await page.goto('/ielts/reading')
  await page.getByText('手动复盘 · 做题方法与规则判分').click()
  await page.getByLabel('题集库', { exact: true }).selectOption({ label: '自编 Test 1 Passage 1' })
  await page.getByRole('button', { name: '识别并判题' }).click()
  await expect(page.getByText('第 1、2、3 题只有答案册，你当时写的是？')).toBeVisible()
  await page.getByLabel('我的答案').fill('1 T 2 F 3 morning')
  await page.getByRole('button', { name: '识别并判题' }).click()
  await expect(page.getByText('对 3 · 错 0')).toBeVisible()

  await page.goto('/ielts/mistakes')
  await expect(page.getByRole('row', { name: /判断题规则混淆/ })).toContainText('0%')
  await expect(page.getByText('整套阅读 · 选顺序、核证据、及时跳题 · 执行趋势')).toBeVisible()
})

test('听写训练：首屏列表练习，第一次错就地反馈，先练到这里只统计已作答题', async ({ page }) => {
  await stubDictationSpeech(page)
  await page.goto('/ielts/dictation', { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.setItem('irl-dictation-rhythm-v1', JSON.stringify({delay:0,replay:'wrong'})))
  await page.getByLabel('首字母', { exact:true }).selectOption('D')
  await page.getByRole('button', { name: '开始训练' }).click()
  const input = page.getByLabel('听写答案')
  await expect(input).toBeVisible()
  await page.clock.runFor(350)
  const target = await page.evaluate(() => window.__speech.spoken.at(-1)?.text)
  expect(target).toBeTruthy()
  // Current answer and future words are hidden before reveal.
  await expect(page.locator('.dlab-round')).not.toContainText(target)
  await expect(page.locator('.dlab-future')).toHaveCount(9)
  await expect(input).toBeFocused()

  // First mistake: inline feedback keeps the input and auto-replays the correct word.
  await input.fill('zzzz')
  await input.press('Enter')
  await expect(page.getByLabel(`正确拼写 ${target}`)).toBeVisible()
  await expect(input).toHaveValue('zzzz')
  await expect(page.getByText('已答 0 / 10')).toBeVisible()
  await page.clock.runFor(200)
  expect(await page.evaluate(() => window.__speech.spoken.at(-1)?.text)).toBe(target)

  // Correcting in place → 已订正, auto-advance, no Enter required.
  await input.fill(target)
  await expect(page.getByText('已答 1 / 10')).toBeVisible()
  await expect(page.locator('.dlab-answered').first()).toContainText('已订正')
  await page.clock.runFor(300)

  // 先练到这里 → partial settlement covers only the resolved question.
  await page.getByRole('button', { name: '先练到这里' }).click()
  await expect(page.locator('.settle-title')).toContainText('阶段结算')
  await expect(page.locator('.settle-sub')).toContainText('只统计已作答的 1 题')
  await expect(page.getByRole('button', { name: /续练剩余 9 个/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /强化错词 1 词/ })).toBeVisible()
})

test('伴随成绩、同场 AI 复盘、重计归档和学习记录文件往返',async({page})=>{
  await page.goto('/ielts')
  await page.getByText('打开伴随').click()
  await page.getByPlaceholder('阅读篇名').first().fill('Gardens in cities')
  await page.getByRole('button',{name:'整卷成绩'}).click()
  await page.getByLabel('整卷 答对').fill('30')
  await page.getByLabel('仅成绩标记：完整模考（整卷40题）').check()
  await page.getByText('粘贴 AI 复盘 · 关联本次练习').click()
  const field=page.getByLabel('粘贴 AI 复盘 Markdown')
  await field.fill('# 阅读复盘｜Gardens in cities\n## Q12\n- 问题：遗漏替换\n- 我的答案：one\n- 正确答案：two\n- 错因：同义替换没识别\n- 具体原因：没看懂')
  await page.getByRole('button',{name:'确认入库 · 1 条'}).click()
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('pair.subjects.v1')))
  const id=(await saved()).reading.attemptId
  expect(id).toBeTruthy()
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('irl-mistake-records')).records[0]?.metadata.attemptId)).toBe(id)
  await page.getByRole('button',{name:'结束练习'}).click()
  await page.getByRole('button',{name:'重计并清空本次练习'}).click()
  await expect(page.getByRole('button',{name:'撤销重计'})).toBeVisible()
  await expect(page.getByPlaceholder('阅读篇名').first()).toHaveValue('')
  const next=await saved()
  expect(next.reading.attemptId).not.toBe(id)
  expect(next.reading.names[0]).toBe('')
  expect(next.reading.whole).toBeUndefined()
  expect(next.readingHistory[0]).toMatchObject({attemptId:id,finished:true,whole:{correct:'30'}})
  await page.goto('/ielts')
  await page.getByText('最近伴随 · 阅读').click()
  await expect(page.locator('#set-report')).toContainText('30/40')
  await expect(page.locator('#set-report')).toContainText('同义替换没识别')
  await page.goto('/ielts/settings')
  const downloading=page.waitForEvent('download')
  await page.getByRole('button',{name:/导出学习记录备份/}).click()
  const file=await (await downloading).path()
  await page.evaluate(()=>localStorage.clear())
  await page.reload()
  page.once('dialog',dlg=>dlg.accept())
  await page.getByLabel('从导出文件恢复').setInputFiles(file)
  await page.waitForFunction(()=>!!localStorage.getItem('pair.subjects.v1'))
  await page.goto('/ielts')
  await expect(page.locator('.day-banner')).not.toContainText('Gardens in cities')
  const recentAfterRestore=page.locator('.day-recent').filter({hasText:'最近伴随 · 阅读'})
  await expect(recentAfterRestore).toContainText('Gardens in cities')
  await expect(recentAfterRestore).toContainText('30 / 40')
  expect(await saved()).toEqual(next)
  await recentAfterRestore.click()
  await expect(page.locator('#set-report')).toContainText('30/40')
  await expect(page.locator('#set-report')).toContainText('同义替换没识别')
  await page.goto('/ielts/companion')
  await expect(page.getByPlaceholder('阅读篇名').first()).toHaveValue('')
  await page.getByRole('button',{name:'撤销重计'}).click()
  await expect(page.getByPlaceholder('阅读篇名').first()).toHaveValue('Gardens in cities')
})

test('隔日盲测只显示到期数量，练习前不显示上轮错拼、原词或首字母',async({page})=>{
  await page.goto('/ielts')
  await page.evaluate(()=>{
    const at=Date.now()-86401000
    const row={id:'meadow',word:'meadow',key:'meadow',value:'medow',finish:3000,limit:9000,
      mode:'练习',book:true,plays:1,at,edits:0,clean:false,correct:false}
    localStorage.setItem('irl-speed-dictation-v1',JSON.stringify({
      rows:[row,{...row,word:'clock',id:'clock',key:'clock',at:Date.now()}],words:{},
      runs:[{source:'错题本',at,mode:'练习',offset:0,count:2}]}))
  })
  await page.reload()
  await expect(page.locator('.day-panel').first()).toContainText('1 个词已满')
  await page.getByText('隔日盲测').click()
  await expect(page.getByRole('button',{name:'测试',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('main')).not.toContainText(/meadow|medow|查看错题列表/)
  await expect(page.getByLabel('错题首字母')).toHaveCount(0)
})
