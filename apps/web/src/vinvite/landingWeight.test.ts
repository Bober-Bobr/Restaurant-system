import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { coverOf } from './covers';
import { loadTemplate } from './templates/load';
import { TEMPLATE_META } from './templates/meta';

/**
 * The marketing page must stay light enough for the cheapest phone that opens it.
 *
 * Two ways to lose that, and neither is visible: the page renders the same and
 * every other test passes.
 *
 *  · AN IMPORT. A template ships as `import html from './template.html?raw'`, so
 *    one value-import of the registry pulls every design into whatever chunk did
 *    the importing. It has happened twice.
 *  · SOMETHING THAT NEVER STOPS. The page used to run six live invitations as
 *    thumbnails, a marquee, three drifting blurs and a shimmering headline, and
 *    to re-render itself on every scroll event.
 *
 * Measured before and after on a throttled phone (6x CPU, 1.6 Mbps), seven works
 * in the gallery: first paint 3.7 s → 1.8 s, 2.0 MB → 0.4 MB before anybody
 * touches anything, 5.4 MB → 0.6 MB with the gallery seen, and an idle page went
 * from 60 style recalculations a second to none.
 */
const DIR = __dirname;
const read = (f: string) => readFileSync(join(DIR, f), 'utf8');

/** Modules that carry a template's markup, directly or one hop away. */
const HEAVY = [
  './templates',            // the registry — all twelve designs
  './templates/RichRenderer',
  './InviteSiteView',       // dispatches to the registry
  './templateOverrides',    // Design+ configs, only needed to render one
  './LivePreviewModal',     // the lazy boundary itself
  './templates/load',       // one design at a time, but only for a preview
  '../blocks/BlockRenderer',
];

/**
 * Static (value) imports only.
 *
 * `import type` is erased at build time and costs nothing, which is exactly how
 * the landing page names `PreviewTarget` without pulling the module that
 * defines it — so counting it here would fail a file that is correct.
 */
function valueImports(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/^import\s+([^;]*?)\s*from\s*['"]([^'"]+)['"]/gm)) {
    const clause = m[1].trim();
    if (clause.startsWith('type ')) continue;                 // import type { X } from
    if (/^\{\s*type\s[^}]*\}$/.test(clause)) continue;         // import { type X } from
    out.push(m[2]);
  }
  return out;
}

