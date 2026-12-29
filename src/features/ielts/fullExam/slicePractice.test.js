// slicePractice 纯函数测试：全部虚构夹具（结构照精选听读 paired 卷形，不含真实题目内容）。
// 覆盖：paired+整数 index 切单篇、原 part/题号/音频清单精确映射、原卷不被改动，
// 以及实际音频时长（含 reviewSeconds 显式 0）的判定。
import { describe, expect, test } from 'vitest'
import {
  actualListeningDurationMs,
  createPairedSlice,
  manifestPartDurationMs,
  manifestReviewDurationMs,
  resolveSliceAudioSource,
} from './slicePractice.js'

const makePart = (part, startNumber) => ({
  part,
  title: `Synthetic Part ${part}`,
  questions: Array.from({ length: 10 }, (_, i) => ({
    id: `syn-l${startNumber + i}`,
    number: startNumber + i,
    type: 'gap',
    prompt: `Synthetic prompt ${startNumber + i}: ______.`,
    key: 'alpha',
  })),
})

const pairedListeningExam = {
  id: 'synpaired01',
  kind: 'paired',
  title: 'Synthetic Paired Listening',
  isSyntheticSample: true,
  durationMinutes: { listening: 30, reading: 60 },
  listening: {
    totalQuestions: 40,
    parts: [makePart(1, 1), makePart(2, 11), makePart(3, 21), makePart(4, 31)],
  },
  audioManifest: {
    reviewSeconds: 120,
    parts: [1, 2, 3, 4].map((part) => ({
      part,
      file: `synpaired01/part${part}.mp3`,
      durationSec: 500 + part * 10,
    })),
  },
}

const makePassage = (part, startNumber, count) => ({
  part,
  title: `Synthetic Passage ${part}`,
  passage: 'Synthetic passage text used only for component tests.',
  questions: Array.from({ length: count }, (_, i) => ({
    id: `syn-r${startNumber + i}`,
    number: startNumber + i,
    type: 'gap',
    prompt: `Synthetic blank ${startNumber + i}: ______.`,
    key: 'alpha',
  })),
})

const pairedReadingExam = {
  id: 'synpaired01',
  kind: 'paired',
  title: 'Synthetic Paired Reading',
  isSyntheticSample: true,
  durationMinutes: { listening: 30, reading: 60 },
  reading: {
    totalQuestions: 40,
    passages: [makePassage(1, 1, 13), makePassage(2, 14, 13), makePassage(3, 27, 14)],
  },
}

describe('createPairedSlice eligibility', () => {
  test('only kind==="paired" with an in-range integer index slices; everything else returns null', () => {
    expect(createPairedSlice(pairedListeningExam, 'listening', undefined)).toBeNull()
    expect(createPairedSlice(pairedListeningExam, 'listening', null)).toBeNull()
    expect(createPairedSlice(pairedListeningExam, 'listening', 1.5)).toBeNull()
    expect(createPairedSlice(pairedListeningExam, 'listening', -1)).toBeNull()
    expect(createPairedSlice(pairedListeningExam, 'listening', 4)).toBeNull()
    expect(createPairedSlice(pairedListeningExam, 'writing', 1)).toBeNull()
    // 整卷 / 按篇 / 无 kind 的旧卷一律不切片（沿用整卷+直达跳转口径）。
    expect(createPairedSlice({ ...pairedListeningExam, kind: 'full' }, 'listening', 1)).toBeNull()
    expect(createPairedSlice({ ...pairedListeningExam, kind: 'unit' }, 'listening', 0)).toBeNull()
    const noKind = { ...pairedListeningExam }
    delete noKind.kind
    expect(createPairedSlice(noKind, 'listening', 1)).toBeNull()
    expect(createPairedSlice(null, 'listening', 1)).toBeNull()
  })

  test('index 0 slices the first part too (integer zero is a real slice target)', () => {
    const slice = createPairedSlice(pairedListeningExam, 'listening', 0)
    expect(slice).not.toBeNull()
    expect(slice.index).toBe(0)
    expect(slice.exam.listening.parts).toHaveLength(1)
    expect(slice.exam.listening.parts[0].part).toBe(1)
  })
})

