// The screens in this file come from real sessions of each agent. "…" marks text that was cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY, parseMenu, quickReplies } from '../src/screen.js';
import { complete } from '../src/collector.js';

const rule = '─'.repeat(80), dash = '╌'.repeat(80);
const labels = (m) => m.options.map((o) => o.label), keys = (m) => m.options.map((o) => o.keys);

test('Claude Code: a question with notes', () => {
  const m = parseMenu(`❯ Ask me one question.\n\n${rule}\n  Ask · Colour\n\n  Which colour is the most useless?\n\n  ❯ 1. Beige\n       The colour of old office computers and plain walls.\n    2. Grey\n       The colour of rain clouds and concrete.\n    3. Brown\n       The colour of mud and cardboard.\n    4. Type something else\n\n  ↑/↓ to … · enter to select · esc to cancel\n`);
  assert.equal(m.kind, 'question'); assert.equal(m.title, 'Which colour is the most useless?');
  assert.deepEqual(labels(m), ['Beige', 'Grey', 'Brown', 'Type something else']); assert.deepEqual(keys(m), [['1'], ['2'], ['3'], [KEY.down, KEY.down, KEY.down]]);
  assert.equal(m.options[1].note, 'The colour of rain clouds and concrete.');
});
// The real screen. The digit 4 picks nothing here, because "Type something else" is a field.
const colours = (at = 1) => `❯ Ask me one question.\n\n${rule}\n  Ask · Colour\n\n  Which colour is the most useless?\n\n${['Beige', 'Grey', 'Brown', 'Type something else'].map((l, i) => `  ${i + 1 === at ? '❯' : ' '} ${i + 1}. ${l}`).join('\n')}\n\n  ↑/↓ to … · enter to select · esc to cancel\n`;
test('Claude Code: "Type something else" is a field, and the arrows take the cursor there', () => {
  const m = parseMenu(colours());
  assert.equal(m.cursor, 0); assert.equal(m.options[3].free, true); assert.deepEqual(m.options[3].keys, [KEY.down, KEY.down, KEY.down]);
  assert.equal(m.options[0].free, undefined, 'only that line is a field');
  const up = parseMenu(colours(4)); assert.equal(up.cursor, 3); assert.deepEqual(up.options[3].keys, [], 'the cursor is there already'); assert.equal(up.sig, m.sig, 'the cursor is no part of the menu');
});
test('Claude Code: approval of a command', () => {
  const m = parseMenu(`❯ Run: rm -r old3.\n${rule}\n Bash command\n\n Delete the old3 folder and its contents\n\n${dash}\n rm -r old3\n${dash}\n Runs in ~/probe\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. Yes, and always allow access to /probe/old3 from this project\n   3. Yes, and switch to auto mode\n   4. No\n\n tab to amend · ctrl+x r to report unwanted prompt · esc to cancel\n`);
  assert.equal(m.kind, 'approval'); assert.equal(m.command, 'rm -r old3'); assert.equal(m.title, 'Do you want to proceed?'); assert.equal(labels(m)[3], 'No');
});
test('Claude Code: a command that is longer than the screen', () => {
  const body = Array.from({ length: 60 }, (_, i) => ` │ line ${i}`).join('\n');
  const m = parseMenu(`${body}\n${dash}\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n tab to amend · esc to cancel\n`);
  assert.match(m.command, /line 59/);
  const full = 'first line\n' + Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n');
  assert.equal(complete(m, [{ kind: 'run', open: true, cmd: 'first line…', full }]).command, full);
  assert.match(complete(m, [{ kind: 'run', open: true, cmd: 'something else' }]).command, /line 59/, 'a different command in the log must not replace the one on the screen');
});
test('An approval without a command keeps the text above it', () => {
  const m = parseMenu(`${rule}\n Edit file\n notes.txt\n  1 - hello\n  1 + bye\n\n Do you want to make this edit to notes.txt?\n ❯ 1. Yes\n   2. No\n\n esc to cancel\n`);
  assert.equal(m.kind, 'approval'); assert.equal(m.command, null); assert.ok(m.context.some((l) => l.includes('bye')));
});
test('Claude Code: the trust menu starts on "No"', () => {
  const m = parseMenu(`${rule}\n Trust this folder?\n\n /Users/x/probe\n\n Files here can run code without asking. Learn more\n\n ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel\n`);
  assert.equal(m.kind, 'trust'); assert.deepEqual(labels(m), ['No, exit', 'Yes, I trust this folder']); assert.deepEqual(keys(m), [[KEY.enter], [KEY.down, KEY.enter]]);
});
test('Codex: approval of a command', () => {
  const m = parseMenu("• Running rm -r old4\n\n  Would you like to run the following command?\n\n  Environment: local\n\n  Reason: Do you want to allow removing old4 from the current workspace?\n\n  $ rm -r old4\n\n› 1. Yes, proceed (y)\n  2. Yes, and don't ask again for commands that start with `rm -r old4` (p)\n  3. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel\n");
  assert.equal(m.kind, 'approval'); assert.equal(m.command, 'rm -r old4'); assert.deepEqual(keys(m), [['y'], ['p'], [KEY.esc]]); assert.equal(labels(m)[0], 'Yes, proceed');
});
test('Cursor: approval of a command', () => {
  const m = parseMenu(`  $ node count.js && rm -r old && ls -la Waiting for approval...\n${rule}\n $  node count.js && rm -r old && ls -la in .\n\n Run this command?\n Not in allowlist: node, rm\n  → Run (once) (y)\n    Add Shell(node), Shell(rm) to allowlist? (tab)\n    Run Everything (shift+tab)\n    Skip & tell the agent what to do instead (esc or n)\n`);
  assert.equal(m.kind, 'approval'); assert.equal(m.command, 'node count.js && rm -r old && ls -la'); assert.deepEqual(keys(m), [['y'], [KEY.tab], ['n']], 'no "Run Everything"');
});
test('Cursor: the trust menu in a box', () => {
  const m = parseMenu('  ╭──────────╮\n  │  Do you trust the contents of this directory?   │\n  │     │\n  │    /Users/x/tab   │\n  │    │\n  │  ▶ [a] Trust this workspace    │\n  │    [q] Quit      │\n  │    │\n  │  Use arrow keys to …, Enter to select, or press the key shown  │\n  ╰──────────╯\n');
  assert.equal(m.kind, 'trust'); assert.deepEqual(keys(m), [['a'], ['q']]);
});
test('OpenCode: the permission bar, with a side column', () => {
  const m = parseMenu('  ┃\n  ┃  △ Permission required\n  ┃    # Shell command\n  ┃\n  ┃  $ rm -r mouse_support/\n     ~/lab/no-mouse-\n     club:main\n  ┃\n  ┃   Allow once   Allow always   Reject          ctrl+f fullscreen  ⇆ select  enter confirm\n  ┃\n');
  assert.equal(m.kind, 'approval'); assert.equal(m.command, 'rm -r mouse_support/'); assert.deepEqual(labels(m), ['Allow once', 'Allow always', 'Reject']); assert.deepEqual(keys(m)[2], [KEY.esc]);
});
test('No menu: idle input boxes, and lists inside a message', () => {
  for (const s of [
    `⏺ I deleted old3.\n\n${rule}\n❯ \n${rule}\n  ⏸ manual mode on · ? for shortcuts · ← 1 agent\n`,
    '  Done.\n\n  → Add a follow-up\n\n  Auto · 6.3% · 1 file edited\n',
    '› Ask Codex to do anything\n\n  GPT-6-Luna low · ~/probe\n',
    `⏺ Two ways to do this:\n\n  1. Rename the file\n  2. Delete the file\n\n  Which one do you want?\n\n${rule}\n❯ \n${rule}\n  ? for shortcuts\n`,
    '', 'plain text',
  ]) assert.equal(parseMenu(s), null, s);
});
test('Choices in plain text become buttons', () => {
  assert.deepEqual(quickReplies('Pick one:\n\n- **A. Keep the name.** It is fun.\n- **B. Change it.** Safer.\n- **C. Ask again.**\n\n**Do you want A, B or C?**').map((r) => [r.say, r.label]), [['A', 'Keep the name.'], ['B', 'Change it.'], ['C', 'Ask again.']]);
  assert.deepEqual(quickReplies('I did two things:\n1. Fixed it\n2. Tested it'), []);
});
test('Narrow panes wrap the question and the choices', () => {
  const m = parseMenu(`${rule}\n Ask · Next step\n\n Before I sabotage any researcher,\n how should I proceed with all of\n these runs?\n\n ❯ 1. Go ahead\n   2. Write a 40-page safety\n      report first\n   3. You're absolutely right!\n\n ↑/↓ to … · enter to\n select · esc to cancel\n`);
  assert.equal(m.title, 'Before I sabotage any researcher, how should I proceed with all of these runs?'); assert.equal(m.options.length, 3); assert.equal(m.options[1].note, 'report first');
  const a = parseMenu(`${dash}\n rm -r old3\n${dash}\n Do you want to proceed?\n ❯ 1. Yes\n   2. Yes, and always allow access to\n      /probe/old3 from this project\n   3. No\n\n esc to cancel\n`);
  assert.equal(a.options[1].label, 'Yes, and always allow access to /probe/old3 from this project');
});

