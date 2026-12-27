// The commands and skills that an agent knows, for the suggestions in Chat. TokTok types nothing to find them: the skills come from their folders.
import { readFileSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cut } from './facts.js';

const HOME = os.homedir(), CLAUDE = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude');
// "~" is your home folder. "." is the folder of the agent, and each folder above it.
const PLACES = {
  claude: { skills: [`${CLAUDE}/skills`, './.claude/skills'], files: [`${CLAUDE}/commands`, './.claude/commands'] },
  codex: { sign: '$', skills: ['~/.codex/skills', '~/.codex/skills/.system', '~/.agents/skills', './.codex/skills', './.agents/skills'] },
  antigravity: { skills: ['~/.gemini/antigravity-cli/skills', '~/.gemini/antigravity-cli/builtin/skills', '~/.gemini/config/skills', '~/.gemini/skills', './.agents/skills'] },
  grok: { skills: ['~/.grok/skills', '~/.grok/bundled/skills', '~/.claude/skills', '~/.agents/skills', './.grok/skills', './.claude/skills', './.agents/skills'] },
  cursor: { skills: ['~/.cursor/skills', '~/.cursor/skills-cursor', '~/.claude/skills', '~/.agents/skills', './.cursor/skills', './.claude/skills', './.agents/skills'], files: ['~/.cursor/commands', './.cursor/commands'] },
  opencode: { files: ['~/.config/opencode/command', '~/.config/opencode/commands', './.opencode/command', './.opencode/commands'] },
};

// The commands that each agent has by itself, from its own list in December 2026. An agent may know more, and TokTok sends each command that you type.
const OWN = JSON.parse(readFileSync(new URL('commands.json', import.meta.url), 'utf8'));

export const ownCommands = (kind) => Object.entries(OWN[kind] ?? {}).map(([n, text]) => ({ name: `/${n}`, text }));

const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const start = (file) => { try { return readFileSync(file, 'utf8').slice(0, 6000); } catch { return null; } };
// The name and the first words of the text in the head of a skill file.
function head(text) {
  const h = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '', get = (k) => h.match(new RegExp(`^${k}:[ \\t]*(?:[>|][-+]?[ \\t]*\\r?\\n)?[ \\t]*(.+(?:\\r?\\n[ \\t]+\\S.*)*)`, 'm'))?.[1].replace(/\s+/g, ' ').replace(/^(["'])(.*)\1$/, '$2').trim();
  return { name: get('name'), text: get('description') ?? '', off: /^(disable-slash-command:\s*true|user-invocable:\s*false)/m.test(h) };
}
function folders(place, cwd) {
  if (place[0] === '~') return [path.join(HOME, place.slice(1))]; if (place[0] !== '.') return [place];
  const out = []; for (let d = cwd; d !== path.dirname(d) && d !== HOME; d = path.dirname(d)) out.push(path.join(d, place)); return out;
}
const skillsIn = (dir) => list(dir).filter((e) => !e.name.startsWith('.')).flatMap((e) => { const t = start(path.join(dir, e.name, 'SKILL.md')); const s = t === null ? null : { dir: e.name, ...head(t) }; return s && !s.off ? [{ ...s, name: s.name || s.dir }] : []; });
const filesIn = (dir, before = '') => list(dir).flatMap((e) => (e.isDirectory() ? filesIn(path.join(dir, e.name), `${before}${e.name}:`) : e.name.endsWith('.md') ? [{ name: before + e.name.slice(0, -3), text: head(start(path.join(dir, e.name)) ?? '').text }] : []));
// The plugins of Claude Code. Some of them turn on only a part of their skills, but Grok takes all.
function plugins(all) {
  try {
    return Object.entries(JSON.parse(readFileSync(path.join(CLAUDE, 'plugins', 'installed_plugins.json'), 'utf8')).plugins).flatMap(([id, [p]]) => {
      const only = !all && p.entryDeclarations?.skills?.map((x) => path.basename(x)), plugin = id.split('@')[0];
      return [...skillsIn(path.join(p.installPath, 'skills')).filter((s) => !only || only.includes(s.dir)).map((s) => ({ ...s, name: s.dir })), ...filesIn(path.join(p.installPath, 'commands'))].map((s) => ({ ...s, plugin }));
    });
  } catch { return []; }
}

// known: names that the log of the agent lists. Those are exact, but only Claude Code writes them.
const kept = new Map();
export function commandsOf(kind, cwd, known = []) {
  const id = `${kind} ${cwd} ${known.length}`, old = kept.get(id); if (old && Date.now() - old.at < 30000) return old.list;
  const p = PLACES[kind] ?? {}, out = new Map(), sign = p.sign ?? '/';
  const add = (name, text, skill) => { if (/^[\w$/][\w:.+-]*$/.test(name) && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), { name, text: cut(text ?? '', 140), ...(skill && { skill }) }); };
  for (const c of ownCommands(kind)) add(c.name, c.text);
  for (const f of (p.files ?? []).flatMap((x) => folders(x, cwd))) for (const c of filesIn(f)) add(`/${c.name}`, c.text, true);
  const found = (p.skills ?? []).flatMap((x) => folders(x, cwd).flatMap((f) => skillsIn(f).map((s) => ({ ...s, from: x.includes('bundled') ? 'bundled' : 'user' }))));
  if (kind === 'grok') found.push(...plugins(true));
  // Grok puts the place in front of a name that it has twice.
  const twice = (s) => kind === 'grok' && (OWN.grok[s.name] || found.some((o) => o.name === s.name && o.plugin !== s.plugin));
  for (const s of found) add(sign + (twice(s) ? `${s.plugin ?? s.from}:` : '') + s.name, s.text, true);
  if (kind === 'claude') for (const s of [...plugins(), ...known]) add(`/${s.plugin ? `${s.plugin}:` : ''}${s.name}`, s.text, true);
  const all = [...out.values()]; if (kept.size > 30) kept.clear(); kept.set(id, { at: Date.now(), list: all }); return all;
}
