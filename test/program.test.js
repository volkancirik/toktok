import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/toktok.js', import.meta.url));
// PATH has no lsof here, so TokTok knows no folders, and then it reads no screen of yours.
const start = (home, ...args) => { const p = spawn(process.execPath, [bin, '--no-open', ...args], { env: { TOKTOK_HOME: home, HOME: home, PATH: home } }); p.text = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (p.text += d)); return p; };
const until = async (f, ms = 6000) => { for (const e = Date.now() + ms; Date.now() < e;) { if (f()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

test('--only is for one run: a change in Settings does not save it', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), port = await freePort(); writeFileSync(path.join(home, 'config.json'), JSON.stringify({ onlyFolders: ['/mine'] }));
  const p = start(home, '--only', '/other', '--port', String(port));
  try {
    assert.ok(await until(() => /TokTok: http/.test(p.text)), p.text);
    const key = p.text.match(/k=(\w+)/)[1], headers = { cookie: `toktok_${port}=${key}`, 'x-toktok': '1' };
    const call = (method, body) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, path: '/api/config', method, headers }, (x) => { let b = ''; x.on('data', (d) => (b += d)); x.on('end', () => ok(JSON.parse(b))); }); r.on('error', no); r.end(body && JSON.stringify(body)); });
    const { config } = await call('GET'); assert.deepEqual(config.onlyFolders, ['/other']);
    const after = await call('POST', { ...config, sound: false });
    const saved = JSON.parse(readFileSync(path.join(home, 'config.json'), 'utf8'));
    assert.deepEqual([after.config.onlyFolders, saved.onlyFolders, saved.sound], [['/other'], ['/mine'], false]);
  } finally { p.kill(); }
});

test('a port that another program holds and never answers does not stop the start for ever', async () => {
  const s = net.createServer(() => {}); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const p = start(mkdtempSync(path.join(os.tmpdir(), 'toktok-')), '--port', String(s.address().port));
  try { assert.ok(await until(() => p.exitCode !== null)); assert.match(p.text, /Another program uses port/); } finally { p.kill(); s.close(); }
});
