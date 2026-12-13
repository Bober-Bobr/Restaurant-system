import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdminElement, AdminLayer, Pick, PickRect, RichRendererProps, RsvpPayload, SectionInfo } from './types';
import { absoluteLayer, artOf, dressHtml, dressPatch } from '../design/dress';
import { ADMIN_RUNTIME } from './adminRuntime';
import { UZ_DATES } from './uzDates';
import { unblockFonts } from './unblockFonts';
import { isLiteDevice } from '../../utils/deviceTier';

// Hosts a rich template inside a sandboxed iframe. The template's HTML/CSS/JS is
// injected via `srcdoc` together with a `window.__CONFIG__` object. The iframe
// runs with `allow-scripts` but WITHOUT `allow-same-origin`, so its scripts can
// animate freely yet cannot touch the v-invite.uz origin (cookies, localStorage,
// the auth store).
//
// The srcdoc is built ONCE from the initial props and kept stable afterwards —
// config/language changes are pushed in via postMessage, so the iframe never
// reloads (and the opening animation never replays) while editing.

type InMsg =
  | { type: 'vinvite:rsvp'; payload: RsvpPayload }
  | { type: 'vinvite:height'; height: number }
  | { type: 'vinvite:admin-move'; id: string; x: number; y: number; kf?: number }
  | { type: 'vinvite:admin-select'; id: string | null }
  | { type: 'vinvite:pick'; pick: Pick | null }
  | { type: 'vinvite:pick-rect'; rect: PickRect }
  | { type: 'vinvite:sections'; sections: SectionInfo[] }
  | { type: 'vinvite:key'; key: string; shift: boolean }
  | { type: 'vinvite:element'; id: string; patch: Partial<AdminElement> | null }
  | { type: 'vinvite:view'; section: string; y: number };

/**
 * Makes the template believe the reader asked for no motion.
 *
 * This runs BEFORE the template's own script, which is the whole point: every
 * template reads `matchMedia('(prefers-reduced-motion: reduce)')` once, at boot,
 * and branches on it — skipping the intro sequence, revealing every section
 * instead of observing it into view, and never creating the <source> for the
 * opening film. Shimming the query therefore buys the entire still mode with no
 * change to any template, and no second code path to keep in step.
 *
 * The editor's own frame uses it too: the opening, the film and the reveals are
 * what the Preview button is for, and a page that is still arriving is a page
 * whose words cannot be pressed.
 *
 * `(prefers-reduced-motion: no-preference)` must answer FALSE, hence testing the
 * query text rather than returning `matches: true` for anything.
 */
const QUIET_MOTION = `
  (function () {
    var real = window.matchMedia ? window.matchMedia.bind(window) : null;
    function fake(q) {
      return {
        matches: /reduce/.test(q), media: q, onchange: null,
        addListener: function () {}, removeListener: function () {},
        addEventListener: function () {}, removeEventListener: function () {},
        dispatchEvent: function () { return false; },
      };
    }
    window.matchMedia = function (q) {
      if (/prefers-reduced-motion/.test(String(q))) return fake(String(q));
      return real ? real(q) : fake(String(q));
    };
  })();
`;

const STILL_SHIM = `
  (function () {
    /**
     * A cover is silent, and this is what makes it silent.
     *
     * Every template starts its music from script, and the frame was handed
     * \`allow="autoplay"\` unconditionally — so opening the marketing page began
     * playing somebody's wedding music, four invitations at once, before a
     * visitor had asked for anything. The permission is withheld for a still
     * cover (see the iframe below), and this neutralises the call itself:
     * withholding it alone would leave each template's own play() rejecting,
     * and several of them answer that by showing a "tap to play" control, which
     * is an invitation to start the music rather than a refusal to.
     *
     * It resolves rather than rejects so nothing lands in a template's error
     * path, and it patches the PROTOTYPE, which covers both \`new Audio()\` and
     * any <audio>/<video> element in the markup.
     */
    var media = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
    if (media && media.play) {
      media.play = function () {
        try { this.muted = true; this.pause(); } catch (e) { /* detached node */ }
        return Promise.resolve();
      };
    }
  })();
${QUIET_MOTION}`;

