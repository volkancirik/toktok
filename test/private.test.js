import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { added, message, ownWords, rules, scan } from '../ci/private.js';

const root = fileURLToPath(new URL('..', import.meta.url)), all = rules();
const ids = (text, where = 'x.txt', own = null) => scan([{ where, text }], [], { all, own }).map((f) => f.id);
// Each sample is in two parts, so this file itself holds no key and no ID.
const j = (...s) => s.join(''), team = j('Q7Z2K9', 'M4PT');

test('the hooks find the private data of an Apple account', () => {
  assert.deepEqual(ids(j('DEVELOPMENT_TEAM = ', team)), ['apple-team-id']);
  assert.deepEqual(ids(j('"DEVELOPMENT_TEAM[sdk=iphoneos*]" = ', team, ';')), ['apple-team-id']);
  assert.deepEqual(ids(j('<key>teamID</key>\n\t<string>', team, '</string>')), ['apple-team-id']);
  assert.deepEqual(ids(j('<string>', team, '.com.example.toktok</string>')), ['apple-app-id-prefix']);
  assert.deepEqual(ids(j('CODE_SIGN_IDENTITY = "Apple Development: Ada Lovelace (', team, ')"')), ['apple-signing-name']);
  assert.deepEqual(ids(j('--apiKey x AuthKey_', team, '.p8')), ['apple-key-id']);
  assert.deepEqual(ids(j('APNS_KEY_ID=', team)), ['apple-key-id']);
  assert.deepEqual(ids(j('issuer_id: "6a4f2c1e-', '0b7d-4e3a-9c58-2d1f0e9b8a7c"')), ['apple-issuer-id']);
  assert.deepEqual(ids(j('-destination id=00008110-', '001A2C3E3C0A801E')), ['apple-device-id']);
  assert.deepEqual(ids(j('deviceToken = "', 'ab'.repeat(32), '"')), ['push-token']);
  assert.deepEqual(ids(j('account_id = "', 'cd'.repeat(16), '"')), ['cloudflare-account-id']);
  const files = ['ios/AuthKey_X.p8', 'dist.p12', 'ios/TokTok.mobileprovision', 'ios/Local.xcconfig', '.env', 'relay/.dev.vars', 'ExportOptions.plist',
    'ios/TokTok.xcodeproj/xcuserdata/me.xcuserdatad/x.plist', 'TokTok.ipa', 'ios/Local.example.xcconfig', '.env.example', 'ios/TokTok/Info.plist'];
  assert.deepEqual(scan([], files, { all, own: null }).map((f) => `${f.where} ${f.id}`), [
    'ios/AuthKey_X.p8 apple-signing-file', 'dist.p12 apple-signing-file', 'ios/TokTok.mobileprovision apple-signing-file', 'ios/Local.xcconfig private-settings-file',
    '.env private-settings-file', 'relay/.dev.vars private-settings-file', 'ExportOptions.plist private-settings-file', 'ios/TokTok.xcodeproj/xcuserdata/me.xcuserdatad/x.plist xcode-output', 'TokTok.ipa xcode-output']);
});

test('the hooks let through the ways to write it without the data', () => {
  for (const t of ['DEVELOPMENT_TEAM = $(TOKTOK_TEAM)', '$(AppIdentifierPrefix)com.example.toktok', 'DEVELOPMENT_TEAM = XXXXXXXXXX', 'AuthKey_XXXXXXXXXX.p8',
    'user@example.com', 'Co-Authored-By: Claude <noreply@anthropic.com>', '1+me@users.noreply.github.com', 'GitHub <noreply@github.com>',
    'Signed-off-by: dependabot[bot] <support@github.com>', 'phone.example.ts.net', '/Users/me/git',
    'simulator A1B2C3D4-1234-4321-ABCD-0123456789AB', `commit ${'a1'.repeat(20)}`]) assert.deepEqual(ids(t), [], t);
});

test('the hooks find keys, folders, names of machines and emails', () => {
  assert.deepEqual(ids(j('-----BEGIN ', 'PRIVATE KEY-----')), ['private-key']);
  assert.deepEqual(ids(j('ghp_', 'a'.repeat(36))), ['github-token']);
  assert.deepEqual(ids(j('/Users/', 'ada/git')), ['home-folder']);
  assert.deepEqual(ids(j('ada', '@lovelace.dev')), ['email']);
  assert.deepEqual(ids(j('ada-mac.tail', '1234.ts.net')), ['tailscale-name']);
  assert.deepEqual(ids(j('Adas-Mac', 'Book-Pro')), ['machine-name']);
  assert.deepEqual(ids(j('Ada’', 's iPhone')), ['machine-name']);
});

test('your own private words stay outside the repo, and an allowed match passes', () => {
  const own = { words: [/secretproject/gi, /\bshadow\b/gi], allow: [/box-shadow/gi] };
  assert.deepEqual(ids('box-shadow: 0 0 2px #000', 'a.css', own), []);
  assert.deepEqual(ids('see the Shadow project', 'a.md', own), ['own-words']);
  assert.deepEqual(scan([], ['docs/SecretProject.md'], { all, own }).map((f) => f.id), ['own-words']);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-words-')), file = path.join(dir, 'words');
  writeFileSync(file, '# my words\nsecretproject\n!secretproject-ok\n'); assert.deepEqual(ownWords(file).words.map((w) => w.source), ['secretproject']);
  writeFileSync(file, 'a(b\n'); assert.throws(() => ownWords(file), /"a\(b" is not a regex/);
  rmSync(dir, { recursive: true, force: true });
});

