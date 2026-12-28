// Claude Code: ~/.claude/sessions/<pid>.json (live status) and ~/.claude/projects/*/<session>.jsonl (the log).
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Tail } from './tail.js';
import { scan } from '../history.js';
import * as F from '../facts.js';
import * as cost from '../cost.js';

const HOME = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const TYPES = /"type":"(assistant|user|ai-title|custom-title)"|"subtype":"local_command"/;
const want = (l) => !l.startsWith('{"type":"api-request') && TYPES.test(l.length > 4000 ? l.slice(0, 2000) + l.slice(-2000) : l);
// Claude Code writes the title again and again, so it stands near the end.
function titleIn(file) {
  let title = null; try { for (const r of new Tail(file, { want: (l) => /"type":"(ai-title|custom-title|last-prompt)"/.test(l.slice(0, 200)), enough: 1, chunk: 3e5, max: 3e6 }).read()) title = r.customTitle || r.aiTitle || title || F.cut(r.lastPrompt, 80); } catch { /* skip */ }
  return title;
}
const slug = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');

export default class ClaudeLog {
  static resume = (id) => ['claude', '--resume', id];
  static start = (prompt) => ['claude', ...(prompt ? [prompt] : [])];

  constructor(proc) { this.proc = proc; this.reset(); }
  reset() { this.steps = []; this.calls = new Map(); this.tail = null; this.model = null; this.tokens = null; this.error = null; this.title = null; }

  cost() { return this.tail ? cost.claude(this.tail.file) : null; }

  refresh() {
    let live = {};
    try { live = JSON.parse(readFileSync(path.join(HOME, 'sessions', `${this.proc.pid}.json`), 'utf8')); } catch { /* the trust menu comes before this file */ }
    if (live.sessionId && live.sessionId !== this.id) { this.reset(); this.id = live.sessionId; }
    if (this.id && !this.tail) {
      const file = path.join(HOME, 'projects', slug(live.cwd || this.proc.cwd), `${this.id}.jsonl`);
      const found = existsSync(file) ? file : this.#search();
      if (found) this.tail = new Tail(found, { want });
    }
    if (this.tail) for (const r of this.tail.read()) this.#add(r);
    if (this.steps.length > 240) this.dropped = (this.dropped || 0) + this.steps.splice(0, this.steps.length - 240).length;
    return {
      id: this.id, title: live.name || this.title, model: this.model, tokens: this.tokens, steps: this.steps, error: this.error, errorAt: this.error ? this.errorAt : null,
      busy: live.status ? live.status === 'busy' : null, waiting: live.status === 'waiting' ? live.waitingFor || 'input needed' : null, since: live.statusUpdatedAt || null,
    };
  }

