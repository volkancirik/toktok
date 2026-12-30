// Builds and plays the clip of one agent from its real steps.
import { el, svg, words, count, pane } from './ui.js';

const sizeOf = (n, a, b, c) => (n <= a ? '' : n <= b ? '.m' : n <= c ? '.s' : '.xs');
const chars = (t, gap) => [...t].map((c, i) => el('span.c', { style: { '--i': i, '--gap': gap } }, c));

// The steps worth a scene, from the current turn. The last message always closes the clip.
export function pick(a) {
  const turn = a.steps.slice(a.turn), last = turn.findLast((s) => s.kind === 'say');
  const score = (s, i) => (s === last ? 99 : s.kind === 'image' || s.pic ? 60 : s.open ? 90 : s.tests ? 50 : s.ok === false ? (turn.slice(i + 1).some((x) => x.kind === 'run' && x.ok) ? 6 : 45) : s.kind === 'edit' ? 30 + Math.min(10, s.size / 8) : s.kind === 'run' ? 20 : s.kind === 'say' ? 8 : 2) + i / 1000;
  const best = turn.map((s, i) => [s, score(s, i)]).filter(([s]) => ['edit', 'run', 'image', 'say'].includes(s.kind)).sort((x, y) => y[1] - x[1]).slice(0, a.group === 'working' ? 5 : 6).map(([s]) => s);
  const out = turn.filter((s) => best.includes(s));
  if (out.length < 2) { const looks = turn.filter((s) => s.kind === 'look'); if (looks.length) out.unshift({ kind: 'looks', list: looks.slice(-9).map((s) => s.what), n: looks.at(-1).n }); }
  if (!out.length) { const s = a.steps.findLast((x) => x.kind === 'say') || a.steps.at(-1); if (s && s.kind !== 'ask') out.push(s); }
  // A picture that a command made gets its own scene right after the command.
  const clip = out.flatMap((s) => (s.pic && s.kind !== 'image' ? [s, { kind: 'image', n: s.n, about: s.pic }] : [s]));
  if (a.group === 'working') return clip;
  // The result comes first: the newest picture and the last message. Then the clip shows how it got there.
  const lead = [clip.findLast((s) => s.kind === 'image'), clip.findLast((s) => s.kind === 'say')].filter(Boolean);
  return [...lead, ...clip.filter((s) => !lead.includes(s))];
}

// Returns the elements of a scene and how long it plays, in ms.
export function scene(s, a) {
  if (s.kind === 'edit') return editScene(s);
  if (s.kind === 'run') return s.tests ? testScene(s, a) : runScene(s);
  if (s.kind === 'image') return { nodes: s.about ? [el('div.lab', { style: { color: 'var(--fg)' } }, `Made ${s.about}`)] : [], image: `/api/image?key=${encodeURIComponent(a.key)}&n=${s.n}`, ms: 4200 };
  if (s.kind === 'looks' || s.kind === 'look') { const list = s.list || [s.what]; return { nodes: [el('div.big.m', {}, list.length > 1 ? 'Looks around' : 'Looks at one thing'), el('div.looks', { style: { marginTop: '14px' } }, list.map((w, i) => el('div.w', { style: { '--i': i, '--gap': '110ms' } }, w)))], ms: 1600 + list.length * 200 }; }
  if (s.kind === 'user') return textScene(s.text, 'You wrote');
  if (s.kind === 'ask') return textScene(s.questions.map((q) => q.q).join('\n'), 'Asked you');
  if (s.kind === 'screen') return { nodes: [el('div.lab', {}, 'Command'), command(s.cmd).node, s.text && pane(s.text)], ms: 6000, fade: s.text.length > 400 };
  return s.raw ? { nodes: [el('div.code', { style: { marginTop: 0 } }, s.text.split('\n').map((l) => el('div', {}, l)))], ms: 5000 } : textScene(s.text);
}

function textScene(text, label) {
  const t = words(text), n = t.length;
  let i = 0;
  const body = t.split(/\n+/).filter((p) => p.trim()).slice(0, 14).map((p) => el('p', {}, p.trim().split(/(\s+)/).map((w) => (/^\s*$/.test(w) ? ' ' : el('span.w', { style: { '--i': Math.min(i++, 70) } }, w)))));
  return { nodes: [label && el('div.lab', {}, label), el(`div.big${sizeOf(n, 60, 130, 300)}`, {}, body)], ms: Math.min(9000, 1800 + n * 26), fade: n > 420, mid: n <= 200 };
}

function editScene(s) {
  const name = s.file.split('/').pop(), dir = s.file.slice(0, -name.length), rows = [...s.del.slice(0, 6).map((l) => ['del', l]), ...s.add.map((l) => ['ins', l])];
  const counts = s.gone ? `${count(s.minus, 'line')} removed` : [s.plus && `${s.plus} added`, s.minus && `${s.minus} removed`].filter(Boolean).join(', ');
  return {
    nodes: [el('div.lab', {}, s.gone ? 'Deletes' : s.minus ? 'Edits' : 'Writes', dir && ` in ${dir}`), el(`div.big${name.length > 13 ? (name.length > 24 ? '.s' : '.m') : ''}`, {}, name), el('div.lab', {}, `Lines: ${counts || 'none'}`),
      el('div.code', {}, rows.map(([k, l], i) => (k === 'del' ? el('div.w', { style: { '--i': i } }, el('del', {}, l || ' ')) : el('div.w', { style: { '--i': i + 3 } }, l || ' '))))],
    ms: 2000 + Math.min(rows.length, 26) * 95, fade: rows.length > 12,
  };
}

