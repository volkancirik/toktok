// Earlier states of a folder. TokTok saves one before each message and after each answer, and you can go back to it.
// They live in a store of TokTok, never in your repository. The store has its own copy of each file, so a cleanup of your repository cannot touch it. After the first state, it keeps only what changed.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, chmodSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { git } from './changes.js';
import { DIR } from './config.js';

const DAY = 864e5, KEEP = 40, MOST_FILES = 30000, BIG = 1e7, MOST_BYTES = 3e8, STORE_KB = 1e6, LONG = 60000;
const fail = (message, code = 'point') => Object.assign(new Error(message), { code });
// Each file goes in and out as it is: no filters such as Git LFS, and no other line ends. No hooks, no signature, and no settings of yours.
const SET = ['core.autocrlf=false', 'core.safecrlf=false', 'core.hooksPath=/dev/null', 'core.fsmonitor=false', 'core.symlinks=true', 'core.ignoreCase=false', 'core.precomposeUnicode=false', 'gc.auto=0', 'maintenance.auto=false', 'commit.gpgsign=false', 'core.bare=false'].flatMap((x) => ['-c', x]);
const env = (more) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none', GIT_AUTHOR_NAME: 'TokTok', GIT_AUTHOR_EMAIL: 'toktok@localhost', GIT_COMMITTER_NAME: 'TokTok', GIT_COMMITTER_EMAIL: 'toktok@localhost', ...more });
// What is at this place now. A link counts as a link.
const look = (p) => { try { return lstatSync(p); } catch { return null; } };
// true: a folder on the way to this file is a link, so the file is in another place.
const behindLink = (top) => { const seen = new Map([['.', false]]), is = (d) => { if (!seen.has(d)) seen.set(d, is(path.dirname(d)) || Boolean(look(path.join(top, d))?.isSymbolicLink())); return seen.get(d); }; return (f) => is(path.dirname(f)); };
const names = (l) => l.map((f) => `${f}\0`).join(''), parts = (text) => text.split('\0').filter(Boolean), breath = () => new Promise((r) => setImmediate(r));
// On a Mac, "A.txt" and "a.txt" are one file.
const fold = (f) => f.normalize().toLowerCase();
// true: this file, or a folder on the way to it, is on the list.
const listed = (list) => { const all = new Set(list.map(fold)); return (f) => { for (let d = fold(f); d !== '.'; d = path.dirname(d)) if (all.has(d)) return true; return false; }; };
// The rights that a new file gets. Only other ones need a note.
const MASK = process.umask(), USUAL = [0o666 & ~MASK, 0o777 & ~MASK];
// Size, time and number of a file. If one of them changed, the file changed.
const stamp = (s) => (s ? `${s.size} ${s.mtimeMs} ${s.ino}` : null), readable = (p) => { try { accessSync(p, constants.R_OK); return true; } catch { return false; } };

export class Points {
  // shown: says if TokTok may show a path. A folder that you hide is in no state, and going back does not touch it.
  constructor({ dir = path.join(DIR, 'points'), shown = () => true, keep = KEEP, most = STORE_KB, fresh = '1.hour.ago', long = LONG } = {}) { Object.assign(this, { dir, shown, keep, most, fresh, long, busy: new Map(), problems: new Map() }); }
  // Why the last state of this folder is missing, or null.
  problem(top) { return this.problems.get(top) ?? null; }
  #store(top) { return path.join(this.dir, createHash('sha256').update(top).digest('hex').slice(0, 24)); }
  // One job at a time for each folder.
  #one(top, job) { const run = (this.busy.get(top) ?? Promise.resolve()).then(job, job); this.busy.set(top, run.catch(() => {})); return run; }

