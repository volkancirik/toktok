// Opens the page in a real Chrome, taps like a user, and fails on each error that the browser reports. It talks to Chrome directly, so it needs no package.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Link } from '../public/link.js';
import { demo, end, fakePush, freePort, temp, until, wait } from './start.js';

const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((f) => f && existsSync(f));
if (!chrome) { console.error('This check needs Google Chrome. Set CHROME to its path.'); process.exit(1); }
const pictures = process.env.PICTURES || temp('pictures', true); mkdirSync(pictures, { recursive: true });
// The pages run at the same time. Chrome must not slow down the ones behind, because a touch ends only when its page draws.
const browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--ignore-certificate-errors', ...(process.env.CI ? ['--no-sandbox'] : []), `--user-data-dir=${temp('chrome')}`, 'about:blank']);
let log = ''; browser.stderr.on('data', (d) => (log += d));
const wsUrl = await until('Chrome starts', () => log.match(/listening on (ws:\S+)/)?.[1], 60000).catch((e) => { console.error(e.message, log.slice(-1500)); process.exit(1); }), ws = new WebSocket(wsUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });

let id = 0; const open = new Map(), pages = new Map(), workers = new Map();
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data), errors = pages.get(m.sessionId);
  if (m.method === 'ServiceWorker.workerRegistrationUpdated') for (const r of m.params.registrations) workers.set(new URL(r.scopeURL).origin, r.registrationId);
  if (m.id) { const [ok, no] = open.get(m.id) ?? []; if (!ok) return; open.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors?.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors?.push(`${m.params.entry.text} ${m.params.entry.url || ''}`);
};
// Without an end time, a request that Chrome never answers stops the whole check.
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const n = ++id, t = setTimeout(() => { open.delete(n); no(new Error(`Chrome does not answer: ${method}`)); }, 60000), end = (f) => (r) => { clearTimeout(t); f(r); }; open.set(n, [end(ok), end(no)]); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
// Chrome can stop to answer when its last page closes. So one empty page stays open.
await send('Target.createTarget', { url: 'about:blank' });

const SIZES = { computer: { width: 1280, height: 900 }, phone: { width: 390, height: 844, mobile: true } };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1', ANDROID = 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';
async function visit(name, size, url, { allowed = null, agent = IPHONE, first = '', permissions } = {}) {
  const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true }), { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true }), errors = [];
  pages.set(s, errors); for (const d of ['Runtime', 'Log', 'Page']) await send(`${d}.enable`, {}, s);
  await send('Emulation.setDeviceMetricsOverride', { deviceScaleFactor: 1, mobile: false, ...SIZES[size] }, s);
  if (size === 'phone') { await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, s); await send('Emulation.setUserAgentOverride', { userAgent: agent }, s); await send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] }, s); }
  if (first) await send('Page.addScriptToEvaluateOnNewDocument', { source: first }, s);
  if (permissions) { await send('Browser.grantPermissions', { origin: new URL(url).origin, permissions, browserContextId }); await send('ServiceWorker.enable', {}, s); }
  await send('Page.navigate', { url }, s);
  const js = async (code) => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const p = {
    session: s, js, see: (what, code) => until(`${name}: ${what}`, () => js(code).catch(() => false)).catch(async (e) => { await p.picture('failed').catch(() => {}); throw e; }),
    // A real press at the middle of the element, so a thing that lies over it also fails the check. It waits until the element stands still.
    async tap(what, find) {
      const at = await p.see(what, `(() => { const e = ${find}; if (!e || document.getAnimations().some((m) => m.playState === 'running' && m.effect.getTiming().iterations !== Infinity && m.effect.target?.contains(e))) return; const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return e.contains(document.elementFromPoint(x, y)) && { x, y }; })()`);
      // A phone gets a finger, not a mouse.
      if (size === 'phone') { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }, s); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, s); }
      else for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }, s);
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

