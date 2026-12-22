const scope = self.registration.scope;
const prefix = 'finora-pwa:' + scope + ':';
const version = prefix + "c26472040245278f";
const assets = ["./_expo/static/js/web/index-9ba07d5414310c6eb3fae583917d834d.js","./icon-180.png","./icon-192.png","./icon-512.png","./index.html","./manifest.webmanifest","./metadata.json"].map(file => new URL(file, scope).href);
const shell = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(version).then(cache => cache.match(shell)).then(response => response || fetch(request)));
  } else if (assets.includes(request.url)) {
    event.respondWith(caches.open(version).then(cache => cache.match(request)).then(response => response || fetch(request)));
  }
});
