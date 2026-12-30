// Reads the text of a terminal screen and finds an open menu.
// A menu is the one place where stray keys do harm, so this file decides when TokTok may type.
import { createHash } from 'node:crypto';

export const KEY = { enter: '\r', esc: '\x1b', tab: '\t', shiftTab: '\x1b[Z', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', ctrlC: '\x03', ctrlU: '\x15', backspace: '\x7f' };

const RULE = /^\s*[─╌━═▔▁-]{8,}\s*$/;
const NUMBERED = /^(\s*)(?:([❯›>→●])\s*)?(\d{1,2})\.\s+(\S.*)$/;
const MARKED = /^(\s*)([❯›→▶>])\s+(\S.*)$/;
// ">" also starts a plain prompt or a quote, so it counts as a marker only above this line of keys.
const PICK = /^\s*(?:>\s+)?↑\/↓ Navigate\b/;
const HINT = /(enter|return|esc|↑|↓|tab|arrow keys)\b.*\b(confirm|select|continue|submit|cancel|quit|dismiss|choose|toggle)/i;
// Antigravity and Grok always show "cancel" in their last line, also when no menu is open. The list of commands under an input line ("tab Complete") and a banner of Codex ("type to continue") are not menus.
const isHint = (l) => (HINT.test(l) || PICK.test(l)) && !/^esc to cancel(\s{2,}|$)|Shift\+Tab:mode|type to continue|tab Complete/.test(l);
// Lines that change while a menu waits. They are not a part of the menu.
const CLOCK = /\b\d+(\.\d+)?\s?s\b|[⠁-⣿✻✽✶✳✢]|esc to interrupt/;
const indent = (l) => l.match(/^\s*/)[0].length;
const FREE = /^type something( else)?\.?$/i;
const strip = (l) => l.replace(/[\s\u00a0│┃]+$/, '').replace(/^\s*[┃│]\s?/, '');

export function parseMenu(screen) {
  const L = String(screen || '').split('\n').map(strip);
  while (L.length && !L.at(-1)) L.pop();
  const m = permissionBar(L) || radio(L) || numbered(L) || marked(L) || letters(L);
  if (!m) return null;
  const top = m.top;
  // An edit has the same dashed box as a command.
  m.command ??= m.approval || /make (this|the following) edit|want to (create|write|overwrite)\b/i.test(m.title) ? null : findCommand(L, m.top);
  m.kind = m.approval || m.command || /do you want to proceed|permission required|run this command|would you like to run|want to (allow|make this edit|create)|would you like to (make|grant|proceed|apply)/i.test(m.title) ? 'approval'
    : /trust (this|the)|do you trust|folder access/i.test([m.title, ...m.options.map((o) => o.label)].join(' ')) ? 'trust' : 'question';
  // No command found: keep the text above the menu, so that nobody approves something unseen.
  // A solid line marks where the agent's own box starts. Without one, only the nearest lines can belong to the menu.
  const line = L.findLastIndex((l, i) => i < m.top && i >= m.top - 60 && /^\s*[─━▔▁]{8,}\s*$/.test(l));
  const body = m.body ?? (line >= 0 ? L.slice(line + 1, m.top) : L.slice(Math.max(0, m.top - 22), m.top)).filter((l) => l.trim() && !RULE.test(l)).slice(line >= 0 ? -60 : -14);
  if (m.kind === 'approval' && !m.command) m.context = body;
  m.boxed = line >= 0;
  // Claude Code draws two dashed lines around a command. With one line, the start of the command is above the screen.
  if (m.command && L.slice(0, top).filter((l) => /^\s*╌{8,}\s*$/.test(l)).length === 1) m.part = true;
  delete m.top; delete m.approval; delete m.body;
  // "Yes to everything" stays out on purpose, so that no tap can allow it. Pick it in the terminal.
  if (m.kind === 'approval') m.options = m.options.filter((o) => !/^run everything|again for anything/i.test(o.label));
  // In a narrow pane the end of a label is on the next line.
  if (m.kind !== 'question') for (const o of m.options) if (o.note) { o.label += ` ${o.note}`; delete o.note; }
  m.sig = createHash('sha1').update(JSON.stringify([m.title, m.command, m.options.map((o) => o.label), m.kind === 'question' ? '' : body.filter((l) => !CLOCK.test(l))])).digest('hex').slice(0, 12);
  return m;
}

// OpenCode: "△ Permission required", then the choices side by side on one line. "Allow always" then asks to confirm.
function permissionBar(L) {
  const top = L.findLastIndex((l) => /△\s*(Permission required|Always allow)/.test(l)), sure = top >= 0 && /Always allow/.test(L[top]);
  if (top < 0) return null;
  const row = L.findIndex((l, i) => i > top && (sure ? /^\s*Confirm\s{2,}Cancel/ : /^\s*Allow once\s{2,}/).test(l));
  if (row < 0) return null;
  // The text does not show which choice is selected, and the selection can go round. Esc always rejects.
  const labels = L[row].trim().split(/\s{2,}/).filter((x) => /^(Allow|Reject|Deny|Confirm|Cancel)/.test(x));
  return { title: sure ? 'Always allow this?' : 'Permission required', top, approval: sure, body: L.slice(top + 1, row).filter((l) => l.trim()),
    options: labels.map((label, i) => ({ label, keys: /^(Reject|Deny|Cancel)/.test(label) ? [KEY.esc] : [...Array(i).fill(KEY.right), KEY.enter] })) };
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
  if (!tail.some(isHint)) return null;                          // a plain list in a message has no key hint
  if (tail.some((l) => /^\s*[❯›>](\s|$)/.test(l))) return null;  // an input line below: the list is a part of a message
  if (tail.filter((l) => l.trim()).length > 9) return null;     // text follows: the menu is old
  const cursor = Math.max(0, found.findIndex((f) => f.mark)), hinted = found.filter((f) => KEYHINT.test(f.label)).length > 1;
  const options = found.map((f, k) => {
    const end = found[k + 1]?.i ?? f.i + 3;
    const note = L.slice(f.i + 1, end).filter((l) => l.trim() && indent(l) > 3 && !isHint(l) && !RULE.test(l)).map((l) => l.trim()).join(' ');
    return option(f.label, k - cursor, note, L.some((l) => /❯|⏺/.test(l)) && f.n < 10 ? String(f.n) : null, hinted);
  });
  // Claude Code: "Type something else" is a text field in the menu. The arrows take the cursor there, and then your words go in. Its number picks nothing.
  for (const [k, o] of options.entries()) if (FREE.test(o.label) && o.checked === undefined) Object.assign(o, { free: true, keys: Array(Math.abs(k - cursor)).fill(k < cursor ? KEY.up : KEY.down) });
  // Antigravity: space ticks a choice, and enter sends all of them.
  if (tail.some((l) => /\bspace Toggle\b/i.test(l))) {
    for (const o of options) if (o.checked !== undefined) o.keys = [...o.keys.filter((k) => k !== KEY.enter), ' '];
    options.push({ label: 'Submit', keys: [KEY.enter] });
  }
  return { title: titleAbove(L, found[0].i), top: found[0].i, options, cursor };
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
    if (!keyed && !L.slice(rows.at(-1) + 1, rows.at(-1) + 6).some((l) => isHint(l) && (m[2] !== '>' || PICK.test(l)))) continue;
    if (keyed && m[2] === '>') continue;
    return { title: titleAbove(L, rows[0]), top: rows[0], options: texts.map((t, k) => option(t, rows[k] === i ? 0 : k - rows.indexOf(i), '', null)) };
  }
  return null;
}

