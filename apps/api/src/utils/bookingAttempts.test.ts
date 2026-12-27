import { beforeEach, describe, expect, it, vi } from 'vitest';

const attempts = vi.hoisted(() => ({ updateMany: vi.fn(), create: vi.fn(), upsert: vi.fn() }));
vi.mock('../db/prisma.js', () => ({ prisma: { bookingAttempt: attempts } }));
const { attemptBooked, bookingDeleted, saveAttempt } = await import('./bookingAttempts.js');

const EVENT = { id: 'e1', eventNumber: 5, customerName: 'Aziz', customerPhone: '901234567', eventDate: new Date(), createdAt: new Date('2026-01-01'), createdBy: 'admin' };
beforeEach(() => { vi.clearAllMocks(); attempts.updateMany.mockResolvedValue({ count: 0 }); });

describe('booking attempts', () => {
  it('a save arriving after the booking does not reopen it, nor touch another restaurant’s', async () => {
    attempts.create.mockRejectedValueOnce(Object.assign(new Error('taken'), { code: 'P2002' }));
    await saveAttempt('r1', 'BANQUET', 'a1', { source: 'KIOSK' }, 'admin');
    expect(attempts.updateMany.mock.calls[0][0].where).toEqual({ id: 'a1', restaurantId: 'r1', eventId: null, deletedAt: null });
  });

  it('a booking is never refused because its attempt could not be written', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    attempts.updateMany.mockRejectedValue(new Error('down'));
    attempts.upsert.mockRejectedValue(new Error('down'));
    await attemptBooked('r1', 'BANQUET', 'a1', EVENT);
    await bookingDeleted('r1', 'BANQUET', EVENT);
  });

  it('a deleted booking keeps the day it was taken and who it was for', async () => {
    await bookingDeleted('r1', 'BANQUET', EVENT);
    expect(attempts.upsert.mock.calls[0][0]).toMatchObject({
      where: { eventId: 'e1' },
      create: { eventId: 'e1', customerName: 'Aziz', createdAt: EVENT.createdAt, startedBy: 'admin' },
    });
  });
});
