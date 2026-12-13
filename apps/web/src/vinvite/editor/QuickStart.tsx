import { useState } from 'react';
import type { Locale } from '../../utils/translate';
import { LOCALES, type TemplateField } from '../templates/types';
import { useEditor } from './context';
import { FieldEditor, Labelled, useFieldLabel } from './fields';
import { asText, nameInAll } from './languages';
import { MyLookTiles } from './MyLooks';
import { LookGrid, usePairFaces } from './panels';
import { useEd } from './strings';
import { getPath } from '../templates/utils';

// ── The first minute ─────────────────────────────────────────────────────────
// Four questions, each a screen of its own: which languages, whose day, when and
// where, which look. What they answer is every line that would be wrong if it
// were left alone — the rest of the sample text is at least harmless.

/** The people this is for: two names, or one for a birthday. Short ones first. */
export function nameFields(fields: TemplateField[]): TemplateField[] {
  const named = fields.filter((f) => f.type === 'localized-text' && /^(groom|bride|honoree|name)$/i.test(f.key));
  return named.length ? named : fields.filter((f) => f.type === 'localized-text').slice(0, 1);
}

export function whereFields(fields: TemplateField[]): TemplateField[] {
  const date = fields.find((f) => f.type === 'datetime');
  const venue = fields.filter((f) => /^(venue|venueName|venueAddress|address|city)$/i.test(f.key));
  return [...(date ? [date] : []), ...venue];
}

export function QuickStart({ onDone, setLanguages }: {
  /** The names that were typed, for the invitation's title and its link. */
  onDone: (names: string[]) => void;
  setLanguages: (l: Locale[], main: Locale) => void;
}) {
  const e = useEd();
  const { template, design, lang, layer, set, setLayer } = useEditor();
  const labelOf = useFieldLabel();
  usePairFaces();
  const [step, setStep] = useState(0);
  const names = nameFields(template.fields);
  // What is typed here only. The sample names stay on the invitation until a
  // real one replaces them, so it never stands half empty.
  const [typed, setTyped] = useState<Record<string, string>>({});

  const toggle = (l: Locale) => {
    const next = LOCALES.filter((x) => (x === l ? !design.languages.includes(l) : design.languages.includes(x)));
    if (next.length) setLanguages(next, next.includes(lang) ? lang : next[0]!);
  };
  const steps = [
    {
      title: e('qs_langs'),
      body: (
        <div className="ed-chips is-big">
          {LOCALES.map((l) => (
            <button key={l} type="button" aria-pressed={design.languages.includes(l)} onClick={() => toggle(l)}>{LANGUAGE_NAMES[l]}</button>
          ))}
        </div>
      ),
    },
    {
      title: e('qs_names'),
      body: (
        <>
          {names.map((f, i) => (
            <Labelled key={f.key} label={labelOf(f)}>
              <input
                className="vi-input" autoFocus={i === 0} value={typed[f.key] ?? ''} aria-label={labelOf(f)}
                placeholder={asText(getPath(template.defaultConfig, f.path))[lang] ?? ''}
                onChange={(ev) => {
                  const v = ev.target.value;
                  setTyped((x) => ({ ...x, [f.key]: v }));
                  if (v.trim()) set(f.path, nameInAll(v, lang, design.languages), f.path);
                }}
              />
            </Labelled>
          ))}
          {design.languages.length > 1 && <p className="ed-hint">{e('qs_names_hint')}</p>}
        </>
      ),
    },
    { title: e('qs_when'), body: whereFields(template.fields).map((f) => <FieldEditor key={f.key} field={f} />) },
    {
      title: e('qs_look'),
      body: (
        <>
          <p className="ed-hint">{e('no_look_yet')}</p>
          <LookGrid value={layer.look} onChoose={(look) => setLayer((l) => ({ ...l, look }))}>
            <MyLookTiles />
          </LookGrid>
          <button type="button" className="ed-link" onClick={() => setLayer((l) => ({ ...l, look: undefined }))}>{e('qs_look_keep')}</button>
        </>
      ),
    },
  ];
  const last = step === steps.length - 1;
  const finish = () => onDone(names.map((f) => (typed[f.key] ?? '').trim()).filter(Boolean));

  return (
    <aside className="ed-start" aria-label={e('qs_title')}>
      <div className="ed-start-head">
        <strong>{e('qs_title')}</strong>
        <span className="ed-hint">{e('qs_sub')}</span>
        <div className="ed-steps" aria-hidden>{steps.map((s, i) => <i key={s.title} data-on={i <= step || undefined} />)}</div>
      </div>
      <form
        className="ed-start-body"
        onSubmit={(ev) => { ev.preventDefault(); if (last) finish(); else setStep(step + 1); }}
      >
        <h2>{steps[step]!.title}</h2>
        <div className="ed-start-fields" key={step}>{steps[step]!.body}</div>
        <div className="ed-row ed-start-foot">
          {step > 0 && <button type="button" className="vi-btn vi-btn-ghost" onClick={() => setStep(step - 1)}>{e('previous')}</button>}
          <button type="button" className="ed-link" onClick={finish}>{e('skip')}</button>
          <button type="submit" className="vi-btn vi-btn-primary">{last ? e('finish') : e('next')}</button>
        </div>
      </form>
    </aside>
  );
}

export const LANGUAGE_NAMES: Record<Locale, string> = { ru: 'Русский', uz: 'Oʻzbekcha', en: 'English' };