test('a commit message and the docs use plain words, but code can keep its names', () => {
  const words = (text) => scan([{ where: 'm', text, style: true }], [], { all, own: null }).map((f) => f.text);
  assert.deepEqual(words('A robust fix that will enhance the page'), ['robust', 'enhance']);
  assert.deepEqual(words('Call `navigate()` on arm64.\n```\nsurface()\n```'), []);
  assert.equal(message('Fix the menu\n# Please enter the message\n# ------------------------ >8 ------------------------\n+ robust'), 'Fix the menu');
});

test('the hooks read the new lines of a diff, and where they are', () => {
  const diff = ['diff --git a/a.md b/a.md', '--- a/a.md', '+++ b/a.md', '@@ -3,0 +4,2 @@', '+one', '+two', '@@ -9 +11 @@', '-old', '+new',
    'diff --git a/b.png b/b.png', 'Binary files a/b.png and b/b.png differ'].join('\n');
  assert.deepEqual(added(diff), [{ where: 'a.md', line: 4, text: 'one\ntwo', style: true }, { where: 'a.md', line: 11, text: 'new', style: true }]);
  assert.deepEqual(scan(added(diff.replace('+two', j('+DEVELOPMENT_TEAM = ', team))), [], { all, own: null }).map((f) => f.where), ['a.md:5']);
});

test('the files of the repo hold no key and no private text', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const parts = files.map((f) => ({ where: f, bytes: readFileSync(path.join(root, f)) })).filter((p) => !p.bytes.includes(0)).map((p) => ({ where: p.where, text: p.bytes.toString('utf8') }));
  assert.deepEqual(scan(parts, files, { all, own: null }), []);
});

test('the hooks stop a commit and a push with private text, and let the rest through', (t) => {
  const modes = execFileSync('git', ['ls-files', '-s', 'ci/hooks'], { cwd: root, encoding: 'utf8' });
  for (const h of ['pre-commit', 'commit-msg', 'pre-push']) assert.match(modes, new RegExp(`^100755 \\S+ 0\\tci/hooks/${h}$`, 'm'), `${h} is a program`);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-hooks-')), work = path.join(dir, 'work'), origin = path.join(dir, 'origin.git');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, TOKTOK_PRIVATE_WORDS: path.join(dir, 'words'), GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeFileSync(env.TOKTOK_PRIVATE_WORDS, 'secretproject\n');
  writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = user@example.com\n[init]\n\tdefaultBranch = main\n');
  const run = (...a) => spawnSync('git', a, { cwd: work, env, encoding: 'utf8' });
  mkdirSync(work); execFileSync('git', ['init', '-q', '--bare', origin], { env }); run('init', '-q'); run('remote', 'add', 'origin', origin);
  for (const f of ['ci/private.js', 'ci/style.js', 'ci/hooks', '.gitleaks.toml']) cpSync(path.join(root, f), path.join(work, f), { recursive: true });
  run('config', 'core.hooksPath', 'ci/hooks');
  const commit = (file, text, msg) => { writeFileSync(path.join(work, file), text); run('add', '-A'); return run('commit', '-q', '-m', msg); };
  assert.equal(commit('a.txt', 'hello\n', 'Add the first file').status, 0);
  const team1 = commit('b.txt', j('DEVELOPMENT_TEAM = ', team, '\n'), 'Add a team');
  assert.notEqual(team1.status, 0); assert.match(team1.stderr, /apple-team-id/);
  const word = commit('b.txt', 'the secretproject\n', 'Add a word');
  assert.notEqual(word.status, 0); assert.match(word.stderr, /own-words/);
  const msg = commit('b.txt', 'fine\n', j('Copy from /Users/', 'ada/git'));
  assert.notEqual(msg.status, 0); assert.match(msg.stderr, /home-folder/);
  assert.equal(commit('b.txt', 'fine\n', 'Add a second file').status, 0);
  assert.equal(run('push', '-q', 'origin', 'HEAD:refs/heads/main').status, 0, 'a clean push');
  // A commit made without the hooks still meets the hook before the push.
  writeFileSync(path.join(work, 'c.txt'), 'the secretproject\n'); run('add', '-A'); run('commit', '-q', '--no-verify', '-m', 'Skip the hook');
  const push = run('push', '-q', 'origin', 'HEAD:refs/heads/main');
  assert.notEqual(push.status, 0); assert.match(push.stderr, /own-words/);
  run('reset', '-q', '--hard', 'HEAD~1');
  const name = run('push', '-q', 'origin', 'HEAD:refs/heads/secretproject-fix');
  assert.notEqual(name.status, 0); assert.match(name.stderr, /the branch name/);
  // A merge that solves a conflict can bring new text of its own.
  run('checkout', '-q', '-b', 'side'); assert.equal(commit('d.txt', 'one\n', 'Write one').status, 0);
  run('checkout', '-q', 'main'); assert.equal(commit('d.txt', 'two\n', 'Write two').status, 0);
  assert.notEqual(run('merge', '-q', 'side').status, 0, 'a conflict');
  writeFileSync(path.join(work, 'd.txt'), 'the secretproject\n'); run('add', '-A'); run('commit', '-q', '--no-verify', '--no-edit');
  const merge = run('push', '-q', 'origin', 'HEAD:refs/heads/main');
  assert.notEqual(merge.status, 0); assert.match(merge.stderr, /d\.txt:1 {2}own-words: secretproject/);
});
