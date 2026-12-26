import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import { hmac, sha256 } from '../public/link.js';
import { EventEmitter } from 'node:events';
import { Awake, enough } from '../src/awake.js';
import { isTailnet, Phone, phonesIn, sameNet, tailscaleIn } from '../src/phone.js';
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
