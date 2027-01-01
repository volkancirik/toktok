// A small web server. It can type into your terminals, so it answers only requests that are signed with a key.
import http from 'node:http';
import https from 'node:https';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refused } from './collector.js';
import { thisName } from './computers.js';
import { MIME } from './facts.js';
import { KINDS } from './kinds.js';
import { firewall, tailHelp } from './phone.js';
import { qr } from './qr.js';
import { both } from './tls.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const policy = (more = '') => `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'${more}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
const HEADERS = {
  'Content-Security-Policy': policy(),
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};
const installed = (bin) => (process.env.PATH || '').split(path.delimiter).some((d) => d && existsSync(path.join(d, bin)));
const pour = (file, res) => createReadStream(file).on('error', () => res.destroy()).pipe(res);
const end = (q) => Number(q.get('until')) || Infinity;
const isLocal = (ip) => /^(::1|127\.|::ffff:127\.)/.test(ip || '');

// The iPhone app asks under /api/v1/. These names and their answers stay the same for a long time, also when the page changes. docs/ios.md lists them.
export const API = 1;
export const V1 = ['POST /api/hello', 'GET /api/stream', 'GET /api/config', 'GET /api/image', 'GET /api/picture', 'GET /api/commands', 'POST /api/answer', 'POST /api/say', 'POST /api/continue',
  'POST /api/heart', 'POST /api/later', 'POST /api/snooze', 'POST /api/seen', 'POST /api/pin', 'POST /api/stop', 'GET /api/push', 'POST /api/push', 'POST /api/here'];

