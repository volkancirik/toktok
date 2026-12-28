// Talks to the TokTok server. Each request is signed, so the key itself never travels.
// A page that comes over plain http gets no crypto from the browser, so SHA-256 is written out here.
const K = [], H = [];
for (let n = 2; K.length < 64; n++) {
  let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
  if (!prime) continue;
  if (H.length < 8) H.push((n ** .5 % 1 * 2 ** 32) | 0);
  K.push((n ** (1 / 3) % 1 * 2 ** 32) | 0);
}
const turn = (x, n) => (x >>> n) | (x << (32 - n));

export function sha256(data) {
  const size = data.length, all = new Uint8Array((size + 72) >> 6 << 6), view = new DataView(all.buffer), h = [...H], w = new Int32Array(64);
  all.set(data); all[size] = 128; view.setUint32(all.length - 8, Math.floor(size / 2 ** 29)); view.setUint32(all.length - 4, size << 3);
  for (let at = 0; at < all.length; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = view.getInt32(at + i * 4); continue; }
      const a = w[i - 15], b = w[i - 2];
      w[i] = w[i - 16] + (turn(a, 7) ^ turn(a, 18) ^ (a >>> 3)) + w[i - 7] + (turn(b, 17) ^ turn(b, 19) ^ (b >>> 10));
    }
    let [a, b, c, d, e, f, g, j] = h;
    for (let i = 0; i < 64; i++) {
      const x = (j + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, y = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      j = g; g = f; f = e; e = (d + x) | 0; d = c; c = b; b = a; a = (x + y) | 0;
    }
    [a, b, c, d, e, f, g, j].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
  }
  const out = new Uint8Array(32), v = new DataView(out.buffer); h.forEach((x, i) => v.setInt32(i * 4, x)); return out;
}

