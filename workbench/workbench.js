/* ==========================================================================
   liangmo 的工作台
   - 直接进入，无令牌门禁；打卡 / 记录 / 任务管理 / 导入需要验证打卡密码
   - 数据存储：Bmob REST（WbTasks 任务表、WbRecords 打卡记录表）
   - 任务内容使用 Markdown 渲染，起止日期内任意一天均可打卡（含补打卡）
   - 电工学复习：内嵌 /workbench/diangongxue/ 静态资料站
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- 常量 ---------- */
  var BMOB = {
    appId: 'bdfdf120cf52bfaf4f6346c66f94a7e5',
    restKey: '332cdc43ad8e91b6fcc84d8d7dd43da2',
    base: 'https://api.bmobcloud.com/1',
    tasks: 'WbTasks',
    records: 'WbRecords',
  };

  /* 打卡密码的 SHA-256（明文只在验证时由输入框提供） */
  var PASS_HASH = 'aa20bacb4f8ddec5b08a64afe876d8ece0548bf4922498bc6d87431a6aaebce0';
  var UNLOCK_KEY = 'wb-unlocked';
  var NOTE_MAX = 500;
  var PALETTE = ['#f2b36d', '#e8a3a6', '#a9d6b0', '#8fbfe0', '#c9a7eb', '#f0c674', '#7fc9c2', '#e58f7a'];
  var SEASONS = ['spring', 'summer', 'autumn', 'winter'];

  var state = {
    tasks: [],
    records: {},
    selectedDate: null,
    viewYear: 0,
    viewMonth: 0,
    unlocked: false,
    pendingAction: null,
    editingTaskId: null,
    pickedColor: PALETTE[0],
    loadError: '',
    loading: true,
  };

  var els = {};
  var confirmResolve = null;

  /* ---------- 基础工具 ---------- */
  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function dateKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDateKey(key) {
    var p = String(key).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  function todayKey() {
    return dateKey(new Date());
  }

  function addDays(key, n) {
    var d = parseDateKey(key);
    d.setDate(d.getDate() + n);
    return dateKey(d);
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

  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function validDateStr(v) {
    if (typeof v !== 'string') return '';
    var m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return '';
    return v;
  }

  function validTime(v) {
    return typeof v === 'string' && !isNaN(new Date(v).getTime());
  }

  function validColor(c) {
    return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '';
  }

  function escHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function stripMd(s) {
    return String(s || '').replace(/[#>*`~\-\[\]()!|]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function recKey(taskId, date) {
    return taskId + '|' + date;
  }

  function daysBetween(startDate, endDate) {
    var s = parseDateKey(startDate).getTime();
    var e = parseDateKey(endDate).getTime();
    return Math.max(1, Math.round((e - s) / 86400000) + 1);
  }

  function sha256Hex(text) {
    if (!(window.crypto && window.crypto.subtle)) return Promise.reject(new Error('当前环境不支持密码验证'));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return b.toString(16).padStart(2, '0');
      }).join('');
    });
  }

  /* ---------- Markdown 渲染（安全：先转义，再解析） ---------- */
  function mdInline(raw) {
    var codes = [];
    var s = escHtml(raw);
    s = s.replace(/`([^`\n]+)`/g, function (_, c) {
      codes.push('<code>' + c + '</code>');
      return '\u0000' + (codes.length - 1) + '\u0000';
    });
    s = s.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, '<img src="$2" alt="$1" loading="lazy" referrerpolicy="no-referrer">');
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, function (_, i) {
      return codes[+i] || '';
    });
    return s;
  }

  function isBlockStart(lines, i) {
    var l = lines[i];
    if (/^```/.test(l)) return true;
    if (/^#{1,6}\s+/.test(l)) return true;
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(l)) return true;
    if (/^\s*>\s?/.test(l)) return true;
    if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(l)) return true;
    if (l.indexOf('|') !== -1 && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])) return true;
    return false;
  }

  function splitRow(r) {
    return r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) {
      return c.trim();
    });
  }

  function parseListItems(lines, start) {
    var items = [];
    var i = start;
    while (i < lines.length) {
      var l = lines[i];
      if (!l.trim()) {
        if (i + 1 < lines.length && /^\s*(?:[-*+]|\d+[.)])\s+/.test(lines[i + 1])) {
          i++;
          continue;
        }
        break;
      }
      var m = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      if (!m) break;
      items.push({ indent: m[1].replace(/\t/g, '  ').length, ordered: /\d/.test(m[2]), text: m[3] });
      i++;
    }
    return { items: items, next: i };
  }

  function buildList(items, start, indent) {
    var ordered = items[start].ordered;
    var tag = ordered ? 'ol' : 'ul';
    var html = '<' + tag + '>';
    var i = start;
    while (i < items.length && items[i].indent >= indent) {
      if (items[i].indent > indent) {
        i++;
        continue;
      }
      var text = items[i].text;
      var prefix = '';
      var cls = '';
      var task = text.match(/^\[([ xX])\]\s+(.*)$/);
      if (task) {
        var done = task[1].toLowerCase() === 'x';
        cls = ' class="md-li-task' + (done ? ' is-done' : '') + '"';
        prefix = '<span class="md-check' + (done ? ' is-on' : '') + '" aria-hidden="true"></span>';
        text = task[2];
      }
      html += '<li' + cls + '>' + prefix + mdInline(text);
      var j = i + 1;
      while (j < items.length && items[j].indent > indent) j++;
      if (j > i + 1) html += buildList(items, i + 1, items[i + 1].indent);
      html += '</li>';
      i = j;
    }
    html += '</' + tag + '>';
    return html;
  }

  function mdToHtml(src) {
    var lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (!line.trim()) {
        i++;
        continue;
      }
      var m = line.match(/^```\s*([\w+-]*)\s*$/);
      if (m) {
        var lang = m[1];
        var buf = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++;
        out.push('<pre class="md-code"' + (lang ? ' data-lang="' + escHtml(lang) + '"' : '') + '><code>' + escHtml(buf.join('\n')) + '</code></pre>');
        continue;
      }
      m = line.match(/^(#{1,6})\s+(.*)$/);
      if (m) {
        var lv = m[1].length;
        out.push('<h' + lv + '>' + mdInline(m[2].trim()) + '</h' + lv + '>');
        i++;
        continue;
      }
      if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push('<blockquote>' + mdToHtml(quote.join('\n')) + '</blockquote>');
        continue;
      }
      if (line.indexOf('|') !== -1 && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
        var head = splitRow(line);
        var align = splitRow(lines[i + 1]).map(function (c) {
          if (/^:-+:$/.test(c)) return 'center';
          if (/-+:$/.test(c)) return 'right';
          return 'left';
        });
        i += 2;
        var rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].indexOf('|') !== -1) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        var table = '<div class="md-table"><table><thead><tr>';
        head.forEach(function (c, j) {
          table += '<th style="text-align:' + (align[j] || 'left') + '">' + mdInline(c) + '</th>';
        });
        table += '</tr></thead><tbody>';
        rows.forEach(function (r) {
          table += '<tr>';
          head.forEach(function (_, j) {
            table += '<td style="text-align:' + (align[j] || 'left') + '">' + mdInline(r[j] || '') + '</td>';
          });
          table += '</tr>';
        });
        table += '</tbody></table></div>';
        out.push(table);
        continue;
      }
      if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
        var parsed = parseListItems(lines, i);
        out.push(buildList(parsed.items, 0, parsed.items[0].indent));
        i = parsed.next;
        continue;
      }
      var para = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
        para.push(lines[i]);
        i++;
      }
      if (!para.length) {
        para.push(line);
        i++;
      }
      out.push('<p>' + para.map(mdInline).join('<br>') + '</p>');
    }
    return out.join('');
  }

  /* ---------- Bmob ---------- */
  function bmob(method, path, body) {
    var headers = {
      'X-Bmob-Application-Id': BMOB.appId,
      'X-Bmob-REST-API-Key': BMOB.restKey,
    };
    var opts = { method: method, headers: headers, cache: 'no-store' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(BMOB.base + path, opts).then(function (res) {
      return res.text().then(function (text) {
        var json = {};
        try {
          json = text ? JSON.parse(text) : {};
        } catch (e) {}
        if (!res.ok) {
          var msg = json && (json.error || json.message);
          if (msg && typeof msg === 'object') msg = msg.error || msg.message || '';
          var err = new Error(msg ? String(msg) : '请求失败（' + res.status + '）');
          err.status = res.status;
          throw err;
        }
        return json;
      });
    }, function () {
      throw new Error('网络异常，无法连接云端');
    });
  }

  function fetchAll(table, where) {
    var out = [];
    function page(skip) {
      var path = '/classes/' + table + '?limit=1000&skip=' + skip + '&order=createdAt';
      if (where) path += '&where=' + encodeURIComponent(JSON.stringify(where));
      return bmob('GET', path).then(function (r) {
        var rows = r.results || [];
        out = out.concat(rows);
        if (rows.length < 1000) return out;
        return page(skip + 1000);
      });
    }
    return page(0);
  }

  function normalizeTask(row, index) {
    if (!row || !row.objectId) return null;
    var content = typeof row.content === 'string' ? row.content.trim() : '';
    if (!content) return null;
    var startDate = validDateStr(row.startDate);
    var endDate = validDateStr(row.endDate);
    if (!startDate || !endDate) return null;
    if (endDate < startDate) {
      var tmp = startDate;
      startDate = endDate;
      endDate = tmp;
    }
    return {
      id: row.objectId,
      content: content.slice(0, 4000),
      startDate: startDate,
      endDate: endDate,
      color: validColor(row.color) || PALETTE[index % PALETTE.length],
      createdAt: row.createdAt || '',
    };
  }

  function normalizeRecord(row) {
    if (!row || !row.objectId) return null;
    if (typeof row.taskId !== 'string' || !row.taskId) return null;
    var date = validDateStr(row.date);
    if (!date) return null;
    return {
      id: row.objectId,
      taskId: row.taskId,
      date: date,
      time: validTime(row.time) ? row.time : new Date().toISOString(),
      checked: row.checked === true,
      note: typeof row.note === 'string' ? row.note.slice(0, NOTE_MAX) : '',
    };
  }

  function loadData() {
    state.loading = true;
    state.loadError = '';
    setSync('loading', '连接中…');
    return Promise.all([fetchAll(BMOB.tasks), fetchAll(BMOB.records)]).then(function (res) {
      var tRows = res[0];
      var rRows = res[1];
      state.tasks = [];
      tRows.forEach(function (row, i) {
        var t = normalizeTask(row, i);
        if (t) state.tasks.push(t);
      });
      state.records = {};
      rRows.forEach(function (row) {
        var rec = normalizeRecord(row);
        if (rec) state.records[recKey(rec.taskId, rec.date)] = rec;
      });
      state.loading = false;
      setSync('ready', '已同步');
      renderAll();
    }).catch(function (err) {
      console.error('工作台数据加载失败', err);
      state.loading = false;
      state.loadError = (err && err.message) || '加载失败';
      setSync('error', '连接失败');
      renderAll();
    });
  }

  function upsertTask(payload, id) {
    if (id) {
      return bmob('PUT', '/classes/' + BMOB.tasks + '/' + id, payload).then(function () {
        return id;
      });
    }
    return bmob('POST', '/classes/' + BMOB.tasks, payload).then(function (r) {
      return r.objectId;
    });
  }

  function upsertRecord(rec) {
    var payload = {
      taskId: rec.taskId,
      date: rec.date,
      time: rec.time,
      checked: !!rec.checked,
      note: rec.note || '',
    };
    if (rec.id) {
      return bmob('PUT', '/classes/' + BMOB.records + '/' + rec.id, payload).then(function () {
        return rec.id;
      });
    }
    var where = encodeURIComponent(JSON.stringify({ taskId: rec.taskId, date: rec.date }));
    return bmob('GET', '/classes/' + BMOB.records + '?where=' + where + '&limit=1').then(function (r) {
      var hit = r.results && r.results[0];
      if (hit) {
        return bmob('PUT', '/classes/' + BMOB.records + '/' + hit.objectId, payload).then(function () {
          return hit.objectId;
        });
      }
      return bmob('POST', '/classes/' + BMOB.records, payload).then(function (res) {
        return res.objectId;
      });
    });
  }

  function deleteRecordById(id) {
    return bmob('DELETE', '/classes/' + BMOB.records + '/' + id);
  }

  /* ---------- 数据读取辅助 ---------- */
  function findTask(id) {
    for (var i = 0; i < state.tasks.length; i++) {
      if (state.tasks[i].id === id) return state.tasks[i];
    }
    return null;
  }

  function recordFor(taskId, date) {
    return state.records[recKey(taskId, date)] || null;
  }

  function taskCoversDate(task, date) {
    return task.startDate <= date && date <= task.endDate;
  }

  function taskPhase(task) {
    var today = todayKey();
    if (today < task.startDate) return 'upcoming';
    if (today > task.endDate) return 'ended';
    return 'active';
  }

  function taskCheckedDays(taskId) {
    var n = 0;
    Object.keys(state.records).forEach(function (k) {
      var r = state.records[k];
      if (r.taskId === taskId && r.checked) n++;
    });
    return n;
  }

  function checkedTasksOn(date) {
    var out = [];
    state.tasks.forEach(function (t) {
      var r = recordFor(t.id, date);
      if (r && r.checked) out.push(t);
    });
    return out;
  }

  function noteExistsOn(date) {
    return state.tasks.some(function (t) {
      var r = recordFor(t.id, date);
      return !!(r && r.note && r.note.trim());
    });
  }

  /* ---------- 密码门禁（仅写操作） ---------- */
  function requireUnlock(action) {
    if (state.unlocked) {
      action();
      return;
    }
    state.pendingAction = action;
    openPassModal();
  }

  function openPassModal() {
    els.passInput.value = '';
    els.passError.hidden = true;
    showModal('pass-modal');
    setTimeout(function () {
      try {
        els.passInput.focus();
      } catch (e) {}
    }, 60);
  }

  function closePassModal(cancelled) {
    hideModal('pass-modal');
    if (cancelled) state.pendingAction = null;
  }

  function submitPassword() {
    var value = els.passInput.value;
    if (!value) {
      showPassError('请输入密码');
      return;
    }
    sha256Hex(value).then(function (hex) {
      if (hex !== PASS_HASH) {
        showPassError('密码不正确');
        return;
      }
      state.unlocked = true;
      try {
        sessionStorage.setItem(UNLOCK_KEY, '1');
      } catch (e) {}
      hideModal('pass-modal');
      var action = state.pendingAction;
      state.pendingAction = null;
      if (action) action();
    }).catch(function (err) {
      showPassError((err && err.message) || '密码验证失败');
    });
  }

  function showPassError(msg) {
    els.passError.textContent = msg;
    els.passError.hidden = false;
    els.passInput.select();
  }

  /* ---------- 确认框 ---------- */
  function askConfirm(text) {
    return new Promise(function (resolve) {
      confirmResolve = resolve;
      els.confirmText.textContent = text;
      showModal('confirm-modal');
    });
  }

  function finishConfirm(value) {
    hideModal('confirm-modal');
    if (confirmResolve) {
      var r = confirmResolve;
      confirmResolve = null;
      r(value);
    }
  }

  /* ---------- 弹层 ---------- */
  function showModal(id) {
    var m = document.getElementById(id);
    if (!m) return;
    m.hidden = false;
    document.documentElement.classList.add('modal-open');
  }

  function hideModal(id) {
    var m = document.getElementById(id);
    if (m) m.hidden = true;
    if (!document.querySelector('.modal-mask:not([hidden])')) {
      document.documentElement.classList.remove('modal-open');
    }
  }

  /* ---------- 写操作：打卡 / 记录 ---------- */
  function toggleCheck(taskId, date) {
    var task = findTask(taskId);
    if (!task) return;
    if (date > todayKey()) {
      toast('还没到这一天', 'info');
      return;
    }
    if (!taskCoversDate(task, date)) {
      toast('这一天不在任务起止范围内', 'error');
      return;
    }
    var existing = recordFor(taskId, date);
    var nextChecked = !(existing && existing.checked);
    if (!nextChecked && existing && !(existing.note && existing.note.trim())) {
      deleteRecordById(existing.id).then(function () {
        delete state.records[recKey(taskId, date)];
        renderAll();
        toast('已取消打卡', 'info');
      }).catch(function (err) {
        toast('操作失败：' + ((err && err.message) || '请重试'), 'error');
      });
      return;
    }
    var rec = {
      id: existing ? existing.id : '',
      taskId: taskId,
      date: date,
      time: nextChecked ? new Date().toISOString() : (existing && existing.time) || new Date().toISOString(),
      checked: nextChecked,
      note: existing ? existing.note || '' : '',
    };
    upsertRecord(rec).then(function (id) {
      rec.id = id;
      state.records[recKey(taskId, date)] = rec;
      renderAll();
      toast(nextChecked ? (date < todayKey() ? '补打卡成功' : '打卡成功') : '已取消打卡', nextChecked ? 'ok' : 'info');
    }).catch(function (err) {
      toast('操作失败：' + ((err && err.message) || '请重试'), 'error');
    });
  }

  function saveNote(taskId, date, value) {
    var task = findTask(taskId);
    if (!task) return;
    if (date > todayKey()) return;
    var note = String(value || '').trim().slice(0, NOTE_MAX);
    var existing = recordFor(taskId, date);
    if (existing && existing.note === note) {
      toast('记录没有变化', 'info');
      return;
    }
    if (!existing && !note) {
      toast('还没有写记录', 'info');
      return;
    }
    if (existing && !existing.checked && !note) {
      deleteRecordById(existing.id).then(function () {
        delete state.records[recKey(taskId, date)];
        renderAll();
        toast('记录已清空', 'info');
      }).catch(function (err) {
        toast('保存失败：' + ((err && err.message) || '请重试'), 'error');
      });
      return;
    }
    var rec = {
      id: existing ? existing.id : '',
      taskId: taskId,
      date: date,
      time: existing ? existing.time : new Date().toISOString(),
      checked: existing ? existing.checked : false,
      note: note,
    };
    upsertRecord(rec).then(function (id) {
      rec.id = id;
      state.records[recKey(taskId, date)] = rec;
      renderAll();
      toast('记录已保存', 'ok');
    }).catch(function (err) {
      toast('保存失败：' + ((err && err.message) || '请重试'), 'error');
    });
  }

  /* ---------- 写操作：任务 CRUD ---------- */
  function openTaskModal(taskId) {
    var task = taskId ? findTask(taskId) : null;
    state.editingTaskId = task ? task.id : null;
    els.taskModalTitle.textContent = task ? '编辑任务' : '新建任务';
    els.taskId.value = task ? task.id : '';
    els.taskContent.value = task ? task.content : '';
    var today = todayKey();
    els.taskStart.value = task ? task.startDate : today;
    els.taskEnd.value = task ? task.endDate : addDays(today, 30);
    state.pickedColor = task ? task.color : PALETTE[state.tasks.length % PALETTE.length];
    els.taskError.hidden = true;
    renderColorPicker();
    renderTaskPreview();
    showModal('task-modal');
    setTimeout(function () {
      try {
        els.taskContent.focus();
      } catch (e) {}
    }, 60);
  }

  function renderColorPicker() {
    els.colorPicker.innerHTML = PALETTE.map(function (c) {
      var on = c.toLowerCase() === String(state.pickedColor).toLowerCase();
      return '<button type="button" class="color-dot' + (on ? ' is-active' : '') + '" style="--c:' + c + '" data-color="' + c + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="颜色 ' + c + '"></button>';
    }).join('');
  }

  function renderTaskPreview() {
    var src = els.taskContent.value.trim();
    els.taskPreview.innerHTML = src ? mdToHtml(src) : '<p class="preview-empty">在左侧输入 Markdown，这里会实时预览。</p>';
  }

  function submitTaskForm() {
    var content = els.taskContent.value.trim();
    var startDate = validDateStr(els.taskStart.value);
    var endDate = validDateStr(els.taskEnd.value);
    if (!content) {
      showTaskError('任务内容不能为空');
      return;
    }
    if (!startDate || !endDate) {
      showTaskError('请填写开始日期和结束日期');
      return;
    }
    if (endDate < startDate) {
      showTaskError('结束日期不能早于开始日期');
      return;
    }
    var payload = {
      content: content.slice(0, 4000),
      startDate: startDate,
      endDate: endDate,
      color: state.pickedColor,
    };
    var editingId = els.taskId.value || '';
    upsertTask(payload, editingId).then(function (id) {
      if (editingId) {
        var found = findTask(editingId);
        if (found) {
          found.content = payload.content;
          found.startDate = payload.startDate;
          found.endDate = payload.endDate;
          found.color = payload.color;
        }
        toast('任务已更新', 'ok');
      } else {
        state.tasks.push({
          id: id,
          content: payload.content,
          startDate: payload.startDate,
          endDate: payload.endDate,
          color: payload.color,
          createdAt: new Date().toISOString(),
        });
        toast('任务已创建', 'ok');
      }
      hideModal('task-modal');
      renderAll();
    }).catch(function (err) {
      showTaskError('保存失败：' + ((err && err.message) || '请重试'));
    });
  }

  function showTaskError(msg) {
    els.taskError.textContent = msg;
    els.taskError.hidden = false;
  }

  function deleteTask(taskId) {
    var task = findTask(taskId);
    if (!task) return;
    askConfirm('删除任务「' + stripMd(task.content).slice(0, 24) + '」会同时删除它的全部打卡记录，确定吗？').then(function (ok) {
      if (!ok) return;
      var related = Object.keys(state.records).filter(function (k) {
        return state.records[k].taskId === taskId;
      }).map(function (k) {
        return state.records[k];
      });
      var chain = Promise.resolve();
      related.forEach(function (r) {
        chain = chain.then(function () {
          return deleteRecordById(r.id).catch(function () {});
        });
      });
      chain.then(function () {
        return bmob('DELETE', '/classes/' + BMOB.tasks + '/' + taskId);
      }).then(function () {
        state.tasks = state.tasks.filter(function (t) {
          return t.id !== taskId;
        });
        Object.keys(state.records).forEach(function (k) {
          if (state.records[k].taskId === taskId) delete state.records[k];
        });
        renderAll();
        toast('任务已删除', 'ok');
      }).catch(function (err) {
        toast('删除失败：' + ((err && err.message) || '请重试'), 'error');
      });
    });
  }

  /* ---------- 备份导出 / 导入 ---------- */
  function exportBackup() {
    var ids = {};
    state.tasks.forEach(function (t) {
      ids[t.id] = true;
    });
    var data = {
      app: 'liangmo-workbench',
      version: 2,
      exportedAt: new Date().toISOString(),
      tasks: state.tasks.map(function (t) {
        return { key: t.id, content: t.content, startDate: t.startDate, endDate: t.endDate, color: t.color };
      }),
      records: Object.keys(state.records).map(function (k) {
        return state.records[k];
      }).filter(function (r) {
        return ids[r.taskId];
      }).map(function (r) {
        return { taskKey: r.taskId, date: r.date, time: r.time, checked: !!r.checked, note: r.note || '' };
      }),
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'workbench-backup-' + todayKey() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    toast('备份已导出', 'ok');
  }

  function parseBackup(raw) {
    var data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      throw new Error('不是有效的 JSON 文件');
    }
    if (!data || typeof data !== 'object') throw new Error('备份文件格式不正确');
    var rawTasks = Array.isArray(data.tasks) ? data.tasks : [];
    var rawRecords = Array.isArray(data.records) ? data.records : [];
    if (!rawTasks.length && !rawRecords.length) throw new Error('备份文件里没有数据');
    var tasks = [];
    rawTasks.forEach(function (t, i) {
      if (!t || typeof t !== 'object') return;
      var content = typeof t.content === 'string' ? t.content.trim() : '';
      var startDate = validDateStr(t.startDate);
      var endDate = validDateStr(t.endDate);
      if (!content) throw new Error('第 ' + (i + 1) + ' 个任务缺少内容');
      if (!startDate || !endDate || endDate < startDate) throw new Error('第 ' + (i + 1) + ' 个任务日期范围无效');
      tasks.push({
        key: String(t.key != null ? t.key : t.id != null ? t.id : 't' + (i + 1)),
        content: content.slice(0, 4000),
        startDate: startDate,
        endDate: endDate,
        color: validColor(t.color) || PALETTE[i % PALETTE.length],
      });
    });
    var keys = {};
    tasks.forEach(function (t) {
      keys[t.key] = true;
    });
    var records = [];
    rawRecords.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var key = String(r.taskKey != null ? r.taskKey : r.taskId != null ? r.taskId : '');
      var date = validDateStr(r.date);
      if (!key || !date || !keys[key]) return;
      records.push({
        taskKey: key,
        date: date,
        time: validTime(r.time) ? r.time : new Date().toISOString(),
        checked: r.checked === true,
        note: typeof r.note === 'string' ? r.note.slice(0, NOTE_MAX) : '',
      });
    });
    return { tasks: tasks, records: records };
  }

  function importData(data) {
    setSync('loading', '导入中…');
    function deleteAll(table, rows) {
      var chain = Promise.resolve();
      rows.forEach(function (row) {
        chain = chain.then(function () {
          return bmob('DELETE', '/classes/' + table + '/' + row.objectId).catch(function () {});
        });
      });
      return chain;
    }
    return Promise.all([fetchAll(BMOB.tasks), fetchAll(BMOB.records)]).then(function (res) {
      return deleteAll(BMOB.records, res[1]).then(function () {
        return deleteAll(BMOB.tasks, res[0]);
      });
    }).then(function () {
      var map = {};
      var chain = Promise.resolve();
      data.tasks.forEach(function (t) {
        chain = chain.then(function () {
          return bmob('POST', '/classes/' + BMOB.tasks, {
            content: t.content,
            startDate: t.startDate,
            endDate: t.endDate,
            color: t.color,
          }).then(function (r) {
            map[t.key] = r.objectId;
          });
        });
      });
      data.records.forEach(function (r) {
        chain = chain.then(function () {
          var tid = map[r.taskKey];
          if (!tid) return null;
          return bmob('POST', '/classes/' + BMOB.records, {
            taskId: tid,
            date: r.date,
            time: r.time,
            checked: !!r.checked,
            note: r.note || '',
          });
        });
      });
      return chain;
    }).then(function () {
      return loadData().then(function () {
        toast('备份已导入', 'ok');
      });
    }).catch(function (err) {
      console.error('导入失败', err);
      toast('导入失败：' + ((err && err.message) || '请重试'), 'error');
      loadData();
    });
  }

  function onImportFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try {
        parsed = parseBackup(String(reader.result || ''));
      } catch (err) {
        toast(err.message || '备份文件无效', 'error');
        return;
      }
      requireUnlock(function () {
        askConfirm('导入会覆盖云端现有的任务和打卡记录（' + parsed.tasks.length + ' 个任务 / ' + parsed.records.length + ' 条记录），确定继续吗？').then(function (ok) {
          if (ok) importData(parsed);
        });
      });
    };
    reader.readAsText(file);
  }

  /* ---------- 状态 / 提示 ---------- */
  function setSync(mode, text) {
    if (!els.syncLine) return;
    els.syncLine.classList.toggle('is-loading', mode === 'loading');
    els.syncLine.classList.toggle('is-error', mode === 'error');
    els.syncText.textContent = text || '';
  }

  function toast(message, type) {
    if (!els.toastWrap) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' is-' + type : '');
    el.textContent = message;
    els.toastWrap.appendChild(el);
    setTimeout(function () {
      el.classList.add('is-leaving');
      setTimeout(function () {
        el.remove();
      }, 260);
    }, 2200);
  }

  /* ---------- 四季主题 ----------
     季节状态唯一来源是 /js/season.js（window.LMSeason，与博客同一套粒子/点击特效）。
     工作台只负责把顶栏色点与当前季节同步，不再自己写 data-season / localStorage。 */
  function readSeason() {
    var season = 'winter';
    try {
      var saved = localStorage.getItem('lm-season');
      if (saved === null) saved = localStorage.getItem('winter-season');
      if (SEASONS.indexOf(saved) !== -1) season = saved;
    } catch (e) {}
    return season;
  }

  function syncSeasonDots(season) {
    if (SEASONS.indexOf(season) === -1) season = 'winter';
    Array.prototype.forEach.call(document.querySelectorAll('#season-dots .season-dot'), function (btn) {
      var on = btn.dataset.season === season;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* 切换季节：交给 season.js 统一处理（写 localStorage、刷新粒子、派发 lm:season） */
  function applySeason(season) {
    if (SEASONS.indexOf(season) === -1) season = 'winter';
    if (window.LMSeason) {
      window.LMSeason.set(season);
      return;
    }
    document.documentElement.dataset.season = season;
    try { localStorage.setItem('lm-season', season); } catch (e) {}
    syncSeasonDots(season);
  }

  /* season.js 切换季节（含自动轮换 / 手动 set）后同步色点 */
  document.addEventListener('lm:season', function (e) {
    syncSeasonDots(e.detail && e.detail.season);
  });

  /* ---------- 渲染 ---------- */
  function renderAll() {
    renderHeaderDates();
    renderStats();
    renderCalendar();
    renderDayPanel();
    renderTaskList();
  }

  function renderHeaderDates() {
    var now = new Date();
    els.topbarDate.textContent = fmtMD(now) + ' ' + weekdayShort(now);
    els.heroDay.textContent = fmtMD(now);
    els.heroWeek.textContent = weekdayShort(now);
  }

  function renderStats() {
    var today = todayKey();
    var valid = {};
    state.tasks.forEach(function (t) {
      valid[t.id] = t;
    });
    var doneDates = {};
    Object.keys(state.records).forEach(function (k) {
      var r = state.records[k];
      if (r.checked && valid[r.taskId]) doneDates[r.date] = true;
    });
    var totalDays = Object.keys(doneDates).length;

    var cursor = today;
    if (!doneDates[cursor]) cursor = addDays(today, -1);
    var streak = 0;
    for (var i = 0; i < 3660 && doneDates[cursor]; i++) {
      streak++;
      cursor = addDays(cursor, -1);
    }

    var activeTasks = state.tasks.filter(function (t) {
      return t.startDate <= today && today <= t.endDate;
    });
    var todayDone = activeTasks.filter(function (t) {
      var r = recordFor(t.id, today);
      return !!(r && r.checked);
    }).length;

    var cards = [
      { label: '连续打卡', value: streak, unit: '天', sub: streak ? '保持节奏' : '今天开始', icon: 'i-flame' },
      { label: '累计打卡', value: totalDays, unit: '天', sub: totalDays ? '有打卡的日期' : '还没有记录', icon: 'i-calendar' },
      { label: '今日完成', value: todayDone + '/' + activeTasks.length, unit: '', sub: activeTasks.length ? '进行中的任务' : '今天没有任务', icon: 'i-target' },
      { label: '进行中任务', value: activeTasks.length, unit: '个', sub: '共 ' + state.tasks.length + ' 个任务', icon: 'i-clock' },
    ];

    els.stats.innerHTML = cards.map(function (c) {
      return '<article class="stat-card">' +
        '<div class="stat-top"><span class="stat-label">' + c.label + '</span>' +
        '<span class="stat-icon"><svg class="ic"><use href="#' + c.icon + '"/></svg></span></div>' +
        '<div class="stat-value">' + c.value + (c.unit ? '<small>' + c.unit + '</small>' : '') + '</div>' +
        '<p class="stat-sub">' + c.sub + '</p>' +
        '</article>';
    }).join('');
  }

  function renderCalendar() {
    var year = state.viewYear;
    var month = state.viewMonth;
    els.calTitle.textContent = year + '年' + (month + 1) + '月';
    var first = new Date(year, month, 1);
    var offset = (first.getDay() + 6) % 7;
    var start = new Date(year, month, 1 - offset);
    var today = todayKey();
    var selected = state.selectedDate;
    var html = '';

    for (var i = 0; i < 42; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      var key = dateKey(d);
      var inMonth = d.getMonth() === month;
      var isToday = key === today;
      var isFuture = key > today;
      var isSelected = key === selected;
      var checked = checkedTasksOn(key);
      var hasNote = noteExistsOn(key);
      var dots = '';
      for (var j = 0; j < checked.length && j < 4; j++) {
        dots += '<i class="cal-dot" style="--dot-color:' + checked[j].color + '"></i>';
      }
      if (checked.length > 4) dots += '<i class="cal-more">+' + (checked.length - 4) + '</i>';

      var cls = ['cal-cell'];
      if (!inMonth) cls.push('is-out');
      if (isToday) cls.push('is-today');
      if (isFuture) cls.push('is-future');
      if (isSelected) cls.push('is-selected');
      if (checked.length) cls.push('has-done');

      var aria = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + weekdayLong(d) +
        (isToday ? ' 今天' : '') + (checked.length ? ' 已打卡' : '') + (hasNote ? ' 有记录' : '');

      html += '<button type="button" class="' + cls.join(' ') + '" data-date="' + key + '" aria-pressed="' + (isSelected ? 'true' : 'false') + '" aria-label="' + aria + '">' +
        '<span class="cal-num">' + d.getDate() + '</span>' +
        (hasNote ? '<span class="cal-note" aria-hidden="true"></span>' : '') +
        '<span class="cal-dots" aria-hidden="true">' + dots + '</span>' +
        '</button>';
    }
    els.calGrid.innerHTML = html;
  }

  function renderDayPanel() {
    var selected = state.selectedDate;
    var today = todayKey();
    var isToday = selected === today;
    var isFuture = selected > today;
    var isPast = selected < today;
    var d = parseDateKey(selected);

    els.dayTitle.textContent = fmtMD(d);
    els.dayWeek.textContent = weekdayLong(d);
    els.dayKicker.textContent = isToday ? 'TODAY' : isFuture ? 'UPCOMING' : 'PAST';
    els.dayTasksTitle.textContent = isToday ? '今日任务' : isPast ? '当日任务 · 可补打卡' : '当日任务';

    var entries = state.tasks.filter(function (t) {
      var r = recordFor(t.id, selected);
      return taskCoversDate(t, selected) || !!(r && (r.checked || (r.note && r.note.trim())));
    }).sort(function (a, b) {
      var pa = { active: 0, upcoming: 1, ended: 2 }[taskPhase(a)];
      var pb = { active: 0, upcoming: 1, ended: 2 }[taskPhase(b)];
      if (pa !== pb) return pa - pb;
      return a.startDate.localeCompare(b.startDate) || String(a.createdAt).localeCompare(String(b.createdAt));
    });

    var doneCount = entries.filter(function (t) {
      var r = recordFor(t.id, selected);
      return !!(r && r.checked);
    }).length;
    els.dayTasksCount.textContent = doneCount + ' / ' + entries.length;

    var chip = els.dayChip;
    chip.className = 'status-chip';
    if (isFuture) {
      chip.textContent = '未到日期';
      chip.classList.add('is-future');
    } else if (doneCount > 0) {
      chip.textContent = doneCount === entries.length && entries.length ? '全部完成' : '已打卡 ' + doneCount + '/' + entries.length;
      chip.classList.add('is-done');
    } else {
      chip.textContent = '未打卡';
      chip.classList.add(isToday ? 'is-pending' : 'is-muted');
    }

    if (state.loading) {
      els.dayTasks.innerHTML = '<div class="day-empty"><p>正在读取数据…</p></div>';
      return;
    }
    if (state.loadError) {
      els.dayTasks.innerHTML = '<div class="day-empty"><p>云端数据暂时无法读取</p><button type="button" class="btn btn-ghost btn-sm" data-action="retry">重试</button></div>';
      return;
    }
    if (!entries.length) {
      els.dayTasks.innerHTML = '<div class="day-empty"><p>' + (isFuture ? '这一天还没有安排的任务。' : '这一天没有任务记录。') + '</p></div>';
      return;
    }

    els.dayTasks.innerHTML = entries.map(function (t) {
      var rec = recordFor(t.id, selected);
      var checked = !!(rec && rec.checked);
      var stateLabel;
      if (checked) stateLabel = (rec.time ? fmtTime(rec.time) + ' ' : '') + '已打卡';
      else if (isFuture) stateLabel = '未到日期';
      else stateLabel = isPast ? '未打卡 · 可补卡' : '未打卡';
      var btnTitle = isFuture ? '还没到这一天' : checked ? '点击取消打卡' : (isPast ? '点击补打卡' : '点击打卡');
      var ariaTask = stripMd(t.content).slice(0, 24) || '任务';
      return '<article class="day-task' + (checked ? ' is-checked' : '') + (isFuture ? ' is-future' : '') + '" style="--task-color:' + t.color + '" data-task-id="' + escHtml(t.id) + '">' +
        '<button type="button" class="check-btn" data-action="toggle" data-task-id="' + escHtml(t.id) + '" aria-pressed="' + (checked ? 'true' : 'false') + '" aria-label="' + (checked ? '取消打卡' : '打卡') + '：' + escHtml(ariaTask) + '" title="' + btnTitle + '"' + (isFuture ? ' disabled' : '') + '>' +
        '<svg class="ic"><use href="#i-check"/></svg>' +
        '</button>' +
        '<div class="day-task-main">' +
        '<div class="day-task-top">' +
        '<div class="md-body">' + mdToHtml(t.content) + '</div>' +
        '<span class="day-task-state">' + stateLabel + '</span>' +
        '</div>' +
        '<div class="day-task-note">' +
        '<textarea class="note-input" data-task-id="' + escHtml(t.id) + '" rows="1" maxlength="' + NOTE_MAX + '" placeholder="' + (isFuture ? '还没到这一天' : '写一句今天的记录…') + '"' + (isFuture ? ' disabled' : '') + '>' + escHtml(rec ? rec.note : '') + '</textarea>' +
        '<button type="button" class="btn btn-mini note-save" data-action="save-note" data-task-id="' + escHtml(t.id) + '" disabled>保存</button>' +
        '</div>' +
        '</div>' +
        '</article>';
    }).join('');

    Array.prototype.forEach.call(els.dayTasks.querySelectorAll('.note-input'), autoGrow);
  }

  function autoGrow(el) {
    if (!el || el.tagName !== 'TEXTAREA') return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 2, 180) + 'px';
  }

  function renderTaskList() {
    if (state.loading) {
      els.taskList.innerHTML = '<div class="empty-state"><p>正在读取云端任务…</p></div>';
      return;
    }
    if (state.loadError) {
      els.taskList.innerHTML = '<div class="empty-state"><h3>加载失败</h3><p>' + escHtml(state.loadError) + '</p><button type="button" class="btn btn-ghost btn-sm" data-action="retry">重新加载</button></div>';
      return;
    }
    if (!state.tasks.length) {
      els.taskList.innerHTML = '<div class="empty-state"><span class="empty-icon"><svg class="ic"><use href="#i-calendar"/></svg></span><h3>还没有任务</h3><p>点击右上角「新建任务」，用 Markdown 写下想坚持的事。</p></div>';
      return;
    }
    var rank = { active: 0, upcoming: 1, ended: 2 };
    var sorted = state.tasks.slice().sort(function (a, b) {
      var pa = rank[taskPhase(a)];
      var pb = rank[taskPhase(b)];
      if (pa !== pb) return pa - pb;
      return a.startDate.localeCompare(b.startDate) || String(a.createdAt).localeCompare(String(b.createdAt));
    });
    els.taskList.innerHTML = sorted.map(function (t) {
      var phase = taskPhase(t);
      var phaseLabel = phase === 'active' ? '进行中' : phase === 'upcoming' ? '未开始' : '已结束';
      var done = taskCheckedDays(t.id);
      var total = daysBetween(t.startDate, t.endDate);
      var pct = Math.max(0, Math.min(100, Math.round((done / total) * 100)));
      return '<article class="task-card" style="--task-color:' + t.color + '" data-id="' + escHtml(t.id) + '">' +
        '<div class="task-card-head">' +
        '<span class="phase-pill is-' + phase + '">' + phaseLabel + '</span>' +
        '<div class="task-actions">' +
        '<button type="button" class="icon-btn soft" data-action="edit-task" data-task-id="' + escHtml(t.id) + '" aria-label="编辑任务" title="编辑"><svg class="ic"><use href="#i-edit"/></svg></button>' +
        '<button type="button" class="icon-btn soft is-danger" data-action="delete-task" data-task-id="' + escHtml(t.id) + '" aria-label="删除任务" title="删除"><svg class="ic"><use href="#i-trash"/></svg></button>' +
        '</div>' +
        '</div>' +
        '<div class="md-body task-md">' + mdToHtml(t.content) + '</div>' +
        '<footer class="task-card-foot">' +
        '<span class="task-range"><svg class="ic"><use href="#i-clock"/></svg>' + t.startDate + ' → ' + t.endDate + '</span>' +
        '<div class="task-progress"><div class="task-progress-bar"><i style="width:' + pct + '%"></i></div><span>已打卡 <strong>' + done + '</strong> / ' + total + ' 天</span></div>' +
        '</footer>' +
        '</article>';
    }).join('');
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
    var h = (location.hash || '').toLowerCase();
    return h.indexOf('diangongxue') !== -1 ? 'diangongxue' : 'checkin';
  }

  function switchSection(name, updateHash) {
    var valid = name === 'diangongxue' ? 'diangongxue' : 'checkin';
    Array.prototype.forEach.call(els.navItems, function (btn) {
      var on = btn.dataset.section === valid;
      btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    if (els.viewCheckin) els.viewCheckin.hidden = valid !== 'checkin';
    if (els.viewDiangongxue) els.viewDiangongxue.hidden = valid !== 'diangongxue';
    closeSidebar();
    if (updateHash !== false) {
      try {
        var nextHash = valid === 'diangongxue' ? '#diangongxue' : '#/';
        if (location.hash !== nextHash) history.replaceState(null, '', nextHash);
      } catch (e) {}
    }
    try {
      window.scrollTo(0, 0);
    } catch (e) {}
  }

  /* ---------- 初始化与事件 ---------- */
  function cacheEls() {
    els.app = document.getElementById('app');
    els.sidebarToggle = document.getElementById('sidebar-toggle');
    els.sidebarMask = document.getElementById('sidebar-mask');
    els.topbarDate = document.getElementById('topbar-date');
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
    els.taskList = document.getElementById('task-list');
    els.syncLine = document.getElementById('sync-line');
    els.syncText = document.getElementById('sync-text');
    els.toastWrap = document.getElementById('toast-wrap');
    els.viewCheckin = document.getElementById('view-checkin');
    els.viewDiangongxue = document.getElementById('view-diangongxue');
    els.navItems = document.querySelectorAll('.side-nav .nav-item[data-section]');
    els.exportBtn = document.getElementById('export-btn');
    els.importBtn = document.getElementById('import-btn');
    els.importFile = document.getElementById('import-file');
    els.newTaskBtn = document.getElementById('new-task-btn');
    els.passForm = document.getElementById('pass-form');
    els.passInput = document.getElementById('pass-input');
    els.passError = document.getElementById('pass-error');
    els.taskForm = document.getElementById('task-form');
    els.taskModalTitle = document.getElementById('task-modal-title');
    els.taskId = document.getElementById('task-id');
    els.taskContent = document.getElementById('task-content');
    els.taskPreview = document.getElementById('task-preview');
    els.taskStart = document.getElementById('task-start');
    els.taskEnd = document.getElementById('task-end');
    els.taskError = document.getElementById('task-error');
    els.colorPicker = document.getElementById('color-picker');
    els.confirmText = document.getElementById('confirm-text');
    els.confirmOk = document.getElementById('confirm-ok');
  }

  function bindEvents() {
    els.sidebarToggle.addEventListener('click', openSidebar);
    els.sidebarMask.addEventListener('click', closeSidebar);

    Array.prototype.forEach.call(els.navItems, function (btn) {
      btn.addEventListener('click', function () {
        switchSection(btn.dataset.section, true);
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll('#season-dots .season-dot'), function (btn) {
      btn.addEventListener('click', function () {
        applySeason(btn.dataset.season);
      });
    });

    els.syncLine.addEventListener('click', function () {
      loadData();
    });

    els.calPrev.addEventListener('click', function () {
      var d = new Date(state.viewYear, state.viewMonth - 1, 1);
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
    });
    els.calNext.addEventListener('click', function () {
      var d = new Date(state.viewYear, state.viewMonth + 1, 1);
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
    });
    els.calToday.addEventListener('click', function () {
      var today = todayKey();
      var d = parseDateKey(today);
      state.selectedDate = today;
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
      renderDayPanel();
    });
    els.calGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('.cal-cell');
      if (!btn || !btn.dataset.date) return;
      state.selectedDate = btn.dataset.date;
      var d = parseDateKey(btn.dataset.date);
      state.viewYear = d.getFullYear();
      state.viewMonth = d.getMonth();
      renderCalendar();
      renderDayPanel();
    });

    /* 日面板：打卡 / 保存记录 / 输入态 */
    els.dayTasks.addEventListener('click', function (e) {
      var actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;
      var action = actionEl.dataset.action;
      if (action === 'retry') {
        loadData();
        return;
      }
      var taskId = actionEl.dataset.taskId;
      if (!taskId) return;
      if (action === 'toggle') {
        requireUnlock(function () {
          toggleCheck(taskId, state.selectedDate);
        });
      } else if (action === 'save-note') {
        var card = actionEl.closest('.day-task');
        var input = card ? card.querySelector('.note-input') : null;
        var val = input ? input.value : '';
        requireUnlock(function () {
          saveNote(taskId, state.selectedDate, val);
        });
      }
    });

    els.dayTasks.addEventListener('input', function (e) {
      var input = e.target.closest('.note-input');
      if (!input) return;
      autoGrow(input);
      var card = input.closest('.day-task');
      var saveBtn = card ? card.querySelector('.note-save') : null;
      if (!saveBtn) return;
      var rec = recordFor(input.dataset.taskId, state.selectedDate);
      var stored = rec ? rec.note || '' : '';
      saveBtn.disabled = input.value.trim() === stored.trim();
    });

    /* 任务列表 */
    els.taskList.addEventListener('click', function (e) {
      var actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;
      var action = actionEl.dataset.action;
      if (action === 'retry') {
        loadData();
        return;
      }
      var taskId = actionEl.dataset.taskId;
      if (!taskId) return;
      if (action === 'edit-task') {
        requireUnlock(function () {
          openTaskModal(taskId);
        });
      } else if (action === 'delete-task') {
        requireUnlock(function () {
          deleteTask(taskId);
        });
      }
    });

    els.newTaskBtn.addEventListener('click', function () {
      requireUnlock(function () {
        openTaskModal(null);
      });
    });

    /* 任务编辑弹层 */
    els.taskContent.addEventListener('input', renderTaskPreview);
    els.colorPicker.addEventListener('click', function (e) {
      var dot = e.target.closest('.color-dot');
      if (!dot) return;
      state.pickedColor = dot.dataset.color;
      renderColorPicker();
    });
    els.taskForm.addEventListener('submit', function (e) {
      e.preventDefault();
      submitTaskForm();
    });

    /* 密码弹层 */
    els.passForm.addEventListener('submit', function (e) {
      e.preventDefault();
      submitPassword();
    });

    /* 确认框 */
    els.confirmOk.addEventListener('click', function () {
      finishConfirm(true);
    });

    /* 通用关闭按钮 / 遮罩点击 */
    document.addEventListener('click', function (e) {
      var closer = e.target.closest('[data-close]');
      if (closer) {
        var id = closer.dataset.close;
        if (id === 'confirm-modal') finishConfirm(false);
        else if (id === 'pass-modal') closePassModal(true);
        else hideModal(id);
        return;
      }
      if (e.target.classList && e.target.classList.contains('modal-mask')) {
        var mid = e.target.id;
        if (mid === 'confirm-modal') finishConfirm(false);
        else if (mid === 'pass-modal') closePassModal(true);
        else hideModal(mid);
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var open = document.querySelector('.modal-mask:not([hidden])');
      if (open) {
        if (open.id === 'confirm-modal') finishConfirm(false);
        else if (open.id === 'pass-modal') closePassModal(true);
        else hideModal(open.id);
        return;
      }
      if (els.app.classList.contains('side-open')) closeSidebar();
    });

    /* 备份 */
    els.exportBtn.addEventListener('click', exportBackup);
    els.importBtn.addEventListener('click', function () {
      els.importFile.value = '';
      els.importFile.click();
    });
    els.importFile.addEventListener('change', function () {
      var file = els.importFile.files && els.importFile.files[0];
      onImportFile(file);
    });

    window.addEventListener('hashchange', function () {
      switchSection(currentSectionFromHash(), false);
    });
  }

  function init() {
    cacheEls();
    state.unlocked = (function () {
      try {
        return sessionStorage.getItem(UNLOCK_KEY) === '1';
      } catch (e) {
        return false;
      }
    })();
    if (window.LMSeason) {
      syncSeasonDots(window.LMSeason.get());
    } else {
      applySeason(readSeason());
    }
    var today = todayKey();
    var d = parseDateKey(today);
    state.selectedDate = today;
    state.viewYear = d.getFullYear();
    state.viewMonth = d.getMonth();
    bindEvents();
    renderAll();
    switchSection(currentSectionFromHash(), false);
    loadData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
