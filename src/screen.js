// Reads the text of a terminal screen and finds an open menu.
// A menu is the one place where stray keys do harm, so this file decides when TokTok may type.
import { createHash } from 'node:crypto';

export const KEY = { enter: '\r', esc: '\x1b', tab: '\t', shiftTab: '\x1b[Z', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', ctrlC: '\x03', backspace: '\x7f' };

const RULE = /^\s*[─╌━═▔▁-]{8,}\s*$/;
const NUMBERED = /^(\s*)(?:([❯›>→●])\s*)?(\d{1,2})\.\s+(\S.*)$/;
const MARKED = /^(\s*)([❯›→▶])\s+(\S.*)$/;
const HINT = /(enter|return|esc|↑|↓|tab|arrow keys)\b.*\b(confirm|select|continue|submit|cancel|quit|dismiss|choose|toggle)/i;
const indent = (l) => l.match(/^\s*/)[0].length;
const strip = (l) => l.replace(/[\s\u00a0│┃]+$/, '').replace(/^\s*[┃│]\s?/, '');

export function parseMenu(screen) {
  const L = String(screen || '').split('\n').map(strip);
  while (L.length && !L.at(-1)) L.pop();
  const m = permissionBar(L) || numbered(L) || marked(L);
  if (!m) return null;
  m.command = findCommand(L, m.top);
  m.kind = m.command || /do you want to proceed|permission required|run this command|would you like to run|want to (allow|make this edit|create)/i.test(m.title) ? 'approval'
    : /trust (this|the)|do you trust|folder access/i.test([m.title, ...m.options.map((o) => o.label)].join(' ')) ? 'trust' : 'question';
  // No command found: keep the text above the menu, so that nobody approves something unseen.
  if (m.kind === 'approval' && !m.command) m.context = L.slice(Math.max(0, m.top - 22), m.top).filter((l) => l.trim() && !RULE.test(l)).slice(-14);
  delete m.top;
  // In a narrow pane the end of a label is on the next line.
  if (m.kind !== 'question') for (const o of m.options) if (o.note) { o.label += ` ${o.note}`; delete o.note; }
  m.sig = createHash('sha1').update(JSON.stringify([m.title, m.command, m.options.map((o) => o.label)])).digest('hex').slice(0, 12);
  return m;
}

// OpenCode: "△ Permission required", then the choices side by side on one line.
function permissionBar(L) {
  const top = L.findLastIndex((l) => /△\s*Permission required/.test(l));
  if (top < 0) return null;
  const row = L.findIndex((l, i) => i > top && /^\s*Allow once\s{2,}/.test(l));
  if (row < 0) return null;
  const labels = L[row].trim().split(/\s{2,}/).filter((x) => /^(Allow|Reject|Deny)/.test(x));
  return { title: 'Permission required', top, options: labels.map((label, i) => ({ label, keys: [...Array(i).fill(KEY.right), KEY.enter] })) };
}

function numbered(L) {
  let last = -1;
  for (let i = L.length - 1; i >= 0 && last < 0; i--) if (NUMBERED.test(L[i])) last = i;
  if (last < 0) return null;
  const found = [];
  let want = +L[last].match(NUMBERED)[3];
  for (let i = last; i >= 0 && want > 0; i--) {
    const m = L[i].match(NUMBERED);
    if (m && +m[3] === want) { found.unshift({ i, n: want, mark: m[2], label: m[4] }); want--; }
    else if (RULE.test(L[i]) && want > 0 && found.length && found[0].i - i > 6) return null;
  }
  if (want !== 0 || found.length < 2) return null;
  const tail = L.slice(last + 1, last + 14);
  if (!tail.some((l) => HINT.test(l))) return null;            // a plain list in a message has no key hint
  if (tail.filter((l) => l.trim()).length > 9) return null;     // text follows: the menu is old
  const cursor = Math.max(0, found.findIndex((f) => f.mark));
  const options = found.map((f, k) => {
    const end = found[k + 1]?.i ?? f.i + 3;
    const note = L.slice(f.i + 1, end).filter((l) => l.trim() && indent(l) > 3 && !HINT.test(l) && !RULE.test(l)).map((l) => l.trim()).join(' ');
    return option(f.label, k - cursor, note, L.some((l) => /❯|⏺|Claude/.test(l)) && f.n < 10 ? String(f.n) : null);
  });
  return { title: titleAbove(L, found[0].i), top: found[0].i, options };
}

// Menus without numbers: a marker on one line and its neighbours two columns to the right.
function marked(L) {
  for (let i = L.length - 1; i >= Math.max(0, L.length - 30); i--) {
    const m = L[i].match(MARKED);
    if (!m) continue;
    const col = m[1].length + 2, rows = [i];
    for (let k = i - 1; k >= 0 && L[k].trim() && indent(L[k]) === col && !RULE.test(L[k]); k--) rows.unshift(k);
    for (let k = i + 1; k < L.length && L[k].trim() && indent(L[k]) === col && !RULE.test(L[k]); k++) rows.push(k);
    if (rows.length < 2) continue;
    const texts = rows.map((r) => (r === i ? m[3] : L[r].trim()));
    const keyed = texts.filter((t) => /\((esc or )?(\w|tab|shift\+tab|esc)\)$/i.test(t)).length >= 2;
    if (!keyed && !L.slice(rows.at(-1) + 1, rows.at(-1) + 6).some((l) => HINT.test(l))) continue;
    return { title: titleAbove(L, rows[0]), top: rows[0], options: texts.map((t, k) => option(t, rows[k] === i ? 0 : k - rows.indexOf(i), '', null)) };
  }
  return null;
}

// Every option knows the exact keys that pick it.
function option(raw, distance, note, digit) {
  const lead = raw.match(/^\[([a-z])\]\s+(\S.*)$/);      // Cursor: "[a] Trust this workspace"
  if (lead) return { label: lead[2], keys: [lead[1]] };
  const hint = raw.match(/\s*\((?:esc or )?(\w|tab|shift\+tab|esc)\)\s*$/i)?.[1]?.toLowerCase();
  const label = raw.replace(/\s*\((?:esc or )?(?:\w|tab|shift\+tab|esc)\)\s*$/i, '').trim();
  const byHint = { esc: KEY.esc, tab: KEY.tab, 'shift+tab': KEY.shiftTab }[hint] ?? hint;
  const steps = Array(Math.abs(distance)).fill(distance < 0 ? KEY.up : KEY.down);
  const box = label.match(/^\[(.)\]\s*/);
  return { label: label.replace(/^\[.\]\s*/, ''), ...(note && { note }), ...(box && { checked: box[1] !== ' ' }), keys: byHint ? [byHint] : digit ? [digit] : [...steps, KEY.enter] };
}

// The question is the nearest block of text above the choices that holds a "?". Narrow panes wrap it over many lines.
function titleAbove(L, top) {
  const blocks = [[]];
  for (let i = top - 1; i >= Math.max(0, top - 22); i--) {
    const l = L[i].trim();
    if (RULE.test(L[i])) break;
    if (!l) { if (blocks.at(-1).length) blocks.push([]); } else blocks.at(-1).unshift(l);
  }
  const asks = blocks.map((b) => b.join(' ')).find((t) => t.includes('?') && !/^(\$ |Reason:|Environment:)/.test(t));
  if (asks) return asks.slice(0, asks.lastIndexOf('?') + 1).slice(-400);
  return blocks.find((b) => b.length)?.join(' ').slice(0, 300) || 'Pick one';
}

function findCommand(L, top) {
  const from = Math.max(0, top - 24);
  // Claude Code draws the command between two dashed lines.
  // A long command can push the first line off the screen. Then all text above the second line belongs to it.
  const dashed = L.map((l, i) => (i < top && /^\s*╌{8,}\s*$/.test(l) ? i : -1)).filter((i) => i >= 0);
  if (dashed.length && top - dashed.at(-1) < 8) return L.slice((dashed.at(-2) ?? -1) + 1, dashed.at(-1)).map((l) => l.replace(/^ /, '')).filter((l) => l.trim()).join('\n').slice(0, 6000) || null;
  // OpenCode prints the choices below the command, so look a few lines past its title too.
  const bar = /Permission required/.test(L[top] || ''), until = bar ? Math.min(L.length, top + 14) : top;
  for (let i = until - 1; i >= from; i--) {
    const m = L[i].match(/^\s*\$\s+(\S.*)$/);
    if (!m) continue;
    const more = [];
    // OpenCode may draw a side column next to the command, so take one line there. The log has the rest.
    for (let k = i + 1; !bar && k < until && L[k].trim() && indent(L[k]) >= 2 && !/^\s*(Run this|Not in|Allow|Reason|›|❯|→|\d+\.)/.test(L[k]); k++) more.push(L[k].trim());
    return [m[1].replace(/ in \.?$/, ''), ...more].join('\n').slice(0, 1200);
  }
  return null;
}

// Signs on the screen that the agent works at this moment.
export const looksBusy = (screen) => /esc (to )?interrupt|ctrl\+c to stop|⠋|⠙|⠹|⠸|⠼|⠴|⠦|⠧|⠇|⠏/.test(String(screen).split('\n').slice(-25).join('\n'));

// The agent may end its turn with "A, B or C?" in plain text. Offer those as buttons.
export function quickReplies(text) {
  const t = String(text || '');
  if (!/\?/.test(t.slice(-700))) return [];
  const rows = [...t.matchAll(/^\s*(?:[-*•]\s+)?(?:\*\*)?([A-F]|[1-6])[.)]\s+(?:\*\*)?(.+)$/gm)].map((m) => ({ key: m[1], label: m[2].replace(/\*\*|`/g, '').split(/(?<=[.:])\s/)[0].slice(0, 90) }));
  let start = rows.findLastIndex((r) => r.key === 'A' || r.key === '1');
  if (start < 0) return [];
  const run = [];
  for (const r of rows.slice(start)) { if (r.key.charCodeAt(0) !== rows[start].key.charCodeAt(0) + run.length) break; run.push(r); }
  return run.length >= 2 ? run.map((r) => ({ label: r.label, key: r.key, say: r.key })) : [];
}
