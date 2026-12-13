import { describe, expect, it } from 'vitest';
import { RICH_TEMPLATES } from '../templates';
import type { AdminLayer, SectionInfo } from '../templates/types';
import {
  SAMPLE, addedMissing, copySection, dropSection, insertSection, layGround, makeSection, movableIds, moveTo, styleSection, write,
} from '../editor/sectionOps';
import { contrast } from '../templateBrand';
import { lchToHex } from './color';
import { dressHtml } from './dress';
import { LOOKS } from './looks';
import { anchorsOf } from './recolor';
import { backIsDark, flippedCss, mirror, rulesOf, sectionCss, sectionsCss } from './sections';

const cssOf = (html: string) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

describe('changing sides', () => {
  it('keeps lettering readable in every template, both ways, in its own colours and in every look', () => {
    for (const t of RICH_TEMPLATES) {
      for (const html of [t.html, ...LOOKS.slice(0, 8).map((l) => dressHtml(t.html, { look: { palette: l.palette } }, false))]) {
        const a = anchorsOf(html);
        const on = (x: typeof a.paper, dark: boolean) => lchToHex(mirror(x, a, dark));
        // Paper gone dark, with the ink that was on it.
        expect(contrast(on(a.ink, true), on(a.paper, true)), `${t.id}: dark`).toBeGreaterThan(5.5);
        expect(contrast(on(a.accent, true), on(a.paper, true)), `${t.id}: ornament on dark`).toBeGreaterThan(2.6);
        // A dark button on that paper: pale now, and its pale letters dark.
        expect(contrast(on(a.deep, true), on(a.paper, true)), `${t.id}: button`).toBeGreaterThan(5);
        // And what the section is actually laid on.
        expect(contrast(on(a.ink, true), lchToHex(a.deep)), `${t.id}: ground`).toBeGreaterThan(5);
      }
    }
  });

  it('reaches only inside its own section', () => {
    const css = '.card{background:#fff;color:#222}h2::after{background:#c9a96a}@media(max-width:600px){.card,.x p{border:1px solid #222}}@keyframes k{from{color:#222}}body{color:#222}';
    const out = flippedCss('story', css, anchorsOf(`<style>${css}</style>`), true);
    for (const r of rulesOf(out)) for (const s of r.selector.split(/,(?![^(]*\))/)) expect(s).toMatch(/^#story[ :]/);
    expect(out).toContain('#story :is(h2)::after');
    expect(out).toContain('@media(max-width:600px){#story :is(.card)');
    expect(out).not.toContain('keyframes');
    expect(out).not.toContain('body');
  });

  it('leaves shadows and a picture alone', () => {
    const out = flippedCss('s', '.a{box-shadow:0 1px 2px #222;background:url(#x) #222}.b{text-shadow:0 0 1px rgba(0,0,0,.4)}', anchorsOf('<style></style>'), true);
    expect(out).toBe('');
  });
});

describe('the rules of a section', () => {
  const t = RICH_TEMPLATES[3]!;
  const a = anchorsOf(t.html);

  it('is nothing at all when nothing was asked for', () => {
    expect(sectionsCss(t.html, undefined, '')).toBe('');
    expect(sectionsCss(t.html, { look: { tone: 'mono' } }, '')).toBe('');
  });

  it('cannot be broken out of', () => {
    // Everything here is typed or uploaded by a user and ends up in a stylesheet.
    const bad = 'https://x.uz/a.jpg");}body{display:none}/*<\/style>';
    const css = sectionCss('story', { back: { kind: 'photo', url: bad } }, '', a, '');
    expect(css).not.toContain('");}');
    expect(css).not.toContain('</style>');
    expect(sectionCss('story', { back: { kind: 'colour', colour: 'red;}body{display:none' } }, '', a, '')).not.toContain('display:none');
    expect(sectionCss('x{}body', { align: 'left' }, '', a, '')).toBe('');
  });

  it('balances its braces, whatever is chosen', () => {
    for (const d of [
      { align: 'left' as const, frame: 'arch' as const, edge: 'torn' as const, space: 'airy' as const },
      { back: { kind: 'dark' as const }, flip: true, frame: 'corners' as const, edge: 'scallop' as const },
      { back: { kind: 'pattern' as const, pattern: 'petals' as const, dark: true }, flip: true },
    ]) {
      const css = sectionCss('story', d, cssOf(t.html), a, '').replace(/url\("[^"]*"\)/g, '');
      expect(css.split('{').length).toBe(css.split('}').length);
    }
  });

  it('is put on a fresh page and sent to an open editor alike', () => {
    const layer: AdminLayer = { sections: { details: { back: { kind: 'dark' }, flip: true } }, added: [makeSection('text', () => 0.5)] };
    const page = dressHtml(t.html, layer, false, 'https://v-invite.uz');
    expect(page).toContain('id="__lkSections"');
    expect(page).toContain('.va-sec{');
  });
});

// ── The run of sections ──────────────────────────────────────────────────────

const info = (id: string, movable = true, dark = false): SectionInfo => ({ id, title: id, hidden: false, movable, dark });
const page = [info('hero', false), info('story'), info('details'), info('gallery'), info('finale', false)];

describe('the order of the sections', () => {
  it('moves one and leaves the rest as they were', () => {
    expect(moveTo({}, page, 'gallery', 0).order).toEqual(['gallery', 'story', 'details']);
    expect(moveTo({}, page, 'story', 99).order).toEqual(['details', 'gallery', 'story']);
  });
  it('does nothing for one that may not move, or that is already there', () => {
    const l: AdminLayer = {};
    expect(moveTo(l, page, 'hero', 2)).toBe(l);
    expect(moveTo(l, page, 'story', 0)).toBe(l);
    expect(movableIds(page)).not.toContain('finale');
  });
  it('puts a new one where it was asked for', () => {
    const s = { id: 'add-1', kind: 'text' as const };
    expect(insertSection({}, page, s, 'story').order).toEqual(['story', 'add-1', 'details', 'gallery']);
    expect(insertSection({}, page, s, 'hero').order).toEqual(['add-1', 'story', 'details', 'gallery']);
    expect(insertSection({}, page, s, 'finale').order).toEqual(['story', 'details', 'gallery', 'add-1']);
    expect(insertSection({}, page, s, null).order).toEqual(['story', 'details', 'gallery', 'add-1']);
  });
  it('copies an added section with its look, and takes it away without a trace', () => {
    let l = insertSection({}, page, makeSection('faq', () => 0.111), 'story');
    const id = l.added![0]!.id;
    l = styleSection(l, id, { frame: 'arch' });
    const now = [page[0]!, page[1]!, info(id), ...page.slice(2)];
    const made = copySection(l, now, id, () => 0.777)!;
    expect(made.id).not.toBe(id);
    expect(made.layer.order).toEqual(['story', id, made.id, 'details', 'gallery']);
    expect(made.layer.sections?.[made.id]).toEqual({ frame: 'arch' });
    const gone = dropSection(dropSection(made.layer, made.id), id);
    expect(gone.added).toBeUndefined();
    expect(gone.sections).toBeUndefined();
    expect(copySection(l, now, 'story')).toBeNull();
  });
  it('gives every added section an id the page will accept', () => {
    for (let i = 0; i < 50; i += 1) expect(makeSection('text').id).toMatch(/^add-[a-z0-9]+$/);
    expect(makeSection('text', () => 0).id).toMatch(/^add-[a-z0-9]+$/);
  });
});

describe('a ground under a section', () => {
  it('changes the lettering only when the side changes', () => {
    expect(layGround({}, info('a', true, false), { kind: 'dark' }).sections?.a?.flip).toBe(true);
    expect(layGround({}, info('a', true, true), { kind: 'dark' }).sections?.a?.flip).toBeUndefined();
    expect(layGround({}, info('a', true, true), { kind: 'soft' }).sections?.a?.flip).toBe(true);
    expect(layGround({}, info('a'), { kind: 'colour', colour: '#101820' }).sections?.a?.flip).toBe(true);
    expect(backIsDark({ kind: 'colour', colour: '#f3e9d9' })).toBe(false);
  });
  it('leaves nothing behind when it is taken away', () => {
    const l = layGround({}, info('a'), { kind: 'dark' });
    expect(layGround(l, info('a'), undefined).sections).toBeUndefined();
  });
});

describe('the words of an added section', () => {
  it('drops the sample in every language at the first real word', () => {
    // Otherwise Uzbek guests are told to "write here anything that matters".
    const s = SAMPLE.text.text!;
    expect(write(s, s, 'ru', 'Ждём вас')).toEqual({ ru: 'Ждём вас' });
    expect(write({ ru: 'Ждём вас' }, s, 'uz', 'Kutamiz')).toEqual({ ru: 'Ждём вас', uz: 'Kutamiz' });
    expect(write({ ru: 'Ждём вас' }, s, 'ru', '')).toEqual({});
  });
  it('counts what is still to be translated', () => {
    const layer: AdminLayer = { added: [{ id: 'add-1', kind: 'text', title: { ru: 'А' }, text: { ru: 'Б', uz: 'B' } }] };
    expect(addedMissing(layer, ['ru', 'uz'], 'uz')).toBe(1);
    expect(addedMissing(layer, ['ru', 'uz'], 'ru')).toBe(0);
    expect(addedMissing(layer, ['ru'], 'ru')).toBe(0);
  });
  it('has a sample in three languages for everything that has words', () => {
    for (const [kind, s] of Object.entries(SAMPLE)) {
      for (const x of [s.title, s.text, s.label, ...(s.items ?? []).flatMap((i) => [i.q, i.a])]) {
        if (!x) continue;
        for (const l of ['ru', 'uz', 'en'] as const) expect(x[l], `${kind} ${l}`).toBeTruthy();
        expect(x.uz, kind).not.toMatch(/['`’]/);
      }
    }
  });
});
