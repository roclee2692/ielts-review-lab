import { describe, expect, it } from 'vitest'
import {
  BUNDLED_PAPERS,
  UNIT_PAPERS,
  getBundledPaper,
  isBundledPaper,
  isValidBundledPaper,
  validateBundledPaper,
} from './paperLibrary.js'

// 纯合成测试夹具：虚构海港小镇内容，不包含任何真实试卷题干/标题/音频细节。
function syntheticQuestions(prefix, from, count) {
  return Array.from({ length: count }, (_, i) => {
    const number = from + i
    return {
      id: `${prefix}${number}`,
      number,
      type: 'gap',
      prompt: `Synthetic ${prefix} question ${number}: the harbour boats returned before ______.`,
      instruction: 'ONE WORD ONLY',
      key: `answer${number}`,
    }
  })
}

function syntheticPassageText(topic) {
  return [
    `The fictional town described in this synthetic ${topic} passage maintained its harbour lanterns throughout the year.`,
    'Volunteers recorded tides in notebooks and compared the entries every Sunday morning at the market hall.',
    'A narrow footpath linked the boathouse, the clock tower and the orchard above the stone quay.',
    'During spring festivals, bakers sold spice buns while schoolchildren painted weather vanes for the parade.',
    'Engineers later replaced the wooden pier steps with brick steps that drained quickly after rain.',
    'Local gardeners planted salt-tolerant herbs along the harbour wall to reduce erosion from winter storms.',
  ].join(' ')
}

export function makeValidSyntheticPaper() {
  return {
    id: 'c18-t2',
    book: 18,
    test: 2,
    title: 'Synthetic Practice Paper C18 Test 2 (fictional fixture)',
    source: 'Synthetic fixture publisher',
    originLabel: '第三方整理',
    isSyntheticSample: false,
    durationMinutes: { listening: 30, reading: 60, writing: 60 },
    audioManifest: {
      reviewSeconds: 120,
      parts: [1, 2, 3, 4].map(part => ({
        part,
        file: `c18-t2/part${part}.mp3`,
        durationSec: 120 + part,
      })),
    },
    listening: {
      totalQuestions: 40,
      parts: [1, 2, 3, 4].map(part => ({
        part,
        title: `Synthetic Listening Part ${part}`,
        questions: syntheticQuestions('sl', (part - 1) * 10 + 1, 10),
      })),
    },
    reading: {
      totalQuestions: 40,
      passages: [
        { part: 1, title: 'Synthetic Passage One', passage: syntheticPassageText('first'), questions: syntheticQuestions('sr', 1, 14) },
        { part: 2, title: 'Synthetic Passage Two', passage: syntheticPassageText('second'), questions: syntheticQuestions('sr', 15, 13) },
        { part: 3, title: 'Synthetic Passage Three', passage: syntheticPassageText('third'), questions: syntheticQuestions('sr', 28, 13) },
      ],
    },
    writing: {
      task1: {
        id: 'sw1',
        taskNumber: 1,
        title: 'Synthetic Writing Task 1',
        prompt: 'The chart below shows fictional weekly visits to a harbour library over four seasons. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
        minWords: 150,
      },
      task2: {
        id: 'sw2',
        taskNumber: 2,
        title: 'Synthetic Writing Task 2',
        prompt: 'Some people believe that small towns should spend public money on harbour festivals rather than on road repairs. To what extent do you agree or disagree? Give reasons for your answer and include examples from your own knowledge. Write at least 250 words.',
        minWords: 250,
      },
    },
  }
}

function syntheticSourceMeta(suffix) {
  return {
    sourceId: `synthetic-source-${suffix}`,
    sourceTitle: 'Synthetic Source Title',
    originalTitle: 'Synthetic Original Title',
    titleCn: '合成来源标题',
    topic: 'harbour',
    qualityType: 'high',
  }
}

