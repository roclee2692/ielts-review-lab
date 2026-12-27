#!/usr/bin/env node
// Build or top up the offline neural voice pack (voices-v1).
//
// Text-to-speech runs on Microsoft Edge's online neural voices through the
// `msedge-tts` client. Only the words to be spoken are sent; scores, notes and
// mistakes never leave the machine. Existing clips are skipped, so the script
// can be re-run to resume after failures.
//
// Usage:
//   node scripts/voice-pack.cjs [--out DIR] [--list FILE] [--extra w1,w2] [--workers N]
//
// `msedge-tts` is not a project dependency. Install it in a scratch folder and
// point MSEDGE_TTS_DIR at it:
//   mkdir -p /tmp/ielts-tts && cd /tmp/ielts-tts && npm i msedge-tts
//   MSEDGE_TTS_DIR=/tmp/ielts-tts node scripts/voice-pack.cjs
//
// Output layout:
//   voices-v1/index.json            word (normalised spoken key) -> 24-char hash
//   voices-v1/<hash>-<REGION>.mp3   one clip per accent: US, GB, AU

const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')

const VOICES = { US: 'en-US-JennyNeural', GB: 'en-GB-SoniaNeural', AU: 'en-AU-NatashaNeural' }
const DEFAULT_EXTRA = ['ball', 'though', 'ankle', 'uncle', 'bowl', 'bake', 'bond', 'thought', 'through']
const MIN_BYTES = 1500

// ── spoken-form rules (same as the classic dictation page) ─────────────────
const digits = 'zero one two three four five six seven eight nine'.split(' ')
const isCode = item => ['例题', '号码'].includes(item.category) ||
  (!item.category && /^0[\d ]{6,}$/.test(String(item.say || '').trim()))
const small = [...digits, ...'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')]
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
function cardinal(n) {
  if (n < 20) return small[n]
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + small[n % 10] : '')
  const unit = n >= 1000000 ? 1000000 : n >= 1000 ? 1000 : 100
  const rest = n % unit
  return cardinal(Math.floor(n / unit)) + ({ 100: ' hundred', 1000: ' thousand', 1000000: ' million' })[unit] +
    (rest ? (rest < 100 ? ' and ' : ' ') + cardinal(rest) : '')
}
function quantity(item) {
  if (item.category && item.category !== '数量') return item.say
  const match = String(item.say || '').trim().match(/^(0|[1-9]\d{0,8}|[1-9]\d{0,2}(?:,\d{3}){1,2})(?:\.(\d+))?(%)?( .+)?$/)
  if (!match) return item.say
  const [, whole, fraction, percent, unit = ''] = match
  if (/^ (January|February|March|April|May|June|July|August|September|October|November|December|am|pm)\b/i.test(unit)) return item.say
  return cardinal(Number(whole.replaceAll(',', ''))) + (fraction ? ' point ' + [...fraction].map(c => digits[c]).join(' ') : '') +
    (percent ? ' percent' : '') + unit
}
function groups(text) {
  if (!/^\d{7,}$/.test(text)) return text.split(/\s+/)
  const chunks = []
  while (text.length > 4) {
    const size = text.length % 4 === 0 || text.length === 11 ? 4 : 3
    chunks.push(text.slice(0, size))
    text = text.slice(size)
  }
  return [...chunks, text]
}
function pronounce(item, style = '混合', random = Math.random) {
  if (!isCode(item)) return quantity(item)
  const zero = style === '连读' || (style === '混合' && random() < 0.5) ? 'oh' : 'zero'
  return groups(String(item.say).toUpperCase().trim()).map(group => {
    const parts = []
    for (let i = 0; i < group.length;) {
      const c = group[i]
      if (!/\d/.test(c)) { parts.push(c === 'O' ? 'letter O' : c === 'A' ? 'letter A' : c); i++; continue }
      const word = c === '0' ? zero : digits[Number(c)]
      let n = 1
      if (style === '连读' || (style === '混合' && random() < 0.5)) {
        while (n < 3 && group[i + n] === c) n++
      }
      parts.push((n === 3 ? 'triple ' : n === 2 ? 'double ' : '') + word)
      i += n
    }
    return parts.join(' ')
  }).join(', ')
}

