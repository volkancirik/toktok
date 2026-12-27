// Opens the page in a real Chrome, taps like a user, and fails on each error that the browser reports. It talks to Chrome directly, so it needs no package.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Link } from '../public/link.js';
import { demo, freePort, temp, until, wait } from './start.js';

const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((f) => f && existsSync(f));
if (!chrome) { console.error('This check needs Google Chrome. Set CHROME to its path.'); process.exit(1); }
const pictures = process.env.PICTURES || temp('pictures', true); mkdirSync(pictures, { recursive: true });
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--mute-audio', '--ignore-certificate-errors', ...(process.env.CI ? ['--no-sandbox'] : []), `--user-data-dir=${temp('chrome')}`, 'about:blank']);
let log = ''; browser.stderr.on('data', (d) => (log += d));
const wsUrl = await until('Chrome starts', () => log.match(/listening on (ws:\S+)/)?.[1], 60000).catch((e) => { console.error(e.message, log.slice(-1500)); process.exit(1); }), ws = new WebSocket(wsUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });

let id = 0; const open = new Map(), pages = new Map(), workers = new Map();
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data), errors = pages.get(m.sessionId);
  if (m.method === 'ServiceWorker.workerRegistrationUpdated') for (const r of m.params.registrations) workers.set(new URL(r.scopeURL).origin, r.registrationId);
  if (m.id) { const [ok, no] = open.get(m.id); open.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors?.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors?.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
};
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { open.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });

