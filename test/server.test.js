import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API, V1, createServer } from '../src/server.js';
import { Auth } from '../src/auth.js';
import { Link, sign } from '../public/link.js';
import { clean } from '../src/config.js';

const calls = [], saved = [], auth = new Auth({ key: 'a'.repeat(48), save: (k) => saved.push(k ?? auth.devices.length) });
let server, port, web;
const phone = { at: null, state: 'off', allows: () => Boolean(phone.at), hosts: () => [], nice: () => null, address: () => 'http://192.168.1.9:4747', find: { tailscale: async () => null }, set: async (m) => { phone.state = m === 'off' ? 'off' : 'on'; phone.at = m === 'off' ? null : { ip: '192.168.1.9' }; } };
before(async () => {
  const collector = Object.assign(new EventEmitter(), { agents: new Map(), snapshot: { agents: [], errors: [] }, poll: async () => {}, publish() {}, answer: async (...a) => { calls.push(a); return { ok: true }; } });
  port = 20000 + (process.pid % 20000);
  web = createServer({ collector, auth, port, getConfig: () => clean(), setConfig: (c) => c, phone, build: 'b1' }); server = web.make();
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
});
after(() => { server.close(); server.closeAllConnections(); });

const ask = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (x) => { let b = ''; x.on('data', (d) => (b += d)); x.on('end', () => res({ status: x.statusCode, headers: x.headers, body: b })); });
  r.on('error', rej); r.end(body);
});
const hello = async () => JSON.parse((await ask('/api/hello', { method: 'POST' })).body).session;
const tap = JSON.stringify({ key: 'k', sig: 's', index: 0 }), link = (who) => new Link(who, `http://127.0.0.1:${port}`), me = () => link(`mac.${auth.key}`);
let count = 0;
const signed = async ({ key = auth.key, id = 'mac', session, n = ++count, method = 'POST', path = '/api/answer', body = tap } = {}) => ({ 'x-toktok': [id, session ??= await hello(), n, sign(key, session, n, method, path, body)].join(':') });
const post = (headers, body = tap, p = '/api/answer') => ask(p, { method: 'POST', headers, body });

