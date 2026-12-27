import { AdminRole } from '@prisma/client';
import createHttpError from 'http-errors';
import { prisma } from '../../db/prisma.js';
import { invoiceOutstandingCents, isBlankBooking } from '../../utils/invoice.js';
import type { MenuScope } from '../../utils/excludedCategories.js';
import type { Section } from '../../utils/section.js';
import type { Actor } from '../events/event.activity.js';
import { EventRepository } from '../events/event.repository.js';
import { EventService } from '../events/event.service.js';
import { HallRepository } from '../hall/hall.repository.js';
import { MenuRepository } from '../menu/menu.repository.js';
import { resolveReportRestaurants } from '../report/report.scope.js';
import { TableCategoryRepository } from '../tableCategory/tableCategory.repository.js';
import { TableCategoryService } from '../tableCategory/tableCategory.service.js';
import { HallService } from '../hall/hall.service.js';
import { MenuService } from '../menu/menu.service.js';

/**
 * Bills for the OWNER and the RESTAURANT MANAGER.
 *
 * An admin's Bills page reads /events, which is one section of one restaurant. An
 * owner has several restaurants and a manager answers for both sections, so this
 * finds the booking for them and hands every change to EventService: the same
 * rules, the same history and the same figures, whoever makes it.
 *
 * A booking is named by its database id here. Its number repeats from one
 * restaurant to the next.
 */

type Caller = { id: string; role: AdminRole };

/** Whose bills the caller may see: a manager's own restaurant, an owner's own ones. */
export async function billRestaurants(caller: Caller, asked?: string): Promise<string[]> {
  if (caller.role !== AdminRole.RESTAURANT_MANAGER) return resolveReportRestaurants(caller, asked);
  const user = await prisma.adminUser.findUnique({ where: { id: caller.id }, select: { restaurantId: true } });
  return user?.restaurantId ? [user.restaurantId] : [];
}

const listSelect = {
  id: true, eventNumber: true, restaurantId: true, section: true, status: true, eventType: true,
  customerName: true, customerPhone: true, secondCustomerName: true, secondCustomerPhone: true,
  eventDate: true, originalEventDate: true, guestCount: true, depositCents: true, debtDeadline: true,
  menuConfig: true, hallId: true, tableCategoryId: true, notes: true,
  createdAt: true, createdBy: true, lastChangedAt: true, lastChangedBy: true,
  hall: { select: { id: true, name: true } },
  tableCategory: { select: { id: true, name: true, ratePerPerson: true } },
  selections: { select: { id: true, quantity: true, unitPriceCents: true, menuItem: { select: { id: true, name: true, nameI18n: true, category: true } } } },
  payments: { orderBy: { createdAt: 'asc' } },
  adjustments: { orderBy: { createdAt: 'asc' } },
} as const;

const SCOPE: Record<Section, MenuScope> = { BANQUET: 'banquet', SMALL_BANQUET: 'smallBanquet' };

export class BillService {
  constructor(private readonly events = new EventService(new EventRepository())) {}

  async list(caller: Caller, asked?: string) {
    const restaurantIds = await billRestaurants(caller, asked);
    const [rows, restaurants] = await Promise.all([
      prisma.event.findMany({ where: { restaurantId: { in: restaurantIds } }, orderBy: { eventDate: 'asc' }, select: listSelect }),
      prisma.restaurant.findMany({ where: { id: { in: restaurantIds } }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    ]);
    return {
      restaurants,
      bills: rows.filter((row) => !isBlankBooking(row)).map((row) => ({ ...this.events.mapEventToExternalId(row), uid: row.id })),
    };
  }

  /** The booking, if it is in one of the caller's restaurants. 404 either way, so ids cannot be tried. */
  private async find(caller: Caller, uid: string) {
    const row = await prisma.event.findFirst({
      where: { id: uid, restaurantId: { in: await billRestaurants(caller) } },
      select: { restaurantId: true, section: true, eventNumber: true },
    });
    if (!row?.restaurantId) throw createHttpError(404, 'Bill not found');
    return { restaurantId: row.restaurantId, section: row.section as Section, number: row.eventNumber };
  }

  async activity(caller: Caller, uid: string) {
    const at = await this.find(caller, uid);
    return this.events.listActivity(at.restaurantId, at.section, at.number);
  }

  async addPayment(caller: Caller, uid: string, amountCents: number, note: string | undefined, actor: Actor) {
    const at = await this.find(caller, uid);
    await this.events.addPayment(at.restaurantId, at.section, at.number, amountCents, note, actor);
  }

  async removePayment(caller: Caller, uid: string, paymentId: string, actor: Actor) {
    const at = await this.find(caller, uid);
    await this.events.removePayment(at.restaurantId, at.section, at.number, paymentId, actor);
  }

  async adjust(caller: Caller, uid: string, amountCents: number, comment: string, actor: Actor) {
    const at = await this.find(caller, uid);
    await this.events.addAdjustment(at.restaurantId, at.section, at.number, amountCents, comment, actor);
  }

  async setDeadline(caller: Caller, uid: string, debtDeadline: Date | null, actor: Actor) {
    const at = await this.find(caller, uid);
    await this.events.updateEvent(at.restaurantId, at.section, at.number, { debtDeadline }, actor);
  }

  /** Close a bill: only once it is paid in full, as on the admin's page. */
  async close(caller: Caller, uid: string, actor: Actor) {
    const at = await this.find(caller, uid);
    const event = await this.events.getEventDetails(at.restaurantId, at.section, at.number);
    if (event.status === 'CANCELLED') throw createHttpError(400, 'A cancelled booking has no invoice to close.');
    if (invoiceOutstandingCents(event) > 0) throw createHttpError(400, 'This invoice is not paid in full.');
    if (event.status !== 'COMPLETED') await this.events.updateEvent(at.restaurantId, at.section, at.number, { status: 'COMPLETED' }, actor);
  }

  /** What the printed bill is made from: the booking in full, and its own section's menu. */
  async printData(caller: Caller, uid: string) {
    const { restaurantId, section, number } = await this.find(caller, uid);
    const [event, menuItems, tableCategories, halls, restaurant, activity] = await Promise.all([
      this.events.getEventDetails(restaurantId, section, number),
      new MenuService(new MenuRepository(), new EventRepository()).listMenuItems(restaurantId, SCOPE[section]),
      new TableCategoryService(new TableCategoryRepository()).listTableCategories(restaurantId, section),
      new HallService(new HallRepository()).listHalls(restaurantId, section),
      prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { name: true, logoUrl: true } }),
      this.events.listActivity(restaurantId, section, number),
    ]);
    return { event, menuItems, tableCategories, halls, activity, restaurantName: restaurant?.name ?? null, restaurantLogoUrl: restaurant?.logoUrl ?? null };
  }
}
