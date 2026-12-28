import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Collector } from '../src/collector.js';
import { clean } from '../src/config.js';
import { codexLimits, isLimit, readLimits, until, waitsItself, when } from '../src/limits.js';
import CodexLog from '../src/logs/codex.js';
import { parsePanel } from '../src/panel.js';

const base = new Date(2026, 11, 27, 13, 0).getTime(), at = (...d) => new Date(...d).getTime(), RULE = '▔'.repeat(110), arrow = `${' '.repeat(109)}↓`;
test('the moment when a limit ends, in the words of each agent', () => {
  const utc = Date.UTC(2026, 11, 27, 10, 0);
  assert.equal(when("You've hit your session limit · resets 3pm (Europe/Istanbul)", utc), Date.UTC(2026, 11, 27, 12, 0)); assert.equal(when('resets 3:45pm (America/New_York)', utc), Date.UTC(2026, 11, 27, 20, 45)); assert.equal(when('resets 11am (Asia/Tokyo)', utc), Date.UTC(2026, 11, 28, 2, 0), 'the next day');
  assert.equal(when('Resets Jan 2, 2027 at 2pm (Europe/Istanbul) · day 2 of 7', utc), Date.UTC(2027, 0, 2, 11, 0)); assert.equal(when('resets Jul 1, 2027 at 12am (America/New_York)', utc), Date.UTC(2027, 6, 1, 4, 0), 'summer time');
  assert.equal(when('Resets: December 31, 22:26', base), at(2026, 11, 31, 22, 26)); assert.equal(when('Resets 27 Jan', base), at(2027, 0, 27)); assert.equal(when('or try again at 3:05 PM.', base), at(2026, 11, 27, 15, 5)); assert.equal(when('Try again at Jan 2nd, 2027 9:05 AM.', base), at(2027, 0, 2, 9, 5));
  assert.equal(when('Refreshes in 5d 14h 30m', 0), ((5 * 24 + 14) * 60 + 30) * 60000); assert.equal(when('try again in 2 hours and 5 minutes', 0), 125 * 60000);
  const tue = Date.UTC(2026, 11, 22, 12, 0); assert.equal(when("You've hit your weekly limit · resets Mon 12:00am (UTC)", tue), Date.UTC(2026, 11, 28), 'the next Monday'); assert.equal(when('resets Tue 3pm (UTC)', tue), Date.UTC(2026, 11, 22, 15)); assert.equal(when('resets Tuesday at 11am (UTC)', tue), Date.UTC(2026, 11, 29, 11), 'this day, but the time is over'); assert.equal(when('resets tomorrow at 1pm (UTC)', tue), Date.UTC(2026, 11, 23, 13));
  assert.equal(when('Your quota will reset after 20h10m5s', 0), ((20 * 60 + 10) * 60 + 5) * 1000);
  for (const t of ['Your limit will reset at 2026-12-31 16:51:01', 'resets at 2026-12-31 16:51:01', 'resets 12/31 at 3pm', 'resets 31.12. 15:00', 'resets 3pm PT', 'resets 3pm (GMT+3)', 'resets 15:00 UTC+3']) assert.equal(when(t, base), null, t); assert.equal(when('resets 15:00 UTC', tue), Date.UTC(2026, 11, 22, 15));
  for (const t of ['resets every month at 3pm', 'You hit your weekly limit.', 'try again later', 'Up to 2x usage until Jan 3, 4pm PT', 'in 8 hours']) assert.equal(when(t, base), null, t);
});
test('which errors are a limit', () => {
  for (const t of ["You've hit your session limit · resets 3pm", 'You’ve hit your usage limit. Upgrade to Pro', 'You hit your weekly limit.', 'You have exhausted your quota on this model.', 'Model quota reached', 'The usage limit is reached.']) assert.ok(isLimit(t), t);
  for (const t of ['API Error: 529 overloaded', "You've hit your monthly spend limit", 'disk quota exceeded', 'The context limit was reached', '', null]) assert.ok(!isLimit(t), String(t));
});
test('Claude Code: a long window without its closing line is still a window, and its bars are read', () => {
  const text = ['✻ Baked for 3s', RULE, '  Settings  Status   Config   Usage   Stats', '', '  Current week (all models) · 2x', '  ██████▌  ┃              ▌                          13% used', '  Resets Jan 2, 2027 at 2pm · day 2 of 7', '  Up to 2x usage until Jan 3, 4pm PT', '', '  Current week (Fable)', '           ┃                                         0% used', '  Resets Jan 2, 2027 at 2pm', '', '  Last 24h · shares overlap', '  78%  Start fresh when you switch tasks', '  Skills                  % of usage', '  /release-check                 13%'];
  const p = parsePanel([...text, arrow].join('\n')); assert.deepEqual([p.title, p.asks, p.keys], ['Settings', false, ['left', 'right', 'up', 'down', 'esc']]); assert.ok(!p.text.includes('↓'));
  assert.deepEqual(readLimits(p.text, base), [{ name: 'Current week (all models)', used: 13, resets: at(2027, 0, 2, 14) }, { name: 'Current week (Fable)', used: 0, resets: at(2027, 0, 2, 14) }]);
  assert.ok(parsePanel([...text.slice(0, 1), `${'▔'.repeat(50)} scroll wheel is sending arrow keys`, ...text.slice(2), arrow].join('\n'))); assert.equal(parsePanel(['a table', `total ${' '.repeat(40)}↓`, '❯ '].join('\n')), null); assert.equal(parsePanel(`a list${' '.repeat(40)}↓`), null, 'an arrow alone is no window');
});
test('the bars of the other agents: used or left, with the time in the title or below', () => {
  assert.deepEqual(readLimits(' Usage • Free                    Resets 27 Jan\n Monthly plan and on-demand usage\n Category        Current             Usage\n Included        3% used             ██░░░░\n   Auto          6% used             ████░░\n On-Demand       Disabled            ———————', base), [{ name: 'Included', used: 3, resets: at(2027, 0, 27) }, { name: 'Auto', used: 6, resets: at(2027, 0, 27) }]);
  assert.deepEqual(readLimits('Models & Quota\nGEMINI MODELS\n  Models within this group: Gemini Neon\n  Weekly Limit Remaining\n    [████████░░░░] 64.20%\n    Refreshes in 5d 14h\n  Five Hour Limit Remaining\n    [█░░░░░] 2.77%\n    Refreshes in 1h 38m\nCLAUDE AND GPT MODELS\n  Weekly Limit Remaining\n    [██████] 100.00%\n    Quota available', 0), [{ name: 'Gemini models, weekly limit', used: 35.8, resets: 134 * 36e5 }, { name: 'Gemini models, five hour limit', used: 97.2, resets: 98 * 6e4 }, { name: 'Claude and gpt models, weekly limit', used: 0, resets: null }]);
  assert.deepEqual(readLimits('  Weekly limit (X Premium)\n\n  ███░░░░░░░  11%\n  Resets: December 31, 22:26\n\n  Total tokens:   63,313', base), [{ name: 'Weekly limit (X Premium)', used: 11, resets: at(2026, 11, 31, 22, 26) }]);
  assert.deepEqual(readLimits('Context usage\n███░░░ 42%\n84k of 200k tokens', base), [], 'the context is no limit of a plan');
});
test('Codex: the numbers of its log', () => {
  assert.deepEqual(codexLimits({ limit_id: 'codex', primary: { used_percent: 12.34, window_minutes: 300, resets_at: 1000 }, secondary: { used_percent: 100, window_minutes: 10080, resets_at: 2000 } }), [{ name: '5 hours', used: 12.3, resets: 1e6 }, { name: 'Week', used: 100, resets: 2e6 }]); assert.deepEqual([codexLimits(null), codexLimits({ limit_id: 'other', primary: { used_percent: 1 } }), codexLimits({ primary: null })], [[], [], []]);
  assert.equal(until("You've hit your usage limit.", 5e5, codexLimits({ primary: { used_percent: 100, window_minutes: 300, resets_at: 1000 }, secondary: { used_percent: 40, window_minutes: 10080, resets_at: 2000 } })), 1e6); assert.equal(until('You hit your weekly limit.', 5e5, []), null);
});

