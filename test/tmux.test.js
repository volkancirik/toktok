import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { temp } from '../ci/temp.js';

const has = () => { try { execFileSync('tmux', ['-V']); return true; } catch { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('tmux gets keys and text exactly, also while you scroll back', { skip: !has() }, async () => {
  // A private tmux server, so that the test never meets your own sessions. The path must be short.
  const dir = temp('test', false, '/tmp'), log = path.join(dir, 'got'), sh = (...a) => execFileSync('tmux', a).toString().trim();
  Object.assign(process.env, { TMUX_TMPDIR: dir }); delete process.env.TMUX;
  writeFileSync(path.join(dir, 'r.mjs'), `import fs from 'node:fs'; process.stdin.setRawMode(true); process.stdout.write('\\x1b[?2004hready'); process.stdin.on('data', (d) => fs.appendFileSync(process.argv[2], JSON.stringify(d.toString()) + '\\n'));`);
  const { default: tmux } = await import('../src/terminals/tmux.js');
  const got = async (job) => { writeFileSync(log, ''); await job(); let t = ''; for (let i = 0; i < 40; i++) { await wait(50); const n = readFileSync(log, 'utf8'); if (n && n === t) break; t = n; } return t.trim().split('\n').map((l) => JSON.parse(l || '""')); };
  try {
    sh('new-session', '-d', '-x', '90', '-y', '20', `${process.execPath} ${path.join(dir, 'r.mjs')} ${log}`);
    for (let i = 0; i < 60 && !/ready/.test(sh('capture-pane', '-p')); i++) await wait(50);
    process.env.LC_ALL = 'C'; const [pane] = await tmux.list(); delete process.env.LC_ALL;
    assert.match(pane.tty, /^\/dev\//, 'the list must also work without a UTF-8 locale');
    assert.deepEqual(await got(() => tmux.write(pane.id, '\x1b[B')), ['\x1b[B'], 'an arrow key is one piece');
    assert.equal((await got(() => tmux.write(pane.id, 'x = 1;'))).join(''), 'x = 1;');
    assert.equal((await got(() => tmux.write(pane.id, '-- şu 👍'))).join(''), '-- şu 👍');
    const text = 'line one;\n  "şu" 👍 $HOME `x`;\n-- end;';
    assert.equal((await got(() => tmux.paste(pane.id, text))).join(''), `\x1b[200~${text}\x1b[201~`);
    sh('copy-mode', '-t', pane.id); assert.equal((await got(() => tmux.paste(pane.id, 'hello'))).join(''), '\x1b[200~hello\x1b[201~');
    sh('copy-mode', '-t', pane.id); assert.deepEqual(await got(() => tmux.write(pane.id, '\r')), ['\r']);
    assert.equal(sh('list-buffers'), '', 'no text of yours stays in tmux');
  } finally { try { sh('kill-server'); } catch { /* already gone */ } }
});
