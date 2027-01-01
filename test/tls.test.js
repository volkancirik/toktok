import test from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { Auth } from '../src/auth.js';
import { clean } from '../src/config.js';
import { createServer } from '../src/server.js';
import { both, fingerprint, makeCert, ownCert } from '../src/tls.js';
import { Link } from '../public/link.js';

const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server.address().port)));
const close = (server) => { server.close(); server.closeAllConnections(); };
// A request with TLS that trusts only this certificate, by its fingerprint, as the apps do. It says which certificate it got.
const pin = (c) => ({ ca: c.cert, checkServerIdentity: (host, got) => (got.fingerprint256.replace(/:/g, '').toLowerCase() === c.sha256 ? undefined : new Error('another certificate')) });
const over = (port, c, { method = 'GET', path = '/', body } = {}) => new Promise((ok, no) => {
  const r = https.request({ host: '127.0.0.1', port, path, method, agent: false, ...pin(c) }, (res) => {
    const fp = res.socket.getPeerCertificate().fingerprint256.replace(/:/g, '').toLowerCase(); let text = '';
    res.on('data', (d) => (text += d)).on('end', () => ok({ status: res.statusCode, text, fp, encrypted: true }));
  });
  r.on('error', no); r.end(body);
});
const plain = (port, path = '/') => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path, agent: false }, (res) => { let text = ''; res.on('data', (d) => (text += d)).on('end', () => ok({ status: res.statusCode, text })); }).on('error', no));

test('the own certificate of TokTok signs itself, is only for a server, and is good for 20 years', () => {
  const now = new Date('2027-01-02T10:00:00Z'), c = makeCert(now), x = new X509Certificate(c.cert);
  assert.ok(x.verify(x.publicKey)); assert.equal(x.subject, 'CN=TokTok'); assert.equal(x.ca, false);
  assert.deepEqual(x.keyUsage, ['1.3.6.1.5.5.7.3.1']); assert.equal(x.publicKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  assert.equal(new Date(x.validFrom).toISOString(), '2027-01-02T10:00:00.000Z'); assert.equal(new Date(x.validTo).toISOString(), '2047-01-02T00:00:00.000Z');
  assert.match(c.sha256, /^[0-9a-f]{64}$/); assert.equal(fingerprint(c.cert), c.sha256);
  assert.notEqual(makeCert(now).sha256, c.sha256, 'each one has its own key');
  assert.equal(new X509Certificate(makeCert(new Date('2040-06-01T00:00:00Z')).cert).validTo.slice(-8), '2060 GMT', 'after 2049 the long form of the time');
});

test('TokTok keeps its certificate, and makes a new one only when it has none, or a broken one, or one near its end', () => {
  let file = {}, saves = 0; const load = () => file, save = (t) => { file = t; saves++; };
  const a = ownCert({ load, save }); assert.equal(saves, 1); assert.deepEqual(Object.keys(file).sort(), ['cert', 'key']);
  assert.equal(ownCert({ load, save }).sha256, a.sha256); assert.equal(saves, 1, 'the same one after a restart');
  const other = makeCert();
  for (const bad of [{ cert: 'nothing', key: a.key }, { cert: a.cert, key: other.key }, { cert: a.cert }]) {
    file = bad; const b = ownCert({ load, save }); assert.notEqual(b.sha256, a.sha256); assert.equal(fingerprint(file.cert), b.sha256);
  }
  const old = makeCert(new Date('2007-03-01T00:00:00Z')); file = { cert: old.cert, key: old.key };
  assert.notEqual(ownCert({ load, save, now: new Date('2026-06-01T00:00:00Z') }).sha256, old.sha256, 'a new one in the last year');
  file = { cert: old.cert, key: old.key }; assert.equal(ownCert({ load, save, now: new Date('2025-01-01T00:00:00Z') }).sha256, old.sha256);
});

test('one port: the page comes without TLS, and an app with TLS and the certificate of TokTok', async () => {
  const c = makeCert(), seen = [], on = (req, res) => { seen.push(req.url); res.end(`${req.socket.encrypted ? 'tls' : 'plain'} ${req.method}`); };
  const s = both(http.createServer(on), https.createServer({ cert: c.cert, key: c.key }, on)), port = await listen(s);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await plain(port, '/a'), { status: 200, text: 'plain GET' });
    assert.deepEqual(await over(port, c, { method: 'POST', path: '/b', body: 'x'.repeat(300000) }), { status: 200, text: 'tls POST', fp: c.sha256, encrypted: true });
  }
  assert.deepEqual(seen, ['/a', '/b', '/a', '/b']);
  await assert.rejects(over(port, makeCert()), 'a request that trusts another certificate gets no answer');
  close(s);
});

