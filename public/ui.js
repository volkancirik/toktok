// Small helpers: elements, icons, text.
export const $ = (id) => document.getElementById(id);
export function el(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.'), e = document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [n, x] of Object.entries(v)) n.startsWith('--') ? e.style.setProperty(n, x) : (e.style[n] = x);
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const P = {
  branch: ['M7 4v16M7 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 10c0 4-10 2-10 6'],
  diff: ['M12 4v10M7 9h10M7 19.500h10'], globe: ['M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM3.500 12h17M12 3.500c2.500 2.500 3.500 5.300 3.500 8.500s-1 6-3.500 8.500c-2.500-2.500-3.500-5.300-3.500-8.500s1-6 3.500-8.500z'], clock: ['M12 20.500a8.500 8.500 0 1 0 0-17 8.500 8.500 0 0 0 0 17zM12 7.500V12l3 2'], undo: ['M9 7L4.500 11.500 9 16M5 11.500h9a5 5 0 0 1 0 8h-3'], sound: ['M4 10v4h3.500l4.500 4V6L7.500 10zM15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11'], pencil: ['M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z'],
  folder: ['M3.500 6h6l2 2.500h9v10.500h-17z'], file: ['M6 3.500h8l4 4v13H6zM14 3.500v4h4'], lock: ['M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3'],
  heart: ['M12 20.5S3.500 15.600 3.500 9.400A4.700 4.700 0 0 1 12 6.700a4.700 4.700 0 0 1 8.500 2.700c0 6.200-8.500 11.100-8.500 11.100z', 1],
  chat: ['M12 3.500c-5 0-9 3.300-9 7.500 0 2.500 1.500 4.700 3.700 6l-.5 3.600 4-2.200c.6.1 1.200.1 1.800.1 5 0 9-3.300 9-7.500s-4-7.500-9-7.500z', 1],
  save: ['M6 3.500h12v17l-6-4.400-6 4.400z', 1], share: ['M13.500 5l7.500 6.800-7.500 6.800v-4C8 14.600 5 16 3 19c.4-6 4-9.600 10.500-10z', 1],
  home: ['M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z', 1], grid: ['M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'], box: ['M4 5h16v12h-5l-3 3-3-3H4z'], me: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20.500c0-4 3.600-6.500 8-6.500s8 2.500 8 6.500'],
  find: ['M11 17.500a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM16 16l4.500 4.500'], x: ['M6 6l12 12M18 6L6 18'], up: ['M12 19V5M6 11l6-6 6 6'], wide: ['M3 9V4h5M21 15v5h-5M3 4l7 7M21 20l-7-7'], term: ['M4 5h16v14H4zM7.500 9.500l3 2.500-3 2.500M12.500 15h4'], copy: ['M8 8h11v12H8zM5 16V4h11'], pin: ['M12 21v-6M7 15h10l-2-4V4H9v7z'], check: ['M5 12.500l4.500 4.500L19 7.500'], pause: ['M8 5h3v14H8zM13 5h3v14h-3z', 1], play: ['M8 5l11 7-11 7z', 1],
};
export function icon(name, size = 24) {
  const [d, solid] = P[name], s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: solid ? 'currentColor' : 'none', stroke: solid ? 'none' : 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true })) s.setAttribute(k, v);
  p.setAttribute('d', d); s.append(p); return s;
}
export function svg(w, h, kids, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', w); s.setAttribute('height', h); s.setAttribute('viewBox', `0 0 ${w} ${h}`); if (cls) s.setAttribute('class', cls);
  for (const [tag, a, text] of kids) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(a)) k === 'style' ? (e.style.cssText = v) : e.setAttribute(k, v); if (text !== undefined) e.textContent = text; s.append(e); }
  return s;
}
export const avatar = (logo, label) => el('div.av', {}, logo ? el('img', { src: `/logos/${logo}.svg`, alt: label || '' }) : (label || '?')[0].toUpperCase());

