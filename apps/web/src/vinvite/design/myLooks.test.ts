import { describe, expect, it } from 'vitest';
import { getTemplate } from '../templates';
import type { AdminLayer } from '../templates/types';
import { isWearing, putOnLook, readLook, takeLook, takeOffDesign } from './myLooks';
import { ownPalette } from './recolor';

const paris = getTemplate('wedding-paris')!;
const talbon = getTemplate('wedding-talbon')!;

/** One invitation with everything in it at once: design, words and own photos. */
const FIRST: AdminLayer = {
  look: { id: 'plum', palette: { paper: '#f8f0f3', ink: '#33202e', accent: '#b98a9a', accent2: '#9a86b3', deep: '#4b1f40' }, fonts: 'letter', tone: 'soft' },
  textScale: 1.1,
  opening: { kind: 'envelope', text: { ru: 'Анна и Борис' } },
  motion: 'lively',
  particles: { preset: 'petals' },
  art: { 'doors.jpg': '/chateau/gates.jpg', 'table.jpg': 'https://api.v-menu.uz/uploads/invitation/us.jpg', 'tower.jpg': '/uploads/invitation/me.jpg' },
  focus: { 'doors.jpg': { x: 10, y: 10 }, 'table.jpg': { x: 90, y: 90 } },
  film: 'off',
  words: { programme: { ru: 'Наш план' } },
  order: ['story', 'add-first', 'invite'],
  added: [{ id: 'add-first', kind: 'text', text: { ru: 'Слова первой пары' } }],
  sections: {
    story: { frame: 'line', back: { kind: 'photo', url: '/uploads/invitation/kiss.jpg' }, flip: true },
    invite: { back: { kind: 'dark' }, flip: true },
    'add-first': { frame: 'arch' },
  },
  styles: [{ section: 'invite', text: '#ffeedd' }, { section: 'add-first', text: '#ffeedd' }],
  elements: [
    { id: 'leaf', type: 'sticker', src: '', anchor: 'invite', col: true, x: 20, y: 20, drawing: { w: 1, h: 1, parts: [{ d: 'M0 0' }] } },
    { id: 'line', type: 'text', src: '', anchor: 'invite', col: true, text: { ru: 'Навсегда' } },
    { id: 'us', type: 'photo', src: '/uploads/invitation/us.jpg', anchor: 'invite', col: true },
  ],
};

