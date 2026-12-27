#!/usr/bin/env node
// Automated sanity scan of the offline voice pack (machine QA proxy only; it
// cannot replace human blind listening). Flags clips that are too short/long,
// nearly silent, or suspiciously quiet, and checks index/clip consistency.
//
// Usage:
//   node scripts/qa-audio-scan.mjs [--dir voices-v1] [--out docs/qa/audio-scan-report.json] [--concurrency 8] [--limit N]
//
// Requires ffprobe and ffmpeg in PATH.

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

const run = promisify(execFile)
const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const index = args.indexOf(name)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}
const dir = resolve(arg('--dir', join(os.homedir(), 'Library', 'Application Support', 'IELTS Review Lab', 'voices-v1')))
const out = resolve(arg('--out', join(repo, 'docs', 'qa', 'audio-scan-report.json')))
const concurrency = Math.max(1, Number(arg('--concurrency', '8')) || 8)
const limit = Number(arg('--limit', '0')) || 0

const THRESHOLDS = { minDuration: 0.25, maxDuration: 6, longFormMaxDuration: 12, tinyBytes: 1500, silentDb: -40, quietDb: -32 }
// Phone/number keys and multi-word sentence keys are legitimately longer than single words.
const isLongForm = key => /^\d/.test(key) || key.trim().split(/\s+/).length >= 5

async function scanClip(file, key) {
  const bytes = statSync(file).size
  const reasons = []
  if (bytes < THRESHOLDS.tinyBytes) reasons.push('tiny')
  let duration = null
  let maxVolume = null
  let meanVolume = null
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeout: 15000 })
    duration = Number.parseFloat(String(stdout).trim())
  } catch {
    reasons.push('probe-failed')
  }
  try {
    const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 20000 })
    const max = String(stderr).match(/max_volume:\s*(-?[\d.]+) dB/)
    const mean = String(stderr).match(/mean_volume:\s*(-?[\d.]+) dB/)
    if (max) maxVolume = Number(max[1])
    if (mean) meanVolume = Number(mean[1])
  } catch {
    reasons.push('decode-failed')
  }
  if (Number.isFinite(duration)) {
    const maxDuration = isLongForm(key) ? THRESHOLDS.longFormMaxDuration : THRESHOLDS.maxDuration
    if (duration < THRESHOLDS.minDuration) reasons.push('too-short')
    if (duration > maxDuration) reasons.push('too-long')
  }
  if (maxVolume != null && maxVolume < THRESHOLDS.silentDb) reasons.push('silent')
  else if (meanVolume != null && meanVolume < THRESHOLDS.quietDb) reasons.push('quiet')
  return { file: basename(file), bytes, duration, maxVolume, meanVolume, reasons }
}

async function main() {
  const indexFile = join(dir, 'index.json')
  if (!existsSync(indexFile)) throw new Error(`index.json not found in ${dir}`)
  const index = JSON.parse(readFileSync(indexFile, 'utf8'))
  const files = new Set(readdirSync(dir).filter(name => name.endsWith('.mp3')))
  const regions = ['US', 'GB', 'AU']
  const missing = []
  const expected = []
  for (const [key, code] of Object.entries(index)) {
    for (const region of regions) {
      const name = `${code}-${region}.mp3`
      if (!files.has(name)) missing.push({ key, region, file: name })
      else expected.push({ key, region, file: join(dir, name) })
    }
  }
  const expectedNames = new Set(expected.map(item => item.file.split('/').pop()))
  const orphans = [...files].filter(name => !expectedNames.has(name))
  const queue = limit ? expected.slice(0, limit) : expected
  const results = []
  let cursor = 0
  async function worker() {
    while (cursor < queue.length) {
      const item = queue[cursor++]
      const scan = await scanClip(item.file, item.key)
      results.push({ key: item.key, region: item.region, ...scan })
      if (results.length % 500 === 0) process.stderr.write(`scanned ${results.length}/${queue.length}\n`)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  const flagged = results.filter(item => item.reasons.length > 0)
  const durations = results.map(item => item.duration).filter(Number.isFinite).sort((a, b) => a - b)
  const quantile = q => (durations.length ? durations[Math.min(durations.length - 1, Math.floor(q * durations.length))] : null)
  const byReason = {}
  for (const item of flagged) for (const reason of item.reasons) byReason[reason] = (byReason[reason] || 0) + 1
  const byRegion = Object.fromEntries(regions.map(region => [region, results.filter(item => item.region === region).length]))
  const report = {
    generatedAt: new Date().toISOString(),
    dir,
    indexKeys: Object.keys(index).length,
    clipsOnDisk: files.size,
    expectedClips: Object.keys(index).length * regions.length,
    scanned: results.length,
    limited: !!limit,
    missing,
    orphans,
    thresholds: THRESHOLDS,
    duration: { min: durations[0] ?? null, p50: quantile(0.5), p95: quantile(0.95), max: durations.at(-1) ?? null },
    byRegion,
    flaggedCount: flagged.length,
    byReason,
    flagged: flagged.slice(0, 500),
  }
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ ...report, flagged: `${flagged.length} items (see ${out})` }, null, 2))
  if (missing.length || flagged.length) process.exitCode = 2
}

main().catch(error => { console.error(error.message || error); process.exit(1) })
