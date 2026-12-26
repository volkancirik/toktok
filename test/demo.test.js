import test from 'node:test';
import assert from 'node:assert/strict';
import { Demo } from '../src/demo.js';
import { clean } from '../src/config.js';

test('the demo has a card of each group, and reacts like a real agent', () => {
  const d = new Demo({ getConfig: () => clean() }); clearInterval(d.timer); const at = (k) => d.snapshot.agents.find((a) => a.key === k);
  assert.deepEqual([...new Set(d.snapshot.agents.map((a) => a.group))].sort(), ['done', 'trouble', 'waiting', 'working']);
  assert.throws(() => d.answer('demo-1', 'old', 0), { code: 'changed' }); assert.throws(() => d.say('demo-1', 'hi'), { code: 'menu' });
  d.answer('demo-1', 'd1', 0); assert.equal(at('demo-1').group, 'working'); d.stop('demo-1'); assert.equal(at('demo-1').group, 'done'); assert.throws(() => d.stop('demo-1'), { code: 'idle' });
  assert.equal(at('demo-6').replies.length, 2); assert.throws(() => d.start(), { code: 'demo' });
});
