import test from 'node:test';
import assert from 'node:assert/strict';
import { Collector } from '../src/collector.js';
import { clean } from '../src/config.js';
import { KEY, parseMenu } from '../src/screen.js';

// A fake Claude Code with a question. The arrows move the cursor, the field takes words while it has the cursor, and Enter sends.
const rule = '─'.repeat(80), LABELS = ['Beige', 'Grey', 'Brown', 'Type something else'];
function claude({ arrows = true, shows = true } = {}) {
  let at = 1, words = '', done = false;
  const draw = () => done ? `> Ask me one question.\n\n⏺ You said: ${words}\n\n> ` : `❯ Ask me one question.\n\n${rule}\n  Ask · Colour\n\n  Which colour is the most useless?\n\n${LABELS.map((l, i) => `  ${i + 1 === at ? '❯' : ' '} ${i + 1}. ${i === 3 && words ? words : l}`).join('\n')}\n\n  ↑/↓ to … · enter to select · esc to cancel\n`;
  const typed = [], c = new Collector({ getConfig: () => clean(), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [] });
  const proc = { pid: process.pid, tty: '/dev/ttys999', started: 0, cwd: '/x' }, tab = { id: 't', tty: proc.tty, name: 'x', cols: 80, rows: 24, screen: draw() };
  tab.terminal = { label: 'fake', list: async () => [tab], write: async (id, k) => {
    typed.push(k);
    if (k === KEY.down && arrows) at = Math.min(4, at + 1); else if (k === KEY.up && arrows) at = Math.max(1, at - 1);
    else if (k === KEY.enter) done = true;
    else if (/^\d$/.test(k)) { at = +k; if (k !== '4') done = true; }
    else if (at === 4 && shows) words += k;
    tab.screen = draw();
  } };
  const steps = [{ kind: 'user', text: 'Ask me one question.', t: 1 }];
  c.agents.set('k', { key: 'k', kind: 'claude', proc, tab, steps, changedAt: 1, id: 'i', log: { refresh: () => ({ id: 'i', steps, busy: false, since: 1 }) } });
  c.processes = async () => new Map([[proc.tty, proc]]);
  return { c, typed, sig: parseMenu(tab.screen).sig, screen: () => tab.screen };
}

test('your own answer: the cursor goes to the field, then your words, then Enter', async () => {
  const { c, typed, sig, screen } = claude();
  assert.deepEqual(await c.answer('k', sig, 3, ' Teal,\n2 shades \x1b[31m'), { ok: true, label: 'Teal, 2 shades [31m' });
  assert.deepEqual(typed, [KEY.down, KEY.down, KEY.down, 'Teal, 2 shades [31m', KEY.enter], 'no digit, and no control key from your words');
  assert.match(screen(), /You said: Teal, 2 shades/);
});
test('your own answer: nothing goes out without words', async () => {
  const { c, typed, sig } = claude();
  await assert.rejects(c.answer('k', sig, 3, '  \n '), { code: 'empty' });
  assert.deepEqual(typed, []);
});
test('your own answer: no words while the field does not have the cursor, because a digit in them could pick a choice', async () => {
  const { c, typed, sig } = claude({ arrows: false });
  await assert.rejects(c.answer('k', sig, 3, '2 more'), { code: 'stuck' });
  assert.deepEqual(typed, [KEY.down, KEY.down, KEY.down]);
});
test('your own answer: no Enter when the screen does not show the words', async () => {
  const { c, typed, sig } = claude({ shows: false });
  await assert.rejects(c.answer('k', sig, 3, 'Teal'), { code: 'stuck' });
  assert.equal(typed.includes(KEY.enter), false);
});
test('a normal choice still goes with its digit, and takes no words', async () => {
  const { c, typed, sig } = claude();
  assert.equal((await c.answer('k', sig, 1, 'ignored')).label, 'Grey');
  assert.deepEqual(typed, ['2']);
});
test('your own answer: words that are on the screen already, such as a choice, count only when they show one more time', async () => {
  const { c, typed, sig } = claude({ shows: false });
  await assert.rejects(c.answer('k', sig, 3, 'Beige'), { code: 'stuck' });
  assert.equal(typed.includes(KEY.enter), false);
  const ok = claude(); assert.equal((await ok.c.answer('k', ok.sig, 3, 'Beige')).label, 'Beige');
});
test('your own answer: nothing is typed after the page gave up', async () => {
  const { c, typed, sig } = claude();
  await assert.rejects(c.answer('k', sig, 3, 'Teal', Date.now() - 1), { code: 'late' });
  assert.deepEqual(typed, []);
});
