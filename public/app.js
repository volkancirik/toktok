import { $, el, icon, svg, avatar, markdown, count, short, ago, pane, colored, dayTime, wait } from './ui.js';
import { suggest } from './suggest.js';
import { shrink } from './photo.js';
import { about, fileRow, pullWords, total } from './changes.js';
import { pick, scene, approvalScene } from './clip.js';
import { Link } from './link.js';
import { detail, headline, needs } from './words.js';

const S = { agents: [], byKey: new Map(), tab: 'foryou', trail: [], at: 0, visited: new Map(), config: null, kinds: [], known: null, ends: 0, page: null, drafts: new Map() };
const feed = $('feed'), cards = new Map();
const isEnd = (k) => k.startsWith('end-');
const mark = (a) => `${a.group === 'idle' ? 'done' : a.group}|${a.since}|${a.menu?.sig || ''}`;

// The address brings the key once, after the "#", which a browser never sends. Then this browser keeps it for this page only.
const HOME = ['127.0.0.1', 'localhost'].includes(location.hostname), FAR = /^100\./.test(location.hostname) || location.protocol === 'https:', hash = new URLSearchParams(location.hash.slice(1)), given = hash.get('k')?.match(/^\w+\.[0-9a-f]+$/)?.[0], who = given || localStorage.getItem('toktok-key') || '';
const PHONE = !HOME && matchMedia('(pointer: coarse)').matches, ICON = Boolean(navigator.standalone) || matchMedia('(display-mode: standalone)').matches, APPLE = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
if (given) localStorage.setItem('toktok-key', given);
S.want = hash.get('a');                                      // a tap on a notification opens the page with the name of an agent
// On a phone the key stays in the address, because a home screen icon keeps only the address.
if (HOME || who) history.replaceState(null, '', HOME ? '/' : `/#k=${who}`);
addEventListener('hashchange', () => location.reload());
S.link = new Link(who);
const api = (path, body, ms) => S.link.json(path, body, ms);
const pictures = new Map();
function picture(path) {
  if (!pictures.has(path)) pictures.set(path, S.link.call(path.replace('/api/', '')).then(async (r) => { if (!r.ok) throw new Error(); return URL.createObjectURL(await r.blob()); }));
  if (pictures.size > 16) { const [old, p] = pictures.entries().next().value; pictures.delete(old); p.then((u) => URL.revokeObjectURL(u), () => {}); }
  return pictures.get(path);
}
const attempt = (p) => p.catch((e) => { toast(e.message || 'TokTok does not answer.'); return null; });

let toastTimer;
function toast(text, stay) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); if (!stay) toastTimer = setTimeout(() => (t.hidden = true), Math.max(2600, text.length * 55)); }
// A page that comes over plain http has no clipboard of its own.
async function copy(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const t = el('textarea', { readOnly: true, style: { position: 'fixed', top: 0, opacity: 0, fontSize: '16px' } }); t.value = text; document.body.append(t); t.focus(); t.setSelectionRange(0, text.length);
  const ok = document.execCommand('copy'); t.remove(); if (!ok) throw new Error();
}

/* ---------- the feed ---------- */
// trail: cards you have seen, in the order you saw them. S.at: your place in it.
// All after the trail is free to change order. The card you watch never moves.
const visible = () => S.agents.filter((a) => !a.snoozed && (S.tab === 'foryou' || a.pinned));
const currentKey = () => S.trail[S.at];

function plan() {
  const now = currentKey(), alive = new Set(visible().map((a) => a.key));
  S.trail = S.trail.filter((k, i) => {
    if (i === S.at) return isEnd(k) || S.byKey.has(k);
    if (isEnd(k)) return i < S.at;
    // A card that changed since you saw it comes back as new.
    return alive.has(k) && (i < S.at || S.visited.get(k) === mark(S.byKey.get(k)));
  });
  S.at = Math.max(0, now ? S.trail.indexOf(now) : 0);
  const next = visible().filter((a) => !S.trail.includes(a.key) || (S.trail.indexOf(a.key) < S.at && S.visited.get(a.key) !== mark(a)));
  if (!S.trail.length && next.length) { S.trail = [next.shift().key]; S.at = 0; }
  const again = new Set(next.map((a) => a.key));
  S.trail = S.trail.filter((k, i) => i === S.at || !again.has(k)); S.at = Math.max(0, S.trail.indexOf(currentKey() ?? now)); if (now && S.trail.includes(now)) S.at = S.trail.indexOf(now);
  const list = [...S.trail, ...next.map((a) => a.key)];
  if (!isEnd(list.at(-1) || '')) {
    if (S.config?.caughtUp !== false || !list.length) list.push(`end-${S.ends}`);
    else if (!next.length && S.at === S.trail.length - 1) { const k = currentKey(); S.trail = [k]; S.at = 0; S.visited.clear(); return [k, ...visible().filter((a) => a.key !== k).map((a) => a.key)]; }
  }
  return list;
}

let settling = 0;
function render() {
  const list = plan(), h = feed.clientHeight, before = feed.scrollTop, oldIndex = [...feed.children].findIndex((c) => c.dataset.key === currentKey());
  for (const [k, c] of cards) if (!list.includes(k)) { c.stop(); c.root.remove(); cards.delete(k); }
  list.forEach((k, i) => {
    let c = cards.get(k);
    if (!c) { c = isEnd(k) ? endCard(k) : new Card(k); cards.set(k, c); }
    c.update(S.byKey.get(k));
    if (feed.children[i] !== c.root) feed.insertBefore(c.root, feed.children[i] || null);
  });
  const newIndex = list.indexOf(currentKey());
  if (newIndex >= 0 && oldIndex >= 0 && newIndex !== oldIndex) { feed.style.scrollSnapType = 'none'; feed.scrollTop = before + (newIndex - oldIndex) * h; requestAnimationFrame(() => (feed.style.scrollSnapType = '')); }
  activate();
}

function activate() {
  const k = currentKey();
  for (const [key, c] of cards) key === k && !S.page && !S.term ? c.play() : c.stop();
}

// Called when a scroll comes to rest on a card.
function settle() {
  const i = Math.round(feed.scrollTop / feed.clientHeight), key = feed.children[i]?.dataset.key;
  if (key && key !== currentKey()) arrive(key);
}
function arrive(key) {
  const old = S.byKey.get(currentKey());
  if (old) S.visited.set(old.key, mark(old));
  const t = S.trail.indexOf(key);
  if (t >= 0) S.at = t;
  else { S.trail = [...S.trail, key]; S.at = S.trail.length - 1; }
  if (isEnd(key)) S.ends++;
  render();
}
feed.addEventListener('scroll', () => { clearTimeout(settling); settling = setTimeout(settle, 90); }, { passive: true });

function go(by) { settle(); const i = Math.round(feed.scrollTop / feed.clientHeight) + by; if (i >= 0 && i < feed.children.length) feed.scrollTo({ top: i * feed.clientHeight, behavior: 'smooth' }); }

function jump(key) {
  closePage(); closeSheet(); closeTerm(); $('banner').hidden = true;
  const a = S.byKey.get(key);
  if (!a) return;
  if (S.tab === 'following' && !a.pinned) setTab('foryou');
  if (a.snoozed) attempt(api('snooze', { key, off: true }));
  // The card is the current one before the feed moves. New data in the middle of a slow scroll would end at another card.
  if (key !== currentKey()) arrive(key);
  feed.scrollTo({ top: [...feed.children].indexOf(cards.get(key).root) * feed.clientHeight, behavior: 'instant' });
}

// Starts the feed from the top. It drops the old cards first, because the browser scrolls to keep an old card in view.
function restart() { for (const c of cards.values()) c.stop(); cards.clear(); feed.replaceChildren(); S.trail = []; S.at = 0; S.visited.clear(); feed.scrollTop = 0; render(); }

function setTab(t) { S.tab = t; for (const b of document.querySelectorAll('.tabs [data-tab]')) b.classList.toggle('on', b.dataset.tab === t); restart(); }

