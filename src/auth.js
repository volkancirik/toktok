// Who may talk to TokTok: this machine, and each phone that you added. Every one has its own key.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { sign } from '../public/link.js';

const hex = (n) => randomBytes(n).toString('hex'), MIN = 60000;
export const nameOf = (agent = '') => (/iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android phone' : /Macintosh/.test(agent) ? 'Mac' : 'Other device');

export class Auth {
  // devices: [{ id, key, name, added, last }]. save() gets the new key of this machine, or nothing.
  constructor({ key, devices = [], save = () => {} }) { Object.assign(this, { key, devices, save, sessions: new Map(), invites: new Map() }); }

  hello() {
    const s = hex(12); this.sessions.set(s, { top: 0, used: new Set() });
    if (this.sessions.size > 500) this.sessions.delete(this.sessions.keys().next().value);
    return s;
  }

  // A new phone. Its key works for good after the first use, and ends after 10 minutes without use.
  invite() { const id = hex(4), key = hex(16); for (const [k, v] of this.invites) if (v.until < Date.now()) this.invites.delete(k); this.invites.set(id, { id, key, until: Date.now() + 10 * MIN }); return { id, key }; }

  // Returns the id of the sender, or a reason: 'session' (say hello again) or 'key'.
  check(header, method, path, body, agent) {
    const [id, session, n, sig] = String(header || '').split(':'), now = Date.now(), wait = this.invites.get(id);
    const who = id === 'mac' ? { id, key: this.key } : this.devices.find((d) => d.id === id) || (wait?.until > now ? wait : null);
    if (!who || !/^[0-9a-f]{64}$/.test(sig) || !/^\d{1,12}$/.test(n)) return { error: 'key' };
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(sign(who.key, session, n, method, path, body)))) return { error: 'key' };
    // Each number works one time, so nobody can send a recorded request again.
    const s = this.sessions.get(session);
    if (!s || +n <= s.top - 200 || s.used.has(+n)) return { error: 'session' };
    s.used.add(+n); s.top = Math.max(s.top, +n); for (const x of s.used) if (x <= s.top - 200) s.used.delete(x);
    if (wait) { this.invites.delete(id); this.devices.push({ id, key: who.key, name: nameOf(agent), added: now, last: now }); this.save(); }
    else if (id !== 'mac' && now - who.last > 10 * MIN) { who.last = now; this.save(); }
    return { id };
  }

  remove(id) { this.devices = this.devices.filter((d) => d.id !== id); this.save(); }
  renew() { this.key = hex(24); this.devices = []; this.invites.clear(); this.sessions.clear(); this.save(this.key); return this.key; }
}
