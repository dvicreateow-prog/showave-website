/* SHOWAVE Sign - scene layers ("sources") edited right on the Show layout's Preview.

   Works like SHOWAVE Broadcast's preview, with Sign's snapping added:
     click a layer            select it (Alt-click picks the one underneath); click empty space to deselect
     drag                     move; snaps to the output's centre and edges, the safe area and other layers, with guides
                              (hold Ctrl to move freely, Shift to keep to one direction)
     8 handles                resize (images keep their proportions unless Shift is held; Shift keeps them for the
                              rest; Alt resizes from the centre)
     round handle             rotate (Shift snaps to 15 degrees; 0, 90, 180 and 270 attract)
     arrows                   nudge 1 output pixel (Shift: 10)
     Delete / Backspace       remove        Ctrl+D  duplicate
     Ctrl+] / Ctrl+[          forward / backward (with Shift: to the front / to the back)
     Enter or double-click    change a text layer's words
     Escape                   cancel a drag, close the text editor, deselect

   While the pointer moves, the Preview shows a draft of the scene (opts.preview(draft)); one commit on release gives
   one undo step, and the draft stays up until the service echoes that commit (no snap back). The selection is shared
   with the Inspector through SS.sceneSelection.

     var ed = new SS.SceneEditor({host, ui, toast(msg, o), sceneId(), preview(draftScene|null), onAdd()})
     ed.place({left, top, width, height})   the picture's box inside the monitor (CSS px)
     ed.sync()                              after a state change (the module also listens itself)
     ed.dispose()

   SS.sceneLayers holds the commits (add, patch, remove, duplicate, order) shared with the Inspector. */
