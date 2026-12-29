const CACHE_NAME = 'record-sanctuary-shell-v3'

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.add(new URL('./', self.registration.scope)))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  const scope = new URL(self.registration.scope)
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        if (response.ok) {
          const copy = response.clone()
          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(new URL('./', scope), copy)))
        }
        return response
      } catch {
        return (await caches.match(request)) || (await caches.match(new URL('./', scope)))
      }
    })())
    return
  }

  event.respondWith((async () => {
    const cached = await caches.match(request)
    const refresh = fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone()
        return caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).then(() => response)
      }
      return response
    })
    if (cached) {
      event.waitUntil(refresh.catch(() => undefined))
      return cached
    }
    return refresh
  })())
})
