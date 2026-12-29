// Words that the docs and the commits of TokTok do not use. We write ASD-STE100 Simplified Technical English:
// short, plain words, and no stock phrases. Each entry is a regex for one word and its forms.
export const WORDS = [
  'honest(?:ly)?', 'load-bearing', 'matters?', 'delv(?:e|es|ed|ing)', 'tapestry', 'testament to', 'beacon of', 'in the realm of',
  'landscapes?', 'game-changers?', 'revolutioni[sz](?:e|es|ed|ing)', 'revolutionary', 'underscor(?:e|es|ed|ing)', 'multifaceted',
  'elevat(?:e|es|ed|ing)', 'unlock(?:s|ed|ing)?', 'seamless(?:ly)?', 'robust(?:ly|ness)?', 'interplay', 'nuanced', 'paradigm shift',
  'foster(?:s|ed|ing)?', 'bespoke', 'cutting-edge', "it[’']?s important to note", "it[’']?s worth mentioning", 'arguably one of',
  'faced numerous challenges', 'thrilled to announce', "can[’']?t wait to", "let[’']?s break down", "let[’']?s dive into",
  'look no further', 'rest assured', 'in conclusion', 'ultimately', 'furthermore', 'moreover', 'fast-paced world', 'in summary',
  'real bottleneck', 'ledgers?', 'gat(?:e|es|ed|ing)', 'rungs?', 'anchor(?:s|ed|ing)?', 'surfac(?:e|es|ed|ing)', 'arms?',
  'leverag(?:e|es|ed|ing)', 'enhanc(?:e|es|ed|ing|ement)', 'crucial(?:ly)?', 'pivotal', 'journeys?', 'navigat(?:e|es|ed|ing|ion)',
  'streamlin(?:e|es|ed|ing)', 'roadmaps?', 'toolkits?', 'empower(?:s|ed|ing)?', 'showcas(?:e|es|ed|ing)',
];
const RE = new RegExp(`(?<![\\w-])(?:${WORDS.join('|')})(?![\\w-])`, 'gi');

// Code is not prose: a ```block``` or an `inline` name such as navigate() can stay. Spaces keep the place of each line.
const blank = (s) => s.replace(/[^\n]/g, ' ');
export const prose = (md) => md.replace(/```[\s\S]*?```/g, blank).replace(/`[^`\n]*`/g, blank);
// The words that a reader sees on a page: no tags, and nothing in a script, a style or code. The text is only read, never shown.
export function pageText(html) {
  let out = '', skip = null;
  for (let i = 0; i < html.length; i++) {
    if (html[i] !== '<') { out += html[i] === '\n' ? '\n' : skip ? ' ' : html[i]; continue; }
    const end = html.indexOf('>', i), m = /^(\/?)([a-z][\w-]*)/i.exec(html.slice(i + 1, end < 0 ? html.length : end)), name = m ? m[1] + m[2].toLowerCase() : '';
    if (!skip && ['script', 'style', 'code', 'pre'].includes(name)) skip = name; else if (skip && name === `/${skip}`) skip = null;
    out += blank(html.slice(i, end < 0 ? html.length : end + 1)); i = end < 0 ? html.length : end;
  }
  return out;
}

export const badWords = (text) => [...text.matchAll(RE)].map((m) => ({ index: m.index, word: m[0] }));
