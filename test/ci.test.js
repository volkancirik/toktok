import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The checks on GitHub: each job is fast, uses a free runner, and the rule for main waits for it.
const wf = readFileSync(new URL('../.github/workflows/checks.yml', import.meta.url), 'utf8');
const jobs = Object.fromEntries(wf.split(/^jobs:\n/m)[1].split(/^(?= {2}[\w-]+:\n)/m).filter((b) => /^ {2}[\w-]+:/.test(b)).map((b) => [/^ {2}([\w-]+):/.exec(b)[1], b]));

test('each job has a time limit, and runs on a standard runner, which is free in a public repo', () => {
  assert.ok(Object.keys(jobs).length >= 5);
  for (const [name, b] of Object.entries(jobs)) {
    assert.match(b, /timeout-minutes: \d+/, name);
    const on = /runs-on: (.+)/.exec(b)[1].trim();
    assert.ok(['ubuntu-latest', 'macos-latest'].includes(on), `${name} runs on ${on}. Larger runners cost money, also in a public repo.`);
    // Each account gets only 5 macOS runners at a time, and other repos need them too.
    if (on === 'macos-latest') { assert.match(b, /if: github.event_name == 'pull_request'/, `${name}: macOS only for a pull request`); assert.doesNotMatch(b, /matrix:/, `${name}: one macOS job`); }
  }
});

test('the rule for main waits for each job', () => {
  const needs = /needs: \[(.+)\]/.exec(jobs['all-checks'])[1].split(/,\s*/);
  assert.deepEqual(needs.toSorted(), Object.keys(jobs).filter((j) => j !== 'all-checks').toSorted());
  assert.match(jobs['all-checks'], /if: always\(\)/);
});

test('each action has a fixed commit, and the jobs can only read the repo', () => {
  for (const m of wf.matchAll(/uses: (\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, m[1]);
  assert.match(wf, /^permissions:\n {2}contents: read$/m);
  assert.match(wf, /cancel-in-progress: true/);
  assert.doesNotMatch(wf, /pull_request_target/);
});
