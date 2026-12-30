import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { badWords, pageText, prose } from '../ci/style.js';
import { DEFAULTS } from '../src/config.js';
import { V1 } from '../src/server.js';

const root = fileURLToPath(new URL('..', import.meta.url)), read = (f) => readFileSync(path.join(root, f), 'utf8');

test('each link to a file in the documents leads to a file, and to a title that exists', () => {
  const slug = (t) => t.toLowerCase().replace(/[^\w\- ]/g, '').trim().replaceAll(' ', '-');
  for (const f of ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'docs/guide.md', 'docs/index.html']) {
    const links = [...read(f).matchAll(f.endsWith('.md') ? /\]\(([^)\s]+)\)/g : /(?:href|src|poster)="([^"]+)"/g)].map((m) => m[1]).filter((l) => !/^(https?:|mailto:)/.test(l));
    for (const l of links) {
      const [file, title] = l.split('#'), to = file ? path.join(path.dirname(f), file) : f; assert.ok(existsSync(path.join(root, to)), `${f}: ${l}`);
      if (title && to.endsWith('.md')) assert.ok([...read(to).matchAll(/^#+ (.+)$/gm)].some((m) => slug(m[1]) === title), `${f}: ${l}`);
    }
  }
});
test('the guide explains each setting', () => {
  const guide = read('docs/guide.md').split('## Settings')[1]; for (const k of Object.keys(DEFAULTS)) if (k !== 'phoneNet') assert.ok(guide.includes(`\`${k}\``), k);
});
test('the docs use short, plain words (ASD-STE100)', () => {
  const bad = [];
  for (const f of execFileSync('git', ['ls-files', '*.md', 'docs/*.html'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)) {
    const t = f.endsWith('.html') ? pageText(read(f)) : prose(read(f));
    for (const b of badWords(t)) bad.push(`${f}:${t.slice(0, b.index).split('\n').length} ${b.word}`);
  }
  assert.deepEqual(bad, []);
});
test('the word check reads the words of a page, but not its tags, styles, scripts or code', () => {
  const html = '<p>one <b>robust</b></p>\n<STYLE>.anchor{}</STYLE><script>navigate()</script><pre>surface</pre>\n<code>gate</code> end <a href="x">pivotal</a> last';
  const t = pageText(html);
  assert.equal(t.length, html.length); assert.equal(t.split('\n').length, 3);
  assert.deepEqual(badWords(t).map((b) => b.word), ['robust', 'pivotal']); assert.match(t, /end +pivotal +last$/);
});
test('the plan of the iPhone app lists each address of version 1, and only those', () => {
  const table = [...read('docs/ios.md').matchAll(/^\| `(GET|POST) \/api\/v1\/([a-z/]+)` \|/gm)].map((m) => `${m[1]} /api/${m[2]}`);
  assert.deepEqual(table.toSorted(), V1.toSorted());
});
