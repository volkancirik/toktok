import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { Points } = await import('../src/points.js');
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=user@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function repo(files = { 'a.txt': 'one\n' }) {
  const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-git-'))), put = (f, text) => { mkdirSync(path.dirname(path.join(top, f)), { recursive: true }); writeFileSync(path.join(top, f), text); }, get = (f) => readFileSync(path.join(top, f), 'utf8'), has = (f) => existsSync(path.join(top, f));
  git(top, 'init', '-q', '-b', 'main'); for (const [f, t] of Object.entries(files)) put(f, t); git(top, 'add', '-A'); git(top, 'commit', '-qm', 'first'); return { top, put, get, has };
}
const store = (more) => new Points({ dir: mkdtempSync(path.join(os.tmpdir(), 'toktok-')), ...more });
const until = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail('it did not happen'); };
const go = async (p, top, id) => { const { mark, files } = await p.what(top, id); return { ...await p.back(top, id, mark), files }; };

test('it goes back: changed, new and deleted files. And this step can go back too', async () => {
  const { top, put, get, has } = repo({ 'a.txt': 'one\n', 'src/b.txt': 'b\n', 'c.txt': 'c\n' }), p = store(); put('new.txt', 'not in git yet\n');
  const first = await p.save(top, 'before', 'Make it blue'), head = git(top, 'rev-parse', 'HEAD'); put('a.txt', 'two\n'); rmSync(path.join(top, 'src'), { recursive: true }); put('later.txt', 'later\n'); rmSync(path.join(top, 'new.txt'));
  const [s] = await p.list(top); assert.deepEqual([s.id, s.why, s.text, s.files], [first.id, 'before', 'Make it blue', 4]);
  const r = await go(p, top, first.id); assert.deepEqual(r.files, [{ how: 'changed', file: 'a.txt' }, { how: 'gone', file: 'later.txt' }, { how: 'again', file: 'new.txt' }, { how: 'again', file: 'src/b.txt' }]); assert.equal(r.ok, true);
  assert.deepEqual([get('a.txt'), get('src/b.txt'), get('new.txt'), has('later.txt'), get('c.txt')], ['one\n', 'b\n', 'not in git yet\n', false, 'c\n']);
  await go(p, top, r.saved); assert.deepEqual([get('a.txt'), has('src/b.txt'), has('new.txt'), get('later.txt')], ['two\n', false, false, 'later\n']); assert.equal(git(top, 'rev-parse', 'HEAD'), head);
});
test('your repository stays as it is: commits, branches, what is ready to commit, and the stash', async () => {
  const { top, put } = repo(), p = store(); put('a.txt', 'ready\n'); git(top, 'add', 'a.txt'); put('a.txt', 'more\n'); const look = () => [git(top, 'for-each-ref'), git(top, 'diff', '--cached'), git(top, 'stash', 'list'), git(top, 'count-objects'), readFileSync(path.join(top, '.git', 'config'), 'utf8')], was = look();
  const s = await p.save(top, 'before', ''); put('a.txt', 'other\n'); await go(p, top, s.id); assert.deepEqual(look(), was); assert.equal(readFileSync(path.join(top, 'a.txt'), 'utf8'), 'more\n');
});
test('each file comes back with the same bytes, also with line ends, filters, links and strange names', async () => {
  const { top, put } = repo({ '.gitattributes': '*.txt text eol=crlf ident\n*.bin filter=evil\n', 'x.txt': 'x\n' }), p = store(), trap = path.join(top, '..', `${path.basename(top)}-ran`);
  git(top, 'config', 'filter.evil.clean', `touch ${trap}`); git(top, 'config', 'filter.evil.smudge', `touch ${trap}`); git(top, 'config', 'core.hooksPath', 'hooks'); put('hooks/post-checkout', `#!/bin/sh\ntouch ${trap}\n`); chmodSync(path.join(top, 'hooks/post-checkout'), 0o755);
  const all = { 'x.txt': 'a\r\nb\n$Id$\n', 'z.bin': Buffer.from([0, 255, 13, 10]), '-rf': 'dash', ':(top)a': 'magic', 'a b\nc.txt': 'line', '*': 'star', 'ü.txt': 'u' }; for (const [f, t] of Object.entries(all)) put(f, t); symlinkSync('/etc/hosts', path.join(top, 'link')); put('run.sh', '#!/bin/sh\n'); chmodSync(path.join(top, 'run.sh'), 0o755);
  const s = await p.save(top, 'before', ''); for (const f of [...Object.keys(all), 'link', 'run.sh']) rmSync(path.join(top, f)); put('star', 'stays'); const r = await go(p, top, s.id); assert.equal(r.ok, true);
  for (const [f, t] of Object.entries(all)) assert.deepEqual(readFileSync(path.join(top, f)), Buffer.from(t), f); assert.ok(lstatSync(path.join(top, 'link')).isSymbolicLink()); assert.ok(lstatSync(path.join(top, 'run.sh')).mode & 0o100); assert.equal(existsSync(trap), false, 'no program of the repository ran');
});
test('what git ignores stays, and a file that is in the way gets saved first', async () => {
  const { top, put, get, has } = repo({ '.gitignore': 'node_modules\n.env\n', 'a.txt': 'one\n' }), p = store(); put('.env', 'KEY=1\n'); put('node_modules/x.js', 'x'); put('notes.txt', 'old\n'); const s = await p.save(top, 'before', '');
  put('.env', 'KEY=2\n'); put('.gitignore', 'node_modules\n.env\nnotes.txt\n'); put('notes.txt', 'new, and git ignores it\n'); const r = await go(p, top, s.id); assert.equal(get('.env'), 'KEY=2\n'); assert.ok(has('node_modules/x.js')); assert.equal(get('notes.txt'), 'old\n');
  await go(p, top, r.saved); assert.equal(get('notes.txt'), 'new, and git ignores it\n');
});
test('TokTok saves before your message and after the answer, and does not go back while an agent works there', async (t) => {
  const { top, put, get } = repo(), { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js'); let on = true, line = ''; const T = Date.now(), tab = { id: 't', tty: '/dev/ttys999', name: 'x', cols: 80, rows: 24 }, draw = () => { tab.screen = `answer\n──────────────────────\n❯ ${line}\n──────────────────────\n  ? for shortcuts`; }; draw();
  const type = async (id, t) => { line = t === '\r' ? '' : line + t; draw(); }, terminal = { label: 'fake', available: async () => true, list: async () => [{ ...tab, terminal }], write: type, paste: type }, c = new Collector({ getConfig: () => clean({ points: on }), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [terminal] }), child = spawn('sleep', ['60'], { cwd: top, stdio: 'ignore' }), proc = { pid: child.pid, kind: 'claude', tty: tab.tty, started: T }; t.after(() => child.kill()); c.processes = async () => new Map([[proc.tty, proc]]);
  await c.poll(); const [a] = c.agents.values(), log = { id: 's1', steps: [{ kind: 'user', text: 'first', t: T }], busy: false, since: T }; a.log = { refresh: () => structuredClone(log) }; await c.poll(); const states = async () => (await c.earlier(a.key)).states.map((s) => [s.why, s.text, s.files]);
  assert.equal(a.git?.top, top); assert.deepEqual(await states(), []); await c.say(a.key, 'Make it blue'); assert.deepEqual(await states(), [['before', 'Make it blue', 0]]);
  Object.assign(log, { busy: true, steps: [...log.steps, { kind: 'user', text: 'Make it blue', t: T + 1 }] }); await c.poll(); put('a.txt', 'blue\n'); const { states: [s] } = await c.earlier(a.key), { mark } = await c.earlier(a.key, s.id); await assert.rejects(c.back(a.key, s.id, mark), { code: 'busy' }); assert.equal(get('a.txt'), 'blue\n');
  log.busy = false; await c.poll(); await until(async () => (await states()).length === 2); assert.deepEqual(await states(), [['after', 'Make it blue', 0], ['before', 'Make it blue', 1]]); assert.equal((await c.back(a.key, s.id, mark)).files, 1); assert.equal(get('a.txt'), 'one\n');
  // You type in the terminal: TokTok sees it when the agent starts to work.
  put('b.txt', 'b'); log.busy = true; a.saidAt = 0; log.steps.push({ kind: 'user', text: 'typed', t: T + 2 }); await c.poll(); await until(async () => (await states())[0][1] === 'typed'); on = false; await assert.rejects(c.earlier(a.key), { code: 'off' }); c.agents.get(a.key).git = null; await assert.rejects(c.earlier(a.key), { code: 'git' });
});
test('a yes counts only for what you saw', async () => {
  const { top, put, get } = repo(), p = store(), s = await p.save(top, 'before', ''); put('a.txt', 'two\n'); const { mark } = await p.what(top, s.id); put('b.txt', 'an agent wrote this now\n');
  const r = await p.back(top, s.id, mark); assert.equal(r.ok, false); assert.deepEqual(r.files.map((f) => f.file), ['a.txt', 'b.txt']); assert.equal(get('a.txt'), 'two\n'); assert.equal((await p.back(top, s.id, r.mark)).ok, true); await assert.rejects(p.back(top, '123', 'x'), { code: 'gone' });
});
// A git that sleeps before one of its commands, as in a very large folder or on a slow disk. slow(top, word) starts and stops this for one folder.
function slowGit(t) {
  const bin = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), was = process.env.PATH; writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do case "$a" in */*) ;; *) [ -e "$(pwd -P)-slow-$a" ] && exec sleep 20 ;; esac; done\nexec '${real}' "$@"\n`); chmodSync(path.join(bin, 'git'), 0o755);
  process.env.PATH = `${bin}:${was}`; t.after(() => { process.env.PATH = was; }); return (top, word, yes) => { if (yes) writeFileSync(`${top}-slow-${word}`, ''); else rmSync(`${top}-slow-${word}`, { force: true }); };
}
test('a git that needs too much time is no success, and no file gets lost', async (t) => {
  const slow = slowGit(t), pair = () => { const p = store(); return { p, short: store({ dir: p.dir, long: 700 }) }; };
  await Promise.all([...['update-index', 'write-tree', 'ls-files', 'diff-tree', 'cat-file'].map(async (word) => {
    const { top, put, get, has } = repo({ 'a.txt': 'v0\n', 'b.txt': 'b\n' }), { p, short } = pair(); if (word !== 'diff-tree' && word !== 'cat-file') { slow(top, word, true); await assert.rejects(short.save(top, 'before', ''), word); assert.ok(short.problem(top)); slow(top, word, false); }
    const s = await p.save(top, 'before', ''); assert.equal(p.problem(top), null); put('a.txt', 'my own work, 3 hours\n'); put('new.txt', 'new\n'); const { mark } = await p.what(top, s.id); slow(top, word, true); await assert.rejects(short.back(top, s.id, mark), word); assert.deepEqual([get('a.txt'), get('b.txt'), has('new.txt')], ['my own work, 3 hours\n', 'b\n', true], word);
    slow(top, word, false); assert.equal((await p.back(top, s.id, mark)).ok, true); assert.deepEqual([get('a.txt'), has('new.txt')], ['v0\n', false]);
  }), (async () => {
    const { top, put, get } = repo(), p = store({ long: 4000 }), s = await p.save(top, 'before', ''); put('a.txt', 'work\n'); const { mark } = await p.what(top, s.id); slow(top, 'restore', true); await assert.rejects(p.back(top, s.id, mark), /Only a part/); slow(top, 'restore', false); const [first] = await p.list(top); assert.equal(first.why, 'back'); await go(p, top, first.id); assert.equal(get('a.txt'), 'work\n');
  })()]);
});
test('what was there outside a state stays: ignored, too large, hidden, or in another git folder', async () => {
  let hide = ''; const { top, put, get, has } = repo({ '.gitignore': '.env\ndata/\n*.log\n', 'a.txt': 'one\n', 'big.json': 'small\n' }), p = store({ shown: (f) => !hide || !f.startsWith(path.join(top, hide)) });
  put('.env', 'KEY=1\n'); put('data/db.txt', 'all my data\n'); put('logs/x.log', 'log\n'); put('big.json', 'x'.repeat(1.1e7)); put('private/x.txt', 'secret\n'); hide = 'private'; mkdirSync(path.join(top, 'lib')); git(path.join(top, 'lib'), 'init', '-q'); put('lib/s.txt', 'other git\n');
  const s = await p.save(top, 'before', ''); put('a.txt', 'two\n'); put('.gitignore', ''); put('big.json', 'now small\n'); hide = ''; rmSync(path.join(top, 'lib/.git'), { recursive: true }); put('later.txt', 'the agent made this\n');
  const r = await go(p, top, s.id); assert.deepEqual(r.files.map((f) => `${f.file} ${f.how}`), ['.gitignore changed', 'a.txt changed', 'later.txt gone']); assert.deepEqual([get('.env'), get('data/db.txt'), get('logs/x.log'), get('big.json'), get('private/x.txt'), get('lib/s.txt'), has('later.txt'), get('a.txt')], ['KEY=1\n', 'all my data\n', 'log\n', 'now small\n', 'secret\n', 'other git\n', false, 'one\n']);
  put('.gitignore', ''); assert.deepEqual((await p.what(top, s.id)).stay, ['.env', 'big.json', 'data/db.txt', 'lib/s.txt', 'logs/x.log', 'private/x.txt']);
  // The same state again, but a new ignored file is there now.
  put('.gitignore', '.env\n'); rmSync(path.join(top, '.env')); const q = await p.save(top, 'before', ''); put('.env', 'KEY=2\n'); assert.equal((await p.save(top, 'before', '')).id, q.id); put('.gitignore', '#\n'); await go(p, top, q.id); assert.equal(get('.env'), 'KEY=2\n');
});
test('a state from before you went back stays for a week, whatever comes later', async () => {
  const { top, put, get } = repo(), p = store({ keep: 5 }), s = await p.save(top, 'before', ''); put('mine.txt', 'my work\n'); const { saved } = await go(p, top, s.id); for (let i = 0; i < 9; i++) { put('a.txt', `${i}\n`); await p.save(top, 'after', ''); }
  const all = await p.list(top); assert.equal(all.filter((x) => x.why !== 'back').length, 5); assert.ok(all.some((x) => x.id === saved)); await go(p, top, saved); assert.equal(get('mine.txt'), 'my work\n');
  const late = repo(), w = await p.save(late.top, 'back', '', { now: Date.now() - 8 * 864e5 }); late.put('a.txt', 'x\n'); await p.save(late.top, 'before', ''); assert.ok(!(await p.list(late.top)).some((x) => x.id === w.id), 'after a week it goes');
});
test('after git cleaned up your repository, TokTok still saves', async () => {
  const { top, put, get } = repo(), p = store(); put('notes.txt', 'only here\n'); git(top, 'add', 'notes.txt'); await p.save(top, 'before', ''); git(top, 'reset', '-q'); git(top, 'prune', '--expire=now'); put('a.txt', 'two\n');
  const s = await p.save(top, 'after', ''); assert.equal(p.problem(top), null); assert.ok((await p.list(top)).length >= 1); rmSync(path.join(top, 'notes.txt')); await go(p, top, s.id); assert.equal(get('notes.txt'), 'only here\n');
});
test('rights come back, an ignored file says that its text changes, and a folder without rights says what happened', { skip: process.getuid?.() === 0 }, async () => {
  const { top, put, get, has } = repo({ 'key.txt': 'k1\n', 'a.txt': 'one\n' }), p = store(), mode = (f) => lstatSync(path.join(top, f)).mode & 0o777; chmodSync(path.join(top, 'key.txt'), 0o600); const s = await p.save(top, 'before', ''); put('key.txt', 'k2\n'); put('.gitignore', 'key.txt\n'); git(top, 'rm', '-q', '--cached', 'key.txt');
  assert.deepEqual((await p.what(top, s.id)).files, [{ how: 'gone', file: '.gitignore' }, { how: 'changed', file: 'key.txt' }]); rmSync(path.join(top, 'key.txt')); await go(p, top, s.id); assert.deepEqual([get('key.txt'), mode('key.txt')], ['k1\n', 0o600]);
  put('dir/new.txt', 'x'); put('a.txt', 'two\n'); chmodSync(path.join(top, 'dir'), 0o555); await assert.rejects(go(p, top, s.id), /Only a part/); chmodSync(path.join(top, 'dir'), 0o755); assert.equal((await go(p, top, s.id)).ok, true); assert.equal(has('dir'), false);
});
test('a state that comes too late does not count, and the list says why there is none', async () => {
  const { top } = repo(), p = store(); await assert.rejects(p.save(top, 'before', '', { until: Date.now() - 1 }), { code: 'late' }); assert.match(p.problem(top), /too long/); assert.deepEqual(await p.list(top), []);
});
test('a cleanup of your repository cannot touch a state, and each "Go back" makes its own state', async () => {
  const { top, put, get, has } = repo(), p = store({ keep: 3 }); put('notes/plan.txt', 'my only copy\n'); git(top, 'add', '-A'); git(top, 'stash', '-q', '-u'); git(top, 'stash', 'pop', '-q'); git(top, 'reset', '-q');
  const s = await p.save(top, 'after', 'old', { now: Date.now() - 6 * 864e5 }); git(top, 'stash', 'clear'); git(top, 'gc', '-q', '--prune=now'); rmSync(path.join(top, 'notes'), { recursive: true });
  // The agent answered, so the files are the same as in the last state. "Go back" still makes a new state, and it stays for a week.
  const t = await p.save(top, 'after', 'it deleted the notes'); assert.equal(p.problem(top), null); const r = await go(p, top, s.id); assert.equal(get('notes/plan.txt'), 'my only copy\n'); assert.notEqual(r.saved, t.id);
  for (let i = 0; i < 5; i++) { put('a.txt', `${i}\n`); await p.save(top, 'after', ''); } const all = await p.list(top); assert.equal(all.find((x) => x.id === r.saved)?.why, 'back');
  await go(p, top, r.saved); assert.equal(has('notes/plan.txt'), false, 'the step back can go back too');
});
test('a file that changes while TokTok goes back stays as it is', async (t) => {
  const bin = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), was = process.env.PATH, on = path.join(bin, 'on');
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do [ "$a" = commit-tree ] && [ -e '${on}' ] && sleep 1; done\nexec '${real}' "$@"\n`); chmodSync(path.join(bin, 'git'), 0o755); process.env.PATH = `${bin}:${was}`; t.after(() => { process.env.PATH = was; });
  const { top, put, get } = repo(), p = store(), s = await p.save(top, 'before', ''); put('a.txt', 'two\n'); const { mark } = await p.what(top, s.id); writeFileSync(on, '');
  const going = p.back(top, s.id, mark); await new Promise((r) => setTimeout(r, 500)); put('a.txt', 'typed in this moment\n'); await assert.rejects(going, /changed in this moment/); assert.equal(get('a.txt'), 'typed in this moment\n');
});
test('a state without its note deletes no file, and a file that TokTok cannot read stays out', { skip: process.getuid?.() === 0 }, async () => {
  const { top, put, get, has } = repo({ 'a.txt': 'one\n', 'key.pem': 'secret\n' }), p = store(), s = await p.save(top, 'before', ''), dir = readdirSync(p.dir).map((d) => path.join(p.dir, d))[0];
  execFileSync('git', [`--git-dir=${dir}`, 'update-ref', '-d', `refs/left/${s.id}`]); put('new.txt', 'made later\n'); put('a.txt', 'two\n'); const w = await p.what(top, s.id);
  assert.deepEqual([w.files, w.stay], [[{ how: 'changed', file: 'a.txt' }], ['new.txt']]); await go(p, top, s.id); assert.deepEqual([get('a.txt'), has('new.txt')], ['one\n', true]);
  chmodSync(path.join(top, 'key.pem'), 0o000); put('a.txt', 'three\n'); const q = await p.save(top, 'before', ''); assert.equal(p.problem(top), null); chmodSync(path.join(top, 'key.pem'), 0o600); put('key.pem', 'changed\n'); await go(p, top, q.id); assert.deepEqual([get('a.txt'), get('key.pem')], ['three\n', 'changed\n']);
});
test('a new store starts from the last commit, without the files of a folder that you hide', async () => {
  const { top } = repo({ 'a.txt': 'one\n', 'private/key.txt': 'my secret\n' }), p = store({ shown: (f) => !f.startsWith(path.join(top, 'private')) }), s = await p.save(top, 'before', ''), dir = readdirSync(p.dir).map((d) => path.join(p.dir, d))[0];
  const all = execFileSync('git', [`--git-dir=${dir}`, 'cat-file', '--batch-all-objects', '--batch-check'], { encoding: 'utf8' }), id = (f) => execFileSync('git', ['rev-parse', `HEAD:${f}`], { cwd: top, encoding: 'utf8' }).trim();
  assert.ok(all.includes(id('a.txt'))); assert.ok(!all.includes(id('private/key.txt'))); assert.ok(readdirSync(path.join(dir, 'objects', 'pack')).some((f) => f.endsWith('.pack'))); assert.ok(s.id);
});
test('a store of an older TokTok that read the objects of your repository moves to its own copy, also if one object is gone', async () => {
  const { top, put, get } = repo(), dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), first = new Points({ dir }); await first.save(top, 'before', 'x');
  // The older form: the states name trees that only your repository has.
  const s = path.join(dir, readdirSync(dir)[0]), state = (id, why) => git(s, '--git-dir=.', 'update-ref', `refs/points/${id}`, git(s, '--git-dir=.', 'commit-tree', git(top, 'write-tree').trim(), '-m', JSON.stringify({ why, text: id })).trim());
  writeFileSync(path.join(s, 'objects', 'info', 'alternates'), `${path.join(top, '.git', 'objects')}\n`); const t = Date.now();
  put('y.txt', 'ready to commit\n'); git(top, 'add', 'y.txt'); state(t - 2000, 'before'); git(top, 'rm', '-q', '--cached', 'y.txt'); rmSync(path.join(top, 'y.txt')); git(top, 'prune', '--expire=now');
  put('a.txt', 'two\n'); git(top, 'commit', '-qam', 'two'); state(t - 1000, 'after'); put('a.txt', 'three\n');
  const p = new Points({ dir }); await go(p, top, String(t - 1000)); assert.equal(get('a.txt'), 'two\n'); assert.equal(existsSync(path.join(s, 'objects', 'info', 'alternates')), false);
  git(top, 'gc', '-q', '--prune=now'); assert.equal(git(s, '--git-dir=.', 'cat-file', '-t', `refs/points/${t - 1000}^{tree}`).trim(), 'tree');
});
test('a file that a program deletes during the save leaves it out, and a file that TokTok cannot read stays when you go back', { skip: process.getuid?.() === 0 }, async (t) => {
  const { top, put, get } = repo(), p = store(); put('build.tmp', 'temp\n'); const bin = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), was = process.env.PATH;
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\ncase " $* " in *" update-index -z --add "*) rm -f '${path.join(top, 'build.tmp')}';; esac\nexec '${real}' "$@"\n`); chmodSync(path.join(bin, 'git'), 0o755); process.env.PATH = `${bin}:${was}`;
  try { assert.ok((await p.save(top, 'before', 'x')).id); assert.equal(p.problem(top), null); } finally { process.env.PATH = was; }
  put('key.pem', 'old key\n'); const s = await p.save(top, 'before', 'y'); put('key.pem', 'new key\n'); chmodSync(path.join(top, 'key.pem'), 0); put('a.txt', 'two\n'); t.after(() => chmodSync(path.join(top, 'key.pem'), 0o600));
  const r = await go(p, top, s.id); assert.equal(r.ok, true); assert.equal(get('a.txt'), 'one\n'); chmodSync(path.join(top, 'key.pem'), 0o600); assert.equal(get('key.pem'), 'new key\n');
});
test('the first copy holds no file that is too large for a state', async () => {
  const { top, put } = repo(); put('big.bin', Buffer.alloc(11e6, 7).toString('base64').slice(0, 11e6)); git(top, 'add', '-A'); git(top, 'commit', '-qm', 'big'); const p = store(), s = await p.save(top, 'before', ''); assert.ok(s.id);
  const dir = path.join(p.dir, readdirSync(p.dir)[0]), kb = git(dir, '--git-dir=.', 'count-objects', '-v').match(/^size(?:-pack)?: (\d+)/gm).reduce((n, l) => n + +l.split(': ')[1], 0); assert.ok(kb < 1000, `${kb} KB`);
});
test('a name that git refuses, such as "git~1", is in no state and stays as it is', async () => {
  const { top, put, get } = repo(), p = store(); put('git~1', 'mine\n'); const s = await p.save(top, 'before', ''); assert.ok(s.id); assert.equal(p.problem(top), null);
  put('a.txt', 'two\n'); put('git~1', 'changed\n'); const r = await go(p, top, s.id); assert.equal(r.ok, true); assert.equal(get('a.txt'), 'one\n'); assert.equal(get('git~1'), 'changed\n');
});
