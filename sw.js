// Bump CACHE on every release so clients pick up the new build.
const CACHE = 'ausgaben-2.2.0';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-512.png', './worker/match.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
// Same-origin GET only: network first with a 4 s timeout, then cache (query string ignored).
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const cached = await caches.match(e.request, { ignoreSearch: true });
    try {
      const r = await Promise.race([fetch(e.request), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), cached ? 4000 : 15000))]);
      if (r.ok) { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(u.origin + u.pathname, c)); }
      return r;
    } catch { return cached || Response.error(); }
  })());
});
