# 学习效率阶段（P1–P3）实现说明

本阶段复用现有架构，不新增顶层导航或重复入口：阅读词库 / 词根词缀 / 能力档案作为“词汇训练”
（`/ielts/vocab`，原词块库）的标签页；语法与写作句子作为“写作训练”（`/ielts/writing`）的标签页。
原有听写、离线三口语音频、个人记录与存储键全部保留。

## 1. 阅读词汇训练（P1）

- 数据：`data/readingBank.json`（7,452 词，按需加载；例句覆盖 97.1%、搭配 83.9%、近义词 87.3%、音标 100%）、
  `data/wordRoots.json`（611 条词根词缀）。生成脚本 `scripts/build-reading-bank.mjs`，来源与许可证见
  `docs/ielts/RESOURCES.md` 与 `data/readingBank.LICENSE.txt`。
- 词条来源标记：`atlas`（Word Atlas，CC BY 4.0）、`wn`（WordNet 释义/近义词）、`tat`（Tatoeba 例句，CC BY 2.0 FR）、
  `ext`（`scripts/reading-extras.mjs` 原创例句与搭配）、`ipa`（Word Atlas 或 ipa-dict `en_US`，MIT）。
- 离线语音：语音包已扩展到 2,609 条（AWL 570/570 全覆盖 + 高频阅读词 + 6 条句子填空句音），阅读词库 1,520 词可离线播报，
  其余回退系统语音。
- 入口：`pages/VocabPage.jsx` 的“阅读词库 / 词根词缀”标签（支持 `?tab=reading|roots|profile` 直达）。
- 功能：中英文搜索（词头、释义、例句、搭配、近反义词；精确/前缀命中优先）、考频/字母/AWL 子表排序、
  来源/主题/CEFR/AWL 子表/标记筛选、分页、朗读（离线语音包优先，缺失回退系统语音）、遮住释义、
  键盘自测（Enter 显示释义，1/2/3 定级，Esc 退出）、收藏、三级标记（已掌握 / 模糊 / 陌生）。
- 间隔复习打通：
  - 只有**收藏**或标记为**模糊 / 陌生**的词写入 `vocabState.reading.favorites` 并进入
    `buildReviewQueue()`（`kind: 'reading'`），其余 7,000+ 词不会进入今日队列。
  - 复习页评分会回写三级标记：记住/很熟 → 已掌握；忘了/模糊 → 模糊（保留在复习队列）。
  - 阅读复盘错题自动关联：`linkedReadingWords()` 从阅读错题的题干、答案、反思、定位提示和同义替换对中
    提取命中词库的词，在阅读词库顶部展示，可点词查看或一键标为陌生。
- 数据形状：`vocabState.reading = { favorites: string[], marks: { [word]: { level, at } }, items: { [word]: { w, zh, ipa? } } }`
  （`items` 只保存被收藏/标记词的快照，复习队列无需加载完整词库）。

## 2. 语法与写作句子训练（P2）

- 原创题库：
  - `data/grammar.js`：11 个专题 × 6–7 题，共 **97 题**（时态、主谓一致、非谓语、从句、冠词、介词、
    虚拟语气、平行结构、长难句分析 7 题、逻辑关系、指代）。题型：选择、找错、填空、长难句分步分析 + 句子拆解。
  - `data/writingDrills.js`：10 类 × 4–7 题，共 **61 题**（句子升级、同义改写、中译英、观点展开、因果论证、
    让步反驳、图表趋势、数据对比、流程描述、中式英语纠正 7 题）。开放题带 `checks`（要点/结构覆盖）、
    参考表达与中文解释；中式英语纠正为封闭选择。54 道开放题的参考表达全部通过自身离线检查（测试保障）。
- 流程：独立作答 → 即时反馈（离线）→ 中文解释 → 参考表达 → 对照后自己重写 → 错题进入间隔复测。
- 判定规则（`domain/sentenceTraining.js`）：
  - 选择/找错/填空/长难句分步：确定性判分（填空接受多个可接受形式，忽略大小写与首尾标点）。
  - 开放写作：**不做逐字匹配**；`analyzeWriting()` 检查词数、残留中文、句末标点以及每个要点/结构
    （词边界匹配，允许常见词形变化），给出覆盖率与逐项提示；参考表达与解释始终展示。
  - 弱项（词数不足或覆盖率 < 60%）自动加入 `weak`，也可手动“加入间隔复测”。
- AI 支持：离线反馈始终可用；配置了用户自己的模型 API 后：
  - 写作句子题可点“用 AI 批改”，走**专用模板** `ielts.sentence.feedback`（输出 focus / strengths / issues /
    revision / expressions / nextStep / disclaimer），经发送前确认弹窗，未配置或选择模拟时使用同结构 mock；
  - 语法错题可点“用 AI 讲解”，同一模板 `mode: 'grammar'`；
  - 听写结算页错词的“助记”面板可点“用 AI 生成助记”，走专用模板 `ielts.spelling.mnemonic`
    （输出 breakdown / mnemonic / similar / example / note）。
