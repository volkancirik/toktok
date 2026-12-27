// The limits of your plans. Reads the usage window of an agent, and the sentence that an agent writes when a limit is reached.
const DAY = 864e5, UNIT = { d: DAY, h: 36e5, m: 6e4, s: 1000 }, DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], WEEKDAY = /\b(sun|mon|tue|wed|thu|fri|sat)(?:s|r|rs|nes|ur)?(?:day)?\b/i, MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = `(${MONTHS.join('|')})[a-z]*\\.?`, FIRST = new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, 'i'), LATER = new RegExp(`\\b(\\d{1,2})\\s+${MONTH}(?:\\s+(\\d{4})\\b)?`, 'i');

export const isLimit = (text) => /\byou(?:['’]ve| have)? (?:hit|reached|exhausted) your\b.{0,40}\b(?:limit|quota)\b|\b(?:quota|usage limit) (?:is )?(?:reached|exhausted)\b/i.test(text || '') && !/\bspend(ing)? limit\b/i.test(text);

// The clock on the wall in a time zone, as if it were UTC.
function wall(t, zone) {
  if (!zone) { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()); }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(t).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}
// A second step corrects a change to summer time between the two moments.
const real = (w, zone) => { let t = w; for (let i = 0; i < 2; i++) t = w - (wall(t, zone) - t); return t; };

// The moment in "resets 3pm (Europe/Istanbul)", "Resets Jan 2, 2027 at 2pm", "Resets: December 31, 22:26", "Refreshes in 5d 14h" or "try again at 3:05 PM". base: when the agent wrote it.
export function when(text, base = Date.now()) {
  const s = text.match(/\b(?:resets?|refreshes|(?:try|starts?) again)\b:?\s*(.{2,70})/i)?.[1]; if (!s) return null;
  const ahead = s.match(/^(?:in|after)\s+((?:\d+\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|[dhms])(?![a-z])[,\s]*(?:and\s+)?)+)/i)?.[1];
  if (ahead) return base + [...ahead.matchAll(/(\d+)\s*([dhms])/gi)].reduce((ms, [, n, u]) => ms + n * UNIT[u.toLowerCase()], 0);
  const c = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b/i) ?? s.match(/\b(\d{1,2}):(\d{2})\b/), a = s.match(FIRST), b = !a && s.match(LATER); if (!c && !a && !b) return null;
  let zone = s.match(/\(([A-Za-z]+(?:\/[\w+-]+)*)\)/)?.[1]; try { wall(base, zone); } catch { zone = undefined; }
  // A zone that TokTok does not know would give a wrong time, so then it gives none.
  const tail = c ? s.slice(c.index + c[0].length) : ''; if (/^\s*(?:UTC|GMT|Z)\b(?!\s*[+-])/.test(tail)) zone = 'UTC'; else if (/^\s*(?:UTC|GMT|[A-Z]{1,3}T)\b/.test(tail) || (!zone && /^\s*\(/.test(tail))) return null;
  const clock = c ? ((c[3] ? (+c[1] % 12) + (/p/i.test(c[3]) ? 12 : 0) : +c[1]) * 60 + +(c[2] ?? 0)) * 6e4 : 0, now = new Date(wall(base, zone));
  if (!a && !b) {
    // "Mon 12:00am" is the next Monday. With other words before the clock, TokTok does not know the day, so it says nothing.
    const words = s.slice(0, c.index), week = words.match(WEEKDAY)?.[1].toLowerCase(); if (/[a-z\d]/i.test(words.replace(WEEKDAY, '').replace(/\b(?:at|on|next|today|tonight|tomorrow)\b/gi, ''))) return null;
    const today = Math.floor(now / DAY) * DAY + clock, first = week ? (DAYS.indexOf(week) - now.getUTCDay() + 7) % 7 : /tomorrow/i.test(words) ? 1 : 0, t = real(today + first * DAY, zone); return t > base ? t : real(today + (first + (week ? 7 : 1)) * DAY, zone);
  }
  const [month, day, year] = a ? [a[1], a[2], a[3]] : [b[2], b[1], b[3]], at = (y) => real(Date.UTC(y, MONTHS.indexOf(month.toLowerCase()), +day) + clock, zone);
  if (year) return at(+year); const t = at(now.getUTCFullYear()); return t > base - DAY ? t : at(now.getUTCFullYear() + 1);
}

// The bars of a usage window: [{ name, used (percent), resets (time or null) }]. Some agents show what is left, others what is used.
const BAR = /[\u2580-\u259f]{2,}/, LINES = /[\u2500-\u259f[\]]+/g;
export function readLimits(text, now = Date.now()) {
  const out = []; let name = '', group = '', all = null;
  for (const l of text.split('\n').map((x) => x.trim())) {
    const share = l.match(/(\d{1,3}(?:\.\d+)?)\s?%/), time = when(l, now);
    if (share && (BAR.test(l) || /%\s+(used|left|remaining)\b/i.test(l))) {
      const own = l.slice(0, share.index).replace(LINES, ' ').trim(), title = /\p{L}/u.test(own) ? own : name, n = Math.min(100, +share[1]);
      const clean = title.replace(/\s*·.*$/, '').replace(/\s+remaining$/i, '').slice(0, 60);
      out.push({ name: group ? `${group}, ${clean.toLowerCase()}` : clean, used: Math.round((/\b(left|remaining)\b/i.test(`${title} ${l}`) ? 100 - n : n) * 10) / 10, resets: time });
    } else if (time) { if (!out.length) all = time; else out.at(-1).resets ??= time; }
    else if (/^[A-Z][A-Z &]{3,}$/.test(l)) { group = l[0] + l.slice(1).toLowerCase(); name = ''; } else if (/\p{L}/u.test(l)) name = l;
  }
  return out.map((x) => ({ ...x, resets: x.resets ?? all })).filter((x) => x.name && !/context/i.test(x.name) && (x.resets || /limit|quota/i.test(x.name)));
}

// Codex writes its numbers into its log after each answer.
export function codexLimits(r) {
  if (!r || (r.limit_id && r.limit_id !== 'codex')) return [];
  return [r.primary, r.secondary].filter((x) => Number.isFinite(x?.used_percent)).map((x) => { const h = (x.window_minutes || 0) / 60; return { name: h === 168 ? 'Week' : h >= 48 ? `${Math.round(h / 24)} days` : h ? `${Math.round(h)} hours` : 'Limit', used: Math.round(x.used_percent * 10) / 10, resets: x.resets_at ? x.resets_at * 1000 : null }; });
}
// Claude Code can wait for the end of the limit and continue by itself. Then it says so near its input line.
export const waitsItself = (screen) => String(screen).trimEnd().split('\n').slice(-15).join('\n').match(/\bContinuing automatically\s+((?:at|in)\s+\d[^·\n]*)/i);
// Until when an agent must wait: its own sentence says it, or else the full bars do.
export const until = (text, base, list = []) => when(text, base) ?? (Math.max(0, ...list.filter((x) => x.used >= 99.5 && x.resets > base).map((x) => x.resets)) || null);
