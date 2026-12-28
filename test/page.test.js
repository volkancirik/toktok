// The parts of the page that need no browser.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {}; const { language, pieces } = await import('../public/aloud.js');
test('the voice reads whole sentences, without signs, code and long paths', () => {
  assert.deepEqual(pieces('# Done\n\n**All** tests pass. See `src/a/b.js` now!\n\n```js\nconst x = 1;\n```\n- one\n- two\n---'), ['Done', 'All tests pass.', 'See b.js now!', '• one', '• two']); const l = pieces(`${'word '.repeat(200)}end`); assert.ok(l.length > 3 && l.every((s) => s.length <= 220)); assert.equal(l.join(' ').split(' ').length, 201); assert.equal(pieces('x'.repeat(500)).join('').length, 500); assert.deepEqual(pieces('```\ncode\n```'), []);
});
test('the language comes from the letters', () => { assert.deepEqual(['Testler geçti, değişiklik hazır.', 'Alle Tests sind grün, und es läuft.', 'All tests pass, and the page is ready.', 'Merhaba dünya', 'İstanbul is a city in the west, and it is a warm place to live. '.repeat(5), '全部测试通过'].map((t) => language(t, 'tr-TR')), ['tr', 'de', 'en', 'tr', 'en', 'zh']); assert.equal(language('OK', 'tr-TR'), 'tr'); });

const { holdWhileDown } = await import('../public/hold.js');
test('a page does not draw again while a finger is down on it, so the tap still lands on its button', async () => {
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms)), on = new EventTarget(), area = new EventTarget(), drawn = [];
  const draw = holdWhileDown(on, (t) => t === area, (...a) => drawn.push(a), 60);
  const at = (type, target) => { const e = new Event(type); Object.defineProperty(e, 'target', { value: target }); on.dispatchEvent(e); };
  draw(false); assert.deepEqual(drawn, [[false]], 'no finger: at once');
  at('pointerdown', area); draw(true); draw(false); draw(); assert.deepEqual(drawn, [[false]], 'it waits');
  at('pointerup', area); assert.equal(drawn.length, 1, 'the click comes first'); await tick();
  assert.deepEqual(drawn, [[false], [true]], 'one drawing after the lift, and the full one');
  at('pointerdown', on); draw('outside'); assert.deepEqual(drawn.at(-1), ['outside'], 'a finger outside the page does not hold it');
  at('pointerdown', area); draw('long'); await tick(90); assert.deepEqual(drawn.at(-1), ['long'], 'a long press holds it for a short time only');
  at('pointerup', area); await tick(); assert.equal(drawn.length, 4, 'nothing waits after the long press');
});
