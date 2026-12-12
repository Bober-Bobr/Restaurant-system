import type { RichDesignData } from './types';

// A rich design is stored in InviteProject.theme as { templateId, languages,
// config }. Block designs never set templateId, so this cleanly discriminates.
//
// Its own module, with no imports that weigh anything: `index.ts` carries every
// design's markup, and the published page asks this question before it knows
// which ONE design it needs.
export function readRichDesign(theme: unknown): RichDesignData | null {
  if (!theme || typeof theme !== 'object') return null;
  const t = theme as Partial<RichDesignData>;
  if (typeof t.templateId !== 'string' || !t.templateId) return null;
  return {
    templateId: t.templateId,
    languages: Array.isArray(t.languages) && t.languages.length ? t.languages : ['ru'],
    config: (t.config && typeof t.config === 'object' ? t.config : {}) as Record<string, unknown>,
  };
}