export function makeValidSyntheticPairedPaper() {
  const readingCounts = [14, 13, 13]
  let readingStart = 1
  return {
    id: 'j01',
    kind: 'paired',
    title: '精选听读 01',
    source: '第三方公开练习 · 根据题名核对',
    originLabel: '精选听读',
    isSyntheticSample: false,
    durationMinutes: { listening: 32, reading: 60 },
    audioManifest: {
      reviewSeconds: 120,
      parts: [1, 2, 3, 4].map(part => ({
        part,
        file: `j01/part${part}.mp3`,
        durationSec: 120 + part,
      })),
    },
    listening: {
      totalQuestions: 40,
      parts: [1, 2, 3, 4].map(part => ({
        part,
        title: `Synthetic Paired Listening Part ${part}`,
        ...syntheticSourceMeta(part),
        questions: syntheticQuestions('jpl', (part - 1) * 10 + 1, 10),
      })),
    },
    reading: {
      totalQuestions: 40,
      passages: readingCounts.map((count, index) => {
        const passage = {
          part: index + 1,
          title: `Synthetic Paired Passage ${index + 1}`,
          ...syntheticSourceMeta(index + 1),
          passage: syntheticPassageText(`paired ${index + 1}`),
          questions: syntheticQuestions('jpr', readingStart, count),
        }
        readingStart += count
        return passage
      }),
    },
  }
}

export function makeValidSyntheticUnitListeningPaper() {
  return {
    id: 'p0123456789ab',
    kind: 'unit',
    section: 'listening',
    title: 'Synthetic Unit Listening (fictional fixture)',
    subtitle: 'Synthetic Source Title',
    source: 'Synthetic fixture publisher',
    originLabel: '按篇练习',
    isSyntheticSample: false,
    durationMinutes: { listening: 12 },
    audioManifest: {
      reviewSeconds: 120,
      parts: [{ part: 1, file: 'p0123456789ab/part1.mp3', durationSec: 311 }],
    },
    listening: {
      totalQuestions: 10,
      parts: [{
        part: 1,
        originalPart: 2,
        title: 'Synthetic Unit Listening Part',
        ...syntheticSourceMeta('u1'),
        questions: syntheticQuestions('ul', 1, 10),
      }],
    },
  }
}

export function makeValidSyntheticUnitReadingPaper(count = 13) {
  return {
    id: 'pabcdef012345',
    kind: 'unit',
    section: 'reading',
    title: 'Synthetic Unit Reading (fictional fixture)',
    subtitle: 'Synthetic Source Title',
    source: 'Synthetic fixture publisher',
    originLabel: '按篇练习',
    isSyntheticSample: false,
    durationMinutes: { reading: 20 },
    reading: {
      totalQuestions: count,
      passages: [{
        part: 1,
        originalPart: 2,
        title: 'Synthetic Unit Passage',
        ...syntheticSourceMeta('u2'),
        passage: syntheticPassageText('unit'),
        questions: syntheticQuestions('ur', 1, count),
      }],
    },
  }
}

function expectInvalidFor(makePaper, mutate) {
  const paper = makePaper()
  mutate(paper)
  expect(validateBundledPaper(paper).length).toBeGreaterThan(0)
  expect(isValidBundledPaper(paper)).toBe(false)
}

function expectInvalid(mutate) {
  expectInvalidFor(makeValidSyntheticPaper, mutate)
}

