import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { once } from 'node:events';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { Apps, listening, probe } = await import('../src/apps.js'), { lsof } = await import('../src/collector.js');
const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), shop = path.join(home, 'shop'), other = path.join(home, 'shop-2');
for (const d of [path.join(shop, 'web'), other]) mkdirSync(d, { recursive: true });
// A small app that says what it gets. It also takes an open line, and gives back what comes in.
writeFileSync(path.join(home, 'app.mjs'), `import http from 'node:http';
const s = http.createServer((q, r) => { if (q.url === '/go') { r.writeHead(302, { Location: 'http://localhost:' + s.address().port + '/there?x=1' }); return r.end(); } if (q.url === '/out') { r.writeHead(302, { Location: 'https://example.com/' }); return r.end(); } if (q.url === '/slow') { r.writeHead(200); r.write('first'); return; }
  let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { r.writeHead(200, { 'Content-Type': process.argv[2] === 'json' ? 'application/json' : 'text/html', 'Set-Cookie': ['a=1; Domain=localhost; Path=/; Secure; HttpOnly', 'toktok_1=bad'] }); r.end('<title>My &amp; shop\\u202e</title>' + JSON.stringify({ url: q.url, method: q.method, headers: q.headers, body: b })); }); });
s.on('upgrade', (q, k, head) => { k.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nX-Origin: ' + q.headers.origin + '\\r\\n\\r\\nhello'); k.on('data', (d) => k.write('you said ' + d)); k.on('error', () => {}); });
s.listen(0, '127.0.0.1', () => console.log(s.address().port));`);
const start = (cwd, ...args) => new Promise((ok) => { const c = spawn(process.execPath, [path.join(home, 'app.mjs'), ...args], { cwd, stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', (d) => ok({ c, port: +d, stop: () => new Promise((end) => { c.once('exit', end); c.kill('SIGKILL'); }) })); });
const get = (url, { headers = {}, method = 'GET', body } = {}) => new Promise((ok, no) => { const r = http.request(url, { headers, method, agent: false }, (a) => { let t = ''; a.on('error', no); a.on('data', (d) => (t += d)); a.on('end', () => ok({ code: a.statusCode, headers: a.headers, text: t, json: () => JSON.parse(t.slice(t.indexOf('{'))) })); }); r.on('error', no); r.end(body); });
const way = () => ({ at: { mode: 'tailscale', ip: '127.0.0.1' }, allows: (ip) => ip.includes('127.0.0.1') });

test('the lines of lsof become servers of this computer', () => {
  assert.deepEqual(listening('p10\ncnode\nf3\nn127.0.0.1:5173\nf4\nn[::1]:5173\np11\ncpython3.12\nf3\nn*:8000\nf4\nn[::1]:9000\nn192.168.1.5:7000\nnlocal->other\n'), [{ pid: 10, name: 'node', port: 5173, host: '127.0.0.1' }, { pid: 11, name: 'python3.12', port: 8000, host: '127.0.0.1' }, { pid: 11, name: 'python3.12', port: 9000, host: '::1' }]); assert.deepEqual(listening(''), []);
});
test('TokTok lists only web pages of programs in this folder, and none of a hidden one', async (t) => {
  const [web, api, next, quiet] = await Promise.all([start(path.join(shop, 'web')), start(shop, 'json'), start(other), new Promise((ok) => { const c = spawn(process.execPath, ['-e', "require('net').createServer(() => {}).listen(0,'127.0.0.1',()=>console.log(1))"], { cwd: shop, stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.once('data', () => ok({ c })); })]); t.after(() => { for (const x of [web, api, next, quiet]) x.c.kill(); });
  let hide = ''; const a = new Apps({ lsof, allowed: (d) => !hide || !d.startsWith(hide), phone: null }); assert.deepEqual(await a.list(shop, []), [{ port: web.port, host: '127.0.0.1', program: 'node', title: 'My & shop' }]); assert.deepEqual(await a.list(shop, [web.c.pid]), [], 'the program of an agent is no app');
  hide = path.join(shop, 'web'); assert.deepEqual(await a.list(shop, []), []); hide = ''; assert.equal((await a.list(home, [])).length, 2); process.env.HOME = home; assert.deepEqual(await a.list(home, []), [], 'your home folder is no project'); await assert.rejects(a.link('p', shop, web), /Tailscale/);
});
test('a phone opens the app with a link that works one time, and the app sees only itself', async (t) => {
  const app = await start(shop), ids = new Set(['p1']), phone = way(), a = new Apps({ lsof, allowed: () => true, phone, known: (id) => ids.has(id) }); t.after(() => { app.c.kill(); phone.at = null; a.check(); }); const x = { port: app.port, host: '127.0.0.1' }, link = await a.link('p1', shop, x), base = new URL(link).origin;
  assert.equal((await get(`${base}/`)).code, 403); assert.equal((await get(link.replace(/pass=./, 'pass=x'))).code, 403); assert.equal((await get(link, { headers: { Host: 'evil.example.com' } })).code, 403); const first = await get(link); assert.deepEqual([first.code, first.headers.location], [302, '/']); assert.match(first.headers['set-cookie'][0], /^toktok_\d+=[\da-f]{48}; Path=\/; HttpOnly; SameSite=Lax$/); assert.equal((await get(link)).code, 403, 'a second time');
  const Cookie = `${first.headers['set-cookie'][0].split(';')[0]}; mine=2; toktok_99=x`, r = await get(`${base}/a?b=1`, { method: 'POST', body: 'hi', headers: { Cookie, Origin: base, Referer: `${base}/x` } }), seen = r.json(); assert.deepEqual([r.code, seen.url, seen.method, seen.body], [200, '/a?b=1', 'POST', 'hi']); assert.deepEqual([seen.headers.host, seen.headers.origin, seen.headers.referer, seen.headers.cookie], [`localhost:${app.port}`, `http://localhost:${app.port}`, `http://localhost:${app.port}/x`, 'mine=2']); assert.deepEqual(r.headers['set-cookie'], ['a=1; Path=/; HttpOnly']);
  assert.equal((await get(link, { headers: { Cookie } })).code, 302, 'the old link still opens the app in the same browser'); assert.equal((await get(`${base}/go`, { headers: { Cookie } })).headers.location, `${base}/there?x=1`); assert.equal((await get(`${base}/out`, { headers: { Cookie } })).headers.location, 'https://example.com/'); assert.equal((await get(`${base}/`, { headers: { Cookie, Origin: 'http://evil.example.com' } })).code, 403); assert.equal((await get(`${base}/`, { headers: { Cookie, Host: `localhost:${new URL(base).port}` } })).code, 403);
  const line = (more = {}) => new Promise((ok) => { const u = new URL(base), k = net.connect(+u.port, u.hostname); let text = ''; k.on('data', (d) => { text += d; if (text.endsWith('hello')) k.write('yes'); if (text.includes('you said')) { k.destroy(); } }); k.on('error', () => {}); k.on('close', () => ok(text)); k.write(`GET /ws HTTP/1.1\r\n${Object.entries({ Host: u.host, Upgrade: 'websocket', Connection: 'Upgrade', Origin: base, Cookie, ...more }).map(([a1, b]) => `${a1}: ${b}`).join('\r\n')}\r\n\r\n`); });
  const said = await line(); assert.match(said, /^HTTP\/1\.1 101 [^]*x-origin: http:\/\/localhost:\d+[^]*helloyou said yes$/i); assert.equal(await line({ Cookie: 'x=1' }), ''); assert.equal(await line({ Origin: 'http://evil.example.com' }), '');
  const second = await a.link('p1', shop, x); assert.equal(new URL(second).origin, base, 'the same door'); ids.delete('p1'); assert.equal((await get(`${base}/`, { headers: { Cookie } })).code, 403, 'you removed this phone'); assert.equal((await get(second)).code, 403); ids.add('p1'); phone.allows = () => false; await assert.rejects(get(`${base}/`, { headers: { Cookie } })); phone.allows = way().allows;
  const slow = get(`${base}/slow`, { headers: { Cookie } }).catch((e) => e.code); await new Promise((ok) => setTimeout(ok, 200)); phone.at.mode = 'wifi'; a.check(); assert.equal(a.open.size, 0); assert.equal(await slow, 'ECONNRESET'); await assert.rejects(get(`${base}/`), { code: 'ECONNREFUSED' });
});
test('if another program takes the port, the phone does not get it. An unused door closes', async (t) => {
  const app = await start(shop), a = new Apps({ lsof, allowed: () => true, phone: way(), known: () => true }), close = () => { for (const o of a.open.values()) { o.server.close(); o.server.closeAllConnections(); } }; t.after(close); const link = await a.link('p1', shop, { port: app.port, host: '127.0.0.1' }), base = new URL(link).origin, headers = { Cookie: (await get(link)).headers['set-cookie'][0].split(';')[0] }; assert.equal((await get(base, { headers })).code, 200); await app.stop();
  assert.match((await get(base, { headers })).text, /does not answer/); const thief = http.createServer((q, s) => s.end('secret')); await new Promise((ok) => thief.listen(app.port, '127.0.0.1', ok)); t.after(() => { thief.close(); thief.closeAllConnections(); }); for (let i = 0; i < 3; i++) { const r = await get(base, { headers }); assert.equal(r.code, 403, `request ${i + 1}`); assert.match(r.text, /does not run any more/); }
  const [first] = a.open.values(); for (let i = 0; i < 25; i++) await a.link('p1', shop, { port: 50000 + i, host: '127.0.0.1' }); assert.equal(a.open.size, 20); assert.ok(a.open.has(first.own), 'the one that a phone opened stays'); a.check(Date.now() + 61 * 60000); assert.equal(a.open.size, 0);
});
// A phone that is in, with an app that answers as the test wants.
async function inside(t, answer, more = {}) {
  const s = http.createServer(answer), ids = new Set(['p1']), phone = way(); s.on('upgrade', (q, k) => { k.on('error', () => {}); k.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nhello'); }); await once(s.listen(0, '127.0.0.1'), 'listening');
  const { port } = s.address(), a = new Apps({ lsof, allowed: () => true, phone, known: (id) => ids.has(id), ...more }); t.after(() => { phone.at = null; a.check(); s.close(); s.closeAllConnections(); });
  const link = await a.link('p1', shop, { port, host: '127.0.0.1' }), base = new URL(link).origin, headers = { Cookie: (await get(link)).headers['set-cookie'][0].split(';')[0] };
  const line = () => { const u = new URL(base), k = net.connect(+u.port, u.hostname), over = once(k, 'close'); k.on('error', () => {}); k.write(`GET /ws HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nCookie: ${headers.Cookie}\r\n\r\n`); return Object.assign(k, { over }); }; return { a, base, headers, ids, phone, line };
}
test('a phone that you remove loses its open line and a long answer at once', async (t) => {
  const { a, base, headers, ids, line } = await inside(t, (q, r) => { r.writeHead(200); r.write('first'); }), k = line(); await once(k, 'data'); const r = http.get(base, { headers }), [slow] = await once(r, 'response'), cut = new Promise((ok) => slow.on('error', ok)); slow.resume(); r.on('error', () => {}); a.check(); assert.equal([...a.open.values()][0].lines.size, 2);
  ids.delete('p1'); a.check(); await k.over; await cut; assert.equal([...a.open.values()][0].lines.size, 0);
});
test('no line opens if phone access ends while TokTok looks who has the port', async (t) => {
  let go; const wait = new Promise((ok) => { go = ok; }), { a, line, phone } = await inside(t, (q, r) => r.end('x'), { lsof: async () => { await wait; return ''; } }), [o] = a.open.values(); o.at = 0; const k = line(); let got = ''; k.on('data', (d) => { got += d; }); while (!o.looks) await new Promise((ok) => setTimeout(ok, 5));
  phone.at = null; a.check(); go(); await k.over; assert.equal(got, ''); assert.equal(o.lines.size, 0);
});
test('an app with an odd answer cannot stop TokTok', async (t) => {
  const { base, headers } = await inside(t, (q, r) => { r.socket.end('HTTP/1.1 099 x\r\nContent-Length: 0\r\n\r\n'); }); const r = await get(base, { headers }); assert.equal(r.code, 502); assert.match(r.text, /cannot read|does not answer/);
});
test('a slow page or an odd title does not stop the list of apps', async (t) => {
  let how; const s = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); how(r); }); await once(s.listen(0, '127.0.0.1'), 'listening'); t.after(() => { s.close(); s.closeAllConnections(); }); const app = { host: '127.0.0.1', port: s.address().port }, time = async () => { const from = Date.now(), r = await probe(app); return [r, Date.now() - from]; };
  how = (r) => { r.write('<p>'); const i = setInterval(() => r.write('x'), 300); r.on('close', () => clearInterval(i)); }; const [r, ms] = await time(); assert.deepEqual(r, { title: '' }); assert.ok(ms < 4500, `${ms} ms`);
  how = (x) => x.end('<title'.repeat(9999)); assert.ok((await time())[1] < 700); how = (x) => x.end('<TITLE lang="en">A &lt; B</TITLE>'); assert.deepEqual((await time())[0], { title: 'A < B' });
});
test('when another computer removes a phone, the doors that it opened here close, and its passes stop', async (t) => {
  const app = await start(shop), phone = way(), a = new Apps({ lsof, allowed: () => true, phone, known: () => true }); t.after(() => { app.c.kill(); phone.at = null; a.check(); });
  const x = { port: app.port, host: '127.0.0.1' }, link = await a.link('far', shop, x), unused = await a.link('far', shop, x), mine = await a.link('p1', shop, x), base = new URL(link).origin;
  const Cookie = (await get(link)).headers['set-cookie'][0].split(';')[0], own = (await get(mine)).headers['set-cookie'][0].split(';')[0]; assert.equal((await get(`${base}/`, { headers: { Cookie } })).code, 200);
  a.forget('far'); assert.equal((await get(`${base}/`, { headers: { Cookie } })).code, 403); assert.equal((await get(unused)).code, 403); assert.equal((await get(`${base}/`, { headers: { Cookie: own } })).code, 200, 'the door of another phone stays');
});
