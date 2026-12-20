// Service worker: shows push notifications and opens the right page when one is clicked.
// No offline caching on purpose: the app always talks to the server.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const link = typeof data.link === 'string' && data.link.startsWith('/') ? data.link : '/'
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || 'SDG Teams', {
        body: data.body || '',
        tag: data.tag || link, // a newer alert for the same conversation replaces the older one
        renotify: true,
        icon: '/icon-192.png',
        badge: '/badge-96.png', // Android status bar: white mark on transparent
        vibrate: [80, 40, 80],
        data: { link },
      }),
      // Unread count on the app icon (installed app on iPhone and Android).
      typeof data.badge === 'number' && self.navigator.setAppBadge
        ? self.navigator.setAppBadge(data.badge).catch(() => undefined)
        : undefined,
    ]),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.link || '/', self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (open) {
        await open.focus()
        return open.navigate(url) // the app opens deep links (/tasks/…, /conversations/…)
      }
      return self.clients.openWindow(url)
    })(),
  )
})
