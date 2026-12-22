import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A booking's price has one home, its invoice, and three pages show it: the
 * Invoices page, the expense ledger and the owner's reports. The arithmetic is
 * ledgerCases.ts and the API's ledgerBookings.test.ts; these read the pages for
 * the ways they used to stop agreeing.
 */
const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');
const invoices = src('pages/AdminInvoicesPage.tsx');
const ledger = src('pages/ExpenseLedgerPage.tsx');
const reports = src('pages/OwnerReportsPage.tsx');

describe('changing a booking’s total', () => {
  it('is one editor on both pages, so they refuse the same things', () => {
    for (const page of [invoices, ledger]) expect(page).toContain('<AdjustTotal');
    expect(invoices).toContain('eventService.addAdjustment(event.id, amountCents, comment)');
    expect(ledger).toContain('expenseService.adjustBooking(booking.id, amountCents, comment)');
  });

  it('the ledger offers no second price over the bookings', () => {
    // The hand-typed total stays for a department with no bookings only.
    expect(ledger).toMatch(/bookings\.length > 0\s*\? <BookedTotals[\s\S]{0,400}: <ManualGuestsField/);
  });

  it('rounding down is recorded, not a tick only this page can see', () => {
    expect(invoices).not.toContain('roundedIds');
    expect(invoices).toMatch(/dir: 'down', amountCents: roundOff/);
    // Never below what the guest has paid, which the server would refuse.
    expect(invoices).toContain('exactTotal - roundOff >= invoicePaidCents(event)');
  });
});

describe('a page left open catches up by itself', () => {
  it('the ledger, the accounts and every report re-read on a timer', () => {
    for (const page of [ledger, src('pages/AccountsPage.tsx')]) expect(page).toContain('refetchInterval: REFRESH_MS');
    expect(reports.match(/refetchInterval: REFRESH_MS/g)).toHaveLength(3);
  });
});

describe('the kiosk opens each page at its top', () => {
  const hook = src('utils/useScrollTop.ts');
  it('from the shell both kiosk pages share', () => {
    expect(src('app/TabletLayout.tsx')).toMatch(/^\s*useScrollTop\(\);/m);
  });
  it('at once, and before the page is painted', () => {
    // index.css makes scrolling smooth: without `instant` the guest watches the
    // whole Summary run past.
    expect(hook).toContain("behavior: 'instant'");
    expect(hook).toContain('useLayoutEffect(() =>');
  });
});
