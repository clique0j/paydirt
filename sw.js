/* PAYDIRT offline support. Change VERSION whenever app files change. */
const VERSION = '4';
const SHELL = 'paydirt-shell-' + VERSION;
const READER = 'paydirt-reader-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'engine.js', 'vendor/qrcode.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/bodoni-700.woff2', 'fonts/bodoni-500.woff2', 'fonts/manrope-400.woff2', 'fonts/manrope-600.woff2', 'fonts/manrope-700.woff2', 'fonts/mono-700.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('paydirt-') && k !== SHELL && k !== READER).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  /* The photo reader is large and never changes for a version: keep it once downloaded. */
  if (url.pathname.includes('/vendor/') && !url.pathname.endsWith('qrcode.js')) {
    e.respondWith(caches.open(READER).then(async c => {
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  /* Everything else: answer from the cache at once, and refresh it in the background. */
  e.respondWith(caches.open(SHELL).then(async c => {
    const key = req.mode === 'navigate' ? 'index.html' : req;
    const hit = await c.match(key, { ignoreSearch: true });
    const net = fetch(req).then(res => { if (res.ok && res.type === 'basic') c.put(key, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