describe('validateBundledPaper · synthetic valid paper', () => {
  it('accepts a structurally complete synthetic paper', () => {
    const paper = makeValidSyntheticPaper()
    expect(validateBundledPaper(paper)).toEqual([])
    expect(isValidBundledPaper(paper)).toBe(true)
  })

  it('accepts an either-order pair with distinct keys and a png figure', () => {
    const paper = makeValidSyntheticPaper()
    const pair = paper.listening.parts[0].questions.slice(0, 2)
    pair[0].answerGroup = 'synthetic-pair'
    pair[1].answerGroup = 'synthetic-pair'
    pair[0].figureUrl = 'data:image/png;base64,iVBORw0KGgo='
    expect(validateBundledPaper(paper)).toEqual([])
  })

  it('accepts .m4a audio files with the exact bundled path shape', () => {
    const paper = makeValidSyntheticPaper()
    paper.audioManifest.parts.forEach((entry, i) => {
      entry.file = `c18-t2/part${i + 1}.m4a`
    })
    expect(validateBundledPaper(paper)).toEqual([])
  })

  it('accepts a validated jpeg figure', () => {
    const paper = makeValidSyntheticPaper()
    paper.reading.passages[0].questions[0].figureUrl = 'data:image/jpeg;base64,/9j/2Q=='
    expect(validateBundledPaper(paper)).toEqual([])
  })

  it('accepts matching options with roman numerals or Chinese punctuation and plain-letter keys', () => {
    const paper = makeValidSyntheticPaper()
    const matching = paper.listening.parts[0].questions[0]
    matching.type = 'matching'
    matching.options = ['Ⅰ、Synthetic harbour option', 'Ⅱ. Synthetic orchard option', 'Ⅲ、Synthetic market option']
    matching.key = 'B'
    const multi = paper.listening.parts[0].questions[1]
    multi.type = 'mcq-multi'
    multi.options = ['Alpha harbour text', 'Beta orchard text', 'Gamma market text', 'Delta tower text']
    multi.key = 'A、C'
    expect(validateBundledPaper(paper)).toEqual([])
  })
})

describe('validateBundledPaper · synthetic paired paper', () => {
  it('accepts a structurally complete synthetic paired paper', () => {
    const paper = makeValidSyntheticPairedPaper()
    expect(validateBundledPaper(paper)).toEqual([])
    expect(isValidBundledPaper(paper)).toBe(true)
  })

  it('rejects paired mismatches and ambiguous extra data', () => {
    const bad = (mutate) => expectInvalidFor(makeValidSyntheticPairedPaper, mutate)
    bad(p => { p.id = 'j00' })
    bad(p => { p.id = 'j21' })
    bad(p => { p.id = 'j1' })
    bad(p => { p.id = 'c18-t2' })
    bad(p => { delete p.kind })
    bad(p => { p.title = '精选听读 02' })
    bad(p => { p.originLabel = '第三方整理' })
    bad(p => { p.section = 'listening' })
    bad(p => { p.writing = makeValidSyntheticPaper().writing })
    bad(p => { p.durationMinutes.writing = 60 })
    bad(p => { p.durationMinutes.reading = 30 })
    bad(p => { p.durationMinutes.listening = 0 })
    bad(p => { delete p.listening })
    bad(p => { p.listening.parts.pop() })
    bad(p => { p.listening.parts[0].questions.pop() })
    bad(p => { p.listening.totalQuestions = 39 })
    bad(p => { p.reading.passages.pop() })
    bad(p => { p.reading.passages[0].questions.pop() })
    bad(p => { p.reading.totalQuestions = 39 })
    bad(p => { p.audioManifest.parts[0].file = 'j01/part2.mp3' })
    bad(p => { p.audioManifest.parts[1].part = 1 })
    bad(p => { p.audioManifest.parts.pop() })
    bad(p => { p.audioManifest.reviewSeconds = 90 })
    bad(p => { p.audioManifest.parts[2].durationSec = 0 })
    bad(p => { p.reading.passages[0].questions[0].id = p.listening.parts[0].questions[0].id })
    bad(p => { p.listening.parts[0].sourceTitle = '' })
    bad(p => { p.reading.passages[1].topic = 'TODO' })
  })
})

