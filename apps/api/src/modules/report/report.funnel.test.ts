import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/prisma.js', () => ({ prisma: {} }));
const { buildFunnel, phoneKey } = await import('./report.funnel.js');

const NOW = new Date('2026-12-27T12:00:00Z');
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 9));
const scope = { from: day(1), to: day(27) };
let n = 0;
const event = (over: Record<string, unknown> = {}) => ({
  id: `e${(n += 1)}`, eventNumber: n, restaurantId: 'r1', section: 'BANQUET', status: 'CONFIRMED', customerName: 'Aziz',
  customerPhone: null, eventDate: day(30), createdAt: day(10), createdBy: 'admin', blank: false, ...over,
});
const attempt = (over: Record<string, unknown> = {}) => ({
  id: `a${(n += 1)}`, restaurantId: 'r1', section: 'BANQUET', source: 'KIOSK', step: 'MENU', customerName: null, customerPhone: null,
  eventDate: null, startedBy: 'admin', eventId: null, eventNumber: null, deletedAt: null, createdAt: day(10), updatedAt: day(10), ...over,
});
const run = (events: unknown[], attempts: unknown[] = []) => buildFunnel(scope, {
  restaurants: [{ id: 'r1', name: 'One' }, { id: 'r2', name: 'Two' }], events, attempts, trackedSince: day(5),
} as never, NOW);

describe('bookings begun and what became of them', () => {
  it('every one begun ends in exactly one of the four', () => {
    const out = run(
      [event(), event({ status: 'COMPLETED' }), event({ status: 'CANCELLED' }), event({ blank: true }), event({ restaurantId: 'r2' })],
      [attempt(), attempt({ eventId: 'gone', deletedAt: day(12) })],
    );
    expect(out).toMatchObject({ started: 7, booked: 3, cancelled: 1, unfinished: 2, deleted: 1 });
    expect(out.booked + out.cancelled + out.unfinished + out.deleted).toBe(out.started);
    const sum = out.restaurants.reduce((at, one) => at + one.started, 0);
    expect(sum).toBe(out.started);
    expect(out.lost).toHaveLength(4);
  });

  it('is counted by the day it was begun', () => {
    expect(run([event({ createdAt: new Date('2026-11-20T09:00:00Z') }), event({ createdAt: day(28) })]).started).toBe(0);
  });

  it('a customer who came back and booked did not leave, however the number was typed', () => {
    const left = attempt({ customerPhone: '+998 90 123-45-67', createdAt: day(10) });
    expect(run([event({ customerPhone: '901234567', createdAt: day(12) })], [left])).toMatchObject({ started: 1, unfinished: 0 });
    // Booked after the window: still not a lost customer.
    expect(run([event({ customerPhone: '901234567', createdAt: day(29) })], [left])).toMatchObject({ started: 0, unfinished: 0 });
    // Another restaurant, or a booking from BEFORE this attempt, says nothing about it.
    expect(run([event({ restaurantId: 'r2', customerPhone: '901234567', createdAt: day(12) })], [left]).unfinished).toBe(1);
    expect(run([event({ customerPhone: '901234567', createdAt: day(8) })], [left]).unfinished).toBe(1);
  });

  it('one customer trying twice is one customer; two without a phone are two', () => {
    expect(run([], [attempt({ customerPhone: '901234567' }), attempt({ customerPhone: '+998901234567', createdAt: day(11) })]).unfinished).toBe(1);
    expect(run([], [attempt(), attempt()]).unfinished).toBe(2);
  });

  it('one being filled in right now is not lost yet', () => {
    const out = run([], [attempt({ updatedAt: new Date(NOW.getTime() - 5 * 60_000) })]);
    expect(out).toMatchObject({ started: 0, unfinished: 0, inProgress: 1 });
    expect(out.lost).toEqual([]);
  });

  it('says where they stopped, most common first', () => {
    const out = run([], [attempt({ step: 'SUMMARY' }), attempt(), attempt(), attempt({ step: null })]);
    expect(out.steps[0]).toEqual({ step: 'MENU', count: 2 });
    expect(out.steps.reduce((at, one) => at + one.count, 0)).toBe(out.unfinished);
  });

  it('a short number is not matched with anybody', () => {
    expect(phoneKey('12345')).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });
});
