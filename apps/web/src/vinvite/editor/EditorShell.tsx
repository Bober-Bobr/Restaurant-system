import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { usePlatformContacts } from '../../hooks/usePlatformContacts';
import type { Locale } from '../../utils/translate';
import { takeOffDesign } from '../design/myLooks';
import { picturesOf } from '../design/pictures';
import { slotPaths } from '../design/slots';
import { GuestsPanel } from '../GuestsPanel';
import { useViT } from '../i18n';
import { useVInviteStore } from '../store';
import { getTemplate } from '../templates';
import { EDIT_RUNTIME } from '../templates/editRuntime';
import { RichRenderer } from '../templates/RichRenderer';
import { LOCALES, type AdminLayer, type Pick, type PickRect, type RichDesignData, type SectionInfo } from '../templates/types';
import { getPath, resolveAssetUrls, setPath } from '../templates/utils';
import { AdvancedPanel } from './AdvancedPanel';
import { EditorContext, type EditorApi } from './context';
import { record, redo, startHistory, undo } from './history';
import { linkFrom, missingIn } from './languages';
import { dropExtra, patchExtra } from './extras';
import { AddPanel } from './ExtrasPanel';
import { EffectsPanel, LookPanel, PhotosPanel, TextPanel } from './panels';
import { addedMissing } from './sectionOps';
import { SectionsPanel } from './SectionsPanel';
import { PublishMenu, type PublishState } from './PublishMenu';
import { LANGUAGE_NAMES, QuickStart } from './QuickStart';
import { SelectionEditor, useSlotFields } from './Selection';
import { useEd, type EdKey } from './strings';
import { clampPanel, PANEL_W } from './panelWidth';
import './editor.css';

// ── The invitation editor ────────────────────────────────────────────────────
//
// The invitation is in the middle and everything starts from it: press a line
// and change it, press a picture and replace it. The panels on the left hold
// what cannot be pressed — a look for the whole page, the list of sections, the
// music — and one of them is open at a time.
//
// The saved design is `design`; this component owns its HISTORY and hands each
// new version to the page above, which saves it. Nothing here writes to a
// server except the file uploads.

type Tab = 'text' | 'look' | 'photos' | 'add' | 'sections' | 'effects' | 'advanced';
const RAIL: { key: Tab; icon: string; short?: EdKey; admin?: boolean }[] = [
  { key: 'text', icon: '✏️' },
  { key: 'look', icon: '🎨' },
  { key: 'photos', icon: '🖼' },
  { key: 'add', icon: '➕' },
  { key: 'sections', icon: '☰' },
  { key: 'effects', icon: '✨', short: 'effects_short' },
  { key: 'advanced', icon: '⚙️', short: 'advanced_short', admin: true },
];

/** The phone every template is drawn for, and an ordinary laptop. */
const DEVICE = { phone: 390, computer: 1280 };
/** Room the box beside a picked line needs before it has to go elsewhere. */
const POP_W = 312;

const PANEL_KEY = 'vi-editor-panel-w';
function readPanelW(): number {
  try {
    const v = Number(window.localStorage.getItem(PANEL_KEY));
    return v > 0 ? v : PANEL_W.normal;
  } catch { return PANEL_W.normal; } // a private window may refuse storage
}
function keepPanelW(w: number) {
  try { window.localStorage.setItem(PANEL_KEY, String(w)); } catch { /* nothing to keep it in */ }
}

