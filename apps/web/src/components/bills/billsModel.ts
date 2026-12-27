import type { Event, EventActivity, Hall, MenuItem, TableCategory } from '../../types/domain';
import { invoicePaidCents, invoiceTotalCents, isBlankBooking, isOverdueDebt, isPendingDebt, owedCents } from '../../utils/invoice';

/**
 * The invoices of one restaurant and one section, as a list. A bill IS the
 * booking: there is no invoice record that could disagree with it.
 */

export type Bill = Event;
export type BillPrint = {
  event: Event; menuItems: MenuItem[]; tableCategories: TableCategory[]; halls: Hall[];
  activity: EventActivity[] | null; restaurantName: string | null; restaurantLogoUrl: string | null;
};
export type BillActions = {
  addPayment: (bill: Bill, amountCents: number) => Promise<unknown>;
  removePayment: (bill: Bill, paymentId: string) => Promise<unknown>;
  addAdjustment: (bill: Bill, amountCents: number, comment: string) => Promise<unknown>;
  setDeadline: (bill: Bill, iso: string | null) => Promise<unknown>;
  close: (bill: Bill) => Promise<unknown>;
  printData: (bill: Bill) => Promise<BillPrint>;
};

export const billKey = (bill: Bill): string => String(bill.id);

export type BillFilter = 'ALL' | 'OPEN' | 'DEBT_OVERDUE' | 'DEBT_PENDING' | 'PAID' | 'CANCELLED';
export type BillQuery = { filter: BillFilter; month: string; search: string };

// 'YYYY-MM' of an event's date (local time), or null when it has none.
export const billMonth = (iso: string | null | undefined): string | null => {
  const at = new Date(iso ?? '');
  return Number.isNaN(at.getTime()) ? null : `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;
};

const digits = (text: string | null | undefined) => (text ?? '').replace(/\D/g, '');

/** By number (from its first digits), by any part of a phone number, or by name. */
export function matchesSearch(bill: Bill, search: string): boolean {
  const text = search.trim().toLowerCase();
  if (!text) return true;
  if (text.startsWith('#')) return String(bill.id).startsWith(digits(text));
  const names = [bill.customerName, bill.secondCustomerName].join(' ').toLowerCase();
  if (names.includes(text)) return true;
  const number = digits(text);
  // A name with a digit in it is still a name.
  if (!number || /\p{L}/u.test(text)) return false;
  return String(bill.id).startsWith(number)
    || (number.length >= 3 && [bill.customerPhone, bill.secondCustomerPhone].some((phone) => digits(phone).includes(number)));
}

function inFilter(bill: Bill, filter: BillFilter): boolean {
  if (filter === 'OPEN') return bill.status !== 'COMPLETED' && bill.status !== 'CANCELLED';
  if (filter === 'PAID') return bill.status === 'COMPLETED';
  if (filter === 'CANCELLED') return bill.status === 'CANCELLED';
  if (filter === 'DEBT_OVERDUE') return isOverdueDebt(bill);
  if (filter === 'DEBT_PENDING') return isPendingDebt(bill);
  return true;
}

/** Everything the list is of, before the status filter: the counts on the buttons are of these. */
export function scopedBills(bills: Bill[], { month, search }: Omit<BillQuery, 'filter'>): Bill[] {
  return bills.filter((bill) => !isBlankBooking(bill)
    && (!month || billMonth(bill.eventDate) === month)
    && matchesSearch(bill, search));
}

/** What is coming first, nearest first; then what has been, latest first. */
export function splitByToday(bills: Bill[], filter: BillFilter, now = new Date()): { ahead: Bill[]; past: Bill[] } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const at = (bill: Bill) => new Date(bill.eventDate).getTime();
  const kept = bills.filter((bill) => inFilter(bill, filter));
  return {
    ahead: kept.filter((bill) => at(bill) >= today).sort((a, b) => at(a) - at(b)),
    past: kept.filter((bill) => !(at(bill) >= today)).sort((a, b) => at(b) - at(a)),
  };
}

/** What the bills on screen add up to, by the rules of the ledger and the owner's reports. */
export function billTotals(bills: Bill[]) {
  const live = bills.filter((bill) => bill.status !== 'CANCELLED');
  const sum = (list: Bill[], of: (bill: Bill) => number) => list.reduce((total, bill) => total + of(bill), 0);
  return {
    count: live.length,
    invoicedCents: sum(live, invoiceTotalCents),
    collectedCents: sum(live, invoicePaidCents),
    owedCents: sum(live, owedCents),
    /** Paid on bookings since cancelled: in no other total, so it is said on its own. */
    heldCents: sum(bills.filter((bill) => bill.status === 'CANCELLED'), invoicePaidCents),
  };
}
