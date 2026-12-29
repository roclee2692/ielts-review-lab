// 分篇练习切片（纯函数）：把精选听读（canonical exam.kind === 'paired'）按
// 单个 Part（听力）/ Passage（阅读）切成一份只含该部分的试卷视图，供单篇
// 练习使用。原卷对象绝不修改：返回的是浅拷贝外壳 + 原样引用的选中容器
// （part/passage 对象、其 questions、命中的 audioManifest 条目均不重编号、
// 不重建），因此题号（如听力 Part 2 的 11–20）、题目 id 与音频文件映射
// 与整卷口径逐字一致。
//
// 触发条件（与整卷直达严格区分）：
// - exam.kind === 'paired' 且 section 为 listening/reading；
// - initialIndex 为整数（含 0）且落在该科真实部分数组范围内。
// 其余情形（无 index 的整卷单科、full/unit/无 kind 旧卷、写作、越界）一律
// 返回 null，由 PaperSection 沿用原有「整卷 + 直达跳转」口径（含既有
// 快照键），分篇练习之外的行为逐字不变。
//
// 时长口径：
// - 听力单篇 = 该 Part 的真实音频时长 + 检查期（见 actualListeningDurationMs）；
// - 阅读单篇 = 整科名义时长均分到每篇（60 分钟 / 3 篇 = 20 分钟）。
//   切片副本的 durationMinutes.reading 按此折算，使外壳既有 explicit→
//   stageDurationMs 回落链无需特判即可给出单篇时长。

const SLICE_SECTIONS = new Set(['listening', 'reading'])
const FALLBACK_READING_MINUTES = 60
const DEFAULT_REVIEW_SECONDS = 120

// 分篇切片溯源（模块私有）：切片外壳是新对象，注册表精确身份校验
// （isBundledPaper）必然认不出它。创建时把 {原卷, 下标, 选中容器,
// 容器 questions 原引用, 原清单条目} 按外壳对象存入 WeakMap（不外泄、
// 不挂在对象字段上——克隆/伪造对象查不到，绝不凭结构冒充）。播放器
// 只能经 resolveSliceAudioSource 取回原卷做精确身份校验、且必须
// 结构仍与创建时一致（见下方）。
const sliceProvenance = new WeakMap()

function groupList(exam, section) {
  if (section === 'listening') return Array.isArray(exam?.listening?.parts) ? exam.listening.parts : []
  if (section === 'reading') return Array.isArray(exam?.reading?.passages) ? exam.reading.passages : []
  return []
}

function containerPartNumber(container, fallbackIndex) {
  const raw = Math.floor(Number(container?.part ?? container?.partNumber))
  return Number.isFinite(raw) && raw >= 1 ? raw : fallbackIndex + 1
}

// 检查期毫秒：清单显式给出的 reviewSeconds（含 0）原样采用；
// 缺席 / 非法 / 负数才回落默认 120s。显式 0 绝不被当作“未设置”。
export function manifestReviewDurationMs(manifest) {
  const raw = manifest?.reviewSeconds
  const value = Number(raw)
  if (raw != null && raw !== '' && Number.isFinite(value) && value >= 0) {
    return Math.round(value * 1000)
  }
  return DEFAULT_REVIEW_SECONDS * 1000
}

// 按 Part 号精确命中的单段音频时长（毫秒）；条目缺失或时长非法返回 null，
// 绝不拿别的 Part 的时长冒充。条目未声明 part 时按数组位置兜底
// （与 Listening 的 manifestByPart 归键口径一致）。
function manifestEntryForPart(manifest, partNumber) {
  const parts = Array.isArray(manifest?.parts) ? manifest.parts : []
  const exact = parts.find((p) => Math.floor(Number(p?.part)) === partNumber)
  if (exact) return exact
  const positional = parts[partNumber - 1]
  return positional && positional.part == null ? positional : undefined
}

export function manifestPartDurationMs(manifest, partNumber) {
  const wanted = Math.floor(Number(partNumber))
  if (!Number.isFinite(wanted) || wanted < 1 || !Array.isArray(manifest?.parts)) return null
  const durationSec = Number(manifestEntryForPart(manifest, wanted)?.durationSec)
  if (!Number.isFinite(durationSec) || durationSec <= 0) return null
  return Math.round(durationSec * 1000)
}

// 清单实际总时长（毫秒）：每一段都必须带正数有限时长才可用——任一段缺
// 时长时求和必然低估、会重现“播一半被计时器切断”的老 bug，故返回 null
// 让调用方回落名义时长。检查期按 manifestReviewDurationMs（显式 0 保留）。
export function actualListeningDurationMs(manifest) {
  const parts = manifest?.parts
  if (!Array.isArray(parts) || parts.length === 0) return null
  let audioSec = 0
  for (const entry of parts) {
    const durationSec = Number(entry?.durationSec)
    if (!Number.isFinite(durationSec) || durationSec <= 0) return null
    audioSec += durationSec
  }
  return Math.round(audioSec * 1000) + manifestReviewDurationMs(manifest)
}

// 切片音频清单：只保留与选中 Part 号精确匹配的条目（原对象引用，
// file/part/durationSec 等字段逐字保留——Listening/ReplayTranscript 按
// part 号 + `<id>/partN.mp3` 精确匹配、按 durationSec 显示进度）。
// 找不到匹配条目时给出空 parts 而非借用邻段：时长回落名义值、
// 舞台按缺音频报错，绝不放错一段录音。
function slicedManifest(exam, partNumber) {
  const manifest = exam?.audioManifest
  if (!manifest || typeof manifest !== 'object') return manifest
  const entry = manifestEntryForPart(manifest, partNumber)
  return { ...manifest, parts: entry ? [entry] : [] }
}

