// npm run test:android: TokTok in Chrome on an Android emulator. Maestro taps and types like a person, with the keyboard of the phone.
// Part 1: it turns on the notifications, and it taps Approve and Refuse in real notifications of Android.
// Part 2: it types into the full terminal while the phone stands and after a turn, gives its own answer to a question, and writes in the chat. Between the flows, the check makes sure that the keyboard does not cover the text box.
// ONLY=notifications or ONLY=touch runs one part.
// It needs the Android emulator with a virtual phone that has Google APIs, and Maestro (https://maestro.dev). It uses its own demo servers, and the push address is made up, so nothing goes to Google.
// The virtual phone is "toktok-check" (TOKTOK_AVD gives another one). The check clears Chrome on it and turns it, so use a virtual phone for tests only.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Link } from '../public/link.js';
import { fakePush, freePort, temp, until, wait } from './start.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), AVD = process.env.TOKTOK_AVD || 'toktok-check', CHROME = 'com.android.chrome', ONLY = process.env.ONLY;
if (ONLY && !['notifications', 'touch'].includes(ONLY)) { console.error('ONLY is "notifications" or "touch".'); process.exit(1); }
const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(os.homedir(), 'Library/Android/sdk'), path.join(os.homedir(), 'Android/Sdk'), '/opt/homebrew/share/android-commandlinetools'].find((d) => d && existsSync(path.join(d, 'emulator')));
const maestro = [process.env.MAESTRO, path.join(os.homedir(), '.maestro', 'bin', 'maestro')].find((f) => f && existsSync(f)) ?? 'maestro';
const quiet = { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' };
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: quiet });
if (!sdk) { console.error('The Android check needs the Android emulator. Install Android Studio, or set ANDROID_HOME.'); process.exit(1); }
const adb = (...args) => run(path.join(sdk, 'platform-tools', 'adb'), args).trim();
try { run(maestro, ['--version']); } catch { console.error('The Android check needs Maestro. Install it from https://maestro.dev'); process.exit(1); }
if (!run(path.join(sdk, 'emulator', 'emulator'), ['-list-avds']).split('\n').includes(AVD)) {
  console.error(`There is no virtual phone "${AVD}". Make one with Google APIs, for example:\n  avdmanager create avd -n ${AVD} -k "system-images;android-36;google_apis;arm64-v8a"`); process.exit(1);
}

// The emulator: started if this virtual phone is off, and shut down at the end only if this check started it.
const running = () => adb('devices').split('\n').map((l) => l.split('\t')[0]).filter((s) => s.startsWith('emulator-')).find((s) => { try { return adb('-s', s, 'emu', 'avd', 'name').split('\n')[0].trim() === AVD; } catch { return false; } });
let serial = running(); const started = !serial;
if (started) {
  const port = 5554 + 2 * Math.floor(Math.random() * 60);
  spawn('nice', ['-n', '15', path.join(sdk, 'emulator', 'emulator'), '-avd', AVD, '-port', String(port), '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-metrics'], { stdio: 'ignore', detached: true }).unref();
  serial = await until('the emulator starts', () => running(), 180000);
}
const shell = (...args) => adb('-s', serial, 'shell', ...args);
await until('Android starts', () => { try { return shell('getprop', 'sys.boot_completed') === '1'; } catch { return false; } }, 300000);

// Two demo servers, as in the page check: a made-up Tailscale name, phone.localhost, with its own certificate. Chrome on the phone reaches them through adb.
// Each part answers the two open questions of the demo, so each part has a demo of its own.
process.env.TOKTOK_HOME = temp('home');
const { serve } = await import('../src/serve.js'), { certParts } = await import('../src/phone.js'), { token } = await import('../src/config.js');
const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', '-', '-subj', '/CN=phone.localhost', '-days', '2'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const one = await demo(), two = await demo(), work = temp('android', Boolean(process.env.KEEP)), shots = temp('android-pictures', true);
console.log(`The Android check runs on the virtual phone ${AVD} (${serial}). Pictures: ${shots}`);

