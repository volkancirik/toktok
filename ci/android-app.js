// npm run test:android-app: the Android app in android/. The tests of the shared code (JVM), Android Lint and the build, then the app on an Android emulator with the Maestro flows of android/maestro.
// It needs Java 17 or later, the Android SDK (ANDROID_HOME) with the platform and build tools of android/app/build.gradle.kts and an emulator image, and Maestro (https://maestro.dev).
// "npm run test:android-app -- --kit" runs only the tests of the shared code, which need no SDK. Gradle keeps its files in GRADLE_USER_HOME, or else in ~/.gradle.
// It uses the virtual phone "toktok-check", as npm run test:android (TOKTOK_AVD gives another one). If that phone is off, the check starts it on a port from 5600, where adb does not look by itself, so other tools on this computer do not see it, and it shuts it down at the end. Nothing goes to Google, and Maestro sends no analytics.
// The app pairs with a demo computer in this program: TokTok with made-up agents and its own home folder, on a made-up Tailscale address (::1). adb reverse gives the emulator the port of this computer, so the app reaches it at 127.0.0.1 with TLS and the certificate of the demo, as a phone reaches a computer in its Wi-Fi.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Link } from '../public/link.js';
import { freePort, temp, until } from './start.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), android = path.join(root, 'android'), AVD = process.env.TOKTOK_AVD || 'toktok-check', APP = 'com.volkancirik.toktok';
const kitOnly = process.argv.includes('--kit');
// FLOW=feed runs only android/maestro/feed.yaml, while you work on it. It is not the whole check.
const FLOW = process.env.FLOW?.replace(/[^\w-]/g, '');
if (FLOW && !existsSync(path.join(android, 'maestro', `${FLOW}.yaml`))) { console.error(`There is no flow android/maestro/${FLOW}.yaml.`); process.exit(1); }
const maestro = [process.env.MAESTRO, path.join(os.homedir(), '.maestro', 'bin', 'maestro')].find((f) => f && existsSync(f)) ?? 'maestro';
const quiet = { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: quiet, ...opts });
// Gradle and the emulator take many cores. Other work on this computer goes first.
const low = (args, opts = {}) => new Promise((ok) => spawn('nice', ['-n', '15', ...args], { stdio: 'inherit', env: quiet, ...opts }).on('exit', (code) => ok(code === 0)));
const step = async (what, job) => { console.log(`\n== ${what}`); if (!(await job())) { console.error(`The Android app check FAILED: ${what}`); process.exit(1); } };
try { run('java', ['-version']); } catch { console.error('The Android app needs Java 17 or later.'); process.exit(1); }
const gradle = (...tasks) => low([path.join(android, 'gradlew'), '--console=plain', '-q', ...tasks], { cwd: android });

await step('the shared code (the JVM tests of android/kit)', () => gradle(':kit:test'));
if (kitOnly) { console.log('\nok: the shared code of the Android app'); process.exit(0); }

const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(os.homedir(), 'Library/Android/sdk'), path.join(os.homedir(), 'Android/Sdk'), '/opt/homebrew/share/android-commandlinetools'].find((d) => d && existsSync(path.join(d, 'emulator')));
if (!sdk) { console.error('The Android app needs the Android SDK with the emulator. Install Android Studio, or set ANDROID_HOME.'); process.exit(1); }
quiet.ANDROID_HOME = sdk;
try { run(maestro, ['--version']); } catch { console.error('The Android app needs Maestro. Install it from https://maestro.dev'); process.exit(1); }
const adb = (...args) => run(path.join(sdk, 'platform-tools', 'adb'), args).trim();
if (!run(path.join(sdk, 'emulator', 'emulator'), ['-list-avds']).split('\n').includes(AVD)) {
  console.error(`There is no virtual phone "${AVD}". Make one with Google APIs, for example:\n  avdmanager create avd -n ${AVD} -k "system-images;android-36;google_apis;arm64-v8a"`); process.exit(1);
}
// The flows test the build that ships: small, after R8, but with the debug key (the build type "check").
await step('Android Lint and the build of the app', () => gradle(':app:lintDebug', ':app:assembleCheck'));

