import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { httpClient } from '../../services/http';
import type { Event } from '../../types/domain';
import { formatSum, groupDigits, parseSumToTiyin } from '../../utils/currency';
import { EVENT_TYPE_KEY, shortWhen } from '../../utils/eventHistory';
import { diningOrderOf, menuKindOf } from '../../utils/eventMenuKind';
import { buildEventExportPayload } from '../../utils/eventPdf';
import { agreedTotalCents, invoiceOutstandingCents, invoicePaidCents, invoiceTotalCents, isDebt, isFullyPaid, owedCents } from '../../utils/invoice';
import { dishName } from '../../utils/menuI18n';
import { translate, type Locale } from '../../utils/translate';
import { AdjustTotal, type AdjustStart } from '../events/AdjustTotal';
import { EventPeople } from '../events/EventPeople';
import { MoneyInput } from '../ui/MoneyInput';
import { billKey, type Bill, type BillActions } from './billsModel';

type TFn = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => string;

// 1,000,000 so'm expressed in tiyin (amounts are stored as tiyin = 1/100 so'm).
const MILLION_TIYIN = 100_000_000;
const roundDownToMillion = (tiyin: number) => Math.floor(tiyin / MILLION_TIYIN) * MILLION_TIYIN;

const STATUS_BADGE: Record<Event['status'], { bg: string; fg: string; border: string; key: Parameters<typeof translate>[0] }> = {
  DRAFT:     { bg: 'rgba(var(--lx-m, 148,163,184), 0.15)', fg: 'var(--lx-cbd5e1, #cbd5e1)', border: 'rgba(var(--lx-m, 148,163,184), 0.3)', key: 'status_draft' },
  CONFIRMED: { bg: 'rgba(34,197,94,0.15)',   fg: 'var(--lx-4ade80, #4ade80)', border: 'rgba(34,197,94,0.3)',  key: 'status_confirmed' },
  CANCELLED: { bg: 'rgba(220,38,38,0.15)',   fg: 'var(--lx-fca5a5, #fca5a5)', border: 'rgba(220,38,38,0.3)',  key: 'status_cancelled' },
  COMPLETED: { bg: 'rgba(37,99,235,0.15)',   fg: 'var(--lx-60a5fa, #60a5fa)', border: 'rgba(37,99,235,0.3)',  key: 'status_completed' },
  MENU_NOT_SELECTED: { bg: 'rgba(245,158,11,0.15)', fg: 'var(--lx-fbbf24, #fbbf24)', border: 'rgba(245,158,11,0.35)', key: 'status_menu_not_selected' },
};

const formatDate = (iso: string, locale: string) => locale === 'uz' ? shortWhen(iso) :
  new Date(iso).toLocaleString(locale === 'ru' ? 'ru-RU' : 'en-US', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });


/**
 * One bill: a row that says who, when, where and how much is left, and opens into
 * the whole invoice with everything that can be done to it.
 */
export const BillCard = ({ event, open, onToggle, actions, onChanged, restaurantName, link, t, locale }: {
  event: Bill;
  open: boolean;
  onToggle: () => void;
  actions: BillActions;
  onChanged: () => void;
  /** Named only where bills of several restaurants are listed together. */
  restaurantName?: string;
  /** Where this booking is found elsewhere in the same app. */
  link?: { to: string; label: string } | null;
  t: TFn; locale: Locale;
}) => {
  const status = STATUS_BADGE[event.status];
  const total = invoiceTotalCents(event);
  const owed = owedCents(event);
  const debt = isDebt(event);
  const overdue = debt && !!event.debtDeadline && new Date(event.debtDeadline).getTime() < Date.now();
  const typeKey = EVENT_TYPE_KEY[event.eventType ?? ''];
  const where = [
    restaurantName, event.hall?.name, event.uid && event.section === 'SMALL_BANQUET' ? t('rep_section_small') : null,
  ].filter(Boolean).join(' · ');

  return (
    <article className={`bill${open ? ' is-open' : ''}${overdue ? ' is-late' : ''}`}>
      <button type="button" className="bill-row" aria-expanded={open} onClick={onToggle}>
        <span className="bill-who">
          <strong><b>#{event.id}</b> {event.customerName?.trim() || '—'}</strong>
          <small>{formatDate(event.eventDate, locale)}{typeKey && ` · ${t(typeKey)}`}</small>
          {where && <small>{where}</small>}
        </span>
        <span className="bill-state">
          <span className="adm-badge" style={{ background: status.bg, color: status.fg, border: `1px solid ${status.border}` }}>{t(status.key)}</span>
          {debt && <span className="adm-badge bill-debt">{overdue ? `⚠ ${t('debt_overdue')}` : t('debt')}</span>}
        </span>
        <span className="bill-money">
          <strong>{formatSum(total)}</strong>
          <small className={owed > 0 ? 'is-owed' : undefined}>
            {event.status === 'CANCELLED' ? '—' : owed > 0 ? `${t('bill_left')}: ${formatSum(owed)}` : t('ledger_paid')}
          </small>
        </span>
        <span className="bill-chevron" aria-hidden>{open ? '▴' : '▾'}</span>
      </button>
      {open && <BillDetails event={event} actions={actions} onChanged={onChanged} link={link} t={t} locale={locale} />}
    </article>
  );
};

