#!/usr/bin/env node
// Rebuild the reading word bank and the word-root table from open resources.
//
// Inputs (download separately; nothing raw is committed to the repo):
//   ecdict-full.csv     skywind3000/ECDICT  (MIT)        https://github.com/skywind3000/ECDICT
//   awl-headwords.json  Coxhead AWL 570 headwords       parsed from eapfoundation.com/awl-full.html
//   word-atlas.json     designfuchen/word-atlas (CC BY 4.0) https://github.com/designfuchen/word-atlas
//   wordroot.txt        skywind3000/ECDICT  (MIT)
//   ipa-en_US.txt       open-dict-data/ipa-dict (MIT; en_US derived from cmudict-ipa)
//   wordnet/wordnet/ (data.noun, data.verb, data.adj, data.adv)  Princeton WordNet 3.0
//   tatoeba-sentences.csv (optional)  Tatoeba sentences (CC BY 2.0 FR), lang<TAB>text
//
// Usage:
//   node scripts/build-reading-bank.mjs --src /path/to/downloads
//
// The script keeps words that carry the ECDICT "ielts" tag, belong to the
// 570-headword Academic Word List, or are Word Atlas headwords at CEFR B1+.
// Inflected forms and multi-word phrases are dropped. IPA is upgraded from
// ipa-dict; ECDICT-only words receive WordNet glosses/synonyms, Tatoeba example
// sentences when available, and original examples/collocations for the most
// frequent remaining words (scripts/reading-extras.mjs).

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { READING_EXTRAS } from './reading-extras.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const args = process.argv.slice(2)
const srcIndex = args.indexOf('--src')
const src = srcIndex >= 0 ? resolve(args[srcIndex + 1]) : resolve('/tmp/ielts-resources')
const outDir = join(repo, 'src/features/ielts/data')
const docsDir = join(repo, 'docs/ielts')

function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (ch !== '\r') field += ch
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  return rows
}

const INFLECTED = /的(复数|过去式|过去分词|现在分词|第三人称单数|比较级|最高级)/
const SIMPLE = /^[a-z][a-z'-]*$/
const POS_LINE = /^([a-z]{1,4}\.)\s*(.*)$/i
const DOMAIN_LINE = /^\[[^\]]+\]\s*/

function splitLines(value) {
  return String(value || '').split(/\\n|\r?\n/).map(line => line.trim()).filter(Boolean)
}

function cleanTranslationLines(translation) {
  const lines = splitLines(translation)
  const senses = []
  for (const line of lines) {
    if (/^\[网络\]/.test(line)) continue
    const stripped = line.replace(DOMAIN_LINE, '').trim()
    if (!stripped) continue
    const match = stripped.match(POS_LINE)
    const pos = match ? match[1].toLowerCase() : ''
    const zh = (match ? match[2] : stripped).trim()
    if (zh) senses.push({ p: pos, z: zh })
    if (senses.length >= 3) break
  }
  return senses
}

function cleanDefinition(definition) {
  const lines = splitLines(definition)
  const out = []
  for (const line of lines) {
    const match = line.match(POS_LINE)
    out.push({ p: match ? match[1].toLowerCase() : '', e: (match ? match[2] : line).trim() })
    if (out.length >= 3) break
  }
  return out
}

function stripSlashes(ipa) {
  return String(ipa || '').trim().replace(/^\/+|\/+$/g, '').trim()
}

function parseCol(list) {
  const out = []
  for (const raw of list || []) {
    const [phrase, ...rest] = String(raw).split(/[｜|]/)
    const p = (phrase || '').trim()
    const z = rest.join('|').trim()
    if (p) out.push(z ? { p, z } : { p })
  }
  return out
}

function compact(obj) {
  for (const key of Object.keys(obj)) {
    const value = obj[key]
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) delete obj[key]
  }
  return obj
}

