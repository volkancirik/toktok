// Installs the package as a user does, in a new folder, and runs the command.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Link } from '../public/link.js';
import { freePort, temp } from './start.js';

const dir = temp('package'), home = temp('home'), port = String(await freePort());
const run = (cmd, ...a) => execFileSync(cmd, a, { encoding: 'utf8', env: { ...process.env, TOKTOK_HOME: home, HOME: home, npm_config_cache: path.join(dir, 'cache') } });

const [pack] = JSON.parse(run('npm', 'pack', '--json', '--pack-destination', dir)), names = pack.files.map((f) => f.path);
const strange = names.filter((n) => !/^(bin|src|public|skill)\/|^(package\.json|README\.md|LICENSE)$/.test(n) || /(^|\/)\.|token|devices|config\.json|\.log$/.test(n));
assert.deepEqual(strange, [], 'these files do not belong in the package');
run('npm', 'install', '-g', '--prefix', dir, path.join(dir, pack.filename));
const toktok = (...a) => run(path.join(dir, 'bin', 'toktok'), ...a, '--port', port);
assert.ok(!existsSync(path.join(dir, 'lib/node_modules/toktok-agents/node_modules')), 'TokTok must install no other packages');

const help = toktok('--help'); for (const w of ['toktok phone', 'toktok status', 'toktok stop', '--demo']) assert.ok(help.includes(w), w);
assert.match(toktok('status'), /does not run/);
try {
  assert.match(toktok('--demo', '--no-open'), /runs in the background/);
  const base = `http://127.0.0.1:${port}`, page = await fetch(base); assert.equal(page.status, 200); assert.match(await page.text(), /<title>TokTok/);
  for (const f of ['app.js', 'style.css', 'manifest.json', 'icon-180.png']) assert.equal((await fetch(`${base}/${f}`)).status, 200, f);
  assert.equal((await fetch(`${base}/api/config`)).status, 403, 'no key, no access');
  await assert.rejects(new Link(`mac.${'0'.repeat(48)}`, base).json('config'), 'a wrong key');
  assert.match(toktok('status', '--demo'), /Phone access: off/);
} finally { assert.match(toktok('stop', '--demo'), /TokTok stopped/); }
console.log(`The package works: ${names.length} files, ${Math.round(pack.size / 1024)} KB.`);
