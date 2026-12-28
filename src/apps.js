// The running app of a project: a web server that listens on this computer, started in the folder of an agent.
// The computer opens it directly. A phone gets it through TokTok, only over Tailscale, and only with a link that works one time.
import { randomBytes } from 'node:crypto';
import { readlinkSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MIN = 60000, SHOWN = 10, MOST = 20, hex = () => randomBytes(24).toString('hex'), inside = (p, dir) => p === dir || p.startsWith(`${dir}/`);
const LOCAL = /^(127\.\d+\.\d+\.\d+|\[::1\]|\*|0\.0\.0\.0|\[::\])$/, STAY = /^(connection|keep-alive|proxy-.*|te|trailer|transfer-encoding|upgrade|host)$/i;
// "p1 n127.0.0.1:5173" lines of lsof. One program can listen on more than one address.
export function listening(text) {
  const out = []; let pid = 0, name = ''; for (const l of text.split('\n')) if (l[0] === 'p') pid = +l.slice(1); else if (l[0] === 'c') name = l.slice(1); else if (l[0] === 'n') {
    const m = l.slice(1).match(/^(.+):(\d+)$/); if (!m || !LOCAL.test(m[1])) continue; const port = +m[2], six = m[1] === '[::1]', x = out.find((y) => y.pid === pid && y.port === port);
    if (!x) out.push({ pid, name, port, host: six ? '::1' : '127.0.0.1' }); else if (!six) x.host = '127.0.0.1'; }
  return out;
}
// On Linux, lsof gives the name of the first thread, and Node 24 calls it "MainThread". The file of the program says more.
const program = (x) => { if (process.platform !== 'linux') return x.name; try { return path.basename(readlinkSync(`/proc/${x.pid}/exe`)).replace(/ \(deleted\)$/, '') || x.name; } catch { return x.name; } };
const words = (t) => t.replace(/&(amp|lt|gt|quot|#39);/g, (m, x) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[x])).replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80);
const title = (t) => { const i = t.search(/<title[\s>]/i), from = i < 0 ? -1 : t.indexOf('>', i); return from < 0 ? '' : words(t.slice(from + 1).split('<', 1)[0]); };
// Asks for the first page. Other programs listen too, such as a debugger or a database, and they are no app to look at. A slow one gets 2.5 seconds, and no more.
export const probe = ({ host, port }) => new Promise((ok) => {
  const r = http.get({ host, port, path: '/', headers: { Host: `localhost:${port}`, Accept: 'text/html' } }, (res) => {
    const html = /text\/html/.test(res.headers['content-type'] ?? ''), away = res.statusCode >= 300 && res.statusCode < 400; if ((!html && !away) || res.statusCode === 404) { res.destroy(); return ok(null); }
    let t = ''; const end = () => ok({ title: title(t) }); res.setEncoding('utf8'); res.on('data', (d) => { t += d; if (t.length > 60000 || /<\/title>/i.test(t.slice(-d.length - 8))) { res.destroy(); end(); } }); for (const x of ['end', 'error', 'close']) res.on(x, end);
  });
  const late = setTimeout(() => r.destroy(), 2500); r.on('close', () => clearTimeout(late)); r.on('error', () => ok(null));
});

const PAGE = (text) => `<!doctype html><meta name="viewport" content="width=device-width"><title>TokTok</title><body style="font:17px/25px system-ui;margin:40px 24px;background:#131416;color:#dad9d4">${text}`;
const cookies = (h) => String(h ?? '').split(/;\s*/).filter(Boolean);

export class Apps {
  // lsof(args): its text. allowed(folder): TokTok may show it. phone: the way in. known(id): this phone still has access.
  constructor({ lsof, allowed, phone = null, known = () => false, port = 0, own = [], ask = probe }) { Object.assign(this, { lsof, allowed, phone, known, port, own, ask, open: new Map(), passes: new Map() }); }

  // All servers in one folder. agents: the programs of the agents themselves, which are no apps.
  async #in(top, agents = []) {
    const all = listening(await this.lsof(['-nP', '-a', '-u', String(process.getuid()), '-iTCP', '-sTCP:LISTEN', '-Fpcn'])).filter((x) => x.pid !== process.pid && !agents.includes(x.pid) && !this.own.includes(x.port) && ![...this.open.values()].some((o) => o.own === x.port)); if (!all.length) return [];
    const text = await this.lsof(['-a', '-p', [...new Set(all.map((x) => x.pid))].join(','), '-d', 'cwd', '-Fn']), cwd = new Map(); let pid = 0; for (const l of text.split('\n')) if (l[0] === 'p') pid = +l.slice(1); else if (l[0] === 'n') cwd.set(pid, l.slice(1));
    // In the home folder of a person, only a program that started right there counts. If a program of another folder has the same port, TokTok cannot say who answers.
    const here = (x) => { const d = cwd.get(x.pid); return Boolean(d) && (['/', process.env.HOME].includes(top) ? d === top : inside(d, top)) && this.allowed(d); }; return all.filter((x) => here(x) && !all.some((y) => y.port === x.port && !here(y)));
  }
  async list(top, agents) {
    const all = await this.#in(top, agents), seen = new Set(), some = all.filter((x) => !seen.has(x.port) && seen.add(x.port)).slice(0, 20), pages = await Promise.all(some.map((x) => this.ask(x)));
    return some.flatMap((x, i) => (pages[i] ? [{ port: x.port, host: x.host, program: program(x), title: pages[i].title }] : [])).sort((a, b) => a.port - b.port).slice(0, SHOWN);
  }

  // The way for a phone: a door on the Tailscale address, with its own port. So the app has its own place in the browser, away from TokTok.
  get far() { return this.phone?.at?.mode === 'tailscale'; }
  // One after the other, so that a list with many apps cannot open two doors for one of them.
  link(...of) { return (this.busy = (this.busy ?? Promise.resolve()).catch(() => {}).then(() => this.#link(...of))); }
  async #link(id, top, app) {
    if (!this.far) throw new Error('This needs Tailscale.'); const { ip } = this.phone.at; this.check(); let o = [...this.open.values()].find((x) => x.app.port === app.port && x.top === top);
    if (!o) {
      // A door that nobody opened goes first, then the one that rests for the longest time.
      const weight = (x) => (x.lines.size ? 2 : x.ids.size ? 1 : 0); if (this.open.size >= MOST) this.#close([...this.open.values()].sort((a, b) => weight(a) - weight(b) || a.used - b.used)[0]);
      o = { app, top, ip, used: Date.now(), at: Date.now(), ids: new Map(), lines: new Map() }; o.server = http.createServer((q, s) => this.#pass(o, q, s)).on('upgrade', (q, s, head) => this.#line(o, q, s, head)); o.server.on('connection', (s) => { if (!this.#from(o, s)) s.destroy(); });
      for (let i = 0; ; i++) try { await new Promise((ok, no) => o.server.once('error', no).listen(this.port && this.port + 20 + i, ip, ok)); break; } catch (e) { if (e.code !== 'EADDRINUSE' || i > 2 * MOST) throw e; }
      o.own = o.server.address().port; o.name = `toktok_${o.own}`; this.open.set(o.own, o);
    }
    o.app = app; const now = Date.now(); for (const [k, v] of this.passes) if (v.until < now) this.passes.delete(k); const pass = hex(); this.passes.set(pass, { id, own: o.own, until: now + 10 * MIN }); if (this.passes.size > 200) this.passes.delete(this.passes.keys().next().value);
    return `http://${ip}:${o.own}/toktok-open?pass=${pass}`;
  }
  #from(o, s) { return this.far && this.phone.at.ip === o.ip && this.phone.allows(s.remoteAddress); }
  #close(o) { this.open.delete(o.own); o.server.close(); o.server.closeAllConnections(); for (const s of o.lines.keys()) s.destroy(); }
  // Runs from time to time, and when a phone goes: closes all doors if phone access ends, the lines of a phone that you removed, and a door that nobody used for an hour.
  check(now = Date.now()) {
    for (const o of this.open.values()) { for (const [s, id] of o.lines) if (!this.known(id)) s.destroy(); for (const [k, id] of o.ids) if (!this.known(id)) o.ids.delete(k); }
    for (const o of this.open.values()) if (!this.far || this.phone.at.ip !== o.ip || (now - o.used > 60 * MIN && !o.lines.size)) this.#close(o);
  }
  // Another computer removed a phone. The doors that it opened here close for all its phones, and they open again from TokTok.
  forget(id) { for (const [k, v] of this.passes) if (v.id === id) this.passes.delete(k); for (const o of this.open.values()) { for (const [s, x] of o.lines) if (x === id) s.destroy(); for (const [k, x] of o.ids) if (x === id) o.ids.delete(k); } }
  // An answer or a line that is open now, and the phone that has it.
  #hold(o, s, id) { o.lines.set(s, id); s.on('close', () => o.lines.delete(s)); }

  // Who asks, and is the app still the same? Returns the phone, or a reason.
  async #may(o, q) {
    const host = `${o.ip}:${o.own}`; if (q.headers.host !== host) return 'Unknown host name.'; if (q.headers.origin && q.headers.origin !== `http://${host}`) return 'Wrong origin.';
    const id = o.ids.get(cookies(q.headers.cookie).find((c) => c.startsWith(`${o.name}=`))?.slice(o.name.length + 1)); if (!id || !this.known(id)) return 'Open this app from TokTok.';
    // Another program can take the port after the app stops. So TokTok looks again who listens there.
    if (Date.now() - o.at > 2000) { o.looks ??= this.#in(o.top).then((l) => { o.there = l.some((x) => x.port === o.app.port); o.at = Date.now(); }, () => { o.there = false; }).finally(() => { o.looks = null; }); await o.looks; }
    if (o.there === false) return 'This app does not run any more.'; if (this.open.get(o.own) !== o || !this.known(id)) return 'Open this app from TokTok.';
    o.used = Date.now(); return { id };
  }
  #ask(o, q, more = {}) {
    const here = `http://${o.ip}:${o.own}`, there = `localhost:${o.app.port}`, headers = {}; for (const [k, v] of Object.entries(q.headers)) if (!STAY.test(k)) headers[k] = v;
    const own = cookies(q.headers.cookie).filter((c) => !/^toktok_/.test(c)); if (own.length) headers.cookie = own.join('; '); else delete headers.cookie;
    if (headers.origin) headers.origin = `http://${there}`; if (headers.referer) headers.referer = headers.referer.startsWith(here) ? `http://${there}${headers.referer.slice(here.length)}` : undefined; if (!headers.referer) delete headers.referer;
    return http.request({ host: o.app.host, port: o.app.port, method: q.method, path: q.url, headers: { ...headers, ...more, Host: there } });
  }
  // The app thinks that it is at localhost. Its answers must also work at this address.
  #back(o, h) {
    const out = {}; for (const [k, v] of Object.entries(h)) if (!STAY.test(k)) out[k] = v;
    if (out.location) out.location = String(out.location).replace(new RegExp(`^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\]):${o.app.port}(?=/|$)`), `http://${o.ip}:${o.own}`);
    if (out['set-cookie']) out['set-cookie'] = out['set-cookie'].filter((c) => !/^\s*toktok_/i.test(c)).map((c) => c.replace(/;\s*(domain=[^;]*|secure)(?=;|$)/gi, '')); return out;
  }
  async #pass(o, q, s) {
    const no = (code, text) => { if (s.headersSent) return s.destroy(); s.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); s.end(PAGE(text)); };
    try {
      if (!q.url.startsWith('/')) return no(400, 'This address is not right.');
      if (q.url.startsWith('/toktok-open?')) {
        if (q.method !== 'GET' || q.headers.host !== `${o.ip}:${o.own}`) return no(403, 'Unknown host name.'); const pass = new URLSearchParams(q.url.split('?')[1]).get('pass'), p = this.passes.get(pass); this.passes.delete(pass);
        if (!p || p.own !== o.own || p.until < Date.now() || !this.known(p.id)) { if (typeof await this.#may(o, q) === 'string') return no(403, 'This link worked one time already, or it is too old. Open the app from TokTok again.'); } else { const sign = hex(); o.ids.set(sign, p.id); if (o.ids.size > 50) o.ids.delete(o.ids.keys().next().value); s.setHeader('Set-Cookie', `${o.name}=${sign}; Path=/; HttpOnly; SameSite=Lax`); }
        s.writeHead(302, { Location: '/', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); return s.end();
      }
      const may = await this.#may(o, q); if (typeof may === 'string') return no(403, may); if (s.destroyed) return; this.#hold(o, s, may.id);
      const r = this.#ask(o, q); r.on('response', (a) => { a.on('error', () => s.destroy()); try { if (a.statusCode < 200) throw new Error('No status.'); s.writeHead(a.statusCode, this.#back(o, a.headers)); a.pipe(s); } catch { a.destroy(); no(502, 'The app gave an answer that TokTok cannot read.'); } }); r.on('error', () => { o.at = 0; no(502, 'The app does not answer. Does it still run?'); }); s.on('close', () => r.destroy()); q.on('error', () => r.destroy()); q.pipe(r);
    } catch { no(500, 'TokTok could not open the app.'); }
  }
  // An open line, for example for the quick update of a page after a change.
  async #line(o, q, s, head) {
    s.on('error', () => s.destroy()); const may = await this.#may(o, q).catch(() => ''); if (typeof may === 'string' || s.destroyed || !/^websocket$/i.test(q.headers.upgrade ?? '')) return s.destroy(); let r; try { r = this.#ask(o, q, { Connection: 'Upgrade', Upgrade: 'websocket' }); } catch { return s.destroy(); } this.#hold(o, s, may.id); s.on('close', () => r.destroy());
    r.on('error', () => s.destroy()); r.on('response', () => s.destroy());
    r.on('upgrade', (a, up, first) => { s.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries({ ...this.#back(o, a.headers), Connection: 'Upgrade', Upgrade: 'websocket' }).flatMap(([k, v]) => [v].flat().map((x) => `${k}: ${x}`)).join('\r\n')}\r\n\r\n`); if (first.length) s.write(first); if (head.length) up.write(head); up.on('error', () => s.destroy()); up.on('close', () => s.destroy()); s.on('close', () => up.destroy()); up.pipe(s); s.pipe(up); });
    r.end();
  }
}
