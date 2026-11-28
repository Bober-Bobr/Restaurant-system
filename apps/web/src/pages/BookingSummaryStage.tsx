import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { menuService } from '../services/menu.service';
import { eventService } from '../services/event.service';
import { dishName } from '../utils/menuI18n';
import { formatSum, parseSumToTiyin } from '../utils/currency';
import { MoneyInput } from '../components/ui/MoneyInput';
import { ENTERTAINMENT_TIERS_CENTS, SERVICE_CHARGE_PERCENT, diningSummary } from '../utils/diningCharges';
import type { Locale, translate } from '../utils/translate';
import type { OrderDraft } from './SmallBanquetOrderSheet';

type TFn = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => string;

/**
 * The booking wizard's LAST stage: everything chosen, on one page, with the
 * total set large — the figure the host is about to agree to.
 *
 * Two endings use it:
 *
 *   · a SERVICE ORDER. The dishes come from the basket (stage 4, not yet sent);
 *     the 15% service charge is added automatically; and the show-and-music
 *     tier is asked here and is REQUIRED — Confirm stays disabled, and says
 *     why, until one is picked. Confirming is what places the order.
 *   · "DECIDE LATER". The booking already exists with no menu, so this is a
 *     read-back with no money on it, and Done leaves.
 *
 * A banquet's summary is the kiosk's own Summary page, which is where its
 * package is priced; this page is not used there.
 *
 * The booking itself is read back from the server (its tables, its area),
 * because that — not the wizard's draft — is what was actually saved.
 */
