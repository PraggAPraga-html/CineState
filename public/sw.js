// CineState: funcionamento offline + notificações de mensagens
const CACHE_NAME = 'cinestate-shell-v1'
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/cinestate.svg']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)))
  self.skipWaiting()
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))))
  self.clients.claim()
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok && (url.pathname === '/' || url.pathname.endsWith('.html') || url.pathname.endsWith('.css') || url.pathname.endsWith('.js'))) {
      const copy = response.clone()
      caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy))
    }
    return response
  }).catch(() => caches.match(event.request).then(cached => cached || caches.match('/index.html'))))
})

self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {}
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // com o app aberto na tela, o cartão de dentro do app já avisa
    if (windows.some(client => client.visibilityState === 'visible' && client.focused)) return
    await self.registration.showNotification(data.title || 'CineState', {
      body: data.body || 'Nova mensagem',
      icon: data.icon || undefined,
      tag: `chat-${data.senderId}`,
      renotify: true,
      vibrate: [120, 60, 120],
      data: { senderId: data.senderId },
    })
  })())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const senderId = event.notification.data?.senderId
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows.length) {
      windows[0].postMessage({ type: 'open-chat', senderId })
      return windows[0].focus()
    }
    return self.clients.openWindow(senderId ? `/?chat=${encodeURIComponent(senderId)}` : '/')
  })())
})
