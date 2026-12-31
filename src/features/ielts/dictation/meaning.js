// Synchronous local Chinese gloss lookup for dictation words.
// Order: personal Chinese gloss → built gloss map → small trusted forms → project data.
// No network, model, DOM or storage access.

import glosses from '../data/listeningGloss.json'
import { WORD_BY_ID } from './data.js'

const CJK = /[\u3400-\u9fff]/
const SINGLE = /^[a-z]+(?:'[a-z]+)?$/

// Small, conventional irregular forms only; candidates are still checked against the map.
const IRREGULAR = {
  children: 'child',
  people: 'person',
  men: 'man',
  women: 'woman',
  teeth: 'tooth',
  feet: 'foot',
  mice: 'mouse',
  geese: 'goose',
  went: 'go',
  gone: 'go',
  did: 'do',
  done: 'do',
  was: 'be',
  were: 'be',
  been: 'be',
  is: 'be',
  are: 'be',
  am: 'be',
  had: 'have',
  has: 'have',
  made: 'make',
  said: 'say',
  paid: 'pay',
  took: 'take',
  taken: 'take',
  gave: 'give',
  given: 'give',
  saw: 'see',
  seen: 'see',
  came: 'come',
  ran: 'run',
  ate: 'eat',
  eaten: 'eat',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
}

const INVARIANT = new Set([
  'news', 'series', 'species', 'means', 'clothes', 'lens', 'mathematics',
  'physics', 'politics', 'economics', 'ethics', 'statistics', 'athletics',
  'gymnastics', 'headquarters',
])

const han = value => typeof value === 'string' && CJK.test(value)

function tidyWord(word) {
  return String(word ?? '').trim().replace(/\s+/g, ' ').normalize('NFC').toLowerCase()
}

function addBase(out, word, base) {
  if (base.length >= 2 && base !== word && !out.includes(base)) out.push(base)
}

function undoubled(stem) {
  return stem.length > 2 && stem.endsWith(stem.at(-1) + stem.at(-1)) ? stem.slice(0, -1) : ''
}

function baseCandidates(word) {
  if (INVARIANT.has(word) || !SINGLE.test(word)) return []
  const out = []
  if (word.endsWith('ies') && word.length > 3) addBase(out, word, `${word.slice(0, -3)}y`)
  if (word.endsWith('ying') && word.length > 4) addBase(out, word, `${word.slice(0, -4)}ie`)
  if (word.endsWith('ves') && word.length > 3) {
    addBase(out, word, `${word.slice(0, -3)}f`)
    addBase(out, word, `${word.slice(0, -3)}fe`)
  }
  // Prefer stripping just s/d for words that already end in e (uses → use, used → use).
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 2) addBase(out, word, word.slice(0, -1))
  if (word.endsWith('es') && word.length > 2) addBase(out, word, word.slice(0, -2))
  if (word.endsWith('ied') && word.length > 3) addBase(out, word, `${word.slice(0, -3)}y`)
  if (word.endsWith('ed') && word.length > 2) {
    addBase(out, word, word.slice(0, -1))
    addBase(out, word, word.slice(0, -2))
    addBase(out, word, undoubled(word.slice(0, -2)))
  }
  if (word.endsWith('ing') && word.length > 3) {
    addBase(out, word, word.slice(0, -3))
    addBase(out, word, `${word.slice(0, -3)}e`)
    addBase(out, word, undoubled(word.slice(0, -3)))
  }
  if (word.endsWith('ier') && word.length > 3) addBase(out, word, `${word.slice(0, -3)}y`)
  if (word.endsWith('iest') && word.length > 4) addBase(out, word, `${word.slice(0, -4)}y`)
  if (word.endsWith('er') && word.length > 2) {
    addBase(out, word, word.slice(0, -1))
    addBase(out, word, word.slice(0, -2))
    addBase(out, word, undoubled(word.slice(0, -2)))
  }
  if (word.endsWith('est') && word.length > 3) {
    addBase(out, word, word.slice(0, -2))
    addBase(out, word, word.slice(0, -3))
    addBase(out, word, undoubled(word.slice(0, -3)))
  }
  if (word.endsWith('ily') && word.length > 3) addBase(out, word, `${word.slice(0, -3)}y`)
  if (word.endsWith('ly') && word.length > 2) addBase(out, word, word.slice(0, -2))
  if (IRREGULAR[word]) addBase(out, word, IRREGULAR[word])
  return out
}

function exactGloss(key) {
  const value = glosses[key]
  return han(value) ? value.trim() : ''
}

export function meaningFor(word, existing = '') {
  const personal = typeof existing === 'string' ? existing.trim() : ''
  if (han(personal)) return personal

  const key = tidyWord(word)
  if (!key) return ''
  const direct = exactGloss(key)
  if (direct) return direct

  const ascii = key.normalize('NFD').replace(/\p{M}+/gu, '').trim()
  if (ascii !== key) {
    const folded = exactGloss(ascii)
    if (folded) return folded
  }

  for (const base of baseCandidates(ascii || key)) {
    const baseGloss = exactGloss(base)
    if (baseGloss) return baseGloss
  }

  // Call-time access keeps a future data.js → meaning.js import cycle safe.
  try {
    const entry = WORD_BY_ID[key] || (ascii && WORD_BY_ID[ascii])
    if (entry && han(entry.meaning)) return entry.meaning.trim()
  } catch {
    // WORD_BY_ID is briefly uninitialized if data.js calls meaningFor during module setup.
  }
  return ''
}
