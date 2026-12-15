import { useEffect, useState } from 'react';
import { isHexColor, toHex6 } from './contrast';

/**
 * A colour control for the designer's panels: a swatch plus a hex box.
 *
 * The two panels each had their own, and both made a colour hard to set:
 *
 *  · An empty field drew its swatch BLACK (or a fixed dark grey on the theme
 *    panel) whatever was actually on the page. On a dark plaque, whose text is
 *    automatically light, the panel claimed the text was black — and picking
 *    black from that swatch did nothing at all, because choosing the value an
 *    input already holds fires no change.
 *  · The hex box wrote every keystroke. "#ff" on the way to "#ff0000" was saved
 *    (and autosaved) as a colour no browser can draw, so the block fell back to
 *    whatever it inherited — the editor's own beige in the builder, black on
 *    the published page — and the two disagreed about what the plaque looked
 *    like.
 *
 * Here the swatch shows the colour in use (`auto` when the field is empty), the
 * box keeps a draft and only commits a real `#rgb`/`#rrggbb` (or empty, which
 * means automatic), and an unfinished draft is put back on blur.
 */
export function ColorField({ value, auto, onChange, resetLabel, inputStyle }: {
  value: string | null | undefined;
  /** The colour shown when the field is empty — what the page is actually using. */
  auto: string;
  onChange: (v: string) => void;
  /** Shown as a link under the field while it holds a value. */
  resetLabel?: string;
  inputStyle?: React.CSSProperties;
}) {
  const committed = (value ?? '').trim();
  const [draft, setDraft] = useState(committed);
  // Follow the stored value when something else changes it (a reset, the
  // swatch, another plaque loading). A draft still being typed never commits,
  // so it never triggers this and is left alone.
  useEffect(() => { setDraft((d) => (d.trim() === committed ? d : committed)); }, [committed]);

  const commit = (v: string) => {
    setDraft(v);
    const t = v.trim();
    if (t === '' || isHexColor(t)) onChange(t);
  };
  const swatch = toHex6(committed) ?? toHex6(auto) ?? '#000000';
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          type="color"
          value={swatch}
          onChange={(e) => commit(e.target.value)}
          style={{ width: 42, height: 36, flexShrink: 0, borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', cursor: 'pointer' }}
        />
        <input
          style={{ ...inputStyle, borderColor: draft && !isHexColor(draft) ? 'rgba(224,122,106,0.8)' : inputStyle?.borderColor }}
          value={draft}
          placeholder={auto}
          spellCheck={false}
          onChange={(e) => commit(e.target.value)}
          onBlur={() => { if (draft.trim() !== '' && !isHexColor(draft)) setDraft(committed); }}
        />
      </div>
      {committed && resetLabel ? (
        <button type="button" onClick={() => commit('')} style={{ justifySelf: 'start', background: 'none', border: 'none', color: 'rgba(226,232,240,0.55)', fontSize: 11, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>{resetLabel}</button>
      ) : null}
    </div>
  );
}