describe('createPairedSlice listening view', () => {
  test('Part 2 slice keeps the real container, original numbers 11-20, ids and exact manifest entry', () => {
    const slice = createPairedSlice(pairedListeningExam, 'listening', 1)
    expect(slice).not.toBeNull()
    expect(slice.part).toBe(2)
    // 容器对象原样保留（同一引用），不重编号。
    expect(slice.exam.listening.parts[0]).toBe(pairedListeningExam.listening.parts[1])
    expect(slice.exam.listening.parts[0].questions.map((q) => q.number))
      .toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
    expect(slice.exam.listening.parts[0].questions.map((q) => q.id))
      .toEqual(pairedListeningExam.listening.parts[1].questions.map((q) => q.id))
    expect(slice.exam.listening.totalQuestions).toBe(10)
    // 音频清单精确映射到同 Part 条目：同一条目对象，file/part/durationSec 不变。
    expect(slice.exam.audioManifest.parts).toHaveLength(1)
    expect(slice.exam.audioManifest.parts[0]).toBe(pairedListeningExam.audioManifest.parts[1])
    expect(slice.exam.audioManifest.parts[0]).toEqual({
      part: 2, file: 'synpaired01/part2.mp3', durationSec: 520,
    })
    expect(slice.exam.audioManifest.reviewSeconds).toBe(120)
    expect(slice.exam.id).toBe('synpaired01')
    expect(actualListeningDurationMs(slice.exam.audioManifest)).toBe((520 + 120) * 1000)
  })

  test('slicing never mutates the source exam', () => {
    createPairedSlice(pairedListeningExam, 'listening', 2)
    createPairedSlice(pairedReadingExam, 'reading', 1)
    expect(pairedListeningExam.listening.parts).toHaveLength(4)
    expect(pairedListeningExam.audioManifest.parts).toHaveLength(4)
    expect(pairedReadingExam.reading.passages).toHaveLength(3)
    expect(pairedReadingExam.durationMinutes.reading).toBe(60)
  })

  test('missing manifest entry yields an empty parts list instead of borrowing another part', () => {
    const exam = {
      ...pairedListeningExam,
      audioManifest: { reviewSeconds: 0, parts: [{ part: 1, file: 'synpaired01/part1.mp3', durationSec: 300 }] },
    }
    const slice = createPairedSlice(exam, 'listening', 1)
    expect(slice.exam.audioManifest.parts).toEqual([])
    expect(slice.exam.audioManifest.reviewSeconds).toBe(0)
    expect(actualListeningDurationMs(slice.exam.audioManifest)).toBeNull()
  })
})

describe('resolveSliceAudioSource provenance', () => {
  test('a real slice resolves to its exact parent, index, part and source manifest entry', () => {
    const slice = createPairedSlice(pairedListeningExam, 'listening', 1)
    const source = resolveSliceAudioSource(slice.exam)
    expect(source.parent).toBe(pairedListeningExam)
    expect(source.index).toBe(1)
    expect(source.part).toBe(2)
    // 条目是原清单同一对象、原文件不变（part2 绝不重编号为 part1）。
    expect(source.entry).toBe(pairedListeningExam.audioManifest.parts[1])
    expect(source.entry.file).toBe('synpaired01/part2.mp3')
    const first = createPairedSlice(pairedListeningExam, 'listening', 0)
    expect(resolveSliceAudioSource(first.exam)).toMatchObject({ index: 0, part: 1 })
    expect(resolveSliceAudioSource(first.exam).entry.file).toBe('synpaired01/part1.mp3')
    const fourth = createPairedSlice(pairedListeningExam, 'listening', 3)
    expect(resolveSliceAudioSource(fourth.exam)).toMatchObject({ index: 3, part: 4 })
    expect(resolveSliceAudioSource(fourth.exam).entry).toBe(pairedListeningExam.audioManifest.parts[3])
  })

  test('clones, forged lookalikes, the parent itself and reading slices never resolve', () => {
    const slice = createPairedSlice(pairedListeningExam, 'listening', 1)
    // 同 id 的浅克隆外壳与条目克隆都不是真实切片对象。
    expect(resolveSliceAudioSource({ ...slice.exam })).toBeNull()
    expect(resolveSliceAudioSource(pairedListeningExam)).toBeNull()
    expect(resolveSliceAudioSource(null)).toBeNull()
    expect(resolveSliceAudioSource(createPairedSlice(pairedReadingExam, 'reading', 1).exam)).toBeNull()
    const entryClone = createPairedSlice(pairedListeningExam, 'listening', 1)
    entryClone.exam.audioManifest.parts[0] = { ...entryClone.exam.audioManifest.parts[0] }
    expect(resolveSliceAudioSource(entryClone.exam)).toBeNull()
    const containerSwap = createPairedSlice(pairedListeningExam, 'listening', 1)
    containerSwap.exam.listening.parts[0] = pairedListeningExam.listening.parts[0]
    expect(resolveSliceAudioSource(containerSwap.exam)).toBeNull()
  })

  test('a slice whose part has no source entry still resolves provenance with entry null', () => {
    const exam = {
      ...pairedListeningExam,
      audioManifest: { reviewSeconds: 0, parts: [{ part: 1, file: 'synpaired01/part1.mp3', durationSec: 300 }] },
    }
    const slice = createPairedSlice(exam, 'listening', 1)
    const source = resolveSliceAudioSource(slice.exam)
    expect(source.parent).toBe(exam)
    expect(source.part).toBe(2)
    expect(source.entry).toBeNull()
  })
})