describe('validateBundledPaper · synthetic unit papers', () => {
  it('accepts synthetic listening and reading units', () => {
    expect(validateBundledPaper(makeValidSyntheticUnitListeningPaper())).toEqual([])
    for (const count of [12, 13, 14]) {
      expect(validateBundledPaper(makeValidSyntheticUnitReadingPaper(count))).toEqual([])
    }
  })

  it('rejects listening unit mismatches and ambiguous extra data', () => {
    const bad = (mutate) => expectInvalidFor(makeValidSyntheticUnitListeningPaper, mutate)
    bad(p => { p.id = 'p0123456789AB' })
    bad(p => { p.id = 'p0123456789a' })
    bad(p => { p.id = 'p0123456789abc' })
    bad(p => { p.id = 'j01' })
    bad(p => { delete p.kind })
    bad(p => { p.kind = 'paired' })
    bad(p => { p.originLabel = '精选听读' })
    bad(p => { p.section = 'reading' })
    bad(p => { delete p.section })
    bad(p => { p.section = 'writing' })
    bad(p => { p.reading = makeValidSyntheticUnitReadingPaper().reading })
    bad(p => { delete p.listening })
    bad(p => { p.writing = makeValidSyntheticPaper().writing })
    bad(p => { p.durationMinutes.reading = 20 })
    bad(p => { p.durationMinutes.writing = 60 })
    bad(p => { p.durationMinutes.listening = 0 })
    bad(p => { p.listening.totalQuestions = 9 })
    bad(p => { p.listening.parts[0].questions.pop() })
    bad(p => { p.listening.parts[0].questions[0].number = 2 })
    bad(p => { p.listening.parts.push({ ...p.listening.parts[0], part: 2 }) })
    bad(p => { p.listening.parts[0].part = 2 })
    bad(p => { p.listening.parts[0].originalPart = 5 })
    bad(p => { p.listening.parts[0].originalPart = 0 })
    bad(p => { p.audioManifest.parts[0].file = 'p0123456789ab/part2.mp3' })
    bad(p => { p.audioManifest.parts.push({ part: 1, file: 'p0123456789ab/part1.mp3', durationSec: 10 }) })
    bad(p => { p.audioManifest.reviewSeconds = 60 })
    bad(p => { p.audioManifest.parts[0].durationSec = -1 })
    bad(p => { p.listening.parts[0].questions[1].id = p.listening.parts[0].questions[0].id })
  })

  it('rejects reading unit mismatches and ambiguous extra data', () => {
    const bad = (mutate) => expectInvalidFor(makeValidSyntheticUnitReadingPaper, mutate)
    bad(p => { p.durationMinutes.reading = 60 })
    bad(p => { p.durationMinutes.listening = 20 })
    bad(p => { p.durationMinutes.writing = 60 })
    bad(p => { p.audioManifest = { reviewSeconds: 120, parts: [{ part: 1, file: 'pabcdef012345/part1.mp3', durationSec: 10 }] } })
    bad(p => { p.reading.totalQuestions = 11 })
    bad(p => { p.reading.totalQuestions = 15 })
    bad(p => { p.reading.passages[0].questions.pop() })
    bad(p => { p.reading.passages.push({ ...p.reading.passages[0], part: 2 }) })
    bad(p => { p.reading.passages[0].part = 2 })
    bad(p => { p.reading.passages[0].originalPart = 4 })
    bad(p => { p.listening = makeValidSyntheticUnitListeningPaper().listening })
    bad(p => { delete p.reading })
    bad(p => { p.writing = makeValidSyntheticPaper().writing })
    bad(p => { p.section = 'listening' })
    bad(p => { p.reading.passages[0].passage = 'Too short.' })
    bad(p => { p.reading.passages[0].questions[0].number = 0 })
  })
})

