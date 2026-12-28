// Cursor's terminal agent: ~/.cursor/chats/<folder>/<chat>/store.db. Records have no times, so TokTok notes when it first sees them.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { query, release } from './sqlite.js';
import { rough } from '../history.js';
import * as F from '../facts.js';

const CHATS = path.join(os.homedir(), '.cursor', 'chats');
const meta = (dir) => { try { return JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { return {}; } };

export default class CursorLog {
  static resume = (id) => ['cursor-agent', '--resume', id];
  static start = (prompt) => ['cursor-agent', ...(prompt ? [prompt] : [])];
  static openFile = /\.cursor\/chats\/.*\/store\.db$/;

  constructor(proc) { this.proc = proc; this.reset(); }
  reset() { this.steps = []; this.calls = new Map(); this.row = 0; this.fresh = true; }

  refresh() {
    const file = this.proc.files.find((f) => CursorLog.openFile.test(f));
    if (file && file !== this.file) { if (this.file) release(this.file); this.reset(); this.file = file; this.id = path.basename(path.dirname(file)); }
    if (!this.file) return { steps: [] };
    const m = meta(path.dirname(this.file)), now = this.fresh ? m.updatedAtMs || Date.now() : Date.now(); this.born = m.createdAtMs || 0;
    for (const r of query(this.file, 'select rowid r, data from blobs where rowid > ? order by rowid', this.row)) {
      this.row = r.r;
      if (r.data[0] === 123) { try { this.#add(JSON.parse(Buffer.from(r.data).toString('utf8')), now); } catch { /* not a message */ } }
    }
    this.fresh = false;
    if (this.steps.length > 240) this.dropped = (this.dropped || 0) + this.steps.splice(0, this.steps.length - 240).length;
    return { id: this.id, title: m.title, model: this.model || 'auto', tokens: null, steps: this.steps, busy: null, since: null };
  }

  #add(m, t) {
    const parts = Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }];
    if (m.role === 'user') {
      const q = parts.map((p) => p.text || '').join('\n').match(/<user_query>\s*([\s\S]*?)\s*<\/user_query>/)?.[1];
      if (q) this.steps.push(F.user(q, { t }));
    }
    if (m.role === 'assistant') for (const p of parts) {
      if (p.type === 'text' && p.text?.trim()) this.steps.push(F.say(p.text, { t }));
      if (p.type === 'tool-call') { const s = this.#tool(p.toolName, p.args || p.input || {}, t); this.calls.set(p.toolCallId, s); this.steps.push(s); }
    }
    if (m.role === 'tool') for (const p of parts) {
      const s = this.calls.get(p.toolCallId);
      if (!s) continue;
      s.open = false; s.end = t;
      const out = typeof p.result === 'string' ? p.result : JSON.stringify(p.result ?? '');
      if (s.kind === 'run') F.finishRun(s, out.match(/```\n?([\s\S]*?)\n?```/)?.[1] ?? out, out.match(/^Exit code: (\d+)/)?.[1]);
    }
  }

  #tool(name, i, t) {
    // The step can be older than the moment TokTok reads it, but not older than the step before it.
    const x = { t, open: true, from: this.fresh ? this.born : this.steps.at(-1)?.t };
    if (name === 'Shell') return F.run(i.command, { ...x, about: i.description });
    if (name === 'Write') return F.edit(i.path, '', i.contents, x);
    if (name === 'StrReplace' || name === 'Edit') return F.edit(i.path, i.old_string, i.new_string, x);
    if (name === 'ApplyPatch') return F.editFromDiff(String(i.patch || i.input || '').match(/\*\*\* (?:Add|Update) File: (.+)/)?.[1] || 'patch', String(i.patch || i.input || '').replace(/^\*\*\*.*$/gm, ''), x);
    return F.look(`${name} ${i.path || i.pattern || i.query || i.url || ''}`.trim(), x);
  }

  static old() { return readdirSync(CHATS).flatMap((d) => { try { return readdirSync(path.join(CHATS, d)).map((id) => ({ id, m: meta(path.join(CHATS, d, id)), file: path.join(CHATS, d, id, 'store.db') })); } catch { return []; } }).filter((x) => x.m.cwd && existsSync(x.file)).map(({ id, m, file }) => ({ id, file, cwd: m.cwd, title: m.title || 'No title', t: m.updatedAtMs || 0 })); }
  static async found(o, words) {
    const l = new CursorLog({ files: [] }), part = words.map(() => 'instr(lower(cast(data as text)), ?) > 0').join(' or ');
    try { for (const r of query(o.file, `select data from blobs where ${part} order by rowid`, ...words.map(rough))) if (r.data[0] === 123) try { l.#add(JSON.parse(Buffer.from(r.data).toString('utf8')), null); } catch { /* not a message */ } } finally { release(o.file); }
    return l.steps;
  }

  static closed(cwd) {
    const dir = path.join(CHATS, createHash('md5').update(cwd).digest('hex'));
    if (!existsSync(dir)) return [];
    return readdirSync(dir).map((id) => ({ id, m: meta(path.join(dir, id)) })).filter((x) => x.m.title).map(({ id, m }) => ({ id, title: m.title, t: m.updatedAtMs || statSync(path.join(dir, id)).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, 24);
  }
}
