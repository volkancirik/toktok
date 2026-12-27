// The branch of a folder, and its pull request at GitHub. TokTok asks with your own program "gh", and only reads.
import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Reads the files of git directly, because this happens for each agent every second.
export function gitAt(cwd) {
  for (let d = cwd; d; d = path.dirname(d)) {
    try {
      let dir = path.join(d, '.git'); if (statSync(dir).isFile()) dir = path.resolve(d, readFileSync(dir, 'utf8').match(/^gitdir: (.+)/)[1]);
      return { top: d, branch: readFileSync(path.join(dir, 'HEAD'), 'utf8').match(/^ref: refs\/heads\/(.+)/)?.[1].trim() ?? null };
    } catch { if (d === path.dirname(d)) return null; }
  }
  return null;
}

const FIELDS = 'number,title,url,state,isDraft,reviewDecision,mergeable,statusCheckRollup,headRefOid', BAD = ['FAILURE', 'ERROR', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'], GOOD = ['SUCCESS', 'NEUTRAL'], REST = ['SKIPPED', 'CANCELLED', 'STALE'];
const web = (u) => (/^https:\/\/[\w.-]+\//.test(u || '') ? String(u).slice(0, 500) : null);

// One check can be there two times: an old run, and a new one after "run again". Only the newest counts.
export function readPull(p) {
  const by = new Map();
  for (const c of p.statusCheckRollup ?? []) {
    const name = [c.workflowName, c.name ?? c.context].filter(Boolean).join(': ').slice(0, 120), old = by.get(name), t = Date.parse(c.startedAt || c.createdAt) || 0; if (old && old.t > t) continue;
    const end = c.conclusion || (c.status ? '' : c.state) || ''; by.set(name, { name, t, url: web(c.detailsUrl ?? c.targetUrl), is: BAD.includes(end) ? 'fail' : GOOD.includes(end) ? 'pass' : REST.includes(end) ? 'rest' : 'run', end: Date.parse(c.completedAt) || t });
  }
  const all = [...by.values()], rank = { fail: 0, run: 1, pass: 2, rest: 3 }, n = (is) => all.filter((c) => c.is === is).length;
  return { number: p.number, title: String(p.title).slice(0, 200), url: web(p.url), state: p.state === 'OPEN' && p.isDraft ? 'draft' : String(p.state).toLowerCase(), review: { APPROVED: 'approved', CHANGES_REQUESTED: 'changes' }[p.reviewDecision] ?? null, conflict: p.state === 'OPEN' && p.mergeable === 'CONFLICTING', head: p.headRefOid,
    fail: n('fail'), run: n('run'), pass: n('pass'), failedAt: Math.max(0, ...all.filter((c) => c.is === 'fail').map((c) => c.end)) || null, checks: all.sort((a, b) => rank[a.is] - rank[b.is] || (a.name < b.name ? -1 : 1)).slice(0, 40).map(({ name, url, is }) => ({ name, url, is })) };
}
// null: this branch has no pull request, or this folder has nothing to do with GitHub.
export const askGitHub = (cwd, branch) => new Promise((ok, no) => execFile('gh', ['pr', 'view', branch, '--json', FIELDS], { cwd, timeout: 15000, maxBuffer: 8e6, env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' } }, (e, out, err) => {
  if (!e) try { return ok(readPull(JSON.parse(out))); } catch (x) { return no(x); }
  if (e.code === 'ENOENT') return no(new Error('For pull requests, TokTok needs the program "gh". Install it from cli.github.com, or turn off "Pull requests" in Settings.'));
  if (/gh auth login|not logged in|authentication|HTTP 401/i.test(err)) return no(new Error('For pull requests, log in to GitHub first. Type in a terminal: gh auth login'));
  if (/no pull requests? found|no git remotes|known GitHub host|not a git repository|Could not resolve to a/i.test(err)) return ok(null);
  no(Object.assign(new Error(String(err).slice(0, 200)), { quiet: true }));                 // no network, for example. The old answer stays
}));

// Asks for each branch from time to time: more often while checks run.
export class Pulls {
  constructor(ask = askGitHub) { Object.assign(this, { ask, all: new Map(), busy: 0, error: null }); }
  get(git) { return git?.branch ? this.all.get(`${git.top}\0${git.branch}`)?.data ?? null : null; }
  clear() { this.all.clear(); this.error = null; }
  look(places, now = Date.now()) {
    const want = new Map(places.filter((g) => g?.branch && !['main', 'master'].includes(g.branch)).map((g) => [`${g.top}\0${g.branch}`, g]));
    for (const id of this.all.keys()) if (!want.has(id)) this.all.delete(id);
    for (const [id, g] of want) {
      const p = this.all.get(id) ?? {}; if (this.busy > 1 || p.asks || now - (p.at ?? 0) < (p.failed ? 300000 : p.data?.run ? 30000 : 60000)) continue;
      this.busy++; this.all.set(id, { ...p, asks: true }); const keep = (v) => { this.busy--; if (this.all.has(id)) this.all.set(id, { data: p.data, ...v, at: Date.now() }); };
      this.ask(g.top, g.branch).then((data) => { this.error = null; keep({ data }); }, (e) => { if (!e.quiet) this.error = e.message; keep({ failed: true }); });
    }
  }
}