const BillDetails = ({ event, actions, onChanged, link, t, locale }: {
  event: Bill; actions: BillActions; onChanged: () => void; link?: { to: string; label: string } | null; t: TFn; locale: Locale;
}) => {
  // ── The printed invoice ──
  // The same document the Events page downloads (utils/eventPdf.ts).
  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const { event: full, ...rest } = await actions.printData(event);
      const payload = buildEventExportPayload(full, { ...rest, locale, t });
      const response = await httpClient.post('/public/export/pdf', payload, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const file = document.createElement('a');
      file.href = url;
      file.setAttribute('download', `invoice-${event.id}.pdf`);
      document.body.appendChild(file);
      file.click();
      file.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      window.alert(t('download_failed'));
    } finally {
      setPdfBusy(false);
    }
  };

  // What the server said when it refused something. Somebody else may have
  // changed the bill meanwhile, so it is read again as well.
  const [failed, setFailed] = useState('');
  const refused = (error: unknown) => {
    const response = (error as { response?: { data?: { message?: string } } })?.response;
    setFailed(response?.data?.message || t('something_went_wrong'));
    onChanged();
  };

  // ── Changes to the TOTAL (up or down) ──
  const [adjusting, setAdjusting] = useState<{ start?: AdjustStart } | null>(null);

  const closeMutation = useMutation({ mutationFn: () => actions.close(event), onSuccess: onChanged, onError: refused });
  const [closeBlocked, setCloseBlocked] = useState(false);

  /**
   * Closing an invoice means the money is in; otherwise a debt would vanish from
   * every list of debts while still being owed. The button stays PRESSABLE on an
   * unpaid invoice and says what is missing: a disabled one explains nothing.
   */
  const tryClose = () => {
    if (!isFullyPaid(event)) { setCloseBlocked(true); return; }
    setCloseBlocked(false);
    closeMutation.mutate();
  };

  // ── Partial payments + debt deadline ──
  const [paymentDraft, setPaymentDraft] = useState('');
  const [deadlineDraft, setDeadlineDraft] = useState<string | null>(null);
  const [payError, setPayError] = useState('');

  const addPaymentMutation = useMutation({
    mutationFn: (amountCents: number) => actions.addPayment(event, amountCents),
    onSuccess: () => { setPayError(''); setPaymentDraft(''); onChanged(); },
    // A write that fails has to say so: without this a refused payment looks
    // like a button that does nothing.
    onError: (error: unknown) => {
      const response = (error as { response?: { data?: { message?: string } } })?.response;
      setPayError(response?.data?.message || t('payment_failed'));
      onChanged();
    },
  });

  const removePaymentMutation = useMutation({
    mutationFn: (paymentId: string) => actions.removePayment(event, paymentId), onSuccess: onChanged, onError: refused,
  });
  const deadlineMutation = useMutation({
    mutationFn: (iso: string | null) => actions.setDeadline(event, iso),
    onSuccess: () => { setDeadlineDraft(null); onChanged(); }, onError: refused,
  });

  // A payment larger than what is left would leave the invoice at a negative
  // balance, arrived at by a typo. Refused here AND in the API.
  const [payTooMuch, setPayTooMuch] = useState(false);
  const submitPayment = () => {
    const amountCents = parseSumToTiyin(paymentDraft);
    if (!amountCents || amountCents <= 0 || addPaymentMutation.isPending) return;
    if (amountCents > invoiceOutstandingCents(event)) { setPayTooMuch(true); return; }
    setPayTooMuch(false);
    setPayError('');
    addPaymentMutation.mutate(amountCents);
  };

  const saveDeadline = () => {
    if (deadlineDraft === null || deadlineMutation.isPending) return;
    // End of the chosen day, local time — the debt is overdue after this moment.
    deadlineMutation.mutate(deadlineDraft ? new Date(`${deadlineDraft}T23:59:59`).toISOString() : null);
  };

  const agreed = agreedTotalCents(event);
  const tableRate = (event.tableCategory?.ratePerPerson ?? 0) * event.guestCount;
  const dishes = (event.selections ?? []).reduce((sum, s) => sum + s.quantity * s.unitPriceCents, 0);
  const exactTotal = invoiceTotalCents(event);
  // Rounding is a change to the total like any other, so it is RECORDED.
  const roundOff = exactTotal - roundDownToMillion(exactTotal);
  const canRound = roundOff > 0 && exactTotal - roundOff > 0 && exactTotal - roundOff >= invoicePaidCents(event);
  const deposit = event.depositCents ?? 0;
  const payments = event.payments ?? [];
  const amountDue = invoiceOutstandingCents(event);
  const debt = isDebt(event);
  const deadlineShown = deadlineDraft ?? (event.debtDeadline ? localDay(event.debtDeadline) : '');
  const overdue = debt && !!event.debtDeadline && new Date(event.debtDeadline).getTime() < Date.now();
  const isPaid = event.status === 'COMPLETED';
  const isCancelled = event.status === 'CANCELLED';
  const adjustments = event.adjustments ?? [];
  const adjustOpen = adjusting !== null;

  return (
    <div className="bill-body">
        {event.customerPhone && <p className="bill-phone"><a href={`tel:${event.customerPhone}`}>{event.customerPhone}</a></p>}
        {/* Breakdown + total */}
        <div style={{ borderTop: '1px solid rgba(var(--lx-w, 255,255,255), 0.06)', paddingTop: 12, display: 'grid', gap: 6 }}>
          {menuKindOf(event) === 'dining' ? (
            // A service order (à la carte) has no table package and no
            // "additional" dishes — it IS its dishes. So the bill lists
            // them, each with its price, and the total below adds up.
            <DiningLines event={event} t={t} locale={locale} />
          ) : (
            <>
              {/* The agreed total already holds the extras, services and any
                  discount, so package × guests would not add up to it. */}
              {agreed !== null ? (
                <Row label={`${t('bill_agreed')}${event.tableCategory ? ` — ${event.tableCategory.name}` : ''} (${t('guests')}: ${event.guestCount})`} value={formatSum(agreed)} muted />
              ) : <Row label={`${t('table_package')}${event.tableCategory ? ` — ${event.tableCategory.name}` : ''} (${event.guestCount} × ${formatSum(event.tableCategory?.ratePerPerson ?? 0)})`} value={formatSum(tableRate)} muted />}
              {dishes > 0 && <Row label={`${t('additional_dishes')} (${(event.selections ?? []).length})`} value={formatSum(dishes)} muted />}
            </>
          )}

          {/* Changes to the total: the figure they started from, then
              each one as "before → after" with its reason. */}
          {adjustments.length > 0 && (
            <>
              <Row label={t('inv_total_before')} value={formatSum(adjustments[0].previousTotalCents)} muted />
              <p className="adm-label" style={{ margin: '6px 0 0' }}>{t('inv_adjust_history')}</p>
              {adjustments.map((a) => (
                <div key={a.id} className="inv-adj-row">
                  <div className="inv-adj-top">
                    <span className="inv-adj-when">{formatDate(a.createdAt, locale)}</span>
                    <span className="inv-adj-move">
                      {formatSum(a.previousTotalCents)} → <strong>{formatSum(a.newTotalCents)}</strong>
                    </span>
                    <strong className={a.amountCents >= 0 ? 'inv-adj-up' : 'inv-adj-down'}>
                      {a.amountCents >= 0 ? '+' : '−'}{formatSum(Math.abs(a.amountCents))}
                    </strong>
                  </div>
                  {(a.comment || a.createdBy) && (
                    <p className="inv-adj-note">
                      {a.comment}
                      {a.createdBy && <span> {t('inv_adjust_by', { name: a.createdBy })}</span>}
                    </p>
                  )}
                </div>
              ))}
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, borderTop: '1px solid rgba(var(--lx-w, 255,255,255), 0.06)', paddingTop: 8, marginTop: 2 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--lx-e2e8f0, #e2e8f0)' }}>{t('billable_total')}</span>
            <span style={{ textAlign: 'right' }}>
              <span style={{ fontSize: 17, fontWeight: 800, color: 'var(--adm-accent)' }}>{formatSum(exactTotal)}</span>
            </span>
          </div>

          {/* Deposit + recorded partial payments */}
          {deposit > 0 && <Row label={t('deposit')} value={`−${formatSum(deposit)}`} muted />}
          {payments.map((p) => (
            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, fontSize: 13 }}>
              <span style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.6 + var(--lx-boost, 0)))' }}>
                {t('payment')} · {formatDate(p.createdAt, locale)} · <strong style={{ color: 'var(--lx-e2e8f0, #e2e8f0)' }}>{p.createdBy || t('hist_unknown')}</strong>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
                <span style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0)))', fontWeight: 600 }}>−{formatSum(p.amountCents)}</span>
                {!isCancelled && (
                  <button
                    type="button"
                    onClick={() => { if (window.confirm(t('bill_remove_payment', { amount: formatSum(p.amountCents) }))) removePaymentMutation.mutate(p.id); }}
                    disabled={removePaymentMutation.isPending}
                    title={t('delete')} aria-label={t('delete')}
                    style={{
                      width: 44, height: 44, borderRadius: 10, cursor: 'pointer', lineHeight: 1,
                      background: 'rgba(220,38,38,0.12)', color: 'var(--lx-fca5a5, #fca5a5)',
                      border: '1px solid rgba(220,38,38,0.3)', fontSize: 18, padding: 0,
                    }}
                  >×</button>
                )}
              </span>
            </div>
          ))}

          {/* Amount still due after deposit + installments */}
          {(deposit > 0 || payments.length > 0) && !isCancelled && !isPaid && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, borderTop: '1px solid rgba(var(--lx-w, 255,255,255), 0.06)', paddingTop: 8, marginTop: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--lx-e2e8f0, #e2e8f0)' }}>{t('amount_due')}</span>
              <span style={{ fontSize: 17, fontWeight: 800, color: amountDue === 0 ? 'var(--lx-4ade80, #4ade80)' : debt ? 'var(--lx-fca5a5, #fca5a5)' : 'var(--lx-e2e8f0, #e2e8f0)' }}>
                {formatSum(amountDue)}
              </span>
            </div>
          )}

          {/* Record a new partial payment */}
          {!isCancelled && !isPaid && amountDue > 0 && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
              <MoneyInput
                className=""
                placeholder={t('payment_amount')}
                value={paymentDraft}
                onChange={(next) => setPaymentDraft(next)}
                onKeyDown={(e) => { if (e.key === 'Enter') submitPayment(); }}
                style={{
                  width: 190, height: 44, padding: '0 12px', borderRadius: 10, fontSize: 15,
                  background: 'rgba(var(--lx-w, 255,255,255), 0.05)', color: 'var(--lx-e2e8f0, #e2e8f0)',
                  border: '1px solid rgba(var(--lx-w, 255,255,255), 0.12)', outline: 'none',
                }}
              />
              <span style={{ fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>so'm</span>
              <button
                type="button"
                className="adm-btn-ghost"
                onClick={() => submitPayment()}
                disabled={addPaymentMutation.isPending || !(parseSumToTiyin(paymentDraft) ?? 0)}
                style={{ fontSize: 13 }}
              >
                + {t('add_payment')}
              </button>
              {/* Settling the invoice is the commonest payment there is, and
                  it is the exact figure printed two lines above — so it is
                  one press rather than a number to copy by hand. */}
              <button
                type="button"
                className="adm-btn-ghost"
                onClick={() => {
                  setPayTooMuch(false);
                  setPaymentDraft(groupDigits(String(Math.round(amountDue / 100))));
                }}
                style={{ fontSize: 13 }}
              >
                {t('pay_the_rest', { amount: formatSum(amountDue) })}
              </button>
            </div>
          )}

          {payError && (
            <p style={{
              margin: '8px 0 0', padding: '9px 12px', borderRadius: 10,
              fontSize: 13, fontWeight: 600, color: 'var(--lx-fca5a5, #fca5a5)',
              background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.35)',
            }}>
              {payError}
            </p>
          )}

          {payTooMuch && (
            <p style={{
              margin: '8px 0 0', padding: '9px 12px', borderRadius: 10,
              fontSize: 13, fontWeight: 600, color: 'var(--lx-fca5a5, #fca5a5)',
              background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.35)',
            }}>
              {t('payment_exceeds_balance', { amount: formatSum(amountDue) })}
            </p>
          )}

          {/* Change the total — up (a reason is required) or down. */}
          {!isCancelled && !isPaid && adjustOpen && (
            <AdjustTotal key={adjusting?.start ? 'round' : 'free'} t={t} totalCents={exactTotal} paidCents={invoicePaidCents(event)}
              start={adjusting?.start}
              save={(amountCents, comment) => actions.addAdjustment(event, amountCents, comment)}
              onClose={() => setAdjusting(null)}
              onSaved={() => { setAdjusting(null); onChanged(); }} />
          )}

          {/* Debt: settlement deadline set by the administrator */}
          {debt && (
            <div style={{
              marginTop: 6, padding: '10px 12px', borderRadius: 10,
              background: overdue ? 'rgba(220,38,38,0.10)' : 'rgba(245,158,11,0.08)',
              border: `1px solid ${overdue ? 'rgba(220,38,38,0.4)' : 'rgba(245,158,11,0.3)'}`,
              display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
            }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: overdue ? 'var(--lx-fca5a5, #fca5a5)' : 'var(--lx-fbbf24, #fbbf24)' }}>
                {overdue
                  ? t('debt_overdue_notice', { amount: formatSum(amountDue) })
                  : t('debt_deadline')}
              </span>
              <input
                type="date"
                value={deadlineShown}
                onChange={(e) => setDeadlineDraft(e.target.value)}
                style={{
                  height: 44, padding: '0 12px', borderRadius: 10, fontSize: 14,
                  background: 'rgba(var(--lx-w, 255,255,255), 0.05)', color: 'var(--lx-e2e8f0, #e2e8f0)',
                  border: '1px solid rgba(var(--lx-w, 255,255,255), 0.12)', outline: 'none', colorScheme: 'dark',
                }}
              />
              <button
                type="button"
                className="adm-btn-ghost"
                onClick={() => saveDeadline()}
                disabled={deadlineMutation.isPending || deadlineDraft === null}
                style={{ fontSize: 13 }}
              >
                {deadlineMutation.isPending ? t('updating') : t('save')}
              </button>
            </div>
          )}
        </div>

        <div style={{ borderTop: '1px solid rgba(var(--lx-w, 255,255,255), 0.06)', paddingTop: 10, marginTop: 12 }}>
          <EventPeople event={event} t={t} historyKey={billKey(event)} load={() => actions.activity(event)} />
        </div>

        {/* Action */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between', flexWrap: 'wrap', borderTop: '1px solid rgba(var(--lx-w, 255,255,255), 0.06)', paddingTop: 14, marginTop: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {!isCancelled && !isPaid && (
              <button type="button" className="adm-btn-ghost" style={{ fontSize: 13 }}
                aria-expanded={adjustOpen}
                onClick={() => setAdjusting(adjustOpen && !adjusting?.start ? null : {})}>
                ± {t('inv_adjust')}
              </button>
            )}
            {!isCancelled && !isPaid && canRound && (
              <button type="button" className="adm-btn-ghost" style={{ fontSize: 13 }}
                onClick={() => setAdjusting({ start: { dir: 'down', amountCents: roundOff, reason: t('rounded_to_million') } })}>
                ↓ {t('round_up_to_million')}
              </button>
            )}
            <button type="button" className="adm-btn-ghost" style={{ fontSize: 13 }}
              disabled={pdfBusy} onClick={() => void downloadPdf()}>
              ⬇ {t('download_pdf')}
            </button>
          </div>
          {isCancelled ? (
            <span style={{ fontSize: 13, fontWeight: 600, color: 'rgba(var(--lx-s, 226,232,240), calc(0.4 + var(--lx-boost, 0)))' }}>—</span>
          ) : isPaid ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--lx-60a5fa, #60a5fa)' }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6L9 17l-5-5" />
              </svg>
              {t('invoice_closed')}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => tryClose()}
              disabled={closeMutation.isPending}
              className="adm-btn-primary"
              style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6L9 17l-5-5" />
              </svg>
              {closeMutation.isPending ? t('closing') : t('close_invoice')}
            </button>
          )}
        </div>

        {/* Says what is missing and how much, rather than only refusing. */}
        {closeBlocked && !isPaid && !isCancelled && (
          <p style={{
            margin: '10px 0 0', padding: '9px 12px', borderRadius: 10,
            fontSize: 13, fontWeight: 600, color: 'var(--lx-fca5a5, #fca5a5)',
            background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.35)',
          }}>
            {t('close_needs_full_payment', { amount: formatSum(amountDue) })}
          </p>
        )}
        {failed && <p className="bill-failed" role="alert">{failed}</p>}
    </div>
  );
};

