// ── Is this a phone that should be spared the decoration? ───────────────────
// Plaques and invitations are opened on whatever phone a guest has, and in this
// market that is often a 2–3 GB Android on mobile data. On those, the endless
// effects — falling particles, the finger trail, a petal canvas, an opening
// film — are what makes the page stutter while it is being read. So the page
// asks once, and a "lite" device gets the same page with the loops put down.
//
// What counts, and why each:
//  - `deviceMemory` ≤ 2. Chrome rounds DOWN to a power of two, so this is every
//    phone with less than 4 GB. Safari does not report it, which is fine: no
//    iPhone still in use is in that class.
//  - `hardwareConcurrency` ≤ 2. Rare now, and certainly weak. Four cores is NOT
//    enough to call a phone weak — most mid-range phones report four or eight.
//  - Save-Data, or a 2G/3G connection: the reader asked for less, or their
//    network will make every extra megabyte a wait.
//  - `prefers-reduced-motion` is NOT folded in here. It is a separate question
//    ("no motion"), answered by each effect, and a strong device asking for it
//    gets less than lite does.
//
// Pure over its input so it can be tested; `isLiteDevice()` reads the browser.

export type DeviceHints = {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
  effectiveType?: string;
};

export function isLite(h: DeviceHints): boolean {
  if (h.saveData) return true;
  if (h.effectiveType && /^(slow-2g|2g|3g)$/.test(h.effectiveType)) return true;
  if (typeof h.deviceMemory === 'number' && h.deviceMemory > 0 && h.deviceMemory <= 2) return true;
  if (typeof h.hardwareConcurrency === 'number' && h.hardwareConcurrency > 0 && h.hardwareConcurrency <= 2) return true;
  return false;
}

type NavigatorHints = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};

export function deviceHints(): DeviceHints {
  if (typeof navigator === 'undefined') return {};
  const n = navigator as NavigatorHints;
  return {
    deviceMemory: n.deviceMemory,
    hardwareConcurrency: n.hardwareConcurrency,
    saveData: n.connection?.saveData,
    effectiveType: n.connection?.effectiveType,
  };
}

let cached: boolean | null = null;
/** Read once per page: a tier that flipped mid-visit would restart effects. */
export function isLiteDevice(): boolean {
  if (cached === null) {
    try { cached = isLite(deviceHints()); } catch { cached = false; }
  }
  return cached;
}

export function prefersReducedMotion(): boolean {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}
