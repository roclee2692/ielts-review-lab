import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { env, execPath } from 'node:process'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { squad } from './bank.mjs'
const groups=squad(readFileSync(env.SQUAD_FILE))
const options={env:{...env,IELTS_BANK_HOME:mkdtempSync(join(tmpdir(),'reading-test-')),IELTS_BANK_PORT:'0'}}
execFileSync(execPath,['reading-bank/local.mjs','import',env.SQUAD_FILE],options)
const server=spawn(execPath,['reading-bank/local.mjs','serve'],options)
let browser
try{
  const [msg]=await once(server.stdout,'data',{signal:AbortSignal.timeout(10000)})
  const url=String(msg).trim()
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/ielts\/bank$/)
  browser=await chromium.launch({executablePath:env.CHROMIUM_PATH})
  const page=await browser.newPage({viewport:{width:1360,height:900}})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('dialog',dialog=>dialog.accept())
  const click=async name=>page.getByText(name,{exact:true}).first().click()
  await page.goto(url)
  await click('官方样题')
  await click('Marie Curie · IELTS Academic')
  await click('开始练习 · 1 篇')
  await page.locator('fieldset').nth(0).getByText('FALSE',{exact:true}).click()
  await page.locator('fieldset').nth(1).getByText('NOT GIVEN',{exact:true}).click()
  await page.locator('fieldset').nth(2).getByText('FALSE',{exact:true}).click()
  await page.getByText('已保存',{exact:true}).waitFor()
  await page.reload()
  await page.getByText(/已答 3 \/ 3/).waitFor()
  await click('交卷')
  await page.getByText(/答对 2 \/ 3/).waitFor()
  await click('同步到复盘与错题库')
  await click('进入今日复习 →')
  await click('先回忆，显示答案')
  await page.getByText('TRUE',{exact:true}).first().waitFor()
  await click('记住')
  await page.getByText(/下次到期日已写入/).waitFor()
  console.log('Official answer sheet 2/3, restore + review scheduled')
  await page.goto(url)
  await page.getByLabel('筛选标题').fill(groups[0].title)
  await click(groups[0].title)
  await click('开始练习 · 1 篇')
  for(const [i,q] of groups[0].questions.entries())await page.getByLabel('答案 '+(i+1),{exact:true}).fill(q.key[0])
  await click('交卷')
  const n=groups[0].questions.length
  await page.getByText(new RegExp('答对 '+n+' / '+n)).waitFor()
  console.log('SQuAD correct',n)
  await click('返回题库')
  await click('随机整卷 · 3 篇 40 题')
  await page.getByText(/已答 0 \/ 40/).waitFor()
  for(let i=1;i<=3;i++){
    await click('第 '+i+' 篇')
    const title=await page.locator('.qb h1').innerText()
    const group=groups.find(g=>g.title===title)
    assert.equal(await page.locator('fieldset').count(),group.questions.length)
    for(const [j,q] of group.questions.entries())await page.locator('fieldset input').nth(j).fill(j?q.key[0]:'intentionally incorrect')
  }
  await click('交卷')
  await page.getByText(/答对 37 \/ 40/).waitFor()
  console.log('SQuAD 3 passages, 37/40')
  assert.deepEqual(errors,[])
}finally{server.kill();await browser?.close()}
