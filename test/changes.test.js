import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { change, changes, readDiff } from '../src/changes.js';

const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
function repo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-git-')), g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=user@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, env: clean, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const put = (f, t) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), t); }, save = (m) => { g('add', '-A'); g('commit', '-q', '-m', m); };
  g('init', '-q', '-b', 'main'); return { dir, g, put, save };
}
const lines = (n, x = 'line') => Array.from({ length: n }, (_, i) => `${x} ${i + 1}\n`).join('');
const short = (r) => r.files.map((f) => [f.file, f.how, f.plus, f.minus]);

test('commits since main, open changes and new files are in one list', async () => {
  const { dir, g, put, save } = repo(); put('a.txt', lines(20)); put('old.txt', lines(9, 'o')); put('gone.txt', 'x\n'); put('.gitignore', 'secret.env\n'); save('one');
  g('checkout', '-q', '-b', 'work'); put('a.txt', lines(20).replace('line 3\n', 'line three\n')); save('two'); put('lib/ü b.txt', 'one\ntwo'); save('three');
  renameSync(path.join(dir, 'old.txt'), path.join(dir, 'new.txt')); rmSync(path.join(dir, 'gone.txt')); g('add', '-A'); put('a.txt', readFileSync(path.join(dir, 'a.txt'), 'utf8') + 'last\n'); put('fresh.txt', 'x\ny\nz'); put('secret.env', 'KEY=1\n'); put('pic.png', Buffer.from([1, 0, 2]));
  const r = await changes(dir); assert.deepEqual([r.git, r.branch, r.main, r.commits, r.more], [true, 'work', 'main', 2, 0]);
  assert.deepEqual(short(r), [['a.txt', 'changed', 2, 1], ['fresh.txt', 'new', 3, 0], ['gone.txt', 'gone', 0, 1], ['lib/ü b.txt', 'new', 2, 0], ['new.txt', 'moved', 0, 0], ['pic.png', 'new', undefined, undefined]]);
  assert.equal(r.files.find((f) => f.how === 'moved').was, 'old.txt'); assert.equal(r.files.at(-1).binary, true);
  const c = await change(dir, 'a.txt'); assert.deepEqual(c.parts.map((p) => [p.old, p.now, p.lines[p.lines.findIndex((l) => l[0] !== ' ')]]), [[1, 1, '-line 3'], [18, 18, '+last']]);
  assert.deepEqual((await change(dir, 'fresh.txt')).parts[0].lines, ['+x', '+y', '+z']); assert.deepEqual((await change(dir, 'new.txt')).parts, []); assert.equal((await change(dir, 'pic.png')).binary, true);
  await assert.rejects(change(dir, 'secret.env'), { code: 'file' }); await assert.rejects(change(dir, '../../etc/hosts'), { code: 'file' }); await assert.rejects(change(dir, '/etc/hosts'), { code: 'file' });
});
test('an agent in a folder below the top: names start at its folder, and hidden folders stay hidden', async () => {
  const { dir, put, save } = repo(); put('app/a.js', 'a\n'); put('lib/b.js', 'b\n'); put('private/c.js', 'c\n'); save('one'); for (const f of ['app/a.js', 'lib/b.js', 'private/c.js']) put(f, 'new\n'); put('private/d.js', 'd\n');
  const cwd = path.join(dir, 'app'), shown = (f) => !f.startsWith(path.join(dir, 'private')); assert.deepEqual((await changes(cwd, shown)).files.map((f) => f.file), ['a.js', '../lib/b.js']);
  assert.equal((await change(cwd, '../lib/b.js', shown)).parts.length, 1); for (const f of ['../private/c.js', '../private/d.js']) await assert.rejects(change(cwd, f, shown), { code: 'file' });
});
test('on the main branch: commits that are not at the server yet count too', async () => {
  const { dir, g, put, save } = repo(); put('a', '1\n'); save('one'); g('update-ref', 'refs/remotes/origin/main', 'HEAD'); put('a', '2\n'); save('two');
  const r = await changes(dir); assert.deepEqual([r.branch, r.main, r.pushed, r.commits, short(r)], ['main', 'main', true, 1, [['a', 'changed', 1, 1]]]);
});
test('a folder without git, and a new repository without a commit', async () => {
  assert.deepEqual(await changes(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), { git: false });
  const { dir, g, put } = repo(); put('a', '1\n'); put('b', '1\n'); g('add', 'a'); const r = await changes(dir); assert.deepEqual([short(r), r.commits], [[['a', 'new', 1, 0], ['b', 'new', 1, 0]], 0]);
});
test('it starts no program of the repository, writes nothing, and does not follow a link out of it', async () => {
  const { dir, g, put, save } = repo(); put('a.txt', 'a\n'); put('.gitattributes', '*.txt diff=evil\n'); save('one'); const mark = path.join(dir, '.git', 'ran'), evil = path.join(dir, '.git', 'evil.sh');
  writeFileSync(evil, `#!/bin/sh\necho ran >> '${mark}'\n`); chmodSync(evil, 0o755); for (const k of ['core.fsmonitor', 'diff.external', 'diff.evil.command', 'diff.evil.textconv', 'core.pager']) g('config', k, evil);
  put('a.txt', 'b\n'); symlinkSync('/etc/hosts', path.join(dir, 'link')); const index = path.join(dir, '.git', 'index'), before = statSync(index).mtimeMs; rmSync(mark, { force: true });
  assert.deepEqual(short(await changes(dir)), [['a.txt', 'changed', 1, 1], ['link', 'new', 1, 0]]); assert.equal((await change(dir, 'a.txt')).parts.length, 1); assert.deepEqual((await change(dir, 'link')).parts[0].lines, ['+/etc/hosts']);
  assert.equal(existsSync(mark), false); assert.equal(statSync(index).mtimeMs, before);
});
test('a very big change is cut, and lines that look like a head stay lines', () => {
  const r = readDiff(`diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -0,0 +1,3000 @@\n${'+@@ -1 +1 @@\n'.repeat(3000)}`); assert.deepEqual([r.parts.length, r.parts[0].lines.length, r.more], [1, 2500, 500]);
  assert.deepEqual(readDiff('--- a/x\n+++ b/x\n@@ -1,2 +1 @@ f()\n--- a\n b\n\\ No newline at end of file\n').parts, [{ old: 1, now: 1, about: 'f()', lines: ['--- a', ' b'] }]);
});
