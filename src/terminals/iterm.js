// iTerm2 on macOS, driven through its scripting interface.
// User text always goes in as an argument, never inside the script source.
import { execFile } from 'node:child_process';

const LIB = `
const it = Application('iTerm2');
function find(id) {
  const all = it.windows.tabs.sessions.id();
  for (let w = 0; w < all.length; w++) for (let t = 0; t < all[w].length; t++) for (let s = 0; s < all[w][t].length; s++)
    if (all[w][t][s] === id) {
      const win = it.windows[w], tab = win.tabs[t], ses = tab.sessions[s];
      if (ses.id() === id) return { win, tab, ses };
    }
  return null;
}`;

function jxa(body, arg) {
  return new Promise((resolve, reject) => {
    const p = execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-', JSON.stringify(arg ?? null)], { timeout: 10000, maxBuffer: 64e6 },
      (err, out, stderr) => {
        if (/-1743|not authori[sz]ed/i.test(stderr)) return reject(new Error('macOS does not let TokTok read iTerm. Open System Settings, Privacy & Security, Automation, and turn on iTerm for the program that started TokTok.'));
        if (err?.killed) return reject(new Error('iTerm does not answer. If macOS asks whether TokTok may control iTerm, allow it.'));
        if (err) return reject(new Error((stderr || err.message).trim()));
        try { resolve(JSON.parse(out)); } catch { reject(new Error('iTerm2 gave an answer that TokTok cannot read.')); }
      });
    p.stdin.end(`${LIB}\nfunction run(argv){ const a = JSON.parse(argv[0]); return JSON.stringify((function(){ ${body} })() ?? null); }`);
  });
}

const LIST = `
if (!it.running()) return [];
const S = it.windows.tabs.sessions, flat = (x) => x.flat(9);
const id = flat(S.id()), tty = flat(S.tty()), name = flat(S.name()), busy = flat(S.isProcessing()), cols = flat(S.columns()), rows = flat(S.rows()), text = flat(S.contents());
if (![tty, name, busy, cols, rows, text].every((x) => x.length === id.length)) return null;
return id.map((x, i) => ({ id: x, tty: tty[i], name: name[i], processing: busy[i], cols: cols[i], rows: rows[i], screen: a.includes(tty[i]) ? text[i] : '' }));`;

const must = (r) => { if (r !== 'ok') throw new Error('That terminal tab is closed.'); };

export default {
  name: 'iterm',
  label: 'iTerm',
  async available() { return process.platform === 'darwin'; },
  // ttys: the terminals whose screen text we want. Others return an empty screen.
  async list(ttys = []) {
    // A tab that opens or closes during the call makes the lists differ in length. Then we ask again.
    const r = (await jxa(LIST, ttys)) ?? (await jxa(LIST, ttys)) ?? [];
    return r.map((s) => ({ ...s, screen: s.screen.replace(/\r\n?/g, '\n') }));
  },
  async write(id, text) { must(await jxa(`const f = find(a.id); if (!f) return 'gone'; f.ses.write({ text: a.text, newline: false }); return 'ok';`, { id, text })); },
  async paste(id, text) { await this.write(id, `\x1b[200~${text}\x1b[201~`); },
  async focus(id) { must(await jxa(`const f = find(a); if (!f) return 'gone'; f.win.select(); f.tab.select(); f.ses.select(); it.activate(); return 'ok';`, id)); },
  async close(id) { must(await jxa(`const f = find(a); if (!f) return 'gone'; f.ses.close(); return 'ok';`, id)); },
  // near: open the new tab in the window that holds this session. 'window' opens a new window.
  async open(command, near = '') {
    return jxa(`const f = a.near && a.near !== 'window' ? find(a.near) : null;
      if (f) return f.win.createTabWithDefaultProfile({ command: a.command }).currentSession.id();
      if (a.near === 'window' || !it.windows.length) return it.createWindowWithDefaultProfile({ command: a.command }).currentSession.id();
      return it.currentWindow.createTabWithDefaultProfile({ command: a.command }).currentSession.id();`, { command, near });
  },
};
