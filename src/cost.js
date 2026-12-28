// What an open agent used until now, and what this would cost at list prices. TokTok counts the numbers in the logs of the agents, and asks nobody.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { scan } from './history.js';

const { date, models } = JSON.parse(readFileSync(new URL('./prices.json', import.meta.url), 'utf8')), M = 1e6;
export const priceDate = date;
// "claude-opus-5-6[1m]", "anthropic/claude-opus-5-6" and "claude-opus-5-6-20261221" are one model. TokTok does not guess the price of a name that it does not know.
export function price(model) {
  const id = String(model ?? '').toLowerCase().split('/').at(-1).replace(/\[.*?\]/g, '').trim().replace(/\s+/g, '-'), p = [id, id.replace(/-\d{8}$/, ''), id.replace(/-\d{4}-\d\d-\d\d$/, '')].find((x) => Object.hasOwn(models, x)); return p ? models[p] : null;
}

// One call of a model. in: new input, read: from the cache, write: into the cache, hour: into the cache for an hour, times: the factor of a fast mode, size: the length of the last input. usd: the agent knows the price itself.
export class Sum {
  constructor() { Object.assign(this, { in: 0, read: 0, write: 0, out: 0, usd: 0, unknown: 0, own: false, names: new Set() }); }
  add(model, { in: i = 0, read = 0, write = 0, hour = 0, out = 0, times = 1, more = 0, usd, size }) {
    const n = [i, read, write, hour, out].map((x) => (Number.isFinite(x) && x > 0 ? x : 0)), all = n.reduce((a, b) => a + b, 0); if (!all && !(usd > 0)) return this; [i, read, write, hour, out] = n;
    this.in += i; this.read += read; this.write += write + hour; this.out += out; if (model) this.names.add(String(model).slice(0, 60)); if (usd > 0) { this.usd += usd; this.own = true; return this; }
    const p = price(model); if (!p) { this.unknown += all; return this; }
    // Some models cost more for a long input. This counts for the whole call.
    const [a, b, c, d] = p[4] && (size ?? i + read + write + hour) > p[4] ? p.slice(5) : p; this.usd += ((i * a + out * b + read * (c ?? a) + write * (d ?? a) + hour * a * 2) / M) * times + more; return this;
  }
  get view() { return { tokens: this.in + this.read + this.write + this.out, in: this.in, read: this.read, write: this.write, out: this.out, usd: this.unknown && !this.usd ? null : this.usd, part: this.unknown > 0 && this.usd > 0, own: this.own, models: [...this.names].slice(0, 5) }; }
}

// A log only grows, so an answer counts until its size changes.
const known = new Map();
async function each(file, word, fn) { for await (const r of scan(file, [word], (l) => l.length < 4e6)) fn(r); }
async function count(files, job) {
  const id = files[0], mark = files.map((f) => { try { const s = statSync(f); return `${f} ${s.size} ${s.mtimeMs}`; } catch { return f; } }).join('\n'), old = known.get(id); if (old?.mark === mark) return old.view;
  const s = new Sum(); await job(s); const { view } = s; known.delete(id); known.set(id, { mark, view }); if (known.size > 200) known.delete(known.keys().next().value); return view;
}

// Claude Code writes one line for each part of an answer, and all of them carry the same numbers. The helpers of an agent have their own logs.
export function claude(file) {
  const dir = path.join(file.replace(/\.jsonl$/, ''), 'subagents'), names = (d) => { try { return readdirSync(d); } catch { return []; } }, flows = path.join(dir, 'workflows'), files = [file];
  for (const d of [dir, ...names(flows).map((x) => path.join(flows, x))]) for (const f of names(d)) if (/^agent-[\w-]+\.jsonl$/.test(f)) files.push(path.join(d, f));   // the helpers of a workflow are one level deeper
  return count(files, async (s) => {
    const calls = new Map(); for (const f of files) await each(f, 'output_tokens', (r) => { const m = r.message; if (r.type === 'assistant' && m?.usage && m.model !== '<synthetic>') calls.set(m.id ?? r.uuid, { model: m.model, usage: m.usage }); }).catch(() => {});
    for (const { model, usage: u } of calls.values()) { const w = u.cache_creation_input_tokens || 0, hour = Math.min(w, u.cache_creation?.ephemeral_1h_input_tokens || 0); s.add(model, { in: u.input_tokens, read: u.cache_read_input_tokens, write: w - hour, hour, out: u.output_tokens, times: (u.speed === 'fast' ? 2 : 1) * (u.inference_geo === 'us' ? 1.1 : 1), more: (u.server_tool_use?.web_search_requests || 0) * 0.01 }); }
  });
}
// Codex writes the sum of the whole chat again and again, so only the difference to the last one counts.
export const codex = (file) => count([file], async (s) => {
  let model, was = null; for await (const r of scan(file, ['turn_context', 'token_count'], (l) => l.length < 4e6)) {
    if (r.type === 'turn_context') model = r.payload?.model ?? model; const i = r.type === 'event_msg' && r.payload?.type === 'token_count' ? r.payload.info : null, now = i?.total_token_usage; if (!now) continue;
    const less = was && now.total_tokens < was.total_tokens, d = (k) => (less ? i.last_token_usage?.[k] ?? 0 : (now[k] || 0) - (was?.[k] || 0)); if (!was || now.total_tokens !== was.total_tokens) { const read = d('cached_input_tokens'), write = d('cache_write_input_tokens'); s.add(model, { in: d('input_tokens') - read - write, read, write, out: d('output_tokens'), size: i.last_token_usage?.input_tokens }); } was = now;
  }
});
// Grok knows its price itself: 10,000,000,000 ticks are one dollar.
export const grok = (file) => count([file], (s) => each(file, 'turn_completed', (r) => {
  const u = r.params?.update; if (u?.sessionUpdate !== 'turn_completed' || !u.usage) return; const by = Object.entries(u.usage.modelUsage ?? {});
  for (const [model, x] of by.length ? by : [[null, u.usage]]) s.add(model, { in: (x.inputTokens || 0) - (x.cachedReadTokens || 0) - (x.cacheCreationTokens || 0), read: x.cachedReadTokens, write: x.cacheCreationTokens, out: x.outputTokens, usd: x.costUsdTicks > 0 ? x.costUsdTicks / 1e10 : undefined });
}));
// Antigravity puts the effort at the end of the name: "gemini-4-neon-high", "Claude Sonnet 4.6 (Thinking)". The effort changes the number of tokens, and not their price.
const noEffort = (m) => { const id = String(m ?? '').toLowerCase().trim().replace(/\s*\([^()]*\)$/, '').replace(/\s+/g, '-').replace(/-(minimal|low|medium|high)$/, ''), all = [id, `${id}-preview`, id.replace(/(?<=\d)\.(?=\d)/g, '-')]; return all.find((x) => price(x)) ?? m; };
export const antigravity = (file) => count([file], (s) => each(file, 'output_tokens', (r) => { if (r.type === 'PLANNER_RESPONSE') s.add(noEffort(r.model), { in: r.input_tokens, read: r.cache_read_tokens, out: r.output_tokens }); }));
// OpenCode knows the price of each answer. With a plan it writes 0, and then the list prices have to do.
export function opencode(rows) { const s = new Sum(); for (const m of rows) { const t = m.tokens; if (t) s.add(m.modelID, { in: t.input, read: t.cache?.read, write: t.cache?.write, out: (t.output || 0) + (t.reasoning || 0), usd: m.cost }); } return s.view; }