  #search() {
    for (const d of readdirSync(path.join(HOME, 'projects'))) { const f = path.join(HOME, 'projects', d, `${this.id}.jsonl`); if (existsSync(f)) return f; }
    return null;
  }

  #add(r) {
    if (r.type === 'ai-title') { this.title = r.aiTitle; return; }
    if (r.type === 'custom-title') { this.title = r.customTitle; return; }
    const t = Date.parse(r.timestamp);
    if (r.subtype === 'local_command') return this.#command(String(r.content), t);
    if (r.isSidechain || r.isMeta || !r.message) return;
    const c = r.message.content, blocks = Array.isArray(c) ? c : [{ type: 'text', text: c }];
    if (r.type === 'assistant') {
      const u = r.message.usage;
      if (u && r.message.model !== '<synthetic>') { this.model = r.message.model; this.tokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0); }
      this.error = r.isApiErrorMessage ? F.cut(blocks.map((b) => b.text || '').join(' '), 200) : null; this.errorAt = t;
    }
    for (const b of blocks) {
      if (b.type === 'text' && b.text?.trim()) {
        if (r.type === 'assistant') this.steps.push(F.say(b.text, { t }));
        else if (/^\s*<(command-name|command-message|local-command-stdout)>/.test(b.text)) this.#command(b.text, t);
        else if (!/^\s*(<|\[Request interrupted|Caveat:|This session is being continued)/.test(b.text)) { this.error = null; this.steps.push(F.user(b.text, { t })); }
      } else if (b.type === 'tool_use') { const s = this.#tool(b.name, b.input || {}, t); this.calls.set(b.id, s); this.steps.push(s); }
      else if (b.type === 'tool_result') this.#result(b, r.toolUseResult, t);
    }
  }

  // A skill is a message for the model. Any other command is a job for Claude Code itself, and its answer can follow in the next line of the log.
  #command(text, t) {
    const out = text.match(/<local-command-stdout>([\s\S]*?)(<\/local-command-stdout>|$)/)?.[1], name = text.match(/<command-name>\/?([^<]+)</)?.[1], last = this.steps.at(-1);
    if (out !== undefined) { if (last?.kind === 'screen' && !last.text) last.text = F.screen('', out.trimStart()).text; return; }
    if (!name || name === 'clear') return;
    const cmd = `/${name} ${text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? ''}`.trim();
    if (/^\s*<command-message>/.test(text)) { this.error = null; this.steps.push(F.user(cmd, { t })); } else this.steps.push(F.screen(cmd, '', { t }));
  }

  // The skills that this session knows. Claude Code writes them near the start of its log.
  skills() {
    if (this.known?.id === this.id) return this.known.list; const list = [];
    try {
      const fd = openSync(this.tail.file, 'r'), b = Buffer.alloc(3e6), n = readSync(fd, b, 0, b.length, 0); closeSync(fd);
      for (const l of b.subarray(0, n).toString('utf8').split('\n')) if (l.includes('"type":"skill_listing"')) { const a = JSON.parse(l).attachment, about = new Map([...a.content.matchAll(/^- ([\w:.-]+): (.*)$/gm)].map((m) => [m[1], m[2]])); for (const name of a.names ?? []) list.push({ name, text: about.get(name) }); }
    } catch { /* no log yet, or its last line is cut */ }
    if (list.length) this.known = { id: this.id, list }; return list;
  }

  #tool(name, i, t) {
    if (name === 'Edit') return F.edit(i.file_path, i.old_string, i.new_string, { t, open: true });
    if (name === 'MultiEdit') return F.edit(i.file_path, (i.edits || []).map((e) => e.old_string).join('\n'), (i.edits || []).map((e) => e.new_string).join('\n'), { t, open: true });
    if (name === 'Write' || name === 'NotebookEdit') return F.edit(i.file_path || i.notebook_path, '', i.content ?? i.new_source, { t, open: true });
    if (name === 'Bash') return F.run(i.command, { t, open: true, about: i.description });
    if (name === 'AskUserQuestion') return { kind: 'ask', questions: (i.questions || []).map((q) => ({ q: q.question, options: (q.options || []).map((o) => o.label) })), t, size: 1, open: true };
    if (name === 'Agent' || name === 'Task') return F.look(`Started a helper: ${i.description || ''}`, { t, open: true });
    return F.look(`${name.replace(/^mcp__/, '').replace(/__/g, ' ')} ${i.file_path || i.pattern || i.query || i.url || i.skill || ''}`.trim(), { t, open: true });
  }

  #result(b, extra, t) {
    const s = this.calls.get(b.tool_use_id);
    if (!s) return;
    this.calls.delete(b.tool_use_id);
    s.open = false; s.end = t;
    const parts = Array.isArray(b.content) ? b.content : [{ type: 'text', text: b.content }];
    const text = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
    if (s.kind === 'run') F.finishRun(s, text, b.is_error ? Number(text.match(/^Exit code (\d+)/)?.[1] ?? 1) : 0);
    if (b.is_error) s.ok = false;
    const img = parts.find((p) => p.type === 'image' && p.source?.type === 'base64');
    if (img) { s.kind = 'image'; s.image = { mime: img.source.media_type, data: img.source.data }; }
  }

  // For the search in old chats. The folder of a chat stands in its first lines.
  static old() { const top = path.join(HOME, 'projects'); return readdirSync(top).flatMap((d) => { try { return readdirSync(path.join(top, d)).filter((f) => f.endsWith('.jsonl')).map((f) => ({ id: f.slice(0, -6), file: path.join(top, d, f), t: statSync(path.join(top, d, f)).mtimeMs })); } catch { return []; } }); }
  static async found(o, words) { const l = new ClaudeLog({}); for await (const r of scan(o.file, words, want)) l.#add(r); return l.steps; }
  static about(o) {
    const fd = openSync(o.file, 'r'), b = Buffer.alloc(2e5), n = readSync(fd, b, 0, b.length, 0); closeSync(fd); const cwd = b.toString('utf8', 0, n).match(/"cwd":("(?:[^"\\]|\\.)*")/)?.[1];
    return { cwd: cwd ? JSON.parse(cwd) : null, title: titleIn(o.file) };
  }

  static closed(cwd) {
    const dir = path.join(HOME, 'projects', slug(cwd));
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => ({ id: f.slice(0, -6), t: statSync(path.join(dir, f)).mtimeMs, file: path.join(dir, f) }))
      .sort((a, b) => b.t - a.t).slice(0, 24).map(({ id, t, file }) => {
        return { id, t, title: titleIn(file) };
      }).filter((s) => s.title);
  }
}
