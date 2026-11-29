/*!
 * 归档 · 时间河流（年 / 月 / 天下钻版）
 * 基于 ui-kit/river/river.js，去除写死配色（颜色全部交给 river.css 的四季变量），
 * 增加年→月→天三级浏览与数值节点。
 *
 * 用法：页面放 <div class="river-shell"> 内含 [data-river] 与 [data-river-level] 按钮，
 * 脚本读取 window.__RIVER_POSTS__ 自动初始化。
 */
(function (global) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";

  var PRESETS = {
    desktop: {
      cardWidth: 220,
      cardHeight: 188,
      gap: 56,
      riverY: 292,
      amplitude: 62,
      wavelength: 620,
      numStep: 200,
      padding: 260,
      lift: 46,
      stepSize: 8
    },
    mobile: {
      cardWidth: 164,
      cardHeight: 166,
      gap: 34,
      riverY: 226,
      amplitude: 42,
      wavelength: 400,
      numStep: 150,
      padding: 120,
      lift: 30,
      stepSize: 14
    }
  };

  var DEFAULTS = {
    breakpoint: 768,
    showGlow: true,
    showParticles: true,
    animateEnter: true,
    emptyText: "暂无文章",
    hintText: "左右拖动浏览 · 点击数字下钻，点击卡片阅读"
  };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function pad2(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function parseDate(value) {
    if (value instanceof Date) return value;
    if (value == null || value === "") return null;
    var d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  function formatDate(value) {
    var d = parseDate(value);
    if (!d) return "";
    return (
      d.getFullYear() + "." + pad2(d.getMonth() + 1) + "." + pad2(d.getDate()) +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes())
    );
  }

  function waveAt(x, cfg) {
    var w = cfg.wavelength;
    return (
      cfg.riverY +
      cfg.amplitude * 0.5 * Math.sin((x / w) * Math.PI * 2) +
      cfg.amplitude * 0.3 * Math.sin((x / (w * 0.6)) * Math.PI * 2 + 1) +
      cfg.amplitude * 0.2 * Math.sin((x / (w * 1.5)) * Math.PI * 2 + 2.5)
    );
  }

  function buildRiverPath(totalWidth, cfg, offsetY) {
    var parts = [];
    var steps = Math.max(1, Math.ceil(totalWidth / cfg.stepSize));
    for (var i = 0; i <= steps; i++) {
      var x = (i / steps) * totalWidth;
      var y = waveAt(x, cfg) + (offsetY || 0);
      parts.push((i === 0 ? "M " : "L ") + x.toFixed(1) + " " + y.toFixed(1));
    }
    return parts.join(" ");
  }

  /** 四季节点图形：一次输出四套，由 river.css 的 html[data-season] 控制显隐 */
  function seasonShapes(scale) {
    var k = (scale || 1).toFixed(2);

    // 春：绿芽
    var spring =
      '<g class="river-shape river-shape--spring" transform="scale(' + k + ')">' +
      '<path class="river-sprout-stem" d="M0 9 L0 -3"></path>' +
      '<path class="river-sprout-leaf" d="M0 -2 C -6 -11, -13 -8, -11 -2 C -9 3, -4 3, 0 -2 Z"></path>' +
      '<path class="river-sprout-leaf" d="M0 -5 C 6 -14, 13 -11, 11 -5 C 9 0, 4 0, 0 -5 Z"></path>' +
      "</g>";

    // 夏：太阳
    var rays = "";
    for (var i = 0; i < 8; i++) {
      var angle = (i * Math.PI) / 4;
      rays +=
        '<line class="river-sun-ray" x1="' + (Math.cos(angle) * 7).toFixed(1) +
        '" y1="' + (Math.sin(angle) * 7).toFixed(1) +
        '" x2="' + (Math.cos(angle) * 10.5).toFixed(1) +
        '" y2="' + (Math.sin(angle) * 10.5).toFixed(1) + '"></line>';
    }
    var summer =
      '<g class="river-shape river-shape--summer" transform="scale(' + k + ')">' +
      '<circle class="river-sun-core" r="5.6"></circle>' +
      rays +
      "</g>";

    // 秋：枫叶
    var autumn =
      '<g class="river-shape river-shape--autumn" transform="scale(' + k + ')">' +
      '<path class="river-leaf-body" d="M0 -12 L3.4 -6 L9 -9 L7.2 -3 L12 0 L7 2.5 L9.5 8 L3.5 6 L0 12 L-3.5 6 L-9.5 8 L-7 2.5 L-12 0 L-7.2 -3 L-9 -9 L-3.4 -6 Z"></path>' +
      '<path class="river-leaf-vein" d="M0 9 L0 -2 M0 2 L-5 -3 M0 2 L5 -3"></path>' +
      "</g>";

    // 冬：冰块
    var winter =
      '<g class="river-shape river-shape--winter" transform="scale(' + k + ')">' +
      '<path class="river-ice-body" d="M0 -11 L9.5 -5.5 L9.5 5.5 L0 11 L-9.5 5.5 L-9.5 -5.5 Z"></path>' +
      '<path class="river-ice-facet" d="M0 -11 L0 11 M-9.5 -5.5 L0 0 L9.5 -5.5 M-9.5 5.5 L0 0 L9.5 5.5"></path>' +
      '<path class="river-ice-shine" d="M-5 -5 L-2 -8"></path>' +
      "</g>";

    return spring + summer + autumn + winter;
  }

  function normalizePosts(input) {
    return (input || [])
      .filter(Boolean)
      .map(function (post) {
        var d = parseDate(post.date || post.published_at || post.created_at);
        return {
          title: post.title || "(无标题)",
          url: post.url || post.path || post.href || "#",
          date: d || null,
          description: post.description || post.excerpt || "",
          category: post.category || (post.categories && post.categories[0]) || ""
        };
      })
      .filter(function (post) {
        return !!post.date;
      })
      .sort(function (a, b) {
        return a.date.getTime() - b.date.getTime();
      });
  }

  /** 把文章整理成 年 → 月 → 天 的树，年/月/天都升序（左旧右新，时间从左到右递增） */
  function buildTree(posts) {
    var years = {};

    posts.forEach(function (post) {
      var d = post.date;
      var y = d.getFullYear();
      var m = d.getMonth() + 1;
      var day = d.getDate();

      if (!years[y]) years[y] = { value: y, count: 0, months: {} };
      var yearNode = years[y];
      yearNode.count += 1;

      if (!yearNode.months[m]) yearNode.months[m] = { value: m, count: 0, days: {} };
      var monthNode = yearNode.months[m];
      monthNode.count += 1;

      if (!monthNode.days[day]) monthNode.days[day] = { value: day, count: 0, posts: [] };
      var dayNode = monthNode.days[day];
      dayNode.count += 1;
      dayNode.posts.push(post);
    });

    return Object.keys(years)
      .map(function (key) {
        return years[key];
      })
      .sort(function (a, b) {
        return a.value - b.value;
      })
      .map(function (yearNode) {
        yearNode.months = Object.keys(yearNode.months)
          .map(function (k) {
            return yearNode.months[k];
          })
          .sort(function (a, b) {
            return a.value - b.value;
          })
          .map(function (monthNode) {
            monthNode.days = Object.keys(monthNode.days)
              .map(function (k) {
                return monthNode.days[k];
              })
              .sort(function (a, b) {
                return a.value - b.value;
              });
            return monthNode;
          });
        return yearNode;
      });
  }

  function mergeOptions(options) {
    var merged = {};
    Object.keys(DEFAULTS).forEach(function (key) {
      merged[key] = DEFAULTS[key];
    });
    var user = options || {};
    Object.keys(user).forEach(function (key) {
      if (key !== "desktop" && key !== "mobile") merged[key] = user[key];
    });
    merged.desktop = Object.assign({}, PRESETS.desktop, user.desktop || {});
    merged.mobile = Object.assign({}, PRESETS.mobile, user.mobile || {});
    return merged;
  }

  function River(root, posts, options) {
    this.root = root;
    this.shell = root.closest ? root.closest(".river-shell") || root.parentNode : root.parentNode;
    this.options = mergeOptions(options);
    this.posts = normalizePosts(posts);
    this.tree = buildTree(this.posts);
    this.totalPosts = this.posts.length;

    this.level = "year";
    /* 时间升序后最新在末尾，默认定位到最新年/月（与原倒序体验一致） */
    var lastYear = this.tree.length ? this.tree[this.tree.length - 1] : null;
    this.year = lastYear ? lastYear.value : null;
    this.month = lastYear && lastYear.months.length ? lastYear.months[lastYear.months.length - 1].value : null;

    this.translateX = 0;
    this.minTranslate = 0;
    this.dragging = false;
    this.suppressClickUntil = 0;
    this.resizeTimer = 0;
    this.reduceMotion =
      typeof global.matchMedia === "function" &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.levelButtons = this.shell
      ? Array.prototype.slice.call(this.shell.querySelectorAll("[data-river-level]"))
      : [];
    this.crumbEl = this.shell ? this.shell.querySelector("[data-river-crumb]") : null;

    this.onResize = this.handleResize.bind(this);
    global.addEventListener("resize", this.onResize);

    this.bindLevels();
    this.render();
  }

  River.prototype.bindLevels = function () {
    var self = this;
    this.levelButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        self.setLevel(btn.getAttribute("data-river-level"));
      });
    });
  };

  River.prototype.currentYear = function () {
    for (var i = 0; i < this.tree.length; i++) {
      if (this.tree[i].value === this.year) return this.tree[i];
    }
    return this.tree[0] || null;
  };

  River.prototype.currentMonth = function () {
    var yearNode = this.currentYear();
    if (!yearNode || !yearNode.months.length) return null;
    for (var i = 0; i < yearNode.months.length; i++) {
      if (yearNode.months[i].value === this.month) return yearNode.months[i];
    }
    return yearNode.months[0];
  };

  River.prototype.setLevel = function (level, year, month) {
    var yearNode = this.currentYear();
    if (!yearNode) {
      this.level = "year";
      this.render();
      return;
    }

    if (year != null) this.year = year;

    yearNode = this.currentYear();
    if (!yearNode) {
      this.level = "year";
      this.render();
      return;
    }

    if (level === "month" || level === "day") {
      this.year = yearNode.value;
      var monthNode = this.currentMonth();
      if (month != null) {
        this.month = month;
      } else if (!monthNode) {
        this.month = yearNode.months.length ? yearNode.months[0].value : null;
      }
      if (level === "day" && !yearNode.months.length) level = "year";
      else if (level === "day" && !this.currentMonth()) level = "month";
    }

    this.level = level;
    this.render();
  };

  River.prototype.getItems = function () {
    var items = [];
    var yearNode = this.currentYear();

    if (!yearNode) return items;

    if (this.level === "year") {
      this.tree.forEach(function (y) {
        items.push({ type: "year", value: y.value });
      });
      return items;
    }

    if (this.level === "month") {
      yearNode.months.forEach(function (m) {
        items.push({ type: "month", value: m.value });
      });
      return items;
    }

    var monthNode = this.currentMonth();
    if (!monthNode) return items;

    monthNode.days.forEach(function (dayNode) {
      items.push({
        type: "day",
        value: dayNode.value,
        label: pad2(monthNode.value) + "." + pad2(dayNode.value),
        count: dayNode.count
      });
      dayNode.posts.forEach(function (post) {
        items.push({ type: "post", post: post });
      });
    });

    return items;
  };

  River.prototype.updateHeader = function () {
    var self = this;
    this.levelButtons.forEach(function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-river-level") === self.level);
    });

    if (this.crumbEl) {
      var text = "全部 " + this.totalPosts + " 篇";
      if (this.level === "month" && this.year) text = this.year + " 年";
      if (this.level === "day" && this.year && this.month) text = this.year + " 年 " + this.month + " 月";
      this.crumbEl.textContent = text;
    }
  };

  River.prototype.render = function () {
    var options = this.options;
    var mobile = global.innerWidth < options.breakpoint;
    var cfg = Object.assign({}, mobile ? options.mobile : options.desktop, { mobile: mobile });
    var root = this.root;
    var items = this.getItems();

    this.cfg = cfg;
    this.items = items;
    root.innerHTML = "";
    root.classList.add("river");
    this.updateHeader();

    if (!items.length) {
      var empty = document.createElement("div");
      empty.className = "river-empty";
      empty.textContent = options.emptyText;
      root.appendChild(empty);
      return;
    }

    var viewWidth = root.clientWidth || (root.parentNode ? root.parentNode.clientWidth : 0) || global.innerWidth;
    var numericLevel = this.level !== "day";

    // 年 / 月层没有卡片，河流用更紧凑的高度居中显示
    if (numericLevel) {
      cfg = Object.assign({}, cfg, {
        riverY: mobile ? 120 : 160,
        amplitude: mobile ? 30 : 44
      });
    }

    var layout = this.layoutItems(items, cfg, viewWidth);

    // 数字节点移到河道上下两侧，需要额外的上下空间
    var svgTop = numericLevel ? -80 : -100;
    var svgHeight = numericLevel
      ? cfg.riverY + cfg.amplitude + 160 - svgTop
      : cfg.riverY + cfg.amplitude + cfg.cardHeight + 150 - svgTop;

    var viewport = document.createElement("div");
    viewport.className = "river-viewport";
    viewport.setAttribute("tabindex", "0");
    viewport.setAttribute("role", "region");
    viewport.setAttribute("aria-label", "文章时间河流，可左右拖动");
    viewport.style.height = svgHeight + "px";

    var track = document.createElement("div");
    track.className = "river-track";
    track.style.width = layout.totalWidth + "px";
    track.style.height = svgHeight + "px";

    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "river-svg");
    svg.setAttribute("width", layout.totalWidth);
    svg.setAttribute("height", svgHeight);
    svg.setAttribute("viewBox", "0 " + svgTop + " " + layout.totalWidth + " " + svgHeight);
    svg.setAttribute("aria-hidden", "true");

    var cards = document.createElement("div");
    cards.className = "river-cards";

    track.appendChild(svg);
    track.appendChild(cards);
    viewport.appendChild(track);
    root.appendChild(viewport);

    this.viewport = viewport;
    this.track = track;
    this.svg = svg;
    this.cards = cards;
    this.svgTop = svgTop;

    this.renderSvg(cfg, layout);
    this.renderItems(cfg, layout);

    this.bindDrag();

    var self = this;
    var applyPosition = function () {
      var vw = self.viewport.clientWidth || self.root.clientWidth || global.innerWidth;
      self.minTranslate = Math.min(0, vw - layout.totalWidth);
      var initial = 0;
      if (self.level === "day") {
        /* 时间升序后最新在最右，默认滚到最右端先看最新 */
        initial = self.minTranslate;
      }
      self.setTranslate(clamp(initial, self.minTranslate, 0), false);
    };
    applyPosition();

    var hint = document.createElement("p");
    hint.className = "river-hint";
    hint.textContent = options.hintText;
    root.appendChild(hint);

    if (options.animateEnter && !this.reduceMotion) this.playEnter();
  };

  /** 计算每个节点的 x 坐标与画布总宽 */
  River.prototype.layoutItems = function (items, cfg, viewWidth) {
    var positions = [];
    var totalWidth;
    var isNumeric = this.level !== "day";

    if (isNumeric) {
      var n = items.length;
      if (n === 1) {
        positions.push(viewWidth / 2);
        totalWidth = viewWidth;
      } else {
        var step = clamp((viewWidth - 200) / (n - 1), cfg.numStep, 340);
        var span = (n - 1) * step;
        var left = Math.max(90, (viewWidth - span) / 2);
        for (var i = 0; i < n; i++) positions.push(left + i * step);
        totalWidth = Math.max(viewWidth, span + left * 2);
      }
    } else {
      var stepD = cfg.cardWidth + cfg.gap;
      for (var j = 0; j < items.length; j++) positions.push(cfg.padding + j * stepD);
      totalWidth = Math.max(
        viewWidth,
        cfg.padding * 2 + (items.length - 1) * stepD + cfg.cardWidth
      );
    }

    return { positions: positions, totalWidth: totalWidth, step: isNumeric ? 0 : cfg.cardWidth + cfg.gap };
  };

  River.prototype.renderSvg = function (cfg, layout) {
    var uid = "river-" + (++River.seq);
    this.uid = uid;
    var mainPath = buildRiverPath(layout.totalWidth, cfg, 0);
    var bottomPath = buildRiverPath(layout.totalWidth, cfg, 12);
    var useGlow = this.options.showGlow && !cfg.mobile;
    var useParticles = this.options.showParticles && !cfg.mobile && !this.reduceMotion;

    var defs =
      "<defs>" +
      '<linearGradient id="' + uid + '-grad" x1="0%" y1="0%" x2="100%" y2="0%">' +
      '<stop offset="0%" class="river-stop" stop-opacity="0"></stop>' +
      '<stop offset="5%" class="river-stop" stop-opacity="0.55"></stop>' +
      '<stop offset="50%" class="river-stop river-stop-mid" stop-opacity="0.7"></stop>' +
      '<stop offset="95%" class="river-stop" stop-opacity="0.55"></stop>' +
      '<stop offset="100%" class="river-stop" stop-opacity="0"></stop>' +
      "</linearGradient>" +
      '<linearGradient id="' + uid + '-grad-dim" x1="0%" y1="0%" x2="100%" y2="0%">' +
      '<stop offset="0%" class="river-stop" stop-opacity="0"></stop>' +
      '<stop offset="50%" class="river-stop river-stop-mid" stop-opacity="0.35"></stop>' +
      '<stop offset="100%" class="river-stop" stop-opacity="0"></stop>' +
      "</linearGradient>";

    if (useGlow) {
      defs +=
        '<filter id="' + uid + '-glow" x="-5%" y="-20%" width="110%" height="140%">' +
        '<feGaussianBlur in="SourceGraphic" stdDeviation="6"></feGaussianBlur>' +
        "</filter>" +
        '<filter id="' + uid + '-dot" x="-100%" y="-100%" width="300%" height="300%">' +
        '<feGaussianBlur in="SourceGraphic" stdDeviation="3"></feGaussianBlur>' +
        "</filter>";
    }
    defs += "</defs>";

    var particles = "";
    if (useParticles) {
      particles = '<path id="' + uid + '-flow" d="' + mainPath + '" fill="none" stroke="none"></path>';
      [0, 0.34, 0.68].forEach(function (offset, index) {
        var dur = 9 + index * 1.6;
        particles +=
          '<circle class="river-dot" r="4" filter="url(#' + uid + '-dot)">' +
          '<animateMotion dur="' + dur + 's" repeatCount="indefinite" begin="' +
          (offset * dur).toFixed(1) + 's">' +
          '<mpath href="#' + uid + '-flow"></mpath>' +
          "</animateMotion></circle>";
      });
    }

    var paths =
      '<path class="river-path river-path-bottom" d="' + bottomPath +
      '" fill="none" stroke="url(#' + uid + '-grad-dim)" stroke-width="2" opacity="0.18"></path>' +
      (useGlow
        ? '<path class="river-path river-path-glow" d="' + mainPath +
          '" fill="none" stroke="url(#' + uid + '-grad)" stroke-width="26" opacity="0.26" filter="url(#' +
          uid + '-glow)"></path>'
        : "") +
      '<path class="river-path river-path-main" d="' + mainPath +
      '" fill="none" stroke="url(#' + uid + '-grad)" stroke-width="' + (cfg.mobile ? 4.5 : 6.5) +
      '" stroke-linecap="round"></path>';

    this.svg.innerHTML = defs + particles + paths + '<g class="river-items"></g>';
    this.itemsLayer = this.svg.querySelector(".river-items");
    this.useGlow = useGlow;
  };

  River.prototype.renderItems = function (cfg, layout) {
    var self = this;
    var html = [];
    var svgNodes = [];
    var svgTop = this.svgTop;
    var uid = this.uid;
    var useGlow = this.useGlow;
    var labelOffset = cfg.mobile ? 72 : 92;

    function spark(dx, dy, r, delay, scale) {
      return (
        '<circle class="river-glow-spark" cx="' + (dx * scale).toFixed(1) +
        '" cy="' + (dy * scale).toFixed(1) + '" r="' + r +
        '" style="animation-delay:' + delay + 's"></circle>'
      );
    }

    // 高光粒子节点：外圈光晕 + 四季图形 + 四周粒子
    function glowNode(cx, wy, scale) {
      var s = scale || 1;
      return (
        '<g class="river-glow" transform="translate(' + cx.toFixed(1) + " " + wy.toFixed(1) + ')">' +
        '<circle class="river-glow-halo" r="' + (19 * s).toFixed(1) + '"' +
        (useGlow ? ' filter="url(#' + uid + '-glow)"' : "") + "></circle>" +
        seasonShapes(s) +
        spark(15, 0, 3, -0.3, s) +
        spark(-12, 8, 2.6, -1.4, s) +
        spark(9, -13, 2.8, -2.1, s) +
        spark(-10, -11, 2.2, -0.9, s) +
        spark(0, 16, 2, -1.8, s) +
        spark(-15, -4, 1.9, -2.5, s) +
        "</g>"
      );
    }

    this.items.forEach(function (item, index) {
      var x = layout.positions[index];
      var cx = item.type === "post" ? x + cfg.cardWidth / 2 : x;
      var wy = waveAt(cx, cfg);
      var wyTop = wy - svgTop;

      if (item.type === "year" || item.type === "month") {
        var level = item.type === "year" ? "month" : "day";
        var above = index % 2 === 0;
        var labelY = wy + (above ? -labelOffset : labelOffset);
        var guideEndY = labelY + (above ? 38 : -38);
        var guideId = uid + "-guide-" + index;

        // 指引线 + 流动粒子：从河流节点指向河道外侧的年份/月份标签
        var guideDot = "";
        if (!self.reduceMotion) {
          guideDot =
            '<circle class="river-guide-dot" r="2.4">' +
            '<animateMotion dur="1.8s" repeatCount="indefinite">' +
            '<mpath href="#' + guideId + '"></mpath>' +
            "</animateMotion></circle>";
        }

        svgNodes.push(
          '<path id="' + guideId + '" class="river-guide" d="M ' + cx.toFixed(1) + " " +
          wy.toFixed(1) + " L " + cx.toFixed(1) + " " + guideEndY.toFixed(1) + '"></path>' +
          guideDot +
          glowNode(cx, wy, 1.65) +
          '<circle class="river-node-hit" data-level="' + level +
          '" data-value="' + item.value + '" cx="' + cx.toFixed(1) +
          '" cy="' + wy.toFixed(1) + '" r="26"></circle>'
        );

        html.push(
          '<button type="button" class="river-num" data-level="' + level +
          '" data-value="' + item.value + '" style="left:' + cx.toFixed(1) +
          "px;top:" + (labelY - svgTop).toFixed(1) + 'px">' +
          '<span class="river-num-text">' + esc(item.value) + "</span>" +
          "</button>"
        );
        return;
      }

      if (item.type === "day") {
        svgNodes.push(glowNode(cx, wy, 1.0));
        html.push(
          '<span class="river-day" style="left:' + cx.toFixed(1) + "px;top:" + (wyTop - 20).toFixed(1) + 'px">' +
          '<span>' + esc(item.label) + "</span></span>"
        );
        return;
      }

      var post = item.post;
      var above = index % 2 === 0;
      var cardY = above ? wy - cfg.lift - cfg.cardHeight : wy + cfg.lift;
      var top = cardY - svgTop;
      var lineStartY = above ? cardY + cfg.cardHeight : cardY;

      svgNodes.push(
        '<line class="river-connector" x1="' + cx.toFixed(1) + '" y1="' + lineStartY.toFixed(1) +
        '" x2="' + cx.toFixed(1) + '" y2="' + wy.toFixed(1) + '"></line>' +
        glowNode(cx, wy, 1.35) +
        '<text class="river-time" x="' + cx.toFixed(1) + '" y="' + (wy + (above ? 18 : -10)).toFixed(1) +
        '" text-anchor="middle">' + esc(formatDate(post.date)) + "</text>"
      );

      html.push(
        '<a class="river-card" href="' + esc(post.url) + '" data-index="' + index +
        '" style="left:' + x + "px;top:" + top + "px;width:" + cfg.cardWidth +
        "px;height:" + cfg.cardHeight + 'px">' +
        '<span class="river-card-body">' +
        '<span class="river-card-title">' + esc(post.title) + "</span>" +
        (post.description
          ? '<span class="river-card-desc">' + esc(post.description) + "</span>"
          : "") +
        '<span class="river-card-meta">' +
        (post.category
          ? '<span class="river-card-cat">' + esc(post.category) + "</span>"
          : "<span></span>") +
        '<span class="river-card-date">' + esc(formatDate(post.date)) + "</span>" +
        "</span>" +
        "</span>" +
        "</a>"
      );
    });

    this.itemsLayer.innerHTML = svgNodes.join("");
    this.cards.innerHTML = html.join("");

    // 河流上的季节节点与外侧的年份/月份按钮共用下钻逻辑
    function bindDive(selector) {
      Array.prototype.forEach.call(self.root.querySelectorAll(selector), function (node) {
        node.addEventListener("click", function (event) {
          event.preventDefault();
          var level = node.getAttribute("data-level");
          var value = parseInt(node.getAttribute("data-value"), 10);
          if (level === "month") {
            self.setLevel("month", value, null);
          } else {
            self.setLevel("day", self.year, value);
          }
        });
      });
    }

    bindDive(".river-num");
    bindDive(".river-node-hit");
  };

  River.prototype.setTranslate = function (value, animate) {
    var next = clamp(value, this.minTranslate, 0);
    this.translateX = next;
    if (this.track) {
      this.track.style.transition = animate
        ? "transform .35s cubic-bezier(.22,.61,.36,1)"
        : "none";
      this.track.style.transform = "translate3d(" + next + "px,0,0)";
    }
  };

  River.prototype.bindDrag = function () {
    var self = this;
    var startX = 0;
    var startTranslate = 0;
    var moved = 0;
    var pointerId = null;
    var captured = false;

    /* 关键：按下时不立刻 setPointerCapture。
       一旦在 pointerdown 捕获，浏览器会把随后的 click 重定向到 viewport，
       导致年/月按钮自身的 click handler 收不到事件（表现为"点击无跳转"）。
       这里延迟到指针真正移动超过阈值后才捕获，纯点击不捕获。 */
    function onDown(event) {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      /* 落在年/月按钮、命中区或文章链接上时，不启动拖动，让 click 正常触发 */
      if (event.target && event.target.closest &&
          event.target.closest(".river-num, .river-node-hit, a")) {
        pointerId = null;
        return;
      }
      moved = 0;
      startX = event.clientX;
      startTranslate = self.translateX;
      pointerId = event.pointerId;
      captured = false;
    }

    function ensureCapture() {
      if (captured) return;
      captured = true;
      self.dragging = true;
      self.viewport.classList.add("is-dragging");
      if (self.viewport.setPointerCapture && pointerId !== null) {
        try {
          self.viewport.setPointerCapture(pointerId);
        } catch (err) {
          /* 忽略 */
        }
      }
    }

    function onMove(event) {
      if (pointerId === null) return;
      if (event.pointerId !== undefined && event.pointerId !== pointerId) return;
      var delta = event.clientX - startX;
      moved = Math.max(moved, Math.abs(delta));
      if (moved < 4) return;
      ensureCapture();
      self.setTranslate(startTranslate + delta, false);
    }

    function onUp(event) {
      if (pointerId === null) return;
      if (event && event.pointerId !== undefined && event.pointerId !== pointerId) return;
      pointerId = null;
      var wasDragging = self.dragging;
      self.dragging = false;
      self.viewport.classList.remove("is-dragging");
      if (captured && self.viewport.releasePointerCapture) {
        var releasedId = event && event.pointerId !== undefined ? event.pointerId : null;
        try {
          if (releasedId !== null) self.viewport.releasePointerCapture(releasedId);
        } catch (err) {
          /* 忽略 */
        }
      }
      captured = false;
      if (moved > 6) self.suppressClickUntil = Date.now() + 250;
      void wasDragging;
    }

    this.viewport.addEventListener("pointerdown", onDown);
    this.viewport.addEventListener("pointermove", onMove);
    this.viewport.addEventListener("pointerup", onUp);
    this.viewport.addEventListener("pointercancel", onUp);
    this.viewport.addEventListener(
      "click",
      function (event) {
        if (Date.now() < self.suppressClickUntil) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      true
    );
    this.viewport.addEventListener("dragstart", function (event) {
      event.preventDefault();
    });
    this.viewport.addEventListener("keydown", function (event) {
      if (event.key === "ArrowLeft") {
        self.setTranslate(self.translateX + 320, true);
      } else if (event.key === "ArrowRight") {
        self.setTranslate(self.translateX - 320, true);
      }
    });
  };

  River.prototype.playEnter = function () {
    var paths = this.svg.querySelectorAll(".river-path-main, .river-path-glow");
    var length = 0;

    Array.prototype.forEach.call(paths, function (path) {
      if (typeof path.getTotalLength !== "function") return;
      try {
        length = Math.max(length, path.getTotalLength());
      } catch (err) {
        /* 忽略 */
      }
    });

    if (!length) return;

    Array.prototype.forEach.call(paths, function (path) {
      path.style.strokeDasharray = length;
      path.style.strokeDashoffset = length;
    });

    global.requestAnimationFrame(function () {
      Array.prototype.forEach.call(paths, function (path) {
        path.style.strokeDashoffset = "0";
      });
    });
  };

  River.prototype.handleResize = function () {
    var self = this;
    if (this.resizeTimer) global.clearTimeout(this.resizeTimer);
    this.resizeTimer = global.setTimeout(function () {
      self.render();
    }, 180);
  };

  River.prototype.destroy = function () {
    global.removeEventListener("resize", this.onResize);
    if (this.resizeTimer) global.clearTimeout(this.resizeTimer);
    this.root.innerHTML = "";
    this.root.classList.remove("river");
    delete this.root.__hexoRiver;
  };

  River.seq = 0;

  function init(root, posts, options) {
    var element = typeof root === "string" ? document.querySelector(root) : root;
    if (!element) return null;
    if (element.__hexoRiver) element.__hexoRiver.destroy();
    var river = new River(element, posts, options);
    element.__hexoRiver = river;
    return river;
  }

  function readPosts() {
    if (Array.isArray(global.__RIVER_POSTS__)) return global.__RIVER_POSTS__;
    var el = document.querySelector("[data-river-data]");
    if (!el) return null;
    try {
      var data = JSON.parse(el.textContent || el.innerHTML || "[]");
      return Array.isArray(data) ? data : null;
    } catch (err) {
      return null;
    }
  }

  function autoInit() {
    var nodes = document.querySelectorAll("[data-river]");
    var posts = readPosts();
    if (!posts) return;
    Array.prototype.forEach.call(nodes, function (element) {
      if (element.__hexoRiver) return;
      init(element, posts);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoInit);
  } else {
    autoInit();
  }
  document.addEventListener("pjax:complete", autoInit);
  document.addEventListener("pjax:success", autoInit);

  global.HexoRiver = {
    init: init,
    auto: autoInit,
    waveAt: waveAt,
    buildRiverPath: buildRiverPath
  };
})(window);
