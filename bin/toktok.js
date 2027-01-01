#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { Link } from '../public/link.js';
import { DIR, loadConfig, token } from '../src/config.js';
import { build, serve } from '../src/serve.js';

const args = process.argv.slice(2), has = (f) => args.includes(f), val = (f) => (has(f) ? args[args.indexOf(f) + 1] : undefined), MAC = process.platform === 'darwin';
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), stop = (text) => { console.error(text); process.exit(1); };

if (has('--help') || has('-h')) {
  console.log(`TokTok: a video feed for your coding agents. The one that needs you comes first.

  toktok                  start in the background and open the page
  toktok phone            show a code that opens TokTok on your phone. It uses Tailscale if your
                          phone has it (from any place), else the same Wi-Fi
  toktok phone --notify   also send a message to your phone when an agent needs you. It needs
                          Tailscale, and it asks you first
  toktok phone off        close phone access
  toktok computer         show a link for another computer, which then shows the agents of this one.
                          It opens this computer for the network, as "toktok phone" does
  toktok computer add     show the agents of another computer here. It asks you for that link
  toktok status           does it run, and who has access
  toktok stop             stop it
  toktok --demo           made-up agents, to try TokTok or to show it
  toktok install-skill    add the /toktok skill to the agents on this machine

  --only <folder>         show only agents in this folder, for this run
  --port <n>              use another port (default 4747)
  --no-open               do not open the browser
  --tailscale, --wifi     with "phone" and "computer": use this way and no other
  --foreground            stay in this terminal and show errors here`);
  process.exit(0);
}

const job = args.find((a, i) => !a.startsWith('-') && !['--only', '--port'].includes(args[i - 1])) || 'start', demo = has('--demo');
if (!['start', 'phone', 'computer', 'status', 'stop', 'install-skill'].includes(job)) stop(`TokTok does not know "${job}". See: toktok --help`);

if (job === 'install-skill') {
  const from = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skill'), home = os.homedir();
  for (const [name, dir, root = dir] of [['Claude Code', '.claude'], ['Codex', '.codex'], ['Cursor', '.cursor'], ['OpenCode', '.config/opencode'], ['Gemini', '.gemini'], ['Grok Build', '.grok'], ['Antigravity', '.gemini/antigravity-cli', '.gemini/config']]) {
    if (!existsSync(path.join(home, dir))) continue;
    const to = path.join(home, root, 'skills', 'toktok');
    mkdirSync(to, { recursive: true }); cpSync(from, to, { recursive: true });
    console.log(`${name}: ${to}`);
  }
  process.exit(0);
}

for (const f of ['--only', '--port']) if (has(f) && !val(f)) stop(`${f} needs a value. See: toktok --help`);
const port = Number(val('--port')) || loadConfig().port + (demo ? 1 : 0), base = `http://127.0.0.1:${port}`;
// What answers on this port? Returns the build of TokTok, 'other' for another program, or null.
const probe = () => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port, path: '/api/hello', method: 'POST', timeout: 1500 }, (x) => { let b = ''; x.on('data', (d) => (b += d)); x.on('end', () => { try { res(JSON.parse(b).build || 'other'); } catch { res('other'); } }); }); r.on('timeout', () => { res('other'); r.destroy(); }).on('error', () => res(null)).end(); });
const link = () => new Link(`mac.${token()}`, base);
const AWAKE = { on: 'This Mac stays awake while a phone has access. Keep its lid open.', low: 'The battery is low, so this Mac can go to sleep. Then no phone can reach it.' };
const busy = () => stop(`Another program uses port ${port}. Try: toktok --port ${port + 2}`);
const gone = async () => { for (let i = 0; i < 50 && await probe(); i++) await wait(100); };

if (has('--foreground')) {
  try { await serve({ port, only: val('--only'), demo }); } catch (e) { if (e.code === 'EADDRINUSE') busy(); stop(e.message); }
  console.log(`TokTok runs at ${base}. Stop it with Ctrl+C.`);
  if (!has('--no-open')) open();
} else await main();

function open() { execFile(MAC ? 'open' : 'xdg-open', [`${base}/#k=mac.${token()}`], () => {}); }

