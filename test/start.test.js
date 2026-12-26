import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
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
