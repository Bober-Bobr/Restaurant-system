import { getTemplateMeta } from './templates/meta';

// ── The gallery's pictures ───────────────────────────────────────────────────
// `public/covers/<design>.webp` is a photograph of that design's first screen,
// taken by `scripts/render-covers.mjs` with every word removed: the sample
// couple's names have no business on a card that stands for somebody's real
// invitation. The card writes the real name over it, and this table says where
// — in the space each design leaves for its own names, in ink that reads there.

type CoverInk = 'light' | 'dark';

/** How far down the picture the name sits (its middle, in %), and in which ink. */
export const COVER_NAME: Record<string, { y: number; ink: CoverInk }> = {
  'birthday-tuscan': { y: 79, ink: 'light' },
  'birthday-midnight': { y: 22, ink: 'light' },
  'birthday-prestige': { y: 57, ink: 'light' },
  'wedding-arabic': { y: 81, ink: 'dark' },
  'wedding-celestial': { y: 87, ink: 'light' },
  'wedding-chateau': { y: 50, ink: 'light' },
  'wedding-dolcevita': { y: 68, ink: 'light' },
  'wedding-eternal-vows': { y: 49, ink: 'dark' },
  'wedding-fotiha': { y: 83, ink: 'dark' },
  'wedding-golden-key': { y: 76, ink: 'dark' },
  'wedding-burgundy-roses': { y: 77, ink: 'dark' },
  'wedding-keepsake': { y: 46, ink: 'dark' },
  'wedding-paris': { y: 50, ink: 'light' },
  'wedding-samarkand': { y: 89, ink: 'light' },
  'wedding-stillvatn': { y: 13, ink: 'dark' },
  'wedding-talbon': { y: 42, ink: 'light' },
  'wedding-zermatt': { y: 27, ink: 'light' },
};

export type Cover = { src: string; srcSet: string; y: number; ink: CoverInk };

/** The picture for a design we ship, or null — the card then draws a poster. */
export function coverOf(templateId: string | null): Cover | null {
  if (!templateId || !getTemplateMeta(templateId)) return null;
  const place = COVER_NAME[templateId];
  if (!place) return null;
  const src = `/covers/${templateId}.webp`;
  return { src, srcSet: `${src} 1x, /covers/${templateId}@2x.webp 2x`, ...place };
}
