// Own copies: a git worktree with an own branch for each agent, so that agents with the same task do not mix their changes.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { git, noFilters } from './changes.js';
import { DIR } from './config.js';
import { gitAt } from './pulls.js';

const LONG = 120000, line = async (cwd, args) => (await git(cwd, args)).trim();
const fail = (message, code = 'copy') => Object.assign(new Error(message), { code });
const inside = (p, dir) => p === dir || p.startsWith(`${dir}/`);

// "Füge einen Timer hinzu!" becomes "fuge-einen-timer-hinzu".
export function slug(text) {
  const w = String(text).replace(/ı/g, 'i').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? [], out = [];
  for (const x of w.slice(0, 5)) if ([...out, x].join('-').length <= 36) out.push(x);
  return out.join('-') || 'task';
}
// What has no commit. open: changed and new files. extra: what git ignores, a whole folder counts as one. mark: another one if the list changes.
// all: also what git ignores, and files with the note "do not look at this file" (skip-worktree, assume-unchanged), because a change in them does not show.
export async function left(dir, all = true) {
  const more = await noFilters(dir), out = (await git(dir, ['status', '--porcelain', '-z', '--untracked-files=all', '--ignore-submodules=dirty', ...(all ? ['--ignored=matching'] : [])], [0], { timeout: LONG, more })).split('\0'), files = [];
  for (let i = 0; i < out.length; i++) if (out[i]) files.push({ how: out[i].slice(0, 2), name: out[i].slice(3), was: /[RC]/.test(out[i].slice(0, 2)) ? out[++i] : null });
  if (all) for (const l of (await git(dir, ['ls-files', '-v', '-z'], [0], { timeout: LONG })).split('\0')) if (/^[Sa-z] /.test(l) && existsSync(path.join(dir, l.slice(2)))) files.push({ how: '--', name: l.slice(2), was: null });
  files.sort((a, b) => (a.how === '!!') - (b.how === '!!')); const extra = files.filter((f) => f.how === '!!').length;
  return { open: files.length - extra, extra, files, mark: createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16) };
}
// Another git folder inside a copy can hold commits that git does not show here.
const inner = (dir) => new Promise((ok, no) => execFile('find', [dir, '-mindepth', '2', '-name', '.git', '-print'], { timeout: LONG, maxBuffer: 1e7 }, (e, out) => (e && !out ? no(fail('TokTok could not look into all folders of this copy, so it does not remove it.')) : ok(out.split('\n')[0] || null))));

