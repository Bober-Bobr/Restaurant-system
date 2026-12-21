import createHttpError from 'http-errors';
import type { Section } from '../../utils/section.js';
import { invoiceOutstandingCents, invoicePaidCents, invoiceTotalCents } from '../../utils/invoice.js';
import { diffEvent, type Actor, type ActivityRow } from './event.activity.js';
import { EventRepository, type CreateEventData } from './event.repository.js';
import { syncEventToLedger } from './event.ledgerSync.js';
import { releaseDayLayoutTables, resolveFloorTables, writeFloorTables, type FloorTablesPayload } from './event.floorTables.js';
import { dayKey } from '../../utils/floorBooking.js';

export class EventService {
  constructor(private readonly eventRepository: EventRepository) {}

  /**
   * The shape the API hands out: the event number as `id`, and the two money
   * columns as plain numbers.
   *
   * `depositCents` and `EventPayment.amountCents` are BIGINT (see the schema —
   * a 32-bit tiyin column stops at 21 474 836 so'm), and Prisma hands a BigInt
   * column back as a JavaScript `bigint`. `JSON.stringify` throws outright on
   * one, so leaving them would turn every event response into a 500. A Number is
   * exact to 2^53 tiyin — ninety trillion so'm — so nothing is lost converting
   * at the boundary, and every caller keeps the `number` it already expected.
   */
  private mapEventToExternalId(event: any) {
    if (!event) return event;
    // `createdById` stays inside: it is what a hostess's rights are checked by.
    const { eventNumber, createdById: _createdById, ...rest } = event;
    return {
      ...rest,
      id: eventNumber,
      depositCents: Number(rest.depositCents ?? 0),
      payments: Array.isArray(rest.payments)
        ? rest.payments.map((p: any) => ({ ...p, amountCents: Number(p.amountCents) }))
        : rest.payments,
      adjustments: Array.isArray(rest.adjustments)
        ? rest.adjustments.map((a: any) => ({
          ...a,
          amountCents: Number(a.amountCents),
          previousTotalCents: Number(a.previousTotalCents),
          newTotalCents: Number(a.newTotalCents),
        }))
        : rest.adjustments,
    };
  }

  /**
   * Add a line to the booking's history. Never fails the act it describes: the
   * payment is already taken, and answering 500 would have it taken twice. The
   * names on the booking and on the payment are written WITH them, so losing a
   * line here cannot lose who took the money.
   */
  private async record(eventId: string, actor: Actor | undefined, row: Omit<ActivityRow, 'actor' | 'actorRole'>) {
    try {
      await this.eventRepository.addActivity(eventId, {
        ...row, actor: actor?.username ?? null, actorRole: actor?.role ?? null,
      });
    } catch (error) {
      console.error('Booking history was not written', error);
    }
  }

  /**
   * A HOSTESS may change only a booking she took herself — the wizard creates
   * it and then writes its menu onto it — and only while it is an open one.
   * Closing, cancelling and settling dates are the supervisor's. An EMPLOYEE
   * reaches only the create route, from the tablet, under the same limits.
   */
  private assertMayChange(actor: Actor | undefined, event: any, payload: { status?: string; debtDeadline?: unknown }) {
    if (actor?.role !== 'HOSTESS' && actor?.role !== 'EMPLOYEE') return;
    if (event && event.createdById !== actor.id) {
      throw createHttpError(403, 'You can only change a booking you took yourself.');
    }
    const settled = ['CANCELLED', 'COMPLETED'];
    if (settled.includes(event?.status) || settled.includes(payload.status ?? '') || payload.debtDeadline !== undefined) {
      throw createHttpError(403, 'Only an administrator can cancel or close a booking.');
    }
  }

