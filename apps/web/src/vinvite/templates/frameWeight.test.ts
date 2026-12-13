import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { unblockFonts } from './unblockFonts';

// Node has a real `navigator`: without this the answer would be the test
// machine's own core count.
const tier = vi.hoisted(() => ({ lite: false }));
vi.mock('../../utils/deviceTier', () => ({ isLiteDevice: () => tier.lite }));
import { buildSrcDoc } from './RichRenderer';

// What an invitation's frame costs a guest's phone before anything is drawn,
// and while it is only being read. See unblockFonts.ts, the films, and the
// lite tier in RichRenderer.

const DIR = __dirname;
const templates = fs.readdirSync(DIR).filter((d) => fs.existsSync(path.join(DIR, d, 'template.html')));
const read = (id: string) => fs.readFileSync(path.join(DIR, id, 'template.html'), 'utf8');

/** A Google Fonts stylesheet that would hold up the first paint. */
function blockingFonts(html: string): string[] {
  const links = [...html.matchAll(/<link\b[^>]*fonts\.googleapis\.com\/css[^>]*>/gi)].map((m) => m[0])
    .filter((tag) => /rel=["']stylesheet/i.test(tag) && !/\bmedia=/i.test(tag));
  const imports = [...html.matchAll(/@import\s+url\([^)]*fonts\.googleapis\.com[^)]*\)/gi)].map((m) => m[0]);
  return [...links, ...imports];
}

describe('unblockFonts', () => {
  it('makes a font stylesheet lazy, keeping its address and the rest of the tag', () => {
    const out = unblockFonts('<head><link href="https://fonts.googleapis.com/css2?family=Jost&display=swap" rel="stylesheet" id="x" /></head>');
    expect(out).toBe(`<head><link href="https://fonts.googleapis.com/css2?family=Jost&display=swap" rel="stylesheet" id="x" media="print" onload="this.media='all'" /></head>`);
  });

  it('leaves a link that chose its own loading, and anything that is not a font', () => {
    const own = `<link href="https://fonts.googleapis.com/css2?family=A" rel="stylesheet" media="print" onload="this.media='all'">`;
    const css = '<link rel="stylesheet" href="/x.css">';
    const pre = '<link rel="preconnect" href="https://fonts.googleapis.com/css2?family=A">';
    expect(unblockFonts(own + css + pre)).toBe(own + css + pre);
  });

  it("lifts an @import out of its <style> into a lazy link", () => {
    const out = unblockFonts(`<head><style>@import url('https://fonts.googleapis.com/css2?family=Cinzel&display=swap');\nbody{color:red}</style></head>`);
    expect(out).toContain('<style>\nbody{color:red}</style>');
    expect(out).toContain(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cinzel&display=swap" media="print" onload="this.media='all'"></head>`);
  });

  it.each(templates)('%s: no font stylesheet blocks the guest\'s first screen', (id) => {
    const doc = buildSrcDoc(read(id), {}, ['ru']);
    expect(blockingFonts(doc)).toEqual([]);
    // …and the faces are still asked for.
    expect(doc).toMatch(/fonts\.googleapis\.com\/css/);
  });
});

describe('opening films', () => {
  const withFilm = templates.filter((id) => /film(-tall)?\.mp4/.test(read(id)));

  it('are found', () => {
    expect(withFilm.length).toBeGreaterThanOrEqual(6);
  });

  // HEVC is undecodable in Chrome on Linux and in Firefox; asked first, a
  // browser that cannot play the film never downloads its 6–9 MB.
  it.each(withFilm.filter((id) => id !== 'wedding-burgundy-roses'))('%s asks whether the film can be played before fetching it', (id) => {
    const html = read(id);
    const ask = html.indexOf('!filmDecodable(film)');
    expect(ask, 'no codec check').toBeGreaterThan(-1);
    expect(ask).toBeLessThan(html.search(/asset\((?:'film|filmFile\(\))/));
  });

  it('wedding-burgundy-roses ships H.264 and checks plain mp4 instead', () => {
    expect(read('wedding-burgundy-roses')).toMatch(/canPlayType\('video\/mp4'\)[\s\S]*setAttribute\('src', asset\('film\.mp4'\)\)/);
  });
});

describe('a weak phone keeps its opening, and loses the loops below it', () => {
  const src = fs.readFileSync(path.join(DIR, 'RichRenderer.tsx'), 'utf8');
  const runtime = fs.readFileSync(path.join(DIR, 'adminRuntime.ts'), 'utf8');
  const QUIET = /prefers-reduced-motion\/\.test\(String\(q\)\)/;

  it('the runtime puts loops down for it, sparing the opening and the first screen', () => {
    expect(src).toMatch(/const lite = !adminEdit && !still && isLiteDevice\(\)/);
    expect(runtime).toMatch(/LAYER\.motion === 'calm'[\s\S]{0,40}window\.__LITE__/);
    expect(runtime).toMatch(/if \(!calm && \(\(at\.closest && at\.closest\('\[data-vi-intro\],\[data-vi-press\]'\)\) \|\| onFirstScreen\(at\)\)\) return;/);
  });

  it('a strong one is left as it was', () => {
    tier.lite = false;
    const doc = buildSrcDoc(read('wedding-paris'), {}, ['ru']);
    expect(doc).toContain('window.__LITE__ = false');
    expect(doc).not.toMatch(QUIET);
  });

  it('a weak one is NOT told to reduce motion, so its opening scene and film play', () => {
    tier.lite = true;
    try {
      const doc = buildSrcDoc(read('wedding-golden-key'), {}, ['ru']);
      expect(doc).toContain('window.__LITE__ = true');
      expect(doc).not.toMatch(QUIET);
      expect(buildSrcDoc(read('wedding-paris'), {}, ['ru'], true)).toContain('window.__LITE__ = false');
    } finally { tier.lite = false; }
  });

  it('calm, chosen by the owner, still reduces motion everywhere', () => {
    const doc = buildSrcDoc(read('wedding-paris'), { adminLayer: { motion: 'calm' } }, ['ru']);
    expect(doc).toMatch(QUIET);
  });
});
