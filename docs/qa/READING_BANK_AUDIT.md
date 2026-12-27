# 阅读词库与词根表数据质量审计报告

- 审计时间：2026-12-19T03:34:01.140Z
- 词库条目数：**7452**（`src/features/ielts/data/readingBank.json`）
- 词根词缀数：**611**（`src/features/ielts/data/wordRoots.json`）
- 规则耗时：**317 ms**
- 问题总计：**7698**（`confirmed`: **1524**，`needs-review`: **6174**）
- 严重度分布：`high` **0** / `medium` **3742** / `low` **3956**

## 一、审计方法与状态口径

本审计由纯 ESM 规则引擎 `src/features/ielts/domain/bankAudit.js` 离线执行，无网络请求，无 Node 专属依赖（Vitest 可在 jsdom 环境直接运行）。

- **`confirmed`（已确认问题）**：依据结构、字符编码、正则、完全重复或来源字段缺失即可确定存在的数据缺陷或未标注风险。
- **`needs-review`（待人工复核）**：启发式规则命中（如异读同形词单音标、近义词零汉字重合、短词根疑似巧合、口语化 Tatoeba 例句、可能由派生/屈折独立成条的词条），存在合理多义/同义词表述或合法转换词性，需人工复核后再决定是否修正。

## 二、关键专项结论

- **未标注美式音标（`ipa-accent-unlabeled-us`）**：共 **1261** 条非 Word Atlas 词条在 `ipa` 字段中仅存单条音标且无 `ipaUs`。对照构建统计 `docs/ielts/reading-bank.stats.json`，其中 `ipaFromIpaDict` 为 **1242** 条（来自 `open-dict-data/ipa-dict en_US`），其余 **19** 条回落到了 ECDICT 旧版 `phonetic` 字段（其中 **0** 条被 `ipa-format-suspect` 检出含 `'`、西里尔 `ә`、`^`、`: ` 等异常字符）。建议 UI 对无 `atlas` 标记的词条显式标注“美”或按实际来源拆分字段。
- **异读同形词（`HETERONYM_WORDS`）**：内置精选异读词表命中词库 **113** 个；其中 **87** 个多词性词条仅有一条音标（`needs-review`），另有 **11** 个词条已在单字符串中并排写入两条读音（但外层去斜杠未处理内部 `/`、`;`、`,`，见 `ipa-format-suspect`）：`bow`、`content`、`live`、`minute`、`object`、`present`、`produce`、`project`、`separate`、`tear`、`wind`。
- **AWL 学术词表一致性**：共 **570** 个词条带 `awl` 标记，子表值均为 1–10 整数，无异常子表号。
- **词根说明文本（`wordRoots.json`）格式化缺陷**：共 **4** 条 `confirmed` 格式缺陷，包括：缺失空格/黏连文本 **0** 条、含原始 `\r/\n` 换行 **0** 条、被 220 字符硬截断 **4** 条、空释义 **0** 条。

## 三、分规则统计表