// Plain words for the clip: no markdown signs. Each rule looks at one line, so a long strange text costs no more than a normal one.
export const words = (t) => t.slice(0, 50000).replace(/```[\s\S]*?```/g, '').replace(/^#{1,6}[ \t]+/gm, '').replace(/^[ \t]*[-*][ \t]+/gm, '• ').replace(/\*\*|__|`/g, '').replace(LINK, '$1').replace(/^[ \t]*\|.*\|[ \t]*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
const LINK = /\[([^[\]\n]{1,500})\]\([^()\n]{1,2000}\)/g;

// A little markdown for the chat. Text only ever goes in as text, never as HTML.
// file: makes a button from a name such as `src/app.js:12`.
// A name without a folder needs an ending of a file, because "console.log" is not one.
const ENDS = /(^|\/)\.[\w.-]+$|\/|\.([cm]?[jt]sx?|json[cl5]?|mdx?|py|rb|go|rs|java|kts?|swift|c|cc|cpp|h|hpp|cs|php|html?|s?css|sass|less|vue|svelte|astro|sh|bash|zsh|fish|ya?ml|toml|ini|cfg|conf|txt|csv|tsv|sql|xml|svg|png|jpe?g|gif|webp|pdf|lock|gradle|plist|proto|graphql|lua|exs?|dart|scala|tf|ipynb)$/i;
const FILE = /^`((?:[\w.@+()[\]-]+\/)*[\w.@+()[\]-]*\.[A-Za-z]\w{0,9}|(?:[\w.@+()[\]-]+\/)+[\w.@+-]+)(?::(\d+)(?:[-:]\d+)?)?`$/;
export function markdown(t, file) {
  const out = [];
  t = t.replace(LINK, '$1');
  t.split(/```\w*\n?/).forEach((part, i) => {
    if (i % 2) { out.push(el('pre', {}, part.replace(/\n$/, ''))); return; }
    for (const para of part.split(/\n\s*\n/)) {
      if (!para.trim()) continue;
      const p = el('p');
      para.replace(/^#{1,6}\s+/gm, '').trim().split('\n').forEach((l, j) => {
        if (j) p.append(el('br'));
        for (const bit of l.replace(/^\s*[-*]\s+/, '• ').split(/(\*\*[^*]+\*\*|`[^`]+`)/)) p.append(/^\*\*.+\*\*$/.test(bit) ? el('b', {}, bit.slice(2, -2)) : file && FILE.test(bit) && ENDS.test(bit.match(FILE)[1]) ? file(...bit.match(FILE).slice(1)) : /^`.+`$/.test(bit) ? el('code', {}, bit.slice(1, -1)) : bit);
      });
      out.push(p);
    }
  });
  return out;
}
// The window or the lines that a command shows in the terminal. A bar made of blocks becomes a real bar, so that it fits a phone.
const BLOCKS = /[█-▟┃]/g, MAP = /^\s*(?:[^\w\s] ){8,}\s*/;
export function pane(text) {
  // A map of small signs, as in /context, says nothing without its colors. The list next to it says the same in words.
  if (new RegExp(MAP.source, 'm').test(text)) text = text.split('\n').map((l) => l.replace(MAP, '').replace(/^\s{12,}/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return el('div.pane', {}, text.split('\n').map((l) => {
    const share = l.match(/(\d+(?:\.\d+)?)\s?%/)?.[1], bar = share && (/[█-▟]{2,}/.test(l) || /^\s*\d+(\.\d+)?% (used|left|remaining)\b/.test(l));
    if (!bar) return el('div', {}, (l.length > 42 ? l.replace(/[—─]{8,}/g, '').trimEnd().replace(/(\S)\s{5,}(?=\S)/g, '$1    ') : l) || ' ');
    const words = l.replace(/\[[█-▟\s]*\]/g, '').replace(BLOCKS, '').trim().replace(/\s{2,}/g, '  '), edge = l.match(/^\s*/)[0];
    return el('div.meter', {}, (edge.length < 12 ? edge : '') + words, el('i', {}, el('b', { style: { width: `${Math.min(100, share)}%` } })));
  }));
}
// The first word in color if it is a command.
export const colored = (text, known) => { const w = text.match(/^[/$][A-Za-z][\w:.-]*(?=\s|$)/)?.[0]; return w && known(w) ? [el('b.cmdword', {}, w), text.slice(w.length)] : [text]; };
export const count = (n, w) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
export const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
// A moment ahead, in the time of this phone or computer: "at 15:00", "tomorrow at 15:00", "on Sat, Jan 2 at 14:00".
export function dayTime(t) {
  const d = new Date(t), days = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000), at = `at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  return days === 0 ? at : days === 1 ? `tomorrow ${at}` : `on ${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} ${at}`;
}
export const wait = (t) => { const m = Math.max(1, Math.round((t - Date.now()) / 60000)); return m < 60 ? `${m}\u00a0min` : m < 2880 ? `${Math.floor(m / 60)}\u00a0h${m < 600 && m % 60 ? `\u00a0${m % 60}\u00a0min` : ''}` : `${Math.round(m / 1440)}\u00a0days`; };
export const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`; };
