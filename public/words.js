// The words of a notification. The page and the server use the same ones.
export const needs = (a) => a.group === 'waiting' || a.group === 'trouble';
export const headline = (a) => (a.group === 'done' ? `${a.label} is finished` : a.group === 'trouble' ? `${a.label}: ${a.why}` : `${a.label} needs you`);
export const detail = (a) => (a.menu?.command ? `wants to run ${a.menu.command}` : a.menu?.title || a.title);

// The buttons of a notification on Android. Approve picks the plain yes, and Refuse the no. Approve is not there when the answer deletes or overwrites
// files or lines, when it writes a whole file, when it allows more than this one step, or when the notification cannot say what it allows. Then you answer on the card.
export const SHOWN = 160;
const WIDE = /always|again|allowlist|everything|auto mode|\ball\b/i, NO = /^(no|reject|skip|cancel|deny|decline)\b/i;
const LOSES = /(^|[^\w-])(rm|rmdir|unlink|shred|truncate|dd|mkfs|mv|cp|tee)(\s|$)|\b(sed|perl)\s[^\n]*-i|-delete\b|\bgit\s+(reset|clean|restore|checkout|rebase|stash\s+(drop|clear)|branch\s+-D|push\b[^\n]*(--force|\s-f\b))|\bdrop\s+(table|database)\b/i;
export function buttons(m) {
  if (m?.kind !== 'approval' || !m.sig || !Array.isArray(m.options)) return null;
  const first = m.options[0], no = m.options.findLastIndex((o) => !o.free && NO.test(o.label)), command = String(m.command ?? '');
  // A command must fit in the notification: SHOWN characters of it. > writes a file, but 2>&1 and > /dev/null do not.
  const out = command.replace(/\d?>&\d|&?\d?>>?\s*\/dev\/null(?![\w./-])/g, '');
  const clear = command ? !m.part && command.length <= SHOWN && !LOSES.test(command) && !out.includes('>') : Boolean(m.edit?.patch) && !m.edit.minus && !m.edit.gone;
  const yes = first && !first.free && !WIDE.test(first.label) && !NO.test(first.label) && !m.loss?.count && clear ? 0 : -1;
  return yes < 0 && no < 0 ? null : { sig: m.sig, yes, no };
}
