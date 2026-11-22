import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  orderStatsService, orderTotalCents,
  type Granularity, type StatsScope, type WaiterOrder,
} from '../services/order.service';
import { ActivityCalendar, localDateKey } from '../components/ActivityCalendar';
import { useAdminStore } from '../store/admin.store';
import { useAuthStore } from '../store/auth.store';
import { translate, type TranslationKey } from '../utils/translate';
import { formatSum } from '../utils/currency';

// ── Statistics ──────────────────────────────────────────────────────────────
// Closed orders are the record: they are kept for a year (order.retention.ts)
// and everything here reads them. Three layers, coarse to fine:
//   1. the activity calendar — a rolling year at a glance, ALWAYS shown
//   2. the closed-order list — filtered by period, date and table
// The filter row carries both controls: the period (day/week/month/year) sets
// the list's window, and the metric (orders/revenue) sets what the calendar
// squares are shaded by. Picking a square sets the date, which is the only
// reason the calendar is interactive.

const GRANULARITIES: Granularity[] = ['day', 'week', 'month', 'year'];
const RANGES = [30, 90, 365] as const;

export const FoodEmployeeStatsPage = () => {
  const { locale } = useAdminStore();
  const t = (key: TranslationKey, p?: Record<string, string | number>) => translate(key, locale, p);
  const role = useAuthStore((s) => s.role);

  const mayAggregate = role === 'CATERING_ADMIN' || role === 'ADMIN' || role === 'CHIEF_ADMIN';
  const [scope, setScope] = useState<StatsScope>(mayAggregate ? 'restaurant' : 'me');
  const [granularity, setGranularity] = useState<Granularity>('day');
  const [metric, setMetric] = useState<'orders' | 'revenue'>('orders');
  const [rangeDays, setRangeDays] = useState<(typeof RANGES)[number]>(30);
  const [day, setDay] = useState<string | null>(null);
  const [table, setTable] = useState('');

  const today = localDateKey(new Date());

  const rangeFrom = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - rangeDays + 1);
  }, [rangeDays, today]);

  // The calendar always covers a rolling year, independent of the chart range —
  // it is the "always available" overview, so narrowing the chart must not blank it.
  const yearFrom = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 364);
  }, [today]);

  const yearQuery = useQuery({
    queryKey: ['fe-stats-year', scope, today],
    queryFn: () => orderStatsService.buckets({ from: yearFrom, granularity: 'day', scope }),
  });

  const employeesQuery = useQuery({
    queryKey: ['fe-stats-employees', rangeDays, today],
    queryFn: () => orderStatsService.employees({ from: rangeFrom, scope: 'restaurant' }),
    enabled: mayAggregate && scope === 'restaurant',
  });

  const tablesQuery = useQuery({
    queryKey: ['fe-tables', scope],
    queryFn: () => orderStatsService.tables(scope),
  });

  // A picked calendar square (or the date field) narrows the list to the period
  // CONTAINING that date — day, week, month or year, per the period chips. With
  // no date picked the list falls back to the whole selected range.
  const listWindow = useMemo(() => periodWindow(day, granularity), [day, granularity]);

  const historyQuery = useQuery({
    queryKey: ['fe-history', scope, day, granularity, table, rangeDays, today],
    queryFn: () => orderStatsService.history({
      from: listWindow?.from ?? rangeFrom,
      to: listWindow?.to,
      table: table || undefined,
      scope,
      take: 50,
    }),
  });

  // Squares shade by whichever metric is selected below, so the calendar answers
  // "when was I busy?" or "when did I take the most money?" from one control.
  const calendarDays = useMemo(
    () => (yearQuery.data ?? []).map((bucket) => ({
      date: bucket.bucket,
      value: metric === 'orders' ? bucket.orders : bucket.revenueCents,
      label: `${bucket.bucket} · ${bucket.orders} · ${formatSum(bucket.revenueCents)}`,
    })),
    [yearQuery.data, metric],
  );

  // ISO dates compare correctly as strings, so the range slice needs no parsing.
  const rangeFromKey = localDateKey(rangeFrom);
  const totals = useMemo(
    () => (yearQuery.data ?? [])
      .filter((bucket) => bucket.bucket >= rangeFromKey)
      .reduce(
        (acc, b) => ({ orders: acc.orders + b.orders, revenue: acc.revenue + b.revenueCents }),
        { orders: 0, revenue: 0 },
      ),
    [yearQuery.data, rangeFromKey],
  );

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {mayAggregate && (
          <div style={{ display: 'flex', gap: 4 }}>
            <Chip active={scope === 'me'} onClick={() => setScope('me')}>{t('fe_scope_me')}</Chip>
            <Chip active={scope === 'restaurant'} onClick={() => setScope('restaurant')}>{t('fe_scope_restaurant')}</Chip>
          </div>
        )}
        <div style={{ display: 'flex', gap: 4, marginLeft: mayAggregate ? 'auto' : undefined }}>
          {RANGES.map((days) => (
            <Chip key={days} active={rangeDays === days} onClick={() => setRangeDays(days)}>
              {t('fe_last_days', { days })}
            </Chip>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <Stat label={t('fe_orders_closed')} value={String(totals.orders)} />
        <Stat label={t('fe_revenue')} value={formatSum(totals.revenue)} accent />
      </div>

      {/* ── Activity calendar: always shown, always a full year ── */}
      <section className="adm-card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="adm-heading" style={{ margin: 0 }}>{t('fe_activity')}</h2>
          <span className="muted-text" style={{ fontSize: 12 }}>
            {t('fe_shaded_by', { metric: metric === 'orders' ? t('fe_orders') : t('fe_revenue') })}
          </span>
          {day && (
            <button type="button" className="adm-btn-ghost adm-btn-sm" style={{ marginLeft: 'auto' }}
              onClick={() => setDay(null)}>
              {t('fe_clear_day')}
            </button>
          )}
        </div>
        {yearQuery.isLoading
          ? <div className="skeleton-shimmer" style={{ height: 110, borderRadius: 8 }} />
          : (
            <ActivityCalendar
              days={calendarDays}
              selected={day}
              locale={locale}
              lessLabel={t('fe_less')}
              moreLabel={t('fe_more')}
              onSelect={(picked) => setDay(picked === day ? null : picked)}
              emptyLabel={t('fe_no_activity')}
            />
          )}
      </section>

      {/* ── Per-employee comparison (Food Admin / Admin only) ── */}
      {mayAggregate && scope === 'restaurant' && (employeesQuery.data ?? []).length > 0 && (
        <section className="adm-card" style={{ padding: 16, display: 'grid', gap: 10 }}>
          <h2 className="adm-heading" style={{ margin: 0 }}>{t('fe_by_employee')}</h2>
          {(employeesQuery.data ?? []).map((row) => (
            <div key={row.waiterId ?? row.username} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
              <span style={{ flex: 1, minWidth: 0 }}>{row.username}</span>
              <span className="muted-text" style={{ whiteSpace: 'nowrap' }}>{row.orders}</span>
              <strong style={{ color: 'var(--lx-fff, #fff)', whiteSpace: 'nowrap' }}>{formatSum(row.revenueCents)}</strong>
            </div>
          ))}
        </section>
      )}

      {/* ── Closed orders, with filters ── */}
      <section className="adm-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="adm-heading" style={{ margin: 0 }}>{t('fe_closed_orders')}</h2>
          <span className="muted-text" style={{ fontSize: 12.5 }}>
            {historyQuery.data ? t('fe_found', { count: historyQuery.data.total }) : ''}
          </span>
        </div>

        {/* Period + metric, together. The period sets the list's window — the day,
            week, month or year containing the selected date — and the metric
            decides what the activity squares above are shaded by. */}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          {GRANULARITIES.map((g) => (
            <Chip key={g} active={granularity === g} onClick={() => setGranularity(g)}>
              {t(`fe_by_${g}` as TranslationKey)}
            </Chip>
          ))}
          <span style={{ width: 1, height: 18, background: 'rgba(var(--lx-w, 255,255,255), 0.16)', margin: '0 4px' }} />
          <Chip active={metric === 'orders'} onClick={() => setMetric('orders')}>{t('fe_orders')}</Chip>
          <Chip active={metric === 'revenue'} onClick={() => setMetric('revenue')}>{t('fe_revenue')}</Chip>
        </div>

        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span className="adm-label">{t('fe_filter_day')}</span>
            <input type="date" className="adm-input" value={day ?? ''} max={today}
              onChange={(e) => setDay(e.target.value || null)} />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            <span className="adm-label">{t('fe_filter_table')}</span>
            <input className="adm-input" list="fe-tables" value={table}
              placeholder={t('fe_all_tables')}
              onChange={(e) => setTable(e.target.value)} />
            <datalist id="fe-tables">
              {(tablesQuery.data ?? []).map((value) => <option key={value} value={value} />)}
            </datalist>
          </label>
        </div>

        {historyQuery.isLoading && <div className="skeleton-shimmer" style={{ height: 80, borderRadius: 8 }} />}
        {!historyQuery.isLoading && (historyQuery.data?.items ?? []).length === 0 && (
          <p className="muted-text" style={{ margin: 0, fontSize: 14 }}>{t('fe_no_closed_orders')}</p>
        )}

        <div style={{ display: 'grid', gap: 8 }}>
          {(historyQuery.data?.items ?? []).map((order) => (
            <ClosedOrderRow key={order.id} order={order} t={t} showWho={scope === 'restaurant'} />
          ))}
        </div>
      </section>
    </div>
  );
};

function ClosedOrderRow({
  order, t, showWho,
}: {
  order: WaiterOrder;
  t: (k: TranslationKey, p?: Record<string, string | number>) => string;
  showWho: boolean;
}) {
  const [open, setOpen] = useState(false);
  const closed = order.closedAt ? new Date(order.closedAt) : null;

  return (
    <div style={{ borderRadius: 10, border: '1px solid rgba(var(--lx-w, 255,255,255), 0.1)', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
          background: 'transparent', border: 0, cursor: 'pointer', color: 'inherit', textAlign: 'left',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: '0.1em', color: 'var(--lx-fff, #fff)' }}>
          {order.code}
        </span>
        <span style={{ fontSize: 13.5 }}>{t('fe_table_short')} {order.tableNumber ?? '—'}</span>
        <span className="muted-text" style={{ fontSize: 12.5 }}>
          {closed ? closed.toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
        </span>
        {showWho && order.waiter && (
          <span className="muted-text" style={{ fontSize: 12.5 }}>{order.waiter.username}</span>
        )}
        <strong style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{formatSum(orderTotalCents(order))}</strong>
        <span className="muted-text" style={{ fontSize: 11 }}>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div style={{ padding: '0 12px 12px', display: 'grid', gap: 5 }}>
          {order.items.map((line) => (
            <div key={line.id} style={{ display: 'flex', gap: 10, fontSize: 13 }}>
              <span className="muted-text" style={{ minWidth: 26, fontVariantNumeric: 'tabular-nums' }}>
                {line.quantity}×
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>{line.nameSnapshot}</span>
              <span style={{ whiteSpace: 'nowrap' }}>{formatSum(line.unitPriceCents * line.quantity)}</span>
            </div>
          ))}
          {order.comment && (
            <p className="muted-text" style={{ margin: '4px 0 0', fontSize: 12.5, lineHeight: 1.5 }}>
              💬 {order.comment}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The half-open window containing `day`, sized by the period.
 * Null when no day is picked — the caller then uses the whole range.
 *
 * Weeks start Monday, matching the activity calendar's columns; a week filter
 * that started Sunday would select a different set of squares from the ones the
 * person just clicked on.
 */
export function periodWindow(day: string | null, granularity: Granularity): { from: Date; to: Date } | null {
  if (!day) return null;
  const anchor = new Date(`${day}T00:00:00`);
  if (Number.isNaN(anchor.getTime())) return null;

  const y = anchor.getFullYear();
  const m = anchor.getMonth();
  const d = anchor.getDate();

  switch (granularity) {
    case 'year':
      return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1) };
    case 'month':
      return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1) };
    case 'week': {
      const isoDow = (anchor.getDay() + 6) % 7; // Monday = 0
      const from = new Date(y, m, d - isoDow);
      return { from, to: new Date(y, m, d - isoDow + 7) };
    }
    default:
      return { from: new Date(y, m, d), to: new Date(y, m, d + 1) };
  }
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} style={{
      padding: '6px 12px', borderRadius: 999, fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
      border: '1px solid rgba(var(--lx-w, 255,255,255), 0.14)',
      background: active ? 'var(--lx-chip, #fff)' : 'transparent',
      color: active ? 'var(--lx-chip-ink, #000)' : 'rgba(var(--lx-w, 255,255,255), 0.7)',
    }}>
      {children}
    </button>
  );
}

function Stat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="adm-card" style={{ padding: '13px 15px', display: 'grid', gap: 4 }}>
      <span className="adm-label" style={{ margin: 0 }}>{label}</span>
      <strong style={{ fontSize: 21, color: accent ? 'var(--lx-fff, #fff)' : 'rgba(var(--lx-w, 255,255,255), 0.75)' }}>{value}</strong>
    </div>
  );
}
