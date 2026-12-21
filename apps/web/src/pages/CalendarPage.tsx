import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { eventService } from '../services/event.service';
import { hallService } from '../services/hall.service';
import { useAdminStore } from '../store/admin.store';
import { useAuthStore } from '../store/auth.store';
import { eventsPath, opensEventEditor } from '../utils/eventsPath';
import { translate } from '../utils/translate';
import type { Event, Hall } from '../types/domain';
import { MONTH_KEYS, SLOT_COLORS, WEEKDAY_KEYS, slotForHour, type Slot } from '../utils/bookingCalendar';

const SLOT_KEYS: Record<Slot, Parameters<typeof translate>[0]> = {
  breakfast: 'breakfast',
  lunch: 'lunch',
  dinner: 'dinner',
};

type EventInfo = {
  id: number; name: string; time: string; type: string | null; sortAt: number;
  guests: number;
  /** The numbers of the tables it holds; '*' for the whole area, '' when none are chosen. */
  tables: string;
};
type DayBooking = { slots: Set<Slot>; events: EventInfo[] };

const EVENT_TYPE_KEY: Record<string, Parameters<typeof translate>[0]> = {
  RESERVATION: 'event_type_reservation',
  BANQUET: 'event_type_banquet',
  WEDDING: 'event_type_wedding',
  BIRTHDAY: 'event_type_birthday',
  PRIVATE_PARTY: 'event_type_private_party',
  CORPORATE: 'event_type_corporate',
  FOTIHA_TUI: 'event_type_fotiha_tui',
  NACHOR_OSHI: 'event_type_nachor_oshi',
};

export const CalendarPage = () => {
  const { locale } = useAdminStore();
  const t = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) =>
    translate(key, locale, params);

  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());

  const hallsQuery = useQuery<Hall[]>({
    queryKey: ['halls'],
    queryFn: () => hallService.list(),
  });

  const eventsQuery = useQuery<Event[]>({
    queryKey: ['events'],
    queryFn: () => eventService.list(),
  });

  const halls = (hallsQuery.data ?? []).filter((h) => h.isActive);
  const events = eventsQuery.data ?? [];

  // Map: hallId → date key (YYYY-MM-DD) → { slots, events }
  const bookingsByHallByDay = useMemo(() => {
    const map = new Map<string, Map<string, DayBooking>>();
    for (const ev of events) {
      if (!ev.hallId || ev.status === 'CANCELLED') continue;
      const d = new Date(ev.eventDate);
      if (Number.isNaN(d.getTime())) continue;
      const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const slot = slotForHour(d.getHours());
      if (!map.has(ev.hallId)) map.set(ev.hallId, new Map());
      const dayMap = map.get(ev.hallId)!;
      if (!dayMap.has(dayKey)) dayMap.set(dayKey, { slots: new Set(), events: [] });
      const booking = dayMap.get(dayKey)!;
      if (slot) booking.slots.add(slot);
      booking.events.push({
        id: ev.id,
        name: ev.customerName,
        time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
        type: ev.eventType ?? null,
        sortAt: d.getTime(),
        guests: ev.guestCount,
        tables: ev.wholeHall ? '*' : (ev.floorTables ?? [])
          .map((x) => x.floorTable?.label ?? '').filter(Boolean)
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', '),
      });
    }
    for (const dayMap of map.values()) {
      for (const booking of dayMap.values()) {
        booking.events.sort((a, b) => a.sortAt - b.sortAt);
      }
    }
    return map;
  }, [events]);

  const goPrev = () => {
    if (viewMonth === 0) { setViewMonth(11); setViewYear(viewYear - 1); }
    else setViewMonth(viewMonth - 1);
  };
  const goNext = () => {
    if (viewMonth === 11) { setViewMonth(0); setViewYear(viewYear + 1); }
    else setViewMonth(viewMonth + 1);
  };

  return (
    <main className="tablet-fade-in" style={{ maxWidth: 1280, margin: '0 auto', padding: '28px 20px', position: 'relative', zIndex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        <h1 className="adm-title" style={{ margin: 0 }}>{t('calendar')}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" onClick={goPrev}
            style={{
              width: 38, height: 38, borderRadius: 10,
              background: 'rgba(var(--adm-accent-rgb),0.12)',
              border: '1px solid rgba(var(--adm-accent-rgb),0.35)',
              color: 'var(--adm-accent)', fontSize: 18, fontWeight: 700, cursor: 'pointer',
            }}>‹</button>
          <div style={{
            minWidth: 200, textAlign: 'center', padding: '8px 18px',
            background: 'rgba(var(--adm-bg-rgb),0.6)', borderRadius: 10,
            border: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)',
            color: 'var(--lx-f8fafc, #f8fafc)', fontWeight: 700, fontSize: 15,
          }}>
            {t(MONTH_KEYS[viewMonth])} {viewYear}
          </div>
          <button type="button" onClick={goNext}
            style={{
              width: 38, height: 38, borderRadius: 10,
              background: 'rgba(var(--adm-accent-rgb),0.12)',
              border: '1px solid rgba(var(--adm-accent-rgb),0.35)',
              color: 'var(--adm-accent)', fontSize: 18, fontWeight: 700, cursor: 'pointer',
            }}>›</button>
        </div>
      </div>

      {/* Legend */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: 16,
        marginBottom: 20, padding: '12px 16px',
        background: 'rgba(var(--adm-bg-rgb),0.4)', borderRadius: 12,
        border: '1px solid rgba(var(--lx-w, 255,255,255), 0.06)',
      }}>
        <LegendDot color="rgba(220,38,38,0.5)" label={t('booked')} t={t} />
        {(['breakfast', 'lunch', 'dinner'] as Slot[]).map((s) => (
          <LegendDot key={s} color={SLOT_COLORS[s]} label={t(SLOT_KEYS[s])} t={t} />
        ))}
      </div>

      {hallsQuery.isLoading ? (
        <p style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>...</p>
      ) : halls.length === 0 ? (
        <p style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>{t('no_halls_to_display')}</p>
      ) : (
        <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))' }}>
          {halls.map((hall) => (
            <HallCalendar
              key={hall.id}
              hall={hall}
              year={viewYear}
              month={viewMonth}
              bookings={bookingsByHallByDay.get(hall.id) ?? new Map()}
              t={t}
            />
          ))}
        </div>
      )}
    </main>
  );
};

