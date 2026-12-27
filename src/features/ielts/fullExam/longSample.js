/**
 * 完整模考 · 海岸与城市 —— 全科完整模考（100% 原创合成，非剑桥真题）。
 *
 * 在 c14t1Sample.js 全科结构样板基础上组装完整长版：
 * - 阅读：longReading.js 扩展至 2200–2600 英文词的三篇原创学术文章（40 题不变）；
 * - 听力：longListening.js 提供的完整四部分长听力（40 题），配套 longAudioManifest.js 音频清单；
 * - 写作：沿用样板的两道原创写作任务（Task 1 图表 + Task 2 议论文）。
 *
 * 固定标记 `isSyntheticSample: true`, `tier: 'sample'`, `qualityStatus: 'sample'`,
 * 严禁计入已核验真题套数或 A 级原声模考成绩；不包含任何剑桥真题材料。
 */

import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'
import { LONG_READING_PASSAGES } from './longReading.js'
import { LONG_LISTENING_PARTS } from './longListening.js'
import { LONG_AUDIO_MANIFEST } from './longAudioManifest.js'

export const LONG_SAMPLE = Object.freeze({
  ...C14_T1_SAMPLE_EXAM,
  id: 'original-coasts-01',
  isSyntheticSample: true,
  tier: 'sample',
  qualityStatus: 'sample',
  audioGrade: 'C',
  examModule: 'Academic',
  title: '完整模考 · 海岸与城市',
  subtitle: '完整长度 IELTS Academic 全科原创模考（听力 40 题 + 阅读 40 题 · 三篇长文 + 写作 2 篇）',
  disclaimer:
    '本套完整模考为原创合成内容（海岸与城市主题），不包含任何剑桥真题文本、题目或正版录音；不计入已核验真题套数，C 级 Kokoro TTS 听力仅用于全流程模考体验与练习。',
  license: 'Original Synthetic Sample — MIT (Non-Cambridge)',
  durationMinutes: Object.freeze({
    listening: 30,
    reading: 60,
    writing: 60,
  }),
  audioManifest: LONG_AUDIO_MANIFEST,
  listening: Object.freeze({
    totalQuestions: 40,
    audioGrade: 'C',
    parts: LONG_LISTENING_PARTS,
  }),
  reading: Object.freeze({
    totalQuestions: 40,
    passages: LONG_READING_PASSAGES,
  }),
})
