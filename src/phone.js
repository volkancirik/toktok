// Opens TokTok for your phone: in the same Wi-Fi, or over Tailscale.
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAC = process.platform === 'darwin';
const sh = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 3000, maxBuffer: 32e6 }, (e, out) => res(e ? '' : String(out))));
const num = (ip) => String(ip || '').replace('::ffff:', '').split('.').reduce((n, x) => n * 256 + +x, 0), and = (a, b) => (num(a) & num(b)) >>> 0;
export const sameNet = (a, b, mask) => and(a, mask) === and(b, mask);
export const isTailnet = (ip) => sameNet(ip, '100.64.0.0', '255.192.0.0');
const isPrivate = (ip) => /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(ip);
const VIRTUAL = /^(utun|tun|tap|wg|ppp|bridge|vmnet|vnic|docker|br-|veth|virbr|vboxnet|feth|awdl|llw)/;
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([name, l]) => l.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, ip: a.address, mask: a.netmask })));

// Some internet companies and other VPNs also use 100.64.x.x, without the protection of Tailscale. Only Tailscale adds an address that starts with fd7a:115c:a1e0.
export function tailscaleIn(all) {
  for (const [name, l] of Object.entries(all)) {
    const a = l.find((x) => x.family === 'IPv4' && isTailnet(x.address));
    if (a && (/^tailscale/.test(name) || l.some((x) => /^fd7a:115c:a1e0:/i.test(x.address)))) return { name, ip: a.address, mask: a.netmask };
  }
  return null;
}
export const tailscale = async () => tailscaleIn(os.networkInterfaces());

// Your own phones in your Tailscale network: 'on', 'off' (not connected now) or 'none'. Null: no answer from Tailscale.
export function phonesIn(status) {
  try { const { Self, Peer } = JSON.parse(status), l = Object.values(Peer || {}).filter((p) => /^(ios|android)$/i.test(p.OS) && p.UserID === Self.UserID); return !l.length ? 'none' : l.some((p) => p.Online) ? 'on' : 'off'; } catch { return null; }
}
export const tailHelp = (state) => ({
  on: 'Tailscale is on, on your phone. Scan the code again.',
  off: 'Tailscale is off on your phone. Open the Tailscale app and turn it on.',
  none: 'Your phone is not in your Tailscale network yet. Install the Tailscale app on it, and sign in with the account of this computer.',
}[state] || 'Check that Tailscale is on, on your phone, with the account of this computer.');
// Runs the program of Tailscale, from the first place where it works. One place can have a copy that does not run.
const PLACES = ['tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'];
export async function tail(args, timeout = 3000, places = PLACES) {
  let last = { failed: true, out: '', err: '' };
  for (const cmd of places) {
    const r = await new Promise((ok) => execFile(cmd, args, { timeout, maxBuffer: 32e6 }, (e, out, err) => ok({ code: e?.code, failed: Boolean(e), out, err }))); if (!r.failed) return r; if (r.code !== 'ENOENT') last = r;
  }
  return last;
}
export const tailPhone = async () => phonesIn((await tail(['status', '--json'])).out);

// The name of this computer in Tailscale, or null while the network has no certificates.
export function certName(status) { try { return JSON.parse(status).CertDomains?.[0] ?? null; } catch { return null; } }
export function certParts(text) {
  const all = (what) => (text.match(new RegExp(`-----BEGIN ${what}-----[^-]+-----END ${what}-----`, 'g')) || []).join('\n'), cert = all('CERTIFICATE'), key = all('[A-Z ]*PRIVATE KEY');
  return cert && key ? { cert, key } : null;
}
// Tailscale makes the certificate, keeps it, and makes a new one in time. TokTok holds it only in memory.
export const tailName = async (run = tail) => certName((await run(['status', '--json'])).out);
export async function certificate(run = tail) {
  const now = await run(['status', '--json']), name = certName(now.out); if (now.failed) throw new Error('Tailscale does not answer on this computer. Open the Tailscale app, and try again.');
  if (!name) throw new Error('Your Tailscale network has no certificates yet. Open login.tailscale.com/admin/dns, turn on "HTTPS Certificates", and try again.');
  const r = await run(['cert', '--cert-file', '-', '--key-file', '-', name], 120000), parts = certParts(r.out);
  if (r.failed || !parts) throw new Error(/denied/i.test(r.err) ? 'Tailscale does not allow this for your user. Run: sudo tailscale set --operator=$USER' : `Tailscale gave no certificate. ${r.err.trim().split('\n').at(-1).slice(0, 200)}`.trim());
  return { name, ...parts };
}

