import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { expenseService } from '../services/expense.service';
import { useLedgerDay } from '../utils/ledgerDay';
import { AdjustTotal } from '../components/events/AdjustTotal';
import { DefaultActions } from '../components/expense/DefaultActions';
import { HallPicker, useLedgerHalls } from '../components/expense/HallPicker';
import { isUnfilled } from '../utils/defaultExpenses';
import { EVENT_TYPE_KEY } from '../utils/eventHistory';
import type { DayEvent, DayEventType, ExpenseDay, LedgerBooking, ProductExpense } from '../types/domain';
import { useAdminStore } from '../store/admin.store';
import { dayHeading } from '../utils/bookingCalendar';
import { translate } from '../utils/translate';
import { formatSum, groupDigits, parseUsdToCents, parseWholeSum, usdInputValue } from '../utils/currency';
import {
  MAX_USD_CENTS, ZERO_MONEY, addMoney, anyUsd, formatMoney, hasUsd, money, scaleMoney, subtractMoney, sumMoney,
  type Money,
} from '../utils/ledgerMoney';

export const QUERY_KEY = ['expense-days'];
/** Bookings and invoices change at another desk while this page is open. */
export const REFRESH_MS = 60_000;
export const UNITS = ['kg', 'g', 'l', 'ml', 'pcs'];
const MAX_SUM = 1_000_000_000;

export const EVENT_ORDER: DayEventType[] = ['NAHOR', 'FOTIHA', 'TUI', 'OTHERS'];
export const EVENT_LABEL_KEY: Record<DayEventType, Parameters<typeof translate>[0]> = {
  NAHOR: 'dept_nahor', FOTIHA: 'dept_fotiha', TUI: 'dept_tui', OTHERS: 'dept_others',
};

type Locale = 'en' | 'ru' | 'uz';
type TFn = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => string;

const clampSum = (n: number) => Math.max(0, Math.min(MAX_SUM, n));
const clampUsd = (n: number) => Math.max(0, Math.min(MAX_USD_CENTS, Math.round(n)));

const saveBlob = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

// ── Revenue ──
// Every figure on this page is a PAIR — so'm and dollars — because a line can
// carry an amount in each and the two are never added together (there is no
// exchange rate in this product; see utils/ledgerMoney.ts). The helper names
// are the same as before and so is the arithmetic; what changed is that they
// return `Money` instead of a number, which is what makes mixing the two
// currencies impossible to write rather than merely discouraged.
//
// What a department takes in. Guest revenue is the INVOICES of its bookings plus
// guests × price per guest for those who came without one, unless a figure was
// typed in by hand, which wins outright.
const perGuest = (e: DayEvent): Money => money(e.pricePerGuestSum, e.pricePerGuestUsdCents);
const walkInGuests = (e: DayEvent): Money => scaleMoney(perGuest(e), e.guestCount);
/** What the department's bookings are invoiced. Invoices are in so'm only. */
const bookingsRevenue = (e: DayEvent): Money =>
  money((e.bookings ?? []).reduce((sum, b) => sum + b.totalSum, 0), 0);
const computedGuests = (e: DayEvent): Money => addMoney(bookingsRevenue(e), walkInGuests(e));
// Each currency honours its OWN override and otherwise falls back to its own
// multiplication. One `!= null` test for both would have a so'm override
// silently zero the dollars that were recorded beside it.
const guestsRevenue = (e: DayEvent): Money => ({
  sum: e.manualGuestsSum != null ? e.manualGuestsSum : computedGuests(e).sum,
  usdCents: e.manualGuestsUsdCents != null ? e.manualGuestsUsdCents : computedGuests(e).usdCents,
});
// Additional services are SOLD, so they are revenue too and add to the
// department total. They sit outside the manual override on purpose: typing a
// guest figure by hand must not silently drop the services sold alongside it.
const servicesRevenue = (e: DayEvent): Money => sumMoney(e.services);
export const eventRevenue = (e: DayEvent): Money => addMoney(guestsRevenue(e), servicesRevenue(e));

// ── Spending ──
// Products, salaries and additional expenses. Services are revenue, not spend.
const eventSpent = (e: DayEvent): Money =>
  addMoney(addMoney(sumMoney(e.products), sumMoney(e.salaries)), sumMoney(e.additionals));

// Day-wide roll-ups. The PDF service mirrors these exactly.
export const daySpent = (day: ExpenseDay): Money =>
  day.events.reduce<Money>((acc, e) => addMoney(acc, eventSpent(e)), ZERO_MONEY);
export const dayRevenue = (day: ExpenseDay): Money =>
  day.events.reduce<Money>((acc, e) => addMoney(acc, eventRevenue(e)), ZERO_MONEY);

/** Anything at all recorded, in either currency. */
const isSomething = (m: Money) => m.sum > 0 || m.usdCents !== 0;

/**
 * Whether the dollar column is shown.
 *
 * **Both prices are listed by default**, on every page of the ledger. It began
 * as a column you switched ON, which turned out to be the wrong way round: a
 * manager who records some of the day in dollars wants the field wherever a
 * price is typed, and the one switch was in the export toolbar of the
 * department OVERVIEW — so inside an open department there was no field and
 * nothing on the screen said there could be. The switch is still here, and now
 * sits in both views, but it is a way to put the column AWAY.
 *
 * Remembered per browser, like the other per-viewer conveniences here, which
 * is why a stored '0' is the only thing that hides it — a browser that refuses
 * storage shows the column rather than hiding a field somebody needs.
 *
 * **Data beats the preference either way.** If any line already carries a
 * dollar figure the column is shown whether or not the switch is on: a stored
 * amount that cannot be seen is money the ledger is hiding.
 */
const USD_PREF_KEY = 'vmenu-ledger-usd';

export const readUsdPref = (): boolean => {
  try {
    return window.localStorage.getItem(USD_PREF_KEY) !== '0';
  } catch {
    // Private windows and blocked site data throw on access, and the ledger
    // must still open — with the column, not without it.
    return true;
  }
};

export const writeUsdPref = (on: boolean) => {
  try {
    window.localStorage.setItem(USD_PREF_KEY, on ? '1' : '0');
  } catch { /* nothing to do — the column still works for this visit */ }
};

const sortedEvents = (day: ExpenseDay) =>
  [...day.events].sort((a, b) => EVENT_ORDER.indexOf(a.type) - EVENT_ORDER.indexOf(b.type));

