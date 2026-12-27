import { useState } from 'react';
import { CH, ChartLegend, ColumnChart, RankedBars } from '../components/charts/Charts';
import { monthLabel, spansYears } from '../components/charts/chartGeometry';
import { StickyHScroll } from '../components/ui/StickyHScroll';
import type { HallFigures, HallRow, HallsReport, HallsRestaurant } from '../services/report.service';
import { formatUsd } from '../utils/ledgerMoney';
import type { Locale, TranslationKey } from '../utils/translate';

/**
 * Revenue and spending by restaurant, and by hall inside each one.
 *
 * A restaurant's rows always add up to its total: the halls, then what belongs
 * to no one hall, then the dining room's orders. The middle row is what keeps
 * the halls honest, so it is shown whenever it holds anything.
 */

type T = (key: TranslationKey, params?: Record<string, string | number>) => string;
type Fmt = (tiyin: number) => string;
type Common = { t: T; locale: Locale; money: Fmt; shortMoney: Fmt; usd: boolean };

const DEPARTMENT: Record<string, TranslationKey> = {
  NAHOR: 'dept_nahor', FOTIHA: 'dept_fotiha', TUI: 'dept_tui', OTHERS: 'dept_others', DAY: 'rep_extras',
};
const count = (n: number) => n.toLocaleString('ru-RU');
const hasAny = (one: HallFigures) =>
  one.count > 0 || one.profit.revenueCents !== 0 || one.profit.spentCents !== 0
  || one.profit.revenueUsdCents !== 0 || one.profit.spentUsdCents !== 0;

export function HallsSection({ data, ...common }: { data: HallsReport } & Omit<Common, 'usd'>) {
  const { t } = common;
  const usd = data.hasUsd;
  const many = data.restaurants.length > 1;
  const [open, setOpen] = useState<string | null>(data.restaurants[0]?.id ?? null);

  return (
    <>
      <style>{CSS}</style>
      <aside className="rep-notice is-info">
        <strong>{t('rep_halls_note_title')}</strong>
        <p>{t('rep_halls_note')}</p>
      </aside>

      {many && (
        <section className="adm-card rep-panel">
          <h3 className="adm-heading" style={{ margin: 0 }}>{t('rep_halls_compare')}</h3>
          <PairBars t={t} money={common.shortMoney} rows={data.restaurants.map((one) => ({
            key: one.id, name: one.name, revenue: one.total.revenueCents, spent: one.hasLedger ? one.total.spentCents : null,
          }))} />
          <StickyHScroll>
            <table className="rep-table">
              <Head t={t} first={t('rep_restaurant')} />
              <tbody>
                {data.restaurants.map((one) => (
                  <tr key={one.id}>
                    <td>{one.name}</td>
                    <td className="num">{count(one.total.count)}</td>
                    <td className="num">{count(one.total.guests)}</td>
                    <Figures {...common} usd={usd} total={one.total} ledger={one.hasLedger} />
                  </tr>
                ))}
              </tbody>
            </table>
          </StickyHScroll>
        </section>
      )}

      {data.restaurants.map((one) => {
        const shown = !many || open === one.id;
        return (
          <section key={one.id} className="adm-card rep-panel">
            {many ? (
              <button type="button" className="hal-toggle" aria-expanded={shown} onClick={() => setOpen(shown ? null : one.id)}>
                <span>{one.name}</span>
                <span className="hal-toggle-sum">{common.money(one.total.revenueCents)}</span>
                <span aria-hidden="true">{shown ? '▴' : '▾'}</span>
              </button>
            ) : <h3 className="adm-heading" style={{ margin: 0 }}>{one.name}</h3>}
            {shown && <Restaurant one={one} {...common} usd={usd} />}
          </section>
        );
      })}
    </>
  );
}

