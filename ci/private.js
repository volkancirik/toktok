// Looks for keys and private text before they leave this computer. The git hooks in ci/hooks call it,
// and GitHub runs it on the commits of each pull request.
// The rules come from .gitleaks.toml, so this computer and GitHub look for the same things. GitHub also runs all the default rules of gitleaks.
// Your own private words (names of other projects, of people, of machines) never go into the repo. Put one regex on each line of
// ~/.config/toktok/private-words, or of the file that TOKTOK_PRIVATE_WORDS names. A line that starts with ! is a match that you allow.
//
//   node ci/private.js --staged                        what `git commit` is about to save
//   node ci/private.js --message FILE                  the message of a commit
//   node ci/private.js --push                          what `git push` is about to send (the hook gives the refs on stdin)
//   node ci/private.js --range A..B [--name BRANCH]    the commits from A to B, and the name of the branch
//   node ci/private.js FILE...                         any files, for example the text of a pull request
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { badWords, prose } from './style.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });

// Only the parts of TOML that .gitleaks.toml uses: [[rules]], [[rules.allowlists]], and key = '''text''', "text", a number or a list of '''text'''.
const value = (v) => v.startsWith('[') ? [...v.matchAll(/'''(.*?)'''|"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1] ?? JSON.parse(`"${m[2]}"`))
  : v.startsWith("'''") ? v.slice(3, -3) : v.startsWith('"') ? JSON.parse(v) : Number(v);
// gitleaks reads Go regexes. The rules use only what JavaScript reads the same way, and (?i) at the start.
const regex = (s, g = '') => s.startsWith('(?i)') ? new RegExp(s.slice(4), `${g}i`) : new RegExp(s, g);
export function rules(text = readFileSync(path.join(root, '.gitleaks.toml'), 'utf8')) {
  const all = []; let at = null;
  for (const line of text.split('\n').map((l) => l.trim())) {
    if (line === '[[rules]]') all.push(at = { allowlists: [] });
    else if (line === '[[rules.allowlists]]') all.at(-1).allowlists.push(at = {});
    else if (line.startsWith('[')) at = null;
    else if (at && /^\w+\s*=/.test(line)) { const i = line.indexOf('='); at[line.slice(0, i).trim()] = value(line.slice(i + 1).trim()); }
  }
  return all.map((r) => ({ id: r.id, why: r.description, regex: r.regex && regex(r.regex, 'g'), path: r.path && regex(r.path), group: r.secretGroup || 0,
    allow: r.allowlists.map((a) => ({ target: a.regexTarget || 'secret', regexes: (a.regexes || []).map((s) => regex(s)), paths: (a.paths || []).map((s) => regex(s)) })) }));
}
// GitHub runs all the default rules of gitleaks. This computer may not have gitleaks, so the hooks look at least for these keys.
const KEYS = [
  ['private-key', /-----BEGIN[ A-Z0-9]*PRIVATE KEY(?: BLOCK)?-----/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/g],
  ['api-key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/g],
  ['aws-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['google-key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['slack-token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
].map(([id, re]) => ({ id, why: 'A key or a token.', regex: re, group: 0, allow: [] }));

export function ownWords(file = process.env.TOKTOK_PRIVATE_WORDS || path.join(os.homedir(), '.config', 'toktok', 'private-words')) {
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const re = (l) => { try { return new RegExp(l.replace(/^!/, ''), 'gi'); } catch (e) { throw new Error(`${file}: "${l}" is not a regex. ${e.message}`); } };
  return { words: lines.filter((l) => !l.startsWith('!')).map(re), allow: lines.filter((l) => l.startsWith('!')).map(re) };
}

const allowed = (r, file, line, match, secret) => r.allow.some((a) => a.paths.some((p) => p.test(file)) || a.regexes.some((x) => x.test(a.target === 'line' ? line : a.target === 'match' ? match : secret)));
const hide = (s) => s.length > 8 ? `${s.slice(0, 4)}…` : '…';

// parts: pieces of text, each { where, text, line, style }, where line is the number of its first line and style asks for the word check too.
// names: the paths of files that come in. own: your private words, or null.
export function scan(parts, names = [], { all = rules(), own = ownWords() } = {}) {
  const found = [], add = (where, n, id, why, text) => found.push({ where: n ? `${where}:${n}` : where, id, why, text });
  for (const { where, text, line: first = 1, style } of parts) {
    const start = (i) => text.lastIndexOf('\n', i - 1) + 1, lineAt = (i) => first + text.slice(0, i).split('\n').length - 1;
    const lineText = (i) => { const e = text.indexOf('\n', i); return text.slice(start(i), e < 0 ? undefined : e); };
    for (const r of [...all, ...KEYS]) {
      if (!r.regex || (r.path && !r.path.test(where))) continue;
      for (const m of text.matchAll(r.regex)) { const secret = m[r.group] ?? m[0]; if (!allowed(r, where, lineText(m.index), m[0], secret)) add(where, lineAt(m.index), r.id, r.why, hide(secret)); }
    }
    for (const w of own?.words ?? []) for (const m of text.matchAll(w)) {
      const l = lineText(m.index), at = m.index - start(m.index);
      if (!own.allow.some((a) => [...l.matchAll(a)].some((x) => x.index <= at && x.index + x[0].length >= at + m[0].length))) add(where, lineAt(m.index), 'own-words', 'A word from your private list.', m[0]);
    }
    if (style) for (const b of badWords(prose(text))) add(where, lineAt(b.index), 'plain-words', 'We write ASD-STE100: use a short, plain word.', b.word);
  }
  for (const n of names) {
    for (const r of all) if (r.path && !r.regex && r.path.test(n) && !allowed(r, n, n, n, n)) add(n, 0, r.id, r.why, n);
    for (const w of own?.words ?? []) if (new RegExp(w.source, 'i').test(n)) add(n, 0, 'own-words', 'A word from your private list.', n);
  }
  return found;
}

const words = (file) => /\.(md|txt)$/i.test(file);
// The lines that a diff adds: one piece of text for each run of added lines.
export function added(diff) {
  const parts = []; let file = null, n = 0, run = null;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) { file = null; run = null; }
    else if (l.startsWith('+++ ')) { file = l.startsWith('+++ b/') ? l.slice(6) : null; run = null; }
    else if (l.startsWith('@@')) { n = Number(/\+(\d+)/.exec(l)[1]); run = null; }
    else if (file && l.startsWith('+')) { if (run) run.text += `\n${l.slice(1)}`; else parts.push(run = { where: file, line: n, text: l.slice(1), style: words(file) }); n++; }
    else if (!l.startsWith('-') && !l.startsWith('\\')) run = null;
  }
  return parts;
}
const list = (s) => s.split('\0').filter(Boolean);
// The text of a commit message, as git keeps it: no comment lines, nothing under the scissors line.
export const message = (t) => t.split(/^# -+ >8 -+$/m)[0].split('\n').filter((l) => !l.startsWith('#')).join('\n').trim();

function commits(revs) {
  const parts = [], names = [];
  for (const sha of git('rev-list', ...revs).split('\n').filter(Boolean)) {
    const [people, parents, text] = git('show', '-s', '--format=%an <%ae>, %cn <%ce>%x00%P%x00%B', sha).split('\0'), id = sha.slice(0, 7);
    parts.push({ where: `commit ${id}, its author`, text: people }, { where: `commit ${id}, its message`, text, style: true });
    // A merge brings the work of other commits, which have their own check. Only the text that solves a conflict is new.
    const merge = parents.trim().includes(' ');
    parts.push(...added(git('show', '--format=', '-U0', '--no-color', '--no-ext-diff', '--no-renames', ...(merge ? ['--remerge-diff'] : []), sha)));
    if (!merge) names.push(...list(git('show', '--format=', '--name-only', '--diff-filter=AC', '-z', '--no-renames', sha)));
  }
  return { parts, names };
}

function input(args) {
  const [mode, ...rest] = args;
  if (mode === '--staged') return { what: 'this commit', parts: added(git('diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--no-renames')), names: list(git('diff', '--cached', '--name-only', '--diff-filter=AC', '-z', '--no-renames')) };
  if (mode === '--message') return { what: 'this commit', parts: [{ where: 'the commit message', text: message(readFileSync(rest[0], 'utf8')), style: true }], names: [] };
  if (mode === '--range') {
    const c = commits([rest[0]]), name = rest[1] === '--name' ? rest[2] : null;
    if (name) c.parts.push({ where: 'the branch name', text: name });
    return { what: 'this pull request', ...c };
  }
  if (mode === '--push') {
    const parts = [], names = [];
    for (const l of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
      const [local, sha, remote] = l.split(' '); if (/^0+$/.test(sha)) continue;
      parts.push({ where: 'the branch name', text: `${local}\n${remote}` });
      const c = commits([sha, '--not', '--remotes']); parts.push(...c.parts); names.push(...c.names);
    }
    return { what: 'this push', parts, names };
  }
  return { what: 'these files', parts: args.map((f) => ({ where: f, text: readFileSync(f, 'utf8'), style: words(f) })), names: [] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { what, parts, names } = input(process.argv.slice(2)), found = scan(parts, names);
  if (found.length) {
    console.error(`TokTok stopped ${what}. This text must not go into the public repo:\n`);
    for (const f of found) console.error(`  ${f.where}  ${f.id}: ${f.text}\n    ${f.why}`);
    console.error('\nChange the text. If it is safe, add an allow rule to .gitleaks.toml, or a line with ! to your private list.');
    process.exit(1);
  }
}