const [t, u, v, w] = await Promise.all([demo(), demo(), demo(), demo()]), web = (name) => pathToFileURL(path.resolve('docs', name)).href;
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
  await p.press('u'); await p.see('the bars', "document.querySelectorAll('.bar').length > 4");
  // A user scrolls first. Near midnight the times say "tomorrow", the lines wrap, and the row of grok goes under the bar at the bottom.
  await p.js("[...document.querySelectorAll('.limits')].find((l) => l.textContent.includes('grok')).scrollIntoView({ block: 'center', behavior: 'instant' })"); await p.tap('a check', "[...document.querySelectorAll('.limits')].find((l) => l.textContent.includes('grok')).querySelector('button')"); await p.see('the new bar', "[...document.querySelectorAll('.limits')].some((l) => l.textContent.includes('grok') && l.querySelector('.bar'))"); await p.picture('limits'); await p.see('the cost of each agent', "document.querySelectorAll('.cost').length > 5 && /Together/.test(document.getElementById('page').innerText)"); await p.js("document.querySelectorAll('.cost')[2].scrollIntoView()"); await p.picture('cost');
  await p.tap('Inbox', button('Inbox', "document.getElementById('nav')")); await p.tap('the agent at its limit', button('travel-plan', "document.getElementById('page')")); await p.see('until when', "/The limit ends .+, in 2\\sh\\s1\\d\\smin/.test(document.getElementById('feed').innerText)"); if (await p.js(`!!${button('Continue by itself then')}`)) await p.tap('continue later', button('Continue by itself then')); await p.see('the plan', button('Continues by itself then')); await p.picture('limit');
  // A failed check at GitHub: the card says it, shows all checks, and a message asks the agent to repair it.
  await p.tap('Inbox', button('Inbox', "document.getElementById('nav')")); await p.tap('the agent with a failed check', button('music-player', "document.getElementById('page')")); await p.see('the failed check', "document.getElementById('feed').innerText.includes('play a full song failed')"); await p.picture('checks');
  await p.tap('all checks', button('See all checks')); await p.see('the list', "document.querySelectorAll('.check').length === 7 && document.querySelector('.check').innerText.includes('Failed')"); await p.picture('pull'); await p.tap('a repair', button('Ask grok to repair it', "document.getElementById('sheet')")); await p.see('the text of the repair', "/do not push it before I say so/.test(document.querySelector('.sheet textarea').value)"); await p.press('Escape');
  // One task for more than one agent: the choice, the results side by side, and a copy that goes away after the second tap.
  await p.tap('the plus button', "document.querySelector('.plus')"); await p.tap('the switch for more agents', "document.querySelector('[aria-label=\"More than one agent\"]')"); await p.tap('a second agent', "document.querySelectorAll('.sheet .row button')[1]"); await p.see('what is in a copy', "/2 files without a commit stay only in your folder/.test(document.querySelector('.sheet').innerText) && /Start 2 agents/.test(document.querySelector('.sheet').innerText)"); await p.see('the start button in view', "(() => { const b = document.querySelector('.stay').getBoundingClientRect(); const s = document.querySelector('.sheet').getBoundingClientRect(); return b.height > 30 && b.bottom <= s.bottom; })()"); await p.picture('several'); await p.press('Escape');
  await p.tap('Inbox', button('Inbox', "document.getElementById('nav')")); await p.tap('an agent in a copy', button('Make the snake faster', "document.getElementById('page')")); await p.tap('Compare', button('Compare', "document.getElementById('feed')")); await p.see('the results', "document.querySelectorAll('.sheet .copy').length >= 2"); await p.picture('compare');
  if (await p.js(`!!${button('Remove copy')}`)) { await p.tap('remove', button('Remove copy')); await p.tap('remove for sure', button('Remove and lose 3 files')); await p.see('one copy less', "document.querySelectorAll('.sheet .copy').length === 2"); }
  await p.tap('a result', button('Use this one', "document.getElementById('sheet')")); await p.see('the command', "document.querySelector('.sheet .cmdline').textContent.startsWith('git merge toktok/')"); await p.picture('use'); await p.press('Escape');
  await p.press('t'); await p.see('the terminal, with a text box as wide as the terminal', "!document.getElementById('term').hidden && document.querySelector('.tbar textarea').offsetWidth > document.querySelector('.tbar').clientWidth * .8");
  const box = "document.querySelector('.tbar textarea')";
  await p.js(`(() => { const t = ${box}; t.value = 'one two three four '.repeat(14).trim() + '\\nthe last line'; t.dispatchEvent(new Event('input')); return 1; })()`);
  await p.see('all lines of a long text, and a space for a line break', `(() => { const t = ${box}; return t.clientHeight > 60 && t.scrollHeight <= t.clientHeight + 1 && t.value.endsWith('four the last line'); })()`); await p.picture('long-text');
  await p.js(`(() => { const t = ${box}; t.value = ''; t.dispatchEvent(new Event('input')); return 1; })()`); await p.press('Escape'); await p.see('the terminal closes', "document.getElementById('term').hidden");
  for (const page of ['Projects', 'Inbox', 'Settings']) { await p.tap(page, button(page, "document.getElementById('nav')")); await p.see(`the page ${page}`, `document.querySelector('#page h2')?.textContent.includes('${page}')`); }
  // The look: the font of TokTok, a theme that stays after a reload, and back to the colors of the system.
  await p.see('the font of TokTok', "document.fonts.ready.then(() => [...document.fonts].some((f) => f.family.includes('JetBrains Mono') && f.status === 'loaded'))");
  const pick = (v) => p.js(`(() => { const s = [...document.querySelectorAll('#page .set')].find((x) => x.textContent.includes('Colors')).querySelector('select'); s.value = '${v}'; s.dispatchEvent(new Event('change')); return 1; })()`), ground = "getComputedStyle(document.documentElement).getPropertyValue('--ground').trim()";
  await pick('nord'); await p.see('the theme Nord', `document.documentElement.dataset.theme === 'nord' && ${ground} === '#272c36'`); await p.picture('nord');
  await p.js('setTimeout(() => location.reload()), 1'); await p.see('Nord after a reload', "document.readyState === 'complete' && document.documentElement.dataset.theme === 'nord' && document.querySelector('.card')");
  await p.tap('Settings', button('Settings', "document.getElementById('nav')")); await pick(''); await p.see('the colors of the system', "!document.documentElement.dataset.theme && !localStorage.getItem('toktok-theme')");
  await p.end();
}
// A phone in the hand: your own answer to a question, and the terminal while the phone stands and when you turn it.
async function byTouch(name, url) {
  // The demo refuses the keys of the terminal, because it has no real agent. Only that refusal is no fault here.
  const p = await visit(name, 'phone', url, { allowed: /status of 409 \(Conflict\) \S+\/api\/key\?/ }), sheet = "document.getElementById('sheet')", nav = "document.getElementById('nav')", page = "document.getElementById('page')", term = "document.getElementById('term')", box = `${term}.querySelector('textarea')`;
  const inView = (css) => `[...document.querySelectorAll('${css}')].find((e) => { const r = e.getBoundingClientRect(); return r.width && r.top >= 0 && r.bottom <= innerHeight; })`, type = (text) => send('Input.insertText', { text }, p.session);
  await p.see('a card with choices', "document.querySelector('.card .opt')");
  await p.tap('Inbox', button('Inbox', nav)); await p.tap('the weather card', button('weather-app', page)); await wait(400);
  // The page of Safari in a turned phone: its bars take about 110 of the 390 points.
  const turned = { width: 844, height: 280, deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } }, upright = { ...SIZES.phone, deviceScaleFactor: 1, screenOrientation: { type: 'portraitPrimary', angle: 0 } };
  const choices = (key) => `(() => { const c = document.querySelector('.card[data-key="${key}"]'), a = c.querySelector('.ask'), b = a.getBoundingClientRect(), s = c.querySelector('.scene').getBoundingClientRect(), all = [...a.querySelectorAll('.opt')].map((o) => o.getBoundingClientRect()); return all.length > 0 && all.every((r) => r.left >= s.right) && (a.classList.contains('cut') || all.every((r) => r.top >= b.top - 1 && r.bottom <= b.bottom + 1)); })()`;
  const last = "(() => { const a = document.querySelector('.card[data-key=\"demo-2\"] .ask'), r = [...a.querySelectorAll('.opt')].at(-1).getBoundingClientRect(), b = a.getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && !a.classList.contains('cut'); })()";
  await send('Emulation.setDeviceMetricsOverride', turned, p.session);
  await p.see('in the turned phone, the choices are at the right of the question, and a sign tells when more are below', `${choices('demo-2')} && document.querySelector('.card[data-key="demo-2"] .ask.cut')`); await p.picture('question-turned');
  await p.js("document.querySelector('.card[data-key=\"demo-2\"] .ask').scrollTop = 1e6; 1"); await p.see('a scroll shows the last choice, and the sign goes away', last);
  await send('Emulation.setDeviceMetricsOverride', upright, p.session); await wait(400);
  await p.tap('Type something else', button('Type something else')); await p.see('a text box for your own answer, with the keyboard', `document.activeElement === ${sheet}.querySelector('textarea')`);
  await type('Dots for each hour'); await p.picture('own-answer'); await p.press('Enter');
  await p.see('the answer went out', `${sheet}.hidden && ![...document.querySelectorAll('.card .opt')].some((b) => b.textContent.includes('Type something else'))`);
  // The terminal has no turn of its own on a phone. You turn the phone, and the terminal follows.
  const fills = `(() => { const t = ${term}, r = t.getBoundingClientRect(), m = new DOMMatrix(getComputedStyle(t).transform); return !t.hidden && m.b === 0 && m.c === 0 && Math.round(r.width) === innerWidth && r.height <= innerHeight + 1 && r.height > innerHeight * .9; })()`;
  await p.tap('Share', inView('.card [aria-label=Share]')); await p.tap('Full terminal', button('Full terminal', sheet));
  await p.see('the terminal stands as the phone stands, and fills the screen', fills);
  await p.tap('the text box of the terminal', box); await p.see('the text box has the keyboard', `document.activeElement === ${box}`);
  await type('ls -la'); await p.see('the words in the text box', `${box}.value === 'ls -la'`); await p.picture('terminal');
  const font = "parseFloat(document.querySelector('#term pre').style.fontSize)", small = await p.js(font);
  await send('Emulation.setDeviceMetricsOverride', turned, p.session);
  await p.see('the turned terminal fills the turned screen', fills); await p.see('bigger text in the turned terminal', `${font} > ${small}`);
  // While you type in a turned phone, the bar of iOS above the keyboard leaves a low strip. The text box and the keys share one row there.
  const row = `(() => { const b = ${box}.getBoundingClientRect(), k = [...${term}.querySelectorAll('.tbar button')].filter((x) => x.offsetParent), mid = (r) => r.top + r.height / 2; return k.length >= 5 && k.every((x) => Math.abs(mid(x.getBoundingClientRect()) - mid(b)) < 6) && b.width > innerWidth * .4; })()`;
  await p.see('the words stay, and the text box and the keys are in one row', `${box}.value === 'ls -la' && ${row}`); await p.picture('terminal-turned');
  await p.tap('Tab', button('Tab', term)); await p.see('a key of the terminal keeps the keyboard up, and the row stays', `document.activeElement === ${box} && ${row}`);
  await p.tap('Turn back', button('Turn back', term)); await p.see('Turn back closes the terminal and the keyboard', `${term}.hidden && document.activeElement === document.body`);
  // A command must show in full before you approve it, also in the low screen of a turned phone.
  await p.js("document.querySelector('.card[data-key=\"demo-1\"]').scrollIntoView(); 1"); await wait(700);
  await p.see('the whole command of an approval in the turned phone', "(() => { const c = document.querySelector('.card[data-key=\"demo-1\"] .cmd'), r = c?.getBoundingClientRect(), q = c?.closest('.scene').getBoundingClientRect(); return r && r.height > 10 && r.top >= q.top - 1 && r.bottom <= q.bottom + 1 && c.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })()"); await p.see('the choices of the approval are at the right of its command', choices('demo-1')); await p.picture('approval-turned');
  await p.see('the turned feed fills the screen', "(() => { const r = document.getElementById('phone').getBoundingClientRect(); return document.getElementById('term').hidden && Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight; })()"); await p.picture('feed-turned');
  await send('Emulation.setDeviceMetricsOverride', upright, p.session);
  await p.end();
}
// The parts around the feed: old chats, the files of an agent, a drawing on a picture, and tasks for the agent.
async function around(name, size, url) {
  const p = await visit(name, size, url), sheet = "document.getElementById('sheet')", page = "document.getElementById('page')", nav = "document.getElementById('nav')", to = async (what) => { await p.tap('Inbox', button('Inbox', nav)); await p.tap(what, button(what, page)); await wait(400); };
  await p.see('a card with choices', "document.querySelector('.card .opt')"); if (size === 'phone' && !url.startsWith('http://127')) await p.tap('the tip for the phone', button('OK'));
  await p.tap('the search', "document.getElementById('find')"); await p.js("(() => { const s = document.querySelector('.search'); s.value = 'yellow phone'; s.dispatchEvent(new Event('input')); })()"); await p.tap('the search in old chats', button('Search in old chats')); await p.tap('an old chat', button('Choose the colors', page)); await p.see('the words in it', `/A warm yellow/.test(${sheet}.innerText) && ${button('Open this chat again')}`); await p.picture('old'); await p.press('Escape');
  await to('music-player'); await p.tap('Share', "[...document.querySelectorAll('.card')].find((c) => c.innerText.includes('music-player')).querySelector('[aria-label=Share]')"); await p.tap('Files', button('Files', sheet)); await p.see('a file with keys', `${sheet}.innerText.includes('.env')`); await p.picture('files'); await p.tap('a folder', button('src', sheet)); await p.tap('a file', button('timer.js', sheet)); await p.see('its lines', "document.querySelectorAll('.line').length === 4"); await p.picture('file'); await p.tap('a line', "document.querySelectorAll('.line')[2]"); await p.see('a message about this line', "document.querySelector('.field textarea')?.value === 'In src/timer.js, line 3 (\"const minutes = 25;\"): '");
  // A picture gets a red line, and the agent gets this one.
  const { result } = await send('Runtime.evaluate', { expression: "document.querySelector('.write input')" }, p.session), put = (f) => send('DOM.setFileInputFiles', { files: [path.resolve(f)], objectId: result.objectId }, p.session); await put('public/icon-180.png'); await p.tap('the pencil', "document.querySelector('.pencil')");
  const { x, y, w } = await p.see('the canvas', "(() => { const r = document.querySelector('.draw canvas')?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width }; })()"), red = "(() => { const c = document.querySelector('.draw canvas'), d = c.getContext('2d').getImageData(0, 90, 180, 1).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 90 && d[i + 2] < 90) n++; return n; })()";
  for (const [type, at] of [['mousePressed', .2], ['mouseMoved', .5], ['mouseMoved', .8], ['mouseReleased', .8]]) await send('Input.dispatchMouseEvent', { type, x: x + w * at, y: y + w / 2, button: 'left', buttons: 1, clickCount: 1 }, p.session); await p.see('a red line', `${red} > 90`); await p.picture('draw');
  await p.tap('back', "document.querySelector('[aria-label=\"Take back the last line\"]')"); await p.see('no line', `${red} < 40`); await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x + w / 2, y: y + w / 2, button: 'left', buttons: 1, clickCount: 1 }, p.session); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + w / 2, y: y + w / 2, button: 'left', clickCount: 1 }, p.session); await p.tap('Done', button('Done')); await p.see('the new picture', "!document.querySelector('.draw') && document.querySelector('.photo img')?.naturalWidth === 180");
  await p.tap('no picture', "document.querySelector('[aria-label=\"Remove the picture\"]')"); await put('package.json'); await p.see('a file', "document.querySelector('.photo .doc')?.innerText.includes('package.json')"); await p.tap('Send', "document.querySelector('[aria-label=Send]')"); await p.see('the file in the chat', "[...document.querySelectorAll('.msg:not(.wait) .doc')].some((d) => d.innerText.includes('package.json'))"); assert.ok(await p.js("!('speechSynthesis' in window) || !!document.querySelector('.aloud')")); await p.picture('document'); await p.press('Escape');
  await p.press('d'); await p.tap('the way through the changes', button('Explain them to me', sheet)); await p.see('the task', `/at most 7 steps/.test(${sheet}.querySelector('textarea').value)`); await p.press('Escape');
  // A job for later: a message to an agent, then a new agent when this one finishes.
  await p.press('c'); await p.js("(() => { const t = document.querySelector('.field textarea'); t.value = 'Run the slow tests'; t.dispatchEvent(new Event('input')); })()"); await p.tap('later', button('Send later', sheet)); await p.see('the text goes along', `${sheet}.querySelector('textarea').value === 'Run the slow tests'`); await p.js(`(() => { ${sheet}.querySelector('select').value = 'day'; })()`); await p.picture('plan'); await p.tap('plan it', button('Plan it', sheet)); await p.tap('Inbox', button('Inbox', nav)); await p.see('the job in the list', `/Run the slow tests[^]*Each day, next/.test(${page}.innerText) && /Monday to Friday/.test(${page}.innerText)`); await p.js("document.querySelector('.job:last-child').scrollIntoView()"); await p.picture('planned'); await p.tap('remove', "[...document.querySelectorAll('.job')].find((j) => j.innerText.includes('slow tests')).querySelector('[aria-label^=Remove]')"); await p.see('it is gone', `!/slow tests/.test(${page}.innerText)`);
  await to('music-player'); await p.tap('Share', "[...document.querySelectorAll('.card')].find((c) => c.innerText.includes('music-player')).querySelector('[aria-label=Share]')"); await p.tap('the running app', button('Running app', sheet)); await p.see('it runs', `/Music player[^]*port 5173/.test(${sheet}.innerText)`); await p.picture('app'); await p.press('Escape'); await p.tap('Share', "[...document.querySelectorAll('.card')].find((c) => c.innerText.includes('music-player')).querySelector('[aria-label=Share]')"); await p.tap('what comes next', button('When it finishes', sheet)); await p.tap('another agent', `${sheet}.querySelectorAll('.row button')[1]`); await p.see('its answer goes along', `${sheet}.querySelector('.sw').getAttribute('aria-checked') === 'true'`); await p.picture('next'); await p.press('Escape');
  // Back to an earlier state: first the list of what would change, then a yes.
  await to('game-of-snakes'); await p.tap('Share', "[...document.querySelectorAll('.card')].find((c) => c.innerText.includes('game-of-snakes')).querySelector('[aria-label=Share]')"); await p.picture('share'); await p.tap('earlier states', button('Go back', sheet)); await p.see('two states', `${sheet}.querySelectorAll('.item').length === 2`); await p.picture('states'); await p.tap('the older one', `${sheet}.querySelectorAll('.item')[1]`); await p.see('what changes', `/2 files will change[^]*gets its old text[^]*goes away/.test(${sheet}.innerText)`); await p.picture('back'); await p.tap('yes', button('Go back to this state', sheet)); await p.see('a message about it', "/earlier state/.test(document.querySelector('.field textarea')?.value)"); await p.press('Escape');
  // A new agent from an issue of GitHub, in its own copy, with a command that runs first.
  await p.tap('new', "document.querySelector('#nav .plus')"); await p.tap('issues', button('From a GitHub issue', sheet)); await p.see('three issues', `${sheet}.querySelectorAll('.issues .item').length === 3`); await p.picture('issues'); await p.tap('the first one', `${sheet}.querySelector('.issues .item')`); await p.see('its text is in the field', `/^Work on GitHub issue #31[^]*> After the call/.test(${sheet}.querySelector('textarea').value)`); await p.js(`${sheet}.querySelectorAll('.sw')[1].click()`); await p.see('the first command', `/TOKTOK_FROM/.test(${sheet}.querySelector('.few')?.value) && ${sheet}.querySelector('.few').offsetParent`); await p.js(`${sheet}.querySelector('.few').scrollIntoView()`); await p.picture('first'); await p.tap('close', `${sheet}.querySelector('.x')`);
  await to('team-notes'); await p.press('d'); await p.tap('a pull request', button('Open a pull request', sheet)); await p.see('the task', `/Do not merge it/.test(${sheet}.querySelector('textarea').value)`); await p.press('Escape');
  // An agent on a second computer says where it is. A new one can start there too.
  await p.see('the name of the computer', "[...document.querySelectorAll('.card')].some((c) => c.innerText.includes('team-notes on Mac mini'))"); await p.picture('computer'); await p.tap('new', "document.querySelector('#nav .plus')"); await p.tap('this computer', button(size === 'phone' ? 'computer' : 'This computer', `${sheet}.querySelector('.choose')`)).catch(() => {}); await p.tap('the other computer', button('Mac mini', sheet)); await p.see('its programs', `${sheet}.querySelectorAll('.row button').length === 2`); await p.picture('new-there'); await p.press('Escape'); await p.see('the sheet closes', `${sheet}.hidden`);
  await p.tap('Settings', button('Settings', nav)); if (size === 'computer') { await p.js("document.querySelector('.page').scrollTo(0, 0)"); await p.tap('other computers', "[...document.querySelectorAll('#page .set')].find((x) => x.innerText.includes('my other computers')).querySelector('button')"); await p.see('the list', `/Mac mini[^]*1 agent open/.test(${sheet}.innerText)`); await p.picture('computers'); } else await p.see('the list', `/OTHER COMPUTERS[^]*Mac mini/i.test(${page}.innerText)`);
  // Your words stay when another sheet opens, and a slow request does not close the chat of another agent.
  const words = (t) => p.js(`(() => { const t = document.querySelector('.field textarea'); t.value = '${t}'; t.dispatchEvent(new Event('input')); })()`), text = "document.querySelector('.field textarea')?.value";
  await p.js("document.querySelector('#sheet:not([hidden]) .x')?.click()"); await to('music-player'); await p.press('c'); await words('Keep my words'); await p.tap('later', button('Send later', sheet)); await p.press('Escape'); await p.press('c'); await p.see('my words', `${text} === 'Keep my words'`);
  await p.js("(() => { const f = fetch; window.fetch = async (...a) => { if (String(a[0]).includes('/plan?')) await new Promise((r) => setTimeout(r, 2500)); return f(...a); }; })()"); await p.tap('later', button('Send later', sheet)); await p.tap('Plan it', button('Plan it', sheet)); await p.press('Escape');
  await to('bakery-shop'); await p.press('c'); await words('For the bakery'); await p.see('the plan is done', "document.getElementById('toast').textContent.startsWith('Planned')"); await p.see('the chat is still there', `${text} === 'For the bakery' && !${sheet}.hidden`); await p.press('Escape');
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
  const first = fakePush;
  const p = await visit(name, 'phone', url, { agent: ANDROID, first, permissions: ['notifications'] });
  await p.tap('the tip for the phone', button('OK')); await p.tap('Settings', button('Settings', "document.getElementById('nav')")); await p.tap('Turn on', button('Turn on', "document.getElementById('page')"));
  await until('the test message', () => sent.length === 1); assert.equal((await mac.json('phone')).devices[0].push, true);
  await p.tap('the switch for finished agents', "document.querySelector('[aria-label=\"Also when an agent finishes\"]')"); await p.see('the switch is on', "document.querySelector('[aria-label=\"Also when an agent finishes\"]').getAttribute('aria-checked') === 'true'"); await p.picture('settings');
  await p.see('the switch for Approve', "document.querySelector('[aria-label=\"Approve from a notification\"]')?.getAttribute('aria-checked') === 'true'");
  // Approve in a notification: the worker of the page answers by itself, with the key of this phone. Chrome lets no program tap the button, so the check calls what the tap calls.
  const registrationId = await until('the worker of the page', () => workers.get(origin)), deliver = (m) => send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: JSON.stringify(m) }, p.session);
  await deliver({ title: 'claude-code needs you', body: 'weather-app: How do you want to see the rain?', key: 'demo-2', count: 2, ask: { sig: 'd2', yes: 0, no: -1 } });
  await wait(1000);                                             // Chrome forgets a notification when a page asks for the list in the same moment
  await p.see('the button', "navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.some((n) => n.tag === 'demo-2' && n.actions.map((a) => a.title).join() === 'Approve'))");
  const sw = (await send('Target.getTargets')).targetInfos.findLast((t) => t.type === 'service_worker' && t.url.startsWith(origin)), { sessionId: w } = await send('Target.attachToTarget', { targetId: sw.targetId, flatten: true });
  assert.equal((await send('Runtime.evaluate', { expression: "answer('demo-2', 'd2', 0).then(() => 'sent', (e) => e.message)", awaitPromise: true, returnByValue: true }, w)).result.value, 'sent');
  await assert.rejects(mac.json('answer', { key: 'demo-2', sig: 'd2', index: 0 }), /menu changed/, 'the answer of the worker went through');
  await wait(500); assert.equal(sent.length, 1, 'no message while TokTok is open on the phone');
  // The message arrives at the browser, and the browser shows it.
  await deliver({ title: 'Test', body: 'Hello', key: 'demo-6', count: 2 }); await wait(1000);
  await p.see('the notification', "navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.some((n) => n.title === 'Test' && n.data.key === 'demo-6' && !n.actions.length))");
  const now = "(() => { const f = document.getElementById('feed'); return f.children[Math.round(f.scrollTop / f.clientHeight)]?.dataset.key; })()";
  await p.js("navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { open: 'demo-6' } }))"); await p.see('a tap opens the card', `${now} === 'demo-6'`);
  await send('Page.navigate', { url: 'about:blank' }, p.session); await wait(300); await mac.json('answer', { key: 'demo-1', sig: 'd1', index: 0 }); await until('a message while TokTok is closed', () => sent.find((m) => m.key === 'demo-1'), 40000);
  await send('Page.navigate', { url: `${origin}/#a=demo-5` }, p.session); await p.see('a tap opens TokTok with the card', `${now} === 'demo-5'`); assert.match(await p.js('location.hash'), /^#k=/);
  await p.end();
}
// Inside the iPhone app: a web view with a message handler. The page opens one screen, and says when it opens and closes. On a machine of
// GitHub, it comes over phone access, as on a real phone. At 127.0.0.1 it would be the page of the computer.
async function inApp(name) {
  const first = 'window.said = []; window.webkit = { messageHandlers: { toktok: { postMessage: (m) => window.said.push(m) } } };';
  const x = process.env.CI ? await demo() : t;
  try {
    const at = process.env.CI ? (await new Link(x.key, x.base).json('phone', { mode: 'wifi', invite: true })).url : `${x.base}/#k=${x.key}`;
    const p = await visit(name, 'phone', `${at}&a=demo-3&open=files`, { first }), go = (hash) => send('Page.navigate', { url: `${at}${hash}` }, p.session);
    const said = (...m) => `JSON.stringify(window.said) === '${JSON.stringify(m)}'`;
    await p.see('the files of the agent', "document.querySelector('#sheet:not([hidden]) header')?.textContent.includes('Files of game-of-snakes')");
    await p.see('the app hears that the screen is open', said('open'));
    // Only the screen shows: the app has the title, the Done button and the feed. The feed of the page stays empty.
    assert.deepEqual(await p.js("['feed', 'nav', 'shade'].map((id) => getComputedStyle(document.getElementById(id)).display)"), ['none', 'none', 'none'], `${name}: the page around the screen`);
    assert.equal(await p.js("document.querySelectorAll('#feed .card').length"), 0, `${name}: the cards of the page`);
    await p.picture('files');
    await p.js("document.querySelector('#sheet .x').click()");
    await p.see('the app hears the close', said('open', 'closed'));
    // A page screen, with no agent. The page asks nothing about the Home Screen or notifications, and keeps no colors: the app has its own.
    await go('&open=me'); await p.see('the settings', `!document.getElementById('page').hidden && ${said('open')}`);
    assert.ok(!(await p.js("document.body.innerText.includes('Keep TokTok on your phone') || document.body.innerText.includes('Only in this browser') || document.body.innerText.includes('Add to Home Screen')")), `${name}: advice for a browser`);
    // An agent that closed, and a screen that the app does not know.
    await go('&a=nobody&open=files'); await p.see('the app hears that the agent is gone', said('gone'));
    await go('&a=demo-3&open=nothing'); await wait(1500); assert.equal(await p.js('window.said.length'), 0, `${name}: an unknown screen`);
    // A tap on an agent in the search opens its card in the app.
    await go('&open=inbox'); await p.tap('an agent in the search', "document.querySelector('#page .list button.item')");
    await p.see('the app hears the agent', "window.said.length === 2 && window.said[1].startsWith('agent:demo-')");
    await p.end();
    // A key that the computer does not take.
    const no = await visit(`${name}, with a wrong key`, 'phone', `${x.base}/#k=mac.${'0'.repeat(48)}&open=limits`, { first, allowed: /403/ });
    await no.see('the app hears that the key is refused', "window.said.includes('locked')"); await no.end();
  } finally { if (x !== t) await x.stop(); }
}
// ONLY="More of" runs only the parts with these words in the name, while you work on them.
const part = async (name, job) => { if (name.includes(process.env.ONLY ?? '')) await job(name); };
try {
  await Promise.all([
    part('notifications', notifications),
    part('TokTok on a computer', (n) => use(n, 'computer', `${t.base}/#k=${t.key}`)), part('More of TokTok on a computer', (n) => around(n, 'computer', `${u.base}/#k=${u.key}`)), part('More of TokTok on a phone', (n) => around(n, 'phone', `${v.base}/#k=${v.key}`)), part('TokTok on a phone, by touch', (n) => byTouch(n, `${w.base}/#k=${w.key}`)),
    part('TokTok inside the iPhone app', inApp),
    part('TokTok with a wrong key', async () => { const p = await visit('TokTok with a wrong key', 'computer', `${t.base}/#k=mac.${'0'.repeat(48)}`, { allowed: /403/ }); await p.see('no access', "document.body.textContent.includes('Open TokTok from a terminal')"); await p.end(); }),
    ...['computer', 'phone'].map((size) => part(`landing page on a ${size}`, async (name) => {
      const p = await visit(name, size, web('index.html'));
      await p.see('all pictures', "[...document.images].every((i) => i.complete && i.naturalWidth)"); await p.see('the video', "document.querySelector('video').readyState >= 1"); await p.end();
    })),
  ]);
  // A machine of GitHub opens phone access for real. Your own computer does not, because your Wi-Fi could see it.
  await part('TokTok on a phone', async () => { if (process.env.CI) {
    const { url, state } = await new Link(t.key, t.base).json('phone', { mode: 'wifi', invite: true }); assert.equal(state, 'on');
    await use('TokTok on a phone', 'phone', url);
  } else await use('TokTok on a phone', 'phone', `${t.base}/#k=${t.key}`); });
  assert.doesNotMatch(t.text(), /Error/); console.log(`Pictures: ${pictures}`);
} catch (e) { console.error(e.message, t.text()); process.exitCode = 1; } finally {
  // Chrome and the servers write in their temp folders until they end. A folder that a program still writes in cannot go away.
  ws.close(); await Promise.race([Promise.all([...[t, u, v, w].map((x) => x.stop()), end(browser)]), wait(10000)]);
}
process.exit();                                                // the server for the notifications runs in this program
