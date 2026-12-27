// Shows the notifications of TokTok on a phone. It keeps no copy of the page, so the page is always the newest one.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  const m = e.data.json();
  e.waitUntil(Promise.all([self.registration.showNotification(m.title, { body: m.body, tag: m.key || 'toktok', renotify: true, icon: '/icon-180.png', data: m.key }), self.navigator.setAppBadge?.(m.count).catch(() => {})]));
});

self.addEventListener('notificationclick', (e) => {
  const key = e.notification.data || ''; e.notification.close();
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!page) return self.clients.openWindow(`/#a=${encodeURIComponent(key)}`);
    page.postMessage({ open: key }); return page.focus();
  })());
});
