/**
 * Cambridge IELTS 11–14 Academic 题源目录、音频分级与诚实盘点统计。
 *
 * 版权与诚实原则：
 * - 仅登记公开书目元数据与官方格式参考链接，不在仓库内收录受版权保护的真题原文、题目、答案或录音。
 * - 未经用户本地导入并核验通过的目录槽位、占位符、原创合成样板（含 C14-T1 结构样板）永远计为 0 套真实真题。
 */

export const AUDIO_GRADES = Object.freeze({
  A: Object.freeze({
    grade: 'A',
    label: '与题目匹配的正版原始录音（可用于正式原声模考）',
    shortLabel: 'A 级 · 正版原声',
    eligibleForOfficialExam: true,
    description: '用户本地导入的与对应套题及 Part 精确匹配的正版原始音频，可参与正式原声模考计分。',
  }),
  B: Object.freeze({
    grade: 'B',
    label: '授权文本生成的多角色神经合成音频（仅练习，不计入原声正式模考成绩）',
    shortLabel: 'B 级 · 多角色合成音频',
    eligibleForOfficialExam: false,
    description: '基于用户已获授权文本生成的英/美/澳多角色合成练习音频，仅用于精听与跟练，不可替代原声正式模考。',
  }),
  C: Object.freeze({
    grade: 'C',
    label: 'C 级合成语音（仅临时练习，不计入原声正式模考成绩）',
    shortLabel: 'C 级 · 合成语音',
    eligibleForOfficialExam: false,
    description: '预渲染合成语音（内置样板为 Kokoro TTS 美/英声线，无真实澳式声线）以及浏览器/系统 TTS 回退等合成语音，仅用于结构样板与临时熟悉流程，不计入原声正式模考成绩。',
  }),
})

export const CAMBRIDGE_POLICY = Object.freeze({
  examModule: 'Academic',
  academicOnly: true,
  excludedModules: Object.freeze(['General Training']),
  tierS: Object.freeze({
    label: 'Cambridge IELTS 11–14 Academic',
    books: Object.freeze([11, 12, 13, 14]),
    testsPerBook: 4,
    targetTests: 16,
    readingPassagesTarget: 48,
    readingQuestionsTarget: 640,
    listeningPartsTarget: 64,
    listeningQuestionsTarget: 640,
    writingTask1Target: 16,
    writingTask2Target: 16,
    writingTasksTarget: 32,
  }),
  excludedBooksByDefault: Object.freeze([15, 16, 17, 18, 19, 20]),
  exclusionNote: '默认核心题源严格聚焦剑桥雅思 Academic 11–14（16 套）；剑桥 15–20 默认排除，避免与外部冲刺留存卷混淆。',
  optionalSlots: Object.freeze([
    Object.freeze({
      id: 'c21-t3',
      book: 21,
      test: 3,
      optional: true,
      defaultEnabled: false,
      title: 'Cambridge IELTS 21 Academic · Test 3（可选槽位）',
      note: '用户手动开启后方可作为扩展导入槽位，不计入 Tier S 16 套基线目标。',
    }),
    Object.freeze({
      id: 'c21-t4',
      book: 21,
      test: 4,
      optional: true,
      defaultEnabled: false,
      title: 'Cambridge IELTS 21 Academic · Test 4（可选槽位）',
      note: '用户手动开启后方可作为扩展导入槽位，不计入 Tier S 16 套基线目标。',
    }),
  ]),
  copyrightNotice: '仓库仅提供结构化索引、本地导入校验工具与 100% 原创结构样板，绝不收录或伪造受版权保护的剑桥真题文本与录音。',
  countsSyntheticSamplesAsReal: false,
})

