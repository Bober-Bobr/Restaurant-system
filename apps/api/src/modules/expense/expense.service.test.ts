import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpenseService } from './expense.service.js';
import { ledgerToday } from '../../utils/expenseDefaults.js';
import type { ExpenseRepository } from './expense.repository.js';

// ── One manager may not touch another manager's ledger ──────────────────────
// Every mutation on this service is scoped by managerId. There is no other
// guard: the routes are open to any RESTAURANT_MANAGER, so a missing check here
// is a manager editing somebody else's books. This walks every method.

const MINE = 'manager-1';
const THEIRS = 'manager-2';

function makeRepo(owner: string) {
  // Every ownership question answers with `owner`, so pointing a test at
  // THEIRS makes every check fail and MINE makes every check pass.
  const repo = {
    findDayById: vi.fn(async (id: string) => ({ id, managerId: owner, events: [], date: '2026-08-12' })),
    lastWritten: vi.fn(async () => null),
    listDefaults: vi.fn(async () => [] as unknown[]),
    saveDefault: vi.fn(async () => {}),
    deleteDefault: vi.fn(async () => {}),
    replaceExpenses: vi.fn(async () => true),
    departmentsFrom: vi.fn(async () => [] as unknown[]),
    findEvent: vi.fn(async (id: string) => ({ id, type: 'TUI', products: [], salaries: [], additionals: [], day: { managerId: owner } })),
    findDay: vi.fn(async () => null),
    createDay: vi.fn(async (_m: string, date: string) => ({ id: 'd1', date, events: [] })),
    cloneLines: vi.fn(async () => {}),
    listByIds: vi.fn(async () => []),
    reopenDay: vi.fn(async (id: string) => ({ id })),
    closeDay: vi.fn(async (id: string) => ({ id })),
    updateDay: vi.fn(async (id: string) => ({ id })),
    deleteDay: vi.fn(async () => {}),
    updateEvent: vi.fn(async (id: string) => ({ id })),
    ownerOfEvent: vi.fn(async () => owner),
    ownerOfProduct: vi.fn(async () => owner),
    ownerOfSalary: vi.fn(async () => owner),
    ownerOfAdditional: vi.fn(async () => owner),
    ownerOfService: vi.fn(async () => owner),
    ownerOfExtra: vi.fn(async () => owner),
    createProduct: vi.fn(async () => ({ id: 'p1' })), updateProduct: vi.fn(async () => ({ id: 'p1' })), deleteProduct: vi.fn(async () => {}),
    createSalary: vi.fn(async () => ({ id: 's1' })), updateSalary: vi.fn(async () => ({ id: 's1' })), deleteSalary: vi.fn(async () => {}),
    createAdditional: vi.fn(async () => ({ id: 'a1' })), updateAdditional: vi.fn(async () => ({ id: 'a1' })), deleteAdditional: vi.fn(async () => {}),
    createService: vi.fn(async () => ({ id: 'v1' })), updateService: vi.fn(async () => ({ id: 'v1' })), deleteService: vi.fn(async () => {}),
    createExtra: vi.fn(async () => ({ id: 'x1' })), updateExtra: vi.fn(async () => ({ id: 'x1' })), deleteExtra: vi.fn(async () => {}),
    listDays: vi.fn(async () => []),
    bookingsRestaurant: vi.fn(async () => null),
    bookings: vi.fn(async () => []),
    halls: vi.fn(async () => [{ id: 'mine', name: 'Main hall', section: 'BANQUET', isActive: true }]),
    findBooking: vi.fn(async () => null),
    openDays: vi.fn(async () => {}),
  };
  return repo as unknown as ExpenseRepository & typeof repo;
}

const LINE = { name: 'Meat', amountSum: 1000 };