function endCard(key) {
  const root = el('section.card.end', {}); root.dataset.key = key;
  let was = '';
  return {
    root, play() {}, stop() {},
    update() {
      const all = visible(), busy = all.filter((a) => a.group === 'working').length, need = all.filter((a) => a.group === 'waiting').length;
      const problem = S.tab === 'foryou' && S.errors?.[0], sum = `${all.length} ${busy} ${need} ${S.tab} ${S.loading} ${problem} ${S.phones} ${canNotify && Notification.permission} ${S.own}`; if (sum === was) return; was = sum;
      const none = !all.length;
      if (none && S.loading) return root.replaceChildren(el('div.big', {}, 'Looks for your agents'));
      if (none && problem) return root.replaceChildren(el('div.big', {}, 'TokTok cannot see your agents'), el('p', {}, problem));
      root.replaceChildren(...[!none && svg(74, 74, [['circle', { cx: 37, cy: 37, r: 34, fill: 'none', stroke: '#fff', 'stroke-width': 2.5 }], ['path', { d: 'M22 38l10.500 10.500L53 27', fill: 'none', stroke: '#fff', 'stroke-width': 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]]),
        el('div.big', {}, none ? (S.tab === 'following' ? 'No pinned agents' : 'No agents are open') : need ? 'That was the last card' : 'You are all caught up'),
        el('p', {}, none ? (S.tab === 'following' ? 'Tap the + on a profile picture to pin an agent.' : 'Start one with the + button, or open one in your terminal.') : need ? `${count(need, 'agent')} still ${need === 1 ? 'waits' : 'wait'} for you.` : busy ? `${count(busy, 'agent')} ${busy === 1 ? 'works' : 'work'} now. TokTok tells you when one needs you.` : 'No agent needs you.'),
        !none && el('button.main', { onclick: restart }, 'Watch again'),
        // The two steps that make TokTok useful while you do other things. Each one goes away when it is done.
        S.own && canNotify && Notification.permission === 'default' && el('button.main.second', { onclick: allowNotify }, 'Tell me when an agent needs me'),
        S.own && S.phones === 0 && el('button.main.second', { onclick: openPhone }, 'Use TokTok on my phone')].filter(Boolean));
    },
  };
}

/* ---------- one card ---------- */
const ACTIONS = {
  thumbs: ['heart', 'Thumbs up'], continue: ['heart', 'Continue'], chat: ['chat', 'Chat'], snooze: ['save', 'Snooze'], pin: ['pin', 'Pin'], share: ['share', 'Share'],
  terminal: ['wide', 'Terminal'], openTab: ['term', 'Open tab'], project: ['grid', 'Project'], none: [null, 'Nothing'],
};

class Card {
  constructor(key) {
    this.key = key; this.playing = false; this.index = 0; this.seenTimer = 0;
    const b = (slot, ico, size) => el('button', { onclick: (e) => { e.stopPropagation(); act(slot, this.a, this); } }, icon(ico, size), el('u'));
    this.root = el('section.card', { onclick: (e) => this.tap(e) },
      this.shot = el('div.shot'),
      el('div.col', {}, this.scene = el('div.scene'), this.ask = el('div.ask', { hidden: true, onclick: (e) => e.stopPropagation() }),
        this.cap = el('div.cap', {}, this.full = el('button.full', { onclick: (e) => { e.stopPropagation(); openTerm(this.a); } }, icon('wide', 13), 'Full terminal'), this.diff = el('button.full', { hidden: true, onclick: (e) => { e.stopPropagation(); openChanges(this.a); } }, icon('diff', 13), 'Changes'), this.peers = el('button.full', { hidden: true, onclick: (e) => { e.stopPropagation(); openCompare(this.a.copy.task); } }, 'Compare'), this.halt = el('button.full', { hidden: true, onclick: (e) => { e.stopPropagation(); this.stopWork(); } }, 'Stop'), this.why = el('div.why'), this.name = el('h3'), this.text = el('p'), this.fact = el('p.fact'), this.git = el('button.git', { hidden: true, onclick: (e) => { e.stopPropagation(); this.a.pull ? openPull(this.a) : openChanges(this.a); } }), this.snd = el('p.snd'))),
      this.pauseMark = icon('play', 68),
      el('div.rail', {}, this.face = el('button.face', { onclick: (e) => { e.stopPropagation(); act('picture', this.a, this); } }), this.heart = b('heart', 'heart', 34), this.comment = b('comment', 'chat', 34), this.save = b('save', 'save', 31), this.share = b('share', 'share', 33), this.disc = el('div.disc')),
      this.scrub = el('div.scrub'), this.tip = el('div.scrubtip', { hidden: true }));
    this.pauseMark.classList.add('pausemark'); this.root.dataset.key = key;
    this.#scrubbing();
  }

  update(a) {
    if (!a) return;
    const old = this.a; this.a = a;
    const put = (n, t) => { if (n.textContent !== t) n.textContent = t; n.hidden = !t; };
    const need = a.group === 'waiting' || a.group === 'trouble';
    put(this.why, S.config?.why === false ? '' : a.why); this.why.className = `why${need ? ' need' : ''}${a.group === 'working' ? ' live' : ''}`;
    if (old?.label !== a.label || old?.folder !== a.folder) this.name.replaceChildren(a.label, el('span', {}, `  ${a.folder}`));
    put(this.text, a.title || ''); put(this.fact, a.error && a.group === 'trouble' ? a.error : a.facts);
    const git = JSON.stringify([a.branch, a.pull]); if (git !== this.gitWas) { this.gitWas = git; const p = a.pull, bad = p && ['open', 'draft'].includes(p.state) && (p.fail || p.conflict); this.git.hidden = !a.branch; this.git.replaceChildren(...(a.branch ? [icon('branch', 14), el('span', {}, a.branch), p && el('b', { className: bad ? 'bad' : '' }, `#${p.number} ${pullWords(p)}`)].filter(Boolean) : [])); }
    put(this.snd, `♫ ${[a.model || a.label, a.tokens && `${short(a.tokens)} tokens`].filter(Boolean).join(', ')}`);
    const face = `${a.logo}${a.pinned}${need}`;
    if (face !== this.faceWas) { this.faceWas = face; this.face.className = `face${need ? ' need' : ''}`; this.face.setAttribute('aria-label', `${a.label}, project ${a.folder}`); this.face.replaceChildren(avatar(a.logo, a.label), el(`span.pin${a.pinned ? '.on' : ''}`, { onclick: (e) => { e.stopPropagation(); attempt(api('pin', { key: a.key })).then((r) => r && toast(r.pinned ? 'Pinned to Following' : 'Not pinned')); } }, a.pinned ? '✓' : '+')); }
    if (old?.maker !== a.maker || !old) this.disc.replaceChildren(avatar(a.maker, a.model || a.label));
    this.diff.hidden = !a.steps.some((s) => s.kind === 'edit'); this.peers.hidden = !a.copy; this.halt.hidden = a.group !== 'working' && a.state !== 'stuck'; if (this.halt.hidden) this.sure(false);
    this.disc.classList.toggle('turn', a.group === 'working');
    for (const [slot, n] of [['heart', this.heart], ['comment', this.comment], ['save', this.save], ['share', this.share]]) this.#button(slot, n, a);
    this.#asks(a); this.#bars();
    if (this.playing && a.group === 'done' && old?.group !== 'done') this.see();
    // New work arrived: play it next. A new question: show it at once.
    const sig = `${a.menu?.sig || ''}|${a.menu?.command?.length}|${a.menu?.edit?.file}|${a.menu?.loss?.count}|${a.steps.at(-1)?.n}|${a.steps.at(-1)?.t}|${a.steps.at(-1)?.open}|${a.group}`;
    if (sig !== this.sig) { const first = !this.sig; this.sig = sig; this.scenes = this.#list(a); if (!first && this.playing && !this.held) { this.index = a.group === 'working' ? this.scenes.length - 1 : 0; this.show(); } else if (!first && !this.playing) { this.scene.replaceChildren(); this.shot.classList.remove('on'); } }
  }

  #button(slot, n, a) {
    const what = S.config?.buttons[slot] || { heart: 'thumbs', comment: 'chat', save: 'snooze', share: 'share' }[slot];
    const text = what === 'thumbs' || what === 'continue' || (slot === 'heart' && what === 'none') ? String(a.hearts) : what === 'chat' ? String(a.chats) : what === 'pin' && a.pinned ? 'Pinned' : ACTIONS[what][1];
    const ico = slot === 'heart' && what === 'none' ? 'heart' : ACTIONS[what][0];
    n.hidden = !ico; const stamp = `${what}${text}`; if (n.stamp === stamp) return; n.stamp = stamp;
    if (ico) n.replaceChildren(icon(ico, ico === 'save' ? 31 : 34), el('u', {}, text)); n.setAttribute('aria-label', ACTIONS[what][1]);
  }

  #asks(a) {
    const m = a.menu, stamp = m ? m.sig + JSON.stringify(m.options.map((o) => o.checked)) : a.panel ? `window ${a.panel.title}` : a.replies.length ? JSON.stringify(a.replies) : a.needsTerminal ? 'term' : a.state === 'asks' ? 'reply' : a.state === 'limit' ? `limit ${JSON.stringify(a.limit)} ${a.limit.until > Date.now() && wait(a.limit.until)}` : a.state === 'checks' ? `checks ${JSON.stringify(a.pull)}` : '';
    if (stamp === this.askWas) return;
    this.askWas = stamp; this.ask.hidden = !stamp; this.ask.className = `ask${m && m.kind !== 'question' ? ' whole' : ''}`; this.root.classList.toggle('needs', Boolean(m));
    if (!stamp) return this.ask.replaceChildren();
    const send = (button, job) => { if (this.ask.classList.contains('sent')) return; this.ask.classList.add('sent'); button.classList.add('pick'); job().then(() => { S.quiet = Date.now(); }, (e) => { toast(e.message); this.ask.classList.remove('sent'); button.classList.remove('pick'); }); };
    const opt = (label, key, alt, note, job) => { const b = el(`button.opt${alt ? '.alt' : ''}`, { onclick: () => send(b, job) }, key && el('i', {}, key), el('span', {}, label, note && el('em', {}, note))); return b; };
    if (m) {
      const alts = m.kind !== 'question', few = m.options.length <= 3;
      const yes = m.options.findIndex((o) => !/^(no\b|reject|deny|refuse|quit|skip|cancel|exit)/i.test(o.label));
      const list = m.options.map((o, i) => opt((o.checked === undefined ? '' : o.checked ? '☑ ' : '☐ ') + o.label, String(i + 1), alts && i !== yes, few && !alts && o.note, () => api('answer', { key: a.key, sig: m.sig, index: i })));
      const brief = m.options.length === 2 && m.options.every((o) => o.label.length < 16);
      this.ask.replaceChildren(...[!(m.kind === 'approval' && m.command) && el('h4', {}, m.title), brief ? el('div.pair', {}, list) : list].flat().filter(Boolean));
    } else if (a.panel) this.ask.replaceChildren(el('button.opt', { onclick: () => openChat(this.a) }, el('span', {}, `See the window "${a.panel.title}"`)));
    else if (a.replies.length) this.ask.replaceChildren(...a.replies.map((r) => opt(r.label, r.key, false, '', () => api('say', { key: a.key, text: r.say }))), el('button.opt.alt', { onclick: () => openChat(this.a) }, el('span', {}, 'Write a reply')));
    else if (a.needsTerminal) this.ask.replaceChildren(el('button.opt', { onclick: () => openTerm(this.a) }, el('span', {}, 'Open the terminal to answer')));
    else if (a.state === 'checks') {
      const bad = a.pull.checks.filter((c) => c.is === 'fail');
      this.ask.replaceChildren(el('h4', {}, `Pull request #${a.pull.number}: ${bad.slice(0, 3).map((c) => c.name).join(', ')}${bad.length > 3 ? ` and ${bad.length - 3} more` : ''} failed`),
        el('button.opt', { onclick: () => repair(this.a) }, el('span', {}, `Ask ${a.label} to repair it`)), el('button.opt.alt', { onclick: () => openPull(this.a) }, el('span', {}, 'See all checks')), opt('Not now', null, true, '', () => api('calm', { key: a.key })));
    } else if (a.state === 'limit') {
      const { until, planned, note, own } = a.limit, over = until && until <= Date.now(), later = (on) => () => api('later', { key: a.key, on });
      const all = el('button.opt.alt', { onclick: () => openPage('limits') }, el('span', {}, 'See all limits'));
      this.ask.replaceChildren(...[el('h4', {}, !until ? 'The limit is reached' : over ? 'The limit is over' : `The limit ends ${dayTime(until)}, in ${wait(until)}`), note && el('p.dim', {}, `TokTok did not continue: ${note}`),
        own ? el('p.dim', {}, `${a.label} waits for it, and then continues by itself.`) : !until ? el('p.dim', {}, 'The agent does not say until when. "See all limits" can ask it.') : over ? opt('Continue now', '1', false, '', () => api('later', { key: a.key, now: true })) : planned ? opt('Continues by itself then', '✓', false, 'Tap to cancel', later(false)) : opt('Continue by itself then', '1', false, 'TokTok sends a message to the agent', later(true)), all].filter(Boolean));
    } else this.ask.replaceChildren(el('button.opt', { onclick: () => openChat(this.a) }, el('span', {}, 'Write a reply')));
  }

  // The progress bar is the session: one bar for each step, a taller bar for more lines. Yellow: the wait.
  #bars() {
    const a = this.a, st = a.steps.slice(-64), need = a.group === 'waiting', W = 366, tail = need ? W * Math.min(.38, .07 + .05 * Math.log2(1 + (Date.now() - a.since) / 60000)) : 0;
    const now = this.held ? this.held.n : this.scenes?.[this.index]?.n ?? Infinity, stamp = `${st.length}|${st.at(-1)?.size}|${st.at(-1)?.n}|${now}|${Math.round(tail)}`;
    if (stamp === this.barsWas) return; this.barsWas = stamp;
    const dx = (W - tail) / Math.max(st.length, 24);
    this.barSteps = st; this.barDx = dx;
    this.scrub.replaceChildren(svg(W, 24, [...st.map((s, i) => { const h = s.kind === 'user' ? 23 : 2.5 + 19 * Math.min(1, Math.log2(1 + s.size) / 8); return ['rect', { x: (i * dx + (s.kind === 'user' ? dx / 2 - .75 : 0)).toFixed(1), y: (23 - h).toFixed(1), width: s.kind === 'user' ? 1 : Math.max(1, Math.min(dx, 14) - 1.6).toFixed(1), height: h.toFixed(1), fill: '#fff', opacity: s.kind === 'user' ? .35 : s.n <= now ? .92 : .32 }]; }), ...(need ? [['rect', { x: W - tail, y: 21, width: tail, height: 2, fill: '#FFC400' }]] : [])]));
  }

  #scrubbing() {
    const at = (e) => { const r = this.scrub.getBoundingClientRect(), i = Math.floor(((e.clientX - r.left) / r.width) * 366 / this.barDx); return this.barSteps[Math.max(0, Math.min(this.barSteps.length - 1, i))]; };
    const move = (e) => { const s = at(e); if (!s || s === this.held) return; this.held = s; this.#draw(scene(s, this.a), false); this.tip.hidden = false; this.tip.textContent = `Step ${this.a.steps.indexOf(s) + 1} of ${this.a.steps.length}${s.t ? `, ${new Date(s.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`; this.cap.style.visibility = 'hidden'; this.#bars(); };
    this.scrub.addEventListener('click', (e) => e.stopPropagation());
    this.scrub.addEventListener('pointerdown', (e) => { if (!this.barSteps?.length) return; this.scrub.setPointerCapture(e.pointerId); clearTimeout(this.timer); move(e); });
    this.scrub.addEventListener('pointermove', (e) => { if (this.held) move(e); });
    const end = () => { if (!this.held) return; this.tip.hidden = true; this.cap.style.visibility = ''; clearTimeout(this.timer); this.timer = setTimeout(() => { this.held = null; if (this.playing) this.show(); }, 2500); };
    this.scrub.addEventListener('pointerup', end); this.scrub.addEventListener('pointercancel', end);
  }

  #list(a) { const ap = a.menu && approvalScene(a.menu, a) ? [{ kind: 'approval', n: a.steps.at(-1)?.n }] : null; return ap || pick(a); }

  show() {
    clearTimeout(this.timer);
    const a = this.a, list = this.scenes || [];
    if (!list.length) { this.scene.replaceChildren(el('div.play', {}, el('div.big.m', {}, el('span.w', { style: { '--i': 1 } }, a.menu ? '' : a.group === 'working' ? 'Thinks about it' : 'Ready for a first message')))); return; }
    this.index %= list.length;
    const s = list[this.index], fresh = s.n === undefined ? s : a.steps.find((x) => x.n === s.n) || s, out = s.kind === 'approval' ? approvalScene(a.menu, a) || scene(a.steps.at(-1), a) : scene(s.kind === 'looks' || s.kind === 'image' ? s : fresh, a);
    this.#draw(out, true); this.#bars();
    // A working agent stays on its newest step until the next one arrives.
    const hold = !Number.isFinite(out.ms) || list.length === 1 || (a.group === 'working' && this.index === list.length - 1);
    if (!hold) this.timer = setTimeout(() => { this.index++; this.show(); }, out.ms);
  }

  #draw(out, moving) {
    this.shot.classList.toggle('on', Boolean(out.image));
    if (out.image) { const img = el('img', { alt: '', draggable: false }); this.shot.replaceChildren(img); picture(out.image).then((u) => { img.src = u; img.alt = 'Picture from the agent'; }, () => {}); }
    this.scene.classList.toggle('fade', Boolean(out.fade)); this.scene.classList.toggle('mid', Boolean(out.mid)); this.scene.classList.toggle('roll', Boolean(out.scroll)); if (out.scroll) this.scene.scrollTop = 0;
    this.scene.replaceChildren(el(moving ? 'div.play' : 'div', {}, out.nodes));
    // Before a yes, nothing may be cut without a sign.
    const more = () => { const s = this.scene; s.classList.toggle('cut', Boolean(out.whole) && s.scrollHeight - s.scrollTop - s.clientHeight > 6); };
    this.scene.onscroll = out.whole ? more : null; this.scene.classList.remove('cut');
    if (out.whole) { if (this.scene.scrollHeight > this.scene.clientHeight + 6) { this.scene.classList.add('roll'); this.scene.classList.remove('fade', 'mid'); this.scene.scrollTop = 0; } more(); }
  }

  play() {
    if (this.playing) return; this.playing = true; this.root.classList.remove('paused');
    this.index = this.a?.group === 'working' ? Math.max(0, (this.scenes?.length || 1) - 1) : 0; this.show();
    this.see();
  }
  // You have seen a result if its card plays and the page is on your screen.
  see() { clearTimeout(this.seenTimer); this.seenTimer = setTimeout(() => { if (this.playing && !document.hidden) api('seen', { key: this.key }).catch(() => {}); }, 1500); }
  stop() { if (!this.playing) return; this.playing = false; this.held = null; clearTimeout(this.timer); clearTimeout(this.seenTimer); }

  // The second tap stops the agent, so that one wrong tap does no harm.
  sure(on) { clearTimeout(this.sureTimer); this.halt.classList.toggle('sure', on); this.halt.textContent = on ? 'Tap again to stop' : 'Stop'; if (on) this.sureTimer = setTimeout(() => this.sure(false), 3000); }
  stopWork() { if (this.halt.hidden) return; if (!this.halt.classList.contains('sure')) return this.sure(true); this.sure(false); attempt(api('stop', { key: this.key })).then((r) => r && toast('Stopped. The agent is still open.')); }

  // One tap pauses. Two taps are a heart, as in the real app.
  tap(e) {
    const now = Date.now(), two = now - (this.lastTap || 0) < 280; this.lastTap = now;
    clearTimeout(this.tapTimer);
    if (two) { this.lastTap = 0; act('doubleTap', this.a, this, e); return; }
    this.tapTimer = setTimeout(() => { const p = this.root.classList.toggle('paused'); if (p) clearTimeout(this.timer); else this.show(); }, 285);
  }

  burst(e) {
    const r = this.root.getBoundingClientRect(), z = r.width / this.root.offsetWidth, h = icon('heart', 92);
    h.classList.add('heart'); h.style.left = `${e ? (e.clientX - r.left) / z : 180}px`; h.style.top = `${e ? (e.clientY - r.top) / z : 330}px`; this.root.append(h); setTimeout(() => h.remove(), 850);
  }
}