/** Local `YYYY-MM-DD`: a deadline is the end of a local day, and UTC would show the one before. */
const localDay = (iso: string) => {
  const at = new Date(iso);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
};

/**
 * The dishes on a service-order bill: the order's own snapshot (names and
 * prices as agreed when it was placed), plus anything typed on the Events
 * page. Read from the same two places the total is (utils/invoice.ts), so the
 * lines always add up to the figure under them.
 */
const DiningLines = ({ event, t, locale }: {
  event: Event;
  t: (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => string;
  locale: Locale;
}) => {
  const lines = [
    ...(diningOrderOf(event)?.lines ?? []).map((line, i) => ({
      key: `o${i}`, name: line.name, quantity: line.quantity, unit: line.unitPriceCents,
    })),
    ...(event.selections ?? []).map((sel, i) => ({
      key: `s${i}`,
      name: sel.menuItem ? dishName(sel.menuItem, locale) : '—',
      quantity: sel.quantity, unit: sel.unitPriceCents,
    })),
  ];
  const order = diningOrderOf(event);
  if (lines.length === 0) {
    return <p style={{ margin: 0, fontSize: 13, color: 'rgba(var(--lx-s, 226,232,240), calc(0.55 + var(--lx-boost, 0)))' }}>{t('inv_no_dishes')}</p>;
  }
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {/* The two charges a service order carries on top of its dishes — the
          stored figures, the same ones the total is built from. */}
      {order && (order.serviceChargeCents ?? 0) > 0 && (
        <Row label={t('sum_service_charge', { percent: order.serviceChargePercent ?? 15 })}
          value={formatSum(order.serviceChargeCents ?? 0)} muted order={1} />
      )}
      {order?.entertainment && (
        <Row label={t('sum_show_line', { guests: order.entertainment.guests, rate: formatSum(order.entertainment.ratePerPersonCents) })}
          value={formatSum(order.entertainment.totalCents)} muted order={2} />
      )}
      <p className="adm-label" style={{ margin: '0 0 2px' }}>{t('inv_ordered_dishes')}</p>
      {lines.map((line) => (
        <div key={line.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
          <span style={{ color: 'var(--lx-e2e8f0, #e2e8f0)', minWidth: 0, overflowWrap: 'anywhere' }}>
            {line.name}
            <span style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.55 + var(--lx-boost, 0)))', marginLeft: 6, whiteSpace: 'nowrap' }}>
              {line.quantity} × {formatSum(line.unit)}
            </span>
          </span>
          <span style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.85 + var(--lx-boost, 0)))', fontWeight: 600, whiteSpace: 'nowrap' }}>
            {formatSum(line.quantity * line.unit)}
          </span>
        </div>
      ))}
    </div>
  );
};