// Grok Build: "3 (●) Yes, proceed". The key in front picks the line at once.
function radio(L) {
  const at = (l) => l.match(/^\s*(\w)?\s*(\([○●◯◉]\)|\[[ x✓]\])\s+(\S.*)$/), rows = [];
  for (let i = L.length - 1; i >= Math.max(0, L.length - 40); i--) { if (at(L[i])) rows.unshift(i); else if (rows.length && (RULE.test(L[i]) || rows[0] - i > 3)) break; }
  if (rows.length < 2 || L.slice(rows.at(-1) + 1).filter((l) => l.trim()).length > 5) return null;
  const many = at(L[rows[0]])[2][0] === '[';
  if (many && !L.slice(rows.at(-1) + 1).some((l) => /Enter:submit/i.test(l))) return null;
  const top = rows[0], above = L.slice(Math.max(0, top - 24), top), from = above.findLastIndex((l) => /^\s*›\s+\S/.test(l));
  // A line without a key cannot be picked safely, so it stays out.
  const options = rows.map((r) => { const [, key, box, text] = at(L[r]), [label, ...note] = text.split(/\s{2,}/); return { label, ...(note.length && { note: note.join(' ') }), ...(many && { checked: box[1] !== ' ' }), keys: [key] }; }).filter((o) => o.keys[0]);
  if (options.length < 2) return null;
  if (many) options.push({ label: 'Submit', keys: [KEY.enter] });
  const command = above.slice(from + 1).filter((l) => /^\s*[│┃]\s/.test(l)).map((l) => l.replace(/^\s*[│┃]\s/, '')).join('\n') || null;
  return from >= 0 ? { title: above[from].replace(/^\s*›\s+/, ''), top, options, approval: true, command } : { title: titleAbove(L, top), top, options };
}

