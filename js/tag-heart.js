/*!
 * 标签页 · 爱心拼图布局
 * 用爱心隐函数逐行求「可用区间」（顶部两个心形凸起会被识别成两段），
 * 再把标签从窄到宽填进去；字号随文章数变化，
 * 用二分法找到「刚好填满爱心」的基准字号。
 */
(function (global) {
  "use strict";

  var HEART_BOUND_X = 1.2;
  var HEART_TOP = 1.18;
  var HEART_BOTTOM = -1.3;

  function insideHeart(x, y) {
    var a = x * x + y * y - 1;
    return a * a * a - x * x * y * y * y <= 0;
  }

  /** 某一高度上的连续可用区间（归一化坐标） */
  function segmentsAt(y, steps) {
    var segs = [];
    var start = null;
    var stepX = (HEART_BOUND_X * 2) / steps;
    for (var i = 0; i <= steps; i++) {
      var x = -HEART_BOUND_X + i * stepX;
      var inside = insideHeart(x, y);
      if (inside && start === null) start = x;
      if (!inside && start !== null) {
        segs.push([start, x - stepX]);
        start = null;
      }
    }
    if (start !== null) segs.push([start, HEART_BOUND_X]);
    return segs.filter(function (seg) {
      return seg[1] - seg[0] > 0.02;
    });
  }

  function layoutHeart(box, items) {
    var W = box.clientWidth;
    if (!W) return null;

    var canvas = document.createElement("canvas");
    var ctx = canvas.getContext("2d");

    // 小标签先排上方窄处，大标签自然落进中部最宽的位置
    var sorted = items.slice().sort(function (a, b) {
      return a.count - b.count;
    });
    var maxCount = 1;
    var minCount = Infinity;
    sorted.forEach(function (item) {
      maxCount = Math.max(maxCount, item.count);
      minCount = Math.min(minCount, item.count);
    });
    var countSpan = Math.max(1, maxCount - minCount);
    sorted.forEach(function (item) {
      item.norm = Math.pow((item.count - minCount) / countSpan, 0.55);
    });

    var H = Math.round(Math.min(W * 0.92, 720));

    function measure(text, fs) {
      ctx.font = "600 " + fs + "px 'Noto Sans SC', -apple-system, 'Segoe UI', sans-serif";
      return ctx.measureText(text).width;
    }

    function attempt(base) {
      var rowH = base * 2.05;
      var rowCount = Math.floor(H / rowH);
      if (rowCount < 4) return null;

      var gap = Math.max(4, base * 0.55);
      var rows = [];
      for (var r = 0; r < rowCount; r++) {
        var yNorm = HEART_TOP - ((r + 0.5) / rowCount) * (HEART_TOP - HEART_BOTTOM);
        var rawSegs = segmentsAt(yNorm, 160);
        var segs = rawSegs.map(function (seg) {
          var x0 = ((seg[0] + HEART_BOUND_X) / (HEART_BOUND_X * 2)) * W;
          var x1 = ((seg[1] + HEART_BOUND_X) / (HEART_BOUND_X * 2)) * W;
          return { x0: x0, width: Math.max(0, x1 - x0), used: 0, items: [] };
        }).filter(function (seg) {
          return seg.width > base * 1.4;
        });
        rows.push({ segs: segs });
      }

      var rowIndex = 0;
      var segIndex = 0;

      for (var i = 0; i < sorted.length; i++) {
        var item = sorted[i];
        var fs = base * (0.7 + 0.55 * item.norm);
        /* 彩色标签有 11px 左右内边距与 1px 边框，宽度估算要计入，避免相邻色块重叠 */
        var width = measure(item.text, fs) + fs * 0.7 + 26;

        if (width > W * 0.9) return null;

        while (rowIndex < rowCount) {
          var row = rows[rowIndex];
          var seg = row.segs[segIndex];
          if (!seg) {
            rowIndex++;
            segIndex = 0;
            continue;
          }
          var need = seg.items.length ? seg.used + gap + width : width;
          if (need <= seg.width) break;
          segIndex++;
        }
        if (rowIndex >= rowCount) return null;

        var target = rows[rowIndex].segs[segIndex];
        target.items.push({ item: item, fs: fs, width: width });
        target.used += (target.items.length > 1 ? gap : 0) + width;
      }

      return { base: base, rowH: rowH, gap: gap, rows: rows, H: H, W: W };
    }

    var lo = 5.5;
    var hi = 30;
    var best = null;
    for (var step = 0; step < 14; step++) {
      var mid = (lo + hi) / 2;
      var result = attempt(mid);
      if (result) {
        best = result;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    if (!best) best = attempt(5);
    return best;
  }

  function applyLayout(box, layout) {
    var rowH = layout.rowH;

    box.style.height = layout.H + "px";
    box.classList.add("is-ready");

    layout.rows.forEach(function (row, rowIndex) {
      var centerY = rowIndex * rowH + rowH / 2;

      row.segs.forEach(function (seg) {
        var cursor = seg.x0 + (seg.width - seg.used) / 2;
        seg.items.forEach(function (entry) {
          var el = entry.item.el;
          el.style.display = "";
          el.style.fontSize = entry.fs.toFixed(1) + "px";
          el.style.left = (cursor + entry.width / 2).toFixed(1) + "px";
          el.style.top = centerY.toFixed(1) + "px";
          cursor += entry.width + layout.gap;
        });
      });
    });

    // 极端情况下（标签过多）没排进去的隐藏，避免破坏形状
    Array.prototype.forEach.call(box.querySelectorAll(".tag-heart-item"), function (el) {
      if (!el.style.fontSize) el.style.display = "none";
    });
  }

  /* 每个标签一个独立颜色：按序号用黄金角(137.5°)铺满色环，
     相邻标签色相间隔最大，119 个标签也不易撞色；序号来自按文章数的稳定排序，
     因此同一标签刷新后颜色一致。 */
  var GOLDEN_ANGLE = 137.508;
  function paintTag(el, index) {
    var hue = (index * GOLDEN_ANGLE) % 360;
    // 黄金角在末尾会绕回，加一点序号偏移让相邻序号永远不重合
    var sat = 66 + (index % 3) * 6;
    var light = 56 + (index % 4) * 3;
    el.style.setProperty("--tag-hue", hue.toFixed(1));
    el.style.setProperty("--tag-sat", String(sat));
    el.style.setProperty("--tag-light", String(light));
  }

  function init() {
    var box = document.getElementById("tag-heart");
    if (!box || box.__tagHeartReady) return;

    var items = Array.prototype.slice
      .call(box.querySelectorAll(".tag-heart-item"))
      .map(function (el, index) {
        var text = el.textContent.trim();
        paintTag(el, index);
        return {
          el: el,
          text: text,
          count: parseInt(el.getAttribute("data-count"), 10) || 1
        };
      });

    if (!items.length) return;

    box.__tagHeartReady = true;

    function render() {
      var layout = layoutHeart(box, items);
      if (layout) applyLayout(box, layout);
      else box.classList.add("is-ready");
    }

    render();

    var timer = 0;
    global.addEventListener("resize", function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        if (document.getElementById("tag-heart") === box) render();
      }, 180);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
  document.addEventListener("pjax:complete", init);
  document.addEventListener("pjax:success", init);
})(window);
