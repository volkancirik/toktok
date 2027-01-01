// Your other computers that run TokTok. This one asks them for their agents, in the same way as a phone does, and shows all in one feed.
// What comes from another computer is text for the page and nothing more: it never becomes a command, a file or an address here.
import { lookup } from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import { BlockList, isIPv4 } from 'node:net';
import { hostname } from 'node:os';
import { Refused } from './collector.js';
import { rank } from './feed.js';
import { KINDS } from './kinds.js';
import { isTailnet } from './phone.js';
import { Link } from '../public/link.js';

const near = new BlockList(); for (const [ip, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10], ['127.0.0.0', 8]]) near.addSubnet(ip, bits);
const MOST = 30e6, GRACE = 60000, wrong = () => new Refused('This is not a link of TokTok. On the other computer, run "toktok computer" and copy the link that it shows.', 'link');
export const thisName = () => hostname().replace(/\.(local|lan|home)$/i, '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40) || 'Computer';

// Takes the link of "toktok computer". Only an address in your own network or in Tailscale is good, so the key cannot go to a place on the internet.
export function parse(text) {
  let url; try { url = new URL(String(text).trim()); } catch { throw wrong(); }
  // After the key, a link with http can have the fingerprint of the own certificate of TokTok (src/tls.js), for the apps. This computer does not use it.
  const who = /^#k=([0-9a-f]{8})\.([0-9a-f]{32})(&tls=[0-9a-f]{64})?$/.exec(url.hash), host = url.hostname;
  if (!who || !['http:', 'https:'].includes(url.protocol) || (who[3] && url.protocol !== 'http:') || url.username || url.password) throw wrong();
  if (!(isIPv4(host) ? near.check(host) : host === 'localhost' || (url.protocol === 'https:' && host.endsWith('.ts.net')))) throw new Refused('This address is not in your own network and not in Tailscale.', 'link');
  return { id: who[1], key: who[2], base: url.origin };
}

/* ---------- the form of what another computer sends ---------- */
// 'text' and 'number' are always there. With "?" they can be null. A list is always there, and an object can be null.
const lossOf = { count: 'number', lines: 'number', more: 'flag', files: [{ file: 'text', lines: 'number?', bytes: 'number' }] }, editOf = { file: 'text', add: ['text'], del: ['text'], plus: 'number', minus: 'number', gone: 'flag', patch: 'flag', size: 'number' };
const AGENT = {
  key: 'text', id: 'text?', kind: 'text', label: 'text', logo: 'text?', maker: 'text?', model: 'text?', tokens: 'number?', title: 'text', cwd: 'text', home: 'text', folder: 'text', copy: { path: 'text', task: 'text' }, group: 'text', state: 'text', since: 'number', why: 'text', facts: 'text', branch: 'text?',
  pull: { number: 'number', title: 'text', url: 'link', state: 'text', review: 'text?', conflict: 'flag', head: 'text?', fail: 'number', run: 'number', wait: 'number', pass: 'number', checks: [{ is: 'text', name: 'text', url: 'link' }] }, error: 'text?', limit: { until: 'number?', planned: 'flag', own: 'flag', note: 'text?' },
  menu: { kind: 'text', title: 'text', command: 'text?', part: 'flag', edit: editOf, sig: 'text', options: [{ label: 'text', note: 'text?', checked: 'flag?', free: 'flag?' }], loss: lossOf }, panel: { title: 'text', text: 'text', keys: ['text'] },
  needsTerminal: 'flag', replies: [{ label: 'text', key: 'text', say: 'text' }], pinned: 'flag', hearts: 'number', chats: 'number', turn: 'number', cols: 'number', rows: 'number', terminal: 'text', logError: 'text?', snoozed: 'flag',
};
const STEP = { edit: editOf, run: { cmd: 'text', out: ['text'], open: 'flag', ok: 'flag?', tests: { pass: 'number', fail: 'number' }, pic: 'text?', about: 'text?' }, image: { image: 'flag', about: 'text?' }, look: { what: 'text' }, user: { text: 'text', photo: 'flag' }, ask: { questions: [{ q: 'text' }] }, screen: { cmd: 'text', text: 'text' }, say: { text: 'text', raw: 'flag' } };
const JOB = { id: 'text', text: 'text', at: 'number', repeat: 'text?', after: 'text?', answer: 'flag', to: { key: 'text', label: 'text' }, start: { labels: ['text'], copy: 'flag' }, cwd: 'text', note: 'text?', over: 'flag', running: 'flag' };
const COPY = { path: 'text', from: 'text', branch: 'text', kind: 'text', label: 'text', logo: 'text?', task: 'text', title: 'text', at: 'number' };
const COST = { key: 'text', tokens: 'number', in: 'number', write: 'number', read: 'number', out: 'number', usd: 'number?', part: 'flag', silent: 'flag' };
const list = (v, n = 400) => (Array.isArray(v) ? v.slice(0, n) : []), isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export function like(form, v) {
  if (Array.isArray(form)) return list(v).map((x) => like(form[0], x)).filter((x) => x !== null);
  if (typeof form === 'object') return isObject(v) ? Object.fromEntries(Object.entries(form).map(([k, f]) => [k, like(f, v[k])])) : null;
  const none = form.endsWith('?') ? null : undefined, is = form.replace('?', '');
  if (is === 'text') return typeof v === 'string' ? v.slice(0, 100000) : none === null ? null : '';
  if (is === 'number') return Number.isFinite(v) ? Math.max(0, v) : none === null ? null : 0;
  if (is === 'link') return typeof v === 'string' && /^https:\/\//.test(v) ? v.slice(0, 2000) : null;
  return typeof v === 'boolean' ? v : none === null ? undefined : Boolean(v);
}
const GROUPS = ['waiting', 'trouble', 'done', 'working', 'idle'], logo = (v) => (/^[\w-]{1,40}$/.test(v ?? '') ? v : null);
const who = (x) => ({ label: KINDS[x.kind]?.label ?? (x.label.slice(0, 30) || 'agent'), logo: KINDS[x.kind] ? KINDS[x.kind].logo : null });

// One agent of another computer. Returns null for an agent that it got from a third one, so nothing goes around in a circle.
export function agent(raw, from) {
  const a = like(AGENT, raw); if (!a || raw.computer || !/^[\w-]{1,80}$/.test(a.key)) return null;
  const steps = list(raw.steps, 100).map((s) => { const kind = Object.hasOwn(STEP, s?.kind) ? s.kind : 'look'; return { ...like(STEP[kind], isObject(s) ? s : {}), kind, size: Math.max(1, like('number', s?.size)), t: Number.isFinite(s?.t) ? s.t : null, n: like('number', s?.n) }; });
  for (const s of steps) if (s.tests && !(s.tests.pass + s.tests.fail > 0)) s.tests = null;
  const m = a.menu; if (m) { m.context = Array.isArray(raw.menu.context) ? like(['text'], raw.menu.context) : null; if (!m.loss?.files.length) m.loss = null; }
  // A state that needs more than the card has, as from another version, becomes "idle". Else the page could not draw it.
  if ((a.state === 'limit' && !a.limit) || (a.state === 'checks' && !a.pull?.checks.length)) a.state = 'idle';
  return { ...a, ...who(a), maker: logo(a.maker), key: `${from.id}.${a.key}`, group: GROUPS.includes(a.group) ? a.group : 'idle', steps, turn: Math.max(0, Math.min(steps.length, a.turn)), computer: { id: from.id, name: from.name } };
}

/* ---------- the requests that may go to another computer ---------- */
const PASS = new Set(['GET /api/closed', 'GET /api/old', 'GET /api/screen', 'GET /api/changes', 'GET /api/files', 'GET /api/file', 'GET /api/commands', 'GET /api/apps', 'GET /api/cost', 'GET /api/points', 'GET /api/repo', 'GET /api/issues', 'GET /api/compare', 'GET /api/image', 'GET /api/picture',
  ...['panel', 'answer', 'say', 'heart', 'continue', 'calm', 'later', 'back', 'plan', 'unplan', 'limits', 'key', 'type', 'seen', 'pin', 'stop', 'snooze', 'focus', 'uncopy', 'start'].map((x) => `POST /api/${x}`)]);
// How long an answer may take, in seconds. A computer that sleeps must not get an old message when it wakes up, so most requests end soon.
const LONG = { start: 190, uncopy: 140, back: 130, limits: 70, cost: 70, points: 70, old: 45, issues: 35 };
const PICTURE = /^image\/(png|jpeg|webp|gif)$/, FAR = /^([0-9a-f]{8})\.([\w.-]{1,120})$/;

export class Computers extends EventEmitter {
  // here: the collector of this computer. auth: to know a link of this computer itself. wanted(): 'now' while somebody looks, 'slow' while a phone waits for messages, or nothing.
  constructor({ here, auth, all = [], save = () => {}, getConfig, wanted = () => 'now', wait = 15000, find = (name) => lookup(name, { family: 4 }).then((r) => r.address) }) {
    super(); Object.assign(this, { here, auth, save, getConfig, wanted, wait, find, need: 0 });
    this.all = all.filter((c) => isObject(c) && /^[0-9a-f]{8}$/.test(c.id)).map((c) => this.#make(c));
    here.on('change', () => this.#mix()); here.on('client', () => { for (const c of this.all) if (!c.refused) c.next = 0; this.look(); });
    this.timer = setInterval(() => this.look(), 5000); this.timer.unref(); this.#mix(false);
  }

  #make({ id, key, base, name }) {
    const link = new Link(`${id}.${key}`, base, { wait: this.wait, most: MOST, sure: true, with: { redirect: 'error', headers: { 'user-agent': `TokTok on ${encodeURIComponent(thisName())}` } } });
    return { id, key, base, name: String(name || 'Computer').slice(0, 40), link, ip: null, line: false, on: false, refused: false, snap: null, kinds: [], lost: 0, next: 0, fails: 0 };
  }
  #store() { this.save(this.all.map(({ id, key, base, name }) => ({ id, key, base, name }))); }

  /* ---------- one feed ---------- */
  #mix(tell = true) {
    const own = this.here.snapshot; if (!own) return;
    const far = this.all.filter((c) => c.snap), agents = far.flatMap((c) => c.snap.agents);
    this.snapshot = { ...own, computers: this.view() };
    if (far.length) Object.assign(this.snapshot, { agents: rank([...own.agents, ...agents], this.getConfig()), copies: [...(own.copies ?? []), ...far.flatMap((c) => c.snap.copies)], jobs: [...(own.jobs ?? []), ...far.flatMap((c) => c.snap.jobs)], errors: [...(own.errors ?? []), ...far.flatMap((c) => c.snap.errors)] });
    if (tell) this.emit('change', this.snapshot);
  }
  view() { return this.all.map((c) => ({ id: c.id, name: c.name, address: new URL(c.base).host, state: c.on || (c.snap && Date.now() - c.lost < GRACE) ? 'on' : c.refused ? 'refused' : c.fails ? 'off' : 'wait', kinds: c.kinds, agents: c.snap?.agents.length ?? 0 })); }

  // The number behind the address. The owner of a Tailscale name can open it for the internet, so TokTok looks where the name leads.
  async #find(c) {
    const { hostname: name } = new URL(c.base); if (isIPv4(name) || name === 'localhost') { c.ip = name; return; }
    const ip = await this.find(name).catch(() => null); if (!ip) throw new Refused(`TokTok cannot find ${name}. Is Tailscale on?`, 'away'); if (!isTailnet(ip)) throw new Refused('This address is not in Tailscale.', 'link'); c.ip = ip;
  }

  // News can come very often, and from many computers. The page gets them together, a few times each second, and the newest ones count.
  #news(c, raw) { c.news = raw; if (!this.rest) this.#join(); }
  #join() {
    const some = this.all.filter((c) => c.news); if (!some.length) return; for (const c of some) { const raw = c.news; c.news = null; try { this.#take(c, raw); } catch (e) { console.error(`${c.name}: ${e.message}`); c.link.cut?.(); } }
    this.rest = setTimeout(() => { this.rest = null; this.#join(); }, 400); this.rest.unref(); this.#mix();
  }
  #take(c, raw) {
    if (!isObject(raw) || raw.loading) return;                    // it has just started, and does not know its agents yet
    const mine = { id: c.id, name: c.name };
    c.snap = {
      agents: list(raw.agents, 200).map((a) => agent(a, c)).filter(Boolean), errors: list(raw.errors, 5).filter((e) => typeof e === 'string').map((e) => `${c.name}: ${e.slice(0, 300)}`),
      copies: list(raw.copies).map((x) => like(COPY, x)).filter(Boolean).map((x) => ({ ...x, ...who(x), computer: mine })),
      jobs: list(raw.jobs, 40).map((x) => like(JOB, x)).filter((j) => j && (j.to || j.start) && /^[\w-]{1,80}$/.test(j.id)).map((j) => ({ ...j, id: `${c.id}.${j.id}`, to: j.to && { ...j.to, key: `${c.id}.${j.to.key}` }, computer: mine })),
    };
  }

  /* ---------- the line to each computer ---------- */
  look(now = Date.now()) {
    const how = this.wanted(); if (how) this.need = now;
    for (const c of this.all) {
      // The other computer reads its agents fast only while somebody looks here.
      if (c.line && c.on && ((how && how !== c.how && (how === 'now' || now - (this.fast ?? 0) > GRACE)) || (!how && now - this.need > GRACE))) { c.again = Boolean(how); c.link.cut?.(); }
      if (!c.line && how && now >= c.next) this.#follow(c, how);
      if (!c.on && c.snap && now - c.lost > GRACE) { c.snap = null; this.#mix(); }
    }
    if (how === 'now') this.fast = now;
  }
  async #follow(c, how) {
    c.line = true; c.how = how; const was = this.view().find((x) => x.id === c.id)?.state; let opened = false;
    this.#kinds(c).catch(() => {});
    const code = await this.#find(c).then(() => c.link.stream(() => { opened = c.on = true; c.refused = false; c.fails = 0; }, (s) => this.#news(c, s), `stream?own=1${how === 'slow' ? '&slow=1' : ''}`), () => 0);
    c.news = c.ip = null; c.line = c.on = false; c.lost = Date.now(); if (!this.all.includes(c)) return;
    c.refused = code === 403; if (c.refused) c.snap = null; if (!opened) c.fails++;
    if (c.again) { c.again = false; c.next = 0; return this.look(); }
    c.next = Date.now() + (c.refused ? 300000 : opened ? 1000 : Math.min(30000, 1000 * 2 ** c.fails)); if (this.view().find((x) => x.id === c.id)?.state !== was) this.#mix();
    if (opened) setTimeout(() => this.look(), 1100).unref();
  }
  async #kinds(c) {
    const r = await this.#ask(c, 'config'), name = String(r.name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40);
    c.kinds = list(r.kinds, 30).filter((k) => Object.hasOwn(KINDS, k?.kind)).map(({ kind }) => ({ kind, label: KINDS[kind].label, logo: KINDS[kind].logo })); c.pulls = r.config?.pullRequests === true;
    if (name && name !== c.name) { c.name = name; if (this.all.includes(c)) this.#store(); } if (this.all.includes(c)) this.#mix();
  }

  forget() { for (const c of this.all) if (!c.refused) this.#call(c, 'apps/end', {}, 5000).catch(() => {}); }
  async #call(c, path, body, ms) { if (!c.ip) await this.#find(c); return c.link.whole(path, body, ms); }
  async #ask(c, path, body, ms = 15000) {
    let r, j; try { r = await this.#call(c, path, body, ms); } catch (e) { if (e instanceof Refused) throw e; if (e.code !== 'key') throw new Refused(`${c.name} does not answer.`, e.name === 'TimeoutError' ? 'slow' : 'away'); }
    try { j = JSON.parse(Buffer.from(r.data).toString('utf8')); } catch { j = null; }
    if (!r || (r.status === 403 && j?.code === 'key')) throw new Refused(`${c.name} does not let this computer in any more. Remove it here, and add it again.`, 'refused');
    if (r.status !== 200 || !isObject(j)) throw new Refused(typeof j?.error === 'string' ? j.error.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').slice(0, 500) : `${c.name} gave no answer that TokTok can read.`, typeof j?.code === 'string' ? j.code : undefined);
    return j;
  }

  /* ---------- add and remove ---------- */
  async add(text) {
    const c = this.#make({ ...parse(text), name: '' });
    if (this.auth.devices.some((d) => d.id === c.id) || this.auth.invites.has(c.id)) throw new Refused('This is the link of this computer. Run "toktok computer" on the other one.', 'link');
    if (this.all.length >= 10) throw new Refused('TokTok can show 10 other computers.', 'many');
    const r = await this.#ask(c, 'config').catch((e) => { throw e.code === 'refused' ? new Refused('This link does not work any more. It works one time, for 10 minutes. Make a new one on the other computer.', 'link') : e.code === 'away' || e.code === 'slow' ? new Refused(`The other computer does not answer at ${new URL(c.base).host}. Both must be in the same network, or in the same Tailscale.`, 'away') : e; });
    if (r.demo) throw new Refused('This is the link of a demo.', 'link');
    // A computer that you add again has a new key. The old entry goes away.
    const old = this.all.filter((x) => x.base === c.base); this.all = [...this.all.filter((x) => !old.includes(x)), c]; for (const x of old) { x.link.cut?.(); this.#ask(x, 'leave', {}, 5000).catch(() => {}); }
    this.#store(); await this.#kinds(c).catch(() => {}); this.#mix(); this.look(); return { computers: this.view() };
  }
  async remove(id) {
    const c = this.all.find((x) => x.id === id); if (!c) throw new Refused('TokTok does not know this computer.', 'gone');
    this.all = this.all.filter((x) => x !== c); this.#store(); this.#mix();
    // The other computer forgets the key too. If it is off, the key stays in its list until you remove it there.
    const told = await this.#ask(c, 'leave', {}, 5000).then(() => true, (e) => e.code === 'refused'); c.link.cut?.(); return { computers: this.view(), told };
  }
  stop() { clearInterval(this.timer); for (const c of this.all) c.link.cut?.(); this.all = []; }

  /* ---------- a request for an agent on another computer ---------- */
  // Returns the computer and the request in its own words, or nothing if the request is for this one.
  to(name, body, q) {
    const keys = [body.key, body.after, name === 'POST /api/unplan' ? body.id : null, q.get('key')].filter((k) => typeof k === 'string' && k), ids = keys.map((k) => FAR.exec(k)?.[1] ?? ''), named = body.computer ?? q.get('computer') ?? '';
    const all = new Set([...ids, ...(named || !ids.length ? [String(named)] : [])]); if (all.size > 1) throw new Refused('Both agents must be on the same computer.', 'far');
    const [id] = all; if (!id) return null;
    const c = this.all.find((x) => x.id === id); if (!c) throw new Refused('TokTok does not know this computer any more.', 'gone');
    if (!PASS.has(name)) throw new Refused('You can do this only on that computer.', 'far');
    const own = (k) => { const x = typeof k === 'string' ? FAR.exec(k)?.[2] ?? k : k; if (typeof x === 'string' && x.includes('.')) throw new Refused('This agent is on a third computer.', 'far'); return x; };
    const rest = { ...body }, query = new URLSearchParams(q); delete rest.computer; for (const k of ['computer', 'until']) query.delete(k);
    for (const k of ['key', 'after', ...(name === 'POST /api/unplan' ? ['id'] : [])]) if (k in rest) rest[k] = own(rest[k]);
    if (query.has('key')) query.set('key', own(query.get('key')));
    return { c, path: `${name.split('/api/')[1]}${query.size ? `?${query}` : ''}`, body: name.startsWith('POST') ? rest : null, name };
  }
  async pass({ c, path, body, name }) {
    const r = await this.#ask(c, path, body, (body?.photo || body?.file ? 90 : LONG[name.split('/').pop()] ?? 25) * 1000), far = (x) => (typeof x.key === 'string' && x.key ? { ...x, key: `${c.id}.${x.key}` } : x);
    if (name === 'GET /api/cost') return { agents: like([COST], r.agents).map(far) };
    const lists = { 'GET /api/old': 'list', 'GET /api/compare': 'copies' }[name]; if (lists) return { ...r, [lists]: list(r[lists]).filter(isObject).map(far) };
    // The page opens this address, so it must be the computer that you added.
    if (name === 'GET /api/apps') return { ...r, way: r.way === 'tailscale' ? 'tailscale' : 'no', apps: list(r.apps).filter(isObject).map((x) => ({ ...x, url: this.#same(c, x.url) ? x.url : null })) };
    return r;
  }
  #same(c, url) { try { const u = new URL(url); return ['http:', 'https:'].includes(u.protocol) && [c.ip, new URL(c.base).hostname].includes(u.hostname); } catch { return false; } }
  async picture({ c, path }) { const r = await this.#call(c, path, null, 30000).catch(() => null); if (r?.status !== 200 || !PICTURE.test(r.type)) throw new Refused('No image.', 'image'); return { mime: r.type, data: Buffer.from(r.data) }; }
}
