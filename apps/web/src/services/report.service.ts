import { httpClient } from './http';

/**
 * The owner's reports.
 *
 * Six reads and no writes — the API router has no POST or PATCH at all, which is
 * what makes it safe for this to be the one place all three systems' prices are
 * shown side by side.
 *
 * Every figure ending in `Cents` is TIYIN (1/100 so'm), including the ones that
 * came out of the expense ledger's whole-so'm columns: the API converts once so
 * the page has a single unit and `formatSum` works everywhere. A field named
 * `*Sum` would mean whole so'm, and there are none here on purpose.
 */

export type ReportFilters = {
  /** Undefined rolls every restaurant the owner has together. */
  restaurantId?: string;
  from?: Date;
  to?: Date;
};

/** Local `YYYY-MM-DD`; `toISOString()` would shift the day for anyone east of UTC. */
const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const params = (filters: ReportFilters) => ({
  ...(filters.restaurantId ? { restaurantId: filters.restaurantId } : {}),
  ...(filters.from ? { from: dayKey(filters.from) } : {}),
  ...(filters.to ? { to: dayKey(filters.to) } : {}),
  // The same offset the order statistics send. Buckets are computed in the
  // reader's own time, or a restaurant serving past midnight has one night's
  // trade split across two days.
  tz: -new Date().getTimezoneOffset(),
});

export type Profit = {
  guestsRevenueCents: number;
  servicesRevenueCents: number;
  revenueCents: number;
  productsCents: number;
  salariesCents: number;
  additionalsCents: number;
  extrasCents: number;
  spentCents: number;
  balanceCents: number;

  // The same figures in DOLLARS (US cents), from the ledger's second amount
  // per line. A separate set, never summed with the above: there is no
  // exchange rate in this product — see utils/ledgerMoney.ts.
  guestsRevenueUsdCents: number;
  servicesRevenueUsdCents: number;
  revenueUsdCents: number;
  productsUsdCents: number;
  salariesUsdCents: number;
  additionalsUsdCents: number;
  extrasUsdCents: number;
  spentUsdCents: number;
  balanceUsdCents: number;
};

export type DepartmentRow = Profit & {
  type: string;
  guests: number;
  days: number;
  marginPct: number | null;
  /** The margin on the dollar side, as its own ratio — see marginPctUsd. */
  marginPctUsd: number | null;
};

export type MonthRow = {
  month: string;
  revenueCents: number;
  spentCents: number;
  balanceCents: number;
  ledgerRevenueCents: number;
  orderRevenueCents: number;
  orders: number;
  bookings: number;
};

export type DayRow = {
  date: string;
  revenueCents: number;
  spentCents: number;
  balanceCents: number;
  orders: number;
  bookings: number;
  guests: number;
};

export type BookingsSummary = {
  count: number;
  cancelled: number;
  guests: number;
  children: number;
  invoicedCents: number;
  collectedCents: number;
  outstandingCents: number;
  averageInvoiceCents: number;
  averageGuests: number;
  collectedPct: number | null;
  /** Bookings the ledger cannot be holding — one department takes one booking a day. */
  byStatus: { status: string; count: number }[];
  bySection: { section: string; count: number; guests: number; invoicedCents: number }[];
  byMonth: { month: string; count: number; guests: number; invoicedCents: number; collectedCents: number }[];
};

export type FinanceReport = {
  range: { from: string; to: string; fromKey: string; toKey: string };
  total: {
    revenueCents: number; spentCents: number; balanceCents: number; marginPct: number | null;
    revenueUsdCents: number; spentUsdCents: number; balanceUsdCents: number; marginPctUsd: number | null;
    /**
     * Whether this period recorded anything in dollars at all.
     *
     * One flag for the whole report, so the page shows dollar figures
     * everywhere or nowhere — a restaurant keeping its ledger in so'm must see
     * the report it always has, not one with a second zero beside every number.
     */
    hasUsd: boolean;
  };
  ledger: Profit & {
    daysRecorded: number;
    daysClosed: number;
    allocatedCents: number;
    marginPct: number | null;
    marginPctUsd: number | null;
    byDepartment: DepartmentRow[];
  };
  /** Empty means nobody keeps this ledger — there is then no spending side at all. */
  ledgerManagers: { id: string; username: string; restaurantId: string | null }[];
  bookings: BookingsSummary;
  orders: { count: number; revenueCents: number };
  byMonth: MonthRow[];
  byDay: DayRow[];
};

