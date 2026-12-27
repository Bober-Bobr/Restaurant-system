import { prisma } from '../../db/prisma.js';
import { bookingsManagers, ledgerBookings } from '../../utils/ledgerBookings.js';
import type { LedgerHall } from '../../utils/ledgerHalls.js';
import type { DefaultLine } from './expense.schema.js';

export const EVENT_TYPES = ['NAHOR', 'FOTIHA', 'TUI', 'OTHERS'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

const lineOrder = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];
const eventInclude = {
  products: { orderBy: lineOrder },
  salaries: { orderBy: lineOrder },
  additionals: { orderBy: lineOrder },
  services: { orderBy: lineOrder }
};
const dayInclude = {
  events: { include: eventInclude, orderBy: { createdAt: 'asc' as const } },
  extras: { orderBy: lineOrder }
};

export type UpdateDayData = {
  allocatedSum?: number;
  report?: string | null;
};

export type UpdateEventData = {
  bookingName?: string | null;
  guestCount?: number;
  pricePerGuestSum?: number;
  // The per-guest price in dollars (US cents), beside the so'm one. Never
  // added to it — see utils/ledgerMoney.ts.
  pricePerGuestUsdCents?: number;
  report?: string | null;
  // null clears the override and returns to guests x price per guest. Each
  // currency carries its own override and falls back to its own computed
  // figure, so overriding one can never silently zero the other.
  manualGuestsSum?: number | null;
  manualGuestsUsdCents?: number | null;
  hall?: string | null;
};

export type ProductData = {
  name: string;
  quantity?: number;
  unit?: string;
  amountSum?: number;
  amountUsdCents?: number;
  // Which hall it was for (utils/ledgerHalls.ts).
  hall?: string | null;
};

export type LineData = {
  name: string;
  amountSum?: number;
  amountUsdCents?: number;
  // Which hall it was for (utils/ledgerHalls.ts).
  hall?: string | null;
};

export class ExpenseRepository {
  listDays(managerId: string) {
    return prisma.expenseDay.findMany({ where: { managerId }, orderBy: { date: 'desc' }, include: dayInclude });
  }

  /** The restaurant whose bookings this manager's ledger shows, or null. */
  async bookingsRestaurant(managerId: string): Promise<string | null> {
    const user = await prisma.adminUser.findUnique({ where: { id: managerId }, select: { restaurantId: true } });
    if (!user?.restaurantId) return null;
    return (await bookingsManagers([user.restaurantId])).get(user.restaurantId) === managerId ? user.restaurantId : null;
  }

