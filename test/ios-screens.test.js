// The iPhone app opens screens of the page by name (Pairing.Screen in ios/Kit). The page must know the same names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the app and the page know the same screens', () => {
  const page = JSON.parse(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').match(/const SCREENS = (\[[^\]]*\])/)[1].replaceAll("'", '"'));
  const swift = readFileSync(new URL('../ios/Kit/Sources/TokTokKit/Pairing.swift', import.meta.url), 'utf8').match(/enum Screen[^{]*\{\s*case ([^\n]+)/)[1].split(',').map((s) => s.trim());
  assert.deepEqual(swift, page);
});
