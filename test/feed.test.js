import test from 'node:test';
import assert from 'node:assert/strict';
import { looksBusy } from '../src/screen.js';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classify, endsWithQuestion, facts, isSnoozed, rank, why } from '../src/feed.js';
import { clean, DEFAULTS } from '../src/config.js';
import { edit, finishRun, loss, run, tests, unfold } from '../src/facts.js';
import { kindOf } from '../src/kinds.js';
import { draftBefore, inputText } from '../src/collector.js';
import { titleOf } from '../src/logs/opencode.js';
import { Tail } from '../src/logs/tail.js';
import { qr } from '../src/qr.js';

const cfg = DEFAULTS, MIN = 60000, now = 1e12;
const say = (text, t = now) => ({ kind: 'say', text, t }), base = { steps: [say('Done.', now - MIN)], since: now - MIN };

test('states', () => {
  const g = (a) => { const r = classify({ ...base, ...a }, cfg, now); return `${r.group}/${r.state}`; };
  assert.equal(g({ menu: { kind: 'question' }, busy: true }), 'waiting/question');
  assert.equal(g({ menu: { kind: 'approval' } }), 'waiting/approval');
  assert.equal(g({ error: 'Limit reached' }), 'trouble/error');
  assert.equal(g({ busy: true }), 'working/working');
  assert.equal(g({ busy: true, steps: [say('x', now - 20 * MIN)] }), 'trouble/stuck');
  assert.equal(g({ busy: true, steps: [{ kind: 'run', open: true, t: now - 20 * MIN }] }), 'working/working', 'a long command is not stuck');
  assert.equal(g({}), 'done/done');
  assert.equal(g({ seenAt: now }), 'idle/idle');
  assert.equal(g({ seenAt: now, steps: [say('Do you want A or B?')] }), 'waiting/asks', 'a question stays on top after you saw it');
});
test('order: longest wait first, then trouble, new results, work, idle', () => {
  const a = (key, group, since) => ({ key, group, since, steps: [] });
  const all = [a('idle', 'idle', 1), a('work', 'working', 1), a('done-old', 'done', 1), a('done-new', 'done', 9), a('bad', 'trouble', 5), a('wait-new', 'waiting', 8), a('wait-old', 'waiting', 2)];
  assert.deepEqual(rank(all, cfg).map((x) => x.key), ['wait-old', 'wait-new', 'bad', 'done-new', 'done-old', 'work', 'idle']);
  assert.equal(rank(all, clean({ order: ['working', 'waiting', 'trouble', 'done', 'idle'], waitingFirst: 'newest' })).slice(0, 2).map((x) => x.key).join(), 'work,wait-new');
});
test('snooze ends early only for a new wait', () => {
  const z = { at: now - 5 * MIN, until: now + 25 * MIN };
  assert.equal(isSnoozed({ group: 'done', since: now }, z, cfg, now), true);
  assert.equal(isSnoozed({ group: 'waiting', since: now - 9 * MIN }, z, cfg, now), true);
  assert.equal(isSnoozed({ group: 'waiting', since: now - MIN }, z, cfg, now), false);
  assert.equal(isSnoozed({ group: 'done', since: now }, z, cfg, now + 30 * MIN), false);
});
test('a question at the end of a message', () => {
  assert.equal(endsWithQuestion('All done.\n\n**Do you want A, B or C?**'), true);
  assert.equal(endsWithQuestion('Why? Because it was old.\n\nI removed it.\n\nAll tests pass.'), false);
});
test('reasons and facts', () => {
  assert.equal(why({ state: 'approval', since: now - 4 * MIN, steps: [] }, now), 'Waits for approval, 4 min');
  assert.equal(facts([{ kind: 'user' }, { kind: 'edit', file: 'a' }, { kind: 'edit', file: 'a' }, { kind: 'edit', file: 'b' }, { kind: 'run', tests: { pass: 14, fail: 0 } }]), 'Edited 2 files, 14 tests pass');
});
test('test counts of common runners', () => {
  assert.deepEqual(tests('ℹ tests 200\nℹ pass 198\nℹ fail 2'), { pass: 198, fail: 2 });
  assert.deepEqual(tests('# pass 3\n# fail 0'), { pass: 3, fail: 0 });
  assert.deepEqual(tests('==== 2 failed, 14 passed in 0.31s ===='), { pass: 14, fail: 2 });
  assert.deepEqual(tests('Tests:       1 failed, 15 passed, 16 total'), { pass: 15, fail: 1 });
  assert.deepEqual(tests('test result: ok. 9 passed; 0 failed; 0 ignored'), { pass: 9, fail: 0 });
  assert.deepEqual(tests('Ran 12 tests in 0.1s\n\nFAILED (failures=2, errors=1)'), { pass: 9, fail: 3 });
  assert.equal(tests('I pass 3 files to the compiler'), null);
});
test('what rm would delete: only plain commands inside the folder', () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'toktok-')); mkdirSync(path.join(d, 'x')); writeFileSync(path.join(d, 'x/a.ts'), 'a\nb\n'); writeFileSync(path.join(d, 'x/b.ts'), 'a\n');
  assert.deepEqual([loss('rm -r x/', d).count, loss('rm -r x/', d).lines], [2, 3]);
  for (const c of ['rm -r ..', 'rm -r /', 'rm -r .', 'rm -r $X', 'rm -r x; ls', 'ls x', 'rm -r ~', 'rm -r nothing']) assert.equal(loss(c, d), null, c);
});
test('a file written through the shell is an edit', () => {
  const s = finishRun(run("cat > a.js <<'EOF'\none\ntwo\nEOF\nnode --test"), '# pass 1\n# fail 0', 0), [e, r] = unfold(s);
  assert.deepEqual([e.kind, e.file, e.plus, r.cmd, r.tests.pass], ['edit', 'a.js', 2, 'node --test', 1]);
  assert.equal(edit('a', 'x\ny\nz', 'x\nQ\nz').plus, 1);
});
test('which process is an agent', () => {
  assert.equal(kindOf('claude --chrome'), 'claude'); assert.equal(kindOf('node /opt/x/bin/gemini'), 'gemini'); assert.equal(kindOf('/Users/x/.local/bin/cursor-agent --use-system-ca /x/index.js'), 'cursor');
  assert.equal(kindOf('opencode --prompt please run this'), 'opencode', 'words of the first message must not hide the agent'); assert.equal(kindOf('opencode serve'), null); assert.equal(kindOf('codex exec hi'), null);
  assert.equal(kindOf('vim claude'), null); assert.equal(kindOf('-zsh'), null);
});
test('the log reader takes the end of a large file, then only new lines', () => {
  const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'toktok-')), 'log.jsonl'); writeFileSync(f, Array.from({ length: 50000 }, (_, n) => JSON.stringify({ n, pad: 'x'.repeat(60) })).join('\n') + '\n');
  const t = new Tail(f, { chunk: 50000 }), first = t.read();
  assert.equal(first.at(-1).n, 49999); assert.ok(first.length < 2000); assert.deepEqual(t.read(), []);
  appendFileSync(f, '{"n":1,"s":"é'); assert.deepEqual(t.read(), []); appendFileSync(f, '"}\n{"n":2}\n'); assert.deepEqual(t.read(), [{ n: 1, s: 'é' }, { n: 2 }]);
});
test('settings: bad values fall back to the default', () => {
  const c = clean({ order: ['waiting'], buttons: { heart: 'explode' }, stuckMinutes: -1, port: 'x', hideFolders: ['~/a', ' '], sound: false, evil: 1 });
  assert.deepEqual([c.order, c.buttons, c.stuckMinutes, c.port, c.hideFolders, c.sound, c.evil], [DEFAULTS.order, DEFAULTS.buttons, 10, 4747, ['~/a'], false, undefined]);
});
test('a working agent at the top of a tall, empty window', () => { assert.equal(looksBusy(`→ Add a follow-up    ctrl+c to stop\n  Auto\n${'\n'.repeat(40)}`), true); });
test('QR code has the right size', () => { assert.equal(qr('http://100.101.102.103:4747/?k=' + 'a'.repeat(48)).length, 37); });

