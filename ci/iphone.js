// npm run test:iphone: TokTok in Safari on an iPhone simulator, with real taps, the keyboard of the phone and turns of the phone.
// It needs a Mac with Xcode and xcodegen (brew install xcodegen). It uses its own simulator, "toktok-check", and its own demo server.
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demo, temp } from './start.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), NAME = 'toktok-check';
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
if (process.platform !== 'darwin') { console.log('The iPhone check needs a Mac with Xcode.'); process.exit(0); }
for (const [tool, args] of [['xcrun', ['simctl', 'help']], ['xcodegen', ['--version']]]) try { run(tool, args); } catch { console.error(`The iPhone check needs ${tool}.${tool === 'xcodegen' ? ' Install it with: brew install xcodegen' : ' Install Xcode.'}`); process.exit(1); }

// The simulator: made one time, started if it is off, and shut down at the end only if this check started it.
const devices = () => Object.values(JSON.parse(run('xcrun', ['simctl', 'list', 'devices', '-j'])).devices).flat();
let sim = devices().find((d) => d.name === NAME && d.isAvailable);
if (!sim) {
  const runtime = JSON.parse(run('xcrun', ['simctl', 'list', 'runtimes', '-j'])).runtimes.filter((r) => r.platform === 'iOS' && r.isAvailable).at(-1);
  const type = runtime?.supportedDeviceTypes.filter((t) => /^iPhone \d+$/.test(t.name)).at(-1);
  if (!type) { console.error('Xcode has no iPhone simulator. Add one in Xcode > Settings > Components.'); process.exit(1); }
  run('xcrun', ['simctl', 'create', NAME, type.identifier, runtime.identifier]); sim = devices().find((d) => d.name === NAME);
}
const booted = sim.state !== 'Booted';
if (booted) run('xcrun', ['simctl', 'boot', sim.udid]);
run('xcrun', ['simctl', 'bootstatus', sim.udid, '-b']);

// The demo server has a home folder of its own, so it never reads your real TokTok files. The Xcode project and its build go away at the end; KEEP=1 keeps them.
process.chdir(root);
const server = await demo(), work = temp('iphone', Boolean(process.env.KEEP)), shots = temp('iphone-pictures', true), url = `${server.base}/#k=${server.key}`;
let failed = true;
try {
  run('xcodegen', ['generate', '--spec', path.join(root, 'ci/iphone/project.yml'), '--project', work, '--quiet']);
  console.log(`The iPhone check runs on the simulator ${NAME} (${sim.udid}). Pictures: ${shots}`);
  const test = spawn('nice', ['-n', '15', 'xcrun', 'xcodebuild', 'test', '-project', path.join(work, 'TokTokCheck.xcodeproj'), '-scheme', 'Host', '-destination', `id=${sim.udid}`, '-derivedDataPath', path.join(work, 'build'), '-jobs', '2', ...(process.env.VERBOSE ? [] : ['-quiet']), ...(process.env.ONLY ? [`-only-testing:PhoneTests/PhoneTests/${process.env.ONLY}`] : [])],
    { env: { ...process.env, TEST_RUNNER_TOKTOK_URL: url, TEST_RUNNER_TOKTOK_SHOTS: shots }, stdio: 'inherit' });
  failed = (await new Promise((r) => test.on('exit', r))) !== 0;
  // xcodebuild says only which test failed. The result file says why.
  if (failed) for (const r of run('find', [path.join(work, 'build', 'Logs', 'Test'), '-name', '*.xcresult', '-maxdepth', '1']).trim().split('\n').filter(Boolean)) {
    const walk = (n) => [...(n.nodeType === 'Failure Message' ? [n.name] : []), ...(n.children ?? []).flatMap(walk)];
    for (const m of JSON.parse(run('xcrun', ['xcresulttool', 'get', 'test-results', 'tests', '--path', r])).testNodes.flatMap(walk)) console.error(`  ${m}`);
  }
} finally {
  await server.stop();
  if (booted) run('xcrun', ['simctl', 'shutdown', sim.udid]);
}
console.log(failed ? `The iPhone check FAILED. Pictures: ${shots}` : `ok: TokTok on an iPhone. Pictures: ${shots}`);
process.exit(failed ? 1 : 0);
