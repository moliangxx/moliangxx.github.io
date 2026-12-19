/* 隐藏入口：首页大标题「莫良的小窝」双击进入私人工作台；单击无反应 */
(function () {
  'use strict';

  var target = ['L3dv', 'cmtiZW5jaC8='].join('');
  var navigating = false;
  var lastTapAt = 0;
  var lastTapX = 0;
  var lastTapY = 0;

  function isHome() {
    var p = location.pathname;
    return p === '/' || p === '/index.html';
  }

  function openWorkbench() {
    if (navigating) return;
    navigating = true;
    var url = '/workbench/';
    try {
      url = atob(target);
    } catch (e) {}
    location.href = url;
  }

  function heroTitleFrom(node) {
    if (!node || !node.closest) return null;
    var title = node.closest('#site-title');
    if (!title || !title.closest('#site-info')) return null;
    return title;
  }

  document.addEventListener('dblclick', function (e) {
    if (!isHome()) return;
    if (!heroTitleFrom(e.target)) return;
    e.preventDefault();
    openWorkbench();
  });

  document.addEventListener('touchend', function (e) {
    if (!isHome()) return;
    if (!heroTitleFrom(e.target)) return;
    var touch = e.changedTouches && e.changedTouches[0];
    if (!touch) return;
    var now = Date.now();
    var dx = Math.abs(touch.clientX - lastTapX);
    var dy = Math.abs(touch.clientY - lastTapY);
    if (now - lastTapAt <= 320 && dx <= 24 && dy <= 24) {
      lastTapAt = 0;
      e.preventDefault();
      openWorkbench();
    } else {
      lastTapAt = now;
      lastTapX = touch.clientX;
      lastTapY = touch.clientY;
    }
  }, { passive: false });

  if (!document.getElementById('secret-door-style')) {
    var style = document.createElement('style');
    style.id = 'secret-door-style';
    style.textContent = '#site-info #site-title{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation;}';
    (document.head || document.documentElement).appendChild(style);
  }
})();
