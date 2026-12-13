import { useEffect, useMemo } from 'react';
import { fieldsForSlot } from '../design/slots';
import type { LocalizedText, Pick, TemplateField } from '../templates/types';
import { getPath } from '../templates/utils';
import { useEditor } from './context';
import { ExtraEditor } from './ExtrasPanel';
import { FieldEditor, Labelled } from './fields';
import { asText } from './languages';
import { useEd } from './strings';

// ── What opens beside the thing that was pressed ─────────────────────────────
// The words change on the invitation as they are typed here. Typing INTO the
// invitation was the other way to do this, and half of these lines are built
// from several fields or set letter by letter — there is no one place to put a
// cursor in "Anvar & Dilnoza, 12 June".

/** At most this many: "both names" can be eight fields at a double wedding. */
const MOST = 4;

export function useSlotFields(paths: Record<string, string[]>, pick: Pick | null): TemplateField[] {
  const { template, design } = useEditor();
  return useMemo(() => {
    if (pick?.kind !== 'text') return [];
    const all = fieldsForSlot(paths, template.fields, pick.id);
    if (all.length <= MOST) return all;
    const filled = all.filter((f) => {
      const v = getPath(design.config, f.path);
      return typeof v === 'string' ? v : Object.values(asText(v)).some((x) => (x ?? '').trim());
    });
    return (filled.length ? filled : all).slice(0, MOST);
    // Chosen once per press: emptying a name must not take its own box away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths, pick?.kind, pick?.id, template]);
}

export function SelectionEditor({ onExtra, pick, fields, onClose, onEditTexts, onStyle, onAdd, onHide }: {
  onExtra: (id: string) => void;
  pick: Pick;
  fields: TemplateField[];
  onClose: () => void;
  onEditTexts: (section: string) => void;
  onStyle: (section: string) => void;
  onAdd: (after: string) => void;
  /** Missing when the section is one that is always shown. */
  onHide?: () => void;
}) {
  const e = useEd();
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="ed-pop-in">
      <button type="button" className="ed-pop-x" onClick={onClose} aria-label={e('close')}>✕</button>
      {pick.kind === 'text' && fields.map((f, i) => <FieldEditor key={f.key} field={f} autoFocus={i === 0 && f.type !== 'datetime'} />)}
      {pick.kind === 'word' && <WordEditor word={pick.id} now={pick.text ?? ''} />}
      {pick.kind === 'element' && <ExtraEditor id={pick.id} onGone={onClose} onChoose={onExtra} />}
      {(pick.kind === 'text' || pick.kind === 'word') && pick.section && (
        <button type="button" className="ed-link" onClick={() => onStyle(pick.section!)}>🎨 {e('style_section')}</button>
      )}
      {pick.kind === 'section' && (
        <div className="ed-row">
          <button type="button" className="vi-btn vi-btn-primary" onClick={() => onStyle(pick.id)}>🎨 {e('style_it')}</button>
          <button type="button" className="vi-btn vi-btn-ghost" onClick={() => onEditTexts(pick.id)}>✏️ {e('edit_texts')}</button>
          <button type="button" className="vi-btn vi-btn-ghost" onClick={() => onAdd(pick.id)}>＋ {e('add_below')}</button>
          {onHide && <button type="button" className="vi-btn vi-btn-ghost" onClick={onHide}>🚫 {e('hide')}</button>}
        </div>
      )}
    </div>
  );
}

/** A fixed label of the template — "Programme", "Open the invitation". */
function WordEditor({ word, now }: { word: string; now: string }) {
  const e = useEd();
  const { layer, lang, setLayer } = useEditor();
  const mine: LocalizedText | undefined = layer.words?.[word];
  const value = mine?.[lang];
  const write = (v: string | undefined) => setLayer((l) => {
    const next: LocalizedText = { ...l.words?.[word] };
    if (v) next[lang] = v; else delete next[lang];
    const words = { ...l.words };
    if (Object.keys(next).length) words[word] = next; else delete words[word];
    return { ...l, words: Object.keys(words).length ? words : undefined };
  }, `word.${word}.${lang}`);
  return (
    <Labelled
      label={e('label_title')}
      aside={value !== undefined && <button type="button" className="ed-link" onClick={() => write(undefined)}>{e('original')}</button>}
    >
      <input className="vi-input" autoFocus value={value ?? now} onChange={(ev) => write(ev.target.value)} aria-label={e('label_title')} />
      <span className="ed-hint">{e('label_hint')}</span>
    </Labelled>
  );
}
