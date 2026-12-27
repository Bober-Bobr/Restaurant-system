import { EventStatus, EventType, Region } from '@prisma/client';
import { z } from 'zod';

const phoneValidators: Record<Region, RegExp> = {
  US: /^(\+1)?(\d{3})[-.\s]?(\d{3})[-.\s]?(\d{4})$/,
  CA: /^(\+1)?(\d{3})[-.\s]?(\d{3})[-.\s]?(\d{4})$/,
  GB: /^(\+44|44)?\d{10,11}$/,
  DE: /^(\+49|49)?[1-9]\d{6,14}$/,
  FR: /^(\+33|33|0)\d{9}$/,
  IT: /^(\+39|39)?\d{9,11}$/,
  ES: /^(\+34|34)?[6-9]\d{8}$/,
  RU: /^(\+7|8)(\d{10})$/,
  CN: /^(\+86|86)?1[3-9]\d{9}$/,
  JP: /^(\+81|81|0)\d{9,10}$/,
  KR: /^(\+82|82|0)1[0-9]\d{7,8}$/,
  AU: /^(\+61|61|0)[2-478]\d{8}$/,
  UZ: /^(\+998|998)?[-.\s]?\d{2}[-.\s]?\d{3}[-.\s]?\d{2}[-.\s]?\d{2}$/,
  EU: /^\+?[1-9]\d{1,14}$/
};

const phoneValidator = z.string().optional();

/**
 * The only cap left on a head count is the one the `Int` column imposes.
 *
 * It used to be a flat 5000 — a guess at "no banquet is bigger than this",
 * enforced nowhere but here, so a restaurant that typed a larger figure on the
 * tablet got "Unable to create event" with nothing on screen naming the field
 * that was refused. A number Postgres cannot store still has to be rejected
 * (an overflow is a 500, not a 400), so the bound is the column's rather than a
 * policy invented in this file.
 */
const MAX_INT4 = 2_147_483_647;

export const createEventSchema = z
  .object({
    // All core fields are optional so a completely blank event can be created
    // for later editing. Missing values are defaulted in the controller.
    // The attempt this booking came from (utils/bookingAttempts.ts).
    attemptId: z.string().uuid().optional(),
    customerName: z.string().max(120).optional(),
    customerPhone: phoneValidator,
    secondCustomerName: z.string().max(120).optional(),
    secondCustomerPhone: z.string().max(40).optional(),
    eventDate: z.string().datetime().optional(),
    guestCount: z.number().int().min(0).max(MAX_INT4).optional(),
    depositCents: z.number().int().min(0).optional(),
    status: z.nativeEnum(EventStatus).optional(),
    eventType: z.nativeEnum(EventType).optional(),
    region: z.nativeEnum(Region).optional(),
    hallId: z.string().cuid().optional(),
    tableCategoryId: z.string().cuid().optional(),
    childrenTableCategoryId: z.string().cuid().optional(),
    childrenCount: z.number().int().min(0).max(MAX_INT4).optional(),
    menuConfig: z.record(z.string(), z.any()).optional(),
    notes: z.string().max(2000).optional(),
    birthdayPersonName: z.string().max(120).optional(),
    brideName: z.string().max(120).optional(),
    groomName: z.string().max(120).optional(),
    honoreePersonName: z.string().max(120).optional(),
    // ── The floor map ──────────────────────────────────────────────────────
    // The tables this booking takes and how many sit at each, or the whole
    // area. The head count is derived from these (never trusted from the
    // client) and the clash rules live in modules/events/event.floorTables.ts.
    floorTables: z.array(z.object({
      floorTableId: z.string().cuid(),
      guestCount: z.number().int().min(0).max(MAX_INT4),
    })).max(200).optional(),
    wholeHall: z.boolean().optional()
  })
  .superRefine((data, ctx) => {
    if (data.customerPhone && data.region) {
      const validator = phoneValidators[data.region as Region];
      if (!validator.test(data.customerPhone)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['customerPhone'],
          message: `Invalid phone number format for region ${data.region}`
        });
      }
    }
  });

export const updateEventSchema = z
  .object({
    customerName: z.string().max(120).optional(),
    customerPhone: phoneValidator,
    secondCustomerName: z.string().max(120).optional(),
    secondCustomerPhone: z.string().max(40).optional(),
    eventDate: z.string().datetime().optional(),
    guestCount: z.number().int().min(0).max(MAX_INT4).optional(),
    depositCents: z.number().int().min(0).optional(),
    // Debt deadline: ISO datetime to set, null to clear.
    debtDeadline: z.string().datetime().nullable().optional(),
    status: z.nativeEnum(EventStatus).optional(),
    eventType: z.nativeEnum(EventType).optional(),
    region: z.nativeEnum(Region).optional(),
    hallId: z.string().cuid().optional(),
    tableCategoryId: z.string().cuid().optional(),
    childrenTableCategoryId: z.string().cuid().optional(),
    childrenCount: z.number().int().min(0).max(MAX_INT4).optional(),
    menuConfig: z.record(z.string(), z.any()).optional(),
    notes: z.string().max(2000).optional(),
    birthdayPersonName: z.string().max(120).optional(),
    brideName: z.string().max(120).optional(),
    groomName: z.string().max(120).optional(),
    honoreePersonName: z.string().max(120).optional(),
    // ── The floor map ──────────────────────────────────────────────────────
    // The tables this booking takes and how many sit at each, or the whole
    // area. The head count is derived from these (never trusted from the
    // client) and the clash rules live in modules/events/event.floorTables.ts.
    floorTables: z.array(z.object({
      floorTableId: z.string().cuid(),
      guestCount: z.number().int().min(0).max(MAX_INT4),
    })).max(200).optional(),
    wholeHall: z.boolean().optional()
  })
  .superRefine((data, ctx) => {
    if (data.customerPhone && data.region) {
      const validator = phoneValidators[data.region as Region];
      if (!validator.test(data.customerPhone)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['customerPhone'],
          message: `Invalid phone number format for region ${data.region}`
        });
      }
    }
  });

export const eventIdSchema = z.object({
  eventId: z.coerce.number().int().positive()
});

// Partial (installment) payment towards the invoice, in tiyin.
export const addPaymentSchema = z.object({
  amountCents: z.number().int().positive(),
  note: z.string().max(500).optional()
});

// A change to the invoice TOTAL, signed, in tiyin. Zero changes nothing and is
// refused. The comment is required for an increase — checked in the service,
// where the sign is known — and capped so the printed history stays a history.
export const addAdjustmentSchema = z.object({
  amountCents: z.number().int().refine((n) => n !== 0, 'An adjustment cannot be zero')
    .refine((n) => Math.abs(n) <= Number.MAX_SAFE_INTEGER / 2, 'Amount out of range'),
  comment: z.string().max(500).default('')
});

export const paymentIdSchema = z.object({
  eventId: z.coerce.number().int().positive(),
  paymentId: z.string().cuid()
});

export const rescheduleEventSchema = z.object({
  eventDate: z.string().datetime()
});