/* ---------- actions ---------- */
function act(slot, a, card, e) {
  const what = S.config?.buttons[slot] || 'none';
  if (what === 'thumbs' || what === 'continue' || (what === 'none' && (slot === 'heart' || slot === 'doubleTap'))) {
    if (what !== 'none' && a.menu) return toast('Pick an answer first. A heart cannot answer a menu.');
    if (what === 'thumbs' && ['asks', 'question'].includes(a.state)) return toast('Answer the question first. A heart could count as a yes.');
    card?.burst(e);
    if (what === 'none') return;
    attempt(api('heart', { key: a.key, double: slot === 'doubleTap' }));
  } else if (what === 'chat') openChat(a);
  else if (what === 'snooze') { attempt(api('snooze', { key: a.key })).then((r) => { if (!r) return; toast(`Snoozed for ${S.config.snoozeMinutes} min${S.config.snoozeWakes ? ', or until it needs you' : ''}`); go(1); }); }
  else if (what === 'pin') attempt(api('pin', { key: a.key })).then((r) => r && toast(r.pinned ? 'Pinned to Following' : 'Not pinned'));
  else if (what === 'share') openShare(a);
  else if (what === 'terminal') openTerm(a);
  else if (what === 'openTab') attempt(api('focus', { key: a.key }));
  else if (what === 'project') openPage('projects', a.home);
}

/* ---------- sheets ---------- */
function openSheet(title, tall, ...kids) {
  const s = $('sheet'); s.className = `sheet${tall ? ' tall' : ''}`; s.hidden = false; $('shade').hidden = false;
  s.replaceChildren(el('header', {}, title, el('button.x', { onclick: closeSheet, 'aria-label': 'Close' }, icon('x', 20))), ...kids.flat().filter(Boolean)); return s;
}
function closeSheet() { if ($('sheet').contains(document.activeElement)) document.activeElement.blur(); S.chat = null; S.phoneSheet = null; $('sheet').hidden = true; $('shade').hidden = true; }
$('shade').addEventListener('click', closeSheet);

