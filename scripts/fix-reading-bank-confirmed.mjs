// Deterministic remediation script for CONFIRMED issues in readingBank.json & wordRoots.json.
// Never guesses facts, never invents example sentences, and NEVER batch-edits `needs-review` items.
// Run: node scripts/fix-reading-bank-confirmed.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { auditReadingBank } from '../src/features/ielts/domain/bankAudit.js'

const DATA_DIR = join(process.cwd(), 'src/features/ielts/data')
const BANK_PATH = join(DATA_DIR, 'readingBank.json')
const ROOTS_PATH = join(DATA_DIR, 'wordRoots.json')
const AUDIT_BEFORE_PATH = join(process.cwd(), 'docs/qa/reading-bank-audit.json')

const beforeAudit = JSON.parse(readFileSync(AUDIT_BEFORE_PATH, 'utf8'))
const bank = JSON.parse(readFileSync(BANK_PATH, 'utf8'))
const roots = JSON.parse(readFileSync(ROOTS_PATH, 'utf8'))

const log = {
  ipaHighFixed: [],
  ipaVariantsSplit: [],
  inflectionLeaksCleaned: [],
  zhDupesDeduped: [],
  sensesDupesRemoved: [],
  rootsLineBreaksStripped: 0,
  rootsGluedFixed: [],
  rootsTruncatedTrimmed: [],
  notes: [],
}

// 1. Normalize 18 high-severity legacy ECDICT phonetic strings.
const HIGH_IPA_WORDS = new Set(
  beforeAudit.issues
    .filter(i => i.rule === 'ipa-format-suspect' && i.severity === 'high' && i.status === 'confirmed')
    .map(i => i.word),
)

