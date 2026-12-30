// Turns raw tool calls into small steps that a clip can play.
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const cut = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g;
export const plain = (s) => String(s ?? '').replace(ANSI, '').replace(/\r/g, '');
const lines = (s, max = 40) => plain(s).split('\n').slice(0, max).map((l) => cut(l, 160));

export function edit(file, before, after, extra = {}) {
  let a = plain(before).split('\n'), b = plain(after).split('\n');
  if (!before) a = [];
  if (!after) b = [];
  while (a.length && b.length && a[0] === b[0]) { a.shift(); b.shift(); }
  while (a.length && b.length && a.at(-1) === b.at(-1)) { a.pop(); b.pop(); }
  if (b.at(-1) === '') b.pop();
  // patch: the log has the old text, so this changes a part of a file. A write without it can replace a whole file.
  return { kind: 'edit', file, minus: a.length, plus: b.length, del: a.slice(0, 14).map((l) => cut(l, 160)), add: b.slice(0, 40).map((l) => cut(l, 160)), size: a.length + b.length, ...(before && { patch: true }), ...extra };
}

export function editFromDiff(file, diff, extra = {}) {
  const body = plain(diff).split('\n').filter((l) => !/^(---|\+\+\+|@@|diff |index |Index|===)/.test(l));
  const del = body.filter((l) => l[0] === '-').map((l) => l.slice(1)), add = body.filter((l) => l[0] === '+').map((l) => l.slice(1));
  // A diff with lines around the change changes a part of a file. Without them, it can be a whole file.
  return { kind: 'edit', file, minus: del.length, plus: add.length, del: del.slice(0, 14).map((l) => cut(l, 160)), add: add.slice(0, 40).map((l) => cut(l, 160)), size: del.length + add.length, ...(body.some((l) => l[0] === ' ') && { patch: true }), ...extra };
}

export function run(cmd, extra = {}) { return { kind: 'run', cmd: cut(plain(cmd), 600), full: /<</.test(cmd) || String(cmd).length > 600 ? cut(plain(cmd), 40000) : undefined, out: [], ok: null, size: 1, ...extra }; }

export function finishRun(step, output, code) {
  const all = plain(output).replace(/\n+$/, '').split('\n');
  step.out = all.slice(-40).map((l) => cut(l, 160));
  step.outLines = all.length;
  step.size = Math.max(1, all.length);
  if (code !== undefined && code !== null) step.ok = Number(code) === 0;
  const t = tests(all.join('\n'));
  if (t) { step.tests = t; if (step.ok === null) step.ok = t.fail === 0; }
  return step;
}