/**
 * Music starts on the guest's first tap — on a PHONE as well as a desktop.
 *
 * No browser lets a page start audible media before the reader has interacted
 * with it, so every template tries on load and, when refused, waits for a
 * gesture and tries again. All of them waited on pointerdown / touchstart /
 * keydown / scroll — and only some events carry the "user activation" a browser
 * demands: click, pointerup, touchend, keydown, and pointerdown from a MOUSE.
 * A finger's touchstart and pointerdown do not, and neither does scrolling. So
 * on a desktop the first click started the music, and on a phone no tap or
 * swipe ever did; only the music button itself could.
 *
 * Fixed once, here, rather than in fifteen copies of that retry: this runs
 * before the template's own script and wraps play(). A start refused for want
 * of a gesture is NOT reported to the template — its promise is held, and the
 * next activating gesture anywhere in the frame replays it and resolves it. The
 * template then sees its own play() succeed, late, and marks its button as
 * playing through the path it already has. Its own retry never arms.
 *
 * - Only AUDIBLE media is held. A muted opening film that is refused keeps the
 *   template's own fallback (a play button, or the poster).
 * - A press on the template's music button is left to the template: starting
 *   the track here as well would let that same click toggle it straight off.
 * - A deliberate pause() drops a start still waiting, so a guest who silenced
 *   the music is not overruled by their next tap.
 */
export const MUSIC_SHIM = `
  (function () {
    var media = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
    if (!media || !media.play || !window.Promise) return;
    var realPlay = media.play, realPause = media.pause;
    var waiting = [];
    var GESTURES = ['click', 'pointerup', 'touchend', 'keydown', 'mousedown'];
    var TOGGLES = '#music-btn, #musicBtn, [data-music-toggle]';
    function settle(el, ok) {
      waiting = waiting.filter(function (w) {
        if (w.el !== el) return true;
        if (ok) w.resolve();
        return false;
      });
    }
    function flush(e) {
      if (!waiting.length) return;
      var t = e && e.target;
      if (t && t.closest && t.closest(TOGGLES)) return;
      waiting.slice().forEach(function (w) {
        var p;
        try { p = realPlay.call(w.el); } catch (err) { return; }
        if (p && p.then) p.then(function () { settle(w.el, true); }, function () {});
        else settle(w.el, true);
      });
    }
    GESTURES.forEach(function (ev) { window.addEventListener(ev, flush, true); });
    media.play = function () {
      var el = this, p;
      try { p = realPlay.apply(el, arguments); } catch (err) { return Promise.reject(err); }
      if (!p || !p.then) return p;
      return new Promise(function (resolve, reject) {
        p.then(function () { settle(el, true); resolve(); }, function (err) {
          if (!err || err.name !== 'NotAllowedError' || el.muted) { reject(err); return; }
          waiting.push({ el: el, resolve: resolve });
        });
      });
    };
    media.pause = function () {
      settle(this, false);
      return realPause.apply(this, arguments);
    };
  })();
`;

/**
 * The belt to the shim's braces: anything animated purely in CSS that the
 * template did not gate on the media query stops here too.
 *
 * NOT `animation: none`. That is the obvious way to write this and it renders a
 * blank card, which is exactly what it did: across these templates the VISIBLE
 * state of a revealed section is the END of its keyframes, held by
 * `animation-fill-mode: forwards`, over a base style of `opacity: 0`. Remove the
 * animation and you remove the only thing that ever made it visible.
 *
 * So the animation still runs — it just finishes immediately, which lands every
 * element on the same final state a reader would see, with no motion to watch.
 * `iteration-count: 1` matters as much: a 1 ms animation left looping would
 * repaint the card forever, the very cost this is here to avoid. Transforms are
 * deliberately left alone, since half the layouts are positioned with them.
 */
const STILL_CSS = `
  *, *::before, *::after {
    animation-duration: 1ms !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 1ms !important;
    transition-delay: 0s !important;
    scroll-behavior: auto !important;
    will-change: auto !important;
  }
  html, body { overflow: hidden !important; }
`;

