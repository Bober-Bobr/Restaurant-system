import type { Locale } from '../../utils/translate';
import type { Sticker } from '../design/stickers';
import type { AdminElement, AdminLayer, LocalizedText } from '../templates/types';

// ── Extras: lines, stickers and pictures laid over a section ─────────────────
// Pure: a layer in, a layer out.

const t = (en: string, ru: string, uz: string): LocalizedText => ({ ru, uz, en });

export type LineKind = 'heading' | 'hand' | 'note';
export const LINES: Record<LineKind, { text: LocalizedText; font: string; size: number; colour: string }> = {
  heading: { text: t('We are waiting for you', 'Мы ждём вас', 'Sizni kutamiz'), font: 'display', size: 9, colour: 'ink' },
  hand: { text: t('with love', 'с любовью', 'muhabbat bilan'), font: 'marck', size: 8, colour: 'accent' },
  note: { text: t('A few words here', 'Несколько слов', 'Bir necha soz'), font: 'body', size: 4.4, colour: 'ink' },
};

export type Spot = { section: string; y: number };
const id = (random: () => number = Math.random): string => random().toString(36).slice(2, 9) || 'x1';

/** Beside the last one rather than on top of it, or the second seems not to have come. */
function free(layer: AdminLayer, at: Spot): { x: number; y: number } {
  const here = (layer.elements ?? []).filter((e) => e.col && e.anchor === at.section);
  let { y } = at;
  let x = 50;
  while (here.some((e) => Math.abs((e.x ?? 50) - x) < 3 && Math.abs((e.y ?? 50) - y) < 2)) { x += 6; y += 3; if (x > 80) break; }
  return { x, y: Math.max(4, Math.min(96, Math.round(y * 10) / 10)) };
}

const place = (layer: AdminLayer, at: Spot, rest: Partial<AdminElement> & Pick<AdminElement, 'type'>, random?: () => number): { layer: AdminLayer; id: string } => {
  const made: AdminElement = { id: id(random), src: '', anchor: at.section, col: true, rotate: 0, ...free(layer, at), ...rest };
  return { id: made.id, layer: { ...layer, elements: [...(layer.elements ?? []), made] } };
};

export const addLine = (layer: AdminLayer, at: Spot, kind: LineKind, random?: () => number) => {
  const { text, font, size, colour } = LINES[kind];
  return place(layer, at, { type: 'text', text: { ...text }, font, size, colour, align: 'center' }, random);
};
export const addSticker = (layer: AdminLayer, at: Spot, s: Sticker, random?: () => number) =>
  place(layer, at, { type: 'sticker', drawing: s.drawing, w: s.group === 'shapes' ? 34 : 26, colour: 'accent', colour2: 'accent2' }, random);
export const addPicture = (layer: AdminLayer, at: Spot, src: string, random?: () => number) =>
  place(layer, at, { type: 'photo', src, w: 46, shape: 'round' }, random);
export const addFilm = (layer: AdminLayer, at: Spot, src: string, random?: () => number) =>
  place(layer, at, { type: 'video', src, w: 70, shape: 'round' }, random);

export const patchExtra = (layer: AdminLayer, eid: string, patch: Partial<AdminElement>): AdminLayer =>
  ({ ...layer, elements: layer.elements?.map((e) => (e.id === eid ? { ...e, ...patch } : e)) });

export function dropExtra(layer: AdminLayer, eid: string): AdminLayer {
  const elements = (layer.elements ?? []).filter((e) => e.id !== eid);
  return { ...layer, elements: elements.length ? elements : undefined };
}

export function copyExtra(layer: AdminLayer, eid: string, random?: () => number): { layer: AdminLayer; id: string } | null {
  const from = layer.elements?.find((e) => e.id === eid);
  if (!from) return null;
  const made = { ...structuredClone(from), id: id(random), x: (from.x ?? 50) + 6, y: Math.min(96, (from.y ?? 50) + 3) };
  return { id: made.id, layer: { ...layer, elements: [...layer.elements!, made] } };
}

/** Over or under the others in the same section, whatever numbers they had. */
export function restack(layer: AdminLayer, eid: string, to: 'front' | 'back'): AdminLayer {
  const el = layer.elements?.find((e) => e.id === eid);
  if (!el) return layer;
  const others = layer.elements!.filter((e) => e.id !== eid && e.anchor === el.anchor && !e.cover).map((e) => e.z ?? 5);
  if (!others.length) return layer;
  return patchExtra(layer, eid, { z: to === 'front' ? Math.max(...others) + 1 : Math.max(1, Math.min(...others) - 1) });
}

/** The sample a line started as, while any language of it is still that sample. */
export const sampleOf = (text: LocalizedText | undefined): LocalizedText | undefined =>
  Object.values(LINES).find((l) => (['ru', 'uz', 'en'] as Locale[]).some((k) => text?.[k] && text[k] === l.text[k]))?.text;
