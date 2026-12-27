// The branch of a folder, and its pull request at GitHub. TokTok asks with your own program "gh", and only reads.
import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

// Reads the files of git directly, because this happens for each agent every second. A pipe or a large file with this name could stop TokTok.
const small = (f) => { const s = statSync(f); if (!s.isFile() || s.size > 10000) throw new Error('not a file of git'); return readFileSync(f, 'utf8'); };
export function gitAt(cwd) {
  for (let d = cwd; d; d = path.dirname(d)) {
    try {
      let dir = path.join(d, '.git'); if (statSync(dir).isFile()) dir = path.resolve(d, small(dir).match(/^gitdir: (.+)/)[1]);
      const branch = small(path.join(dir, 'HEAD')).match(/^ref: refs\/heads\/(.+)/)?.[1].trim(); return { top: d, branch: branch && branch !== '.invalid' ? branch : null };    // the new store of git, "reftable", writes .invalid here
    } catch { if (d === path.dirname(d)) return null; }
  }
  return null;
}

const FIELDS = 'number,title,url,state,isDraft,reviewDecision,mergeable,statusCheckRollup,headRefOid', BAD = ['FAILURE', 'ERROR', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'], GOOD = ['SUCCESS', 'NEUTRAL'], REST = ['SKIPPED', 'CANCELLED', 'STALE'], LATER = Number.MAX_SAFE_INTEGER;
const web = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !x.username && x.href.length < 500 ? x.href : null; } catch { return null; } };
const time = (t) => Math.max(0, Date.parse(t) || 0);                                          // "0001-01-01" means: not yet

// One check can be there more than one time: an old run, and a new one after "run again". Then only the newest counts.
// But one push can also start the same check two times, for the branch and for the pull request. Then both count, also if the second one waits for a machine.
export function readPull(p) {
  const rows = (p.statusCheckRollup ?? []).map((c) => {
    const link = c.detailsUrl ?? c.targetUrl, end = c.conclusion || (c.status ? '' : c.state) || '', is = BAD.includes(end) ? 'fail' : GOOD.includes(end) ? 'pass' : REST.includes(end) ? 'rest' : c.status === 'WAITING' ? 'wait' : 'run', t = time(c.startedAt || c.createdAt) || (is === 'run' ? LATER : 0);
    return { name: [c.workflowName, c.name ?? c.context].filter(Boolean).join(': ').slice(0, 120), run: String(link ?? '').match(/\/runs\/(\d+)/)?.[1], t, url: web(link), is, end: ['run', 'wait'].includes(is) ? 0 : time(c.completedAt) || t };
  });
  const all = rows.filter((x, i) => !rows.some((y, k) => y.name === x.name && (y.t > x.t || (y.t === x.t && k > i)) && (!x.run || y.run === x.run || (y.t !== LATER && y.t - Math.max(x.t, x.end) > 180000)))), rank = { fail: 0, run: 1, wait: 2, pass: 3, rest: 4 }, n = (is) => all.filter((c) => c.is === is).length;
  return { number: p.number, title: String(p.title).slice(0, 200), url: web(p.url), state: p.state === 'OPEN' && p.isDraft ? 'draft' : String(p.state).toLowerCase(), review: { APPROVED: 'approved', CHANGES_REQUESTED: 'changes' }[p.reviewDecision] ?? null, conflict: p.state === 'OPEN' && p.mergeable === 'CONFLICTING', head: p.headRefOid,
    fail: n('fail'), run: n('run'), pass: n('pass'), failedAt: (n('fail') && Math.max(0, ...all.map((c) => c.end))) || null, badAt: Math.max(0, ...all.filter((c) => c.is === 'fail').map((c) => c.end)) || null, checks: all.sort((a, b) => rank[a.is] - rank[b.is] || (a.name < b.name ? -1 : 1)).slice(0, 40).map(({ name, url, is }) => ({ name, url, is })) };
}
const late = () => Object.assign(new Error('The branch changed.'), { quiet: true });
// null: this branch has no pull request, or this folder has nothing to do with GitHub.
// "gh" finds the branch itself. With only a name, it could take the pull request of another person whose branch has the same name.
export const askGitHub = (cwd, branch) => new Promise((ok, no) => execFile('gh', ['pr', 'view', '--json', FIELDS], { cwd, timeout: 15000, maxBuffer: 8e6, env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' } }, (e, out, err) => {
  if (gitAt(cwd)?.branch !== branch) return no(late());
  if (!e) try { return ok(readPull(JSON.parse(out))); } catch (x) { return no(x); }
  if (e.code === 'ENOENT') return no(new Error('For pull requests, TokTok needs the program "gh". Install it from cli.github.com, or turn off "Pull requests" in Settings.'));
  if (/no pull requests? found|no git remotes|known GitHub host|not a git repository|Could not resolve to a/i.test(err)) return ok(null);
  if (/gh auth login|not logged in|authentication|HTTP 401/i.test(err)) return no(new Error('For pull requests, log in to GitHub first. Type in a terminal: gh auth login'));
  no(Object.assign(new Error(String(err).slice(0, 200)), { quiet: true }));                 // no network, for example. The old answer stays
}));

// Asks for each branch from time to time: more often while checks run.
export class Pulls {
  constructor(ask = askGitHub) { Object.assign(this, { ask, all: new Map(), busy: 0 }); }
  get error() { return [...this.all.values()].find((p) => p.error)?.error ?? null; }
  get(git) { return git?.branch ? this.all.get(`${git.top}\0${git.branch}`)?.data ?? null : null; }
  clear() { this.all.clear(); }
  look(places, now = Date.now()) {
    const want = new Map(places.filter((g) => g?.branch && !['main', 'master'].includes(g.branch)).map((g) => [`${g.top}\0${g.branch}`, g]));
    // An agent can change its branch and come back a moment later, so an answer stays for one minute.
    for (const [id, p] of this.all) if (want.has(id)) p.used = now; else if (now - p.used > 60000) this.all.delete(id);
    for (const [id, g] of want) {
      const p = this.all.get(id) ?? { used: now }; if (this.busy > 1 || p.asks || now - (p.at ?? 0) < (p.failed ? 300000 : p.data?.run ? 30000 : 60000)) continue;
      this.busy++; this.all.set(id, { ...p, asks: true }); const keep = (v) => { this.busy--; if (this.all.has(id)) this.all.set(id, { data: p.data, used: this.all.get(id).used, ...v, at: Date.now() }); };
      this.ask(g.top, g.branch).then((data) => keep({ data }), (e) => keep({ failed: true, error: e.quiet ? null : e.message }));
    }
  }
}
