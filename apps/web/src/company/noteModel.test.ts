import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../../api/src/modules/companyNote/companyNote.schema';
import type { Note, SummaryRow } from '../services/companyNote.service';
import {
  blankForm, categoryTotals, dropAllDrafts, formOf, groupNotes, headline, inputOf, isBlank, isUnsent, MAX_NOTE_SUM,
  MAX_ITEMS, MAX_NOTE_USD_CENTS, monthTotals, newId, noteReachedServer, progress, readDraft, saveDraft, startNote, writeItem,
} from './noteModel';
import { changePct, rangeOf } from './overviewModel';
import { dayShort, STRINGS, SUGGESTED, translateCompany } from './strings';

const note = (over: Partial<Note> = {}): Note => ({
  id: 'n', kind: 'NOTE', title: '', body: '', entryDate: '2026-12-20', amountSum: 0, amountUsdCents: 0,
  checklist: [], categoryId: null, restaurantId: null, pinned: false, deletedAt: null, updatedAt: 'v1', ...over,
});

describe('the form and what is sent', () => {
  it('goes there and back unchanged', () => {
    const input = { ...note({ kind: 'EXPENSE', amountSum: 12_000_000, amountUsdCents: 1250 }) };
    expect(inputOf(formOf(input))).toMatchObject({ amountSum: 12_000_000, amountUsdCents: 1250 });
  });

  it('always sends what the server accepts, whatever was typed', () => {
    for (const [sumText, usdText] of [['', ''], ['12 000', '12,5'], ['99999999999999999', '9999999999999'], ['', '.']]) {
      const input = inputOf({ ...blankForm('EXPENSE', '2026-12-20'), sumText, usdText });
      expect(api.noteSchema.safeParse(input).success, `${sumText} / ${usdText}`).toBe(true);
    }
  });

  it('shares the server’s caps and id rule', () => {
    expect([MAX_NOTE_SUM, MAX_NOTE_USD_CENTS]).toEqual([api.MAX_NOTE_SUM, api.MAX_NOTE_USD_CENTS]);
    expect(api.noteIdSchema.safeParse({ id: newId() }).success).toBe(true);
  });

  it('does not count a kind or a date as content', () => {
    expect(isBlank(blankForm('INCOME', '2026-12-20'))).toBe(true);
    expect(isBlank({ ...blankForm('NOTE', '2026-12-20'), checklist: [{ id: 'a', text: ' ', done: false }] })).toBe(true);
    expect(isBlank({ ...blankForm('INCOME', '2026-12-20'), sumText: '5' })).toBe(false);
  });
});

describe('the list', () => {
  it('puts every note under exactly one heading, in the order it came', () => {
    const notes = [
      note({ id: 'p', pinned: true, entryDate: '2026-01-01' }), note({ id: 'f', entryDate: '2026-12-25' }),
      note({ id: 't' }), note({ id: 'y', entryDate: '2026-12-19' }), note({ id: 'd', entryDate: '2026-12-02' }),
      note({ id: 'o', entryDate: '2026-10-04' }),
    ];
    const groups = groupNotes(notes, '2026-12-20');
    expect(groups.map((one) => one.key)).toEqual(['pinned', 'ahead', 'today', 'yesterday', '2026-12', '2026-10']);
    expect(groups.flatMap((one) => one.notes.map((row) => row.id))).toEqual(['p', 'f', 't', 'y', 'd', 'o']);
  });

  it('knows yesterday across a year end', () => {
    expect(groupNotes([note({ entryDate: '2026-12-31' })], '2027-01-01')[0].key).toBe('yesterday');
  });

  it('counts what is written, not the empty line left at the end', () => {
    const item = (text: string, done = false) => ({ id: text, text, done });
    expect(progress([item('a', true), item('b'), item(' ')])).toBe('1/2');
    expect(progress([item('')])).toBeNull();
  });

  it('turns a line break in the checklist into the next item', () => {
    const items = [{ id: 'a', text: '', done: true }, { id: 'b', text: 'last', done: false }];
    const typed = writeItem(items, 0, 'Receipt');
    expect(typed).toEqual({ items: [{ id: 'a', text: 'Receipt', done: true }, items[1]], focusId: null });
    // A phone keyboard that types Enter as text: one empty line to write on.
    const entered = writeItem(items, 0, 'Receipt\n');
    expect(entered.items.map((one) => one.text)).toEqual(['Receipt', '', 'last']);
    expect(entered.focusId).toBe(entered.items[1].id);
    const pasted = writeItem(items, 0, 'one\r\n\r\ntwo\nthree');
    expect(pasted.items.map((one) => one.text)).toEqual(['one', 'two', 'three', 'last']);
  });

  it('never makes a checklist the server would refuse', () => {
    const { items } = writeItem([{ id: 'a', text: '', done: false }], 0, Array(400).fill('x'.repeat(900)).join('\n'));
    expect(items).toHaveLength(MAX_ITEMS);
    expect(api.noteSchema.safeParse(inputOf({ ...blankForm('NOTE', '2026-12-20'), checklist: items })).success).toBe(true);
  });

  it('names an untitled note by its first words', () => {
    expect(headline(note({ body: 'Call the bank\nmore' }))).toBe('Call the bank');
    expect(headline(note({ checklist: [{ id: 'a', text: 'Receipt', done: false }] }))).toBe('Receipt');
  });
});

