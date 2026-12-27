import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// QH historical-release 独立回归配置（VERSION FREEZE STEP 4）。
// 与默认 playwright.config.js 及 continuous-release 配置完全隔离：
// 独立回环端口 5391、独立生产构建（vite build → job build/ → vite preview）、
// 静音无头 Chrome、禁 DNS 解析非回环主机（阻断全部非 loopback 流量）。
// 用法：
//   node_modules/.bin/playwright test --config e2e/historical-release.config.js
//   QH_PRIOR=1 同配置跑历史套件 ielts/mock/dictation-lab。
const PORT = Number(process.env.QH_PORT || 5391)
const JOB = process.env.QH_JOB_DIR || path.join(os.tmpdir(), 'ielts-release-QH')
const REPO_ROOT = path.resolve(import.meta.dirname, '..')
const PRIOR = Boolean(process.env.QH_PRIOR)

function findBrowser() {
  if (process.env.QH_CHROMIUM) return process.env.QH_CHROMIUM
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
  testDir: '.',
  testMatch: PRIOR ? /(^|\/)(ielts|mock|dictation-lab)\.spec\.js/ : /historical-release\.spec\.js/,
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  outputDir: path.join(JOB, 'test-results'),
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    baseURL: `http://localhost:${PORT}`,
    actionTimeout: 8_000,
    navigationTimeout: 20_000,
    launchOptions: {
      executablePath,
      args: [
        '--mute-audio',
        '--autoplay-policy=no-user-gesture-required',
        // 只允许回环：解析任何非本机主机名都失败，阻断全部非 loopback 流量。
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
      ],
    },
    contextOptions: { serviceWorkers: 'block' },
    trace: 'retain-on-failure',
  },
  webServer: {
    // 直接用 node 执行 vite.js，避免 Windows 上 node_modules/.bin shell 包装不可执行。
    command: `${process.execPath} ${JSON.stringify(path.join(REPO_ROOT, 'node_modules/vite/bin/vite.js'))} preview --outDir ${JSON.stringify(JOB + '/build')} --port ${PORT} --strictPort`,
    cwd: REPO_ROOT,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
})