const grow = (t) => { t.style.height = '38px'; t.style.height = `${Math.min(120, t.scrollHeight)}px`; };
function openChat(a, words = '') {
  const list = el('div.chat'), note = el('div.note', { hidden: true }), keys = el('div.wkeys', { hidden: true });
  const pic = el('div.photo', { hidden: true }); let photo = null, making = null;
  const box = el('textarea', { placeholder: 'Add a comment…', rows: 1, spellcheck: true, oninput: () => { grow(box); ready(); }, onpaste: (e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f && !e.clipboardData.getData('text/plain')) { e.preventDefault(); take(f); } }, onkeydown: (e) => { e.stopPropagation(); if (help.key(e)) return; if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); post(); } if (e.key === 'Escape') closeSheet(); } });
  const help = suggest(box, () => api(`commands?key=${encodeURIComponent(a.key)}`).then((r) => r.commands));
  const slash = el('button.go.slash', { 'aria-label': 'Commands and skills', onclick: () => { if (!/^[/$]/.test(box.value)) box.value = `/${box.value}`; box.focus(); box.dispatchEvent(new Event('input')); } }, '/');
  const send = el('button.go', { disabled: true, 'aria-label': 'Send', onclick: () => post() }, icon('up', 20));
  const ready = () => { send.disabled = !(box.value.trim() || photo); chips.hidden = Boolean(box.value || box.disabled); pic.hidden = !photo; };
  const hold = (p) => { photo = p; pic.replaceChildren(...(p ? [el('img', { src: p.url, alt: 'Your picture' }), el('button', { 'aria-label': 'Remove the picture', onclick: () => hold(null) }, icon('x', 16))] : [])); ready(); };
  const take = (f) => { if (f) making = shrink(f).then(hold, () => { toast('The browser cannot read this file as a picture.'); return 'bad'; }); };
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { take(file.files[0]); file.value = ''; } }), add = el('button.go.slash', { 'aria-label': 'Add a picture', onclick: () => file.click() }, '+');
  const chips = el('div.quick', {}, (S.config.savedReplies ?? []).map((t) => el('button', { onclick: () => post(t) }, t)), el('button.dim', { onclick: () => { openPage('me'); $('savedReplies').scrollIntoView({ block: 'center' }); } }, 'Change'));
  let busy = false;
  const post = async (saved) => {
    if (busy || box.disabled || !(saved || box.value.trim() || photo)) return;
    // The words never go out without the picture that you just chose. You can still type while the browser makes it.
    busy = true; let bad = false; while (making) { const m = making; bad = await m; if (making === m) making = null; }
    const words = saved || box.value.trim(); if (bad || box.disabled || !(words || photo)) { busy = false; return ready(); }
    const p = photo, text = words || 'Look at this picture.', typed = saved ? '' : box.value, here = () => S.chat?.list === list;
    const m = bubble({ kind: 'user', text, t: Date.now(), url: p?.url }, S.byKey.get(a.key) || a); m.classList.add('wait'); list.append(m); list.scrollTop = 1e9; if (!saved) box.value = ''; hold(null); grow(box); help.draw();
    try { await api('say', { key: a.key, text, photo: p?.data }, p ? 90000 : 30000); if (here()) S.chat.sent = { text, m }; } catch (e) { m.remove(); toast(e.message); if (!here()) S.drafts.set(a.key, { text: typed, photo: p }); else { box.value = [typed, box.value].filter(Boolean).join('\n'); if (p && !photo) hold(p); grow(box); help.draw(); } }
    busy = false; ready();
  };
  const head = el('span');
  openSheet(head, true, list, note, keys, help.menu, pic, chips, el('div.write', {}, file, add, slash, help.field, send));
  S.chat = { key: a.key, list, note, keys, box, ready, head, was: '', sent: null, end: true }; drawChat(); list.scrollTop = 1e9;
  list.addEventListener('scroll', () => { if (S.chat?.list === list) S.chat.end = list.scrollHeight - list.scrollTop - list.clientHeight < 80; });
  const draft = S.drafts.get(a.key); S.drafts.delete(a.key); if (draft?.photo) hold(draft.photo); if (words || draft) { box.value = [draft?.text, words].filter(Boolean).join('\n'); grow(box); ready(); }
  if (words || matchMedia('(hover: hover)').matches) box.focus();
}
const line = (me, a, s, ...body) => el('div.msg', {}, me ? el('div.av', {}, 'Y') : avatar(a.logo, a.label), el('div', {}, el('h5', {}, `${me ? 'You' : a.label}${s.t ? `  ${ago(s.t)}` : ''}`), body));
// A message that starts with a command has the command in color. A path such as /Users/me is not a command.
const mine = (text) => { const c = colored(text, () => true); return c.length > 1 ? el('p', {}, c) : markdown(text); };
// A picture that you sent: from this page, or from your computer after you open the chat again.
function sent(s, a) { if (!s.photo && !s.url) return null; const img = el('img.sent', { alt: 'Your picture', onload: () => { const c = S.chat; if (c?.end && c.list.contains(img)) c.list.scrollTop = 1e9; } }); if (s.url) img.src = s.url; else picture(`/api/image?key=${encodeURIComponent(a.key)}&n=${s.n}&t=${s.t}`).then((u) => { img.src = u; }, () => img.remove()); return img; }
function bubble(s, a) {
  if (s.kind !== 'screen') return line(s.kind === 'user', a, s, s.raw ? el('pre', {}, s.text) : s.kind === 'user' ? mine(s.text) : markdown(s.text), sent(s, a));
  return el('div', {}, line(true, a, s, mine(s.cmd)), s.text && line(false, a, s, pane(s.text)));
}
// The keys of the window that is open in the agent now. They stay above the input line, because a window can be long.
const WINDOW_KEYS = { left: ['←', 'Left'], right: ['→', 'Right'], tab: ['Tab', 'Next tab'], up: ['↑', 'Up'], down: ['↓', 'Down'], pageUp: ['⇞', 'Page up'], pageDown: ['⇟', 'Page down'], enter: ['Enter', 'Enter'], esc: ['Close', 'Close'] };
function windowKeys(a) {
  const press = (name) => async (e) => { const b = e.target; b.disabled = true; await attempt(api('panel', { key: a.key, name })); b.disabled = false; };
  return [...a.panel.keys.map((k) => el('button', { 'aria-label': WINDOW_KEYS[k][1], onclick: press(k) }, WINDOW_KEYS[k][0])), el('button', { 'aria-label': 'Full terminal', onclick: () => openTerm(a) }, icon('wide', 16))];
}
function drawChat() {
  const c = S.chat, a = c && S.byKey.get(c.key); if (!c) return; if (!a) return closeSheet();
  const talk = a.steps.filter((s) => ['say', 'user', 'screen'].includes(s.kind)), last = talk.at(-1), stamp = `${talk.length}|${last?.n}|${last?.text.length}|${last?.kind === 'screen' && last.text}|${a.panel?.text}`;
  c.head.textContent = count(a.chats, 'message');
  if (stamp !== c.was) {
    const low = c.end, from = c.list.scrollTop; c.was = stamp;
    const keep = c.sent && !talk.slice(-4).some((s) => (s.kind === 'user' && s.text.trim() === c.sent.text) || s.cmd === c.sent.text) ? c.sent.m : null; if (!keep) c.sent = null;
    // The last command opened this window: show it once.
    const live = a.panel && line(false, a, {}, pane(a.panel.text)), same = live && last?.kind === 'screen' && last.text === a.panel.text;
    c.list.replaceChildren(...talk.map((s) => bubble(s === last && same ? { ...s, text: '' } : s, a)), ...(keep ? [keep] : []), ...(live ? [live] : []));
    const fresh = live && c.window !== a.panel.title; c.window = a.panel?.title;
    if (fresh) c.list.scrollTop = live.offsetTop - c.list.offsetTop - 50; else c.list.scrollTop = low && !live ? 1e9 : from;
  }
  const k = a.panel?.keys.join() ?? ''; c.keys.hidden = !k; if (k !== c.keysWas) { c.keysWas = k; c.keys.replaceChildren(...(k ? windowKeys(a) : [])); }
  c.note.hidden = !a.menu && a.group !== 'working'; if (c.box.disabled !== Boolean(a.menu)) { c.box.disabled = Boolean(a.menu); c.ready(); }
  const n = a.menu ? 'menu' : 'work'; if (c.note.stamp !== n) { c.note.stamp = n; c.note.replaceChildren(...(a.menu ? ['A menu is open. ', el('button', { onclick: closeSheet }, 'Pick an answer first')] : [`${a.label} works now. It reads your comment when it can.`])); }
}

function openShare(a) {
  const others = S.agents.filter((o) => o.key !== a.key), last = a.steps.findLast((s) => s.kind === 'say')?.text || '';
  const ico = (name, label, fn) => el('button', { onclick: fn }, el('div.av.ico', {}, icon(name, 22)), label);
  openSheet('Share', false, others.length > 0 && el('div.note', {}, 'Send this result to another agent'),
    others.length > 0 && el('div.row', {}, others.map((o) => el('button', { onclick: () => handOff(o, `Review this result from ${a.label} in ${a.cwd}:\n\n${last}`) }, avatar(o.logo, o.label), o.label, el('span', {}, o.folder)))),
    el('div.row', {}, ico('term', `Open in ${a.terminal}`, () => { attempt(api('focus', { key: a.key })); closeSheet(); }), ico('wide', 'Full terminal', () => { closeSheet(); openTerm(a); }), ico('diff', 'All changes', () => openChanges(a)),
      ico('copy', 'Copy last answer', () => copy(last).then(() => { closeSheet(); toast('Copied'); }, () => toast('The browser did not allow the copy.'))), ico('pin', a.pinned ? 'Remove pin' : 'Pin', () => { attempt(api('pin', { key: a.key })); closeSheet(); })));
}
// All changes in the folder of an agent. A tap on a line starts a message about it.
async function openChanges(a) {
  const note = el('div.note', {}, 'Loading…'), list = el('div.files'), again = el('button', { onclick: () => load() }, 'Update'), ask = el('button.main', { onclick: () => openReview(a, now) }, 'Ask an agent to review'), foot = el('div.form', { hidden: true }, ask);
  const pick = (file, n, text, gone) => { const t = text.trim(), quote = t && ` ("${t.length > 80 ? `${t.slice(0, 80)}…` : t}")`; openChat(a, `In ${file}, ${gone ? 'deleted line' : 'line'} ${n}${quote}: `); };
  openSheet(`Changes in ${a.folder}`, true, note, list, foot); let now;
  async function load() {
    try { now = await api(`changes?key=${encodeURIComponent(a.key)}`); } catch (e) { note.replaceChildren(e.message, ' ', again); return; }
    const files = now.files ?? []; foot.hidden = !files.length;
    if (!now.git) return note.replaceChildren('This folder has no git, so TokTok cannot list its changes. The clips show the edits of the agent.');
    note.replaceChildren(about(now, S.agents.filter((o) => o.cwd === now.top || o.cwd.startsWith(`${now.top}/`)).length), ' ', again);
    list.replaceChildren(...(files.length ? [el('p.sum', {}, count(files.length + now.more, 'file'), total(files)), ...files.map((f) => fileRow(f, (file) => api(`changes?key=${encodeURIComponent(a.key)}&file=${encodeURIComponent(file)}`), pick)), now.more > 0 && el('p.dim', {}, `${count(now.more, 'more file')} in this folder.`)].filter(Boolean) : [el('p.dim', {}, 'Nothing changed.')]));
  }
  await load();
}
const CHECK = { fail: ['✕', 'Failed'], run: ['…', 'Runs'], wait: ['…', 'Waits'], pass: ['✓', 'Passed'], rest: ['–', 'Did not run'] };
function openPull(a) {
  const p = a.pull, link = (url, props, ...kids) => (url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', ...props }, ...kids) : el('div', props, ...kids));
  const facts = [{ draft: 'Draft', open: 'Open', merged: 'Merged', closed: 'Closed' }[p.state], p.review === 'approved' && 'approved', p.review === 'changes' && 'a reviewer asked for changes', p.conflict && 'has a conflict with the other branch'].filter(Boolean).join(', ');
  openSheet(`Pull request #${p.number}`, true, el('div.note', {}, el('b', {}, p.title), el('br'), `${facts}. Branch ${a.branch}.`), el('div.files', {}, p.checks.length ? p.checks.map((c) => link(c.url, { className: `file check ${c.is}` }, el('i', { 'aria-label': CHECK[c.is][1] }, CHECK[c.is][0]), el('span.n', {}, el('b', {}, c.name)), el('u', {}, CHECK[c.is][1]))) : el('p.dim', {}, 'This pull request has no checks.')),
    el('div.form', {}, p.fail > 0 && el('button.main', { onclick: () => repair(a) }, `Ask ${a.label} to repair it`), p.url && link(p.url, { className: `main${p.fail > 0 ? ' second' : ''} link` }, 'Open at GitHub'), el('button.main.second', { onclick: () => openChanges(a) }, 'All changes')));
}
function repair(a) {
  const bad = a.pull.checks.filter((c) => c.is === 'fail'), names = bad.map((c) => `"${c.name}"`).join(', '), runs = [...new Set(bad.map((c) => c.url?.match(/\/actions\/runs\/(\d+)/)?.[1]).filter(Boolean))].slice(0, 5);
  handOff(a, `These checks failed in pull request #${a.pull.number}: ${names}. Read the log with "gh pr checks ${a.pull.number}" ${runs.map((r) => ` and "gh run view ${r} --log-failed"`).join('')}. Find the cause and repair it in this branch. Do not turn off or weaken a check. Commit the repair, but do not push it before I say so.`, () => api('calm', { key: a.key }).catch(() => {}));
}
function openReview(a, r) {
  const text = `Review the changes in ${r.top}${r.branch ? ` (branch ${r.branch})` : ''}. See them with "git diff ${r.from}", and look at the new files in "git status". Only read: do not change a file. List real problems, the worst first, each with its file and line. If you find none, say so.`;
  const others = S.agents.filter((o) => o.key !== a.key);
  openSheet('Who reviews?', false, el('div.row', {}, others.map((o) => el('button', { onclick: () => handOff(o, text) }, avatar(o.logo, o.label), o.label, el('span', {}, o.folder))), el('button', { onclick: () => openNew(r.top, text) }, el('div.av.ico.new', {}, '+'), 'New agent')));
}
function handOff(o, text, after = () => {}) {
  const t = el('textarea', { onkeydown: (e) => e.stopPropagation(), style: { height: '190px' } }); t.value = text;
  openSheet(`To ${o.label}`, false, el('div.form', {}, t, el('button.main', { onclick: async (e) => { e.target.disabled = true; if (await attempt(api('say', { key: o.key, text: t.value }))) { closeSheet(); toast(`Sent to ${o.label}`); after(); } else e.target.disabled = false; } }, 'Send')));
}

// A switch in one row.
const toggle = (on, label, small, fn) => { const b = el('button.sw', { role: 'switch', 'aria-checked': String(on), 'aria-label': label, onclick: () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); fn(v); } }); return el('div.set', {}, el('span', {}, label, small && el('small', {}, small)), b); };
function openNew(cwd, words = '') {
  const picked = new Set([S.kinds[0]?.kind]), stop = (e) => e.stopPropagation(); let many = false, copy = false, repo = null;
  const folders = [...new Set([cwd, ...S.agents.map((a) => a.home)].filter(Boolean))].slice(0, 5);
  const dir = el('input', { value: folders[0] || '~', onkeydown: stop, onchange: () => ask(), spellcheck: false, 'aria-label': 'Folder' }), text = el('textarea', { placeholder: 'What should it do?', onkeydown: stop, 'aria-label': 'First message' }), note = el('p.dim'), start = el('button.main.stay', { onclick: () => go() }, 'Start'); text.value = words;
  const row = el('div.row', { style: { padding: '6px 0 4px' } }, S.kinds.map((k) => { const b = el('button', { onclick: () => { if (!many) picked.clear(); if (!picked.delete(k.kind) || !picked.size) picked.add(k.kind); draw(); } }, avatar(k.logo, k.label), k.label); b.kind = k.kind; return b; }));
  const own = toggle(false, 'Own copy of the folder', 'With its own branch', (v) => { copy = v; ask(); }), more = toggle(false, 'More than one agent', 'All get the same task', (v) => { many = v; if (!v) { const [k] = picked; picked.clear(); picked.add(k); } if (copy !== v) own.querySelector('button').click(); draw(); });
  const draw = () => {
    for (const b of row.children) b.classList.toggle('pick', picked.has(b.kind)); start.textContent = picked.size > 1 ? `Start ${picked.size} agents` : 'Start';
    const open = repo?.open ? ` ${count(repo.open, 'file')} without a commit ${repo.open === 1 ? 'stays' : 'stay'} only in your folder.` : '';
    note.textContent = !copy ? (many ? 'All agents work in the same folder, so their changes mix.' : '') : repo?.error ? repo.error : repo?.git === false ? 'This folder has no git, so TokTok cannot copy it.' : repo?.commit === false ? 'This repository has no commit yet, so there is nothing to copy.' : `Each copy starts from the last commit${repo?.branch ? ` of ${repo.branch}` : ''}.${open} Files that git ignores, such as .env, are not in a copy.`;
  };
  async function ask() { repo = null; draw(); const d = dir.value; if (!copy) return; const r = await api(`repo?cwd=${encodeURIComponent(d)}`).catch((e) => ({ error: e.message })); if (copy && d === dir.value) { repo = r; draw(); } }
  async function go() { start.disabled = true; const n = picked.size, r = await attempt(api('start', { kinds: [...picked], cwd: dir.value, prompt: text.value.trim(), copy }, 180000)); if (r) { closeSheet(); toast(r.failed?.length ? `Not started: ${r.failed.join('. ')}` : n > 1 ? `${n} agents open in new terminal tabs` : 'Opens in a new terminal tab'); } else start.disabled = false; }
  openSheet('New agent', false, el('div.form', {}, row, el('label', {}, 'Folder'), dir, folders.length > 1 && el('div.chips', {}, folders.map((f) => el('button', { onclick: () => { dir.value = f; ask(); } }, f.split('/').pop()))), el('label', {}, 'First message'), text, more, own, note, start)); draw();
}

