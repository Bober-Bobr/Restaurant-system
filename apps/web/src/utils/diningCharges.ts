import type { DiningEntertainment } from '../types/domain';

/**
 * The two charges a Small Banquets SERVICE ORDER carries on top of its dishes.
 *
 *   · a SERVICE CHARGE of 15% of the dishes, added automatically;
 *   · a SHOW-AND-MUSIC fee, per guest, at one of four tiers that the booking's
 *     summary step makes the supervisor choose — the booking cannot be
 *     confirmed without one.
 *
 * Both are written onto `menuConfig.diningOrder` when the order is placed
 * (`serviceChargeCents`, `entertainment`), and that stored figure is what the
 * invoice, the Invoices page and the PDF read — the same as the dishes'
 * `totalCents` — so a later change of rate here never re-prices an evening
 * already agreed. The banquet section has neither: its price is the package.
 *
 * Money in tiyin, like every price here (100 tiyin = 1 so'm).
 */
export const SERVICE_CHARGE_PERCENT = 15;

/** 5 000 · 10 000 · 15 000 · 20 000 so'm per guest. */
export const ENTERTAINMENT_TIERS_CENTS = [500_000, 1_000_000, 1_500_000, 2_000_000] as const;

/** 15% of the dishes, rounded to a whole so'm. */
export function serviceChargeCents(dishesCents: number): number {
  return Math.round((Math.max(0, dishesCents) * SERVICE_CHARGE_PERCENT) / 100 / 100) * 100;
}

/** The fee for a tier, or null when the rate is not one of the four. */
export function entertainmentFor(ratePerPersonCents: number | null, guests: number): DiningEntertainment | null {
  if (ratePerPersonCents == null || !(ENTERTAINMENT_TIERS_CENTS as readonly number[]).includes(ratePerPersonCents)) return null;
  const g = Math.max(0, Math.floor(guests));
  return { ratePerPersonCents, guests: g, totalCents: ratePerPersonCents * g };
}

export type DiningSummary = {
  dishesCents: number;
  serviceChargeCents: number;
  entertainment: DiningEntertainment | null;
  totalCents: number;
};

/** Dishes + service charge + show-and-music: what the summary shows and the invoice bills. */
export function diningSummary(dishesCents: number, ratePerPersonCents: number | null, guests: number): DiningSummary {
  const charge = serviceChargeCents(dishesCents);
  const entertainment = entertainmentFor(ratePerPersonCents, guests);
  return {
    dishesCents,
    serviceChargeCents: charge,
    entertainment,
    totalCents: dishesCents + charge + (entertainment?.totalCents ?? 0),
  };
}