describe('validateBundledPaper · rejections', () => {
  it('rejects missing/placeholder prompts and keys', () => {
    expectInvalid(p => { delete p.listening.parts[0].questions[0].prompt })
    expectInvalid(p => { p.reading.passages[0].questions[0].prompt = 'Lorem ipsum dolor sit amet' })
    expectInvalid(p => { delete p.listening.parts[1].questions[2].key })
    expectInvalid(p => { p.reading.passages[1].questions[0].key = 'TODO/' })
    expectInvalid(p => { p.listening.parts[0].questions[0].key = '' })
  })

  it('rejects duplicate ids and non-sequential numbers', () => {
    expectInvalid(p => { p.reading.passages[0].questions[1].id = p.listening.parts[0].questions[0].id })
    expectInvalid(p => { p.listening.parts[0].questions[1].number = 1 })
    expectInvalid(p => { p.reading.passages[2].questions[12].number = 41 })
  })

  it('rejects wrong section lengths', () => {
    expectInvalid(p => { p.listening.parts[0].questions.pop() })
    expectInvalid(p => { p.listening.parts.pop() })
    expectInvalid(p => { p.listening.totalQuestions = 39 })
    expectInvalid(p => { p.reading.passages.pop(); p.reading.passages[1].questions = p.reading.passages[1].questions.slice(0, 12) })
    expectInvalid(p => { p.reading.passages[0].questions.pop() })
  })

  it('rejects placeholder passages and missing writing tasks', () => {
    expectInvalid(p => { p.reading.passages[1].passage = 'Lorem ipsum.' })
    expectInvalid(p => { p.reading.passages[0].passage = '   ' })
    expectInvalid(p => { delete p.writing.task2 })
    expectInvalid(p => { p.writing.task1.prompt = 'TODO write a prompt here later' })
  })

  it('rejects unsafe or mismatched audio assets, durations and metadata', () => {
    expectInvalid(p => { p.audioManifest.parts[0].file = 'part1.mp3' })
    expectInvalid(p => { p.audioManifest.parts[0].file = '../c18-t2/part1.mp3' })
    expectInvalid(p => { p.audioManifest.parts[0].file = 'https://example.invalid/c18-t2/part1.mp3' })
    expectInvalid(p => { p.audioManifest.parts[0].file = 'c18-t2/part2.mp3' })
    expectInvalid(p => { p.audioManifest.reviewSeconds = 60 })
    expectInvalid(p => { p.audioManifest.parts[2].durationSec = 0 })
    expectInvalid(p => { p.durationMinutes.reading = 30 })
    expectInvalid(p => { p.listening.parts[0].audioUrl = 'https://example.invalid/part1.mp3' })
  })

  it('rejects bad identity metadata', () => {
    expectInvalid(p => { p.kind = 123 })
    expectInvalid(p => { p.kind = 'paired' })
    expectInvalid(p => { p.section = 'listening' })
    expectInvalid(p => { p.isSyntheticSample = true })
    expectInvalid(p => { p.originLabel = '未注明来源' })
    expectInvalid(p => { p.id = 'synthetic-paper' })
    expectInvalid(p => { p.book = 17 })
    expectInvalid(p => { p.test = 3 })
    expectInvalid(p => { p.title = 'TODO' })
  })

  it('rejects non-image or type-mismatched figure urls', () => {
    expectInvalid(p => { p.listening.parts[0].questions[0].figureUrl = 'https://example.invalid/figure.png' })
    expectInvalid(p => { p.listening.parts[0].questions[0].figureUrl = 'data:image/png;base64,/9j/2Q==' })
    expectInvalid(p => { p.listening.parts[0].questions[0].figureUrl = 'data:image/jpeg;base64,iVBORw0KGgo=' })
    expectInvalid(p => { p.listening.parts[0].questions[0].figureUrl = 'data:image/jpeg;base64,/9j/' })
    expectInvalid(p => { p.listening.parts[0].questions[0].figureUrl = 'data:image/gif;base64,R0lGODlhAQABAAAAADs=' })
    expectInvalid(p => { p.listening.parts[0].questions[0].figureUrl = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })
    expectInvalid(p => { p.listening.parts[0].questions[0].figureUrl = 'javascript:alert(1)' })
  })

  it('rejects malformed answerGroup pairs', () => {
    expectInvalid(p => { p.listening.parts[0].questions[0].answerGroup = 'solo-group' })
    expectInvalid(p => {
      const qs = p.listening.parts[0].questions
      qs[0].answerGroup = 'trio'
      qs[1].answerGroup = 'trio'
      qs[2].answerGroup = 'trio'
    })
    expectInvalid(p => {
      const qs = p.listening.parts[0].questions
      qs[0].answerGroup = 'dup-pair'
      qs[1].answerGroup = 'dup-pair'
      qs[1].key = qs[0].key
    })
    expectInvalid(p => {
      const qs = p.reading.passages[0].questions
      qs[0].answerGroup = 'overlap-pair'
      qs[1].answerGroup = 'overlap-pair'
      qs[1].key = `${qs[0].key}/other${qs[1].number}`
    })
  })

  it('rejects non-objects', () => {
    expect(validateBundledPaper(null).length).toBeGreaterThan(0)
    expect(validateBundledPaper('paper').length).toBeGreaterThan(0)
    expect(isValidBundledPaper(undefined)).toBe(false)
  })
})

