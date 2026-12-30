// npm run test:android: TokTok in Chrome on an Android emulator. Maestro taps like a person: it turns on the notifications, and it taps Approve and Refuse in real notifications of Android.
// It needs the Android emulator with a virtual phone that has Google APIs, and Maestro (https://maestro.dev). It uses its own demo server, and the push address is made up, so nothing goes to Google.
// The virtual phone is "toktok-check" (TOKTOK_AVD gives another one). The check clears Chrome on it, so use a virtual phone for tests only.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Link } from '../public/link.js';
import { fakePush, freePort, temp, until, wait } from './start.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), AVD = process.env.TOKTOK_AVD || 'toktok-check', CHROME = 'com.android.chrome';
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

// The demo server, as in the page check: a made-up Tailscale name, phone.localhost, with its own certificate. Chrome on the phone reaches it through adb.
process.env.TOKTOK_HOME = temp('home');
const { serve } = await import('../src/serve.js'), { certParts } = await import('../src/phone.js'), { token } = await import('../src/config.js'), port = await freePort(), sent = [];
const pem = execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', '-', '-subj', '/CN=phone.localhost', '-days', '2'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
await serve({ port, demo: true, wait: 200, send: async (sub, keys, m) => { sent.push(m); return 201; }, find: { tailscale: async () => ({ ip: '::1', mask: '' }), tailPhone: async () => 'on', tailName: async () => 'phone.localhost', certificate: async () => ({ name: 'phone.localhost', ...certParts(pem) }) } });
const mac = new Link(`mac.${token()}`, `http://127.0.0.1:${port}`); await mac.json('phone', { mode: 'tailscale', secure: true }); await until('the encrypted address', async () => (await mac.json('phone')).secure === 'on');
const { url } = await mac.json('phone', { invite: true }), { origin, port: near } = new URL(url), work = temp('android', Boolean(process.env.KEEP)), shots = temp('android-pictures', true);
console.log(`The Android check runs on the virtual phone ${AVD} (${serial}). Pictures: ${shots}`);

let failed = true, devtools = 0, state = async () => '';
try {
  // A clean Chrome without its first screens. Android lets Chrome show notifications, and the page still asks for its own. The certificate of the demo is its own, so Chrome must accept it.
  shell('cmd', 'statusbar', 'collapse'); shell('input', 'keyevent', 'KEYCODE_WAKEUP'); shell('wm', 'dismiss-keyguard');
  shell('am', 'force-stop', CHROME); shell('pm', 'clear', CHROME); shell('pm', 'grant', CHROME, 'android.permission.POST_NOTIFICATIONS'); shell('cmd', 'notification', 'set_dnd', 'off');
  // The emulator reaches 127.0.0.1 of this computer at 10.0.2.2, and the address for phones of the demo is ::1. So Chrome sends phone.localhost to a small relay, and the relay goes on to ::1.
  const relay = net.createServer((c) => { const s = net.connect(Number(near), '::1'); c.pipe(s).pipe(c); c.on('error', () => s.destroy()); s.on('error', () => c.destroy()); });
  await new Promise((ok) => relay.listen(0, '127.0.0.1', ok)); relay.unref();
  shell(`echo '_ --ignore-certificate-errors --disable-fre --no-default-browser-check --no-first-run "--host-resolver-rules=MAP phone.localhost:${near} 10.0.2.2:${relay.address().port}"' > /data/local/tmp/chrome-command-line`);
  shell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, CHROME);
  devtools = Number(adb('-s', serial, 'forward', 'tcp:0', 'localabstract:chrome_devtools_remote'));
  const tab = await until('the page in Chrome', async () => (await (await fetch(`http://127.0.0.1:${devtools}/json/list`).catch(() => null))?.json().catch(() => null))?.find((t) => t.type === 'page' && t.url.startsWith(origin)), 60000);
  const cdp = await talk(tab.webSocketDebuggerUrl);
  // The push address is made up before the page starts again, so Chrome never asks Google.
  await cdp.send('Page.enable'); await cdp.send('ServiceWorker.enable'); await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: fakePush }); await cdp.send('Page.reload');
  await until('Chrome on the phone opens TokTok', async () => (await cdp.send('Runtime.evaluate', { expression: "Boolean(document.getElementById('feed'))", returnByValue: true }).catch(() => null))?.result?.value, 30000);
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
  await until('the answer of Approve', async () => (await question('demo-2')) === null, 15000);
  shell('cmd', 'statusbar', 'expand-notifications');
  await flow('refuse', 'Refuse in the notification, and no Approve for a delete');
  await until('the answer of Refuse', async () => (await question('demo-1')) === null, 15000); assert.ok(await question('demo-2') === null);
  failed = false;
} catch (e) {
  console.error(e.message, await state());
} finally {
  try { shell('cmd', 'statusbar', 'collapse'); if (devtools) adb('-s', serial, 'forward', '--remove', `tcp:${devtools}`); if (!process.env.KEEP) shell('rm', '-f', '/data/local/tmp/chrome-command-line'); } catch { /* the emulator ended */ }
  if (started) try { adb('-s', serial, 'emu', 'kill'); } catch { /* it ended already */ }
}
console.log(failed ? `The Android check FAILED. Pictures: ${shots}${process.env.KEEP ? `, logs of Maestro: ${work}` : ''}` : `ok: TokTok on Android. Pictures: ${shots}`);
process.exit(failed ? 1 : 0);

// The question that a card shows now, read from the live data of the computer. Reading changes nothing.
function question(key) {
  const line = new Link(`mac.${token()}`, `http://127.0.0.1:${port}`);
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
  return { workers, send: (method, params = {}) => new Promise((ok, no) => { const id = ++n; open.set(id, [ok, no]); setTimeout(() => { if (open.delete(id)) no(new Error(`Chrome does not answer: ${method}`)); }, 30000); ws.send(JSON.stringify({ id, method, params })); }) };
}