// The results of one task, side by side.
async function openCompare(task) {
  const list = el('div.files', {}, el('p.dim', {}, 'Loading…')); openSheet('Compare', true, list);
  let r; try { r = await api(`compare?task=${encodeURIComponent(task)}`); } catch (e) { return list.replaceChildren(el('p.dim', {}, e.message)); }
  list.replaceChildren(el('p.sum', {}, r.title), ...r.copies.map((c) => {
    const a = S.byKey.get(c.key);
    return el('div.copy', {}, el('div.item', {}, avatar(c.logo, c.label), el('div', {}, el('b', {}, c.label), el(`span${a && needs(a) ? '.need' : ''}`, {}, a ? a.why : c.there ? 'The agent is closed' : 'The folder is gone'), c.error && el('span', {}, c.error))),
      el('p', {}, c.files ? count(c.files, 'file') : 'No changes yet', c.files > 0 && total([c]), c.facts && el('span.dim', {}, ` ${c.facts}`)), c.said && el('p.said', {}, c.said),
      el('div.do3', {}, a && el('button', { onclick: () => jump(a.key) }, 'Card'), a && el('button', { onclick: () => openChanges(a) }, 'Changes'), c.files > 0 && el('button', { onclick: () => takeCopy(c, a) }, 'Use this one'), !a && removeCopy(c, () => openCompare(task))));
  }));
}
function takeCopy(c, a) {
  // An agent can choose the name of a branch, so a name with odd letters needs quote marks in the terminal.
  const cmd = `git merge ${/^[\w./-]+$/.test(c.branch) ? c.branch : `'${c.branch.replaceAll("'", "'\\''")}'`}`;
  openSheet(`Use the result of ${c.label}`, false, el('div.form', {}, el('p', {}, `The work is in the ${c.loose ? 'commit' : 'branch'} ${c.branch}.`),
    c.open > 0 && el('p', {}, `${count(c.open, 'file')} ${c.open === 1 ? 'has' : 'have'} no commit yet, so a merge would miss ${c.open === 1 ? 'it' : 'them'}.`), c.open > 0 && a && el('button.main', { onclick: () => handOff(a, `I take your result. Commit all your work${c.loose ? '' : ` in the branch ${c.branch}`}, with a clear message. Do not merge it and do not push it.`) }, `Ask ${c.label} to commit`),
    el('p', {}, `${c.open > 0 ? 'Then type' : 'Type'} this in your own folder. TokTok never merges by itself.`), el('div.cmdline', {}, cmd), el('button.main.second', { onclick: () => copy(cmd).then(() => toast('Copied'), () => toast('The browser did not allow the copy.')) }, 'Copy the command')));
}
// The first tap removes a copy only if nothing gets lost. Else the button says what you would lose.
function removeCopy(c, then) {
  let yes; const b = el('button', { onclick: async () => { const r = await attempt(api('uncopy', { path: c.path, yes }, 130000)); if (!r) return; if (!r.ok) { yes = r.mark; b.classList.add('sure'); b.textContent = `Remove and lose ${count(r.open + r.extra, 'file')}`; return toast(`No commit has these: ${r.names.join(', ')}${r.open + r.extra > r.names.length ? ' and more' : ''}${r.extra ? `. git ignores ${r.open ? r.extra : 'them'}` : ''}.`); } toast(`Removed.${r.branch ? ` Its commits stay in ${r.branch}.` : ''}${r.left ? ` Some files are still in ${r.left}.` : ''}`); then?.(); } }, 'Remove copy'); return b;
}

/* ---------- pages ---------- */
const PAGES = { inbox: inboxPage, projects: projectsPage, me: mePage, limits: limitsPage };
function openPage(name, arg) { closeSheet(); $('screen').classList.add('paged'); S.page = { name, arg, was: '' }; $('page').hidden = false; $('page').scrollTop = 0; drawPage(true); drawNav(); activate(); }
function closePage() { if (!S.page) return; S.page = null; $('screen').classList.remove('paged'); $('page').hidden = true; $('page').replaceChildren(); drawNav(); activate(); }
function drawPage(force) { if (S.page && (force || S.page.name !== 'me')) PAGES[S.page.name](S.page.arg, force); }

function inboxPage(focus) {
  const p = $('page'), q = (S.page.q || '').toLowerCase(), hit = (a) => !q || [a.title, a.folder, a.label, ...a.steps.map((s) => s.text || s.cmd || s.file || '')].join(' ').toLowerCase().includes(q);
  const stamp = JSON.stringify([q, S.agents.map((a) => [a.key, a.why, a.title, a.snoozed])]); if (stamp === S.page.was) return; S.page.was = stamp;
  const item = (a) => el('button.item', { onclick: () => jump(a.key) }, avatar(a.logo, a.label), el('div', {}, el('b', {}, a.menu?.title && a.menu.kind === 'question' ? a.menu.title : a.title), el(`span${needs(a) ? '.need' : ''}`, {}, a.snoozed ? 'Snoozed' : a.why), el('span', {}, `  ${a.folder}`)));
  const body = [['Needs you', (a) => needs(a) && !a.snoozed], ['Finished', (a) => a.group === 'done' && !a.snoozed], ['Works now', (a) => a.group === 'working' && !a.snoozed], ['Idle', (a) => a.group === 'idle' && !a.snoozed], ['Snoozed', (a) => a.snoozed]].flatMap(([t, f]) => { const l = S.agents.filter((a) => f(a) && hit(a)); return l.length ? [el('h4', {}, t), ...l.map(item)] : []; });
  let box = p.querySelector('.search'), list = p.querySelector('.list');
  if (!box) { box = el('input.search', { type: 'search', placeholder: 'Search agents, files and commands', oninput: () => { S.page.q = box.value; inboxPage(); }, onkeydown: (e) => e.stopPropagation() }); p.replaceChildren(el('h2', {}, 'Inbox'), box, list = el('div.list')); if (focus) box.focus(); }
  list.replaceChildren(...(body.length ? body : [el('h4', {}, q ? 'Nothing found' : 'No agents are open')]));
}

