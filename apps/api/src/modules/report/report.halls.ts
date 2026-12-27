/**
 * Revenue and spending by restaurant, and by hall inside each one.
 *
 * The figures are the ledger's own (report.finance.ts), only sorted by hall, so
 * a restaurant's halls plus "not tied to a hall" always add up to its ledger.
 * `report.halls.test.ts` holds that.
 *
 * Which hall a line belongs to is utils/ledgerHalls.ts. What it cannot say is
 * kept in a row of its own and never shared out between the halls.
 */

import { autoHall, onlyHall, WHOLE_RESTAURANT, type LedgerHall } from '../../utils/ledgerHalls.js';
import { invoiceOutstandingCents, invoicePaidCents, invoiceTotalCents } from '../../utils/invoice.js';
import {
  addProfit, bookingsRevenue, guestsRevenue, guestsRevenueUsd, marginPct, toTiyin, zeroProfit,
  type LedgerDay, type LedgerLine, type Profit,
} from './report.finance.js';
import { localDayKey, localMonthKey, monthsBetween, type ReportScope } from './report.scope.js';
import * as repo from './report.repository.js';

/** The key of what belongs to no one hall. */
export const NO_HALL = '';
/** The day's own expenses, which have no time of day. */
export const DAY_EXTRAS = 'DAY';

type Entry = { hall: string; type: string; profit: Profit };
type MoneyField = 'servicesRevenue' | 'products' | 'salaries' | 'additionals' | 'extras';

/** One day of the ledger, every amount with the hall it belongs to. */
export function hallEntries(day: LedgerDay, halls: Pick<LedgerHall, 'id' | 'isActive'>[]): Entry[] {
  const only = onlyHall(halls);
  const known = new Set(halls.map((one) => one.id));
  const place = (hall: string | null | undefined, auto: string | null) => {
    const id = hall === WHOLE_RESTAURANT ? null : hall ?? auto;
    return id && known.has(id) ? id : NO_HALL;
  };
  const entries: Entry[] = [];
  const add = (hall: string, type: string, part: Partial<Profit>) => {
    // No money, no entry: otherwise a hall gets a line for every time of day.
    if (!Object.values(part).some((amount) => amount !== 0)) return;
    entries.push({ hall, type, profit: addProfit(zeroProfit(), { ...zeroProfit(), ...part }) });
  };
  const addLines = (lines: LedgerLine[], field: MoneyField, type: string, auto: string | null) => {
    for (const line of lines ?? []) {
      add(place(line.hall, auto), type, {
        [`${field}Cents`]: toTiyin(line.amountSum ?? 0), [`${field}UsdCents`]: line.amountUsdCents ?? 0,
      });
    }
  };

  for (const department of day.events ?? []) {
    const { type } = department;
    const auto = autoHall([department], only);
    for (const booking of department.bookings ?? []) {
      add(place(booking.hallId, only), type, { guestsRevenueCents: toTiyin(booking.totalSum) });
    }
    // What is left of the guests' revenue: those without a booking, and the
    // difference when a manager typed the evening's total over the bookings.
    const walkIn = department.guestCount > 0 || !department.bookings?.length;
    add(place(walkIn ? department.hall : null, auto), type, {
      guestsRevenueCents: toTiyin(guestsRevenue(department) - bookingsRevenue(department)),
      guestsRevenueUsdCents: guestsRevenueUsd(department),
    });
    addLines(department.services, 'servicesRevenue', type, auto);
    addLines(department.products, 'products', type, auto);
    addLines(department.salaries, 'salaries', type, auto);
    addLines(department.additionals, 'additionals', type, auto);
  }
  addLines(day.extras, 'extras', DAY_EXTRAS, autoHall(day.events ?? [], only));
  return entries;
}

type BookingRow = Awaited<ReturnType<typeof repo.bookings>>[number];

const blankBookings = () => ({ count: 0, guests: 0, invoicedCents: 0, collectedCents: 0, outstandingCents: 0 });

export type HallsInput = {
  restaurants: { id: string; name: string; company: { name: string } | null }[];
  managers: { id: string; restaurantId: string | null }[];
  ledgerDays: (LedgerDay & { managerId: string })[];
  bookings: BookingRow[];
  orders: repo.OrderMonthRow[];
  areas: Awaited<ReturnType<typeof repo.areas>>;
};

const TYPES = ['NAHOR', 'FOTIHA', 'TUI', 'OTHERS', DAY_EXTRAS];

