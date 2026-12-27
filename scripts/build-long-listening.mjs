// 全长听力离线渲染脚本（本地 /usr/bin/say + ffmpeg，无网络、静音渲染，从不外放）。
//
// 用法：node scripts/build-long-listening.mjs
//   默认产物只写入 os.tmpdir() 下的一次性 scratch 目录；显式设置 OUTPUT_DIR=<目录> 才写入指定位置。
//
// 产物（默认仅写入 scratch，其余中间文件同在 scratch 内）：
//   - <OUT_DIR>/public/ielts-exam/full/part1..4.m4a   四个 Part 的拼接语音（AAC 单声道）
//   - <OUT_DIR>/longAudioManifest.js                  真实时长与题目 cue 区间
//
// 说话人音色：GB=Daniel / US=Samantha / AU=Karen；Announcer 使用 Daniel（GB）。
// 语速以 -r RATE_WPM 控制，目标全场 ~145 wpm，总时长 27–30 分钟。

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LONG_LISTENING_PARTS } from '../src/features/ielts/fullExam/longListening.js'

const pexec = promisify(execFile)

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..')
// 默认所有产物（音频 + manifest）只写入一次性 scratch 目录，绝不覆盖 public 与 src 下的正式文件；
// 仅当显式设置 OUTPUT_DIR 时才写入指定目录，由调用者自行承担覆盖风险。
const OUT_DIR = process.env.OUTPUT_DIR ? path.resolve(process.env.OUTPUT_DIR) : fs.mkdtempSync(path.join(os.tmpdir(), 'ielts-long-listening-'))
const PUBLIC_DIR = path.join(OUT_DIR, 'public', 'ielts-exam', 'full')
const MANIFEST_OUT = path.join(OUT_DIR, 'longAudioManifest.js')
const SCRATCH = path.join(OUT_DIR, 'work')

const SAMPLE_RATE = 22050
const BITRATE = '64k'
const VOICES = { GB: 'Daniel', US: 'Samantha', AU: 'Karen' }
// 语速以 -r RATE_WPM 控制。实测 MacinTalk 会把速率量化为档位：120–150 同档（实测 ~158 wpm），
// 95–105 为慢档（约慢 9%）。要达到实测 ~145 wpm 与全场 27–30 分钟，须用慢档，故默认 100。
const RATE_WPM = Number(process.env.RATE_WPM || 100)
const LEAD_IN_SEC = 2.0
const PAUSE_SAME_SPEAKER = 0.7
const PAUSE_TURN = 0.9

const run = (cmd, args) => pexec(cmd, args, { maxBuffer: 16 * 1024 * 1024 })

async function durationOf(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
  const d = Number.parseFloat(stdout.trim())
  if (!Number.isFinite(d) || d <= 0) throw new Error(`bad duration for ${file}: ${stdout}`)
  return d
}

// MacinTalk 对排版符号不友好，转成口语化标点。
const speechText = (raw) => raw.replace(/[’‘]/g, "'").replace(/[—–]/g, ', ').replace(/\s+/g, ' ').trim()
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const wordCount = (s) => s.split(/\s+/).filter(Boolean).length

function parseTranscript(part) {
  let last = null
  return part.transcript.split('\n').map((line) => {
    const m = line.match(/^([^:(]+)\s*\(([^)]+)\):\s*(.*)$/)
    if (m) {
      last = { role: m[1].trim(), accent: m[2].trim() }
      return { role: last.role, accent: last.accent, text: m[3].trim(), raw: line }
    }
    if (!last) throw new Error(`Unparsable transcript line in part ${part.part}: ${line}`)
    return { role: last.role, accent: last.accent, text: line.trim(), raw: line }
  })
}

async function synthLine(tmp, voice, text, name) {
  const out = path.join(tmp, name)
  await run('/usr/bin/say', ['-v', voice, '-r', String(RATE_WPM), '-o', out, text])
  return out
}

