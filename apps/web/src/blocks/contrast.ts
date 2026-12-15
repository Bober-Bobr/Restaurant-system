// Contrast arithmetic for the block designer. Small on purpose: it ships with
// every published plaque and flyer, so it does not import the v-invite brand
// helpers (which drag the template metadata along).

const DARK = '#1a1a1a';
const LIGHT = '#f5f5f5';

/** `#rgb` or `#rrggbb` (case-insensitive, `#` optional) → channels, else null. */
export function parseHex(color: string | null | undefined): [number, number, number] | null {
  const raw = (color ?? '').trim().replace(/^#/, '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (!/^[a-f\d]{6}$/i.test(full)) return null;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** True for a colour the designer's colour fields accept: `#rgb` or `#rrggbb`. */
export function isHexColor(color: string | null | undefined): boolean {
  return /^#([a-f\d]{3}|[a-f\d]{6})$/i.test((color ?? '').trim());
}

/** `#abc` → `#aabbcc`; anything unreadable → null. What `<input type=color>` needs. */
export function toHex6(color: string | null | undefined): string | null {
  const c = parseHex(color);
  return c ? `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}` : null;
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio (1–21), or null when either colour is not a hex. */
export function contrastRatio(a: string | null | undefined, b: string | null | undefined): number | null {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return null;
  const [hi, lo] = [relLuminance(ca), relLuminance(cb)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Dark or light ink, whichever reads better on `ground`. */
export function inkFor(ground: string | null | undefined): string {
  const c = parseHex(ground);
  if (!c) return DARK;
  return (contrastRatio(DARK, ground) ?? 0) >= (contrastRatio(LIGHT, ground) ?? 0) ? DARK : LIGHT;
}

/**
 * `preferred` if it can be read on `ground`, otherwise dark or light ink.
 * 3:1 is the large-text floor: everything this guards is bold display type or a
 * button label, and a stricter bar would overrule brand colours that read fine.
 * A colour that cannot be measured (a CSS variable, a name) is trusted as given.
 */
export function legibleOn(ground: string | null | undefined, preferred: string | null | undefined, min = 3): string {
  if (!preferred) return inkFor(ground);
  const ratio = contrastRatio(preferred, ground);
  if (ratio === null) return preferred;
  return ratio >= min ? preferred : inkFor(ground);
}
