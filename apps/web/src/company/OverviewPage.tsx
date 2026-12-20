import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CHART_CSS, ChartLegend, ColumnChart } from '../components/charts/Charts';
import { compactSum } from '../components/charts/chartGeometry';
import { reportService, type OverviewBookings, type OverviewReport } from '../services/report.service';
import { formatSum } from '../utils/currency';
import { formatUsd } from '../utils/ledgerMoney';
import { dayKey } from './noteModel';
import { changePct, rangeOf } from './overviewModel';
import { useRestaurants } from './useRestaurants';
import { monthName, monthShort, useT, type T } from './strings';

/**
 * Banquets, small banquets and food service side by side, over every restaurant.
 *
 * Sales and profit are two figures with two sources and are never mixed; the
 * rules are in report.overview.ts.
 */

// Measured together on the card colour, all pairs, with the dataviz validator.
// None of them is the green, amber or red that mean profit, spending and loss.
export const SYSTEM_COLORS = { banquet: '#4a8df0', smallBanquet: '#c9609b', dining: '#b08d3c' } as const;

const RANGES = [30, 90, 365] as const;

export default function OverviewPage() {
  const { t, locale } = useT();
  const [days, setDays] = useState<number>(30); // 0 = typed dates
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const today = dayKey(new Date());

  // Typed dates count only once both ends are there; until then, the last 30 days.
  const range = useMemo(() => rangeOf(days, from, to, today), [days, from, to, today]);
  const report = useQuery({
    queryKey: ['co-overview', restaurantId, range.fromKey, range.toKey],
    queryFn: () => reportService.overview({ restaurantId: restaurantId || undefined, from: range.from, to: range.to }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const places = useRestaurants();
  const data = report.data;

  return (
    <div className="co-stack">
      <style>{CHART_CSS}</style>
      <div className="co-bar">
        <select className="adm-input" aria-label={t('restaurant')} value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)}>
          <option value="">{t('all_restaurants')}</option>
          {places.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
        <div className="co-chips">
          {RANGES.map((one) => (
            <button key={one} type="button" className="co-chip" aria-pressed={days === one} onClick={() => setDays(one)}>{t('days', { n: one })}</button>
          ))}
          <button type="button" className="co-chip" aria-pressed={days === 0} onClick={() => setDays(0)}>{t('custom')}</button>
        </div>
        {days === 0 && (
          <div className="co-dates">
            <label>{t('from')}<input type="date" className="adm-input" max={to || today} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>{t('to')}<input type="date" className="adm-input" min={from || undefined} max={today} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
        )}
      </div>

      {report.isError && (
        <p className="co-error" role="alert">{t('load_failed')} <button type="button" className="co-link" onClick={() => void report.refetch()}>{t('retry')}</button></p>
      )}
      {!data && !report.isError && <p className="co-quiet">{t('loading')}</p>}
      {data && (
        <div className={`co-stack${report.isPlaceholderData ? ' is-old' : ''}`}>
          <Headline data={data} days={range.days} t={t} />
          <Systems data={data} t={t} />

          <section className="adm-card co-panel">
            <h2 className="co-h2">{t('by_month')}</h2>
            <ChartLegend series={[
              { label: t('banquet'), color: SYSTEM_COLORS.banquet },
              { label: t('small_banquet'), color: SYSTEM_COLORS.smallBanquet },
              { label: t('dining'), color: SYSTEM_COLORS.dining },
            ]} />
            <ColumnChart
              categories={data.byMonth.map((one) => monthShort(one.month, locale))}
              series={[
                { key: 'b', label: t('banquet'), color: SYSTEM_COLORS.banquet, values: data.byMonth.map((one) => one.banquetCents) },
                { key: 's', label: t('small_banquet'), color: SYSTEM_COLORS.smallBanquet, values: data.byMonth.map((one) => one.smallBanquetCents) },
                { key: 'd', label: t('dining'), color: SYSTEM_COLORS.dining, values: data.byMonth.map((one) => one.diningCents) },
              ]}
              format={(value) => compactSum(value, locale === 'en' ? 'en-US' : 'ru-RU')}
              tipTitle={(index) => (data.byMonth[index] ? monthName(data.byMonth[index].month, locale) : '')}
              emptyLabel={t('no_sales')}
            />
          </section>

          {!restaurantId && <Places data={data} t={t} />}
          <Link to="/reports" className="adm-btn-ghost co-wide">{t('more_in_reports')} →</Link>
        </div>
      )}
    </div>
  );
}

function Change({ now, before, days, t }: { now: number; before: number | null; days: number; t: T }) {
  const pct = before === null ? null : changePct(now, before);
  // From a loss a percentage means nothing, so the figure itself is shown.
  if (before !== null && before < 0) return <span className="co-hint">{t('was', { v: formatSum(before) })}</span>;
  if (pct === null) return <span className="co-hint">— {t('no_comparison')}</span>;
  return (
    <span className="co-hint">
      <strong className={pct < 0 ? 'co-down' : 'co-up'}>{pct < 0 ? '▼' : '▲'} {Math.abs(pct)}%</strong> {t('vs_before', { n: days })}
    </span>
  );
}

function Headline({ data, days, t }: { data: OverviewReport; days: number; t: T }) {
  const { profit } = data;
  return (
    <div className="co-two">
      <section className="adm-card adm-card-lead co-panel">
        <h2 className="co-h2">{t('sales')}</h2>
        <strong className="co-big">{formatSum(data.salesCents)}</strong>
        <Change now={data.salesCents} before={data.previous.salesCents} days={days} t={t} />
        <span className="co-hint">{t('sales_hint')}</span>
      </section>
      <section className="adm-card co-panel">
        <h2 className="co-h2">{t(profit && profit.balanceCents < 0 ? 'loss' : 'profit')}</h2>
        {profit ? (
          <>
            <strong className={`co-big ${profit.balanceCents < 0 ? 'co-loss' : 'co-income'}`}>{formatSum(profit.balanceCents)}</strong>
            {/* Dollars on a line of their own: the two are never one figure. */}
            {data.hasUsd && <strong className={profit.balanceUsdCents < 0 ? 'co-loss' : 'co-income'}>{formatUsd(profit.balanceUsdCents)}</strong>}
            <Change now={profit.balanceCents} before={data.previous.balanceCents} days={days} t={t} />
            <span className="co-hint">{t('profit_hint')}</span>
          </>
        ) : <p className="co-hint">{t('no_ledger')}</p>}
        {profit && data.withoutLedger > 0 && <span className="co-hint co-warn">{t('without_ledger', { n: data.withoutLedger })}</span>}
      </section>
    </div>
  );
}

function Systems({ data, t }: { data: OverviewReport; t: T }) {
  const share = (cents: number) => (data.salesCents > 0 ? `${Math.round((cents / data.salesCents) * 100)}%` : '—');
  const booked = (one: OverviewBookings): [string, string][] => [
    [t('bookings'), String(one.bookings)], [t('guests'), one.guests.toLocaleString('ru-RU')],
    [t('collected'), formatSum(one.collectedCents)], [t('owed'), formatSum(one.outstandingCents)],
    [t('cancelled'), String(one.cancelled)],
  ];
  const blocks = [
    { key: 'banquet' as const, label: t('invoiced'), cents: data.banquet.invoicedCents, rows: booked(data.banquet) },
    { key: 'smallBanquet' as const, label: t('invoiced'), cents: data.smallBanquet.invoicedCents, rows: booked(data.smallBanquet) },
    {
      key: 'dining' as const, label: t('revenue'), cents: data.dining.revenueCents,
      rows: [[t('orders'), data.dining.orders.toLocaleString('ru-RU')], [t('average_order'), formatSum(data.dining.averageCents)]] as [string, string][],
    },
  ];
  const name = { banquet: t('banquet'), smallBanquet: t('small_banquet'), dining: t('dining') };
  return (
    <div className="co-three">
      {blocks.map((one) => (
        <section key={one.key} className="adm-card co-panel">
          <h2 className="co-h2"><i className="co-swatch" style={{ background: SYSTEM_COLORS[one.key] }} />{name[one.key]}<span className="co-share">{share(one.cents)}</span></h2>
          <span className="co-hint">{one.label}</span>
          <strong className="co-mid">{formatSum(one.cents)}</strong>
          <dl className="co-facts">{one.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>
      ))}
    </div>
  );
}

/** Cards rather than a table: nine columns do not fit a phone, and nothing here is hidden off its edge. */
function Places({ data, t }: { data: OverviewReport; t: T }) {
  const highest = Math.max(1, ...data.restaurants.map((one) => one.salesCents));
  return (
    <section className="adm-card co-panel">
      <h2 className="co-h2">{t('by_restaurant')}</h2>
      <ol className="co-plain co-places">
        {data.restaurants.map((one) => (
          <li key={one.id}>
            <div className="co-line"><strong>{one.name}</strong><strong className="co-num">{formatSum(one.salesCents)}</strong></div>
            <div className="co-split" aria-hidden="true">
              {(['banquet', 'smallBanquet', 'dining'] as const).map((key) => {
                const cents = one[`${key}Cents`];
                return cents > 0 && <i key={key} style={{ width: `${(cents / highest) * 100}%`, background: SYSTEM_COLORS[key] }} />;
              })}
            </div>
            <dl className="co-facts">
              <div><dt>{t('banquet')}</dt><dd>{formatSum(one.banquetCents)}</dd></div>
              <div><dt>{t('small_banquet')}</dt><dd>{formatSum(one.smallBanquetCents)}</dd></div>
              <div><dt>{t('dining')}</dt><dd>{formatSum(one.diningCents)}</dd></div>
              <div><dt>{t('owed')}</dt><dd>{formatSum(one.outstandingCents)}</dd></div>
              <div><dt>{t('spent')}</dt><dd>{one.profit ? formatSum(one.profit.spentCents) : '—'}</dd></div>
              <div>
                <dt>{t(one.profit && one.profit.balanceCents < 0 ? 'loss' : 'profit')}</dt>
                <dd className={one.profit ? (one.profit.balanceCents < 0 ? 'co-loss' : 'co-income') : 'co-hint'}>
                  {one.profit ? formatSum(one.profit.balanceCents) : t('not_kept')}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ol>
    </section>
  );
}
