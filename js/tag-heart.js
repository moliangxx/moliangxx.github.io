/*!
 * 标签页 · 标签花园（技术花圃）交互
 * ------------------------------------------------------------------
 * 与分类页 category-cards.js 同逻辑：
 *   1) 黄金角 137.508° 给每张标签卡独立色相（--tag-hue），按 data-tag-index 铺色环不撞色；
 *      分区在 Pug 构建期完成，data-tag-index = 花圃序号*100 + 卡序号，跨圃也不撞色；
 *   2) 3D 倾斜（--tilt-x/y）+ 光斑（--glare-*）+ 背景光斑（--tag-mx/my）；
 *   3) 滚动进入视口渐入（IntersectionObserver，降级直接显示）；
 * 花圃分区色相 --bed-hue 由 Pug 写死在 section 上，CSS 负责渲染；
 * 季节色相由 CSS 的 html[data-season] 负责；pjax 幂等。
 * 旧心形布局算法已移除（DOM 不再是心形散点）。
 */
(function (global) {
  "use strict";

  var GOLDEN_ANGLE = 137.508;
  var MAX_DEG = 7;

  function paintHue(card, index) {
    var hue = (index * GOLDEN_ANGLE) % 360;
    card.style.setProperty("--tag-hue", hue.toFixed(1));
  }

  function canTilt() {
    if (!global.matchMedia) return true;
    return !global.matchMedia("(hover: none)").matches &&
      !global.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function bindTilt(card) {
    if (card.__tagTiltBound) return;
    card.__tagTiltBound = true;
    function onMove(e) {
      var rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      card.style.setProperty("--tilt-x", (((y - rect.height / 2) / (rect.height / 2)) * -MAX_DEG).toFixed(2) + "deg");
      card.style.setProperty("--tilt-y", (((x - rect.width / 2) / (rect.width / 2)) * MAX_DEG).toFixed(2) + "deg");
      card.style.setProperty("--glare-x", ((x / rect.width) * 100).toFixed(1) + "%");
      card.style.setProperty("--glare-y", ((y / rect.height) * 100).toFixed(1) + "%");
      card.style.setProperty("--glare-opacity", "0.14");
      card.style.setProperty("--tag-mx", ((x / rect.width) * 100).toFixed(1) + "%");
      card.style.setProperty("--tag-my", ((y / rect.height) * 100).toFixed(1) + "%");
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
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.04 });
    cards.forEach(function (c) { io.observe(c); });
  }

  function init() {
    var garden = document.querySelector(".tag-garden");
    if (!garden || garden.__tagGardenReady) return;
    var cards = Array.prototype.slice.call(garden.querySelectorAll(".tag-card"));
    if (!cards.length) return;
    garden.__tagGardenReady = true;
    var tilt = canTilt();
    cards.forEach(function (card, i) {
      paintHue(card, i);
      if (tilt) bindTilt(card);
    });
    reveal(cards);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  document.addEventListener("pjax:complete", init);
  document.addEventListener("pjax:success", init);
})(window);