export function buildHalls(scope: ReportScope, input: HallsInput) {
  const restaurantOf = new Map(input.managers.map((one) => [one.id, one.restaurantId]));
  const months = monthsBetween(scope.from, scope.to, scope.tzOffsetMinutes);

  const restaurants = input.restaurants.map((restaurant) => {
    const areas = input.areas.filter((one) => one.restaurantId === restaurant.id);
    const known = new Set(areas.map((one) => one.id));
    const hasLedger = input.managers.some((one) => one.restaurantId === restaurant.id);
    const only = onlyHall(areas);

    const profits = new Map<string, { total: Profit; month: Map<string, Profit>; type: Map<string, Profit> }>();
    const into = (map: Map<string, Profit>, key: string, profit: Profit) =>
      map.set(key, addProfit(map.get(key) ?? zeroProfit(), profit));
    const record = (hall: string, month: string, type: string, profit: Profit) => {
      const at = profits.get(hall) ?? { total: zeroProfit(), month: new Map(), type: new Map() };
      at.total = addProfit(at.total, profit);
      into(at.month, month, profit);
      into(at.type, type, profit);
      profits.set(hall, at);
    };
    for (const day of input.ledgerDays) {
      if (restaurantOf.get(day.managerId) !== restaurant.id) continue;
      for (const entry of hallEntries(day, areas)) record(entry.hall, day.date.slice(0, 7), entry.type, entry.profit);
    }

    const booked = new Map<string, ReturnType<typeof blankBookings>>();
    for (const row of input.bookings) {
      if (row.restaurantId !== restaurant.id || row.status === 'CANCELLED') continue;
      const hall = row.hallId ?? only;
      const key = hall && known.has(hall) ? hall : NO_HALL;
      const at = booked.get(key) ?? blankBookings();
      const invoicedCents = invoiceTotalCents(row);
      booked.set(key, {
        count: at.count + 1,
        guests: at.guests + row.guestCount,
        invoicedCents: at.invoicedCents + invoicedCents,
        collectedCents: at.collectedCents + invoicePaidCents(row),
        outstandingCents: at.outstandingCents + invoiceOutstandingCents(row),
      });
      // Nobody keeps the ledger here: the invoices are all the revenue known.
      if (!hasLedger) {
        record(key, localMonthKey(row.eventDate, scope.tzOffsetMinutes), 'OTHERS',
          addProfit(zeroProfit(), { ...zeroProfit(), guestsRevenueCents: invoicedCents }));
      }
    }

    const figures = (key: string) => {
      const at = profits.get(key);
      const total = at?.total ?? zeroProfit();
      return {
        ...(booked.get(key) ?? blankBookings()),
        profit: total,
        marginPct: marginPct(total),
        byMonth: months.map((month) => {
          const one = at?.month.get(month) ?? zeroProfit();
          return { month, revenueCents: one.revenueCents, spentCents: one.spentCents };
        }),
        byDepartment: hasLedger
          ? TYPES.filter((type) => at?.type.has(type)).map((type) => ({ type, ...at!.type.get(type)! }))
          : [],
      };
    };

    const halls = areas
      .filter((area) => area.isActive || profits.has(area.id) || booked.has(area.id))
      .map((area) => {
        const own = figures(area.id);
        return {
          id: area.id, name: area.name, section: area.section, kind: area.kind,
          capacity: area.capacity, isActive: area.isActive, tables: area.floorTables.length,
          ...own,
          // Null when unknown: a percentage of an unset capacity is not 0%.
          fillPct: area.capacity > 0 && own.count > 0
            ? Math.round((own.guests / (area.capacity * own.count)) * 1000) / 10 : null,
          revenuePerGuestCents: own.guests > 0 ? Math.round(own.invoicedCents / own.guests) : 0,
        };
      })
      .sort((a, b) => b.profit.revenueCents - a.profit.revenueCents || a.name.localeCompare(b.name));

    // The dining room's orders name no hall. A small-banquet party's order is
    // left out: its dishes are on that booking's invoice.
    const orders = input.orders
      .filter((row) => row.restaurantId === restaurant.id && row.workArea !== 'SMALL_BANQUET')
      .reduce((at, row) => ({ count: at.count + row.orders, revenueCents: at.revenueCents + row.revenueCents }),
        { count: 0, revenueCents: 0 });

    const ledger = [...profits.values()].reduce((sum, one) => addProfit(sum, one.total), zeroProfit());
    const revenueCents = ledger.revenueCents + orders.revenueCents;
    const balanceCents = revenueCents - ledger.spentCents;
    const all = [...booked.values()];
    return {
      id: restaurant.id,
      name: restaurant.name || restaurant.company?.name || '—',
      /** False: nobody records spending here, so there is no profit to show. */
      hasLedger,
      total: {
        count: all.reduce((sum, one) => sum + one.count, 0),
        guests: all.reduce((sum, one) => sum + one.guests, 0),
        revenueCents, spentCents: ledger.spentCents, balanceCents,
        marginPct: marginPct({ revenueCents, balanceCents }),
        revenueUsdCents: ledger.revenueUsdCents, spentUsdCents: ledger.spentUsdCents, balanceUsdCents: ledger.balanceUsdCents,
      },
      halls,
      /** What belongs to no one hall: shared costs, and where nobody said which. */
      noHall: figures(NO_HALL),
      orders,
    };
  }).sort((a, b) => b.total.revenueCents - a.total.revenueCents || a.name.localeCompare(b.name));

  return {
    hasUsd: restaurants.some((one) => one.total.revenueUsdCents !== 0 || one.total.spentUsdCents !== 0),
    restaurants,
  };
}

export async function hallsReport(scope: ReportScope) {
  const managers = await repo.ledgerManagers(scope.restaurantIds);
  const [restaurants, ledgerDays, bookings, orders, areas] = await Promise.all([
    repo.restaurants(scope.restaurantIds),
    repo.ledgerDays(
      managers.map((one) => one.id),
      localDayKey(scope.from, scope.tzOffsetMinutes), localDayKey(scope.to, scope.tzOffsetMinutes),
    ),
    repo.bookings(scope.restaurantIds, scope.from, scope.to),
    repo.ordersByMonth(scope.restaurantIds, scope.from, scope.to, scope.tzOffsetMinutes),
    repo.areas(scope.restaurantIds),
  ]);
  return buildHalls(scope, { restaurants, managers, ledgerDays, bookings, orders, areas });
}