| 规则 ID | 说明 | 总计 | confirmed | needs-review | high | medium | low |
|---|---|---:|---:|---:|---:|---:|---:|
| `ipa-accent-unlabeled-us` | 非 Word Atlas 词条仅存美式音标且未标注 | 1261 | 1261 | 0 | 0 | 1261 | 0 |
| `ipa-accent-mixed` | 同一音标字符串混杂英式与美式符号 | 0 | 0 | 0 | 0 | 0 | 0 |
| `ipa-format-suspect` | 音标格式异常（空值/残留斜杠/非 IPA 字符/缺主重音/组合音标符） | 9 | 6 | 3 | 0 | 6 | 3 |
| `ipa-ascii-g` | 音标使用 ASCII g 而非 IPA ɡ（低优先级） | 0 | 0 | 0 | 0 | 0 | 0 |
| `heteronym-single-ipa` | 异读同形词多词性但仅有一条音标 | 87 | 0 | 87 | 0 | 87 | 0 |
| `example-missing-headword` | 例句未包含词头或其屈折形式 | 0 | 0 | 0 | 0 | 0 | 0 |
| `example-length` | 例句词数越界（< 5 或 > 35 词） | 0 | 0 | 0 | 0 | 0 | 0 |
| `example-tatoeba-informal` | Tatoeba 例句口语化/含人称对话或感叹疑问 | 225 | 0 | 225 | 0 | 0 | 225 |
| `example-duplicate` | 同一例句在多个词头间重复复用 | 12 | 12 | 0 | 0 | 12 | 0 |
| `synonym-sense-mismatch` | 同义词释义零汉字重合/词性不重合/多词或低频 | 2523 | 0 | 2523 | 0 | 2288 | 235 |
| `root-coincidence-suspect` | 词根格式缺陷与短词根巧合匹配风险 | 575 | 4 | 571 | 0 | 4 | 571 |
| `awl-consistency` | AWL 列表一致性（数量/子表/词族词干） | 11 | 0 | 11 | 0 | 0 | 11 |
| `source-zh-conflict` | 顶层中文与释义数组冲突或重复/零重合 | 1780 | 44 | 1736 | 0 | 0 | 1780 |
| `pos-forms-conflict` | 词性与词形变化（exchange）冲突或含 0: 基词引用 | 1016 | 0 | 1016 | 0 | 84 | 932 |
| `cefr-frequency-mismatch` | CEFR 等级与 BNC/COCA 词频排名倒挂 | 2 | 0 | 2 | 0 | 0 | 2 |
| `integrity` | 基础完整性（重复/大写/空白/HTML 实体/空字段/屈折释义泄漏） | 197 | 197 | 0 | 0 | 0 | 197 |

## 四、典型样本与证据（每条规则 5–15 条真实抽样）

### `ipa-accent-unlabeled-us` — 非 Word Atlas 词条仅存美式音标且未标注（1261 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `abbreviation` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əˌbɹiviˈeɪʃən" |
| `abort` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əˈbɔɹt" |
| `abortion` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əˈbɔɹʃən" |
| `abrasion` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əˈbɹeɪʒən" |
| `absorb` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əbˈzɔɹb" |
| `abuse` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əbˈjus" |
| `accommodate` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əˈkɑməˌdeɪt" |
| `accountants` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əˈkaʊntənts" |
| `accumulate` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əkˈjumjəˌɫeɪt" |
| `accuse` | `ipa` | medium | confirmed | non-atlas entry (sourced from ipa-dict en_US) stores US IPA in ipa without ipaUs: "əkˈjuz" |

### `ipa-accent-mixed` — 同一音标字符串混杂英式与美式符号（0 条）

当前词库未检出该规则命中项（单元测试已覆盖正/负合成用例）。

### `ipa-format-suspect` — 音标格式异常（空值/残留斜杠/非 IPA 字符/缺主重音/组合音标符）（9 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `drummer` | `ipa` | medium | confirmed | unexpected non-IPA char(s) in ipa="ˈdrʌmə(r)": ((U+28) )(U+29) |
| `flyover` | `ipa` | medium | confirmed | unexpected non-IPA char(s) in ipa="ˈflaiəʊvə(r)": ((U+28) )(U+29) |
| `per` | `ipa` | medium | confirmed | unexpected non-IPA char(s) in ipa="pə(r)": ((U+28) )(U+29) |
| `quiver` | `ipa` | medium | confirmed | unexpected non-IPA char(s) in ipa="ˈkwɪv.ə(r)": ((U+28) )(U+29) |
| `transfer` | `ipa` | medium | confirmed | unexpected non-IPA char(s) in ipa="trænsˈfɜː(r)": ((U+28) )(U+29) |
| `weather` | `ipa` | medium | confirmed | unexpected non-IPA char(s) in ipa="ˈweðə(r)": ((U+28) )(U+29) |
| `bitter` | `ipaUs` | low | needs-review | combining caron below (U+032C voiced flap diacritic) in ipaUs="ˈbɪt̬.ɚ" |
| `notice` | `ipaUs` | low | needs-review | combining caron below (U+032C voiced flap diacritic) in ipaUs="ˈnoʊ.t̬ɪs" |
| `shutter` | `ipaUs` | low | needs-review | combining caron below (U+032C voiced flap diacritic) in ipaUs="ˈʃʌt̬.ɚ" |

