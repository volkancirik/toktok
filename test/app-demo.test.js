// The demos of the phone apps have the agents of src/demo.js. After a change there, run "node ci/app-demo.js".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ANDROID, FILE, agents, json, swift } from '../ci/app-demo.js';
import { DEFAULTS } from '../src/config.js';

test('the demo agents of the phone apps are those of src/demo.js', () => {
  assert.equal(readFileSync(FILE, 'utf8'), swift(), 'Run "node ci/app-demo.js" to make ios/Kit/Sources/TokTokKit/DemoAgents.swift again.');
  assert.equal(readFileSync(ANDROID, 'utf8'), json(), 'Run "node ci/app-demo.js" to make android/kit/src/main/resources/toktok/demo-agents.json again.');
});

test('the demo of the app has an approval, a question, short replies and an agent at work', () => {
  const list = agents(), by = (f) => list.find(f);
  assert.ok(by((a) => a.menu?.kind === 'approval' && a.menu.command));
  assert.ok(by((a) => a.menu?.kind === 'question' && a.menu.options.some((o) => o.free)));
  assert.ok(by((a) => a.replies.length > 0));
  assert.ok(by((a) => a.group === 'working'));
  // No time goes in, so the file stays the same from one run to the next: no number as large as a time stamp, and no date.
  const times = [];
  const walk = (v, at) => {
    if (typeof v === 'number' && v > 1e11) times.push(at);
    else if (typeof v === 'string' && /\d{4}-\d\d-\d\dT\d\d:/.test(v)) times.push(at);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`);
  };
  walk(list, 'agents');
  assert.deepEqual(times, []);
});

test('the demos of the apps have the usual saved replies of TokTok', () => {
  const code = readFileSync(new URL('../ios/Kit/Sources/TokTokKit/DemoComputer.swift', import.meta.url), 'utf8');
  const list = /static let savedReplies = (\[[^\]]*\])/.exec(code)?.[1];
  assert.ok(list, 'DemoComputer.swift has no savedReplies');
  assert.deepEqual(JSON.parse(list), DEFAULTS.savedReplies);
  const kotlin = readFileSync(new URL('../android/kit/src/main/kotlin/com/volkancirik/toktok/kit/DemoComputer.kt', import.meta.url), 'utf8');
  const listed = /val SAVED_REPLIES = listOf\(([^)]*)\)/.exec(kotlin)?.[1];
  assert.ok(listed, 'DemoComputer.kt has no SAVED_REPLIES');
  assert.deepEqual(JSON.parse(`[${listed}]`), DEFAULTS.savedReplies);
});
