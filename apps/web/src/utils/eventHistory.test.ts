import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changeLines, FIELD_KEY, fieldValue, KIND_KEY, shortWhen } from './eventHistory';
import { diffEvent } from '../../../api/src/modules/events/event.activity';
import { translate, type TranslationKey } from './translate';
import type { EventActivity } from '../types/domain';

const t = (key: TranslationKey, params?: Record<string, string | number>) => translate(key, 'ru', params);
const row = (changes: NonNullable<EventActivity['detail']>['changes']): EventActivity =>
  ({ id: '1', kind: 'UPDATED', actor: 'boss', actorRole: 'SUPERVISOR', amountCents: null, detail: { changes }, createdAt: '' });

const read = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

describe('a booking\'s history in words', () => {
  it('names every field the server can report', () => {
    // Two events differing in everything, through the server's own comparison.
    const everything = (n: number) => ({
      customerName: `n${n}`, customerPhone: `p${n}`, secondCustomerName: `s${n}`, secondCustomerPhone: `t${n}`,
      eventDate: new Date(n * 1e9), guestCount: n, childrenCount: n, depositCents: BigInt(n), debtDeadline: new Date(n * 1e9),
      status: `st${n}`, eventType: `et${n}`, notes: `no${n}`, birthdayPersonName: `b${n}`, brideName: `br${n}`,
      groomName: `g${n}`, honoreePersonName: `h${n}`, hall: { name: `ha${n}` }, tableCategory: { name: `tc${n}` },
      floorTables: [{ floorTable: { label: String(n) } }], menuConfig: { n },
    });
    const fields = diffEvent(everything(1), everything(2)).map((c) => c.field);
    expect(fields.length).toBeGreaterThan(18);
    expect(fields.filter((f) => !FIELD_KEY[f])).toEqual([]);
    expect(Object.keys(FIELD_KEY).filter((f) => !fields.includes(f))).toEqual([]);
  });

  it('writes money, dates, statuses and tables the way a person reads them', () => {
    expect(fieldValue('depositCents', 100_000_00, t)).toMatch(/100.000/);
    expect(fieldValue('status', 'CONFIRMED', t)).toBe('Подтверждён');
    expect(fieldValue('tables', '*', t)).toBe('Вся зона');
    expect(fieldValue('guestCount', 0, t)).toBe('0');
    expect(fieldValue('notes', null, t)).toBe('—');
    expect(shortWhen(new Date(2026, 11, 24, 9, 5).toISOString())).toBe('24.12.2026 09:05');
    expect(shortWhen(null)).toBe('');
    expect(shortWhen('nonsense')).toBe('');
  });

  it('gives a before and an after, except for the menu', () => {
    const lines = changeLines(row([{ field: 'guestCount', from: 10, to: 12 }, { field: 'menu' }]), t);
    expect(lines[0]).toEqual({ field: 'guestCount', label: 'Гостей', from: '10', to: '12' });
    expect(lines[1].to).toBeUndefined();
  });

  it('every act has a name, in every language', () => {
    for (const key of Object.values(KIND_KEY)) {
      const said = (['en', 'ru', 'uz'] as const).map((l) => translate(key, l));
      expect(new Set(said).size, key).toBe(3);
    }
  });
});

describe('where it is shown', () => {
  it('on both pages from one component, with the payer beside every payment', () => {
    expect(read('components/events/EventList.tsx')).toContain('<EventPeople event={event} t={t} showPayment />');
    const bills = read('components/bills/BillCard.tsx');
    expect(bills).toContain('<EventPeople event={event} t={t} historyKey={billKey(event)} load={() => actions.activity(event)} />');
    expect(bills).toContain("p.createdBy || t('hist_unknown')");
  });
});