function LegendDot({ color, label }: { color: string; label: string; t: (k: Parameters<typeof translate>[0]) => string }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span style={{ width: 12, height: 12, borderRadius: '50%', background: color, display: 'inline-block' }} />
      <span style={{ fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.7 + var(--lx-boost, 0)))' }}>{label}</span>
    </div>
  );
}

function HallCalendar({
  hall, year, month, bookings, t,
}: {
  hall: Hall;
  year: number;
  month: number;
  bookings: Map<string, DayBooking>;
  t: (k: Parameters<typeof translate>[0], p?: Record<string, string | number>) => string;
}) {
  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;
  const [openKey, setOpenKey] = useState<string | null>(null);

  // Build grid: 6 rows × 7 days = 42 cells max
  const firstOfMonth = new Date(year, month, 1);
  const firstWeekday = (firstOfMonth.getDay() + 6) % 7; // shift so Monday = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: Array<{ day: number | null; key: string; booking: DayBooking | null }> = [];
  for (let i = 0; i < firstWeekday; i++) cells.push({ day: null, key: `lead-${i}`, booking: null });
  for (let d = 1; d <= daysInMonth; d++) {
    const dayKey = `${year}-${month}-${d}`;
    const booking = bookings.get(dayKey) ?? null;
    cells.push({ day: d, key: dayKey, booking });
  }
  while (cells.length % 7 !== 0) cells.push({ day: null, key: `tail-${cells.length}`, booking: null });

  return (
    <section className="adm-card tablet-fade-up" style={{
      padding: 16, display: 'flex', flexDirection: 'column', gap: 10,
      // While a day is expanded, lift this hall card above its neighbours so the
      // popup isn't painted over by the adjacent hall's card.
      position: 'relative', zIndex: openKey ? 20 : 1,
    }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <p className="adm-heading" style={{ margin: 0 }}>{t('hall')}</p>
          <h3 style={{ margin: '4px 0 0', color: 'var(--lx-f8fafc, #f8fafc)', fontWeight: 700, fontSize: 17 }}>{hall.name}</h3>
        </div>
        <span style={{
          fontSize: 11, fontWeight: 600,
          color: 'rgba(var(--lx-s, 226,232,240), calc(0.6 + var(--lx-boost, 0)))',
          padding: '4px 10px', borderRadius: 999,
          background: 'rgba(var(--lx-w, 255,255,255), 0.06)',
          border: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)',
        }}>
          {hall.capacity} {t('guests')}
        </span>
      </header>

      {/* Weekday headers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
        {WEEKDAY_KEYS.map((wk) => (
          <div key={wk} style={{
            textAlign: 'center', fontSize: 10, fontWeight: 700,
            color: 'rgba(var(--lx-s, 226,232,240), calc(0.45 + var(--lx-boost, 0)))', letterSpacing: '0.08em',
            textTransform: 'uppercase', padding: '4px 0',
          }}>
            {t(wk)}
          </div>
        ))}
      </div>

      {/* Day cells */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
        {cells.map((cell, index) => {
          if (cell.day === null) {
            return <div key={cell.key} />;
          }
          const isToday = isCurrentMonth && cell.day === today.getDate();
          const booking = cell.booking;
          const hasBookings = booking !== null;
          const isOpen = openKey === cell.key;
          return (
            <div key={cell.key} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => hasBookings && setOpenKey(isOpen ? null : cell.key)}
                style={{
                  width: '100%',
                  aspectRatio: '1 / 1',
                  borderRadius: 8,
                  border: '1px solid',
                  borderColor: isOpen ? 'var(--adm-accent)' : isToday ? 'rgba(var(--adm-accent-rgb),0.6)' : 'rgba(var(--lx-w, 255,255,255), 0.06)',
                  background: hasBookings ? 'rgba(220,38,38,0.32)' : 'rgba(var(--adm-bg-rgb),0.4)',
                  display: 'flex', flexDirection: 'column',
                  alignItems: 'center', justifyContent: 'flex-start',
                  padding: '4px 2px 2px',
                  overflow: 'hidden',
                  cursor: hasBookings ? 'pointer' : 'default',
                  font: 'inherit',
                }}
              >
                <span style={{
                  fontSize: 13, fontWeight: isToday ? 800 : 600,
                  color: isToday ? 'var(--adm-accent)' : (hasBookings ? 'var(--lx-fff, #fff)' : 'rgba(var(--lx-s, 226,232,240), 0.7)'),
                  lineHeight: 1,
                }}>
                  {cell.day}
                </span>
                {hasBookings && (
                  <div style={{ display: 'flex', gap: 3, marginTop: 'auto', marginBottom: 2 }}>
                    {(['breakfast', 'lunch', 'dinner'] as Slot[]).map((slot) => {
                      const filled = booking!.slots.has(slot);
                      return (
                        <span
                          key={slot}
                          title={t(SLOT_KEYS[slot])}
                          style={{
                            width: 6, height: 6, borderRadius: '50%',
                            background: filled ? SLOT_COLORS[slot] : 'transparent',
                            border: filled ? 'none' : `1px solid ${SLOT_COLORS[slot]}80`,
                            opacity: filled ? 1 : 0.4,
                          }}
                        />
                      );
                    })}
                  </div>
                )}
              </button>

              {isOpen && booking && (
                <EventDayBox booking={booking} column={index % 7} onClose={() => setOpenKey(null)} t={t} />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function EventDayBox({
  booking, column, onClose, t,
}: {
  booking: DayBooking;
  /** 0–6, Monday first: the box opens away from the edge its day is near. */
  column: number;
  onClose: () => void;
  t: (k: Parameters<typeof translate>[0], p?: Record<string, string | number>) => string;
}) {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.role);
  return (
    <>
      {/* Backdrop to catch outside clicks */}
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
      <div
        className="scale-in"
        style={{
          position: 'absolute', top: '100%',
          // Placed, not translated: .scale-in animates `transform` and keeps its
          // last frame, which undid a translateX(-50%) and pushed the box off
          // the right of a phone.
          ...(column < 3 ? { left: 0 } : column > 3 ? { right: 0 } : { left: 'calc(50% - max(110px, 50%))' }),
          marginTop: 6, zIndex: 41,
          width: 'max(220px, 100%)',
          background: 'rgba(var(--adm-bg-rgb),0.98)',
          border: '1px solid rgba(var(--adm-accent-rgb),0.4)',
          borderRadius: 12,
          boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
          padding: 10,
          display: 'flex', flexDirection: 'column', gap: 8,
        }}
      >
        {booking.events.map((ev, i) => (
          <div key={i} style={{
            display: 'flex', flexDirection: 'column', gap: 2,
            padding: '8px 10px',
            borderRadius: 8,
            background: 'rgba(var(--adm-accent-rgb),0.08)',
            border: '1px solid rgba(var(--adm-accent-rgb),0.2)',
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: 'var(--lx-f8fafc, #f8fafc)' }}>{ev.name}</p>
              {/* Only for those who have an events page to open it on. */}
              {opensEventEditor(role) && <button
                type="button"
                onClick={() => { onClose(); navigate(`${eventsPath(role)}?editEventId=${ev.id}`); }}
                style={{
                  flexShrink: 0,
                  fontSize: 11, fontWeight: 700, letterSpacing: '0.02em',
                  padding: '3px 10px', borderRadius: 999, cursor: 'pointer',
                  background: 'rgba(var(--adm-accent-rgb),0.18)', color: 'var(--adm-accent)',
                  border: '1px solid rgba(var(--adm-accent-rgb),0.4)',
                }}
              >
                {t('edit')}
              </button>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: 'var(--adm-accent)', fontWeight: 600 }}>{ev.time}</span>
              {ev.type && (
                <span style={{
                  fontSize: 10, fontWeight: 600, letterSpacing: '0.04em',
                  padding: '2px 8px', borderRadius: 999,
                  background: 'rgba(139,92,246,0.15)', color: 'var(--lx-c4b5fd, #c4b5fd)',
                  border: '1px solid rgba(139,92,246,0.3)',
                }}>
                  {EVENT_TYPE_KEY[ev.type] ? t(EVENT_TYPE_KEY[ev.type]) : ev.type}
                </span>
              )}
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.75 + var(--lx-boost, 0)))' }}>
              {ev.tables && <strong>{ev.tables === '*' ? t('sum_whole_area') : `${t('hist_f_tables')}: ${ev.tables}`} · </strong>}
              {t('guests')}: {ev.guests}
            </p>
          </div>
        ))}
      </div>
    </>
  );
}