// The emulator: started if this virtual phone is off, and shut down only if this check started it, also when the check fails or you stop it.
const name = (s) => { try { return adb('-s', s, 'shell', 'getprop', 'ro.boot.qemu.avd_name'); } catch { return ''; } };
const ready = () => adb('devices').split('\n').slice(1).map((l) => l.split('\t')).filter((p) => p[1] === 'device').map((p) => p[0]);
let serial = ready().find((s) => name(s) === AVD), emulator = null, own = [], down = false;
const started = !serial;
// It runs in the event 'exit', so it must not wait: also after process.exit() or an error. One time is enough.
const shutDown = () => {
  if (down || !emulator || emulator.exitCode !== null || emulator.signalCode !== null) return;
  down = true;
  try { adb('-s', own[0], 'emu', 'kill'); } catch { emulator.kill(); }
};
process.on('exit', shutDown);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));
if (started) {
  const port = 5600 + 2 * Math.floor(Math.random() * 40);
  own = [`emulator-${port}`, `127.0.0.1:${port + 1}`];
  emulator = spawn('nice', ['-n', '15', path.join(sdk, 'emulator', 'emulator'), '-avd', AVD, '-port', String(port), '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-metrics'], { stdio: 'ignore', env: quiet });
  // Only this emulator, by its port: a copy of the same virtual phone that another check started is not this one. The emulator tells adb
  // where it is; an older adb finds it only with connect.
  const look = () => {
    if (emulator.exitCode !== null) throw new Error(`The emulator stopped at once. Does another check use the virtual phone "${AVD}"?`);
    try { const on = ready(); return own.find((s) => on.includes(s)) ?? (adb('connect', own[1]), own.find((s) => ready().includes(s))); } catch { return undefined; }
  };
  serial = await until('the emulator starts', look, 180000);
}
// Maestro finds only the phones of the adb server on port 5037 and of the ports 5555 to 5585. So it goes straight to the adb port of this
// emulator (the port after the one of its console), and the phones of other tools stay out of the check.
const adbPort = Number(/^emulator-(\d+)$/.exec(serial)?.[1] ?? NaN) + 1 || Number(/^127\.0\.0\.1:(\d+)$/.exec(serial)?.[1]);
if (!adbPort) { console.error(`The check cannot find the adb port of the emulator ${serial}.`); process.exit(1); }
const shell = (...args) => adb('-s', serial, 'shell', ...args);
await until('Android starts', () => { try { return shell('getprop', 'sys.boot_completed') === '1'; } catch { return false; } }, 300000);
const work = temp('android-app', Boolean(process.env.KEEP)), fontScale = shell('settings', 'get', 'system', 'font_scale');
let flows = [], failed = [], missed = [], reversed = null;

// The demo computer, and a new phone link of it. OTHER is the same link with the fingerprint of another certificate: the app must refuse it.
process.env.TOKTOK_HOME = temp('home');
const { serve } = await import('../src/serve.js'), { token } = await import('../src/config.js');
const port = await freePort(), base = `http://127.0.0.1:${port}`, mac = new Link(`mac.${token()}`, base);
await serve({ port, demo: true, wait: 200, find: { tailscale: async () => ({ ip: '::1', mask: '' }), tailPhone: async () => 'on' } });
await mac.json('phone', { mode: 'tailscale' });
const [, invite, tls] = /#(k=[0-9a-f]{8}\.[0-9a-f]{32})&tls=([0-9a-f]{64})$/.exec((await mac.json('phone', { invite: true })).url), link = `${base}/#${invite}&tls=${tls}`;
const other = `${base}/#${invite}&tls=${tls.startsWith('ab') ? 'cd' : 'ab'}${tls.slice(2)}`;
// One agent as the computer has it now. An agent that is not there gives undefined after 20 seconds, so the check does not wait forever.
const agent = (key) => new Promise((ok) => {
  const line = new Link(`mac.${token()}`, base), end = (a) => { clearTimeout(late); ok(a); line.cut(); }, late = setTimeout(end, 20_000);
  line.stream(() => {}, (s) => { const a = s.agents?.find((x) => x.key === key); if (a) end(a); }).then(() => end(undefined), () => end(undefined));
});

