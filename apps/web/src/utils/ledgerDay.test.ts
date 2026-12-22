import { describe, expect, it } from 'vitest';
import { indexOfChosen, openingIndex } from './ledgerDay';

const days = ['2027-06-01', '2026-12-26', '2026-12-20', '2026-12-10'].map((date) => ({ id: date, date }));

describe('which ledger day is open', () => {
  it('opens on today, or the last day before it, not on a booking months ahead', () => {
    expect(days[openingIndex(days, '2026-12-26')].date).toBe('2026-12-26');
    expect(days[openingIndex(days, '2026-12-22')].date).toBe('2026-12-20');
  });

  it('opens on the nearest day when all of them are ahead', () => {
    expect(days[openingIndex(days, '2026-01-01')].date).toBe('2026-12-10');
    expect(openingIndex([], '2026-01-01')).toBe(0);
  });

  it('stays on the chosen day when a new booking adds one above it', () => {
    const chosen = { id: '2026-12-20', idx: 2 };
    const more = [{ id: 'new', date: '2027-08-01' }, ...days];
    expect(more[indexOfChosen(more, chosen, '2026-12-22')].date).toBe('2026-12-20');
  });

  it('shows the next one once the chosen day is deleted', () => {
    const fewer = days.filter((day) => day.id !== '2026-12-10');
    expect(indexOfChosen(fewer, { id: '2026-12-10', idx: 3 }, '2026-12-22')).toBe(2);
  });
});
