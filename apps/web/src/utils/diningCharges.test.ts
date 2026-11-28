import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ENTERTAINMENT_TIERS_CENTS, SERVICE_CHARGE_PERCENT, diningSummary, entertainmentFor, serviceChargeCents } from './diningCharges';
import { adjustmentProblem, nextTotalCents } from './invoiceAdjust';

describe('a service order\'s charges', () => {
  it('the service charge is 15% of the dishes', () => {
    expect(SERVICE_CHARGE_PERCENT).toBe(15);
    expect(serviceChargeCents(1_000_000_00)).toBe(150_000_00);
    expect(serviceChargeCents(0)).toBe(0);
  });

  it('rounds the charge to a whole so\'m', () => {
    expect(serviceChargeCents(333_33) % 100).toBe(0);
  });

  it('offers exactly the four tiers: 5 000, 10 000, 15 000 and 20 000 so\'m per guest', () => {
    expect([...ENTERTAINMENT_TIERS_CENTS]).toEqual([5_000_00, 10_000_00, 15_000_00, 20_000_00]);
  });

  it('prices a tier per guest, and refuses a rate that is not a tier', () => {
    expect(entertainmentFor(10_000_00, 40)).toEqual({ ratePerPersonCents: 10_000_00, guests: 40, totalCents: 400_000_00 });
    expect(entertainmentFor(12_345_00, 40)).toBeNull();
    expect(entertainmentFor(null, 40)).toBeNull();
  });

  it('the summary adds dishes, charge and show', () => {
    const sum = diningSummary(1_000_000_00, 5_000_00, 20);
    expect(sum.totalCents).toBe(1_000_000_00 + 150_000_00 + 100_000_00);
    expect(diningSummary(1_000_000_00, null, 20).entertainment).toBeNull();
  });
});

describe('the booking wizard\'s summary', () => {
  const wizard = readFileSync(resolve(__dirname, '../pages/BookingWizardPage.tsx'), 'utf8');
  const summary = readFileSync(resolve(__dirname, '../pages/BookingSummaryStage.tsx'), 'utf8');

  it('every ending closes on the summary stage', () => {
    expect(wizard).toContain("kind === 'skip' ? [1, 2, 3, 5] : [1, 2, 3, 4, 5]");
  });

  it('the basket does not place the order — the summary does', () => {
    expect(wizard).toMatch(/onPlace=\{\(order\) => \{[^}]*stage: 5/);
    expect(wizard).toContain('void placeOrder(draft.order, draft.showRateCents)');
  });

  it('Confirm waits on a show-and-music tier', () => {
    expect(summary).toMatch(/disabled=\{busy \|\| rateCents == null/);
  });

  it('the placed order records both charges on the booking', () => {
    expect(wizard).toContain('serviceChargeCents: serviceChargeCents(dishesCents)');
    expect(wizard).toMatch(/entertainment,\n/);
  });
});

describe('changing an invoice total', () => {
  it('an increase needs a reason; a decrease does not', () => {
    expect(adjustmentProblem(1000, 0, 500, '')).toBe('reason');
    expect(adjustmentProblem(1000, 0, 500, '  ')).toBe('reason');
    expect(adjustmentProblem(1000, 0, 500, 'extra cake')).toBeNull();
    expect(adjustmentProblem(1000, 0, -500, '')).toBeNull();
  });

  it('a decrease may not go below what has been paid, nor below zero', () => {
    expect(adjustmentProblem(1000, 800, -300, '')).toBe('below_paid');
    expect(adjustmentProblem(1000, 0, -1500, '')).toBe('negative');
    expect(adjustmentProblem(1000, 0, 0, 'x')).toBe('zero');
  });

  it('previews before → after', () => {
    expect(nextTotalCents(1000, 250)).toBe(1250);
    expect(nextTotalCents(1000, -250)).toBe(750);
  });
});
