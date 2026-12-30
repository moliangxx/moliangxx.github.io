/* ============================================================
   统一悬浮控件栏：把季节切换与 Butterfly rightside 按钮聚合到
   右侧一个竖向工具条 #control-dock 中，按钮全部为圆形。

   注意：不修改 rightside 内部按钮的 id 与结构，主题 main.js 的
   事件委托（按 id 匹配）与滚动进度逻辑因此保持有效。
   pjax 换页后 rightside 若被替换，会重新挂接。
   ============================================================ */
(function () {
  'use strict';

  var dockId = 'control-dock';

  function buildDock() {
    var dock = document.getElementById(dockId);
    if (!dock) {
      dock = document.createElement('div');
      dock.id = dockId;
      dock.className = 'control-dock';
      document.body.appendChild(dock);
    }
    return dock;
  }

  /* 把已存在的节点移入工具条：appendChild 会自动从原位置迁移 */
  function adopt(dock, node) {
    if (!node) return;
    if (node.parentNode !== dock) dock.appendChild(node);
  }

  function attach() {
    if (!document.body) return;
    var dock = buildDock();

    // 季节控件由 season.js 创建，可能稍晚，用请求动画帧兜底重挂
    adopt(dock, document.getElementById('season-switcher'));
    adopt(dock, document.getElementById('rightside'));

    // 再次确认：季节控件异步注入后补挂
    requestAnimationFrame(function () {
      adopt(dock, document.getElementById('season-switcher'));
      adopt(dock, document.getElementById('rightside'));
    });
  }

  function boot() {
    attach();
    // Butterfly pjax 完成后 rightside 会被重建，需重新挂接
    document.addEventListener('pjax:complete', function () {
      setTimeout(attach, 50);
    });
    // season.js 注入季节控件后补挂
    document.addEventListener('season:ready', function () {
      setTimeout(attach, 0);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