export function EditorShell({ design: initial, onChange, projectId, name, setName, status, publish, backTo, onDelete, start, openGuests, action }: {
  /** Read once. The editor is mounted again for another invitation. */
  design: RichDesignData;
  onChange: (next: RichDesignData) => void;
  projectId?: string;
  name: string;
  setName?: (v: string) => void;
  /** "Saved", "Saving…", or what went wrong. */
  status: { text: string; bad?: boolean };
  publish?: PublishState;
  backTo: string;
  onDelete?: () => void;
  start?: boolean;
  openGuests?: boolean;
  /** A button of the page's own, for a page that does not save by itself. */
  action?: ReactNode;
}) {
  const e = useEd();
  const t = useViT();
  const uiLocale = useVInviteStore((s) => s.locale);
  const isAdmin = useVInviteStore((s) => s.user?.role === 'SYSTEM_ADMIN');
  const contacts = usePlatformContacts()('vinvite');
  const template = getTemplate(initial.templateId);

  // ── The design and its history ─────────────────────────────────────────────
  const [history, setHistory] = useState(() => startHistory(initial));
  const design = history.now;
  const told = useRef(initial);
  useEffect(() => {
    if (told.current === design) return;
    told.current = design;
    onChange(design);
  }, [design, onChange]);

  const change = useCallback((fn: (d: RichDesignData) => RichDesignData, tag: string | null = null) => {
    setHistory((h) => record(h, fn(h.now), tag, Date.now()));
  }, []);
  const set = useCallback<EditorApi['set']>((path, value, tag) => {
    change((d) => ({ ...d, config: setPath(d.config, path, value) }), tag ?? null);
  }, [change]);
  const setLayer = useCallback<EditorApi['setLayer']>((fn, tag) => {
    change((d) => ({ ...d, config: { ...d.config, adminLayer: fn((d.config.adminLayer as AdminLayer | undefined) ?? {}) } }), tag ?? null);
  }, [change]);

  // ── What is on the screen ──────────────────────────────────────────────────
  // On a phone a panel covers half the invitation, so the invitation goes first.
  const [tab, setTab] = useState<Tab | null>(() => (start || window.innerWidth <= 860 ? null : 'text'));
  const [guests, setGuests] = useState(!!openGuests && !!projectId);
  const [starting, setStarting] = useState(!!start);
  const [menu, setMenu] = useState<'publish' | 'more' | 'lang' | null>(null);
  const [device, setDevice] = useState<keyof typeof DEVICE>('phone');
  const [previewing, setPreviewing] = useState(false);
  const [lang, setLang] = useState<Locale>(() => (initial.languages.includes(uiLocale) ? uiLocale : initial.languages[0]!));
  const [group, setGroup] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [rect, setRect] = useState<PickRect | null>(null);
  const [unpick, setUnpick] = useState(0);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [section, setSection] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ after: string | null } | null>(null);
  const [focus, setFocus] = useState<string | undefined>();
  const [element, setElement] = useState<string | null>(null);
  const [play, setPlay] = useState(false);
  const [panelW, setPanelW] = useState(readPanelW);
  const [screenW, setScreenW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setScreenW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const shownW = clampPanel(panelW, screenW);
  const sizePanel = (w: number) => { const n = clampPanel(w, window.innerWidth); setPanelW(n); keepPanelW(n); };
  const grip = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    const x0 = ev.clientX;
    const w0 = shownW;
    const el = ev.currentTarget;
    el.setPointerCapture(ev.pointerId);
    // The frame under the pointer would swallow the moves; the class stops it.
    document.body.classList.add('ed-resizing');
    const move = (m: PointerEvent) => setPanelW(clampPanel(w0 + m.clientX - x0, window.innerWidth));
    const up = (m: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      document.body.classList.remove('ed-resizing');
      sizePanel(w0 + m.clientX - x0);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  // Where an extra would land. A ref: it changes on every scroll and nothing is drawn from it.
  const view = useRef({ section: '', y: 50 });

  const clearPick = useCallback(() => { setPick(null); setElement(null); setUnpick((n) => n + 1); }, []);
  const goTo = useCallback((section: string) => {
    // Asked for twice in a row it must go twice: the reader has scrolled since.
    setFocus(undefined);
    window.setTimeout(() => setFocus(section), 0);
  }, []);

  const step = useCallback((fn: typeof undo) => setHistory((h) => fn(h)), []);
  const onKey = useCallback((key: string, shift: boolean) => {
    if (key === 'z' && !shift) step(undo); else if (key === 'y' || (key === 'z' && shift)) step(redo);
  }, [step]);
  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if (!(ev.ctrlKey || ev.metaKey) || !/^[zy]$/i.test(ev.key)) return;
      ev.preventDefault();
      onKey(ev.key.toLowerCase(), ev.shiftKey);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [onKey]);

  // ── The stage ──────────────────────────────────────────────────────────────
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [guests]);
  const small = room.w > 0 && room.w < 560;
  const margin = small ? 0 : 28;
  const width = device === 'phone' && small ? room.w : DEVICE[device];
  const scale = Math.min(1, Math.max(0.1, (room.w - margin * 2) / width));
  const height = Math.max(200, (room.h - margin * 2) / scale);
  const tall = device === 'phone' && !small ? Math.min(height, 844) : height;

  // ── The template, read once ────────────────────────────────────────────────
  const read = useMemo(() => (template ? { paths: slotPaths(template.html), ...picturesOf(template.id, template.html) } : null), [template]);
  const layer = (design.config.adminLayer as AdminLayer | undefined) ?? {};
  const config = useMemo(() => (template ? resolveAssetUrls(template, design.config) : design.config), [template, design.config]);
  const api = useMemo<EditorApi | null>(
    () => (template ? { template, design, layer, lang, isAdmin, sections, set, setLayer, goTo } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [template, design, lang, isAdmin, sections, set, setLayer, goTo],
  );

  if (!template || !read || !api) return <p className="ed-hint" style={{ padding: 40 }}>{t('not_found')}</p>;

  const onPick = (p: Pick | null) => {
    setMenu(null);
    if (p?.kind === 'photo') {
      // A picture needs room to be chosen in, so it opens its panel.
      setPick(null); setPhoto(p.id === 'film.mp4' ? null : p.id); setTab('photos');
      return;
    }
    if (p?.kind === 'added') {
      // Everything about it — its words included — is on its own page.
      setPick(null); setAdding(null); setSection(p.id); setTab('sections');
      return;
    }
    setElement(p?.kind === 'element' ? p.id : null);
    setPick(p); setRect(p?.rect ?? null);
  };
  const openSection = (id: string) => { clearPick(); setAdding(null); setSection(id); setTab('sections'); };
  const setLanguages = (languages: Locale[], main: Locale) => { change((d) => ({ ...d, languages })); setLang(main); };
  const openTexts = (section: string) => {
    const g = template.groups.find((x) => x.section === section);
    clearPick(); setTab('text'); setGroup(g?.key ?? null);
  };
  const resetDesign = () => {
    setMenu(null);
    if (window.confirm(e('back_original_ask'))) setLayer((l) => takeOffDesign(l, template!));
  };
  const nameOf = (id: string) => sections.find((s) => s.id === id)?.title || id;

  return (
    <EditorContext.Provider value={api}>
      <div className="ed">
        <header className="ed-bar">
          <Link to={backTo} className="ed-icon" aria-label={t('back')} title={t('back')}>←</Link>
          {setName
            ? <input className="ed-name" value={name} onChange={(ev) => setName(ev.target.value)} aria-label={t('fld_name')} />
            : <strong className="ed-name">{name}</strong>}
          <button type="button" className="ed-icon ed-undo" disabled={!history.past.length} onClick={() => step(undo)} title={`${e('undo')} (Ctrl+Z)`} aria-label={e('undo')}>↶</button>
          <button type="button" className="ed-icon ed-undo" disabled={!history.future.length} onClick={() => step(redo)} title={`${e('redo')} (Ctrl+Y)`} aria-label={e('redo')}>↷</button>
          <span className="ed-status" data-bad={status.bad || undefined} role="status">{status.text}</span>

          <div className="ed-langs" role="group" aria-label={e('languages')}>
            {design.languages.map((l) => {
              const n = missingIn(template, design, l).length + addedMissing(layer, design.languages, l);
              return (
                <button key={l} type="button" aria-pressed={lang === l} onClick={() => { setLang(l); clearPick(); }} title={n ? e('missing', { n }) : LANGUAGE_NAMES[l]}>
                  {l.toUpperCase()}{n > 0 && <i>{n}</i>}
                </button>
              );
            })}
            <button type="button" aria-label={e('languages')} aria-expanded={menu === 'lang'} onClick={() => setMenu(menu === 'lang' ? null : 'lang')}>＋</button>
          </div>

          <div className="ed-devices" role="group">
            <button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')} title={e('phone')} aria-label={e('phone')}>📱</button>
            <button type="button" aria-pressed={device === 'computer'} onClick={() => setDevice('computer')} title={e('computer')} aria-label={e('computer')}>🖥</button>
          </div>
          {projectId && (
            <button type="button" className="vi-btn vi-btn-ghost ed-guests" aria-pressed={guests} onClick={() => { setGuests(!guests); setMenu(null); }}>
              {guests ? `🎨 ${e('design')}` : `💌 ${e('guests')}`}
            </button>
          )}
          <button type="button" className="vi-btn vi-btn-ghost" onClick={() => setPreviewing(true)}>▶ <span className="ed-wide">{e('preview')}</span></button>
          {publish && (
            <button type="button" className="vi-btn vi-btn-primary" aria-expanded={menu === 'publish'} onClick={() => setMenu(menu === 'publish' ? null : 'publish')}>
              {publish.isPublished ? `✓ ${t('published')}` : t('publish')}
            </button>
          )}
          {action}
          <button type="button" className="ed-icon" aria-label={e('more')} title={e('more')} aria-expanded={menu === 'more'} onClick={() => setMenu(menu === 'more' ? null : 'more')}>⋯</button>

          {menu && <div className="ed-away" onPointerDown={() => setMenu(null)} />}
          {menu === 'publish' && publish && <div className="ed-menu"><PublishMenu p={publish} /></div>}
          {menu === 'more' && (
            <div className="ed-menu is-list">
              {projectId && <button type="button" className="ed-narrow" onClick={() => { setGuests(!guests); setMenu(null); }}>💌 {guests ? e('design') : e('guests')}</button>}
              <button type="button" onClick={resetDesign}>↺ {e('back_original')}</button>
              {onDelete && <button type="button" className="is-danger" onClick={() => { setMenu(null); onDelete(); }}>🗑 {t('delete')}</button>}
            </div>
          )}
          {menu === 'lang' && (
            <div className="ed-menu">
              <strong>{e('languages')}</strong>
              <span className="ed-hint">{e('languages_hint')}</span>
              <div className="ed-chips">
                {LOCALES.map((l) => (
                  <button
                    key={l} type="button" aria-pressed={design.languages.includes(l)}
                    onClick={() => {
                      const next = LOCALES.filter((x) => (x === l ? !design.languages.includes(l) : design.languages.includes(x)));
                      if (next.length) setLanguages(next, next.includes(lang) ? lang : next[0]!);
                    }}
                  >{LANGUAGE_NAMES[l]}</button>
                ))}
              </div>
            </div>
          )}
        </header>

        {guests && projectId ? (
          <main className="ed-guestpage"><GuestsPanel projectId={projectId} /></main>
        ) : (
          <div className="ed-work" data-panel={starting || tab ? 'open' : undefined} style={{ '--ed-panel-w': `${shownW}px` } as React.CSSProperties}>
            {starting ? (
              <QuickStart
                setLanguages={setLanguages}
                onDone={(names) => {
                  setStarting(false);
                  setTab(window.innerWidth <= 860 ? null : 'text');
                  if (!names.length) return;
                  // A new invitation is called after its template and has no
                  // address. The people it is for are a better answer to both.
                  setName?.(names.join(' & '));
                  if (publish && !publish.slug) publish.setSlug(linkFrom(names));
                }}
              />
            ) : (
              <>
                <nav className="ed-rail">
                  {RAIL.filter((r) => !r.admin || isAdmin).map((r) => (
                    <button key={r.key} type="button" aria-pressed={tab === r.key} onClick={() => { setTab(tab === r.key ? null : r.key); setPhoto(null); setSection(null); setAdding(null); clearPick(); }}>
                      <span aria-hidden>{r.icon}</span>{e(r.short ?? (r.key as EdKey))}
                    </button>
                  ))}
                </nav>
                {tab && (
                  <aside className="ed-panel" aria-label={e(tab)}>
                    <div className="ed-panel-head">
                      <h2>{e(tab)}</h2>
                      <button type="button" className="ed-icon" onClick={() => setTab(null)} aria-label={e('close')}>✕</button>
                    </div>
                    <div className="ed-panel-body" key={tab}>
                      {tab === 'text' && <TextPanel open={group} setOpen={setGroup} />}
                      {tab === 'look' && <LookPanel />}
                      {tab === 'photos' && <PhotosPanel pictures={read.pictures} film={read.film} chosen={photo} onChoose={setPhoto} />}
                      {tab === 'add' && (
                        <AddPanel
                          spot={() => (view.current.section ? view.current : { section: template.sectionIds?.[0] ?? '', y: 50 })}
                          onAdded={(id) => { setElement(id); if (small) setTab(null); }}
                        />
                      )}
                      {tab === 'sections' && <SectionsPanel chosen={section} onChoose={setSection} adding={adding} setAdding={setAdding} onEditTexts={openTexts} />}
                      {tab === 'effects' && <EffectsPanel />}
                      {tab === 'advanced' && isAdmin && <AdvancedPanel selectedId={element} onSelect={setElement} play={play} onPlay={setPlay} names={nameOf} />}
                    </div>
                    <div
                      className="ed-grip" role="separator" aria-orientation="vertical" tabIndex={0}
                      aria-label={e('panel_width')} title={e('panel_width_hint')}
                      aria-valuemin={PANEL_W.min} aria-valuemax={PANEL_W.max} aria-valuenow={shownW}
                      onPointerDown={grip}
                      onDoubleClick={() => sizePanel(PANEL_W.normal)}
                      onKeyDown={(ev) => {
                        const by = ev.shiftKey ? 60 : 20;
                        if (ev.key === 'ArrowRight') { ev.preventDefault(); sizePanel(shownW + by); }
                        else if (ev.key === 'ArrowLeft') { ev.preventDefault(); sizePanel(shownW - by); }
                        else if (ev.key === 'Home') { ev.preventDefault(); sizePanel(PANEL_W.min); }
                        else if (ev.key === 'End') { ev.preventDefault(); sizePanel(PANEL_W.max); }
                      }}
                    />
                  </aside>
                )}
              </>
            )}

            <main className="ed-stage" ref={stage} onPointerDown={(ev) => { if (ev.target === ev.currentTarget) clearPick(); }}>
              {room.w > 0 && (
                <div className="ed-device" data-device={small ? 'bare' : device} style={{ width: width * scale, height: tall * scale }}>
                  <div style={{ width, height: tall, transform: scale === 1 ? undefined : `scale(${scale})`, transformOrigin: '0 0' }}>
                    <RichRenderer
                      // The film is chosen as the page is built, so that one
                      // choice is the only thing that rebuilds it.
                      key={`${layer.film ?? 'on'}:${layer.art?.['film.mp4'] ?? ''}`}
                      html={template.html} config={config} languages={design.languages} contacts={contacts}
                      interactive adminEdit editRuntime={EDIT_RUNTIME} adminPlay={play} adminSelected={element} lang={lang}
                      focusSection={focus} unpick={unpick}
                      onPick={onPick} onPickRect={setRect} onSections={setSections} onKey={onKey}
                      // Only what Design+ made answers this way; an extra is picked
                      // like everything else on the page.
                      onAdminSelect={(id) => { setElement(id); if (id && isAdmin) { setPick(null); setTab('advanced'); } }}
                      onView={(v) => { view.current = v; }}
                      onElement={(id, patch) => {
                        if (!patch) { clearPick(); setElement(null); }
                        setLayer((l) => (patch ? patchExtra(l, id, patch) : dropExtra(l, id)), patch ? `pose.${id}` : undefined);
                      }}
                      onAdminMove={(id, x, y, kf) => setLayer((l) => ({
                        ...l,
                        elements: (l.elements ?? []).map((el) => {
                          if (el.id !== id) return el;
                          if (kf != null && el.path?.[kf]) return { ...el, path: el.path.map((p, i) => (i === kf ? { ...p, x, y } : p)) };
                          return { ...el, x, y };
                        }),
                      }))}
                    />
                  </div>
                </div>
              )}
              {pick && rect && (
                <Popover
                  key={`${pick.kind}:${pick.id}`} rect={rect} onExtra={setElement} scale={scale} room={room}
                  left={(room.w - width * scale) / 2} top={(room.h - tall * scale) / 2} docked={small} paths={read.paths} pick={pick}
                  onClose={clearPick} onEditTexts={openTexts} onStyle={openSection}
                  onAdd={(after) => { openSection(after); setAdding({ after }); }}
                  onHide={(() => {
                    const opt = pick.kind === 'section' ? sections.find((s) => s.id === pick.id)?.opt : undefined;
                    const flag = opt && template.fields.find((f) => f.type === 'toggle' && f.path === `hidden.${opt}`);
                    if (!flag || getPath(design.config, flag.path) === true) return undefined;
                    return () => { set(flag.path, true); clearPick(); };
                  })()}
                />
              )}
            </main>
          </div>
        )}

        {previewing && (
          <div className="ed-preview" role="dialog" aria-label={e('preview')}>
            <div className="ed-preview-bar">
              <div className="ed-devices" role="group">
                <button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')}>📱 {e('phone')}</button>
                <button type="button" aria-pressed={device === 'computer'} onClick={() => setDevice('computer')}>🖥 {e('computer')}</button>
              </div>
              <button type="button" className="vi-btn vi-btn-primary" onClick={() => setPreviewing(false)}>{e('close')}</button>
            </div>
            {/* Exactly what a guest gets: the opening, the film, the music. */}
            <div className="ed-preview-page" data-device={device}>
              <RichRenderer html={template.html} config={config} languages={design.languages} contacts={contacts} />
            </div>
          </div>
        )}
      </div>
    </EditorContext.Provider>
  );
}

