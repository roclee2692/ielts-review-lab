import { describe, expect, test } from 'vitest'
import bank from './readingBank.json'
import roots from './wordRoots.json'
import listening from './listeningWords.json'
import stats from '../../../../docs/ielts/reading-bank.stats.json'
import { ALL_VOCAB } from './vocab.js'

const INFLECTED = /的(复数|过去式|过去分词|现在分词|第三人称单数|比较级|最高级)/

describe('reading bank dataset', () => {
  test('merges ECDICT IELTS-tagged words and AWL headwords with no duplicates', () => {
    expect(bank.length).toBe(7452)
    expect(new Set(bank.map(entry => entry.w)).size).toBe(bank.length)
    expect(bank.filter(entry => entry.ielts).length).toBe(4790)
    expect(bank.filter(entry => entry.wa).length).toBe(2528)
    expect(bank.filter(entry => entry.awl).length).toBe(570)
    expect(bank.filter(entry => entry.ielts && entry.awl).length).toBe(436)
    expect(stats.total).toBe(bank.length)
    expect(stats.duplicateHeadwords).toBe(0)
    expect(stats.ecdict.ieltsTagged).toBe(4972)
    expect(stats.ecdict.inflectedDropped).toBe(182)
    expect(stats.awl.addedBeyondEcdict).toBe(134)
    expect(stats.atlas.addedBeyondBase).toBe(2528)
  })

  test('every entry is a lowercase single word with a Chinese meaning and AWL sublists stay 1..10', () => {
    for (const entry of bank) {
      expect(entry.w).toMatch(/^[a-z][a-z'-]*$/)
      expect(entry.zh || '').toMatch(/[\u3400-\u9fff]/)
      if (entry.awl) {
        expect(entry.awl).toBeGreaterThanOrEqual(1)
        expect(entry.awl).toBeLessThanOrEqual(10)
      }
      expect(entry.w).not.toMatch(INFLECTED)
    }
    // Inflected forms were dropped in favour of the headword.
    expect(bank.some(entry => entry.w === 'accidents')).toBe(false)
    expect(bank.some(entry => entry.w === 'accommodations')).toBe(false)
  })

  test('keeps Word Atlas content (examples, collocations, synonyms, word family, tips) for most words', () => {
    expect(bank.filter(entry => entry.ex?.length).length).toBe(7255)
    expect(bank.filter(entry => entry.col?.length).length).toBe(6249)
    expect(bank.filter(entry => entry.syn?.length).length).toBe(6509)
    expect(bank.filter(entry => entry.fam?.length).length).toBe(4835)
    expect(bank.filter(entry => entry.tip).length).toBe(6191)
    expect(bank.filter(entry => entry.ipa).length).toBe(7452)
    expect(bank.filter(entry => entry.wn).length).toBeGreaterThan(3000)
    expect(bank.filter(entry => entry.tat).length).toBe(988)
    expect(bank.filter(entry => entry.ext).length).toBe(58)
    expect(bank.filter(entry => !entry.ipa).length).toBe(0)
    expect(stats.withExamples).toBe(7238)
    expect(stats.ipaFromIpaDict).toBe(1242)
    expect(stats.wordNetGloss).toBe(1131)
    expect(stats.tatoebaExamples).toBe(989)
    expect(stats.authoredExtras).toBe(58)
    for (const entry of bank.filter(item => item.tat)) {
      expect(entry.ex.length).toBeGreaterThan(0)
      expect(entry.ex[0].e.length).toBeGreaterThan(15)
      expect(entry.ex[0].z).toBeUndefined()
      expect(entry.atlas).toBeUndefined()
    }
    for (const entry of bank.filter(item => item.wn && !item.atlas && item.syn?.length)) {
      expect(entry.syn.every(word => /^[a-z][a-z'-]*$/.test(word))).toBe(true)
    }
    for (const entry of bank.filter(item => item.atlas && item.ex).slice(0, 200)) {
      expect(entry.ex[0].e.length).toBeGreaterThan(8)
      expect(entry.ex[0].z).toMatch(/[\u3400-\u9fff]/)
      expect(entry.col[0].p.length).toBeGreaterThan(1)
      expect(entry.ipa).not.toMatch(/^\/|\/$/)
    }
  })

  test('includes academic and IELTS words with frequency and word forms', () => {
    const abandon = bank.find(entry => entry.w === 'abandon')
    expect(abandon).toMatchObject({ awl: 8, cefr: 'B2', topic: 'society' })
    expect(abandon.ielts).toBeUndefined()
    expect(abandon.ipa).toBe('əˈbændən')
    expect(abandon.forms).toContain('p:abandoned')
    expect(abandon.bnc).toBeGreaterThan(0)
    expect(abandon.ex.length).toBeGreaterThan(1)
    const analyse = bank.find(entry => entry.w === 'analyse')
    expect(analyse.awl).toBe(1)
    expect(analyse.zh).toContain('分析')
    // An AWL-only word still carries ECDICT meaning and forms.
    const academy = bank.find(entry => entry.w === 'academy')
    expect(academy.awl).toBe(5)
    expect(academy.ielts).toBeUndefined()
    expect(academy.forms).toContain('s:academies')
    // Word Atlas B1+ headwords fill gaps the ECDICT IELTS tag misses.
    for (const word of ['sustainable', 'urban', 'climate']) {
      const entry = bank.find(item => item.w === word)
      expect(entry, word).toBeTruthy()
      expect(entry.wa).toBe(1)
      expect(entry.ex.length).toBeGreaterThan(0)
      expect(entry.col.length).toBeGreaterThan(0)
    }
    expect(bank.find(entry => entry.w === 'sustainable').cefr).toBe('B2')
    expect(bank.find(entry => entry.w === 'climate').cefr).toBe('B1')
    // A1/A2 Word Atlas words are not imported unless ECDICT/AWL already lists them.
    expect(bank.find(entry => entry.w === 'library').wa).toBeUndefined()
    expect(bank.some(entry => entry.w === 'thursday' || entry.w === 'banana')).toBe(false)
  })

  test('fills IPA gaps with ipa-dict and enriches ECDICT-only words with WordNet and authored extras', () => {
    const committee = bank.find(entry => entry.w === 'committee')
    expect(committee).toMatchObject({ wn: 1, tat: 1, ielts: 1 })
    expect(committee.atlas).toBeUndefined()
    expect(committee.ipa).toBeTruthy()
    expect(committee.ipa).not.toMatch(/[әɒ:]'/)
    expect(committee.senses[0].e.length).toBeGreaterThan(10)
    expect(committee.syn.length).toBeGreaterThan(0)
    expect(committee.ex[0].e).toMatch(/committee/i)
    // Previously missing IPA words now resolve through ipa-dict (including derived plurals/compounds).
    for (const word of ['accountants', 'flowers', 'high-rise', 'water-skiing', 'minimise', 'waggon', 'phd', 'ohp']) {
      const entry = bank.find(item => item.w === word)
      expect(entry?.ipa, word).toBeTruthy()
    }
    expect(bank.find(entry => entry.w === 'flowers').ipa).toContain('z')
    expect(bank.find(entry => entry.w === 'phd').ipa).toMatch(/eɪtʃ/)
    // Authored extras carry both an example (with translation) and collocations.
    const may = bank.find(entry => entry.w === 'may')
    expect(may).toMatchObject({ ext: 1 })
    expect(may.ex[0].z).toMatch(/[\u3400-\u9fff]/)
    expect(may.col.length).toBeGreaterThanOrEqual(2)
    // WordNet gloss is attached to senses that only had Chinese before.
    const abandon = bank.find(entry => entry.w === 'sustainable')
    expect(abandon.atlas).toBe(1)
    expect(abandon.ex[0].z).toMatch(/[\u3400-\u9fff]/)
  })

  test('reports overlap with existing banks instead of silently duplicating entries', () => {
    const words = new Set(bank.map(entry => entry.w))
    const overlapListening = Object.keys(listening).filter(word => words.has(word.toLowerCase()))
    expect(overlapListening.length).toBe(stats.overlapListening)
    expect(overlapListening.length).toBe(917)
    const phraseOverlap = ALL_VOCAB.filter(item => words.has(item.expression.toLowerCase())).map(item => item.expression).sort()
    expect(phraseOverlap).toEqual(['apparently', 'double', 'originally', 'overall', 'overtake', 'therefore', 'unless', 'whereas'])
  })

  test('word roots table keeps roots, prefixes and suffixes with bank examples', () => {
    expect(roots.length).toBe(611)
    expect(roots.filter(item => item.c === 'root').length).toBe(423)
    expect(roots.filter(item => item.c === 'prefix').length).toBe(110)
    expect(roots.filter(item => item.c.includes('suffix')).length).toBe(78)
    expect(roots.filter(item => item.h?.length).length).toBe(493)
    for (const item of roots) {
      expect(item.r.length).toBeGreaterThan(0)
      expect(item.m.length).toBeGreaterThan(0)
      for (const word of item.h || []) expect(bank.some(entry => entry.w === word)).toBe(true)
    }
  })
})
