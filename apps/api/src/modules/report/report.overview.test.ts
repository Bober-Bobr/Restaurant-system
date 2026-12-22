import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRole } from '@prisma/client';
import type { ReportScope } from './report.scope.js';

const prismaMock = vi.hoisted(() => ({ restaurant: { findMany: vi.fn(), findUnique: vi.fn() } }));
vi.mock('../../db/prisma.js', () => ({ prisma: prismaMock }));

const { buildOverview, previousWindow } = await import('./report.overview.js');
const { resolveReportRestaurants } = await import('./report.scope.js');

// ── The Company Owner's overview ────────────────────────────────────────────
// Three systems over every restaurant. What can go wrong is counting something
// twice, or drawing "nobody recorded it" as zero.

const scope: ReportScope = {
  restaurantIds: ['a', 'b'],
  from: new Date('2026-08-31T19:00:00.000Z'), to: new Date('2026-10-31T18:59:59.999Z'), // Sep–Oct, Tashkent
  tzOffsetMinutes: 300,
};

const booking = (over: Record<string, unknown> = {}) => ({
  id: 'e', eventNumber: 1, eventDate: new Date('2026-09-12T14:00:00.000Z'), status: 'CONFIRMED', section: 'BANQUET',
  eventType: 'WEDDING', guestCount: 100, childrenCount: 0, depositCents: 1_000n, hallId: null, restaurantId: 'a',
  tableCategory: { ratePerPerson: 100 }, selections: [], menuConfig: null, payments: [], adjustments: [], ...over,
}) as never;

const line = (amountSum: number, amountUsdCents = 0) => ({ amountSum, amountUsdCents });
const day = (over: Record<string, unknown> = {}) => ({
  managerId: 'm', date: '2026-09-12', extras: [],
  events: [{
    type: 'TUI', guestCount: 10, pricePerGuestSum: 100, products: [line(300, 50)], salaries: [], additionals: [], services: [],
  }], ...over,
}) as never;

const order = (over: Record<string, unknown> = {}) =>
  ({ month: '2026-09', restaurantId: 'a', workArea: 'DINING', orders: 2, revenueCents: 5_000, ...over }) as never;

const input = (over: Record<string, unknown> = {}) => ({
  restaurants: [{ id: 'a', name: 'Alfa', company: null }, { id: 'b', name: 'Beta', company: null }],
  managers: [{ id: 'm', restaurantId: 'a' }],
  ledgerDays: [], bookings: [], orders: [], ...over,
});
const nothing = { ledgerDays: [], bookings: [], orders: [] };

describe('sales', () => {
  it('adds the three systems, each in its own block', () => {
    const out = buildOverview(scope, input({
      bookings: [booking(), booking({ section: 'SMALL_BANQUET', guestCount: 10 })], orders: [order()],
    }), nothing);
    expect(out.banquet.invoicedCents).toBe(10_000);
    expect(out.smallBanquet.invoicedCents).toBe(1_000);
    expect(out.dining).toEqual({ orders: 2, revenueCents: 5_000, averageCents: 2_500 });
    expect(out.salesCents).toBe(16_000);
  });

  it('counts a small-banquet party’s dishes once', () => {
    // The party's order total is on the booking's invoice AND in the Order table.
    const out = buildOverview(scope, input({
      bookings: [booking({ section: 'SMALL_BANQUET', tableCategory: null, menuConfig: { diningOrder: { totalCents: 7_000 } } })],
      orders: [order({ workArea: 'SMALL_BANQUET', revenueCents: 7_000 })],
    }), nothing);
    expect(out.dining.revenueCents).toBe(0);
    expect(out.salesCents).toBe(7_000);
    expect(out.byMonth.find((one) => one.month === '2026-09')!.diningCents).toBe(0);
    // Nor by the profit: the booking's invoice, dishes and all, is in the ledger.
    expect(out.profit!.revenueCents).toBe(0);
  });

  it('counts a cancelled booking but not its money or its guests', () => {
    const out = buildOverview(scope, input({ bookings: [booking({ status: 'CANCELLED' })] }), nothing);
    expect(out.banquet).toEqual({
      bookings: 0, cancelled: 1, guests: 0, invoicedCents: 0, collectedCents: 0, outstandingCents: 0,
    });
    expect(out.byMonth.every((one) => one.banquetCents === 0)).toBe(true);
  });

  it('keeps a month with no business on the chart', () => {
    const out = buildOverview(scope, input({ bookings: [booking()] }), nothing);
    expect(out.byMonth.map((one) => one.month)).toEqual(['2026-09', '2026-10']);
  });

  it('is the same money per month, per restaurant and in total', () => {
    const out = buildOverview(scope, input({
      bookings: [booking(), booking({ restaurantId: 'b', section: 'SMALL_BANQUET' })],
      orders: [order(), order({ restaurantId: 'b', month: '2026-10' })],
    }), nothing);
    const months = out.byMonth.reduce((sum, one) => sum + one.banquetCents + one.smallBanquetCents + one.diningCents, 0);
    const places = out.restaurants.reduce((sum, one) => sum + one.salesCents, 0);
    expect(months).toBe(out.salesCents);
    expect(places).toBe(out.salesCents);
  });
});

