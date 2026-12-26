// tmux on any system, local only.
import { execFile } from 'node:child_process';

const tmux = (...args) => new Promise((resolve, reject) =>
  execFile('tmux', ['-u', ...args], { timeout: 5000, maxBuffer: 16e6 }, (err, out, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(out))));

const tmuxIn = (input, ...args) => new Promise((resolve, reject) => { const p = execFile('tmux', ['-u', ...args], { timeout: 5000 }, (err, out, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(out))); p.stdin.on('error', () => {}); p.stdin.end(input); });
// While you scroll back in a pane, tmux takes the keys for itself.
const leaveScroll = (id) => tmux('if-shell', '-F', '-t', id, '#{pane_in_mode}', `send-keys -t ${id} -X cancel`);
let count = 0;

export default {
  name: 'tmux',
  label: 'tmux',
  async available() { try { await tmux('-V'); return true; } catch { return false; } },
  async list(ttys = []) {
    let raw;
    try { raw = await tmux('list-panes', '-a', '-F', '#{pane_id} #{pane_tty} #{pane_width} #{pane_height} #{pane_title}'); } catch { return []; }
    return Promise.all(raw.split('\n').filter(Boolean).map(async (l) => {
      const [id, tty, cols, rows, ...name] = l.split(' ');
      const screen = ttys.includes(tty) ? await tmux('capture-pane', '-p', '-t', id).catch(() => '') : '';
      return { id, tty, name: name.join(' '), processing: null, cols: +cols, rows: +rows, screen };
    }));
  },
  async write(id, text) {
    await leaveScroll(id);
    // Keys go as hex in one call, so that an arrow key cannot arrive in two halves. "--" and a ";" at the end have a meaning in tmux.
    if (/[\x00-\x1f\x7f]/.test(text)) return void await tmux('send-keys', '-t', id, '-H', ...[...Buffer.from(text)].map((c) => c.toString(16).padStart(2, '0')));
    await tmux('send-keys', '-t', id, '-l', '--', text.replace(/;$/, '\\;'));
  },
  // tmux adds the paste marks itself, if the program in the pane asked for them.
  async paste(id, text) {
    await leaveScroll(id);
    const name = `toktok-${process.pid}-${++count}`;
    await tmuxIn(text, 'load-buffer', '-b', name, '-');
    await tmux('paste-buffer', '-d', '-p', '-r', '-b', name, '-t', id);
  },
  async focus(id) { await tmux('select-window', '-t', id); await tmux('select-pane', '-t', id); },
  async close(id) { await tmux('kill-pane', '-t', id); },
  async open(command) { return (await tmux('new-window', '-P', '-F', '#{pane_id}', command)).trim(); },
};