/** Every mutation, as a call anyone could make with an id they guessed. */
const MUTATIONS: { name: string; run: (s: ExpenseService, id: string) => Promise<unknown> }[] = [
  { name: 'updateDay', run: (s, id) => s.updateDay(MINE, id, {} as never) },
  { name: 'closeDay', run: (s, id) => s.closeDay(MINE, id) },
  { name: 'reopenDay', run: (s, id) => s.reopenDay(MINE, id) },
  { name: 'removeDay', run: (s, id) => s.removeDay(MINE, id) },
  { name: 'eventSelectionForExport', run: (s, id) => s.eventSelectionForExport(MINE, id, []) },
  { name: 'updateEvent', run: (s, id) => s.updateEvent(MINE, id, {} as never) },
  { name: 'addProduct', run: (s, id) => s.addProduct(MINE, id, LINE as never) },
  { name: 'updateProduct', run: (s, id) => s.updateProduct(MINE, id, LINE as never) },
  { name: 'removeProduct', run: (s, id) => s.removeProduct(MINE, id) },
  { name: 'addSalary', run: (s, id) => s.addSalary(MINE, id, LINE) },
  { name: 'updateSalary', run: (s, id) => s.updateSalary(MINE, id, LINE) },
  { name: 'removeSalary', run: (s, id) => s.removeSalary(MINE, id) },
  { name: 'addAdditional', run: (s, id) => s.addAdditional(MINE, id, LINE) },
  { name: 'updateAdditional', run: (s, id) => s.updateAdditional(MINE, id, LINE) },
  { name: 'removeAdditional', run: (s, id) => s.removeAdditional(MINE, id) },
  { name: 'addService', run: (s, id) => s.addService(MINE, id, LINE) },
  { name: 'updateService', run: (s, id) => s.updateService(MINE, id, LINE) },
  { name: 'removeService', run: (s, id) => s.removeService(MINE, id) },
  { name: 'addExtra', run: (s, id) => s.addExtra(MINE, id, LINE) },
  { name: 'updateExtra', run: (s, id) => s.updateExtra(MINE, id, LINE) },
  { name: 'clearExpenses', run: (s, id) => s.clearExpenses(MINE, id) },
  { name: 'removeExtra', run: (s, id) => s.removeExtra(MINE, id) },
];

describe('expense ledger ownership', () => {
  for (const { name, run } of MUTATIONS) {
    it(`${name} refuses a row belonging to another manager`, async () => {
      const service = new ExpenseService(makeRepo(THEIRS));
      const error = await run(service, 'someone-elses-id').catch((e) => e);
      // 404, not 403: a manager has no business learning the id exists.
      expect(error.status).toBe(404);
    });

    it(`${name} allows the manager's own row`, async () => {
      const service = new ExpenseService(makeRepo(MINE));
      await expect(run(service, 'my-id')).resolves.not.toThrow();
    });
  }
});

describe('creating the next ledger day', () => {
  let repo: ReturnType<typeof makeRepo>;
  let service: ExpenseService;

  beforeEach(() => {
    repo = makeRepo(MINE);
    service = new ExpenseService(repo);
  });

  it('returns the existing day instead of creating a second one', async () => {
    const existing = { id: 'already-there', managerId: MINE, date: '2026-08-12', events: [] };
    repo.findDay = vi.fn(async () => existing) as never;
    await expect(service.createDay(MINE, '2026-08-12')).resolves.toBe(existing);
    expect(repo.createDay).not.toHaveBeenCalled();
  });

  it('opens today when no date is given, not the day after a wedding next summer', async () => {
    await service.createDay(MINE);
    expect(repo.createDay).toHaveBeenCalledWith(MINE, ledgerToday());
  });

  it('or the next day without a page, over a month boundary and a leap day', async () => {
    vi.useFakeTimers({ now: new Date('2028-02-28T10:00:00Z') });
    const taken = ['2028-02-28', '2028-02-29'];
    repo.findDay = vi.fn(async (_m: string, date: string) => (taken.includes(date) ? { id: date } : null)) as never;
    await service.createDay(MINE);
    vi.useRealTimers();
    expect(repo.createDay).toHaveBeenCalledWith(MINE, '2028-03-01');
  });

  it('copies the previous day\'s line NAMES but none of its numbers', async () => {
    // The point of the carry-over: the structure repeats daily, the figures do not.
    repo.lastWritten = vi.fn(async () => ({
      id: 'd0', date: '2026-08-12',
      events: [{
        id: 'e0', type: 'MORNING',
        products: [{ name: 'Meat', unit: 'kg', amountSum: 500000, quantity: 12 }],
        salaries: [{ name: 'Cooks', amountSum: 300000 }],
        additionals: [{ name: 'Taxi', amountSum: 50000 }],
        services: [{ name: 'Host', amountSum: 900000 }],
      }],
    })) as never;
    repo.createDay = vi.fn(async (_m: string, date: string) => ({
      id: 'd1', date, events: [{ id: 'e1', type: 'MORNING' }],
    })) as never;

    await service.createDay(MINE, '2026-08-13');

    expect(repo.cloneLines).toHaveBeenCalledWith(
      'e1',
      [{ name: 'Meat', unit: 'kg' }],
      [{ name: 'Cooks' }],
      [{ name: 'Taxi' }],
      [{ name: 'Host' }],
    );
  });

  it('does not clone from a department that had nothing in it', async () => {
    repo.lastWritten = vi.fn(async () => ({
      id: 'd0', date: '2026-08-12',
      events: [{ id: 'e0', type: 'MORNING', products: [], salaries: [], additionals: [], services: [] }],
    })) as never;
    repo.createDay = vi.fn(async (_m: string, date: string) => ({
      id: 'd1', date, events: [{ id: 'e1', type: 'MORNING' }],
    })) as never;

    await service.createDay(MINE, '2026-08-13');
    expect(repo.cloneLines).not.toHaveBeenCalled();
  });
});