### `ipa-ascii-g` — 音标使用 ASCII g 而非 IPA ɡ（低优先级）（0 条）

当前词库未检出该规则命中项（单元测试已覆盖正/负合成用例）。

### `heteronym-single-ipa` — 异读同形词多词性但仅有一条音标（87 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `abstract` | `ipa` | medium | needs-review | heteronym has multiple POS [adj, n] but only one ipa="ˈæbstrækt" |
| `abuse` | `ipa` | medium | needs-review | heteronym has multiple POS [n, v] but only one ipa="əbˈjus"; ex[0] hint=n/adj? |
| `addict` | `ipa` | medium | needs-review | heteronym has multiple POS [n, v] but only one ipa="ˈæˌdɪkt"; ex[0] hint=n/adj? |
| `address` | `ipa` | medium | needs-review | heteronym has multiple POS [n, v] but only one ipa="əˈdres"; ex[0] hint=n/adj? |
| `advocate` | `ipa` | medium | needs-review | heteronym has multiple POS [n, v] but only one ipa="ˈædvəkeɪt"; ex[0] hint=n/adj? |
| `affix` | `ipa` | medium | needs-review | heteronym has multiple POS [n, v] but only one ipa="ˈæfɪks" |
| `aggregate` | `ipa` | medium | needs-review | heteronym has multiple POS [adj, n, v] but only one ipa="ˈæɡɹəɡeɪt"; ex[0] hint=n/adj? |
| `alloy` | `ipa` | medium | needs-review | heteronym has multiple POS [n, v] but only one ipa="ˈælɔɪ"; ex[0] hint=n/adj? |
| `ally` | `ipa` | medium | needs-review | heteronym has multiple POS [n, v] but only one ipa="ˈælaɪ"; ex[0] hint=n/adj? |
| `alternate` | `ipa` | medium | needs-review | heteronym has multiple POS [adj, v] but only one ipa="ˈɔɫtɝˌneɪt" |

### `example-missing-headword` — 例句未包含词头或其屈折形式（0 条）

当前词库未检出该规则命中项（单元测试已覆盖正/负合成用例）。

### `example-length` — 例句词数越界（< 5 或 > 35 词）（0 条）

当前词库未检出该规则命中项（单元测试已覆盖正/负合成用例）。

### `example-tatoeba-informal` — Tatoeba 例句口语化/含人称对话或感叹疑问（225 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `abbreviation` | `ex[0].e` | low | needs-review | Tatoeba example flags [quote/dialogue]: "In dictionaries, \"m.n.\" is abbreviation for masculine noun." |
| `abort` | `ex[0].e` | low | needs-review | Tatoeba example flags [contraction, 1st/2nd-person-or-name]: "I don't want to abort the mission now." |
| `accountants` | `ex[0].e` | low | needs-review | Tatoeba example flags [contraction]: "In many cultures, accountants aren't thought of as an exciting lot." |
| `accuse` | `ex[0].e` | low | needs-review | Tatoeba example flags [exclamation/question, 1st/2nd-person-or-name]: "Do people ever accuse you of being rude?" |
| `allege` | `ex[0].e` | low | needs-review | Tatoeba example flags [contraction, 1st/2nd-person-or-name]: "I allege that you are wrong, so I don't want to say a word anymore." |
| `ambiguity` | `ex[0].e` | low | needs-review | Tatoeba example flags [exclamation/question]: "There is just so much beauty in ambiguity!" |
| `ammunition` | `ex[0].e` | low | needs-review | Tatoeba example flags [contraction]: "We can't afford to waste any more ammunition." |
| `annihilate` | `ex[0].e` | low | needs-review | Tatoeba example flags [contraction]: "Bush didn't send troops to annihilate other countries." |
| `appeal` | `ex[0].e` | low | needs-review | Tatoeba example flags [contraction]: "She's very pretty, but she has no appeal." |
| `appreciable` | `ex[0].e` | low | needs-review | Tatoeba example flags [contraction]: "He's shown no appreciable change of attitude." |

