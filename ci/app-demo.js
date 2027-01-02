// The made-up agents of src/demo.js for the demos of the phone apps: ios/Kit/Sources/TokTokKit/DemoAgents.swift for the iPhone, and
// android/kit/src/main/resources/toktok/demo-agents.json for Android.
// "node ci/app-demo.js" writes both files again after a change of src/demo.js. test/app-demo.test.js checks that they are up to date.
// Only the fields that the app reads go in, and no times: the demo of the app starts from the first state of src/demo.js.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS } from '../src/config.js';
import { Demo } from '../src/demo.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const FILE = path.join(root, 'ios', 'Kit', 'Sources', 'TokTokKit', 'DemoAgents.swift');
export const ANDROID = path.join(root, 'android', 'kit', 'src', 'main', 'resources', 'toktok', 'demo-agents.json');
const AGENT = ['key', 'kind', 'label', 'title', 'folder', 'group', 'state', 'why', 'facts', 'branch', 'error', 'menu', 'replies', 'pinned', 'snoozed', 'hearts', 'chats', 'steps', 'computer'];
const STEP = ['n', 'kind', 'text', 'cmd', 'out', 'ok', 'file', 'plus', 'minus', 'add', 'del'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]));

export function agents() {
  const demo = new Demo({ getConfig: () => DEFAULTS });
  clearInterval(demo.timer);
  return demo.snapshot.agents.map((a) => ({ ...pick(a, AGENT), steps: a.steps.map((s) => pick(s, STEP)) }));
}

/** The JSON file of the Android app. */
export const json = () => `${JSON.stringify(agents(), null, 1)}\n`;

export function swift() {
  const json = JSON.stringify(agents(), null, 1);
  // The output of a test run starts with #, as in "# pass 19", so the raw string of Swift has two #.
  // In a raw string of Swift with ##, the text \## starts an escape. JSON writes a quote as \", so three quotes never end the string.
  if (json.includes('\\##')) throw new Error('The demo text holds \\##, so the raw string of Swift needs more #.');
  return `// Made by ci/app-demo.js from src/demo.js. Do not change it by hand: run "node ci/app-demo.js" again.
// swift-format-ignore-file

extension DemoComputer {
  /// The agents of the demo, in the order of need, as the live events of TokTok give them.
  static let agents = ##"""
${json}
"""##
}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(FILE, swift());
  writeFileSync(ANDROID, json());
  for (const f of [FILE, ANDROID]) console.log(`wrote ${path.relative(process.cwd(), f)}`);
}
