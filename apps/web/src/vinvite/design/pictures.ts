import { getPhotoUrl } from '../../utils/photoUrl';
import type { AdminLayer } from '../templates/types';
import { getPath } from '../templates/utils';
import library from './artLibrary.json';

// ── The pictures a template hangs ────────────────────────────────────────────
// Read out of the template, like its text slots, so every picture is listed and
// none has to be registered anywhere.

export type ArtItem = { template: string; name: string; url: string; thumb: string };
export const ART_LIBRARY = library as ArtItem[];

export type Picture = {
  /** The artwork's file name — what the saved design keys a replacement by. */
  name: string;
  /** Set when the honoree's form has its own field for this picture. */
  path?: string;
  thumb?: string;
  /** The still the opening film starts from. */
  poster?: boolean;
};

export function picturesOf(templateId: string, html: string): { pictures: Picture[]; film: boolean } {
  const found = new Map<string, Picture>();
  const add = (name: string, path?: string) => {
    if (/-tall\.jpg$/.test(name) || found.has(name)) return;
    found.set(name, { name, path, thumb: ART_LIBRARY.find((a) => a.template === templateId && a.name === name)?.thumb });
  };
  // The opening poster first: it is the first thing on the page.
  const poster = /poster\.setAttribute\('src', asset\('([^']+)'\)\)/.exec(html)?.[1];
  if (poster) { add(poster); found.get(poster)!.poster = true; }
  for (const m of html.matchAll(/<img\b[^>]*>/g)) {
    const name = /data-asset="([^"]+)"/.exec(m[0])?.[1];
    if (!name) continue;
    add(name, /data-photo="([^"]+)"/.exec(m[0])?.[1]);
    if (/id="heroPoster"/.test(m[0])) found.get(name)!.poster = true;
  }
  return { pictures: [...found.values()], film: /<video[^>]*id="film"/.test(html) };
}

/**
 * Every picture of a template replaced at once by another template's.
 *
 * Changing them one by one is eleven decisions, and eleven pictures chosen one
 * by one rarely belong together. Taken as a set they do: they were drawn as one.
 * The other set's opening picture goes to the opening; the rest are dealt in
 * order, again from the top if there are fewer of them.
 */
export function artSet(pictures: Picture[], from: string): Record<string, string> {
  const set = ART_LIBRARY.filter((a) => a.template === from);
  if (!set.length) return {};
  const opening = set.find((a) => OPENINGS[from] === a.name) ?? set[0]!;
  const rest = set.filter((a) => a !== opening);
  const out: Record<string, string> = {};
  let i = 0;
  for (const p of pictures) {
    if (p.poster) out[p.name] = opening.url;
    else { out[p.name] = (rest[i % rest.length] ?? opening).url; i += 1; }
  }
  return out;
}

/** The picture of each set that can stand behind two names on a first screen. */
const OPENINGS: Record<string, string> = {
  'wedding-burgundy-roses': 'hall.jpg', 'wedding-chateau': 'gates.jpg', 'wedding-dolcevita': 'cliff.jpg',
  'wedding-golden-key': 'orangery.jpg', 'wedding-paris': 'doors.jpg', 'wedding-samarkand': 'lantern.jpg',
  'wedding-stillvatn': 'dew.jpg', 'wedding-zermatt': 'poster.jpg',
};
export const ART_SETS = [...new Set(ART_LIBRARY.map((a) => a.template))];

/** What hangs there now: the user's choice, or the template's own preview. */
export function pictureNow(p: Picture, config: Record<string, unknown>, layer: AdminLayer): { src: string | undefined; changed: boolean } {
  const own = p.path ? getPath(config, p.path) : undefined;
  const chosen = (typeof own === 'string' && own) || layer.art?.[p.name];
  if (!chosen) return { src: p.thumb, changed: false };
  return { src: ART_LIBRARY.find((a) => a.url === chosen)?.thumb ?? getPhotoUrl(chosen) ?? chosen, changed: true };
}
