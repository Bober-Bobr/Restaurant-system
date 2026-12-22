import PDFDocument from 'pdfkit';
import { areaSize, tableSize } from '../../utils/floorGeometry.js';
import { holdsTables, unassignedBookings, type BookingRow } from '../../utils/floorBooking.js';
import type { MapFeature } from './floorMap.features.js';
import type { AreaRow, TableRow } from './floorMap.repository.js';

/**
 * The printable plan of one area for one day — the sheet that goes on the pass.
 *
 * Laid out for somebody standing up with it, and built round one question:
 * WHICH TABLES ARE RESERVED. On the plan a reserved table is filled and carries
 * a large number, and a free one is a quiet outline. In the list every booking
 * opens with its table numbers as chips in the same colours, then the time, the
 * name, the guests and the phone with a small icon each. The booking's own
 * number is last and small: staff look a party up by table, not by it.
 *
 * Server-side, like every other export here, so the sheet is the same document
 * whoever prints it and whatever their browser is set to. The geometry it
 * needs is mirrored in utils/floorGeometry.ts and held to the web copy by
 * `floorGeometryAgreement.test.ts`.
 */

const A4_LANDSCAPE: [number, number] = [842, 595];
const MARGIN = 32;

/**
 * Every word on the sheet. The whole table is translated per language rather
 * than half of it: this is a document the admin prints and hands to staff, and
 * a plan whose heading is in Russian and whose legend is in English reads as a
 * bug on paper, where nobody can switch it.
 */
type Strings = {
  title: string;
  free: string;
  taken: string;
  /** Reserved, but not every seat at the table is taken. */
  partly: string;
  wholeArea: string;
  bookings: string;
  noBookings: string;
  /** Heading over the bookings that name this area and hold no table. */
  noTables: string;
  /** "3 seats free", said of a table or a booking that is not full. */
  seatsFree: string;
  /** Before the booking's number, at the foot of its entry. */
  booking: string;
};

const EN: Strings = {
  title: 'Floor plan',
  free: 'Free',
  taken: 'Reserved',
  partly: 'Partly reserved',
  wholeArea: 'Whole area reserved',
  bookings: 'Bookings on this day',
  noBookings: 'No bookings on this day.',
  noTables: 'No tables assigned yet',
  seatsFree: 'seats free',
  booking: 'Booking',
};

const RU: Strings = {
  title: 'План зала',
  free: 'Свободен',
  taken: 'Забронирован',
  partly: 'Забронирован частично',
  wholeArea: 'Вся зона забронирована',
  bookings: 'Брони на этот день',
  noBookings: 'На этот день броней нет.',
  noTables: 'Столы ещё не назначены',
  seatsFree: 'мест свободно',
  booking: 'Бронь',
};

// uz avoids apostrophes, like every other uz string in this product.
const UZ: Strings = {
  title: 'Zal rejasi',
  free: 'Bosh',
  taken: 'Band qilingan',
  partly: 'Qisman band qilingan',
  wholeArea: 'Butun hudud band qilingan',
  bookings: 'Shu kundagi bronlar',
  noBookings: 'Shu kunga bron yoq.',
  noTables: 'Stollar hali tayinlanmagan',
  seatsFree: 'joy bosh',
  booking: 'Bron',
};

const LANGS: Record<string, Strings> = { en: EN, ru: RU, uz: UZ };

/** The sheet's language. Anything unrecognised reads in English. */
export function stringsFor(lang: string | undefined): Strings {
  return LANGS[(lang ?? '').toLowerCase()] ?? EN;
}

export type PrintablePlan = {
  area: AreaRow;
  tables: TableRow[];
  bookings: BookingRow[];
  day: string;
  restaurantName?: string | null;
  /** The admin's chosen language: 'en' | 'ru' | 'uz'. */
  lang?: string;
  /**
   * The reader's offset from UTC in minutes, as `-getTimezoneOffset()` gives
   * it. Times are stored as instants, so printing `toISOString()` put a 19:00
   * banquet on the sheet as 14:00 — the middle of lunch.
   */
  tzOffsetMinutes?: number;
  strings?: Partial<Strings>;
};

