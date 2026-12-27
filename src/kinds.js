// Which terminal programs count as agents, and how to read their logs.
import path from 'node:path';
import { KEY } from './screen.js';
import ClaudeLog from './logs/claude.js';
import CodexLog from './logs/codex.js';
import OpenCodeLog from './logs/opencode.js';
import CursorLog from './logs/cursor.js';
import GeminiLog from './logs/gemini.js';
import GrokLog from './logs/grok.js';
import AntigravityLog from './logs/antigravity.js';

// Cursor can lose the Enter key of the first message after its start. Then the text is still in the input line.
// A picture stands before the text: as a mark, or as its path.
const cursorUnsent = (screen, text, file) => { const l = screen.split('\n').findLast((x) => /^\s*→ /.test(x))?.replace(/^\s*→ /, '').trim(); if (!l || l === 'Add a follow-up') return false; const rest = l.replace(/^(\s*\[Image ?#?\d+\])+/i, '').replace(file ?? '', '').trim(); return file && (!rest || file.startsWith(rest.slice(0, 30))) ? true : Boolean(rest) && text.split('\n')[0].startsWith(rest.slice(0, 30)); };
// Antigravity writes its log late, but its last line on the screen always tells if it works.
// Grok writes no end into its log if you stop it before its first word. Its last lines show how to stop it, but only while it works.
const grokBusy = (screen) => { const l = screen.split('\n').filter((x) => x.trim()).slice(-14).join('\n'); return /Ctrl\+c:\s*cancel|\[stop\]\s*$/m.test(l) ? true : /Shift\+Tab:\s*mode/.test(l) ? false : null; };
const antigravityBusy = (screen) => { const l = screen.trimEnd().split('\n').at(-1); return /^esc to cancel\b/.test(l) ? true : /^\? for shortcuts\b/.test(l) ? false : null; };

// A run without a screen of its own, such as "claude -p" or "codex exec", is not an agent that you can talk to.
// Only words before the first message count, because a message can hold any word.
const ALWAYS = new Set(['exec', 'e', 'run', 'mcp', 'mcp-server', 'app-server', 'exec-server', 'serve', 'server', 'acp', 'plugin', 'agent']);
function oneShot(command, jobs, flags = ['-p', '--print']) {
  const w = command.trim().split(/\s+/), from = /^(node|bun|deno)$/.test(path.basename(w[0])) ? 2 : 1;
  // "claude update" is a job, but "claude update the login page" is a message.
  if (jobs.includes(w[from]) && (ALWAYS.has(w[from]) || w.slice(from + 1).filter((x) => !x.startsWith('-')).length < 2)) return true;
  for (let i = from; i < w.length && w[i] !== '--' && w[i] !== '-i'; i++) {
    if (flags.includes(w[i].split('=')[0])) return true;
    if (!w[i].startsWith('-') && !(i > from && w[i - 1].startsWith('-'))) return false;   // the first message starts here
  }
  return false;
}

export const KINDS = {
  // stop: the keys that end the work of this moment. The agent itself stays open. bars: its window /usage shows the limits.
  claude: { label: 'claude-code', logo: 'claude-color', bars: true, bin: 'claude', Log: ClaudeLog, match: (b, c) => (b === 'claude' || /@anthropic-ai\/claude-code|\/claude\/versions\//.test(c)) && !oneShot(c, ['mcp', 'update', 'upgrade', 'install', 'doctor', 'config', 'plugin', 'auth', 'login', 'logout', 'setup-token', 'migrate-installer', 'remote-control', 'daemon', 'server']) },
  codex: { label: 'codex', logo: 'codex-color', bin: 'codex', Log: CodexLog, match: (b, c) => b === 'codex' && !oneShot(c, ['app-server', 'exec', 'e', 'mcp', 'mcp-server', 'login', 'logout', 'exec-server', 'review', 'update', 'cloud', 'apply', 'sandbox'], []) },
  cursor: { label: 'cursor', logo: 'cursor', bars: true, bin: 'cursor-agent', stop: [KEY.ctrlC], Log: CursorLog, unsent: cursorUnsent, match: (b, c) => (b === 'cursor-agent' || /\/cursor-agent\/versions\//.test(c)) && !oneShot(c, ['login', 'logout', 'update', 'mcp', 'status', 'ls', 'models', 'worker', 'acp']) },
  opencode: { label: 'opencode', logo: 'opencode', bin: 'opencode', stop: [KEY.esc, KEY.esc], Log: OpenCodeLog, match: (b, c) => /^\.?opencode$/.test(b) && !oneShot(c, ['serve', 'web', 'run', 'acp', 'auth', 'mcp', 'upgrade', 'models', 'stats', 'export', 'import', 'github'], []) },
  gemini: { label: 'gemini', logo: 'gemini-color', bin: 'gemini', Log: GeminiLog, match: (b, c) => (b === 'gemini' || /\/(bin\/gemini|gemini-cli\/)/.test(c)) && !oneShot(c, ['mcp', 'extensions', 'skills', 'hooks'], ['-p', '--prompt']) },
  grok: { label: 'grok', logo: 'grok', bars: true, bin: 'grok', stop: [KEY.ctrlC], Log: GrokLog, busy: grokBusy, match: (b, c) => (b === 'grok' || b === 'agent-host' || /\/\.grok\/bin\//.test(c)) && !oneShot(c, ['login', 'logout', 'update', 'mcp', 'agent', 'models', 'version'], ['-p', '--single', '--prompt-file', '--prompt-json']) },
  antigravity: { label: 'antigravity', logo: 'antigravity-color', bars: true, bin: 'agy', Log: AntigravityLog, busy: antigravityBusy, match: (b, c) => (b === 'agy' || b === 'antigravity') && !oneShot(c, ['acp', 'server', 'mcp', 'mic-serve', 'remote-control', 'update', 'login'], ['-p', '--print', '--prompt', '--hub', 'mic-serve']) },
  // These have no log reader yet. TokTok reads their screen, so answers, comments and the terminal view work.
  copilot: { label: 'copilot', logo: 'githubcopilot', bin: 'copilot', match: (b) => b === 'copilot' },
  goose: { label: 'goose', logo: 'goose', bin: 'goose', match: (b) => b === 'goose' },
  amp: { label: 'amp', logo: 'amp-color', bin: 'amp', match: (b, c) => b === 'amp' || /\/bin\/amp\b/.test(c) },
  qwen: { label: 'qwen-code', logo: 'qwen-color', bin: 'qwen', match: (b, c) => b === 'qwen' || /\/bin\/qwen\b/.test(c) },
  aider: { label: 'aider', logo: null, bin: 'aider', match: (b, c) => b === 'aider' || /\/bin\/aider\b/.test(c) },
  droid: { label: 'droid', logo: null, bin: 'droid', match: (b) => b === 'droid' },
  crush: { label: 'crush', logo: null, bin: 'crush', match: (b) => b === 'crush' },
};

export function kindOf(command) {
  const first = command.trim().split(/\s+/)[0], base = path.basename(first).replace(/^-/, '');
  const probe = /^(node|bun|deno|python[\d.]*|uv)$/i.test(base) ? path.basename(command.trim().split(/\s+/)[1] || '').replace(/\.(js|mjs|cjs|py)$/, '') : base;
  if (/^(z|ba|fi)?sh$|^(vim|nvim|less|tail|grep|ssh|git)$/.test(base)) return null;
  for (const [k, v] of Object.entries(KINDS)) if (v.match(probe, command)) return k;
  return null;
}

// The company that made the model, for the spinning disc.
export function makerOf(model, kind) {
  const m = String(model || '').toLowerCase();
  const hit = [[/claude|opus|sonnet|haiku|fable/, 'claude-color'], [/gpt|codex|^o\d/, 'openai'], [/gemini|gemma/, 'gemini-color'], [/qwen/, 'qwen-color'], [/kimi/, 'kimi-color'], [/deepseek/, 'deepseek-color'], [/grok/, 'grok'], [/glm/, 'zhipu-color'], [/llama|muse/, 'meta-color'], [/mistral|codestral|devstral/, 'mistral-color'], [/minimax/, 'minimax-color'], [/nemotron/, 'nvidia-color']].find(([re]) => re.test(m));
  return hit ? hit[1] : KINDS[kind]?.logo || null;
}
