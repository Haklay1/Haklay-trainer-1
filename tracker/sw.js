// Offline support for Session Tracker. Bump CACHE when the file list changes.
const CACHE = 'session-tracker-v3';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png',
  './src/app.js', './src/model.js', './src/export.js',
  './src/state.js', './src/sheets.js', './src/charts.js', './src/import.js', './src/hands.js'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('session-tracker-') && k !== CACHE).map((k) => caches.delete(k))))));
// Network first, so a new version shows up as soon as you're online; the cache covers offline use.
// no-cache makes the browser check each file with the server, so an update never mixes old and new files.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
});
