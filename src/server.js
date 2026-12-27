// A small web server. It can type into your terminals, so it answers only requests that are signed with a key.
import http from 'node:http';
import https from 'node:https';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refused } from './collector.js';
import { MIME } from './facts.js';
import { KINDS } from './kinds.js';
import { firewall, tailHelp } from './phone.js';
import { qr } from './qr.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const policy = (more = '') => `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'${more}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
const HEADERS = {
  'Content-Security-Policy': policy(),
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};
const installed = (bin) => (process.env.PATH || '').split(path.delimiter).some((d) => d && existsSync(path.join(d, bin)));
const pour = (file, res) => createReadStream(file).on('error', () => res.destroy()).pipe(res);
const isLocal = (ip) => /^(::1|127\.|::ffff:127\.)/.test(ip || '');

export function createServer({ collector, auth, getConfig, setConfig, port, phone = null, push = null, awake = null, quit = () => {}, build = '', demo = false, only = '' }) {
  const clients = new Map(), hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const drop = (id) => { for (const [c, who] of clients) if (!id || who === id) c.destroy(); };

  collector.on('change', (snap) => { const m = `data: ${JSON.stringify(snap)}\n\n`; for (const c of clients.keys()) if (c.writableLength > 8e6) c.destroy(); else c.write(m); });   // a page that stopped reading connects again by itself

  const api = {
    'GET /api/config': (b, q, own) => ({ config: getConfig(), own, demo, only, awake: Boolean(awake), phones: auth.devices.length, nice: own ? null : phone?.nice(), kinds: Object.entries(KINDS).filter(([kind, k]) => k.Log && (installed(k.bin) || [...(collector.agents?.values() ?? [])].some((a) => a.kind === kind))).map(([kind, k]) => ({ kind, label: k.label, logo: k.logo })) }),
    'POST /api/config': (b) => { const c = setConfig(b); collector.publish(); collector.poll().catch(() => {}); return { config: c }; },
    'GET /api/closed': (b, q) => ({ sessions: collector.closed(folder(q.get('cwd'))) }),
    'GET /api/screen': (b, q) => collector.screen(q.get('key')),
    'GET /api/changes': (b, q) => collector.changes(q.get('key'), q.get('file')),
    'GET /api/commands': (b, q) => collector.commands(q.get('key')),
    'POST /api/panel': (b) => collector.panel(b.key, b.name),
    'POST /api/answer': (b) => collector.answer(b.key, b.sig, b.index),
    'POST /api/say': (b) => collector.say(b.key, b.text, b.photo),
    'POST /api/heart': (b) => { const c = getConfig(), what = b.double ? c.buttons.doubleTap : c.buttons.heart; return collector.heart(b.key, what === 'continue' ? c.continueText : what === 'thumbs' ? c.thumbsText : '', what === 'continue'); },
    'POST /api/continue': (b) => collector.say(b.key, getConfig().continueText),
    'POST /api/calm': (b) => collector.calm(b.key),
    'POST /api/later': (b) => collector.later(b.key, b.on, b.now),
    'POST /api/limits': (b) => collector.checkLimits(b.kind),
    'POST /api/key': (b) => collector.key(b.key, b.name),
    'POST /api/type': (b) => collector.type(b.key, b.text),
    'POST /api/seen': (b) => collector.seen(b.key),
    'POST /api/pin': (b) => collector.pin(b.key),
    'POST /api/stop': (b) => collector.stop(b.key),
    'POST /api/snooze': (b) => collector.snooze(b.key, b.off ? 0 : getConfig().snoozeMinutes),
    'POST /api/focus': (b) => collector.focus(b.key),
    'GET /api/push': (b, q, own, id) => ({ secure: phone?.secure ?? 'off', ...push?.now(id) }),
    'POST /api/here': () => {},
    'POST /api/push': (b, q, own, id) => (b.test ? push.test(id) : push.set(id, b)),
    'GET /api/repo': (b, q) => (demo ? { git: true, branch: 'main', commit: true, open: 2 } : collector.about(folder(q.get('cwd')))),
    'GET /api/compare': (b, q) => collector.compare(q.get('task')),
    'POST /api/uncopy': (b) => collector.removeCopy(String(b.path), b.yes),
    'POST /api/start': (b) => (Array.isArray(b.kinds) && !demo ? collector.startAll({ kinds: b.kinds.map(String), cwd: folder(b.cwd), prompt: String(b.prompt ?? '').slice(0, 8000), copy: b.copy === true }) : collector.start({ kind: b.kind, cwd: folder(b.cwd), prompt: b.prompt && String(b.prompt).slice(0, 8000), resume: b.resume && String(b.resume).match(/^[\w-]{8,80}$/)?.[0] })),
  };
  // Only this machine itself may do these. A phone cannot let in another phone.
  const own = {
    'GET /api/phone': () => phoneNow(),
    'POST /api/phone': async (b) => {
      if (['off', 'auto', 'wifi', 'tailscale'].includes(b.mode)) try { await phone.set(b.mode); } catch (e) { throw new Refused(e.code === 'EADDRINUSE' ? `Another program uses port ${port} in your network.` : e.message, 'phone'); }
      if (typeof b.secure === 'boolean') await phone.setSecure(b.secure);
      if (b.remove) { auth.remove(b.remove); drop(b.remove); }
      const now = await phoneNow(); if (!b.invite || !phone.at) return now;
      const { id, key } = auth.invite(), url = `${phone.address()}/#k=${id}.${key}`;
      return { ...now, invite: id, url, qr: qr(url) };
    },
    'POST /api/renew': () => { if (demo) throw new Refused('The demo uses the key of TokTok. Change it there.', 'demo'); const key = auth.renew(); setTimeout(drop, 100); return { key }; },
    'POST /api/quit': () => { setTimeout(quit, 100); },
  };
  const phoneNow = async () => {
    const [ts, wall, up, name] = await Promise.all([phone.find.tailscale(), firewall(), awake?.check(), phone.find.tailName?.()]);
    const tail = ts ? await phone.find.tailPhone() : null;
    return { mode: getConfig().phone, state: phone.state, tailscale: Boolean(ts), tailPhone: tail, tailHelp: ts ? tailHelp(tail) : '', secure: phone.secure, secureHelp: phone.lockError, secureName: name ?? null, awake: up, firewall: wall, devices: auth.devices.map(({ id, name, added, last, push: p }) => ({ id, name, added, last, push: Boolean(p && push?.on()) })) };
  };

  function folder(cwd) {
    const p = path.resolve(String(cwd || '').replace(/^~(?=\/|$)/, process.env.HOME));
    if (!existsSync(p) || !statSync(p).isDirectory()) throw new Refused('This folder does not exist.', 'folder');
    return p;
  }

  const heavy = new Map();                                        // how many large bodies come in now, for each address
  // A phone that loses its network cannot say so. So its page says "here" again and again, and TokTok does not trust an old line.
  const last = new Map();
  async function handle(req, res) {
    const send = (code, body, extra = {}) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json', ...extra }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const ip = req.socket.remoteAddress, home = isLocal(ip) && hosts.includes(req.headers.host);
    // Three checks: who connects, which name the browser used (stops DNS tricks), and the signature.
    if (!isLocal(ip) && !phone?.allows(ip)) return req.socket.destroy();
    if (![...hosts, ...(phone?.hosts() ?? [])].includes(String(req.headers.host).toLowerCase())) return send(403, { error: 'Unknown host name.' });
    const origin = `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`, url = new URL(req.url, origin);
    if (!url.pathname.startsWith('/api/')) return page(req, res, url, home, send);
    if (req.headers.origin && req.headers.origin !== origin) return send(403, { error: 'Wrong origin.' });
    if (url.pathname === '/api/hello') return send(req.method === 'POST' ? 200 : 404, { session: auth.hello(), build });

    const most = url.pathname === '/api/say' ? 6e6 : 200000;       // a message can carry a picture
    // The signature covers the body, so TokTok must read it first. A few large ones at a time for each device, so that a stranger in your Wi-Fi can neither fill the memory nor stop your pictures.
    const parts = [], from = req.socket.remoteAddress; let size = 0, big = false, no = null;
    // A refusal waits for the end of the body, without keeping it. An answer in the middle can break the line, and then the phone cannot show why.
    try { for await (const c of req) {
      if ((size += c.length) > 2e7) return req.destroy(); if (no) continue; parts.push(c);
      if (size > most) no = [413, 'Too large.']; else if (size > 200000 && !big) { const n = heavy.get(from) ?? 0; if (n >= 3 || heavy.size >= 20) no = [503, 'TokTok gets too many pictures now. Try again.']; else { big = true; heavy.set(from, n + 1); } }
      if (no) parts.length = 0;
    } } finally { if (big) { const n = heavy.get(from) - 1; if (n) heavy.set(from, n); else heavy.delete(from); } }
    if (no) return send(no[0], { error: no[1] });
    const text = Buffer.concat(parts).toString('utf8'), who = auth.check(req.headers['x-toktok'], req.method, req.url, text, req.headers['user-agent']);
    if (!who.error) last.set(who.id, Date.now());
    if (who.error) return send(who.error === 'session' ? 401 : 403, { error: who.error === 'session' ? 'Say hello again.' : 'This key does not work any more.', code: who.error });
    const mine = home && who.id === 'mac';

    if (url.pathname === '/api/stream') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify(collector.snapshot || { agents: [], errors: [], loading: true })}\n\n`);
      clients.set(res, who.id); collector.emit('client');
      const beat = setInterval(() => res.write(': beat\n\n'), 20000);
      return res.on('close', () => { clearInterval(beat); clients.delete(res); });
    }
    if (url.pathname === '/api/image') {
      const a = collector.agents.get(url.searchParams.get('key')), s = a?.steps[+url.searchParams.get('n') - (a.log?.dropped || 0)];
      if (s?.picFile && existsSync(s.picFile)) { res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(s.picFile).slice(1).toLowerCase()] || 'application/octet-stream' }); return pour(s.picFile, res); }
      if (!s?.image || !/^image\/(png|jpeg|webp|gif)$/.test(s.image.mime)) return send(404, { error: 'No image.' });
      res.writeHead(200, { ...HEADERS, 'Content-Type': s.image.mime }); return res.end(Buffer.from(s.image.data, 'base64'));
    }
    const name = `${req.method} ${url.pathname}`, job = api[name] || (mine && phone && own[name]);
    if (!job) return send(own[name] ? 409 : 404, { error: own[name] ? 'You can change this only on the computer that runs TokTok.' : 'Not found.' });
    let body = {}; if (req.method === 'POST') try { body = JSON.parse(text || '{}'); } catch { return send(400, { error: 'Not JSON.' }); }
    try { return send(200, (await job(body, url.searchParams, mine, who.id)) ?? { ok: true }); }
    catch (e) { return send(e instanceof Refused ? 409 : 500, { error: e.message, code: e.code }); }
  }

  // The page itself holds no secret, so it needs no signature.
  function page(req, res, url, home, send) {
    if (req.method !== 'GET') return send(404, { error: 'Not found.' });
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC + path.sep) || !existsSync(file) || !statSync(file).isFile()) return send(404, { error: 'Not found.' });
    const nice = !home && phone?.nice(), head = { ...HEADERS, ...(nice && { 'Content-Security-Policy': policy(` ${nice}`) }), 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' };
    res.writeHead(200, head);
    // A home screen icon opens the address of the page. This manifest would replace it with one that has no key. So a phone gets one without an address, and only where it can get notifications.
    if (file.endsWith('index.html') && !home) return res.end(readFileSync(file, 'utf8').replace(/<link rel="manifest"[^>]*>\n?/, req.socket.encrypted ? '<link rel="manifest" href="/phone.json">\n' : ''));
    pour(file, res);
  }

  // Lines stay open for a while, because a new one costs a phone in a weak Wi-Fi some time.
  const make = (cert) => (cert ? https : http).createServer({ keepAliveTimeout: 75000, ...cert }, (req, res) => handle(req, res).catch((e) => { if (!res.headersSent) { res.writeHead(500, HEADERS); } res.end(); console.error(e.message); }));
  return { make, open: (id) => (id ? [...clients.values()].includes(id) && Date.now() - (last.get(id) ?? 0) < 75000 : clients.size > 0) };
}