/** The box beside what was pressed, riding it as the invitation scrolls. */
function Popover({ onExtra, rect, scale, room, left, top, docked, paths, pick, onClose, onEditTexts, onStyle, onAdd, onHide }: {
  onExtra: (id: string) => void; rect: PickRect; scale: number; room: { w: number; h: number }; left: number; top: number; docked: boolean;
  paths: Record<string, string[]>; pick: Pick;
  onClose: () => void; onEditTexts: (section: string) => void; onStyle: (section: string) => void; onAdd: (after: string) => void; onHide?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(160);
  const fields = useSlotFields(paths, pick);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setTall(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  let style: React.CSSProperties | undefined;
  if (!docked) {
    const r = { x: left + rect.x * scale, y: top + rect.y * scale, w: rect.w * scale, h: rect.h * scale };
    const clampY = (y: number) => Math.max(10, Math.min(room.h - tall - 10, y));
    // Beside the invitation when there is room, so the words being changed are
    // never under the box that changes them. Below it, or above, when not.
    if (left >= POP_W + 14) style = { left: room.w - left + 14, top: clampY(r.y + r.h / 2 - tall / 2) };
    else {
      const under = r.y + r.h + 12;
      style = {
        left: Math.max(10, Math.min(room.w - POP_W - 10, r.x + r.w / 2 - POP_W / 2)),
        top: under + tall < room.h ? Math.max(10, under) : clampY(r.y - tall - 12),
      };
    }
  }
  return (
    <div ref={box} className={`ed-pop${docked ? ' is-docked' : ''}`} style={style} role="dialog">
      <SelectionEditor onExtra={onExtra} pick={pick} fields={fields} onClose={onClose} onEditTexts={onEditTexts} onStyle={onStyle} onAdd={onAdd} onHide={onHide} />
    </div>
  );
}
