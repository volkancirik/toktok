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

export class Link {
  constructor(who, base = '') { [this.id, this.key] = who.split('.'); this.base = base; this.n = 0; }

  #hello() { return (this.session ??= fetch(`${this.base}/api/hello`, { method: 'POST' }).then((r) => r.json()).then((r) => { this.build = r.build; return r.session; }).catch((e) => { this.session = null; throw e; })); }

  // Returns the plain answer of the server.
  async call(path, body, opts = {}) {
    for (let again = false; ; again = true) {
      const session = await this.#hello(), n = ++this.n, url = `/api/${path}`, method = body ? 'POST' : 'GET', text = body ? JSON.stringify(body) : '';
      const r = await fetch(this.base + url, { ...opts, method, headers: { 'x-toktok': [this.id, session, n, sign(this.key, session, n, method, url, text)].join(':') }, ...(body && { body: text }) });
      if (r.status !== 401 || again) return r;
      this.session = null;                                       // the server started again
    }
  }

  async json(path, body, ms = 30000) {
    const r = await this.call(path, body, { signal: AbortSignal.timeout(ms) }).catch(() => { throw new Error('TokTok does not answer.'); }), j = await r.json().catch(() => ({ error: 'No answer from TokTok.' }));
    if (!r.ok) throw Object.assign(new Error(j.error), { code: j.code });
    return j;
  }

  // Live data. A phone that slept can hold a dead line for a long time, so silence also ends it. Returns when the line ends.
  async stream(open, message) {
    const stop = new AbortController(); this.cut = () => stop.abort(); this.heard = Date.now();
    const watch = setInterval(() => { if (Date.now() - this.heard > 45000) stop.abort(); }, 5000);
    try {
      const r = await this.call('stream', null, { signal: stop.signal });
      if (!r.ok) return r.status;
      open(); const from = r.body.getReader(), text = new TextDecoder(); let rest = '';
      for (;;) {
        const { done, value } = await from.read(); if (done) return 0;
        this.heard = Date.now(); rest += text.decode(value, { stream: true });
        for (let i; (i = rest.indexOf('\n\n')) >= 0; rest = rest.slice(i + 2)) if (rest.startsWith('data: ')) message(JSON.parse(rest.slice(6, i)));
      }
    } catch { return 0; } finally { clearInterval(watch); }
  }
}
