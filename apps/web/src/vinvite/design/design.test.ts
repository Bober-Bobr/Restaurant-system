import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast } from '../templateBrand';
import { RICH_TEMPLATES } from '../templates';
import type { AdminLayer } from '../templates/types';
import { hexToLch, lchToHex, rgbToHex } from './color';
import { dressHtml, dressPatch } from './dress';
import { FONT_PAIRS, jobOfFontVar, refont } from './fontPairs';
import { LOOKS, paletteFromPixels, shuffleLook } from './looks';
import { ART_LIBRARY, ART_SETS, artSet, picturesOf } from './pictures';
import { anchorsOf, makeRecolor, mapColor, type Palette } from './recolor';
import { fieldsForSlot, slotPaths } from './slots';

const HOOK = /var own=window\.__ART__&&\(window\.__ART__\[file\]\|\|window\.__ART__\[file\.replace\('-tall\.','\.'\)\]\);if\(own\)return own;/;

describe('an invitation saved before looks existed', () => {
  /**
   * The property everything else rests on. Every published invitation is
   * rendered through `dressHtml` now, so with nothing chosen it has to hand the
   * template back as it was — to the letter, because a "harmless" rewrite of
   * somebody's wedding is not one.
   */
  it.each(RICH_TEMPLATES.map((t) => [t.id, t.html] as const))('%s comes through untouched', (_id, html) => {
    expect(dressHtml(html, undefined, false).replace(HOOK, '')).toBe(html);
    const old: AdminLayer = { styles: [{ section: 'hero', text: '#ffffff' }], textScale: 1.1, particles: { preset: 'snow' } };
    expect(dressHtml(html, old, false).replace(HOOK, '')).toBe(html);
  });
});

