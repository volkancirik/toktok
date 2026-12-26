// The part of TokTok that keeps running: the server and the loop that reads the agents.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Auth } from './auth.js';
import { Awake } from './awake.js';
import { Collector } from './collector.js';
import { clean, loadConfig, loadDevices, loadState, saveConfig, saveDevices, saveState, saveToken, token } from './config.js';
import { Demo } from './demo.js';
import { Phone } from './phone.js';
import { createServer } from './server.js';

const ROOT = path.join(fileURLToPath(new URL('.', import.meta.url)), '..');
// Changes with each new version of the files, so that a new "toktok" can replace an old one that still runs.
export function build() {
  const time = (d) => Math.max(...readdirSync(d, { withFileTypes: true }).map((f) => (f.isDirectory() ? time(path.join(d, f.name)) : statSync(path.join(d, f.name)).mtimeMs)));
  return `${JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version}-${Math.round(Math.max(...['bin', 'src', 'public'].map((d) => time(path.join(ROOT, d)))))}`;
}

export async function serve({ port, only, demo }) {
  let config = demo ? clean({ sound: false }) : loadConfig(), timer;
  const keep = (c) => (config = demo ? clean(c) : saveConfig(c)), state = loadState(), save = () => { clearTimeout(timer); timer = setTimeout(() => saveState(state), 300); };
  const getConfig = () => (only ? { ...config, onlyFolders: [path.resolve(only)] } : config);
  const collector = demo ? new Demo({ getConfig }) : new Collector({ getConfig, state, save });
  const auth = new Auth({ key: token(), devices: demo ? [] : loadDevices(), save: (key) => { if (demo) return; if (key) saveToken(key); saveDevices(auth.devices); } });
  const quit = () => { if (!demo) saveState(state); process.exit(0); };
  const phone = new Phone({ make: () => web.make(), port, getConfig: () => config, setConfig: (c) => keep({ ...config, ...c }) });
  // A short loss of the network must not let the Mac sleep: then the phone could never come back.
  const awake = process.platform === 'darwin' ? new Awake({ wanted: () => config.awake && auth.devices.length > 0 && ['on', 'offline'].includes(phone.state) }) : null;
  // The Settings page cannot change these: a phone could use it to keep itself in.
  const setConfig = (c) => { keep({ ...config, ...c, ...(only && { onlyFolders: config.onlyFolders }), phone: config.phone, phoneNet: config.phoneNet, port: config.port }); return getConfig(); };
  const web = createServer({ collector, auth, port, getConfig, setConfig, phone, awake, quit, demo, only: only ? path.resolve(only) : '', build: build() });

  await new Promise((ok, no) => web.make().once('error', no).listen(port, '127.0.0.1', ok));
  process.on('SIGTERM', quit); process.on('SIGINT', quit);
  const look = () => phone.check().then(() => awake?.check()); look(); setInterval(look, 15000);
  if (demo) return;

  // Poll fast while a page is open, and slowly while no page is open.
  let wake; collector.on('client', () => wake?.());
  (async () => {
    for (;;) {
      const t = Date.now();
      try { await collector.poll(); if (process.env.TOKTOK_DEBUG && Date.now() - t > 600) console.error(`slow round: ${Date.now() - t} ms`); } catch (e) { console.error(e.message); }
      await new Promise((r) => { wake = r; setTimeout(r, web.clients.size ? Math.min(2000, Math.max(700, 3 * (Date.now() - t))) : 15000); });
    }
  })();
}
