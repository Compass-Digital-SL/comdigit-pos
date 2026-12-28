/*
 * POS service worker (T21). Precaches the app shell so the POS loads and sells
 * with no network (ADR-0006: the sale path never waits on the network). The
 * real data store is local SQLite (Tauri) / SQLite-WASM+OPFS (PWA), NOT this
 * cache — the worker only serves the static shell assets.
 *
 * Strategy:
 *   - navigation requests: serve the cached shell (app-shell pattern);
 *   - same-origin GET assets: stale-while-revalidate;
 *   - everything else (API/sync): network, never cached here.
 */
const CACHE = "pos-shell-v1";
const SHELL = ["./", "./index.html", "./manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never cache cross-origin (API/sync)

  if (req.mode === "navigate") {
    event.respondWith(caches.match("./index.html").then((hit) => hit ?? fetch(req)));
    return;
  }

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached ?? network;
    }),
  );
});
