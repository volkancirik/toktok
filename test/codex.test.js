import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isService, sharedLogs } from '../src/logs/codex.js';

const dir = path.join(mkdtempSync(path.join(os.tmpdir(), 'toktok-')), '.codex', 'sessions'), T = Date.parse('2026-12-27T10:00:00Z'), MIN = 60000; mkdirSync(dir, { recursive: true });
let n = 0;
function log(cwd, at, { changed = at, more = {} } = {}) {
  const id = `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`, file = path.join(dir, `rollout-${id}.jsonl`);
  // The first line of a log gets its time later than the session itself.
  writeFileSync(file, `${JSON.stringify({ timestamp: new Date(at + 30000).toISOString(), type: 'session_meta', payload: { id, ...more, timestamp: new Date(at).toISOString(), cwd, base_instructions: { text: 'x'.repeat(9000) } } })}\n`);
  utimesSync(file, changed / 1000, changed / 1000); return { id, file };
}
const find = (procs, ...logs) => Object.fromEntries(sharedLogs(procs, logs.map((l) => l.file)));

test('Codex with a shared service: each window gets the log of its own folder', () => {
  const a = log('/work/a', T + 2000), b = log('/work/b "x"', T + 1000), helper = log('/work/a', T + 5000, { more: { parent_thread_id: 'p' } });
  assert.deepEqual(find([{ pid: 1, cwd: '/work/a', started: T }, { pid: 2, cwd: '/work/b "x"', started: T }, { pid: 3, cwd: '/work/c', started: T }], b, helper, a), { 1: a.file, 2: b.file });
});
test('Codex with a shared service: two windows in one folder, a new session, and an old one', () => {
  const one = log('/work/d', T + 2000), two = log('/work/d', T + 5 * MIN + 2000), windows = [{ pid: 1, cwd: '/work/d', started: T }, { pid: 2, cwd: '/work/d', started: T + 5 * MIN }];
  assert.deepEqual(find(windows, two, one), { 1: one.file, 2: two.file });
  assert.deepEqual(find([windows[0]], one, two), { 1: two.file }, 'after /new, the newest one counts');
  const old = log('/work/e', T - 90 * MIN, { changed: T + MIN }), older = log('/work/e', T - 80 * MIN, { changed: T - 70 * MIN });
  assert.deepEqual(find([{ pid: 1, cwd: '/work/e', started: T }], older, old), { 1: old.file }, 'opened again from the list');
  assert.deepEqual(find([{ pid: 1, cwd: '/work/x', started: T, resume: older.id }], older, old), { 1: older.file }, 'opened again by its name');
  assert.deepEqual(find([{ pid: 1, cwd: '/work/e', started: T + 2 * MIN }], old), {}, 'closed, and a fresh window in the same folder');
  assert.deepEqual(find([{ pid: 1, cwd: '/home', dir: '/work/e', started: T }], old), { 1: old.file }, 'codex -C /work/e');
});
test('Codex with a shared service: a window never gets the log of another window', () => {
  const owner = new Map(), w = (pid, at) => ({ pid, cwd: '/work/f', started: T + at }), now = (procs, ...logs) => Object.fromEntries(sharedLogs(procs, logs.map((l) => l.file), owner));
  const one = log('/work/f', T + 2000), two = log('/work/f', T + 6000); assert.deepEqual(now([w(1, 0), w(2, 4000)], one, two), { 1: one.file, 2: two.file }, 'two windows that open 4 seconds apart');
  const next = log('/work/f', T + 9 * MIN); assert.deepEqual(now([w(1, 0), w(2, 4000)], one, two, next), { 1: one.file, 2: two.file }, '/new in one of them: nothing changes while both logs are open'); assert.deepEqual(now([w(1, 0), w(2, 4000)], two, next), { 1: next.file, 2: two.file }, 'then the old log closes');
  assert.deepEqual(now([w(1, 0)], two), {}, 'window 2 closed, and its log is still open'); assert.equal(owner.has(one.file), true); now([], next); assert.deepEqual([...owner.keys()], [next.file], 'no old names stay');
});
test('Codex with a shared service: TokTok sees both windows for the first time while one has no message yet', () => {
  const setup = (cwd) => { const owner = new Map(); return [(pid, at, more) => ({ pid, cwd, started: T + at, ...more }), (procs, ...logs) => Object.fromEntries(sharedLogs(procs, logs.map((l) => l.file), owner))]; };
  let [w, now] = setup('/work/g'), all = [w(1, 0), w(2, 20 * MIN)]; const a1 = log('/work/g', T + 2000, { changed: T + 30 * MIN }), a2 = log('/work/g', T + 31 * MIN); assert.deepEqual(now(all, a1), { 1: a1.file }); assert.deepEqual(now(all, a1, a2), { 1: a1.file, 2: a2.file });
  [w, now] = setup('/work/h'); const b0 = log('/work/h', T - 90 * MIN, { changed: T + MIN }), b2 = log('/work/h', T + 5 * MIN); all = [w(1, 0, { resume: b0.id }), w(2, 4 * MIN)]; now(all, b0, b2); const b1 = log('/work/h', T + 10 * MIN);
  assert.deepEqual(now(all, b0, b2, b1), { 1: b0.file, 2: b2.file }, '/new in a window that you opened by its name'); assert.deepEqual(now(all, b2, b1), { 1: b1.file, 2: b2.file });
  [w, now] = setup('/work/i'); const c1 = log('/work/i', T + 2000), c2 = log('/work/i', T + 10 * MIN); now([w(1, 0)], c1); now([w(1, 0)], c1, c2); assert.deepEqual(now([w(1, 0), w(2, 20 * MIN)], c1, c2), { 1: c2.file }, 'the newest log of the window, not its first one');
  [w, now] = setup('/work/j'); const d1 = log('/work/j', T - MIN, { changed: T + 30 * MIN }), d2 = log('/work/j', T + 31 * MIN); all = [w(1, 0), w(2, 20 * MIN)]; assert.deepEqual(now(all, d1), {}, 'both could have it, so nobody gets it'); assert.deepEqual(now(all, d1, d2), { 1: d1.file, 2: d2.file });
});
test('only the service of Codex counts, not the one of an editor', () => {
  assert.deepEqual(['/x/bin/codex app-server --listen unix:// --analytics-default-enabled --managed-daemon', '/x/bin/codex app-server --analytics-default-enabled', '/x/bin/codex app-server daemon pid-update-loop', 'codex resume'].map(isService), [true, false, false, false]);
});
