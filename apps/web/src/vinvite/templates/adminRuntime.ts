// ── Design+ runtime ──────────────────────────────────────────────────────────
// A template-agnostic script appended by RichRenderer to EVERY rich template's
// srcdoc. It renders the system-admin overlay layer (config.adminLayer):
//   • elements  — photos/videos anchored into a section (or fixed), positioned
//     in %, rotated, animated; `cover` fills the whole section (video covers).
//     An element with a motion `path` travels base → kf2 → kf3 … via a
//     generated CSS keyframe animation (loop / alternate / once).
//   • styles    — per-section background / text color / CSS-variable overrides
//     (the editor writes the template's accent variables here)
//   • particles — full-page falling particles on a fixed canvas: preset shapes
//     or a custom uploaded image; `scroll` mode only falls while scrolling.
//   • trail     — particles emitted under the guest's cursor/finger as it
//     moves: the same preset shapes or a custom image, fading out quickly.
// It keeps its own copy of the layer and re-renders on vinvite:config pushes,
// so live editing works without reloading the iframe. Plain ES5, no deps.
//
//   • words     — the template's fixed labels, reworded
//   • focus     — which part of a picture its frame keeps in view
//   • look.tone — a filter over the pictures
//   • opening / motion — how it opens, and how much of it moves
//   • order / added — the sections in another order, with new ones among them
//   • sections  — the frame and the film behind one (its colours are CSS,
//     worked out beforehand by design/sections.ts)
//
// THIS IS THE GUEST'S HALF. Everything that only an editor needs — picking,
// dragging, jumping to a section — is `editRuntime.ts`, which is put in the page
// only when the editor opens it. It announces itself as window.__VA_EDIT, and
// every use of that name below is a courtesy call that does nothing for a guest.
// Colours and type are not here at all: `design/dress.ts` paints the document
// before it is sent.
//
// It also carries one piece of behaviour that is not about the overlay at all:
// EMPTY-ITEM PRUNING (see pruneEmpty below). That lives here because this is
// the only script every template shares, so the rule is written once instead of
// seven times and applies to templates added later for free.

import { FACES } from '../design/fontPairs';
import { TONE_FILTER } from '../design/tones';
import { ADMIN_FONTS } from './types';

/**
 * The face table, flattened for the runtime below.
 *
 * Serialised in rather than fetched or duplicated: the runtime is a string of
 * ES5 with no imports of its own, and a second hand-kept copy of this table is
 * a copy that eventually disagrees with the one the editor offers — at which
 * point a section is set to a face the runtime cannot fetch and quietly falls
 * back to the system serif, which is the exact failure the curated list exists
 * to prevent.
 */
const FONT_TABLE = Object.fromEntries(
  ADMIN_FONTS.map((f) => [f.key, { stack: f.stack, query: f.query }]),
);

const FACE_STACKS = Object.fromEntries(FACES.map((f) => [f.key, f.stack]));

