// The part of TokTok that keeps running: the server and the loop that reads the agents.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Apps } from './apps.js';
import { Auth } from './auth.js';
import { Awake } from './awake.js';
import { Collector, lsof } from './collector.js';
import { clearFiles, clearNotes, clearPhotos } from './photos.js';
import { Computers } from './computers.js';
import { clean, loadComputers, loadConfig, loadDevices, loadPush, loadState, loadTls, saveComputers, saveConfig, saveDevices, savePush, saveState, saveTls, saveToken, token } from './config.js';
import { Demo } from './demo.js';
import { Phone } from './phone.js';
import { newKeys, Push } from './push.js';
import { createServer } from './server.js';
import { makeCert, ownCert } from './tls.js';

const ROOT = path.join(fileURLToPath(new URL('.', import.meta.url)), '..');
// Changes with each new version of the files, so that a new "toktok" can replace an old one that still runs.
export function build() {
  const time = (d) => Math.max(...readdirSync(d, { withFileTypes: true }).map((f) => (f.isDirectory() ? time(path.join(d, f.name)) : statSync(path.join(d, f.name)).mtimeMs)));
  return `${JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version}-${Math.round(Math.max(...['bin', 'src', 'public'].map((d) => time(path.join(ROOT, d)))))}`;
}

export async function serve({ port, only, demo, find, ...more }) {
  let config = demo ? clean({ sound: false }) : loadConfig(), timer;
  const keep = (c) => (config = demo ? clean(c) : saveConfig(c)), state = loadState(), save = () => { clearTimeout(timer); timer = setTimeout(() => saveState(state), 300); };
  const getConfig = () => (only ? { ...config, onlyFolders: [path.resolve(only)] } : config);
  const collector = demo ? new Demo({ getConfig }) : new Collector({ getConfig, state, save });
  const auth = new Auth({ key: token(), devices: demo ? [] : loadDevices(), save: (key) => { if (demo) return; if (key) saveToken(key); saveDevices(auth.devices); } });
  const quit = () => { if (!demo) saveState(state); process.exit(0); };
  const tls = demo ? makeCert() : ownCert({ load: loadTls, save: saveTls });
  const phone = new Phone({ ...(find && { find }), make: (cert) => web.make(cert), port, getConfig: () => config, setConfig: (c) => keep({ ...config, ...c }), fingerprint: tls.sha256 });
  let mine; const keys = () => (mine ??= (!demo && loadPush()) || (demo ? newKeys() : savePush(newKeys())));
  collector.watched = () => web.open() || web.slow() || push.wanted;
  // With "--only", TokTok shows one folder and nothing else.
  const computers = demo || only ? null : new Computers({ here: collector, auth, all: loadComputers(), save: saveComputers, getConfig, wanted: () => (web?.people() ? 'now' : push.wanted ? 'slow' : null) });
  const push = new Push({ auth, keys, on: () => config.phoneSecure && config.phone === 'tailscale', open: (id) => web.open(id), ...more }); (computers ?? collector).on('change', (s) => push.look(s)); if (collector.snapshot) push.look(collector.snapshot);
  // A short loss of the network must not let the Mac sleep: then the phone could never come back.
  const awake = process.platform === 'darwin' ? new Awake({ wanted: () => config.awake && (collector.waits || (auth.devices.length > 0 && ['on', 'offline'].includes(phone.state))) }) : null;
  // The Settings page cannot change these: a phone could use it to keep itself in.
  const setConfig = (c) => { keep({ ...config, ...c, ...(only && { onlyFolders: config.onlyFolders }), phone: config.phone, phoneNet: config.phoneNet, phoneSecure: config.phoneSecure, port: config.port }); return getConfig(); };
  const apps = demo ? null : new Apps({ lsof, allowed: (d) => collector.may(d), phone, known: (id) => auth.devices.some((d) => d.id === id), port }); phone.moved = () => apps?.check();
  const web = createServer({ apps, computers, collector, auth, port, getConfig, setConfig, phone, push, awake, quit, demo, only: only ? path.resolve(only) : '', build: build(), tls });

  await new Promise((ok, no) => web.make().once('error', no).listen(port, '127.0.0.1', ok));
  process.on('SIGTERM', quit); process.on('SIGINT', quit);
  const look = () => phone.check().then(() => { awake?.check(); apps?.check(); }); look(); setInterval(look, 15000);
  const tidy = () => { clearPhotos(); clearFiles(); if (clearNotes(state.photos)) save(); collector.points.tidy().catch((e) => console.error(e.message)); }; if (!demo) { tidy(); setInterval(tidy, 86400000); }
  if (demo) return;

  // Poll fast while a page is open, less often while a phone waits for messages, and else slowly.
  let wake; collector.on('client', () => wake?.());
  (async () => {
    for (;;) {
      const t = Date.now();
      try { await collector.poll(); if (process.env.TOKTOK_DEBUG && Date.now() - t > 600) console.error(`slow round: ${Date.now() - t} ms`); } catch (e) { console.error(e.message); }
      await new Promise((r) => { wake = r; setTimeout(r, web.open() ? Math.min(2000, Math.max(700, 3 * (Date.now() - t))) : push.wanted || web.slow() ? 5000 : 15000); });
    }
  })();
}
