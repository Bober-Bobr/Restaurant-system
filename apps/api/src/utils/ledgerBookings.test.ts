import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const db = vi.hoisted(() => ({ event: { findMany: vi.fn() }, adminUser: { findMany: vi.fn() } }));
vi.mock('../db/prisma.js', () => ({ prisma: db }));

const { attachBookings, bookingsManagers, ledgerBookings, ledgerSlot, ledgerWindow } = await import('./ledgerBookings.js');
const { eventRevenue } = await import('../modules/report/report.finance.js');
const { invoiceTotalCents } = await import('./invoice.js');

// ── One figure for a booking, wherever it is read ───────────────────────────
// The ledger used to keep a copy of each booking's price, and the copy was wrong
// more often than right. These hold it to reading the invoice.

const row = (over: Record<string, unknown> = {}) => ({
  id: 'e1', eventNumber: 1, section: 'BANQUET', status: 'CONFIRMED', customerName: 'Aziz', restaurantId: 'r1',
  eventDate: new Date('2026-08-12T14:00:00Z'), guestCount: 100, depositCents: 0n, menuConfig: null,
  tableCategory: { ratePerPerson: 25_000_000 }, selections: [], payments: [], adjustments: [], ...over,
});
const blankDay = (date: string) => ({
  date,
  events: ['NAHOR', 'FOTIHA', 'TUI', 'OTHERS'].map((type) => ({
    type, guestCount: 0, pricePerGuestSum: 0, products: [], salaries: [], additionals: [], services: [],
  })),
});

beforeEach(() => vi.clearAllMocks());

describe('which day and department', () => {
  it('is decided at the restaurant, not in UTC', () => {
    expect(ledgerSlot(new Date('2026-08-12T06:59:00Z'))).toEqual({ date: '2026-08-12', type: 'NAHOR' });
    expect(ledgerSlot(new Date('2026-08-12T07:00:00Z'))).toEqual({ date: '2026-08-12', type: 'FOTIHA' });
    expect(ledgerSlot(new Date('2026-08-12T12:00:00Z'))).toEqual({ date: '2026-08-12', type: 'TUI' });
    // 01:00 on the 13th in Tashkent.
    expect(ledgerSlot(new Date('2026-08-12T20:00:00Z'))).toEqual({ date: '2026-08-13', type: 'NAHOR' });
  });

  it('and the window reads exactly those days', () => {
    const { gte, lt } = ledgerWindow('2026-08-12', '2026-08-12');
    expect(ledgerSlot(gte).date).toBe('2026-08-12');
    expect(ledgerSlot(new Date(lt.getTime() - 1)).date).toBe('2026-08-12');
    expect(ledgerSlot(lt).date).toBe('2026-08-13');
  });
});

describe('the ledger, the invoices and the owner’s report say one figure', () => {
  it('for every way a bill is made up, two bookings in one evening included', async () => {
    const rows = [
      row(),
      row({ id: 'e2', tableCategory: null, menuConfig: { invoiceTotalCents: 900_000_000 } }),
      row({ id: 'e3', tableCategory: null, menuConfig: { diningOrder: { totalCents: 70_000_000 } } }),
      row({ id: 'e4', selections: [{ quantity: 2, unitPriceCents: 5_000_000 }], adjustments: [{ amountCents: -30_000_000n }] }),
    ];
    db.event.findMany.mockResolvedValue(rows);
    const [day] = attachBookings([blankDay('2026-08-12')], await ledgerBookings(['r1']));
    const ledger = day.events.reduce((sum, one) => sum + eventRevenue(one as never), 0);
    const invoices = rows.reduce((sum, one) => sum + invoiceTotalCents(one as never), 0);
    expect(day.events.find((one) => one.type === 'TUI')!.bookings).toHaveLength(4);
    expect(ledger * 100).toBe(invoices);
  });

  it('leaves out a cancelled booking and a form nobody filled in', async () => {
    db.event.findMany.mockResolvedValue([row({ customerName: ' ', tableCategory: null })]);
    expect(await ledgerBookings(['r1'])).toEqual([]);
    expect(db.event.findMany.mock.calls[0][0].where.status).toEqual({ not: 'CANCELLED' });
  });

  it('puts them in one ledger, the oldest manager’s, or two managers would count them twice', async () => {
    db.adminUser.findMany.mockResolvedValue([{ id: 'old', restaurantId: 'r1' }, { id: 'new', restaurantId: 'r1' }]);
    expect([...await bookingsManagers(['r1'])]).toEqual([['r1', 'old']]);
    expect(db.adminUser.findMany.mock.calls[0][0].orderBy[0]).toEqual({ createdAt: 'asc' });
  });

  it('keeps no copy: nothing in the events module writes to the ledger', () => {
    const events = join(__dirname, '..', 'modules', 'events');
    expect(existsSync(join(events, 'event.ledgerSync.ts'))).toBe(false);
    for (const file of ['event.service.ts', 'event.repository.ts']) {
      expect(readFileSync(join(events, file), 'utf8')).not.toMatch(/dayEvent|expenseDay/);
    }
  });
});
