const CACHE="frameparley-offline-9967ac357cd89e5c", ASSETS=["FRAMEGLINT-LICENSE.txt","SOURCE.md","api.js","app.js","demo.js","dialogs.js","discussion.js","export.js","index.html","logo.svg","marks.js","orbit.webm","player.js","style.css","ui.js"];
// CACHE and ASSETS are injected at build time. Private imports are never cached here.
const base = self.registration.scope
const assets = new Set(ASSETS.map((name) => new URL(name, base).href))
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...assets])))
})
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith("frameparley-offline-") && key !== CACHE) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== "GET") return
  const path = url.origin + url.pathname
  const item = path === base ? base + "index.html" : path
  if (assets.has(item))
    event.respondWith(
      caches.open(CACHE).then(async (cache) => (await cache.match(item)) || fetch(event.request)),
    )
})
