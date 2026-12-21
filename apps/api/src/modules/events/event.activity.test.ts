import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('./event.ledgerSync.js', () => ({ syncEventToLedger: vi.fn(async () => {}) }));
vi.mock('./event.floorTables.js', () => ({
  resolveFloorTables: vi.fn(async (_r: string, _s: string, req: any) => ({
    selections: req.payload.floorTables ?? [], wholeHall: false, hallId: req.hallId ?? null, guestCount: req.guestCount,
  })),
  writeFloorTables: vi.fn(async () => {}),
  releaseDayLayoutTables: vi.fn(async () => {}),
}));

const { EventService } = await import('./event.service.js');
import { diffEvent, type Actor } from './event.activity.js';

const HOSTESS: Actor = { id: 'h1', username: 'hostess1', role: 'HOSTESS' as never };
const SUPERVISOR: Actor = { id: 's1', username: 'boss', role: 'SUPERVISOR' as never };

const BOOKING = {
  id: 'cuid-1', eventNumber: 42, customerName: 'Aziz', customerPhone: null as string | null,
  eventDate: new Date('2026-12-24T14:00:00Z'), originalEventDate: null, guestCount: 10, depositCents: 0n,
  status: 'CONFIRMED', createdById: 'h1', createdBy: 'hostess1', menuConfig: null as unknown,
  tableCategory: { name: 'Gold', ratePerPerson: 10_000 }, hall: { name: 'Street' }, wholeHall: false,
  floorTables: [{ floorTableId: 'a', floorTable: { label: '10' } }, { floorTableId: 'b', floorTable: { label: '9' } }],
  selections: [], payments: [{ id: 'p1', amountCents: 5_000n }], adjustments: [],
};

function make(row: Record<string, unknown> | null = {}) {
  let stored: any = row === null ? null : { ...BOOKING, ...row };
  const repo = {
    getByNumber: vi.fn(async () => stored),
    create: vi.fn(async (_r: string, _s: string, data: any) => ({ ...BOOKING, payments: [], ...data })),
    updateByNumber: vi.fn(async (_r: string, _s: string, _n: number, data: any) => {
      const given = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
      stored = { ...stored, ...given };
      return stored;
    }),
    addPayment: vi.fn(async (..._a: unknown[]) => {}),
    deletePayment: vi.fn(async (..._a: unknown[]) => {}),
    addAdjustment: vi.fn(async (..._a: unknown[]) => {}),
    addActivity: vi.fn(async (..._a: any[]) => {}),
    markChanged: vi.fn(async (..._a: unknown[]) => {}),
    listActivity: vi.fn(async () => [{ id: 'x', kind: 'PAYMENT', actor: 'boss', actorRole: 'SUPERVISOR', amountCents: 5_000n, detail: null, createdAt: new Date() }]),
  };
  return { repo, service: new EventService(repo as never) };
}
const status = async (run: () => Promise<unknown>) => {
  try { await run(); return 200; } catch (e) { return (e as { status?: number }).status ?? 0; }
};
const recorded = (repo: ReturnType<typeof make>['repo']) => repo.addActivity.mock.calls.map((c) => c[1]);

beforeEach(() => vi.clearAllMocks());

