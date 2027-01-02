// Offline practice. Network first, so a new deploy is picked up as soon as there is a connection; the saved copy is only used without one.
const CACHE = 'sb-offline-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin || new URL(r.url).pathname.includes('/api/')) return
  const url = new URL(r.url), versioned = url.searchParams.has('v') // a versioned question file never changes, so the saved copy is as good as a new one
  const fromNet = () => fetch(r).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(async c => { if (versioned) for (const old of await c.keys()) if (new URL(old.url).pathname === url.pathname) await c.delete(old); await c.put(r, copy) }) }
    return res
  })
  e.respondWith((versioned ? caches.match(r).then(hit => hit || fromNet()) : fromNet()).catch(() => caches.match(r, { ignoreSearch: true }).then(hit => hit || Response.error())))
})