// "cat > file <<EOF" is an edit, whatever the agent calls it. Returns the edits and what is left of the command.
const split = new WeakMap();
export function unfold(step) {
  if (step.kind !== 'run' || step.open || !/<</.test(step.full ?? step.cmd)) return [step];
  if (split.has(step)) return split.get(step);
  const out = [];
  let rest = (step.full ?? step.cmd).trim();
  for (;;) {
    const m = rest.match(/^cat\s*>\s*(\S+)\s*<<-?\s*(['"]?)(\w+)\2\n([\s\S]*?)\n\3\s*(?:\n|&&|;|$)\s*/);
    if (!m) break;
    out.push(edit(m[1].replace(/['"]/g, ''), '', m[4], { t: step.t })); rest = rest.slice(m[0].length);
  }
  if (!out.length || rest) out.push(out.length ? { ...step, cmd: cut(rest, 600), full: undefined } : step);
  split.set(step, out);
  return out;
}

// Test counts as the common runners print them.
export function tests(out) {
  const n = (re) => { const m = [...out.matchAll(re)].at(-1); return m ? +m[1] : null; };
  let pass = n(/^\s*(?:#|ℹ)\s*pass (\d+)/gm), fail = n(/^\s*(?:#|ℹ)\s*fail (\d+)/gm);                    // node --test
  if (pass === null && /^Tests:|^\s*Tests\s+|test result:|\bin [\d.]+s\b|^\s*\d+ pass\b/m.test(out)) {
    pass = n(/(\d+) pass(?:ed)?\b/g); fail = n(/(\d+) fail(?:ed|ures?)?\b/g);                             // jest, vitest, pytest, cargo, bun
  }
  if (pass === null && /^Ran \d+ tests? in/m.test(out)) { const all = n(/^Ran (\d+) tests?/gm); fail = (n(/failures=(\d+)/g) ?? 0) + (n(/errors=(\d+)/g) ?? 0); pass = all - fail; }
  if (pass === null && fail === null) return null;
  pass ??= 0; fail ??= 0;
  return pass + fail > 0 ? { pass, fail } : null;
}

// What a plain "rm" would remove. Reads sizes only, and only inside the agent's own folder.
export function loss(cmd, cwd) {
  if (!cmd || !cwd || /[;&|<>`$*?(){}\n]/.test(cmd)) return null;
  const w = cmd.trim().split(/\s+/);
  if (w[0] !== 'rm') return null;
  const files = [], LIMIT = 2000; let more = false, read = 0;
  const walk = (p) => {
    if (files.length >= LIMIT) { more = true; return; }
    const st = lstatSync(p, { throwIfNoEntry: false });    // rm deletes a link, not the files behind it
    if (!st) return;
    if (st.isDirectory()) { for (const f of readdirSync(p)) walk(path.join(p, f)); return; }
    let n = null;
    if (st.isFile() && st.size < 2e6 && (read += st.size) < 40e6) { const b = readFileSync(p); if (!b.includes(0)) n = b.toString('utf8').split('\n').length - (b.at(-1) === 10 ? 1 : 0); }
    files.push({ file: path.relative(cwd, p), lines: n, bytes: st.size });
  };
  try {
    for (const a of w.slice(1).filter((x) => !x.startsWith('-'))) {
      const p = path.resolve(cwd, a.replace(/^["']|["']$/g, ''));
      if (p === cwd || !p.startsWith(cwd + path.sep)) return null;
      walk(p);
    }
  } catch { return null; }
  if (!files.length) return null;
  files.sort((x, y) => (y.lines ?? 0) - (x.lines ?? 0));
  return { count: files.length, more, lines: files.reduce((s, f) => s + (f.lines ?? 0), 0), files: files.slice(0, 7) };
}

// A picture file that a step names, if it is inside the agent's folder and as new as the step.
const PIC = /[\w@%+./~-]+\.(?:png|jpe?g|webp|gif)\b/gi;
export function picture(step, cwd) {
  if (step.kind !== 'run' || step.open || step.ok === false) return null;
  for (const m of [step.cmd, ...step.out].join('\n').match(PIC) ?? []) {
    const p = path.resolve(cwd, m);
    if (!p.startsWith(cwd + path.sep)) continue;
    const st = statSync(p, { throwIfNoEntry: false });
    if (st?.isFile() && st.size < 12e6 && st.mtimeMs >= (step.from ?? step.t ?? 0) - 5000) return p;
  }
  return null;
}
export const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

export const say = (text, extra = {}) => ({ kind: 'say', text: cut(plain(text), 6000), size: Math.max(1, Math.round(String(text).length / 80)), ...extra });
export const user = (text, extra = {}) => ({ kind: 'user', text: cut(plain(text), 3000), size: 1, ...extra });
// A command of the agent itself, and what its screen showed for it. No model reads or writes these.
export const screen = (cmd, text = '', extra = {}) => ({ kind: 'screen', cmd: cut(plain(cmd), 200), text: cut(plain(text).replace(/^\n+|\s+$/g, ''), 12000), size: 1, ...extra });
export const look = (what, extra = {}) => ({ kind: 'look', what: cut(plain(what), 200), size: 1, ...extra });
export { lines };
