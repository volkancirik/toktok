// Opens TokTok for your phone: in the same Wi-Fi, or over Tailscale.
import { execFile } from 'node:child_process';
import os from 'node:os';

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
export async function tailPhone() {
  for (const cmd of ['tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']) { const r = phonesIn(await sh(cmd, ['status', '--json'])); if (r) return r; }
  return null;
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

export class Phone {
  constructor({ make, port, getConfig, setConfig, find = { wifi, tailscale, tailPhone }, name = localName }) { Object.assign(this, { make, port, getConfig, setConfig, find, name, at: null, state: 'off', odd: 0 }); }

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

  // Runs again and again: the machine can get a new address, or join another network. In another network, phone access stays closed.
  check() { return (this.busy = (this.busy || Promise.resolve()).catch(() => {}).then(() => this.#check())); }
  async #check() {
    const { phone: mode, phoneNet: net } = this.getConfig(), a = mode === 'off' ? null : await this.find[mode]?.();
    let away = Boolean(a && mode === 'wifi' && a.net !== net);
    if (away && this.at?.ip === a.ip && ++this.odd < 2) away = false; else if (!away) this.odd = 0;      // one odd answer is not a new network
    this.state = mode === 'off' ? 'off' : !a ? 'offline' : away ? 'away' : 'on';
    const ip = this.state === 'on' ? a.ip : null; this.error = null;
    if (ip === (this.at?.ip ?? null)) return;
    if (this.server) { this.server.close(); this.server.closeAllConnections(); this.server = this.at = null; }
    if (!ip) return;
    const server = this.make(); this.host ??= await this.name();
    try { await new Promise((ok, no) => server.once('error', no).listen(this.port, ip, ok)); this.server = server; this.at = { ...a, mode }; } catch (e) { this.state = 'offline'; this.error = e; }
  }

  allows(ip) { return Boolean(this.at) && (this.at.mode === 'tailscale' ? isTailnet(ip) : sameNet(ip, this.at.ip, this.at.mask)); }
  hosts() { return this.at ? [`${this.at.ip}:${this.port}`, ...(this.nice() ? [this.nice()] : [])] : []; }
  nice() { return this.at?.mode === 'wifi' && this.host ? `${this.host.toLowerCase()}.local:${this.port}` : null; }
}
