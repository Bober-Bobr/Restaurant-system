import type { LocalizedText } from '../templates/types';
import { clamp, lchToHex, rgbToLch, type Lch, type Rgb } from './color';
import { FONT_PAIRS } from './fontPairs';
import type { Palette } from './recolor';
import type { Tone } from './tones';

export { TONES, TONE_FILTER, type Tone } from './tones';

// ── Looks ────────────────────────────────────────────────────────────────────
// One press that changes the colours, the type and the mood of the pictures
// together. They are offered ready-made because that is the decision people can
// make — "this one" — where "which five colours?" is one they cannot.
//
// looks.test.ts measures every look against every template: lettering on paper,
// lettering on the dark, the metal on both.

/** What an invitation stores. Every part is optional and independent. */
export type LookChoice = {
  /** Which ready look this started as; only used to mark it in the list. */
  id?: string;
  palette?: Palette;
  fonts?: string;
  tone?: Tone;
};

export type Look = { id: string; name: LocalizedText; palette: Palette; fonts: string; tone: Tone };

const look = (
  id: string, en: string, ru: string, uz: string,
  [paper, ink, accent, accent2, deep]: [string, string, string, string, string],
  fonts: string, tone: Tone = 'none',
): Look => ({ id, name: { en, ru, uz }, palette: { paper, ink, accent, accent2, deep }, fonts, tone });

export const LOOKS: Look[] = [
  look('emerald', 'Emerald', 'Изумруд', 'Zumrad', ['#f3f1e6', '#1d2a25', '#b8923f', '#7f9c86', '#123a2f'], 'antique'),
  look('dusty-blue', 'Dusty blue', 'Пыльно-голубой', 'Kulrang kok', ['#f1f5f8', '#26323d', '#7391a8', '#b9a3a6', '#27415a'], 'classic', 'cool'),
  look('terracotta', 'Terracotta', 'Терракота', 'Terrakota', ['#fbefe4', '#43271c', '#c7683f', '#8a9a6b', '#5f2416'], 'couture', 'warm'),
  look('plum', 'Plum', 'Слива', 'Olxori', ['#f8f0f3', '#33202e', '#b98a9a', '#9a86b3', '#4b1f40'], 'letter'),
  look('graphite', 'Graphite', 'Графит', 'Grafit', ['#f4f4f2', '#1c1c1e', '#8c8c88', '#b0aca2', '#1f2124'], 'modern', 'mono'),
  look('burgundy', 'Burgundy', 'Бордо', 'Toq qizil', ['#f9f1ea', '#34191c', '#bf9352', '#c48b8b', '#5c1526'], 'classic'),
  look('sage', 'Sage', 'Шалфей', 'Marvarid yashil', ['#f3f4ec', '#2d332a', '#8f9c78', '#c9a79c', '#3f4d3b'], 'quiet', 'soft'),
  look('navy-gold', 'Navy and gold', 'Синий и золото', 'Kok va oltin', ['#f6f3ea', '#1a2133', '#c79f4c', '#8fa3bf', '#16244a'], 'couture'),
  look('blush', 'Blush', 'Румянец', 'Pushti', ['#fdf3f0', '#4a2d30', '#d3918b', '#a9b59b', '#6a333d'], 'letter', 'soft'),
  look('lavender', 'Lavender', 'Лаванда', 'Lavanda', ['#f6f3fa', '#2e2940', '#9684bd', '#b7c09c', '#43366b'], 'quiet', 'soft'),
  look('coffee', 'Coffee', 'Кофе', 'Qahva', ['#f7f0e6', '#33261d', '#a57c52', '#b59a83', '#4a3325'], 'diary', 'film'),
  look('ocean', 'Ocean', 'Океан', 'Okean', ['#eef6f6', '#17303a', '#4f97a3', '#d2a67c', '#0f4654'], 'gallery', 'cool'),
  look('olive', 'Olive grove', 'Оливковая роща', 'Zaytunzor', ['#f5f2e4', '#2f2e1e', '#9a8f45', '#b98262', '#3a3d19'], 'antique', 'warm'),
  look('ruby', 'Ruby', 'Рубин', 'Yoqut', ['#fbf2ee', '#3a1216', '#c8a15a', '#d07f79', '#8f1626'], 'storybook'),
  look('champagne', 'Champagne', 'Шампань', 'Shampan', ['#faf5ea', '#3b3225', '#c4a56a', '#d6bda6', '#4f4127'], 'classic', 'soft'),
  look('pistachio', 'Pistachio', 'Фисташка', 'Pista', ['#f5f8ec', '#2b3323', '#92ab62', '#dba58d', '#354a23'], 'storybook'),
  look('midnight', 'Midnight', 'Полночь', 'Yarim tun', ['#f0f1f8', '#1a1b30', '#a39bd0', '#d8b880', '#1d1c45'], 'gazette', 'cool'),
  look('apricot', 'Apricot', 'Абрикос', 'Orik', ['#fff4e8', '#4b2e1b', '#e0945a', '#b2b98a', '#743317'], 'diary', 'warm'),
  look('silver', 'Silver', 'Серебро', 'Kumush', ['#f5f6f8', '#272b33', '#93a0ae', '#c0b3bd', '#3c4653'], 'gallery', 'cool'),
  look('rosewood', 'Rosewood', 'Палисандр', 'Atirgul daraxti', ['#f8efec', '#3a2224', '#b4736c', '#a7977c', '#5f2c30'], 'gazette', 'film'),
  look('forest', 'Forest', 'Лес', 'Ormon', ['#f1f3ea', '#1f2a1e', '#a6884b', '#7c9a6d', '#22422a'], 'letter', 'film'),
  look('peony', 'Peony', 'Пион', 'Sallagul', ['#fdf2f6', '#40202f', '#cf7698', '#95b09a', '#6a1c3f'], 'couture'),
  look('sand', 'Desert sand', 'Песок пустыни', 'Sahro qumi', ['#f9f1e2', '#40301f', '#c08b4e', '#8da2a0', '#573519'], 'gazette', 'warm'),
  look('ink', 'Ink and paper', 'Чернила и бумага', 'Siyoh va qogoz', ['#fbfaf6', '#15171c', '#6d7178', '#a98c6b', '#191c24'], 'gazette', 'mono'),
];

