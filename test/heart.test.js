import test from 'node:test';
import assert from 'node:assert/strict';
import { Collector } from '../src/collector.js';
import { clean } from '../src/config.js';

// A real agent process is not needed: a fake terminal holds this test process, and a fake log says what the agent said last.
async function agent(lastWords) {
  const typed = [], c = new Collector({ getConfig: () => clean(), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [] });
  const proc = { pid: process.pid, tty: '/dev/ttys999', started: 0, cwd: '/x' }, tab = { id: 't', tty: proc.tty, name: 'x', cols: 80, rows: 24, screen: '> ' };
  tab.terminal = { label: 'fake', list: async () => [tab], write: async (id, text) => { typed.push(text); if (text.length > 1 && text[0] !== '\x1b') tab.screen = `> ${text}`; }, paste: async (id, text) => tab.terminal.write(id, text) };
  const steps = [{ kind: 'user', text: 'do it', t: 1 }, { kind: 'say', text: lastWords, t: 2 }];
  c.agents.set('k', { key: 'k', kind: 'claude', proc, tab, steps, changedAt: 2, id: 'i', log: { refresh: () => ({ id: 'i', steps, busy: false, since: 2 }) } });
  c.processes = async () => new Map([[proc.tty, proc]]);
  return { c, typed };
}

test('a heart never answers a question', async () => {
  const { c, typed } = await agent('The plan is ready.\n\nMay I merge it to main?');
  await assert.rejects(c.heart('k', '👍'), { code: 'asks' });
  assert.deepEqual([typed, c.state.hearts], [[], {}]);
});
test('a heart is a message when the agent asks nothing', async () => {
  const { c, typed } = await agent('All 12 tests pass.');
  await c.heart('k', '👍');
  assert.equal(typed[0], '👍'); assert.equal(c.state.hearts.i, 1);
});
test('a button that you set to "continue" may answer a question', async () => {
  const { c, typed } = await agent('Shall I continue?');
  await c.heart('k', 'Looks good, continue.', true);
  assert.equal(typed[0], 'Looks good, continue.');
});
test('the default heart says that it is not an approval', () => { assert.match(clean().thumbsText, /not an approval/); });

test('Cursor: a lost Enter key is pressed again', async () => {
  const { c, typed } = await agent('Ready.'), a = c.agents.get('k'); a.kind = 'cursor';
  const list = a.tab.terminal.list; let enters = 0;
  a.tab.terminal.write = async (id, text) => { typed.push(text); if (text === '\r') enters++; a.tab.screen = enters < 2 ? '  → hello potato' : '  hello potato\n  → Add a follow-up'; };
  a.tab.terminal.list = async () => [{ ...(await list())[0], screen: a.tab.screen, terminal: a.tab.terminal }];
  await c.say('k', 'hello potato');
  assert.deepEqual(typed, ['hello potato', '\r', '\r']);
});

test('stop: only while the agent works, and each agent with its own keys', async () => {
  const { c, typed } = await agent('Ready.'), a = c.agents.get('k'); let busy = false, left = 9;
  const steps = a.steps, write = a.tab.terminal.write; a.log = { refresh: () => ({ id: 'i', steps, busy, since: Date.now() }) }; a.tab.terminal.write = async (id, t) => { await write(id, t); if (--left <= 0) busy = false; };
  await assert.rejects(c.stop('k'), { code: 'idle' }); assert.deepEqual(typed, []);
  busy = true; left = 1; await c.stop('k'); assert.deepEqual(typed, ['\x1b']);
  typed.length = 0; a.kind = 'opencode'; busy = true; left = 2; await c.stop('k'); assert.deepEqual(typed, ['\x1b', '\x1b']);
  typed.length = 0; busy = true; left = 1; await assert.rejects(c.stop('k'), { code: 'idle' }); assert.deepEqual(typed, ['\x1b'], 'it stopped after one key, so the second key stays away');
});
test('a message that came too late is not typed', async () => {
  const { c, typed } = await agent('All 12 tests pass.'); await assert.rejects(c.say('k', 'too late', null, null, null, Date.now() - 1), { code: 'late' }); await assert.rejects(c.key('k', 'enter', Date.now() - 1), { code: 'late' }); assert.deepEqual(typed, []);
  assert.deepEqual(await c.say('k', 'in time', null, null, null, Date.now() + 60000), { ok: true }); assert.equal(typed[0], 'in time');
});
