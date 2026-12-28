import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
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
const go = async (p, top, id) => { const { mark, files } = await p.what(top, id); return { ...await p.back(top, id, mark), files }; };

test('hidden folders are in no state, and going back does not touch them', async () => {
  const { top, put, get } = repo({ 'a.txt': '1', 'private/x.txt': 'secret 1' }), shown = (f) => !f.startsWith(path.join(top, 'private')), p = store({ shown }), s = await p.save(top, 'before', ''); put('a.txt', '2'); put('private/x.txt', 'secret 2'); put('private/new.txt', 'n');
  const r = await go(p, top, s.id); assert.deepEqual(r.files, [{ how: 'changed', file: 'a.txt' }]); assert.equal(get('private/x.txt'), 'secret 2'); assert.equal(get('private/new.txt'), 'n');
  // You hide the folder later: an old state has its files, but they stay as they are.
  const open = store(), old = await open.save(top, 'before', ''); put('a.txt', '3'); put('private/x.txt', 'secret 3'); open.shown = shown; const q = await go(open, top, old.id); assert.deepEqual(q.files, [{ how: 'changed', file: 'a.txt' }]); assert.equal(get('private/x.txt'), 'secret 3');
});
test('a folder that became a link: nothing outside of the repository changes', async () => {
  const { top, put } = repo({ 'src/a.js': 'in\n', 'b.txt': 'b' }), p = store(), s = await p.save(top, 'before', ''), out = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))); writeFileSync(path.join(out, 'a.js'), 'outside\n'); rmSync(path.join(top, 'src'), { recursive: true }); symlinkSync(out, path.join(top, 'src')); put('b.txt', 'c');
  const now = await p.save(top, 'after', ''); await go(p, top, s.id); assert.equal(readFileSync(path.join(out, 'a.js'), 'utf8'), 'outside\n'); assert.equal(readFileSync(path.join(top, 'src/a.js'), 'utf8'), 'in\n'); assert.ok(lstatSync(path.join(top, 'src')).isDirectory());
  await go(p, top, now.id); assert.ok(lstatSync(path.join(top, 'src')).isSymbolicLink()); assert.equal(readFileSync(path.join(out, 'a.js'), 'utf8'), 'outside\n');
});
test('a file or a folder that is in the way and in no state: TokTok changes nothing', async () => {
  const { top, put, get, has } = repo({ '.gitignore': '*.log\n', 'data': 'a file\n', 'dir/x.txt': 'x\n', 'a.txt': 'one\n' }), p = store(), s = await p.save(top, 'before', ''); put('a.txt', 'two\n'); rmSync(path.join(top, 'data')); put('data/keep.log', 'git ignores it'); put('data/y.txt', 'y');
  await assert.rejects(go(p, top, s.id), /"data\/keep.log" is in the way/); assert.deepEqual([get('a.txt'), get('data/keep.log'), get('data/y.txt')], ['two\n', 'git ignores it', 'y']); rmSync(path.join(top, 'data/keep.log')); await go(p, top, s.id); assert.equal(get('data'), 'a file\n');
  rmSync(path.join(top, 'dir'), { recursive: true }); put('.gitignore', '*.log\ndir\n'); put('dir', 'an ignored file'); await assert.rejects(go(p, top, s.id), /"dir" is in the way/); assert.equal(get('dir'), 'an ignored file'); assert.ok(has('a.txt'));
});
test('only the letters of a name changed, and the folder of an agent stays', async () => {
  const { top, put, get, has } = repo({ 'Read.txt': 'same\n' }), p = store(), s = await p.save(top, 'before', ''); git(top, 'mv', 'Read.txt', 'read.txt'); put('game/src/new.js', 'x'); put('other/new.js', 'x'); const { mark } = await p.what(top, s.id); await p.back(top, s.id, mark, { stay: [path.join(top, 'game')] });
  assert.deepEqual(readdirSync(top).filter((f) => f !== '.git').sort(), ['Read.txt', 'game']); assert.equal(get('Read.txt'), 'same\n'); assert.equal(has('game/src'), false);
});
test('the same files make no second state, old ones go away, and a copy of the folder has its own', async () => {
  const { top, put } = repo(), p = store({ keep: 5 }), T = Date.now(), DAY = 864e5; const a = await p.save(top, 'before', 'x', { now: T }); assert.equal((await p.save(top, 'after', 'y', { now: T + 1 })).id, a.id); for (let i = 0; i < 8; i++) { put('a.txt', `${i}\n`); await p.save(top, 'after', '', { now: T + 2 + i }); } const l = await p.list(top); assert.equal(l.length, 5); assert.equal(l[0].files, 0); assert.ok(l[0].t > l[1].t);
  put('a.txt', 'z'); await p.save(top, 'after', '', { now: T + 8 * DAY }); assert.equal((await p.list(top)).length, 1); const copy = `${top}-copy`; git(top, 'worktree', 'add', '-q', copy); assert.deepEqual(await p.list(copy), []); const c = await p.save(copy, 'before', ''); writeFileSync(path.join(copy, 'a.txt'), 'c'); await go(p, copy, c.id); assert.equal(readFileSync(path.join(copy, 'a.txt'), 'utf8'), 'one\n'); assert.equal(readFileSync(path.join(top, 'a.txt'), 'utf8'), 'z');
  const dirs = () => readdirSync(p.dir).length; assert.equal(dirs(), 2); await p.tidy(T); assert.equal(dirs(), 2); for (const d of readdirSync(p.dir)) for (const f of ['index', 'HEAD']) utimesSync(path.join(p.dir, d, f), (T - 9 * DAY) / 1000, (T - 9 * DAY) / 1000); await p.tidy(T); assert.equal(dirs(), 0);
});
test('a store that is too large loses its older half', async () => {
  const { top, put, get } = repo(), p = store({ most: 0, fresh: 'now' }), T = Date.now(); for (let i = 0; i < 4; i++) { put('a.txt', `${i}\n`); await p.save(top, 'after', '', { now: T + i }); } await p.tidy(T); const l = await p.list(top); assert.equal(l.length, 2); await go(p, top, l[1].id); assert.equal(get('a.txt'), '2\n');
});
test('if git cleaned up your repository, the state still has each file', async () => {
  const { top, put, get } = repo(), p = store(); put('gone.txt', 'only in the store of the repository\n'); git(top, 'add', '-A'); const s = await p.save(top, 'before', ''); git(top, 'rm', '-qf', '--cached', 'gone.txt'); rmSync(path.join(top, 'gone.txt')); put('a.txt', 'two\n'); git(top, 'prune', '--expire=now');
  await go(p, top, s.id); assert.deepEqual([get('gone.txt'), get('a.txt')], ['only in the store of the repository\n', 'one\n']);
});
test('a repository without a commit works, and two jobs at the same time do not disturb each other', async () => {
  const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-git-'))), p = store(); git(top, 'init', '-q'); writeFileSync(path.join(top, 'a'), '1'); const s = await p.save(top, 'before', ''); writeFileSync(path.join(top, 'a'), '2'); const [l] = await Promise.all([p.list(top), p.save(top, 'after', 'b'), p.list(top)]); assert.equal(l[0].files, 1); await go(p, top, s.id); assert.equal(readFileSync(path.join(top, 'a'), 'utf8'), '1');
});
test('on a disk that knows capital letters, "README" and "readme" are two files', { skip: process.platform !== 'linux' }, async () => {
  const { top, put, get } = repo({ README: 'big\n', readme: 'small\n' }), p = store(), s = await p.save(top, 'before', ''); put('README', 'changed\n'); put('readme', 'changed too\n');
  const { mark } = await p.what(top, s.id), r = await p.back(top, s.id, mark); assert.equal(r.ok, true); assert.deepEqual([get('README'), get('readme')], ['big\n', 'small\n']);
});