function projectsPage(cwd) {
  const stamp = JSON.stringify([S.agents.map((a) => [a.key, a.why, a.title, a.cwd]), S.copies, S.page.closed && Object.keys(S.page.closed)]); if (stamp === S.page.was) return; S.page.was = stamp;
  S.page.closed ||= {};
  const lone = S.copies.filter((c) => !S.agents.some((a) => a.copy?.path === c.path)), dirs = [...new Set([cwd, ...S.agents.map((a) => a.home), ...lone.map((c) => c.from)].filter(Boolean))];
  const load = (d) => attempt(api(`closed?cwd=${encodeURIComponent(d)}`)).then((r) => { if (r && S.page?.closed) { S.page.closed[d] = r.sessions; projectsPage(cwd); } });
  $('page').replaceChildren(el('h2', {}, 'Projects'), ...dirs.map((d) => {
    const open = S.agents.filter((a) => a.home === d), old = S.page.closed[d];
    return el('div', {}, el('div.fold', {}, el('b', {}, d.split('/').pop()), el('p', {}, d.replace(/^\/(Users|home)\/[^/]+/, '~')), el('p', {}, `${open.length} open${old ? `, ${old.length} closed` : ''}`)),
      el('div.grid', {}, open.map((a) => el('button.tile', { onclick: () => jump(a.key) }, avatar(a.logo, a.label), el('b', {}, a.title), el(`span${needs(a) ? '.need' : ''}`, {}, a.why))),
        (old || []).map((s) => el('button.tile.old', { onclick: () => { attempt(api('start', { kind: s.kind, cwd: d, resume: s.id })).then((r) => r && toast('Opens again in a new terminal tab')); } }, avatar(s.logo, s.label), el('b', {}, s.title), el('span', {}, `Closed, ${ago(s.t)}`)))),
      lone.filter((c) => c.from === d).map((c) => el('div.copy', {}, el('div.item', {}, avatar(c.logo, c.label), el('div', {}, el('b', {}, c.title), el('span', {}, `Copy without an agent, ${ago(c.at)}`))), el('div.do3', {}, el('button', { onclick: () => openCompare(c.task) }, 'Compare'), removeCopy(c)))),
      !old && el('button.more', { onclick: () => load(d) }, 'Show closed sessions'), el('button.more', { onclick: () => openNew(d) }, 'New agent here'));
  }));
  if (cwd && !S.page.closed[cwd] && !S.page.asked) { S.page.asked = true; load(cwd); }
}

const GROUP_NAMES = { waiting: 'Waits for you', trouble: 'Failed or stuck', done: 'Finished, not seen', working: 'Works now', idle: 'Idle' };
// The bars of all plans. The numbers are as old as the last window or answer, so each one says its age.
function limitsPage() {
  const stamp = JSON.stringify([S.limits, Math.floor(Date.now() / 60000)]); if (stamp === S.page.was) return; S.page.was = stamp;
  const ask = (l) => el('button.do', { onclick: async (e) => { const b = e.target; b.disabled = true; b.textContent = 'Asks…'; await attempt(api('limits', { kind: l.kind }, 60000)); if (S.page?.name === 'limits') { S.page.was = ''; limitsPage(); } } }, 'Check now');
  const bar = (x) => { const over = x.resets && x.resets <= Date.now(); return el('div.bar', {}, el('span', {}, x.name), el('span', {}, over ? 'Started again' : `${x.used}% used`), el('i', {}, el(`b${!over && x.used >= 90 ? '.full' : ''}`, { style: { width: `${over ? 0 : Math.max(1, x.used)}%` } })), x.resets && !over && el('small', {}, `Starts again ${dayTime(x.resets)}, in ${wait(x.resets)}`)); };
  $('page').replaceChildren(el('h2', {}, 'Limits'), ...(S.limits ?? []).map((l) => el('div.limits', {}, el('div.item', {}, avatar(l.logo, l.label), el('div', {}, el('b', {}, l.label), el('span', {}, l.at ? `Checked ${ago(l.at) === 'now' ? 'now' : `${ago(l.at)} ago`}` : l.ask ? 'Not checked yet' : l.kind === 'codex' ? 'No numbers yet. They come with its next answer' : 'This agent shows no limits')), l.ask && ask(l)), l.list.map(bar))),
    el('p.dim', {}, '"Check now" opens the window /usage in an agent that does nothing, reads it, and closes it. codex writes its numbers into its log after each answer.'), el('button.opt.alt', { onclick: () => { openPage('me'); $('limitText').scrollIntoView({ block: 'center' }); } }, el('span', {}, 'Continue after a limit: settings')));
}

function mePage() {
  const c = S.config, stop = (e) => e.stopPropagation();
  const save = async (part) => { const r = await attempt(api('config', { ...S.config, ...part })); if (r) { S.config = r.config; for (const x of cards.values()) x.a && x.update(x.a); render(); } };
  const row = (label, small, control) => el('label.set', {}, el('span', {}, label, small && el('small', {}, small)), control);
  const sw = (k, label, small) => toggle(c[k], label, small, (v) => save({ [k]: v }));
  const sel = (value, options, fn) => el('select', { onchange: (e) => fn(e.target.value), onkeydown: stop }, options.map(([v, t]) => el('option', { value: v, selected: v === value }, t)));
  const num = (k) => el('input', { type: 'number', min: 1, value: c[k], onkeydown: stop, onchange: (e) => save({ [k]: +e.target.value }) });
  const txt = (k) => el('input', { type: 'text', value: c[k], onkeydown: stop, onchange: (e) => save({ [k]: e.target.value }) });
  const lines = (k, label, small) => el('div.set.col2', { id: k }, label, el('small', {}, small), el('textarea', { value: c[k].join('\n'), spellcheck: false, onkeydown: stop, onchange: (e) => save({ [k]: e.target.value.split('\n') }) }));
  const every = Object.entries(ACTIONS).map(([v, [, t]]) => [v, t]);
  const order = el('div'); const drawOrder = () => order.replaceChildren(...S.config.order.map((g, i, l) => { const move = (d) => { const o = [...l]; [o[i], o[i + d]] = [o[i + d], o[i]]; save({ order: o }).then(drawOrder); }; return el('div.set.ord', {}, `${i + 1}. ${GROUP_NAMES[g]}`, el('span', {}, el('button', { disabled: !i, onclick: () => move(-1), 'aria-label': 'Move up' }, '↑'), el('button', { disabled: i === l.length - 1, onclick: () => move(1), 'aria-label': 'Move down' }, '↓'))); })); drawOrder();
  let sure = 0; const renew = el('button.do', { onclick: async () => { if (Date.now() - sure > 4000) { sure = Date.now(); renew.textContent = 'Tap again'; setTimeout(() => (renew.textContent = 'New key'), 4000); return; } const r = await attempt(api('renew', {})); if (r) { localStorage.setItem('toktok-key', `mac.${r.key}`); location.reload(); } } }, 'New key');
  const perm = canNotify && Notification.permission;
  if (S.own) api('phone').then((r) => { const now = `${r.devices.length} ${r.state}`; if (now === S.phoneNow) return; S.phoneNow = now; S.phones = r.devices.length; S.phoneState = r.state; if (S.page?.name === 'me') drawPage(true); }).catch(() => {});
  $('page').replaceChildren(el('h2', {}, 'Settings'),
    ...(S.own ? [el('h4', {}, 'Your phone'), row('Use TokTok on my phone', S.phoneState === 'away' ? 'Closed, because this computer is in another network' : S.phones ? `${count(S.phones, 'phone')} with access` : 'In the same Wi-Fi, or over Tailscale', el('button.do', { onclick: openPhone }, S.phones ? 'Change' : 'Set up')), ...(S.awake ? [sw('awake', 'Keep this Mac awake', 'While a phone has access. Keep the lid open. Without the power cable, it stops at 20% battery')] : []), ...(S.demo ? [] : [row('Key', 'A new key ends the access of all phones and all other open pages', renew)])] : []),
    ...(canNotify ? [el('h4', {}, 'Notifications'), ...(perm === 'granted' ? [sw('notify', 'Mac notifications', 'When an agent needs you and you do not look at this page. Keep it open in a tab'), sw('notifyDone', 'Also when an agent finishes')] : [row('Mac notifications', perm === 'denied' ? 'Your browser blocks them. Change this in its settings for 127.0.0.1' : 'When an agent needs you and you do not look at this page', perm === 'default' ? el('button.do', { onclick: allowNotify }, 'Turn on') : '')])] : HOME ? [] : [el('h4', {}, 'This phone'), ...pushRows(row, toggle)]),
    el('h4', {}, 'Buttons'), ...[['heart', 'Heart'], ['doubleTap', 'Double tap'], ['comment', 'Comment'], ['save', 'Bookmark'], ['share', 'Share'], ['picture', 'Profile picture']].map(([k, t]) => row(t, '', sel(c.buttons[k], every, (v) => save({ buttons: { ...S.config.buttons, [k]: v } })))),
    row('Thumbs up sends', '', txt('thumbsText')), row('Continue sends', '', txt('continueText')), lines('savedReplies', 'Saved replies', 'One on each line. In Chat, one tap sends one'),
    el('h4', {}, 'Order of the feed'), order, row('Agents that wait', 'Which one comes first', sel(c.waitingFirst, [['oldest', 'Longest wait'], ['newest', 'Newest']], (v) => save({ waitingFirst: v }))),
    el('h4', {}, 'Rules'), sw('questionsInText', 'Questions in plain text', 'A last message with a question counts as waiting'), sw('banner', 'Banner', 'Tells you when another agent needs you'), sw('sound', 'Sound', 'One short sound when an agent waits, fails or is stuck'), sw('why', 'Reason on each card'), sw('caughtUp', 'Stop at the end', 'Off: the feed starts again'),
    row('Stuck after', 'Minutes without progress', num('stuckMinutes')), row('Snooze for', 'Minutes', num('snoozeMinutes')), sw('snoozeWakes', 'End the snooze early', 'When the agent needs you'),
    el('h4', {}, 'Limits'), row('Limits of your plans', 'How much is used, and when it starts again', el('button.do', { onclick: () => openPage('limits') }, 'Open')), sw('continueAfterLimit', 'Continue after a limit', 'When a limit ends, TokTok sends this message to each agent that waits for it'), el('label.set', { id: 'limitText' }, el('span', {}, 'The message'), txt('limitText')),
    el('h4', {}, 'GitHub'), sw('pullRequests', 'Pull requests and checks', 'On the card of each agent. TokTok asks GitHub with your program gh, each minute while somebody looks at TokTok. It never merges and never pushes'),
    el('h4', {}, 'Folders'), lines('hideFolders', 'Never show', 'One folder on each line'), lines('onlyFolders', 'Show only', 'Empty: show all'), lines('unsetEnv', 'Remove from new agents', 'Names of environment values, one on each line'));
}

/* ---------- the real terminal ---------- */
function fit() { const w = Math.min(innerWidth - 40, 1500), h = innerHeight - 40, z = Math.min(1.2, (innerHeight - 36) / 862); $('phone').style.setProperty('--fit', z); $('phone').style.setProperty('--k', Math.max(.5, Math.min(w / 862, h / 408) / z)); }
addEventListener('resize', () => { fit(); feed.scrollTop = [...feed.children].findIndex((c) => c.dataset.key === currentKey()) * feed.clientHeight; }); fit();

