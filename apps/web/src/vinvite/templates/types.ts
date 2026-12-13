import type { Locale } from '../../utils/translate';
import type { ComponentType } from 'react';
import type { LookChoice } from '../design/looks';

// ── Rich (first-party) invitation templates ──────────────────────────────────
// A rich template is a self-contained animated design (HTML/CSS/JS authored by
// us) rendered inside a sandboxed iframe and driven entirely by a typed `config`
// object. Unlike the block designer, the whole design is fixed; the honoree only
// edits the config values through a form. This preserves advanced animations
// while keeping every editable field first-class and safe (the template's
// scripts run sandboxed, never on the v-invite.uz origin).

export const LOCALES: Locale[] = ['ru', 'uz', 'en'];

// A piece of text the honoree can enter per language. Missing languages fall
// back to the first non-empty value at render time.
export type LocalizedText = Partial<Record<Locale, string>>;

export function pickLocale(text: LocalizedText | undefined, lang: Locale): string {
  if (!text) return '';
  return text[lang] ?? text.ru ?? text.en ?? text.uz ?? '';
}

// ── Editor field schema ───────────────────────────────────────────────────────
// Each template exposes an ordered list of fields; the design editor renders one
// input per field and writes back into the config at `path` (dot notation).
export type FieldType =
  | 'localized-text' // one text input per active language
  | 'localized-textarea'
  | 'text' // language-neutral (phone, url, card number…)
  | 'datetime'
  | 'image'
  | 'audio'
  | 'gallery' // list of { image, caption (localized) }
  | 'schedule' // list of { time, label (localized) }
  | 'quotes' // list of { author, text (localized) } — wishes / testimonials
  | 'palette' // ordered list of colour swatches (hex strings)
  // Show/hide switch for a block. The value at `path` is the HIDDEN flag
  // (true = hidden), so an unset config means everything is visible.
  | 'toggle';

export type TemplateField = {
  key: string;
  // Where the value lives in the config object (dot path).
  path: string;
  type: FieldType;
  // Section grouping in the editor (e.g. 'hero', 'details', 'gifts').
  group: string;
  labelKey: string; // translate() key for the field label
  placeholder?: string;
};

export type TemplateFieldGroup = {
  key: string;
  labelKey: string;
  icon: string;
  // Element id of the page section this group edits. Opening the group scrolls
  // the editor preview there. Omit for groups with no single home on the page
  // (visibility switches, background music).
  section?: string;
};

// Localized gallery / schedule item shapes shared across templates.
export type GalleryItem = { image: string; caption: LocalizedText };
// `time` is printed verbatim by the templates, so it holds either a clock time
// ("19:00") or free text ("Spring 2018"). `mode` records which input the
// builder should show; it is advisory and absent on entries saved before it
// existed, where the editor infers the input from the value instead.
export type ScheduleItem = { time: string; label: LocalizedText; mode?: 'time' | 'text' };
export type QuoteItem = { author: string; text: LocalizedText };

// The shape persisted per project (in InviteProject.theme JSON). When
// `templateId` is present the project is a rich design; otherwise it's a
// block-based design and this is ignored.
export type RichDesignData = {
  templateId: string;
  // Languages the honoree chose to author (a subset/order of LOCALES).
  languages: Locale[];
  // Template-specific config (see each template's config.ts).
  config: Record<string, unknown>;
};

export type TemplateCategory = 'birthday' | 'wedding' | 'party' | 'corporate';