export function buildSrcDoc(html: string, config: Record<string, unknown>, languages: string[], adminEdit?: boolean, adminPlay?: boolean, contacts?: { phone: string; telegram: string; instagram: string }, adminSelected?: string | null, still?: boolean, editRuntime = ''): string {
  // The template runs on the opaque `about:srcdoc` origin, so it can't read the
  // host origin itself. Inject it so templates can resolve their own bundled
  // default assets (served from the web origin, e.g. `${__ORIGIN__}/tuscan/…`).
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const layer = config.adminLayer as AdminLayer | undefined;
  // A weak phone, Save-Data or a slow connection (utils/deviceTier.ts) keeps the
  // whole invitation, opening scene and film included — the template is NOT told
  // to reduce motion (it still skips its film by itself on Save-Data or 2G/3G).
  // What the phone is spared is the endless CSS loops BELOW the first screen,
  // put down by the runtime's `settle` when it sees `__LITE__`. Guests only.
  const lite = !adminEdit && !still && isLiteDevice();
  const bootstrap = `<script>
    ${still ? STILL_SHIM : MUSIC_SHIM}
    ${adminEdit && !still ? STILL_SHIM : ''}
    ${!adminEdit && !still && layer?.motion === 'calm' ? QUIET_MOTION : ''}
    window.__LITE__ = ${lite ? 'true' : 'false'};
    ${UZ_DATES}
    window.__ART__ = ${JSON.stringify(artOf(layer, origin))};
    // Registered here to run BEFORE the template's own listener, which redraws
    // its pictures from whatever this holds.
    window.addEventListener('message', function(e){ if (e.data && e.data.type === 'vinvite:config' && e.data.art) window.__ART__ = e.data.art; });
    window.__CONFIG__ = ${JSON.stringify(layer ? { ...config, adminLayer: absoluteLayer(layer, origin) } : config)};
    window.__LANGS__ = ${JSON.stringify(languages)};
    window.__ORIGIN__ = ${JSON.stringify(origin)};
    window.__ADMIN_EDIT__ = ${adminEdit ? 'true' : 'false'};
    window.__ADMIN_PLAY__ = ${adminPlay ? 'true' : 'false'};
    window.__ADMIN_SELECTED__ = ${JSON.stringify(adminSelected ?? null)};
    window.__CONTACTS__ = ${JSON.stringify(contacts ?? { phone: '', telegram: '', instagram: '' })};
  </script>`;
  // The Design+ overlay runtime (system-admin custom elements / palettes)
  // rides along in every template, after the template's own script.
  const adminScript = `${adminEdit ? `<script>${editRuntime}</script>` : ''}<script>${ADMIN_RUNTIME}</script>${still ? `<style>${STILL_CSS}</style>` : ''}`;
  // Templates include the marker <!--__CONFIG__--> in <head>; fall back to
  // prepending into <head> if absent.
  const dressed = unblockFonts(dressHtml(html, layer, !!adminEdit, origin));
  // A function, not a string: in a replacement string `$&` and its relatives
  // mean something, and a guest's message is free to contain them.
  const withBootstrap = dressed.includes('<!--__CONFIG__-->')
    ? dressed.replace('<!--__CONFIG__-->', () => bootstrap)
    : dressed.replace('<head>', () => `<head>${bootstrap}`);
  return withBootstrap.includes('</body>')
    ? withBootstrap.replace('</body>', () => `${adminScript}</body>`)
    : withBootstrap + adminScript;
}