async function makeSilence(tmp, sec, name) {
  const out = path.join(tmp, name)
  await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', `anullsrc=r=${SAMPLE_RATE}:cl=mono`, '-t', String(sec), '-c:a', 'pcm_s16be', out])
  return out
}

function matchCueToLine(cue, lines) {
  const raw = (cue.quote ?? '').trim()
  if (!raw) return null
  const fragments = raw
    .split(/\s*\.\.\.?\s*|\s*…\s*/)
    .map(norm)
    .filter((f) => f.length >= 6)
  const words = norm(raw).split(/\s+/)
  for (const n of [8, 6]) {
    if (words.length > n) fragments.push(words.slice(0, n).join(' '))
  }
  for (const frag of fragments) {
    for (let i = 0; i < lines.length; i++) {
      if (norm(lines[i].text).includes(frag)) return { lineIndex: i }
    }
  }
  return null
}

async function buildPart(part, tmp) {
  const lines = parseTranscript(part)
  if (lines.length === 0) throw new Error(`part ${part.part} has no transcript lines`)

  const knownRoles = new Set(part.speakers.map((s) => s.role))
  for (const line of lines) {
    if (!knownRoles.has(line.role)) throw new Error(`part ${part.part}: unknown speaker role "${line.role}"`)
    if (!line.text) throw new Error(`part ${part.part}: empty line for ${line.role}`)
  }
  for (const p of part.pauses ?? []) {
    if (!(p.afterLine >= 0 && p.afterLine < lines.length)) throw new Error(`part ${part.part}: pause afterLine ${p.afterLine} out of range`)
    if (lines[p.afterLine].role !== 'Announcer') throw new Error(`part ${part.part}: pause afterLine ${p.afterLine} must follow an Announcer line, got "${lines[p.afterLine].role}"`)
    console.log(`[audio] part ${part.part} pause ${p.sec}s after line ${p.afterLine} (${p.label}): "${lines[p.afterLine].text.slice(0, 60)}..."`)
  }

  const concat = []
  let cursor = 0
  const segs = []
  concat.push(await makeSilence(tmp, LEAD_IN_SEC, `p${part.part}_lead.aiff`))
  cursor += LEAD_IN_SEC

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const voice = VOICES[line.accent]
    if (!voice) throw new Error(`no voice for accent ${line.accent}`)
    const file = await synthLine(tmp, voice, speechText(line.text), `p${part.part}_l${String(i).padStart(3, '0')}.aiff`)
    const dur = await durationOf(file)
    segs.push({ role: line.role, accent: line.accent, text: line.text, startSec: cursor, endSec: cursor + dur })
    concat.push(file)
    cursor += dur
    const pauseAfter = (part.pauses ?? []).find((p) => p.afterLine === i)
    if (pauseAfter) {
      concat.push(await makeSilence(tmp, pauseAfter.sec, `p${part.part}_prev${String(i).padStart(3, '0')}.aiff`))
      cursor += pauseAfter.sec
    }
    if (i < lines.length - 1) {
      const gap = lines[i + 1].role === line.role ? PAUSE_SAME_SPEAKER : PAUSE_TURN
      concat.push(await makeSilence(tmp, gap, `p${part.part}_g${String(i).padStart(3, '0')}.aiff`))
      cursor += gap
    }
  }

  const listFile = path.join(tmp, `p${part.part}_list.txt`)
  fs.writeFileSync(listFile, concat.map((f) => `file '${f}'`).join('\n'))
  const outFile = path.join(PUBLIC_DIR, `part${part.part}.m4a`)
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'aac', '-b:a', BITRATE, '-ar', String(SAMPLE_RATE), '-ac', '1', '-movflags', '+faststart', outFile])
  const durationSec = await durationOf(outFile)

  const slot = durationSec / part.questions.length
  const cues = part.questions.map((question, qi) => {
    const cue = (part.cueTimestamps ?? []).find((c) => c.q === question.number)
    const hit = cue ? matchCueToLine(cue, lines) : null
    if (hit) {
      const seg = segs[hit.lineIndex]
      return { q: question.number, startSec: Number(seg.startSec.toFixed(2)), endSec: Number(seg.endSec.toFixed(2)), line: hit.lineIndex }
    }
    const start = Number((slot * qi + slot * 0.15).toFixed(2))
    console.warn(`[audio] part ${part.part} q${question.number}: cue not matched, approximated at ${start}s`)
    return { q: question.number, startSec: start, endSec: Number(Math.min(start + slot * 0.7, durationSec).toFixed(2)), line: -1 }
  })

  const words = lines.reduce((sum, l) => sum + wordCount(l.text), 0)
  const speechSec = segs.reduce((sum, s) => sum + (s.endSec - s.startSec), 0)
  return {
    part: part.part,
    file: `full/part${part.part}.m4a`,
    durationSec: Number(durationSec.toFixed(2)),
    lines: lines.length,
    cues,
    words,
    speechSec: Number(speechSec.toFixed(2)),
    wpm: Math.round((words / speechSec) * 60),
  }
}

