/* ============================================================
   LiangMo 小窝 · 通用增强层（图片 / 入场 / 阅读进度 / 看板娘）
   只保留仍在生效的三件事：
     1. 首页文章卡片交错入场（配合 .animate-in 样式）
     2. 正文图片懒加载 + 加载失败占位图
     3. PJAX 切页时隐藏 / 恢复看板娘（Live2D）
   已移除的旧「小猫风格」逻辑：猫耳猫尾注入（头像框已由 profile-card.css 接管）、
   右侧滚动进度圆环（主题 main.js 原生更新 .scroll-percent）、顶栏 .sticky 切换（无对应样式）。
   ============================================================ */
window.loadMeting = window.loadMeting || function () {};

(function () {
  'use strict';

  var prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 首页文章卡片交错入场 ---------- */
  function initCardAnimation() {
    var cards = document.querySelectorAll('.recent-post-item');
    if (!cards.length) return;

    if (prefersReduced || !('IntersectionObserver' in window)) {
      cards.forEach(function (card) { card.classList.add('animate-in'); });
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      var delay = 0;
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var target = entry.target;
        setTimeout(function () { target.classList.add('animate-in'); }, delay);
        delay += 60;
        observer.unobserve(target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });

    cards.forEach(function (card) { observer.observe(card); });
  }

  /* ---------- 正文图片：懒加载 + 失败占位 ---------- */
  var FALLBACK_IMG = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="rgba(20,20,25,0.8)" rx="8"/><circle cx="60" cy="55" r="30" fill="none" stroke="%23d4a574" stroke-width="2"/><circle cx="52" cy="50" r="4" fill="%23d4a574"/><circle cx="68" cy="50" r="4" fill="%23d4a574"/><path d="M54 62 Q60 70 66 62" fill="none" stroke="%23d4a574" stroke-width="2" stroke-linecap="round"/><path d="M60 25 L60 15" stroke="%23d4a574" stroke-width="2"/><circle cx="60" cy="12" r="3" fill="%23d4a574"/><text x="60" y="95" text-anchor="middle" fill="%23d4a574" font-size="12" font-family="sans-serif">图片加载失败啦</text></svg>';

  function setupImages() {
    document.querySelectorAll('.article-entry img').forEach(function (img) {
      if (!img.hasAttribute('loading')) img.setAttribute('loading', 'lazy');
      img.addEventListener('error', function () {
        if (img.getAttribute('src') === FALLBACK_IMG) return;
        img.src = FALLBACK_IMG;
      });
    });
  }

  /* ---------- 文章页顶部阅读进度条 ---------- */
  function initReadingProgress() {
    var bar = document.getElementById('reading-progress');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'reading-progress';
      document.body.appendChild(bar);
    }
    var raf = null;

    function update() {
      raf = null;
      var article = document.querySelector('.article-entry');
      if (!article) { bar.style.width = '0'; return; }
      var start = article.getBoundingClientRect().top + (window.scrollY || 0) - 80;
      var total = article.scrollHeight - window.innerHeight + 80;
      var pct = total > 0 ? ((window.scrollY || 0) - start) / total : 0;
      pct = Math.max(0, Math.min(1, pct));
      bar.style.width = (pct * 100) + '%';
    }

    window.removeEventListener('scroll', bar._onScroll || function () {});
    bar._onScroll = function () {
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', bar._onScroll, { passive: true });
    update();
  }

  /* ---------- PJAX 切页时隐藏 / 恢复看板娘 ---------- */
  function setupLive2DPJAX() {
    if (typeof window.pjax === 'undefined') return;

    window.pjax.on('send', function () {
      var live2d = document.querySelector('#live2d-widget');
      if (live2d) live2d.style.visibility = 'hidden';
    });

    window.pjax.on('complete', function () {
      var live2d = document.querySelector('#live2d-widget');
      if (live2d) live2d.style.visibility = 'visible';
    });
  }

  function boot() {
    initCardAnimation();
    setupImages();
    initReadingProgress();
    setupLive2DPJAX();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  document.addEventListener('pjax:complete', boot);
})();
