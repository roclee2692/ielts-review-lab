# IELTS Review Lab · 雅思复盘与刻意练习

[简体中文](README.md) · [English](README_EN.md) · [Deutsch](README_DE.md)

**做完题之后的私教。** 把“看答案”变成“知道为什么错、下次怎么不错”。

这里不出新题，也不内置任何真题。你在纸质剑桥书、刷题网站或 App 上做完一篇阅读或一个 Part 听力，把原文（或文稿）、题目、答案册和自己的答案交进来：

1. **确定性判题**：字数要求、单复数、拼写、判断题标签体系，全部由规则判定，可测试、有出处。
2. **只依据原文的讲解**：定位句、同义替换对照、为什么答案册对、你为什么错。程序会检查引文经规范化后是否匹配所提供文本中的一段。引文存在并不代表整段解释已经被验证。
3. **归因**：固定错因表，规则能定的规则定，其余你点、模型补。
4. **刻意练习**：错题按 1/3/7/14/30 天回来；可以观察同类错误复发率；网页版按保留的复盘摘要计算，日常保存跨模块共保留最近 100 条，并非终身统计。

写作和口语是分步训练系统：小步骤反复练，反馈少而准，不代写。

> 内置示例不是官方真题。只使用你有权使用的材料；原文可能随模型请求发出，细节见下方。

## 两种用法，同一个引擎

| | 网页版 | 本地 MCP 引擎 |
|---|---|---|
| 模型从哪来 | 你自己的 API key（默认 DeepSeek，也可配置兼容接口；取决于服务商支持）；没 key 也能判题、记错题，讲解用醒目标注的模拟反馈 | 用支持 MCP 的宿主（例如 Claude Desktop、Claude Code 或 Codex）；模型访问和额度由宿主决定 |
| 录入 | 粘贴 + 自动拆题；题集库 + 一行答案速记 | 直接把书页照片、App 截图拖进对话，宿主模型识别后交给引擎校验 |
| 数据 | 浏览器本地，可导出 / 恢复 | 本机文件夹（默认 `~/.ielts-review-lab`），JSON，与浏览器资料库分开，不自动同步 |

两条路复用项目的判题、换算和引用核验等规则。导入、数据存储和界面功能不完全相同。

## 网页版

建议用 Node 22（至少 22.13）和仓库锁定的依赖：

```bash
npm ci
npm run dev
```

打开 <http://localhost:5173/ielts>。

- **配置模型**：设置页填服务商、API key、模型名。设置保存在浏览器。启用真实模型讲解后，请在发送预览中核对材料；配置模型或测试连接也会与所选服务交互。若使用 Vercel 的 `/api/ielts/llm` 同源中转，代理会处理请求（含 key 和模板变量）再转发给服务商。仅把材料发给你信任的服务。
- **录入只有三个框**：原文（可选）、题目（可选）、答案。答案册和你自己的答案写在一个框里，对着答案册批改时怎么写就怎么贴：

  ```text
  1 FALSE NG
  2 two weeks | two week
  3 B ✓
  4 C ✗ A
  ```

  题目框整段贴，`Write TRUE, FALSE or NOT GIVEN`、`NO MORE THAN TWO WORDS` 这些说明行会自动带给后面的题。同一篇存进题集库后，重做时载入，只补这次的答案。
- **从你做题时的处境讲起**：每道错题先点一下当时的情况（没找到定位词、首次经过答案句没认出、FALSE/NG 犹豫……），讲解按“题干在问什么 → 原文在哪、怎么找过去 → 句子拆开看 → 你为什么会这样答”展开，证据不够会直说“不确定”，然后可以接着追问。
- **复盘报告**：错题表、同义替换表（带替换机制和证据强度）、难词短语表，一键复制或下载 `.md` / `.csv`。
- **做题方法**：内置平行阅读法，可以改，也可以写自己的方法。开始复盘前先看到它；复盘时记方法的执行指标（首次经过答案句却没认出、无效回读），分析页比较早期和近期记录。每篇请明确填写两项指标：未填会按 0 算，记录较少时两组也可能重叠。
- **拼写听写**：听力里因拼写、单复数、数字丢分的词集中重写，用浏览器自带的英文语音朗读（英音/澳音/美音、可调语速），同一套规则判。
- **导入笔记 / 话题清单**：写作知识卡片支持导入 Markdown 或 JSON 笔记；口语支持导入本季话题清单（纯文本或 JSON）。
- **整套练习**：「套题」页按来源系列归组，每个 `Passage` / `Part` 只取最新复盘，可能把首做和重做拼在一起，不等于同一次限时模考。要保留两次独立结果，请为每次用不同、且在各篇一致的来源名，例如 `Demo Test A Run 1 Passage 1` 到 `Passage 3`，下次改为 `Run 2`；听力用 `Part 1` 到 `Part 4`。重用题集库材料时，加载后改来源，不需再存一份就取消勾选「存进题集库」。也可以在同名重做前导出原来的整套 Markdown 快照。阅读使用 Academic 换算表；整套收齐且有 37–40 题时，用实际答对数估算，不补足到 40，也不是官方成绩。
- **写作计词**：完整模拟显示包含分隔标签的合计估数。请分别数两篇正文，不计标签，核对 [IELTS Academic 要求](https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-writing)：Task 1 至少 150 词，Task 2 至少 250 词。
- **备份**：「导出全部学习数据」排除设置中的 API key，但可能包含已保存的题集原文和模型日志。导入会覆盖文件中受支持的区块，不合并，也不导入模型日志。「已导入」不保证每个区块都写入成功。请保留原 JSON 并先备份目标浏览器中已有的数据。导入并刷新后，核对能辨认的题集、复盘记录及要迁移的错题或复习队列，再清理旧浏览器资料。
- **讲解复现包**：这是另一种导出，不含专门的原始输入字段，但模型输出可能引述原文；分享前请检查。v0.4 的多条日志导出还可能截断较旧条目的结构，不能把复现包当作完整备份。

