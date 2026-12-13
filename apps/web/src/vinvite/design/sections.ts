import { getPhotoUrl } from '../../utils/photoUrl';
import { ADMIN_FONTS, type AdminLayer, type SectionBack, type SectionDesign } from '../templates/types';
import { clamp, lchToHex, lchToRgb, parseHex, rgbToLch, type Lch, type Rgb } from './color';
import { jobOfFontVar, type FontJob } from './fontPairs';
import { coverCss, openingCss } from './opening';
import { anchorsOf, jobOf } from './recolor';
import { stylesTexts, textsCss } from './textLooks';

// ── One section apart from the rest ──────────────────────────────────────────
// The order of the sections and the added ones are put on the page by the
// runtime. How a section LOOKS is all here, worked out as CSS before the page is
// sent: a guest's phone gets rules, not instructions.

type Anchors = ReturnType<typeof anchorsOf>;

const url = (path: string, origin: string): string => {
  const abs = path.startsWith('/uploads/') ? getPhotoUrl(path) ?? path : path.startsWith('/') ? origin + path : path;
  // It goes inside url("…") in a stylesheet. Anything that could close that
  // string has no business in an address.
  return abs.replace(/["\\\n\r()<>]/g, encodeURIComponent);
};

const hexOnly = (v: string): string | null => (/^#[0-9a-f]{6}$/i.test(v) ? v : null);

export const isDarkColour = (hex: string): boolean => rgbToLch(parseHex(hex)?.rgb ?? [255, 255, 255]).l < 0.6;

/** Is this ground dark? Null when there is none, so nothing is being decided. */
export function backIsDark(back: SectionBack | undefined): boolean | null {
  if (!back) return null;
  switch (back.kind) {
    case 'light': case 'soft': case 'gradient': return false;
    case 'dark': return true;
    case 'colour': return isDarkColour(back.colour);
    default: return !!back.dark;
  }
}

// ── The other side of a palette ──────────────────────────────────────────────

/**
 * A colour as it must be when its section changes sides.
 *
 * Paper and dark trade places, ink and light trade places, and the metal moves
 * just far enough to be seen on the new ground. Because EVERY colour in the
 * section goes through this, a button that was dark with pale letters becomes
 * pale with dark letters, and nothing inside has to be known about.
 */
export function mirror(from: Lch, a: Anchors, toDark: boolean): Lch {
  if (from.c < 0.006 && from.l > 0.985) return { l: a.deep.l + 0.05, c: a.deep.c * 0.8, h: a.deep.h };
  if (from.c < 0.006 && from.l < 0.12) return { l: 0.96, c: 0.012, h: a.paper.h };
  switch (jobOf(from, a)) {
    case 'paper': return { l: clamp(a.deep.l + (a.paper.l - from.l) * 0.5 + (toDark ? 0 : -0.02), 0.16, 0.42), c: a.deep.c * 0.85, h: a.deep.h };
    case 'ink': return { l: clamp(0.95 - Math.max(0, from.l - a.ink.l) * 0.6, 0.76, 0.96), c: 0.014, h: a.paper.h };
    case 'deep': return { l: clamp(0.94 - Math.abs(from.l - a.deep.l) * 0.5, 0.82, 0.96), c: Math.min(0.03, a.paper.c + 0.01), h: a.paper.h };
    default: return { ...from, l: toDark ? Math.max(from.l, 0.74) : Math.min(from.l, 0.58) };
  }
}

const LITERAL = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])|rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/gi;

function mirrorText(value: string, a: Anchors, toDark: boolean): string {
  return value.replace(LITERAL, (lit, r?: string, g?: string, b?: string, alpha?: string) => {
    const hex = r === undefined ? parseHex(lit) : null;
    const rgb = hex ? hex.rgb : ([+r!, +g!, +b!] as Rgb);
    const out = lchToRgb(mirror(rgbToLch(rgb), a, toDark));
    if (hex) return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}${hex.alpha}`;
    return alpha === undefined ? `rgb(${out.join(',')})` : `rgba(${out.join(',')},${alpha})`;
  });
}

type Rule = { at: string[]; selector: string; body: string };

/** A stylesheet as a flat list of rules, each knowing the @media it was in. */
export function rulesOf(css: string): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const walk = (text: string, at: string[]) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) return;
      // A stray statement (@import, @charset) ends at its own semicolon.
      const head = text.slice(i, open).split(';').pop()!.trim();
      let depth = 1;
      let j = open + 1;
      for (; j < text.length && depth > 0; j += 1) {
        const c = text[j];
        if (c === '"' || c === "'") { j += 1; while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1; }
        else if (c === '{') depth += 1;
        else if (c === '}') depth -= 1;
      }
      const body = text.slice(open + 1, j - 1);
      if (/^@(media|supports|layer)/i.test(head)) walk(body, [...at, head]);
      else if (!head.startsWith('@')) out.push({ at, selector: head, body });
      i = j;
    }
  };
  walk(src, []);
  return out;
}

/** Split at top-level commas: `:is(a, b)` is one selector. */
function selectors(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '(' || s[i] === '[') depth += 1;
    else if (s[i] === ')' || s[i] === ']') depth -= 1;
    else if (s[i] === ',' && depth === 0) { out.push(s.slice(from, i)); from = i + 1; }
  }
  return [...out, s.slice(from)].map((x) => x.trim()).filter(Boolean);
}

/** The same selector, only inside this section. */
function inside(id: string, selector: string): string[] {
  const m = /^([\s\S]*?)(::[\w-]+|:before|:after)?$/.exec(selector)!;
  const [, base = '', pseudo = ''] = m;
  if (!base.trim() || /::|^(html|body|:root)\b/.test(base.trim())) return [];
  return [`#${id} :is(${base})${pseudo}`, `#${id}:is(${base})${pseudo}`];
}

/** Every colour of a section, on the other side. */
export function flippedCss(id: string, css: string, a: Anchors, toDark: boolean): string {
  const out: string[] = [];
  for (const rule of rulesOf(css)) {
    const root = /^(:root|html)$/.test(rule.selector.trim());
    const decls = rule.body.split(';').map((d) => d.trim()).filter((d) => {
      const prop = d.slice(0, d.indexOf(':')).trim().toLowerCase();
      // A shadow is the absence of light on either side, and a picture's veil
      // belongs to the picture.
      if (!prop || /shadow|filter|mask|url\(/.test(d.toLowerCase())) return false;
      LITERAL.lastIndex = 0;
      return LITERAL.test(d);
    });
    if (!decls.length) continue;
    const body = decls.map((d) => mirrorText(d, a, toDark)).join(';');
    const sel = root ? [`#${id}`] : selectors(rule.selector).flatMap((s) => inside(id, s));
    if (!sel.length) continue;
    const text = `${sel.join(',')}{${body}}`;
    out.push(rule.at.reduceRight((inner, at) => `${at}{${inner}}`, text));
  }
  return out.join('');
}

// ── Grounds ──────────────────────────────────────────────────────────────────

const svg = (w: number, h: number, body: string): string =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`)}")`;

function pattern(kind: string, colour: string): string {
  const o = "fill-opacity='.22' stroke-opacity='.26'";
  switch (kind) {
    case 'lines': return svg(26, 26, `<path d='M0 26L26 0' stroke='${colour}' ${o}/>`);
    case 'grid': return svg(34, 34, `<path d='M34 0H0V34' fill='none' stroke='${colour}' ${o}/>`);
    case 'petals': return svg(76, 76, `<g fill='${colour}' ${o}><path d='M19 8c7 7 7 15 0 22c-7-7-7-15 0-22z'/><path d='M8 19c7-7 15-7 22 0c-7 7-15 7-22 0z'/><path d='M57 46c7 7 7 15 0 22c-7-7-7-15 0-22z'/><path d='M46 57c7-7 15-7 22 0c-7 7-15 7-22 0z'/></g>`);
    case 'stars': return svg(70, 70, `<g fill='${colour}' ${o}><path d='M16 7q1 8 9 9q-8 1-9 9q-1-8-9-9q8-1 9-9z'/><path d='M52 42q1 6 7 7q-6 1-7 7q-1-6-7-7q6-1 7-7z'/></g>`);
    default: return svg(22, 22, `<circle cx='4' cy='4' r='1.8' fill='${colour}' ${o}/><circle cx='15' cy='15' r='1.8' fill='${colour}' ${o}/>`);
  }
}

function backCss(back: SectionBack, a: Anchors, origin: string): string {
  const light = lchToHex(a.paper);
  const dark = lchToHex(a.deep);
  const accent = lchToHex(a.accent);
  const ground = backIsDark(back) ? dark : light;
  const veil = (hex: string, alpha: string) => `linear-gradient(${hex}${alpha},${hex}${alpha})`;
  switch (back.kind) {
    case 'light': return light;
    case 'dark': return dark;
    case 'soft': return lchToHex({ l: a.paper.l - 0.045, c: Math.min(0.036, a.paper.c + a.accent.c * 0.14), h: a.accent.h });
    case 'gradient': return `linear-gradient(180deg,${light},${lchToHex({ l: a.paper.l - 0.08, c: Math.min(0.065, a.paper.c + a.accent.c * 0.34), h: a.accent.h })})`;
    case 'colour': return hexOnly(back.colour) ?? light;
    case 'pattern': return `${pattern(back.pattern, accent)} ${ground}`;
    // The veil is what makes lettering on somebody's photograph readable, and it
    // is not optional for that reason.
    case 'photo': return back.url
      ? `${veil(ground, back.dark ? 'a8' : 'd1')},url("${url(back.url, origin)}") center/cover no-repeat ${ground}`
      : ground;
    case 'video': return ground;
    default: return light;
  }
}

// ── Edges ────────────────────────────────────────────────────────────────────

const EDGE_H = 44;
/** The shape is the part of the section that is KEPT; what it leaves out shows the section above. */
const EDGES: Record<string, { w: number; path: string; repeat: boolean }> = {
  wave: { w: 400, path: 'M0 22C70 0 130 0 200 22S330 44 400 22V44H0z', repeat: false },
  arch: { w: 400, path: 'M0 44Q200-40 400 44z', repeat: false },
  slant: { w: 400, path: 'M0 44L400 0V44z', repeat: false },
  torn: { w: 220, path: 'M0 24l14-9 11 7 17-13 13 11 19-6 15 10 18-14 12 9 21-8 16 12 14-10 19 7 13-8 18 12V44H0z', repeat: true },
  scallop: { w: 44, path: 'M0 44V22a22 22 0 0 1 44 0V44z', repeat: true },
};

function edgeCss(edge: string): string {
  const e = EDGES[edge];
  if (!e) return '';
  const shape = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${e.w} ${EDGE_H}' preserveAspectRatio='none'><path d='${e.path}'/></svg>`)}")`;
  // One pixel of overlap, or a hairline of the page shows through the seam.
  const mask = `${shape} 0 0/${e.repeat ? `${e.w}px` : '100%'} ${EDGE_H}px ${e.repeat ? 'repeat-x' : 'no-repeat'},linear-gradient(#000,#000) 0 ${EDGE_H - 1}px/100% 100% no-repeat`;
  return `margin-top:-${EDGE_H - 2}px !important;position:relative;z-index:1;-webkit-mask:${mask};mask:${mask};`;
}

/** Everything one section was given, as rules. */
export function sectionCss(id: string, d: SectionDesign, css: string, a: Anchors, origin: string): string {
  if (!/^[\w-]+$/.test(id)) return '';
  const own: string[] = [];
  let extra = '';
  if (d.back) {
    own.push(`background:${backCss(d.back, a, origin)} !important`);
    if (d.back.kind === 'video') own.push('isolation:isolate', 'position:relative', 'overflow:hidden');
  }
  if (d.space) own.push(`padding-block:${d.space === 'tight' ? 'clamp(34px,7vw,64px)' : 'clamp(104px,20vw,200px)'} !important`);
  if (d.align) {
    own.push(`text-align:${d.align} !important`);
    const text = `#${id} :is(h1,h2,h3,h4,p,figcaption,blockquote,[data-bind],[data-t]):not(button,button *,a[class],time,td,th)`;
    extra += `${text}{text-align:${d.align} !important}`;
    // A heading held in the middle by its margins is not moved by text-align.
    if (d.align !== 'center') {
      extra += `#${id} :is(h1,h2,h3,p):not(button *){margin-${d.align === 'left' ? 'left' : 'right'}:0 !important}`;
    }
  }
  if (d.frame) {
    own.push('position:relative');
    // The frame is an element of its own (the runtime adds it): half of these
    // sections already use both of their pseudo-elements.
    const metal = lchToHex(d.flip && d.back ? mirror(a.accent, a, !!backIsDark(d.back)) : a.accent);
    const line = `linear-gradient(${metal},${metal})`;
    const corner = (x: string, y: string) => `${line} ${x} ${y}/34px 1px no-repeat,${line} ${x} ${y}/1px 34px no-repeat`;
    extra += `#${id}>[data-va-frame]{position:absolute;inset:clamp(6px,2.4vw - 3px,26px);${d.edge ? `top:${EDGE_H + 14}px;` : ''}pointer-events:none;z-index:2;${{
      line: `border:1px solid ${metal}`,
      double: `border:1px solid ${metal};outline:1px solid ${metal};outline-offset:-7px`,
      corners: `background:${corner('0', '0')},${corner('100%', '0')},${corner('0', '100%')},${corner('100%', '100%')}`,
      arch: `border:1px solid ${metal};border-radius:999px 999px 0 0`,
    }[d.frame]}}`;
    if (d.frame === 'arch') own.push('padding-top:clamp(150px,40vw,260px) !important');
  }
  if (d.edge) extra += `#${id}{${edgeCss(d.edge)}}`;
  // Its own text colour as well as every rule's: a heading with no colour of its
  // own inherits the PAGE's, already worked out, and no rule here would touch it.
  const toDark = !!backIsDark(d.back);
  const flip = d.flip
    ? `${flippedCss(id, css, a, toDark)}#${id}{color:${toDark ? lchToHex(mirror(a.ink, a, true)) : lchToHex({ ...a.ink, l: Math.min(a.ink.l, 0.32) })}}`
    : '';
  // The flip first: where both speak, the ground that was chosen wins.
  return `${flip}${own.length ? `#${id}{${own.join(';')}}` : ''}${extra}`;
}

// ── What an added section is drawn with ──────────────────────────────────────

/** The template's face for a job, as it stands in the stylesheet now. */
function faceOf(css: string, job: FontJob): string {
  const vars = [...css.matchAll(/(--[\w-]+)\s*:\s*[^;}]*\b(?:serif|cursive)\b[^;}]*/g)].map((m) => m[1]!);
  const hit = vars.find((v) => jobOfFontVar(v, vars) === job) ?? (job === 'body' ? vars.find((v) => jobOfFontVar(v, vars) === 'util') : undefined);
  if (hit) return `var(${hit})`;
  // The one template that writes its faces into the rules.
  const named = [...css.matchAll(/font-family\s*:\s*([^;}]*\b(?:serif|cursive)\b[^;}]*)/g)].map((m) => m[1]!.trim());
  const like = job === 'display' ? /Great Vibes|Cormorant|Playfair|Display/i : /Cormorant|Garamond|Lora|Spectral/i;
  return named.find((f) => like.test(f)) ?? named[0] ?? ADMIN_FONTS[0]!.stack;
}

