import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classify, why } from '../src/feed.js';
import { Collector } from '../src/collector.js';
import { clean } from '../src/config.js';
import { Pulls, gitAt, readPull } from '../src/pulls.js';

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
function repo(branch = 'work') {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-git-')), g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=user@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, env, stdio: 'pipe', encoding: 'utf8' });
  g('init', '-q', '-b', branch); g('commit', '-q', '--allow-empty', '-m', 'one'); mkdirSync(path.join(dir, 'a/b'), { recursive: true }); return { dir, g };
}
const run = (name, conclusion, more = {}) => ({ name, workflowName: 'checks', status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion, startedAt: '2026-12-27T10:00:00Z', completedAt: '2026-12-27T10:05:00Z', detailsUrl: 'https://github.com/o/r/actions/1', ...more });
const pull = (...checks) => readPull({ number: 5, title: 'T', url: 'https://github.com/o/r/pull/5', state: 'OPEN', isDraft: false, reviewDecision: '', mergeable: 'MERGEABLE', headRefOid: 'abc', statusCheckRollup: checks });

test('the branch of a folder, also below the top, in a worktree, and without a branch', () => {
  const { dir, g } = repo(); assert.deepEqual(gitAt(path.join(dir, 'a/b')), { top: dir, branch: 'work' });
  g('worktree', 'add', '-q', '-b', 'feature/two', path.join(dir, 'copy')); assert.deepEqual(gitAt(path.join(dir, 'copy')), { top: path.join(dir, 'copy'), branch: 'feature/two' });
  g('checkout', '-q', '--detach'); assert.equal(gitAt(dir).branch, null); assert.equal(gitAt(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), null);
  const bad = mkdtempSync(path.join(os.tmpdir(), 'toktok-')); writeFileSync(path.join(bad, '.git'), 'nothing'); assert.equal(gitAt(bad), null);
});
test('the checks of a pull request: the newest run of each one counts', () => {
  const p = pull(run('test', 'FAILURE'), run('test', 'SUCCESS', { startedAt: '2026-12-27T11:00:00Z' }), run('lint', 'FAILURE'), run('page', ''), run('old', 'CANCELLED'), { context: 'deploy', state: 'PENDING', targetUrl: 'javascript:alert(1)' }, { context: 'scan', state: 'SUCCESS' });
  assert.deepEqual([p.fail, p.run, p.pass, p.checks.map((c) => `${c.is} ${c.name}`)], [1, 2, 2, ['fail checks: lint', 'run checks: page', 'run deploy', 'pass checks: test', 'pass scan', 'rest checks: old']]);
  assert.equal(p.checks.find((c) => c.name === 'deploy').url, null, 'only links that start with https'); assert.equal(p.failedAt, Date.parse('2026-12-27T10:05:00Z'));
  assert.deepEqual([readPull({ state: 'OPEN', isDraft: true }).state, readPull({ state: 'MERGED', isDraft: true }).state, readPull({ state: 'OPEN', reviewDecision: 'APPROVED', mergeable: 'CONFLICTING' }).conflict], ['draft', 'merged', true]);
});
const tick = () => new Promise((r) => setTimeout(r, 5));
test('TokTok asks one time for each branch, not for the main branch, and keeps the old answer without a network', async () => {
  const asked = [], answers = [{ number: 1, run: 1 }]; let lost = false; const p = new Pulls(async (cwd, b) => { asked.push(b); if (lost) throw Object.assign(new Error('no network'), { quiet: true }); return answers[0]; }), g = { top: '/r', branch: 'work' }, now = Date.now();
  p.look([g, { ...g }, { top: '/r', branch: 'main' }, null, { top: '/r', branch: null }], now); await tick(); assert.deepEqual([asked, p.get(g)], [['work'], answers[0]]);
  p.look([g], now + 20000); assert.equal(asked.length, 1); lost = true; p.look([g], now + 31000); await tick(); assert.equal(asked.length, 2); assert.deepEqual([p.get(g), p.error], [answers[0], null]); p.look([], now); assert.equal(p.get(g), null);
  const no = new Pulls(async () => { throw new Error('log in to GitHub first'); }); no.look([g]); await tick(); assert.match(no.error, /log in/);
});
test('a failed check brings a quiet card back, and never hides a question or work', () => {
  const steps = [{ kind: 'say', text: 'Ready.', t: 1 }], cfg = clean(), a = { steps, since: 1, seenAt: 5, failed: 100, pull: { fail: 2 } }, now = 100 + 3 * 60000, c = classify(a, cfg, now);
  assert.deepEqual(c, { group: 'trouble', state: 'checks', since: 100 }); assert.equal(why({ ...a, ...c }, now), '2 checks failed, 3 min'); assert.equal(classify({ ...a, busy: true, changedAt: now }, cfg, now).group, 'working'); assert.equal(classify({ ...a, menu: { kind: 'approval' } }, cfg, now).group, 'waiting');
});
test('with the switch off, TokTok asks nobody. With it on, "Not now" is good for one commit, and one card is enough', async () => {
  const { dir } = repo(), asked = []; let head = 'one', on = false, look = true; const jobs = [1, 2].map(() => spawn('sleep', ['60'], { cwd: dir, stdio: 'ignore' }));
  try {
    const tab = (n) => ({ id: n, tty: `/dev/ttys99${n}`, name: 'x', cols: 80, rows: 24, screen: 'x', terminal: null }), tabs = [tab('1'), tab('2')], term = { label: 'fake', name: 'fake', available: async () => true, list: async () => tabs.map((t) => ({ ...t })), write: async () => {} };
    const pulls = new Pulls(async () => { asked.push(1); return { ...pull(run('test', 'FAILURE')), head }; }), c = new Collector({ getConfig: () => ({ ...clean(), pullRequests: on }), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [term], pulls, watched: () => look });
    c.processes = async () => new Map(tabs.map((t, i) => [t.tty, { pid: jobs[i].pid, kind: 'goose', tty: t.tty, started: 0 }])); const poll = async () => { await c.poll(); await tick(); await c.poll(); return c.snapshot.agents.filter((a) => a.group === 'trouble').length; };
    const mine = () => c.snapshot.agents[0]; assert.equal(await poll(), 0); assert.deepEqual(c.snapshot.agents.map((a) => a.cwd), [realpathSync(dir), realpathSync(dir)]); assert.deepEqual([asked.length, mine().branch, mine().pull], [0, 'work', null]);
    on = true; look = false; await poll(); assert.equal(asked.length, 0, 'nobody looks'); look = true; assert.equal(await poll(), 1); assert.deepEqual([mine().state, mine().pull.number], ['checks', 5]);
    c.calm(mine().key); assert.equal(await poll(), 0); head = 'two'; for (const p of pulls.all.values()) p.at = 0; assert.equal(await poll(), 1); on = false; await c.poll(); await c.poll(); assert.equal(mine().pull, null);
  } finally { for (const j of jobs) j.kill(); }
});
