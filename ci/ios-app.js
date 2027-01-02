// npm run test:ios-app: the iPhone app in ios/. The format of the Swift code, the tests of the shared code, then the app on an iPhone simulator with the Maestro flows of ios/maestro.
// It needs a Mac with Xcode, xcodegen (brew install xcodegen) and Maestro (https://maestro.dev). "npm run test:ios-app -- --kit" checks only the format and the shared code, without a simulator.
// It uses its own simulator, "toktok-check". Nothing goes to Apple, and Maestro sends no analytics. The app gets only an ad-hoc signature of this Mac, with no Apple account: iOS keeps no keychain entry for an app without a signature. The build goes in a temporary folder, and the project in ios/TokTok.xcodeproj, which git ignores.
// The app pairs with a demo computer in this program: TokTok with made-up agents and its own home folder. Its phone link is on a made-up Tailscale address (::1), so it opens nothing in your network.
// The demo announces itself as TokTok does in a Wi-Fi, but only on the loopback interface of this Mac: nothing goes into the Wi-Fi.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Link } from '../public/link.js';
import { freePort, temp } from './start.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), ios = path.join(root, 'ios'), NAME = 'toktok-check', kitOnly = process.argv.includes('--kit');
// FLOW=web runs only ios/maestro/web.yaml, while you work on it. It is not the whole check.
const FLOW = process.env.FLOW?.replace(/[^\w-]/g, '');
if (FLOW && !existsSync(path.join(import.meta.dirname, '..', 'ios', 'maestro', `${FLOW}.yaml`))) { console.error(`There is no flow ios/maestro/${FLOW}.yaml.`); process.exit(1); }
const maestro = [process.env.MAESTRO, path.join(os.homedir(), '.maestro', 'bin', 'maestro')].find((f) => f && existsSync(f)) ?? 'maestro';
const quiet = { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' };
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: quiet, ...opts });
// The builds of Xcode take all cores. Other work on this computer goes first.
const low = (args) => new Promise((ok) => spawn('nice', ['-n', '15', ...args], { stdio: 'inherit', env: quiet }).on('exit', (code) => ok(code === 0)));
if (process.platform !== 'darwin') { console.log('The iPhone app needs a Mac with Xcode.'); process.exit(0); }
const needs = [['xcrun', ['swift-format', '--version'], 'Install Xcode.'], ...(kitOnly ? [] : [['xcodegen', ['--version'], 'Install it with: brew install xcodegen'], [maestro, ['--version'], 'Install it from https://maestro.dev']])];
for (const [tool, args, how] of needs) try { run(tool, args); } catch { console.error(`The iPhone app needs ${path.basename(tool)}. ${how}`); process.exit(1); }

const step = async (what, job) => { console.log(`\n== ${what}`); if (!(await job())) { console.error(`The iPhone app check FAILED: ${what}`); process.exit(1); } };
await step('the format of the Swift code (swift format lint --strict)', () => low(['xcrun', 'swift-format', 'lint', '--strict', '--recursive', ios]));
await step('the shared code (swift test in ios/Kit)', () => low(['xcrun', 'swift', 'test', '--package-path', path.join(ios, 'Kit'), '--scratch-path', temp('kit'), '--jobs', '2']));
if (kitOnly) { console.log('\nok: the format and the shared code of the iPhone app'); process.exit(0); }

// The simulator: made one time, started if it is off, and shut down at the end only if this check started it.
const devices = () => Object.values(JSON.parse(run('xcrun', ['simctl', 'list', 'devices', '-j'])).devices).flat();
let sim = devices().find((d) => d.name === NAME && d.isAvailable);
if (!sim) {
  const runtime = JSON.parse(run('xcrun', ['simctl', 'list', 'runtimes', '-j'])).runtimes.filter((r) => r.platform === 'iOS' && r.isAvailable).at(-1);
  const type = runtime?.supportedDeviceTypes.filter((t) => /^iPhone \d+$/.test(t.name)).at(-1);
  if (!type) { console.error('Xcode has no iPhone simulator. Add one in Xcode > Settings > Components.'); process.exit(1); }
  run('xcrun', ['simctl', 'create', NAME, type.identifier, runtime.identifier]); sim = devices().find((d) => d.name === NAME);
}
const started = sim.state !== 'Booted', work = temp('ios', Boolean(process.env.KEEP));
let flows = [], failed = [], missed = [], wrong = [];

