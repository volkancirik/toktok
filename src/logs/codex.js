// Codex: the process, or the service of Codex, keeps its log open. So the open files name the right one.
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Tail } from './tail.js';
import { query } from './sqlite.js';
import { codexLimits } from '../limits.js';
import { scan } from '../history.js';
import * as F from '../facts.js';
import * as cost from '../cost.js';

const HOME = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const DB = path.join(HOME, 'state_5.sqlite');
const text = (c) => (Array.isArray(c) ? c.map((p) => p.text || '').join('\n') : String(c ?? ''));

// Codex has helpers, for example one that reviews commands. The same process holds their logs open too, and the first line names the parent.
const heads = new Map();
function start(file) {
  if (heads.has(file)) return heads.get(file);
  const b = Buffer.alloc(4096); let n = 0;
  try { const fd = openSync(file, 'r'); try { n = readSync(fd, b, 0, b.length, 0); } finally { closeSync(fd); } } catch { return ''; }
  const text = b.toString('utf8', 0, n); if (n) heads.set(file, text); return text;
}
export const isHelper = (file) => /"parent_thread_id":"|"source":\{"subagent"/.test(start(file));
function head(file) {
  const t = start(file), dir = t.match(/"cwd":("(?:[^"\\]|\\.)*")/)?.[1], times = [...t.matchAll(/"timestamp":"([^"]+)"/g)].map((m) => Date.parse(m[1]));
  return { cwd: dir ? JSON.parse(dir) : null, t: Math.min(...times), changed: statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0 };
}

// A new Codex keeps its logs in a service that all its windows share. So the window itself holds no log open, and TokTok finds the
// right one by its folder and by its time. procs: [{ pid, cwd, dir, started, resume }]. Returns a Map from pid to file.
// owner is a Map from file to pid that lives between two polls: a window never gets a log that another window had.
export const isService = (command) => /\bcodex\b.* app-server .*--managed-daemon\b/.test(command); // an editor has its own app-server, for its own sessions
export function sharedLogs(procs, files, owner = new Map()) {
  const logs = [...new Set(files)].filter((f) => CodexLog.openFile.test(f) && !isHelper(f)).map((file) => ({ file, ...head(file) })), out = new Map();
  const take = (p, log) => { if (log) { out.set(p.pid, log.file); owner.set(log.file, p.pid); logs.splice(logs.indexOf(log), 1); } };
  for (const [file, pid] of owner) if (!files.includes(file) && !procs.some((p) => p.pid === pid)) owner.delete(file);
  // After an edit of an old message, the name of the log has the name of the session and a second one.
  for (const p of procs) if (p.resume) take(p, logs.find((l) => path.basename(l.file).includes(p.resume)));
  const rest = procs.filter((p) => !out.has(p.pid)).toSorted((a, b) => b.started - a.started), alone = new Set(rest.filter((p) => !procs.some((x) => x !== p && x.cwd === p.cwd)));
  for (const p of rest) if (!alone.has(p)) take(p, logs.filter((l) => owner.get(l.file) === p.pid).sort((a, b) => b.t - a.t)[0]);
  // The newest window chooses first. Its log starts just after it. One window alone can also have a newer log, from /new.
  const mine = (p, l) => l.cwd === p.cwd || l.cwd === p.dir, here = (p) => logs.filter((l) => mine(p, l) && (owner.get(l.file) ?? p.pid) === p.pid);
  for (const p of rest) if (!out.has(p.pid)) take(p, here(p).filter((l) => l.t >= p.started - 1000).sort((a, b) => a.t - b.t).at(alone.has(p) ? -1 : 0));
  // What is left started before its window, as after "codex resume". A log that nobody wrote to since the window opened belongs to a window that is closed now.
  // If two windows can have the same log, TokTok shows it in none of them, until one of them has its own.
  const open = rest.filter((p) => !out.has(p.pid));
  for (const p of open) {
    const l = here(p).filter((x) => x.changed >= p.started).sort((a, b) => b.changed - a.changed)[0];
    if (l && (owner.get(l.file) === p.pid || !open.some((x) => x !== p && mine(x, l) && x.started <= l.changed))) take(p, l);
  }
  return out;
}

export default class CodexLog {
  static resume = (id) => ['codex', 'resume', id];
  static start = (prompt) => ['codex', ...(prompt ? [prompt] : [])];
  static openFile = /\.codex\/sessions\/.*\.jsonl$/;

  constructor(proc) { this.proc = proc; this.reset(); }
  reset() { this.steps = []; this.calls = new Map(); this.tail = null; this.model = null; this.tokens = null; this.busy = null; this.error = null; this.since = null; this.title = null; }

  cost() { return this.file ? cost.codex(this.file) : null; }