function Restaurant({ one, ...common }: { one: HallsRestaurant } & Common) {
  const { t, money, shortMoney, usd } = common;
  const [picked, setPicked] = useState<string | null>(null);
  const spent = (figures: HallFigures) => (one.hasLedger ? figures.profit.spentCents : null);
  const showNone = hasAny(one.noHall);
  const orders = {
    revenueCents: one.orders.revenueCents, spentCents: 0, balanceCents: one.orders.revenueCents, marginPct: null,
    revenueUsdCents: 0, spentUsdCents: 0, balanceUsdCents: 0,
  };
  const detail = one.halls.find((hall) => hall.id === picked) ?? null;

  const row = (key: string, name: string, figures: HallFigures, hall?: HallRow) => (
    <tr key={key}>
      <td>
        <button type="button" className="hal-name" aria-expanded={picked === key} onClick={() => setPicked(picked === key ? null : key)}>
          <span aria-hidden="true">{picked === key ? '▾' : '▸'}</span> {name}
        </button>
        {hall?.section === 'SMALL_BANQUET' && <span className="rep-pill">{t('rep_section_small')}</span>}
        {hall?.kind === 'OUTDOOR' && <span className="rep-pill">{t('rep_kind_outdoor')}</span>}
        {hall && !hall.isActive && <span className="rep-pill is-off">{t('rep_retired')}</span>}
      </td>
      <td className="num">{count(figures.count)}</td>
      <td className="num">{count(figures.guests)}</td>
      <Figures {...common} total={{ ...figures.profit, marginPct: figures.marginPct }} ledger={one.hasLedger} />
    </tr>
  );

  return (
    <>
      {!one.hasLedger && (
        <aside className="rep-notice is-warn"><p>{t('rep_hall_ledger_missing')}</p></aside>
      )}
      <div className="rep-stats">
        <Tile label={t('rep_revenue')} value={money(one.total.revenueCents)} swatch={CH.revenue}
          sub={usd ? formatUsd(one.total.revenueUsdCents) : undefined} />
        <Tile label={t('rep_spent')} value={one.hasLedger ? money(one.total.spentCents) : '—'} swatch={CH.spend}
          sub={usd ? formatUsd(one.total.spentUsdCents) : undefined} />
        <Tile label={one.total.balanceCents < 0 ? t('rep_loss') : t('rep_profit')} value={one.hasLedger ? money(one.total.balanceCents) : '—'}
          sub={usd ? formatUsd(one.total.balanceUsdCents) : undefined} />
        <Tile label={t('rep_margin')} value={one.hasLedger && one.total.marginPct !== null ? `${one.total.marginPct}%` : '—'} />
      </div>

      <PairBars t={t} money={shortMoney} rows={[
        ...one.halls.map((hall) => ({ key: hall.id, name: hall.name, revenue: hall.profit.revenueCents, spent: spent(hall) })),
        ...(showNone ? [{ key: 'none', name: t('rep_no_hall'), revenue: one.noHall.profit.revenueCents, spent: spent(one.noHall) }] : []),
        ...(one.orders.count > 0 ? [{ key: 'orders', name: t('rep_src_orders'), revenue: one.orders.revenueCents, spent: null }] : []),
      ]} />

      <StickyHScroll>
        <table className="rep-table">
          <Head t={t} first={t('rep_hall')} />
          <tbody>
            {one.halls.map((hall) => row(hall.id, hall.name, hall, hall))}
            {showNone && row('none', t('rep_no_hall'), one.noHall)}
            {one.orders.count > 0 && (
              <tr>
                <td>{t('rep_src_orders')} ({count(one.orders.count)})</td>
                <td className="num">—</td><td className="num">—</td>
                <Figures {...common} total={orders} ledger={false} />
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td>{t('rep_total')}</td>
              <td className="num">{count(one.total.count)}</td>
              <td className="num">{count(one.total.guests)}</td>
              <Figures {...common} total={one.total} ledger={one.hasLedger} />
            </tr>
          </tfoot>
        </table>
      </StickyHScroll>

      {detail && <Detail name={detail.name} figures={detail} hall={detail} ledger={one.hasLedger} {...common} />}
      {picked === 'none' && <Detail name={t('rep_no_hall')} figures={one.noHall} ledger={one.hasLedger} {...common} />}
    </>
  );
}

/** One hall in full: where its money came from, what it went on, and when. */
function Detail({ name, figures, hall, ledger, t, locale, money, shortMoney, usd }: {
  name: string; figures: HallFigures; hall?: HallRow; ledger: boolean;
} & Common) {
  const { profit } = figures;
  const months = figures.byMonth.map((one) => one.month);
  const bars = (rows: [TranslationKey, number, number][]) => rows
    .filter(([, sum, dollars]) => sum !== 0 || dollars !== 0)
    .map(([key, sum, dollars]) => ({
      key, name: t(key), value: sum, display: money(sum), sub: dollars !== 0 ? formatUsd(dollars) : undefined,
    }));

  return (
    <div className="hal-detail" role="region" aria-label={name}>
      <h4>{name}</h4>
      <div className="rep-stats">
        <Tile label={t('rep_invoiced')} value={money(figures.invoicedCents)} />
        <Tile label={t('rep_collected')} value={money(figures.collectedCents)} />
        <Tile label={t('rep_outstanding')} value={money(figures.outstandingCents)} />
        {hall && <Tile label={t('rep_per_guest')} value={hall.revenuePerGuestCents > 0 ? money(hall.revenuePerGuestCents) : '—'} />}
        {hall && <Tile label={t('rep_capacity')} value={hall.capacity ? count(hall.capacity) : '—'}
          sub={hall.fillPct !== null ? `${t('rep_fill')}: ${hall.fillPct}%` : undefined} />}
      </div>
      <div className="rep-two">
        <div className="hal-block">
          <h5>{t('rep_revenue_sources')}</h5>
          <RankedBars color={CH.revenue} emptyLabel={t('rep_no_data')} rows={bars([
            ['rep_src_guests', profit.guestsRevenueCents, profit.guestsRevenueUsdCents],
            ['rep_src_services', profit.servicesRevenueCents, profit.servicesRevenueUsdCents],
          ])} />
        </div>
        {ledger && (
          <div className="hal-block">
            <h5>{t('rep_spend_breakdown')}</h5>
            <RankedBars color={CH.spend} emptyLabel={t('rep_no_data')} rows={bars([
              ['rep_products', profit.productsCents, profit.productsUsdCents],
              ['rep_salaries', profit.salariesCents, profit.salariesUsdCents],
              ['rep_additionals', profit.additionalsCents, profit.additionalsUsdCents],
              ['rep_extras', profit.extrasCents, profit.extrasUsdCents],
            ])} />
          </div>
        )}
      </div>
      {months.length > 1 && (
        <div className="hal-block">
          <h5>{t('rep_by_month')}</h5>
          <ChartLegend series={[{ label: t('rep_revenue'), color: CH.revenue }, { label: t('rep_spent'), color: CH.spend }]} />
          <ColumnChart
            categories={months.map((month) => monthLabel(month, locale, spansYears(months)))}
            series={[
              { key: 'rev', label: t('rep_revenue'), color: CH.revenue, values: figures.byMonth.map((one) => Math.max(0, one.revenueCents)) },
              { key: 'spend', label: t('rep_spent'), color: CH.spend, values: figures.byMonth.map((one) => one.spentCents) },
            ]}
            format={shortMoney} height={180} emptyLabel={t('rep_no_data')}
            tipTitle={(index) => monthLabel(months[index], locale, true)}
          />
        </div>
      )}
      {figures.byDepartment.length > 0 && (
        <div className="hal-block">
          <h5>{t('rep_by_time')}</h5>
          <StickyHScroll>
            <table className="rep-table">
              <thead><tr>
                <th>{t('rep_by_time')}</th>
                <th className="num">{t('rep_revenue')}</th>
                <th className="num">{t('rep_spent')}</th>
                <th className="num">{t('rep_profit')}</th>
              </tr></thead>
              <tbody>
                {figures.byDepartment.map((one) => (
                  <tr key={one.type}>
                    <td>{t(DEPARTMENT[one.type] ?? 'dept_others')}</td>
                    <Amount cents={one.revenueCents} dollars={one.revenueUsdCents} money={money} usd={usd} />
                    <Amount cents={one.spentCents} dollars={one.spentUsdCents} money={money} usd={usd} />
                    <Amount cents={one.balanceCents} dollars={one.balanceUsdCents} money={money} usd={usd} signed />
                  </tr>
                ))}
              </tbody>
            </table>
          </StickyHScroll>
        </div>
      )}
    </div>
  );
}

const Head = ({ t, first }: { t: T; first: string }) => (
  <thead><tr>
    <th>{first}</th>
    <th className="num">{t('rep_bookings')}</th>
    <th className="num">{t('guests')}</th>
    <th className="num">{t('rep_revenue')}</th>
    <th className="num">{t('rep_spent')}</th>
    <th className="num">{t('rep_profit')}</th>
    <th className="num">{t('rep_margin')}</th>
  </tr></thead>
);

/** Revenue, spending, profit and margin. Without a ledger only the first is known. */
const Figures = ({ total, ledger, money, usd }: {
  total: {
    revenueCents: number; spentCents: number; balanceCents: number; marginPct: number | null;
    revenueUsdCents: number; spentUsdCents: number; balanceUsdCents: number;
  };
  ledger: boolean;
} & Common) => (
  <>
    <Amount cents={total.revenueCents} dollars={total.revenueUsdCents} money={money} usd={usd} />
    {ledger ? (
      <>
        <Amount cents={total.spentCents} dollars={total.spentUsdCents} money={money} usd={usd} />
        <Amount cents={total.balanceCents} dollars={total.balanceUsdCents} money={money} usd={usd} signed />
        <td className="num">{total.marginPct === null ? '—' : `${total.marginPct}%`}</td>
      </>
    ) : <><td className="num">—</td><td className="num">—</td><td className="num">—</td></>}
  </>
);

/** The dollars go on a line of their own: there is no rate, so they are never one amount. */
const Amount = ({ cents, dollars, money, usd, signed }: {
  cents: number; dollars: number; money: Fmt; usd: boolean; signed?: boolean;
}) => {
  const ink = (value: number) => (signed ? { color: value >= 0 ? CH.revenue : CH.loss } : undefined);
  return (
    <td className="num">
      <span style={ink(cents)}>{money(cents)}</span>
      {usd && dollars !== 0 && <small className="hal-usd" style={ink(dollars)}>{formatUsd(dollars)}</small>}
    </td>
  );
};

const Tile = ({ label, value, sub, swatch }: { label: string; value: string; sub?: string; swatch?: string }) => (
  <div className="hal-tile">
    <span className="adm-label" style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {swatch && <span className="ch-key" style={{ background: swatch }} aria-hidden="true" />}
      {label}
    </span>
    <strong className="rep-stat-value">{value}</strong>
    {sub && <span className="rep-note">{sub}</span>}
  </div>
);

/** Two bars per name on one scale. HTML rather than SVG, because hall names are long. */
function PairBars({ rows, t, money }: {
  rows: { key: string; name: string; revenue: number; spent: number | null }[]; t: T; money: Fmt;
}) {
  const highest = Math.max(0, ...rows.flatMap((one) => [one.revenue, one.spent ?? 0]));
  if (highest <= 0) return <p className="rep-note" style={{ margin: 0 }}>{t('rep_no_data')}</p>;
  const bar = (label: string, value: number, color: string) => (
    <div className="hal-bar" title={`${label}: ${money(value)}`}>
      <span className="hal-track"><span style={{ width: `${Math.max(0, (value / highest) * 100)}%`, background: color }} /></span>
      <span className="hal-bar-value">{money(value)}</span>
    </div>
  );
  return (
    <div className="ch" style={{ display: 'grid', gap: 12 }}>
      <ChartLegend series={[{ label: t('rep_revenue'), color: CH.revenue }, { label: t('rep_spent'), color: CH.spend }]} />
      {rows.map((one) => (
        <div key={one.key} className="hal-pair">
          <span className="hal-pair-name">{one.name}</span>
          {bar(t('rep_revenue'), one.revenue, CH.revenue)}
          {one.spent !== null && bar(t('rep_spent'), one.spent, CH.spend)}
        </div>
      ))}
    </div>
  );
}

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const CSS = `
.hal-toggle {
  display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0;
  background: none; border: 0; cursor: pointer; text-align: left;
  color: #f1f5f9; font: inherit; font-size: 16px; font-weight: 700;
}
.hal-toggle > span:first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.hal-toggle-sum { font-size: 13.5px; font-variant-numeric: tabular-nums; color: rgba(226,232,240,0.8); }
.hal-tile { display: grid; gap: 3px; align-content: start; padding: 11px 13px; border-radius: 10px;
  border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.025); }
.hal-pair { display: grid; gap: 2px; min-width: 0; }
.hal-pair-name { font-size: 13px; color: var(--ch-ink); overflow-wrap: anywhere; margin-bottom: 2px; }
.hal-bar { display: grid; grid-template-columns: minmax(0, 1fr) 84px; gap: 10px; align-items: center; }
.hal-track { display: block; height: 9px; }
.hal-track span { display: block; height: 100%; min-width: 2px; border-radius: 0 4px 4px 0; }
.hal-bar-value { font-size: 12px; font-weight: 700; color: var(--ch-ink); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.hal-name { background: none; border: 0; padding: 6px 0; min-height: 32px; cursor: pointer; color: inherit; font: inherit; font-weight: 700; text-align: left; }
.hal-name:hover { color: var(--adm-accent); }
.hal-name:focus-visible, .hal-toggle:focus-visible { outline: 2px solid var(--adm-accent); outline-offset: 2px; }
.hal-usd { display: block; font-size: 11.5px; color: rgba(226,232,240,0.7); }
.rep-table tfoot td { font-weight: 800; color: #f8fafc; border-top: 1px solid rgba(var(--adm-accent-rgb),0.4); border-bottom: 0; }
.hal-detail { display: grid; gap: 14px; grid-template-columns: minmax(0, 1fr); padding: 14px; border-radius: 12px;
  border: 1px solid rgba(var(--adm-accent-rgb),0.35); background: rgba(var(--adm-bg-rgb),0.45); }
.hal-detail h4 { margin: 0; font-size: 16px; color: #f8fafc; }
.hal-block { display: grid; gap: 10px; align-content: start; grid-template-columns: minmax(0, 1fr); }
.hal-block h5 { margin: 0; font-size: 13px; color: rgba(226,232,240,0.85); }
`;
