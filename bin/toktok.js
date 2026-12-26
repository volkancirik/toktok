#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Collector } from '../src/collector.js';
import { createServer, tailscaleIp } from '../src/server.js';
import { loadConfig, loadState, saveConfig, saveState, token } from '../src/config.js';

const args = process.argv.slice(2), has = (f) => args.includes(f), val = (f) => (has(f) ? args[args.indexOf(f) + 1] : undefined);

if (has('--help') || has('-h')) {
  console.log(`TokTok: a video feed for your coding agents. The one that needs you comes first.

  toktok                  start and open the page
  toktok --only <folder>  show only agents in this folder, for this run
  toktok --port <n>       use another port (default 4747)
  toktok --no-open        do not open the browser
  toktok install-skill    add the /toktok skill to the agents on this machine`);
  process.exit(0);
}

if (args[0] === 'install-skill') {
  const from = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skill'), home = os.homedir();
  for (const [name, dir, root = dir] of [['Claude Code', '.claude'], ['Codex', '.codex'], ['Cursor', '.cursor'], ['OpenCode', '.config/opencode'], ['Gemini', '.gemini'], ['Grok Build', '.grok'], ['Antigravity', '.gemini/antigravity-cli', '.gemini/config']]) {
    if (!existsSync(path.join(home, dir))) continue;
    const to = path.join(home, root, 'skills', 'toktok');
    mkdirSync(to, { recursive: true }); cpSync(from, to, { recursive: true });
    console.log(`${name}: ${to}`);
  }
  process.exit(0);
}

let config = loadConfig();
const port = Number(val('--port')) || config.port, only = val('--only'), key = token(), url = `http://127.0.0.1:${port}/?k=${key}`;
const openPage = () => { if (!has('--no-open')) execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], () => {}); };

// A second start only opens the page of the first one.
const running = await new Promise((res) => http.get({ host: '127.0.0.1', port, path: '/', timeout: 1500 }, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => res(b.includes('TokTok') ? 'toktok' : 'other')); }).on('timeout', function () { res('other'); this.destroy(); }).on('error', () => res(null)));
if (running === 'toktok') { console.log(`TokTok runs already: ${url}`); openPage(); process.exit(0); }
if (running) { console.error(`Another program uses port ${port}. Try: toktok --port ${port + 1}`); process.exit(1); }

const state = loadState();
let timer; const save = () => { clearTimeout(timer); timer = setTimeout(() => saveState(state), 300); };
const getConfig = () => (only ? { ...config, onlyFolders: [path.resolve(only)] } : config);
const collector = new Collector({ getConfig, state, save });

let phone = null;
async function setPhone(on) {
  config = saveConfig({ ...config, phone: on });
  if (!on) { phone?.close(); phone?.closeAllConnections(); phone = null; return null; }
  const ip = await tailscaleIp();
  if (!ip) { config = saveConfig({ ...config, phone: false }); return null; }
  if (!phone) { phone = web.make(); await new Promise((ok, no) => phone.once('error', no).listen(port, ip, ok)); web.addHost(ip); }
  return ip;
}
const web = createServer({ collector, token: key, port, getConfig, setPhone, setConfig: (c) => { config = saveConfig({ ...config, ...c, ...(only && { onlyFolders: config.onlyFolders }), phone: config.phone, port: config.port }); return getConfig(); } });
web.make().on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Another program uses port ${port}. Try: toktok --port ${port + 1}` : e.message); process.exit(1); }).listen(port, '127.0.0.1', () => { console.log(`TokTok: ${url}\nKeep this address private. It can type into your terminals. Stop with Ctrl+C.`); openPage(); });
if (config.phone) setPhone(true).catch((e) => console.error(`Phone access is off: ${e.message}`));

// Poll fast while a page is open, and slowly while no page is open.
let wake;
collector.on('client', () => wake?.());
for (;;) {
  const t = Date.now();
  try { await collector.poll(); if (process.env.TOKTOK_DEBUG && Date.now() - t > 600) console.error(`slow round: ${Date.now() - t} ms`); } catch (e) { console.error(e.message); }
  await new Promise((r) => { wake = r; setTimeout(r, web.clients.size ? Math.min(2000, Math.max(700, 3 * (Date.now() - t))) : 15000); });
}
