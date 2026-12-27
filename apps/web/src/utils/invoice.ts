import type { Event } from '../types/domain';

// ── Shared invoice math ─────────────────────────────────────────────────────
// Used by the Invoices page and the debt notifications so both always agree.

/** A stored money figure, or null — a hand-edited JSON row must not be able to invent one. */
const centsIn = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;

/**
 * Total billable price of an event, in three parts (mirrored in the API's
 * utils/invoice.ts, held together by invoiceAgreement.test.ts):
 *
 *   1. the AGREED total the kiosk confirmed (`menuConfig.invoiceTotalCents`:
 *      package, extras, children, services, discount or manual figure already
 *      applied) — or, with none stored, the package rate × guests;
 *   2. the dishes typed on the Events page (`selections`);
 *   3. a service order's total (`menuConfig.diningOrder.totalCents`), plus
 *      its service charge and show-and-music fee;
 *
 * then every adjustment made on the Invoices page, signed.
 *
 * Part 1 used to be the package rate alone, so every booking priced in the
 * kiosk or by a service order showed a total of zero, and every payment on it
 * was refused as more than the balance.
 */
type DiningConfig = {
  totalCents?: unknown;
  serviceChargeCents?: unknown;
  entertainment?: { totalCents?: unknown } | null;
} | null | undefined;

/** A service order's money: its dishes, its 15% service charge and its show-and-music fee. */
export function diningOrderCents(order: DiningConfig): number {
  if (!order) return 0;
  return (centsIn(order.totalCents) ?? 0)
    + (centsIn(order.serviceChargeCents) ?? 0)
    + (centsIn(order.entertainment?.totalCents) ?? 0);
}

/** The total agreed in the kiosk, which replaces package × guests; null when there was none. */
export const agreedTotalCents = (event: Event): number | null =>
  centsIn((event.menuConfig as { invoiceTotalCents?: unknown } | null)?.invoiceTotalCents);

/** The total BEFORE any adjustment made on the Invoices page. */
export function baseInvoiceTotalCents(event: Event): number {
  const config = (event.menuConfig ?? null) as
    { invoiceTotalCents?: unknown; diningOrder?: DiningConfig } | null;
  const agreed = centsIn(config?.invoiceTotalCents);
  const tableRate = agreed ?? (event.tableCategory?.ratePerPerson ?? 0) * event.guestCount;
  const dishes = (event.selections ?? []).reduce((sum, s) => sum + s.quantity * s.unitPriceCents, 0);
  return tableRate + dishes + diningOrderCents(config?.diningOrder);
}

/** The sum of every adjustment, signed (an adjustment may raise or lower the total). */
export function adjustmentsCents(event: Pick<Event, 'adjustments'>): number {
  return (event.adjustments ?? []).reduce((sum, a) => sum + a.amountCents, 0);
}

/**
 * The invoice total: the base total plus every adjustment, never below zero.
 * Adjustments are the Invoices page's "change the total" history
 * (EventAdjustment); each one is a signed amount, and the server snapshots the
 * total before and after it.
 */
export function invoiceTotalCents(event: Event): number {
  return Math.max(0, baseInvoiceTotalCents(event) + adjustmentsCents(event));
}

/** Everything already paid: the deposit plus all partial payments. */
export function invoicePaidCents(event: Event): number {
  const deposit = event.depositCents ?? 0;
  const payments = (event.payments ?? []).reduce((sum, p) => sum + p.amountCents, 0);
  return deposit + payments;
}

/** Remaining balance (never negative). */
export function invoiceOutstandingCents(event: Event): number {
  return Math.max(0, invoiceTotalCents(event) - invoicePaidCents(event));
}

/**
 * The event has happened and its invoice is still short.
 *
 * A **closed** invoice is not a debt, whatever its arithmetic says. Closing now
 * requires the money to be in (`isFullyPaid`), but invoices closed before that
 * rule existed can still carry a stale balance, and those were turning up under
 * both debt filters and on the Notifications page. The Invoices page had always
 * excluded them from its own row badge; the rule belongs here, once, so every
 * caller agrees.
 *
 * Cancelled is excluded for the plainer reason that nobody owes for an event
 * that did not happen.
 */
export function isDebt(event: Event, now: Date = new Date()): boolean {
  if (event.status === 'CANCELLED' || event.status === 'COMPLETED') return false;
  return new Date(event.eventDate).getTime() <= now.getTime() && invoiceOutstandingCents(event) > 0;
}

/** Debt whose admin-set settlement deadline has passed → surfaces as a notification. */
export function isOverdueDebt(event: Event, now: Date = new Date()): boolean {
  if (!isDebt(event, now)) return false;
  if (!event.debtDeadline) return false;
  return new Date(event.debtDeadline).getTime() < now.getTime();
}

/**
 * A debt that is not late yet: the deadline is still ahead, or nobody set one.
 *
 * **No deadline counts as not-yet-due, not as overdue.** A debt nobody has put a
 * date on is money still owed, and it used to appear nowhere at all — it was
 * invisible to the Notifications page, which asks only for overdue ones, and it
 * cannot become overdue on its own because `isOverdueDebt` needs a date to
 * compare. Those are the debts most likely to be forgotten, which is exactly why
 * they belong on the same screen.
 *
 * Together with `isOverdueDebt` this partitions the debts: every debt is one or
 * the other, and never both.
 */
export function isPendingDebt(event: Event, now: Date = new Date()): boolean {
  if (!isDebt(event, now)) return false;
  return !isOverdueDebt(event, now);
}

/** All events with a past-due, unpaid debt (for the Notifications page/bell). */
export function overdueDebtEvents(events: Event[], now: Date = new Date()): Event[] {
  return events.filter((e) => isOverdueDebt(e, now));
}

/** Debts still within their deadline, or with none set (Notifications page). */
export function pendingDebtEvents(events: Event[], now: Date = new Date()): Event[] {
  return events.filter((e) => isPendingDebt(e, now));
}

/**
 * Is the invoice settled in full?
 *
 * An invoice is closed when the money is in, not when someone says so. The
 * deposit and every partial payment count towards it — see `invoicePaidCents`.
 */
export function isFullyPaid(event: Event): boolean {
  return invoiceOutstandingCents(event) === 0;
}

/**
 * What is still OWED: nothing on a cancelled booking, whose invoice is void, nor
 * on a closed one, which was settled when it was closed. The API's copy is what
 * the owner's reports add up (invoiceAgreement.test.ts).
 */
export function owedCents(event: Event): number {
  return event.status === 'CANCELLED' || event.status === 'COMPLETED' ? 0 : invoiceOutstandingCents(event);
}

/** A form somebody opened and left: nobody's name, no phone and no money. Not a booking. */
export function isBlankBooking(event: Event): boolean {
  return !event.customerName?.trim() && !event.customerPhone?.trim()
    && invoiceTotalCents(event) === 0 && invoicePaidCents(event) === 0;
}
