import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fontsHrefFor, usedFontKeys } from './fonts';

// A plaque, a flyer and a block invitation are all this renderer, opened on
// whatever phone a guest has. These hold the four things that made one slow and
// that nothing on screen shows when they come back.

const src = (f: string) => fs.readFileSync(path.resolve(__dirname, f), 'utf8');

describe('only the faces a page names are fetched', () => {
  const blocks = [
    { props: { headingFont: 'cormorant', bodyFont: 'montserrat' } },
    { props: { headingFont: 'cormorant' } },
    { props: { bodyFont: '' } },
    { props: { headingFont: 'no-such-face' } },
    {},
  ];

  it('collects each named face once, ignoring the default and unknown keys', () => {
    expect(usedFontKeys(blocks).sort()).toEqual(['cormorant', 'montserrat']);
  });

  it('builds one address for just those', () => {
    const href = fontsHrefFor(['playfair', ...usedFontKeys(blocks)])!;
    expect(href).toContain('family=Playfair+Display:');
    expect(href).toContain('family=Cormorant+Garamond:');
    expect(href).toContain('family=Montserrat:');
    expect(href.match(/family=/g)).toHaveLength(3);
    expect(href).toMatch(/display=swap$/);
    expect(fontsHrefFor([])).toBeNull();
  });
});

describe('pictures are asked for at the size they are drawn', () => {
  const r = src('BlockRenderer.tsx');

  it('no block <img> is handed the original upload', () => {
    const imgs = [...r.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
    expect(imgs.length).toBeGreaterThan(4);
    for (const tag of imgs) {
      // The only literal src left is the bundled attribution mark.
      if (tag.includes('networkingLogoSrc')) continue;
      expect(tag, 'an <img> bypasses the thumbnails').toMatch(/\{\.\.\.(shot|thumbProps)\(/);
    }
  });

  it('the hero background is resized too', () => {
    expect(r).toMatch(/case 'hero': \{\s*const src = heroShot\(/);
  });
});

describe('nothing runs on a page nobody is touching', () => {
  it('the finger trail starts on a touch and stops when the last spark fades', () => {
    const t = src('../components/FingerTrail.tsx');
    expect(t).toMatch(/if \(!raf\) raf = requestAnimationFrame\(tick\)/);
    expect(t).toMatch(/raf = particles\.length \? requestAnimationFrame\(tick\) : 0/);
    // It used to start its loop on mount.
    expect(t).not.toMatch(/^\s*tick\(\);\s*$/m);
  });

  it('the light sweep moves a layer instead of repainting a gradient', () => {
    const r = src('BlockRenderer.tsx');
    const kf = /@keyframes blkShimmer \{([^\n]*)\}/.exec(r)?.[1] ?? '';
    expect(kf).toMatch(/transform/);
    expect(kf).not.toMatch(/background-position/);
  });

  it('every endless decoration can be put down on a weak phone', () => {
    const r = src('BlockRenderer.tsx');
    const endless = [...r.matchAll(/animation: ([^,}]*infinite[^,}]*)/g)].map((m) => m[1]);
    for (const a of endless) {
      // The marquee IS the heading's content — stopped, its text would sit cut off.
      if (a.includes('blkMarquee')) continue;
      expect(a, 'an endless animation the lite tier cannot stop').toMatch(/^loop\(/);
    }
  });

  it('particles go with reduced motion and thin out on a weak phone', () => {
    const p = src('ParticleField.tsx');
    expect(p).toMatch(/if \(!k \|\| k === 'none' \|\| still\) return null/);
    expect(p).toMatch(/const n = LITE \?/);
  });
});
