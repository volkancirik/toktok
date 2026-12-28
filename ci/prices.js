// Writes the list prices of the models into src/prices.json, in US dollars for a million tokens. Run it by hand: node ci/prices.js
import { writeFileSync } from 'node:fs';

const FROM = 'https://models.dev/api.json', all = await (await fetch(FROM, { signal: AbortSignal.timeout(60000) })).json(), models = {}, four = (c) => [c.input, c.output, c.cache_read ?? null, c.cache_write ?? null];
for (const who of ['anthropic', 'openai', 'xai', 'google']) for (const [id, m] of Object.entries(all[who].models).sort(([a], [b]) => (a < b ? -1 : 1))) {
  const c = m.cost; if (!(c?.input > 0 && c.output > 0) || !m.modalities?.output?.includes('text') || /image|audio|live|tts|realtime|healthcare/.test(id)) continue;
  const long = c.tiers?.find((t) => t.tier?.type === 'context'); models[id] = [...four(c), ...(long ? [long.tier.size, ...four(long)] : [])];
}
if (Object.keys(models).length < 30) throw new Error('This list is too short. Look at the page first.');
writeFileSync(new URL('../src/prices.json', import.meta.url), `{\n  "date": "${new Date().toISOString().slice(0, 10)}",\n  "models": {\n${Object.entries(models).map(([id, p]) => `    ${JSON.stringify(id)}: ${JSON.stringify(p)}`).join(',\n')}\n  }\n}\n`); console.log(`${Object.keys(models).length} models`);
