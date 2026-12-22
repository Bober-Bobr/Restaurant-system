/**
 * The Company Owner's overview: banquets, small banquets and food service side
 * by side, over every restaurant.
 *
 * TWO DIFFERENT FIGURES, never mixed:
 *
 *   · SALES — what the three systems sold. Banquet invoices, small-banquet
 *     invoices, closed food-service orders. The three do not overlap, so they
 *     can be added. A small-banquet PARTY's order does not count as food
 *     service: its dishes are already inside that booking's invoice.
 *   · PROFIT — the expense ledger plus the dining room's closed orders, the same
 *     rule and the same total as the Reports page (report.service.ts). Bookings
 *     are never added to it: the ledger already contains their invoices.
 *
 * A restaurant where nobody keeps the ledger has `profit: null`, not zero: a
 * zero would read as a restaurant that broke even.
 */

import { invoiceOutstandingCents, invoicePaidCents, invoiceTotalCents } from '../../utils/invoice.js';
import { SECTIONS, type Section } from '../../utils/section.js';
import { addProfit, dayProfit, zeroProfit, type LedgerDay, type Profit } from './report.finance.js';
import { localDayKey, localMonthKey, monthsBetween, type ReportScope } from './report.scope.js';
import * as repo from './report.repository.js';

type BookingRow = Awaited<ReturnType<typeof repo.bookings>>[number];

export type OverviewInput = {
  restaurants: { id: string; name: string; company: { name: string } | null }[];
  managers: { id: string; restaurantId: string | null }[];
  ledgerDays: (LedgerDay & { managerId: string })[];
  bookings: BookingRow[];
  orders: repo.OrderMonthRow[];
};

const blankBookings = () => ({
  bookings: 0, cancelled: 0, guests: 0, invoicedCents: 0, collectedCents: 0, outstandingCents: 0,
});
type BookingFigures = ReturnType<typeof blankBookings>;

function addBooking(at: BookingFigures, row: BookingRow) {
  // Counted, but worth nothing: a cancelled booking's invoice is void.
  if (row.status === 'CANCELLED') { at.cancelled += 1; return; }
  at.bookings += 1;
  at.guests += row.guestCount;
  at.invoicedCents += invoiceTotalCents(row);
  at.collectedCents += invoicePaidCents(row);
  at.outstandingCents += invoiceOutstandingCents(row);
}

const sectionOf = (row: BookingRow): Section => (row.section === 'SMALL_BANQUET' ? 'SMALL_BANQUET' : 'BANQUET');
const isDining = (row: repo.OrderMonthRow) => row.workArea !== 'SMALL_BANQUET';

/** The sales of one window, per system. */
function systems(bookings: BookingRow[], orders: repo.OrderMonthRow[]) {
  const bySection = Object.fromEntries(SECTIONS.map((one) => [one, blankBookings()])) as Record<Section, BookingFigures>;
  for (const row of bookings) addBooking(bySection[sectionOf(row)], row);
  const dining = orders.filter(isDining).reduce(
    (at, row) => ({ orders: at.orders + row.orders, revenueCents: at.revenueCents + row.revenueCents }),
    { orders: 0, revenueCents: 0 },
  );
  return {
    banquet: bySection.BANQUET,
    smallBanquet: bySection.SMALL_BANQUET,
    dining: {
      ...dining,
      averageCents: dining.orders > 0 ? Math.round(dining.revenueCents / dining.orders) : 0,
    },
    salesCents: bySection.BANQUET.invoicedCents + bySection.SMALL_BANQUET.invoicedCents + dining.revenueCents,
  };
}

/** Ledger plus the dining room's closed orders, the Reports page's headline rule. */
function profitOf(ledger: Profit, ordersCents: number) {
  const revenueCents = ledger.revenueCents + ordersCents;
  return {
    revenueCents,
    spentCents: ledger.spentCents,
    balanceCents: revenueCents - ledger.spentCents,
    // Orders have no dollar side, so the dollars are the ledger's alone.
    revenueUsdCents: ledger.revenueUsdCents,
    spentUsdCents: ledger.spentUsdCents,
    balanceUsdCents: ledger.balanceUsdCents,
  };
}

const sumRevenue = (rows: repo.OrderMonthRow[]) => rows.filter(isDining).reduce((sum, row) => sum + row.revenueCents, 0);

