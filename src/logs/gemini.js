// Gemini CLI: ~/.gemini/tmp/<hash of the folder>/chats/session-*.json, one JSON file that it writes again on each change.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import * as F from '../facts.js';

const dirOf = (cwd) => path.join(os.homedir(), '.gemini', 'tmp', createHash('sha256').update(cwd).digest('hex'), 'chats');
const text = (c) => (typeof c === 'string' ? c : (Array.isArray(c) ? c : [c]).map((p) => (typeof p === 'string' ? p : p?.text || '')).join(''));

export default class GeminiLog {
  static resume = (id) => ['gemini', '--resume', id];
  static start = (prompt) => ['gemini', ...(prompt ? ['-i', prompt] : [])];
  constructor(proc) { this.proc = proc; }

  refresh() {
    const dir = dirOf(this.proc.cwd);
    if (!existsSync(dir)) return { steps: [] };
    const f = readdirSync(dir).filter((x) => /^session-.*\.json$/.test(x)).map((x) => ({ x: path.join(dir, x), t: statSync(path.join(dir, x)).mtimeMs })).filter((x) => x.t >= this.proc.started).sort((a, b) => b.t - a.t)[0];
    if (!f) return { steps: [] };
    if (f.t === this.at) return this.cache;
    let d; try { d = JSON.parse(readFileSync(f.x, 'utf8')); } catch { return this.cache || { steps: [] }; }
    this.at = f.t;
    const steps = []; let model = null, tokens = null, error = null;
    for (const m of d.messages || []) {
      const t = Date.parse(m.timestamp);
      if (m.type === 'user') { error = null; steps.push(F.user(text(m.content), { t })); }
      if (m.type === 'error') error = F.cut(text(m.content), 200);
      if (m.type !== 'gemini') continue;
      model = m.model || model; tokens = m.tokens?.total ?? tokens;
      for (const c of m.toolCalls || []) {
        const i = c.args || {}, x = { t: Date.parse(c.timestamp) || t, open: !['success', 'error', 'cancelled'].includes(c.status) };
        const out = typeof c.resultDisplay === 'string' ? c.resultDisplay : '';
        if (c.name === 'run_shell_command') { const s = F.run(i.command, x); if (!x.open) F.finishRun(s, out, c.status === 'success' ? 0 : 1); steps.push(s); }
        else if (c.name === 'write_file') steps.push(F.edit(i.file_path, '', i.content, x));
        else if (c.name === 'replace') steps.push(F.edit(i.file_path, i.old_string, i.new_string, x));
        else steps.push(F.look(`${c.displayName || c.name} ${c.description || ''}`.trim(), x));
      }
      if (text(m.content).trim()) steps.push(F.say(text(m.content), { t }));
    }
    return (this.cache = { id: d.sessionId, title: steps.find((s) => s.kind === 'user')?.text.slice(0, 80), steps, model, tokens, error, busy: null, since: f.t });
  }
  static closed() { return []; }
}