export const ExpenseLedgerPage = () => {
  const { locale } = useAdminStore();
  const t: TFn = (key, params) => translate(key, locale, params);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: days = [], isLoading, isError } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => expenseService.listDays(),
    refetchInterval: REFRESH_MS,
  });

  const { idx, open: openDay } = useLedgerDay(days);

  // ?day=<id or date> jumps to that day, then clears: a link from the Accounts
  // page, or from a bill. With a department open it STAYS, so a reload comes back
  // to the same department of the same day.
  const dept = searchParams.get('dept');
  const asked = searchParams.get('day');
  const loaded = days.length > 0;
  useEffect(() => {
    if (!asked || !loaded) return;
    const pos = days.findIndex((d) => d.id === asked || d.date === asked);
    if (pos >= 0) openDay(pos);
    if (dept && pos >= 0) return;
    setSearchParams({}, { replace: true });
  }, [asked, dept, loaded]);

  // An open department is a step in the browser's own history, so its Back button
  // does what the one on the page does.
  const navigate = useNavigate();
  const fromDay = !!(useLocation().state as { fromDay?: boolean } | null)?.fromDay;
  const openDept = (type: DayEventType) =>
    setSearchParams({ day: current.id, dept: type }, { state: { fromDay: true } });
  const closeDept = () => { if (fromDay) navigate(-1); else setSearchParams({}, { replace: true }); };

  const [newDate, setNewDate] = useState('');

  const addDay = useMutation({
    mutationFn: (date?: string) => expenseService.createDay(date),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      setNewDate('');
      // Days are sorted by date desc; jump to the one we just created.
      const fresh = queryClient.getQueryData<ExpenseDay[]>(QUERY_KEY);
      if (fresh) openDay(fresh.findIndex((d) => d.id === created?.id), fresh);
    },
  });

  const current = days[idx];
  const inDept = !!current?.events.some((one) => one.type === dept);

  const dateLabel = current ? dayHeading(locale, t)(current.date) : '';

  return (
    <main className="led tablet-fade-in">
      <style>{LEDGER_CSS}</style>
      {!inDept && (
        <>
          <h1 className="adm-title" style={{ marginBottom: 16 }}>{t('expense_ledger')}</h1>
          <section className="adm-card led-add">
            <button type="button" className="adm-btn-primary" onClick={() => addDay.mutate(undefined)} disabled={addDay.isPending}>
              {addDay.isPending ? t('creating') : `+ ${t('add_day')}`}
            </button>
            <span className="led-add-date">
              <label>
                <span>{t('add_day_for_date')}</span>
                <input type="date" className="adm-input" value={newDate} onChange={(e) => setNewDate(e.target.value)} style={fieldSurface} />
              </label>
              <button type="button" className="adm-btn-ghost" onClick={() => { if (newDate) addDay.mutate(newDate); }}
                disabled={!newDate || addDay.isPending}>
                {t('create_in_advance')}
              </button>
            </span>
            <Link className="led-link" to="/defaults">{t('def_title')} ›</Link>
          </section>
        </>
      )}

      {isLoading && <p className="led-note">{t('loading')}</p>}
      {isError && <p style={{ color: 'var(--lx-fca5a5, #fca5a5)' }}>{t('something_went_wrong')}</p>}
      {!isLoading && days.length === 0 && <p className="led-note">{t('no_days_yet')}</p>}

      {current && !inDept && (
        <div className="led-days">
          <button type="button" aria-label={t('older_day')} disabled={idx >= days.length - 1} onClick={() => openDay(idx + 1)}>‹</button>
          <div>
            <p className="led-date">
              {dateLabel}
              {current.isClosed && <span className="led-closed">{t('closed_label')}</span>}
            </p>
            <p className="led-note">{idx + 1} / {days.length}</p>
          </div>
          <button type="button" aria-label={t('newer_day')} disabled={idx <= 0} onClick={() => openDay(idx - 1)}>›</button>
        </div>
      )}
      {current && (
        <DayCard key={current.id} day={current} t={t} dateLabel={dateLabel}
          activeType={inDept ? dept : null} onOpen={openDept} onClose={closeDept} />
      )}
    </main>
  );
};

// ── Field and heading styling ────────────────────────────────────────────────
// Deliberately the same visual language as the banquet event form
// (AdminEventsPage): gold field labels, gold uppercase section headings closed
// by a fading rule, and inputs given a gold-tinted border so every field reads
// as a field on this dark background rather than melting into the card.
const GOLD = 'var(--adm-accent)';

const fieldLabelStyle: React.CSSProperties = {
  display: 'grid', gap: 6,
  fontSize: 12.5, fontWeight: 600, letterSpacing: '0.02em',
  color: GOLD,
};

// The highlight itself, separated from the row height so multi-line textareas
// can take the surface without being forced to 38px.
const fieldSurface: React.CSSProperties = {
  background: 'rgba(var(--adm-bg-rgb),0.78)',
  borderColor: 'rgba(var(--adm-accent-rgb),0.3)',
};

const ROW_H = 44;
const rowInput: React.CSSProperties = { ...fieldSurface, height: ROW_H };

// Section heading: gold, uppercase, with the same fading rule as the banquet
// form's GroupHeading, plus the section's own total on the right.
// Column headers for the repeated line rows. The rows use placeholders, which
// disappear as soon as a value is typed — these keep the columns named.
const colHeader: React.CSSProperties = {
  fontSize: 10.5, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase',
  color: 'rgba(var(--adm-accent-rgb),0.75)',
};

// Column widths mirror the row inputs below them exactly, so the labels sit
// over the fields they name. The trailing spacer stands in for the row's
// delete / add button.
const HallHeader = ({ t }: { t: TFn }) =>
  (useLedgerHalls().many ? <span className="led-hall" style={colHeader}>{t('ledger_hall')}</span> : null);

const LineHeader = ({ t, nameLabel, showUsd }: { t: TFn; nameLabel: string; showUsd: boolean }) => (
  <div className="led-cols">
    <span className="led-name" style={colHeader}>{nameLabel}</span>
    <span className="led-sum-in" style={colHeader}>{t('amount')}</span>
    {showUsd && <span className="led-usd-in" style={colHeader}>{t('amount_usd')}</span>}
    <HallHeader t={t} />
    <span className="led-act" />
  </div>
);

const UsdField = ({ value, onCommit, t, label }: {
  value: number; onCommit: (usdCents: number) => void; t: TFn; label?: string;
}) => {
  const [text, setText] = useState(value ? usdInputValue(value) : '');
  useEffect(() => { setText(value ? usdInputValue(value) : ''); }, [value]);
  const commit = () => {
    // An emptied field means nothing in dollars — zero, not "leave it be" —
    // because that is the only way to take a dollar amount back off a line.
    const next = text.trim() === '' ? 0 : parseUsdToCents(text);
    if (next === null) { setText(value ? usdInputValue(value) : ''); return; }
    if (clampUsd(next) !== value) onCommit(clampUsd(next));
  };
  const field = (
    <input inputMode="decimal" value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
      placeholder={t('amount_usd_placeholder')}
      aria-label={t('amount_usd')}
      className="adm-input led-usd-in" style={rowInput} />
  );
  return label ? <label className="led-usd-in" style={fieldLabelStyle}>{label}{field}</label> : field;
};

/**
 * The dollar column's switch.
 *
 * One component, shown in BOTH views — the department overview and an open
 * department — because the column covers the whole day and the place a price is
 * typed is inside a department. Rendered only there at first, which left the
 * fields unreachable from the screen that has the price fields on it.
 *
 * `locked` is "this day already holds a dollar figure": the column is then on
 * and the switch says why it cannot be turned off.
 */
const UsdSwitch = ({ t, on, locked, onChange }: {
  t: TFn; on: boolean; locked: boolean; onChange: (next: boolean) => void;
}) => (
  <label style={{
    display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto',
    cursor: locked ? 'default' : 'pointer', fontSize: 13, color: 'rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0)))',
  }}
    title={locked ? t('usd_column_locked') : undefined}>
    <input type="checkbox" checked={on} disabled={locked}
      onChange={(e) => onChange(e.target.checked)}
      style={{ width: 18, height: 18, accentColor: 'var(--adm-accent)', cursor: locked ? 'default' : 'pointer' }} />
    {t('usd_column')}
  </label>
);

const ProductHeader = ({ t, showUsd }: { t: TFn; showUsd: boolean }) => (
  <div className="led-cols">
    <span className="led-name" style={colHeader}>{t('product_name')}</span>
    <span className="led-qty" style={colHeader}>{t('quantity')}</span>
    <span className="led-unit" style={colHeader}>{t('unit_label')}</span>
    <span className="led-sum-in" style={colHeader}>{t('amount')}</span>
    {showUsd && <span className="led-usd-in" style={colHeader}>{t('amount_usd')}</span>}
    <HallHeader t={t} />
    <span className="led-act" />
  </div>
);

const BlockHeading = ({ title, total }: { title: string; total: string }) => (
  <div className="led-block-head">
    <h4>{title}</h4>
    <span aria-hidden />
    <strong>{total}</strong>
  </div>
);