const bytes = (t) => new TextEncoder().encode(t), join = (a, b) => { const c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };
export function hmac(key, text) {
  let k = bytes(key); if (k.length > 64) k = sha256(k);
  const pad = (x) => { const p = new Uint8Array(64).fill(x); k.forEach((c, i) => { p[i] ^= c; }); return p; };
  return [...sha256(join(pad(0x5c), sha256(join(pad(0x36), bytes(text)))))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const sign = (key, session, n, method, path, body) => hmac(key, [session, n, method, path, body].join('\n'));

// The other side shows with this text that it has the same key. A request never starts with this word, so nobody can use the one for the other.
export const proof = (key, ask, session, now) => hmac(key, ['answer', ask, session, now].join('\n'));

// Ends after "ms" in any case. Node 22 can forget the signal of a request when it cleans its memory, so the signal alone is not enough.
async function within(ms, job) {
  const stop = new AbortController(); let timer; const late = new Promise((ok, no) => { timer = setTimeout(() => { const e = Object.assign(new Error('Too late.'), { name: 'TimeoutError' }); no(e); stop.abort(e); }, ms); });
  try { return await Promise.race([job(stop.signal), late]); } finally { clearTimeout(timer); }
}
// The server sends an agent again only if it changed. Else it sends the name alone, and the last card counts.
function joined(s, last) {
  if (!Array.isArray(s?.agents)) return s; s.agents = s.agents.map((a) => (a?.same === true ? last.get(a.key) : a)); if (s.agents.includes(undefined)) throw new Error('A card is missing.');
  last.clear(); for (const a of s.agents) if (a) last.set(a.key, a); return s;
}
// Reads a whole answer, and stops if it is too large.
async function read(r, most, signal) {
  const from = r.body?.getReader(), parts = []; let size = 0; if (!from) return new Uint8Array(); signal.addEventListener('abort', () => from.cancel().catch(() => {}));
  for (;;) { const { done, value } = await from.read(); if (done) break; if ((size += value.length) > most) { from.cancel().catch(() => {}); throw new Error('Too large.'); } parts.push(value); }
  const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all;
}

export class Link {
  // wait: how long the first word may take. most: the size of one message. with: more options for each request. sure: the other side must show that it has the key. Another computer sets them, a page does not.
  constructor(who, base = '', { wait = 30000, most = Infinity, with: more = {}, sure = false } = {}) { [this.id, this.key] = who.split('.'); Object.assign(this, { base, wait, most, more, sure, n: 0, ahead: null }); }

  // fresh: a new proof first. Another program can take the address of a computer that went away, so the proof counts only while the line holds, and words go out only after a new one.
  #hello(fresh) { if (fresh) this.session = null; return (this.session ??= this.#greet().catch((e) => { this.session = null; throw e; })); }
  #drop() { if (this.sure) this.session = null; }
  // Only the number of the key goes out here. So a stranger who has the old address of a computer learns nothing, and gets no request.
  async #greet() {
    const ask = this.sure ? [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('') : '';
    const r = await within(this.wait, async (signal) => JSON.parse(new TextDecoder().decode(await read(await fetch(`${this.base}/api/hello`, { ...this.more, headers: {}, method: 'POST', signal, ...(ask && { body: JSON.stringify({ id: this.id, ask }) }) }), 1e5, signal))));
    if (ask && !(/^[0-9a-f]{24}$/.test(r.session) && r.proof === proof(this.key, ask, r.session, r.now))) throw Object.assign(new Error('The other side does not know this key.'), { code: 'key' });
    this.build = r.build; this.ahead = Number.isFinite(r.now) ? r.now - Date.now() : null; return r.session;
  }

  // Returns the plain answer of the server. ms: the server must not start the job later than that. A computer that slept can find an old request when it wakes up.
  async call(path, body, opts = {}, ms = 0) {
    const from = Date.now();
    for (let again = false; ; again = true) {
      const session = await this.#hello(this.sure && Boolean(body) && !again), n = ++this.n, end = body && ms && this.ahead !== null ? `${path.includes('?') ? '&' : '?'}until=${Math.round(from + ms + this.ahead)}` : '', url = `/api/${path}${end}`, method = body ? 'POST' : 'GET', text = body ? JSON.stringify(body) : '';
      const r = await fetch(this.base + url, { ...this.more, ...opts, method, headers: { ...this.more.headers, 'x-toktok': [this.id, session, n, sign(this.key, session, n, method, url, text)].join(':') }, ...(body && { body: text }) }).catch((e) => { this.#drop(); throw e; });
      if (r.status !== 401 || again) return r;
      this.session = null;                                       // the server started again, or its clock changed
    }
  }

  async json(path, body, ms = 30000) {
    const r = await this.call(path, body, { signal: AbortSignal.timeout(ms) }, ms).catch(() => { throw new Error(body ? 'TokTok does not answer. Look at the agent before you send this again.' : 'TokTok does not answer.'); }), j = await r.json().catch(() => ({ error: 'No answer from TokTok.' }));
    if (!r.ok) throw Object.assign(new Error(j.error), { code: j.code });
    return j;
  }

  // The answer as bytes, for another computer. A large answer stops, so that it cannot fill the memory.
  whole(path, body, ms) { return within(ms, async (signal) => { const r = await this.call(path, body, { signal }, ms); return { status: r.status, type: r.headers.get('content-type') ?? '', data: await read(r, this.most, signal) }; }); }

  // Live data. A phone that slept can hold a dead line for a long time, so silence also ends it. Returns when the line ends.
  async stream(open, message, path = 'stream') {
    const stop = new AbortController(), last = new Map(), ended = new Promise((ok, no) => { stop.signal.addEventListener('abort', () => no(new Error('The line ended.'))); }); this.cut = () => stop.abort(); this.heard = Date.now();
    const watch = setInterval(() => { if (Date.now() - this.heard > 45000) stop.abort(); }, 5000);
    try {
      const r = await Promise.race([this.call(`${path}${path.includes('?') ? '&' : '?'}parts=1`, null, { signal: stop.signal }), ended]);
      if (!r.ok) return r.status;
      open(); const from = r.body.getReader(), text = new TextDecoder(); let rest = ''; stop.signal.addEventListener('abort', () => from.cancel().catch(() => {}));
      for (;;) {
        const { done, value } = await from.read(); if (done) return 0;
        this.heard = Date.now(); rest += text.decode(value, { stream: true });
        for (let i; (i = rest.indexOf('\n\n')) >= 0; rest = rest.slice(i + 2)) if (rest.startsWith('data: ')) message(joined(JSON.parse(rest.slice(6, i)), last));
        if (rest.length > this.most) return 0;
      }
    } catch (e) { return e.code === 'key' ? 403 : 0; } finally { clearInterval(watch); stop.abort(); this.#drop(); }
  }
}
