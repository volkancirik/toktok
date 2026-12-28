import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = process.env.XDG_DATA_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { Sum, antigravity, claude, codex, grok, opencode, price, priceDate } = await import('../src/cost.js'), { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js');
const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), log = (name, rows) => { const f = path.join(dir, name); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, rows.map((r) => `${JSON.stringify(r)}\n`).join('')); return f; }, near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-9, `${text ?? ''} ${a} is not ${b}`);

test('a price: the names of one model, and no guess for an unknown one', () => {
  assert.match(priceDate, /^\d{4}-\d\d-\d\d$/); const p = price('claude-opus-5-6'); assert.deepEqual(p, [4, 20, 0.2, 5]); for (const n of ['claude-opus-5-6[1m]', 'anthropic/claude-opus-5-6', 'claude-opus-5-6-20261221', 'Claude Opus-5-6']) assert.equal(price(n), p, n); for (const n of ['claude-opus-9', 'constructor', '__proto__', '', null, 'gpt']) assert.equal(price(n), null, String(n));
  near(new Sum().add('claude-haiku-5-5', { in: 50000, read: 50000, out: 1e6 }).view.usd, 0.005 + 0.0005 + 0.5, 'short'); near(new Sum().add('claude-haiku-5-5', { in: 50001, read: 50000, out: 1e6 }).view.usd, 0.0250005 + 0.0025 + 2.5, 'a long input costs more'); const mixed = new Sum().add('no-such-model', { in: 5 }).add('claude-opus-5-6', { out: 1e6 }).view; assert.deepEqual([mixed.usd, mixed.part, mixed.tokens], [20, true, 1000005]); assert.deepEqual([new Sum().add('no', { in: 5 }).view.usd, new Sum().view.usd, new Sum().add('no', { in: NaN, out: -3 }).view.tokens], [null, 0, 0]);
});
test('Claude Code: one answer has many lines, helpers count too, and an answer from the cache of one hour costs more to write', async () => {
  const u = (more) => ({ input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5000, output_tokens: 100, cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 0 }, ...more }), line = (id, usage, model = 'claude-opus-5-6') => ({ type: 'assistant', uuid: `${id}-${Math.random()}`, message: { id, model, usage, content: [] } });
  const f = log('c/s1.jsonl', [line('m1', u({ output_tokens: 1 })), line('m1', u()), line('m2', u({ speed: 'fast', server_tool_use: { web_search_requests: 2 } })), line('m3', u(), '<synthetic>'), { type: 'user', message: { content: 'the word output_tokens' } }]), one = (10 * 4 + 1000 * 8 + 5000 * 0.2 + 100 * 20) / 1e6;
  let v = await claude(f); near(v.usd, one + one * 2 + 0.02); assert.deepEqual([v.in, v.read, v.write, v.out, v.models], [20, 10000, 2000, 200, ['claude-opus-5-6']]); assert.equal(await claude(f), v, 'the same log, the same answer'); log('c/s1/subagents/agent-ab12.jsonl', [line('h1', u(), 'claude-haiku-5-5')]); log('c/s1/subagents/model-calls.jsonl', [line('h2', u())]); v = await claude(f); near(v.usd, one * 3 + 0.02 + (10 * 0.1 + 1000 * 0.2 + 5000 * 0.01 + 100 * 0.5) / 1e6);
  log('c/s1/subagents/workflows/w1/agent-cd34.jsonl', [line('w1', u({ inference_geo: 'us' }))]); const next = await claude(f); near(next.usd, v.usd + one * 1.1, 'a helper of a workflow, only in the US'); assert.equal(next.out, 400);
  appendFileSync(f, `${JSON.stringify(line('m4', u()))}\n{"type":"assistant","message":{"id":"cut","usage":{"output_tokens"`); assert.equal((await claude(f)).out, 500, 'a line that is not whole yet');
});
test('Codex: its log repeats the sum of the whole chat', async () => {
  const at = (i, c, o, last = i) => ({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: i, cached_input_tokens: c, output_tokens: o, total_tokens: i + o }, last_token_usage: { input_tokens: last, cached_input_tokens: 0, output_tokens: 7, total_tokens: last + 7 } } } }), model = (m) => ({ type: 'turn_context', payload: { model: m } });
  const v = await codex(log('x.jsonl', [model('gpt-6.2-sol'), { type: 'event_msg', payload: { type: 'token_count', info: null } }, at(1000, 400, 50), at(1000, 400, 50), at(3000, 2000, 100, 2000), model('gpt-6-luna'), at(4000, 2000, 200, 1000), at(500, 0, 7, 500)])); assert.deepEqual([v.in, v.read, v.out], [1000 + 1000 + 500, 2000, 207]);
  near(v.usd, (600 * 2 + 400 * 0.1 + 50 * 10 + 400 * 2 + 1600 * 0.1 + 50 * 10) / 1e6 + (1000 * 0.1 + 100 * 0.5 + 500 * 0.1 + 7 * 0.5) / 1e6); const long = await codex(log('y.jsonl', [model('gpt-6.2-sol'), at(600000, 0, 0, 1000)])); near(long.usd, 1.2, 'many short calls are not one long call');
});
test('Grok and OpenCode know their price. Antigravity gives tokens', async () => {
  const usage = { inputTokens: 1000, outputTokens: 20, cachedReadTokens: 900, cacheCreationTokens: 0, costUsdTicks: 402927200 }, g = await grok(log('g.jsonl', [{ params: { update: { sessionUpdate: 'turn_completed', usage: { ...usage, modelUsage: { 'grok-4.7-build': usage } } } } }, { params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'turn_completed' } } } }])); near(g.usd, 0.04029272); assert.deepEqual([g.own, g.in, g.read, g.out, g.models], [true, 100, 900, 20, ['grok-4.7-build']]);
  near(opencode([{ modelID: 'x', cost: 0.5, tokens: { input: 1, output: 1, reasoning: 1, cache: { read: 1, write: 1 } } }, { modelID: 'claude-opus-5-6', cost: 0, tokens: { input: 0, output: 5e5, reasoning: 5e5 } }, {}]).usd, 20.5); assert.equal(opencode([{ modelID: 'big-pickle', cost: 0, tokens: { input: 5, output: 5 } }]).usd, null);
  const a = await antigravity(log('a.jsonl', [{ type: 'PLANNER_RESPONSE', model: 'gemini-3.8-flash-high', input_tokens: 1e6, cache_read_tokens: 1e6, output_tokens: 1e6 }, { type: 'USER_INPUT', content: 'output_tokens', input_tokens: 5 }])); near(a.usd, 1.5 + 0.15 + 7.5);
  for (const [model, usd] of [['Gemini 3.1 Pro (High)', 2], ['Claude Sonnet 4.6 (Thinking)', 3], ['gemini-4-neon', 3], ['Something New (Low)', null]]) assert.equal((await antigravity(log(`${model}.jsonl`, [{ type: 'PLANNER_RESPONSE', model, input_tokens: 1e5, output_tokens: 0 }]))).usd?.toFixed(3) ?? null, usd === null ? null : (usd / 10).toFixed(3), model); await assert.rejects(grok(path.join(dir, 'none.jsonl')));
});
test('OpenCode: a helper of a helper counts too, and another chat does not', async () => {
  const share = path.join(process.env.XDG_DATA_HOME, 'opencode'); mkdirSync(share); const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(path.join(share, 'opencode.db')), row = (cost) => JSON.stringify({ role: 'assistant', modelID: 'x', cost, tokens: { input: 1, output: 1 } });
  db.exec('create table session (id, parent_id); create table message (session_id, data)'); for (const [id, up, cost] of [['a', null, 1], ['b', 'a', 2], ['c', 'b', 4], ['d', null, 8]]) { db.prepare('insert into session values (?, ?)').run(id, up); db.prepare('insert into message values (?, ?)').run(id, row(cost)); }
  const { default: OpenCodeLog } = await import('../src/logs/opencode.js'), l = new OpenCodeLog({}); l.cache = { id: 'a' }; assert.equal(l.cost().usd, 7); db.close();
});
test('the page gets one line for each open agent, also if it does not say its tokens', async () => {
  const c = new Collector({ getConfig: () => clean(), state: { pins: [], hearts: {}, seen: {}, snoozed: {} }, save() {} }); let n = 0; const add = (key, cost) => c.agents.set(key, { key, log: cost && { cost } }); add('a', async () => { n++; return new Sum().add('claude-opus-5-6', { out: 1e6 }).view; }); add('b', () => null); add('c'); add('d', async () => { throw new Error('x'); }); add('e', async () => { c.agents.delete('e'); return null; });
  const [r, same] = await Promise.all([c.cost(), c.cost()]); assert.equal(r, same); assert.equal(n, 1, 'two pages, one count'); assert.deepEqual(r.agents.map((x) => [x.key, x.tokens, x.usd]), [['a', 1e6, 20], ['b', 0, undefined], ['c', 0, undefined], ['d', 0, undefined]]); assert.equal(r.date, priceDate);
});
