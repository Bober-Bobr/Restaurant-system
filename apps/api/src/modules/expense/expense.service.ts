import createHttpError from 'http-errors';
import { attachBookings, ledgerSlot, type LedgerBooking } from '../../utils/ledgerBookings.js';
import { WHOLE_RESTAURANT, withAutoHalls, type LedgerHall } from '../../utils/ledgerHalls.js';
import { isUnfilled, isUntouched, ledgerToday, toFill } from '../../utils/expenseDefaults.js';
import type { Section } from '../../utils/section.js';
import type { Actor } from '../events/event.activity.js';
import {
  ExpenseRepository,
  type LineData,
  type ProductData,
  type UpdateDayData,
  type UpdateEventData
} from './expense.repository.js';
import { defaultLineSchema, type DefaultLine } from './expense.schema.js';

function addDays(date: string, delta: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** The one thing the ledger asks of the events module: change a bill's total. */
export type Bills = {
  addAdjustment(
    restaurantId: string, section: Section, eventNumber: number, amountCents: number, comment: string, actor?: Actor,
  ): Promise<unknown>;
};

export class ExpenseService {
  constructor(private readonly repo: ExpenseRepository, private readonly bills?: Bills) {}

  /** Every day, with the bookings read from their invoices as they stand now. */
  async listDays(managerId: string) {
    const [bookings, halls] = await Promise.all([this.bookingsOf(managerId), this.repo.halls(managerId)]);
    let days = await this.repo.listDays(managerId);
    const known = new Set(days.map((day) => day.date));
    const missing = [...new Set(bookings.map((one) => ledgerSlot(one.eventDate).date))].filter((date) => !known.has(date));
    if (missing.length > 0) {
      await this.repo.openDays(managerId, missing);
      days = await this.repo.listDays(managerId);
    }
    let rows = attachBookings(days, bookings);
    if (await this.fillDefaults(managerId, rows)) {
      rows = attachBookings(await this.repo.listDays(managerId), bookings);
    }
    return withAutoHalls(rows, halls);
  }

  // ── Default expenses (utils/expenseDefaults.ts) ──

  /** Each department's default lines. A line that no longer reads is dropped, not fatal. */
  async listDefaults(managerId: string) {
    const [rows, halls] = await Promise.all([this.repo.listDefaults(managerId), this.repo.halls(managerId)]);
    const known = new Set([WHOLE_RESTAURANT, ...halls.map((one) => one.id)]);
    return rows.map((row) => ({
      type: row.type, createdAt: row.createdAt, updatedAt: row.updatedAt,
      lines: (Array.isArray(row.lines) ? row.lines : []).flatMap((line) => {
        const read = defaultLineSchema.safeParse(line);
        if (!read.success) return [];
        // A hall deleted since means "automatic", as on any other line.
        return [{ ...read.data, hall: read.data.hall && known.has(read.data.hall) ? read.data.hall : null }];
      }),
    })).filter((row) => row.lines.length > 0);
  }

  private async fillDefaults(managerId: string, days: Parameters<typeof toFill>[0]): Promise<boolean> {
    const defaults = await this.listDefaults(managerId);
    const lines = new Map(defaults.map((one) => [one.type, one.lines]));
    let filled = false;
    for (const one of toFill(days, defaults)) {
      filled = (await this.repo.replaceExpenses(one.id, lines.get(one.type)!, true)) || filled;
    }
    return filled;
  }

  /**
   * Save a department's default. Days from today on that still hold the OLD
   * default exactly are given the new one, or every booking already in the book
   * would keep the prices of the day it was opened. An empty default is removed.
   */
  async saveDefault(managerId: string, type: string, lines: DefaultLine[]) {
    for (const hall of new Set(lines.map((one) => one.hall))) await this.requireHall(managerId, hall);
    const before = (await this.listDefaults(managerId)).find((one) => one.type === type)?.lines ?? [];
    if (lines.length === 0) await this.repo.deleteDefault(managerId, type);
    else await this.repo.saveDefault(managerId, type, lines);
    let updated = 0;
    if (before.length > 0) {
      for (const event of await this.repo.departmentsFrom(managerId, type, ledgerToday())) {
        if (!isUntouched(event, before) || isUntouched(event, lines)) continue;
        await this.repo.replaceExpenses(event.id, lines);
        updated += 1;
      }
    }
    return { updated };
  }

  /** Fill an EMPTY department from its default. Never over figures somebody typed. */
  async applyDefaults(managerId: string, eventId: string) {
    const event = await this.repo.findEvent(eventId);
    if (!event || event.day.managerId !== managerId) throw createHttpError(404, 'Event not found');
    if (!isUnfilled(event)) throw createHttpError(409, 'This department already has expenses.');
    const saved = (await this.listDefaults(managerId)).find((one) => one.type === event.type);
    if (!saved) throw createHttpError(404, 'There is no default for this department yet.');
    await this.repo.replaceExpenses(eventId, saved.lines);
  }

  async clearExpenses(managerId: string, eventId: string) {
    await this.requireOwnEvent(managerId, eventId);
    await this.repo.replaceExpenses(eventId, []);
  }

  listHalls(managerId: string): Promise<LedgerHall[]> {
    return this.repo.halls(managerId);
  }

  /** An expense may name a hall of this manager's own restaurant and no other. */
  private async requireHall(managerId: string, hall: string | null | undefined) {
    if (!hall || hall === WHOLE_RESTAURANT) return;
    if (!(await this.repo.halls(managerId)).some((one) => one.id === hall)) throw createHttpError(400, 'Hall not found');
  }

  private async bookingsOf(managerId: string, days?: { fromKey: string; toKey: string }): Promise<LedgerBooking[]> {
    const restaurantId = await this.repo.bookingsRestaurant(managerId);
    return restaurantId ? this.repo.bookings(restaurantId, days) : [];
  }

  /**
   * Change a booking's price from the ledger. It changes the INVOICE, by the
   * Invoices page's own rules and into the same history, so there is no second
   * figure to disagree with it.
   */
  async adjustBooking(managerId: string, bookingId: string, amountCents: number, comment: string, actor: Actor) {
    const restaurantId = await this.repo.bookingsRestaurant(managerId);
    const booking = restaurantId ? await this.repo.findBooking(restaurantId, bookingId) : null;
    if (!restaurantId || !booking) throw createHttpError(404, 'Booking not found');
    await this.bills!.addAdjustment(
      restaurantId, booking.section as Section, booking.eventNumber, amountCents, comment, actor,
    );
  }

  /**
   * Create a day with its four departments: the date asked for, else today, else
   * the next day without a page. (Counting from the LATEST day stopped working
   * once bookings opened days months ahead.)
   *
   * A department with a default starts from it. One without copies the names and
   * units of the last day that had any, with every number blank.
   */
  async createDay(managerId: string, date?: string) {
    let targetDate = date ?? ledgerToday();
    let existing = await this.repo.findDay(managerId, targetDate);
    if (existing && date) return existing;
    while (existing) {
      targetDate = addDays(targetDate, 1);
      existing = await this.repo.findDay(managerId, targetDate);
    }

    const [source, defaults] = await Promise.all([
      this.repo.lastWritten(managerId, targetDate), this.listDefaults(managerId),
    ]);
    const day = await this.repo.createDay(managerId, targetDate);
    for (const event of day.events) {
      const src = source?.events.find((e) => e.type === event.type);
      const standard = defaults.find((one) => one.type === event.type);
      if (standard) await this.repo.replaceExpenses(event.id, standard.lines);
      if (!src) continue;
      const products = standard ? [] : src.products.map((p) => ({ name: p.name, unit: p.unit }));
      const salaries = standard ? [] : src.salaries.map((s) => ({ name: s.name }));
      const additionals = standard ? [] : src.additionals.map((a) => ({ name: a.name }));
      const services = src.services.map((s) => ({ name: s.name }));
      if (products.length + salaries.length + additionals.length + services.length > 0) {
        await this.repo.cloneLines(event.id, products, salaries, additionals, services);
      }
    }
    return this.repo.findDayById(day.id);
  }

  // Selected days for a multi-file export (no auto-close), oldest first.
  async selectionForExport(managerId: string, dayIds: string[]) {
    const rows = await this.repo.listByIds(managerId, dayIds);
    const dates = rows.map((r) => r.date);
    const fromDate = dates[0] ?? ledgerToday();
    const endDate = dates[dates.length - 1] ?? ledgerToday();
    const bookings = await this.bookingsOf(managerId, { fromKey: fromDate, toKey: endDate });
    return { rows: attachBookings(rows, bookings), fromDate, endDate };
  }

  // A single day with only the chosen event departments kept, for a PDF export.
  async eventSelectionForExport(managerId: string, dayId: string, eventIds: string[]) {
    const own = await this.requireOwnDay(managerId, dayId);
    const bookings = await this.bookingsOf(managerId, { fromKey: own.date, toKey: own.date });
    const [day] = attachBookings([own], bookings);
    const wanted = new Set(eventIds);
    return { ...day, events: day.events.filter((e) => wanted.has(e.id)) };
  }

  async reopenDay(managerId: string, id: string) {
    await this.requireOwnDay(managerId, id);
    return this.repo.reopenDay(id);
  }

  private async requireOwnDay(managerId: string, id: string) {
    const day = await this.repo.findDayById(id);
    if (!day || day.managerId !== managerId) throw createHttpError(404, 'Day not found');
    return day;
  }
  private async requireOwnEvent(managerId: string, eventId: string) {
    if ((await this.repo.ownerOfEvent(eventId)) !== managerId) throw createHttpError(404, 'Event not found');
  }

  async updateEvent(managerId: string, id: string, data: UpdateEventData) {
    await this.requireOwnEvent(managerId, id);
    await this.requireHall(managerId, data.hall);
    return this.repo.updateEvent(id, data);
  }

  async updateDay(managerId: string, id: string, data: UpdateDayData) {
    await this.requireOwnDay(managerId, id);
    return this.repo.updateDay(id, data);
  }
  async closeDay(managerId: string, id: string) {
    await this.requireOwnDay(managerId, id);
    return this.repo.closeDay(id);
  }
  async removeDay(managerId: string, id: string) {
    const day = await this.requireOwnDay(managerId, id);
    // The page would only be opened again for the bookings, empty of the
    // expenses, so refuse rather than appear to have deleted a wedding.
    if ((await this.bookingsOf(managerId, { fromKey: day.date, toKey: day.date })).length > 0) {
      throw createHttpError(409, 'This day has bookings, so it cannot be deleted.');
    }
    await this.repo.deleteDay(id);
  }

  async addProduct(managerId: string, eventId: string, data: ProductData) {
    await this.requireOwnEvent(managerId, eventId);
    await this.requireHall(managerId, data.hall);
    return this.repo.createProduct(eventId, data);
  }
  async updateProduct(managerId: string, id: string, data: Partial<ProductData>) {
    if ((await this.repo.ownerOfProduct(id)) !== managerId) throw createHttpError(404, 'Product not found');
    await this.requireHall(managerId, data.hall);
    return this.repo.updateProduct(id, data);
  }
  async removeProduct(managerId: string, id: string) {
    if ((await this.repo.ownerOfProduct(id)) !== managerId) throw createHttpError(404, 'Product not found');
    await this.repo.deleteProduct(id);
  }

  async addSalary(managerId: string, eventId: string, data: LineData) {
    await this.requireOwnEvent(managerId, eventId);
    await this.requireHall(managerId, data.hall);
    return this.repo.createSalary(eventId, data);
  }
  async updateSalary(managerId: string, id: string, data: Partial<LineData>) {
    if ((await this.repo.ownerOfSalary(id)) !== managerId) throw createHttpError(404, 'Salary not found');
    await this.requireHall(managerId, data.hall);
    return this.repo.updateSalary(id, data);
  }
  async removeSalary(managerId: string, id: string) {
    if ((await this.repo.ownerOfSalary(id)) !== managerId) throw createHttpError(404, 'Salary not found');
    await this.repo.deleteSalary(id);
  }

  async addAdditional(managerId: string, eventId: string, data: LineData) {
    await this.requireOwnEvent(managerId, eventId);
    await this.requireHall(managerId, data.hall);
    return this.repo.createAdditional(eventId, data);
  }
  async updateAdditional(managerId: string, id: string, data: Partial<LineData>) {
    if ((await this.repo.ownerOfAdditional(id)) !== managerId) throw createHttpError(404, 'Additional expense not found');
    await this.requireHall(managerId, data.hall);
    return this.repo.updateAdditional(id, data);
  }
  async removeAdditional(managerId: string, id: string) {
    if ((await this.repo.ownerOfAdditional(id)) !== managerId) throw createHttpError(404, 'Additional expense not found');
    await this.repo.deleteAdditional(id);
  }

  async addService(managerId: string, eventId: string, data: LineData) {
    await this.requireOwnEvent(managerId, eventId);
    await this.requireHall(managerId, data.hall);
    return this.repo.createService(eventId, data);
  }
  async updateService(managerId: string, id: string, data: Partial<LineData>) {
    if ((await this.repo.ownerOfService(id)) !== managerId) throw createHttpError(404, 'Service expense not found');
    await this.requireHall(managerId, data.hall);
    return this.repo.updateService(id, data);
  }
  async removeService(managerId: string, id: string) {
    if ((await this.repo.ownerOfService(id)) !== managerId) throw createHttpError(404, 'Service expense not found');
    await this.repo.deleteService(id);
  }

  async addExtra(managerId: string, dayId: string, data: LineData) {
    await this.requireOwnDay(managerId, dayId);
    await this.requireHall(managerId, data.hall);
    return this.repo.createExtra(dayId, data);
  }
  async updateExtra(managerId: string, id: string, data: Partial<LineData>) {
    if ((await this.repo.ownerOfExtra(id)) !== managerId) throw createHttpError(404, 'Extra expense not found');
    await this.requireHall(managerId, data.hall);
    return this.repo.updateExtra(id, data);
  }
  async removeExtra(managerId: string, id: string) {
    if ((await this.repo.ownerOfExtra(id)) !== managerId) throw createHttpError(404, 'Extra expense not found');
    await this.repo.deleteExtra(id);
  }
}