const Row = ({ label, value, muted, order }: { label: string; value: string; muted?: boolean; order?: number }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13, order }}>
    <span style={{ color: muted ? 'rgba(var(--lx-s, 226,232,240), 0.6)' : 'var(--lx-e2e8f0, #e2e8f0)' }}>{label}</span>
    <span style={{ color: muted ? 'rgba(var(--lx-s, 226,232,240), 0.75)' : 'var(--lx-e2e8f0, #e2e8f0)', fontWeight: 600, whiteSpace: 'nowrap' }}>{value}</span>
  </div>
);

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
export const INV_CSS = `
  .inv-adj-row { display: grid; gap: 2px; padding: 6px 10px; border-radius: 8px; font-size: 13px;
    background: rgba(var(--lx-w, 255,255,255), 0.03); border: 1px solid rgba(var(--lx-w, 255,255,255), 0.08); }
  .inv-adj-top { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
  .inv-adj-when { color: rgba(var(--lx-s, 226,232,240), calc(0.55 + var(--lx-boost, 0))); font-size: 12px; }
  .inv-adj-move { color: var(--lx-e2e8f0, #e2e8f0); }
  .inv-adj-top > strong { margin-left: auto; white-space: nowrap; }
  .inv-adj-up { color: var(--lx-fbbf24, #fbbf24); }
  .inv-adj-down { color: var(--lx-4ade80, #4ade80); }
  .inv-adj-note { margin: 0; color: rgba(var(--lx-s, 226,232,240), calc(0.8 + var(--lx-boost, 0))); overflow-wrap: anywhere; white-space: pre-wrap; }
  .inv-adj-note span { color: rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0))); }
`;