export type HallFigures = {
  count: number;
  guests: number;
  invoicedCents: number;
  collectedCents: number;
  outstandingCents: number;
  /** Without a ledger the revenue is the invoices alone and the spending is unknown. */
  profit: Profit;
  marginPct: number | null;
  byMonth: { month: string; revenueCents: number; spentCents: number }[];
  /** By the ledger's times of day; `DAY` is the day's own expenses. */
  byDepartment: ({ type: string } & Profit)[];
};

export type HallRow = HallFigures & {
  id: string;
  name: string;
  section: string;
  kind: string;
  capacity: number;
  isActive: boolean;
  tables: number;
  fillPct: number | null;
  revenuePerGuestCents: number;
};

export type HallsRestaurant = {
  id: string;
  name: string;
  hasLedger: boolean;
  total: {
    count: number; guests: number;
    revenueCents: number; spentCents: number; balanceCents: number; marginPct: number | null;
    revenueUsdCents: number; spentUsdCents: number; balanceUsdCents: number;
  };
  halls: HallRow[];
  noHall: HallFigures;
  orders: { count: number; revenueCents: number };
};

export type HallsReport = { hasUsd: boolean; restaurants: HallsRestaurant[] };

export type MenuRow = {
  id: string;
  name: string;
  category: string;
  restaurantId: string | null;
  priceCents: number;
  priceCentsSmallBanquet: number;
  priceCentsCatering: number;
  disabledBanquet: boolean;
  disabledSmallBanquet: boolean;
  disabledCatering: boolean;
  isActive: boolean;
  isOutOfStock: boolean;
  isBestseller: boolean;
  tabletStatus: string;
  hasPhoto: boolean;
  bookedTimes: number;
  bookedQuantity: number;
  bookedRevenueCents: number;
  orderedTimes: number;
  orderedQuantity: number;
  orderedRevenueCents: number;
  demand: number;
  demandRevenueCents: number;
};

export type MenuReport = {
  totals: {
    dishes: number; active: number; outOfStock: number; bestsellers: number;
    withoutPhoto: number; offBanquet: number; offSmallBanquet: number;
    offCatering: number; neverChosen: number;
  };
  byCategory: {
    category: string; dishes: number; active: number; outOfStock: number; withPhoto: number;
    demand: number; demandRevenueCents: number; averagePriceCents: number;
  }[];
  items: MenuRow[];
};

export type WaiterRow = {
  id: string | null;
  username: string;
  restaurantId: string | null;
  orders: number;
  revenueCents: number;
  tables: number;
  averageOrderCents: number;
  lastClosedAt: string | null;
  /** The account is gone; its closed orders are not. */
  former: boolean;
};

export type StaffReport = {
  waiters: WaiterRow[];
  total: { orders: number; revenueCents: number };
  roster: { role: string; count: number }[];
  staffCount: number;
  unmeasuredRoles: string[];
};

export type ScopeReport = {
  restaurants: {
    id: string; name: string; address: string | null; logoUrl: string | null;
    company: { id: string; name: string } | null;
    modules: { banquet: boolean; catering: boolean; addons: boolean };
  }[];
  counts: { tableCategories: number; extraServices: number; reviews: number; invitations: number };
};

export type CalendarBooking = {
  id: string;
  eventNumber: number;
  eventDate: string;
  status: string;
  section: string;
  eventType: string | null;
  customerName: string;
  guestCount: number;
  childrenCount: number;
  hallId: string | null;
  restaurantId: string | null;
  wholeHall: boolean;
  /** Labels of the floor tables it holds; empty for a booking with none. */
  tables: string[];
  invoicedCents: number;
  collectedCents: number;
  outstandingCents: number;
};

export type CalendarDay = {
  date: string;
  /** False when nobody entered this day in the ledger — NOT a zero balance. */
  recorded: boolean;
  closed: boolean;
  ledger: Profit;
  byDepartment: (Profit & { type: string; guests: number })[];
  orders: { count: number; revenueCents: number };
  /** Ledger revenue + order revenue, the P&L tab's own headline rule. */
  revenueCents: number;
  spentCents: number;
  balanceCents: number;
  marginPct: number | null;
  revenueUsdCents: number;
  spentUsdCents: number;
  balanceUsdCents: number;
};

