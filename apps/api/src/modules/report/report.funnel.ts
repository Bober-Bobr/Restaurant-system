/**
 * How many bookings were begun, and what became of them.
 *
 * A booking is counted on the day it was BEGUN, not the day of the event: the
 * question is about customers who came and went, and somebody who left never
 * settled a day at all.
 *
 *   · BOOKED and CANCELLED are the bookings themselves, so they reach back to
 *     the first one ever taken.
 *   · UNFINISHED is an attempt that never became a booking, or a booking saved
 *     with nobody's name, phone or money on it.
 *   · DELETED was a booking until somebody removed it.
 *
 * The last two exist only since attempts are recorded (`trackedSince`).
 */
import { prisma } from '../../db/prisma.js';
import { isBlankBooking } from '../../utils/invoice.js';
import type { ReportScope } from './report.scope.js';

/** Still being filled in: a booking takes minutes, and calling it lost at once would be wrong. */
export const IN_PROGRESS_MS = 60 * 60_000;
/** How many of the lost ones are named. The counts are always of all of them. */
export const LOST_LISTED = 200;

type EventRow = {
  id: string; eventNumber: number; restaurantId: string | null; section: string; status: string;
  customerName: string; customerPhone: string | null; eventDate: Date; createdAt: Date; createdBy: string | null;
  blank: boolean;
};
type AttemptRow = {
  id: string; restaurantId: string; section: string; source: string; step: string | null;
  customerName: string | null; customerPhone: string | null; eventDate: Date | null; startedBy: string | null;
  eventId: string | null; eventNumber: number | null; deletedAt: Date | null; createdAt: Date; updatedAt: Date;
};
export type FunnelInput = {
  restaurants: { id: string; name: string }[];
  /** Created in the window or after it: a later booking answers for an earlier attempt. */
  events: EventRow[];
  /** Begun in the window, and not finished or since deleted. */
  attempts: AttemptRow[];
  trackedSince: Date | null;
};

const zero = () => ({ started: 0, booked: 0, cancelled: 0, unfinished: 0, deleted: 0 });
type Counts = ReturnType<typeof zero>;
type Fate = Exclude<keyof Counts, 'started'>;

/** The part of a number that is the same however it was typed: +998, spaces, dashes. */
export const phoneKey = (phone: string | null | undefined): string | null => {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : null;
};

export function buildFunnel(scope: Pick<ReportScope, 'from' | 'to'>, input: FunnelInput, now = new Date()) {
  const byRestaurant = new Map(input.restaurants.map((one) => [one.id, zero()]));
  const total = zero();
  const lost: {
    id: string; fate: 'cancelled' | 'unfinished' | 'deleted'; restaurantId: string; section: string; number: number | null;
    customerName: string | null; customerPhone: string | null; eventDate: Date | null; begunAt: Date;
    by: string | null; step: string | null;
  }[] = [];
  const steps = new Map<string, number>();
  const count = (restaurantId: string | null, fate: Fate) => {
    for (const at of [total, byRestaurant.get(restaurantId ?? '')]) {
      if (at) { at.started += 1; at[fate] += 1; }
    }
  };

  // The last booking each phone number has in each restaurant.
  const booked = new Map<string, number>();
  for (const event of input.events) {
    if (event.blank) continue;
    const phone = phoneKey(event.customerPhone);
    if (!phone) continue;
    const key = `${event.restaurantId}|${phone}`;
    booked.set(key, Math.max(booked.get(key) ?? 0, event.createdAt.getTime()));
  }

  for (const event of input.events) {
    if (event.createdAt < scope.from || event.createdAt > scope.to) continue;
    const fate: Fate = event.blank ? 'unfinished' : event.status === 'CANCELLED' ? 'cancelled' : 'booked';
    count(event.restaurantId, fate);
    if (fate === 'booked') continue;
    lost.push({
      id: event.id, fate, restaurantId: event.restaurantId ?? '', section: event.section, number: event.eventNumber,
      customerName: event.customerName || null, customerPhone: event.customerPhone, eventDate: event.blank ? null : event.eventDate,
      begunAt: event.createdAt, by: event.createdBy, step: null,
    });
  }

  let inProgress = 0;
  const seen = new Set<string>();
  const newestFirst = [...input.attempts].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  for (const one of newestFirst) {
    if (!one.deletedAt) {
      if (one.eventId) continue;
      if (now.getTime() - one.updatedAt.getTime() < IN_PROGRESS_MS) { inProgress += 1; continue; }
      const phone = phoneKey(one.customerPhone);
      if (phone) {
        const key = `${one.restaurantId}|${phone}`;
        // They did book, a little later; or this is the same customer's earlier try.
        if ((booked.get(key) ?? 0) >= one.createdAt.getTime() || seen.has(key)) continue;
        seen.add(key);
      }
      steps.set(one.step ?? 'DETAILS', (steps.get(one.step ?? 'DETAILS') ?? 0) + 1);
    }
    const fate = one.deletedAt ? 'deleted' : 'unfinished';
    count(one.restaurantId, fate);
    lost.push({
      id: one.id, fate, restaurantId: one.restaurantId, section: one.section, number: one.eventNumber,
      customerName: one.customerName, customerPhone: one.customerPhone, eventDate: one.eventDate,
      begunAt: one.createdAt, by: one.startedBy, step: one.deletedAt ? null : one.step,
    });
  }

  lost.sort((a, b) => b.begunAt.getTime() - a.begunAt.getTime());
  return {
    ...total,
    inProgress,
    trackedSince: input.trackedSince,
    steps: [...steps].map(([step, n]) => ({ step, count: n })).sort((a, b) => b.count - a.count),
    restaurants: input.restaurants.map((one) => ({ ...one, ...byRestaurant.get(one.id)! })),
    lost: lost.slice(0, LOST_LISTED),
  };
}

export async function funnelReport(scope: ReportScope) {
  const restaurantId = { in: scope.restaurantIds };
  const [restaurants, events, attempts, first] = await Promise.all([
    prisma.restaurant.findMany({ where: { id: restaurantId }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.event.findMany({
      where: { restaurantId, createdAt: { gte: scope.from } },
      select: {
        id: true, eventNumber: true, restaurantId: true, section: true, status: true, customerName: true, customerPhone: true,
        eventDate: true, createdAt: true, createdBy: true,
        // What isBlankBooking needs to know there is no money on it.
        guestCount: true, depositCents: true, menuConfig: true, tableCategory: { select: { ratePerPerson: true } },
        selections: { select: { quantity: true, unitPriceCents: true } },
        payments: { select: { amountCents: true } }, adjustments: { select: { amountCents: true } },
      },
    }),
    prisma.bookingAttempt.findMany({
      where: { restaurantId, createdAt: { gte: scope.from, lte: scope.to }, OR: [{ eventId: null }, { deletedAt: { not: null } }] },
    }),
    // A deleted booking carries the day it was taken, which may be long before.
    prisma.bookingAttempt.findFirst({ where: { restaurantId, deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
  ]);
  return buildFunnel(scope, {
    restaurants, attempts, trackedSince: first?.createdAt ?? null,
    events: events.map((row) => ({ ...row, blank: isBlankBooking(row) })),
  });
}