// ── ipa-dict ────────────────────────────────────────────────────────────────
function loadIpa(file) {
  const map = new Map()
  if (!existsSync(file)) return map
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    const word = line.slice(0, tab).trim().toLowerCase()
    const first = line.slice(tab + 1).split(',')[0].trim().replace(/^\/+|\/+$/g, '')
    if (word && first && !map.has(word)) map.set(word, first)
  }
  return map
}

const MANUAL_IPA = { phd: 'ˌpi eɪtʃ ˈdi', ohp: 'ˌoʊ eɪtʃ ˈpi', waggon: 'ˈwæɡən' }
// British spellings that are missing from the US dictionary → look up the US spelling.
const US_VARIANTS = { enrolment: 'enrollment', instalment: 'installment', meagre: 'meager', carcase: 'carcass', maximise: 'maximize', minimise: 'minimize', memorise: 'memorize' }

function makeIpaLookup(us) {
  const lookup = (word, depth = 0) => {
    if (us.has(word)) return us.get(word)
    if (MANUAL_IPA[word]) return MANUAL_IPA[word]
    if (US_VARIANTS[word] && us.has(US_VARIANTS[word])) return us.get(US_VARIANTS[word])
    if (depth > 1) return ''
    if (word.endsWith('s')) {
      const base = word.slice(0, -1)
      const baseIpa = lookup(base, depth + 1)
      if (baseIpa) return baseIpa + (/(s|z|ʃ|ʒ|tʃ|dʒ)$/.test(baseIpa) ? 'ɪz' : 'z')
      if (word.endsWith('ies')) {
        const y = lookup(word.slice(0, -3) + 'y', depth + 1)
        if (y) return y + 'z'
      }
    }
    if (word.includes('-')) {
      const parts = word.split('-').map(part => lookup(part, depth + 1))
      if (parts.every(Boolean)) return parts.join('')
    }
    return ''
  }
  return word => lookup(word)
}

// ── WordNet (glosses + synonyms) ────────────────────────────────────────────
function loadWordNet(dir) {
  const gloss = new Map()
  const syn = new Map()
  const posMap = { n: 'n.', v: 'v.', a: 'adj.', s: 'adj.', r: 'adv.' }
  if (!existsSync(dir)) return { gloss, syn }
  for (const file of ['data.noun', 'data.verb', 'data.adj', 'data.adv']) {
    const path = join(dir, file)
    if (!existsSync(path)) continue
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line || line.startsWith('  ')) continue
      const bar = line.indexOf(' | ')
      if (bar < 0) continue
      const toks = line.slice(0, bar).split(' ')
      const wCnt = parseInt(toks[3], 16)
      if (!Number.isFinite(wCnt)) continue
      const words = []
      for (let i = 0; i < wCnt; i++) words.push(String(toks[4 + 2 * i] || '').toLowerCase())
      const rawGloss = line.slice(bar + 3)
      const defn = rawGloss.split('"')[0].replace(/[;\s]+$/g, '').trim()
      const pos = posMap[toks[2]] || ''
      for (const word of words) {
        if (!word) continue
        if (defn) {
          const list = gloss.get(word) || []
          if (list.length < 3 && !list.some(item => item.e === defn)) list.push({ p: pos, e: defn })
          gloss.set(word, list)
        }
        const others = syn.get(word) || []
        for (const other of words) if (other && other !== word && /^[a-z][a-z'-]*$/.test(other) && !others.includes(other)) others.push(other)
        syn.set(word, others)
      }
    }
  }
  return { gloss, syn }
}

// ── Tatoeba (optional example sentences) ────────────────────────────────────
const TATOEBA_BLOCK = /\b(sex|sexual|porn|nigger|fuck\w*|shit|bitch|rape\w*|kill\w*|murder\w*|suicide|drugs?|marijuana|cocaine|prostitut\w*|molest\w*|penis|vagina|damn|hell|jesus|christ|allah|jews?|muslim\w*|islam\w*|christian\w*|homo\w*|gay|lesbian|abortion|pregnan\w*|died|death|dead|corpse|guns?|terror\w*|nazi\w*|hitler|slavery|slave\w*|lojban|esperanto|pageant|toddler|breast|nude|naked|boob\w*|whore|condom)\b/i

