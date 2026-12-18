import { self } from "$app/service-worker";
import { version } from "$app/env";
import { assets, immutable } from "$app/manifest";

// Create a unique cache name for this deployment
const CACHE = `cache-${version}`;

// `immutable`/`assets` paths are relative to the base path. Resolve them
// against the service worker's own URL so cache keys match the absolute
// `url.pathname` the browser fetches, regardless of `paths.base`.
const toPathname = (path: string) => new URL(path, self.location.href).pathname;

const ASSETS = [
  ...immutable.map((asset) => toPathname(asset.path)),
  ...assets.map((asset) => toPathname(asset.path)),
];

self.addEventListener("install", (event) => {
  // Create a new cache and add all files to it
  async function addFilesToCache() {
    const cache = await caches.open(CACHE);
    await cache.addAll(ASSETS);
    // Activate the new version without waiting for every old tab to close.
    await self.skipWaiting();
  }

  event.waitUntil(addFilesToCache());
});

self.addEventListener("activate", (event) => {
  // Remove previous cached data from disk
  async function deleteOldCaches() {
    for (const key of await caches.keys()) {
      if (key !== CACHE) await caches.delete(key);
    }
    // Let the newly activated worker control tabs that were already open.
    await self.clients.claim();
  }

  event.waitUntil(deleteOldCaches());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Only public, same-origin build/static assets belong in this cache. In
  // particular, never intercept authenticated HTML or SvelteKit data requests:
  // a network fallback could otherwise expose a previous user's private page.
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !ASSETS.includes(url.pathname)
  ) {
    return;
  }

  async function respond() {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(url.pathname);
    if (cached) return cached;

    const response = await fetch(event.request);

    // if we're offline, fetch can return a value that is not a Response
    // instead of throwing - and we can't pass this non-Response to respondWith
    if (!(response instanceof Response)) {
      throw new Error("invalid response from fetch");
    }

    // Precaching is explicit Cache API storage, independent of HTTP cache
    // headers. Keep the same pathname key used by cache.addAll(ASSETS).
    if (response.status === 200) {
      await cache.put(url.pathname, response.clone());
    }

    return response;
  }

  event.respondWith(respond());
});
