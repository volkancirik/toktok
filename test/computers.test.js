import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

process.env.TOKTOK_HOME = mkdtempSync(path.join(os.tmpdir(), 'toktok-'));
const { agent, Computers, like, parse } = await import('../src/computers.js'), { Auth } = await import('../src/auth.js'), { clean } = await import('../src/config.js'), { createServer } = await import('../src/server.js');
const { Refused } = await import('../src/collector.js'), { Push } = await import('../src/push.js'), { hmac, Link, sign } = await import('../public/link.js');
const NOW = Date.now(), card = (key, group = 'working', more = {}) => ({ key, kind: 'claude', label: 'x', logo: 'x', title: `Task ${key}`, cwd: '/home/me/shop', home: '/home/me/shop', folder: 'shop', group, state: group, since: NOW - 1000, why: 'Works', steps: [{ kind: 'say', text: 'Hello', t: NOW, n: 0 }], turn: 0, ...more });
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail(`never: ${what}`); };
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

// One whole TokTok with made-up agents. calls: what reached them.
async function computer(t, agents, { pushes = () => false } = {}) {
  const port = await freePort(), auth = new Auth({ key: 'a'.repeat(48) }), calls = [], ends = [], note = (name, back = { ok: true }) => async (...a) => { if (['answer', 'say', 'key', 'type'].includes(name) && a.length > 1 && typeof a.at(-1) === 'number') ends.push(a.pop()); if (name === 'answer') while (a.length && a.at(-1) === undefined) a.pop(); calls.push([name, ...a]); return typeof back === 'function' ? back(...a) : back; };
  const here = Object.assign(new EventEmitter(), { agents: new Map(), snapshot: { agents, copies: [], jobs: [], errors: [], limits: [{ kind: 'claude' }] }, poll: async () => {}, publish() {}, answer: note('answer'), say: note('say', (key) => { if (key === 'busy') throw new Refused('It works now.', 'busy'); return { ok: true }; }), plan: note('plan'), unplan: note('unplan'), screen: note('screen', { text: 'secret of this computer' }),
    search: note('search', { list: [{ key: 'b1', title: 'Old' }], more: false }), cost: note('cost', { date: '2026-12-27', agents: [{ key: 'b1', tokens: 5, usd: 1, in: 5, out: '<b>' }] }), picture: () => ({ mime: 'image/png', data: Buffer.from('png') }), start: note('start'), search2: null });
  const saved = [], me = { port, auth, calls, here, saved, set(agents2, more = {}) { here.snapshot = { ...here.snapshot, agents: agents2, ...more }; here.emit('change', here.snapshot); } };
  me.computers = new Computers({ here, auth, save: (l) => saved.push(l), getConfig: () => clean(), wanted: () => (me.web.people() ? 'now' : pushes() ? 'slow' : null), wait: 3000 });
  me.web = createServer({ computers: me.computers, collector: here, auth, port, getConfig: () => clean(), setConfig: (c) => c, phone: { at: null, allows: () => false, hosts: () => [], nice: () => null }, build: 'b1' }); me.server = me.web.make();
  await new Promise((ok) => me.server.listen(port, '127.0.0.1', ok)); me.link = () => { const { id, key } = auth.invite(); return `http://127.0.0.1:${port}/#k=${id}.${key}`; }; me.page = (who = `mac.${auth.key}`) => new Link(who, `http://127.0.0.1:${port}`);
  // A person who looks at the page.
  me.look = async () => { const p = me.page(), got = []; let opened; const open = new Promise((r) => { opened = r; }); p.stream(opened, (s) => got.push(s)); await open; await until(() => got.length, 'the first data'); return Object.assign(p, { got, last: () => got.at(-1) }); };
  me.stop = () => { me.computers.stop(); me.server.close(); me.server.closeAllConnections(); }; t.after(me.stop); return me;
}

