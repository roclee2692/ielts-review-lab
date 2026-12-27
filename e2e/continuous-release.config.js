import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// Q1 continuous-release 独立本地验收配置：只跑 e2e/continuous-release.spec.js。
// 与默认 playwright.config.js 及 relay 配置完全隔离：独立回环端口、全新临时输出目录、
// 静音 Chrome、无重试、不使用 localStorage.clear 兜底。
// 用法：PATH 指向 node 24 后
//   node_modules/.bin/playwright test --config e2e/continuous-release.config.js
const PORT = Number(process.env.CR_PORT || 5321)
const JOB = process.env.CR_JOB_DIR || path.join(os.tmpdir(), 'ielts-release-Q1')

// 只探测本机已有内核（Chromium for Testing 缓存 → 已装 Chrome），不做任何下载安装。
// M4A(AAC) 真实解码需要 Chrome 系内核，开源 Chromium 不带 AAC 解码器。
function findBrowser() {
  if (process.env.CR_CHROMIUM) return process.env.CR_CHROMIUM
  // 跨平台探测：macOS 保持原有缓存/安装路径优先级不变，补充 Linux/Windows 路径。
  const home = os.homedir()
  const caches = process.platform === 'darwin'
    ? [path.join(home, 'Library', 'Caches', 'ms-playwright')]
    : process.platform === 'win32'
      ? [path.join(home, 'AppData', 'Local', 'ms-playwright')]
      : [path.join(home, '.cache', 'ms-playwright')]
  const revisions = []
  for (const cache of caches) {
    try {
      revisions.push(...fs.readdirSync(cache)
        .filter(name => /^chromium-\d+$/.test(name))
        .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
        .map(revision => ({ cache, revision })))
    } catch { /* 缓存不存在则继续探测已安装 Chrome */ }
  }
  for (const { cache, revision } of revisions) {
    const candidates = process.platform === 'darwin'
      ? ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64'].map(arch => path.join(cache, revision, arch,
          'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'))
      : process.platform === 'win32'
        ? ['chrome-win', 'chrome-win64'].map(dir => path.join(cache, revision, dir, 'chrome.exe'))
        : ['chrome-linux', 'chrome-linux64'].map(dir => path.join(cache, revision, dir, 'chrome'))
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate
    }
  }
  const installed = process.platform === 'darwin'
    ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    : process.platform === 'win32'
      ? [path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
         path.join(process.env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'Application', 'chrome.exe')]
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  for (const candidate of installed) {
    if (fs.existsSync(candidate)) return candidate
  }
  return undefined
}

const executablePath = findBrowser()

export default defineConfig({
  testDir: '.', // 相对本配置文件所在目录（e2e/），匹配下方 continuous-release.spec.js
  testMatch: /continuous-release\.spec\.js/,
  timeout: 240_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  outputDir: process.env.CR_OUTPUT_DIR || path.join(JOB, 'test-results'),
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    baseURL: `http://localhost:${PORT}`,
    actionTimeout: 12_000,
    navigationTimeout: 25_000,
    launchOptions: {
      executablePath,
      args: [
        '--mute-audio',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
    contextOptions: { serviceWorkers: 'block' },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 90_000,
  },
})
