#!/usr/bin/env node
/**
 * verify-full-duration.mjs — 真实时钟整卷模考验收（只读验收脚本，不改任何应用状态）。
 *
 * 用法（精确命令，无需任何安装）：
 *   cd <repo>
 *   node scripts/verify-full-duration.mjs <已构建目录> [--progress-dir <目录>] [--check-only] [--port 4179]
 *
 *   <已构建目录> 必须是已经 `vite build --outDir <dir>` 产出的专用目录（含 index.html 与
 *   ielts-exam/full/part1.m4a 等本地音频）。脚本只以 `vite preview` 提供该目录，绝不重新构建。
 *
 * 行为：
 *   - Playwright + 本机已安装 Chrome（channel:'chrome'）headless、--mute-audio、全新隔离
 *     userDataDir；拦截并中止一切非本机（127.0.0.1/localhost）请求，纯本地运行。
 *   - 真实导航：/ielts → 可见「完整模考」CTA → fex-start-full → 试音确认 → 严格模式开考。
 *   - 无变速、无 seek、无跳段、无模拟时钟、无可见性干扰：全部用真实墙钟等待。
 *   - --check-only：根页 → 完整模考开考 → 听力 Part1 音频真实推进（currentTime 增长、
 *     playbackRate===1）→ 经 UI 作答 Part1 第 1 题 → 30 秒内退出。
 *   - 完整模式：四部分听力逐部分经 UI 答至少 1 题 → 自然等 120s 检查期进入阅读 → 每篇
 *     至少 1 题 + 打旗标 + 刷新验证倒计时保留 → 自然等 60min 进入写作 → UI 输入合成
 *     150/250+ 词、任务切换与刷新保留 → 自然等 60min 自动交卷 → 校验成绩归档唯一。
 *   - 进度 JSON：先立即写入 --progress-dir/verify-full-duration-progress.json，之后每分钟
 *     至多更新一次（阶段变更/错误立即落盘）。
 *   - 所有状态只经 UI 触发；只读 evaluate 用于校验，绝不代写 localStorage。
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REVIEW_SECONDS_TOLERANCE = 60
const PROGRESS_WRITE_INTERVAL_MS = 60_000

// ---- 时钟解析与启动自检（纯函数，无任何副作用，必须在参数/文件/浏览器副作用之前通过）----
// 产品 fmtClock：>=3600s 输出 h:mm:ss，否则 mm:ss。整串锚定：先 trim，两段为 分:秒、
// 三段为 时:分:秒；后续段必须恰好两位且 <60，首段可为任意位数非负整数；其余一律抛错。
function parseClockSeconds(text) {
  if (typeof text !== 'string') throw new Error(`invalid clock value: ${String(text)}`)
  const t = text.trim()
  let m = /^(\d+):(\d{2}):(\d{2})$/.exec(t)
  if (m) {
    const h = Number(m[1])
    const min = Number(m[2])
    const sec = Number(m[3])
    if (min > 59 || sec > 59) throw new Error(`invalid clock value: ${text}`)
    return h * 3600 + min * 60 + sec
  }
  m = /^(\d+):(\d{2})$/.exec(t)
  if (m) {
    const min = Number(m[1])
    const sec = Number(m[2])
    if (sec > 59) throw new Error(`invalid clock value: ${text}`)
    return min * 60 + sec
  }
  throw new Error(`invalid clock value: ${text}`)
}
function assertClock(input, expected) {
  const actual = parseClockSeconds(input)
  if (actual !== expected) {
    throw new Error(`clock parser self-test failed: ${JSON.stringify(input)} -> ${actual}, expected ${expected}`)
  }
}
function assertClockInvalid(input) {
  let threw = false
  try { parseClockSeconds(input) } catch { threw = true }
  if (!threw) throw new Error(`clock parser self-test failed: ${JSON.stringify(input)} should be invalid`)
}
assertClock('1:00:00', 3600)
assertClock('59:59', 3599)
assertClock('00:00', 0)
assertClock('1:02:03', 3723)
assertClock('02:08', 128)
assertClock(' 1:00:00 ', 3600)
assertClock(' 59:59 ', 3599)
for (const bad of ['1:60:01', '01:99', 'junk', '', '   ', '1:60', '1:00:60', '1:2', '1:02:3', '-1:00', '1:00:00:00', '1 :00', '1:00 abc']) {
  assertClockInvalid(bad)
}
assertClockInvalid(null)
assertClockInvalid(undefined)
assertClockInvalid(3600)

// ---- 参数 ----
const argv = process.argv.slice(2)
const flags = { checkOnly: false, progressDir: '', port: 4179 }
const positional = []
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i]
  if (a === '--check-only') flags.checkOnly = true
  else if (a === '--progress-dir') flags.progressDir = argv[++i] ?? ''
  else if (a === '--port') flags.port = Number(argv[++i]) || flags.port
  else if (!a.startsWith('--')) positional.push(a)
}
const builtDir = path.resolve(positional[0] ?? '')
if (!flags.progressDir) flags.progressDir = process.env.VERIFY_PROGRESS_DIR || path.join(path.dirname(builtDir), 'verify-progress')

function fail(msg) {
  console.error(`[verify-full-duration] ${msg}`)
  process.exit(2)
}
if (!fs.existsSync(path.join(builtDir, 'index.html'))) fail(`built dir has no index.html: ${builtDir}`)
for (const f of ['ielts-exam/device-check.m4a', 'ielts-exam/full/part1.m4a']) {
  if (!fs.existsSync(path.join(builtDir, f))) fail(`built dir missing local audio asset: ${f}`)
}
fs.mkdirSync(flags.progressDir, { recursive: true })

// ---- 进度 JSON ----
const progressPath = path.join(flags.progressDir, 'verify-full-duration-progress.json')
const progress = {
  script: 'verify-full-duration',
  mode: flags.checkOnly ? 'check-only' : 'full',
  builtDir,
  startedAt: new Date().toISOString(),
  updatedAt: null,
  stage: 'starting',
  checkpoints: [],
  errors: [],
  done: false,
  ok: null,
}
let lastProgressWrite = 0
function writeProgress(force = false) {
  const now = Date.now()
  // 磁盘写入限频：初始/错误/收尾强制，其余至多每分钟一次（心跳定时器保证长等待期间刷新）。
  if (!force && now - lastProgressWrite < PROGRESS_WRITE_INTERVAL_MS) return
  lastProgressWrite = now
  progress.updatedAt = new Date().toISOString()
  try {
    fs.writeFileSync(progressPath, `${JSON.stringify(progress, null, 1)}\n`)
  } catch (err) {
    console.error(`[verify-full-duration] progress write failed: ${err?.message ?? err}`)
  }
}
function checkpoint(stage, note) {
  progress.stage = stage
  progress.checkpoints.push({ stage, at: new Date().toISOString(), ...(note ? { note } : {}) })
  console.log(`[stage] ${stage}${note ? ` — ${note}` : ''}`)
  writeProgress(false) // 阶段检查点入册；落盘由每分钟心跳限频
}
function recordError(err) {
  const entry = { at: new Date().toISOString(), message: String(err?.message ?? err) }
  progress.errors.push(entry)
  console.error(`[error] ${entry.message}`)
  writeProgress(true)
}
// 长时间真实等待期间的心跳：每分钟整强制刷新一次进度文件
const heartbeat = setInterval(() => writeProgress(true), PROGRESS_WRITE_INTERVAL_MS)
heartbeat.unref?.()

// ---- vite preview（只serve已构建目录）----
let previewProc = null
async function startPreview() {
  previewProc = spawn(process.execPath, [
    path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
    'preview', '--outDir', builtDir, '--port', String(flags.port),
    '--strictPort', '--host', '127.0.0.1',
  ], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
  previewProc.stdout.on('data', () => {})
  previewProc.stderr.on('data', d => console.error(`[vite-preview] ${String(d).trim()}`))
  const base = `http://127.0.0.1:${flags.port}`
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (previewProc.exitCode != null) fail('vite preview exited prematurely')
    const ok = await new Promise(resolve => {
      const req = http.get(`${base}/ielts`, res => { res.resume(); resolve(res.statusCode < 500) })
      req.on('error', () => resolve(false))
      req.setTimeout(1500, () => { req.destroy(); resolve(false) })
    })
    if (ok) return base
    await sleep(400)
  }
  fail('vite preview did not become ready in 30s')
}

// ---- 浏览器与守卫 ----
function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }
async function waitUntil(fn, { timeout, interval = 500, label }) {
  const deadline = Date.now() + timeout
  let lastErr = null
  while (Date.now() < deadline) {
    try {
      const v = await fn()
      if (v) return v
    } catch (err) { lastErr = err }
    await sleep(interval)
  }
  throw new Error(`timeout after ${Math.round(timeout / 1000)}s waiting for ${label}${lastErr ? ` (last: ${lastErr.message})` : ''}`)
}
async function audioState(page) {
  return page.evaluate(() => {
    const a = document.querySelector('audio[aria-label="Listening playback"]')
    if (!a) return null
    return { t: a.currentTime, rate: a.playbackRate, paused: a.paused, ended: a.ended }
  })
}
// 听力采样：主音频状态 + 正在播放的 Part 指示（跨四段音频源按 Part 分段基线校验连续性）。
async function listeningSample(page) {
  return page.evaluate(() => {
    const a = document.querySelector('audio[aria-label="Listening playback"]')
    if (!a) return null
    const partText = document.querySelector('.cxl-player-part')?.textContent ?? ''
    const m = partText.match(/Part (\d+)/)
    return { part: m ? Number(m[1]) : 0, t: a.currentTime, rate: a.playbackRate, paused: a.paused }
  })
}
async function answerFirstInScope(scope) {
  // 优先填空文本框（gap 等），其次单选，兼容 select 下拉；全部走真实 UI 事件。
  const textInput = scope.locator('input.cxl-input, input.rx-input').first()
  if (await textInput.count()) {
    const tag = await textInput.evaluate(el => el.tagName.toLowerCase())
    if (tag === 'input') { await textInput.fill('coastline'); return 'text' }
    await textInput.selectOption({ index: 1 }); return 'select'
  }
  const radio = scope.locator('label input[type="radio"]').first()
  if (await radio.count()) { await radio.check(); return 'radio' }
  throw new Error('no answerable control found in scope')
}
async function remainingSeconds(page) {
  const text = await page.locator('.exam-timer').innerText()
  return parseClockSeconds(text)
}
async function ensureLockOwned(page) {
  // 刷新后另一窗口锁心跳未过期时出现只读遮罩：点可见的「接管考试」继续。
  const takeover = page.getByRole('button', { name: '接管考试' })
  if (await takeover.isVisible().catch(() => false)) await takeover.click()
}

// ---- 主流程 ----
const startedMs = Date.now()
let exitCode = 0
let context = null
let previewBase = null
try {
  writeProgress(true) // 初始进度立即落盘
  previewBase = await startPreview()
  checkpoint('preview-ready', previewBase)

  const profileDir = path.join(flags.progressDir, `profile-${startedMs}`)
  // 浏览器选择：本机已装 Chrome → channel:'chrome'；否则用 ms-playwright 缓存里已装的
  // 完整 Chromium（按版本号取最高），全程不联网、不安装。
  const chromeInstalled = fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  const launchOptions = {
    headless: true,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
    viewport: { width: 1440, height: 900 },
  }
  if (chromeInstalled) {
    launchOptions.channel = 'chrome'
  } else {
    const cacheRoot = path.join(process.env.HOME ?? '', 'Library', 'Caches', 'ms-playwright')
    const candidates = fs.existsSync(cacheRoot)
      ? fs.readdirSync(cacheRoot)
          .filter(n => /^chromium-\d+$/.test(n))
          .map(n => ({ rev: Number(n.slice(9)), dir: path.join(cacheRoot, n) }))
          .sort((a, b) => b.rev - a.rev)
      : []
    const exe = candidates
      .map(c => path.join(c.dir, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'))
      .find(p => fs.existsSync(p))
    if (!exe) fail('no installed Chrome and no ms-playwright chromium found; refusing to download anything')
    launchOptions.executablePath = exe
  }
  context = await chromium.launchPersistentContext(profileDir, launchOptions)
  context.setDefaultTimeout(10_000)
  const origin = new URL(previewBase).origin
  await context.route('**/*', route => {
    const url = route.request().url()
    if (!/^https?:/i.test(url)) return route.continue() // data:/blob: 等本地资源放行
    const { hostname } = new URL(url)
    if (hostname === '127.0.0.1' || hostname === 'localhost') return route.continue()
    return route.abort() // 全量拦截一切外网请求
  })
  const page = context.pages()[0] ?? await context.newPage()
  page.on('pageerror', e => recordError(`pageerror: ${e.message}`))

  // 1. 真实导航：/ielts → 完整模考 CTA
  await page.goto(`${previewBase}/ielts`, { waitUntil: 'domcontentloaded' })
  const cta = page.getByRole('link', { name: /完整模考/ }).first()
  await waitUntil(() => cta.isVisible(), { timeout: 20_000, label: '完整模考 CTA on /ielts' })
  checkpoint('ielts-home-cta')
  await cta.click()
  await waitUntil(() => page.url().includes('/ielts/exam'), { timeout: 10_000, label: 'navigate to /ielts/exam' })
  await waitUntil(() => page.getByTestId('fex-home').isVisible(), { timeout: 15_000, label: 'fex-home' })

  // 2. 开考完整卷
  await page.getByTestId('fex-start-full').click()
  checkpoint('full-exam-preflight')
  await waitUntil(() => page.locator('.cxl-device-title').isVisible(), { timeout: 15_000, label: 'sound check panel' })
  await page.getByRole('button', { name: 'Play sound check' }).click()
  const confirmBtn = page.getByRole('button', { name: 'I hear it — confirm' })
  await waitUntil(() => confirmBtn.isEnabled(), { timeout: 15_000, label: 'sound check heard' })
  await confirmBtn.click()
  await page.getByRole('button', { name: '开始考试' }).click()
  await waitUntil(() => page.locator('.exam-runner[data-stage="listening"]').isVisible(), { timeout: 15_000, label: 'listening stage' })
  checkpoint('listening-started')

  // 3. 音频真实推进校验（真实时钟，两次采样；严禁 seek/变速）
  const s1 = await waitUntil(async () => {
    const st = await audioState(page)
    return st && !st.paused && st.t > 0.2 ? st : null
  }, { timeout: 20_000, label: 'listening audio started' })
  await sleep(3000)
  const s2 = await audioState(page)
  if (!s2 || s2.rate !== 1 || s2.t <= s1.t + 1.5) {
    throw new Error(`audio not advancing at real rate: ${JSON.stringify({ s1, s2 })}`)
  }
  await waitUntil(() => page.getByText('Playing Part 1').isVisible(), { timeout: 10_000, label: 'Playing Part 1 indicator' })
  checkpoint('listening-audio-advancing', `t ${s1.t.toFixed(1)}s -> ${s2.t.toFixed(1)}s, rate ${s2.rate}`)

  // 4. 经 UI 作答（check-only：Part 1 第 1 题即收尾）
  const part1Section = page.locator('.cxl-part')
  const how = await answerFirstInScope(part1Section)
  checkpoint('listening-part1-answered', `via ${how}`)
  await waitUntil(() => page.locator('.exam-saveerror').count().then(n => n === 0), { timeout: 5000, label: 'no save error' })

  if (flags.checkOnly) {
    progress.done = true
    progress.ok = true
    writeProgress(true)
    console.log('[done] check-only passed')
  } else {
    // ---- 完整模式 ----

    // 5. 听力四部分：逐部分经 UI 答至少 1 题；全程同速率、音频推进
    // 真实墙钟连续性监控：每 30s 采样一次；校验 rate 恒为 1，且同一段音频内推进量与真实
    // 墙钟间隔一致（比率 0.5–1.5），四段音频源切换时 currentTime 归零属预期，按 Part 重置基线。
    // 不 seek、不变速、不模拟时钟；违规记入 monitorErrors，检查期开始后统一判失败。
    const monitorErrors = []
    let prevSample = null
    let sampleCount = 0
    let switchCount = 0
    const audioMonitor = setInterval(async () => {
      try {
        const s = await listeningSample(page)
        if (!s || s.paused) return
        if (s.rate !== 1) throw new Error(`audio rate != 1 during listening (part ${s.part}, t=${s.t.toFixed(1)})`)
        if (prevSample && prevSample.part === s.part) {
          const wall = 30
          const ratio = (s.t - prevSample.t) / wall
          if (s.t < prevSample.t) throw new Error(`audio time went backwards within part ${s.part}: ${prevSample.t.toFixed(1)} -> ${s.t.toFixed(1)}`)
          if (ratio < 0.5 || ratio > 1.5) throw new Error(`audio not advancing at real rate in part ${s.part}: ratio=${ratio.toFixed(2)} (${prevSample.t.toFixed(1)} -> ${s.t.toFixed(1)} over 30s wall)`)
        } else if (prevSample) {
          switchCount += 1
        }
        prevSample = s
        sampleCount += 1
      } catch (err) {
        if (!monitorErrors.some(e => e.message === err.message)) monitorErrors.push({ at: new Date().toISOString(), message: err.message })
      }
    }, 30_000)
    audioMonitor.unref?.()

    const partsNav = page.locator('.cxl-nav-part')
    await waitUntil(() => partsNav.count().then(n => n >= 4), { timeout: 10_000, label: '4 listening parts' })
    for (let i = 1; i < 4; i += 1) {
      // 真实媒体推进到该 Part 才作答：等「Playing Part N」指示出现（严格模式无跳播、无快进）。
      await waitUntil(() => page.getByText(`Playing Part ${i + 1}`, { exact: true }).isVisible(), {
        timeout: 15 * 60_000, interval: 2000, label: `media reaches Part ${i + 1}`,
      })
      await partsNav.nth(i).click()
      const sec = page.locator('.cxl-part')
      const way = await answerFirstInScope(sec)
      const st = await audioState(page)
      if (!st || st.rate !== 1) throw new Error(`audio rate changed at part ${i + 1}: ${JSON.stringify(st)}`)
      checkpoint(`listening-part${i + 1}-answered`, `via ${way}, audio t=${st.t.toFixed(1)}s rate=${st.rate}`)
    }
    // 等音频自然播完（真实时钟，无跳段），随后是 120s 检查期（.cxl-review 倒计时必须真实递减）
    await waitUntil(() => page.locator('.cxl-review').isVisible(), {
      timeout: 40 * 60_000, interval: 5000, label: 'listening review timer (.cxl-review)',
    })
    const parseReview = (s) => {
      const m = String(s).trim().match(/(\d+:\d{2}(?::\d{2})?)\s*remaining\s*$/)
      if (!m) return NaN
      try { return parseClockSeconds(m[1]) } catch { return NaN }
    }
    const reviewLeft1 = parseReview(await page.locator('.cxl-review').innerText())
    await sleep(3000)
    const reviewLeft2 = parseReview(await page.locator('.cxl-review').innerText())
    if (!Number.isFinite(reviewLeft1) || !Number.isFinite(reviewLeft2) || reviewLeft2 >= reviewLeft1
      || reviewLeft1 > 120 + REVIEW_SECONDS_TOLERANCE) {
      throw new Error(`review countdown not real/decreasing: ${reviewLeft1}s -> ${reviewLeft2}s`)
    }
    clearInterval(audioMonitor)
    if (monitorErrors.length) throw new Error(`listening audio monitor failed: ${monitorErrors[0].message} (${monitorErrors.length} violation(s) across ${sampleCount} samples)`)
    checkpoint('listening-review-period', `review ~${reviewLeft1}s, monitor ${sampleCount} samples / ${switchCount} source switches, all rate=1`)
    progress.audioMonitor = { samples: sampleCount, partSwitches: switchCount, violations: 0 }
    await waitUntil(() => page.locator('.exam-runner[data-stage="reading"]').isVisible(), {
      timeout: 120_000 + REVIEW_SECONDS_TOLERANCE * 1000, interval: 1000, label: 'auto-advance to reading',
    })
    checkpoint('reading-started')

    // 6. 阅读：每篇至少 1 题、打旗标、刷新并验证倒计时保留
    const before = await remainingSeconds(page)
    const flagBtn = page.locator('.rx-flagbtn').first()
    await flagBtn.click()
    await waitUntil(() => page.locator('.rx-flagbtn[aria-pressed="true"]').count().then(n => n > 0), { timeout: 5000, label: 'flag set' })
    checkpoint('reading-flagged')
    const passagesNav = page.locator('.rx-partbtn')
    for (let i = 0; i < 3; i += 1) {
      await passagesNav.nth(i).click()
      const way = await answerFirstInScope(page.locator('.rx-questions'))
      checkpoint(`reading-passage${i + 1}-answered`, `via ${way}`)
    }
    await page.reload({ waitUntil: 'domcontentloaded' })
    await ensureLockOwned(page)
    await waitUntil(() => page.locator('.exam-runner[data-stage="reading"]').isVisible(), { timeout: 30_000, label: 'reading restored after reload' })
    // 恢复后落在上次浏览的篇目（可能是第 3 篇，而旗标打在第 1 篇）：先核实恢复的篇目索引，
    // 再回到第 1 篇断言旗标仍在，避免在错误篇目上校验导致误报。
    const partBtns = page.locator('.rx-partbtn')
    const partTotal = await partBtns.count()
    let savedPassageIdx = -1
    for (let i = 0; i < partTotal; i += 1) {
      if (await partBtns.nth(i).getAttribute('aria-current') === 'true') { savedPassageIdx = i; break }
    }
    if (savedPassageIdx < 0) throw new Error('no current reading passage after reload (saved index not verifiable)')
    await passagesNav.nth(0).click()
    await waitUntil(() => page.locator('.rx-flagbtn[aria-pressed="true"]').count().then(n => n > 0), { timeout: 10_000, label: 'flag retained on passage 1 after reload' })
    const after = await remainingSeconds(page)
    if (after > before || after <= 0) throw new Error(`countdown not retained after reload: before=${before}s after=${after}s`)
    checkpoint('reading-reload-verified', `restored passage index ${savedPassageIdx}, back to passage 1: flag retained, countdown ${before}s -> ${after}s`)

    // 7. 自然等 60min 阅读到时自动进入写作（真实墙钟，超时自动交卷链路由应用自持）
    await waitUntil(() => page.locator('.exam-runner[data-stage="writing"]').isVisible(), {
      timeout: 60 * 60_000 + 180_000, interval: 10_000, label: 'auto-advance to writing after 60min',
    })
    checkpoint('writing-started')

    // 8. 写作：合成/非私人文本 150/250+ 词仅经 UI 输入；任务切换；刷新保留
    const synthWords = (n) => Array.from({ length: n }, (_, i) =>
      ['harbour', 'coastline', 'region', 'survey', 'baseline', 'chart', 'figures', 'period'][i % 8]).join(' ')
    const textarea = page.locator('.exam-writing-textarea')
    await waitUntil(() => textarea.isVisible(), { timeout: 15_000, label: 'writing textarea' })
    const navBtns = page.locator('.exam-writing-navbtn')
    const task1Text = synthWords(170)
    const task2Text = synthWords(280)
    await textarea.fill(task1Text)
    await waitUntil(() => page.getByTestId('writing-word-count').getAttribute('data-met').then(v => v === 'true'), { timeout: 5000, label: 'task1 word count met' })
    // 实际草稿只在本地变量中比对，绝不写入日志/进度文件。
    const task1Draft = await textarea.inputValue()
    await navBtns.nth(1).click()
    await textarea.fill(task2Text)
    await waitUntil(() => page.getByTestId('writing-word-count').getAttribute('data-met').then(v => v === 'true'), { timeout: 5000, label: 'task2 word count met' })
    const task2Draft = await textarea.inputValue()
    checkpoint('writing-both-tasks-entered')
    await navBtns.nth(0).click()
    await waitUntil(() => textarea.inputValue().then(v => v === task1Draft), { timeout: 5000, label: 'task1 draft retained on switch' })
    const wBefore = await remainingSeconds(page)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await ensureLockOwned(page)
    await waitUntil(() => page.locator('.exam-runner[data-stage="writing"]').isVisible(), { timeout: 30_000, label: 'writing restored after reload' })
    const wAfter = await remainingSeconds(page)
    if (wAfter > wBefore || wAfter <= 0) throw new Error(`writing countdown not retained after reload: ${wBefore}s -> ${wAfter}s`)
    // 恢复后的活动任务可能是任一篇：逐篇经 UI 切换，核对两篇草稿原文均保留。
    await navBtns.nth(0).click()
    await waitUntil(() => textarea.inputValue().then(v => v === task1Draft), { timeout: 10_000, label: 'task1 draft retained after reload' })
    await navBtns.nth(1).click()
    await waitUntil(() => textarea.inputValue().then(v => v === task2Draft), { timeout: 10_000, label: 'task2 draft retained after reload' })
    checkpoint('writing-reload-verified', `countdown ${wBefore}s -> ${wAfter}s, both drafts retained`)

    // 9. 自然等 60min 写作到时自动交卷 → 结果页
    await waitUntil(() => page.locator('.exam-results').isVisible(), {
      timeout: 60 * 60_000 + 300_000, interval: 10_000, label: 'auto-submission and results after 60min',
    })
    checkpoint('results-shown')

    // 10. 成绩持久且唯一（只读 evaluate 校验，绝不代写状态）
    const archive = await page.evaluate(() => {
      const raw = localStorage.getItem('irl-exam-history-v1')
      const list = raw ? JSON.parse(raw) : []
      return {
        total: Array.isArray(list) ? list.length : -1,
        ids: Array.isArray(list) ? list.map(x => x.attemptId) : [],
        latest: Array.isArray(list) && list.length
          ? list.reduce((a, b) => ((b.submittedAt ?? 0) > (a.submittedAt ?? 0) ? b : a))
          : null,
      }
    })
    if (!archive.latest || archive.latest.examId !== 'original-coasts-01') {
      throw new Error(`results not archived for original-coasts-01: ${JSON.stringify({ total: archive.total, latestExamId: archive.latest?.examId })}`)
    }
    if (new Set(archive.ids).size !== archive.ids.length) throw new Error('duplicate attemptId in archive')
    // 阶段用时预算（真实墙钟验收）：阅读/写作各 60min 自动到时交卷，听力至少含 120s 检查期。
    const stageSeconds = archive.latest.results?.stageSeconds ?? {}
    const budgetFails = []
    if (!(stageSeconds.listening >= 120)) budgetFails.push(`listening=${stageSeconds.listening}s (need >= 120s review)`)
    if (!(stageSeconds.reading >= 3500 && stageSeconds.reading <= 3720)) budgetFails.push(`reading=${stageSeconds.reading}s (expect ~3600s)`)
    if (!(stageSeconds.writing >= 3500 && stageSeconds.writing <= 3900)) budgetFails.push(`writing=${stageSeconds.writing}s (expect ~3600s)`)
    if (budgetFails.length) throw new Error(`stage time budget out of range: ${budgetFails.join('; ')}`)
    checkpoint('results-archived-unique', `attemptId=${archive.latest.attemptId} total=${archive.total}`)
    // 摘要只保留数值与唯一 attemptId，不落任何作答内容/提交快照。
    const results = archive.latest.results ?? {}
    progress.summary = {
      attemptId: archive.latest.attemptId,
      listening: { correct: results.listening?.correct ?? -1, total: results.listening?.total ?? -1 },
      reading: { correct: results.reading?.correct ?? -1, total: results.reading?.total ?? -1 },
      writingTasks: Array.isArray(results.writing)
        ? results.writing.map(t => ({ task: t.taskNumber, words: t.words, minWords: t.minWords, met: t.met === true }))
        : [],
      stageSeconds,
    }
    progress.done = true
    progress.ok = true
    writeProgress(true)
    console.log('[done] full run passed')
  }
} catch (err) {
  recordError(err)
  progress.done = true
  progress.ok = false
  writeProgress(true)
  exitCode = 1
} finally {
  clearInterval(heartbeat)
  try { if (context) await context.close() } catch { /* 已尽力关闭 */ }
  if (previewProc && previewProc.exitCode == null) {
    previewProc.kill('SIGTERM')
    await sleep(300)
    if (previewProc.exitCode == null) previewProc.kill('SIGKILL')
  }
  writeProgress(true)
  console.log(`[exit] ${exitCode === 0 ? 'PASS' : 'FAIL'} — progress: ${progressPath}`)
}
process.exit(exitCode)
