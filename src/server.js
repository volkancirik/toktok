// A small web server. It can type into your terminals, so it lets in only a browser that holds the secret key.
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refused } from './collector.js';
import { MIME } from './facts.js';
import { KINDS } from './kinds.js';
import { qr } from './qr.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const installed = (bin) => (process.env.PATH || '').split(path.delimiter).some((d) => d && existsSync(path.join(d, bin)));
const pour = (file, res) => createReadStream(file).on('error', () => res.destroy()).pipe(res);
const isLocal = (ip) => /^(::1|127\.|::ffff:127\.)/.test(ip || '');
const isTailnet = (ip) => { const m = String(ip || '').replace('::ffff:', '').match(/^100\.(\d+)\./); return Boolean(m && +m[1] >= 64 && +m[1] <= 127); };

export function tailscaleIp() {
  const tryOne = (bin) => new Promise((res) => execFile(bin, ['ip', '-4'], { timeout: 3000 }, (e, out) => res(e ? null : out.trim().split('\n')[0] || null)));
  return ['tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'].reduce(async (p, b) => (await p) || tryOne(b), null);
}

export function createServer({ collector, token, getConfig, setConfig, setPhone, port }) {
  const clients = new Set();
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const addHost = (ip) => hosts.add(`${ip}:${port}`);

  collector.on('change', (snap) => { const m = `data: ${JSON.stringify(snap)}\n\n`; for (const c of clients) if (c.writableLength > 8e6) c.destroy(); else c.write(m); });   // a page that stopped reading connects again by itself

  const api = {
    'GET /api/config': () => ({ config: getConfig(), kinds: Object.entries(KINDS).filter(([kind, k]) => k.Log && (installed(k.bin) || [...(collector.agents?.values() ?? [])].some((a) => a.kind === kind))).map(([kind, k]) => ({ kind, label: k.label, logo: k.logo })) }),
    'POST /api/config': (b) => { const c = setConfig(b); collector.publish(); collector.poll().catch(() => {}); return { config: c }; },
    'GET /api/closed': (b, q) => ({ sessions: collector.closed(folder(q.get('cwd'))) }),
    'GET /api/screen': (b, q) => collector.screen(q.get('key')),
    'POST /api/answer': (b) => collector.answer(b.key, b.sig, b.index),
    'POST /api/say': (b) => collector.say(b.key, b.text),
    'POST /api/heart': (b) => { const c = getConfig(), what = b.double ? c.buttons.doubleTap : c.buttons.heart; return collector.heart(b.key, what === 'continue' ? c.continueText : what === 'thumbs' ? c.thumbsText : '', what === 'continue'); },
    'POST /api/continue': (b) => collector.say(b.key, getConfig().continueText),
    'POST /api/key': (b) => collector.key(b.key, b.name),
    'POST /api/type': (b) => collector.type(b.key, b.text),
    'POST /api/seen': (b) => collector.seen(b.key),
    'POST /api/pin': (b) => collector.pin(b.key),
    'POST /api/snooze': (b) => collector.snooze(b.key, b.off ? 0 : getConfig().snoozeMinutes),
    'POST /api/focus': (b) => collector.focus(b.key),
    'POST /api/start': (b) => collector.start({ kind: b.kind, cwd: folder(b.cwd), prompt: b.prompt && String(b.prompt).slice(0, 8000), resume: b.resume && String(b.resume).match(/^[\w-]{8,80}$/)?.[0] }),
    'POST /api/phone': async (b, q, req) => {
      if (!isLocal(req.socket.remoteAddress)) throw new Refused('Change this on the Mac itself.', 'local');
      const ip = await setPhone(Boolean(b.on));
      if (!ip) return { on: false, error: b.on ? 'Tailscale is not running on this machine.' : null };
      addHost(ip);
      const url = `http://${ip}:${port}/?k=${token}`;
      return { on: true, ip, qr: qr(url) };
    },
  };

  function folder(cwd) {
    const p = path.resolve(String(cwd || '').replace(/^~(?=\/|$)/, process.env.HOME));
    if (!existsSync(p) || !statSync(p).isDirectory()) throw new Refused('This folder does not exist.', 'folder');
    return p;
  }

  async function handle(req, res) {
    const send = (code, body, extra = {}) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json', ...extra }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const ip = req.socket.remoteAddress;
    // Three checks: who connects, which name the browser used (stops DNS tricks), and the key.
    if (!isLocal(ip) && !(getConfig().phone && isTailnet(ip))) return req.socket.destroy();
    if (!hosts.has(req.headers.host)) return send(403, { error: 'Unknown host name.' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/' && url.searchParams.has('k')) {
      if (!same(url.searchParams.get('k'), token)) return send(403, { error: 'Wrong key.' });
      return send(302, '', { Location: '/', 'Set-Cookie': `toktok_${port}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
    }
    const cookie = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`toktok_${port}=`))?.split('=')[1] || '';
    if (!same(cookie, token)) return send(403, '<!doctype html><meta charset="utf-8"><title>TokTok</title><body style="font:16px system-ui;padding:40px">Start TokTok with <code>toktok</code> in a terminal. It opens this page with your key.', { 'Content-Type': 'text/html; charset=utf-8' });

    if (url.pathname === '/api/stream') {
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify(collector.snapshot || { agents: [], errors: [], loading: true })}\n\n`);
      clients.add(res); collector.emit('client');
      const beat = setInterval(() => res.write(': beat\n\n'), 20000);
      return req.on('close', () => { clearInterval(beat); clients.delete(res); });
    }
    if (url.pathname === '/api/image') {
      const a = collector.agents.get(url.searchParams.get('key')), s = a?.steps[+url.searchParams.get('n') - (a.log?.dropped || 0)];
      if (s?.picFile && existsSync(s.picFile)) { res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(s.picFile).slice(1).toLowerCase()] || 'application/octet-stream' }); return pour(s.picFile, res); }
      if (!s?.image || !/^image\/(png|jpeg|webp|gif)$/.test(s.image.mime)) return send(404, { error: 'No image.' });
      res.writeHead(200, { ...HEADERS, 'Content-Type': s.image.mime }); return res.end(Buffer.from(s.image.data, 'base64'));
    }
    const job = api[`${req.method} ${url.pathname}`];
    if (job) {
      let body = {};
      if (req.method === 'POST') {
        // A page on another site cannot set this header without our permission, and we never give it.
        if (req.headers['x-toktok'] !== '1') return send(403, { error: 'Missing header.' });
        if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return send(403, { error: 'Wrong origin.' });
        const parts = []; let size = 0; for await (const c of req) { parts.push(c); if ((size += c.length) > 200000) return send(413, { error: 'Too large.' }); }
        try { body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { return send(400, { error: 'Not JSON.' }); }
      }
      try { return send(200, (await job(body, url.searchParams, req)) ?? { ok: true }); }
      catch (e) { return send(e instanceof Refused ? 409 : 500, { error: e.message, code: e.code }); }
    }
    if (req.method !== 'GET') return send(404, { error: 'Not found.' });
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC + path.sep) || !existsSync(file) || !statSync(file).isFile()) return send(404, { error: 'Not found.' });
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    pour(file, res);
  }

  const make = () => http.createServer((req, res) => handle(req, res).catch((e) => { if (!res.headersSent) { res.writeHead(500, HEADERS); } res.end(); console.error(e.message); }));
  return { make, clients, addHost };
}