(function (global) {
  'use strict';
  var SS = global.ShowaveSigning;
  if (!SS || !SS.engine) throw new Error('openlive-signing-engine.js must load before openlive-signing-sceneedit.js');
  if (SS.SceneEditor) return;
  var U = SS.util, M = SS.model, OPS = SS.ops;
  var Studio = function () { return global.ShowaveSigningStudio; };

  var SNAP_PX = 7;            // screen pixels within which a move or an edge snaps
  var DRAG_PX = 3;            // a press that moves less than this is a click
  var MIN_PX = 8;             // smallest layer, in output pixels
  var NUDGE_COMMIT_MS = 450;  // arrow bursts commit once
  var ACTION_SAFE = 0.05;     // the action-safe line when a scene has no safe area of its own

  /* ---------------------------------------------------------------- shared selection (Preview <-> Inspector) */
  var selection = { scene: null, layer: null }, listeners = [];
  SS.sceneSelection = {
    get: function () { return selection; },
    set: function (sceneId, layerId, source) {
      sceneId = sceneId || null; layerId = layerId || null;
      if (selection.scene === sceneId && selection.layer === layerId) return;
      selection = { scene: sceneId, layer: layerId };
      listeners.slice().forEach(function (f) { try { f(selection, source || ''); } catch (e) { console.error('[Signing] scene selection listener failed', e); } });
    },
    on: function (f) { listeners.push(f); return function () { var i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); }; }
  };

  /* ---------------------------------------------------------------- commits shared with the Inspector */
  var SL = SS.sceneLayers = {};
  function sceneIdx(st, id) { return st && st.scenes ? st.scenes.findIndex(function (x) { return x.id === id; }) : -1; }
  function layersOf(sc) { return (sc && sc.layers) || []; }
  function layerIdx(sc, id) { return layersOf(sc).findIndex(function (l) { return l.id === id; }); }
  SL.sceneIdx = sceneIdx;
  SL.layerIdx = layerIdx;
  SL.find = function (st, sceneId, layerId) { var sc = st && M.scene(st, sceneId); var i = layerIdx(sc, layerId); return i >= 0 ? sc.layers[i] : null; };
  SL.label = function (l) { return (l && (l.name || (SS.SCENE_LAYER_KINDS[SS.sceneLayerKind(l)] || {}).label)) || 'Layer'; };
  // The probe the lock check needs: any write into the scene's layers.
  SL.lockReason = function (st, sceneId) {
    var S = Studio(), si = sceneIdx(st, sceneId);
    if (!S || si < 0 || typeof S.lockReason !== 'function') return null;
    return S.lockReason([OPS.set(['scenes', si, 'layers'], layersOf(st.scenes[si]))]) || null;
  };
  // Whole-list writes require the list they replace, so two screens never overwrite each other silently.
  SL.setList = function (sceneId, label, fn) {
    var S = Studio(), st = S && S.state, si = sceneIdx(st, sceneId);
    if (si < 0) return Promise.resolve({ ok: false, error: 'The scene is gone.' });
    var cur = st.scenes[si].layers;
    var next = fn((cur || []).slice());
    if (!next) return Promise.resolve({ ok: true, empty: true });
    var require = [{ path: ['scenes', si, 'id'], eq: sceneId }];
    if (cur) require.push({ path: ['scenes', si, 'layers'], eq: cur });
    return S.commit(label, [OPS.set(['scenes', si, 'layers'], next)], { require: require, conflictText: 'The scene changed on another screen. The Preview shows the latest version.' });
  };
  SL.add = function (sceneId, layer, label) {
    return SL.setList(sceneId, label || 'Add ' + SL.label(layer).toLowerCase() + ' to the scene', function (list) { list.push(layer); return list; })
      .then(function (r) { if (r && r.ok) SS.sceneSelection.set(sceneId, layer.id, 'add'); return r; });
  };
  SL.patch = function (sceneId, layerId, patch, label) {
    var S = Studio(), st = S && S.state, si = sceneIdx(st, sceneId), sc = si >= 0 ? st.scenes[si] : null, li = layerIdx(sc, layerId);
    if (li < 0) return Promise.resolve({ ok: false, error: 'The layer is gone.' });
    return S.commit(label, [OPS.merge(['scenes', si, 'layers', li], patch)], {
      require: [{ path: ['scenes', si, 'id'], eq: sceneId }, { path: ['scenes', si, 'layers', li, 'id'], eq: layerId }],
      conflictText: 'The scene changed on another screen. The Preview shows the latest version.' });
  };
  SL.remove = function (sceneId, layerId) {
    var l = SL.find(Studio().state, sceneId, layerId);
    if (!l) return Promise.resolve({ ok: false });
    return SL.setList(sceneId, 'Remove ' + SL.label(l), function (list) { return list.filter(function (x) { return x.id !== layerId; }); })
      .then(function (r) { if (r && r.ok && SS.sceneSelection.get().layer === layerId) SS.sceneSelection.set(sceneId, null, 'remove'); return r; });
  };
  SL.duplicate = function (sceneId, layerId) {
    var l = SL.find(Studio().state, sceneId, layerId);
    if (!l) return Promise.resolve({ ok: false });
    var copy = U.clone(l);
    copy.id = U.uid('sl');
    copy.name = SL.label(l) + ' copy';
    copy.x = U.clamp(l.x + 0.02, -0.5, 1); copy.y = U.clamp(l.y + 0.02, -0.5, 1);
    copy.locked = false;
    return SL.setList(sceneId, 'Duplicate ' + SL.label(l), function (list) { var i = list.findIndex(function (x) { return x.id === layerId; }); list.splice(i + 1, 0, copy); return list; })
      .then(function (r) { if (r && r.ok) SS.sceneSelection.set(sceneId, copy.id, 'duplicate'); return r; });
  };
  // dir: 1 forward, -1 backward, 'top', 'bottom'
  SL.order = function (sceneId, layerId, dir) {
    var l = SL.find(Studio().state, sceneId, layerId);
    if (!l) return Promise.resolve({ ok: false });
    var label = { top: 'Bring ' + SL.label(l) + ' to the front', bottom: 'Send ' + SL.label(l) + ' to the back' }[dir] || (dir > 0 ? 'Bring ' + SL.label(l) + ' forward' : 'Send ' + SL.label(l) + ' backward');
    return SL.setList(sceneId, label, function (list) {
      var i = list.findIndex(function (x) { return x.id === layerId; }), j;
      if (i < 0) return null;
      if (dir === 'top') j = list.length - 1; else if (dir === 'bottom') j = 0; else j = U.clamp(i + dir, 0, list.length - 1);
      if (j === i) return null;
      var it = list.splice(i, 1)[0];
      list.splice(j, 0, it);
      return list;
    });
  };
  // A new image layer sized to the picture's proportions on the output (contain in 60% of it), centred or at `at`.
  SL.imageLayer = function (st, mediaId, at) {
    var m = M.media(st, mediaId), o = st.settings.output;
    var L = SS.newSceneLayer('image', { mediaId: mediaId, name: m && m.name ? String(m.name).replace(/\.[a-z0-9]{2,5}$/i, '') : 'Image' });
    var a = m && m.w && m.h ? m.w / m.h : 16 / 9, W = o.w, H = o.h;
    var box = { w: W * 0.6, h: H * 0.6 }, w = box.w, h = w / a;
    if (h > box.h) { h = box.h; w = h * a; }
    var cx = at ? at.x * W : W / 2, cy = at ? at.y * H : H / 2;
    L.w = w / W; L.h = h / H;
    L.x = U.clamp((cx - w / 2) / W, -L.w + 0.02, 0.98); L.y = U.clamp((cy - h / 2) / H, -L.h + 0.02, 0.98);
    return L;
  };

  // Why the scene's layers can't change now (on air and locked, offline, read-only), or false.
  SL.editReason = function (st, sceneId) {
    var S = Studio(), lock = SL.lockReason(st, sceneId);
    if (lock) return lock;
    var can = S && typeof S.canEdit === 'function' ? S.canEdit() : true;
    return can === true ? false : can;
  };
  // Import one image file into the project, then hand its media id on (once the record has it).
  SL.upload = function (file, then) {
    var S = Studio(), ui = S.ui;
    var t = ui.toast('Importing ' + file.name + '…', { kind: 'info', timeout: 60000 });
    return S.uploadMedia(file, { name: file.name, kind: 'image' }).then(function (rec) {
      if (t && t.close) t.close();
      var n = 0;
      (function tick() { var st = S.state; if ((st && M.media(st, rec.id)) || n++ > 160) then(rec.id); else setTimeout(tick, 25); })();
    }, function (err) { if (t && t.close) t.close(); if (!err || !err.cancelled) ui.toast((err && err.message) || 'The import failed.', { kind: 'error' }); });
  };
  SL.importImage = function (doc, then) {
    var inp = (doc || document).createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.addEventListener('change', function () { var f = inp.files && inp.files[0]; if (f) SL.upload(f, then); });
    inp.click();
  };
  /* A thumbnail grid of the project's images and Import…; adds an image layer to the scene, or replaces one.
     o: {sceneId, replace: layer, at: {x, y} (output fractions), onDone(mediaId)} */
  SL.pickImage = function (anchor, o) {
    o = o || {};
    var S = Studio(), ui = S.ui, st = S.state, id = o.sceneId;
    if (!st || !id) return;
    var dis = SL.editReason(st, id);
    if (dis) { ui.toast(dis, { kind: 'warn' }); return; }
    var choose = function (mid) {
      if (o.replace) SL.patch(id, o.replace.id, { mediaId: mid }, 'Replace the image of ' + SL.label(o.replace));
      else SL.add(id, SL.imageLayer(S.state, mid, o.at), 'Add an image to the scene');
      if (o.onDone) o.onDone(mid);
    };
    var imgs = st.content.media.filter(function (m) { return m.kind === 'image'; }), pop = null;
    var tiles = imgs.map(function (m) {
      var t = ui.el('button', 'sg-sxp-tile' + (o.replace && o.replace.mediaId === m.id ? ' is-selected' : ''), { type: 'button', title: (m.name || 'Image') + (m.w && m.h ? ' · ' + m.w + ' × ' + m.h + ' px' : '') },
        [ui.el('img', '', { src: S.mediaUrl(m.id, true) || '', alt: '', loading: 'lazy' }), ui.el('span', '', { text: m.name || 'Image' })]);
      t.addEventListener('click', function () { if (pop) pop.close(); choose(m.id); });
      return t;
    });
    var imp = ui.button({ label: 'Import an image…', small: true, onClick: function () { if (pop) pop.close(); SL.importImage(anchor && anchor.ownerDocument, choose); } });
    pop = ui.popover(anchor, [
      ui.el('div', 'sg-sxp-head', { text: o.replace ? 'Replace the image' : 'Add an image to this scene' }),
      imgs.length ? ui.el('div', 'sg-sxp-grid', { role: 'listbox', 'aria-label': 'Images in this project' }, tiles)
        : ui.el('div', 'sg-sxp-none', { text: 'No images in this project yet. Import one, or drop an image file on the Preview.' }),
      ui.el('div', 'sg-sxp-foot', null, [imp])
    ], { width: 312, className: 'sg-sxp', label: o.replace ? 'Replace the image' : 'Add an image', role: 'group' });
  };

  /* ---------------------------------------------------------------- geometry (output pixels) */
  function rad(d) { return d * Math.PI / 180; }
  function rot(p, c, a) {
    var s = Math.sin(a), k = Math.cos(a), dx = p.x - c.x, dy = p.y - c.y;
    return { x: c.x + dx * k - dy * s, y: c.y + dx * s + dy * k };
  }
  function toPx(l, W, H) { return { x: l.x * W, y: l.y * H, w: l.w * W, h: l.h * H, rot: +l.rot || 0 }; }
  function centre(r) { return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
  function bounds(r) {
    var c = centre(r), a = rad(r.rot);
    var pts = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(function (q) { return rot({ x: q[0], y: q[1] }, c, a); });
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    return { x0: Math.min.apply(null, xs), y0: Math.min.apply(null, ys), x1: Math.max.apply(null, xs), y1: Math.max.apply(null, ys) };
  }
  function hits(r, p, tol) {
    var q = rot(p, centre(r), -rad(r.rot));
    return q.x >= r.x - tol && q.x <= r.x + r.w + tol && q.y >= r.y - tol && q.y <= r.y + r.h + tol;
  }
  var HS = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
  // Resize about the opposite handle (or the centre), in the layer's own rotated frame.
  function resized(o, hk, p, keep, fromCentre) {
    var sx = HS[hk][0], sy = HS[hk][1], a = rad(o.rot), c = centre(o);
    var q = rot(p, c, -a), lx = q.x - c.x, ly = q.y - c.y, hw = o.w / 2, hh = o.h / 2;
    var ax = fromCentre ? 0 : -sx * hw, ay = fromCentre ? 0 : -sy * hh, w = o.w, h = o.h;
    if (sx) w = fromCentre ? 2 * Math.abs(lx) : sx * (lx - ax);
    if (sy) h = fromCentre ? 2 * Math.abs(ly) : sy * (ly - ay);
    w = Math.max(MIN_PX, w); h = Math.max(MIN_PX, h);
    if (keep && o.w > 0 && o.h > 0) {
      var ratio = o.w / o.h;
      if (sx && sy) { if (w / o.w > h / o.h) h = w / ratio; else w = h * ratio; }
      else if (sx) h = w / ratio;
      else w = h * ratio;
    }
    var ncx = fromCentre ? 0 : (sx ? ax + sx * w / 2 : 0), ncy = fromCentre ? 0 : (sy ? ay + sy * h / 2 : 0);
    var nc = rot({ x: c.x + ncx, y: c.y + ncy }, c, a);
    return { x: nc.x - w / 2, y: nc.y - h / 2, w: w, h: h, rot: o.rot };
  }
  function norm360(d) { d = d % 360; return d < 0 ? d + 360 : d; }
  function r5(v) { return Math.round(v * 100000) / 100000; }

  /* ---------------------------------------------------------------- the editor */
  function el(doc, tag, cls, attrs) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (attrs) Object.keys(attrs).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); });
    return e;
  }

  function SceneEditor(o) {
    this.o = o;
    this.host = o.host;
    this.doc = this.host.ownerDocument;
    this.box = { left: 0, top: 0, width: 0, height: 0 };
    this.drag = null;        // the gesture in progress
    this.draft = null;       // the scene as the Preview shows it while editing
    this.waitRev = 0;        // a committed draft stays until the record reaches this revision
    this.nudgeTimer = 0;
    this.hover = null;
    this.textEd = null;
    this.disposed = false;
    this.build();
    var self = this;
    this.offSel = SS.sceneSelection.on(function () { self.render(); });
    this.onState = function () { self.sync(); };
    var S = Studio();
    if (S && S.on) S.on('state', this.onState);
  }
  SceneEditor.prototype.build = function () {
    var d = this.doc, h = this.host;
    h.classList.add('sg-sx');
    h.setAttribute('tabindex', '0');
    h.setAttribute('role', 'application');
    h.setAttribute('aria-label', 'Scene layers on the Preview. Click a layer to select it, drag to move it.');
    this.hov = el(d, 'div', 'sg-sx-hover', { 'aria-hidden': 'true' });
    this.sel = el(d, 'div', 'sg-sx-sel', { 'aria-hidden': 'true' });
    Object.keys(HS).forEach(function (k) { this.sel.appendChild(el(d, 'i', 'sg-sx-h sg-sx-h-' + k, { 'data-h': k })); }, this);
    this.rotH = el(d, 'i', 'sg-sx-rot', { 'data-h': 'rot', title: 'Rotate (Shift: 15° steps)' });
    this.sel.appendChild(this.rotH);
    this.tag = el(d, 'span', 'sg-sx-tag');
    this.guides = el(d, 'div', 'sg-sx-guides', { 'aria-hidden': 'true' });
    this.empties = el(d, 'div', 'sg-sx-empties', { 'aria-hidden': 'true' });
    h.append(this.empties, this.hov, this.sel, this.tag, this.guides);
    var self = this;
    this.onDown = function (e) { self.down(e); };
    this.onMove = function (e) { self.move(e); };
    this.onUp = function (e) { self.up(e, false); };
    this.onCancel = function (e) { self.up(e, true); };
    this.onLeave = function () { self.setHover(null); };
    this.onKey = function (e) { self.key(e); };
    this.onDbl = function (e) { self.dbl(e); };
    h.addEventListener('pointerdown', this.onDown);
    h.addEventListener('pointermove', this.onMove);
    h.addEventListener('pointerup', this.onUp);
    h.addEventListener('pointercancel', this.onCancel);
    h.addEventListener('pointerleave', this.onLeave);
    h.addEventListener('keydown', this.onKey);
    h.addEventListener('dblclick', this.onDbl);
  };

  SceneEditor.prototype.state = function () { var S = Studio(); return S ? S.state : null; };
  SceneEditor.prototype.scene = function () { var st = this.state(), id = this.o.sceneId(); return st && id ? M.scene(st, id) : null; };
  SceneEditor.prototype.view = function () { var sc = this.scene(); return this.draft && sc && this.draft.id === sc.id ? this.draft : sc; };
  SceneEditor.prototype.out = function () { var st = this.state(), o = st && st.settings.output; return o ? { W: o.w, H: o.h } : { W: 1920, H: 1080 }; };
  SceneEditor.prototype.k = function () { var O = this.out(); return this.box.width > 0 ? this.box.width / O.W : 1; };   // screen px per output px
  SceneEditor.prototype.toOut = function (e) {
    var r = this.host.getBoundingClientRect(), O = this.out();
    return { x: (e.clientX - r.left) * O.W / Math.max(1, r.width), y: (e.clientY - r.top) * O.H / Math.max(1, r.height) };
  };
  SceneEditor.prototype.selected = function () {
    var sel = SS.sceneSelection.get(), sc = this.view();
    if (!sc || sel.scene !== sc.id || !sel.layer) return null;
    var i = layerIdx(sc, sel.layer);
    return i >= 0 ? sc.layers[i] : null;
  };
  // Topmost first: layers in front of the scene's content (top down), then the ones behind it.
  SceneEditor.prototype.stack = function (sc) {
    var list = layersOf(sc).filter(function (l) { return l && !l.hidden; });
    var front = list.filter(function (l) { return !l.under; }).reverse(), back = list.filter(function (l) { return l.under; }).reverse();
    return front.concat(back);
  };
  SceneEditor.prototype.hitTest = function (p, below) {
    var sc = this.view(); if (!sc) return null;
    var O = this.out(), tol = 3 / this.k(), list = this.stack(sc), found = [];
    list.forEach(function (l) { if (hits(toPx(l, O.W, O.H), p, l.type === 'shape' && l.shape === 'line' ? 8 / this.k() : tol)) found.push(l); }, this);
    if (!found.length) return null;
    if (below) { var i = found.findIndex(function (l) { return l.id === below.id; }); if (i >= 0) return found[(i + 1) % found.length]; }
    return found[0];
  };

  SceneEditor.prototype.place = function (box) {
    this.box = { left: box.left, top: box.top, width: box.width, height: box.height };
    Object.assign(this.host.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
    this.render();
  };

  SceneEditor.prototype.sync = function () {
    if (this.disposed) return;
    var S = Studio();
    // A committed draft gives way once the record carries it (or the commit failed and waitRev was cleared).
    if (this.draft && !this.drag && !this.nudgeTimer && (!this.waitRev || (S && S.rev >= this.waitRev))) this.endDraft();
    var sel = SS.sceneSelection.get(), sc = this.scene();
    if (sel.layer && (!sc || sel.scene !== sc.id || layerIdx(sc, sel.layer) < 0)) {
      // the selected layer left (other scene in Preview, removed elsewhere): keep the selection only while it exists
      if (!sc || sel.scene !== sc.id) { /* another scene: the Inspector may still be editing it */ }
      else SS.sceneSelection.set(sc.id, null, 'sync');
    }
    this.render();
  };

  SceneEditor.prototype.setDraft = function (scene) { this.draft = scene; this.o.preview(scene); };
  SceneEditor.prototype.endDraft = function () { this.draft = null; this.waitRev = 0; this.o.preview(null); };
  SceneEditor.prototype.draftWith = function (id, layer) {
    var sc = this.scene(); if (!sc) return null;
    var d = Object.assign({}, this.draft && this.draft.id === sc.id ? this.draft : sc);
    d.layers = layersOf(d).map(function (l) { return l.id === id ? layer : l; });
    return d;
  };

  /* ---- drawing the overlay ---- */
  SceneEditor.prototype.render = function () {
    if (this.disposed) return;
    var sc = this.view(), O = this.out(), k = this.k(), L = this.selected();
    var S = Studio(), lock = sc && S ? SL.lockReason(S.state, sc.id) : null;
    this.host.classList.toggle('has-scene', !!sc);
    // image layers still waiting for a picture show a dashed box, so they can be found and filled
    var empties = sc ? layersOf(sc).filter(function (l) { return l && !l.hidden && l.type === 'image' && (!l.mediaId || !M.media(this.state(), l.mediaId)); }, this) : [];
    this.empties.replaceChildren.apply(this.empties, empties.map(function (l) {
      var b = el(this.doc, 'div', 'sg-sx-empty');
      this.boxStyle(b, toPx(l, O.W, O.H), k);
      b.appendChild(el(this.doc, 'span', '', { text: l.mediaId ? 'Image missing' : 'Choose an image' }));
      return b;
    }, this));
    var hv = this.hover && sc && (!L || this.hover.id !== L.id) ? (layersOf(sc).find(function (l) { return l.id === this.hover.id; }, this) || null) : null;
    this.hov.hidden = !hv;
    if (hv) this.boxStyle(this.hov, toPx(hv, O.W, O.H), k);
    this.sel.hidden = !L || !!L.hidden;
    this.tag.hidden = this.sel.hidden;
    if (!L || L.hidden) return;
    var r = toPx(L, O.W, O.H);
    this.boxStyle(this.sel, r, k);
    var isLine = L.type === 'shape' && L.shape === 'line';
    this.sel.classList.toggle('is-locked', !!L.locked || !!lock);
    this.sel.classList.toggle('is-line', isLine);
    this.sel.classList.toggle('is-small', r.w * k < 34 || r.h * k < 34);
    var b = bounds(r);
    var d = this.drag;
    var txt = SL.label(L) + (L.locked ? ' · locked' : lock ? ' · on air' : '');
    if (d && d.kind === 'rotate') txt = Math.round(norm360(r.rot)) + '°';
    else if (d && d.kind === 'resize') txt = Math.round(r.w) + ' × ' + Math.round(r.h);
    else if (d && d.kind === 'move') txt = 'X ' + Math.round(r.x) + '  Y ' + Math.round(r.y);
    this.tag.textContent = txt;
    var tagTop = b.y0 * k - 26;
    this.tag.style.left = Math.max(0, Math.min(this.box.width - 40, b.x0 * k)) + 'px';
    this.tag.style.top = (tagTop < 2 ? Math.min(this.box.height - 22, b.y1 * k + 6) : tagTop) + 'px';
  };
  SceneEditor.prototype.boxStyle = function (node, r, k) {
    node.style.left = (r.x * k) + 'px'; node.style.top = (r.y * k) + 'px';
    node.style.width = Math.max(1, r.w * k) + 'px'; node.style.height = Math.max(1, r.h * k) + 'px';
    node.style.transform = r.rot ? 'rotate(' + r.rot + 'deg)' : '';
  };
  SceneEditor.prototype.showGuides = function (gs) {
    var k = this.k(), d = this.doc;
    this.guides.replaceChildren.apply(this.guides, (gs || []).map(function (g) {
      var n = el(d, 'i', 'sg-sx-guide is-' + g.axis);
      if (g.axis === 'x') n.style.left = Math.round(g.at * k) + 'px'; else n.style.top = Math.round(g.at * k) + 'px';
      return n;
    }));
  };
  SceneEditor.prototype.setHover = function (l) {
    var id = l ? l.id : null;
    if ((this.hover && this.hover.id) === id) return;
    this.hover = l ? { id: id } : null;
    this.host.style.cursor = l ? (l.locked ? 'not-allowed' : 'move') : '';
    this.render();
  };

  /* ---- snapping ---- */
  SceneEditor.prototype.lines = function (skipId) {
    var sc = this.view(), O = this.out(), look = (sc && sc.look) || {};
    var s = +look.safe > 0 ? +look.safe : ACTION_SAFE;
    var xs = [0, O.W / 2, O.W, O.W * s, O.W * (1 - s)], ys = [0, O.H / 2, O.H, O.H * s, O.H * (1 - s)];
    layersOf(sc).forEach(function (l) {
      if (!l || l.hidden || l.id === skipId) return;
      var b = bounds(toPx(l, O.W, O.H));
      xs.push(b.x0, (b.x0 + b.x1) / 2, b.x1); ys.push(b.y0, (b.y0 + b.y1) / 2, b.y1);
    });
    return { xs: xs, ys: ys };
  };
  function bestSnap(anchors, lines, tol) {
    var best = null;
    anchors.forEach(function (a) { lines.forEach(function (l) { var d = l - a; if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d: d, at: l }; }); });
    return best;
  }

  /* ---- pointer ---- */
  SceneEditor.prototype.down = function (e) {
    if (this.disposed || e.button !== 0 || this.textEd) return;
    var sc = this.scene();
    if (!sc) return;
    try { this.host.focus({ preventScroll: true }); } catch (err) { /* focus is a nicety */ }
    var p = this.toOut(e), cur = this.selected(), handle = e.target.closest && e.target.closest('[data-h]');
    var S = Studio(), lock = SL.lockReason(S.state, sc.id);
    if (handle && cur && !this.sel.hidden) {
      e.preventDefault(); e.stopPropagation();
      if (cur.locked) { this.o.toast(SL.label(cur) + ' is locked. Unlock it in Sources to change it.', { kind: 'warn' }); return; }
      if (lock) { this.o.toast(lock, { kind: 'warn' }); return; }
      this.begin(e, handle.getAttribute('data-h') === 'rot' ? 'rotate' : 'resize', cur, p, handle.getAttribute('data-h'));
      return;
    }
    var l = this.hitTest(p, e.altKey ? cur : null);
    if (!l) { SS.sceneSelection.set(sc.id, null, 'preview'); return; }     // empty: a double-click still takes the scene
    e.preventDefault(); e.stopPropagation();
    SS.sceneSelection.set(sc.id, l.id, 'preview');
    if (l.locked) return;
    if (lock) { this.lockedHint = lock; return; }
    this.begin(e, 'move', l, p, null);
  };
  SceneEditor.prototype.begin = function (e, kind, l, p, hk) {
    var O = this.out();
    if (this.nudgeTimer) this.flushNudge();
    this.drag = { kind: kind, id: l.id, hk: hk, p0: p, orig: U.clone(l), o: toPx(l, O.W, O.H), moved: false, pointer: e.pointerId, axis: null };
    try { this.host.setPointerCapture(e.pointerId); } catch (err) { /* capture is a nicety */ }
    this.host.classList.add('is-dragging');
  };
  SceneEditor.prototype.move = function (e) {
    var d = this.drag;
    if (!d) {
      if (this.textEd || e.buttons) return;
      this.setHover(this.hitTest(this.toOut(e)));
      return;
    }
    if (e.pointerId !== d.pointer) return;
    var p = this.toOut(e), k = this.k(), O = this.out();
    if (!d.moved && Math.hypot((p.x - d.p0.x) * k, (p.y - d.p0.y) * k) < DRAG_PX) return;
    if (!d.moved && this.lockedHint) { this.o.toast(this.lockedHint, { kind: 'warn' }); this.lockedHint = null; this.cancel(); return; }
    d.moved = true;
    var r, guides = [], tol = SNAP_PX / k, snap = !e.ctrlKey && !e.metaKey;
    if (d.kind === 'move') {
      var dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      if (e.shiftKey) { if (!d.axis) d.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'; if (d.axis === 'x') dy = 0; else dx = 0; } else d.axis = null;
      r = { x: d.o.x + dx, y: d.o.y + dy, w: d.o.w, h: d.o.h, rot: d.o.rot };
      if (snap) {
        var b = bounds(r), lines = this.lines(d.id);
        var sx = d.axis === 'y' ? null : bestSnap([b.x0, (b.x0 + b.x1) / 2, b.x1], lines.xs, tol);
        var sy = d.axis === 'x' ? null : bestSnap([b.y0, (b.y0 + b.y1) / 2, b.y1], lines.ys, tol);
        if (sx) { r.x += sx.d; guides.push({ axis: 'x', at: sx.at }); }
        if (sy) { r.y += sy.d; guides.push({ axis: 'y', at: sy.at }); }
      }
    } else if (d.kind === 'resize') {
      var img = d.orig.type === 'image', corner = d.hk.length === 2;
      var keep = img ? !e.shiftKey : (e.shiftKey && corner);
      r = resized(d.o, d.hk, p, keep, e.altKey);
      if (snap && !keep && !r.rot && !e.altKey) {
        var ln = this.lines(d.id), sxk = HS[d.hk][0], syk = HS[d.hk][1];
        if (sxk) { var ex = sxk > 0 ? r.x + r.w : r.x, gx = bestSnap([ex], ln.xs, tol); if (gx) { if (sxk > 0) r.w += gx.d; else { r.x += gx.d; r.w -= gx.d; } guides.push({ axis: 'x', at: gx.at }); } }
        if (syk) { var ey = syk > 0 ? r.y + r.h : r.y, gy = bestSnap([ey], ln.ys, tol); if (gy) { if (syk > 0) r.h += gy.d; else { r.y += gy.d; r.h -= gy.d; } guides.push({ axis: 'y', at: gy.at }); } }
        r.w = Math.max(MIN_PX, r.w); r.h = Math.max(MIN_PX, r.h);
      }
    } else {
      var c = centre(d.o), ang = Math.atan2(p.y - c.y, p.x - c.x) * 180 / Math.PI + 90;
      if (e.shiftKey) ang = Math.round(ang / 15) * 15;
      else { var nearest = Math.round(ang / 90) * 90; if (Math.abs(ang - nearest) < 4) ang = nearest; }
      r = { x: d.o.x, y: d.o.y, w: d.o.w, h: d.o.h, rot: Math.round(norm360(ang) * 10) / 10 };
    }
    var next = Object.assign({}, d.orig, { x: r5(r.x / O.W), y: r5(r.y / O.H), w: r5(r.w / O.W), h: r5(r.h / O.H), rot: r.rot });
    d.next = next;
    this.setDraft(this.draftWith(d.id, next));
    this.showGuides(guides);
    this.render();
  };
  SceneEditor.prototype.up = function (e, cancelled) {
    var d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    try { this.host.releasePointerCapture(e.pointerId); } catch (err) { /* released */ }
    this.lockedHint = null;
    if (cancelled || !d.moved || !d.next) { this.cancel(); return; }
    this.drag = null;
    this.host.classList.remove('is-dragging');
    this.showGuides(null);
    var n = d.next, label = { move: 'Move ', resize: 'Resize ', rotate: 'Rotate ' }[d.kind] + SL.label(n);
    this.commitPatch(d.id, { x: n.x, y: n.y, w: n.w, h: n.h, rot: n.rot }, label);
  };
  SceneEditor.prototype.cancel = function () {
    this.drag = null;
    this.host.classList.remove('is-dragging');
    this.showGuides(null);
    if (!this.nudgeTimer) this.endDraft();
    this.render();
  };
  SceneEditor.prototype.commitPatch = function (layerId, patch, label) {
    var sc = this.scene(), self = this;
    if (!sc) { this.endDraft(); return; }
    this.waitRev = Number.MAX_SAFE_INTEGER;          // hold the draft until the commit answers
    SL.patch(sc.id, layerId, patch, label).then(function (r) {
      if (r && r.ok) self.waitRev = r.rev || 0; else self.waitRev = 0;
      self.sync();
    }, function () { self.waitRev = 0; self.sync(); });
  };

  /* ---- keyboard ---- */
  SceneEditor.prototype.key = function (e) {
    if (this.textEd || e.isComposing) return;
    var sc = this.scene(), L = this.selected();
    if (e.key === 'Escape') {
      if (this.drag) { e.preventDefault(); e.stopPropagation(); this.cancel(); return; }
      if (L) { e.preventDefault(); e.stopPropagation(); SS.sceneSelection.set(sc && sc.id, null, 'preview'); }
      return;
    }
    if (!sc || !L) return;
    var mod = e.ctrlKey || e.metaKey, handled = true, S = Studio(), lock = SL.lockReason(S.state, sc.id);
    var arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    var editing = !(e.key in arrows && mod);
    if (editing && lock && (e.key in arrows || e.key === 'Delete' || e.key === 'Backspace' || (mod && /^[d\[\]]$/i.test(e.key)))) {
      e.preventDefault(); e.stopPropagation(); this.o.toast(lock, { kind: 'warn' }); return;
    }
    if (e.key in arrows && !mod) {
      if (L.locked) { this.o.toast(SL.label(L) + ' is locked.', { kind: 'warn' }); e.preventDefault(); return; }
      this.nudge(L, arrows[e.key][0] * (e.shiftKey ? 10 : 1), arrows[e.key][1] * (e.shiftKey ? 10 : 1));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (L.locked) { this.o.toast(SL.label(L) + ' is locked. Unlock it in Sources to remove it.', { kind: 'warn' }); }
      else SL.remove(sc.id, L.id);
    } else if (mod && (e.key === 'd' || e.key === 'D')) SL.duplicate(sc.id, L.id);
    else if (mod && (e.key === ']' || e.code === 'BracketRight')) SL.order(sc.id, L.id, e.shiftKey ? 'top' : 1);
    else if (mod && (e.key === '[' || e.code === 'BracketLeft')) SL.order(sc.id, L.id, e.shiftKey ? 'bottom' : -1);
    else if (e.key === 'Enter' && L.type === 'text' && !L.locked) this.editText(L);
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };
  SceneEditor.prototype.nudge = function (L, dx, dy) {
    var O = this.out(), base = this.draft && this.draft.id === (this.scene() || {}).id ? (layersOf(this.draft).find(function (l) { return l.id === L.id; }) || L) : L;
    var next = Object.assign({}, base, { x: r5(base.x + dx / O.W), y: r5(base.y + dy / O.H) });
    this.nudging = { id: L.id, next: next };
    this.setDraft(this.draftWith(L.id, next));
    this.render();
    var self = this;
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(function () { self.flushNudge(); }, NUDGE_COMMIT_MS);
  };
  SceneEditor.prototype.flushNudge = function () {
    clearTimeout(this.nudgeTimer); this.nudgeTimer = 0;
    var n = this.nudging; this.nudging = null;
    if (n) this.commitPatch(n.id, { x: n.next.x, y: n.next.y }, 'Nudge ' + SL.label(n.next));
  };

  /* ---- text ---- */
  SceneEditor.prototype.dbl = function (e) {
    var l = this.hitTest(this.toOut(e));
    if (!l) return;                          // empty space: the Preview's double-click takes the scene, as before
    e.preventDefault(); e.stopPropagation();
    if (l.type === 'text' && !l.locked) this.editText(l);
    else if (l.type === 'image' && this.o.onReplace) this.o.onReplace(l);
  };
  SceneEditor.prototype.editText = function (L) {
    var sc = this.scene(); if (!sc || this.textEd) return;
    var lock = SL.lockReason(Studio().state, sc.id);
    if (lock) { this.o.toast(lock, { kind: 'warn' }); return; }
    var O = this.out(), k = this.k(), r = toPx(L, O.W, O.H), unit = Math.min(O.W, O.H);
    var ta = el(this.doc, 'textarea', 'sg-sx-text', { 'aria-label': 'Text of ' + SL.label(L), spellcheck: 'true' });
    ta.value = L.text || '';
    Object.assign(ta.style, { left: (r.x * k) + 'px', top: (r.y * k) + 'px', width: Math.max(80, r.w * k) + 'px', height: Math.max(36, r.h * k) + 'px',
      fontSize: Math.max(11, (L.size || 0.05) * unit * k) + 'px', textAlign: L.align || 'center', color: L.color || '#fff',
      transform: r.rot ? 'rotate(' + r.rot + 'deg)' : '' });
    this.host.appendChild(ta);
    this.textEd = ta;
    var self = this, done = false;
    var finish = function (save) {
      if (done) return; done = true;
      var v = ta.value;
      ta.remove(); self.textEd = null;
      try { self.host.focus({ preventScroll: true }); } catch (err) { /* fine */ }
      if (save && v !== (L.text || '')) self.commitPatch(L.id, { text: v }, 'Change the text of ' + SL.label(L));
    };
    ta.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); finish(true); }
    });
    ta.addEventListener('blur', function () { finish(true); });
    ta.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
    setTimeout(function () { ta.focus(); ta.select(); }, 0);
  };

  SceneEditor.prototype.dispose = function () {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.nudgeTimer);
    if (this.nudging) this.flushNudge();
    var h = this.host, S = Studio();
    if (S && S.off) S.off('state', this.onState);
    if (this.offSel) this.offSel();
    h.removeEventListener('pointerdown', this.onDown);
    h.removeEventListener('pointermove', this.onMove);
    h.removeEventListener('pointerup', this.onUp);
    h.removeEventListener('pointercancel', this.onCancel);
    h.removeEventListener('pointerleave', this.onLeave);
    h.removeEventListener('keydown', this.onKey);
    h.removeEventListener('dblclick', this.onDbl);
    if (this.textEd) this.textEd.remove();
    h.replaceChildren();
    if (this.draft) this.endDraft();
  };

  SS.SceneEditor = SceneEditor;
  // For tests: the pure geometry.
  SS.SceneEditor.geometry = { resized: resized, bounds: bounds, hits: hits, toPx: toPx };
})(window);
