import { addMoney, ZERO_MONEY, type Money } from '../utils/ledgerMoney';
import { groupDigits, parseUsdToCents, parseWholeSum, usdInputValue } from '../utils/currency';
import type { ChecklistItem, Note, NoteInput, NoteKind, SummaryRow } from '../services/companyNote.service';

/** The rules behind the Notes screen, with nothing on screen in them. */

/** The server's own caps (companyNote.schema.ts); `noteModel.test.ts` compares them. */
export const MAX_NOTE_SUM = 1_000_000_000_000;
export const MAX_NOTE_USD_CENTS = 100_000_000_000;

/** The form: amounts as TYPED, because a half-typed figure is not yet a number. */
export type NoteForm = Omit<NoteInput, 'amountSum' | 'amountUsdCents'> & { sumText: string; usdText: string };

export const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** A fresh id. `randomUUID` exists on secure pages only; the fallback is for plain-http development. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Notes begun on this page that the server has not got yet.
 *
 * Kept in memory on purpose. The address also remembers "this is a new note",
 * but a browser keeps THAT through a reload and through Back and Forward, when
 * the note has long been saved: it then opened blank, and the first letter typed
 * would have replaced the whole text. Only an id in here may skip the server.
 */
const unsent = new Set<string>();
export function startNote(): string {
  const id = newId();
  unsent.add(id);
  return id;
}
export const isUnsent = (id: string) => unsent.has(id);
export const noteReachedServer = (id: string) => { unsent.delete(id); };

export const blankForm = (kind: NoteKind, today: string): NoteForm => ({
  kind, title: '', body: '', entryDate: today, sumText: '', usdText: '',
  checklist: [], categoryId: null, restaurantId: null, pinned: false,
});

export const formOf = (note: NoteInput): NoteForm => ({
  kind: note.kind, title: note.title, body: note.body, entryDate: note.entryDate,
  sumText: note.amountSum > 0 ? groupDigits(String(note.amountSum)) : '',
  usdText: note.amountUsdCents > 0 ? usdInputValue(note.amountUsdCents) : '',
  checklist: note.checklist, categoryId: note.categoryId, restaurantId: note.restaurantId, pinned: note.pinned,
});

export const inputOf = ({ sumText, usdText, ...rest }: NoteForm): NoteInput => ({
  ...rest,
  amountSum: Math.min(MAX_NOTE_SUM, parseWholeSum(sumText) ?? 0),
  amountUsdCents: Math.min(MAX_NOTE_USD_CENTS, parseUsdToCents(usdText) ?? 0),
});

/**
 * Nothing worth keeping yet. Opening a new note and leaving it must not litter
 * the list, so a blank one is never sent; its kind and date are not content.
 */
export function isBlank(form: NoteForm): boolean {
  return !form.title.trim() && !form.body.trim() && !form.sumText.trim() && !form.usdText.trim()
    && form.checklist.every((item) => !item.text.trim());
}

/** What the list calls a note with no title: its first words. */
export function headline(note: Pick<Note, 'title' | 'body' | 'checklist'>): string {
  return note.title.trim() || note.body.trim().split('\n')[0]
    || note.checklist.find((item) => item.text.trim())?.text.trim() || '';
}

export function progress(checklist: ChecklistItem[]): string | null {
  // The empty line Enter leaves behind is not a thing to do.
  const real = checklist.filter((item) => item.text.trim());
  return real.length === 0 ? null : `${real.filter((item) => item.done).length}/${real.length}`;
}

export const MAX_ITEMS = 200;
const MAX_ITEM_TEXT = 500;

/**
 * What typing or pasting into one line of the checklist makes of the list.
 *
 * A line break starts the next item: some phone keyboards type one instead of
 * reporting Enter, and a pasted list becomes a list. `focusId` is the new line
 * to write on, if there is one.
 */
export function writeItem(items: ChecklistItem[], index: number, value: string): { items: ChecklistItem[]; focusId: string | null } {
  const [first, ...rest] = value.split(/\r?\n/).map((line) => line.slice(0, MAX_ITEM_TEXT));
  const added = (rest.length > 1 ? rest.filter((line) => line.trim()) : rest)
    .slice(0, MAX_ITEMS - items.length)
    .map((text) => ({ id: newId(), text, done: false }));
  const changed = { ...items[index], text: first };
  return {
    items: [...items.slice(0, index), changed, ...added, ...items.slice(index + 1)],
    focusId: added[added.length - 1]?.id ?? null,
  };
}

export type NoteGroup = { key: 'pinned' | 'today' | 'yesterday' | 'ahead' | string; notes: Note[] };

/**
 * Pinned, then by date: ahead of today, today, yesterday, then month by month.
 * The server already sorted them; this only puts the headings in, so a note can
 * never land in two groups or in none.
 */
export function groupNotes(notes: Note[], today: string): NoteGroup[] {
  const [year, month, day] = today.split('-').map(Number);
  const yesterday = dayKey(new Date(year, month - 1, day - 1));
  const groups: NoteGroup[] = [];
  for (const note of notes) {
    const key = note.pinned ? 'pinned'
      : note.entryDate > today ? 'ahead'
      : note.entryDate === today ? 'today'
      : note.entryDate === yesterday ? 'yesterday'
      : note.entryDate.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.notes.push(note); else groups.push({ key, notes: [note] });
  }
  return groups;
}

const moneyOf = (row: SummaryRow): Money => ({ sum: row.sum, usdCents: row.usdCents });

/** One month's income and expenses, each a PAIR of currencies. */
export function monthTotals(rows: SummaryRow[], month: string): { income: Money; expense: Money } {
  const of = (kind: SummaryRow['kind']) => rows
    .filter((row) => row.month === month && row.kind === kind)
    .reduce((sum, row) => addMoney(sum, moneyOf(row)), ZERO_MONEY);
  return { income: of('INCOME'), expense: of('EXPENSE') };
}

/** One month's categories for one kind, biggest first: by so'm, then by dollars. */
export function categoryTotals(rows: SummaryRow[], month: string, kind: SummaryRow['kind']) {
  return rows
    .filter((row) => row.month === month && row.kind === kind)
    .map((row) => ({ categoryId: row.categoryId, count: row.count, money: moneyOf(row) }))
    .sort((a, b) => b.money.sum - a.money.sum || b.money.usdCents - a.money.usdCents);
}

// ── Unsent text, kept on the device ─────────────────────────────────────────
// Written on every change and removed once the server confirms, so a dropped
// connection or a closed tab does not lose what was typed.

const DRAFT_PREFIX = 'co-note:';
type Draft = { form: NoteForm; base: string | null };

/** `base` is the version the text was typed over; null for a note never saved. */
export function saveDraft(id: string, form: NoteForm, base: string | null): void {
  try { localStorage.setItem(DRAFT_PREFIX + id, JSON.stringify({ form, base } satisfies Draft)); } catch { /* storage refused */ }
}

/**
 * The unsent text for a note, only if it was typed over the version the server
 * still has. Otherwise the note has moved on, on another device, and putting old
 * text over it would undo that.
 */
export function readDraft(id: string, serverVersion: string | null): NoteForm | null {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_PREFIX + id) ?? 'null') as Draft | null;
    return draft?.form && draft.base === serverVersion ? draft.form : null;
  } catch { return null; }
}

export function dropDraft(id: string): void {
  try { localStorage.removeItem(DRAFT_PREFIX + id); } catch { /* storage refused */ }
}

/** On sign-out: the next person at this device must not find them. */
export function dropAllDrafts(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(DRAFT_PREFIX)) localStorage.removeItem(key);
  } catch { /* storage refused */ }
}