- 入口：`pages/WritingPage.jsx` 顶部“写作训练 / 语法与句子”切换，`pages/SentenceLab.jsx` 实现。
- 存储：`irl-ielts-sentence-drills` → `{ grammar: {id: {attempts, correct, lastCorrect, lastAnswer}}, writing: {id: {attempts, best, lastScore, lastAnswer, rewrite}}, weak: { 'grammar:id'|'writing:id': {kind, id, title, prompt, answer, at} } }`。
  `weak` 通过 `buildReviewQueue({ drills })` 进入同一套 1/3/7/14/30 天复习计划（`kind: 'grammar' | 'writing'`），
  复习页评“记住/很熟”后移出待复测。

## 3. 学习效率与数据联动（P3）

- `domain/learningModel.js` → `buildAbilityProfile({ reading, drillState, dictationState })`：
  - **阅读识别**：阅读词库三级标记。
  - **听力辨音 / 拼写回忆**：来自听写训练（`irl-dictation-lab-v1`）的逐词结果与错因诊断：
    首次独立答对 → 两项都通过；错因为“完全没听出来 / 听成另一个词”→ 听力未过；听出但拼错或超时 → 听力通过、拼写未过。
  - **主动写作**：写作句子练习（初稿 + 重写）里实际写出的词。
  - **语法掌握**：语法题按专题汇总正确率与错题。
  - 同一个词在各项能力上独立记录，例如“阅读已掌握 + 听力未过”会被识别为“阅读认识，听不出来”。
- 推荐训练：`recommendations` 只根据真实错误/能力缺口生成并排序（语法薄弱专题、阅读模糊且听写未过、
  看得懂听得出但拼不对、阅读认识听不出来、写作句子待复测、阅读词待巩固），每条形如
  `{ title, detail, action, to }`，可直达对应训练页。
- 界面：`reading/AbilityProfile.jsx`（词汇训练 → 能力档案）：指标卡、下一步建议、单词能力矩阵（分页）、
  语法专题正确率；`pages/TodayPage.jsx` 的“今天该复习”会追加最多两条同源建议。

## 3.1 听写训练遗留项（本轮补齐）

- **易混词自动发现**：`uiHelpers.discoverConfusablePairs(state)` 从真实听写错误里提取两类词对：
  （1）学习者实际把词写成了另一个词库词（`heard`，权重 3/次）；（2）都曾拼错且编辑距离 ≤1（8 字母以上 ≤2）的词对（`similar`）。
  在“相近词与细微辨音”面板顶部展示“根据你的错题自动发现”，复用现有 `PairCard` 做辨音练习，不自动改动正式复习计划；
  与内置 4 对示例重复的会被过滤。音频可疑（`audio` / `audioSuspect`）与已通过的词不参与。
- **拼写助记**：结算页每个错词新增“助记”按钮（`dictation/MnemonicPanel.jsx`）：
  - 离线：音节/词块拆分（优先使用词库 `parts`，校验可还原后展示）、对比本次与历史错拼（`diffText`）、
    词库整理的记忆要点与易混词、按需加载 `wordRoots.json` 匹配的词根词缀提示；
  - AI：配置模型 API 后可用 `ielts.spelling.mnemonic` 生成拆分/联想/易混词/例句（模拟反馈醒目标注）。
- **真实语流句子填空**：句子填空的 6 条原创合成句已加入离线语音包（三声线，键为小写句子文本），
  `SentencePanel` 通过 `playOne(sentence.text, { word: sentence.text })` 优先播离线神经语音、缺失时回退系统合成音；
  无合法真题句音的位置仍保留“句音缺口”，不冒充真题原音。真人语流句音仍需要用户导入有权使用的录音，属于需要用户提供素材的遗留项。
- 所有数据只存本机 localStorage；导出/导入备份沿用 `IELTS_KEYS` 字段列表（新增 `drills` 键并在备份校验中检查）。

## 4. 测试

- `data/readingBank.test.js`、`domain/readingBank.test.js`：数量/去重/AWL 覆盖/来源字段、三级标记、筛选排序、错词关联。
- `data/sentenceData.test.js`、`domain/sentenceTraining.test.js`：题库完整性、离线判定、开放写作覆盖率（含参考句自检 100%）。
- `domain/learningModel.test.js`：能力拆分、语法专题汇总、推荐排序。
- `pages/VocabPage.test.jsx`、`pages/ReviewPage.test.jsx`、`pages/SentenceLab.test.jsx`：标签切换与懒加载、标记入队、
  自测、词根跳转、错词关联、阅读词复习回写、语法判分与复测、写作反馈/重写、能力档案、写作页标签切换。