// Props the parent passes to a template's live React wrapper (the iframe host).
export type RichRendererProps = {
  html: string; // the template's raw HTML (with the __CONFIG__ hook)
  config: Record<string, unknown>;
  languages: Locale[];
  // Studio contact details rendered under the "developed by" credit. Global to
  // the platform and editable only by a SYSTEM_ADMIN — never per invitation.
  contacts?: { phone: string; telegram: string; instagram: string };
  // Guest-facing published mode enables the RSVP → server bridge.
  onRsvp?: (payload: RsvpPayload) => Promise<void>;
  // Editor mode: a border-radius/frame hint, and it disables RSVP persistence.
  interactive?: boolean;
  /**
   * Render the design as a STILL: no intro sequence, no reveal-on-scroll, no
   * film, nothing moving — the finished first screen, immediately.
   *
   * Implemented by telling the template it is running under
   * `prefers-reduced-motion: reduce` rather than by adding a second code path to
   * twelve templates. Every one of them already has a complete still mode for
   * that preference — it is the mode a guest who asks for no motion gets, and it
   * is the mode that skips the 6 MB opening film in favour of its poster frame,
   * which is also the cheapest thing to render. Reusing it means a still cover
   * cannot drift away from what the templates actually do.
   */
  still?: boolean;
  // Design+ editing: overlay elements become draggable inside the iframe and
  // report their new position here (percent within their anchor). `kf` is set
  // when a motion-path keyframe marker was dragged (index into element.path).
  adminEdit?: boolean;
  onAdminMove?: (id: string, x: number, y: number, kf?: number) => void;
  // Design+ editing: which overlay element the settings panel is showing.
  // Selection is made in the PREVIEW (that is where the elements are), so this
  // travels in, and a click inside the frame reports back out.
  adminSelected?: string | null;
  onAdminSelect?: (id: string | null) => void;
  // The editor: what was pressed, where it is as the page scrolls under the
  // toolbar, and which sections there are.
  onPick?: (pick: Pick | null) => void;
  onPickRect?: (rect: PickRect) => void;
  onSections?: (sections: SectionInfo[]) => void;
  /** A free element moved, resized or turned in the frame. */
  onElement?: (id: string, patch: Partial<AdminElement> | null) => void;
  /** What is in the middle of the screen: where a new extra should land. */
  onView?: (at: { section: string; y: number }) => void;
  /** Undo and redo pressed while the frame has the keyboard. */
  onKey?: (key: string, shift: boolean) => void;
  /** Counts up to clear the mark in the frame. */
  unpick?: number;
  /**
   * The editor's script (`editRuntime.ts`). Handed in rather than imported by
   * the renderer, so the page a guest opens does not carry it.
   */
  editRuntime?: string;
  /** The language shown, when the host has its own switch for it. */
  lang?: Locale;
  // Design+ editing: play motion-path animations in the editor preview
  // (paused by default so elements stay under the cursor while dragging).
  adminPlay?: boolean;
  // Editor: scroll the preview to this section id whenever it changes. The
  // runtime skips the template's intro so any section is reachable.
  focusSection?: string;
};

export type RsvpPayload = {
  name: string;
  attending: boolean;
  guests: number;
  dietary?: string;
  message?: string;
};

export type TemplateDefinition = {
  id: string;
  category: TemplateCategory;
  nameKey: string;
  // Emoji/label used on the template chooser card.
  cover: string;
  accent: string; // card accent color
  html: string;
  defaultConfig: Record<string, unknown>;
  fields: TemplateField[];
  groups: TemplateFieldGroup[];
  // The renderer component (all templates share RichRenderer; kept for future
  // per-template overrides).
  Renderer: ComponentType<RichRendererProps>;
  // Section element ids a system admin can anchor overlay elements to / restyle
  // (see AdminLayer). Order = page order.
  sectionIds?: string[];
  // CSS custom properties that carry the template's accent color — the Design+
  // "accent" picker overrides all of them, scoped to the chosen section.
  accentVars?: string[];
};

// ── Design+ (system-admin) overlay layer ─────────────────────────────────────
// Stored inside the project's rich config as `config.adminLayer`; rendered by
// the shared admin runtime injected into every template's iframe. Regular
// users never see the editing UI, but the layer renders for every visitor.

export type AdminElementAnim = 'none' | 'float' | 'pulse' | 'spin' | 'fade-in' | 'slide-up' | 'zoom';

// One stop on an element's motion path. Position is percent within the anchor
// (same space as the element's base x/y); rotate/scale/opacity are optional
// per-stop overrides. The element's own x/y/rotate act as keyframe №1.
export type AdminKeyframe = {
  x: number;
  y: number;
  rotate?: number;
  scale?: number;
  opacity?: number;
};

/**
 * A drawing, as the page needs it: shapes, never markup. It is saved with the
 * element, so a guest's phone is sent the one sticker that is used and not the
 * drawer it came from — and so nothing a user can send is ever read as HTML.
 */
export type DrawnPart = {
  d: string;
  /** Painted in the second colour instead of the first. */
  b?: 1;
  /** Drawn as a line this wide rather than filled. */
  s?: number;
  /** Opacity. */
  o?: number;
};
export type Drawing = { w: number; h: number; parts: DrawnPart[] };