describe('BUNDLED_PAPERS registry identity', () => {
  it('exposes an array whose members all pass validation', () => {
    expect(Array.isArray(BUNDLED_PAPERS)).toBe(true)
    for (const paper of BUNDLED_PAPERS) {
      expect(isValidBundledPaper(paper)).toBe(true)
      expect(getBundledPaper(paper.id)).toBe(paper)
      expect(isBundledPaper(paper)).toBe(true)
    }
  })

  it('returns null for absent ids and rejects forged copies by identity', () => {
    expect(getBundledPaper('c99-t9')).toBeNull()
    expect(getBundledPaper(null)).toBeNull()
    expect(getBundledPaper(undefined)).toBeNull()
    const forged = makeValidSyntheticPaper()
    expect(isBundledPaper(forged)).toBe(false)
    expect(isBundledPaper({ ...forged })).toBe(false)
    expect(isBundledPaper(null)).toBe(false)
    expect(isBundledPaper(undefined)).toBe(false)
    expect(isValidBundledPaper(forged)).toBe(true)
    const forgedUnit = makeValidSyntheticUnitListeningPaper()
    expect(isValidBundledPaper(forgedUnit)).toBe(true)
    expect(isBundledPaper(forgedUnit)).toBe(false)
  })

  it('exposes UNIT_PAPERS separately while getBundledPaper resolves units by identity', () => {
    expect(Array.isArray(UNIT_PAPERS)).toBe(true)
    for (const paper of UNIT_PAPERS) {
      expect(paper.kind).toBe('unit')
      expect(isValidBundledPaper(paper)).toBe(true)
      expect(getBundledPaper(paper.id)).toBe(paper)
      expect(isBundledPaper(paper)).toBe(true)
      expect(BUNDLED_PAPERS.includes(paper)).toBe(false)
    }
    for (const paper of BUNDLED_PAPERS) {
      expect(paper.kind).not.toBe('unit')
    }
    const allIds = [...BUNDLED_PAPERS, ...UNIT_PAPERS].map(p => p.id)
    expect(new Set(allIds).size).toBe(allIds.length)
  })

  it('orders Cambridge books descending, tests ascending, paired next, mlp last', () => {
    const rank = (paper) => {
      const cambridge = String(paper.id).match(/^c(\d+)-t(\d+)$/)
      if (cambridge) return { group: 0, book: -Number(cambridge[1]), test: Number(cambridge[2]) }
      const paired = String(paper.id).match(/^j(\d{2})$/)
      if (paired) return { group: 1, book: 0, test: Number(paired[1]) }
      return { group: 2, book: 0, test: Number(String(paper.id).match(/\d+$/)?.[0] ?? 0) }
    }
    for (let i = 1; i < BUNDLED_PAPERS.length; i += 1) {
      const a = rank(BUNDLED_PAPERS[i - 1])
      const b = rank(BUNDLED_PAPERS[i])
      const ordered = a.group < b.group
        || (a.group === b.group && (a.book < b.book || (a.book === b.book && a.test <= b.test)))
      expect(ordered).toBe(true)
    }
    const ids = BUNDLED_PAPERS.map(p => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
