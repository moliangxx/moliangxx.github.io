/* ============================================================
   Warm Winter · 悬浮音乐播放器（固定位置 + 歌词浮层）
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
  var LRC_KEY = 'wmp-lrc';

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

  /* ---------------- 容器 ---------------- */
  function build() {
    if (root) return;

    root = document.createElement('div');
    root.id = 'wmp';
    root.className = 'wmp';
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', '悬浮音乐播放器');
    root.innerHTML =
      '<button class="wmp-btn wmp-prev" type="button" aria-label="上一首" title="上一首">' +
      '  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M19 6.2v11.6L9.8 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>' +
      '</button>' +
      '<button class="wmp-btn wmp-toggle" type="button" aria-label="播放" title="播放">' +
      '  <svg class="wmp-icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>' +
      '  <svg class="wmp-icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5h3v13H8zM13.5 5.5h3v13h-3z" fill="currentColor"/></svg>' +
      '</button>' +
      '<button class="wmp-btn wmp-next" type="button" aria-label="下一首" title="下一首">' +
      '  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5v14M5 6.2v11.6L14.2 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>' +
      '</button>' +
      '<span class="wmp-track"><span class="wmp-title">四季电台</span></span>' +
      '<button class="wmp-btn wmp-lrc is-on" type="button" aria-label="隐藏歌词" title="隐藏歌词">词</button>' +
      '<div class="wmp-engine" aria-hidden="true"><div id="wmp-aplayer"></div></div>';

    document.body.appendChild(root);
    buildLyrics();
    bindControls();
  }

  function buildLyrics() {
    if (lyricsEl) return;
    lyricsEl = document.createElement('div');
    lyricsEl.id = 'wmp-lyrics';
    lyricsEl.setAttribute('aria-hidden', 'true');
    lyricsEl.innerHTML = '<p class="wml-cur"></p><p class="wml-next"></p>';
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
    lyricsEl.querySelector('.wml-cur').textContent = cur || '';
    lyricsEl.querySelector('.wml-next').textContent = next || '';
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
    var toggleBtn = root.querySelector('.wmp-toggle');
    var prevBtn = root.querySelector('.wmp-prev');
    var nextBtn = root.querySelector('.wmp-next');
    var lrcBtn = root.querySelector('.wmp-lrc');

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
    var el = root.querySelector('.wmp-title');
    if (!el) return;
    el.textContent = text;
    el.title = sub ? text + ' · ' + sub : text;
  }

  function syncPlayIcon(playing) {
    root.classList.toggle('is-playing', !!playing);
    var btn = root.querySelector('.wmp-toggle');
    if (btn) {
      btn.setAttribute('aria-label', playing ? '暂停' : '播放');
      btn.setAttribute('title', playing ? '暂停' : '播放');
    }
  }

  function updateTrack() {
    var item = currentItem();
    if (item) setTitle(item.name, item.artist);
    ensureLyrics();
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
          container: root.querySelector('#wmp-aplayer'),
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
          storageName: 'wmp-aplayer-setting'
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