test('one-shot runs are not agents, but a first message may hold any word', () => {
  for (const c of ['claude -p fix it', 'claude --model opus -p hi', 'claude mcp serve', 'claude update', 'grok -p hi', 'gemini --prompt hi', 'cursor-agent --print hi', 'codex exec fix it', 'agy --print hi']) assert.equal(kindOf(c), null, c);
  for (const [c, k] of [['claude', 'claude'], ['claude update the login page', 'claude'], ['claude --resume abc', 'claude'], ['claude --model opus fix the -p flag', 'claude'], ['agy -i update the login --print', 'antigravity'], ['grok -- add a -p option', 'grok'], ['cursor-agent --model auto', 'cursor'], ['codex resume abc', 'codex']]) assert.equal(kindOf(c), k, c);
});
test('an old question in the text does not count, and a snoozed agent comes back when it fails', () => {
  assert.equal(endsWithQuestion('Why did it fail? The cache was stale.\n\nFixed. All 12 tests pass.'), false);
  assert.equal(endsWithQuestion('Which one do you want?\n\n1. Red\n2. Blue'), true);
  assert.equal(isSnoozed({ group: 'trouble', since: 2 }, { at: 1, until: 9 }, { snoozeWakes: true }, 3), false);
});
test('unsent text in the input line', () => {
  assert.equal(draftBefore('⏺ Done.\n❯ delete the prod database👍 (just a like)\n', '👍 (just a like)'), 'delete the prod database');
  assert.equal(draftBefore('│ > hello you\n', 'hello you'), ''); assert.equal(draftBefore('❯ old [Pasted text #1 +3 lines]\n', 'a\nb'), 'old');
  const rule = '─'.repeat(40);
  assert.equal(draftBefore(`${rule}\n❯ Write the numbers from 1 to 400. Then say\n  only: readySay only: potato\n${rule}\n  hint`, 'Say only: potato'), 'Write the numbers from 1 to 400. Then say only: ready', 'the old text goes over two lines');
  assert.equal(draftBefore(`${rule}\n❯ ok\n  ok\n${rule}`, 'ok\nok'), '', 'a message that repeats itself');
  assert.equal(draftBefore('› first line of a long message that\n  wraps here\n\n  gpt-6 · 80% left', 'first line of a long message that wraps here'), '');
  const oc = (t) => `  ┃  old message\n\n     hi\n\n  ┃\n  ┃  ${t}\n  ┃\n  ┃  Build · Some Model\n  ╹▀▀▀▀▀▀\n   ~/x   ctrl+p commands`;
  assert.equal(inputText(oc('old draft')), 'old draft'); assert.equal(draftBefore(oc('old drafthello'), 'hello'), 'old draft'); assert.equal(draftBefore(oc('hello'), 'hello'), '');
});

test('a new OpenCode session shows your first message, not a date', () => {
  const first = [{ kind: 'user', text: 'Fix the login page\nIt is slow.' }], date = 'New session - 2026-12-26T13:54:56.128Z';
  assert.equal(titleOf(date, first), 'Fix the login page'); assert.equal(titleOf(date, []), 'New session'); assert.equal(titleOf('Login fix', first), 'Login fix');
  assert.equal(titleOf(date, [{ kind: 'user', text: 'Our users never touch the mouse. Remove all mouse support.' }]), 'Our users never touch the mouse. Remove all…');
});
