import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';

// Each agent keeps its chats in its own place and form. Here all of them are in one empty home folder.
const home = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), at = (...p) => path.join(home, ...p), put = (f, t) => { mkdirSync(path.dirname(at(f)), { recursive: true }); writeFileSync(at(f), t); return at(f); };
Object.assign(process.env, { HOME: home, TOKTOK_HOME: at('own'), CLAUDE_CONFIG_DIR: at('claude'), CODEX_HOME: at('codex'), GROK_HOME: at('grok'), XDG_DATA_HOME: at('share') });
const { Collector } = await import('../src/collector.js'), { clean } = await import('../src/config.js'), { fold, part, rough, scan, search, wordsOf } = await import('../src/history.js');
const db = (f, ...sql) => { mkdirSync(path.dirname(at(f)), { recursive: true }); const d = new DatabaseSync(at(f)); for (const [s, ...a] of sql) d.prepare(s).run(...a); d.close(); }, lines = (...l) => `${l.map((x) => JSON.stringify(x)).join('\n')}\n`, T = '2026-11-02T10:00:00Z';
const claude = (id, cwd, ...said) => put(`claude/projects/${cwd.replace(/\W/g, '-')}/${id}.jsonl`, lines({ type: 'mode', cwd, sessionId: id }, ...said.map(([type, text]) => ({ type, cwd, timestamp: T, message: { content: type === 'user' ? text : [{ type: 'text', text }] } })), { type: 'ai-title', aiTitle: `Title of ${id}` }));
claude('c1', '/work/shop', ['user', 'Which color fits the "Şeker" page?'], ['assistant', 'A warm yellow.\nIt is easy to read.'], ['user', '<system-reminder>yellow secret</system-reminder>']);
claude('c2', '/work/hidden', ['user', 'A yellow door']); claude('c3', '/work/shop', ['user', 'Nothing here']);
utimesSync(at('claude/projects/-work-shop/c1.jsonl'), 1000, 1000);
put('codex/sessions/r1.jsonl', lines({ type: 'session_meta', payload: { cwd: '/work/snake' } }, { type: 'event_msg', timestamp: T, payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ text: 'The yellow snake is ready' }] } } }, { type: 'event_msg', timestamp: T, payload: { type: 'item_completed', item: { type: 'CommandExecution', command: 'echo yellow', aggregated_output: '' } } }));
db('codex/state_5.sqlite', ['create table threads (id, title, cwd, rollout_path, updated_at, archived)'], ['insert into threads values (?,?,?,?,?,0)', 'x1', 'The snake', '/work/snake', at('codex/sessions/r1.jsonl'), 5000], ['insert into threads values (?,?,?,?,?,1)', 'x2', 'Archived', '/work/snake', at('codex/sessions/r1.jsonl'), 6000]);
put('.cursor/chats/h/u1/meta.json', JSON.stringify({ title: 'Frame', cwd: '/work/frame', updatedAtMs: 4e6 })); db('.cursor/chats/h/u1/store.db', ['create table blobs (id, data)'], ['insert into blobs values (1, ?)', Buffer.from(JSON.stringify({ role: 'user', content: '<user_query>Paint it İstanbul YELLOW</user_query>' }))], ['insert into blobs values (2, ?)', Buffer.from([0, 1, 2])]);
db('share/opencode/opencode.db', ['create table session (id, title, directory, parent_id, time_updated, time_archived)'], ['create table message (id, session_id, data)'], ['create table part (id, message_id, session_id, time_created, data)'], ["insert into session values ('o1', 'Notes', '/work/notes', null, 3000000, null)"], ['insert into message values (?,?,?)', 'm1', 'o1', JSON.stringify({ role: 'user' })], ['insert into part values (?,?,?,?,?)', 'p1', 'm1', 'o1', 2000, JSON.stringify({ type: 'text', text: 'Mark the note yellow' })]);
put(`grok/sessions/${encodeURIComponent('/work/music')}/g1/updates.jsonl`, lines(...['Now the button is yel', 'low, as you asked'].map((text) => ({ timestamp: 2000, params: { update: { sessionUpdate: 'agent_message_chunk', content: { text } } } })))); put(`grok/sessions/${encodeURIComponent('/work/music')}/g1/summary.json`, JSON.stringify({ session_summary: 'Timer' })); utimesSync(at('grok/sessions', encodeURIComponent('/work/music'), 'g1/updates.jsonl'), 2000, 2000);
put('.gemini/antigravity-cli/brain/a1/.system_generated/logs/transcript_full.jsonl', lines({ type: 'USER_INPUT', created_at: T, content: '<USER_REQUEST>\nA yellow cover\n</USER_REQUEST>' })); db('.gemini/antigravity-cli/conversation_summaries.db', ['create table conversation_summaries (conversation_id, title, workspace_uris, last_modified_time, non_top_level)'], ['insert into conversation_summaries values (?,?,?,?,0)', 'a1', 'Recipes', JSON.stringify([pathToFileURL('/work/recipes').href]), '1970-01-01T00:16:00Z']);
const make = (cfg = {}) => new Collector({ getConfig: () => clean(cfg), state: { pins: [], hearts: {}, seen: {}, snoozed: {} }, save() {} });

