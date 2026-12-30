/* app.js — 公式渲染、回到顶部、侧边目录高亮、答案打印支持 */
(function () {
  "use strict";

  function renderMath() {
    if (window.renderMathInElement) {
      renderMathInElement(document.body, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "\\[", right: "\\]", display: true },
          { left: "\\(", right: "\\)", display: false }
        ],
        throwOnError: false,
        strict: false,
        trust: true,
        macros: { "\\dd": "\\mathrm{d}", "\\ov": ["\\overline{#1}", 1] }
      });
    }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", renderMath);
  else renderMath();

  document.addEventListener("DOMContentLoaded", function () {
    /* 回到顶部 */
    var btn = document.getElementById("totop");
    if (btn) {
      window.addEventListener("scroll", function () {
        btn.classList.toggle("show", window.scrollY > 500);
      }, { passive: true });
      btn.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    /* 侧边栏当前页高亮（构建期已加 cur，这里做滚动小节高亮预留） */
    var sideLinks = Array.prototype.slice.call(document.querySelectorAll(".sidenav a"));
    sideLinks.forEach(function (a) {
      var href = a.getAttribute("href") || "";
      if (href.indexOf("#") === -1) return;
    });

    /* 练习答案：点击“显示解析”时确保 KaTeX 已渲染（defer 通常已完成） */
    document.querySelectorAll("details.exercise").forEach(function (d) {
      d.addEventListener("toggle", function () {
        if (d.open) {
          d.classList.add("opened");
          if (window.renderMathInElement) {
            renderMathInElement(d, {
              delimiters: [
                { left: "$$", right: "$$", display: true },
                { left: "\\(", right: "\\)", display: false }
              ],
              throwOnError: false, strict: false
            });
          }
        }
      });
    });

    /* 键盘：/ 聚焦搜索预留 */
  });
})();
