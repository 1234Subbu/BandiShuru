const CACHE_NAME = 'bandishuru-shell-v5';
const SHELL_ASSETS = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png', '/badge-96.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Skip cross-origin API/Firebase/Auth requests
  if (url.origin !== self.location.origin) return;

  // Skip serverless API routes
  if (url.pathname.startsWith('/api/')) return;

  // Let the browser download MP4s without caching large responses in the app shell.
  if (url.pathname.startsWith('/manuals/')) return;

  // Network-first for navigation requests so updates always load cleanly
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/index.html').then((res) => res || Response.error()))
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.status === 200 && resp.type === 'basic') {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => undefined);
        }
        return resp;
      })
      .catch(() => caches.match(req))
  );
});

// Background Web Push Handler (fires even when app/browser is completely closed)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'BandiShuru',
    body: 'You have a new ride update.',
    url: '/?section=notifications',
    tag: 'bandishuru-alert',
    unreadCount: 1,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const isNewRide =
    Boolean(payload.isNewRide) ||
    (typeof payload.tag === 'string' && payload.tag.startsWith('new-ride-')) ||
    /new ride available/i.test(payload.title || '');

  const notificationOptions = {
    body: payload.body,
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    tag: payload.tag || 'bandishuru-alert',
    renotify: true,
    requireInteraction: isNewRide || Boolean(payload.requireInteraction),
    vibrate: isNewRide ? [300, 150, 300, 150, 400] : [200, 100, 200],
    actions: isNewRide
      ? [{ action: 'open_ride', title: '🚖 View & Accept Ride' }]
      : [],
    data: { url: payload.url || (isNewRide ? '/?section=overview' : '/?section=notifications') },
    silent: false,
  };

  const badgeCount =
    typeof payload.unreadCount === 'number' && payload.unreadCount > 0
      ? payload.unreadCount
      : 1;

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title || 'BandiShuru', notificationOptions),
      typeof self.registration.setAppBadge === 'function'
        ? self.registration.setAppBadge(badgeCount).catch(() => undefined)
        : typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function'
        ? navigator.setAppBadge(badgeCount).catch(() => undefined)
        : Promise.resolve(),
    ])
  );
});

// Notification Tap Handler — opens BandiShuru directly to the relevant screen
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && client.url.startsWith(self.location.origin)) {
          if ('navigate' in client) {
            void client.navigate(targetUrl).catch(() => undefined);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