test('finds words in the old chats of each agent, the newest first', async () => {
  const c = make({ hideFolders: ['/work/hidden'] }), r = await c.search('Yellow'); assert.equal(r.more, false);
  assert.deepEqual(r.list.map((x) => [x.kind, x.id, x.cwd, x.title]), [['codex', 'x1', '/work/snake', 'The snake'], ['cursor', 'u1', '/work/frame', 'Frame'], ['opencode', 'o1', '/work/notes', 'Notes'], ['grok', 'g1', '/work/music', 'Timer'], ['claude', 'c1', '/work/shop', 'Title of c1'], ['antigravity', 'a1', '/work/recipes', 'Recipes']]);
  assert.deepEqual(r.list.map((x) => x.count), [1, 1, 1, 1, 1, 1], 'a command and a hidden note of the agent are no messages'); assert.equal(r.list[3].hits[0].text, 'Now the button is yellow, as you asked'); assert.equal(r.list[4].there, false);
});
test('a folder that you hide stays hidden, and all words must be in the chat', async () => {
  assert.ok((await make().search('yellow')).list.some((x) => x.id === 'c2')); const only = await make({ onlyFolders: ['/work/shop'] }).search('yellow'); assert.deepEqual(only.list.map((x) => x.id), ['c1']);
  const ids = async (q) => (await make().search(q)).list.map((x) => x.id); assert.deepEqual(await ids('yellow color'), ['c1'], 'in two messages'); assert.deepEqual(await ids('yellow blue'), []); assert.deepEqual(await ids('"şeker"'), ['c1'], 'a quote mark and a letter that English does not have'); assert.deepEqual(await ids('istanbul'), ['u1']); assert.deepEqual(await ids('secret'), []); for (const q of ['', ' ', 'y', null]) assert.deepEqual(await ids(q), []);
});
test('an open agent keeps its card, and a new search ends the old one', async () => {
  const c = make(); c.agents.set('codex-1', { id: 'x1', key: 'codex-1' }); const [a, b] = await Promise.all([c.search('yellow'), c.search('snake')]); assert.equal(a.more, true); assert.ok(a.list.length < 6); assert.deepEqual(b.list.map((x) => [x.id, x.key]), [['x1', 'codex-1']]);
});
test('a large log: a line can be longer than one piece, and a line of a picture is left out', async () => {
  const f = put('big.jsonl', `${lines({ a: 'one yellow' })}${JSON.stringify({ a: 'x'.repeat(5e6), b: 'yellow' })}\n${JSON.stringify({ a: 'yellow'.repeat(4e6) })}\n${lines({ a: 'two yellow' })}{"a":"yellow, not ready`), got = []; for await (const r of scan(f, ['yellow'])) got.push(r.a.length); assert.deepEqual(got, [10, 5e6, 10]);
});
test('the time is short: the answer says that there is more', async () => { const Log = { old: () => [{ id: '1', t: 1, cwd: '/a', title: 'a' }], found: async () => [{ kind: 'say', text: 'yellow' }] }, opts = { kinds: [['claude', Log]], shown: () => true }; assert.deepEqual([(await search('yellow', { ...opts, ms: -1 })).more, (await search('yellow', opts)).more, (await search('yellow', { ...opts, most: 0 })).more], [true, false, true]); });
test('letters and parts', () => {
  assert.deepEqual(['ISPARTA', 'İstanbul', 'ışık'].map(fold), ['isparta', 'istanbul', 'işik']); assert.deepEqual(wordsOf('  Two  two words '), ['two', 'words']); assert.deepEqual(['şeker', 'istanbul', 'işi', 'a"bcd'].map(rough), ['eker', 'stanbul', '', 'bcd']);
  const t = part(`${'word '.repeat(60)}yellow ${'end '.repeat(200)}`, ['yellow']); assert.match(t, /^…word .*yellow end/); assert.ok(t.length <= 262);
});
