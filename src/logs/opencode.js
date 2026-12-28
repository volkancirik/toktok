// OpenCode: one SQLite file with sessions, messages and parts.
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { query } from './sqlite.js';
import { rough } from '../history.js';
import * as F from '../facts.js';
import * as cost from '../cost.js';

const DB = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'opencode', 'opencode.db');

// A new session has only a date as its title. Your first message says more.
const short = (t) => (t.length <= 44 ? t : `${t.slice(0, 44).replace(/\s+\S*$/, '')}…`);
export const titleOf = (title, steps) => (/^New session - \d{4}-/.test(title) ? short(steps.find((x) => x.kind === 'user')?.text.split('\n')[0] || 'New session') : title);

export default class OpenCodeLog {
  static resume = (id) => ['opencode', '-s', id];
  static start = (prompt) => ['opencode', ...(prompt ? ['--prompt', prompt] : [])];

  constructor(proc) { this.proc = proc; this.cache = null; }

  // Also what its helpers used. Each helper has its own session.
  cost() { return this.cache?.id ? cost.opencode(query(DB, "with recursive mine(id) as (select ? union select s.id from session s join mine on s.parent_id = mine.id) select data from message where session_id in (select id from mine) and data like '%\"assistant\"%'", this.cache.id).map((r) => JSON.parse(r.data)).filter((m) => m.role === 'assistant')) : null; }

  refresh() {
    if (!existsSync(DB)) return {};
    const s = this.#session();
    if (!s) return { steps: [] };
    const newest = (table) => query(DB, `select max(time_updated) m, count(*) n from ${table} where session_id = ?`, s.id).map((r) => `${r.m} ${r.n}`), stamp = `${s.id} ${newest('part')} ${newest('message')} ${s.time_updated}`;
    if (stamp === this.stamp) return this.cache;
    this.stamp = stamp;
    const messages = query(DB, 'select id, time_created, data from message where session_id = ? order by time_created desc limit 60', s.id).reverse().map((m) => ({ ...m, data: JSON.parse(m.data) }));
    const parts = messages.length ? query(DB, 'select message_id, time_created, data from part where session_id = ? and time_created >= ? order by time_created, id', s.id, messages[0].time_created) : [];
    const role = new Map(messages.map((m) => [m.id, m.data.role])), steps = [];
    for (const p of parts) { const d = JSON.parse(p.data), x = this.#step(d, role.get(p.message_id), p.time_created); if (x) steps.push(x); }
    const last = messages.findLast((m) => m.data.role === 'assistant')?.data, end = messages.at(-1);
    const tk = last?.tokens, tool = parts.map((p) => JSON.parse(p.data)).findLast((d) => d.type === 'tool')?.state;
    // After a "Reject" OpenCode stops, but the last message still looks like work.
    const refused = tool?.status === 'error' && /^The user (rejected permission to use this specific tool call\.$|dismissed this question)/.test(tool.error || '');
    return (this.cache = {
      id: s.id, title: titleOf(s.title, steps), steps, model: last?.modelID, tokens: tk ? tk.total ?? (tk.input + tk.output + tk.reasoning + tk.cache.read + tk.cache.write) : null,
      busy: end ? end.data.role === 'user' || !end.data.time?.completed || (end.data.finish === 'tool-calls' && !refused) : false,
      since: end?.data.time?.completed || end?.time_created || null, error: last?.error && last.error.name !== 'MessageAbortedError' ? F.cut(last.error.data?.message || last.error.name, 200) : null,
    });
  }

  // Two OpenCode tabs can share a folder. The tab title ends with the session title, so prefer that match.
  #session() {
    const rows = query(DB, 'select id, title, time_updated from session where directory = ? and parent_id is null and time_updated >= ? order by time_updated desc limit 12', this.proc.cwd, this.proc.started - 5000);
    const name = (this.proc.tabName || '').replace(/^OC \| /, '').replace(/ \([^)]*\)$/, '').replace(/…$|\.\.\.$/, '');
    return rows.find((r) => name.length > 6 && r.title.startsWith(name)) || rows.find((r) => r.id === this.cache?.id) || rows[0];
  }

  #step(d, role, t) {
    if (d.type === 'text' && d.text?.trim() && !d.synthetic) return role === 'user' ? F.user(d.text, { t }) : F.say(d.text, { t });
    if (d.type !== 'tool') return null;
    const st = d.state || {}, i = st.input || {}, x = { t: st.time?.start || t, open: st.status === 'running' || st.status === 'pending' };
    if (d.tool === 'bash') { const s = F.run(i.command, x); if (!x.open) F.finishRun(s, st.output ?? st.error ?? '', st.status === 'error' ? 1 : st.metadata?.exit); return s; }
    if (d.tool === 'edit') return F.edit(i.filePath, i.oldString, i.newString, x);
    if (d.tool === 'write') return F.edit(i.filePath, '', i.content, x);
    if (d.tool === 'question') return { kind: 'ask', questions: (i.questions || []).map((q) => ({ q: q.question, options: (q.options || []).map((o) => o.label) })), size: 1, ...x };
    return F.look(`${d.tool} ${i.filePath || i.pattern || i.url || i.description || ''}`.trim(), x);
  }

  static old() { return existsSync(DB) ? query(DB, 'select id, title, directory cwd, time_updated t from session where parent_id is null and time_archived is null').map((r) => ({ ...r })) : []; }
  static async found(o, words) {
    const part = words.map(() => 'instr(lower(p.data), ?) > 0').join(' or '), l = new OpenCodeLog({});
    return query(DB, `select p.time_created t, p.data d, m.data m from part p join message m on m.id = p.message_id where p.session_id = ? and (${part}) order by p.time_created`, o.id, ...words.map(rough)).map((r) => l.#step(JSON.parse(r.d), JSON.parse(r.m).role, r.t)).filter(Boolean);
  }

  static closed(cwd) {
    if (!existsSync(DB)) return [];
    return query(DB, 'select id, title, time_updated t from session where directory = ? and parent_id is null and time_archived is null order by time_updated desc limit 24', cwd).map((r) => ({ ...r }));
  }
}
