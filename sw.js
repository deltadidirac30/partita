const VERSION = 'partita-v2.13.1'
const shell = [
  'js/views/guests.js',
  'js/views/overview.js',
  'icons/icon-maskable-512.png',
  'js/offline.js',
  'offline.html',
  'vendor/leaflet/images/marker-icon.png',
  'vendor/leaflet/images/marker-shadow.png',
  'vendor/leaflet/images/marker-icon-2x.png',
  'js/activity.js',
  'vendor/fit/fit-parser.js',
  'vendor/fit/profile.js',
  'vendor/fit/binary.js',
  'vendor/fit/fit.js',
  'vendor/fit/fit-encoder.js',
  'vendor/fit/profile-lookup-data.js',
  'vendor/fit/raw-message-reader.js',
  'vendor/fit/profile-lookup.js',
  'vendor/fit/messages.js',
  'vendor/fit/helper.js',
  'js/views/run.js',
  'js/views/score.js',
  'js/views/keeper.js',
  'js/views/lineup.js',
  'js/pwa.js',
  'js/views/alerts.js',
  'js/views/matches.js',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'vendor/icons.js',
  'icons/mark.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'fonts/geist-latin-ext.woff2',
  'fonts/geist-mono-latin.woff2',
  'fonts/geist-latin.woff2',
  'fonts/geist-mono-latin-ext.woff2',
  'fonts/archivo-latin.woff2',
  'fonts/archivo-latin-ext.woff2',

  'vendor/supabase.js',
  'js/config.js',
  'js/theme.js',
  'js/pitch.js',
  'js/poster.js',
  'js/message.js',
  'js/core.js',
  'js/views/account.js',
  'js/app.js',
]
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(VERSION)
      .then((cache) =>
        cache.addAll(
          shell.map((path) => new Request(new URL(path, self.registration.scope), { cache: 'reload' })),
        ),
      ),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('partita-v') && key !== VERSION) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(VERSION)
      const local = await cache.match(req, { ignoreSearch: true })
      if (local) return local
      try {
        const response = await fetch(req)
        if (response.status < 500) return response
      } catch {}
      return req.mode === 'navigate' ? await cache.match('offline.html') : Response.error()
    })(),
  )
})
self.addEventListener('message', (e) => {
  if (e.data === 'update') self.skipWaiting()
})
self.addEventListener('push', (e) => {
  const { title, body, url, tag, payment } = e.data.json()
  const actions = payment?.startsWith('https://') ? [{ action: 'pay', title: 'Paga la quota' }] : []
  e.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      // Con lo stesso tag la notifica sostituisce la precedente: deve comunque suonare.
      renotify: !!tag,
      icon: 'icons/icon-192.png',
      data: { url, payment },
      actions,
    }),
  )
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const { url, payment } = e.notification.data
  e.waitUntil(
    self.clients.openWindow(e.action === 'pay' && payment?.startsWith('https://') ? payment : url),
  )
})
