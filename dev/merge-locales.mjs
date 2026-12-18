// Puts locales-parts/<part>.<lang>.json together into locales/<lang>.json. A key in two parts is an error.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../locales-parts/', import.meta.url);
const out = {};
const from = {};
for (const file of readdirSync(dir).sort()) {
  const match = /^([a-z0-9-]+)\.([a-zA-Z-]+)\.json$/.exec(file);
  if (!match) continue;
  const [, part, lang] = match;
  const table = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
  out[lang] ??= {};
  for (const [key, text] of Object.entries(table)) {
    if (key in out[lang]) throw new Error(`${file}: "${key}" is already in ${from[`${lang}:${key}`]}`);
    out[lang][key] = text;
    from[`${lang}:${key}`] = `${part}.${lang}.json`;
  }
}
for (const [lang, table] of Object.entries(out)) {
  for (const key of Object.keys(out.en)) if (!(key in table)) console.warn(`${lang}: "${key}" is missing`);
  writeFileSync(new URL(`../locales/${lang}.json`, import.meta.url), JSON.stringify(table, null, 2) + '\n');
}
