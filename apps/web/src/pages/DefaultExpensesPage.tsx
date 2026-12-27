import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DEFAULTS_KEY, useExpenseDefaults } from '../components/expense/DefaultActions';
import { HallPicker } from '../components/expense/HallPicker';
import { MoneyInput } from '../components/ui/MoneyInput';
import { expenseService } from '../services/expense.service';
import { useAdminStore } from '../store/admin.store';
import type { DayEventType, DefaultExpenseLine } from '../types/domain';
import { groupDigits, parseUsdToCents, parseWholeSum, usdInputValue } from '../utils/currency';
import { DEFAULT_KINDS } from '../utils/defaultExpenses';
import { addMoney, formatMoney, money, sumMoney } from '../utils/ledgerMoney';
import { translate, type TranslationKey } from '../utils/translate';
import { EVENT_LABEL_KEY, EVENT_ORDER, QUERY_KEY, UNITS } from './ExpenseLedgerPage';

/**
 * The default expenses of each department: what a new day starts with.
 *
 * Saved by a button, not by itself: a save also rewrites the later days that
 * still hold the old default untouched, which a half-typed price must not do.
 */

type Row = { id: number; kind: DefaultExpenseLine['kind']; name: string; quantity: string; unit: string; sum: string; usd: string; hall: string | null };

const KIND_TITLE: Record<Row['kind'], TranslationKey> = {
  PRODUCT: 'product_expenses', SALARY: 'employee_salaries', ADDITIONAL: 'additional_expenses',
};
const KIND_NAME: Record<Row['kind'], TranslationKey> = { PRODUCT: 'product_name', SALARY: 'employee_name', ADDITIONAL: 'note' };
const MAX_SUM = 1_000_000_000;

let nextId = 0;
const toRow = (line: DefaultExpenseLine): Row => ({
  id: (nextId += 1), kind: line.kind, name: line.name, quantity: line.quantity ? String(line.quantity) : '', unit: line.unit,
  sum: line.amountSum ? groupDigits(String(line.amountSum)) : '', usd: line.amountUsdCents ? usdInputValue(line.amountUsdCents) : '', hall: line.hall,
});
const toLine = (row: Row): DefaultExpenseLine => ({
  kind: row.kind, name: row.name.trim(), unit: row.unit, hall: row.hall,
  quantity: Math.max(0, Number(row.quantity.replace(',', '.')) || 0),
  amountSum: Math.min(MAX_SUM, parseWholeSum(row.sum) ?? 0), amountUsdCents: Math.max(0, parseUsdToCents(row.usd) ?? 0),
});
/** Rows with nothing in them are the empty ones somebody added and left. */
const linesFrom = (rows: Row[]) => rows.filter((row) => row.name.trim() || row.sum || row.usd).map(toLine);

export const DefaultExpensesPage = () => {
  const { locale } = useAdminStore();
  const t = (key: TranslationKey, params?: Record<string, string | number>) => translate(key, locale, params);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const asked = searchParams.get('type') as DayEventType | null;
  const type = asked && EVENT_ORDER.includes(asked) ? asked : 'TUI';
  const defaults = useExpenseDefaults();
  // One draft per department, so looking at another one loses nothing.
  const [drafts, setDrafts] = useState<Partial<Record<DayEventType, Row[]>>>({});
  const dirty = Object.keys(drafts).length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return (
    <main className="dfe tablet-fade-in">
      <style>{PAGE_CSS}</style>
      <button type="button" className="dfe-back"
        onClick={() => { if (!dirty || window.confirm(t('def_leave_confirm'))) navigate('/ledger'); }}>
        <span aria-hidden>←</span> {t('expense_ledger')}
      </button>
      <h1 className="adm-title">{t('def_title')}</h1>
      <p className="dfe-help">{t('def_help')}</p>
      <nav className="dfe-tabs">
        {EVENT_ORDER.map((one) => (
          <button key={one} type="button" aria-current={one === type ? 'page' : undefined}
            onClick={() => setSearchParams({ type: one }, { replace: true })}>
            {t(EVENT_LABEL_KEY[one])}{drafts[one] ? ' •' : ''}
          </button>
        ))}
      </nav>
      {defaults.isLoading && <p className="dfe-help">{t('loading')}</p>}
      {defaults.isError && <p className="dfe-bad" role="alert">{t('something_went_wrong')}</p>}
      {defaults.isSuccess && (
        <Editor key={type} type={type} t={t}
          saved={defaults.data.find((one) => one.type === type)?.lines ?? []}
          draft={drafts[type]}
          onDraft={(rows) => setDrafts((all) => {
            const next = { ...all };
            if (rows) next[type] = rows; else delete next[type];
            return next;
          })} />
      )}
    </main>
  );
};