function loadTatoeba(file, wanted) {
  const best = new Map()
  if (!existsSync(file)) return best
  const score = (word, sentence) => {
    if (!/^[A-Z"']/.test(sentence) || !/[.!?]$/.test(sentence)) return -1
    if (TATOEBA_BLOCK.test(sentence)) return -1
    if (/[0-9]|https?:|@/.test(sentence)) return -1
    const words = sentence.split(/\s+/)
    if (words.length < 6 || words.length > 16) return -1
    if (!new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(sentence)) return -1
    let value = 0
    if (words.length >= 8 && words.length <= 13) value += 3
    if (!/\b(Tom|Mary|I|my|me|you|your)\b/.test(sentence)) value += 3
    if (/\b(the|of|to|in|that|for|is|are|has|have)\b/.test(sentence)) value += 1
    if (/[,"]/.test(sentence)) value += 1
    return value
  }
  const wantedList = [...wanted]
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    if (line.slice(0, tab) !== 'eng') continue
    const text = line.slice(tab + 1).trim()
    if (text.length < 20 || text.length > 130) continue
    const lower = ` ${text.toLowerCase()} `
    for (const word of wantedList) {
      if (!lower.includes(` ${word}`)) continue
      const value = score(word, text)
      if (value < 0) continue
      const prev = best.get(word)
      if (!prev || value > prev.score || (value === prev.score && text.length < prev.text.length)) best.set(word, { score: value, text })
    }
  }
  return best
}

function main() {
  const csvText = readFileSync(join(src, 'ecdict-full.csv'), 'utf8')
  const table = parseCsv(csvText)
  const header = table[0]
  const col = name => header.indexOf(name)
  const I = { word: col('word'), phonetic: col('phonetic'), definition: col('definition'), translation: col('translation'), collins: col('collins'), oxford: col('oxford'), tag: col('tag'), bnc: col('bnc'), frq: col('frq'), exchange: col('exchange') }
  const ecdict = new Map()
  let ecdictRows = 0
  for (let r = 1; r < table.length; r++) {
    const row = table[r]
    if (row.length < header.length) continue
    ecdictRows++
    const raw = String(row[I.word] || '')
    if (!SIMPLE.test(raw)) continue
    if (!ecdict.has(raw)) ecdict.set(raw, row)
  }

  const awl = JSON.parse(readFileSync(join(src, 'awl-headwords.json'), 'utf8'))
  const atlas = JSON.parse(readFileSync(join(src, 'word-atlas.json'), 'utf8'))
  const atlasMap = new Map(atlas.map(item => [String(item.w).toLowerCase(), item]))
  const roots = JSON.parse(readFileSync(join(src, 'wordroot.txt'), 'utf8'))
  const listening = JSON.parse(readFileSync(join(outDir, 'listeningWords.json'), 'utf8'))
  const listeningSet = new Set(Object.keys(listening).map(word => word.toLowerCase()))
  const ipaUs = loadIpa(join(src, 'ipa-en_US.txt'))
  const lookupIpa = makeIpaLookup(ipaUs)
  const wordnet = loadWordNet(join(src, 'wordnet', 'wordnet'))

  let ieltsTagged = 0
  let ieltsSimple = 0
  let ieltsInflected = 0
  const ieltsMap = new Map()
  for (const [word, row] of ecdict) {
    const tags = String(row[I.tag] || '').split(/\s+/)
    if (!tags.includes('ielts')) continue
    ieltsTagged++
    if (!SIMPLE.test(word)) continue
    ieltsSimple++
    if (INFLECTED.test(row[I.translation] || '')) { ieltsInflected++; continue }
    ieltsMap.set(word, { row, tags })
  }

  const base = new Map()
  for (const [word, { row, tags }] of ieltsMap) base.set(word, { row, tags, awl: awl[word] || 0 })
  let awlNew = 0
  let awlMissingEcdict = 0
  for (const [word, sublist] of Object.entries(awl)) {
    if (base.has(word)) continue
    awlNew++
    const row = ecdict.get(word)
    if (!row) awlMissingEcdict++
    base.set(word, { row: row || null, tags: [], awl: sublist })
  }

  let atlasAdded = 0
  const ATLAS_LEVELS = new Set(['B1', 'B2', 'C1', 'C2'])
  for (const item of atlas) {
    const word = String(item.w || '').toLowerCase()
    if (!SIMPLE.test(word) || base.has(word)) continue
    if (!ATLAS_LEVELS.has(item.cefr)) continue
    base.set(word, { row: ecdict.get(word) || null, tags: [], awl: 0, wa: 1 })
    atlasAdded++
  }

  const words = [...base.keys()].sort((a, b) => a.localeCompare(b, 'en'))
  // Tatoeba is only consulted for words that still have no example after Word Atlas and authored extras.
  const needsExample = new Set(words.filter(word => !atlasMap.has(word) && !READING_EXTRAS[word]))
  const tatoeba = loadTatoeba(join(src, 'tatoeba-sentences.csv'), needsExample)

  const bank = []
  const stats = {
    generatedAt: new Date().toISOString(),
    ecdict: { rows: ecdictRows, ieltsTagged, ieltsSimpleLowercase: ieltsSimple, inflectedDropped: ieltsInflected, kept: ieltsMap.size },
    awl: { total: Object.keys(awl).length, addedBeyondEcdict: awlNew, missingInEcdict: awlMissingEcdict },
    atlas: { total: atlas.length, addedBeyondBase: atlasAdded, levels: 'B1+' },
    total: 0,
    withAtlas: 0,
    withExamples: 0,
    withCollocations: 0,
    withSynonyms: 0,
    withWordFamily: 0,
    withIpa: 0,
    ipaFromIpaDict: 0,
    wordNetGloss: 0,
    wordNetSynonyms: 0,
    tatoebaExamples: 0,
    authoredExtras: 0,
    overlapListening: 0,
    duplicateHeadwords: 0,
    roots: Object.keys(roots).length,
  }
  const seen = new Set()
  let duplicates = 0
  for (const word of words) {
    const { row, tags, awl: sublist, wa: waAdded } = base.get(word)
    const wa = atlasMap.get(word)
    if (seen.has(word)) { duplicates++; continue }
    seen.add(word)
    const entry = { w: word }
    if (wa) {
      entry.atlas = 1
      const uk = stripSlashes(wa.uk)
      const us = stripSlashes(wa.us)
      if (uk) entry.ipa = uk
      if (us && us !== uk) entry.ipaUs = us
      const senses = (wa.senses || []).map(sense => compact({ p: sense.pos || '', z: sense.zh || '', e: sense.en || '' })).filter(sense => sense.z || sense.e)
      if (senses.length) {
        entry.zh = senses.map(sense => sense.z).filter(Boolean).join('；')
        entry.senses = senses
      }
      const ex = (wa.ex || []).map(item => compact({ e: item.en || '', z: item.zh || '' })).filter(item => item.e)
      if (ex.length) entry.ex = ex
      const colList = parseCol(wa.col)
      if (colList.length) entry.col = colList
      if (wa.fam?.length) entry.fam = wa.fam
      if (wa.syn?.length) entry.syn = wa.syn
      if (wa.ant?.length) entry.ant = wa.ant
      if (wa.tip) entry.tip = wa.tip
      if (wa.cefr) entry.cefr = wa.cefr
      if (wa.topic) entry.topic = wa.topic
    }
    if (row) {
      const phonetic = stripSlashes(row[I.phonetic])
      if (!entry.ipa) {
        const ipa = lookupIpa(word)
        if (ipa) { entry.ipa = ipa; stats.ipaFromIpaDict++ }
        else if (phonetic) entry.ipa = phonetic
      }
      const senses = cleanTranslationLines(row[I.translation])
      if (!entry.zh && senses.length) {
        entry.zh = senses.map(sense => sense.z).join('；')
        entry.senses = senses
      }
      const defs = cleanDefinition(row[I.definition])
      if (!entry.senses && defs.length) entry.senses = defs.map(item => compact({ p: item.p, z: '', e: item.e }))
      const exchange = String(row[I.exchange] || '').trim()
      if (exchange) entry.forms = exchange
      const bnc = Number(row[I.bnc]) || 0
      const frq = Number(row[I.frq]) || 0
      if (bnc > 0) entry.bnc = bnc
      if (frq > 0) entry.frq = frq
      if (Number(row[I.collins]) > 0) entry.collins = Number(row[I.collins])
      if (String(row[I.oxford] || '').trim()) entry.oxford = 1
    }
    if (!entry.ipa) {
      const ipa = lookupIpa(word)
      if (ipa) { entry.ipa = ipa; stats.ipaFromIpaDict++ }
    }

    // WordNet: English gloss for senses that only have Chinese, plus synonyms.
    const wnGloss = wordnet.gloss.get(word)
    const wnSyn = wordnet.syn.get(word)
    let usedWordNet = false
    if (wnGloss?.length) {
      const missingGloss = !entry.senses?.some(sense => sense.e)
      if (missingGloss) {
        if (!entry.senses?.length) entry.senses = []
        entry.senses[0] = { ...entry.senses[0], e: wnGloss[0].e }
        usedWordNet = true
        stats.wordNetGloss++
      }
    }
    if (!entry.syn?.length && wnSyn?.length) {
      entry.syn = wnSyn.slice(0, 6)
      usedWordNet = true
      stats.wordNetSynonyms++
    }
    if (usedWordNet) entry.wn = 1

    // Examples: authored extras first, then Tatoeba sentences for the rest.
    const extra = READING_EXTRAS[word]
    if (extra && !entry.ex?.length) {
      entry.ex = extra.ex.map(([e, z]) => compact({ e, z }))
      if (extra.col?.length) entry.col = extra.col.map(([p, z]) => compact({ p, z }))
      entry.ext = 1
      stats.authoredExtras++
    }
    if (!entry.ex?.length && tatoeba.has(word)) {
      entry.ex = [{ e: tatoeba.get(word).text }]
      entry.tat = 1
      stats.tatoebaExamples++
    }

    if (tags.includes('ielts')) entry.ielts = 1
    if (sublist) entry.awl = sublist
    if (waAdded) entry.wa = 1
    compact(entry)
    if (!entry.zh && !entry.senses) continue
    bank.push(entry)
    stats.total++
    if (wa) stats.withAtlas++
    if (entry.ex) stats.withExamples++
    if (entry.col) stats.withCollocations++
    if (entry.syn) stats.withSynonyms++
    if (entry.fam) stats.withWordFamily++
    if (entry.ipa) stats.withIpa++
    if (listeningSet.has(word)) stats.overlapListening++
  }
  stats.duplicateHeadwords = duplicates

  // Root / affix table: trim long function notes and keep only bank examples.
  const rootOut = []
  for (const [key, value] of Object.entries(roots)) {
    const item = { r: key, c: value.class || 'root', m: value.meaning || '' }
    if (value.origin) item.o = value.origin
    const examples = Array.isArray(value.example) ? value.example : []
    const lowerExamples = examples.map(word => String(word).toLowerCase())
    const hits = lowerExamples.filter(word => seen.has(word))
    if (hits.length) item.h = [...new Set(hits)].slice(0, 8)
    if (lowerExamples.length) item.ex = examples.slice(0, 6)
    if (value.function) item.f = String(value.function).slice(0, 220)
    if (item.m || item.h) rootOut.push(item)
  }
  rootOut.sort((a, b) => a.c.localeCompare(b.c) || a.r.localeCompare(b.r, 'en'))
  stats.rootsWithBankExamples = rootOut.filter(item => item.h).length

  mkdirSync(outDir, { recursive: true })
  mkdirSync(docsDir, { recursive: true })
  writeFileSync(join(outDir, 'readingBank.json'), JSON.stringify(bank))
  writeFileSync(join(outDir, 'wordRoots.json'), JSON.stringify(rootOut))
  writeFileSync(join(docsDir, 'reading-bank.stats.json'), JSON.stringify(stats, null, 2) + '\n')
  writeFileSync(join(outDir, 'readingBank.LICENSE.txt'), `Reading word bank — sources and licenses

This file is generated by scripts/build-reading-bank.mjs. Do not edit by hand.

1. ECDICT — https://github.com/skywind3000/ECDICT
   License: MIT (Copyright (c) 2025 Linwei)
   Used for: IELTS-tagged headwords, Chinese translations, English definitions
   (fallback), word forms (exchange), BNC/COCA frequency ranks, word roots.

2. Academic Word List (AWL) — Averil Coxhead, Victoria University of Wellington
   Source: https://www.eapfoundation.com/vocab/academic/awllists/ (570 headwords, 10 sublists)
   Used for: headword membership and sublist number. Cite: Coxhead, A. (2000).
   A New Academic Word List. TESOL Quarterly, 34(2), 213-238.

3. Word Atlas (词光) — https://github.com/designfuchen/word-atlas
   Dataset license: Creative Commons Attribution 4.0 International (CC BY 4.0)
   Attribution: Word Atlas contributors — CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
   Used for: UK/US IPA, senses, examples and translations, collocations, word family,
   synonyms/antonyms, usage tips, CEFR level and topic. Modified: joined onto the
   IELTS/AWL headword set, slashes removed from IPA, collocations split into phrase/meaning.

4. ipa-dict (en_US) — https://github.com/open-dict-data/ipa-dict
   License: MIT (Copyright (c) 2016 dohliam). The en_US data is derived from
   cmudict-ipa (MIT) and syllabify (MIT); the en_UK file (GPL-derived) is NOT used.
   Used for: US English IPA of words not covered by Word Atlas (including the 78
   words that had no phonetic in ECDICT). Derived inflections/hyphenated compounds
   are joined from their parts; a few British spellings use their US variant.

5. WordNet 3.0 — https://wordnet.princeton.edu/
   WordNet 3.0 Copyright 2006 by Princeton University. All rights reserved.
   WordNet is provided "as is" without warranty; permission to use, copy, modify and
   distribute is granted provided the copyright notice and disclaimer are retained.
   Used for: English glosses and synonyms of ECDICT-only words (fields "wn": 1).

6. Tatoeba — https://tatoeba.org/ (dataset mirror: loretoparisi/tatoeba-sentences)
   Sentence license: Creative Commons Attribution 2.0 France (CC BY 2.0 FR)
   Used for: English example sentences of words without Word Atlas / authored examples
   (field "tat": 1). Sentences were filtered for length, sentence case and topic safety.

7. Authored extras — scripts/reading-extras.mjs
   Original example sentences and collocations written for this project for the most
   frequent words not covered above (field "ext": 1).

The bank keeps the ECDICT "ielts"-tagged single-word entries (inflected forms
removed), AWL headwords missing from that set, and Word Atlas headwords at CEFR B1+
not already covered (marked "wa": 1). Audio is not bundled here: words that exist in
the offline dictation voice pack play offline; other words use the system voice.
`)
  console.log(JSON.stringify(stats, null, 2))
  console.log('bank bytes', JSON.stringify(bank).length, 'roots bytes', JSON.stringify(rootOut).length)
}

main()
