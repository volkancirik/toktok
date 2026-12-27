// Commands and skills while you type, as in the terminal: "/" opens the list, and a known command gets a color.
import { el, colored } from './ui.js';

// The best names first: those that start with your letters, then a word inside the name, then any place in it, then the text.
export function find(all, word) {
  const q = word.slice(1).toLowerCase(), rank = (c) => { const n = c.name.slice(1).toLowerCase(), i = n.indexOf(q); return i === 0 ? 0 : i > 0 ? (/[\W_]/.test(n[i - 1]) ? 1 : 2) : q.length > 2 && c.text.toLowerCase().includes(q) ? 3 : 9; };
  return all.map((c, i) => [rank(c), i, c]).filter(([r]) => r < 9).sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, 40).map(([, , c]) => c);
}

export function suggest(box, load) {
  const menu = el('div.suggest', { hidden: true, role: 'listbox' }), paint = el('div.paint', { 'aria-hidden': true }), field = el('div.field', {}, paint, box);
  let all = [], hits = [], at = 0, shut = '';
  const known = (w) => all.some((c) => c.name === w);
  const pick = (c) => { box.value = `${c.name} `; box.focus(); box.dispatchEvent(new Event('input')); };
  const mark = () => [...menu.children].forEach((b, i) => { b.classList.toggle('on', i === at); b.setAttribute('aria-selected', i === at); if (i === at) b.scrollIntoView({ block: 'nearest' }); });
  function draw() {
    const word = box.value.match(/^[/$][\w:.-]*$/)?.[0], c = colored(box.value, known);
    // The text field cannot color one word. So its text is clear, and the same text with color lies under it.
    field.classList.toggle('on', c.length > 1); paint.replaceChildren(...(c.length > 1 ? c : [])); paint.scrollTop = box.scrollTop;
    hits = word && word !== shut ? find(all, word) : []; if (!word) shut = ''; at = 0; menu.hidden = !hits.length;
    menu.replaceChildren(...hits.map((h) => el('button', { role: 'option', tabIndex: -1, onpointerdown: (e) => e.preventDefault(), onclick: () => pick(h) }, el('b', {}, h.name), el('span', {}, h.text)))); mark();
  }
  // Returns true if the list used the key.
  function key(e) {
    if (menu.hidden || e.isComposing) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; mark(); }
    else if (e.key === 'Escape') { shut = box.value; draw(); }
    else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && hits[at].name !== box.value)) pick(hits[at]);
    else return false;
    e.preventDefault(); return true;
  }
  box.addEventListener('input', draw); box.addEventListener('scroll', () => (paint.scrollTop = box.scrollTop));
  load().then((l) => { all = l; draw(); }, () => {});
  return { menu, field, key, draw };
}
