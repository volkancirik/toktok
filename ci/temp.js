// Temp folders for the checks and the tests. A folder goes away when the program ends, unless it stays on purpose, for example the pictures of a check.
// Each test file runs as its own program, so its folders go away when its tests end.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const made = [];
process.on('exit', () => { for (const d of made) try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* a program still writes there */ } });
// under: another place than the temp folder of the system, for example /tmp when a path must be short.
export const temp = (name, stays = false, under = os.tmpdir()) => { const d = mkdtempSync(path.join(under, `toktok-${name}-`)); if (!stays) made.push(d); return d; };
// Stops a program and waits until it has ended, so that it writes no more in a temp folder.
export const end = (p) => new Promise((ok) => { if (p.exitCode !== null || p.signalCode !== null) return ok(); p.once('exit', () => ok()); p.kill(); });
