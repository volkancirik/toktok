import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { Copies, left, slug } = await import('../src/copies.js'), { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js');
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
  const gone1 = { ok: true, branch: null, left: null }; assert.deepEqual(await c.remove(clean1), gone1); assert.equal(existsSync(clean1), false);
  writeFileSync(path.join(dirty, 'app/a.js'), 'two\n'); writeFileSync(path.join(dirty, 'n.txt'), 'n\n'); const one = await c.remove(dirty); assert.deepEqual([one.ok, one.open, one.extra, one.files.map((f) => f.name)], [false, 2, 0, ['app/a.js', 'n.txt']]); renameSync(path.join(dirty, 'n.txt'), path.join(dirty, 'm.txt')); const two = await c.remove(dirty, one.mark); assert.deepEqual([two.ok, two.open], [false, 2], 'another file since you looked, but the same number'); assert.ok(existsSync(dirty)); assert.deepEqual(await c.remove(dirty, two.mark), gone1); assert.equal(existsSync(dirty), false);
  writeFileSync(path.join(work, 'app/a.js'), 'done\n'); git(work, 'commit', '-qam', 'work'); assert.deepEqual(await c.remove(work), { ok: true, branch: 'toktok/task-grok', left: null }); assert.deepEqual(branches(dir), ['main', 'toktok/task-grok']); assert.equal(git(dir, 'show', 'toktok/task-grok:app/a.js'), 'done'); assert.deepEqual(state.copies, {});
  await assert.rejects(c.remove(dir), { code: 'copy' }); await assert.rejects(c.remove('/etc'), { code: 'copy' }); await assert.rejects(c.remove('constructor'), { code: 'copy' }); assert.ok(existsSync(dir));
  const [gone] = await c.make(dir, ['claude'], 'Task', 't'); rmSync(gone, { recursive: true }); assert.deepEqual(await c.remove(gone), gone1); assert.deepEqual(branches(dir), ['main', 'toktok/task-grok']); assert.deepEqual(state.copies, {});
});
test('work that git does not show at first also stays, or you hear about it', async () => {
  const { dir } = repo(), c = new Copies({ state: {}, save() {} }), copy = async (kind) => (await c.make(dir, [kind], 'Task', 't'))[0], put = (d, f, t = 'x\n') => { mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); writeFileSync(path.join(d, f), t); };
  const loose = await copy('claude'); git(loose, 'checkout', '-q', '--detach'); put(loose, 'app/a.js', 'work\n'); git(loose, 'commit', '-qam', 'work'); const id = git(loose, 'rev-parse', 'HEAD'); assert.deepEqual(await c.tip(loose), { branch: id.slice(0, 12), loose: true });
  assert.deepEqual(await c.remove(loose), { ok: true, branch: 'toktok/task-claude-rest', left: null }); assert.equal(git(dir, 'rev-parse', 'toktok/task-claude-rest'), id, 'commits without a branch get one');
  const own = await copy('codex'); git(own, 'checkout', '-q', '-b', 'feat/timer'); put(own, 'app/a.js', 'work\n'); git(own, 'commit', '-qam', 'work'); assert.deepEqual(await c.tip(own), { branch: 'feat/timer' }); assert.equal((await c.remove(own)).branch, 'feat/timer'); assert.ok(branches(dir).includes('feat/timer'));
  const env2 = await copy('grok'); put(env2, '.env', 'KEY=1\n'); const r = await c.remove(env2); assert.deepEqual([r.ok, r.open, r.extra, r.files.map((f) => f.name)], [false, 0, 1, ['.env']]); assert.ok(existsSync(env2)); assert.equal((await c.remove(env2, r.mark)).ok, true);
  const nest = await copy('cursor'); git(nest, 'worktree', 'add', '-q', '--detach', 'sub'); await assert.rejects(c.remove(nest), /inside this copy: sub/); assert.ok(existsSync(path.join(nest, 'sub/app/a.js'))); rmSync(path.join(nest, 'sub'), { recursive: true }); assert.equal((await c.remove(nest)).ok, true, 'the inner one is gone');
  const lost = await copy('goose'); rmSync(path.join(lost, '.git')); assert.deepEqual(await c.remove(lost), { ok: true, branch: null, left: lost }, 'not a copy any more, but its files stay'); assert.ok(existsSync(path.join(lost, 'app/a.js')));
  const again = await copy('amp'); rmSync(path.join(again, '.git')); git(again, 'init', '-q'); await assert.rejects(c.remove(again), /not a copy any more/); assert.ok(existsSync(path.join(again, 'app/a.js')));
});
test('work that git keeps apart: a second repository, saved changes, files that it does not look at, and commits that only a copy has', async () => {
  const { dir } = repo(), c = new Copies({ state: {}, save() {} }), copy = async (kind, from = dir) => (await c.make(from, [kind], 'Apart', 't'))[0], put = (d, f, t = 'x\n') => { mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); writeFileSync(path.join(d, f), t); };
  const twin = await copy('claude'); git(path.join(twin, 'app'), 'init', '-q'); await assert.rejects(c.remove(twin), /inside this copy: app/); rmSync(path.join(twin, 'app/.git'), { recursive: true }); assert.equal((await c.remove(twin)).ok, true);
  const auto = await copy('codex'); put(auto, 'b.js'); git(auto, 'add', '-A'); git(auto, 'commit', '-qm', 'b'); put(auto, 'app/a.js', 'open\n'); assert.throws(() => git(auto, 'rebase', '-q', '--autostash', '--exec', 'false', 'HEAD~1')); assert.equal(git(auto, 'status', '--porcelain'), ''); await assert.rejects(c.remove(auto), /autostash/); git(auto, 'rebase', '--abort'); const l = await c.remove(auto); assert.deepEqual([l.ok, l.files.map((f) => f.name)], [false, ['app/a.js']]);
  for (const flag of ['--skip-worktree', '--assume-unchanged']) { const d = await copy('grok'); git(d, 'update-index', flag, 'app/a.js'); put(d, 'app/a.js', 'mine\n'); assert.equal((await left(d, false)).open, 0); const r = await c.remove(d); assert.deepEqual([r.ok, r.open, r.files[0].name], [false, 1, 'app/a.js']); assert.equal((await c.remove(d, r.mark)).ok, true); }
  const hand = await copy('cursor'); git(hand, 'checkout', '-q', '--detach'); put(hand, 'app/a.js', 'work\n'); git(hand, 'commit', '-qam', 'work'); const id = git(hand, 'rev-parse', 'HEAD'); rmSync(hand, { recursive: true }); assert.equal((await c.remove(hand)).branch, 'toktok/apart-cursor-rest'); assert.equal(git(dir, 'rev-parse', 'toktok/apart-cursor-rest'), id, 'you deleted the folder, but its commit stays');
  const one = await copy('goose'); git(one, 'checkout', '-q', '--detach'); put(one, 'app/a.js', 'more\n'); git(one, 'commit', '-qam', 'more'); const two = await copy('amp', one); assert.deepEqual([(await c.remove(one)).branch, (await c.remove(two)).branch], [null, 'toktok/apart-amp'], 'the last branch with this commit stays');
  git(dir, 'branch', 'toktok/Apart-pi'); const pi = await copy('pi'); assert.equal(path.basename(pi), 'apart-pi-2'); assert.ok(branches(dir).includes('toktok/Apart-pi'), 'a branch of yours with the same name in other letters');
  const moved = await copy('kimi'); git(moved, 'mv', 'app/a.js', 'app/my b.js'); assert.deepEqual((await left(moved)).files, [{ how: 'R ', name: 'app/my b.js', was: 'app/a.js' }]);
});
test('a copy with filters, as with Git LFS, is not changed at its start', async () => {
  const { dir, put } = repo(); git(dir, 'config', 'filter.up.clean', 'tr a-z A-Z'); git(dir, 'config', 'filter.up.smudge', 'tr A-Z a-z'); put('.gitattributes', '*.up filter=up\n'); for (let i = 0; i < 5; i++) put(`${i}.up`, 'word\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'up');
  const c = new Copies({ state: {}, save() {} }), [d] = await c.make(dir, ['claude'], 'Up', 't'); assert.equal(readFileSync(path.join(d, '1.up'), 'utf8'), 'word\n'); assert.deepEqual((await left(d)).files, []); assert.equal((await c.remove(d)).ok, true);
});
test('a submodule with files stops the removal, and a repository that is gone does too', async () => {
  const lib = repo().dir, { dir } = repo(), c = new Copies({ state: {}, save() {} }); git(dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'lib'); git(dir, 'commit', '-qm', 'lib');
  const [empty, full] = await c.make(dir, ['claude', 'codex'], 'Task', 't'); assert.equal((await c.remove(empty)).ok, true); git(full, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init'); await assert.rejects(c.remove(full), /inside this copy: lib/); assert.ok(existsSync(path.join(full, 'lib/app/a.js'))); git(full, 'submodule', 'deinit', '-q', '-f', 'lib'); await assert.rejects(c.remove(full), /commits of a submodule/);
  rmSync(dir, { recursive: true }); await assert.rejects(c.remove(full), /repository of this copy is gone/); rmSync(full, { recursive: true }); assert.equal((await c.remove(full)).ok, true); assert.deepEqual(c.all, {});
});
test('the first folder can be a worktree that goes away, and a link shows its real folder', async () => {
  const { dir } = repo(), c = new Copies({ state: {}, save() {} }), side = `${dir}-side`, link = `${dir}-link`; git(dir, 'worktree', 'add', '-q', '-b', 'side', side); symlinkSync(dir, link);
  const [a] = await c.make(side, ['claude'], 'Task', 't'); git(dir, 'worktree', 'remove', side); assert.equal((await c.remove(a)).ok, true); assert.deepEqual(branches(dir), ['main', 'side']);
  const [b] = await c.make(path.join(link, 'app'), ['claude'], 'Task', 't'); assert.deepEqual([c.at(b).from, path.basename(b)], [dir, 'app']);
});
test('two starts at the same moment, and a copy that fails half way', async () => {
  const { dir } = repo(), c = new Copies({ state: {}, save() {} }), both = await Promise.all([c.make(dir, ['claude'], 'Twice', 'a'), c.make(dir, ['claude'], 'Twice', 'b')]); assert.deepEqual(both.map(([d]) => path.basename(d)), ['twice-claude', 'twice-claude-2']);
  // A program that git runs for each file of a copy, as Git LFS does. It fails, so the copy is there only in part.
  git(dir, 'config', 'filter.bad.clean', 'cat'); git(dir, 'config', 'filter.bad.smudge', 'false'); git(dir, 'config', 'filter.bad.required', 'true'); writeFileSync(path.join(dir, '.gitattributes'), '*.js filter=bad\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'filter'); const was = branches(dir);
  await assert.rejects(c.make(dir, ['codex', 'grok'], 'Twice', 't'), /could not make the copy/); assert.deepEqual([branches(dir), Object.keys(c.all).length, existsSync(path.join(path.dirname(both[0][0]), 'twice-codex'))], [was, 2, false]);
});
test('no git, no commit, or a git that fails: no half copies', async () => {
  const c = new Copies({ state: {}, save() {} }), none = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))); assert.deepEqual(await c.about(none), { git: false }); await assert.rejects(c.make(none, ['claude'], 'x', 't'), /no git/); git(none, 'init', '-q'); await assert.rejects(c.make(none, ['claude'], 'x', 't'), /no commit/);
  const { dir } = repo(); git(dir, 'branch', 'toktok'); await assert.rejects(c.make(dir, ['claude', 'codex'], 'x', 't'), /could not make the copy/); assert.deepEqual([branches(dir), c.all], [['main', 'toktok'], {}]);
});

