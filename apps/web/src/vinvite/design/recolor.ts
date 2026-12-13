import { clamp, hexToLch, hueDistance, lchToHex, lchToRgb, parseHex, rgbToHex, rgbToLch, type Lch, type Rgb } from './color';

// ── A template in somebody else's colours ────────────────────────────────────
//
// A look is FIVE colours. A template is anything up to two hundred: a dozen
// named at the top of its stylesheet and the rest written straight into rules,
// gradients, shadows and the odd drawing. So nothing here knows a template by
// name. Every colour is asked what JOB it does — ground, ink, the metal, the
// flowers, the dark — and is moved to the look's colour for that job, keeping
// its own distance from the others.
//
// LIGHT STAYS LIGHT AND DARK STAYS DARK. That is the rule that makes this safe
// to hand to somebody who is not a designer: ivory lettering on a burgundy
// panel becomes pale lettering on a dark panel in every look there is, because
// nothing ever crosses the middle. It is also why a look does not turn a light
// design into a dark one.

export type Palette = {
  /** The light ground, and light lettering on anything dark. */
  paper: string;
  /** Ordinary text. */
  ink: string;
  /** The metal: rules, ornaments, small capitals, buttons. */
  accent: string;
  /** The other colour — flowers, a second ornament. */
  accent2: string;
  /** Dark panels, envelopes, night. */
  deep: string;
};

export type ColorJob = 'paper' | 'ink' | 'accent' | 'accent2' | 'deep' | 'keep';

/**
 * How grey a dark colour must be to count as ink rather than as a dark panel.
 * Low on purpose: Zermatt's forest green is a muted colour and still the whole
 * character of that page, and at twice this it was treated as black.
 */
const INK_C = 0.022;

type Anchors = { paper: Lch; ink: Lch; accent: Lch; deep: Lch; second: Lch; night: boolean };

