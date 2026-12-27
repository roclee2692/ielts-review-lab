#!/usr/bin/env node
// Build a self-contained blind-listening QA page from the offline voice pack.
//
// Usage:
//   node scripts/blind-qa-build.mjs [--clips DIR] [--out FILE]
//
// Default clips dir: ~/Library/Application Support/IELTS Review Lab/voices-v1
// Default output:    docs/qa/blind-listening.html
//
// The page embeds 30 words × 3 accents (US / GB / AU) as base64 MP3, hides the
// source until the listener submits, shuffles order, and exports per-listener
// JSON for `scripts/blind-qa-report.mjs`.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { pronounce } = require('./voice-pack.cjs')

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ACCENTS = { US: '美音', GB: '英音', AU: '澳音' }

const SAMPLE = [
  ['ball', '易混词'], ['bowl', '易混词'], ['back', '易混词'], ['bake', '易混词'], ['band', '易混词'],
  ['bond', '易混词'], ['though', '易混词'], ['thought', '易混词'], ['ankle', '易混词'], ['uncle', '易混词'],
  ['office', '单复数'], ['offices', '单复数'], ['paint', '单复数'], ['paints', '单复数'], ['clocks', '单复数'],
  ['streams', '单复数'], ['clothes', '词尾'], ['months', '词尾'],
  ['anniversary', '弱读长词'], ['cognitive', '弱读长词'], ['government', '弱读长词'], ['questionnaire', '弱读长词'],
  ['environment', '弱读长词'], ['temperature', '弱读长词'], ['waterfall', '弱读长词'], ['passport', '弱读长词'],
  ['young children', '短语'], ['15 october', '日期'], ['22 january', '日期'], ['01366435772', '电话号码'],
]

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue
    args[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'
  }
  return args
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const home = os.homedir()
  const clipsDir = path.resolve(args.clips || path.join(home, 'Library', 'Application Support', 'IELTS Review Lab', 'voices-v1'))
  const outFile = path.resolve(args.out || path.join(ROOT, 'docs', 'qa', 'blind-listening.html'))
  const index = JSON.parse(fs.readFileSync(path.join(clipsDir, 'index.json'), 'utf8'))

  const words = []
  const clips = {}
  const missing = []
  for (const [word, category] of SAMPLE) {
    const id = word.trim().replace(/\s+/g, ' ').toLowerCase()
    const code = index[id]
    if (!code) { missing.push(word); continue }
    const spoken = pronounce({ say: id }, '连读')
    words.push({ word, spoken, category })
    for (const region of Object.keys(ACCENTS)) {
      const file = path.join(clipsDir, `${code}-${region}.mp3`)
      if (!fs.existsSync(file)) { missing.push(`${word} (${region})`); continue }
      clips[`${word}|${region}`] = fs.readFileSync(file).toString('base64')
    }
  }
  if (missing.length) {
    console.error('Missing clips:', missing.join(', '))
    process.exit(1)
  }

  const data = { version: 1, accents: ACCENTS, words, clips }
  const json = JSON.stringify(data).replace(/</g, '\\u003c')
  const html = TEMPLATE.replace('__QA_DATA__', () => json)
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, html)
  console.log(`wrote ${outFile}: ${words.length} words × ${Object.keys(ACCENTS).length} accents = ${Object.keys(clips).length} clips, ${(html.length / 1024 / 1024).toFixed(2)} MB`)
}