/**
 * One side of a department: the money that came in, or the money that went out.
 * Each has its own colour, sign and total, and every field of that side is inside
 * its frame, so an amount cannot be typed on the wrong side of the books.
 */
const Side = ({ tone, title, total, children }: {
  tone: 'income' | 'expense'; title: string; total: string; children: React.ReactNode;
}) => (
  <section className={`led-side is-${tone}`} aria-label={title}>
    <header>
      <span aria-hidden>{tone === 'income' ? '+' : '−'}</span>
      <h3>{title}</h3>
      <strong>{total}</strong>
    </header>
    <div>{children}</div>
  </section>
);

/** Income, expenses and what is left, side by side. */
const Totals = ({ income, spent, t }: { income: Money; spent: Money; t: TFn }) => {
  // A balance can be in profit in one currency and at a loss in the other, so the
  // colour follows whichever side is negative, and the two are never one number.
  const remaining = subtractMoney(income, spent);
  return (
    <div className="led-totals">
      <p className="is-income"><span>{t('led_income')}</span><strong>{formatMoney(income)}</strong></p>
      <p className="is-expense"><span>{t('led_expenses')}</span><strong>{formatMoney(spent)}</strong></p>
      <p className={remaining.sum < 0 || remaining.usdCents < 0 ? 'is-loss' : 'is-left'}>
        <span>{t('remaining')}</span><strong>{formatMoney(remaining)}</strong>
      </p>
    </div>
  );
};

