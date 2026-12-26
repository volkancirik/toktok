import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-')));
Object.assign(process.env, { TOKTOK_HOME: path.join(home, 'conf'), SHELL: '/bin/sh' });
const { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js');
const make = (terminals) => { const c = new Collector({ getConfig: () => clean(), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals }); c.processes = async () => new Map(); return c; };
const term = (o) => ({ name: 't', label: 't', available: async () => true, list: async () => [], ...o });

test('the page learns why TokTok sees no terminal', async () => {
  const c = make([term({ list: async () => { throw new Error('macOS does not let TokTok read iTerm.'); } })]), seen = [];
  c.on('change', (s) => seen.push(s)); await c.poll();
  assert.deepEqual(seen.at(-1), { agents: [], errors: ['macOS does not let TokTok read iTerm.'] });
});
test('no iTerm2 and no tmux: TokTok says what it needs', async () => {
  const s = await make([term({ available: async () => false })]).poll();
  assert.match(s.errors[0], /needs iTerm2 or tmux/);
});
test('an agent that is not installed: the new tab says so and stays open', async () => {
  let out; const t = term({ open: async (c) => { const [sh, ...a] = c.split(' '); out = execFileSync(sh, a.map((x) => x.replace(/^"|"$/g, '')), { input: 'echo still open\n', env: { PATH: '/usr/bin:/bin', HOME: home, ENV: '' }, stdio: ['pipe', 'pipe', 'ignore'] }).toString(); } });
  const c = make([t]); c.terminals = [t]; await c.start({ kind: 'grok', cwd: home, prompt: 'hi' });
  assert.match(out, /grok is not installed/); assert.match(out, /still open/);
});
test('the page puts no "false" on the screen', () => {
  // replaceChildren writes false and null as text. el() drops them.
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(js, /'Watch again'\)\]\.filter\(Boolean\)/);
});