async function start() {
  const now = await probe(), log = path.join(DIR, demo ? 'demo.log' : 'toktok.log');
  if (now === 'other') busy();
  // Another version runs, or it shows other folders than you ask for now: start it again. Its state is on disk.
  if (now === build() && (job !== 'start' || (await link().json('config')).only === (has('--only') ? path.resolve(val('--only')) : ''))) return false;
  if (now) { await link().json('quit', {}); await gone(); }       // an older version still runs
  mkdirSync(DIR, { recursive: true, mode: 0o700 }); const out = openSync(log, 'w', 0o600);
  const more = ['--only', '--port'].flatMap((f) => (has(f) ? [f, f === '--only' ? path.resolve(val(f)) : val(f)] : []));
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--foreground', '--no-open', ...(demo ? ['--demo'] : []), ...more], { detached: true, stdio: ['ignore', out, out], cwd: os.homedir() });
  let dead = false; p.on('exit', () => (dead = true));
  for (let i = 0; i < 100 && !dead; i++) { if (await probe() === build()) { p.unref(); return true; } await wait(100); }
  stop(`TokTok did not start.\n${readFileSync(log, 'utf8').trim()}`);
}

async function main() {
  if (job === 'stop') {
    const now = await probe(); if (!now || now === 'other') return console.log('TokTok does not run.');
    await link().json('quit', {}); await gone(); return console.log('TokTok stopped.');
  }
  if (job === 'status') {
    const now = await probe(); if (!now || now === 'other') return console.log('TokTok does not run. Start it with: toktok');
    const p = await link().json('phone'), way = { on: { wifi: 'on, in this Wi-Fi', tailscale: 'on, from any place over Tailscale' }[p.mode], away: `closed, because this machine is in another network${p.tailscale ? '. To use it from any place: toktok phone' : ''}`, offline: p.mode === 'tailscale' ? 'waits, because Tailscale is off on this computer' : 'waits for the network', off: 'off' }[p.state];
    console.log(`TokTok runs at ${base}${now === build() ? '' : ' (an older version: "toktok" starts the new one)'}\nPhone access: ${way}`); for (const d of p.devices) console.log(`  ${d.name}, added ${new Date(d.added).toLocaleDateString()}${d.push ? ', gets notifications' : ''}`); if (AWAKE[p.awake]) console.log(AWAKE[p.awake]); return;
  }
  const fresh = await start();
  if (job === 'phone') return phone();
  if (job === 'computer') return computer();
  // An agent can run this command, and all that it prints goes to the company of its model. So the key is not printed there.
  console.log(`TokTok ${fresh ? 'runs' : 'runs already'} in the background. ${has('--no-open') && process.stdout.isTTY ? `Open: ${base}/#k=mac.${token()}\nKeep this address private. It can type into your terminals.` : has('--no-open') ? 'Run "toktok" in a terminal to open the page.' : 'The page opens in your browser.'}\nPhone: toktok phone     Stop: toktok stop`);
  if (!has('--no-open')) open();
}

// Two things leave this computer with notifications, so TokTok says it before.
async function notifyToo(t, was) {
  if (was.secure === 'on') return;
  if (!process.stdin.isTTY || !process.stdout.isTTY) stop('Run "toktok phone --notify" in a terminal yourself, because it asks you a question.');
  console.log(`Your phone gets a message when an agent needs you. If you turn this on, two things leave this computer:

1. Its name in Tailscale${was.secureName ? `, ${was.secureName}` : ''}. An encrypted web address needs a certificate, and the
   names in all certificates are public. This stays so, also if you turn it off later.
2. The messages, with the name of the project and the question of the agent. They go through the server
   of Apple or Google. They are encrypted, and only your phone can read them.
`);
  const ask = createInterface({ input: process.stdin, output: process.stdout }), yes = /^y(es)?$/i.test((await ask.question('Turn it on? (y/N) ')).trim()); ask.close();
  if (!yes) stop('Notifications stay off.');
  let r = await t.json('phone', { mode: 'tailscale', secure: true }).catch((e) => stop(e.message)); console.log('Tailscale makes the certificate. This can take one minute...');
  for (let i = 0; i < 100 && r.secure === 'wait'; i++) { await wait(1500); r = await t.json('phone').catch(() => r); }
  if (r.secure !== 'on') stop(r.secureHelp || 'Tailscale gave no certificate. Try again later.');
}

// Two computers: one shows the link, and the other one asks for it. The link never stands in a command, because the terminal remembers commands.
async function computer() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) stop('Run "toktok computer" in a terminal yourself, because its link is private.');
  if (args.includes('add')) {
    const ask = createInterface({ input: process.stdin, output: process.stdout }), text = (await ask.question('On the other computer, run "toktok computer". Paste its link here: ')).trim(); ask.close(); if (!text) stop('No link, so nothing changed.');
    const r = await link().json('computers', { link: text }, 40000).catch((e) => stop(e.message)); return console.log(`${r.computers.at(-1).name} is connected. Its agents are in your feed now.`);
  }
  const t = link(), was = await t.json('phone').catch((e) => stop(e.message)), mode = has('--tailscale') ? 'tailscale' : has('--wifi') ? 'wifi' : was.state === 'on' ? null : 'auto';   // if phones have access already, their way stays
  const r = await t.json('phone', { ...(mode && { mode }), invite: true }).catch((e) => stop(e.message)); if (!r.url) stop('This computer has no network now.');
  console.log(`On the other computer, open Settings in TokTok, then Other computers, and paste this link. Or run there: toktok computer add\n\n${r.url.replace(/&tls=[0-9a-f]{64}$/, '')}\n\nThe link is for one computer and works for 10 minutes. It can type into your terminals, so do not share it.${r.mode === 'wifi' ? '\nThis way works only in this Wi-Fi, and it is not encrypted. With Tailscale on both, it works from any place.' : ''}${r.firewall ? '\nThe firewall of this Mac is on. If macOS asks about "node", allow it.' : ''}`);
  for (let i = 0; i < 400; i++) { await wait(1500); const d = (await t.json('phone').catch(() => ({}))).devices?.find((x) => x.id === r.invite); if (d) return console.log(`\n${d.name.replace(' (computer)', '')} shows the agents of this computer now. To end this: toktok, Settings, Your phone.`); }
  console.log('The link has ended. Run "toktok computer" again for a new one.');
}