function command(cmd) {
  const t = cmd.length > 420 ? cmd.slice(0, 420) + '…' : cmd, gap = `${Math.max(3, Math.min(26, 900 / t.length))}ms`;
  return { node: el(`div.cmd${t.length <= 34 ? '' : t.length <= 130 ? '.m' : '.s'}`, {}, chars(t, gap)), ms: t.length * parseFloat(gap) };
}

// Only for looking back. Before an approval, TokTok always shows the full command.
const brief = (cmd) => cmd.replace(/^(["'])\/[^"']*\/([^/"']+)\1/, '$2').replace(/^\/\S+\/(\S+)/, '$1').replace(/\/(Users|home)\/[^/\s]+/g, '~');

function runScene(s) {
  const c = command(brief(s.cmd)), out = s.pic ? [] : s.out.filter((l) => l.trim()).slice(-14);
  const res = s.open ? 'Runs now' : s.ok === false ? 'Failed' : null;
  const from = Math.round(c.ms / 45) + 4;
  return { nodes: [el('div.lab', {}, s.about || 'Runs'), c.node, out.length > 0 && el('div.code', {}, out.map((l, i) => el('div.w', { style: { '--i': from + i } }, l))), res && el('div.res', {}, res)], ms: 2000 + c.ms + out.length * 110, fade: out.length > 10 };
}

// One dot for each test. Full dot: passes. Ring: fails.
function testScene(s, a) {
  const { pass, fail } = s.tests, all = pass + fail, per = Math.ceil(all / 400), n = Math.ceil(all / per), ok = Math.round(pass / per);
  const cols = n <= 48 ? 12 : n <= 200 ? 20 : 25, step = 290 / cols, r = step * .31, rows = Math.ceil(n / cols), gap = Math.max(2, Math.min(28, 1500 / n));
  const dots = Array.from({ length: n }, (_, i) => ['circle', { class: 'c', cx: (i % cols + .5) * step, cy: (Math.floor(i / cols) + .5) * step, r: i < ok ? r : r - .8, fill: i < ok ? 'currentColor' : 'none', stroke: i < ok ? 'none' : 'currentColor', 'stroke-width': 1.6, style: `--i:${i};--gap:${gap}ms` }]);
  const past = a.steps.filter((x) => x.tests && x.n <= s.n).map((x) => x.tests);
  return {
    nodes: [el('div.big', {}, String(pass), el('small', {}, all === pass ? ` ${pass === 1 ? 'test passes' : 'tests pass'}` : ` of ${all} tests pass`)), svg(290, rows * step, dots, 'dots'), per > 1 && el('div.lab', { style: { marginTop: '8px' } }, `One dot is ${per} tests`), past.length > 2 && history(past)],
    ms: 3000 + n * gap,
  };
}

function history(past) {
  const W = 262, H = 54, top = Math.max(...past.map((t) => t.pass + t.fail)), x = (i) => 4 + (i / (past.length - 1)) * (W - 8), y = (v) => H - 4 - (v / top) * (H - 10), last = past.at(-1).pass;
  return el('div', { style: { marginTop: '22px' } }, el('div.lab', {}, `Tests that pass, in each of ${past.length} runs`), svg(296, H, [
    ['path', { d: 'M' + past.map((t, i) => `${x(i).toFixed(1)},${y(t.pass).toFixed(1)}`).join('L'), fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6 }],
    ['circle', { cx: x(past.length - 1), cy: y(last), r: 3.2, fill: 'currentColor' }], ['text', { x: W + 6, y: y(last) + 4, fill: 'currentColor', style: 'font-size:12px' }, String(last)]]));
}

// Before you allow a command: the command itself, and what you would lose.
export function approvalScene(menu, a) {
  if (menu.kind === 'trust') return { nodes: [el('div.lab', {}, 'May it work in this folder?'), el(`div.big${sizeOf(a.folder.length, 13, 24, 60)}`, {}, a.folder), el('div.lab', { style: { marginTop: '8px', overflowWrap: 'anywhere' } }, a.cwd.replace(/^\/(Users|home)\/[^/]+/, '~'))], mid: true, ms: Infinity, whole: true };
  if (menu.edit) return { ...editScene(menu.edit), ms: Infinity, whole: true };
  if (!menu.command) return menu.context ? { nodes: [el('div.lab', {}, 'Wants your approval'), el('div.code', { style: { marginTop: 0, whiteSpace: 'pre-wrap' } }, menu.context.map((l) => el('div', {}, l)))], scroll: true, ms: Infinity, whole: true } : null;
  // Leave out the folder that all lost files share.
  const dir = menu.loss?.files[0].file.replace(/[^/]*$/, '') || '', base = menu.loss?.files.every((f) => f.file.startsWith(dir)) ? dir.length : 0;
  const c = menu.command.length > 420 ? { node: el('div.cmd.s', {}, menu.command) } : command(menu.command), L = menu.loss, most = L ? Math.max(1, ...L.files.map((f) => f.lines ?? 0)) : 0;
  return { nodes: [el('div.lab', {}, menu.part ? 'Wants to run. The start is above the screen: open the full terminal to read it' : 'Wants to run'), c.node, L && el('div.lab', { style: { marginTop: '20px' } }, `This deletes ${L.more ? 'more than ' : ''}${count(L.count, 'file')}, ${L.more ? 'more than ' : ''}${count(L.lines, 'line')}`), L && el('div.bars', {}, L.files.map((f, i) => el('div', {}, el('span', { title: f.file }, `\u200e${f.file.slice(base)}`), el('i.g', { style: { '--i': i, width: `${((f.lines ?? 0) / most) * 84}px` } }), el('b', {}, f.lines === null ? `${Math.ceil(f.bytes / 1024)} KB` : f.lines.toLocaleString('en-US')))))], scroll: true, ms: Infinity, whole: true };
}
