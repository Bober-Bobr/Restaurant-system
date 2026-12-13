import type { Locale } from '../../utils/translate';
import { LOCALES, type LocalizedText, type RichDesignData, type TemplateDefinition, type TemplateField } from '../templates/types';
import { getPath } from '../templates/utils';

// ── Three languages, one at a time ───────────────────────────────────────────
// The editor shows one language and says what the others still need. The danger
// it is guarding against is not an empty line — guests are shown another
// language for that — but a SAMPLE one: a couple who typed their names in
// Russian and never opened the Uzbek tab would send half their guests an
// invitation to the wedding of Antuan and Kamil.

export const isLocalized = (f: TemplateField): boolean =>
  f.type === 'localized-text' || f.type === 'localized-textarea';

export const asText = (v: unknown): LocalizedText =>
  (v && typeof v === 'object' && !Array.isArray(v) ? (v as LocalizedText) : {});

const at = (text: LocalizedText, lang: Locale): string => (text[lang] ?? '').trim();

/** Fields somebody has rewritten in one language and not yet in this one. */
export function missingIn(template: TemplateDefinition, design: RichDesignData, lang: Locale): TemplateField[] {
  return template.fields.filter((f) => {
    if (!isLocalized(f)) return false;
    const now = asText(getPath(design.config, f.path));
    const sample = asText(getPath(template.defaultConfig, f.path));
    const rewritten = design.languages.some((l) => l !== lang && at(now, l) !== at(sample, l) && at(now, l) !== '');
    return rewritten && (at(now, lang) === '' || at(now, lang) === at(sample, lang));
  });
}

// ── Names across alphabets ───────────────────────────────────────────────────
// A name is not translated, it is spelled. Азиз is Aziz, and asking a couple to
// type themselves three times is asking them to do arithmetic for us.

const TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '',
  ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'oʻ', қ: 'q', ғ: 'gʻ', ҳ: 'h',
};
// Longest first: "sh" must be read before "s".
const TO_CYRILLIC: [string, string][] = [
  ['oʻ', 'ў'], ["o'", 'ў'], ['gʻ', 'ғ'], ["g'", 'ғ'], ['yo', 'ё'], ['yu', 'ю'], ['ya', 'я'], ['ch', 'ч'], ['sh', 'ш'],
  ['a', 'а'], ['b', 'б'], ['v', 'в'], ['g', 'г'], ['d', 'д'], ['e', 'е'], ['j', 'ж'], ['z', 'з'], ['i', 'и'], ['y', 'й'],
  ['k', 'к'], ['l', 'л'], ['m', 'м'], ['n', 'н'], ['o', 'о'], ['p', 'п'], ['r', 'р'], ['s', 'с'], ['t', 'т'], ['u', 'у'],
  ['f', 'ф'], ['x', 'х'], ['h', 'х'], ['q', 'к'], ['w', 'в'], ['c', 'к'],
];

const likeCase = (source: string, out: string): string =>
  (source !== source.toLowerCase() && out ? out[0]!.toUpperCase() + out.slice(1) : out);

export function spellName(name: string, to: Locale): string {
  const cyrillic = /[а-яёўқғҳ]/i.test(name);
  if (to === 'ru' ? cyrillic : !cyrillic) return name;
  if (to !== 'ru') return [...name].map((ch) => likeCase(ch, TO_LATIN[ch.toLowerCase()] ?? ch)).join('');
  let out = '';
  for (let i = 0; i < name.length;) {
    const rest = name.slice(i).toLowerCase().replace(/[ʼ’‘]/g, "'");
    // A word that OPENS with e says it as э: Elyor is Элёр, not Елёр.
    const opens = i === 0 || /[\s-]/.test(name[i - 1]!);
    const hit = opens && rest.startsWith('e') ? (['e', 'э'] as const) : TO_CYRILLIC.find(([lat]) => rest.startsWith(lat));
    if (!hit) { out += name[i]; i += 1; continue; }
    out += likeCase(name[i]!, hit[1]);
    i += hit[0].length;
  }
  return out;
}

/** One name, in every language the invitation speaks. */
export function nameInAll(name: string, typedIn: Locale, languages: Locale[]): LocalizedText {
  const out: LocalizedText = {};
  for (const l of LOCALES) if (languages.includes(l)) out[l] = l === typedIn ? name : spellName(name, l);
  return out;
}

/** "Азиз", "Малика" → aziz-malika: an address has to be in Latin letters. */
export const linkFrom = (names: string[]): string =>
  names.map((n) => spellName(n, 'en').toLowerCase().replace(/[ʻʼ'’`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).filter(Boolean).join('-').slice(0, 63);
