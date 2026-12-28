// Search in old chats. It reads the logs that the agents keep on this computer, the newest first, and stops after some seconds.
import { open } from 'node:fs/promises';
import { cut } from './facts.js';

const PIECE = 4e6, LONGEST = 1.6e7;
// Big and small letters are the same, and so are the four letters i of Turkish.
export const fold = (t) => t.toLowerCase().replace(/i\u0307|ı/g, 'i');
export const wordsOf = (q) => [...new Set(fold(String(q ?? '').slice(0, 200)).split(/\s+/).filter(Boolean))].slice(0, 8);

// The database of an agent knows only the small letters of English. So it gets the longest part of a word that is safe, and TokTok checks the rest.
export const rough = (w) => w.split(/[^\x21-\x7e]|[i"\\]/).sort((a, b) => b.length - a.length)[0];

// Goes through a large file of JSON lines in pieces, and gives only the lines that hold one of the words.
export async function* scan(file, words, want = () => true) {
  const signs = words.map((w) => JSON.stringify(w).slice(1, -1)), has = (t) => { const l = fold(t); return signs.some((w) => l.includes(w)); }, h = await open(file, 'r');
  try {
    let rest = Buffer.alloc(0), skip = false;
    for (let at = 0; ;) {
      const b = Buffer.allocUnsafe(PIECE), { bytesRead: n } = await h.read(b, 0, PIECE, at); if (!n) break; at += n;
      const end = b.subarray(0, n).lastIndexOf(10); if (end < 0) { if (skip || rest.length + n > LONGEST) { skip = true; rest = Buffer.alloc(0); } else rest = Buffer.concat([rest, b.subarray(0, n)]); continue; }     // a picture can fill many pieces
      const from = skip ? b.indexOf(10) + 1 : 0, text = Buffer.concat([rest, b.subarray(from, end + 1)]).toString('utf8'); rest = Buffer.from(b.subarray(end + 1, n)); skip = false;
      if (has(text)) for (const l of text.split('\n')) if (l && want(l) && has(l)) try { yield JSON.parse(l); } catch { /* not a whole line */ }
    }
  } finally { await h.close(); }
}

// The part of a message around the first word that you look for.
export function part(text, words, size = 260) {
  const t = text.replace(/\s+/g, ' ').trim(), l = fold(t), at = Math.max(0, Math.min(...words.map((w) => l.indexOf(w)).filter((i) => i >= 0), t.length) - 70);
  return (at ? '…' : '') + cut(at ? t.slice(at).replace(/^\S*\s/, '') : t, size);
}

// kinds: [[name, log reader]]. shown: says if TokTok may show a folder. stopped: true if nobody waits for the answer any more.
export async function search(q, { kinds, shown, stopped = () => false, ms = 9000, most = 30 }) {
  const words = wordsOf(q), end = Date.now() + ms, list = []; let more = false; if (!words.length || words.join('').length < 2) return { list, more };
  const all = kinds.flatMap(([kind, Log]) => { try { return Log.old().map((o) => ({ ...o, kind, Log })); } catch { return []; } }).sort((a, b) => b.t - a.t);      // an agent without old chats, or a log that TokTok cannot read
  for (const o of all) {
    if (stopped()) return { list, more: true }; if (Date.now() > end || list.length >= most) { more = true; break; }
    if (o.cwd && !shown(o.cwd)) continue;
    let said, about; try { said = (await o.Log.found(o, words)).filter((s) => s.kind === 'say' || s.kind === 'user').map((s) => ({ ...s, low: fold(s.text) })); } catch { continue; }
    if (!words.every((w) => said.some((s) => s.low.includes(w)))) continue;
    try { about = o.cwd && o.title ? null : o.Log.about?.(o); } catch { continue; } const { cwd, title } = { ...o, ...about }; if (!cwd || !shown(cwd)) continue;                                   // no folder: TokTok cannot say if you hide it
    const score = (s) => words.filter((w) => s.low.includes(w)).length, best = said.map((s, i) => [score(s), i, s]).filter(([n]) => n).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    list.push({ kind: o.kind, id: o.id, t: o.t, cwd, title: cut(title || said.find((s) => s.kind === 'user')?.text || 'No title', 120), count: best.length, hits: best.slice(0, 4).map(([, , s]) => ({ me: s.kind === 'user', text: part(s.text, words), t: s.t ?? null })) });
    await new Promise((ok) => setImmediate(ok));                                                                                                  // the feed goes on while you search
  }
  return { list, more };
}
