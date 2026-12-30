// Shows the notifications of TokTok on a phone. It keeps no copy of the page, so the page is always the newest one.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Approve and Refuse: Android shows these buttons, an iPhone does not. The server sends only the ones that this phone allows.
const buttons = (ask) => [...(ask?.yes >= 0 ? [{ action: 'yes', title: 'Approve' }] : []), ...(ask?.no >= 0 ? [{ action: 'no', title: 'Refuse' }] : [])];
self.addEventListener('push', (e) => {
  const m = e.data.json(), data = { key: m.key || '', ...(m.ask && { ask: m.ask }) };
  e.waitUntil(Promise.all([self.registration.showNotification(m.title, { body: m.body, tag: m.key || 'toktok', renotify: true, icon: '/icon-180.png', data, actions: buttons(m.ask) }), self.navigator.setAppBadge?.(m.count).catch(() => {})]));
});

self.addEventListener('notificationclick', (e) => {
  // A notification of an older version of this file has only the name of the agent.
  const d = e.notification.data, key = (d && typeof d === 'object' ? d.key : d) || '', ask = d?.ask, index = { yes: ask?.yes, no: ask?.no }[e.action];
  e.notification.close();
  if (index >= 0) return e.waitUntil(answer(key, ask.sig, index).catch((err) => self.registration.showNotification('TokTok did not send your answer', { body: err.message, tag: key || 'toktok', icon: '/icon-180.png', data: { key } })));
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!page) return self.clients.openWindow(`/#a=${encodeURIComponent(key)}`);
    page.postMessage({ open: key }); return page.focus();
  })());
});

// The key of this phone. The page puts it here, because a service worker cannot read localStorage.
function who() {
  return new Promise((ok, no) => {
    const db = indexedDB.open('toktok', 1); db.onupgradeneeded = () => db.result.createObjectStore('keys'); db.onerror = () => no(db.error);
    db.onsuccess = () => { const r = db.result.transaction('keys').objectStore('keys').get('who'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); };
  });
}
// The same signature as sign() in link.js: test/vectors/sign.json checks both.
async function sign(key, session, n, method, path, body) {
  const text = new TextEncoder(), k = await crypto.subtle.importKey('raw', text.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, text.encode([session, n, method, path, body].join('\n'))))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
// As the page answers: a new session, then one signed request. The server refuses it if the question changed, or after 30 seconds.
async function answer(key, sig, index) {
  const [id, k] = String((await who()) ?? '').split('.'); if (!id || !k) throw new Error('Open TokTok on this phone, and try again.');
  const post = (p, o) => fetch(p, { method: 'POST', ...o }).catch(() => { throw new Error('TokTok does not answer. Is this phone online?'); });
  const hello = await (await post('/api/hello')).json(), until = Math.round(hello.now + 30000), path = `/api/answer?until=${until}`, body = JSON.stringify({ key, sig, index });
  const r = await post(path, { body, headers: { 'x-toktok': [id, hello.session, 1, await sign(k, hello.session, 1, 'POST', path, body)].join(':') } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'TokTok does not answer.');
}
