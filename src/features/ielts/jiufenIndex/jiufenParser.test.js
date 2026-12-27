import { beforeEach, describe, expect, it } from 'vitest'
import {
  JIUFEN_INDEX_STORAGE_KEY,
  clearSavedJiufenIndex,
  loadSavedJiufenIndex,
  parseJiufenPastedText,
  saveJiufenIndex,
} from './jiufenParser.js'

describe('jiufenParser', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('exports the required storage key and safely handles empty input', () => {
    expect(JIUFEN_INDEX_STORAGE_KEY).toBe('irl-jiufen-index-v1')
    expect(parseJiufenPastedText('')).toEqual({
      entries: [],
      duplicatesSkipped: 0,
      truncatedTail: null,
      warnings: [],
    })
    expect(parseJiufenPastedText(null)).toEqual({
      entries: [],
      duplicatesSkipped: 0,
      truncatedTail: null,
      warnings: [],
    })
  })

  it('extracts EN/ZH titles, subject, part, version, jijing, highFreq, and accuracy fields', () => {
    const sample = [
      '【阅读】',
      'P1\tThe History of Glass\t玻璃的历史\t(V1)\t超高频\t平均正确率 72.5%\t已做 85%',
      'Passage 2 | Urban Beekeeping 城市养蜂 (V2) | 高频 | 平均 64% | 未做',
      'P3 Cognitive Bias 认知偏差 [机经] 平均正确率 58% 我的正确率 60%',
      '【听力】',
      'Part 4 Coral Reef Restoration 珊瑚礁修复 Recall 平均 67%',
      '【写作】',
      'Task 2 Remote Work Policy 远程办公政策 高频',
    ].join('\n')

    const result = parseJiufenPastedText(sample)
    expect(result.warnings).toEqual([])
    expect(result.truncatedTail).toBeNull()
    expect(result.duplicatesSkipped).toBe(0)
    expect(result.entries).toHaveLength(5)

    const [r1, r2, r3, l4, w2] = result.entries
    expect(r1).toMatchObject({
      titleEn: 'The History of Glass',
      titleZh: '玻璃的历史',
      subject: 'reading',
      part: 1,
      version: 'V1',
      isJijing: false,
      highFreq: '超高频',
      avgAccuracy: 72.5,
      practiced: true,
      userAccuracy: 85,
      truncated: false,
    })
    expect(r1.id).toMatch(/^jf-[0-9a-f]{16}$/)

    expect(r2).toMatchObject({
      titleEn: 'Urban Beekeeping',
      titleZh: '城市养蜂',
      subject: 'reading',
      part: 2,
      version: 'V2',
      isJijing: false,
      highFreq: '高频',
      avgAccuracy: 64,
      practiced: false,
      userAccuracy: null,
      truncated: false,
    })

    expect(r3).toMatchObject({
      titleEn: 'Cognitive Bias',
      titleZh: '认知偏差',
      subject: 'reading',
      part: 3,
      isJijing: true,
      avgAccuracy: 58,
      practiced: true,
      userAccuracy: 60,
    })

    expect(l4).toMatchObject({
      titleEn: 'Coral Reef Restoration',
      titleZh: '珊瑚礁修复',
      subject: 'listening',
      part: 4,
      isJijing: true,
      avgAccuracy: 67,
      practiced: null,
      userAccuracy: null,
    })

    expect(w2).toMatchObject({
      titleEn: 'Remote Work Policy',
      titleZh: '远程办公政策',
      subject: 'writing',
      part: 2,
      highFreq: '高频',
      avgAccuracy: null,
      userAccuracy: null,
    })
  })

  it('handles multi-line wrapped rows and glued single-line rows', () => {
    const wrapped = [
      'P1',
      'The Development of Renewable',
      'Energy Storage Systems',
      '可再生能源储能系统的发展',
      '超高频',
      '平均正确率 64%',
      '未做',
      '',
      'P2 Marine Plastic Pollution and',
      'coastal ecosystems 海洋塑料污染与海岸生态',
      '平均正确率 61% 我的正确率 --',
    ].join('\n')

    const wrappedRes = parseJiufenPastedText(wrapped)
    expect(wrappedRes.entries).toHaveLength(2)
    expect(wrappedRes.entries[0]).toMatchObject({
      subject: 'reading',
      part: 1,
      titleEn: 'The Development of Renewable Energy Storage Systems',
      titleZh: '可再生能源储能系统的发展',
      highFreq: '超高频',
      avgAccuracy: 64,
      practiced: false,
      userAccuracy: null,
    })
    expect(wrappedRes.entries[1]).toMatchObject({
      subject: 'reading',
      part: 2,
      titleEn: 'Marine Plastic Pollution and coastal ecosystems',
      titleZh: '海洋塑料污染与海岸生态',
      avgAccuracy: 61,
      userAccuracy: null,
    })

    const glued = 'P1 Solar Desalination 太阳能淡化 平均72% 已做80% P2 Wind Turbines 风力涡轮 平均66% 未做'
    const gluedRes = parseJiufenPastedText(glued)
    expect(gluedRes.entries).toHaveLength(2)
    expect(gluedRes.entries[0].titleEn).toBe('Solar Desalination')
    expect(gluedRes.entries[0].userAccuracy).toBe(80)
    expect(gluedRes.entries[1].titleEn).toBe('Wind Turbines')
    expect(gluedRes.entries[1].practiced).toBe(false)
    expect(gluedRes.entries[1].userAccuracy).toBeNull()
  })

  it('keeps missing scores strictly null (never 0), while allowing explicit 0%', () => {
    const sample = [
      'P1 Missing Stats Sample 缺失统计样例 未做',
      'P2 Dash Stats Sample 横线统计样例 平均正确率 -- 我的正确率 —',
      'P3 Explicit Zero Sample 显式零分样例 平均正确率 0% 我的正确率 0%',
    ].join('\n')

    const { entries } = parseJiufenPastedText(sample)
    expect(entries).toHaveLength(3)

    expect(entries[0].avgAccuracy).toBeNull()
    expect(entries[0].userAccuracy).toBeNull()
    expect(entries[0].avgAccuracy).not.toBe(0)
    expect(entries[0].userAccuracy).not.toBe(0)

    expect(entries[1].avgAccuracy).toBeNull()
    expect(entries[1].userAccuracy).toBeNull()

    expect(entries[2].avgAccuracy).toBe(0)
    expect(entries[2].userAccuracy).toBe(0)
    expect(entries[2].practiced).toBe(true)
  })

  it('records explicit warnings on truncated final lines without crashing or inventing values', () => {
    const danglingTitle = [
      'P1 Glass History 玻璃历史 平均 72% 未做',
      'P2 The Secret Life of',
    ].join('\n')
    const res1 = parseJiufenPastedText(danglingTitle)
    expect(res1.entries).toHaveLength(2)
    expect(res1.entries[1].truncated).toBe(true)
    expect(res1.entries[1].avgAccuracy).toBeNull()
    expect(res1.entries[1].userAccuracy).toBeNull()
    expect(res1.truncatedTail).toContain('The Secret Life of')
    expect(res1.warnings.length).toBeGreaterThan(0)

    const danglingStat = [
      'P1 Glass History 玻璃历史 平均 72% 未做',
      'P2 Deep Sea Mining 深海采矿 平均正确率',
    ].join('\n')
    const res2 = parseJiufenPastedText(danglingStat)
    expect(res2.entries).toHaveLength(2)
    expect(res2.entries[1].truncated).toBe(true)
    expect(res2.entries[1].avgAccuracy).toBeNull()
    expect(res2.truncatedTail).toContain('平均正确率')
    expect(res2.warnings.length).toBeGreaterThan(0)

    const bareTrailingMarker = [
      'P1 Glass History 玻璃历史 平均 72% 未做',
      'P3',
    ].join('\n')
    const res3 = parseJiufenPastedText(bareTrailingMarker)
    expect(res3.entries).toHaveLength(1)
    expect(res3.truncatedTail).toBe('P3')
    expect(res3.warnings.length).toBeGreaterThan(0)
  })

  it('deduplicates exact repeated pasted lists while keeping distinct V1/V2/V3 versions and stable IDs', () => {
    const list = [
      'P1 Ancient Bridges 古代桥梁 (V1) 平均 74% 未做',
      'P1 Ancient Bridges 古代桥梁 (V2) 平均 68% 未做',
      'P2 Desert Ecology 沙漠生态 平均 65% 已做 80%',
    ].join('\n')

    const duplicatedPaste = `${list}\n${list}`
    const res = parseJiufenPastedText(duplicatedPaste)
    expect(res.entries).toHaveLength(3)
    expect(res.duplicatesSkipped).toBe(3)
    expect(res.entries[0].version).toBe('V1')
    expect(res.entries[1].version).toBe('V2')
    expect(res.entries[0].id).not.toBe(res.entries[1].id)

    // Stable IDs across independent calls
    const resAgain = parseJiufenPastedText(list)
    expect(resAgain.entries.map(e => e.id)).toEqual(res.entries.map(e => e.id))
  })

  it('persists and clears cleaned index in localStorage under JIUFEN_INDEX_STORAGE_KEY', () => {
    const parsed = parseJiufenPastedText('P1 Urban Gardens 城市花园 平均 77% 未做')
    expect(saveJiufenIndex(parsed)).toBe(true)
    const raw = localStorage.getItem(JIUFEN_INDEX_STORAGE_KEY)
    expect(raw).toContain('Urban Gardens')

    const loaded = loadSavedJiufenIndex()
    expect(loaded.entries).toHaveLength(1)
    expect(loaded.entries[0].titleEn).toBe('Urban Gardens')

    expect(clearSavedJiufenIndex()).toBe(true)
    expect(loadSavedJiufenIndex()).toBeNull()
  })
})
