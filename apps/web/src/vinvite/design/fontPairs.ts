// ── Type, as pairs rather than faces ─────────────────────────────────────────
// Choosing one typeface is easy; choosing two that belong together is the part
// people get wrong, so that is the part which is already done. A pair names a
// face for each job a template has.
//
// EVERY FACE HERE HAS CYRILLIC, and the scripts are only ones checked against
// Oʻ and gʻ (see templateFonts.test.ts). A face without Cyrillic does not fail:
// the Russian text quietly arrives in the system serif, which is a different
// design from the one that was picked.
//
// No extra-wide display faces either. A template sizes its names for a face of
// ordinary width, and in a wide one "Александр" runs off a phone.

export type FontJob = 'display' | 'body' | 'util' | 'script';

export type FontPair = {
  key: string;
  /** Shown to the user, e.g. "Playfair Display + Jost". */
  label: string;
  display: string;
  body: string;
  util: string;
  /** Null keeps handwriting out: those lines are set in the display face. */
  script: string | null;
  /** Google Fonts css2 `family=` fragments. */
  query: string[];
};

const F = {
  playfair: ['"Playfair Display",Georgia,serif', 'Playfair+Display:ital,wght@0,400..700;1,400..700'],
  cormorant: ['"Cormorant Garamond",Georgia,serif', 'Cormorant+Garamond:ital,wght@0,400..700;1,400..700'],
  prata: ['"Prata",Georgia,serif', 'Prata'],
  ebGaramond: ['"EB Garamond",Georgia,serif', 'EB+Garamond:ital,wght@0,400..700;1,400..700'],
  forum: ['"Forum",Georgia,serif', 'Forum'],
  yeseva: ['"Yeseva One",Georgia,serif', 'Yeseva+One'],
  oranienbaum: ['"Oranienbaum",Georgia,serif', 'Oranienbaum'],
  lora: ['"Lora",Georgia,serif', 'Lora:ital,wght@0,400..700;1,400..700'],
  spectral: ['"Spectral",Georgia,serif', 'Spectral:ital,wght@0,300;0,400;0,500;1,400'],
  tenor: ['"Tenor Sans","Segoe UI",sans-serif', 'Tenor+Sans'],
  jost: ['"Jost","Segoe UI",sans-serif', 'Jost:ital,wght@0,300..600;1,300..600'],
  montserrat: ['"Montserrat","Segoe UI",sans-serif', 'Montserrat:ital,wght@0,300..600;1,300..600'],
  raleway: ['"Raleway","Segoe UI",sans-serif', 'Raleway:ital,wght@0,300..600;1,300..600'],
  manrope: ['"Manrope","Segoe UI",sans-serif', 'Manrope:wght@300..700'],
  caveat: ['"Caveat",cursive', 'Caveat:wght@400..700'],
  marck: ['"Marck Script",cursive', 'Marck+Script'],
  badScript: ['"Bad Script",cursive', 'Bad+Script'],
} as const;
type Face = keyof typeof F;

function pair(key: string, label: string, display: Face, body: Face, util: Face, script: Face | null): FontPair {
  const faces = [...new Set([display, body, util, ...(script ? [script] : [])])];
  return {
    key, label,
    display: F[display][0], body: F[body][0], util: F[util][0], script: script && F[script][0],
    query: faces.map((f) => F[f][1]),
  };
}