export const OFFICIAL_REFERENCE_SOURCES = Object.freeze([
  Object.freeze({
    id: 'ielts-academic-format',
    name: 'IELTS Official · Academic Test Format',
    category: 'official-format',
    url: 'https://ielts.org/take-a-test/test-types/ielts-academic-test',
    scope: 'Academic 全科考试结构、时长与题量官方基准（Listening / Reading / Writing / Speaking）',
    license: 'IELTS Partners (British Council, IDP, Cambridge) — 仅作官方公开规则外链参考',
  }),
  Object.freeze({
    id: 'ielts-academic-samples',
    name: 'IELTS Official · Academic Sample Test Questions',
    category: 'official-sample',
    url: 'https://ielts.org/take-a-test/preparation-resources/sample-test-questions/academic-test',
    scope: '官方公开的 Academic 听力、阅读、写作与口语样例题入口',
    license: 'IELTS Copyright Statement — 允许个人非商业学习访问，禁止未经书面授权转载或改写入库',
  }),
  Object.freeze({
    id: 'ielts-listening-format',
    name: 'IELTS Official · Listening Test Format',
    category: 'official-format',
    url: 'https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-listening',
    scope: '官方听力四部分（Part 1–4 共 40 题）场景、口音多样性、一次播放规则与题型说明',
    license: 'IELTS Partners — 公开说明页外链',
  }),
  Object.freeze({
    id: 'ielts-copyright-statement',
    name: 'IELTS Copyright & Trade Mark Statement',
    category: 'license',
    url: 'https://ielts.org/legal/ielts-copyright-and-trade-mark-statement',
    scope: '官方版权与个人非商业使用边界声明',
    license: 'Official Legal Notice',
  }),
  Object.freeze({
    id: 'cup-cambridge-11',
    name: 'Cambridge University Press · IELTS 11 Academic',
    category: 'cambridge-publication',
    url: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-11',
    scope: 'Authentic Examination Papers（Academic 4 套完整试卷及配套原声音频，ISBN 9781316503966）',
    license: '© Cambridge University Press & Assessment — 版权出版物，仅限合法持有人在本地导入自用',
  }),
  Object.freeze({
    id: 'cup-cambridge-12',
    name: 'Cambridge University Press · IELTS 12 Academic',
    category: 'cambridge-publication',
    url: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-12',
    scope: 'Authentic Examination Papers（Academic 4 套完整试卷及配套原声音频，ISBN 9781316637821）',
    license: '© Cambridge University Press & Assessment — 版权出版物，仅限合法持有人在本地导入自用',
  }),
  Object.freeze({
    id: 'cup-cambridge-13',
    name: 'Cambridge University Press · IELTS 13 Academic',
    category: 'cambridge-publication',
    url: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-13',
    scope: 'Authentic Examination Papers（Academic 4 套完整试卷及配套原声音频，ISBN 9781108553094）',
    license: '© Cambridge University Press & Assessment — 版权出版物，仅限合法持有人在本地导入自用',
  }),
  Object.freeze({
    id: 'cup-cambridge-14',
    name: 'Cambridge University Press · IELTS 14 Academic',
    category: 'cambridge-publication',
    url: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-14',
    scope: 'Authentic Examination Papers（Academic 4 套完整试卷及配套原声音频，ISBN 9781108681315）',
    license: '© Cambridge University Press & Assessment — 版权出版物，仅限合法持有人在本地导入自用',
  }),
])

const BOOK_SOURCE_URLS = Object.freeze({
  11: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-11',
  12: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-12',
  13: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-13',
  14: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts/ielts-14',
  21: 'https://www.cambridge.org/gb/cambridgeenglish/catalog/cambridge-english-exams-ielts',
})

export const SECTION_SPECS = Object.freeze([
  Object.freeze({ section: 'R1', subject: 'reading', label: 'Reading Passage 1', questionTarget: 13, questionRange: Object.freeze([1, 13]) }),
  Object.freeze({ section: 'R2', subject: 'reading', label: 'Reading Passage 2', questionTarget: 13, questionRange: Object.freeze([14, 26]) }),
  Object.freeze({ section: 'R3', subject: 'reading', label: 'Reading Passage 3', questionTarget: 14, questionRange: Object.freeze([27, 40]) }),
  Object.freeze({ section: 'L1', subject: 'listening', label: 'Listening Part 1', questionTarget: 10, questionRange: Object.freeze([1, 10]) }),
  Object.freeze({ section: 'L2', subject: 'listening', label: 'Listening Part 2', questionTarget: 10, questionRange: Object.freeze([11, 20]) }),
  Object.freeze({ section: 'L3', subject: 'listening', label: 'Listening Part 3', questionTarget: 10, questionRange: Object.freeze([21, 30]) }),
  Object.freeze({ section: 'L4', subject: 'listening', label: 'Listening Part 4', questionTarget: 10, questionRange: Object.freeze([31, 40]) }),
  Object.freeze({ section: 'W1', subject: 'writing', label: 'Writing Task 1', questionTarget: 1, questionRange: Object.freeze([1, 1]) }),
  Object.freeze({ section: 'W2', subject: 'writing', label: 'Writing Task 2', questionTarget: 1, questionRange: Object.freeze([2, 2]) }),
])

