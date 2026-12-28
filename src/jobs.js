// Planned jobs: a message to an open agent, or a new agent. One starts at a time that you choose, or when another agent finishes.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DIR } from './config.js';
import { cut } from './facts.js';

const HOUR = 36e5, LATE = 12 * HOUR, MOST = 40;
const fail = (message) => Object.assign(new Error(message), { code: 'plan' });
export const REPEATS = ['day', 'workday', 'week'];
const hour = (at) => { const d = new Date(at); return [d.getHours(), d.getMinutes()]; }, weekend = (d) => [0, 6].includes(d.getDay());
// The next time of a job, in the clock of this computer. A day in March can have only 23 hours, and then 02:30 can be missing. clock: the hour and the minute that you chose, so the day after has them again.
export function next(at, repeat, now, clock = hour(at)) {
  const s = new Date(at); for (let i = 1; ; i++) { const d = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i * (repeat === 'week' ? 7 : 1), ...clock); if (d > now && !(repeat === 'workday' && weekend(d))) return d.getTime(); }
}
// The agent that you chose. Its process counts first, because it can begin a new chat. After a new start of the computer, another agent can have the same number, so the time when it began must fit too.
export const same = (agents, x) => x && (agents.find((a) => a.key === x.key && (x.began ? Math.abs((a.proc?.started ?? 0) - x.began) < 5000 : !x.id || a.id === x.id)) ?? agents.find((a) => x.id && a.id === x.id) ?? null);
// Two TokToks can run with the same settings. The first one that writes the name of a job does it. free: the job did not run, so it can try again.
export function claim(name, free = false) {
  const dir = path.join(DIR, 'claims'), file = path.join(dir, name); if (free) return rmSync(file, { force: true });
  mkdirSync(dir, { recursive: true, mode: 0o700 }); for (const f of readdirSync(dir)) try { if (Date.now() - statSync(path.join(dir, f)).mtimeMs > 14 * 24 * HOUR) rmSync(path.join(dir, f), { force: true }); } catch { /* the other one was faster */ }
  try { writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 }); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}
// These agents can take a message now. One that asks you something could take it as an answer, and one at a limit cannot work.
const free = (a) => ['done', 'idle'].includes(a.group) || ['error', 'checks'].includes(a.state);
const last = (a) => a.steps.findLast((s) => s.kind === 'say');
// These reasons go away by themselves, so TokTok tries again.
const SOON = ['late', 'menu', 'window', 'front', 'mute', 'closed'];

// state.jobs: [{ id, text, at, clock, repeat, after: { id, key, began, label }, answer, to: { id, key, began, label }, start: { kinds, copy }, cwd, made, note, over }]
export class Jobs {
  // run(job, text, ready): sends the message or starts the agents. ready() says if the agent is still free.
  constructor({ state, save, run, changed = () => {}, claim: take = () => true }) { Object.assign(this, { state, save, run, changed, take, busy: new Set(), gone: new Map() }); }
  get all() { return (this.state.jobs ??= []); }
  // true: a job starts soon, so this computer should not sleep.
  soon(now = Date.now()) { return this.all.some((j) => !j.over && j.at && j.at - now < LATE); }

  add({ text, at, repeat, after, answer, to, start, cwd }, now = Date.now()) {
    const t = String(text ?? '').trim(); if (!t) throw fail('Write what the agent should do.'); if (t.length > 20000) throw fail('A planned message can have up to 20,000 characters.'); if (this.all.length >= MOST) throw fail(`There are ${MOST} planned jobs already. Remove one first.`);
    if (!after && !(Number.isFinite(at) && at > now - 60000 && at < now + 366 * 24 * HOUR)) throw fail('Choose a time in the next 12 months.');
    if (repeat && (after || !REPEATS.includes(repeat))) throw fail('TokTok cannot repeat this job.');
    if (after && after.key === to?.key && !start) answer = false;                         // an agent knows its own answer
    const clock = repeat ? hour(at) : null; if (repeat === 'workday' && weekend(new Date(at))) at = next(at, repeat, now, clock);
    const job = { id: randomBytes(6).toString('hex'), text: t, at: after ? null : at, clock, repeat: repeat || null, after: after ?? null, answer: Boolean(after && answer), to: to ?? null, start: start ?? null, cwd, made: now }; this.all.push(job); this.save(); this.changed(); return job;
  }
  remove(id) { const i = this.all.findIndex((j) => j.id === id); if (i < 0) throw fail('This job is not in the list any more.'); this.all.splice(i, 1); this.save(); this.changed(); }
  // "Try now" for a job that did not work.
  // A job that repeats runs now one time, and keeps its day and its hour.
  again(id, now = Date.now()) { const j = this.all.find((x) => x.id === id); if (!j) throw fail('This job is not in the list any more.'); if (this.busy.has(id) || (j.repeat && j.due)) throw fail('TokTok starts this job now already.'); Object.assign(j, j.repeat ? { due: now } : { at: now, due: null }, { went: false, after: null, over: false, note: null }); this.save(); this.changed(); }

