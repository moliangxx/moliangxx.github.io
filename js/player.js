/* ============================================================
   LiangMo 小窝 · 悬浮音乐播放器（#player + #player-lyrics）
   内核：APlayer 1.10.1（由 _config.butterfly.yml 的 inject 引入）
   歌单：Meting API（网易云公开接口，返回 name/artist/url/pic/lrc）
   本文件只负责固定小条容器、自有播放按钮与歌词同步；
   APlayer 仅作音频内核，挂在一个 1px 的隐藏容器里，
   不渲染它的大面板和播放列表。
   容器挂在 body 下（不在 #body-wrap 内），pjax 切页不会替换它，
   因此播放可以跨页面继续。
   ============================================================ */
(function () {
  'use strict';

  var PLAYLIST_API = 'https://api.injahow.cn/meting/?server=netease&type=playlist&id=3778678';
  var MAX_TRACKS = 80;
  var LRC_KEY = 'player-lrc';
  var POS_KEY = 'player-pos';
  var COLLAPSE_MS = 5000;

  var root = null;
  var aplayer = null;
  var loading = false;
  var apTries = 0;
  var pendingPlay = false;

  var lyricsEl = null;
  var lyricsEnabled = true;
  var lrcLines = [];
  var lrcIndex = -1;
  var lrcToken = 0;
  var lrcTrackIndex = -1;

  var collapseTimer = null;
  var dragState = null;
  var suppressClick = false;

  /* ---------------- 容器 ---------------- */
  function build() {
    if (root) return;

    root = document.createElement('div');
    root.id = 'player';
    root.className = 'player';
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', '悬浮音乐播放器');
    root.innerHTML =
      /* 圆形本体：未展开时唯一可见元素，点击展开 */
      '<button class="player-orb" type="button" aria-label="展开播放器" title="展开播放器">' +
      '  <svg viewBox="0 0 24 24" aria-hidden="true">' +
      '    <path d="M9 17.5V6.6l10-2.2v10.9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>' +
      '    <ellipse cx="6.6" cy="17.7" rx="2.9" ry="2.3" fill="currentColor" transform="rotate(-18 6.6 17.7)"/>' +
      '    <ellipse cx="16.6" cy="15.5" rx="2.9" ry="2.3" fill="currentColor" transform="rotate(-18 16.6 15.5)"/>' +
      '  </svg>' +
      '</button>' +
      '<div class="player-body">' +
      '  <span class="player-disc" aria-hidden="true"><span class="player-disc-art"></span></span>' +
      '  <button class="player-btn player-prev" type="button" aria-label="上一首" title="上一首">' +
      '    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M19 6.2v11.6L9.8 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>' +
      '  </button>' +
      '  <button class="player-btn player-toggle" type="button" aria-label="播放" title="播放">' +
      '    <svg class="player-icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>' +
      '    <svg class="player-icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5h3v13H8zM13.5 5.5h3v13h-3z" fill="currentColor"/></svg>' +
      '  </button>' +
      '  <button class="player-btn player-next" type="button" aria-label="下一首" title="下一首">' +
      '    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5v14M5 6.2v11.6L14.2 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>' +
      '  </button>' +
      '  <span class="player-track"><span class="player-title">四季电台</span></span>' +
      '  <button class="player-btn player-lrc is-on" type="button" aria-label="隐藏歌词" title="隐藏歌词">词</button>' +
      '</div>' +
      '<div class="player-engine" aria-hidden="true"><div id="player-aplayer"></div></div>';

    document.body.appendChild(root);
    buildLyrics();
    restorePosition();
    bindControls();
    bindShell();
    /* 默认收起为圆形 */
    root.classList.add('is-collapsed');
  }

  function buildLyrics() {
    if (lyricsEl) return;
    lyricsEl = document.createElement('div');
    lyricsEl.id = 'player-lyrics';
    lyricsEl.setAttribute('aria-hidden', 'true');
    lyricsEl.innerHTML = '<p class="player-lyrics__cur"></p><p class="player-lyrics__next"></p>';
    document.body.appendChild(lyricsEl);
  }

  /* ---------------- 歌词 ---------------- */
  function parseLrc(text) {
    var lines = [];
    var re = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

    String(text || '').split(/\r?\n/).forEach(function (line) {
      var times = [];
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(line))) {
        var ms = m[3] ? parseInt((m[3] + '00').slice(0, 3), 10) : 0;
        times.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + ms / 1000);
      }
      var content = line.replace(/\[[^\]]*\]/g, '').trim();
      if (!times.length || !content) return;
      times.forEach(function (t) {
        lines.push({ t: t, text: content });
      });
    });

    lines.sort(function (a, b) { return a.t - b.t; });
    return lines;
  }

  function currentItem() {
    if (!aplayer || !aplayer.list) return null;
    return aplayer.list.audios[aplayer.list.index] || null;
  }

  function currentTime() {
    return aplayer && aplayer.audio ? aplayer.audio.currentTime || 0 : 0;
  }

  function renderLyrics(cur, next) {
    if (!lyricsEl) return;
    lyricsEl.querySelector('.player-lyrics__cur').textContent = cur || '';
    lyricsEl.querySelector('.player-lyrics__next').textContent = next || '';
    var show = !!cur && lyricsEnabled && root.classList.contains('is-playing');
    lyricsEl.classList.toggle('is-on', show);
  }

  function hideLyrics() {
    if (lyricsEl) lyricsEl.classList.remove('is-on');
  }

  function updateLyrics(time, force) {
    if (!lyricsEnabled || !lyricsEl || !root.classList.contains('is-playing') || !lrcLines.length) {
      hideLyrics();
      return;
    }

    var idx = -1;
    for (var i = 0; i < lrcLines.length; i++) {
      if (time >= lrcLines[i].t - 0.25) idx = i;
      else break;
    }

    if (idx === lrcIndex && !force) return;
    lrcIndex = idx;

    var cur = idx >= 0 ? lrcLines[idx].text : '';
    var next = idx + 1 < lrcLines.length ? lrcLines[idx + 1].text : '';
    renderLyrics(cur, next);
  }

  function loadLyrics(item) {
    lrcLines = [];
    lrcIndex = -1;
    hideLyrics();

    if (!item || !item.lrc) return;

    var token = ++lrcToken;
    fetch(item.lrc, { credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (text) {
        if (token !== lrcToken) return;
        lrcLines = parseLrc(text);
        updateLyrics(currentTime(), true);
      })
      .catch(function () {
        if (token === lrcToken) lrcLines = [];
      });
  }

  function ensureLyrics() {
    if (!aplayer || !aplayer.list) return;
    if (lrcTrackIndex === aplayer.list.index && lrcLines.length) return;
    lrcTrackIndex = aplayer.list.index;
    loadLyrics(currentItem());
  }

  /* ---------------- 控制按钮 ---------------- */
  function bindControls() {
    var toggleBtn = root.querySelector('.player-toggle');
    var prevBtn = root.querySelector('.player-prev');
    var nextBtn = root.querySelector('.player-next');
    var lrcBtn = root.querySelector('.player-lrc');

    try {
      lyricsEnabled = localStorage.getItem(LRC_KEY) !== '0';
    } catch (err) {}

    function syncLrcBtn() {
      lrcBtn.classList.toggle('is-on', lyricsEnabled);
      lrcBtn.setAttribute('aria-label', lyricsEnabled ? '隐藏歌词' : '显示歌词');
      lrcBtn.setAttribute('title', lyricsEnabled ? '隐藏歌词' : '显示歌词');
    }

    syncLrcBtn();

    toggleBtn.addEventListener('click', function () {
      if (root.classList.contains('is-error')) {
        root.classList.remove('is-error');
        setTitle('四季电台');
        ensurePlayer(true);
        return;
      }
      if (!aplayer) {
        ensurePlayer(true);
        return;
      }
      aplayer.toggle();
    });

    prevBtn.addEventListener('click', function () {
      if (aplayer) aplayer.skipBack();
    });

    nextBtn.addEventListener('click', function () {
      if (aplayer) aplayer.skipForward();
    });

    lrcBtn.addEventListener('click', function () {
      lyricsEnabled = !lyricsEnabled;
      try { localStorage.setItem(LRC_KEY, lyricsEnabled ? '1' : '0'); } catch (err) {}
      syncLrcBtn();
      if (!lyricsEnabled) {
        hideLyrics();
      } else {
        ensureLyrics();
        updateLyrics(currentTime(), true);
      }
    });
  }

  function setTitle(text, sub) {
    if (!root) return;
    var el = root.querySelector('.player-title');
    if (!el) return;
    el.textContent = text;
    el.title = sub ? text + ' · ' + sub : text;
  }

  function syncPlayIcon(playing) {
    root.classList.toggle('is-playing', !!playing);
    var btn = root.querySelector('.player-toggle');
    if (btn) {
      btn.setAttribute('aria-label', playing ? '暂停' : '播放');
      btn.setAttribute('title', playing ? '暂停' : '播放');
    }
  }

  function updateTrack() {
    var item = currentItem();
    if (item) {
      setTitle(item.name, item.artist);
      setCover(item.cover);
    }
    ensureLyrics();
  }

  /* 展开态唱片封面：优先用歌曲封面，加载失败或缺失时回退到默认黑胶纹理 */
  function setCover(url) {
    if (!root) return;
    var art = root.querySelector('.player-disc-art');
    if (!art) return;
    art.style.backgroundImage = '';
    art.classList.remove('has-cover');
    if (!url || typeof url !== 'string') return;
    var probe = new Image();
    probe.onload = function () {
      art.style.backgroundImage = 'url("' + url + '")';
      art.classList.add('has-cover');
    };
    probe.onerror = function () {
      art.style.backgroundImage = '';
      art.classList.remove('has-cover');
    };
    probe.src = url;
  }

  /* ---------------- 歌单与 APlayer ---------------- */
  function ensurePlayer(autoPlay) {
    if (autoPlay) pendingPlay = true;

    if (aplayer) {
      if (pendingPlay) {
        pendingPlay = false;
        aplayer.play();
      }
      return;
    }

    if (loading) return;

    if (!window.APlayer) {
      if (apTries++ > 24) {
        pendingPlay = false;
        root.classList.add('is-error');
        setTitle('播放器脚本加载失败');
        return;
      }
      setTimeout(function () { ensurePlayer(false); }, 250);
      return;
    }

    loading = true;
    root.classList.add('is-loading');
    setTitle('加载歌单…');

    fetch(PLAYLIST_API, { credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var tracks = normalize(data);
        if (!tracks.length) throw new Error('empty playlist');

        aplayer = new window.APlayer({
          container: root.querySelector('#player-aplayer'),
          audio: tracks,
          theme: '#f2b36d',
          lrcType: 0,
          autoplay: false,
          preload: 'none',
          loop: 'all',
          order: 'random',
          volume: 0.55,
          listFolded: true,
          listMaxHeight: '1px',
          storageName: 'player-aplayer-setting'
        });

        aplayer.on('play', function () {
          syncPlayIcon(true);
          ensureLyrics();
          updateLyrics(currentTime(), true);
        });
        aplayer.on('pause', function () {
          syncPlayIcon(false);
          hideLyrics();
        });
        aplayer.on('ended', function () {
          syncPlayIcon(false);
          hideLyrics();
        });
        aplayer.on('timeupdate', function () {
          updateLyrics(currentTime());
        });
        aplayer.on('listswitch', updateTrack);

        updateTrack();
        root.classList.remove('is-loading');
        loading = false;

        if (pendingPlay) {
          pendingPlay = false;
          aplayer.play();
        }
      })
      .catch(function (err) {
        loading = false;
        pendingPlay = false;
        root.classList.remove('is-loading');
        root.classList.add('is-error');
        setTitle(err && err.message === 'empty playlist' ? '歌单为空' : '歌单加载失败');
      });
  }

  function normalize(data) {
    if (!Array.isArray(data)) return [];
    return data.slice(0, MAX_TRACKS).filter(function (item) {
      return item && item.url && item.name;
    }).map(function (item) {
      return {
        name: item.name,
        artist: item.artist || '未知歌手',
        url: item.url,
        cover: item.pic || '',
        lrc: item.lrc || ''
      };
    });
  }

  /* ---------------- 展开 / 收起 / 拖动 ---------------- */
  function scheduleCollapse() {
    if (collapseTimer) clearTimeout(collapseTimer);
    collapseTimer = setTimeout(function () {
      collapseTimer = null;
      if (dragState) return;
      root.classList.remove('is-expanded');
      root.classList.add('is-collapsed');
    }, COLLAPSE_MS);
  }

  function expand() {
    root.classList.remove('is-collapsed');
    root.classList.add('is-expanded');
    /* 展开后胶囊变宽，立即按展开态尺寸把整个播放器拉回可视区 */
    keepInView();
    scheduleCollapse();
  }

  /* 按当前形态的目标尺寸把播放器完整钳制在视口内。
     展开态用固定尺寸而非 offsetWidth：CSS 宽度有 340ms 过渡，
     切换瞬间读 offsetWidth 仍是旧值，会算错边界。 */
  function keepInView() {
    if (!root) return;
    var expanded = root.classList.contains('is-expanded');
    var narrow = window.innerWidth <= 768;
    var w = expanded ? (narrow ? 240 : 272) : (window.innerWidth <= 900 ? 52 : 58);
    var h = expanded ? 48 : (window.innerWidth <= 900 ? 52 : 58);
    var rect = root.getBoundingClientRect();
    var x = Math.max(4, Math.min(rect.left, window.innerWidth - w - 4));
    var y = Math.max(4, Math.min(rect.top, window.innerHeight - h - 4));
    root.style.left = x + 'px';
    root.style.top = y + 'px';
    root.style.right = 'auto';
    root.style.bottom = 'auto';
  }

  function savePosition() {
    try {
      var rect = root.getBoundingClientRect();
      localStorage.setItem(POS_KEY, JSON.stringify({
        left: Math.round(rect.left),
        top: Math.round(rect.top)
      }));
    } catch (err) {}
  }

  function restorePosition() {
    var raw;
    try { raw = localStorage.getItem(POS_KEY); } catch (err) { return; }
    if (!raw) return;
    var pos;
    try { pos = JSON.parse(raw); } catch (err) { return; }
    if (!pos || typeof pos.left !== 'number' || typeof pos.top !== 'number') return;
    /* 换算成 left/top 定位，覆盖 CSS 的 right/bottom */
    root.style.left = Math.max(4, Math.min(pos.left, window.innerWidth - 56)) + 'px';
    root.style.top = Math.max(4, Math.min(pos.top, window.innerHeight - 56)) + 'px';
    root.style.right = 'auto';
    root.style.bottom = 'auto';
  }

  function clampPosition(x, y) {
    var w = root.offsetWidth || 52;
    var h = root.offsetHeight || 52;
    return {
      x: Math.max(4, Math.min(x, window.innerWidth - w - 4)),
      y: Math.max(4, Math.min(y, window.innerHeight - h - 4))
    };
  }

  function bindShell() {
    var orb = root.querySelector('.player-orb');
    if (orb) {
      orb.addEventListener('click', function (e) {
        e.stopPropagation();
        if (suppressClick) { suppressClick = false; return; }
        if (root.classList.contains('is-collapsed')) expand();
        else scheduleCollapse();
      });
    }

    /* 展开后任意按钮点击都算“有操作”，重置收起计时 */
    Array.prototype.forEach.call(root.querySelectorAll('.player-btn'), function (btn) {
      btn.addEventListener('click', function () {
        if (root.classList.contains('is-expanded')) scheduleCollapse();
      });
    });

    /* 拖动：用 pointer 事件，圆形与展开态都可拖动；按钮点击不触发拖动。
       关键：不在 pointerdown 立即 setPointerCapture，否则 click 会被重定向到
       root，圆形按钮的 click handler 收不到事件（表现为"点击不展开"）。 */
    function ensureCapture() {
      if (!dragState || dragState.captured) return;
      dragState.captured = true;
      if (root.setPointerCapture && dragState.id !== undefined) {
        try { root.setPointerCapture(dragState.id); } catch (err) {}
      }
    }

    function pointerDown(e) {
      if (e.button !== undefined && e.button !== 0) return;
      /* 圆形本体可作为拖动手柄；控制按钮不触发拖动 */
      var target = e.target;
      if (target.closest && target.closest('.player-btn')) return;
      var rect = root.getBoundingClientRect();
      dragState = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: rect.left,
        originY: rect.top,
        moved: false,
        captured: false
      };
    }

    function pointerMove(e) {
      if (!dragState || (e.pointerId !== undefined && e.pointerId !== dragState.id)) return;
      var dx = e.clientX - dragState.startX;
      var dy = e.clientY - dragState.startY;
      if (!dragState.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      if (!dragState.moved) {
        dragState.moved = true;
        root.classList.add('is-dragging');
        ensureCapture();
        if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null; }
      }
      var pos = clampPosition(dragState.originX + dx, dragState.originY + dy);
      root.style.left = pos.x + 'px';
      root.style.top = pos.y + 'px';
      root.style.right = 'auto';
      root.style.bottom = 'auto';
    }

    function pointerUp(e) {
      if (!dragState || (e.pointerId !== undefined && e.pointerId !== dragState.id)) return;
      var moved = dragState.moved;
      var captured = dragState.captured;
      dragState = null;
      root.classList.remove('is-dragging');
      if (captured && root.releasePointerCapture && e.pointerId !== undefined) {
        try { root.releasePointerCapture(e.pointerId); } catch (err) {}
      }
      if (moved) {
        suppressClick = true;
        savePosition();
        if (root.classList.contains('is-expanded')) scheduleCollapse();
        /* 拖拽后抑制紧随的 click，避免误展开/误收起 */
        setTimeout(function () { suppressClick = false; }, 0);
      }
    }

    root.addEventListener('pointerdown', pointerDown);
    root.addEventListener('pointermove', pointerMove);
    root.addEventListener('pointerup', pointerUp);
    root.addEventListener('pointercancel', pointerUp);

    /* 窗口尺寸变化时把播放器完整拉回可视区 */
    window.addEventListener('resize', keepInView);
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', boot);
      return;
    }
    build();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
