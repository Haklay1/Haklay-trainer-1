// Offline support: app files are cached on install. Bump CACHE when the file list changes.
// Only this app's caches are cleared: Session Tracker (tracker/) shares the same site and keeps its own.
const CACHE = 'holdem-lab-v12';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-192.png', './icon-512.png', './src/app.js',
  './src/engine/cards.js', './src/engine/evaluator.js', './src/engine/hands.js', './src/engine/equity.js', './src/engine/icm.js',
  './src/engine/describe.js', './src/engine/ranges-postflop.js', './src/ui/table.js', './src/data/multiway.json',
  './src/trainer/strategy.js', './src/trainer/drills.js', './src/trainer/progress.js', './src/trainer/builder.js', './src/trainer/analyze.js', './src/ui/analyzer.js', './src/trainer/postflop.js', './src/trainer/profiles.js', './src/trainer/seed.js', './src/trainer/stats.js',
  './src/data/ranges.js', './src/data/pushfold-nash.json', './src/data/defense.json'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('holdem-lab-') && k !== CACHE).map((k) => caches.delete(k))))));
// Network first, so a new version shows up as soon as you're online; the cache covers offline use.
// no-cache makes the browser check each file with the server, so an update never mixes old and new files.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
});
