// ── A showcased invitation, reduced to its card ──────────────────────────────
// The marketing page draws a picture and a name per invitation. It used to be
// sent the whole thing — every block and the full template config, for every
// card — to do that. The full invitation is fetched one at a time now, when a
// visitor opens it (`PromoShowcaseService.getWork`).

export type PromoCard = {
  slug: string;
  name: string;
  /** The design it was built from; null for one made in the block designer. */
  templateId: string | null;
  accentColor: string | null;
  /** The customer's own opening photo, for a block design only. */
  photoUrl: string | null;
};

const text = (value: unknown): string | null =>
  (typeof value === 'string' && value.trim() ? value.trim() : null);

/** The first picture on a block page: an image block, or a hero that has one. */
function openingPhoto(blocks: unknown): string | null {
  if (!Array.isArray(blocks)) return null;
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || (block as { hidden?: unknown }).hidden === true) continue;
    const { type, props } = block as { type?: unknown; props?: Record<string, unknown> };
    const found = type === 'image' ? text(props?.url) : type === 'hero' ? text(props?.imageUrl) : null;
    if (found) return found;
  }
  return null;
}

// Both columns are JSON, so nothing about their shape is taken on trust.
export function promoCard(project: { slug: string; name: string; blocks: unknown; theme: unknown }): PromoCard {
  const theme = (project.theme && typeof project.theme === 'object' ? project.theme : {}) as Record<string, unknown>;
  const templateId = text(theme.templateId);
  return {
    slug: project.slug,
    name: project.name,
    templateId,
    accentColor: text(theme.accentColor),
    photoUrl: templateId ? null : openingPhoto(project.blocks) ?? text(theme.backgroundImageUrl),
  };
}
