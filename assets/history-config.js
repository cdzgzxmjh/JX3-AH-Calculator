/* =========================================================================
   物价历史服务地址（history_tool）

   部署 history_tool 后，把下面改成它的 IP:端口，例如：
     window.JX3_HISTORY_BASE = 'http://192.168.1.20:18080/';

   也可以不改文件，用一次带参数的访问写入本机 localStorage：
     http://<本站地址>/?history=http://<服务器IP>:18080/

   留空时回退到同源 price-history/、price-trends/。
   ========================================================================= */
window.JX3_HISTORY_BASE = 'http://182.92.97.162:18080/';

(function () {
  'use strict';
  try {
    var q = new URLSearchParams(location.search).get('history');
    if (q) localStorage.setItem('jx3-history-base', q);
    var saved = localStorage.getItem('jx3-history-base') || '';
    var base = saved || window.JX3_HISTORY_BASE || '';
    if (base) window.JX3_HISTORY_BASE = base.replace(/\/+$/, '') + '/';
  } catch (err) { /* ignore */ }
})();
