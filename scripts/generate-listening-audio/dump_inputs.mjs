// Render-input dumper: imports the listening sources from a repo checkout (read-only)
// and writes parts.json for render.py.
//
// Usage: node dump_inputs.mjs <repo-root> <out/parts.json>
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(process.argv[2])
const outFile = path.resolve(process.argv[3])
const { C14_T1_SAMPLE_EXAM } = await import(
  pathToFileURL(path.join(root, 'src/features/ielts/cambridge/c14t1Sample.js')))
const { LONG_LISTENING_PARTS } = await import(
  pathToFileURL(path.join(root, 'src/features/ielts/fullExam/longListening.js')))

function parseTranscript(part) {
  let last = null
  return part.transcript.split('\n').map((line) => {
    const m = line.match(/^([^:(]+)\s*\(([^)]+)\):\s*(.*)$/)
    if (m) {
      last = { role: m[1].trim(), accent: m[2].trim() }
      return { role: last.role, accent: last.accent, text: m[3].trim() }
    }
    if (!last) throw new Error(`Unparsable line in part ${part.part}: ${line}`)
    return { role: last.role, accent: last.accent, text: line.trim() }
  })
}

function pack(parts) {
  return parts.map((p) => ({
    part: p.part,
    lines: parseTranscript(p),
    pauses: p.pauses ?? [],
    cueTimestamps: p.cueTimestamps ?? [],
    questionNumbers: p.questions.map((q) => q.number),
  }))
}

const out = {
  short: pack(C14_T1_SAMPLE_EXAM.listening.parts),
  full: pack(LONG_LISTENING_PARTS),
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 1))
console.log('short parts', out.short.length, 'full parts', out.full.length,
  'lines', [...out.short, ...out.full].reduce((s, p) => s + p.lines.length, 0))
