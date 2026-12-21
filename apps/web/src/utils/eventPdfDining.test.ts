import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bookingPeople, buildEventExportPayload, diningDishRows } from './eventPdf';
import { invoiceOutstandingCents, invoiceTotalCents } from './invoice';
import type { Event, MenuItem } from '../types/domain';

/**
 * The printed sheet for a FOOD-SERVICE booking — a Small Banquets party eating
 * à la carte, whose order was composed on the floor map.
 *
 * Reported as "after booking a catering order and downloading the PDF, the
 * dishes by category and their quantities are not displayed", and that is
 * exactly what it did: this payload was built from a table package and the
 * kiosk's Additional dishes, and such a booking has neither. Its food is on
 * `menuConfig.diningOrder`, and nothing read it — so every one of those sheets
 * went to the kitchen with no food on it.
 */
const dish = (id: string, name: string, category: string, priceCents = 1_000): MenuItem =>
  ({ id, name, category, priceCents, isActive: true } as MenuItem);

const booking = (lines: { menuItemId: string | null; name: string; quantity: number; unitPriceCents: number }[]): Event =>
  ({
    id: 7,
    customerName: 'Karimov',
    eventDate: '2026-11-02T14:00:00.000Z',
    guestCount: 40,
    menuConfig: {
      sessionKind: 'dining',
      diningOrder: { orderId: 'o1', placedAt: '', lines, portions: 0,
        // As placed: the server's own sum, which is what the bill reads.
        totalCents: lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0) },
    },
  } as unknown as Event);

const MENU = [dish('m1', 'Plov', 'SECOND_COURSE', 35_000), dish('m2', 'Achichuk', 'SALADS_OIL', 12_000)];

const LINES = [
  { menuItemId: 'm1', name: 'Plov', quantity: 40, unitPriceCents: 35_000 },
  { menuItemId: 'm2', name: 'Achichuk', quantity: 8, unitPriceCents: 12_000 },
];

describe('the order\'s dishes reach the sheet', () => {
  it('one row per line, with its portions', () => {
    expect(diningDishRows(booking(LINES), MENU)).toEqual([
      { name: 'Plov', category: 'SECOND_COURSE', qty: 40 },
      { name: 'Achichuk', category: 'SALADS_OIL', qty: 8 },
    ]);
  });

  it('the NAME is the order\'s snapshot, not the dish table\'s', () => {
    // The order is a record of what was agreed; a dish renamed since must not
    // rewrite it, exactly as OrderItem snapshots its own.
    const rows = diningDishRows(booking([
      { menuItemId: 'm1', name: 'Plov (as ordered)', quantity: 40, unitPriceCents: 35_000 },
    ]), MENU);
    expect(rows[0]!.name).toBe('Plov (as ordered)');
    // …and the CATEGORY is the live one, because the snapshot has never
    // carried one and the sheet is grouped by it.
    expect(rows[0]!.category).toBe('SECOND_COURSE');
  });

  it('a dish that has since gone still prints, under "other dishes"', () => {
    // Deleted, or switched off for this system and therefore absent from the
    // list. The kitchen needs the dish far more than the right heading over
    // it; dropping the row would hide food somebody has paid for.
    const rows = diningDishRows(booking([
      { menuItemId: 'gone', name: 'Shurpa', quantity: 12, unitPriceCents: 20_000 },
      { menuItemId: null, name: 'Off the menu', quantity: 3, unitPriceCents: 9_000 },
    ]), MENU);
    expect(rows.map((r) => r.category)).toEqual(['OTHER_DISHES', 'OTHER_DISHES']);
    expect(rows.map((r) => r.name)).toEqual(['Shurpa', 'Off the menu']);
  });

  it('a line of nothing is not a row', () => {
    expect(diningDishRows(booking([
      { menuItemId: 'm1', name: 'Plov', quantity: 0, unitPriceCents: 35_000 },
    ]), MENU)).toEqual([]);
  });

  it('a banquet booking has none of this', () => {
    expect(diningDishRows({ menuConfig: null } as Event, MENU)).toEqual([]);
  });
});

describe('the exported payload carries them', () => {
  const payload = buildEventExportPayload(booking(LINES), {
    menuItems: MENU,
    tableCategories: [],
    halls: [],
    restaurantName: 'Sangizar',
    restaurantLogoUrl: null,
    locale: 'ru',
    t: ((key: string) => key) as never, activity: null
  });

  it('the dishes are in it, so the exporter can group them', () => {
    expect(payload.orderedDishes).toHaveLength(2);
    expect(payload.orderedDishes!.map((d) => d.qty)).toEqual([40, 8]);
  });

  it('and the money is the order\'s, not a zero', () => {
    // Without it the sheet printed a total of nothing under a list of dishes
    // somebody is being charged for.
    const total = 40 * 35_000 + 8 * 12_000;
    expect(payload.pricing.totalCents).toBe(total);
    expect(payload.pricing.perGuestCents).toBe(Math.round(total / 40));
  });

  it('a banquet payload is unchanged by any of it', () => {
    const banquet = buildEventExportPayload(
      { id: 1, customerName: 'A', eventDate: '2026-11-02T14:00:00.000Z', guestCount: 10, menuConfig: null } as Event,
      {
        menuItems: MENU, tableCategories: [], halls: [],
        restaurantName: '', restaurantLogoUrl: null, locale: 'ru', t: ((k: string) => k) as never, activity: null
      },
    );
    expect(banquet.orderedDishes).toEqual([]);
    expect(banquet.pricing.totalCents).toBe(0);
  });
});

