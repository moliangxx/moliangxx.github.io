/* ============================================================
 * circuit.js  —  电工学 SVG 元件库 + 声明式接线渲染器
 * 用法：
 *   CKT.draw("divId", {
 *     width:560, height:360,
 *     parts:[ {id:"Rb", type:"resistor", x:180,y:120, rot:90,
 *              label:"R_B", value:"100 kΩ"} , ... ],
 *     wires:[ ["VCC.a","Rb.a"], {via:[[..]] , pts:[...]} , ... ],
 *     dots:[[180,80],"Q1.b"],
 *     texts:[{x:..,y:..,t:"+V_CC",cls:"netlabel"}]
 *   });
 * 引脚用 "元件id.引脚名" 引用；wires 自动正交走线，可用 via 给折点。
 * 所有符号为教材常用 IEC/国标风格，文字不随元件旋转。
 * ============================================================ */
(function (global) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const D2R = Math.PI / 180;

  function rotPt(p, deg) {
    if (!deg) return [p[0], p[1]];
    const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R);
    return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  }
  function add(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
  function f(n) { return (Math.round(n * 100) / 100).toString(); }

  /* ---------- 元件定义：局部坐标，默认引脚沿 x 轴 ---------- */
  const T = {
    /* 两端元件公共引线由各 shape 自行给出，引脚在 ±28 */
    resistor(o) {
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-20" y2="0" class="wire"/>
                <rect x="-20" y="-9" width="40" height="18" class="shape"/>
                <line x1="20" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [
          { x: 0, y: -15, t: o.label || "", cls: "wlabel", anchor: "middle" },
          { x: 0, y: 25, t: o.value || "", cls: "vlabel", anchor: "middle" }
        ]
      };
    },
    capacitor(o) {
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-3" y2="0" class="wire"/>
                <line x1="-3" y1="-11" x2="-3" y2="11" class="shape" style="fill:none"/>
                <line x1="3" y1="-11" x2="3" y2="11" class="shape" style="fill:none"/>
                <line x1="3" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [
          { x: 0, y: -16, t: o.label || "", cls: "wlabel", anchor: "middle" },
          { x: 0, y: 26, t: o.value || "", cls: "vlabel", anchor: "middle" }
        ]
      };
    },
    cap_pol(o) {
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-2" y2="0" class="wire"/>
                <line x1="-2" y1="-12" x2="-2" y2="12" class="shape" style="fill:none;stroke-width:2.4"/>
                <path d="M4,-12 Q11,0 4,12" class="shape" style="fill:none;stroke-width:2.4"/>
                <line x1="7.5" y1="0" x2="28" y2="0" class="wire"/>
                <text x="-16" y="-8" class="wlabel" style="font-size:13px" text-anchor="middle">+</text>`,
        labels: [
          { x: 0, y: -18, t: o.label || "", cls: "wlabel", anchor: "middle" },
          { x: 0, y: 28, t: o.value || "", cls: "vlabel", anchor: "middle" }
        ]
      };
    },
    inductor(o) {
      let arcs = "";
      for (let i = 0; i < 4; i++) arcs += `<path d="M${-24 + i * 12},0 a6,6 0 0 1 12,0" class="wire"/>`;
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-24" y2="0" class="wire"/>${arcs}
                <line x1="24" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [
          { x: 0, y: -15, t: o.label || "", cls: "wlabel", anchor: "middle" },
          { x: 0, y: 25, t: o.value || "", cls: "vlabel", anchor: "middle" }
        ]
      };
    },
    diode(o) {
      return {
        pins: { a: [-28, 0], k: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-12" y2="0" class="wire"/>
                <path d="M-12,-9 L-12,9 L6,0 Z" class="shape"/>
                <line x1="9" y1="-10" x2="9" y2="10" class="shape" style="fill:none"/>
                <line x1="9" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [
          { x: -2, y: -16, t: o.label || "", cls: "wlabel", anchor: "middle" },
          { x: -2, y: 26, t: o.value || "", cls: "vlabel", anchor: "middle" }
        ]
      };
    },
    zener(o) {
      return {
        pins: { a: [-28, 0], k: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-12" y2="0" class="wire"/>
                <path d="M-12,-9 L-12,9 L6,0 Z" class="shape"/>
                <line x1="9" y1="-10" x2="9" y2="10" class="shape" style="fill:none"/>
                <line x1="9" y1="-10" x2="4" y2="-14" class="wire"/>
                <line x1="9" y1="10" x2="14" y2="14" class="wire"/>
                <line x1="9" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [
          { x: -2, y: -17, t: o.label || "", cls: "wlabel", anchor: "middle" },
          { x: -2, y: 27, t: o.value || "", cls: "vlabel", anchor: "middle" }
        ]
      };
    },
    led(o) {
      return {
        pins: { a: [-28, 0], k: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-12" y2="0" class="wire"/>
                <path d="M-12,-9 L-12,9 L6,0 Z" class="shape"/>
                <line x1="9" y1="-10" x2="9" y2="10" class="shape" style="fill:none"/>
                <line x1="9" y1="0" x2="28" y2="0" class="wire"/>
                <line x1="2" y1="-12" x2="13" y2="-22" class="wire" marker-end="url(#cktArr)"/>
                <line x1="10" y1="-9" x2="21" y2="-19" class="wire" marker-end="url(#cktArr)"/>`,
        labels: [{ x: -2, y: 27, t: o.label || "", cls: "wlabel", anchor: "middle" }]
      };
    },
    switch(o) {
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-11" y2="0" class="wire"/>
                <circle cx="-10" cy="0" r="2.4" class="dot"/>
                <line x1="-10" y1="0" x2="12" y2="-13" class="wire"/>
                <circle cx="14" cy="0" r="2.4" class="dot"/>
                <line x1="14" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [{ x: 0, y: -20, t: o.label || "", cls: "wlabel", anchor: "middle" }]
      };
    },
    lamp(o) {
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-13" y2="0" class="wire"/>
                <circle cx="0" cy="0" r="13" class="shape"/>
                <line x1="-8" y1="-8" x2="8" y2="8" class="wire"/>
                <line x1="8" y1="-8" x2="-8" y2="8" class="wire"/>
                <line x1="13" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [{ x: 0, y: 28, t: o.label || "", cls: "wlabel", anchor: "middle" }]
      };
    },
    fuse(o) {
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-16" y2="0" class="wire"/>
                <rect x="-16" y="-7" width="32" height="14" class="shape"/>
                <line x1="-16" y1="0" x2="16" y2="0" class="wire"/>
                <line x1="16" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [{ x: 0, y: -13, t: o.label || "", cls: "wlabel", anchor: "middle" }]
      };
    },
    motor(o) {
      return {
        pins: { a: [-28, 0], b: [28, 0] },
        shape: `<line x1="-28" y1="0" x2="-15" y2="0" class="wire"/>
                <circle cx="0" cy="0" r="15" class="shape"/>
                <text x="0" y="5" text-anchor="middle" class="wlabel">M</text>
                <line x1="15" y1="0" x2="28" y2="0" class="wire"/>`,
        labels: [{ x: 0, y: 30, t: o.label || "", cls: "wlabel", anchor: "middle" }]
      };
    },
    /* ---- 三极管（教材风格：圆圈 + 基极竖条 + 斜线到圆周 + 向外/向内箭头） ---- */
    bjt_npn(o) {
      return {
        pins: { b: [-30, 0], c: [8, -30], e: [8, 30] },
        shape: `${o.circle === false ? "" : '<circle cx="0" cy="0" r="21" class="shape" style="fill:none"/>'}
          <line x1="-30" y1="0" x2="-8" y2="0" class="wire"/>
          <line x1="-8" y1="-12" x2="-8" y2="12" class="wire" style="stroke-width:2.6"/>
          <line x1="-8" y1="-5" x2="8" y2="-19.42" class="wire"/>
          <line x1="8" y1="-19.42" x2="8" y2="-30" class="wire"/>
          <line x1="-8" y1="5" x2="8" y2="19.42" class="wire"/>
          <line x1="8" y1="19.42" x2="8" y2="30" class="wire"/>
          <path d="M5,16.72 L-3.22,13.89 L1.34,8.84 Z" fill="#222831"/>`,
        labels: [{ x: 27, y: 5, t: o.label || "", cls: "wlabel", anchor: "start" }]
      };
    },
    bjt_pnp(o) {
      return {
        pins: { b: [-30, 0], e: [8, -30], c: [8, 30] },
        shape: `${o.circle === false ? "" : '<circle cx="0" cy="0" r="21" class="shape" style="fill:none"/>'}
          <line x1="-30" y1="0" x2="-8" y2="0" class="wire"/>
          <line x1="-8" y1="-12" x2="-8" y2="12" class="wire" style="stroke-width:2.6"/>
          <line x1="-8" y1="-5" x2="8" y2="-19.42" class="wire"/>
          <line x1="8" y1="-19.42" x2="8" y2="-30" class="wire"/>
          <line x1="-8" y1="5" x2="8" y2="19.42" class="wire"/>
          <line x1="8" y1="19.42" x2="8" y2="30" class="wire"/>
          <path d="M-2.8,-9.69 L0.86,-17.57 L5.42,-12.52 Z" fill="#222831"/>`,
        labels: [{ x: 27, y: 5, t: o.label || "", cls: "wlabel", anchor: "start" }]
      };
    },
    mos_n(o) {
      return {
        pins: { g: [-30, 0], d: [8, -30], s: [8, 30] },
        shape: `<line x1="-30" y1="0" x2="-13" y2="0" class="wire"/>
          <line x1="-13" y1="-14" x2="-13" y2="14" class="wire" style="stroke-width:2.2"/>
          <line x1="-5" y1="-14" x2="-5" y2="-6" class="wire" style="stroke-width:2.2"/>
          <line x1="-5" y1="-3" x2="-5" y2="3" class="wire" style="stroke-width:2.2"/>
          <line x1="-5" y1="6" x2="-5" y2="14" class="wire" style="stroke-width:2.2"/>
          <path d="M-5,-12 L8,-12 L8,-30" class="wire"/>
          <path d="M-5,12 L8,12 L8,30" class="wire"/>
          <path d="M2,8 L8,12 L2,15 Z" fill="#222831"/>`,
        labels: [{ x: 25, y: 5, t: o.label || "", cls: "wlabel", anchor: "start" }]
      };
    },
    /* ---- 电源 / 地 ---- */
    ground(o) {
      return {
        pins: { a: [0, -18] },
        shape: `<line x1="0" y1="-18" x2="0" y2="-7" class="wire"/>
                <line x1="-11" y1="-7" x2="11" y2="-7" class="wire" style="stroke-width:2.2"/>
                <line x1="-7" y1="-1" x2="7" y2="-1" class="wire" style="stroke-width:2.2"/>
                <line x1="-3" y1="5" x2="3" y2="5" class="wire" style="stroke-width:2.2"/>`,
        labels: []
      };
    },
    rail(o) {
      const t = o.text || "V_CC";
      return {
        pins: { a: [0, 12] },
        shape: `<line x1="0" y1="12" x2="0" y2="2" class="wire"/>
                <line x1="-11" y1="2" x2="11" y2="2" class="wire" style="stroke-width:2.4"/>`,
        labels: [{ x: 0, y: -5, t, cls: "netlabel", anchor: "middle" }]
      };
    },
    battery(o) {
      return {
        pins: { plus: [0, -24], minus: [0, 24] },
        shape: `<line x1="0" y1="-24" x2="0" y2="-7" class="wire"/>
                <line x1="-11" y1="-7" x2="11" y2="-7" class="wire" style="stroke-width:2.6"/>
                <line x1="-6" y1="7" x2="6" y2="7" class="wire" style="stroke-width:2.6"/>
                <line x1="0" y1="7" x2="0" y2="24" class="wire"/>
                <text x="13" y="-3" class="plabel">+</text>
                <text x="13" y="12" class="plabel">−</text>`,
        labels: [
          { x: -14, y: 2, t: o.label || "", cls: "wlabel", anchor: "end" },
          { x: -14, y: 16, t: o.value || "", cls: "vlabel", anchor: "end" }
        ]
      };
    },
    dcsrc(o) {
      return {
        pins: { a: [0, -22], b: [0, 22] },
        shape: `<line x1="0" y1="-22" x2="0" y2="-14" class="wire"/>
                <circle cx="0" cy="0" r="14" class="shape"/>
                <line x1="-5" y1="-4" x2="5" y2="-4" class="wire"/>
                <line x1="0" y1="-9" x2="0" y2="1" class="wire"/>
                <line x1="-5" y1="7" x2="5" y2="7" class="wire"/>
                <line x1="0" y1="14" x2="0" y2="22" class="wire"/>`,
        labels: [{ x: 16, y: 4, t: o.label || "", cls: "wlabel", anchor: "start" }]
      };
    },
    acsrc(o) {
      return {
        pins: { a: [0, -22], b: [0, 22] },
        shape: `<line x1="0" y1="-22" x2="0" y2="-14" class="wire"/>
                <circle cx="0" cy="0" r="14" class="shape"/>
                <path d="M-8,0 Q-4,-7 0,0 T8,0" class="wire"/>
                <line x1="0" y1="14" x2="0" y2="22" class="wire"/>`,
        labels: [{ x: 16, y: 4, t: o.label || "", cls: "wlabel", anchor: "start" }]
      };
    },
    /* ---- 运放 ---- */
    opamp(o) {
      const pw = o.power;
      const pins = { in: [-32, -11], ip: [-32, 11], out: [32, 0] };
      let extra = "";
      if (pw) {
        pins.vp = [0, -32]; pins.vn = [0, 32];
        extra = `<line x1="0" y1="-24" x2="0" y2="-32" class="wire"/>
                 <line x1="0" y1="24" x2="0" y2="32" class="wire"/>`;
      }
      return {
        pins,
        shape: `<path d="M-20,-24 L-20,24 L22,0 Z" class="shape"/>
          <line x1="-32" y1="-11" x2="-20" y2="-11" class="wire"/>
          <line x1="-32" y1="11" x2="-20" y2="11" class="wire"/>
          <line x1="22" y1="0" x2="32" y2="0" class="wire"/>
          <text x="-15" y="-7" class="wlabel" style="font-size:14px">−</text>
          <text x="-15" y="16" class="wlabel" style="font-size:14px">+</text>
          ${extra}`,
        labels: [
          { x: 2, y: 5, t: o.label || "", cls: "vlabel", anchor: "middle" },
          ...(pw ? [
            { x: 6, y: -30, t: pw[0] || "+V", cls: "netlabel", anchor: "start" },
            { x: 6, y: 38, t: pw[1] || "−V", cls: "netlabel", anchor: "start" }
          ] : [])
        ]
      };
    },
    /* ---- 矩形国标门 ---- */
    gate(o) {
      const n = o.inputs || (o.kind === "not" ? 1 : 2);
      const h = Math.max(34, n * 18 + 10);
      const top = -h / 2;
      const pins = { out: [32, 0] };
      let inLines = "";
      const ys = [];
      for (let i = 0; i < n; i++) {
        const y = n === 1 ? 0 : top + 9 + i * ((h - 18) / (n - 1));
        ys.push(y);
        pins["in" + (i + 1)] = [-32, y];
        inLines += `<line x1="-32" y1="${f(y)}" x2="-22" y2="${f(y)}" class="wire"/>`;
      }
      const neg = (o.kind === "not" || o.kind === "nand" || o.kind === "nor");
      const outX = neg ? 28 : 22;
      const sym = { and: "&", nand: "&", or: "≥1", nor: "≥1", xor: "=1", xnor: "=1", not: "1" }[o.kind] || "&";
      return {
        pins,
        shape: `<rect x="-22" y="${f(top)}" width="44" height="${f(h)}" class="shape fill-soft"/>
          ${inLines}
          <text x="0" y="5" text-anchor="middle" class="wlabel" style="font-size:15px">${sym}</text>
          ${neg ? `<circle cx="25" cy="0" r="4" class="shape"/>
                   <line x1="29" y1="0" x2="32" y2="0" class="wire"/>`
                : `<line x1="22" y1="0" x2="32" y2="0" class="wire"/>`}`,
        labels: [{ x: 0, y: top - 7, t: o.label || "", cls: "wlabel", anchor: "middle" }]
      };
    },
    /* ---- 通用功能块（触发器/计数器/芯片） ---- */
    chip(o) {
      const w = o.w || 92, h = o.h || 84;
      const L = o.left || [], R = o.right || [], Tp = o.top || [], Bp = o.bottom || [];
      const pins = {};
      let lines = "", txt = "";
      function side(arr, side) {
        const n = arr.length;
        arr.forEach((it, i) => {
          const name = typeof it === "string" ? it : it.name;
          const lab = typeof it === "string" ? it : (it.label || it.name);
          let x, y, lx, anchor;
          if (side === "l" || side === "r") {
            y = n === 1 ? 0 : -h / 2 + 14 + i * ((h - 28) / (n - 1));
            if (side === "l") { x = -w / 2; pins[name] = [-w / 2 - 10, y];
              lines += `<line x1="${f(-w/2-10)}" y1="${f(y)}" x2="${f(-w/2)}" y2="${f(y)}" class="wire"/>`;
              txt += `<text x="${f(-w/2+6)}" y="${f(y+4)}" class="plabel" text-anchor="start">${lab}</text>`;
            } else { x = w / 2; pins[name] = [w / 2 + 10, y];
              lines += `<line x1="${f(w/2)}" y1="${f(y)}" x2="${f(w/2+10)}" y2="${f(y)}" class="wire"/>`;
              txt += `<text x="${f(w/2-6)}" y="${f(y+4)}" class="plabel" text-anchor="end">${lab}</text>`;
            }
          }
        });
      }
      side(L, "l"); side(R, "r");
      (Tp || []).forEach((it, i) => {
        const name = typeof it === "string" ? it : it.name;
        const lab = typeof it === "string" ? it : (it.label || it.name);
        const n = Tp.length, x = n === 1 ? 0 : -w / 2 + 16 + i * ((w - 32) / (n - 1));
        pins[name] = [x, -h / 2 - 10];
        lines += `<line x1="${f(x)}" y1="${f(-h/2-10)}" x2="${f(x)}" y2="${f(-h/2)}" class="wire"/>`;
        txt += `<text x="${f(x)}" y="${f(-h/2-14)}" class="plabel" text-anchor="middle">${lab}</text>`;
      });
      (Bp || []).forEach((it, i) => {
        const name = typeof it === "string" ? it : it.name;
        const lab = typeof it === "string" ? it : (it.label || it.name);
        const n = Bp.length, x = n === 1 ? 0 : -w / 2 + 16 + i * ((w - 32) / (n - 1));
        pins[name] = [x, h / 2 + 10];
        lines += `<line x1="${f(x)}" y1="${f(h/2)}" x2="${f(x)}" y2="${f(h/2+10)}" class="wire"/>`;
        txt += `<text x="${f(x)}" y="${f(h/2+22)}" class="plabel" text-anchor="middle">${lab}</text>`;
      });
      const dense = (L.length >= 3 || R.length >= 3);
      const ty = dense ? -h / 2 + 17 : (o.sub ? -4 : 5);
      const sy = dense ? -h / 2 + 32 : 14;
      return {
        pins,
        shape: `<rect x="${f(-w/2)}" y="${f(-h/2)}" width="${f(w)}" height="${f(h)}" rx="6" class="shape fill-soft"/>
          ${lines}
          <text x="0" y="${f(ty)}" text-anchor="middle" class="wlabel" style="font-size:14px">${o.title || ""}</text>
          ${o.sub ? `<text x="0" y="${f(sy)}" text-anchor="middle" class="vlabel">${o.sub}</text>` : ""}
          ${txt}`,
        labels: []
      };
    }
  };

  /* ---------- 走线 ---------- */
  function resolveEp(ep, pinMap) {
    while (Array.isArray(ep) && ep.length === 1) ep = ep[0];   // 容错：[["R1.a"]] 这种多套一层
    if (Array.isArray(ep)) return [ep[0], ep[1]];
    if (typeof ep === "string") {
      const [pid, pin] = ep.split(".");
      const p = pinMap[pid] && pinMap[pid][pin];
      if (!p) return { err: ep };
      return p;
    }
    if (ep && ep.x != null) return [ep.x, ep.y];
    return { err: JSON.stringify(ep) };
  }
  function routePath(a, b, opt) {
    opt = opt || {};
    if (opt.via && opt.via.length) {
      let d = `M${f(a[0])},${f(a[1])}`;
      opt.via.forEach(v => { d += ` L${f(v[0])},${f(v[1])}`; });
      d += ` L${f(b[0])},${f(b[1])}`;
      return d;
    }
    if (a[0] === b[0] || a[1] === b[1] || opt.route === "line")
      return `M${f(a[0])},${f(a[1])} L${f(b[0])},${f(b[1])}`;
    const r = opt.route || "h-v";
    if (r === "v-h")
      return `M${f(a[0])},${f(a[1])} L${f(a[0])},${f(b[1])} L${f(b[0])},${f(b[1])}`;
    if (r === "h-v-h") {
      const mx = opt.midX != null ? opt.midX : (a[0] + b[0]) / 2;
      return `M${f(a[0])},${f(a[1])} L${f(mx)},${f(a[1])} L${f(mx)},${f(b[1])} L${f(b[0])},${f(b[1])}`;
    }
    if (r === "v-h-v") {
      const my = opt.midY != null ? opt.midY : (a[1] + b[1]) / 2;
      return `M${f(a[0])},${f(a[1])} L${f(a[0])},${f(my)} L${f(b[0])},${f(my)} L${f(b[0])},${f(b[1])}`;
    }
    return `M${f(a[0])},${f(a[1])} L${f(b[0])},${f(a[1])} L${f(b[0])},${f(b[1])}`;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  /* 支持 R_B1 / V_{CC} / U^+ 这类简易上下标 */
  function rich(s) {
    s = String(s == null ? "" : s);
    let out = "", i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === "_" || ch === "^") {
        const isSub = ch === "_";
        i++;
        let tok = "";
        if (s[i] === "{") {
          const j = s.indexOf("}", i + 1);
          if (j === -1) { tok = s.slice(i + 1); i = s.length; }
          else { tok = s.slice(i + 1, j); i = j + 1; }
        } else {
          const j0 = i;
          while (i < s.length && /[A-Za-z0-9]/.test(s[i])) i++;
          if (i === j0) { tok = s[i] || ""; i++; }
          else tok = s.slice(j0, i);
        }
        out += `<tspan baseline-shift="${isSub ? "sub" : "super"}" font-size="0.76em">${esc(tok)}</tspan>`;
      } else {
        let j = i;
        while (j < s.length && s[j] !== "_" && s[j] !== "^") j++;
        out += esc(s.slice(i, j));
        i = j;
      }
    }
    return out;
  }

  function draw(target, spec) {
    const el = typeof target === "string" ? document.getElementById(target) : target;
    if (!el) { console.warn("[CKT] 容器不存在", target); return; }
    const W = spec.width || 560, H = spec.height || 340;
    const pinMap = {};
    let defs = `<defs><marker id="cktArr" markerWidth="8" markerHeight="8" refX="6" refY="3"
        orient="auto" markerUnits="strokeWidth">
        <path d="M0,0 L6,3 L0,6 Z" fill="#222831"/></marker></defs>`;

    /* 第一遍：计算引脚 */
    const placed = (spec.parts || []).map(p => {
      const fn = T[p.type];
      if (!fn) { console.warn("[CKT] 未知元件类型", p.type); return { p, def: { pins: {}, shape: "" }, deg: 0 }; }
      const def = fn(p);
      const deg = p.rot != null ? p.rot : (p.orient === "v" ? 90 : 0);
      const pins = {};
      Object.keys(def.pins).forEach(k => {
        pins[k] = add([p.x, p.y], rotPt(def.pins[k], deg));
      });
      pinMap[p.id] = pins;
      return { p, def, deg };
    });

    let wiresSvg = "";
    (spec.wires || []).forEach((w, i) => {
      let a, b, opt = {};
      if (w.pts) { /* 纯折线路径 */
        const pts = w.pts.map(q => resolveEp(q, pinMap));
        if (pts.some(q => q.err)) { console.warn("[CKT] 线端点错误", w); return; }
        let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
        for (let k = 1; k < pts.length; k++) d += ` L${f(pts[k][0])},${f(pts[k][1])}`;
        opt = w; 
        wiresSvg += `<path d="${d}" class="wire ${w.cls || ""}" ${w.dash ? `stroke-dasharray="${w.dash}"` : ""}/>`;
        return;
      }
      a = resolveEp(w[0], pinMap); b = resolveEp(w[1], pinMap); opt = w[2] || {};
      if (a.err || b.err) {
        console.warn("[CKT] 接线引用无法解析:", w[0], w[1]);
        wiresSvg += `<rect x="0" y="${i * 14}" width="10" height="10" class="err"/>`;
        return;
      }
      wiresSvg += `<path d="${routePath(a, b, opt)}" class="wire ${opt.cls || w.cls || ""}"
        ${opt.dash ? `stroke-dasharray="${opt.dash}"` : ""}/>`;
    });

    let partsSvg = "";
    placed.forEach(({ p, def, deg }) => {
      partsSvg += `<g transform="translate(${f(p.x)},${f(p.y)}) rotate(${deg})">${def.shape}</g>`;
      (def.labels || []).forEach(lb => {
        if (!lb.t) return;
        let [lx, ly] = add([p.x, p.y], rotPt([lb.x, lb.y], deg));
        let anchor = lb.anchor || "middle";
        /* 竖直元件：位号/数值水平放在符号外侧，避免压在矩形上 */
        if (Math.abs(deg) % 180 === 90) {
          const pad = (lb.cls === "wlabel") ? 14 : 13;
          if (lx >= p.x) { anchor = "start"; lx = p.x + pad; }
          else { anchor = "end"; lx = p.x - pad; }
          ly = p.y + (lb.cls === "wlabel" ? 5 : 4);
        }
        partsSvg += `<text x="${f(lx)}" y="${f(ly)}" text-anchor="${anchor}"
          class="${lb.cls || "wlabel"}">${rich(lb.t)}</text>`;
      });
    });

    let dotSvg = "";
    (spec.dots || []).forEach(d => {
      const q = resolveEp(d, pinMap);
      if (q.err) return;
      dotSvg += `<circle cx="${f(q[0])}" cy="${f(q[1])}" r="3.4" class="dot"/>`;
    });

    let textSvg = "";
    (spec.texts || []).forEach(t => {
      const lines = String(t.t == null ? "" : t.t).split("\n");
      const fs = t.size ? `font-size:${t.size}px` : "";
      const fill = t.color ? `fill:${t.color}` : "";
      lines.forEach((ln, i) => {
        textSvg += `<text x="${f(t.x)}" y="${f(t.y + i * (t.lh || 15))}"
          text-anchor="${t.anchor || "middle"}" class="${t.cls || "vlabel"}"
          style="${fs}${fill}">${rich(ln)}</text>`;
      });
    });

    el.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"
        preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(spec.caption || "电路图")}">
        ${defs}${wiresSvg}${partsSvg}${dotSvg}${textSvg}
      </svg>`;
  }

  /* 自动渲染：<div class="ckt" data-spec="全局变量名"></div> 或页面调用 CKT.draw */
  function auto() {
    document.querySelectorAll("[data-ckt]").forEach(el => {
      const name = el.getAttribute("data-ckt");
      if (global[name]) draw(el, global[name]);
    });
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", auto);
  else auto();

  global.CKT = { draw, types: T };
})(window);