// Two agents (here: two sleeping programs) in two copies, and a fake terminal that starts nothing.
test('start, hide, compare and remove, through the collector', async () => {
  const { dir } = repo(), jobs = [], tabs = [], opened = [], cfg = clean(); let fails = 2; const term = { label: 'fake', name: 'fake', available: async () => true, list: async () => tabs.map((t) => ({ ...t })), open: async (cmd) => { if (opened.length === fails) throw new Error('no new tab'); opened.push(cmd); } };
  const c = new Collector({ getConfig: () => cfg, state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [term] }); c.terminals = [term]; c.processes = async () => new Map(jobs.map((j, i) => [tabs[i].tty, { pid: j.pid, kind: 'goose', tty: tabs[i].tty, started: 0 }]));
  await assert.rejects(c.startAll({ kinds: ['claude', 'codex'], cwd: dir, prompt: ' ', copy: true }), { code: 'text' }); await assert.rejects(c.startAll({ kinds: ['nothing', 'constructor'], cwd: dir, prompt: 'x' }), { code: 'kind' });
  const { folders, failed } = await c.startAll({ kinds: ['claude', 'codex', 'claude', 'grok'], cwd: dir, prompt: 'Add a timer\nIt must beep.', copy: true }); assert.deepEqual([folders.length, opened.length, failed.length, Object.keys(c.copies.all).length], [2, 2, 1, 2], 'no copy stays for an agent that did not start'); await assert.rejects(c.startAll({ kinds: ['grok'], cwd: dir, prompt: 'x', copy: true }), /no new tab/); fails = 9;
  cfg.hideFolders = [dir]; symlinkSync(dir, `${dir}-link`); await assert.rejects(c.about(`${dir}-link`), { code: 'hidden' }); await assert.rejects(c.startAll({ kinds: ['codex'], cwd: `${dir}-link`, prompt: 'x', copy: true }), { code: 'hidden' }); await assert.rejects(c.removeCopy(folders[0]), { code: 'copy' }); cfg.hideFolders = []; assert.equal((await c.about(dir)).branch, 'main');
  let r; try {
    for (const [i, cwd] of folders.entries()) { jobs.push(spawn('sleep', ['60'], { cwd, stdio: 'ignore' })); tabs.push({ id: String(i), tty: `/dev/ttys98${i}`, name: 'x', cols: 80, rows: 24, screen: 'x' }); } writeFileSync(path.join(folders[0], 'app/a.js'), 'one\ntwo\n'); git(folders[0], 'commit', '-qam', 'w'); writeFileSync(path.join(folders[0], 'b.js'), 'b\n');
    let s = await c.poll(); assert.deepEqual(s.agents.map((a) => [a.folder, a.home, a.cwd !== dir]), [['shop', dir, true], ['shop', dir, true]]); assert.equal(s.copies.length, 2); r = await c.compare(s.copies[0].task); assert.equal(r.title, 'Add a timer');
    assert.deepEqual(r.copies.map((x) => [x.label, x.files, x.plus, x.minus, x.commits, x.open, Boolean(x.key)]), [['claude-code', 2, 2, 0, 1, 1, true], ['codex', 0, 0, 0, 0, 0, true]]); assert.equal((await c.changes(r.copies[0].key)).files.length, 2);
    await assert.rejects(c.removeCopy(folders[0]), { code: 'open' }); cfg.hideFolders = [dir]; for (let i = 0; i < 2; i++) s = await c.poll(); assert.deepEqual([s.agents, s.copies], [[], []], 'a hidden folder hides its copies'); cfg.hideFolders = []; cfg.onlyFolders = [dir]; s = await c.poll(); assert.equal(s.agents.length, 2);
    git(folders[0], 'checkout', '-q', '-b', 'mine'); assert.equal((await c.compare(s.copies[0].task)).copies[0].branch, 'mine', 'the branch that the agent uses now');
    tabs.forEach((t) => (t.screen = 'x')); const list = term.list; term.list = async () => []; await c.poll(); assert.equal(c.agents.size, 0); await assert.rejects(c.removeCopy(folders[0]), { code: 'open' }, 'an agent runs there, but it has no card'); term.list = list;
  } finally { for (const j of jobs) j.kill(); }
  jobs.length = 0; tabs.length = 0; await c.poll(); const ask = await c.removeCopy(folders[0]); assert.deepEqual([ask.ok, ask.open, ask.names], [false, 1, ['b.js']]); assert.equal((await c.removeCopy(folders[0], ask.mark)).branch, `${r.copies[0].branch} and mine`);
  cfg.hideFolders = [path.join(dir, 'secret')]; mkdirSync(path.join(folders[1], 'secret')); writeFileSync(path.join(folders[1], 'secret/my key.txt'), 'x'); writeFileSync(path.join(folders[1], 'open.txt'), 'x'); const part = await c.removeCopy(folders[1]); assert.deepEqual([part.open, part.names, part.files], [2, ['open.txt'], undefined], 'no name of a hidden file'); cfg.hideFolders = [];
  cfg.onlyFolders = [path.join(dir, 'app')]; opened.length = 0; const low = await c.startAll({ kinds: ['claude'], cwd: path.join(dir, 'app'), prompt: 'Only here', copy: true }); assert.equal(c.publish().copies.length, 1, 'you show only a folder below the top'); assert.equal((await c.compare(c.snapshot.copies[0].task)).copies.length, 1); assert.equal((await c.removeCopy(path.dirname(low.folders[0]))).ok, true); cfg.onlyFolders = [];
  rmSync(folders[1], { recursive: true }); assert.deepEqual((await c.compare(c.copies.all[folders[1]].task)).copies.map((x) => [x.there, x.error]), [[false, null]]);
});
test('old chats of a copy that is gone follow the rules of its folder', async () => {
  const { dir } = repo(), state = {}, cfg = {}, c = new Copies({ state, save() {} }), [d] = await c.make(path.join(dir, 'app'), ['claude'], 'Task', 't'), top = c.at(d).path; assert.equal(c.known(d), true); assert.equal((await c.remove(top)).ok, true); assert.equal(c.at(d), null);
  assert.equal(c.origin(path.join(d, 'x')), path.join(dir, 'app/x')); assert.equal(c.known(d), true); assert.equal(c.known(path.join(c.dir, 'shop/unknown')), false); assert.equal(c.known('/work/shop'), true);
  const all = new Collector({ getConfig: () => clean(cfg), state: { pins: [], hearts: {}, seen: {}, snoozed: {}, ...state }, save() {} }); assert.equal(all.may(d), true); cfg.hideFolders = [dir]; assert.equal(all.may(d), false, 'hidden with its folder');
});
test('the path of a removed copy stays taken, so its old chats keep the rules of their folder', async () => {
  const one = repo(), state = {}, c = new Copies({ state, save() {} }), [d] = await c.make(one.dir, ['claude'], 'Fix the bug', 't'); assert.equal((await c.remove(c.at(d).path)).ok, true);
  const two = path.join(realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-git-'))), 'shop'); mkdirSync(two); git(two, 'init', '-q', '-b', 'main'); writeFileSync(path.join(two, 'a'), '1'); git(two, 'add', '-A'); git(two, 'commit', '-qm', 'x');
  const [e] = await c.make(two, ['claude'], 'Fix the bug', 't2'); assert.notEqual(e, d); assert.equal(c.origin(d), one.dir); assert.equal(c.origin(e), two);
});
