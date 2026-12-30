// The service worker of the page: the buttons of a notification, and the answer that it signs itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Auth } from '../src/auth.js';

// The worker runs here with a made-up browser around it: a store with the key, the notifications, and the server behind fetch.
// A made-up key of a phone, so that no check of the repo takes it for a real one.
const PHONE = 'ab'.repeat(16);
function worker({ key = `p1.${PHONE}`, server = () => ({ status: 200, body: { ok: true } }) } = {}) {
  const on = {}, shown = [], sent = [], store = new Map(key ? [['who', key]] : []);
  const request = (result) => { const r = { result }; queueMicrotask(() => r.onsuccess?.()); return r; };
  const indexedDB = { open: () => { const db = { objectStoreNames: [], createObjectStore: () => {}, transaction: () => ({ objectStore: () => ({ get: (k) => request(store.get(k)) }) }) }; return request(db); } };
  const self = { addEventListener: (type, f) => (on[type] = f), registration: { showNotification: async (title, options) => shown.push({ title, ...options }) }, navigator: {}, clients: { claim: async () => {}, matchAll: async () => [], openWindow: async (url) => shown.push({ opened: url }) } };
  const fetch = async (url, opts = {}) => { sent.push({ url, ...opts }); const r = await server(url, opts); return { ok: r.status < 300, status: r.status, json: async () => r.body }; };
  const context = vm.createContext({ self, crypto: globalThis.crypto, TextEncoder, indexedDB, fetch, queueMicrotask, Promise, JSON, Math, String, Object, Number, Error, Uint8Array, console });
  vm.runInContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), context);
  const event = (more) => { const jobs = []; return { ...more, waitUntil: (p) => jobs.push(p), done: () => Promise.all(jobs) }; };
  return {
    context, sent, get shown() { return JSON.parse(JSON.stringify(shown)); },
    async push(message) { const e = event({ data: { json: () => message } }); on.push(e); await e.done(); },
    async click(data, action = '') { let closed = false; const e = event({ action, notification: { data, close: () => (closed = true) } }); await on.notificationclick(e); await e.done(); assert.ok(closed); },
  };
}

test('the worker signs as the server and the page do (the shared cases)', async () => {
  const { context } = worker();
  for (const c of JSON.parse(readFileSync(new URL('vectors/sign.json', import.meta.url), 'utf8')).cases) assert.equal(await context.sign(c.k, c.session, c.n, c.method, c.path, c.body), c.sig, c.about);
});

test('a notification shows only the buttons that the message allows', async () => {
  const w = worker();
  await w.push({ title: 'claude-code needs you', body: 'shop: wants to run npm test', key: 'k1', count: 1, ask: { sig: 's1', yes: 0, no: 2 } });
  await w.push({ title: 'claude-code needs you', body: 'shop: wants to run rm -r old', key: 'k2', count: 1, ask: { sig: 's2', yes: -1, no: 2 } });
  await w.push({ title: 'claude-code is finished', body: 'shop: done', key: 'k3', count: 0 });
  assert.deepEqual(w.shown.map((n) => n.actions.map((a) => a.title)), [['Approve', 'Refuse'], ['Refuse'], []]);
  assert.deepEqual(w.shown[0].data, { key: 'k1', ask: { sig: 's1', yes: 0, no: 2 } }); assert.deepEqual(w.shown[2].data, { key: 'k3' });
});

test('Approve sends one signed answer that the server accepts, for this question only', async () => {
  const auth = new Auth({ key: 'mac-key', devices: [{ id: 'p1', key: PHONE, name: 'Android phone', added: 1, last: Date.now() }] }), got = [];
  const server = (url, opts) => {
    // The clock of the computer is one hour ahead of the phone, so the time limit must come from the computer.
    if (url === '/api/hello') return { status: 200, body: { ...auth.hello({}), now: Date.now() + 3600000 } };
    const who = auth.check(opts.headers['x-toktok'], opts.method, url, opts.body, 'Android'); got.push({ who, url, body: JSON.parse(opts.body) });
    return who.id ? { status: 200, body: { ok: true } } : { status: 401, body: { error: 'No access.' } };
  };
  const w = worker({ server }), ask = { sig: 's1', yes: 0, no: 2 };
  await w.click({ key: 'k1', ask }, 'yes'); await w.click({ key: 'k1', ask }, 'no');
  assert.deepEqual(got.map((g) => [g.who.id, g.body]), [['p1', { key: 'k1', sig: 's1', index: 0 }], ['p1', { key: 'k1', sig: 's1', index: 2 }]]);
  const until = Number(new URL(got[0].url, 'http://x').searchParams.get('until')); assert.ok(until > Date.now() + 3620000 && until < Date.now() + 3640000, 'the computer refuses it 30 seconds after its own time');
  assert.equal(w.shown.length, 0, 'no new notification when the answer went through');
});

test('an answer that fails says why, and a tap without a button opens the card as before', async () => {
  const w = worker({ server: (url) => (url === '/api/hello' ? { status: 200, body: { session: 'a'.repeat(24), now: Date.now() } } : { status: 409, body: { error: 'The menu changed. Read it again before you answer.' } }) });
  await w.click({ key: 'k1', ask: { sig: 's1', yes: 0, no: 2 } }, 'yes');
  assert.deepEqual(w.shown.map((n) => [n.title, n.body, n.tag]), [['TokTok did not send your answer', 'The menu changed. Read it again before you answer.', 'k1']]);
  await w.click({ key: 'k1', ask: { sig: 's1', yes: -1, no: 2 } }, 'yes'); assert.equal(w.sent.length, 2, 'Approve that the message did not allow sends nothing, and opens the card');
  await w.click({ key: 'k1', ask: { sig: 's1', yes: 0, no: 2 } }); await w.click('k2');
  assert.deepEqual(w.shown.slice(1).map((n) => n.opened), ['/#a=k1', '/#a=k1', '/#a=k2'], 'also a notification of the older worker, with the name only');
  const none = worker({ key: null }); await none.click({ key: 'k1', ask: { sig: 's1', yes: 0, no: 2 } }, 'no');
  assert.equal(none.sent.length, 0); assert.match(none.shown[0].body, /Open TokTok on this phone/);
  const far = worker({ server: () => { throw new TypeError('Failed to fetch'); } }); await far.click({ key: 'k1', ask: { sig: 's1', yes: 0, no: 2 } }, 'yes');
  assert.match(far.shown[0].body, /TokTok does not answer. Is this phone online/, 'a phone without a line');
});