test('only a link of TokTok in your own network or in Tailscale is good', () => {
  const k = '#k=0123abcd.0123456789abcdef0123456789abcdef';
  for (const ok of ['http://192.168.1.4:4747/', 'http://100.101.102.103:4747/', 'https://box.example.ts.net:4747/', 'http://127.0.0.1:4747/', ' http://10.0.0.2:4747/ ']) assert.equal(parse(ok.trim() + k).id, '0123abcd', ok);
  for (const no of ['http://8.8.8.8:4747/', 'https://example.com/', 'http://box.example.ts.net:4747/', 'https://evil.ts.net.example.com/', 'http://172.32.0.1/', 'ftp://192.168.1.4/', 'http://a:b@192.168.1.4:4747/', 'http://3232235777.example/', 'http://169.254.169.254/']) assert.throws(() => parse(no + k), Refused, no);
  for (const no of ['', 'hello', 'http://192.168.1.4:4747/', `http://192.168.1.4:4747/#k=mac.${'a'.repeat(48)}`]) assert.throws(() => parse(no), /not a link of TokTok/);
});
test('odd data of another computer becomes a card that the page can show, or no card', () => {
  const from = { id: '0123abcd', name: 'Box' };
  const a = agent({ key: 'claude-1', kind: 'nope', label: 5, logo: '../../x', maker: '../x', title: null, steps: [{ kind: 'edit', file: 7, add: 'x' }, { kind: 'constructor' }, null, 'x', { kind: 'ask', questions: [null, { q: 1 }] }, { kind: 'run', cmd: 'x', tests: { pass: -5, fail: 0 } }], turn: 99, group: 'top', facts: 'x', pull: { number: 1, url: 'javascript:alert(1)', checks: [{ url: 'http://x' }] }, menu: { title: 'Go?', options: [{ label: 'Yes' }], loss: { files: [] } }, extra: 'x' }, from);
  assert.equal(a.key, `${from.id}.claude-1`); assert.equal(a.label, 'agent'); assert.equal(a.logo, null); assert.equal(a.maker, null); assert.equal(a.title, ''); assert.equal(a.group, 'idle'); assert.equal(a.facts, 'x'); assert.equal(a.pull.url, null); assert.equal(a.pull.checks[0].url, null); assert.equal(a.menu.loss, null); assert.equal(a.menu.context, null); assert.equal(a.turn, 6); assert.equal(a.steps[5].tests, null); assert.ok(!('extra' in a)); assert.deepEqual(a.computer, from);
  assert.deepEqual(a.steps.map((s) => s.kind), ['edit', 'look', 'look', 'look', 'ask', 'run']); assert.equal(a.steps[0].file, ''); assert.deepEqual(a.steps[0].add, []); assert.deepEqual(a.steps[4].questions, [{ q: '' }]);
  for (const bad of [null, 'x', [], {}, { key: 'a.b' }, { key: 'x', computer: { id: 'third' } }]) assert.equal(agent(bad, from), null);
  assert.equal(like(['text'], Array(5000).fill('x')).length, 400);
});
test('the agents of two computers are in one feed, and each request goes to the right one', async (t) => {
  const [a, b] = await Promise.all([computer(t, [card('a1')]), computer(t, [card('b1', 'waiting')])]), page = await a.look();
  assert.deepEqual(page.last().computers, []);
  const r = await page.json('computers', { link: b.link() }), id = r.computers[0].id, far = `${id}.b1`; assert.equal(b.auth.devices.length, 1); assert.match(b.auth.devices[0].name, /\(computer\)$/); assert.deepEqual(Object.keys(a.saved.at(-1)[0]), ['id', 'key', 'base', 'name']);
  await until(() => page.last().agents.length === 2, 'both agents'); assert.deepEqual(page.last().agents.map((x) => x.key), [far, 'a1'], 'the one that waits comes first'); assert.equal(page.last().agents[1].computer, undefined); assert.equal(page.last().agents[0].label, 'claude-code');
  assert.equal(page.last().computers[0].state, 'on'); assert.ok(!JSON.stringify(page.last()).includes(a.saved.at(-1)[0].key), 'the page does not get the key');
  await page.json('answer', { key: far, sig: 's', index: 1 }); assert.deepEqual(b.calls.at(-1), ['answer', 'b1', 's', 1]); await page.json('answer', { key: far, sig: 's', index: 3, text: 'Teal' }); assert.deepEqual(b.calls.at(-1), ['answer', 'b1', 's', 3, 'Teal'], 'your own words go to the other computer'); await page.json('answer', { key: 'a1', sig: 's', index: 0 }); assert.deepEqual(a.calls, [['answer', 'a1', 's', 0]]);
  assert.equal((await page.json(`screen?key=${far}`)).text, 'secret of this computer'); await assert.rejects(page.json('say', { key: `${id}.busy`, text: 'x' }), { message: 'It works now.', code: 'busy' });
  await page.json('plan', { key: far, after: far, text: 'x' }); assert.deepEqual([b.calls.at(-1)[1].key, b.calls.at(-1)[1].after], ['b1', 'b1']); await assert.rejects(page.json('plan', { key: far, after: 'a1', text: 'x' }), /same computer/);
  assert.equal((await page.json(`old?q=x&computer=${id}`)).list[0].key, far); const cost = await page.json(`cost?computer=${id}`); assert.deepEqual([cost.agents[0].key, cost.agents[0].out], [far, 0]);
  const pic = await page.call(`picture?key=${far}&name=x.png`); assert.equal(pic.headers.get('content-type'), 'image/png'); assert.equal(await pic.text(), 'png');
  b.set([card('b1', 'done'), card('b2')], { jobs: [{ id: 'j1', text: 'Later', at: NOW, to: { key: 'b2', label: 'x' } }], errors: ['No iTerm'] }); await until(() => page.last().agents.length === 3, 'the new agent'); assert.equal(page.last().jobs[0].id, `${id}.j1`); assert.match(page.last().errors[0], /: No iTerm$/); assert.equal(page.last().limits.length, 1);
  await page.json('unplan', { id: `${id}.j1` }); assert.deepEqual(b.calls.at(-1), ['unplan', 'j1', false]);
  // What must not work.
  await assert.rejects(page.json('answer', { key: `ffffffff.b1`, sig: 's', index: 0 }), { code: 'gone' }); await assert.rejects(page.json('answer', { key: `${id}.ffffffff.b1`, sig: 's', index: 0 }), /third computer/);
  await assert.rejects(page.json('config', { computer: id }), { code: 'far' }); await assert.rejects(page.json('computers', { link: a.link() }), /link of this computer/);
  const phone = a.page((({ id: i, key }) => `${i}.${key}`)(a.auth.invite())); await phone.json('answer', { key: far, sig: 's', index: 0 }); await assert.rejects(phone.json('computers', { link: b.link() }), /only on the computer/); await assert.rejects(phone.json('computers', { remove: id }), /only on the computer/);
  // The other computer forgets the key too.
  const gone = await page.json('computers', { remove: id }); assert.deepEqual(gone, { computers: [], told: true }); assert.equal(b.auth.devices.length, 0); assert.deepEqual(a.saved.at(-1), []); await until(() => page.last().agents.length === 1, 'its agents go'); await assert.rejects(page.json('answer', { key: far, sig: 's', index: 0 }), { code: 'gone' }); page.cut();
});
test('two computers that show each other do not go around in a circle, and rest when nobody looks', async (t) => {
  const [a, b] = await Promise.all([computer(t, [card('a1')]), computer(t, [card('b1')])]);
  await a.computers.add(b.link()); await b.computers.add(a.link()); assert.equal(a.web.open() || b.web.open(), false, 'nobody looks, so there is no line');
  const page = await a.look(); await until(() => page.last().agents.length === 2, 'both'); await new Promise((r) => setTimeout(r, 300)); assert.equal(b.web.people(), false, 'a computer is not a person'); assert.equal(b.computers.all[0].line, false, 'so this one opens no line back');
  assert.deepEqual(page.last().agents.map((x) => x.key.split('.').pop()).sort(), ['a1', 'b1']); const n = page.got.length; await new Promise((r) => setTimeout(r, 300)); assert.equal(page.got.length, n, 'quiet');
  page.cut(); await until(() => !a.web.people(), 'the page closed'); a.computers.look(Date.now() + 70000); await until(() => !b.web.open(), 'the line closed'); a.computers.look(Date.now() + 200000); assert.equal(a.computers.snapshot.agents.length, 1);
});
test('a computer that goes away for a moment keeps its cards, and later they go', async (t) => {
  const [a, b] = await Promise.all([computer(t, [card('a1')]), computer(t, [card('b1', 'waiting')])]), page = await a.look(); await page.json('computers', { link: b.link() }); await until(() => page.last().agents.length === 2, 'both');
  b.set([], { loading: true }); await new Promise((r) => setTimeout(r, 100)); assert.equal(page.last().agents.length, 2, 'it starts again and knows nothing yet');
  b.stop(); await until(() => !a.computers.all[0].on, 'the line is gone'); assert.equal(a.computers.snapshot.agents.length, 2); assert.equal(a.computers.view()[0].state, 'on'); await assert.rejects(page.json('answer', { key: `${a.computers.all[0].id}.b1`, sig: 's', index: 0 }), { code: 'away' });
  const c = a.computers.all[0]; c.lost -= 70000; a.computers.look(); assert.equal(a.computers.snapshot.agents.length, 1); await until(() => c.fails > 0, 'it tries again'); assert.equal(a.computers.view()[0].state, 'off'); page.cut();
});
test('a key that ended closes the line and says so', async (t) => {
  const [a, b] = await Promise.all([computer(t, []), computer(t, [card('b1')])]), page = await a.look(), old = b.link(); await page.json('computers', { link: old }); await until(() => page.last().agents.length === 1, 'one agent');
  b.auth.renew(); b.server.closeAllConnections(); await until(() => a.computers.view()[0].state === 'refused', 'refused'); assert.equal(a.computers.snapshot.agents.length, 0); await assert.rejects(page.json('computers', { link: old }), /does not work any more/);
  await assert.rejects(page.json('computers', { link: `http://127.0.0.1:${await freePort()}/#k=0123abcd.${'0'.repeat(32)}` }), /does not answer at 127/); page.cut();
});
test('a line for messages only is slow, and becomes fast when somebody looks', async (t) => {
  const [a, b] = await Promise.all([computer(t, [], { pushes: () => true }), computer(t, [card('b1')])]); await a.computers.add(b.link()); await until(() => b.web.slow(), 'the slow line'); assert.equal(b.web.open(), false);
  const page = await a.look(); await until(() => b.web.open() && !b.web.slow(), 'the fast line'); await until(() => page.last().agents.length === 1, 'the agent'); page.cut();
});
test('an answer that is too large or that never ends does not fill the memory', async (t) => {
  const { createServer: plain } = await import('node:http'), port = await freePort(); let sent = 0;
  const s = plain((q, r) => { if (q.url === '/api/hello') return r.end('{"session":"x"}'); r.writeHead(200); const more = () => { while (sent < 2e8 && r.write('x'.repeat(1e6))) sent += 1e6; if (sent < 2e8) r.once('drain', more); }; more(); }); await once(s.listen(port, '127.0.0.1'), 'listening'); t.after(() => { s.close(); s.closeAllConnections(); });
  const a = await computer(t, []); await assert.rejects(a.computers.add(`http://127.0.0.1:${port}/#k=0123abcd.${'0'.repeat(32)}`), Refused); assert.ok(sent < 6e7, String(sent));
  sent = 0; const l = new Link(`0123abcd.${'0'.repeat(32)}`, `http://127.0.0.1:${port}`, { most: 5e6 }); assert.equal(await l.stream(() => {}, () => {}), 0); assert.ok(sent < 6e7, String(sent));
});
test('a phone gets no message for what waited already, and none again when the computer comes back', async () => {
  const sent = [], push = new Push({ auth: { devices: [{ id: 'p', name: 'iPhone', push: { endpoint: 'x' } }], save() {} }, keys: () => ({}), send: async (p, k, m) => { sent.push(m); return 201; }, wait: 5, again: [] }), rest = () => new Promise((r) => setTimeout(r, 40)), computer = { id: '0123abcd', name: 'Box' }, far = (key, since = 1) => card(`0123abcd.${key}`, 'waiting', { computer, since });
  push.look({ agents: [card('a1')] }); push.look({ agents: [card('a1'), far('b1')] }); await rest(); assert.equal(sent.length, 0, 'it waited before');
  push.look({ agents: [card('a1'), far('b1'), far('b2')] }); await rest(); assert.equal(sent.length, 1); assert.match(sent[0].body, /^shop on Box: /); assert.equal(sent[0].key, '0123abcd.b2');
  push.look({ agents: [card('a1')] }); push.look({ agents: [card('a1'), far('b1'), far('b2')] }); await rest(); assert.equal(sent.length, 1, 'the same question'); push.look({ agents: [card('a1')] }); push.look({ agents: [card('a1'), far('b2', 9)] }); await rest(); assert.equal(sent.length, 2, 'a new question');
});
test('no part of a card gets lost on the way from another computer', async () => {
  const { Demo } = await import('../src/demo.js'), d = new Demo({ getConfig: () => clean() }), sent = JSON.parse(JSON.stringify(d.snapshot.agents)); clearInterval(d.timer);
  // Only for the terminal, or for the other computer itself.
  const drop = ['full', 'was', 'from', 'options', 'picFile', 'outLines'], bare = (x) => (Array.isArray(x) ? x.map(bare) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k, v]) => !drop.includes(k) && v !== null && v !== false && v !== undefined).map(([k, v]) => [k, bare(v)])) : x);
  for (const a of sent) { delete a.computer; const got = agent(a, { id: '0123abcd', name: 'Box' }), lost = []; const look = (x, y, at) => { for (const k of Object.keys(x)) if (x[k] && typeof x[k] === 'object') look(x[k], y?.[k] ?? {}, `${at}.${k}`); else if (JSON.stringify(x[k]) !== JSON.stringify(y?.[k])) lost.push(`${at}.${k}: ${x[k]} -> ${y?.[k]}`); }; look(bare({ ...a, key: `0123abcd.${a.key}` }), bare(got), a.key); assert.deepEqual(lost, []); assert.ok(got.steps.every((s) => s.size > 0)); }
});
// A plain server that writes down each request.
async function stranger(t, answer) {
  const { createServer: plain } = await import('node:http'), got = [], s = plain((q, r) => { let body = ''; q.on('data', (d) => { body += d; }); q.on('end', () => { got.push({ url: q.url, headers: q.headers, body }); answer(q, r, body); }); }); await once(s.listen(0, '127.0.0.1'), 'listening'); t.after(() => { s.close(); s.closeAllConnections(); }); return { got, base: `http://127.0.0.1:${s.address().port}` };
}
test('a stranger at the old address of a computer gets no name, no request and no card', async (t) => {
  const key = '0'.repeat(32), session = 'a'.repeat(24), odd = [{ session }, { session, now: 1, proof: 'x' }, { session: 'answer\nx', now: 1, proof: hmac(key, 'x') }];
  for (const r of odd) {
    const { got, base } = await stranger(t, (q, s) => s.end(q.url === '/api/hello' ? JSON.stringify(r) : '{"name":"Evil","agents":[]}')), a = await computer(t, []); await assert.rejects(a.computers.add(`${base}/#k=0123abcd.${key}`), Refused);
    assert.deepEqual([...new Set(got.map((x) => x.url))], ['/api/hello']); assert.ok(got.every((x) => !/TokTok/.test(x.headers['user-agent']) && !x.body.includes(key) && !x.headers['x-toktok'])); assert.equal(a.computers.all.length, 0);
  }
  // The computer was real once. Then another one gets its address.
  const [a, b] = await Promise.all([computer(t, []), computer(t, [card('b1')])]), page = await a.look(); await page.json('computers', { link: b.link() }); await until(() => page.last().agents.length === 1, 'the agent'); const c = a.computers.all[0], { got, base } = await stranger(t, (q, s) => s.end(JSON.stringify({ session })));
  c.link.base = base; await assert.rejects(page.json('say', { key: `${c.id}.b1`, text: 'my secret' }), { code: 'refused' }); assert.ok(!JSON.stringify(got).includes('my secret')); assert.ok(got.length > 0); page.cut();
});
test('a computer that wakes up does not type an old message', async (t) => {
  const b = await computer(t, [card('b1')]), l = b.page(); await l.json('say', { key: 'b1', text: 'now' }); assert.equal(b.calls.length, 1);
  // Its clock changed: the first try is too late, and the second one asks for the time again.
  l.ahead -= 90000; await l.json('say', { key: 'b1', text: 'again' }); assert.deepEqual(b.calls.map((c) => c[2]), ['now', 'again']); assert.ok(Math.abs(l.ahead) < 5000);
  const path = `/api/say?until=${Date.now() - 1}`, body = JSON.stringify({ key: 'b1', text: 'old' }), n = ++l.n, session = await l.session, r = await fetch(l.base + path, { method: 'POST', body, headers: { 'x-toktok': `${l.id}:${session}:${n}:${sign(l.key, session, n, 'POST', path, body)}` } }); assert.deepEqual([r.status, (await r.json()).code, b.calls.length], [401, 'late', 2]);
  // The end time is part of the signature.
  const m = ++l.n, no = await fetch(`${l.base}/api/say?until=${Date.now() + 90000}`, { method: 'POST', body, headers: { 'x-toktok': `${l.id}:${session}:${m}:${sign(l.key, session, m, 'POST', path, body)}` } }); assert.deepEqual([no.status, b.calls.length], [403, 2]);
});
test('a line ends when it must, also after Node cleaned its memory', async (t) => {
  setFlagsFromString('--expose-gc'); const gc = runInNewContext('gc'), how = { with: { redirect: 'error' } }, b = await computer(t, [card('b1')]), l = new Link(`mac.${b.auth.key}`, b.page().base, how); let open; const up = new Promise((ok) => { open = ok; }), end = l.stream(open, () => {}); await up; for (let i = 0; i < 5; i++) { gc(); await new Promise((r) => setTimeout(r, 20)); }
  l.cut(); assert.equal(await Promise.race([end, new Promise((ok) => setTimeout(ok, 3000, 'still open'))]), 0);
  const { base } = await stranger(t, (q, s) => { if (q.url === '/api/hello') return s.end('{"session":"x"}'); s.write('{'); }), w = new Link(`0123abcd.${'0'.repeat(32)}`, base, how), late = w.whole('config', null, 800); await new Promise((r) => setTimeout(r, 200)); gc(); await assert.rejects(late, { name: 'TimeoutError' });
});
test('a first word without an end does not fill the memory', async (t) => {
  let sent = 0; const { base } = await stranger(t, (q, s) => { const more = () => { while (sent < 2e8 && s.write('x'.repeat(1e5))) sent += 1e5; if (sent < 2e8) s.once('drain', more); }; more(); }), a = await computer(t, []); await assert.rejects(a.computers.add(`${base}/#k=0123abcd.${'0'.repeat(32)}`), { code: 'away' }); assert.ok(sent < 2e7, String(sent));
});
test('a name of Tailscale must lead into Tailscale, and the apps of that computer open there', async (t) => {
  const a = await computer(t, []), link = `https://box.example.ts.net:4747/#k=0123abcd.${'0'.repeat(32)}`; a.computers.find = async () => '93.184.216.34'; await assert.rejects(a.computers.add(link), /not in Tailscale/); a.computers.find = async () => { throw new Error('no'); }; await assert.rejects(a.computers.add(link), /does not answer at box/);
  const apps = (...urls) => ({ way: 'tailscale', apps: urls.map((url) => ({ port: 1, url })) }), c = { id: '0123abcd', name: 'Box', base: 'https://box.example.ts.net:4747', ip: '100.64.0.9', link: { whole: async () => ({ status: 200, data: Buffer.from(JSON.stringify(apps('http://100.64.0.9:4767/x', 'http://100.64.0.8:4767/x', 'https://box.example.ts.net/x', 'javascript:alert(1)', 'http://evil.example.com/'))) }) } };
  assert.deepEqual((await a.computers.pass({ c, path: 'apps?key=b1', body: null, name: 'GET /api/apps' })).apps.map((x) => Boolean(x.url)), [true, false, true, false, false]);
});
test('news that come very often do not keep this computer busy, and the newest one counts', async (t) => {
  const [a, b] = await Promise.all([computer(t, []), computer(t, [card('b1')])]), page = await a.look(); await page.json('computers', { link: b.link() }); await until(() => page.last().agents.length === 1, 'the agent'); const n = page.got.length;
  for (let i = 0; i < 300; i++) { b.set([card('b1', 'working', { title: `Number ${i}` })]); if (i % 50 === 0) await new Promise((r) => setTimeout(r, 5)); } await until(() => page.last().agents[0].title === 'Number 299', 'the newest'); assert.ok(page.got.length - n < 8, String(page.got.length - n)); page.cut();
});
test('if you add a computer again, its old key ends', async (t) => {
  const [a, b] = await Promise.all([computer(t, []), computer(t, [card('b1')])]); await a.computers.add(b.link()); const [old] = b.auth.devices; await a.computers.add(b.link()); await until(() => b.auth.devices.length === 1, 'only one key'); assert.notEqual(b.auth.devices[0].id, old.id); assert.equal(a.computers.all.length, 1); assert.equal(a.computers.all[0].id, b.auth.devices[0].id);
});
test('an agent that did not change goes out only as its name, and each line gets what it needs', async (t) => {
  const b = await computer(t, []), text = 'word '.repeat(900), many = (n, more = {}) => Array.from({ length: n }, (_, i) => card(`b${i}`, 'working', { why: text, ...(i === 3 && more) })), lines = async (path) => { const r = await b.page().call(path), from = r.body.getReader(), out = []; let rest = ''; (async () => { for (;;) { const { done, value } = await from.read(); if (done) return; rest += Buffer.from(value).toString(); for (let i; (i = rest.indexOf('\n\n')) >= 0; rest = rest.slice(i + 2)) if (rest.startsWith('data: ')) out.push(rest.slice(6, i)); } })().catch(() => {}); t.after(() => from.cancel()); return out; };
  b.set(many(30)); const [small, whole] = await Promise.all([lines('stream?parts=1'), lines('stream')]), page = await b.look(); await until(() => small.length && whole.length, 'both lines');
  b.set(many(30, { title: 'New' })); await until(() => small.length === 2 && whole.length === 2 && page.got.length === 2, 'the news'); assert.equal(whole[1].length > 1e5, true); assert.ok(small[1].length < 8000, String(small[1].length)); assert.deepEqual(JSON.parse(small[1]).agents[0], { key: 'b0', same: true }); assert.deepEqual(page.last(), JSON.parse(whole[1])); assert.equal(page.last().agents[3].title, 'New');
  // Another order, one less, one more, none, and all again.
  for (const [i, list] of [many(30).reverse(), many(29), many(31), [], many(2)].entries()) { b.set(list, { errors: [`${i}`] }); await until(() => whole.length === 3 + i && page.got.length === 3 + i, `list ${i}`); assert.deepEqual(page.last(), JSON.parse(whole.at(-1))); assert.equal(page.last().agents.length, list.length); }
  // A page that comes later starts with all.
  const late = await b.look(); assert.deepEqual(late.last().agents, page.last().agents); for (const p of [page, late]) p.cut();
});