const INK = '#111827';
const MUTED = '#4b5563';
const LINE = '#d1d5db';
/** A free table: there, readable, and out of the way of the reserved ones. */
const FREE_LINE = '#9ca3af';
/**
 * Taken is RED, part-filled is YELLOW, free is left open.
 *
 * These were three greys, on the reasoning that the sheet gets photocopied and
 * a colour cannot be relied on. The greys were hard to read across a room, so
 * they are colours now — but **the photocopy argument still holds**, and it is
 * what fixes the particular red and yellow rather than any others: a mono
 * scanner sees BT.601 luma, and these three land at **95 / 207 / 255**, which
 * is still three plainly different greys in the order taken ‹ partly ‹ free.
 * Pick a darker yellow or a lighter red and the colour sheet still looks fine
 * while its photocopy goes flat — which is the failure nobody notices until
 * somebody is holding the copy.
 *
 * The red is also dark enough to carry the WHITE table number printed on it
 * (4.8:1), and the yellow light enough to carry the INK one (12.5:1); those two
 * are the real bounds on how bright either can go.
 */
const TAKEN_FILL = '#d92d20';
const PARTLY_FILL = '#ffd43b';
const FREE_FILL = '#ffffff';

const FEATURE_FILL: Record<string, string> = {
  zone: '#f3f4f6',
  water: '#dbeafe',
  stage: '#ede9fe',
  path: '#f9fafb',
  label: 'none',
};

/**
 * Who holds each table of this area, and which booking (if any) has the whole
 * of it. Pure, and exported, because it is the ARRANGEMENT the sheet is drawn
 * from — the drawing itself is PDFKit calls, which are not worth asserting.
 */
export function heldTables(bookings: BookingRow[], areaId: string) {
  const held = new Map<string, BookingRow>();
  const guests = new Map<string, number>();
  let whole: BookingRow | null = null;
  for (const booking of bookings) {
    if (!holdsTables(booking.status)) continue;
    if (booking.wholeHall && booking.hallId === areaId) whole = booking;
    for (const t of booking.floorTables) {
      held.set(t.floorTableId, booking);
      guests.set(t.floorTableId, t.guestCount);
    }
  }
  return { held, guests, whole };
}

/** How full a reserved table is, which is what the sheet has to show. */
export type TableFill = 'free' | 'partly' | 'taken';

/**
 * Whether a table is free, part-filled or full.
 *
 * **A reserved table is not necessarily a full one**: a party of three at a
 * ten-top leaves seven seats that the restaurant can still sell, and a sheet
 * that draws it exactly like a full table hides that. A whole-area booking
 * counts as full — it has no per-table count, and the area is let as one.
 */
export function fillOf(
  table: { id: string; seats: number },
  held: Map<string, BookingRow>,
  guests: Map<string, number>,
  whole: BookingRow | null,
): TableFill {
  if (whole) return 'taken';
  if (!held.has(table.id)) return 'free';
  const seated = guests.get(table.id) ?? 0;
  return seated > 0 && seated < table.seats ? 'partly' : 'taken';
}

/**
 * The bookings this sheet lists: the ones holding a table ON this area's map,
 * plus one taking the area whole. A booking in the room next door is on that
 * room's sheet, not this one.
 */
export function bookingsForArea(
  bookings: BookingRow[],
  areaId: string,
  tables: { id: string }[],
): BookingRow[] {
  const here = new Set(tables.map((x) => x.id));
  return bookings.filter((b) => holdsTables(b.status)
    && (b.wholeHall ? b.hallId === areaId : b.floorTables.some((t) => here.has(t.floorTableId))));
}

/**
 * The clock time a booking starts at, in the reader's own timezone.
 *
 * `toISOString()` prints UTC, and that is how a 19:00 banquet came out on the
 * sheet as 14:00: the restaurant is five hours ahead of the instant stored. The
 * offset is shifted in and the UTC fields are then read off, which needs no
 * timezone database and matches what `utils/ledgerBookings.ts` does.
 */
export function timeOf(date: Date | string, tzOffsetMinutes = 0): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + tzOffsetMinutes * 60_000).toISOString().slice(11, 16);
}

