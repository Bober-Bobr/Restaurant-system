import { z } from 'zod';
import { DEPARTMENTS } from '../../utils/ledgerBookings.js';
import { MAX_USD_CENTS } from '../../utils/ledgerMoney.js';

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

// Whole so'm; capped at one billion so values stay within the 32-bit Int range.
const MAX_SUM = 1_000_000_000;
const sum = z.number().int().min(0).max(MAX_SUM);

/**
 * The same amount in DOLLARS, as US cents — a second figure beside the so'm
 * one, never a conversion of it (utils/ledgerMoney.ts). Capped at a million
 * dollars, which in cents is still comfortably inside a 32-bit Int.
 */
const usdCents = z.number().int().min(0).max(MAX_USD_CENTS);

/** Null = automatic, 'ALL' = the whole restaurant, else a hall (utils/ledgerHalls.ts). */
const hall = z.string().min(1).max(40).nullable().optional();

export const createDaySchema = z.object({
  date: dateString.optional()
});

export const updateDaySchema = z.object({
  allocatedSum: sum.optional(),
  report: z.string().max(5000).nullable().optional()
});

export const updateEventSchema = z.object({
  bookingName: z.string().max(120).nullable().optional(),
  guestCount: z.number().int().min(0).max(1_000_000).optional(),
  pricePerGuestSum: sum.optional(),
  pricePerGuestUsdCents: usdCents.optional(),
  report: z.string().max(5000).nullable().optional(),
  // Manual override of the guest revenue, per currency. Explicit null clears
  // that currency's override; omitting it leaves the current value be.
  manualGuestsSum: sum.nullable().optional(),
  manualGuestsUsdCents: usdCents.nullable().optional(),
  hall
});

export const createProductSchema = z.object({
  name: z.string().min(1).max(120),
  quantity: z.number().min(0).max(1_000_000).optional(),
  unit: z.string().min(1).max(20).optional(),
  amountSum: sum.optional(),
  amountUsdCents: usdCents.optional(),
  hall
});

export const updateProductSchema = createProductSchema.partial();

// Salaries and additional expenses share the same { name, amountSum } shape.
export const createLineSchema = z.object({
  name: z.string().min(1).max(120),
  amountSum: sum.optional(),
  amountUsdCents: usdCents.optional(),
  hall
});

export const updateLineSchema = createLineSchema.partial();

export const DEFAULT_KINDS = ['PRODUCT', 'SALARY', 'ADDITIONAL'] as const;

/**
 * One line of a department's default expenses. Spending only: services are
 * money coming in, and no day is known to have any.
 */
export const defaultLineSchema = z.object({
  kind: z.enum(DEFAULT_KINDS),
  name: z.string().trim().min(1).max(120),
  quantity: z.number().min(0).max(1_000_000).default(0),
  unit: z.string().min(1).max(20).default('kg'),
  amountSum: sum.default(0),
  amountUsdCents: usdCents.default(0),
  hall: z.string().min(1).max(40).nullable().default(null)
});
export type DefaultLine = z.infer<typeof defaultLineSchema>;

export const saveDefaultSchema = z.object({ lines: z.array(defaultLineSchema).max(200) });
export const departmentSchema = z.object({ type: z.enum(DEPARTMENTS) });

export const idSchema = z.object({ id: z.string().cuid() });
export const eventIdSchema = z.object({ eventId: z.string().cuid() });

export const pdfSelectionSchema = z.object({
  dayIds: z.array(z.string().cuid()).min(1).max(366)
});

// Export only the chosen event departments within a single day.
export const pdfEventsSchema = z.object({
  dayId: z.string().cuid(),
  eventIds: z.array(z.string().cuid()).min(1).max(20)
});
