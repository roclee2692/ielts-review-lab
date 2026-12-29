// ZCam local-import 验收：本地整卷导入（C11–14）在生产构建下的端到端行为。
// 只使用本 spec 自建的合成夹具（下载的模板 JSON + public 合成音频改名为 L1–L4），
// 不依赖任何机器特定路径或外部网络；音频/数据全程只进本 context 的 IndexedDB。
// 覆盖：模板下载与"原创合成/非真题"标识、首导入直接带 blob 打开、声音检查、
// 播放推进、断点续考（IndexedDB + 刷新）、模板不被当作官方/内置样卷、
// 损坏 JSON / 损坏音频 / 缺音频 / 不支持格式四类拒绝路径。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, expect } from '@playwright/test'

const AUDIOS = process.env.ZCAM_AUDIOS || path.join(os.tmpdir(), 'ielts-release-ZCam', 'audios')
const SCRATCH = process.env.ZCAM_SCRATCH || path.join(os.tmpdir(), 'ielts-release-ZCam')
const REPO_ROOT = path.resolve(import.meta.dirname, '..')

// 夹具一律在测试内即时生成（除非 ZCAM_AUDIOS 显式提供了整套 L1–L4）：
// 正常音频取 public/ielts-exam/part1-4.m4a 改名 L1–L4；拒绝类夹具
// （坏 JSON、损坏音频、4 KiB / 64 KiB 截断 m4a）从同一公开合成音频派生，
// 全部落入本测试私有 tmp，不改用户文件，不含任何机器特定路径。
function ensureFixtures() {
  fs.mkdirSync(AUDIOS, { recursive: true })
  const publicAudio = (name) => path.join(REPO_ROOT, 'public', 'ielts-exam', name)
  const copyIfMissing = (dest, src) => {
    if (!fs.existsSync(dest)) fs.copyFileSync(src, dest)
  }
  const writeIfMissing = (dest, data) => {
    if (!fs.existsSync(dest)) fs.writeFileSync(dest, data)
  }
  ;['part1.m4a', 'part2.m4a', 'part3.m4a', 'part4.m4a'].forEach((src, i) => {
    copyIfMissing(path.join(AUDIOS, `L${i + 1}-listening-track.m4a`), publicAudio(src))
  })
  const part1 = fs.readFileSync(publicAudio('part1.m4a'))
  writeIfMissing(path.join(AUDIOS, 'broken.json'), '{ 这不是合法 JSON')
  writeIfMissing(path.join(AUDIOS, 'corrupt-L1.m4a'), Buffer.alloc(2048, 0x7f))
  writeIfMissing(path.join(AUDIOS, 'trunc-L1-4k.m4a'), part1.subarray(0, 4096))
  writeIfMissing(path.join(AUDIOS, 'trunc-L1-64k.m4a'), part1.subarray(0, 65536))
  copyIfMissing(path.join(AUDIOS, 'broken-as-L1.txt'), path.join(AUDIOS, 'broken.json'))
}
ensureFixtures()

// loopback-only isolation：任何非 localhost 的 http(s) 请求都视为泄漏。
test.beforeEach(async ({ context }) => {
  const leaked = []
  context.on('request', (req) => {
    const url = req.url()
    if (/^https?:\/\//.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(url)) {
      leaked.push(url)
    }
  })
  // 供断言用（挂在 context 上，两个测试各自新建 context，互不污染）
  context._leaked = leaked
})

async function expectNoExternalCalls(context, label) {
  const leaked = context._leaked || []
  expect(leaked, `${label}: external requests leaked: ${leaked.join(', ')}`).toEqual([])
}

async function openImportAccordion(page) {
  await page.goto('/ielts/exam')
  await page.getByTestId('fex-home').waitFor({ timeout: 30_000 })
  await page.getByTestId('fex-import-slot').waitFor()
  // 紧凑版式须两段展开（1.0.2）：外层 fex-import-slot 的 details summary「本地导入」
  // 默认收起，展开后才出现内层 FullPaperImport toggle「本地导入整卷（Cambridge 11–14）」，
  // 再展开其 body 才有 C14 T1 槽位与模板/文件控件。旧版直点内层按钮的写法保留为第二步。
  await page.getByTestId('fex-import-slot').getByText('本地导入', { exact: true }).click()
  await page.getByRole('button', { name: /本地导入整卷（Cambridge 11–14）/ }).click()
  await page.getByText('C14 T1 · 未导入').waitFor()
}

async function downloadTemplate(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    page.getByRole('button', { name: '下载模板 JSON（原创模板 · 非真题）' }).click(),
  ])
  const templatePath = path.join(SCRATCH, `template-${Date.now()}.json`)
  await download.saveAs(templatePath)
  return templatePath
}

