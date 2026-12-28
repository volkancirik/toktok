// The parts of the page that need no browser.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {}; const { language, pieces } = await import('../public/aloud.js');
test('the voice reads whole sentences, without signs, code and long paths', () => {
  assert.deepEqual(pieces('# Done\n\n**All** tests pass. See `src/a/b.js` now!\n\n```js\nconst x = 1;\n```\n- one\n- two\n---'), ['Done', 'All tests pass.', 'See b.js now!', '• one', '• two']); const l = pieces(`${'word '.repeat(200)}end`); assert.ok(l.length > 3 && l.every((s) => s.length <= 220)); assert.equal(l.join(' ').split(' ').length, 201); assert.equal(pieces('x'.repeat(500)).join('').length, 500); assert.deepEqual(pieces('```\ncode\n```'), []);
});
test('the language comes from the letters', () => { assert.deepEqual(['Testler geçti, değişiklik hazır.', 'Alle Tests sind grün, und es läuft.', 'All tests pass, and the page is ready.', 'Merhaba dünya', 'İstanbul is a city in the west, and it is a warm place to live. '.repeat(5), '全部测试通过'].map((t) => language(t, 'tr-TR')), ['tr', 'de', 'en', 'tr', 'en', 'zh']); assert.equal(language('OK', 'tr-TR'), 'tr'); });
