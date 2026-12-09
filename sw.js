const CACHE = 'chess-mobile-v2.7.0';
const scope = new URL(self.registration.scope);
const entry = new URL('index.html', scope).href;
const shell = [
  './index.html',
  './app.js?v=2.7.0',
  './maia-review.js',
  './style.css?v=2.6.0',
  './engine.js?v=2.6.0',
  './sound.js?v=2.6.0',
  './manifest.json',
  './logo.svg',
  './vendor/chess-1.4.0.js',
  ...['w', 'b'].flatMap((color) =>
    [...'pnbrqk'].map((piece) => './assets/' + color + piece + '.svg'),
  ),
];
const engine = [
  './vendor/stockfish-18/stockfish-18-lite-single.js',
  './vendor/stockfish-18/stockfish-18-lite-single.wasm',
];
const assets = new Set(
  [...shell, ...engine].slice(1).map((path) => new URL(path, scope).href),
);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(
        shell.map(
          (path) => new Request(new URL(path, scope), { cache: 'reload' }),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('chess-mobile-') && name !== CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope.href)) return;
  const url = new URL(request.url);
  const isEntry =
    request.mode === 'navigate' &&
    (url.pathname === scope.pathname ||
      url.pathname === new URL(entry).pathname);
  if (!isEntry && !assets.has(request.url)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (isEntry) {
        try {
          return await fetch(request, { cache: 'no-cache' });
        } catch {
          return (await cache.match(entry)) || Response.error();
        }
      }
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        try {
          await cache.put(request, response.clone());
        } catch {
          // A cache quota error must not prevent the engine from loading.
        }
      }
      return response;
    })(),
  );
});
