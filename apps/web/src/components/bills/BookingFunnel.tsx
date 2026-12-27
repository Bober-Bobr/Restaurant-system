import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { reportService, type FunnelFate, type FunnelReport } from '../../services/report.service';
import { shortWhen } from '../../utils/eventHistory';
import { translate, type Locale, type TranslationKey } from '../../utils/translate';
import { CH_HEX } from '../charts/Charts';

type TFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

const PERIODS = [30, 90, 365];
/** Every bar is named beside it, so no colour has to be told from another. */
const FATES: { id: FunnelFate; label: TranslationKey; hint: TranslationKey; fill: string }[] = [
  { id: 'booked', label: 'fun_booked', hint: 'fun_booked_hint', fill: CH_HEX.revenue },
  { id: 'cancelled', label: 'fun_cancelled', hint: 'fun_cancelled_hint', fill: CH_HEX.loss },
  { id: 'unfinished', label: 'fun_unfinished', hint: 'fun_unfinished_hint', fill: CH_HEX.spend },
  { id: 'deleted', label: 'fun_deleted', hint: 'fun_deleted_hint', fill: '#7f8ea3' },
];
const STEP_KEY: Record<string, TranslationKey> = {
  MENU: 'fun_step_menu', DETAILS: 'fun_step_details', TABLES: 'fun_step_tables', SUMMARY: 'fun_step_summary',
};

/** Whole per cent, but never a 0 or a 100 that is not one. */
export const share = (part: number, of: number): string => {
  if (of === 0) return '—';
  const exact = (part / of) * 100;
  if (part > 0 && exact < 1) return '<1%';
  if (part < of && exact > 99) return '>99%';
  return `${Math.round(exact)}%`;
};

/** How many bookings were begun, how many were made, and who was lost on the way. */
export const BookingFunnel = ({ restaurantId, onOpenBill, locale }: {
  restaurantId?: string; onOpenBill: (id: string) => void; locale: Locale;
}) => {
  const t: TFn = (key, params) => translate(key, locale, params);
  const [days, setDays] = useState(30);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['rep-funnel', restaurantId ?? '', days],
    queryFn: () => {
      const now = new Date();
      return reportService.funnel({ restaurantId, from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1), to: now });
    },
    refetchInterval: 60_000,
    placeholderData: (previous) => previous,
  });

  return (
    <section className="adm-card fun">
      <style>{FUNNEL_CSS}</style>
      <div className="fun-top">
        <h2 className="adm-heading">{t('fun_title')}</h2>
        <div className="fun-periods" role="group" aria-label={t('fun_title')}>
          {PERIODS.map((one) => (
            <button key={one} type="button" aria-pressed={days === one} onClick={() => setDays(one)}>{t('rep_last_days', { days: one })}</button>
          ))}
        </div>
      </div>
      {isLoading && <p className="fun-note">{t('loading')}</p>}
      {isError && <p className="fun-note" role="alert">{t('something_went_wrong')}</p>}
      {data && <Figures data={data} many={!restaurantId && data.restaurants.length > 1} onOpenBill={onOpenBill} t={t} />}
    </section>
  );
};

