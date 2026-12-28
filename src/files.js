// The files in the folder of an agent. TokTok only reads them, and never leaves the folder.
import { closeSync, constants, fstatSync, openSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIR } from './config.js';
import { MIME } from './facts.js';

const MOST = 2000, BIG = 2e6, LINES = 5000, LONGEST = 1000;
const fail = (message, code = 'file') => Object.assign(new Error(message), { code });
const inside = (p, dir) => p === dir || p.startsWith(dir === '/' ? dir : `${dir}/`);
const extension = (f) => path.extname(f).slice(1).toLowerCase();
export const isPicture = (f) => Object.hasOwn(MIME, extension(f));

// Files with keys and passwords. TokTok shows their names, but not what is in them.
const OPEN = /\.(example|sample|template|dist|pub)$/i;
// A copy such as "server.key.bak" holds the same key.
const SECRET = /^(\.env([-_.].+|rc)?|.+\.env|\.vault-token|[\w.-]+_key|.+[-_.]secrets?(\..+)?|.+[-_]key\.json|\.(npmrc|pypirc|netrc|pgpass|git-credentials|htpasswd|dockercfg|terraformrc|credentials\.json|my\.cnf|s3cfg|boto)|_netrc|auth\.json|credentials(\..+)?|secrets?(\..+)?|client_secret.*|service[-_]?account.*\.json|id_(rsa|dsa|ecdsa|ed25519).*|.+\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|ovpn|ppk|asc|gpg|mobileprovision|tfvars|tfstate(\..+)?))(\.(bak|old|orig|backup|save|swp|tmp)|~)?$/i;
export const isSecret = (name) => SECRET.test(name) && !OPEN.test(name);
// Programs keep keys and logs in folders with a dot in your home folder. They stay closed, but a project in such a folder is fine.
const truly = (d) => { try { return realpathSync.native(d); } catch { return d; } }, HOME = truly(os.homedir());
const isPrivate = (real, top, own) => (inside(real, own) && !inside(real, path.join(own, 'copies'))) || (inside(real, HOME) && path.relative(HOME, real).startsWith('.') && !(inside(top, HOME) && path.relative(HOME, top).startsWith('.')));
const allowedIn = (top, base, shown) => { const own = truly(DIR); return (real) => { const at = path.relative(base, real); return shown(path.join(top, at)) && shown(real) && !at.split('/').includes('.git') && !isPrivate(real, base, own); }; };

// Finds the real place of a name. A link that leads out of the folder does not work.
function place(top, name, shown) {
  let base, real; try { base = realpathSync.native(top); } catch { throw fail('The folder of this agent is gone.', 'gone'); }
  const p = path.resolve(top, String(name || '.')); try { real = realpathSync.native(p); } catch { throw fail('This file does not exist any more.'); }
  const at = path.relative(base, real); if (!inside(real, base)) throw fail('This is not in the folder of the agent, so TokTok does not open it.', 'outside');
  if (!allowedIn(top, base, shown)(real)) throw fail('TokTok does not show this.', 'hidden');
  return { real, base, at };
}

const ORDER = new Intl.Collator('en', { numeric: true });
export function files(top, dir, shown = () => true) {
  const { real, base, at } = place(top, dir, shown); if (!statSync(real).isDirectory()) throw fail('This is not a folder.');
  let all; try { all = readdirSync(real, { withFileTypes: true }); } catch { throw fail('TokTok may not read this folder.'); }
  // A folder can have very many files. So TokTok looks at the size and the time only for those that the page shows.
  const list = [], may = allowedIn(top, base, shown);
  for (const e of all) {
    const p = path.join(real, e.name); let to = p, s = e; if (e.isSymbolicLink()) try { to = realpathSync.native(p); s = statSync(to); } catch { continue; } if (!(s.isDirectory() || s.isFile()) || !inside(to, base) || !may(to)) continue;
    list.push({ name: e.name, to, folder: s.isDirectory() });
  }
  list.sort((a, b) => b.folder - a.folder || ORDER.compare(a.name, b.name)); const out = [];
  for (const { name, to, folder } of list.slice(0, MOST)) if (folder) out.push({ name, folder }); else try { const s = statSync(to); out.push({ name, size: s.size, t: s.mtimeMs, ...(isSecret(name) && { secret: true }) }); } catch { /* it went away in this moment */ }
  return { dir: at, list: out, more: Math.max(0, list.length - MOST) };
}

function bytes(top, file, shown, most) {
  const { real, at } = place(top, file, shown); if ([path.basename(real), path.basename(String(file))].some(isSecret)) throw fail('This file can hold keys or passwords, so TokTok does not show it. Open it on your computer.', 'secret');
  // A pipe would stop TokTok, so it looks before it reads.
  const fd = openSync(real, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try { const s = fstatSync(fd); if (!s.isFile()) throw fail('This is not a file.'); if (s.size > most) throw fail('This file is too big to show.', 'big'); return { at, b: readFileSync(fd) }; } finally { closeSync(fd); }
}
export function file(top, name, shown = () => true) {
  if (isPicture(String(name))) { const { real, at } = place(top, name, shown); return { file: at, picture: true, t: Math.round(statSync(real).mtimeMs) }; }
  const { at, b } = bytes(top, name, shown, BIG); if (b.subarray(0, 8000).includes(0)) return { file: at, binary: true };
  const l = b.toString('utf8').replace(/\n$/, '').split('\n'); return { file: at, lines: l.slice(0, LINES).map((x) => { const t = x.replace(/\r$/, ''); return t.length > LONGEST ? `${t.slice(0, LONGEST)}…` : t; }), more: Math.max(0, l.length - LINES) };
}
export function pictureFile(top, name, shown = () => true) { if (!isPicture(String(name))) throw fail('This is not a picture.'); return { mime: MIME[extension(String(name))], data: bytes(top, name, shown, 12e6).b }; }
