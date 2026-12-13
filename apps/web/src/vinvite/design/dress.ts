import { getPhotoUrl } from '../../utils/photoUrl';
import type { AdminLayer } from '../templates/types';
import { facesHref, fontHref, getFontPair, refont } from './fontPairs';
import type { LookChoice } from './looks';
import { makeRecolor } from './recolor';
import { openingCover, sectionsCss } from './sections';
import { textFonts } from './textLooks';

// ── Putting a look on a template ─────────────────────────────────────────────
// A template's document is dressed BEFORE it reaches the frame: its stylesheet,
// its drawings and its script are repainted as text, so a guest's phone gets a
// finished page and runs nothing extra to colour it.
//
// The editor needs one thing more — to change the look without reloading the
// frame and losing the reader's place. For that the parts which can change are
// marked as the document is built, and `dressPatch` sends only those.

const BLOCKS = /(<style[^>]*>)([\s\S]*?)(<\/style>)|<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g;
const PAINTED = /(\s)(fill|stroke|stop-color|flood-color|style)="([^"]*(?:#[0-9a-f]{3,8}|rgba?\()[^"]*)"/gi;

function painter(html: string, look: LookChoice | undefined) {
  const recolor = look?.palette ? makeRecolor(html, look.palette) : null;
  const pair = getFontPair(look?.fonts);
  return {
    pair,
    text: (s: string) => (recolor ? recolor(s) : s),
    css: (s: string) => {
      const set = pair ? refont(s, pair) : s;
      return recolor ? recolor(set) : set;
    },
  };
}

/**
 * Pictures the user has put in place of the template's own, by file name.
 *
 * Absolute, because the frame runs on an opaque origin: a path from our own
 * artwork library means this site, and an upload means the API's.
 */
export function artOf(layer: AdminLayer | undefined, origin: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, url] of Object.entries(layer?.art ?? {})) {
    if (typeof url !== 'string' || !url) continue;
    out[name] = url.startsWith('/uploads/') ? getPhotoUrl(url) ?? url : url.startsWith('/') ? origin + url : url;
  }
  return out;
}

/** The same for every other address in the layer: the frame can resolve none. */
export function absoluteLayer(layer: AdminLayer | undefined, origin: string): AdminLayer | undefined {
  if (!layer) return layer;
  const abs = (u: string): string => (u.startsWith('/uploads/') ? getPhotoUrl(u) ?? u : u.startsWith('/') ? origin + u : u);
  const out = { ...layer };
  if (layer.added) {
    out.added = layer.added.map((s) => ({
      ...s,
      ...(s.images ? { images: s.images.map(abs) } : {}),
      ...(s.url && s.kind === 'video' ? { url: abs(s.url) } : {}),
    }));
  }
  if (layer.sections) {
    out.sections = Object.fromEntries(Object.entries(layer.sections).map(([id, d]) => [
      id, d.back && 'url' in d.back ? { ...d, back: { ...d.back, url: abs(d.back.url) } } : d,
    ]));
  }
  if (layer.elements) out.elements = layer.elements.map((e) => ({ ...e, src: abs(e.src ?? '') }));
  return out;
}

/** The template's document, wearing the layer's look. */
export function dressHtml(html: string, layer: AdminLayer | undefined, edit: boolean, origin = ''): string {
  const look = layer?.look;
  const paint = painter(html, look);
  let n = 0;
  const parts: string[] = [];
  const markup = (s: string) => {
    if (!edit) return paint.text(s);
    // Marked first and painted after, piece by piece, so the original value is
    // never repainted along with the one on screen.
    let at = 0;
    let out = '';
    for (const m of s.matchAll(PAINTED)) {
      out += paint.text(s.slice(at, m.index!));
      out += `${m[1]}${m[2]}="${paint.text(m[3]!)}" data-lk-${m[2]}="${m[3]}"`;
      at = m.index! + m[0].length;
    }
    return out + paint.text(s.slice(at));
  };

  let at = 0;
  for (const m of html.matchAll(BLOCKS)) {
    parts.push(markup(html.slice(at, m.index!)));
    if (m[1]) {
      const open = edit ? m[1].replace('<style', `<style data-lk-css="${n}"`) : m[1];
      n += 1;
      parts.push(open + paint.css(m[2]!) + m[3]);
    } else parts.push(m[0].startsWith('<!--') ? m[0] : paint.text(m[0]));
    at = m.index! + m[0].length;
  }
  parts.push(markup(html.slice(at)));
  let out = parts.join('');

  // Read from the page as it now stands, so a section given "dark" is this
  // look's dark and not the template's.
  const sections = sectionsCss(out, layer, origin);
  if (sections || edit) out = out.replace('</body>', () => `<style id="__lkSections">${sections}</style></body>`);

  if (paint.pair) out = out.replace('</head>', `<link rel="stylesheet" id="__lkFonts" href="${fontHref(paint.pair)}"></head>`);
  const faces = facesHref([...(layer?.elements ?? []).map((e) => e.font), ...textFonts(layer)]);
  const cover = edit ? '' : openingCover(out, layer);
  if (faces || cover) out = out.replace('</head>', () => `${faces ? `<link rel="stylesheet" id="__lkFaces" href="${faces}">` : ''}${cover ? `<style>${cover}</style>` : ''}</head>`);
  // Every template that carries artwork resolves it in one small function, so
  // one line there makes every picture replaceable — posters, films and the
  // tall crop a phone is served included.
  out = out.replace(
    /function asset\(file\)\s*\{/,
    "$&var own=window.__ART__&&(window.__ART__[file]||window.__ART__[file.replace('-tall.','.')]);if(own)return own;",
  );
  // The opening poster is the one picture set outside that pass, and only once.
  // Given the same mark as the rest it is replaced, framed and picked like them.
  if (edit || layer?.art || layer?.focus) {
    out = out.replace(
      /if \(poster && !poster\.getAttribute\('src'\)\) poster\.setAttribute\('src', asset\('([^']+)'\)\);/,
      "if (poster) { poster.setAttribute('data-asset','$1'); var ps = asset('$1'); if (poster.getAttribute('src') !== ps) poster.setAttribute('src', ps); }",
    );
  }
  // "No film" removes the element; every template that has one already knows how
  // to open on the still when there is none.
  if (layer?.film === 'off') out = out.replace(/<video[^>]*id="film"[\s\S]*?<\/video>/, '');
  return out;
}

export type DressPatch = {
  css: string[];
  /** Original attribute value → the same value repainted. */
  paint: Record<string, string>;
  fonts: string | null;
  /** The rules of every section that was styled or added. */
  sections: string;
  /** The single faces some added lines are set in. */
  faces: string | null;
};

/** The same thing as a difference, for a frame that is already open. */
export function dressPatch(html: string, layer: AdminLayer | undefined, origin = ''): DressPatch {
  const p = painter(html, layer?.look);
  const css: string[] = [];
  let markup = '';
  let at = 0;
  for (const m of html.matchAll(BLOCKS)) {
    markup += html.slice(at, m.index!);
    if (m[1]) css.push(p.css(m[2]!));
    at = m.index! + m[0].length;
  }
  markup += html.slice(at);
  const paint: Record<string, string> = {};
  for (const m of markup.matchAll(PAINTED)) paint[m[3]!] = p.text(m[3]!);
  return {
    css, paint, fonts: p.pair ? fontHref(p.pair) : null,
    sections: sectionsCss(css.map((c) => `<style>${c}</style>`).join(''), layer, origin),
    faces: facesHref([...(layer?.elements ?? []).map((e) => e.font), ...textFonts(layer)]),
  };
}
