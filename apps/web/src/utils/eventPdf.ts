import type { Event, EventActivity, MenuItem, TableCategory, TableCategoryPackageItem, Hall } from '../types/domain';
import type { Locale, translate } from './translate';
import { shortWhen } from './eventHistory';
import { baseInvoiceTotalCents, invoiceOutstandingCents, invoiceTotalCents } from './invoice';
import { chargedExtras } from './tablePricing';

type TranslateFn = (key: Parameters<typeof translate>[0]) => string;

const COURSE_CATEGORIES = ['HOT_APPETIZERS', 'FIRST_COURSE', 'SECOND_COURSE', 'THIRD_COURSE'];

type DishRow = { name: string; category: string; categoryLabel: string; servings: number };

// Rebuild the list of dishes that make up a table from a stored menu config:
// the fixed included dishes (honoring free swaps) plus the courses the guest
// actually selected. Mirrors TabletSummaryPage.buildTableDishes so the Events
// page PDF matches what the tablet produces.
function buildTableDishes(
  packageItems: TableCategoryPackageItem[],
  swaps: Record<string, string>,
  firstId: string | undefined,
  secondIds: string[],
  thirdIds: string[],
  hotAppetizerIds: string[],
  menuItems: MenuItem[],
  t: TranslateFn,
  removed: string[] = [],
): DishRow[] {
  const label = (category: string) => t(category.toLowerCase() as Parameters<typeof translate>[0]);
  const included = packageItems
    .filter((pi) => !COURSE_CATEGORIES.includes(pi.menuItem.category) && !removed.includes(pi.id))
    .map((pi) => {
      const swapId = swaps[pi.id];
      const dish = swapId ? (menuItems.find((m) => m.id === swapId) ?? pi.menuItem) : pi.menuItem;
      return { name: dish.name, category: dish.category, categoryLabel: label(dish.category), servings: pi.servings };
    });
  const course = (category: string, isSelected: (id: string) => boolean) =>
    packageItems
      .filter((pi) => pi.menuItem.category === category && isSelected(pi.menuItem.id))
      .map((pi) => ({ name: pi.menuItem.name, category: pi.menuItem.category, categoryLabel: label(pi.menuItem.category), servings: pi.servings }));
  return [
    ...course('HOT_APPETIZERS', (id) => hotAppetizerIds.includes(id)),
    ...included,
    ...course('FIRST_COURSE', (id) => id === firstId),
    ...course('SECOND_COURSE', (id) => secondIds.includes(id)),
    ...course('THIRD_COURSE', (id) => thirdIds.includes(id)),
  ];
}

/**
 * The category a food-service line falls under when its dish cannot be found.
 *
 * It is written as a CATEGORY so the server groups it like any other: the
 * exporter translates `category.toLowerCase()`, and `other_dishes` is a key it
 * already has (it captions the second table), so the block reads "Other dishes"
 * in all three languages instead of `OTHER_DISHES`.
 */
const UNKNOWN_DISH_CATEGORY = 'OTHER_DISHES';

/**
 * The dishes of a FOOD-SERVICE booking, as rows for the printed sheet.
 *
 * A party eating à la carte has no table package and no kiosk extras — which is
 * every source the banquet payload below is built from — so its sheet came out
 * with the dish table empty. That is the whole of "the dishes by category and
 * their quantities are not displayed" after an order taken on the floor map:
 * those dishes live on `menuConfig.diningOrder`, and nothing read them.
 *
 * The NAME is the order's own snapshot, because that is a record of what was
 * agreed and a dish renamed since must not rewrite it. The CATEGORY is looked
 * up live from the dish table, because the snapshot has never carried one — and
 * a line whose dish has since been deleted, or switched off for this system and
 * therefore absent from the list, still prints, under the fallback heading. The
 * kitchen needs the dish far more than it needs the right heading over it.
 */