async function setImportFiles(page, jsonPath, audioNames) {
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles(jsonPath)
  await page.locator('input[type="file"][multiple]').setInputFiles(
    audioNames.map((name) => path.join(AUDIOS, name)),
  )
}

test('import → first-launch blob audio → answer → reload resume, template never official', async ({ page, context }) => {
  test.setTimeout(300_000)
  await openImportAccordion(page)

  // 1) 模板下载 + 原创合成标识。
  const templatePath = await downloadTemplate(page)
  const template = JSON.parse(fs.readFileSync(templatePath, 'utf8'))
  const readme = Array.isArray(template.readme) ? template.readme.join('\n') : String(template.readme ?? '')
  expect(readme).toContain('原创合成样板')
  expect(readme).toContain('非真题')
  expect(template.requiredAudioFiles).toEqual(['L1', 'L2', 'L3', 'L4'])

  // 2) 导入：模板 JSON + 4 段合成音频（public part1–4 改名 L1–L4）。
  await setImportFiles(page, templatePath, [
    'L1-listening-track.m4a', 'L2-listening-track.m4a', 'L3-listening-track.m4a', 'L4-listening-track.m4a',
  ])
  await page.getByRole('button', { name: '校验并导入' }).click()

  // 首导入必须直接带着已持久化的 blob 音频打开 runner（不要求手动重开）。
  await page.getByRole('heading', { name: '机考模考' }).waitFor({ timeout: 60_000 })
  await page.getByText(/local authorized import/).first().waitFor()
  // 模板导入必须在标题里明示原创模板·非真题（不冒充官方卷）。
  await page.getByText(/原创模板 · 非真题/).first().waitFor()

  // 3) 练习模式 + 声音检查 → 开考。
  await page.getByRole('radio', { name: /练习模式/ }).check()
  const soundCheck = page.getByRole('button', { name: 'Play sound check' })
  await soundCheck.waitFor()
  await soundCheck.click()
  await page.getByRole('button', { name: 'I hear it — confirm' }).waitFor({ state: 'visible' })
  await page.getByRole('button', { name: 'I hear it — confirm' }).click({ timeout: 30_000 })
  await page.getByRole('button', { name: '开始考试' }).click()
  await page.locator('.exam-runner[data-stage="listening"]').waitFor({ timeout: 20_000 })

  // 4) 播放的是 IndexedDB blob，且 currentTime 真实推进。
  await page.getByText('Playing Part 1').waitFor({ timeout: 30_000 })
  const src = await page.locator('audio[aria-label="Listening playback"]').getAttribute('src')
  expect(src.startsWith('blob:')).toBe(true)
  await page.waitForFunction(() => {
    const el = document.querySelector('audio[aria-label="Listening playback"]')
    return el && el.currentTime > 0.5
  }, null, { timeout: 20_000 })
  const t0 = await page.locator('audio[aria-label="Listening playback"]').evaluate((el) => el.currentTime)
  await page.waitForTimeout(1200)
  const t1 = await page.locator('audio[aria-label="Listening playback"]').evaluate((el) => el.currentTime)
  expect(t1).toBeGreaterThan(t0)

  // 5) 作答后刷新：通过 IndexedDB 卷 + 快照恢复，音频仍是 blob 且作答保留。
  await page.getByLabel('Answer for question 1', { exact: true }).pressSequentially('Aldridge')
  await page.reload()
  await page.locator('.exam-runner[data-stage="listening"]').waitFor({ timeout: 30_000 })
  await page.getByText(/Playing Part/).first().waitFor({ timeout: 30_000 })
  const src2 = await page.locator('audio[aria-label="Listening playback"]').getAttribute('src')
  expect(src2.startsWith('blob:')).toBe(true)
  await page.waitForFunction(() => {
    const el = document.querySelector('audio[aria-label="Listening playback"]')
    return el && el.currentTime > 0.5
  }, null, { timeout: 20_000 })
  await expect(page.getByLabel('Answer for question 1', { exact: true })).toHaveValue('Aldridge')

  // 6) 模板绝不被当作官方卷：无 official-tier 存储键；bundled 样卷入口不受影响。
  await expectNoExternalCalls(context, 'import/resume flow')
  const storage = await page.evaluate(() => {
    const keys = []
    for (let i = 0; i < localStorage.length; i += 1) keys.push(localStorage.key(i))
    return keys
  })
  expect(storage.filter((k) => /official|verified|cambridge-imports/i.test(k))).toEqual([])
  // 持久化记录的标题必须带 local authorized import（即从未被视为官方卷）。
  // id 是内容摘要（fp-c<book>-t<test>-<digest>），用游标枚举全部记录。
  const recTitles = await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('irl-fullpaper-import', 1)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const tx = db.transaction('exams', 'readonly')
      const getAll = tx.objectStore('exams').getAll()
      getAll.onsuccess = () => { db.close(); resolve((getAll.result || []).map((r) => r.title || '')) }
      getAll.onerror = () => { db.close(); reject(getAll.error) }
    }
  }))
  expect(recTitles).toHaveLength(1)
  expect(recTitles[0]).toContain('local authorized import')
  expect(recTitles[0]).toContain('原创模板 · 非真题')
  expect(recTitles[0]).not.toContain('本地导入 · 未核验')
})

