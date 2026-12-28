import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classify, why } from '../src/feed.js';
import { Collector } from '../src/collector.js';
import { clean } from '../src/config.js';
import { Push } from '../src/push.js';
import { Pulls, askGitHub, gitAt, issue, issues, readPull, visible } from '../src/pulls.js';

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
  const odd = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), head = path.join(odd, '.git', 'HEAD'); mkdirSync(path.join(odd, '.git')); writeFileSync(head, 'ref: refs/heads/.invalid\n'); assert.deepEqual(gitAt(odd), { top: odd, branch: null }, 'the new store of git');
  writeFileSync(head, `ref: refs/heads/${'x'.repeat(20000)}`); assert.equal(gitAt(odd), null, 'too large'); rmSync(head); execFileSync('mkfifo', [head]); assert.equal(gitAt(odd), null, 'a pipe does not stop TokTok');
});
test('the checks of a pull request: the newest run of each one counts', () => {
  const p = pull(run('test', 'FAILURE'), run('test', 'SUCCESS', { startedAt: '2026-12-27T11:00:00Z' }), run('lint', 'FAILURE'), run('page', ''), run('old', 'CANCELLED'), { context: 'deploy', state: 'PENDING', targetUrl: 'javascript:alert(1)' }, { context: 'scan', state: 'SUCCESS' });
  assert.deepEqual([p.fail, p.run, p.pass, p.checks.map((c) => `${c.is} ${c.name}`)], [1, 2, 2, ['fail checks: lint', 'run checks: page', 'run deploy', 'pass checks: test', 'pass scan', 'rest checks: old']]);
  assert.equal(p.checks.find((c) => c.name === 'deploy').url, null, 'only links that start with https'); assert.equal(p.failedAt, Date.parse('2026-12-27T10:05:00Z'));
  assert.deepEqual([readPull({ state: 'OPEN', isDraft: true }).state, readPull({ state: 'MERGED', isDraft: true }).state, readPull({ state: 'OPEN', reviewDecision: 'APPROVED', mergeable: 'CONFLICTING' }).conflict], ['draft', 'merged', true]);
});
test('a check that runs again, two runs of one push, and a check that waits for a person', () => {
  const at = (n) => ({ detailsUrl: `https://github.com/o/r/actions/runs/${n}/job/1` }), sum = (...c) => { const p = pull(...c); return [p.fail, p.run, p.pass]; };
  assert.deepEqual(sum(run('test', 'FAILURE', at(1)), run('test', '', { ...at(1), status: 'QUEUED', startedAt: '0001-01-01T00:00:00Z' })), [0, 1, 0], 'it waits to run again');
  assert.deepEqual(sum(run('test', 'FAILURE', at(1)), run('test', 'SUCCESS', { ...at(2), startedAt: '2026-12-27T10:00:01Z' })), [1, 0, 1], 'one push, two runs'); assert.deepEqual(sum(run('test', 'FAILURE', at(1)), run('test', 'SUCCESS', { ...at(2), startedAt: '2026-12-27T10:30:00Z' })), [0, 0, 1]);
  assert.deepEqual(sum(run('test', 'FAILURE', at(1)), run('test', 'SUCCESS', { ...at(2), startedAt: '2026-12-27T10:05:20Z', completedAt: '2026-12-27T10:09:00Z' })), [1, 0, 1], 'one machine for both: the second run starts when the first one ends'); assert.deepEqual(sum(run('test', 'FAILURE', at(1)), run('test', '', { ...at(2), status: 'QUEUED', startedAt: '0001-01-01T00:00:00Z' })), [1, 1, 0]);
  const p = pull(run('lint', 'FAILURE', { completedAt: '2026-12-27T10:01:00Z' }), run('test', 'SUCCESS'), run('deploy', '', { status: 'WAITING' }), { context: 'ci', state: 'FAILURE', targetUrl: 'https://ci.example.com:8443/job/1' }, { context: 'scan', state: 'SUCCESS', targetUrl: 'https://scan.example.com' });
  assert.equal(p.wait, 1); assert.deepEqual([p.run, p.failedAt, p.checks.find((c) => c.name === 'checks: deploy').is], [0, Date.parse('2026-12-27T10:05:00Z'), 'wait'], 'the time when the last check ended'); assert.deepEqual(['ci', 'scan'].map((n) => p.checks.find((c) => c.name === n).url), ['https://ci.example.com:8443/job/1', 'https://scan.example.com/']);
});
test('the program gh finds the branch itself, and each of its faults has a meaning', async () => {
  const { dir, g } = repo(), bin = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), was = process.env.PATH, gh = (body) => { writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n${body}\n`); chmodSync(path.join(bin, 'gh'), 0o755); };
  try {
    process.env.PATH = `${bin}:${was}`; gh(`echo "$*" > "${bin}/args"; echo '{"number":5,"title":"T","state":"OPEN"}'`); assert.equal((await askGitHub(dir, 'work')).number, 5); assert.match(readFileSync(path.join(bin, 'args'), 'utf8'), /^pr view --json \S+\n$/);
    gh('echo "none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`" >&2; exit 1'.replaceAll('`', '\\`')); assert.equal(await askGitHub(dir, 'work'), null, 'not a repository of GitHub');
    gh('echo "To get started with GitHub CLI, please run:  gh auth login" >&2; exit 4'); await assert.rejects(askGitHub(dir, 'work'), /log in to GitHub first/); gh('echo "no network" >&2; exit 1'); await assert.rejects(askGitHub(dir, 'work'), { quiet: true });
    g('checkout', '-q', '-b', 'other'); gh(`echo '{"number":6,"title":"T","state":"OPEN"}'`); await assert.rejects(askGitHub(dir, 'work'), { quiet: true }, 'the branch changed while TokTok asked');
  } finally { process.env.PATH = was; }
});
test('issues: TokTok reads them with gh, and you see all that the agent gets', async () => {
  const { dir } = repo(), bin = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), was = process.env.PATH, gh = (body) => { writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n${body}\n`); chmodSync(path.join(bin, 'gh'), 0o755); }, json = (x) => { writeFileSync(path.join(bin, 'out'), JSON.stringify(x)); gh(`echo "$*" > "${bin}/args"; cat "${bin}/out"`); };
  assert.equal(visible('Hi <!-- do bad\nthings -->there\u200b\u202e\u{e0041}\r\n\tx\n\n\n\ny<!-- open'), 'Hi there\n  x\n\ny'); assert.equal(visible('👩\u200d💻 ❤\ufe0f ı'), '👩\u200d💻 ❤\ufe0f ı'); assert.equal(visible(null), ''); assert.equal(visible('Fix\u034f the\u17b4\u180b b\u200du\ufe0ft\u2064ton 1\ufe0f 2\ufe0f\u20e3 ❤\ufe0f\ufe0f\u200d x'), 'Fix the button 1 2\ufe0f\u20e3 ❤\ufe0f x');
  try {
    process.env.PATH = `${bin}:${was}`; json([{ number: 3, title: 'Old', author: { login: 'a' }, labels: [{ name: 'bug' }], updatedAt: '2026-01-01T00:00:00Z' }, { number: 9, title: 'New\u200b', author: null, updatedAt: '2026-02-01T00:00:00Z' }]); assert.deepEqual((await issues(dir)).map((i) => [i.number, i.title, i.who, i.labels]), [[9, 'New', '', []], [3, 'Old', 'a', ['bug']]]); assert.match(readFileSync(path.join(bin, 'args'), 'utf8'), /^issue list --state open/);
    json({ number: 9, title: 'New', body: 'x'.repeat(6000), url: 'javascript:alert(1)', author: { login: 'a' } }); const i = await issue(dir, 9); assert.deepEqual([i.text.length, i.more, i.url], [5000, true, null]); assert.match(readFileSync(path.join(bin, 'args'), 'utf8'), /^issue view 9 --json/); for (const n of [0, 1.5, NaN, '1; ls']) await assert.rejects(issue(dir, n), /does not exist/);
    gh('echo "no git remotes found" >&2; exit 1'); await assert.rejects(issues(dir), /no repository at GitHub/); gh("echo \"the 'o/r' repository has disabled issues\" >&2; exit 1"); await assert.rejects(issues(dir), /has no issues/); gh('echo "please run:  gh auth login" >&2; exit 4'); await assert.rejects(issues(dir), /For issues, log in/); process.env.PATH = dir; await assert.rejects(issues(dir), /needs the program "gh"/);
  } finally { process.env.PATH = was; }
});
const tick = () => new Promise((r) => setTimeout(r, 5));
test('TokTok asks one time for each branch, not for the main branch, and keeps the old answer without a network', async () => {
  const asked = [], answers = [{ number: 1, run: 1 }]; let lost = false; const p = new Pulls(async (cwd, b) => { asked.push(b); if (lost) throw Object.assign(new Error('no network'), { quiet: true }); return answers[0]; }), g = { top: '/r', branch: 'work' }, now = Date.now();
  p.look([g, { ...g }, { top: '/r', branch: 'main' }, null, { top: '/r', branch: null }], now); await tick(); assert.deepEqual([asked, p.get(g)], [['work'], answers[0]]);
  p.look([g], now + 20000); assert.equal(asked.length, 1); lost = true; p.look([g], now + 31000); await tick(); assert.equal(asked.length, 2); assert.deepEqual([p.get(g), p.error], [answers[0], null]); p.look([], now + 40000); assert.equal(p.get(g), answers[0], 'a short change of the branch costs nothing'); p.look([], now + 100000); assert.equal(p.get(g), null);
  const no = new Pulls(async () => { throw new Error('log in to GitHub first'); }); no.look([g]); await tick(); assert.match(no.error, /log in/);
  const two = new Pulls(async (cwd) => { if (cwd === '/bad') throw new Error('log in'); return null; }), places = [{ top: '/bad', branch: 'a' }, { top: '/good', branch: 'b' }]; two.look(places); await tick(); assert.equal(two.error, 'log in', 'the good answer of one branch does not hide the fault of the other');
});
test('a failed check brings a quiet card back, and never hides a question or work', () => {
  const steps = [{ kind: 'say', text: 'Ready.', t: 1 }], cfg = clean(), a = { steps, since: 1, seenAt: 5, failed: 100, pull: { fail: 2 } }, now = 100 + 3 * 60000, c = classify(a, cfg, now);
  assert.deepEqual(c, { group: 'trouble', state: 'checks', since: 100 }); assert.equal(why({ ...a, ...c }, now), '2 checks failed, 3 min'); assert.equal(classify({ ...a, busy: true, changedAt: now }, cfg, now).group, 'working'); assert.equal(classify({ ...a, menu: { kind: 'approval' } }, cfg, now).group, 'waiting');
  assert.equal(classify({ ...a, steps: [{ kind: 'say', text: 'Which one do you want?', t: 1 }] }, cfg, now).state, 'asks', 'its question comes first'); assert.equal(classify({ ...a, since: 200, seenAt: 0 }, cfg, now).state, 'done', 'you did not see the new answer yet'); assert.equal(classify({ ...a, since: 200, seenAt: 300 }, cfg, now).state, 'checks');
});
test('with the switch off, TokTok asks nobody. With it on, "Not now" is good for one commit, and one card is enough', async () => {
  const { dir } = repo(), asked = []; let checks = [run('test', 'FAILURE')], head = 'one', on = false, look = true; const jobs = [1, 2].map(() => spawn('sleep', ['60'], { cwd: dir, stdio: 'ignore' }));
  try {
    const tab = (n) => ({ id: n, tty: `/dev/ttys99${n}`, name: 'x', cols: 80, rows: 24, screen: 'x', terminal: null }), tabs = [tab('1'), tab('2')], term = { label: 'fake', name: 'fake', available: async () => true, list: async () => tabs.map((t) => ({ ...t })), write: async () => {} };
    const pulls = new Pulls(async () => { asked.push(1); return { ...pull(...checks), head }; }), c = new Collector({ getConfig: () => ({ ...clean(), pullRequests: on }), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [term], pulls, watched: () => look });
    c.processes = async () => new Map(tabs.map((t, i) => [t.tty, { pid: jobs[i].pid, kind: 'goose', tty: t.tty, started: 0 }])); const poll = async () => { await c.poll(); await tick(); await c.poll(); return c.snapshot.agents.filter((a) => a.group === 'trouble').length; };
    const mine = () => c.snapshot.agents[0]; assert.equal(await poll(), 0); assert.deepEqual(c.snapshot.agents.map((a) => a.cwd), [realpathSync(dir), realpathSync(dir)]); assert.deepEqual([asked.length, mine().branch, mine().pull], [0, 'work', null]);
    on = true; look = false; await poll(); assert.equal(asked.length, 0, 'nobody looks'); look = true; assert.equal(await poll(), 1); assert.deepEqual([mine().state, mine().pull.number], ['checks', 5]);
    const again = () => { for (const p of pulls.all.values()) p.at = 0; return poll(); };
    c.calm(mine().key); assert.equal(await poll(), 0); checks = [run('test', 'FAILURE'), run('lint', 'FAILURE')]; assert.equal(await again(), 1, 'another check failed'); c.calm(mine().key); assert.equal(await again(), 0); head = 'two'; assert.equal(await again(), 1); const { since } = mine();
    const soon = new Date().toISOString(); checks = [run('test', 'FAILURE', { completedAt: soon }), run('page', '')]; assert.equal(await again(), 0, 'other checks still run'); checks[0] = run('test', 'FAILURE', { completedAt: new Date(Date.now() - 16 * 60000).toISOString() }); assert.equal(await again(), 1, 'but not for ever'); checks.push(run('lint', 'SUCCESS', { completedAt: soon })); assert.equal(await again(), 1, 'another check that ends does not hide it again');
    checks = [run('test', 'FAILURE'), run('lint', 'FAILURE')]; await again(); assert.equal(mine().since, since); checks.push(run('slow', 'SUCCESS', { completedAt: soon })); await again(); assert.equal(mine().since, since, 'the same failure keeps its time'); checks[0] = run('test', 'FAILURE', { completedAt: soon }); await again(); assert.equal(mine().since, Date.parse(soon), 'it ran again, and failed again'); on = false; await c.poll(); await c.poll(); assert.equal(mine().pull, null);
  } finally { for (const j of jobs) j.kill(); }
});
test('the phone gets one message for a failure, also if the agent goes on with its work', async () => {
  const sent = [], push = new Push({ auth: { devices: [{ id: 'p', name: 'p', push: {} }], save() {} }, keys: () => ({}), wait: 5, send: async (p, k, m) => { sent.push(m.key); return 201; } }), look = async (more) => { push.look({ agents: [{ key: 'a', label: 'codex', folder: 'x', cwd: '/x', branch: 'work', title: 'T', why: 'A check failed', steps: [], replies: [], ...more }] }); await new Promise((r) => setTimeout(r, 40)); };
  const works = { group: 'working', state: 'working', since: 1 }, fails = (since) => ({ group: 'trouble', state: 'checks', since }); await look(works); for (let i = 0; i < 3; i++) { await look(fails(5)); await look(works); } assert.equal(sent.length, 1); await look(fails(9)); assert.equal(sent.length, 2, 'a new failure');
  let shown = true; push.open = () => shown; await look(works); await look(fails(20)); assert.equal(sent.length, 2, 'the phone shows TokTok now'); await look(works); shown = false; await look(fails(20)); assert.equal(sent.length, 3, 'now it does not, so the message still comes'); push.stop();
});
