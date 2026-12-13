import { createContext, useContext } from 'react';
import type { Locale } from '../../utils/translate';
import type { AdminLayer, RichDesignData, SectionInfo, TemplateDefinition } from '../templates/types';

export type EditorApi = {
  template: TemplateDefinition;
  design: RichDesignData;
  layer: AdminLayer;
  /** The one language on screen. */
  lang: Locale;
  isAdmin: boolean;
  /** Write one value. `tag` folds a run of keystrokes into a single undo step. */
  set: (path: string, value: unknown, tag?: string) => void;
  setLayer: (change: (layer: AdminLayer) => AdminLayer, tag?: string) => void;
  /** Take the invitation to a section. */
  goTo: (section: string) => void;
  /** The sections as they stand on the page, in order. */
  sections: SectionInfo[];
};

export const EditorContext = createContext<EditorApi | null>(null);

export function useEditor(): EditorApi {
  const api = useContext(EditorContext);
  if (!api) throw new Error('useEditor outside the editor');
  return api;
}
