/* app.js — 电工学（下册）· 教材精讲  交互脚本
   1) KaTeX 离线公式渲染   2) 阅读进度条   3) 目录高亮（scrollspy）
   4) 移动端目录抽屉       5) 插图点击放大   6) 打印前自动展开全部详解  */
(function () {
  "use strict";

  /* ---------- 1. 公式渲染 ---------- */
  function renderMath(root) {
    if (!window.renderMathInElement) return;
    window.renderMathInElement(root || document.body, {
      delimiters: [
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false },
        { left: "$$", right: "$$", display: true }
      ],
      throwOnError: false,
      strict: false,
      output: "html",
      macros: { "\\dd": "\\mathrm{d}" }
    });
  }

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  ready(function () {
    renderMath(document.body);
    initProgress();
    initToc();
    initLightbox();
    initPrint();
    initAnsToggle();
  });

  /* ---------- 2. 进度条 ---------- */
  function initProgress() {
    var bar = document.getElementById("progress");
    if (!bar) return;
    function upd() {
      var h = document.documentElement;
      var max = h.scrollHeight - h.clientHeight;
      bar.style.width = (max > 0 ? Math.min(100, (h.scrollTop / max) * 100) : 0) + "%";
    }
    window.addEventListener("scroll", upd, { passive: true });
    window.addEventListener("resize", upd);
    upd();
  }

  /* ---------- 3/4. 目录：scrollspy + 移动端抽屉 ---------- */
  function initToc() {
    var toc = document.getElementById("toc");
    var btn = document.getElementById("tocbtn");
    var backdrop = null;
    if (toc && btn) {
      btn.addEventListener("click", function () {
        toc.classList.toggle("open");
      });
      if (!backdrop) {
        backdrop = document.createElement("div");
        backdrop.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:85;display:none";
        document.body.appendChild(backdrop);
        backdrop.addEventListener("click", function () {
          toc.classList.remove("open");
          backdrop.style.display = "none";
        });
      }
      toc.addEventListener("click", function (e) {
        if (e.target.tagName === "A") {
          toc.classList.remove("open");
          if (backdrop) backdrop.style.display = "none";
        }
      });
      var mo = new MutationObserver(function () {
        if (backdrop) backdrop.style.display = toc.classList.contains("open") ? "block" : "none";
      });
      mo.observe(toc, { attributes: true, attributeFilter: ["class"] });
    }

    var links = Array.prototype.slice.call(document.querySelectorAll("#toc a[href^='#']"));
    if (!links.length) return;
    var targets = links.map(function (a) {
      var el = document.getElementById(a.getAttribute("href").slice(1));
      return el ? { a: a, el: el } : null;
    }).filter(Boolean);
    var cur = null;
    function setCur(item) {
      if (cur === item) return;
      if (cur) cur.a.classList.remove("cur");
      cur = item;
      if (cur) cur.a.classList.add("cur");
    }
    function onScroll() {
      var y = window.scrollY + 110;
      var found = targets[0];
      for (var i = 0; i < targets.length; i++) {
        if (targets[i].el.getBoundingClientRect().top + window.scrollY <= y) found = targets[i];
        else break;
      }
      // 触底时高亮最后一项
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        found = targets[targets.length - 1];
      }
      setCur(found);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    /* 回到顶部 */
    var top = document.getElementById("totop");
    if (top) {
      window.addEventListener("scroll", function () {
        top.classList.toggle("show", window.scrollY > 520);
      }, { passive: true });
      top.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  }

  /* ---------- 5. 插图点击放大 ---------- */
  function initLightbox() {
    var svgs = document.querySelectorAll("figure.fig svg");
    if (!svgs.length) return;
    var lb = document.createElement("div");
    lb.className = "lightbox";
    lb.innerHTML = '<button class="lb-close" aria-label="关闭">✕</button><div class="lb-in"><div class="lb-fig"></div><div class="lb-cap"></div></div>';
    document.body.appendChild(lb);
    var box = lb.querySelector(".lb-fig");
    var cap = lb.querySelector(".lb-cap");
    function close() { lb.classList.remove("on"); box.innerHTML = ""; }
    svgs.forEach(function (svg) {
      svg.setAttribute("role", "button");
      svg.setAttribute("tabindex", "0");
      svg.setAttribute("aria-label", "点击放大查看");
      function open() {
        var fig = svg.closest("figure");
        var c = fig ? fig.querySelector("figcaption") : null;
        box.innerHTML = "";
        var clone = svg.cloneNode(true);
        clone.style.maxWidth = "100%";
        clone.style.width = "100%";
        clone.style.height = "auto";
        clone.style.cursor = "default";
        box.appendChild(clone);
        cap.innerHTML = c ? c.innerHTML : "";
        lb.classList.add("on");
      }
      svg.addEventListener("click", open);
      svg.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
      });
    });
    lb.addEventListener("click", function (e) { if (e.target === lb) close(); });
    lb.querySelector(".lb-close").addEventListener("click", close);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }

  /* ---------- 7. 一键展开 / 收起全部「答案与解析」 ---------- */
  function initAnsToggle() {
    var ds = Array.prototype.slice.call(document.querySelectorAll("details.sol"));
    if (!ds.length) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "ansbtn";
    btn.className = "ansbtn";
    btn.title = "展开或收起本页全部答案与解析（也可在网址后加 ?ans=1 默认全部展开）";
    document.body.appendChild(btn);
    function allOpen() {
      return ds.every(function (d) { return d.open; });
    }
    function sync() {
      var a = allOpen();
      btn.textContent = a ? "收起全部解析" : "展开全部解析";
      btn.classList.toggle("on", a);
    }
    btn.addEventListener("click", function () {
      var a = allOpen();
      ds.forEach(function (d) { d.open = !a; });
      sync();
    });
    ds.forEach(function (d) { d.addEventListener("toggle", sync); });
    if (/[?&]ans=1(&|$)/.test(location.search) || location.hash === "#ans") {
      ds.forEach(function (d) { d.open = true; });
    }
    sync();
  }

  /* ---------- 6. 打印：展开所有详解，打印后恢复 ---------- */
  function initPrint() {
    var opened = [];
    window.addEventListener("beforeprint", function () {
      opened = [];
      document.querySelectorAll("details:not([open])").forEach(function (d) {
        opened.push(d);
        d.setAttribute("open", "");
      });
    });
    window.addEventListener("afterprint", function () {
      opened.forEach(function (d) { d.removeAttribute("open"); });
      opened = [];
    });
  }
})();
