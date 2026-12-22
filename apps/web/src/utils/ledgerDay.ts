import { useState } from 'react';

type Dated = { id: string; date: string };

/** Local `YYYY-MM-DD`; `toISOString()` would shift the day for anyone east of UTC. */
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/**
 * The day the ledger opens on: today, or the last one before it. Bookings open
 * days ahead of time, so the newest day may be a wedding next summer.
 */
export function openingIndex(days: Dated[], date: string): number {
  const at = days.findIndex((day) => day.date <= date); // newest first
  return at >= 0 ? at : Math.max(0, days.length - 1);
}

/** Where the chosen day is now; once it is gone, whatever took its place. */
export function indexOfChosen(days: Dated[], chosen: { id: string; idx: number } | null, date: string): number {
  if (!chosen) return openingIndex(days, date);
  const at = days.findIndex((day) => day.id === chosen.id);
  return at >= 0 ? at : Math.max(0, Math.min(chosen.idx, days.length - 1));
}

/**
 * Which day is open, held by its ID. The list refreshes by itself and a new
 * booking adds a day to it, so a position in it would move the page to another
 * day under the hands of somebody typing.
 */
export function useLedgerDay(days: Dated[]) {
  const [chosen, setChosen] = useState<{ id: string; idx: number } | null>(null);
  const [opened] = useState(today);
  return {
    idx: indexOfChosen(days, chosen, opened),
    open: (idx: number, list: Dated[] = days) => {
      const day = list[idx];
      if (day) setChosen({ id: day.id, idx });
    },
  };
}
