// Draw on a picture with your finger, to show the agent what you mean.
import { el, icon } from './ui.js';
import { packed } from './photo.js';

const COLORS = ['#ff3b30', '#ffc400', '#0a84ff', '#ffffff', '#000000'];
// Returns the new picture, or null if you change nothing.
export async function draw(url, over) {
  if (document.querySelector('.draw')) return null;
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'), x = c.getContext('2d'), lines = []; c.width = img.naturalWidth; c.height = img.naturalHeight; c.setAttribute('aria-label', 'Your picture. Draw on it');
  let color = COLORS[0], now = null; const wide = Math.max(4, Math.max(c.width, c.height) / 130);
  const stroke = (l) => { x.strokeStyle = x.fillStyle = l.color; x.lineWidth = wide; x.lineCap = x.lineJoin = 'round'; x.beginPath(); if (l.at.length === 1) { x.arc(...l.at[0], wide / 2, 0, 7); return x.fill(); } l.at.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.stroke(); };
  const paint = () => { x.drawImage(img, 0, 0); lines.forEach(stroke); back.disabled = !lines.length; };
  const at = (e) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height]; };
  c.addEventListener('pointerdown', (e) => { if (now) return; c.setPointerCapture(e.pointerId); now = { id: e.pointerId, color, at: [at(e)] }; lines.push(now); stroke(now); back.disabled = false; });
  c.addEventListener('pointermove', (e) => { if (now?.id !== e.pointerId) return; const all = e.getCoalescedEvents?.() ?? [], from = now.at.at(-1), more = (all.length ? all : [e]).map(at); now.at.push(...more); stroke({ color: now.color, at: [from, ...more] }); });
  for (const end of ['pointerup', 'pointercancel']) c.addEventListener(end, (e) => { if (now?.id === e.pointerId) now = null; });
  const pens = COLORS.map((k, i) => el(`button.pen${i ? '' : '.on'}`, { 'aria-label': ['Red', 'Yellow', 'Blue', 'White', 'Black'][i], style: { background: k }, onclick: (e) => { color = k; for (const p of pens) p.classList.toggle('on', p === e.currentTarget); } }));
  const back = el('button', { 'aria-label': 'Take back the last line', onclick: () => { lines.pop(); paint(); } }, icon('undo', 20));
  return new Promise((ok) => {
    const done = async (keep) => { const p = keep && lines.length ? await packed(c).catch(() => null) : null; root.remove(); removeEventListener('keydown', key, true); ok(p); };
    const key = (e) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); done(false); };
    const root = el('div.draw', { role: 'dialog', tabIndex: -1, 'aria-label': 'Draw on the picture' }, el('div.sheetbar', {}, el('button', { onclick: () => done(false) }, 'Cancel'), back, el('button.strong', { onclick: () => done(true) }, 'Done')), el('div.canvas', {}, c), el('div.pens', {}, pens));
    paint(); document.querySelector('.draw')?.remove(); over.append(root); root.focus(); addEventListener('keydown', key, true);
  });
}
