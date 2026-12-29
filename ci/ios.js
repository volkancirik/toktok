// npm run test:ios: the iPhone app in ios/. The format of the Swift code, the tests of the shared code, then the app on an iPhone simulator.
// It needs a Mac with Xcode and xcodegen (brew install xcodegen). "npm run test:ios -- --kit" checks only the format and the shared code, without a simulator.
// It uses its own simulator, "toktok-check". Nothing is signed or sent to Apple. The build goes in a temporary folder, and the project in ios/TokTok.xcodeproj, which git ignores.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { temp } from './start.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), ios = path.join(root, 'ios'), NAME = 'toktok-check', kitOnly = process.argv.includes('--kit');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
// The builds of Xcode take all cores. Other work on this computer goes first.
const low = (args) => new Promise((ok) => spawn('nice', ['-n', '15', ...args], { stdio: 'inherit' }).on('exit', (code) => ok(code === 0)));
if (process.platform !== 'darwin') { console.log('The iPhone app needs a Mac with Xcode.'); process.exit(0); }
for (const [tool, args] of [['xcrun', ['swift-format', '--version']], ...(kitOnly ? [] : [['xcodegen', ['--version']]])]) {
  try { run(tool, args); } catch { console.error(`The iPhone app needs ${tool}.${tool === 'xcodegen' ? ' Install it with: brew install xcodegen' : ' Install Xcode.'}`); process.exit(1); }
}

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
const started = sim.state !== 'Booted';
let ok = false;
try {
  if (started) run('xcrun', ['simctl', 'boot', sim.udid]);
  run('xcrun', ['simctl', 'bootstatus', sim.udid, '-b']);
  // The project goes next to its files (git ignores it), because Xcode reads the Info.plist of each extension from there. The build goes in a temporary folder.
  const work = temp('ios', Boolean(process.env.KEEP));
  run('xcodegen', ['generate', '--spec', path.join(ios, 'project.yml'), '--project', ios, '--quiet']);
  // Not with step(): its exit would leave the simulator on.
  console.log(`\n== the app and its UI test on the simulator ${NAME}`);
  ok = await low(['xcrun', 'xcodebuild', 'test', '-project', path.join(ios, 'TokTok.xcodeproj'), '-scheme', 'TokTok', '-destination', `id=${sim.udid}`,
    '-derivedDataPath', path.join(work, 'build'), '-jobs', '2', 'CODE_SIGNING_ALLOWED=NO', '-resultBundlePath', path.join(work, 'result.xcresult'), ...(process.env.VERBOSE ? [] : ['-quiet'])]);
  // xcodebuild says only which test failed, and says nothing when no test ran. The result file says both. A failed build makes no result file.
  const result = path.join(work, 'result.xcresult'), tests = existsSync(result) ? JSON.parse(run('xcrun', ['xcresulttool', 'get', 'test-results', 'tests', '--path', result])).testNodes : [];
  const all = (n) => [n, ...(n.children ?? []).flatMap(all)], cases = tests.flatMap(all).filter((n) => n.nodeType === 'Test Case');
  for (const n of tests.flatMap(all).filter((x) => x.nodeType === 'Failure Message')) console.error(`  ${n.name}`);
  console.log(`UI tests: ${cases.filter((c) => c.result === 'Passed').length} of ${cases.length} passed`);
  ok &&= cases.length > 0 && cases.every((c) => c.result === 'Passed');
} finally {
  if (started) run('xcrun', ['simctl', 'shutdown', sim.udid]);
}
console.log(ok ? '\nok: the iPhone app' : '\nThe iPhone app check FAILED');
process.exit(ok ? 0 : 1);
