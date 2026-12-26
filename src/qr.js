// A small QR code maker: byte mode, error level L, versions 1 to 9 (up to 230 bytes). Returns rows of 0 and 1.
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
//          [check bytes per block, blocks of size A, size A, blocks of size A+1]
const SPEC = [null, [7, 1, 19, 0], [10, 1, 34, 0], [15, 1, 55, 0], [20, 1, 80, 0], [26, 1, 108, 0], [18, 2, 68, 0], [20, 2, 78, 0], [24, 2, 97, 0], [30, 2, 116, 0]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

function check(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const h = Array(g.length + 1).fill(0); g.forEach((c, j) => { h[j] ^= c; h[j + 1] ^= mul(c, EXP[i]); }); g = h; }
  const r = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = r[i]; if (f) g.forEach((c, j) => { r[i + j] ^= mul(c, f); }); }
  return r.slice(data.length);
}
const bch = (v, poly, len) => { let r = v << len; const top = 31 - Math.clz32(poly); for (let i = 31 - Math.clz32(r || 1); r && i >= top; i = 31 - Math.clz32(r || 1)) r ^= poly << (i - top); return (v << len) | r; };

export function qr(text) {
  const bytes = [...Buffer.from(text, 'utf8')];
  const v = SPEC.findIndex((s, i) => i && s[1] * s[2] >= bytes.length + 2);
  if (v < 0) throw new Error('The text is too long for a QR code.');
  const [n, blocks, size] = SPEC[v], cap = blocks * size;
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.slice(0, cap * 8); bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < cap; i++) data.push(i % 2 ? 0x11 : 0xec);
  const D = Array.from({ length: blocks }, (_, i) => data.slice(i * size, (i + 1) * size)), C = D.map((d) => check(d, n));
  const all = []; for (let i = 0; i < size; i++) for (const d of D) all.push(d[i]); for (let i = 0; i < n; i++) for (const c of C) all.push(c[i]);

  const N = 17 + 4 * v, M = Array.from({ length: N }, () => Array(N).fill(null)), set = (r, c, x) => { if (r >= 0 && c >= 0 && r < N && c < N) M[r][c] = x; };
  for (const [r, c] of [[0, 0], [0, N - 7], [N - 7, 0]]) for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) { const d = Math.max(Math.abs(i - 3), Math.abs(j - 3)); set(r + i, c + j, d === 4 || d === 2 ? 0 : 1); }
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (M[r][c] === null) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) set(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) === 1 ? 0 : 1);
  for (let i = 8; i < N - 8; i++) { M[6][i] ??= 1 - (i % 2); M[i][6] ??= 1 - (i % 2); }
  M[N - 8][8] = 1;
  const fmt = [], ver = [];
  for (let i = 0; i < 15; i++) { fmt.push([i < 6 ? i : i < 8 ? i + 1 : N - 15 + i, 8], [8, i < 8 ? N - 1 - i : i < 9 ? 7 : 14 - i]); }
  if (v > 6) { const b = bch(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { ver.push([Math.floor(i / 3), N - 11 + (i % 3), (b >> i) & 1], [N - 11 + (i % 3), Math.floor(i / 3), (b >> i) & 1]); } }
  for (const [r, c] of fmt) M[r][c] ??= 0;
  for (const [r, c, x] of ver) M[r][c] = x;
  const free = []; let up = true;
  for (let c = N - 1; c > 0; c -= 2) { if (c === 6) c--; for (let k = 0; k < N; k++) { const r = up ? N - 1 - k : k; for (const x of [c, c - 1]) if (M[r][x] === null) free.push([r, x]); } up = !up; }
  const stream = all.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >> i) & 1));
  const MASK = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2, (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];
  let best = null;
  MASK.forEach((f, k) => {
    const G = M.map((r) => [...r]);
    free.forEach(([r, c], i) => { G[r][c] = (stream[i] ?? 0) ^ (f(r, c) === 0 ? 1 : 0); });
    const b = bch((1 << 3) | k, 0x537, 10) ^ 0x5412;
    fmt.forEach(([r, c], i) => { G[r][c] = (b >> Math.floor(i / 2)) & 1; });
    G[N - 8][8] = 1;
    const p = penalty(G, N);
    if (!best || p < best.p) best = { p, G };
  });
  return best.G.map((r) => r.join(''));
}

function penalty(G, N) {
  let p = 0, dark = 0;
  const T = G[0].map((_, c) => G.map((r) => r[c]));
  for (const A of [G, T]) for (const row of A) {
    const s = row.join('');
    for (const m of s.matchAll(/0{5,}|1{5,}/g)) p += m[0].length - 2;
    for (let i = 0; i <= N - 11; i++) { const w = s.slice(i, i + 11); if (w === '10111010000' || w === '00001011101') p += 40; }
  }
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { dark += G[r][c]; if (r && c && G[r][c] === G[r - 1][c] && G[r][c] === G[r][c - 1] && G[r][c] === G[r - 1][c - 1]) p += 3; }
  return p + 10 * Math.floor(Math.abs((dark * 20) / (N * N) - 10));
}
