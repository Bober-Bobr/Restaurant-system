import type { AdminLayer, Pick, TextLook } from '../templates/types';
import { FACES } from './fontPairs';

// ── The look of one line of the invitation ───────────────────────────────────
// A line pressed in the editor is named by what the template marks it with —
// the field behind it (data-bind / data-name) or its fixed label (data-t) — and
// by the section it stands in. Language changes rewrite the words and keep the
// marks, so a style written against the mark survives them, and a template that
// rebuilds a list on every change cannot shake it off either.
//
// Everything here ends up in a stylesheet, so a key is read back through a
// pattern that admits nothing a selector could be broken out of, and a colour
// is a role or a plain hex.

const MARK = { bind: 'data-bind', name: 'data-name', t: 'data-t' } as const;
type Mark = keyof typeof MARK;
const SAFE_ID = /^[A-Za-z][\w-]{0,80}$/;
const SAFE_VALUE = /^[\w.:-]{1,120}$/;
const KEY = /^([A-Za-z][\w-]{0,80})?\|(bind|name|t)=([\w.:-]{1,120})$/;

export const TEXT_SIZE = { min: 0.5, max: 2.2 } as const;
export const TEXT_SPACING = { min: -0.05, max: 0.5 } as const;

/** The key a pressed line's style is saved under, or null for what is not a line. */
export function textKey(pick: Pick | null): string | null {
  if (!pick || (pick.kind !== 'text' && pick.kind !== 'word')) return null;
  let mark: Mark = 't';
  let value = pick.id;
  if (pick.kind === 'text') {
    if (value.startsWith('name:')) { mark = 'name'; value = value.slice(5); } else mark = 'bind';
  }
  const section = pick.section && SAFE_ID.test(pick.section) ? pick.section : '';
  if (!SAFE_VALUE.test(value)) return null;
  return `${section}|${mark}=${value}`;
}

/** The selector a key stands for, or null when it is not one of ours. */
export function textSelector(key: string): string | null {
  const m = KEY.exec(key);
  if (!m) return null;
  const own = `[${MARK[m[2] as Mark]}="${m[3]}"]`;
  return m[1] ? `#${m[1]} ${own}` : own;
}

const STACK = Object.fromEntries(FACES.map((f) => [f.key, f.stack]));
const ROLE = /^(accent|ink|paper|deep|accent2)$/;
const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, lo: number, hi: number): number | null =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

export function colourOf(v: string | undefined): string | null {
  if (!v) return null;
  if (HEX.test(v)) return v;
  return ROLE.test(v) ? `var(--lk-${v})` : null;
}

export function fontOf(v: string | undefined): string | null {
  if (!v) return null;
  if (v === 'display') return 'var(--lk-display)';
  if (v === 'body') return 'var(--lk-body)';
  return STACK[v] ?? null;
}

/** Does this layer style any line? Decides whether the look's names are written. */
export const stylesTexts = (layer: AdminLayer | undefined): boolean =>
  Object.values(layer?.texts ?? {}).some((t) => !isPlain(t));

/** Nothing set: the line is the template's own. */
export function isPlain(t: TextLook | undefined): boolean {
  if (!t) return true;
  return !t.colour && !t.font && t.size == null && t.weight == null && t.italic == null
    && t.upper == null && t.align == null && t.spacing == null;
}

/** The rules for every styled line. */
export function textsCss(layer: AdminLayer | undefined): string {
  let out = '';
  for (const [key, t] of Object.entries(layer?.texts ?? {})) {
    const sel = textSelector(key);
    if (!sel || isPlain(t)) continue;
    // What the words are drawn in reaches the letters a template sets one by one.
    const deep: string[] = [];
    const own: string[] = [];
    const colour = colourOf(t.colour);
    if (colour) {
      // A heading painted with a clipped gradient has a transparent fill; the
      // fill is what has to change, or the colour "works" and nothing shows.
      deep.push(`color:${colour}!important`, `-webkit-text-fill-color:${colour}!important`);
    }
    const font = fontOf(t.font);
    if (font) deep.push(`font-family:${font}!important`);
    if (t.weight === 'bold') deep.push('font-weight:700!important');
    else if (t.weight === 'normal') deep.push('font-weight:400!important');
    if (t.italic === true) deep.push('font-style:italic!important');
    else if (t.italic === false) deep.push('font-style:normal!important');
    if (t.upper === true) deep.push('text-transform:uppercase!important');
    else if (t.upper === false) deep.push('text-transform:none!important');
    const spacing = num(t.spacing, TEXT_SPACING.min, TEXT_SPACING.max);
    if (spacing != null) deep.push(`letter-spacing:${Math.round(spacing * 1000) / 1000}em!important`);
    // The template sizes its type in clamp()s; a share of that size is a zoom of
    // the line, which keeps every one of its responsive steps.
    const size = num(t.size, TEXT_SIZE.min, TEXT_SIZE.max);
    if (size != null && size !== 1) own.push(`zoom:${Math.round(size * 100) / 100}`);
    if (t.align) {
      const a = t.align === 'left' ? 'left' : t.align === 'right' ? 'right' : 'center';
      own.push(`text-align:${a}!important`);
    }
    if (deep.length) out += `${sel},${sel} *{${deep.join(';')}}`;
    if (own.length) out += `${sel}{${own.join(';')}}`;
  }
  return out;
}

/** Write one change into a line's style; an emptied style leaves no trace. */
export function patchText(layer: AdminLayer, key: string, patch: Partial<TextLook> | null): AdminLayer {
  const texts = { ...layer.texts };
  const next: TextLook = patch ? { ...texts[key], ...patch } : {};
  for (const k of Object.keys(next) as (keyof TextLook)[]) if (next[k] === undefined) delete next[k];
  if (isPlain(next)) delete texts[key]; else texts[key] = next;
  return { ...layer, texts: Object.keys(texts).length ? texts : undefined };
}

/** The faces the styled lines need fetched. */
export const textFonts = (layer: AdminLayer | undefined): (string | undefined)[] =>
  Object.values(layer?.texts ?? {}).map((t) => t.font);
