import { useEffect, useRef } from 'react';
import { clearSessionDraft, readSessionDraft, writeSessionDraft } from '../hooks/useSessionDraft';
import { httpClient } from '../services/http';
import { newId } from './newId';

/**
 * Tells the server that a customer's booking has been BEGUN, so the owner can
 * see how many never became one (the API's utils/bookingAttempts.ts).
 *
 * One id per booking being taken, kept for as long as its draft is: a reload
 * goes on with the same one, and clearing the form lets it go. The id is sent
 * with the booking itself, which is what turns the attempt into a booking.
 *
 * Nothing here may get in the way of the booking: a save that fails is dropped,
 * and the next keystroke sends another.
 */

export type AttemptSource = 'KIOSK' | 'WIZARD' | 'FORM';
export type AttemptStep = 'MENU' | 'DETAILS' | 'TABLES' | 'SUMMARY';

const SAVE_AFTER_MS = 1500;
const keyOf = (source: AttemptSource) => `vmenu-attempt-${source}`;

/** The attempt being made, to send with the booking. */
export const currentAttempt = (source: AttemptSource): string | undefined => readSessionDraft<string>(keyOf(source)) ?? undefined;
/** The booking is made: the next one is another attempt. Call it before the draft is cleared. */
export const attemptDone = (source: AttemptSource): void => clearSessionDraft(keyOf(source));

/**
 * The Events form hands what was typed to the kiosk or to the wizard: the same
 * customer, so the same attempt, whichever of the two finishes it.
 */
export const attemptHandedTo = (source: AttemptSource): void => {
  const id = currentAttempt('FORM');
  if (id) writeSessionDraft(keyOf(source), id);
};

export type Attempt = {
  source: AttemptSource;
  /** Somebody has begun: chosen or typed something for a customer who has no booking yet. */
  active: boolean;
  step: AttemptStep;
  name?: string;
  phone?: string;
  /** 'YYYY-MM-DD', only once somebody chose it. */
  day?: string;
};

export const attemptBody = ({ source, step, name, phone, day }: Attempt) => {
  const date = day ? new Date(`${day}T12:00`) : null;
  return {
    source, step,
    ...(name?.trim() ? { customerName: name.trim().slice(0, 120) } : {}),
    ...(phone?.trim() ? { customerPhone: phone.trim().slice(0, 40) } : {}),
    ...(date && !Number.isNaN(date.getTime()) ? { eventDate: date.toISOString() } : {}),
  };
};

export function useBookingAttempt(attempt: Attempt): void {
  const { source, active } = attempt;
  const body = active ? JSON.stringify(attemptBody(attempt)) : null;
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!body) { attemptDone(source); return; }
    if (!currentAttempt(source)) writeSessionDraft(keyOf(source), newId());
    const id = currentAttempt(source);
    // No session storage: the booking could not name its attempt, and would be counted as lost.
    if (!id) return;
    const send = () => {
      window.clearTimeout(timer);
      pending.current = null;
      if (currentAttempt(source) !== id) return;
      httpClient.put(`/booking-attempts/${id}`, JSON.parse(body)).catch(() => undefined);
    };
    const timer = window.setTimeout(send, SAVE_AFTER_MS);
    pending.current = send;
    return () => window.clearTimeout(timer);
  }, [source, body]);

  // Leaving within the pause is still an attempt.
  useEffect(() => {
    const flush = () => pending.current?.();
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, []);
}