describe('createPairedSlice reading view', () => {
  test('passage 2 slice keeps original numbers 14-26 and splits the 60-minute budget per passage', () => {
    const slice = createPairedSlice(pairedReadingExam, 'reading', 1)
    expect(slice).not.toBeNull()
    expect(slice.part).toBe(2)
    expect(slice.exam.reading.passages[0]).toBe(pairedReadingExam.reading.passages[1])
    expect(slice.exam.reading.passages[0].part).toBe(2)
    expect(slice.exam.reading.passages[0].questions.map((q) => q.number))
      .toEqual(Array.from({ length: 13 }, (_, i) => 14 + i))
    expect(slice.exam.reading.totalQuestions).toBe(13)
    expect(slice.exam.durationMinutes.reading).toBe(20)
  })
})

describe('actualListeningDurationMs', () => {
  test('sums every part duration plus reviewSeconds, honouring an explicit zero review', () => {
    const manifest = {
      reviewSeconds: 90,
      parts: [{ part: 1, durationSec: 600 }, { part: 2, durationSec: 612.5 }],
    }
    expect(actualListeningDurationMs(manifest)).toBe(1_302_500)
    expect(actualListeningDurationMs({ ...manifest, reviewSeconds: 0 })).toBe(1_212_500)
    expect(manifestReviewDurationMs({ ...manifest, reviewSeconds: 0 })).toBe(0)
    expect(manifestReviewDurationMs({ parts: manifest.parts })).toBe(120_000)
    expect(manifestReviewDurationMs({ reviewSeconds: -5, parts: manifest.parts })).toBe(120_000)
  })

  test('returns null unless every part carries a positive finite duration', () => {
    expect(actualListeningDurationMs(null)).toBeNull()
    expect(actualListeningDurationMs({})).toBeNull()
    expect(actualListeningDurationMs({ reviewSeconds: 120, parts: [] })).toBeNull()
    expect(actualListeningDurationMs({ reviewSeconds: 120, parts: [{ part: 1, durationSec: 0 }] })).toBeNull()
    expect(actualListeningDurationMs({ reviewSeconds: 120, parts: [{ part: 1, durationSec: 300 }, { part: 2 }] })).toBeNull()
    expect(actualListeningDurationMs({ reviewSeconds: 120, parts: [{ part: 1, durationSec: Number.NaN }] })).toBeNull()
  })

  test('manifestPartDurationMs matches by part number exactly', () => {
    const manifest = {
      reviewSeconds: 120,
      parts: [{ part: 1, durationSec: 300 }, { part: 2, durationSec: 480.25 }, { part: 3, durationSec: 0 }],
    }
    expect(manifestPartDurationMs(manifest, 2)).toBe(480_250)
    expect(manifestPartDurationMs(manifest, 3)).toBeNull()
    expect(manifestPartDurationMs(manifest, 4)).toBeNull()
    expect(manifestPartDurationMs(null, 1)).toBeNull()
    // 条目未声明 part 时按位置兜底，但不越位借段。
    const unlabelled = { parts: [{ durationSec: 100 }, { durationSec: 200 }] }
    expect(manifestPartDurationMs(unlabelled, 2)).toBe(200_000)
    expect(manifestPartDurationMs(unlabelled, 3)).toBeNull()
  })
})