describe('default expenses', () => {
  const COOK = { kind: 'SALARY' as const, name: 'Cook', quantity: 0, unit: 'kg', amountSum: 300_000, amountUsdCents: 0, hall: null };
  const MEAT = { kind: 'PRODUCT' as const, name: 'Meat', quantity: 12, unit: 'kg', amountSum: 900_000, amountUsdCents: 500, hall: null };
  const row = (lines: unknown[] = [MEAT, COOK], createdAt = new Date('2026-08-01T10:00:00Z')) => ({ type: 'TUI', lines, createdAt, updatedAt: createdAt });
  const blank = (over: object = {}) => ({ id: 'e1', type: 'TUI', defaultsAt: null, products: [], salaries: [], additionals: [], services: [], ...over });
  const booking = { id: 'b', eventDate: new Date('2026-08-12T14:00:00Z'), hallId: null };

  function setUp(events: object[], day: object = {}) {
    const repo = makeRepo(MINE);
    repo.listDefaults = vi.fn(async () => [row()]) as never;
    repo.bookingsRestaurant = vi.fn(async () => 'r1') as never;
    repo.bookings = vi.fn(async () => [booking]) as never;
    repo.listDays = vi.fn(async () => [{ id: 'd', date: '2026-08-12', isClosed: false, extras: [], events, ...day }]) as never;
    return { repo, service: new ExpenseService(repo) };
  }

  it('fill a new day, over the names of the day before; services are still copied', async () => {
    const { repo, service } = setUp([]);
    repo.createDay = vi.fn(async () => ({ id: 'd1', events: [{ id: 'e1', type: 'TUI' }, { id: 'e2', type: 'NAHOR' }] })) as never;
    const lines = { products: [{ name: 'Rice', unit: 'kg' }], salaries: [], additionals: [], services: [{ name: 'Host' }] };
    repo.lastWritten = vi.fn(async () => ({ events: [{ type: 'TUI', ...lines }, { type: 'NAHOR', ...lines }] })) as never;
    await service.createDay(MINE, '2026-08-20');
    expect(repo.replaceExpenses).toHaveBeenCalledTimes(1);
    expect(repo.replaceExpenses).toHaveBeenCalledWith('e1', [MEAT, COOK]);
    expect(repo.cloneLines).toHaveBeenCalledWith('e1', [], [], [], [{ name: 'Host' }]);
    expect(repo.cloneLines).toHaveBeenCalledWith('e2', [{ name: 'Rice', unit: 'kg' }], [], [], [{ name: 'Host' }]);
  });

  it('fill a department once a booking lands on it, and only one nobody has touched', async () => {
    const { repo, service } = setUp([blank(), blank({ id: 'morning', type: 'NAHOR' })]);
    await service.listDays(MINE);
    expect(repo.replaceExpenses).toHaveBeenCalledTimes(1);
    expect(repo.replaceExpenses).toHaveBeenCalledWith('e1', [MEAT, COOK], true);

    for (const [events, day] of [
      [[blank({ defaultsAt: new Date() })]],                                   // cleared by hand
      [[blank({ salaries: [{ name: 'Waiter', amountSum: 1, amountUsdCents: 0 }] })]], // already worked on
      [[blank()], { isClosed: true }],
      [[blank()], { date: '2026-07-31' }],                                     // before there was a default
    ] as [object[], object?][]) {
      const other = setUp(events, day);
      await other.service.listDays(MINE);
      expect(other.repo.replaceExpenses).not.toHaveBeenCalled();
    }
  });

  it('go into an empty department on request, and never over typed figures', async () => {
    const { repo, service } = setUp([]);
    await service.applyDefaults(MINE, 'e1');
    expect(repo.replaceExpenses).toHaveBeenCalledWith('e1', [MEAT, COOK]);
    repo.findEvent = vi.fn(async () => ({ ...blank({ salaries: [{ name: 'Cook', amountSum: 5, amountUsdCents: 0 }] }), day: { managerId: MINE } })) as never;
    expect((await service.applyDefaults(MINE, 'e1').catch((e) => e)).status).toBe(409);
    repo.findEvent = vi.fn(async () => ({ ...blank(), day: { managerId: THEIRS } })) as never;
    expect((await service.applyDefaults(MINE, 'e1').catch((e) => e)).status).toBe(404);
  });

  it('when changed, reach the days still holding the old ones exactly', async () => {
    const { repo, service } = setUp([]);
    const { kind: _k, ...meat } = MEAT; const { kind: _c, ...cook } = COOK;
    repo.departmentsFrom = vi.fn(async () => [
      blank({ id: 'same', products: [meat], salaries: [cook] }),
      blank({ id: 'edited', products: [{ ...meat, amountSum: 1 }], salaries: [cook] }),
      blank({ id: 'cleared' }),
    ]) as never;
    expect(await service.saveDefault(MINE, 'TUI', [COOK])).toEqual({ updated: 1 });
    expect(repo.replaceExpenses).toHaveBeenCalledTimes(1);
    expect(repo.replaceExpenses).toHaveBeenCalledWith('same', [COOK]);
  });

  it('name only a hall of this restaurant, and lose one that was deleted', async () => {
    const { repo, service } = setUp([]);
    expect((await service.saveDefault(MINE, 'TUI', [{ ...COOK, hall: 'theirs' }]).catch((e) => e)).status).toBe(400);
    repo.listDefaults = vi.fn(async () => [row([{ ...COOK, hall: 'gone' }, { ...COOK, hall: 'mine' }, { kind: 'SERVICE', name: 'x' }])]) as never;
    expect((await service.listDefaults(MINE))[0].lines.map((one) => one.hall)).toEqual([null, 'mine']);
  });
});

