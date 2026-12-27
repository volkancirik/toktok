// What changed in a folder: all commits since its branch left the main branch, and all that has no commit yet. This only reads.
import { execFile } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

const MOST_FILES = 400, MOST_LINES = 2500, LONGEST = 600;
// No lock file that could stop an agent, no hooks, and no other programs that the repository names.
const SAFE = ['--no-optional-locks', '--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false'];
const DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-relative', '--submodule=short', '-M'];
const env = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))), LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' });
const fail = (message, code) => Object.assign(new Error(message), { code });

export const git = (cwd, args, ok = [0], timeout = 10000) => new Promise((res, rej) => execFile('git', [...SAFE, ...args], { cwd, timeout, maxBuffer: 32e6, env: env() }, (e, out, err) => {
  if (!e || ok.includes(e.code)) return res(out);
  rej(e.code === 'ENOENT' ? fail('git is not installed.', 'git') : e.killed ? fail('git needs too much time in this folder.', 'git') : e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? fail('This change is too big to show.', 'big') : fail(String(err).trim().split('\n')[0].slice(0, 200) || 'git does not answer.', 'git'));
}));
const line = (cwd, args) => git(cwd, args).then((t) => t.trim(), () => '');

// The point where the work of this branch starts: the newest commit that it shares with the main branch, here or at the server.
// base: the commit where a copy began.
async function start(cwd, base) {
  const [head, branch, remote] = await Promise.all([line(cwd, ['rev-parse', '--verify', '-q', 'HEAD']), line(cwd, ['symbolic-ref', '-q', '--short', 'HEAD']), line(cwd, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'])]);
  if (!head) return { from: (await git(cwd, ['hash-object', '-t', 'tree', '/dev/null'])).trim(), branch, commits: 0 };
  if (base) return { from: base, branch, main: 'the copy', commits: +(await line(cwd, ['rev-list', '--count', `${base}..HEAD`])) };
  const names = [...new Set([remote, 'origin/main', 'origin/master', 'main', 'master'])].filter((n) => n && n !== branch);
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
async function untracked(top, file) {
  const f = { file, how: 'new', fresh: true };
  if (file.endsWith('/')) return { ...f, folder: true };
  try {
    const s = await lstat(path.join(top, file)); if (!s.isFile()) return s.isSymbolicLink() ? { ...f, plus: 1, minus: 0 } : null;
    if (s.size > 2e6) return { ...f, big: true };
    const b = await readFile(path.join(top, file)); if (b.subarray(0, 8000).includes(0)) return { ...f, binary: true };
    let n = 0; for (const c of b) if (c === 10) n++;
    return { ...f, plus: n + (b.length > 0 && b.at(-1) !== 10 ? 1 : 0), minus: 0 };
  } catch { return null; }                                                              // the agent removed it in this moment
}

async function read(cwd, shown, base) {
  // The way up from the folder keeps the name that you know. git itself answers with the real path behind a link.
  let up; try { up = (await git(cwd, ['rev-parse', '--show-cdup'])).trim(); } catch (e) { if (/not a git repository/i.test(e.message)) return null; throw e; }
  const top = path.resolve(cwd, up), s = await start(top, base);
  const [list, fresh] = await Promise.all([git(top, [...DIFF, '--raw', '--numstat', '-z', s.from, '--']), git(top, ['ls-files', '--others', '--exclude-standard', '-z'])]);
  const all = readList(list), news = fresh.split('\0').filter(Boolean).filter((f) => shown(path.join(top, f)));
  const files = [...all.filter((f) => shown(path.join(top, f.file)) && (!f.was || shown(path.join(top, f.was)))), ...news.map((file) => ({ file, fresh: true }))].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return { top, ...s, files };
}

// shown: says if TokTok may show a path, because you can hide folders.
export async function changes(cwd, shown = () => true, base = null) {
  const r = await read(cwd, shown, base); if (!r) return { git: false };
  const some = (await Promise.all(r.files.slice(0, MOST_FILES).map((f) => (f.fresh ? untracked(r.top, f.file) : f)))).filter(Boolean), name = (f) => path.relative(cwd, path.join(r.top, f)) + (f.endsWith('/') ? '/' : '');
  return { git: true, top: r.top, branch: r.branch, main: r.main, pushed: r.pushed, commits: r.commits, from: r.from.slice(0, 12), more: Math.max(0, r.files.length - MOST_FILES), files: some.map((f) => ({ ...f, file: name(f.file), ...(f.was && { was: name(f.was) }) })) };
}

// The lines of one file. Only a file of the list above: the page cannot ask for any other file of this computer.
export async function change(cwd, file, shown = () => true, base = null) {
  const r = await read(cwd, shown, base), id = r && path.relative(r.top, path.resolve(cwd, file)), f = r?.files.find((x) => x.file === id);
  if (!f) throw fail('This file has no changes now.', 'file');
  if (f.fresh && (await lstat(path.join(r.top, f.file))).size > 2e6) throw fail('This file is too big to show.', 'big');
  const out = f.fresh ? await git(r.top, [...DIFF, '--no-index', '--', '/dev/null', f.file], [0, 1]) : await git(r.top, [...DIFF, r.from, '--', ...(f.was ? [f.was] : []), f.file]);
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
