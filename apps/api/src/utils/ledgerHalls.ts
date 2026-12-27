/**
 * Which hall a line of the expense ledger belongs to.
 *
 * A booking names its hall. Spending never did, so the owner could see what a
 * room earned and not what it cost. `hall` on a ledger line says it:
 *
 *   · null            automatic: the one hall that was working at that time;
 *   · WHOLE_RESTAURANT  every hall shares it (rent, a guard, the dining room);
 *   · an id           that hall.
 *
 * Automatic never GUESSES. With two halls busy in one evening the answer is
 * "nobody said", and the amount is reported as not tied to a hall. Splitting it
 * by revenue would give every hall the same margin and call it accounting.
 *
 * Plain strings, not a foreign key: a deleted hall's spending stays spent, and
 * its id simply stops matching a hall.
 */

export const WHOLE_RESTAURANT = 'ALL';

export type LedgerHall = { id: string; name: string; section: string; isActive: boolean };

type Department = {
  hall?: string | null;
  guestCount?: number;
  bookings?: { hallId?: string | null }[];
};

/** The restaurant's only hall in use, or null when there are none or several. */
export function onlyHall(halls: Pick<LedgerHall, 'id' | 'isActive'>[]): string | null {
  const active = halls.filter((one) => one.isActive);
  return active.length === 1 ? active[0].id : null;
}

/** The one hall these departments worked in, or null when it was not exactly one. */
export function autoHall(departments: Department[], only: string | null): string | null {
  const used = new Set<string | null>();
  for (const department of departments) {
    const booked = department.bookings ?? [];
    for (const booking of booked) used.add(booking.hallId ?? only);
    // The hall of the guests without a booking counts only while there are any.
    if (department.hall && ((department.guestCount ?? 0) > 0 || booked.length === 0)) {
      used.add(department.hall === WHOLE_RESTAURANT ? null : department.hall);
    }
  }
  if (used.size === 0) return only;
  return used.size === 1 ? [...used][0] : null;
}

/** Days as the ledger page needs them: what "automatic" means in each place. */
export function withAutoHalls<E extends Department, D extends { events: E[] }>(days: D[], halls: LedgerHall[]) {
  const only = onlyHall(halls);
  return days.map((day) => ({
    ...day,
    autoHall: autoHall(day.events, only),
    events: day.events.map((event) => ({ ...event, autoHall: autoHall([event], only) })),
  }));
}
