import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RICH_TEMPLATES } from '../templates';
import { ADMIN_RUNTIME } from '../templates/adminRuntime';
import { EDIT_RUNTIME } from '../templates/editRuntime';
import { UZ_DATES } from '../templates/uzDates';
import { setPath } from '../templates/utils';
import type { RichDesignData } from '../templates/types';
import { FOLD_MS, record, redo, startHistory, undo } from './history';
import { linkFrom, missingIn, nameInAll, spellName } from './languages';
import { nameFields, whereFields } from './QuickStart';
import { editorStrings } from './strings';

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');

describe('undo', () => {
  it('folds a run of typing into one step, and nothing else', () => {
    let h = startHistory('');
    h = record(h, 'A', 'name', 1000);
    h = record(h, 'Az', 'name', 1200);
    h = record(h, 'Aziz', 'name', 1500);
    expect(h.past).toEqual(['']);
    h = record(h, 'Aziz!', 'name', 1500 + FOLD_MS + 1);
    expect(h.past).toEqual(['', 'Aziz']);
    h = record(h, 'red', 'colour', 2600);
    expect(undo(h).now).toBe('Aziz!');
  });

  it('never folds two separate presses', () => {
    let h = startHistory(0);
    h = record(h, 1, null, 10);
    h = record(h, 2, null, 20);
    expect(undo(undo(h)).now).toBe(0);
  });

  it('goes back, forward, and forgets the future after a new change', () => {
    let h = record(record(startHistory(0), 1, null, 1), 2, null, 2);
    h = undo(h);
    expect(redo(h).now).toBe(2);
    h = record(h, 9, null, 3);
    expect(redo(h)).toBe(h);
    expect(undo(startHistory(0)).now).toBe(0);
  });

  it('a step after an undo is not folded into the step before it', () => {
    let h = record(startHistory('a'), 'ab', 't', 100);
    h = undo(h);
    h = record(h, 'ac', 't', 200);
    expect(undo(h).now).toBe('a');
  });
});

describe('languages', () => {
  const t = RICH_TEMPLATES.find((x) => x.id === 'wedding-paris')!;
  const design = (config: Record<string, unknown>): RichDesignData => ({ templateId: t.id, languages: ['ru', 'uz'], config });

  it('says nothing about an untouched template', () => {
    expect(missingIn(t, design(t.defaultConfig), 'uz')).toEqual([]);
  });

  it('notices a sample name left in another language', () => {
    const groom = { ...(t.defaultConfig as { couple: { groom: object } }).couple.groom, ru: 'Азиз' };
    const d = design(setPath(structuredClone(t.defaultConfig), 'couple.groom', groom));
    expect(missingIn(t, d, 'uz').map((f) => f.key)).toEqual(['groom']);
    expect(missingIn(t, d, 'ru')).toEqual([]);
    const done = design(setPath(d.config, 'couple.groom', { ...groom, uz: 'Aziz' }));
    expect(missingIn(t, done, 'uz')).toEqual([]);
  });

  it('spells names across alphabets', () => {
    expect(spellName('Азиз', 'uz')).toBe('Aziz');
    expect(spellName('Шахноза', 'uz')).toBe('Shaxnoza');
    expect(spellName('Ўткир', 'uz')).toBe('Oʻtkir');
    expect(spellName('Dilnoza', 'ru')).toBe('Дилноза');
    expect(spellName('Sherzod', 'ru')).toBe('Шерзод');
    expect(spellName('Elyor', 'ru')).toBe('Элёр');
    expect(spellName('Gʻayrat', 'ru')).toBe('Ғайрат');
    expect(spellName('Азиз', 'ru')).toBe('Азиз');
    expect(nameInAll('Elyor', 'uz', ['ru', 'uz'])).toEqual({ ru: 'Элёр', uz: 'Elyor' });
  });
});

