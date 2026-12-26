// tmux on any system, local only.
import { execFile } from 'node:child_process';

const tmux = (...args) => new Promise((resolve, reject) =>
  execFile('tmux', args, { timeout: 5000, maxBuffer: 16e6 }, (err, out, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(out))));

export default {
  name: 'tmux',
  label: 'tmux',
  async available() { try { await tmux('-V'); return true; } catch { return false; } },
  async list(ttys = []) {
    let raw;
    try { raw = await tmux('list-panes', '-a', '-F', '#{pane_id}\t#{pane_tty}\t#{pane_width}\t#{pane_height}\t#{pane_title}'); } catch { return []; }
    return Promise.all(raw.split('\n').filter(Boolean).map(async (l) => {
      const [id, tty, cols, rows, ...name] = l.split('\t');
      const screen = ttys.includes(tty) ? await tmux('capture-pane', '-p', '-t', id).catch(() => '') : '';
      return { id, tty, name: name.join('\t'), processing: null, cols: +cols, rows: +rows, screen };
    }));
  },
  async write(id, text) {
    // Control bytes go as hex, printable text goes as it is.
    for (const part of text.match(/[\x00-\x1f\x7f]+|[^\x00-\x1f\x7f]+/g) ?? []) {
      if (/^[\x00-\x1f\x7f]/.test(part)) await tmux('send-keys', '-t', id, '-H', ...[...part].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')));
      else await tmux('send-keys', '-t', id, '-l', '--', part);
    }
  },
  async focus(id) { await tmux('select-window', '-t', id); await tmux('select-pane', '-t', id); },
  async close(id) { await tmux('kill-pane', '-t', id); },
  async open(command) { return (await tmux('new-window', '-P', '-F', '#{pane_id}', command)).trim(); },
};
