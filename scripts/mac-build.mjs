import { build } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = process.argv[2]
if (!dir) throw Error('Missing output directory')
const outDir = resolve(dir)
const repoRoot = fileURLToPath(new URL('..', import.meta.url))

await build({
  configFile: false,
  base: './',
  plugins: [react(), tailwind()],
  build: {
    outDir,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false, format: 'iife' } },
  },
})

const html = join(outDir, 'index.html')
writeFileSync(
  html,
  readFileSync(html, 'utf8')
    .replace('type="module" crossorigin', 'defer')
    .replaceAll(' crossorigin', ''),
)

function readPlistString(plistXml, key) {
  const match = plistXml.match(new RegExp(`<key>${key}<\\/key>\\s*<string>([^<]*)<\\/string>`))
  return match ? match[1].trim() : ''
}

function runGit(args) {
  try {
    return execFileSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

function sha256Buffer(data) {
  return createHash('sha256').update(data).digest('hex')
}

function collectFiles(rootDir, currentDir = rootDir, acc = []) {
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = join(currentDir, entry.name)
    if (entry.isDirectory()) {
      collectFiles(rootDir, fullPath, acc)
    } else if (entry.isFile()) {
      const rel = relative(rootDir, fullPath).split(sep).join('/')
      if (rel === 'build-info.json') continue
      acc.push({ rel, fullPath })
    }
  }
  return acc
}

const plistPath = join(repoRoot, 'macos', 'Info.plist')
const plistXml = existsSync(plistPath) ? readFileSync(plistPath, 'utf8') : ''
const version = readPlistString(plistXml, 'CFBundleShortVersionString')
const buildNumber = readPlistString(plistXml, 'CFBundleVersion')
const gitCommit = runGit(['rev-parse', 'HEAD']) || 'unknown'
const gitShort = runGit(['rev-parse', '--short', 'HEAD']) || 'unknown'
const gitDirty = runGit(['status', '--porcelain']).length > 0

const fileEntries = collectFiles(outDir).sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
const files = {}
for (const { rel, fullPath } of fileEntries) {
  files[rel] = sha256Buffer(readFileSync(fullPath))
}
const digestInput = Object.entries(files).map(([rel, hash]) => `${rel}:${hash}\n`).join('')
const bundleDigest = sha256Buffer(Buffer.from(digestInput, 'utf8'))

const buildInfo = {
  version,
  build: buildNumber,
  gitCommit,
  gitShort,
  gitDirty,
  builtAt: new Date().toISOString(),
  files,
  bundleDigest,
}
const manifestJson = `${JSON.stringify(buildInfo, null, 2)}\n`

writeFileSync(join(outDir, 'build-info.json'), manifestJson, 'utf8')
if (basename(outDir) === 'web' && existsSync(dirname(outDir))) {
  writeFileSync(join(dirname(outDir), 'build-info.json'), manifestJson, 'utf8')
}
