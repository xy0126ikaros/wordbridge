'use strict';
const prefix = `wordbridge:${self.registration.scope}:`;
const cacheName = prefix + '2.4.0-3';
const assets = ['./', './index.html', './styles.css', './app.mjs', './library.mjs', './cloud.mjs',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];
const urls = new Set(assets.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets))));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName).map(name => caches.delete(name)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (request.mode === 'navigate') {
    const normalized = new URL(url.pathname, url.origin).href;
    if (urls.has(normalized)) event.respondWith(caches.open(cacheName).then(cache => cache.match('./index.html')).then(hit => hit || fetch(request)));
  } else if (urls.has(url.href)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(request)).then(hit => hit || fetch(request)));
  }
});