  // agents: all open agents that TokTok shows now.
  look(agents, now = Date.now()) {
    for (const j of this.all.slice()) {
      if (j.over || this.busy.has(j.id)) continue;
      const find = (x) => { const a = same(agents, x); if (a?.id && a.id !== x.id) { x.id = a.id; this.save(); } return a; }, to = find(j.to), from = find(j.after);
      if (j.after && !j.due) {
        if (!from) { if (this.#lost(j, now)) this.#over(j, now, `${j.after.label} closed before it finished.`); continue; } this.gone.delete(j.id);
        if (from.group === 'working' && !j.went) { j.went = true; this.save(); }
        // A short answer can start and end between two looks. Then its time says that it is new.
        if (!['done', 'idle'].includes(from.group) || !(j.went || last(from)?.t > j.made)) continue;
        j.due = now; if (j.answer) j.text = cut(`${j.text}\n\nThe answer of ${j.after.label} in ${from.proc?.cwd ?? j.cwd}:\n\n${last(from)?.text ?? ''}`, 20000); this.save();
      }
      const at = j.due ?? j.at; if (now < at) continue;
      if (now - at > LATE) { this.#over(j, now, j.note ?? 'It could not start for 12 hours, so TokTok left it out.'); continue; }
      if (j.to && !to) { if (this.#lost(j, now)) this.#over(j, now, `${j.to.label} is closed.`); continue; } this.gone.delete(j.id);
      if (to && !free(to)) continue;
      this.#start(j, now, () => this.all.includes(j) && (!to || free(to)));
    }
  }
  // After a start of TokTok, the agents come one after the other. So an agent is lost only after a minute.
  #lost(j, now) { if (!this.gone.has(j.id)) this.gone.set(j.id, now); return now - this.gone.get(j.id) > 60000; }
  // A job that repeats goes on with its next time, and its card keeps the reason.
  #over(j, now, note) { this.gone.delete(j.id); Object.assign(j, { note }, j.repeat ? { at: this.#next(j, now), due: null } : { over: true }); this.save(); this.changed(); }
  // After "Try now", a job that repeats keeps its next time, if it is still to come.
  #next(j, now) { return j.due && j.at > now ? j.at : next(j.at, j.repeat, now, j.clock ?? undefined); }
  // First the note, then the message. So a new start of TokTok at this moment cannot send it two times.
  #start(j, now, ready) {
    // "Try now" on a job that repeats: its next time stays, if it is still to come.
    const { at, due, note } = j, name = `${j.id}-${due ?? at}`, then = () => this.#next(j, now);
    if (!this.take(name)) { if (j.repeat) Object.assign(j, { at: then(), due: null }); else this.all.splice(this.all.indexOf(j), 1); this.save(); return this.changed(); }
    this.busy.add(j.id); Object.assign(j, j.repeat ? { at: then(), due: null } : { over: true, note: 'TokTok stopped while it started this job. Look at the agent, please.' }); this.save();
    Promise.resolve().then(() => this.run(j, j.text, ready)).then(() => { if (j.repeat) j.note = null; else { const i = this.all.indexOf(j); if (i >= 0) this.all.splice(i, 1); } }, (e) => { if (SOON.includes(e.code)) { this.take(name, true); Object.assign(j, { at, due, note, over: false }); } else Object.assign(j, { note: e.message }); }).finally(() => { this.busy.delete(j.id); this.save(); this.changed(); });
  }
  view(shown = () => true) { return this.all.filter((j) => shown(j.cwd)).map((j) => ({ id: j.id, text: cut(j.text, 400), at: j.at, repeat: j.repeat, after: j.after?.label ?? null, answer: j.answer, to: j.to && { key: j.to.key, label: j.to.label }, start: j.start && { labels: j.start.labels, copy: Boolean(j.start.copy) }, cwd: j.cwd, note: j.note ?? null, over: Boolean(j.over) && !this.busy.has(j.id), running: this.busy.has(j.id) || Boolean(j.repeat && j.due) })); }
}
