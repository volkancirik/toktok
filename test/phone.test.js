import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { hmac, sha256 } from '../public/link.js';
import { EventEmitter } from 'node:events';
import { Awake, enough } from '../src/awake.js';
import { announce, isTailnet, Phone, phonesIn, sameNet, tailscaleIn } from '../src/phone.js';
import { clean } from '../src/config.js';

test('the signature code of the page agrees with the one of Node', () => {
  for (let i = 0; i < 200; i++) {
    const d = randomBytes(i), key = randomBytes(i % 90).toString('hex'), text = `şu 👍 ${d.toString('hex')}`;
    assert.equal(Buffer.from(sha256(d)).toString('hex'), createHash('sha256').update(d).digest('hex')); assert.equal(hmac(key, text), createHmac('sha256', key).update(text).digest('hex'));
  }
});
test('which addresses are near', () => {
  assert.ok(sameNet('192.168.1.7', '192.168.1.200', '255.255.255.0')); assert.ok(sameNet('::ffff:10.1.2.3', '10.1.9.9', '255.255.0.0')); assert.ok(!sameNet('192.168.2.7', '192.168.1.200', '255.255.255.0'));
  assert.ok(isTailnet('100.123.5.6')); assert.ok(!isTailnet('100.12.5.6')); assert.ok(!isTailnet('101.64.0.1'));
});
test('Wi-Fi access: it closes in another network, and opens again at home', async () => {
  let net = 'home', ip = '127.0.0.1', cfg = clean(); const phone = new Phone({ make: () => http.createServer(), port: 0, getConfig: () => cfg, setConfig: (c) => (cfg = clean({ ...cfg, ...c })), find: { wifi: async () => ip && { ip, mask: '255.0.0.0', net }, tailscale: async () => null }, name: async () => 'My-Mac' });
  const now = async () => { await phone.check(); return [phone.state, phone.allows('127.0.0.1')]; };
  assert.deepEqual(await now(), ['off', false]);
  await phone.set('wifi'); assert.deepEqual(await now(), ['on', true]); assert.deepEqual(phone.hosts(), ['127.0.0.1:0', 'my-mac.local:0']); assert.equal(phone.allows('8.8.8.8'), false);
  net = 'cafe'; assert.deepEqual(await now(), ['on', true], 'one odd answer is not a new network'); assert.deepEqual(await now(), ['away', false]);
  net = 'home'; assert.deepEqual(await now(), ['on', true]);
  ip = null; assert.deepEqual(await now(), ['offline', false]); ip = '127.0.0.1';
  await assert.rejects(phone.set('tailscale'), /Tailscale is not running/);
  await phone.set('off'); assert.deepEqual(await now(), ['off', false]); assert.equal(cfg.phone, 'off');
});
test('settings of an older version', () => { assert.equal(clean({ phone: true }).phone, 'off'); assert.equal(clean({ phone: 'wifi' }).phone, 'wifi'); });
test('only a real Tailscale address opens phone access, not one of an internet company or of another VPN', () => {
  const v4 = (address) => ({ family: 'IPv4', address, netmask: '255.255.255.255' }), v6 = (address) => ({ family: 'IPv6', address });
  assert.equal(tailscaleIn({ en0: [v4('100.72.1.2'), v6('fe80::1')], utun3: [v4('100.96.0.7')], lo0: [v4('127.0.0.1')] }), null);
  assert.equal(tailscaleIn({ en0: [v4('100.72.1.2')], utun4: [v4('100.101.1.2'), v6('fd7a:115c:a1e0::1:2')] }).ip, '100.101.1.2');
  assert.equal(tailscaleIn({ tailscale0: [v4('100.101.1.2')] }).name, 'tailscale0');
});
test('TokTok sees if your own phone is in your Tailscale network', () => {
  const status = (...Peer) => JSON.stringify({ Self: { UserID: 1 }, Peer }), mine = { OS: 'iOS', UserID: 1, Online: false };
  assert.equal(phonesIn(status(mine, { OS: 'linux', UserID: 1, Online: true })), 'off'); assert.equal(phonesIn(status({ ...mine, Online: true })), 'on'); assert.equal(phonesIn(status({ ...mine, OS: 'android', Online: true })), 'on');
  assert.equal(phonesIn(status({ ...mine, UserID: 2, Online: true })), 'none', 'the phone of another person'); assert.equal(phonesIn(JSON.stringify({ Self: { UserID: 1 }, Peer: null })), 'none'); assert.equal(phonesIn(''), null);
});
test('"toktok phone" picks Tailscale when your phone can use it, else the Wi-Fi', async () => {
  const best = (ts, seen, net = true) => new Phone({ find: { tailscale: async () => ts && { ip: '100.101.1.2' }, wifi: async () => net && { ip: '10.0.0.2' }, tailPhone: async () => seen } }).best();
  assert.equal(await best(true, 'on'), 'tailscale'); assert.equal(await best(true, 'off'), 'tailscale', 'the user can turn it on');
  assert.equal(await best(true, 'none'), 'wifi'); assert.equal(await best(true, null), 'wifi'); assert.equal(await best(false, null), 'wifi'); assert.equal(await best(true, 'none', false), 'tailscale', 'no other network');
});
test('over Tailscale: open in each network, and back by itself after Tailscale was off', async () => {
  let ts = { ip: '127.0.0.1', mask: '255.255.255.255' }, cfg = clean(); const phone = new Phone({ make: () => http.createServer(), port: 0, getConfig: () => cfg, setConfig: (c) => (cfg = clean({ ...cfg, ...c })), find: { wifi: async () => ({ ip: '10.0.0.2', net: Math.random() }), tailscale: async () => ts, tailPhone: async () => 'on' }, name: async () => 'My-Mac' });
  await phone.set('auto'); assert.equal(cfg.phone, 'tailscale'); assert.equal(phone.state, 'on'); assert.deepEqual(phone.hosts(), ['127.0.0.1:0']);
  assert.ok(phone.allows('100.64.3.4')); assert.ok(!phone.allows('192.168.1.5')); assert.ok(!phone.allows('8.8.8.8'));
  await phone.check(); await phone.check(); assert.equal(phone.state, 'on', 'another Wi-Fi changes nothing');
  ts = null; await phone.check(); assert.equal(phone.state, 'offline'); assert.ok(!phone.allows('100.64.3.4'));
  ts = { ip: '127.0.0.1', mask: '255.255.255.255' }; await phone.check(); assert.equal(phone.state, 'on'); await phone.set('off');
});
test('the Mac stays awake only while a phone has access, and not on a low battery', async () => {
  assert.ok(enough("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t5%; charging")); assert.ok(enough("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t21%; discharging")); assert.ok(!enough("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t20%; discharging")); assert.ok(enough(''), 'a Mac without a battery');
  let want = false, text = '', runs = 0, killed = 0; const jobs = [], a = new Awake({ wanted: () => want, power: async () => text, run: () => { runs++; const j = Object.assign(new EventEmitter(), { kill: () => killed++ }); jobs.push(j); return j; } });
  assert.equal(await a.check(), 'off'); assert.equal(runs, 0);
  want = true; assert.equal(await a.check(), 'on'); await Promise.all([a.check(), a.check()]); assert.equal(runs, 1, 'one helper is enough');
  jobs[0].emit('exit'); await a.check(); assert.equal(runs, 2, 'a lost helper comes back');
  text = "'Battery Power' 12%"; assert.equal(await a.check(), 'low'); assert.equal(killed, 1);
  text = ''; await a.check(); want = false; assert.equal(await a.check(), 'off'); assert.equal(killed, 2); assert.equal(runs, 3);
});

