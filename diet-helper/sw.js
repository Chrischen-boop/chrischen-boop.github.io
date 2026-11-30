// 正式版與測試版共用網域，只能清理自己的快取
const IS_BETA = self.location.pathname.endsWith('/beta/sw.js');
const PREFIX = IS_BETA ? 'diet-helper-beta-v' : 'diet-helper-v';
const CACHE = PREFIX + '14';
const BASE = new URL('./', self.location).pathname;
const SHELL = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon.png',
  'js/boot.js', 'js/app.js', 'js/calc.js', 'js/store.js', 'js/foods.js', 'js/combos.js', 'js/suggest.js', 'js/places.js', 'js/filesync.js', 'js/health.js', 'js/sanitize.js',
  'js/channel.js', 'js/content.js', 'js/install.js', 'js/today.js', 'js/plan.js', 'content.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// 自己的檔案：先用網路（拿到最新版），失敗再用快取；外部請求（地圖資料）不經過快取
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
  if (!IS_BETA && url.pathname.startsWith(BASE + 'beta/')) return; // 測試版由它自己的 sw.js 處理
  e.respondWith(
    // no-cache：每次都向伺服器確認版本，避免更新後混用新舊程式
    fetch(e.request, { cache: 'no-cache' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || Response.error()))
  );
});