export function RichRenderer({
  html, config, languages, contacts, onRsvp, onAdminMove, onAdminSelect, adminSelected, adminEdit, adminPlay,
  interactive, focusSection, still, onPick, onPickRect, onSections, onKey, onElement, onView, unpick, lang, editRuntime,
}: RichRendererProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const loadedRef = useRef(false);

  // Built once per mounted template — later prop changes go via postMessage.
  const [doc, setDoc] = useState(() => buildSrcDoc(html, config, languages, adminEdit, adminPlay, contacts, adminSelected, still, editRuntime));
  const htmlRef = useRef(html);
  useEffect(() => {
    if (htmlRef.current === html) return;
    // A different template was swapped in — a real reload is required.
    htmlRef.current = html;
    loadedRef.current = false;
    setDoc(buildSrcDoc(html, config, languages, adminEdit, adminPlay, contacts, adminSelected, still, editRuntime));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html]);

  // Receive messages from the sandboxed template (RSVP submissions, presses,
  // drags). Read through a ref: the editor hands in new functions on every
  // render, and re-subscribing for each would drop whatever arrives in between.
  const handlers = useRef({ onRsvp, onAdminMove, onAdminSelect, onPick, onPickRect, onSections, onKey, onElement, onView });
  handlers.current = { onRsvp, onAdminMove, onAdminSelect, onPick, onPickRect, onSections, onKey, onElement, onView };
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const data = e.data as InMsg | undefined;
      if (!data || typeof data !== 'object') return;
      const on = handlers.current;
      switch (data.type) {
        case 'vinvite:rsvp':
          if (!on.onRsvp) return;
          void on.onRsvp(data.payload).then(
            () => iframeRef.current?.contentWindow?.postMessage({ type: 'vinvite:rsvp-ok' }, '*'),
            () => iframeRef.current?.contentWindow?.postMessage({ type: 'vinvite:rsvp-err' }, '*'),
          );
          return;
        case 'vinvite:admin-move': on.onAdminMove?.(data.id, data.x, data.y, data.kf); return;
        case 'vinvite:admin-select': on.onAdminSelect?.(data.id); return;
        case 'vinvite:pick': on.onPick?.(data.pick); return;
        case 'vinvite:pick-rect': on.onPickRect?.(data.rect); return;
        case 'vinvite:sections': on.onSections?.(data.sections); return;
        case 'vinvite:key': on.onKey?.(data.key, data.shift); return;
        case 'vinvite:element': on.onElement?.(data.id, data.patch); return;
        case 'vinvite:view': on.onView?.({ section: data.section, y: data.y }); return;
        default:
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Push the current state into the frame without reloading it (which would
  // replay every animation). The initial values are baked into srcdoc above.
  const pushState = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'vinvite:config', languages, contacts,
        config: { ...config, adminLayer: absoluteLayer(config.adminLayer as AdminLayer | undefined, window.location.origin) },
        art: artOf(config.adminLayer as AdminLayer | undefined, window.location.origin),
        ...(adminEdit ? { adminPlay: !!adminPlay, adminSelected: adminSelected ?? null } : {}),
      },
      '*',
    );
  }, [config, languages, contacts, adminEdit, adminPlay, adminSelected]);

  // `contacts` is fetched asynchronously and usually resolves BEFORE the frame
  // finishes loading, so this effect alone would drop it: it bails while
  // loadedRef is false, and the identity never changes again to re-trigger it.
  // The onLoad handler below therefore pushes once more.
  useEffect(() => {
    if (!loadedRef.current) return;
    pushState();
  }, [pushState]);

  // Editor: a change of look. Only when it really changed — this rewrites the
  // template's whole stylesheet, which is nothing once and a stutter on every
  // keystroke of somebody typing a name.
  const layer = config.adminLayer as AdminLayer | undefined;
  // Of an added section only that it exists: its words are the runtime's.
  const lookKey = JSON.stringify([layer?.look?.palette, layer?.look?.fonts, layer?.sections, layer?.added?.map((s) => s.id), layer?.elements?.map((e) => [!!e.col, e.font]), layer?.texts]);
  const worn = useRef(lookKey);
  const sendLook = () => {
    // Before the frame has loaded there is nobody to hear it; onLoad asks again.
    if (!adminEdit || !loadedRef.current || worn.current === lookKey) return;
    worn.current = lookKey;
    iframeRef.current?.contentWindow?.postMessage({ type: 'vinvite:dress', patch: dressPatch(html, layer, window.location.origin) }, '*');
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(sendLook, [lookKey, html, adminEdit]);

  useEffect(() => {
    if (unpick && loadedRef.current) iframeRef.current?.contentWindow?.postMessage({ type: 'vinvite:unpick' }, '*');
  }, [unpick]);

  useEffect(() => {
    if (lang && loadedRef.current) iframeRef.current?.contentWindow?.postMessage({ type: 'vinvite:lang', lang }, '*');
  }, [lang]);

  // Editor: scroll the preview to the section the honoree is editing. Skipped
  // until the frame has loaded — a fresh frame starts at the top anyway, and
  // the section elements do not exist yet.
  useEffect(() => {
    if (!focusSection || !loadedRef.current) return;
    iframeRef.current?.contentWindow?.postMessage({ type: 'vinvite:focus', section: focusSection }, '*');
  }, [focusSection]);

  return (
    <iframe
      ref={iframeRef}
      title="invitation"
      onLoad={() => {
        loadedRef.current = true;
        pushState();
        sendLook();
        if (lang) iframeRef.current?.contentWindow?.postMessage({ type: 'vinvite:lang', lang }, '*');
      }}
      // allow-scripts only: no same-origin access to the parent page.
      // allow-forms or no guest can reply: without it Chrome drops the press on
      // "Send" before the template hears of it. The template cancels the submit
      // itself and posts the answer up here, so no form ever goes anywhere.
      sandbox="allow-scripts allow-forms allow-popups allow-downloads"
      // The frame is cross-origin (no allow-same-origin), so audio playback is
      // blocked by Permissions Policy unless it is delegated explicitly — the
      // template starts the music on the envelope tap.
      //
      // A STILL COVER IS NEVER GRANTED IT. The gallery's cards are previews
      // nobody asked to hear; granting autoplay there is what made the
      // marketing page start playing four invitations' music at once.
      allow={still ? undefined : 'autoplay'}
      srcDoc={doc}
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        border: 'none',
        borderRadius: interactive ? 0 : 0,
        background: '#f6f0e4',
      }}
    />
  );
}
