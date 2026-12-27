import { ledgerSlot } from './ledgerBookings.js';

/**
 * Default expenses: the lines a department starts a new day with.
 *
 * Kept per Restaurant Manager and per department. They are filled in when a day
 * is created, and when a booking first lands on a department, and only ever into
 * one with no expenses. `DayEvent.defaultsAt` records that it happened (or that
 * somebody cleared them), so a department emptied on purpose stays empty.
 */

export type DefaultLine = {
  kind: 'PRODUCT' | 'SALARY' | 'ADDITIONAL';
  name: string; quantity: number; unit: string;
  amountSum: number; amountUsdCents: number; hall: string | null;
};

type Line = { name: string; amountSum: number; amountUsdCents: number; hall?: string | null };
type Lines = { products: (Line & { quantity: number; unit: string })[]; salaries: Line[]; additionals: Line[] };

/** Today at the restaurant. */
export const ledgerToday = (now = new Date()) => ledgerSlot(now).date;

const simple = (kind: DefaultLine['kind']) => (one: Line): DefaultLine => ({
  kind, name: one.name, quantity: 0, unit: 'kg', amountSum: one.amountSum, amountUsdCents: one.amountUsdCents, hall: one.hall ?? null,
});

/** A department's spending as default lines, in the order the page shows them. */
export function linesOf(event: Lines): DefaultLine[] {
  return [
    ...event.products.map((one) => ({ ...simple('PRODUCT')(one), quantity: one.quantity, unit: one.unit })),
    ...event.salaries.map(simple('SALARY')),
    ...event.additionals.map(simple('ADDITIONAL')),
  ];
}

/** Nothing spent: no lines, or only names carried over from the day before. */
export const isUnfilled = (event: Lines) =>
  linesOf(event).every((one) => one.amountSum === 0 && one.amountUsdCents === 0 && one.quantity === 0);

const key = (one: DefaultLine) =>
  [one.kind, one.name, one.kind === 'PRODUCT' ? one.quantity : 0, one.kind === 'PRODUCT' ? one.unit : '', one.amountSum, one.amountUsdCents, one.hall ?? ''].join('\u0001');

/** Whether a department still holds exactly these lines, so nobody has worked on it. */
export function isUntouched(event: Lines, lines: DefaultLine[]): boolean {
  const have = linesOf(event).map(key).sort();
  const want = lines.map(key).sort();
  return have.length === want.length && have.every((one, i) => one === want[i]);
}

type Day = { date: string; isClosed: boolean; events: (Lines & { id: string; type: string; defaultsAt: Date | null; bookings: unknown[] })[] };

/**
 * The departments to fill in by themselves: with a booking, no expenses, never
 * filled or cleared, and not from before the default was first written.
 */
export function toFill(days: Day[], defaults: { type: string; createdAt: Date }[]): { id: string; type: string }[] {
  const since = new Map(defaults.map((one) => [one.type, ledgerToday(one.createdAt)]));
  return days.filter((day) => !day.isClosed).flatMap((day) => day.events
    .filter((event) => {
      const from = since.get(event.type);
      return from !== undefined && day.date >= from && !event.defaultsAt && event.bookings.length > 0 && isUnfilled(event);
    })
    .map((event) => ({ id: event.id, type: event.type })));
}
