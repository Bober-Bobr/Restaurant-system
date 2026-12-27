import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { eventService } from '../../services/event.service';
import { useAuthStore, type AdminRole } from '../../store/auth.store';
import type { Event, EventActivity } from '../../types/domain';
import { formatSum } from '../../utils/currency';
import { changeLines, KIND_KEY, shortWhen } from '../../utils/eventHistory';
import { ROLE_LABEL_KEY } from '../../utils/roleLabels';
import { sectionOfRole } from '../../utils/section';
import type { TranslationKey } from '../../utils/translate';

type TFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

/**
 * Who took a booking, who changed it last and who took the latest payment, with
 * the whole history one press away. Shared by the Events page and the Bills, so
 * the two cannot name different people.
 */
export const EventPeople = ({ event, t, showPayment = false, load, historyKey }: {
  event: Event;
  t: TFn;
  /** The Events list has no payments of its own to put a name beside; the Bills page has. */
  showPayment?: boolean;
  /** Where the history is read from, for a booking the caller cannot reach by its number. */
  load?: () => Promise<EventActivity[]>;
  /** What tells it from another booking: numbers repeat between restaurants. */
  historyKey?: string;
}) => {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const paid = showPayment ? (event.payments ?? []).at(-1) : undefined;
  const close = () => { setOpen(false); button.current?.focus(); };

  return (
    <div className="ev-people">
      <Line label={t('hist_created')} name={event.createdBy} when={event.createdAt} t={t} />
      {event.lastChangedBy && <Line label={t('hist_changed')} name={event.lastChangedBy} when={event.lastChangedAt} t={t} />}
      {paid && <Line label={t('hist_paid')} name={paid.createdBy} when={paid.createdAt} extra={formatSum(paid.amountCents)} t={t} />}
      <button ref={button} type="button" className="ev-people-more" onClick={() => setOpen(true)} aria-haspopup="dialog">
        {t('hist_open')}
      </button>
      {open && <HistoryDialog event={event} t={t} onClose={close} load={load} historyKey={historyKey} />}
      <style>{PEOPLE_CSS}</style>
    </div>
  );
};

const Line = ({ label, name, when, extra, t }: {
  label: string; name?: string | null; when?: string | null; extra?: string; t: TFn;
}) => (
  <p className="ev-people-line">
    <span className="ev-people-label">{label}</span>{' '}
    {/* A booking made before names were recorded says so, rather than nothing. */}
    <strong className={name ? undefined : 'is-unknown'}>{name || t('hist_unknown')}</strong>
    {extra && <span className="ev-people-extra">{extra}</span>}
    {when && <span className="ev-people-when">{shortWhen(when)}</span>}
  </p>
);

