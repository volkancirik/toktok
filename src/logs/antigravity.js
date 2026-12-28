// Antigravity CLI (agy): ~/.gemini/antigravity-cli/brain/<session>/.system_generated/logs/transcript_full.jsonl
// Each process keeps files with the session id in their name open. That tells which session belongs to which terminal.
import { existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { query } from './sqlite.js';
import { Tail } from './tail.js';
import { scan } from '../history.js';
import * as F from '../facts.js';
import * as cost from '../cost.js';

const at = (f) => { try { return statSync(f).mtimeMs; } catch { return 0; } };
const clock = (text, name) => Date.parse(text.match(new RegExp(`^${name} At: (\\S+)$`, 'm'))?.[1]) || null;

export default class AntigravityLog {
  static home = path.join(os.homedir(), '.gemini', 'antigravity-cli');
  static log = (id) => path.join(AntigravityLog.home, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl');
  static table = () => path.join(AntigravityLog.home, 'conversation_summaries.db');
  static resume = (id) => ['agy', '--conversation', id];
  static start = (prompt) => ['agy', ...(prompt ? ['-i', prompt] : [])];

  constructor(proc) { this.proc = proc; }

  cost() { return this.tail ? cost.antigravity(this.tail.file) : null; }

  refresh() {
    const s = this.#session();
    if (!s) return { steps: [] };
    if (s.id !== this.id) Object.assign(this, { id: s.id, tail: new Tail(s.file), steps: [], calls: new Map(), title: null, titleAt: 0, model: null, tokens: null, busy: false, since: null, error: null });
    for (const j of this.tail.read()) this.#add(j);
    if (this.steps.length > 240) this.dropped = (this.dropped || 0) + this.steps.splice(0, this.steps.length - 240).length;
    if (s.t !== this.titleAt) { this.titleAt = s.t; try { this.title = query(AntigravityLog.table(), 'select title from conversation_summaries where conversation_id = ?', s.id)[0]?.title || this.title; } catch { /* the table is locked for a moment */ } }
    const last = this.steps.at(-1), asks = last?.kind === 'ask' && last.open;
    return { id: s.id, title: this.title, steps: this.steps, model: this.model, tokens: this.tokens, busy: this.busy && !asks, waiting: asks ? 'input needed' : null, since: asks ? last.t : this.since, error: this.error };
  }

  #session() {
    const ids = new Set((this.proc.files || []).map((f) => f.match(/\/(?:presence|conversations|brain)\/([\da-f]{8}-[\da-f-]{27})/)?.[1]).filter(Boolean));
    if (!ids.size) return null;
    return [...ids].map((id) => ({ id, file: AntigravityLog.log(id) })).map((x) => ({ ...x, t: at(x.file) })).filter((x) => x.t).sort((a, b) => b.t - a.t)[0];
  }

  #add(j) {
    const t = Date.parse(j.created_at) || null, text = j.content || '';
    if (j.type === 'USER_INPUT') {
      const said = text.match(/<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/)?.[1] ?? text;
      for (const s of this.steps) s.open = false;
      this.steps.push(F.user(said, { t })); Object.assign(this, { busy: true, since: t, error: null });
    } else if (j.type === 'PLANNER_RESPONSE') {
      this.model = j.model || this.model;
      if (j.input_tokens) this.tokens = j.input_tokens + (j.cache_read_tokens || 0) + (j.output_tokens || 0);
      if (text.trim()) this.steps.push(F.say(text.replace(/\[([^\]\n]+)\]\(file:[^)\s]*\)/g, '$1'), { t }));
      const calls = j.tool_calls || [];
      // The results follow in the order of the calls, one line each.
      calls.forEach((c, i) => { const s = this.#tool(c.name, c.args || {}, t); if (s) { this.steps.push(s); this.calls.set(j.step_index + 1 + i, s); } });
      if (this.busy !== calls.length > 0) this.since = t;
      this.busy = calls.length > 0;
    } else if (j.source === 'MODEL') {
      const s = this.calls.get(j.step_index);
      if (!s || (j.status && !/DONE|ERROR|CANCEL/.test(j.status))) return;
      this.calls.delete(j.step_index);
      s.open = false; s.t = clock(text, 'Created') || s.t; s.end = clock(text, 'Completed');
      if (s.kind === 'run') F.finishRun(s, text.split(/\n(?:Command output|Output):\n/).slice(1).join('\n') || text.replace(/^(Created|Completed) At: .*\n/gm, ''), j.exit_code ?? null);
      if (/ERROR|CANCEL/.test(j.status)) s.ok = false;
      if (/CANCEL/.test(j.status)) { this.busy = false; this.since = s.end || t; }
    } else if (/ERROR/.test(j.type)) { this.error = F.cut(text, 200) || 'The agent stopped with an error.'; this.busy = false; this.since = t; }
  }

  #tool(name, i, t) {
    const x = { t, open: true };
    if (name === 'update_steps') return null;
    if (name === 'run_command') return F.run(i.CommandLine, { ...x, about: i.toolSummary });
    if (name === 'edit_file') return F.edit(i.Path, i.Target, i.Replacement, x);
    if (name === 'write_file') return F.edit(i.Path, '', i.Content, x);
    if (name === 'ask_question') return { kind: 'ask', questions: (i.questions || []).map((q) => ({ q: q.question, options: q.options || [] })), size: 1, ...x };
    return F.look(`${name.replace(/_/g, ' ')} ${i.Path || i.Query || i.query || i.Url || i.toolSummary || ''}`.trim(), x);
  }

  static old() {
    if (!existsSync(AntigravityLog.table())) return [];
    return query(AntigravityLog.table(), 'select conversation_id id, title, workspace_uris w, last_modified_time m from conversation_summaries where non_top_level = 0').map((r) => { let cwd = null; try { cwd = fileURLToPath([JSON.parse(r.w)].flat()[0]); } catch { /* it has no folder */ } return { id: r.id, cwd, title: r.title || 'No title', t: Date.parse(r.m), file: AntigravityLog.log(r.id) }; }).filter((x) => x.cwd && existsSync(x.file));
  }
  static async found(o, words) { const l = Object.assign(new AntigravityLog({}), { steps: [], calls: new Map() }); for await (const j of scan(o.file, words)) l.#add(j); return l.steps; }

  static closed(cwd) {
    if (!existsSync(AntigravityLog.table())) return [];
    return query(AntigravityLog.table(), 'select conversation_id id, title, last_modified_time m from conversation_summaries where non_top_level = 0 and instr(workspace_uris, ?) > 0 order by last_modified_time desc limit 24', JSON.stringify(pathToFileURL(cwd).href))
      .map((r) => ({ id: r.id, t: Date.parse(r.m), title: r.title || 'No title' }));
  }
}
