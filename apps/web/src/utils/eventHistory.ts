import type { EventActivity, EventActivityKind } from '../types/domain';
import { formatSum } from './currency';
import type { TranslationKey } from './translate';

/**
 * Putting a booking's history into words. The rows are the server's
 * (event.activity.ts); this only names the fields and writes the values.
 */

type TFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

export const KIND_KEY: Record<EventActivityKind, TranslationKey> = {
  CREATED: 'hist_kind_created',
  UPDATED: 'hist_kind_updated',
  RESCHEDULED: 'hist_kind_rescheduled',
  PAYMENT: 'hist_kind_payment',
  PAYMENT_REMOVED: 'hist_kind_payment_removed',
  TOTAL_CHANGED: 'hist_kind_total',
};

export const FIELD_KEY: Record<string, TranslationKey> = {
  customerName: 'customer_name',
  customerPhone: 'customer_phone',
  secondCustomerName: 'hist_f_second_name',
  secondCustomerPhone: 'hist_f_second_phone',
  eventDate: 'event_date',
  guestCount: 'guests',
  childrenCount: 'children_count',
  depositCents: 'deposit',
  debtDeadline: 'debt_deadline',
  status: 'status',
  eventType: 'event_type',
  notes: 'notes',
  birthdayPersonName: 'birthday_person_name',
  brideName: 'bride_name',
  groomName: 'groom_name',
  honoreePersonName: 'hist_f_honoree',
  hall: 'hall',
  tables: 'hist_f_tables',
  tableCategory: 'hist_f_package',
  menu: 'menu',
};

const STATUS_KEY: Record<string, TranslationKey> = {
  DRAFT: 'status_draft', CONFIRMED: 'status_confirmed', CANCELLED: 'status_cancelled',
  COMPLETED: 'status_completed', MENU_NOT_SELECTED: 'status_menu_not_selected',
};

export const EVENT_TYPE_KEY: Record<string, TranslationKey> = {
  RESERVATION: 'event_type_reservation', BANQUET: 'event_type_banquet', WEDDING: 'event_type_wedding',
  BIRTHDAY: 'event_type_birthday', PRIVATE_PARTY: 'event_type_private_party', CORPORATE: 'event_type_corporate',
  FOTIHA_TUI: 'event_type_fotiha_tui', NACHOR_OSHI: 'event_type_nachor_oshi',
};

const two = (n: number) => String(n).padStart(2, '0');

/** `24.12.2026 19:00`, in the reader's own time. Written out, because Chrome has no Uzbek dates. */
export function shortWhen(value: string | null | undefined): string {
  const d = new Date(value ?? '');
  if (!value || Number.isNaN(d.getTime())) return '';
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function fieldValue(field: string, value: string | number | null | undefined, t: TFn): string {
  if (value === null || value === undefined || value === '') return '—';
  switch (field) {
    case 'depositCents': return formatSum(Number(value));
    case 'eventDate': return shortWhen(String(value));
    case 'debtDeadline': return shortWhen(String(value)).slice(0, 10);
    case 'status': return STATUS_KEY[String(value)] ? t(STATUS_KEY[String(value)]) : String(value);
    case 'eventType': return EVENT_TYPE_KEY[String(value)] ? t(EVENT_TYPE_KEY[String(value)]) : String(value);
    // The whole area rather than numbered tables.
    case 'tables': return value === '*' ? t('sum_whole_area') : String(value);
    default: return String(value);
  }
}

/** The changed fields as "Guests: 10 → 12"; a menu has no before and after worth printing. */
export function changeLines(row: EventActivity, t: TFn): { field: string; label: string; from?: string; to?: string }[] {
  return (row.detail?.changes ?? []).map((c) => {
    const label = FIELD_KEY[c.field] ? t(FIELD_KEY[c.field]) : c.field;
    if (c.field === 'menu') return { field: c.field, label };
    return { field: c.field, label, from: fieldValue(c.field, c.from, t), to: fieldValue(c.field, c.to, t) };
  });
}
