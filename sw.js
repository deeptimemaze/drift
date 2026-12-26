// Opens the newest version when online and falls back to the saved copy offline.
// Crate and Lifelog live on the same address, so only this app's own old caches ("drift-...") are deleted.
const CACHE = 'drift-v8';
const FILES = ['./', './index.html', './style.css', './app.js', './rack.js', './dropbox.js', './capture.js', './vendor/lame.min.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('drift-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin, font = u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com';
  if (e.request.method !== 'GET' || !(own || font)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (font) { const hit = await c.match(e.request); if (hit) return hit; }
    try {
      const r = await Promise.race([fetch(e.request, own ? {cache: 'no-cache'} : {}), new Promise((_, no) => setTimeout(no, 4000))]);
      if ((r.ok && !u.search) || (font && (r.ok || r.type === 'opaque'))) c.put(e.request, r.clone()).catch(() => {});
      return r;
    } catch (err) {
      return (await c.match(e.request, {ignoreSearch: own})) || (e.request.mode === 'navigate' && await c.match('./index.html')) || Response.error();
    }
  })());
});
