import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

// ZType · 写作打字可靠性验收：每次运行都用当前源码现场构建（vite build 到本任务
// scratch 的 outDir），再用本地 vite preview 在独立回环端口 5428 提供服务。
// 绝不引用任何 /private 下的历史 QA/dist（旧批次曾因此测到不可变的旧构建产物），
// 也不触碰 5188 用户 dev server 与 5199/旧 scratch。服务脚本在配置加载时生成到
// scratch，构建产物清单（index.html 里实际的 module script 文件名）供 spec 内
// 逐一核对「服务的就是你刚构建的那个 bundle」。
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.WT_PORT || 5428)
// 便携唯一 scratch：默认用 os.tmpdir 下「本次运行专属」的新目录（时间戳+pid），
// 绝不指向 /private 下的历史 QA/任务目录，也绝不 fs.rmSync 任何已存在目录。
// 通过 WT_JOB_DIR 与 spec 共享（config 是唯一事实源，spec 只读该 env）。
const JOB = process.env.WT_JOB_DIR
  || path.join(os.tmpdir(), `ielts-writing-typing-${Date.now().toString(36)}-${process.pid}`)
process.env.WT_JOB_DIR = JOB
const DIST = path.join(JOB, 'dist')

function findBrowser() {
  if (process.env.WT_CHROMIUM) return process.env.WT_CHROMIUM
  const cache = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
  try {
    const revisions = fs.readdirSync(cache)
      .filter(name => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    for (const revision of revisions) {
      for (const arch of ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64']) {
        const candidate = path.join(cache, revision, arch,
          'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
        if (fs.existsSync(candidate)) return candidate
      }
    }
  } catch { /* fall through */ }
  return undefined
}

// 配置加载时同步构建：失败立即中断整次运行，绝不拿旧产物凑数。
// JOB 是本次运行新建的唯一目录（见上），dist 直接落空目录，不做任何 rmSync。
fs.mkdirSync(JOB, { recursive: true })
execFileSync(path.join(REPO, 'node_modules', '.bin', 'vite'), [
  'build', '--outDir', DIST, '--emptyOutDir',
], { cwd: REPO, stdio: 'inherit' })
const builtHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
const builtScriptName = (builtHtml.match(/<script[^>]+src="\/?([^"]+\.js)"/)?.[1] ?? '')
  .split('/').pop()
if (!builtScriptName) throw new Error('built index.html has no module script')
fs.writeFileSync(path.join(JOB, 'built-manifest.json'), JSON.stringify({
  builtScriptName, builtAt: new Date().toISOString(),
}, null, 2))

// 用 vite CLI 提供已构建产物的静态服务（SPA fallback 自带），cwd 固定仓库根。
const SERVE_COMMAND = [
  path.join(REPO, 'node_modules', '.bin', 'vite'), 'preview',
  '--outDir', DIST, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1',
]

export default defineConfig({
  testDir: '.',
  testMatch: /writing-typing\.spec\.js/,
  timeout: 240_000,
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
    actionTimeout: 12_000,
    navigationTimeout: 25_000,
    launchOptions: {
      executablePath: findBrowser(),
      args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
    },
    contextOptions: { serviceWorkers: 'block' },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: SERVE_COMMAND.join(' '),
    url: `http://localhost:${PORT}/ielts/exam`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
