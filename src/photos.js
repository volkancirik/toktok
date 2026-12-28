// Pictures and other files that you send from your phone. An agent gets only the path, and attaches the picture by itself.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR } from './config.js';

const WEEK = 7 * 86400000, NAME = /^photo-(\d+)-[\da-f]{8}\.jpg$/;
export const PHOTOS = path.join(DIR, 'photos'), FILES = path.join(DIR, 'files');

// The page makes each picture smaller and turns it into a JPEG. So TokTok takes nothing else. Returns null for all else.
export function photoOf(data) {
  const b = Buffer.from(String(data), 'base64');
  return b.length > 100 && b.length < 4e6 && b.readUIntBE(0, 3) === 0xffd8ff ? b : null;
}
export function savePhoto(bytes, dir = PHOTOS, now = Date.now()) {
  mkdirSync(dir, { recursive: true, mode: 0o700 }); clearPhotos(dir, now);
  const file = path.join(dir, `photo-${now}-${randomBytes(4).toString('hex')}.jpg`); writeFileSync(file, bytes, { mode: 0o600, flag: 'wx' }); return file;
}
// Any other file keeps its name, in a folder of its own. The name can come from another person, so only safe signs stay.
export function fileOf(f) {
  if (typeof f?.data !== 'string' || typeof f.name !== 'string') return null; const bytes = Buffer.from(f.data, 'base64'), all = f.name.normalize('NFC').split(/[/\\]/).pop().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+/, ''), end = all.match(/\.[\p{L}\p{N}]{1,10}$/u)?.[0] ?? '';
  return bytes.length && bytes.length <= 1e7 ? { name: `${all.slice(0, all.length - end.length).slice(0, 60) || 'file'}${end}`, bytes } : null;
}
export function saveFile({ name, bytes }, dir = FILES, now = Date.now()) {
  clearFiles(dir, now); const own = path.join(dir, `${now}-${randomBytes(4).toString('hex')}`), file = path.join(own, name); mkdirSync(own, { recursive: true, mode: 0o700 }); writeFileSync(file, bytes, { mode: 0o600, flag: 'wx' }); return file;
}
export function clearFiles(dir = FILES, now = Date.now()) { let all = []; try { all = readdirSync(dir); } catch { /* no file yet */ } for (const f of all) if (now - Number(f.match(/^(\d+)-[\da-f]{8}$/)?.[1] ?? now) > WEEK) rmSync(path.join(dir, f), { recursive: true, force: true }); }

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
