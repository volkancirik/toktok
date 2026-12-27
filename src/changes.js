// What changed in a folder: all commits since its branch left the main branch, and all that has no commit yet. This only reads.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';

const MOST_FILES = 400, MOST_LINES = 2500, LONGEST = 600, MOST_BYTES = 2e7;
// No lock file that could stop an agent, no hooks, and no other programs that the repository names.
const SAFE = ['--no-optional-locks', '--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false'];
const DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-relative', '--submodule=short', '--ignore-submodules=dirty', '-M'];
const env = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' }); // an old git knows only the last one: no way to a server
const fail = (message, code) => Object.assign(new Error(message), { code });

export const git = (cwd, args, ok = [0], { timeout = 10000, more } = {}) => new Promise((res, rej) => execFile('git', [...SAFE, ...args], { cwd, timeout, maxBuffer: 32e6, env: { ...env(), ...more } }, (e, out, err) => {
  if (!e || (ok.includes(e.code) && (out || !err))) return res(out);
  rej(e.code === 'ENOENT' ? (existsSync(cwd) ? fail('git is not installed.', 'git') : fail('The folder of this agent is gone.', 'gone')) : /could not fetch|promisor|lazy fetch/i.test(err) ? fail('The old text of this file is only at the server, and TokTok does not load it.', 'far') : e.killed ? fail('git needs too much time in this folder.', 'git') : e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? fail('This change is too big to show.', 'big') : fail(String(err).trim().split('\n')[0].slice(0, 200) || 'git does not answer.', 'git'));
}));
// The settings of a repository can name programs that change each file ("filters", such as Git LFS). TokTok runs none of them.
let old;
export async function noFilters(cwd) {
  const all = await git(cwd, ['config', '-z', '--name-only', '--get-regexp', '^filter\\.'], [0, 1]).catch(() => ''), names = [...new Set(all.split('\0').filter(Boolean).map((k) => k.slice(0, k.lastIndexOf('.'))))];
  if (names.length && (old ??= git(cwd, ['version']).then((v) => { const [, a, b] = v.match(/(\d+)\.(\d+)/) ?? []; return +a < 2 || (+a === 2 && +b < 31); })) && await old) throw fail('For this repository, TokTok needs git 2.31 or newer, because it has filters.', 'git');
  const set = names.flatMap((n) => [[`${n}.clean`, ''], [`${n}.process`, ''], [`${n}.required`, 'false']]); return { GIT_CONFIG_COUNT: String(set.length), ...Object.fromEntries(set.flatMap(([k, v], i) => [[`GIT_CONFIG_KEY_${i}`, k], [`GIT_CONFIG_VALUE_${i}`, v]])) };
}
const line = (cwd, args) => git(cwd, args).then((t) => t.trim(), () => '');

