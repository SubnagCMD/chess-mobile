const CACHE = 'chess-mobile-v3.7.0';
const scope = new URL(self.registration.scope);
const entry = new URL('index.html', scope).href;
const shell = [
  './index.html',
  './app.js?v=3.7.0',
  './style.css?v=3.5.0',
  './engine.js?v=3.3.0',
  './tactics.js?v=3.0.0',
  './trickster.js?v=3.7.0',
  './grades.js?v=3.3.0',
  './openings.js?v=3.3.0',
  './maia-worker.js?v=3.0.0',
  './sound.js?v=3.4.0',
  './piece-art.js?v=3.5.0',
  './board-result.js?v=3.4.0',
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
  [...shell, ...engine, './maia/maia3_5m.onnx', './maia/ort.wasm.min.mjs', './maia/ort-wasm-simd-threaded.mjs', './maia/ort-wasm-simd-threaded.wasm', ...['index.web','index','download.web','model.web','model','scheduler','encoding','history','infer-core','moves','utils','variants'].map(name=>'./maia/lib/'+name+'.js')].slice(1).map((path) => new URL(path, scope).href),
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
      const current=await caches.open(CACHE);
      for(const name of names.filter(n=>n.startsWith('chess-mobile-')&&n!==CACHE)){
        const old=await caches.open(name);
        // Reuse unchanged engine/model assets on update, not obsolete versioned shell.
        for(const request of await old.keys()){
          if(!assets.has(request.url)||await current.match(request))continue;
          try{const response=await old.match(request);if(response)await current.put(request,response);}catch{}
        }
        await caches.delete(name);
      }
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
