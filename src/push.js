// Sends a message to your phone when an agent needs you. This is Web Push (RFC 8291 and 8292), made with the crypto of Node only.
// The message goes through the server of Apple, Google or Mozilla. It is encrypted for your phone, so they cannot read it.
import { createCipheriv, createECDH, createHash, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';
import { Refused } from './collector.js';
import { SHOWN, buttons, detail, headline, needs } from '../public/words.js';

const HOUR = 3600, b64 = (t) => Buffer.from(String(t), 'base64url'), curve = 'prime256v1';
// Only these servers get a request, so a phone cannot make this computer call another address.
const SERVERS = /^(fcm\.googleapis\.com|[\w-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/;

export function newKeys() {
  const { x, y, d } = generateKeyPairSync('ec', { namedCurve: curve }).privateKey.export({ format: 'jwk' });
  return { x, y, d, open: Buffer.concat([Buffer.from([4]), b64(x), b64(y)]).toString('base64url') };
}

// Encrypts for one phone. The tests give the last value, to compare with the example of RFC 8291.
export function seal(text, { p256dh, auth }, { salt = randomBytes(16), secret } = {}) {
  const me = createECDH(curve); if (secret) me.setPrivateKey(secret); else me.generateKeys();
  const you = b64(p256dh), mine = me.getPublicKey(), derive = (key, salted, info, size) => Buffer.from(hkdfSync('sha256', key, salted, info, size));
  const key = derive(me.computeSecret(you), b64(auth), Buffer.concat([Buffer.from('WebPush: info\0'), you, mine]), 32), size = Buffer.alloc(4); size.writeUInt32BE(4096);
  const c = createCipheriv('aes-128-gcm', derive(key, salt, 'Content-Encoding: aes128gcm\0', 16), derive(key, salt, 'Content-Encoding: nonce\0', 12));
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, c.update(text), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
}

// Proves that the message comes from this TokTok, and from nobody else.
export function pass({ x, y, d, open }, endpoint, now = Date.now()) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * HOUR, sub: 'https://github.com/volkancirik/toktok' })}`;
  return `vapid t=${text}.${sign('sha256', text, { key: createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x, y, d }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${open}`;
}

// Takes only what TokTok needs from the answer of the browser.
export function address(sub) {
  let url; try { url = new URL(sub.endpoint); } catch { throw new Refused('The phone gave no address for messages.', 'push'); }
  if (url.protocol !== 'https:' || url.port || url.username || !SERVERS.test(url.hostname) || url.href.length > 1000) throw new Refused(`TokTok does not know the message server ${url.hostname.slice(0, 80)}.`, 'push');
  const { p256dh, auth } = sub.keys ?? {};
  try { if (b64(auth).length !== 16) throw new Error(); seal('', { p256dh, auth }); } catch { throw new Refused('The key of the phone is not correct.', 'push'); }
  return { endpoint: url.href, keys: { p256dh: String(p256dh), auth: String(auth) } };
}

// Returns the status of the message server, or 0 without a connection.
export async function post({ endpoint, keys }, vapid, message) {
  try {
    const r = await fetch(endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), body: seal(JSON.stringify(message), keys),
      headers: { Authorization: pass(vapid, endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(4 * HOUR), Urgency: 'high', Topic: createHash('sha256').update(message.key || 'toktok').digest('base64url').slice(0, 32) } });
    await r.body?.cancel(); return r.status;
  } catch { return 0; }
}

const mark = (a) => `${a.group}|${a.since}|${a.menu?.sig || ''}`, cut = (t, n) => { const l = [...String(t).replace(/\s+/g, ' ')]; return l.length > n ? `${l.slice(0, n - 1).join('')}…` : l.join(''); };

// Failed checks stay failed while the agent goes on with its work. One message for them is enough.
const failure = (a) => (a.state === 'checks' ? `${a.cwd}|${a.branch}|${a.since}` : null);

export class Push {
  // on(): do you want messages on phones at all? open(id): does this phone show TokTok now? wait: time for you to answer at the computer first.
  constructor({ auth, keys, on = () => true, open = () => false, send = post, wait = 10000, again = [5000, 30000] }) { Object.assign(this, { auth, keys, on, open, send, wait, again, waits: new Map(), agents: [], was: null, told: new Set(), near: new Set() }); }

  get wanted() { return this.on() && this.auth.devices.some((d) => d.push); }
  #device(id) { const d = this.auth.devices.find((x) => x.id === id); if (!d) throw new Refused('Open TokTok on your phone to do this.', 'push'); return d; }
  // approve: the Approve button in a notification. It is on until you turn it off on that phone.
  now(id) { const p = this.auth.devices.find((d) => d.id === id)?.push; return { key: this.keys().open, on: Boolean(p), done: Boolean(p?.done), approve: p?.approve !== false, endpoint: p?.endpoint ?? '' }; }

  set(id, { sub, done, approve, off }) {
    const d = this.#device(id);
    if (off) delete d.push; else { if (!sub && !d.push) throw new Refused('Notifications are off on this phone.', 'push'); d.push = { ...(sub ? address(sub) : d.push), done: Boolean(done ?? d.push?.done), ...((approve ?? d.push?.approve) === false && { approve: false }) }; }
    // A phone that scanned a second code is there two times, but it must get each message one time.
    if (d.push) for (const x of this.auth.devices) if (x !== d && x.push?.endpoint === d.push.endpoint) delete x.push;
    this.auth.save(); return this.now(id);
  }

  async test(id) {
    if (!this.on()) throw new Refused('Notifications on phones are off on your computer.', 'push');
    const d = this.#device(id); if (!d.push) throw new Refused('Notifications are off on this phone.', 'push');
    const status = await this.#deliver(d, { title: 'TokTok can reach you now', body: 'A tap on a message opens the card of the agent.', key: '', count: this.#count() });
    if (status < 200 || status > 299) throw new Refused(!status ? 'Your computer does not reach the message server.' : d.push ? `The message server refused the message (${status}).` : 'Your phone stopped the notifications. Turn them on again.', 'push');
  }

  // Gets each new state of the agents. What waits already when TokTok starts gives no message.
  look({ agents, blind, loading }) {
    if (loading || (!this.was && blind)) return;                                                // no terminal answered yet
    this.agents = agents; const was = this.was, finished = (a) => a.group === 'done' && (this.waits.get(a.key)?.mark === mark(a) || ![undefined, 'done'].includes(was?.get(a.key)));
    const now = new Map(agents.filter((a) => !a.snoozed && (needs(a) || finished(a))).map((a) => [a.key, a]));
    // A computer that goes away and comes back has the same questions as before. And what waits there when you see it for the first time gives no message.
    const from = new Set(agents.map((a) => a.computer?.id).filter(Boolean)), away = (k) => k.includes('.') && !from.has(k.split('.')[0]), first = (a) => a.computer && !this.near.has(a.computer.id);
    for (const [k, w] of this.waits) if (away(k)) continue; else if (!now.has(k) || mark(now.get(k)) !== w.mark) { clearTimeout(w.timer); this.waits.delete(k); }
    for (const [k, a] of now) if (!this.waits.has(k)) { const w = { mark: mark(a) }; this.waits.set(k, w); if (was && !first(a) && !this.told.has(failure(a))) this.#later(w, k, this.wait); }
    for (const id of from) this.near.add(id);
    this.was = new Map(agents.map((a) => [a.key, a.group]));
  }
  stop() { for (const w of this.waits.values()) clearTimeout(w.timer); }

  #count() { return this.agents.filter((a) => needs(a) && !a.snoozed).length; }
  #later(w, key, ms, tries = this.again, only = null) { w.timer = setTimeout(() => this.#tell(w, key, tries, only).catch((e) => console.error(e.message)), ms); w.timer.unref(); }
  async #tell(w, key, tries, only) {
    const a = this.agents.find((x) => x.key === key); if (!a || !this.on()) return;
    const all = (only ?? this.auth.devices).filter((d) => d.push && this.auth.devices.includes(d) && (needs(a) || d.push.done)), busy = all.filter((d) => this.open(d.id)), to = all.filter((d) => !busy.includes(d));
    const message = { title: cut(headline(a), 80), body: `${cut(a.folder, 40)}${a.computer ? ` on ${cut(a.computer.name, 30)}` : ''}: ${cut(detail(a), SHOWN + 20)}`, key, count: this.#count(), ask: needs(a) ? buttons(a.menu) : null };
    const failed = (await Promise.all(to.map(async (d) => { const s = await this.#deliver(d, message); return (!s || s === 429 || s > 499) && d; }))).filter(Boolean); if (failure(a) && to.length > failed.length) this.told.add(failure(a));
    // A phone that shows TokTok gets no message now. But it can lose its line, so TokTok looks at it again while the agent waits.
    const again = failed.length && tries.length; if ((again || busy.length) && this.waits.get(key) === w) this.#later(w, key, again ? tries[0] : this.wait, again ? tries.slice(1) : tries, [...(again ? failed : []), ...busy]);
  }
  // Each phone gets only the buttons that it allows. Without one, the message has none.
  async #deliver(d, { ask, ...message }) {
    const yes = d.push.approve === false ? -1 : ask?.yes ?? -1, p = d.push;
    if (ask && (yes >= 0 || ask.no >= 0)) message.ask = { sig: ask.sig, yes, no: ask.no };
    const status = await this.send(p, this.keys(), message);
    if ((status === 404 || status === 410) && d.push === p) { delete d.push; this.auth.save(); } else if (status < 200 || status > 299) console.error(`A message to ${d.name} failed: ${status || 'no connection'}`);
    return status;
  }
}
