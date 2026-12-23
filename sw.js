// Vugge's service worker: keeps a copy of the site's own files so the app works without a
// connection after the first visit. It caches exactly the generated list in
// js/generated/precache.js, never anything else, and never handles a request to another origin.
// A new version installs in the background and takes over at the start of the next visit
// (js/app/main.js asks it to, then reloads).
importScripts('js/generated/precache.js');

const { version, files } = self.VUGGE_PRECACHE;
const CACHE = `vugge-${version}`;
const scope = new URL(self.registration.scope);
const listed = new Set(files.map((file) => new URL(file, scope).href));
const INDEX = new URL('index.html', scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...listed].map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))));
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || url.search !== '') return;
  url.hash = '';
  const key = request.mode === 'navigate' && url.href === scope.href ? INDEX : url.href;
  if (!listed.has(key)) return;
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(key)).then((hit) => hit ?? fetch(request)));
});
