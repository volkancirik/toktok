import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js'), { clearFiles, clearNotes, fileOf, photoOf, saveFile, savePhoto } = await import('../src/photos.js'), { KINDS } = await import('../src/kinds.js');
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
test('any other file: the agent gets its path after your words', async () => {
  const { c, typed } = agent(mark), pdf = { name: 'My report (1).pdf', data: Buffer.from('%PDF-1').toString('base64') }; await c.say('k', 'Read this', null, null, pdf); const [, file] = typed[0].match(/^Read this\n\nFile: (\/.+)$/); assert.equal(readFileSync(file, 'utf8'), '%PDF-1'); assert.equal(path.basename(file), 'My-report-1-.pdf'); assert.equal(statSync(file).mode & 0o777, 0o600); assert.equal(statSync(path.dirname(file)).mode & 0o777, 0o700); assert.equal(typed.at(-1), '\r');
  await c.say('k', '', null, null, pdf); assert.match(typed.at(-2), /^Look at this file\.\n\nFile: /); await assert.rejects(async () => c.say('k', 'x', null, null, { name: 'a', data: '' }), { code: 'file' }); await assert.rejects(async () => c.say('k', 'x', null, null, { name: 'a' }), { code: 'file' });
});
test('the name of a file can do no harm, and a file stays for a week', () => {
  const name = (n) => fileOf({ name: n, data: 'eA==' })?.name; assert.deepEqual(['../../.ssh/config', '.env', '-rf', 'a\nb\x1b[A.txt', 'Rechnung für Şule.docx', 'C:\\x\\y.log', '...', `${'a'.repeat(300)}.tar.gz`, '$(rm -r x)`y`.sh'].map(name), ['config', 'env', 'rf', 'a-b-A.txt', 'Rechnung-für-Şule.docx', 'y.log', 'file', `${'a'.repeat(60)}.gz`, 'rm--r-x-y-.sh']);
  assert.equal(fileOf({ name: 'x', data: Buffer.alloc(1e7 + 1).toString('base64') }), null); assert.equal(fileOf({ name: 5, data: 'eA==' }), null);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), old = saveFile(fileOf({ name: 'x.txt', data: 'eA==' }), dir, Date.now() - 8 * 864e5), young = saveFile(fileOf({ name: 'x.txt', data: 'eA==' }), dir); assert.deepEqual([existsSync(old), existsSync(young)], [false, true]); clearFiles(dir, Date.now() + 8 * 864e5); assert.equal(existsSync(young), false);
});
test('agents show a picture in different ways', async () => {
  for (const show of [(tab) => { tab.line += '[Image 1]'; }, (tab) => { tab.more = '  ▸ 📎 1 media attached (file, 54 KB, image/png)'; }, (tab, f) => { tab.line += f; }]) { const { c, typed } = agent(show); await c.say('k', 'Look', data); assert.equal(typed.at(-1), '\r'); }
});
test('a picture never goes out with a text that you did not send', async () => {
  const a = agent(mark, { line: 'half a thought ' }); await assert.rejects(a.c.say('k', 'Look', data), { code: 'draft' }); assert.ok(!a.typed.includes('\r'));
  const b = agent(mark, { line: '[Image #1] ' }); await assert.rejects(b.c.say('k', 'Look', data), { code: 'draft' }); assert.deepEqual(b.typed, []);
  const g = agent(mark, { kind: 'grok' }); g.tab.screen += '\n  ▸ 📎 1 media attached (file, 54 KB, image/png)'; await assert.rejects(g.c.say('k', 'only words'), { code: 'draft' }); assert.deepEqual(g.typed, [], 'a picture that waits does not go out with other words');
});
test('each picture belongs to one message, also with the same words', () => {
  const { c } = agent(mark), a = c.agents.get('k'), T = Date.now(), user = (text, t) => ({ kind: 'user', text, t }), see = (...steps) => { a.log.refresh = () => ({ id: 'i', steps, busy: false, since: 2 }); a.steps = steps; return c.publish().agents[0].steps.map((s) => [s.text, a.steps[steps.indexOf(steps.find((x) => x.t === s.t && x.text === s.text))]?.picFile ?? null]); };
  const note = (file, t, text = 'Continue') => ({ file, text, t }); c.state.photos = { i: [note('/p/1.jpg', T)], k: [note('/p/1.jpg', T)] };
  assert.deepEqual(see(user('Continue', T - 4000), user('[Image #1] Continue', T + 50), user('Continue', T + 9000), user('Continue with the login page', T + 9900)), [['Continue', null], ['Continue', '/p/1.jpg'], ['Continue', null], ['Continue with the login page', null]]);
  assert.deepEqual(see(user('Continue', T + 9000)), [['Continue', null]], 'also after the message with the picture is out of the log');
  c.state.photos = { i: [note('/p/1.jpg', T, 'Look at this picture.'), note('/p/2.jpg', T + 10, 'Look at this picture.')] }; const same = [user('/p/1.jpg Look at this picture.', T + 99), user('/p/2.jpg Look at this picture.', T + 99)]; c.publish(); a.steps = same; a.log.refresh = () => ({ id: 'i', steps: same, busy: false, since: 2 }); c.publish(); assert.deepEqual(same.map((s) => [s.picFile, s.text]), [['/p/1.jpg', 'Look at this picture.'], ['/p/2.jpg', 'Look at this picture.']], 'a log without a time for each message');
  const cur = agent(mark, { kind: 'cursor' }).c, one = [user('/p/3.jpg Hello', T + 9000)]; cur.state.photos = { i: [{ ...note('/p/3.jpg', T, 'Hello'), at: T + 50 }] }; Object.assign(cur.agents.get('k'), { steps: one, log: { refresh: () => ({ id: 'i', steps: one, busy: false, since: 2 }) } }); cur.publish(); assert.deepEqual([one[0].picFile, one[0].text], ['/p/3.jpg', 'Hello'], 'Cursor gives its messages other times after a new start of TokTok');
});
test('Cursor: a message with a picture that still stands in the input line', () => {
  const { unsent } = KINDS.cursor, f = '/Users/me/.toktok/photos/photo-1-abcdef01.jpg'; for (const l of ['Look at this', '[Image #1] Look at this', '[Image 1]', `${f} Look at this`, f.slice(0, 40)]) assert.equal(unsent(`x\n → ${l}`, 'Look at this', f), true, l);
  for (const l of ['Add a follow-up', 'other words']) assert.equal(unsent(`x\n → ${l}`, 'Look at this', f), false, l); assert.equal(unsent('x\n → [Image #1]', 'Look at this'), false);
});
test('TokTok takes only a JPEG of a normal size, and keeps it for a week', async () => {
  assert.ok(photoOf(data)); for (const bad of ['', 'aGVsbG8=', Buffer.from('<svg onload=alert(1)>'.repeat(20)).toString('base64'), Buffer.concat([jpeg, Buffer.alloc(4e6)]).toString('base64'), {}, 5]) assert.equal(photoOf(bad), null);
  const { c, typed } = agent(mark); assert.throws(() => c.say('k', 'Look', 'aGVsbG8='), { code: 'photo' }); assert.deepEqual(typed, []);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), DAY = 86400000, now = Date.now(); writeFileSync(path.join(dir, 'mine.jpg'), 'x');
  const old = savePhoto(jpeg, dir, now - 8 * DAY), young = savePhoto(jpeg, dir, now - 6 * DAY); savePhoto(jpeg, dir, now); assert.deepEqual([existsSync(old), existsSync(young), readdirSync(dir).length], [false, true, 3], 'other files stay');
  const notes = { a: [{ t: now - 8 * DAY }], b: [{ t: now - 8 * DAY }, { t: now }] }; assert.equal(clearNotes(notes, now), true); assert.deepEqual(notes, { b: [{ t: now }] }); assert.equal(clearNotes(notes, now), false);
  assert.deepEqual([clean({ savedReplies: ['ok', 'x'.repeat(900)] }).savedReplies.map((x) => x.length), clean({ hideFolders: [`/${'x'.repeat(900)}`] }).hideFolders[0].length], [[2, 500], 901], 'one long line does not delete the others');
});
