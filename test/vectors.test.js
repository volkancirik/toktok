import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sign } from '../public/link.js';
import { parse } from '../src/computers.js';

// The apps check the same files against their own code (ios/Kit/Tests). If this test fails after a change to the server, the apps break too.
const cases = (name) => JSON.parse(readFileSync(new URL(`vectors/${name}.json`, import.meta.url), 'utf8')).cases;

test('each signed request of the shared cases has the signature of the server', () => {
  for (const c of cases('sign')) {
    assert.equal(sign(c.k, c.session, c.n, c.method, c.path, c.body), c.sig, c.about);
    assert.equal(c.header, [c.id, c.session, c.n, c.sig].join(':'), c.about);
    // An app uses the HMAC of its system, so the SHA-256 of the page must give the same result.
    assert.equal(createHmac('sha256', Buffer.from(c.k, 'utf8')).update([c.session, c.n, c.method, c.path, c.body].join('\n'), 'utf8').digest('hex'), c.sig, c.about);
  }
});

test('the server reads each link of the shared cases as they say', () => {
  const all = cases('link');
  assert.ok(all.some((c) => c.ok) && all.some((c) => c.why === 'link') && all.some((c) => c.why === 'near'));
  for (const c of all) {
    if (c.ok) { assert.deepEqual(parse(c.link), { id: c.id, key: c.k, base: c.base }, c.about); continue; }
    assert.throws(() => parse(c.link), (e) => e.code === 'link' && /not in your own network/.test(e.message) === (c.why === 'near'), c.about);
  }
});