### `example-duplicate` — 同一例句在多个词头间重复复用（12 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `belly` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [belly, ivory]: "His belly as of ivory, set with sapphires." |
| `cherish` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [cherish, humanity]: "So long as we are among humans, let us cherish humanity." |
| `circumference` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [circumference, radius]: "How is the radius calculated, when the circumference is known?" |
| `humanity` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [cherish, humanity]: "So long as we are among humans, let us cherish humanity." |
| `ivory` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [belly, ivory]: "His belly as of ivory, set with sapphires." |
| `malaria` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [malaria, nausea]: "The onset of malaria is marked by nausea, vomiting, fever, chills, and headache." |
| `nausea` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [malaria, nausea]: "The onset of malaria is marked by nausea, vomiting, fever, chills, and headache." |
| `pence` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [pence, pounds]: "Take care of the pence, and the pounds will take care of themselves." |
| `pounds` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [pence, pounds]: "Take care of the pence, and the pounds will take care of themselves." |
| `radius` | `ex[0].e` | medium | confirmed | duplicate example reused across 2 words [circumference, radius]: "How is the radius calculated, when the circumference is known?" |

### `synonym-sense-mismatch` — 同义词释义零汉字重合/词性不重合/多词或低频（2523 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `abide` | `syn` | medium | needs-review | syn="digest": zero CJK gloss overlap (head="遵守；服从；容忍；忍受" vs syn="消化；理解；吸收信息；摘要；文摘") |
| `accelerate` | `syn` | low | needs-review | multi-word synonym "speed up" |
| `abnormal` | `syn` | medium | needs-review | syn="unusual": zero CJK gloss overlap (head="异常的；反常的" vs syn="不寻常的；与众不同的") |
| `accompany` | `syn` | low | needs-review | syn="companion": no POS overlap ([v] vs [n]) (head="陪同；陪伴；伴随；与……同时发生；为……伴奏" vs syn="同伴；伴侣；参考指南；手册") |
| `abolish` | `syn` | medium | needs-review | syn="scrap": zero CJK gloss overlap (head="废除；取消" vs syn="碎片, 残余物, 些微, 片断, 铁屑, 吵架；扔弃, 敲碎, 拆毁；互相殴打") |
| `accompany` | `syn` | low | needs-review | syn="company": no POS overlap ([v] vs [n]) (head="陪同；陪伴；伴随；与……同时发生；为……伴奏" vs syn="公司；陪伴；作伴") |
| `abrasion` | `syn` | medium | needs-review | syn="scratch": zero CJK gloss overlap (head="磨擦, 磨损, 磨损处；磨耗; 磨蚀" vs syn="挠；搔；刮伤；划伤；划痕；抓伤") |
| `acknowledge` | `syn` | low | needs-review | syn="receipt": no POS overlap ([v] vs [n]) (head="承认, 告知收悉, 答谢, 报偿；承认, 答谢, 收到的通知" vs syn="收据；小票；收到；接收；收入；进款") |
| `abridge` | `syn` | medium | needs-review | syn="condense": zero CJK gloss overlap (head="删节；节略" vs syn="使浓缩, 使压缩, 缩短；浓缩, 凝结") |
| `action` | `syn` | low | needs-review | syn="execute": no POS overlap ([n] vs [v]) (head="行动；措施；行为；举动；精彩刺激的场面；剧情" vs syn="执行, 实行, 完成, 处死, 制成；执行") |
| `abridge` | `syn` | medium | needs-review | syn="shorten": zero CJK gloss overlap (head="删节；节略" vs syn="缩短；变短") |
| `action` | `syn` | low | needs-review | syn="fulfil": no POS overlap ([n] vs [v]) (head="行动；措施；行为；举动；精彩刺激的场面；剧情" vs syn="履行；完成；满足；符合；实现") |

