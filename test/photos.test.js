import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js'), { photoOf, savePhoto } = await import('../src/photos.js');
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]), data = jpeg.toString('base64');

// A fake agent. show: how its input line shows the path of a picture.
function agent(show, { line = '', kind = 'claude' } = {}) {
  const typed = [], draw = () => { tab.screen = `answer\n${tab.more ?? ''}\n──────────────────────\n❯ ${tab.line}\n──────────────────────\n  ? for shortcuts`; }, steps = [];
  const proc = { pid: 1, tty: '/dev/ttys999', started: 0, cwd: '/x' }, tab = { id: 't', tty: proc.tty, name: 'x', cols: 80, rows: 24, line };
  const paste = async (id, t) => { typed.push(t); if (path.isAbsolute(t)) show(tab, t); else tab.line += t; draw(); };
  tab.terminal = { label: 'fake', list: async () => [{ ...tab }], paste, write: async (id, t) => { typed.push(t); if (t === '\r') { steps.push({ kind: 'user', text: tab.line.trim(), t: Date.now() }); tab.line = ''; tab.more = ''; } else tab.line += t; draw(); } };
  draw(); const c = new Collector({ getConfig: () => clean(), state: { seen: {}, snoozed: {}, pins: [], hearts: {} }, save() {}, terminals: [] });
  c.agents.set('k', { key: 'k', kind, proc, tab, steps, changedAt: 2, id: 'i', log: { refresh: () => ({ id: 'i', steps, busy: false, since: 2 }) } }); c.processes = async () => new Map([[proc.tty, proc]]);
  return { c, typed, tab, view: () => c.publish().agents[0].steps };
}
const mark = (tab) => { tab.line += '[Image #1]'; };

test('a picture: first its path, then the words, and the page can show it', async () => {
  const { c, typed, view } = agent(mark); await c.say('k', 'What is wrong here?', data);
  assert.equal(typed.length, 3); assert.deepEqual(readFileSync(typed[0]), jpeg); assert.equal(statSync(typed[0]).mode & 0o777, 0o600); assert.deepEqual(typed.slice(1), [' What is wrong here?', '\r']);
  const s = view().at(-1); assert.deepEqual([s.text, s.photo, s.pic, s.picFile], ['What is wrong here?', true, undefined, undefined], 'the path stays on this computer'); assert.equal(c.agents.get('k').steps.at(-1).picFile, typed[0]);
  await c.say('k', '', data); assert.equal(typed[4], ' Look at this picture.'); await c.say('k', 'and now without', null); await new Promise((ok) => setTimeout(ok, 700)); const all = view(); assert.deepEqual(all.map((x) => Boolean(x.photo)), [true, true, false]);
  await c.say('k', '/usage of this?', data); assert.equal(typed.at(-2), ' /usage of this?', 'with a picture, this is no command');
});
test('agents show a picture in different ways', async () => {
  for (const show of [(tab) => { tab.line += '[Image 1]'; }, (tab) => { tab.more = '  ▸ 📎 1 media attached (file, 54 KB, image/png)'; }, (tab, f) => { tab.line += f; }]) { const { c, typed } = agent(show); await c.say('k', 'Look', data); assert.equal(typed.at(-1), '\r'); }
});
test('a picture never goes out with a text that you did not send', async () => {
  const a = agent(mark, { line: 'half a thought ' }); await assert.rejects(a.c.say('k', 'Look', data), { code: 'draft' }); assert.ok(!a.typed.includes('\r'));
  const b = agent(mark, { line: '[Image #1] ' }); await assert.rejects(b.c.say('k', 'Look', data), { code: 'draft' }); assert.deepEqual(b.typed, []);
});
test('TokTok takes only a JPEG of a normal size, and keeps it for a week', async () => {
  assert.ok(photoOf(data)); for (const bad of ['', 'aGVsbG8=', Buffer.from('<svg onload=alert(1)>'.repeat(20)).toString('base64'), Buffer.concat([jpeg, Buffer.alloc(4e6)]).toString('base64'), {}, 5]) assert.equal(photoOf(bad), null);
  const { c, typed } = agent(mark); assert.throws(() => c.say('k', 'Look', 'aGVsbG8='), { code: 'photo' }); assert.deepEqual(typed, []);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), DAY = 86400000, now = Date.now(); writeFileSync(path.join(dir, 'mine.jpg'), 'x');
  const old = savePhoto(jpeg, dir, now - 8 * DAY), young = savePhoto(jpeg, dir, now - 6 * DAY); savePhoto(jpeg, dir, now); assert.deepEqual([existsSync(old), existsSync(young), readdirSync(dir).length], [false, true, 3], 'other files stay');
});