describe('the first minute', () => {
  it('suggests a link from the names, in Latin letters', () => {
    expect(linkFrom(['Азиз', 'Малика'])).toBe('aziz-malika');
    expect(linkFrom(['Oʻtkir', 'Gulnora Karimova'])).toBe('otkir-gulnora-karimova');
  });

  it.each(RICH_TEMPLATES.map((t) => [t.id, t] as const))('%s asks who and when', (_id, t) => {
    const who = nameFields(t.fields);
    expect(who.length).toBeGreaterThan(0);
    expect(who.length).toBeLessThanOrEqual(2);
    expect(whereFields(t.fields)[0]?.type).toBe('datetime');
  });
});

describe('the editor is kept out of the page a guest opens', () => {
  it('is handed in, never imported, by the renderer', () => {
    const renderer = read('../templates/RichRenderer.tsx');
    expect(renderer).not.toMatch(/import[^;]*from '\.\/editRuntime'/);
    expect(renderer).not.toContain('EDIT_RUNTIME');
    for (const f of ['../InviteSiteView.tsx', '../PublicVInvitePage.tsx']) expect(read(f)).not.toMatch(/editor\/|editRuntime/);
    // Nor the two dozen looks, for the sake of one table of filters.
    expect(read('../templates/adminRuntime.ts')).toContain("from '../design/tones'");
    expect(read('../design/dress.ts')).not.toMatch(/import \{[^}]*\} from '\.\/looks'/);
  });

  it('asks for the editor by a name the guest page never defines', () => {
    expect(ADMIN_RUNTIME).toContain('(EDIT && window.__VA_EDIT) || null');
    expect(ADMIN_RUNTIME).not.toContain('pointerdown');
    expect(EDIT_RUNTIME).toContain('window.__VA_EDIT = {');
  });

  it.each([['adminRuntime', ADMIN_RUNTIME], ['editRuntime', EDIT_RUNTIME], ['uzDates', UZ_DATES]])('%s parses', (_n, src) => {
    expect(() => new Function(src)).not.toThrow();
  });
});

describe('Uzbek dates', () => {
  // What Chrome does: no month names, so a number with an M in front of it.
  const inChrome = (locale: string, opts: Record<string, string>, iso: string): string => {
    class Fake {
      constructor(private l: string, private o: Record<string, string> = {}) {}
      format(d: Date) { return this.l.startsWith('uz') && this.o.month === 'long' ? `2027 M06 ${d.getDate()}` : new Intl.DateTimeFormat(this.l, this.o).format(d); }
    }
    const intl = { DateTimeFormat: Fake as unknown };
    new Function('window', 'Intl', UZ_DATES)({ Intl: intl }, intl);
    const F = intl.DateTimeFormat as new (l: string, o: object) => { format: (d: Date) => string };
    return new F(locale, opts).format(new Date(iso));
  };
  it('are written in words', () => {
    const d = '2027-06-12T18:00:00';
    expect(inChrome('uz-Latn-UZ', { day: 'numeric', month: 'long', year: 'numeric' }, d)).toBe('12-iyun, 2027');
    expect(inChrome('uz-Latn-UZ', { weekday: 'long', day: 'numeric', month: 'long' }, d)).toBe('shanba, 12-iyun');
    expect(inChrome('uz-Latn-UZ', { month: 'long', year: 'numeric' }, d)).toBe('iyun 2027');
    expect(inChrome('uz-Latn-UZ', { weekday: 'long' }, d)).toBe('shanba');
  });
  it('leave the other languages and clock times to the browser', () => {
    expect(inChrome('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }, '2027-06-12T18:00:00')).toBe('12 June 2027');
    expect(inChrome('uz-Latn-UZ', { hour: '2-digit', minute: '2-digit' }, '2027-06-12T18:05:00')).toContain('05');
  });
});

describe('the editor speaks three languages', () => {
  it('has every string in each, and no apostrophes in Uzbek', () => {
    for (const [key, [en, ru, uz]] of Object.entries(editorStrings)) {
      for (const s of [en, ru, uz]) expect(s.trim(), key).not.toBe('');
      expect(uz, key).not.toMatch(/['`’]/);
      const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(holes(ru), key).toBe(holes(en));
      expect(holes(uz), key).toBe(holes(en));
    }
  });
});
