/* ==========================================================================
   liangmo的工作台
   - 已解封：无需输入 GitHub 令牌，打开即进入工作台
   - 打卡任务：只读模式，仅展示历史任务 / 月历 / 打卡与一句话记录，不提供任何写入入口
   - 电工学复习：内嵌 /workbench/diandong/ 静态复习资料站点（纯静态，可离线）
   - 云端只读：如需查看加密保存在 GitHub workbench-data 分支的历史打卡数据，
     在下方 STATIC_TOKEN 填入具备 Contents: Read 权限的 Fine-grained PAT，
     页面会静默拉取并解密展示，不会上传或修改任何数据
   ========================================================================== */
(function () {
  'use strict';

  /* 静态令牌（可选）：留空 = 只读空状态直接打开；填入 PAT = 自动解密云端历史打卡数据（只读） */
  const STATIC_TOKEN = '';

  const CHECK_TEXT = 'liangmo-workbench-check-v3';
  const PBKDF2_ITER = 310000;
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
    selectedDate: null,
    viewYear: 0,
    viewMonth: 0,
  };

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

  /* ---------- 编解码 / 解密 ---------- */
  function b64ToBuf(str) {
    const bin = atob(str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function deriveKey(secret, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
  }

  async function decryptText(key, blob) {
    const iv = b64ToBuf(blob.iv);
    const data = b64ToBuf(blob.data);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, data);
    return td.decode(pt);
  }

  /* ---------- 数据模型 / 云端加密仓库（只读） ---------- */
  function emptyVault() {
    return { version: 1, tasks: [], checkins: {}, notes: {} };
  }

  function blobOk(b) {
    return !!b && typeof b === 'object' && typeof b.iv === 'string' && typeof b.data === 'string';
  }

  function isMeta(o) {
    return (
      !!o &&
      typeof o === 'object' &&
      o.app === 'liangmo-workbench' &&
      o.v === 3 &&
      typeof o.salt === 'string' &&
      !!o.salt &&
      typeof o.iter === 'number' &&
      isFinite(o.iter) &&
      blobOk(o.check) &&
      blobOk(o.payload) &&
      typeof o.updatedAt === 'string'
    );
  }

  function tokenProblem(token) {
    if (typeof token !== 'string' || !token) return '未配置静态令牌。';
    if (/\s/.test(token)) return '静态令牌中不能包含空格或换行。';
    if (token.length < 20) return '静态令牌格式不正确。';
    return '';
  }

  function errText(err) {
    const m = err && err.message ? String(err.message) : '';
    if (!m || m === 'NETWORK' || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)) {
      return '无法连接 GitHub';
    }
    return m;
  }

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
    if (r && r.status === 401) return 'GitHub 令牌无效或已过期';
    if (r && r.status === 403 && /rate limit/i.test(msg)) return 'GitHub 接口访问受限';
    if (r && r.status === 403) return '静态令牌权限不足';
    if (r && r.status === 404) return '找不到云端数据';
    if (fallback) return fallback;
    return 'GitHub 接口错误（' + (r ? r.status : '?') + '）';
  }

  function decodeMetaFromApi(j) {
    let meta;
    try {
      const text = td.decode(b64ToBuf(String(j.content || '').replace(/\s+/g, '')));
      meta = JSON.parse(text);
    } catch (e) {
      throw new Error('云端数据结构异常。');
    }
    if (!isMeta(meta)) throw new Error('云端数据结构异常。');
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
      if (!isMeta(obj)) throw new Error('云端数据结构异常。');
      return { meta: obj, sha: null };
    } catch (e) {
      if (e && e.message === '云端数据结构异常。') throw e;
      if (apiErr && /令牌/.test(apiErr.message)) throw apiErr;
      throw new Error('无法读取云端数据。');
    }
  }

  async function decryptPayload(key, meta) {
    try {
      const raw = JSON.parse(await decryptText(key, meta.payload));
      return normalizeVault(raw);
    } catch (e) {
      throw new Error('云端数据解密失败。');
    }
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

  function setSyncState(mode, text, title) {
    if (!els.syncLine || !els.syncText) return;
    els.syncLine.classList.toggle('is-pending', mode === 'loading');
    els.syncLine.classList.toggle('is-error', mode === 'error');
    els.syncText.textContent = text || '只读模式';
    els.syncText.title = title || '';
  }

  async function unlockWithMeta(token, meta, sha) {
    const key = await deriveKey(token, b64ToBuf(meta.salt), meta.iter || PBKDF2_ITER);
    let ok = false;
    try {
      ok = (await decryptText(key, meta.check)) === CHECK_TEXT;
    } catch (e) {
      ok = false;
    }
    if (!ok) throw new Error('令牌与云端数据不匹配');
    const vault = await decryptPayload(key, meta);
    return { meta: meta, key: key, vault: vault, sha: sha || null };
  }

  async function loadCloudReadonly(token) {
    const raw = (typeof token === 'string' ? token : '').trim();
    if (!raw || tokenProblem(raw)) {
      setSyncState('readonly', '只读模式 · 未连接云端');
      return;
    }
    if (!hasCrypto()) {
      setSyncState('error', '当前环境不支持解密（只读）');
      return;
    }
    setSyncState('loading', '正在读取云端数据…');
    try {
      const remote = await fetchRemoteMeta(raw);
      if (!remote || !remote.meta) {
        setSyncState('readonly', '只读模式 · 云端暂无数据');
        return;
      }
      const res = await unlockWithMeta(raw, remote.meta, remote.sha);
      state.key = res.key;
      state.meta = res.meta;
      state.token = raw;
      state.vault = res.vault;
      state.remoteSha = res.sha || null;
      renderAll();
      setSyncState('ready', '云端数据已解密（只读）');
    } catch (err) {
      console.error('云端打卡数据读取失败', err);
      setSyncState('error', '云端读取失败（只读）', '云端打卡数据读取失败：' + errText(err));
    }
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

  function checkedIdsOn(key) {
    const arr = state.vault.checkins[key];
    return Array.isArray(arr) ? arr : [];
  }

  function isCheckedOn(key, id) {
    return checkedIdsOn(key).indexOf(id) !== -1;
  }

  function showToast(message, type) {
    if (!els.toastWrap) return;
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

  function setSeason() {
    let season = 'winter';
    try {
      // 新键优先；兼容旧键 winter-season（与博客 season.js 保持一致）
      let saved = localStorage.getItem('lm-season');
      if (saved === null) saved = localStorage.getItem('winter-season');
      if (SEASONS.indexOf(saved) !== -1) season = saved;
    } catch (e) {}
    document.documentElement.dataset.season = season;
  }

  /* ---------- 渲染（只读） ---------- */
  function renderAll() {
    if (!state.vault) return;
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
        sub: streak ? (dayHasCheckin(today) ? '今天已打卡' : '今天还没打卡') : '从今天开始积累',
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
        let stateLabel;
        if (checked) stateLabel = '已打卡';
        else if (isToday) stateLabel = phaseNow === 'upcoming' ? '未开始' : phaseNow === 'ended' ? '已结束' : '未打卡';
        else if (isFuture) stateLabel = '未到日期';
        else stateLabel = '未打卡';
        return { task: t, checked: checked, stateLabel: stateLabel };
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
      if (isToday) emptyText = '今天没有打卡任务记录。';
      else if (isFuture) emptyText = '这一天没有安排任务。';
      else emptyText = '这一天没有进行中的任务。';
      els.dayTasks.innerHTML = '<div class="day-empty"><p>' + emptyText + '</p></div>';
    } else {
      els.dayTasks.innerHTML = entries
        .map(function (e) {
          const t = e.task;
          return (
            '<div class="day-task' + (e.checked ? ' is-checked' : '') + ' is-locked" style="--task-color:' + t.color + '">' +
            '<button type="button" class="check-btn" data-task-id="' + esc(t.id) + '" aria-pressed="' + (e.checked ? 'true' : 'false') + '" aria-label="' + (e.checked ? '已打卡' : '未打卡') + '：' + esc(t.name) + '" disabled>' +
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

    els.dayHint.hidden = true;

    const note = state.vault.notes[selected];
    els.noteTitle.textContent = '当日记录';
    els.noteCount.hidden = true;
    els.noteView.hidden = false;
    if (note) {
      els.noteView.innerHTML =
        '<figure class="note-quote"><blockquote>' + esc(note.text) + '</blockquote>' +
        '<figcaption>' + fmtMD(parseDateKey(selected)) + ' ' + fmtTime(note.at) + ' 记录</figcaption></figure>';
    } else {
      els.noteView.innerHTML = '<p class="note-empty">' + (isFuture ? '这一天还没有到。' : '这一天没有留下记录。') + '</p>';
    }
  }

  function renderTaskList() {
    const tasks = state.vault.tasks.slice();
    if (!tasks.length) {
      els.taskList.innerHTML =
        '<div class="empty-state">' +
        '<span class="empty-icon"><svg class="ic"><use href="#i-calendar"/></svg></span>' +
        '<h3>暂无历史任务</h3>' +
        '<p>打卡任务已转为只读，历史任务记录会在这里展示。</p>' +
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
          '</div></div></article>'
        );
      })
      .join('');
  }

  /* ---------- 侧栏 / 板块切换 ---------- */
  function openSidebar() {
    els.app.classList.add('side-open');
    els.sidebarMask.hidden = false;
  }

  function closeSidebar() {
    if (!els.app) return;
    els.app.classList.remove('side-open');
    if (els.sidebarMask) els.sidebarMask.hidden = true;
  }

  function currentSectionFromHash() {
    const h = (location.hash || '').toLowerCase();
    return h === '#diandong' || h === '#/diandong' ? 'diandong' : 'checkin';
  }

  function switchSection(name, updateHash) {
    const valid = name === 'diandong' ? 'diandong' : 'checkin';
    Array.prototype.forEach.call(els.navItems, function (btn) {
      const on = btn.dataset.section === valid;
      btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    if (els.viewCheckin) els.viewCheckin.hidden = valid !== 'checkin';
    if (els.viewDiandong) els.viewDiandong.hidden = valid !== 'diandong';
    closeSidebar();
    if (updateHash !== false) {
      try {
        const nextHash = valid === 'diandong' ? '#diandong' : '#/';
        if (location.hash !== nextHash) history.replaceState(null, '', nextHash);
      } catch (e) {}
    }
    try {
      window.scrollTo(0, 0);
    } catch (e) {}
  }

  /* ---------- 事件绑定 ---------- */
  function cacheEls() {
    els.app = document.getElementById('app');
    els.sidebarToggle = document.getElementById('sidebar-toggle');
    els.topbarDate = document.getElementById('topbar-date');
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
    els.noteView = document.getElementById('note-view');
    els.taskList = document.getElementById('task-list');
    els.syncLine = document.getElementById('sync-line');
    els.syncText = document.getElementById('sync-text');
    els.toastWrap = document.getElementById('toast-wrap');
    els.viewCheckin = document.getElementById('view-checkin');
    els.viewDiandong = document.getElementById('view-diandong');
    els.navItems = document.querySelectorAll('.side-nav .nav-item[data-section]');
  }

  function bindEvents() {
    els.sidebarToggle.addEventListener('click', openSidebar);
    els.sidebarMask.addEventListener('click', closeSidebar);

    Array.prototype.forEach.call(els.navItems, function (btn) {
      btn.addEventListener('click', function () {
        switchSection(btn.dataset.section, true);
      });
    });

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

    window.addEventListener('hashchange', function () {
      switchSection(currentSectionFromHash(), false);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && els.app.classList.contains('side-open')) closeSidebar();
    });
  }

  function enterWorkbench() {
    const today = todayKey();
    const d = parseDateKey(today);
    state.selectedDate = today;
    state.viewYear = d.getFullYear();
    state.viewMonth = d.getMonth();
    if (!state.vault) state.vault = emptyVault();
    renderAll();
    switchSection(currentSectionFromHash(), false);
  }

  function init() {
    cacheEls();
    setSeason();
    bindEvents();
    state.vault = emptyVault();
    enterWorkbench();
    setSyncState('readonly', '只读模式 · 未连接云端');
    if (STATIC_TOKEN) loadCloudReadonly(STATIC_TOKEN);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
