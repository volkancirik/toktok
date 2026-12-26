// The screens in screens.json come from real sessions of Antigravity CLI 1.6.4 and Grok Build 1.0.116.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KEY, parseMenu } from '../src/screen.js';
import { KINDS, kindOf } from '../src/kinds.js';
import AntigravityLog from '../src/logs/antigravity.js';
import GrokLog from '../src/logs/grok.js';

const S = JSON.parse(readFileSync(new URL('./screens.json', import.meta.url), 'utf8')), D = KEY.down, E = KEY.enter;
const labels = (m) => m.options.map((o) => o.label), keys = (m) => m.options.map((o) => o.keys.join(''));

test('Grok Build: a question', () => {
  const m = parseMenu(S.grokAsk);
  assert.deepEqual([m.kind, m.title, labels(m), keys(m)], ['question', 'Which potato is the judge?', ['Russet', 'Charlotte', 'King Edward', 'Type your answer here'], ['1', '2', '3', 'z']]);
});
test('Grok Build: a number only ticks a choice, enter sends them', () => {
  const m = parseMenu(S.grokMany);
  assert.deepEqual([labels(m).at(-1), keys(m)], ['Submit', ['1', '2', '3', 'z', E]]); assert.equal(m.options[0].checked, false);
  assert.equal(parseMenu(S.grokMany.replace('1 [ ]', '1 [x]')).options[0].checked, true);
});
test('Grok Build: approval of a command, without the choice "yes to everything"', () => {
  const m = parseMenu(S.grokApproval);
  assert.deepEqual([m.kind, m.command, m.title], ['approval', 'rm -r moldy', 'Remove the moldy folder']);
  assert.deepEqual(keys(m), ['1', '3', '4', '5']); assert.ok(!labels(m).some((l) => /anything/.test(l)));
});
test('Grok Build: the first question about the folder', () => {
  const m = parseMenu('             Do you trust the contents of this directory?\n                  /x/app\n        Grok Build may run or modify contents in this directory,\n                    posing security risks.\n\n                Yes, proceed                 y\n                No, quit                     n\n\n                                  Grok Build  1.0.116');
  assert.deepEqual([m.kind, m.title, labels(m), keys(m)], ['trust', 'Do you trust the contents of this directory?', ['Yes, proceed', 'No, quit'], ['y', 'n']]);
});
test('Antigravity: a question', () => {
  const m = parseMenu(S.agyAsk);
  assert.deepEqual([m.kind, m.title, keys(m)], ['question', 'Which potato is the judge?', [E, D + E, D + D + E, D + D + D + E]]); assert.deepEqual(labels(m).slice(0, 3), ['Russet', 'Charlotte', 'King Edward']);
});
test('Antigravity: space ticks a choice, enter sends them', () => {
  const m = parseMenu(S.agyMany.replace('1. [ ]', '1. [x]'));
  assert.deepEqual(keys(m), [' ', `${D} `, `${D}${D} `, D + D + D + E, E]); assert.deepEqual([labels(m)[0], m.options[0].checked, m.options[1].checked, labels(m).at(-1)], ['Peas', true, false, 'Submit']);
});
test('Antigravity: approval of a command', () => {
  const m = parseMenu(S.agyApproval);
  assert.deepEqual([m.kind, m.command, m.title, labels(m)[0], labels(m).at(-1)], ['approval', 'rm -r moldy', 'Run this command?', 'Yes, run command', 'No, cancel']);
});
test('Antigravity: the first question about the folder', () => {
  const m = parseMenu('Accessing workspace:\n/x/app\n\nDo you trust the contents of this project?\n\nAntigravity CLI requires permission to read, edit, and execute files here.\n\n> Yes, I trust this folder\n  No, exit\n\n  ↑/↓ Navigate · enter Confirm\n');
  assert.deepEqual([m.kind, m.title, labels(m), keys(m)], ['trust', 'Do you trust the contents of this project?', ['Yes, I trust this folder', 'No, exit'], [E, D + E]]);
});
test('a plain list or a long message is not a menu', () => {
  assert.equal(parseMenu(S.grokList), null); assert.equal(parseMenu(S.agyList), null);
  const line = '─'.repeat(60);
  assert.equal(parseMenu(`> 1. fix the roof\n  2. paint the door\n\n⣽ Working...\n${line}\n>\n${line}\nesc to cancel                    auto · Gemini Neon`), null, 'your own message with a list');
  assert.equal(parseMenu(`> please fix the roof\n  and paint the door\n${line}\n> next\n${line}\nesc to cancel                    auto · Gemini Neon`), null, 'your own message on two lines');
});
test('Antigravity: the last line on the screen tells if it works', () => {
  const busy = KINDS.antigravity.busy;
  assert.deepEqual([busy('x\nesc to cancel          auto\n\n'), busy('x\n? for shortcuts        auto'), busy('x\n> hello')], [true, false, null]);
});
test('Antigravity and Grok: which process is an agent', () => {
  for (const c of ['agy', '/opt/homebrew/Caskroom/antigravity-cli/1.6.4,46/antigravity --mode accept-edits', '/Users/x/.local/bin/agy -i hello']) assert.equal(kindOf(c), 'antigravity', c);
  for (const c of ['agy server run', 'agy acp', 'agy -p hello', '/Applications/Antigravity.app/Contents/MacOS/Antigravity']) assert.equal(kindOf(c), null, c);
  assert.deepEqual([AntigravityLog.start('-x "y"'), GrokLog.start('login')], [['agy', '-i', '-x "y"'], ['grok', '--', 'login']]);
});

