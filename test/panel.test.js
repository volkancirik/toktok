// The screens in windows.json come from real sessions in December 2026: Claude Code 2.1.358, Codex 0.180.0, Antigravity 1.6.4, Grok Build 1.0.116, Cursor 2026.12.23 and OpenCode 1.18.29. The numbers and names of the account are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Collector, inputText } from '../src/collector.js';
import { commandsOf } from '../src/commands.js';
import { clean } from '../src/config.js';
import { parsePanel, printed } from '../src/panel.js';
import { parseMenu } from '../src/screen.js';
import { find } from '../public/suggest.js';

const W = JSON.parse(readFileSync(new URL('./windows.json', import.meta.url), 'utf8')), open = (k, before = k) => parsePanel(W[k], W[`${before}.after`]);

test('each agent: the window of /usage, its text and its keys', () => {
  const see = (k, title, keys, words, not) => { const p = open(k); assert.ok(p, k); assert.equal(parseMenu(W[k]), null, `${k} is not a menu`); assert.equal(p.title, title); assert.deepEqual(p.keys, keys, k); for (const w of words) assert.ok(p.text.includes(w), `${k}: ${w}`); for (const w of not) assert.ok(!p.text.includes(w), `${k} must not have: ${w}`); assert.equal(p.asks, false); };
  see('claude', 'Settings', ['left', 'right', 'esc'], ['Current week (all models)', '42% used', 'Usage credits'], ['esc to close', '▔▔▔', '/context', '⠉⠒']);
  see('agy-usage', 'Models & Quota', ['up', 'down', 'pageUp', 'pageDown', 'esc'], ['Weekly Limit Remaining', '42.50%', '(1–32 of 35 lines)'], ['esc Close', 'auto · Gemini', '────']);
  see('codex-status', 'Session status', ['left', 'right', 'up', 'down', 'esc'], ['5h limit:', '100% left'], ['OpenAI Codex', 'esc close']);
  see('cursor-usage', 'Usage • Free', ['esc'], ['Included        7% used', 'On-demand usage is off'], ['Cursor Agent', 'Esc to close']);
  see('grok-context', 'Context usage', ['tab', 'up', 'down', 'esc'], ['System prompt', 'Free'], ['│', 'Esc close', '[Dashboard]']);
  see('opencode-status', 'Status', ['esc'], ['No MCP Servers', 'No Plugins'], ['Ask anything', '┃', 'esc']);
});
test('a window with a list also gets Enter and the arrows', () => {
  assert.deepEqual(parsePanel(W['codex-usage']).keys, ['up', 'down', 'enter', 'esc']); assert.deepEqual(parsePanel(W['opencode-models']).keys, ['up', 'down', 'enter', 'esc']); assert.match(parsePanel(W['opencode-models']).text, /Big Pickle/);
});
test('a screen without a window has no window', () => {
  for (const [k, s] of Object.entries(W)) if (k.endsWith('.after')) assert.equal(parsePanel(s), null, k);
  assert.equal(parsePanel('> fix it\n\n  Thinking\n────────────────────────\n>\n────────────────────────\nesc to cancel                              auto · Gemini Neon · high'), null, 'Antigravity works');
  assert.equal(parsePanel('● Press esc to close the window, then try again.\n\n────────────────────────\n❯ \n────────────────────────\n  ? for shortcuts'), null, 'the agent only talks about a window');
});
test('the list of commands under the input line is not a menu, so TokTok may press Enter', () => {
  assert.equal(parseMenu('──────────────────────\n> /usage\n──────────────────────\n> /usage                 View model quota usage\n  /check-usage           Reports the current plan usage\n\n  ↑/↓ Navigate · enter Select · tab Complete\nesc to cancel                      auto · Gemini Neon · high'), null, 'Antigravity');
  assert.equal(parseMenu('  Your 2026 Codex Recap\n\n› Watch now\n  Don’t ask again for 2026\n\n  ↑↓ choose · enter select · esc dismiss · type to continue\n\n──────────────────────\n› Ask Codex to do anything\n──────────────────────\n  ? for shortcuts'), null, 'a banner of Codex');
  assert.equal(inputText('        ┃ /status     View status                  ┃\n        ┃\n        ┃  /status\n        ┃\n        ┃  Build · GLM-5.3-Flash\n        ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀'), '/status', 'OpenCode');
});
test('what a command printed: only the new lines, also the second time', () => {
  const box = '\n──────────────────────\n› Ask Codex to do anything\n──────────────────────\n  ? for shortcuts', one = `old answer${box}`, two = `old answer\n\n/mcp\n\n  MCP tools\n\n  • docs: connected (4 tools)${box}`;
  assert.equal(printed(one, two, '/mcp'), 'MCP tools\n\n• docs: connected (4 tools)');
  assert.equal(printed(two, two.replace(box, `\n\n/mcp\n\n  MCP tools\n\n  • docs: connected (4 tools)${box}`), '/mcp'), 'MCP tools\n\n• docs: connected (4 tools)');
  assert.equal(printed('a long line that the agent draws again with a new width\n❯', 'a long line that the agent\ndraws again with a new width\n✓ Compact mode: On\n❯', '/compact-mode'), '✓ Compact mode: On');
});

