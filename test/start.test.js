import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('a new agent gets the first message exactly as you wrote it, without the removed variables', async () => {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), bin = path.join(home, 'claude'), cwd = path.join(home, "it's a folder");
  writeFileSync(bin, '#!/bin/sh\npwd\nprintf "%s|" "$@"\nprintf "secret=%s" "$MY_KEY"\n'); chmodSync(bin, 0o755); execFileSync('mkdir', [cwd]);
  Object.assign(process.env, { TOKTOK_HOME: path.join(home, 'conf'), SHELL: '/bin/sh', MY_KEY: 'x' });
  const { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js');
  let out; const terminal = { name: 't', label: 't', available: async () => true, list: async () => [], open: async (c) => { const [sh, ...a] = c.split(' '); out = execFileSync(sh, a, { env: { ...process.env, PATH: `${home}:/usr/bin:/bin`, HOME: home, ENV: '' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } };
  const c = new Collector({ getConfig: () => clean({ unsetEnv: ['MY_KEY', 'bad; name'] }), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [terminal] });
  c.terminals = [terminal];
  const text = 'it\'s new "here" $HOME `x` \\ ünï\nline 2; rm -rf no';
  await c.start({ kind: 'claude', cwd, prompt: text });
  assert.equal(out.split('\n')[0], cwd); assert.ok(out.includes(`${text}|`), out); assert.ok(out.endsWith('secret='), out);
  assert.deepEqual(readdirSync(path.join(home, 'conf')).filter((f) => f.startsWith('start-')), [], 'the script must delete itself');
});

test('your first command runs in each new copy, before the agent, and TokTok remembers it', async () => {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), bin = path.join(home, 'claude'), dir = path.join(home, "it's a shop"), git = (...a) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=user@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir });
  mkdirSync(path.join(dir, 'app'), { recursive: true }); writeFileSync(path.join(dir, 'app/a.js'), 'a'); writeFileSync(path.join(dir, '.gitignore'), '.env\n'); writeFileSync(path.join(dir, 'app/.env'), 'KEY=1'); git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'first');
  writeFileSync(bin, '#!/bin/sh\necho "agent in $(basename "$PWD"): $(cat .env 2>/dev/null) from=$TOKTOK_FROM"\n'); chmodSync(bin, 0o755); process.env.SHELL = '/bin/sh';
  const { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js'), state = { seen: {}, snoozed: {}, pins: [], hearts: {} }; let out = ''; const terminal = { name: 't', label: 't', available: async () => true, list: async () => [], open: async (c) => { const [sh, ...a] = c.split(' '); out = execFileSync(sh, a, { env: { ...process.env, PATH: `${home}:/usr/bin:/bin`, HOME: home, ENV: '' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } };
  const c = new Collector({ getConfig: () => clean(), state, save() {}, terminals: [terminal] }), app = path.join(dir, 'app'), go = (more) => c.startAll({ kinds: ['claude'], cwd: app, prompt: 'x', copy: true, ...more }); c.terminals = [terminal]; assert.equal((await c.about(app)).first, '');
  await go({ first: 'echo "first in $(basename "$PWD")"\r\ncp "$TOKTOK_FROM/.env" .\x07' }); assert.equal(out, 'first in app\nagent in app: KEY=1 from=\n'); assert.equal((await c.about(dir)).first, 'echo "first in $(basename "$PWD")"\ncp "$TOKTOK_FROM/.env" .'); await go(); assert.match(out, /^first in app\nagent in app: KEY=1/, 'a planned job uses it too');
  await go({ first: "echo 'no'; exit 3" }); assert.match(out, /^no\nTokTok: the first command did not work[^\n]*\nagent in app:/); await c.startAll({ kinds: ['claude'], cwd: app, prompt: 'x', first: 'echo bad' }); assert.match(out, /^agent in app/, 'only in a copy'); await go({ first: ' ' }); assert.match(out, /^agent in app/); assert.deepEqual(state.setup, {});
  await assert.rejects(c.issues(app), { code: 'off' });
});
