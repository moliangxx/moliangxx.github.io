/*!
 * 灵江项目定制页交互
 * - 滚动揭示（IntersectionObserver）
 * - 顶部章节导航高亮
 * - 小灵语音试听（单例 <audio>，点同类项暂停）
 * - 统计数字滚动计数
 * 依赖：页面结构 .lj-page；无第三方库；兼容 PJAX。
 */
(function (global) {
  "use strict";

  function initPage(scope) {
    if (!scope || scope.dataset.ljReady === "1") return;
    scope.dataset.ljReady = "1";

    var reduceMotion =
      typeof global.matchMedia === "function" &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* ---------- 滚动揭示 ---------- */
    var reveals = Array.prototype.slice.call(scope.querySelectorAll(".lj-reveal"));
    if (reduceMotion || !("IntersectionObserver" in global)) {
      reveals.forEach(function (el) { el.classList.add("is-in"); });
    } else {
      var revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          revealObserver.unobserve(entry.target);
        });
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
      reveals.forEach(function (el) { revealObserver.observe(el); });
    }

    /* ---------- 章节导航高亮 ---------- */
    var links = Array.prototype.slice.call(scope.querySelectorAll(".lj-nav a[href^='#']"));
    var sections = links
      .map(function (a) { return scope.querySelector(a.getAttribute("href")); })
      .filter(Boolean);

    if (sections.length && "IntersectionObserver" in global) {
      var active = function (id) {
        links.forEach(function (a) {
          a.classList.toggle("is-on", a.getAttribute("href") === "#" + id);
        });
      };
      var navObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) active(entry.target.id);
        });
      }, { rootMargin: "-30% 0px -60% 0px", threshold: 0 });
      sections.forEach(function (s) { navObserver.observe(s); });
    }

    /* ---------- 统计计数 ---------- */
    var stats = Array.prototype.slice.call(scope.querySelectorAll("[data-lj-count]"));
    var countUp = function (el) {
      var target = parseInt(el.getAttribute("data-lj-count"), 10);
      var suffix = el.getAttribute("data-lj-suffix") || "";
      if (isNaN(target) || reduceMotion) {
        el.textContent = target + suffix;
        return;
      }
      var start = Date.now();
      var duration = 1100;
      var tick = function () {
        var p = Math.min((Date.now() - start) / duration, 1);
        var eased = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(target * eased) + suffix;
        if (p < 1) global.requestAnimationFrame(tick);
      };
      tick();
    };
    if ("IntersectionObserver" in global) {
      var statObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          countUp(entry.target);
          statObserver.unobserve(entry.target);
        });
      }, { threshold: 0.6 });
      stats.forEach(function (el) { statObserver.observe(el); });
    } else {
      stats.forEach(countUp);
    }

    /* ---------- 语音试听 ---------- */
    var voiceItems = Array.prototype.slice.call(scope.querySelectorAll(".lj-voice-item"));
    if (voiceItems.length) {
      var audio = new Audio();
      audio.preload = "none";
      var current = null;

      var reset = function (item) {
        if (!item) return;
        item.classList.remove("is-playing");
        var icon = item.querySelector(".lj-voice-icon i");
        if (icon) icon.className = "ri-play-mini-fill";
      };

      var stop = function () {
        audio.pause();
        audio.currentTime = 0;
        reset(current);
        current = null;
      };

      audio.addEventListener("ended", function () {
        reset(current);
        current = null;
      });

      voiceItems.forEach(function (item) {
        item.addEventListener("click", function () {
          var src = item.getAttribute("data-src");
          if (!src) return;
          if (current === item) {
            stop();
            return;
          }
          reset(current);
          current = item;
          audio.src = src;
          item.classList.add("is-playing");
          var icon = item.querySelector(".lj-voice-icon i");
          if (icon) icon.className = "ri-pause-mini-fill";
          var play = audio.play();
          if (play && typeof play.catch === "function") {
            play.catch(function () {
              reset(item);
              current = null;
            });
          }
        });
      });

      // 离开页面时停止播放
      scope.addEventListener("lj:leave", stop);
    }
  }

  function autoInit() {
    Array.prototype.forEach.call(
      document.querySelectorAll(".lj-page"),
      initPage
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoInit);
  } else {
    autoInit();
  }
  document.addEventListener("pjax:complete", autoInit);
  document.addEventListener("pjax:success", autoInit);
})(window);