// The demo computer, and a new phone link of it. The app reaches it at 127.0.0.1 with TLS and the certificate of the demo, as a phone reaches a computer in its Wi-Fi.
// OTHER is the same link with the fingerprint of another certificate: the app must refuse it.
process.env.TOKTOK_HOME = temp('home');
const { serve } = await import('../src/serve.js'), { token } = await import('../src/config.js');
const port = await freePort(), base = `http://127.0.0.1:${port}`, mac = new Link(`mac.${token()}`, base);
await serve({ port, demo: true, wait: 200, find: { tailscale: async () => ({ ip: '::1', mask: '' }), tailPhone: async () => 'on' } });
await mac.json('phone', { mode: 'tailscale' });
const [, invite, tls] = /#(k=[0-9a-f]{8}\.[0-9a-f]{32})&tls=([0-9a-f]{64})$/.exec((await mac.json('phone', { invite: true })).url), link = `${base}/#${invite}&tls=${tls}`;
const other = `${base}/#${invite}&tls=${tls.startsWith('ab') ? 'cd' : 'ab'}${tls.slice(2)}`;
// GONE is an address where nothing listens: the old address of a computer that moved. The app finds the demo again by its announcement.
// A false computer announces the same fingerprint, with another certificate. The app must send it nothing: no request gets to it.
const { announce } = await import('../src/phone.js'), { makeCert } = await import('../src/tls.js'), gone = `http://127.0.0.1:${await freePort()}`;
let falseAsks = 0; const stranger = makeCert(), decoy = https.createServer({ cert: stranger.cert, key: stranger.key }, (req, res) => { falseAsks++; res.end('{}'); });
await new Promise((ok) => decoy.listen(0, '127.0.0.1', ok));
const said = [announce({ ip: '127.0.0.1', port, tls, only: true }), announce({ ip: '127.0.0.1', port: decoy.address().port, tls, only: true, label: 'TokTok false', host: 'toktok-false.local' })];
// One agent as the computer has it now.
// An agent that is not there gives undefined after 20 seconds, so the check does not wait forever.
const agent = (key) => new Promise((ok) => {
  const line = new Link(`mac.${token()}`, base), end = (a) => { clearTimeout(late); ok(a); line.cut(); }, late = setTimeout(end, 20_000);
  line.stream(() => {}, (s) => { const a = s.agents?.find((x) => x.key === key); if (a) end(a); }).then(() => end(undefined), () => end(undefined));
});

// The width and the height of a JPEG, from its frame header, or null.
const jpegSize = (b) => {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  }
  return null;
};