function addedCss(css: string, a: Anchors): string {
  const paper = lchToHex(a.night ? a.deep : a.paper);
  const ink = a.night ? lchToHex({ l: 0.94, c: 0.014, h: a.paper.h }) : lchToHex({ ...a.ink, l: Math.min(a.ink.l, 0.34) });
  const accent = lchToHex(a.night ? { ...a.accent, l: Math.max(a.accent.l, 0.74) } : a.accent);
  return `.va-sec{--va-paper:${paper};--va-ink:${ink};--va-accent:${accent};--va-display:${faceOf(css, 'display')};--va-body:${faceOf(css, 'body')};`
    + `position:relative;box-sizing:border-box;padding:clamp(64px,13vw,120px) clamp(24px,7vw,80px);background:var(--va-paper);color:var(--va-ink);text-align:center;font-family:var(--va-body);font-size:17px;line-height:1.7}`
    + `.va-sec *{box-sizing:border-box}`
    + `.va-in{max-width:760px;margin:0 auto;display:grid;gap:22px}`
    + `.va-sec h2{margin:0;font-family:var(--va-display);font-weight:400;font-size:clamp(29px,7.4vw,46px);line-height:1.16;letter-spacing:.005em;color:inherit;text-wrap:balance}`
    + `.va-sec p{margin:0;white-space:pre-line;color:inherit;opacity:.88}`
    + `.va-sec img{display:block;width:100%;height:auto;border-radius:3px}`
    + `.va-two{max-width:1040px;align-items:center}.va-two .va-text{display:grid;gap:18px}.va-two img{aspect-ratio:4/5;object-fit:cover}`
    + `@media(min-width:760px){.va-two{grid-template-columns:1fr 1fr;gap:56px;text-align:left}.va-two.is-right .va-pic{order:2}}`
    + `.va-sec blockquote{margin:0;font-family:var(--va-display);font-size:clamp(24px,6.2vw,38px);line-height:1.34;white-space:pre-line}.va-sec cite{font-style:normal;font-size:14px;letter-spacing:.14em;text-transform:uppercase;color:var(--va-accent)}`
    + `.va-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.va-grid img{aspect-ratio:1;object-fit:cover}.va-grid img:first-child:nth-last-child(odd){grid-column:1/-1;aspect-ratio:3/2}@media(min-width:760px){.va-gal{max-width:1040px}.va-grid{grid-template-columns:repeat(3,1fr)}.va-grid img:first-child:nth-last-child(odd){grid-column:auto;aspect-ratio:1}}`
    + `.va-sec video{display:block;width:100%;border-radius:3px;background:#000}`
    + `.va-btn{justify-self:center;display:inline-block;padding:15px 34px;border:1px solid var(--va-accent);border-radius:99px;color:var(--va-ink);text-decoration:none;font-size:15px;letter-spacing:.06em}`
    + `.va-orn{display:flex;align-items:center;justify-content:center;gap:18px;color:var(--va-accent)}.va-orn i{flex:0 1 120px;height:1px;background:currentColor;opacity:.6}.va-orn svg{width:26px;height:26px;flex:0 0 auto}.va-sec[data-kind=divider]{padding-block:clamp(34px,7vw,60px)}`
    + `.va-faq{display:grid;text-align:left}.va-faq details{border-top:1px solid color-mix(in srgb,var(--va-accent) 50%,transparent);padding:16px 2px}.va-faq details:last-child{border-bottom:1px solid color-mix(in srgb,var(--va-accent) 50%,transparent)}.va-faq summary{cursor:pointer;font-family:var(--va-display);font-size:20px;line-height:1.35}.va-faq p{padding-top:10px}`
    + `.va-wait .va-in{opacity:0;transform:translateY(24px)}.va-sec .va-in{transition:opacity .9s ease,transform .9s cubic-bezier(.16,1,.3,1)}`;
}

