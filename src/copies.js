// Own copies: a git worktree with an own branch for each agent, so that agents with the same task do not mix their changes.
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { git } from './changes.js';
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
// How many files have changes without a commit, new files included.
export const open = async (dir) => (await git(dir, ['status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none'], [0], LONG)).split('\n').filter(Boolean).length;

// state.copies: { [folder of the copy]: { from, branch, base, kind, task, title, at } }
export class Copies {
  constructor({ state, save, dir = path.join(DIR, 'copies') }) { Object.assign(this, { state, save, dir }); }
  get all() { return (this.state.copies ??= {}); }
  at(p) { const dir = Object.keys(this.all).find((d) => inside(p, d)); return dir ? { path: dir, ...this.all[dir] } : null; }
  // The same place in the folder that the copy comes from. The rules for hidden folders look at this one.
  origin(p) { const c = p && this.at(p); return c ? c.from + p.slice(c.path.length) : p; }

  // What the page tells before a start.
  async about(cwd) {
    const g = gitAt(cwd); if (!g) return { git: false };
    const [head, n] = await Promise.all([line(g.top, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => ''), open(g.top)]); return { git: true, top: g.top, branch: g.branch, commit: Boolean(head), open: n };
  }

  // One copy for each agent. If one of them fails, the others of this task go away again.
  async make(cwd, kinds, title, task) {
    const g = gitAt(cwd); if (!g) throw fail('This folder has no git, so TokTok cannot make a copy of it.');
    const base = await line(g.top, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => ''); if (!base) throw fail('This repository has no commit yet, so there is nothing to copy.');
    const from = this.at(g.top)?.from ?? g.top, home = path.join(this.dir, path.basename(from)), made = []; mkdirSync(home, { recursive: true, mode: 0o700 });
    const taken = new Set((await git(g.top, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).split('\n'));
    try {
      for (const kind of kinds) {
        let name = `${slug(title)}-${kind}`; for (let i = 2; taken.has(`toktok/${name}`) || existsSync(path.join(home, name)); i++) name = `${slug(title)}-${kind}-${i}`;
        const branch = `toktok/${name}`, dir = path.join(realpathSync(home), name); taken.add(branch);
        await git(g.top, ['worktree', 'add', '-q', '--no-track', '-b', branch, dir, base], [0], LONG);
        this.all[dir] = { from, branch, base, kind, task, title: title.length > 80 ? `${title.slice(0, 79).replace(/\s+\S*$/, '')}…` : title, at: Date.now() }; made.push(dir); this.save();
      }
    } catch (e) { for (const d of made) await this.remove(d).catch(() => {}); throw fail(`git could not make the copy: ${e.message}`); }
    // An agent in a folder below the top starts in the same folder of its copy.
    return made.map((d) => { const same = path.join(d, path.relative(g.top, cwd)); return existsSync(same) ? same : d; });
  }

  // lose: how many files without a commit you agreed to lose. If the number is different now, the answer is the new number, and nothing happens.
  // Commits never get lost: the branch goes away only if it has none of its own.
  async remove(dir, lose = 0) {
    const c = this.all[dir]; if (!c) throw fail('TokTok did not make this copy.');
    if (existsSync(dir)) {
      if (gitAt(dir)?.top !== dir) throw fail('This folder is not a copy any more. Look at it yourself, please.');
      const n = await open(dir); if (n !== lose) return { ok: false, lose: n };
      await git(c.from, ['worktree', 'remove', ...(n ? ['--force'] : []), dir], [0], LONG);
    } else await git(c.from, ['worktree', 'remove', dir]).catch(() => {}); // you deleted the folder by hand, so git must forget it too
    delete this.all[dir]; this.save(); let kept = true;
    try { if (await line(c.from, ['rev-parse', '--verify', '-q', `refs/heads/${c.branch}`]) === c.base) { await git(c.from, ['branch', '-q', '-D', c.branch]); kept = false; } } catch { kept = false; /* the branch is gone already, or another folder uses it */ }
    return { ok: true, branch: kept ? c.branch : null };
  }
}
