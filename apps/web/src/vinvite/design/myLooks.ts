import type { AdminElement, AdminLayer, SectionDesign } from '../templates/types';
import { ownPalette, type Palette } from './recolor';

// ── My looks ─────────────────────────────────────────────────────────────────
// The design of one invitation, kept to be put on another. Pure.
//
// The one rule: a look carries the DESIGN and never the CONTENT. Whatever was
// written, and every photo of one's own, stays with the invitation it was made
// for — otherwise trying a look on would put one couple's faces and words into
// another couple's invitation, or take the second couple's away.

/** What is stored, in the `theme` of an InviteTemplate row. */
export type SavedLook = {
  kind: 'look';
  templateId: string;
  /** As it stood on the page, the template's own colours included, so that the
   *  look keeps its colours on a template that has others. */
  palette: Palette;
  layer: AdminLayer;
};

/** Our own artwork is part of the design; anything uploaded is somebody's photo. */
const isOwn = (url: string | undefined): boolean => !!url && !/^\/(?!\/|uploads\/)/.test(url);
const ownBack = (d: SectionDesign | undefined): boolean => !!d?.back && 'url' in d.back && isOwn(d.back.url);
const isAdded = (id: string | undefined): boolean => !!id && id.startsWith('add-');
const isDecor = (e: AdminElement): boolean => e.type === 'sticker' && !isAdded(e.anchor);

function pick<T>(from: Record<string, T> | undefined, keep: (key: string, value: T) => boolean): Record<string, T> {
  return Object.fromEntries(Object.entries(from ?? {}).filter(([k, v]) => keep(k, v)));
}
/** Nothing that is empty is kept: an empty list would count as a changed design. */
const tidy = (layer: AdminLayer): AdminLayer =>
  Object.fromEntries(Object.entries(layer).filter(([, v]) => v !== undefined && !(typeof v === 'object' && Object.keys(v).length === 0))) as AdminLayer;

/** The sections a template is written with, from top to bottom. */
const naturalOrder = (html: string): string[] =>
  [...html.matchAll(/<(?:section|header|footer)\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]!);

export function takeLook(layer: AdminLayer, template: { id: string; html: string }): SavedLook {
  const own = pick(layer.art, (_, url) => isOwn(url));
  const sections: Record<string, SectionDesign> = {};
  for (const [id, d] of Object.entries(layer.sections ?? {})) {
    if (isAdded(id)) continue;
    const { back, flip, ...rest } = d;
    sections[id] = ownBack(d) ? rest : { ...rest, ...(back ? { back } : {}), ...(flip ? { flip } : {}) };
  }
  return {
    kind: 'look',
    templateId: template.id,
    palette: layer.look?.palette ?? ownPalette(template.html),
    layer: structuredClone(tidy({
      look: layer.look,
      textScale: layer.textScale,
      opening: layer.opening && { kind: layer.opening.kind },
      motion: layer.motion,
      particles: layer.particles,
      trail: layer.trail,
      art: pick(layer.art, (_, url) => !isOwn(url)),
      focus: pick(layer.focus, (name) => !(name in own)),
      // Switched off because of a photo that stays behind, it would leave the
      // other invitation with neither the photo nor the film.
      film: Object.keys(own).length ? undefined : layer.film,
      order: layer.order?.filter((id) => !isAdded(id)),
      sections: pick(sections, (_, d) => Object.keys(d).length > 0),
      styles: layer.styles?.filter((s) => !isAdded(s.section)),
      elements: layer.elements?.filter(isDecor),
      texts: layer.texts,
    })),
  };
}

/** Sections in the look's order, with the added ones still under their neighbours. */
function mergeOrder(now: AdminLayer, wanted: string[] | undefined, html: string): string[] | undefined {
  if (!now.added?.length || !now.order) return wanted;
  const out = wanted ?? naturalOrder(html).filter((id) => now.order!.includes(id));
  const list = [...out];
  now.order.forEach((id, i) => {
    if (!isAdded(id)) return;
    const above = i ? list.indexOf(now.order![i - 1]!) : -1;
    list.splice(i && above < 0 ? list.length : above + 1, 0, id);
  });
  return list;
}

/** The invitation wearing the look: its design replaced, everything of its own left on. */
export function putOnLook(now: AdminLayer, saved: Pick<SavedLook, 'templateId' | 'palette' | 'layer'>, template: { id: string; html: string }): AdminLayer {
  const from = structuredClone(saved.layer);
  const page: AdminLayer = {
    ...now,
    look: from.look,
    textScale: from.textScale,
    opening: from.opening && { ...from.opening, ...(now.opening?.text ? { text: now.opening.text } : {}) },
    motion: from.motion,
    particles: from.particles,
    trail: from.trail,
  };
  // Sections, artwork and stickers are placed on one template's own page. On
  // another they would land on nothing, or on the wrong thing.
  if (saved.templateId !== template.id) return tidy({ ...page, look: { ...from.look, palette: saved.palette } });

  const photos = pick(now.art, (_, url) => isOwn(url));
  const sections: Record<string, SectionDesign> = { ...from.sections };
  for (const [id, d] of Object.entries(now.sections ?? {})) {
    if (isAdded(id)) sections[id] = d;
    else if (ownBack(d)) sections[id] = { ...sections[id], back: d.back, flip: d.flip };
  }
  return tidy({
    ...page,
    art: { ...from.art, ...photos },
    focus: { ...pick(from.focus, (name) => !(name in photos)), ...pick(now.focus, (name) => name in photos) },
    film: from.film ?? (Object.keys(photos).length ? now.film : undefined),
    order: mergeOrder(now, from.order, template.html),
    sections,
    styles: [...(from.styles ?? []), ...(now.styles ?? []).filter((s) => isAdded(s.section))],
    elements: [...(now.elements ?? []).filter((e) => !isDecor(e)), ...(from.elements ?? [])],
    // A line's style is the design of that line; the words in it stay.
    texts: from.texts,
  });
}

/** Back to the template as it came, with every word still there. Photos go: that is asked for by name. */
export function takeOffDesign(now: AdminLayer, template: { id: string; html: string }): AdminLayer {
  const sections = pick(now.sections, (id) => isAdded(id));
  return putOnLook({ ...now, art: undefined, focus: undefined, film: undefined, sections }, { templateId: template.id, palette: ownPalette(template.html), layer: {} }, template);
}

/** Read back from the server, where the column is free-form and older rows hold something else. */
export function readLook(theme: unknown): SavedLook | null {
  const t = theme as Partial<SavedLook> | null;
  if (!t || t.kind !== 'look' || typeof t.templateId !== 'string' || !t.layer || typeof t.layer !== 'object') return null;
  const p = t.palette as Record<string, unknown> | undefined;
  if (!p || !['paper', 'ink', 'accent', 'accent2', 'deep'].every((k) => /^#[0-9a-f]{6}$/i.test(String(p[k])))) return null;
  return t as SavedLook;
}

/** The database gives an object's keys back in an order of its own. */
const plain = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(plain)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, plain(x)]))
      : v;
export const isWearing = (now: AdminLayer, saved: SavedLook, template: { id: string; html: string }): boolean =>
  JSON.stringify(plain(tidy(now))) === JSON.stringify(plain(putOnLook(now, saved, template)));