// Grok Build: "Yes, proceed        y" below a question about the folder.
function letters(L) {
  const at = (l) => l.match(/^\s*(\S.*?)\s{4,}([a-z])$/), last = L.findLastIndex((l) => at(l));
  if (last < 1 || !at(L[last - 1]) || !/do you trust/i.test(L.slice(Math.max(0, last - 12), last - 1).join(' '))) return null;
  return { title: titleAbove(L, last - 1), top: last - 1, options: [last - 1, last].map((r) => { const [, label, key] = at(L[r]); return { label, keys: [key] }; }) };
}

// Every option knows the exact keys that pick it.
// "(y)" at the end of a label names its key. A number there is a part of the text: "All of them (9)".
const KEYHINT = /\s*\((?:esc or )?([a-z]|tab|shift\+tab|esc)\)\s*$/i;
function option(raw, distance, note, digit, hinted = true) {
  const lead = raw.match(/^\[([a-wyz])\]\s+(\S.*)$/);   // Cursor: "[a] Trust this workspace". "[x]" is a ticked box.
  if (lead) return { label: lead[2], keys: [lead[1]] };
  const found = raw.match(KEYHINT)?.[1]?.toLowerCase(), hint = digit || !hinted ? undefined : found;
  const label = hint || found?.length > 1 ? raw.replace(KEYHINT, '').trim() : raw.trim();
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
  if (asks) return asks.slice(0, asks.lastIndexOf('?') + 1).replace(/^Question \d+\/\d+:\s*/, '').slice(-400);
  return blocks.find((b) => b.length)?.join(' ').slice(0, 300) || 'Pick one';
}

function findCommand(L, top) {
  const from = Math.max(0, top - 24);
  // Claude Code draws the command between two dashed lines.
  // A long command can push the first line off the screen. Then all text above the second line belongs to it.
  const dashed = L.map((l, i) => (i < top && /^\s*╌{8,}\s*$/.test(l) ? i : -1)).filter((i) => i >= 0);
  if (dashed.length && top - dashed.at(-1) < 8) return L.slice((dashed.at(-2) ?? -1) + 1, dashed.at(-1)).map((l) => l.replace(/^ /, '')).filter((l) => l.trim()).join('\n').slice(0, 6000) || null;
  // Antigravity: "Requesting permission for:", then the command, then the question.
  const ask = L.findLastIndex((l, i) => i < top && i >= from && /^Requesting permission for:/.test(l));
  if (ask >= 0) { const c = L.slice(ask + 1, top).filter((l) => /^\s{2,}\S/.test(l)).map((l) => l.replace(/^ {1,3}/, '')).join('\n'); if (c) return c.slice(0, 6000); }
  // OpenCode prints the choices below the command, so look a few lines past its title too.
  const bar = /Permission required/.test(L[top] || ''), until = bar ? Math.min(L.length, top + 14) : top;
  for (let i = until - 1; i >= from; i--) {
    const m = L[i].match(/^\s*\$\s+(\S.*)$/);
    if (!m) continue;
    const more = [];
    // OpenCode may draw a side column next to the command, so take one line there. The log has the rest.
    for (let k = i + 1; !bar && k < until && (!L[k].trim() || indent(L[k]) >= 2) && !/^\s*(Run this|Not in|Allow|Reason|›|❯|→|\d+\.)/.test(L[k]); k++) more.push(L[k].trim());
    return [m[1].replace(/ in \.?$/, ''), ...more].join('\n').trimEnd().slice(0, 6000);
  }
  return null;
}

// Signs on the screen that the agent works at this moment.
export const looksBusy = (screen) => /esc (to )?interrupt|ctrl\+c to stop|⠋|⠙|⠹|⠸|⠼|⠴|⠦|⠧|⠇|⠏/.test(String(screen).trimEnd().split('\n').slice(-25).join('\n'));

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