function openTerm(a) {
  closeSheet(); S.term = { key: a.key, big: false }; $('phone').classList.add('wide'); activate();
  const pre = el('pre', { tabIndex: 0 }), key = (n, t) => el('button', { onclick: () => attempt(api('key', { key: a.key, name: n })).then(tick) }, t);
  const line = el('input', { placeholder: 'Type into the real terminal', spellcheck: false, autocapitalize: 'off', onkeydown: async (e) => { e.stopPropagation(); if (e.key === 'Escape') return closeTerm(); if (e.key !== 'Enter' || e.isComposing) return; const t = line.value; line.value = ''; if (t) { if (!(await attempt(api('type', { key: a.key, text: t })))) { line.value = t; return; } await new Promise((r) => setTimeout(r, 200)); } await attempt(api('key', { key: a.key, name: 'enter' })); tick(); } });
  $('term').replaceChildren(pre, el('div.tbar', {}, el('button.back', { onclick: closeTerm }, 'Turn back'), el('span.t', {}, `${a.label}  ${a.title}`), line, key('up', '↑'), key('down', '↓'), key('enter', 'Enter'), key('tab', 'Tab'), key('esc', 'Esc'), el('button', { onclick: (e) => { S.term.big = !S.term.big; e.target.textContent = S.term.big ? 'Fit' : 'A+'; S.term.was = ''; tick(); } }, 'A+')));
  $('term').hidden = false;
  const mine = S.term;
  async function tick() {
    if (S.term !== mine) return; clearTimeout(mine.timer);
    try {
      const r = await api(`screen?key=${encodeURIComponent(a.key)}`), text = r.screen.replace(/\s+$/, '');
      if (S.term !== mine) return;
      if (text !== mine.was) { const low = !mine.was || pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40; mine.was = text; const room = pre.clientWidth || 750; pre.style.fontSize = `${mine.big ? 12 : Math.min(12, room / (r.cols * .6022))}px`; pre.textContent = text; if (low) pre.scrollTop = 1e9; }
    } catch (e) { toast(e.message); return closeTerm(); }
    mine.timer = setTimeout(tick, 600);
  }
  tick();
}
function closeTerm() { if (!S.term) return; clearTimeout(S.term.timer); S.term = null; $('term').hidden = true; $('phone').classList.remove('wide'); activate(); }

/* ---------- sound, banner, nav ---------- */
let audio;
addEventListener('pointerdown', () => { audio ||= new AudioContext(); audio.resume(); }, { capture: true });
addEventListener('keydown', () => { audio ||= new AudioContext(); audio.resume(); }, { capture: true });
function ding() {
  if (!audio || audio.state !== 'running') return;
  [[880, 0], [1318.5, .11]].forEach(([f, d]) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + d; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16, t + .012); g.gain.exponentialRampToValueAtTime(.0001, t + .42); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .45); });
}
let bannerTimer;
function banner(a) {
  const b = $('banner'); b.replaceChildren(avatar(a.logo, a.label), el('div', {}, el('b', {}, headline(a)), el('span', {}, a.menu?.command ? `Wants to run: ${a.menu.command}` : detail(a))));
  b.onclick = () => jump(a.key); b.hidden = true; void b.offsetWidth; b.hidden = false; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => (b.hidden = true), 7000);
}
function drawNav() {
  const n = S.agents.filter((a) => needs(a) && !a.snoozed).length, on = S.page?.name || 'home', stamp = `${n}${on}`; if (stamp === $('nav').stamp) return; $('nav').stamp = stamp;
  const b = (id, ico, label, fn, extra) => el(`button${on === id ? '.on' : ''}`, { onclick: fn }, icon(ico, 24), el('u', {}, label), extra);
  $('nav').replaceChildren(b('home', 'home', 'Home', closePage), b('projects', 'grid', 'Projects', () => openPage('projects')), el('button.plus', { onclick: () => openNew(S.byKey.get(currentKey())?.cwd), 'aria-label': 'New agent' }, '+'), b('inbox', 'box', 'Inbox', () => openPage('inbox'), n > 0 && el('span.badge', {}, String(n))), b('me', 'me', 'Settings', () => openPage('me')));
}
document.title = 'TokTok';
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (PHONE) S.link.cut?.(); return; } clearNotes(); cards.get(currentKey())?.see?.(); if (Date.now() - S.link.heard > 22000) S.link.cut?.(); });

/* ---------- live data ---------- */
function onData(snap) {
  S.loading = Boolean(snap.loading); S.errors = snap.errors; S.limits = snap.limits; S.copies = snap.copies ?? []; S.agents = snap.agents; S.byKey = new Map(S.agents.map((a) => [a.key, a]));
  const was = S.groups; S.groups = new Map(S.agents.map((a) => [a.key, a.group]));
  if (was && S.config?.notifyDone) for (const a of S.agents) if (a.group === 'done' && !a.snoozed && was.has(a.key) && was.get(a.key) !== 'done') notify(a);
  const waits = new Map(S.agents.filter((a) => needs(a) && !a.snoozed).map((a) => [a.key, mark(a)]));
  if (S.known && !snap.loading) {
    const fresh = [...waits].filter(([k]) => !S.known.has(k)).map(([k]) => S.byKey.get(k));
    if (fresh.length) { if (S.config?.sound) ding(); fresh.forEach(notify); const other = fresh.find((a) => a.key !== currentKey() || S.page || S.term); if (other && S.config?.banner) banner(other); }
  }
  if (!snap.loading) S.known = waits;
  const b = $('banner'); if (!b.hidden && !waits.size) b.hidden = true;
  document.title = waits.size ? `(${waits.size}) TokTok` : 'TokTok';
  render(); drawNav(); drawChat(); drawPage();
  if (S.want && !snap.loading) { const k = S.want; S.want = null; jump(k); }
  if (S.push?.on && S.badge !== waits.size) { S.badge = waits.size; navigator.setAppBadge?.(waits.size).catch(() => {}); }
  const err = (snap.errors || []).join(); if (err !== S.err) { S.err = err; if (err && S.agents.length) toast(snap.errors[0]); }
}
// Another part of TokTok sets the number on the icon while this page sleeps. And the computer must know that this phone, or another computer, still has a line.
addEventListener('visibilitychange', () => { S.badge = null; });
if (!HOME) setInterval(() => { if (!document.hidden && S.build && !S.gone) api('here', {}).catch(() => {}); }, 25000);
async function connect() {
  for (;;) {
    // In the pocket, a phone needs no live data. Then your computer also knows that it must send a message.
    if (PHONE && document.hidden) await new Promise((ok) => document.addEventListener('visibilitychange', ok, { once: true }));
    const end = await S.link.stream(() => {
      if (S.build && S.build !== S.link.build && !S.chat && !S.term) return location.reload();      // TokTok started again with new files
      S.build = S.link.build; clearTimeout(S.lost); S.lost = 0; if (S.gone) { S.gone = false; $('toast').hidden = true; }
    }, onData);
    if (end === 403) return locked();
    if (PHONE && document.hidden) continue;
    S.lost ||= setTimeout(() => { S.gone = true; toast(HOME ? 'TokTok stopped, so these cards are old. Start it again with: toktok' : FAR ? 'No line to your computer, so these cards are old. Is it awake, and is Tailscale on, on both?' : 'No line to your computer, so these cards are old. Is it awake, and in the same Wi-Fi?', true); }, 4000);
    await new Promise((r) => setTimeout(r, 1200));
  }
}
function locked() {
  localStorage.removeItem('toktok-key'); closeTerm(); closeSheet(); closePage(); $('screen').classList.add('locked'); $('toast').hidden = true; for (const c of cards.values()) c.stop(); cards.clear(); S.agents = [];      // no old text stays on a phone without access
  const say = (t, ...p) => feed.replaceChildren(el('section.card.end', {}, el('div.big', {}, t), p));
  if (HOME) say('Open TokTok from a terminal', el('p', {}, 'Run this command. It opens the page with your key.'), el('code.cmdline', {}, 'toktok')); else say('This phone has no access', el('p', {}, 'Run this command on your computer, and scan the code with the camera of the phone.'), el('code.cmdline', {}, 'toktok phone'));
}

/* ---------- notifications of the system ---------- */
const canNotify = HOME && 'Notification' in window;
function notify(a) {
  if (!canNotify || Notification.permission !== 'granted' || !S.config?.notify || (document.hasFocus() && !document.hidden)) return;
  const n = new Notification(headline(a), { body: `${a.folder}: ${detail(a)}`, tag: a.key, renotify: true, icon: '/icon-180.png', silent: Boolean(S.config.sound && audio?.state === 'running') });
  n.onclick = () => { window.focus(); n.close(); jump(a.key); };
}
async function allowNotify() {
  const p = await Notification.requestPermission();
  if (p === 'granted') { if (!S.config.notify) S.config = (await api('config', { ...S.config, notify: true })).config; new Notification('TokTok can reach you now', { body: 'Keep this page open in a tab. A click on a notification opens the card.', icon: '/icon-180.png' }); }
  else toast('The browser does not allow notifications. Change this in its settings for 127.0.0.1.');
  render(); drawPage(true);
}

/* ---------- notifications on a phone ---------- */
// The browser gives them only to a page with an encrypted address, and an iPhone gives them only to a page on the Home Screen.
const canPush = !HOME && isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
if (canPush) {
  navigator.serviceWorker.register('/sw.js').catch((e) => console.error(e.message));
  navigator.serviceWorker.addEventListener('message', (e) => { S.want = e.data.open; if (S.byKey.has(S.want)) { S.want = null; jump(e.data.open); } });
}
function clearNotes() { if (canPush) navigator.serviceWorker.getRegistration().then((r) => r?.getNotifications()).then((l) => l?.forEach((n) => n.close()), () => {}); }
// fresh: the message server refused the old address of this phone, so the browser must make a new one.
async function subscription(key, fresh = false) {
  const { pushManager } = await navigator.serviceWorker.ready, raw = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)), old = await pushManager.getSubscription();
  if (old && !fresh && String(new Uint8Array(old.options.applicationServerKey)) === String(raw)) return old;
  await old?.unsubscribe(); return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });      // no message without a visible notification
}
const testPush = () => api('push', { test: true }).catch(async (e) => { S.push = await api('push').catch(() => S.push); throw e; });
async function pushOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Your phone blocks notifications. Change this in the settings of the phone.');
  S.push = await api('push', { sub: await subscription((await api('push')).key, true) }); await testPush(); toast('You get a test message now');
}
// A browser can change its address for messages, so TokTok looks at each start.
async function startPush() {
  S.push = await api('push'); if (!canPush) return; clearNotes();
  if (S.push.on && Notification.permission === 'granted') { const sub = await subscription(S.push.key); if (sub.endpoint !== S.push.endpoint) S.push = await api('push', { sub, done: S.push.done }); }
  if (S.push.on || Notification.permission !== 'default' || (APPLE && !ICON) || localStorage.getItem('toktok-push')) return;
  localStorage.setItem('toktok-push', '1');
  openSheet('Notifications', false, el('div.form', {}, el('p', {}, 'Get a message when an agent needs you, also when this phone is locked.'), el('p.dim', {}, 'It goes through the server of Apple or Google. It is encrypted, so only this phone can read it.'),
    el('button.main', { onclick: () => { closeSheet(); attempt(pushOn()); } }, 'Turn on'), el('button.main.second', { onclick: closeSheet }, 'Not now')));
}
function pushRows(row, toggle) {
  const change = (job) => async () => { await attempt(job()); drawPage(true); }, off = (small) => [row('Notifications', small, '')];
  if (!isSecureContext && S.push?.secure === 'on') return off('This page has the old address. On your computer, open Settings, Your phone, and scan the new code');
  if (!isSecureContext) return off('A message when an agent needs you. Turn them on, on your computer: Settings, Your phone. They need Tailscale');
  if (APPLE && !ICON) return off('First tap Share, then "Add to Home Screen". Open TokTok from there, and come back to this page');
  if (!canPush) return off('This browser has no notifications');
  if (Notification.permission === 'denied') return off('Your phone blocks them. Change this in the settings of the phone');
  if (!S.push?.on) return [row('Notifications', 'A message when an agent needs you, also when this phone is locked', el('button.do', { onclick: change(pushOn) }, 'Turn on'))];
  const set = (b) => api('push', b).then((r) => (S.push = r));
  return [row('Notifications', 'You get a message when an agent waits for more than 10 seconds and TokTok is not open here', el('button.do', { onclick: change(() => set({ off: true })) }, 'Turn off')), toggle(S.push.done, 'Also when an agent finishes', '', (done) => attempt(set({ done }))),
    row('Test', '', el('button.do', { onclick: change(testPush) }, 'Send'))];
}

