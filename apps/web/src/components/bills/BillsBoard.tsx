import { useMemo, useState } from 'react';
import { translate, type Locale } from '../../utils/translate';
import { formatSum } from '../../utils/currency';
import { MONTH_KEYS } from '../../utils/bookingCalendar';
import { BillCard, INV_CSS } from './BillCard';
import { billKey, billMonth, billTotals, scopedBills, splitByToday, type Bill, type BillActions, type BillFilter } from './billsModel';

const PAGE = 30;
/** Payments and bookings are made at other desks while the page is open. */
export const BILLS_REFRESH_MS = 60_000;

/**
 * The bills page of the admin, the restaurant manager and the owner. The page
 * around it brings the bills and what may be done to them.
 */
export const BillsBoard = ({ bills, isLoading, isError, actions, onChanged, restaurants = [], restaurantId, focus, onFocusClear, linkOf, locale }: {
  bills: Bill[];
  isLoading: boolean;
  isError: boolean;
  actions: BillActions;
  onChanged: () => void;
  /** More than one: each bill says whose it is. */
  restaurants?: { id: string; name: string }[];
  restaurantId?: string;
  /** One bill somebody came here for, from the ledger, the calendar or a notification. */
  focus?: string | null;
  onFocusClear?: () => void;
  linkOf?: (bill: Bill) => { to: string; label: string } | null;
  locale: Locale;
}) => {
  const t = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => translate(key, locale, params);
  const [filter, setFilter] = useState<BillFilter>('ALL');
  const [month, setMonth] = useState('');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState<string | null>(null);

  const months = useMemo(
    () => [...new Set(bills.map((bill) => billMonth(bill.eventDate)).filter((one): one is string => !!one))].sort().reverse(),
    [bills],
  );
  const scoped = useMemo(() => scopedBills(bills, { month, search, restaurantId }), [bills, month, search, restaurantId]);
  const focused = focus ? bills.filter((bill) => billKey(bill) === focus) : [];
  const { ahead, past } = splitByToday(scoped, filter);
  const all = [...ahead, ...past];
  const listed = all.slice(0, shown);
  const totals = billTotals(all);
  const count = (one: BillFilter) => { const parts = splitByToday(scoped, one); return parts.ahead.length + parts.past.length; };

  const filters: { id: BillFilter; label: string }[] = [
    { id: 'ALL', label: t('filter_all') },
    { id: 'OPEN', label: t('invoices_open') },
    { id: 'DEBT_OVERDUE', label: t('invoices_debt') },
    { id: 'DEBT_PENDING', label: t('invoices_debt_pending') },
    { id: 'PAID', label: t('invoices_paid') },
    { id: 'CANCELLED', label: t('invoices_cancelled') },
  ];
  const back = <T,>(set: (value: T) => void) => (value: T) => { set(value); setShown(PAGE); };
  const reset = () => { setFilter('ALL'); setMonth(''); setSearch(''); setShown(PAGE); };

  const card = (bill: Bill, open: boolean, onToggle: () => void) => (
    <BillCard key={billKey(bill)} event={bill} open={open} onToggle={onToggle} actions={actions} onChanged={onChanged}
      restaurantName={restaurants.length > 1 ? restaurants.find((one) => one.id === bill.restaurantId)?.name : undefined}
      link={linkOf?.(bill)} t={t} locale={locale} />
  );
  const row = (bill: Bill) => {
    const key = billKey(bill);
    return card(bill, opened === key, () => setOpened(opened === key ? null : key));
  };

  if (focus && focused.length > 0) {
    return (
      <div className="bills">
        <style>{INV_CSS}{BILLS_CSS}</style>
        <button type="button" className="bills-back" onClick={onFocusClear}><span aria-hidden>←</span> {t('bills_show_all')}</button>
        {focused.map((bill) => card(bill, true, () => onFocusClear?.()))}
      </div>
    );
  }

  return (
    <div className="bills">
      <style>{INV_CSS}{BILLS_CSS}</style>

      <div className="bills-bar">
        <input type="search" className="adm-input" value={search} placeholder={t('bills_search')} aria-label={t('bills_search')}
          onChange={(e) => back(setSearch)(e.target.value)} />
        <select className="adm-input" value={month} aria-label={t('all_months')} onChange={(e) => back(setMonth)(e.target.value)}>
          <option value="">{t('all_months')}</option>
          {months.map((one) => <option key={one} value={one}>{t(MONTH_KEYS[Number(one.slice(5)) - 1])} {one.slice(0, 4)}</option>)}
        </select>
      </div>

      <div className="bills-filters" role="group" aria-label={t('invoices')}>
        {filters.map((one) => (
          <button key={one.id} type="button" aria-pressed={filter === one.id} onClick={() => back(setFilter)(one.id)}>
            {one.label} <span>{count(one.id)}</span>
          </button>
        ))}
      </div>

      {/* Of the bills listed below, so the figures always answer the filter. */}
      <div className="bills-totals">
        <p><span>{t('bills_invoiced')}</span><strong>{formatSum(totals.invoicedCents)}</strong></p>
        <p><span>{t('bills_collected')}</span><strong className="is-in">{formatSum(totals.collectedCents)}</strong></p>
        <p><span>{t('bill_left')}</span><strong className={totals.owedCents > 0 ? 'is-owed' : undefined}>{formatSum(totals.owedCents)}</strong></p>
      </div>
      {totals.heldCents > 0 && <p className="bills-note">{t('bills_held', { amount: formatSum(totals.heldCents) })}</p>}

      {isLoading && <p className="bills-note">{t('loading')}</p>}
      {isError && <p className="bill-failed" role="alert">{t('failed_load_events')}</p>}
      {focus && !isLoading && <p className="bills-note">{t('bills_gone')}</p>}

      {listed.some((bill) => ahead.includes(bill)) && <h2>{t('bills_ahead')} <span>{ahead.length}</span></h2>}
      {listed.filter((bill) => ahead.includes(bill)).map(row)}
      {listed.some((bill) => past.includes(bill)) && <h2>{t('bills_past')} <span>{past.length}</span></h2>}
      {listed.filter((bill) => past.includes(bill)).map(row)}

      {all.length > shown && (
        <button type="button" className="adm-btn-ghost bills-more" onClick={() => setShown(shown + PAGE)}>
          {t('bills_more', { count: all.length - shown })}
        </button>
      )}
      {!isLoading && !isError && all.length === 0 && (
        <div className="adm-empty">
          <p>{t('no_invoices')}</p>
          {(filter !== 'ALL' || month || search) && <button type="button" className="adm-btn-ghost" onClick={reset}>{t('bills_reset')}</button>}
        </div>
      )}
    </div>
  );
};

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const BILLS_CSS = `
  .bills { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
  .bills button, .bills input, .bills select { font-family: inherit; }
  .bills .adm-btn-ghost, .bills .adm-btn-primary { min-height: 44px; font-size: 14px !important; }
  .bills h2 { margin: 10px 0 0; font-size: 16px; font-weight: 700; color: var(--lx-f8fafc, #f8fafc); }
  .bills h2 span, .bills-filters span { font-size: 13px; font-weight: 600; opacity: 0.7; margin-left: 3px; }
  .bills-bar { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr) 220px; }
  .bills-bar .adm-input { height: 48px; font-size: 15px; }
  .bills-filters { display: flex; gap: 8px; flex-wrap: wrap; }
  .bills-filters button { min-height: 44px; padding: 0 15px; border-radius: 12px; cursor: pointer; font-size: 14px; font-weight: 700;
    color: rgba(var(--lx-s, 226,232,240), calc(0.8 + var(--lx-boost, 0))); background: rgba(var(--lx-w, 255,255,255), 0.04); border: 1px solid rgba(var(--lx-w, 255,255,255), 0.14); }
  .bills-filters button[aria-pressed="true"] { color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.15); border-color: var(--adm-accent); }
  .bills-totals { display: grid; gap: 10px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .bills-totals p { margin: 0; padding: 12px 16px; border-radius: 12px; display: grid; gap: 3px; background: rgba(var(--lx-w, 255,255,255), 0.03); border: 1px solid rgba(var(--lx-w, 255,255,255), 0.1); }
  .bills-totals span { font-size: 13px; color: rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0))); }
  .bills-totals strong { font-size: 18px; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; color: var(--lx-f8fafc, #f8fafc); }
  .bills .is-in { color: var(--lx-4ade80, #4ade80); }
  .bills .is-owed { color: var(--lx-fbbf24, #fbbf24); }
  .bills-note { margin: 0; font-size: 14px; line-height: 1.5; color: rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0))); }
  .bills-more { justify-self: center; min-width: 220px; }
  .bills .adm-empty p { margin: 0 0 10px; }
  .bills-back { justify-self: start; display: inline-flex; align-items: center; gap: 10px; min-height: 52px; padding: 0 22px; border-radius: 14px; cursor: pointer;
    font-size: 16px; font-weight: 800; color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.14); border: 2px solid var(--adm-accent); }

  .bill { border-radius: 14px; background: rgba(var(--lx-w, 255,255,255), 0.03); border: 1px solid rgba(var(--lx-w, 255,255,255), 0.12); }
  .bill.is-late { border-left: 4px solid #dc2626; }
  .bill.is-open { border-color: rgba(var(--adm-accent-rgb), 0.55); background: rgba(var(--adm-accent-rgb), 0.04); }
  .bill-row { width: 100%; display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 0.9fr) minmax(0, 1fr) 24px; gap: 8px 16px; align-items: center;
    padding: 13px 16px; border: 0; background: none; cursor: pointer; text-align: left; color: var(--lx-e2e8f0, #e2e8f0); }
  .bill-row:focus-visible { outline: 2px solid var(--adm-accent); outline-offset: -2px; border-radius: 14px; }
  .bill-who, .bill-money { display: grid; gap: 2px; min-width: 0; }
  .bill-who strong { font-size: 15.5px; color: var(--lx-f8fafc, #f8fafc); overflow-wrap: anywhere; }
  .bill-who b { color: var(--adm-accent); }
  .bill-row small { font-size: 13px; color: rgba(var(--lx-s, 226,232,240), calc(0.7 + var(--lx-boost, 0))); overflow-wrap: anywhere; }
  .bill-row small.is-owed { color: var(--lx-fbbf24, #fbbf24); font-weight: 600; }
  .bill-state { display: flex; gap: 6px; flex-wrap: wrap; }
  .bill-debt { background: rgba(220,38,38,0.15); color: var(--lx-fca5a5, #fca5a5); border: 1px solid rgba(220,38,38,0.4); }
  .bill-money { text-align: right; }
  .bill-money strong { font-size: 16px; font-variant-numeric: tabular-nums; }
  .bill-chevron { text-align: right; color: var(--adm-accent); font-size: 16px; }
  .bill-body { padding: 0 16px 16px; }
  .bill-phone { margin: 0 0 10px; font-size: 15px; font-weight: 600; }
  .bill-phone a { display: inline-flex; align-items: center; min-height: 40px; color: var(--adm-accent); }
  .bill-link { display: inline-flex; align-items: center; text-decoration: none; }
  .bill-failed { margin: 10px 0 0; padding: 9px 12px; border-radius: 10px; font-size: 14px; font-weight: 600; color: var(--lx-fca5a5, #fca5a5);
    background: rgba(220,38,38,0.1); border: 1px solid rgba(220,38,38,0.35); }
  @media (max-width: 720px) {
    .bills-bar { grid-template-columns: minmax(0, 1fr); }
    .bills-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .bills-filters button { padding: 0 8px; }
    .bills-totals { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .bills-totals p { padding: 10px 12px; }
    .bills-totals p:last-child { grid-column: 1 / -1; }
    .bills-totals strong { font-size: 16px; }
    .bill-row { grid-template-columns: minmax(0, 1fr) 20px; padding: 13px 14px; }
    .bill-who { grid-column: 1; }
    .bill-chevron { grid-column: 2; grid-row: 1; }
    .bill-state { grid-column: 1 / -1; }
    .bill-money { grid-column: 1 / -1; text-align: left; display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
    .bill-body { padding: 0 14px 14px; }
    .bill-body .adm-btn-ghost, .bill-body .adm-btn-primary { flex: 1 1 auto; justify-content: center; }
    .bills-back { justify-self: stretch; justify-content: center; }
  }
`;
