// ── Colour, as the eye measures it ───────────────────────────────────────────
// Everything that moves a template from one palette to another works in OKLCH:
// lightness, colourfulness, hue. Equal steps of its lightness LOOK equal, which
// is the property the whole feature leans on — a recoloured page keeps the
// distances between its own colours, so what was readable stays readable.

export type Lch = { l: number; c: number; h: number };

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export type Rgb = [number, number, number]; // 0…255

export function parseHex(hex: string): { rgb: Rgb; alpha: string } | null {
  const raw = hex.replace(/^(#|%23)/, '');
  if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(raw)) return null;
  const full = raw.length <= 4 ? [...raw].map((c) => c + c).join('') : raw;
  return {
    rgb: [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb,
    alpha: full.slice(6),
  };
}

export function rgbToLch([r, g, b]: Rgb): Lch {
  const [R, G, B] = [r, g, b].map((v) => toLinear(v / 255)) as Rgb;
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(A, Bb),
    h: ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360,
  };
}

function lchToLinear({ l, c, h }: Lch): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

/**
 * Back to a colour a screen can show.
 *
 * Out of gamut, it is the COLOURFULNESS that gives way, never the lightness.
 * Clipping the channels instead is the obvious way to write this and shifts
 * both — a dark green asked to be more vivid comes back lighter, and the type
 * standing on it loses the contrast that was measured for it.
 */
export function lchToRgb(lch: Lch): Rgb {
  let { c } = lch;
  for (let i = 0; i < 24; i += 1) {
    const lin = lchToLinear({ ...lch, c });
    if (lin.every((v) => v >= -0.0005 && v <= 1.0005)) break;
    c *= 0.9;
  }
  return lchToLinear({ ...lch, c })
    .map((v) => Math.round(Math.max(0, Math.min(1, toGamma(Math.max(0, v)))) * 255)) as Rgb;
}

export const rgbToHex = (rgb: Rgb): string =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

export const hexToLch = (hex: string): Lch => rgbToLch(parseHex(hex)?.rgb ?? [128, 128, 128]);
export const lchToHex = (lch: Lch): string => rgbToHex(lchToRgb(lch));

export const hueDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