async function phone() {
  const t = link(), off = args.includes('off'), was = await t.json('phone').catch((e) => stop(e.message)); if (has('--notify') && !off) await notifyToo(t, was);
  const r = await t.json('phone', { mode: off ? 'off' : has('--tailscale') || has('--notify') ? 'tailscale' : has('--wifi') ? 'wifi' : 'auto', invite: !off }).catch((e) => stop(e.message)), far = r.mode === 'tailscale', safe = r.secure === 'on';
  if (off) return console.log('Phone access is off.');
  if (!process.stdout.isTTY) return console.log('Phone access is on. The code is private, so TokTok shows it only in a terminal and in Settings.');
  // Two rows of the code fit in one line of text. The colors are fixed, so that it also works in a light terminal.
  const q = r.qr.map((l) => `0000${l}0000`), pad = ['0', '0', '0', '0'].map(() => '0'.repeat(q[0].length)), rows = [...pad, ...q, ...pad]; if (rows.length % 2) rows.push(pad[0]);
  for (let y = 0; y < rows.length; y += 2) console.log(`\x1b[30;107m${[...rows[y]].map((c, x) => [' ', '▄', '▀', '█'][+c * 2 + +rows[y + 1][x]]).join('')}\x1b[0m`);
  console.log(`\n1. ${!far ? 'Connect your phone to the same Wi-Fi as this computer.' : r.tailPhone === 'none' ? 'Install the Tailscale app on your phone, and sign in with the account of this computer.' : 'Open the Tailscale app on your phone, and turn it on.'}\n2. Point its camera at the code, and tap the link.\n\nThe code is for one phone and works for 10 minutes. It can type into your terminals, so do not share it.${r.firewall ? '\nThe firewall of this Mac is on. If macOS asks about "node", allow it.' : ''}${was.devices.length && was.mode !== r.mode ? '\nTokTok has a new address now. Phones that you added before must scan a new code too.' : was.devices.length && safe && was.secure !== 'on' ? '\nA phone that you added before works as before. For notifications, scan the new code with it too.' : ''}${!far && r.tailscale ? '\nTo use TokTok from any place, install Tailscale on your phone, and run: toktok phone --tailscale' : ''}\nWaiting for your phone...`);
  for (let i = 0; i < 400; i++) {
    await wait(1500); const p = await t.json('phone').catch(() => ({})), d = p.devices?.find((x) => x.id === r.invite);
    if (d) return console.log(`${d.name} is connected. Tip: in the browser of the phone, tap Share, then "Add to Home Screen".${safe ? ' Open TokTok from there, and turn on notifications.' : ''}${far ? '\nIt works from any place while Tailscale is on, on both.' : ''}${AWAKE[p.awake] ? `\n${AWAKE[p.awake]}` : ''}`);
    if (i === 20) console.log(!far ? 'Nothing yet. Check that both use the same Wi-Fi, not a guest network, and that no VPN runs on the phone.' : `Nothing yet. ${p.tailHelp || 'TokTok does not answer.'}`);
  }
  console.log('The code has ended. Run "toktok phone" again for a new one.');
}