export const ADMIN_RUNTIME = `(function(){
  var FONTS = ${JSON.stringify(FONT_TABLE)};
  var LAYER = (window.__CONFIG__ && window.__CONFIG__.adminLayer) || {};
  var EDIT = window.__ADMIN_EDIT__ === true;
  var PLAY = window.__ADMIN_PLAY__ === true;
  var FACES = ${JSON.stringify(FACE_STACKS)};
  var ED = (EDIT && window.__VA_EDIT) || null;
  var TONES = ${JSON.stringify(TONE_FILTER)};

  var KEYFRAMES =
    '@keyframes vaFloat{from{transform:translateY(0)}to{transform:translateY(-12px)}}' +
    '@keyframes vaPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}' +
    '@keyframes vaSpin{from{transform:rotate(0)}to{transform:rotate(360deg)}}' +
    '@keyframes vaFadeIn{from{opacity:0}to{opacity:1}}' +
    '@keyframes vaSlideUp{from{opacity:0;transform:translateY(40px)}to{opacity:1;transform:translateY(0)}}' +
    '@keyframes vaZoom{from{opacity:0;transform:scale(.8)}to{opacity:1;transform:scale(1)}}';

  /* Every layer element is built at load, so its animation would start there
     too — an entrance placed in the sixth section is over long before the
     guest scrolls to it, and a loop has been burning battery the whole way
     down. Animations are therefore created PAUSED and resumed the first time
     the element reaches the screen. Pausing at time 0 with a both/forwards
     fill holds the from-state, so an entrance still starts from opacity 0.
     Fixed elements are on screen by definition and are never gated. */
  var animObs = [];
  function clearAnimGates(){
    for (var i = 0; i < animObs.length; i++) animObs[i].disconnect();
    animObs = [];
  }
  function runAnim(nodes){
    for (var i = 0; i < nodes.length; i++) nodes[i].style.animationPlayState = 'running';
  }
  function gateAnim(wrap, nodes, fixed){
    /* No observer means no way to tell — resume at once rather than leave an
       entrance animation parked on opacity 0 forever. */
    if (!nodes.length) return;
    if (fixed || !('IntersectionObserver' in window)) { runAnim(nodes); return; }
    var io = new IntersectionObserver(function(entries){
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) { runAnim(nodes); io.disconnect(); return; }
      }
    }, { threshold: 0.01, rootMargin: '0px 0px -6% 0px' });
    io.observe(wrap);
    animObs.push(io);
  }

  /* Motion path: one @keyframes per element, animating the wrapper's left/top
     (and rotate/scale/opacity per stop). Stop 0 is the element's base pose. */
  function pathCss(el){
    var pts = el.path;
    if (!pts || !pts.length) return '';
    var stops = [{ x: el.x != null ? el.x : 50, y: el.y != null ? el.y : 50 }].concat(pts);
    var css = '@keyframes vaPath_' + el.id + '{';
    for (var i = 0; i < stops.length; i++) {
      var p = stops[i];
      var pct = Math.round(i / (stops.length - 1) * 1000) / 10;
      var rot = p.rotate != null ? p.rotate : (el.rotate || 0);
      var sc = p.scale != null ? p.scale : 1;
      css += pct + '%{left:' + (p.x != null ? p.x : 50) + '%;top:' + (p.y != null ? p.y : 50) + '%;'
        + 'transform:translate(-50%,-50%) rotate(' + rot + 'deg) scale(' + sc + ')'
        + (p.opacity != null ? ';opacity:' + p.opacity : '') + '}';
    }
    return css + '}';
  }

  function styleEl(){
    var el = document.getElementById('__vaStyles');
    if (!el) { el = document.createElement('style'); el.id = '__vaStyles'; document.head.appendChild(el); }
    return el;
  }

  /* One <link> for every face the layer actually asks for.
     Rebuilt on each render rather than appended to: a face dropped in the
     editor must stop being fetched, and the href is compared before it is
     written so a config push that changed something else does not make the
     browser re-request the same stylesheet. */
  function ensureFonts(){
    var want = [], styles = LAYER.styles || [], i;
    for (i = 0; i < styles.length; i++) {
      var f = styles[i] && styles[i].font ? FONTS[styles[i].font] : null;
      if (f && f.query && want.indexOf(f.query) === -1) want.push(f.query);
    }
    var link = document.getElementById('__vaFonts');
    if (!want.length) { if (link && link.parentNode) link.parentNode.removeChild(link); return; }
    var href = 'https://fonts.googleapis.com/css2?family=' + want.join('&family=') + '&display=swap';
    if (!link) {
      link = document.createElement('link');
      link.id = '__vaFonts';
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  }

  /* A layered shadow rather than one blur: a single soft shadow has to be
     heavy to lift type off a photograph, and heavy reads as a smudge. A tight
     one for the edge and two wide ones for the ground do it at a depth that
     still looks like type. */
  function shadowCss(depth, color){
    var d = Math.max(0, Math.min(1, depth));
    if (!d) return '';
    var c = color || '#000000';
    var rgb = hexToRgb(c);
    var at = function(a){ return 'rgba(' + rgb + ',' + (Math.round(a * d * 100) / 100) + ')'; };
    return 'text-shadow:0 1px 2px ' + at(0.34) + ',0 3px 12px ' + at(0.46) + ',0 8px 34px ' + at(0.34);
  }
  function hexToRgb(hex){
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n) || h.length !== 6) return '0,0,0';
    return ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  }

  function renderStyles(){
    var css = KEYFRAMES;
    /* Page-wide text size. Templates size everything in rem and none of them
       sets a root font-size, so scaling the root scales the whole page. This
       rule is !important and lives in a <style> appended after the template's
       own, so it wins regardless of where the template declares html rules. */
    var ts = LAYER.textScale;
    if (typeof ts === 'number' && ts > 0 && ts !== 1) {
      css += 'html{font-size:' + (Math.round(ts * 1000) / 10) + '% !important}';
    }
    var els = LAYER.elements || [];
    for (var e = 0; e < els.length; e++) { if (els[e]) css += pathCss(els[e]); }
    var styles = LAYER.styles || [];
    for (var i = 0; i < styles.length; i++) {
      var s = styles[i];
      if (!s || !s.section) continue;
      var sel = '#' + s.section;
      var rules = [];
      if (s.background) rules.push('background:' + s.background + ' !important');
      if (s.text) rules.push('color:' + s.text + ' !important');
      if (s.vars) for (var k in s.vars) { if (s.vars[k]) rules.push(k + ':' + s.vars[k]); }

      /* The shadow is set on the SECTION and left to inherit. text-shadow is an
         inherited property, so one declaration reaches every line inside —
         and a descendant that declares its own keeps it, which is what we
         want: the hero's designed shadow was chosen for a moving film and must
         not be replaced by a slider. */
      var sh = shadowCss(typeof s.shadow === 'number' ? s.shadow : 0, s.shadowColor);
      if (sh) rules.push(sh);

      if (rules.length) css += sel + '{' + rules.join(';') + '}';

      /* The face is applied to the section and, separately, to its headings.
         NOT to '#sec *': every template sets an explicit family on its small
         tracked eyebrows and its body prose, and overriding those turns a
         section into one monotone voice — a connecting script set in tracked
         uppercase comes apart into loose unrelated glyphs. Headings are named
         because they carry the template's own --display and would otherwise
         ignore a family inherited from the section. */
      var font = s.font ? FONTS[s.font] : null;
      if (font) {
        css += sel + '{font-family:' + font.stack + ' !important}';
        css += sel + ' h1,' + sel + ' h2,' + sel + ' h3,' + sel + ' h4'
          + '{font-family:' + font.stack + ' !important}';
      }
    }
    /* The mood of the pictures. Our own mark and the language of the page are
       not photographs, and a sticker somebody added is already as they want it. */
    var tone = LAYER.look && TONES[LAYER.look.tone];
    if (tone) {
      css += 'img:not(#vconnectLogo):not([data-va-el] img),video:not([data-va-el] video){filter:' + tone + ' !important}';
    }
    ensureFonts();
    styleEl().textContent = css;
  }

  /* ── Extras: a line, a sticker, a picture with a shape ───────────────────
     They stand in a column as wide as a phone in the middle of the section:
     1 is a hundredth of it. On a computer that keeps a heart beside the name
     it was put beside, where a share of the whole width would carry it off to
     the edge of the screen. */
  var UNIT = 'min(1%,6.4px)';
  function place(wrap, el){
    var s = wrap.style, x = el.x != null ? el.x : 50;
    s.left = 'calc(50% + ' + UNIT + ' * ' + (Math.round((x - 50) * 100) / 100) + ')';
    s.top = (el.y != null ? el.y : 50) + '%';
    s.transform = 'translate(-50%,-50%) rotate(' + (el.rotate || 0) + 'deg)';
    if (el.type === 'text') {
      s.width = 'max-content';
      s.maxWidth = 'calc(' + UNIT + ' * 96)';
      s.fontSize = 'min(' + (el.size || 7) + 'vw,' + (el.size || 7) * 6.4 + 'px)';
    } else s.width = 'calc(' + UNIT + ' * ' + (el.w != null ? el.w : 30) + ')';
  }
  function dye(v, other){
    if (/^#[0-9a-f]{6}$/i.test(v || '')) return v;
    return 'var(--lk-' + (/^(accent|ink|paper|deep|accent2)$/.test(v || '') ? v : other) + ')';
  }
  var NS = 'http://www.w3.org/2000/svg';
  function extra(el){
    var n;
    if (el.type === 'text') {
      n = document.createElement('div');
      n.setAttribute('data-va-say', el.id);
      n.textContent = say(el.text);
      n.style.cssText = 'white-space:pre-line;line-height:1.22;overflow-wrap:anywhere;padding:.08em .12em;';
      n.style.color = dye(el.colour, 'ink');
      n.style.textAlign = el.align || 'center';
      n.style.fontFamily = (FACES[el.font]) || (el.font === 'body' ? 'var(--lk-body)' : 'var(--lk-display)');
      return n;
    }
    var d = el.drawing, svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + (Number(d.w) || 100) + ' ' + (Number(d.h) || 100));
    svg.style.overflow = 'visible';
    var one = dye(el.colour, 'accent'), two = dye(el.colour2, 'accent2');
    for (var i = 0; i < (d.parts || []).length && i < 40; i++) {
      var p = d.parts[i], path = document.createElementNS(NS, 'path');
      path.setAttribute('d', String(p.d));
      var ink = p.b ? two : one;
      if (p.s) {
        path.style.fill = 'none'; path.style.stroke = ink; path.style.strokeWidth = Number(p.s) || 1;
        path.style.strokeLinecap = 'round'; path.style.strokeLinejoin = 'round';
      } else path.style.fill = ink;
      if (p.o) path.style.opacity = Number(p.o) || 1;
      svg.appendChild(path);
    }
    return svg;
  }
  function mould(wrap, node, shape){
    var s = node.style;
    s.objectFit = 'cover';
    if (shape === 'round') s.borderRadius = '7%';
    if (shape === 'circle') { s.aspectRatio = '1'; s.borderRadius = '50%'; }
    if (shape === 'arch') { s.aspectRatio = '3/4'; s.borderRadius = '999px 999px 0 0'; }
    if (shape === 'polaroid') { s.aspectRatio = '1'; wrap.style.background = '#fffdf8'; wrap.style.padding = '2.2% 2.2% 8%'; wrap.style.boxShadow = '0 6px 22px rgba(0,0,0,.24)'; }
    if (shape === 'heart') {
      s.aspectRatio = '1';
      var m = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="' + NS + '" viewBox="0 0 24 24"><path d="M12 22C4 16 1 12 1 7.5A6 6 0 0 1 12 4.6A6 6 0 0 1 23 7.5C23 12 20 16 12 22z"/></svg>') + '") center/100% 100% no-repeat';
      s.webkitMask = m; s.mask = m;
    }
  }
  /* A guest changed the language: the same lines, said again. */
  function resay(){
    var els = LAYER.elements || [];
    for (var i = 0; i < els.length; i++) {
      if (!els[i] || els[i].type !== 'text') continue;
      var n = document.querySelector('[data-va-say="' + els[i].id + '"]'), t = say(els[i].text);
      if (n && n.textContent !== t) n.textContent = t;
    }
  }

  function renderElements(){
    var old = document.querySelectorAll('[data-va-el]');
    for (var i = old.length - 1; i >= 0; i--) old[i].parentNode.removeChild(old[i]);
    /* The nodes those observers watched are gone — a live-editing session
       re-renders on every config push and would otherwise pile them up. */
    clearAnimGates();

    var els = LAYER.elements || [];
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      if (!el || !(el.src || (el.type === 'text' && el.text) || (el.type === 'sticker' && el.drawing))) continue;
      var fixed = el.anchor === 'fixed' || !el.anchor;
      var anchor = fixed ? document.body : document.getElementById(el.anchor);
      if (!anchor) continue;
      if (!fixed && !anchor.style.position) anchor.style.position = 'relative';

      /* wrapper owns placement; inner node owns look + animation so animated
         transforms never fight the centering transform */
      var wrap = document.createElement('div');
      wrap.setAttribute('data-va-el', '');
      wrap.setAttribute('data-va-id', el.id);
      var ws = wrap.style;
      ws.pointerEvents = 'none';
      if (el.cover) {
        ws.position = 'absolute'; ws.left = '0'; ws.top = '0'; ws.right = '0'; ws.bottom = '0';
        ws.overflow = 'hidden';
        ws.zIndex = el.z != null ? String(el.z) : '0';
      } else {
        ws.position = fixed ? 'fixed' : 'absolute';
        ws.left = (el.x != null ? el.x : 50) + '%';
        ws.top = (el.y != null ? el.y : 50) + '%';
        ws.width = (el.w != null ? el.w : 30) + '%';
        ws.transform = 'translate(-50%,-50%) rotate(' + (el.rotate || 0) + 'deg)';
        ws.zIndex = el.z != null ? String(el.z) : '5';
        /* motion path plays for guests; in edit mode only when toggled */
        if (el.path && el.path.length && (!EDIT || PLAY)) {
          var mode = el.pathMode || 'loop';
          ws.animation = 'vaPath_' + el.id + ' ' + (el.pathDur != null ? el.pathDur : 6) + 's '
            + (el.pathEase || 'ease-in-out') + ' '
            + (mode === 'once' ? '1 forwards' : mode === 'alternate' ? 'infinite alternate' : 'infinite');
          /* Paused before the node is ever inserted, so it cannot tick a frame
             on the way in; gateAnim below decides when it starts. */
          ws.animationPlayState = 'paused';
        }
      }

      var node;
      if (el.type === 'text' || el.type === 'sticker') node = extra(el);
      else if (el.type === 'video') {
        node = document.createElement('video');
        node.src = el.src;
        node.muted = true; node.loop = true; node.autoplay = true;
        node.setAttribute('muted', ''); node.setAttribute('playsinline', '');
        try { var p = node.play(); if (p && p.catch) p.catch(function(){}); } catch (e) {}
      } else {
        node = document.createElement('img');
        node.src = el.src;
        node.alt = '';
      }
      var ns = node.style;
      ns.display = 'block';
      ns.width = '100%';
      if (el.cover) { ns.height = '100%'; ns.objectFit = 'cover'; }
      if (el.radius != null) ns.borderRadius = el.radius + 'px';
      if (el.col && !el.cover) { place(wrap, el); if (el.shape) mould(wrap, node, el.shape); }
      if (el.opacity != null) ns.opacity = String(el.opacity);

      /* Held still while it is being moved about. */
      var anim = el.anim && el.anim !== 'none' && !(ED && el.col && ED.holds(el.id)) ? el.anim : null;
      if (anim) {
        var dur = el.animDur != null ? el.animDur : 1.6;
        var map = {
          'float': 'vaFloat 5s ease-in-out infinite alternate',
          'pulse': 'vaPulse 2.6s ease-in-out infinite',
          'spin': 'vaSpin 14s linear infinite',
          'fade-in': 'vaFadeIn ' + dur + 's ease both',
          'slide-up': 'vaSlideUp ' + dur + 's cubic-bezier(.16,1,.3,1) both',
          'zoom': 'vaZoom ' + dur + 's cubic-bezier(.16,1,.3,1) both'
        };
        if (map[anim]) {
          ns.animation = map[anim];
          ns.animationPlayState = 'paused';
          if (el.animDelay) ns.animationDelay = el.animDelay + 's';
        }
      }

      wrap.appendChild(node);
      anchor.appendChild(wrap);
      /* Observed after insertion — an IntersectionObserver on a detached node
         reports nothing until it is connected. */
      var gated = [];
      if (ws.animation) gated.push(wrap);
      if (ns.animation) gated.push(node);
      gateAnim(wrap, gated, fixed);
      if (ED) ED.element(wrap, el, anchor, fixed);
    }
  }

  /* ── Sections: added ones, and the order they all come in ───────────────── */
  function say(text){
    if (!text) return '';
    var lang = document.documentElement.lang;
    return text[lang] || text.ru || text.uz || text.en || '';
  }
  function make(tag, cls, text){
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  /* An address somebody typed: "t.me/aziz" as well as the whole of it, a phone
     number, a letter — and nothing that runs. */
  function link(raw){
    var u = String(raw || '').trim();
    if (!u) return '';
    if (/^(https?:|tel:|mailto:)/i.test(u)) return u;
    if (/^[+0-9][0-9 ()-]{6,}$/.test(u)) return 'tel:' + u.replace(/[^+0-9]/g, '');
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return '';
    return 'https://' + u;
  }
  var ORNAMENTS = {
    star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2q1.3 8.7 10 10q-8.7 1.3-10 10q-1.3-8.7-10-10q8.7-1.3 10-10z"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5C5 15.6 2.5 12 2.5 8.6A4.9 4.9 0 0 1 12 6.7a4.9 4.9 0 0 1 9.5 1.9c0 3.4-2.5 7-9.5 11.9z"/></svg>',
    leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M12 22V6M12 12C7 12 5 9 5 5c4 0 7 2 7 7zM12 16c5 0 7-3 7-7c-4 0-7 2-7 7z"/></svg>'
  };
  function pictures(urls, cls){
    var g = make('div', cls);
    for (var i = 0; i < urls.length; i++) {
      if (!urls[i]) continue;
      var im = make('img');
      im.loading = 'lazy'; im.decoding = 'async'; im.alt = ''; im.src = urls[i];
      g.appendChild(im);
    }
    return g;
  }
  function fill(sec, s){
    var title = say(s.title), text = say(s.text), label = say(s.label);
    var box = make('div', 'va-in'), i, n;
    /* Only its words go: a frame or a film behind them was put here by
       furnish, and this runs again whenever a guest changes the language. */
    var was = sec.querySelector('.va-in');
    if (was) was.parentNode.removeChild(was);
    if (s.kind === 'photo') {
      box.className += ' va-two' + (s.side === 'right' ? ' is-right' : '');
      if (s.images && s.images[0]) box.appendChild(pictures(s.images.slice(0, 1), 'va-pic'));
      n = make('div', 'va-text');
      if (title) n.appendChild(make('h2', '', title));
      if (text) n.appendChild(make('p', '', text));
      box.appendChild(n);
    } else if (s.kind === 'quote') {
      if (text) box.appendChild(make('blockquote', '', text));
      if (label) box.appendChild(make('cite', '', label));
    } else if (s.kind === 'divider') {
      n = make('div', 'va-orn');
      n.appendChild(make('i'));
      if (ORNAMENTS[s.ornament]) { i = make('span'); i.innerHTML = ORNAMENTS[s.ornament]; n.appendChild(i.firstChild); }
      n.appendChild(make('i'));
      box.appendChild(n);
    } else {
      if (title) box.appendChild(make('h2', '', title));
      if (text) box.appendChild(make('p', '', text));
      if (s.kind === 'gallery' && s.images) { box.className += ' va-gal'; box.appendChild(pictures(s.images, 'va-grid')); }
      if (s.kind === 'video' && s.url) {
        n = make('video');
        n.controls = true; n.preload = 'metadata'; n.setAttribute('playsinline', ''); n.src = s.url;
        box.appendChild(n);
      }
      if (s.kind === 'button' && label) {
        n = make('a', 'va-btn', label);
        var to = link(s.url);
        if (to) { n.href = to; n.target = '_blank'; n.rel = 'noopener'; }
        box.appendChild(n);
      }
      if (s.kind === 'faq') {
        n = make('div', 'va-faq');
        for (i = 0; i < (s.items || []).length; i++) {
          var d = make('details');
          if (!say(s.items[i].q)) continue;
          d.appendChild(make('summary', '', say(s.items[i].q)));
          d.appendChild(make('p', '', say(s.items[i].a)));
          if (EDIT) d.open = true;
          n.appendChild(d);
        }
        box.appendChild(n);
      }
    }
    sec.appendChild(box);
  }

  var ADDED = {}, waiting = null;
  function renderAdded(){
    var list = LAYER.added || [], keep = {};
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || !/^add-[a-z0-9]+$/.test(s.id)) continue;
      keep[s.id] = 1;
      var key = JSON.stringify(s) + document.documentElement.lang;
      var had = ADDED[s.id];
      if (!had) {
        had = ADDED[s.id] = { el: make('section', 'va-sec'), key: '' };
        had.el.id = s.id;
        /* It comes in as the template's own do — and is simply there when
           there is nothing to tell that it has been reached. */
        if (!EDIT && 'IntersectionObserver' in window && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
          if (!waiting) waiting = new IntersectionObserver(function(es){
            es.forEach(function(e){ if (e.isIntersecting) { e.target.classList.remove('va-wait'); waiting.unobserve(e.target); } });
          }, { threshold: 0, rootMargin: '0px 0px -8% 0px' });
          had.el.className += ' va-wait';
          waiting.observe(had.el);
        }
      }
      if (had.key !== key) { had.key = key; had.el.setAttribute('data-kind', s.kind); fill(had.el, s); }
    }
    for (var id in ADDED) if (!keep[id]) {
      if (ADDED[id].el.parentNode) ADDED[id].el.parentNode.removeChild(ADDED[id].el);
      delete ADDED[id];
    }
  }

  /* The run of sections, read once as the template wrote it. A decorative strip
     with no id of its own belongs to the section before it and travels with it. */
  var FLOW = null;
  function flow(){
    if (FLOW) return FLOW;
    var all = document.querySelectorAll('section'), best = null, n = 0, i;
    for (i = 0; i < all.length; i++) {
      var p = all[i].parentElement, c = 0;
      if (!p || (p.closest && p.closest('section'))) continue;
      for (var j = 0; j < p.children.length; j++) if (p.children[j].tagName === 'SECTION') c++;
      if (c > n) { n = c; best = p; }
    }
    if (!best) return null;
    var kids = Array.prototype.slice.call(best.children), from = -1, to = -1, blocks = [];
    for (i = 0; i < kids.length; i++) if (kids[i].tagName === 'SECTION') { if (from < 0) from = i; to = i; }
    for (i = from; i <= to; i++) {
      if (kids[i].tagName === 'SECTION' && kids[i].id) {
        blocks.push({ id: kids[i].id, nodes: [kids[i]], fixed: /^(hero|top|final|finale)$/.test(kids[i].id) });
      } else if (blocks.length) blocks[blocks.length - 1].nodes.push(kids[i]);
    }
    var end = document.createComment('end of sections');
    best.insertBefore(end, kids[to].nextSibling);
    FLOW = { parent: best, end: end, blocks: blocks, now: blocks.map(function(b){ return b.id; }).join() };
    return FLOW;
  }
  function applyOrder(){
    var added = (LAYER.added || []).filter(function(s){ return ADDED[s.id]; });
    if (!FLOW && !LAYER.order && !added.length) return;
    var f = flow();
    if (!f) return;
    var by = {}, head = [], tail = [], free = [], i;
    f.blocks.forEach(function(b){
      by[b.id] = b.nodes;
      if (!b.fixed) free.push(b.id); else if (free.length) tail.push(b.id); else head.push(b.id);
    });
    added.forEach(function(s){ by[s.id] = [ADDED[s.id].el]; });
    var list = (LAYER.order || free).filter(function(id, at, arr){
      return by[id] && head.indexOf(id) < 0 && tail.indexOf(id) < 0 && arr.indexOf(id) === at;
    });
    /* One the saved order does not know goes back beside its old neighbour. */
    for (i = 0; i < free.length; i++) if (list.indexOf(free[i]) < 0) {
      list.splice(i ? list.indexOf(free[i - 1]) + 1 : 0, 0, free[i]);
    }
    added.forEach(function(s){ if (list.indexOf(s.id) < 0) list.push(s.id); });
    var all = head.concat(list, tail), key = all.join();
    if (key === f.now) return;
    f.now = key;
    all.forEach(function(id){ by[id].forEach(function(n){ f.parent.insertBefore(n, f.end); }); });
    /* Whatever measured the page as it loaded measures it again. */
    try { window.dispatchEvent(new Event('resize')); } catch (e) {}
  }

  /* A frame, a film behind, and the template's own backdrop out of the way. */
  function furnish(){
    var old = document.querySelectorAll('[data-va-frame],[data-va-film]'), i;
    var want = LAYER.sections || {}, films = {};
    for (i = 0; i < old.length; i++) {
      var of = want[old[i].parentNode.id], film = old[i].getAttribute('data-va-film');
      if (film && of && of.back && of.back.kind === 'video' && of.back.url === film) films[old[i].parentNode.id] = 1;
      else old[i].parentNode.removeChild(old[i]);
    }
    var hid = document.querySelectorAll('[data-va-back]');
    for (i = 0; i < hid.length; i++) { hid[i].style.removeProperty('visibility'); hid[i].removeAttribute('data-va-back'); }
    for (var id in want) {
      var sec = document.getElementById(id), d = want[id], n;
      if (!sec || !d) continue;
      if (d.frame) { n = make('i'); n.setAttribute('data-va-frame', d.frame); sec.appendChild(n); }
      if (!d.back) continue;
      hideBackdrops(sec);
      if (d.back.kind !== 'video' || !d.back.url || films[id]) continue;
      n = make('video');
      n.setAttribute('data-va-film', d.back.url);
      n.muted = true; n.loop = true; n.autoplay = true; n.src = d.back.url;
      n.setAttribute('muted', ''); n.setAttribute('playsinline', '');
      n.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;z-index:-2;';
      var veil = make('i');
      veil.setAttribute('data-va-film', d.back.url);
      veil.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;z-index:-1;background:inherit;opacity:.68;';
      sec.insertBefore(veil, sec.firstChild);
      sec.insertBefore(n, sec.firstChild);
      try { var p = n.play(); if (p && p.catch) p.catch(function(){}); } catch (e) {}
    }
  }
  function hideBackdrops(sec){
    var r = sec.getBoundingClientRect();
    if (!r.width || !r.height) return;
    for (var i = 0; i < sec.children.length; i++) {
      var c = sec.children[i];
      if (c.hasAttribute('data-va-frame') || c.hasAttribute('data-va-film') || c.hasAttribute('data-va-el') || isBlank(c) === false) continue;
      var q = c.getBoundingClientRect();
      if (getComputedStyle(c).position === 'absolute' && q.width >= r.width * 0.9 && q.height >= r.height * 0.8) {
        c.setAttribute('data-va-back', '');
        c.style.setProperty('visibility', 'hidden', 'important');
      }
    }
  }

  /* ── Falling particles ──────────────────────────────────────────────────── */
  var PT = { key: '', canvas: null, ctx: null, items: [], img: null, raf: 0, cfg: null, boost: 0 };
  /* ── Cursor/finger trail ────────────────────────────────────────────────── */
  var TR = { key: '', canvas: null, ctx: null, items: [], img: null, raf: 0, cfg: null };

  var PALETTES = {
    confetti: ['#f43f5e','#f59e0b','#10b981','#3b82f6','#a855f7','#facc15'],
    snow: ['rgba(255,255,255,0.9)','rgba(255,255,255,0.7)','rgba(230,240,255,0.8)'],
    hearts: ['#fb7185','#f43f5e','#fda4af'],
    sparkles: ['#e8c76a','#f5e2a8','#d4af37'],
    petals: ['#fbcfe8','#f9a8d4','#fda4af']
  };

  function onScrollBoost(){ PT.boost = 1; }
  window.addEventListener('scroll', onScrollBoost, true);
  window.addEventListener('wheel', onScrollBoost, { passive: true });
  window.addEventListener('touchmove', onScrollBoost, { passive: true });

  function stopParticles(){
    if (PT.raf) { cancelAnimationFrame(PT.raf); PT.raf = 0; }
    if (PT.canvas && PT.canvas.parentNode) PT.canvas.parentNode.removeChild(PT.canvas);
    PT.canvas = null; PT.ctx = null; PT.items = []; PT.cfg = null; PT.img = null;
  }

  function resizeCanvas(){
    if (PT.canvas) { PT.canvas.width = window.innerWidth; PT.canvas.height = window.innerHeight; }
    if (TR.canvas) { TR.canvas.width = window.innerWidth; TR.canvas.height = window.innerHeight; }
  }
  window.addEventListener('resize', resizeCanvas);

  function spawn(cfg, w, h, top){
    var size = (cfg.size != null ? cfg.size : 14) * (0.6 + Math.random() * 0.8);
    return {
      x: Math.random() * w,
      y: top ? -size - Math.random() * h * 0.3 : Math.random() * h,
      s: size,
      vy: (26 + Math.random() * 30) * (cfg.speed != null ? cfg.speed : 1),
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 2.2,
      ph: Math.random() * Math.PI * 2,
      sway: 8 + Math.random() * 16,
      c: Math.floor(Math.random() * 6)
    };
  }

  function heartPath(ctx, s){
    ctx.beginPath();
    ctx.moveTo(0, s * 0.3);
    ctx.bezierCurveTo(s * 0.5, -s * 0.3, s * 1.1, s * 0.3, 0, s);
    ctx.bezierCurveTo(-s * 1.1, s * 0.3, -s * 0.5, -s * 0.3, 0, s * 0.3);
    ctx.closePath();
  }
  function starPath(ctx, s){
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(s * 0.14, -s * 0.14, s, 0);
    ctx.quadraticCurveTo(s * 0.14, s * 0.14, 0, s);
    ctx.quadraticCurveTo(-s * 0.14, s * 0.14, -s, 0);
    ctx.quadraticCurveTo(-s * 0.14, -s * 0.14, 0, -s);
    ctx.closePath();
  }

  /* Shared shape painter for both engines. alpha scales the whole particle
     (the trail fades items out with their remaining life); override forces a
     single colour (the trail's colour picker) instead of the preset palette. */
  function drawShape(ctx, preset, img, it, alpha, override){
    var pal = PALETTES[preset] || PALETTES.confetti;
    var color = override || pal[it.c % pal.length];
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.globalAlpha = alpha != null ? alpha : 1;
    if (preset === 'custom') {
      if (img && img.complete && img.naturalWidth) {
        ctx.rotate(it.rot);
        var ratio = img.naturalHeight / img.naturalWidth || 1;
        ctx.drawImage(img, -it.s / 2, -it.s * ratio / 2, it.s, it.s * ratio);
      }
    } else if (preset === 'snow') {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, it.s * 0.32, 0, Math.PI * 2);
      ctx.fill();
    } else if (preset === 'hearts') {
      ctx.rotate(Math.sin(it.ph) * 0.4);
      ctx.fillStyle = color;
      heartPath(ctx, it.s * 0.5);
      ctx.fill();
    } else if (preset === 'sparkles') {
      ctx.rotate(it.rot);
      ctx.globalAlpha = (alpha != null ? alpha : 1) * (0.55 + Math.sin(it.ph * 3) * 0.45);
      ctx.fillStyle = color;
      starPath(ctx, it.s * 0.55);
      ctx.fill();
    } else if (preset === 'petals') {
      ctx.rotate(it.rot);
      ctx.fillStyle = color;
      ctx.beginPath();
      if (ctx.ellipse) ctx.ellipse(0, 0, it.s * 0.5, it.s * 0.28, 0, 0, Math.PI * 2);
      else ctx.arc(0, 0, it.s * 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else { /* confetti */
      ctx.rotate(it.rot);
      ctx.fillStyle = color;
      ctx.fillRect(-it.s * 0.32, -it.s * 0.22, it.s * 0.64, it.s * 0.44);
    }
    ctx.restore();
  }

  var lastT = 0;
  function tick(now){
    PT.raf = requestAnimationFrame(tick);
    if (!PT.ctx || !PT.cfg) return;
    var dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 0.016;
    lastT = now;
    var cfg = PT.cfg;
    var w = PT.canvas.width, h = PT.canvas.height;
    PT.ctx.clearRect(0, 0, w, h);
    /* scroll mode: fall only while the guest scrolls (velocity eases out) */
    var vel = cfg.mode === 'scroll' ? PT.boost : 1;
    PT.boost *= 0.95;
    for (var i = 0; i < PT.items.length; i++) {
      var it = PT.items[i];
      it.y += it.vy * vel * dt;
      it.ph += dt * 1.6;
      it.x += Math.sin(it.ph) * it.sway * dt;
      it.rot += it.vr * dt;
      if (it.y > h + it.s) PT.items[i] = spawn(cfg, w, h, true);
      else if (it.x < -it.s * 2) it.x = w + it.s;
      else if (it.x > w + it.s * 2) it.x = -it.s;
      drawShape(PT.ctx, cfg.preset, PT.img, it, 1, cfg.color);
    }
  }

  function initParticles(){
    var p = LAYER.particles;
    var cfg = p && p.preset && p.preset !== 'none' ? p : null;
    var key = cfg ? JSON.stringify(cfg) : '';
    if (key === PT.key) return;
    PT.key = key;
    stopParticles();
    if (!cfg) return;
    var c = document.createElement('canvas');
    c.setAttribute('data-va-particles', '');
    c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:9990;';
    if (typeof c.getContext !== 'function' || typeof requestAnimationFrame !== 'function') return;
    document.body.appendChild(c);
    PT.canvas = c;
    PT.ctx = c.getContext('2d');
    PT.cfg = cfg;
    if (cfg.preset === 'custom' && cfg.src) { PT.img = new Image(); PT.img.src = cfg.src; }
    resizeCanvas();
    PT.items = [];
    var n = Math.max(5, Math.min(120, cfg.count != null ? cfg.count : 40));
    for (var i = 0; i < n; i++) PT.items.push(spawn(cfg, c.width, c.height, cfg.mode === 'scroll'));
    lastT = 0;
    PT.raf = requestAnimationFrame(tick);
  }

  /* ── Trail engine: emit on pointer/touch move, items fade out fast ──────── */
  function emitTrail(x, y){
    if (!TR.cfg) return;
    var cfg = TR.cfg;
    var n = Math.max(1, Math.min(6, cfg.density != null ? cfg.density : 2));
    for (var i = 0; i < n; i++) {
      TR.items.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        s: (cfg.size != null ? cfg.size : 14) * (0.5 + Math.random() * 0.7),
        vx: (Math.random() - 0.5) * 60,
        vy: -14 + Math.random() * 44,
        life: 1,
        decay: 1.1 + Math.random() * 0.9,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 6,
        ph: Math.random() * Math.PI * 2,
        c: Math.floor(Math.random() * 6)
      });
    }
    if (TR.items.length > 300) TR.items.splice(0, TR.items.length - 300);
  }
  window.addEventListener('pointermove', function(e){ emitTrail(e.clientX, e.clientY); }, { passive: true });
  window.addEventListener('touchmove', function(e){
    var t = e.touches && e.touches[0];
    if (t) emitTrail(t.clientX, t.clientY);
  }, { passive: true });

  var trailT = 0;
  function tickTrail(now){
    TR.raf = requestAnimationFrame(tickTrail);
    if (!TR.ctx || !TR.cfg) return;
    var dt = trailT ? Math.min((now - trailT) / 1000, 0.05) : 0.016;
    trailT = now;
    TR.ctx.clearRect(0, 0, TR.canvas.width, TR.canvas.height);
    for (var i = TR.items.length - 1; i >= 0; i--) {
      var it = TR.items[i];
      it.life -= it.decay * dt;
      if (it.life <= 0) { TR.items.splice(i, 1); continue; }
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.vy += 70 * dt; /* gentle gravity */
      it.rot += it.vr * dt;
      it.ph += dt * 2;
      drawShape(TR.ctx, TR.cfg.preset, TR.img, it, Math.min(1, it.life), TR.cfg.color);
    }
  }

  function stopTrail(){
    if (TR.raf) { cancelAnimationFrame(TR.raf); TR.raf = 0; }
    if (TR.canvas && TR.canvas.parentNode) TR.canvas.parentNode.removeChild(TR.canvas);
    TR.canvas = null; TR.ctx = null; TR.items = []; TR.cfg = null; TR.img = null;
  }

  function initTrail(){
    var tr = LAYER.trail;
    var cfg = tr && tr.preset && tr.preset !== 'none' ? tr : null;
    var key = cfg ? JSON.stringify(cfg) : '';
    if (key === TR.key) return;
    TR.key = key;
    stopTrail();
    if (!cfg) return;
    var c = document.createElement('canvas');
    c.setAttribute('data-va-trail', '');
    c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:9991;';
    if (typeof c.getContext !== 'function' || typeof requestAnimationFrame !== 'function') return;
    document.body.appendChild(c);
    TR.canvas = c;
    TR.ctx = c.getContext('2d');
    TR.cfg = cfg;
    if (cfg.preset === 'custom' && cfg.src) { TR.img = new Image(); TR.img.src = cfg.src; }
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    trailT = 0;
    TR.raf = requestAnimationFrame(tickTrail);
  }

  /* ── Empty-item pruning ─────────────────────────────────────────────────
     Clearing a field in the builder must make the thing it filled disappear,
     not leave an empty tile, a dangling label or a gap where a line used to
     be. Templates opt in per item by marking the container \`data-hide-empty\`;
     an item is empty when every [data-bind] inside it (and the container
     itself, if it carries one) has no text.

     Empty [data-bind] descendants are hidden individually as well as the
     container as a whole — a tile whose heading survives but whose note was
     deleted should lose the note's line and margin, not keep a blank one.

     Driven by a MutationObserver rather than by hooking each template's
     render: language switching rewrites the text without any config push, and
     nothing about that is visible from here. Attributes are deliberately NOT
     observed, so toggling our own class cannot re-trigger the pass. */
  /* trim() rather than a regex: this whole runtime lives inside a template
     literal, where a lone backslash escape would be eaten before it ever
     reached the browser. trim() also drops the non-breaking spaces templates
     use as placeholder content, which is exactly what we want treated as
     empty. */
  function isBlank(el){
    return !(el.textContent || '').trim();
  }

  /* Templates separate a value from its note with a bare <br>. Hiding the note
     alone would leave the line break behind — the blank line this feature
     exists to remove — so the <br> beside a hidden value goes with it. */
  function adjacentBr(el){
    var dirs = ['previousSibling', 'nextSibling'];
    for (var d = 0; d < dirs.length; d++) {
      var n = el[dirs[d]];
      while (n && n.nodeType === 3 && !(n.nodeValue || '').trim()) n = n[dirs[d]];
      if (n && n.nodeType === 1 && n.tagName === 'BR') return n;
    }
    return null;
  }

  function pruneEmpty(){
    var items = document.querySelectorAll('[data-hide-empty]');
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var binds = item.querySelectorAll('[data-bind]');
      var own = item.hasAttribute('data-bind') ? [item] : [];
      var all = own.concat(Array.prototype.slice.call(binds));
      /* Nothing bound inside it: we have no way to judge, so leave it be. */
      if (!all.length) continue;
      var filled = false;
      for (var j = 0; j < all.length; j++) {
        var blank = isBlank(all[j]);
        if (all[j] !== item) {
          all[j].classList.toggle('vi-empty', blank);
          var br = adjacentBr(all[j]);
          if (br) br.classList.toggle('vi-empty', blank);
        }
        if (!blank) filled = true;
      }
      item.classList.toggle('vi-empty', !filled);
    }
  }

  var pruneQueued = false;
  function queuePrune(){
    /* No rAF (a DOM shim in a test, a very old browser): prune now rather than
       never. Coalescing is an optimisation, not a requirement. */
    if (typeof requestAnimationFrame === 'undefined') { applyWords(); pruneEmpty(); return; }
    if (pruneQueued) return;
    pruneQueued = true;
    requestAnimationFrame(function(){ pruneQueued = false; applyWords(); if (LAYER.added) renderAdded(); resay(); pruneEmpty(); });
  }

  function watchEmpty(){
    var css = document.createElement('style');
    css.textContent = '[data-hide-empty].vi-empty,[data-bind].vi-empty,br.vi-empty{display:none !important}';
    (document.head || document.documentElement).appendChild(css);
    pruneEmpty();
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    new MutationObserver(queuePrune).observe(document.body, {
      childList: true, subtree: true, characterData: true,
    });
  }

  function render(){ renderStyles(); renderAdded(); applyOrder(); furnish(); renderElements(); initParticles(); initTrail(); applyWords(); applyFocus(); queuePrune(); if (ED) ED.rendered(LAYER, flow(), place); }

  /* ── Reworded labels ────────────────────────────────────────────────────
     Run after the template has written its own: on every push from the editor,
     and from the observer below when a guest changes the language. Only a
     difference is written, or the write would wake the observer for ever. */
  function applyWords(){
    var words = LAYER.words;
    if (!words) return;
    var lang = document.documentElement.lang;
    var els = document.querySelectorAll('[data-t]');
    for (var i = 0; i < els.length; i++) {
      var w = words[els[i].getAttribute('data-t')];
      var text = w && w[lang];
      if (text && els[i].textContent !== text) els[i].textContent = text;
    }
  }

  /* Which part of a cropped picture stays in view. Cleared as well as set: the
     editor takes a choice back by removing it. */
  var FOCUSED = [];
  function applyFocus(){
    for (var i = 0; i < FOCUSED.length; i++) FOCUSED[i].style.removeProperty('object-position');
    FOCUSED = [];
    var f = LAYER.focus || {};
    var els = document.querySelectorAll('img[data-asset]');
    for (var j = 0; j < els.length; j++) {
      var p = f[els[j].getAttribute('data-asset')];
      if (!p) continue;
      els[j].style.setProperty('object-position', Number(p.x) + '% ' + Number(p.y) + '%', 'important');
      FOCUSED.push(els[j]);
    }
  }

  window.addEventListener('message', function(e){
    var d = e.data;
    if (d && typeof d === 'object' && d.type === 'vinvite:config' && d.config) {
      LAYER = d.config.adminLayer || {};
      if (d.adminPlay != null) PLAY = d.adminPlay === true;
      if (ED && d.adminSelected !== undefined) ED.choose(d.adminSelected);
      render();
    }
  });

  /* ── In-page links ──────────────────────────────────────────────────────
     A template runs in a srcdoc frame, and a srcdoc document resolves a
     relative URL against the PARENT page's address — so a plain
     <a href="#place"> means "https://v-invite.uz/<name>#place", and following
     it navigates the invitation's own frame away to that page, which in the
     sandbox draws as a blank screen. Zermatt's menu, Dolce Vita's contents and
     Tuscan's section dots all did exactly that.

     Every such click is therefore scrolled here instead of followed. Written
     once, in the one script every template shares, so a design added later
     cannot fall into it. A template that handles its own links (Zermatt opens
     its seal first) calls preventDefault, and this pass then stays out of the
     way. A link to an id that is not on the page is still not followed: going
     nowhere is better than going blank. SVG use/href references are not
     clicks and are untouched. */
  function guardInPageLinks(){
    document.addEventListener('click', function(e){
      if (e.defaultPrevented) return;
      var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a) return;
      e.preventDefault();
      var id = (a.getAttribute('href') || '').slice(1);
      var dest = id ? document.getElementById(id) : null;
      if (!dest || !dest.scrollIntoView) return;
      var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      dest.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
    });
  }

  /* ── Openings ───────────────────────────────────────────────────────────── */
  var HINT = { ru: 'Нажмите, чтобы открыть', uz: 'Ochish uchun bosing', en: 'Tap to open' };

  /* Past the template's own opening, at once and out of sight. Its own button
     is pressed, because in some designs the first screen is only lit by it; the
     waiting in between is taken out by letting its timers run almost at once. */
  function passOwn(done){
    var real = window.setTimeout;
    window.setTimeout = function(fn, ms){
      var rest = Array.prototype.slice.call(arguments, 2);
      return real.apply(window, [fn, Math.min(Number(ms) || 0, 40)].concat(rest));
    };
    /* data-vi-press: a design whose first screen IS its opening has no overlay
       to mark, only the thing a guest presses. */
    var gate = document.querySelector('[data-vi-intro],[data-vi-press]');
    if (gate) {
      var b = gate.querySelector('[role="button"],button') || gate;
      try { b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); } catch (e) {}
    }
    window.postMessage({ type: 'vinvite:focus', section: '', open: true }, '*');
    real(function(){
      window.setTimeout = real;
      var left = document.querySelectorAll('[data-vi-intro]');
      for (var i = 0; i < left.length; i++) left[i].style.setProperty('display', 'none', 'important');
      [document.documentElement, document.body].forEach(function(n){
        n.style.overflowY = 'auto'; n.style.height = 'auto'; n.style.touchAction = 'auto';
      });
      window.scrollTo(0, 0);
      done();
    }, 700);
  }
  function ready(){ document.documentElement.className += ' va-ready'; }

  function openingOf(kind, text){
    var box = make('div'), title = say(text) || document.title;
    box.id = '__vaOpen';
    box.setAttribute('role', 'button'); box.tabIndex = 0;
    var names = title.split('&');
    var c = make('div', 'c');
    if (kind === 'curtain' || kind === 'doors' || kind === 'seal') { box.appendChild(make('i', 'l')); box.appendChild(make('i', 'r')); }
    var seal = make('i', 's', names.length === 2 ? names[0].trim().charAt(0) + names[1].trim().charAt(0) : title.trim().charAt(0));
    if (kind === 'envelope') {
      var e = make('i', 'e');
      e.appendChild(make('i', 'p')); e.appendChild(make('i', 'n')); e.appendChild(make('i', 'f')); e.appendChild(seal);
      c.appendChild(make('b', '', title)); c.appendChild(e);
    } else {
      c.appendChild(make('b', '', title));
      if (kind === 'seal') c.insertBefore(seal, null);
    }
    var hint = make('u', '', say(HINT));
    c.appendChild(hint);
    box.appendChild(c);
    box.setAttribute('aria-label', title + '. ' + hint.textContent);
    /* The envelope's own pieces have to move, so it is the words that fade. */
    if (kind === 'envelope') c.style.opacity = '1';
    return box;
  }

  function open(){
    var o = LAYER.opening;
    if (!o || EDIT) return;
    var root = document.documentElement, held = root.style.overflow;
    if (o.kind === 'none') { passOwn(ready); return; }
    var box = openingOf(o.kind, o.text), opened = false;
    document.body.appendChild(box);
    ready();
    root.style.setProperty('overflow', 'hidden', 'important');
    /* The template names its tab with the couple, sometimes a moment later. */
    passOwn(function(){
      root.style.setProperty('overflow', opened ? held : 'hidden', opened ? '' : 'important');
      if (!say(o.text)) { var b = box.querySelector('b'); if (b && b.textContent !== document.title) { var fresh = openingOf(o.kind, o.text); if (!opened) { box.replaceChildren.apply(box, Array.prototype.slice.call(fresh.childNodes)); } } }
    });
    function go(){
      if (opened) return;
      opened = true;
      /* The film plays to somebody who is now looking. */
      var film = document.getElementById('film');
      if (film && film.play) { try { film.currentTime = 0; var p = film.play(); if (p && p.catch) p.catch(function(){}); } catch (e) {} }
      box.className = 'is-open';
      root.style.removeProperty('overflow');
      setTimeout(function(){ if (box.parentNode) box.parentNode.removeChild(box); }, 2500);
    }
    box.addEventListener('click', go);
    box.addEventListener('keydown', function(e){ if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  }

  /* ── Movement ───────────────────────────────────────────────────────────────
     Lively: every picture of the template breathes while it is on the screen,
     and only then. Scale is its own property and leaves alone whatever
     transform the template moves the picture with. */
  /* A picture the template already animates is left to it. Read with care: a
     browser always answers with a string, but this must never be what stops
     the page. */
  function movingAlready(el){
    try { var n = getComputedStyle(el).animationName; return !!n && n !== 'none'; } catch (e) { return false; }
  }
  function enliven(){
    if (EDIT || LAYER.motion !== 'lively' || !('IntersectionObserver' in window)) return;
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var css = document.createElement('style');
    css.textContent = '@keyframes vaBreath{to{scale:1.07}}.va-alive{animation:vaBreath 9s ease-in-out infinite alternate}';
    document.head.appendChild(css);
    var io = new IntersectionObserver(function(es){
      es.forEach(function(e){ e.target.classList.toggle('va-alive', e.isIntersecting); });
    });
    var pics = document.querySelectorAll('section img');
    for (var i = 0; i < pics.length; i++) if (!pics[i].closest('[data-va-el]') && !movingAlready(pics[i])) io.observe(pics[i]);
  }

  /* Calm: whatever loops for ever is put down. The template's scripts are told
     separately that less motion is wanted, but its stylesheet asks the guest's
     own device and never hears of it. Something that plays once is left to
     finish: that is how a section arrives, and stopped it would stay unseen.

     A weak phone (__LITE__) gets the same sweep with one difference: the
     OPENING keeps its motion. It is the part of the invitation people open it
     for, so an overlay opening (data-vi-intro / data-vi-press) and anything on
     the first screen are spared; the loops further down — the ones that run
     for as long as somebody is reading — are what is put down. */
  function onFirstScreen(el){
    try { return el.getBoundingClientRect().top + (window.scrollY || 0) < (window.innerHeight || 800); }
    catch (e) { return false; }
  }
  function settle(){
    var calm = LAYER.motion === 'calm';
    if (EDIT || !(calm || window.__LITE__) || !document.getAnimations) return;
    var due = false;
    function sweep(){
      due = false;
      document.getAnimations().forEach(function(a){
        var fx = a.effect, at = fx && fx.target;
        if (!at || fx.getComputedTiming().iterations !== Infinity || (at.closest && at.closest('[data-va-el],#__vaOpen'))) return;
        if (!calm && ((at.closest && at.closest('[data-vi-intro],[data-vi-press]')) || onFirstScreen(at))) return;
        a.cancel();
      });
    }
    function soon(){ if (!due) { due = true; requestAnimationFrame(sweep); } }
    document.addEventListener('animationstart', soon, true);
    soon();
  }

  function boot(){ render(); watchEmpty(); guardInPageLinks(); open(); enliven(); settle(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();`;