// sub: the folder below the top where the agent started.
// state.copies: { [folder of the copy]: { from, sub, git, branch, base, kind, task, title, at } }
export class Copies {
  constructor({ state, save, dir = path.join(DIR, 'copies') }) { Object.assign(this, { state, save, dir }); }
  get all() { return (this.state.copies ??= {}); }
  at(p) { const dir = Object.keys(this.all).find((d) => inside(p, d)); return dir ? { path: dir, ...this.all[dir] } : null; }
  // The folder inside a copy where the work is. The rules for hidden folders look at this one.
  work(dir) { return path.join(dir, this.all[dir]?.sub ?? ''); }
  // The same place in the folder that the copy comes from, also for a copy that is gone: its old chats follow the rules of that folder.
  origin(p) { const c = p && (this.at(p) ?? this.#gone(p)); return c ? c.from + p.slice(c.path.length) : p; }
  #gone(p) { const all = this.state.oldCopies ?? {}, dir = Object.keys(all).find((d) => inside(p, d)); return dir ? { path: dir, from: all[dir] } : null; }
  // false: this was a copy, but TokTok does not know any more where it came from.
  known(p) { let real = this.dir; try { real = realpathSync.native(this.dir); } catch { /* no copy yet */ } return ![this.dir, real].some((d) => inside(p, d)) || Boolean(this.at(p) ?? this.#gone(p)); }

  // What the page tells before a start.
  async about(cwd) {
    const g = gitAt(cwd); if (!g) return { git: false };
    const [head, l] = await Promise.all([line(g.top, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => ''), left(g.top, false)]); return { git: true, top: g.top, branch: g.branch, commit: Boolean(head), open: l.open };
  }

  // One job at a time, so that two quick taps cannot take the same name.
  #one(job) { const run = (this.lock ?? Promise.resolve()).then(job); this.lock = run.catch(() => {}); return run; }
  make(...a) { return this.#one(() => this.#make(...a)); }
  remove(...a) { return this.#one(() => this.#remove(...a)); }

  // One copy for each agent. If one of them fails, the others of this task go away again.
  async #make(cwd, kinds, title, task) {
    const real = realpathSync.native(cwd), g = gitAt(real); if (!g) throw fail('This folder has no git, so TokTok cannot make a copy of it.');
    const base = await line(g.top, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => ''); if (!base) throw fail('This repository has no commit yet, so there is nothing to copy.');
    const store = path.resolve(g.top, await line(g.top, ['rev-parse', '--git-common-dir'])), from = this.at(g.top)?.from ?? g.top, home = path.join(this.dir, path.basename(from)), made = []; mkdirSync(home, { recursive: true, mode: 0o700 });
    const taken = new Set((await git(g.top, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).toLowerCase().split('\n'));   // a Mac takes "Fix" and "fix" for the same name
    try {
      for (const kind of kinds) {
        // The path of a copy that is gone stays taken, because its old chats belong to its first folder.
        const old = this.state.oldCopies ?? {}, used = (n) => taken.has(`toktok/${n}`) || existsSync(path.join(home, n)) || Object.hasOwn(old, path.join(realpathSync.native(home), n));
        let name = `${slug(title)}-${kind}`; for (let i = 2; used(name); i++) name = `${slug(title)}-${kind}-${i}`;
        const branch = `toktok/${name}`, dir = path.join(realpathSync.native(home), name); taken.add(branch); made.push([dir, branch]);
        // Some clones leave old files at the server. For a copy, git may load them.
        await git(g.top, ['worktree', 'add', '-q', '--no-track', '-b', branch, dir, base], [0], { timeout: LONG, more: { GIT_NO_LAZY_FETCH: '0', GIT_ALLOW_PROTOCOL: undefined } });
        this.all[dir] = { from, sub: path.relative(g.top, real), git: store, branch, base, kind, task, title: title.length > 80 ? `${title.slice(0, 79).replace(/\s+\S*$/, '')}…` : title, at: Date.now() }; this.save();
      }
      // Git looks again at each file that it wrote in the last second. Then it needs the filters, such as Git LFS, and later TokTok starts none.
      if ((await noFilters(g.top)).GIT_CONFIG_COUNT !== '0') { await new Promise((ok) => setTimeout(ok, 1100)); for (const [d] of made) await git(d, ['update-index', '-q', '--refresh'], [0, 1], { timeout: LONG }); }
    } catch (e) { for (const m of made) await this.#undo(g.top, base, ...m); throw fail(`git could not make the copy: ${e.message}`); }
    // An agent in a folder below the top starts in the same folder of its copy.
    return made.map(([d]) => { const same = path.join(d, path.relative(g.top, real)); return existsSync(same) ? same : d; });
  }
  // Takes back a copy that no agent used yet.
  async #undo(top, base, dir, branch) {
    await git(top, ['worktree', 'remove', '--force', dir], [0], { timeout: LONG }).catch(() => {}); rmSync(dir, { recursive: true, force: true });
    if (await line(top, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`]).catch(() => '') === base) await git(top, ['branch', '-q', '-D', branch]).catch(() => {});
    delete this.all[dir]; this.save();
  }

  // The branch where the work is now. An agent can make its own branch, or work without one. Then the commit has to do.
  async tip(dir) { const branch = await line(dir, ['symbolic-ref', '-q', '--short', 'HEAD']).catch(() => ''); return branch ? { branch } : { branch: (await line(dir, ['rev-parse', 'HEAD'])).slice(0, 12), loose: true }; }

  // Commits that no branch has get one here. Returns its name.
  async #keep(cwd, id, branch) {
    if (!+(await line(cwd, ['rev-list', '--count', id, '--not', '--branches', '--tags', '--remotes']))) return [];
    const all = (await git(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).toLowerCase().split('\n'); let name = `${branch}-rest`; for (let i = 2; all.includes(name); i++) name = `${branch}-rest-${i}`;
    await git(cwd, ['branch', '--no-track', name, id]); return [name];
  }

  // yes: the mark of the files that you agreed to lose. If they are different now, the answer is the new list, and nothing happens.
  // Commits never get lost: the branch of the copy goes away only if it has none of its own, and commits without a branch get one.
  async #remove(dir, yes = '') {
    const c = Object.hasOwn(this.all, dir) ? this.all[dir] : null; if (!c) throw fail('TokTok did not make this copy.');
    const store = c.git && existsSync(c.git) ? c.git : c.from, dot = path.join(dir, '.git'), stay = [];
    if (existsSync(dot)) {
      if (!statSync(dot).isFile()) throw fail('This folder is not a copy any more. Look at it yourself, please.');
      if (!existsSync(store)) throw fail(`The repository of this copy is gone, so TokTok cannot check the copy. Its files are in ${dir}.`);
      const own = path.resolve(dir, await line(dir, ['rev-parse', '--git-dir'])), nest = await inner(dir);
      if (nest) throw fail(`Another git folder is inside this copy: ${path.relative(dir, path.dirname(nest))}. It can hold work that TokTok cannot check. Look at it and remove it first.`);
      if (existsSync(path.join(own, 'modules'))) throw fail(`This copy holds the commits of a submodule, and TokTok cannot check them. Look at it, and remove the folder yourself: ${dir}`);
      if (['rebase-merge/autostash', 'rebase-apply/autostash', 'MERGE_AUTOSTASH'].some((f) => existsSync(path.join(own, f)))) throw fail('A rebase or a merge waits in this copy, and git holds changes for it (autostash). End it first.');
      const l = await left(dir), some = l.open + l.extra > 0; if (some && l.mark !== yes) return { ok: false, ...l };
      const head = await line(dir, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => ''), now = head && await this.tip(dir);
      if (now?.loose) stay.push(...await this.#keep(dir, head, c.branch)); else if (now && now.branch !== c.branch) stay.push(now.branch);
      // A program can still write into the folder. Then git forgets the copy, and some files stay.
      await git(store, ['worktree', 'remove', ...(some ? ['--force'] : []), dir], [0], { timeout: LONG }).catch((e) => { if (existsSync(dot)) throw e; });
    } else if (existsSync(store)) {
      // You deleted the folder by hand. Git still knows its last commit, and must forget the folder too.
      const known = (await git(store, ['worktree', 'list', '--porcelain'])).split('\n\n').find((w) => w.split('\n').includes(`worktree ${dir}`)), id = known?.match(/^HEAD ([\da-f]{40,64})$/m)?.[1];
      if (id && !/^0+$/.test(id)) stay.push(...await this.#keep(store, id, c.branch)); if (known) await git(store, ['worktree', 'remove', dir]).catch(() => {});
    }
    delete this.all[dir]; const old = (this.state.oldCopies ??= {}); delete old[dir]; old[dir] = c.from; for (const d of Object.keys(old).slice(0, -500)) delete old[d]; this.save();
    try { if (await line(store, ['rev-parse', '--verify', '-q', `refs/heads/${c.branch}`]) === c.base && !+(await line(store, ['rev-list', '--count', c.base, '--not', `--exclude=${c.branch}`, '--branches', '--tags', '--remotes']))) await git(store, ['branch', '-q', '-D', c.branch]); else stay.unshift(c.branch); } catch { /* the branch is gone already, or another folder uses it */ }
    return { ok: true, branch: stay.join(' and ') || null, left: existsSync(dir) ? dir : null };
  }
}
