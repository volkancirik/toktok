import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-')); process.env.TZ = 'Europe/Berlin';
const { claim, Jobs, next, same } = await import('../src/jobs.js'), { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js');
const MIN = 60000, H = 60 * MIN, T = new Date(2026, 11, 28, 10, 0).getTime(), tick = () => new Promise((ok) => setTimeout(ok, 5)), refuse = (code, text = code) => { throw Object.assign(new Error(text), { code }); };
const agent = (key, group = 'idle', more = {}) => ({ key, id: `id-${key}`, group, state: group, kind: 'claude', proc: { cwd: `/work/${key}` }, steps: [], ...more }), who = (key) => ({ id: `id-${key}`, key, label: key });
function make(run = () => {}) { const sent = [], state = {}; let saved = 0; const jobs = new Jobs({ state, save: () => saved++, run: async (j, text, ready) => { await run(j, text, ready); sent.push([j.to?.key ?? j.start.kinds.join(), text]); } }); return { jobs, sent, state, look: async (agents, now) => { jobs.look(agents, now); await tick(); }, saved: () => saved }; }

test('a message goes out at its time, one time, and only to an agent that is free', async () => {
  const { jobs, sent, look } = make(); jobs.add({ text: ' Run the tests ', at: T + H, to: who('a'), cwd: '/work/a' }, T); await look([agent('a')], T + H - 1); assert.deepEqual(sent, []);
  for (const g of ['working', 'waiting']) await look([agent('a', g)], T + H); await look([agent('a', 'trouble', { state: 'limit' })], T + H + MIN); await look([agent('a', 'trouble', { state: 'stuck' })], T + H + MIN); assert.deepEqual(sent, []);
  await look([agent('a', 'done')], T + 2 * H); await look([agent('a')], T + 3 * H); assert.deepEqual(sent, [['a', 'Run the tests']]); assert.deepEqual(jobs.all, []);
});
test('after 12 hours it is too late, and a closed agent gets nothing. Both leave a note', async () => {
  const { jobs, sent, look } = make(); jobs.add({ text: 'x', at: T, to: who('a'), cwd: '/' }, T); await look([agent('a', 'working')], T + 12 * H + 1); assert.match(jobs.all[0].note, /12 hours/); assert.equal(jobs.all[0].over, true); await look([agent('a')], T + 13 * H); assert.deepEqual(sent, []);
  jobs.again(jobs.all[0].id, T + 14 * H); await look([], T + 14 * H); assert.equal(jobs.all[0].over, false, 'the agents can come one after the other'); await look([], T + 14 * H + 61000); assert.equal(jobs.all[0].note, 'a is closed.'); jobs.again(jobs.all[0].id, T + 15 * H); await look([agent('new', 'idle', { id: 'id-a' })], T + 15 * H); assert.equal(sent.length, 1, 'the same session in another terminal'); assert.equal(jobs.all.length, 0);
});
test('a job that repeats: each day, on workdays, each week, also in the night when the clock changes', async () => {
  const at = (...d) => new Date(2027, ...d).getTime(); assert.equal(next(at(2, 27, 9), 'day', at(2, 27, 9)), at(2, 28, 9), 'this day has 23 hours'); assert.equal(at(2, 28, 9) - at(2, 27, 9), 23 * H); assert.equal(next(at(0, 1, 9), 'workday', at(0, 1, 9)), at(0, 4, 9), 'Friday, then Monday'); assert.equal(next(at(0, 1, 9), 'week', at(0, 20)), at(0, 22, 9)); assert.equal(next(at(0, 1, 9), 'day', at(0, 5, 10)), at(0, 6, 9));
  const { jobs, sent, look } = make(); jobs.add({ text: 'x', at: T, repeat: 'day', start: { kinds: ['codex'] }, cwd: '/' }, T); await look([], T + 5 * MIN); await look([], T + 6 * MIN); assert.deepEqual(sent, [['codex', 'x']]); assert.equal(jobs.all[0].at, T + 24 * H); await look([], T + 40 * H); assert.equal(sent.length, 1); assert.match(jobs.all[0].note, /12 hours/); assert.equal(jobs.all[0].at, T + 48 * H); await look([], T + 48 * H); assert.equal(sent.length, 2); assert.equal(jobs.all[0].note, null);
});
test('when another agent finishes, its answer goes to the next one', async () => {
  const say = (text, t) => ({ kind: 'say', text, t }), { jobs, sent, look } = make(); jobs.add({ text: 'Review this.', after: who('a'), answer: true, to: who('b'), cwd: '/' }, T); const b = agent('b');
  await look([agent('a', 'done', { steps: [say('old', T - MIN)] }), b], T); assert.deepEqual(sent, [], 'an old answer does not count'); await look([agent('a', 'working'), b], T + 1); await look([agent('a', 'waiting', { state: 'asks', steps: [say('Which one?', T + 2)] }), b], T + 2); assert.deepEqual(sent, [], 'a question is not the end');
  await look([agent('a', 'done', { steps: [say('It is ready', T + 3)] }), agent('b', 'working')], T + 3); assert.deepEqual(sent, []); await look([agent('a', 'working'), b], T + 4); assert.deepEqual(sent, [['b', 'Review this.\n\nThe answer of a in /work/a:\n\nIt is ready']], 'b was busy, and a goes on in the meantime');
  jobs.add({ text: 'Go on.', after: who('a'), answer: true, to: who('a'), cwd: '/' }, T + H); await look([agent('a', 'done', { steps: [say('quick', T + H + 5)] })], T + H + 9); assert.deepEqual(sent.at(-1), ['a', 'Go on.'], 'a short answer between two looks, and an agent knows its own answer');
  jobs.add({ text: 'x', after: who('c'), to: who('b'), cwd: '/' }, T); await look([b], T); await look([b], T + 2 * MIN); assert.equal(jobs.all[0].note, 'c closed before it finished.');
});
test('a menu at the last moment: it tries again. Any other reason stays as a note', async () => {
  let no = 'menu'; const { jobs, sent, look, state } = make(() => no && refuse(no, 'Text in the input line.')); jobs.add({ text: 'x', at: T, to: who('a'), cwd: '/' }, T); await look([agent('a')], T); assert.equal(jobs.all[0].over, false); no = 'draft'; await look([agent('a')], T + 1); assert.equal(jobs.view()[0].note, 'Text in the input line.'); assert.equal(jobs.view()[0].over, true); no = null; await look([agent('a')], T + 2); assert.deepEqual(sent, []);
  // TokTok stops while the message goes out: the next TokTok does not send it again.
  const hold = make(() => new Promise(() => {})); hold.jobs.add({ text: 'x', at: T, to: who('a'), cwd: '/' }, T); hold.jobs.look([agent('a')], T); assert.equal(hold.jobs.view()[0].over, false); const later = new Jobs({ state: structuredClone(hold.state), save() {}, run: async () => assert.fail('two times') }); later.look([agent('a')], T + 1); await tick(); assert.match(later.view()[0].note, /TokTok stopped/); assert.ok(state);
});
test('what TokTok does not plan', () => {
  const { jobs } = make(), ok = { text: 'x', at: T + H, to: who('a'), cwd: '/' }, no = (more, re) => assert.throws(() => jobs.add({ ...ok, ...more }, T), re); no({ text: ' ' }, /Write/); no({ at: T - H }, /time/); no({ at: NaN }, /time/); no({ at: T + 400 * 24 * H }, /time/); no({ repeat: 'hour' }, /repeat/); no({ repeat: 'day', after: who('b') }, /repeat/); assert.throws(() => jobs.remove('no'), /not in the list/);
  for (let i = 0; i < 40; i++) jobs.add(ok, T); no({}, /40/); assert.equal(jobs.soon(T), true); assert.equal(jobs.soon(T - 12 * H), false); assert.deepEqual(jobs.view((d) => d !== '/'), []);
});
test('the collector plans only for agents and folders that you can see', () => {
  const c = new Collector({ getConfig: () => clean({ hideFolders: [os.tmpdir()] }), state: { pins: [], hearts: {}, seen: {}, snoozed: {} }, save() {} }), at = Date.now() + H; c.publish = () => {}; c.agents.set('k', { key: 'k', id: 'i', kind: 'codex', proc: { cwd: '/work/shop' } });
  c.plan({ key: 'k', text: 'x', at }); assert.deepEqual(c.jobs.view()[0].to, { key: 'k', label: 'codex (shop)' }); assert.throws(() => c.plan({ key: 'no', text: 'x', at }), { code: 'closed' }); assert.throws(() => c.plan({ text: 'x', at, kinds: ['none'], cwd: '/' }), { code: 'kind' }); assert.throws(() => c.plan({ text: 'x', at, kinds: ['codex'], cwd: os.tmpdir() }), { code: 'hidden' }); c.plan({ text: 'x', at, kinds: ['codex', 'codex'], cwd: '/', copy: true }); assert.deepEqual(c.jobs.view()[1].start, { labels: ['codex'], copy: true }); assert.equal(c.waits, true); c.unplan(c.jobs.all[0].id); assert.equal(c.jobs.all.length, 1);
});
test('after a new start of the computer, a message goes to its chat and not to another agent with the same number', async () => {
  let got; const { jobs, sent, look } = make((j) => { got = j.to.id === 'mine' && 'claude-9'; }), to = { id: 'mine', key: 'claude-5', began: T - H, label: 'x' }, at = (key, id, started) => agent(key, 'idle', { id, proc: { cwd: '/', started } });
  jobs.add({ text: 'one', at: T, to: { ...to }, cwd: '/' }, T); await look([at('claude-5', 'other-chat', T + H), at('claude-9', 'mine', T + H)], T); assert.equal(sent.length, 1); assert.equal(got, 'claude-9'); assert.equal(same([at('claude-5', 'other-chat', T + H), at('claude-9', 'mine', T + H)], to).key, 'claude-9');
  assert.equal(same([at('claude-5', 'other-chat', T + H)], to), null); assert.equal(same([at('claude-5', 'new-chat', T - H + 900)], to).id, 'new-chat', 'the same process with a new chat'); assert.equal(same([at('claude-5', null, T)], { id: null, key: 'claude-5' }).key, 'claude-5'); assert.equal(same([], to), null); assert.equal(same([at('a', 'b', 1)], null), null);
});
test('"Try now" works after 12 hours too, and a short failure before the first key does not end a job', async () => {
  let no = null; const { jobs, sent, look } = make(() => no && refuse(no)); jobs.add({ text: 'x', after: who('a'), to: who('b'), cwd: '/' }, T); await look([agent('a', 'working'), agent('b', 'working')], T); await look([agent('a', 'done'), agent('b', 'working')], T + 1); await look([agent('b', 'working')], T + 13 * H); assert.match(jobs.all[0].note, /12 hours/);
  jobs.again(jobs.all[0].id, T + 14 * H); for (no of ['mute', 'closed']) { await look([agent('b')], T + 14 * H); assert.equal(jobs.all[0].over, false, no); } no = null; await look([agent('b')], T + 14 * H); assert.equal(sent.length, 1); assert.equal(jobs.all.length, 0);
});
test('two TokToks with the same settings send a job one time', async () => {
  const sent = [], state = { jobs: [] }, one = (st) => new Jobs({ state: st, save() {}, claim, run: async (j) => { if (j.no) { j.no = false; refuse('menu'); } sent.push(j.text); } }), a = one(state); a.add({ text: 'pay', at: T, to: who('a'), cwd: '/' }, T); a.add({ text: 'daily', at: T, repeat: 'day', to: who('a'), cwd: '/' }, T); const b = one(structuredClone(state));
  for (const x of [a, b]) x.look([agent('a')], T); await tick(); assert.deepEqual(sent, ['pay', 'daily']); assert.equal(b.all.length, 1); assert.equal(b.all[0].at, T + 24 * H); for (const x of [b, a]) x.look([agent('a')], T + 24 * H); await tick(); assert.deepEqual(sent, ['pay', 'daily', 'daily']);
  a.add({ text: 'later', at: T, to: who('a'), cwd: '/' }, T); a.all.at(-1).no = true; for (let i = 0; i < 2; i++) { a.look([agent('a')], T); await tick(); } assert.equal(sent.at(-1), 'later', 'a job that did not run gives its name back');
});
test('a daily job at 02:30 keeps its time after the night without 02:30, and a workday job never starts on a weekend', () => {
  const at = (...d) => new Date(2027, ...d).getTime(), clock = [2, 30]; let t = at(2, 27, 2, 30); const all = [1, 2, 3].map(() => { t = next(t, 'day', t, clock); const d = new Date(t); return `${d.getDate()} ${d.getHours()}:${d.getMinutes()}`; }); assert.deepEqual(all, ['28 3:30', '29 2:30', '30 2:30']);
  const { jobs } = make(), j = jobs.add({ text: 'x', at: at(0, 2, 9, 15), repeat: 'workday', to: who('a'), cwd: '/' }, at(0, 1, 12)); assert.equal(j.at, at(0, 4, 9, 15), 'Saturday becomes Monday'); assert.deepEqual(j.clock, [9, 15]);
});
test('a planned new agent does not start in a folder that is gone or hidden, and "Try now" starts only what failed', async () => {
  const cfg = {}, dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), c = new Collector({ getConfig: () => clean(cfg), state: { pins: [], hearts: {}, seen: {}, snoozed: {} }, save() {} }), started = [], now = Date.now() + H; let bad = 'codex'; c.publish = () => {}; c.start = async ({ kind }) => { if (kind === bad) throw new Error('no terminal'); started.push(kind); };
  const plan = (cwd, more) => { c.plan({ text: 'x', at: now, kinds: ['claude', 'codex'], cwd, ...more }); return c.jobs.all.at(-1); }, run = async () => { c.jobs.look([], now); await tick(); await tick(); };
  const j = plan(dir); await run(); assert.deepEqual([started, j.note, j.start.kinds], [['claude'], 'codex: no terminal', ['codex']]); bad = ''; c.unplan(j.id, true); c.jobs.look([], Date.now() + 1); await tick(); await tick(); assert.deepEqual(started, ['claude', 'codex']); assert.equal(c.jobs.all.length, 0);
  const daily = plan(dir, { repeat: 'day' }); cfg.hideFolders = [dir]; await run(); assert.match(daily.note, /hide this folder/); assert.equal(started.length, 2); cfg.hideFolders = []; const gone = plan(dir); rmdirSync(dir); c.unplan(daily.id); await run(); assert.match(gone.note, /does not exist/); assert.equal(started.length, 2);
});
test('"Try now" on a job that repeats runs it one time and keeps its day, and a long plan is refused', async () => {
  const at = (...d) => new Date(2027, ...d).getTime(), { jobs, sent, look } = make(), j = jobs.add({ text: 'weekly', at: at(0, 4, 9), repeat: 'week', to: who('a'), cwd: '/' }, at(0, 1, 12));
  jobs.again(j.id, at(0, 6, 15)); await look([agent('a')], at(0, 6, 15)); assert.deepEqual(sent, [['a', 'weekly']]); assert.equal(new Date(j.at).getDay(), 1); assert.equal(j.due, null);
  await look([agent('a')], at(0, 6, 16)); assert.equal(sent.length, 1, 'not again before its day'); assert.throws(() => jobs.add({ text: 'x'.repeat(20001), at: at(0, 7), to: who('a'), cwd: '/' }, at(0, 6)), /20,000/);
  assert.equal(jobs.add({ text: 'y'.repeat(20000), at: at(0, 7), to: who('a'), cwd: '/' }, at(0, 6)).text.length, 20000);
});
test('"Try now" after a failed run of a daily job keeps its next time, and a second tap while it runs is refused', async () => {
  const at = (...d) => new Date(2027, ...d).getTime(); let fail = true, hold = null; const { jobs, sent, look } = make(async () => { if (fail) throw Object.assign(new Error('The agent does not show your text.'), { code: 'stuck' }); await new Promise((ok) => { hold = ok; }); });
  const j = jobs.add({ text: 'daily', at: at(0, 4, 9), repeat: 'day', to: who('a'), cwd: '/' }, at(0, 4, 8)); await look([agent('a')], at(0, 4, 9)); assert.ok(j.note); assert.equal(j.at, at(0, 5, 9));
  fail = false; jobs.again(j.id, at(0, 4, 15)); assert.throws(() => jobs.again(j.id, at(0, 4, 15)), /already/); assert.equal(jobs.view()[0].running, true);
  const run = look([agent('a')], at(0, 4, 15)); await new Promise((ok) => setTimeout(ok, 10)); assert.throws(() => jobs.again(j.id, at(0, 4, 15)), /already/); hold(); await run; await new Promise((ok) => setTimeout(ok, 10));
  assert.deepEqual(sent, [['a', 'daily']]); assert.equal(j.at, at(0, 5, 9), 'the run of tomorrow stays'); assert.equal(j.due, null); assert.equal(jobs.view()[0].running, false);
});
