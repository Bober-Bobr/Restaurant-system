import { NumberField } from '../../components/ui/NumberField';
import { PhotoUploadField } from '../../components/PhotoUploadField';
import { VideoUploadField } from '../../components/VideoUploadField';
import { useViT } from '../i18n';
import { ADMIN_FONTS, type AdminElement, type AdminKeyframe, type AdminLayer, type AdminSectionStyle } from '../templates/types';
import { useEditor } from './context';
import { Switch } from './fields';

// ── Advanced (system administrators) ─────────────────────────────────────────
// The exact tools: photos and videos laid over a section with their position,
// rotation, timing and motion path, and one section styled apart from the rest.
// What used to be the whole of Design+; everything most people came to it for is
// in the Look panel now.

const panelInput: React.CSSProperties = {
  background: 'var(--vi-card)', border: '1px solid var(--vi-border)', borderRadius: 10,
  color: 'var(--vi-text)', padding: '9px 12px', fontSize: 13, fontFamily: 'inherit', outline: 'none', width: '100%',
  // A select is as wide as its longest option, and a section is named by its
  // own heading: without these one long title pushed the panel sideways.
  maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', textOverflow: 'ellipsis',
};
const panelLabel: React.CSSProperties = { fontSize: 12.5, color: 'var(--vi-muted)', fontWeight: 650 };

const ANIMS: { key: AdminElement['anim']; label: string }[] = [
  { key: 'none', label: '—' },
  { key: 'fade-in', label: 'Fade in' },
  { key: 'slide-up', label: 'Slide up' },
  { key: 'zoom', label: 'Zoom' },
  { key: 'float', label: 'Float' },
  { key: 'pulse', label: 'Pulse' },
  { key: 'spin', label: 'Spin' },
];