/** The look's own colours, so an extra changes with it; or a hex of one's own. */
export const ROLE_COLOURS = ['accent', 'ink', 'paper', 'deep', 'accent2'] as const;
export const PHOTO_SHAPES = ['round', 'circle', 'arch', 'heart', 'polaroid'] as const;

export type AdminElement = {
  id: string;
  type: 'photo' | 'video' | 'text' | 'sticker';
  src: string;
  /**
   * Placed in a phone-wide column in the middle of the section instead of across
   * all of it. Everything the Add panel makes is; what Design+ made before it is
   * not, and stays where it was put.
   */
  col?: boolean;
  text?: LocalizedText;
  /** text: height of a letter, in hundredths of the column's width. */
  size?: number;
  /** text: 'display' | 'body' for the invitation's own, or a key of FACES. */
  font?: string;
  align?: 'left' | 'center' | 'right';
  colour?: string;
  colour2?: string;
  drawing?: Drawing;
  shape?: (typeof PHOTO_SHAPES)[number];
  // Section element id to anchor into, or 'fixed' for viewport-fixed.
  anchor: string;
  // Percent-based placement (center point) and width; ignored when `cover`.
  x?: number;
  y?: number;
  w?: number;
  rotate?: number;
  opacity?: number;
  radius?: number;
  z?: number;
  // Fill the whole anchored section (e.g. a video cover behind the hero).
  cover?: boolean;
  anim?: AdminElementAnim;
  animDur?: number;
  animDelay?: number;
  // Motion path: the element travels base → path[0] → path[1] → … with a CSS
  // keyframe animation generated by the admin runtime.
  path?: AdminKeyframe[];
  pathDur?: number; // seconds for a full pass (default 6)
  pathEase?: 'linear' | 'ease' | 'ease-in-out';
  pathMode?: 'loop' | 'alternate' | 'once';
};

// ── Faces Design+ may set on a section ───────────────────────────────────────
// A CURATED list, not a free text box, for two reasons that have both already
// cost a rewrite once.
//
// A template runs in a `srcdoc` iframe on an opaque origin and carries its own
// <link> to Google Fonts; `index.html`'s families do not reach it. A family
// named in CSS but never fetched does not fail — it silently falls back to the
// system serif, which looks approximately right to whoever picked it and wrong
// to everybody else. So a face is only offerable if we know how to FETCH it,
// which is what `query` is: the runtime builds one <link> from the faces a
// layer actually uses.
//
// And the scripts are only the ones checked against `Oʻ` and `gʻ` at display
// size (the HANDS_OK set in templateFonts.test.ts). Great Vibes is absent
// deliberately: it has U+02BB but draws it as a tick jammed against the next
// letter, so `Oʻtkirbek` reads as `Otkirbek` — most of a guest list in this
// product's home market.
export type AdminFont = {
  key: string;
  label: string;
  // The CSS stack, complete with its fallbacks.
  stack: string;
  // Google Fonts css2 `family=` fragment, already URL-shaped. Null for a face
  // every browser has, which needs no request.
  query: string | null;
};

export const ADMIN_FONTS: AdminFont[] = [
  { key: 'playfair', label: 'Playfair Display', stack: '"Playfair Display",Georgia,serif', query: 'Playfair+Display:wght@400;500;600;700' },
  { key: 'cormorant', label: 'Cormorant Garamond', stack: '"Cormorant Garamond","Iowan Old Style",Georgia,serif', query: 'Cormorant+Garamond:wght@300;400;500;600' },
  { key: 'marcellus', label: 'Marcellus', stack: '"Marcellus","Optima",Palatino,serif', query: 'Marcellus' },
  { key: 'italiana', label: 'Italiana', stack: '"Italiana","Didot","Bodoni MT",Georgia,serif', query: 'Italiana' },
  { key: 'garamond', label: 'EB Garamond', stack: '"EB Garamond","Iowan Old Style",Georgia,serif', query: 'EB+Garamond:wght@400;500;600' },
  { key: 'spectral', label: 'Spectral', stack: '"Spectral",Georgia,serif', query: 'Spectral:wght@300;400;500;600' },
  { key: 'amiri', label: 'Amiri', stack: '"Amiri","Palatino Linotype",Palatino,serif', query: 'Amiri:wght@400;700' },
  { key: 'jost', label: 'Jost', stack: '"Jost","Futura",-apple-system,"Segoe UI",sans-serif', query: 'Jost:wght@300;400;500;600' },
  { key: 'karla', label: 'Karla', stack: '"Karla",-apple-system,"Segoe UI",sans-serif', query: 'Karla:wght@300;400;500;600' },
  { key: 'parisienne', label: 'Parisienne', stack: '"Parisienne","Snell Roundhand",cursive', query: 'Parisienne' },
  { key: 'sacramento', label: 'Sacramento', stack: '"Sacramento","Snell Roundhand",cursive', query: 'Sacramento' },
  { key: 'dancing', label: 'Dancing Script', stack: '"Dancing Script","Snell Roundhand",cursive', query: 'Dancing+Script:wght@400;500;600' },
  { key: 'belle', label: 'La Belle Aurore', stack: '"La Belle Aurore",cursive', query: 'La+Belle+Aurore' },
  { key: 'caveat', label: 'Caveat', stack: '"Caveat",cursive', query: 'Caveat:wght@400;500;600' },
];

