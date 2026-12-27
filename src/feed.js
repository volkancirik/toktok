// The algorithm. Pure functions: agents in, order and reasons out.
import { quickReplies } from './screen.js';

const MIN = 60000;
export const ago = (ms) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`; };

// Finds the state of one agent. a: { menu, busy, waiting, error, steps, since, seenAt }
export function classify(a, cfg, now) {
  // The window of a command, such as /usage, does not change what the agent said last.
  const last = a.steps.findLast((s) => s.kind !== 'screen'), lastSay = a.steps.findLast((s) => s.kind === 'say'), lastT = a.steps.findLast((s) => s.t)?.t ?? null;
  const since = a.since ?? a.changedAt ?? lastT ?? now;
  if (a.menu) return { group: 'waiting', state: a.menu.kind === 'question' ? 'question' : 'approval', since };
  if (a.waiting) return { group: 'waiting', state: 'question', since };
  if (a.busy) {
    const quiet = now - Math.max(lastT ?? 0, a.changedAt ?? 0);
    // A command that still runs is not stuck: it may be a long build.
    if ((lastT || a.changedAt) && quiet > cfg.stuckMinutes * MIN && !last?.open) return { group: 'trouble', state: 'stuck', since: now - quiet };
    return { group: 'working', state: 'working', since };
  }
  if (a.error) return { group: 'trouble', state: a.limit ? 'limit' : 'error', since };
  const seen = (a.seenAt ?? 0) >= since;
  const asks = cfg.questionsInText && last?.kind === 'say' && endsWithQuestion(last.text);
  if (asks) return { group: 'waiting', state: 'asks', since, replies: quickReplies(last.text) };
  // Checks that failed at GitHub bring the card of a quiet agent back. But first you see its question, or an answer that is newer than the failure.
  if (a.failed && (!lastSay || seen || a.failed > since)) return { group: 'trouble', state: 'checks', since: a.failed };
  if (!lastSay) return { group: 'idle', state: 'idle', since };
  return seen ? { group: 'idle', state: 'idle', since } : { group: 'done', state: 'done', since };
}

export function endsWithQuestion(text) {
  const parts = String(text).trim().split(/\n\s*\n/).filter((p) => !/^```/.test(p.trim()));
  // The last part may hold a question anywhere near its end. The part before it counts only if it ends with one.
  return parts.slice(-2).some((p, i, l) => /\?\s*[*_"”)]*\s*$/.test(p.trim()) || (i === l.length - 1 && /\?[*_"”)]*(\s|$)/.test(p.split('\n').at(-1).slice(-220))));
}

export function why(a, now) {
  const t = ago(now - a.since), long = t === 'now' ? '' : `, ${t}`;
  return { approval: `Waits for approval${long}`, question: `Waits for you${long}`, asks: `Asks you${long}`, error: `Hit an error${long}`, limit: `Limit reached${long}`, checks: `${a.pull?.fail === 1 ? 'A check' : `${a.pull?.fail} checks`} failed${long}`, stuck: `No progress${long}`, done: t === 'now' ? 'Finished just now' : `Finished ${t} ago`, working: 'Works now', idle: a.steps.length && now - a.since < 60 * MIN ? (t === 'now' ? 'Finished just now' : `Finished ${t} ago`) : a.steps.length ? `Idle${long}` : 'Ready' }[a.state];
}

export function isSnoozed(a, z, cfg, now) {
  if (!z || now >= z.until) return false;
  return !(cfg.snoozeWakes && ['waiting', 'trouble'].includes(a.group) && a.since > z.at);
}

export function rank(agents, cfg) {
  const place = (a) => cfg.order.indexOf(a.group);
  const lastT = (a) => a.steps.findLast((s) => s.t)?.t ?? a.since;
  return [...agents].sort((a, b) => place(a) - place(b) || ({
    waiting: cfg.waitingFirst === 'newest' ? b.since - a.since : a.since - b.since,
    trouble: a.since - b.since, done: b.since - a.since, working: lastT(b) - lastT(a), idle: b.since - a.since,
  })[a.group] || (a.key < b.key ? -1 : 1));
}

// One line of facts for the caption: what changed since your last message.
export function facts(steps) {
  const from = steps.findLastIndex((s) => s.kind === 'user') + 1, turn = steps.slice(from);
  const files = new Set(turn.filter((s) => s.kind === 'edit').map((s) => s.file)), test = turn.findLast((s) => s.tests)?.tests, runs = turn.filter((s) => s.kind === 'run').length;
  const n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`;
  const out = [];
  if (files.size) out.push(`Edited ${n(files.size, 'file')}`);
  if (test) out.push(test.fail ? `${n(test.fail, 'test')} of ${test.pass + test.fail} fail` : `${n(test.pass, 'test')} pass`);
  else if (runs) out.push(`${out.length ? 'ran' : 'Ran'} ${n(runs, 'command')}`);
  return out.join(', ');
}