/** A booking's tables on this map, by number, with how full each one is. */
export function tableChips(
  booking: BookingRow,
  tables: { id: string; label: string; seats: number }[],
): { label: string; fill: TableFill }[] {
  const byId = new Map(tables.map((t) => [t.id, t]));
  return booking.floorTables
    .flatMap((held) => {
      const table = byId.get(held.floorTableId);
      if (!table) return [];
      const partly = held.guestCount > 0 && held.guestCount < table.seats;
      return [{ label: table.label, fill: (partly ? 'partly' : 'taken') as TableFill }];
    })
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/** `2026-12-24` as people here write it. */
const printedDay = (day: string) => day.split('-').reverse().join('.');

type Icon = 'clock' | 'guests' | 'phone' | 'seat';

/** Small line icons, drawn rather than typed: DejaVu has no matching set. */
function icon(doc: PDFKit.PDFDocument, kind: Icon, x: number, y: number, size: number) {
  const u = size / 10;
  doc.save().translate(x, y).lineWidth(1.1 * u).lineCap('round').lineJoin('round').strokeColor(INK).fillColor(INK);
  if (kind === 'clock') {
    doc.circle(5 * u, 5 * u, 4.4 * u).stroke();
    doc.moveTo(5 * u, 2.4 * u).lineTo(5 * u, 5.2 * u).lineTo(7 * u, 6.4 * u).stroke();
  } else if (kind === 'guests') {
    doc.circle(5 * u, 2.7 * u, 2.2 * u).fill();
    doc.path(`M ${0.8 * u} ${10 * u} C ${0.8 * u} ${4.6 * u} ${9.2 * u} ${4.6 * u} ${9.2 * u} ${10 * u} Z`).fill();
  } else if (kind === 'phone') {
    doc.roundedRect(2.2 * u, 0.3 * u, 5.6 * u, 9.4 * u, 1.2 * u).stroke();
    doc.moveTo(4.2 * u, 7.9 * u).lineTo(5.8 * u, 7.9 * u).stroke();
  } else {
    // A free seat: an open circle, as an open table is on the plan.
    doc.circle(5 * u, 5 * u, 3.6 * u).lineWidth(1.8 * u).stroke();
  }
  doc.restore();
}

export function buildFloorPlanPdf(plan: PrintablePlan): PDFKit.PDFDocument {
  const s = { ...stringsFor(plan.lang), ...(plan.strings ?? {}) };
  const tz = plan.tzOffsetMinutes ?? 0;
  const at = (date: Date | string) => timeOf(date, tz);
  const doc = new PDFDocument({ size: A4_LANDSCAPE, margin: MARGIN });

  // Cyrillic. The built-in Helvetica is WinAnsi-encoded, so every Russian
  // letter in an area name, a customer's name or a zone label came out as
  // random glyphs. DejaVu is the same font the other exports here register, and
  // the same fallback applies: if it is missing, the sheet is still produced.
  let R = 'Helvetica';
  let B = 'Helvetica-Bold';
  try {
    doc.registerFont('R', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
    doc.registerFont('B', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf');
    R = 'R';
    B = 'B';
  } catch { /* keep Helvetica */ }

  const [pageW, pageH] = A4_LANDSCAPE;
  const bottom = pageH - MARGIN;
  /** One line, never wrapped: `y` is its top, and the caller has measured the room. */
  const line = (text: string, x: number, y: number, options: PDFKit.Mixins.TextOptions = {}) =>
    doc.text(text, x, y, { lineBreak: false, ...options });

  const { held, guests: guestsAt, whole: wholeAreaBooking } = heldTables(plan.bookings, plan.area.id);

  // ── Heading: the area and the DAY, the two things a sheet is picked up by ──
  doc.fillColor(INK).font(B).fontSize(22);
  const dayText = printedDay(plan.day);
  const dayWidth = doc.widthOfString(dayText);
  line(dayText, pageW - MARGIN - dayWidth, MARGIN);
  line(plan.area.name, MARGIN, MARGIN, { width: pageW - MARGIN * 2 - dayWidth - 20, height: 26, ellipsis: true });
  if (plan.restaurantName) {
    doc.font(B).fontSize(10).fillColor(MUTED);
    line(`${plan.restaurantName} · ${s.title}`, MARGIN, MARGIN + 27);
  }

  // ── The map ──────────────────────────────────────────────────────────────
  const top = MARGIN + 46;
  const listWidth = 246;
  const gap = 14;
  const boxW = pageW - MARGIN * 2 - listWidth - gap;
  const boxH = bottom - top - 24;
  const room = areaSize(plan.area);
  const scale = Math.min(boxW / room.width, boxH / room.height);
  const offX = MARGIN + (boxW - room.width * scale) / 2;
  const offY = top + (boxH - room.height * scale) / 2;
  const X = (x: number) => offX + x * scale;
  const Y = (y: number) => offY + y * scale;

  doc.save().rect(MARGIN, top, boxW, boxH).clip();

  // The drawing under the tables.
  const features = Array.isArray(plan.area.mapFeatures) ? (plan.area.mapFeatures as MapFeature[]) : [];
  for (const f of features) {
    const fill = FEATURE_FILL[f.kind] ?? FEATURE_FILL.zone;
    if (fill !== 'none') {
      if (f.shape === 'rect') doc.rect(X(f.x), Y(f.y), f.width * scale, f.height * scale).fill(fill);
      else if (f.shape === 'ellipse') {
        doc.ellipse(X(f.x + f.width / 2), Y(f.y + f.height / 2), (f.width / 2) * scale, (f.height / 2) * scale).fill(fill);
      } else if (f.shape === 'polygon' && f.points.length > 2) {
        doc.moveTo(X(f.points[0][0]), Y(f.points[0][1]));
        for (const [px, py] of f.points.slice(1)) doc.lineTo(X(px), Y(py));
        doc.closePath().fill(fill);
      }
    }
    if (f.label) {
      const [lx, ly] = f.shape === 'polygon'
        ? [f.points.reduce((a, p) => a + p[0], 0) / f.points.length, f.points.reduce((a, p) => a + p[1], 0) / f.points.length]
        : f.shape === 'point' ? [f.x, f.y] : [f.x + f.width / 2, f.y + f.height / 2];
      doc.fillColor(MUTED).font(B).fontSize(8)
        .text(f.label, X(lx) - 60, Y(ly) - 4.5, { width: 120, align: 'center' });
    }
  }

  // The tables.
  const counts: Record<TableFill, number> = { free: 0, partly: 0, taken: 0 };
  for (const table of plan.tables) {
    const { width, height } = tableSize(table.shape, table.seats, table);
    const w = width * scale;
    const h = height * scale;
    const state = fillOf(table, held, guestsAt, wholeAreaBooking);
    counts[state] += 1;
    const fill = state === 'taken' ? TAKEN_FILL : state === 'partly' ? PARTLY_FILL : FREE_FILL;

    doc.save();
    doc.translate(X(table.x), Y(table.y)).rotate(table.rotation);
    if (table.shape === 'ROUND') doc.ellipse(0, 0, w / 2, h / 2);
    else doc.roundedRect(-w / 2, -h / 2, w, h, Math.min(3, w / 6));
    // A part-filled table is outlined heavier as well as filled: it is what
    // survives the photocopy, and what a red/green reader has left when red and
    // yellow converge. A free one is a thin grey outline, so the reserved
    // tables are what the eye lands on.
    doc.lineWidth(state === 'partly' ? 1.6 : 0.8).fillAndStroke(fill, state === 'free' ? FREE_LINE : INK);
    doc.restore();
    doc.lineWidth(1);

    // The number is drawn UPRIGHT whatever the table's rotation — a label
    // turned 45° is a label nobody reads across a room.
    const side = Math.min(w, h);
    // A full table says its number and nothing else, as large as it will go:
    // the colour has already said it is full. The others keep a second line —
    // how many of the seats are taken, or how many there are.
    const second = state === 'partly' ? `${guestsAt.get(table.id)}/${table.seats}`
      : state === 'free' ? String(table.seats) : null;
    const wanted = Math.max(6, Math.min(16, side * (second ? 0.5 : 0.66)));
    doc.font(B).fontSize(wanted);
    // "101" and "VIP 2" are wider than "7"; none of them may leave the table.
    const size = Math.max(5, Math.min(wanted, wanted * ((w * 0.9) / Math.max(1, doc.widthOfString(table.label)))));
    const under = Math.max(4.6, size * 0.6);
    // Centred on the DIGITS, not on the line box: a DejaVu digit runs from 0.2 to
    // 0.93 of its size below the line's top.
    const blockTop = Y(table.y) - (second ? size * 0.62 + under * 0.465 : size * 0.565);
    // White on the red, ink on the yellow and on the open table. White on
    // #ffd43b would be unreadable, which is what sets this apart per state
    // rather than one colour for every number.
    doc.fillColor(state === 'taken' ? '#ffffff' : INK).font(B).fontSize(size)
      .text(table.label, X(table.x) - 40, blockTop, { width: 80, align: 'center' });
    if (second) {
      doc.font(B).fontSize(under).fillColor(state === 'partly' ? INK : MUTED)
        .text(second, X(table.x) - 40, blockTop + size * 1.04, { width: 80, align: 'center' });
    }
  }
  doc.restore();

  // Map frame + legend. Three entries, because "reserved" and "reserved but
  // not full" are different answers to what a waiter is asking the sheet, and
  // each says how many: the state of the room in one line.
  doc.lineWidth(0.7).strokeColor(LINE).rect(MARGIN, top, boxW, boxH).stroke();
  doc.lineWidth(1);
  const legendY = top + boxH + 9;
  let lx = MARGIN;
  for (const [label, fill, n] of [
    [s.taken, TAKEN_FILL, counts.taken], [s.partly, PARTLY_FILL, counts.partly], [s.free, FREE_FILL, counts.free],
  ] as const) {
    doc.roundedRect(lx, legendY, 13, 11, 2).fillAndStroke(fill, INK);
    doc.fillColor(INK).font(B).fontSize(10);
    const text = `${label}: ${n}`;
    line(text, lx + 18, legendY - 0.5);
    lx += 36 + doc.widthOfString(text);
  }

  // ── The day's bookings ───────────────────────────────────────────────────
  const shown = bookingsForArea(plan.bookings, plan.area.id, plan.tables);
  // Bookings in this room that hold no table yet. They are on the sheet with
  // the rest — an evening the restaurant has sold does not become invisible
  // because nobody has said where it sits — under their own heading, since
  // there is no table on the plan to look for them at.
  const pending = unassignedBookings(plan.bookings, plan.area.id);
  const seatsOf = new Map(plan.tables.map((t) => [t.id, t.seats]));

  // The list runs down the column beside the plan, then onto further pages
  // three columns at a time. It never stops short: a sheet that ends at the
  // eighth booking with no sign is worse than a second page.
  let listX = pageW - MARGIN - listWidth;
  let y = top;
  let columnTop = top;
  let beside = true;
  const need = (height: number) => {
    if (y + height <= bottom) return;
    const nextX = listX + listWidth + gap;
    if (!beside && nextX + listWidth <= pageW - MARGIN + 1) {
      listX = nextX;
    } else {
      doc.addPage({ size: A4_LANDSCAPE, margin: MARGIN });
      beside = false;
      listX = MARGIN;
      // A loose second page has to say what it is a page of.
      doc.fillColor(MUTED).font(B).fontSize(11);
      line(`${plan.area.name} · ${dayText}`, MARGIN, MARGIN, { width: pageW - MARGIN * 2, height: 14, ellipsis: true });
      columnTop = MARGIN + 24;
    }
    y = columnTop;
  };

  const heading = (text: string) => {
    doc.fillColor(INK).font(B).fontSize(13);
    line(text, listX, y, { width: listWidth, height: 16, ellipsis: true });
    y += 21;
  };

  const CHIP_H = 18;
  /** Lay the chips out without drawing them, so the entry's height is known first. */
  const layChips = (chips: { label: string; fill: TableFill }[], width: number) => {
    doc.font(B).fontSize(13);
    let cx = 0;
    let row = 0;
    const placed = chips.map((chip) => {
      const w = Math.min(width, Math.max(24, doc.widthOfString(chip.label) + 12));
      if (cx > 0 && cx + w > width) { cx = 0; row += 1; }
      const spot = { ...chip, x: cx, row, w };
      cx += w + 4;
      return spot;
    });
    return { placed, rows: row + 1 };
  };

  /**
   * One booking: its tables, large; the time; the name; guests and phone; and
   * in the bottom corner, small, its number. Kept to three lines, so an
   * ordinary evening stays on one sheet.
   */
  const entry = (booking: BookingRow, chips: { label: string; fill: TableFill }[], free: number) => {
    const time = at(booking.eventDate);
    const timeRoom = 58;
    const { placed, rows } = layChips(chips, listWidth - timeRoom);
    doc.font(B).fontSize(11.5);
    const name = booking.customerName || '—';
    const nameHeight = Math.min(29, doc.heightOfString(name, { width: listWidth }));
    const chipsHeight = chips.length > 0 ? rows * (CHIP_H + 4) : 0;

    // The booking's number, small, at the right-hand end of the LAST line. That
    // is the line with the phone, unless there are free seats to mention or the
    // phone needs the whole width: a phone number is never cut short.
    const number = `${s.booking} #${booking.eventNumber}`;
    const guests = String(booking.guestCount);
    const phone = booking.customerPhone ?? '';
    const numberX = listX + listWidth - doc.font(R).fontSize(7).widthOfString(number);
    doc.font(B).fontSize(10);
    const phoneX = listX + 13 + doc.widthOfString(guests) + 12;
    const phoneWidth = doc.widthOfString(phone);
    const lastLine = free > 0 || phoneX + 12 + phoneWidth > numberX - 6;
    const height = (chips.length > 0 ? chipsHeight : 2) + nameHeight + 2 + 14 + (lastLine ? 14 : 0);
    need(height);

    for (const chip of placed) {
      const cy = y + chip.row * (CHIP_H + 4);
      doc.lineWidth(chip.fill === 'partly' ? 1.4 : 0.8)
        .roundedRect(listX + chip.x, cy, chip.w, CHIP_H, 3)
        .fillAndStroke(chip.fill === 'partly' ? PARTLY_FILL : TAKEN_FILL, INK);
      doc.fillColor(chip.fill === 'partly' ? INK : '#ffffff').font(B).fontSize(13);
      // A number always fits its chip; "the whole area", in words, may not.
      const type = Math.min(13, 13 * ((chip.w - 10) / Math.max(1, doc.widthOfString(chip.label))));
      doc.fontSize(type);
      line(chip.label, listX + chip.x + (chip.w - doc.widthOfString(chip.label)) / 2, cy + CHIP_H / 2 - type * 0.565);
    }
    doc.lineWidth(1);
    // The time stands at the right of the first line, whatever that line is.
    doc.fillColor(INK).font(B).fontSize(13);
    const timeX = listX + listWidth - doc.widthOfString(time);
    icon(doc, 'clock', timeX - 15, y + 4, 10.5);
    doc.fillColor(INK).font(B).fontSize(13);
    line(time, timeX, y + 2);

    y += chips.length > 0 ? chipsHeight : 2;
    doc.fillColor(INK).font(B).fontSize(11.5)
      .text(name, listX, y, { width: chips.length > 0 ? listWidth : listWidth - timeRoom, height: nameHeight, ellipsis: true });
    y += nameHeight + 2;

    icon(doc, 'guests', listX, y, 9);
    doc.fillColor(INK).font(B).fontSize(10);
    line(guests, listX + 13, y - 1);
    if (phone) {
      icon(doc, 'phone', phoneX, y, 9);
      const room = listX + listWidth - phoneX - 12;
      doc.fillColor(INK).font(B).fontSize(Math.min(10, 10 * (room / Math.max(1, phoneWidth))));
      line(phone, phoneX + 12, y - 1);
    }
    if (lastLine) y += 14;
    // What decides whether the room can still take somebody else.
    if (free > 0) {
      icon(doc, 'seat', listX, y, 9);
      doc.fillColor(INK).font(B).fontSize(9);
      line(`${free} ${s.seatsFree}`, listX + 13, y - 0.5);
    }
    doc.font(R).fontSize(7).fillColor(MUTED);
    line(number, numberX, y + 2);
    y += 14;
    doc.strokeColor(LINE).lineWidth(0.7).moveTo(listX, y).lineTo(listX + listWidth, y).stroke();
    doc.lineWidth(1);
    y += 6;
  };

  heading(s.bookings);
  if (shown.length === 0 && pending.length === 0) {
    doc.font(B).fontSize(10).fillColor(MUTED).text(s.noBookings, listX, y, { width: listWidth });
  }
  for (const booking of shown) {
    const chips = booking.wholeHall ? [{ label: s.wholeArea, fill: 'taken' as TableFill }] : tableChips(booking, plan.tables);
    // How many seats this party leaves unsold at the tables it holds.
    const free = booking.wholeHall ? 0 : booking.floorTables.reduce(
      (sum, t) => sum + Math.max(0, (seatsOf.get(t.floorTableId) ?? 0) - t.guestCount), 0,
    );
    entry(booking, chips, free);
  }
  if (pending.length > 0) {
    // With its first entry, or the heading is left alone at a column's foot.
    need(90);
    y += 4;
    heading(s.noTables);
    for (const booking of pending) entry(booking, [], 0);
  }

  return doc;
}
