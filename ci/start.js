// Starts the demo of TokTok with its own empty settings, for the checks. Your own TokTok does not change.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

// These folders go away at the end. A profile of Chrome alone needs 15 MB.
const made = []; process.on('exit', () => { for (const d of made) try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* a program still writes there */ } });
export const temp = (name, stays) => { const d = mkdtempSync(path.join(os.tmpdir(), `toktok-${name}-`)); if (!stays) made.push(d); return d; };
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
export async function until(what, look, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const r = await look(); if (r) return r; }
  throw new Error(`This did not happen: ${what}`);
}
// The browser would ask Google for an address for messages, so a check makes this part up. The page runs it before its own code.
export const fakePush = `{
    let sub = null; const text = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    Object.assign(PushManager.prototype, { getSubscription: async () => sub, subscribe: async (options) => {
      const { publicKey } = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), keys = { p256dh: text(await crypto.subtle.exportKey('raw', publicKey)), auth: text(new Uint8Array(16)) }, endpoint = 'https://fcm.googleapis.com/fcm/send/test';
      return (sub = { endpoint, options, unsubscribe: async () => (sub = null), toJSON: () => ({ endpoint, keys }) });
    } });
  }`;

export async function demo() {
  const home = temp('home'), port = await freePort(), base = `http://127.0.0.1:${port}`; let text = '';
  const p = spawn(process.execPath, ['bin/toktok.js', '--demo', '--foreground', '--no-open', '--port', String(port)], { env: { ...process.env, TOKTOK_HOME: home } });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (text += d));
  await until('TokTok starts', () => { if (p.exitCode !== null) throw new Error(text); return /runs at/.test(text); });
  return { base, port, key: `mac.${readFileSync(path.join(home, 'token'), 'utf8').trim()}`, stop: () => p.kill(), text: () => text };
}