const HistoryDialog = ({ event, t, onClose, load, historyKey }: {
  event: Event; t: TFn; onClose: () => void; load?: () => Promise<EventActivity[]>; historyKey?: string;
}) => {
  const role = useAuthStore((s) => s.role);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['event-activity', historyKey ?? event.id],
    queryFn: load ?? (() => eventService.activity(event.id)),
    // Opened to see what just happened, so never from a stale copy.
    staleTime: 0,
  });

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = before; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // In the body, so nothing above it can clip it; it carries the section's
  // colours itself, since it has left the layout that sets them.
  return createPortal(
    <div className={sectionOfRole(role) === 'SMALL_BANQUET' ? 'svr-theme ev-hist' : 'ev-hist'}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ev-hist-card" role="dialog" aria-modal="true" aria-label={t('hist_title', { number: event.id })}>
        <header>
          <div>
            <h2>{t('hist_title', { number: event.id })}</h2>
            <p>{event.customerName}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t('bw_close')}>✕</button>
        </header>
        {isLoading && <p className="ev-hist-note">…</p>}
        {isError && <p className="ev-hist-note" role="alert">{t('hist_failed')}</p>}
        <ol>
          {(data ?? []).map((row) => (
            <li key={row.id} data-kind={row.kind}>
              <div className="ev-hist-top">
                <strong>{t(KIND_KEY[row.kind] ?? 'hist_kind_updated')}</strong>
                {row.amountCents != null && (
                  <span className="ev-hist-amount">
                    {row.kind === 'TOTAL_CHANGED' ? (row.amountCents >= 0 ? '+' : '−') : ''}{formatSum(Math.abs(row.amountCents))}
                  </span>
                )}
                <time dateTime={row.createdAt}>{shortWhen(row.createdAt)}</time>
              </div>
              <p className="ev-hist-who">
                {row.actor || t('hist_unknown')}
                {row.actorRole && ROLE_LABEL_KEY[row.actorRole as AdminRole] && <span> · {t(ROLE_LABEL_KEY[row.actorRole as AdminRole])}</span>}
              </p>
              {row.detail?.comment && <p className="ev-hist-change">{row.detail.comment}</p>}
              {changeLines(row, t).map((line) => (
                <p key={line.field} className="ev-hist-change">
                  <span>{line.label}</span>
                  {line.to !== undefined ? <>: {line.from} → <b>{line.to}</b></> : <>: <b>{t('hist_menu_changed')}</b></>}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </div>
    </div>,
    document.body,
  );
};

/* No backticks inside: it is a template literal (styleBlocks.test.ts). */
const PEOPLE_CSS = `
  .ev-people { display: grid; gap: 3px; justify-items: start; font-size: 12px; }
  .ev-people-line { margin: 0; color: var(--lx-e2e8f0, #e2e8f0); overflow-wrap: anywhere; }
  .ev-people-label, .ev-people-when { color: rgba(var(--lx-s, 226,232,240), calc(0.55 + var(--lx-boost, 0))); }
  .ev-people-when, .ev-people-extra { margin-left: 6px; white-space: nowrap; }
  .ev-people-line .is-unknown { white-space: nowrap; font-weight: 500; font-style: italic; color: rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0))); }
  .ev-people-more { min-height: 40px; padding: 2px 0; border: 0; background: none; cursor: pointer; font: inherit; font-weight: 700;
    color: var(--adm-accent); text-decoration: underline; text-underline-offset: 3px; }
  .ev-hist { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px;
    background: rgba(0, 0, 0, 0.6); }
  .ev-hist-card { width: 100%; max-width: 560px; max-height: min(720px, 90vh); overflow-y: auto; border-radius: 12px; padding: 18px 20px 20px;
    color: var(--adm-text); background: var(--adm-surface-solid, var(--adm-surface)); border: 1px solid var(--adm-line); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.4); }
  .ev-hist-card header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
  .ev-hist-card h2 { margin: 0; font-size: 17px; color: var(--adm-title); }
  .ev-hist-card header p { margin: 2px 0 0; font-size: 13px; color: rgba(var(--adm-text-rgb), 0.7); }
  .ev-hist-card header button { flex-shrink: 0; width: 40px; height: 40px; border-radius: 10px; cursor: pointer; font-size: 15px;
    color: inherit; background: none; border: 1px solid var(--adm-line); }
  .ev-hist-card ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .ev-hist-card li { padding: 10px 12px; border-radius: 10px; font-size: 13px; background: rgba(var(--adm-accent-rgb), 0.06);
    border: 1px solid var(--adm-line); border-left: 4px solid rgba(var(--adm-accent-rgb), 0.55); }
  .ev-hist-card li[data-kind="PAYMENT"] { border-left-color: #16a34a; }
  .ev-hist-card li[data-kind="PAYMENT_REMOVED"] { border-left-color: #dc2626; }
  .ev-hist-card li[data-kind="TOTAL_CHANGED"] { border-left-color: #d97706; }
  .ev-hist-top { display: flex; gap: 4px 10px; align-items: baseline; flex-wrap: wrap; }
  .ev-hist-top time { margin-left: auto; font-size: 12px; white-space: nowrap; color: rgba(var(--adm-text-rgb), 0.7); }
  .ev-hist-amount { font-weight: 700; white-space: nowrap; }
  .ev-hist-who { margin: 2px 0 0; font-weight: 700; color: var(--adm-accent); overflow-wrap: anywhere; }
  .ev-hist-who span { font-weight: 500; color: rgba(var(--adm-text-rgb), 0.7); }
  .ev-hist-change { margin: 4px 0 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .ev-hist-change span { color: rgba(var(--adm-text-rgb), 0.7); }
  .ev-hist-note { margin: 8px 0; font-size: 13px; }
`;