const DayCard = ({ day, t, dateLabel, activeType, onOpen, onClose }: {
  day: ExpenseDay; t: TFn; dateLabel: string;
  activeType: string | null; onOpen: (type: DayEventType) => void; onClose: () => void;
}) => {
  const queryClient = useQueryClient();
  const { locale } = useAdminStore();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  // Per-event PDF export: pick the departments to include, download just those.
  const [selectedEvents, setSelectedEvents] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  // The ticks on the departments are shown only while a PDF is being put together.
  const [picking, setPicking] = useState(false);
  const toggleEvent = (id: string) =>
    setSelectedEvents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const downloadEvents = async () => {
    if (selectedEvents.size === 0) return;
    setExporting(true);
    try {
      const blob = await expenseService.downloadEventsPdf(day.id, [...selectedEvents], locale);
      saveBlob(blob, `${day.date}.pdf`);
      setPicking(false);
    } catch {
      window.alert(t('download_failed'));
    } finally {
      setExporting(false);
    }
  };

  const updateDay = useMutation({
    mutationFn: (patch: { report?: string | null }) => expenseService.updateDay(day.id, patch),
    onSuccess: invalidate,
  });
  const removeDay = useMutation({
    mutationFn: () => expenseService.removeDay(day.id),
    onSuccess: invalidate,
    // Refused for a day with bookings, which the ledger cannot delete.
    onError: (error: unknown) => {
      const status = (error as { response?: { status?: number } })?.response?.status;
      window.alert(t(status === 409 ? 'ledger_day_has_bookings' : 'something_went_wrong'));
    },
  });

  const [report, setReport] = useState(day.report ?? '');
  useEffect(() => { setReport(day.report ?? ''); }, [day.report]);

  const { many: manyHalls } = useLedgerHalls();
  const events = sortedEvents(day);
  const activeEvent = events.find((e) => e.type === activeType) ?? null;

  // The dollar column: the manager's own switch, forced on by any dollar
  // figure already recorded anywhere in this day.
  const dayHasUsd = anyUsd([dayRevenue(day), daySpent(day), sumMoney(day.extras)]);
  const [usdPref, setUsdPref] = useState(readUsdPref);
  const showUsd = usdPref || dayHasUsd;
  const toggleUsd = (on: boolean) => { setUsdPref(on); writeUsdPref(on); };

  // A department is a page of its own: a big way back, where you are, its three
  // figures, then everything that came in and everything that went out.
  if (activeEvent) {
    const spent = eventSpent(activeEvent);
    return (
      <div className="led-dept">
        <div className="led-dept-head">
          <button type="button" className="led-back" onClick={onClose}><span aria-hidden>←</span> {t('back')}</button>
          <div>
            <h2>{t(EVENT_LABEL_KEY[activeEvent.type])}</h2>
            <p>{dateLabel}</p>
          </div>
          {/* The switch rides along into the department, because this is the
              screen with the price fields on it. */}
          <UsdSwitch t={t} on={showUsd} locked={dayHasUsd} onChange={toggleUsd} />
        </div>
        <Totals income={eventRevenue(activeEvent)} spent={spent} t={t} />
        <EventPanel event={activeEvent} t={t} onChanged={invalidate} showUsd={showUsd} spent={spent} />
        <button type="button" className="led-back is-foot" onClick={onClose}><span aria-hidden>←</span> {t('back')}</button>
      </div>
    );
  }

  return (
    <section className="led-day tablet-fade-up">
      <Totals income={dayRevenue(day)} spent={daySpent(day)} t={t} />

      <div className="led-cards">
        {events.map((ev) => {
          const income = eventRevenue(ev);
          const spent = eventSpent(ev);
          const checked = selectedEvents.has(ev.id);
          return (
            <button key={ev.id} type="button" className={`led-card${picking && checked ? ' is-picked' : ''}`}
              aria-pressed={picking ? checked : undefined}
              onClick={() => (picking ? toggleEvent(ev.id) : onOpen(ev.type))}>
              <span className="led-card-top">
                <strong>{t(EVENT_LABEL_KEY[ev.type])}</strong>
                <span aria-hidden className={picking ? 'led-tick' : 'led-go'}>{picking ? (checked ? '✓' : '') : '›'}</span>
              </span>
              <span className="led-card-row is-income"><span>{t('led_income')}</span><b>{formatMoney(income)}</b></span>
              <span className="led-card-row is-expense"><span>{t('led_expenses')}</span><b>{formatMoney(spent)}</b></span>
              {/* Filled in on a day nobody booked: money that was never spent. */}
              {!!ev.defaultsAt && !isUnfilled(ev) && !isSomething(income) && !ev.bookings?.length && (
                <span className="led-card-warn">{t('def_no_booking')}</span>
              )}
              {!!ev.bookings?.length && (
                <span className="led-card-note">
                  {t('led_bookings', { count: ev.bookings.length })}
                  {manyHalls && ` · ${t('ledger_hall_booked', {
                    halls: [...new Set(ev.bookings.map((one) => one.hallName ?? t('ledger_hall_none')))].join(', '),
                  })}`}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="led-tools">
        {!picking
          ? <button type="button" className="adm-btn-ghost" onClick={() => { setSelectedEvents(new Set()); setPicking(true); }}>⬇ {t('download_pdf')}</button>
          : (
            <>
              <span className="led-note">{t('led_pick_departments')}</span>
              <button type="button" className="adm-btn-primary" onClick={downloadEvents} disabled={selectedEvents.size === 0 || exporting}>
                {exporting ? t('loading') : `⬇ ${t('download_selected')}${selectedEvents.size ? ` (${selectedEvents.size})` : ''}`}
              </button>
              <button type="button" className="adm-btn-ghost" onClick={() => setPicking(false)}>{t('cancel')}</button>
            </>
          )}
        {/* One switch for the whole day rather than one per section. Disabled
            while the day already holds a dollar figure: turning it off would hide it. */}
        <UsdSwitch t={t} on={showUsd} locked={dayHasUsd} onChange={toggleUsd} />
      </div>

      <label className="adm-card led-report">
        <span>{t('day_report')}</span>
        <textarea className="adm-input" rows={3} value={report}
          onChange={(e) => setReport(e.target.value)}
          onBlur={() => { if ((day.report ?? '') !== report) updateDay.mutate({ report: report || null }); }}
          placeholder={t('day_report_placeholder')}
          style={{ ...fieldSurface, resize: 'vertical', minHeight: 70, lineHeight: 1.5 }} />
      </label>

      <button type="button" className="adm-btn-danger led-delete" disabled={removeDay.isPending}
        onClick={() => { if (window.confirm(t('delete_day_confirm'))) removeDay.mutate(); }}>
        {t('led_delete_day')}
      </button>
    </section>
  );
};

const Block = ({ title, total, children }: { title: string; total: string; children: React.ReactNode }) => (
  <div className="led-block">
    <BlockHeading title={title} total={total} />
    {children}
  </div>
);

// One department's booking, four expense blocks (products / salaries /
// additionals / services), the manual total override and notes.
const EventPanel = ({ event, t, onChanged, showUsd, spent }: {
  event: DayEvent; t: TFn; onChanged: () => void; showUsd: boolean; spent: Money;
}) => {
  const productsTotal = sumMoney(event.products);
  const salariesTotal = sumMoney(event.salaries);
  const additionalsTotal = sumMoney(event.additionals);
  const servicesTotal = sumMoney(event.services);

  const updateEvent = useMutation({
    mutationFn: (patch: Partial<{
      bookingName: string | null; guestCount: number; pricePerGuestSum: number;
      pricePerGuestUsdCents: number; report: string | null;
      manualGuestsSum: number | null; manualGuestsUsdCents: number | null; hall: string | null;
    }>) => expenseService.updateEvent(event.id, patch),
    onSuccess: onChanged,
  });

  const [bookingName, setBookingName] = useState(event.bookingName ?? '');
  const [guests, setGuests] = useState(event.guestCount ? String(event.guestCount) : '');
  const [price, setPrice] = useState(event.pricePerGuestSum ? groupDigits(String(event.pricePerGuestSum)) : '');
  const [note, setNote] = useState(event.report ?? '');
  useEffect(() => { setBookingName(event.bookingName ?? ''); }, [event.bookingName]);
  useEffect(() => { setGuests(event.guestCount ? String(event.guestCount) : ''); }, [event.guestCount]);
  useEffect(() => { setPrice(event.pricePerGuestSum ? groupDigits(String(event.pricePerGuestSum)) : ''); }, [event.pricePerGuestSum]);
  useEffect(() => { setNote(event.report ?? ''); }, [event.report]);

  // Guests who came without a booking are typed in below the bookings, and the
  // fields stay folded until somebody has such guests to enter.
  const bookings = event.bookings ?? [];
  const { many: manyHalls } = useLedgerHalls();
  const [walkInOpen, setWalkInOpen] = useState(false);
  const showWalkIn = bookings.length === 0 || walkInOpen
    || event.guestCount > 0 || event.pricePerGuestSum > 0 || !!event.bookingName;

  return (
    <>
      <Side tone="income" title={t('led_income')} total={formatMoney(eventRevenue(event))}>
      {/* The bookings with their invoices, then guests × price per guest for
          anybody without one. Every field carries its own gold label rather than
          a placeholder that disappears the moment something is typed. */}
      <Block title={t('booking')} total={formatMoney(guestsRevenue(event))}>
        {bookings.length > 0 && (
          <div className="led-books">
            {bookings.map((one) => <BookingRow key={one.id} booking={one} t={t} onChanged={onChanged} />)}
            <p className="led-note">{t('ledger_from_invoice')}</p>
            {!showWalkIn && (
              <button type="button" className="adm-btn-ghost led-walkin" onClick={() => setWalkInOpen(true)}>
                + {t('ledger_walk_in')}
              </button>
            )}
            {showWalkIn && <p className="led-sub">{t('ledger_walk_in')}</p>}
          </div>
        )}
        {showWalkIn && <div className="led-row is-walkin">
          <label className="led-name" style={fieldLabelStyle}>
            {t('booking_name')}
            <input className="adm-input" value={bookingName} onChange={(e) => setBookingName(e.target.value)}
              onBlur={() => { const v = bookingName.trim(); if (v !== (event.bookingName ?? '')) updateEvent.mutate({ bookingName: v || null }); }}
              style={rowInput} />
          </label>
          <label className="led-guests" style={fieldLabelStyle}>
            {t('guest_count')}
            <input className="adm-input" inputMode="numeric" value={guests} onChange={(e) => setGuests(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={() => { const n = Number(guests) || 0; if (n !== event.guestCount) updateEvent.mutate({ guestCount: n }); }}
              style={{ ...rowInput, textAlign: 'right' }} />
          </label>
          <span aria-hidden className="led-times">×</span>
          <label className="led-sum-in" style={fieldLabelStyle}>
            {t('price_per_guest')}
            <input className="adm-input" inputMode="numeric" value={price} onChange={(e) => setPrice(groupDigits(e.target.value))}
              onBlur={() => { const c = parseWholeSum(price); if (c !== null && clampSum(c) !== event.pricePerGuestSum) updateEvent.mutate({ pricePerGuestSum: clampSum(c) }); }}
              style={{ ...rowInput, textAlign: 'right' }} />
          </label>
          {/* The per-guest price in dollars. Multiplied by the same guest count
              as the so'm price — one booking, two prices, two revenue figures. */}
          {showUsd && (
            <UsdField t={t} label={t('price_per_guest_usd')} value={event.pricePerGuestUsdCents ?? 0}
              onCommit={(usd) => updateEvent.mutate({ pricePerGuestUsdCents: usd })} />
          )}
          {manyHalls && (
            <label className="led-hall" style={fieldLabelStyle}>
              {t('ledger_hall')}
              <HallPicker value={event.hall} auto={event.autoHall} t={t} width="100%" height={ROW_H} onChange={(hall) => updateEvent.mutate({ hall })} />
            </label>
          )}
        </div>}
        {/* With bookings the total is changed on a booking, not over all of them:
            a figure typed here would hide the invoices again. */}
        {bookings.length > 0
          ? <BookedTotals event={event} t={t} showUsd={showUsd}
              onUseBookings={() => updateEvent.mutate({ manualGuestsSum: null })}
              onSaveUsd={(v) => updateEvent.mutate({ manualGuestsUsdCents: v })} />
          : <ManualGuestsField event={event} t={t} showUsd={showUsd}
              onSave={(v) => updateEvent.mutate({ manualGuestsSum: v })}
              onSaveUsd={(v) => updateEvent.mutate({ manualGuestsUsdCents: v })} />}
      </Block>

      {/* The "Additional Services" product (performers, hosts, invitations…).
          These are SOLD, so they are revenue: this total is added to the guest
          revenue above to make the department total, never counted against it.
          Placed directly after the booking so it is filled in first, before any
          of the spending sections. */}
      <Block title={t('services_revenue')} total={formatMoney(servicesTotal)}>
        <div className="led-lines">
          <LineHeader t={t} nameLabel={t('service_name')} showUsd={showUsd} />
          {event.services.map((s) => (
            <LineRow key={s.id} line={s} placeholder={t('service_name')} t={t} showUsd={showUsd} auto={event.autoHall}
              onUpdate={(patch) => expenseService.updateService(s.id, patch)}
              onRemove={() => expenseService.removeService(s.id)} onChanged={onChanged} />
          ))}
          <AddLineRow placeholder={t('service_name')} t={t} showUsd={showUsd} auto={event.autoHall}
            onAdd={(payload) => expenseService.addService(event.id, payload)} onAdded={onChanged} />
        </div>
      </Block>

      </Side>

      <Side tone="expense" title={t('led_expenses')} total={formatMoney(spent)}>
      <DefaultActions event={event} department={t(EVENT_LABEL_KEY[event.type])} spentText={formatMoney(spent)} t={t} onChanged={onChanged} />
      {manyHalls && <p className="led-note">{t('ledger_hall_hint')}</p>}
      <Block title={t('product_expenses')} total={formatMoney(productsTotal)}>
        <div className="led-lines">
          <ProductHeader t={t} showUsd={showUsd} />
          {event.products.map((p) => <ProductRow key={p.id} product={p} t={t} onChanged={onChanged} showUsd={showUsd} auto={event.autoHall} />)}
          <AddProductRow eventId={event.id} t={t} onAdded={onChanged} showUsd={showUsd} auto={event.autoHall} />
        </div>
      </Block>

      <Block title={t('employee_salaries')} total={formatMoney(salariesTotal)}>
        <div className="led-lines">
          <LineHeader t={t} nameLabel={t('employee_name')} showUsd={showUsd} />
          {event.salaries.map((s) => (
            <LineRow key={s.id} line={s} placeholder={t('employee_name')} t={t} showUsd={showUsd} auto={event.autoHall}
              onUpdate={(patch) => expenseService.updateSalary(s.id, patch)}
              onRemove={() => expenseService.removeSalary(s.id)} onChanged={onChanged} />
          ))}
          <AddLineRow placeholder={t('employee_name')} t={t} showUsd={showUsd} auto={event.autoHall}
            onAdd={(payload) => expenseService.addSalary(event.id, payload)} onAdded={onChanged} />
        </div>
      </Block>

      <Block title={t('additional_expenses')} total={formatMoney(additionalsTotal)}>
        <div className="led-lines">
          <LineHeader t={t} nameLabel={t('note')} showUsd={showUsd} />
          {event.additionals.map((a) => (
            <LineRow key={a.id} line={a} placeholder={t('note')} t={t} showUsd={showUsd} auto={event.autoHall}
              onUpdate={(patch) => expenseService.updateAdditional(a.id, patch)}
              onRemove={() => expenseService.removeAdditional(a.id)} onChanged={onChanged} />
          ))}
          <AddLineRow placeholder={t('note')} t={t} showUsd={showUsd} auto={event.autoHall}
            onAdd={(payload) => expenseService.addAdditional(event.id, payload)} onAdded={onChanged} />
        </div>
      </Block>

      </Side>

      {/* Per-event notes (separate from the day report). */}
      <label className="adm-card led-report">
        <span>{t('event_notes')}</span>
        <textarea className="adm-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)}
          onBlur={() => { if ((event.report ?? '') !== note) updateEvent.mutate({ report: note || null }); }}
          placeholder={t('event_notes_placeholder')} style={{ ...fieldSurface, resize: 'vertical', minHeight: 56, lineHeight: 1.5 }} />
      </label>
    </>
  );
};

/** 24-hour local time, as on every other page that lists bookings. */
const clock = (iso: string) => {
  const at = new Date(iso);
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
};

/**
 * One booking with its invoice. "Change the total" changes that invoice, by the
 * same rules and into the same history as on the Invoices page.
 */
const BookingRow = ({ booking, t, onChanged }: { booking: LedgerBooking; t: TFn; onChanged: () => void }) => {
  const [open, setOpen] = useState(false);
  const closed = booking.status === 'COMPLETED';
  const { many: manyHalls } = useLedgerHalls();
  const typeKey = EVENT_TYPE_KEY[booking.eventType ?? ''];
  return (
    <div className="led-book">
      <div className="led-book-top">
        <div className="led-book-who">
          <strong><span>#{booking.eventNumber}</span> {booking.customerName.trim() || '—'}</strong>
          <small>
            {clock(booking.eventDate)} · {t('ledger_guests', { count: booking.guestCount })}
            {booking.section === 'SMALL_BANQUET' && ` · ${t('rep_section_small')}`}
          </small>
          {/* What the event IS and where: the department above only says when. */}
          <div className="led-tags">
            {typeKey && <span className="led-tag">{t(typeKey)}</span>}
            {manyHalls && (
              <span className={`led-tag is-hall${booking.hallId ? '' : ' is-missing'}`}>
                📍 {booking.hallName ?? t('ledger_hall_none')}
              </span>
            )}
          </div>
        </div>
        <div className="led-book-money">
          <strong>{formatSum(booking.totalCents)}</strong>
          {booking.outstandingCents > 0
            ? <small>{t('rep_outstanding')}: {formatSum(booking.outstandingCents)}</small>
            : booking.totalCents > 0 && <small>{t('ledger_paid')}</small>}
        </div>
        <Link className="adm-btn-ghost" to={`/bills?bill=${booking.id}`}>{t('led_open_bill')}</Link>
        {closed
          ? <span className="led-book-closed">{t('ledger_invoice_closed')}</span>
          : (
            <button type="button" className="adm-btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
              ± {t('inv_adjust')}
            </button>
          )}
      </div>
      {open && !closed && (
        <AdjustTotal t={t} totalCents={booking.totalCents} paidCents={booking.paidCents}
          save={(amountCents, comment) => expenseService.adjustBooking(booking.id, amountCents, comment)}
          onSaved={() => { setOpen(false); onChanged(); }} onClose={() => setOpen(false)} />
      )}
    </div>
  );
};

/**
 * Under the bookings: a total typed by hand that still replaces them, if there
 * is one, and the dollars taken that evening (an invoice has none).
 */
const BookedTotals = ({ event, t, showUsd, onUseBookings, onSaveUsd }: {
  event: DayEvent; t: TFn; showUsd: boolean; onUseBookings: () => void; onSaveUsd: (value: number) => void;
}) => (
  <>
    {event.manualGuestsSum != null && (
      <div className="led-typed" role="status">
        <p>{t('ledger_typed_total', {
          typed: formatMoney(money(event.manualGuestsSum, 0)), bookings: formatMoney(money(computedGuests(event).sum, 0)),
        })}</p>
        <button type="button" className="adm-btn-primary" onClick={onUseBookings}>{t('ledger_use_bookings')}</button>
      </div>
    )}
    {showUsd && (
      <div style={{ marginTop: 12 }}>
        <UsdField t={t} label={t('ledger_usd_taken')} value={guestsRevenue(event).usdCents} onCommit={onSaveUsd} />
      </div>
    )}
  </>
);

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const LEDGER_CSS = `
  .led-books { display: grid; gap: 8px; margin-bottom: 4px; }
  .led-book { padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(var(--adm-accent-rgb), 0.3); background: rgba(var(--adm-bg-rgb), 0.55); }
  .led-book-top { display: flex; align-items: center; gap: 8px 16px; flex-wrap: wrap; }
  .led-book-who { flex: 1 1 180px; min-width: 0; }
  .led-book strong { display: block; font-size: 15px; color: var(--lx-f8fafc, #f8fafc); overflow-wrap: anywhere; }
  .led-book-who strong span { color: var(--adm-accent); }
  .led-book small { display: block; margin-top: 2px; font-size: 12.5px; color: rgba(var(--lx-s, 226,232,240), calc(0.7 + var(--lx-boost, 0))); }
  .led { max-width: 1000px; margin: 0 auto; padding: 24px 20px 60px; position: relative; z-index: 1; }
  .led button { font-family: inherit; }
  .led .adm-btn-primary, .led .adm-btn-ghost, .led .adm-btn-danger { min-height: 44px; font-size: 14px; }
  .led a.adm-btn-ghost { display: inline-flex; align-items: center; text-decoration: none; }
  .led-link { display: inline-flex; align-items: center; min-height: 44px; font-size: 14px; font-weight: 700; color: var(--adm-accent); text-underline-offset: 3px; }
  .led-note .led-link { min-height: 0; font-size: inherit; }
  .led-add { display: flex; align-items: center; gap: 12px 20px; flex-wrap: wrap; padding: 14px; margin-bottom: 18px; }
  .led-add-date { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .led-add-date label { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--adm-accent); }
  .led-add-date input { width: 170px; height: 44px; }
  .led-add > .led-link { margin-left: auto; }

  .led-days { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; text-align: center; }
  .led-days > div { flex: 1; min-width: 0; }
  .led-days > button { flex-shrink: 0; width: 56px; height: 56px; border-radius: 14px; cursor: pointer; font-size: 28px; line-height: 1;
    color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.12); border: 1px solid rgba(var(--adm-accent-rgb), 0.45); }
  .led-days > button:disabled { opacity: 0.3; cursor: default; }
  .led-date { margin: 0; font-size: 20px; font-weight: 800; color: var(--lx-f8fafc, #f8fafc); }
  .led-date::first-letter { text-transform: uppercase; }
  .led-closed { margin-left: 10px; font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 6px; vertical-align: middle;
    color: var(--lx-94a3b8, #94a3b8); background: rgba(var(--lx-m, 148,163,184), 0.18); }

  .led-day, .led-dept { display: grid; gap: 18px; grid-template-columns: minmax(0, 1fr); }
  .led-totals { display: grid; gap: 10px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .led-totals p { margin: 0; padding: 14px 16px; border-radius: 14px; display: grid; gap: 4px; background: rgba(var(--adm-bg-rgb), 0.6);
    border: 1px solid rgba(var(--lx-w, 255,255,255), 0.1); border-top: 3px solid currentColor; }
  .led-totals span { font-size: 13px; font-weight: 600; color: rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0))); }
  .led-totals strong { font-size: 20px; line-height: 1.25; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .led-totals .is-income, .led-totals .is-left { color: var(--lx-4ade80, #4ade80); }
  .led-totals .is-expense { color: var(--lx-fbbf24, #fbbf24); }
  .led-totals .is-loss { color: var(--lx-f87171, #f87171); }

  .led-cards { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); }
  .led-card { display: grid; gap: 8px; align-content: start; padding: 16px; border-radius: 16px; cursor: pointer; text-align: left; color: var(--lx-e2e8f0, #e2e8f0);
    background: linear-gradient(160deg, rgba(var(--adm-accent-rgb), 0.12), rgba(var(--lx-w, 255,255,255), 0.03)); border: 1px solid rgba(var(--adm-accent-rgb), 0.35); }
  .led-card:hover, .led-card.is-picked { border-color: var(--adm-accent); }
  .led-card-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 30px; margin-bottom: 4px; }
  .led-card-top strong { font-size: 17px; color: var(--lx-f8fafc, #f8fafc); }
  .led-go { font-size: 24px; line-height: 1; color: var(--adm-accent); }
  .led-tick { width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center; flex-shrink: 0; font-weight: 800;
    color: var(--adm-accent); border: 2px solid var(--adm-accent); }
  .led-card-row { display: flex; justify-content: space-between; gap: 10px; font-size: 13.5px; }
  .led-card-row b { text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .led-card-row.is-income b { color: var(--lx-4ade80, #4ade80); }
  .led-card-row.is-expense b { color: var(--lx-fbbf24, #fbbf24); }
  .led-card-note { font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; color: rgba(var(--lx-s, 226,232,240), calc(0.8 + var(--lx-boost, 0))); }
  .led-card-warn { font-size: 13px; line-height: 1.45; padding: 8px 10px; border-radius: 9px; color: var(--lx-fbbf24, #fbbf24);
    background: rgba(251,191,36,0.08); border: 1px dashed rgba(251,191,36,0.55); }
  .led-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .led-report { display: grid; gap: 8px; padding: 16px; }
  .led-report > span { font-size: 14px; font-weight: 700; color: var(--adm-accent); }
  .led-delete { justify-self: start; }

  .led-dept-head { display: flex; align-items: center; gap: 12px 18px; flex-wrap: wrap; }
  .led-dept-head > div { min-width: 0; }
  .led-dept-head h2 { margin: 0; font-size: 22px; line-height: 1.2; color: var(--lx-f8fafc, #f8fafc); }
  .led-dept-head p { margin: 3px 0 0; font-size: 14px; color: rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0))); }
  .led-dept-head p::first-letter { text-transform: uppercase; }
  .led-back { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 52px; padding: 0 24px; border-radius: 14px; cursor: pointer;
    font-size: 17px; font-weight: 800; color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.14); border: 2px solid var(--adm-accent); }
  .led-back:hover { background: rgba(var(--adm-accent-rgb), 0.24); }
  .led-back.is-foot { justify-self: start; }

  .led-side { --side: 74,222,128; border-radius: 18px; overflow: hidden; border: 1px solid rgba(var(--side), 0.4); background: rgba(var(--adm-bg-rgb), 0.55); }
  .led-side.is-expense { --side: 251,191,36; }
  .led-side > header { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px 18px; background: rgba(var(--side), 0.13); border-bottom: 1px solid rgba(var(--side), 0.35); }
  .led-side > header > span { width: 30px; height: 30px; flex-shrink: 0; display: grid; place-items: center; border-radius: 50%; font-size: 20px; font-weight: 800; line-height: 1;
    color: #0b1220; background: rgb(var(--side)); }
  .led-side > header h3 { margin: 0; font-size: 19px; color: var(--lx-f8fafc, #f8fafc); }
  .led-side > header strong { margin-left: auto; font-size: 19px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .led-side.is-income > header strong { color: var(--lx-4ade80, #4ade80); }
  .led-side.is-expense > header strong { color: var(--lx-fbbf24, #fbbf24); }
  .led-side > div { display: grid; gap: 24px; grid-template-columns: minmax(0, 1fr); padding: 18px; }
  .led-block-head { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
  .led-block-head h4 { margin: 0; font-size: 15px; font-weight: 700; color: var(--lx-f8fafc, #f8fafc); }
  .led-block-head span { flex: 1; height: 1px; background: rgba(var(--side), 0.25); }
  .led-block-head strong { font-size: 14.5px; font-variant-numeric: tabular-nums; color: var(--lx-e2e8f0, #e2e8f0); }

  .led-def { display: grid; gap: 8px; }
  .led-def-acts { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .led-said { margin: 0; font-size: 14px; font-weight: 600; color: var(--lx-4ade80, #4ade80); }
  .led-said.is-bad { color: var(--lx-fca5a5, #fca5a5); }

  .led-lines { display: grid; gap: 8px; }
  .led-cols, .led-row { display: flex; gap: 8px; align-items: center; }
  .led-row.is-walkin { align-items: flex-end; flex-wrap: wrap; }
  .led-name { flex: 1 1 160px; min-width: 0; }
  .led-qty { flex: 0 0 76px; width: 76px; min-width: 0; }
  .led-unit { flex: 0 0 76px; width: 76px; min-width: 0; }
  .led-sum-in { flex: 0 0 150px; width: 150px; min-width: 0; text-align: right; }
  .led-usd-in { flex: 0 0 108px; width: 108px; min-width: 0; text-align: right; }
  .led-guests { flex: 0 0 110px; min-width: 0; }
  label.led-sum-in, label.led-usd-in { text-align: left; }
  label.led-usd-in > input { width: 100%; }
  .led-hall { flex: 0 0 168px; width: 168px; min-width: 0; }
  .led-hall:empty { display: none; }
  .led-times { padding-bottom: 12px; }
  .led-act { flex: 0 0 44px; width: 44px; }
  .led-remove, .led-plus { height: 44px; border-radius: 11px; cursor: pointer; font-size: 22px; line-height: 1; padding: 0; }
  .led-remove { color: var(--lx-f87171, #f87171); background: rgba(248,113,113,0.08); border: 1px solid rgba(248,113,113,0.35); }
  .led-plus { color: #0b1220; background: rgb(var(--side)); border: 0; font-weight: 800; }
  .led-plus:disabled { opacity: 0.35; cursor: default; }
  .led-row.is-new .adm-input { border-style: dashed; }
  @media (max-width: 860px) {
    /* A row takes several lines here, so the column names line up with nothing. */
    .led-cols { display: none; }
    .led-row { flex-wrap: wrap; padding-bottom: 14px; border-bottom: 1px solid rgba(var(--lx-w, 255,255,255), 0.1); }
    .led-row:last-child { border-bottom: 0; padding-bottom: 0; }
    .led-row .led-name { flex: 1 1 100%; }
    .led-row .led-sum-in { flex: 1 1 130px; }
    .led-row .led-usd-in, .led-row .led-hall { flex: 1 1 96px; }
    .led-times { display: none; }
  }
  @media (max-width: 560px) {
    .led { padding: 16px 12px 48px; }
    .led-add, .led-add-date { gap: 10px; }
    .led-add > *, .led-add-date > * { flex: 1 1 100%; }
    .led-add-date label { justify-content: space-between; }
    .led-add > .led-link { margin-left: 0; }
    .led-date { font-size: 17px; }
    .led-totals { gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .led-totals p { padding: 11px 12px; }
    .led-totals p:last-child { grid-column: 1 / -1; }
    .led-totals strong { font-size: 17px; }
    .led-back { flex: 1 1 100%; justify-self: stretch !important; }
    .led-side > header { padding: 12px 14px; }
    .led-side > div { padding: 14px; }
    .led-side > header h3, .led-side > header strong { font-size: 17px; }
    .led-def-acts > button, .led-tools > button { flex: 1 1 100%; }
  }
  .led-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
  .led-tag { padding: 3px 10px; border-radius: 999px; font-size: 12.5px; font-weight: 700; overflow-wrap: anywhere;
    color: var(--adm-accent); border: 1px solid rgba(var(--adm-accent-rgb), 0.45); background: rgba(var(--adm-accent-rgb), 0.12); }
  .led-tag.is-hall { color: var(--lx-e2e8f0, #e2e8f0); border-color: rgba(var(--lx-s, 226,232,240), 0.3); background: rgba(var(--lx-w, 255,255,255), 0.05); }
  .led-tag.is-missing { color: var(--lx-fbbf24, #fbbf24); border-style: dashed; border-color: rgba(251,191,36,0.6); }
  .led-book-money { text-align: right; }
  .led-book-money strong { font-size: 16px; white-space: nowrap; }
  .led-book-closed { font-size: 12.5px; font-weight: 700; color: var(--lx-60a5fa, #60a5fa); }
  .led-note { margin: 0; font-size: 13px; line-height: 1.45; color: rgba(var(--lx-s, 226,232,240), calc(0.65 + var(--lx-boost, 0))); }
  .led-sub { margin: 8px 0 0; font-size: 12.5px; font-weight: 700; color: var(--adm-accent); }
  .led-walkin { justify-self: start; min-height: 40px; font-size: 13px; }
  .led-typed { display: flex; gap: 10px 14px; align-items: center; flex-wrap: wrap; margin-top: 12px; padding: 12px 14px; border-radius: 12px;
    border: 1px solid rgba(251,191,36,0.45); background: rgba(251,191,36,0.08); }
  .led-typed p { flex: 1 1 260px; margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--lx-e2e8f0, #e2e8f0); }
  @media (max-width: 560px) {
    .led-book-money { flex: 1 1 100%; text-align: left; }
    .led-book-top .adm-btn-ghost { flex: 1 1 auto; justify-content: center; }
    .led-typed .adm-btn-primary { flex: 1 1 100%; }
  }
`;

// Manual override of the department's revenue for all guests, mirroring the
// manual total on the tablet Summary page: a checkbox that reveals an amount
// field. It replaces guests × price per guest only — additional services are
// added on top either way, so ticking this never hides them.
const ManualGuestsField = ({ event, t, onSave, onSaveUsd, showUsd }: {
  event: DayEvent; t: TFn;
  onSave: (value: number | null) => void;
  onSaveUsd: (value: number | null) => void;
  showUsd: boolean;
}) => {
  const computed = computedGuests(event);
  // ONE switch for both currencies — "I am typing this department's guest
  // revenue myself" is one decision — but a figure each, because each currency
  // falls back to its own multiplication when its own override is null.
  const enabled = event.manualGuestsSum != null || event.manualGuestsUsdCents != null;
  const [text, setText] = useState(event.manualGuestsSum != null ? groupDigits(String(event.manualGuestsSum)) : '');
  useEffect(() => {
    setText(event.manualGuestsSum != null ? groupDigits(String(event.manualGuestsSum)) : '');
  }, [event.manualGuestsSum]);

  // Ticking the box seeds the override with the current computed figure, so the
  // field opens on the number being replaced rather than on a blank the ledger
  // would read as zero. BOTH currencies are seeded, or ticking it would set the
  // so'm figure by hand and leave the dollars still following the price — the
  // one number nobody typed would be the one that moved.
  const toggle = (checked: boolean) => {
    onSave(checked ? computed.sum : null);
    // Only when there is a dollar side to seed or to clear: writing an explicit
    // 0 on a so'm-only ledger would make `manualGuestsUsdCents` non-null and
    // force the dollar column on for every day anybody ever overrode.
    if (checked ? computed.usdCents > 0 : event.manualGuestsUsdCents != null) {
      onSaveUsd(checked ? computed.usdCents : null);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 8, paddingTop: 12, marginTop: 4, borderTop: '1px solid rgba(var(--lx-w, 255,255,255), 0.07)' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', userSelect: 'none' }}>
        <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)}
          style={{ width: 18, height: 18, accentColor: 'var(--adm-accent)', cursor: 'pointer' }} />
        <span style={{ fontSize: 13, color: 'rgba(var(--lx-s, 226,232,240), calc(0.8 + var(--lx-boost, 0)))' }}>{t('edit_amount_manually')}</span>
      </label>
      {enabled && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <input className="adm-input" inputMode="numeric" value={text}
            onChange={(e) => setText(groupDigits(e.target.value))}
            onBlur={() => {
              const c = parseWholeSum(text);
              if (c === null) { setText(groupDigits(String(event.manualGuestsSum ?? 0))); return; }
              if (clampSum(c) !== event.manualGuestsSum) onSave(clampSum(c));
            }}
            placeholder={t('amount')} style={{ ...rowInput, width: 180, textAlign: 'right' }} />
          {showUsd && (
            <UsdField t={t} value={event.manualGuestsUsdCents ?? 0} onCommit={(usd) => onSaveUsd(usd)} />
          )}
          {/* The multiplication stays visible so it is obvious what was replaced. */}
          <span style={{ fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.45 + var(--lx-boost, 0)))' }}>
            {t('guests_computed')}: {formatMoney(computed)}
          </span>
        </div>
      )}
    </div>
  );
};

/** Enter in a new line's field adds it, as it saves a line that is already there. */
const addOnEnter = (event: React.KeyboardEvent, add: () => void) => {
  if (event.key === 'Enter' && event.target instanceof HTMLInputElement) { event.preventDefault(); add(); }
};

const ProductRow = ({ product, t, onChanged, showUsd, auto }: {
  product: ProductExpense; t: TFn; onChanged: () => void; showUsd: boolean; auto?: string | null;
}) => {
  const [name, setName] = useState(product.name);
  const [qty, setQty] = useState(String(product.quantity));
  const [unit, setUnit] = useState(product.unit);
  const [amount, setAmount] = useState(groupDigits(String(product.amountSum)));
  useEffect(() => {
    setName(product.name); setQty(String(product.quantity)); setUnit(product.unit); setAmount(groupDigits(String(product.amountSum)));
  }, [product.name, product.quantity, product.unit, product.amountSum]);

  const update = useMutation({
    mutationFn: (patch: Partial<{ name: string; quantity: number; unit: string; amountSum: number; amountUsdCents: number; hall: string | null }>) =>
      expenseService.updateProduct(product.id, patch),
    onSuccess: onChanged,
  });
  const remove = useMutation({ mutationFn: () => expenseService.removeProduct(product.id), onSuccess: onChanged });

  return (
    <div className="led-row">
      <input className="adm-input led-name" value={name} onChange={(e) => setName(e.target.value)}
        onBlur={() => { const v = name.trim(); if (v && v !== product.name) update.mutate({ name: v }); }}
        placeholder={t('product_name')} style={rowInput} />
      <input className="adm-input led-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)}
        onBlur={() => { const n = Number(qty); if (Number.isFinite(n) && n !== product.quantity) update.mutate({ quantity: n }); }}
        placeholder={t('quantity')} style={rowInput} />
      <select className="adm-input led-unit" value={unit} onChange={(e) => { setUnit(e.target.value); update.mutate({ unit: e.target.value }); }}
        style={rowInput}>
        {UNITS.map((u) => <option key={u} value={u}>{t(`unit_${u}` as Parameters<typeof translate>[0])}</option>)}
      </select>
      <input className="adm-input led-sum-in" inputMode="numeric" value={amount} onChange={(e) => setAmount(groupDigits(e.target.value))}
        onBlur={() => { const c = parseWholeSum(amount); if (c !== null && clampSum(c) !== product.amountSum) update.mutate({ amountSum: clampSum(c) }); }}
        placeholder={t('amount')} style={rowInput} />
      {showUsd && (
        <UsdField t={t} value={product.amountUsdCents ?? 0}
          onCommit={(usd) => update.mutate({ amountUsdCents: usd })} />
      )}
      <span className="led-hall"><HallPicker value={product.hall} auto={auto} t={t} width="100%" height={ROW_H} onChange={(hall) => update.mutate({ hall })} /></span>
      <button type="button" className="led-act led-remove" onClick={() => remove.mutate()} title={t('delete')} aria-label={`${t('delete')}: ${name}`}>×</button>
    </div>
  );
};

const AddProductRow = ({ eventId, t, onAdded, showUsd, auto }: {
  eventId: string; t: TFn; onAdded: () => void; showUsd: boolean; auto?: string | null;
}) => {
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('kg');
  const [amount, setAmount] = useState('');
  const [usd, setUsd] = useState('');
  const [hall, setHall] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => expenseService.addProduct(eventId, {
      name: name.trim(), quantity: Number(qty) || 0, unit, amountSum: clampSum(parseWholeSum(amount) ?? 0),
      amountUsdCents: clampUsd(parseUsdToCents(usd) ?? 0), hall,
    }),
    onSuccess: () => { setName(''); setQty(''); setUnit('kg'); setAmount(''); setUsd(''); setHall(null); onAdded(); },
  });
  return (
    <div className="led-row is-new" onKeyDown={(e) => addOnEnter(e, () => { if (name.trim() && !add.isPending) add.mutate(); })}>
      <input className="adm-input led-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('product_name')} style={rowInput} />
      <input className="adm-input led-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder={t('quantity')} style={rowInput} />
      <select className="adm-input led-unit" value={unit} onChange={(e) => setUnit(e.target.value)} style={rowInput}>
        {UNITS.map((u) => <option key={u} value={u}>{t(`unit_${u}` as Parameters<typeof translate>[0])}</option>)}
      </select>
      <input className="adm-input led-sum-in" inputMode="numeric" value={amount} onChange={(e) => setAmount(groupDigits(e.target.value))} placeholder={t('amount')} style={rowInput} />
      {showUsd && (
        <input className="adm-input led-usd-in" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)}
          placeholder={t('amount_usd_placeholder')} aria-label={t('amount_usd')}
          style={rowInput} />
      )}
      <span className="led-hall"><HallPicker value={hall} auto={auto} t={t} width="100%" height={ROW_H} onChange={setHall} /></span>
      <button type="button" className="led-act led-plus" onClick={() => { if (name.trim()) add.mutate(); }} disabled={!name.trim() || add.isPending} title={t('led_add')} aria-label={t('led_add')}>+</button>
    </div>
  );
};

// Shared row for salary & additional lines (both { name, amountSum }).
type SimpleLine = { id: string; name: string; amountSum: number; amountUsdCents?: number; hall?: string | null };

const LineRow = ({ line, placeholder, t, onUpdate, onRemove, onChanged, showUsd, auto }: {
  line: SimpleLine; placeholder: string; t: TFn;
  onUpdate: (patch: Partial<{ name: string; amountSum: number; amountUsdCents: number; hall: string | null }>) => Promise<unknown>;
  onRemove: () => Promise<unknown>; onChanged: () => void; showUsd: boolean; auto?: string | null;
}) => {
  const [name, setName] = useState(line.name);
  const [amount, setAmount] = useState(groupDigits(String(line.amountSum)));
  useEffect(() => { setName(line.name); setAmount(groupDigits(String(line.amountSum))); }, [line.name, line.amountSum]);

  const update = useMutation({ mutationFn: onUpdate, onSuccess: onChanged });
  const remove = useMutation({ mutationFn: onRemove, onSuccess: onChanged });

  return (
    <div className="led-row">
      <input className="adm-input led-name" value={name} onChange={(e) => setName(e.target.value)}
        onBlur={() => { const v = name.trim(); if (v && v !== line.name) update.mutate({ name: v }); }}
        placeholder={placeholder} style={rowInput} />
      <input className="adm-input led-sum-in" inputMode="numeric" value={amount} onChange={(e) => setAmount(groupDigits(e.target.value))}
        onBlur={() => { const c = parseWholeSum(amount); if (c !== null && clampSum(c) !== line.amountSum) update.mutate({ amountSum: clampSum(c) }); }}
        placeholder={t('amount')} style={rowInput} />
      {showUsd && (
        <UsdField t={t} value={line.amountUsdCents ?? 0}
          onCommit={(usd) => update.mutate({ amountUsdCents: usd })} />
      )}
      <span className="led-hall"><HallPicker value={line.hall} auto={auto} t={t} width="100%" height={ROW_H} onChange={(hall) => update.mutate({ hall })} /></span>
      <button type="button" className="led-act led-remove" onClick={() => remove.mutate()} title={t('delete')} aria-label={`${t('delete')}: ${name}`}>×</button>
    </div>
  );
};

const AddLineRow = ({ placeholder, onAdd, onAdded, t, showUsd, auto }: {
  placeholder: string;
  onAdd: (payload: { name: string; amountSum: number; amountUsdCents: number; hall: string | null }) => Promise<unknown>;
  onAdded: () => void;
  t: TFn;
  showUsd: boolean;
  auto?: string | null;
}) => {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [usd, setUsd] = useState('');
  const [hall, setHall] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () => onAdd({
      name: name.trim(),
      amountSum: clampSum(parseWholeSum(amount) ?? 0),
      amountUsdCents: clampUsd(parseUsdToCents(usd) ?? 0), hall,
    }),
    onSuccess: () => { setName(''); setAmount(''); setUsd(''); setHall(null); onAdded(); },
  });
  return (
    <div className="led-row is-new" onKeyDown={(e) => addOnEnter(e, () => { if (name.trim() && !add.isPending) add.mutate(); })}>
      <input className="adm-input led-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} style={rowInput} />
      <input className="adm-input led-sum-in" inputMode="numeric" value={amount} onChange={(e) => setAmount(groupDigits(e.target.value))} placeholder="—" style={rowInput} />
      {showUsd && (
        <input className="adm-input led-usd-in" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)}
          placeholder={t('amount_usd_placeholder')} aria-label={t('amount_usd')}
          style={rowInput} />
      )}
      <span className="led-hall"><HallPicker value={hall} auto={auto} t={t} width="100%" height={ROW_H} onChange={setHall} /></span>
      <button type="button" className="led-act led-plus" onClick={() => { if (name.trim()) add.mutate(); }} disabled={!name.trim() || add.isPending} title={t('led_add')} aria-label={t('led_add')}>+</button>
    </div>
  );
};
