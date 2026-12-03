/*!
 * 分类页交互层 · Kirameku 设计语言落地
 * 覆盖两个页面：
 *   A. /categories/         .cat-garden 卡片矩阵
 *   B. /categories/xxx/     .cat-atelier Hero + 切换胶囊 + 文章卡片
 * 提供：
 *   1) 黄金角独立色相（每张卡片 --cat-hue，永不撞色）
 *   2) 3D 倾斜 + 光斑（Kirameku PostCard：--tilt-x/y、--glare-x/y/opacity）
 *   3) 滚动进入视口渐入（IntersectionObserver，降级直接显示）
 *   4) 分类胶囊当前项自动滚入视野（移动端横向胶囊）
 * 季节色相由 CSS 的 html[data-season] 负责，无需 JS 同步；pjax 幂等。
 */
(function (global) {
  "use strict";

  var GOLDEN_ANGLE = 137.508;
  var MAX_DEG = 7;

  function paintHue(card, index) {
    var hue = (index * GOLDEN_ANGLE + 12) % 360;
    card.style.setProperty("--cat-hue", hue.toFixed(1));
  }

  /* 3D 倾斜 + 光斑；触摸 / 减少动态自动跳过 */
  function bindTilt(card) {
    if (card.__catTiltBound) return;
    card.__catTiltBound = true;
    function onMove(e) {
      var rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      var rx = ((y - rect.height / 2) / (rect.height / 2)) * -MAX_DEG;
      var ry = ((x - rect.width / 2) / (rect.width / 2)) * MAX_DEG;
      card.style.setProperty("--tilt-x", rx.toFixed(2) + "deg");
      card.style.setProperty("--tilt-y", ry.toFixed(2) + "deg");
      card.style.setProperty("--glare-x", ((x / rect.width) * 100).toFixed(1) + "%");
      card.style.setProperty("--glare-y", ((y / rect.height) * 100).toFixed(1) + "%");
      card.style.setProperty("--glare-opacity", "0.14");
    }
    function onLeave() {
      card.style.setProperty("--tilt-x", "0deg");
      card.style.setProperty("--tilt-y", "0deg");
      card.style.setProperty("--glare-opacity", "0");
    }
    card.addEventListener("pointermove", onMove);
    card.addEventListener("pointerleave", onLeave);
    card.addEventListener("pointercancel", onLeave);
  }

  /* 总览页卡片：额外的背景光斑（--cat-mx/--cat-my） */
  function bindAura(card) {
    if (card.__catAuraBound) return;
    card.__catAuraBound = true;
    card.addEventListener("pointermove", function (e) {
      var rect = card.getBoundingClientRect();
      card.style.setProperty("--cat-mx", ((e.clientX - rect.left) / rect.width * 100).toFixed(1) + "%");
      card.style.setProperty("--cat-my", ((e.clientY - rect.top) / rect.height * 100).toFixed(1) + "%");
    });
  }

  function reveal(cards) {
    if (!("IntersectionObserver" in global)) {
      cards.forEach(function (c) { c.classList.add("is-in"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.06 });
    cards.forEach(function (c) { io.observe(c); });
  }

  function canTilt() {
    if (!global.matchMedia) return true;
    return !global.matchMedia("(hover: none)").matches &&
      !global.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /* A. 总览页 */
  function initGarden() {
    var garden = document.querySelector("#page .cat-garden");
    if (!garden || garden.__catReady) return;
    var cards = Array.prototype.slice.call(garden.querySelectorAll(".cat-card"));
    if (!cards.length) return;
    garden.__catReady = true;
    var tilt = canTilt();
    cards.forEach(function (card, i) {
      paintHue(card, i);
      bindAura(card);
      if (tilt) bindTilt(card);
    });
    reveal(cards);
  }

  /* B. 文章列表页 */
  function initAtelier() {
    var atelier = document.querySelector("#category.cat-atelier");
    if (!atelier || atelier.__catReady) return;
    var cards = Array.prototype.slice.call(atelier.querySelectorAll(".cat-post-card"));
    atelier.__catReady = true;
    var tilt = canTilt();
    cards.forEach(function (card, i) {
      paintHue(card, i);
      if (tilt) bindTilt(card);
    });
    if (cards.length) reveal(cards);

    /* 当前分类胶囊滚入视野（移动端横向列表） */
    var active = atelier.querySelector(".cat-switch-item.is-active");
    if (active && active.scrollIntoView) {
      try { active.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {}
    }
  }

  function init() { initGarden(); initAtelier(); }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  document.addEventListener("pjax:complete", init);
  document.addEventListener("pjax:success", init);
})(window);
