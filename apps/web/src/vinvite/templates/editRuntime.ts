// ── The editor's half of the runtime ─────────────────────────────────────────
// Put in the page only when the editor opens it, ahead of `adminRuntime.ts`,
// which calls it through window.__VA_EDIT. A guest never downloads a line of it.
//
// What it does:
//   · PICK — a press on the invitation says what was pressed: a line of text, a
//     fixed label, a picture, or the section around them. Presses are taken
//     before the template sees them, so a click on "Open the invitation" edits
//     the button's words instead of playing the opening.
//   · MARK — an outline round the picked thing that stays on it while the page
//     scrolls, and the same rectangle sent to the host, whose toolbar rides it.
//   · DRAG — the free elements and their motion stops.
//   · DRESS — a change of look, applied without reloading the frame.
//
// Plain ES5 inside a template literal: no backslashes, no backticks.

export const EDIT_RUNTIME = `(function(){
  var SELECTED = window.__ADMIN_SELECTED__ || null;
  var PICK = null;
  function tell(msg){ window.parent.postMessage(msg, '*'); }

  /* ── Free elements ──────────────────────────────────────────────────────── */
  function selectElement(id){
    if (SELECTED === id) return;
    SELECTED = id;
    tell({ type: 'vinvite:admin-select', id: id });
  }

  /* Drag a node to reposition it (the element itself, or one of its numbered
     motion-path markers when kf is set); the new percent position is applied
     live and reported to the host editor on release. */
  function makeDraggable(wrap, el, kf){
    wrap.style.pointerEvents = 'auto';
    wrap.style.cursor = 'move';
    wrap.style.touchAction = 'none';
    wrap.addEventListener('pointerdown', function(down){
      down.preventDefault();
      down.stopPropagation();
      /* Grabbing something is also choosing it. */
      selectElement(el.id);
      var target = kf == null ? el : el.path[kf];
      var fixed = el.anchor === 'fixed' || !el.anchor;
      var anchor = fixed ? null : document.getElementById(el.anchor);
      var r = fixed
        ? { width: window.innerWidth, height: window.innerHeight }
        : anchor.getBoundingClientRect();
      var startX = down.clientX, startY = down.clientY;
      var origX = target.x != null ? target.x : 50, origY = target.y != null ? target.y : 50;
      function clamp(v){ return Math.max(0, Math.min(100, Math.round(v * 10) / 10)); }
      function onMove(mv){
        target.x = clamp(origX + (mv.clientX - startX) / r.width * 100);
        target.y = clamp(origY + (mv.clientY - startY) / r.height * 100);
        wrap.style.left = target.x + '%';
        wrap.style.top = target.y + '%';
      }
      function onUp(){
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        var msg = { type: 'vinvite:admin-move', id: el.id, x: target.x, y: target.y };
        if (kf != null) msg.kf = kf;
        tell(msg);
      }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  /* Numbered draggable marker for one motion-path stop. */
  function kfMarker(anchor, el, i, fixed){
    var g = document.createElement('div');
    g.setAttribute('data-va-el', '');
    var gs = g.style;
    gs.position = fixed ? 'fixed' : 'absolute';
    gs.left = (el.path[i].x != null ? el.path[i].x : 50) + '%';
    gs.top = (el.path[i].y != null ? el.path[i].y : 50) + '%';
    gs.transform = 'translate(-50%,-50%)';
    gs.width = '26px'; gs.height = '26px'; gs.borderRadius = '50%';
    gs.border = '2px dashed rgba(167,139,250,0.95)';
    gs.background = 'rgba(124,58,237,0.35)';
    gs.color = '#fff'; gs.fontSize = '12px'; gs.fontWeight = '700';
    gs.display = 'flex'; gs.alignItems = 'center'; gs.justifyContent = 'center';
    gs.zIndex = '9999'; gs.userSelect = 'none';
    gs.boxShadow = '0 2px 8px rgba(0,0,0,0.4)';
    g.textContent = String(i + 2);
    makeDraggable(g, el, i);
    anchor.appendChild(g);
  }

  /* ── Extras: drag, size, turn ───────────────────────────────────────────
     One gesture at a time, on a pose of its own. The element on the page may be
     built again under the finger (choosing one tells the host, and the host
     sends everything back), so it is looked up on every move instead of held. */
  var BUSY = null, PLACE = null, guides = [], LET_GO = 0;
  function nodeOf(id){ return document.querySelector('[data-va-id="' + id + '"]'); }
  function elOf(id){
    var l = LAYER.elements || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }
  function round(v){ return Math.round(v * 10) / 10; }
  function guide(x1, y1, w, h){
    var g = document.createElement('div');
    g.setAttribute('data-va-ui', '');
    g.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483000;background:#ff3d8b;left:' + x1 + 'px;top:' + y1 + 'px;width:' + w + 'px;height:' + h + 'px';
    document.body.appendChild(g);
    guides.push(g);
  }
  function noGuides(){ guides.forEach(function(g){ g.parentNode.removeChild(g); }); guides = []; }

  /* Lines up with the middle of the column and with the other extras, when it
     is close enough that a person would have meant it. */
  function snap(pose, sec, cw){
    noGuides();
    var r = sec.getBoundingClientRect(), left = r.left + r.width / 2 - cw / 2;
    var xs = [50], ys = [];
    (LAYER.elements || []).forEach(function(o){ if (o.col && o.id !== pose.id && o.anchor === pose.anchor) { xs.push(o.x); ys.push(o.y); } });
    xs.some(function(x){ if (Math.abs(x - pose.x) * cw / 100 > 6) return false; pose.x = x; guide(left + x * cw / 100, Math.max(0, r.top), 1, Math.min(innerHeight, r.bottom) - Math.max(0, r.top)); return true; });
    ys.some(function(y){ if (Math.abs(y - pose.y) * r.height / 100 > 6) return false; pose.y = y; guide(left, r.top + y * r.height / 100, cw, 1); return true; });
  }

  function gesture(down, id, kind){
    down.preventDefault(); down.stopPropagation();
    /* Refusing the press its default also refuses the frame the keyboard, and
       the arrows and Delete are what it is wanted for. */
    window.focus();
    var el = elOf(id);
    if (!el || BUSY) return;
    var node = nodeOf(id), sec = node.parentElement, r0 = sec.getBoundingClientRect();
    var cw = Math.min(r0.width, 640), box = node.getBoundingClientRect();
    var cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    var from = { x: down.clientX, y: down.clientY };
    var far = Math.hypot(from.x - cx, from.y - cy) || 1, turn = Math.atan2(from.y - cy, from.x - cx);
    var pose = {}, moved = false, was = sec.getAttribute('style');
    for (var k in el) pose[k] = el[k];
    BUSY = id;
    function move(e){
      var dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved && kind === 'move') {
        /* Carried towards the next section it has to stay in sight, and that
           section is painted later than this one. */
        sec.style.setProperty('overflow', 'visible', 'important');
        if (getComputedStyle(sec).position === 'static') sec.style.position = 'relative';
        sec.style.zIndex = '2147481000';
      }
      moved = true;
      if (kind === 'move') {
        pose.x = (el.x != null ? el.x : 50) + dx / cw * 100;
        pose.y = (el.y != null ? el.y : 50) + dy / r0.height * 100;
        snap(pose, sec, cw);
      } else if (kind === 'size') {
        var by = Math.hypot(e.clientX - cx, e.clientY - cy) / far;
        if (el.type === 'text') pose.size = Math.max(2, Math.min(40, (el.size || 7) * by));
        else pose.w = Math.max(3, Math.min(130, (el.w || 30) * by));
      } else {
        var deg = (el.rotate || 0) + (Math.atan2(e.clientY - cy, e.clientX - cx) - turn) * 180 / Math.PI;
        deg = ((deg + 180) % 360 + 360) % 360 - 180;
        var near45 = Math.round(deg / 45) * 45;
        pose.rotate = Math.abs(deg - near45) < 4 ? near45 : deg;
      }
      var now = nodeOf(id);
      if (now && PLACE) PLACE(now, pose);
      follow();
    }
    function up(){
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      BUSY = null;
      noGuides();
      if (!moved) return;
      if (kind === 'move') { if (was == null) sec.removeAttribute('style'); else sec.setAttribute('style', was); }
      LET_GO = Date.now();
      var patch = { x: round(pose.x), y: round(pose.y), rotate: Math.round(pose.rotate || 0) };
      if (pose.w != null) patch.w = round(pose.w);
      if (pose.size != null) patch.size = round(pose.size);
      /* Let go over another section, it belongs to that one from now on. */
      if (kind === 'move') {
        var now = nodeOf(id).getBoundingClientRect(), my = now.top + now.height / 2, all = document.querySelectorAll('section[id],header.hero[id],header[id="hero"],footer[id]');
        for (var i = 0; i < all.length; i++) {
          var q = all[i].getBoundingClientRect();
          if (all[i].id === 'vconnect' || (all[i].parentElement && all[i].parentElement.closest('section[id]'))) continue;
          if (my >= q.top && my < q.bottom) {
            if (all[i] !== sec) { patch.anchor = all[i].id; patch.y = round((my - q.top) / q.height * 100); }
            break;
          }
        }
        patch.x = Math.max(-20, Math.min(120, patch.x));
      }
      tell({ type: 'vinvite:element', id: id, patch: patch });
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  /* Four corners that size it and one above that turns it. They are children of
     the element, so they turn with it; big enough for a finger, drawn small. */
  function handles(wrap, id){
    if (wrap.querySelector('[data-va-grip]')) return;
    [['0%', '0%', 'nwse-resize'], ['100%', '0%', 'nesw-resize'], ['0%', '100%', 'nesw-resize'], ['100%', '100%', 'nwse-resize'], ['50%', '-30px', 'grab']].forEach(function(h, i){
      var g = document.createElement('i');
      g.setAttribute('data-va-grip', '');
      g.style.cssText = 'position:absolute;left:' + h[0] + ';top:' + h[1] + ';width:30px;height:30px;margin:-15px 0 0 -15px;display:grid;place-items:center;cursor:' + h[2] + ';touch-action:none;pointer-events:auto;z-index:3;';
      var d = document.createElement('i');
      d.style.cssText = 'display:block;width:13px;height:13px;background:#fff;border:2px solid #2f6bff;box-shadow:0 1px 4px rgba(0,0,0,.3);border-radius:' + (i === 4 ? '50%' : '3px');
      g.appendChild(d);
      g.addEventListener('pointerdown', function(e){ gesture(e, id, i === 4 ? 'turn' : 'size'); });
      wrap.appendChild(g);
    });
  }
  function choose(wrap, id){
    var old = document.querySelectorAll('[data-va-grip]');
    for (var i = 0; i < old.length; i++) if (old[i].parentNode !== wrap) old[i].parentNode.removeChild(old[i]);
    SELECTED = id;
    PICK = { kind: 'element', id: id, attr: 'data-va-id', node: wrap, index: 0 };
    var r = rectOf(wrap), sec = sectionOf(wrap);
    tell({ type: 'vinvite:pick', pick: { kind: 'element', id: id, section: sec ? sec.id : undefined, rect: r } });
  }
  function dressExtra(wrap, el){
    wrap.style.pointerEvents = 'auto';
    wrap.style.cursor = 'move';
    wrap.style.touchAction = 'none';
    wrap.style.zIndex = el.id === SELECTED ? '2147482000' : wrap.style.zIndex;
    if (el.id === SELECTED) { wrap.style.outline = '2px solid #2f6bff'; wrap.style.outlineOffset = '3px'; handles(wrap, el.id); }
    wrap.addEventListener('pointerdown', function(e){
      if (SELECTED !== el.id) { choose(wrap, el.id); wrap.style.outline = '2px solid #2f6bff'; wrap.style.outlineOffset = '3px'; handles(wrap, el.id); }
      gesture(e, el.id, 'move');
    });
  }
  function nudge(e){
    var el = SELECTED && elOf(SELECTED);
    if (!el || !el.col) return false;
    var by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Delete' || e.key === 'Backspace') { tell({ type: 'vinvite:element', id: el.id, patch: null }); return true; }
    if (!by) return false;
    var r = nodeOf(el.id).parentElement.getBoundingClientRect(), px = e.shiftKey ? 10 : 1;
    tell({ type: 'vinvite:element', id: el.id, patch: { x: round(el.x + by[0] * px / Math.min(r.width, 640) * 100), y: Math.round((el.y + by[1] * px / r.height * 100) * 100) / 100 } });
    return true;
  }

  /* Where a new extra should land: the middle of what is being looked at. */
  function view(){
    var mid = innerHeight * 0.42, all = document.querySelectorAll('section[id],header.hero[id],header[id="hero"]');
    for (var i = 0; i < all.length; i++) {
      var q = all[i].getBoundingClientRect();
      if (q.top <= mid && q.bottom > mid && q.height > 40 && !(all[i].parentElement && all[i].parentElement.closest('section[id]'))) {
        tell({ type: 'vinvite:view', section: all[i].id, y: round((mid - q.top) / q.height * 100) });
        return;
      }
    }
  }

  function dressElement(wrap, el, anchor, fixed){
    if (el.col && !el.cover) { dressExtra(wrap, el); return; }
    var chosen = el.id === SELECTED;
    wrap.style.outline = chosen ? '2px solid #2f6bff' : '1px dashed rgba(47,107,255,0.55)';
    wrap.style.outlineOffset = el.cover ? '-2px' : '2px';
    if (el.cover) {
      /* A cover fills its section and is not draggable, but it still has to be
         selectable. It sits at z 0, under the free elements, so this cannot
         steal their presses. */
      wrap.style.pointerEvents = 'auto';
      wrap.style.cursor = 'pointer';
      wrap.addEventListener('pointerdown', function(ev){ ev.stopPropagation(); selectElement(el.id); });
      return;
    }
    makeDraggable(wrap, el);
    if (el.path) for (var k = 0; k < el.path.length; k++) kfMarker(anchor, el, k, fixed);
  }

  /* ── Picking ────────────────────────────────────────────────────────────── */
  function sectionOf(node){
    return node.closest ? node.closest('section[id],header[id],footer[id],article[id]') : null;
  }
  function shown(node){
    var r = node.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  }
  function near(r, x, y){
    return x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6;
  }

  /* Everything under the finger, top to bottom, and the first kind of thing
     that can be edited: text before pictures, because most text here is set ON
     a picture. A label is asked for before the slot around it, so the word
     "and" between two names is itself rather than the pair. */
  function targetAt(x, y){
    var stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [document.elementFromPoint(x, y)];
    var i, n, hit;
    for (i = 0; i < stack.length; i++) if (stack[i].closest('[data-va-el],#langbar')) return null;
    for (i = 0; i < stack.length; i++) {
      hit = stack[i].closest('.va-sec');
      if (hit) return { kind: 'added', id: hit.id, attr: 'id', node: hit };
      if (stack[i].closest('section')) break;
    }
    for (i = 0; i < stack.length; i++) {
      n = stack[i];
      hit = n.closest('[data-t],[data-bind],[data-name]');
      if (!hit || !(hit.textContent || '').trim() || !near(hit.getBoundingClientRect(), x, y)) continue;
      if (hit.hasAttribute('data-bind')) return { kind: 'text', id: hit.getAttribute('data-bind'), attr: 'data-bind', node: hit };
      if (hit.hasAttribute('data-name')) return { kind: 'text', id: 'name:' + hit.getAttribute('data-name'), attr: 'data-name', node: hit };
      return { kind: 'word', id: hit.getAttribute('data-t'), attr: 'data-t', node: hit };
    }
    for (i = 0; i < stack.length; i++) {
      n = stack[i];
      if (n.tagName === 'VIDEO' && n.id === 'film') return { kind: 'photo', id: 'film.mp4', attr: 'id', node: n };
      if (n.tagName !== 'IMG' || !shown(n)) continue;
      if (n.hasAttribute('data-asset')) return { kind: 'photo', id: n.getAttribute('data-asset'), attr: 'data-asset', path: n.getAttribute('data-photo') || undefined, node: n };
    }
    for (i = 0; i < stack.length; i++) {
      var sec = sectionOf(stack[i]);
      if (sec) return { kind: 'section', id: sec.id, attr: 'id', node: sec };
    }
    return null;
  }

  function rectOf(node){
    var r = node.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }

  /* Two outlines, drawn rather than set on the elements: an outline on a
     template's own node is one more thing to remember to take off again, and
     half of them clip. */
  function frame(color, width){
    var d = document.createElement('div');
    d.setAttribute('data-va-ui', '');
    d.style.cssText = 'position:fixed;display:none;pointer-events:none;z-index:2147483000;border-radius:6px;'
      + 'border:' + width + 'px solid ' + color + ';box-shadow:0 0 0 1px rgba(255,255,255,.65)';
    document.body.appendChild(d);
    return d;
  }
  var markBox = null, hoverBox = null;
  function place(box, node, pad){
    if (!box) return;
    if (!node || !node.isConnected || !shown(node)) { box.style.display = 'none'; return; }
    var r = rectOf(node);
    box.style.display = 'block';
    box.style.left = (r.x - pad) + 'px'; box.style.top = (r.y - pad) + 'px';
    box.style.width = (r.w + pad * 2) + 'px'; box.style.height = (r.h + pad * 2) + 'px';
    box.style.boxSizing = 'border-box';
  }

  /* The template rewrites its lists on every change, so the node that was picked
     may be gone; the same thing is found again by what it is and which one. */
  function nodesLike(p){
    if (p.attr === 'id') return [document.getElementById(p.node.id)];
    return Array.prototype.slice.call(document.querySelectorAll('[' + p.attr + '="' + p.node.getAttribute(p.attr) + '"]'));
  }
  function follow(){
    if (!PICK) { place(markBox, null); return; }
    if (!PICK.node.isConnected) {
      var again = nodesLike(PICK)[PICK.index];
      if (!again) { drop(true); return; }
      PICK.node = again;
    }
    if (PICK.kind !== 'element') place(markBox, PICK.node, PICK.kind === 'section' || PICK.kind === 'added' ? -3 : 5);
    var r = rectOf(PICK.node);
    var key = [r.x, r.y, r.w, r.h].join();
    if (key !== PICK.sent) { PICK.sent = key; tell({ type: 'vinvite:pick-rect', rect: r }); }
  }
  function drop(report){
    var was = PICK;
    PICK = null;
    place(markBox, null);
    if (was && was.kind === 'element') { SELECTED = null; unmark(); tell({ type: 'vinvite:admin-select', id: null }); }
    if (report) tell({ type: 'vinvite:pick', pick: null });
  }
  function unmark(){
    var g = document.querySelectorAll('[data-va-grip]');
    for (var i = 0; i < g.length; i++) { g[i].parentNode.style.outline = ''; g[i].parentNode.removeChild(g[i]); }
  }
  function pick(p){
    unmark();
    p.index = Math.max(0, nodesLike(p).indexOf(p.node));
    PICK = p;
    if (SELECTED) { SELECTED = null; tell({ type: 'vinvite:admin-select', id: null }); }
    var sec = sectionOf(p.node);
    var r = rectOf(p.node);
    p.sent = [r.x, r.y, r.w, r.h].join();
    tell({ type: 'vinvite:pick', pick: {
      kind: p.kind, id: p.id, path: p.path, section: sec ? sec.id : undefined,
      text: p.kind === 'word' ? (p.node.textContent || '').trim() : undefined, rect: r,
    } });
    place(hoverBox, null);
    follow();
  }

  function stop(e){ e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); }

  function listen(){
    markBox = frame('#2f6bff', 2);
    hoverBox = frame('rgba(47,107,255,.55)', 1);
    /* On window and in the capture phase, so this is first: the template's own
       gate, seal or card must not open under somebody editing its words. */
    window.addEventListener('click', function(e){
      /* Letting go of something over a picture is not a press on that picture. */
      if (Date.now() - LET_GO < 120) { LET_GO = 0; stop(e); return; }
      if (e.target.closest && e.target.closest('[data-va-el]')) { stop(e); return; }
      if (e.target.closest && e.target.closest('#langbar')) return;
      stop(e);
      var p = targetAt(e.clientX, e.clientY);
      if (p) pick(p); else drop(true);
    }, true);
    window.addEventListener('submit', stop, true);
    window.addEventListener('keydown', function(e){
      if (e.key === 'Escape') { drop(true); return; }
      if (nudge(e)) { stop(e); return; }
      /* Undo belongs to the editor, and the frame has the keyboard after a press
         on the page. */
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'y' || e.key === 'Z')) {
        stop(e);
        tell({ type: 'vinvite:key', key: e.key.toLowerCase(), shift: e.shiftKey });
      }
      if (e.key === 'Enter' || e.key === ' ') stop(e);
    }, true);
    window.addEventListener('pointermove', function(e){
      if (e.pointerType !== 'mouse' || e.buttons) return;
      var p = targetAt(e.clientX, e.clientY);
      document.documentElement.style.cursor = p ? 'pointer' : '';
      place(hoverBox, p && (!PICK || p.node !== PICK.node) && p.kind !== 'section' && p.kind !== 'added' ? p.node : null, 4);
    }, { passive: true });
    document.addEventListener('mouseleave', function(){ place(hoverBox, null); });

    var queued = false;
    function soon(){
      if (queued) return;
      queued = true;
      requestAnimationFrame(function(){ queued = false; place(hoverBox, null); follow(); view(); });
    }
    window.addEventListener('scroll', soon, true);
    window.addEventListener('resize', soon);
  }

  /* ── Sections, by their own headings ────────────────────────────────────── */
  var sentSections = '', LAYER = {}, FLOW = null;
  /* How the TEMPLATE draws it: with a flip on, what is seen is the opposite. */
  function isDark(s, h){
    var c = getComputedStyle(h || s).webkitTextFillColor || getComputedStyle(h || s).color;
    /* Gradient lettering is transparent ink over a painted ground. */
    if (c.indexOf(', 0)') > 0) c = getComputedStyle(s).color;
    var m = /([0-9.]+)[, ]+([0-9.]+)[, ]+([0-9.]+)/.exec(c);
    if (!m) return false;
    var light = (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) > 150;
    var d = LAYER.sections && LAYER.sections[s.id];
    return d && d.flip ? !light : light;
  }
  function movable(id){
    if (/^add-/.test(id)) return true;
    for (var i = 0; FLOW && i < FLOW.blocks.length; i++) if (FLOW.blocks[i].id === id) return !FLOW.blocks[i].fixed;
    return false;
  }
  function sections(){
    var out = [], els = document.querySelectorAll('section[id],header.hero[id],header[id="hero"],footer[id]');
    for (var i = 0; i < els.length; i++) {
      var s = els[i];
      if (s.id === 'vconnect' || s.id === 'nav') continue;
      if (s.parentElement && s.parentElement.closest('section[id]')) continue;
      var h = s.querySelector('h1,h2,h3,[class*="title"]');
      out.push({
        id: s.id, title: h ? (h.textContent || '').trim().slice(0, 60) : '',
        opt: s.getAttribute('data-opt') || undefined, hidden: !shown(s),
        movable: movable(s.id), dark: isDark(s, h || s.querySelector('p,blockquote')),
      });
    }
    var key = JSON.stringify(out);
    if (key !== sentSections) { sentSections = key; tell({ type: 'vinvite:sections', sections: out }); }
  }

  /* ── A change of look, without a reload ─────────────────────────────────── */
  function dress(d){
    for (var i = 0; i < d.css.length; i++) {
      var st = document.querySelector('style[data-lk-css="' + i + '"]');
      if (st && st.textContent !== d.css[i]) st.textContent = d.css[i];
    }
    var faces = document.getElementById('__lkFaces');
    if (d.faces && !faces) { faces = document.createElement('link'); faces.id = '__lkFaces'; faces.rel = 'stylesheet'; document.head.appendChild(faces); }
    if (d.faces && faces.getAttribute('href') !== d.faces) faces.setAttribute('href', d.faces);
    var own = document.getElementById('__lkSections');
    if (own && own.textContent !== d.sections) { own.textContent = d.sections; setTimeout(function(){ follow(); sections(); }, 60); }
    var attrs = ['fill', 'stroke', 'stop-color', 'flood-color', 'style'];
    for (var a = 0; a < attrs.length; a++) {
      var els = document.querySelectorAll('[data-lk-' + attrs[a] + ']');
      for (var j = 0; j < els.length; j++) {
        var v = d.paint[els[j].getAttribute('data-lk-' + attrs[a])];
        if (v != null) els[j].setAttribute(attrs[a], v);
      }
    }
    var link = document.getElementById('__lkFonts');
    if (!d.fonts) { if (link) link.parentNode.removeChild(link); return; }
    if (!link) {
      link = document.createElement('link');
      link.id = '__lkFonts'; link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    if (link.getAttribute('href') !== d.fonts) link.setAttribute('href', d.fonts);
  }

  /* ── Jumping to a section ───────────────────────────────────────────────
     Every template opens behind an intro that locks scrolling (html.held /
     html.is-locked) and, in most cases, a full-screen overlay marked
     data-vi-intro. Both are cleared so any section is reachable.
     overflow-y is set rather than the shorthand on purpose — the shorthand
     would also clear the templates' overflow-x:hidden, which is what stops the
     page drifting sideways on Safari. */
  function skipIntro(){
    var intros = document.querySelectorAll('[data-vi-intro]');
    for (var i = intros.length - 1; i >= 0; i--) {
      if (intros[i].parentNode) intros[i].parentNode.removeChild(intros[i]);
    }
    var nodes = [document.documentElement, document.body];
    for (var n = 0; n < nodes.length; n++) {
      if (!nodes[n]) continue;
      nodes[n].style.overflowY = 'auto';
      nodes[n].style.height = 'auto';
      nodes[n].style.touchAction = 'auto';
    }
  }

  /* Scrolls THIS document only. scrollIntoView() walks up every scrollable
     ancestor — and for a document inside an iframe that walk continues into the
     parent page, so focusing a section here also yanked the builder around it. */
  function focusSection(id){
    var el = id ? document.getElementById(id) : null;
    if (!el) return;
    skipIntro();
    /* one frame for the unlock to take effect before measuring the scroll */
    setTimeout(function(){
      var rect = el.getBoundingClientRect();
      var top = Math.max(0, rect.top + (window.pageYOffset || 0));
      try { window.scrollTo({ top: top, behavior: 'smooth' }); }
      catch (e) { window.scrollTo(0, top); }
    }, 40);
  }

  /* The template owns its language; its own button is the one way to change it
     that also rewrites everything it should. */
  var LANG = null;
  function speak(lang){
    LANG = lang;
    if (!lang || document.documentElement.lang === lang) return;
    var btns = document.querySelectorAll('#langbar button');
    for (var i = 0; i < btns.length; i++) {
      if ((btns[i].textContent || '').trim().toLowerCase() === lang) { btns[i].click(); return; }
    }
  }

  window.__VA_EDIT = {
    element: dressElement,
    choose: function(id){
      if (PICK && PICK.kind === 'element' && PICK.id === id) return;
      SELECTED = id;
      if (id) { PICK = null; place(markBox, null); SELECTED = id; }
    },
    holds: function(id){ return id === SELECTED || id === BUSY; },
    rendered: function(layer, flow, how){
      LAYER = layer || {}; FLOW = flow; PLACE = how;
      var mine = SELECTED && elOf(SELECTED), node = mine && mine.col && nodeOf(SELECTED);
      if (node && (!PICK || PICK.id !== SELECTED)) choose(node, SELECTED);
      view();
      speak(LANG);
      follow();
      setTimeout(sections, 60);
    },
  };

  window.addEventListener('message', function(e){
    var d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'vinvite:dress') dress(d.patch);
    else if (d.type === 'vinvite:focus') focusSection(d.section);
    else if (d.type === 'vinvite:unpick') drop(false);
    else if (d.type === 'vinvite:lang') speak(d.lang);
  });

  function boot(){
    var css = document.createElement('style');
    /* The host has its own language switch, and a second one on the page would
       be one more thing to press by accident. */
    /* No scrollbar either: a phone has none, and a desktop one takes fifteen
       pixels off the width the template is being judged at. */
    css.textContent = '#langbar{visibility:hidden !important}html{scrollbar-width:none}::-webkit-scrollbar{display:none}'
      /* Lettering over a photograph is often told to let the pointer through,
         and then the browser does not report it as being there at all. */
      + '[data-bind],[data-name],[data-t]{pointer-events:auto !important}'
      /* Finished, not removed: the visible state of a revealed line is the END
         of its animation. Elements somebody added keep their own movement. */
      + 'body *:not([data-va-el]):not([data-va-el] *){animation-duration:1ms !important;animation-delay:0s !important;'
      + 'animation-iteration-count:1 !important;transition-duration:1ms !important;transition-delay:0s !important}';
    document.head.appendChild(css);
    passOpening();
    listen();
  }

  /* Past the opening, the way a guest gets past it: by its own button. Lifting
     the overlay off is not enough — in four templates the first screen is only
     lit once the envelope has been opened. Those that have a scene instead of
     an overlay end it when told that a section is being edited. */
  function passOpening(){
    var gate = document.querySelector('[data-vi-intro],[data-vi-press]');
    if (gate) {
      var btn = gate.querySelector('[role="button"],button') || gate;
      var press = function(){ btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); };
      try { press(); } catch (e) {}
      /* A gift that has been opened walks the guest on to the next section. */
      if (gate.hasAttribute('data-vi-press')) setTimeout(function(){ window.scrollTo(0, 0); }, 600);
    }
    setTimeout(function(){
      skipIntro();
      var first = document.querySelector('header.hero[id],header[id="hero"],section[id]');
      if (first) window.postMessage({ type: 'vinvite:focus', section: first.id }, '*');
    }, 80);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();`;