const Editor = ({ type, saved, draft, onDraft, t }: {
  type: DayEventType; saved: DefaultExpenseLine[]; draft?: Row[]; onDraft: (rows: Row[] | null) => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
}) => {
  const queryClient = useQueryClient();
  const [stored, setStored] = useState(() => saved.map(toRow));
  const rows = draft ?? stored;
  const [said, setSaid] = useState('');
  const nameless = linesFrom(rows).some((line) => !line.name);

  const save = useMutation({
    mutationFn: (lines: DefaultExpenseLine[]) => expenseService.saveDefault(type, lines),
    onSuccess: async ({ updated }, lines) => {
      setStored(lines.map(toRow));
      onDraft(null);
      setSaid(updated > 0 ? t('def_saved_days', { count: updated }) : t('saved'));
      await Promise.all([DEFAULTS_KEY, QUERY_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });

  const change = (next: Row[]) => { setSaid(''); save.reset(); onDraft(next); };
  const patch = (id: number, part: Partial<Row>) => change(rows.map((row) => (row.id === id ? { ...row, ...part } : row)));
  const add = (kind: Row['kind']) =>
    change([...rows, { id: (nextId += 1), kind, name: '', quantity: '', unit: 'kg', sum: '', usd: '', hall: null }]);
  const total = sumMoney(linesFrom(rows));

  return (
    <>
      {DEFAULT_KINDS.map((kind) => {
        const own = rows.filter((row) => row.kind === kind);
        const subtotal = linesFrom(own).reduce((sum, one) => addMoney(sum, money(one.amountSum, one.amountUsdCents)), money(0, 0));
        return (
          <section key={kind} className="adm-card dfe-kind">
            <header><h2>{t(KIND_TITLE[kind])}</h2><strong>{formatMoney(subtotal)}</strong></header>
            {own.map((row) => (
              <div key={row.id} className="dfe-row">
                <input className="adm-input dfe-name" value={row.name} maxLength={120} placeholder={t(KIND_NAME[kind])} aria-label={t(KIND_NAME[kind])}
                  onChange={(e) => patch(row.id, { name: e.target.value })} />
                {kind === 'PRODUCT' && (
                  <>
                    <input className="adm-input dfe-qty" inputMode="decimal" value={row.quantity} placeholder={t('quantity')} aria-label={t('quantity')}
                      onChange={(e) => patch(row.id, { quantity: e.target.value })} />
                    <select className="adm-input dfe-qty" value={row.unit} aria-label={t('unit_label')} onChange={(e) => patch(row.id, { unit: e.target.value })}>
                      {UNITS.map((unit) => <option key={unit} value={unit}>{t(`unit_${unit}` as TranslationKey)}</option>)}
                    </select>
                  </>
                )}
                <MoneyInput className="adm-input dfe-sum" value={row.sum} placeholder={t('amount')} ariaLabel={t('amount')}
                  onChange={(sum) => patch(row.id, { sum })} />
                <input className="adm-input dfe-usd" inputMode="decimal" value={row.usd} placeholder="$" aria-label={t('amount_usd')}
                  onChange={(e) => patch(row.id, { usd: e.target.value })} />
                <span className="dfe-hall">
                  <HallPicker value={row.hall} auto={null} t={t} width="100%" height={44} onChange={(hall) => patch(row.id, { hall })} />
                </span>
                <button type="button" className="dfe-remove" title={t('delete')} aria-label={`${t('delete')}: ${row.name}`}
                  onClick={() => change(rows.filter((one) => one.id !== row.id))}>×</button>
              </div>
            ))}
            <button type="button" className="adm-btn-ghost dfe-add" onClick={() => add(kind)}>+ {t('led_add')}</button>
          </section>
        );
      })}

      <div className="dfe-foot">
        <p>{t('def_total')}: <strong>{formatMoney(total)}</strong></p>
        {said && <p className="dfe-ok" role="status">{said}</p>}
        {save.isError && <p className="dfe-bad" role="alert">{t('something_went_wrong')}</p>}
        {nameless && <p className="dfe-bad">{t('def_name_needed')}</p>}
        <button type="button" className="adm-btn-primary" disabled={!draft || nameless || save.isPending} onClick={() => save.mutate(linesFrom(rows))}>
          {save.isPending ? t('updating') : t('save')}
        </button>
      </div>
    </>
  );
};

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const PAGE_CSS = `
  .dfe { max-width: 1000px; margin: 0 auto; padding: 24px 20px 60px; position: relative; z-index: 1; display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
  .dfe .adm-title, .dfe p { margin: 0; }
  .dfe button { font-family: inherit; min-height: 44px; }
  .dfe-help { font-size: 14px; line-height: 1.5; color: rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0))); }
  .dfe-back { justify-self: start; display: inline-flex; align-items: center; gap: 10px; min-height: 52px !important; padding: 0 22px; border-radius: 14px; cursor: pointer;
    font-size: 16px; font-weight: 800; color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.14); border: 2px solid var(--adm-accent); }
  .dfe-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
  .dfe-tabs button { padding: 0 16px; border-radius: 12px; cursor: pointer; font-size: 14px; font-weight: 700; color: rgba(var(--lx-s, 226,232,240), 0.8);
    background: rgba(var(--lx-w, 255,255,255), 0.04); border: 1px solid rgba(var(--lx-w, 255,255,255), 0.14); }
  .dfe-tabs button[aria-current] { color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.15); border-color: var(--adm-accent); }
  .dfe-kind { padding: 16px; display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); }
  .dfe-kind header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
  .dfe-kind h2 { margin: 0; font-size: 17px; color: var(--lx-f8fafc, #f8fafc); }
  .dfe-kind header strong { color: var(--lx-fbbf24, #fbbf24); font-variant-numeric: tabular-nums; }
  .dfe-row { display: flex; gap: 8px; align-items: center; }
  .dfe-row .adm-input { height: 44px; min-width: 0; border-color: rgba(var(--adm-accent-rgb), 0.3); }
  .dfe-name { flex: 1 1 160px; }
  .dfe-qty { flex: 0 0 76px; width: 76px; }
  .dfe-sum { flex: 0 0 150px; width: 150px; text-align: right; }
  .dfe-usd { flex: 0 0 96px; width: 96px; text-align: right; }
  .dfe-hall { flex: 0 0 168px; }
  .dfe-hall:empty { display: none; }
  .dfe-remove { flex: 0 0 44px; height: 44px; border-radius: 11px; cursor: pointer; font-size: 22px; line-height: 1; padding: 0;
    color: var(--lx-f87171, #f87171); background: rgba(248,113,113,0.08); border: 1px solid rgba(248,113,113,0.35); }
  .dfe-add { justify-self: start; }
  .dfe-foot { position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; gap: 8px 18px; flex-wrap: wrap; padding: 12px 16px; border-radius: 14px;
    background: rgb(var(--adm-bg-rgb)); border: 1px solid rgba(var(--adm-accent-rgb), 0.4); }
  .dfe-foot p { font-size: 14px; color: var(--lx-e2e8f0, #e2e8f0); }
  .dfe-foot button { margin-left: auto; min-width: 140px; }
  .dfe .dfe-ok { color: var(--lx-4ade80, #4ade80); font-weight: 600; }
  .dfe .dfe-bad { color: var(--lx-fca5a5, #fca5a5); font-weight: 600; }
  @media (max-width: 760px) {
    .dfe { padding: 16px 12px 40px; }
    .dfe-tabs button { flex: 1 1 40%; padding: 0 8px; }
    .dfe-row { flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid rgba(var(--lx-w, 255,255,255), 0.1); }
    .dfe-name { flex: 1 1 100%; }
    .dfe-sum { flex: 1 1 120px; }
    .dfe-usd { flex: 1 1 84px; }
    .dfe-hall { flex: 1 1 170px; }
    .dfe-add, .dfe-foot button { flex: 1 1 100%; justify-self: stretch; }
  }
`;
