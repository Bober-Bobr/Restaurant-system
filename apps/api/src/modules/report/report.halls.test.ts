import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/prisma.js', () => ({ prisma: {} }));
const { buildHalls, hallEntries, NO_HALL } = await import('./report.halls.js');
const { totalProfit, zeroProfit, addProfit } = await import('./report.finance.js');
const { LEDGER_CASES } = await import('../../test/ledgerCases.js');

// ── Spending by hall: sorted, never invented ────────────────────────────────

const HALLS = [{ id: 'A', isActive: true }, { id: 'B', isActive: true }];
const line = (amountSum: number, hall: string | null = null, amountUsdCents = 0) => ({ name: 'x', amountSum, amountUsdCents, hall });
const dep = (over: Record<string, unknown> = {}) => ({
  type: 'TUI', guestCount: 0, pricePerGuestSum: 0, products: [], salaries: [], additionals: [], services: [], bookings: [], ...over,
});
const day = (events: unknown[], extras: unknown[] = []) => ({ date: '2026-08-12', managerId: 'm', events, extras }) as never;
const booking = (hallId: string | null, totalSum = 1000) => ({ hallId, totalSum, guestCount: 10 });

const byHall = (one: never, halls = HALLS) => {
  const out: Record<string, { rev: number; spent: number }> = {};
  for (const { hall, profit } of hallEntries(one, halls)) {
    const at = (out[hall] ??= { rev: 0, spent: 0 });
    at.rev += profit.revenueCents / 100; at.spent += profit.spentCents / 100;
  }
  return out;
};

describe('which hall an expense belongs to', () => {
  it('the one that was working, when only one was', () => {
    expect(byHall(day([dep({ bookings: [booking('A')], products: [line(300)] })]))).toEqual({ A: { rev: 1000, spent: 300 } });
  });

  it('nobody’s, when two were and nobody said: it is not shared out', () => {
    const out = byHall(day([dep({ bookings: [booking('A'), booking('B', 3000)], products: [line(400)] })]));
    expect(out).toMatchObject({ A: { rev: 1000, spent: 0 }, B: { rev: 3000, spent: 0 }, [NO_HALL]: { spent: 400 } });
  });

  it('the one the manager chose, over the automatic one', () => {
    const out = byHall(day([dep({ bookings: [booking('A')], products: [line(300, 'B')], salaries: [line(50, 'ALL')] })]));
    expect(out.B.spent).toBe(300);
    expect(out[NO_HALL].spent).toBe(50);
    expect(out.A.spent).toBe(0);
  });

  it('always the only hall of a restaurant with one', () => {
    const out = byHall(day([dep({ bookings: [booking(null)], products: [line(300)] })], [line(20)]), [HALLS[0]]);
    expect(out).toEqual({ A: { rev: 1000, spent: 320 } });
  });

  it('nobody’s, for a booking that names no hall and for a hall since deleted', () => {
    const out = byHall(day([dep({ bookings: [booking(null)], products: [line(300, 'gone')] })]));
    expect(Object.keys(out)).toEqual([NO_HALL]);
  });

  it('guests without a booking sit where the manager said', () => {
    expect(byHall(day([dep({ hall: 'B', guestCount: 10, pricePerGuestSum: 5, products: [line(7)] })])))
      .toEqual({ B: { rev: 50, spent: 7 } });
  });

  it('a day’s own expenses are the hall’s only if the whole day had one', () => {
    expect(byHall(day([dep({ bookings: [booking('A')] })], [line(20)])).A.spent).toBe(20);
    const two = byHall(day([dep({ bookings: [booking('A')] }), dep({ type: 'NAHOR', bookings: [booking('B')] })], [line(20)]));
    expect(two[NO_HALL].spent).toBe(20);
  });
});

describe('the halls add up to the ledger', () => {
  const days = [
    ...LEDGER_CASES.map((one) => day([one.event])),
    day([dep({ bookings: [booking('A'), booking('B')], manualGuestsSum: 1500, guestCount: 4, pricePerGuestSum: 9,
      pricePerGuestUsdCents: 100, services: [line(5, null, 30)], products: [line(3, 'B', 70)] })], [line(8, 'ALL', 9)]),
  ];
  it('whatever was typed, in both currencies', () => {
    for (const one of days) {
      const sum = hallEntries(one, HALLS).reduce((at, entry) => addProfit(at, entry.profit), zeroProfit());
      expect(sum).toEqual(totalProfit([one]));
    }
  });
});

describe('the report', () => {
  const scope = {
    restaurantIds: ['r1', 'r2'], from: new Date('2026-07-31T19:00:00Z'), to: new Date('2026-08-31T18:59:59Z'), tzOffsetMinutes: 300,
  } as never;
  const row = (over: Record<string, unknown>) => ({
    id: 'e', status: 'CONFIRMED', restaurantId: 'r1', hallId: 'A', guestCount: 10, depositCents: 0n, section: 'BANQUET',
    eventDate: new Date('2026-08-12T14:00:00Z'), menuConfig: null, tableCategory: { ratePerPerson: 10_000 },
    selections: [], payments: [], adjustments: [], ...over,
  });
  const area = (id: string, restaurantId: string, isActive = true) =>
    ({ id, name: id, restaurantId, isActive, section: 'BANQUET', kind: 'HALL', capacity: 20, floorTables: [] });
  const out = buildHalls(scope, {
    restaurants: [{ id: 'r1', name: 'One', company: null }, { id: 'r2', name: 'Two', company: null }],
    managers: [{ id: 'm', restaurantId: 'r1' }],
    ledgerDays: [day([dep({ bookings: [booking('A')], products: [line(300)] })])],
    bookings: [row({}), row({ status: 'CANCELLED' }), row({ restaurantId: 'r2', hallId: 'C' })],
    orders: [
      { month: '2026-08', restaurantId: 'r1', workArea: 'DINING', orders: 2, revenueCents: 50_000 },
      { month: '2026-08', restaurantId: 'r1', workArea: 'SMALL_BANQUET', orders: 1, revenueCents: 999_999 },
    ],
    areas: [area('A', 'r1'), area('B', 'r1'), area('old', 'r1', false), area('C', 'r2')],
  } as never);
  const [one, two] = [out.restaurants.find((r) => r.id === 'r1')!, out.restaurants.find((r) => r.id === 'r2')!];

  it('keeps restaurants apart and adds the dining room to its own', () => {
    expect(one.total).toMatchObject({ count: 1, revenueCents: 150_000, spentCents: 30_000, balanceCents: 120_000 });
    expect(one.orders).toEqual({ count: 2, revenueCents: 50_000 });
    expect(one.halls.map((h) => h.id)).toEqual(['A', 'B']);
    expect(one.halls[0]).toMatchObject({ count: 1, fillPct: 50, marginPct: 70 });
    expect(one.halls[0].byDepartment.map((d) => d.type)).toEqual(['TUI']);
  });

  it('without a ledger shows the invoices and says there is no spending record', () => {
    expect(two.hasLedger).toBe(false);
    expect(two.halls[0].profit).toMatchObject({ revenueCents: 100_000, spentCents: 0 });
    expect(two.halls[0].byDepartment).toEqual([]);
  });
});