const Figures = ({ data, many, onOpenBill, t }: { data: FunnelReport; many: boolean; onOpenBill: (id: string) => void; t: TFn }) => {
  const [open, setOpen] = useState(false);
  const lostCount = data.started - data.booked;
  const nameOf = (id: string) => data.restaurants.find((one) => one.id === id)?.name ?? '';

  return (
    <>
      <div className="fun-lead">
        <p><span>{t('fun_started')}</span><strong>{data.started}</strong></p>
        <p><span>{t('fun_booked')}</span><strong>{data.booked}</strong></p>
        <p><span>{t('fun_rate')}</span><strong>{share(data.booked, data.started)}</strong></p>
      </div>

      {data.started > 0 && (
        <ul className="fun-rows">
          {FATES.map((one) => (
            <li key={one.id}>
              <span className="fun-label">{t(one.label)}<small>{t(one.hint)}</small></span>
              <span className="fun-bar" aria-hidden><i style={{ width: `${(data[one.id] / data.started) * 100}%`, background: one.fill }} /></span>
              <strong>{data[one.id]} <small>{share(data[one.id], data.started)}</small></strong>
            </li>
          ))}
        </ul>
      )}

      {data.steps.length > 0 && (
        <p className="fun-note">
          {t('fun_stopped')}: {data.steps.map((one) => `${t(STEP_KEY[one.step] ?? 'fun_step_details')} — ${one.count}`).join(' · ')}
        </p>
      )}
      {data.inProgress > 0 && <p className="fun-note">{t('fun_in_progress', { count: data.inProgress })}</p>}
      <p className="fun-note">
        {data.trackedSince ? t('fun_since', { date: shortWhen(data.trackedSince).slice(0, 10) }) : t('fun_since_none')}
      </p>

      {many && data.started > 0 && (
        <div className="fun-scroll">
          <table className="adm-table">
            <thead><tr>
              <th>{t('rep_restaurant')}</th><th>{t('fun_started')}</th><th>{t('fun_booked')}</th><th>{t('fun_rate')}</th>
              <th>{t('fun_cancelled')}</th><th>{t('fun_unfinished')}</th><th>{t('fun_deleted')}</th>
            </tr></thead>
            <tbody>
              {data.restaurants.filter((one) => one.started > 0).map((one) => (
                <tr key={one.id}>
                  <td>{one.name}</td><td>{one.started}</td><td>{one.booked}</td><td>{share(one.booked, one.started)}</td>
                  <td>{one.cancelled}</td><td>{one.unfinished}</td><td>{one.deleted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {lostCount > 0 && (
        <>
          <button type="button" className="adm-btn-ghost fun-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('fun_hide_lost') : t('fun_show_lost', { count: lostCount })}
          </button>
          {open && (
            <ul className="fun-lost">
              {data.lost.map((one) => (
                <li key={one.id}>
                  <div>
                    <strong>{one.customerName || t('fun_no_name')}{one.number ? ` · #${one.number}` : ''}</strong>
                    {one.customerPhone && <a href={`tel:${one.customerPhone}`}>{one.customerPhone}</a>}
                  </div>
                  <p>
                    <b>{t(FATES.find((fate) => fate.id === one.fate)!.label)}</b>
                    {one.step && ` (${t(STEP_KEY[one.step] ?? 'fun_step_details')})`}
                    {' · '}{t('fun_begun', { date: shortWhen(one.begunAt) })}{one.by && `, ${one.by}`}
                    {one.eventDate && ` · ${t('fun_for_day', { date: shortWhen(one.eventDate).slice(0, 10) })}`}
                    {many && ` · ${nameOf(one.restaurantId)}`}
                  </p>
                  {one.fate === 'cancelled' && (
                    <button type="button" className="adm-btn-ghost" onClick={() => onOpenBill(one.id)}>{t('bill_open')}</button>
                  )}
                </li>
              ))}
              {lostCount > data.lost.length && <li><p>{t('fun_latest_only', { count: data.lost.length })}</p></li>}
            </ul>
          )}
        </>
      )}
    </>
  );
};

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const FUNNEL_CSS = `
  .fun { padding: 18px; display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); }
  .fun p { margin: 0; }
  .fun-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .fun-top h2 { margin: 0; }
  .fun-periods { display: flex; gap: 8px; }
  .fun-periods button { min-height: 44px; padding: 0 14px; border-radius: 12px; cursor: pointer; font: inherit; font-size: 14px; font-weight: 700;
    color: rgba(226,232,240,0.8); background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.14); }
  .fun-periods button[aria-pressed="true"] { color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.15); border-color: var(--adm-accent); }
  .fun-lead { display: grid; gap: 10px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .fun-lead p { padding: 12px 16px; border-radius: 12px; display: flex; flex-direction: column; justify-content: space-between; gap: 3px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1); }
  .fun-lead span { font-size: 13px; line-height: 1.35; color: rgba(226,232,240,0.75); }
  .fun-lead strong { font-size: 28px; line-height: 1.15; color: #f8fafc; }
  .fun ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  .fun-rows li { display: grid; grid-template-columns: minmax(0, 260px) minmax(0, 1fr) 96px; gap: 6px 16px; align-items: center; }
  .fun-label { font-size: 15px; font-weight: 600; color: #f1f5f9; }
  .fun-label small { display: block; font-size: 13px; font-weight: 400; line-height: 1.4; color: rgba(226,232,240,0.7); }
  .fun-bar { height: 14px; border-radius: 4px; overflow: hidden; background: rgba(255,255,255,0.06); }
  .fun-bar i { display: block; height: 100%; border-radius: 0 4px 4px 0; }
  .fun-rows strong { text-align: right; font-size: 17px; color: #f8fafc; white-space: nowrap; }
  .fun-rows strong small { font-size: 13px; font-weight: 600; color: rgba(226,232,240,0.7); }
  .fun-note { font-size: 14px; line-height: 1.5; color: rgba(226,232,240,0.75); }
  .fun-scroll { overflow-x: auto; }
  .fun-scroll th, .fun-scroll td { white-space: nowrap; }
  .fun .adm-btn-ghost { min-height: 44px; font-size: 14px; }
  .fun-more { justify-self: start; }
  .fun-lost li { padding: 12px 14px; border-radius: 12px; display: grid; gap: 6px; justify-items: start; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1); }
  .fun-lost div { display: flex; gap: 4px 14px; flex-wrap: wrap; align-items: center; }
  .fun-lost strong { font-size: 15px; color: #f8fafc; overflow-wrap: anywhere; }
  .fun-lost a { display: inline-flex; align-items: center; min-height: 40px; font-size: 15px; font-weight: 600; color: var(--adm-accent); }
  .fun-lost p { font-size: 14px; line-height: 1.5; color: rgba(226,232,240,0.78); }
  .fun-lost b { color: #f1f5f9; }
  @media (max-width: 720px) {
    .fun { padding: 14px; }
    .fun-periods { width: 100%; }
    .fun-periods button { flex: 1; padding: 0 6px; }
    .fun-lead { gap: 8px; }
    .fun-lead p { padding: 10px; }
    .fun-lead strong { font-size: 23px; }
    .fun-rows li { grid-template-columns: minmax(0, 1fr) auto; }
    .fun-bar { grid-column: 1 / -1; grid-row: 2; }
    .fun-more { justify-self: stretch; }
  }
`;