test('the page is open, and holds no secret; the API needs a signature', async () => {
  const page = await ask('/'); assert.equal(page.status, 200); assert.ok(!page.body.includes(auth.key)); assert.equal(page.headers['set-cookie'], undefined);
  for (const p of ['/api/config', '/api/stream', '/api/screen?key=k', '/api/phone', '/api/image?key=k&n=0']) assert.equal((await ask(p)).status, 403, p);
  assert.equal((await me().json('config')).own, true);
});
test('typing into a terminal needs the key, the right host and the right origin', async () => {
  calls.length = 0;
  assert.equal((await post(await signed())).status, 200); assert.equal(calls.length, 1);
  assert.equal((await post({})).status, 403);
  assert.equal((await post(await signed({ key: 'b'.repeat(48) }))).status, 403);
  assert.equal((await post({ ...await signed(), host: 'evil.example' })).status, 403);
  assert.equal((await post({ ...await signed(), origin: 'https://evil.example' })).status, 403);
  assert.equal(calls.length, 1, 'no refused request may reach an agent');
});
test('the app asks under /api/v1/, and gets only the jobs of that version', async () => {
  const h = JSON.parse((await ask('/api/v1/hello', { method: 'POST' })).body); assert.equal(h.api, API); assert.match(h.session, /^[0-9a-f]{24}$/);
  assert.equal(JSON.parse((await ask('/api/hello', { method: 'POST' })).body).api, API);
  assert.equal((await me().json('v1/config')).own, true);
  calls.length = 0; await me().json('v1/answer', { key: 'k', sig: 's', index: 0 }); assert.equal(calls.length, 1);
  for (const [p, b] of [['v1/old?q=x'], ['v1/quit', {}], ['v1/v1/config'], ['v1/', {}]]) await assert.rejects(me().json(p, b), { message: 'Not found.' }, p);
  assert.equal((await ask('/api/v1/hello')).status, 404);
  // The signature covers the address that the app sent. One for /api/answer does nothing under /api/v1/answer.
  assert.equal((await post(await signed({ path: '/api/answer' }), tap, '/api/v1/answer')).status, 403); assert.equal(calls.length, 1);
  let snap; const l = me(); await l.stream(() => {}, (x) => { snap = x; l.cut(); }, 'v1/stream'); assert.deepEqual(snap.agents, []);
  // Each job of the version exists. A name that nobody knows gets the same answer as an address outside the version.
  for (const name of V1.filter((x) => !['POST /api/hello', 'GET /api/stream'].includes(x))) {
    const [method, path] = name.split(' '), at = `/api/v1/${path.slice(5)}`, body = method === 'POST' ? '{}' : '', r = await ask(at, { method, headers: await signed({ method, path: at, body }), body });
    assert.notEqual(r.status === 404 && JSON.parse(r.body).error, 'Not found.', name);
  }
});
test('a recorded request is of no use: not again, not changed, not for another job', async () => {
  calls.length = 0; const h = await signed();
  assert.equal((await post(h)).status, 200);
  assert.equal((await post(h)).status, 401, 'the same request again');
  assert.equal((await post(await signed(), tap.replace('0', '1'))).status, 403, 'another choice');
  assert.equal((await post(await signed(), tap, '/api/say')).status, 403, 'another job');
  assert.equal(calls.length, 1);
});
test('a phone gets its own key, for its own time, and cannot let in others', async () => {
  assert.equal((await me().json('phone', { invite: true })).qr, undefined, 'no code while phone access is off');
  const r = await me().json('phone', { mode: 'wifi', invite: true }), who = r.url.split('#k=')[1];
  assert.match(r.url, /^http:\/\/192\.168\.1\.9:\d+\/#k=/); assert.ok(r.qr.length > 20); assert.ok(!r.url.includes(auth.key)); assert.deepEqual(r.devices, []);
  const p = link(who); assert.equal((await p.json('config')).own, false);
  assert.deepEqual((await me().json('phone')).devices.map((d) => d.id), [r.invite]);
  for (const [path, body] of [['phone', { mode: 'wifi', invite: true }], ['renew', {}], ['quit', {}]]) await assert.rejects(p.json(path, body), /only on the computer/);
  let ended; const live = p.stream(() => { ended = me().json('phone', { remove: r.invite }); }, () => {}); assert.equal(await live, 0, 'its open page closes'); await ended;
  await assert.rejects(p.json('config'), { code: 'key' });
  await me().json('phone', { mode: 'off' });
});
test('a code that nobody used ends after 10 minutes', async () => {
  const { id, key } = auth.invite(); auth.invites.get(id).until = Date.now() - 1;
  await assert.rejects(link(`${id}.${key}`).json('config'), { code: 'key' });
});
test('a new key ends every access', async () => {
  const old = me(), a = auth.invite(), p = link(`${a.id}.${a.key}`); await p.json('config');
  const { key } = await old.json('renew', {}); assert.equal(auth.key, key);
  await assert.rejects(old.json('config'), { code: 'key' }); await assert.rejects(p.json('config'), { code: 'key' }); assert.equal((await me().json('config')).own, true);
});
test('after a restart of TokTok an open page goes on by itself', async () => {
  const l = me(); await l.json('config'); auth.sessions.clear(); assert.equal((await l.json('config')).own, true);
});
test('letters that need many bytes arrive whole', async () => {
  const text = 'Lütfen şu dosyayı düzelt 👍'.repeat(3000), r = await me().call('answer', { key: text, sig: 's', index: 0 }); assert.equal(r.status, 200); assert.equal(calls.at(-1)[0], text);
});
test('one device cannot send many large bodies at the same time, and the others still can', async () => {
  const slow = [1, 2, 3].map(() => { const r = http.request({ host: '127.0.0.1', port, path: '/api/say', method: 'POST', headers: { 'content-length': 900000 } }); r.on('error', () => {}); r.write('x'.repeat(300000)); return r; }), big = 'x'.repeat(300000), send = () => ask('/api/say', { method: 'POST', body: big });
  const until = async (status) => { for (let i = 0; i < 100; i++) { const r = await send(); if (r.status === status) return true; await new Promise((ok) => setTimeout(ok, 20)); } return false; };
  assert.ok(await until(503));
  const quick = (r) => { let t; return Promise.race([r, new Promise((_, no) => { t = setTimeout(() => no(new Error('no answer: the refusal before it stopped the connection')), 5000); })]).finally(() => clearTimeout(t)); };
  for (let i = 0; i < 60; i++) assert.deepEqual((await Promise.all([quick(send()), quick(ask('/api/say', { method: 'POST', body: '{}' }))])).map((r) => r.status), [503, 403], 'each refusal gets its answer, and the next request on the same connection too');
  assert.equal((await post(await signed())).status, 200, 'small ones go on'); for (const r of slow) r.destroy(); assert.ok(await until(403), 'free again: now only the key is missing');
  assert.equal((await ask('/api/say', { method: 'POST', body: 'x'.repeat(15e6) })).status, 413, 'too large, and it still gets an answer');
});
test('the page may load its own font and themes, and only its own', async () => {
  const font = await ask('/fonts/jetbrains-mono-latin.woff2'); assert.equal(font.status, 200); assert.equal(font.headers['content-type'], 'font/woff2'); assert.equal(font.headers['cache-control'], 'max-age=604800');
  assert.match((await ask('/fonts/OFL.txt')).headers['content-type'], /^text\/plain/);
  const css = await ask('/themes.css'); assert.match(css.headers['content-type'], /^text\/css/); assert.equal(css.headers['cache-control'], 'no-store', 'the code of the page is never old');
  const policy = (await ask('/')).headers['content-security-policy'];
  assert.match(policy, /font-src 'self';/); assert.match(policy, /default-src 'none'/);
});
test('no file outside the public folder', async () => {
  for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/src/server.js', '/.DS_Store']) assert.notEqual((await ask(p)).status, 200, p);
});

test('Grok Build: reads its session log', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'toktok-')); process.env.GROK_HOME = home;
  const { default: GrokLog } = await import('../src/logs/grok.js');
  const dir = path.join(home, 'sessions', encodeURIComponent('/x/app'), 's1'), f = path.join(dir, 'updates.jsonl'); mkdirSync(dir, { recursive: true });
  const line = (update, ms) => JSON.stringify({ method: 'session/update', params: { update, _meta: { agentTimestampMs: ms, totalTokens: 900 } } }) + '\n';
  writeFileSync(path.join(dir, 'summary.json'), '{"session_summary":"Fix it","current_model_id":"grok-4.6"}');
  writeFileSync(f, line({ sessionUpdate: 'user_message_chunk', content: { text: 'Fix it' } }, 1) + line({ sessionUpdate: 'agent_message_chunk', content: { text: 'I will ' } }, 2) + line({ sessionUpdate: 'agent_message_chunk', content: { text: 'fix it.' } }, 3) + line({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'Run', rawInput: { command: 'node --test' } }, 4));
  const g = new GrokLog({ cwd: '/x/app', started: 0 }), a = g.refresh();
  assert.deepEqual([a.title, a.busy, a.tokens, a.model], ['Fix it', true, 900, 'grok-4.6']);
  assert.deepEqual(a.steps.map((s) => [s.kind, s.text || s.cmd, Boolean(s.open)]), [['user', 'Fix it', false], ['say', 'I will fix it.', false], ['run', 'node --test', true]]);
  appendFileSync(f, line({ sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed', rawOutput: { exit_code: 0, output_for_prompt: '# pass 5\n# fail 0' } }, 5) + line({ sessionUpdate: 'turn_completed', stop_reason: 'end_turn' }, 6));
  const b = g.refresh(); assert.equal(b.busy, false); assert.deepEqual([b.steps.length, b.steps[2].open, b.steps[2].tests], [3, false, { pass: 5, fail: 0 }]);
});

test('Codex: the log of a helper is not the session', async () => {
  const { isHelper, default: CodexLog } = await import('../src/logs/codex.js'), d = path.join(mkdtempSync(path.join(os.tmpdir(), 'toktok-')), '.codex', 'sessions'); mkdirSync(d, { recursive: true });
  const id = (n) => `01a2b1d3-0000-7000-8000-00000000000${n}`, file = (n, meta) => { const f = path.join(d, `rollout-${n}-${id(n)}.jsonl`); writeFileSync(f, JSON.stringify({ type: 'session_meta', payload: meta }) + '\n'); return f; };
  const mine = file(1, { id: id(1), source: 'cli', base_instructions: 'x'.repeat(9000) }), helper = file(2, { id: id(2), parent_thread_id: id(1), source: { subagent: { other: 'guardian' } } });
  assert.deepEqual([isHelper(mine), isHelper(helper)], [false, true]);
  assert.equal(new CodexLog({ files: [helper, mine] }).refresh().id, id(1));
});
