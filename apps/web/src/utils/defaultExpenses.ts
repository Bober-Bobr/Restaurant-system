import type { DayEvent, DefaultExpenseLine } from '../types/domain';

/** What the ledger and the editor of the default expenses both need to know. */

export const DEFAULT_KINDS: DefaultExpenseLine['kind'][] = ['PRODUCT', 'SALARY', 'ADDITIONAL'];

type Spending = Pick<DayEvent, 'products' | 'salaries' | 'additionals'>;

/** A department's spending as default lines, in the order the page shows them. */
export function linesOf(event: Spending): DefaultExpenseLine[] {
  const simple = (kind: DefaultExpenseLine['kind']) => (one: DayEvent['salaries'][number]): DefaultExpenseLine => ({
    kind, name: one.name, quantity: 0, unit: 'kg',
    amountSum: one.amountSum, amountUsdCents: one.amountUsdCents ?? 0, hall: one.hall ?? null,
  });
  return [
    ...event.products.map((one) => ({ ...simple('PRODUCT')(one), quantity: one.quantity, unit: one.unit })),
    ...event.salaries.map(simple('SALARY')),
    ...event.additionals.map(simple('ADDITIONAL')),
  ];
}

/**
 * Nothing spent: no lines, or only names carried over from the day before. The
 * server refuses to apply a default over anything else (its own copy of this rule
 * is the API's utils/expenseDefaults.ts; the two are held together by a test).
 */
export const isUnfilled = (event: Spending): boolean =>
  linesOf(event).every((one) => one.amountSum === 0 && one.amountUsdCents === 0 && one.quantity === 0);
