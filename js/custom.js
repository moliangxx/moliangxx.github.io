window.loadMeting = window.loadMeting || function () {};

(function () {
  'use strict';

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;


  /* ========== 小猫风格-文章卡片交错入场动画 ========== */
  function initCardAnimation() {
    const cards = document.querySelectorAll('.recent-post-item');
    if (!cards.length) return;

    const observer = new IntersectionObserver((entries) => {
      let delay = 0;
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          setTimeout(() => {
            entry.target.classList.add('animate-in');
          }, delay);
          delay += 60;
          observer.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px'
    });

    cards.forEach((card) => {
      observer.observe(card);
    });
  }

  /* ========== 小猫风格-阅读进度条 ========== */
  function initReadingProgress() {
    const goUpBtn = document.getElementById('go-up');
    if (!goUpBtn) return;

    let rafId = null;

    function updateProgress() {
      const scrollTop = window.scrollY;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0;

      const circumference = 2 * Math.PI * 14;
      const offset = circumference - (progress / 100) * circumference;

      goUpBtn.style.setProperty('--progress-offset', `${offset}px`);
      goUpBtn.style.setProperty('--progress-percent', `${progress}%`);

      rafId = requestAnimationFrame(updateProgress);
    }

    updateProgress();

    window.addEventListener('scroll', () => {
      if (!rafId) {
        rafId = requestAnimationFrame(updateProgress);
      }
    }, { passive: true });
  }

  /* ========== 小猫风格-图片加载失败占位 ========== */
  function initImageErrorHandling() {
    const images = document.querySelectorAll('#article-container img');

    images.forEach((img) => {
      img.addEventListener('error', () => {
        img.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="rgba(20,20,25,0.8)" rx="8"/><circle cx="60" cy="55" r="30" fill="none" stroke="%23d4a574" stroke-width="2"/><circle cx="52" cy="50" r="4" fill="%23d4a574"/><circle cx="68" cy="50" r="4" fill="%23d4a574"/><path d="M54 62 Q60 70 66 62" fill="none" stroke="%23d4a574" stroke-width="2" stroke-linecap="round"/><path d="M60 25 L60 15" stroke="%23d4a574" stroke-width="2"/><circle cx="60" cy="12" r="3" fill="%23d4a574"/><path d="M38 42 L42 36" fill="none" stroke="%23d4a574" stroke-width="1.5"/><path d="M78 36 L82 42" fill="none" stroke="%23d4a574" stroke-width="1.5"/><text x="60" y="95" text-anchor="middle" fill="%23d4a574" font-size="12" font-family="sans-serif">图片加载失败啦</text></svg>';
      });
    });
  }

  /* ========== 小猫风格-头像猫耳猫尾装饰注入（极致精致版） ========== */
  function initCatAvatarDecorations() {
    const avatarImg = document.querySelector('.card-widget .avatar-img');
    if (!avatarImg) return;

    const earsHtml = `
      <div class="cat-ears">
        <div class="cat-ear cat-ear-left">
          <div class="cat-ear-inner"></div>
          <div class="cat-ear-fur"></div>
          <div class="cat-ear-tip"></div>
        </div>
        <div class="cat-ear cat-ear-right">
          <div class="cat-ear-inner"></div>
          <div class="cat-ear-fur"></div>
          <div class="cat-ear-tip"></div>
        </div>
      </div>
    `;

    const tailHtml = `
      <div class="cat-tail">
        <svg viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg">
          <g class="cat-tail-group">
            <path class="cat-tail-path" d="M10 50 Q20 35 32 38 Q42 42 50 28" />
            <path class="cat-tail-inner" d="M12 48 Q22 35 34 38 Q44 41 48 30" />
            <path class="cat-tail-highlight" d="M14 46 Q24 34 36 37 Q45 40 47 32" />
            <circle class="cat-tail-fluff" cx="12" cy="48" r="4" />
            <circle class="cat-tail-fluff" cx="50" cy="28" r="5" />
            <circle class="cat-tail-fluff" cx="32" cy="38" r="3" />
          </g>
        </svg>
      </div>
    `;

    avatarImg.innerHTML = avatarImg.innerHTML + earsHtml + tailHtml;
    initCatIntermittentAnimations();
  }

  /* ========== 小猫风格-猫耳猫尾间歇性动画（模拟真实猫咪行为） ========== */
  function initCatIntermittentAnimations() {
    const earLeft = document.querySelector('.cat-ear-left');
    const earRight = document.querySelector('.cat-ear-right');
    const tailGroup = document.querySelector('.cat-tail-group');
    const avatarImg = document.querySelector('.card-widget .avatar-img');
    if (!earLeft || !earRight || !tailGroup || !avatarImg) return;

    let earAnimationTimeout = null;
    let tailAnimationTimeout = null;
    let isHovering = false;

    function triggerEarTwitch() {
      if (isHovering) return;
      
      earLeft.style.transform = 'rotate(-15deg) scale(1)';
      earRight.style.transform = 'rotate(15deg) scale(1)';
      
      setTimeout(() => {
        if (isHovering) return;
        earLeft.style.transform = 'rotate(-5deg) scale(0.98)';
        earRight.style.transform = 'rotate(5deg) scale(0.98)';
      }, 50);
      
      setTimeout(() => {
        if (isHovering) return;
        earLeft.style.transform = 'rotate(-18deg) scale(1.02)';
        earRight.style.transform = 'rotate(18deg) scale(1.02)';
      }, 120);
      
      setTimeout(() => {
        if (isHovering) return;
        earLeft.style.transform = 'rotate(-15deg) scale(1)';
        earRight.style.transform = 'rotate(15deg) scale(1)';
        
        if (!isHovering) {
          const nextDelay = 3000 + Math.random() * 5000;
          earAnimationTimeout = setTimeout(triggerEarTwitch, nextDelay);
        }
      }, 400);
    }

    function triggerTailFlick() {
      if (isHovering) return;
      
      tailGroup.style.transform = 'rotate(-8deg)';
      
      setTimeout(() => {
        if (isHovering) return;
        tailGroup.style.transform = 'rotate(12deg)';
      }, 80);
      
      setTimeout(() => {
        if (isHovering) return;
        tailGroup.style.transform = 'rotate(-15deg)';
      }, 200);
      
      setTimeout(() => {
        if (isHovering) return;
        tailGroup.style.transform = 'rotate(8deg)';
      }, 350);
      
      setTimeout(() => {
        if (isHovering) return;
        tailGroup.style.transform = 'rotate(-8deg)';
        
        if (!isHovering) {
          const nextDelay = 4000 + Math.random() * 6000;
          tailAnimationTimeout = setTimeout(triggerTailFlick, nextDelay);
        }
      }, 600);
    }

    function startAnimations() {
      if (earAnimationTimeout) clearTimeout(earAnimationTimeout);
      if (tailAnimationTimeout) clearTimeout(tailAnimationTimeout);
      earAnimationTimeout = setTimeout(triggerEarTwitch, 2000);
      tailAnimationTimeout = setTimeout(triggerTailFlick, 3500);
    }

    avatarImg.addEventListener('mouseenter', () => {
      isHovering = true;
      if (earAnimationTimeout) clearTimeout(earAnimationTimeout);
      if (tailAnimationTimeout) clearTimeout(tailAnimationTimeout);
      earLeft.style.transform = 'rotate(-8deg) scale(0.96)';
      earRight.style.transform = 'rotate(8deg) scale(0.96)';
      tailGroup.style.transform = 'rotate(-15deg)';
    });

    avatarImg.addEventListener('mouseleave', () => {
      isHovering = false;
      earLeft.style.transform = 'rotate(-15deg) scale(1)';
      earRight.style.transform = 'rotate(15deg) scale(1)';
      tailGroup.style.transform = 'rotate(-8deg)';
      setTimeout(startAnimations, 500);
    });

    startAnimations();

    document.addEventListener('pjax:complete', () => {
      if (earAnimationTimeout) clearTimeout(earAnimationTimeout);
      if (tailAnimationTimeout) clearTimeout(tailAnimationTimeout);
      setTimeout(initCatIntermittentAnimations, 100);
    });
  }

  function setupLive2DPJAX() {
    if (typeof window.pjax === 'undefined') return;

    window.pjax.on('send', () => {
      const live2d = document.querySelector('#live2d-widget');
      if (live2d) {
        live2d.style.visibility = 'hidden';
      }
    });

    window.pjax.on('complete', () => {
      const live2d = document.querySelector('#live2d-widget');
      if (live2d) {
        live2d.style.visibility = 'visible';
      }
    });
  }

  function setupImages() {
    const imgs = document.querySelectorAll('.article-entry img');
    imgs.forEach(img => {
      try {
        if (!img.hasAttribute('loading')) img.setAttribute('loading', 'lazy');
      } catch (e) {}
      if (img.complete) {
        img.classList.add('img-loaded');
      } else {
        img.addEventListener('load', () => img.classList.add('img-loaded'));
      }
    });
  }

  const progressBar = document.createElement('div');
  progressBar.id = 'reading-progress';
  progressBar.style.position = 'fixed';
  progressBar.style.left = '0';
  progressBar.style.top = '0';
  progressBar.style.height = '3px';
  progressBar.style.background = 'linear-gradient(90deg, #d4a574, #f5d7a8)';
  progressBar.style.width = '0';
  progressBar.style.zIndex = '9999';
  progressBar.style.transition = 'width 120ms linear';
  document.body.appendChild(progressBar);

  function updateProgress() {
    const article = document.querySelector('.article-entry');
    if (!article) {
      progressBar.style.width = '0';
      return;
    }
    const rect = article.getBoundingClientRect();
    const total = article.scrollHeight - window.innerHeight;
    const scrolled = Math.min(Math.max(window.scrollY - (article.offsetTop - 60), 0), total);
    const pct = total > 0 ? (scrolled / total) * 100 : 0;
    progressBar.style.width = pct + '%';
  }

  let rafId = null;
  function onScroll() {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      updateProgress();
      rafId = null;
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  const header = document.getElementById('header');
  function updateHeader() {
    if (!header) return;
    const threshold = 80;
    if (window.scrollY > threshold) {
      header.classList.add('sticky');
    } else {
      header.classList.remove('sticky');
    }
  }

  window.addEventListener('scroll', () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      updateHeader();
      rafId = null;
    });
  }, { passive: true });

  document.addEventListener('DOMContentLoaded', () => {
    initCatAvatarDecorations();
    setupImages();
    updateHeader();
    updateProgress();
    setupLive2DPJAX();
    initCardAnimation();
    initReadingProgress();
    initImageErrorHandling();

  });

  document.addEventListener('pjax:complete', () => {
    setupImages();
    updateHeader();
    updateProgress();
    initCatAvatarDecorations();
    initCardAnimation();
    initReadingProgress();
    initImageErrorHandling();
  });

  if (prefersReduced) {
    document.documentElement.classList.add('reduced-motion');
  }

})();