describe('the bookings in the ledger', () => {
  const BOOKING = {
    id: 'b1', eventNumber: 7, section: 'SMALL_BANQUET', status: 'CONFIRMED', customerName: 'Aziz',
    eventDate: new Date('2026-08-12T14:00:00Z'), guestCount: 100,
    totalSum: 5_000_000, totalCents: 500_000_000, paidCents: 0, outstandingCents: 500_000_000,
  };
  const ACTOR = { id: MINE, username: 'manager', role: 'RESTAURANT_MANAGER' as never };

  function withBooking() {
    const repo = makeRepo(MINE);
    repo.bookingsRestaurant = vi.fn(async () => 'r1') as never;
    repo.bookings = vi.fn(async () => [BOOKING]) as never;
    repo.findBooking = vi.fn(async (_r: string, id: string) => (id === 'b1' ? BOOKING : null)) as never;
    const bills = { addAdjustment: vi.fn(async () => {}) };
    return { repo, bills, service: new ExpenseService(repo, bills) };
  }

  it('opens the day a booking falls on, so the evening is in the ledger before anybody types in it', async () => {
    const { repo, service } = withBooking();
    const day = { id: 'd', date: '2026-08-12', events: [{ id: 'n', type: 'NAHOR' }, { id: 't', type: 'TUI' }] };
    repo.listDays = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([day]) as never;
    const [out] = await service.listDays(MINE);
    expect(repo.openDays).toHaveBeenCalledWith(MINE, ['2026-08-12']);
    expect(out.events.map((e) => e.bookings.length)).toEqual([0, 1]);
  });

  it('a price changed here is written on the invoice, by the person who changed it', async () => {
    const { bills, service } = withBooking();
    await service.adjustBooking(MINE, 'b1', -100, 'Discount', ACTOR);
    expect(bills.addAdjustment).toHaveBeenCalledWith('r1', 'SMALL_BANQUET', 7, -100, 'Discount', ACTOR);
  });

  it('404s for a booking of another restaurant, and for a manager with none', async () => {
    const { repo, bills, service } = withBooking();
    await expect(service.adjustBooking(MINE, 'other', 100, 'x', ACTOR)).rejects.toMatchObject({ status: 404 });
    repo.bookingsRestaurant = vi.fn(async () => null) as never;
    await expect(service.adjustBooking(MINE, 'b1', 100, 'x', ACTOR)).rejects.toMatchObject({ status: 404 });
    expect(bills.addAdjustment).not.toHaveBeenCalled();
  });

  it('will not delete a day that has bookings', async () => {
    const { repo, service } = withBooking();
    await expect(service.removeDay(MINE, 'd1')).rejects.toMatchObject({ status: 409 });
    expect(repo.deleteDay).not.toHaveBeenCalled();
  });
});

describe('naming a hall on an expense', () => {
  const WRITES = MUTATIONS.filter((one) => /^(add|update)/.test(one.name) && one.name !== 'updateDay');
  const call = (name: string, hall: string) => {
    const service = new ExpenseService(makeRepo(MINE)) as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    return service[name](MINE, 'my-id', { ...LINE, hall });
  };

  it('is offered on every kind of line and on the guests without a booking', () => {
    expect(WRITES).toHaveLength(11);
  });

  for (const { name } of WRITES) {
    it(`${name} takes a hall of this restaurant, or all of them, and no other`, async () => {
      await expect(call(name, 'mine')).resolves.toBeDefined();
      await expect(call(name, 'ALL')).resolves.toBeDefined();
      await expect(call(name, 'another-restaurants')).rejects.toMatchObject({ status: 400 });
    });
  }
});
