import { describe, expect, it } from 'vitest';
import { promoCard } from './promoCard.js';

const row = (over: Partial<Parameters<typeof promoCard>[0]> = {}) =>
  ({ slug: 'a', name: 'A & B', blocks: [], theme: {}, ...over });

describe('a showcased invitation on the marketing page', () => {
  it('carries the design id and none of the invitation itself', () => {
    const card = promoCard(row({ theme: { templateId: 'wedding-paris', config: { couple: { groom: 'X' } } } }));
    expect(card).toEqual({ slug: 'a', name: 'A & B', templateId: 'wedding-paris', accentColor: null, photoUrl: null });
  });

  it('shows a block design by its first visible photo', () => {
    const blocks = [
      { type: 'heading', props: { text: 'Hi' } },
      { type: 'image', hidden: true, props: { url: '/uploads/hidden.jpg' } },
      { type: 'hero', props: { imageUrl: '' } },
      { type: 'image', props: { url: '/uploads/one.jpg' } },
    ];
    expect(promoCard(row({ blocks })).photoUrl).toBe('/uploads/one.jpg');
  });

  it('falls back to the page background, then to nothing', () => {
    expect(promoCard(row({ theme: { backgroundImageUrl: '/uploads/bg.jpg' } })).photoUrl).toBe('/uploads/bg.jpg');
    expect(promoCard(row()).photoUrl).toBeNull();
  });

  it('survives columns holding anything at all', () => {
    for (const bad of [null, 'x', 7, [null, 'y', { type: 'image' }]]) {
      expect(promoCard(row({ blocks: bad, theme: bad })).photoUrl).toBeNull();
    }
  });
});