export function diningDishRows(
  event: Pick<Event, 'menuConfig'>,
  menuItems: MenuItem[],
): { name: string; category: string; qty: number }[] {
  const order = event.menuConfig?.diningOrder;
  if (!order) return [];
  const byId = new Map(menuItems.map((item) => [item.id, item]));
  return order.lines
    .filter((line) => line.quantity > 0)
    .map((line) => ({
      name: line.name,
      category: (line.menuItemId ? byId.get(line.menuItemId)?.category : undefined) ?? UNKNOWN_DISH_CATEGORY,
      qty: line.quantity,
    }));
}

/**
 * Who took a booking and everybody who has changed it, for the printed sheet.
 *
 * One line per PERSON with their latest change, in the order they last touched
 * it: a sheet is not the history, and one admin's nine edits are one name. A
 * payment is not a change to the booking, so whoever only took money is not
 * listed. Without the history (it could not be fetched) the booking still
 * carries its last changer.
 */
export function bookingPeople(event: Event, activity: EventActivity[] | null) {
  const latest = new Map<string, string>();
  const note = (name: string | null | undefined, when: string | null | undefined) => {
    if (!name || !when) return;
    const had = latest.get(name);
    if (!had || new Date(when) > new Date(had)) latest.set(name, when);
  };
  for (const row of activity ?? []) {
    if (row.kind !== 'CREATED' && row.kind !== 'PAYMENT') note(row.actor, row.createdAt);
  }
  note(event.lastChangedBy, event.lastChangedAt);
  return {
    createdBy: event.createdBy ?? null,
    createdAt: shortWhen(event.createdAt),
    changes: [...latest.entries()]
      .sort((a, b) => new Date(a[1]).getTime() - new Date(b[1]).getTime())
      .map(([name, when]) => ({ name, when: shortWhen(when) })),
  };
}

