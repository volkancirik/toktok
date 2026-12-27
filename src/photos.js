// Pictures that you send from your phone. An agent gets only the path, and attaches the picture by itself.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR } from './config.js';

const WEEK = 7 * 86400000, NAME = /^photo-(\d+)-[\da-f]{8}\.jpg$/;
export const PHOTOS = path.join(DIR, 'photos');

// The page makes each picture smaller and turns it into a JPEG. So TokTok takes nothing else. Returns null for all else.
export function photoOf(data) {
  const b = Buffer.from(String(data), 'base64');
  return b.length > 100 && b.length < 4e6 && b.readUIntBE(0, 3) === 0xffd8ff ? b : null;
}
export function savePhoto(bytes, dir = PHOTOS, now = Date.now()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 }); clearPhotos(dir, now);
  const file = path.join(dir, `photo-${now}-${randomBytes(4).toString('hex')}.jpg`); writeFileSync(file, bytes, { mode: 0o600, flag: 'wx' }); return file;
}
// An agent reads a picture at once, so TokTok keeps it only for a week.
export function clearPhotos(dir = PHOTOS, now = Date.now()) {
  let all = []; try { all = readdirSync(dir); } catch { /* no picture yet */ }
  for (const f of all) if (now - Number(f.match(NAME)?.[1] ?? now) > WEEK) rmSync(path.join(dir, f), { force: true });
}
// The notes about pictures that are gone. Returns true if something changed.
export function clearNotes(photos = {}, now = Date.now()) {
  let changed = false;
  for (const [n, l] of Object.entries(photos)) { const young = l.filter((x) => now - x.t <= WEEK); if (young.length === l.length) continue; changed = true; if (young.length) photos[n] = young; else delete photos[n]; }
  return changed;
}
