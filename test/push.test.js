import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { Auth } from '../src/auth.js';
import { clean } from '../src/config.js';
import { certificate, certParts, Phone, tail } from '../src/phone.js';
import { address, newKeys, pass, Push, seal } from '../src/push.js';

const b64 = (t) => Buffer.from(t, 'base64url'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), till = async (is) => { for (let i = 0; i < 500 && !is(); i++) await wait(10); };
const phoneKeys = () => { const e = createECDH('prime256v1'); e.generateKeys(); const auth = randomBytes(16); return { e, auth, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } }; };
function openMessage(body, { e, auth }) {
  const derive = (k, s, i, n) => Buffer.from(hkdfSync('sha256', k, s, i, n)), salt = body.subarray(0, 16), from = body.subarray(21, 86), text = body.subarray(86);
  const key = derive(e.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), e.getPublicKey(), from]), 32), d = createDecipheriv('aes-128-gcm', derive(key, salt, 'Content-Encoding: aes128gcm\0', 16), derive(key, salt, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(text.subarray(-16)); const all = Buffer.concat([d.update(text.subarray(0, -16)), d.final()]); assert.equal(all.at(-1), 2); return all.subarray(0, -1).toString();
}

// These keys are no secret: they are the example in the text of RFC 8291, https://www.rfc-editor.org/rfc/rfc8291.txt
test('the encryption gives the same bytes as the example of RFC 8291', () => {
  const body = seal('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: b64('DGv6ra1nlYgDCS1FRnbzlw'), secret: b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });   // gitleaks:allow (the example is public)
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const p = phoneKeys(); assert.equal(openMessage(seal('şu 👍', p.keys), p), 'şu 👍');
});
test('each message carries a pass that is signed for its server, and names no person', () => {
  const k = newKeys(), [, t, open] = pass(k, 'https://web.push.apple.com/abc', 1e12).match(/^vapid t=(\S+), k=(\S+)$/), [head, body, sig] = t.split('.');
  assert.equal(open, k.open); assert.equal(b64(open).length, 65);
  assert.ok(verify('sha256', `${head}.${body}`, { key: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: k.x, y: k.y }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, b64(sig)));
  assert.deepEqual(JSON.parse(b64(body)), { aud: 'https://web.push.apple.com', exp: 1e9 + 43200, sub: 'https://github.com/volkancirik/toktok' });
});
test('only the known message servers get a request', () => {
  const { keys } = phoneKeys(), ok = (endpoint) => address({ endpoint, keys, more: 1 });
  for (const e of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x']) assert.deepEqual(ok(e), { endpoint: e, keys });
  for (const e of ['http://web.push.apple.com/x', 'https://127.0.0.1/x', 'https://web.push.apple.com.evil.example/x', 'https://evil.example/?web.push.apple.com', 'https://web.push.apple.com:8443/x', `https://${'a'}@web.push.apple.com/x`, 'file:///etc/passwd', '', undefined]) assert.throws(() => ok(e), { code: 'push' }, String(e));
  for (const bad of [undefined, {}, { ...keys, auth: 'AAAA' }, { ...keys, p256dh: b64(keys.p256dh).fill(1, 1).toString('base64url') }]) assert.throws(() => address({ endpoint: 'https://web.push.apple.com/x', keys: bad }), /key of the phone/);
});

function setup(more = {}) {
  let saves = 0; const auth = new Auth({ key: 'a', devices: [{ id: 'one', name: 'iPhone' }, { id: 'two', name: 'Android phone' }], save: () => saves++ }), sent = [], keys = newKeys();
  const push = new Push({ auth, keys: () => keys, wait: 10, again: [10], send: async (p, k, m) => { sent.push([p.endpoint.at(-1), m]); return 201; }, ...more });
  const sub = (n) => ({ endpoint: `https://web.push.apple.com/${n}`, keys: phoneKeys().keys });
  return { auth, push, sent, sub, saves: () => saves };
}
const agent = (group, more = {}) => ({ key: 'k', group, since: 1, label: 'claude-code', folder: 'weather-app', title: 'Fix the chart', why: 'Failed', menu: null, ...more }), look = (push, ...agents) => push.look({ agents });

test('one message for each question, and none for what waited already', async () => {
  const { push, sent, sub } = setup(); push.set('one', { sub: sub(1) }); assert.deepEqual({ ...push.now('one'), key: 0 }, { key: 0, on: true, done: false, approve: true, endpoint: 'https://web.push.apple.com/1' }); assert.equal(push.now('two').on, false);
  const ask = agent('waiting', { menu: { sig: 's1', command: 'rm -r old' } });
  look(push, ask); await wait(40); assert.equal(sent.length, 0, 'TokTok started again');
  look(push, agent('working')); look(push, { ...ask, since: 2 }); look(push, { ...ask, since: 2 }); await wait(40); look(push, { ...ask, since: 2 }); await wait(40);
  assert.deepEqual(sent, [['1', { title: 'claude-code needs you', body: 'weather-app: wants to run rm -r old', key: 'k', count: 1 }]]);
  look(push, { ...ask, since: 3, menu: { sig: 's2', title: 'And now?' } }); await wait(40); assert.equal(sent.length, 2, 'a second question');
  look(push, agent('trouble', { title: 'x'.repeat(900) })); await wait(40); assert.equal(sent[2][1].title, 'claude-code: Failed'); assert.ok(sent[2][1].body.length < 250);
});
test('an approval gets Approve and Refuse, and each phone can turn Approve off', async () => {
  const { push, sent, sub } = setup(); push.set('one', { sub: sub(1) }); push.set('two', { sub: sub(2) }); push.set('two', { approve: false }); push.set('two', { done: true });
  assert.equal(push.now('one').approve, true); assert.equal(push.now('two').approve, false, 'the switch stays off when another setting changes');
  const options = [{ label: 'Yes' }, { label: "Yes, and don't ask again for npm commands" }, { label: 'No' }], ask = (since, menu) => agent('waiting', { since, menu: { kind: 'approval', sig: `s${since}`, options, ...menu } });
  const asks = () => Object.fromEntries(sent.splice(0).map(([n, m]) => [n, m.ask]));
  look(push, agent('working')); look(push, ask(1, { command: 'npm test' })); await till(() => sent.length === 2);
  assert.deepEqual(asks(), { 1: { sig: 's1', yes: 0, no: 2 }, 2: { sig: 's1', yes: -1, no: 2 } });
  look(push, ask(2, { command: 'rm -r old', loss: { count: 3, lines: 40 } })); await till(() => sent.length === 2);
  assert.deepEqual(asks(), { 1: { sig: 's2', yes: -1, no: 2 }, 2: { sig: 's2', yes: -1, no: 2 } }, 'a delete: only Refuse');
  look(push, agent('waiting', { since: 3, menu: { kind: 'question', sig: 's3', title: 'Which one?', options } })); await till(() => sent.length === 2);
  assert.deepEqual(asks(), { 1: undefined, 2: undefined }, 'a question has no buttons');
});
test('Approve picks only the plain yes, and never a step that deletes or overwrites', async () => {
  const { buttons } = await import('../public/words.js'), o = (...l) => l.map((label) => ({ label })), claude = o('Yes', 'Yes, and always allow access to x from this project', 'Yes, and switch to auto mode', 'No');
  const yes = (command, more = {}, options = claude) => buttons({ kind: 'approval', sig: 's', command, options, ...more })?.yes;
  for (const c of ['npm test', 'git status', 'ls -la', 'node a.js 2>&1 | tail -5', 'python3 -m pytest -q', 'ls x 2>/dev/null', 'make &> /dev/null', 'git rm-cache']) assert.equal(yes(c), 0, c);
  for (const c of ['rm -r old', 'cd x && rm -f a', 'node a.js > out.txt', 'echo hi >> log', 'cp a b', 'mv a b', "sed -i 's/a/b/' f", 'find . -name x -delete', 'git reset --hard', 'git clean -fd', 'git checkout -- a', 'git push -f origin x', 'git push --force', 'psql -c "drop table t"', 'echo x | tee a.txt', 'ls > /dev/nullx', `echo ${'a'.repeat(160)}`])
    assert.equal(yes(c), -1, c);
  assert.equal(yes('npm test', { loss: { count: 2 } }), -1, 'TokTok found lines to lose'); assert.equal(yes('npm test', { part: true }), -1, 'the start of the command is not on the screen');
  assert.equal(yes(`echo ${'a'.repeat(155)}`), 0, 'a command of 160 characters fits in the notification');
  assert.equal(yes(null, { edit: { plus: 4, minus: 0, patch: true } }), 0); assert.equal(yes(null, { edit: { plus: 4, minus: 1, patch: true } }), -1); assert.equal(yes(null, { edit: { plus: 0, minus: 0, gone: true, patch: true } }), -1);
  assert.equal(yes(null, { edit: { plus: 4, minus: 0 } }), -1, 'a write of a whole file can replace a file that is there'); assert.equal(yes(null), -1, 'no command and no edit');
  assert.equal(yes('npm test', {}, o('Yes, allow always', 'No')), -1); assert.equal(yes('npm test', {}, [{ label: 'Yes', free: true }, { label: 'No' }]), -1);
  for (const [options, no] of [[o('Yes, proceed', "Yes, and don't ask again for this command", 'No, and tell Codex what to do differently'), 2], [o('Allow once', 'Allow always', 'Reject'), 2], [o('Run (once) (y)', 'Add Shell(npm) to allowlist? (tab)', 'Skip & tell the agent what to do instead (esc or n)'), 2], [o('Confirm', 'Cancel'), 1]])
    assert.equal(buttons({ kind: 'approval', sig: 's', command: 'npm test', options }).no, no, options[0].label);
  assert.equal(buttons({ kind: 'question', sig: 's', options: o('A', 'No') }), null); assert.equal(buttons({ kind: 'approval', sig: 's', command: 'rm x', options: o('Yes', 'Maybe') }), null);
});
test('no message if you answer at once, if the agent is snoozed, or if TokTok is open on that phone', async () => {
  let open = false; const { push, sent, sub } = setup({ open: (id) => open && id === 'one' }); push.set('one', { sub: sub(1) }); push.set('two', { sub: sub(2) });
  look(push, agent('working')); look(push, agent('waiting')); look(push, agent('working')); await wait(40); assert.equal(sent.length, 0);
  look(push, agent('waiting', { snoozed: true })); await wait(40); assert.equal(sent.length, 0);
  open = true; look(push, agent('waiting', { since: 5 })); await wait(40); assert.deepEqual(sent.map(([n]) => n), ['2']);
  open = false; await till(() => sent.length === 2); await wait(40); assert.deepEqual(sent.map(([n]) => n), ['2', '1'], 'it closed TokTok, or lost its line, and the agent still waits');
});
test('"off" on the computer stops all messages, and a phone with two codes gets one', async () => {
  let on = false; const { push, auth, sent, sub } = setup({ on: () => on }), same = sub(1); push.set('one', { sub: same }); push.set('two', { sub: same }); assert.equal(push.wanted, false);
  look(push, agent('working')); look(push, agent('waiting')); await wait(40); assert.equal(sent.length, 0); await assert.rejects(push.test('two'), /off on your computer/);
  on = true; assert.ok(push.wanted); look(push, agent('waiting', { since: 2 })); await till(() => sent.length); await wait(40); assert.equal(sent.length, 1); assert.deepEqual(auth.devices.map((d) => Boolean(d.push)), [false, true]);
});
test('no message for old questions if no terminal answered at the start, and none for a phone that you just removed', async () => {
  const { push, sent, sub } = setup(); push.set('one', { sub: sub(1) }); push.look({ agents: [], errors: ['iTerm2 does not answer'], blind: true }); look(push, agent('waiting')); await wait(40); assert.equal(sent.length, 0);
  const one = setup(); one.push.set('one', { sub: one.sub(1) }); const ill = { errors: ['iTerm2 does not answer'], blind: false }; one.push.look({ agents: [], ...ill }); one.push.look({ agents: [agent('waiting')], ...ill }); await till(() => one.sent.length); assert.equal(one.sent.length, 1, 'only one of two terminals does not answer');
  let n = 0; const b = setup({ again: [60], send: async () => { n++; return 0; } }); b.push.set('one', { sub: b.sub(1) }); look(b.push, agent('working')); look(b.push, agent('waiting')); await till(() => n); b.auth.remove('one'); await wait(120); assert.equal(n, 1);
});
test('a message when an agent finishes goes only to a phone that wants it', async () => {
  const { push, sent, sub } = setup(); push.set('one', { sub: sub(1) }); push.set('two', { sub: sub(2) }); push.set('two', { done: true }); assert.ok(push.now('two').done);
  look(push, agent('done')); look(push, agent('done')); await wait(40); assert.equal(sent.length, 0); look(push, agent('working')); look(push, agent('done'), agent('done', { key: 'new' })); await wait(40);
  assert.deepEqual(sent.map(([n, m]) => [n, m.title, m.count]), [['2', 'claude-code is finished', 0]]);
});
test('a lost phone gets no more messages, and a short fault of the network costs none', async () => {
  const answers = [0, 201, 410], { push, auth, sent, sub, saves } = setup({ send: async (p, k, m) => { sent.push(m.key); return answers.shift(); } }); push.set('one', { sub: sub(1) }); const n = saves();
  look(push, agent('working')); look(push, agent('waiting')); await till(() => sent.length === 2); assert.equal(sent.length, 2, 'it tries again');
  look(push, agent('waiting', { since: 2 })); await till(() => sent.length === 3 && !auth.devices[0].push); assert.equal(sent.length, 3); assert.equal(auth.devices[0].push, undefined); assert.equal(saves(), n + 1); assert.equal(push.wanted, false);
  await assert.rejects(push.test('one'), /off on this phone/); await assert.rejects(push.test('mac'), /on your phone/); assert.throws(() => push.set('mac', { sub: sub(1) }), /on your phone/); assert.throws(() => push.set('one', { done: true }), /off on this phone/);
  push.set('one', { sub: sub(1) }); auth.remove('one'); assert.equal(push.wanted, false, 'you removed the phone');
});

test('the certificate comes from Tailscale, and each fault says what to do', async () => {
  const pem = (what) => `-----BEGIN ${what}-----\nAAAA\n-----END ${what}-----`, both = `${pem('CERTIFICATE')}\n${pem('CERTIFICATE')}\n${pem('EC PRIVATE' + ' KEY')}\n`, names = { out: JSON.stringify({ CertDomains: ['My-Mac.example.ts.net'] }), err: '' };
  const tail = (cert, status = names) => async ([job]) => (job === 'status' ? status : { out: '', err: '', ...cert });
  assert.deepEqual(await certificate(tail({ out: both })), { name: 'My-Mac.example.ts.net', cert: `${pem('CERTIFICATE')}\n${pem('CERTIFICATE')}`, key: pem('EC PRIVATE' + ' KEY') }); assert.equal(certParts(pem('CERTIFICATE')), null);
  await assert.rejects(certificate(tail({}, { out: '{"CertDomains":null}', err: '' })), /admin\/dns/); await assert.rejects(certificate(tail({ failed: true, err: 'Access denied: cert access denied' })), /--operator/); await assert.rejects(certificate(tail({ failed: true, err: 'one\nrate limit' })), /rate limit/); await assert.rejects(certificate(tail({}, { failed: true, out: '', err: '' })), /does not answer/);
});
test('the first program of Tailscale that works counts', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'toktok-')), file = (n, text) => { const f = path.join(dir, n); writeFileSync(f, `#!/bin/sh\n${text}\n`, { mode: 0o755 }); return f; }, bad = file('bad', 'echo no service >&2; exit 1'), good = file('good', 'echo "$1 works"');
  assert.equal((await tail(['status'], 20000, [path.join(dir, 'none'), bad, good])).out, 'status works\n'); const r = await tail(['status'], 20000, [bad, path.join(dir, 'none')]); assert.deepEqual([r.failed, r.err], [true, 'no service\n']);
});
test('the encrypted address opens next to the plain one, and only while you want it', async () => {
  const text = execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', '-', '-subj', '/CN=localhost', '-days', '2'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  let cfg = clean(), works = false; const phone = new Phone({ make: (c) => (c ? https : http).createServer(c ?? {}, (q, r) => r.end(q.socket.encrypted ? 'safe' : 'plain')), port: 0, getConfig: () => cfg, setConfig: (c) => (cfg = clean({ ...cfg, ...c })), name: async () => '', find: { tailscale: async () => ({ ip: '127.0.0.1', mask: '255.255.255.255' }), certificate: async () => { if (!works) throw new Error('not yet'); return { name: 'My-Mac.example.ts.net', ...certParts(text) }; } } });
  const until = async (state) => { for (let i = 0; i < 100 && phone.secure !== state; i++) await wait(10); assert.equal(phone.secure, state); };
  await phone.set('tailscale'); assert.equal(phone.secure, 'off'); assert.match(phone.address(), /^http:\/\/127/);
  await phone.setSecure(true); await until('failed'); assert.equal(phone.lockError, 'not yet'); assert.equal(phone.state, 'on', 'the plain address works as before');
  works = true; await phone.setSecure(true); await until('on'); const [, host] = phone.hosts(), port = +host.split(':')[1]; assert.match(host, /^my-mac\.example\.ts\.net:\d+$/); assert.equal(phone.nice(), `https://${host}`); assert.equal(phone.address(), `https://${host}`);
  assert.equal(await new Promise((ok, no) => https.get({ host: '127.0.0.1', servername: 'localhost', port, ca: certParts(text).cert, agent: false }, (r) => r.on('data', (d) => ok(String(d)))).on('error', no)), 'safe');
  await phone.setSecure(false); assert.equal(phone.secure, 'off'); assert.equal(phone.hosts().length, 1); assert.match(phone.nice(), /^http:/); await phone.set('off');
});
test('a write of a whole file is no patch, so it gets no Approve, also from another computer', async () => {
  const F = await import('../src/facts.js'), { agent } = await import('../src/computers.js');
  assert.equal(F.edit('a.js', 'const a = 1;', 'const a = 1;\nconst b = 2;').patch, true, 'an edit with the old text');
  assert.equal(F.edit('a.js', '', 'all of the file').patch, undefined, 'a write: the log does not know what was in the file');
  assert.equal(F.editFromDiff('a.js', '@@ -1,1 +1,2 @@\n a\n+b').patch, true, 'a diff with lines around the change');
  assert.equal(F.editFromDiff('a.js', '@@ -0,0 +1,2 @@\n+a\n+b').patch, undefined, 'a diff of a whole file');
  const far = (edit) => agent({ key: 'claude-1', kind: 'claude', menu: { kind: 'approval', title: 'Edit a.js', sig: 's', edit, options: [{ label: 'Yes' }, { label: 'No' }] } }, { id: '0123abcd', name: 'Box' }).menu.edit.patch;
  assert.equal(far({ file: 'a.js', plus: 1, minus: 0, patch: true }), true, 'another computer sends the patch'); assert.equal(far({ file: 'a.js', plus: 1, minus: 0 }), false, 'an older one does not, so no Approve');
});