/* ---------- your phone ---------- */
async function openPhone() {
  const box = el('div.form.phonebox'), mine = {}; openSheet('Use TokTok on your phone', true, box); S.phoneSheet = mine;
  const here = () => S.phoneSheet === mine && !$('sheet').hidden, small = (...t) => el('p.dim', {}, t);
  const ago = (d) => `added ${new Date(d.added).toLocaleDateString()}`;
  const people = (r) => r.devices.length > 0 && el('div', {}, el('h5', {}, 'Phones with access'), r.devices.map((d) => el('div.device', {}, el('span', {}, d.name, el('small', {}, `${ago(d)}${d.push ? ', gets notifications' : ''}`)), el('button', { onclick: () => load({ remove: d.id }) }, 'Remove'))));
  const pickWay = (r, note) => box.replaceChildren(...[note && el('p', {}, note),
    r.tailscale && el('button.main', { onclick: () => load({ mode: 'tailscale', invite: true }) }, 'From any place, with Tailscale'), r.tailscale && small('Encrypted. Your phone needs the Tailscale app with the same account.', r.tailPhone === 'on' ? '' : ` ${r.tailHelp}`),
    el(`button.main${r.tailscale ? '.second' : ''}`, { onclick: () => load({ mode: 'wifi', invite: true }) }, 'Same Wi-Fi'), small('For home. Nothing to install. Your phone and this computer must use the same Wi-Fi. It is not encrypted: others in this Wi-Fi could read the text of your agents, and an attacker could take control. So use it only in a Wi-Fi that you trust. In another network, it closes by itself.'),
    !r.tailscale && small('To use TokTok from any place: install Tailscale on this computer and on your phone, with the same account. Then open this again.'), people(r)].filter(Boolean));
  // Two things leave this computer with notifications, so TokTok says it before.
  const explain = (r) => box.replaceChildren(el('div.big.m', {}, 'Notifications on your phone'), el('p', {}, 'Your phone gets a message when an agent needs you, also when it is locked. If you turn this on, two things leave this computer:'),
    el('ul', {}, el('li', {}, el('b', {}, 'Its name in Tailscale'), r.secureName ? `, ${r.secureName}. ` : '. ', 'An encrypted web address needs a certificate, and the names in all certificates are public. This stays so, also if you turn it off later.'),
      el('li', {}, el('b', {}, 'The messages. '), 'Each one has the name of the project and the question of the agent. It goes through the server of Apple or Google. It is encrypted, and only your phone can read it.')),
    el('button.main', { onclick: () => load({ secure: true }) }, 'Turn on'), el('button.main.second', { onclick: () => load({ invite: true }) }, 'Back'));
  async function load(ask) {
    const r = await (ask ? api('phone', ask) : api('phone')).catch((e) => { toast(e.message); return null; }); if (!here()) return; if (!r) return closeSheet();
    S.phones = r.devices.length; render();
    if (r.state === 'off') return pickWay(r);
    if (r.state === 'away') return pickWay(r, 'This computer is in another network now, so phone access over Wi-Fi is closed. How do you want to open it?');
    if (r.state === 'offline') return pickWay(r, r.mode === 'tailscale' ? 'Tailscale is off on this computer. Turn it on, and phone access opens again by itself.' : 'This computer has no network now.');
    if (r.secure === 'failed') return box.replaceChildren(el('div.big.m', {}, 'Notifications do not work yet'), el('p', {}, r.secureHelp), el('button.main', { onclick: () => load({ secure: true }) }, 'Try again'), el('button.main.second', { onclick: () => load({ secure: false, invite: true }) }, 'Use my phone without notifications'));
    if (r.secure === 'wait') { box.replaceChildren(el('p.status', {}, el('i'), 'Tailscale makes the certificate'), small('This can take one minute.')); await new Promise((ok) => setTimeout(ok, 1500)); return here() && load(); }
    if (!r.qr) return load({ invite: true });
    const safe = r.secure === 'on';
    const status = el('p.status', {}, el('i'), 'Waits for your phone'), n = r.qr.length, w = 210;
    box.replaceChildren(...[el('div.qr', {}, svg(w, w, [['path', { fill: '#000', 'shape-rendering': 'crispEdges', d: r.qr.flatMap((l, y) => [...l].map((b, x) => (b === '1' ? `M${(x * w) / n} ${(y * w) / n}h${w / n}v${w / n}h-${w / n}z` : ''))).join('') }]])),
      el('ol', {}, el('li', {}, r.mode === 'wifi' ? 'Connect your phone to the same Wi-Fi.' : 'Open the Tailscale app on your phone, and turn it on.'), el('li', {}, 'Point its camera at this code.'), el('li', {}, 'Tap the link.'), safe && el('li', {}, 'On an iPhone, tap Share, then "Add to Home Screen", and open TokTok from there.'), safe && el('li', {}, 'Turn on notifications.')), status,
      small('The code is for one phone, and works for 10 minutes. It can type into your terminals, so do not share it.', r.firewall ? ' The firewall of this Mac is on. If macOS asks about "node", allow it.' : ''), people(r), safe && r.devices.some((d) => !d.push) && small('A phone that you added before works as before. To get notifications on it, scan this code with it, and remove the old one.'), r.mode === 'tailscale' && el('button.main.second', { onclick: () => (safe ? load({ secure: false, invite: true }) : explain(r)) }, safe ? 'Turn off notifications on phones' : 'Get notifications on your phone'), safe && small('This also closes the encrypted address. Phones that use it must scan a new code then.'), r.mode === 'wifi' && r.tailscale && el('button.main.second', { onclick: () => load({ mode: 'tailscale', invite: true }) }, 'Change to any place, with Tailscale'), el('button.main.second', { onclick: () => load({ mode: 'off' }) }, 'Turn off phone access')].filter(Boolean));
    for (let i = 0; here() && status.isConnected; i++) {
      await new Promise((ok) => setTimeout(ok, 1500)); if (!here() || !status.isConnected) return;
      const p = await api('phone').catch(() => null), d = p?.devices.find((x) => x.id === r.invite);
      if (d) { S.phones++; render(); return box.replaceChildren(el('div.big.m.center', {}, `${d.name} is connected`), small('Tip: in the browser of the phone, tap Share, then "Add to Home Screen". Then TokTok opens like an app.', r.mode === 'tailscale' ? ' It works from any place while Tailscale is on, on both.' : '', p.awake === 'on' ? ' This Mac stays awake now. Keep its lid open.' : ''), el('button.main', { onclick: closeSheet }, 'Done'), el('button.main.second', { onclick: () => load({ invite: true }) }, 'Add another phone')); }
      if (i === 14 && r.mode === 'tailscale') status.replaceChildren(`Nothing yet. ${p?.tailHelp || 'TokTok does not answer.'}`);
      else if (i === 14) status.replaceChildren('Nothing yet. Do both use the same Wi-Fi, and not a guest network? Is a VPN on in the phone? If the phone asks for access to your local network, allow it.');
    }
  }
  load();
}
// The number of this computer in the Wi-Fi can change, but its name does not. So the phone moves to the name if it finds it.
async function settlePhone(nice) {
  // An icon on the Home Screen keeps its address: another one would open in a browser window.
  if (nice && location.origin !== nice && !(ICON && nice.startsWith('https'))) try { await fetch(`${nice}/api/hello`, { method: 'POST', mode: 'no-cors', signal: AbortSignal.timeout(2500) }); return location.replace(`${nice}/#k=${who}`); } catch { /* this phone does not find names */ }
  if (ICON || localStorage.getItem('toktok-tip')) return startPush();
  localStorage.setItem('toktok-tip', '1');
  openSheet('Keep TokTok on your phone', false, el('div.form', {}, el('ol', {}, el('li', {}, APPLE ? 'Tap the Share button. In newer iPhones, it is in the "..." menu of Safari.' : 'Open the menu of the browser.'), el('li', {}, 'Tap "Add to Home Screen".'), isSecureContext && el('li', {}, 'Open TokTok from there, and turn on notifications.')), el('p.dim', {}, 'Then TokTok opens like an app, with your key.'), el('button.main', { onclick: () => { closeSheet(); startPush().catch(() => {}); } }, 'OK')));
}

$('find').append(icon('find', 24)); $('find').onclick = () => openPage('inbox', true);
for (const b of document.querySelectorAll('.tabs [data-tab]')) b.onclick = () => { closePage(); setTab(b.dataset.tab); };
const clock = () => { $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); }; clock(); setInterval(clock, 5000);
navigator.getBattery?.().then((b) => { const d = () => $('battery').replaceChildren(svg(27, 13, [['rect', { x: .5, y: .5, width: 22, height: 12, rx: 3.5, fill: 'none', stroke: '#fff', opacity: .5 }], ['rect', { x: 2, y: 2, width: 19 * b.level, height: 9, rx: 2, fill: '#fff' }], ['rect', { x: 24, y: 4.5, width: 1.6, height: 4, rx: .8, fill: '#fff', opacity: .5 }]])); d(); b.onlevelchange = d; });
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.key === 'Escape') { S.term ? closeTerm() : !$('sheet').hidden ? closeSheet() : closePage(); return; }
  if (S.term || S.page || !$('sheet').hidden) return;
  const a = S.byKey.get(currentKey()), n = +e.key;
  if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); go(1); } else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); go(-1); }
  else if (!a) return;
  else if (n >= 1 && n <= 9) cards.get(a.key).ask.querySelectorAll('.opt')[n - 1]?.click();
  else if (e.key === 'c') { e.preventDefault(); openChat(a); } else if (e.key === 't') openTerm(a); else if (e.key === 'd') openChanges(a); else if (e.key === 'u') openPage('limits'); else if (e.key === 'l') act('heart', a, cards.get(a.key)); else if (e.key === 's') act('save', a, cards.get(a.key)); else if (e.key === 'x') cards.get(a.key).stopWork(); else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); cards.get(a.key).tap(e); }
});
async function begin() {
  if (!who) return locked();
  for (;;) try { const r = await api('config'); Object.assign(S, { config: r.config, kinds: r.kinds, own: r.own, phones: r.phones, awake: r.awake }); if (r.demo) { S.demo = true; $('demo').hidden = false; } drawNav(); connect(); if (!HOME) settlePhone(r.nice).catch((e) => console.error(e.message)); return; } catch (e) { if (e.code === 'key') return locked(); toast(e.message); await new Promise((r) => setTimeout(r, 2000)); }
}
begin();