test('Antigravity: reads its session log', () => {
  const home = AntigravityLog.home = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), id = '43f5d79b-d03a-42e6-b1c7-a000c58a9142', f = AntigravityLog.log(id); mkdirSync(path.dirname(f), { recursive: true });
  const at = '2026-12-26T09:54:00Z', add = (...rows) => appendFileSync(f, rows.map((r) => JSON.stringify({ status: 'DONE', source: 'MODEL', created_at: at, ...r })).join('\n') + '\n'), result = (body) => `Created At: 2026-12-26T12:54:15+03:00\nCompleted At: 2026-12-26T12:54:16+03:00\n${body}`;
  writeFileSync(f, '');
  add({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\nFix it\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nx\n</ADDITIONAL_METADATA>' },
    { step_index: 1, type: 'PLANNER_RESPONSE', model: 'gemini-4-neon-high', input_tokens: 100, cache_read_tokens: 900, output_tokens: 5, content: 'I edit [a.js](file:///x/a.js).', tool_calls: [{ name: 'update_steps', args: { steps: [] } }, { name: 'edit_file', args: { Path: '/x/a.js', Target: 'a', Replacement: 'b\nc' } }, { name: 'run_command', args: { CommandLine: 'node --test' } }] },
    { step_index: 2, type: 'GENERIC', content: result('OK') }, { step_index: 3, type: 'GENERIC', content: result('Made 1 replacement') });
  const log = new AntigravityLog({ files: [`${home}/brain/${id}/scratch`, `${home}/conversations`] }), a = log.refresh();
  assert.deepEqual([a.id, a.model, a.tokens, a.busy], [id, 'gemini-4-neon-high', 1005, true]);
  assert.deepEqual(a.steps.map((s) => [s.kind, s.text || s.cmd || s.file, Boolean(s.open)]), [['user', 'Fix it', false], ['say', 'I edit a.js.', false], ['edit', '/x/a.js', false], ['run', 'node --test', true]]);
  add({ step_index: 4, type: 'GENERIC', exit_code: 0, content: result('Command exited with code 0.\n\nCommand output:\n# pass 4\r\n# fail 0\r\n') }, { step_index: 5, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'ask_question', args: { questions: [{ question: 'Which one?', options: ['A', 'B'] }] } }] });
  const b = log.refresh(); assert.deepEqual([b.steps[3].tests, b.steps[3].ok, b.steps[4].questions, b.waiting, b.busy], [{ pass: 4, fail: 0 }, true, [{ q: 'Which one?', options: ['A', 'B'] }], 'input needed', false]);
  add({ step_index: 6, type: 'GENERIC', status: 'CANCELED', content: result('Step was canceled') });
  const c = log.refresh(); assert.deepEqual([c.waiting, c.busy, c.steps[4].ok], [null, false, false]);
  assert.deepEqual(new AntigravityLog({ files: [] }).refresh(), { steps: [] });
});
test('Grok Build: two agents in one folder keep their own sessions', () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), was = process.env.GROK_HOME; process.env.GROK_HOME = home;
  try {
    for (const id of ['one', 'two']) { const d = path.join(home, 'sessions', encodeURIComponent('/x/app'), id); mkdirSync(d, { recursive: true }); writeFileSync(path.join(d, 'updates.jsonl'), JSON.stringify({ params: { update: { sessionUpdate: 'tool_call', toolCallId: 'q', title: 'ask_user_question', rawInput: { questions: [{ question: `${id}?`, options: [{ label: 'A' }] }] } }, _meta: { agentTimestampMs: 1 } } }) + '\n'); }
    writeFileSync(path.join(home, 'active_sessions.json'), JSON.stringify([{ pid: 1, session_id: 'one', cwd: '/x/app' }, { pid: 2, session_id: 'two', cwd: '/x/app' }]));
    const [a, b] = [1, 2].map((pid) => new GrokLog({ pid, cwd: '/x/app', started: 0 }).refresh());
    assert.deepEqual([a.id, b.id, a.steps[0].questions[0].q, a.waiting], ['one', 'two', 'one?', 'input needed']);
  } finally { if (was === undefined) delete process.env.GROK_HOME; else process.env.GROK_HOME = was; }
});

test('Grok: the screen tells if it works, also when its log has no end', () => {
  const box = '  ╭──────────────╮\n  │ ❯            │\n  ╰── Grok 4.7 (low) ─╯\n', busy = KINDS.grok.busy;
  assert.equal(busy(`     three hundred eighty\n   ⠼ Responding… 11s          21s ⇣1.50k [stop]\n${box}  Shift+Tab:mode  │  Ctrl+c:cancel  │  Ctrl+x:shortcuts`), true);
  assert.equal(busy(`   ⠼ Responding… 11s          21s ⇣1.50k [stop]\n${box}  Shift+Tab:mode`), true, 'a small window cuts the last line');
  assert.equal(busy(`     Hooks loaded with 4 errors. See /hooks or grok inspect.\n${box}  Shift+Tab:mode  │  Ctrl+x:shortcuts`), false); assert.equal(busy('Do you trust the contents of this directory?'), null);
});
