// Reads a growing file of JSON lines. Session logs can be close to 1 GB, so it reads only the end.
import { closeSync, openSync, readSync, statSync } from 'node:fs';

export class Tail {
  constructor(file, { want = () => true, enough = 60, chunk = 2e6, max = 24e6 } = {}) { Object.assign(this, { file, want, enough, chunk, max, pos: 0, rest: Buffer.alloc(0), first: true }); }

  read() {
    const size = statSync(this.file).size;
    if (size < this.pos) { this.pos = 0; this.rest = Buffer.alloc(0); this.first = true; }
    if (this.first) { this.first = false; return this.#start(size); }
    if (size === this.pos) return [];
    const from = Math.max(this.pos, size - this.max);
    const buf = Buffer.concat([from === this.pos ? this.rest : Buffer.alloc(0), this.#bytes(from, size)]);
    this.pos = size;
    return this.#lines(buf);
  }

  #start(size) {
    let from = size, got = [];
    for (let want = this.chunk; ; want *= 2) {
      from = Math.max(0, size - Math.min(want, this.max));
      let buf = this.#bytes(from, size);
      if (from > 0) buf = buf.subarray(buf.indexOf(10) + 1);
      got = this.#lines(buf);
      if (from === 0 || got.length >= this.enough || want >= this.max) break;
    }
    this.pos = size;
    return got;
  }

  #lines(buf) {
    const end = buf.lastIndexOf(10);
    this.rest = Buffer.from(buf.subarray(end + 1));
    const out = [];
    for (const l of buf.subarray(0, end + 1).toString('utf8').split('\n')) {
      if (!l || !this.want(l)) continue;
      try { out.push(JSON.parse(l)); } catch { /* a line that is not complete */ }
    }
    return out;
  }

  #bytes(from, to) {
    const fd = openSync(this.file, 'r');
    try { const b = Buffer.alloc(to - from); let n = 0; while (n < b.length) { const r = readSync(fd, b, n, b.length - n, from + n); if (!r) break; n += r; } return b.subarray(0, n); } finally { closeSync(fd); }
  }
}