export const FONT_PAIRS: FontPair[] = [
  pair('classic', 'Playfair Display + Jost', 'playfair', 'cormorant', 'jost', null),
  pair('letter', 'Cormorant + Marck Script', 'cormorant', 'ebGaramond', 'montserrat', 'marck'),
  pair('couture', 'Prata + Raleway', 'prata', 'spectral', 'raleway', null),
  pair('antique', 'Forum + EB Garamond', 'forum', 'ebGaramond', 'jost', null),
  pair('storybook', 'Yeseva One + Lora', 'yeseva', 'lora', 'manrope', 'caveat'),
  pair('gazette', 'Oranienbaum + Spectral', 'oranienbaum', 'spectral', 'jost', null),
  pair('gallery', 'Tenor Sans + Lora', 'tenor', 'lora', 'manrope', null),
  pair('modern', 'Manrope', 'manrope', 'manrope', 'manrope', null),
  pair('quiet', 'Cormorant + Raleway', 'cormorant', 'raleway', 'raleway', null),
  pair('diary', 'Lora + Bad Script', 'lora', 'lora', 'manrope', 'badScript'),
];

export const getFontPair = (key: string | undefined): FontPair | null =>
  FONT_PAIRS.find((p) => p.key === key) ?? null;

/** What a template uses one of its font variables for. Null leaves it alone. */
export function jobOfFontVar(name: string, siblings: string[]): FontJob | null {
  if (/arabic/.test(name)) return null;
  if (/script|hand/.test(name)) return 'script';
  if (/caps|util|sans|ui$/.test(name)) return 'util';
  if (/body|text/.test(name)) return 'body';
  // A serif beside a display face is the one that sets the paragraphs.
  if (/serif/.test(name)) return siblings.some((s) => /display/.test(s)) ? 'body' : 'display';
  if (/display|title|name|voice/.test(name)) return 'display';
  return null;
}

/** For the one template that names its faces in the rules themselves. */
const FAMILY_JOB: [RegExp, FontJob][] = [
  [/^['"]?(Great Vibes|Parisienne|Sacramento|Dancing Script)/i, 'script'],
  [/^['"]?(Montserrat|Jost|Karla|Inter)/i, 'util'],
  [/^['"]?(Cormorant|EB Garamond|Playfair|Marcellus)/i, 'body'],
];

/** The same stylesheet, set in another pair. */
export function refont(css: string, p: FontPair): string {
  const face = (job: FontJob) => (job === 'script' ? p.script ?? p.display : p[job]);
  const vars = [...css.matchAll(/(--[\w-]+)\s*:\s*[^;}]*\b(?:serif|cursive)\b[^;}]*/g)].map((m) => m[1]!);
  return css
    .replace(/(--[\w-]+)(\s*:\s*)([^;}]*\b(?:serif|cursive)\b[^;}]*)/g, (all, name: string, sep: string) => {
      const job = jobOfFontVar(name, vars);
      return job ? name + sep + face(job) : all;
    })
    .replace(/(font-family\s*:\s*)([^;}]*\b(?:serif|cursive)\b[^;}]*)/g, (all, prop: string, value: string) => {
      const job = FAMILY_JOB.find(([re]) => re.test(value.trim()))?.[1];
      return job ? prop + face(job) : all;
    });
}

/** Single faces for a line of one's own. Those with a hand in them come first. */
export const FACES: { key: string; label: string; stack: string; query: string }[] = ([
  ['marck', 'Marck Script'], ['badScript', 'Bad Script'], ['caveat', 'Caveat'], ['playfair', 'Playfair'], ['cormorant', 'Cormorant'],
  ['prata', 'Prata'], ['forum', 'Forum'], ['yeseva', 'Yeseva'], ['oranienbaum', 'Oranienbaum'], ['tenor', 'Tenor Sans'], ['montserrat', 'Montserrat'],
] as [Face, string][]).map(([key, label]) => ({ key, label, stack: F[key][0], query: F[key][1] }));

/** The stylesheet for the single faces some lines are set in, or null. */
export function facesHref(keys: (string | undefined)[]): string | null {
  const q = FACES.filter((f) => keys.includes(f.key)).map((f) => f.query);
  return q.length ? `https://fonts.googleapis.com/css2?family=${q.join('&family=')}&display=swap` : null;
}

export const fontHref = (p: FontPair): string =>
  `https://fonts.googleapis.com/css2?family=${p.query.join('&family=')}&display=swap`;
