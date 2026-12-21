import type { AdminRole } from '@prisma/client';

/**
 * Who did what to a booking.
 *
 * Three facts are kept where they are read all the time, as plain names: who
 * created the booking, who changed it last (`Event`) and who took each payment
 * (`EventPayment`). Everything else is a row here, read when somebody opens the
 * history.
 *
 * The difference is worked out by comparing the stored booking BEFORE and AFTER
 * the write, not from what the request asked for: a form sends every field it
 * has whether or not it changed, and the server changes some the request never
 * named (the head count follows the tables).
 */

export type Actor = { id: string; username: string; role: AdminRole };

export type ActivityKind =
  | 'CREATED' | 'UPDATED' | 'RESCHEDULED' | 'PAYMENT' | 'PAYMENT_REMOVED' | 'TOTAL_CHANGED';

export type ActivityRow = {
  kind: ActivityKind;
  actor: string | null;
  actorRole: string | null;
  amountCents?: number;
  detail?: { changes?: FieldChange[]; comment?: string };
};

export type FieldChange = { field: string; from?: string | number | null; to?: string | number | null };

/** The fields compared as they stand, in the order the history lists them. */
const PLAIN_FIELDS = [
  'customerName', 'customerPhone', 'secondCustomerName', 'secondCustomerPhone',
  'eventDate', 'guestCount', 'childrenCount', 'depositCents', 'debtDeadline',
  'status', 'eventType', 'notes',
  'birthdayPersonName', 'brideName', 'groomName', 'honoreePersonName',
] as const;

type Row = Record<string, any> | null | undefined;

/** Null, undefined and '' are all "nothing there"; a date is its instant, a bigint a number. */
const plain = (value: unknown): string | number | null => {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return Number(value);
  return typeof value === 'number' ? value : String(value);
};

/** The tables by NUMBER: their ids change when a day gets its own layout, the numbers do not. */
const tablesOf = (event: Row): string | null => {
  if (event?.wholeHall) return '*';
  const labels = (event?.floorTables ?? [])
    .map((t: any) => t.floorTable?.label ?? t.floorTableId)
    .sort((a: string, b: string) => a.localeCompare(b, undefined, { numeric: true }));
  return labels.length > 0 ? labels.join(', ') : null;
};

/** JSON columns come back with their keys in the database's order, not ours. */
const canonical = (value: any): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
};

export function diffEvent(before: Row, after: Row): FieldChange[] {
  if (!before || !after) return [];
  const changes: FieldChange[] = [];
  const add = (field: string, from: string | number | null, to: string | number | null) => {
    if (from !== to) changes.push({ field, from, to });
  };
  for (const field of PLAIN_FIELDS) add(field, plain(before[field]), plain(after[field]));
  add('hall', plain(before.hall?.name), plain(after.hall?.name));
  add('tables', tablesOf(before), tablesOf(after));
  add('tableCategory', plain(before.tableCategory?.name), plain(after.tableCategory?.name));
  // The menu is a whole document; that it changed is the fact worth keeping.
  if (canonical(before.menuConfig) !== canonical(after.menuConfig)
    || plain(before.childrenTableCategoryId) !== plain(after.childrenTableCategoryId)) {
    changes.push({ field: 'menu' });
  }
  return changes;
}