// A fake terminal that shows a window after Enter and closes it after Esc.
function agent({ busy = false, asks = false } = {}) {
  const typed = [], plain = 'answer\n──────────────────────\n❯ \n──────────────────────\n  ? for shortcuts', shown = `answer\n▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔\n  Usage\n\n  42% used\n\n  ←/→ to switch · esc to ${asks ? 'cancel' : 'close'}`;
  const c = new Collector({ getConfig: () => clean(), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [] }), proc = { pid: 1, tty: '/dev/ttys999', started: 0, cwd: '/x' }, tab = { id: 't', tty: proc.tty, name: 'x', cols: 80, rows: 24, screen: plain }, steps = [{ kind: 'user', text: 'do it', t: 1 }, { kind: 'say', text: 'answer', t: 2 }];
  const type = async (id, t) => { typed.push(t); if (t === '\x1b') tab.screen = plain; else if (t === '\r') tab.screen = /❯ \/usage/.test(tab.screen) ? shown : plain; else if (t[0] !== '\x1b') tab.screen = plain.replace('❯ ', `❯ ${t}`); };
  tab.terminal = { label: 'fake', list: async () => [{ ...tab }], write: type, paste: type };
  const a = { key: 'k', kind: 'claude', proc, tab, steps, changedAt: 2, id: 'i', log: { refresh: () => ({ id: 'i', steps, busy, since: 2, waiting: /Usage/.test(tab.screen) ? 'dialog open' : null }) } };
  c.agents.set('k', a); c.processes = async () => new Map([[proc.tty, proc]]); return { c, typed, tab, shown, steps, view: () => c.publish().agents[0] };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('/usage: the window is on the page, the keys work, and the next message closes it first', async () => {
  const { c, typed, view } = agent(); await c.say('k', '/usage'); await wait(900); let v = view();
  assert.equal(v.panel.title, 'Usage'); assert.deepEqual([v.needsTerminal, v.group], [false, 'done'], 'a window asks nothing'); assert.deepEqual([v.steps.at(-1).kind, v.steps.at(-1).cmd, v.steps.at(-1).text], ['screen', '/usage', v.panel.text]);
  typed.length = 0; await c.panel('k', 'right'); assert.deepEqual(typed, ['\x1b[C']);
  typed.length = 0; await c.say('k', 'go on'); assert.deepEqual(typed, ['\x1b', 'go on', '\r']); await wait(700); v = view(); assert.equal(v.panel, null); assert.equal(v.steps.at(-1).cmd, '/usage', 'the answer stays in Chat');
  typed.length = 0; await assert.rejects(c.panel('k', 'esc'), { code: 'gone' }); assert.deepEqual(typed, [], 'Esc without a window could stop the agent'); assert.throws(() => c.panel('k', 'ctrlC'), { code: 'key' });
});
test('a window that you opened in the terminal and that can ask something stays open', async () => {
  const { c, typed, tab, shown } = agent({ asks: true }); tab.screen = shown; await assert.rejects(c.say('k', 'go on'), { code: 'window' }); assert.deepEqual(typed, []);
});
test('a menu that opens when the window closes gets no second Esc', async () => {
  const { c, typed, tab, shown } = agent(); tab.screen = shown; const write = tab.terminal.write;
  tab.terminal.write = async (id, t) => { await write(id, t); tab.screen = '────────────────────────\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n esc to cancel\n'; };
  await assert.rejects(c.say('k', 'go on'), { code: 'menu' }); assert.deepEqual(typed, ['\x1b']);
});
test('a skill is a message in the log, so Chat shows it once', async () => {
  const { c, steps, view } = agent(); await c.say('k', '/review-plan now'); steps.push({ kind: 'user', text: '/review-plan now', t: 3 }); await wait(600); assert.deepEqual(view().steps.map((s) => s.text), ['do it', 'answer', '/review-plan now']);
});

test('suggestions: own commands and skills, and the best name first', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-skills-')), put = (n, t) => { mkdirSync(path.join(dir, '.claude/skills', n), { recursive: true }); writeFileSync(path.join(dir, '.claude/skills', n, 'SKILL.md'), t); };
  put('bake', '---\nname: bake-bread\ndescription: >\n  Bakes bread\n  in two steps\n---\nText'); put('secret', '---\nname: secret\nuser-invocable: false\n---\n'); mkdirSync(path.join(dir, '.claude/commands/shop'), { recursive: true }); writeFileSync(path.join(dir, '.claude/commands/shop/open.md'), 'Open it'); mkdirSync(path.join(dir, 'src'));
  const all = commandsOf('claude', path.join(dir, 'src'), [{ name: 'morning', text: 'From the log' }]), get = (n) => all.find((c) => c.name === n);
  assert.deepEqual(get('/bake-bread'), { name: '/bake-bread', text: 'Bakes bread in two steps', skill: true }); assert.equal(get('/secret'), undefined); assert.ok(get('/shop:open')); assert.equal(get('/morning').text, 'From the log'); assert.ok(get('/usage'));
  assert.equal(find(all, '/us')[0].name, '/usage'); assert.equal(find(all, '/bread')[0].name, '/bake-bread'); assert.equal(find(all, '/')[0].name, '/usage'); assert.deepEqual(find(all, '/qqqq'), []);
  assert.ok(commandsOf('codex', dir).some((c) => c.name === '/status'), 'Codex');
});