export async function wifi() {
  const own = addresses().filter((a) => isPrivate(a.ip) && !VIRTUAL.test(a.name));
  if (!own.length) return null;
  const main = MAC ? (await sh('/sbin/route', ['-n', 'get', 'default'])).match(/interface: (\S+)/)?.[1] : (await sh('ip', ['route', 'show', 'default'])).match(/dev (\S+)/)?.[1];
  const a = own.find((x) => x.name === main) || own.find((x) => x.name === 'en0') || own[0];
  // The address of the router names the network, also when two networks use the same numbers.
  const router = MAC ? (await sh('/sbin/route', ['-n', 'get', '-ifscope', a.name, 'default'])).match(/gateway: ([\d.]+)/)?.[1] : (await sh('ip', ['route', 'show', 'default', 'dev', a.name])).match(/via ([\d.]+)/)?.[1];
  const card = router && (MAC ? await sh('/usr/sbin/arp', ['-n', router]) : await sh('ip', ['neigh', 'show', router])).match(/([0-9a-f]{1,2}:){5}[0-9a-f]{1,2}/i)?.[0];
  return { ...a, net: card || `${router || 'none'} ${a.mask}` };
}

// Phones find "name.local" also after the router gives this machine a new number.
export const localName = async () => (MAC ? (await sh('/usr/sbin/scutil', ['--get', 'LocalHostName'])).trim() : '');
export const firewall = async () => MAC && /State = [12]/.test(await sh('/usr/libexec/ApplicationFirewall/socketfilterfw', ['--getglobalstate']));

