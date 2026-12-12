import { getTemplateMeta } from './meta';
import type { TemplateDefinition } from './types';

// ── One design, fetched by itself ────────────────────────────────────────────
// The registry in `index.ts` holds all of them, because the builder lists all
// of them. Somebody OPENING an invitation needs exactly one, and was made to
// download seventeen — 560 kB gzipped — before it could appear. Every definition
// is a chunk of its own here, so a guest fetches the one their invitation uses.
const definitions = import.meta.glob('./*/definition.ts');

/** True for a design we still ship. Answered from the metadata, so it is free. */
export const isShippedTemplate = (id: string): boolean => !!getTemplateMeta(id);

const loading = new Map<string, Promise<TemplateDefinition>>();

export function loadTemplate(id: string): Promise<TemplateDefinition> {
  const known = loading.get(id);
  if (known) return known;
  const next = (async () => {
    // The folder IS the id; `templateMeta.test.ts` holds the two together.
    const load = definitions[`./${id}/definition.ts`];
    if (!load) throw new Error(`No such design: ${id}`);
    const found = Object.values(await load() as Record<string, unknown>)
      .find((v) => (v as TemplateDefinition | null)?.id === id);
    if (!found) throw new Error(`${id}/definition.ts exports no design with that id`);
    return found as TemplateDefinition;
  })();
  loading.set(id, next);
  // A failed download must not be remembered, or trying again could not work.
  next.catch(() => loading.delete(id));
  return next;
}