const HEX = /(?:#|%23)(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])/gi;
const RGB = /rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*/gi;

const styleText = (html: string): string =>
  [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

function literalToLch(value: string): Lch | null {
  const v = value.trim();
  const hex = parseHex(v);
  if (hex) return rgbToLch(hex.rgb);
  const m = /^rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)/i.exec(v);
  return m ? rgbToLch([+m[1]!, +m[2]!, +m[3]!]) : null;
}

/**
 * What this template's own ground, ink, metal and dark are.
 *
 * Read off the named colours at the top of its stylesheet, weighted by how often
 * each is used — the ivory behind forty rules is the paper, the one behind a
 * single ribbon is not.
 */
export function anchorsOf(html: string): Anchors {
  const css = styleText(html);
  const tokens = new Map<string, Lch>();
  for (const m of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)[;}]/g)) {
    const lch = literalToLch(m[2]!);
    if (lch && !tokens.has(m[1]!)) tokens.set(m[1]!, lch);
  }
  const uses = (name: string) => css.split(`var(${name}`).length - 1;
  const list = [...tokens].map(([name, lch]) => ({ lch, n: uses(name) })).filter((t) => t.n > 0);
  const best = (pick: (l: Lch) => boolean, fallback: Lch): Lch =>
    list.filter((t) => pick(t.lch)).sort((a, b) => b.n - a.n)[0]?.lch ?? fallback;

  // Is the page itself dark? Asked of the page, not of the palette: several
  // light designs own more dark colours than light ones.
  const ground = /(?:^|[\s,}])(?:html|body)\s*(?:,\s*(?:html|body)\s*)?\{[^}]*?background(?:-color)?\s*:\s*([^;}]+)/i.exec(css)?.[1] ?? '';
  const named = /var\((--[\w-]+)/.exec(ground)?.[1];
  const groundLch = (named && tokens.get(named)) || literalToLch(/#[0-9a-f]{3,8}/i.exec(ground)?.[0] ?? '');
  const night = !!groundLch && groundLch.l < 0.45;

  // Not one `jobOf` would call paper: a pale champagne used everywhere is a
  // ground, however golden it is.
  const accent = best((l) => l.l > 0.5 && l.l < 0.88 && l.c >= (l.l >= 0.8 ? 0.085 : 0.055), { l: 0.68, c: 0.1, h: 80 });
  return {
    // The other colour on the page, or a neighbour of the accent if it has none.
    second: best((l) => l.l > 0.46 && l.l < 0.9 && l.c >= 0.03 && hueDistance(l.h, accent.h) >= 40, { l: 0.76, c: 0.05, h: accent.h - 50 }),
    paper: best((l) => l.l >= 0.86 && l.c < 0.09, { l: 0.96, c: 0.02, h: 85 }),
    ink: best((l) => l.l <= 0.45 && l.c < INK_C, { l: 0.27, c: 0.02, h: 60 }),
    accent,
    deep: night ? groundLch! : best((l) => l.l < 0.48 && l.c >= INK_C, { l: 0.32, c: 0.07, h: 30 }),
    night,
  };
}

/** A template's own five colours, for when no look has been chosen. */
export function ownPalette(html: string): Palette {
  const a = anchorsOf(html);
  return { paper: lchToHex(a.paper), ink: lchToHex(a.ink), accent: lchToHex(a.accent), accent2: lchToHex(a.second), deep: lchToHex(a.deep) };
}

export function jobOf({ l, c, h }: Lch, a: Anchors): ColorJob {
  // Plain white and plain black are light and shadow rather than colour: the
  // veil over a photograph, the glint on a seal, the shadow under a card.
  if (c < 0.006 && (l > 0.985 || l < 0.12)) return 'keep';
  if (l >= 0.8 && c < 0.085) {
    // A pale blush beside an ivory page is the flowers, not the paper.
    return c > 0.035 && hueDistance(h, a.paper.h) > 45 ? 'accent2' : 'paper';
  }
  if (l <= 0.46) return !a.night && c < INK_C ? 'ink' : 'deep';
  if (c < 0.03) return 'ink';
  return hueDistance(h, a.accent.h) < 40 ? 'accent' : 'accent2';
}

/** One colour, moved. Pure, and the only place the arithmetic exists. */
export function mapColor(from: Lch, a: Anchors, palette: Record<keyof Palette, Lch>): Lch {
  const job = jobOf(from, a);
  if (job === 'keep') return from;
  const to = palette[job];
  const ratio = (ref: Lch, lo: number, hi: number) => clamp(ref.c > 0.004 ? from.c / ref.c : 1, lo, hi);

  switch (job) {
    case 'paper':
      return {
        l: clamp(from.l + (to.l - a.paper.l) * 0.9, 0.8, 0.995),
        c: to.c * ratio(a.paper, 0.4, 2.4),
        h: to.h,
      };
    case 'ink':
      // Mid greys keep their own lightness: they are captions, and dragging
      // them to the ink would flatten the page into one weight of grey.
      return {
        l: from.l > 0.46 ? from.l : clamp(to.l + (from.l - a.ink.l) * 0.9, 0.13, 0.5),
        c: Math.min(to.c, 0.05),
        h: to.h,
      };
    case 'deep': {
      // A night design's ground is darker than any panel a look describes, and
      // the WHOLE page stands on it. Lifting it to the look's own lightness
      // turned midnight into a flat mid-blue with its captions lost in it, so at
      // night the look gives the hue and the design keeps its darkness.
      const base = a.night ? Math.min(to.l, a.deep.l + 0.05) : to.l;
      return {
        l: clamp(base + (from.l - a.deep.l) * (a.night ? 0.75 : 0.85), 0.08, a.night ? 0.42 : 0.5),
        c: Math.min(to.c * ratio(a.deep, 0.45, 1.35), a.night ? 0.075 : 0.2),
        h: to.h,
      };
    }
    default: {
      const ref = job === 'accent' ? a.accent : from;
      // The metal sets the small captions as well as the ornaments, on the paper
      // by day and on the dark at night — so a look may move it only a little in
      // the direction that would wash it out.
      const moved = from.l + (to.l - (job === 'accent' ? a.accent.l : 0.66)) * 0.6;
      return {
        l: a.night ? clamp(moved, Math.min(from.l, 0.74), 0.93) : clamp(moved, from.l - 0.07, Math.min(from.l + 0.035, 0.93)),
        c: to.c * ratio(ref, 0.35, 1.4),
        h: to.h,
      };
    }
  }
}

export type Recolor = (text: string) => string;

/**
 * A function that repaints any text taken from this template: its stylesheet,
 * its markup, its script. Alpha is carried through untouched, and the same
 * colour always lands on the same colour, wherever it was written.
 */
export function makeRecolor(html: string, palette: Palette): Recolor {
  const a = anchorsOf(html);
  const target = Object.fromEntries(
    Object.entries(palette).map(([k, v]) => [k, hexToLch(v)]),
  ) as Record<keyof Palette, Lch>;
  // An element's id can spell a colour ("#decade" cannot, "#fade" can). An id
  // must never be repainted: that is a selector that stops matching.
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!.toLowerCase()));
  const seen = new Map<string, Rgb>();
  const move = (rgb: Rgb): Rgb => {
    const key = rgb.join();
    let out = seen.get(key);
    if (!out) { out = lchToRgb(mapColor(rgbToLch(rgb), a, target)); seen.set(key, out); }
    return out;
  };

  return (text) => text
    .replace(HEX, (lit) => {
      const parsed = parseHex(lit);
      if (!parsed || ids.has(lit.replace(/^(#|%23)/, '').toLowerCase())) return lit;
      return rgbToHex(move(parsed.rgb)).replace('#', lit.startsWith('#') ? '#' : '%23') + parsed.alpha;
    })
    .replace(RGB, (lit, r: string, g: string, b: string) => {
      const out = move([+r, +g, +b]);
      const comma = lit.includes(',');
      return `${/^rgba/i.test(lit) ? 'rgba' : 'rgb'}(${out.join(comma ? ',' : ' ')}`;
    });
}