// The app finds TokTok again in the Wi-Fi after the router gives this computer a new number. The system announces "_toktok._tcp" with the
// address and the port where TokTok listens, and the start of the fingerprint of its certificate. Anybody in the Wi-Fi can make such an
// announcement, so the app uses a new address only when the computer there shows the certificate of its link and the proof of its key.
// The shell waits on its input. When the input closes, with stop() or when TokTok ends in any way, "kill 0" ends the shell and the
// helper: all of its own process group, and nothing else. The group is its own (detached), so Ctrl+C in the terminal of TokTok does not end
// the shell before the helper. The arguments go to the shell as "$@", never as code.
// "only" keeps the announcement on this computer (the loopback interface), for the tests. On Linux, avahi has no choice of the network.
const onPath = (cmd) => (process.env.PATH || '').split(path.delimiter).some((d) => d && existsSync(path.join(d, cmd)));
export function announce({ ip, port, name, tls, only = false, label = 'TokTok', host = `toktok-${tls.slice(0, 8)}.local` }, { run = spawn, system = process.platform, has = onPath } = {}) {
  const txt = ['v=1', `tls=${tls.slice(0, 16)}`];
  const jobs = system === 'darwin' ? [['/usr/bin/dns-sd', '-i', only ? 'lo0' : name, '-P', label, '_toktok._tcp', 'local', String(port), host, ip, ...txt]]
    : system === 'linux' && !only && has('avahi-publish') ? [['avahi-publish', '-a', '-R', host, ip], ['avahi-publish', '-s', '-H', host, label, '_toktok._tcp', String(port), ...txt]] : [];
  const helpers = jobs.map((cmd) => {
    const h = run('/bin/sh', ['-c', '"$@" & read -r _; kill 0', 'sh', ...cmd], { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
    h.on('error', () => {}); h.stdin.on('error', () => {}); return h;
  });
  return { stop: () => { for (const h of helpers) h.stdin.end(); } };
}

export class Phone {
  constructor({ make, port, getConfig, setConfig, find = { wifi, tailscale, tailPhone, tailName, certificate }, name = localName, fingerprint = '', tell = announce }) { Object.assign(this, { make, port, getConfig, setConfig, find, name, fingerprint, tell, at: null, state: 'off', odd: 0, lock: null, lockNext: 0, lockError: '', said: null }); }

  // Tailscale works from any place, so it comes first when your phone can use it.
  async best() { return (await this.find.tailscale()) && (['on', 'off'].includes(await this.find.tailPhone()) || !(await this.find.wifi())) ? 'tailscale' : 'wifi'; }

  async set(mode) {
    if (mode === 'auto') mode = await this.best();
    if (mode !== 'off') {
      const a = await this.find[mode]?.();
      if (!a) throw new Error(mode === 'tailscale' ? 'Tailscale is not running on this machine.' : 'This machine is in no Wi-Fi or local network.');
      this.setConfig({ phone: mode, phoneNet: a.net || '' });
    } else this.setConfig({ phone: 'off', phoneNet: '' });
    this.odd = 0; await this.check(); if (this.error) throw this.error;
  }

  // The encrypted address for notifications: 'off', 'wait' (Tailscale makes the certificate), 'on' or 'failed'.
  get secure() { return !this.getConfig().phoneSecure || this.getConfig().phone !== 'tailscale' ? 'off' : this.lock ? 'on' : this.lockError ? 'failed' : 'wait'; }
  async setSecure(on) { this.setConfig({ phoneSecure: Boolean(on) }); Object.assign(this, { lockNext: 0, lockError: '' }); await this.check(); }
  #secure() {
    if (!this.at || this.secure === 'off') { this.lock?.server.close(); this.lock?.server.closeAllConnections(); this.lock = null; this.lockNext = 0; return; }
    if (this.asking || Date.now() < this.lockNext) return;
    const { ip } = this.at;
    this.asking = this.find.certificate().then(async (c) => {
      if (this.at?.ip !== ip || this.secure === 'off') return;
      let { server } = this.lock ?? {}; if (server) server.setSecureContext(c); else { server = this.make(c); await new Promise((ok, no) => server.once('error', no).listen(this.port && this.port + 10, ip, ok)); }
      this.lock = { server, host: `${c.name.toLowerCase()}:${server.address().port}` };                // you can change the name in Tailscale
      this.lockError = ''; this.lockNext = Date.now() + 12 * 3600000;
    }).catch((e) => { this.lockError = e.code === 'EADDRINUSE' ? `Another program uses port ${this.port + 10} on this computer. TokTok needs it for the encrypted address.` : e.message; this.lockNext = Date.now() + 10 * 60000; }).finally(() => { this.asking = null; });
  }

  // Runs again and again: the machine can get a new address, or join another network. In another network, phone access stays closed.
  check() { return (this.busy = (this.busy || Promise.resolve()).catch(() => {}).then(() => this.#check()).then(() => this.#secure())); }
  async #check() {
    const { phone: mode, phoneNet: net } = this.getConfig(), a = mode === 'off' ? null : await this.find[mode]?.();
    let away = Boolean(a && mode === 'wifi' && a.net !== net);
    if (away && this.at?.ip === a.ip && ++this.odd < 2) away = false; else if (!away) this.odd = 0;      // one odd answer is not a new network
    this.state = mode === 'off' ? 'off' : !a ? 'offline' : away ? 'away' : 'on';
    const ip = this.state === 'on' ? a.ip : null; this.error = null;
    if (ip === (this.at?.ip ?? null)) return;
    if (this.server) { for (const s of [this.server, this.lock?.server]) { s?.close(); s?.closeAllConnections(); } this.said?.stop(); this.server = this.at = this.lock = this.said = null; this.lockNext = 0; this.moved?.(); }
    if (!ip) return;
    const server = this.make(); this.host ??= await this.name();
    try { await new Promise((ok, no) => server.once('error', no).listen(this.port, ip, ok)); this.server = server; this.at = { ...a, mode }; } catch (e) { this.state = 'offline'; this.error = e; return; }
    // Over Tailscale the address stays the same, and no announcement goes through it.
    if (mode === 'wifi' && this.fingerprint) this.said = this.tell({ ip, port: server.address().port, name: a.name, tls: this.fingerprint });
  }

  allows(ip) { return Boolean(this.at) && (this.at.mode === 'tailscale' ? isTailnet(ip) : sameNet(ip, this.at.ip, this.at.mask)); }
  // The plain address comes first, and the best one last.
  #names() { return !this.at ? [] : [['http', `${this.at.ip}:${this.port}`], ...(this.at.mode === 'wifi' && this.host ? [['http', `${this.host.toLowerCase()}.local:${this.port}`]] : []), ...(this.lock ? [['https', this.lock.host]] : [])]; }
  hosts() { return this.#names().map(([, h]) => h); }
  nice() { return this.#names().at(-1)?.join('://') ?? null; }
  // The address in the code. In a Wi-Fi it has the number of this computer, because not each phone finds the name.
  address() { return this.lock ? this.nice() : this.at ? `http://${this.at.ip}:${this.port}` : null; }
}
