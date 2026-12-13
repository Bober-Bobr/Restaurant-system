import { useEffect, useMemo, useState } from 'react';
import { FACES, getFontPair } from '../design/fontPairs';
import { fieldsForSlot } from '../design/slots';
import { isPlain, patchText, textKey, TEXT_SIZE, TEXT_SPACING } from '../design/textLooks';
import type { LocalizedText, Pick, TemplateField, TextLook } from '../templates/types';
import { getPath } from '../templates/utils';
import { useEditor } from './context';
import { Colours, ExtraEditor } from './ExtrasPanel';
import { FieldEditor, Labelled } from './fields';
import { asText } from './languages';
import { Slider, usePairFaces } from './panels';
import { useEd, type EdKey } from './strings';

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
      {(pick.kind === 'text' || pick.kind === 'word') && <TextStyle pick={pick} />}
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

// ── How the pressed line is drawn ────────────────────────────────────────────
// Folded by default: most presses are to change the words. Once somebody opens
// it, it stays open from one line to the next, since they are styling lines.
let styleOpen = false;
type Tri = boolean | undefined;
/** As designed → on → off → as designed. "Off" is how a bold heading is made plain. */
const nextTri = (v: Tri): Tri => (v === undefined ? true : v ? false : undefined);

function TextStyle({ pick }: { pick: Pick }) {
  const e = useEd();
  const { layer, setLayer } = useEditor();
  const [open, setOpen] = useState(styleOpen);
  usePairFaces();
  const pair = getFontPair(layer.look?.fonts);
  const faces = { display: pair?.display ?? "'Playfair Display', Georgia, serif", body: pair?.body ?? 'inherit' };
  const key = textKey(pick);
  if (!key) return null;
  const now: TextLook = layer.texts?.[key] ?? {};
  const put = (patch: Partial<TextLook> | null, tag?: string) => setLayer((l) => patchText(l, key, patch), tag && `text.${key}.${tag}`);
  const toggle = (open: boolean) => { styleOpen = open; setOpen(open); };
  const state = (v: Tri) => e(v === undefined ? 'ts_state_own' : v ? 'ts_state_on' : 'ts_state_off');
  const tri = (k: 'italic' | 'upper', label: EdKey, face: React.CSSProperties, sign: string) => (
    <button
      type="button" aria-pressed={now[k] === true ? 'true' : now[k] === false ? 'mixed' : 'false'} style={face}
      title={`${e(label)}: ${state(now[k])}`} aria-label={`${e(label)}: ${state(now[k])}`}
      onClick={() => put({ [k]: nextTri(now[k]) })}
    >{sign}</button>
  );
  const bold: Tri = now.weight === 'bold' ? true : now.weight === 'normal' ? false : undefined;

  return (
    <div className="ed-tstyle">
      <button type="button" className="ed-tstyle-head" aria-expanded={open} onClick={() => toggle(!open)}>
        <span>🅰 {e('text_style')}{!isPlain(now) && <i aria-hidden> •</i>}</span><b aria-hidden>{open ? '▴' : '▾'}</b>
      </button>
      {open && (
        <div className="ed-tstyle-body">
          <span className="ed-label">{e('ts_colour')}</span>
          <Colours value={now.colour} onChange={(colour, dragging) => put({ colour }, dragging ? 'colour' : undefined)} />
          <span className="ed-label">{e('ts_font')}</span>
          <div className="ed-faces">
            <button type="button" aria-pressed={!now.font} onClick={() => put({ font: undefined })}>{e('ts_font_own')}</button>
            <button type="button" aria-pressed={now.font === 'display'} onClick={() => put({ font: 'display' })} style={{ fontFamily: faces.display }}>{e('face_own')}</button>
            <button type="button" aria-pressed={now.font === 'body'} onClick={() => put({ font: 'body' })} style={{ fontFamily: faces.body }}>{e('face_body')}</button>
            {FACES.map((f) => <button key={f.key} type="button" aria-pressed={now.font === f.key} onClick={() => put({ font: f.key })} style={{ fontFamily: f.stack }}>{f.label}</button>)}
          </div>
          <div className="ed-tstyle-marks">
            <button
              type="button" aria-pressed={bold === true ? 'true' : bold === false ? 'mixed' : 'false'} style={{ fontWeight: 800 }}
              title={`${e('ts_bold')}: ${state(bold)}`} aria-label={`${e('ts_bold')}: ${state(bold)}`}
              onClick={() => { const n = nextTri(bold); put({ weight: n === undefined ? undefined : n ? 'bold' : 'normal' }); }}
            >B</button>
            {tri('italic', 'ts_italic', { fontStyle: 'italic', fontFamily: 'Georgia, serif' }, 'I')}
            {tri('upper', 'ts_caps', { letterSpacing: '.04em' }, 'AA')}
            <span className="ed-tstyle-gap" />
            {(['left', 'center', 'right'] as const).map((a) => (
              <button
                key={a} type="button" aria-pressed={now.align === a} title={`${e('ts_align')}: ${e(`al_${a}` as EdKey)}`} aria-label={`${e('ts_align')}: ${e(`al_${a}` as EdKey)}`}
                onClick={() => put({ align: now.align === a ? undefined : a })}
              ><Lines align={a} /></button>
            ))}
          </div>
          <Slider
            label={e('ts_size')} min={TEXT_SIZE.min} max={TEXT_SIZE.max} step={0.05} value={now.size ?? 1}
            show={(v) => `${Math.round(v * 100)}%`} onChange={(size) => put({ size: Math.abs(size - 1) < 0.001 ? undefined : size }, 'size')}
          />
          <Slider
            label={e('ts_spacing')} min={TEXT_SPACING.min} max={TEXT_SPACING.max} step={0.01} value={now.spacing ?? 0}
            show={(v) => (now.spacing == null ? e('ts_state_own') : `${Math.round(v * 100) / 100} em`)} onChange={(spacing) => put({ spacing }, 'spacing')}
          />
          {!isPlain(now) && <button type="button" className="ed-link" onClick={() => put(null)}>↺ {e('ts_reset')}</button>}
        </div>
      )}
    </div>
  );
}

/** Three lines laid as the alignment they stand for. */
function Lines({ align }: { align: 'left' | 'center' | 'right' }) {
  const x = (w: number) => (align === 'left' ? 2 : align === 'right' ? 16 - w : (18 - w) / 2);
  return (
    <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden>
      {[14, 9, 12].map((w, i) => <rect key={i} x={x(w)} y={1 + i * 5} width={w} height="2" rx="1" fill="currentColor" />)}
    </svg>
  );
}
