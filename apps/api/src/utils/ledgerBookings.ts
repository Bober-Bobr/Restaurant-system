import { AdminRole } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { invoiceOutstandingCents, invoicePaidCents, invoiceTotalCents } from './invoice.js';

/**
 * The bookings inside the expense ledger.
 *
 * A booking's money lives in ONE place: its invoice (utils/invoice.ts). The
 * ledger and the owner's reports READ it from there each time. It used to be
 * copied into `DayEvent` when a booking was saved, and the copy went wrong in
 * every way a copy can: it held the package rate alone, so a kiosk total, a
 * service order or "Change the total" never reached it; one department held one
 * booking, so a second one replaced the first; and a cancelled, deleted or moved
 * booking left its money behind. A price changed in the ledger stayed there.
 *
 * What a department still stores is what no booking knows: spending, services
 * sold, and guests who came without a booking.
 */

// Uzbekistan is UTC+5 all year. A ledger day is a day at the restaurant,
// whoever reads it and wherever the server is.
const LEDGER_OFFSET_MS = 5 * 60 * 60 * 1000;

export const DEPARTMENTS = ['NAHOR', 'FOTIHA', 'TUI', 'OTHERS'] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** Which day and which department a booking belongs to: morning, afternoon from 12:00, evening from 17:00. */
export function ledgerSlot(eventDate: Date): { date: string; type: Department } {
  const local = new Date(eventDate.getTime() + LEDGER_OFFSET_MS);
  const hour = local.getUTCHours();
  return {
    date: local.toISOString().slice(0, 10),
    type: hour < 12 ? 'NAHOR' : hour < 17 ? 'FOTIHA' : 'TUI',
  };
}

/** The instants a run of ledger days covers, the end exclusive. */
export function ledgerWindow(fromKey: string, toKey: string): { gte: Date; lt: Date } {
  return {
    gte: new Date(Date.parse(`${fromKey}T00:00:00Z`) - LEDGER_OFFSET_MS),
    lt: new Date(Date.parse(`${toKey}T00:00:00Z`) + 24 * 60 * 60 * 1000 - LEDGER_OFFSET_MS),
  };
}

export type LedgerBooking = {
  id: string;
  eventNumber: number;
  section: string;
  status: string;
  customerName: string;
  eventDate: Date;
  guestCount: number;
  /** What the event IS (a wedding, a birthday), which its time of day does not say. */
  eventType: string | null;
  hallId: string | null;
  hallName: string | null;
  /** What the invoice says, in WHOLE so'm, the ledger's unit. */
  totalSum: number;
  /** The same invoice in tiyin, for "Change the total" and what is still owed. */
  totalCents: number;
  paidCents: number;
  outstandingCents: number;
};

const bookingSelect = {
  id: true, eventNumber: true, section: true, status: true, customerName: true, eventDate: true,
  guestCount: true, depositCents: true, restaurantId: true, menuConfig: true,
  eventType: true, hallId: true, hall: { select: { name: true } },
  tableCategory: { select: { ratePerPerson: true } },
  selections: { select: { quantity: true, unitPriceCents: true } },
  payments: { select: { amountCents: true } },
  adjustments: { select: { amountCents: true } },
} as const;

/**
 * The bookings of these restaurants that belong in a ledger. Cancelled ones do
 * not, nor does a blank one (no name and no money), which is a form somebody
 * opened. No window means every booking.
 */
export async function ledgerBookings(
  restaurantIds: string[], days?: { fromKey: string; toKey: string },
): Promise<(LedgerBooking & { restaurantId: string })[]> {
  if (restaurantIds.length === 0) return [];
  const rows = await prisma.event.findMany({
    where: {
      restaurantId: { in: restaurantIds },
      status: { not: 'CANCELLED' },
      ...(days ? { eventDate: ledgerWindow(days.fromKey, days.toKey) } : {}),
    },
    orderBy: [{ eventDate: 'asc' }, { eventNumber: 'asc' }],
    select: bookingSelect,
  });
  return rows
    .map((row) => {
      const totalCents = invoiceTotalCents(row);
      return {
        id: row.id, eventNumber: row.eventNumber, section: row.section, status: row.status,
        customerName: row.customerName, eventDate: row.eventDate, guestCount: row.guestCount,
        restaurantId: row.restaurantId!,
        eventType: row.eventType, hallId: row.hallId, hallName: row.hall?.name ?? null,
        totalSum: Math.round(totalCents / 100), totalCents,
        paidCents: invoicePaidCents(row), outstandingCents: invoiceOutstandingCents(row),
      };
    })
    .filter((row) => row.totalCents > 0 || row.customerName.trim() !== '');
}

/**
 * Whose ledger a restaurant's bookings appear in: its OLDEST Restaurant Manager.
 * One, because the owner's report adds the managers' ledgers together and two
 * would count every booking twice.
 */
export async function bookingsManagers(restaurantIds?: string[]) {
  const managers = await prisma.adminUser.findMany({
    where: {
      role: AdminRole.RESTAURANT_MANAGER,
      restaurantId: restaurantIds ? { in: restaurantIds } : { not: null },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, restaurantId: true },
  });
  const first = new Map<string, string>();
  for (const one of managers) if (!first.has(one.restaurantId!)) first.set(one.restaurantId!, one.id);
  return first;
}

type Dated = { date: string; events: { type: string }[] };

/** One manager's days with each department's bookings on it. */
export function attachBookings<D extends Dated>(days: D[], bookings: LedgerBooking[]) {
  const bySlot = new Map<string, LedgerBooking[]>();
  for (const booking of bookings) {
    const { date, type } = ledgerSlot(booking.eventDate);
    const key = `${date}:${type}`;
    const at = bySlot.get(key);
    if (at) at.push(booking); else bySlot.set(key, [booking]);
  }
  return days.map((day) => ({
    ...day,
    events: day.events.map((event) => ({
      ...(event as D['events'][number]), bookings: bySlot.get(`${day.date}:${event.type}`) ?? [],
    })),
  }));
}
