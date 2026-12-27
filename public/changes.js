// The list of changed files, and the lines of each file when you open it.
import { count, el } from './ui.js';

const HOW = { new: 'New', gone: 'Deleted', moved: 'Moved', conflict: 'Conflict' };
// The pull request in a few words, for the card.
export const pullWords = (p) => (p.state === 'merged' || p.state === 'closed' ? p.state : p.fail ? `${count(p.fail, 'check')} failed` : p.conflict ? 'has a conflict' : p.run ? `${count(p.run, 'check')} ${p.run === 1 ? 'runs' : 'run'}` : p.review === 'changes' ? 'changes asked' : [p.state === 'draft' && 'draft', p.review === 'approved' && 'approved', p.pass && `✓ ${count(p.pass, 'check')}`].filter(Boolean).join(', ') || 'open');
const sum = (f) => [f.plus > 0 && el('ins', {}, `+${f.plus}`), f.minus > 0 && el('del', {}, `−${f.minus}`)];

export function about(r, agents) {
  const since = r.commits > 0 && (r.pushed ? `${count(r.commits, 'commit')} that ${r.commits === 1 ? 'is' : 'are'} not pushed` : `${count(r.commits, 'commit')} since ${r.main}`);
  return [`${r.branch ? `Branch ${r.branch}: ` : ''}${since ? `${since}, and all changes without a commit.` : 'all changes without a commit.'}`, agents > 1 && ` ${agents} agents work here, so the list can show changes of each.`].filter(Boolean).join('');
}
export const total = (files) => sum({ plus: files.reduce((n, f) => n + (f.plus || 0), 0), minus: files.reduce((n, f) => n + (f.minus || 0), 0) });

// load: gets the lines of a file. pick: you tapped a line.
export function fileRow(f, load, pick) {
  const name = f.file.replace(/\/$/, '').split('/').pop(), dir = f.file.slice(0, f.file.lastIndexOf(name)).replace(/\/$/, ''), body = el('div.lines', { hidden: true });
  const say = (t) => body.replaceChildren(el('p.dim', {}, t));
  const head = el('button.file', { 'aria-expanded': 'false', onclick: async () => {
    body.hidden = !body.hidden; head.setAttribute('aria-expanded', String(!body.hidden)); if (body.hidden || body.full) return;
    if (f.folder) return say('This is a folder with its own git. TokTok does not look into it.');
    if (f.binary) return say('This is not a text file.'); if (f.big) return say('This file is too big to show.');
    if (!body.firstChild) say('Loading…');
    try {
      const r = await load(f.file); body.full = true; if (r.binary) return say('This is not a text file.'); if (!r.parts.length) return say(f.how === 'moved' ? 'Only its name changed.' : 'No line changed.');
      body.replaceChildren(...[...r.parts.map((p) => { let a = p.old, b = p.now; return el('div.part', {}, el('p.dim', {}, p.about || `Line ${p.now}`), p.lines.map((l) => { const k = l[0], n = k === '-' ? a : b; if (k !== '+') a++; if (k !== '-') b++; return el(`button.line${k === '+' ? '.plus' : k === '-' ? '.minus' : ''}`, { onclick: () => pick(f.file, n, l.slice(1), k === '-') }, el('i', {}, String(n)), el('b', {}, k), el('span', {}, l.slice(1) || ' ')); })); }), r.more > 0 && el('p.dim', {}, `${count(r.more, 'more line')} in this file.`)].filter(Boolean));
    } catch (e) { say(e.message); }
  } }, el('span.n', {}, el('b', {}, name), (f.was || dir) && el('span', {}, f.was ? `was ${f.was}` : dir)), HOW[f.how] && el('u', {}, HOW[f.how]), sum(f));
  return el('div.change', {}, head, body);
}
