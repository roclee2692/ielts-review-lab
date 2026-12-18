# 雅思学习仓库 · 独立阅读题库

2026-12-15 本地版。已验证 Node 26.15.0。双击仓库根目录的「阅读题库.command」或在仓库运行 `npm run bank`，打开 http://127.0.0.1:4317/ielts/bank 。用完按 Control+C。仅监听本机，离线题不依赖外部服务。这个入口与普通 Vite 开发页、原 macOS 壳分开，旧阅读模考没有改动。

## 做第一篇

1. 通用阅读 → 按标题筛选，勾选一篇或多篇开始。也可随机抽一篇，或者三篇共 40 题、60 分钟。整卷按完整材料抽取，不代表雅思考试难度和题型分布。仅未做可选，题量不足时不拼凑。
2. 从原文摘录短答案，等显示已保存再离开。刷新会恢复。计时以本机服务截止时间为准，超时按最后成功保存的版本结算。当前单用户、一次一份未交卷练习，避免多标签页同时操作。
3. 交卷看答案与原文位置 → 同步到复盘与错题库 → 进入今日复习 → 先回忆，显示答案 → 自评。复习记录保存在当前浏览器和端口，其他浏览器、旧桌面壳不会自动共享。清理浏览器数据前用设置页备份复盘。该备份不含题库和试卷。
4. 官方样题 → 选任务 → 打开官方机考题面，切回本地答题卡。若机考页不可用，按备用入口找对应题型。官方原文和题干未镜像，链接需要联网。不要将通用阅读成绩折算成雅思 Band。

## 来源与更新

- [IELTS Partners · Academic Reading](https://ielts.org/take-a-test/preparation-resources/sample-test-questions/academic-test) 的七组外链卡，含判断、笔记、表格、特征匹配、两种概要、句子填空。答案依据相应 PDF，交卷后可打开。仅个人非商业学习，保留[原站条款](https://ielts.org/legal/ielts-copyright-and-trade-mark-statement)。未采集九分题库。
- [SQuAD 1.1 dev](https://rajpurkar.github.io/SQuAD-explorer/dataset/dev-v1.1.json) 来自 [Rajpurkar 等与 Wikipedia 贡献者](https://rajpurkar.github.io/SQuAD-explorer/)，数据和筛选转换后的数据沿用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)，独立于仓库代码许可。逐条核原文偏移，至少两份标注同意一项，保留符合长度及格式要求的原文候选，按段去重、剔除同题冲突和不足三题的段落。未逐题人工审校，近义改写可能判错。仅作英文阅读训练。
- 完整数据校验值取自 [TensorFlow Datasets](https://github.com/tensorflow/datasets/blob/master/tensorflow_datasets/url_checksums/squad.txt)。若需恢复，在仓库执行以下命令。固定版本检查失败会拒绝导入，断线可重跑。SQLite 导入按批次事务提交，失败回滚后可重跑，已提交材料按哈希跳过，不会静默覆盖冲突。

```sh
aria2c -c -x4 -s4 --max-tries=3 --checksum=sha-256=95aa6a52d5d6a735563366753ca50492a658031da74f301ac5238b03966972c9 -d /private/tmp -o squad-reading-dev-v1.1.json https://rajpurkar.github.io/SQuAD-explorer/dataset/dev-v1.1.json
npm run bank:import -- /private/tmp/squad-reading-dev-v1.1.json
```

自有或获准材料用 `npm run bank:import -- "/绝对路径/材料.json"` 导入，再刷新网页。输入为 JSON 数组，每篇沿用原 mock 的 title、passage、part（0 通用或 1–3）、questions（prompt、type、key、options、instruction、explanation），另需 source、license 字符串和 allowReuse 为 true。支持 gap、tfng、ynng、mcq、mcq-multi、matching。题库文件和含答案原件放在仓库外。当前不解析 PDF、Word 或九分资源包。

## 存储及复测

题库和试卷在仓库同级的 .ielts-reading-bank/reading.sqlite，关闭服务后单独备份。可用 IELTS_BANK_HOME 指定独立目录。题面由本地服务投影，交卷前不返回答案、解析或答案链接。此机制无法阻止设备所有者自行查看源文件。新服务不依赖 LearnForge。

在仓库运行 `node --test reading-bank/bank.test.mjs`。Node 26 下旧测试可用 `NODE_OPTIONS=--no-experimental-webstorage npm test`。浏览器检查需先构建 `node_modules/.bin/vite build --outDir node_modules/.ielts-reading-ui`，再执行 `SQUAD_FILE=/private/tmp/squad-reading-dev-v1.1.json node reading-bank/browser-check.mjs`，可用 CHROMIUM_PATH 指定本机无头浏览器。它使用临时数据库和临时浏览器，不向个人记录写测试答案。