export function buildOverview(
  scope: ReportScope,
  now: OverviewInput,
  before: Pick<OverviewInput, 'bookings' | 'orders' | 'ledgerDays'>,
) {
  const restaurantOfManager = new Map(now.managers.map((one) => [one.id, one.restaurantId]));
  const ledgerOf = new Map<string, Profit>();
  let ledger = zeroProfit();
  for (const day of now.ledgerDays) {
    const profit = dayProfit(day);
    ledger = addProfit(ledger, profit);
    const id = restaurantOfManager.get(day.managerId);
    if (id) ledgerOf.set(id, addProfit(ledgerOf.get(id) ?? zeroProfit(), profit));
  }
  const kept = new Set(now.managers.map((one) => one.restaurantId));

  const current = systems(now.bookings, now.orders);
  const previous = systems(before.bookings, before.orders);
  const previousLedger = before.ledgerDays.reduce((sum, day) => addProfit(sum, dayProfit(day)), zeroProfit());

  // Every month in the window, so a quiet month is a gap and not a missing bar.
  const months = new Map(monthsBetween(scope.from, scope.to, scope.tzOffsetMinutes)
    .map((month) => [month, { month, banquetCents: 0, smallBanquetCents: 0, diningCents: 0 }]));
  for (const row of now.bookings) {
    if (row.status === 'CANCELLED') continue;
    const at = months.get(localMonthKey(row.eventDate, scope.tzOffsetMinutes));
    if (!at) continue;
    if (sectionOf(row) === 'SMALL_BANQUET') at.smallBanquetCents += invoiceTotalCents(row);
    else at.banquetCents += invoiceTotalCents(row);
  }
  for (const row of now.orders) {
    const at = months.get(row.month);
    if (at && isDining(row)) at.diningCents += row.revenueCents;
  }

  // Grouped once: filtering every row again for each restaurant would be
  // restaurants × bookings on a platform that has both in quantity.
  const bookingsOf = new Map<string, BookingRow[]>();
  for (const row of now.bookings) {
    const key = row.restaurantId ?? '';
    const list = bookingsOf.get(key);
    if (list) list.push(row); else bookingsOf.set(key, [row]);
  }
  const ordersOf = new Map<string, repo.OrderMonthRow[]>();
  for (const row of now.orders) {
    const list = ordersOf.get(row.restaurantId);
    if (list) list.push(row); else ordersOf.set(row.restaurantId, [row]);
  }

  const restaurants = now.restaurants.map((one) => {
    const orders = ordersOf.get(one.id) ?? [];
    const own = systems(bookingsOf.get(one.id) ?? [], orders);
    return {
      id: one.id,
      // A restaurant may be left unnamed, in which case its company's name is it.
      name: one.name || one.company?.name || '—',
      company: one.company?.name ?? null,
      salesCents: own.salesCents,
      banquetCents: own.banquet.invoicedCents,
      smallBanquetCents: own.smallBanquet.invoicedCents,
      diningCents: own.dining.revenueCents,
      outstandingCents: own.banquet.outstandingCents + own.smallBanquet.outstandingCents,
      bookings: own.banquet.bookings + own.smallBanquet.bookings,
      orders: own.dining.orders,
      profit: kept.has(one.id) ? profitOf(ledgerOf.get(one.id) ?? zeroProfit(), sumRevenue(orders)) : null,
    };
  }).sort((a, b) => b.salesCents - a.salesCents || a.name.localeCompare(b.name));

  return {
    range: {
      fromKey: localDayKey(scope.from, scope.tzOffsetMinutes),
      toKey: localDayKey(scope.to, scope.tzOffsetMinutes),
    },
    ...current,
    profit: now.managers.length > 0 ? profitOf(ledger, sumRevenue(now.orders)) : null,
    hasUsd: ledger.revenueUsdCents !== 0 || ledger.spentUsdCents !== 0,
    /** Restaurants whose spending nobody records, so no profit can be given. */
    withoutLedger: now.restaurants.filter((one) => !kept.has(one.id)).length,
    /** The equal period just before this one, for the change on each figure. */
    previous: {
      salesCents: previous.salesCents,
      banquetCents: previous.banquet.invoicedCents,
      smallBanquetCents: previous.smallBanquet.invoicedCents,
      diningCents: previous.dining.revenueCents,
      balanceCents: now.managers.length > 0
        ? profitOf(previousLedger, sumRevenue(before.orders)).balanceCents : null,
    },
    byMonth: [...months.values()],
    restaurants,
  };
}

/** The window of the same length that ends the instant this one begins. */
export function previousWindow(scope: ReportScope): { from: Date; to: Date } {
  const length = scope.to.getTime() - scope.from.getTime();
  const to = new Date(scope.from.getTime() - 1);
  return { from: new Date(to.getTime() - length), to };
}

export async function overviewReport(scope: ReportScope) {
  const managers = await repo.ledgerManagers(scope.restaurantIds);
  const ids = managers.map((one) => one.id);
  const read = async (from: Date, to: Date) => {
    const [ledgerDays, bookings, orders] = await Promise.all([
      repo.ledgerDays(ids, localDayKey(from, scope.tzOffsetMinutes), localDayKey(to, scope.tzOffsetMinutes)),
      repo.bookings(scope.restaurantIds, from, to),
      repo.ordersByMonth(scope.restaurantIds, from, to, scope.tzOffsetMinutes),
    ]);
    return { ledgerDays, bookings, orders };
  };
  const past = previousWindow(scope);
  const [restaurants, now, before] = await Promise.all([
    repo.restaurants(scope.restaurantIds),
    read(scope.from, scope.to),
    read(past.from, past.to),
  ]);
  return buildOverview(scope, { restaurants, managers, ...now }, before);
}