### `root-coincidence-suspect` — 词根格式缺陷与短词根巧合匹配风险（575 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `-age` | `f` | medium | confirmed | root function note truncated at 220 chars: "...age> storage) Some nouns ending in…" |
| `-ad, -ade -> decade` | `h` | low | needs-review | short root "-ad" (len=2) matched inside "decade" [mid-word] leaving "dec" \| "e" |
| `-ation` | `f` | medium | confirmed | root function note truncated at 221 chars: "... in -ate (information, alteration)." |
| `-an, -ian, -ean -> asian` | `ex` | low | needs-review | short root "-ian" (len=3) matched inside "asian" [short-residual] leaving "as" \| "" |
| `com-` | `f` | medium | confirmed | root function note truncated at 221 chars: "...e the assimilated forms col-, con-," |
| `-an, -ian, -ean -> mediterranean` | `h` | low | needs-review | short root "-an" (len=2) matched inside "mediterranean" [mid-word, non-affix-fragment] leaving "mediterr" \| "ean" |
| `sub-` | `f` | medium | confirmed | root function note truncated at 221 chars: "...up. It has multiple forms, as the '" |
| `-ant, -ent -> accidental` | `ex` | low | needs-review | short root "-ent" (len=3) matched inside "accidental" [mid-word] leaving "accid" \| "al" |
| `-ant, -ent -> agent` | `h` | low | needs-review | short root "-ent" (len=3) matched inside "agent" [short-residual] leaving "ag" \| "" |
| `-ant, -ent -> antecedent` | `h` | low | needs-review | short root "-ant" (len=3) matched inside "antecedent" [non-affix-fragment] leaving "" \| "ecedent" |
| `-ar1 -> particular` | `h` | low | needs-review | short root "-ar1" (len=2) matched inside "particular" [mid-word, short-residual, non-affix-fragment] leaving "p" \| "ticular" |
| `-en1 -> enlighten` | `h` | low | needs-review | short root "-en1" (len=2) matched inside "enlighten" [non-affix-fragment] leaving "" \| "lighten" |

### `awl-consistency` — AWL 列表一致性（数量/子表/词族词干）（11 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `alternative` | `awl` | low | needs-review | potential duplicate/shared AWL stem across sublists: "alternative" (sublist 3) vs "alter" (sublist 5) |
| `authority` | `awl` | low | needs-review | potential duplicate/shared AWL stem across sublists: "authority" (sublist 1) vs "author" (sublist 6) |
| `brief` | `fam` | low | needs-review | AWL fam item "brevity" shares only 2-char prefix with "brief" |
| `cease` | `fam` | low | needs-review | AWL fam item "cessation" shares only 2-char prefix with "cease" |
| `clarify` | `fam` | low | needs-review | AWL fam item "clear" shares only 2-char prefix with "clarify" |
| `estimate` | `fam` | low | needs-review | AWL fam item "underestimate" shares only 0-char prefix with "estimate" |
| `foundation` | `awl` | low | needs-review | potential duplicate/shared AWL stem across sublists: "foundation" (sublist 7) vs "found" (sublist 9) |
| `investigate` | `awl` | low | needs-review | potential duplicate/shared AWL stem across sublists: "investigate" (sublist 4) vs "invest" (sublist 2) |
| `mediate` | `awl` | low | needs-review | potential duplicate/shared AWL stem across sublists: "mediate" (sublist 9) vs "media" (sublist 7) |
| `priority` | `awl` | low | needs-review | potential duplicate/shared AWL stem across sublists: "priority" (sublist 7) vs "prior" (sublist 4) |

