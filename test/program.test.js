import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Link } from '../public/link.js';

const bin = fileURLToPath(new URL('../bin/toktok.js', import.meta.url));
// PATH has no lsof here, so TokTok knows no folders, and then it reads no screen of yours.
const start = (home, ...args) => { const p = spawn(process.execPath, [bin, '--foreground', '--no-open', ...args], { env: { TOKTOK_HOME: home, HOME: home, PATH: home } }); p.text = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (p.text += d)); return p; };
const until = async (f, ms = 6000) => { for (const e = Date.now() + ms; Date.now() < e;) { if (f()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

test('--only is for one run: a change in Settings does not save it', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), port = await freePort(); writeFileSync(path.join(home, 'config.json'), JSON.stringify({ onlyFolders: ['/mine'] }));
  const p = start(home, '--only', '/other', '--port', String(port));
  try {
    assert.ok(await until(() => /TokTok runs at/.test(p.text)), p.text);
    const page = new Link(`mac.${readFileSync(path.join(home, 'token'), 'utf8')}`, `http://127.0.0.1:${port}`);
    const { config } = await page.json('config'); assert.deepEqual(config.onlyFolders, ['/other']);
    const after = await page.json('config', { ...config, sound: false, phone: 'wifi' });
    const saved = JSON.parse(readFileSync(path.join(home, 'config.json'), 'utf8'));
    assert.deepEqual([after.config.onlyFolders, saved.onlyFolders, saved.sound, saved.phone], [['/other'], ['/mine'], false, 'off']);
  } finally { p.kill(); }
});

test('a port that another program holds and never answers does not stop the start for ever', async () => {
  const s = net.createServer(() => {}); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const p = start(mkdtempSync(path.join(os.tmpdir(), 'toktok-')), '--port', String(s.address().port));
  try { assert.ok(await until(() => p.exitCode !== null)); assert.match(p.text, /Another program uses port/); } finally { p.kill(); s.close(); }
});

test('toktok starts in the background, prints no key, and stops', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), port = await freePort();
  const call = async (...a) => { const p = spawn(process.execPath, [bin, '--port', String(port), '--no-open', ...a], { env: { TOKTOK_HOME: home, HOME: home, PATH: home } }); let t = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (t += d)); await new Promise((ok) => p.on('close', ok)); return t; };
  try {
    const first = await call(); assert.match(first, /runs in the background/); assert.ok(!first.includes(readFileSync(path.join(home, 'token'), 'utf8')), 'an agent may read this text');
    assert.match(await call(), /runs already/); const status = await call('status'); assert.match(status, /Phone access: off/); assert.doesNotMatch(status, /Error/);
    assert.match(await call('--only', '/mine'), /TokTok runs in the background/, 'other folders: it starts again'); assert.match(await call('--only', '/mine'), /runs already/); assert.match(await call('--only'), /needs a value/);
  } finally { assert.match(await call('stop'), /TokTok stopped/); }
  assert.match(await call('status'), /does not run/);
});