export const getLook = (id: string | undefined): Look | null => LOOKS.find((l) => l.id === id) ?? null;

export const chooseLook = (l: Look): LookChoice => ({ id: l.id, palette: l.palette, fonts: l.fonts, tone: l.tone });

/**
 * Another look, at random, leaving alone whatever was locked.
 *
 * Colours and type are drawn separately, so twenty-four looks and ten pairs of
 * faces make a couple of hundred — and it never hands back what is already on
 * the page, because a Shuffle that changes nothing reads as a broken button.
 */
export function shuffleLook(
  now: LookChoice | undefined,
  locks: { colors?: boolean; fonts?: boolean } = {},
  random: () => number = Math.random,
): LookChoice {
  const pick = <T,>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
  const next: LookChoice = { ...now };
  if (!locks.colors) {
    const l = pick(LOOKS.filter((x) => x.palette.paper !== now?.palette?.paper || x.palette.deep !== now?.palette?.deep));
    next.palette = l.palette;
    next.tone = l.tone;
    next.id = l.id;
  }
  if (!locks.fonts) next.fonts = pick(FONT_PAIRS.filter((p) => p.key !== now?.fonts)).key;
  return next;
}

/**
 * Five colours out of a photograph.
 *
 * The picture decides the HUES; the lightness of each job is ours. Taking the
 * photograph's own lightness is the obvious thing and gives a page nobody can
 * read: most photographs have no near-white and no near-black in them at all.
 */
export function paletteFromPixels(data: Uint8ClampedArray | number[]): Palette | null {
  const bins = Array.from({ length: 24 }, () => ({ w: 0, c: 0, x: 0, y: 0 }));
  let seen = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3]! < 128) continue;
    const { l, c, h } = rgbToLch([data[i]!, data[i + 1]!, data[i + 2]!] as Rgb);
    seen += 1;
    if (c < 0.025 || l < 0.12 || l > 0.97) continue;
    const b = bins[Math.floor(h / 15) % 24]!;
    const w = c * (1 - Math.abs(l - 0.6));
    b.w += w; b.c += c * w;
    b.x += Math.cos((h * Math.PI) / 180) * w; b.y += Math.sin((h * Math.PI) / 180) * w;
  }
  if (!seen) return null;
  const ranked = bins.filter((b) => b.w > 0).sort((a, b) => b.w - a.w)
    .map((b) => ({ c: b.c / b.w, h: ((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360 }));
  const main = ranked[0] ?? { c: 0.02, h: 75 };
  // The second colour has to be a different colour, not the next slice of sky.
  const apart = (h: number) => { const d = Math.abs(h - main.h) % 360; return Math.min(d, 360 - d); };
  const other = ranked.find((r) => apart(r.h) > 50) ?? { c: main.c * 0.7, h: (main.h + 40) % 360 };
  const at = (l: number, c: number, h: number): string => lchToHex({ l, c, h } satisfies Lch);
  return {
    paper: at(0.965, clamp(main.c * 0.14, 0.006, 0.02), main.h),
    ink: at(0.27, clamp(main.c * 0.25, 0.01, 0.035), main.h),
    accent: at(0.64, clamp(main.c, 0.05, 0.12), main.h),
    accent2: at(0.7, clamp(other.c, 0.04, 0.1), other.h),
    deep: at(0.32, clamp(main.c * 0.8, 0.04, 0.09), main.h),
  };
}