### `source-zh-conflict` — 顶层中文与释义数组冲突或重复/零重合（1780 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `arrest` | `senses[1].z` | low | confirmed | duplicate Chinese gloss across senses: "逮捕；拘捕" |
| `abide` | `senses` | low | needs-review | same-POS (v.) senses share zero CJK chars: "遵守；服从 \| 容忍；忍受" |
| `bid` | `senses[1].z` | low | confirmed | duplicate Chinese gloss across senses: "出价；投标" |
| `absolute` | `senses` | low | needs-review | same-POS (adj.) senses share zero CJK chars: "完全的；彻底的 \| 绝对的；不受限制的" |
| `browse` | `senses[1].z` | low | confirmed | duplicate Chinese gloss across senses: "浏览, 吃草" |
| `academic` | `senses` | low | needs-review | same-POS (adj.) senses share zero CJK chars: "学业的；学术的 \| 纯理论的；无实际意义的" |
| `capture` | `senses[2].z` | low | confirmed | duplicate Chinese gloss across senses: "捕获；俘获" |
| `accede` | `senses` | low | needs-review | same-POS (v.) senses share zero CJK chars: "同意；应允 \| 就任；即位" |
| `caution` | `senses[2].z` | low | confirmed | duplicate Chinese gloss across senses: "警告；告诫" |
| `accessible` | `senses` | low | needs-review | same-POS (adj.) senses share zero CJK chars: "可进入的；可使用的 \| 易懂的" |

### `pos-forms-conflict` — 词性与词形变化（exchange）冲突或含 0: 基词引用（1016 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `accountants` | `forms` | medium | needs-review | forms references base lemma "0:accountant" (0:accountant/1:s) with plural marker 1:s — may be inflected/derived form |
| `abstract` | `forms` | low | needs-review | noun-only senses [adj,n] carry verb forms (s:abstracts/d:abstracted/i:abstracting/3:abstracts/p:abstracted) |
| `activities` | `forms` | medium | needs-review | forms references base lemma "0:activity" (0:activity/1:s) with plural marker 1:s — may be inflected/derived form |
| `accounting` | `forms` | low | needs-review | forms references base lemma "0:account" (0:account/1:i/i:accounting) — may be inflected/derived form |
| `aerodynamics` | `forms` | medium | needs-review | forms references base lemma "0:aerodynamic" (0:aerodynamic/1:s) with plural marker 1:s — may be inflected/derived form |
| `accounting` | `forms` | low | needs-review | noun-only senses [n] carry verb forms (0:account/1:i/i:accounting) |
| `affairs` | `forms` | medium | needs-review | forms references base lemma "0:affair" (0:affair/1:s) with plural marker 1:s — may be inflected/derived form |
| `accrued` | `forms` | low | needs-review | forms references base lemma "0:accrue" (0:accrue/1:dp/d:accrued/p:accrued) — may be inflected/derived form |
| `antibiotics` | `forms` | medium | needs-review | forms references base lemma "0:antibiotic" (0:antibiotic/1:s) with plural marker 1:s — may be inflected/derived form |
| `acrobat` | `forms` | low | needs-review | noun-only senses [n] carry verb forms (s:acrobats/3:acrobats) |

### `cefr-frequency-mismatch` — CEFR 等级与 BNC/COCA 词频排名倒挂（2 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `children` | `cefr` | low | needs-review | CEFR A1 but min(bnc,frq)=23840 (> 20000) |
| `postcode` | `cefr` | low | needs-review | CEFR A2 but min(bnc,frq)=22564 (> 20000) |

### `integrity` — 基础完整性（重复/大写/空白/HTML 实体/空字段/屈折释义泄漏）（197 条）

