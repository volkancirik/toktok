// Grok Build: ~/.grok/sessions/<folder, URL-encoded>/<session>/updates.jsonl, in the form of the Agent Client Protocol.
// New versions of the Cursor CLI can switch the command `cursor-agent` to this program.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Tail } from './tail.js';
import * as F from '../facts.js';
import * as cost from '../cost.js';

const home = () => process.env.GROK_HOME || path.join(os.homedir(), '.grok');
const dirOf = (cwd) => path.join(home(), 'sessions', encodeURIComponent(cwd));
// Grok notes which process has which session open. Two agents can share a folder, so the newest session is only a guess.
const active = (pid) => { try { return JSON.parse(readFileSync(path.join(home(), 'active_sessions.json'), 'utf8')).find((x) => x.pid === pid) || null; } catch { return null; } };
const at = (f) => { try { return statSync(f).mtimeMs; } catch { return 0; } };
const summary = (d) => { try { return JSON.parse(readFileSync(path.join(d, 'summary.json'), 'utf8')); } catch { return {}; } };

export default class GrokLog {
  static resume = (id) => ['grok', '--resume', id];
  static start = (prompt) => ['grok', ...(prompt ? ['--', prompt] : [])];
  constructor(proc) { this.proc = proc; }

  cost() { return this.tail ? cost.grok(this.tail.file) : null; }

  refresh() {
    const mine = active(this.proc.pid), dir = dirOf(mine?.cwd || this.proc.cwd);
    if (!existsSync(dir)) return { steps: [] };
    const s = (mine ? [mine.session_id] : readdirSync(dir)).map((id) => ({ id, f: path.join(dir, id, 'updates.jsonl') })).map((x) => ({ ...x, t: at(x.f) })).filter((x) => x.t && (mine || x.t >= this.proc.started)).sort((a, b) => b.t - a.t)[0];
    if (!s) return { steps: [] };
    if (s.id !== this.id) Object.assign(this, { id: s.id, tail: new Tail(s.f, { want: (l) => !l.includes('"agent_thought_chunk"') && !l.includes('"hook_execution"') }), steps: [], tools: new Map(), said: null, busy: false, since: null, tokens: null, model: null, error: null });
    for (const j of this.tail.read()) this.#add(j);
    if (s.t !== this.titleAt) { this.titleAt = s.t; const m = summary(path.dirname(s.f)); this.title = m.session_summary; this.model ||= m.current_model_id; }
    const last = this.steps.at(-1), asks = last?.kind === 'ask' && last.open;
    return { id: s.id, title: this.title, steps: this.steps, model: this.model, tokens: this.tokens, busy: this.busy && !asks, waiting: asks ? 'input needed' : null, since: asks ? last.t : this.since, error: this.error };
  }

  #add(j) {
    const u = j.params?.update, meta = j.params?._meta || {}, t = meta.agentTimestampMs || j.timestamp * 1000;
    if (!u) return;
    this.tokens = meta.totalTokens ?? this.tokens;
    const kind = u.sessionUpdate, text = u.content?.text || '';
    if (kind !== 'agent_message_chunk') this.said = null;
    if (kind === 'user_message_chunk') { if (text.trim()) this.steps.push(F.user(text, { t })); this.model = u._meta?.modelId || this.model; Object.assign(this, { busy: true, since: t, error: null }); }
    else if (kind === 'agent_message_chunk') { // A message comes in pieces.
      this.said = (this.said ?? '') + text;
      if (this.said.trim()) { if (this.said !== text && this.steps.at(-1)?.kind === 'say') this.steps.pop(); this.steps.push(F.say(this.said, { t })); }
    } else if (kind === 'tool_call' || kind === 'tool_call_update') this.#tool(u, t);
    else if (kind === 'retry_state') this.error = u.type === 'exhausted' ? F.cut(u.reason, 200) : null;
    else if (kind === 'turn_completed') { Object.assign(this, { busy: false, since: t }); // usage.totalTokens counts each call again, so it is not the size of the session
      if (u.stop_reason === 'end_turn') this.error = null; else if (u.stop_reason === 'rate_limit') this.error ||= 'The usage limit is reached.'; for (const s of this.steps) s.open = false; }
  }

  #tool(u, t) {
    const old = this.tools.get(u.toolCallId) || { t }, c = { ...old, title: u.title || old.title, input: { ...old.input, ...u.rawInput }, diff: u.content?.find?.((x) => x.type === 'diff') || old.diff, status: u.status || old.status, out: u.rawOutput || old.out };
    const i = c.input, x = { t: c.t, open: !['completed', 'failed'].includes(c.status) };
    let s;
    if (i.command) { s = F.run(i.command, { ...x, about: i.description }); if (!x.open) F.finishRun(s, c.out?.output_for_prompt ?? '', c.out?.exit_code ?? (c.status === 'failed' ? 1 : 0)); }
    else if (Array.isArray(i.questions)) s = { kind: 'ask', questions: i.questions.map((q) => ({ q: q.question, options: (q.options || []).map((o) => o.label) })), size: 1, ...x };
    else if (c.diff) s = F.edit(c.diff.path, c.diff.oldText || '', c.diff.newText || '', x);
    else if (i.file_path && i.content !== undefined) s = F.edit(i.file_path, '', i.content, x);
    else s = F.look(c.title || i.target_file || i.pattern || 'Uses a tool', x);
    if (old.step) this.steps[this.steps.indexOf(old.step)] = s; else this.steps.push(s);
    this.tools.set(u.toolCallId, { ...c, step: s });
  }

  static old() { const top = path.join(home(), 'sessions'); return readdirSync(top).flatMap((d) => { let cwd; try { cwd = decodeURIComponent(d); return readdirSync(path.join(top, d)).map((id) => ({ id, cwd, file: path.join(top, d, id, 'updates.jsonl') })); } catch { return []; } }).map((x) => ({ ...x, t: at(x.file) })).filter((x) => x.t); }
  // A message comes in pieces, and a word can start in one line and end in the next. So this reads all lines.
  static async found(o) { const l = Object.assign(new GrokLog({}), { steps: [], tools: new Map() }); for (const j of new Tail(o.file, { want: (x) => /"(user|agent)_message_chunk"/.test(x), enough: Infinity }).read()) l.#add(j); return l.steps; }
  static about(o) { return { title: summary(path.dirname(o.file)).session_summary }; }

  static closed(cwd) {
    const dir = dirOf(cwd);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).map((id) => ({ id, t: at(path.join(dir, id, 'updates.jsonl')) })).filter((x) => x.t).sort((a, b) => b.t - a.t).slice(0, 24).map((x) => ({ ...x, title: summary(path.join(dir, x.id)).session_summary || 'No title' }));
  }
}
