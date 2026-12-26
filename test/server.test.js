import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';
import { clean } from '../src/config.js';

const key = 'a'.repeat(48), calls = [];
let server, port;
before(async () => {
  const collector = Object.assign(new EventEmitter(), { snapshot: { agents: [], errors: [] }, poll: async () => {}, publish() {}, answer: async (...a) => { calls.push(a); return { ok: true }; } });
  port = 20000 + (process.pid % 20000);
  server = createServer({ collector, token: key, port, getConfig: () => clean(), setPhone: async () => null, setConfig: (c) => c }).make();
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
});
after(() => { server.close(); server.closeAllConnections(); });

const ask = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((res, rej) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (x) => { let b = ''; x.on('data', (d) => (b += d)); x.on('end', () => res({ status: x.statusCode, headers: x.headers, body: b })); });
  r.on('error', rej); r.end(body);
});
const good = () => ({ cookie: `toktok_${port}=${key}`, 'x-toktok': '1', 'content-type': 'application/json' });
const post = (headers) => ask('/api/answer', { method: 'POST', headers, body: JSON.stringify({ key: 'k', sig: 's', index: 0 }) });

test('the page and the API need the key', async () => {
  assert.equal((await ask('/api/closed?cwd=/')).status, 403);
  assert.equal((await ask('/?k=wrong')).status, 403);
  const first = await ask(`/?k=${key}`), cookie = String(first.headers['set-cookie']);
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
});
test('typing into a terminal needs the key, the right host, the right origin and the header', async () => {
  assert.equal((await post(good())).status, 200); assert.equal(calls.length, 1);
  assert.equal((await post({ ...good(), cookie: '' })).status, 403);
  assert.equal((await post({ ...good(), host: 'evil.example' })).status, 403);
  assert.equal((await post({ ...good(), origin: 'https://evil.example' })).status, 403);
  const { 'x-toktok': _, ...none } = good(); assert.equal((await post(none)).status, 403);
  assert.equal(calls.length, 1, 'no refused request may reach an agent');
});
test('no file outside the public folder', async () => {
  for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/src/server.js', '/.DS_Store']) assert.notEqual((await ask(p, { headers: good() })).status, 200, p);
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
