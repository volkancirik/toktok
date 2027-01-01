// Settings live in ~/.toktok/config.json. Unknown keys are dropped, missing keys take the default.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export const DIR = process.env.TOKTOK_HOME || path.join(os.homedir(), '.toktok');
export const ACTIONS = ['thumbs', 'continue', 'chat', 'snooze', 'pin', 'share', 'terminal', 'openTab', 'project', 'none'];
export const GROUPS = ['waiting', 'trouble', 'done', 'working', 'idle'];

export const DEFAULTS = {
  buttons: { heart: 'thumbs', doubleTap: 'thumbs', comment: 'chat', save: 'snooze', share: 'share', picture: 'project' },
  thumbsText: '👍 (just a like, not an approval)',
  continueText: 'Looks good, continue.',
  savedReplies: ['Continue', 'Run the tests', 'Explain it shorter'],   // one tap in Chat sends one
  continueAfterLimit: false,   // true: each agent that stands at a limit gets the message below when the limit ends
  limitText: 'The usage limit is over. Continue where you stopped.',
  order: GROUPS,
  waitingFirst: 'oldest',      // oldest | newest
  stuckMinutes: 10,
  snoozeMinutes: 30,
  snoozeWakes: true,           // a snoozed agent comes back early when it needs you
  questionsInText: true,       // a last message that ends with a question counts as waiting
  banner: true,
  why: true,
  caughtUp: true,
  sound: true,
  onlyFolders: [],             // show only agents in these folders
  hideFolders: [],             // never show agents in these folders
  phone: 'off',                // off | wifi | tailscale
  phoneNet: '',                // the network where you turned it on
  phoneSecure: false,          // an encrypted web address for phones, over Tailscale. Notifications need it
  pullRequests: false,         // ask GitHub for the pull request and the checks of each branch, with your own program gh
  points: true,                // save the files of an agent before each message and after each answer, so that you can go back
  awake: true,                 // a Mac stays awake while a phone has access
  notify: true,                // Mac notifications, after you allow them in the browser
  notifyDone: false,           // also when an agent finishes
  unsetEnv: [],                // environment names to remove when TokTok starts an agent
  port: 4747,
};

const okay = {
  buttons: (v) => v && typeof v === 'object' && Object.values(v).every((a) => ACTIONS.includes(a)),
  order: (v) => Array.isArray(v) && v.length === GROUPS.length && GROUPS.every((g) => v.includes(g)),
  phone: (v) => ['off', 'wifi', 'tailscale'].includes(v),
  waitingFirst: (v) => v === 'oldest' || v === 'newest',
};
const list = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length < 100000);

export function clean(input = {}) {
  const out = structuredClone(DEFAULTS);
  for (const [k, d] of Object.entries(DEFAULTS)) {
    const v = input[k];
    if (v === undefined) continue;
    if (okay[k]) { if (okay[k](v)) out[k] = k === 'buttons' ? { ...d, ...Object.fromEntries(Object.entries(v).filter(([n]) => n in d)) } : v; }
    else if (Array.isArray(d)) { if (list(v)) out[k] = v.map((x) => x.trim().slice(0, k === 'savedReplies' ? 500 : 4096)).filter(Boolean); }
    else if (typeof d === 'number') { if (Number.isFinite(v) && v > 0) out[k] = Math.round(v); }
    else if (typeof v === typeof d) out[k] = typeof v !== 'string' ? v : v.trim() ? v.slice(0, 500) : d;
  }
  return out;
}

const file = (n) => path.join(DIR, n);
const read = (n) => { try { return JSON.parse(readFileSync(file(n), 'utf8')); } catch { return {}; } };
function write(n, data) {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const tmp = file(`${n}.${process.pid}.tmp`);
  writeFileSync(tmp, typeof data === 'string' ? data : JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, file(n));
}

export const loadConfig = () => clean(read('config.json'));
export const saveConfig = (c) => { const x = clean(c); write('config.json', x); return x; };
export const loadState = () => ({ seen: {}, snoozed: {}, pins: [], hearts: {}, photos: {}, limits: {}, later: {}, calm: {}, copies: {}, jobs: [], ...read('state.json') });
export const saveState = (s) => write('state.json', s);

export const loadDevices = () => { const l = read('devices.json'); return Array.isArray(l) ? l : []; };
export const saveDevices = (l) => write('devices.json', l);
export const loadComputers = () => { const l = read('computers.json'); return Array.isArray(l) ? l : []; };
export const saveComputers = (l) => write('computers.json', l);
export const loadPush = () => { const k = read('push.json'); return k.open ? k : null; };
export const savePush = (k) => { write('push.json', k); return k; };
export const saveToken = (t) => write('token', t);
// The own certificate of TokTok and its key, for the apps. src/tls.js makes it.
export const loadTls = () => read('tls.json');
export const saveTls = (t) => write('tls.json', t);

export function token() {
  try { const t = readFileSync(file('token'), 'utf8').trim(); if (/^[0-9a-f]{48}$/.test(t)) return t; } catch { /* first start */ }
  const t = randomBytes(24).toString('hex');
  write('token', t);
  return t;
}
