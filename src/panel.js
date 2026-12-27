// A command such as /usage opens a window on the screen of the agent, or prints a few lines there. Most logs say nothing about it, so TokTok reads the screen.
import { KEY } from './screen.js';

// The last line of a window tells how to close it.
const CLOSE = /\besc(?:\/\w+)?(?: to)? (close|cancel|exit|back|go back|dismiss|quit)\b/i;
// Antigravity shows this line while it works, and below its list of commands.
const WORKS = /^\s*esc to cancel(\s{2,}|$)|\bContinuing automatically\s+(?:at|in)\s+\d/i; // the second one: Claude Code waits for the end of a limit
const RULE = /^(?:[▔─━]{20,}|\s?▔{20,}(?: .*)?)$/;
const LINES = /^[\s─━═▔▁▂▄▀╌│┃╭╮╰╯┌┐└┘├┤]+$/;
const CLOCK = /^[⠁-⣿✻✽✶✳✢]|esc to interrupt/;
const INPUT = /^\s*[│┃▌]?\s*[❯›>→](\s|$)/;
const rows = (screen) => { const l = String(screen || '').split('\n').map((x) => x.trimEnd()); while (l.length && !l.at(-1)) l.pop(); return l; };
const art = (l) => { const s = l.replace(/\s/g, ''), dots = s.match(/[⠁-⣿]/g)?.length ?? 0; return dots > 3 && dots / s.length > .5; };

// before: the last screen without a window. What both screens share at the top does not belong to the window.
export function parsePanel(screen, before = '') {
  const L = rows(screen), p = boxed(L) || overlay(L) || below(L, rows(before)); if (!p) return null;
  const text = tidy(p.lines); if (!text) return null;
  const h = p.hint, has = (re) => re.test(h), list = p.list || p.lines.some((l) => /^\s*[❯›>→]\s+\S/.test(l));
  const keys = [has(/←\/→/) && ['left', 'right'], has(/\btab (switch|tabs)\b/i) && 'tab', (has(/↑\/?↓|↓ to/) || list) && ['up', 'down'], has(/pgup/i) && ['pageUp', 'pageDown'], (has(/\benter\b(?!\/)/i) || p.list) && 'enter', 'esc'].flat().filter(Boolean);
  return { title: text.trim().split(/\s{2,}|\n/)[0].replace(/^[\W_]+/, '').slice(0, 60), text, keys, asks: /cancel/i.test(h.match(CLOSE)?.[1] ?? '') };
}

// Grok draws a box over the screen.
function boxed(L) {
  for (let i = L.length - 1; i >= Math.max(0, L.length - 12); i--) {
    const at = L[i].search(CLOSE); if (at < 0) continue;
    const from = L[i].lastIndexOf('│', at), to = L[i].indexOf('│', at); if (from < 0 || to < 0) continue;
    const end = L.findIndex((l, k) => k > i && l[from] === '└' && l[to] === '┘'); if (end < 0 || end > i + 3) continue;
    let top = i; while (top > 0 && L[top - 1][from] === '│') top--;
    let hint = i; while (hint > top && /\s\|\s/.test(L[hint - 1].slice(from + 1, to))) hint--;
    return { lines: L.slice(top, hint).map((l) => l.slice(from + 1, to)), hint: L.slice(hint, i + 1).map((l) => l.slice(from + 1, to)).join(' ') };
  }
  return null;
}

// OpenCode puts a plain block over the screen, with its name on the left and "esc" on the right.
function overlay(L) {
  const top = L.findIndex((l, i) => /^\s{10,}\S[\w ]{1,40}\s{5,}esc(\/enter)?$/.test(l) && !L[i - 1]?.trim()); if (top < 0) return null;
  const from = L[top].search(/\S/), to = L[top].length + 3, out = [L[top].replace(/\s+esc(\/enter)?$/, '').slice(from - 2)];
  for (const l of L.slice(top + 1)) { if (l.slice(from - 3, from).replace(/^ ●/, '').trim()) break; out.push(l.slice(from - 2, to)); }
  return { lines: out, hint: 'esc close', list: out.some((l) => l.trim() === 'Search') };
}

// All others use the lower part of the screen, and their last line tells how to close it. Antigravity has one more line, far to the right.
function below(L, before) {
  // Claude Code shows the closing line only at the end of a long window. Before that, an arrow at the right side tells that there is more.
  const lid = /(?:^|\S)\s{10,}↓$/.test(L.at(-1) ?? '') ? L.findLastIndex((l) => /^\s?▔{20,}(?: |$)/.test(l)) : -1;
  if (lid >= 0) return { lines: [...L.slice(lid + 1, -1), L.at(-1).replace(/\s*↓$/, '')], hint: '←/→ to switch · ↑/↓ to scroll · esc to close' };
  let at = -1; for (let i = L.length - 1, seen = 0; i >= 0 && seen < 3; i--) if (L[i].trim()) { seen++; if (CLOSE.test(L[i]) && !WORKS.test(L[i])) { at = i; break; } }
  if (at < 0 || L.slice(at + 1).some((l) => l.trim() && !/^\s{20,}\S/.test(l))) return null;
  let same = 0; for (let k = 0; k < before.length; k++) { let n = 0; while (n < at && k + n < before.length && L[n] === before[k + n]) n++; if (L.slice(0, n).some((l) => l.trim())) same = Math.max(same, n); }
  const top = Math.max(L.slice(0, at).findLastIndex((l) => RULE.test(l)) + 1, same);
  return { lines: L.slice(top, at), hint: L[at] };
}

// The words without the lines and pictures around them.
function tidy(lines) {
  const l = lines.map((x) => x.replace(/^└ /, '').replace(/^\s*[│┃]|[│┃]\s*$/g, (m) => ' '.repeat(m.length)).trimEnd()).map((x) => (LINES.test(x) || art(x) ? '' : x));
  const edge = Math.min(...l.filter(Boolean).map((x) => x.search(/\S/)), 99);
  return l.map((x) => x.slice(edge)).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '').slice(0, 12000);
}

// What a command printed: the lines that were not on the screen before it, without the input line and the lines below it.
// An agent can draw its screen again with other spaces and line ends, so only the letters count. The same answer a second time is new.
export function printed(before, after, cmd) {
  const tight = (l) => l.replace(/[\s│┃]+/g, ''), old = tight(before), seen = new Map(), L = rows(after), out = [];
  const input = L.findLastIndex((l) => INPUT.test(l) || /^\s*╹▀/.test(l));
  L.forEach((l, i) => {
    const t = tight(l), n = (seen.get(t) ?? 0) + 1; seen.set(t, n);
    if (!t) out.push(''); else if (old.split(t).length > n || INPUT.test(l) || t === tight(cmd) || CLOCK.test(l.trim())) return;
    else if (input < 0 || i < input || /^\s*│/.test(l)) out.push(l.replace(/^(\s*)⎿ /, '$1  '));
  });
  return tidy(out);
}

export const PANEL_KEYS = { left: KEY.left, right: KEY.right, tab: KEY.tab, up: KEY.up, down: KEY.down, pageUp: '\x1b[5~', pageDown: '\x1b[6~', enter: KEY.enter, esc: KEY.esc };