  // both: the answer also has what git wrote as notes.
  #git(top, args, input, { both = false, ms = this.long } = {}) {
    return new Promise((ok, no) => {
      const p = spawn('git', ['--literal-pathspecs', ...SET, `--git-dir=${this.#store(top)}`, `--work-tree=${top}`, ...args], { cwd: top, env: env(), stdio: ['pipe', 'pipe', 'pipe'], timeout: ms }), out = []; let err = '';
      p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => { if (err.length < 65536) err += d; }); p.on('error', no); 
      // A git that TokTok stopped has no code. That is no success: its work is only half done.
      p.on('close', (code) => (code === 0 ? ok(both ? { out: Buffer.concat(out).toString('utf8'), err } : Buffer.concat(out).toString('utf8')) : no(Object.assign(fail(`git did not finish: ${code === null ? 'it needs too much time' : err.trim().split('\n')[0].slice(0, 200) || `code ${code}`}`), { slow: code === null }))));
      p.stdin.on('error', () => {}); p.stdin.end(input ?? '');
    });
  }
  async #open(top) {
    const s = this.#store(top), alt = path.join(s, 'objects', 'info', 'alternates');
    // A store of an older TokTok read the objects of your repository. Now it copies them, and then reads each file again.
    // If an object is gone from your repository, the states that need it did not work before either. The others still work. If git cannot copy, the store stays as it was.
    if (existsSync(alt) && !this.#stuck.has(s)) {
      const pack = path.join(s, 'objects', 'pack', 'pack'), copied = await this.#git(top, ['repack', '-a', '-d', '-q']).then(() => true, () => this.#chain([[s, ['--git-dir=.', 'rev-list', '--objects', '--all', '--missing=allow-any']], [s, ['--git-dir=.', 'pack-objects', '-q', '--missing=allow-any', pack]]]));
      if (copied) { rmSync(alt, { force: true }); rmSync(path.join(s, 'index'), { force: true }); } else this.#stuck.add(s);
    }
    // "top" is the last file of a new store. Without it, the store is not ready.
    if (existsSync(path.join(s, 'top'))) return;
    const form = (await git(top, ['rev-parse', '--show-object-format']).catch(() => 'sha1')).trim();
    mkdirSync(this.dir, { recursive: true, mode: 0o700 }); await new Promise((ok, no) => execFile('git', ['init', '-q', '--bare', '--template=', ...(form === 'sha256' ? ['--object-format=sha256'] : []), s], { env: env(), timeout: LONG }, (e) => (e ? no(fail('git could not make the store for earlier states.')) : ok())));
    mkdirSync(path.join(s, 'info'), { recursive: true }); mkdirSync(path.join(s, 'objects', 'info'), { recursive: true });
    writeFileSync(path.join(s, 'info', 'attributes'), '* -text -eol -filter -ident -working-tree-encoding\n'); writeFileSync(path.join(s, 'top'), top); this.#new.add(s);
  }

  // take: the files that belong to a state, which is all that git knows or would add. What git ignores stays out, and so do very large files.
  // left: what is there, but not in the state. Later it can look like a new file, so going back must never delete it. modes: rights that git does not keep.
  async #list(top) {
    const ls = async (...more) => parts(await git(top, ['ls-files', '-z', '--exclude-standard', ...more], [0], { timeout: this.long })), [known, ignored] = await Promise.all([ls('--cached', '--others'), ls('--others', '--ignored', '--directory')]);
    const all = [...new Set(known)], left = ignored.map((f) => f.replace(/\/$/, '')), modes = {}, stamps = new Map(); if (all.length > MOST_FILES) throw fail('This folder has too many files for earlier states.', 'large');
    // git remembers "src/a.js" also if "src" is a link now. The file behind the link is not in this folder.
    const take = [], linked = behindLink(top); let sum = 0;
    for (const [i, f] of all.entries()) {
      if (i % 1000 === 999) await breath(); const s = look(path.join(top, f)); if (!s) continue;
      // A file that TokTok cannot read stays out, and it stays as it is.
      if (linked(f)) continue; if (!this.shown(path.join(top, f)) || !(s.isFile() || s.isSymbolicLink()) || s.size > BIG || (s.isFile() && !readable(path.join(top, f)))) { left.push(f.replace(/\/$/, '')); continue; }
      if ((sum += s.size) > MOST_BYTES) throw fail('This folder is too large for earlier states.', 'large'); if (s.isFile() && !USUAL.includes(s.mode & 0o777)) modes[f] = s.mode & 0o777; take.push(f); stamps.set(f, stamp(s));
    }
    return { take, left, modes, stamps };
  }
  // Writes the present state into the store. tree: its name there.
  async #now(top, extra = []) {
    await this.#open(top); const { take, left, modes, stamps } = await this.#list(top), now = [...take, ...extra], index = path.join(this.#store(top), 'index');
    // Only a folder that can have states gets the files of its last commit, and no file that is too large for a state.
    if (this.#new.delete(this.#store(top))) await this.#seed(top, this.#store(top)).catch(() => {});
    // A git that was stopped can leave a lock. After some minutes it is surely old.
    for (const f of [`${index}.lock`, path.join(this.#store(top), 'packed-refs.lock')]) { const l = look(f); if (l && Date.now() - l.mtimeMs > 3 * LONG) rmSync(f, { force: true }); }
    for (const f of extra) stamps.set(f, stamp(look(path.join(top, f))));
    const write = async () => {
      const want = new Set(now), old = parts(await this.#git(top, ['ls-files', '-z'])).filter((f) => !want.has(f)); if (old.length) await this.#git(top, ['update-index', '-z', '--force-remove', '--stdin'], names(old));
      // git refuses some names, such as "git~1", with a note. Such a file is in no state, and it stays as it is.
      const { err } = await this.#git(top, ['update-index', '-z', '--add', '--replace', '--remove', '--stdin'], names(now), { both: true }), refused = new Set([...err.matchAll(/^Ignoring path (.+)$/gm)].map((m) => m[1])), tree = (await this.#git(top, ['write-tree'])).trim();
      // git trusts its list of files, and does not read a file again that looks the same. So TokTok checks the state itself: each file is in it, and its text is in the store.
      // A file that a program deleted in this moment is not in it, and that is right.
      const lines = parts(await this.#git(top, ['ls-tree', '-r', '-z', tree])).map((l) => { const i = l.indexOf('\t'); return [l.slice(i + 1), l.slice(0, i).split(' ')[2]]; }), got = new Set(lines.map(([f]) => f)), ids = lines.map(([, id]) => id);
      if (lines.some(([f]) => !want.has(f)) || now.some((f) => !got.has(f) && !refused.has(f) && look(path.join(top, f))) || (ids.length && / missing$/m.test(await this.#git(top, ['cat-file', '--batch-check'], ids.map((x) => `${x}\n`).join(''))))) throw fail('The store of earlier states is not right.');
      return tree;
    };
    // The list of the store can name an object that is not there any more. A new list reads each file again. But a list that another git writes now stays.
    let tree; try { tree = await write(); } catch (e) { if (e.slow || /index\.lock/.test(e.message)) throw e; rmSync(index, { force: true }); tree = await write(); } return { tree, left, modes, stamps };
  }
  // A new store starts with the files of your last commit, in one pack. git copies them at once, so only the files that differ from it go in one by one.
  // Files in a folder that you hide stay out. This only reads your repository.
  #stuck = new Set(); #new = new Set();
  // Runs git programs one after the other, each with the output of the one before. true: all ended well.
  #chain(steps) {
    const ps = steps.map(([cwd, args]) => spawn('git', [...SET, ...args], { cwd, env: env(), stdio: ['pipe', 'pipe', 'ignore'], timeout: this.long }));
    ps[0].stdin.end(); for (let i = 1; i < ps.length; i++) { ps[i].stdin.on('error', () => {}); ps[i - 1].stdout.pipe(ps[i].stdin); } ps.at(-1).stdout.resume();
    return Promise.all(ps.map((p) => new Promise((ok) => p.on('close', (c) => ok(c === 0)).on('error', () => ok(false))))).then((all) => all.every(Boolean));
  }
  async #seed(top, s) {
    const tree = (await git(top, ['rev-parse', '-q', '--verify', 'HEAD^{tree}'], [0]).catch(() => '')).trim(); if (!/^[0-9a-f]{40,64}$/.test(tree)) return;
    const run = (args, cwd) => spawn('git', [...SET, ...args], { cwd, env: env(), stdio: ['pipe', 'pipe', 'ignore'], timeout: this.long }), list = run(['rev-list', '--objects', `--filter=blob:limit=${BIG}`, tree], top), pack = run(['pack-objects', '--stdout', '-q', '--window=0', '--depth=0'], top), store = run([`--git-dir=${s}`, 'index-pack', '--stdin'], top);
    list.stdin.end(); for (const p of [pack.stdin, store.stdin]) p.on('error', () => {}); pack.stdout.pipe(store.stdin); let rest = '';
    list.stdout.setEncoding('utf8').on('data', (d) => { const l = (rest + d).split('\n'); rest = l.pop(); pack.stdin.write(l.filter((x) => { const i = x.indexOf(' '); return i < 0 || this.shown(path.join(top, x.slice(i + 1))); }).map((x) => `${x}\n`).join('')); }).on('end', () => pack.stdin.end(rest ? `${rest}\n` : ''));
    await Promise.all([list, pack, store].map((p) => new Promise((ok) => p.on('close', ok).on('error', ok))));
  }
  // What a state does not hold, and the rights of its files.
  // left is null for a state without this note. Then TokTok does not know what was there, and it deletes no file.
  async #about(top, id) { try { return JSON.parse(await this.#git(top, ['cat-file', 'blob', `refs/left/${id}`])); } catch (e) { if (e.slow) throw e; return { left: null, modes: {} }; } }
  async #note(top, about) { return (await this.#git(top, ['hash-object', '-w', '--stdin'], JSON.stringify(about))).trim(); }
  #refs(top, lines) { return this.#git(top, ['update-ref', '--stdin'], lines.map((l) => `${l}\n`).join('')); }
  #drop(top, all) { return all.length ? this.#refs(top, all.flatMap(({ id }) => [`delete refs/points/${id}`, `delete refs/left/${id}`])) : null; }
  async #all(top) {
    if (!existsSync(path.join(this.#store(top), 'HEAD'))) return [];
    return (await this.#git(top, ['for-each-ref', '--format=%(refname:lstrip=2) %(tree) %(contents:subject)', 'refs/points'])).split('\n').filter(Boolean).map((l) => { const [, t, tree, about] = l.match(/^(\d+) (\S+) (.*)$/), { why, text } = JSON.parse(about); return { id: t, t: +t, tree, why, text }; }).sort((a, b) => b.t - a.t);
  }
  async #keep(top, { tree, left, modes }, why, text, now) {
    const all = await this.#all(top), [last] = all;
    // Nothing changed since the last one. But git can ignore other files now, and these must stay too. A state from before you go back is always a new one, so that it stays for a week.
    if (last?.tree === tree && why !== 'back') { const was = await this.#about(top, last.id), more = [...new Set([...(was.left ?? []), ...left])]; if (more.length > (was.left?.length ?? -1)) await this.#refs(top, [`update refs/left/${last.id} ${await this.#note(top, { left: more, modes: { ...modes, ...was.modes } })}`]); return last; }
    const id = String(Math.max(now, (all[0]?.t ?? 0) + 1)), c = (await this.#git(top, ['commit-tree', '--no-gpg-sign', tree, '-m', JSON.stringify({ why, text: String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) })])).trim(); await this.#refs(top, [`update refs/left/${id} ${await this.#note(top, { left, modes })}`, `update refs/points/${id} ${c}`]);
    // A state from before you went back can be the only place of your work. So it does not count for the limit, and stays for a week.
    const count = all.filter((x) => x.why !== 'back').slice(Math.max(1, this.keep - (why === 'back' ? 0 : 1))); await this.#drop(top, all.filter((x) => count.includes(x) || now - x.t > 7 * DAY)); return { id, t: +id, tree, why, text };
  }

  // why: 'before' a message, 'after' an answer, or 'back' before you go back. until: after this time, the state could hold work of the agent already.
  save(top, why, text, { now = Date.now(), until = Infinity } = {}) {
    return this.#one(top, async () => { const state = await this.#now(top); if (Date.now() > until) throw fail('It took too long, and the agent worked already.', 'late'); return this.#keep(top, state, why, text, now); }).then((r) => { this.problems.delete(top); return r; }, (e) => { this.problems.set(top, e.message); throw e; });
  }

  // The states of a folder, each with the number of files that are different now.
  list(top) {
    return this.#one(top, async () => {
      const all = await this.#all(top); if (!all.length) return []; const { tree } = await this.#now(top), out = [];
      // Your git can clean up what an old state needs. Then only this state goes, and not the list.
      for (const { id, t, tree: was, why, text } of all) try { out.push({ id, t, why, text, files: was === tree ? 0 : (await this.#git(top, ['diff-tree', '-r', '-z', '--name-only', '--no-renames', was, tree])).split('\0').length - 1 }); } catch (e) { if (e.slow) throw e; } return out;
    });
  }
  // files: what changes. stay: files that look new, but were there at that time, outside the state. They keep their present text.
  async #diff(top, point, left, now) {
    const l = (await this.#git(top, ['diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-renames', now, point])).split('\0'), files = [], stay = [], was = left ? listed(left) : () => true, locked = (f) => { const s = look(path.join(top, f)); return Boolean(s?.isFile()) && !readable(path.join(top, f)); };
    for (let i = 0; i + 1 < l.length; i += 2) { const [, , , to, how] = l[i].split(' '), file = l[i + 1]; if (!this.shown(path.join(top, file))) continue; if ((how === 'D' && was(file)) || (how === 'A' && locked(file))) stay.push(file); else files.push({ how: { A: 'again', D: 'gone' }[how] ?? 'changed', file, ...(how !== 'D' && { to }) }); } return { files, stay };
  }
  // A file can be there although git ignores it now. Then it does not come back, but gets its old text.
  #tell(top, { files, stay }) { return { files: files.map(({ how, file }) => ({ how: how === 'again' && look(path.join(top, file))?.isFile() ? 'changed' : how, file })), stay: stay.slice(0, 100) }; }
  // What would happen: 'again' comes back, 'gone' goes away, 'changed' gets its old text. mark: this answer, so that a yes counts only for it.
  what(top, id) { return this.#one(top, async () => { const p = await this.#find(top, id), { left } = await this.#about(top, id), { tree } = await this.#now(top); return { mark: tree, ...this.#tell(top, await this.#diff(top, p.tree, left, tree)) }; }); }
  async #find(top, id) { const p = (await this.#all(top)).find((x) => x.id === id); if (!p) throw fail('This state is not there any more.', 'gone'); return p; }

  // stay: folders in which an agent runs. They stay, also if they are empty then.
  // Goes back. First it saves the present state, so you can also take this step back. Commits, branches and files that git ignores stay as they are.
  back(top, id, mark, { now = Date.now(), stay = [] } = {}) {
    return this.#one(top, async () => {
      const p = await this.#find(top, id), { left, modes } = await this.#about(top, id); let present = await this.#now(top), d = await this.#diff(top, p.tree, left, present.tree); if (mark !== present.tree) return { ok: false, mark: present.tree, ...this.#tell(top, d) };
      // A file can be there although the present state does not have it: git ignores it now, or it is too large. It would get lost, so it goes into the saved state first.
      const linked = behindLink(top), on = (f) => look(path.join(top, f)), was = new Map(d.files.filter((f) => f.how === 'gone').map((f) => [fold(f.file), on(f.file)?.ino]));
      // On a Mac, "A.txt" and "a.txt" are one file. If only the name changed, the file is in the saved state already.
      const hides = d.files.filter((f) => f.how === 'again' && !linked(f.file)).filter((f) => { const s = on(f.file); return s && (s.isFile() || s.isSymbolicLink()) && was.get(fold(f.file)) !== s.ino; }).map((f) => f.file); if (hides.length) { present = await this.#now(top, hides); d = await this.#diff(top, p.tree, left, present.tree); } const { files } = d;
      if (!files.length) return { ok: true, files: 0 };
      // git can clean up old objects of your repository. Then TokTok changes nothing, instead of only a part.
      const ids = files.filter((f) => f.to).map((f) => f.to); if (/ missing$/m.test(await this.#git(top, ['cat-file', '--batch-check'], ids.map((x) => `${x}\n`).join('')))) throw fail('A file of this state is not on this computer any more, so TokTok cannot go back to it.', 'gone');
      this.#free(top, files); const saved = await this.#keep(top, present, 'back', p.text, now), put = files.filter((f) => f.how !== 'gone').map((f) => f.file), gone = files.filter((f) => f.how === 'gone').map((f) => f.file);
      // You or a program can write a file while TokTok saves. Such a text is in no state, so TokTok stops.
      // A folder, and a file behind a link, are not in the state. #free looked at them.
      // A Mac can find "read.txt" under the name "Read.txt". So a file that is there now must have the stamp of one of the names with the same letters.
      const sees = (f) => { const s = on(f); return !s || s.isDirectory() || linked(f) ? null : stamp(s); }, like = new Map(); for (const [f, s] of present.stamps) if (s) like.set(fold(f), [...(like.get(fold(f)) ?? []), s]);
      const moved = files.find((f) => { const s = sees(f.file); return s === null ? Boolean(present.stamps.get(f.file)) : !like.get(fold(f.file))?.includes(s); }); if (moved) throw fail(`"${moved.file}" changed in this moment. TokTok changed nothing. Try again, please.`, 'busy');
      try {
        for (const f of gone) { try { unlinkSync(path.join(top, f)); } catch (e) { if (e.code !== 'ENOENT') throw e; } for (let x = path.dirname(f); x !== '.' && !stay.some((s) => s === path.join(top, x) || s.startsWith(path.join(top, x, '/'))); x = path.dirname(x)) try { rmdirSync(path.join(top, x)); } catch { break; } }
        // If two names are one file here, the other name is gone too. It belongs to the state, so it comes back.
        const same = new Set(gone.map(fold)); if (same.size) put.push(...parts(await this.#git(top, ['ls-tree', '-r', '-z', '--name-only', p.tree])).filter((f) => same.has(fold(f)) && !on(f) && !put.includes(f) && this.shown(path.join(top, f))));
        if (put.length) await this.#git(top, ['restore', `--source=${p.tree}`, '--worktree', '--overlay', '--pathspec-from-file=-', '--pathspec-file-nul'], names(put));
        for (const f of put) if (Object.hasOwn(modes, f) && on(f)?.isFile()) chmodSync(path.join(top, f), modes[f]);
      } catch (e) { throw fail(`${e.message}. Only a part of the files went back. The state from before is the first one in the list.`); }
      return { ok: true, files: files.length, saved: saved.id };
    });
  }

  // A folder can be in the place of a file, or a file in the place of a folder. TokTok goes on only if all of it is in the saved state.
  #free(top, files) {
    const gone = new Set(files.filter((f) => f.how === 'gone').map((f) => f.file)), at = (f) => look(path.join(top, f)), stop = (f) => { throw fail(`"${f}" is in the way, and it is in no saved state. TokTok changed nothing.`, 'way'); };
    const inside = (d) => { for (const e of readdirSync(path.join(top, d), { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) inside(f); else if (!gone.has(f)) stop(f); } };
    for (const { file } of files.filter((f) => f.how !== 'gone')) {
      const s = at(file); if (s?.isDirectory()) inside(file); else if (s && !s.isFile() && !s.isSymbolicLink()) stop(file);
      for (let d = path.dirname(file); d !== '.'; d = path.dirname(d)) { const x = at(d); if (x && !x.isDirectory() && !gone.has(d)) stop(d); }
    }
  }

  // Stores of folders that nobody used for a week go away, and so do the files that no state needs any more.
  async tidy(now = Date.now()) {
    let all = []; try { all = readdirSync(this.dir); } catch { /* no state yet */ }
    for (const d of all) { const s = path.join(this.dir, d); if (now - Math.max(...['index', 'HEAD'].map((f) => look(path.join(s, f))?.mtimeMs ?? 0)) > 8 * DAY) { rmSync(s, { recursive: true, force: true }); continue; }
      let top; try { top = readFileSync(path.join(s, 'top'), 'utf8'); } catch { continue; } if (existsSync(top)) await this.#one(top, async () => {
        // A store can have 1 GB. If it has more, the older half of its states goes away, and git packs the rest again without them.
        const c = await this.#git(top, ['count-objects', '-v']), kb = +(c.match(/^size: (\d+)/m)?.[1] ?? 0) + +(c.match(/^size-pack: (\d+)/m)?.[1] ?? 0), all = await this.#all(top), some = all.filter((x) => x.why !== 'back');
        // If git cannot pack the store again, the states stay until the next start of TokTok.
        if (kb > this.most && !this.#stuck.has(`pack ${top}`)) { await this.#drop(top, some.slice(Math.ceil(some.length / 2))); await this.#git(top, ['repack', '-a', '-d', '-q', `--unpack-unreachable=${this.fresh}`], '', { ms: 5 * LONG }).catch(() => this.#stuck.add(`pack ${top}`)); }
        await this.#git(top, ['prune', `--expire=${this.fresh}`]);
      }).catch(() => {}); }
  }
}
