import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { billKey, billTotals, matchesSearch, scopedBills, splitByToday, type Bill } from './billsModel';

const src = (rel: string) => readFileSync(join(__dirname, '../..', rel), 'utf8');
const bill = (over: Partial<Bill>): Bill => ({
  id: 1, customerName: 'Alisher Karimov', customerPhone: '+998 90 123-45-67', eventDate: new Date(2026, 5, 20, 19).toISOString(),
  guestCount: 10, status: 'CONFIRMED', tableCategory: { ratePerPerson: 100_00 }, payments: [], adjustments: [], selections: [],
  ...over,
} as unknown as Bill);
const NOW = new Date(2026, 5, 20, 22);

describe('finding a bill', () => {
  it('by number from its first digits, by part of a phone however it is typed, by name', () => {
    const one = bill({ id: 1234 });
    for (const text of ['12', '#1234', ' 1234 ', '123 45 67', '90123', 'karim', 'ALISHER']) expect(matchesSearch(one, text), text).toBe(true);
    for (const text of ['34', '#4567', '555', 'bobur']) expect(matchesSearch(one, text), text).toBe(false);
  });
  it('a short number is a booking number, not two digits of every phone', () => {
    expect(matchesSearch(bill({ id: 7 }), '99')).toBe(false);
  });
});

describe('the list', () => {
  const list = [
    bill({ id: 1, eventDate: new Date(2026, 5, 19).toISOString() }),
    bill({ id: 2, eventDate: new Date(2026, 6, 1).toISOString() }),
    bill({ id: 3 }),
    bill({ id: 4, eventDate: new Date(2026, 4, 1).toISOString(), status: 'CANCELLED' }),
    bill({ id: 5, customerName: '', customerPhone: null as never, tableCategory: null as never }),
  ];
  const ids = (some: Bill[]) => some.map((one) => one.id);
  const scoped = scopedBills(list, { month: '', search: '' });

  it('leaves out a form nobody filled in', () => expect(ids(scoped)).not.toContain(5));
  it('puts tonight first, then what follows; the past newest first', () => {
    const { ahead, past } = splitByToday(scoped, 'ALL', NOW);
    expect([ids(ahead), ids(past)]).toEqual([[3, 2], [1, 4]]);
  });
  it('keeps every bill that has no readable date', () => {
    const { ahead, past } = splitByToday([bill({ eventDate: 'x' })], 'ALL', NOW);
    expect(ahead.length + past.length).toBe(1);
  });
  it('filters by month and by restaurant', () => {
    expect(ids(scopedBills(list, { month: '2026-07', search: '' }))).toEqual([2]);
    expect(scopedBills([bill({ restaurantId: 'a' }), bill({ restaurantId: 'b' })], { month: '', search: '', restaurantId: 'b' })).toHaveLength(1);
  });
});

describe('the totals', () => {
  it('leave cancelled bookings out, say what was paid on them, and owe nothing on a closed one', () => {
    const paid = (cents: number) => [{ id: 'p', amountCents: cents, createdAt: '' }] as never;
    expect(billTotals([
      bill({ payments: paid(300_00) }), bill({ status: 'COMPLETED', payments: paid(900_00) }), bill({ status: 'CANCELLED', payments: paid(50_00) }),
    ])).toEqual({ count: 2, invoicedCents: 2000_00, collectedCents: 1200_00, owedCents: 700_00, heldCents: 50_00 });
  });
});

describe('one page for the admin, the restaurant manager and the owner', () => {
  it('two restaurants may both have a booking number 1', () => {
    expect(billKey(bill({ uid: 'a' }))).not.toBe(billKey(bill({ uid: 'b' })));
  });
  it('is the same board, read again every minute', () => {
    for (const page of ['pages/AdminInvoicesPage.tsx', 'components/bills/OfficeBills.tsx']) {
      expect(src(page), page).toContain('<BillsBoard');
      expect(src(page), page).toContain('refetchInterval: BILLS_REFRESH_MS');
    }
    for (const page of ['pages/OwnerBillsPage.tsx', 'pages/ManagerBillsPage.tsx']) expect(src(page), page).toContain('<OfficeBills');
  });
  it('a payment is never removed without asking', () => {
    expect(src('components/bills/BillCard.tsx')).toMatch(/window\.confirm\(t\('bill_remove_payment'[^\n]*removePaymentMutation\.mutate/);
  });
});