describe('LandingPage.tsx', () => {
  const src = read('LandingPage.tsx');

  it('imports nothing that carries a design with it', () => {
    const offenders = valueImports(src).filter((spec) => HEAVY.includes(spec));
    expect(
      offenders,
      'the marketing page would download all twelve invitation designs to draw a '
      + `list of names — import these lazily or from templates/meta: ${offenders.join(', ')}`,
    ).toEqual([]);
  });

  it('reaches the live renderer through a lazy boundary', () => {
    expect(src, 'the preview is no longer split out').toMatch(
      /lazy\(\s*\(\)\s*=>\s*import\(\s*'\.\/LivePreviewModal'\s*\)/,
    );
    // A lazy component with no Suspense above it throws on first render.
    expect(src, 'nothing catches the lazy boundary').toContain('<Suspense');
  });

  it('shows pictures in the gallery, never an invitation', () => {
    const from = src.indexOf('function WorkSection');
    const section = src.slice(from, src.indexOf('// ── Prices ──'));
    expect(from).toBeGreaterThan(-1);
    for (const live of ['<iframe', 'InviteSiteView', 'RichRenderer', 'Suspense', 'LiveCover']) {
      expect(section, `${live} is back in "our work"`).not.toContain(live);
    }
    expect(section).toContain('loading="lazy"');
    expect(section).toContain('decoding="async"');
    // The heading slides in everywhere else on the page; here it is still.
    expect(section, 'the section animates in again').not.toContain('reveal=');
  });

  it('does not re-render itself on scroll', () => {
    const at = src.indexOf('export const ViLandingPage');
    const page = src.slice(at, src.indexOf('// ── Header ──'));
    expect(at).toBeGreaterThan(-1);
    expect(page, 'scroll position is in the page again').not.toMatch(/addEventListener\('scroll'|useScrollProgress/);
  });

  it('draws its cards from the metadata', () => {
    expect(valueImports(src), 'the page has no source of names at all')
      .toContain('./templates/meta');
  });
});

describe('the gallery pictures', () => {
  it.each(TEMPLATE_META.map((m) => m.id))('%s has one, small, with a place for the name', (id) => {
    for (const [file, limit] of [[`${id}.webp`, 40], [`${id}@2x.webp`, 90]] as const) {
      const path = join(DIR, '..', '..', 'public', 'covers', file);
      expect(existsSync(path), `run: node scripts/render-covers.mjs ${id}`).toBe(true);
      expect(statSync(path).size, `${file} is too heavy for a thumbnail`).toBeLessThan(limit * 1024);
    }
    expect(coverOf(id), `${id} is missing from COVER_NAME`).toBeTruthy();
  });

  it('draws a poster for a design it does not know', () => {
    expect(coverOf('retired-design')).toBeNull();
    expect(coverOf(null)).toBeNull();
  });
});

describe('vinvite.css', () => {
  const css = read('vinvite.css').replace(/\/\*[\s\S]*?\*\//g, '');

  it('has nothing on the marketing page that loops', () => {
    // Two loops are left in the product, and neither is on this page.
    const loops = [...css.matchAll(/([^{}]+)\{[^{}]*\binfinite\b[^{}]*\}/g)].map((m) => m[1].trim());
    expect(loops.sort()).toEqual(['.vi-blob', '.vi-spinner']);
  });

  it('never blurs what is behind something', () => {
    expect(css, 'a blurred backdrop is redrawn on every frame of a scroll').not.toContain('backdrop-filter');
  });
});

describe('the two roots', () => {
  // Chosen in appMain.tsx: main.tsx only dispatches published pages away first.
  const main = read('../appMain.tsx');
  const app = read('../app/App.tsx');

  it('keeps v-invite.uz out of the restaurant app, and the reverse', () => {
    expect(main).toMatch(/lazy\(\(\) => import\('\.\/vinvite\/InviteRoot'\)\)/);
    expect(main).toMatch(/lazy\(\(\) => import\('\.\/app\/App'\)/);
    expect(valueImports(main)).not.toContain('./app/App');
    expect(app, 'the restaurant app reaches into v-invite again').not.toMatch(/\.\.\/vinvite\//);
  });

  it('starts the right one from the HTML, so the split costs no round trip', () => {
    const config = read('../../vite.config.ts');
    expect(config).toContain('/src/vinvite/InviteRoot.tsx');
    expect(config).toContain('/src/app/App.tsx');
    expect(config).toMatch(/plugins: \[.*preloadRoot\(\)\]/);
  });
});

describe('opening an invitation', () => {
  it('fetches its one design, not all of them', () => {
    const view = valueImports(read('InviteSiteView.tsx'));
    expect(view, 'a guest downloads every design again').not.toContain('./templates');
    expect(view).toContain('./templates/load');
  });

  it.each(TEMPLATE_META.map((m) => m.id))('can load %s by its id', async (id) => {
    const tpl = await loadTemplate(id);
    expect(tpl.id).toBe(id);
    expect(tpl.html).toContain('<!--__CONFIG__-->');
  });

  it('says so when there is no such design', async () => {
    await expect(loadTemplate('retired-design')).rejects.toThrow();
  });
});

describe('promoShowcase.ts', () => {
  // The leak that survived the first attempt. This module is the first thing
  // the landing page calls, and it imported the registry only to use it as a
  // default argument — which put every design back into the page's chunk with
  // nothing visibly different.
  it('does not reach the registry for a default argument', () => {
    const offenders = valueImports(read('promoShowcase.ts')).filter((s) => HEAVY.includes(s));
    expect(offenders, 'a default argument is pulling in every design').toEqual([]);
  });
});

describe('VInviteApp.tsx', () => {
  const src = read('VInviteApp.tsx');

  it('splits the published invitation off the shell', () => {
    // The shell is shared by the marketing page, the published invitation and
    // the admin. Statically importing the published page put the registry into
    // all three.
    expect(src, 'PublicVInvitePage is back in the shell chunk')
      .toMatch(/lazy\(\s*\(\)\s*=>\s*import\('\.\/PublicVInvitePage'\)/);
    expect(valueImports(src)).not.toContain('./PublicVInvitePage');
  });

  it('splits the builder off too', () => {
    for (const page of ['./EditorPage', './TemplatesPage', './TemplateDesignerPage']) {
      expect(valueImports(src), `${page} is in the shell chunk`).not.toContain(page);
    }
  });

  it('keeps the marketing page and sign-in eager', () => {
    // These are what a logged-out visitor actually asks for. Splitting them
    // would buy nothing and cost a round trip on the two commonest entries.
    expect(valueImports(src)).toContain('./LandingPage');
    expect(valueImports(src)).toContain('./LoginPage');
  });
});

describe('LivePreviewModal.tsx', () => {
  /**
   * The other half of the split: this file is where the weight is allowed to
   * be, so it must actually be carrying it — otherwise the guard above passes
   * while the preview renders nothing.
   *
   */
  it('is the module that holds the renderer', () => {
    expect(valueImports(read('LivePreviewModal.tsx')), 'the preview has nothing to render with')
      .toContain('./InviteSiteView');
  });

  it('is a default export, which is what lazy() needs', () => {
    expect(read('LivePreviewModal.tsx')).toMatch(/export default function LivePreviewModal/);
  });
});
