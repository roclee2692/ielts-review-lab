(() => {
  'use strict';
  const PREFIX = 'cambridge-room:v1:';
  const RANGES = {
    L: [[1, 10], [11, 20], [21, 30], [31, 40]],
    R: [[1, 13], [14, 26], [27, 40]],
    W: [[1, 1], [2, 2]],
  };
  const PART_LABEL = {
    L: p => 'Section ' + p,
    R: p => 'Passage ' + p,
    W: p => 'Task ' + p,
  };
  const SKILL_PATH = { L: 'listening/section', R: 'reading/passage', W: 'writing/task' };
  const SKILL_NAME = { L: '听力', R: '阅读', W: '写作' };
  const PHASE_ORDER = ['L', 'R', 'W'];
  const DEFAULT_DURATIONS = { L: 32 * 60, R: 60 * 60, W: 60 * 60 };
  const WORD_TARGET = { 1: 150, 2: 250 };
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const clampInt = (v, lo, hi, dflt) => {
    const n = Number.parseInt(v, 10);
    return Number.isInteger(n) && n >= lo && n <= hi ? n : dflt;
  };

  const state = {
    book: clampInt(params.get('book'), 11, 14, 14),
    test: clampInt(params.get('test'), 1, 4, 1),
    skill: ['L', 'R', 'W'].includes(params.get('S')) ? params.get('S') : 'L',
    part: 1,
  };
  state.part = clampInt(params.get('part'), 1, RANGES[state.skill].length, 1);
  // Explicit intent only: app CTA embeds with &open=1 (or #begin); standalone without it stays consent-first.
  const explicitOpen = params.get('open') === '1' || location.hash.includes('begin');

  // ---------- storage (robust: memory mirror when localStorage blocked/quota) ----------
  const mem = new Map();
  let saveFailed = false;
  function readRaw(k) {
    if (mem.has(k)) return mem.get(k);
    try { return localStorage.getItem(k); } catch { return null; }
  }
  function writeRaw(k, v) {
    mem.set(k, v);
    try { localStorage.setItem(k, v); return true; }
    catch { saveFailed = true; updateSaveNote(); return false; }
  }
  function removeRaw(k) {
    mem.delete(k);
    try { localStorage.removeItem(k); } catch { /* ignore */ }
  }
  function hasRaw(k) {
    if (mem.has(k)) return true;
    try { return localStorage.getItem(k) != null; } catch { return false; }
  }
  function readJSON(k, dflt) {
    try { const v = readRaw(k); return v == null ? dflt : JSON.parse(v); }
    catch { return dflt; }
  }
  function writeJSON(k, v) { return writeRaw(k, JSON.stringify(v)); }
  function updateSaveNote() {
    const el = $('saveNote');
    if (el && saveFailed) {
      el.textContent = '注意：本地保存失败（存储不可用或已满），本次内容仅保留在本页内存，请尽快点「下载本地答案」。';
    }
  }

  const keyFor = (skill, part, book = state.book, test = state.test) => `${PREFIX}${book}:${test}:${skill}:${part}`; // legacy per-part / W
  const answersKey = (skill, book = state.book, test = state.test) => `${PREFIX}${book}:${test}:${skill}:answers`; // by question NUMBER
  const timerKey = skill => `${PREFIX}${state.book}:${state.test}:timer:${skill}`; // legacy per-skill
  const fullTimerKey = () => `${PREFIX}${state.book}:${state.test}:fulltimer`;
  const backupKey = () => `${PREFIX}${state.book}:${state.test}:attempt-backup`;
  const sheetBackupKey = () => `${PREFIX}${state.book}:${state.test}:sheet-backup`;
  const summaryKey = () => `${PREFIX}${state.book}:${state.test}:summary`;
  const clone = v => JSON.parse(JSON.stringify(v));
  // Bumped when the exam/attempt context changes (switch, clear, reset, undo);
  // async paste captures it so a late clipboard read cannot land in a new context.
  let contextEpoch = 0;
  // Last actually-viewed skill/part per book/test, independent of any host URL.
  const lastViewKeyFor = (book, test) => `${PREFIX}${book}:${test}:last-view`;
  const lastViewKey = () => lastViewKeyFor(state.book, state.test);
  function loadLastViewFor(book, test) {
    const v = readJSON(lastViewKeyFor(book, test), null);
    if (!v || typeof v !== 'object' || !PHASE_ORDER.includes(v.skill)) return null;
    return { skill: v.skill, part: clampInt(v.part, 1, RANGES[v.skill].length, 1) };
  }
  function saveLastView() { writeJSON(lastViewKey(), { skill: state.skill, part: state.part }); }

  function pageUrl() {
    const base = `https://cambridgeielts.org/cambridge-ielts-${state.book}/test-${state.test}`;
    return `${base}/${SKILL_PATH[state.skill]}-${state.part}`;
  }
  function targetText() {
    return `剑${state.book} Test ${state.test} · ${PART_LABEL[state.skill](state.part)}（cambridgeielts.org）`;
  }
  function syncUrl() {
    try {
      if (/^https?:$/.test(location.protocol)) {
        history.replaceState(null, '', `?book=${state.book}&test=${state.test}&S=${state.skill}&part=${state.part}${explicitOpen ? '&open=1' : ''}`);
      }
    } catch { /* file:// etc: navigation state proceeds in-page without URL rewrite */ }
  }
  // Identifier-only notice to the host page, sent only after render (see renderAll).
  // Never includes answers, drafts, summary or any URL; the host validates strictly.
  const VIEW_MESSAGE_TYPE = 'cambridge-room:view';
  function notifyParentView() {
    try {
      const targetOrigin = location.protocol === 'file:' ? '*' : location.origin;
      window.parent.postMessage(
        { type: VIEW_MESSAGE_TYPE, book: state.book, test: state.test, skill: state.skill, part: state.part },
        targetOrigin,
      );
    } catch { /* standalone / blocked parent: in-page state still proceeds */ }
  }

  // ---------- frame (only loads after an explicit user click) ----------
  let frameOpened = explicitOpen;
  let frameEl = null;
  let mountedFrameUrl = null;
  function mountFrame(force = false) {
    const wrap = $('frameWrap');
    const url = pageUrl();
    // Same page already mounted: keep the existing frame element untouched so
    // audio the user started inside it keeps playing. Explicit reload/reset
    // passes force=true and does remount below.
    if (!force && frameEl && mountedFrameUrl === url && wrap.contains(frameEl)) {
      $('frameTarget').textContent = targetText();
      return;
    }
    wrap.replaceChildren(); // removing the old frame stops its audio
    const f = document.createElement('iframe');
    f.src = url;
    f.title = `剑${state.book} Test ${state.test} ${PART_LABEL[state.skill](state.part)}（第三方原页）`;
    f.loading = 'eager';
    f.referrerPolicy = 'no-referrer';
    // Sandbox applies to this remote subframe only (never the local room frame):
    // scripts/forms and the remote page's own origin work, but no popups and
    // no navigating the top page. Audio starts only when the user presses
    // play inside the original page.
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    wrap.appendChild(f);
    frameEl = f;
    mountedFrameUrl = url;
    $('frameTarget').textContent = targetText();
  }
  function renderFrameArea(forceFrame = false) {
    $('externalLink').href = pageUrl();
    $('externalLink2').href = pageUrl();
    $('targetDesc').textContent = targetText();
    const opened = frameOpened;
    $('framePlaceholder').hidden = opened;
    $('frameBar').hidden = !opened;
    $('frameWrap').hidden = !opened;
    if (opened) mountFrame(forceFrame);
  }
  $('openFrameBtn').addEventListener('click', () => { frameOpened = true; renderFrameArea(); });
  $('reloadFrameBtn').addEventListener('click', () => { if (frameOpened) mountFrame(true); });

  // ---------- full-exam timer ----------
  function defaultFull() {
    return {
      durations: { ...DEFAULT_DURATIONS },
      current: null,
      phases: {
        L: { acc: 0, startedAt: null, done: false },
        R: { acc: 0, startedAt: null, done: false },
        W: { acc: 0, startedAt: null, done: false },
      },
    };
  }
  function sanitizePhase(p) {
    const acc = p && Number.isFinite(p.acc) ? Math.max(0, p.acc) : 0;
    return {
      acc,
      startedAt: p && Number.isFinite(p.startedAt) ? p.startedAt : null,
      done: !!(p && p.done),
    };
  }
  function sanitizeFull(t) {
    const d = defaultFull();
    if (!t || typeof t !== 'object') return d;
    for (const s of PHASE_ORDER) {
      const mins = t.durations && Number(t.durations[s]);
      if (Number.isFinite(mins)) d.durations[s] = Math.min(180 * 60, Math.max(60, Math.round(mins)));
      if (t.phases && t.phases[s]) d.phases[s] = sanitizePhase(t.phases[s]);
    }
    d.current = PHASE_ORDER.includes(t.current) ? t.current : null;
    return d;
  }
  let full = null;
  function loadFull() {
    const raw = readJSON(fullTimerKey(), null);
    if (raw != null) { full = sanitizeFull(raw); return; }
    full = defaultFull();
    // migrate legacy per-skill timers (acc + a still-running start) without deleting them here
    let migratedCurrent = null;
    for (const s of PHASE_ORDER) {
      const t = readJSON(timerKey(s), null);
      if (t && typeof t === 'object') {
        full.phases[s] = sanitizePhase(t);
        if (full.phases[s].startedAt && !migratedCurrent) migratedCurrent = s;
      }
    }
    full.current = migratedCurrent;
  }
  function saveFull() { writeJSON(fullTimerKey(), full); }
  function phaseElapsedMs(skill, now = Date.now()) {
    const ph = full.phases[skill];
    return ph.acc + (ph.startedAt ? Math.max(0, now - ph.startedAt) : 0);
  }
  function phaseRemainingSec(skill, now = Date.now()) {
    // A done phase keeps its actual elapsed in acc but shows/excludes 00:00 remaining.
    if (full.phases[skill].done) return 0;
    return (full.durations[skill] * 1000 - phaseElapsedMs(skill, now)) / 1000;
  }
  function firstOpenPhase() { return PHASE_ORDER.find(s => !full.phases[s].done) || null; }
  function nextPhaseAfter(skill) {
    const i = PHASE_ORDER.indexOf(skill);
    return PHASE_ORDER.slice(i + 1).find(s => !full.phases[s].done) || null;
  }
  function currentPhase() {
    if (full.current && !full.phases[full.current].done) return full.current;
    return firstOpenPhase();
  }
  function sessionActiveOrPaused() {
    // Started (running, paused — even paused at 0 elapsed, where full.current is the
    // only marker — or mid-sequence) but not all done. A fresh/reset timer has current=null.
    return !!currentPhase() && (full.current != null
      || PHASE_ORDER.some(s => full.phases[s].acc > 0 || full.phases[s].startedAt || full.phases[s].done));
  }
  function finishTickJump(before) {
    // Single deadline transition already performed by tickAdvance(); mirror renderTimers' jump.
    const nxt = currentPhase();
    if (nxt) {
      state.skill = nxt; state.part = 1;
      renderAll();
      $('fullNote').textContent = `${SKILL_NAME[before] || before}到点，已进入${SKILL_NAME[nxt]}第一部分，计时继续；请在题页内自行播放音频。`;
      return true;
    }
    renderTimers();
    return true;
  }
  function restoreViewForCurrentExam(allowRestore, deliberateView = false) {
    // Expiration while away catches up first and overrides any stale last view
    // (a view of the expired phase). A still-valid view of the caught-up phase
    // is kept instead of falling back to part 1 / L1: the saved last view when
    // restoring, or the deliberate URL view (e.g. ?S=R&part=2) on a refresh.
    const before = full.current;
    const entrySkill = state.skill;
    const entryPart = state.part;
    if (tickAdvance()) {
      const nxt = currentPhase();
      if (nxt) {
        state.skill = nxt; state.part = 1;
        let keptPart = false;
        if (allowRestore) {
          const lv = loadLastViewFor(state.book, state.test);
          if (lv && lv.skill === nxt) { state.part = lv.part; keptPart = state.part !== 1; }
        } else if (deliberateView && entrySkill === nxt) {
          state.part = entryPart; keptPart = state.part !== 1;
        }
        $('fullNote').textContent = keptPart
          ? `${SKILL_NAME[before] || before}到点，已进入${SKILL_NAME[nxt]} ${PART_LABEL[nxt](state.part)}，计时继续；请在题页内自行播放音频。`
          : `${SKILL_NAME[before] || before}到点，已进入${SKILL_NAME[nxt]}第一部分，计时继续；请在题页内自行播放音频。`;
      }
      return true;
    }
    if (allowRestore && sessionActiveOrPaused()) {
      const lv = loadLastViewFor(state.book, state.test);
      if (lv) { state.skill = lv.skill; state.part = lv.part; return false; }
      const cur = currentPhase();
      if (cur) { state.skill = cur; state.part = 1; }
    }
    return false;
  }
  function tickAdvance(now = Date.now()) {
    let changed = false;
    for (let guard = 0; guard < 4; guard++) {
      const cur = full.current;
      if (!cur) break;
      const ph = full.phases[cur];
      if (!ph.startedAt || ph.done) break;
      const durMs = full.durations[cur] * 1000;
      if (phaseElapsedMs(cur, now) < durMs) break;
      const expiresAt = ph.startedAt + Math.max(0, durMs - ph.acc);
      ph.acc = durMs; ph.startedAt = null; ph.done = true;
      const next = nextPhaseAfter(cur);
      full.current = next;
      if (next) full.phases[next].startedAt = expiresAt; // correct even if the tab slept past the boundary
      changed = true;
    }
    if (changed) saveFull();
    return changed;
  }
  function fmt(sec) {
    const neg = sec < 0;
    sec = Math.max(0, Math.floor(Math.abs(sec)));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const core = h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return neg && sec > 0 ? '-' + core : core;
  }
  function renderTimers() {
    const now = Date.now();
    const phaseBefore = currentPhase();
    if (tickAdvance(now)) {
      const nxt = currentPhase();
      if (nxt) {
        // Natural deadline: jump from wherever the user was browsing to the
        // next subject's FIRST part (frame + answer editor). Answers are
        // stored per skill/question-number, so nothing filled is lost.
        $('fullNote').textContent = `${SKILL_NAME[phaseBefore] || phaseBefore}到点，已进入${SKILL_NAME[nxt]}第一部分，计时继续；请在题页内自行播放音频。`;
        state.skill = nxt; state.part = 1;
        renderAll();
        return;
      }
    }
    const cur = currentPhase();
    const allDone = !cur;
    const running = !!(cur && full.phases[cur].startedAt);
    const started = PHASE_ORDER.some(s => full.phases[s].acc > 0 || full.phases[s].startedAt || full.phases[s].done);

    if (allDone) {
      $('timerSkillLabel').textContent = '全科已结束';
      $('timerDisplay').textContent = '00:00';
      $('timerDisplay').classList.remove('over');
    } else {
      const left = phaseRemainingSec(cur, now);
      const ph = full.phases[cur];
      const suffix = ph.done ? '已结束' : ph.startedAt ? '进行中' : (phaseElapsedMs(cur, now) > 500 ? '已暂停' : '待开始');
      $('timerSkillLabel').textContent = `${SKILL_NAME[cur]}${suffix} · 剩余`;
      $('timerDisplay').textContent = fmt(left);
      $('timerDisplay').classList.toggle('over', left <= 0);
    }
    let totalLeft = 0;
    for (const s of PHASE_ORDER) totalLeft += Math.max(0, phaseRemainingSec(s, now));
    $('totalRemaining').textContent = fmt(totalLeft);

    const toggle = $('timerToggle');
    toggle.textContent = allDone ? '已完成全科' : running ? '暂停' : started ? '继续' : '开始全科计时';
    toggle.disabled = allDone;
    const endBtn = $('endPhaseBtn');
    endBtn.disabled = allDone || !started;
    if (!allDone) {
      const after = nextPhaseAfter(cur);
      endBtn.textContent = started
        ? (after ? `结束${SKILL_NAME[cur]} · 进入${SKILL_NAME[after]}` : `结束${SKILL_NAME[cur]} · 完成`)
        : `结束${SKILL_NAME[cur]}`;
    }

    const minis = $('timerMinis');
    minis.replaceChildren();
    for (const s of PHASE_ORDER) {
      const ph = full.phases[s];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini' + (s === cur && !allDone ? ' cur' : '') + (ph.done ? ' done' : '');
      const stateTxt = ph.done ? '✓' : ph.startedAt ? '▶' : phaseElapsedMs(s, now) > 500 ? '❚❚' : '○';
      b.textContent = `${stateTxt} ${s} ${fmt(phaseRemainingSec(s, now))}`;
      b.title = `切换浏览到${s}（计时阶段不随浏览自动变化）`;
      b.setAttribute('aria-label', `${s} 计时剩余 ${fmt(phaseRemainingSec(s, now))}，点击浏览该科目`);
      b.addEventListener('click', () => {
        state.skill = s;
        state.part = clampInt(state.part, 1, RANGES[s].length, 1); // e.g. L4 -> W must not stay at part 4
        renderAll();
      });
      minis.appendChild(b);
    }
    for (const s of PHASE_ORDER) {
      const inp = $('dur' + s);
      if (inp && document.activeElement !== inp) inp.value = String(Math.round(full.durations[s] / 60));
    }
    $('undoResetBtn').hidden = !hasRaw(backupKey());
    $('undoClearBtn').hidden = !hasRaw(sheetBackupKey());
  }
  $('timerToggle').addEventListener('click', () => {
    // Stale stop click: deadline crossed since last render — let the single tick transition happen, ignore this click.
    const phaseBeforeTick = full.current;
    if (tickAdvance()) { finishTickJump(phaseBeforeTick); return; }
    if (!currentPhase()) return;
    if (!full.current || full.phases[full.current].done) full.current = currentPhase();
    const ph = full.phases[full.current];
    const now = Date.now();
    if (ph.startedAt) { ph.acc += Math.max(0, now - ph.startedAt); ph.startedAt = null; }
    else ph.startedAt = now;
    saveFull(); renderTimers();
  });
  $('endPhaseBtn').addEventListener('click', () => {
    // Stale end click: deadline crossed since last render — single tick transition only, ignore this click.
    const phaseBeforeTick = full.current;
    if (tickAdvance()) { finishTickJump(phaseBeforeTick); return; }
    const cur = full.current && !full.phases[full.current].done ? full.current : firstOpenPhase();
    if (!cur) return;
    const now = Date.now();
    const ph = full.phases[cur];
    const wasRunning = !!ph.startedAt;
    ph.acc = phaseElapsedMs(cur, now); ph.startedAt = null; ph.done = true;
    const next = nextPhaseAfter(cur);
    full.current = next;
    if (next && wasRunning) full.phases[next].startedAt = now;
    saveFull();
    if (next) {
      // Early subject finish: immediately show next subject's FIRST part/editor.
      state.skill = next; state.part = 1;
      renderAll();
      $('fullNote').textContent = `${SKILL_NAME[cur]}已结束，已进入${SKILL_NAME[next]}第一部分${wasRunning ? '，计时继续' : '，点「继续」开始计时'}；请在题页内自行播放音频。`;
    } else {
      renderTimers();
      $('fullNote').textContent = '三节均已结束。全科计时完成。';
    }
  });
  for (const s of PHASE_ORDER) {
    $('dur' + s).addEventListener('change', e => {
      const mins = clampInt(e.target.value, 1, 180, Math.round(full.durations[s] / 60));
      e.target.value = String(mins);
      const ph = full.phases[s];
      if (ph.acc > 0 || ph.startedAt || ph.done) {
        e.target.value = String(Math.round(full.durations[s] / 60));
        $('fullNote').textContent = `${s} 已开始，时长保持 ${Math.round(full.durations[s] / 60)} 分钟不变。`;
        return;
      }
      full.durations[s] = mins * 60;
      saveFull(); renderTimers();
    });
  }
  setInterval(renderTimers, 500);
  document.addEventListener('visibilitychange', renderTimers);

  // ---------- answers: keyed by question NUMBER (1..40), grouped for display ----------
  function loadAnswers(skill, book = state.book, test = state.test) {
    if (hasRaw(answersKey(skill, book, test))) {
      const obj = readJSON(answersKey(skill, book, test), {});
      return obj && typeof obj === 'object' ? obj : {};
    }
    // one-time migration from legacy per-part objects, merged by number
    const merged = {};
    for (let p = 1; p <= RANGES[skill].length; p++) {
      const obj = readJSON(keyFor(skill, p, book, test), {});
      if (obj && typeof obj === 'object') {
        for (const [q, v] of Object.entries(obj)) {
          const n = Number(q);
          if (Number.isInteger(n) && n >= 1 && n <= 40 && v != null) merged[n] = String(v);
        }
      }
    }
    if (Object.keys(merged).length) writeJSON(answersKey(skill, book, test), merged);
    return merged;
  }
  function saveAnswers(skill, obj, book = state.book, test = state.test) { writeJSON(answersKey(skill, book, test), obj); }
  function filledCount(skill) {
    const obj = loadAnswers(skill);
    let n = 0;
    for (let q = 1; q <= 40; q++) if (String(obj[q] ?? '').trim() !== '') n++;
    return n;
  }
  function loadDraft(part) {
    const v = readJSON(keyFor('W', part), '');
    return typeof v === 'string' ? v : '';
  }
  function wordCountOf(text) { return text.trim() === '' ? 0 : text.trim().split(/\s+/).length; }

  let showAll40 = false;
  try { showAll40 = localStorage.getItem(PREFIX + 'ui:showAll40') === '1'; } catch { /* ignore */ }
  let lastFocusedWritingPart = null;
  let lastFocusedWritingStatePart = null;

  function renderPanel() {
    const { skill, part } = state;
    if (skill !== 'W') { lastFocusedWritingPart = null; lastFocusedWritingStatePart = null; }
    const grid = $('answerGrid'), wbox = $('writingBox');
    $('allToggleWrap').hidden = skill === 'W';
    if (skill === 'W') {
      grid.hidden = true; wbox.hidden = false;
      $('panelTitle').textContent = `写作 Task ${part} · 本地草稿`;
      for (const p of [1, 2]) {
        const box = $('essay' + p);
        const draft = loadDraft(p);
        if (document.activeElement !== box) box.value = draft;
        $('wordCount' + p).innerHTML = `词数 <b>${wordCountOf(box === document.activeElement ? box.value : draft)}</b> · Task ${p} 建议 ≥${WORD_TARGET[p]} 词（仅提示，不拦截）`;
        $('writingField' + p).classList.toggle('active-task', p === part);
      }
      $('totals').textContent = `三技能本地进度 — 听力已填 ${filledCount('L')}/40 · 阅读已填 ${filledCount('R')}/40 · 每篇草稿分开保存`;
    } else {
      grid.hidden = false; wbox.hidden = true;
      const saved = loadAnswers(skill);
      const groups = showAll40 ? RANGES[skill].map((r, i) => [i + 1, r]) : [[part, RANGES[skill][part - 1]]];
      $('panelTitle').textContent = showAll40
        ? `${skill === 'L' ? '听力' : '阅读'} · 全部 40 题本地答案`
        : `${skill === 'L' ? '听力' : '阅读'} ${PART_LABEL[skill](part)} · 本地答案 Q${RANGES[skill][part - 1][0]}–${RANGES[skill][part - 1][1]}`;
      grid.replaceChildren();
      if (showAll40) grid.classList.add('grouped'); else grid.classList.remove('grouped');
      for (const [p, [lo, hi]] of groups) {
        if (showAll40) {
          const head = document.createElement('div');
          head.className = 'part-head';
          head.textContent = `${PART_LABEL[skill](p)} · Q${lo}–${hi}`;
          grid.appendChild(head);
        }
        for (let q = lo; q <= hi; q++) {
          const wrap = document.createElement('div'); wrap.className = 'answer-field';
          const lab = document.createElement('label');
          lab.htmlFor = `ans-${skill}-${q}`;
          lab.textContent = `Q${q}`;
          const inp = document.createElement('input');
          inp.id = `ans-${skill}-${q}`;
          inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = false;
          inp.className = 'ans-input';
          inp.dataset.q = String(q);
          inp.placeholder = '（空）';
          inp.value = saved[q] != null ? String(saved[q]) : '';
          inp.addEventListener('input', () => {
            const obj = loadAnswers(skill);
            obj[q] = inp.value;
            saveAnswers(skill, obj);
            renderTotals();
          });
          wrap.append(lab, inp); grid.appendChild(wrap);
        }
      }
      renderTotals();
    }
    const summaryEl = $('summaryBox');
    if (document.activeElement !== summaryEl) {
      const sv = readJSON(summaryKey(), '');
      summaryEl.value = typeof sv === 'string' ? sv : '';
    }
    updateSaveNote();
  }
  function renderTotals() {
    if (state.skill === 'W') return;
    const saved = loadAnswers(state.skill);
    let inPart = 0;
    const targets = showAll40 ? [1, 40] : RANGES[state.skill][state.part - 1];
    for (let q = targets[0]; q <= targets[1]; q++) if (String(saved[q] ?? '').trim() !== '') inPart++;
    $('totals').textContent = showAll40
      ? `全部已填 ${inPart}/40 · 另一技能已填 ${filledCount(state.skill === 'L' ? 'R' : 'L')}/40`
      : `本部分已填 ${inPart}/${targets[1] - targets[0] + 1} · 全技能已填 ${filledCount(state.skill)}/40`;
  }
  for (const p of [1, 2]) {
    $('essay' + p).addEventListener('focusin', () => {
      lastFocusedWritingPart = p;
      lastFocusedWritingStatePart = state.part;
    });
    $('essay' + p).addEventListener('input', e => {
      writeJSON(keyFor('W', p), e.target.value);
      $('wordCount' + p).innerHTML = `词数 <b>${wordCountOf(e.target.value)}</b> · Task ${p} 建议 ≥${WORD_TARGET[p]} 词（仅提示，不拦截）`;
      $('totals').textContent = `三技能本地进度 — 听力已填 ${filledCount('L')}/40 · 阅读已填 ${filledCount('R')}/40 · 每篇草稿分开保存`;
    });
  }
  $('summaryBox').addEventListener('input', e => writeJSON(summaryKey(), e.target.value));
  $('showAll40').checked = showAll40;
  $('showAll40').addEventListener('change', e => {
    showAll40 = !!e.target.checked;
    try { localStorage.setItem(PREFIX + 'ui:showAll40', showAll40 ? '1' : '0'); } catch { /* ignore */ }
    renderPanel();
  });

  // ---------- sheet backup (clear / paste overwrite are reversible) ----------
  function backupSheet(scope) {
    const prev = readJSON(sheetBackupKey(), null);
    // Stamp the originating exam so an undo can never write into a different book/test.
    const scoped = { ...scope, book: state.book, test: state.test };
    writeJSON(sheetBackupKey(), { savedAt: Date.now(), scope: scoped });
    $('undoClearBtn').hidden = false;
    return prev;
  }
  function applySheetBackup(scope) {
    const book = scope.book ?? state.book;
    const test = scope.test ?? state.test;
    if (scope.kind === 'numbers') {
      const obj = loadAnswers(scope.skill, book, test);
      for (const [q, v] of Object.entries(scope.values)) obj[q] = v;
      saveAnswers(scope.skill, obj, book, test);
    } else if (scope.kind === 'writing') {
      writeJSON(keyFor('W', scope.part, book, test), scope.value);
    }
  }
  $('clearBtn').addEventListener('click', () => {
    contextEpoch++;
    if (state.skill === 'W') {
      backupSheet({ kind: 'writing', part: state.part, value: loadDraft(state.part) });
      writeJSON(keyFor('W', state.part), '');
      $('pasteNote').textContent = `已清空 Task ${state.part} 草稿（旧稿已本地备份，可点「撤销清空」恢复）。`;
    } else {
      const targets = showAll40 ? [1, 40] : RANGES[state.skill][state.part - 1];
      const obj = loadAnswers(state.skill);
      const values = {};
      for (let q = targets[0]; q <= targets[1]; q++) { values[q] = obj[q] ?? ''; obj[q] = ''; }
      backupSheet({ kind: 'numbers', skill: state.skill, values });
      saveAnswers(state.skill, obj);
      $('pasteNote').textContent = `已清空 Q${targets[0]}–${targets[1]}（旧答案已本地备份，可点「撤销清空」恢复）。`;
    }
    renderPanel();
  });
  $('undoClearBtn').addEventListener('click', () => {
    const slot = readJSON(sheetBackupKey(), null);
    if (!slot || !slot.scope) return;
    applySheetBackup(slot.scope);
    contextEpoch++;
    removeRaw(sheetBackupKey());
    $('undoClearBtn').hidden = true;
    $('pasteNote').textContent = '已恢复被清空/覆盖的内容。';
    renderPanel();
  });

  // ---------- paste (clipboard API with manual fallback; Ctrl+V spread in answer fields) ----------
  function parsePasteLines(text) {
    // Strip a list prefix only when the separator is followed by whitespace/EOL
    // (or, for . ) :, an immediately following letter): "1. a", "1) a", "1: a",
    // "Q1. a" strip, while raw answers "8:30", "1.25", "1st", "3-6", "1:30 pm" stay intact.
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n')
      .map(line => line.replace(/^\s*(?:Q\s*)?\d{1,2}\s*(?:[.)\]:](?:\s+|$|(?=[A-Za-z]))|-(?:\s+|$))/i, ''));
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }
  function currentWritingPart() {
    const ae = document.activeElement;
    const focusedPart = ae && ae.id === 'essay1' ? 1 : ae && ae.id === 'essay2' ? 2
      : (lastFocusedWritingStatePart === state.part ? lastFocusedWritingPart : null);
    return focusedPart || state.part;
  }
  function applyPasteText(text, startQ) {
    if (state.skill === 'W') {
      // Writing paste is verbatim: keep the raw text (line breaks, numbered
      // lines, trailing blank lines) instead of stripping/normalising it.
      const raw = String(text);
      if (!raw.trim()) { $('pasteNote').textContent = '粘贴内容为空，未改动答案。'; return false; }
      const writingPart = currentWritingPart();
      backupSheet({ kind: 'writing', part: writingPart, value: loadDraft(writingPart) });
      writeJSON(keyFor('W', writingPart), raw);
      const essayBox = $('essay' + writingPart);
      if (essayBox) essayBox.value = raw;
      const lineCount = raw.replace(/\r\n?/g, '\n').split('\n').length;
      $('pasteNote').textContent = `已粘贴到 Task ${writingPart} 草稿（${lineCount} 行，旧稿已备份，可撤销清空恢复）。`;
      renderPanel();
      return true;
    }
    const lines = parsePasteLines(text);
    if (!lines.length) { $('pasteNote').textContent = '粘贴内容为空，未改动答案。'; return false; }
    const [lo, hi] = RANGES[state.skill][state.part - 1];
    const size = hi - lo + 1;
    let start = lo;
    if (Number.isInteger(startQ) && startQ >= 1 && startQ <= 40) start = startQ;
    else if (lines.length === 40) start = 1;
    const obj = loadAnswers(state.skill);
    const values = {};
    let applied = 0;
    for (let i = 0; i < lines.length; i++) {
      const q = start + i;
      if (q < 1 || q > 40) break;
      values[q] = obj[q] ?? '';
      obj[q] = lines[i];
      applied++;
    }
    backupSheet({ kind: 'numbers', skill: state.skill, values });
    saveAnswers(state.skill, obj);
    const note = lines.length === 40 && start === 1
      ? '已按 40 行填入全部 40 题。'
      : lines.length === size
        ? `已按 ${lines.length} 行填入当前部分 Q${lo}–${hi}。`
        : `已从 Q${start} 起填入 ${applied} 行${lines.length > applied ? '（超出 40 题部分已忽略）' : ''}。`;
    $('pasteNote').textContent = note + '旧答案已备份，可撤销。';
    renderPanel();
    return true;
  }
  $('pasteBtn').addEventListener('click', async () => {
    // Capture the target context now; if the user switches exam/part or clears/resets
    // while the clipboard read is pending, the late text is stale and must be ignored.
    const ctx = {
      book: state.book, test: state.test, skill: state.skill, part: state.part,
      epoch: contextEpoch, writingPart: state.skill === 'W' ? currentWritingPart() : null,
    };
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') throw new Error('clipboard unavailable');
      const text = await navigator.clipboard.readText();
      if (ctx.book !== state.book || ctx.test !== state.test || ctx.skill !== state.skill || ctx.part !== state.part
        || ctx.epoch !== contextEpoch || (ctx.writingPart !== null && ctx.writingPart !== currentWritingPart())) {
        $('pasteNote').textContent = '粘贴已过期（期间已切换考试/部分或已清空/重计），已忽略，未改动当前内容。';
        return;
      }
      if (!applyPasteText(text)) return;
    } catch {
      const box = $('pasteBox');
      box.focus(); box.select();
      $('pasteNote').textContent = '浏览器拒绝直接读取剪贴板：已选中粘贴框，请按 Ctrl+V 粘贴文本，再点「应用粘贴」。';
    }
  });
  $('applyPasteBtn').addEventListener('click', () => {
    const text = $('pasteBox').value;
    if (!text.trim()) { $('pasteNote').textContent = '粘贴框为空，请先粘贴文本。'; $('pasteBox').focus(); return; }
    if (applyPasteText(text)) $('pasteBox').value = '';
  });
  document.addEventListener('paste', e => {
    const t = e.target;
    if (!t || t.classList == null) return;
    if (t.id === 'pasteBox' || t.id === 'summaryBox' || t.tagName === 'TEXTAREA') return; // native paste into textareas
    if (t.classList.contains('ans-input')) {
      const text = e.clipboardData && e.clipboardData.getData('text');
      if (text && text.includes('\n')) {
        e.preventDefault();
        applyPasteText(text, Number(t.dataset.q) || undefined);
      }
    }
  });

  // ---------- new-attempt reset with reversible local backup ----------
  function buildSnapshot() {
    tickAdvance();
    const snap = { answers: {}, drafts: {}, summary: '', full: clone(full) };
    for (const s of ['L', 'R']) snap.answers[s] = clone(loadAnswers(s));
    for (const p of [1, 2]) snap.drafts[p] = loadDraft(p);
    const sv = readJSON(summaryKey(), '');
    snap.summary = typeof sv === 'string' ? sv : '';
    return snap;
  }
  function applySnapshot(snap) {
    for (const s of ['L', 'R']) {
      const obj = snap.answers && snap.answers[s] && typeof snap.answers[s] === 'object' ? snap.answers[s] : {};
      saveAnswers(s, obj);
    }
    for (const p of [1, 2]) writeJSON(keyFor('W', p), snap.drafts && typeof snap.drafts[p] === 'string' ? snap.drafts[p] : '');
    writeJSON(summaryKey(), typeof snap.summary === 'string' ? snap.summary : '');
    full = sanitizeFull(snap.full);
    saveFull();
  }
  $('resetBtn').addEventListener('click', () => {
    const current = buildSnapshot();
    const payload = JSON.stringify({
      savedAt: new Date().toISOString(), label: `剑${state.book} Test ${state.test}`,
      book: state.book, test: state.test, snapshot: current,
    });
    // Never erase the current attempt unless a usable persisted backup exists:
    // a memory-only copy (quota/blocked storage) would vanish on reload.
    const prevBackupRaw = readRaw(backupKey());
    let persisted = writeRaw(backupKey(), payload);
    if (persisted) {
      try { persisted = localStorage.getItem(backupKey()) === payload; } catch { persisted = false; }
    }
    if (!persisted) {
      // Discard the unusable new backup, but keep any previous usable backup intact.
      let lsBackup = null;
      try { lsBackup = localStorage.getItem(backupKey()); } catch { /* keep null */ }
      if (lsBackup != null) mem.set(backupKey(), lsBackup);
      else if (prevBackupRaw != null) mem.set(backupKey(), prevBackupRaw);
      else removeRaw(backupKey());
      updateSaveNote();
      renderAll();
      $('fullNote').textContent = '本地存储已满或不可用，备份未能保存：已取消重计，当前答案未被清空。请先点「下载本地答案」保留备份，再清理存储后重试。';
      $('pasteNote').textContent = '重计已取消：没有可用的持久备份，当前答案保持不变。';
      return;
    }
    contextEpoch++;
    removeRaw(sheetBackupKey());
    $('undoClearBtn').hidden = true;
    for (const s of ['L', 'R']) saveAnswers(s, {});
    for (const p of [1, 2]) writeJSON(keyFor('W', p), '');
    writeJSON(summaryKey(), '');
    for (const s of PHASE_ORDER) removeRaw(timerKey(s));
    full = defaultFull();
    saveFull();
    // Blank new attempt: fresh default timer (nothing retained) + first part of 听力.
    // Explicit reset remounts the original page even when the URL is unchanged.
    state.skill = 'L'; state.part = 1;
    renderAll({ forceFrame: true });
    $('fullNote').textContent = '已重计并清空：上次答案、作文、手动小结与计时明细已存入本地备份，可点「撤销重计」恢复。';
    $('pasteNote').textContent = '新尝试已开始：答案板为空，计时未启动（点「开始全科计时」开始）。';
    $('timerToggle').focus();
  });
  $('undoResetBtn').addEventListener('click', () => {
    const backup = readJSON(backupKey(), null);
    if (!backup || !backup.snapshot) return;
    // A backup stamped for another book/test must never be applied to this exam.
    if ((backup.book != null && backup.book !== state.book) || (backup.test != null && backup.test !== state.test)) return;
    const current = buildSnapshot();
    applySnapshot(backup.snapshot);
    contextEpoch++;
    writeJSON(backupKey(), {
      savedAt: new Date().toISOString(), label: backup.label || '',
      book: state.book, test: state.test, snapshot: current,
    });
    const restored = currentPhase();
    if (restored) { state.skill = restored; state.part = 1; }
    renderAll({ forceFrame: true }); // explicit undo/reset also remounts, even at the same URL
    $('fullNote').textContent = '已撤销重计：上次尝试已恢复；清空后的空白尝试同时存为备份，再次点击可返回。';
  });

  // ---------- export (local only, manual click) ----------
  function buildExportText() {
    const now = Date.now();
    tickAdvance(now);
    const lines = [
      `剑${state.book} Test ${state.test} 本地答案（本人填写，网络练习 · 未导入本地，非官方、未评分）`,
      `导出自剑桥在线练习 · ${new Date().toISOString()}`,
    ];
    for (const skill of ['L', 'R']) {
      const obj = loadAnswers(skill);
      lines.push('', skill === 'L' ? '== Listening 本地答案 ==' : '== Reading 本地答案 ==');
      for (let p = 1; p <= RANGES[skill].length; p++) {
        const [lo, hi] = RANGES[skill][p - 1];
        lines.push(`-- ${PART_LABEL[skill](p)} (Q${lo}-${hi}) --`);
        for (let q = lo; q <= hi; q++) lines.push(`Q${q}: ${obj[q] != null ? obj[q] : ''}`);
      }
    }
    lines.push('', '== Writing 本地草稿 ==');
    for (const p of [1, 2]) {
      const d = loadDraft(p);
      lines.push(`-- Task ${p}（${wordCountOf(d)} 词）--`, d);
    }
    lines.push('', '== 手动小结（本地） ==', String(readJSON(summaryKey(), '') || ''));
    lines.push('', '== 本地计时明細（不评分） ==');
    let totalUsed = 0, totalLeft = 0;
    for (const s of PHASE_ORDER) {
      const used = phaseElapsedMs(s, now) / 1000;
      const left = phaseRemainingSec(s, now);
      totalUsed += used; totalLeft += Math.max(0, left);
      const st = full.phases[s].done ? '已结束' : full.phases[s].startedAt ? '进行中' : used > 0.5 ? '已暂停' : '未开始';
      lines.push(`${s}: 时长上限 ${fmt(full.durations[s])} · 已用 ${fmt(used)} · 剩余 ${fmt(left)} · ${st}`);
    }
    lines.push(`合计: 已用 ${fmt(totalUsed)} · 剩余 ${fmt(totalLeft)}`);
    return lines.join('\n');
  }
  // Copy-for-review only: a brief neutral prompt plus each skill's elapsed time
  // from the local timer, followed by the same factual export text. The user
  // pastes it themselves; nothing is uploaded or sent anywhere by this page.
  function buildReviewCopyText() {
    const now = Date.now();
    tickAdvance(now);
    const elapsedLines = PHASE_ORDER.map(
      s => `${SKILL_NAME[s]}（${s}）：已用 ${fmt(phaseElapsedMs(s, now) / 1000)}`,
    );
    return [
      '请帮我复盘以下雅思本地练习记录：请按科目整理答题情况与用时，并给出下一步练习建议。',
      '',
      '各科目本地计时已用：',
      ...elapsedLines,
      '',
      buildExportText(),
    ].join('\n');
  }
  $('downloadBtn').addEventListener('click', () => {
    const blob = new Blob([buildExportText()], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cambridge-${state.book}-test-${state.test}-local-answers.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    $('saveNote').textContent = saveFailed
      ? '已下载本地答案文本（仅含你填写的内容），但页面保存仍不可用，请保留该文件。'
      : '已下载本地答案文本（仅含你填写的内容与手动小结，不上传）。';
  });
  $('copyBtn').addEventListener('click', async () => {
    const txt = buildReviewCopyText();
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('no clipboard');
      await navigator.clipboard.writeText(txt);
      $('saveNote').textContent = '已复制到剪贴板，供你自行粘贴复盘。';
    } catch { $('saveNote').textContent = '复制被浏览器拒绝，请改用「下载本地答案」。'; }
  });

  // ---------- selectors (sanitized: clamped enums only, never free-text URLs) ----------
  function renderPartSeg() {
    const seg = $('partSeg'); seg.replaceChildren();
    for (let p = 1; p <= RANGES[state.skill].length; p++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = PART_LABEL[state.skill](p);
      b.setAttribute('aria-pressed', String(p === state.part));
      b.addEventListener('click', () => { state.part = p; renderAll(); });
      seg.appendChild(b);
    }
  }
  function applySkillSeg() {
    document.querySelectorAll('[data-skill]').forEach(b =>
      b.setAttribute('aria-pressed', String(b.dataset.skill === state.skill)));
  }
  function renderAll(options = {}) {
    state.book = clampInt(state.book, 11, 14, 14);
    state.test = clampInt(state.test, 1, 4, 1);
    if (!['L', 'R', 'W'].includes(state.skill)) state.skill = 'L';
    state.part = clampInt(state.part, 1, RANGES[state.skill].length, 1);
    saveLastView(); // persist the clamped, actually-rendered view for this book/test
    $('bookSel').value = String(state.book);
    $('testSel').value = String(state.test);
    applySkillSeg(); renderPartSeg();
    syncUrl(); renderFrameArea(!!options.forceFrame); renderPanel(); renderTimers();
    // Only after the view above is rendered, tell the host the identifiers so
    // it can sync the outer URL without recreating this frame.
    notifyParentView();
  }
  $('bookSel').addEventListener('change', e => {
    contextEpoch++;
    state.book = clampInt(e.target.value, 11, 14, 14);
    loadFull();
    restoreViewForCurrentExam(true); // the newly selected exam's own last view (after expiry catch-up)
    renderAll();
  });
  $('testSel').addEventListener('change', e => {
    contextEpoch++;
    state.test = clampInt(e.target.value, 1, 4, 1);
    loadFull();
    restoreViewForCurrentExam(true);
    renderAll();
  });
  document.querySelectorAll('[data-skill]').forEach(b =>
    b.addEventListener('click', () => {
      state.skill = b.dataset.skill;
      state.part = clampInt(state.part, 1, RANGES[state.skill].length, 1);
      renderAll();
    }));

  // ---------- fold + theme + fullbar toggle ----------
  const foldKey = PREFIX + 'ui:folded';
  function applyFold(folded) {
    $('layout').classList.toggle('folded', folded);
    $('foldBtn').textContent = folded ? '展开' : '收起';
    $('foldBtn').setAttribute('aria-expanded', String(!folded));
  }
  $('foldBtn').addEventListener('click', () => {
    const folded = !$('layout').classList.contains('folded');
    applyFold(folded);
    writeRaw(foldKey, folded ? '1' : '0');
  });
  applyFold(readRaw(foldKey) === '1');

  const themeKey = PREFIX + 'ui:theme';
  function paintThemeBtn() {
    $('themeBtn').textContent = document.documentElement.dataset.theme === 'dark' ? '☀️' : '🌙';
  }
  (() => {
    let t = readRaw(themeKey);
    if (!t && matchMedia('(prefers-color-scheme: dark)').matches) t = 'dark';
    if (t) document.documentElement.dataset.theme = t;
    paintThemeBtn();
  })();
  $('themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    writeRaw(themeKey, next);
    paintThemeBtn();
  });

  const fullbarKey = PREFIX + 'ui:fullbar';
  function applyFullBar(open) {
    $('fullTimerBar').hidden = !open;
    $('fullTimerToggle').setAttribute('aria-expanded', String(open));
  }
  $('fullTimerToggle').addEventListener('click', () => {
    const open = $('fullTimerBar').hidden;
    applyFullBar(open);
    writeRaw(fullbarKey, open ? '1' : '0');
  });
  applyFullBar(readRaw(fullbarKey) === '1'); // collapsed by default; start + remaining stay in the top bar

  loadFull();
  // The host's default entry (?book=..&test=..&S=L&part=1&open=1, or the bare room URL)
  // is a re-open, not a forced reset to L1: restore this exam's last actual view for an
  // active/paused session. Any other explicit skill/part is a deliberate direct link and
  // wins. Expiry while away is caught up inside restoreViewForCurrentExam().
  const deliberateUrlView = !(state.skill === 'L' && state.part === 1);
  restoreViewForCurrentExam(!deliberateUrlView, deliberateUrlView);
  renderAll();
})();
