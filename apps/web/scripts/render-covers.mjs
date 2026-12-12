/**
 * Photographs the first screen of every invitation design, for the "Our work"
 * gallery on v-invite.uz/main.
 *
 * The gallery used to run the real invitation inside each card. Six cards were
 * six whole documents: measured on a throttled phone, 3.4 MB of artwork and
 * thirty seconds of main-thread work for a row of thumbnails. A picture of the
 * same screen is a few dozen kilobytes and no work at all.
 *
 *   node scripts/render-covers.mjs                    # every design
 *   node scripts/render-covers.mjs wedding-paris      # just one
 *
 * Run it after adding a design or changing how one opens, and commit the files
 * it writes to public/covers/. It is NOT part of the build: it needs Chrome
 * (CHROME=/path/to/chrome to choose one) and the network for Google Fonts, and
 * the server that builds this has neither. `landingWeight.test.ts` fails when a
 * design has no picture.
 *
 * The sample couple's names are taken OUT of the picture. A card stands for
 * somebody's real invitation, and printing a stranger's names on it would be
 * wrong; the card writes the real name over the picture instead, at the place
 * `src/vinvite/covers.ts` gives for that design.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createServer } from 'vite';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.COVERS_OUT ?? path.join(ROOT, 'public', 'covers');
const CHROME = process.env.CHROME ?? 'google-chrome';
const PAGE_PORT = 5298;
const CDP_PORT = 9398;

/**
 * Runs inside the design: takes every word off the screen, and every control.
 *
 * All of it rather than only the names. The rest is in one language, the card
 * is read in three, and a "press to open" printed on a picture invites a press
 * that does nothing. Letters drawn as SVG text are the couple's initials on a
 * seal, so those go as well. Artwork that happens to BE a button (an envelope,
 * a gift box) is told from a real control by its size.
 */
function stripWording() {
  const off = (el, css) => { for (const k in css) el.style.setProperty(k, css[k], 'important'); };
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const owners = new Set();
  while (words.nextNode()) {
    const el = words.currentNode.parentElement;
    if (words.currentNode.data.trim() && el && !['SCRIPT', 'STYLE'].includes(el.tagName)) owners.add(el);
  }
  for (const el of owners) {
    off(el, { color: 'transparent', '-webkit-text-fill-color': 'transparent', 'text-shadow': 'none' });
    // Gradient lettering is a background showing THROUGH the glyphs.
    if (/text/.test(getComputedStyle(el).webkitBackgroundClip)) off(el, { background: 'none' });
    if (el.closest('svg')) off(el, { fill: 'transparent', stroke: 'none' });
  }
  // One design draws its sample couple's initial as a path rather than a letter.
  for (const el of document.querySelectorAll('svg.mono, svg.hero-mono')) off(el, { visibility: 'hidden' });
  for (const el of document.querySelectorAll('button, a, [role="button"]')) {
    const { height } = el.getBoundingClientRect();
    if (height > 0 && height < 76) off(el, { visibility: 'hidden' });
  }
}

/** The card's own shape, 10:16, at the width of an ordinary phone. */
const VIEW = { width: 390, height: 624 };
/** Twice the 268px a card is drawn at, so it is sharp on a phone screen. */
const WIDTHS = [268, 536];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const vite = await createServer({
  root: ROOT, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false },
});
const { RICH_TEMPLATES } = await vite.ssrLoadModule('/src/vinvite/templates/index.ts');
const { buildSrcDoc } = await vite.ssrLoadModule('/src/vinvite/templates/RichRenderer.tsx');

const only = process.argv.slice(2);
const designs = RICH_TEMPLATES.filter((t) => only.length === 0 || only.includes(t.id));

const TYPES = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const design = designs.find((t) => `/${t.id}` === pathname);
  if (design) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // The same document the app builds, in the same still mode.
    res.end(buildSrcDoc(design.html, design.defaultConfig, ['ru'], false, false, undefined, null, true));
    return;
  }
  const file = path.join(ROOT, 'public', path.normalize(decodeURIComponent(pathname)));
  if (!file.startsWith(path.join(ROOT, 'public')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.statusCode = 404; res.end(); return;
  }
  res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
  res.end(fs.readFileSync(file));
}).listen(PAGE_PORT, '127.0.0.1');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'covers-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--mute-audio', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

let target;
for (let i = 0; i < 80 && !target; i += 1) {
  await wait(100);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    target = list.find((t) => t.type === 'page');
  } catch { /* not up yet */ }
}
if (!target) throw new Error(`Chrome did not start (${CHROME}) — set CHROME=/path/to/chrome`);

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let seq = 0;
const pending = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (!m.id) return;
  const [ok, fail] = pending.get(m.id);
  pending.delete(m.id);
  if (m.error) fail(new Error(m.error.message)); else ok(m.result);
};
const send = (method, params = {}) => new Promise((ok, fail) => {
  seq += 1;
  pending.set(seq, [ok, fail]);
  ws.send(JSON.stringify({ id: seq, method, params }));
});
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { ...VIEW, deviceScaleFactor: 2, mobile: true });
fs.mkdirSync(OUT, { recursive: true });

for (const design of designs) {
  await send('Page.navigate', { url: `http://127.0.0.1:${PAGE_PORT}/${design.id}` });
  await wait(1500);
  await run('document.fonts.ready.then(() => true)');
  await wait(2500);
  await run(`(${stripWording})()`);
  await wait(150);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const png = Buffer.from(data, 'base64');
  for (const w of WIDTHS) {
    const file = path.join(OUT, `${design.id}${w === WIDTHS[0] ? '' : '@2x'}.webp`);
    await sharp(png).resize(w).webp({ quality: 74, effort: 6 }).toFile(file);
  }
  console.log(design.id);
}

ws.close();
chrome.kill();
server.close();
await vite.close();
await wait(400);
fs.rmSync(profile, { recursive: true, force: true });
process.exit(0);
