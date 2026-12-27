// Opens the page in a real Chrome, taps like a user, and fails on each error that the browser reports. It talks to Chrome directly, so it needs no package.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Link } from '../public/link.js';
import { demo, temp, until, wait } from './start.js';

const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((f) => f && existsSync(f));
if (!chrome) { console.error('This check needs Google Chrome. Set CHROME to its path.'); process.exit(1); }
const pictures = process.env.PICTURES || temp('pictures'); mkdirSync(pictures, { recursive: true });
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--mute-audio', ...(process.env.CI ? ['--no-sandbox'] : []), `--user-data-dir=${temp('chrome')}`, 'about:blank']);
let log = ''; browser.stderr.on('data', (d) => (log += d));
const wsUrl = await until('Chrome starts', () => log.match(/listening on (ws:\S+)/)?.[1]), ws = new WebSocket(wsUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });

let id = 0; const open = new Map(), pages = new Map();
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data), errors = pages.get(m.sessionId);
  if (m.id) { const [ok, no] = open.get(m.id); open.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors?.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors?.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
};
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { open.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });

const SIZES = { computer: { width: 1280, height: 900 }, phone: { width: 390, height: 844, mobile: true } };
async function visit(name, size, url, allowed = null) {
  const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true }), errors = [];
  pages.set(s, errors); for (const d of ['Runtime', 'Log', 'Page']) await send(`${d}.enable`, {}, s);
  await send('Emulation.setDeviceMetricsOverride', { deviceScaleFactor: 1, mobile: false, ...SIZES[size] }, s);
  if (size === 'phone') await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' }, s);
  await send('Page.navigate', { url }, s);
  const js = async (code) => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const p = {
    js, see: (what, code) => until(`${name}: ${what}`, () => js(code).catch(() => false)),
    // A real press at the middle of the element, so a thing that lies over it also fails the check.
    async tap(what, find) {
      const at = await p.see(what, `(() => { const e = ${find}; if (!e) return; const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return e.contains(document.elementFromPoint(x, y)) && { x, y }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }, s);
    },
    async press(key) { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, ...(key.length === 1 && type === 'keyDown' && { text: key }) }, s); },
    async picture(what) { const { data } = await send('Page.captureScreenshot', {}, s); writeFileSync(path.join(pictures, `${[name, what].join(' ').trim().replaceAll(' ', '-')}.png`), Buffer.from(data, 'base64')); },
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
  await p.press('c'); await p.tap('the button for commands', "document.querySelector('.slash')"); await p.see('the list of commands', "document.querySelectorAll('.suggest button').length > 9");
  await p.js("(() => { const t = document.querySelector('.field textarea'); t.value = '/usa'; t.dispatchEvent(new Event('input')); })()"); await p.see('the best name', "document.querySelector('.suggest .on b')?.textContent === '/usage'");
  await p.tap('the suggestion', "document.querySelector('.suggest .on')"); await p.see('the command in color', "document.querySelector('.field.on .cmdword')?.textContent === '/usage'"); await p.picture('command');
  await p.tap('Send', "document.querySelector('[aria-label=Send]')"); await p.see('the window with a bar', "document.querySelector('.chat .meter b')?.style.width === '38%' && !document.querySelector('.wkeys').hidden"); await p.picture('window');
  await p.tap('Close', button('Close', "document.querySelector('.wkeys')")); await p.see('the window is closed, and its text stays', "document.querySelector('.wkeys').hidden && document.querySelector('.chat .meter')"); await p.press('Escape'); await p.see('Chat closes', "document.getElementById('sheet').hidden");
  await p.press('ArrowDown'); await p.see('the next card', "document.getElementById('feed').scrollTop > 200");
  await p.press('t'); await p.see('the terminal', "!document.getElementById('term').hidden"); await p.press('Escape'); await p.see('the terminal closes', "document.getElementById('term').hidden");
  for (const page of ['Projects', 'Inbox', 'Settings']) { await p.tap(page, button(page, "document.getElementById('nav')")); await p.see(`the page ${page}`, `document.querySelector('#page h2')?.textContent.includes('${page}')`); }
  await p.end();
}
try {
  await Promise.all([
    use('TokTok on a computer', 'computer', `${t.base}/#k=${t.key}`),
    (async () => { const p = await visit('TokTok with a wrong key', 'computer', `${t.base}/#k=mac.${'0'.repeat(48)}`, /403/); await p.see('no access', "document.body.textContent.includes('Open TokTok from a terminal')"); await p.end(); })(),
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