const keyboard = () => /mInputShown=true/.test(shell('dumpsys', 'input_method')), rotation = shell('cmd', 'window', 'user-rotation');
// In the page: the place of the smallest part in view whose words or name start with t. The feed also holds the cards out of view, and a sheet lies over the feed.
const seen = `((t) => { const r = [...document.querySelectorAll('body *')].filter((e) => (e.getAttribute('aria-label') ?? e.textContent).trim().startsWith(t)).map((e) => e.getBoundingClientRect())
  .filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth).sort((a, b) => a.width * a.height - b.width * b.height)[0];
  return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2, w: r.width, h: r.height } : null; })`;
let failed = true, devtools = 0, tab = null, state = async () => '';
try {
  // A clean Chrome without its first screens, and a phone that stands. Android lets Chrome show notifications, and the page still asks for its own. The certificate of the demo is its own, so Chrome must accept it.
  shell('cmd', 'statusbar', 'collapse'); shell('input', 'keyevent', 'KEYCODE_WAKEUP'); shell('wm', 'dismiss-keyguard'); shell('cmd', 'window', 'user-rotation', 'lock', '0');
  shell('am', 'force-stop', CHROME); shell('pm', 'clear', CHROME); shell('pm', 'grant', CHROME, 'android.permission.POST_NOTIFICATIONS'); shell('cmd', 'notification', 'set_dnd', 'off');
  shell(`echo '_ --ignore-certificate-errors --disable-fre --no-default-browser-check --no-first-run "--host-resolver-rules=${[one, two].map((d) => `MAP phone.localhost:${d.near} 10.0.2.2:${d.relay}`).join(', ')}"' > /data/local/tmp/chrome-command-line`);
  devtools = Number(adb('-s', serial, 'forward', 'tcp:0', 'localabstract:chrome_devtools_remote'));
  if (ONLY !== 'touch') await notifications();
  if (ONLY !== 'notifications') await touch();
  failed = false;
} catch (e) {
  console.error(e.message, await state());
} finally {
  try {
    shell('cmd', 'statusbar', 'collapse'); shell('cmd', 'window', 'user-rotation', 'lock', '0'); if (rotation === 'free') shell('cmd', 'window', 'user-rotation', 'free');
    if (devtools) adb('-s', serial, 'forward', '--remove', `tcp:${devtools}`); if (!process.env.KEEP) shell('rm', '-f', '/data/local/tmp/chrome-command-line');
  } catch { /* the emulator ended */ }
  if (started) try { adb('-s', serial, 'emu', 'kill'); } catch { /* it ended already */ }
}
console.log(failed ? `The Android check FAILED. Pictures: ${shots}${process.env.KEEP ? `, logs of Maestro: ${work}` : ''}` : `ok: TokTok on Android. Pictures: ${shots}`);
process.exit(failed ? 1 : 0);

