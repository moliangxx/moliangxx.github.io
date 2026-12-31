/* ============================================================
   LiangMo 小窝 · 四季主题与交互脚本（season.js）
   依赖：Hexo Butterfly + pjax（已启用）
   与 custom.js 共存：本文件只做增量增强，不替换原有效果

   模块顺序：四季状态 → 转场 → 背景粒子 → 指针光晕 → 光标态 → 光斑跟随 →
             磁吸 → 空属性清理 → 水波纹 → 进场 → 视差 → 切换器 → 点击特效 →
             Pjax 重置 → 启动
   ============================================================ */
(function () {
  'use strict';

  var prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hasFinePointer = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var DPR = Math.min(window.devicePixelRatio || 1, 2);

  var overlay = null;
  var overlayTimer = null;
  var overlayMaxTimer = null;
  var overlayShownAt = 0;
  var overlayActive = false;
  var overlayFading = false;
  var transitionsBound = false;
  var TRANSITION_MIN_SHOW = 560;  // 遮罩至少停留时长，保证看清文案
  var TRANSITION_OUT_MS = 620;    // 与 CSS .is-out 的 560/300ms 过渡匹配
  var TRANSITION_MAX_WAIT = 2600; // 网络异常兜底，避免一直黑屏
  var particlesStarted = false;
  var cursorStateBound = false;
  var seasonClickBound = false;
  var heroScrollHandler = null;
  var revealObserver = null;
  var revealFallbackTimer = null;

  /* ---------------- 四季状态 ---------------- */
  /* shape 约定：petal 春花瓣 / dot 夏萤火 / leaf 秋枫叶 / star 冬雪。
     粒子全部由 Canvas 程序绘制，不依赖图片素材；颜色取 spark / glow。 */
  var SEASON_KEYS = ['spring', 'summer', 'autumn', 'winter'];
  var SEASON_INTERVAL = 4 * 60 * 1000; // 四分钟轮换一次
  var SEASON_META = {
    spring: {
      label: '春',
      text: '春风正把新芽吹来',
      prompts: ['春风正把新芽吹来', '花瓣落在翻开的页角', '把春天装进这一页'],
      spark: '255, 208, 222',
      glow: '255, 206, 176',
      shape: 'petal'
    },
    summer: {
      label: '夏',
      text: '萤火正在点亮夏夜',
      prompts: ['萤火正在点亮夏夜', '晚风送来蝉鸣与星光', '沿星光慢慢往前走'],
      spark: '214, 244, 196',
      glow: '255, 226, 150',
      shape: 'dot'
    },
    autumn: {
      label: '秋',
      text: '落叶正随晚风赶来',
      prompts: ['落叶正随晚风赶来', '枫色铺满归途', '把秋意折进书签'],
      spark: '255, 178, 112',
      glow: '255, 196, 120',
      shape: 'leaf'
    },
    winter: {
      label: '冬',
      text: 'LiangMo正在迎着风雪赶来',
      prompts: ['LiangMo正在迎着风雪赶来', '雪落无声，页面渐暖', '在炉火旁慢慢展开'],
      spark: '255, 250, 240',
      glow: '255, 214, 160',
      shape: 'star'
    }
  };
  /* 四季鼠标图标内联 data URI：不依赖 /img 绝对路径，file:// 与线上都能显示 */
  var SEASON_CURSOR_ICON = {
    spring: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABmUlEQVR42u3VTyiDcRzH8U2ZJ6XUkj8H5Shx2G3l4uAizWlJLVFzkRJz2eyw4xgOcxkOUtQcFE2UdnAhCUnEgfLnoJUcFNta9vP55Ts9ac9qs+2b2q9epz3b572e/dHpSqd0/us5vl8sByuYuAICICAO5mKP10KCAsTBXWB7YNXeDMZiBXSmxqXwzbzAuJSEc3BAFUeAWgT68j4+c+iq3rj0tahvQfB0Kl1Aig/0fx2tAQ9cwycktq5mUwFxV2jsKUOANJnrsB5G4A3Eb+5Nh/DuOocx0AgXGQKi0JDtuAGC6YYlT3hC9PhtwuK3DcrrMaCAF2IaER3ZBixojUOsf9n+bPkOGFU/D0P14IYjeIUXWIHKbMbNkNQY/4BuDO9QgFvrdeSHD8pyufdOjfETaJXXYHidAqYL8VUzwQONvsMeWOHn3WB4iQICBfmxwVgF1MkPY7rHMTxHAWssf0YY9lBAiCtgnAL2uQKGKOCMK6CXAm65ArooIMIV0E4BUa6ANgqQDBwBTaoAI0eAAo9E4boNCtt46eTrfAHqfspffjWUvAAAAABJRU5ErkJggg==',
    summer: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABJUlEQVR42mNgGAUUgP8PumxBeCAdcA2EB9IBN0F4eDoAaHAOEM8AYjZyHQDSCzUjhxwHgDT+B+KNuByBzwFQyzdCzZhBjgOQDcDqCKBYBgiTo5ccR6yHiX9a5GEGxK1AvAaKQWwzJH3rKbYczREgA198WRsiB7RoMxD//7La7//3raFgDGKDxEByIDUgtVA9bFRLlFDL735Z5fv/z6mk//+vZaFgkBhIDqwGqJbquQLsO6AF/y5nYFgOwyA5qCM2U9tyUJxj9Tm2kIBGhxk1HdAKimdClsMwNE20klOxXIPlbSScAUrpoMRGrANAakF6oNkU3bxrWCuwAXfAgEfBoE6EA54NB7QgGtCieEArowGvjgdDg2Rgm2SjreKh0jEZ2K7ZsAAAkpVuOraRH4MAAAAASUVORK5CYII=',
    autumn: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAACCUlEQVR42mNgGAVDGVzLsDEA4YF0wHwQHijLBYD4PRQL0MOnCcgWgfi3S1z/3yl1+Q9iozksgaohAzXwP9S386Fxf/5pV8j/Z50BIPHzULH5UDUojqJmcP9HxiAHvJ4U8v96lu1/NDnqRwvUdxgOeDMl9P+dYkd0B8yn1LJ+IN4Pou9VeZY+7QxxA7IdcDngcb3H/5u59v/vV7j8f1jjBpJzAOkB6UUyK4AsH98qdP7/dk7S/1tFzv9xOeBpqxccg0IDpBaspxCuJ4GiYIcbiOYIdAc8afb8f7vEBV1tAlXiHpsjMBzQ4kM9y6HZChR/92EWojsC2QHPO33/v5uHEUqg7FkAxApkW4qOkR0BcwDY8tkxWNMJSY4hxgHIjng5Jeb/uxkR/9/Pivp/u8gJn+XUDw2QI76syf3/eXHi/wfVbtSxFI9DsFrwrDccWBKG4vO1AU1KQBhGqoxw4fk0qQNgeEKwGRjjcQBldQJSLYgSnzBHNfub/K/zM/l/Ic0aZhm2dJNAafBjJCJo2f6/L9gU7ICjyVYgi/bjSMTradFAARn8f1qo2ReQA3YlWIIc0E/P5hgoVN63B5ouBDlgfYwFyAEF9HQAqGqeD7S8EOSAJZHm4CqY3g1SA6DlQSAHTAwxe0jzhik2ALTcCOQAIL44IE1zoMVCUAd8HLDOCdDyUyA82k8kFwAAj1APr/PKIqAAAAAASUVORK5CYII=',
    winter: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABTklEQVR42mNgGAWjgALw6vv/ySA8kA64CcJ0t3jThUdVQLwU5gAQGyRGTweoAPHnKy++/AJhEBskRu9QSNx66fF/EAaxqR237EDsC6KBhi8A4jJs6vbdfPEAhHE4sAykF9ksUhwQCsT/gfj26YfvVwMNegnEHMQmQpBakB6QXpAZULNCSQ2BeiD++vLbv/87rjz9v+XS40xiHQBSC9ID0gsyA2oWO6lxHLLr2rO9B2+9+rft8pP/u64++w00ZCoQC+FyAEgOpAakFqQHpBdkBsgschJZHBBPAuLK7VeeZt168/0MNCjfAnEOELMC8S0oZoWKgeT+g9SC9ID0Qs2Io0bCZALiRCB+DnXIUyiNzH4OVcNEy9KPDxoV/9EwSIyPHsXvwDiA7lEw4IlwQLPhgBdEg6UoHrjKaMCr40HfIBnwJtmAN0oHTbN8FAwLAABKsQMaTI0v7gAAAABJRU5ErkJggg=='
  };

  var currentSeason = 'winter';
  var seasonLocked = false;
  var seasonTimer = null;
  var particleController = null;
  var promptIndex = 0;

  function seasonMeta() {
    return SEASON_META[currentSeason] || SEASON_META.winter;
  }

  function promptList(name) {
    var meta = SEASON_META[name] || SEASON_META.winter;
    return meta.prompts || [meta.text || '正在展开页面'];
  }

  function nextPrompt(name) {
    var list = promptList(name);
    return list[promptIndex % list.length];
  }

  function firstPrompt(name) {
    return promptList(name)[0];
  }

  /* ---------------- 页面转场 ---------------- */
  /* 图形统一用 currentColor，颜色由 --lm-tr-ink 控制，随 html[data-season] 覆盖 */
  function transitionGlyph(name) {
    if (name === 'spring') {
      return '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<g fill="currentColor" opacity=".88">' +
        '<ellipse cx="32" cy="17" rx="7" ry="10"/>' +
        '<ellipse cx="32" cy="17" rx="7" ry="10" transform="rotate(72 32 32)"/>' +
        '<ellipse cx="32" cy="17" rx="7" ry="10" transform="rotate(144 32 32)"/>' +
        '<ellipse cx="32" cy="17" rx="7" ry="10" transform="rotate(216 32 32)"/>' +
        '<ellipse cx="32" cy="17" rx="7" ry="10" transform="rotate(288 32 32)"/>' +
        '</g><circle cx="32" cy="32" r="4.5" fill="currentColor" opacity=".5"/>' +
        '</svg>';
    }

    if (name === 'summer') {
      return '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">' +
        '<circle cx="32" cy="32" r="10"/>' +
        '<path d="M32 6v6M32 52v6M6 32h6M52 32h6M13.6 13.6l4.2 4.2M46.2 46.2l4.2 4.2M50.4 13.6l-4.2 4.2M17.8 46.2l-4.2 4.2"/>' +
        '</g><circle cx="32" cy="32" r="4" fill="currentColor"/>' +
        '</svg>';
    }

    if (name === 'autumn') {
      return '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<path d="M32 8l5 10 9-4-4 9 10 5-10 5 4 9-9-4-5 10-5-10-9 4 4-9-10-5 10-5-4-9 9 4z" fill="currentColor" opacity=".9"/>' +
        '<path d="M32 36v14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>' +
        '</svg>';
    }

    return '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">' +
      '<path d="M32 4v56M8.3 18l47.4 28M8.3 46l47.4-28"/>' +
      '<path d="M32 14l-7-6M32 14l7-6M32 50l-7 6M32 50l7 6" stroke-width="1.6"/>' +
      '<path d="M15.5 24l-9-1.5M15.5 24l-1.5-9M48.5 40l9 1.5M48.5 40l1.5 9" stroke-width="1.6"/>' +
      '<path d="M15.5 40l-9 1.5M15.5 40l-1.5 9M48.5 24l9-1.5M48.5 24l1.5-9" stroke-width="1.6"/>' +
      '</g>' +
      '<circle cx="32" cy="32" r="5" fill="currentColor" opacity=".35"/>' +
      '<circle cx="32" cy="32" r="3" fill="currentColor" opacity=".85"/>' +
      '</svg>';
  }

  function ensureOverlay() {
    if (prefersReduced) return null;
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = 'season-transition';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML =
      '<div class="season-transition__inner">' +
      '  <div class="season-transition__glyph">' + transitionGlyph(currentSeason) + '</div>' +
      '  <div class="season-transition__text">' + firstPrompt(currentSeason) + '</div>' +
      '  <div class="season-transition__line"></div>' +
      '</div>';
    document.body.appendChild(overlay);
    return overlay;
  }

  function transitionIn() {
    var el = ensureOverlay();
    if (!el) return;
    // 已经在转场中：忽略重复的 send，避免同一块幕布被反复重播
    if (overlayActive) return;
    overlayActive = true;
    overlayFading = false;
    overlayShownAt = Date.now();
    clearTimeout(overlayTimer);
    clearTimeout(overlayMaxTimer);
    el.classList.remove('is-out');
    // 每次跳页换一句当季提示词，避免长时间看同一句话
    var textEl = el.querySelector('.season-transition__text');
    if (textEl) textEl.textContent = nextPrompt(currentSeason);
    promptIndex += 1;
    // 强制重排，保证连续跳转时幕布动画能重新开始
    void el.offsetWidth;
    el.classList.add('is-in');
    // 兜底：Pjax 卡住时也必须收尾，不能一直黑屏
    overlayMaxTimer = setTimeout(transitionOut, TRANSITION_MAX_WAIT);
  }

  function transitionOut() {
    var el = overlay;
    if (!el || !overlayActive || overlayFading) return;
    overlayFading = true;
    clearTimeout(overlayMaxTimer);
    clearTimeout(overlayTimer);
    // 关键：pjax:complete 往往在 send 后几十毫秒就来，
    // 如果立刻淡出，幕布还没画出来就退场（看起来“没有动画”）。
    // 这里保证至少停留 TRANSITION_MIN_SHOW，再开始淡出。
    var elapsed = Date.now() - overlayShownAt;
    var wait = Math.max(0, TRANSITION_MIN_SHOW - elapsed);
    overlayTimer = setTimeout(function () {
      el.classList.remove('is-in');
      el.classList.add('is-out');
      overlayTimer = setTimeout(function () {
        if (!el) return;
        el.classList.remove('is-out');
        overlayActive = false;
        overlayFading = false;
      }, TRANSITION_OUT_MS);
    }, wait);
  }

  function bindTransitions() {
    if (prefersReduced || transitionsBound) return;
    transitionsBound = true;

    // 预建幕布：第一次点击时不用等节点创建，遮罩可以立刻出现
    ensureOverlay();

    document.addEventListener('pjax:send', transitionIn);

    document.addEventListener('pjax:complete', function () {
      if (!overlayActive) return;
      transitionOut();
    });

    document.addEventListener('pjax:error', function () {
      if (!overlayActive) return;
      transitionOut();
    });
  }

  /* ---------------- 背景四季粒子（Canvas：瓣 / 萤 / 叶 / 雪） ---------------- */
  function initParticles() {
    if (prefersReduced || particlesStarted) return;
    if (!document.body) return;
    particlesStarted = true;

    var canvas = document.createElement('canvas');
    canvas.id = 'season-particles';
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var w = 0;
    var h = 0;
    var motes = [];
    var embers = [];
    var rafId = null;
    var pointerX = 0;
    var pointerY = 0;
    var smoothX = 0;
    var smoothY = 0;
    var time = 0;

    function sizeCanvas() {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * DPR);
      canvas.height = Math.round(h * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }

    function makeMote(depth) {
      var near = depth === 2;
      return {
        x: Math.random() * w,
        y: Math.random() * h - h,
        r: near ? 1.9 + Math.random() * 1.9 : depth === 1 ? 1.2 + Math.random() * 1.2 : 0.6 + Math.random() * 0.9,
        vy: near ? 1.15 + Math.random() * 1.15 : depth === 1 ? 0.6 + Math.random() * 0.7 : 0.22 + Math.random() * 0.4,
        vx: (Math.random() - 0.5) * (near ? 0.75 : 0.4),
        swing: Math.random() * Math.PI * 2,
        swingSpeed: 0.006 + Math.random() * 0.012,
        alpha: near ? 0.35 + Math.random() * 0.45 : depth === 1 ? 0.22 + Math.random() * 0.34 : 0.12 + Math.random() * 0.2,
        depth: depth,
        star: near && Math.random() > 0.55
      };
    }

    function buildField() {
      motes = [];
      embers = [];
      var meta = seasonMeta();
      var area = w * h;
      var base = Math.min(96, Math.max(34, Math.round(area / 17000)));
      if (meta.shape === 'dot') base = Math.round(base * 0.72);
      if (meta.shape === 'petal') base = Math.round(base * 1.12);
      for (var i = 0; i < base; i++) motes.push(makeMote(0));
      for (var j = 0; j < Math.round(base * 0.55); j++) motes.push(makeMote(1));
      for (var k = 0; k < Math.round(base * 0.28); k++) motes.push(makeMote(2));

      var emberCount = w < 700 ? 6 : 14;
      if (meta.shape === 'dot') emberCount = w < 700 ? 10 : 22;
      for (var e = 0; e < emberCount; e++) {
        embers.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: 1 + Math.random() * 2.4,
          vy: -(0.08 + Math.random() * 0.22),
          vx: (Math.random() - 0.5) * 0.14,
          phase: Math.random() * Math.PI * 2,
          speed: 0.006 + Math.random() * 0.01,
          alpha: 0.25 + Math.random() * 0.35
        });
      }
    }

    function drawSnow(x, y, r, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(time * 0.0004 + x);
      ctx.strokeStyle = 'rgba(' + seasonMeta().spark + ', ' + alpha + ')';
      ctx.lineWidth = 0.8;
      for (var i = 0; i < 3; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(-r * 1.4, 0);
        ctx.lineTo(r * 1.4, 0);
        ctx.stroke();
      }
      ctx.restore();
    }

    function drawPetal(x, y, r, alpha, rot) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = 'rgba(' + seasonMeta().spark + ', ' + alpha + ')';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.5, r * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function drawLeaf(x, y, r, alpha, rot) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = 'rgba(' + seasonMeta().spark + ', ' + alpha + ')';
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.7);
      ctx.quadraticCurveTo(r * 1.2, -r * 0.2, 0, r * 1.7);
      ctx.quadraticCurveTo(-r * 1.2, -r * 0.2, 0, -r * 1.7);
      ctx.fill();
      ctx.restore();
    }

    function drawDot(x, y, r, alpha) {
      var grad = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      grad.addColorStop(0, 'rgba(' + seasonMeta().spark + ', ' + alpha + ')');
      grad.addColorStop(1, 'rgba(' + seasonMeta().spark + ', 0)');
      ctx.beginPath();
      ctx.fillStyle = grad;
      ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);
      time = performance.now();

      // 近景偏移，形成视差
      smoothX += (pointerX - smoothX) * 0.045;
      smoothY += (pointerY - smoothY) * 0.045;

      var shape = seasonMeta().shape;

      for (var i = 0; i < motes.length; i++) {
        var f = motes[i];
        f.swing += f.swingSpeed;
        f.x += f.vx + Math.sin(f.swing) * (0.14 + f.depth * 0.1);
        f.y += f.vy;
        if (f.y > h + 12) {
          f.y = -12;
          f.x = Math.random() * w;
        }
        if (f.x > w + 14) f.x = -14;
        if (f.x < -14) f.x = w + 14;

        var px = f.x + smoothX * f.depth * 0.55;
        var py = f.y + smoothY * f.depth * 0.45;

        if (shape === 'petal') {
          drawPetal(px, py, f.r, f.alpha, f.swing + f.depth);
        } else if (shape === 'leaf') {
          drawLeaf(px, py, f.r, f.alpha, f.swing * 0.8);
        } else if (shape === 'dot') {
          drawDot(px, py, f.r, f.alpha);
        } else if (f.star) {
          drawSnow(px, py, f.r, f.alpha);
        } else {
          ctx.beginPath();
          ctx.fillStyle = 'rgba(' + seasonMeta().spark + ', ' + f.alpha + ')';
          ctx.arc(px, py, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (var j = 0; j < embers.length; j++) {
        var em = embers[j];
        em.phase += em.speed;
        em.y += em.vy;
        em.x += em.vx + Math.sin(em.phase) * 0.22;
        if (em.y < -16) {
          em.y = h + 16;
          em.x = Math.random() * w;
        }
        var glow = 0.5 + Math.sin(em.phase) * 0.5;
        var alpha = em.alpha * (0.5 + glow * 0.5);
        var grad = ctx.createRadialGradient(em.x, em.y, 0, em.x, em.y, em.r * 7);
        grad.addColorStop(0, 'rgba(' + seasonMeta().glow + ', ' + alpha + ')');
        grad.addColorStop(1, 'rgba(' + seasonMeta().glow + ', 0)');
        ctx.beginPath();
        ctx.fillStyle = grad;
        ctx.arc(em.x, em.y, em.r * 7, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    }

    function start() {
      if (rafId) return;
      rafId = requestAnimationFrame(draw);
    }

    function stop() {
      if (!rafId) return;
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    function resize() {
      sizeCanvas();
      buildField();
    }

    sizeCanvas();
    buildField();
    start();
    particleController = {
      refresh: function () {
        if (!w || !h) sizeCanvas();
        buildField();
      }
    };
    requestAnimationFrame(function () {
      canvas.classList.add('is-ready');
    });

    window.addEventListener('resize', resize, { passive: true });

    if (hasFinePointer) {
      window.addEventListener('pointermove', function (e) {
        pointerX = (e.clientX / w - 0.5) * 26;
        pointerY = (e.clientY / h - 0.5) * 18;
      }, { passive: true });
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop();
      else start();
    });
  }

  /* ---------------- 指针光晕 ---------------- */
  function initCursorGlow() {
    if (prefersReduced || !hasFinePointer) return;

    var glow = document.createElement('div');
    glow.id = 'season-cursor-glow';
    document.body.appendChild(glow);

    var x = window.innerWidth / 2;
    var y = window.innerHeight / 2;
    var tx = x;
    var ty = y;
    var ticking = false;

    function loop() {
      x += (tx - x) * 0.14;
      y += (ty - y) * 0.14;
      glow.style.transform = 'translate3d(' + x + 'px, ' + y + 'px, 0)';
      if (Math.abs(tx - x) > 0.2 || Math.abs(ty - y) > 0.2) {
        requestAnimationFrame(loop);
      } else {
        ticking = false;
      }
    }

    function onMove(e) {
      tx = e.clientX;
      ty = e.clientY;
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(loop);
      }
    }

    window.addEventListener('pointermove', function (e) {
      glow.classList.add('is-on');
      onMove(e);
    }, { passive: true });

    document.addEventListener('pointerdown', function () {
      glow.classList.add('is-press');
    });

    document.addEventListener('pointerup', function () {
      glow.classList.remove('is-press');
    });

    document.addEventListener('pointerleave', function () {
      glow.classList.remove('is-on');
    });
  }

  /* ---------------- 自定义光标状态 ---------------- */
  function initCursorState() {
    if (!hasFinePointer) return;
    document.documentElement.classList.add('season-cursor');
    if (cursorStateBound) return;
    cursorStateBound = true;

    document.addEventListener('pointerdown', function (e) {
      if (e.target.closest('input, textarea, select')) return;
      document.documentElement.classList.add('season-pressing');
    });

    document.addEventListener('pointerup', function () {
      document.documentElement.classList.remove('season-pressing');
    });

    document.addEventListener('pointercancel', function () {
      document.documentElement.classList.remove('season-pressing');
    });
  }

  /* ---------------- 卡片 / 导航光斑跟随 ---------------- */
  function initSpotlight() {
    if (prefersReduced || !hasFinePointer) return;
    var pending = null;
    var raf = null;

    function apply() {
      raf = null;
      if (!pending) return;
      var card = pending.card;
      var rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', (pending.x - rect.left) + 'px');
      card.style.setProperty('--my', (pending.y - rect.top) + 'px');
      pending = null;
    }

    document.addEventListener('pointermove', function (e) {
      var card = e.target.closest('.recent-post-item, .card-widget');
      if (!card) return;
      pending = { card: card, x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(apply);
    }, { passive: true });
  }

  /* ---------------- 磁吸控件 ---------------- */
  function initMagnetic() {
    if (prefersReduced || !hasFinePointer) return;

    function bind(el) {
      if (el.dataset.wMagnetic) return;
      el.dataset.wMagnetic = '1';
      var raf = null;
      var dx = 0;
      var dy = 0;

      function apply() {
        raf = null;
        el.style.transform = 'translate3d(' + dx + 'px, ' + dy + 'px, 0)';
      }

      el.addEventListener('pointermove', function (e) {
        var rect = el.getBoundingClientRect();
        var relX = e.clientX - rect.left - rect.width / 2;
        var relY = e.clientY - rect.top - rect.height / 2;
        dx = Math.max(-3.5, Math.min(3.5, relX * 0.08));
        dy = Math.max(-2.5, Math.min(2.5, relY * 0.14));
        if (!raf) raf = requestAnimationFrame(apply);
      });

      el.addEventListener('pointerleave', function () {
        dx = 0;
        dy = 0;
        el.style.removeProperty('transform');
        if (!el.getAttribute('style')) el.removeAttribute('style');
      });
    }

    function bindAll() {
      document.querySelectorAll('#nav a, #pagination a, #rightside button, .season-magnetic').forEach(bind);
    }

    bindAll();
    document.addEventListener('pjax:complete', bindAll);
  }

  /* ---------------- 空属性清理 ---------------- */
  function cleanEmptyAttrs() {
    document.querySelectorAll('#nav [class=""], #nav [style=""], #sidebar-menus [class=""], #sidebar-menus [style=""]').forEach(function (el) {
      if (!el.getAttribute('class')) el.removeAttribute('class');
      if (!el.getAttribute('style')) el.removeAttribute('style');
    });
  }

  /* ---------------- 点击水波纹 ---------------- */
  function initRipple() {
    if (prefersReduced) return;

    document.addEventListener('pointerdown', function (e) {
      var target = e.target.closest('a, button, .btn, #pagination a, .rightside-item');
      if (!target) return;
      if (e.target.closest('input, textarea, select')) return;

      var span = document.createElement('span');
      span.className = 'season-ripple';
      var size = Math.max(76, Math.min(180, target.getBoundingClientRect().width * 1.4));
      span.style.position = 'fixed';
      span.style.left = e.clientX + 'px';
      span.style.top = e.clientY + 'px';
      span.style.width = size + 'px';
      span.style.height = size + 'px';
      document.body.appendChild(span);
      span.addEventListener('animationend', function () {
        span.remove();
      });
      setTimeout(function () {
        if (span.parentNode) span.remove();
      }, 800);
    }, { passive: true });
  }

  /* ---------------- 内容进场 ---------------- */
  function initReveal() {
    if (prefersReduced) return;

    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    if (revealFallbackTimer) {
      clearTimeout(revealFallbackTimer);
      revealFallbackTimer = null;
    }

    var root = document.documentElement;
    var targets = document.querySelectorAll('#article-container > *');
    if (!targets.length) return;

    try {
      root.classList.add('season-reveal-ready');

      var observer = new IntersectionObserver(function (entries) {
        var delay = 0;
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var el = entry.target;
          setTimeout(function () {
            el.classList.add('is-revealed');
          }, delay);
          delay += 45;
          observer.unobserve(el);
        });
      }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });

      revealObserver = observer;

      targets.forEach(function (el) {
        observer.observe(el);
      });

      // 兜底：图片/字体导致布局变化时也能全部显形
      revealFallbackTimer = setTimeout(function () {
        document.querySelectorAll('#article-container > *:not(.is-revealed)').forEach(function (el) {
          if (el.getBoundingClientRect().top < window.innerHeight + 100) {
            el.classList.add('is-revealed');
          }
        });
      }, 1200);
    } catch (err) {
      root.classList.remove('season-reveal-ready');
      targets.forEach(function (el) {
        el.classList.add('is-revealed');
      });
    }
  }

  /* ---------------- 首屏视差 ---------------- */
  function initHeroParallax() {
    if (heroScrollHandler) {
      window.removeEventListener('scroll', heroScrollHandler);
      heroScrollHandler = null;
    }
    if (prefersReduced) return;
    var header = document.getElementById('page-header');
    var info = document.getElementById('site-info');
    if (!header || !info || !header.classList.contains('full_page')) return;

    var raf = null;

    function update() {
      raf = null;
      var y = window.scrollY || window.pageYOffset;
      if (y > window.innerHeight * 1.1) return;
      info.style.transform = 'translate3d(0, ' + y * 0.16 + 'px, 0)';
      info.style.opacity = String(Math.max(0, 1 - y / (window.innerHeight * 0.72)));
    }

    heroScrollHandler = function () {
      if (!raf) raf = requestAnimationFrame(update);
    };

    window.addEventListener('scroll', heroScrollHandler, { passive: true });

    update();
  }

  /* ---------------- 四季切换器（#season-switcher） ---------------- */
  function buildSeasonUI() {
    if (document.getElementById('season-switcher')) return;

    var box = document.createElement('div');
    box.id = 'season-switcher';
    box.innerHTML =
      '<button class="season-switcher__toggle" type="button" aria-label="切换四季主题" aria-expanded="false" title="点击选择季节">' +
      '  <img class="season-switcher__cur-icon" src="' + SEASON_CURSOR_ICON[currentSeason] + '" alt="" aria-hidden="true">' +
      '</button>' +
      '<div class="season-switcher__panel" role="group" aria-label="选择季节">' +
      '  <button class="season-switcher__opt" type="button" data-season="spring" title="春" aria-label="春">春</button>' +
      '  <button class="season-switcher__opt" type="button" data-season="summer" title="夏" aria-label="夏">夏</button>' +
      '  <button class="season-switcher__opt" type="button" data-season="autumn" title="秋" aria-label="秋">秋</button>' +
      '  <button class="season-switcher__opt" type="button" data-season="winter" title="冬" aria-label="冬">冬</button>' +
      '  <button class="season-switcher__lock" type="button" aria-label="锁定当前季节" aria-pressed="false" title="锁定当前季节">' +
      '    <svg class="season-switcher__lock-icon" viewBox="0 0 24 24" aria-hidden="true">' +
      '      <rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
      '      <path d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
      '    </svg>' +
      '    <svg class="season-switcher__unlock-icon" viewBox="0 0 24 24" aria-hidden="true">' +
      '      <rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
      '      <path d="M8.5 10V7.5a3.5 3.5 0 0 1 6.8-1.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
      '    </svg>' +
      '    <span class="season-switcher__lock-text">锁定</span>' +
      '  </button>' +
      '</div>';
    document.body.appendChild(box);
    // 通知 controls.js 等模块：切换器已进入 DOM，可以收进 #control-dock
    try { document.dispatchEvent(new CustomEvent('season:ready')); } catch (err) {}
  }

  function applySeason(name, opts) {
    opts = opts || {};
    if (!SEASON_META[name]) name = 'winter';
    currentSeason = name;

    var root = document.documentElement;
    root.setAttribute('data-season', name);

    var box = document.getElementById('season-switcher');
    if (box) {
      var curIcon = box.querySelector('.season-switcher__cur-icon');
      if (curIcon) curIcon.setAttribute('src', SEASON_CURSOR_ICON[name]);
      var options = box.querySelectorAll('.season-switcher__opt');
      for (var i = 0; i < options.length; i++) {
        options[i].classList.toggle('is-active', options[i].getAttribute('data-season') === name);
      }
      var lock = box.querySelector('.season-switcher__lock');
      if (lock) {
        lock.classList.toggle('is-locked', seasonLocked);
        lock.setAttribute('aria-pressed', seasonLocked ? 'true' : 'false');
        lock.setAttribute('title', seasonLocked ? '已锁定，点击恢复自动轮换' : '锁定当前季节');
        var lockText = lock.querySelector('.season-switcher__lock-text');
        if (lockText) lockText.textContent = seasonLocked ? '已锁' : '锁定';
      }
    }

    // 转场幕布的图形与文案跟随季节
    var glyph = document.querySelector('#season-transition .season-transition__glyph');
    if (glyph) glyph.innerHTML = transitionGlyph(name);
    var text = document.querySelector('#season-transition .season-transition__text');
    if (text) text.textContent = firstPrompt(name);

    if (particleController) particleController.refresh();

    if (!opts.silent) {
      try { localStorage.setItem('lm-season', name); } catch (err) {}
    }

    // 通知同页复用四季主题的模块（如工作台顶栏色点）同步当前季节
    try {
      document.dispatchEvent(new CustomEvent('lm:season', { detail: { season: name, silent: !!opts.silent } }));
    } catch (err) {}
  }

  /* 对外接口：供工作台等独立页面复用四季背景 / 点击特效 / 粒子，而不重复实现季节状态 */
  window.LMSeason = {
    get: function () {
      return currentSeason;
    },
    set: function (name) {
      if (!SEASON_META[name]) return false;
      seasonLocked = false; // 手动切换视为解除锁定（与切换器手动选择一致）
      try { localStorage.setItem('lm-season-lock', '0'); } catch (err) {}
      applySeason(name);
      startSeasonTimer();
      return true;
    },
    isLocked: function () {
      return seasonLocked;
    },
    toggleLock: function () {
      seasonLocked = !seasonLocked;
      try { localStorage.setItem('lm-season-lock', seasonLocked ? '1' : '0'); } catch (err) {}
      applySeason(currentSeason, { silent: true });
      startSeasonTimer();
      return seasonLocked;
    }
  };

  function startSeasonTimer() {
    if (seasonTimer) {
      clearInterval(seasonTimer);
      seasonTimer = null;
    }
    if (seasonLocked || prefersReduced) return;

    seasonTimer = setInterval(function () {
      var idx = SEASON_KEYS.indexOf(currentSeason);
      applySeason(SEASON_KEYS[(idx + 1) % SEASON_KEYS.length]);
    }, SEASON_INTERVAL);
  }

  function initSeasonTheme() {
    var saved = null;
    var locked = false;
    try {
      // 新键优先；兼容 2026-12-22 之前的旧键 winter-season / winter-season-lock
      saved = localStorage.getItem('lm-season');
      if (saved === null) saved = localStorage.getItem('winter-season');
      var lockFlag = localStorage.getItem('lm-season-lock');
      if (lockFlag === null) lockFlag = localStorage.getItem('winter-season-lock');
      locked = lockFlag === '1';
    } catch (err) {}
    seasonLocked = locked;

    buildSeasonUI();
    applySeason(SEASON_META[saved] ? saved : 'winter', { silent: true });
    startSeasonTimer();
    bindSeasonClick();
  }

  /* 文档级委托：pjax 切页后不会重复绑定 */
  function bindSeasonClick() {
    if (seasonClickBound) return;
    seasonClickBound = true;

    document.addEventListener('click', function (e) {
      var box = document.getElementById('season-switcher');
      if (!box) return;
      var inside = e.target.closest ? e.target.closest('#season-switcher') : null;
      if (!inside) {
        box.classList.remove('is-open');
        return;
      }

      var toggle = e.target.closest('.season-switcher__toggle');
      if (toggle) {
        var open = box.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        return;
      }

      var opt = e.target.closest('.season-switcher__opt');
      if (opt) {
        applySeason(opt.getAttribute('data-season'));
        startSeasonTimer(); // 手动选择后重新计时
        box.classList.remove('is-open');
        return;
      }

      var lock = e.target.closest('.season-switcher__lock');
      if (lock) {
        seasonLocked = !seasonLocked;
        try { localStorage.setItem('lm-season-lock', seasonLocked ? '1' : '0'); } catch (err) {}
        applySeason(currentSeason, { silent: true });
        startSeasonTimer();
      }
    }, true);
  }

  /* ---------------- 点击粒子特效（四季：春芽 / 夏萤 / 秋叶 / 冬雪） ---------------- */
  function initClickFx() {
    if (prefersReduced) return;
    if (document.getElementById('season-clickfx')) return;

    var canvas = document.createElement('canvas');
    canvas.id = 'season-clickfx';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:99999;';
    document.body.appendChild(canvas);

    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var W = 0;
    var H = 0;
    var sparks = [];
    var raf = null;
    var sparkInk = '255, 250, 240';

    function resize() {
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }

    function drawSprout(x, y, r, alpha, rot) {
      var h = Math.max(7, r * 1.7);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot * 0.22);
      ctx.lineCap = 'round';

      // 草茎
      ctx.strokeStyle = 'rgba(116, 172, 108, ' + alpha + ')';
      ctx.lineWidth = Math.max(1, r * 0.16);
      ctx.beginPath();
      ctx.moveTo(0, h * 0.8);
      ctx.quadraticCurveTo(r * 0.14, 0, 0, -h * 0.45);
      ctx.stroke();

      // 两片嫩叶
      ctx.fillStyle = 'rgba(141, 194, 126, ' + alpha + ')';
      ctx.beginPath();
      ctx.ellipse(-r * 0.52, -h * 0.12, r * 0.62, r * 0.28, -0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(r * 0.56, -h * 0.34, r * 0.64, r * 0.3, 0.6, 0, Math.PI * 2);
      ctx.fill();

      // 芽尖
      ctx.fillStyle = 'rgba(184, 221, 150, ' + alpha + ')';
      ctx.beginPath();
      ctx.ellipse(0, -h * 0.58, r * 0.2, r * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 夏天点击：提灯萤火（上浮尾迹 + 柔光晕 + 双翅 + 发光腹部 + 尾灯）
    function drawFirefly(x, y, r, alpha, rot) {
      ctx.save();
      ctx.translate(x, y);

      // 向上的微光尾迹，呼应上浮运动
      var trail = ctx.createLinearGradient(0, r * 1.4, 0, -r * 3.2);
      trail.addColorStop(0, 'rgba(255, 246, 178, ' + (alpha * 0.34) + ')');
      trail.addColorStop(1, 'rgba(255, 246, 178, 0)');
      ctx.fillStyle = trail;
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.9, r * 0.22, r * 2.3, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate((rot || 0) * 0.35);
      var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.2);
      glow.addColorStop(0, 'rgba(255, 250, 184, ' + (alpha * 0.9) + ')');
      glow.addColorStop(0.4, 'rgba(222, 248, 176, ' + (alpha * 0.38) + ')');
      glow.addColorStop(1, 'rgba(214, 244, 196, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.2, 0, Math.PI * 2);
      ctx.fill();

      // 振翅：半透明双翅
      ctx.fillStyle = 'rgba(240, 253, 220, ' + (alpha * 0.55) + ')';
      ctx.beginPath();
      ctx.ellipse(-r * 0.6, -r * 0.55, r * 0.6, r * 0.26, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(r * 0.6, -r * 0.55, r * 0.6, r * 0.26, 0.6, 0, Math.PI * 2);
      ctx.fill();

      // 暖色发光腹部
      ctx.fillStyle = 'rgba(255, 230, 116, ' + alpha + ')';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.12, r * 0.34, r * 0.66, 0, 0, Math.PI * 2);
      ctx.fill();

      // 尾灯高光点
      ctx.fillStyle = 'rgba(255, 254, 226, ' + alpha + ')';
      ctx.beginPath();
      ctx.arc(0, r * 0.7, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function drawSpark(x, y, r, alpha, rot, lw) {
      var shape = seasonMeta().shape;

      // 春天点击：长出一株绿芽 / 草
      if (currentSeason === 'spring') {
        drawSprout(x, y, r, alpha, rot);
        return;
      }

      // 夏天点击：提灯萤火
      if (currentSeason === 'summer') {
        drawFirefly(x, y, r, alpha, rot);
        return;
      }

      if (shape !== 'star') {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.fillStyle = 'rgba(' + sparkInk + ', ' + alpha + ')';
        if (shape === 'petal') {
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.15, r * 0.58, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (shape === 'leaf') {
          // 秋天点击：五裂枫叶 + 叶脉
          ctx.beginPath();
          ctx.moveTo(0, -r * 1.5);
          ctx.lineTo(r * 0.28, -r * 0.72);
          ctx.lineTo(r * 0.95, -r * 1.02);
          ctx.lineTo(r * 0.66, -r * 0.25);
          ctx.lineTo(r * 1.35, -r * 0.12);
          ctx.lineTo(r * 0.72, r * 0.28);
          ctx.lineTo(r * 0.95, r * 0.96);
          ctx.lineTo(r * 0.2, r * 0.62);
          ctx.lineTo(0, r * 1.5);
          ctx.lineTo(-r * 0.2, r * 0.62);
          ctx.lineTo(-r * 0.95, r * 0.96);
          ctx.lineTo(-r * 0.72, r * 0.28);
          ctx.lineTo(-r * 1.35, -r * 0.12);
          ctx.lineTo(-r * 0.66, -r * 0.25);
          ctx.lineTo(-r * 0.95, -r * 1.02);
          ctx.lineTo(-r * 0.28, -r * 0.72);
          ctx.closePath();
          ctx.fill();

          if (r > 4) {
            ctx.strokeStyle = 'rgba(126, 66, 40, ' + (alpha * 0.7) + ')';
            ctx.lineWidth = Math.max(0.6, r * 0.09);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(0, r * 1.3);
            ctx.lineTo(0, -r * 0.8);
            ctx.moveTo(0, r * 0.15);
            ctx.lineTo(-r * 0.6, -r * 0.48);
            ctx.moveTo(0, r * 0.15);
            ctx.lineTo(r * 0.6, -r * 0.48);
            ctx.stroke();
          }
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        return;
      }

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = 'rgba(' + sparkInk + ', ' + alpha + ')';
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      for (var i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -r);
        ctx.stroke();
        if (r > 5) {
          ctx.beginPath();
          ctx.moveTo(0, -r * 0.62);
          ctx.lineTo(r * 0.24, -r * 0.86);
          ctx.moveTo(0, -r * 0.62);
          ctx.lineTo(-r * 0.24, -r * 0.86);
          ctx.stroke();
        }
      }
      if (r > 5) {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(242, 179, 109, ' + alpha * 0.9 + ')';
        ctx.fill();
      }
      ctx.restore();
    }

    function spawn(x, y) {
      var now = performance.now();

      // 夏天：点亮一群萤火——向上漂浮、左右摇曳、明暗闪烁，不再用重力的碎片
      if (currentSeason === 'summer') {
        var fireflies = 16;
        for (var f = 0; f < fireflies; f++) {
          var fa = Math.random() * Math.PI * 2;
          var spread = 6 + Math.random() * 30;
          sparks.push({
            type: 'firefly',
            x: x + Math.cos(fa) * spread,
            y: y + Math.sin(fa) * spread * 0.7,
            bx: x + Math.cos(fa) * spread,
            vy: -(0.25 + Math.random() * 0.5),
            rise: 26 + Math.random() * 46,
            r: 2.2 + Math.random() * 2.8,
            phase: Math.random() * Math.PI * 2,
            blink: 0.0035 + Math.random() * 0.0035,
            sway: 0.5 + Math.random() * 1.4,
            rot: Math.random() * Math.PI,
            start: now + f * 26,
            dur: 1300 + Math.random() * 900
          });
        }
        if (!raf) raf = requestAnimationFrame(tick);
        return;
      }

      sparks.push({
        type: 'core',
        x: x,
        y: y,
        max: 26,
        rot: Math.random() * Math.PI,
        start: now,
        dur: 460
      });

      var count = 14;
      for (var i = 0; i < count; i++) {
        var angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        var speed = 2 + Math.random() * 3.6;
        sparks.push({
          type: 'shard',
          x: x,
          y: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.6,
          r: 2.4 + Math.random() * 2.6,
          rot: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.08,
          start: now + 90,
          dur: 620 + Math.random() * 260,
          alpha: 0.7 + Math.random() * 0.3
        });
      }

      if (!raf) raf = requestAnimationFrame(tick);
    }

    function tick(now) {
      ctx.clearRect(0, 0, W, H);
      sparks = sparks.filter(function (p) {
        var t = (now - p.start) / p.dur;
        if (t < 0 || t >= 1) return t < 0;

        if (p.type === 'firefly') {
          // 明暗闪烁：正弦呼吸，两端淡入淡出
          var glow = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * (1 + p.blink * 1000) + p.phase);
          var edge = t < 0.18 ? t / 0.18 : (t > 0.82 ? (1 - t) / 0.18 : 1);
          var alpha = edge * (0.28 + glow * 0.72);
          p.y += p.vy;
          p.x = p.bx + Math.sin(t * Math.PI * 3 + p.phase) * p.sway;
          drawSpark(p.x, p.y, p.r * (0.8 + glow * 0.3), alpha, p.rot + t * 0.6, 1);
        } else if (p.type === 'core') {
          var grow = t < 0.4 ? t / 0.4 : 1;
          var fade = t < 0.4 ? 0 : (t - 0.4) / 0.6;
          var radius = 6 + (p.max - 6) * grow * (1 - fade * 0.55);
          drawSpark(p.x, p.y, radius, (1 - fade) * 0.95, p.rot + t * 1.4, 1.5);
        } else {
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.02;
          p.vx *= 0.982;
          p.vy *= 0.982;
          drawSpark(p.x, p.y, p.r * (1 - t * 0.4), (1 - t) * p.alpha, p.rot + t * p.spin, 1);
        }
        return true;
      });

      if (sparks.length) {
        raf = requestAnimationFrame(tick);
      } else {
        raf = null;
      }
    }

    function onClick(e) {
      if (e.target.closest('input, textarea, select')) return;
      try {
        var ink = getComputedStyle(document.documentElement).getPropertyValue('--lm-click-color').trim();
        if (ink) sparkInk = ink;
      } catch (err) {}
      spawn(e.clientX, e.clientY);
    }

    resize();
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('click', onClick);
  }

  /* ---------------- Pjax 后重置 ---------------- */
  function onPjaxComplete() {
    initReveal();
    initHeroParallax();
    initCursorState();
    cleanEmptyAttrs();
    // pjax 若替换掉挂件，重建按钮并同步当前季节
    buildSeasonUI();
    applySeason(currentSeason, { silent: true });
    var info = document.getElementById('site-info');
    if (info) info.style.transform = '';
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    // 先确定季节，粒子场与转场才能按当前季节初始化
    initSeasonTheme();

    if (!prefersReduced) {
      bindTransitions();
      initParticles();
    }
    initCursorState();
    initCursorGlow();
    initSpotlight();
    initMagnetic();
    cleanEmptyAttrs();
    initRipple();
    initClickFx();
    initReveal();
    initHeroParallax();

    document.addEventListener('pjax:complete', onPjaxComplete);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