export function AdvancedPanel({ selectedId, onSelect, play, onPlay, names }: {
  // Settings are shown for ONE element at a time — the one picked in the
  // preview. Listing every element's controls at once made the panel a wall of
  // sliders with no way to tell which shape on the page each belonged to.
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  play: boolean;
  onPlay: (on: boolean) => void;
  /** A section by its own heading rather than by its id. */
  names: (section: string) => string;
}) {
  const t = useViT();
  const { template, layer, setLayer, goTo: onFocusSection } = useEditor();
  const elements = layer.elements ?? [];
  const styles = layer.styles ?? [];
  const sections = template.sectionIds ?? [];

  const save = (next: AdminLayer) => setLayer(() => next, 'advanced');
  // Editing an element scrolls to the section it lives in, so the change is
  // visible without hunting for it. 'fixed' elements are already on screen.
  const focusAnchor = (anchor: string | undefined) => {
    if (anchor && anchor !== 'fixed') onFocusSection(anchor);
  };
  const setElement = (id: string, patch: Partial<AdminElement>) => {
    focusAnchor(patch.anchor ?? elements.find((e) => e.id === id)?.anchor);
    save({ ...layer, elements: elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
  };
  const addElement = (type: AdminElement['type']) => {
    const anchor = sections[0] ?? 'fixed';
    focusAnchor(anchor);
    const id = Math.random().toString(36).slice(2, 9);
    save({
      ...layer,
      elements: [...elements, { id, type, src: '', anchor, x: 50, y: 50, w: 30, rotate: 0, anim: 'none' }],
    });
    // A new element has no image yet, so it renders nothing in the preview and
    // could not be clicked there — it has to open on its own or it is lost.
    onSelect(id);
  };
  const removeElement = (id: string) => {
    if (selectedId === id) onSelect(null);
    save({ ...layer, elements: elements.filter((e) => e.id !== id) });
  };

  const setStyle = (section: string, patch: Partial<AdminSectionStyle>) => {
    onFocusSection(section);
    const existing = styles.find((s) => s.section === section);
    const next = existing
      ? styles.map((s) => (s.section === section ? { ...s, ...patch } : s))
      : [...styles, { section, ...patch }];
    save({ ...layer, styles: next });
  };
  const setAccent = (section: string, color: string | undefined) =>
    setStyle(section, { vars: color ? Object.fromEntries((template.accentVars ?? []).map((v) => [v, color])) : undefined });
  const removeStyle = (section: string) => save({ ...layer, styles: styles.filter((s) => s.section !== section) });
  const styledSections = styles.map((s) => s.section);
  const unstyled = sections.filter((s) => !styledSections.includes(s));

  const num = (v: number | undefined, d: number) => (v == null ? d : v);
  const slider = (el: AdminElement, key: 'x' | 'y' | 'w' | 'rotate' | 'radius', label: string, min: number, max: number, d: number) => (
    <label style={{ display: 'grid', gap: 2, fontSize: 11, color: 'var(--vi-muted)' }}>
      {label}: {num(el[key], d)}
      <input type="range" min={min} max={max} value={num(el[key], d)} onChange={(e) => setElement(el.id, { [key]: Number(e.target.value) })} />
    </label>
  );

  return (
    <>
          <Switch label={`▶ ${t('adm_play')}`} on={play} onChange={onPlay} />
          {/* ── Overlay elements ── */}
          <div>
            <div style={{ ...panelLabel, marginBottom: 8 }}>{t('adm_elements')}</div>
            <div style={{ display: 'grid', gap: 10 }}>
              {elements.length === 0 && (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--vi-muted)' }}>{t('adm_no_elements')}</p>
              )}
              {elements.map((el) => {
                const selected = el.id === selectedId;
                return (
                <div key={el.id} style={{
                  padding: selected ? 12 : '8px 10px', borderRadius: 12,
                  background: selected ? 'var(--vi-bg-soft)' : 'transparent',
                  border: `1px solid ${selected ? 'var(--vi-ring)' : 'var(--vi-border)'}`,
                  display: 'grid', gap: selected ? 10 : 0,
                }}>
                  {/* The row itself is the picker. Clicking it selects the
                      element and takes the preview to the section it lives in,
                      which is the same thing clicking it in the preview does. */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => { onSelect(selected ? null : el.id); if (!selected) focusAnchor(el.anchor); }}
                      aria-expanded={selected}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0,
                        padding: 0, background: 'none', border: 'none', cursor: 'pointer',
                        color: selected ? 'var(--vi-accent)' : 'var(--vi-text)', font: 'inherit', fontSize: 12.5, textAlign: 'left',
                      }}
                    >
                      <span style={{ fontSize: 15 }}>{el.type === 'video' ? '🎬' : '🖼'}</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {el.anchor === 'fixed' ? t('adm_fixed') : names(el.anchor)}
                        {el.cover ? ` · ${t('adm_cover')}` : ''}
                        {!el.src ? ` · ${t('adm_no_source')}` : ''}
                      </span>
                      <span style={{ marginLeft: 'auto', color: 'var(--vi-accent)', fontSize: 11 }}>{selected ? '▲' : '▼'}</span>
                    </button>
                    <button type="button" className="vi-btn vi-btn-ghost" style={{ fontSize: 11, padding: '4px 10px' }} onClick={() => removeElement(el.id)}>{t('delete')}</button>
                  </div>

                  {selected && (
                  <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <select value={el.anchor} onChange={(e) => setElement(el.id, { anchor: e.target.value })} style={{ ...panelInput, width: 'auto', padding: '6px 8px', fontSize: 12 }}>
                      {sections.map((sec) => <option key={sec} value={sec}>{names(sec)}</option>)}
                      <option value="fixed">{t('adm_fixed')}</option>
                    </select>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--vi-text)', marginLeft: 'auto' }}>
                      <input type="checkbox" checked={!!el.cover} onChange={(e) => setElement(el.id, { cover: e.target.checked || undefined })} />
                      {t('adm_cover')}
                    </label>
                  </div>

                  {el.type === 'photo' ? (
                    <PhotoUploadField label="" value={el.src || null} onChange={(url) => setElement(el.id, { src: url ?? '' })} restaurantId="" height={90} />
                  ) : (
                    <div style={{ display: 'grid', gap: 6 }}>
                      <VideoUploadField value={el.src || null} onChange={(url) => setElement(el.id, { src: url ?? '' })} restaurantId="" />
                      {!el.src && (
                        <input style={panelInput} placeholder={t('adm_video_url')} value={el.src} onChange={(e) => setElement(el.id, { src: e.target.value })} />
                      )}
                    </div>
                  )}

                  {!el.cover && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '4px 12px' }}>
                      <p style={{ gridColumn: '1 / -1', margin: 0, fontSize: 11, color: 'var(--vi-accent)' }}>↔ {t('adm_drag_hint')}</p>
                      {slider(el, 'w', 'W %', 4, 100, 30)}
                      {slider(el, 'rotate', '°', -180, 180, 0)}
                      {slider(el, 'radius', 'R px', 0, 200, 0)}
                      <label style={{ display: 'grid', gap: 2, fontSize: 11, color: 'var(--vi-muted)' }}>
                        Opacity: {num(el.opacity, 1)}
                        <input type="range" min={0.1} max={1} step={0.05} value={num(el.opacity, 1)} onChange={(e) => setElement(el.id, { opacity: Number(e.target.value) })} />
                      </label>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <select value={el.anim ?? 'none'} onChange={(e) => setElement(el.id, { anim: e.target.value as AdminElement['anim'] })} style={{ ...panelInput, width: 'auto', padding: '6px 8px', fontSize: 12 }}>
                      {ANIMS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                    </select>
                    {el.anim && !['none', 'float', 'pulse', 'spin'].includes(el.anim) && (
                      <>
                        <label style={{ fontSize: 11, color: 'var(--vi-muted)' }}>s:
                          <NumberField min={0.2} max={10} step={0.2} value={num(el.animDur, 1.6)} onChange={(n) => setElement(el.id, { animDur: n })} style={{ ...panelInput, width: 62, padding: '4px 6px', marginLeft: 4 }} />
                        </label>
                        <label style={{ fontSize: 11, color: 'var(--vi-muted)' }}>+s:
                          <NumberField min={0} max={10} step={0.2} value={num(el.animDelay, 0)} onChange={(n) => setElement(el.id, { animDelay: n })} style={{ ...panelInput, width: 62, padding: '4px 6px', marginLeft: 4 }} />
                        </label>
                      </>
                    )}
                    <label style={{ fontSize: 11, color: 'var(--vi-muted)', marginLeft: 'auto' }}>z:
                      <NumberField min={-1} max={99} value={num(el.z, el.cover ? 0 : 5)} onChange={(n) => setElement(el.id, { z: n })} style={{ ...panelInput, width: 56, padding: '4px 6px', marginLeft: 4 }} />
                    </label>
                  </div>

                  {!el.cover && <PathEditor el={el} setElement={setElement} />}
                  </>
                  )}
                </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" className="vi-btn vi-btn-ghost" style={{ fontSize: 12 }} onClick={() => addElement('photo')}>＋ {t('adm_add_photo')}</button>
              <button type="button" className="vi-btn vi-btn-ghost" style={{ fontSize: 12 }} onClick={() => addElement('video')}>＋ {t('adm_add_video')}</button>
            </div>
          </div>

          {/* ── Per-section styles ── */}
          <div>
            <div style={{ ...panelLabel, marginBottom: 8 }}>{t('adm_styles')}</div>
            <div style={{ display: 'grid', gap: 8 }}>
              {styles.map((s) => (
                <div key={s.section} style={{ padding: 10, borderRadius: 12, background: 'var(--vi-bg-soft)', border: '1px solid var(--vi-border)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 12.5, color: 'var(--vi-text)' }}>{names(s.section)}</strong>
                  <label style={{ fontSize: 11, color: 'var(--vi-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    {t('adm_bg')}
                    <input type="color" value={s.background ?? '#f6efe3'} onChange={(e) => setStyle(s.section, { background: e.target.value })} />
                  </label>
                  <label style={{ fontSize: 11, color: 'var(--vi-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    {t('adm_text')}
                    <input type="color" value={s.text ?? '#3d2e21'} onChange={(e) => setStyle(s.section, { text: e.target.value })} />
                  </label>
                  <label style={{ fontSize: 11, color: 'var(--vi-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    {t('adm_accent')}
                    <input type="color" value={Object.values(s.vars ?? {})[0] ?? '#c6a35c'} onChange={(e) => setAccent(s.section, e.target.value)} />
                  </label>

                  {/* The face. A picker rather than a text box — see ADMIN_FONTS:
                      a family the runtime cannot fetch does not fail, it silently
                      falls back to the system serif. Each option is set in its own
                      face so the list shows what it is offering. */}
                  <label style={{ fontSize: 11, color: 'var(--vi-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    {t('adm_font')}
                    <select
                      value={s.font ?? ''}
                      onChange={(e) => setStyle(s.section, { font: e.target.value || undefined })}
                      style={{ ...panelInput, width: 'auto', padding: '3px 6px', fontSize: 11, fontFamily: ADMIN_FONTS.find((f) => f.key === s.font)?.stack }}
                    >
                      <option value="">{t('adm_font_default')}</option>
                      {ADMIN_FONTS.map((f) => (
                        <option key={f.key} value={f.key} style={{ fontFamily: f.stack }}>{f.label}</option>
                      ))}
                    </select>
                  </label>

                  {/* The shadow the section's type casts. Its colour only appears
                      once there is a shadow to colour — a colour well beside a
                      slider at zero is a control that does nothing. */}
                  <label style={{ fontSize: 11, color: 'var(--vi-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    {t('adm_shadow')}
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={s.shadow ?? 0}
                      onChange={(e) => setStyle(s.section, { shadow: Number(e.target.value) || undefined })}
                      style={{ width: 78 }}
                    />
                  </label>
                  {!!s.shadow && (
                    <input
                      type="color"
                      aria-label={t('adm_shadow')}
                      value={s.shadowColor ?? '#000000'}
                      onChange={(e) => setStyle(s.section, { shadowColor: e.target.value })}
                    />
                  )}

                  <button type="button" className="vi-btn vi-btn-ghost" style={{ fontSize: 11, padding: '4px 10px', marginLeft: 'auto' }} onClick={() => removeStyle(s.section)}>{t('delete')}</button>
                </div>
              ))}
            </div>
            {unstyled.length > 0 && (
              <select
                value=""
                onChange={(e) => { if (e.target.value) setStyle(e.target.value, {}); }}
                style={{ ...panelInput, width: 'auto', padding: '6px 8px', fontSize: 12, marginTop: 8 }}
              >
                <option value="">＋ {t('adm_add_style')}</option>
                {unstyled.map((s) => <option key={s} value={s}>{names(s)}</option>)}
              </select>
            )}
          </div>

    </>
  );
}

// ── Motion path: numbered keyframes the element travels through ──────────────
// Positions are dragged in the preview (numbered markers); here each stop only
// exposes its optional pose overrides (rotate / scale / opacity) plus the
// path's duration, easing and repeat mode.
function PathEditor({ el, setElement }: {
  el: AdminElement;
  setElement: (id: string, patch: Partial<AdminElement>) => void;
}) {
  const t = useViT();
  const path = el.path ?? [];
  const setKf = (i: number, patch: Partial<AdminKeyframe>) =>
    setElement(el.id, { path: path.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const addKf = () => {
    const last = path[path.length - 1] ?? { x: el.x ?? 50, y: el.y ?? 50 };
    setElement(el.id, {
      path: [...path, { x: Math.min(100, (last.x ?? 50) + 12), y: Math.min(100, (last.y ?? 50) + 12) }],
    });
  };
  const removeKf = (i: number) => {
    const next = path.filter((_, j) => j !== i);
    setElement(el.id, { path: next.length ? next : undefined });
  };
  const kfNum = (v: number | undefined, d: number) => (v == null ? d : v);

  return (
    <div style={{ display: 'grid', gap: 8, padding: 10, borderRadius: 10, background: 'var(--vi-accent-soft)', border: '1px dashed var(--vi-ring)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--vi-accent)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>🎞 {t('adm_path')}</span>
        <button type="button" className="vi-btn vi-btn-ghost" style={{ fontSize: 11, padding: '3px 10px', marginLeft: 'auto' }} onClick={addKf}>＋ {t('adm_add_kf')}</button>
      </div>

      {path.length > 0 && (
        <>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--vi-accent)' }}>↔ {t('adm_kf_hint')}</p>
          {path.map((p, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{
                width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
                border: '2px dashed rgba(167,139,250,0.95)', background: 'rgba(124,58,237,0.35)',
                color: 'var(--vi-accent)', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}>{i + 2}</span>
              <label style={{ fontSize: 11, color: 'var(--vi-muted)' }}>°
                <NumberField min={-360} max={360} value={kfNum(p.rotate, el.rotate ?? 0)} onChange={(n) => setKf(i, { rotate: n })} style={{ ...panelInput, width: 58, padding: '4px 6px', marginLeft: 4 }} />
              </label>
              <label style={{ fontSize: 11, color: 'var(--vi-muted)' }}>×
                <NumberField min={0.1} max={5} step={0.1} value={kfNum(p.scale, 1)} onChange={(n) => setKf(i, { scale: n })} style={{ ...panelInput, width: 58, padding: '4px 6px', marginLeft: 4 }} />
              </label>
              <label style={{ fontSize: 11, color: 'var(--vi-muted)' }}>α
                <NumberField min={0} max={1} step={0.05} value={kfNum(p.opacity, 1)} onChange={(n) => setKf(i, { opacity: n })} style={{ ...panelInput, width: 58, padding: '4px 6px', marginLeft: 4 }} />
              </label>
              <button type="button" className="vi-btn vi-btn-ghost" style={{ fontSize: 11, padding: '3px 9px', marginLeft: 'auto' }} onClick={() => removeKf(i)}>✕</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: 11, color: 'var(--vi-muted)' }}>{t('adm_dur')}:
              <NumberField min={0.5} max={60} step={0.5} value={kfNum(el.pathDur, 6)} onChange={(n) => setElement(el.id, { pathDur: n })} style={{ ...panelInput, width: 62, padding: '4px 6px', marginLeft: 4 }} />
            </label>
            <select value={el.pathEase ?? 'ease-in-out'} onChange={(e) => setElement(el.id, { pathEase: e.target.value as AdminElement['pathEase'] })} style={{ ...panelInput, width: 'auto', padding: '5px 8px', fontSize: 12 }}>
              <option value="ease-in-out">ease-in-out</option>
              <option value="ease">ease</option>
              <option value="linear">linear</option>
            </select>
            <select value={el.pathMode ?? 'loop'} onChange={(e) => setElement(el.id, { pathMode: e.target.value as AdminElement['pathMode'] })} style={{ ...panelInput, width: 'auto', padding: '5px 8px', fontSize: 12 }}>
              <option value="loop">{t('adm_loop')}</option>
              <option value="alternate">{t('adm_alt')}</option>
              <option value="once">{t('adm_once')}</option>
            </select>
          </div>
        </>
      )}
    </div>
  );
}

