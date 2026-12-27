import { randomUUID } from 'node:crypto';
import { prisma } from '../db/prisma.js';
import type { Section } from './section.js';

/**
 * Bookings somebody BEGAN, so the owner can see how many never became one.
 *
 * The browser makes the id when a customer's booking is begun and sends it again
 * as they get further, then with the booking itself. What is stored matters in
 * two cases only: the attempt never became a booking, or the booking was deleted
 * and there is no Event left to count. Everything else is counted from Event.
 *
 * None of this may stop a booking being taken, so the two calls made from the
 * events module never throw.
 */

export const ATTEMPT_SOURCES = ['KIOSK', 'WIZARD', 'FORM'] as const;
export const ATTEMPT_STEPS = ['MENU', 'DETAILS', 'TABLES', 'SUMMARY'] as const;

export type AttemptInput = {
  source: string; step?: string; customerName?: string; customerPhone?: string; eventDate?: Date;
};

const isDuplicate = (error: unknown) => (error as { code?: string })?.code === 'P2002';
const quietly = async (run: () => Promise<unknown>) => {
  try { await run(); } catch (error) { console.error('A booking attempt was not recorded', error); }
};

/** Begun, or got further. Ignored once it has become a booking: a late save must not reopen it. */
export async function saveAttempt(restaurantId: string, section: Section, id: string, data: AttemptInput, startedBy: string) {
  const updated = await prisma.bookingAttempt.updateMany({ where: { id, restaurantId, eventId: null, deletedAt: null }, data });
  if (updated.count > 0) return;
  try {
    await prisma.bookingAttempt.create({ data: { ...data, id, restaurantId, section, startedBy } });
  } catch (error) {
    // Already a booking, or another restaurant's id. Neither is the caller's to change.
    if (!isDuplicate(error)) throw error;
  }
}

type Booked = {
  id: string; eventNumber: number; customerName: string; customerPhone: string | null; eventDate: Date;
  createdAt: Date; createdBy?: string | null; section?: string;
};

/** This attempt became a booking. Written even if no save of it ever arrived. */
export const attemptBooked = (restaurantId: string, section: Section, id: string, event: Booked) => quietly(async () => {
  const data = { eventId: event.id, eventNumber: event.eventNumber };
  const updated = await prisma.bookingAttempt.updateMany({ where: { id, restaurantId, eventId: null }, data });
  if (updated.count === 0) await prisma.bookingAttempt.create({ data: { ...data, id, restaurantId, section, source: 'FORM' } });
});

/** The booking is about to be deleted; this is the only trace it leaves. */
export const bookingDeleted = (restaurantId: string, section: Section, event: Booked) => quietly(async () => {
  const data = {
    deletedAt: new Date(), eventNumber: event.eventNumber,
    customerName: event.customerName, customerPhone: event.customerPhone, eventDate: event.eventDate,
  };
  await prisma.bookingAttempt.upsert({
    where: { eventId: event.id }, update: data,
    create: { ...data, id: randomUUID(), restaurantId, section, source: 'FORM', eventId: event.id, startedBy: event.createdBy, createdAt: event.createdAt },
  });
});
