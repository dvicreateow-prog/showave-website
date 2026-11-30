/* SHOWAVE Sign: the document canvas (module "canvas", region "document", class prefix sg-cv-).

   The printable page at its true proportions on a light-table stage: zoom (fit, 5-1600 %, Ctrl+wheel, keys) and pan
   (Space-drag, middle-drag, Hand, wheel), mm rulers with guides, the print margin and the signature safe margin, and
   the page rendered by the engine (SS.compose.renderPage + drawAutographs: confirmed ink, certificate field lines,
   placeholders) plus the running session ink, at the device pixel ratio, re-rendered only when something changed.

   Layers and signature fields are selected, moved, resized and nudged with a thin accent frame, eight handles, a name
   chip, a live mm readout, smart snapping guides (page, margins, guides, other objects, equal spacing) and a floating
   mini toolbar (Sign here, Send to tablet, Duplicate, Align, Remove). Text is edited in place with the engine's own
   metrics; images have a crop mode; library media can be dropped on the page.

   Rendering layers (DESIGN §8.2), bottom to top inside the stage:
     paper   a box with the page colour and --sg-page-shadow
     base    the page and autographs for the visible region (zoom x dpr, capped at the print pixels and 8192 px)
     float   the dragged objects only, so a drag never re-renders the page per frame (moves translate the bitmap)
     above   layers above a dragged layer, the frame and the autographs (keeps the true stacking during a drag)
     ink     the running signing session (store.liveStrokes + session.strokes)
     overlay frames, handles, guides, margins, snap lines, marquee and crop ghost, drawn in device pixels
   then DOM chrome: badges, name chip, readout pill, spacing pills and the mini toolbar.

   Contract: STUDIO-API.md. The engine (openlive-signing-engine.js) is never edited. Additions the core does not
   provide yet are marked "CORE GAP" below. */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;
  const SS = window.ShowaveSigning, U = SS.util, M = SS.model, C = SS.compose, OPS = SS.ops;

  /* ================================================================ constants */
  const ZOOM_STEPS = [5, 10, 25, 33, 50, 67, 100, 150, 200, 300, 400, 800, 1600];
  const ZMIN = 0.05, ZMAX = 16, AIR = 32, SNAP = 6, NUDGE_IDLE = 400, SHARP_MS = 120, OVERSHOOT = 8;
  const ASPECT_MIN = 1.5, ASPECT_MAX = 8;
  const F = { BASE: 1, INK: 2, OVER: 4, CHROME: 8, RULER: 16, BAR: 32, ALL: 63 };
  const ALL8 = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'], CORNERS = ['nw', 'ne', 'se', 'sw'];
  const CURSOR = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
  const TOKENS = [['title', 'Title'], ['subtitle', 'Subtitle'], ['org', 'Organisation'], ['venue', 'Venue'], ['date', 'Date'], ['signed', 'Signed so far'], ['total', 'Signatories']];
  const RULER_STEPS = {
    mm: { per: 1, steps: [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000] },
    in: { per: 25.4, steps: [0.125, 0.25, 0.5, 1, 2, 5, 10, 20, 50] },
    px: { per: 0, steps: [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] }
  };
  const TOOL_CURSOR = { select: 'default', hand: 'grab', text: 'text', field: 'crosshair', rect: 'crosshair', ellipse: 'crosshair', line: 'crosshair' };

  /* ================================================================ module state */
  let mod = null, ui = null, units = null;
  const dom = {};
  const V = { zoom: 1, px: 0, py: 0, fit: 'fit', W: 0, H: 0, dpr: 1, sized: false };
  let st = null, pageId = null, theme = null;
  let rulerUnit = 'mm', pointer = null, pointerIn = false;
  let hover = null, hoverGuide = null, hoverHandle = null;
  let gesture = null, moveOff = null, spaceDown = false, altDown = false;
  let kbdHintN = 0, tabLeaves = false;     // tabLeaves: Esc cleared the selection, so the next Tab leaves the canvas
  const overrides = new Map();          // 'f:<id>' -> {marker, tag} | 'l:<id>' -> {props, tag}
  let tagN = 0;
  let nudge = null, editing = null, crop = null, regionMode = null, pad = null, padResumed = null;
  // The unlock of a signed field and the last device used are shared through the core (Studio.isSignedUnlocked,
  // Studio.lastDevice), so the Inspector and Up next follow the same state.
  const unlockedSigned = { has: id => !!(Studio.isSignedUnlocked && Studio.isSignedUnlocked(id)) };
  let clipboard = null;
  let feedback = null, readout = null, readoutUntil = 0, clampFlashUntil = 0, shakeAt = 0, measure = null;
  const mt = { key: '', el: null, hideTimer: 0, hidden: false };
  const assets = Object.create(null);
  let assetsFailed = Object.create(null), assetsBusy = false;
  let pending = 0, raf = 0, sharpTimer = 0, animTimer = 0;
  let mctxCache = null, ro = null;
  const textCache = new WeakMap();
  const winOffs = [];

  /* ================================================================ small helpers */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => Date.now();
  const D = () => (dom.root && dom.root.ownerDocument) || document;
  const Win = () => D().defaultView || window;
  function h(tag, cls, attrs, children) { return ui.el(tag, cls, attrs, children, D()); }
  function icon(name) { return ui.icon(name, D()); }
  function pageObj() { return st && pageId ? M.page(st, pageId) : null; }
  function pIndex() { return st && pageId ? M.pageIndex(st, pageId) : -1; }
  function mmPx() { return units.CSS_PX_PER_MM * V.zoom; }
  function pageRect() { const d = st.doc, k = mmPx(); return { x: V.px, y: V.py, w: d.w * k, h: d.h * k }; }
  function inside(p, r) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
  function hits(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
  function grow(r, dx, dy) { dy = dy == null ? dx : dy; return { x: r.x - dx, y: r.y - dy, w: r.w + 2 * dx, h: r.h + 2 * dy }; }
  function shifted(r, dx, dy) { return { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h }; }
  function unionOf(list) {
    if (!list.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(r => { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function rectFrom(a, b) { return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; }
  function keyOf(it) { return (it.kind === 'field' ? 'f:' : 'l:') + it.id; }
  function num(id) { return String(M.number(st, id)).padStart(2, '0'); }
  function fmtMm(v) { return units.fmtMm(v); }
  function toMm(px) { return px / mmPx(); }
  function mctx() { if (!mctxCache) mctxCache = document.createElement('canvas').getContext('2d'); return mctxCache; }
  function marginMm() { const m = st && st.doc && st.doc.margin; return m == null || isNaN(+m) ? 10 : Math.max(0, +m); }
  function guidesMm() { const g = st && st.doc && st.doc.guides; return { x: g && Array.isArray(g.x) ? g.x.filter(v => isFinite(v)) : [], y: g && Array.isArray(g.y) ? g.y.filter(v => isFinite(v)) : [] }; }
  function newTag() { return 't' + (++tagN); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function paperLight() { const p = pageObj(); return U.luminance(p && /^#/.test(p.bg || '') ? p.bg : '#FFFFFF') >= 0.5; }
  function haloColour() { return paperLight() ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.45)'; }
  function touchy(e) { return e && e.pointerType && e.pointerType !== 'mouse'; }

  /* ================================================================ items (fields and layers on the current page) */
  function fieldItem(id) {
    const s = st && st.signers[id];
    if (!s || !s.marker || s.marker.page !== pageId) return null;
    const ov = overrides.get('f:' + id);
    let marker = ov && ov.marker ? ov.marker : s.marker;
    if (moveOff && moveOff.keys.has('f:' + id)) marker = Object.assign({}, marker, { cx: marker.cx + moveOff.dx, cy: marker.cy + moveOff.dy });
    const signed = !!s.signature, status = M.status(st, s);
    return { kind: 'field', id, s, marker, signed, status, aspect: signed && s.signature.aspect ? s.signature.aspect : marker.aspect,
      lockedSigned: signed && !unlockedSigned.has(id) };
  }
  function layerItem(id) {
    const page = pageObj();
    if (!page) return null;
    const li = page.layers.findIndex(l => l.id === id);
    if (li < 0) return null;
    const ov = overrides.get('l:' + id);
    let layer = ov ? Object.assign({}, page.layers[li], ov.props) : page.layers[li];
    if (moveOff && moveOff.keys.has('l:' + id)) layer = Object.assign({}, layer, { x: layer.x + moveOff.dx, y: layer.y + moveOff.dy });
    return { kind: 'layer', id, layer, li };
  }
  function itemOf(kind, id) { return kind === 'field' ? fieldItem(id) : kind === 'layer' ? layerItem(id) : null; }
  function fieldsHere() { return st && pageId ? M.onPage(st, pageId).map(s => fieldItem(s.id)).filter(Boolean) : []; }
  function layersHere() { const p = pageObj(); return p ? p.layers.map(l => layerItem(l.id)).filter(Boolean) : []; }
  function allItems() { return layersHere().filter(it => !it.layer.hidden).concat(fieldsHere()); }
  function selItems() {
    const sel = Studio.selection;
    if (!st || (sel.kind !== 'field' && sel.kind !== 'layer')) return [];
    return sel.ids.map(id => itemOf(sel.kind, id)).filter(Boolean);
  }
  function textBox(l, P) {
    let c = textCache.get(l);
    if (!c || Math.abs(c.pw - P.w) > 0.01 || Math.abs(c.ph - P.h) > 0.01) {
      const g = mctx();
      g.save();
      const L = C.textLayout(g, st, l, { x: 0, y: 0, w: P.w, h: P.h });
      g.restore();
      c = { pw: P.w, ph: P.h, b: L.box };
      textCache.set(l, c);
    }
    return { x: P.x + c.b.x, y: P.y + c.b.y, w: c.b.w, h: c.b.h };
  }
  function boxOf(it, P) {
    P = P || pageRect();
    if (it.kind === 'field') return C.boxRect(it.marker, P, it.aspect);
    const l = it.layer;
    if (l.type === 'text') return textBox(l, P);
    return C.layerRect(l, P);
  }
  function normBox(it) {
    const P = pageRect(), b = boxOf(it, P);
    return { x: (b.x - P.x) / P.w, y: (b.y - P.y) / P.h, w: b.w / P.w, h: b.h / P.h };
  }
  /* Fields always go through C.clampMarker; a signed field is clamped with its signature's proportion. */
  function clampField(it, m) {
    const pa = M.docAspect(st);
    if (it.signed && it.aspect) { const keep = m.aspect; const c = C.clampMarker(Object.assign({}, m, { aspect: it.aspect }), pa); c.aspect = keep; return c; }
    return C.clampMarker(Object.assign({}, m), pa);
  }
  function safeRect(P) { const g = SS.MARGIN; return { x: P.x + g * P.w, y: P.y + g * P.h, w: P.w * (1 - 2 * g), h: P.h * (1 - 2 * g) }; }

  /* ================================================================ permissions */
  function lockText() {
    const r = Studio.lockReason([OPS.set(['content', 'pages', pIndex(), 'name'], (pageObj() || {}).name || '')]);
    return r || ('Page ' + (pIndex() + 1) + ' is on air. Unlock it to edit.');
  }
  function editReason() {
    const ce = Studio.canEdit();
    if (ce !== true) return ce;
    if (Studio.isLocked(pageId)) return lockText();
    return true;
  }
  function liveReason() {
    if (!Studio.store || !Studio.status.ok) return 'Offline';
    if (st.session) {
      const s = st.signers[st.session.signerId];
      return (s ? M.displayName(st, s) : 'Someone') + ' is signing. Wait for them to confirm.';
    }
    return true;
  }
  function refuse(reason) {
    if (/on air/i.test(reason)) ui.toast(reason, { kind: 'warn', action: { label: 'Unlock', run: () => Studio.setLocked(Studio.onAirPage(), false) } });
    else ui.toast(reason, { kind: 'warn' });
    shake();
  }
  function shake() {
    shakeAt = now();
    if (mt.el) ui.shake(mt.el);
    if (dom.chip && !dom.chip.hidden) ui.shake(dom.chip);
    animate(200);
  }

  /* ================================================================ DOM */
  function build(host) {
    const d = D();
    dom.root = ui.el('div', 'sg-cv', null, null, host.ownerDocument);
    host.append(dom.root);
    // Document bar (28)
    dom.bar = h('div', 'sg-cv-bar', { role: 'toolbar', 'aria-label': 'Document' });
    dom.prev = ui.button({ icon: 'previous', label: 'Previous page', sq: true, kbd: 'PageUp', doc: d, onClick: () => Studio.run('page.prev') });
    dom.next = ui.button({ icon: 'next', label: 'Next page', sq: true, kbd: 'PageDown', doc: d, onClick: () => Studio.run('page.next') });
    dom.pageNum = h('span', 'sg-cv-pagenum', { 'aria-live': 'polite' });
    dom.pageName = h('button', 'sg-cv-pagename', { type: 'button', title: 'Rename this page' });
    dom.pageName.addEventListener('click', renamePageInline);
    dom.air = h('span', 'sg-cv-air');
    dom.lockBtn = h('button', 'btn sg-cv-lock', { type: 'button' });
    dom.lockBtn.addEventListener('click', () => { if (!pageId) return; Studio.setLocked(pageId, !Studio.isLocked(pageId)); });
    dom.stats = h('span', 'sg-cv-stats');
    dom.offline = ui.note('Reconnecting to the Signing service… Editing and Take are paused.', 'warn');
    dom.offline.classList.add('sg-cv-offline');
    dom.bar.append(dom.prev, dom.pageNum, dom.next, dom.pageName, dom.air, h('span', 'sg-cv-bar-spacer'), dom.stats, dom.offline);
    // Body: corner, rulers, viewport
    dom.body = h('div', 'sg-cv-body');
    dom.corner = h('button', 'sg-cv-corner', { type: 'button', title: 'Ruler units: millimetres. Click for inches or pixels.', 'aria-label': 'Ruler units' });
    dom.corner.addEventListener('click', cycleRulerUnit);
    dom.rulerH = h('canvas', 'sg-cv-ruler is-h', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
    dom.rulerV = h('canvas', 'sg-cv-ruler is-v', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
    dom.viewport = h('div', 'sg-cv-viewport');
    // data-sg-focus: where F6 lands in this area. The hint tells keyboard and screen-reader users how Tab works here and
    // how to leave (WCAG 2.1.2): Tab moves through the fields and leaves after the last one.
    const kbdHintId = 'sg-cv-kbd-' + (++kbdHintN);
    dom.stage = h('div', 'sg-cv-stage', { tabindex: '0', role: 'application', 'aria-roledescription': 'document canvas', 'aria-label': 'Document page',
      'data-sg-focus': '', 'aria-describedby': kbdHintId, 'aria-keyshortcuts': 'Tab Shift+Tab Alt+F10 F6' });
    dom.kbdHint = h('span', 'sg-cv-sr', { id: kbdHintId,
      text: 'Tab and Shift+Tab move between signature fields and leave the canvas after the last one. Esc clears the selection; Tab then leaves. Alt+F10 opens the field toolbar. F6 moves to the next area.' });
    dom.paper = h('div', 'sg-cv-paper', { hidden: true });
    const cv = cls => h('canvas', 'sg-cv-layer ' + cls, { 'data-preserve-typography': '', hidden: true, 'aria-hidden': 'true' });
    dom.base = cv('is-base'); dom.float = cv('is-float'); dom.above = cv('is-above'); dom.ink = cv('is-ink');
    dom.overlay = h('canvas', 'sg-cv-overlay', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
    dom.stage.append(dom.paper, dom.base, dom.float, dom.above, dom.ink, dom.overlay, dom.kbdHint);
    dom.chrome = h('div', 'sg-cv-chrome');
    dom.badges = h('div', 'sg-cv-badges', { 'aria-hidden': 'true' });
    dom.chip = h('div', 'sg-cv-chip', { hidden: true, 'aria-hidden': 'true' });
    dom.hchip = h('div', 'sg-cv-chip is-hover', { hidden: true, 'aria-hidden': 'true' });
    dom.pill = h('div', 'sg-cv-pill', { hidden: true, 'aria-hidden': 'true' });
    dom.pills = h('div', 'sg-cv-pills', { 'aria-hidden': 'true' });
    dom.hint = h('div', 'sg-cv-hint', { hidden: true, role: 'status' });
    dom.empty = h('div', 'sg-cv-empty', { hidden: true });
    dom.chrome.append(dom.badges, dom.pills, dom.hchip, dom.chip, dom.pill, dom.empty, dom.hint);
    dom.padHost = h('div', 'sg-cv-padhost', { hidden: true });
    dom.ring = h('div', 'sg-cv-ring', { 'aria-hidden': 'true' });
    dom.viewport.append(dom.stage, dom.chrome, dom.padHost, dom.ring);
    dom.rpill = h('div', 'sg-cv-rpill', { hidden: true, 'aria-hidden': 'true' });
    dom.body.append(dom.corner, dom.rulerH, dom.rulerV, dom.viewport, dom.rpill);
    dom.root.append(dom.bar, dom.body);
    buildEmptyCard();
    bindStage();
    bindRulers();
    winOffs.push(ui.dropZone(dom.viewport, { accept: dropAccept, label: dropLabel, onDrop }));
  }

  function buildEmptyCard() {
    const imp = ui.button({ label: 'Import…', icon: 'import', small: true, doc: D(), onClick: () => Studio.run('file.import', { kind: 'media' }) });
    const tpl = ui.button({ label: 'Templates', caret: true, small: true, doc: D(), onClick: () => templateMenu(tpl) });
    tpl.dataset.sgMenuAnchor = '';
    const txt = ui.button({ label: 'Add text', icon: 'text', small: true, doc: D(), onClick: () => insertText() });
    dom.emptyText = h('div', 'sg-cv-empty-text', { text: 'Drop artwork, a PDF or PowerPoint' });
    dom.emptyActs = h('div', 'sg-cv-empty-acts', null, [imp, tpl, txt]);
    dom.emptyNoPage = ui.button({ label: 'Add a page', icon: 'plus', small: true, primary: true, doc: D(), onClick: () => Studio.run('insert.page', { template: 'blank' }) });
    dom.empty.append(dom.emptyText, dom.emptyActs, dom.emptyNoPage);
  }

  /* ================================================================ layout and view */
  function layout() {
    if (!dom.viewport || !dom.viewport.isConnected) return;
    dom.root.classList.toggle('no-rulers', !Studio.view.rulers);
    const r = dom.viewport.getBoundingClientRect();
    const w = Math.round(r.width), hh = Math.round(r.height), dpr = Win().devicePixelRatio || 1;
    if (!w || !hh) return;
    const changed = w !== V.W || hh !== V.H || dpr !== V.dpr;
    const oldW = V.W, oldH = V.H;
    V.W = w; V.H = hh; V.dpr = dpr;
    if (changed) {
      sizeCanvasCss(dom.overlay, w, hh);
      if (st && pageObj()) {
        if (!V.sized || V.fit) applyFit(V.fit || 'fit');
        else { V.px += (w - oldW) / 2; V.py += (hh - oldH) / 2; clampPan(); }
        V.sized = true;
      }
      viewChanged(true);
    }
  }
  function sizeCanvasCss(c, w, hh) {
    const bw = Math.max(1, Math.round(w * V.dpr)), bh = Math.max(1, Math.round(hh * V.dpr));
    if (c.width !== bw) c.width = bw;
    if (c.height !== bh) c.height = bh;
    c.style.width = w + 'px'; c.style.height = hh + 'px';
  }
  function snapPx(v) { return Math.round(v * V.dpr) / V.dpr; }
  /* A small page can be pushed until half of it is off the stage; a page larger than the stage scrolls until its
     edge reaches the middle of the stage, so every corner can be worked on at any zoom. */
  function clampPan() {
    if (!st) return;
    const P = pageRect();
    V.px = snapPx(clamp(V.px, Math.min(-P.w / 2, V.W / 2 - P.w), Math.max(V.W - P.w / 2, V.W / 2)));
    V.py = snapPx(clamp(V.py, Math.min(-P.h / 2, V.H / 2 - P.h), Math.max(V.H - P.h / 2, V.H / 2)));
  }
  function applyFit(mode) {
    const d = st.doc, k = units.CSS_PX_PER_MM;
    const zw = (V.W - 2 * AIR) / (d.w * k), zh = (V.H - 2 * AIR) / (d.h * k);
    V.zoom = clamp(mode === 'width' ? zw : Math.min(zw, zh), ZMIN, ZMAX);
    V.fit = mode;
    const P = pageRect();
    V.px = snapPx((V.W - P.w) / 2);
    V.py = snapPx(mode === 'width' && P.h > V.H - 2 * AIR ? AIR : (V.H - P.h) / 2);
  }
  function viewChanged(immediate) {
    if (!st) return;
    placePaper();
    [dom.base, dom.float, dom.above, dom.ink].forEach(c => { if (c._info) placeCanvas(c, c._info); });
    Studio.setZoom(Math.round(V.zoom * 1000) / 10);
    clearTimeout(sharpTimer);
    if (immediate) invalidate(F.BASE | F.INK);
    else sharpTimer = setTimeout(() => invalidate(F.BASE | F.INK), SHARP_MS);
    if (editing) placeEditor();
    invalidate(F.OVER | F.CHROME | F.RULER);
  }
  function setZoomAt(z, at) {
    if (!st || !pageObj()) return;
    z = clamp(z, ZMIN, ZMAX);
    const P = pageRect(), ax = at ? at.x : V.W / 2, ay = at ? at.y : V.H / 2;
    const u = (ax - P.x) / P.w, v = (ay - P.y) / P.h;
    V.zoom = z; V.fit = null;
    const P2 = pageRect();
    V.px = ax - u * P2.w; V.py = ay - v * P2.h;
    clampPan();
    viewChanged(false);
  }
  function zoomTo(z) { setZoomAt(z, null); }
  function zoomStep(dir) {
    const pct = V.zoom * 100;
    let next = dir > 0 ? ZOOM_STEPS.find(s => s > pct * 1.001) : ZOOM_STEPS.slice().reverse().find(s => s < pct * 0.999);
    if (next == null) next = dir > 0 ? ZOOM_STEPS[ZOOM_STEPS.length - 1] : ZOOM_STEPS[0];
    zoomTo(next / 100);
  }
  function fitView(mode) { if (!st || !pageObj()) return; applyFit(mode); viewChanged(true); }
  function zoomSelection() {
    const items = selItems();
    if (!items.length) { fitView('fit'); return; }
    const P = pageRect(), u = unionOf(items.map(it => boxOf(it, P)));
    // Leave room for the chip and mini toolbar above the frame and the readout below it (about 64 px each side), and
    // some context around a single small field.
    const mx = Math.max(AIR, V.W * 0.12), my = Math.max(AIR, 64, V.H * 0.16);
    const z = clamp(V.zoom * Math.min((V.W - 2 * mx) / Math.max(1, u.w), (V.H - 2 * my) / Math.max(1, u.h)), ZMIN, ZMAX);
    const nu = (u.x + u.w / 2 - P.x) / P.w, nv = (u.y + u.h / 2 - P.y) / P.h;
    V.zoom = z; V.fit = null;
    const P2 = pageRect();
    V.px = V.W / 2 - nu * P2.w; V.py = V.H / 2 - nv * P2.h;
    clampPan();
    viewChanged(true);
  }
  /* Pans an object into view without changing the zoom (canvas.reveal, Tab, the Signatories list). */
  function reveal(arg) {
    if (!st || !arg) return false;
    const kind = arg.kind === 'signer' ? 'field' : arg.kind;
    let target = null;
    if (kind === 'field') { const s = st.signers[arg.id]; target = s && s.marker && s.marker.page; }
    else if (kind === 'layer') { const f = Studio.findLayer(arg.id); target = f && f.page.id; }
    if (target && target !== pageId) Studio.setPage(target, { keepSelection: true });
    const it = itemOf(kind, arg.id);
    if (!it) return false;
    const b = boxOf(it);
    const m = AIR;
    let dx = 0, dy = 0;
    if (b.w > V.W - 2 * m) dx = V.W / 2 - (b.x + b.w / 2); else if (b.x < m) dx = m - b.x; else if (b.x + b.w > V.W - m) dx = V.W - m - (b.x + b.w);
    if (b.h > V.H - 2 * m) dy = V.H / 2 - (b.y + b.h / 2); else if (b.y < m + 30) dy = m + 30 - b.y; else if (b.y + b.h > V.H - m) dy = V.H - m - (b.y + b.h);
    if (dx || dy) { V.px += dx; V.py += dy; V.fit = null; clampPan(); viewChanged(true); }
    return true;
  }

  /* ================================================================ render scheduling */
  function invalidate(flags) {
    pending |= flags;
    if (!raf) raf = Win().requestAnimationFrame(frame);
  }
  function frame() {
    raf = 0;
    const f = pending;
    pending = 0;
    if (!dom.root) return;
    if (!Studio.active && !(f & F.BAR)) { pending |= f; return; }
    try {
      if (f & F.BAR) paintBar();
      if (!st || !pageObj()) { blankStage(); return; }
      if (f & F.BASE) renderBase();
      if (f & (F.BASE | F.INK)) renderInk();
      if (f & F.OVER) renderOverlay();
      if (f & F.CHROME) renderChrome();
      if (f & F.RULER) renderRulers();
    } catch (e) { console.error('[Signing] canvas render failed', e); }
  }
  /* Short animation loop for the clamp flash, refusal shake and pulses that need overlay redraws. */
  function animate(ms) {
    const until = now() + ms;
    const tick = () => { invalidate(F.OVER); if (now() < until) animTimer = Win().setTimeout(tick, 16); else animTimer = 0; };
    if (!animTimer) tick();
  }
  function blankStage() {
    [dom.base, dom.float, dom.above, dom.ink].forEach(c => { c.hidden = true; c._info = null; });
    dom.paper.hidden = true;
    const g = dom.overlay.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, dom.overlay.width, dom.overlay.height);
    dom.chip.hidden = true; dom.hchip.hidden = true; dom.pill.hidden = true; dom.badges.replaceChildren(); dom.pills.replaceChildren(); dom.hint.hidden = true;
    removeToolbar();
    dom.empty.hidden = !(st && !st.content.pages.length);
    if (!dom.empty.hidden) {
      dom.emptyText.textContent = 'This project has no pages';
      dom.emptyActs.hidden = true; dom.emptyNoPage.hidden = false;
      Object.assign(dom.empty.style, { left: V.W / 2 + 'px', top: V.H / 2 + 'px' });
    }
    renderRulers();
  }

  /* ================================================================ page rendering (base, float, above, ink) */
  function computeVis() {
    const P = pageRect(), m = Math.round(Math.min(V.W, V.H) * 0.5);
    const x0 = Math.max(P.x, -m), y0 = Math.max(P.y, -m), x1 = Math.min(P.x + P.w, V.W + m), y1 = Math.min(P.y + P.h, V.H + m);
    if (x1 - x0 < 1 || y1 - y0 < 1) return null;
    const vis = { x: Math.floor(x0), y: Math.floor(y0) };
    vis.w = Math.ceil(x1) - vis.x; vis.h = Math.ceil(y1) - vis.y;
    const px = M.docPixels(st);
    let k = Math.min(V.dpr, px.w / P.w, px.h / P.h);                 // never sharper than the print pixels
    k = Math.min(k, 8192 / vis.w, 8192 / vis.h, Math.sqrt(48e6 / (vis.w * vis.h)));
    k = Math.max(k, 0.02);
    return { P, vis, k, bw: Math.max(1, Math.round(vis.w * k)), bh: Math.max(1, Math.round(vis.h * k)) };
  }
  function placeCanvas(c, info) {
    const P = pageRect(), s = P.w / info.P.w;
    const x = P.x + (info.vis.x - info.P.x) * s, y = P.y + (info.vis.y - info.P.y) * s;
    c.style.left = x + 'px'; c.style.top = y + 'px';
    c.style.width = info.vis.w * s + 'px'; c.style.height = info.vis.h * s + 'px';
  }
  function paintCanvas(c, info, draw) {
    if (c.width !== info.bw) c.width = info.bw;
    if (c.height !== info.bh) c.height = info.bh;
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    if (draw) {
      const sx = info.bw / info.vis.w, sy = info.bh / info.vis.h;
      g.setTransform(sx, 0, 0, sy, -info.vis.x * sx, -info.vis.y * sy);
      g.imageSmoothingQuality = 'high';
      draw(g, info.P);
    }
    c._info = info;
    placeCanvas(c, info);
    c.hidden = false;
  }
  function placePaper() {
    const page = pageObj();
    if (!st || !page) { dom.paper.hidden = true; return; }
    const P = pageRect();
    dom.paper.hidden = false;
    dom.paper.style.background = page.bg || '#FFFFFF';
    Object.assign(dom.paper.style, { left: P.x + 'px', top: P.y + 'px', width: P.w + 'px', height: P.h + 'px' });
  }
  /* The page parts: o = {layer(l, i) -> bool, bg, frame, dim, fields: false | fn(id) -> bool, raw (ignore overrides)}. */
  function drawParts(g, P, o) {
    o = o || {};
    const page = pageObj();
    if (!page) return;
    if (o.page !== false) {
      const layers = [];
      page.layers.forEach((l, i) => {
        if (editing && l.id === editing.id) return;
        if (o.layer && !o.layer(l, i)) return;
        const ov = !o.raw && overrides.get('l:' + l.id);
        layers.push(ov ? Object.assign({}, l, ov.props) : l);
      });
      const pg = Object.assign({}, page, { layers, bg: o.bg === false ? 'rgba(0,0,0,0)' : page.bg, frame: o.frame === false ? 'none' : page.frame });
      C.renderPage(g, st, pg, P, assets, o.dim === false ? { darkness: 0 } : {});
    }
    if (o.fields !== false) {
      const sess = st.session, sig = sess && st.signers[sess.signerId];
      const skip = sig && !sig.signature ? sess.signerId : null;          // the running session is drawn by the ink canvas
      const order = st.order.filter(id => id !== skip && (!o.fields || o.fields(id)));
      if (order.length) {
        // The print is the page: captions near an edge are cut there, so the editor clips them the same way.
        g.save(); g.beginPath(); g.rect(P.x, P.y, P.w, P.h); g.clip();
        // Empty fields come from the studio's drawWaitingFields: the engine's placeholder repeats the name the line
        // style already prints under the line, and the line ran through that grey copy.
        const fs = fieldState(order, o.raw);
        C.drawAutographs(g, fs, pageId, P, { placeholders: !Studio.drawWaitingFields });
        if (Studio.drawWaitingFields) Studio.drawWaitingFields(g, fs, pageId, P);
        g.restore();
      }
    }
  }
  function fieldState(order, raw) {
    let signers = st.signers;
    if (!raw) {
      let copied = false;
      overrides.forEach((ov, k) => {
        if (k[0] !== 'f' || !ov.marker) return;
        const id = k.slice(2);
        if (!signers[id]) return;
        if (!copied) { signers = Object.assign({}, signers); copied = true; }
        signers[id] = Object.assign({}, signers[id], { marker: ov.marker });
      });
    }
    return Object.assign({}, st, { order, signers });
  }
  function renderBase() {
    const info = computeVis();
    if (!info) { [dom.base, dom.float, dom.above, dom.ink].forEach(c => { c.hidden = true; c._info = null; }); placePaper(); return; }
    placePaper();
    const parts = gesture && gesture.parts;
    paintCanvas(dom.base, info, (g, P) => drawParts(g, P, parts ? parts.base : null));
    if (parts) {
      paintCanvas(dom.float, info, (g, P) => drawParts(g, P, parts.float));
      if (parts.above) paintCanvas(dom.above, info, (g, P) => drawParts(g, P, parts.above));
      else { dom.above.hidden = true; dom.above._info = null; }
    } else {
      [dom.float, dom.above].forEach(c => { c.hidden = true; c._info = null; c.style.transform = ''; });
    }
    ensureAssets();
  }
  function renderInk() {
    const c = dom.ink, info = dom.base._info;
    const sess = st && st.session, s = sess && st.signers[sess.signerId];
    if (!info || !s || s.signature || !s.marker || s.marker.page !== pageId) { c.hidden = true; c._info = null; return; }
    paintCanvas(c, info, (g, P) => {
      g.beginPath(); g.rect(P.x, P.y, P.w, P.h); g.clip();
      const box = C.boxRect(s.marker, P), fi = C.fieldInk(st, s);
      if (M.pageLook(st, pageId).fieldStyle === 'line') C.drawFieldLine(g, st, s, box, P, { lineColor: fi.line });
      // The signatory's ink, and each live stroke in the ink it was sent with (signatory-ink-2026-11-14); unchosen, the
      // field's own ink, light on a dark part of the page and dark on a light part (M.defaultInk).
      C.drawSessionInk(g, st, s, box, (Studio.store && Studio.store.liveStrokes) || {});
    });
  }
  /* Images load once per media id (the engine caches the promises); a newly decoded image re-renders the page. */
  function ensureAssets() {
    const page = pageObj();
    if (!page || assetsBusy) return;
    const missing = page.layers.filter(l => l.type === 'image' && l.mediaId && !assets[l.mediaId] && !assetsFailed[l.mediaId] && M.media(st, l.mediaId));
    if (!missing.length) return;
    assetsBusy = true;
    const pid = pageId;
    Studio.pageAssets(pid).then(a => {
      assetsBusy = false;
      let added = false;
      Object.keys(a).forEach(id => { if (!assets[id]) { assets[id] = a[id]; added = true; } });
      missing.forEach(l => { if (!a[l.mediaId]) assetsFailed[l.mediaId] = true; });
      if (added) invalidate(F.BASE | F.OVER);
    }, () => { assetsBusy = false; });
  }

  /* ================================================================ overlay (device pixels, crisp at any zoom) */
  function dev(v) { return Math.round(v * V.dpr); }
  function lineW() { return Math.max(1, Math.round(V.dpr)); }
  function strokeBox(g, r, colour, o) {
    o = o || {};
    const w = lineW(), off = w % 2 ? 0.5 : 0;
    const x0 = dev(r.x), y0 = dev(r.y), x1 = dev(r.x + r.w), y1 = dev(r.y + r.h);
    const rx = x0 + off, ry = y0 + off, rw = Math.max(0, x1 - x0 - 2 * off), rh = Math.max(0, y1 - y0 - 2 * off);
    g.save();
    if (o.dash) g.setLineDash(o.dash.map(v => v * V.dpr));
    if (o.halo !== false) { g.globalAlpha = 1; g.strokeStyle = haloColour(); g.lineWidth = w + 2 * Math.max(1, Math.round(V.dpr)); g.strokeRect(rx, ry, rw, rh); }
    g.globalAlpha = o.alpha == null ? 1 : o.alpha;
    g.strokeStyle = colour; g.lineWidth = w; g.strokeRect(rx, ry, rw, rh);
    g.restore();
  }
  function strokeLine(g, x0, y0, x1, y1, colour, o) {
    o = o || {};
    const w = o.width || lineW(), off = w % 2 ? 0.5 : 0;
    const X0 = dev(x0) + (x0 === x1 ? off : 0), Y0 = dev(y0) + (y0 === y1 ? off : 0), X1 = dev(x1) + (x0 === x1 ? off : 0), Y1 = dev(y1) + (y0 === y1 ? off : 0);
    g.save();
    if (o.dash) g.setLineDash(o.dash.map(v => v * V.dpr));
    if (o.halo !== false) { g.strokeStyle = o.haloColour || haloColour(); g.globalAlpha = o.haloAlpha == null ? 1 : o.haloAlpha; g.lineWidth = w + 2 * Math.max(1, Math.round(V.dpr)); g.beginPath(); g.moveTo(X0, Y0); g.lineTo(X1, Y1); g.stroke(); }
    g.globalAlpha = o.alpha == null ? 1 : o.alpha;
    g.strokeStyle = colour; g.lineWidth = w;
    g.beginPath(); g.moveTo(X0, Y0); g.lineTo(X1, Y1); g.stroke();
    g.restore();
  }
  /* 7 css px; odd device sizes sit on odd-width lines and even on even, so a handle is centred on the frame line. */
  function handleSize() { return Math.floor(3.5 * V.dpr) * 2 + (lineW() % 2); }
  function handlePoints(b) {
    return { nw: [b.x, b.y], n: [b.x + b.w / 2, b.y], ne: [b.x + b.w, b.y], e: [b.x + b.w, b.y + b.h / 2],
      se: [b.x + b.w, b.y + b.h], s: [b.x + b.w / 2, b.y + b.h], sw: [b.x, b.y + b.h], w: [b.x, b.y + b.h / 2] };
  }
  function drawHandles(g, b, list, active) {
    const s = handleSize(), w = lineW(), pts = handlePoints(b), off = w % 2 ? 0.5 : 0;
    list.forEach(k => {
      const p = pts[k];
      // Centre on the frame's device line (the line sits on the first inner pixel of the box edge).
      const cx = (k.includes('e') ? dev(b.x + b.w) - off * 2 : k.includes('w') ? dev(b.x) : dev(p[0])) + off;
      const cy = (k.includes('s') ? dev(b.y + b.h) - off * 2 : k.includes('n') ? dev(b.y) : dev(p[1])) + off;
      const x = Math.round(cx - s / 2), y = Math.round(cy - s / 2), r = Math.max(1, Math.round(V.dpr));
      const rr = (px, py, pw, ph, rad) => { g.beginPath(); if (g.roundRect) g.roundRect(px, py, pw, ph, rad); else g.rect(px, py, pw, ph); };
      g.fillStyle = haloColour(); rr(x - r, y - r, s + 2 * r, s + 2 * r, r * 2); g.fill();      // contrast halo
      g.fillStyle = k === active ? theme.accent : getHandleFace(); rr(x, y, s, s, r); g.fill();
      g.strokeStyle = theme.accent; g.lineWidth = w; rr(x + w / 2, y + w / 2, s - w, s - w, Math.max(0, r - w / 2)); g.stroke();
    });
  }
  function getHandleFace() { return theme.handle || '#FFFFFF'; }
  function handlesFor(it, b) {
    if (!it || editReason() !== true || editing || crop || regionMode) return [];
    let hs;
    if (it.kind === 'field') {
      if (it.status === 'signing' || it.lockedSigned) return [];
      hs = it.signed ? CORNERS : ALL8;
    } else {
      const l = it.layer;
      if (l.locked || l.hidden) return [];
      if (l.type === 'shape' && l.shape === 'line') return ['w', 'e'];
      hs = l.type === 'text' ? ['nw', 'ne', 'e', 'se', 'sw', 'w'] : ALL8;
    }
    if (b.w < 16 || b.h < 16) return hs.includes('se') ? ['se'] : [hs[0]];
    if (b.w < 40 || b.h < 24) return hs.filter(k => k.length === 2);
    return hs;
  }
  function renderOverlay() {
    const c = dom.overlay, g = c.getContext('2d');
    if (c.width !== Math.round(V.W * V.dpr) || c.height !== Math.round(V.H * V.dpr)) sizeCanvasCss(c, V.W, V.H);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    if (!st || !pageObj() || pad) return;
    const P = pageRect(), view = Studio.view, k = mmPx(), acc = theme.accent, halo = haloColour();
    // Print margin (dashed 4/3, halo colour at 60 %)
    if (view.margin) {
      const m = marginMm() * k;
      if (m > 2 && m * 2 < Math.min(P.w, P.h)) strokeBox(g, { x: P.x + m, y: P.y + m, w: P.w - 2 * m, h: P.h - 2 * m }, halo, { dash: [4, 3], alpha: 0.6, halo: false });
      // Bleed (studio key doc.bleed in mm, absent = none): the trim is the page edge, the bleed sits outside it on the stage.
      const bleed = +(st.doc.bleed || 0) * k;
      if (bleed >= 1) strokeBox(g, grow(P, bleed), theme.n500, { dash: [4, 3], alpha: 0.8, halo: false });
    }
    // Guides (accent at 55 %, 100 % on hover); shared by all pages, hidden when outside the page
    if (view.guides) {
      const gd = guidesMm();
      const live = gesture && gesture.type === 'guide' ? gesture : null;
      gd.x.forEach((v, i) => { if (live && live.axis === 'x' && live.index === i) return; if (v >= 0 && v <= st.doc.w) strokeLine(g, P.x + v * k, 0, P.x + v * k, V.H, acc, { alpha: hoverGuide && hoverGuide.axis === 'x' && hoverGuide.index === i ? 1 : 0.55, halo: false }); });
      gd.y.forEach((v, i) => { if (live && live.axis === 'y' && live.index === i) return; if (v >= 0 && v <= st.doc.h) strokeLine(g, 0, P.y + v * k, V.W, P.y + v * k, acc, { alpha: hoverGuide && hoverGuide.axis === 'y' && hoverGuide.index === i ? 1 : 0.55, halo: false }); });
      if (live && live.value != null) {
        if (live.axis === 'x') strokeLine(g, P.x + live.value * k, 0, P.x + live.value * k, V.H, acc, { halo: false });
        else strokeLine(g, 0, P.y + live.value * k, V.W, P.y + live.value * k, acc, { halo: false });
      }
    }
    // Signature safe margin while a field moves (dotted 1/2); flashes accent when C.clampMarker stops a field
    const fieldDrag = gesture && (gesture.type === 'move' || gesture.type === 'resize') && gesture.kind === 'field' && gesture.started;
    if (fieldDrag || clampFlashUntil > now()) {
      const flash = clampFlashUntil > now();
      strokeBox(g, safeRect(P), flash ? acc : halo, { dash: [1, 2], alpha: flash ? 1 : 0.9, halo: false });
    }
    // Crop ghost
    if (crop) drawCrop(g, P);
    // Hover (1 px accent at 50 %), marquee preview
    const sel = Studio.selection, selected = selItems();
    const selKeys = new Set(selected.map(keyOf));
    const preview = gesture && gesture.type === 'rect' && gesture.mode === 'marquee' && gesture.preview ? gesture.preview : null;
    if (preview) preview.forEach(it => { if (!selKeys.has(keyOf(it))) strokeBox(g, boxOf(it, P), acc, { alpha: 0.5 }); });
    if (hover && !selKeys.has(keyOf(hover)) && !gesture) { const it = itemOf(hover.kind, hover.id); if (it) strokeBox(g, boxOf(it, P), acc, { alpha: 0.5 }); }
    // Selection frames and handles
    const shakeX = shakeAt && now() - shakeAt < 160 ? Math.round(Math.sin((now() - shakeAt) / 160 * Math.PI * 6) * 3) : 0;
    if (selected.length && !editing) {
      const boxes = selected.map(it => shifted(boxOf(it, P), shakeX, 0));
      if (selected.length === 1) {
        const it = selected[0], b = boxes[0];
        const dashed = it.kind === 'field' && (it.lockedSigned || it.status === 'signing');
        strokeBox(g, b, acc, { dash: dashed ? [4, 3] : null });
        if (!gesture || !gesture.started || gesture.type === 'resize') {
          const hs = handlesFor(it, b);
          if (hs.length) drawHandles(g, b, hs, gesture && gesture.type === 'resize' && gesture.started ? gesture.handle : null);
        }
      } else {
        boxes.forEach(b => strokeBox(g, b, acc, { alpha: 0.7 }));
        strokeBox(g, unionOf(boxes), acc);
      }
    } else if (sel.kind === 'page' && sel.id === pageId) {
      strokeBox(g, grow(P, 2), acc, { halo: false, alpha: 0.6 });
    }
    // Smart guides, equal spacing, measure
    if (feedback) drawFeedback(g, P, feedback);
    if (measure) drawMeasure(g, measure);
    // Marquee, creation and region rectangles
    if (gesture && gesture.type === 'rect' && gesture.started) {
      const r = gesture.rect;
      g.save();
      g.globalAlpha = 0.08; g.fillStyle = acc;
      g.fillRect(dev(r.x), dev(r.y), dev(r.x + r.w) - dev(r.x), dev(r.y + r.h) - dev(r.y));
      g.restore();
      strokeBox(g, r, acc, { dash: gesture.mode === 'region' ? [4, 3] : null });
    }
    if (regionMode && regionMode.rect) strokeBox(g, regionMode.rect, acc, { dash: [4, 3] });
  }
  function drawFeedback(g, P, fb) {
    const acc = theme.accent, tick = 4;
    fb.lines.forEach(L => {
      if (L.full) {
        if (L.axis === 'x') strokeLine(g, L.v, P.y, L.v, P.y + P.h, acc);
        else strokeLine(g, P.x, L.v, P.x + P.w, L.v, acc);
        return;
      }
      if (L.axis === 'x') {
        strokeLine(g, L.v, L.a - OVERSHOOT, L.v, L.b + OVERSHOOT, acc);
        L.points.forEach(y => cross(g, L.v, y, tick, acc));
      } else {
        strokeLine(g, L.a - OVERSHOOT, L.v, L.b + OVERSHOOT, L.v, acc);
        L.points.forEach(x => cross(g, x, L.v, tick, acc));
      }
    });
    fb.gaps.forEach(G => {
      if (G.axis === 'x') { strokeLine(g, G.a, G.c, G.b, G.c, acc); strokeLine(g, G.a, G.c - tick, G.a, G.c + tick, acc); strokeLine(g, G.b, G.c - tick, G.b, G.c + tick, acc); }
      else { strokeLine(g, G.c, G.a, G.c, G.b, acc); strokeLine(g, G.c - tick, G.a, G.c + tick, G.a, acc); strokeLine(g, G.c - tick, G.b, G.c + tick, G.b, acc); }
    });
  }
  function cross(g, x, y, s, colour) {
    const X = dev(x) + 0.5, Y = dev(y) + 0.5, r = Math.round(s / 2 * V.dpr);
    g.save(); g.strokeStyle = colour; g.lineWidth = lineW();
    g.beginPath(); g.moveTo(X - r, Y - r); g.lineTo(X + r, Y + r); g.moveTo(X + r, Y - r); g.lineTo(X - r, Y + r); g.stroke();
    g.restore();
  }
  function drawMeasure(g, ms) {
    const acc = theme.accent;
    ms.forEach(m => {
      if (m.axis === 'x') { strokeLine(g, m.a, m.c, m.b, m.c, acc); strokeLine(g, m.a, m.c - 4, m.a, m.c + 4, acc); strokeLine(g, m.b, m.c - 4, m.b, m.c + 4, acc); }
      else { strokeLine(g, m.c, m.a, m.c, m.b, acc); strokeLine(g, m.c - 4, m.a, m.c + 4, m.a, acc); strokeLine(g, m.c - 4, m.b, m.c + 4, m.b, acc); }
    });
  }

  /* ================================================================ DOM chrome: badges, chip, readout, pills, toolbar */
  function renderChrome() {
    if (!st || !pageObj()) return;
    const P = pageRect(), view = Studio.view;
    // Number badges (every field except the selected and hovered ones; hidden under 20 px tall)
    const sel = Studio.selection;
    const selSet = new Set(sel.kind === 'field' ? sel.ids : []);
    let n = 0;
    if (view.fieldNumbers && !pad) {
      for (const it of fieldsHere()) {
        if (selSet.has(it.id) || (hover && hover.kind === 'field' && hover.id === it.id && !gesture)) continue;
        const b = boxOf(it, P);
        if (b.h < 20 || b.x + b.w < -16 || b.x > V.W + 16 || b.y + b.h < -16 || b.y > V.H + 16) continue;
        let el = dom.badges.children[n];
        if (!el) { el = h('span', 'sg-cv-badge'); dom.badges.append(el); }
        // Write only what changed: with hundreds of fields in view a pan moves badges without touching their text.
        const label = num(it.id), cls = 'sg-cv-badge is-' + it.status, tf = 'translate(' + Math.round(b.x) + 'px,' + Math.round(b.y) + 'px) translate(-50%,-50%)';
        if (el._l !== label) { el.textContent = label; el._l = label; }
        if (el._c !== cls) { el.className = cls; el._c = cls; }
        if (el._t !== tf) { el.style.transform = tf; el._t = tf; }
        n++;
      }
    }
    while (dom.badges.children.length > n) dom.badges.lastChild.remove();
    // Name chips (selection, and the hovered field at 70 %), readout pill
    const items = editing || pad ? [] : selItems();
    let frame = null;
    if (items.length) frame = unionOf(items.map(it => boxOf(it, P)));
    let chipBox = null;
    if (items.length && (items.length > 1 || items[0].kind === 'field')) chipBox = placeChip(dom.chip, items, P, false);
    else dom.chip.hidden = true;
    const hv = hover && hover.kind === 'field' && !gesture && !pad && !(Studio.selection.kind === 'field' && Studio.selection.ids.includes(hover.id)) ? fieldItem(hover.id) : null;
    if (hv) placeChip(dom.hchip, [hv], P, true); else dom.hchip.hidden = true;
    const rectFrame = gesture && gesture.type === 'rect' && gesture.started && gesture.mode !== 'marquee' ? gesture.rect : null;
    placeReadout(items, rectFrame || frame);
    renderPills();
    // Mini toolbar
    renderToolbar(items, frame, chipBox);
    // Empty page card and hints
    renderEmpty(P);
    dom.hint.hidden = !regionMode;
    if (regionMode) dom.hint.textContent = 'Drag across the page to arrange ' + plural(regionMode.ids.length, 'field') + ' · Esc cancels';
  }
  function placeChip(chip, items, P, isHover) {
    chip.replaceChildren();
    chip.className = 'sg-cv-chip' + (isHover ? ' is-hover' : '');
    const boxes = items.map(it => boxOf(it, P)), b = unionOf(boxes);
    if (items.length > 1) {
      chip.append(h('span', 'sg-cv-chip-text', { text: plural(items.length, items[0].kind === 'field' ? 'field' : 'layer') }));
    } else {
      const it = items[0];
      let text = num(it.id) + ' · ' + M.displayName(st, it.s);
      if (it.status === 'signing') { text += ' · ' + sessionWhere(st.session); chip.classList.add('is-signing'); }
      chip.append(h('span', 'sg-cv-chip-text', { text }));
      if (it.signed) chip.append(icon('check'));
      if (it.lockedSigned || Studio.isLocked(pageId)) chip.append(icon('locked'));
    }
    chip.hidden = false;
    const w = chip.offsetWidth, hh = 18;
    let x = b.x, y = b.y - 4 - hh;
    if (y < 2 || x < 2 || x + w > V.W - 2) { x = b.x + 2; y = b.y + 2; chip.classList.add('is-inside'); }
    x = clamp(x, 2, Math.max(2, V.W - w - 2));
    chip.style.left = Math.round(x) + 'px'; chip.style.top = Math.round(y) + 'px';   // left/top: the kit's shake animates transform
    return { x, y, w, h: hh };
  }
  /* The printed name and title under a certificate field line reach below the field box: keep them readable. */
  function captionBottom(items, P) {
    let bottom = -Infinity;
    const lines = st.settings.fieldStyle === 'line' && st.settings.captions !== 'none', unit = Math.min(P.w, P.h);
    items.forEach(it => {
      if (it.kind !== 'field' || !lines || !M.caption(it.s)) return;
      const b = C.boxRect(it.marker, P);
      bottom = Math.max(bottom, b.y + b.h * 0.86 + unit * (0.006 + 0.022 * 1.25 + (st.settings.captions === 'titles' && M.caption(it.s).title ? 0.019 : 0.004)));
    });
    return bottom;
  }
  function placeReadout(items, frame) {
    const pill = dom.pill;
    let text = null;
    if (gesture && gesture.readout) text = gesture.readout;
    else if (readout && readoutUntil > now()) text = readout;
    else if (items.length && frame && !crop) text = sizeText(frame);
    if (!text || !frame || regionMode) { pill.hidden = true; return; }
    pill.textContent = text;
    pill.hidden = false;
    const w = pill.offsetWidth, hh = 18;
    const under = Math.max(frame.y + frame.h, items.length ? captionBottom(items, pageRect()) : -Infinity);
    let x = frame.x + frame.w / 2 - w / 2, y = under + 6;
    if (y + hh > V.H - 4) y = Math.max(4, frame.y - 6 - hh - (dom.chip.hidden ? 0 : 24));
    x = clamp(x, 4, Math.max(4, V.W - w - 4));
    pill.style.left = Math.round(x) + 'px'; pill.style.top = Math.round(y) + 'px';
    pill._box = { x, y, w, h: hh };
  }
  function sizeText(b) { return fmtMm(toMm(b.w)) + ' × ' + fmtMm(toMm(b.h)) + ' mm'; }
  function posText(b) { const P = pageRect(); return 'X ' + fmtMm(toMm(b.x - P.x)) + '  Y ' + fmtMm(toMm(b.y - P.y)) + ' mm'; }
  function renderPills() {
    const list = [];
    if (feedback) feedback.gaps.forEach(G => list.push(G));
    if (measure) measure.forEach(m => list.push(m));
    let n = 0;
    list.forEach(G => {
      if (G.label == null) return;
      let el = dom.pills.children[n];
      if (!el) { el = h('span', 'sg-cv-gap'); dom.pills.append(el); }
      el.textContent = G.label;
      const cx = G.axis === 'x' ? (G.a + G.b) / 2 : G.c, cy = G.axis === 'x' ? G.c : (G.a + G.b) / 2;
      el.style.transform = 'translate(' + Math.round(cx) + 'px,' + Math.round(cy + (G.axis === 'x' ? 12 : 0)) + 'px) translate(-50%,-50%)' + (G.axis === 'y' ? ' translateX(14px)' : '');
      n++;
    });
    while (dom.pills.children.length > n) dom.pills.lastChild.remove();
  }
  function renderEmpty(P) {
    const page = pageObj();
    const blank = page && !page.layers.length && !M.onPage(st, pageId).length && !editing && !gesture && !pad;
    dom.empty.hidden = !blank;
    if (!blank) return;
    dom.emptyText.textContent = 'Drop artwork, a PDF or PowerPoint';
    dom.emptyActs.hidden = false; dom.emptyNoPage.hidden = true;
    const vx = clamp(P.x + P.w / 2, 120, Math.max(120, V.W - 120)), vy = clamp(P.y + P.h / 2, 50, Math.max(50, V.H - 50));
    dom.empty.style.left = Math.round(vx) + 'px'; dom.empty.style.top = Math.round(vy) + 'px';
  }

  /* ---- mini toolbar (DESIGN §9.1, §9.5) ---- */
  function mtBtn(o) {
    const cls = 'sg-cv-mt-btn' + (o.primary ? ' btn on is-primary' : '') + (o.label ? ' has-label' : '') + (o.caret && !o.icon && !o.label ? ' is-caret' : '') + (o.className ? ' ' + o.className : '');
    const b = h('button', cls, { type: 'button', title: o.title ? ui.withKbd(o.title, o.kbd) : o.label ? ui.withKbd(o.label, o.kbd) : null,
      'aria-label': o.ariaLabel || o.title || o.label || null, 'aria-pressed': o.pressed == null ? null : String(!!o.pressed), 'aria-haspopup': o.menu ? 'menu' : null, tabindex: '-1' });
    if (o.menu) b.dataset.sgMenuAnchor = '';
    if (o.icon) b.append(icon(o.icon));
    if (o.label) { const s = h('span', 'sg-cv-mt-label', { text: o.label }); if (o.font) { s.style.fontFamily = o.font.family; s.style.fontWeight = o.font.weight; } b.append(s); }
    if (o.caret) b.append(ui.caret(D()));
    // An unavailable tool stays in the Alt+F10 arrow order with its reason (Send to tablet: "No tablet paired…").
    if (o.disabled && o.disabled !== true) ui.setSoftDisabled(b, o.disabled);
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('click', e => { if (ui.isOff(b)) return; o.onClick(e, b); });
    return b;
  }
  function mtSep() { return h('span', 'sg-cv-mt-sep', { role: 'separator' }); }
  function devicesList() { return Studio.devices ? Studio.devices() : []; }
  function toolbarKey(items) {
    if (!items.length || editing || crop || regionMode || pad) return '';
    if (items.length === 1 && items[0].kind === 'field' && items[0].status === 'signing') return '';   // §9.2: the Inspector shows the session
    const sel = Studio.selection, er = editReason(), lr = liveReason();
    const ld = Studio.lastDevice ? Studio.lastDevice() : null;
    const parts = [sel.kind, sel.ids.join(','), er, lr, devicesList().map(d => d.client).join(','), ld ? ld.device + ':' + (ld.client || 'any') : '', Studio.channel];
    items.forEach(it => {
      if (it.kind === 'field') parts.push(it.status, it.lockedSigned ? 'L' : '', M.displayName(st, it.s));
      else { const l = it.layer; parts.push(l.type, l.shape, l.font, l.size, l.weight, l.italic, l.align, l.fit, l.fill, l.stroke, l.strokeWidth, l.locked, l.mediaId, l.upper); }
    });
    return parts.join('|');
  }
  function renderToolbar(items, frame, chipBox) {
    const key = toolbarKey(items);
    if (!key) { removeToolbar(); return; }
    if (key !== mt.key || !mt.el || !mt.el.isConnected) {
      const focusIdx = mt.el && mt.el.contains(D().activeElement) ? [...mt.el.querySelectorAll('.sg-cv-mt-btn,.sg-unit-input,.sg-swatch')].indexOf(D().activeElement) : -1;
      removeToolbar();
      mt.key = key;
      mt.el = h('div', 'sg-cv-mt', { role: 'toolbar', 'aria-label': 'Selection tools' }, buildToolbar(items));
      mt.el.addEventListener('keydown', toolbarKeys);
      mt.el.addEventListener('pointerdown', e => e.stopPropagation());
      dom.chrome.append(mt.el);
      if (focusIdx >= 0) { const f = mt.el.querySelectorAll('.sg-cv-mt-btn,.sg-unit-input,.sg-swatch')[focusIdx]; if (f) f.focus({ preventScroll: true }); }
    }
    mt.el.classList.toggle('is-hidden', mt.hidden);
    // Centred on the frame, its bottom 6 px above the chip; flips under the readout with under 64 px of room.
    const w = mt.el.offsetWidth, hh = mt.el.offsetHeight || 30;
    const top = chipBox && chipBox.y < frame.y ? chipBox.y : frame.y - 4;
    let y = top - 6 - hh, x = frame.x + frame.w / 2 - w / 2;
    if (top - 6 - hh < 8 || frame.y < 64) {
      const pb = !dom.pill.hidden && dom.pill._box ? dom.pill._box : { y: frame.y + frame.h, h: 0 };
      y = Math.max(frame.y + frame.h, pb.y + pb.h) + 6;
    }
    x = clamp(x, 8, Math.max(8, V.W - w - 8));
    y = clamp(y, 8, Math.max(8, V.H - hh - 8));
    mt.el.style.left = Math.round(x) + 'px'; mt.el.style.top = Math.round(y) + 'px';
  }
  function removeToolbar() { if (mt.el) mt.el.remove(); mt.el = null; mt.key = ''; }
  function hideToolbar() { clearTimeout(mt.hideTimer); mt.hidden = true; if (mt.el) mt.el.classList.add('is-hidden'); }
  function showToolbarSoon() { clearTimeout(mt.hideTimer); mt.hideTimer = setTimeout(() => { mt.hidden = false; invalidate(F.CHROME); }, 150); }
  function toolbarKeys(e) {
    const list = [...mt.el.querySelectorAll('.sg-cv-mt-btn,.sg-unit-input,.sg-swatch')].filter(n => !n.disabled);
    const i = list.indexOf(D().activeElement);
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !(e.target.classList && e.target.classList.contains('sg-unit-input'))) {
      e.preventDefault();
      const n = list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length];
      if (n) n.focus();
    } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); focusStage(); }
  }
  function focusToolbar() {
    invalidate(F.CHROME);
    Win().requestAnimationFrame(() => {
      if (!mt.el) return;
      const all = [...mt.el.querySelectorAll('.sg-cv-mt-btn')].filter(n => !n.disabled);
      const f = all.find(n => !ui.isOff(n)) || all[0];
      if (f) f.focus({ preventScroll: true });
    });
  }
  function buildToolbar(items) {
    const er = editReason();
    const design = er === true ? false : er;
    if (items.length > 1) {
      const fields = items[0].kind === 'field';
      return [
        mtBtn({ icon: 'grid', label: 'Align', caret: true, menu: true, title: 'Align and arrange', disabled: design, onClick: (e, b) => alignMenu(b) }),
        fields ? mtBtn({ label: 'Arrange in region…', title: 'Arrange the selected fields in a region you drag', disabled: design, onClick: () => Studio.run('arrange.region') }) : null,
        mtSep(),
        mtBtn({ icon: 'duplicate', title: fields ? 'Duplicate fields for new signatories' : 'Duplicate', kbd: 'Ctrl+D', disabled: design, onClick: () => duplicateSel() }),
        mtSep(),
        mtBtn({ icon: 'remove', title: fields ? 'Remove fields' : 'Remove layers', kbd: 'Del', className: 'is-remove', disabled: design, onClick: () => removeSel() })
      ].filter(Boolean);
    }
    const it = items[0];
    if (it.kind === 'field') return it.signed ? tbSigned(it, design) : tbField(it, design);
    const l = it.layer;
    if (design && /on air/i.test(design)) return [];
    const lockedLayer = l.locked ? 'This layer is locked. Unlock it in the Layers list.' : false;
    const d2 = design || lockedLayer;
    const common = [mtSep(),
      mtBtn({ icon: 'duplicate', title: 'Duplicate', kbd: 'Ctrl+D', disabled: design, onClick: () => duplicateSel() }),
      mtBtn({ icon: 'grid', caret: true, menu: true, title: 'Align and arrange', disabled: d2, onClick: (e, b) => alignMenu(b) }),
      mtSep(),
      mtBtn({ icon: 'remove', title: 'Remove layer', kbd: 'Del', className: 'is-remove', disabled: d2, onClick: () => removeSel() })];
    if (l.type === 'text') return tbText(it, d2).concat(common);
    if (l.type === 'image') return tbImage(it, d2).concat(common);
    return tbShape(it, d2).concat(common);
  }
  function tbField(it, design) {
    const live = liveReason(), lr = live === true ? false : live;
    const devs = devicesList(), tablets = devs.filter(d => d.role === 'tablet');
    // The last remote device this operator used, while it is still connected (shared with Up next and the Inspector).
    const ld = Studio.lastDevice ? Studio.lastDevice() : null;
    const known = ld && ld.device !== 'studio' && ld.client ? devs.find(d => d.client === ld.client) || null : null;
    const sendReason = lr || (tablets.length || known ? false : 'No tablet paired. Pair one in Inspector › Show › Devices.');
    const knownName = known ? (known.role === 'kiosk' ? 'guest screen' : known.name) : '';
    const out = [
      mtBtn({ icon: 'edit', label: 'Sign here', primary: true, title: 'Sign here on this computer', disabled: lr, onClick: () => signHere(it.id) }),
      mtBtn({ icon: 'phone', label: known ? 'Send to ' + knownName : 'Send to tablet', title: known ? 'Send ' + M.displayName(st, it.s) + ' to ' + knownName : 'Send ' + M.displayName(st, it.s) + ' to the first free tablet',
        disabled: sendReason, onClick: () => sendTo(it.id, known) }),
      mtBtn({ caret: true, menu: true, title: 'Choose a guest screen', className: 'sg-cv-mt-caret', disabled: lr || (devs.length ? false : 'No tablet paired. Pair one in Inspector › Show › Devices.'), onClick: (e, b) => deviceMenu(b, it.id) })
    ];
    if (design && /on air/i.test(design)) return out;            // locked on air: live actions only
    return out.concat([mtSep(),
      mtBtn({ icon: 'duplicate', title: 'Duplicate field for a new signatory', kbd: 'Ctrl+D', disabled: design, onClick: () => duplicateSel() }),
      mtBtn({ icon: 'grid', caret: true, menu: true, title: 'Align and arrange', disabled: design, onClick: (e, b) => alignMenu(b) }),
      mtSep(),
      mtBtn({ icon: 'remove', title: 'Remove field', kbd: 'Del', className: 'is-remove', disabled: design, onClick: () => removeSel() })]);
  }
  function tbSigned(it, design) {
    const live = Studio.status.ok ? false : 'Offline';
    return [
      mtBtn({ label: 'Clear signature…', className: 'is-danger-text', title: 'Clear ' + M.displayName(st, it.s) + "'s signature", disabled: live, onClick: () => clearSignature(it.id) }),
      it.lockedSigned
        ? mtBtn({ icon: 'unlocked', label: 'Unlock', title: 'Unlock the signed field to move it', disabled: design, onClick: () => unlockSigned(it.id) })
        : mtBtn({ icon: 'locked', label: 'Lock', title: 'Lock the signed field', onClick: () => setSignedUnlocked(it.id, false) }),
      mtSep(),
      mtBtn({ icon: 'grid', caret: true, menu: true, title: 'Align and arrange', disabled: design || (it.lockedSigned ? 'Signed fields are locked. Unlock to adjust.' : false), onClick: (e, b) => alignMenu(b) })
    ];
  }
  function tbText(it, design) {
    const l = it.layer, f = SS.FONTS[l.font] || SS.FONTS.sans, weight = l.weight || f.weight;
    const size = ui.number({ value: Math.round(units.sizeToPt(l.size || 0.05, st) * 10) / 10, unit: 'pt', min: 2, max: 999, decimals: 0, ariaLabel: 'Text size in points', className: 'sg-cv-mt-size',
      onCommit: v => setLayerProps(it, { size: units.ptToSize(v, st) }, 'Text size') });
    size.input.style.width = '30px';
    if (design) size.setDisabled(design);
    size.addEventListener('pointerdown', e => e.stopPropagation());
    return [
      mtBtn({ icon: 'text', label: 'Edit text', title: 'Edit text', kbd: 'Enter', disabled: design, onClick: () => editText(it.id) }),
      mtBtn({ label: f.label, font: f, caret: true, menu: true, title: 'Font', className: 'sg-cv-mt-font', disabled: design, onClick: (e, b) => fontMenu(b, it) }),
      size,
      mtBtn({ label: 'B', title: 'Bold', className: 'sg-cv-mt-b', pressed: weight >= 700, disabled: design, onClick: () => setLayerProps(it, { weight: weight >= 700 ? (f.weight >= 700 ? 400 : f.weight) : 700 }, weight >= 700 ? 'Regular weight' : 'Bold') }),
      mtBtn({ label: 'I', title: 'Italic', className: 'sg-cv-mt-i', pressed: !!l.italic, disabled: design, onClick: () => setLayerProps(it, { italic: !l.italic }, l.italic ? 'Upright' : 'Italic') }),
      mtBtn({ label: { left: 'Left', center: 'Centre', right: 'Right' }[l.align || 'center'], caret: true, menu: true, title: 'Text alignment', disabled: design, onClick: (e, b) => ui.menu(b, [
        ['left', 'Left'], ['center', 'Centre'], ['right', 'Right']].map(a => ({ label: a[1], checked: (l.align || 'center') === a[0], run: () => setLayerProps(it, { align: a[0] }, 'Align text ' + a[1].toLowerCase()) }))) })
    ];
  }
  function tbImage(it, design) {
    const l = it.layer, fit = l.fit || 'cover';
    return [
      mtBtn({ icon: 'image', label: 'Replace…', title: 'Replace the image with another from the library', menu: true, disabled: design, onClick: (e, b) => replaceMenu(b, it) }),
      mtBtn({ label: { cover: 'Cover', contain: 'Contain', stretch: 'Stretch' }[fit] || 'Cover', caret: true, menu: true, title: 'Fit', disabled: design, onClick: (e, b) => ui.menu(b, [
        ['cover', 'Cover', 'Fills the box and crops'], ['contain', 'Contain', 'Shows the whole image'], ['stretch', 'Stretch', 'Fills the box exactly']].map(a => ({
        label: a[1], detail: a[2], checked: fit === a[0], run: () => setLayerProps(it, { fit: a[0] }, 'Fit: ' + a[1]) }))) }),
      mtBtn({ icon: 'crop', label: 'Adjust crop', title: fit === 'cover' ? 'Adjust crop' : 'Crop works with Cover', kbd: 'Enter', disabled: design || (fit === 'cover' ? false : 'Crop works with Cover. Choose Fit › Cover first.'), onClick: () => startCrop(it.id) })
    ];
  }
  function tbShape(it, design) {
    const l = it.layer, line = l.shape === 'line', pal = () => paletteColours();
    const out = [];
    if (!line) {
      const fill = ui.colour({ value: l.fill || '#FFFFFF', palette: pal, title: 'Fill colour', ariaLabel: 'Fill colour', onChange: c => setLayerProps(it, { fill: c }, 'Fill colour') });
      fill.classList.add('sg-cv-mt-swatch');
      if (design) fill.setDisabled(design);
      out.push(fill);
    }
    const stroke = ui.colour({ value: l.stroke || '#1B2333', palette: pal, title: line ? 'Line colour' : 'Stroke colour', ariaLabel: line ? 'Line colour' : 'Stroke colour',
      onChange: c => setLayerProps(it, Object.assign({ stroke: c }, l.strokeWidth ? {} : { strokeWidth: 0.003 }), line ? 'Line colour' : 'Stroke colour') });
    stroke.classList.add('sg-cv-mt-swatch', 'is-stroke');
    if (design) stroke.setDisabled(design);
    out.push(stroke);
    return out;
  }
  function paletteColours() {
    const p = pageObj(), out = [];
    const add = c => { if (c && /^#[0-9a-f]{6}$/i.test(c) && !out.includes(c.toUpperCase())) out.push(c.toUpperCase()); };
    if (p) { add(p.bg); add(p.frameColor); p.layers.forEach(l => { add(l.color); add(l.fill); add(l.stroke); }); }
    return out.slice(0, 8);
  }
  function fontMenu(anchor, it) {
    const keys = Object.keys(SS.FONTS), cur = it.layer.font || 'sans';
    const m = ui.menu(anchor, keys.map(k => ({ label: SS.FONTS[k].label, checked: cur === k, run: () => setLayerProps(it, { font: k }, 'Font: ' + SS.FONTS[k].label) })), { className: 'sg-cv-fontmenu' });
    if (m.el) m.el.querySelectorAll('.dd-item .sg-mi-label').forEach((n, i) => { const f = SS.FONTS[keys[i]]; n.style.fontFamily = f.family; n.style.fontWeight = f.weight; n.style.fontSize = '13px'; });
  }
  function replaceMenu(anchor, it) {
    const media = st.content.media.filter(m => m.kind === 'image');
    const items = media.length ? media.slice(0, 40).map(m => ({ label: m.name || 'Image', detail: m.w && m.h ? m.w + ' × ' + m.h + ' px' : '', checked: m.id === it.layer.mediaId,
      run: () => setLayerProps(it, { mediaId: m.id }, 'Replace image') })) : [{ header: 'No images in the library' }];
    items.push({ sep: true }, { label: 'Import images…', cmd: 'file.import', arg: { kind: 'image' } });
    ui.menu(anchor, items);
  }
  function deviceMenu(anchor, id) {
    const devs = devicesList();
    const items = [{ label: 'First free tablet', detail: devs.some(d => d.role === 'tablet') ? '' : 'None connected', disabled: devs.some(d => d.role === 'tablet') ? false : 'No tablet paired. Pair one in Inspector › Show › Devices.', run: () => sendTo(id, null) }];
    if (devs.length) items.push({ sep: true });
    devs.forEach(d => items.push({ label: d.role === 'kiosk' ? 'Guest screen on this PC' : d.name, detail: d.label && d.label !== d.name ? d.label : '', icon: d.role === 'kiosk' ? 'screen' : 'phone',
      disabled: d.signing ? 'This screen is in use.' : false, run: () => sendTo(id, d) }));
    items.push({ sep: true }, { label: 'Sign here on this PC', icon: 'edit', run: () => signHere(id) });
    ui.menu(anchor, items);
  }
  function alignMenu(anchor) {
    const items = selItems(), n = items.length, fields = items.length && items[0].kind === 'field';
    const list = [
      { header: n > 1 ? 'Align to the selection' : 'Align to the page' },
      { label: 'Left', cmd: 'arrange.align', arg: 'left', kbd: 'Alt+A' },
      { label: 'Centre', cmd: 'arrange.align', arg: 'centre', kbd: 'Alt+H' },
      { label: 'Right', cmd: 'arrange.align', arg: 'right', kbd: 'Alt+D' },
      { sep: true },
      { label: 'Top', cmd: 'arrange.align', arg: 'top', kbd: 'Alt+W' },
      { label: 'Middle', cmd: 'arrange.align', arg: 'middle', kbd: 'Alt+V' },
      { label: 'Bottom', cmd: 'arrange.align', arg: 'bottom', kbd: 'Alt+S' },
      { sep: true },
      { label: 'Distribute horizontally', cmd: 'arrange.distribute', arg: 'h' },
      { label: 'Distribute vertically', cmd: 'arrange.distribute', arg: 'v' }
    ];
    if (fields) list.push({ sep: true }, { label: 'Arrange in region…', cmd: 'arrange.region' }, { label: 'Re-arrange fields on this page', cmd: 'arrange.rearrange' });
    else list.push({ sep: true },
      { label: 'Bring forward', cmd: 'arrange.order', arg: 'forward', kbd: 'Ctrl+]' }, { label: 'Send backward', cmd: 'arrange.order', arg: 'backward', kbd: 'Ctrl+[' },
      { label: 'Bring to front', cmd: 'arrange.order', arg: 'front', kbd: 'Ctrl+Shift+]' }, { label: 'Send to back', cmd: 'arrange.order', arg: 'back', kbd: 'Ctrl+Shift+[' });
    ui.menu(anchor, list);
  }
  function templateMenu(anchor) {
    const keys = Object.keys(SS.TEMPLATES).filter(k => k !== 'blank' && k !== 'artwork');
    // The Templates gallery comes first: every design in the template folders, used for this blank page.
    // Built-in designs are named by their look, not as certificates (they apply to any page).
    const all = [{ label: 'All templates…', cmd: 'gallery.open', arg: { use: 'replace' }, kbd: 'Ctrl+Shift+G' }, { sep: true }, { header: 'Built-in designs' }];
    ui.menu(anchor, all.concat(keys.map(k => ({ label: SS.TEMPLATES[k].label.replace(/\s+certificate$/i, ''), detail: SS.TEMPLATES[k].detail, run: () => applyTemplate(k) }))));
  }

  /* ================================================================ document bar */
  function paintBar() {
    if (!dom.bar) return;
    const has = !!st;
    dom.root.classList.toggle('is-empty', !has);
    if (!has) { dom.pageNum.textContent = ''; dom.pageName.textContent = ''; dom.stats.textContent = ''; dom.air.replaceChildren(); dom.lockBtn.remove(); return; }
    const pages = st.content.pages, i = pIndex(), page = pageObj();
    dom.pageNum.textContent = pages.length ? 'Page ' + (i + 1) + ' of ' + pages.length : 'No pages';
    dom.prev.setDisabled(i > 0 ? false : 'This is the first page');
    dom.next.setDisabled(i >= 0 && i < pages.length - 1 ? false : 'This is the last page');
    if (!dom.pageName.querySelector('input')) dom.pageName.textContent = page ? page.name || 'Page' : '';
    dom.pageName.hidden = !page;
    const fields = page ? M.onPage(st, page.id) : [], signed = fields.filter(s => s.signature).length;
    dom.stats.textContent = fields.length ? plural(fields.length, 'field') + ' · ' + signed + ' signed' : 'No fields on this page';
    const oa = Studio.onAir, here = !!oa.current, live = Studio.channel === 'live', lockable = Studio.prefs.get('lockOnAir');
    dom.bar.classList.toggle('is-onair', here && live);
    dom.air.replaceChildren();
    if (here) {
      dom.air.append(live ? ui.plate('onair') : ui.plate('pgm', 'PGM · REHEARSAL'));
      if (live) dom.air.append(h('span', 'sg-cv-air-text', { text: 'Changes show on the live output' }));
      if (lockable) {
        const locked = Studio.isLocked(pageId);
        dom.lockBtn.replaceChildren(icon(locked ? 'locked' : 'unlocked'), h('span', 'sg-btn-label', { text: locked ? 'Locked' : 'Unlocked' }));
        dom.lockBtn.classList.toggle('is-unlocked', !locked);
        dom.lockBtn.title = locked ? 'Design changes to this page are refused while it is on air. Click to unlock.' : 'Design changes reach the audience at once. Click to lock.';
        dom.lockBtn.setAttribute('aria-pressed', String(locked));
        dom.air.append(dom.lockBtn);
      }
    }
    const offline = !Studio.status.ok;
    dom.bar.classList.toggle('is-offline', offline);
    dom.stage.setAttribute('aria-label', page ? 'Document page ' + (i + 1) + ' of ' + pages.length + ': ' + (page.name || 'Page') : 'Document');
  }
  function renamePageInline() {
    const page = pageObj();
    if (!page || dom.pageName.querySelector('input')) return;
    const er = editReason();
    if (er !== true) { refuse(er); return; }
    const input = h('input', 'sg-input sg-cv-pagename-input', { type: 'text', value: page.name || '', 'aria-label': 'Page name', spellcheck: 'false' });
    const done = ok => {
      if (!input.isConnected) return;
      const v = input.value.trim();
      input.remove();
      dom.pageName.textContent = page.name || 'Page';
      if (ok && v && v !== page.name) Studio.commit('Rename page', [OPS.set(['content', 'pages', pIndex(), 'name'], v)]);
      invalidate(F.BAR);
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } });
    input.addEventListener('blur', () => done(true));
    input.addEventListener('click', e => e.stopPropagation());
    dom.pageName.replaceChildren(input);
    input.focus(); input.select();
  }

  /* ================================================================ rulers and guides */
  function cycleRulerUnit() {
    rulerUnit = rulerUnit === 'mm' ? 'in' : rulerUnit === 'in' ? 'px' : 'mm';
    const name = { mm: 'millimetres', in: 'inches', px: 'pixels at ' + (st ? st.doc.dpi : 300) + ' dpi' }[rulerUnit];
    dom.corner.textContent = rulerUnit;
    dom.corner.title = 'Ruler units: ' + name + '. Click to change.';
    try { U.store.set('showave.signing.rulerUnit', rulerUnit); } catch (e) { /* session only */ }
    invalidate(F.RULER);
  }
  function unitPer() { const u = RULER_STEPS[rulerUnit]; return rulerUnit === 'px' ? 25.4 / (st ? st.doc.dpi : 300) : u.per; }
  function renderRulers() {
    if (!dom.rulerH) return;
    dom.corner.textContent = rulerUnit;
    if (!Studio.view.rulers) return;
    drawRuler(dom.rulerH, true);
    drawRuler(dom.rulerV, false);
  }
  function drawRuler(c, X) {
    const len = X ? V.W : V.H, T = 18, d = V.dpr;
    const cw = X ? len : T, chh = X ? T : len;
    if (!cw || !chh) return;
    sizeCanvasCss(c, cw, chh);
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = theme.head; g.fillRect(0, 0, c.width, c.height);
    const hasPage = st && pageObj();
    const P = hasPage ? pageRect() : null;
    const along = v => Math.round(v * d);                    // device px along the ruler
    const fill = (a, b, colour, alpha) => { g.save(); g.globalAlpha = alpha == null ? 1 : alpha; g.fillStyle = colour; if (X) g.fillRect(along(a), 0, along(b) - along(a), c.height); else g.fillRect(0, along(a), c.width, along(b) - along(a)); g.restore(); };
    const tickAt = (v, len2, colour) => {
      const p = along(v) + 0.5, w = Math.max(1, Math.round(d));
      g.fillStyle = colour;
      if (X) g.fillRect(Math.floor(p), c.height - Math.round(len2 * d), w, Math.round(len2 * d));
      else g.fillRect(c.width - Math.round(len2 * d), Math.floor(p), Math.round(len2 * d), w);
    };
    if (P) {
      const a = X ? P.x : P.y, b = a + (X ? P.w : P.h);
      fill(a, b, theme.panel2);
      // selection extent: 18 % accent band with 1 px accent ends
      const items = selItems();
      if (items.length && !editing) {
        const u = unionOf(items.map(it => boxOf(it, P)));
        const s0 = X ? u.x : u.y, s1 = s0 + (X ? u.w : u.h);
        fill(s0, s1, theme.accent, 0.18);
        tickAt(s0, T, theme.accent); tickAt(s1 - 1 / d, T, theme.accent);
      }
      // ticks and numerals
      const per = unitPer(), k = mmPx() * per;                 // css px per unit
      const U2 = RULER_STEPS[rulerUnit];
      const major = U2.steps.find(s => s * k >= 48) || U2.steps[U2.steps.length - 1];
      const minor = [10, 5, 2].map(div => major / div).find(s => s * k >= 6) || null;
      const origin = a, v0 = (0 - origin) / k, v1 = (len - origin) / k;
      const step = minor || major;
      const i0 = Math.floor(v0 / step), i1 = Math.ceil(v1 / step);
      if (i1 - i0 < 4000) {
        g.font = '500 ' + 9 * d + 'px ' + theme.font;
        g.textBaseline = 'alphabetic';
        for (let i = i0; i <= i1; i++) {
          const val = i * step, pos = origin + val * k;
          const isMajor = Math.abs(val / major - Math.round(val / major)) < 1e-6;
          const isMid = !isMajor && Math.abs((val * 2) / major - Math.round((val * 2) / major)) < 1e-6;
          tickAt(pos, isMajor ? T : isMid ? 7 : 4, theme.n700);
          if (isMajor) {
            const label = fmtRuler(val);
            g.fillStyle = theme.n500;
            if (X) g.fillText(label, along(pos) + 2 * d + 1, 9 * d);
            else { const tw = g.measureText(label).width; g.save(); g.translate(9 * d, along(pos) + 2 * d + 1 + tw); g.rotate(-Math.PI / 2); g.fillText(label, 0, 0); g.restore(); }
          }
        }
      }
      // guides on the ruler (grab them here or on the page)
      if (Studio.view.guides) {
        const gd = guidesMm(), list = X ? gd.x : gd.y, km = mmPx();
        list.forEach((v, i) => { const hov = hoverGuide && hoverGuide.axis === (X ? 'x' : 'y') && hoverGuide.index === i; g.save(); g.globalAlpha = hov ? 1 : 0.55; tickAt(origin + v * km, T, theme.accent); g.restore(); });
      }
      // pointer hairline
      if (pointer && pointerIn) tickAt(X ? pointer.x : pointer.y, T, theme.accent);
    }
    // the 1 px edge towards the stage
    g.fillStyle = theme.line;
    if (X) g.fillRect(0, c.height - Math.max(1, Math.round(d)), c.width, Math.max(1, Math.round(d)));
    else g.fillRect(c.width - Math.max(1, Math.round(d)), 0, Math.max(1, Math.round(d)), c.height);
  }
  function fmtRuler(v) {
    const r = Math.round(v * 1000) / 1000;
    return Number.isInteger(r) ? String(r) : String(r).replace(/^(-?)0\./, '$1.');
  }
  /* The top ruler shows vertical guides (x) and creates horizontal ones (y) when dragged down; the left ruler shows
     horizontal guides and creates vertical ones. A guide's tick on its ruler can be grabbed or double-clicked. */
  function rulerGuideAt(e, shown) {
    const gd = guidesMm(), P = pageRect(), k = mmPx(), pt = local(e);
    const at = shown === 'x' ? pt.x : pt.y, origin = shown === 'x' ? P.x : P.y;
    return gd[shown].findIndex(v => Math.abs(origin + v * k - at) <= 4);
  }
  function bindRulers() {
    const start = (e, shown, create) => {
      if (e.button !== 0 || !st || !pageObj()) return;
      e.preventDefault();
      if (e.detail > 1) return;                          // the second press of a double-click edits the position
      const er = editReason();
      if (er !== true) { refuse(er); return; }
      const near = Studio.view.guides ? rulerGuideAt(e, shown) : -1;
      if (!Studio.view.guides) Studio.setView({ guides: true });
      if (near >= 0) beginGuide(e, shown, near, e.currentTarget);
      else beginGuide(e, create, -1, e.currentTarget);
    };
    dom.rulerH.addEventListener('pointerdown', e => start(e, 'x', 'y'));
    dom.rulerV.addEventListener('pointerdown', e => start(e, 'y', 'x'));
    const hoverRuler = (e, shown) => {
      if (gesture || !st || !pageObj()) return;
      const i = Studio.view.guides ? rulerGuideAt(e, shown) : -1;
      const next = i >= 0 ? { axis: shown, index: i } : null;
      if (JSON.stringify(next) !== JSON.stringify(hoverGuide)) { hoverGuide = next; invalidate(F.OVER | F.RULER); }
      showRulerPill(next);
      e.currentTarget.style.cursor = i >= 0 ? (shown === 'x' ? 'col-resize' : 'row-resize') : shown === 'x' ? 's-resize' : 'e-resize';
      e.currentTarget.title = i >= 0 ? 'Drag to move the guide, back to its ruler to remove it, or double-click to type its position.'
        : shown === 'x' ? 'Drag down to add a horizontal guide.' : 'Drag right to add a vertical guide.';
    };
    dom.rulerH.addEventListener('pointermove', e => hoverRuler(e, 'x'));
    dom.rulerV.addEventListener('pointermove', e => hoverRuler(e, 'y'));
    [dom.rulerH, dom.rulerV].forEach(r => r.addEventListener('pointerleave', () => { if (!gesture && hoverGuide) { hoverGuide = null; showRulerPill(null); invalidate(F.OVER | F.RULER); } }));
    dom.rulerH.addEventListener('dblclick', e => editGuideAt(e, 'x'));
    dom.rulerV.addEventListener('dblclick', e => editGuideAt(e, 'y'));
  }
  function showRulerPill(gd2, value) {
    if (!gd2 || !st) { dom.rpill.hidden = true; return; }
    const v = value != null ? value : guidesMm()[gd2.axis][gd2.index];
    if (v == null) { dom.rpill.hidden = true; return; }
    const P = pageRect(), k = mmPx();
    dom.rpill.textContent = fmtGuide(v);
    dom.rpill.hidden = false;
    const w = dom.rpill.offsetWidth;
    if (gd2.axis === 'x') dom.rpill.style.transform = 'translate(' + Math.round(clamp(18 + P.x + v * k - w / 2, 18, 18 + V.W - w)) + 'px,1px)';
    else dom.rpill.style.transform = 'translate(19px,' + Math.round(clamp(18 + P.y + v * k - 8, 18, 18 + V.H - 16)) + 'px)';
  }
  function fmtGuide(mm) {
    if (rulerUnit === 'in') return (Math.round(mm / 25.4 * 1000) / 1000) + ' in';
    if (rulerUnit === 'px') return Math.round(mm / 25.4 * st.doc.dpi) + ' px';
    return fmtMm(mm) + ' mm';
  }
  function beginGuide(e, axis, index, captureEl) {
    gesture = { type: 'guide', axis, index, value: index >= 0 ? guidesMm()[axis][index] : null, pointerId: e.pointerId, el: captureEl, started: true };
    try { captureEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const move = ev => {
      const pt = local(ev), P = pageRect(), k = mmPx();
      let v = axis === 'x' ? (pt.x - P.x) / k : (pt.y - P.y) / k;
      v = Math.round(v * 10) / 10;
      const overRuler = axis === 'x' ? pt.x < 0 : pt.y < 0;
      gesture.value = overRuler ? null : clamp(v, 0, axis === 'x' ? st.doc.w : st.doc.h);
      gesture.readout = gesture.value == null ? null : fmtGuide(gesture.value);
      showRulerPill({ axis }, gesture.value);
      invalidate(F.OVER | F.RULER);
    };
    const up = () => {
      captureEl.removeEventListener('pointermove', move); captureEl.removeEventListener('pointerup', up); captureEl.removeEventListener('pointercancel', up);
      const g = gesture; gesture = null; showRulerPill(null);
      const gd = guidesMm(), list = gd[axis].slice();
      let label = null;
      if (g.index >= 0 && g.value == null) { list.splice(g.index, 1); label = 'Remove guide'; }
      else if (g.index >= 0 && g.value != null && g.value !== gd[axis][g.index]) { list[g.index] = g.value; label = 'Move guide'; }
      else if (g.index < 0 && g.value != null) { list.push(g.value); label = 'Add guide'; }
      if (label) { const next = Object.assign({}, gd, { [axis]: list }); Studio.commit(label, [OPS.set(['doc', 'guides'], next)]); }
      invalidate(F.OVER | F.RULER);
    };
    captureEl.addEventListener('pointermove', move); captureEl.addEventListener('pointerup', up); captureEl.addEventListener('pointercancel', up);
  }
  function editGuideAt(e, axis) {
    if (!st || !pageObj()) return;
    const gd = guidesMm(), P = pageRect(), k = mmPx(), pt = local(e);
    const at = axis === 'x' ? pt.x : pt.y, origin = axis === 'x' ? P.x : P.y;
    const i = gd[axis].findIndex(v => Math.abs(origin + v * k - at) <= 4);
    if (i < 0) return;
    const er = editReason();
    if (er !== true) { refuse(er); return; }
    const box = ui.number({ value: gd[axis][i], unit: 'mm', min: 0, max: axis === 'x' ? st.doc.w : st.doc.h, decimals: 1, ariaLabel: 'Guide position in millimetres',
      onCommit: v => { const list = guidesMm()[axis].slice(); list[i] = v; Studio.commit('Move guide', [OPS.set(['doc', 'guides'], Object.assign({}, guidesMm(), { [axis]: list }))]); } });
    box.classList.add('sg-cv-guide-edit');
    const pos = origin + gd[axis][i] * k;
    box.style.transform = axis === 'x' ? 'translate(' + Math.round(clamp(18 + pos - 40, 18, 18 + V.W - 82)) + 'px,0)' : 'translate(0,' + Math.round(clamp(18 + pos - 10, 18, 18 + V.H - 20)) + 'px)';
    dom.body.append(box);
    const close = () => { box.remove(); focusStage(); };
    box.input.addEventListener('keydown', ev => { if (ev.key === 'Enter') setTimeout(close, 0); else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } });
    box.input.addEventListener('blur', () => setTimeout(() => { if (box.isConnected) close(); }, 0));
    box.input.focus();
  }
  function hitGuide(pt) {
    if (!Studio.view.guides) return null;
    const gd = guidesMm(), P = pageRect(), k = mmPx();
    let i = gd.x.findIndex(v => v >= 0 && v <= st.doc.w && Math.abs(P.x + v * k - pt.x) <= 3);
    if (i >= 0) return { axis: 'x', index: i };
    i = gd.y.findIndex(v => v >= 0 && v <= st.doc.h && Math.abs(P.y + v * k - pt.y) <= 3);
    return i >= 0 ? { axis: 'y', index: i } : null;
  }

  /* ================================================================ hit testing */
  function local(e) { const r = dom.viewport.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function focusStage() { if (dom.stage && D().activeElement !== dom.stage) dom.stage.focus({ preventScroll: true, focusVisible: false }); }
  function capture(id) { try { dom.stage.setPointerCapture(id); } catch (e) { /* synthetic or ended pointer */ } }
  function hitTest(pt, o) {
    o = o || {};
    const P = pageRect(), page = pageObj();
    if (!page) return null;
    const fs = fieldsHere();
    for (let i = fs.length - 1; i >= 0; i--) {
      const b = boxOf(fs[i], P);
      const g = b.w < 16 || b.h < 16 ? 6 : 0;
      if (inside(pt, grow(b, g))) return fs[i];
    }
    for (let i = page.layers.length - 1; i >= 0; i--) {
      const l = page.layers[i];
      if (l.hidden || (l.locked && !o.ctrl)) continue;
      const it = layerItem(l.id), b = boxOf(it, P);
      const thin = l.type === 'shape' && l.shape === 'line' ? Math.max(0, 5 - b.h / 2) : b.w < 16 || b.h < 16 ? 6 : 0;
      if (inside(pt, grow(b, l.type === 'shape' && l.shape === 'line' ? 0 : thin, thin))) return it;
    }
    return null;
  }
  function hitHandle(pt, e) {
    const items = selItems();
    if (items.length !== 1 || gesture) return null;
    const it = items[0], b = boxOf(it);
    const hs = handlesFor(it, b);
    if (!hs.length) return null;
    const r = touchy(e) ? 11 : 7, pts = handlePoints(b);
    for (const k of hs) { const p = pts[k]; if (Math.abs(pt.x - p[0]) <= r && Math.abs(pt.y - p[1]) <= r) return { handle: k, item: it, box: b }; }
    return null;
  }

  /* ================================================================ stage input */
  function bindStage() {
    const s = dom.stage;
    s.addEventListener('pointerdown', onPointerDown);
    s.addEventListener('pointermove', onPointerMove);
    s.addEventListener('pointerup', onPointerUp);
    s.addEventListener('pointercancel', e => onPointerUp(e, true));
    s.addEventListener('lostpointercapture', e => { if (gesture && gesture.pointerId === e.pointerId && gesture.type !== 'guide') onPointerUp(e, true); });
    s.addEventListener('pointerenter', () => { pointerIn = true; });
    s.addEventListener('pointerleave', () => {
      pointerIn = false;
      if (!gesture) { if (hover) { hover = null; invalidate(F.OVER | F.CHROME); } Studio.setPointer(null); pointer = null; measure = null; invalidate(F.RULER | F.OVER | F.CHROME); }
    });
    s.addEventListener('dblclick', onDblClick);
    s.addEventListener('wheel', onWheel, { passive: false });
    s.addEventListener('keydown', onKeyDown);
    s.addEventListener('keyup', onKeyUp);
    s.addEventListener('contextmenu', onContextMenu);
    s.addEventListener('blur', () => { if (spaceDown) { spaceDown = false; updateCursor(); } });
    s.addEventListener('focus', () => { tabLeaves = false; });
    // Space-hold Hand and Alt measure also work while the pointer is over the page and focus is not in a field.
    const docKey = e => {
      if (e.target === s || !pointerIn || isEditable(e.target) || (pad && pad.root && pad.root.contains(e.target))) return;
      const a = D().activeElement;
      if (a && a !== D().body && !dom.root.contains(a)) return;   // a focused control elsewhere keeps its keys
      if (e.type === 'keydown') onKeyDown(e, true); else onKeyUp(e);
    };
    const d = D();
    d.addEventListener('keydown', docKey);
    d.addEventListener('keyup', docKey);
    const blur = () => { spaceDown = false; altDown = false; measure = null; updateCursor(); invalidate(F.OVER | F.CHROME); };
    Win().addEventListener('blur', blur);
    winOffs.push(() => { d.removeEventListener('keydown', docKey); d.removeEventListener('keyup', docKey); Win().removeEventListener('blur', blur); });
  }
  function isEditable(t) {
    if (!t || t.nodeType !== 1) return false;
    if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
    return t.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color', 'submit'].includes((t.type || '').toLowerCase());
  }
  function onPointerDown(e) {
    if (!st || !pageObj() || pad) return;
    if (e.button !== 0 && e.button !== 1) return;
    const pt = local(e);
    focusStage();
    ui.closeMenus(D());
    if (editing) { finishEdit(true); return; }
    if (e.button === 1 || spaceDown || Studio.tool === 'hand') { e.preventDefault(); startPan(e, pt); return; }
    if (regionMode) { startRect(e, pt, 'region'); return; }
    if (crop) {
      const it = layerItem(crop.id);
      if (it && inside(pt, cropArea(it))) { startCropDrag(e, pt, it); return; }
      finishCrop(true);
      return;
    }
    const t = Studio.tool;
    if (t === 'text' || t === 'field' || t === 'rect' || t === 'ellipse' || t === 'line') { startRect(e, pt, 'create', t); return; }
    const hd = hitHandle(pt, e);
    if (hd) { startResize(e, pt, hd); return; }
    const hit = hitTest(pt, { ctrl: e.ctrlKey || e.metaKey });
    if (hit) { pressItem(e, pt, hit); return; }
    const gd = hitGuide(pt);
    if (gd) {
      const er = editReason();
      if (er !== true) { refuse(er); return; }
      beginGuide(e, gd.axis, gd.index, dom.stage);
      return;
    }
    startRect(e, pt, 'marquee');
  }
  function onPointerMove(e) {
    const pt = local(e);
    if (st && pageObj()) {
      const P = pageRect();
      pointer = pt;
      if (inside(pt, P)) Studio.setPointer({ x: toMm(pt.x - P.x), y: toMm(pt.y - P.y) }); else Studio.setPointer(null);
      invalidate(F.RULER);
    }
    if (gesture && gesture.pointerId === e.pointerId && gesture.type !== 'guide') { gestureMove(e, pt); return; }
    if (gesture || !st || !pageObj() || pad) return;
    // Hover: handles, objects, guides; and Alt measuring
    const hd = hitHandle(pt, e);
    hoverHandle = hd ? hd.handle : null;
    const hit = hd ? null : hitTest(pt, { ctrl: e.ctrlKey || e.metaKey });
    const next = hit ? { kind: hit.kind, id: hit.id } : null;
    const gdh = !hit && !hd ? hitGuide(pt) : null;
    const changed = JSON.stringify(next) !== JSON.stringify(hover) || JSON.stringify(gdh) !== JSON.stringify(hoverGuide);
    hover = next; hoverGuide = gdh;
    altDown = e.altKey;
    updateMeasure(pt);
    updateCursor(pt, hd, hit, gdh);
    if (changed || measure) invalidate(F.OVER | F.CHROME | F.RULER);
  }
  function updateCursor(pt, hd, hit, gdh) {
    if (!dom.stage) return;
    let c = TOOL_CURSOR[Studio.tool] || 'default';
    if (spaceDown || Studio.tool === 'hand') c = gesture && gesture.type === 'pan' ? 'grabbing' : 'grab';
    else if (regionMode) c = 'crosshair';
    else if (crop) c = 'move';
    else if (Studio.tool === 'select' && pt) {
      if (hd) c = CURSOR[hd.handle];
      else if (hit) { const sel = Studio.selection; c = sel.kind === hit.kind && sel.ids.includes(hit.id) && editReason() === true ? 'move' : 'default'; }
      else if (gdh) c = gdh.axis === 'x' ? 'col-resize' : 'row-resize';
    }
    if (gesture && gesture.type === 'resize') c = CURSOR[gesture.handle];
    else if (gesture && gesture.type === 'move' && gesture.started) c = 'move';
    dom.stage.style.cursor = c;
  }
  function onPointerUp(e, cancelled) {
    if (!gesture || gesture.pointerId !== e.pointerId || gesture.type === 'guide') return;
    const g = gesture;
    try { dom.stage.releasePointerCapture(e.pointerId); } catch (err) { /* released */ }
    if (g.type === 'pan') { gesture = null; updateCursor(local(e)); viewChanged(false); return; }
    if (g.type === 'move') endMove(g, cancelled);
    else if (g.type === 'resize') endResize(g, cancelled);
    else if (g.type === 'rect') endRect(g, e, cancelled);
    else if (g.type === 'crop') endCropDrag(g, cancelled);
    else gesture = null;
    updateCursor(local(e));
  }
  function gestureMove(e, pt) {
    const g = gesture;
    if (g.type === 'pan') { V.px = g.px0 + pt.x - g.start.x; V.py = g.py0 + pt.y - g.start.y; V.fit = null; clampPan(); viewChanged(false); return; }
    if (!g.started) {
      const thr = touchy(e) ? 8 : 4;
      if (Math.hypot(pt.x - g.start.x, pt.y - g.start.y) < thr) return;
      g.started = true;
      if (g.type === 'move' && !beginMove(g)) return;
      if (g.type === 'resize' && !beginResize(g)) return;
    }
    if (g.type === 'move') moveUpdate(g, pt, e);
    else if (g.type === 'resize') resizeUpdate(g, pt, e);
    else if (g.type === 'rect') rectUpdate(g, pt, e);
    else if (g.type === 'crop') cropUpdate(g, pt);
  }
  function onDblClick(e) {
    if (!st || pad || editing) return;
    const it = hitTest(local(e), { ctrl: e.ctrlKey || e.metaKey });
    if (!it || it.kind !== 'layer') return;
    if (it.layer.type === 'text') editText(it.id);
    else if (it.layer.type === 'image' && (it.layer.fit || 'cover') === 'cover') startCrop(it.id);
  }
  function onWheel(e) {
    if (!st || !pageObj() || pad) return;
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? V.H : 1;
    if (e.ctrlKey || e.metaKey) {
      const f = clamp(Math.exp(-e.deltaY * k * 0.0022), 0.5, 2);
      setZoomAt(V.zoom * f, local(e));
      return;
    }
    if (e.shiftKey) V.px -= (e.deltaY || e.deltaX) * k;
    else { V.px -= e.deltaX * k; V.py -= e.deltaY * k; }
    V.fit = null;
    clampPan();
    viewChanged(false);
  }
  function onContextMenu(e) {
    if (!st || !pageObj() || pad) return;
    e.preventDefault();
    const pt = local(e), hit = hitTest(pt, { ctrl: true });
    if (hit && !(Studio.selection.kind === hit.kind && Studio.selection.ids.includes(hit.id))) Studio.select({ kind: hit.kind, id: hit.id }, { source: 'canvas' });
    const items = selItems(), fields = items.length && items[0].kind === 'field';
    const list = [];
    if (items.length === 1 && fields && !items[0].signed) list.push({ label: 'Sign here', icon: 'edit', disabled: liveReason() === true ? false : liveReason(), run: () => signHere(items[0].id) });
    if (items.length === 1 && !fields && items[0].layer.type === 'text') list.push({ label: 'Edit text', kbd: 'Enter', run: () => editText(items[0].id) });
    if (list.length) list.push({ sep: true });
    list.push({ label: 'Copy', cmd: 'edit.copy', kbd: 'Ctrl+C' }, { label: 'Paste', cmd: 'edit.paste', kbd: 'Ctrl+V' }, { label: 'Duplicate', cmd: 'edit.duplicate', kbd: 'Ctrl+D' }, { label: 'Delete', cmd: 'edit.delete', kbd: 'Del' },
      { sep: true }, { label: 'Align', sub: () => ['left', 'centre', 'right', 'top', 'middle', 'bottom'].map(a => ({ label: a[0].toUpperCase() + a.slice(1), cmd: 'arrange.align', arg: a })) });
    if (!fields && items.length) list.push({ label: 'Order', sub: [{ label: 'Bring forward', cmd: 'arrange.order', arg: 'forward', kbd: 'Ctrl+]' }, { label: 'Send backward', cmd: 'arrange.order', arg: 'backward', kbd: 'Ctrl+[' },
      { label: 'Bring to front', cmd: 'arrange.order', arg: 'front', kbd: 'Ctrl+Shift+]' }, { label: 'Send to back', cmd: 'arrange.order', arg: 'back', kbd: 'Ctrl+Shift+[' }] });
    list.push({ sep: true }, { label: 'Select all fields on page', cmd: 'edit.selectAll', kbd: 'Ctrl+A' }, { label: 'Zoom to fit', cmd: 'zoom.fit', kbd: 'Ctrl+0' });
    ui.menu({ x: e.clientX, y: e.clientY, doc: D() }, list, { focusFirst: false });
  }

  /* ---- keyboard (canvas scope) ---- */
  function onKeyDown(e, fromDoc) {
    if (!st || pad) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === ' ' && !ctrl && !e.altKey) { e.preventDefault(); if (!spaceDown) { spaceDown = true; updateCursor(); } return; }
    if (k === 'Alt') { altDown = true; if (pointer) { updateMeasure(pointer); invalidate(F.OVER | F.CHROME); } return; }
    if (fromDoc || !pageObj()) return;
    if (editing) return;
    const sel = Studio.selection;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      if (!selItems().length) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      nudgeBy(k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0);
      return;
    }
    if (k === 'Tab' && !ctrl && !e.altKey) {
      const list = M.list(st).filter(s => s.marker && M.page(st, s.marker.page));
      if (!list.length) return;
      const cur = sel.kind === 'field' ? list.findIndex(s => s.id === sel.id) : -1;
      // Tab leaves the canvas after the last field (Shift+Tab before the first) and after Esc cleared the selection,
      // so the canvas is never a keyboard trap (WCAG 2.1.2; the stage's description says so).
      if (cur < 0 ? tabLeaves : (e.shiftKey ? cur === 0 : cur === list.length - 1)) { tabLeaves = false; return; }
      e.preventDefault();
      const n = list[cur < 0 ? (e.shiftKey ? list.length - 1 : 0) : cur + (e.shiftKey ? -1 : 1)];
      tabLeaves = false;
      Studio.select({ kind: 'field', id: n.id }, { source: 'canvas' });
      reveal({ kind: 'field', id: n.id });
      Studio.announce(num(n.id) + ' ' + M.displayName(st, n) + ', ' + { waiting: 'waiting', signing: 'signing now', signed: 'signed' }[M.status(st, n)]);
      return;
    }
    if (k === 'Enter' && !ctrl) {
      const items = selItems();
      if (items.length !== 1 || items[0].kind !== 'layer') { if (items.length) e.preventDefault(); return; }
      e.preventDefault();
      if (items[0].layer.type === 'text') editText(items[0].id);
      else if (items[0].layer.type === 'image') startCrop(items[0].id);
      return;
    }
    if (k === 'Escape') {
      if (gesture) { e.preventDefault(); cancelGesture(); return; }
      if (crop) { e.preventDefault(); finishCrop(true); return; }
      if (regionMode) { e.preventDefault(); regionMode = null; updateCursor(); invalidate(F.OVER | F.CHROME); return; }
      if (sel.kind) { e.preventDefault(); Studio.select(null, { source: 'canvas' }); }
      tabLeaves = true;
      return;
    }
    if ((k === 'Delete' || k === 'Backspace') && !ctrl) { if (selItems().length) { e.preventDefault(); removeSel(); } return; }
    if (k === 'F10' && e.altKey) { e.preventDefault(); focusToolbar(); return; }
    if (ctrl && !e.altKey) {
      const ch = (k || '').toLowerCase();
      if (ch === 'd') { e.preventDefault(); Studio.run('edit.duplicate'); return; }
      if (ch === 'c' && !e.shiftKey) { if (selItems().length) { e.preventDefault(); Studio.run('edit.copy'); } return; }
      if (ch === 'v' && !e.shiftKey) { if (clipboard) { e.preventDefault(); Studio.run('edit.paste'); } return; }
      if (ch === 'a' && !e.shiftKey) { e.preventDefault(); Studio.run('edit.selectAll'); return; }
      // Brackets by physical key, or by character on layouts and inputs that report no code ("}" is Shift+]).
      if (e.code === 'BracketRight' || (!e.code && (k === ']' || k === '}'))) { e.preventDefault(); Studio.run('arrange.order', e.shiftKey ? 'front' : 'forward'); return; }
      if (e.code === 'BracketLeft' || (!e.code && (k === '[' || k === '{'))) { e.preventDefault(); Studio.run('arrange.order', e.shiftKey ? 'back' : 'backward'); return; }
    }
    if (e.altKey && !ctrl && !e.shiftKey) {
      const map = { KeyA: 'left', KeyH: 'centre', KeyD: 'right', KeyW: 'top', KeyV: 'middle', KeyS: 'bottom' };
      const code = e.code || (/^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : '');
      if (map[code]) { e.preventDefault(); Studio.run('arrange.align', map[code]); }
    }
  }
  function onKeyUp(e) {
    if (e.key === ' ' && spaceDown) { spaceDown = false; updateCursor(); }
    if (e.key === 'Alt') { if (measure) e.preventDefault(); altDown = false; measure = null; invalidate(F.OVER | F.CHROME); }
  }
  function cancelGesture() {
    const g = gesture;
    if (!g) return;
    gesture = null; moveOff = null; feedback = null;
    if (g.tag) dropTag(g.tag);
    try { dom.stage.releasePointerCapture(g.pointerId); } catch (e) { /* released */ }
    showToolbarSoon();
    invalidate(F.ALL);
  }

  /* ================================================================ gestures: pan, move */
  function startPan(e, pt) {
    gesture = { type: 'pan', pointerId: e.pointerId, start: pt, px0: V.px, py0: V.py, started: true };
    capture(e.pointerId);
    updateCursor();
  }
  function pressItem(e, pt, it) {
    const sel = Studio.selection;
    const inSel = sel.kind === it.kind && sel.ids.includes(it.id);
    if (e.shiftKey) {
      let ids;
      if (sel.kind === it.kind) ids = inSel ? sel.ids.filter(x => x !== it.id) : sel.ids.concat(it.id);
      else ids = [it.id];
      Studio.select(ids.length ? { kind: it.kind, ids, id: inSel ? ids[0] : it.id } : null, { source: 'canvas' });
      if (inSel) return;
    } else if (!inSel) {
      Studio.select({ kind: it.kind, id: it.id }, { source: 'canvas' });
    }
    const cur = Studio.selection;
    gesture = { type: 'move', pointerId: e.pointerId, start: pt, kind: cur.kind, ids: cur.ids.slice(), started: false,
      tapSelect: inSel && !e.shiftKey && cur.ids.length > 1 ? it.id : null, alt: e.altKey };
    capture(e.pointerId);
  }
  function beginMove(g) {
    const items = g.ids.map(id => itemOf(g.kind, id)).filter(Boolean);
    if (!items.length) { gesture = null; return false; }
    const er = editReason();
    if (er !== true) { g.type = 'blocked'; refuse(er); return false; }
    const signing = items.find(it => it.kind === 'field' && it.status === 'signing');
    if (signing) { g.type = 'blocked'; refuse(M.displayName(st, signing.s) + ' is signing. Wait for them to confirm.'); return false; }
    if (!g.alt) {
      const locked = items.filter(it => it.kind === 'field' && it.lockedSigned);
      if (locked.length) {
        g.type = 'blocked';
        ui.toast('Signed fields are locked. Unlock to adjust.', { kind: 'info', action: locked.length === 1 ? { label: 'Unlock', run: () => unlockSigned(locked[0].id) } : null });
        shake();
        return false;
      }
      if (items.some(it => it.kind === 'layer' && it.layer.locked)) { g.type = 'blocked'; refuse('This layer is locked. Unlock it in the Layers list.'); return false; }
    }
    const P = pageRect();
    g.items = items; g.P0 = P; g.boxes0 = items.map(it => boxOf(it, P)); g.union0 = unionOf(g.boxes0);
    g.keys = new Set(items.map(keyOf));
    g.T = collectTargets(g.alt ? new Set() : g.keys);
    g.dx = 0; g.dy = 0;
    g.tag = newTag();
    g.parts = floatParts(g.kind, g.keys, g.alt, items);
    g.readout = posText(g.union0);
    if (!g.parts.live) { renderBase(); dom.float.style.transform = ''; }
    hideToolbar();
    return true;
  }
  /* Splits the page so only the dragged objects redraw during a gesture (DESIGN §8.2 float canvas). */
  function floatParts(kind, keys, dup, items) {
    const isMoving = l => keys.has('l:' + l.id);
    if (kind === 'field') {
      return { base: dup ? null : { fields: id => !keys.has('f:' + id) }, float: { page: false, fields: id => keys.has('f:' + id), raw: true }, above: null };
    }
    if (dup) return { base: null, float: { bg: false, frame: false, fields: false, dim: false, layer: isMoving, raw: true }, above: null };
    if ((st.settings.darkness || 0) > 0) return { live: true, base: null, float: null, above: null };
    const page = pageObj(), lowest = Math.min.apply(null, items.map(it => it.li));
    return {
      base: { layer: (l, i) => !isMoving(l) && i < lowest, frame: false, fields: false, dim: false },
      float: { bg: false, frame: false, fields: false, dim: false, layer: isMoving, raw: true },
      above: page.layers.some((l, i) => i > lowest && !isMoving(l)) || page.frame !== 'none' || M.onPage(st, pageId).length
        ? { bg: false, layer: (l, i) => !isMoving(l) && i > lowest, dim: false } : null
    };
  }
  function moveUpdate(g, pt, e) {
    if (!g.items) return;
    let dx = pt.x - g.start.x, dy = pt.y - g.start.y;
    let axis = null;
    if (e.shiftKey) { axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'; if (axis === 'x') dy = 0; else dx = 0; }
    const snapOn = Studio.view.snap && !(e.ctrlKey || e.metaKey);
    if (snapOn) {
      const s = snapBox(shifted(g.union0, dx, dy), g.T, axis);
      dx += s.dx; dy += s.dy;
    }
    if (g.kind === 'field') {
      const c = clampGroup(g.boxes0, dx, dy);
      if (c.clamped && !g.wasClamped) { clampFlashUntil = now() + 200; animate(220); }
      g.wasClamped = c.clamped;
      dx = c.dx; dy = c.dy;
    }
    g.dx = dx; g.dy = dy;
    const P = g.P0, b = shifted(g.union0, dx, dy);
    feedback = snapOn ? computeFeedback(b, g.T) : null;
    g.readout = posText(b);
    if (g.parts.live) {
      // Page darkness dims every layer together, so the page re-renders with the moved layers (no float split).
      g.items.forEach(it => overrides.set('l:' + it.id, { props: { x: it.layer.x + dx / P.w, y: it.layer.y + dy / P.h }, tag: g.tag }));
      invalidate(F.BASE);
    } else {
      moveOff = { keys: g.keys, dx: dx / P.w, dy: dy / P.h };
      dom.float.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    }
    invalidate(F.OVER | F.CHROME | F.RULER);
  }
  function clampGroup(boxes, dx, dy) {
    const S = safeRect(pageRect());
    let lo = -Infinity, hi = Infinity, lo2 = -Infinity, hi2 = Infinity;
    boxes.forEach(b => { lo = Math.max(lo, S.x - b.x); hi = Math.min(hi, S.x + S.w - (b.x + b.w)); lo2 = Math.max(lo2, S.y - b.y); hi2 = Math.min(hi2, S.y + S.h - (b.y + b.h)); });
    const ndx = lo > hi ? dx : clamp(dx, lo, hi), ndy = lo2 > hi2 ? dy : clamp(dy, lo2, hi2);
    return { dx: ndx, dy: ndy, clamped: Math.abs(ndx - dx) > 0.01 || Math.abs(ndy - dy) > 0.01 };
  }
  function endMove(g, cancelled) {
    gesture = null; feedback = null;
    if (g.type !== 'move' || !g.started || !g.items) {
      moveOff = null;
      if (!g.started && g.tapSelect && !cancelled) Studio.select({ kind: g.kind, id: g.tapSelect }, { source: 'canvas' });
      invalidate(F.OVER | F.CHROME);
      return;
    }
    const P = g.P0, dxN = g.dx / P.w, dyN = g.dy / P.h;
    moveOff = null;
    dropTag(g.tag);
    if (cancelled || (Math.abs(g.dx) < 0.01 && Math.abs(g.dy) < 0.01)) { showToolbarSoon(); invalidate(F.ALL); return; }
    if (g.alt) { duplicateItems(g.items, dxN, dyN); showToolbarSoon(); invalidate(F.ALL); return; }
    const tag = newTag(), ops = [], pi = pIndex();
    g.items.forEach(it => {
      if (it.kind === 'field') {
        const m = clampField(it, Object.assign({}, it.marker, { cx: it.marker.cx + dxN, cy: it.marker.cy + dyN }));
        overrides.set('f:' + it.id, { marker: m, tag });
        ops.push(OPS.set(['signers', it.id, 'marker'], m));
      } else {
        const x = round6(it.layer.x + dxN), y = round6(it.layer.y + dyN);
        overrides.set('l:' + it.id, { props: { x, y }, tag });
        ops.push(OPS.set(['content', 'pages', pi, 'layers', it.li, 'x'], x), OPS.set(['content', 'pages', pi, 'layers', it.li, 'y'], y));
      }
    });
    const n = g.items.length, label = 'Move ' + (n === 1 ? (g.kind === 'field' ? 'field' : 'layer') : n + (g.kind === 'field' ? ' fields' : ' layers'));
    holdTag(tag, Studio.commit(label, ops));
    renderBase();
    showToolbarSoon();
    invalidate(F.OVER | F.CHROME | F.RULER);
  }
  function round6(v) { return Math.round(v * 1e6) / 1e6; }
  function holdTag(tag, promise) {
    promise.then(r => {
      if (!r || !r.ok) { dropTag(tag); if (r && r.locked) shake(); return; }
      if (Studio.rev >= r.rev) dropTag(tag);
      else { const t = setTimeout(() => dropTag(tag), 2500); overrides.forEach(ov => { if (ov.tag === tag) ov.until = r.rev; }); overrides.forEach(ov => { if (ov.tag === tag) ov.timer = t; }); }
    });
  }
  function dropTag(tag) {
    let any = false;
    overrides.forEach((ov, k) => { if (ov.tag === tag) { overrides.delete(k); any = true; } });
    if (any) invalidate(F.BASE | F.OVER | F.CHROME | F.RULER);
  }
  function releaseOverrides() {
    const rev = Studio.rev;
    const tags = new Set();
    overrides.forEach(ov => { if (ov.until && rev >= ov.until) tags.add(ov.tag); });
    tags.forEach(t => { overrides.forEach((ov, k) => { if (ov.tag === t) { clearTimeout(ov.timer); overrides.delete(k); } }); });
  }

  /* ================================================================ snapping (DESIGN §9.6) */
  function collectTargets(excl) {
    const P = pageRect(), v = Studio.view, k = mmPx(), T = { x: [], y: [], boxes: [] };
    if (v.snapPage) {
      [P.x, P.x + P.w / 2, P.x + P.w].forEach(x => T.x.push({ v: x, kind: 'page' }));
      [P.y, P.y + P.h / 2, P.y + P.h].forEach(y => T.y.push({ v: y, kind: 'page' }));
    }
    if (v.snapGuides) {
      if (v.margin) { const m = marginMm() * k; T.x.push({ v: P.x + m, kind: 'page' }, { v: P.x + P.w - m, kind: 'page' }); T.y.push({ v: P.y + m, kind: 'page' }, { v: P.y + P.h - m, kind: 'page' }); }
      if (v.guides) { const gd = guidesMm(); gd.x.forEach(g => T.x.push({ v: P.x + g * k, kind: 'guide' })); gd.y.forEach(g => T.y.push({ v: P.y + g * k, kind: 'guide' })); }
    }
    if (v.snapObjects || v.snapSpacing) {
      allItems().forEach(it => {
        if (excl.has(keyOf(it))) return;
        const b = boxOf(it, P);
        if (b.w >= P.w - 0.5 && b.h >= P.h - 0.5) return;           // full-page artwork: its edges are the page's
        T.boxes.push(b);
        if (v.snapObjects) {
          [b.x, b.x + b.w / 2, b.x + b.w].forEach(x => T.x.push({ v: x, kind: 'object', box: b }));
          [b.y, b.y + b.h / 2, b.y + b.h].forEach(y => T.y.push({ v: y, kind: 'object', box: b }));
        }
      });
    }
    return T;
  }
  function edges(b, axis) { return axis === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h]; }
  function bestSnap(list, es) {
    let best = null;
    list.forEach(t => es.forEach(e => { const d = t.v - e; if (Math.abs(d) <= SNAP && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, t }; }));
    return best;
  }
  function snapBox(b, T, lockAxis) {
    const out = { dx: 0, dy: 0 };
    ['x', 'y'].forEach(axis => {
      if (lockAxis && lockAxis !== axis) return;
      let best = bestSnap(T[axis], edges(b, axis));
      if (Studio.view.snapSpacing) {
        const s = spacingCand(b, T.boxes, axis);
        if (s && Math.abs(s.d) <= SNAP && (!best || Math.abs(s.d) < Math.abs(best.d) - 0.01)) best = s;
      }
      if (best) out[axis === 'x' ? 'dx' : 'dy'] = best.d;
    });
    return out;
  }
  function spacingCand(b, boxes, axis) {
    const X = axis === 'x';
    const lo = r => X ? r.x : r.y, hi = r => X ? r.x + r.w : r.y + r.h, size = r => X ? r.w : r.h;
    const olo = r => X ? r.y : r.x, ohi = r => X ? r.y + r.h : r.x + r.w;
    const row = boxes.filter(r => olo(r) < ohi(b) && ohi(r) > olo(b));
    if (!row.length) return null;
    let L = null, R = null;
    row.forEach(r => {
      if (hi(r) <= lo(b) + SNAP && lo(r) < lo(b) && (!L || hi(r) > hi(L))) L = r;
      if (lo(r) >= hi(b) - SNAP && hi(r) > hi(b) && (!R || lo(r) < lo(R))) R = r;
    });
    const mid = (r1, r2) => (Math.max(olo(r1), olo(r2)) + Math.min(ohi(r1), ohi(r2))) / 2;
    const cands = [];
    if (L && R) {
      const gp = (lo(R) - hi(L) - size(b)) / 2;
      if (gp > 1) cands.push({ d: hi(L) + gp - lo(b), gap: gp, segs: [[hi(L), hi(L) + gp, L, 'b'], [lo(R) - gp, lo(R), R, 'b']] });
    }
    const sorted = row.slice().sort((p, q) => lo(p) - lo(q));
    for (let i = 0; i < sorted.length - 1; i++) {
      const A = sorted[i], B = sorted[i + 1], gp = lo(B) - hi(A);
      if (gp <= 1 || (A === L && B === R)) continue;
      if (L) cands.push({ d: hi(L) + gp - lo(b), gap: gp, segs: [[hi(L), hi(L) + gp, L, 'b'], [hi(A), lo(B), A, B]] });
      if (R) cands.push({ d: lo(R) - gp - hi(b), gap: gp, segs: [[lo(R) - gp, lo(R), R, 'b'], [hi(A), lo(B), A, B]] });
    }
    let best = null;
    cands.forEach(c => { if (!best || Math.abs(c.d) < Math.abs(best.d)) best = c; });
    if (!best) return null;
    best.axis = axis; best.mid = mid;
    return best;
  }
  function computeFeedback(b, T) {
    const fb = { lines: [], gaps: [] }, groups = new Map();
    ['x', 'y'].forEach(axis => {
      const es = edges(b, axis);
      T[axis].forEach(t => {
        if (!es.some(e => Math.abs(t.v - e) < 0.5)) return;
        const key = axis + ':' + Math.round(t.v * 2) / 2;
        let gr = groups.get(key);
        if (!gr) { gr = { axis, v: t.v, full: false, boxes: [] }; groups.set(key, gr); }
        if (t.kind !== 'object') gr.full = true; else if (!gr.boxes.includes(t.box)) gr.boxes.push(t.box);
      });
    });
    groups.forEach(gr => {
      if (gr.full) { fb.lines.push({ axis: gr.axis, v: gr.v, full: true }); return; }
      const all = gr.boxes.concat([b]);
      const X = gr.axis === 'x';
      const a = Math.min.apply(null, all.map(r => X ? r.y : r.x)), z = Math.max.apply(null, all.map(r => X ? r.y + r.h : r.x + r.w));
      const pts = [];
      all.forEach(r => { if (X) pts.push(r.y, r.y + r.h); else pts.push(r.x, r.x + r.w); });
      fb.lines.push({ axis: gr.axis, v: gr.v, a, b: z, points: pts });
    });
    if (Studio.view.snapSpacing) ['x', 'y'].forEach(axis => {
      const s = spacingCand(b, T.boxes, axis);
      if (!s || Math.abs(s.d) >= 0.5) return;
      const label = fmtMm(toMm(s.gap)).replace(/\.0$/, '');
      s.segs.forEach(sg => {
        const other = sg[3] === 'b' ? b : sg[3];
        const c = s.mid(sg[2], other);
        fb.gaps.push({ axis, a: sg[0], b: sg[1], c, label });
      });
    });
    return fb.lines.length || fb.gaps.length ? fb : null;
  }

  /* ================================================================ gestures: resize (DESIGN §9.3) */
  function startResize(e, pt, hd) {
    gesture = { type: 'resize', pointerId: e.pointerId, start: pt, handle: hd.handle, item: hd.item, box0: hd.box, kind: hd.item.kind, started: false };
    capture(e.pointerId);
    updateCursor(pt, hd);
  }
  function beginResize(g) {
    const er = editReason();
    if (er !== true) { g.type = 'blocked'; refuse(er); return false; }
    const it = g.item;
    g.keys = new Set([keyOf(it)]);
    g.T = collectTargets(g.keys);
    g.tag = newTag();
    g.P0 = pageRect();
    g.parts = floatParts(g.kind, g.keys, false, [it]);
    if (!g.parts.live) renderBase();
    hideToolbar();
    return true;
  }
  function resizeUpdate(g, pt, e) {
    if (!g.T) return;
    const it = g.item, b0 = g.box0, hd = g.handle, P = g.P0;
    const corner = hd.length === 2;
    const fromCentre = e.altKey;
    const l = it.kind === 'layer' ? it.layer : null;
    let lock = false;
    if (it.kind === 'field') lock = corner;
    else if (l.type === 'image') lock = corner && !e.shiftKey;
    else if (l.type === 'shape') lock = corner && e.shiftKey && l.shape !== 'line';
    else if (l.type === 'text') lock = corner;
    const snapOn = Studio.view.snap && !(e.ctrlKey || e.metaKey);
    // anchor (opposite edge or the centre)
    const ax = hd.includes('w') ? b0.x + b0.w : hd.includes('e') ? b0.x : b0.x + b0.w / 2;
    const ay = hd.includes('n') ? b0.y + b0.h : hd.includes('s') ? b0.y : b0.y + b0.h / 2;
    const cx = b0.x + b0.w / 2, cy = b0.y + b0.h / 2;
    let px2 = pt.x, py2 = pt.y;
    const T = g.T;
    let b;
    const mk = (x0, y0, x1, y1) => ({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(1, Math.abs(x1 - x0)), h: Math.max(1, Math.abs(y1 - y0)) });
    if (lock) {
      const sx = hd.includes('e') ? 1 : -1, sy = hd.includes('s') ? 1 : -1;
      const ox = fromCentre ? cx : ax, oy = fromCentre ? cy : ay, kx = fromCentre ? 2 : 1;
      let wv = (px2 - ox) * sx * kx, hv = (py2 - oy) * sy * kx;
      let s = (wv * b0.w + hv * b0.h) / (b0.w * b0.w + b0.h * b0.h);
      if (snapOn) {
        const cxe = ox + sx * b0.w * s / kx, cye = oy + sy * b0.h * s / kx;
        const bx = bestSnap(T.x, [cxe]), by = bestSnap(T.y, [cye]);
        if (bx && (!by || Math.abs(bx.d) <= Math.abs(by.d))) s = ((cxe + bx.d - ox) * sx * kx) / b0.w;
        else if (by) s = ((cye + by.d - oy) * sy * kx) / b0.h;
      }
      s = Math.max(s, 4 / Math.min(b0.w, b0.h));
      const w = b0.w * s, hh = b0.h * s;
      const x0 = fromCentre ? cx - w / 2 : sx > 0 ? ax : ax - w, y0 = fromCentre ? cy - hh / 2 : sy > 0 ? ay : ay - hh;
      b = { x: x0, y: y0, w, h: hh };
    } else {
      let x0 = b0.x, y0 = b0.y, x1 = b0.x + b0.w, y1 = b0.y + b0.h;
      if (hd.includes('w')) { x0 = px2; if (snapOn) { const s = bestSnap(T.x, [x0]); if (s) x0 += s.d; } if (fromCentre) x1 = 2 * cx - x0; }
      if (hd.includes('e')) { x1 = px2; if (snapOn) { const s = bestSnap(T.x, [x1]); if (s) x1 += s.d; } if (fromCentre) x0 = 2 * cx - x1; }
      if (hd.includes('n')) { y0 = py2; if (snapOn) { const s = bestSnap(T.y, [y0]); if (s) y0 += s.d; } if (fromCentre) y1 = 2 * cy - y0; }
      if (hd.includes('s')) { y1 = py2; if (snapOn) { const s = bestSnap(T.y, [y1]); if (s) y1 += s.d; } if (fromCentre) y0 = 2 * cy - y1; }
      b = mk(x0, y0, x1, y1);
    }
    // Object rules
    if (it.kind === 'field') {
      const m0 = it.marker;
      let hN = b.h / P.h, aspect = it.signed ? m0.aspect : b.w / b.h;
      if (!corner) {
        if (hd === 'e' || hd === 'w') { hN = b0.h / P.h; aspect = clamp(b.w / b0.h, ASPECT_MIN, ASPECT_MAX); }
        else { const w = b0.w; hN = clamp(b.h, w / ASPECT_MAX, w / ASPECT_MIN) / P.h; aspect = w / (hN * P.h); }
      } else if (!it.signed) aspect = m0.aspect;     // a corner keeps the stored proportion exactly (b0.w / b0.h adds float noise)
      if (!it.signed) aspect = Math.round(aspect * 1000) / 1000;
      const hClamped = clamp(hN, 0.025, 0.45);
      if (corner) hN = hClamped;
      const wPx = hN * P.h * (it.signed ? it.aspect : aspect), hPx = hN * P.h;
      // keep the anchor
      let x = hd.includes('w') ? ax - wPx : hd.includes('e') ? ax : cx - wPx / 2;
      let y = hd.includes('n') ? ay - hPx : hd.includes('s') ? ay : cy - hPx / 2;
      if (fromCentre) { x = cx - wPx / 2; y = cy - hPx / 2; }
      let m = { page: m0.page, cx: (x + wPx / 2 - P.x) / P.w, cy: (y + hPx / 2 - P.y) / P.h, h: hN, aspect: it.signed ? m0.aspect : aspect };
      const before = JSON.stringify(m);
      m = clampField(it, m);
      if (JSON.stringify(m) !== before && Math.abs(m.h - hN) + Math.abs(m.cx - (x + wPx / 2 - P.x) / P.w) + Math.abs(m.cy - (y + hPx / 2 - P.y) / P.h) > 1e-4) {
        if (!g.wasClamped) { clampFlashUntil = now() + 200; animate(220); }
        g.wasClamped = true;
      } else g.wasClamped = false;
      overrides.set(keyOf(it), { marker: m, tag: g.tag });
      const bb = C.boxRect(m, P, it.signed ? it.aspect : m.aspect);
      g.readout = sizeText(bb) + (!corner ? ' · ' + (Math.round(m.aspect * 10) / 10).toFixed(1) + ' : 1' : '');
      g.final = bb;
    } else {
      const props = {};
      if (l.type === 'text') {
        if (corner) { const s = b.w / b0.w; props.size = round6(Math.max(0.002, (l.size || 0.05) * s)); }
        props.x = round6((b.x - P.x) / P.w); props.w = round6(b.w / P.w);
        if (corner && hd.includes('n')) props.y = round6((b0.y + b0.h - b0.h * (b.w / b0.w) - P.y) / P.h);
        else if (corner) props.y = round6((b0.y - P.y) / P.h);
      } else if (l.shape === 'line') {
        props.x = round6((b.x - P.x) / P.w); props.w = round6(b.w / P.w);
      } else {
        props.x = round6((b.x - P.x) / P.w); props.y = round6((b.y - P.y) / P.h); props.w = round6(b.w / P.w); props.h = round6(b.h / P.h);
      }
      overrides.set(keyOf(it), { props, tag: g.tag });
      const ni = layerItem(it.id);
      g.final = boxOf(ni, P);
      g.readout = sizeText(g.final);
    }
    feedback = snapOn ? computeFeedback(g.final, T) : null;
    if (feedback) feedback.gaps = [];
    if (g.parts.live) invalidate(F.BASE);
    else { const info = dom.base._info; if (info) paintCanvas(dom.float, info, (gg, PP) => drawParts(gg, PP, Object.assign({}, g.parts.float, { raw: false }))); }
    invalidate(F.OVER | F.CHROME | F.RULER);
  }
  function endResize(g, cancelled) {
    gesture = null; feedback = null;
    if (!g.started || g.type !== 'resize' || !g.T) { invalidate(F.OVER | F.CHROME); return; }
    const it = g.item, ov = overrides.get(keyOf(it));
    if (cancelled || !ov) { dropTag(g.tag); showToolbarSoon(); invalidate(F.ALL); return; }
    let ops = [];
    if (it.kind === 'field') ops = [OPS.set(['signers', it.id, 'marker'], ov.marker)];
    else { const pi = pIndex(); ops = Object.keys(ov.props).map(k => OPS.set(['content', 'pages', pi, 'layers', it.li, k], ov.props[k])); }
    holdTag(g.tag, Studio.commit(it.kind === 'field' ? 'Resize field' : 'Resize layer', ops));
    renderBase();
    showToolbarSoon();
    invalidate(F.OVER | F.CHROME | F.RULER);
  }

  /* ================================================================ gestures: marquee, create, region */
  function startRect(e, pt, mode, toolId) {
    gesture = { type: 'rect', mode, tool: toolId, pointerId: e.pointerId, start: pt, started: false, rect: { x: pt.x, y: pt.y, w: 0, h: 0 }, shift: e.shiftKey, base: Studio.selection };
    capture(e.pointerId);
  }
  function rectUpdate(g, pt, e) {
    let r = rectFrom(g.start, pt);
    if (g.mode === 'create' && e.shiftKey && g.tool !== 'field') { const s = Math.max(r.w, r.h); r = { x: pt.x < g.start.x ? g.start.x - s : g.start.x, y: pt.y < g.start.y ? g.start.y - s : g.start.y, w: s, h: g.tool === 'line' ? 0 : s }; }
    if (g.mode === 'create' && g.tool === 'line') r = { x: r.x, y: g.start.y, w: r.w, h: 0 };
    g.rect = r;
    if (g.mode === 'marquee') g.preview = marqueeHits(r, e.ctrlKey || e.metaKey);
    g.readout = g.mode === 'marquee' ? null : sizeText(r);
    invalidate(F.OVER | F.CHROME);
  }
  function marqueeHits(r, ctrl) {
    const P = pageRect();
    const fs = fieldsHere().filter(it => hits(r, boxOf(it, P)));
    if (fs.length) return fs;
    return layersHere().filter(it => !it.layer.hidden && (!it.layer.locked || ctrl) && hits(r, boxOf(it, P)));
  }
  function endRect(g, e, cancelled) {
    gesture = null;
    if (cancelled) { invalidate(F.OVER | F.CHROME); return; }
    if (g.mode === 'marquee') {
      if (!g.started) { if (!g.shift) Studio.select(null, { source: 'canvas' }); invalidate(F.OVER | F.CHROME); return; }
      const found = g.preview || [];
      let kind = found.length ? found[0].kind : null, ids = found.map(it => it.id);
      if (g.shift && g.base.kind && (!kind || g.base.kind === kind)) { kind = g.base.kind; ids = [...new Set(g.base.ids.concat(ids))]; }
      Studio.select(kind && ids.length ? { kind, ids, id: ids[0] } : null, { source: 'canvas' });
      invalidate(F.OVER | F.CHROME);
      return;
    }
    if (g.mode === 'region') {
      const P = pageRect();
      const r = g.started && g.rect.w > 8 && g.rect.h > 8 ? g.rect : null;
      if (!r) { ui.toast('Drag a larger region on the page.', { kind: 'info' }); invalidate(F.OVER | F.CHROME); return; }
      const x0 = clamp((r.x - P.x) / P.w, 0, 1), y0 = clamp((r.y - P.y) / P.h, 0, 1), x1 = clamp((r.x + r.w - P.x) / P.w, 0, 1), y1 = clamp((r.y + r.h - P.y) / P.h, 0, 1);
      const ids = regionMode.ids;
      regionMode = null;
      arrangeIn(ids, { x: x0, y: y0, w: Math.max(0.02, x1 - x0), h: Math.max(0.02, y1 - y0) }, 'Arrange fields');
      updateCursor();
      invalidate(F.OVER | F.CHROME);
      return;
    }
    if (g.mode === 'create') createFromRect(g.tool, g.started ? g.rect : null, g.start);
  }

  /* ================================================================ create objects */
  function insertReason() { if (!st || !pageObj()) return 'Open a page first.'; const er = editReason(); return er; }
  function visibleCentre() {
    const P = pageRect();
    const x0 = Math.max(P.x, 0), x1 = Math.min(P.x + P.w, V.W), y0 = Math.max(P.y, 0), y1 = Math.min(P.y + P.h, V.H);
    const cx = x1 > x0 ? (x0 + x1) / 2 : P.x + P.w / 2, cy = y1 > y0 ? (y0 + y1) / 2 : P.y + P.h / 2;
    return { x: (cx - P.x) / P.w, y: (cy - P.y) / P.h };
  }
  function addLayer(layer, label, select) {
    const page = pageObj(), pi = pIndex();
    const p = Studio.commit(label, [OPS.push(['content', 'pages', pi, 'layers'], layer)]);
    return p.then(r => {
      if (r.ok && select !== false) afterRev(r.rev, () => Studio.select({ kind: 'layer', id: layer.id }, { source: 'canvas' }));
      return r;
    });
  }
  /* Runs fn once the store has reached rev (the ops echo can arrive just after the POST answers). */
  function afterRev(rev, fn) {
    let n = 0;
    const tick = () => { if (Studio.rev >= rev || n++ > 40) fn(); else setTimeout(tick, 25); };
    tick();
  }
  function textLayer(nx, ny, wN) {
    const size = units.ptToSize(24, st);
    const w = clamp(wN || 0.5, 0.05, 1);
    return { id: U.uid('l'), type: 'text', name: 'Text', text: 'Text', x: round6(clamp(nx - w / 2, 0, 1 - w)), y: round6(clamp(ny, 0, 0.98)), w: round6(w), h: 0.08,
      size: round6(size), font: 'sans', align: 'center', color: '#1B2333' };
  }
  function insertText(at, wN, editAfter) {
    const er = insertReason();
    if (er !== true) { refuse(er); return; }
    const c = at || visibleCentre();
    const l = textLayer(c.x, at ? c.y : c.y - 0.03, wN);
    addLayer(l, 'Add text').then(r => { if (r.ok && editAfter !== false) afterRev(r.rev, () => editText(l.id, { isNew: true })); });
  }
  function shapeLayer(kind, r) {
    const base = { id: U.uid('l'), type: 'shape', shape: kind, name: { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line' }[kind] };
    if (kind === 'line') return Object.assign(base, r, { stroke: '#1B2333', strokeWidth: 0.003 });
    return Object.assign(base, r, { fill: '#E9E3D3', stroke: '#B8913A', strokeWidth: 0 });
  }
  function insertShape(kind, rect) {
    const er = insertReason();
    if (er !== true) { refuse(er); return; }
    kind = kind === 'ellipse' || kind === 'line' ? kind : 'rect';
    let r = rect;
    if (!r) {
      const c = visibleCentre(), wmm = 60, hmm = kind === 'line' ? 0 : kind === 'ellipse' ? 40 : 30;
      const w = wmm / st.doc.w, hh = hmm / st.doc.h;
      r = { x: c.x - w / 2, y: kind === 'line' ? c.y : c.y - hh / 2, w, h: kind === 'line' ? 0.004 : hh };
    }
    ['x', 'y', 'w', 'h'].forEach(k => { r[k] = round6(r[k]); });
    const l = shapeLayer(kind, r);
    addLayer(l, 'Add ' + l.name.toLowerCase());
  }
  function createFromRect(toolId, r, at) {
    const P = pageRect();
    const tiny = !r || r.w < 6 && r.h < 6;
    const n = (x, y) => ({ x: (x - P.x) / P.w, y: (y - P.y) / P.h });
    if (toolId === 'text') {
      if (tiny) insertText(n(at.x, at.y));
      else { const a = n(r.x + r.w / 2, r.y); insertText(a, r.w / P.w); }
    } else if (toolId === 'field') {
      if (tiny) addField(n(at.x, at.y), null);
      else addField(n(r.x + r.w / 2, r.y + r.h / 2), { h: r.h / P.h, aspect: clamp(r.w / Math.max(1, r.h), ASPECT_MIN, ASPECT_MAX) });
    } else {
      if (tiny) { insertShapeAt(toolId, n(at.x, at.y)); }
      else insertShape(toolId, { x: (r.x - P.x) / P.w, y: (r.y - P.y) / P.h, w: r.w / P.w, h: toolId === 'line' ? 0.004 : r.h / P.h });
    }
    Studio.setTool('select');
  }
  function insertShapeAt(kind, c) {
    const wmm = 60, hmm = kind === 'line' ? 0 : 30, w = wmm / st.doc.w, hh = hmm / st.doc.h;
    insertShape(kind, { x: c.x - w / 2, y: kind === 'line' ? c.y : c.y - hh / 2, w, h: kind === 'line' ? 0.004 : hh });
  }
  /* A new signature field is a new signatory (name to be confirmed) placed on this page. */
  function newSigner(marker) {
    const n = st.order.length + 1;
    return { id: U.uid('s'), name: 'Signatory ' + n, title: '', org: '', placeholder: true, marker, signature: null };
  }
  function addField(c, size) {
    const er = insertReason();
    if (er !== true) { refuse(er); return; }
    const pa = M.docAspect(st);
    const m = C.clampMarker({ page: pageId, cx: c.x, cy: c.y, h: size ? size.h : 0.08, aspect: size ? size.aspect : 3 }, pa);
    const s = newSigner(m);
    Studio.commit('Add signature field', [OPS.set(['signers', s.id], s), OPS.push(['order'], s.id)]).then(r => {
      if (r.ok) afterRev(r.rev, () => { Studio.select({ kind: 'field', id: s.id }, { source: 'canvas' }); Studio.announce('Added ' + M.displayName(st, st.signers[s.id] || s)); });
    });
  }
  function insertImageMenu() {
    const er = insertReason();
    if (er !== true) { refuse(er); return; }
    const media = st.content.media.filter(m => m.kind === 'image');
    const r = dom.viewport.getBoundingClientRect();
    const items = media.length ? [{ header: 'Place from the library' }].concat(media.slice(0, 40).map(m => ({ label: m.name || 'Image', detail: m.w && m.h ? m.w + ' × ' + m.h + ' px' : '', icon: 'image', run: () => placeMedia(m.id, null, false) })))
      : [{ header: 'No images in the library yet' }];
    items.push({ sep: true }, { label: 'Import images…', icon: 'import', cmd: 'file.import', arg: { kind: 'image' } });
    ui.menu({ x: r.left + r.width / 2 - 120, y: r.top + 40, doc: D() }, items, { focusFirst: true });
  }
  /* Image layer at a point (contain, at most 60 % of the page width), or full bleed behind everything. */
  function placeMedia(mediaId, at, background) {
    const m = M.media(st, mediaId);
    if (!m) return;
    if (m.kind !== 'image') { ui.toast('Video plays in scenes. Drop it on the Scenes strip.', { kind: 'warn' }); return; }
    const er = insertReason();
    if (er !== true) { refuse(er); return; }
    const pi = pIndex(), page = pageObj();
    const name = String(m.name || 'Image').replace(/\.[a-z0-9]{2,4}$/i, '');
    if (background) {
      const l = { id: U.uid('l'), type: 'image', name, mediaId, x: 0, y: 0, w: 1, h: 1, fit: 'cover' };
      Studio.commit('Add background', [OPS.set(['content', 'pages', pi, 'layers'], [l].concat(page.layers))]).then(r => { if (r.ok) afterRev(r.rev, () => Studio.select({ kind: 'layer', id: l.id }, { source: 'canvas' })); });
      return;
    }
    const a = m.w && m.h ? m.w / m.h : 1.5, pa = M.docAspect(st);
    let w = 0.6, hh = w * pa / a;
    if (hh > 0.8) { hh = 0.8; w = hh * a / pa; }
    const c = at || visibleCentre();
    const l = { id: U.uid('l'), type: 'image', name, mediaId, x: round6(clamp(c.x - w / 2, 0, 1 - w)), y: round6(clamp(c.y - hh / 2, 0, 1 - hh)), w: round6(w), h: round6(hh), fit: 'contain' };
    addLayer(l, 'Add image');
  }
  function applyTemplate(kind) {
    const page = pageObj();
    if (!page) return;
    const er = insertReason();
    if (er !== true) { refuse(er); return; }
    const go = () => {
      const t = SS.templatePage(st, kind);
      const next = Object.assign({}, page, { bg: t.bg, frame: t.frame, frameColor: t.frameColor, layers: t.layers, name: page.layers.length ? page.name : (page.name && !/^Page( \d+)?$/.test(page.name) ? page.name : t.name) });
      Studio.commit('Apply template: ' + SS.TEMPLATES[kind].label, [OPS.set(['content', 'pages', pIndex()], next)]);
    };
    if (page.layers.length) ui.confirm({ title: 'Replace the layers on this page?', body: 'The template replaces the background, frame and layers. Signature fields stay where they are.', ok: 'Apply template' }).then(ok => { if (ok) go(); });
    else go();
  }

  /* ---- drops on the page ---- */
  function dropAccept(info) {
    if (!st || !pageObj()) return false;
    if (info.item) {
      if (info.item.type !== 'media') return false;
      const m = M.media(st, info.item.mediaId);
      if (!m) return false;
      if (m.kind === 'video') return 'Video plays in scenes. Drop it on the Scenes strip.';
      if (m.kind !== 'image') return 'Only images can go on the page.';
    } else if (!info.hasFiles) return false;
    const er = editReason();
    return er === true ? true : er;
  }
  function dropLabel(info) { return info.item ? 'Drop to place on the page · Shift for a full-page background' : 'Drop images to place them on the page · template packs open in Templates'; }
  function onDrop(info, e) {
    const P = pageRect(), pt = local(e);
    const at = { x: clamp((pt.x - P.x) / P.w, 0, 1), y: clamp((pt.y - P.y) / P.h, 0, 1) };
    if (info.item && info.item.type === 'media') { placeMedia(info.item.mediaId, at, e.shiftKey); return; }
    let files = info.files || [];
    // Template packs (.signtemplate) open in the Templates gallery, as they do from a drop anywhere else or Library › Import.
    const packs = files.filter(f => /\.signtemplate$/i.test(f.name || ''));
    if (packs.length) {
      if (Studio.has('gallery.importPack')) Studio.run('gallery.importPack', { files: packs });
      else ui.toast(packs[0].name + ' is a template pack. Templates are not available in this build.', { kind: 'warn' });
      files = files.filter(f => packs.indexOf(f) < 0);
      if (!files.length) return;
    }
    const images = files.filter(f => /^image\//.test(f.type));
    const docs = files.filter(f => /\.(pdf|pptx|ppsx|pptm|ppsm)$/i.test(f.name));
    const videos = files.filter(f => /^video\//.test(f.type));
    if (videos.length && !images.length && !docs.length) { ui.toast('Video plays in scenes. Drop it on the Scenes strip.', { kind: 'warn' }); return; }
    // Nothing the page can take: say so instead of swallowing the drop.
    if (!images.length && !docs.length) { ui.toast((files.length === 1 ? files[0].name + ' cannot' : 'These files cannot') + ' go on the page. Drop images, PDFs, PowerPoint files or template packs.', { kind: 'warn' }); return; }
    if (docs.length) {
      if (Studio.has('file.import')) Studio.run('file.import', { kind: 'document', files: docs });
      else ui.toast('Import PDFs and PowerPoint from Library › Content.', { kind: 'info' });
    }
    images.forEach((f, i) => {
      const t = ui.toast('Importing ' + f.name + '…', { kind: 'info', timeout: 60000 });
      Studio.uploadMedia(f, { name: f.name, kind: 'image' }).then(rec => {
        t.close();
        const c = { x: clamp(at.x + i * 0.03, 0, 1), y: clamp(at.y + i * 0.03, 0, 1) };
        afterMedia(rec.id, () => placeMedia(rec.id, c, e.shiftKey && i === 0));
      }, err => { t.close(); if (!err.cancelled) ui.toast(err.message || 'The import failed.', { kind: 'error' }); });
    });
  }
  function afterMedia(id, fn) { let n = 0; const tick = () => { if (M.media(st, id) || n++ > 80) fn(); else setTimeout(tick, 25); }; tick(); }

  /* ================================================================ edit actions */
  function editableSel(silent) {
    const items = selItems();
    if (!items.length) return [];
    const er = editReason();
    if (er !== true) { if (!silent) refuse(er); return []; }
    return items.filter(it => it.kind === 'layer' ? !it.layer.locked : !it.lockedSigned && it.status !== 'signing');
  }
  function setLayerProps(it, props, label) {
    const er = editReason();
    if (er !== true) { refuse(er); return Promise.resolve({ ok: false }); }
    const cur = layerItem(it.id);
    if (!cur) return Promise.resolve({ ok: false });
    const pi = pIndex(), ops = Object.keys(props).map(k => props[k] == null ? OPS.del(['content', 'pages', pi, 'layers', cur.li, k]) : OPS.set(['content', 'pages', pi, 'layers', cur.li, k], props[k]));
    return Studio.commit(label, ops);
  }
  /* Arrow keys: 1 mm, Shift 10 mm, Alt 0.1 mm; one commit ("Nudge") 400 ms after the last key. */
  function nudgeBy(dxMm, dyMm) {
    const items = editableSel();
    if (!items.length) {
      const all = selItems();
      if (all.some(it => it.kind === 'field' && it.lockedSigned)) ui.toast('Signed fields are locked. Unlock to adjust.', { kind: 'info' });
      return;
    }
    const key = items.map(keyOf).join(',');
    if (nudge && nudge.key !== key) flushNudge();
    if (!nudge) nudge = { key, tag: newTag(), items: items.map(it => ({ it, start: it.kind === 'field' ? Object.assign({}, it.marker) : { x: it.layer.x, y: it.layer.y } })), dx: 0, dy: 0 };
    nudge.dx += dxMm; nudge.dy += dyMm;
    const nx = nudge.dx / st.doc.w, ny = nudge.dy / st.doc.h;
    let clamped = false;
    nudge.items.forEach(e => {
      if (e.it.kind === 'field') {
        const want = Object.assign({}, e.start, { cx: e.start.cx + nx, cy: e.start.cy + ny });
        const m = clampField(e.it, want);
        if (Math.abs(m.cx - want.cx) > 1e-6 || Math.abs(m.cy - want.cy) > 1e-6) clamped = true;
        overrides.set('f:' + e.it.id, { marker: m, tag: nudge.tag });
      } else overrides.set('l:' + e.it.id, { props: { x: round6(e.start.x + nx), y: round6(e.start.y + ny) }, tag: nudge.tag });
    });
    if (clamped) { clampFlashUntil = now() + 200; animate(220); }
    const P = pageRect(), u = unionOf(nudge.items.map(e => boxOf(itemOf(e.it.kind, e.it.id), P)));
    readout = posText(u); readoutUntil = now() + 600;
    setTimeout(() => invalidate(F.CHROME), 620);
    clearTimeout(nudge.timer);
    nudge.timer = setTimeout(flushNudge, NUDGE_IDLE);
    invalidate(F.BASE | F.OVER | F.CHROME | F.RULER);
  }
  function flushNudge() {
    const n = nudge;
    if (!n) return;
    nudge = null;
    clearTimeout(n.timer);
    const ops = [], pi = pIndex();
    n.items.forEach(e => {
      const ov = overrides.get(keyOf(e.it));
      if (!ov) return;
      if (e.it.kind === 'field') { const s = st.signers[e.it.id]; if (s) ops.push(OPS.set(['signers', e.it.id, 'marker'], ov.marker)); }
      else { const cur = layerItem(e.it.id); if (cur) ops.push(OPS.set(['content', 'pages', pi, 'layers', cur.li, 'x'], ov.props.x), OPS.set(['content', 'pages', pi, 'layers', cur.li, 'y'], ov.props.y)); }
    });
    if (!ops.length) { dropTag(n.tag); return; }
    holdTag(n.tag, Studio.commit('Nudge', ops));
  }
  /* A copy is a new object, so locked layers and signed fields can be duplicated (the copies start unlocked, unsigned). */
  function duplicateSel() {
    const items = selItems();
    if (items.length) duplicateItems(items, null, null);
  }
  /* New fields (duplicated or pasted) that would land on a field already on this page, or on each other, all go to
     free places instead (M.placeFields; sign-positioning-2026-11-14). markers is changed in place. */
  function freePlaces(markers) {
    if (!M.placeFields || !markers.length) return;
    const R = { x: 0, y: 0, w: st.doc.w, h: st.doc.h }, hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const taken = M.onPage(st, pageId).map(x => C.boxRect(x.marker, R, x.signature && x.signature.aspect));
    const stacks = markers.some(m => { const b = C.boxRect(m, R), bad = taken.some(o => hit(b, o)); taken.push(b); return bad; });
    if (!stacks) return;
    const placed = M.placeFields(st, pageId, markers.length, { arrange: Studio.arrange });
    if (placed.reflow) return;                                  // no room: they stay by the originals, as before
    placed.markers.forEach((m, i) => { if (m) markers[i] = Object.assign({}, m, { aspect: markers[i].aspect }); });
  }
  /* Fields: a new signatory per field (name to be confirmed). Layers: copies above the originals. */
  function duplicateItems(items, dxN, dyN) {
    const er = editReason();
    if (er !== true) { refuse(er); return; }
    if (!items.length) return;
    const P = pageRect();
    if (items[0].kind === 'field') {
      const ops = [], ids = [], pa = M.docAspect(st), gapN = 4 / st.doc.w;
      const markers = items.map(it => {
        let m;
        if (dxN != null) m = clampField(it, Object.assign({}, it.marker, { cx: it.marker.cx + dxN, cy: it.marker.cy + dyN }));
        else {
          const wN = it.marker.h * it.aspect / pa;
          const right = Object.assign({}, it.marker, { cx: it.marker.cx + (items.length > 1 ? 0 : wN + gapN), cy: it.marker.cy + (items.length > 1 ? it.marker.h + 4 / st.doc.h : 0) });
          m = C.clampMarker(Object.assign({}, right, { aspect: it.aspect }), pa);
          if (Math.abs(m.cx - right.cx) > 1e-4 || Math.abs(m.cy - right.cy) > 1e-4) m = C.clampMarker(Object.assign({}, it.marker, { aspect: it.aspect, cy: it.marker.cy + it.marker.h + 4 / st.doc.h }), pa);
        }
        return m;
      });
      // Ctrl+D lands next to the original; when that place is taken the copies go to free places, so new fields never
      // stack (sign-positioning-2026-11-14). A copy dragged with Alt goes exactly where it was dropped.
      if (dxN == null) freePlaces(markers);
      items.forEach((it, i) => {
        const m = markers[i];
        m.aspect = it.signed ? it.aspect : m.aspect;
        m.page = pageId;
        const s = newSigner(m);
        s.name = 'Signatory ' + (st.order.length + i + 1);
        ops.push(OPS.set(['signers', s.id], s), OPS.push(['order'], s.id));
        ids.push(s.id);
      });
      Studio.commit(items.length === 1 ? 'Duplicate field' : 'Duplicate ' + items.length + ' fields', ops).then(r => {
        if (r.ok) afterRev(r.rev, () => { Studio.select({ kind: 'field', ids, id: ids[0] }, { source: 'canvas' }); Studio.announce(plural(ids.length, 'new signatory', 'new signatories') + ' added'); });
      });
      return;
    }
    const page = pageObj(), layers = page.layers.slice(), ids = [];
    const ox = dxN != null ? dxN : 4 / st.doc.w, oy = dyN != null ? dyN : 4 / st.doc.h;
    items.slice().sort((a, b) => b.li - a.li).forEach(it => {
      const copy = U.clone(page.layers[it.li]);
      copy.id = U.uid('l');
      copy.x = round6(copy.x + ox); copy.y = round6(copy.y + oy);
      if (copy.name) copy.name = copy.name.replace(/( copy)?$/, ' copy');
      copy.locked = false;
      layers.splice(it.li + 1, 0, copy);
      ids.unshift(copy.id);
    });
    Studio.commit(items.length === 1 ? 'Duplicate layer' : 'Duplicate ' + items.length + ' layers', [OPS.set(['content', 'pages', pIndex(), 'layers'], layers)]).then(r => {
      if (r.ok) afterRev(r.rev, () => Studio.select({ kind: 'layer', ids, id: ids[0] }, { source: 'canvas' }));
    });
  }
  function removeSel() {
    const items = selItems();
    if (!items.length) return;
    const er = editReason();
    if (er !== true) { refuse(er); return; }
    if (items[0].kind === 'field') {
      const signing = items.find(it => it.status === 'signing');
      if (signing) { refuse(M.displayName(st, signing.s) + ' is signing. Wait for them to confirm.'); return; }
      const signed = items.filter(it => it.signed);
      const go = () => {
        const ids = new Set(items.map(it => it.id));
        const ops = items.map(it => OPS.del(['signers', it.id])).concat([OPS.set(['order'], st.order.filter(id => !ids.has(id)))]);
        Studio.commit(items.length === 1 ? 'Remove field' : 'Remove ' + items.length + ' fields', ops, signed.length ? { snapshotBefore: true } : {}).then(r => {
          if (r.ok) Studio.announce(items.length === 1 ? 'Removed ' + M.displayName(st, items[0].s) : 'Removed ' + items.length + ' fields');
        });
      };
      if (!signed.length) { go(); return; }
      const one = signed.length === 1, name = one ? M.displayName(st, signed[0].s) : '';
      ui.confirm({ title: one ? 'Remove a signed field?' : 'Remove ' + signed.length + ' signed fields?',
        body: one ? name + ' has signed. Removing the field also removes the signature. A copy stays in Record › History.'
          : signed.length + ' signatories have signed. Removing their fields also removes their signatures. A copy stays in Record › History.',
        ok: 'Remove', danger: true }).then(ok => { if (ok) go(); });
      return;
    }
    const locked = items.filter(it => it.layer.locked);
    if (locked.length === items.length) { refuse('This layer is locked. Unlock it in the Layers list.'); return; }
    const ids = new Set(items.filter(it => !it.layer.locked).map(it => it.id));
    const page = pageObj();
    Studio.commit(ids.size === 1 ? 'Remove layer' : 'Remove ' + ids.size + ' layers', [OPS.set(['content', 'pages', pIndex(), 'layers'], page.layers.filter(l => !ids.has(l.id)))]);
  }
  function copySel() {
    const items = selItems();
    if (!items.length) return;
    if (items[0].kind === 'field') clipboard = { kind: 'field', pageId, markers: items.map(it => Object.assign({}, it.marker, { aspect: it.aspect })) };
    else clipboard = { kind: 'layer', pageId, layers: items.map(it => U.clone(pageObj().layers[it.li])) };
    ui.toast(items.length === 1 ? 'Copied.' : 'Copied ' + items.length + '.', { kind: 'info', timeout: 1600 });
  }
  function paste() {
    if (!clipboard) return;
    const er = insertReason();
    if (er !== true) { refuse(er); return; }
    const same = clipboard.pageId === pageId, ox = same ? 4 / st.doc.w : 0, oy = same ? 4 / st.doc.h : 0;
    if (clipboard.kind === 'field') {
      const ops = [], ids = [], pa = M.docAspect(st);
      const pasted = clipboard.markers.map(m0 => C.clampMarker(Object.assign({}, m0, { page: pageId, cx: m0.cx + ox, cy: m0.cy + oy }), pa));
      freePlaces(pasted);
      clipboard.markers.forEach((m0, i) => {
        const m = Object.assign(pasted[i], { page: pageId });
        const s = newSigner(m); s.name = 'Signatory ' + (st.order.length + i + 1);
        ops.push(OPS.set(['signers', s.id], s), OPS.push(['order'], s.id)); ids.push(s.id);
      });
      Studio.commit(ids.length === 1 ? 'Paste field' : 'Paste ' + ids.length + ' fields', ops).then(r => { if (r.ok) afterRev(r.rev, () => Studio.select({ kind: 'field', ids, id: ids[0] }, { source: 'canvas' })); });
      return;
    }
    const layers = pageObj().layers.slice(), ids = [];
    clipboard.layers.forEach(l0 => { const l = U.clone(l0); l.id = U.uid('l'); l.x = round6(l.x + ox); l.y = round6(l.y + oy); layers.push(l); ids.push(l.id); });
    if (same) clipboard.layers.forEach(l => { l.x = round6(l.x + ox); l.y = round6(l.y + oy); });
    Studio.commit(ids.length === 1 ? 'Paste layer' : 'Paste ' + ids.length + ' layers', [OPS.set(['content', 'pages', pIndex(), 'layers'], layers)]).then(r => { if (r.ok) afterRev(r.rev, () => Studio.select({ kind: 'layer', ids, id: ids[0] }, { source: 'canvas' })); });
  }
  function selectAllFields() {
    const ids = st && pageId ? M.onPage(st, pageId).map(s => s.id) : [];
    if (!ids.length) return;
    Studio.select({ kind: 'field', ids, id: ids[0] }, { source: 'canvas' });
  }
  /* Align: to the selection, or to the page when one object is selected. Signed (locked) fields never move. */
  function setNormBoxes(pairs, label) {
    const ops = [], pi = pIndex(), tag = newTag();
    pairs.forEach(([it, b]) => {
      if (it.kind === 'field') {
        const m = clampField(it, Object.assign({}, it.marker, { cx: b.x + b.w / 2, cy: b.y + b.h / 2 }));
        if (Math.abs(m.cx - it.marker.cx) < 1e-7 && Math.abs(m.cy - it.marker.cy) < 1e-7) return;
        overrides.set('f:' + it.id, { marker: m, tag });
        ops.push(OPS.set(['signers', it.id, 'marker'], m));
      } else {
        const x = round6(b.x), y = round6(b.y);
        if (x === it.layer.x && y === it.layer.y) return;
        overrides.set('l:' + it.id, { props: { x, y }, tag });
        ops.push(OPS.set(['content', 'pages', pi, 'layers', it.li, 'x'], x), OPS.set(['content', 'pages', pi, 'layers', it.li, 'y'], y));
      }
    });
    if (!ops.length) { ui.toast('Already aligned.', { kind: 'info', timeout: 1600 }); return; }
    holdTag(tag, Studio.commit(label, ops));
    invalidate(F.BASE | F.OVER | F.CHROME | F.RULER);
  }
  function alignSel(mode) {
    const items = editableSel();
    if (!items.length) return;
    const boxes = items.map(normBox);
    const ref = items.length === 1 ? (items[0].kind === 'field' ? { x: SS.MARGIN, y: SS.MARGIN, w: 1 - 2 * SS.MARGIN, h: 1 - 2 * SS.MARGIN } : { x: 0, y: 0, w: 1, h: 1 }) : unionOf(boxes);
    const pairs = items.map((it, i) => {
      const b = Object.assign({}, boxes[i]);
      if (mode === 'left') b.x = ref.x; else if (mode === 'right') b.x = ref.x + ref.w - b.w; else if (mode === 'centre') b.x = ref.x + (ref.w - b.w) / 2;
      else if (mode === 'top') b.y = ref.y; else if (mode === 'bottom') b.y = ref.y + ref.h - b.h; else if (mode === 'middle') b.y = ref.y + (ref.h - b.h) / 2;
      return [it, b];
    });
    setNormBoxes(pairs, 'Align ' + { left: 'left', centre: 'centre', right: 'right', top: 'top', middle: 'middle', bottom: 'bottom' }[mode]);
  }
  function distributeSel(dir) {
    const items = editableSel();
    if (items.length < 3) return;
    const H = dir !== 'v';
    const list = items.map(it => ({ it, b: normBox(it) })).sort((p, q) => H ? p.b.x + p.b.w / 2 - (q.b.x + q.b.w / 2) : p.b.y + p.b.h / 2 - (q.b.y + q.b.h / 2));
    const first = list[0].b, last = list[list.length - 1].b;
    const span = H ? last.x + last.w - first.x : last.y + last.h - first.y;
    const sum = list.reduce((s, e) => s + (H ? e.b.w : e.b.h), 0);
    const gap = (span - sum) / (list.length - 1);
    let pos = H ? first.x : first.y;
    const pairs = list.map(e => { const b = Object.assign({}, e.b); if (H) { b.x = pos; pos += b.w + gap; } else { b.y = pos; pos += b.h + gap; } return [e.it, b]; });
    setNormBoxes(pairs, H ? 'Distribute horizontally' : 'Distribute vertically');
  }
  function orderSel(mode) {
    const items = editableSel();
    if (!items.length || items[0].kind !== 'layer') return;
    const page = pageObj(), layers = page.layers.slice(), ids = new Set(items.map(it => it.id));
    if (mode === 'front' || mode === 'back') {
      const moving = layers.filter(l => ids.has(l.id)), rest = layers.filter(l => !ids.has(l.id));
      const next = mode === 'front' ? rest.concat(moving) : moving.concat(rest);
      if (next.every((l, i) => l === layers[i])) return;
      Studio.commit(mode === 'front' ? 'Bring to front' : 'Send to back', [OPS.set(['content', 'pages', pIndex(), 'layers'], next)]);
      return;
    }
    let changed = false;
    if (mode === 'forward') for (let i = layers.length - 2; i >= 0; i--) { if (ids.has(layers[i].id) && !ids.has(layers[i + 1].id)) { const t = layers[i]; layers[i] = layers[i + 1]; layers[i + 1] = t; changed = true; } }
    else for (let i = 1; i < layers.length; i++) { if (ids.has(layers[i].id) && !ids.has(layers[i - 1].id)) { const t = layers[i]; layers[i] = layers[i - 1]; layers[i - 1] = t; changed = true; } }
    if (changed) Studio.commit(mode === 'forward' ? 'Bring forward' : 'Send backward', [OPS.set(['content', 'pages', pIndex(), 'layers'], layers)]);
  }
  function arrangeIn(ids, region, label) {
    const signers = ids.map(id => st.signers[id]).filter(s => s && !s.signature);
    if (!signers.length) { ui.toast('Signed fields never move by arrange.', { kind: 'info' }); return; }
    const out = Studio.arrange(st, signers, pageId, region);
    const ops = Object.keys(out).map(id => OPS.set(['signers', id, 'marker'], out[id]));
    Studio.commit(label, ops).then(r => {
      if (!r.ok) return;
      const hMm = (out[signers[0].id] || {}).h * st.doc.h;
      if (hMm < 12) ui.toast(plural(signers.length, 'field') + ' at ' + fmtMm(hMm) + " mm high. That's small to sign. Add a page or use a larger document.", { kind: 'warn' });
    });
  }
  function startRegionMode() {
    const items = selItems().filter(it => it.kind === 'field' && !it.signed);
    if (!items.length) { ui.toast('Select the unsigned fields to arrange first.', { kind: 'info' }); return; }
    regionMode = { ids: items.map(it => it.id) };
    updateCursor();
    focusStage();
    invalidate(F.OVER | F.CHROME);
  }
  function rearrangePage() {
    const page = pageObj();
    const ids = M.onPage(st, pageId).filter(s => !s.signature).map(s => s.id);
    arrangeIn(ids, page.signRegion || { x: 0.08, y: 0.62, w: 0.84, h: 0.30 }, 'Re-arrange fields');
  }

  /* ================================================================ live actions: Sign here, Send to tablet, signatures */
  function sessionWhere(sess) {
    if (!sess) return '';
    if (sess.device === 'studio') return Studio.store && sess.client === Studio.store.client ? 'Signing here' : 'Signing in the workspace';
    if (sess.device === 'kiosk') return 'Signing on the guest screen';
    if (!sess.client) return 'Waiting for a tablet';
    const d = devicesList().find(x => x.client === sess.client);
    return 'Signing on ' + (d ? d.name : 'a tablet');
  }
  /* Sign here, Send, Clear and the signed-field unlock are the core's (Studio.startSigning & co.), shared with the
     Library's Up next and the Inspector. The canvas keeps its own gate (it shakes the field) and docks the pad: the core
     opens it through the command canvas.signPad. */
  function signHere(id) {
    const s = st && st.signers[id];
    if (!s) return;
    const lr = liveReason();
    if (lr !== true) { ui.toast(lr, { kind: 'warn' }); return; }
    if (s.signature) { ui.toast(M.displayName(st, s) + ' has already signed.', { kind: 'info' }); return; }
    Studio.signHere(id);
  }
  function openPad(id) {
    if (pad && pad.signerId === id) return;
    closePad();
    if (!SS.SignPad) { ui.toast('The signing pad is not available in this build.', { kind: 'error' }); return; }
    if (editing) finishEdit(true);
    dom.padHost.hidden = false;
    removeToolbar();
    try {
      pad = new SS.SignPad({
        store: Studio.store, signerId: id, mount: dom.padHost, device: 'studio',
        notify: (msg, kind) => ui.toast(msg, { kind: kind === 'error' ? 'error' : kind === 'warn' ? 'warn' : 'info' }),
        confirm: (title, body, ok, cancel) => ui.confirm({ title, body, ok, cancel }),
        onClose: reason => {
          pad = null;
          dom.padHost.hidden = true;
          dom.padHost.replaceChildren();
          if (reason === 'confirmed') { const s = st && st.signers[id]; if (s) Studio.announce('Signed: ' + M.displayName(st, s)); }
          focusStage();
          invalidate(F.ALL);
        }
      });
      // SHOWAVE's window theme repaints every [role="dialog"] that is not docked (flat frame, grey buttons). The pad
      // is docked into the Document area, so it keeps its own look.
      if (pad && pad.root) {
        const p = pad;
        p.root.classList.add('is-docked');
        // Docked over the stage the rest of the studio stays usable, so it is a non-modal dialog (it claimed aria-modal
        // while Tab walked out of it). Esc cancels, keeping the pad's own "Discard this signature?" when there is ink.
        p.root.setAttribute('aria-modal', 'false');
        p.root.addEventListener('keydown', e => {
          if (e.key !== 'Escape' || e.defaultPrevented || pad !== p) return;
          e.preventDefault(); e.stopPropagation();
          try { p.cancel(); } catch (err) { console.error(err); }
        });
      }
    } catch (e) {
      pad = null; dom.padHost.hidden = true;
      ui.toast('The signing pad could not open: ' + e.message, { kind: 'error' });
    }
    invalidate(F.OVER | F.CHROME);
  }
  /* Is the Document panel on screen? Its area must be docked in the layout, not inert (another panel maximized or in
     focus) and the stage must have a size. Outside the panel manager (fallback grid) offsetParent is still the test. */
  function docShowing() {
    if (!dom.padHost || !dom.padHost.isConnected || !dom.root) return false;
    const area = dom.root.closest && dom.root.closest('.ol-area');
    if (area) {
      if (area.dataset.areaState !== 'docked' || area.inert || area.closest('[inert]')) return false;
      if (area.style.visibility === 'hidden') return false;
    } else if (dom.root.offsetParent === null) return false;
    return dom.root.clientWidth > 0 && dom.root.clientHeight > 0;
  }
  function closePad() { if (pad) { const p = pad; pad = null; try { p.close('exit'); } catch (e) { /* closed */ } } dom.padHost.hidden = true; dom.padHost.replaceChildren(); }
  function sendTo(id, devc) {
    const s = st && st.signers[id];
    if (!s) return;
    const lr = liveReason();
    if (lr !== true) { ui.toast(lr, { kind: 'warn' }); return; }
    Studio.sendTo(id, devc || null);      // null: the first free tablet
  }
  function clearSignature(id) { Studio.clearSignature(id); }
  function setSignedUnlocked(id, unlocked) { Studio.setSignedUnlocked(id, unlocked); invalidate(F.OVER | F.CHROME); }
  function unlockSigned(id, o) {
    const s = st && st.signers[id];
    if (!s || !s.signature) return Promise.resolve(false);
    const er = editReason();
    if (er !== true) { refuse(er); return Promise.resolve(false); }
    return Studio.unlockSigned(id, o);
  }

  /* ================================================================ in-place text editing (DESIGN §10) */
  function editText(id, o) {
    o = o || {};
    const it = layerItem(id);
    if (!it || it.layer.type !== 'text') return;
    const er = editReason();
    if (er !== true) { refuse(er); return; }
    if (it.layer.locked) { refuse('This layer is locked. Unlock it in the Layers list.'); return; }
    if (editing) finishEdit(true);
    if (crop) finishCrop(true);
    const l = it.layer;
    editing = { id, isNew: !!o.isNew, orig: { text: l.text || '', weight: l.weight, italic: !!l.italic }, weight: l.weight, italic: !!l.italic };
    const wrap = h('div', 'sg-cv-editor-wrap');
    const mirror = h('div', 'sg-cv-editor-mirror', { 'aria-hidden': 'true', 'data-preserve-typography': '' });
    const ta = h('textarea', 'sg-cv-editor', { spellcheck: 'true', 'aria-label': 'Text', 'data-preserve-typography': '', rows: '1' });
    ta.value = l.text || '';
    wrap.append(mirror, ta);
    dom.chrome.append(wrap);
    editing.wrap = wrap; editing.ta = ta; editing.mirror = mirror;
    ta.addEventListener('input', () => { syncMirror(); fitEditor(); const p = ta.selectionStart; if (ta.value[p - 1] === '{') tokenMenu(); });
    ta.addEventListener('keydown', editorKeys);
    ta.addEventListener('blur', () => setTimeout(() => {
      if (!editing || editing.ta !== ta || editing.menuOpen) return;
      const a = D().activeElement;
      if (a === ta || (a && a.closest && a.closest('.sg-menu'))) return;
      finishEdit(true);
    }, 0));
    ta.addEventListener('pointerdown', e => e.stopPropagation());
    placeEditor();
    removeToolbar();
    invalidate(F.BASE | F.OVER | F.CHROME);
    ta.focus({ preventScroll: true });
    if (o.isNew) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  function editorStyle(l, P) {
    const f = SS.FONTS[l.font] || SS.FONTS.sans, unit = Math.min(P.w, P.h);
    const size = Math.max(1, (l.size || 0.05) * unit), weight = editing && editing.weight != null ? editing.weight : (l.weight || f.weight);
    const italic = editing ? editing.italic : !!l.italic;
    const lh = size * (l.lineHeight || 1.18);
    const g = mctx();
    g.save();
    g.font = (italic ? 'italic ' : '') + weight + ' ' + size + 'px ' + f.family;
    const m = g.measureText('Hg');
    g.restore();
    const asc = m.fontBoundingBoxAscent || size * 0.8, desc = m.fontBoundingBoxDescent || size * 0.2;
    const baseline = (lh - (asc + desc)) / 2 + asc;           // CSS baseline from the top of a line box
    const box = C.layerRect(l, P);
    return { family: f.family, size, weight: weight || f.weight, italic, lh, spacing: (l.spacing || 0) * size, x: box.x, y: box.y + size * 0.92 - baseline, w: Math.max(size, box.w),
      align: l.align || 'center', color: l.color || '#1B2333', upper: !!l.upper };
  }
  function placeEditor() {
    if (!editing || !st) return;
    const it = layerItem(editing.id);
    if (!it) { finishEdit(false); return; }
    const s = editorStyle(it.layer, pageRect());
    const css = { fontFamily: s.family, fontSize: s.size + 'px', fontWeight: String(s.weight), fontStyle: s.italic ? 'italic' : 'normal', lineHeight: s.lh + 'px', letterSpacing: s.spacing + 'px',
      textAlign: s.align, textTransform: s.upper ? 'uppercase' : 'none', width: s.w + 'px' };
    Object.assign(editing.ta.style, css, { color: s.color, caretColor: s.color });
    Object.assign(editing.mirror.style, css);
    editing.wrap.style.transform = 'translate(' + s.x + 'px,' + s.y + 'px)';
    editing.wrap.style.width = s.w + 'px';
    syncMirror();
    fitEditor();
  }
  function fitEditor() {
    if (!editing) return;
    const ta = editing.ta;
    ta.style.height = 'auto';
    const hh = Math.max(ta.scrollHeight, parseFloat(ta.style.lineHeight) || 16);
    ta.style.height = hh + 'px';
    editing.mirror.style.height = hh + 'px';
    editing.wrap.style.height = hh + 'px';
  }
  function syncMirror() {
    if (!editing) return;
    const m = editing.mirror, v = editing.ta.value;
    m.replaceChildren();
    const re = /\{(title|subtitle|org|venue|date|signed|total)\}/g;
    let last = 0, r;
    while ((r = re.exec(v))) { if (r.index > last) m.append(v.slice(last, r.index)); m.append(h('mark', '', { text: r[0] })); last = r.index + r[0].length; }
    m.append(v.slice(last) + '​');
  }
  function editorKeys(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishEdit(true); return; }
    if (e.key === 'Enter' && ctrl) { e.preventDefault(); e.stopPropagation(); finishEdit(true); return; }
    if (ctrl && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); const it = layerItem(editing.id), f = SS.FONTS[it.layer.font] || SS.FONTS.sans; const w = editing.weight != null ? editing.weight : f.weight; editing.weight = w >= 700 ? (f.weight >= 700 ? 400 : f.weight) : 700; placeEditor(); return; }
    if (ctrl && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); editing.italic = !editing.italic; placeEditor(); return; }
    e.stopPropagation();                                      // typing never reaches the canvas or workspace keys
  }
  function tokenMenu() {
    if (!editing) return;
    const ta = editing.ta, r = ta.getBoundingClientRect();
    editing.menuOpen = true;
    const items = TOKENS.map(t => {
      const val = M.tokens(st, '{' + t[0] + '}');
      return { label: '{' + t[0] + '}', detail: val ? (val.length > 28 ? val.slice(0, 27) + '…' : val) : t[1] + ' (empty)', run: () => insertToken(t[0]) };
    });
    ui.menu({ x: r.left, y: r.bottom + 4, doc: D() }, [{ header: 'Insert a field' }].concat(items), { focusFirst: true, onClose: () => { if (editing) { editing.menuOpen = false; setTimeout(() => editing && editing.ta.focus({ preventScroll: true }), 0); } } });
  }
  function insertToken(name) {
    if (!editing) return;
    const ta = editing.ta, p = ta.selectionStart;
    const before = ta.value.slice(0, p), after = ta.value.slice(p);
    const head = before.endsWith('{') ? before.slice(0, -1) : before;
    ta.value = head + '{' + name + '}' + after;
    const caret = head.length + name.length + 2;
    ta.setSelectionRange(caret, caret);
    syncMirror(); fitEditor();
  }
  function finishEdit(commitIt) {
    const e = editing;
    if (!e) return;
    editing = null;
    const text = e.ta.value;
    e.wrap.remove();
    const it = layerItem(e.id);
    if (commitIt && it) {
      const pi = pIndex(), base = ['content', 'pages', pi, 'layers', it.li];
      if (!text.trim()) {
        Studio.commit('Remove text', [OPS.set(['content', 'pages', pi, 'layers'], pageObj().layers.filter(l => l.id !== e.id))]);
      } else {
        const ops = [], props = {};
        if (text !== e.orig.text) { ops.push(OPS.set(base.concat('text'), text)); props.text = text; }
        if (e.weight !== e.orig.weight && e.weight != null) { ops.push(OPS.set(base.concat('weight'), e.weight)); props.weight = e.weight; }
        if (e.italic !== e.orig.italic) { ops.push(OPS.set(base.concat('italic'), e.italic)); props.italic = e.italic; }
        if (ops.length) { const tag = newTag(); overrides.set('l:' + e.id, { props, tag }); holdTag(tag, Studio.commit('Edit text', ops)); }
      }
    }
    if (dom.stage && D().activeElement !== dom.stage && !(D().activeElement && D().activeElement.closest && D().activeElement.closest('.sg-cv-mt'))) focusStage();
    invalidate(F.BASE | F.OVER | F.CHROME);
  }

  /* ================================================================ crop mode (images with fit Cover) */
  function startCrop(id) {
    const it = layerItem(id);
    if (!it || it.layer.type !== 'image') return;
    if ((it.layer.fit || 'cover') !== 'cover') { ui.toast('Crop works with Cover. Choose Fit › Cover first.', { kind: 'info' }); return; }
    const er = editReason();
    if (er !== true) { refuse(er); return; }
    if (!assets[it.layer.mediaId]) { ensureAssets(); ui.toast('The image is still loading.', { kind: 'info' }); return; }
    if (editing) finishEdit(true);
    crop = { id, start: { fx: it.layer.fx == null ? 0.5 : it.layer.fx, fy: it.layer.fy == null ? 0.5 : it.layer.fy }, tag: newTag() };
    Studio.select({ kind: 'layer', id }, { source: 'canvas' });
    removeToolbar();
    updateCursor();
    ui.toast('Drag the image to set the crop. Enter or Esc to finish.', { kind: 'info', timeout: 3000 });
    invalidate(F.OVER | F.CHROME);
  }
  function cropGeom(it, P) {
    const l = it.layer, img = assets[l.mediaId], r = C.layerRect(l, P);
    if (!img) return null;
    const a = img.width / img.height, d = C.cover(r, a);
    const fx = l.fx == null ? 0.5 : l.fx, fy = l.fy == null ? 0.5 : l.fy;
    d.x = clamp(r.x + r.w / 2 - d.w * fx, r.x + r.w - d.w, r.x);
    d.y = clamp(r.y + r.h / 2 - d.h * fy, r.y + r.h - d.h, r.y);
    return { r, d, img, fx, fy };
  }
  function cropArea(it) { const g = cropGeom(it, pageRect()); return g ? unionOf([g.r, g.d]) : boxOf(it); }
  function drawCrop(g, P) {
    const it = layerItem(crop.id);
    if (!it) { crop = null; return; }
    const cg = cropGeom(it, P);
    if (!cg) return;
    const d = V.dpr;
    g.save();
    g.setTransform(d, 0, 0, d, 0, 0);
    g.beginPath(); g.rect(0, 0, V.W, V.H); g.rect(cg.r.x, cg.r.y, cg.r.w, cg.r.h); g.clip('evenodd');
    g.globalAlpha = 0.3; g.imageSmoothingQuality = 'high';
    g.drawImage(cg.img, cg.d.x, cg.d.y, cg.d.w, cg.d.h);
    g.restore();
    strokeBox(g, cg.d, theme.accent, { dash: [4, 3], alpha: 0.8 });
    strokeBox(g, cg.r, theme.accent);
    // focal point: a 16 px accent cross
    const fx = cg.d.x + cg.d.w * cg.fx, fy = cg.d.y + cg.d.h * cg.fy;
    strokeLine(g, fx - 8, fy, fx + 8, fy, theme.accent);
    strokeLine(g, fx, fy - 8, fx, fy + 8, theme.accent);
  }
  function startCropDrag(e, pt, it) {
    const cg = cropGeom(it, pageRect());
    if (!cg) return;
    gesture = { type: 'crop', pointerId: e.pointerId, start: pt, d0: Object.assign({}, cg.d), r: cg.r, started: true, item: it };
    capture(e.pointerId);
  }
  function cropUpdate(g, pt) {
    const d = g.d0, r = g.r;
    const x = clamp(d.x + pt.x - g.start.x, r.x + r.w - d.w, r.x), y = clamp(d.y + pt.y - g.start.y, r.y + r.h - d.h, r.y);
    const fx = d.w > r.w + 0.5 ? clamp((r.x + r.w / 2 - x) / d.w, 0, 1) : 0.5, fy = d.h > r.h + 0.5 ? clamp((r.y + r.h / 2 - y) / d.h, 0, 1) : 0.5;
    overrides.set('l:' + crop.id, { props: { fx: round6(fx), fy: round6(fy) }, tag: crop.tag });
    g.readout = 'Focal point ' + Math.round(fx * 100) + ' % · ' + Math.round(fy * 100) + ' %';
    invalidate(F.BASE | F.OVER | F.CHROME);
  }
  function endCropDrag() { gesture = null; invalidate(F.OVER | F.CHROME); }
  function finishCrop(commitIt) {
    const c = crop;
    if (!c) return;
    crop = null;
    const ov = overrides.get('l:' + c.id), it = layerItem(c.id);
    if (commitIt && ov && ov.tag === c.tag && it) {
      const pi = pIndex();
      holdTag(c.tag, Studio.commit('Adjust crop', [OPS.set(['content', 'pages', pi, 'layers', it.li, 'fx'], ov.props.fx), OPS.set(['content', 'pages', pi, 'layers', it.li, 'fy'], ov.props.fy)]));
    } else dropTag(c.tag);
    updateCursor();
    invalidate(F.ALL);
  }

  /* ================================================================ Alt measuring */
  function updateMeasure(pt) {
    const items = selItems();
    if (!altDown || !items.length || gesture || !pt) { if (measure) { measure = null; invalidate(F.OVER | F.CHROME); } return; }
    const P = pageRect(), S = unionOf(items.map(it => boxOf(it, P)));
    const hit = hitTest(pt, {});
    const selKeys = new Set(items.map(keyOf));
    const lbl = v => fmtMm(toMm(Math.abs(v))).replace(/\.0$/, '');
    const out = [];
    if (hit && !selKeys.has(keyOf(hit))) {
      const T = boxOf(hit, P);
      const cy = (Math.max(S.y, T.y) + Math.min(S.y + S.h, T.y + T.h)) / 2, cx = (Math.max(S.x, T.x) + Math.min(S.x + S.w, T.x + T.w)) / 2;
      const ovY = S.y < T.y + T.h && S.y + S.h > T.y, ovX = S.x < T.x + T.w && S.x + S.w > T.x;
      const yc = ovY ? cy : S.y + S.h / 2, xc = ovX ? cx : S.x + S.w / 2;
      if (T.x >= S.x + S.w) out.push({ axis: 'x', a: S.x + S.w, b: T.x, c: yc, label: lbl(T.x - S.x - S.w) });
      else if (T.x + T.w <= S.x) out.push({ axis: 'x', a: T.x + T.w, b: S.x, c: yc, label: lbl(S.x - T.x - T.w) });
      else { if (Math.abs(T.x - S.x) > 0.5) out.push({ axis: 'x', a: Math.min(T.x, S.x), b: Math.max(T.x, S.x), c: yc, label: lbl(T.x - S.x) }); if (Math.abs(T.x + T.w - S.x - S.w) > 0.5) out.push({ axis: 'x', a: Math.min(T.x + T.w, S.x + S.w), b: Math.max(T.x + T.w, S.x + S.w), c: yc, label: lbl(T.x + T.w - S.x - S.w) }); }
      if (T.y >= S.y + S.h) out.push({ axis: 'y', a: S.y + S.h, b: T.y, c: xc, label: lbl(T.y - S.y - S.h) });
      else if (T.y + T.h <= S.y) out.push({ axis: 'y', a: T.y + T.h, b: S.y, c: xc, label: lbl(S.y - T.y - T.h) });
      else { if (Math.abs(T.y - S.y) > 0.5) out.push({ axis: 'y', a: Math.min(T.y, S.y), b: Math.max(T.y, S.y), c: xc, label: lbl(T.y - S.y) }); if (Math.abs(T.y + T.h - S.y - S.h) > 0.5) out.push({ axis: 'y', a: Math.min(T.y + T.h, S.y + S.h), b: Math.max(T.y + T.h, S.y + S.h), c: xc, label: lbl(T.y + T.h - S.y - S.h) }); }
    } else if (inside(pt, P)) {
      out.push({ axis: 'x', a: P.x, b: S.x, c: S.y + S.h / 2, label: lbl(S.x - P.x) }, { axis: 'x', a: S.x + S.w, b: P.x + P.w, c: S.y + S.h / 2, label: lbl(P.x + P.w - S.x - S.w) },
        { axis: 'y', a: P.y, b: S.y, c: S.x + S.w / 2, label: lbl(S.y - P.y) }, { axis: 'y', a: S.y + S.h, b: P.y + P.h, c: S.x + S.w / 2, label: lbl(P.y + P.h - S.y - S.h) });
    }
    measure = out.length ? out.filter(m => m.b - m.a > 0.5) : null;
    invalidate(F.OVER | F.CHROME);
  }

  /* ================================================================ commands */
  function registerCommands() {
    const c = (id, def) => mod.command(id, def);
    const ready = () => st && pageObj() ? true : 'Open a page first.';
    const anySel = () => selItems().length ? true : 'Select something on the page first.';
    const editSel = () => { const a = anySel(); if (a !== true) return a; const er = editReason(); return er; };
    c('zoom.in', { run: () => zoomStep(1), enabled: () => ready() === true ? (V.zoom * 100 < 1600 - 0.01 ? true : 'Already at 1600 %') : ready() });
    c('zoom.out', { run: () => zoomStep(-1), enabled: () => ready() === true ? (V.zoom * 100 > 5 + 0.01 ? true : 'Already at 5 %') : ready() });
    c('zoom.fit', { run: () => fitView('fit'), enabled: ready });
    c('zoom.width', { run: () => fitView('width'), enabled: ready });
    c('zoom.actual', { run: () => zoomTo(1), enabled: ready });
    c('zoom.selection', { run: () => zoomSelection(), enabled: ready });
    c('zoom.set', { run: pct => zoomTo(clamp(+pct || 100, 5, 1600) / 100), enabled: ready, label: 'Zoom' });
    c('canvas.reveal', { run: arg => reveal(arg), enabled: ready });
    c('edit.copy', { run: copySel, enabled: anySel });
    c('edit.paste', { run: paste, enabled: () => !clipboard ? 'Nothing to paste. Copy fields or layers first.' : insertReason() });
    c('edit.duplicate', { run: duplicateSel, enabled: editSel });
    c('edit.delete', { run: removeSel, enabled: editSel });
    c('edit.selectAll', { run: selectAllFields, enabled: () => ready() !== true ? ready() : M.onPage(st, pageId).length ? true : 'There are no fields on this page.' });
    c('arrange.align', { run: a => alignSel(a), enabled: () => { const r = editSel(); if (r !== true) return r; return editableSel(true).length ? true : 'Signed fields are locked. Unlock to adjust.'; } });
    c('arrange.distribute', { run: a => distributeSel(a), enabled: () => { const r = editSel(); if (r !== true) return r; return editableSel(true).length >= 3 ? true : 'Select three or more to distribute.'; } });
    c('arrange.region', { run: startRegionMode, enabled: () => { const r = editSel(); if (r !== true) return r; const items = selItems(); return items[0].kind === 'field' && items.some(it => !it.signed) ? true : 'Select the unsigned fields to arrange.'; } });
    c('arrange.rearrange', { run: rearrangePage, enabled: () => { if (ready() !== true) return ready(); const er = editReason(); if (er !== true) return er; return M.onPage(st, pageId).some(s => !s.signature) ? true : 'There are no unsigned fields on this page.'; } });
    c('arrange.order', { run: a => orderSel(a), enabled: () => { const r = editSel(); if (r !== true) return r; return selItems()[0].kind === 'layer' ? true : 'Fields are drawn in signing order. Reorder them in Signatories.'; } });
    c('insert.text', { run: () => insertText(), enabled: insertReason });
    c('insert.image', { run: () => insertImageMenu(), enabled: insertReason });
    c('insert.shape', { run: k => insertShape(k || 'rect'), enabled: insertReason });
  }

  /* ================================================================ lifecycle hooks */
  function readTheme() {
    const cs = getComputedStyle(dom.root);
    const v = (n, f) => (cs.getPropertyValue(n) || '').trim() || f;
    theme = { accent: v('--sg-sel', v('--color-accent', '#0A84FF')), handle: v('--sg-handle', '#FFFFFF'), head: v('--head', '#151515'), n700: v('--n700', '#424344'), n500: v('--n500', '#909192'),
      panel2: v('--panel2', '#1E1E1E'), line: v('--line', '#030405'), font: cs.fontFamily || 'Segoe UI, system-ui, sans-serif' };
  }
  function mount(context) {
    mod = context; ui = mod.ui; units = mod.units;
    const host = mod.region('document');
    build(host);
    try { const u = U.store.get('showave.signing.rulerUnit', 'mm'); if (RULER_STEPS[u]) rulerUnit = u; } catch (e) { /* ignore */ }
    readTheme();
    registerCommands();
    mod.on('view', (v, keys) => {
      if (keys && keys.some(k => k === 'rulers')) { dom.root.classList.toggle('no-rulers', !Studio.view.rulers); layout(); }
      invalidate(F.OVER | F.CHROME | F.RULER);
    });
    mod.on('onair', () => invalidate(F.BAR | F.OVER | F.CHROME));
    mod.on('prefs', () => invalidate(F.BAR | F.OVER | F.CHROME));
    mod.on('status', () => { if (!Studio.status.ok && gesture) cancelGesture(); invalidate(F.BAR | F.OVER | F.CHROME); });
    mod.on('presence', () => invalidate(F.CHROME));
    mod.on('live', () => { const s = st && st.session, sg = s && st.signers[s.signerId]; if (sg && sg.marker && sg.marker.page === pageId) invalidate(F.INK); });
    mod.on('refused', () => shake());
    mod.on('resize', () => layout());
    mod.on('project', () => { V.sized = false; V.fit = 'fit'; clipboard = null; closePad(); padResumed = null; resetModes(); overrides.clear(); });
    mod.on('channel', () => { V.sized = false; V.fit = 'fit'; closePad(); padResumed = null; resetModes(); overrides.clear(); });
    mod.on('signedunlock', () => invalidate(F.OVER | F.CHROME));
    mod.on('lastdevice', () => invalidate(F.CHROME));
    // The core opens the signing pad here (Sign here from Up next, the Inspector or this toolbar), docked over the stage,
    // but only while the Document panel is really on screen. The panel manager hides a panel with visibility and moves
    // it off-screen (offsetParent stays set), so the Show layout, a maximized or focused panel, or Document in its own
    // window used to get an invisible pad that held the session. Then the core opens its full-window pad instead.
    mod.command('canvas.signPad', { label: 'Open the signing pad',
      enabled: () => docShowing() ? true : 'The Document panel is not showing.',
      run: id => openPad(id) });
    // A pad already open here moves to the core's full-window pad when the Document panel leaves the screen (a switch to
    // the Show layout, Hide, Maximize or Focus on another panel). Strokes already made stay: they are in the session.
    let moveWait = null;
    const movePad = () => {
      moveWait = null;
      if (!pad || docShowing()) return;
      const id = pad.signerId;
      closePad();
      if (st && st.session && st.session.signerId === id && !(st.signers[id] && st.signers[id].signature)) Studio.openPad(id);
    };
    const onAreas = e => {
      if (!pad || moveWait || (e && e.detail && e.detail.id && e.detail.id !== 'signing') || docShowing()) return;
      // A stroke being drawn is finished first (pen up, or 2 s at most), so the line in progress is kept.
      if (pad.capture) {
        const W3 = Win(), done = () => { if (!moveWait) return; clearTimeout(moveWait.timer); W3.removeEventListener('pointerup', done, true); W3.removeEventListener('pointercancel', done, true); setTimeout(movePad, 60); };
        moveWait = { timer: setTimeout(done, 2000) };
        W3.addEventListener('pointerup', done, true);
        W3.addEventListener('pointercancel', done, true);
        return;
      }
      movePad();
    };
    Win().addEventListener('showave:areas-changed', onAreas);
    winOffs.push(() => Win().removeEventListener('showave:areas-changed', onAreas));
    const W2 = Win();
    if (W2.ResizeObserver) { ro = new W2.ResizeObserver(() => layout()); ro.observe(dom.viewport); }
    const onResize = () => layout();
    W2.addEventListener('resize', onResize);
    winOffs.push(() => W2.removeEventListener('resize', onResize));
    pageId = Studio.page;
    layout();
    invalidate(F.ALL);
  }
  function resetModes() {
    if (editing) finishEdit(false);
    crop = null; regionMode = null; gesture = null; moveOff = null; feedback = null; measure = null; hover = null;
    if (nudge) { clearTimeout(nudge.timer); nudge = null; }
  }
  function opsFlags(ops) {
    let f = 0;
    for (const op of ops || []) {
      const p = op.path || [];
      if (!p.length) return F.ALL;
      const k = p[0];
      if (k === 'session') f |= p.length <= 1 ? F.BASE | F.INK | F.CHROME : F.INK;
      else if (k === 'scenes' || k === 'cue' || k === 'celebration') f |= F.BAR;
      else if (k === 'settings') { if (p.length === 1 || ['darkness', 'ink', 'captions', 'captionFont', 'fieldStyle'].includes(p[1])) f |= F.BASE | F.INK; else f |= F.BAR; }
      else if (k === 'content' && p[1] === 'media') { assetsFailed = Object.create(null); f |= F.BASE; }
      else f |= F.BASE | F.BAR | F.RULER;
    }
    return f;
  }
  function update(state, meta) {
    meta = meta || {};
    const prev = st;
    // The page on screen in its own size (sign-page-sizes-2026-11-22): the record seen through that page.
    st = state ? M.pageState(state, Studio.page || (state.content.pages[0] || {}).id || null) : state;
    if (!state) {
      pageId = null; closePad(); resetModes(); overrides.clear();
      invalidate(F.ALL);
      return;
    }
    const pid = Studio.page || (state.content.pages[0] || {}).id || null;
    const pageChanged = pid !== pageId;
    pageId = pid;
    if (pageChanged) resetModes();
    releaseOverrides();
    if (editing && !layerItem(editing.id)) finishEdit(false);
    if (crop && !layerItem(crop.id)) crop = null;
    if (nudge) nudge.items = nudge.items.filter(e => itemOf(e.it.kind, e.it.id));
    // Resume a signing this workspace started (after a reload), once per session.
    const sess = state.session;
    if (sess && sess.device === 'studio' && Studio.store && sess.client === Studio.store.client && !pad && padResumed !== sess.startedAt && state.signers[sess.signerId] && !state.signers[sess.signerId].signature) {
      padResumed = sess.startedAt;
      // Through the core, which docks it here only when the Document panel is on screen (else its full-window pad).
      setTimeout(() => { if (st && st.session && st.session.startedAt === sess.startedAt && !pad) Studio.openPad(sess.signerId); }, 0);
    }
    const docChanged = !prev || prev.doc.w !== st.doc.w || prev.doc.h !== st.doc.h;
    if (!V.sized || (docChanged && (V.fit || meta.full))) { if (V.W && pageObj()) { applyFit(V.fit || 'fit'); V.sized = true; viewChanged(true); } else layout(); }
    else if (docChanged) { clampPan(); viewChanged(true); }
    const flags = meta.full || !prev || pageChanged ? F.ALL : opsFlags(meta.ops);
    invalidate(flags | F.OVER | F.CHROME | F.BAR);
  }
  function select(sel, source) {
    if (editing && !(sel && sel.kind === 'layer' && sel.ids.includes(editing.id))) finishEdit(true);
    if (crop && !(sel && sel.kind === 'layer' && sel.id === crop.id)) finishCrop(true);
    if (nudge) flushNudge();
    if (regionMode && source !== 'canvas') { regionMode = null; updateCursor(); }
    if (st && sel && (sel.kind === 'field' || sel.kind === 'layer') && sel.id && source && source !== 'canvas' && source !== 'mount' && source !== 'repair') {
      Win().requestAnimationFrame(() => { if (Studio.selection.id === sel.id) reveal({ kind: sel.kind, id: sel.id }); });
    }
    invalidate(F.OVER | F.CHROME | F.RULER);
  }
  function page(id) {
    if (id === pageId) return;
    pageId = id;
    // A page of another size (sign-page-sizes-2026-11-22): the record is seen through it, and the view fits it again.
    const was = st;
    if (st) st = M.pageState(st, id);
    if (was && st && (was.doc.w !== st.doc.w || was.doc.h !== st.doc.h)) { if (V.W && pageObj() && V.fit) { applyFit(V.fit); viewChanged(true); } else { clampPan(); viewChanged(true); } }
    resetModes();
    invalidate(F.ALL);
  }
  function tool(t) {
    if (t !== 'select') { if (crop) finishCrop(true); regionMode = null; }
    updateCursor();
    invalidate(F.OVER | F.CHROME);
  }
  function visibility(on) { if (on) { layout(); invalidate(F.ALL); } }
  function appearance() { readTheme(); invalidate(F.ALL); }
  function dispose() {
    closePad();
    if (nudge) flushNudge();
    if (raf) Win().cancelAnimationFrame(raf);
    clearTimeout(sharpTimer); clearTimeout(animTimer); clearTimeout(mt.hideTimer);
    if (ro) ro.disconnect();
    winOffs.splice(0).forEach(f => f());
    if (dom.root) dom.root.remove();
    Studio.setZoom(null);
    Studio.setPointer(null);
  }

  Studio.register('canvas', {
    mount, update, select, page, tool, visibility, appearance, dispose,
    // Helpers for other modules through Studio.module('canvas'). The signed-field unlock now lives in the core
    // (Studio.isSignedUnlocked / unlockSigned); these two stay as thin aliases.
    isSignedUnlocked: id => unlockedSigned.has(id),
    setSignedUnlocked: (id, v, o) => v ? unlockSigned(id, o) : (setSignedUnlocked(id, false), Promise.resolve(true)),
    signHere: id => signHere(id),
    sendTo: (id, device) => sendTo(id, device || null),
    view: () => ({ zoom: V.zoom, fit: V.fit, pageRect: st && pageObj() ? pageRect() : null })
  });
})();