  /** The halls of this manager's restaurant, both sections, for naming and choosing one. */
  async halls(managerId: string): Promise<LedgerHall[]> {
    const user = await prisma.adminUser.findUnique({ where: { id: managerId }, select: { restaurantId: true } });
    if (!user?.restaurantId) return [];
    return prisma.hall.findMany({
      where: { restaurantId: user.restaurantId },
      orderBy: [{ section: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, section: true, isActive: true },
    });
  }

  bookings(restaurantId: string, days?: { fromKey: string; toKey: string }) {
    return ledgerBookings([restaurantId], days);
  }

  /** A booking of this restaurant, by the ids "Change the total" needs. */
  findBooking(restaurantId: string, id: string) {
    return prisma.event.findFirst({ where: { id, restaurantId }, select: { section: true, eventNumber: true } });
  }

  /**
   * Open the days that have bookings and no page yet, so there is somewhere to
   * enter what they cost. Two readers may do this at once, hence skipDuplicates.
   */
  async openDays(managerId: string, dates: string[]) {
    if (dates.length === 0) return;
    await prisma.expenseDay.createMany({ data: dates.map((date) => ({ managerId, date })), skipDuplicates: true });
    const days = await prisma.expenseDay.findMany({ where: { managerId, date: { in: dates } }, select: { id: true } });
    await prisma.dayEvent.createMany({
      data: days.flatMap((day) => EVENT_TYPES.map((type) => ({ dayId: day.id, type }))), skipDuplicates: true,
    });
  }

  // Selected days (any status), oldest first, for a multi-file export.
  listByIds(managerId: string, ids: string[]) {
    return prisma.expenseDay.findMany({
      where: { managerId, id: { in: ids } },
      orderBy: { date: 'asc' },
      include: dayInclude
    });
  }

  reopenDay(id: string) {
    return prisma.expenseDay.update({ where: { id }, data: { isClosed: false, closedAt: null }, include: dayInclude });
  }

  findDay(managerId: string, date: string) {
    return prisma.expenseDay.findUnique({ where: { managerId_date: { managerId, date } }, include: dayInclude });
  }

  findDayById(id: string) {
    return prisma.expenseDay.findUnique({ where: { id }, include: dayInclude });
  }

  /** The last day before this one with any line written in it. */
  lastWritten(managerId: string, before: string) {
    const some = { some: {} };
    return prisma.expenseDay.findFirst({
      where: {
        managerId, date: { lt: before },
        events: { some: { OR: [{ products: some }, { salaries: some }, { additionals: some }, { services: some }] } },
      },
      orderBy: { date: 'desc' }, include: dayInclude,
    });
  }

  // A new day starts with its four (empty) event departments.
  createDay(managerId: string, date: string) {
    return prisma.expenseDay.create({
      data: { managerId, date, events: { create: EVENT_TYPES.map((type) => ({ type })) } },
      include: dayInclude
    });
  }

  // Copy line *structure* (names/units) into an event, with blank numbers.
  async cloneLines(eventId: string, products: ProductData[], salaries: LineData[], additionals: LineData[], services: LineData[]) {
    const ops = [
      ...products.map((p, i) => prisma.productExpense.create({ data: { name: p.name, unit: p.unit, quantity: 0, amountSum: 0, amountUsdCents: 0, eventId, sortOrder: i } })),
      ...salaries.map((s, i) => prisma.salaryExpense.create({ data: { name: s.name, amountSum: 0, amountUsdCents: 0, eventId, sortOrder: i } })),
      ...additionals.map((a, i) => prisma.additionalExpense.create({ data: { name: a.name, amountSum: 0, amountUsdCents: 0, eventId, sortOrder: i } })),
      ...services.map((s, i) => prisma.serviceExpense.create({ data: { name: s.name, amountSum: 0, amountUsdCents: 0, eventId, sortOrder: i } }))
    ];
    if (ops.length) await prisma.$transaction(ops);
  }

  // ── Default expenses ──

  listDefaults(managerId: string) {
    return prisma.expenseDefault.findMany({ where: { managerId } });
  }

  saveDefault(managerId: string, type: string, lines: DefaultLine[]) {
    return prisma.expenseDefault.upsert({
      where: { managerId_type: { managerId, type } },
      create: { managerId, type, lines }, update: { lines },
    });
  }

  deleteDefault(managerId: string, type: string) {
    return prisma.expenseDefault.deleteMany({ where: { managerId, type } });
  }

  /**
   * Replace a department's spending lines, all or nothing. `onlyIfNew` is for
   * filling in by itself: two pages open at once both find the department empty,
   * and the one that sets the mark is the one that fills it.
   */
  async replaceExpenses(eventId: string, lines: DefaultLine[], onlyIfNew = false) {
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.dayEvent.updateMany({
        where: { id: eventId, ...(onlyIfNew ? { defaultsAt: null } : {}) }, data: { defaultsAt: new Date() },
      });
      if (claimed.count === 0) return false;
      await tx.productExpense.deleteMany({ where: { eventId } });
      await tx.salaryExpense.deleteMany({ where: { eventId } });
      await tx.additionalExpense.deleteMany({ where: { eventId } });
      const of = (kind: DefaultLine['kind']) => lines.filter((line) => line.kind === kind);
      const line = (one: DefaultLine, sortOrder: number) => ({
        eventId, sortOrder, name: one.name, amountSum: one.amountSum, amountUsdCents: one.amountUsdCents, hall: one.hall,
      });
      await tx.productExpense.createMany({
        data: of('PRODUCT').map((one, i) => ({ ...line(one, i), quantity: one.quantity, unit: one.unit })),
      });
      await tx.salaryExpense.createMany({ data: of('SALARY').map(line) });
      await tx.additionalExpense.createMany({ data: of('ADDITIONAL').map(line) });
      return true;
    });
  }

  findEvent(id: string) {
    return prisma.dayEvent.findUnique({ where: { id }, include: { ...eventInclude, day: { select: { managerId: true } } } });
  }

  /** The departments of this type from a day on, with their lines. */
  departmentsFrom(managerId: string, type: string, date: string) {
    return prisma.dayEvent.findMany({
      where: { type, defaultsAt: { not: null }, day: { managerId, date: { gte: date }, isClosed: false } }, include: eventInclude,
    });
  }

  updateDay(id: string, data: UpdateDayData) {
    return prisma.expenseDay.update({ where: { id }, data, include: dayInclude });
  }

  closeDay(id: string) {
    return prisma.expenseDay.update({ where: { id }, data: { isClosed: true, closedAt: new Date() }, include: dayInclude });
  }

  deleteDay(id: string) {
    return prisma.expenseDay.delete({ where: { id } });
  }

  // Ownership lookups traverse line → event → day → manager.
  async ownerOfEvent(eventId: string): Promise<string | null> {
    const row = await prisma.dayEvent.findUnique({ where: { id: eventId }, select: { day: { select: { managerId: true } } } });
    return row?.day.managerId ?? null;
  }

  updateEvent(id: string, data: UpdateEventData) {
    return prisma.dayEvent.update({ where: { id }, data });
  }
  async ownerOfProduct(id: string): Promise<string | null> {
    const row = await prisma.productExpense.findUnique({ where: { id }, select: { event: { select: { day: { select: { managerId: true } } } } } });
    return row?.event.day.managerId ?? null;
  }
  async ownerOfSalary(id: string): Promise<string | null> {
    const row = await prisma.salaryExpense.findUnique({ where: { id }, select: { event: { select: { day: { select: { managerId: true } } } } } });
    return row?.event.day.managerId ?? null;
  }
  async ownerOfAdditional(id: string): Promise<string | null> {
    const row = await prisma.additionalExpense.findUnique({ where: { id }, select: { event: { select: { day: { select: { managerId: true } } } } } });
    return row?.event.day.managerId ?? null;
  }
  async ownerOfService(id: string): Promise<string | null> {
    const row = await prisma.serviceExpense.findUnique({ where: { id }, select: { event: { select: { day: { select: { managerId: true } } } } } });
    return row?.event.day.managerId ?? null;
  }
  async ownerOfExtra(id: string): Promise<string | null> {
    const row = await prisma.dayExtraExpense.findUnique({ where: { id }, select: { day: { select: { managerId: true } } } });
    return row?.day.managerId ?? null;
  }

  createProduct(eventId: string, data: ProductData) {
    return prisma.productExpense.create({ data: { ...data, eventId } });
  }
  updateProduct(id: string, data: Partial<ProductData>) {
    return prisma.productExpense.update({ where: { id }, data });
  }
  deleteProduct(id: string) {
    return prisma.productExpense.delete({ where: { id } });
  }

  createSalary(eventId: string, data: LineData) {
    return prisma.salaryExpense.create({ data: { ...data, eventId } });
  }
  updateSalary(id: string, data: Partial<LineData>) {
    return prisma.salaryExpense.update({ where: { id }, data });
  }
  deleteSalary(id: string) {
    return prisma.salaryExpense.delete({ where: { id } });
  }

  createAdditional(eventId: string, data: LineData) {
    return prisma.additionalExpense.create({ data: { ...data, eventId } });
  }
  updateAdditional(id: string, data: Partial<LineData>) {
    return prisma.additionalExpense.update({ where: { id }, data });
  }
  deleteAdditional(id: string) {
    return prisma.additionalExpense.delete({ where: { id } });
  }

  createService(eventId: string, data: LineData) {
    return prisma.serviceExpense.create({ data: { ...data, eventId } });
  }
  updateService(id: string, data: Partial<LineData>) {
    return prisma.serviceExpense.update({ where: { id }, data });
  }
  deleteService(id: string) {
    return prisma.serviceExpense.delete({ where: { id } });
  }

  // Day-level additional expenses (separate from the per-event lines above).
  createExtra(dayId: string, data: LineData) {
    return prisma.dayExtraExpense.create({ data: { ...data, dayId } });
  }
  updateExtra(id: string, data: Partial<LineData>) {
    return prisma.dayExtraExpense.update({ where: { id }, data });
  }
  deleteExtra(id: string) {
    return prisma.dayExtraExpense.delete({ where: { id } });
  }
}