## 本地 MCP 引擎（订阅路线）

直接启动不需要安装 npm 依赖。建议沿用 Node 22：

```bash
node mcp/server.js
```

**Claude 桌面版**：在 `claude_desktop_config.json` 的 `mcpServers` 里加一项（路径换成你的克隆位置）：

```json
{
  "mcpServers": {
    "ielts-review-lab": {
      "command": "node",
      "args": ["/absolute/path/to/ielts-review-lab/mcp/server.js"],
      "env": { "IELTS_LAB_DATA": "/absolute/path/to/your/ielts-data" }
    }
  }
}
```

**Claude Code**：

```bash
claude mcp add ielts-review-lab -- node /absolute/path/to/ielts-review-lab/mcp/server.js
```

再把 [`skills/ielts-review/SKILL.md`](skills/ielts-review/SKILL.md) 放进宿主的技能目录（Claude Code 是 `~/.claude/skills/ielts-review/`），模型就知道怎么带你复盘。

工具：

| 工具 | 作用 |
|---|---|
| `list_sets` | 已录过的题集，重做时复用 |
| `ingest_passage` | 录入原文、题目、答案册、你的答案（或一行速记）、听力反思；检查题号连续、标签合法、答案对得上，不合格退回 |
| `judge_set` | 唯一判对错的地方 |
| `submit_explanation` | 提交讲解；引用不在原文里、错因不在表里都会被退回 |
| `set_cause` | 你确认或改错因；之后模型讲解不会覆盖 |
| `weakness` | 错因分布 + 复发率 |
| `today` / `mark_reviewed` | 今天到期的错题（先不给答案）和重做结果 |
| `report` | 错题表、同义替换表、难词短语表（Markdown） |
| `method` | 你的做题方法：查看、切换、保存自己改过的版本 |

用户没给原文或答案时，宿主模型可以按来源联网找，引擎会把它们标成“来自网络”，判题结果里提醒你核对答案册。

重做同一题集时，先用 `list_sets` 核对来源，再用 `ingest_passage` 传入 `module`、已有 `set_id` 和新答案，不要用 `source` 重新录入题目。若题目或答案册确有改版，在来源名前缀标注新版本，先确认不会与现有题集 ID 重合，再单独录入。同一规范化 ID 会覆盖原题集，部分校验失败也不保证原题集未变。

## 开发

```bash
npm run check
```

依次跑 lint、类型检查、测试、构建及生成的工具文件一致性检查。另用 `npm run ielts:check-template-versions` 检查模板版本用例。[已记录的 Ubuntu CI](https://github.com/roclee2692/ielts-review-lab/actions/runs/40476473055/job/122095832959) 使用 Node 22.23.3，15 个文件中的 155 项测试通过；该轮没有运行 Playwright。浏览器端到端测试单独执行：

```bash
npx playwright install chromium
npm run test:e2e
```

文档：

- [docs/ielts/ARCHITECTURE.md](docs/ielts/ARCHITECTURE.md)：分层、依赖方向、关键取舍、v0.3 合并说明
- [docs/ielts/RULES.md](docs/ielts/RULES.md)：每条雅思规则的公开来源、访问日期，以及标为“非官方假设”的部分
- [docs/ielts/PROMPTS.md](docs/ielts/PROMPTS.md)：每个模型模板的用途、版本、变量、输出结构和约束
- [docs/ROADMAP.md](docs/ROADMAP.md)：做了什么、接下来做什么、明确不做什么
- [docs/ielts/REVIEW_AND_AUDIT.md](docs/ielts/REVIEW_AND_AUDIT.md)：复盘与日志字段（导出边界以本文上方说明为准）

## 版权边界

仓库不附带官方或剑桥真题、音频或文稿。网页复盘摘要默认不保留全文；主动存入题集库的原文、或 MCP 已录入的材料，可写入本地存储。使用外部模型、代理或宿主 AI 时，材料可能离开设备；导出文件也可能含原文。只使用和分享你有权处理的资料。

## 许可

MIT。网页版的雅思模块最初写在 cshub 学习站里，这里拆出来独立维护。
