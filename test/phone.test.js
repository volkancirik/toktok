import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import { hmac, sha256 } from '../public/link.js';
import { isTailnet, Phone, sameNet } from '../src/phone.js';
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
