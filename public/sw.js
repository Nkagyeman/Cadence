const CACHE_NAME = 'cadence-pwa-v2';
const OFFLINE_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(OFFLINE_SHELL)).catch(() => undefined)
  );
  self.skipWaiting();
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
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API or auth endpoints
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
    return;
  }

  // Network-first for HTML navigations so Vercel deploys never get stuck on stale HTML
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' })
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(event.request)) ||
            (await caches.match('/index.html')) ||
            (await caches.match('/'));
          return (
            cached ||
            new Response(
              `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="theme-color" content="#FFFFFF" />
  <title>Cadence — Offline</title>
  <style>
    body{margin:0;min-height:100dvh;background:#FFFFFF;color:#10202C;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;}
    .box{max-width:340px;}
    .mark{width:14px;height:44px;margin:0 auto 20px;border-left:2px solid #DCEAF4;position:relative;}
    .dot1{width:10px;height:10px;border-radius:999px;background:#38A3E0;position:absolute;left:-6px;top:4px;}
    .dot2{width:10px;height:10px;border-radius:999px;background:#8CCDF1;position:absolute;left:-6px;bottom:6px;}
    h1{font-size:19px;font-weight:700;margin:0 0 8px;letter-spacing:-0.02em;}
    p{font-size:14px;line-height:1.5;color:#5B7384;margin:0 0 18px;}
    button{background:#38A3E0;color:#FFFFFF;border:none;border-radius:999px;padding:10px 20px;font-size:15px;font-weight:600;cursor:pointer;}
  </style>
</head>
<body>
  <div class="box">
    <div class="mark"><span class="dot1"></span><span class="dot2"></span></div>
    <h1>You&apos;re offline</h1>
    <p>Cadence couldn&apos;t reach the network right now. Reconnect to load your schedule.</p>
    <button onclick="location.reload()">Try again</button>
  </div>
</body>
</html>`,
              {
                status: 503,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              }
            )
          );
        })
    );
    return;
  }

  // Stale-while-revalidate for static assets (JS/CSS/icons/manifest)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {
    title: 'Cadence',
    body: 'Scheduled reminder',
    url: '/',
    tag: undefined,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
  };
  try {
    payload = { ...payload, ...event.data.json() };
  } catch {
    payload.body = event.data.text() || payload.body;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || '/icons/icon-192.png',
      badge: payload.badge || '/icons/icon-192.png',
      tag: payload.tag,
      renotify: false,
      data: { url: payload.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            if ('navigate' in client && targetUrl) {
              client.navigate(targetUrl).catch(() => undefined);
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