export type CalendarReport = {
  month: string;
  range: { from: string; to: string; fromKey: string; toKey: string };
  ledgerManagers: { id: string; username: string; restaurantId: string | null }[];
  /** One flag for the month: dollar figures everywhere or nowhere. */
  hasUsd: boolean;
  areas: { id: string; name: string; section: string; kind: string; restaurantId: string | null; isActive: boolean }[];
  bookings: CalendarBooking[];
  days: CalendarDay[];
};

export type OverviewBookings = {
  bookings: number; cancelled: number; guests: number;
  invoicedCents: number; collectedCents: number; outstandingCents: number;
};
export type OverviewProfit = {
  revenueCents: number; spentCents: number; balanceCents: number;
  revenueUsdCents: number; spentUsdCents: number; balanceUsdCents: number;
};
/** The three systems side by side (report.overview.ts): sales, and beside them profit. */
export type OverviewReport = {
  range: { fromKey: string; toKey: string };
  banquet: OverviewBookings;
  smallBanquet: OverviewBookings;
  dining: { orders: number; revenueCents: number; averageCents: number };
  salesCents: number;
  /** Null when nobody keeps an expense ledger in any restaurant covered. */
  profit: OverviewProfit | null;
  hasUsd: boolean;
  withoutLedger: number;
  previous: {
    salesCents: number; banquetCents: number; smallBanquetCents: number; diningCents: number;
    balanceCents: number | null;
  };
  byMonth: { month: string; banquetCents: number; smallBanquetCents: number; diningCents: number }[];
  restaurants: {
    id: string; name: string; company: string | null;
    salesCents: number; banquetCents: number; smallBanquetCents: number; diningCents: number;
    outstandingCents: number; bookings: number; orders: number;
    profit: OverviewProfit | null;
  }[];
};

/** What became of the bookings begun in a period (report.funnel.ts). */
export type FunnelFate = 'booked' | 'cancelled' | 'unfinished' | 'deleted';
type FunnelCounts = { started: number } & Record<FunnelFate, number>;
export type FunnelReport = FunnelCounts & {
  inProgress: number;
  /** Unfinished and deleted ones are known only from this moment on. */
  trackedSince: string | null;
  steps: { step: string; count: number }[];
  restaurants: ({ id: string; name: string } & FunnelCounts)[];
  lost: {
    id: string; fate: Exclude<FunnelFate, 'booked'>; restaurantId: string; section: string; number: number | null;
    customerName: string | null; customerPhone: string | null; eventDate: string | null; begunAt: string;
    by: string | null; step: string | null;
  }[];
};

export const reportService = {
  async funnel(filters: ReportFilters): Promise<FunnelReport> {
    const { data } = await httpClient.get('/reports/funnel', { params: params(filters) });
    return data;
  },
  async overview(filters: ReportFilters): Promise<OverviewReport> {
    const { data } = await httpClient.get('/reports/overview', { params: params(filters) });
    return data;
  },
  /**
   * One month of the calendar. Takes a MONTH, not the page's range: the grid is
   * a month, and the range chips above it are a different question.
   */
  async calendar(restaurantId: string | undefined, month: string): Promise<CalendarReport> {
    const { data } = await httpClient.get('/reports/calendar', {
      params: { ...params({ restaurantId }), month },
    });
    return data;
  },
  async scope(filters: ReportFilters): Promise<ScopeReport> {
    const { data } = await httpClient.get('/reports/scope', { params: params(filters) });
    return data;
  },
  async finance(filters: ReportFilters): Promise<FinanceReport> {
    const { data } = await httpClient.get('/reports/finance', { params: params(filters) });
    return data;
  },
  async halls(filters: ReportFilters): Promise<HallsReport> {
    const { data } = await httpClient.get('/reports/halls', { params: params(filters) });
    return data;
  },
  async menu(filters: ReportFilters): Promise<MenuReport> {
    const { data } = await httpClient.get('/reports/menu', { params: params(filters) });
    return data;
  },
  async staff(filters: ReportFilters): Promise<StaffReport> {
    const { data } = await httpClient.get('/reports/staff', { params: params(filters) });
    return data;
  },
};
