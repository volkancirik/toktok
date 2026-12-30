// Finds the open agents, reads them, and types into them.
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { DIR } from './config.js';
import iterm from './terminals/iterm.js';
import tmux from './terminals/tmux.js';
import { KINDS, kindOf, makerOf } from './kinds.js';
import { KEY, looksBusy, parseMenu } from './screen.js';
import { fileOf, photoOf, saveFile, savePhoto } from './photos.js';
import { change, changes } from './changes.js';
import { isLimit, readLimits, until, waitsItself, when } from './limits.js';
import { Pulls, gitAt, issue, issues } from './pulls.js';
import { Copies, left } from './copies.js';
import { isService, sharedLogs } from './logs/codex.js';
import { commandsOf } from './commands.js';
import { search } from './history.js';
import { file, files, pictureFile } from './files.js';
import { claim, Jobs, same } from './jobs.js';
import { priceDate } from './cost.js';
import { Points } from './points.js';
import { PANEL_KEYS, parsePanel, printed } from './panel.js';
import { classify, endsWithQuestion, facts, isSnoozed, rank, why } from './feed.js';
import { cut, loss, picture, screen as screenStep, unfold } from './facts.js';

const sh = (cmd, args, timeout = 6000) => new Promise((res) => execFile(cmd, args, { timeout, maxBuffer: 32e6, env: { ...process.env, LC_ALL: 'en_US.UTF-8' } }, (e, out) => res(out || '')));
export const lsof = (args, note = () => {}) => new Promise((res) => execFile('lsof', args, { timeout: 6000, maxBuffer: 32e6, env: { ...process.env, LC_ALL: 'en_US.UTF-8' } }, (e, out) => { note(e?.code === 'ENOENT' ? 'TokTok needs the program "lsof", and this machine does not have it.' : null); res(out || ''); }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A terminal that collects whole lines belongs to a shell command, not to an agent with a screen of its own.
const cooked = async (tty) => /(^|\s)icanon\b/.test(await sh('stty', [process.platform === 'darwin' ? '-f' : '-F', tty, '-a'], 1000));
// A folder in the settings can be a link, or "/tmp" for "/private/tmp". On a Mac, "SRC" and "src" are also one folder.
const fold = process.platform === 'darwin' ? (p) => p.normalize().toLowerCase() : (p) => p, real = new Map();
const both = (d) => { const x = d.replace(/^~(?=\/|$)/, process.env.HOME).replace(/\/+$/, '') || '/'; const c = real.get(x), now = Date.now(); if (c && now - c.t < (c.v.length > 1 ? 60000 : 10000)) return c.v; let v; try { v = [fold(x), fold(realpathSync.native(x))]; } catch { v = [fold(x)]; } if (real.size > 500) real.clear(); real.set(x, { v, t: now }); return v; };
const inside = (dir, list) => { const p = fold(dir); return list.some((d) => both(d).some((x) => p === x || p.startsWith(x === '/' ? x : `${x}/`))); };
const failing = (p) => p.checks.filter((c) => c.is === 'fail').map((c) => c.name).sort();
export class Refused extends Error { constructor(message, code) { super(message); this.code = code; } }

const late = (until) => { if (Date.now() > until) throw new Refused('This came too late, so TokTok typed nothing. Look at the agent before you try again.', 'late'); };
export class Collector extends EventEmitter {
  constructor({ getConfig, state, save, terminals = [iterm, tmux], pulls = new Pulls(), watched = () => true }) {
    super();
    Object.assign(this, { getConfig, state, save, pulls, watched, copies: new Copies({ state, save }), all: terminals, terminals: null, agents: new Map(), procs: new Map(), errors: {} });
    this.points = new Points({ shown: (f) => this.#shown(f) });
    this.jobs = new Jobs({ state, save, changed: () => this.publish(), claim, run: (j, text, ready) => (j.start ? this.#begin(j, text) : this.say(this.#planTo(j).key, text, null, ready)) });
  }

  async processes() {
    const out = await sh('/bin/ps', ['-axo', 'pid=,ppid=,tty=,stat=,lstart=,command=']), rows = [], services = [];
    for (const l of out.split('\n')) {
      const m = l.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4}|\w{3}\s+\d+\s+\w{3}\s+[\d:]+\s+\d{4})\s+(.*)$/);
      if (m && isService(m[6]) && m[3].startsWith('?')) services.push(+m[1]);
      if (!m || m[3].startsWith('?')) continue;
      const kind = kindOf(m[6]);
      if (kind) rows.push({ pid: +m[1], ppid: +m[2], tty: m[3].startsWith('/dev/') ? m[3] : `/dev/${m[3]}`, started: Date.parse(m[5]), front: m[4].includes('+') && !m[4].startsWith('T'), kind, resume: m[6].match(/ resume ([\da-f-]{36})\b/)?.[1], dir: m[6].match(/ (?:-C|--cd)[ =](\S+)/)?.[1] });
    }
    const pids = new Set(rows.map((r) => r.pid)), byTty = new Map();
    for (const r of rows) if (!pids.has(r.ppid) && !byTty.has(r.tty)) byTty.set(r.tty, r);
    this.services = services; return byTty;
  }

  // A copy follows the rules of the folder that it comes from.
  #shown(p) { const dir = this.copies.origin(p), { onlyFolders, hideFolders } = this.getConfig(); return Boolean(dir) && (!onlyFolders.length || inside(dir, onlyFolders)) && !inside(dir, hideFolders); }

  // The same for a folder from an old note, that can be a link now, or gone.
  #may(dir) { let real = dir; try { real = realpathSync.native(dir); } catch { /* it is gone */ } return this.#shown(dir) && this.#shown(real); }

  // Working folder and the log files that a process holds open.
  async #files(pids) {
    const out = pids.length ? await lsof( ['-a', '-p', pids.join(','), '-Ffn'], (e) => (this.errors.lsof = e)) : '', found = new Map();
    let p, fd;
    for (const l of out.split('\n')) {
      if (l[0] === 'p') found.set((p = +l.slice(1)), { cwd: null, exe: null, files: [] });
      else if (l[0] === 'f') fd = l.slice(1);
      else if (l[0] === 'n' && p) { if (fd === 'cwd') found.get(p).cwd = l.slice(1); else if (fd === 'txt') found.get(p).exe ??= l.slice(1); else if (/\/\.(codex\/sessions|cursor\/chats|gemini\/antigravity-cli\/(presence|conversations|brain))\//.test(l)) found.get(p).files.push(l.slice(1)); }
    }
    return found;
  }

  async poll() {
    if (!this.terminals) { this.terminals = []; for (const t of this.all) if (await t.available()) this.terminals.push(t); }
    const now = Date.now(), cfg = this.getConfig(), byTty = await this.processes();
    const need = [...byTty.values()].filter((r) => { const k = this.procs.get(r.pid); return !k || (!k.files.length && ['codex', 'cursor', 'antigravity'].includes(r.kind) && now - k.at > 2500) || now - k.at > 20000; }).map((r) => r.pid);
    const codex = [...byTty.values()].filter((r) => r.kind === 'codex'), ask = codex.some((r) => need.includes(r.pid)) ? this.services : [], files = await this.#files([...need, ...ask]);
    for (const pid of need) if (files.has(pid)) this.procs.set(pid, { ...files.get(pid), at: now });
    // The service of Codex can hold the logs of all its windows.
    const shared = ask.flatMap((pid) => files.get(pid)?.files ?? []);
    if (shared.length) {
      const lost = codex.map((r) => ({ ...r, k: this.procs.get(r.pid) })).filter(({ k }) => k && (!k.files.length || k.shared)).map(({ k, ...r }) => ({ ...r, cwd: k.cwd, dir: r.dir && path.resolve(k.cwd ?? '/', r.dir) }));
      for (const [pid, file] of sharedLogs(lost, shared, (this.owners ??= new Map()))) Object.assign(this.procs.get(pid), { files: [file], shared: true });
    }
    // TokTok never reads the screen of an agent that you hide.
    const ttys = [...byTty].filter(([, r]) => this.#shown(this.procs.get(r.pid)?.cwd)).map(([tty]) => tty);
    const lists = await Promise.all(this.terminals.map((t) => t.list(ttys).then((l) => { this.errors[t.name] = null; return l.map((s) => ({ ...s, terminal: t })); }, (e) => { this.errors[t.name] = e.message; return null; })));
    this.errors.none = this.terminals.length ? null : 'TokTok needs iTerm2 or tmux, and it found neither.';
    if ((this.blind = lists.every((l) => l === null))) return this.publish();
    const alive = new Set();
    for (const tab of lists.flat().filter(Boolean)) {
      const p = byTty.get(tab.tty), more = p && this.procs.get(p.pid);
      if (!ttys.includes(tab.tty) || !more) continue;
      // The command `cursor-agent` can start Grok Build. The program file tells which one runs.
      if (p.kind === 'cursor' && /\/\.grok\//.test(more.exe || '')) p.kind = 'grok';
      const key = `${p.kind}-${p.pid}`;
      alive.add(key);
      let a = this.agents.get(key);
      if (!a) { const K = KINDS[p.kind]; a = { key, kind: p.kind, proc: { ...p, ...more }, steps: [], changedAt: null }; a.log = K.Log ? new K.Log(a.proc) : null; this.agents.set(key, a); }
      Object.assign(a.proc, more, { tabName: tab.name });
      this.#read(a, tab, cfg, now);
    }
    // A terminal that did not answer this time has not closed its agents.
    const silent = this.terminals.filter((t, i) => lists[i] === null);
    for (const [k, a] of this.agents) if (!alive.has(k) && !(silent.includes(a.tab?.terminal) && byTty.get(a.proc.tty)?.pid === a.proc.pid)) this.agents.delete(k);
    for (const pid of this.procs.keys()) if (![...byTty.values()].some((r) => r.pid === pid)) this.procs.delete(pid);
    for (const a of this.agents.values()) this.#turn(a);
    this.#resume(now); this.jobs.look([...this.agents.values()], now); this.#github(cfg, now); return this.publish();
  }

  // Saves the files when an agent starts to work, and when it ends. If you typed the message in the terminal, TokTok sees it some seconds later, so it looks if the agent did something already.
  #turn(a) {
    const works = a.group === 'working' || a.state === 'stuck' || a.state === 'approval', was = a.worked; if (a.group === 'waiting' && was) return; a.worked = works; if (was === works) return;
    const from = a.steps.findLastIndex((s) => s.kind === 'user'), text = a.steps[from]?.text ?? ''; if (works && (Date.now() - a.saidAt < 20000 || a.steps.slice(from + 1).some((s) => ['edit', 'run'].includes(s.kind)))) return;
    if (works || was) this.#point(a, works ? 'before' : 'after', text);
  }
  #room(a) { const top = a.git?.top; return top && top !== '/' && top !== process.env.HOME && this.#may(top) ? top : null; }
  // If this fails, the list of states says why. Here nobody waits for an answer.
  async #point(a, why, text, until) { const top = this.#room(a); if (!this.getConfig().points || !top) return; try { await this.points.save(top, why, text, { until }); } catch (e) { if (process.env.TOKTOK_DEBUG) console.error(`${top}: ${e.message}`); } }
  // Where the app of an agent runs, and which programs are agents.
  place(key) { const a = this.get(key), top = a.git?.top ?? a.proc.cwd; return { top: this.#may(top) ? top : a.proc.cwd, agents: [...this.agents.values()].map((x) => x.proc.pid) }; }
  may(dir) { return this.#may(dir); }
  // Tokens and list prices of all open agents. One count at a time, because a log can be large, and more than one page can ask.
  cost() {
    return (this.counting ??= (async () => {
      const agents = []; for (const a of this.agents.values()) { let c = null; try { c = await a.log?.cost?.(); } catch { /* this log changed its form */ } if (this.agents.get(a.key) === a) agents.push({ key: a.key, ...(c?.tokens ? c : { tokens: 0, ...(!a.log?.cost && { silent: true }) }) }); }
      return { date: priceDate, agents };
    })().finally(() => { this.counting = null; }));
  }
  async earlier(key, id) {
    const a = this.get(key), top = this.#room(a); if (!top) throw new Refused('Earlier states need a folder with git, and this one has none.', 'git'); if (!this.getConfig().points) throw new Refused('Earlier states are off. Turn them on in Settings.', 'off');
    try { return id ? await this.points.what(top, id) : { top, states: await this.points.list(top), note: this.points.problem(top) }; } catch (e) { throw new Refused(e.message, e.code || 'point'); }
  }
  async back(key, id, mark) {
    const a = this.get(key), top = this.#room(a); if (!top) throw new Refused('Earlier states need a folder with git, and this one has none.', 'git');
    const works = () => { const b = [...this.agents.values()].find((x) => x.git?.top === top && (x.group === 'working' || x.state === 'stuck' || x.menu)); if (b) throw new Refused(`${KINDS[b.kind].label} works in this folder now. Stop it first.`, 'busy'); }; works(); await this.#queue(a, () => this.#fresh(a)); this.#show(a); works();
    try { return await this.points.back(top, String(id), mark, { stay: [...this.agents.values()].map((x) => x.proc.cwd) }); } catch (e) { throw new Refused(e.message, e.code || 'point'); }
  }
  // A new agent at its time. The folder can be gone or hidden since you planned it.
  async #begin(j, text) {
    const cwd = this.#mine(j.cwd); if (!statSync(cwd).isDirectory()) throw new Refused('This folder does not exist.', 'folder');
    const r = await this.startAll({ kinds: j.start.kinds, cwd: j.cwd, prompt: text, copy: j.start.copy }); if (!r.failed.length) return;
    // "Try now" must not start again what runs already.
    if (!j.repeat) Object.assign(j.start, { kinds: r.kinds, labels: r.kinds.map((k) => KINDS[k].label) }); throw new Refused(r.failed.join('. '), 'start');
  }
  #planTo(j) { const a = same([...this.agents.values()], j.to); if (!a) throw new Refused('This agent is closed.', 'closed'); return a; }
  // Plans a message to an open agent (key), or a new agent (kinds, cwd, copy). after: the agent that must finish first.
  plan({ key, kinds, cwd, copy, first, text, at, repeat, after, answer }) {
    const name = (k) => { const a = this.get(k); return { id: a.id ?? null, key: a.key, began: a.proc.started ?? null, label: `${KINDS[a.kind].label} (${path.basename(this.copies.origin(a.proc.cwd))})` }; }, all = Array.isArray(kinds) ? [...new Set(kinds)].filter((k) => Object.hasOwn(KINDS, k)).slice(0, 8) : [];
    if (!key && !all.length) throw new Refused('Choose an agent.', 'kind'); if (!key) this.#mine(cwd);
    try { this.jobs.add({ text, at, repeat, answer, after: after ? name(after) : null, ...(key ? { to: name(key), cwd: this.get(key).proc.cwd } : { cwd, start: { kinds: all, labels: all.map((k) => KINDS[k].label), copy: copy === true } }) }); } catch (e) { throw e instanceof Refused ? e : new Refused(e.message, e.code); } if (!key && copy === true && first !== undefined) this.#first(this.#mine(cwd), String(first)); return { ok: true };
  }
  unplan(id, again) { try { if (again) this.jobs.again(id); else this.jobs.remove(id); } catch (e) { throw new Refused(e.message, e.code); } return { ok: true }; }

  // Asks GitHub only if you want it, and only while somebody looks at TokTok.
  #github(cfg, now) {
    if (!cfg.pullRequests) this.pulls.clear(); else if (this.watched()) this.pulls.look([...this.agents.values()].map((a) => a.git), now);
    this.errors.gh = cfg.pullRequests ? this.pulls.error : null;
  }
  // If more than one agent works in a branch, its failed checks belong to the one that worked last.
  #failed(a, now) {
    const p = a.pull; if (!p?.fail || !['open', 'draft'].includes(p.state)) return null;
    const id = `${a.git.top} ${a.git.branch}`, names = failing(p), calm = this.state.calm?.[id]; if (calm?.head === p.head && names.every((n) => calm.names.includes(n))) return null;
    // The other checks can fail too, so TokTok waits for them. But a check can also wait for hours, for example for a machine.
    const end = p.failedAt ?? now, mark = `${p.head} ${names} ${p.badAt}`, fails = (this.fails ??= new Map()), old = fails.get(id); if (p.run && now - (p.badAt ?? now) < 900000) return null;
    if (old?.mark !== mark) fails.set(id, { mark, at: end });                              // the same failure keeps its time
    const last = (x) => x.changedAt ?? 0; return [...this.agents.values()].some((x) => x !== a && x.git?.top === a.git.top && x.git.branch === a.git.branch && (last(x) - last(a) || (x.key > a.key ? 1 : -1)) > 0) ? null : fails.get(id).at;
  }
  // "Not now" for the failed checks of this commit. The next commit counts again, and so does another check.
  calm(key) { const a = this.get(key); if (a.pull) { this.state.calm = Object.fromEntries([...Object.entries(this.state.calm ?? {}), [`${a.git.top} ${a.git.branch}`, { head: a.pull.head, names: failing(a.pull) }]].slice(-100)); this.save(); this.#show(a); } return { ok: true }; }

  #read(a, tab, cfg, now) {
    let r = {};
    try { r = a.log?.refresh() || {}; a.logError = null; } catch (e) { a.logError = e.message; r = a.last || {}; }
    a.last = r;
    a.tab = tab;
    a.menu = parseMenu(tab.screen);
    a.menu = complete(a.menu, r.steps);
    a.panel = a.menu ? null : parsePanel(tab.screen, a.plain);
    if (!a.menu && !a.panel) a.plain = tab.screen;
    a.steps = a.log ? this.#asked(a, r, now).flatMap(unfold) : screenSteps(tab.screen);
    const seen = KINDS[a.kind].busy?.(tab.screen) ?? null;    // some agents write their log late, and the screen knows first
    a.busy = seen ?? r.busy ?? (looksBusy(tab.screen) || (!a.log && tab.processing === true));
    if (a.menu) a.busy = false;
    // Claude Code says "dialog open" also for a window that asks nothing, such as /usage.
    a.waiting = r.waiting && !a.menu && !(a.panel && r.waiting === 'dialog open') ? r.waiting : null;
    a.error = r.error || null; const own = a.menu || a.kind !== 'claude' ? null : waitsItself(tab.screen); if (own) { a.busy = false; a.waiting = null; a.error ??= 'The usage limit is reached.'; }
    this.#limits(a, r, now, own);
    if (seen === false && !a.menu && !a.waiting) for (const s of a.steps) s.open = false;
    a.id = r.id; a.model = r.model; a.tokens = r.tokens;
    a.title = r.title || tab.name.replace(/^[^\w~/"'(]+/, '').replace(/ \([\w.-]+\)$/, '');
    // Agents without a clock in their log: note when the state changed.
    const mark = `${a.menu?.sig || ''}|${a.busy}|${a.log ? a.steps.length : a.steps[0]?.text}`;
    if (mark !== a.mark) { a.changedAt = a.mark === undefined ? (a.steps.findLast((s) => s.t)?.t ?? a.proc.started) : now; a.mark = mark; }
    a.since0 = a.menu && a.sigSeen === a.menu.sig ? a.menuSince : a.menu ? (a.menuSince = r.since && r.waiting ? r.since : a.changedAt) : seen === null ? r.since : a.changedAt;
    a.sigSeen = a.menu?.sig;
    a.seenAt = this.state.seen[this.#name(a)];
    a.git = gitAt(a.proc.cwd); a.pull = this.pulls.get(a.git); a.failed = this.#failed(a, now);
    Object.assign(a, { replies: [] }, classify({ ...a, since: a.since0 ?? a.changedAt }, cfg, now));
  }

  // The numbers belong to your account, so all agents of one kind share them.
  #limits(a, r, now, own) {
    const all = (this.state.limits ??= {}), old = all[a.kind];
    if (r.limits && !(old?.at >= r.limits.at)) { all[a.kind] = r.limits; this.save(); }
    if (a.panel && a.panel.text !== a.barsText) {
      const list = readLimits(a.panel.text, now); a.barsText = a.panel.text;
      // A small terminal shows only a part of the window, so keep the bars that it showed a short time ago.
      if (list.length) { all[a.kind] = { at: now, list: [...list, ...(old && now - old.at < 300000 ? old.list.filter((x) => !list.some((y) => y.name === x.name)) : [])] }; this.save(); }
    } else if (!a.panel) a.barsText = null;
    if (!a.error || a.busy || !(own || isLimit(a.error))) a.limit = null;
    // The time of the error itself: "resets 3pm" in an old session that you open again is a time of that day.
    else if (a.limit?.text !== a.error || a.limit.at !== r.errorAt || !a.limit.until) { const base = r.errorAt ?? r.since ?? a.steps.findLast((s) => s.t)?.t ?? now; a.limit = { text: a.error, at: r.errorAt, until: until(a.error, base, all[a.kind]?.list) ?? (own && when(`resets ${own[1]}`, now)) }; }
    if (a.limit) a.limit.own = Boolean(own);
  }
  // Your choice is for one limit. The next limit of the same agent asks again. The setting for all agents leaves out an old session that you open after its limit ended.
  #choice(a) { const v = this.state.later?.[this.#name(a)]; return v && Math.abs(v.end - a.limit?.until) < 6e5 ? v : {}; }
  #planned(a) { return Boolean(a.limit?.until) && !a.limit.own && (this.#choice(a).on ?? (this.getConfig().continueAfterLimit && !(a.proc.started > a.limit.until))) && !(this.state.later?.[this.#name(a)]?.last >= a.limit.until); }
  // true: an agent waits for its limit, and the time comes soon. Then this computer should not sleep.
  get waits() { return this.jobs.soon() || [...this.agents.values()].some((a) => (this.#planned(a) || a.limit?.own) && a.limit.until - Date.now() < 12 * 36e5 && Date.now() - a.limit.until < 6e5); }
  #later(a, v) { v = { last: this.state.later?.[this.#name(a)]?.last, ...v, end: a.limit?.until ?? null }; const all = { ...this.state.later }; delete all[this.#name(a)]; this.state.later = Object.fromEntries([...Object.entries(all), [this.#name(a), v]].slice(-60)); this.save(); }
  later(key, on, now) {
    const a = this.get(key); if (!a.limit) throw new Refused('This agent does not wait for a limit now.', 'limit');
    if (now) return this.#go(a); this.#later(a, { on: Boolean(on) }); this.publish(); return { ok: true };
  }
  // First the note, so that a new start of TokTok cannot send it again. The agent can go on in the last moment, so TokTok looks again before it types.
  async #go(a) {
    const { until: end } = a.limit, was = this.state.later?.[this.#name(a)]?.last; this.#later(a, { ...this.#choice(a), last: Date.now() });
    return this.say(a.key, this.getConfig().limitText, null, () => a.state === 'limit' && !a.panel && !a.limit.own && a.limit.until === end && !(Date.now() - a.saidAt < 10000)).catch((e) => { if (e.code === 'late') this.#later(a, { ...this.#choice(a), last: was }); throw e; });
  }
  // Sends one message to each agent that you chose, one minute after its limit ends. Only while it still stands there, and never into a menu or a window. After a day it is too late.
  #resume(now) {
    for (const a of this.agents.values()) {
      if (a.state !== 'limit' || a.panel || a.resumes || now - a.saidAt < 10000 || !this.#planned(a) || now < a.limit.until + 60000 || now > a.limit.until + 864e5) continue;
      a.resumes = true; this.#go(a).catch((e) => { if (e.code === 'late') return; if (a.limit) this.#later(a, { note: e.message }); this.publish(); }).finally(() => { a.resumes = false; });
    }
  }
  // Opens the usage window in an agent that does nothing now, reads the bars, and closes it.
  async checkLimits(kind) {
    const K = KINDS[kind]; if (!K?.bars) throw new Refused('TokTok cannot ask this agent for its limits.', 'limit');
    const rest = { idle: 0, done: 1, trouble: 2 }, a = [...this.agents.values()].filter((x) => x.kind === kind && x.group in rest && x.state !== 'stuck' && !x.limit?.own).sort((x, y) => rest[x.group] - rest[y.group])[0];
    if (!a) throw new Refused(`TokTok asks an open ${K.label} agent that does nothing now. There is none.`, 'agent');
    const from = Date.now(), fresh = () => this.state.limits?.[kind]?.at >= from; await this.say(a.key, '/usage', null, () => a.group in rest && a.state !== 'stuck' && !a.limit?.own);
    // The bars can come one after the other. The window must close, also if the terminal fails one time.
    try { for (let i = 0, more = 0; i < 24 && more < 3; i++) { await wait(500); await this.#queue(a, () => this.#fresh(a)); this.#show(a); if (fresh()) more++; } }
    finally { const shut = () => this.#queue(a, async () => { await this.#fresh(a); await this.#shut(a); }); await shut().catch(() => wait(700).then(shut)); }
    if (!fresh()) throw new Refused(`TokTok found no numbers in the window of ${K.label}. Open the terminal to check.`, 'limit');
    return { ok: true };
  }
  #bars() {
    const open = new Set([...this.agents.values()].map((a) => a.kind));
    return Object.entries(KINDS).filter(([k, K]) => K.Log && (open.has(k) || this.state.limits?.[k])).map(([kind, K]) => ({ kind, label: K.label, logo: K.logo, ask: Boolean(K.bars), ...(this.state.limits?.[kind] ?? { at: null, list: [] }) }));
  }

  // Puts the commands that you sent from TokTok, and what the screen showed for them, between the steps of the log.
  #asked(a, r, now) {
    const steps = [...(r.steps ?? [])], gone = a.log.dropped || 0; if (!a.asked?.length) return steps;
    if (r.id && a.asked.at(-1).id && r.id !== a.asked.at(-1).id) { a.asked = []; return steps; }
    const word = (s) => (s.cmd ?? s.text ?? '').split(/\s/)[0], inLog = (x) => (r.steps ?? []).slice(Math.max(0, x.at - gone)).find((s) => ['user', 'screen'].includes(s.kind) && word(s) === word(x.step));
    const x = a.asked.at(-1);
    if (a.panel && !x.done) { x.step.text = a.panel.text; x.window = true; }
    else if (x.window || r.busy || now - x.step.t > 15000) x.done = true;
    else if (!x.done && !a.menu && now - x.step.t > 1200) { const t = printed(x.before, a.tab.screen, x.step.cmd); if (t && t === x.step.text) x.done = true; x.step.text = t; }
    // The log can hold the same command: a skill, or one that Claude Code answered. A window tells more than its line "closed".
    a.asked = a.asked.filter((y) => { const l = inLog(y); if (l?.kind === 'screen' && y.window) steps.splice(steps.indexOf(l), 1); return !l || (l.kind === 'screen' && y.window); });
    for (const y of a.asked.toReversed()) steps.splice(Math.max(0, Math.min(steps.length, y.at - gone)), 0, y.step);
    return steps;
  }

  // The session id survives a restart of TokTok. The process id does not.
  #name(a) { return a.id || a.key; }

  publish() {
    const now = Date.now(), cfg = this.getConfig();
    const shown = rank([...this.agents.values()], cfg);
    const agents = shown.map((a) => ({ ...this.#view(a, now), snoozed: isSnoozed(a, this.state.snoozed[this.#name(a)], cfg, now) }));
    const copies = Object.entries(this.copies.all).map(([dir, { from, branch, kind, task, title, at }]) => ({ path: dir, from, branch, kind, label: KINDS[kind]?.label ?? kind, logo: KINDS[kind]?.logo ?? null, task, title, at })).filter((c) => this.#shown(this.copies.work(c.path)));
    this.snapshot = { agents, blind: this.blind, copies, jobs: this.jobs.view((d) => this.#may(d)), limits: this.#bars(), errors: Object.entries(this.errors).filter(([, v]) => v).map(([, v]) => v) };
    const stamp = JSON.stringify(this.snapshot, (k, v) => (k === 'why' ? undefined : v)) + agents.map((a) => a.why).join();
    if (stamp !== this.stamp) { this.stamp = stamp; this.emit('change', this.snapshot); }
    return this.snapshot;
  }

  #view(a, now) {
    const copy = this.copies.at(a.proc.cwd), home = this.copies.origin(a.proc.cwd), steps = a.steps.slice(-80), lastUser = steps.findLastIndex((s) => s.kind === 'user'), name = this.#name(a);
    this.#photos(a, steps);
    for (const s of steps) if (s.kind === 'run' && !s.open && s.picFile === undefined) s.picFile = picture(s, a.proc.cwd);
    return {
      key: a.key, id: a.id, kind: a.kind, label: KINDS[a.kind].label, logo: KINDS[a.kind].logo, maker: makerOf(a.model, a.kind), model: a.model, tokens: a.tokens,
      title: cut(a.title, 120), cwd: a.proc.cwd, home, folder: path.basename(home), copy: copy && { path: copy.path, task: copy.task }, group: a.group, state: a.state, since: a.since, why: why(a, now), facts: facts(steps),
      branch: a.git?.branch ?? null, pull: a.pull, error: a.error, limit: a.limit && { until: a.limit.until, planned: this.#planned(a), own: a.limit.own, note: this.#choice(a).note }, menu: a.menu && { kind: a.menu.kind, title: a.menu.title, command: a.menu.command, part: a.menu.part, context: a.menu.context, edit: a.menu.edit && { ...a.menu.edit, file: path.relative(a.proc.cwd, path.resolve(a.proc.cwd, a.menu.edit.file)) }, sig: a.menu.sig, options: a.menu.options.map(({ label, note, checked, free }) => ({ label, note, checked, ...(free && { free: true }) })), loss: this.#loss(a, now) },
      panel: a.panel && { title: a.panel.title, text: a.panel.text, keys: a.panel.keys },
      needsTerminal: Boolean(a.waiting), replies: a.replies || [], pinned: this.state.pins.includes(name), hearts: this.state.hearts[name] || 0,
      chats: a.steps.filter((s) => ['say', 'user', 'screen'].includes(s.kind)).length, turn: lastUser + 1,
      steps: steps.map((s, i) => ({ ...s, was: undefined, n: (a.log?.dropped || 0) + a.steps.length - steps.length + i, file: s.file && (path.relative(a.proc.cwd, s.file).startsWith('..') ? path.basename(s.file) : path.relative(a.proc.cwd, path.resolve(a.proc.cwd, s.file))), image: s.image ? true : undefined, photo: s.kind === 'user' && s.picFile ? true : undefined, pic: s.kind === 'run' && s.picFile ? path.relative(a.proc.cwd, s.picFile) : undefined, picFile: undefined, full: undefined })),
      cols: a.tab.cols, rows: a.tab.rows, terminal: a.tab.terminal.label, logError: a.logError,
    };
  }

  // Counting many files takes time, so keep the answer for some seconds.
  #loss(a, now) { const cmd = a.menu.command; if (a.lost?.cmd !== cmd || now - a.lost.at > 5000) a.lost = { cmd, at: now, is: loss(cmd, a.proc.cwd) }; return a.lost.is; }

  get(key) { const a = this.agents.get(key); if (!a) throw new Refused('This agent is closed.', 'closed'); return a; }

  // Reads the screen again right now. Nothing may be typed on old knowledge.
  async #fresh(a, write = false) {
    const tab = (await a.tab.terminal.list([a.proc.tty])).find((s) => s.id === a.tab.id);
    const p = (await this.processes()).get(a.proc.tty);
    if (!tab || p?.pid !== a.proc.pid) throw new Refused('This agent is closed.', 'closed');
    // A paused agent, or one that runs without its own screen, does not read the keys. The shell would run them as a command.
    if (write && (p.front === false || await cooked(a.proc.tty))) throw new Refused('This agent does not read its terminal now. Open the terminal to check.', 'front');
    a.tab = { ...tab, terminal: a.tab.terminal };
    return parseMenu(tab.screen);
  }

  // Shows the new state of one agent at once. The next full round can be a second away.
  #show(a) { if (this.agents.get(a.key) !== a) return; this.#read(a, { ...a.tab, tty: a.proc.tty }, this.getConfig(), Date.now()); this.publish(); }

  async screen(key) { const a = this.get(key); await this.#fresh(a); return { screen: a.tab.screen, cols: a.tab.cols, rows: a.tab.rows }; }

  // One write at a time per agent, so two quick taps cannot mix their keys.
  #queue(a, job) { const run = (a.lock || Promise.resolve()).then(job, job); a.lock = run.catch(() => {}); return run; }

  answer(key, sig, index, text = '', until = Infinity) {
    const a = this.get(key);
    return this.#queue(a, async () => {
      const menu = await this.#fresh(a, true); late(until);
      if (!menu) throw new Refused('The menu is gone. Someone answered it already.', 'gone');
      if (menu.sig !== sig || !menu.options[index]) throw new Refused('The menu changed. Read it again before you answer.', 'changed');
      if (menu.options[index].free) return this.#own(a, menu, index, text, until);
      for (const k of menu.options[index].keys) { await a.tab.terminal.write(a.tab.id, k); await wait(70); }
      for (let i = 0; i < 12; i++) { await wait(200); const now = await this.#fresh(a); if (now?.sig !== sig || now.options[index].checked !== menu.options[index].checked) { this.#show(a); return { ok: true, label: menu.options[index].label }; } }
      if (menu.options[index].checked !== undefined) return { ok: true, label: menu.options[index].label };
      throw new Refused('The agent did not react to this answer. Open the terminal to check.', 'stuck');
    });
  }

  // "Type something else": the cursor goes to the field, then your words, and Enter only after the screen shows them.
  // A digit in your words would pick a choice if the field did not have the cursor, so TokTok types nothing before it sees the cursor there.
  // Your words can be on the screen already, for example as a choice. So they count as typed only when they show one more time than before.
  async #own(a, menu, index, words, until) {
    const text = String(words ?? '').replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000), want = text.replace(/\s+/g, '').slice(0, 24), seen = () => a.tab.screen.replace(/[\s│┃]+/g, '').split(want).length - 1;
    if (!text) throw new Refused('Write your answer first.', 'empty');
    for (const k of menu.options[index].keys) { await a.tab.terminal.write(a.tab.id, k); await wait(70); }
    let now = menu;
    for (let i = 0; i < 12 && now?.sig === menu.sig && now.cursor !== index; i++) { await wait(150); now = await this.#fresh(a); }
    if (now?.sig !== menu.sig || now.cursor !== index) { this.#show(a); throw new Refused('The cursor did not get to "Type something else", so TokTok typed nothing. Open the terminal to check.', 'stuck'); }
    const before = seen(); late(until); await a.tab.terminal.write(a.tab.id, text);
    let typed = null;
    for (let i = 0; i < 12 && !typed; i++) { await wait(150); const m = await this.#fresh(a); if (seen() > before) typed = m ?? {}; }
    if (!typed) { this.#show(a); throw new Refused('The agent does not show your words, so TokTok did not press Enter. Open the terminal to check.', 'stuck'); }
    late(until); await a.tab.terminal.write(a.tab.id, KEY.enter);
    for (let i = 0; i < 12; i++) { await wait(200); const m = await this.#fresh(a); if (!m || m.sig !== typed.sig) { this.#show(a); return { ok: true, label: text }; } }
    this.#show(a); throw new Refused('The agent did not take your answer. Open the terminal to check.', 'stuck');
  }

  // photo: a JPEG as base64 text, or nothing. extra: { name, data }, any other file. only: a message that TokTok sends by itself goes out only if this is still true.
  // until: after this time, TokTok types nothing, because the page gave up already.
  say(key, text, photo, only, extra, until = Infinity) {
    const a = this.get(key), bytes = photo ? photoOf(photo) : null; if (photo && !bytes) throw new Refused('This is not a picture that TokTok can send.', 'photo');
    const more = extra ? fileOf(extra) : null; if (extra && !more) throw new Refused('TokTok can send a file with up to 10 MB, and not an empty one.', 'file');
    // Only text and line breaks. Control characters could press keys.
    let t = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ').trim().slice(0, 20000) || (bytes ? 'Look at this picture.' : more ? 'Look at this file.' : '');
    if (!t) throw new Refused('The message is empty.', 'empty');
    return this.#queue(a, async () => {
      // The files first, because this can take some seconds. After that, TokTok reads the screen again.
      if (a.group !== 'working' && !/^\/\w+$/.test(t)) await Promise.race([this.#point(a, 'before', t, Date.now() + 5000), new Promise((r) => setTimeout(r, 5000).unref())]);
      // Nothing is typed yet, so a planned message can try again after a short failure of the terminal.
      if (await this.#fresh(a, true).catch((e) => { throw e instanceof Refused ? e : new Refused(e.message, 'mute'); })) throw new Refused('A menu is open. Answer it first, because typed text could pick a choice.', 'menu');
      if (only) { this.#show(a); if (!only()) throw new Refused('The agent goes on already.', 'late'); }
      late(until); await this.#shut(a); if (attached(a.tab.screen)) throw new Refused('The input line of the agent already has a picture. Open the terminal to check.', 'draft');
      if (more) t = `${t}\n\nFile: ${saveFile(more)}`;                                          // each agent can open a path
      const before = a.tab.screen, file = bytes && await this.#attach(a, savePhoto(bytes)), command = !file && /^\/[\w:.-]+( [^\n]*)?$/.test(t);
      // As a paste, the text cannot press keys if a menu opens at this moment. Commands such as /compact work only as typed text.
      if (!file && /^[/!]\S*[^\n]*$/.test(t)) await a.tab.terminal.write(a.tab.id, t); else await a.tab.terminal.paste(a.tab.id, file ? ` ${t}` : t);
      await wait(Math.min(1200, 250 + t.length / 4));
      // An agent that still starts can lose the text. So wait until its screen shows it.
      for (let i = 0; ; i++) {
        if (await this.#fresh(a)) throw new Refused('A menu opened while TokTok typed. The text was not sent. Open the terminal to check.', 'menu');
        if (shows(a.tab.screen, t)) break;
        if (i === 6) throw new Refused('The agent does not show your text, so nothing is sent. It may still be starting. Try again, or open the terminal to check.', 'stuck');
        await wait(500);
      }
      // For a message that TokTok sends by itself, the input line must hold this message and nothing else.
      const now = inputText(a.tab.screen), draft = draftBefore(a.tab.screen, t) || (only && !command && tight(now) !== tight(t) && !/^\[Pasted[^\]]*\]$/i.test(now) ? now || '?' : '');
      if (file ? tight(draft).replace(tight(file), '').replace(ATTACHED, '') : draft) throw new Refused(`The input line already had the text "${cut(draft, 60)}". ${!file && t.length < 13 && await this.#undo(a, t) ? 'So nothing is sent.' : 'Your message is now behind it, and nothing is sent.'} Open the terminal to check.`, 'draft');
      // An agent can get its real name only with this message, so the picture also stands under the key.
      if (file) { const all = (this.state.photos ??= {}); for (const n of new Set([this.#name(a), a.key])) all[n] = [...(all[n] ?? []), { text: t, file, t: Date.now() }].slice(-30); this.save(); }
      await a.tab.terminal.write(a.tab.id, KEY.enter); a.sent = t; a.saidAt = Date.now();
      if (command && a.log) (a.asked = (a.asked ?? []).slice(-9)).push({ step: screenStep(t, '', { t: Date.now() }), id: a.id, at: (a.log.dropped || 0) + (a.last?.steps ?? a.steps).length, before });
      const unsent = KINDS[a.kind].unsent;
      for (let i = 0; unsent; i++) {
        await wait(700);
        // After Enter the message is out. A terminal that does not answer now must not make TokTok send it again.
        if (await this.#fresh(a).catch(() => 'gone') || !unsent(a.tab.screen, t, file)) break;
        if (i === 6) throw new Refused('The message is typed, but the agent did not take it. Open the terminal and press Enter.', 'stuck');
        await a.tab.terminal.write(a.tab.id, KEY.enter);
      }
      wait(400).then(() => this.#fresh(a)).then(() => this.#show(a)).catch(() => {});
      return { ok: true };
    });
  }

  // Takes back a short command, letter by letter, and only while the input line ends with it.
  async #undo(a, t) {
    for (let i = t.length; i > 0; i--) { if (!tight(inputText(a.tab.screen)).endsWith(tight(t.slice(0, i)))) return false; await a.tab.terminal.write(a.tab.id, '\x7f'); await wait(80); if (await this.#fresh(a)) return false; }
    return true;
  }

  // Each agent turns the pasted path of a picture into an attached picture. One that cannot do this keeps the path as text, and can open it.
  async #attach(a, file) {
    await a.tab.terminal.paste(a.tab.id, file);
    for (let i = 0; i < 16; i++) {
      await wait(400); if (await this.#fresh(a)) throw new Refused('A menu opened while TokTok sent the picture. The message was not sent. Open the terminal to check.', 'menu');
      if (attached(a.tab.screen) || (i > 3 && tight(inputText(a.tab.screen)).includes(tight(path.basename(file))))) return file;
    }
    throw new Refused('The agent did not take the picture, so nothing is sent. It may still be starting. Try again, or open the terminal to check.', 'stuck');
  }
  // Shows the pictures that you sent next to your messages. The log of an agent has only a mark for them, or the path.
  // Each picture belongs to one message: the first one after it with the same words. TokTok notes the time of that message.
  #photos(a, steps) {
    const all = [a.id, a.key].flatMap((n) => this.state.photos?.[n] ?? []); if (!all.length) return;
    const said = steps.filter((s) => s.kind === 'user'), used = new Set(said.map((s) => s.picFile)), flat = a.kind === 'cursor' || (said.length > 1 && new Set(said.map((s) => s.t)).size === 1); // some logs have no time for each message
    for (const s of said) if (s.picFile === undefined) {
      const words = (x) => tight(s.text.replaceAll(x.file, '').replace(ATTACHED, '')), same = (x) => { const w = words(x), t = tight(x.text); return w === t || (w.length > 1000 && t.startsWith(w.replace(/…$/, ''))); };
      const p = all.find((x) => !used.has(x.file) && (x.at && !flat ? x.at === s.t : s.t >= x.t - 1000) && same(x)); s.picFile = p?.file ?? null;
      if (p) { used.add(p.file); s.was = s.text; s.text = p.text; if (!p.at) { for (const x of all) if (x.file === p.file) x.at = s.t; this.save(); } }
    }
  }

  // An open window takes the keys, so a message would get lost in it. Esc closes a window. It could also refuse a question, so TokTok presses it only if the window asks nothing or if you opened it here.
  async #shut(a) {
    const panel = parsePanel(a.tab.screen, a.plain); if (!panel) return;
    if (panel.asks && !(a.asked?.at(-1)?.window && !a.asked.at(-1).done)) throw new Refused(`The window "${panel.title}" is open in this agent. Close it first.`, 'window');
    for (let i = 0; i < 2; i++) { await a.tab.terminal.write(a.tab.id, KEY.esc); for (let k = 0; k < 5; k++) { await wait(200); if (await this.#fresh(a)) throw new Refused('A menu is open. Answer it first, because typed text could pick a choice.', 'menu'); if (!parsePanel(a.tab.screen, a.plain)) { this.#show(a); return; } } }
    throw new Refused(`The window "${panel.title}" does not close. Open the terminal to check.`, 'window');
  }

  // The keys of an open window. Without a window the same keys could stop the agent, so TokTok looks again before it presses one.
  panel(key, name) {
    const a = this.get(key); if (!Object.hasOwn(PANEL_KEYS, name)) throw new Refused('Unknown key.', 'key');
    return this.#queue(a, async () => {
      if (await this.#fresh(a, true) || !parsePanel(a.tab.screen, a.plain)) { this.#show(a); throw new Refused('This window is closed already.', 'gone'); }
      const was = a.tab.screen; await a.tab.terminal.write(a.tab.id, PANEL_KEYS[name]);
      for (let i = 0; i < 6; i++) { await wait(150); await this.#fresh(a); if (a.tab.screen !== was) break; }
      this.#show(a); return { ok: true };
    });
  }

  // All changes in the folder of an agent, or the lines of one file.
  async changes(key, file) {
    const { cwd } = this.get(key).proc, shown = (f) => this.#shown(f), base = this.copies.at(cwd)?.base;
    try { return await (file ? change(cwd, file, shown, base) : changes(cwd, shown, base)); } catch (e) { throw new Refused(e.message, e.code || 'git'); }
  }
  // The files of the project: from the top of its repository, or from the folder of the agent.
  #top(a) { const { cwd } = a.proc, top = gitAt(cwd)?.top; return top && top !== '/' && top !== process.env.HOME && this.#may(top) ? top : cwd; }
  #look(key, job) { const a = this.get(key); try { return job(this.#top(a), (f) => this.#shown(f), a.proc.cwd); } catch (e) { throw new Refused(e.message, e.code || 'file'); } }
  files(key, dir) { return this.#look(key, (top, shown, cwd) => files(top, dir ?? path.relative(top, cwd), shown)); }
  // An agent names a file from its own folder, and sometimes from the top.
  file(key, name) { return this.#look(key, (top, shown, cwd) => { const from = (d) => file(top, path.resolve(d, String(name)), shown); try { return from(top); } catch (e) { if (cwd === top || e.code !== 'file') throw e; return from(cwd); } }); }
  picture(key, name) { return this.#look(key, (top, shown) => pictureFile(top, name, shown)); }
  commands(key) { const a = this.get(key); return { commands: commandsOf(a.kind, a.proc.cwd, a.log?.skills?.()) }; }

  // Ends the work of this moment. In an idle agent the same keys can close it, so TokTok looks again before it presses them.
  stop(key) {
    const a = this.get(key), rest = 'This agent does not work now, so there is nothing to stop.';
    return this.#queue(a, async () => {
      if (!(await this.#fresh(a, true))) await this.#shut(a);
      for (const k of KINDS[a.kind].stop ?? [KEY.esc]) {
        const menu = await this.#fresh(a, true); this.#show(a);
        if (menu) throw new Refused('A menu is open. Pick an answer there.', 'menu');
        if (a.group !== 'working' && a.state !== 'stuck') throw new Refused(rest, 'idle');
        await a.tab.terminal.write(a.tab.id, k); await wait(150);
      }
      for (let i = 0; i < 20; i++) { await wait(300); await this.#fresh(a); this.#show(a); if (a.group !== 'working' && a.state !== 'stuck') { await this.#takeBack(a); return { ok: true }; } }
      throw new Refused('The agent did not stop yet. Open the terminal to check.', 'stuck');
    });
  }

  // Some agents put your last message back into the input line when they stop. There it would mix with your next one.
  // So TokTok deletes it, but only if it is exactly that message. Ctrl+U deletes one line.
  async #takeBack(a) {
    const mine = [a.sent, ...(({ was, text } = {}) => [was, text])(a.steps.findLast((s) => s.kind === 'user'))].filter(Boolean).map(tight); await wait(300);
    if (await this.#fresh(a)) return; let was = tight(inputText(a.tab.screen)); if (!was || !mine.includes(was)) return;
    for (let i = 0; i < 40; i++) {
      await a.tab.terminal.write(a.tab.id, KEY.ctrlU); await wait(120); if (await this.#fresh(a)) return;
      const now = tight(inputText(a.tab.screen)); if (!now || now === was || !was.startsWith(now)) return; was = now;
    }
  }

  // Raw keys, only from the terminal view, where you see the real screen.
  key(key, name, until = Infinity) { const a = this.get(key); if (!KEY[name]) throw new Refused('Unknown key.', 'key'); return this.#queue(a, async () => { await this.#fresh(a, true); late(until); await a.tab.terminal.write(a.tab.id, KEY[name]); return { ok: true }; }); }
  type(key, text, until = Infinity) { const a = this.get(key); const t = String(text).replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 4000); return this.#queue(a, async () => { await this.#fresh(a, true); late(until); await a.tab.terminal.write(a.tab.id, t); return { ok: true }; }); }

  async heart(key, text, approves = false, until = Infinity) {
    const a = this.get(key), n = this.#name(a);
    if (text) {
      // A thumbs up can read as "yes" when the agent asks something. Read the log again, then decide.
      if (!approves) { await this.#fresh(a); this.#show(a); const last = a.steps.findLast((s) => s.kind !== 'screen'); if (['asks', 'question'].includes(a.state) || (last?.kind === 'say' && endsWithQuestion(last.text))) throw new Refused('This agent asks you something, and a heart could count as a yes. Answer it in Chat.', 'asks'); }
      await this.say(key, text, null, null, null, until);
    }
    this.state.hearts[n] = (this.state.hearts[n] || 0) + 1;
    this.save(); this.publish();
    return { ok: true, hearts: this.state.hearts[n] };
  }

  seen(key) { const a = this.get(key); this.state.seen[this.#name(a)] = Date.now(); this.save(); return { ok: true }; }
  pin(key) { const n = this.#name(this.get(key)), p = this.state.pins; const i = p.indexOf(n); if (i < 0) p.push(n); else p.splice(i, 1); this.save(); this.publish(); return { ok: true, pinned: i < 0 }; }
  snooze(key, minutes) { const n = this.#name(this.get(key)); if (minutes) this.state.snoozed[n] = { at: Date.now(), until: Date.now() + minutes * 60000 }; else delete this.state.snoozed[n]; this.save(); this.publish(); return { ok: true }; }
  async focus(key) { const a = this.get(key); await a.tab.terminal.focus(a.tab.id); return { ok: true }; }

  closed(cwd) {
    const open = new Set([...this.agents.values()].map((a) => a.id)), out = [];
    for (const [kind, K] of Object.entries(KINDS)) { if (!K.Log) continue; try { for (const s of K.Log.closed(cwd)) if (!open.has(s.id)) out.push({ ...s, kind, label: K.label, logo: K.logo }); } catch { /* this agent has no history here */ } }
    return out.sort((x, y) => y.t - x.t).slice(0, 30);
  }

  // Looks for words in all chats on this computer, also in those of agents that are closed. A new search ends the one before it.
  async search(q) {
    const mine = (this.seeks = (this.seeks ?? 0) + 1), kinds = Object.entries(KINDS).filter(([, K]) => K.Log?.old).map(([k, K]) => [k, K.Log]);
    const r = await search(q, { kinds, shown: (dir) => this.copies.known(dir) && this.#may(dir), stopped: () => this.seeks !== mine }), open = new Map([...this.agents.values()].map((a) => [a.id, a.key]));
    return { ...r, list: r.list.map((x) => ({ ...x, key: open.get(x.id) ?? null, label: KINDS[x.kind].label, logo: KINDS[x.kind].logo, home: this.copies.origin(x.cwd), there: existsSync(x.cwd) })) };
  }

  // Starts a new agent, or opens a closed session again, in a new terminal tab.
  // One task for one or more agents. copy: each one works in its own copy of the folder.
  // first: a command that you typed, for example "npm install". It runs in each new copy before the agent starts, and TokTok remembers it for this repository.
  #first(cwd, first) {
    const from = this.copies.origin(gitAt(cwd)?.top ?? cwd), all = (this.state.setup ??= {}); if (first === undefined) return all[from] ?? '';
    const t = String(first).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, 4000); delete all[from]; if (t) all[from] = t; for (const k of Object.keys(all).slice(0, -200)) delete all[k]; this.save(); return t;
  }
  async issues(cwd, n) {
    const dir = this.#mine(cwd); if (!this.getConfig().pullRequests) throw new Refused('For issues, turn on "Pull requests and checks" in Settings.', 'off');
    try { return n ? await issue(dir, n) : { issues: await issues(dir) }; } catch (e) { throw new Refused(e.message, 'github'); }
  }
  async startAll({ kinds, cwd, prompt, copy, first }) {
    const all = [...new Set(kinds)].filter((k) => Object.hasOwn(KINDS, k)).slice(0, 8); if (!all.length) throw new Refused('Choose an agent.', 'kind');
    if (!prompt?.trim() && (copy || all.length > 1)) throw new Refused('Write what the agents should do.', 'text');
    let dirs = all.map(() => cwd), run = ''; if (copy) run = this.#first(this.#mine(cwd), first); if (copy) try { dirs = await this.copies.make(cwd, all, prompt.trim().split('\n')[0], randomBytes(5).toString('hex')); } catch (e) { throw new Refused(e.message, e.code || 'copy'); }
    const folders = [], failed = [];
    for (const [i, kind] of all.entries()) try { await this.start({ kind, cwd: dirs[i], prompt, first: run }); folders.push(dirs[i]); } catch (e) { failed.push([`${KINDS[kind].label}: ${e.message}`, e, kind]); if (copy) await this.removeCopy(this.copies.at(dirs[i]).path).catch(() => {}); }
    if (!folders.length) throw failed[0][1];
    return { ok: true, folders, failed: failed.map(([text]) => text), kinds: failed.map(([,, kind]) => kind) };
  }
  // A folder that you hide stays hidden here too, also if its name comes through a link.
  #mine(cwd) { let dir; try { dir = realpathSync.native(cwd); } catch { throw new Refused('This folder does not exist.', 'folder'); } if (!this.#may(cwd)) throw new Refused('Your settings hide this folder.', 'hidden'); return dir; }
  async about(cwd) { const dir = this.#mine(cwd); return { ...await this.copies.about(dir), first: this.#first(dir) }; }
  // The results of one task, side by side.
  async compare(task) {
    const mine = Object.entries(this.copies.all).filter(([dir, c]) => c.task === task && this.#shown(this.copies.work(dir))); if (!mine.length) throw new Refused('There are no copies of this task.', 'copy');
    return { title: mine[0][1].title, from: mine[0][1].from, copies: await Promise.all(mine.map(async ([dir, c]) => {
      const a = [...this.agents.values()].find((x) => this.copies.at(x.proc.cwd)?.path === dir), there = existsSync(dir), r = await changes(dir, (f) => this.#shown(f), c.base).then((x) => (x.git ? x : { error: 'This folder has no git any more.' }), (e) => ({ error: e.message })), files = r.files ?? [], sum = (k) => files.reduce((n, f) => n + (f[k] || 0), 0);
      return { path: dir, branch: c.branch, ...(there && !r.error && await this.copies.tip(dir).catch(() => null)), key: a?.key ?? null, label: KINDS[c.kind]?.label ?? c.kind, logo: KINDS[c.kind]?.logo ?? null, there, error: there ? r.error ?? null : null, files: files.length + (r.more ?? 0), plus: sum('plus'), minus: sum('minus'), commits: r.commits ?? 0, open: r.error ? 0 : await left(dir, false).then((l) => l.open, () => 0), facts: a ? facts(a.steps) : '', said: a ? cut(a.steps.findLast((s) => s.kind === 'say')?.text ?? '', 600) : '' };
    })) };
  }
  async removeCopy(dir, yes) {
    if (!this.#shown(this.copies.work(dir))) throw new Refused('TokTok did not make this copy.', 'copy');
    // An agent can run here without a card, for example in a terminal that TokTok does not know.
    const pids = [...(await this.processes()).values()].map((r) => r.pid), runs = [...(await this.#files(pids)).values(), ...[...this.agents.values()].map((a) => a.proc)];
    if (runs.some((p) => p.cwd && this.copies.at(p.cwd)?.path === dir)) throw new Refused('An agent is still open in this copy. Close it in its terminal first.', 'open');
    try { const r = await this.copies.remove(dir, yes); this.publish(); const { files, ...more } = r; return { ...more, names: files?.filter((f) => [f.name, f.was ?? f.name].every((n) => this.#shown(path.join(dir, n)))).slice(0, 4).map((f) => f.name) }; } catch (e) { throw new Refused(e.message, e.code || 'copy'); }
  }
  async start({ kind, cwd, prompt, resume, first }) {
    const K = Object.hasOwn(KINDS, kind) && KINDS[kind];
    if (!K) throw new Refused('Unknown agent.', 'kind');
    const words = resume ? K.Log?.resume(resume) : K.Log ? K.Log.start(prompt) : [K.bin];
    if (!words) throw new Refused('This agent cannot open old sessions.', 'kind');
    const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`, shell = process.env.SHELL || '/bin/zsh';
    const unset = this.getConfig().unsetEnv.filter((n) => /^\w+$/.test(n)).map((n) => `unset ${n}; `).join('');
    const line = `command -v ${q(words[0])} >/dev/null || { echo ${q(`${K.label} is not installed: the command "${words[0]}" does not exist.`)}; exec ${shell}; }\ncd ${q(cwd)} && ${first ? `{ TOKTOK_FROM=${q(this.copies.origin(cwd))} ${shell} -c ${q(first)} || echo ${q('TokTok: the first command did not work. The agent starts now.')}; } && ` : ''}${unset}exec ${words.map(q).join(' ')}`;
    const near = [...this.agents.values()].find((a) => a.proc.cwd === cwd) || [...this.agents.values()][0];
    const terminal = near?.tab.terminal || this.terminals[0];
    if (!terminal) throw new Refused('TokTok found no terminal that it can use.', 'terminal');
    // Terminals read quote marks in a command in different ways. A script file, which deletes itself, keeps the message as it is.
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const file = path.join(DIR, `start-${randomBytes(6).toString('hex')}.sh`);
    writeFileSync(file, `rm -f ${q(file)}\n${line}\n`, { mode: 0o600 });
    await terminal.open(`${shell} -li ${/^[\w/.+-]+$/.test(file) ? file : `"${file}"`}`, near?.tab.id || '');
    return { ok: true };
  }
}

// The screen may show only a part of a command. The log has all of it, so take it from there when both agree.
export function complete(menu, steps) {
  if (menu?.kind !== 'approval') return menu;
  // An agent can send many calls at once, and the menu is for one of them. Only what the screen shows decides which one.
  const open = (steps ?? []).filter((s) => s.open), squash = (x) => String(x ?? '').replace(/[\s│┃]+/g, '');
  if (menu.command) {
    // OpenCode can draw a side column next to its one line, so only the start of that line counts.
    const size = /^Permission required/.test(menu.title) ? 40 : Infinity;
    const seen = menu.command.split('\n').map((l) => squash(l.replace(/…\s*$/, '')).slice(0, size)).filter((l) => l.length > 3);
    const fits = new Set(open.filter((s) => s.kind === 'run').map((s) => s.full ?? s.cmd).filter((c) => (seen.length ? seen.every((l) => squash(c).includes(l)) : squash(c) === squash(menu.command))));
    return fits.size === 1 ? { ...menu, command: [...fits][0], context: undefined, part: undefined } : menu;
  }
  const text = [menu.title, ...(menu.context ?? [])].join('\n'), all = squash(text);
  const edits = open.filter((s) => s.kind === 'edit' && text.includes(path.basename(s.file)));
  // Compare the lines of the edit with the change on the screen.
  const score = (s) => { const l = [...s.del, ...s.add].map((x) => squash(x).slice(0, 24)).filter((x) => x.length > 3); return l.length ? l.filter((x) => all.includes(x)).length / l.length : .5; };
  // One edit fits by its name if its change is too long for the screen.
  if (edits.length < 2) return edits.length && (!menu.boxed || score(edits[0]) > 0) ? { ...menu, edit: edits[0] } : menu;
  const best = edits.map((s) => [score(s), s]).sort((x, y) => y[0] - x[0]);
  return best[0][0] > best[1][0] ? { ...menu, edit: best[0][1] } : menu;
}

// The text in the input line of the agent, also if it goes over many lines.
const tight = (t) => t.replace(/\s+/g, ''), ATTACHED = /\[Image ?#?\d+\]/gi;
// A picture waits in the input line. Grok shows it in a line of its own near the end of the screen.
const attached = (screen) => inputText(screen).search(ATTACHED) >= 0 || /\d media attached/.test(screen.trimEnd().split('\n').slice(-12).join('\n'));
export function inputText(screen) {
  const l = screen.split('\n').map((x) => x.trimEnd()), end = l.findLastIndex((x) => /^\s*╹▀/.test(x)), out = [];
  if (end > 0) { for (let i = end - 2; i >= 0 && /^\s*┃/.test(l[i]) && !/┃.*\S.*┃$/.test(l[i]); i--) out.unshift(l[i].replace(/^\s*┃/, '').trim()); return out.join(' ').trim(); }      // OpenCode: a box without a sign, and its last line names the model. Its list of commands above has a line on both sides
  const at = l.findLastIndex((x) => /^\s*[│┃▌]?\s*[❯›>→](\s|$)/.test(x)), rule = (x) => /^\s*[─━═]{10,}/.test(x ?? ''); if (at < 0) return '';
  const whole = rule(l[at - 1]) && l.slice(at + 1).some(rule);                              // between two rules, an empty line belongs to the text
  for (let i = at; i < l.length; i++) { const x = l[i].replace(/^\s*[│┃▌]/, '').replace(/[│┃]$/, '').trim(); if (i > at && ((!x && !whole) || /^[─━═╭╮╰╯▀▄╹]/.test(x))) break; out.push(i > at ? x : x.replace(/^[❯›>→]\s*/, '')); }
  return out.join(' ').trim();
}

// Is the start or the end of the text on the screen? A long paste shows only as "[Pasted text]".
export function shows(screen, text) {
  const all = tight(screen.replace(/[│┃▌]/g, '')), l = text.split('\n');
  return /\[Pasted|\[\d+ lines/i.test(screen) || all.includes(tight(l[0]).slice(0, 12)) || all.includes(tight(l.at(-1)).slice(-12));
}

// Text that stood in the input line before TokTok typed. An example text in gray goes away when you type, a real one stays.
export function draftBefore(screen, text) {
  const line = inputText(screen), places = [...line.matchAll(/\S/g)].map((m) => m.index), all = tight(line), paste = line.search(/\[Pasted (text|content)/i);
  let at = all.lastIndexOf(tight(text)); if (at < 0) at = paste >= 0 ? places.indexOf(paste) : all.indexOf(tight(text.split('\n')[0].slice(0, 24)));
  // The line shows another text, and nothing of the new one: a draft with an empty line in it, for example. A long text can also show only its end.
  if (at < 0) return tight(text).includes(all) ? '' : line;
  return at > 0 ? line.slice(0, places[at]).trim() : '';
}

// Agents without a log reader: show the last part of their screen as one step.
function screenSteps(screen) {
  const l = screen.split('\n').map((x) => x.trimEnd()).filter((x) => x.trim() && !/^[\s─━═╭╮╰╯│┃▀▄]+$/.test(x));
  return l.length ? [{ kind: 'say', text: l.slice(-14).join('\n'), size: l.length, raw: true, t: null }] : [];
}