test('a stranger gets no TLS handshake, and a connection that says nothing goes away', async () => {
  const c = makeCert(), on = (req, res) => res.end('ok');
  const closed = (port) => new Promise((ok) => { const t = Date.now(), k = net.connect(port, '127.0.0.1'); k.on('error', () => {}).on('close', () => ok(Date.now() - t)); });
  const no = both(http.createServer(on), https.createServer(c, on), () => false), port = await listen(no);
  await assert.rejects(over(port, c)); await assert.rejects(plain(port)); close(no);
  const quiet = both(http.createServer(on), https.createServer(c, on), () => true, 300), q = await listen(quiet);
  const ms = await closed(q); assert.ok(ms >= 250 && ms < 3000, `${ms} ms`);
  const k = net.connect(q, '127.0.0.1'); k.on('error', () => {}); await new Promise((ok) => k.once('connect', ok)); const gone = new Promise((ok) => k.once('close', ok));
  close(quiet); await gone;
});

test('when phone access closes, each connection of the port ends, also an open line with TLS', async () => {
  const c = makeCert(), open = (req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('data: {}\n\n'); };
  const s = both(http.createServer(open), https.createServer(c, open)), port = await listen(s);
  const line = (mod, more = {}) => new Promise((ok, no) => mod.get({ host: '127.0.0.1', port, agent: false, ...more }, (res) => ok({ ended: new Promise((end) => res.socket.once('close', end)) })).on('error', no));
  const ends = await Promise.all([line(http), line(https, pin(c))]);
  close(s); await Promise.all(ends.map((e) => e.ended));
});

test('a request that stops in its first lines ends at the time limit of the server, with and without TLS', async () => {
  const c = makeCert(), limits = { headersTimeout: 300, requestTimeout: 400, connectionsCheckingInterval: 100 }, on = (req, res) => res.end('ok');
  const s = both(http.createServer(limits, on), https.createServer({ ...limits, ...c }, on)), port = await listen(s);
  const stops = (sock) => new Promise((ok) => { const t = Date.now(); let text = ''; sock.on('data', (d) => (text += d)).on('error', () => {}).on('close', () => ok({ ms: Date.now() - t, text })); sock.write('GET / HTTP/1.1\r\nHo'); });
  const a = await stops(net.connect(port, '127.0.0.1'));
  const b = await stops(await new Promise((ok) => { const k = tls.connect({ port, host: '127.0.0.1', ...pin(c) }, () => ok(k)); }));
  for (const r of [a, b]) { assert.ok(r.ms < 3000, `${r.ms} ms`); assert.match(r.text, /^HTTP\/1\.1 408/); }
  close(s);
});

test('the link for a phone has the fingerprint with http, and the same port answers the app with TLS', async () => {
  const tls = makeCert(), auth = new Auth({ key: 'a'.repeat(48) }), collector = Object.assign(new EventEmitter(), { agents: new Map(), snapshot: { agents: [], errors: [] }, poll: async () => {}, publish() {} });
  let address = 'http://192.168.1.9:4747';
  const phone = { at: null, state: 'off', allows: () => false, hosts: () => [], nice: () => null, address: () => address, find: { tailscale: async () => null }, set: async (m) => { phone.state = 'on'; phone.at = m === 'off' ? null : { ip: '192.168.1.9' }; } };
  const web = createServer({ collector, auth, getConfig: () => clean(), setConfig: (c) => c, phone, tls, build: 'b1', port: 0 }), s = web.make(), port = await listen(s);
  // The server knows its own names by the port that it got at the start.
  close(s); const again = createServer({ collector, auth, getConfig: () => clean(), setConfig: (c) => c, phone, tls, build: 'b1', port }).make(); await new Promise((ok) => again.listen(port, '127.0.0.1', ok));
  const me = new Link(`mac.${auth.key}`, `http://127.0.0.1:${port}`);
  const r = await me.json('phone', { mode: 'wifi', invite: true });
  assert.match(r.url, new RegExp(`^http://192\\.168\\.1\\.9:4747/#k=${r.invite}\\.[0-9a-f]{32}&tls=${tls.sha256}$`));
  address = 'https://mac.example.ts.net:4757'; assert.ok(!(await me.json('phone', { invite: true })).url.includes('tls='), 'a certificate of Tailscale needs no fingerprint');
  const hello = await over(port, tls, { method: 'POST', path: '/api/v1/hello' }); assert.equal(hello.status, 200); assert.equal(hello.fp, tls.sha256); assert.ok(JSON.parse(hello.text).session);
  assert.equal((await plain(port)).status, 200, 'the page stays on plain HTTP');
  close(again);
});