export function createServer({ apps = null, computers = null, collector, auth, getConfig, setConfig, port, phone = null, push = null, awake = null, quit = () => {}, build = '', demo = false, only = '', tls = null }) {
  // far: lines to other computers with TokTok. They get only the agents of this one. slow: they wait for messages, and nobody looks there now.
  const clients = new Map(), far = new Set(), slow = new Set(), sent = new WeakMap(), hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  // A phone that you removed loses its lines here, and the app doors that your other computers opened for it.
  const drop = (id) => { for (const [c, who] of clients) if (!id || who === id) c.destroy(); apps?.check(); computers?.forget(); };

  // A page that stopped reading connects again by itself.
  const tell = (to) => (snap) => { let m; for (const c of clients.keys()) if (far.has(c) === to) { if (c.writableLength > 8e6) c.destroy(); else c.write((m ??= news(snap))(c)); } };
  // An agent goes out again only if it changed since the last news on this line. So many agents cost little, also for a phone on a mobile network.
  function news(snap) {
    const all = snap.agents.map((a) => [a.key, JSON.stringify(a)]), rest = JSON.stringify({ ...snap, agents: undefined }), write = (list) => `data: {"agents":[${list.join()}]${rest === '{}' ? '' : ','}${rest.slice(1)}\n\n`; let full;
    return (c) => { const had = sent.get(c); if (had) sent.set(c, new Map(all)); return had?.size ? write(all.map(([key, text]) => (had.get(key) === text ? JSON.stringify({ key, same: true }) : text))) : (full ??= write(all.map(([, text]) => text))); };
  }
  collector.on('change', tell(true)); (computers ?? collector).on('change', tell(false));

  const api = {
    'GET /api/config': (b, q, own) => ({ name: thisName(), config: getConfig(), own, demo, only, awake: Boolean(awake), phones: auth.devices.length, nice: own ? null : phone?.nice(), kinds: Object.entries(KINDS).filter(([kind, k]) => k.Log && (installed(k.bin) || [...(collector.agents?.values() ?? [])].some((a) => a.kind === kind))).map(([kind, k]) => ({ kind, label: k.label, logo: k.logo })) }),
    'POST /api/config': (b) => { const c = setConfig(b); collector.publish(); collector.poll().catch(() => {}); return { config: c }; },
    'GET /api/closed': (b, q) => ({ sessions: collector.closed(folder(q.get('cwd'))) }),
    'GET /api/old': (b, q) => collector.search(q.get('q')),
    'GET /api/screen': (b, q) => collector.screen(q.get('key')),
    'GET /api/changes': (b, q) => collector.changes(q.get('key'), q.get('file')),
    'GET /api/files': (b, q) => collector.files(q.get('key'), q.get('dir')),
    'GET /api/file': (b, q) => collector.file(q.get('key'), q.get('name')),
    'GET /api/commands': (b, q) => collector.commands(q.get('key')),
    'POST /api/panel': (b) => collector.panel(b.key, b.name),
    // until: the end time of the request. A message can wait behind another one, and it must not go out after the page gave up.
    'POST /api/answer': (b, q) => collector.answer(b.key, b.sig, b.index, b.text, end(q)),
    'POST /api/say': (b, q) => collector.say(b.key, b.text, b.photo, null, b.file, end(q)),
    'POST /api/heart': (b, q) => { const c = getConfig(), what = b.double ? c.buttons.doubleTap : c.buttons.heart; return collector.heart(b.key, what === 'continue' ? c.continueText : what === 'thumbs' ? c.thumbsText : '', what === 'continue', end(q)); },
    'POST /api/continue': (b, q) => collector.say(b.key, getConfig().continueText, null, null, null, end(q)),
    'POST /api/calm': (b) => collector.calm(b.key),
    'POST /api/later': (b) => collector.later(b.key, b.on, b.now),
    // On this computer, the page opens the app directly. A phone gets a link that works one time, and only over Tailscale.
    'GET /api/apps': async (b, q, mine, id) => {
      const key = q.get('key'); if (demo) return { apps: collector.apps(key), way: 'demo' }; const { top, agents } = collector.place(key), all = await apps.list(top, agents), way = mine ? 'here' : apps.far ? 'tailscale' : 'no', out = [];
      for (const x of all) out.push({ port: x.port, title: x.title, program: x.program, url: way === 'here' ? `http://localhost:${x.port}/` : way === 'tailscale' ? await apps.link(id, top, x) : null }); return { apps: out, way };
    },
    'GET /api/cost': () => collector.cost(),
    'GET /api/points': (b, q) => collector.earlier(q.get('key'), q.get('id')),
    'POST /api/back': (b) => collector.back(b.key, b.id, b.mark),
    'POST /api/plan': (b) => collector.plan({ ...b, ...(b.key ? {} : { cwd: demo ? b.cwd : folder(b.cwd) }) }),
    'POST /api/unplan': (b) => collector.unplan(b.id, b.again === true),
    'POST /api/limits': (b) => collector.checkLimits(b.kind),
    'POST /api/key': (b, q) => collector.key(b.key, b.name, end(q)),
    'POST /api/type': (b, q) => collector.type(b.key, b.text, end(q)),
    'POST /api/seen': (b) => collector.seen(b.key),
    'POST /api/pin': (b) => collector.pin(b.key),
    'POST /api/stop': (b) => collector.stop(b.key),
    'POST /api/snooze': (b) => collector.snooze(b.key, b.off ? 0 : getConfig().snoozeMinutes),
    'POST /api/focus': (b) => collector.focus(b.key),
    'GET /api/push': (b, q, own, id) => ({ secure: phone?.secure ?? 'off', ...push?.now(id) }),
    'POST /api/here': () => {},
    'POST /api/push': (b, q, own, id) => (b.test ? push.test(id) : push.set(id, b)),
    'GET /api/repo': (b, q) => (demo ? { git: true, branch: 'main', commit: true, open: 2, first: 'npm install\ncp "$TOKTOK_FROM/.env" .' } : collector.about(folder(q.get('cwd')))),
    'GET /api/issues': (b, q) => collector.issues(demo ? '' : folder(q.get('cwd')), q.has('n') ? Number(q.get('n')) : 0),
    'GET /api/compare': (b, q) => collector.compare(q.get('task')),
    'POST /api/uncopy': (b) => collector.removeCopy(String(b.path), b.yes),
    'POST /api/start': (b) => (Array.isArray(b.kinds) && !demo ? collector.startAll({ kinds: b.kinds.map(String), cwd: folder(b.cwd), prompt: String(b.prompt ?? '').slice(0, 8000), copy: b.copy === true, first: b.first === undefined ? undefined : String(b.first) }) : collector.start({ kind: b.kind, cwd: folder(b.cwd), prompt: b.prompt && String(b.prompt).slice(0, 8000), resume: b.resume && String(b.resume).match(/^[\w-]{8,80}$/)?.[0] })),
  };
  // Another computer or a phone gives back its own key.
  api['POST /api/apps/end'] = (b, q, mine, id) => { apps?.forget(id); return { ok: true }; };
  api['POST /api/leave'] = (b, q, mine, id) => { if (id === 'mac') throw new Refused('This computer cannot leave itself.', 'own'); auth.remove(id); setTimeout(() => drop(id), 100); };
  // Only this machine itself may do these. A phone cannot let in another phone.
  const own = {
    'GET /api/phone': () => phoneNow(),
    'POST /api/phone': async (b) => {
      if (['off', 'auto', 'wifi', 'tailscale'].includes(b.mode)) try { await phone.set(b.mode); } catch (e) { throw new Refused(e.code === 'EADDRINUSE' ? `Another program uses port ${port} in your network.` : e.message, 'phone'); }
      if (typeof b.secure === 'boolean') await phone.setSecure(b.secure);
      if (b.remove) { auth.remove(b.remove); drop(b.remove); }
      const now = await phoneNow(); if (!b.invite || !phone.at) return now;
      const { id, key } = auth.invite(), at = phone.address(), url = `${at}/#k=${id}.${key}${tls && at.startsWith('http:') ? `&tls=${tls.sha256}` : ''}`;
      return { ...now, invite: id, url, qr: qr(url) };
    },
    'POST /api/computers': (b) => { if (!computers) throw new Refused(demo ? 'The demo cannot add a computer.' : 'TokTok shows only one folder now, so it shows no other computer.', 'off'); return b.remove ? computers.remove(String(b.remove)) : computers.add(b.link); },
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
    const origin = `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`, url = new URL(req.url, origin), v1 = url.pathname.startsWith('/api/v1/');
    // The signature covers the address that the app sent. Only the name of the job loses the version.
    if (v1) url.pathname = `/api${url.pathname.slice(7)}`;
    if (!url.pathname.startsWith('/api/')) return page(req, res, url, home, send);
    if (req.headers.origin && req.headers.origin !== origin) return send(403, { error: 'Wrong origin.' });
    if (v1 && !V1.includes(`${req.method} ${url.pathname}`)) return send(404, { error: 'Not found.' });
    if (url.pathname === '/api/hello') {
      if (req.method !== 'POST') return send(404, { error: 'Not found.' }); let t = ''; for await (const c of req) if ((t += c).length > 1000) return req.destroy();
      let b; try { b = JSON.parse(t); } catch { b = null; } return send(200, { ...auth.hello(b ?? {}), build, api: API });
    }

    const most = url.pathname === '/api/say' ? 14e6 : 200000;      // a message can carry a picture or a file
    // The signature covers the body, so TokTok must read it first. A few large ones at a time for each device, so that a stranger in your Wi-Fi can neither fill the memory nor stop your pictures.
    const parts = [], from = req.socket.remoteAddress; let size = 0, big = false, no = null;
    // A refusal waits for the end of the body, without keeping it. An answer in the middle can break the line, and then the phone cannot show why.
    try { for await (const c of req) {
      if ((size += c.length) > 2e7) return req.destroy(); if (no) continue; parts.push(c);
      if (size > most) no = [413, 'Too large.']; else if (size > 200000 && !big) { const n = heavy.get(from) ?? 0; if (n >= 3 || [...heavy.values()].reduce((x, y) => x + y, 0) >= 12) no = [503, 'TokTok gets too many files now. Try again.']; else { big = true; heavy.set(from, n + 1); } }
      if (no) parts.length = 0;
    } } finally { if (big) { const n = heavy.get(from) - 1; if (n) heavy.set(from, n); else heavy.delete(from); } }
    if (no) return send(no[0], { error: no[1] });
    const text = Buffer.concat(parts).toString('utf8'), who = auth.check(req.headers['x-toktok'], req.method, req.url, text, req.headers['user-agent']);
    if (!who.error) last.set(who.id, Date.now());
    if (who.error) return send(who.error === 'session' ? 401 : 403, { error: who.error === 'session' ? 'Say hello again.' : 'This key does not work any more.', code: who.error });
    // Each request says until when it is good. A computer that slept can find an old one when it wakes up, and must not type it now.
    if (Date.now() > (Number(url.searchParams.get('until')) || Infinity)) return send(401, { error: 'This request came too late, so TokTok did nothing.', code: 'late' });
    const mine = home && who.id === 'mac';

    if (url.pathname === '/api/stream') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' });
      const alone = url.searchParams.has('own'); if (url.searchParams.has('parts')) sent.set(res, new Map()); res.write(news((!alone && computers?.snapshot) || collector.snapshot || { agents: [], errors: [], loading: true })(res));
      clients.set(res, who.id); if (alone) far.add(res); if (url.searchParams.has('slow')) slow.add(res); collector.emit('client');
      const beat = setInterval(() => res.write(': beat\n\n'), 20000);
      return res.on('close', () => { clearInterval(beat); for (const x of [clients, far, slow]) x.delete(res); });
    }
    const name = `${req.method} ${url.pathname}`;
    if (computers && ['/api/image', '/api/picture'].includes(url.pathname)) try { const to = computers.to(name, {}, url.searchParams); if (to) { const { mime, data } = await computers.picture(to); res.writeHead(200, { ...HEADERS, 'Content-Type': mime }); return res.end(data); } } catch (e) { return send(404, { error: e.message }); }
    if (url.pathname === '/api/image') {
      const a = collector.agents.get(url.searchParams.get('key')), s = a?.steps[+url.searchParams.get('n') - (a.log?.dropped || 0)];
      if (s?.picFile && existsSync(s.picFile)) { res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(s.picFile).slice(1).toLowerCase()] || 'application/octet-stream' }); return pour(s.picFile, res); }
      if (!s?.image || !/^image\/(png|jpeg|webp|gif)$/.test(s.image.mime)) return send(404, { error: 'No image.' });
      res.writeHead(200, { ...HEADERS, 'Content-Type': s.image.mime }); return res.end(Buffer.from(s.image.data, 'base64'));
    }
    if (url.pathname === '/api/picture') {
      try { const { mime, data } = collector.picture(url.searchParams.get('key'), url.searchParams.get('name')); res.writeHead(200, { ...HEADERS, 'Content-Type': mime }); return res.end(data); } catch (e) { return send(409, { error: e.message, code: e.code }); }
    }
    const job = api[name] || (mine && phone && own[name]);
    if (!job) return send(own[name] ? 409 : 404, { error: own[name] ? 'You can change this only on the computer that runs TokTok.' : 'Not found.' });
    let body = {}; if (req.method === 'POST') try { body = JSON.parse(text || '{}'); } catch { return send(400, { error: 'Not JSON.' }); }
    if (!body || typeof body !== 'object') return send(400, { error: 'Not JSON.' });
    try { const to = computers?.to(name, body, url.searchParams); return send(200, (await (to ? computers.pass(to) : job(body, url.searchParams, mine, who.id))) ?? { ok: true }); }
    catch (e) { return send(e instanceof Refused ? 409 : 500, { error: e.message, code: e.code }); }
  }

  // The page itself holds no secret, so it needs no signature.
  function page(req, res, url, home, send) {
    if (req.method !== 'GET') return send(404, { error: 'Not found.' });
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC + path.sep) || !existsSync(file) || !statSync(file).isFile()) return send(404, { error: 'Not found.' });
    // A font never changes under its name, so a phone keeps it for a week.
    const nice = !home && phone?.nice(), head = { ...HEADERS, ...(nice && { 'Content-Security-Policy': policy(` ${nice}`) }), ...(file.endsWith('.woff2') && { 'Cache-Control': 'max-age=604800' }), 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' };
    res.writeHead(200, head);
    // A home screen icon opens the address of the page. This manifest would replace it with one that has no key. So a phone gets one without an address, and only where it can get notifications.
    if (file.endsWith('index.html') && !home) return res.end(readFileSync(file, 'utf8').replace(/<link rel="manifest"[^>]*>\n?/, req.socket.encrypted ? '<link rel="manifest" href="/phone.json">\n' : ''));
    pour(file, res);
  }

  // Lines stay open for a while, because a new one costs a phone in a weak Wi-Fi some time.
  const one = (cert) => (cert ? https : http).createServer({ keepAliveTimeout: 75000, ...cert }, (req, res) => handle(req, res).catch((e) => { if (!res.headersSent) { res.writeHead(500, HEADERS); } res.end(); console.error(e.message); }));
  // A port without a certificate of Tailscale speaks plain HTTP for the page, and TLS with the own certificate of TokTok for the apps.
  const make = (cert) => (cert || !tls ? one(cert) : both(one(), one({ cert: tls.cert, key: tls.key }), (ip) => isLocal(ip) || Boolean(phone?.allows(ip))));
  // open: somebody looks now. slow: only a computer that waits for messages. people: a page of a person, and not a line to another computer.
  return { make, open: (id) => (id ? [...clients.values()].includes(id) && Date.now() - (last.get(id) ?? 0) < 75000 : clients.size > slow.size), slow: () => slow.size > 0, people: () => clients.size > far.size };
}