function buildTestSections(book, test, { optional = false, tier = 'S' } = {}) {
  const testId = `c${book}-t${test}`
  const sourceUrl = BOOK_SOURCE_URLS[book] || BOOK_SOURCE_URLS[21]
  const source = `Cambridge University Press · Cambridge IELTS ${book} Academic`
  const license = 'Cambridge University Press Copyright — 仅限个人合法持有教材本地导入，仓库不收录受版权保护内容'

  return SECTION_SPECS.map(spec => Object.freeze({
    id: `${testId}-${spec.section.toLowerCase()}`,
    testId,
    book,
    test,
    section: spec.section,
    subject: spec.subject,
    title: `Cambridge IELTS ${book} Academic · Test ${test} · ${spec.label}`,
    source,
    sourceUrl,
    license,
    availability: 'missing-local-import-required',
    verificationStatus: 'unimported',
    audioGrade: null,
    contentHash: null,
    questionTarget: spec.questionTarget,
    questionRange: spec.questionRange,
    tier,
    optional,
  }))
}

export const CAMBRIDGE_11_14_CATALOG = Object.freeze(
  [11, 12, 13, 14].flatMap(book =>
    [1, 2, 3, 4].flatMap(test => buildTestSections(book, test, { optional: false, tier: 'S' })),
  ),
)

export const CAMBRIDGE_21_OPTIONAL_CATALOG = Object.freeze(
  [3, 4].flatMap(test => buildTestSections(21, test, { optional: true, tier: 'optional' })),
)

/**
 * Determine whether an imported entry represents a synthetic/sample/placeholder
 * object that MUST NEVER be counted as authentic Cambridge content.
 * @param {any} entry
 * @returns {boolean}
 */
export function isSyntheticOrPlaceholderEntry(entry) {
  if (!entry || typeof entry !== 'object') return false
  if (entry.isSyntheticSample === true) return true
  if (entry.tier === 'sample' || entry.qualityStatus === 'sample' || entry.qualityStatus === 'placeholder') return true
  if (entry.availability === 'missing-local-import-required' || entry.availability === 'synthetic-sample') return true
  const id = String(entry.id || entry.testId || '').toLowerCase()
  if (id.startsWith('sample-') || id.includes('synthetic')) return true
  const source = String(entry.source || '').toLowerCase()
  if (source.includes('原创示例') || source.includes('原创合成') || source.includes('非真题')) return true
  return false
}

/**
 * Resolve a section record from `importedMap`, supporting both:
 * 1. Test-keyed structure: `{ 'c14-t1': { book: 14, test: 1, sections: { R1: {...} } } }`
 * 2. Flat section-keyed structure: `{ 'c14-t1-r1': {...} }`
 * @param {Record<string, any>} importedMap
 * @param {object} slot
 * @returns {object|null}
 */
function resolveImportedSection(importedMap, slot) {
  if (!importedMap || typeof importedMap !== 'object') return null

  const direct = importedMap[slot.id]
  if (direct && typeof direct === 'object') return direct

  const testEntry = importedMap[slot.testId]
  if (testEntry && typeof testEntry === 'object') {
    if (isSyntheticOrPlaceholderEntry(testEntry)) return testEntry
    const sections = testEntry.sections
    if (sections && typeof sections === 'object') {
      return sections[slot.section] || sections[slot.section.toLowerCase()] || sections[slot.id] || null
    }
  }
  return null
}

function hasValidVerifiedAudio(record) {
  if (!record || typeof record !== 'object') return false
  if (isSyntheticOrPlaceholderEntry(record)) return false
  const grade = String(record.audioGrade || record.audio?.grade || '').toUpperCase()
  if (!AUDIO_GRADES[grade]?.eligibleForOfficialExam) return false
  if (record.audioVerified === false) return false
  return Boolean(
    record.audioHash
    || record.audio?.contentHash
    || record.audio?.fileName
    || record.audioFile
    || record.audioSpec?.valid
    || record.hasAudio === true,
  )
}