async function runPool(items, concurrency, work) {
  const limit = Math.max(1, Math.floor(concurrency) || 1)
  const results = new Array(items.length)
  const errors = []
  let next = 0, fails = 0, aborted = false
  const worker = async () => {
    while (!aborted) {
      const i = next++
      if (i >= items.length) break
      try {
        results[i] = await work(items[i], i)
        fails = 0
      } catch (error) {
        errors.push({ index: i, error })
        if (++fails >= 3) aborted = true
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return { results, errors, aborted }
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (!key.startsWith('--')) continue
    args[key.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'
  }
  return args
}

function loadTTS() {
  const candidates = ['msedge-tts']
  if (process.env.MSEDGE_TTS_DIR) candidates.push(path.join(process.env.MSEDGE_TTS_DIR, 'node_modules', 'msedge-tts'))
  for (const candidate of candidates) {
    try { return require(candidate) } catch { /* try next */ }
  }
  throw new Error('msedge-tts not found. Install it in a scratch folder and set MSEDGE_TTS_DIR to that folder.')
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const home = os.homedir()
  const appData = path.join(home, 'Library', 'Application Support', 'IELTS Review Lab')
  const out = path.resolve(args.out || path.join(appData, 'voices-v1'))
  const listFile = path.resolve(args.list || path.join(appData, 'dictation-personal.json'))
  const extras = (args.extra ? String(args.extra).split(',') : DEFAULT_EXTRA).map(word => word.trim().toLowerCase()).filter(Boolean)
  const perVoice = Math.max(1, Number(args.workers) || 2)
  const { MsEdgeTTS, OUTPUT_FORMAT } = loadTTS()

  const words = new Map()
  if (fs.existsSync(listFile)) {
    const list = JSON.parse(fs.readFileSync(listFile, 'utf8'))
    for (const w of list) {
      if (!w || !w.say) continue
      const id = String(w.say).trim().replace(/\s+/g, ' ').toLowerCase()
      if (!words.has(id)) words.set(id, pronounce(w, '连读'))
    }
  }
  for (const word of extras) if (!words.has(word)) words.set(word, pronounce({ say: word }))

  fs.mkdirSync(out, { recursive: true, mode: 0o700 })
  const merge = args.merge === 'true'
  const indexFile = path.join(out, 'index.json')
  const existing = {}
  if (merge && fs.existsSync(indexFile)) {
    try { Object.assign(existing, JSON.parse(fs.readFileSync(indexFile, 'utf8'))) } catch { /* start fresh */ }
  }
  const index = {}
  const added = {}
  const tasks = []
  const regions = Object.keys(VOICES)
  for (const [id, text] of words) {
    if (merge && existing[id]) continue
    const key = crypto.createHash('sha256').update(id + '\n' + text).digest('hex').slice(0, 24)
    index[id] = key
    added[id] = key
    for (const [region, voice] of Object.entries(VOICES)) {
      const file = path.join(out, `${key}-${region}.mp3`)
      if (!fs.existsSync(file)) tasks.push({ text, voice, file })
    }
  }
  const writeIndex = () => {
    // In merge mode only words whose three clips all exist are published, so
    // the native wordBank probe (clips === words * 3) never sees half a word.
    const outIndex = merge ? { ...existing } : {}
    const source = merge ? added : index
    for (const [id, key] of Object.entries(source)) {
      if (merge && !regions.every(region => fs.existsSync(path.join(out, `${key}-${region}.mp3`)))) continue
      outIndex[id] = key
    }
    fs.writeFileSync(indexFile + '.part', JSON.stringify(outIndex))
    fs.renameSync(indexFile + '.part', indexFile)
    return Object.keys(outIndex).length
  }
  if (!merge) writeIndex()
  console.log(`words ${words.size}, new ${Object.keys(added).length}, clips to build ${tasks.length}`)
  if (!tasks.length) { if (merge) console.log('index words', writeIndex()); return }

  let built = 0
  async function runPass(pending) {
    let failures = 0
    async function worker(voice, jobs) {
      let tts
      await runPool(jobs, 1, async ({ text, file }) => {
        try {
          if (!tts) {
            tts = new MsEdgeTTS({ connectionTimeoutMs: 16000, synthesisTimeoutMs: 17000 })
            await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
          }
          const { audioStream } = tts.toStream(text)
          const bytes = []
          for await (const chunk of audioStream) bytes.push(chunk)
          const data = Buffer.concat(bytes)
          if (data.length < MIN_BYTES) throw new Error('short clip')
          fs.writeFileSync(file + '.part', data)
          fs.renameSync(file + '.part', file)
          if (++built % 100 === 0) console.log(built)
        } catch (error) {
          failures++
          console.log('failed', error.code || error.message || 'error')
          tts?.close()
          tts = null
          throw error
        }
      })
      tts?.close()
    }
    const workers = []
    for (const voice of Object.values(VOICES)) {
      const jobs = pending.filter(job => job.voice === voice)
      for (let i = 0; i < perVoice; i++) workers.push(worker(voice, jobs.filter((_, k) => k % perVoice === i)))
    }
    await Promise.all(workers)
    return failures
  }

  let pending = tasks
  for (let pass = 1; pass <= 3 && pending.length; pass++) {
    const failures = await runPass(pending)
    pending = pending.filter(job => !fs.existsSync(job.file))
    console.log(`pass ${pass}: failed ${failures}, still missing ${pending.length}`)
    if (!pending.length) break
  }
  console.log(`total built ${built}, missing ${pending.length}`)
  if (merge) console.log('index words', writeIndex())
  if (pending.length) process.exitCode = 1
}

if (require.main === module) {
  main().catch(error => { console.error(error.message || error); process.exit(1) })
}

module.exports = { pronounce, VOICES }