// An agent at a limit that ended some minutes ago (or ends later). The terminal is a fake one that shows what TokTok types.
const hhmm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
async function agent(minutes, { config = {}, line = '', state = {}, error, below = () => '', behind = '', started = 0 } = {}) {
  const now = Date.now(), end = now + minutes * 60000, typed = [], sent = [], tab = { id: 't', tty: '/dev/ttys999', name: 'x', cols: 80, rows: 24, line }, draw = () => { tab.screen = `answer\n──────────────────────\n❯ ${tab.line}\n──────────────────────\n  ? for shortcuts${below(end)}`; };
  const type = async (id, t) => { typed.push(t); if (t === '\r') { if (tab.line) sent.push(tab.line); tab.line = ''; } else if (t === '\x7f') tab.line = tab.line.slice(0, -1); else if (t[0] !== '\x1b') tab.line += t + behind; draw(); }, terminal = { label: 'fake', available: async () => true, list: async () => [{ ...tab, terminal }], write: type, paste: type }; tab.terminal = terminal; draw();
  const cfg = clean(config), c = new Collector({ getConfig: () => cfg, state: { seen: {}, snoozed: {}, pins: [], hearts: {}, ...state }, save() {}, terminals: [terminal] }), proc = { pid: process.pid, kind: 'claude', tty: tab.tty, started: started || Math.min(now, end) - 36e5 }; c.processes = async () => new Map([[proc.tty, proc]]);
  const log = { at: Math.min(now, end) - 36e5, error: error ?? `You've hit your session limit · resets ${hhmm(end)}` }; await c.poll(); const a = [...c.agents.values()][0]; a.log = { refresh: () => ({ id: 's1', steps: [{ kind: 'user', text: 'go', t: now - 36e5 }], busy: false, since: now, errorAt: log.at, error: log.error }) };
  await c.poll(); const settle = async () => { await c.poll(); await new Promise((r) => setTimeout(r, 1500)); }; return { c, a, typed, sent, log, tab, settle, key: a.key, view: () => c.publish().agents[0] };
}
test('at a limit, the card says until when. TokTok sends nothing by itself', async () => {
  const { typed, view, settle } = await agent(-5); await settle(); const v = view(); assert.deepEqual([v.state, v.limit.planned, typed], ['limit', false, []]); assert.ok(Math.abs(v.limit.until - (Date.now() - 5 * 60000)) < 120000);
});
test('it continues only after you ask for it, only after the time, and only one time', async () => {
  const early = await agent(30); early.c.later(early.key, true); await early.settle(); assert.deepEqual([early.view().limit.planned, early.typed, early.c.waits], [true, [], true]);
  // On a busy computer, the message can need more than one look.
  const x = await agent(-5); x.c.later(x.key, true); for (let i = 0; i < 6 && x.typed.length < 2; i++) await x.settle(); assert.deepEqual(x.typed, [clean().limitText, '\r']); await x.settle(); assert.equal(x.typed.length, 2); assert.equal(x.view().limit.planned, false);
  const again = await agent(-5, { config: { continueAfterLimit: true }, state: x.c.state }); await again.settle(); assert.deepEqual(again.typed, [], 'a new start of TokTok does not send it again');
});
test('the setting works for all agents, but not for one that you took out, that went on, or that waits too long', async () => {
  const config = { continueAfterLimit: true }, x = await agent(-5, { config }); await x.settle(); assert.equal(x.typed.length, 2);
  const out = await agent(-5, { config, state: { later: { s1: { on: false, end: Date.now() - 5 * 60000 } } } }); await out.settle(); assert.deepEqual(out.typed, []);
  const went = await agent(30, { config }); went.log.error = null; await went.settle(); assert.deepEqual([went.typed, went.view().limit, went.c.waits], [[], null, false]); assert.throws(() => went.c.later(went.key, true), { code: 'limit' });
  const late = await agent(-1500, { config }); await late.settle(); assert.deepEqual([late.typed, late.view().limit.planned], [[], true], 'a day later is too late');
  const unknown = await agent(0, { config, error: 'You hit your weekly limit.' }); await unknown.settle(); assert.deepEqual([unknown.typed, unknown.view().limit.until], [[], null]);
});
test('a text in the input line stops the message, and the card says why', async () => {
  const x = await agent(-5, { config: { continueAfterLimit: true }, line: 'my half thought ' }); await x.settle(); assert.ok(!x.typed.includes('\r')); assert.match(x.view().limit.note, /already had the text/);
  const y = await agent(-5, { line: 'my half thought ' }); await assert.rejects(y.c.say(y.key, '/usage'), /So nothing is sent/); assert.equal(y.tab.line, 'my half thought ', 'TokTok takes its own short command back');
});
test('TokTok never sends a draft of yours: not one with an empty line, and not one behind its own text', async () => {
  const config = { continueAfterLimit: true };
  for (const x of [await agent(-5, { config, line: 'Do NOT delete the\n\nold table ' }), await agent(-5, { config, behind: 'my half thought' })]) { await x.settle(); assert.deepEqual(x.sent, []); assert.match(x.view().limit.note, /nothing is sent/); }
  const y = await agent(-5, { line: 'Do NOT delete the\n\nold table ' }); await assert.rejects(y.c.say(y.key, 'Run the tests please'), { code: 'draft' }); assert.deepEqual(y.sent, []);
});
test('a message at the wrong moment waits, and its one try is not lost', async () => {
  const config = { continueAfterLimit: true }, x = await agent(-5); x.a.saidAt = Date.now() - 1000; await assert.rejects(x.c.later(x.key, true, true), { code: 'late' }); assert.deepEqual(x.typed, []); x.a.saidAt = Date.now() - 11000; x.c.later(x.key, true); await x.settle(); assert.equal(x.sent.length, 1, 'later it goes out');
  const old = await agent(-5, { config, started: Date.now() }); await old.settle(); assert.deepEqual([old.typed, old.view().limit.planned], [[], false], 'an old session that you open after its limit ended'); old.c.later(old.key, true); await old.settle(); assert.equal(old.sent.length, 1, 'but you can ask for it');
  const own = await agent(30, { below: (end) => `\n  Continuing automatically at ${hhmm(end)} · esc to cancel` }); await assert.rejects(own.c.checkLimits('claude'), { code: 'agent' }); assert.deepEqual(own.typed, []);
  const word = await agent(30, { below: () => '\n⏺ Continuing automatically with the next file.' }); word.log.error = null; await word.c.poll(); assert.notEqual(word.view().state, 'limit', 'the same words in an answer');
});
test('your choice is for one limit only, and the time of the error counts, not the time when you open the session again', async () => {
  const x = await agent(-5); x.c.later(x.key, true); await x.settle(); assert.equal(x.typed.length, 2); x.log.error = null; await x.c.poll(); x.log.at = Date.now() - 36e5; x.log.error = `You've hit your session limit · resets ${hhmm(Date.now() + 40 * 60000)}`; await x.c.poll(); assert.equal(x.view().limit.planned, false);
  const o = await agent(30, { config: { continueAfterLimit: true } }); o.log.at = Date.now() - 5 * 864e5; await o.settle(); assert.ok(o.view().limit.until < Date.now() - 3 * 864e5); assert.deepEqual(o.typed, []);
});
test('TokTok does not type into a question or a window, nor after you, nor if Claude Code waits by itself', async () => {
  const config = { continueAfterLimit: true };
  const q = await agent(-5, { config }), was = q.a.log.refresh; q.a.log.refresh = () => ({ ...was(), waiting: 'input needed' }); await q.settle(); assert.deepEqual([q.typed, q.view().state], [[], 'question']);
  const two = await agent(-5); await Promise.all([two.c.say(two.key, 'go on'), assert.rejects(two.c.later(two.key, true, true), { code: 'late' })]); assert.deepEqual(two.typed, ['go on', '\r']);
  const own = await agent(-5, { config, below: (end) => `\n  Usage limit reached\n  Continuing automatically at ${hhmm(end)} · esc to cancel` }); await own.settle(); assert.deepEqual([own.typed, own.view().state, own.view().limit.own, own.view().panel ?? null], [[], 'limit', true, null]);
  assert.ok(waitsItself('x\n  Continuing automatically at 3:45pm · esc to cancel')); assert.equal(waitsItself('❯ '), null);
});
test('an empty message in Settings means the normal one', () => { assert.equal(clean({ limitText: ' ' }).limitText, clean().limitText); });
test('Codex: a limit at the end of a turn', () => {
  const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'toktok-')), '.codex', 'sessions'); mkdirSync(dir, { recursive: true }); const T = '2026-12-27T10:00:00.000Z', text = "You've hit your usage limit. Try again at 3:05 PM.", read = (n, ...l) => { const f = path.join(dir, `rollout-00000000-0000-0000-0000-00000000000${n}.jsonl`); writeFileSync(f, l.map((p) => `${JSON.stringify({ timestamp: T, type: 'event_msg', payload: p })}\n`).join('')); return new CodexLog({ files: [f] }).refresh(); };
  for (const r of [read(1, { type: 'task_started' }, { type: 'task_complete', last_agent_message: 'Half of it is ready.', error: { message: text } }), read(2, { type: 'task_started' }, { type: 'error', message: text }, { type: 'task_complete', last_agent_message: null })]) assert.deepEqual([r.error, r.errorAt, isLimit(r.error)], [text, Date.parse(T), true]);
  assert.match(read(3, { type: 'task_started' }, { type: 'task_complete', last_agent_message: null }).error, /without an answer/);
});
