// The list of files in a folder, and the lines of one file.
import { ago, count, el, icon } from './ui.js';

const size = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
export function fileRows(r, { up, open }) {
  const row = (ico, name, small, fn) => el('button.file', { onclick: fn }, icon(ico, 20), el('span.n', {}, el('b', {}, name)), small && el('u', {}, small));
  return [r.dir && row('up', '..', '', up), ...r.list.map((f) => row(f.folder ? 'folder' : f.secret ? 'lock' : 'file', f.name, f.folder ? '' : `${size(f.size)}, ${ago(f.t)}`, () => open(f))), !r.list.length && el('p.dim', {}, 'This folder is empty.'), r.more > 0 && el('p.dim', {}, `${count(r.more, 'more file')} in this folder.`)].filter(Boolean);
}
// on: the line that you look for. pick: you tapped a line.
export const fileLines = (r, on, pick) => el('div.lines', {}, r.lines.map((l, i) => el(`button.line${i + 1 === on ? '.on' : ''}`, { onclick: () => pick(i + 1, l) }, el('i', {}, String(i + 1)), el('span', {}, l || ' '))), r.more > 0 && el('p.dim', {}, `${count(r.more, 'more line')} in this file.`));