describe('keeping a look', () => {
  const saved = takeLook(FIRST, paris);

  it('carries nothing that was written and no photo of one’s own', () => {
    const all = JSON.stringify(saved);
    for (const own of ['Анна', 'Слова первой пары', 'Навсегда', 'Наш план', 'uploads', 'add-first']) expect(all).not.toContain(own);
  });

  it('carries the design', () => {
    expect(saved.layer).toMatchObject({
      look: { fonts: 'letter' }, textScale: 1.1, opening: { kind: 'envelope' }, motion: 'lively', particles: { preset: 'petals' },
      art: { 'doors.jpg': '/chateau/gates.jpg' }, focus: { 'doors.jpg': { x: 10, y: 10 } }, order: ['story', 'invite'],
      sections: { story: { frame: 'line' }, invite: { back: { kind: 'dark' }, flip: true } },
    });
    expect(saved.layer.elements!.map((e) => e.id)).toEqual(['leaf']);
    // A ground that stayed behind takes the lettering made for it along.
    expect(saved.layer.sections!.story).toEqual({ frame: 'line' });
    // The film was off for the sake of a photo that is not here.
    expect(saved.layer.film).toBeUndefined();
  });

  it('remembers the template’s own colours when no look was chosen', () => {
    expect(takeLook({ motion: 'calm' }, paris).palette).toEqual(ownPalette(paris.html));
  });

  it('comes back from the database as it went, and nothing else is taken for one', () => {
    expect(readLook(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    for (const x of [null, {}, { kind: 'look' }, { accentColor: '#fff' }, { ...saved, palette: { paper: 'red' } }]) expect(readLook(x)).toBeNull();
  });
});

describe('putting it on another invitation', () => {
  const saved = takeLook(FIRST, paris);
  const SECOND: AdminLayer = {
    look: { fonts: 'modern' }, trail: { preset: 'hearts' }, film: 'off',
    opening: { kind: 'doors', text: { ru: 'Вера и Глеб' } },
    words: { programme: { ru: 'Программа вечера' } },
    art: { 'doors.jpg': '/uploads/invitation/vera.jpg' }, focus: { 'doors.jpg': { x: 33, y: 44 } },
    added: [{ id: 'add-second', kind: 'text', text: { ru: 'Слова второй пары' } }],
    order: ['invite', 'add-second', 'story'],
    sections: { 'add-second': { space: 'airy' }, story: { edge: 'wave' } },
    elements: [{ id: 'own', type: 'text', src: '', anchor: 'story', col: true, text: { ru: 'С любовью' } }],
  };

  it('replaces the design and leaves every word and photo', () => {
    const on = putOnLook(SECOND, saved, paris);
    expect(on.look).toEqual(FIRST.look);
    expect(on.trail).toBeUndefined();
    expect(on.opening).toEqual({ kind: 'envelope', text: { ru: 'Вера и Глеб' } });
    expect(on.words).toEqual(SECOND.words);
    expect(on.added).toEqual(SECOND.added);
    expect(on.art).toEqual({ 'doors.jpg': '/uploads/invitation/vera.jpg' });
    expect(on.focus).toEqual(SECOND.focus);
    // Its own opening picture is still there, so the film must stay off.
    expect(on.film).toBe('off');
    // The look's order, with the added section still under the one it was under.
    expect(on.order).toEqual(['story', 'invite', 'add-second']);
    expect(on.sections).toEqual({ story: { frame: 'line' }, invite: { back: { kind: 'dark' }, flip: true }, 'add-second': { space: 'airy' } });
    expect(on.elements!.map((e) => e.id)).toEqual(['own', 'leaf']);
  });

  it('is the same put on twice, and is marked as worn', () => {
    const once = putOnLook(SECOND, saved, paris);
    expect(putOnLook(once, saved, paris)).toEqual(once);
    expect(isWearing(once, saved, paris)).toBe(true);
    expect(isWearing(SECOND, saved, paris)).toBe(false);
    // The database returns keys in its own order.
    const turned = Object.fromEntries(Object.entries(once).reverse()) as AdminLayer;
    expect(isWearing(turned, saved, paris)).toBe(true);
  });

  it('brings to another template only what has a place there', () => {
    const on = putOnLook({ order: ['a', 'b'], art: { 'x.jpg': '/paris/doors.jpg' } }, takeLook({ motion: 'calm', sections: { story: { frame: 'line' } }, film: 'off' }, paris), talbon);
    expect(on).toEqual({ look: { palette: ownPalette(paris.html) }, motion: 'calm', order: ['a', 'b'], art: { 'x.jpg': '/paris/doors.jpg' } });
  });

  it('does not touch what it was given', () => {
    const [a, b] = [JSON.stringify(SECOND), JSON.stringify(saved)];
    const on = putOnLook(SECOND, saved, paris);
    on.look!.fonts = 'x'; on.elements!.at(-1)!.x = 99;
    expect([JSON.stringify(SECOND), JSON.stringify(saved)]).toEqual([a, b]);
  });
});

describe('back to the original design', () => {
  it('keeps every word, as it promises, and drops the rest', () => {
    const off = takeOffDesign(FIRST, paris);
    expect(off.words).toEqual(FIRST.words);
    expect(off.added).toEqual(FIRST.added);
    expect(off.elements!.map((e) => e.id)).toEqual(['line', 'us']);
    for (const k of ['look', 'textScale', 'opening', 'motion', 'particles', 'art', 'focus', 'film'] as const) expect(off[k], k).toBeUndefined();
    expect(off.sections).toEqual({ 'add-first': { frame: 'arch' } });
    // The template's own order again, with the added one where it was.
    const at = (id: string) => off.order!.indexOf(id);
    expect(at('invite')).toBeLessThan(at('story'));
    expect(at('add-first')).toBe(at('story') + 1);
  });

  it('leaves nothing at all when only the design was changed', () => {
    expect(takeOffDesign({ look: FIRST.look!, order: ['story', 'invite'], elements: [FIRST.elements![0]!] }, paris)).toEqual({});
  });
});