function readingSliceMinutes(exam, passageCount) {
  const explicit = Number(exam?.durationMinutes?.reading)
  const totalMinutes = Number.isFinite(explicit) && explicit > 0 ? explicit : FALLBACK_READING_MINUTES
  return totalMinutes / Math.max(1, passageCount)
}

/**
 * 创建分篇练习视图。不适用时返回 null（调用方走原有整卷口径）。
 * 适用时返回 { exam, section, index, part, questionCount }：
 * - exam          只含选中部分的新试卷视图（新对象，原卷不被改动）；
 * - index         零基部分下标（快照命名空间分量）；
 * - part          选中容器原始 Part 号（听力如 2、阅读如 2）；
 * - questionCount 该部分题数（切片判分总题数）。
 */
export function createPairedSlice(exam, section, initialIndex) {
  if (!exam || exam.kind !== 'paired' || !SLICE_SECTIONS.has(section)) return null
  if (!Number.isInteger(initialIndex) || initialIndex < 0) return null
  const groups = groupList(exam, section)
  if (initialIndex >= groups.length) return null
  const selected = groups[initialIndex]
  if (!selected || typeof selected !== 'object') return null
  const part = containerPartNumber(selected, initialIndex)
  const questionCount = Array.isArray(selected.questions) ? selected.questions.length : 0

  if (section === 'listening') {
    const slicedExam = {
      ...exam,
      listening: {
        ...exam.listening,
        parts: [selected],
        totalQuestions: questionCount,
      },
      audioManifest: slicedManifest(exam, part),
    }
    sliceProvenance.set(slicedExam, {
      parent: exam,
      section,
      index: initialIndex,
      part,
      container: selected,
      questions: selected.questions,
      manifestEntry: manifestEntryForPart(exam.audioManifest, part) ?? null,
    })
    return {
      exam: slicedExam,
      section,
      index: initialIndex,
      part,
      questionCount,
    }
  }

  const slicedExam = {
    ...exam,
    reading: {
      ...exam.reading,
      passages: [selected],
      totalQuestions: questionCount,
    },
    durationMinutes: {
      ...(exam.durationMinutes ?? {}),
      reading: readingSliceMinutes(exam, groups.length),
    },
  }
  sliceProvenance.set(slicedExam, {
    parent: exam,
    section,
    index: initialIndex,
    part,
    container: selected,
    questions: selected.questions,
    manifestEntry: null,
  })
  return {
    exam: slicedExam,
    section,
    index: initialIndex,
    part,
    questionCount,
  }
}

/**
 * 解析真分篇切片的听力音频溯源。仅当入参是 createPairedSlice 真实
 * 造出的切片对象（WeakMap 命中）且结构仍逐字匹配创建时状态，才返回
 * { parent, index, part, entry }：
 * - parent  创建切片的原始试卷对象（供播放器做 isBundledPaper 精确
 *   身份校验；切片外壳本身必然过不了该校验）；
 * - index   零基部分下标（Part 2 切片为 1、浏览/cursor 仍按 part 号）；
 * - part    选中容器原始 Part 号（单篇时仍是 2/3/4，绝不重编号为 1）；
 * - entry   原卷 audioManifest 中与该 part 精确对应的同一条目对象
 *   （原卷无匹配条目时为 null：仍返回溯源但无条目，播放器按缺音频
 *   处理、绝不回退别的音频）。
 * 外壳 id/kind、唯一选中容器（同一引用、同一 Part 号、同一 questions
 * 引用）、切片清单单条目与原条目同一引用、条目在原清单中的位置归属
 * 任一不符，或对象并非真实切片（克隆/伪造/整卷原样），一律返回 null。
 * 本函数不做文件路径校验：条目 file 是否允许由播放器按
 * `<parentId>/part<part>.mp3` 精确白名单复核。
 */
export function resolveSliceAudioSource(sliceExam) {
  if (!sliceExam || typeof sliceExam !== 'object') return null
  const provenance = sliceProvenance.get(sliceExam)
  if (!provenance || provenance.section !== 'listening') return null
  const { parent, index, part, container, questions, manifestEntry } = provenance
  if (!parent || parent.kind !== 'paired') return null
  if (sliceExam.id !== parent.id || sliceExam.kind !== parent.kind) return null
  const parentParts = Array.isArray(parent.listening?.parts) ? parent.listening.parts : []
  if (parentParts[index] !== container) return null
  const sliceParts = Array.isArray(sliceExam.listening?.parts) ? sliceExam.listening.parts : null
  if (!sliceParts || sliceParts.length !== 1 || sliceParts[0] !== container) return null
  if (containerPartNumber(container, index) !== part) return null
  if (container.questions !== questions) return null

  const sliceEntries = Array.isArray(sliceExam.audioManifest?.parts)
    ? sliceExam.audioManifest.parts
    : null
  if (manifestEntry) {
    if (!sliceEntries || sliceEntries.length !== 1 || sliceEntries[0] !== manifestEntry) return null
    const parentEntries = Array.isArray(parent.audioManifest?.parts) ? parent.audioManifest.parts : []
    const parentIndex = parentEntries.indexOf(manifestEntry)
    if (parentIndex < 0) return null
    const entryPart = manifestEntry.part == null
      ? parentIndex + 1
      : Math.floor(Number(manifestEntry.part))
    if (entryPart !== part) return null
    if (sliceExam.audioManifest.reviewSeconds !== parent.audioManifest?.reviewSeconds) return null
  } else if (sliceEntries !== null && sliceEntries.length !== 0) {
    return null
  }
  return { parent, index, part, entry: manifestEntry }
}