function normalizeLegacyIpa(word, raw) {
  let s = String(raw || '')
  // Specific legacy GBK->Unicode encoding artifacts observed in raw source:
  // - flyover: "'flaiәjvә(r)" (әj = mangled əʊ)
  // - wollongong: "'wjlәn^ɔŋ, -^ɔ:ŋ" (j = mangled ʊ; preserve source ɔ/ɔː)
  if (word === 'flyover') s = s.replace('әj', 'əʊ')
  if (word === 'wollongong') s = s.replace('wjl', 'wʊl')

  // Split comma-separated variants (e.g. postgraduate, wollongong) ONLY when comma followed by space.
  const variantParts = s.split(/,\s+/).map(part => part.trim()).filter(Boolean)
  const convertToken = token => token
    .replace(/\u04d9/g, 'ə') // Cyrillic schwa U+04D9 -> IPA schwa U+0259
    .replace(/'/g, 'ˈ')
    .replace(/:/g, 'ː')
    .replace(/\^/g, 'ɡ')
    .replace(/^,/g, 'ˌ')
    .replace(/^\./g, 'ˌ')
    .replace(/([a-zɑæɒɔəɚɛɜɝɪʊʌθðʃʒŋɡɫɾɹʔː]),/g, '$1ˌ')
    .trim()

  const cleanedVariants = variantParts.map(convertToken).filter(Boolean)
  return { primary: cleanedVariants[0] || convertToken(s), variants: cleanedVariants.length > 1 ? cleanedVariants : null }
}

// 2. Clean dual IPA strings jammed inside `ipa` / `ipaUs` (e.g. "bəʊ/; /baʊ", "ˈseprət/ (adj.); /ˈsepəreɪt/ (v.)").
function splitDualIpa(raw) {
  const s = String(raw || '').trim()
  if (!/[/;]/.test(s)) return null
  const parts = s
    .split(/\s*\/\s*[;,]\s*\/\s*|\s*;\s*|\s*\/\s*,\s*|\s*,\s*\/\s*/)
    .map(p => p.replace(/^\/+|\/+$/g, '').trim())
    .filter(Boolean)
  if (parts.length < 2) return null
  const primary = parts[0].replace(/\s*\([^)]*\)\s*$/g, '').replace(/\/+$/g, '').trim()
  const variants = parts.map(p => p.replace(/\//g, '').replace(/\s+/g, ' ').trim())
  return { primary, variants }
}

// 3. Clean ECDICT inflection descriptions leaked into zh / senses[].z without wiping core Chinese glosses.
const INFLECTION_PAREN_RE = /\s*[（(][^()（）]*(?:名词复数|的复数|的过去式|过去式|过去分词|现在分词|第三人称单数|的比较级|的最高级)[^()（）]*[）)]\s*/g

function cleanInflectionText(word, text) {
  let out = String(text || '')
  if (word === 'caves') {
    // Source accidentally mixed "cafe" plural gloss into "caves".
    out = out.replace(/咖啡馆,\s*小餐厅\(\s*cafe的名词复数\s*\);\s*/g, '')
  }
  out = out.replace(/<([^<>]+)>/g, '[$1]') // e.g. respondents: <律> -> [律]
  const stripped = out.replace(INFLECTION_PAREN_RE, '')
    .replace(/\s*;\s*;\s*/g, '; ')
    .replace(/^[;；,\s]+|[;；,\s]+$/g, '')
    .trim()
  // Safety guard: never leave an entry completely blank!
  return stripped.length > 0 ? stripped : out.trim()
}

// 4. Deduplicate repeated Chinese clauses in `zh` while preserving original separator spacing.
function dedupeZhClauses(zh) {
  const parts = String(zh || '').split(/([；;]\s*)/)
  const seen = new Set()
  const kept = []
  for (let i = 0; i < parts.length; i += 2) {
    const clause = (parts[i] || '').trim()
    const sep = parts[i + 1] || '；'
    if (!clause) continue
    if (seen.has(clause)) continue
    seen.add(clause)
    kept.push({ clause, sep })
  }
  return kept.map((item, idx) => (idx + 1 < kept.length ? `${item.clause}${item.sep}` : item.clause)).join('')
}

for (const entry of bank) {
  const word = String(entry?.w || '')

  if (HIGH_IPA_WORDS.has(word) && entry.ipa) {
    const before = entry.ipa
    const { primary, variants } = normalizeLegacyIpa(word, before)
    entry.ipa = primary
    if (variants) entry.ipaVariants = variants
    log.ipaHighFixed.push({ word, before, after: primary, variants })
    if (word === 'flyover' || word === 'wollongong') {
      log.notes.push(`${word}: legacy encoding glitch restored (${before} -> ${primary}); recommend manual dictionary spot-check.`)
    }
  }

  for (const field of ['ipa', 'ipaUs']) {
    if (entry[field] && /\//.test(entry[field])) {
      const split = splitDualIpa(entry[field])
      if (split) {
        const before = entry[field]
        entry[field] = split.primary
        const varField = field === 'ipa' ? 'ipaVariants' : 'ipaUsVariants'
        entry[varField] = split.variants
        log.ipaVariantsSplit.push({ word, field, before, after: split.primary, variants: split.variants })
      }
    }
  }

  if (entry.zh && (/(?:名词复数|的复数|的过去式|过去式|过去分词|现在分词|第三人称单数|的比较级|的最高级)/.test(entry.zh) || /[<>]/.test(entry.zh))) {
    const before = entry.zh
    const after = cleanInflectionText(word, before)
    if (after !== before) {
      entry.zh = after
      log.inflectionLeaksCleaned.push({ word, field: 'zh', before, after })
    }
  }
  if (Array.isArray(entry.senses)) {
    for (let i = 0; i < entry.senses.length; i += 1) {
      const sense = entry.senses[i]
      if (sense?.z && (/(?:名词复数|的复数|的过去式|过去式|过去分词|现在分词|第三人称单数|的比较级|的最高级)/.test(sense.z) || /[<>]/.test(sense.z))) {
        const before = sense.z
        const after = cleanInflectionText(word, before)
        if (after !== before) {
          sense.z = after
          log.inflectionLeaksCleaned.push({ word, field: `senses[${i}].z`, before, after })
        }
      }
    }
    // Deduplicate top-level `zh` clauses when repeated verbatim across POS senses.
    if (entry.zh) {
      const deduped = dedupeZhClauses(entry.zh)
      if (deduped !== entry.zh) {
        log.zhDupesDeduped.push({ word, before: entry.zh, after: deduped })
        entry.zh = deduped
      }
    }
    // Remove a sense ONLY if its POS is empty or identical to an earlier sense with the same gloss and no unique example.
    const seen = new Map()
    const filteredSenses = []
    for (const sense of entry.senses) {
      const z = String(sense?.z || '').trim()
      const p = String(sense?.p || '').trim().toLowerCase()
      const e = String(sense?.e || '').trim()
      if (z && seen.has(z)) {
        const prev = seen.get(z)
        const redundant = (!p && !e) || (p === prev.p && !e)
        if (redundant) {
          log.sensesDupesRemoved.push({ word, removedPos: p, z })
          continue
        }
      }
      if (z && !seen.has(z)) seen.set(z, { p, e })
      filteredSenses.push(sense)
    }
    entry.senses = filteredSenses
  }
}

// 5. Clean confirmed formatting defects in wordRoots.json (72 CR/LF, 88 glued root prefixes, 30 mid-word truncations).
function fixRootNote(item) {
  let changed = false
  if (typeof item.m === 'string' && /[\r\n]/.test(item.m)) {
    item.m = item.m.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
    log.rootsLineBreaksStripped += 1
    changed = true
  }
  if (typeof item.f !== 'string' || !item.f) return changed
  let f = item.f
  if (/[\r\n]/.test(f)) {
    f = f.replace(/[\r\n]+/g, ' ').trim()
    log.rootsLineBreaksStripped += 1
    changed = true
  }
  // Collapse double spaces
  const collapsed = f.replace(/\s{2,}/g, ' ').trim()
  if (collapsed !== f) {
    f = collapsed
    changed = true
  }
  // Insert missing space right after glued root tokens (exact tokens from item.r, e.g. "-acattaches" -> "-ac attaches").
  const rawTokens = String(item.r || '')
    .split(',')
    .map(t => t.trim())
    .filter(t => t.length >= 2)
  const fullKey = String(item.r || '').trim()
  const candidates = [...new Set([fullKey, ...rawTokens])].sort((a, b) => b.length - a.length)
  for (const tok of candidates) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // Match exact token followed immediately by a lowercase letter (only when preceded by whitespace, start, or punctuation)
    const re = new RegExp(`(^|[\\s(,;])(${escaped})([a-z])`, 'g')
    const replaced = f.replace(re, '$1$2 $3')
    if (replaced !== f) {
      log.rootsGluedFixed.push({ root: item.r, token: tok })
      f = replaced
      changed = true
    }
  }
  // If original note was truncated at 220 chars mid-word, trim back to the last complete word/sentence + "…"
  // (never fabricate missing words!).
  if (item.f.length >= 220 && /[a-zA-Z-]$/.test(f)) {
    const lastBreak = Math.max(f.lastIndexOf(' '), f.lastIndexOf(','), f.lastIndexOf(';'))
    if (lastBreak > 120) {
      const trimmed = f.slice(0, lastBreak).replace(/[,;\s]+$/, '') + '…'
      log.rootsTruncatedTrimmed.push({ root: item.r, beforeTail: f.slice(-30), afterTail: trimmed.slice(-30) })
      f = trimmed
      changed = true
    }
  }
  item.f = f
  return changed
}

for (const item of roots) fixRootNote(item)

writeFileSync(BANK_PATH, JSON.stringify(bank), 'utf8')
writeFileSync(ROOTS_PATH, JSON.stringify(roots), 'utf8')

const afterAudit = auditReadingBank(bank, roots)

console.log('=== FIX SUMMARY ===')
console.log('IPA high fixed:', log.ipaHighFixed.length)
console.log('IPA dual variants split:', log.ipaVariantsSplit.length)
console.log('Inflection leaks cleaned:', log.inflectionLeaksCleaned.length)
console.log('Top-level zh dupes deduped:', log.zhDupesDeduped.length)
console.log('Redundant senses removed:', log.sensesDupesRemoved.length)
console.log('Roots CR/LF stripped:', log.rootsLineBreaksStripped)
console.log('Roots glued fixed:', log.rootsGluedFixed.length)
console.log('Roots truncated trimmed:', log.rootsTruncatedTrimmed.length)
console.log('\n=== BEFORE vs AFTER AUDIT ===')
console.log('Total:', beforeAudit.summary.totalIssues, '->', afterAudit.summary.totalIssues)
console.log('By severity:', JSON.stringify(beforeAudit.summary.bySeverity), '->', JSON.stringify(afterAudit.summary.bySeverity))
console.log('By status:', JSON.stringify(beforeAudit.summary.byStatus), '->', JSON.stringify(afterAudit.summary.byStatus))
console.log('By rule delta:')
const allRules = new Set([...Object.keys(beforeAudit.summary.byRule), ...Object.keys(afterAudit.summary.byRule)])
for (const rule of [...allRules].sort()) {
  const b = beforeAudit.summary.byRule[rule] || { total: 0, confirmed: 0, 'needs-review': 0, high: 0 }
  const a = afterAudit.summary.byRule[rule] || { total: 0, confirmed: 0, 'needs-review': 0, high: 0 }
  if (b.total !== a.total || b.confirmed !== a.confirmed || b.high !== a.high) {
    console.log(`  ${rule}: total ${b.total}->${a.total}, confirmed ${b.confirmed}->${a.confirmed}, high ${b.high}->${a.high}, needs-review ${b['needs-review']}->${a['needs-review']}`)
  }
}

writeFileSync(join(process.cwd(), 'docs/qa/reading-bank-fix-stats.json'), JSON.stringify({
  before: beforeAudit.summary,
  after: afterAudit.summary,
  log,
}, null, 2), 'utf8')