export type AdminSectionStyle = {
  section: string;
  background?: string;
  text?: string;
  // Explicit CSS custom-property overrides (the editor writes the template's
  // accentVars here so the runtime stays template-agnostic).
  vars?: Record<string, string>;
  // A key into ADMIN_FONTS — never a raw family name, so a saved layer can
  // never name a face nothing fetches. See the note above the table.
  font?: string;
  // Depth of the shadow the section's type casts, 0 (none) … 1. A number
  // rather than a CSS string: it is one slider, and a free-text shadow is a
  // way to paste something that does not parse into a published page.
  shadow?: number;
  // What colour that shadow is. Defaults to black; a light section set over a
  // dark photograph wants the opposite.
  shadowColor?: string;
};

// Full-page falling-particle overlay. `custom` draws an uploaded image; in
// `scroll` mode particles only fall while the guest scrolls the page.
export type AdminParticlePreset = 'none' | 'confetti' | 'snow' | 'hearts' | 'sparkles' | 'petals' | 'custom';

export type AdminParticles = {
  preset: AdminParticlePreset;
  src?: string; // particle image (preset === 'custom')
  count?: number; // 5..120, default 40
  size?: number; // base size px, default 14
  speed?: number; // fall speed multiplier 0.2..3, default 1
  mode?: 'always' | 'scroll';
  // Colour override; empty = the preset's own palette.
  color?: string;
};

// Trail following the guest's cursor/finger: preset shapes (same set as the
// falling particles) or a custom uploaded image.
export type AdminTrail = {
  preset: AdminParticlePreset;
  src?: string; // trail image (preset === 'custom')
  size?: number; // base size px, default 14
  density?: number; // particles emitted per move, 1..6, default 2
  // Colour override; empty = the preset's own palette.
  color?: string;
};

/** How one line of the template is drawn. Absent fields are the template's own. */
export type TextLook = {
  /** A role of the look ('accent', 'ink' …) or a #rrggbb of one's own. */
  colour?: string;
  /** A key of FACES, or 'display' / 'body' for the look's own two faces. */
  font?: string;
  /** A share of the template's own size. */
  size?: number;
  weight?: 'bold' | 'normal';
  italic?: boolean;
  upper?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Letter spacing, in em. */
  spacing?: number;
};

/** What the reader of the editor pressed on, as the frame reports it. */
export type Pick = {
  /** `text` is a config slot, `word` a fixed label, `photo` a picture. */
  kind: 'text' | 'word' | 'photo' | 'section' | 'added' | 'element';
  /** Slot name, label key, artwork file name, or section id. */
  id: string;
  /** For a picture the honoree's own form already has a field for. */
  path?: string;
  section?: string;
  /** What a label says right now — the template's own wording. */
  text?: string;
  rect: PickRect;
};
export type PickRect = { x: number; y: number; w: number; h: number };
/** A section as the frame sees it, with its own heading for a name. */
export type SectionInfo = {
  id: string; title: string; opt?: string; hidden: boolean;
  /** False for the first screen and the last: they are where they are. */
  movable: boolean;
  /** Light lettering on a dark ground, as the TEMPLATE draws it. */
  dark: boolean;
};

