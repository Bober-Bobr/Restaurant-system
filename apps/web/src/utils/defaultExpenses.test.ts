import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isUnfilled, linesOf } from './defaultExpenses';

vi.mock('../../../api/src/db/prisma', () => ({ prisma: {} }));
const api = await import('../../../api/src/utils/expenseDefaults');

const line = (name: string, amountSum = 0, over = {}) => ({ id: name, name, amountSum, amountUsdCents: 0, hall: null, ...over });
const CASES = {
  empty: { products: [], salaries: [], additionals: [] },
  'names only': { products: [{ ...line('Rice'), quantity: 0, unit: 'kg' }], salaries: [line('Ali')], additionals: [] },
  'a quantity and no price': { products: [{ ...line('Rice'), quantity: 5, unit: 'kg' }], salaries: [], additionals: [] },
  'dollars only': { products: [], salaries: [line('Ali', 0, { amountUsdCents: 5000 })], additionals: [] },
  all: { products: [{ ...line('Rice', 90), quantity: 5, unit: 'l' }], salaries: [line('Ali', 10, { hall: 'h' })], additionals: [line('Gas', 7)] },
};

describe('default expenses: the page and the server agree', () => {
  for (const [name, event] of Object.entries(CASES)) {
    it(name, () => {
      expect(isUnfilled(event as never)).toBe(api.isUnfilled(event as never));
      expect(linesOf(event as never)).toEqual(api.linesOf(event as never));
    });
  }
  it('names alone are not spending; anything else is', () => {
    expect(Object.values(CASES).map((one) => isUnfilled(one as never))).toEqual([true, true, false, false, false]);
  });
});

describe('the open department of the ledger', () => {
  const page = readFileSync(join(__dirname, '../pages/ExpenseLedgerPage.tsx'), 'utf8');
  const panel = page.slice(page.indexOf('const EventPanel ='), page.indexOf('/** 24-hour local time'));
  const income = panel.slice(panel.indexOf('<Side tone="income"'), panel.indexOf('</Side>'));
  const expense = panel.slice(panel.indexOf('<Side tone="expense"'), panel.lastIndexOf('</Side>'));

  it('has income in one frame and spending in the other', () => {
    for (const key of ["t('booking')", "t('services_revenue')"]) { expect(income).toContain(key); expect(expense).not.toContain(key); }
    for (const key of ["t('product_expenses')", "t('employee_salaries')", "t('additional_expenses')", '<DefaultActions']) {
      expect(expense).toContain(key); expect(income).not.toContain(key);
    }
  });
  it('never clears or replaces anything without asking', () => {
    const actions = readFileSync(join(__dirname, '../components/expense/DefaultActions.tsx'), 'utf8');
    expect(actions).toMatch(/window\.confirm\(t\('def_clear_confirm'[^\n]*run\.mutate\('clear'\)/);
    expect(actions).toMatch(/window\.confirm\(t\('def_replace_confirm'[^\n]*run\.mutate\('save'\)/);
  });
});
