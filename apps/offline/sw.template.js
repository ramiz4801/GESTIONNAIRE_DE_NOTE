const CACHE_NAME = 'gdn-offline-v%%CACHE_VERSION%%';
const ASSETS = [
  './',
  './index.html',
  './version.json',
  './favicon.ico',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/db.js',
  './js/exporters.js',
  './js/bulletins.js',
  './js/setup.js',
  './js/subjects.js',
  './js/store.js',
  './js/views.js',
  './js/backup.js',
  './js/domain/birthdate.js',
  './js/domain/grades.js',
  './js/domain/school.js',
  './js/domain/setup.js',
  './js/domain/validation.js',
  './js/sync.js',
  './js/services/backup-service.js',
  './js/services/bulletin-service.js',
  './js/services/export-service.js',
  './js/services/platform.js',
  './js/services/setup-service.js',
  './img/profile.jpg',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(async (res) => {
        const url = new URL(req.url);
        if (url.origin === self.location.origin && res.ok) {
          const copy = res.clone();
          try {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(req, copy);
          } catch (_) { /* cache indisponible : on sert la réponse réseau */ }
        }
        return res;
      }).catch(() => req.mode === 'navigate' ? caches.match('./index.html') : Response.error());
    })
  );
});
