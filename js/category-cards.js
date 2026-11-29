/*!
 * 分类页 · 玻璃卡片矩阵交互
 * 1) 每张顶层卡片一个独立色相（黄金角 137.508°，与标签页同策略），子分类继承；
 * 2) 滚动进入视口时渐入（IntersectionObserver，降级直接显示）；
 * 3) 鼠标移动写入 --cat-mx/--cat-my 供 CSS 光斑使用；
 * 季节色相由 CSS 的 html[data-season] 负责，无需 JS 同步；
 * pjax 往返后重新初始化。
 */
(function (global) {
  "use strict";

  var GOLDEN_ANGLE = 137.508;

  function paintCard(card, index) {
    var hue = (index * GOLDEN_ANGLE + 12) % 360;
    var sat = 68 + (index % 3) * 6;
    card.style.setProperty("--cat-hue", hue.toFixed(1));
    card.style.setProperty("--cat-sat", String(sat));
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
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    cards.forEach(function (c) { io.observe(c); });
  }

  function bindAura(card) {
    card.addEventListener("pointermove", function (e) {
      var rect = card.getBoundingClientRect();
      card.style.setProperty("--cat-mx", ((e.clientX - rect.left) / rect.width * 100).toFixed(1) + "%");
      card.style.setProperty("--cat-my", ((e.clientY - rect.top) / rect.height * 100).toFixed(1) + "%");
    });
  }

  function init() {
    var garden = document.querySelector("#page .cat-garden");
    if (!garden || garden.__catCardsReady) return;

    var cards = Array.prototype.slice.call(garden.querySelectorAll(".cat-card"));
    if (!cards.length) return;

    garden.__catCardsReady = true;
    cards.forEach(function (card, i) {
      paintCard(card, i);
      bindAura(card);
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
