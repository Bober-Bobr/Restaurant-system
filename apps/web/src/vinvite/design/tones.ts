// The mood of the pictures. Apart from `looks.ts` because the page a guest opens
// needs these few lines and not two dozen looks with their names.

export const TONES = ['none', 'warm', 'cool', 'soft', 'film', 'mono'] as const;
export type Tone = (typeof TONES)[number];

/** What a tone does to a picture. CSS filters, so a guest's phone pays nothing. */
export const TONE_FILTER: Record<Tone, string> = {
  none: '',
  warm: 'sepia(.28) saturate(1.12) hue-rotate(-8deg)',
  cool: 'saturate(.82) hue-rotate(10deg) brightness(1.02)',
  soft: 'saturate(.72) contrast(.92) brightness(1.07)',
  film: 'sepia(.16) contrast(1.06) saturate(.86)',
  mono: 'grayscale(1) contrast(1.04)',
};
