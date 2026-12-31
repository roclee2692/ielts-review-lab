import { test, expect } from '@playwright/test'

// Real-browser acceptance for the redesigned dictation lab. Speech is a local
// stub and Playwright's clock drives all timers, so the test is deterministic
// on machines without system TTS voices and does not depend on wall time.
async function installLabHarness(page) {
  await page.addInitScript(() => {
    localStorage.clear()
    localStorage.setItem('lab-appearance', 'dark')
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
        window.__speech.spoken.push({ text: utterance.text, lang: utterance.lang, voice: utterance.voice?.name || '', rate: utterance.rate })
        current = utterance
        utterance.onstart?.()
        setTimeout(() => {
          if (current !== utterance) return
          current = null
          utterance.onend?.()
        }, 120)
      },
      cancel() {
        if (!current) return
        const old = current
        current = null
        try { old.onerror?.({ error: 'canceled' }) } catch { /* ignore */ }
      },
      addEventListener() {}, removeEventListener() {},
    }
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
  })
  await page.clock.install({ time: new Date('2026-12-18T10:00:00') })
}

test('听写实验室：错一次就地反馈 → 先练到这里 → 跟写强化 / 复制给 AI → 直接重听写 → 越刷越少 → 轮次回看', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    let localCopy = ''
    Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{
      writeText:async value=>{localCopy=value}, readText:async()=>localCopy,
    } })
  })
  await installLabHarness(page)
  await page.goto('/ielts/dictation', { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.setItem('irl-dictation-rhythm-v1', JSON.stringify({delay:0,replay:'wrong'})))
  await page.getByLabel('首字母', { exact:true }).selectOption('D')
  await page.getByRole('button', { name: '开始训练' }).click()
  const input = page.getByLabel('听写答案')
  await expect(input).toBeVisible()
  await page.clock.runFor(350)

  const spoken = () => page.evaluate(() => window.__speech.spoken.map(entry => entry.text))
  const lastSpoken = async () => (await spoken()).at(-1)

  // 1. 首屏默认进入列表练习，进度、计时与隐藏规则正确。
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 0 / 10')
  await expect(page.locator('.dlab-clock')).toContainText('s')
  const target1 = await lastSpoken()
  expect(target1).toBeTruthy()
  await expect(page.locator('.dlab-row.dlab-current')).not.toContainText(target1)
  await expect(page.locator('.dlab-future')).toHaveCount(9)
  await expect(input).toBeFocused()
  // 旧词行与未来行不泄露未来单词（无障碍树里也不渲染）。
  expect(await page.locator('.dlab-future').first().getAttribute('aria-hidden')).toBe('true')

  // 2. 第一次错：原位展开 diff + 释义、保留输入、自动再读正确词；首答不改分。
  await input.fill('zzzz')
  await input.press('Enter')
  await expect(page.getByLabel(`正确拼写 ${target1}`)).toBeVisible()
  await expect(input).toHaveValue('zzzz')
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 0 / 10')
  await page.clock.runFor(200)
  expect(await lastSpoken()).toBe(target1)

  // 3. 原词订正：写对自动继续，记「已订正」；随后第二题直接一次写对。
  await input.fill(target1)
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 1 / 10')
  await expect(page.locator('.dlab-answered').first()).toContainText('已订正')
  await expect(page.locator('.dlab-answered').first()).toContainText(target1)
  await page.clock.runFor(300)
  const target2 = await lastSpoken()
  expect(target2).not.toBe(target1)
  await input.fill(target2)
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 2 / 10')
  await expect(page.locator('.dlab-answered').nth(1)).toContainText('一次写对')

  // 4. 第三题 Tab 跳过，保留草稿；先练到这里只统计 3 题。
  await page.clock.runFor(300)
  const target3 = await lastSpoken()
  await input.fill('draft3')
  await input.press('Tab')
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 3 / 10')
  await expect(page.locator('.dlab-answered').nth(2)).toContainText('跳过')
  await page.clock.runFor(300)
  await input.fill('draft-on-fourth')

  await page.getByRole('button', { name: '先练到这里' }).click()
  await expect(page.locator('.settle-title')).toContainText('阶段结算')
  await expect(page.locator('.settle-score')).toContainText('3 / 10')
  await expect(page.locator('.settle-summary')).toContainText('首答正确 1')
  await expect(page.locator('.settle-summary')).toContainText('其中已订正 1')
  await expect(page.locator('.settle-sub')).toContainText('只统计已作答的 3 题')
  await expect(page.locator('.settle-rate')).toContainText('33%（1/3）')
  await expect(page.getByRole('button', { name: '续练剩余 7 个' })).toBeVisible()
  await expect(page.locator('.settle-row')).toHaveCount(3)

  await expect(page.locator('.settle-summary')).toContainText('首答错误 1')
  await expect(page.locator('.settle-summary')).toContainText('跳过 1')
  const tabs = page.getByRole('tablist', { name: '结算筛选' })
  await tabs.getByRole('tab', { name: '跳过 1' }).click()
  await expect(page.locator('.settle-row')).toHaveCount(1)
  await expect(page.locator('.settle-row')).toContainText(target3)
  await tabs.getByRole('tab', { name: '错词 1' }).click()
  await expect(page.locator('.settle-row')).toHaveCount(1)
  await expect(page.locator('.settle-row')).toContainText(target1)
  await tabs.getByRole('tab', { name: '全部 3' }).click()

  // 5. 移出下轮与撤销：历史与可听性保留，错词范围随选择变化。
  const primary = page.locator('.settle-selection .dlab-btn.primary')
  await expect(primary).toContainText('强化 2 词')
  const firstRow = page.locator('.settle-row').first()
  await firstRow.getByRole('button', { name: '移出下轮' }).click()
  await expect(firstRow).toContainText('已移出下轮')
  await expect(primary).toContainText('强化 1 词')
  await firstRow.getByRole('button', { name: '撤销移出' }).click()
  await expect(primary).toContainText('强化 2 词')

  // 6. 复制给 AI：先预览（只含目标词、错拼、错因），确认后只写剪贴板。
  await page.getByRole('button', { name: '复制给 AI…' }).click()
  const dialog = page.getByRole('dialog', { name: '复制给 AI 预览' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(target1)
  await expect(dialog).toContainText('zzzz')
  await expect(dialog).toContainText('draft3')
  await dialog.getByRole('button', { name: '复制到剪贴板' }).click()
  await expect(dialog).toBeHidden()
  const clipboard = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''))
  if (clipboard) {
    expect(clipboard).toContain(target1)
    expect(clipboard).toContain('训练要求')
  }

  // 7. 强化错词：展开首个错词并播放，跟写 3 遍自动切到下一词，最后停在完成提示。
  await primary.click()
  await page.clock.runFor(350)
  await expect(page.locator('.fw-word')).toHaveText(target1)
  await expect(page.locator('.fw-scope')).toContainText('词 1 / 2')
  await expect(page.locator('.dlab-toast')).toHaveCount(0)
  const fwInput = page.getByLabel('跟写输入')
  await expect(fwInput).toBeFocused()
  await expect(page.locator('.fw-dots')).toContainText('○ ○ ○')
  for (let rep = 1; rep <= 3; rep++) {
    await fwInput.fill(target1[0])
    await fwInput.fill(target1)
    await expect(page.locator('.fw-count')).toContainText(`${rep} / 3`)
    if (rep === 2) await expect(page.locator('.fw-dots')).toContainText('● ● ○')
    if (rep < 3) await expect(fwInput).toHaveValue('')
  }
  // Duplicate/repeat events with the same completed value do not add reps.
  await fwInput.fill(target1)
  await page.clock.runFor(700)
  await expect(page.locator('.fw-word')).toHaveText(target3)
  await expect(page.locator('.fw-scope')).toContainText('词 2 / 2')
  await page.clock.runFor(250)
  const fwInput2 = page.getByLabel('跟写输入')
  for (let rep = 1; rep <= 3; rep++) {
    await fwInput2.fill(target3[0])
    await fwInput2.fill(target3)
    await expect(page.locator('.fw-count')).toContainText(`${rep} / 3`)
  }
  await page.clock.runFor(700)
  await expect(page.locator('.fw-word')).toHaveCount(0)
  const banner = page.locator('.settle-follow-banner')
  await expect(banner).toContainText('已跟写')
  await expect(banner).toContainText('2')
  await expect(banner.getByRole('button', { name: /现在盲听 2 词/ })).toBeVisible()

  // 8. 直接重听写：新开测试轮，交卷前不判对错，结束后统一揭晓。
  await banner.getByRole('button', { name: /现在盲听 2 词/ }).click()
  await expect(page.locator('.dlab-mode-chip')).toHaveText('测试')
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 0 / 2')
  await page.clock.runFor(250)
  expect(await lastSpoken()).toBe(target1)
  await input.fill(target1)
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 0 / 2')
  await input.press('Enter')
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 1 / 2')
  await page.clock.runFor(250)
  expect(await lastSpoken()).toBe(target3)
  await input.fill('nope')
  await input.press('Enter')
  await expect(page.locator('.settle-title')).toContainText('第 2 轮完成')
  await expect(page.locator('.settle-summary')).toContainText('首答错误 1')
  const shrinkButton = page.getByRole('button', { name: /开始越刷越少 · 1 词/ })
  await expect(shrinkButton).toBeEnabled()

  // 9. 越刷越少：只重听写剩下的 1 词；独立答对后队列清零。
  await shrinkButton.click()
  await expect(page.locator('.dlab-progress b')).toHaveText('已答 0 / 1')
  await expect(page.locator('.dlab-round-note')).toContainText('越刷越少 · 待练 1 词')
  await page.clock.runFor(250)
  expect(await lastSpoken()).toBe(target3)
  await input.fill(target3)
  await expect(page.locator('.settle-title')).toContainText('第 3 轮完成')
  await expect(page.locator('.settle-preview')).toContainText('待练 0')
  await expect(page.getByRole('button', { name: '完成', exact: true })).toBeVisible()

  // 10. 完成并保存 → 空闲页 → 复习计划里可回看第 1 轮并试听全部 3 个已答词。
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await expect(page.locator('.ws-shelf')).toBeVisible()
  await page.getByRole('button',{name:'练法 / 单项'}).click()
  await page.getByRole('button',{name:'手动分轮'}).click()
  await expect(page.locator('.idle')).toBeVisible()
  await expect(page.locator('.idle-rounds')).toContainText('第 3 轮')
  await page.getByRole('button',{name:'练法 / 单项'}).click()
  await page.locator('.desk-menu').getByRole('button', { name: '复习计划', exact: true }).click()
  await expect(page.locator('.hist')).toBeVisible()
  await page.getByLabel('回看轮次').selectOption({ index: 2 })
  await expect(page.locator('.hist-row')).toHaveCount(3)
  const firstHistoryRow = page.locator('.hist-row').first()
  await expect(firstHistoryRow).toContainText(target1)
  await firstHistoryRow.getByRole('button', { name: /试听/ }).click()
  expect(await lastSpoken()).toBe(target1)
})