/** All of it, for one layer. `html` is the template already wearing its look. */
export function sectionsCss(html: string, layer: AdminLayer | undefined, origin: string): string {
  const designs = Object.entries(layer?.sections ?? {});
  const added = layer?.added ?? [];
  const opening = layer?.opening && layer.opening.kind !== 'none' ? layer.opening.kind : null;
  const texts = stylesTexts(layer);
  const extras = !!opening || texts || (layer?.elements ?? []).some((e) => e.col);
  if (!designs.length && !added.length && !extras) return '';
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const a = anchorsOf(html);
  // The look by name, for whatever is laid over the page: an extra set in "the
  // accent" follows the accent when the look is changed.
  const names = extras
    ? `:root{--lk-accent:${lchToHex(a.accent)};--lk-ink:${lchToHex(a.ink)};--lk-paper:${lchToHex(a.paper)};--lk-deep:${lchToHex(a.deep)};`
      + `--lk-accent2:${lchToHex(a.second)};--lk-display:${faceOf(css, 'display')};--lk-body:${faceOf(css, 'body')}}`
    : '';
  const base = names + (opening ? openingCss(a, opening) : '') + (added.length ? addedCss(css, a) : '');
  const isAdded = new Set(added.map((s) => s.id));
  // Last, so a line's own style wins over its section's.
  return base + designs.map(([id, d]) => {
    if (!isAdded.has(id)) return sectionCss(id, d, css, a, origin);
    // An added section is drawn from five values, so changing sides is three of
    // them rather than a second stylesheet.
    const dark = backIsDark(d.back);
    const swap = d.flip && dark !== null
      ? `#${id}{--va-ink:${dark ? lchToHex({ l: 0.95, c: 0.014, h: a.paper.h }) : lchToHex({ ...a.ink, l: 0.3 })};--va-accent:${lchToHex({ ...a.accent, l: dark ? Math.max(a.accent.l, 0.74) : Math.min(a.accent.l, 0.58) })}}`
      : '';
    return sectionCss(id, { ...d, flip: false }, css, a, origin) + swap;
  }).join('') + (texts ? textsCss(layer) : '');
}

/** The ground a replaced opening starts from; it has to be in the <head>. */
export const openingCover = (html: string, layer: AdminLayer | undefined): string =>
  (layer?.opening ? coverCss(anchorsOf(html), layer.opening.kind) : '');
