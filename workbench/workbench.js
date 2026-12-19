/* ==========================================================================
   liangmo的工作台 · 打卡任务
   - 门禁：口令经 PBKDF2 派生密钥；任务/打卡/记录使用 AES-GCM 加密
   - 同步：密文数据文件存放在 GitHub 仓库独立分支 workbench-data（部署不会覆盖），
           换设备输入同一口令即可拉取；GitHub 令牌也随口令一起加密，不单独存明文
   - 功能：任务设置（名称 / 开启时间 / 结束时间）、月历、当天打卡、一句话记录、统计
   ========================================================================== */
(function () {
  'use strict';

  const STORAGE_KEY = 'lm_workbench_cloud_v2';
  const PENDING_KEY = 'lm_workbench_cloud_pending_v1';
  const CHECK_TEXT = 'liangmo-workbench-check-v2';
  const PBKDF2_ITER = 310000;
  const IDLE_LOCK_MS = 20 * 60 * 1000;
  const NOTE_MAX = 80;
  const PALETTE = ['#f2b36d', '#e8a3a6', '#a9d6b0', '#8fbfe0', '#c9a7eb', '#f0c674', '#7fc9c2', '#e58f7a'];
  const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const GH = {
    owner: 'moliangxx',
    repo: 'moliangxx.github.io',
    branch: 'workbench-data',
    path: 'vault.json',
    api: 'https://api.github.com/repos/moliangxx/moliangxx.github.io',
    raw: 'https://raw.githubusercontent.com/moliangxx/moliangxx.github.io/workbench-data/vault.json',
  };

  const te = new TextEncoder();
  const td = new TextDecoder();

  const state = {
    key: null,
    meta: null,
    token: null,
    remoteSha: null,
    vault: null,
    dirty: false,
    gateMode: 'setup',
    selectedDate: null,
    viewYear: 0,
    viewMonth: 0,
    todayDraft: '',
    editTaskId: null,
    modalColor: PALETTE[0],
    confirmResolve: null,
    idleTimer: null,
  };

  let writeQueue = Promise.resolve();
  let retryTimer = null;
  let retryCount = 0;
  const els = {};

  /* ---------- 小工具 ---------- */
  const pad2 = function (n) {
    return String(n).padStart(2, '0');
  };

  function dateKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDateKey(key) {
    const parts = key.split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function todayKey() {
    return dateKey(new Date());
  }

  function dayRange(key) {
    const d = parseDateKey(key);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime() - 1;
    return { start: start, end: end };
  }

  function weekdayShort(d) {
    return '周' + '日一二三四五六'[d.getDay()];
  }

  function weekdayLong(d) {
    return '星期' + '日一二三四五六'[d.getDay()];
  }

  function fmtMD(d) {
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function fmtDateTime(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '--';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fmtShortRange(task) {
    const s = new Date(task.startAt);
    const e = new Date(task.endAt);
    const fmt = function (d) {
      return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    };
    return fmt(s) + ' – ' + fmt(e);
  }

  function fmtInput(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function fmtTime(value) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function genId() {
    return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function hasCrypto() {
    return !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues);
  }

  /* ---------- 编解码 / 加密 ---------- */
  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function b64ToBuf(str) {
    const bin = atob(str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function deriveKey(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptText(key, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, te.encode(text));
    return { iv: bufToB64(iv), data: bufToB64(ct) };
  }

  async function decryptText(key, blob) {
    const iv = b64ToBuf(blob.iv);
    const data = b64ToBuf(blob.data);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, data);
    return td.decode(pt);
  }

  /* ---------- 数据模型 / 云端加密仓库 ---------- */
  function emptyVault() {
    return { version: 1, tasks: [], checkins: {}, notes: {} };
  }

  function blobOk(b) {
    return !!b && typeof b === 'object' && typeof b.iv === 'string' && typeof b.data === 'string';
  }

  function isMetaV2(o) {
    return (
      !!o &&
      typeof o === 'object' &&
      o.app === 'liangmo-workbench' &&
      o.v === 2 &&
      typeof o.salt === 'string' &&
      !!o.salt &&
      typeof o.iter === 'number' &&
      isFinite(o.iter) &&
      blobOk(o.check) &&
      blobOk(o.payload) &&
      typeof o.updatedAt === 'string'
    );
  }

  function readLocalMetaInfo() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      return { invalid: true, meta: null };
    }
    if (!raw) return { empty: true, meta: null };
    try {
      const obj = JSON.parse(raw);
      if (!isMetaV2(obj)) return { invalid: true, meta: null };
      return { meta: obj };
    } catch (e) {
      return { invalid: true, meta: null };
    }
  }

  function saveLocalMeta(meta) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(meta));
      return true;
    } catch (e) {
      return false;
    }
  }

  function getPending() {
    try {
      return localStorage.getItem(PENDING_KEY) === '1';
    } catch (e) {
      return false;
    }
  }

  function setPending(on) {
    try {
      if (on) localStorage.setItem(PENDING_KEY, '1');
      else localStorage.removeItem(PENDING_KEY);
    } catch (e) {}
  }

  function passProblem(pass) {
    if (typeof pass !== 'string' || pass.length < 8) return '访问口令至少需要 8 位。';
    if (!/[A-Za-z]/.test(pass) || !/\d/.test(pass)) return '访问口令需同时包含字母和数字。';
    return '';
  }

  function errText(err) {
    const m = err && err.message ? String(err.message) : '';
    if (!m || m === 'NETWORK' || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)) {
      return '无法连接 GitHub，请检查网络后重试。';
    }
    return m;
  }

  /* ---------- GitHub 仓库读写：密文放在独立数据分支，避免被博客部署覆盖 ---------- */
  async function ghFetch(method, path, token, body) {
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) headers.Authorization = 'Bearer ' + token;
    const opts = { method: method, headers: headers, cache: 'no-store' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(GH.api + path, opts);
    } catch (e) {
      throw new Error('NETWORK');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {}
    return { ok: res.ok, status: res.status, data: data };
  }

  function ghErrorText(r, fallback) {
    const msg = r && r.data && r.data.message ? String(r.data.message) : '';
    if (r && r.status === 401) return 'GitHub 令牌无效或已过期，请重新创建。';
    if (r && r.status === 403 && /rate limit/i.test(msg)) return 'GitHub 接口访问受限，请稍后再试。';
    if (r && r.status === 403) return '令牌权限不足：需要仓库 moliangxx.github.io 的 Contents 读写权限。';
    if (r && r.status === 404) return '找不到 GitHub 仓库，或令牌没有该仓库的访问权限。';
    if (fallback) return fallback;
    return 'GitHub 接口错误（' + (r ? r.status : '?') + '）' + (msg ? '：' + msg : '');
  }

  async function ensureDataBranch(token) {
    const ref = await ghFetch('GET', '/git/ref/heads/' + GH.branch, token);
    if (ref.ok) return;
    if (ref.status !== 404 && ref.status !== 409) throw new Error(ghErrorText(ref));
    const repo = await ghFetch('GET', '', token);
    if (!repo.ok) throw new Error(ghErrorText(repo));
    const defBranch = (repo.data && repo.data.default_branch) || 'main';
    const base = await ghFetch('GET', '/git/ref/heads/' + defBranch, token);
    if (!base.ok) throw new Error(ghErrorText(base, '无法读取仓库默认分支。'));
    const sha = base.data && base.data.object && base.data.object.sha;
    if (!sha) throw new Error('无法读取仓库默认分支。');
    const created = await ghFetch('POST', '/git/refs', token, {
      ref: 'refs/heads/' + GH.branch,
      sha: sha,
    });
    if (created.ok || created.status === 422) return;
    throw new Error(ghErrorText(created, '创建云端数据分支失败。'));
  }

  function decodeMetaFromApi(j) {
    let meta;
    try {
      const text = td.decode(b64ToBuf(String(j.content || '').replace(/\s+/g, '')));
      meta = JSON.parse(text);
    } catch (e) {
      throw new Error('云端数据结构异常。');
    }
    if (!isMetaV2(meta)) throw new Error('云端数据结构异常。');
    return meta;
  }

  async function fetchRemoteMeta(token) {
    let apiErr = null;
    try {
      const r = await ghFetch('GET', '/contents/' + GH.path + '?ref=' + GH.branch + '&t=' + Date.now(), token);
      if (r.ok && r.data && typeof r.data.content === 'string') {
        return { meta: decodeMetaFromApi(r.data), sha: r.data.sha || null };
      }
      if (r.status === 404) return null;
      apiErr = new Error(token ? ghErrorText(r) : 'GitHub API 暂时不可用（' + r.status + '）');
      if (token && r.status !== 403 && r.status !== 429 && r.status !== 500 && r.status !== 502 && r.status !== 503) {
        throw apiErr;
      }
    } catch (e) {
      if (e && (e.message === '云端数据结构异常。' || /令牌/.test(e.message))) throw e;
      if (!apiErr) apiErr = e;
    }
    // API 不可用时回退到 raw 只读通道
    try {
      const res = await fetch(GH.raw + '?t=' + Date.now(), { cache: 'no-store' });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const obj = JSON.parse(await res.text());
      if (!isMetaV2(obj)) throw new Error('云端数据结构异常。');
      return { meta: obj, sha: null };
    } catch (e) {
      if (e && e.message === '云端数据结构异常。') throw e;
      if (apiErr && /令牌/.test(apiErr.message)) throw apiErr;
      throw new Error('无法读取云端数据，请检查网络后重试。');
    }
  }

  async function putRemoteMeta(token, meta, sha) {
    const content = bufToB64(te.encode(JSON.stringify(meta)));
    let currentSha = sha || null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const body = {
        message: 'workbench: sync vault',
        content: content,
        branch: GH.branch,
      };
      if (currentSha) body.sha = currentSha;
      const r = await ghFetch('PUT', '/contents/' + GH.path, token, body);
      if (r.ok && r.data && r.data.content) {
        return { sha: r.data.content.sha || null };
      }
      if (attempt === 0 && (r.status === 409 || r.status === 422)) {
        const latest = await fetchRemoteMeta(token);
        currentSha = latest && latest.sha ? latest.sha : null;
        if (currentSha) continue;
      }
      throw new Error(ghErrorText(r, '云端保存失败。'));
    }
    throw new Error('云端保存失败：数据版本冲突，请重试。');
  }

  async function makeMeta(key, saltB64, iter, checkBlob, token, vault) {
    const payload = await encryptText(key, JSON.stringify({ token: token, vault: vault }));
    return {
      app: 'liangmo-workbench',
      v: 2,
      iter: iter,
      salt: saltB64,
      check: checkBlob,
      payload: payload,
      updatedAt: new Date().toISOString(),
    };
  }

  async function decryptPayload(key, meta) {
    let payload;
    try {
      payload = JSON.parse(await decryptText(key, meta.payload));
    } catch (e) {
      throw new Error('云端数据解密失败。');
    }
    if (!payload || typeof payload !== 'object' || typeof payload.token !== 'string' || !payload.token) {
      throw new Error('云端凭据缺失，无法同步。');
    }
    return payload;
  }

  function normalizeVault(raw) {
    const out = emptyVault();
    if (!raw || typeof raw !== 'object') return out;

    const seen = new Set();
    const list = Array.isArray(raw.tasks) ? raw.tasks : [];
    for (const t of list) {
      if (!t || typeof t !== 'object') continue;
      const name = typeof t.name === 'string' ? t.name.trim().slice(0, 30) : '';
      if (!name) continue;
      const s = new Date(t.startAt).getTime();
      const e = new Date(t.endAt).getTime();
      if (!isFinite(s) || !isFinite(e) || e <= s) continue;
      let id = typeof t.id === 'string' && t.id ? t.id : genId();
      while (seen.has(id)) id = genId();
      seen.add(id);
      const color = typeof t.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : PALETTE[out.tasks.length % PALETTE.length];
      out.tasks.push({
        id: id,
        name: name,
        color: color,
        startAt: typeof t.startAt === 'string' ? t.startAt : new Date(s).toISOString(),
        endAt: typeof t.endAt === 'string' ? t.endAt : new Date(e).toISOString(),
        createdAt: typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString(),
      });
    }

    if (raw.checkins && typeof raw.checkins === 'object') {
      for (const key of Object.keys(raw.checkins)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
        const arr = raw.checkins[key];
        if (!Array.isArray(arr)) continue;
        const ids = [];
        for (const id of arr) {
          if (seen.has(id) && ids.indexOf(id) === -1) ids.push(id);
        }
        if (ids.length) out.checkins[key] = ids;
      }
    }

    if (raw.notes && typeof raw.notes === 'object') {
      for (const key of Object.keys(raw.notes)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
        const rec = raw.notes[key];
        if (!rec || typeof rec !== 'object') continue;
        const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, NOTE_MAX) : '';
        if (!text) continue;
        const at = typeof rec.at === 'string' && !isNaN(new Date(rec.at).getTime()) ? rec.at : new Date().toISOString();
        out.notes[key] = { text: text, at: at };
      }
    }

    return out;
  }

  function setSyncState(mode) {
    if (!els.syncLine || !els.syncText) return;
    els.syncLine.classList.toggle('is-pending', mode === 'pending' || mode === 'syncing');
    els.syncLine.classList.toggle('is-error', mode === 'error');
    els.syncText.textContent =
      mode === 'syncing' ? '正在同步到 GitHub…' : mode === 'pending' ? '待同步，将自动重试' : '已同步到 GitHub';
  }

  function scheduleSyncRetry() {
    clearTimeout(retryTimer);
    if (retryCount >= 6) return;
    retryTimer = setTimeout(function () {
      if (!state.key || !state.token || !state.dirty) return;
      retryCount++;
      persistVault(true);
    }, 6000);
  }

  function persistVault(quiet) {
    const key = state.key;
    const meta = state.meta;
    const token = state.token;
    if (!key || !meta || !token) return Promise.resolve(false);
    const snapshot = JSON.parse(JSON.stringify(state.vault));
    const saltB64 = meta.salt;
    const iter = meta.iter;
    const check = meta.check;
    const run = writeQueue
      .catch(function () {})
      .then(async function () {
        setSyncState('syncing');
        const payload = await encryptText(key, JSON.stringify({ token: token, vault: snapshot }));
        const nextMeta = {
          app: 'liangmo-workbench',
          v: 2,
          iter: iter,
          salt: saltB64,
          check: check,
          payload: payload,
          updatedAt: new Date().toISOString(),
        };
        state.meta = nextMeta;
        if (!saveLocalMeta(nextMeta) && !quiet) {
          showToast('本机缓存写入失败，请检查浏览器存储设置', 'error');
        }
        try {
          const res = await putRemoteMeta(token, nextMeta, state.remoteSha);
          if (res.sha) state.remoteSha = res.sha;
          setPending(false);
          state.dirty = false;
          retryCount = 0;
          setSyncState('synced');
          return true;
        } catch (err) {
          console.error('云端保存失败', err);
          state.dirty = true;
          setPending(true);
          setSyncState('pending');
          if (!quiet) showToast('云端同步失败：' + errText(err) + '（已暂存在本机，稍后自动重试）', 'error');
          scheduleSyncRetry();
          return false;
        }
      })
      .catch(function (err) {
        console.error('保存失败', err);
        setSyncState('pending');
        if (!quiet) showToast('保存失败，请稍后重试', 'error');
        return false;
      });
    writeQueue = run;
    return run;
  }

  /* ---------- 任务辅助 ---------- */
  function findTask(id) {
    if (!state.vault) return null;
    for (const t of state.vault.tasks) {
      if (t.id === id) return t;
    }
    return null;
  }

  function taskStart(t) {
    return new Date(t.startAt).getTime();
  }

  function taskEnd(t) {
    return new Date(t.endAt).getTime();
  }

  function taskCoversDate(t, key) {
    const range = dayRange(key);
    return taskStart(t) <= range.end && taskEnd(t) >= range.start;
  }

  function taskPhaseNow(t) {
    const now = Date.now();
    if (now < taskStart(t)) return 'upcoming';
    if (now > taskEnd(t)) return 'ended';
    return 'active';
  }

  function canCheckinNow(t) {
    const now = Date.now();
    return now >= taskStart(t) && now <= taskEnd(t);
  }

  function checkedIdsOn(key) {
    const arr = state.vault.checkins[key];
    return Array.isArray(arr) ? arr : [];
  }

  function isCheckedOn(key, id) {
    return checkedIdsOn(key).indexOf(id) !== -1;
  }

  /* ---------- 弹窗 / 提示 ---------- */
  function openModal(el) {
    el.hidden = false;
  }

  function closeModal(el) {
    el.hidden = true;
  }

  function closeAllModals() {
    if (state.confirmResolve) {
      const resolve = state.confirmResolve;
      state.confirmResolve = null;
      resolve(false);
    }
    if (els.taskModal) els.taskModal.hidden = true;
    if (els.passModal) els.passModal.hidden = true;
    if (els.confirmModal) els.confirmModal.hidden = true;
  }

  function askConfirm(opts) {
    return new Promise(function (resolve) {
      state.confirmResolve = resolve;
      els.confirmTitle.textContent = opts.title || '确认操作';
      els.confirmMsg.textContent = opts.message || '';
      els.confirmOk.textContent = opts.confirmText || '确认';
      openModal(els.confirmModal);
      setTimeout(function () {
        try {
          els.confirmCancel.focus();
        } catch (e) {}
      }, 60);
    });
  }

  function resolveConfirm(result) {
    const resolve = state.confirmResolve;
    state.confirmResolve = null;
    els.confirmModal.hidden = true;
    if (resolve) resolve(result);
  }

  function showToast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' is-' + type : '');
    el.textContent = message;
    els.toastWrap.appendChild(el);
    setTimeout(function () {
      el.classList.add('is-leaving');
      setTimeout(function () {
        el.remove();
      }, 260);
    }, 2400);
  }

  /* ---------- 门禁 ---------- */
  function setSeason() {
    let season = 'winter';
    try {
      const saved = localStorage.getItem('winter-season');
      if (SEASONS.indexOf(saved) !== -1) season = saved;
    } catch (e) {}
    document.documentElement.dataset.season = season;
  }

  function configureGate() {
    const setup = state.gateMode === 'setup';
    const checking = state.gateMode === 'checking';
    els.gateConfirmField.hidden = !setup;
    els.gateTokenField.hidden = !setup;
    els.gatePassLabel.textContent = setup ? '设置访问口令' : '访问口令';
    els.gatePass.placeholder = checking ? '正在连接云端…' : setup ? '至少 8 位，需含字母和数字' : '输入访问口令';
    els.gatePass.autocomplete = setup ? 'new-password' : 'current-password';
    els.gatePass.disabled = checking;
    els.gatePass2.required = setup;
    els.gateToken.required = setup;
    els.gateToken.disabled = checking;
    els.gateDesc.textContent = setup
      ? '第一次使用：设置访问口令并绑定你的 GitHub 仓库。之后在任何设备输入口令，都能看到同一份数据。'
      : '私人工作台，仅自己可见。请输入访问口令。';
    els.gateSubmit.textContent = checking ? '正在连接…' : setup ? '创建并进入' : '进入工作台';
    els.gateSubmit.disabled = checking;
    els.gateHint.textContent = setup
      ? '口令至少 8 位且包含字母和数字，用于加密数据，忘记无法找回。'
      : '数据加密后同步在 GitHub 仓库；连续 20 分钟无操作会自动锁定。';
  }

  function setGateError(msg, shake) {
    els.gateError.textContent = msg || '';
    if (shake) {
      els.gateCard.classList.remove('shake');
      void els.gateCard.offsetWidth;
      els.gateCard.classList.add('shake');
    }
  }

  function setGateBusy(busy) {
    els.gateSubmit.disabled = busy;
    els.gatePass.disabled = busy;
    els.gatePass2.disabled = busy;
    els.gateToken.disabled = busy;
    if (busy) {
      els.gateSubmit.textContent = state.gateMode === 'setup' ? '正在创建…' : '正在解锁…';
    } else {
      els.gateSubmit.textContent = state.gateMode === 'setup' ? '创建并进入' : '进入工作台';
    }
  }

  async function openGate(message) {
    if (els.app) els.app.hidden = true;
    els.gate.hidden = false;
    els.gateCard.classList.remove('shake');
    const info = readLocalMetaInfo();
    const hadLocal = !!info.meta;
    state.gateMode = hadLocal ? 'unlock' : 'checking';
    configureGate();
    els.gatePass.value = '';
    els.gatePass2.value = '';
    els.gateToken.value = '';
    els.gatePass.type = 'password';
    els.gatePass2.type = 'password';
    els.gateToken.type = 'password';
    els.gateEye.textContent = '显示';
    els.gateEye.setAttribute('aria-label', '显示口令');
    els.gateTokenEye.textContent = '显示';
    els.gateTokenEye.setAttribute('aria-label', '显示令牌');
    els.gateError.textContent = message || (info.invalid ? '本机缓存无法读取，将尝试从云端恢复。' : '');
    setTimeout(function () {
      try {
        els.gatePass.focus();
      } catch (e) {}
    }, 80);
    if (!hadLocal) {
      let remote = null;
      let checkFailed = false;
      try {
        remote = await fetchRemoteMeta(null);
      } catch (e) {
        checkFailed = true;
      }
      if (els.gate.hidden) return;
      state.gateMode = checkFailed ? 'unlock' : remote ? 'unlock' : 'setup';
      configureGate();
    }
  }

  async function onGateSubmit(e) {
    e.preventDefault();
    if (!hasCrypto()) {
      setGateError('当前环境不支持加密，请使用 HTTPS 访问。', true);
      return;
    }
    if (state.gateMode === 'checking') return;
    const pass = els.gatePass.value;
    const setup = state.gateMode === 'setup';

    if (setup) {
      const p = passProblem(pass);
      if (p) {
        setGateError(p, true);
        return;
      }
      if (pass !== els.gatePass2.value) {
        setGateError('两次输入的口令不一致。', true);
        return;
      }
      const token = (els.gateToken.value || '').trim();
      if (token.length < 20 || /\s/.test(token)) {
        setGateError('请填写有效的 GitHub 访问令牌（Fine-grained token）。', true);
        els.gateToken.focus();
        return;
      }
      setGateBusy(true);
      try {
        await ensureDataBranch(token);
        let exists = null;
        try {
          exists = await fetchRemoteMeta(token);
        } catch (e) {
          exists = null;
        }
        if (exists) {
          state.gateMode = 'unlock';
          configureGate();
          setGateError('云端已存在工作台数据，请直接输入访问口令解锁。', true);
          return;
        }
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const saltB64 = bufToB64(salt);
        const key = await deriveKey(pass, salt, PBKDF2_ITER);
        const check = await encryptText(key, CHECK_TEXT);
        const vault = emptyVault();
        const meta = await makeMeta(key, saltB64, PBKDF2_ITER, check, token, vault);
        const res = await putRemoteMeta(token, meta, null);
        saveLocalMeta(meta);
        setPending(false);
        state.key = key;
        state.meta = meta;
        state.token = token;
        state.remoteSha = res.sha || null;
        state.vault = vault;
        state.dirty = false;
        enterWorkbench();
        showToast('云端工作台已创建', 'success');
      } catch (err) {
        console.error(err);
        setGateError(errText(err), true);
      } finally {
        setGateBusy(false);
      }
      return;
    }

    // 解锁：云端拉取 → 口令解密 → 用令牌取最新版本
    if (!pass) {
      setGateError('请输入访问口令。', true);
      return;
    }
    setGateBusy(true);
    try {
      const res = await loadUnlocked(pass);
      if (res.empty) {
        state.gateMode = 'setup';
        configureGate();
        setGateError('云端还没有数据，请先完成首次设置。');
        return;
      }
      state.key = res.key;
      state.meta = res.meta;
      state.token = res.payload.token;
      state.vault = normalizeVault(res.payload.vault);
      state.remoteSha = res.sha || null;
      state.dirty = !!res.shouldPush;
      saveLocalMeta(res.meta);
      if (!res.shouldPush) setPending(false);
      enterWorkbench();
      if (res.shouldPush) persistVault(true);
    } catch (err) {
      console.error(err);
      if (err && err.message === 'WRONG_PASS') {
        setGateError('口令不正确（若刚在其他设备改过口令，请用新口令）。', true);
        els.gatePass.select();
      } else if (err && err.message === 'PASS_CHANGED') {
        setGateError('这个口令已失效：云端口令已更新，请使用新口令。', true);
      } else {
        setGateError(errText(err), true);
      }
    } finally {
      setGateBusy(false);
    }
  }

  async function loadUnlocked(pass) {
    const localInfo = readLocalMetaInfo();
    const pending = getPending();
    let source = null;
    let usedLocal = false;
    let shouldPush = false;

    if (pending && localInfo.meta) {
      source = { meta: localInfo.meta, sha: null };
      usedLocal = true;
      shouldPush = true;
    } else {
      let netErr = null;
      let remote = null;
      try {
        remote = await fetchRemoteMeta(null);
      } catch (e) {
        netErr = e;
      }
      if (remote) {
        source = remote;
      } else if (netErr) {
        if (localInfo.meta) {
          source = { meta: localInfo.meta, sha: null };
          usedLocal = true;
          shouldPush = true;
        } else {
          throw netErr;
        }
      } else if (localInfo.meta) {
        source = { meta: localInfo.meta, sha: null };
        usedLocal = true;
        shouldPush = true;
      } else {
        return { empty: true };
      }
    }

    let meta = source.meta;
    let sha = source.sha || null;
    let key = await deriveKey(pass, b64ToBuf(meta.salt), meta.iter || PBKDF2_ITER);
    let ok = false;
    try {
      ok = (await decryptText(key, meta.check)) === CHECK_TEXT;
    } catch (e) {
      ok = false;
    }
    if (!ok) throw new Error('WRONG_PASS');
    let payload = await decryptPayload(key, meta);

    if (!usedLocal) {
      try {
        const latest = await fetchRemoteMeta(payload.token);
        if (latest && latest.meta) {
          if (latest.meta.updatedAt !== meta.updatedAt) {
            const latestKey = await deriveKey(pass, b64ToBuf(latest.meta.salt), latest.meta.iter || PBKDF2_ITER);
            let latestOk = false;
            try {
              latestOk = (await decryptText(latestKey, latest.meta.check)) === CHECK_TEXT;
            } catch (e) {
              latestOk = false;
            }
            if (!latestOk) throw new Error('PASS_CHANGED');
            const latestPayload = await decryptPayload(latestKey, latest.meta);
            meta = latest.meta;
            key = latestKey;
            payload = latestPayload;
            sha = latest.sha || sha;
          } else if (latest.sha) {
            sha = latest.sha;
          }
        }
      } catch (e) {
        if (e && (e.message === 'PASS_CHANGED' || e.message === '云端数据结构异常。' || e.message === '云端凭据缺失，无法同步。')) {
          throw e;
        }
      }
    }

    return { meta: meta, key: key, payload: payload, sha: sha, shouldPush: shouldPush, usedLocal: usedLocal };
  }

  function enterWorkbench() {
    const today = todayKey();
    const d = parseDateKey(today);
    state.selectedDate = today;
    state.viewYear = d.getFullYear();
    state.viewMonth = d.getMonth();
    state.todayDraft = state.vault.notes[today] ? state.vault.notes[today].text : '';
    state.editTaskId = null;
    els.gate.hidden = true;
    els.app.hidden = false;
    closeSidebar();
    closeAllModals();
    renderAll();
    setSyncState(state.dirty ? 'pending' : 'synced');
    resetIdleTimer();
  }

  function lockWorkbench(message) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
    clearTimeout(retryTimer);
    retryTimer = null;
    state.key = null;
    state.meta = null;
    state.token = null;
    state.remoteSha = null;
    state.vault = null;
    state.dirty = false;
    state.todayDraft = '';
    state.editTaskId = null;
    closeAllModals();
    if (els.stats) els.stats.innerHTML = '';
    if (els.calGrid) els.calGrid.innerHTML = '';
    if (els.dayTasks) els.dayTasks.innerHTML = '';
    if (els.taskList) els.taskList.innerHTML = '';
    if (els.noteInput) els.noteInput.value = '';
    if (els.noteView) els.noteView.innerHTML = '';
    closeSidebar();
    openGate(message || '');
  }

  function resetIdleTimer() {
    if (!state.key) return;
    clearTimeout(state.idleTimer);
    state.idleTimer = setTimeout(function () {
      if (state.key) lockWorkbench('已闲置 20 分钟，已自动锁定。');
    }, IDLE_LOCK_MS);
  }

  /* ---------- 渲染 ---------- */
  function renderAll() {
    if (!state.vault || !state.key) return;
    renderHeaderDates();
    renderStats();
    renderCalendar();
    renderDayPanel();
    renderTaskList();
  }

  function renderHeaderDates() {
    const now = new Date();
    els.topbarDate.textContent = fmtMD(now) + ' ' + weekdayShort(now);
    els.heroDay.textContent = fmtMD(now);
    els.heroWeek.textContent = weekdayShort(now);
  }

  function renderStats() {
    const v = state.vault;
    const tasks = v.tasks;
    const today = todayKey();
    const now = Date.now();
    const validIds = new Set(tasks.map(function (t) { return t.id; }));

    function dayHasCheckin(key) {
      const arr = v.checkins[key];
      if (!Array.isArray(arr)) return false;
      for (const id of arr) {
        if (validIds.has(id)) return true;
      }
      return false;
    }

    const totalDays = Object.keys(v.checkins).filter(dayHasCheckin).length;

    let cursor = parseDateKey(today);
    if (!dayHasCheckin(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    let streak = 0;
    for (let i = 0; i < 3660 && dayHasCheckin(dateKey(cursor)); i++) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }

    const activeNow = tasks.filter(function (t) {
      return now >= taskStart(t) && now <= taskEnd(t);
    });
    const checkedNow = activeNow.filter(function (t) {
      return isCheckedOn(today, t.id);
    }).length;

    const cards = [
      {
        label: '累计打卡天数',
        value: totalDays,
        unit: '天',
        sub: totalDays ? '已完成打卡的日期总数' : '还没有打卡记录',
        icon: 'i-calendar',
      },
      {
        label: '连续打卡天数',
        value: streak,
        unit: '天',
        sub: streak ? (dayHasCheckin(today) ? '今天已打卡，继续保持' : '今天还没打卡') : '从今天开始积累',
        icon: 'i-flame',
      },
      {
        label: '今日打卡',
        value: checkedNow + '/' + activeNow.length,
        unit: '',
        sub: activeNow.length ? '今日 ' + activeNow.length + ' 个进行中的任务' : '当前没有进行中的任务',
        icon: 'i-target',
      },
      {
        label: '进行中任务',
        value: activeNow.length,
        unit: '个',
        sub: '共 ' + tasks.length + ' 个任务',
        icon: 'i-clock',
      },
    ];

    els.stats.innerHTML = cards
      .map(function (c) {
        return (
          '<article class="stat-card">' +
          '<div class="stat-top"><span class="stat-label">' + c.label + '</span>' +
          '<span class="stat-icon"><svg class="ic"><use href="#' + c.icon + '"/></svg></span></div>' +
          '<div class="stat-value">' + c.value + (c.unit ? '<small>' + c.unit + '</small>' : '') + '</div>' +
          '<p class="stat-sub">' + c.sub + '</p>' +
          '</article>'
        );
      })
      .join('');
  }

  function renderCalendar() {
    const year = state.viewYear;
    const month = state.viewMonth;
    els.calTitle.textContent = year + '年' + (month + 1) + '月';

    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - offset);
    const today = todayKey();
    const selected = state.selectedDate;

    let html = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = dateKey(d);
      const inMonth = d.getMonth() === month;
      const isToday = key === today;
      const isFuture = key > today;
      const isSelected = key === selected;
      const ids = checkedIdsOn(key).filter(function (id) { return !!findTask(id); });
      const note = state.vault.notes[key];

      let dots = '';
      let more = '';
      for (let j = 0; j < ids.length && j < 4; j++) {
        const task = findTask(ids[j]);
        dots += '<i class="cal-dot" style="--dot-color:' + task.color + '"></i>';
      }
      if (ids.length > 4) more = '<i class="cal-more">+' + (ids.length - 4) + '</i>';

      const cls = [
        'cal-cell',
        inMonth ? '' : 'is-out',
        isToday ? 'is-today' : '',
        isFuture ? 'is-future' : '',
        isSelected ? 'is-selected' : '',
        ids.length ? 'has-done' : '',
      ].filter(Boolean).join(' ');

      const aria = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + weekdayLong(d) +
        (isToday ? ' 今天' : '') + (ids.length ? ' 已打卡' : '') + (note ? ' 有记录' : '');

      html +=
        '<button type="button" class="' + cls + '" data-date="' + key + '" aria-pressed="' + (isSelected ? 'true' : 'false') + '" aria-label="' + aria + '">' +
        '<span class="cal-num">' + d.getDate() + '</span>' +
        (note ? '<span class="cal-note" aria-hidden="true">”</span>' : '') +
        '<span class="cal-dots" aria-hidden="true">' + dots + more + '</span>' +
        '</button>';
    }
    els.calGrid.innerHTML = html;
  }

  function renderDayPanel() {
    const selected = state.selectedDate;
    const today = todayKey();
    const isToday = selected === today;
    const isFuture = selected > today;
    const d = parseDateKey(selected);
    const now = Date.now();

    els.dayTitle.textContent = fmtMD(d);
    els.dayWeek.textContent = weekdayLong(d);
    els.dayKicker.textContent = isToday ? 'TODAY' : isFuture ? 'UPCOMING' : 'PAST';
    els.dayTasksTitle.textContent = isToday ? '今日任务' : '当日任务';

    const checkedSet = new Set(checkedIdsOn(selected));
    const entries = state.vault.tasks
      .filter(function (t) {
        return taskCoversDate(t, selected) || checkedSet.has(t.id);
      })
      .map(function (t) {
        const checked = checkedSet.has(t.id);
        const phaseNow = taskPhaseNow(t);
        const activeNow = now >= taskStart(t) && now <= taskEnd(t);
        const canToggle = isToday && (activeNow || checked);
        let stateLabel;
        if (checked) stateLabel = '已打卡';
        else if (isToday) stateLabel = phaseNow === 'upcoming' ? '未开始' : phaseNow === 'ended' ? '已结束' : '未打卡';
        else if (isFuture) stateLabel = '未到日期';
        else stateLabel = '未打卡';
        return { task: t, checked: checked, canToggle: canToggle, stateLabel: stateLabel };
      });

    const doneCount = entries.filter(function (e) { return e.checked; }).length;
    els.dayTasksCount.textContent = doneCount + ' / ' + entries.length;

    const chip = els.dayChip;
    chip.className = 'status-chip';
    if (isFuture) {
      chip.textContent = '未到日期';
      chip.classList.add('is-muted');
    } else if (doneCount > 0) {
      chip.textContent = isToday ? '今日已打卡' : '已打卡';
      chip.classList.add('is-done');
    } else {
      chip.textContent = isToday ? '今日未打卡' : '未打卡';
      chip.classList.add(isToday ? 'is-today-pending' : 'is-muted');
    }

    if (!entries.length) {
      let emptyText;
      if (isToday) emptyText = '今天还没有可打卡的任务。';
      else if (isFuture) emptyText = '这一天没有安排任务。';
      else emptyText = '这一天没有进行中的任务。';
      els.dayTasks.innerHTML =
        '<div class="day-empty"><p>' + emptyText + '</p>' +
        (isToday ? '<button type="button" class="btn btn-text btn-sm" data-action="new-task">＋ 新建任务</button>' : '') +
        '</div>';
    } else {
      els.dayTasks.innerHTML = entries
        .map(function (e) {
          const t = e.task;
          return (
            '<div class="day-task' + (e.checked ? ' is-checked' : '') + (e.canToggle ? '' : ' is-locked') + '" style="--task-color:' + t.color + '">' +
            '<button type="button" class="check-btn" data-task-id="' + esc(t.id) + '" aria-pressed="' + (e.checked ? 'true' : 'false') + '" aria-label="' + (e.checked ? '取消打卡' : '打卡') + '：' + esc(t.name) + '"' + (e.canToggle ? '' : ' disabled') + '>' +
            '<svg class="ic"><use href="#i-check"/></svg>' +
            '</button>' +
            '<div class="day-task-info"><span class="day-task-name">' + esc(t.name) + '</span>' +
            '<span class="day-task-meta">' + fmtShortRange(t) + '</span></div>' +
            '<span class="day-task-state">' + e.stateLabel + '</span>' +
            '</div>'
          );
        })
        .join('');
    }

    els.dayHint.hidden = isToday;
    els.dayHint.textContent = isFuture
      ? '这一天还没到，暂不能打卡和发表记录；仅可对今天操作。'
      : '仅可对今天进行打卡和发表记录；过去日期仅供回看。';

    const note = state.vault.notes[selected];
    if (isToday) {
      els.noteTitle.textContent = '今日一句话';
      els.noteCount.hidden = false;
      els.noteEditor.hidden = false;
      els.noteView.hidden = true;
      els.noteView.innerHTML = '';
      els.noteInput.value = state.todayDraft;
      els.noteInput.disabled = false;
      els.noteCount.textContent = state.todayDraft.length + ' / ' + NOTE_MAX;
      els.noteSubmit.textContent = note ? '更新记录' : '发表记录';
      els.noteSubmit.disabled = state.todayDraft.trim().length === 0;
      if (note) {
        els.noteSaved.hidden = false;
        els.noteSaved.textContent = '已发布 · ' + fmtTime(note.at);
      } else {
        els.noteSaved.hidden = true;
        els.noteSaved.textContent = '';
      }
    } else {
      els.noteTitle.textContent = '当日记录';
      els.noteCount.hidden = true;
      els.noteEditor.hidden = true;
      els.noteView.hidden = false;
      if (note) {
        els.noteView.innerHTML =
          '<figure class="note-quote"><blockquote>' + esc(note.text) + '</blockquote>' +
          '<figcaption>' + fmtMD(parseDateKey(selected)) + ' ' + fmtTime(note.at) + ' 记录</figcaption></figure>';
      } else {
        els.noteView.innerHTML = '<p class="note-empty">' + (isFuture ? '这一天还没有到。' : '这一天没有留下记录。') + '</p>';
      }
    }
  }

  function renderTaskList() {
    const tasks = state.vault.tasks.slice();
    if (!tasks.length) {
      els.taskList.innerHTML =
        '<div class="empty-state">' +
        '<span class="empty-icon"><svg class="ic"><use href="#i-calendar"/></svg></span>' +
        '<h3>还没有任务</h3>' +
        '<p>先建一个小目标，比如「每天背 20 个单词」。<br>设定开启与结束时间后，就可以在当天打卡了。</p>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="new-task"><svg class="ic"><use href="#i-plus"/></svg>新建第一个任务</button>' +
        '</div>';
      return;
    }

    const rank = { active: 0, upcoming: 1, ended: 2 };
    tasks.sort(function (a, b) {
      const pa = rank[taskPhaseNow(a)];
      const pb = rank[taskPhaseNow(b)];
      if (pa !== pb) return pa - pb;
      return taskStart(a) - taskStart(b) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });

    els.taskList.innerHTML = tasks
      .map(function (t) {
        const phase = taskPhaseNow(t);
        const phaseLabel = phase === 'active' ? '进行中' : phase === 'upcoming' ? '未开始' : '已结束';
        const days = Object.keys(state.vault.checkins).filter(function (k) {
          return isCheckedOn(k, t.id);
        }).length;
        return (
          '<article class="task-card" style="--task-color:' + t.color + '" data-id="' + esc(t.id) + '">' +
          '<div class="task-card-main">' +
          '<div class="task-card-top"><h3 title="' + esc(t.name) + '">' + esc(t.name) + '</h3>' +
          '<span class="phase-pill is-' + phase + '">' + phaseLabel + '</span></div>' +
          '<p class="task-range"><svg class="ic"><use href="#i-clock"/></svg><span>' + fmtDateTime(t.startAt) + ' → ' + fmtDateTime(t.endAt) + '</span></p>' +
          '<div class="task-card-foot">' +
          '<span class="task-days"><strong>' + days + '</strong>天已打卡</span>' +
          '<div class="task-actions">' +
          '<button type="button" class="mini-btn" data-action="edit-task" data-id="' + esc(t.id) + '"><svg class="ic"><use href="#i-edit"/></svg>编辑</button>' +
          '<button type="button" class="mini-btn danger" data-action="delete-task" data-id="' + esc(t.id) + '"><svg class="ic"><use href="#i-trash"/></svg>删除</button>' +
          '</div></div></div></article>'
        );
      })
      .join('');
  }

  /* ---------- 打卡 / 记录 ---------- */
  async function toggleCheckin(taskId) {
    const today = todayKey();
    if (state.selectedDate !== today) {
      showToast('仅可对今天打卡', 'info');
      return;
    }
    const task = findTask(taskId);
    if (!task) return;
    const arr = checkedIdsOn(today).slice();
    const idx = arr.indexOf(taskId);
    if (idx === -1) {
      if (!canCheckinNow(task)) {
        showToast(taskPhaseNow(task) === 'upcoming' ? '任务还没到开启时间' : '任务已结束，无法打卡', 'info');
        return;
      }
      arr.push(taskId);
      state.vault.checkins[today] = arr;
      renderAll();
      await persistVault();
      showToast('已打卡 · ' + task.name, 'success');
    } else {
      arr.splice(idx, 1);
      if (arr.length) state.vault.checkins[today] = arr;
      else delete state.vault.checkins[today];
      renderAll();
      await persistVault();
      showToast('已取消打卡 · ' + task.name, 'info');
    }
  }

  function onNoteInput() {
    state.todayDraft = els.noteInput.value;
    els.noteCount.textContent = state.todayDraft.length + ' / ' + NOTE_MAX;
    els.noteSubmit.disabled = state.todayDraft.trim().length === 0;
  }

  async function submitNote() {
    if (state.selectedDate !== todayKey()) return;
    const text = state.todayDraft.trim();
    if (!text) return;
    const today = todayKey();
    const existed = !!state.vault.notes[today];
    state.vault.notes[today] = { text: text.slice(0, NOTE_MAX), at: new Date().toISOString() };
    state.todayDraft = state.vault.notes[today].text;
    renderAll();
    await persistVault();
    showToast(existed ? '记录已更新' : '记录已发表', 'success');
  }

  /* ---------- 任务弹窗 ---------- */
  function clearTaskErrors() {
    els.taskNameErr.textContent = '';
    els.taskStartErr.textContent = '';
    els.taskEndErr.textContent = '';
    els.taskName.classList.remove('is-invalid');
    els.taskStart.classList.remove('is-invalid');
    els.taskEnd.classList.remove('is-invalid');
  }

  function renderColorSwatches() {
    els.taskColors.innerHTML = PALETTE.map(function (c) {
      const selected = c === state.modalColor;
      return (
        '<button type="button" class="color-swatch' + (selected ? ' is-selected' : '') + '" style="--swatch:' + c + '" data-color="' + c + '" role="radio" aria-checked="' + (selected ? 'true' : 'false') + '" aria-label="颜色 ' + c + '"></button>'
      );
    }).join('');
  }

  function openTaskModal(taskId) {
    state.editTaskId = taskId || null;
    clearTaskErrors();
    const task = taskId ? findTask(taskId) : null;
    if (task) {
      els.taskModalTitle.textContent = '编辑任务';
      els.taskName.value = task.name;
      els.taskStart.value = fmtInput(new Date(task.startAt));
      els.taskEnd.value = fmtInput(new Date(task.endAt));
      state.modalColor = task.color;
    } else {
      els.taskModalTitle.textContent = '新建任务';
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30, 23, 59);
      els.taskName.value = '';
      els.taskStart.value = fmtInput(start);
      els.taskEnd.value = fmtInput(end);
      const used = new Set(state.vault.tasks.map(function (t) { return t.color; }));
      let color = PALETTE.find(function (c) { return !used.has(c); });
      if (!color) color = PALETTE[state.vault.tasks.length % PALETTE.length];
      state.modalColor = color;
    }
    renderColorSwatches();
    openModal(els.taskModal);
    setTimeout(function () {
      try {
        els.taskName.focus();
      } catch (e) {}
    }, 60);
  }

  async function onTaskSubmit(e) {
    e.preventDefault();
    clearTaskErrors();
    const name = els.taskName.value.trim();
    const startVal = els.taskStart.value;
    const endVal = els.taskEnd.value;
    let invalid = false;

    if (!name) {
      els.taskNameErr.textContent = '请输入任务名称。';
      els.taskName.classList.add('is-invalid');
      invalid = true;
    }
    if (!startVal) {
      els.taskStartErr.textContent = '请选择开启时间。';
      els.taskStart.classList.add('is-invalid');
      invalid = true;
    }
    if (!endVal) {
      els.taskEndErr.textContent = '请选择结束时间。';
      els.taskEnd.classList.add('is-invalid');
      invalid = true;
    }
    if (!invalid) {
      const s = new Date(startVal).getTime();
      const en = new Date(endVal).getTime();
      if (!isFinite(s) || !isFinite(en)) {
        els.taskStartErr.textContent = '时间格式不正确。';
        els.taskStart.classList.add('is-invalid');
        invalid = true;
      } else if (en <= s) {
        els.taskEndErr.textContent = '结束时间需要晚于开启时间。';
        els.taskEnd.classList.add('is-invalid');
        invalid = true;
      }
    }
    if (invalid) return;

    const existing = state.editTaskId ? findTask(state.editTaskId) : null;
    if (existing) {
      existing.name = name.slice(0, 30);
      existing.startAt = startVal;
      existing.endAt = endVal;
      existing.color = state.modalColor;
    } else {
      state.vault.tasks.push({
        id: genId(),
        name: name.slice(0, 30),
        color: state.modalColor,
        startAt: startVal,
        endAt: endVal,
        createdAt: new Date().toISOString(),
      });
    }
    const wasEdit = !!existing;
    closeModal(els.taskModal);
    renderAll();
    await persistVault();
    showToast(wasEdit ? '任务已更新' : '任务已创建', 'success');
  }

  async function deleteTask(id) {
    const task = findTask(id);
    if (!task) return;
    const ok = await askConfirm({
      title: '删除任务',
      message: '确定删除任务「' + task.name + '」吗？该任务已产生的打卡记录会一起移除，统计也会更新。',
      confirmText: '删除任务',
    });
    if (!ok) return;
    state.vault.tasks = state.vault.tasks.filter(function (t) { return t.id !== id; });
    for (const key of Object.keys(state.vault.checkins)) {
      const next = state.vault.checkins[key].filter(function (x) { return x !== id; });
      if (next.length) state.vault.checkins[key] = next;
      else delete state.vault.checkins[key];
    }
    renderAll();
    await persistVault();
    showToast('任务已删除', 'info');
  }

  /* ---------- 修改口令 ---------- */
  function openPassModal() {
    els.passForm.reset();
    els.passErr.textContent = '';
    openModal(els.passModal);
    setTimeout(function () {
      try {
        els.passOld.focus();
      } catch (e) {}
    }, 60);
  }

  async function onChangePass(e) {
    e.preventDefault();
    els.passErr.textContent = '';
    const oldPass = els.passOld.value;
    const newPass = els.passNew.value;
    const newPass2 = els.passNew2.value;
    if (!oldPass) {
      els.passErr.textContent = '请输入当前口令。';
      return;
    }
    const p = passProblem(newPass);
    if (p) {
      els.passErr.textContent = '新' + p;
      return;
    }
    if (newPass !== newPass2) {
      els.passErr.textContent = '两次输入的新口令不一致。';
      return;
    }
    const submitBtn = els.passSubmit;
    submitBtn.disabled = true;
    submitBtn.textContent = '更新中…';
    try {
      const meta = state.meta;
      const oldKey = await deriveKey(oldPass, b64ToBuf(meta.salt), meta.iter || PBKDF2_ITER);
      let ok = false;
      try {
        ok = (await decryptText(oldKey, meta.check)) === CHECK_TEXT;
      } catch (err) {
        ok = false;
      }
      if (!ok) {
        els.passErr.textContent = '当前口令不正确。';
        return;
      }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = bufToB64(salt);
      const newKey = await deriveKey(newPass, salt, PBKDF2_ITER);
      const check = await encryptText(newKey, CHECK_TEXT);
      const nextMeta = await makeMeta(newKey, saltB64, PBKDF2_ITER, check, state.token, state.vault);
      await writeQueue.catch(function () {});
      const res = await putRemoteMeta(state.token, nextMeta, state.remoteSha);
      saveLocalMeta(nextMeta);
      setPending(false);
      state.key = newKey;
      state.meta = nextMeta;
      state.remoteSha = res.sha || state.remoteSha;
      state.dirty = false;
      setSyncState('synced');
      closeModal(els.passModal);
      showToast('访问口令已更新，所有设备请使用新口令', 'success');
      resetIdleTimer();
    } catch (err) {
      console.error(err);
      els.passErr.textContent = '更新失败：' + errText(err);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '更新口令';
    }
  }

  /* ---------- 备份导出 / 导入 ---------- */
  function exportBackup() {
    if (!state.meta) return;
    try {
      const data = JSON.stringify(state.meta, null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const fname = 'liangmo-workbench-backup-' + now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate()) + '-' + pad2(now.getHours()) + pad2(now.getMinutes()) + '.json';
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      showToast('已导出加密备份', 'success');
    } catch (err) {
      console.error(err);
      showToast('导出失败', 'error');
    }
  }

  async function onImportFile(e) {
    const input = e.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('备份文件过大，无法导入', 'error');
      return;
    }
    let obj = null;
    try {
      obj = JSON.parse(await file.text());
    } catch (err) {
      showToast('备份文件不是有效的 JSON', 'error');
      return;
    }
    if (!isMetaV2(obj)) {
      showToast('备份文件格式不正确（仅支持新版云端备份）', 'error');
      return;
    }
    const ok = await askConfirm({
      title: '导入备份',
      message: '导入会用备份覆盖云端和本地的工作台数据，并需要重新用该备份对应的口令解锁。确定继续吗？',
      confirmText: '导入并覆盖',
    });
    if (!ok) return;
    await writeQueue.catch(function () {});
    if (!saveLocalMeta(obj)) {
      showToast('写入本地存储失败', 'error');
      return;
    }
    setPending(true);
    lockWorkbench('备份已导入，请用该备份对应的口令解锁（解锁后会自动同步到云端）。');
  }

  /* ---------- 侧栏 ---------- */
  function openSidebar() {
    els.app.classList.add('side-open');
    els.sidebarMask.hidden = false;
  }

  function closeSidebar() {
    if (!els.app) return;
    els.app.classList.remove('side-open');
    if (els.sidebarMask) els.sidebarMask.hidden = true;
  }

  /* ---------- 事件绑定 ---------- */
  function cacheEls() {
    els.gate = document.getElementById('gate');
    els.gateCard = document.getElementById('gate-card');
    els.gateDesc = document.getElementById('gate-desc');
    els.gateForm = document.getElementById('gate-form');
    els.gatePass = document.getElementById('gate-pass');
    els.gatePass2 = document.getElementById('gate-pass2');
    els.gatePassLabel = document.getElementById('gate-pass-label');
    els.gateConfirmField = document.getElementById('gate-confirm-field');
    els.gateTokenField = document.getElementById('gate-token-field');
    els.gateToken = document.getElementById('gate-token');
    els.gateTokenEye = document.getElementById('gate-token-eye');
    els.gateEye = document.getElementById('gate-eye');
    els.gateError = document.getElementById('gate-error');
    els.gateSubmit = document.getElementById('gate-submit');
    els.gateHint = document.getElementById('gate-hint');

    els.app = document.getElementById('app');
    els.sidebarToggle = document.getElementById('sidebar-toggle');
    els.topbarDate = document.getElementById('topbar-date');
    els.lockBtn = document.getElementById('lock-btn');
    els.sidebar = document.getElementById('sidebar');
    els.sidebarMask = document.getElementById('sidebar-mask');
    els.heroDay = document.getElementById('hero-day');
    els.heroWeek = document.getElementById('hero-week');
    els.stats = document.getElementById('stats');
    els.calTitle = document.getElementById('cal-title');
    els.calPrev = document.getElementById('cal-prev');
    els.calToday = document.getElementById('cal-today');
    els.calNext = document.getElementById('cal-next');
    els.calGrid = document.getElementById('cal-grid');
    els.dayCard = document.getElementById('day-card');
    els.dayKicker = document.getElementById('day-kicker');
    els.dayTitle = document.getElementById('day-title');
    els.dayWeek = document.getElementById('day-week');
    els.dayChip = document.getElementById('day-chip');
    els.dayTasksTitle = document.getElementById('day-tasks-title');
    els.dayTasksCount = document.getElementById('day-tasks-count');
    els.dayTasks = document.getElementById('day-tasks');
    els.dayHint = document.getElementById('day-hint');
    els.noteTitle = document.getElementById('note-title');
    els.noteCount = document.getElementById('note-count');
    els.noteEditor = document.getElementById('note-editor');
    els.noteInput = document.getElementById('note-input');
    els.noteSubmit = document.getElementById('note-submit');
    els.noteSaved = document.getElementById('note-saved');
    els.noteView = document.getElementById('note-view');
    els.addTaskBtn = document.getElementById('add-task-btn');
    els.taskList = document.getElementById('task-list');

    els.taskModal = document.getElementById('task-modal');
    els.taskModalTitle = document.getElementById('task-modal-title');
    els.taskForm = document.getElementById('task-form');
    els.taskName = document.getElementById('task-name');
    els.taskNameErr = document.getElementById('task-name-err');
    els.taskColors = document.getElementById('task-colors');
    els.taskStart = document.getElementById('task-start');
    els.taskStartErr = document.getElementById('task-start-err');
    els.taskEnd = document.getElementById('task-end');
    els.taskEndErr = document.getElementById('task-end-err');
    els.taskModalClose = document.getElementById('task-modal-close');
    els.taskCancel = document.getElementById('task-cancel');

    els.passModal = document.getElementById('pass-modal');
    els.passForm = document.getElementById('pass-form');
    els.passOld = document.getElementById('pass-old');
    els.passNew = document.getElementById('pass-new');
    els.passNew2 = document.getElementById('pass-new2');
    els.passErr = document.getElementById('pass-err');
    els.passSubmit = document.getElementById('pass-submit');
    els.passModalClose = document.getElementById('pass-modal-close');
    els.passCancel = document.getElementById('pass-cancel');

    els.confirmModal = document.getElementById('confirm-modal');
    els.confirmTitle = document.getElementById('confirm-title');
    els.confirmMsg = document.getElementById('confirm-msg');
    els.confirmOk = document.getElementById('confirm-ok');
    els.confirmCancel = document.getElementById('confirm-cancel');

    els.changePassBtn = document.getElementById('change-pass-btn');
    els.exportBtn = document.getElementById('export-btn');
    els.importBtn = document.getElementById('import-btn');
    els.importFile = document.getElementById('import-file');
    els.syncLine = document.getElementById('sync-line');
    els.syncText = document.getElementById('sync-text');
    els.toastWrap = document.getElementById('toast-wrap');
  }

  function bindEvents() {
    els.gateForm.addEventListener('submit', onGateSubmit);
    els.gateEye.addEventListener('click', function () {
      const show = els.gatePass.type === 'password';
      els.gatePass.type = show ? 'text' : 'password';
      els.gatePass2.type = show ? 'text' : 'password';
      els.gateEye.textContent = show ? '隐藏' : '显示';
      els.gateEye.setAttribute('aria-label', show ? '隐藏口令' : '显示口令');
    });
    els.gateTokenEye.addEventListener('click', function () {
      const show = els.gateToken.type === 'password';
      els.gateToken.type = show ? 'text' : 'password';
      els.gateTokenEye.textContent = show ? '隐藏' : '显示';
      els.gateTokenEye.setAttribute('aria-label', show ? '隐藏令牌' : '显示令牌');
    });
    window.addEventListener('online', function () {
      if (state.key && state.token && state.dirty) persistVault(true);
    });

    els.lockBtn.addEventListener('click', function () {
      lockWorkbench('');
    });

    els.sidebarToggle.addEventListener('click', openSidebar);
    els.sidebarMask.addEventListener('click', closeSidebar);

    els.calPrev.addEventListener('click', function () {
      const d = new Date(state.viewYear, state.viewMonth - 1, 1);
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
    });
    els.calNext.addEventListener('click', function () {
      const d = new Date(state.viewYear, state.viewMonth + 1, 1);
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
    });
    els.calToday.addEventListener('click', function () {
      const today = todayKey();
      const d = parseDateKey(today);
      state.selectedDate = today;
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
      renderDayPanel();
    });
    els.calGrid.addEventListener('click', function (e) {
      const btn = e.target.closest('.cal-cell');
      if (!btn) return;
      const key = btn.dataset.date;
      if (!key) return;
      state.selectedDate = key;
      const d = parseDateKey(key);
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
      renderDayPanel();
    });

    els.dayTasks.addEventListener('click', function (e) {
      const btn = e.target.closest('.check-btn');
      if (btn) {
        if (!btn.disabled) toggleCheckin(btn.dataset.taskId);
        return;
      }
      if (e.target.closest('[data-action="new-task"]')) openTaskModal();
    });

    els.noteInput.addEventListener('input', onNoteInput);
    els.noteSubmit.addEventListener('click', submitNote);
    els.noteInput.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        submitNote();
      }
    });

    els.addTaskBtn.addEventListener('click', function () {
      openTaskModal();
    });
    els.taskList.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'new-task') openTaskModal();
      else if (action === 'edit-task') openTaskModal(btn.dataset.id);
      else if (action === 'delete-task') deleteTask(btn.dataset.id);
    });

    els.taskColors.addEventListener('click', function (e) {
      const swatch = e.target.closest('.color-swatch');
      if (!swatch) return;
      state.modalColor = swatch.dataset.color;
      renderColorSwatches();
    });

    els.taskForm.addEventListener('submit', onTaskSubmit);
    els.taskModalClose.addEventListener('click', function () {
      closeModal(els.taskModal);
    });
    els.taskCancel.addEventListener('click', function () {
      closeModal(els.taskModal);
    });
    els.taskModal.addEventListener('click', function (e) {
      if (e.target.matches('[data-close="task"]')) closeModal(els.taskModal);
    });

    if (els.taskName) {
      els.taskName.addEventListener('input', function () {
        els.taskName.classList.remove('is-invalid');
        els.taskNameErr.textContent = '';
      });
    }
    [els.taskStart, els.taskEnd].forEach(function (inp) {
      const handler = function () {
        inp.classList.remove('is-invalid');
        if (inp === els.taskStart) els.taskStartErr.textContent = '';
        else els.taskEndErr.textContent = '';
      };
      inp.addEventListener('input', handler);
      inp.addEventListener('change', handler);
    });

    els.changePassBtn.addEventListener('click', openPassModal);
    els.passForm.addEventListener('submit', onChangePass);
    els.passModalClose.addEventListener('click', function () {
      closeModal(els.passModal);
    });
    els.passCancel.addEventListener('click', function () {
      closeModal(els.passModal);
    });
    els.passModal.addEventListener('click', function (e) {
      if (e.target.matches('[data-close="pass"]')) closeModal(els.passModal);
    });

    els.confirmOk.addEventListener('click', function () {
      resolveConfirm(true);
    });
    els.confirmCancel.addEventListener('click', function () {
      resolveConfirm(false);
    });
    els.confirmModal.addEventListener('click', function (e) {
      if (e.target.matches('[data-confirm="cancel"]')) resolveConfirm(false);
    });

    els.exportBtn.addEventListener('click', exportBackup);
    els.importBtn.addEventListener('click', function () {
      els.importFile.click();
    });
    els.importFile.addEventListener('change', onImportFile);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!els.confirmModal.hidden) {
          resolveConfirm(false);
          return;
        }
        if (!els.taskModal.hidden) {
          closeModal(els.taskModal);
          return;
        }
        if (!els.passModal.hidden) {
          closeModal(els.passModal);
          return;
        }
        if (els.app.classList.contains('side-open')) closeSidebar();
        return;
      }
      if (e.key === 'Tab' && !els.gate.hidden) {
        // 门禁只在可见期间保持自然 Tab 顺序即可
        return;
      }
    });

    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (evt) {
      document.addEventListener(evt, resetIdleTimer, { passive: true });
    });
  }

  function init() {
    cacheEls();
    setSeason();
    bindEvents();
    openGate('');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
