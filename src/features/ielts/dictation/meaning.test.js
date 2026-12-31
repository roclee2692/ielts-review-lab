import { describe, expect, it } from 'vitest'
import glosses from '../data/listeningGloss.json'
import listeningWords from '../data/listeningWords.json'
import { meaningFor } from './meaning.js'

const CURATED = {
  printers: 'n. 打印机（复数）',
  articles: 'n. 文章；物品',
  dried: 'adj. 干的；晒干的',
  rats: 'n. 老鼠（复数）',
  savings: 'n. 储蓄；存款；积蓄',
  documentation: 'n. 文件；文档；证明文件',
  desert: 'n. 沙漠；荒地；v. 抛弃；遗弃',
  'decide against doing something': '决定不做某事；决定避免做某事',
  dry: 'adj. 干的；干燥的；v. 弄干',
  café: 'n. 咖啡馆',
  cafe: 'n. 咖啡馆',
}

describe('meaningFor', () => {
  it('prefers an existing Chinese personal gloss', () => {
    expect(meaningFor('printers', '我的打印机')).toBe('我的打印机')
    expect(meaningFor('printers', '  n. 个人：打印机  ')).toBe('n. 个人：打印机')
    expect(meaningFor('printers', 'personal note')).toBe(CURATED.printers)
    expect(meaningFor('printers', '')).toBe(CURATED.printers)
  })

  it('returns curated Chinese glosses and normalizes lookup only', () => {
    for (const [word, gloss] of Object.entries(CURATED)) expect(meaningFor(word)).toBe(gloss)
    expect(meaningFor('  Printers  ')).toBe(CURATED.printers)
    expect(meaningFor('CAFÉ')).toBe(glosses['café'])
    expect(meaningFor('cafe\u0301')).toBe(glosses['café'])
    expect(meaningFor('cafe')).toBe(CURATED.cafe)
  })

  it('uses small trusted forms only when the exact form is absent', () => {
    expect(glosses.deserts).toBeUndefined()
    expect(meaningFor('deserts')).toBe(glosses.desert)
    expect(meaningFor('deserted')).toBe(glosses.desert)
    expect(meaningFor('deserting')).toBe(glosses.desert)
    expect(glosses.drying).toBeUndefined()
    expect(meaningFor('drying')).toBe(glosses.dry)
    expect(meaningFor('drying')).toContain('干')
  })

  it('uses project data for words missing from both the map and listeningWords', () => {
    expect(listeningWords.anniversary).toBeUndefined()
    expect(glosses.anniversary).toBeUndefined()
    expect(meaningFor('anniversary')).toBe('周年纪念日')
    expect(meaningFor('0400 112 233')).toBe('电话号码（按位听写）')
  })

  it('returns an empty string instead of inventing a gloss', () => {
    expect(meaningFor('zzzznotaword')).toBe('')
    expect(meaningFor('zzzznotaword', 'english only')).toBe('')
    expect(meaningFor('')).toBe('')
    expect(meaningFor(null)).toBe('')
    expect(meaningFor('two zzzz words')).toBe('')
  })

  it('ships only compact non-empty Chinese glosses without bare morphology stubs', () => {
    const entries = Object.entries(glosses)
    expect(entries.length).toBeGreaterThan(0)
    const bareStub = /^(?:[a-z]+\.\s*)?[（(]?[A-Za-z][A-Za-z' -]*的(?:复数|过去式|过去分词|现在分词|第三人称单数|比较级|最高级)[）)]?$/i
    for (const [headword, gloss] of entries) {
      expect(headword).toBe(headword.trim().toLowerCase())
      expect(typeof gloss).toBe('string')
      expect(gloss.trim()).toBe(gloss)
      expect(gloss).toMatch(/[\u3400-\u9fff]/)
      expect(gloss).not.toMatch(bareStub)
    }
  })

  it('covers every listeningWords entry with a Chinese gloss', () => {
    const keys = Object.keys(listeningWords)
    expect(Object.keys(glosses).length).toBeGreaterThanOrEqual(keys.length)
    expect(keys.filter(word => !meaningFor(word))).toEqual([])
    for (const key of keys) expect(glosses[key]).toMatch(/[\u3400-\u9fff]/)
  })
})
