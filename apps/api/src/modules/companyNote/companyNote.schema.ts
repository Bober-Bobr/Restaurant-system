import { z } from 'zod';

export const NOTE_KINDS = ['NOTE', 'INCOME', 'EXPENSE'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

// A trillion so'm and a billion dollars: far above any real entry, and still
// exact as a JS number on the way through JSON.
export const MAX_NOTE_SUM = 1_000_000_000_000;
export const MAX_NOTE_USD_CENTS = 100_000_000_000;

/** A real calendar day. `2026-02-31` has the right shape and is not a day. */
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Not a real date');

const refSchema = z.string().trim().max(64).nullish().transform((id) => id || null);

/** Made by the browser (see CompanyNote in schema.prisma). */
export const noteIdSchema = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Bad note id') });

export const checklistItemSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().max(500),
  done: z.boolean(),
});

export const noteSchema = z.object({
  kind: z.enum(NOTE_KINDS),
  title: z.string().max(200),
  body: z.string().max(20_000),
  entryDate: daySchema,
  amountSum: z.number().int().min(0).max(MAX_NOTE_SUM),
  amountUsdCents: z.number().int().min(0).max(MAX_NOTE_USD_CENTS),
  checklist: z.array(checklistItemSchema).max(200),
  categoryId: refSchema,
  restaurantId: refSchema,
  pinned: z.boolean(),
});
export type NoteInput = z.infer<typeof noteSchema>;

export const listNotesSchema = z.object({
  q: z.string().trim().max(200).optional(),
  kind: z.enum(NOTE_KINDS).optional(),
  categoryId: z.string().trim().max(64).optional(),
  restaurantId: z.string().trim().max(64).optional(),
  deleted: z.enum(['0', '1']).optional(),
  cursor: z.string().trim().max(64).optional(),
});
export type ListNotes = z.infer<typeof listNotesSchema>;

export const categorySchema = z.object({ name: z.string().trim().min(1).max(60) });
export const categoryIdSchema = z.object({ id: z.string().cuid() });
