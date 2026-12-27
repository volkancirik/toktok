import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { Copies, slug } = await import('../src/copies.js'), { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), git = (dir, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=user@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, env, stdio: 'pipe', encoding: 'utf8' }).trim();
function repo() {
  const dir = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-git-'))), 'shop'), put = (f, t) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), t); };
  put('app/a.js', 'one\n'); put('.gitignore', '.env\n'); git(dir, 'init', '-q', '-b', 'main'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'one'); return { dir, put };
}
const branches = (dir) => git(dir, 'branch', '--format=%(refname:short)').split('\n').sort();

test('the name of a branch comes from the task', () => {
  assert.deepEqual(['Füge einen Timer hinzu!', 'Add a sleep timer to the player, please', 'Işık ekle', '修复', '../../etc; rm -rf ~', 'a'.repeat(90)].map(slug), ['fuge-einen-timer-hinzu', 'add-a-sleep-timer-to', 'isik-ekle', 'task', 'etc-rm-rf', 'task']);
});
test('each agent gets a copy of the last commit, with its own branch, and without your open changes', async () => {
  const { dir, put } = repo(), state = {}, c = new Copies({ state, save() {} }); put('app/a.js', 'open change\n'); put('new.txt', 'x\n'); put('.env', 'KEY=1\n');
  const hook = path.join(dir, '.git/hooks/post-checkout'); mkdirSync(path.dirname(hook), { recursive: true }); writeFileSync(hook, `#!/bin/sh\ntouch '${dir}/ran'\n`); chmodSync(hook, 0o755);
  assert.deepEqual(await c.about(path.join(dir, 'app')), { git: true, top: dir, branch: 'main', commit: true, open: 2 });
  const [a, b] = await c.make(path.join(dir, 'app'), ['claude', 'codex'], 'Add a timer', 't1'); assert.deepEqual([a, b].map((d) => path.basename(path.dirname(d))), ['add-a-timer-claude', 'add-a-timer-codex']); assert.equal(path.basename(a), 'app');
  assert.equal(readFileSync(path.join(a, 'a.js'), 'utf8'), 'one\n'); for (const f of ['new.txt', '.env']) assert.equal(existsSync(path.join(a, '..', f)), false); assert.equal(existsSync(path.join(dir, 'ran')), false, 'no hook runs');
  assert.deepEqual(branches(dir), ['main', 'toktok/add-a-timer-claude', 'toktok/add-a-timer-codex']); assert.equal(readFileSync(path.join(dir, 'app/a.js'), 'utf8'), 'open change\n'); assert.equal(c.origin(path.join(a, 'x')), path.join(dir, 'app/x')); assert.equal(c.origin('/other'), '/other');
  const [again] = await c.make(a, ['claude'], 'Add a timer', 't2'); assert.equal(path.basename(path.dirname(again)), 'add-a-timer-claude-2'); assert.equal(c.at(again).from, dir, 'a copy of a copy belongs to the first folder');
});
test('to remove a copy never loses work without your yes', async () => {
  const { dir } = repo(), state = {}, c = new Copies({ state, save() {} }), [clean1, dirty, work] = await c.make(dir, ['claude', 'codex', 'grok'], 'Task', 't');
  assert.deepEqual(await c.remove(clean1), { ok: true, branch: null }); assert.equal(existsSync(clean1), false);
  writeFileSync(path.join(dirty, 'app/a.js'), 'two\n'); writeFileSync(path.join(dirty, 'n.txt'), 'n\n'); assert.deepEqual(await c.remove(dirty), { ok: false, lose: 2 }); writeFileSync(path.join(dirty, 'm.txt'), 'm\n'); assert.deepEqual(await c.remove(dirty, 2), { ok: false, lose: 3 }, 'a new file since you looked'); assert.ok(existsSync(dirty)); assert.deepEqual(await c.remove(dirty, 3), { ok: true, branch: null }); assert.equal(existsSync(dirty), false);
  writeFileSync(path.join(work, 'app/a.js'), 'done\n'); git(work, 'commit', '-qam', 'work'); assert.deepEqual(await c.remove(work), { ok: true, branch: 'toktok/task-grok' }); assert.deepEqual(branches(dir), ['main', 'toktok/task-grok']); assert.equal(git(dir, 'show', 'toktok/task-grok:app/a.js'), 'done'); assert.deepEqual(state.copies, {});
  await assert.rejects(c.remove(dir), { code: 'copy' }); await assert.rejects(c.remove('/etc'), { code: 'copy' }); assert.ok(existsSync(dir));
  const [gone] = await c.make(dir, ['claude'], 'Task', 't'); rmSync(gone, { recursive: true }); assert.deepEqual(await c.remove(gone), { ok: true, branch: null }); assert.deepEqual(branches(dir), ['main', 'toktok/task-grok']); assert.deepEqual(state.copies, {});
});
test('no git, no commit, or a git that fails: no half copies', async () => {
  const c = new Copies({ state: {}, save() {} }), none = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))); assert.deepEqual(await c.about(none), { git: false }); await assert.rejects(c.make(none, ['claude'], 'x', 't'), /no git/); git(none, 'init', '-q'); await assert.rejects(c.make(none, ['claude'], 'x', 't'), /no commit/);
  const { dir } = repo(); git(dir, 'branch', 'toktok'); await assert.rejects(c.make(dir, ['claude', 'codex'], 'x', 't'), /could not make the copy/); assert.deepEqual([branches(dir), c.all], [['main', 'toktok'], {}]);
});