describe('totals', () => {
  const rows: SummaryRow[] = [
    { month: '2026-12', kind: 'INCOME', categoryId: null, count: 1, sum: 100, usdCents: 0 },
    { month: '2026-12', kind: 'EXPENSE', categoryId: 'rent', count: 2, sum: 30, usdCents: 500 },
    { month: '2026-12', kind: 'EXPENSE', categoryId: 'tax', count: 1, sum: 50, usdCents: 0 },
    { month: '2026-11', kind: 'EXPENSE', categoryId: 'tax', count: 1, sum: 999, usdCents: 0 },
  ];
  it('keeps the two currencies and the months apart', () => {
    expect(monthTotals(rows, '2026-12')).toEqual({ income: { sum: 100, usdCents: 0 }, expense: { sum: 80, usdCents: 500 } });
    expect(categoryTotals(rows, '2026-12', 'EXPENSE').map((one) => one.categoryId)).toEqual(['tax', 'rent']);
  });
});

describe('text not yet sent', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    // `Object.keys(localStorage)` lists the stored keys in a browser; the stand-in must too.
    vi.stubGlobal('localStorage', new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => ({
        getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); },
        removeItem: (k: string) => { kept.delete(k); },
      } as Record<string, unknown>)[key as string],
      ownKeys: () => [...kept.keys()],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    }));
  });
  const form = { ...blankForm('NOTE', '2026-12-20'), title: 'typed offline' };

  it('comes back over the version it was typed on', () => {
    saveDraft('a', form, 'v1');
    expect(readDraft('a', 'v1')).toEqual(form);
    saveDraft('b', form, null);
    expect(readDraft('b', null)).toEqual(form);
  });

  it('does not overwrite what another device saved since', () => {
    saveDraft('a', form, 'v1');
    expect(readDraft('a', 'v2')).toBeNull();
  });

  it('is gone after signing out, and nothing else is', () => {
    saveDraft('a', form, null);
    localStorage.setItem('admin-store', 'x');
    dropAllDrafts();
    expect(readDraft('a', null)).toBeNull();
    expect(localStorage.getItem('admin-store')).toBe('x');
  });
});

describe('a note begun here', () => {
  it('skips the server only until its first save', () => {
    const id = startNote();
    expect(isUnsent(id)).toBe(true);
    noteReachedServer(id);
    expect(isUnsent(id)).toBe(false);
    // After a reload nothing is remembered, whatever the address still says.
    expect(isUnsent('a-note-from-before-the-reload')).toBe(false);
  });

  it('is not taken for unsaved on the word of the address alone', () => {
    const editor = readFileSync(new URL('./NoteEditor.tsx', import.meta.url), 'utf8');
    expect(editor).toContain('useState(() => isNew && isUnsent(id))');
  });
});

describe('the overview', () => {
  it('gives no percentage from zero or from a loss', () => {
    expect(changePct(5, 0)).toBeNull();
    expect(changePct(5, -10)).toBeNull();
    expect(changePct(150, 100)).toBe(50);
  });

  it('reads the dates asked for, both ends included', () => {
    expect(rangeOf(30, '', '', '2026-12-20')).toMatchObject({ days: 30, toKey: '2026-12-20' });
    expect(rangeOf(30, '', '', '2026-12-20').from.getDate()).toBe(21);
    expect(rangeOf(0, '2026-12-10', '2026-12-01', '2026-12-20')).toMatchObject({ fromKey: '2026-12-01', toKey: '2026-12-10', days: 10 });
    expect(rangeOf(0, '2026-12-10', '', '2026-12-20').days).toBe(30);
  });
});

describe('the words', () => {
  it('fill the same blanks in every language', () => {
    const blanks = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
    for (const [key, text] of Object.entries(STRINGS.en)) {
      for (const locale of ['ru', 'uz'] as const) {
        const other = STRINGS[locale][key as keyof typeof STRINGS.en];
        expect(other, `${locale} ${key}`).toBeTruthy();
        expect(blanks(other), `${locale} ${key}`).toEqual(blanks(text));
      }
    }
  });

  it('write a day the way each language does', () => {
    expect(dayShort('2026-05-03', 'ru', '2026')).toBe('3 мая');
    expect(dayShort('2026-12-20', 'uz', '2026')).toBe('20 dek');
    expect(dayShort('2025-12-20', 'en', '2026')).toBe('20 Dec 2025');
  });

  it('keep the whole suggestion list in all three', () => {
    for (const key of Object.values(SUGGESTED).flat()) expect(translateCompany(key, 'uz')).not.toBe(key);
  });
});
