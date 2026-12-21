// Offline cache for every page of the site (GitHub Pages only allows 10 minutes of
// HTTP caching, so phones would otherwise re-download everything on each visit).
//
//  - pages (.html, folders) and .webmanifest: network first, cache when offline, so a
//    new deploy shows on the next online visit;
//  - hashed build files under assets/: cache first (the name changes with the content);
//  - everything else (textures, icons): stale while revalidate.
//
// This file is never cached by itself (see the fetch handler) and is registered with
// updateViaCache: 'none', so a broken deploy can't get stuck. The cache name carries
// the scope so the same site served from two folders of one host keeps two caches.
'use strict';

const VERSION = 'v1';
const PREFIX = 'pgg:' + self.registration.scope + ':';
const CACHE = PREFIX + VERSION;
const NETWORK_WAIT_MS = 4000; // a page request this slow falls back to the cache, if there is one

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

const cacheable = (res) => res && res.status === 200 && res.type === 'basic';

/** The name of a hashed build file without its hash ("assets/roadtrip-AbCd1234.js" -> "assets/roadtrip-"), else null. */
const stem = (path) => {
  const m = /^(.*\/assets\/[^/]*?-)[A-Za-z0-9_-]{6,}(\.[a-z0-9]+)$/.exec(path);
  return m ? m[1] + '*' + m[2] : null;
};

async function put(cache, request, res) {
  const url = new URL(request.url);
  const s = stem(url.pathname);
  await cache.put(request, res);
  if (s) {
    // A new hash of the same file: the older ones will never be asked for again.
    for (const old of await cache.keys()) {
      const u = new URL(old.url);
      if (u.pathname !== url.pathname && stem(u.pathname) === s) await cache.delete(old);
    }
  }
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const fresh = fetch(request, { cache: 'no-cache' }).then(async (res) => {
    if (cacheable(res)) await put(cache, request, res.clone());
    return res;
  });
  const cached = () => cache.match(request, { ignoreSearch: true });
  try {
    // Slow network and something cached: show that instead of waiting.
    const timeout = new Promise((_, no) => setTimeout(() => no(new Error('slow')), NETWORK_WAIT_MS));
    return await Promise.race([fresh, timeout]);
  } catch {
    fresh.catch(() => {}); // keep updating the cache in the background
    const hit = await cached();
    if (hit) return hit;
    return fresh; // nothing cached: wait for the network (rejects when offline)
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (cacheable(res)) await put(cache, request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const update = fetch(request).then(async (res) => {
    if (cacheable(res)) await cache.put(request, res.clone());
    return res;
  });
  if (hit) {
    event.waitUntil(update.catch(() => {}));
    return hit;
  }
  return update;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (url.pathname === new URL(self.location.href).pathname) return; // sw.js itself: always the network's
  const path = url.pathname;
  if (request.mode === 'navigate' || path.endsWith('.html') || path.endsWith('.webmanifest') || path.endsWith('/')) {
    event.respondWith(networkFirst(request));
  } else if (path.includes('/assets/')) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request, event));
  }
});

// The page tells us what it fetched, so a first visit works offline the second time
// even for files that were requested before this worker took control.
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'cache-urls' || !Array.isArray(data.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const scope = new URL(self.registration.scope);
      for (const u of data.urls) {
        try {
          const url = new URL(u, scope);
          if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || url.pathname === new URL(self.location.href).pathname) continue;
          const req = new Request(url.href);
          if (await cache.match(req)) continue;
          const res = await fetch(req);
          if (cacheable(res)) await put(cache, req, res);
        } catch {
          /* skip it */
        }
      }
    })(),
  );
});