// Part 1, in the first demo: turn on the notifications, then Approve and Refuse in a notification.
async function notifications() {
  const { origin, sent } = one, cdp = await open(one);
  // The push address is made up before the page starts again, so Chrome never asks Google.
  await cdp.send('Page.enable'); await cdp.send('ServiceWorker.enable'); await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: fakePush }); await cdp.send('Page.reload');
  await until('Chrome on the phone opens TokTok', () => cdp.look("Boolean(document.getElementById('feed'))").catch(() => false), 30000);
  // After a failed flow, the state of the page says more than a picture.
  state = async () => JSON.stringify({ sent: sent.length, ...(await cdp.send('Runtime.evaluate', { expression: "({ secure: isSecureContext, allowed: Notification.permission, toast: document.getElementById('toast')?.textContent, madeUp: String(PushManager.prototype.subscribe).includes('fcm/send/test') })", returnByValue: true }).catch((e) => ({ result: { value: { cdp: e.message } } }))).result.value });
  await flow('turn-on', 'turn on the notifications');
  await until('the test message', () => sent.length >= 1, 30000);

  // Two notifications, as the computer sends them: Approve and Refuse for a question, Refuse alone for a step that deletes files.
  const registrationId = await until('the worker of the page', () => cdp.workers.get(origin)), deliver = (m) => cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: JSON.stringify(m) });
  shell('input', 'keyevent', 'KEYCODE_HOME');
  // Android opens the newest notification, so the one with Approve comes last.
  await deliver({ title: 'codex needs you', body: 'bakery-shop: wants to run rm -r src/old-prices', key: 'demo-1', count: 2, ask: { sig: 'd1', yes: -1, no: 2 } }); await wait(500);
  await deliver({ title: 'claude-code needs you', body: 'weather-app: How do you want to see the rain?', key: 'demo-2', count: 2, ask: { sig: 'd2', yes: 0, no: -1 } });
  await wait(1500); shell('cmd', 'statusbar', 'expand-notifications');
  await flow('approve', 'Approve in the notification');
  await until('the answer of Approve', async () => (await question(one, 'demo-2')) === null, 15000);
  shell('cmd', 'statusbar', 'expand-notifications');
  await flow('refuse', 'Refuse in the notification, and no Approve for a delete');
  await until('the answer of Refuse', async () => (await question(one, 'demo-1')) === null, 15000); assert.ok(await question(one, 'demo-2') === null);
  shell('cmd', 'statusbar', 'collapse');
}
// Part 2, in the second demo: the page by touch. The phone stands at the start.
async function touch() {
  // After part 1, Chrome told Maestro of no part of the page once the terminal was open, and the cause is not known. After a new start, with the tab of part 1 closed, Chrome works.
  if (tab) { await fetch(`http://127.0.0.1:${devtools}/json/close/${tab.id}`); await wait(500); shell('am', 'force-stop', CHROME); }
  const page = await open(two), look = page.look, cards = () => look("document.getElementById('feed')?.children.length > 0").catch(() => false);
  await until('Chrome on the phone opens the second demo', cards, 30000);
  // After part 1, Chrome gave Maestro the place of a sheet from before it slid in, so a tap hit another button. Without motion, a sheet is at its place at once.
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  // A new page gives a tip and asks for notifications. Part 1 tested both, so this page starts as if you had seen them.
  await look("localStorage.setItem('toktok-tip', '1'); localStorage.setItem('toktok-push', '1')"); await page.send('Page.reload');
  await wait(1000); await until('the second demo opens again', cards, 30000);
  state = async () => JSON.stringify({ keyboard: keyboard(), ...(await look("({ focus: document.activeElement?.tagName, value: document.activeElement?.value, width: innerWidth, height: innerHeight, turned: screen.orientation.type, toast: document.getElementById('toast')?.textContent, terminal: !document.getElementById('term').hidden })").catch((e) => ({ cdp: e.message }))) });
  const box = () => look("(() => { const r = document.querySelector('#term textarea')?.getBoundingClientRect(); return r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2, w: r.width }; })()");
  const term = async () => {
    const t = { back: await look(`${seen}('Turn back')`), tab: await look(`${seen}('Tab')`), box: await box(), value: await look("document.querySelector('#term textarea')?.value"), width: await look('innerWidth'), turned: (await look('screen.orientation.type')).startsWith('landscape') };
    assert.ok(t.back && t.tab && t.box, `Turn back, Tab or the text box of the terminal is not in view: ${JSON.stringify(t)}`); return t;
  };

  await flow('terminal', 'type in the full terminal while the phone stands');
  await typing('the terminal, phone up');
  let t = await term();
  assert.ok(!t.turned && t.back.w > t.back.h, 'the terminal is on its side while the phone stands');
  assert.equal(t.value, 'ls -la', 'the text box of the terminal does not take the words');

  await flow('turn', 'turn the phone while the terminal is open');
  await typing('the terminal, phone turned');
  t = await term();
  assert.ok(t.turned, 'the phone did not turn');
  assert.ok(t.back.w > t.back.h, 'the terminal is on its side in the turned phone');
  // While you type in a turned phone, the keyboard leaves only a low strip of the page. The text box and the keys share one row there.
  assert.ok(Math.abs(t.tab.mid - t.box.mid) <= 6, `the keys are not in the row of the text box: ${JSON.stringify(t)}`);
  assert.ok(t.box.w > t.width * 0.4, 'the text box of the turned terminal is too narrow');

  await flow('key', 'a key of the terminal, then more words');
  assert.ok(keyboard(), 'a key of the terminal closes the keyboard');
  const after = await term();
  assert.ok(Math.abs(after.tab.mid - t.tab.mid) <= 6, 'the row moves after a key');
  assert.equal(after.value, 'ls -la /tmp', 'the turned terminal does not take the words');
  // The message of the computer was over the terminal, in view. It is gone now, so the check shows it again for a moment, and a tap could reach it.
  const note = await look("(() => { const t = document.getElementById('toast'), was = t.hidden; t.hidden = false; t.style.pointerEvents = 'auto'; const r = t.getBoundingClientRect(), on = t.contains(document.elementFromPoint((r.left + r.right) / 2, r.top + 4)); t.hidden = was; t.style.pointerEvents = ''; return { text: t.textContent, top: r.top, height: innerHeight, on }; })()");
  assert.ok(note.text.includes('This is a demo'), 'the key did not come to the computer');
  assert.ok(note.on && note.top >= 0 && note.top < note.height - 10, `the message of the computer is under the terminal, or out of view: ${JSON.stringify(note)}`);

  await flow('back', 'leave the terminal while the keyboard is up');
  // The feed of a turned phone takes the whole screen. A small drawn phone in the middle would have its buttons far from the edge.
  const [width, height, share, yes, above, below] = [await look('innerWidth'), await look('innerHeight'), ...await Promise.all(['Share', 'Yes', 'Wants to run', 'This deletes'].map((x) => look(`${seen}(${JSON.stringify(x)})`)))];
  assert.ok(share && yes && above && below, `a part of the turned feed is not in view: ${JSON.stringify({ share, yes, above, below })}`);
  assert.ok(share.right > width * 0.85, 'the turned feed is a small drawn phone, not the whole screen');
  // A command must show in full before you approve it. The choices go to the right of the command, because the turned page is low.
  assert.ok(yes.left > width * 0.4, 'the choices are under the command in the turned phone, so the command has almost no room');
  assert.ok(below.top > above.bottom + 20, 'no room for the command between its lines');
  assert.ok(below.bottom <= height, 'the end of the command is below the screen');
  assert.ok(Math.max(above.right, below.right) <= yes.left + 1, 'the command is not at the left of the choices');

  await flow('own-answer', 'your own answer to a question');
  await typing('your own answer');
  await flow('send-answer', 'send your own answer, and find it in the chat');
  assert.ok(await question(two, 'demo-2') === null, 'the question is still open after your answer');
  await typing('the chat');
  await flow('chat', 'write in the chat');
}
// A demo server with a phone link. The emulator reaches 127.0.0.1 of this computer at 10.0.2.2, and the address for phones of the demo is ::1.
// So Chrome sends phone.localhost to a small relay, and the relay goes on to ::1.
async function demo() {
  const port = await freePort(), sent = [];
  await serve({ port, demo: true, wait: 200, send: async (sub, keys, m) => { sent.push(m); return 201; }, find: { tailscale: async () => ({ ip: '::1', mask: '' }), tailPhone: async () => 'on', tailName: async () => 'phone.localhost', certificate: async () => ({ name: 'phone.localhost', ...certParts(pem) }) } });
  const mac = new Link(`mac.${token()}`, `http://127.0.0.1:${port}`); await mac.json('phone', { mode: 'tailscale', secure: true }); await until('the encrypted address', async () => (await mac.json('phone')).secure === 'on');
  const { url } = await mac.json('phone', { invite: true }), { origin, port: near } = new URL(url);
  const relay = net.createServer((c) => { const s = net.connect(Number(near), '::1'); c.pipe(s).pipe(c); c.on('error', () => s.destroy()); s.on('error', () => c.destroy()); });
  await new Promise((ok) => relay.listen(0, '127.0.0.1', ok)); relay.unref();
  return { port, url, origin, near, relay: relay.address().port, sent };
}
// Opens the phone link of a demo in Chrome on the phone, and gives the DevTools line to that tab. typing() reads the tab that opened last.
async function open(d) {
  shell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', d.url, CHROME);
  const t = await until('the page in Chrome', async () => (await (await fetch(`http://127.0.0.1:${devtools}/json/list`).catch(() => null))?.json().catch(() => null))?.find((x) => x.type === 'page' && x.url.startsWith(d.origin)), 60000);
  return (tab = Object.assign(await talk(t.webSocketDebuggerUrl), { id: t.id }));
}
// The words that you type must stay in view above the keyboard of the phone.
async function typing(what) {
  await until(`${what}: the keyboard of the phone opens`, keyboard, 10000); await wait(1000);
  const f = await tab.look("(() => { const e = document.activeElement, r = e.getBoundingClientRect(), v = visualViewport; return { tag: e.tagName, top: r.top, bottom: r.bottom, seen: Math.min(innerHeight, v.offsetTop + v.height) }; })()");
  assert.equal(f.tag, 'TEXTAREA', `${what}: no text box has the focus`);
  assert.ok(f.top >= 0 && f.bottom <= f.seen + 1, `${what}: the keyboard covers the text box, or it is above the screen: ${JSON.stringify(f)}`);
}
// The question that a card shows now, read from the live data of the computer. Reading changes nothing.
function question(d, key) {
  const line = new Link(`mac.${token()}`, `http://127.0.0.1:${d.port}`);
  return new Promise((ok) => { line.stream(() => {}, (s) => { const a = s.agents?.find((x) => x.key === key); if (a) { ok(a.menu?.sig ?? null); line.cut(); } }).then(() => ok(undefined)); });
}
// One Maestro flow of ci/android. It fails the check when the flow fails, or when no flow ran.
async function flow(name, what) {
  console.log(`\n== ${what}`);
  const report = path.join(work, `${name}.xml`), code = await new Promise((ok) => spawn('nice', ['-n', '15', maestro, '--device', serial, 'test', path.join(root, 'ci', 'android', `${name}.yaml`), '-e', `SHOTS=${shots}`,
    '--format', 'junit', '--output', report, '--test-output-dir', path.join(work, name), '--debug-output', path.join(work, `${name}-debug`), '--flatten-debug-output'], { stdio: 'inherit', env: quiet }).on('exit', ok));
  const xml = existsSync(report) ? readFileSync(report, 'utf8') : '';
  assert.ok(code === 0 && /<testcase\b/.test(xml) && !/<(failure|error)\b/.test(xml), `This did not happen: ${what}`);
}
// The DevTools line of Chrome on the phone, for the made-up push address and to hand a message to the worker of the page.
async function talk(address) {
  const ws = new WebSocket(address), open = new Map(), workers = new Map(); let n = 0;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('No line to Chrome on the phone.')); });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'ServiceWorker.workerRegistrationUpdated') for (const r of m.params.registrations) workers.set(new URL(r.scopeURL).origin, r.registrationId);
    if (m.id && open.has(m.id)) { const [ok, no] = open.get(m.id); open.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; open.set(id, [ok, no]); setTimeout(() => { if (open.delete(id)) no(new Error(`Chrome does not answer: ${method}`)); }, 30000); ws.send(JSON.stringify({ id, method, params })); });
  // The value of an expression in the page. A part that the page does not have gives null.
  const look = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(`The page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`); return r.result.value ?? null; };
  return { workers, send, look };
}