const L234 = ['L2-listening-track.m4a', 'L3-listening-track.m4a', 'L4-listening-track.m4a']
const rejectCases = [
  { name: 'broken JSON', json: () => path.join(AUDIOS, 'broken.json'), audios: ['L1-listening-track.m4a', 'L2-listening-track.m4a', 'L3-listening-track.m4a', 'L4-listening-track.m4a'], expectText: /JSON 解析失败/ },
  { name: 'corrupt audio', json: () => templatePath, audios: ['corrupt-L1.m4a', 'L2-listening-track.m4a', 'L3-listening-track.m4a', 'L4-listening-track.m4a'], expectText: /音频解码失败/ },
  { name: 'truncated audio 64 KiB (mdat beyond file)', json: () => templatePath, audios: ['trunc-L1-64k.m4a', ...L234], expectText: /音频文件不完整/ },
  { name: 'truncated audio 4 KiB', json: () => templatePath, audios: ['trunc-L1-4k.m4a', ...L234], expectText: /音频文件不完整/ },
  { name: 'missing audio part', json: () => templatePath, audios: L234, expectText: /Part 1 没有匹配到音频|请选择恰好 4 段音频/ },
  { name: 'unsupported audio type', json: () => templatePath, audios: ['broken-as-L1.txt', 'L2-listening-track.m4a', 'L3-listening-track.m4a', 'L4-listening-track.m4a'], expectText: /不支持的音频文件/ },
]

test.describe.configure({ mode: 'serial' })
let templatePath

test.beforeAll(async ({ browser }) => {
  // 先下载一次模板供各拒绝用例复用（同一 context 打开导入页并触发下载）。
  const context = await browser.newContext({ acceptDownloads: true })
  const page = await context.newPage()
  await openImportAccordion(page)
  templatePath = await downloadTemplate(page)
  fs.copyFileSync(templatePath, path.join(SCRATCH, 'template-latest.json'))
  fs.copyFileSync(path.join(AUDIOS, 'broken.json'), path.join(AUDIOS, 'broken-as-L1.txt'))
  await context.close()
})

for (const tc of rejectCases) {
  test(`rejects import: ${tc.name}`, async ({ page, context }) => {
    await openImportAccordion(page)
    await setImportFiles(page, tc.json(), tc.audios)
    await page.getByRole('button', { name: '校验并导入' }).click()
    await expect(page.locator('.fpi__error').first()).toContainText(tc.expectText, { timeout: 30_000 })
    // 被拒绝的导入绝不能落库：C14 T1 槽位仍是"未导入"，runner 未被打开。
    await expect(page.getByText('C14 T1 · 未导入')).toBeVisible()
    await expect(page.getByRole('heading', { name: '机考模考' })).toHaveCount(0)
    // bundled 样卷入口不受导入流程影响（在有导入尝试但被拒的首页上验证）。
    await expect(page.getByTestId('fex-start-full')).toBeEnabled()
    await expect(page.getByTestId('fex-start-quick')).toBeEnabled()
    await expect(page.getByTestId('fex-disclaimer')).toContainText('100% 原创合成样卷')
    await expectNoExternalCalls(context, `reject: ${tc.name}`)
  })
}

// 错误恢复：截断音频被明确拒绝后，同一页面换上完整音频即可成功导入并直接打开 runner。
test('recovers from a rejected truncated import on the same page', async ({ page, context }) => {
  await openImportAccordion(page)
  await setImportFiles(page, templatePath, ['trunc-L1-64k.m4a', ...L234])
  await page.getByRole('button', { name: '校验并导入' }).click()
  await expect(page.locator('.fpi__error').first()).toContainText(/音频文件不完整/, { timeout: 30_000 })
  await expect(page.getByText('C14 T1 · 未导入')).toBeVisible()
  await setImportFiles(page, templatePath, ['L1-listening-track.m4a', ...L234])
  await page.getByRole('button', { name: '校验并导入' }).click()
  await page.getByRole('heading', { name: '机考模考' }).waitFor({ timeout: 60_000 })
  await page.getByText(/local authorized import/).first().waitFor()
  await expectNoExternalCalls(context, 'recovery import')
})