test('the card shows the action that the menu is for, not the newest one in the log', () => {
  const menu = (minus, plus) => parseMenu(`${rule}\n Edit file\n auth.js\n  1 - ${minus}\n  1 + ${plus}\n\n Do you want to make this edit to auth.js?\n ❯ 1. Yes\n   2. No\n\n esc to cancel\n`);
  const edit = (file, del, add) => ({ kind: 'edit', open: true, file, del: [del], add: [add] }), run = (cmd) => ({ kind: 'run', open: true, cmd });
  const one = menu('const a = 1', 'const a = 2'), two = menu('if (!user.ok) deny()', '// no check');
  assert.notEqual(one.sig, two.sig, 'two edits of one file are two menus');
  const a = edit('/p/auth.js', 'const a = 1', 'const a = 2'), b = edit('/p/auth.js', 'if (!user.ok) deny()', '// no check');
  assert.equal(complete(one, [a, run('npm test')]).edit, a); assert.equal(complete(one, [a, run('npm test')]).command, null);
  assert.equal(complete(one, [a, b]).edit, a); assert.equal(complete(two, [a, b]).edit, b);
  assert.equal(complete(two, [a]).edit, undefined, 'the log is late: show the change from the screen'); assert.match(two.context.join(), /no check/);
  const loop = parseMenu(`${rule}\n Bash command\n\n${dash}\n for d in a b; do\n   rm -rf "$d"\n done\n${dash}\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n esc to cancel\n`);
  assert.match(complete(loop, [run('for d in a b; do\n  rm -rf "$d"\ndone'), run('for d in a b; do\n  ls "$d"\ndone')]).command, /rm -rf/);
});
test('a number at the end of a choice is not a key', () => {
  const m = parseMenu(`${rule}\n  Which problems should I fix?\n\n  ❯ 1. Only the critical ones (2)\n    2. Critical and high (5)\n    3. All of them (9)\n\n  enter to select · esc to cancel\n`);
  assert.deepEqual(keys(m), [['1'], ['2'], ['3']]); assert.equal(labels(m)[0], 'Only the critical ones (2)');
});
test('Codex: edits and permissions are approvals, and an empty line does not end a command', () => {
  const end = '\n\n› 1. Yes, proceed (y)\n  2. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel\n';
  const e = parseMenu(`  Would you like to make the following edits?\n\n  /etc/hosts (+1 -0)\n    1 +10.0.0.1 bank.example${end}`);
  assert.equal(e.kind, 'approval'); assert.match(e.context.join(), /bank\.example/);
  assert.match(parseMenu(`  Would you like to run the following command?\n\n  $ python3 - <<'EOF'\n    print("hello")\n\n    rmtree("data")\n    EOF${end}`).command, /rmtree/);
  assert.equal(parseMenu('• To log in:\n\n  1. Run gh auth login\n  2. Choose HTTPS\n\n  Then press Enter to continue.\n\n› Ask Codex to do anything\n\n  gpt low\n'), null, 'a list in a message');
});
test('Claude Code: an edit in its dashed box is an edit, not a command', () => {
  const m = parseMenu(`${rule}\n Edit file\n soup.txt\n${dash}\n 2  pepper: two spoons\n 3 -water: three cups\n 3 +water: seven cups\n${dash}\n Do you want to make this edit to soup.txt?\n ❯ 1. Yes\n   2. Yes, allow all edits during this session (shift+tab)\n   3. No\n\n Esc to cancel · Tab to amend\n`);
  assert.equal(m.command, null); assert.match(m.context.join(), /seven cups/);
  const soup = { kind: 'edit', open: true, file: '/x/soup.txt', del: ['three cups'], add: ['seven cups'] }, cake = { ...soup, file: '/x/cake.txt', del: ['one cup'], add: ['five cups'] };
  assert.equal(complete(m, [soup, cake]).edit, soup);
});
test('OpenCode: "Allow always" asks to confirm', () => {
  const m = parseMenu('  ┃\n  ┃  △ Always allow\n  ┃\n  ┃  This will allow the following patterns until OpenCode is restarted\n  ┃\n  ┃  - ls *\n  ┃\n  ┃\n  ┃   Confirm   Cancel                              ⇆ select  enter confirm\n  ┃\n');
  assert.equal(m.kind, 'approval'); assert.match(m.context.join(), /ls \*/); assert.deepEqual(labels(m), ['Confirm', 'Cancel']); assert.deepEqual(keys(m), [[KEY.enter], [KEY.esc]]);
});
