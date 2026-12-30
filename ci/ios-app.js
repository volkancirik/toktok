// npm run test:ios-app: the iPhone app in ios/. The format of the Swift code, the tests of the shared code, then the app on an iPhone simulator with the Maestro flows of ios/maestro.
// It needs a Mac with Xcode, xcodegen (brew install xcodegen) and Maestro (https://maestro.dev). "npm run test:ios-app -- --kit" checks only the format and the shared code, without a simulator.
// It uses its own simulator, "toktok-check". Nothing is signed or sent to Apple, and Maestro sends no analytics. The build goes in a temporary folder, and the project in ios/TokTok.xcodeproj, which git ignores.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { temp } from './start.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), ios = path.join(root, 'ios'), NAME = 'toktok-check', kitOnly = process.argv.includes('--kit');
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
const started = sim.state !== 'Booted', work = temp('ios', Boolean(process.env.KEEP)), report = path.join(work, 'maestro.xml');
let flows = [], failed = [];
// Not with step() from here: its exit would leave the simulator on.
try {
  if (started) run('xcrun', ['simctl', 'boot', sim.udid]);
  run('xcrun', ['simctl', 'bootstatus', sim.udid, '-b']);
  // The project goes next to its files (git ignores it), because Xcode reads the Info.plist of each extension from there.
  run('xcodegen', ['generate', '--spec', path.join(ios, 'project.yml'), '--project', ios, '--quiet']);
  console.log('\n== the build of the app for the simulator');
  if (await low(['xcrun', 'xcodebuild', 'build', '-project', path.join(ios, 'TokTok.xcodeproj'), '-scheme', 'TokTok', '-destination', `id=${sim.udid}`,
    '-derivedDataPath', path.join(work, 'build'), '-jobs', '2', 'CODE_SIGNING_ALLOWED=NO', ...(process.env.VERBOSE ? [] : ['-quiet'])])) {
    run('xcrun', ['simctl', 'install', sim.udid, path.join(work, 'build', 'Build', 'Products', 'Debug-iphonesimulator', 'TokTok.app')]);
    console.log(`\n== the Maestro flows of ios/maestro on the simulator ${NAME}`);
    await low([maestro, '--device', sim.udid, 'test', path.join(ios, 'maestro'), '--format', 'junit', '--output', report,
      '--test-output-dir', path.join(work, 'maestro'), '--debug-output', path.join(work, 'maestro-debug'), '--flatten-debug-output']);
    // Maestro says "passed" also when it found no flow. The report says how many ran.
    const xml = existsSync(report) ? readFileSync(report, 'utf8') : '';
    flows = [...xml.matchAll(/<testcase\b[^>]*\bname="([^"]*)"[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)].map((m) => ({ name: m[1], ok: !/<(failure|error)\b/.test(m[3] ?? '') }));
    failed = flows.filter((f) => !f.ok);
  }
  try { run('xcrun', ['simctl', 'uninstall', sim.udid, 'com.volkancirik.toktok']); } catch { /* the build failed, so the app is not there */ }
} finally {
  if (started) run('xcrun', ['simctl', 'shutdown', sim.udid]);
}
for (const f of failed) console.error(`  failed: ${f.name}`);
const ok = flows.length > 0 && !failed.length;
console.log(`\nMaestro flows: ${flows.length - failed.length} of ${flows.length} passed`);
console.log(ok ? 'ok: the iPhone app' : `The iPhone app check FAILED.${process.env.KEEP ? ` Pictures and logs: ${work}` : ' KEEP=1 keeps the pictures and logs of Maestro.'}`);
process.exit(ok ? 0 : 1);