test('in the Wi-Fi, the system announces TokTok at the address where it listens, and stops when phone access moves or closes', async () => {
  let ip = '127.0.0.1', cfg = clean(); const told = [], tell = (a) => { const t = { ...a, on: true, stop: () => { t.on = false; } }; told.push(t); return t; };
  const phone = new Phone({ make: () => http.createServer(), port: 0, getConfig: () => cfg, setConfig: (c) => (cfg = clean({ ...cfg, ...c })), find: { wifi: async () => ip && { ip, mask: '255.0.0.0', net: 'home', name: 'lo0' }, tailscale: async () => ({ ip: '127.0.0.1', mask: '255.255.255.255' }), tailPhone: async () => 'on' }, name: async () => 'My-Mac', fingerprint: 'ab'.repeat(32), tell });
  try {
    await phone.set('wifi'); assert.equal(told.length, 1); assert.deepEqual({ ...told[0], stop: 0 }, { ip: '127.0.0.1', port: phone.server.address().port, name: 'lo0', tls: 'ab'.repeat(32), on: true, stop: 0 });
    await phone.check(); assert.equal(told.length, 1, 'one announcement while nothing changes');
    ip = null; await phone.check(); assert.equal(told[0].on, false, 'no address: no announcement');
    ip = '127.0.0.1'; await phone.check(); assert.equal(told.length, 2); assert.ok(told[1].on);
    await phone.set('off'); assert.equal(told[1].on, false); assert.equal(told.length, 2);
    await phone.set('tailscale'); assert.equal(phone.state, 'on'); assert.equal(told.length, 2, 'Tailscale gets no announcement');
  } finally { await phone.set('off'); }
  const none = new Phone({ make: () => http.createServer(), port: 0, getConfig: () => cfg, setConfig: (c) => (cfg = clean({ ...cfg, ...c })), find: { wifi: async () => ({ ip: '127.0.0.1', mask: '255.0.0.0', net: 'home', name: 'lo0' }) }, name: async () => 'My-Mac', tell });
  try { await none.set('wifi'); assert.equal(none.state, 'on'); assert.equal(told.length, 2, 'without a certificate, nothing to announce'); } finally { await none.set('off'); }
});
test('the announcement runs the program of the system, through a shell that ends it when its input closes', () => {
  const runs = [], run = (cmd, args, opts) => { const h = Object.assign(new EventEmitter(), { stdin: Object.assign(new EventEmitter(), { end: () => (h.ended = true) }) }); runs.push({ cmd, args, opts, h }); return h; };
  const at = { ip: '192.168.1.9', port: 4747, name: 'en0', tls: 'cd'.repeat(32) }, tail = (r) => r.args.slice(4);
  const mac = announce(at, { run, system: 'darwin' });
  assert.deepEqual(runs.map((r) => [r.cmd, ...r.args.slice(0, 3)]), [['/bin/sh', '-c', '"$@" & read -r _; kill 0', 'sh']]); assert.deepEqual(runs[0].opts, { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
  assert.deepEqual(runs[0].args.slice(3), ['/usr/bin/dns-sd', '-i', 'en0', '-P', 'TokTok', '_toktok._tcp', 'local', '4747', 'toktok-cdcdcdcd.local', '192.168.1.9', 'v=1', `tls=${'cd'.repeat(8)}`]);
  mac.stop(); assert.equal(runs[0].h.ended, true); assert.doesNotThrow(() => runs[0].h.emit('error', new Error('no shell')), 'a missing shell does not stop TokTok');
  announce({ ...at, only: true }, { run, system: 'darwin' }); assert.deepEqual(tail(runs[1]).slice(0, 3), ['-i', 'lo0', '-P'], 'only on this computer');
  announce(at, { run, system: 'linux', has: () => false }); assert.equal(runs.length, 2, 'no avahi, no shell that waits');
  announce(at, { run, system: 'linux', has: (c) => c === 'avahi-publish' }); assert.deepEqual(runs.slice(2).map((r) => r.args.slice(3)), [['avahi-publish', '-a', '-R', 'toktok-cdcdcdcd.local', '192.168.1.9'], ['avahi-publish', '-s', '-H', 'toktok-cdcdcdcd.local', 'TokTok', '_toktok._tcp', '4747', 'v=1', `tls=${'cd'.repeat(8)}`]]);
  assert.equal(runs.length, 4); announce({ ...at, only: true }, { run, system: 'linux', has: () => true }); announce(at, { run, system: 'win32' }); assert.equal(runs.length, 4);
});
// Only on this Mac: no announcement goes into the Wi-Fi.
test('on a Mac, the announcement is there, and it goes away after stop(), after Ctrl+C and after a crash of TokTok', { skip: process.platform !== 'darwin', timeout: 120000 }, async () => {
  const label = `TokTok test ${process.pid}`, tls = 'ef'.repeat(32), at = { ip: '127.0.0.1', port: 4999, name: 'lo0', tls, only: true, label };
  const look = () => new Promise((ok) => execFile('/usr/bin/dns-sd', ['-i', 'lo0', '-t', '2', '-L', label, '_toktok._tcp', 'local'], { timeout: 6000 }, (e, out) => ok(String(out))));
  // The answer of the first look that shows the announcement, or null. Gone: two looks in a row where dns-sd ran and did not find it.
  const there = async () => { for (let i = 0; i < 5; i++) { const out = await look(); if (/can be reached/.test(out)) return out; } return null; };
  const gone = async () => { let n = 0; for (let i = 0; i < 8 && n < 2; i++) { const out = await look(); n = /Lookup /.test(out) && !/can be reached/.test(out) ? n + 1 : 0; } return n === 2; };
  const a = announce(at), out = await there();
  try { assert.match(out ?? '', /toktok-efefefef\.local\.:4999/); assert.match(out, new RegExp(`tls=${'ef'.repeat(8)}`)); assert.match(out, /v=1/); } finally { a.stop(); }
  assert.ok(await gone(), 'after stop()');
  // TokTok in its own process group, as in a terminal: Ctrl+C goes to the whole group.
  const start = () => spawn(process.execPath, ['--input-type=module', '-e', `import { announce } from ${JSON.stringify(new URL('../src/phone.js', import.meta.url).href)}; announce(${JSON.stringify(at)}); setInterval(() => {}, 1000);`], { stdio: 'ignore', detached: true });
  for (const [signal, what] of [['SIGINT', 'after Ctrl+C'], ['SIGKILL', 'after a crash']]) {
    const child = start(), ended = new Promise((ok) => child.once('exit', ok));
    try { assert.notEqual(await there(), null, what); } finally { process.kill(-child.pid, signal); await ended; }
    assert.ok(await gone(), what);
  }
});