// The point where the work of this branch starts: the newest commit that it shares with the main branch, here or at the server.
// base: the commit where a copy began.
async function start(cwd, base) {
  const [head, branch, remote] = await Promise.all([line(cwd, ['rev-parse', '--verify', '-q', 'HEAD']), line(cwd, ['symbolic-ref', '-q', '--short', 'HEAD']), line(cwd, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'])]);
  if (!head) return { from: (await git(cwd, ['hash-object', '-t', 'tree', '/dev/null'])).trim(), branch, commits: 0 };
  if (base) return { from: base, branch, main: 'the copy', commits: +(await line(cwd, ['rev-list', '--count', `${base}..HEAD`])) };
  // On main itself, an old master says nothing, and the other way round.
  const all = ['main', 'master'].includes(branch) ? [remote, `origin/${branch}`] : [remote, 'origin/main', 'origin/master', 'origin/develop', 'main', 'master', 'develop'], names = [...new Set(all)].filter((n) => n && n !== branch);
  const found = await Promise.all(names.map(async (name) => {
    const from = await line(cwd, ['merge-base', 'HEAD', name.includes('/') ? `refs/remotes/${name}` : `refs/heads/${name}`]);
    return from && { from, main: name.replace(/^origin\//, ''), pushed: name === `origin/${branch}`, commits: +(await line(cwd, ['rev-list', '--count', `${from}..HEAD`])) };
  }));
  return { branch, ...(found.filter(Boolean).sort((a, b) => a.commits - b.commits)[0] ?? { from: head, commits: 0 }) };
}

const HOW = { A: 'new', D: 'gone', R: 'moved', C: 'new', U: 'conflict' };
// Reads "git diff --raw --numstat -z": first one record for each file with its state, then one with its counts.
export function readList(out) {
  const t = out.split('\0'), files = new Map(); let i = 0;
  while (i < t.length - 1) {
    const x = t[i++];
    if (x[0] === ':') {
      const how = x.split(' ').at(-1)[0], a = t[i++], file = 'RC'.includes(how) ? t[i++] : a;
      if (files.get(file)?.how !== 'conflict') files.set(file, { file, how: HOW[how] ?? 'changed', ...(how === 'R' && { was: a }) });
    } else {
      const [, plus, minus, name] = x.match(/^(\S+)\t(\S+)\t([^]*)$/), file = name || (i++, t[i++]), f = files.get(file); if (!f) continue;
      if (plus === '-') f.binary = true; else Object.assign(f, { plus: +plus, minus: +minus });
    }
  }
  return [...files.values()];
}
// A new file that git does not know yet. A link stays a link: TokTok does not read what it points to.
async function untracked(top, file, left) {
  const f = { file, how: 'new', fresh: true };
  if (file.endsWith('/')) return { ...f, folder: true };
  try {
    const s = await lstat(path.join(top, file)); if (!s.isFile()) return s.isSymbolicLink() ? { ...f, plus: 1, minus: 0 } : null;
    if (s.size > 2e6) return { ...f, big: true };
    if ((left.bytes -= s.size) < 0) return f;                                          // so many new files: no counts for the last ones
    const b = await readFile(path.join(top, file)); if (b.subarray(0, 8000).includes(0)) return { ...f, binary: true };
    let n = 0; for (let i = b.indexOf(10); i >= 0; i = b.indexOf(10, i + 1)) n++;
    return { ...f, plus: n + (b.length > 0 && b.at(-1) !== 10 ? 1 : 0), minus: 0 };
  } catch { return null; }                                                              // the agent removed it in this moment
}

async function read(cwd, shown, base) {
  // The way up from the folder keeps the name that you know. git itself answers with the real path behind a link.
  let up; try { up = (await git(cwd, ['rev-parse', '--show-cdup'])).trim(); } catch (e) { if (/not a git repository/i.test(e.message)) return null; throw e; }
  const top = path.resolve(cwd, up), [s, more] = await Promise.all([start(top, base), noFilters(top)]), run = (...args) => git(top, args, [0], { more });
  // Some clones leave old files at the server. Then git can still say which files changed, but not how many lines.
  const [list, fresh, both] = await Promise.all([run(...DIFF, '--raw', '--numstat', '-z', s.from, '--').catch((e) => { if (e.code !== 'far') throw e; return run(...DIFF, '--no-renames', '--raw', '-z', s.from, '--'); }), run('ls-files', '--others', '--exclude-standard', '-z'), run(...DIFF, '--name-only', '--diff-filter=U', '-z')]);
  const all = readList(list), known = new Set(all.map((f) => f.file)), news = fresh.split('\0').filter(Boolean).filter((f) => !known.has(f) && shown(path.join(top, f))); for (const f of all) if (both.split('\0').includes(f.file)) f.how = 'conflict';
  const files = [...all.filter((f) => shown(path.join(top, f.file)) && (!f.was || shown(path.join(top, f.was)))), ...news.map((file) => ({ file, fresh: true }))].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return { top, ...s, files, more };
}

// shown: says if TokTok may show a path, because you can hide folders.
export async function changes(cwd, shown = () => true, base = null) {
  const r = await read(cwd, shown, base); if (!r) return { git: false };
  const some = [], left = { bytes: MOST_BYTES }; for (const f of r.files.slice(0, MOST_FILES)) { const x = f.fresh ? await untracked(r.top, f.file, left) : f; if (x) some.push(x); }
  const name = (f) => path.relative(cwd, path.join(r.top, f)) + (f.endsWith('/') ? '/' : '');
  return { git: true, top: r.top, branch: r.branch, main: r.main, pushed: r.pushed, commits: r.commits, from: r.from, more: Math.max(0, r.files.length - MOST_FILES), files: some.map((f) => ({ ...f, file: name(f.file), ...(f.was && { was: name(f.was) }) })) };
}

// The lines of one file. Only a file of the list above: the page cannot ask for any other file of this computer.
export async function change(cwd, file, shown = () => true, base = null) {
  const r = await read(cwd, shown, base), id = r && path.relative(r.top, path.resolve(cwd, file)), f = r?.files.find((x) => x.file === id);
  if (!f) throw fail('This file has no changes now.', 'file');
  if (f.fresh) {
    const s = await lstat(path.join(r.top, f.file)); if (s.isSymbolicLink()) return { file, binary: false, parts: [{ old: 0, now: 1, about: '', lines: [`+${await readlink(path.join(r.top, f.file))}`] }], more: 0 };
    if (s.size > 2e6 || !s.isFile()) throw fail('This file is too big to show.', 'big');
  }
  const out = f.fresh ? await git(r.top, [...DIFF, '--no-index', '--', '/dev/null', `./${f.file}`], [0, 1], { more: r.more }) : await git(r.top, [...DIFF, r.from, '--', ...(f.was ? [f.was] : []), f.file], [0], { more: r.more });
  return { file, binary: /^Binary files .* differ$/m.test(out.split('\n@@')[0]), ...readDiff(out) };
}
export function readDiff(out) {
  const parts = []; let part = null, a = 0, b = 0, n = 0, more = 0;
  for (const l of out.replace(/\n$/, '').split('\n')) {
    const h = l.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)/);
    if (h && !a && !b) { a = +(h[2] ?? 1); b = +(h[4] ?? 1); part = { old: +h[1], now: +h[3], about: h[5].slice(0, 120), lines: [] }; if (n < MOST_LINES) parts.push(part); continue; }
    if (!part || (!a && !b) || l[0] === '\\') continue;                                 // the head of the file, or "No newline at end of file"
    const k = l[0] === '+' ? '+' : l[0] === '-' ? '-' : ' '; if (k !== '+') a--; if (k !== '-') b--;
    if (n++ < MOST_LINES) { const t = l.slice(1).replace(/\r$/, ''); part.lines.push(k + (t.length > LONGEST ? `${t.slice(0, LONGEST)}…` : t)); } else more++;
  }
  return { parts, more };
}