const TEMPLATE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>离线语音包 · 盲听验收</title>
<style>
  :root { color-scheme: light dark; --bg: #f6f5f1; --card: #ffffff; --ink: #1d1d1b; --muted: #6b6a66; --line: #dedbd3; --accent: #1f6f5c; --accent-ink: #ffffff; --bad: #b23a2b; --good: #1f6f5c; --warn: #9a6a00; --soft: #efede7; }
  @media (prefers-color-scheme: dark) { :root { --bg: #14171a; --card: #1d2125; --ink: #ecebe6; --muted: #a3a29c; --line: #33383d; --accent: #63c2a6; --accent-ink: #0f1512; --bad: #f08a78; --good: #63c2a6; --warn: #e0b458; --soft: #252a2f; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 28px 18px 64px; }
  h1 { font-size: 21px; font-weight: 600; margin: 0 0 6px; }
  h2 { font-size: 16px; font-weight: 600; margin: 0 0 10px; }
  p { margin: 0 0 10px; }
  .muted { color: var(--muted); font-size: 13px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 18px 20px; margin-top: 16px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  label.field { display: inline-flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--muted); }
  input[type=text], select { font: inherit; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 9px; padding: 9px 11px; min-width: 180px; }
  button { font: inherit; border-radius: 9px; border: 1px solid var(--line); background: var(--soft); color: var(--ink); padding: 9px 14px; cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); font-weight: 600; }
  button:disabled { opacity: .45; cursor: not-allowed; }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .bar { height: 6px; background: var(--soft); border-radius: 99px; overflow: hidden; margin: 12px 0 4px; }
  .bar i { display: block; height: 100%; background: var(--accent); }
  .big-input { width: 100%; font-size: 20px !important; padding: 13px 14px !important; letter-spacing: .02em; }
  .reveal { margin-top: 14px; padding-top: 14px; border-top: 1px dashed var(--line); }
  .verdict { font-weight: 600; font-size: 17px; }
  .verdict.good { color: var(--good); }
  .verdict.bad { color: var(--bad); }
  .answer { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 15px; background: var(--soft); padding: 2px 7px; border-radius: 6px; }
  .flags { display: flex; flex-wrap: wrap; gap: 14px; margin: 10px 0 2px; font-size: 14px; }
  .flags label { display: inline-flex; gap: 6px; align-items: center; cursor: pointer; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { color: var(--muted); font-weight: 500; }
  .pill { display: inline-block; font-size: 12px; padding: 1px 8px; border-radius: 99px; background: var(--soft); color: var(--muted); }
  .ok { color: var(--good); } .no { color: var(--bad); }
  .stat { display: flex; gap: 22px; flex-wrap: wrap; margin: 8px 0 2px; }
  .stat b { display: block; font-size: 22px; font-weight: 600; }
  .hidden { display: none !important; }
  kbd { font: 12px ui-monospace, Menlo, monospace; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 5px; padding: 0 5px; }
</style>
</head>
<body>
<main>
  <h1>离线语音包 · 盲听验收</h1>
  <p class="muted">30 个词 × 美音 Jenny / 英音 Sonia / 澳音 Natasha = 90 条。顺序随机，提交前不显示单词、朗读文本和口音。请先自由写出你听到的词，再对照；原速为主，0.85× 只用来复查。结果只保存在本机浏览器，导出 JSON 后交给 <code>scripts/blind-qa-report.mjs</code> 汇总。</p>

  <section id="setup" class="card">
    <div class="row">
      <label class="field">听者姓名或编号
        <input id="listener" type="text" maxlength="24" placeholder="例如 listener-1" autocomplete="off">
      </label>
      <label class="field">口音范围
        <select id="scope">
          <option value="ALL">全部（90 题，约 12–15 分钟）</option>
          <option value="US">只测美音（30 题）</option>
          <option value="GB">只测英音（30 题）</option>
          <option value="AU">只测澳音（30 题）</option>
        </select>
      </label>
      <div class="row" style="align-self:flex-end">
        <button id="start" class="primary">开始盲听</button>
        <button id="resume" class="hidden">继续上次</button>
      </div>
    </div>
    <p id="setup-msg" class="muted" style="margin-top:10px">建议至少 3 名独立听者完成全部 90 题；每人的答案互不可见。</p>
  </section>

  <section id="trial" class="card hidden">
    <div class="row" style="justify-content:space-between">
      <span class="pill" id="progress-text"></span>
      <span class="muted" id="listener-text"></span>
    </div>
    <div class="bar"><i id="bar"></i></div>
    <p class="muted" id="hint" style="margin:14px 0 6px">先听，再写下你听到的内容（听不清可以空着提交）。</p>
    <div class="row">
      <button id="play-1" class="primary">▶ 播放（原速 1.0×）</button>
      <button id="play-slow">▶ 慢速 0.85×</button>
      <span class="muted" id="play-count"></span>
    </div>
    <div style="margin-top:14px">
      <label class="field" for="answer">你听到了什么？
        <input id="answer" class="big-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="写下单词或短语，然后按 Enter 提交">
      </label>
    </div>
    <div class="row" style="margin-top:10px">
      <button id="submit" class="primary">提交并对照</button>
      <button id="skip">没听清，空着提交</button>
    </div>
    <div id="reveal" class="reveal hidden">
      <p id="verdict" class="verdict"></p>
      <p style="margin:6px 0">正确答案：<span id="correct-word" class="answer"></span> <span id="accent-tag" class="pill"></span> <span id="category-tag" class="pill"></span></p>
      <p class="muted" style="margin:4px 0 10px">实际朗读文本：<span id="spoken" class="answer"></span></p>
      <div class="flags" role="group" aria-label="问题标记">
        <label><input type="checkbox" data-flag="含糊"> 听起来含糊</label>
        <label><input type="checkbox" data-flag="截断或切头"> 被截断 / 切头切尾</label>
        <label><input type="checkbox" data-flag="串音或杂音"> 串音 / 杂音 / 削波</label>
      </div>
      <div class="row" style="margin-top:12px">
        <button id="replay-1">再听原速</button>
        <button id="replay-slow">再听 0.85×</button>
        <button id="next" class="primary">下一题 →</button>
      </div>
    </div>
  </section>

  <section id="done" class="card hidden">
    <h2>本轮完成</h2>
    <div class="stat">
      <div><b id="sum-acc"></b><span class="muted">正确率</span></div>
      <div><b id="sum-correct"></b><span class="muted">听对 / 总题数</span></div>
      <div><b id="sum-flag"></b><span class="muted">标记问题样本</span></div>
    </div>
    <div id="sum-accents" class="muted" style="margin:8px 0"></div>
    <div class="row" style="margin-top:12px">
      <button id="export" class="primary">导出 JSON 结果</button>
      <button id="restart">清空并重新开始</button>
    </div>
    <div id="mistakes" style="margin-top:16px"></div>
  </section>
</main>
<script>
const DATA = __QA_DATA__;
const STORE = 'irl-blind-qa-v1';
const $ = id => document.getElementById(id);
const norm = text => String(text || '').trim().toLowerCase().replace(/\\s+/g, ' ');
const same = (a, b) => {
  const x = norm(a), y = norm(b);
  if (x === y) return true;
  return x.replace(/[\\s-]/g, '') === y.replace(/[\\s-]/g, '');
};
let session = null;
let currentAudio = null;
let lastSpeed = 1;

function load() {
  try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { return null; }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(session)); } catch { /* private mode */ }
}
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function stopAudio() {
  if (currentAudio) {
    currentAudio.onended = currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio = null;
  }
}
function play(region, speed) {
  const trial = session && session.trials[session.index];
  if (!trial) return;
  stopAudio();
  const b64 = DATA.clips[trial.word + '|' + region];
  if (!b64) return;
  lastSpeed = speed;
  trial.plays = (trial.plays || 0) + 1;
  const audio = new Audio('data:audio/mpeg;base64,' + b64);
  audio.playbackRate = speed;
  currentAudio = audio;
  audio.onended = () => { if (currentAudio === audio) currentAudio = null; renderCount(); };
  audio.onerror = () => { if (currentAudio === audio) currentAudio = null; };
  audio.play().catch(() => {});
  renderCount();
}
function renderCount() {
  const trial = session && session.trials[session.index];
  $('play-count').textContent = trial && trial.plays ? '已播放 ' + trial.plays + ' 次' + (lastSpeed !== 1 ? '（最近 0.85×）' : '') : '';
}
function buildTrials(listener, scope) {
  const words = DATA.words;
  const regions = scope === 'ALL' ? Object.keys(DATA.accents) : [scope];
  const trials = [];
  for (const region of regions) for (const item of words) trials.push({ word: item.word, spoken: item.spoken, category: item.category, region });
  return shuffle(trials);
}
function show(id) {
  for (const name of ['setup', 'trial', 'done']) $(name).classList.toggle('hidden', name !== id);
}
function renderSetup() {
  const saved = load();
  const msg = $('setup-msg');
  if (saved && saved.trials && saved.results && Object.keys(saved.results).length && saved.index < saved.trials.length) {
    $('resume').classList.remove('hidden');
    $('resume').textContent = '继续 ' + saved.listener + '（' + (saved.index + 1) + ' / ' + saved.trials.length + '）';
    msg.textContent = '检测到未完成的记录：' + saved.listener + '，已答 ' + Object.keys(saved.results).length + ' 题。';
  } else {
    $('resume').classList.add('hidden');
  }
}
function startSession(listener, scope, fresh) {
  if (fresh) {
    session = { listener, scope, trials: buildTrials(listener, scope), index: 0, results: {}, startedAt: Date.now() };
  }
  save();
  show('trial');
  renderTrial();
}
function renderTrial() {
  const trial = session.trials[session.index];
  if (!trial) return renderDone();
  $('progress-text').textContent = '第 ' + (session.index + 1) + ' / ' + session.trials.length + ' 题';
  $('listener-text').textContent = '听者 ' + session.listener;
  $('bar').style.width = (session.index / session.trials.length * 100) + '%';
  $('hint').textContent = '先听，再写下你听到的内容（听不清可以空着提交）。';
  $('answer').value = '';
  $('answer').disabled = false;
  $('answer').focus();
  $('reveal').classList.add('hidden');
  $('submit').classList.remove('hidden');
  $('skip').classList.remove('hidden');
  $('play-1').disabled = false;
  $('play-slow').disabled = false;
  $('play-count').textContent = '';
  lastSpeed = 1;
}
function submitAnswer() {
  const trial = session.trials[session.index];
  if (!trial || session.results[session.index]) return;
  const answer = $('answer').value;
  const correct = same(answer, trial.word);
  session.results[session.index] = { word: trial.word, region: trial.region, spoken: trial.spoken, category: trial.category, answer: answer.trim(), correct, flags: [], speed: lastSpeed, at: Date.now() };
  save();
  renderReveal();
}
function renderReveal() {
  const trial = session.trials[session.index];
  const result = session.results[session.index];
  $('answer').disabled = true;
  $('submit').classList.add('hidden');
  $('skip').classList.add('hidden');
  $('play-1').disabled = true;
  $('play-slow').disabled = true;
  $('reveal').classList.remove('hidden');
  $('verdict').textContent = result.correct ? '✓ 听对了' : (result.answer ? '✗ 没听对：你写的是「' + result.answer + '」' : '✗ 空着提交');
  $('verdict').className = 'verdict ' + (result.correct ? 'good' : 'bad');
  $('correct-word').textContent = trial.word;
  $('accent-tag').textContent = DATA.accents[trial.region] + ' · ' + trial.region;
  $('category-tag').textContent = trial.category;
  $('spoken').textContent = trial.spoken;
  document.querySelectorAll('[data-flag]').forEach(box => { box.checked = result.flags.includes(box.dataset.flag); });
  $('next').focus();
}
function saveFlags() {
  const result = session.results[session.index];
  if (!result) return;
  result.flags = [...document.querySelectorAll('[data-flag]')].filter(box => box.checked).map(box => box.dataset.flag);
  save();
}
function nextTrial() {
  session.index += 1;
  save();
  if (session.index >= session.trials.length) renderDone();
  else renderTrial();
}
function renderDone() {
  show('done');
  stopAudio();
  const results = Object.values(session.results);
  const correct = results.filter(r => r.correct).length;
  const flagged = results.filter(r => r.flags && r.flags.length).length;
  $('sum-acc').textContent = results.length ? Math.round(correct / results.length * 100) + '%' : '—';
  $('sum-correct').textContent = correct + ' / ' + results.length;
  $('sum-flag').textContent = flagged;
  const byAccent = {};
  for (const r of results) {
    byAccent[r.region] = byAccent[r.region] || { ok: 0, n: 0 };
    byAccent[r.region].n += 1;
    if (r.correct) byAccent[r.region].ok += 1;
  }
  $('sum-accents').textContent = Object.entries(byAccent).map(([region, s]) => DATA.accents[region] + ' ' + s.ok + '/' + s.n + '（' + Math.round(s.ok / s.n * 100) + '%）').join(' · ');
  const wrong = results.filter(r => !r.correct || (r.flags && r.flags.length));
  $('mistakes').innerHTML = wrong.length
    ? '<h2>需要复核的题</h2><table><thead><tr><th>词</th><th>口音</th><th>你的答案</th><th>标记</th></tr></thead><tbody>' +
      wrong.map(r => '<tr><td>' + esc(r.word) + '</td><td>' + r.region + '</td><td class="no">' + esc(r.answer || '（空）') + '</td><td>' + esc((r.flags || []).join('、')) + '</td></tr>').join('') +
      '</tbody></table>'
    : '<p class="muted">全部听对，且没有标记问题样本。</p>';
}
function esc(text) {
  return String(text).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}
function exportJson() {
  const payload = {
    tool: 'ielts-blind-qa', version: 1, listener: session.listener, scope: session.scope,
    exportedAt: new Date().toISOString(),
    results: Object.values(session.results).map(r => ({ word: r.word, accent: r.region, spoken: r.spoken, category: r.category, answer: r.answer, correct: r.correct, flags: r.flags, speed: r.speed, at: r.at })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'blind-qa-' + String(session.listener).replace(/[^\\w.-]+/g, '_') + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

$('start').addEventListener('click', () => {
  const listener = $('listener').value.trim();
  if (!listener) { $('setup-msg').textContent = '请先填写听者姓名或编号。'; $('listener').focus(); return; }
  const scope = $('scope').value;
  startSession(listener, scope, true);
});
$('resume').addEventListener('click', () => {
  const saved = load();
  if (!saved) return renderSetup();
  session = saved;
  show('trial');
  renderTrial();
});
$('play-1').addEventListener('click', () => play(session.trials[session.index].region, 1));
$('play-slow').addEventListener('click', () => play(session.trials[session.index].region, 0.85));
$('replay-1').addEventListener('click', () => play(session.trials[session.index].region, 1));
$('replay-slow').addEventListener('click', () => play(session.trials[session.index].region, 0.85));
$('submit').addEventListener('click', submitAnswer);
$('skip').addEventListener('click', () => { $('answer').value = ''; submitAnswer(); });
$('next').addEventListener('click', nextTrial);
$('export').addEventListener('click', exportJson);
$('restart').addEventListener('click', () => { session = null; try { localStorage.removeItem(STORE); } catch {} show('setup'); renderSetup(); });
$('answer').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); submitAnswer(); }
});
document.querySelectorAll('[data-flag]').forEach(box => box.addEventListener('change', saveFlags));
show('setup');
renderSetup();
</script>
</body>
</html>
`

main()