// Build the payload POSTed to /public/export/pdf (and /excel) to regenerate the
// banquet summary for an existing event from its stored menuConfig.
export function buildEventExportPayload(
  event: Event,
  opts: {
    menuItems: MenuItem[];
    tableCategories: TableCategory[];
    halls: Hall[];
    restaurantName: string | null;
    restaurantLogoUrl: string | null;
    locale: Locale;
    t: TranslateFn;
    /** The booking's history, or null when it could not be read. */
    activity: EventActivity[] | null;
  },
) {
  const { menuItems, tableCategories, halls, restaurantName, restaurantLogoUrl, locale, t } = opts;
  const cfg = event.menuConfig ?? null;
  const guestCount = event.guestCount;

  const tableCategory = tableCategories.find((tc) => tc.id === event.tableCategoryId);
  const hall = halls.find((h) => h.id === event.hallId);

  // The paid Additional dishes, in the quantity they are charged for: one per
  // guest at a banquet, the portions ordered in Small Banquets (chargedExtras).
  const selectedItems = chargedExtras(cfg?.extras ?? {}, guestCount, event.section === 'SMALL_BANQUET');

  const includedDishes = tableCategory
    ? buildTableDishes(
        tableCategory.packageItems ?? [], cfg?.replacements ?? {},
        cfg?.firstCourseId, cfg?.secondCourseIds ?? [], cfg?.thirdCourseIds ?? [],
        cfg?.hotAppetizerIds ?? [],
        menuItems, t,
        cfg?.removedPackageItemIds ?? [],
      )
    : [];

  // A food-service booking's dishes come from the order snapshot rather than
  // from a table package it does not have. Dishes added on the Events page are
  // billed as well, so they are listed: a sheet must not charge for food it does
  // not name.
  const orderedDishes = [
    ...diningDishRows(event, menuItems),
    ...(event.selections ?? []).filter((sel) => sel.quantity > 0 && sel.menuItem).map((sel) => ({
      name: sel.menuItem.name, category: sel.menuItem.category, qty: sel.quantity,
    })),
  ];
  // A service order's two charges, as STORED when it was placed — never
  // re-derived, so the sheet bills what the host agreed to.
  const order = cfg?.diningOrder;
  const serviceCharge = order && (order.serviceChargeCents ?? 0) > 0
    ? { percent: order.serviceChargePercent ?? 15, cents: order.serviceChargeCents ?? 0 }
    : undefined;
  const entertainment = order?.entertainment && order.entertainment.totalCents >= 0
    ? order.entertainment
    : undefined;

  // Optional children's table add-on.
  const childrenTableCategory = event.childrenTableCategoryId
    ? tableCategories.find((tc) => tc.id === event.childrenTableCategoryId)
    : undefined;
  const childrenCount = event.childrenCount ?? 0;
  const childrenActive = !!childrenTableCategory && (childrenCount > 0 || !!cfg?.childFirstCourseId);
  const childrenSubtotalCents = childrenActive ? childrenTableCategory!.ratePerPerson * childrenCount : 0;
  // Changes made to the total on the Invoices page, each with its reason and
  // the total either side of it. They are what the invoice bills, so the
  // document's total includes them and prints their history above it.
  const adjustments = (event.adjustments ?? []).map((a) => ({
    createdAt: a.createdAt,
    amountCents: a.amountCents,
    previousTotalCents: a.previousTotalCents,
    newTotalCents: a.newTotalCents,
    comment: a.comment,
    createdBy: a.createdBy ?? null,
  }));

  // ── The money: the BILL'S figures, never worked out again here ───────────
  // This used to price the booking a second time from its package and extras,
  // which missed whatever only the booking knows: a discount or a total typed in
  // the kiosk, paid services, dishes added on the Events page. The sheet and the
  // Bills page then asked the same customer for two different sums.
  const beforeAdjustmentsCents = baseInvoiceTotalCents(event);
  const totalCents = invoiceTotalCents(event);
  // The children's table has a line of its own; the rest is spread over the guests.
  const adultsCents = Math.max(0, beforeAdjustmentsCents - childrenSubtotalCents);
  const perGuestCents = guestCount > 0 ? Math.round(adultsCents / guestCount) : adultsCents;

  // What has been paid: the deposit, and every payment taken since.
  const depositCents = event.depositCents ?? 0;
  const payments = (event.payments ?? []).map((p) => ({ amountCents: p.amountCents, when: shortWhen(p.createdAt) }));
  const amountDueCents = invoiceOutstandingCents(event);

  const childrenExport = childrenActive
    ? {
        childrenTableName: childrenTableCategory!.name,
        childrenCount,
        childrenRateCents: childrenTableCategory!.ratePerPerson,
        childrenSubtotalCents,
        childrenDishes: buildTableDishes(
          childrenTableCategory!.packageItems ?? [], cfg?.childReplacements ?? {},
          cfg?.childFirstCourseId, cfg?.childSecondCourseIds ?? [], cfg?.childThirdCourseIds ?? [],
          cfg?.childHotAppetizerIds ?? [],
          menuItems, t,
        ),
      }
    : {};

  return {
    customerName: event.customerName,
    customerPhone: event.customerPhone ?? '',
    secondCustomerName: event.secondCustomerName || undefined,
    secondCustomerPhone: event.secondCustomerPhone || undefined,
    eventDate: event.eventDate,
    hallName: hall?.name ?? '',
    tableCategoryName: tableCategory?.name ?? '',
    guestCount,
    selectedItems,
    menuItems,
    includedDishes,
    orderedDishes,
    ...(serviceCharge ? { serviceCharge } : {}),
    ...(entertainment ? { entertainment } : {}),
    ...(adjustments.length > 0 ? { adjustments, beforeAdjustmentsCents } : {}),
    ...(payments.length > 0 ? { payments } : {}),
    people: bookingPeople(event, opts.activity),
    pricing: {
      perGuestCents,
      originalPerGuestCents: perGuestCents,
      totalCents,
      originalTotalCents: totalCents,
      discountPercent: 0,
      hasDiscount: false,
      depositCents,
      amountDueCents,
    },
    ...childrenExport,
    locale,
    restaurantName: restaurantName ?? '',
    restaurantLogoUrl: restaurantLogoUrl ?? null,
  };
}
