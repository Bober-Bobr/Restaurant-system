import type { Locale } from '../../utils/translate';
import { backIsDark } from '../design/sections';
import {
  type AddedKind, type AddedSection, type AdminLayer, type LocalizedText, type SectionBack, type SectionDesign, type SectionInfo,
} from '../templates/types';

// ── What can be done to the run of sections ──────────────────────────────────
// Pure: a layer in, a layer out. The editor draws the list, the page obeys it,
// and everything that can go quietly wrong between them is decided here.

/** The movable ones, in the order they stand. This is what `order` stores. */
export const movableIds = (sections: SectionInfo[]): string[] => sections.filter((s) => s.movable).map((s) => s.id);

export function moveTo(layer: AdminLayer, sections: SectionInfo[], id: string, to: number): AdminLayer {
  const ids = movableIds(sections);
  const from = ids.indexOf(id);
  const at = Math.max(0, Math.min(ids.length - 1, to));
  if (from < 0 || from === at) return layer;
  ids.splice(from, 1);
  ids.splice(at, 0, id);
  return { ...layer, order: ids };
}

export function styleSection(layer: AdminLayer, id: string, patch: Partial<SectionDesign>): AdminLayer {
  const next: SectionDesign = { ...layer.sections?.[id], ...patch };
  for (const k of Object.keys(next) as (keyof SectionDesign)[]) if (next[k] === undefined || next[k] === false) delete next[k];
  const sections = { ...layer.sections };
  if (Object.keys(next).length) sections[id] = next; else delete sections[id];
  return { ...layer, sections: Object.keys(sections).length ? sections : undefined };
}

/** A new ground, and whether the lettering has to change sides to be read on it. */
export function layGround(layer: AdminLayer, section: Pick<SectionInfo, 'id' | 'dark'>, back: SectionBack | undefined): AdminLayer {
  const dark = backIsDark(back);
  return styleSection(layer, section.id, { back, flip: dark !== null && dark !== section.dark });
}

// ── Added sections ───────────────────────────────────────────────────────────

const t = (en: string, ru: string, uz: string): LocalizedText => ({ ru, uz, en });

/** A new one arrives with something in it: an empty section cannot be judged, or even seen. */
export const SAMPLE: Record<AddedKind, Omit<AddedSection, 'id' | 'kind'>> = {
  text: {
    title: t('Dear guests', 'Дорогие гости', 'Aziz mehmonlar'),
    text: t('Write here anything that matters to you.', 'Напишите здесь всё, что для вас важно.', 'Bu yerga siz uchun muhim narsalarni yozing.'),
  },
  photo: {
    title: t('A few words', 'Несколько слов', 'Bir necha soz'),
    text: t('Tell the story of this photograph.', 'Расскажите историю этой фотографии.', 'Bu surat tarixini aytib bering.'),
    images: ['/paris/garden.jpg'], side: 'left',
  },
  quote: {
    text: t('Love is not looking at each other, it is looking in the same direction.', 'Любить — это не смотреть друг на друга, а смотреть в одном направлении.', 'Sevish bir-biriga emas, birga bir tomonga qarashdir.'),
    label: t('Antoine de Saint-Exupery', 'Антуан де Сент-Экзюпери', 'Antuan de Sent-Ekzyuperi'),
  },
  gallery: { title: t('Our photographs', 'Наши фотографии', 'Bizning suratlar'), images: ['/paris/street.jpg', '/paris/seine.jpg', '/paris/roses.jpg'] },
  video: { title: t('Watch our film', 'Посмотрите наше видео', 'Videomizni koring'), url: '' },
  button: { label: t('Write to us', 'Написать нам', 'Bizga yozing'), url: '' },
  divider: { ornament: 'star' },
  faq: {
    title: t('Good to know', 'Полезно знать', 'Bilib qoyish foydali'),
    items: [
      { q: t('May we bring children?', 'Можно ли прийти с детьми?', 'Bolalar bilan kelsa boladimi?'), a: t('Of course, we will be glad.', 'Конечно, мы будем рады.', 'Albatta, xursand bolamiz.') },
      { q: t('Is there parking?', 'Есть ли парковка?', 'Avtoturargoh bormi?'), a: t('Yes, beside the entrance.', 'Да, рядом со входом.', 'Ha, kirish yonida.') },
    ],
  },
};

const newId = (random: () => number = Math.random): string => `add-${random().toString(36).slice(2, 9) || 'x'}`;

/** Puts one in after `after`, or last among those that move. */
export function insertSection(layer: AdminLayer, sections: SectionInfo[], section: AddedSection, after: string | null): AdminLayer {
  const ids = movableIds(sections);
  // The first screen does not move, so "below it" is the top of those that do.
  const fixedFirst = after !== null && !ids.includes(after) && sections.findIndex((s) => s.id === after) <= sections.findIndex((s) => s.movable);
  const at = after !== null && ids.includes(after) ? ids.indexOf(after) + 1 : fixedFirst ? 0 : ids.length;
  ids.splice(at, 0, section.id);
  return { ...layer, added: [...(layer.added ?? []), section], order: ids };
}

export const makeSection = (kind: AddedKind, random?: () => number): AddedSection =>
  ({ id: newId(random), kind, ...structuredClone(SAMPLE[kind]) });

export function copySection(layer: AdminLayer, sections: SectionInfo[], id: string, random?: () => number): { layer: AdminLayer; id: string } | null {
  const from = layer.added?.find((s) => s.id === id);
  if (!from) return null;
  const copy = { ...structuredClone(from), id: newId(random) };
  const next = insertSection(layer, sections, copy, id);
  const look = layer.sections?.[id];
  return { id: copy.id, layer: look ? { ...next, sections: { ...next.sections, [copy.id]: structuredClone(look) } } : next };
}

export function dropSection(layer: AdminLayer, id: string): AdminLayer {
  const added = (layer.added ?? []).filter((s) => s.id !== id);
  const order = layer.order?.filter((x) => x !== id);
  const sections = { ...layer.sections };
  delete sections[id];
  return {
    ...layer,
    added: added.length ? added : undefined,
    order: order?.length ? order : undefined,
    sections: Object.keys(sections).length ? sections : undefined,
  };
}

export const editSection = (layer: AdminLayer, id: string, patch: Partial<AddedSection>): AdminLayer =>
  ({ ...layer, added: layer.added?.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

/**
 * One line of an added section, rewritten in one language.
 *
 * The sample comes in three, and the first real word in any of them ends it in
 * the others too. A guest reading Uzbek is then shown the Russian that was
 * written rather than "Write here anything that matters to you".
 */
export function write(now: LocalizedText | undefined, sample: LocalizedText | undefined, lang: Locale, value: string): LocalizedText {
  const out: LocalizedText = {};
  for (const [l, v] of Object.entries(now ?? {}) as [Locale, string][]) if (v && v !== sample?.[l]) out[l] = v;
  if (value) out[lang] = value; else delete out[lang];
  return out;
}

/** How many lines of one's own — sections, extras, the opening — are written elsewhere and not here. */
export function addedMissing(layer: AdminLayer, languages: Locale[], lang: Locale): number {
  const lines = [
    ...(layer.added ?? []).flatMap((s) => [s.title, s.text, s.label, ...(s.items ?? []).flatMap((i) => [i.q, i.a])]),
    ...(layer.elements ?? []).map((e) => e.text),
    layer.opening?.text,
  ];
  return lines.filter((x) => x && !x[lang]?.trim() && languages.some((l) => l !== lang && x[l]?.trim())).length;
}
