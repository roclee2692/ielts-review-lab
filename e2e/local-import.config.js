import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// ZCam local-import 验收配置：只跑 e2e/local-import.spec.js，走生产构建
// （scratch dist，由环境变量 ZCAM_DIST 指定），独立回环端口、静音 Chrome、
// 无重试。与 continuous-release / 默认 playwright 配置完全隔离。
// 用法：PATH 指向 node 24 后
//   ZCAM_DIST=/path/to/dist node_modules/.bin/playwright test --config e2e/local-import.config.js
// 夹具由 spec 在测试内即时生成（public 合成音频改名/派生截断样本）到
// ZCAM_AUDIOS（默认系统临时目录），无需预先手工准备。
const PORT = Number(process.env.ZCAM_PORT || 5388)
const DIST = process.env.ZCAM_DIST || path.join(os.tmpdir(), 'ielts-release-ZCam', 'dist')
const OUTPUT_DIR = process.env.ZCAM_OUTPUT_DIR || path.join(os.tmpdir(), 'ielts-release-ZCam', 'test-results')

const REPO_ROOT = path.resolve(import.meta.dirname, '..')

// 只探测本机已有内核（Chromium for Testing 缓存 → 已装 Chrome），不做任何下载安装。
// M4A(AAC) 真实解码需要 Chrome 系内核，开源 Chromium 不带 AAC 解码器。
function findBrowser() {
  if (process.env.ZCAM_CHROMIUM) return process.env.ZCAM_CHROMIUM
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

export default defineConfig({
  testDir: '.',
  testMatch: /local-import\.spec\.js/,
  timeout: 240_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  outputDir: OUTPUT_DIR,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    baseURL: `http://localhost:${PORT}`,
    actionTimeout: 12_000,
    navigationTimeout: 25_000,
    launchOptions: {
      executablePath: findBrowser(),
      args: [
        '--mute-audio',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
    contextOptions: { serviceWorkers: 'block' },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `${process.execPath} ${JSON.stringify(path.join(REPO_ROOT, 'node_modules/vite/bin/vite.js'))} preview --outDir ${JSON.stringify(DIST)} --port ${PORT} --strictPort`,
    cwd: REPO_ROOT,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 90_000,
  },
})
