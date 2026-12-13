// ── The panel's width ────────────────────────────────────────────────────────
// Dragged by its edge and remembered in this browser. Wider by default than it
// was (348): the Pro tools and the font rows ran out of room.
export const PANEL_W = { min: 300, normal: 420, max: 820 } as const;
/** The invitation must keep this much of the screen beside the rail and panel. */
const STAGE_MIN = 380;
const RAIL_W = 92;
export function clampPanel(w: number, screen: number): number {
  const most = Math.max(PANEL_W.min, Math.min(PANEL_W.max, screen - RAIL_W - STAGE_MIN));
  return Math.round(Math.min(most, Math.max(PANEL_W.min, Number.isFinite(w) ? w : PANEL_W.normal)));
}
