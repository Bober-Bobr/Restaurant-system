import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  adminUser: { findUnique: vi.fn() },
  restaurant: { findMany: vi.fn(), findUnique: vi.fn() },
  event: { findMany: vi.fn(), findFirst: vi.fn() },
}));
vi.mock('../../db/prisma.js', () => ({ prisma: db }));
const { BillService, billRestaurants } = await import('./bill.service.js');

const OWNER = { id: 'o1', role: 'OWNER' } as never;
const MANAGER = { id: 'm1', role: 'RESTAURANT_MANAGER' } as never;
const ACTOR = { id: 'o1', username: 'owner', role: 'OWNER' } as never;
const bill = (over: Record<string, unknown> = {}) => ({
  id: 'cuid1', eventNumber: 7, restaurantId: 'r1', section: 'BANQUET', status: 'CONFIRMED', customerName: 'Aziz', customerPhone: null,
  guestCount: 10, depositCents: 0n, tableCategory: { ratePerPerson: 100_00 }, selections: [], payments: [], adjustments: [], menuConfig: null, ...over,
});
const events = {
  mapEventToExternalId: (row: Record<string, unknown>) => ({ ...row, id: row.eventNumber }),
  addPayment: vi.fn(), updateEvent: vi.fn(), getEventDetails: vi.fn(),
};
const service = new BillService(events as never);
const statusOf = async (run: () => Promise<unknown>) => { try { await run(); return 200; } catch (error) { return (error as { status?: number }).status; } };

beforeEach(() => {
  vi.clearAllMocks();
  db.restaurant.findMany.mockResolvedValue([{ id: 'r1', name: 'One' }, { id: 'r2', name: 'Two' }]);
  db.adminUser.findUnique.mockResolvedValue({ restaurantId: 'r9' });
});

describe('whose bills', () => {
  it('an owner’s are their own restaurants’, and a foreign one is 404', async () => {
    expect(await billRestaurants(OWNER)).toEqual(['r1', 'r2']);
    expect(await statusOf(() => billRestaurants(OWNER, 'r9'))).toBe(404);
  });

  it('a manager’s are their one restaurant’s, whatever they ask for', async () => {
    expect(await billRestaurants(MANAGER, 'r1')).toEqual(['r9']);
    db.adminUser.findUnique.mockResolvedValue({ restaurantId: null });
    expect(await billRestaurants(MANAGER)).toEqual([]);
  });

  it('every change looks the booking up within them, and is 404 outside', async () => {
    db.event.findFirst.mockResolvedValue(null);
    expect(await statusOf(() => service.addPayment(OWNER, 'cuid1', 100, undefined, ACTOR))).toBe(404);
    expect(db.event.findFirst.mock.calls[0][0].where).toEqual({ id: 'cuid1', restaurantId: { in: ['r1', 'r2'] } });
    expect(events.addPayment).not.toHaveBeenCalled();
  });
});

describe('the same rules as the admin’s page', () => {
  it('a payment goes through the events service, with the booking’s own restaurant and section', async () => {
    db.event.findFirst.mockResolvedValue({ restaurantId: 'r2', section: 'SMALL_BANQUET', eventNumber: 7 });
    await service.addPayment(OWNER, 'cuid1', 500, 'cash', ACTOR);
    expect(events.addPayment).toHaveBeenCalledWith('r2', 'SMALL_BANQUET', 7, 500, 'cash', ACTOR);
  });

  it('a bill closes only when it is paid in full', async () => {
    db.event.findFirst.mockResolvedValue({ restaurantId: 'r1', section: 'BANQUET', eventNumber: 7 });
    events.getEventDetails.mockResolvedValue(bill({ payments: [{ amountCents: 900_00 }] }));
    expect(await statusOf(() => service.close(OWNER, 'cuid1', ACTOR))).toBe(400);
    expect(events.updateEvent).not.toHaveBeenCalled();
    events.getEventDetails.mockResolvedValue(bill({ payments: [{ amountCents: 1000_00 }] }));
    expect(await statusOf(() => service.close(OWNER, 'cuid1', ACTOR))).toBe(200);
    expect(events.updateEvent).toHaveBeenCalledWith('r1', 'BANQUET', 7, { status: 'COMPLETED' }, ACTOR);
    events.getEventDetails.mockResolvedValue(bill({ status: 'CANCELLED', payments: [{ amountCents: 1000_00 }] }));
    expect(await statusOf(() => service.close(OWNER, 'cuid1', ACTOR))).toBe(400);
  });

  it('lists what the ledger and the reports count, named by its database id', async () => {
    db.event.findMany.mockResolvedValue([bill(), bill({ id: 'cuid2', customerName: '', guestCount: 0 })]);
    const { bills } = await service.list(OWNER);
    expect(bills.map((one) => [one.uid, one.id])).toEqual([['cuid1', 7]]);
  });
});