// Not with step() from here: its exit would leave the simulator on.
try {
  if (started) run('xcrun', ['simctl', 'boot', sim.udid]);
  run('xcrun', ['simctl', 'bootstatus', sim.udid, '-b']);
  // The project goes next to its files (git ignores it), because Xcode reads the Info.plist of each extension from there.
  run('xcodegen', ['generate', '--spec', path.join(ios, 'project.yml'), '--project', ios, '--quiet']);
  console.log('\n== the build of the app for the simulator');
  if (await low(['xcrun', 'xcodebuild', 'build', '-project', path.join(ios, 'TokTok.xcodeproj'), '-scheme', 'TokTok', '-destination', `id=${sim.udid}`,
    '-derivedDataPath', path.join(work, 'build'), '-jobs', '2', 'CODE_SIGN_IDENTITY=-', 'CODE_SIGN_STYLE=Manual', 'DEVELOPMENT_TEAM=', ...(process.env.VERBOSE ? [] : ['-quiet'])])) {
    run('xcrun', ['simctl', 'install', sim.udid, path.join(work, 'build', 'Build', 'Products', 'Debug-iphonesimulator', 'TokTok.app')]);
    console.log(`\n== the Maestro flows of ios/maestro on the simulator ${NAME}`);
    // Maestro says "passed" also when it found no flow. The report says how many ran.
    const test = async (dir, out) => {
      const file = path.join(work, `${out}.xml`);
      await low([maestro, '--device', sim.udid, 'test', dir, '-e', `LINK=${link}`, '-e', `OTHER=${other}`, '-e', `GONE=${gone}`, '--format', 'junit', '--output', file,
        '--test-output-dir', path.join(work, out), '--debug-output', path.join(work, `${out}-debug`), '--flatten-debug-output']);
      const xml = existsSync(file) ? readFileSync(file, 'utf8') : '';
      return [...xml.matchAll(/<testcase\b[^>]*\bname="([^"]*)"[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)].map((m) => ({ name: m[1], ok: !/<(failure|error)\b/.test(m[3] ?? '') }));
    };
    flows = await test(FLOW ? path.join(ios, 'maestro', `${FLOW}.yaml`) : path.join(ios, 'maestro'), 'maestro');
    // The same app with the largest letters that are not for accessibility: a card must still fit the screen. The size goes back after.
    if (!FLOW) {
      console.log('\n== the Maestro flows of ios/maestro/large, with large letters');
      run('xcrun', ['simctl', 'ui', sim.udid, 'content_size', 'extra-extra-extra-large']);
      try { flows.push(...(await test(path.join(ios, 'maestro', 'large'), 'maestro-large'))); } finally { run('xcrun', ['simctl', 'ui', sim.udid, 'content_size', 'large']); }
    }
    failed = flows.filter((f) => !f.ok);
    // What the computer got from the app. Maestro sees only the screen.
    if (flows.some((f) => f.ok && /pairs/.test(f.name))) {
      const [shop, weather, phones] = await Promise.all([agent('demo-1'), agent('demo-2'), mac.json('phone')]);
      for (const [bad, what] of [[shop?.menu, 'the approval of the bakery shop'], [!JSON.stringify(weather?.steps ?? []).includes('Dots for each hour'), 'your own answer to the weather question'], [!phones.devices.some((d) => d.name === 'iPhone'), 'the iPhone in its list of phones']]) {
        if (bad) missed.push(what);
      }
    }
    if (flows.some((f) => f.ok && /photo/.test(f.name))) {
      // The photo is a JPEG of at most 2000 pixels on its longest side, as the web page makes it.
      const plan = await agent('demo-7'), step = (plan?.steps ?? []).findLast((s) => s.kind === 'user' && s.photo && s.text === 'The button is too small');
      const got = step && await mac.whole(`image?key=demo-7&n=${step.n}`, null, 10_000).catch(() => null), bytes = got?.status === 200 ? Buffer.from(got.data) : Buffer.alloc(0), side = jpegSize(bytes);
      if (!side || Math.max(...side) > 2000) missed.push(`the photo with your words (${side ? side.join(' x ') : 'no JPEG'})`);
    }
    if (falseAsks) wrong.push(`the false computer got ${falseAsks} requests of the app`);
    if (flows.some((f) => f.ok && /buttons/.test(f.name))) {
      const snake = await agent('demo-3'), said = (t) => (snake?.steps ?? []).some((s) => s.kind === 'user' && s.text === t);
      for (const [bad, what] of [[(snake?.hearts ?? 0) < 1, 'the heart'], [!said('Run the tests again'), 'your message in the chat'], [!said('Explain it shorter'), 'the saved reply'], [!said('Make the tests faster'), 'the spoken message'], [!snake?.pinned, 'the pin'], [snake?.snoozed !== false, 'the wake of the snoozed card']]) {
        if (bad) missed.push(what);
      }
    }
  }
  try { run('xcrun', ['simctl', 'uninstall', sim.udid, 'com.volkancirik.toktok']); } catch { /* the build failed, so the app is not there */ }
} finally {
  for (const a of said) a.stop();
  decoy.close();
  if (started) run('xcrun', ['simctl', 'shutdown', sim.udid]);
}
for (const f of failed) console.error(`  failed: ${f.name}`);
for (const m of missed) console.error(`  the computer did not get ${m}`);
for (const w of wrong) console.error(`  ${w}`);
const ok = flows.length > 0 && !failed.length && !missed.length && !wrong.length;
console.log(`\nMaestro flows: ${flows.length - failed.length} of ${flows.length} passed`);
console.log(ok ? `ok: the iPhone app${FLOW ? ` (only ${FLOW}.yaml)` : ''}` : `The iPhone app check FAILED.${process.env.KEEP ? ` Pictures and logs: ${work}` : ' KEEP=1 keeps the pictures and logs of Maestro.'}`);
process.exit(ok ? 0 : 1);
