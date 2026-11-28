/**
 * The rules for changing an invoice's TOTAL on the Invoices page — checked
 * here so the page can say what is wrong before asking, and again by the
 * server (EventService.addAdjustment), which is what actually refuses.
 *
 *   · an INCREASE needs a reason — a bill that grew with nothing written down
 *     is the one a customer disputes;
 *   · a DECREASE may not take the total below what has already been paid, or
 *     the invoice would show money the restaurant appears to owe;
 *   · nothing below zero, and a zero change is no change.
 */
export type AdjustmentProblem = 'zero' | 'reason' | 'below_paid' | 'negative' | null;

export function adjustmentProblem(totalCents: number, paidCents: number, signedCents: number, reason: string): AdjustmentProblem {
  if (!Number.isFinite(signedCents) || signedCents === 0) return 'zero';
  if (signedCents > 0 && reason.trim().length === 0) return 'reason';
  const next = totalCents + signedCents;
  if (next < 0) return 'negative';
  if (signedCents < 0 && next < paidCents) return 'below_paid';
  return null;
}

/** The total after a change — what the preview shows as "before → after". */
export const nextTotalCents = (totalCents: number, signedCents: number) => Math.max(0, totalCents + signedCents);