  refresh() {
    const file = this.proc.files.filter((f) => CodexLog.openFile.test(f) && !isHelper(f)).sort().at(-1);
    if (file && file !== this.file) { this.reset(); this.file = file; this.tail = new Tail(file); this.id = file.match(/([0-9a-f-]{36})\.jsonl$/)?.[1]; }
    if (this.tail) for (const r of this.tail.read()) this.#add(r);
    if (this.steps.length > 240) this.dropped = (this.dropped || 0) + this.steps.splice(0, this.steps.length - 240).length;
    if (this.id && !this.title && existsSync(DB)) this.title = query(DB, 'select title from threads where id = ?', this.id)[0]?.title;
    return { id: this.id, title: this.title && F.cut(this.title, 90), model: this.model, tokens: this.tokens, steps: this.steps, busy: this.busy, since: this.since, error: this.error, errorAt: this.since, limits: this.limits };
  }

  #add(r) {
    const p = r.payload || {}, t = Date.parse(r.timestamp);
    if (r.type === 'turn_context') this.model = p.model;
    if (r.type === 'response_item' && p.type === 'custom_tool_call') return this.#start(p, t);
    if (r.type === 'response_item' && p.type === 'custom_tool_call_output') { const s = this.calls.get(p.call_id); if (s?.open) { this.steps = this.steps.filter((x) => x !== s); } this.calls.delete(p.call_id); return; }
    if (r.type !== 'event_msg') return;
    if (p.type === 'task_started') { this.busy = true; this.since = t; this.error = null; }
    if (p.type === 'task_complete' || p.type === 'turn_aborted') { this.busy = false; this.since = t; const bad = p.error?.message ?? p.error; if (bad) this.error = F.cut(String(bad), 200); else if (p.type === 'task_complete' && p.last_agent_message == null) this.error ??= 'The turn ended without an answer.'; for (const s of this.steps) s.open = false; }
    if (p.type === 'error' || p.type === 'stream_error') this.error = F.cut(p.message, 200);
    if (p.type === 'token_count') { const list = codexLimits(p.rate_limits); if (list.length) this.limits = { at: t, list }; }
    if (p.type === 'token_count') this.tokens = p.info?.last_token_usage?.total_tokens ?? this.tokens;
    if (p.type === 'item_completed') this.#item(p.item || {}, t);
  }

  // A command that still runs has a call but no finished item yet. Show it as open.
  #start(p, t) {
    const cmd = String(p.input || '').match(/cmd:\s*("(?:[^"\\]|\\.)*")/)?.[1];
    if (!cmd) return;
    let c; try { c = JSON.parse(cmd); } catch { return; }
    const s = F.run(c, { t, open: true });
    this.calls.set(p.call_id, s); this.steps.push(s);
  }

  #item(i, t) {
    if (i.type === 'UserMessage') this.steps.push(F.user(text(i.content), { t }));
    else if (i.type === 'AgentMessage' && text(i.content).trim()) this.steps.push(F.say(text(i.content), { t }));
    else if (i.type === 'CommandExecution') {
      const cmd = Array.isArray(i.command) ? i.command.at(-1) : i.command;
      const open = this.steps.findLast((s) => s.open && s.kind === 'run' && s.cmd === F.cut(cmd, 600));
      const s = open || F.run(cmd, { t });
      s.open = false; s.end = t;
      if (!open) this.steps.push(s);
      F.finishRun(s, i.aggregated_output, i.exit_code);
    } else if (i.type === 'FileChange') {
      const list = Array.isArray(i.changes) ? i.changes.map((c) => [c.path, c]) : Object.entries(i.changes || {});
      for (const [file, c] of list) {
        const k = c.kind?.type || c.type;
        if (c.unified_diff ?? c.diff) this.steps.push(k === 'add' && !/^@@|^\+/m.test(c.unified_diff ?? c.diff) ? F.edit(file, '', c.diff, { t }) : F.editFromDiff(file, c.unified_diff ?? c.diff, { t }));
        else if (k === 'delete') this.steps.push(F.edit(file, c.content || '', '', { t, gone: true }));
        else this.steps.push(F.edit(file, '', c.content || '', { t }));
      }
    } else if (i.type === 'McpToolCall' || i.type === 'WebSearch') this.steps.push(F.look(`${i.tool || 'Web search'} ${i.query || ''}`.trim(), { t }));
  }

  static old() { return existsSync(DB) ? query(DB, 'select id, title, cwd, rollout_path file, updated_at t from threads where archived = 0').map((r) => ({ ...r, title: F.cut(r.title, 80), t: r.t * 1000 })) : []; }
  static async found(o, words) { const l = new CodexLog({ files: [] }); for await (const r of scan(o.file, words)) l.#add(r); return l.steps; }

  static closed(cwd) {
    if (!existsSync(DB)) return [];
    return query(DB, 'select id, title, updated_at t from threads where cwd = ? and archived = 0 order by updated_at desc limit 24', cwd).map((r) => ({ id: r.id, title: F.cut(r.title, 80), t: r.t * 1000 }));
  }
}