describe('a booking carries who did what', () => {
  it('who created it, on the booking and in the history', async () => {
    const { service, repo } = make();
    const out = await service.createEvent('r1', 'SMALL_BANQUET', { customerName: 'Aziz', guestCount: 4, eventDate: new Date() }, HOSTESS);
    expect(repo.create.mock.calls[0][2]).toMatchObject({ createdBy: 'hostess1', createdById: 'h1' });
    expect(recorded(repo)).toEqual([{ kind: 'CREATED', actor: 'hostess1', actorRole: 'HOSTESS' }]);
    expect(out.createdBy).toBe('hostess1');
    // The account id is for the server's own check.
    expect(out).not.toHaveProperty('createdById');
  });

  it('and a deposit taken with it', async () => {
    const { service, repo } = make();
    await service.createEvent('r1', 'SMALL_BANQUET', { customerName: 'A', guestCount: 4, eventDate: new Date(), depositCents: 500 }, HOSTESS);
    expect(recorded(repo)[0].detail).toEqual({ changes: [{ field: 'depositCents', from: null, to: 500 }] });
  });

  it('who took a payment — on the payment itself', async () => {
    const { service, repo } = make();
    await service.addPayment('r1', 'SMALL_BANQUET', 42, 20_000, undefined, SUPERVISOR);
    expect(repo.addPayment).toHaveBeenCalledWith('cuid-1', 20_000, undefined, 'boss');
    expect(recorded(repo)).toEqual([{ kind: 'PAYMENT', amountCents: 20_000, actor: 'boss', actorRole: 'SUPERVISOR' }]);
    // Taking money does not change the booking.
    expect(repo.markChanged).not.toHaveBeenCalled();
  });

  it('who removed one, and how much it was', async () => {
    const { service, repo } = make();
    await service.removePayment('r1', 'SMALL_BANQUET', 42, 'p1', SUPERVISOR);
    expect(recorded(repo)[0]).toMatchObject({ kind: 'PAYMENT_REMOVED', amountCents: 5_000, actor: 'boss' });
    const other = make();
    await other.service.removePayment('r1', 'SMALL_BANQUET', 42, 'not-here', SUPERVISOR);
    expect(other.repo.addActivity).not.toHaveBeenCalled();
  });

  it('who changed it, with only what really changed', async () => {
    const { service, repo } = make();
    const out = await service.updateEvent('r1', 'SMALL_BANQUET', 42, { customerName: 'Aziz', guestCount: 12, customerPhone: '' }, SUPERVISOR);
    expect(recorded(repo)).toEqual([{
      kind: 'UPDATED', actor: 'boss', actorRole: 'SUPERVISOR',
      detail: { changes: [{ field: 'guestCount', from: 10, to: 12 }] },
    }]);
    expect(repo.markChanged).toHaveBeenCalledWith('cuid-1', 'boss');
    expect(out.lastChangedBy).toBe('boss');
  });

  it('nothing for a form saved unchanged', async () => {
    const { service, repo } = make();
    await service.updateEvent('r1', 'SMALL_BANQUET', 42, { customerName: 'Aziz', guestCount: 10 }, SUPERVISOR);
    expect(repo.addActivity).not.toHaveBeenCalled();
    expect(repo.markChanged).not.toHaveBeenCalled();
  });

  it('who moved it, and who changed the total and why', async () => {
    const { service, repo } = make();
    await service.rescheduleEvent('r1', 'SMALL_BANQUET', 42, new Date('2026-12-25T14:00:00Z'), SUPERVISOR);
    expect(recorded(repo)[0]).toMatchObject({ kind: 'RESCHEDULED', detail: { changes: [{ field: 'eventDate' }] } });
    await service.addAdjustment('r1', 'SMALL_BANQUET', 42, 1_000, 'cake', SUPERVISOR);
    expect(recorded(repo)[1]).toMatchObject({ kind: 'TOTAL_CHANGED', amountCents: 1_000, detail: { comment: 'cake' } });
  });

  it('a history that cannot be written never fails a payment already taken', async () => {
    const { service, repo } = make();
    repo.addActivity.mockRejectedValueOnce(new Error('db'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await status(() => service.addPayment('r1', 'SMALL_BANQUET', 42, 100, undefined, SUPERVISOR))).toBe(200);
    quiet.mockRestore();
  });

  it('is read back as plain numbers, for a booking the caller can see', async () => {
    const { service } = make();
    const rows = await service.listActivity('r1', 'SMALL_BANQUET', 42);
    expect(rows[0].amountCents).toBe(5_000);
    expect(() => JSON.stringify(rows)).not.toThrow();
    expect(await status(() => make(null).service.listActivity('r1', 'SMALL_BANQUET', 42))).toBe(404);
  });

  it('every write in the controller says who is making it', () => {
    // The last argument is optional, so a call that forgot it would compile and
    // quietly record nobody.
    const src = readFileSync(join(__dirname, 'event.controller.ts'), 'utf8');
    for (const call of ['createEvent', 'updateEvent', 'addPayment', 'addAdjustment', 'removePayment', 'rescheduleEvent']) {
      const at = src.indexOf(`eventService.${call}(`);
      expect(at, call).toBeGreaterThan(-1);
      expect(src.slice(at, src.indexOf('\n    response', at)), call).toContain('actorOf(request)');
    }
  });
});

describe('what counts as a change', () => {
  it('tables are compared by number, in any order — a day\'s own copies are the same tables', () => {
    const copies = { ...BOOKING, floorTables: [{ floorTableId: 'x', floorTable: { label: '9' } }, { floorTableId: 'y', floorTable: { label: '10' } }] };
    expect(diffEvent(BOOKING, copies)).toEqual([]);
    expect(diffEvent(BOOKING, { ...BOOKING, floorTables: [] })).toEqual([{ field: 'tables', from: '9, 10', to: null }]);
    expect(diffEvent(BOOKING, { ...BOOKING, floorTables: [], wholeHall: true })).toEqual([{ field: 'tables', from: '9, 10', to: '*' }]);
  });

  it('a menu is one change however the database orders its keys', () => {
    const a = { ...BOOKING, menuConfig: { sessionKind: 'dining', x: { b: 1, a: [1, 2] } } };
    expect(diffEvent(a, { ...BOOKING, menuConfig: { x: { a: [1, 2], b: 1 }, sessionKind: 'dining' } })).toEqual([]);
    expect(diffEvent(a, { ...BOOKING, menuConfig: { sessionKind: 'banquet' } })).toEqual([{ field: 'menu' }]);
  });
});

describe('a hostess changes only a booking she took', () => {
  const patch = (row: Record<string, unknown>, payload: Record<string, unknown>, actor = HOSTESS) =>
    status(() => make(row).service.updateEvent('r1', 'SMALL_BANQUET', 42, payload as never, actor));

  it('her own, yes; anybody else\'s, or one from before names were kept, no', async () => {
    expect(await patch({}, { menuConfig: { sessionKind: 'dining' } })).toBe(200);
    expect(await patch({ createdById: 's1' }, { guestCount: 11 })).toBe(403);
    expect(await patch({ createdById: null }, { guestCount: 11 })).toBe(403);
    expect(await patch({ createdById: 's1' }, { guestCount: 11 }, SUPERVISOR)).toBe(200);
  });

  it('and she cannot cancel, close or reopen it, or set a debt date', async () => {
    expect(await patch({}, { status: 'CANCELLED' })).toBe(403);
    expect(await patch({}, { status: 'COMPLETED' })).toBe(403);
    expect(await patch({ status: 'COMPLETED' }, { status: 'CONFIRMED' })).toBe(403);
    expect(await patch({}, { debtDeadline: null })).toBe(403);
    expect(await patch({}, { status: 'CONFIRMED' })).toBe(200);
  });
});

describe('an Employee books on the banquet tablet', () => {
  const EMPLOYEE: Actor = { id: 'e1', username: 'sardor', role: 'EMPLOYEE' as never };
  const booking = { customerName: 'A', guestCount: 4, eventDate: new Date() };

  it('may create one, in their own name, but not one already closed or cancelled', async () => {
    const { service, repo } = make();
    await service.createEvent('r1', 'BANQUET', { ...booking, status: 'CONFIRMED' as never }, EMPLOYEE);
    expect(repo.create.mock.calls[0][2]).toMatchObject({ createdBy: 'sardor' });
    for (const bad of ['COMPLETED', 'CANCELLED']) {
      expect(await status(() => make().service.createEvent('r1', 'BANQUET', { ...booking, status: bad as never }, EMPLOYEE))).toBe(403);
    }
  });

  it('and reaches no other route that changes a booking', () => {
    const lines = readFileSync(join(__dirname, 'event.routes.ts'), 'utf8').split('\n')
      .filter((l) => /^router\.(post|patch|put|delete)\(/.test(l) && l.includes('AdminRole.EMPLOYEE'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("router.post('/', ");
  });
});