| 词条/键 | 字段 | 严重度 | 状态 | 证据 |
|---|---|---|---|---|
| `abrasion` | `ex` | low | confirmed | missing example sentences |
| `aggravate` | `ex` | low | confirmed | missing example sentences |
| `allot` | `ex` | low | confirmed | missing example sentences |
| `analytical` | `ex` | low | confirmed | missing example sentences |
| `antagonism` | `ex` | low | confirmed | missing example sentences |
| `apostrophe` | `ex` | low | confirmed | missing example sentences |
| `artillery` | `ex` | low | confirmed | missing example sentences |
| `bewilder` | `ex` | low | confirmed | missing example sentences |
| `bitumen` | `ex` | low | confirmed | missing example sentences |
| `booklist` | `ex` | low | confirmed | missing example sentences |

## 五、异读同形词单音标抽样（前 25 个）

| 词条 | 词性集合 | 当前 `ipa` | 首例句词性线索 |
|---|---|---|---|
| `abstract` | adj, n | `ˈæbstrækt` | — |
| `abuse` | n, v | `əbˈjus` | n/adj? |
| `addict` | n, v | `ˈæˌdɪkt` | n/adj? |
| `address` | n, v | `əˈdres` | n/adj? |
| `advocate` | n, v | `ˈædvəkeɪt` | n/adj? |
| `affix` | n, v | `ˈæfɪks` | — |
| `aggregate` | adj, n, v | `ˈæɡɹəɡeɪt` | n/adj? |
| `alloy` | n, v | `ˈælɔɪ` | n/adj? |
| `ally` | n, v | `ˈælaɪ` | n/adj? |
| `alternate` | adj, v | `ˈɔɫtɝˌneɪt` | — |
| `appropriate` | adj, v | `əˈprəʊpriət` | n/adj? |
| `approximate` | adj, v | `əˈprɒksɪmət` | n/adj? |
| `articulate` | adj, v | `ɑːˈtɪkjələt` | n/adj? |
| `associate` | adj, n, v | `əˈsəʊsieɪt` | — |
| `attribute` | n, v | `əˈtrɪbjuːt` | — |
| `combat` | n, v | `ˈkɒmbæt` | v? |
| `combine` | n, v | `kəmˈbaɪn` | — |
| `compact` | adj, v | `ˈkɑmpækt` | n/adj? |
| `compound` | n, v | `ˈkɒmpaʊnd` | n/adj? |
| `conduct` | n, v | `kənˈdʌkt` | v? |
| `conflict` | n, v | `ˈkɒnflɪkt` | — |
| `console` | n, v | `kənˈsəʊl` | v? |
| `contest` | n, v | `ˈkɒntest` | n/adj? |
| `contract` | n, v | `ˈkɒntrækt` | n/adj? |
| `contrast` | n, v | `ˈkɑntɹæst` | — |

## 六、局限性与复跑说明

- **无本地官方 AWL 原表**：仓库未随附 Coxhead AWL 570 词权威 JSON（`awl-headwords.json` 需另行下载），因此只能校验计数=570、子表范围 1..10、跨子表近似词干与 `fam` 前缀一致性，无法逐词核验是否与官方原表存在漏录或错分。
- **中文零重合启发式误报**：`synonym-sense-mismatch` 对完全正确的中文同义表达（如 `abnormal`“异常” vs `unusual`“不寻常”）也会标为 `needs-review`，但可有效暴露 WordNet 跨义项漂移（如 `abide` → `digest`）。
- **BNC/COCA 词频与屈折词形**：部分高频不规则复数（如 `children`）在词频表中归并到词元 `child`，导致出现 `CEFR A1` 但 `min(bnc,frq)=23840` 的正常统计偏差。
- **短词根启发式**：`root-coincidence-suspect` 的 `needs-review` 项基于子串位置与残留片段启发式筛查，用于提示人工排查，不能直接当作词源错误证据。

### 复跑命令

```bash
node scripts/audit-reading-bank.mjs
npx vitest run src/features/ielts/domain/bankAudit.test.js
```