describe('both download screens send them', () => {
  // Two screens build this body — the admin/supervisor Events page through the
  // shared builder, and the kitchen's own page by hand. A fix applied to one
  // leaves the other handing a cook a sheet with no food on it.
  const SRC = join(__dirname, '..');
  const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

  it('the Events page, through the shared builder', () => {
    expect(read('utils/eventPdf.ts')).toContain('orderedDishes,');
    expect(read('pages/AdminEventsPage.tsx')).toContain('buildEventExportPayload');
  });

  it('and the kitchen\'s page, which builds its own body', () => {
    const page = read('pages/EmployeeEventsPage.tsx');
    expect(page).toContain('orderedDishes: diningDishRows(event, menuItems)');
    expect(page).toContain("from '../utils/eventPdf'");
  });
});

describe('who is named on a booking\'s sheet', () => {
  const at = (h: number) => new Date(2026, 11, 24, h, 0).toISOString();
  const act = (kind: string, actor: string | null, h: number) =>
    ({ id: `${kind}${h}`, kind, actor, actorRole: null, amountCents: null, detail: null, createdAt: at(h) }) as never;
  const event = { createdBy: 'aziza', createdAt: at(9), lastChangedBy: 'boss', lastChangedAt: at(15) } as never;

  it('the one who took it, then each person who changed it once, with their latest change', () => {
    expect(bookingPeople(event, [
      act('TOTAL_CHANGED', 'boss', 15), act('PAYMENT', 'cashier', 14), act('UPDATED', 'olga', 13),
      act('UPDATED', 'boss', 11), act('RESCHEDULED', 'olga', 10), act('UPDATED', null, 10), act('CREATED', 'aziza', 9),
    ])).toEqual({
      createdBy: 'aziza', createdAt: '24.12.2026 09:00',
      changes: [{ name: 'olga', when: '24.12.2026 13:00' }, { name: 'boss', when: '24.12.2026 15:00' }],
    });
  });

  it('still names the last changer when the history could not be read, and nobody it does not know', () => {
    expect(bookingPeople(event, null).changes).toEqual([{ name: 'boss', when: '24.12.2026 15:00' }]);
    expect(bookingPeople({ createdAt: at(9) } as never, null)).toEqual({ createdBy: null, createdAt: '24.12.2026 09:00', changes: [] });
  });

  it('goes with the document from both pages, and not on the kitchen\'s', () => {
    const page = (name: string) => readFileSync(join(__dirname, '..', 'pages', `${name}.tsx`), 'utf8');
    for (const name of ['AdminEventsPage', 'AdminInvoicesPage']) {
      expect(page(name), name).toContain('activity: await eventService.activity(event.id).catch(() => null)');
    }
    expect(page('EmployeeEventsPage')).not.toContain('people');
  });
});

describe('the sheet asks for what the Bills page asks for', () => {
  const opts = {
    menuItems: MENU, tableCategories: [], halls: [], restaurantName: '', restaurantLogoUrl: null,
    locale: 'ru' as const, t: ((k: string) => k) as never, activity: null,
  };
  const base = { id: 1, customerName: 'A', eventDate: '2026-11-02T14:00:00.000Z', guestCount: 10,
    tableCategory: { ratePerPerson: 100_000_00 }, menuConfig: null };
  const paid = (cents: number) => ({ id: `p${cents}`, amountCents: cents, createdAt: new Date(2026, 11, 21, 11, 36).toISOString() });

  const CASES: [string, Record<string, unknown>][] = [
    ['a package and nothing paid', {}],
    ['a deposit and two payments', { depositCents: 200_000_00, payments: [paid(50_000_00), paid(30_000_00)] }],
    ['payments with no deposit', { payments: [paid(50_000_00)] }],
    ['a discount or a total typed in the kiosk', { menuConfig: { invoiceTotalCents: 850_000_00 }, payments: [paid(100_000_00)] }],
    ['dishes added on the Events page', { selections: [{ id: 's', quantity: 3, unitPriceCents: 20_000_00, menuItem: { id: 'x', name: 'Torte', category: 'DESSERTS' } }] }],
    ['a changed total', { adjustments: [{ id: 'a', amountCents: -50_000_00, previousTotalCents: 1_000_000_00, newTotalCents: 950_000_00, comment: 'x', createdAt: '' }], payments: [paid(1)] }],
    ['paid in full', { payments: [paid(1_000_000_00)] }],
  ];
  for (const [name, over] of CASES) {
    it(name, () => {
      const event = { ...base, ...over } as unknown as Event;
      const out = buildEventExportPayload(event, opts);
      expect(out.pricing.totalCents).toBe(invoiceTotalCents(event));
      expect(out.pricing.amountDueCents).toBe(invoiceOutstandingCents(event));
      // And the lines on the page lead to that figure.
      const shown = (out.payments ?? []).reduce((sum, p) => sum + p.amountCents, 0) + out.pricing.depositCents;
      expect(Math.max(0, out.pricing.totalCents - shown)).toBe(out.pricing.amountDueCents);
    });
  }

  it('names the dishes it charges for, and dates each payment', () => {
    const out = buildEventExportPayload({ ...base, ...CASES[4][1], payments: [paid(5)] } as unknown as Event, opts);
    expect(out.orderedDishes).toEqual([{ name: 'Torte', category: 'DESSERTS', qty: 3 }]);
    expect(out.payments).toEqual([{ amountCents: 5, when: '21.12.2026 11:36' }]);
  });

  it('prints an extra dish by the portion in Small Banquets and per guest at a banquet', () => {
    const menuConfig = { extras: { a: 6 } };
    expect(buildEventExportPayload({ ...base, menuConfig, section: 'SMALL_BANQUET' } as unknown as Event, opts).selectedItems).toEqual({ a: 6 });
    expect(buildEventExportPayload({ ...base, menuConfig, section: 'BANQUET' } as unknown as Event, opts).selectedItems).toEqual({ a: 10 });
  });
});
