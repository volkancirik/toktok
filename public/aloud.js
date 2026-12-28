// Reads an answer to you. Only voices that are on this device: the others would send the text to a company.
import { words } from './ui.js';

export const canSpeak = 'speechSynthesis' in window;
const SIGNS = [['tr', /[ğışİçöü]|\b(ve|bir|bu|ile|var|yok|daha)\b/gi], ['de', /[äöüß]|\b(und|der|die|das|ist|nicht)\b/g], ['en', /\b(the|and|is|to|of|it|are|with)\b/gi], ['es', /[ñ¿¡]/g], ['fr', /[àèêçœ]|\b(les|est|une|des|pour|dans|vous|avec)\b/gi], ['ru', /[а-я]/gi], ['ar', /[\u0600-\u06ff]/g], ['ja', /[\u3040-\u30ff]/g], ['ko', /[\uac00-\ud7af]/g], ['zh', /[\u4e00-\u9fff]/g]];
// The language of a text, from its letters and small words.
export function language(text, own = navigator.language) {
  const best = SIGNS.map(([l, re]) => [l, (text.match(re) ?? []).length]).sort((a, b) => b[1] - a[1] || own.startsWith(b[0]) - own.startsWith(a[0]))[0]; return best[1] ? best[0] : own.split('-')[0];
}
// Whole sentences, because a browser can stop in the middle of a long text.
export const pieces = (text) => words(text).replace(/\S*\/\S*\/\S*/g, (p) => p.split('/').filter(Boolean).pop() ?? '').replace(/([.!?:。！？])\s+/g, '$1\n').split(/\n+/).flatMap((s) => s.match(/.{1,220}(?:\s|$)|.{1,220}/gs) ?? []).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
let stopped = () => {};
export function silence() { if (canSpeak) speechSynthesis.cancel(); const s = stopped; stopped = () => {}; s(); }
const voices = async () => { for (let i = 0; i < 15 && !speechSynthesis.getVoices().length; i++) await new Promise((ok) => setTimeout(ok, 100)); return speechSynthesis.getVoices().filter((v) => v.localService); };
// end: runs when the voice stops, for each reason.
export async function speak(text, end) {
  silence(); stopped = end; const mine = end, lang = language(text), all = await voices(); if (stopped !== mine) return;
  const fit = all.filter((v) => v.lang.toLowerCase().startsWith(lang)), voice = fit.find((v) => v.lang === navigator.language) ?? fit.find((v) => v.default) ?? fit[0], list = pieces(text);
  if (!voice || !list.length) { silence(); throw new Error(list.length ? 'This device has no voice of its own for this language.' : 'This answer has no text to read.'); }
  list.forEach((s, i) => { const u = new SpeechSynthesisUtterance(s); u.voice = voice; u.lang = voice.lang; u.onend = u.onerror = (e) => { if (stopped === mine && (i === list.length - 1 || (e.type === 'error' && e.error !== 'interrupted'))) silence(); }; speechSynthesis.speak(u); });
}
