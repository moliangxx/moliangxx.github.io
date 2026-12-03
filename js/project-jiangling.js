/*!
 * 江灵项目定制页交互
 * - 滚动揭示（IntersectionObserver）
 * - 顶部章节导航高亮
 * - 统计数字滚动计数
 * - Hero 小车随鼠标轻微视差
 * 依赖：页面结构 .jl-page；无第三方库；兼容 PJAX。
 */
(function (global) {
  "use strict";

  function initPage(scope) {
    if (!scope || scope.dataset.jlReady === "1") return;
    scope.dataset.jlReady = "1";

    var reduceMotion =
      typeof global.matchMedia === "function" &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* ---------- 滚动揭示 ---------- */
    var reveals = Array.prototype.slice.call(scope.querySelectorAll(".jl-reveal"));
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
    var links = Array.prototype.slice.call(scope.querySelectorAll(".jl-nav a[href^='#']"));
    var sections = links
      .map(function (a) {
        var href = a.getAttribute("href");
        return scope.querySelector(href);
      })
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
    var stats = Array.prototype.slice.call(scope.querySelectorAll("[data-jl-count]"));
    var countUp = function (el) {
      var target = parseInt(el.getAttribute("data-jl-count"), 10);
      var suffix = el.getAttribute("data-jl-suffix") || "";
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

    /* ---------- Hero 小车鼠标视差 ---------- */
    var hero = scope.querySelector(".jl-hero");
    var vehicle = scope.querySelector(".jl-vehicle");
    if (hero && vehicle && !reduceMotion && "matchMedia" in global) {
      var fine = global.matchMedia("(hover: hover) and (pointer: fine)").matches;
      if (fine) {
        hero.addEventListener("pointermove", function (e) {
          var rect = hero.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          var px = (e.clientX - rect.left) / rect.width - 0.5;
          var py = (e.clientY - rect.top) / rect.height - 0.5;
          vehicle.style.transform =
            "translate(" + (px * 14).toFixed(2) + "px," + (py * 10).toFixed(2) + "px)";
        });
        hero.addEventListener("pointerleave", function () {
          vehicle.style.transform = "";
        });
      }
    }
  }

  function autoInit() {
    Array.prototype.forEach.call(
      document.querySelectorAll(".jl-page"),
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