// Not with step() from here: its exit would leave the emulator on.
try {
  reversed = adb('-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`);
  adb('-s', serial, 'install', '-r', '-t', path.join(android, 'app', 'build', 'outputs', 'apk', 'check', 'app-check.apk'));
  shell('settings', 'put', 'system', 'font_scale', '1.0');
  console.log(`\n== the Maestro flows of android/maestro on the emulator ${AVD} (${serial})`);
  // Maestro says "passed" also when it found no flow. The report says how many ran.
  const test = async (dir, out) => {
    const file = path.join(work, `${out}.xml`);
    await low([maestro, '--host', '127.0.0.1', '--port', String(adbPort), 'test', dir, '-e', `LINK=${link}`, '-e', `OTHER=${other}`, '--format', 'junit', '--output', file,
      '--test-output-dir', path.join(work, out), '--debug-output', path.join(work, `${out}-debug`), '--flatten-debug-output']);
    const xml = existsSync(file) ? readFileSync(file, 'utf8') : '';
    return [...xml.matchAll(/<testcase\b[^>]*\bname="([^"]*)"[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)].map((m) => ({ name: m[1], ok: !/<(failure|error)\b/.test(m[3] ?? '') }));
  };
  flows = await test(FLOW ? path.join(android, 'maestro', `${FLOW}.yaml`) : path.join(android, 'maestro'), 'maestro');
  // The same app with large letters: a card must still fit the screen. The size goes back after.
  if (!FLOW) {
    console.log('\n== the Maestro flows of android/maestro/large, with large letters');
    shell('settings', 'put', 'system', 'font_scale', '1.5');
    try { flows.push(...(await test(path.join(android, 'maestro', 'large'), 'maestro-large'))); } finally { shell('settings', 'put', 'system', 'font_scale', '1.0'); }
  }
  failed = flows.filter((f) => !f.ok);
  // What the computer got from the app. Maestro sees only the screen.
  if (flows.some((f) => f.ok && /pairs/.test(f.name))) {
    const [shop, weather, phones] = await Promise.all([agent('demo-1'), agent('demo-2'), mac.json('phone')]);
    for (const [bad, what] of [[shop?.menu, 'the approval of the bakery shop'], [!JSON.stringify(weather?.steps ?? []).includes('Dots for each hour'), 'your own answer to the weather question'], [!phones.devices.some((d) => d.name === 'Android phone'), 'the Android phone in its list of phones']]) {
      if (bad) missed.push(what);
    }
  }
  try { adb('-s', serial, 'uninstall', APP); } catch { /* the app is not there */ }
} finally {
  try {
    if (fontScale && fontScale !== 'null') shell('settings', 'put', 'system', 'font_scale', fontScale);
    if (reversed !== null) adb('-s', serial, 'reverse', '--remove', `tcp:${port}`);
  } catch { /* the emulator ended */ }
  shutDown();
}
for (const f of failed) console.error(`  failed: ${f.name}`);
for (const m of missed) console.error(`  the computer did not get ${m}`);
const ok = flows.length > 0 && !failed.length && !missed.length;
console.log(`\nMaestro flows: ${flows.length - failed.length} of ${flows.length} passed`);
console.log(ok ? `ok: the Android app${FLOW ? ` (only ${FLOW}.yaml)` : ''}` : `The Android app check FAILED.${process.env.KEEP ? ` Pictures and logs: ${work}` : ' KEEP=1 keeps the pictures and logs of Maestro.'}`);
process.exit(ok ? 0 : 1);
