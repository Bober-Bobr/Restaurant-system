/**
 * The studio's artwork, as a library the editor can offer on any template.
 *
 * Every picture a template ships with can be put into any other template. This
 * writes a small preview of each to public/art-thumbs/ and the list the editor
 * reads to src/vinvite/design/artLibrary.json. Ninety-seven originals are some
 * forty megabytes; a panel of those would be the slowest thing on the site.
 *
 *   node scripts/render-art-library.mjs      # after adding artwork
 *
 * Only pictures a template actually hangs (`data-asset`) are listed. The tall
 * crops that exist for phones are left out: they follow their wide twin.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATES = path.join(ROOT, 'src', 'vinvite', 'templates');
const OUT = path.join(ROOT, 'public', 'art-thumbs');
fs.mkdirSync(OUT, { recursive: true });

const list = [];
for (const id of fs.readdirSync(TEMPLATES).sort()) {
  const file = path.join(TEMPLATES, id, 'template.html');
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, 'utf8');
  const dir = /function asset\(file\)\s*\{\s*return ORIGIN \+ '\/([\w-]+)\/'/.exec(html)?.[1];
  if (!dir) continue;
  const names = new Set([
    ...[...html.matchAll(/data-asset="([^"]+\.jpg)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/asset\('([^']+\.jpg)'\)/g)].map((m) => m[1]),
  ]);
  for (const name of [...names].sort()) {
    if (/-tall\.jpg$/.test(name)) continue;
    const src = path.join(ROOT, 'public', dir, name);
    if (!fs.existsSync(src)) { console.warn('missing', dir, name); continue; }
    const thumb = `${dir}-${name.replace(/\.jpg$/, '')}.webp`;
    await sharp(src).resize(240, 160, { fit: 'cover' }).webp({ quality: 60, effort: 6 }).toFile(path.join(OUT, thumb));
    list.push({ template: id, name, url: `/${dir}/${name}`, thumb: `/art-thumbs/${thumb}` });
  }
}
fs.writeFileSync(
  path.join(ROOT, 'src', 'vinvite', 'design', 'artLibrary.json'),
  `${JSON.stringify(list, null, 1)}\n`,
);
console.log(`${list.length} pictures`);