describe('profit', () => {
  it('is null where nobody keeps the ledger, never zero', () => {
    const out = buildOverview(scope, input({ ledgerDays: [day()], orders: [order({ restaurantId: 'b' })] }), nothing);
    const [alfa, beta] = ['a', 'b'].map((id) => out.restaurants.find((one) => one.id === id)!);
    expect(alfa.profit!.balanceCents).toBe((1_000 - 300) * 100);
    expect(beta.profit).toBeNull();
    expect(out.withoutLedger).toBe(1);
  });

  it('is null for the whole platform when no ledger is kept anywhere', () => {
    const out = buildOverview(scope, input({ managers: [], orders: [order()] }), nothing);
    expect(out.profit).toBeNull();
    expect(out.previous.balanceCents).toBeNull();
  });

  it('never adds dollars to so’m', () => {
    const out = buildOverview(scope, input({ ledgerDays: [day()] }), nothing);
    expect(out.hasUsd).toBe(true);
    expect(out.profit!.spentUsdCents).toBe(50);
    expect(out.profit!.spentCents).toBe(30_000);
  });
});

describe('the period before', () => {
  it('has the same length and ends the instant this one begins', () => {
    const past = previousWindow(scope);
    expect(past.to.getTime()).toBe(scope.from.getTime() - 1);
    expect(past.to.getTime() - past.from.getTime()).toBe(scope.to.getTime() - scope.from.getTime());
  });

  it('is reported beside the current figures and not inside them', () => {
    const out = buildOverview(scope, input({ orders: [order()] }), { ...nothing, orders: [order({ revenueCents: 900 })] });
    expect(out.previous.diningCents).toBe(900);
    expect(out.dining.revenueCents).toBe(5_000);
  });
});

describe('which restaurants', () => {
  beforeEach(() => { prismaMock.restaurant.findMany.mockReset(); prismaMock.restaurant.findUnique.mockReset(); });

  it('a Company Owner gets every restaurant, whoever owns it', async () => {
    prismaMock.restaurant.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    expect(await resolveReportRestaurants({ id: 'co', role: AdminRole.COMPANY_OWNER })).toEqual(['a', 'b']);
    expect(prismaMock.restaurant.findMany.mock.calls[0][0].where).toBeUndefined();
  });

  it('an OWNER still gets only their own', async () => {
    prismaMock.restaurant.findMany.mockResolvedValue([{ id: 'a' }]);
    await resolveReportRestaurants({ id: 'o', role: AdminRole.OWNER });
    expect(prismaMock.restaurant.findMany.mock.calls[0][0].where).toEqual({ ownerId: 'o' });
    await expect(resolveReportRestaurants({ id: 'o', role: AdminRole.OWNER }, 'b')).rejects.toMatchObject({ status: 404 });
  });
});
