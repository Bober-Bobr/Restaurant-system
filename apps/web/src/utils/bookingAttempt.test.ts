import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attemptBody, attemptDone, attemptHandedTo, currentAttempt } from './bookingAttempt';
import { newId } from './newId';

vi.mock('../services/http', () => ({ httpClient: { put: vi.fn() } }));
const src = (rel: string) => readFileSync(join(__dirname, '..', rel), 'utf8');

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value), removeItem: (key: string) => kept.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('an attempt', () => {
  it('sends only what was typed', () => {
    expect(attemptBody({ source: 'FORM', active: true, step: 'DETAILS', name: '  ', phone: '', day: '' })).toEqual({ source: 'FORM', step: 'DETAILS' });
    expect(attemptBody({ source: 'FORM', active: true, step: 'DETAILS', name: ' Ali ', day: 'nonsense' })).toEqual({ source: 'FORM', step: 'DETAILS', customerName: 'Ali' });
  });
  it('is the same one after the form hands over to the kiosk, and is let go once booked', () => {
    sessionStorage.setItem('vmenu-attempt-FORM', JSON.stringify('one'));
    attemptHandedTo('KIOSK');
    expect(currentAttempt('KIOSK')).toBe('one');
    attemptDone('KIOSK');
    expect(currentAttempt('KIOSK')).toBeUndefined();
  });
  it('has an id the server accepts even where randomUUID is missing', () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(255) });
    expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('every place a booking is taken', () => {
  it('names the attempt it grew out of, and then lets it go', () => {
    for (const [page, source] of [['TabletSummaryPage', 'KIOSK'], ['FloorMapPage', 'WIZARD'], ['AdminEventsPage', 'FORM']]) {
      expect(src(`pages/${page}.tsx`), page).toContain(`attemptId: currentAttempt('${source}')`);
      expect(src(`pages/${page}.tsx`), page).toContain(`attemptDone('${source}')`);
    }
  });
  it('and none of them records a change to a booking that exists', () => {
    expect(src('app/TabletLayout.tsx')).toContain('active: begun && !s.editingEventId');
    expect(src('pages/BookingWizardPage.tsx')).toContain('!draft.created && !draft.editing');
    expect(src('pages/AdminEventsPage.tsx')).toContain('active: showForm && !editingId');
  });
});