// ── One section, styled ──────────────────────────────────────────────────────
export const SECTION_ALIGN = ['left', 'center', 'right'] as const;
export const SECTION_SPACE = ['tight', 'airy'] as const;
export const SECTION_FRAME = ['line', 'double', 'corners', 'arch'] as const;
export const SECTION_EDGE = ['wave', 'arch', 'slant', 'torn', 'scallop'] as const;
export const SECTION_PATTERN = ['dots', 'lines', 'grid', 'petals', 'stars'] as const;

export type SectionBack =
  | { kind: 'light' | 'soft' | 'dark' | 'gradient' }
  | { kind: 'colour'; colour: string }
  | { kind: 'pattern'; pattern: (typeof SECTION_PATTERN)[number]; dark?: boolean }
  | { kind: 'photo'; url: string; dark?: boolean }
  | { kind: 'video'; url: string; dark?: boolean };

export type SectionDesign = {
  align?: (typeof SECTION_ALIGN)[number];
  space?: (typeof SECTION_SPACE)[number];
  frame?: (typeof SECTION_FRAME)[number];
  edge?: (typeof SECTION_EDGE)[number];
  back?: SectionBack;
  /**
   * Whether the new ground is the other side of the section's own — dark under
   * a section drawn light, or the reverse — so its lettering has to change
   * sides too. Decided in the editor, which can see the page, and saved,
   * because a guest's phone should not have to work it out.
   */
  flip?: boolean;
};

// ── Sections somebody added ──────────────────────────────────────────────────
export const ADDED_KINDS = ['text', 'photo', 'quote', 'gallery', 'video', 'button', 'divider', 'faq'] as const;
export type AddedKind = (typeof ADDED_KINDS)[number];
export type AddedSection = {
  /** Also the element id on the page, so it starts with "add-". */
  id: string;
  kind: AddedKind;
  title?: LocalizedText;
  text?: LocalizedText;
  /** Who said the quote; the words on the button. */
  label?: LocalizedText;
  url?: string;
  images?: string[];
  items?: { q: LocalizedText; a: LocalizedText }[];
  /** photo: which side the picture takes on a wide screen. */
  side?: 'left' | 'right';
  ornament?: 'line' | 'star' | 'heart' | 'leaf';
};

export const OPENINGS = ['none', 'envelope', 'curtain', 'doors', 'seal', 'fade'] as const;

// The design of one invitation, over and above its template. Every field is
// optional and an absent one changes nothing: an invitation saved before it
// existed must render exactly as it did.
export type AdminLayer = {
  // Colours, type and picture mood together — see design/looks.ts.
  look?: LookChoice;
  // Pictures put in place of the template's own, keyed by the artwork's file
  // name ("doors.jpg"). A path under our own site or an upload.
  art?: Record<string, string>;
  // Which part of a picture stays in view when its frame crops it, in percent.
  focus?: Record<string, { x: number; y: number }>;
  // 'off' opens on the still picture instead of the film.
  film?: 'off';
  // The template's fixed labels ("Programme", "Open"), reworded. Keyed by the
  // template's own data-t key; a language left out keeps the original.
  words?: Record<string, LocalizedText>;
  // The sections in the order they are read, added ones among them. Only those
  // that may move; one that is missing here stays beside its old neighbour, so
  // a section a template gains later is not lost.
  order?: string[];
  sections?: Record<string, SectionDesign>;
  added?: AddedSection[];
  /** How the invitation opens. Absent is the template's own way. */
  opening?: { kind: (typeof OPENINGS)[number]; text?: LocalizedText };
  /** 'calm' is the template's own quiet mode; 'lively' sets its pictures moving. */
  motion?: 'calm' | 'lively';
  elements?: AdminElement[];
  // One line of the template restyled, keyed by its mark and section — see
  // design/textLooks.ts.
  texts?: Record<string, TextLook>;
  styles?: AdminSectionStyle[];
  particles?: AdminParticles;
  trail?: AdminTrail;
  // Page-wide text size multiplier (1 = the template's own sizing). Every rich
  // template sizes its type in `rem` and none sets a root font-size, so the
  // runtime scales the root and the whole page follows proportionally. The
  // `vw` half of a `clamp()` deliberately does not scale — those are the
  // responsive caps that keep display type from overflowing narrow phones.
  textScale?: number;
};
