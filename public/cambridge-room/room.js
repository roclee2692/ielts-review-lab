(() => {
  'use strict';
  // Offline recovery/export for drafts left by the previous version.
  // Nothing is read until the user clicks "读取本机旧答题卡"; after that the
  // tool only reads prefixed keys and downloads them. It never writes to,
  // clears, or deletes any stored record, and it makes no network requests.
  const PREFIX = 'cambridge-room:v1:';
  const $ = id => document.getElementById(id);

  let collected = null;

  function parseValue(raw) {
    try { return JSON.parse(raw); } catch { return raw; }
  }

  function collectDrafts() {
    const drafts = {};
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith(PREFIX)) continue;
      const raw = storage.getItem(key);
      if (raw == null) continue;
      drafts[key] = parseValue(raw);
    }
    return drafts;
  }

  function setStatus(text) {
    const el = $('status');
    if (el) el.textContent = text;
  }

  function renderList(drafts) {
    const list = $('draftList');
    if (!list) return;
    list.replaceChildren();
    for (const key of Object.keys(drafts).sort()) {
      const item = document.createElement('li');
      item.textContent = key;
      item.dataset.draftKey = key;
      list.appendChild(item);
    }
  }

  const scanBtn = $('scanBtn');
  const exportBtn = $('exportBtn');

  if (scanBtn) {
    scanBtn.addEventListener('click', () => {
      try {
        collected = collectDrafts();
      } catch {
        collected = null;
        if (exportBtn) exportBtn.disabled = true;
        setStatus('无法读取本机旧答题卡（存储不可用），原记录未改动。');
        return;
      }
      const keys = Object.keys(collected);
      renderList(collected);
      if (exportBtn) exportBtn.disabled = keys.length === 0;
      setStatus(keys.length === 0
        ? '未找到旧答题卡备份记录。'
        : `已找到 ${keys.length} 项旧答题卡记录（仅本机读取，未改动原记录）。`);
    });
  }

  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      if (!collected || Object.keys(collected).length === 0) return;
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          source: 'cambridge-room:v1 legacy drafts (local only)',
          drafts: collected,
        },
        null,
        2,
      );
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'cambridge-legacy-drafts-backup.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`已导出 ${Object.keys(collected).length} 项旧答题卡备份到本机文件，原记录未改动。`);
    });
  }
})();