function hasPracticeAudio(record) {
  if (!record || typeof record !== 'object') return false
  const grade = String(record.audioGrade || record.audio?.grade || '').toUpperCase()
  return (grade === 'B' || grade === 'C') && Boolean(
    record.audioHash
    || record.audio?.contentHash
    || record.audio?.fileName
    || record.audioFile
    || record.hasAudio === true,
  )
}

function isVerifiedRealSection(record, slot) {
  if (!record || typeof record !== 'object') return false
  if (isSyntheticOrPlaceholderEntry(record)) return false
  if (record.verificationStatus !== 'verified') return false
  if (record.ocrReviewRequired === true) return false
  if (!record.contentHash || typeof record.contentHash !== 'string' || !record.contentHash.trim()) return false
  if (Array.isArray(record.answerAnomalies) && record.answerAnomalies.length > 0) return false
  if (Array.isArray(record.missingQuestions) && record.missingQuestions.length > 0) return false
  if (Array.isArray(record.missingMedia) && record.missingMedia.length > 0) return false

  if (slot.subject === 'reading' || slot.subject === 'listening') {
    const qCount = countSectionVerifiedQuestions(record)
    if (qCount <= 0) return false
  }
  return true
}

function countSectionVerifiedQuestions(record) {
  if (Number.isInteger(record.verifiedQuestionCount) && record.verifiedQuestionCount >= 0) {
    return record.verifiedQuestionCount
  }
  if (Array.isArray(record.questions)) {
    return record.questions.filter(q => q && typeof q === 'object' && !q.isPlaceholder).length
  }
  return 0
}

/**
 * Group a flat catalog array into per-test bundles in deterministic order.
 * @param {readonly object[]} catalog
 */
export function groupCatalogByTest(catalog = CAMBRIDGE_11_14_CATALOG) {
  const byTest = new Map()
  for (const item of catalog) {
    const testId = item.testId || `c${item.book}-t${item.test}`
    if (!byTest.has(testId)) {
      byTest.set(testId, {
        testId,
        book: item.book,
        test: item.test,
        tier: item.tier || (item.optional ? 'optional' : 'S'),
        optional: Boolean(item.optional),
        source: item.source,
        sourceUrl: item.sourceUrl,
        sections: [],
      })
    }
    byTest.get(testId).sections.push(item)
  }
  return [...byTest.values()]
}

/**
 * Compute strictly honest inventory statistics across Cambridge 11–14 Tier S slots.
 * Never counts unimported catalog entries, placeholders, OCR-unreviewed files,
 * synthetic samples, or B/C-grade synthetic/TTS audio as verified real resources.
 *
 * @param {readonly object[]} [catalog=CAMBRIDGE_11_14_CATALOG]
 * @param {Record<string, any>} [importedMap={}]
 */