describe('recolouring', () => {
  it('round-trips a colour', () => {
    for (const hex of ['#f6efe3', '#8f1d2e', '#0a0f26', '#c6a35c', '#ffffff']) {
      const back = hexToLch(lchToHex(hexToLch(hex)));
      expect(Math.abs(back.l - hexToLch(hex).l)).toBeLessThan(0.006);
    }
  });

  it('leaves the light and shadow of a page alone', () => {
    const paint = makeRecolor('<style>body{}</style>', LOOKS[0]!.palette);
    expect(paint('rgba(0, 0, 0, .35)')).toBe('rgba(0,0,0, .35)');
    expect(paint('#fff')).toBe('#ffffff');
  });

  it('keeps alpha, and paints colours inside a data: image too', () => {
    const paint = makeRecolor('<style>body{}</style>', LOOKS[0]!.palette);
    expect(paint('#B8893A80')).toMatch(/^#[0-9a-f]{6}80$/);
    expect(paint("url(\"data:image/svg+xml,fill='%23B8893A'\")")).toMatch(/fill='%23(?!B8893A)[0-9a-f]{6}'/);
  });

  it('never repaints an element id that happens to spell a colour', () => {
    const paint = makeRecolor('<style>body{}</style><div id="fade"></div>', LOOKS[0]!.palette);
    expect(paint('#fade{top:0}')).toBe('#fade{top:0}');
  });

  it('never carries a colour across the middle', () => {
    // Light stays light and dark stays dark, whatever the look — the rule that
    // keeps lettering readable on grounds this code knows nothing about.
    for (const t of RICH_TEMPLATES) {
      const a = anchorsOf(t.html);
      for (const look of LOOKS) {
        const p = Object.fromEntries(Object.entries(look.palette).map(([k, v]) => [k, hexToLch(v)])) as Record<keyof Palette, ReturnType<typeof hexToLch>>;
        for (let l = 0.05; l < 1; l += 0.05) for (const h of [20, 85, 150, 270]) for (const c of [0.005, 0.03, 0.12]) {
          const out = mapColor({ l, c, h }, a, p);
          if (l >= 0.82 && c < 0.085) expect(out.l, `${t.id}/${look.id} ${l}`).toBeGreaterThan(0.72);
          if (l <= 0.4) expect(out.l, `${t.id}/${look.id} ${l}`).toBeLessThan(0.56);
        }
      }
    }
  });

  it.each(LOOKS.map((l) => [l.id, l] as const))('%s is legible on every template', (_id, look) => {
    for (const t of RICH_TEMPLATES) {
      const a = anchorsOf(t.html);
      const paint = makeRecolor(t.html, look.palette);
      const as = (x: typeof a.paper) => paint(lchToHex(x));
      const [paper, ink, deep, accent] = [as(a.paper), as(a.ink), as(a.deep), as(a.accent)];
      if (!a.night) expect(contrast(ink, paper), `${t.id}: text on the page`).toBeGreaterThan(7);
      expect(contrast(paper, deep), `${t.id}: light text on a dark panel`).toBeGreaterThan(5.5);
      // Three to one is what lettering of heading size and ornament need.
      // The accent is judged against the template's own: some of these designs
      // set a quiet gold on ivory on purpose, and a look may not make it worse
      // by more than a shade.
      const own = (x: typeof a.paper, y: typeof a.paper) => contrast(lchToHex(x), lchToHex(y));
      expect(contrast(accent, deep), `${t.id}: ornament on a dark panel`).toBeGreaterThan(Math.min(3, own(a.accent, a.deep) * 0.75));
      if (!a.night) expect(contrast(accent, paper), `${t.id}: caption on the page`).toBeGreaterThan(Math.min(4.5, own(a.accent, a.paper) * 0.8));
    }
  });
});

describe('looks', () => {
  it('have unique names and a pair of faces that exists', () => {
    expect(new Set(LOOKS.map((l) => l.id)).size).toBe(LOOKS.length);
    for (const l of LOOKS) {
      expect(FONT_PAIRS.some((p) => p.key === l.fonts), l.id).toBe(true);
      expect(l.name.uz, `${l.id}: uz avoids apostrophes`).not.toMatch(/['`’]/);
    }
  });

  it('shuffle always changes what is not locked, and never what is', () => {
    let now = shuffleLook(undefined);
    for (let i = 0; i < 200; i += 1) {
      const next = shuffleLook(now);
      expect(next.palette).not.toEqual(now.palette);
      expect(next.fonts).not.toBe(now.fonts);
      now = next;
    }
    expect(shuffleLook(now, { colors: true }).palette).toEqual(now.palette);
    expect(shuffleLook(now, { fonts: true }).fonts).toBe(now.fonts);
  });

  it('reads a palette out of a photo, and it can be read against', () => {
    const px = (r: number, g: number, b: number, n: number) => Array.from({ length: n }, () => [r, g, b, 255]).flat();
    const p = paletteFromPixels([...px(40, 90, 160, 60), ...px(210, 120, 90, 25), ...px(20, 20, 20, 10)])!;
    expect(contrast(p.ink, p.paper)).toBeGreaterThan(9);
    expect(contrast(p.deep, p.paper)).toBeGreaterThan(6);
    expect(Math.abs(hexToLch(p.deep).h - hexToLch(rgbToHex([40, 90, 160])).h)).toBeLessThan(20);
    expect(paletteFromPixels(px(128, 128, 128, 40)), 'a grey photo still gives something').toBeTruthy();
    expect(paletteFromPixels([])).toBeNull();
  });
});

describe('type', () => {
  it('knows what every template uses each of its faces for', () => {
    const jobs = Object.fromEntries(RICH_TEMPLATES.map((t) => {
      const vars = [...new Set([...t.html.matchAll(/(--[\w-]+)\s*:\s*[^;}]*\b(?:serif|cursive)\b/g)].map((m) => m[1]!))];
      return [t.id, vars.map((v) => `${v}=${jobOfFontVar(v, vars)}`).join(' ')];
    }));
    expect(jobs).toMatchInlineSnapshot(`
      {
        "birthday-midnight": "--serif=display --sans=util --script=script",
        "birthday-prestige": "--display=display --text=body",
        "birthday-tuscan": "",
        "wedding-arabic": "--font-display=display --font-caps=util --font-arabic=null",
        "wedding-burgundy-roses": "--display=display --text=body",
        "wedding-celestial": "--font-display=display --font-voice=display --font-caps=util",
        "wedding-chateau": "--display=display --hand=script --body=body --util=util",
        "wedding-dolcevita": "--serif=display --sans=util",
        "wedding-eternal-vows": "--display=display --title=display --text=body",
        "wedding-fotiha": "--display=display --body=body --util=util",
        "wedding-golden-key": "--display=display --serif=body --caps=util",
        "wedding-keepsake": "--font-display=display --font-script=script --font-sans=util",
        "wedding-paris": "--display=display --hand=script --body=body --util=util",
        "wedding-samarkand": "--display=display --hand=script --body=body --util=util",
        "wedding-stillvatn": "--display=display --hand=script --util=util",
        "wedding-talbon": "--font-display=display --font-name=display --font-ui=util",
        "wedding-zermatt": "--serif=display --sans=util --fy=null",
      }
    `);
  });

  it('changes the face of every template, the one without variables included', () => {
    for (const t of RICH_TEMPLATES) {
      const css = [...t.html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('');
      const gazette = FONT_PAIRS.find((p) => p.key === 'gazette')!;
      const set = refont(css, gazette);
      expect(set, t.id).not.toBe(css);
      expect(set, `${t.id}: its headings kept their face`).toMatch(/Oranienbaum|Spectral/);
    }
  });
});

describe('dressing', () => {
  const look = { palette: LOOKS[3]!.palette, fonts: LOOKS[3]!.fonts };

  it('gives the guest a finished page and the editor a marked one', () => {
    for (const t of RICH_TEMPLATES) {
      const guest = dressHtml(t.html, { look }, false);
      expect(guest, t.id).not.toContain('data-lk-');
      expect(guest, t.id).toContain('id="__lkFonts"');
      const editor = dressHtml(t.html, { look }, true);
      expect(editor, t.id).toContain('data-lk-css="0"');
    }
  });

  it('sends the open editor exactly what a fresh page would have', () => {
    for (const t of RICH_TEMPLATES) {
      const fresh = dressHtml(t.html, { look }, true);
      const sheets = [...fresh.matchAll(/<style data-lk-css[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
      const patch = dressPatch(t.html, { look });
      expect(patch.css, t.id).toEqual(sheets);
      for (const m of fresh.matchAll(/ (fill|stroke|stop-color|style)="([^"]*)" data-lk-\1="([^"]*)"/g)) {
        expect(patch.paint[m[3]!], `${t.id} ${m[3]}`).toBe(m[2]);
      }
    }
  });

  it('can replace every picture a template hangs', () => {
    for (const t of RICH_TEMPLATES) {
      const { pictures } = picturesOf(t.id, t.html);
      if (pictures.length) expect(dressHtml(t.html, undefined, false), t.id).toMatch(HOOK);
      for (const p of pictures) expect(p.thumb, `${t.id}/${p.name} has no preview — run scripts/render-art-library.mjs`).toBeTruthy();
    }
  });

  it('opens on the still when the film is switched off', () => {
    const film = RICH_TEMPLATES.filter((t) => picturesOf(t.id, t.html).film);
    expect(film.length).toBeGreaterThan(3);
    for (const t of film) expect(dressHtml(t.html, { film: 'off' }, false), t.id).not.toMatch(/<video[^>]*id="film"/);
  });
});

describe('the artwork library', () => {
  it('lists only files that are there', () => {
    const pub = join(__dirname, '..', '..', '..', 'public');
    expect(ART_LIBRARY.length).toBeGreaterThan(60);
    for (const a of ART_LIBRARY) {
      expect(existsSync(join(pub, a.url)), a.url).toBe(true);
      expect(existsSync(join(pub, a.thumb)), a.thumb).toBe(true);
    }
  });
});

describe('a whole set of pictures at once', () => {
  it('fills every place of every template, the opening first', () => {
    const hung = RICH_TEMPLATES.map((t) => picturesOf(t.id, t.html).pictures).filter((p) => p.length);
    expect(hung.length).toBeGreaterThan(6);
    for (const pictures of hung) for (const from of ART_SETS) {
      const set = artSet(pictures, from);
      expect(Object.keys(set).sort()).toEqual(pictures.map((p) => p.name).sort());
      for (const url of Object.values(set)) expect(ART_LIBRARY.some((a) => a.url === url), url).toBe(true);
    }
    expect(artSet(hung[0]!, 'no-such-set')).toEqual({});
  });

  it('knows the opening picture of every design that opens on a film', () => {
    // Replacing it has to stop the film, or guests are shown the old scene.
    const on = RICH_TEMPLATES.filter((t) => /id="heroPoster"/.test(t.html));
    expect(on.length).toBeGreaterThan(4);
    for (const t of on) expect(picturesOf(t.id, t.html).pictures.some((p) => p.poster), t.id).toBe(true);
  });
});

describe('text slots', () => {
  it.each(RICH_TEMPLATES.map((t) => [t.id, t] as const))('%s: every line can be edited by pressing it', (_id, t) => {
    const paths = slotPaths(t.html);
    const binds = [...new Set([...t.html.matchAll(/data-bind="([\w-]+)"/g)].map((m) => m[1]!))];
    expect(binds.length).toBeGreaterThan(5);
    const lost = binds.filter((b) => fieldsForSlot(paths, t.fields, b).length === 0);
    expect(lost, 'these lines open nothing').toEqual([]);
  });

  it('opens the fields that are really behind a line', () => {
    const paris = RICH_TEMPLATES.find((t) => t.id === 'wedding-paris')!;
    const p = slotPaths(paris.html);
    const keys = (b: string) => fieldsForSlot(p, paris.fields, b).map((f) => f.key);
    expect(keys('name:groom')).toEqual(['groom']);
    expect(keys('inviteLede')).toEqual(['lede']);
    expect(keys('dDate')).toEqual(['dateISO']);
    expect(keys('heroMeta')).toEqual(['meta', 'dateISO']);
  });
});
