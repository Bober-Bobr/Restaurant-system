/**
 * How far a figure moved, in per cent, or null when there is nothing honest to
 * say: from zero everything is an infinite rise, and from a LOSS a percentage
 * turns its sign round ("-50%" for a loss that halved).
 */
export function changePct(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

const at = (key: string) => new Date(`${key}T00:00:00`);

/** The window asked for. Typed dates need both ends, and a reversed pair is turned round. */
export function rangeOf(days: number, fromKey: string, toKey: string, today: string) {
  if (days === 0 && fromKey && toKey) {
    const [first, last] = fromKey <= toKey ? [fromKey, toKey] : [toKey, fromKey];
    const from = at(first);
    const to = at(last);
    return { from, to, fromKey: first, toKey: last, days: Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1 };
  }
  const length = days || 30;
  const to = at(today);
  const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - length + 1);
  return { from, to, fromKey: from.toDateString(), toKey: today, days: length };
}
