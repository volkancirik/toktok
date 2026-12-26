import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { picture } from '../src/facts.js';
import CursorLog from '../src/logs/cursor.js';

// Cursor writes no times. A step can be much older than the moment TokTok reads it.
test('a picture that a slow Cursor command made shows on the card, an old picture does not', () => {
  const cwd = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'toktok-'))), chat = path.join(cwd, '.cursor/chats/a/b'), file = path.join(chat, 'store.db'), ago = (f, s) => { writeFileSync(path.join(cwd, f), 'x'); utimesSync(path.join(cwd, f), Date.now() / 1000 - s, Date.now() / 1000 - s); };
  mkdirSync(chat, { recursive: true }); writeFileSync(path.join(chat, 'meta.json'), JSON.stringify({ createdAtMs: Date.now() - 60000, updatedAtMs: Date.now() - 30000 }));
  const db = new DatabaseSync(file); db.exec('create table blobs (id text, data blob)'); const add = (m) => db.prepare('insert into blobs values (?, ?)').run('x', Buffer.from(JSON.stringify(m)));
  const shoot = (id, name) => { add({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'Shell', args: { command: `shoot ${name}` } }] }); add({ role: 'tool', content: [{ toolCallId: id, result: 'Exit code: 0\n```\nok\n```' }] }); };
  add({ role: 'user', content: '<user_query>Make a picture</user_query>' });
  const log = new CursorLog({ files: [file] }), seen = () => { const s = log.refresh().steps.findLast((x) => x.kind === 'run'), p = picture(s, cwd); return p && path.basename(p); };
  log.refresh(); ago('slow.png', 12); ago('old.png', 300);
  shoot('1', 'slow.png'); assert.equal(seen(), 'slow.png');
  shoot('2', 'old.png'); assert.equal(seen(), null);
  const late = new CursorLog({ files: [file] }), all = late.refresh().steps.filter((x) => x.kind === 'run').map((s) => Boolean(picture(s, cwd)));   // TokTok starts after the work is done
  assert.deepEqual(all, [true, false]); db.close();
});