// Two agents (here: two sleeping programs) in two copies, and a fake terminal that starts nothing.
test('start, hide, compare and remove, through the collector', async () => {
  const { dir } = repo(), jobs = [], tabs = [], opened = [], cfg = clean(); const term = { label: 'fake', name: 'fake', available: async () => true, list: async () => tabs.map((t) => ({ ...t })), open: async (cmd) => { opened.push(cmd); } };
  const c = new Collector({ getConfig: () => cfg, state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [term] }); c.terminals = [term]; c.processes = async () => new Map(jobs.map((j, i) => [tabs[i].tty, { pid: j.pid, kind: 'goose', tty: tabs[i].tty, started: 0 }]));
  await assert.rejects(c.startAll({ kinds: ['claude', 'codex'], cwd: dir, prompt: ' ', copy: true }), { code: 'text' }); await assert.rejects(c.startAll({ kinds: ['nothing'], cwd: dir, prompt: 'x' }), { code: 'kind' });
  const { folders } = await c.startAll({ kinds: ['claude', 'codex', 'claude'], cwd: dir, prompt: 'Add a timer\nIt must beep.', copy: true }); assert.deepEqual([folders.length, opened.length], [2, 2]);
  let r; try {
    for (const [i, cwd] of folders.entries()) { jobs.push(spawn('sleep', ['60'], { cwd, stdio: 'ignore' })); tabs.push({ id: String(i), tty: `/dev/ttys98${i}`, name: 'x', cols: 80, rows: 24, screen: 'x' }); } writeFileSync(path.join(folders[0], 'app/a.js'), 'one\ntwo\n'); git(folders[0], 'commit', '-qam', 'w'); writeFileSync(path.join(folders[0], 'b.js'), 'b\n');
    let s = await c.poll(); assert.deepEqual(s.agents.map((a) => [a.folder, a.home, a.cwd !== dir]), [['shop', dir, true], ['shop', dir, true]]); assert.equal(s.copies.length, 2); r = await c.compare(s.copies[0].task); assert.equal(r.title, 'Add a timer');
    assert.deepEqual(r.copies.map((x) => [x.label, x.files, x.plus, x.minus, x.commits, x.open, Boolean(x.key)]), [['claude-code', 2, 2, 0, 1, 1, true], ['codex', 0, 0, 0, 0, 0, true]]); assert.equal((await c.changes(r.copies[0].key)).files.length, 2);
    await assert.rejects(c.removeCopy(folders[0]), { code: 'open' }); cfg.hideFolders = [dir]; for (let i = 0; i < 2; i++) s = await c.poll(); assert.deepEqual([s.agents, s.copies], [[], []], 'a hidden folder hides its copies'); cfg.hideFolders = []; cfg.onlyFolders = [dir]; s = await c.poll(); assert.equal(s.agents.length, 2);
  } finally { for (const j of jobs) j.kill(); }
  jobs.length = 0; tabs.length = 0; await c.poll(); assert.deepEqual(await c.removeCopy(folders[0]), { ok: false, lose: 1 }); assert.equal((await c.removeCopy(folders[0], 1)).branch, r.copies[0].branch);
});
