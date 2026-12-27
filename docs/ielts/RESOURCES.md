# 开源学习资源调研与导入记录（P0）

调研时间：2026-12-18。所有原始下载只放在本机临时目录（`/tmp/ielts-resources`），
仓库只提交筛选、合并后的派生数据、生成脚本与本记录；不提交个人词表、学习记录或受限资源。

## 1. 结论速览

| 资源 | 用途 | 版本 | 许可证 | 实际导入 |
| --- | --- | --- | --- | --- |
| [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT) | 雅思标签词头、音标（回退）、中文释义、英文释义、词形变化、BNC/COCA 词频 | `39cfb9672c09`（2026-11-02，master） | MIT | 4,790 个词头 |
| Coxhead Academic Word List (AWL) | 学术词表 570 词头及 10 个子表 | 570 词头版（eapfoundation 汇总页，2026-12-18 抓取） | 学术词表引用（Coxhead, 2000），见下 | 570 词头（其中 134 个不在 ECDICT 雅思集合中，新增并入） |
| [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas) | 英/美音标、分义项释义、例句与译文、搭配、词族、近反义词、辨析提示、CEFR、主题；并以 B1+ 词头补足 ECDICT 标签漏掉的阅读核心词 | `a921543afba6`（2026-12-17，main） | 代码 MIT；词库内容 **CC BY 4.0** | 覆盖 6,191 个词头（83.1%）；另补入 2,528 个 B1+ 词头 |
| ECDICT `wordroot.txt` | 词根 / 前缀 / 后缀表（含含义、语源、例词） | 同上 ECDICT | MIT | 611 条（423 词根、110 前缀、78 后缀），493 条能在阅读词库中命中例词 |
| [open-dict-data/ipa-dict](https://github.com/open-dict-data/ipa-dict) `en_US` | 非 Word Atlas 词的**美式 IPA**，补齐 ECDICT 缺音标的 78 词并替换 1,261 个 ECDICT-only 词的旧式音标 | `master`（2026-12-18 下载；仅用 MIT 的 `en_US`，**不使用** GPL 来源的 `en_UK`） | MIT（`en_US` 派生自 cmudict-ipa、syllabify，均 MIT） | 1,242 词直接命中；其余 19 词回退 ECDICT 音标（含派生复数/连字符词的拼合规则） |
| [Princeton WordNet 3.0](https://wordnet.princeton.edu/) | ECDICT-only 词的英文释义与近义词（不含例句，避免例句片段质量不稳） | WordNet 3.0（nltk_data `wordnet.zip`） | WordNet 3.0 License（可自由使用/修改/分发，保留版权声明与免责声明） | 英文释义 1,131 词；近义词 3,045 词 |
| [Tatoeba](https://tatoeba.org/)（HF 镜像 `loretoparisi/tatoeba-sentences`，仅英文部分） | 无 Word Atlas / 原创例句的词的英文例句 | 2026-12-18 下载（英文 545,892 句） | 句子 **CC BY 2.0 FR** | 989 词（每词 1 句；无中文译文；过滤长度 6–16 词、句首大写、话题黑名单、无数字/网址） |
| 原创例句与搭配 `scripts/reading-extras.mjs` | 最高频且其余来源都未覆盖的 58 个词（may、might、scheme、potential、participate、legislation 等） | 本项目原创 | 项目自有 | 58 词（每词 1 个例句含译文 + 1–2 个搭配） |

最终阅读词库：**7,452 个词头**（单文件 `src/features/ielts/data/readingBank.json`，约 7.0 MB，gzip 约 2.5 MB，打开“阅读词库”标签时按需加载，不进入首屏包）。
词根词缀表：`src/features/ielts/data/wordRoots.json`（611 条，约 127 KB）。
统计明细：`docs/ielts/reading-bank.stats.json`。

## 2. 质量、去重与导入规则

1. **只取有雅思标签或属于 AWL 的词**：ECDICT 全表 770,611 行，带 `ielts` 标签 5,040 行；
   只保留小写单词词头（排除词组、专名、缩写，如 `account for`、`Africa`、`CD-ROM`）后 4,972 个。
2. **去掉屈折变化**：中文释义含“（…的复数 / 过去式 / 过去分词 / 现在分词 / 第三人称单数 / 比较级 / 最高级）”
   的 182 条（如 `accidents`、`accommodations`）不单独成词，保留原形。
3. **并入 AWL 差集**：AWL 570 个词头中 436 个已在 ECDICT 雅思集合中，另外 134 个补入（如 `academy` 仅在 AWL 中）。
4. **用 Word Atlas 补足 ECDICT 标签缺口**：抽查发现 ECDICT 的 `ielts` 标签漏掉了 sustainable、urban、climate、
   adolescent、biodiversity、obesity、infrastructure、renewable 等阅读核心词。因此把 Word Atlas 中 CEFR **B1 及以上**、
   且不在前两步集合里的 2,528 个单词词头补入（标记 `wa: 1`）；多词短语（如 boarding school）和 A1/A2 基础词（如 thursday、banana）不导入。
5. **词头唯一**：按小写词头去重，重复词头 0；最终 7,452 = 4,790（雅思标签）+ 134（AWL 差集）+ 2,528（Word Atlas B1+ 差集）。
6. **与现有内容的重叠率**（如实保留，不硬删）：
   - 与听写词表 `listeningWords.json`（1,932 词）重叠 917 词，占阅读词库 12.3%。
     同一个词在听写与阅读中共享词条信息，但能力记录分开（听力辨音/拼写回忆 vs 阅读识别）。
   - 与词块库 222 条表达有 8 个单词型词条重合（apparently、double、originally、overall、overtake、therefore、unless、whereas），
     二者是不同实体（词块 id 与阅读词头 id 不同），不构成重复入口。
7. **字段补全（第二轮）**：
   - 6,191 个词头有 Word Atlas 内容（例句、搭配、近反义词、辨析提示、词族、CEFR、主题）。
   - 其余 1,261 个 ECDICT-only 词：**音标 100% 覆盖**（1,242 词用 ipa-dict `en_US`，19 词回退 ECDICT 旧式音标，0 词缺音标）；
     1,131 词补英文释义、3,045 词补近义词（WordNet）；989 词补 1 句英文例句（Tatoeba）；最高频的 58 词用原创例句 + 搭配。
   - 最终：例句 **7,238 / 7,452（97.1%）**，搭配 **6,249（83.9%）**，近义词 **6,509（87.3%）**，词族 4,835，音标 **7,452（100%）**；
     仍无例句 214 词、无搭配 1,203 词（以低频学术/技术词为主），界面按实际字段展示，不编造内容。
8. **离线语音扩展**：`scripts/voice-pack.cjs --merge` 在原 1,875 词基础上新增 728 个阅读词（AWL 570 全部 + 高频非 AWL 220 词）
   及 6 条句子填空合成句音，语音包现为 **2,609 条索引 / 7,827 条 mp3（约 92 MB）**。
   阅读词库中 1,520 词（20.4%）可直接播离线神经语音，其中 **AWL 570/570（100%）**、词频前 3,000 的阅读词 1,040/2,118（49.1%）；
   其余词回退系统语音（`speakOfflineFirst`），并可在之后用同一命令继续扩充。

## 3. 评估过但未采纳的资源

| 候选 | 结论 | 原因 |
| --- | --- | --- |
| UltraClr/570words、shelfom/awl-570-flashcards、EvgeneOskin/academic-word-list-learner | 不导入 | 无许可证 / NOASSERTION / 0–3 星，AWL 词头本身可直接从 Coxhead 列表取得并自建释义，无增量价值 |
| Charleszhang631/ielts-task1-translation-practice（CC0-1.0，1 星）、ielts-writing-translation-practice（NOASSERTION，3 星） | 不导入 | 仓库仅约 225 KB、星标极低，许可与质量都难以核实；写作句子训练改为原创内容 |
| GitHub 语法练习 / 长难句数据集 | 未找到可用资源 | 搜索到的仓库多为非英语语法、拼写检查词典或研究代码，没有许可证清晰、质量可靠的英语语法练习集；语法与长难句训练改为原创题目（见 `data/grammar.js`） |
| 其他 IELTS 词表仓库（如各类 3,000–7,000 词清单） | 不导入 | 来源与许可证不明，或与 ECDICT 雅思标签 + AWL + Word Atlas 重复；避免“追求数量导入低质量词表” |
| ipa-dict `en_UK` | 不使用 | 仓库整体为 MIT，但 README 注明 `en_UK` 派生自 GPL-3.0 的 ipacards，许可不兼容；只使用 MIT 的 `en_US` |
| agentlans/high-quality-english-sentences（ODC-By，C4/FineWeb 网页句） | 不导入 | 网页抓取句含新闻标题、残句与敏感话题，质量不稳定，不适合作为学习例句 |
| WordNet 例句（引号内片段） | 不使用 | 绝大多数是小写无标点的释义片段（如 “news of current affairs”），且个别例句不适合学习场景；只取释义与近义词 |
| Tatoeba 全量直接下载（downloads.tatoeba.org） | 改用 HF 镜像 | 官方站速度约 6 KB/s；HF 镜像的英文块完整（545,892 句），文件按语言排序，英文块位于前 200 MB 内 |

## 4. 许可证与署名义务

- **ECDICT**：MIT，Copyright (c) 2025 Linwei。保留版权与许可声明（见 `data/readingBank.LICENSE.txt`）。
- **AWL**：Averil Coxhead, Victoria University of Wellington。引用：Coxhead, A. (2000).
  A New Academic Word List. *TESOL Quarterly*, 34(2), 213–238。界面只显示词头与子表编号，不复制其教材例句。
- **Word Atlas（词光）**：词库内容为 CC BY 4.0。署名要求：`Word Atlas contributors — CC BY 4.0`，
  附 https://creativecommons.org/licenses/by/4.0/ 并说明修改（已拼接进雅思/AWL 词头集合、补入 B1+ 词头、去掉音标两侧斜杠、
  搭配拆成“英文搭配 / 中文”）。该数据由 AI 按项目规范生成并经自动校验，未逐条人工审校，按现状提供。
  界面在阅读词库底部与词条详情里展示来源与署名。
- **ECDICT wordroot.txt**：MIT，随 ECDICT 声明。
- **ipa-dict (`en_US`)**：MIT，Copyright (c) 2016 dohliam；`en_US` 派生自 cmudict-ipa（MIT）与 syllabify（MIT）。
- **WordNet 3.0**：WordNet 3.0 Copyright 2006 by Princeton University。许可允许为任何目的使用、复制、修改和分发，
  须保留版权声明与免责声明（见 `data/readingBank.LICENSE.txt`）。本库只使用释义与近义词，不使用其例句。
- **Tatoeba**：句子采用 CC BY 2.0 FR（https://creativecommons.org/licenses/by/2.0/fr/）。界面在词条来源行标注
  “例句：Tatoeba（CC BY 2.0 FR）”；例句为社区贡献、无中文译文，已按长度、句首大写、话题黑名单与无数字/网址过滤。
- **原创例句与搭配**：`scripts/reading-extras.mjs`，项目自有；词条来源行标注“例句/搭配：本项目原创”。

## 5. 复现方式

```bash
# 1) 下载原始文件到本机临时目录（约 300 MB，不提交）
curl -L -o /tmp/ielts-resources/ecdict-full.csv \
  https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv
curl -L -o /tmp/ielts-resources/wordroot.txt \
  https://raw.githubusercontent.com/skywind3000/ECDICT/master/wordroot.txt
curl -L -o /tmp/ielts-resources/word-atlas.json \
  https://raw.githubusercontent.com/designfuchen/word-atlas/main/data/word-atlas.json
curl -L -o /tmp/ielts-resources/ipa-en_US.txt \
  https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_US.txt
curl -L -o /tmp/ielts-resources/wordnet.zip \
  https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet.zip
unzip -q /tmp/ielts-resources/wordnet.zip -d /tmp/ielts-resources
# 可选：Tatoeba 英文例句（HF 镜像 sentences.csv，含英文块即可）
curl -L -o /tmp/ielts-resources/tatoeba-sentences.csv \
  https://huggingface.co/datasets/loretoparisi/tatoeba-sentences/resolve/main/sentences.csv
# AWL 570 词头（eapfoundation.com 汇总页）解析为 { "word": sublist } 写入 awl-headwords.json

# 2) 重新生成（约 40 秒）
node scripts/build-reading-bank.mjs --src /tmp/ielts-resources
```

脚本输出 `readingBank.json`、`wordRoots.json`、`readingBank.LICENSE.txt` 和 `docs/ielts/reading-bank.stats.json`。
`src/features/ielts/data/readingBank.test.js` 会校验数量、去重、AWL 覆盖与来源元数据。
