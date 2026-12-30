// toktok --demo: made-up agents that react to your taps. It reads and types nothing on this machine.
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { Refused } from './collector.js';
import { ownCommands } from './commands.js';
import { fold, part, wordsOf } from './history.js';
import { edit, finishRun, run, say, screen, user } from './facts.js';
import { classify, facts, rank, why } from './feed.js';
import { KINDS, makerOf } from './kinds.js';
import { fileOf, photoOf } from './photos.js';
import { quickReplies } from './screen.js';
import { Jobs, next } from './jobs.js';
import { Sum, priceDate } from './cost.js';

const MIN = 60000, tests = (pass, fail) => (s) => finishRun(s, `# pass ${pass}\n# fail ${fail}`, fail ? 1 : 0);
const options = (...l) => l.map((x) => (Array.isArray(x) ? { label: x[0], note: x[1] } : { label: x }));

const USAGE = ['Usage   Limits   Activity\n\nThis week\n██████░░░░░░░░░░  38% used\nStarts again on Friday at 14:00\n\nThese 5 hours\n███░░░░░░░░░░░░░  17% used\nStarts again at 18:30', 'Usage   Limits   Activity\n\nToday\n4 sessions, 61 messages, 12 files'];

export class Demo extends EventEmitter {
  constructor({ getConfig }) {
    super(); this.getConfig = getConfig; this.agents = new Map(); this.pins = new Set(); this.sleep = new Set(); this.hearts = {}; this.seenAt = {};
    const now = Date.now(), add = (key, kind, folder, title, model, tokens, ago, steps, more = {}) => this.agents.set(key, { key, kind, folder, title, model, tokens, since: now - ago, steps: steps.map((s, i) => ({ t: now - ago - (steps.length - i) * 20000, ...s })), busy: false, ...more });
    add('demo-1', 'claude', 'bakery-shop', 'Remove the old price tables', 'claude-opus-5-6', 84000, 6 * MIN, [user('Clean up the price code. Delete what we do not use any more.'), run('grep -rl oldPrice src', { ok: true }), edit('src/price.js', 'import { old } from "./old-prices.js";', ''), tests(41, 0)(run('npm test')), say('Nothing uses the old tables now. I can delete them.')],
      { menu: { kind: 'approval', title: 'Do you want to proceed?', command: 'rm -r src/old-prices', sig: 'd1', options: options('Yes', "Yes, and don't ask again for rm commands in bakery-shop", 'No, and tell Claude what to do differently'), loss: { count: 3, lines: 1284, files: [{ file: 'src/old-prices/2023.json', lines: 902, bytes: 40000 }, { file: 'src/old-prices/2022.json', lines: 361, bytes: 16000 }, { file: 'src/old-prices/index.js', lines: 21, bytes: 600 }] } } });
    add('demo-2', 'grok', 'weather-app', 'Pick a chart for the rain forecast', 'grok-4.7', 31000, 2 * MIN, [user('Add a rain forecast to the home page.'), say('I have the data. One question before I draw it.')],
      { menu: { kind: 'question', title: 'How do you want to see the rain?', sig: 'd2', options: [...options(['Bars for each hour', 'Easy to read on a phone'], ['One line for the day', 'Shows the trend'], ['Only a sentence', '"Rain from 3 to 5"']), { label: 'Type something else', free: true }] } });
    add('demo-3', 'codex', 'game-of-snakes', 'Make the snake faster at each level', 'gpt-6.2-sol', 52000, 4 * MIN, [user('The snake must get faster at each level.'), edit('src/snake.js', 'const speed = 5;', 'const speed = 5 + level * 1.5;\nconst turn = Math.max(60, 200 - level * 12);'), tests(17, 2)(run('npm test')), edit('src/snake.js', 'level * 1.5', 'Math.min(level, 9) * 1.5'), tests(19, 0)(run('npm test')), say('Done. The snake gets faster up to level 9, then the speed stays. All 19 tests pass.')]);
    add('demo-4', 'antigravity', 'recipe-book', 'Import 200 recipes', 'gemini-4-neon', 23000, 40000, [user('Import the recipes from the CSV file.'), run('head -3 recipes.csv', { ok: true, out: ['name,time,serves', 'Lentil soup,40,4', 'Potato pie,75,6'] }), edit('import.js', '', 'const rows = parse(readFileSync("recipes.csv"));\nfor (const r of rows) await save(r);')], { busy: true, script: ['node import.js', 'node check.js --all', 'npm test'] });
    add('demo-5', 'cursor', 'photo-frame', 'Show pictures from the camera', 'auto', null, 11 * MIN, [user('Show the newest pictures from the camera.'), run('npm install camera-link', { ok: false, out: ['npm error 404 Not Found: camera-link'] })], { error: 'The model does not answer (error 529). Try again.' });
    add('demo-6', 'opencode', 'team-notes', 'Search in all notes', 'glm-5.3', 18000, 1 * MIN, [user('I want to search in all notes.'), say('I see two ways:\n\n1. Search while you type\n2. Search after you press Enter\n\nWhich one do you want?')]);
    add('demo-7', 'claude', 'travel-plan', 'Plan three days in Izmir', 'claude-opus-5-6', 97000, 3 * MIN, [user('Plan three days in Izmir. Use the bus and the ferry.'), edit('plan.md', '', '# Day 1\n\nThe ferry to Karşıyaka\nLunch at the market'), say('Day 1 is ready. I go on with day 2.')], { error: "You've hit your session limit", limit: { until: now + 134 * MIN, planned: false } });
    add('demo-9', 'claude', 'game-of-snakes', 'Make the snake faster at each level', 'claude-opus-5-6', 61000, 7 * MIN, [user('The snake must get faster at each level.'), edit('src/snake.js', 'const speed = 5;', 'const speed = [5, 6, 8, 11, 15][level];'), tests(19, 0)(run('npm test')), say('The snake has five speeds now, and all tests pass.')]);
    for (const k of ['demo-3', 'demo-9']) this.agents.get(k).copy = { path: `/demo/copies/${k}`, task: 't1' };
    const check = (is, name) => ({ is, name, url: null }), all = ['lint', 'types', 'build', 'phone', 'unit tests', 'safety scan'];
    add('demo-8', 'grok', 'music-player', 'Add a sleep timer', 'grok-4.7', 44000, 8 * MIN, [user('Add a sleep timer to the player.'), edit('src/timer.js', '', 'export const stopAfter = (minutes) => setTimeout(pause, minutes * 60000);'), tests(30, 0)(run('npm test')), say('The sleep timer is ready, and pull request 12 is open.')],
      { failed: now - 2 * MIN, pull: { number: 12, title: 'Add a sleep timer', url: null, state: 'open', review: null, conflict: false, head: 'a1', fail: 1, run: 0, pass: 6, checks: [check('fail', 'play a full song'), ...all.map((x) => check('pass', x))] } });
    Object.assign(this.agents.get('demo-4'), { pull: { number: 8, title: 'Import 200 recipes', url: null, state: 'draft', review: null, conflict: false, head: 'b2', fail: 0, run: 2, pass: 4, checks: all.map((x, i) => check(i < 2 ? 'run' : 'pass', x)) } });
    const nine = new Date(); nine.setHours(9, 0, 0, 0); this.jobs = new Jobs({ state: { jobs: [{ id: 'demo-job', text: 'Look for new versions of our packages, and tell me which ones are safe to take.', at: next(nine, 'workday', now), repeat: 'workday', after: null, to: null, start: { kinds: ['codex'], labels: ['codex'], copy: true }, cwd: '/demo/team-notes', made: now }] }, save() {}, changed: () => this.publish(), run: async (j, text, ready) => { if (j.start) throw new Refused('This is a demo. It cannot start a real agent.', 'demo'); if (!ready()) throw new Refused('Later.', 'late'); return this.say(j.to.key, text); } });
    // One agent runs on a second computer.
    this.computers = [{ id: 'demo', name: 'Mac mini', address: 'demo', state: 'on', kinds: ['opencode', 'claude'].map((kind) => ({ kind, label: KINDS[kind].label, logo: KINDS[kind].logo })), agents: 1 }]; this.agents.get('demo-6').computer = { id: 'demo', name: 'Mac mini' };
    this.timer = setInterval(() => { this.#work(); this.jobs.look([...this.agents.values()].map((a) => ({ ...a, id: a.key }))); }, 2500); this.publish();
  }

  #work() {
    for (const a of this.agents.values()) {
      if (!a.busy) continue;
      const open = a.steps.findLast((s) => s.open);
      if (open) { finishRun(open, open.cmd === 'npm test' ? '# pass 24\n# fail 0' : '200 recipes saved', 0); open.open = false; }
      else if (a.script?.length) a.steps.push(run(a.script.shift(), { t: Date.now(), open: true }));
      else { a.busy = false; a.since = Date.now(); a.steps.push(say(a.end || 'All 200 recipes are in the book, and all 24 tests pass.', { t: Date.now() })); }
      a.tokens = (a.tokens || 4000) + 900;
    }
    this.publish();
  }

  #go(a, end, script = ['git status', 'npm test']) { Object.assign(a, { busy: true, menu: null, error: null, since: Date.now(), script, end }); this.publish(); return { ok: true }; }
  get(key) { const a = this.agents.get(key); if (!a) throw new Refused('This agent is closed.', 'closed'); return a; }

  publish() {
    const now = Date.now(), cfg = this.getConfig();
    for (const a of this.agents.values()) Object.assign(a, { replies: [] }, classify({ ...a, menu: a.menu, seenAt: this.seenAt[a.key], changedAt: a.since }, cfg, now));
    const agents = rank([...this.agents.values()], cfg).map((a) => ({
      key: a.key, id: a.key, kind: a.kind, label: KINDS[a.kind].label, logo: KINDS[a.kind].logo, maker: makerOf(a.model, a.kind), model: a.model, tokens: a.tokens, title: a.title, cwd: a.copy?.path ?? `/demo/${a.folder}`, home: `/demo/${a.folder}`, copy: a.copy ?? null, folder: a.folder,
      group: a.group, state: a.state, since: a.since, why: why(a, now), facts: facts(a.steps), branch: a.copy ? `toktok/make-the-snake-faster-${a.kind}` : a.pull ? 'next' : 'main', pull: a.pull || null, error: a.error || null, limit: a.error && a.limit ? a.limit : null, menu: a.menu || null, panel: a.panel || null, needsTerminal: false, replies: a.state === 'asks' ? quickReplies(a.steps.at(-1).text) : [], pinned: this.pins.has(a.key), snoozed: this.sleep.has(a.key),
      hearts: this.hearts[a.key] || 0, ...(a.computer && { computer: a.computer }), chats: a.steps.filter((s) => ['say', 'user', 'screen'].includes(s.kind)).length, turn: a.steps.findLastIndex((s) => s.kind === 'user') + 1, steps: a.steps.map((s, n) => ({ ...s, n, ...(s.image && { image: true, photo: s.kind === 'user' }) })), cols: 80, rows: 24, terminal: 'the demo', logError: null,
    }));
    this.snapshot = { agents, copies: this.copies, jobs: this.jobs?.view() ?? [], limits: this.limits, computers: this.computers, errors: [] }; this.emit('change', this.snapshot); return this.snapshot;
  }

  poll = async () => this.snapshot;
  answer(key, sig, i, words) {
    const a = this.get(key); if (a.menu?.sig !== sig || !a.menu.options[i]) throw new Refused('The menu changed. Read it again before you answer.', 'changed');
    if (a.menu.options[i].free) { const text = String(words ?? '').trim(); if (!text) throw new Refused('Write your answer first.', 'empty'); a.steps.push(user(text, { t: Date.now() })); return this.#go(a, `The home page now shows the rain your way: ${text}. All 24 tests pass.`); }
    const pick = a.menu.options[i].label;
    return /^no\b/i.test(pick) ? this.#go(a, 'I did not delete anything. What should I do with the files?', []) : this.#go(a, a.key === 'demo-1' ? 'The old price tables are gone. All 24 tests pass.' : `The home page now shows the rain: ${pick.toLowerCase()}. All 24 tests pass.`, a.key === 'demo-1' ? ['rm -r src/old-prices', 'npm test'] : undefined);
  }
  say(key, words, photo, only, extra) { const a = this.get(key), text = `${words || (photo ? 'Look at this picture.' : 'Look at this file.')}${extra ? `\n\nFile: /demo/files/1-00000000/${fileOf(extra)?.name}` : ''}`; if (photo && !photoOf(photo)) throw new Refused('This is not a picture that TokTok can send.', 'photo'); if (a.menu) throw new Refused('A menu is open. Answer it first, because typed text could pick a choice.', 'menu'); a.panel = null; if (/^\/[\w:-]+$/.test(text)) return this.#command(a, text); a.steps.push(user(text, { t: Date.now(), ...(photo && { image: { mime: 'image/jpeg', data: photo } }) })); return this.#go(a, 'This is a demo, so I only play a part. In real use, your message goes into the terminal of the agent.', ['npm test']); }
  changes(key, file) {
    const a = this.get(key), files = new Map(); for (const s of a.steps) if (s.kind === 'edit') files.set(s.file, s);
    if (!files.size) files.set('src/app.js', edit('src/app.js', 'const title = "Home";', 'const title = "Welcome";\nconst theme = "dark";'));
    if (!file) return { git: true, top: `/demo/${a.folder}`, branch: 'next', main: 'main', commits: 2, from: '1a2b3c4d5e6f', more: 0, files: [...files.values()].map((s) => ({ file: s.file, how: s.gone ? 'gone' : s.minus ? 'changed' : 'new', plus: s.plus, minus: s.minus })) };
    const s = files.get(file); if (!s) throw new Refused('This file has no changes now.', 'file');
    return { file, more: 0, parts: [{ old: 12, now: 12, about: '', lines: [...s.del.map((l) => `-${l}`), ...s.add.map((l) => `+${l}`)] }] };
  }
  limits = (() => { const at = Date.now(), H = 36e5, K = (kind, ask, list, ago = 4 * MIN) => ({ kind, label: KINDS[kind].label, logo: KINDS[kind].logo, ask, at: list.length ? at - ago : null, list }); return [
    K('claude', true, [{ name: 'Current session', used: 100, resets: at + 134 * MIN }, { name: 'Current week (all models)', used: 38, resets: at + 92 * H }]), K('codex', false, [{ name: '5 hours', used: 17, resets: at + 3 * H }, { name: 'Week', used: 55, resets: at + 50 * H }], MIN),
    K('cursor', true, [{ name: 'Included', used: 3, resets: at + 700 * H }], 300 * MIN), K('grok', true, []), K('opencode', false, [])]; })();
  copies = [{ path: '/demo/copies/old', from: '/demo/game-of-snakes', branch: 'toktok/make-the-snake-faster-grok', kind: 'grok', label: 'grok', logo: 'grok', task: 't1', title: 'Make the snake faster at each level', at: Date.now() - 40 * MIN }];
  compare(task) {
    const all = [...this.agents.values()].filter((a) => a.copy?.task === task), sum = (l, k) => l.reduce((n, s) => n + s[k], 0);
    return { title: 'Make the snake faster at each level', from: '/demo/game-of-snakes', copies: [...all.map((a) => { const e = a.steps.filter((s) => s.kind === 'edit'); return { path: a.copy.path, branch: `toktok/make-the-snake-faster-${a.kind}`, key: a.key, label: KINDS[a.kind].label, logo: KINDS[a.kind].logo, there: true, files: new Set(e.map((s) => s.file)).size, plus: sum(e, 'plus'), minus: sum(e, 'minus'), commits: 0, open: 1, facts: facts(a.steps), said: a.steps.findLast((s) => s.kind === 'say')?.text ?? '' }; }), ...this.copies.map((c) => ({ ...c, key: null, there: true, files: 2, plus: 9, minus: 1, commits: 0, open: 2, facts: '', said: '' }))] };
  }
  removeCopy(dir, yes) { if (yes !== 'demo') return { ok: false, open: 2, extra: 1, names: ['snake.js', 'speed.js', '.env'], mark: 'demo' }; this.copies = this.copies.filter((c) => c.path !== dir); this.publish(); return { ok: true, branch: null }; }
  issues(cwd, n) {
    const all = [[31, 'The timer does not stop when the phone rings', 'mira-demo', ['bug'], 'I set the sleep timer to 20 minutes. Then somebody called me.\n\nAfter the call, the music played all night.\n\nPhone: an old one with Android 15'], [28, 'Play the next song without a pause', 'ozan-demo', ['idea'], 'There is a pause of one second between two songs. Can it go away?'], [24, 'A larger play button', 'lin-demo', [], 'The button is too small when I run.']];
    if (!n) return { issues: all.map(([number, title, who, labels], i) => ({ number, title, who, labels, at: Date.now() - (i * 26 + 3) * 36e5 })) }; const [number, title, who, , text] = all.find(([x]) => x === n); return { number, title, who, url: null, text, more: false };
  }
  cost() {
    return { date: priceDate, agents: [...this.agents.values()].map((a, i) => { const n = a.tokens ?? 20000, s = new Sum().add(a.model, { in: n / 2, read: n * (12 + i), write: n / 4, out: n / 9 }); return { key: a.key, ...(a.kind === 'cursor' ? { tokens: 0, silent: true } : s.view) }; }) };
  }
  apps(key) { return this.get(key).folder === 'music-player' ? [{ port: 5173, title: 'Music player', program: 'node', url: null }] : []; }
  points = { states: [{ id: '2', why: 'after', files: 0, ago: 1 }, { id: '1', why: 'before', files: 2, ago: 9 }] };
  earlier(key, id) { const a = this.get(key), text = a.steps.find((s) => s.kind === 'user')?.text ?? ''; if (id) return { mark: 'demo', files: id === '1' ? [{ how: 'changed', file: 'src/app.js' }, { how: 'gone', file: 'src/timer.js' }] : [] }; return { top: `/demo/${a.folder}`, states: this.points.states.map(({ ago, ...s }) => ({ ...s, text, t: Date.now() - ago * MIN })) }; }
  back(key, id) { this.get(key); if (this.get(key).busy) throw new Refused('This agent works in this folder now. Stop it first.', 'busy'); return { ok: true, files: id === '1' ? 2 : 0 }; }
  plan({ key, kinds, cwd, copy, text, at, repeat, after, answer }) { const name = (k) => { const a = this.get(k); return { id: null, key: k, label: `${KINDS[a.kind].label} (${a.folder})` }; }; try { this.jobs.add({ text, at, repeat, answer, after: after ? name(after) : null, ...(key ? { to: name(key), cwd: `/demo/${this.get(key).folder}` } : { cwd, start: { kinds, labels: kinds.map((k) => KINDS[k].label), copy } }) }); } catch (e) { throw e instanceof Refused ? e : new Refused(e.message, e.code); } return { ok: true }; }
  unplan(id, again) { try { if (again) this.jobs.again(id); else this.jobs.remove(id); } catch (e) { throw new Refused(e.message, e.code); } return { ok: true }; }
  calm(key) { this.get(key).failed = null; this.publish(); return { ok: true }; }
  later(key, on, now) { const a = this.get(key); if (now) return this.say(key, this.getConfig().limitText); if (a.limit) a.limit = { ...a.limit, planned: Boolean(on) }; this.publish(); return { ok: true }; }
  checkLimits(kind) { this.limits = this.limits.map((l) => (l.kind === kind ? { ...l, at: Date.now(), list: l.list.length ? l.list : [{ name: 'Weekly limit', used: 11, resets: Date.now() + 96 * 36e5 }] } : l)); this.publish(); return { ok: true }; }
  files(key, dir) {
    this.get(key); const t = Date.now(), f = (name, size, more) => ({ name, size, t: t - size * 1000, ...more }); if (dir && !['src', '.'].includes(dir)) throw new Refused('This file does not exist any more.', 'file');
    return dir === 'src' ? { dir, more: 0, list: [f('app.js', 412), f('price.js', 220), f('timer.js', 96)] } : { dir: '', more: 0, list: [{ name: 'src', folder: true }, f('.env', 80, { secret: true }), f('logo.png', 9000), f('package.json', 310), f('README.md', 540)] };
  }
  file(key, name) { this.get(key); if (/\.env$/.test(name)) throw new Refused('This file can hold keys or passwords, so TokTok does not show it. Open it on your computer.', 'secret'); if (/\.png$/.test(name)) return { file: name, picture: true }; return { file: name, more: 0, lines: ['// This is a demo, so this file is made up.', '', 'const minutes = 25;', 'export const stopAfter = (n = minutes) => setTimeout(pause, n * 60000);'] }; }
  picture() { return { mime: 'image/png', data: readFileSync(new URL('../public/icon-180.png', import.meta.url)) }; }
  commands(key) { return { commands: [...ownCommands(this.get(key).kind), { name: '/release-check', text: 'Checks that the project is ready for a release', skill: true }] }; }
  #command(a, text) {
    const window = ['/usage', '/status'].includes(text); a.steps.push(screen(text, window ? USAGE[0] : 'This is a demo, so this command does nothing.', { t: Date.now() }));
    if (window) a.panel = { title: 'Usage', text: USAGE[0], keys: ['left', 'right', 'esc'] }; this.publish(); return { ok: true };
  }
  panel(key, name) {
    const a = this.get(key); if (!a.panel) throw new Refused('This window is closed already.', 'gone');
    if (name === 'esc') a.panel = null; else { a.panel = { ...a.panel, text: USAGE[a.panel.text === USAGE[0] ? 1 : 0] }; a.steps.at(-1).text = a.panel.text; } this.publish(); return { ok: true };
  }
  heart(key) { this.hearts[key] = (this.hearts[key] || 0) + 1; this.publish(); return { ok: true, hearts: this.hearts[key] }; }
  stop(key) { const a = this.get(key); if (!a.busy) throw new Refused('This agent does not work now, so there is nothing to stop.', 'idle'); for (const s of a.steps) s.open = false; Object.assign(a, { busy: false, since: Date.now() }); a.steps.push(say('Stopped. Tell me what to do next.', { t: Date.now() })); this.publish(); return { ok: true }; }
  seen(key) { this.seenAt[key] = Date.now(); return { ok: true }; }
  pin(key) { const pinned = !this.pins.delete(key); if (pinned) this.pins.add(key); this.publish(); return { ok: true, pinned }; }
  snooze(key, minutes) { if (minutes) this.sleep.add(key); else this.sleep.delete(key); this.publish(); return { ok: true }; }
  screen(key) { const a = this.get(key); return { cols: 80, rows: 24, screen: [`${a.kind} (demo)`, '', ...a.steps.slice(-8).map((s) => (s.kind === 'user' ? `> ${s.text}` : s.kind === 'run' ? `$ ${s.cmd}\n${s.out.slice(-3).join('\n')}` : s.kind === 'edit' ? `Edit ${s.file}\n${s.add.map((l) => `+ ${l}`).join('\n')}` : s.text)), '', a.menu ? `${a.menu.title}\n${a.menu.options.map((o, i) => `  ${i + 1}. ${o.label}`).join('\n')}` : '> '].join('\n') }; }
  closed() { return []; }
  search(q) {
    const old = [{ kind: 'claude', id: 'demo-old-1', t: Date.now() - 3 * 864e5, cwd: '/demo/bakery-shop', title: 'Choose the colors of the shop', said: [[true, 'Which color fits a bakery? I do not want pink.'], [false, 'A warm yellow for the buttons, and a dark brown for the text. Both are easy to read on a phone.']] }, { kind: 'codex', id: 'demo-old-2', t: Date.now() - 9 * 864e5, cwd: '/demo/weather-app', title: 'Show the wind on the map', said: [[false, 'The arrows show the wind now. Yellow means a storm.']] }];
    const words = wordsOf(q); return { more: false, list: old.map(({ said, ...o }) => ({ ...o, label: KINDS[o.kind].label, logo: KINDS[o.kind].logo, home: o.cwd, there: true, key: null, hits: said.filter(([, t]) => words.some((w) => fold(t).includes(w))).map(([me, text]) => ({ me, text: part(text, words), t: o.t })) })).filter((o) => words.length && words.every((w) => o.hits.some((h) => fold(h.text).includes(w)))).map((o) => ({ ...o, count: o.hits.length })) };
  }
  start() { throw new Refused('This is a demo. It cannot start a real agent.', 'demo'); }
  focus = this.start; key = this.start; type = this.start;
}