export const BookingSummaryStage = ({
  mode, eventNumber, name, phone, when, guests, order, rateCents, onRate, depositText, onDeposit,
  steps, t, locale, busy, error, onBack, onConfirm, onDone,
}: {
  mode: 'dining' | 'skip';
  eventNumber: number;
  name: string;
  phone: string;
  when: string;
  guests: number;
  /** The basket, for a service order. */
  order: OrderDraft | null;
  /** The chosen show-and-music rate per guest, in tiyin; null = not chosen. */
  rateCents: number | null;
  onRate: (cents: number) => void;
  /**
   * The deposit, as typed (so'm, grouped). Optional, as on the banquet
   * Summary: money taken now, deducted from the total to give what is due.
   */
  depositText: string;
  onDeposit: (text: string) => void;
  steps: ReactNode;
  t: TFn;
  locale: Locale;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: () => void;
  onDone: () => void;
}) => {
  const { data: event } = useQuery({
    queryKey: ['event', eventNumber],
    queryFn: () => eventService.get(eventNumber),
  });
  // The basket's own query key, so the menu is already in the cache.
  const { data: menuItems = [] } = useQuery({
    queryKey: ['sbo-menu'],
    queryFn: () => menuService.list('smallBanquet'),
    enabled: mode === 'dining',
  });

  const lines = useMemo(() => {
    if (!order) return [];
    const byId = new Map(menuItems.map((item) => [item.id, item]));
    return Object.entries(order.lines)
      .filter(([, quantity]) => quantity > 0)
      .map(([id, quantity]) => {
        const item = byId.get(id);
        return { id, name: item ? dishName(item, locale) : '…', quantity, unit: item?.priceCents ?? 0 };
      });
  }, [order, menuItems, locale]);

  const dishesCents = lines.reduce((sum, line) => sum + line.quantity * line.unit, 0);
  const money = diningSummary(dishesCents, rateCents, guests);
  const depositCents = parseSumToTiyin(depositText) ?? 0;
  // More than the evening costs would leave the booking owing the customer.
  const depositTooMuch = depositCents > money.totalCents;
  const amountDueCents = Math.max(0, money.totalCents - depositCents);

  const tables = event?.wholeHall
    ? t('sum_whole_area')
    : (event?.floorTables ?? []).map((ft) => ft.floorTable?.label ?? '?').join(', ') || '—';

  const facts: [string, string][] = [
    [t('sum_number'), `#${eventNumber}`],
    [t('customer_name'), name || '—'],
    [t('customer_phone'), phone || '—'],
    [t('sum_when'), when],
    [t('sum_area'), event?.hall?.name ?? '—'],
    [t('sum_tables'), tables],
    [t('sum_guests'), String(guests)],
  ];

  return (
    <main className="bw-page bws-page">
      {steps}

      <div className="bws-grid">
        <div className="bws-col">
          <section className="adm-card bws-card" aria-labelledby="bws-booking">
            <h2 id="bws-booking" className="bws-heading">{t('sum_booking')}</h2>
            <dl className="bws-facts">
              {facts.map(([label, value]) => (
                <div key={label} className="bws-fact"><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          </section>

          {mode === 'dining' ? (
            <>
              <section className="adm-card bws-card" aria-labelledby="bws-menu">
                <div className="bws-head-row">
                  <h2 id="bws-menu" className="bws-heading">{t('sum_menu')}</h2>
                  <button type="button" className="adm-btn-ghost" onClick={onBack}>‹ {t('sum_change_menu')}</button>
                </div>
                <ul className="bws-lines">
                  {lines.map((line) => (
                    <li key={line.id}>
                      <span className="bws-line-name">{line.name}
                        <span className="bws-line-qty">{line.quantity} × {formatSum(line.unit)}</span>
                      </span>
                      <strong>{formatSum(line.quantity * line.unit)}</strong>
                    </li>
                  ))}
                </ul>
                {order?.comment.trim() && (
                  <p className="bws-note"><span>{t('sum_comment')}:</span> {order.comment.trim()}</p>
                )}
              </section>

              {/* REQUIRED: the booking cannot be confirmed without a tier. */}
              <section className={`adm-card bws-card${rateCents == null ? ' is-waiting' : ''}`} aria-labelledby="bws-show">
                <h2 id="bws-show" className="bws-heading">{t('sum_show')} *</h2>
                <p className="bw-sub">{t('sum_show_sub')}</p>
                <div className="bws-tiers" role="radiogroup" aria-labelledby="bws-show">
                  {ENTERTAINMENT_TIERS_CENTS.map((cents) => (
                    <button key={cents} type="button" role="radio" aria-checked={rateCents === cents}
                      className={`bws-tier${rateCents === cents ? ' is-on' : ''}`}
                      onClick={() => onRate(cents)}>
                      <strong>{formatSum(cents)}</strong>
                      <span>{t('sum_show_per_guest')}</span>
                      <span className="bws-tier-total">= {formatSum(cents * guests)}</span>
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <section className="adm-card bws-card">
              <h2 className="bws-heading">{t('sum_menu')}</h2>
              <p className="bw-sub">{t('sum_menu_later')}</p>
            </section>
          )}
        </div>

        {/* The total — the page's one big figure. */}
        <aside className="adm-card bws-card bws-total-card" aria-labelledby="bws-total">
          {mode === 'dining' ? (
            <>
              <dl className="bws-sum">
                <div><dt>{t('sum_dishes')}</dt><dd>{formatSum(money.dishesCents)}</dd></div>
                <div><dt>{t('sum_service_charge', { percent: SERVICE_CHARGE_PERCENT })}</dt><dd>{formatSum(money.serviceChargeCents)}</dd></div>
                <div>
                  <dt>{money.entertainment
                    ? t('sum_show_line', { guests: money.entertainment.guests, rate: formatSum(money.entertainment.ratePerPersonCents) })
                    : t('sum_show')}</dt>
                  <dd>{money.entertainment ? formatSum(money.entertainment.totalCents) : '—'}</dd>
                </div>
              </dl>
              <p id="bws-total" className="bws-total-label">{t('sum_total')}</p>
              <p className="bws-total" aria-live="polite">{formatSum(money.totalCents)}</p>

              <label className="bws-deposit">
                <span>{t('sum_deposit')}</span>
                <span className="bws-deposit-row">
                  <MoneyInput className="adm-input" value={depositText} onChange={onDeposit}
                    placeholder="0" aria-invalid={depositTooMuch} />
                  <span>so'm</span>
                </span>
                <span className="bw-sub">{t('sum_deposit_hint')}</span>
              </label>
              {depositCents > 0 && !depositTooMuch && (
                <dl className="bws-sum bws-due">
                  <div><dt>{t('sum_deposit')}</dt><dd>−{formatSum(depositCents)}</dd></div>
                  <div className="is-due"><dt>{t('amount_due')}</dt><dd>{formatSum(amountDueCents)}</dd></div>
                </dl>
              )}
              {depositTooMuch && (
                <p className="bws-error" role="alert">{t('sum_deposit_too_much', { amount: formatSum(money.totalCents) })}</p>
              )}
            </>
          ) : (
            <>
              <p id="bws-total" className="bws-total-label">{t('sum_total')}</p>
              <p className="bws-total is-later">{t('sum_total_later')}</p>
            </>
          )}

          {error && <p className="bws-error" role="alert">{error}</p>}
          {mode === 'dining' && rateCents == null && (
            <p className="bws-needed" role="note">{t('sum_show_needed')}</p>
          )}

          <div className="bws-acts">
            {mode === 'dining' ? (
              <>
                <button type="button" className="adm-btn-ghost" onClick={onBack}>‹ {t('bw_back')}</button>
                <button type="button" className="adm-btn-primary"
                  disabled={busy || rateCents == null || lines.length === 0 || depositTooMuch}
                  onClick={onConfirm}>
                  {busy ? t('loading') : t('sum_confirm')}
                </button>
              </>
            ) : (
              <button type="button" className="adm-btn-primary" onClick={onDone}>{t('sum_done')}</button>
            )}
          </div>
        </aside>
      </div>
      <style>{BWS_CSS}</style>
    </main>
  );
};

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const BWS_CSS = `
  .bws-grid { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .bws-col { display: grid; gap: 16px; min-width: 0; }
  .bws-card { padding: 20px !important; display: grid; gap: 12px; min-width: 0; }
  .bws-heading { margin: 0; font-size: 18px; color: var(--adm-title); }
  .bws-head-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
  .bws-head-row .adm-btn-ghost { min-height: 40px; }
  .bws-facts { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
  .bws-fact { min-width: 0; }
  .bws-fact dt { font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: rgba(var(--adm-text-rgb), calc(0.55 + var(--lx-boost, 0))); }
  .bws-fact dd { margin: 2px 0 0; font-size: 15px; font-weight: 600; color: var(--adm-text); overflow-wrap: anywhere; }
  .bws-lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .bws-lines li { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; padding: 6px 0; border-bottom: 1px solid var(--adm-line); }
  .bws-lines li:last-child { border-bottom: 0; }
  .bws-line-name { min-width: 0; overflow-wrap: anywhere; color: var(--adm-text); }
  .bws-line-qty { margin-left: 8px; white-space: nowrap; color: rgba(var(--adm-text-rgb), calc(0.55 + var(--lx-boost, 0))); }
  .bws-lines strong { white-space: nowrap; }
  .bws-note { margin: 0; font-size: 13px; color: var(--adm-text); }
  .bws-note span { font-weight: 700; }
  .bws-card.is-waiting { border-color: rgba(var(--adm-accent-rgb), 0.6) !important; }
  .bws-tiers { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .bws-tier {
    display: grid; gap: 2px; justify-items: start; text-align: left; cursor: pointer;
    min-height: 88px; padding: 12px; border-radius: 6px; color: inherit;
    border: 1px solid var(--adm-line); background: rgba(var(--adm-text-rgb), 0.03);
  }
  .bws-tier strong { font-size: 16px; }
  .bws-tier span { font-size: 12px; color: rgba(var(--adm-text-rgb), calc(0.6 + var(--lx-boost, 0))); }
  .bws-tier .bws-tier-total { margin-top: 4px; font-weight: 700; }
  .bws-tier:hover, .bws-tier:focus-visible { border-color: rgba(var(--adm-accent-rgb), 0.6); }
  .bws-tier.is-on { border-color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.12); box-shadow: inset 0 0 0 1px var(--adm-accent); }
  .bws-total-card { position: sticky; top: 16px; border-top: 4px solid var(--adm-accent) !important; }
  .bws-sum { margin: 0; display: grid; gap: 8px; }
  .bws-sum div { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; }
  .bws-sum dt { color: rgba(var(--adm-text-rgb), calc(0.7 + var(--lx-boost, 0))); min-width: 0; }
  .bws-sum dd { margin: 0; font-weight: 700; white-space: nowrap; color: var(--adm-text); }
  .bws-total-label { margin: 8px 0 0; font-size: 13px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--adm-accent); }
  .bws-total { margin: 0; font-size: 40px; line-height: 1.1; font-weight: 800; color: var(--adm-title); overflow-wrap: anywhere; }
  .bws-deposit { display: grid; gap: 6px; font-size: 13px; font-weight: 700; color: var(--adm-text); }
  .bws-deposit-row { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .bws-deposit-row .adm-input { flex: 1 1 auto; min-width: 0; min-height: 44px; box-sizing: border-box; font-size: 15px; }
  .bws-deposit .bw-sub { font-weight: 400; }
  .bws-due { padding-top: 8px; border-top: 1px solid var(--adm-line); }
  .bws-due .is-due dt, .bws-due .is-due dd { font-size: 16px; font-weight: 800; color: var(--adm-title); }
  .bws-total.is-later { font-size: 18px; font-weight: 600; color: rgba(var(--adm-text-rgb), calc(0.7 + var(--lx-boost, 0))); }
  .bws-needed { margin: 0; padding: 10px 12px; border-radius: 6px; font-size: 13.5px; font-weight: 600; color: var(--adm-text); background: rgba(var(--adm-accent-rgb), 0.12); border: 1px dashed rgba(var(--adm-accent-rgb), 0.7); }
  .bws-error { margin: 0; padding: 10px 12px; border-radius: 6px; font-size: 13.5px; font-weight: 600; color: var(--lx-fca5a5, #fca5a5); background: rgba(220,38,38,0.1); border: 1px solid rgba(220,38,38,0.4); }
  .bws-acts { display: flex; gap: 8px; flex-wrap: wrap; }
  .bws-acts button { min-height: 48px; flex: 1 1 auto; }
  @media (max-width: 900px) {
    .bws-grid { grid-template-columns: minmax(0, 1fr); }
    .bws-total-card { position: static; }
  }
  @media (max-width: 560px) {
    .bws-tiers { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .bws-facts { grid-template-columns: minmax(0, 1fr); }
    .bws-total { font-size: 32px; }
  }
`;