export function summarizeCambridgeInventory(catalog = CAMBRIDGE_11_14_CATALOG, importedMap = {}) {
  const safeCatalog = Array.isArray(catalog) ? catalog : CAMBRIDGE_11_14_CATALOG
  const coreSlots = safeCatalog.filter(item => !item.optional)
  const groupedTests = groupCatalogByTest(coreSlots)

  let syntheticSamplesExcluded = 0
  if (importedMap && typeof importedMap === 'object') {
    for (const value of Object.values(importedMap)) {
      if (isSyntheticOrPlaceholderEntry(value)) {
        syntheticSamplesExcluded += 1
      } else if (value && typeof value === 'object' && value.sections && typeof value.sections === 'object') {
        for (const sec of Object.values(value.sections)) {
          if (isSyntheticOrPlaceholderEntry(sec)) syntheticSamplesExcluded += 1
        }
      }
    }
  }

  let verifiedRealTests = 0
  let verifiedRealQuestions = 0
  let verifiedRealAudioTracks = 0
  let practiceAudioTracks = 0
  let incompleteTests = 0
  let verifiedRealSections = 0
  let missingResourceSlots = 0

  const perTest = groupedTests.map(group => {
    let testVerifiedSections = 0
    let testImportedSections = 0
    let testVerifiedQuestions = 0
    let testVerifiedReadingQuestions = 0
    let testVerifiedListeningQuestions = 0
    let testVerifiedWritingTasks = 0
    let testVerifiedAudioTracks = 0
    let testPracticeAudioTracks = 0
    let testMissingSlots = 0

    const sectionStatuses = group.sections.map(slot => {
      const imported = resolveImportedSection(importedMap, slot)
      const isSynthetic = isSyntheticOrPlaceholderEntry(imported)
      const hasImportedData = Boolean(imported && !isSynthetic && (
        imported.contentHash
        || imported.audioHash
        || imported.audio?.contentHash
        || (Array.isArray(imported.images) && imported.images.length > 0)
        || imported.ocrReviewRequired
        || imported.verificationStatus === 'verified'
        || imported.verificationStatus === 'needs-review'
        || imported.verificationStatus === 'ocr-review-required'
      ))

      if (hasImportedData) testImportedSections += 1

      const sectionTextVerified = isVerifiedRealSection(imported, slot)
      const audioVerified = slot.subject === 'listening' ? hasValidVerifiedAudio(imported) : false
      const audioPractice = slot.subject === 'listening' && !audioVerified ? hasPracticeAudio(imported) : false

      if (audioVerified) {
        testVerifiedAudioTracks += 1
        verifiedRealAudioTracks += 1
      } else if (audioPractice) {
        testPracticeAudioTracks += 1
        practiceAudioTracks += 1
      }

      if (sectionTextVerified) {
        if (slot.subject === 'reading') {
          const qCount = countSectionVerifiedQuestions(imported)
          testVerifiedReadingQuestions += qCount
          testVerifiedQuestions += qCount
          verifiedRealQuestions += qCount
        } else if (slot.subject === 'listening') {
          const qCount = countSectionVerifiedQuestions(imported)
          testVerifiedListeningQuestions += qCount
          testVerifiedQuestions += qCount
          verifiedRealQuestions += qCount
        } else if (slot.subject === 'writing') {
          testVerifiedWritingTasks += 1
        }
      }

      const sectionFullyReady = slot.subject === 'listening'
        ? (sectionTextVerified && audioVerified)
        : sectionTextVerified

      if (sectionFullyReady) {
        testVerifiedSections += 1
        verifiedRealSections += 1
      } else {
        testMissingSlots += 1
        missingResourceSlots += 1
      }

      let status = 'unimported'
      if (sectionFullyReady) status = 'verified'
      else if (imported && !isSynthetic && imported.ocrReviewRequired) status = 'ocr-review-required'
      else if (hasImportedData) status = 'needs-review'

      return {
        id: slot.id,
        section: slot.section,
        subject: slot.subject,
        status,
        audioGrade: imported && !isSynthetic ? (imported.audioGrade || imported.audio?.grade || null) : null,
        audioVerified,
        questionTarget: slot.questionTarget,
      }
    })

    const isCompleteRealTest = (
      group.sections.length > 0
      && testVerifiedSections === group.sections.length
      && testVerifiedReadingQuestions >= 40
      && testVerifiedListeningQuestions >= 40
      && testVerifiedWritingTasks >= 2
      && testVerifiedAudioTracks >= 4
    )

    if (isCompleteRealTest) {
      verifiedRealTests += 1
    } else if (testImportedSections > 0) {
      incompleteTests += 1
    }

    return {
      testId: group.testId,
      book: group.book,
      test: group.test,
      tier: group.tier,
      complete: isCompleteRealTest,
      status: isCompleteRealTest ? 'verified' : (testImportedSections > 0 ? 'incomplete' : 'unimported'),
      verifiedSections: testVerifiedSections,
      totalSections: group.sections.length,
      verifiedQuestions: testVerifiedQuestions,
      verifiedAudioTracks: testVerifiedAudioTracks,
      practiceAudioTracks: testPracticeAudioTracks,
      missingSlots: testMissingSlots,
      sectionStatuses,
    }
  })

  const targetTests = groupedTests.length

  return {
    targetTests,
    verifiedRealTests,
    verifiedRealQuestions,
    verifiedRealAudioTracks,
    incompleteTests,
    missingResourceSlots,
    unimportedTests: Math.max(0, targetTests - verifiedRealTests - incompleteTests),
    totalResourceSlots: coreSlots.length,
    verifiedRealSections,
    practiceAudioTracks,
    syntheticSamplesExcluded,
    perTest,
  }
}
