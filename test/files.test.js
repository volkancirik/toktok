import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), at = (...p) => path.join(home, ...p), put = (f, t = 'x\n') => { mkdirSync(path.dirname(at(f)), { recursive: true }); writeFileSync(at(f), t); };
Object.assign(process.env, { HOME: home, TOKTOK_HOME: at('.toktok') });
const { file, files, isSecret, pictureFile } = await import('../src/files.js'), { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js');
for (const f of ['shop/src/a.js', 'shop/src/a10.js', 'shop/src/a9.js', 'shop/.env', 'shop/.git/config', 'shop/logo.png', 'secret.txt', '.ssh/id_rsa', '.config/x/notes.md', '.toktok/token', '.toktok/copies/shop/one/b.js']) put(f);
put('shop/src/a.js', 'one\r\ntwo\n'); put('shop/bin.dat', Buffer.from([1, 0, 2])); put('shop/long.txt', `${'y'.repeat(3000)}\n${'z\n'.repeat(6000)}`); put('shop/big.txt', 'x'.repeat(2.1e6));
symlinkSync(at('secret.txt'), at('shop/out')); symlinkSync(at('.ssh'), at('shop/keys')); symlinkSync('src/a.js', at('shop/in.js')); symlinkSync('.env', at('shop/plain.txt')); symlinkSync('nowhere', at('shop/dead')); execFileSync('mkfifo', [at('shop/pipe')]);
const names = (r) => r.list.map((x) => (x.folder ? `${x.name}/` : x.name)), code = (c) => (e) => e.code === c, top = at('shop');

test('lists a folder: folders first, and only what is in it', () => {
  assert.deepEqual(names(files(top)), ['src/', '.env', 'big.txt', 'bin.dat', 'in.js', 'logo.png', 'long.txt', 'plain.txt'], 'no .git, no pipe, no dead link, no link that leads out'); assert.deepEqual(names(files(top, 'src')), ['a.js', 'a9.js', 'a10.js']); assert.equal(files(top, 'src').dir, 'src'); assert.equal(files(top).list.find((f) => f.name === '.env').secret, true);
  for (const d of ['..', '../..', '/', '/etc', at('.ssh'), 'keys']) assert.throws(() => files(top, d), code('outside'), d); assert.throws(() => files(top, '.git'), code('hidden')); assert.throws(() => files(top, 'none'), code('file')); assert.throws(() => files(top, 'src/a.js'), code('file')); assert.throws(() => files(at('gone')), code('gone'));
});
test('reads a file, but no secret, no pipe and nothing outside', () => {
  assert.deepEqual(file(top, 'src/a.js'), { file: 'src/a.js', lines: ['one', 'two'], more: 0 }); assert.equal(file(top, 'in.js').file, 'src/a.js'); assert.equal(file(top, 'bin.dat').binary, true); const l = file(top, 'long.txt'); assert.deepEqual([l.lines.length, l.more, l.lines[0].length], [5000, 1001, 1001]);
  for (const f of ['out', 'keys/id_rsa', '../secret.txt', '/etc/hosts', 'src/../../secret.txt']) assert.throws(() => file(top, f), code('outside'), f); for (const f of ['.env', 'plain.txt', 'src/../.env']) assert.throws(() => file(top, f), code('secret'), f);
  assert.throws(() => file(top, 'big.txt'), code('big')); assert.throws(() => file(top, 'pipe'), /not a file/); assert.throws(() => file(top, 'src'), /not a file|EISDIR/); assert.throws(() => file(top, '.git/config'), code('hidden'));
  assert.equal(file(top, 'logo.png').picture, true); assert.equal(pictureFile(top, 'logo.png').mime, 'image/png'); assert.throws(() => pictureFile(top, 'src/a.js'), /not a picture/);
});
test('an agent in your home folder: the folders with keys stay closed', () => {
  assert.deepEqual(names(files(home)), ['shop/', 'secret.txt']); for (const f of ['.ssh', '.config', '.toktok']) assert.throws(() => files(home, f), code('hidden'), f); assert.throws(() => file(home, '.config/x/notes.md'), code('hidden'));
  assert.deepEqual(names(files(at('.config/x'))), ['notes.md'], 'a project in such a folder is fine'); assert.throws(() => file(at('.toktok'), 'token'), code('hidden'), 'but never the keys of TokTok'); assert.deepEqual(names(files(at('.toktok/copies/shop/one'))), ['b.js']);
});
test('which names can hold a secret', () => {
  for (const n of ['.env', '.env.local', 'prod.env', '.envrc', '.npmrc', 'id_ed25519', 'server.pem', 'app.keystore', 'secrets.yml', 'client_secret_1.json', 'credentials', 'terraform.tfstate', 'auth.json', 'service-account-x.json', '.env-production', 'my-secrets.yaml', 'gcp-key.json', '.vault-token', 'deploy_key', 'server.key.bak']) assert.ok(isSecret(n), n);
  for (const n of ['.env.example', 'id_rsa.pub', 'keyboard.js', 'secretary.md', 'environment.ts', 'monkey', 'config.json', 'package.json', 'a.key.js', 'api_key.py', 'hotkey.json', 'turkey.json']) assert.ok(!isSecret(n), n);
});
test('the rules of hidden folders count, and a name can start at the folder of the agent', () => {
  writeFileSync(path.join(top, '.git/config'), ''); execFileSync('git', ['init', '-q', top]); const a = (cwd) => ({ key: 'k', proc: { cwd } }), make = (cwd, cfg = {}) => { const c = new Collector({ getConfig: () => clean(cfg), state: { pins: [], hearts: {}, seen: {}, snoozed: {} }, save() {} }); c.agents.set('k', a(cwd)); return c; };
  const c = make(at('shop/src')); assert.equal(c.files('k').dir, 'src'); assert.ok(names(c.files('k', '.')).includes('src/')); assert.equal(c.file('k', 'a.js').file, 'src/a.js'); assert.equal(c.file('k', 'src/a.js').file, 'src/a.js'); assert.equal(c.file('k', at('shop/src/a.js')).file, 'src/a.js'); assert.throws(() => c.file('k', '../secret.txt'), code('outside'));
  const h = make(top, { hideFolders: [at('shop/src')] }); assert.ok(!names(h.files('k')).includes('src/')); assert.throws(() => h.files('k', 'src'), code('hidden')); assert.throws(() => h.file('k', 'in.js'), code('hidden'), 'a link does not lead there either'); assert.deepEqual(names(make(at('shop/src'), { onlyFolders: [at('shop/src')] }).files('k')), ['a.js', 'a9.js', 'a10.js'], 'the top is hidden, so the folder of the agent is the top');
});
test('a folder with very many files opens fast, folders first', () => {
  mkdirSync(at('many'));  for (let i = 0; i < 12000; i++) writeFileSync(at('many', `f${i}.txt`), ''); mkdirSync(at('many', 'z')); const from = Date.now(), r = files(at('many'), '.'), ms = Date.now() - from; assert.deepEqual(names(r).slice(0, 3), ['z/', 'f0.txt', 'f1.txt']); assert.equal(r.list.length + r.more, 12001); assert.ok(ms < 1500, `${ms} ms`);
});
test('a hidden folder stays hidden through a link, another letter case, or /tmp in place of /private/tmp', { skip: process.platform !== 'darwin' }, () => {
  const top = mkdtempSync('/tmp/toktok-'), real = realpathSync(top), link = `${top}-link`; mkdirSync(path.join(real, 'Secret')); symlinkSync(real, link);
  for (const hide of [path.join(top, 'Secret'), path.join(link, 'Secret'), path.join(real, 'SECRET'), path.join(real, 'Secret')]) { const c = new Collector({ getConfig: () => clean({ hideFolders: [hide] }), state: { pins: [], hearts: {}, seen: {}, snoozed: {} }, save() {} }); assert.equal(c.may(path.join(real, 'Secret', 'x')), false, hide); assert.equal(c.may(path.join(real, 'other')), true, hide); }
  rmSync(link); rmSync(top, { recursive: true });
});