const SIZES = { computer: { width: 1280, height: 900 }, phone: { width: 390, height: 844, mobile: true } };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1', ANDROID = 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';
async function visit(name, size, url, { allowed = null, agent = IPHONE, first = '', permissions } = {}) {
  const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true }), errors = [];
  pages.set(s, errors); for (const d of ['Runtime', 'Log', 'Page']) await send(`${d}.enable`, {}, s);
  await send('Emulation.setDeviceMetricsOverride', { deviceScaleFactor: 1, mobile: false, ...SIZES[size] }, s);
  if (size === 'phone') await send('Emulation.setUserAgentOverride', { userAgent: agent }, s);
  if (first) await send('Page.addScriptToEvaluateOnNewDocument', { source: first }, s);
  if (permissions) { await send('Browser.grantPermissions', { origin: new URL(url).origin, permissions, browserContextId }); await send('ServiceWorker.enable', {}, s); }
  await send('Page.navigate', { url }, s);
  const js = async (code) => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const p = {
    session: s, js, see: (what, code) => until(`${name}: ${what}`, () => js(code).catch(() => false)).catch(async (e) => { await p.picture('failed').catch(() => {}); throw e; }),
    // A real press at the middle of the element, so a thing that lies over it also fails the check. It waits until the element stands still.
    async tap(what, find) {
      const at = await p.see(what, `(() => { const e = ${find}; if (!e || document.getAnimations().some((m) => m.playState === 'running' && m.effect.getTiming().iterations !== Infinity && m.effect.target?.contains(e))) return; const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return e.contains(document.elementFromPoint(x, y)) && { x, y }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }, s);
    },
    async press(key) { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, ...(key.length === 1 && type === 'keyDown' && { text: key }) }, s); },
    async picture(what) { await js("Promise.race([new Promise((r) => setTimeout(r, 1500)), Promise.all(document.getAnimations().filter((m) => m.effect.getTiming().iterations !== Infinity).map((m) => m.finished))]).then(() => 1, () => 1)"); assert.doesNotMatch(await js('document.body.innerText'), /^\s*(false|undefined|null|NaN)\s*$|\[object /m, `${name}: a value that is no text for people`); const { data } = await send('Page.captureScreenshot', {}, s); writeFileSync(path.join(pictures, `${[name, what].join(' ').trim().replaceAll(' ', '-')}.png`), Buffer.from(data, 'base64')); },
    async end() {
      await p.picture('');
      assert.ok(await js('document.scrollingElement.scrollWidth <= innerWidth'), `${name}: the page scrolls to the side`);
      assert.deepEqual(errors.filter((e) => !allowed?.test(e)), [], `${name}: the browser reports errors`); await send('Target.closeTarget', { targetId }); console.log(`ok: ${name}`);
    },
  };
  return p;
}
const button = (text, inside = 'document') => `[...${inside}.querySelectorAll('button')].find((b) => b.textContent.includes('${text}') && b.offsetParent)`;
const badge = "+(document.querySelector('.badge')?.textContent || 0)";

const t = await demo(), web = (name) => pathToFileURL(path.resolve('docs', name)).href;
async function use(name, size, url) {
  const p = await visit(name, size, url);
  await p.see('a card with choices', "document.querySelector('.card .opt')");
  if (size === 'phone' && !url.startsWith('http://127')) await p.tap('the tip for the phone', button('OK'));
  else assert.equal(await p.js('location.hash'), '', 'the key must not stay in the address');
  const before = await p.js(badge); assert.ok(before > 0, 'agents wait'); await wait(600);
  await p.tap('a choice', "document.querySelector('.card .opt')"); await p.see('the agent got the answer', `${badge} < ${before}`);
  // A command: suggestions, color, its window, and the key that closes the window.
  await p.press('c'); await p.tap('the button for commands', "document.querySelector('[aria-label^=Commands]')"); await p.see('the list of commands', "document.querySelectorAll('.suggest button').length > 9");
  await p.js("(() => { const t = document.querySelector('.field textarea'); t.value = '/usa'; t.dispatchEvent(new Event('input')); })()"); await p.see('the best name', "document.querySelector('.suggest .on b')?.textContent === '/usage'");
  await p.tap('the suggestion', "document.querySelector('.suggest .on')"); await p.see('the command in color', "document.querySelector('.field.on .cmdword')?.textContent === '/usage'"); await p.picture('command');
  await p.tap('Send', "document.querySelector('[aria-label=Send]')"); await p.see('the window with a bar', "document.querySelector('.chat .meter b')?.style.width === '38%' && !document.querySelector('.wkeys').hidden"); await p.picture('window');
  await p.tap('Close', button('Close', "document.querySelector('.wkeys')")); await p.see('the window is closed, and its text stays', "document.querySelector('.wkeys').hidden && document.querySelector('.chat .meter')");
  // A picture with a saved reply. The chat shows it as it came back from the server.
  const { result } = await send('Runtime.evaluate', { expression: "document.querySelector('.write input')" }, p.session); await send('DOM.setFileInputFiles', { files: [path.resolve('public/icon-180.png')], objectId: result.objectId }, p.session);
  await p.see('the picture above the input line', "document.querySelector('.photo img')?.naturalWidth === 180"); await p.picture('photo');
  await p.tap('a saved reply', button('Run the tests', "document.querySelector('.quick')")); await p.see('the picture in the chat', "[...document.querySelectorAll('.msg:not(.wait)')].some((m) => m.textContent.includes('Run the tests') && m.querySelector('.sent')?.naturalWidth === 180) && document.querySelector('.photo').hidden"); await p.press('Escape'); await p.see('Chat closes', "document.getElementById('sheet').hidden");
  // All changes: a file, its lines, and a message about one line.
  await p.press('d'); await p.tap('a changed file', "document.querySelector('.file')"); await p.tap('a changed line', "document.querySelector('.line.plus, .line.minus')"); await p.see('a message about this line', "/^In .+, (deleted )?line \\d+/.test(document.querySelector('.field textarea')?.value)"); await p.press('Escape');
  await p.press('d'); await p.tap('a changed file', "document.querySelector('.file')"); await p.see('its lines', "document.querySelector('.line')"); await p.picture('changes'); await p.tap('a review', button('Ask an agent to review')); await p.tap('another agent', "document.querySelector('.sheet .row button')"); await p.see('the text of the review', "document.querySelector('.sheet textarea').value.startsWith('Review the changes in /demo/')"); await p.press('Escape');
  await p.press('ArrowDown'); await p.see('the next card', "document.getElementById('feed').scrollTop > 200");
  // Limits: the page with the bars, a new check, and an agent that continues by itself.
  await p.press('u'); await p.see('the bars', "document.querySelectorAll('.bar').length > 4"); await p.tap('a check', "[...document.querySelectorAll('.limits')].find((l) => l.textContent.includes('grok')).querySelector('button')"); await p.see('the new bar', "[...document.querySelectorAll('.limits')].some((l) => l.textContent.includes('grok') && l.querySelector('.bar'))"); await p.picture('limits');
  await p.tap('Inbox', button('Inbox', "document.getElementById('nav')")); await p.tap('the agent at its limit', button('travel-plan', "document.getElementById('page')")); await p.see('until when', "/The limit ends .+, in 2\\sh\\s1\\d\\smin/.test(document.getElementById('feed').innerText)"); if (await p.js(`!!${button('Continue by itself then')}`)) await p.tap('continue later', button('Continue by itself then')); await p.see('the plan', button('Continues by itself then')); await p.picture('limit');
  // A failed check at GitHub: the card says it, shows all checks, and a message asks the agent to repair it.
  await p.tap('Inbox', button('Inbox', "document.getElementById('nav')")); await p.tap('the agent with a failed check', button('music-player', "document.getElementById('page')")); await p.see('the failed check', "document.getElementById('feed').innerText.includes('play a full song failed')"); await p.picture('checks');
  await p.tap('all checks', button('See all checks')); await p.see('the list', "document.querySelectorAll('.check').length === 7 && document.querySelector('.check').innerText.includes('Failed')"); await p.picture('pull'); await p.tap('a repair', button('Ask grok to repair it', "document.getElementById('sheet')")); await p.see('the text of the repair', "/do not push it before I say so/.test(document.querySelector('.sheet textarea').value)"); await p.press('Escape');
  // One task for more than one agent: the choice, the results side by side, and a copy that goes away after the second tap.
  await p.tap('the plus button', "document.querySelector('.plus')"); await p.tap('the switch for more agents', "document.querySelector('[aria-label=\"More than one agent\"]')"); await p.tap('a second agent', "document.querySelectorAll('.sheet .row button')[1]"); await p.see('what is in a copy', "/2 files without a commit stay only in your folder/.test(document.querySelector('.sheet').innerText) && /Start 2 agents/.test(document.querySelector('.sheet').innerText)"); await p.see('the start button in view', "(() => { const b = document.querySelector('.stay').getBoundingClientRect(); const s = document.querySelector('.sheet').getBoundingClientRect(); return b.height > 30 && b.bottom <= s.bottom; })()"); await p.picture('several'); await p.press('Escape');
  await p.tap('Inbox', button('Inbox', "document.getElementById('nav')")); await p.tap('an agent in a copy', button('Make the snake faster', "document.getElementById('page')")); await p.tap('Compare', button('Compare', "document.getElementById('feed')")); await p.see('the results', "document.querySelectorAll('.sheet .copy').length >= 2"); await p.picture('compare');
  if (await p.js(`!!${button('Remove copy')}`)) { await p.tap('remove', button('Remove copy')); await p.tap('remove for sure', button('Remove and lose 3 files')); await p.see('one copy less', "document.querySelectorAll('.sheet .copy').length === 2"); }
  await p.tap('a result', button('Use this one', "document.getElementById('sheet')")); await p.see('the command', "document.querySelector('.sheet .cmdline').textContent.startsWith('git merge toktok/')"); await p.picture('use'); await p.press('Escape');
  await p.press('t'); await p.see('the terminal', "!document.getElementById('term').hidden"); await p.press('Escape'); await p.see('the terminal closes', "document.getElementById('term').hidden");
  for (const page of ['Projects', 'Inbox', 'Settings']) { await p.tap(page, button(page, "document.getElementById('nav')")); await p.see(`the page ${page}`, `document.querySelector('#page h2')?.textContent.includes('${page}')`); }
  await p.end();
}
// A phone over Tailscale, with an encrypted address. Only Tailscale and the message server are made up here.
async function notifications() {
  process.env.TOKTOK_HOME = temp('home');
  const { serve } = await import('../src/serve.js'), { certParts } = await import('../src/phone.js'), { token } = await import('../src/config.js'), port = await freePort(), sent = [];
  const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', '-', '-subj', '/CN=phone.localhost', '-days', '2'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  await serve({ port, demo: true, wait: 200, send: async (sub, keys, m) => { sent.push(m); return 201; }, find: { tailscale: async () => ({ ip: '::1', mask: '' }), tailPhone: async () => 'on', tailName: async () => 'phone.localhost', certificate: async () => ({ name: 'phone.localhost', ...certParts(pem) }) } });
  const mac = new Link(`mac.${token()}`, `http://127.0.0.1:${port}`); await mac.json('phone', { mode: 'tailscale', secure: true }); await until('the encrypted address', async () => (await mac.json('phone')).secure === 'on');
  const { url } = await mac.json('phone', { invite: true }), { origin } = new URL(url), name = 'notifications on a phone'; assert.match(url, /^https:/);
  // The browser would ask Google for an address, so this part of it is made up.
  const first = `{
    let sub = null; const text = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    Object.assign(PushManager.prototype, { getSubscription: async () => sub, subscribe: async (options) => {
      const { publicKey } = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), keys = { p256dh: text(await crypto.subtle.exportKey('raw', publicKey)), auth: text(new Uint8Array(16)) }, endpoint = 'https://fcm.googleapis.com/fcm/send/test';
      return (sub = { endpoint, options, unsubscribe: async () => (sub = null), toJSON: () => ({ endpoint, keys }) });
    } });
  }`;
  const p = await visit(name, 'phone', url, { agent: ANDROID, first, permissions: ['notifications'] });
  await p.tap('the tip for the phone', button('OK')); await p.tap('Settings', button('Settings', "document.getElementById('nav')")); await p.tap('Turn on', button('Turn on', "document.getElementById('page')"));
  await until('the test message', () => sent.length === 1); assert.equal((await mac.json('phone')).devices[0].push, true);
  await p.tap('the switch for finished agents', "document.querySelector('[aria-label=\"Also when an agent finishes\"]')"); await p.see('the switch is on', "document.querySelector('[aria-label=\"Also when an agent finishes\"]').getAttribute('aria-checked') === 'true'"); await p.picture('settings');
  await mac.json('answer', { key: 'demo-2', sig: 'd2', index: 0 }); await wait(500); assert.equal(sent.length, 1, 'no message while TokTok is open on the phone');
  // The message arrives at the browser, and the browser shows it.
  const registrationId = await until('the worker of the page', () => workers.get(origin)); await send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: JSON.stringify({ title: 'Test', body: 'Hello', key: 'demo-6', count: 2 }) }, p.session);
  await wait(1000);                                             // Chrome forgets a notification when a page asks for the list in the same moment
  await p.see('the notification', "navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.some((n) => n.title === 'Test' && n.data === 'demo-6'))");
  const now = "(() => { const f = document.getElementById('feed'); return f.children[Math.round(f.scrollTop / f.clientHeight)]?.dataset.key; })()";
  await p.js("navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open: 'demo-6' } }))"); await p.see('a tap opens the card', `${now} === 'demo-6'`);
  await send('Page.navigate', { url: 'about:blank' }, p.session); await wait(300); await mac.json('answer', { key: 'demo-1', sig: 'd1', index: 0 }); await until('a message while TokTok is closed', () => sent.find((m) => m.key === 'demo-1'), 40000);
  await send('Page.navigate', { url: `${origin}/#a=demo-5` }, p.session); await p.see('a tap opens TokTok with the card', `${now} === 'demo-5'`); assert.match(await p.js('location.hash'), /^#k=/);
  await p.end();
}
try {
  await Promise.all([
    notifications(),
    use('TokTok on a computer', 'computer', `${t.base}/#k=${t.key}`),
    (async () => { const p = await visit('TokTok with a wrong key', 'computer', `${t.base}/#k=mac.${'0'.repeat(48)}`, { allowed: /403/ }); await p.see('no access', "document.body.textContent.includes('Open TokTok from a terminal')"); await p.end(); })(),
    ...['computer', 'phone'].map(async (size) => {
      const p = await visit(`landing page on a ${size}`, size, web('index.html'));
      await p.see('all pictures', "[...document.images].every((i) => i.complete && i.naturalWidth)"); await p.see('the video', "document.querySelector('video').readyState >= 1"); await p.end();
    }),
  ]);
  // A machine of GitHub opens phone access for real. Your own computer does not, because your Wi-Fi could see it.
  if (process.env.CI) {
    const { url, state } = await new Link(t.key, t.base).json('phone', { mode: 'wifi', invite: true }); assert.equal(state, 'on');
    await use('TokTok on a phone', 'phone', url);
  } else await use('TokTok on a phone', 'phone', `${t.base}/#k=${t.key}`);
  assert.doesNotMatch(t.text(), /Error/); console.log(`Pictures: ${pictures}`);
} catch (e) { console.error(e.message, t.text()); process.exitCode = 1; } finally { t.stop(); browser.kill(); ws.close(); }
process.exit();                                                // the server for the notifications runs in this program
