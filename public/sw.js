// Offline practice. Network first, so a new deploy is picked up as soon as there is a connection; the saved copy is only used without one.
const CACHE = 'sb-offline-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin || new URL(r.url).pathname.includes('/api/')) return
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)) }
    return res
  }).catch(() => caches.match(r, { ignoreSearch: true }).then(hit => hit || Response.error())))
})