async function main() {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true })
  fs.mkdirSync(SCRATCH, { recursive: true })
  const tmp = fs.mkdtempSync(path.join(SCRATCH, 'render-'))
  try {
    const parts = []
    for (const part of LONG_LISTENING_PARTS) {
      const built = await buildPart(part, tmp)
      parts.push(built)
      console.log(`[audio] part${built.part}: ${built.lines} lines, ${built.words} words, ${built.durationSec}s audio (speech ${built.speechSec}s ≈ ${built.wpm} wpm), cues ${built.cues.filter((c) => c.line >= 0).length}/${built.cues.length} matched`)
    }
    if (parts.length !== 4) throw new Error(`expected 4 listening parts, built ${parts.length}`)

    const totalDur = parts.reduce((s, p) => s + p.durationSec, 0)
    const totalWords = parts.reduce((s, p) => s + p.words, 0)
    const totalSpeech = parts.reduce((s, p) => s + p.speechSec, 0)

    // 解码验证：ffprobe 逐文件读流信息，失败即抛错。
    for (const p of parts) {
      const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'csv=p=0', path.join(PUBLIC_DIR, `part${p.part}.m4a`)])
      const [codec, rate, ch] = stdout.trim().split(',')
      if (codec !== 'aac') throw new Error(`part${p.part}.m4a: expected aac, got ${codec}`)
      console.log(`[audio] verify part${p.part}.m4a: ${codec} ${rate}Hz ${ch}ch, ${p.durationSec}s`)
    }

    const manifest = {
      generatedAt: new Date().toISOString(),
      source: 'src/features/ielts/fullExam/longListening.js',
      isSyntheticSample: true,
      reviewSeconds: 120,
      parts: parts.map(({ part, file, durationSec, lines, cues }) => ({ part, file, durationSec, lines, cues })),
    }
    const banner = `// 由 scripts/build-long-listening.mjs 自动生成（本地 say + ffmpeg，全长原创合成样板音频），请勿手改。\n// 刷新后断点续播与题目高亮都依赖这里的真实时间轴。\n`
    fs.writeFileSync(MANIFEST_OUT, banner + `export const LONG_AUDIO_MANIFEST = ${JSON.stringify(manifest, null, 2)}\n`)

    console.log(`[audio] manifest written: ${MANIFEST_OUT}`)
    console.log(`[audio] TOTAL: ${totalWords} spoken words, ${totalDur.toFixed(1)}s (${(totalDur / 60).toFixed(2)} min) across 4 parts, overall ≈ ${Math.round((totalWords / totalSpeech) * 60)} wpm speech rate`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error('[audio] build failed:', err)
  process.exit(1)
})
