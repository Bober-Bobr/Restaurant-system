import type { Event, MenuItem } from '../../types/domain';
import { useAdminStore } from '../../store/admin.store';
import { translate } from '../../utils/translate';
import { EventPeople } from './EventPeople';
import { banquetMenuOf, diningOrderOf, diningPortions } from '../../utils/eventMenuKind';

type EventListProps = {
  events: Event[];
  onDelete?: (eventId: number) => void;
  onEdit?: (eventId: number) => void;
  /** Opens the booking's invoice, where payments are taken. */
  onBill?: (eventId: number) => void;
  onDownloadPdf?: (eventId: number) => void;
  onReschedule?: (eventId: number) => void;
  deletingId?: number | null;
  /** The dish list, so a banquet's kiosk-chosen menu can be named. */
  menuItems?: MenuItem[];
};

const statusStyle: Record<string, React.CSSProperties> = {
  DRAFT:     { background: 'rgba(var(--lx-m, 148,163,184), 0.15)', color: 'var(--lx-cbd5e1, #cbd5e1)', border: '1px solid rgba(var(--lx-m, 148,163,184), 0.3)' },
  CONFIRMED: { background: 'rgba(34,197,94,0.15)',   color: 'var(--lx-4ade80, #4ade80)', border: '1px solid rgba(34,197,94,0.3)' },
  CANCELLED: { background: 'rgba(220,38,38,0.15)',   color: 'var(--lx-fca5a5, #fca5a5)', border: '1px solid rgba(220,38,38,0.3)' },
  COMPLETED: { background: 'rgba(37,99,235,0.15)',   color: 'var(--lx-60a5fa, #60a5fa)', border: '1px solid rgba(37,99,235,0.3)' },
  MENU_NOT_SELECTED: { background: 'rgba(245,158,11,0.15)', color: 'var(--lx-fbbf24, #fbbf24)', border: '1px solid rgba(245,158,11,0.35)' },
};

const statusLabelKey: Record<string, Parameters<typeof translate>[0]> = {
  DRAFT: 'status_draft',
  CONFIRMED: 'status_confirmed',
  CANCELLED: 'status_cancelled',
  COMPLETED: 'status_completed',
  MENU_NOT_SELECTED: 'status_menu_not_selected',
};

const eventTypeLabelKey: Record<string, Parameters<typeof translate>[0]> = {
  RESERVATION:   'event_type_reservation',
  BANQUET:       'event_type_banquet',
  WEDDING:       'event_type_wedding',
  BIRTHDAY:      'event_type_birthday',
  PRIVATE_PARTY: 'event_type_private_party',
  CORPORATE:     'event_type_corporate',
  FOTIHA_TUI:    'event_type_fotiha_tui',
  NACHOR_OSHI:   'event_type_nachor_oshi',
};

function formatDateTime(iso: string) {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
  };
}