  /** Record a change and put the name on the booking itself; returns the row carrying it. */
  private async noteChange<T>(eventId: string, event: T, actor: Actor | undefined, row: Omit<ActivityRow, 'actor' | 'actorRole'>): Promise<T> {
    await this.record(eventId, actor, row);
    if (!actor) return event;
    try {
      await this.eventRepository.markChanged(eventId, actor.username);
    } catch (error) {
      // As in `record`: the change itself is already saved.
      console.error('Booking history was not written', error);
      return event;
    }
    return event ? { ...event, lastChangedBy: actor.username, lastChangedAt: new Date() } : event;
  }

  /** What was done to a booking, newest first. */
  async listActivity(restaurantId: string, section: Section, eventId: number) {
    const event = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!event) throw createHttpError(404, 'Event not found');
    const rows = await this.eventRepository.listActivity(event.id);
    return rows.map((row) => ({ ...row, amountCents: row.amountCents === null ? null : Number(row.amountCents) }));
  }

  async listEvents(restaurantId: string, section: Section, params?: { skip: number; take: number }) {
    const events = await this.eventRepository.list(restaurantId, section, params);
    return events.map((event) => this.mapEventToExternalId(event));
  }

  async createEvent(restaurantId: string, section: Section, payload: CreateEventData & FloorTablesPayload, actor?: Actor) {
    this.assertMayChange(actor, null, payload);
    const { floorTables, wholeHall, ...rest } = payload;
    // Which tables this booking takes, checked against the day BEFORE the
    // event row is written — a booking created and then refused its tables
    // would leave a party with no seats and a number staff have read out.
    const floor = await resolveFloorTables(restaurantId, section, {
      eventDate: rest.eventDate,
      hallId: rest.hallId,
      guestCount: rest.guestCount,
      payload: { floorTables, wholeHall },
    });
    const event = await this.eventRepository.create(restaurantId, section, {
      ...rest,
      // The area follows from the tables when the caller named none, and the
      // head count is the sum of the tables' — never what the client reported.
      hallId: floor.hallId ?? rest.hallId,
      guestCount: floor.guestCount,
      wholeHall: floor.wholeHall,
      ...(actor ? { createdBy: actor.username, createdById: actor.id } : {}),
    });
    if (floor.selections.length > 0) await writeFloorTables(event.id, floor.selections);
    // A deposit taken with the booking is money somebody took, so it is said here.
    const deposit = Number(rest.depositCents ?? 0);
    await this.record(event.id, actor, {
      kind: 'CREATED',
      ...(deposit > 0 ? { detail: { changes: [{ field: 'depositCents', from: null, to: deposit }] } } : {}),
    });
    // Mirror the new event into the assigned restaurant manager's expense ledger
    // (morning → Nahor, afternoon → Fotiha, evening → Wedding). Best-effort.
    await syncEventToLedger(event);
    return this.mapEventToExternalId(event);
  }

  async updateEvent(restaurantId: string, section: Section, eventId: number, payload: Partial<CreateEventData> & FloorTablesPayload, actor?: Actor) {
    const existingEvent = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!existingEvent) throw createHttpError(404, 'Event not found');
    this.assertMayChange(actor, existingEvent, payload);

    const updateData: Record<string, any> = {
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      secondCustomerName: payload.secondCustomerName,
      secondCustomerPhone: payload.secondCustomerPhone,
      eventDate: payload.eventDate,
      guestCount: payload.guestCount,
      depositCents: payload.depositCents,
      status: payload.status,
      eventType: payload.eventType,
      region: payload.region,
      notes: payload.notes,
      birthdayPersonName: payload.birthdayPersonName,
      brideName: payload.brideName,
      groomName: payload.groomName,
      honoreePersonName: payload.honoreePersonName
    };

    if (payload.hallId !== undefined) {
      updateData.hallId = payload.hallId || null;
    }
    if (payload.tableCategoryId !== undefined) {
      updateData.tableCategoryId = payload.tableCategoryId || null;
    }
    if (payload.childrenTableCategoryId !== undefined) {
      updateData.childrenTableCategoryId = payload.childrenTableCategoryId || null;
    }
    if (payload.childrenCount !== undefined) {
      updateData.childrenCount = payload.childrenCount;
    }
    if (payload.menuConfig !== undefined) {
      updateData.menuConfig = payload.menuConfig;
    }
    if (payload.debtDeadline !== undefined) {
      updateData.debtDeadline = payload.debtDeadline; // Date to set, null to clear
    }

    // The floor tables, when the caller mentions them at all. Absent means
    // "leave them alone": an admin editing a phone number must not release a
    // party's tables by omission.
    const touchesFloor = payload.floorTables !== undefined || payload.wholeHall !== undefined;
    if (touchesFloor) {
      const floor = await resolveFloorTables(restaurantId, section, {
        eventDate: payload.eventDate ?? existingEvent.eventDate,
        hallId: payload.hallId !== undefined ? payload.hallId : existingEvent.hallId,
        guestCount: payload.guestCount ?? existingEvent.guestCount,
        payload: { floorTables: payload.floorTables, wholeHall: payload.wholeHall },
        // Its own tables are not a clash with itself.
        exceptEventId: existingEvent.id,
      });
      updateData.wholeHall = floor.wholeHall;
      if (floor.hallId) updateData.hallId = floor.hallId;
      if (floor.selections.length > 0) updateData.guestCount = floor.guestCount;
      await writeFloorTables(existingEvent.id, floor.selections);
    } else if (payload.eventDate && dayKey(payload.eventDate) !== dayKey(existingEvent.eventDate)) {
      // Moved to another DAY without saying anything about its tables. Tables
      // from the old day's own layout do not exist on the new day's map, so
      // they are let go — the booking keeps its area and shows on the map as
      // "no tables yet", with Assign tables beside it. Standing-layout tables
      // are on every day's map and stay, as before.
      await releaseDayLayoutTables(existingEvent.id, dayKey(payload.eventDate));
    }

    let updatedEvent = await this.eventRepository.updateByNumber(restaurantId, section, eventId, updateData);
    // A form sends every field it has, changed or not, so what counts as a
    // change is the difference in what is stored.
    const changes = diffEvent(existingEvent, updatedEvent);
    if (changes.length > 0) updatedEvent = await this.noteChange(existingEvent.id, updatedEvent, actor, { kind: 'UPDATED', detail: { changes } });
    // Keep the manager's ledger in sync when details change (e.g. a blank event
    // is filled in after creation, or the guest count / date is edited).
    if (updatedEvent) await syncEventToLedger(updatedEvent);
    return this.mapEventToExternalId(updatedEvent);
  }

  // ── Partial (installment) payments ──

  async addPayment(restaurantId: string, section: Section, eventId: number, amountCents: number, note?: string, actor?: Actor) {
    const event = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!event) throw createHttpError(404, 'Event not found');
    // A payment can never exceed what is left to pay. Without this an invoice
    // could be pushed past its total and sit at a negative balance — money the
    // restaurant appears to owe the customer, arrived at by a typo. The cap is
    // computed HERE, from the stored event, rather than trusted from the caller:
    // a client that reports its own total can raise its own limit.
    const outstanding = invoiceOutstandingCents(event);
    if (amountCents > outstanding) {
      throw createHttpError(
        400,
        outstanding === 0
          ? 'This invoice is already paid in full.'
          : `A payment cannot exceed the outstanding balance (${outstanding} tiyin).`,
      );
    }
    await this.eventRepository.addPayment(event.id, amountCents, note, actor?.username ?? null);
    await this.record(event.id, actor, { kind: 'PAYMENT', amountCents });
    const updated = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    return this.mapEventToExternalId(updated);
  }

  // ── Changes to the invoice TOTAL ──

  /**
   * Raise or lower what the evening costs, with the reason.
   *
   * The total either side is computed HERE from the stored event — never taken
   * from the caller — and snapshotted on the row, so the history reads
   * "before → after" as it was at the time. An INCREASE without a comment is
   * refused: a bill that grew with no reason written down is the one a
   * customer disputes. A decrease may not take the total below what has
   * already been paid (that would leave money the restaurant appears to owe)
   * or below zero.
   */
  async addAdjustment(
    restaurantId: string, section: Section, eventId: number,
    amountCents: number, comment: string, actor?: Actor,
  ) {
    const event = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!event) throw createHttpError(404, 'Event not found');
    if (event.status === 'CANCELLED') throw createHttpError(400, 'A cancelled booking has no invoice to change.');
    if (event.status === 'COMPLETED') throw createHttpError(400, 'This invoice is closed.');
    const reason = comment.trim();
    if (amountCents > 0 && reason.length === 0) {
      throw createHttpError(400, 'An increase needs a comment saying why.');
    }
    const previousTotalCents = invoiceTotalCents(event);
    const newTotalCents = previousTotalCents + amountCents;
    if (newTotalCents < 0) throw createHttpError(400, 'The total cannot go below zero.');
    const paid = invoicePaidCents(event);
    if (amountCents < 0 && newTotalCents < paid) {
      throw createHttpError(400, `The total cannot go below what has already been paid (${paid} tiyin).`);
    }
    await this.eventRepository.addAdjustment(event.id, {
      amountCents, previousTotalCents, newTotalCents, comment: reason, createdBy: actor?.username ?? null,
    });
    await this.noteChange(event.id, null, actor, { kind: 'TOTAL_CHANGED', amountCents, detail: { comment: reason } });
    const updated = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    return this.mapEventToExternalId(updated);
  }

  async removePayment(restaurantId: string, section: Section, eventId: number, paymentId: string, actor?: Actor) {
    const event = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!event) throw createHttpError(404, 'Event not found');
    const removed = (event.payments ?? []).find((p: { id: string }) => p.id === paymentId);
    await this.eventRepository.deletePayment(event.id, paymentId);
    // Nothing was removed when the id is not this booking's; nothing to record.
    if (removed) await this.noteChange(event.id, null, actor, { kind: 'PAYMENT_REMOVED', amountCents: Number(removed.amountCents) });
    const updated = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    return this.mapEventToExternalId(updated);
  }

  async rescheduleEvent(restaurantId: string, section: Section, eventId: number, newDate: Date, actor?: Actor) {
    const existingEvent = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!existingEvent) throw createHttpError(404, 'Event not found');

    // Preserve the ORIGINAL date across repeated reschedules: only capture it the
    // first time (when it hasn't been set yet), so we always show the true origin.
    const originalEventDate = existingEvent.originalEventDate ?? existingEvent.eventDate;

    let updatedEvent = await this.eventRepository.updateByNumber(restaurantId, section, eventId, {
      originalEventDate,
      eventDate: newDate
    });
    const changes = diffEvent(existingEvent, updatedEvent);
    if (changes.length > 0) updatedEvent = await this.noteChange(existingEvent.id, updatedEvent, actor, { kind: 'RESCHEDULED', detail: { changes } });
    // A reschedule moves the event to a new date/slot — mirror it there too.
    if (updatedEvent) await syncEventToLedger(updatedEvent);
    return this.mapEventToExternalId(updatedEvent);
  }

  async getEventDetails(restaurantId: string, section: Section, eventId: number) {
    const event = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!event) throw createHttpError(404, 'Event not found');
    return this.mapEventToExternalId(event);
  }

  async deleteEvent(restaurantId: string, section: Section, eventId: number) {
    const existingEvent = await this.eventRepository.getByNumber(restaurantId, section, eventId);
    if (!existingEvent) throw createHttpError(404, 'Event not found');
    await this.eventRepository.deleteByNumber(restaurantId, section, eventId);
  }
}
