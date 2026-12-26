// Starts the demo of TokTok with its own empty settings, for the checks. Your own TokTok does not change.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const temp = (name) => mkdtempSync(path.join(os.tmpdir(), `toktok-${name}-`));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
export async function until(what, look, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const r = await look(); if (r) return r; }
  throw new Error(`This did not happen: ${what}`);
}
export async function demo() {
  const home = temp('home'), port = await freePort(), base = `http://127.0.0.1:${port}`; let text = '';
  const p = spawn(process.execPath, ['bin/toktok.js', '--demo', '--foreground', '--no-open', '--port', String(port)], { env: { ...process.env, TOKTOK_HOME: home } });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (text += d));
  await until('TokTok starts', () => { if (p.exitCode !== null) throw new Error(text); return /runs at/.test(text); });
  return { base, port, key: `mac.${readFileSync(path.join(home, 'token'), 'utf8').trim()}`, stop: () => p.kill(), text: () => text };
}