export const EventList = ({ events, onDelete, onEdit, onBill, onDownloadPdf, onReschedule, deletingId, menuItems }: EventListProps) => {
  const { locale } = useAdminStore();
  const t = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) =>
    translate(key, locale, params);

  if (events.length === 0) {
    return (
      <div style={{
        border: '2px dashed rgba(var(--lx-w, 255,255,255), 0.08)',
        borderRadius: 16,
        padding: '56px 16px',
        textAlign: 'center',
        fontSize: 14,
        color: 'rgba(var(--lx-s, 226,232,240), calc(0.45 + var(--lx-boost, 0)))',
      }}>
        {t('no_events_yet')}
      </div>
    );
  }

  const hasActions = onEdit || onDelete || onDownloadPdf || onReschedule;

  return (
    <div className="adm-card tablet-fade-up" style={{ overflow: 'auto' }}>
      <table className="adm-table">
        <thead>
          <tr>
            <th>#</th>
            <th>{t('ev_col_customer')}</th>
            <th>{t('ev_col_datetime')}</th>
            <th>{t('hist_column')}</th>
            <th>{t('event_type')}</th>
            <th>{t('guests')}</th>
            <th>{t('ev_col_hall_table')}</th>
            <th>{t('menu')}</th>
            <th>{t('notes')}</th>
            <th>{t('status')}</th>
            {hasActions ? <th className="ev-acts-cell">{t('actions')}</th> : null}
          </tr>
        </thead>
        <tbody>
          {events.map((event) => {
            const { date, time } = formatDateTime(event.eventDate);
            const rescheduled = !!event.originalEventDate &&
              new Date(event.originalEventDate).getTime() !== new Date(event.eventDate).getTime();
            const original = rescheduled ? formatDateTime(event.originalEventDate!) : null;
            const dishTypes  = event.selections?.length ?? 0;
            /** The food-service order recorded on this booking, if it is one. */
            const dining = diningOrderOf(event);
            const totalPcs   = event.selections?.reduce((s, sel) => s + sel.quantity, 0) ?? 0;
            /** A banquet's kiosk-chosen menu, read from menuConfig. */
            const banquet = dining ? [] : banquetMenuOf(event, menuItems, locale);

            return (
              <tr key={event.id}>
                <td style={{ whiteSpace: 'nowrap', fontFamily: 'monospace', fontSize: 12, color: 'var(--adm-accent)' }}>
                  #{event.id}
                </td>

                <td>
                  <p style={{ margin: 0, fontWeight: 600, color: 'var(--lx-f8fafc, #f8fafc)' }}>{event.customerName}</p>
                  {event.customerPhone && (
                    <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>{event.customerPhone}</p>
                  )}
                </td>

                <td style={{ whiteSpace: 'nowrap' }}>
                  {original && (
                    <p style={{ margin: '0 0 2px', fontSize: 11, color: 'var(--lx-f87171, #f87171)', textDecoration: 'line-through' }}
                      title={t('rescheduled_from')}>
                      {original.date} · {original.time}
                    </p>
                  )}
                  <p style={{ margin: 0, color: rescheduled ? 'var(--lx-4ade80, #4ade80)' : 'var(--lx-e2e8f0, #e2e8f0)', fontWeight: rescheduled ? 600 : 400 }}>
                    {rescheduled && '→ '}{date}
                  </p>
                  <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>{time}</p>
                </td>

                {/* Near the front, so who took it is on screen without scrolling the table. */}
                <td style={{ minWidth: 250 }}>
                  <EventPeople event={event} t={t} showPayment />
                </td>

                <td style={{ whiteSpace: 'nowrap', color: 'rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0)))' }}>
                  {event.eventType ? (eventTypeLabelKey[event.eventType] ? t(eventTypeLabelKey[event.eventType]) : event.eventType) : '—'}
                </td>

                <td style={{ whiteSpace: 'nowrap', color: 'rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0)))' }}>
                  {event.guestCount}
                </td>

                <td>
                  {event.hall ? (
                    <p style={{ margin: 0, color: 'var(--lx-e2e8f0, #e2e8f0)' }}>{event.hall.name}</p>
                  ) : (
                    <p style={{ margin: 0, color: 'rgba(var(--lx-s, 226,232,240), calc(0.35 + var(--lx-boost, 0)))' }}>—</p>
                  )}
                  {event.tableCategory && (
                    <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>{event.tableCategory.name}</p>
                  )}
                </td>

                <td style={{ whiteSpace: 'nowrap' }}>
                  {dining ? (
                    /* A FOOD-SERVICE evening: the party chose dishes and
                       portions rather than a table package, and this is the
                       booking's own copy of what was agreed (see
                       utils/eventMenuKind.ts). Shown in full rather than as a
                       count: "what did they order" is the question this column
                       is read for, and a count sends somebody to another
                       screen to answer it. */
                    <>
                      <p style={{ margin: 0, color: 'var(--adm-accent)', fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                        {t('menu_kind_dining')}
                      </p>
                      <p style={{ margin: '2px 0 0', color: 'var(--lx-e2e8f0, #e2e8f0)' }}>
                        {dining.lines.length === 1 ? t('dish_count_one') : t('dishes_count', { count: dining.lines.length })}
                        {' · '}
                        {t('fe_portions')}: {diningPortions(event)}
                      </p>
                      <div style={{ margin: '4px 0 0', display: 'grid', gap: 2, whiteSpace: 'normal', maxWidth: 220 }}>
                        {dining.lines.map((line, i) => (
                          <p key={`${line.menuItemId ?? line.name}-${i}`} style={{ margin: 0, fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.6 + var(--lx-boost, 0)))' }}>
                            {line.quantity}× {line.name}
                          </p>
                        ))}
                      </div>
                    </>
                  ) : dishTypes === 0 && banquet.length > 0 ? (
                    /* A BANQUET whose menu was chosen in the kiosk — every one
                       booked from the Small Banquets map, and the kiosk's own.
                       The kiosk records its menu on menuConfig and writes no
                       selection rows, so this column used to say "—" for all
                       of them (see banquetMenuOf). */
                    <>
                      <p style={{ margin: 0, color: 'var(--adm-accent)', fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                        {t('menu_kind_banquet')}
                      </p>
                      <p style={{ margin: '2px 0 0', color: 'var(--lx-e2e8f0, #e2e8f0)' }}>
                        {banquet.length === 1 ? t('dish_count_one') : t('dishes_count', { count: banquet.length })}
                      </p>
                      <div style={{ margin: '4px 0 0', display: 'grid', gap: 2, whiteSpace: 'normal', maxWidth: 220 }}>
                        {banquet.filter((line) => line.name).map((line, i) => (
                          <p key={`${line.menuItemId}-${i}`} style={{ margin: 0, fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.6 + var(--lx-boost, 0)))' }}>
                            {line.quantity ? `${line.quantity}× ` : ''}{line.name}
                          </p>
                        ))}
                      </div>
                    </>
                  ) : dishTypes > 0 ? (
                    <>
                      <p style={{ margin: 0, color: 'var(--lx-e2e8f0, #e2e8f0)' }}>
                        {dishTypes === 1 ? t('dish_count_one') : t('dishes_count', { count: dishTypes })}
                      </p>
                      <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>{t('pcs_total', { count: totalPcs })}</p>
                    </>
                  ) : (
                    <p style={{ margin: 0, color: 'rgba(var(--lx-s, 226,232,240), calc(0.35 + var(--lx-boost, 0)))' }}>—</p>
                  )}
                </td>

                <td style={{ maxWidth: 180 }}>
                  {event.notes ? (
                    <p style={{ margin: 0, fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.65 + var(--lx-boost, 0)))', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={event.notes}>
                      {event.notes}
                    </p>
                  ) : (
                    <p style={{ margin: 0, color: 'rgba(var(--lx-s, 226,232,240), calc(0.35 + var(--lx-boost, 0)))' }}>—</p>
                  )}
                </td>

                <td style={{ whiteSpace: 'nowrap' }}>
                  <span
                    className="adm-badge"
                    style={statusStyle[event.status] ?? statusStyle.DRAFT}
                  >
                    {statusLabelKey[event.status] ? t(statusLabelKey[event.status]) : event.status}
                  </span>
                </td>

                {hasActions ? (
                  <td className="ev-acts-cell">
                    <div className="ev-acts">
                      {onEdit && (
                        <Act kind="edit" label={t('edit')} onClick={() => onEdit(event.id)} />
                      )}
                      {onBill && (
                        <Act kind="bill" label={t('bill_open')} onClick={() => onBill(event.id)} />
                      )}
                      {onDownloadPdf && (
                        <Act kind="pdf" label={t('download_pdf')} onClick={() => onDownloadPdf(event.id)} />
                      )}
                      {onReschedule && (
                        <Act kind="move" label={t('reschedule')} onClick={() => onReschedule(event.id)} />
                      )}
                      {onDelete && (
                        <Act kind="delete" label={deletingId === event.id ? t('deleting') : t('delete')}
                          disabled={deletingId === event.id}
                          onClick={() => {
                            if (window.confirm(t('confirm_delete_event', { name: event.customerName }))) onDelete(event.id);
                          }} />
                      )}
                    </div>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
      <style>{ACTS_CSS}</style>
    </div>
  );
};

const ACT_ICON = {
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  bill: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6',
  pdf: 'M12 3v12m0 0-4-4m4 4 4-4M4 19h16',
  move: 'M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 15h6m0 0-2-2m2 2-2 2',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
} as const;

/** One action on a booking. On a phone only the icon is drawn; the name stays for a screen reader. */
const Act = ({ kind, label, onClick, disabled }: {
  kind: keyof typeof ACT_ICON; label: string; onClick: () => void; disabled?: boolean;
}) => (
  <button type="button" className={`ev-act is-${kind}`} onClick={onClick} disabled={disabled} title={label} aria-label={label}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={ACT_ICON[kind]} />
    </svg>
    <span>{label}</span>
  </button>
);

/* The table is wider than any screen it is read on, so its last column was
   always off the right-hand edge and the buttons with it. The column is pinned
   there instead, on a ground of its own, and the rest scrolls beneath it.
   No backticks inside: it is a template literal (styleBlocks.test.ts). */
const ACTS_CSS = `
  .ev-acts-cell { position: sticky; right: 0; z-index: 1; padding-left: 14px !important; padding-right: 14px !important;
    background: var(--adm-surface-solid) !important; border-left: 1px solid var(--adm-line); box-shadow: -10px 0 16px -12px rgba(0, 0, 0, 0.45); }
  .ev-acts { display: grid; gap: 6px; width: max-content; min-width: 100%; }
  .ev-act { display: flex; align-items: center; gap: 8px; min-width: 156px; min-height: 36px; padding: 6px 12px; cursor: pointer; white-space: nowrap;
    font: inherit; font-size: 14px; font-weight: 700; line-height: 1.2; text-align: left; border-radius: 6px;
    color: var(--adm-title); background: transparent; border: 1.5px solid rgba(var(--adm-accent-rgb), 0.55); }
  .ev-act svg { flex-shrink: 0; }
  .ev-act:hover:not(:disabled) { background: rgba(var(--adm-accent-rgb), 0.12); border-color: var(--adm-accent); }
  .ev-act:focus-visible { outline: 2px solid var(--adm-accent); outline-offset: 2px; }
  .ev-act.is-edit { color: var(--adm-accent-ink); background: var(--adm-accent); border-color: var(--adm-accent); }
  .ev-act.is-edit:hover:not(:disabled) { background: var(--adm-accent-soft); }
  .ev-act.is-delete { color: var(--lx-fca5a5, #fca5a5); border-color: rgba(220, 38, 38, 0.6); }
  .ev-act.is-delete:hover:not(:disabled) { background: rgba(220, 38, 38, 0.12); border-color: #dc2626; }
  .ev-act:disabled { opacity: 0.7; cursor: default; }
  @media (max-width: 760px) {
    .ev-acts-cell { padding-left: 8px !important; padding-right: 8px !important; }
    /* The buttons are icons there, so their heading would only widen the column. */
    th.ev-acts-cell { font-size: 0 !important; }
    .ev-act { min-width: 44px; min-height: 44px; padding: 0; justify-content: center; }
    .ev-act span { display: none; }
  }
`;
