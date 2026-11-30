/* SHOWAVE Sign: the Inspector (the right contextual panel; DESIGN.md §13, STUDIO-API.md).

   Three tabs, each a column of folding sections built from the studio UI kit:
     Design   follows the canvas selection: Signature field, Layer, Page, Document, Details, Signing look.
     Show     follows PVW (or the scene picked in the strip): Scene, Look, Celebration, Output,
              On screens through SHOWAVE, Devices, Show settings.
     Deliver  Export (contributed by the export module through ctx.contribute('inspector.section')), Share, Record.

   Every change is one Studio.commit with a sentence-case label. Bursts (arrow steps, label scrubs, focal-point drags)
   commit once at the end, so a gesture is one undo step. A section builds its controls once per subject (the
   selected field, the current page, the inspected scene) and afterwards only refreshes values, so a remote change never
   interrupts typing. Fold state is remembered per device by ui.sect ("in.*" keys). Live actions (Sign here, Send to
   tablet, Clear signature) bypass the on-air lock; design controls on the on-air page show the lock and an Unlock. */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;
  const SS = Studio.SS, U = SS.util, M = SS.model, C = SS.compose, OPS = SS.ops;

  const FOLDS_KEY = 'showave.signing.folds';
  const USER_TAB_MS = 10000;
  const TABS = [{ id: 'design', label: 'Design' }, { id: 'show', label: 'Show' }, { id: 'deliver', label: 'Deliver' }];
  const TOKENS = ['title', 'subtitle', 'org', 'venue', 'date', 'signed', 'total'];
  const KINDS = [['certificate', 'Certificate'], ['ceremony', 'Signing ceremony'], ['launch', 'Book or product launch']];
  const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold']];
  const DPIS = SS.DOC_LIMITS.dpi;
  const SCREEN_SHORT = { hd: 'Full HD', uhd: '4K UHD', qhd: 'QHD', wuxga: 'WUXGA', 'led-wide': 'LED wide', 'led-panel': 'LED panel',
    ultrawide: 'Ultra-wide', portrait: 'Portrait', square: 'Square' };
  const NO_TABLET = 'No tablet paired. Pair one in Inspector › Show › Devices.';
  const OFFLINE = 'Editing is paused while offline.';

  /* ================================================================ module state */
  let ctx = null, ui = null, units = null;
  let host = null, tabsEl = null, scroller = null;
  const panes = {};
  let tab = 'design', userTabAt = 0;
  const scrollPos = {};
  const dirty = { design: true, show: true, deliver: true };
  let built = false, renderQueued = false;
  const own = [];                         // section controllers this module owns
  const contribs = new Map();             // contribution item -> controller
  let sceneTarget = null, pvwId = null;   // Show › Scene subject: the last of (selected scene, PVW)
  // Signed fields the operator unlocked to adjust: kept by the core (Studio.isSignedUnlocked), so the canvas and the
  // Inspector always agree. clear() is a no-op: the core clears it on a project or channel switch.
  const unlockedSigned = {
    has: id => !!(Studio.isSignedUnlocked && Studio.isSignedUnlocked(id)),
    add: id => Studio.setSignedUnlocked(id, true), delete: id => Studio.setSignedUnlocked(id, false), clear() {}
  };
  const remote = { info: null, share: null, exports: null, history: null, pin: null, errors: {}, loading: {}, at: {} };
  let remoteKey = '';                     // project + channel the remote data belongs to
  let deliverTimer = 0, historyTimer = 0;
  const winSubs = [];
  let celebration = null;                 // the running celebration preview {stop}

  const sel = () => Studio.selection;
  const stNow = () => ctx && ctx.state;
  let offSel = null;            // SS.sceneSelection subscription (Show › Sources)
  const storeNow = () => ctx && ctx.store;
  const r1 = v => Math.round(v * 10) / 10;
  const r5 = v => Math.round(v * 1e5) / 1e5;
  const clamp = U.clamp;
  const pad2 = n => String(n).padStart(2, '0');
  function el(tag, cls, attrs, children) { return ui.el(tag, cls, attrs, children); }
  function editReason() { const c = Studio.canEdit(); return c === true ? false : c; }
  function lockFor(ops) { return Studio.lockReason(ops) || false; }
  function online() { const s = storeNow(); return !!(s && s.status && s.status.ok); }
  function folds() { return U.store.get(FOLDS_KEY, {}) || {}; }
  function cssVar(name, fallback) {
    try { const v = getComputedStyle(host || document.documentElement).getPropertyValue(name).trim(); return v || fallback; } catch (e) { return fallback; }
  }
  function dpr() { return Math.min(2, Math.max(1, (host && host.ownerDocument.defaultView || window).devicePixelRatio || 1)); }
  function workspaceHost() {
    for (const w of [window, window.parent, window.top]) { try { const h = w && w.OpenLiveWorkspaceHost; if (h && typeof h.activate === 'function') return h; } catch (e) { /* cross-origin */ } }
    return null;
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /* ================================================================ record helpers */
  function layerAt(state, id) {
    const pages = state.content.pages;
    for (let pi = 0; pi < pages.length; pi++) {
      const li = pages[pi].layers.findIndex(l => l.id === id);
      if (li >= 0) return { pi, li, page: pages[pi], layer: pages[pi].layers[li] };
    }
    return null;
  }
  function currentPageId(state) {
    const s = sel();
    if (s.kind === 'page' && M.page(state, s.id)) return s.id;
    if (Studio.page && M.page(state, Studio.page)) return Studio.page;
    return state.content.pages[0] ? state.content.pages[0].id : null;
  }
  // The record seen through the current page (sign-page-sizes-2026-11-22): millimetres on a page are in its own size.
  function pv(state) { return state ? M.pageState(state, currentPageId(state)) : state; }
  function pageLabel(state, p) { const i = M.pageIndex(state, p.id); return (i + 1) + ' · ' + (p.name || 'Page'); }
  function pageOptions(state) { return state.content.pages.map(p => [p.id, pageLabel(state, p)]); }
  function fieldBox(state, m) {
    const D = M.pageDoc(state, m.page) || state.doc, H = m.h * D.h, W = H * m.aspect;   // its page's own size (sign-page-sizes)
    return { x: m.cx * D.w - W / 2, y: m.cy * D.h - H / 2, w: W, h: H };
  }
  function markerFrom(state, m, b, fixedAspect) {
    const D = M.pageDoc(state, m.page) || state.doc;
    const out = { page: m.page, cx: (b.x + b.w / 2) / D.w, cy: (b.y + b.h / 2) / D.h, h: b.h / D.h,
      aspect: fixedAspect || clamp(b.w / Math.max(0.01, b.h), 1.5, 8) };
    C.clampMarker(out, D.w / D.h);
    out.cx = r5(out.cx); out.cy = r5(out.cy); out.h = r5(out.h); out.aspect = Math.round(out.aspect * 1000) / 1000;
    return out;
  }
  function signedAspect(s) { return s.signature ? (s.signature.aspect || s.marker.aspect) : null; }
  /* Only the marker keys that changed, so two quick edits (X, then Y) never overwrite each other with a stale copy. */
  function markerOps(s, next) {
    return ['page', 'cx', 'cy', 'h', 'aspect'].filter(k => next[k] !== s.marker[k]).map(k => OPS.set(['signers', s.id, 'marker', k], next[k]));
  }
  function mixedOf(list, fn) {
    if (!list.length) return [null, false];
    const v0 = fn(list[0]);
    return [v0, list.some(x => { const v = fn(x); return typeof v === 'number' && typeof v0 === 'number' ? Math.abs(v - v0) > 1e-4 : v !== v0; })];
  }
  function pagePalette(state, page) {
    const set = new Set();
    const add = c => { if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) set.add(c.toUpperCase()); };
    if (page) { add(page.bg); add(page.frameColor); page.layers.forEach(l => { add(l.color); add(l.fill); add(l.stroke); }); }
    return [...set].slice(0, 16);
  }
  let measureCtx = null;
  function textHeightMm(state, layer) {
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
    state = pv(state);   // the current page's own size (sign-page-sizes)
    const k = 4, L = C.textLayout(measureCtx, state, layer, { x: 0, y: 0, w: state.doc.w * k, h: state.doc.h * k });
    return L.box.h / k;
  }
  function printDpi(state, layer, media) {
    if (!media || !media.w || !media.h) return null;
    state = pv(state);   // the current page's own size (sign-page-sizes)
    const bw = layer.w * state.doc.w, bh = layer.h * state.doc.h;
    if (!(bw > 0 && bh > 0)) return null;
    const mmPerPx = layer.fit === 'contain' ? Math.min(bw / media.w, bh / media.h) : Math.max(bw / media.w, bh / media.h);
    return Math.round(25.4 / mmPerPx);
  }
  function ratio(w, h) {
    const g = (a, b) => b ? g(b, a % b) : a, d = g(Math.round(w), Math.round(h)) || 1, a = Math.round(w) / d, b = Math.round(h) / d;
    if (a === 8 && b === 5) return '16:10';
    return a <= 32 && b <= 32 ? a + ':' + b : (w / h).toFixed(2) + ' : 1';
  }
  function deviceWord(device) { return device === 'tablet' ? 'on a tablet' : device === 'kiosk' ? 'on the guest screen' : 'in the studio'; }
  function sessionWhere(state, ses) {
    const s = storeNow();
    if (ses.device === 'tablet') {
      if (!ses.client) return 'waiting for a free tablet';
      const d = Studio.devices().find(x => x.client === ses.client);
      return 'on ' + (d ? d.name : 'a tablet');
    }
    if (ses.device === 'kiosk') return 'on the guest screen';
    return s && ses.client === s.client ? 'on this PC' : 'in the studio';
  }
  function statusOf(state, s) {
    if (s.signature) return { glyph: 'signed', text: 'Signed ' + (U.time(s.signature.signedAt) || '') + ' ' + deviceWord(s.signature.device) };
    if (state.session && state.session.signerId === s.id) {
      const ses = state.session;
      return { glyph: 'signing', text: ses.device === 'tablet' && !ses.client ? 'Waiting for a free tablet' : 'Signing ' + sessionWhere(state, ses) };
    }
    if (!s.marker || !M.page(state, s.marker.page)) return { glyph: 'unplaced', text: 'Not placed on a page' };
    return { glyph: 'waiting', text: 'Waiting' };
  }
  function sceneOf(state) {
    let sc = sceneTarget && M.scene(state, sceneTarget);
    if (!sc && pvwId) sc = M.scene(state, pvwId);
    if (!sc) sc = M.liveScene(state);
    return sc || state.scenes[0] || null;
  }
  function sceneIdx(state, sc) { return state.scenes.indexOf(sc); }

  /* ================================================================ commits */
  /* put(section, label, ops, opts): Studio.commit, then on refusal leave any focused field and show the record again. */
  function put(s, label, ops, opts) {
    if (!ops || !ops.length) return Promise.resolve({ ok: true, empty: true });
    return ctx.commit(label, ops, opts).then(r => {
      if (!r.ok && s) {
        const a = document.activeElement;
        if (a && s.sect.el.contains(a) && a.blur) a.blur();
        if (r.locked) ui.shake(s.sect.head);
        refresh(s);
      }
      return r;
    });
  }
  function settingsOp(key, value) { return OPS.set(['settings', key], value); }

  /* ================================================================ section framework */
  function makeSection(spec) {
    const s = { spec, id: spec.id, tab: spec.tab, order: spec.order, ident: null, binds: [], cleanups: [], els: {}, stale: true };
    s.sect = ui.sect({ title: spec.title, key: spec.key, folded: !!spec.folded, onToggle: open => {
      if (open && s.stale) refresh(s);
      if (spec.onToggle) spec.onToggle(s, open);
    } });
    s.sect.el.classList.add('sg-in-sect');
    s.sect.el.dataset.sgIn = spec.id;
    s.sect.el.hidden = true;
    return s;
  }
  /* bind(section, control, apply(control, state), {live, free, disabled(state) -> reason | false}): refreshed on every
     sync. Design controls are disabled while offline or locked on air; live ones only while offline; free ones only by
     their own disabled(). */
  function bind(s, ctl, apply, o) { s.binds.push({ ctl, apply, o: o || {} }); return ctl; }
  /* after(section, fn(state)): runs after the binds registered before it (adjust one part of a compound control). */
  function after(s, fn) { s.binds.push({ ctl: {}, apply: (c, st) => fn(st), o: {} }); }
  /* Refill a select only when its options change (a refill would close an open list). */
  function setOpts(c, opts, v) {
    const key = JSON.stringify(opts);
    if (c._optsKey !== key) { c._optsKey = key; c.setOptions(opts, v); } else c.setValue(v);
  }
  function teardown(s) {
    s.cleanups.splice(0).forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
    s.binds = []; s.els = {}; s.ident = null;
    s.sect.body.replaceChildren();
  }
  function refresh(s) { renderSection(s, stNow(), null); }
  function renderSection(s, state, meta) {
    const vis = !!state && (s.spec.visible ? !!s.spec.visible(state) : true);
    s.sect.el.hidden = !vis;
    if (!vis) { if (s.ident !== null) teardown(s); return; }
    if (s.spec.head) try { s.spec.head(s, state); } catch (e) { console.error(e); }
    if (s.sect.isFolded()) { s.stale = true; return; }
    s.stale = false;
    const id = s.spec.ident ? String(s.spec.ident(state)) : 'static';
    if (id !== s.ident) {
      teardown(s);
      s.ident = id;
      try { s.spec.build(s, state); } catch (e) {
        console.error('[Signing] inspector section "' + s.id + '" failed', e);
        s.sect.body.replaceChildren(ui.note('This section could not be shown: ' + (e.message || e), 'warn'));
        return;
      }
    }
    s.editR = editReason();
    s.lockR = s.spec.lock ? (s.spec.lock(state) || false) : false;
    try { if (s.spec.sync) s.spec.sync(s, state, meta); } catch (e) { console.error('[Signing] inspector sync "' + s.id + '"', e); }
    for (const b of s.binds) {
      try {
        if (b.apply) b.apply(b.ctl, state);
        if (b.ctl.setDisabled) {
          const own2 = b.o.disabled ? b.o.disabled(state) : false;
          b.ctl.setDisabled(b.o.free ? own2 || false : own2 || (b.o.live ? s.editR : (s.editR || s.lockR)) || false);
        }
      } catch (e) { console.error('[Signing] inspector bind "' + s.id + '"', e); }
    }
  }
  function addRow(s, label, control, o) {
    // ui.number labels its input with the unit ("mm"), which stops ui.row from naming it; name it after the row.
    if (label && control && control.querySelectorAll) control.querySelectorAll('.sg-unit-input').forEach(i => {
      const cell = i.parentElement && i.parentElement.querySelector('.sg-unit-cell'), cur = i.getAttribute('aria-label');
      if (!cur || (cell && cur === cell.textContent)) i.setAttribute('aria-label', label);
    });
    const r = ui.row(label, control, o); s.sect.body.append(r); return r;
  }
  /* The on-air lock in the Design tab: one banner pinned at the top of the tab says why and holds the Unlock
     (paintBanner), and each locked section shows only a 12 px lock in its head. It used to repeat an amber note with a
     red ON AIR plate in every section (three identical rows), and its "Page 1 is on air" read as arbitrary on page 2.
     Red stays on the plates that mark what the audience sees (DESIGN law 2). */
  function headLockOf(s) {
    if (!s.headLock) {
      s.headLock = el('span', 'sg-in-headlock', { hidden: true, role: 'img', 'aria-label': 'Locked on air' }, ui.icon('locked'));
      const acts = s.sect.head.querySelector('.sg-sect-actions');
      s.sect.head.insertBefore(s.headLock, acts || null);
    }
    return s.headLock;
  }
  function lockNote(s) { return headLockOf(s); }
  function paintLock(s) {
    const i = headLockOf(s);
    i.hidden = !s.lockR;
    i.title = s.lockR ? sectionLockText(s.id, stNow(), s.lockR) : '';
  }
  const SHARED_LOCK = { document: 'document size', look: 'signing look', details: 'project details' };
  /* What a lock means for one section: the on-air page itself, or a shared setting that also changes it. */
  function sectionLockText(id, state, reason) {
    const p = Studio.onAirPage(), n = p && state ? M.pageIndex(state, p) + 1 : 0;
    if (!n || !SHARED_LOCK[id]) return reason;
    return (id === 'details' ? 'The project details also show on page ' : 'The ' + SHARED_LOCK[id] + ' also changes page ') + n + ', which is on air.';
  }
  function lockedSections(state) {
    if (!state) return [];
    return controllersOf('design').filter(s => { const f = s.spec.lockInfo || s.spec.lock; return !s.sect.el.hidden && f && (s.lockNow = f(state) || false); });
  }
  const banner = {};
  function paintBanner(state) {
    if (!banner.el) return;
    const all = state ? controllersOf('design').filter(s => (s.spec.lockInfo || s.spec.lock) && !s.sect.el.hidden) : [];
    all.forEach(s => { s.lockNow = false; });
    const locked = lockedSections(state);
    all.forEach(s => { const i = headLockOf(s); i.hidden = !s.lockNow; i.title = s.lockNow ? sectionLockText(s.id, state, s.lockNow) : ''; });
    banner.el.hidden = !locked.length;
    if (!locked.length) return;
    const p = Studio.onAirPage(), n = p ? M.pageIndex(state, p) + 1 : 0;
    const here = locked.some(s => !SHARED_LOCK[s.id]);
    const shared = locked.filter(s => SHARED_LOCK[s.id]).map(s => SHARED_LOCK[s.id]);
    const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    let text;
    if (!n) text = locked[0].lockNow;                                       // a PGM scene that shows no page
    else if (here) text = 'Page ' + n + ' is on air. Unlock it to edit.';
    else text = 'The ' + list(shared) + ' also change' + (shared.length === 1 ? 's' : '') + ' page ' + n + ', which is on air. Unlock it to edit.';
    banner.text.textContent = text;
  }
  /* Unlock from the banner: focus moves to the first control of the first section that was locked (the banner and its
     button leave), so keyboard focus is never left on a hidden control. setLocked announces the change. */
  function unlockFromBanner() {
    const state = stNow(); if (!state) return;
    const first = lockedSections(state)[0];
    Studio.setLocked(Studio.onAirPage(), false);
    markDirty('design'); render();
    focusSection(first);
  }
  function focusSection(s) {
    if (!s || s.sect.el.hidden) { if (tabsEl) { const t = tabsEl.querySelector('[aria-selected="true"]'); if (t) t.focus(); } return; }
    const f = s.sect.isFolded() ? null : [...s.sect.body.querySelectorAll('input,textarea,select,button,[tabindex="0"]')].find(n => !n.disabled && !n.hidden && n.offsetParent !== null);
    (f || s.sect.head.querySelector('.sg-sect-toggle')).focus({ preventScroll: false });
  }
  function autoFold(s, folded) {
    if (!s.spec.key || s.spec.key in folds()) return;
    if (s.sect.isFolded() !== folded) s.sect.setFolded(folded, false);
  }
  /* Number field whose arrow-key bursts commit once, 400 ms after the last step (one undo step per burst). */
  function num(o) {
    let arrowAt = 0, timer = 0, pending = null;
    const flush = () => { clearTimeout(timer); timer = 0; if (pending !== null) { const v = pending; pending = null; o.onCommit(v); } };
    const n = ui.number(Object.assign({}, o, { onCommit: v => {
      if (Date.now() - arrowAt < 80) { pending = v; clearTimeout(timer); timer = setTimeout(flush, 400); }
      else { pending = null; clearTimeout(timer); timer = 0; o.onCommit(v); }
    } }));
    n.addEventListener('keydown', e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') arrowAt = Date.now(); }, true);
    n.input.addEventListener('blur', flush);
    n.flush = flush;
    // INTEGRATOR NOTE: the kit's scrub (ui.number().scrub.apply) shows the live value and then, on release, sees no
    // change, so onCommit never runs for a label scrub. Commit the released value here (once per gesture).
    const kitApply = n.scrub.apply;
    n.scrub.apply = (v, done) => {
      kitApply(v, false);
      if (done) { pending = null; clearTimeout(timer); timer = 0; o.onCommit(n.getValue()); }
    };
    // INTEGRATOR NOTE: the kit's setValue leaves a focused field showing its old text, and its blur then commits that
    // stale text over the newer record (for example after Tab moves into a field another edit just changed). Until the
    // operator types, a focused field follows the record here.
    let typed = false;
    const dec = o.decimals != null ? o.decimals : o.unit === 'mm' || o.unit === 's' ? 1 : 0;
    n.input.addEventListener('focus', () => { typed = false; });
    n.input.addEventListener('input', () => { typed = true; });
    n.input.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown') typed = false; });
    const kitSet = n.setValue;
    n.setValue = (v, mixed) => {
      kitSet(v, mixed);
      if (document.activeElement === n.input && !typed && pending === null) {
        const shown = mixed || v == null || isNaN(v) ? '' : (Math.round(+v * Math.pow(10, dec)) / Math.pow(10, dec)).toFixed(dec);
        if (n.input.value !== shown) { n.input.value = shown; n.input.select(); }
      }
    };
    return n;
  }
  /* Text field that follows the record while focused until the operator types (see the note in num()). */
  function txt(o) {
    const t = ui.text(o);
    let typed = false;
    t.addEventListener('focus', () => { typed = false; });
    t.addEventListener('input', () => { typed = true; });
    t.addEventListener('keydown', e => { if (e.key === 'Enter' && !o.multiline) typed = false; if (e.key === 'Escape') typed = false; });
    const kitSet = t.setValue;
    t.setValue = v => {
      kitSet(v);
      const s2 = v == null ? '' : String(v);
      if (document.activeElement === t && !typed && t.value !== s2) { const a = t.selectionStart, b = t.selectionEnd; t.value = s2; try { t.setSelectionRange(Math.min(a, s2.length), Math.min(b, s2.length)); } catch (e) { /* not focused */ } }
    };
    return t;
  }
  /* Label drag scrubs an sg-unit (like ui.row's label) for the small axis letters X, Y, W, H. */
  function scrubber(label, unit) {
    label.classList.add('is-scrub');
    label.addEventListener('pointerdown', e => {
      if (e.button !== 0 || unit.classList.contains('is-disabled')) return;
      e.preventDefault();
      const x0 = e.clientX, v0 = unit.scrub.start();
      let last = v0, moved = false;
      label.setPointerCapture(e.pointerId);
      const move = ev => {
        const dx = ev.clientX - x0;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        last = v0 + Math.round(dx / 2) * unit.scrub.step * (ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1);
        unit.scrub.apply(last, false);
      };
      const up = () => {
        label.removeEventListener('pointermove', move); label.removeEventListener('pointerup', up); label.removeEventListener('pointercancel', up);
        if (moved) unit.scrub.apply(last, true); else unit.input.focus();
      };
      label.addEventListener('pointermove', move); label.addEventListener('pointerup', up); label.addEventListener('pointercancel', up);
    });
  }
  function axis(letter, unit, title) {
    const lab = el('span', 'sg-in-axis', { text: letter, title: (title || letter) + ' (drag to scrub)', 'aria-hidden': 'true' });
    if (title) unit.input.setAttribute('aria-label', title);
    const w = el('span', 'sg-in-axis-wrap', null, [lab, unit]);
    w.setDisabled = r => unit.setDisabled(r);
    scrubber(lab, unit);
    return w;
  }
  function pair(a, b) { const p = el('span', 'sg-in-pair', null, [a, b]); p.setDisabled = r => { a.setDisabled(r); b.setDisabled(r); }; return p; }
  function actions(children) { return el('div', 'sg-actions sg-in-actions', null, children); }
  function subhead(s, text) { const h = el('div', 'sg-in-sub', { text }); s.sect.body.append(h); return h; }
  function toggles(list) {
    const w = el('span', 'sg-in-toggles', null, list);
    w.setDisabled = r => list.forEach(t => t.setDisabled(r));
    return w;
  }
  /* A font picker drawn in each face (DESIGN §6 Select). */
  function fontPicker(o) {
    let value = o.value;
    const name = el('span', 'sg-in-font-name');
    const b = el('button', 'sg-select sg-in-font', { type: 'button', 'aria-haspopup': 'menu', 'data-sg-menu-anchor': '', 'aria-label': o.ariaLabel || 'Font' }, [name, ui.caret()]);
    const paint = () => { const f = SS.FONTS[value] || SS.FONTS.sans; name.textContent = f.label; name.style.fontFamily = f.family; };
    b.addEventListener('click', () => {
      if (b.disabled) return;
      const keys = Object.keys(SS.FONTS);
      const m = ui.menu(b, keys.map(k => ({ label: SS.FONTS[k].label, checked: k === value, run: () => { if (k !== value) { value = k; paint(); o.onPick(k); } } })), { className: 'sg-in-font-menu' });
      if (m && m.el) m.el.querySelectorAll('.sg-mi-label').forEach((n, i) => { n.style.fontFamily = SS.FONTS[keys[i]].family; });
    });
    b.setValue = v => { value = v; paint(); };
    b.setDisabled = r => ui.setDisabled(b, r);
    paint();
    return b;
  }
  /* A swatch row with an enable switch (shape fill and stroke). */
  function paintToggle(o) {
    const t = ui.toggle({ checked: !!o.on, ariaLabel: o.label, onChange: v => o.onToggle(v) });
    const c = ui.colour({ value: o.value || '#000000', palette: o.palette, ariaLabel: o.label, onChange: v => o.onChange(v) });
    const w = el('span', 'sg-in-paint', null, [t, c]);
    w.set = (on, v) => { t.setValue(on); c.setValue(v || '#000000'); c.classList.toggle('is-off', !on); };
    w.setDisabled = r => { t.setDisabled(r); c.setDisabled(r); };
    return w;
  }
  function openWin(url, name, features, what) {
    let w = null;
    try { w = window.open(url, name, features || ''); } catch (e) { w = null; }
    if (!w) ui.toast('The ' + what + ' window was blocked. Allow pop-ups for SHOWAVE, then try again.', { kind: 'warn', action: { label: 'Copy link', run: () => ui.copy(new URL(url, location.href).href, 'Link copied') } });
    else try { w.focus(); } catch (e) { /* another window */ }
    return w;
  }
  function qrPlate(text, size, label) {
    const plate = el('div', 'sg-in-qr', { style: { width: size + 16 + 'px', height: size + 16 + 'px' } });
    const svg = SS.qr.svg(text, { border: 0, label: label || 'QR code' });
    if (svg) { plate.innerHTML = svg; plate.firstElementChild.setAttribute('width', size); plate.firstElementChild.setAttribute('height', size); }
    else plate.append(el('span', 'sg-in-qr-missing', { text: 'QR codes need openlive-qrcode.js.' }));
    return plate;
  }

  /* ================================================================ media picker */
  function mediaThumb(m, w, h) {
    const box = el('span', 'sg-thumb sg-in-mthumb', { style: { width: w + 'px', height: h + 'px' }, 'data-preserve-typography': '' });
    if (!m) { box.append(el('span', 'sg-in-mthumb-empty', null, ui.icon('image'))); return box; }
    if (m.kind === 'video' && !m.thumb) { box.append(el('span', 'sg-in-mthumb-empty', null, ui.icon('video'))); return box; }
    const img = el('img', '', { alt: '', draggable: 'false', decoding: 'async', loading: 'lazy', src: Studio.mediaUrl(m.id, true) || '' });
    img.addEventListener('error', () => { img.remove(); box.append(el('span', 'sg-in-mthumb-empty', null, ui.icon(m.kind === 'video' ? 'video' : 'image'))); }, { once: true });
    box.append(img);
    if (m.kind === 'video') box.append(el('span', 'sg-in-mbadge', { text: 'VIDEO' }));
    return box;
  }
  function mediaMeta(m) {
    if (!m) return '';
    const dims = m.w && m.h ? m.w + ' × ' + m.h + ' px' : '';
    if (m.kind === 'video') { const d = Math.round(m.duration || 0); return [dims, d ? Math.floor(d / 60) + ':' + pad2(d % 60) : ''].filter(Boolean).join(' · '); }
    return dims;
  }
  function pickMedia(anchor, o) {
    const state = stNow(); if (!state) return;
    const list = state.content.media.filter(m => o.kinds.includes(m.kind));
    let pop = null;
    const body = list.length
      ? el('div', 'sg-in-mgrid', { role: 'listbox', 'aria-label': o.title || 'Media' }, list.map(m => {
        const t = el('button', 'sg-in-mtile' + (m.id === o.value ? ' is-selected' : ''), { type: 'button', role: 'option', 'aria-selected': String(m.id === o.value), title: m.name + (mediaMeta(m) ? ' · ' + mediaMeta(m) : '') },
          [mediaThumb(m, 76, 48), el('span', 'sg-in-mtile-name', { text: m.name || 'Media' })]);
        t.addEventListener('click', () => { pop.close(); if (m.id !== o.value) o.onPick(m.id); });
        return t;
      }))
      : el('div', 'sg-in-mnone', null, [el('strong', '', { text: 'No ' + (o.kinds.length > 1 ? 'media' : o.kinds[0] === 'video' ? 'video' : 'images') + ' yet' }),
        el('span', '', { text: 'Import artwork, photos or video in Library › Content.' })]);
    const head = el('div', 'sg-in-mhead', null, [el('span', '', { text: o.title || 'Choose media' }), el('span', 'sg-in-mcount', { text: list.length ? plural(list.length, 'item') : '' })]);
    const foot = o.allowNone && o.value ? el('div', 'sg-in-mfoot', null, ui.button({ label: 'Remove media', small: true, onClick: () => { pop.close(); o.onPick(null); } })) : null;
    // role "group": openlive-window-theme.css repaints every button inside [role=dialog] with !important fills.
    pop = ui.popover(anchor, [head, body, foot], { width: 268, className: 'sg-in-mpop', label: o.title || 'Choose media', align: 'right', role: 'group' });
  }
  /* Media row: 36 px thumb, name and size, and a Replace…/Choose… button. */
  function mediaRow(s, label, o) {
    const thumbBox = el('span', 'sg-in-media-thumb');
    const nm = el('span', 'sg-in-media-name'), meta = el('span', 'sg-in-media-meta');
    const btn = ui.button({ label: 'Choose…', small: true, onClick: () => pickMedia(btn, { kinds: o.kinds, value: o.get(stNow()), title: o.title, allowNone: o.allowNone, onPick: o.onPick }) });
    btn.setAttribute('data-sg-menu-anchor', '');
    const wrap = el('span', 'sg-in-media', null, [thumbBox, el('span', 'sg-in-media-text', null, [nm, meta]), btn]);
    let shown;
    wrap.setDisabled = r => btn.setDisabled(r);
    bind(s, wrap, (w, state) => {
      const id = o.get(state), m = id ? M.media(state, id) : null;
      const key = (m ? m.id + (m.thumb || '') : 'none');
      if (key !== shown) { shown = key; thumbBox.replaceChildren(mediaThumb(m, 36, 36)); }
      nm.textContent = m ? (m.name || 'Media') : (id ? 'Missing media' : 'None');
      wrap.title = m ? (m.name || 'Media') + (mediaMeta(m) ? ' · ' + mediaMeta(m) : '') : '';
      nm.classList.toggle('is-missing', !!id && !m);
      meta.textContent = m ? mediaMeta(m) : (id ? 'Removed from the library' : (o.emptyText || ''));
      btn.setLabel(id ? 'Replace…' : 'Choose…');
    }, o.bindOpts);
    return addRow(s, label, wrap, { className: 'sg-in-media-row' });
  }

  /* ================================================================ live actions: Sign here, Send to tablet, Clear */
  /* Sign here, Send, Clear, Stop and the signed-field unlock are the core's (Studio.startSigning & co., STUDIO-API
     §13.1): the canvas toolbar, Up next and this section share one session commit, one copy and the docked pad. */
  function lastDevice() { return Studio.lastDevice ? Studio.lastDevice() : null; }
  function liveGate(state, id) { return Studio.liveGate(id) || false; }
  function signHere(id) { Studio.signHere(id); }
  function sendTo(id, dev) { Studio.sendTo(id, dev).then(r => { if (r && r.ok) { markDirty('design'); renderSoon(); } }); }
  function deviceChoices(state) {
    const devs = Studio.devices(), tablets = devs.filter(d => d.role === 'tablet'), kiosks = devs.filter(d => d.role === 'kiosk');
    return { tablets, kiosks };
  }
  function sendTarget(state) {
    const { tablets, kiosks } = deviceChoices(state), last = lastDevice();
    if (last) {
      if (last.device === 'kiosk' && kiosks.length) return { device: 'kiosk', client: kiosks[0].client, name: 'Guest screen', label: 'Send to guest screen' };
      if (last.device === 'tablet' && last.client) { const t = tablets.find(x => x.client === last.client); if (t) return { device: 'tablet', client: t.client, name: t.name, label: 'Send to ' + t.name }; }
    }
    if (tablets.length === 1) return { device: 'tablet', client: tablets[0].client, name: tablets[0].name, label: 'Send to tablet' };
    if (tablets.length) return { device: 'tablet', client: null, name: 'a tablet', label: 'Send to tablet' };
    return null;
  }
  function sendMenu(anchor, id) {
    const state = stNow(); if (!state) return;
    const { tablets, kiosks } = deviceChoices(state), gate = liveGate(state, id);
    const items = [{ header: 'Send ' + (state.signers[id] ? M.displayName(state, state.signers[id]) : 'signatory') + ' to' }];
    items.push({ label: 'The first free tablet', detail: tablets.length ? plural(tablets.length, 'tablet') : '', icon: 'phone',
      disabled: gate || (tablets.length ? false : NO_TABLET), run: () => sendTo(id, { device: 'tablet', client: null, name: 'a tablet' }) });
    tablets.forEach(t => items.push({ label: t.name, detail: t.label || '', icon: 'phone', disabled: gate || false, run: () => sendTo(id, { device: 'tablet', client: t.client, name: t.name }) }));
    items.push({ sep: true });
    items.push(kiosks.length
      ? { label: 'Guest screen on this PC', icon: 'screen', disabled: gate || false, run: () => sendTo(id, { device: 'kiosk', client: kiosks[0].client, name: 'Guest screen' }) }
      : { label: 'Guest screen on this PC', icon: 'screen', disabled: 'Open the guest screen first: Inspector › Show › Devices.' });
    items.push({ label: 'Sign here on this PC', icon: 'edit', disabled: gate || false, run: () => signHere(id) });
    ui.menu(anchor, items, { align: 'right' });
  }
  function clearSignature(id) { Studio.clearSignature(id); }
  function cancelSigning(id) { Studio.stopSigning(id); }

  /* ================================================================ Design › Signature field */
  const fieldSpec = {
    id: 'field', tab: 'design', order: 10, title: 'Signature field', key: 'in.field',
    visible: state => sel().kind === 'field' && sel().ids.some(id => state.signers[id]),
    ident: state => 'f:' + sel().ids.join(',') + ':' + sel().ids.map(id => (state.signers[id] && state.signers[id].signature ? 's' : 'w') + (unlockedSigned.has(id) ? 'u' : '')).join(''),
    lock: state => { const ids = sel().ids.filter(id => state.signers[id]); for (const id of ids) { const r = lockFor([OPS.set(['signers', id, 'name'], '')]); if (r) return r; } return false; },
    head(s, state) {
      const ids = sel().ids.filter(id => state.signers[id]);
      s.sect.setTitle(ids.length > 1 ? 'Signature fields' : 'Signature field');
      if (ids.length > 1) s.sect.setCount(ids.length + ' fields');
      else s.sect.setCount(ids.length ? 'No. ' + pad2(M.number(state, ids[0])) : '');
    },
    build(s, state) {
      const ids = () => sel().ids.filter(id => stNow() && stNow().signers[id]);
      const list = () => ids().map(id => stNow().signers[id]);
      const one = ids().length === 1, id0 = ids()[0];
      const signed0 = one && !!state.signers[id0].signature;
      const anySigned = st => list().some(x => x.signature && !unlockedSigned.has(x.id));
      lockNote(s);
      const signedLock = st => anySigned(st) ? 'Signed fields are locked. Unlock to adjust.' : false;
      if (one) {
        const setText = (key, label) => v => put(s, label, [OPS.set(['signers', id0, key], v.trim())]);
        const name = bind(s, txt({ placeholder: 'Signatory ' + M.number(state, id0), onCommit: setText('name', 'Rename signatory') }), (c, st) => c.setValue(st.signers[id0].name || ''));
        addRow(s, 'Name', name);
        s.els.name = name;
        addRow(s, 'Title', bind(s, txt({ placeholder: 'Role or title', onCommit: setText('title', 'Change signatory title') }), (c, st) => c.setValue(st.signers[id0].title || '')));
        addRow(s, 'Organisation', bind(s, txt({ placeholder: 'Organisation', onCommit: setText('org', 'Change signatory organisation') }), (c, st) => c.setValue(st.signers[id0].org || '')));
      }
      const ph = bind(s, ui.toggle({ label: 'Name to be confirmed', title: 'The caption stays empty until the name is confirmed.', onChange: v => {
        put(s, v ? 'Mark name to be confirmed' : 'Confirm name', ids().map(id => OPS.set(['signers', id, 'placeholder'], !!v)));
      } }), (c, st) => { const [v, mx] = mixedOf(list(), x => !!x.placeholder); c.setValue(v); c.input.indeterminate = mx; });
      addRow(s, '', ph);

      subhead(s, 'Placement');
      const page = bind(s, ui.select({ options: pageOptions(state), onChange: v => {
        const st = stNow(), pi = M.pageIndex(st, v);
        put(s, 'Move ' + (ids().length > 1 ? 'fields' : 'field') + ' to page ' + (pi + 1), list().map(x => {
          // The whole marker, so the on-air lock also sees a field moving onto the page on air.
          const m = C.clampMarker(Object.assign({}, x.marker, { page: v }), M.docAspect(st, v));   // the page's own shape (sign-page-sizes)
          return OPS.set(['signers', x.id, 'marker'], m);
        }));
      } }), (c, st) => {
        const [v, mx] = mixedOf(list(), x => x.marker && x.marker.page);
        setOpts(c, mx ? [{ value: '', label: 'Mixed', disabled: true }].concat(pageOptions(st).map(o => ({ value: o[0], label: o[1] }))) : pageOptions(st), mx ? '' : v);
      }, { disabled: st => signedLock(st) });
      addRow(s, 'Page', page);

      const geo = (key, label) => v => {
        const st = stNow();
        const ops = list().map(x => {
          const b = fieldBox(st, x.marker), fixed = signedAspect(x);
          const lockedAspect = fixed || (sizeLink.isLocked() ? x.marker.aspect : null);
          if (key === 'x') b.x = v; else if (key === 'y') b.y = v;
          else if (key === 'w') { if (lockedAspect) { b.h = v / lockedAspect; } b.w = v; }
          else if (key === 'h') { if (lockedAspect) { b.w = v * lockedAspect; } b.h = v; }
          return markerOps(x, markerFrom(st, x.marker, b, lockedAspect));
        }).flat();
        put(s, label, ops);
      };
      const dpiOf = () => (stNow() || state).doc.dpi;
      const mmNum = (key, label, title) => num({ unit: 'mm', decimals: 1, step: 1, min: 0, dpi: dpiOf(), ariaLabel: title, onCommit: geo(key, label) });
      const fx = mmNum('x', 'Move field', 'X, left edge'), fy = mmNum('y', 'Move field', 'Y, top edge');
      const fw = mmNum('w', 'Resize field', 'Width'), fh = mmNum('h', 'Resize field', 'Height');
      const pos = pair(axis('X', fx, 'X, left edge'), axis('Y', fy, 'Y, top edge'));
      bind(s, pos, (c, st) => {
        const xs = list().map(x => fieldBox(st, x.marker));
        const [x, mxx] = mixedOf(xs, b => r1(b.x)), [y, mxy] = mixedOf(xs, b => r1(b.y));
        fx.setValue(x, mxx); fy.setValue(y, mxy);
      }, { disabled: st => signedLock(st) });
      addRow(s, 'Position', pos);
      const sizeLink = ui.linked(axis('W', fw, 'Width'), axis('H', fh, 'Height'), { locked: true, title: 'Keep the field proportion' });
      sizeLink.classList.add('sg-in-size');
      bind(s, sizeLink, (c, st) => {
        const xs = list().map(x => fieldBox(st, x.marker));
        const [w, mxw] = mixedOf(xs, b => r1(b.w)), [h, mxh] = mixedOf(xs, b => r1(b.h));
        fw.setValue(w, mxw); fh.setValue(h, mxh);
      }, { disabled: st => signedLock(st) });
      after(s, st => {
        if (!list().some(x => x.signature)) return;
        sizeLink.setLocked(true);
        ui.setDisabled(sizeLink.querySelector('.sg-link'), 'A signed field keeps the proportion of its signature.');
      });
      addRow(s, 'Size', sizeLink);
      const prop = num({ unit: ': 1', decimals: 2, step: 0.1, min: 1.5, max: 8, ariaLabel: 'Proportion, width to height', onCommit: v => {
        const st = stNow();
        put(s, 'Change field proportion', list().map(x => {
          const b = fieldBox(st, x.marker); b.w = b.h * v;
          return markerOps(x, markerFrom(st, x.marker, b, clamp(v, 1.5, 8)));
        }).flat());
      } });
      bind(s, prop, (c, st) => { const [v, mx] = mixedOf(list(), x => Math.round(x.marker.aspect * 100) / 100); c.setValue(v, mx); },
        { disabled: st => list().some(x => x.signature) ? 'The proportion of a signed field follows its signature.' : false });
      addRow(s, 'Proportion', prop, { title: 'Width to height, 1.5 to 8 : 1' });

      // The field's ink: measured from the page under it (Auto), or set by hand. A look setting, so a signed field
      // can change it without unlocking; the handwriting itself is untouched.
      subhead(s, 'Ink');
      const INK_WORD = { auto: 'Automatic ink', light: 'Light ink', dark: 'Dark ink' };
      const inkSeg = ui.seg({ ariaLabel: 'Ink for this field', className: 'sg-in-fieldink', options: [
        { value: 'auto', label: 'Auto', title: 'Measure the page under the field: light ink on a dark part, dark ink on a light part' },
        { value: 'light', label: 'Light', title: 'Always the light ink (Ivory, or the project ink when that is light)' },
        { value: 'dark', label: 'Dark', title: 'Always the dark ink (the project ink when that is dark, else near black)' }],
        onChange: v => put(s, 'Field ink: ' + INK_WORD[v].toLowerCase(), ids().map(id => OPS.set(['signers', id, 'ink'], v))) });
      bind(s, inkSeg, (c, st) => { const [v, mx] = mixedOf(list(), x => C.inkMode(x)); c.setValue(mx ? null : v); });
      addRow(s, 'Ink', inkSeg, { title: 'Light ink on a dark part of the page, dark ink on a light part. The pad, the output and the exports use the same colour.' });
      const inkRead = el('span', 'sg-in-inkread');
      bind(s, inkRead, (c, st) => {
        const all = list().filter(x => x.marker && M.page(st, x.marker.page)).map(x => C.fieldInk(st, x));
        if (!all.length) { c.replaceChildren(el('span', '', { text: 'Not placed on a page' })); return; }
        if (all.length > 1) {
          const light = all.filter(f => f.tone === 'light').length, low = all.filter(f => f.low).length;
          c.replaceChildren(el('span', '', { text: light + ' light, ' + (all.length - light) + ' dark' + (low ? ' · ' + low + ' with low contrast' : '') }));
          c.classList.toggle('is-low', low > 0);
          return;
        }
        const f = all[0], word = f.tone === 'light' ? 'light' : 'dark';
        const head = f.mode === 'auto' ? 'Auto: ' + word + ' ink' : (f.tone === 'light' ? 'Light' : 'Dark') + ' ink';
        const tail = f.measured ? ' · ' + f.contrast.toFixed(1) + ':1 here' : ' · page colour only (picture still loading)';
        const parts = [el('span', 'sg-in-inkdot', { style: { background: f.color }, 'aria-hidden': 'true' }), el('span', '', { text: head + tail })];
        if (f.low) parts.push(el('span', 'sg-in-inkwarn', { text: 'Low contrast: the ink reads on ' + Math.round(f.legible * 100) + ' % of the field. Move the field to a plainer part of the page or pick the other ink.' }));
        else if (f.mode !== 'auto' && f.mode !== f.auto) parts.push(el('span', 'sg-in-inkwarn', { text: 'Auto would use ' + f.auto + ' ink here.' }));
        c.replaceChildren(...parts);
        c.classList.toggle('is-low', !!f.low);
      });
      addRow(s, '', inkRead);

      subhead(s, 'Signing');
      const status = el('span', 'sg-in-status');
      bind(s, status, (c, st) => {
        if (list().length > 1) {
          const n = list().length, signed = list().filter(x => x.signature).length;
          c.replaceChildren(ui.glyph(signed === n ? 'signed' : 'waiting'), el('span', '', { text: signed + ' of ' + n + ' signed' }));
          return;
        }
        const x = list()[0]; if (!x) return;
        const so = statusOf(st, x);
        c.replaceChildren(ui.glyph(so.glyph), el('span', 'sg-in-status-text', { text: so.text }));
      });
      addRow(s, 'Status', status);
      if (one && signed0 && !unlockedSigned.has(id0)) {
        const note = ui.note([el('span', '', { text: 'Signed fields are locked. ' }), ui.button({ label: 'Unlock to adjust', small: true, onClick: () => unlockSigned(id0) })], 'info');
        note.classList.add('sg-in-signed-note');
        s.sect.body.append(el('div', 'sg-in-pad', null, note));
      }
      if (one) {
        const signBtn = ui.button({ label: 'Sign here', icon: 'edit', primary: true, title: 'Open the signing pad on this PC', onClick: () => signHere(id0) });
        const sendMain = ui.button({ label: 'Send to tablet', icon: 'phone', onClick: () => { const t = sendTarget(stNow()); if (t) sendTo(id0, t); else sendMenu(sendCaret, id0); } });
        const sendCaret = el('button', 'btn sg-in-caret', { type: 'button', title: 'Choose a device', 'aria-label': 'Choose a device', 'aria-haspopup': 'menu', 'data-sg-menu-anchor': '' }, ui.caret());
        sendCaret.addEventListener('click', () => { if (!sendCaret.disabled) sendMenu(sendCaret, id0); });
        const split = el('span', 'sg-in-split', null, [sendMain, sendCaret]);
        const clearBtn = ui.button({ label: 'Clear signature…', danger: true, onClick: () => clearSignature(id0) });
        const stopBtn = ui.button({ label: 'Stop signing…', danger: true, onClick: () => cancelSigning(id0) });
        const lockBtn = ui.button({ label: 'Lock', icon: 'locked', title: 'Lock the signed field again', onClick: () => { unlockedSigned.delete(id0); refresh(s); } });
        const row1 = actions([signBtn, split]), row2 = actions([stopBtn, lockBtn, clearBtn]);
        s.sect.body.append(row1, row2);
        bind(s, row1, (c, st) => {
          const x = st.signers[id0]; if (!x) return;
          const gate = liveGate(st, id0);
          signBtn.setDisabled(gate);
          const t = sendTarget(st), anyDevice = Studio.devices().length > 0;
          sendMain.setLabel(t ? t.label : 'Send to tablet');
          sendMain.setDisabled(gate || (t ? false : NO_TABLET));
          ui.setDisabled(sendCaret, gate || (anyDevice ? false : NO_TABLET));
          row1.hidden = !!x.signature;
          const signing = !!(st.session && st.session.signerId === id0);
          stopBtn.hidden = !signing; stopBtn.setDisabled(online() ? false : OFFLINE);
          clearBtn.hidden = !x.signature; clearBtn.setDisabled(online() ? false : OFFLINE);
          lockBtn.hidden = !(x.signature && unlockedSigned.has(id0));
          row2.hidden = stopBtn.hidden && clearBtn.hidden && lockBtn.hidden;
        });
      } else {
        const row1 = actions([ui.button({ label: 'Sign here', icon: 'edit', primary: true, disabled: 'Select one field to sign.' }),
          ui.button({ label: 'Send to tablet', icon: 'phone', disabled: 'Select one field to send.' })]);
        s.sect.body.append(row1);
      }
      bind(s, s.sect.body, () => paintLock(s));
    }
  };
  function unlockSigned(id) { Studio.unlockSigned(id); }   // the 'signedunlock' event re-renders this section

  /* ================================================================ Design › Layer */
  const layerSpec = {
    id: 'layer', tab: 'design', order: 20, title: 'Layer', key: 'in.layer',
    visible: state => sel().kind === 'layer' && sel().ids.some(id => layerAt(state, id)),
    ident: state => { const ids = sel().ids.filter(id => layerAt(state, id)); return 'l:' + ids.join(',') + ':' + ids.map(id => layerAt(state, id).layer.type).join(','); },
    lock: state => { for (const id of sel().ids) { const a = layerAt(state, id); if (a) { const r = lockFor([OPS.set(['content', 'pages', a.pi, 'layers', a.li, 'x'], 0)]); if (r) return r; } } return false; },
    head(s, state) {
      const ids = sel().ids.filter(id => layerAt(state, id));
      if (ids.length > 1) { s.sect.setTitle('Layers'); s.sect.setCount(ids.length + ' layers'); return; }
      const a = layerAt(state, ids[0]); if (!a) return;
      s.sect.setTitle({ text: 'Text', image: 'Image', shape: 'Shape' }[a.layer.type] || 'Layer');
      s.sect.setCount(a.layer.name || '');
    },
    build(s, state) {
      const ids = () => sel().ids.filter(id => stNow() && layerAt(stNow(), id));
      const items = () => ids().map(id => layerAt(stNow(), id));
      const one = ids().length === 1, first = layerAt(state, ids()[0]), type = one ? first.layer.type : null;
      const P = (a, key) => ['content', 'pages', a.pi, 'layers', a.li, key];
      const setAll = (label, key, fn) => put(s, label, items().map(a => OPS.set(P(a, key), typeof fn === 'function' ? fn(a) : fn)));
      const lockedLayer = st => items().some(a => a.layer.locked) ? 'This layer is locked. Unlock it in the layer list or below.' : false;
      lockNote(s);
      if (one) {
        const def = { text: 'Text', image: 'Image', shape: { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line' }[first.layer.shape] || 'Shape' }[type] || 'Layer';
        addRow(s, 'Name', bind(s, txt({ placeholder: def, onCommit: v => setAll('Rename layer', 'name', v.trim()) }), (c, st) => c.setValue(layerAt(st, ids()[0]).layer.name || '')));
      }
      const geo = (key, label) => v => {
        const st = pv(stNow()), D = { x: st.doc.w, y: st.doc.h, w: st.doc.w, h: st.doc.h };   // the page's own size (sign-page-sizes)
        put(s, label, items().map(a => {
          if (key !== 'w' && key !== 'h' || !sizeLink.isLocked()) return OPS.set(P(a, key), r5(v / D[key]));
          const L = a.layer, ar = (L.w * st.doc.w) / Math.max(0.001, L.h * st.doc.h);
          const w = key === 'w' ? v : v * ar, h = key === 'h' ? v : v / ar;
          return OPS.merge(['content', 'pages', a.pi, 'layers', a.li], { w: r5(w / st.doc.w), h: r5(h / st.doc.h) });
        }));
      };
      const dpiOf = () => (stNow() || state).doc.dpi;
      const mmNum = (key, label, title) => num({ unit: 'mm', decimals: 1, step: 1, dpi: dpiOf(), ariaLabel: title, onCommit: geo(key, label) });
      const lx = mmNum('x', 'Move layer', 'X, left edge'), ly = mmNum('y', 'Move layer', 'Y, top edge');
      const lw = mmNum('w', 'Resize layer', 'Width'), lh = mmNum('h', 'Resize layer', 'Height');
      const pos = pair(axis('X', lx, 'X, left edge'), axis('Y', ly, 'Y, top edge'));
      bind(s, pos, (c, st) => {
        const D0 = pv(st).doc, [x, mx] = mixedOf(items(), a => r1(a.layer.x * D0.w)), [y, my] = mixedOf(items(), a => r1(a.layer.y * D0.h));
        lx.setValue(x, mx); ly.setValue(y, my);
      }, { disabled: lockedLayer });
      addRow(s, 'Position', pos);
      const isText = type === 'text';
      const sizeLink = ui.linked(axis('W', lw, 'Width'), axis('H', lh, 'Height'), { locked: type === 'image', title: 'Keep proportions' });
      sizeLink.classList.add('sg-in-size');
      bind(s, sizeLink, (c, st) => {
        const D0 = pv(st).doc, [w, mw] = mixedOf(items(), a => r1(a.layer.w * D0.w));
        const [h, mh] = mixedOf(items(), a => r1(a.layer.type === 'text' ? textHeightMm(st, a.layer) : a.layer.h * D0.h));
        lw.setValue(w, mw); lh.setValue(h, mh);
      }, { disabled: lockedLayer });
      if (isText) after(s, () => {
        lh.setDisabled('The height of text follows its content.');
        sizeLink.setLocked(false);
        ui.setDisabled(sizeLink.querySelector('.sg-link'), 'The height of text follows its content.');
      });
      addRow(s, 'Size', sizeLink);
      addRow(s, 'Opacity', bind(s, num({ unit: '%', decimals: 0, min: 0, max: 100, step: 1, onCommit: v => setAll('Change opacity', 'opacity', r5(clamp(v, 0, 100) / 100)) }),
        (c, st) => { const [v, mx] = mixedOf(items(), a => Math.round((a.layer.opacity == null ? 1 : a.layer.opacity) * 100)); c.setValue(v, mx); }, { disabled: lockedLayer }));
      const vis = ui.toggle({ label: 'Visible', onChange: v => setAll(v ? 'Show layer' : 'Hide layer', 'hidden', !v) });
      const lck = ui.toggle({ label: 'Locked', title: 'A locked layer cannot be selected or moved on the page.', onChange: v => setAll(v ? 'Lock layer' : 'Unlock layer', 'locked', !!v) });
      addRow(s, '', bind(s, toggles([vis, lck]), (c, st) => {
        const [h, mh] = mixedOf(items(), a => !!a.layer.hidden), [l, ml] = mixedOf(items(), a => !!a.layer.locked);
        vis.setValue(!h); vis.input.indeterminate = mh; lck.setValue(l); lck.input.indeterminate = ml;
      }));
      if (!one) return;
      const id = ids()[0];
      const L = st => layerAt(st, id).layer;
      const set1 = (label, key, v) => { const a = layerAt(stNow(), id); if (a) put(s, label, [OPS.set(P(a, key), v)]); };
      const dis = { disabled: lockedLayer };
      if (type === 'text') buildText(s, state, id, L, set1, dis);
      else if (type === 'image') buildImage(s, state, id, L, set1, dis, P);
      else if (type === 'shape') buildShape(s, state, id, L, set1, dis);
      bind(s, s.sect.body, () => paintLock(s));
    }
  };
  function buildText(s, state, id, L, set1, dis) {
    subhead(s, 'Text');
    const ta = txt({ multiline: true, rows: 3, placeholder: 'Type the text. Tokens fill from Details.', onCommit: v => set1('Edit text', 'text', v) });
    ta.classList.add('sg-in-textarea');
    bind(s, ta, (c, st) => c.setValue(L(st).text || ''), dis);
    addRow(s, 'Text', ta, { className: 'sg-in-top' });
    const insert = tok => {
      const focused = document.activeElement === ta;
      const a = focused ? ta.selectionStart : ta.value.length, b = focused ? ta.selectionEnd : ta.value.length;
      ta.value = ta.value.slice(0, a) + tok + ta.value.slice(b);
      ta.focus(); ta.setSelectionRange(a + tok.length, a + tok.length);
      ta.commitNow();
    };
    const chips = TOKENS.map(k => {
      const c = el('button', 'sg-in-token', { type: 'button', text: '{' + k + '}' });
      c.addEventListener('mousedown', e => e.preventDefault());
      c.addEventListener('click', () => { if (!c.disabled) insert('{' + k + '}'); });
      return c;
    });
    const tokRow = el('span', 'sg-in-tokens', { role: 'group', 'aria-label': 'Insert a token' }, chips);
    tokRow.setDisabled = r => chips.forEach(c => ui.setDisabled(c, r));
    bind(s, tokRow, (c, st) => chips.forEach((ch, i) => { const v = M.tokens(st, '{' + TOKENS[i] + '}'); ch.title = 'Insert {' + TOKENS[i] + '}: ' + (v ? '“' + v + '”' : 'empty now, fill it in Details'); }), dis);
    addRow(s, 'Insert', tokRow, { className: 'sg-in-top' });
    addRow(s, 'Font', bind(s, fontPicker({ onPick: k => set1('Change font', 'font', k) }), (c, st) => c.setValue(L(st).font || 'sans'), dis));
    addRow(s, 'Weight', bind(s, ui.select({ options: WEIGHTS.map(w => [String(w[0]), w[0] + ' · ' + w[1]]), onChange: v => set1('Change font weight', 'weight', +v) }),
      (c, st) => { const l = L(st); c.setValue(String(l.weight || (SS.FONTS[l.font] || SS.FONTS.sans).weight)); }, dis));
    const size = num({ unit: 'pt', decimals: 1, step: 1, min: 2, max: 2000, onCommit: v => set1('Change text size', 'size', r5(units.ptToSize(v, stNow()))) });
    addRow(s, 'Type size', bind(s, size, (c, st) => c.setValue(r1(units.sizeToPt(L(st).size || 0.05, st))), dis));
    const lh = num({ unit: '×', decimals: 2, step: 0.05, min: 0.8, max: 3, onCommit: v => set1('Change line height', 'lineHeight', Math.round(v * 100) / 100) });
    const tr = num({ unit: '%', decimals: 0, step: 1, min: -10, max: 50, onCommit: v => set1('Change letter spacing', 'spacing', Math.round(v) / 100) });
    addRow(s, 'Line height', bind(s, lh, (c, st) => c.setValue(L(st).lineHeight || 1.18), dis));
    addRow(s, 'Tracking', bind(s, tr, (c, st) => c.setValue(Math.round((L(st).spacing || 0) * 100)), dis), { title: 'Letter spacing, % of the text size' });
    addRow(s, 'Align', bind(s, ui.seg({ ariaLabel: 'Align', options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }],
      onChange: v => set1('Align text', 'align', v) }), (c, st) => c.setValue(L(st).align || 'center'), dis));
    const it = ui.toggle({ label: 'Italic', onChange: v => set1(v ? 'Italic text' : 'Upright text', 'italic', !!v) });
    const up = ui.toggle({ label: 'Uppercase', onChange: v => set1(v ? 'Uppercase text' : 'Mixed-case text', 'upper', !!v) });
    addRow(s, 'Style', bind(s, toggles([it, up]), (c, st) => { it.setValue(!!L(st).italic); up.setValue(!!L(st).upper); }, dis));
    addRow(s, 'Colour', bind(s, ui.colour({ palette: () => pagePalette(stNow(), layerAt(stNow(), id).page), onChange: v => set1('Change text colour', 'color', v) }),
      (c, st) => c.setValue(L(st).color || '#1B2333'), dis));
    addRow(s, 'Shadow', bind(s, ui.toggle({ label: 'Soft shadow', onChange: v => set1(v ? 'Add text shadow' : 'Remove text shadow', 'shadow', !!v) }), (c, st) => c.setValue(!!L(st).shadow), dis));
  }
  function buildImage(s, state, id, L, set1, dis, P) {
    subhead(s, 'Image');
    mediaRow(s, 'Media', { kinds: ['image'], title: 'Replace the image', get: st => L(st).mediaId, onPick: mid => { if (mid) set1('Replace image', 'mediaId', mid); }, bindOpts: dis });
    addRow(s, 'Fit', bind(s, ui.seg({ ariaLabel: 'Fit', options: [{ value: 'cover', label: 'Cover' }, { value: 'contain', label: 'Contain' }, { value: 'stretch', label: 'Stretch' }],
      onChange: v => set1('Fit image: ' + v, 'fit', v) }), (c, st) => c.setValue(L(st).fit || 'cover'), dis));
    const pad = focalPad({
      get: () => { const st = stNow(), l = L(st); return { fx: l.fx == null ? 0.5 : l.fx, fy: l.fy == null ? 0.5 : l.fy, l, st }; },
      onCommit: (fx, fy) => { const a = layerAt(stNow(), id); if (a) put(s, 'Adjust crop', [OPS.merge(['content', 'pages', a.pi, 'layers', a.li], { fx: r5(fx), fy: r5(fy) })]); }
    });
    s.cleanups.push(pad.dispose);
    const centre = ui.button({ label: 'Centre', small: true, title: 'Centre the focal point', onClick: () => { const a = layerAt(stNow(), id); if (a) put(s, 'Centre crop', [OPS.merge(['content', 'pages', a.pi, 'layers', a.li], { fx: 0.5, fy: 0.5 })]); } });
    const focal = el('div', 'sg-in-focal-wrap', null, [pad.el, el('div', 'sg-in-focal-side', null, [pad.readout, centre])]);
    focal.setDisabled = r => { pad.setDisabled(r); centre.setDisabled(r); };
    bind(s, focal, (c, st) => pad.paint(), { disabled: st => { const l = L(st); return (l.fit || 'cover') !== 'cover' ? 'The focal point applies when the image covers its box.' : (l.locked ? 'This layer is locked.' : false); } });
    addRow(s, 'Focal point', focal, { className: 'sg-in-top', title: 'The part of the image that stays in view when it is cropped' });
    const dpiRow = el('span', 'sg-in-readout');
    bind(s, dpiRow, (c, st) => { const l = L(st), d = printDpi(st, l, M.media(st, l.mediaId)); c.textContent = d ? d + ' dpi at this size' : '—'; c.classList.toggle('is-warn', !!d && d < 200); });
    addRow(s, 'Print quality', dpiRow);
    const low = ui.note('', 'warn');
    const lowWrap = el('div', 'sg-in-pad', null, low);
    bind(s, lowWrap, (c, st) => { const l = L(st), d = printDpi(st, l, M.media(st, l.mediaId)); c.hidden = !(d && d < 200); if (d) low.textContent = 'Prints at ' + d + ' dpi. It may look soft.'; });
    s.sect.body.append(lowWrap);
    const fill = ui.button({ label: 'Fill page', icon: 'fullscreen', small: true, title: 'Place the image edge to edge on the page', onClick: () => {
      const a = layerAt(stNow(), id); if (a) put(s, 'Fill page with image', [OPS.merge(['content', 'pages', a.pi, 'layers', a.li], { x: 0, y: 0, w: 1, h: 1 })]);
    } });
    s.sect.body.append(bind(s, actions([fill]), () => {}, Object.assign({}, dis, { disabled: st => L(st).locked ? 'This layer is locked.' : false })));
    const actionsRow = s.sect.body.lastElementChild;
    actionsRow.setDisabled = r => fill.setDisabled(r);
  }
  /* Focal point pad: the image contained, the visible crop window lit, an accent cross at (fx, fy). */
  function focalPad(o) {
    const cv = el('canvas', 'sg-in-focal', { 'data-preserve-typography': '', tabindex: '0', role: 'slider', 'aria-label': 'Focal point', 'aria-valuetext': '' });
    const readout = el('span', 'sg-in-focal-readout');
    const W = 132, H = 84;
    let img = null, imgFor = null, drag = null, disabled = false, keyTimer = 0, local = null;
    const geom = () => {
      const { st, l } = o.get();
      const a = img ? img.width / img.height : 1.5;
      const r = C.contain({ x: 4, y: 4, w: W - 8, h: H - 8 }, a);
      const D0 = pv(st).doc, ba = (l.w * D0.w) / Math.max(0.001, l.h * D0.h);
      const ww = a > ba ? ba / a : 1, wh = a > ba ? 1 : a / ba;
      return { r, ww, wh };
    };
    function paint() {
      const v = local || o.get();
      const m = v.st && M.media(v.st, v.l.mediaId);
      if (m && imgFor !== m.id) { imgFor = m.id; img = null; Studio.mediaImage(m.id, true).then(i => { if (imgFor === m.id) { img = i; paint(); } }); }
      const k = dpr();
      if (cv.width !== W * k) { cv.width = W * k; cv.height = H * k; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
      const c = cv.getContext('2d');
      c.setTransform(k, 0, 0, k, 0, 0);
      c.clearRect(0, 0, W, H);
      const g = geom(), r = g.r, fx = clamp(v.fx, 0, 1), fy = clamp(v.fy, 0, 1);
      const x0 = clamp(fx - g.ww / 2, 0, 1 - g.ww), y0 = clamp(fy - g.wh / 2, 0, 1 - g.wh);
      if (img) {
        c.globalAlpha = 0.28; c.drawImage(img, r.x, r.y, r.w, r.h); c.globalAlpha = 1;
        c.save(); c.beginPath(); c.rect(r.x + x0 * r.w, r.y + y0 * r.h, g.ww * r.w, g.wh * r.h); c.clip(); c.drawImage(img, r.x, r.y, r.w, r.h); c.restore();
      } else { c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(r.x, r.y, r.w, r.h); }
      const acc = cssVar('--color-accent', '#0A84FF');
      c.strokeStyle = acc; c.lineWidth = 1;
      c.strokeRect(Math.round(r.x + x0 * r.w) + 0.5, Math.round(r.y + y0 * r.h) + 0.5, Math.round(g.ww * r.w) - 1, Math.round(g.wh * r.h) - 1);
      const px = Math.round(r.x + fx * r.w) + 0.5, py = Math.round(r.y + fy * r.h) + 0.5;
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.55)';
      c.beginPath(); c.moveTo(px - 7, py); c.lineTo(px + 7, py); c.moveTo(px, py - 7); c.lineTo(px, py + 7); c.stroke();
      c.lineWidth = 1; c.strokeStyle = '#fff';
      c.beginPath(); c.moveTo(px - 6, py); c.lineTo(px + 6, py); c.moveTo(px, py - 6); c.lineTo(px, py + 6); c.stroke();
      c.beginPath(); c.arc(px, py, 3, 0, Math.PI * 2); c.strokeStyle = acc; c.stroke();
      readout.textContent = Math.round(fx * 100) + ' % · ' + Math.round(fy * 100) + ' %';
      cv.setAttribute('aria-valuetext', 'Horizontal ' + Math.round(fx * 100) + ' %, vertical ' + Math.round(fy * 100) + ' %');
    }
    const at = e => { const b = cv.getBoundingClientRect(), r = geom().r; return { fx: clamp((e.clientX - b.left - r.x) / r.w, 0, 1), fy: clamp((e.clientY - b.top - r.y) / r.h, 0, 1) }; };
    cv.addEventListener('pointerdown', e => {
      if (disabled || e.button !== 0) return;
      e.preventDefault(); cv.focus(); cv.setPointerCapture(e.pointerId);
      drag = true; local = Object.assign({}, o.get(), at(e)); paint();
    });
    cv.addEventListener('pointermove', e => { if (!drag) return; Object.assign(local, at(e)); paint(); });
    const end = () => { if (!drag) return; drag = false; const v = local; local = null; o.onCommit(v.fx, v.fy); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('keydown', e => {
      if (disabled || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.01;
      local = local || Object.assign({}, o.get());
      if (e.key === 'ArrowLeft') local.fx = clamp(local.fx - step, 0, 1); if (e.key === 'ArrowRight') local.fx = clamp(local.fx + step, 0, 1);
      if (e.key === 'ArrowUp') local.fy = clamp(local.fy - step, 0, 1); if (e.key === 'ArrowDown') local.fy = clamp(local.fy + step, 0, 1);
      paint();
      clearTimeout(keyTimer);
      keyTimer = setTimeout(() => { const v = local; local = null; if (v) o.onCommit(v.fx, v.fy); }, 400);
    });
    return { el: cv, readout, paint: () => { if (!drag && !keyTimer) paint(); else if (!drag) paint(); },
      setDisabled: r => { disabled = !!r; cv.classList.toggle('is-disabled', !!r); cv.title = typeof r === 'string' ? r : 'Drag to choose the part of the image that stays in view'; cv.tabIndex = r ? -1 : 0; },
      dispose: () => clearTimeout(keyTimer) };
  }
  function buildShape(s, state, id, L, set1, dis) {
    subhead(s, 'Shape');
    addRow(s, 'Shape', bind(s, ui.seg({ ariaLabel: 'Shape', options: [{ value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Ellipse' }, { value: 'line', label: 'Line' }],
      onChange: v => set1('Change shape', 'shape', v) }), (c, st) => c.setValue(L(st).shape || 'rect'), dis));
    const pal = () => pagePalette(stNow(), layerAt(stNow(), id).page);
    const fill = paintToggle({ label: 'Fill', palette: pal, onToggle: v => set1(v ? 'Add fill' : 'Remove fill', 'fill', v ? (L(stNow()).fillWas || '#1B2333') : null), onChange: v => set1('Change fill', 'fill', v) });
    addRow(s, 'Fill', bind(s, fill, (c, st) => c.set(!!L(st).fill, L(st).fill), { disabled: st => L(st).shape === 'line' ? 'A line has no fill.' : (dis.disabled(st) || false) }));
    const stroke = paintToggle({ label: 'Stroke', palette: pal, onToggle: v => set1(v ? 'Add stroke' : 'Remove stroke', 'stroke', v ? '#1B2333' : null), onChange: v => set1('Change stroke', 'stroke', v) });
    addRow(s, 'Stroke', bind(s, stroke, (c, st) => c.set(!!L(st).stroke, L(st).stroke), dis));
    const unit = st => { const d = pv(st).doc; return Math.min(d.w, d.h); };   // the page's own size (sign-page-sizes)
    const sw = num({ unit: 'mm', decimals: 1, step: 0.1, min: 0, max: 50, onCommit: v => set1('Change stroke width', 'strokeWidth', r5(v / unit(stNow()))) });
    addRow(s, 'Stroke width', bind(s, sw, (c, st) => c.setValue(r1((L(st).strokeWidth || (L(st).shape === 'line' ? 0.003 : 0)) * unit(st))),
      { disabled: st => !L(st).stroke ? 'Turn the stroke on first.' : (dis.disabled(st) || false) }));
    const rad = num({ unit: 'mm', decimals: 1, step: 0.5, min: 0, max: 500, onCommit: v => set1('Change corner radius', 'radius', r5(v / unit(stNow()))) });
    addRow(s, 'Corner radius', bind(s, rad, (c, st) => c.setValue(r1((L(st).radius || 0) * unit(st))),
      { disabled: st => (L(st).shape || 'rect') !== 'rect' ? 'Corner radius applies to rectangles.' : (dis.disabled(st) || false) }));
  }

  /* ================================================================ Design › Page */
  const pageSpec = {
    id: 'page', tab: 'design', order: 30, title: 'Page', key: 'in.page',
    visible: state => state.content.pages.length > 0,
    ident: state => 'p:' + currentPageId(state),
    lock: state => { const pi = M.pageIndex(state, currentPageId(state)); return pi < 0 ? false : lockFor([OPS.set(['content', 'pages', pi, 'name'], '')]); },
    head(s, state) {
      const pid = currentPageId(state), i = M.pageIndex(state, pid);
      // ON AIR only while edits here reach the audience (on air and unlocked); a locked page shows the head's lock icon.
      const meta = [Studio.isOnAir(pid) && !Studio.isLocked(pid) ? ui.plate('onair') : null, el('span', 'sg-sect-count', { text: (i + 1) + ' of ' + state.content.pages.length })];
      s.sect.setPlate(el('span', 'sg-in-meta', null, meta));
    },
    build(s, state) {
      const pid = currentPageId(state);
      const P = st => M.page(st, pid), pi = st => M.pageIndex(st, pid);
      const set1 = (label, key, v) => put(s, label, [OPS.set(['content', 'pages', pi(stNow()), key], v)]);
      lockNote(s);
      addRow(s, 'Name', bind(s, txt({ placeholder: 'Page ' + (pi(state) + 1), onCommit: v => set1('Rename page', 'name', v.trim() || 'Page ' + (pi(stNow()) + 1)) }), (c, st) => c.setValue(P(st).name || '')));
      addRow(s, 'Background', bind(s, ui.colour({ palette: () => pagePalette(stNow(), P(stNow())), onChange: v => set1('Change page colour', 'bg', v) }), (c, st) => c.setValue(P(st).bg || '#FFFFFF')));
      // Each page its own size (sign-page-sizes-2026-11-22): the document's size, or one of this page's own (a template of
      // another shape sets one). Fields on the page stay inside it; a change of proportion asks first, as Document does.
      const sizeSel = ui.select({ options: PAGE_SIZE_OPTS(), onChange: v => { if (v === 'custom') { refresh(s); return; } setPageSize(s, pid, v === 'doc' ? null : v, undefined, sizeRow); } });
      const sizeRow = addRow(s, 'Size', bind(s, sizeSel, (c, st) => c.setValue(pageSizeId(st, pid))), { title: 'This page’s size: the document’s (Document › Size), or a size of its own' });
      addRow(s, 'Orientation', bind(s, ui.seg({ ariaLabel: 'Page orientation', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }],
        onChange: v => setPageSize(s, pid, undefined, v, sizeRow) }), (c, st) => { const d = M.pageDoc(st, pid); c.setValue(d.w > d.h ? 'landscape' : d.w < d.h ? 'portrait' : null); },
        { disabled: st => { const d = M.pageDoc(st, pid); return d.w === d.h ? 'A square page has no orientation.' : false; } }));
      // A template page fitted inside the document's page (white bands): the design's own size, on request.
      const ownBtn = ui.button({ label: 'Use the design’s own size', small: true, icon: 'image', onClick: () => giveOwnSize(s, [pid]) });
      ownBtn.title = 'This design was fitted inside the document’s page, with white bands. Give the page the design’s own size: the design fills it, and fields and signatures stay on their lines.';
      const ownAct = actions([ownBtn]);
      ownAct.setDisabled = r => ownBtn.setDisabled(r);
      s.sect.body.append(bind(s, ownAct, (c, st) => { c.hidden = !fittedPages(st).some(p => p.id === pid); }));
      const tiles = Object.keys(SS.FRAMES).map(k => {
        const cv = el('canvas', '', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
        const name = el('span', 'sg-in-frame-label', { text: SS.FRAMES[k].label, 'aria-hidden': 'true' });
        const b = el('button', 'sg-in-frame', { type: 'button', role: 'radio', 'data-frame': k, title: SS.FRAMES[k].label, 'aria-label': SS.FRAMES[k].label }, [cv, name]);
        b.addEventListener('click', () => { if (!b.disabled && P(stNow()).frame !== k) set1('Set frame: ' + SS.FRAMES[k].label, 'frame', k); });
        b._cv = cv;
        return b;
      });
      const grid = el('div', 'sg-in-frames', { role: 'radiogroup', 'aria-label': 'Frame' }, tiles);
      grid.addEventListener('keydown', e => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const i = tiles.indexOf(document.activeElement), d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -2 : 2;
        const n = tiles[clamp((i < 0 ? 0 : i) + d, 0, tiles.length - 1)]; n.focus(); n.click();
      });
      grid.setDisabled = r => tiles.forEach(t => ui.setDisabled(t, r));
      let drawnKey = '';
      bind(s, grid, (c, st) => {
        const p = P(st), D0 = M.pageDoc(st, pid), key = [p.bg, p.frameColor, D0.w, D0.h, dpr()].join('|');
        tiles.forEach(t => { const on = (p.frame || 'none') === t.dataset.frame; t.setAttribute('aria-checked', String(on)); t.tabIndex = on ? 0 : -1; });
        if (key !== drawnKey) { drawnKey = key; tiles.forEach(t => drawFrameTile(t._cv, st, p, t.dataset.frame)); }
      });
      s.els.redraw = () => { drawnKey = ''; };
      addRow(s, 'Frame', grid, { className: 'sg-in-top' });
      addRow(s, 'Frame colour', bind(s, ui.colour({ palette: () => pagePalette(stNow(), P(stNow())), onChange: v => set1('Change frame colour', 'frameColor', v) }),
        (c, st) => c.setValue(P(st).frameColor || '#B8913A'), { disabled: st => (P(st).frame || 'none') === 'none' ? 'Choose a frame first.' : false }));
      const regionText = el('span', 'sg-in-readout');
      const editRegion = ui.button({ label: 'Edit region…', small: true, onClick: () => editSignRegion(s, pid) });
      const regionWrap = el('span', 'sg-in-inline', null, [regionText, editRegion]);
      regionWrap.setDisabled = r => editRegion.setDisabled(r);
      bind(s, regionWrap, (c, st) => {
        const g = P(st).signRegion || { x: 0.08, y: 0.62, w: 0.84, h: 0.3 };
        const D0 = M.pageDoc(st, pid);   // the page's own size (sign-page-sizes)
        regionText.textContent = units.dims(g.w * D0.w, g.h * D0.h, 'mm', true);
        regionText.title = (P(st).signRegion ? '' : 'Default region. ') + 'X ' + units.fmtMm(g.x * D0.w) + ', Y ' + units.fmtMm(g.y * D0.h) + ' mm. New signature fields are arranged inside it.';
      });
      addRow(s, 'Signing region', regionWrap);
      const tplBtn = ui.button({ label: 'Apply template', caret: true, small: true, onClick: () => {
        // The Templates gallery first (every design in the template folders, put in place of this page); then the
        // built-in designs, which keep this page's signature fields. Labels come from SS.TEMPLATES, which the core
        // names by look, never as certificates.
        const gallery = Studio.has('gallery.open') ? [{ label: 'All templates…', kbd: 'Ctrl+Shift+G', title: 'Choose any design in Templates to put in place of this page',
          run: () => { if (Studio.page !== pid) Studio.setPage(pid); Studio.run('gallery.open', { use: 'replace' }); } }, { sep: true }, { header: 'Built-in designs' }] : [];
        ui.menu(tplBtn, gallery.concat(Object.keys(SS.TEMPLATES).filter(k => k !== 'artwork').map(k => ({ label: SS.TEMPLATES[k].label.replace(/\s+certificate$/i, ''), detail: '', title: SS.TEMPLATES[k].detail, run: () => applyTemplate(s, pid, k) }))), { align: 'right' });
      } });
      tplBtn.setAttribute('data-sg-menu-anchor', '');
      s.sect.body.append(bind(s, actions([tplBtn]), () => {}));
      s.sect.body.lastElementChild.setDisabled = r => tplBtn.setDisabled(r);
      bind(s, s.sect.body, () => paintLock(s));
    }
  };
  /* A frame tile shows the page's top-left corner at about 6x, so each frame's rule, flourish, guilloche band, modern
     band or deco steps fills the tile. The whole page at 36 x 26 px shrank every ornament to 1-2 px and the six tiles
     looked the same. The canvas is drawn 132 x 36 and shown with object-fit: cover from its top-left, so it fills any
     tile width without a redraw; the label under it names the frame. */
  const FRAME_TILE = { w: 132, h: 36, short: 170, inset: 6 };
  function drawFrameTile(cv, state, page, frame) {
    const k = dpr(), W = FRAME_TILE.w, H = FRAME_TILE.h, S = FRAME_TILE.short, a = M.docAspect(state, page && page.id ? page : null);   // the page's own shape (sign-page-sizes)
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    const c = cv.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, W, H);
    const rr = { x: FRAME_TILE.inset, y: FRAME_TILE.inset, w: Math.round(a >= 1 ? S * a : S), h: Math.round(a >= 1 ? S : S / a) };
    C.renderPage(c, state, { bg: page.bg || '#FFFFFF', frame, frameColor: page.frameColor || '#B8913A', layers: [] }, rr, {}, { darkness: 0 });
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; c.strokeRect(rr.x + 0.5, rr.y + 0.5, rr.w - 1, rr.h - 1);
  }
  function editSignRegion(s, pid) {
    if (Studio.has('canvas.editRegion')) { Studio.run('canvas.editRegion', { pageId: pid }); return; }
    const st = stNow(), p = M.page(st, pid); if (!p) return;
    const g = p.signRegion || { x: 0.08, y: 0.62, w: 0.84, h: 0.3 }, W = M.pageDoc(st, pid).w, H = M.pageDoc(st, pid).h;   // its own size (sign-page-sizes)
    ui.form({ title: 'Signing region', ok: 'Save region', width: 420,
      text: 'New signature fields are arranged inside this part of the page. Measured from the top-left corner.',
      fields: [
        { name: 'x', label: 'X', type: 'number', unit: 'mm', decimals: 1, min: 0, max: W, value: r1(g.x * W) },
        { name: 'y', label: 'Y', type: 'number', unit: 'mm', decimals: 1, min: 0, max: H, value: r1(g.y * H) },
        { name: 'w', label: 'Width', type: 'number', unit: 'mm', decimals: 1, min: 5, max: W, value: r1(g.w * W) },
        { name: 'h', label: 'Height', type: 'number', unit: 'mm', decimals: 1, min: 5, max: H, value: r1(g.h * H) }] })
      .then(v => {
        if (!v) return;
        const st2 = stNow(), pi = M.pageIndex(st2, pid); if (pi < 0) return;
        const x = clamp(+v.x, 0, W - 5), y = clamp(+v.y, 0, H - 5), w = clamp(+v.w, 5, W - x), h = clamp(+v.h, 5, H - y);
        put(s, 'Edit signing region', [OPS.set(['content', 'pages', pi, 'signRegion'], { x: r5(x / W), y: r5(y / H), w: r5(w / W), h: r5(h / H) })]);
      });
  }
  function applyTemplate(s, pid, kind) {
    const st = stNow(), p = M.page(st, pid); if (!p) return;
    const label = SS.TEMPLATES[kind].label.replace(/\s+certificate$/i, '');
    ui.confirm({ title: 'Replace the layers on this page?', body: 'The page gets the ' + label + ' design: its background, frame and layers. Signature fields stay where they are.', ok: 'Replace layers', danger: true })
      .then(ok => {
        if (!ok) return;
        const st2 = stNow(), pi = M.pageIndex(st2, pid), cur = M.page(st2, pid); if (pi < 0) return;
        const t = SS.templatePage(st2, kind);
        const next = Object.assign({}, cur, { bg: t.bg, frame: t.frame, frameColor: t.frameColor, layers: t.layers });
        put(s, 'Apply template: ' + label, [OPS.set(['content', 'pages', pi], next)]);
      });
  }

  /* ================================================================ Design › Page › Size (sign-page-sizes-2026-11-22)
     A page has the document's size or one of its own (page.size = {w, h, preset}). presetId: a preset (the page keeps its
     orientation), null (the document's size again) or undefined (the size as it is); orient turns it. A size equal to the
     document's is the document's (the page follows it again). Fields on the page are kept inside it; a change of
     proportion asks first with before and after pictures, as Document does. */
  const PAGE_SIZE_OPTS = () => [['doc', 'Document size']].concat(SS.DOC_PRESETS.map(p => [p.id, p.label.replace(/ x /g, ' × ') + ' · ' + units.dims(Math.min(p.w, p.h), Math.max(p.w, p.h), 'mm', true)])).concat([['custom', 'Custom']]);
  function pageSizeId(st, pid) { const z = M.pageSize(M.page(st, pid)); if (!z) return 'doc'; const p = docPresetOf(z); return p ? p.id : 'custom'; }
  function setPageSize(s, pid, presetId, orient, anchor) {
    const st = stNow(), pi = st ? M.pageIndex(st, pid) : -1, page = pi >= 0 ? M.page(st, pid) : null;
    if (!page) return;
    const now = M.pageDoc(st, pid), base = M.baseDoc(st), lim = SS.DOC_LIMITS;
    let w = now.w, h = now.h;
    if (presetId) {
      const p = SS.DOC_PRESETS.find(x => x.id === presetId);
      if (!p) { refresh(s); return; }
      const lo = Math.min(p.w, p.h), hi = Math.max(p.w, p.h), land = now.w > now.h;
      w = land ? hi : lo; h = land ? lo : hi;
    } else if (presetId === null) { w = base.w; h = base.h; }
    if (orient) { const lo = Math.min(w, h), hi = Math.max(w, h); w = orient === 'landscape' ? hi : lo; h = orient === 'landscape' ? lo : hi; }
    w = r1(clamp(w, lim.min, lim.max)); h = r1(clamp(h, lim.min, lim.max));
    const follows = Math.abs(w - base.w) < 0.05 && Math.abs(h - base.h) < 0.05, own = !!M.pageSize(page);
    if (Math.abs(w - now.w) < 0.05 && Math.abs(h - now.h) < 0.05 && follows !== own) { refresh(s); return; }
    const p = docPresetOf({ w, h }), size = { w, h, preset: p ? p.id : 'custom' }, pa = w / h;
    const ops = [follows ? OPS.del(['content', 'pages', pi, 'size']) : OPS.set(['content', 'pages', pi, 'size'], size)];
    M.list(st).forEach(x => {
      if (!x.marker || x.marker.page !== pid) return;
      const m = C.clampMarker(Object.assign({}, x.marker), pa);
      if (['cx', 'cy', 'h'].some(k => Math.abs(m[k] - x.marker[k]) > 1e-6)) ops.push(OPS.set(['signers', x.id, 'marker'], { page: m.page, cx: r5(m.cx), cy: r5(m.cy), h: r5(m.h), aspect: m.aspect }));
    });
    const label = 'Page ' + (pi + 1) + ': ' + (follows ? 'document size' : (p ? p.label.replace(/ x /g, ' × ') : 'custom size') + ' ' + (w > h ? 'landscape' : w < h ? 'portrait' : 'square'));
    if (lockFor(ops)) { put(s, label, ops); return; }
    if (Math.abs(pa - now.w / now.h) / (now.w / now.h) < 0.005) { put(s, label, ops); return; }
    const after = U.clone(st);
    if (follows) delete after.content.pages[pi].size; else after.content.pages[pi].size = size;
    M.list(after).forEach(x => { if (x.marker && x.marker.page === pid) C.clampMarker(x.marker, pa); });
    reflowConfirm(anchor, st, w, h, { after, pid }).then(ok => { if (ok) put(s, label, ops); else refresh(s); });
  }
  /* Template pages fitted inside the document's page before pages had sizes of their own: the design's own size
     (M.ownSizeOps), for one page or for all of them in one step. */
  function fittedPages(st) { return st ? st.content.pages.filter(p => p.template && p.template.placement === 'fit' && M.ownSizeOps(st, p.id)) : []; }
  function giveOwnSize(s, ids) {
    const st = stNow(), ops = [], require = [], held = [];
    let n = 0, one = '';
    (ids || []).forEach(id => {
      const r = st && M.ownSizeOps(st, id);
      if (!r) return;
      // Several at once: a page on air (locked) keeps its shape for now and the others go ahead; one page alone is
      // refused with the lock's own words.
      if (ids.length > 1 && lockFor(r.ops)) { held.push(M.pageIndex(st, id) + 1); return; }
      n++; one = r.label; ops.push(...r.ops); require.push(...r.require);
    });
    const say = () => { if (held.length) ui.toast((held.length === 1 ? 'Page ' + held[0] + ' is on air, so it keeps its' : 'Pages ' + held.join(', ') + ' are on air, so they keep their') + ' shape for now. Later, use Design › Page › Use the design’s own size.', { kind: 'warn' }); };
    if (!n) { say(); refresh(s); return Promise.resolve(null); }
    const label = n === 1 ? one : 'Give ' + n + ' template pages their own size';
    return put(s, label, ops, { require }).then(r => {
      if (r && r.ok) { Studio.announce(n === 1 ? 'The page has its design’s own size now.' : n + ' pages have their designs’ own size now.'); say(); }
      return r;
    });
  }

  /* ================================================================ Design › Document */
  function docPresetOf(d) {
    const same = (a, b) => Math.abs(a - b) < 0.6;
    return SS.DOC_PRESETS.find(p => (same(p.w, d.w) && same(p.h, d.h)) || (same(p.w, d.h) && same(p.h, d.w))) || null;
  }
  const documentSpec = {
    id: 'document', tab: 'design', order: 40, title: 'Document', key: 'in.document',
    ident: () => 'doc',
    lock: state => lockFor([OPS.set(['doc', 'dpi'], state.doc.dpi)]),
    head(s, state) { const di = ui.docInfo(state); s.sect.setCount(di.label + ' · ' + di.mm); },
    build(s, state) {
      lockNote(s);
      const presetOpts = SS.DOC_PRESETS.map(p => [p.id, p.label.replace(/ x /g, ' × ') + ' · ' + units.dims(Math.min(p.w, p.h), Math.max(p.w, p.h), 'mm', true)]).concat([['custom', 'Custom']]);
      const size = ui.select({ options: presetOpts, onChange: v => {
        const st = stNow();
        if (v === 'custom') { s.els.w.input.focus(); return; }
        const p = SS.DOC_PRESETS.find(x => x.id === v), land = st.doc.w > st.doc.h;
        const lo = Math.min(p.w, p.h), hi = Math.max(p.w, p.h);
        applyDocSize(s, land ? hi : lo, land ? lo : hi, size, 'Set document size: ' + p.label.replace(/ x /g, ' × '));
      } });
      const sizeRow = addRow(s, 'Size', bind(s, size, (c, st) => { const p = docPresetOf(st.doc); c.setValue(p ? p.id : 'custom'); }));
      const lim = SS.DOC_LIMITS;
      const w = num({ unit: 'mm', decimals: 1, step: 1, min: lim.min, max: lim.max, dpi: state.doc.dpi, ariaLabel: 'Width', onCommit: v => {
        const st = stNow(), h = link.isLocked() ? clamp(r1(v * st.doc.h / st.doc.w), lim.min, lim.max) : st.doc.h;
        applyDocSize(s, v, h, sizeRow, 'Change document size');
      } });
      const h = num({ unit: 'mm', decimals: 1, step: 1, min: lim.min, max: lim.max, dpi: state.doc.dpi, ariaLabel: 'Height', onCommit: v => {
        const st = stNow(), ww = link.isLocked() ? clamp(r1(v * st.doc.w / st.doc.h), lim.min, lim.max) : st.doc.w;
        applyDocSize(s, ww, v, sizeRow, 'Change document size');
      } });
      s.els.w = w;
      const link = ui.linked(axis('W', w, 'Width'), axis('H', h, 'Height'), { locked: true, title: 'Keep the page proportion' });
      link.classList.add('sg-in-size');
      bind(s, link, (c, st) => { w.setValue(st.doc.w); h.setValue(st.doc.h); });
      addRow(s, 'W × H', link);
      addRow(s, 'Orientation', bind(s, ui.seg({ ariaLabel: 'Orientation', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], onChange: v => {
        const st = stNow(), lo = Math.min(st.doc.w, st.doc.h), hi = Math.max(st.doc.w, st.doc.h);
        applyDocSize(s, v === 'landscape' ? hi : lo, v === 'landscape' ? lo : hi, sizeRow, v === 'landscape' ? 'Landscape document' : 'Portrait document');
      } }), (c, st) => c.setValue(st.doc.w > st.doc.h ? 'landscape' : st.doc.w < st.doc.h ? 'portrait' : null), { disabled: st => st.doc.w === st.doc.h ? 'A square page has no orientation.' : false }));
      const dpi = ui.seg({ ariaLabel: 'Print resolution', className: 'sg-in-dpi', options: DPIS.map(d => ({ value: d, label: String(d), title: d + ' dpi' })),
        onChange: v => put(s, 'Set the document to ' + v + ' dpi', [OPS.set(['doc', 'dpi'], +v)]) });
      addRow(s, 'DPI', bind(s, dpi, (c, st) => c.setValue(DPIS.includes(st.doc.dpi) ? st.doc.dpi : null)), { title: 'Print resolution in dots per inch' });
      const readout = el('span', 'sg-in-readout');
      bind(s, readout, (c, st) => { const px = units.docPx(st); c.textContent = px.w + ' × ' + px.h + ' px · ' + units.megapixels(px.w, px.h); c.title = 'Each page at ' + st.doc.dpi + ' dpi'; });
      addRow(s, 'Pixels', readout);
      addRow(s, 'Print margin', bind(s, num({ unit: 'mm', decimals: 1, step: 1, min: 0, max: 100, onCommit: v => put(s, 'Change print margin', [OPS.set(['doc', 'margin'], r1(v))]) }),
        (c, st) => c.setValue(st.doc.margin == null ? 10 : st.doc.margin)), { title: 'A guide for safe placement; it does not crop the page' });
      const match = ui.button({ label: 'Match to artwork', caret: true, small: true, icon: 'image', onClick: () => matchArtworkMenu(s, match, sizeRow) });
      match.setAttribute('data-sg-menu-anchor', '');
      const act = actions([match]);
      act.setDisabled = r => match.setDisabled(r);
      s.sect.body.append(bind(s, act, () => {}, { disabled: st => st.content.media.some(m => m.kind === 'image' && m.w && m.h) ? false : 'Import artwork in Library › Content first.' }));
      // Template pages fitted inside the document's page before pages had sizes of their own (sign-page-sizes-2026-11-22).
      const allBtn = ui.button({ label: 'Give template pages their own size', small: true, icon: 'image', onClick: () => giveOwnSize(s, fittedPages(stNow()).map(p => p.id)) });
      const allAct = actions([allBtn]);
      allAct.setDisabled = r => allBtn.setDisabled(r);
      // Not under Document's on-air lock: it never changes the document's size, and a page on air is left for later.
      s.sect.body.append(bind(s, allAct, (c, st) => {
        const n = fittedPages(st).length;
        c.hidden = !n;
        if (!n) return;
        allBtn.setLabel(n === 1 ? 'Give 1 template page its own size' : 'Give ' + n + ' template pages their own size');
        allBtn.title = (n === 1 ? '1 template page is' : n + ' template pages are') + ' fitted inside the document’s page, with white bands. Each gets its design’s own size; fields and signatures stay on their lines. A page on air keeps its shape until later. Ctrl+Z undoes it.';
      }, { free: true, disabled: () => online() ? false : 'Editing is paused while offline.' }));
      bind(s, s.sect.body, () => paintLock(s));
    }
  };
  function matchArtworkMenu(s, anchor, sizeRow) {
    const st = stNow(), imgs = st.content.media.filter(m => m.kind === 'image' && m.w && m.h);
    const lim = SS.DOC_LIMITS, items = imgs.map(m => {
      let w = m.w / st.doc.dpi * 25.4, h = m.h / st.doc.dpi * 25.4;
      const k = Math.min(1, lim.max / Math.max(w, h)), k2 = Math.max(1, lim.min / Math.min(w * k, h * k));
      w = r1(w * k * k2); h = r1(h * k * k2);
      return { label: m.name || 'Artwork', detail: units.dims(w, h, 'mm', true), title: m.w + ' × ' + m.h + ' px at ' + st.doc.dpi + ' dpi', run: () => applyDocSize(s, w, h, sizeRow, 'Match the document to ' + (m.name || 'the artwork')) };
    });
    ui.menu(anchor, [{ header: 'Size the document to its artwork at ' + st.doc.dpi + ' dpi' }].concat(items.slice(0, 40)), { align: 'right' });
  }
  /* Size change: layers and fields are stored relative to the page, so they keep their places. A change of proportion
     reflows them; it asks first with before and after previews (DESIGN §13.1 Document). */
  function applyDocSize(s, w, h, anchor, label) {
    const st = stNow(), d = st.doc, lim = SS.DOC_LIMITS;
    w = r1(clamp(+w, lim.min, lim.max)); h = r1(clamp(+h, lim.min, lim.max));
    const p = docPresetOf({ w, h });
    const preset = p ? p.id : 'custom', orientation = w >= h ? 'landscape' : 'portrait';
    if (Math.abs(w - d.w) < 0.05 && Math.abs(h - d.h) < 0.05) { refresh(s); return; }
    const pa = w / h, ops = [OPS.merge(['doc'], { w, h, preset, orientation })];
    M.list(st).forEach(x => {
      if (!x.marker || M.pageSize(M.page(st, x.marker.page))) return;   // a page of its own size keeps its shape (sign-page-sizes)
      const m = C.clampMarker(Object.assign({}, x.marker), pa);
      if (['cx', 'cy', 'h'].some(k => Math.abs(m[k] - x.marker[k]) > 1e-6)) ops.push(OPS.set(['signers', x.id, 'marker'], { page: m.page, cx: r5(m.cx), cy: r5(m.cy), h: r5(m.h), aspect: m.aspect }));
    });
    const lock = lockFor(ops);
    if (lock) { put(s, label, ops); return; }
    if (Math.abs(pa - d.w / d.h) / (d.w / d.h) < 0.005) { put(s, label, ops); return; }
    reflowConfirm(anchor, st, w, h).then(ok => { if (ok) put(s, label, ops); else refresh(s); });
  }
  function reflowConfirm(anchor, st, w, h, o) {
    return new Promise(resolve => {
      let done = false;
      const finish = v => { if (done) return; done = true; pop.close(); resolve(v); };
      // o (sign-page-sizes-2026-11-22): {after, pid} for one page's own size. A document change shows a page that follows
      // the document: a page of its own size keeps its shape and its fields.
      let after = o && o.after, pid = o && o.pid;
      if (!after) {
        after = U.clone(st); after.doc.w = w; after.doc.h = h;
        M.list(after).forEach(x => { if (x.marker && !M.pageSize(M.page(after, x.marker.page))) C.clampMarker(x.marker, w / h); });
      }
      if (!pid) { pid = currentPageId(st); if (M.pageSize(M.page(st, pid))) pid = (st.content.pages.find(p => !M.pageSize(p)) || { id: pid }).id; }
      const cvA = el('canvas', '', { 'data-preserve-typography': '' }), cvB = el('canvas', '', { 'data-preserve-typography': '' });
      const fig = (cv, cap) => el('figure', 'sg-in-reflow-fig', null, [el('span', 'sg-thumb sg-in-reflow-well', null, cv), el('figcaption', '', { text: cap })]);
      const body = el('div', 'sg-in-reflow', null, [
        el('div', 'sg-in-reflow-title', { text: 'Change the page proportion?' }),
        el('div', 'sg-in-reflow-figs', null, [fig(cvA, 'Now · ' + units.dims(M.pageDoc(st, pid).w, M.pageDoc(st, pid).h, 'mm', true)), el('span', 'sg-in-reflow-arrow', null, ui.icon('right')), fig(cvB, 'After · ' + units.dims(w, h, 'mm', true))]),
        ui.note('Layouts are stored relative to the page. Changing its proportions reflows them.', 'warn'),
        el('div', 'sg-in-reflow-btns', null, [ui.button({ label: 'Cancel', onClick: () => finish(false) }), ui.button({ label: 'Change size', primary: true, onClick: () => finish(true) })])]);
      const pop = ui.popover(anchor, body, { width: 300, className: 'sg-in-reflow-pop', label: 'Change the page proportion', role: 'group', onClose: () => { if (!done) { done = true; resolve(false); } } });
      const draw = (cv, state) => {
        const k = dpr(), W = 120, H = 88;
        cv.width = W * k; cv.height = H * k; cv.style.width = W + 'px'; cv.style.height = H + 'px';
        const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0);
        const r = C.contain({ x: 6, y: 6, w: W - 12, h: H - 12 }, M.docAspect(state, pid)), rr = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
        Studio.pageAssets(pid, true).then(assets => {
          c.clearRect(0, 0, W, H);
          C.renderSigned(c, state, pid, rr, assets, {});
          c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 1; c.strokeRect(rr.x + 0.5, rr.y + 0.5, rr.w - 1, rr.h - 1);
        });
      };
      draw(cvA, st); draw(cvB, after);
      pop.place();
    });
  }

  /* ================================================================ Design › Details */
  const detailsSpec = {
    id: 'details', tab: 'design', order: 50, title: 'Details', key: 'in.details', folded: true,
    ident: () => 'details',
    // Only the details shown through {tokens} lock (per field); lockInfo feeds the Design tab's banner and head lock.
    lockInfo: () => ['title', 'subtitle', 'org', 'venue', 'date'].map(k => lockFor([OPS.set(['event', k], '')])).find(Boolean) || false,
    head(s, state) { s.sect.setCount(''); },
    build(s, state) {
      // INTEGRATION: a detail shown through a {token} on the on-air page or PGM scene is locked on air like the page
      // itself (core lockReason); each field states that, and a note offers Unlock.
      const KEYS = ['title', 'subtitle', 'org', 'venue', 'date'];
      const lockOf = key => lockFor([OPS.set(['event', key], '')]);
      lockNote(s);
      const ev = key => (c, st) => c.setValue(st.event[key] || '');
      const evOpts = key => ({ disabled: () => lockOf(key) });
      const setEv = (key, label) => v => put(s, label, [OPS.set(['event', key], typeof v === 'string' ? v.trim() : v)]);
      addRow(s, 'Kind', bind(s, ui.select({ options: KINDS, onChange: setEv('kind', 'Change project kind') }), (c, st) => c.setValue(st.event.kind || 'certificate')));
      addRow(s, 'Title', bind(s, txt({ placeholder: 'Board Charter 2026', onCommit: v => setEv('title', 'Rename project')(v.trim() || 'Untitled project') }), ev('title'), evOpts('title')));
      addRow(s, 'Subtitle', bind(s, txt({ placeholder: 'Optional', onCommit: setEv('subtitle', 'Change subtitle') }), ev('subtitle'), evOpts('subtitle')));
      addRow(s, 'Organisation', bind(s, txt({ placeholder: 'Optional', onCommit: setEv('org', 'Change organisation') }), ev('org'), evOpts('org')));
      addRow(s, 'Venue', bind(s, txt({ placeholder: 'Optional', onCommit: setEv('venue', 'Change venue') }), ev('venue'), evOpts('venue')));
      addRow(s, 'Date', bind(s, txt({ placeholder: '14 November 2026', onCommit: setEv('date', 'Change date') }), ev('date'), evOpts('date')));
      s.sect.body.append(el('div', 'sg-row-hint sg-in-hint', { text: 'These fill {title}, {org} and the other tokens on your pages and title cards.' }));
      after(s, () => {
        const r = KEYS.map(lockOf).find(Boolean) || false, i = headLockOf(s);
        i.hidden = !r; i.title = r ? sectionLockText('details', stNow(), r) : '';
      });
    }
  };

  /* ================================================================ Design › Signing look */
  const lookSpec = {
    id: 'look', tab: 'design', order: 60, title: 'Signing look', key: 'in.look', folded: true,
    ident: () => 'look',
    // The signing look restyles the on-air page, so it is locked on air with it (core lockReason).
    lock: () => lockFor([settingsOp('ink', '')]),
    head(s, state) {
      const ink = SS.INKS.find(i => i.color.toUpperCase() === String(state.settings.ink).toUpperCase());
      s.sect.setPlate(el('span', 'sg-in-meta', null, [el('span', 'sg-in-inkdot', { style: { background: state.settings.ink }, 'aria-hidden': 'true' }), el('span', 'sg-sect-count', { text: ink ? ink.label : 'Custom ink' })]));
    },
    build(s, state) {
      lockNote(s);
      const setS = (label, key) => v => put(s, label, [settingsOp(key, v)]);
      const chips = SS.INKS.map(ink => {
        const b = el('button', 'sg-in-ink', { type: 'button', role: 'radio', title: ink.label + ' · ' + ink.color, 'aria-label': ink.label }, el('span', 'sg-in-ink-face', { style: { background: ink.color } }));
        b.addEventListener('click', () => { if (!b.disabled) setS('Set ink: ' + ink.label, 'ink')(ink.color); });
        return b;
      });
      const inks = el('span', 'sg-in-inks', { role: 'radiogroup', 'aria-label': 'Ink' }, chips);
      inks.setDisabled = r => chips.forEach(c => ui.setDisabled(c, r));
      bind(s, inks, (c, st) => chips.forEach((b, i) => b.setAttribute('aria-checked', String(SS.INKS[i].color.toUpperCase() === String(st.settings.ink).toUpperCase()))));
      addRow(s, 'Ink', inks);
      addRow(s, 'Custom ink', bind(s, ui.colour({ palette: () => [], onChange: setS('Set a custom ink', 'ink') }), (c, st) => c.setValue(st.settings.ink || '#14264A')));
      // Signatory ink and signing anywhere (signatory-ink-2026-11-14). The ink choice and the signing area change only
      // the pad, so they stay open while the page is on air; "keeps its own ink" recolours the page, so it locks with it.
      const opt = st => M.inkOptions(st);
      addRow(s, '', bind(s, ui.toggle({ label: 'Signatory chooses the ink on the pad', title: 'The pad shows an Ink button: SHOWAVE’s inks, a colour code and any colour',
        onChange: v => setS(v ? 'Signatories choose their ink' : 'Signatories sign in the project ink', 'signerInk')(!!v) }), (c, st) => c.setValue(opt(st).signerInk),
        { live: true, disabled: st => st.settings.ownInk === false ? 'Each signature keeps its own ink is off.' : false }));
      addRow(s, '', bind(s, ui.toggle({ label: 'Each signature keeps its own ink', title: 'Off: every signature is drawn in the project ink, as before',
        onChange: v => setS(v ? 'Each signature keeps its own ink' : 'Every signature in the project ink', 'ownInk')(!!v) }), (c, st) => c.setValue(opt(st).ownInk)));
      addRow(s, 'Signing area', bind(s, ui.seg({ ariaLabel: 'Signing area', className: 'sg-in-area', options: [{ value: 'field', label: 'Field', title: 'Signatories sign in the field you placed for them' },
        { value: 'anywhere', label: 'Anywhere', title: 'Signatories tap a spot anywhere on the page and sign there' }, { value: 'choose', label: 'Signatory decides', title: 'The pad offers My field and Anywhere' }],
        onChange: v => setS({ field: 'Signatories sign in their field', anywhere: 'Signatories sign anywhere on the page', choose: 'Signatories decide where to sign' }[v], 'signingArea')(v) }),
        (c, st) => c.setValue(opt(st).area), { live: true }));
      addRow(s, 'Captions', bind(s, ui.seg({ ariaLabel: 'Captions', className: 'sg-in-captions', options: [{ value: 'titles', label: 'Names + titles', title: 'Names and titles under each signature' }, { value: 'names', label: 'Names', title: 'Names only' }, { value: 'none', label: 'None', title: 'No captions' }],
        onChange: v => setS({ titles: 'Show names and titles', names: 'Show names only', none: 'Hide captions' }[v], 'captions')(v) }), (c, st) => c.setValue(st.settings.captions || 'titles')));
      addRow(s, 'Caption font', bind(s, fontPicker({ ariaLabel: 'Caption font', onPick: setS('Change caption font', 'captionFont') }), (c, st) => c.setValue(st.settings.captionFont || 'sans'),
        { disabled: st => st.settings.captions === 'none' ? 'Captions are hidden.' : false }));
      addRow(s, 'Field style', bind(s, ui.seg({ ariaLabel: 'Field style', options: [{ value: 'line', label: 'Certificate line', title: 'A signature line with the caption under it' }, { value: 'floating', label: 'Floating', title: 'Ink and caption float on the page' }],
        onChange: v => setS(v === 'line' ? 'Set field style: certificate line' : 'Set field style: floating', 'fieldStyle')(v) }), (c, st) => c.setValue(st.settings.fieldStyle || 'line')));
      addRow(s, 'Page darkness', bind(s, ui.range({ min: 0, max: 90, step: 1, format: v => v + ' %', onChange: v => setS('Change page darkness', 'darkness')(Math.round(v) / 100) }),
        (c, st) => c.setValue(Math.round((st.settings.darkness || 0) * 100))), { title: 'Dims the page on screens and exports, like lowering the light' });
      bind(s, s.sect.body, () => paintLock(s));
    }
  };

  /* ================================================================ Show › Scene */
  const sceneSpec = {
    id: 'scene', tab: 'show', order: 10, title: 'Scene', key: 'in.scene',
    visible: state => true,
    ident: state => { const sc = sceneOf(state); return sc ? 's:' + sc.id + ':' + sc.type + ':' + (sc.side ? sc.side.kind : '') + ':' + state.scenes.length : 'none'; },
    lock: state => { const sc = sceneOf(state); return sc ? lockFor([OPS.set(['scenes', sceneIdx(state, sc), 'name'], '')]) : false; },
    head(s, state) {
      const sc = sceneOf(state);
      s.sect.setTitle(sc ? ui.sceneLabel(state, sc) : 'Scene');
      const live = sc && state.settings.scene === sc.id;
      s.sect.setPlate(sc ? (live ? ui.plate('pgm') : sc.id === pvwId ? ui.plate('pvw') : null) : null);
    },
    build(s, state) {
      const sc0 = sceneOf(state);
      if (!sc0) {
        s.sect.body.append(ui.empty({ mark: 'playback', title: 'No scenes yet', body: 'Add a scene to put something on screen.', small: true }));
        return;
      }
      const sid = sc0.id, type = sc0.type;
      const SC = st => M.scene(st, sid), si = st => st.scenes.findIndex(x => x.id === sid);
      const set1 = (label, path, v) => put(s, label, [OPS.set(['scenes', si(stNow())].concat(path), v)]);
      const pick = ui.select({ options: state.scenes.map(x => [x.id, ui.sceneLabel(state, x)]), ariaLabel: 'Scene to edit', onChange: v => { sceneTarget = v; ctx.select({ kind: 'scene', id: v }, { source: 'inspector' }); markDirty('show'); renderSoon(); } });
      addRow(s, 'Edit', bind(s, pick, (c, st) => setOpts(c, st.scenes.map(x => [x.id, ui.sceneLabel(st, x) + (st.settings.scene === x.id ? ' · on air' : x.id === pvwId ? ' · PVW' : '')]), sid), { free: true }), { title: 'The scene shown in this section. It follows PVW and the scene picked in the strip.' });
      const air = el('div', 'sg-note sg-in-onair', { hidden: true });
      const airText = el('span', '');
      // Unlock hides itself: focus moves on to the next control (setLocked announces the change).
      const unlock = ui.button({ label: 'Unlock', small: true, onClick: () => { Studio.setLocked(Studio.onAirPage(), false); markDirty('show'); render(); focusSection(s); } });
      air.append(ui.plate('onair'), airText, unlock);
      s.sect.body.append(el('div', 'sg-in-pad', null, air));
      bind(s, air, (c, st) => {
        const live = st.settings.scene === sid;
        c.hidden = !live;
        c.classList.toggle('is-warn', !!s.lockR);
        airText.textContent = s.lockR ? 'This scene is on air. Unlock it to edit.' : 'This scene is on air. Changes show immediately.';
        unlock.hidden = !s.lockR;
      });
      addRow(s, 'Name', bind(s, txt({ placeholder: (SS.SCENE_TYPES[type] || {}).label || 'Scene', onCommit: v => set1('Rename scene', ['name'], v.trim() || (SS.SCENE_TYPES[SC(stNow()).type] || {}).label || 'Scene') }), (c, st) => c.setValue(SC(st).name || '')));
      // A composed scene keeps its layers: its type is fixed, and a ready-made scene is not turned into one here.
      if (type === 'composed') addRow(s, 'Type', el('span', 'sg-in-fixed', { text: 'Composed · your own layers' }), { title: 'A composed scene keeps its layers. For another type, add a new scene.' });
      else addRow(s, 'Type', bind(s, ui.select({ options: Object.keys(SS.SCENE_TYPES).filter(k => k !== 'composed').map(k => [k, SS.SCENE_TYPES[k].label]), onChange: v => {
        const st = stNow(), cur = SC(st), n = SS.newScene(v, { name: cur.name, page: cur.page || (cur.card && cur.card.page) || currentPageId(st), mediaId: cur.mediaId || null });
        n.id = cur.id;
        if (cur.name === (SS.SCENE_TYPES[cur.type] || {}).label) n.name = SS.SCENE_TYPES[v].label;
        n.transition = cur.transition || n.transition; n.fade = cur.fade == null ? n.fade : cur.fade;
        set1('Change scene type: ' + SS.SCENE_TYPES[v].label, [], n);
      } }), (c, st) => c.setValue(SC(st).type)), { title: 'Signing, showcase, image or video, title card or black' });
      const pageSel = (label, path, title) => addRow(s, label, bind(s, ui.select({ options: pageOptions(state), onChange: v => set1('Show page ' + pageLabel(stNow(), M.page(stNow(), v)), path, v) }),
        (c, st) => { const v = path.reduce((o2, k) => o2 && o2[k], SC(st)); const opts = pageOptions(st); if (!v || !M.page(st, v)) opts.unshift(['', v ? 'Page removed' : 'Choose a page']); setOpts(c, opts, v && M.page(st, v) ? v : ''); }), { title });
      if (type === 'signing' || type === 'showcase') pageSel('Page', ['page'], 'The document page this scene shows');
      // A Signing scene can follow whoever is signing (sign-scenes-pages-2026-11-23): it turns to their page as they start.
      if (type === 'signing') addRow(s, 'Follows', bind(s, ui.seg({ ariaLabel: 'The page this scene shows', options: [{ value: 'page', label: 'This page' }, { value: 'signer', label: 'Whoever signs' }],
        onChange: v => set1(v === 'signer' ? 'Follow whoever is signing' : 'Show one page', ['follow'], v === 'signer' ? 'signer' : null) }), (c, st) => c.setValue(SC(st).follow === 'signer' ? 'signer' : 'page')),
        { title: 'Whoever signs: the scene turns to the page of each person as they start signing; nobody is moved to another page' });
      if (type === 'signing' || type === 'showcase') {
        subhead(s, 'Side panel');
        // Key-level writes (merge), so quick successive edits never overwrite each other with a stale copy.
        const setSide = (label, patch) => put(s, label, [OPS.merge(['scenes', si(stNow()), 'side'], patch)]);
        const sideKind = ui.seg({ ariaLabel: 'Side panel', options: [{ value: 'none', label: 'None' }, { value: 'media', label: 'Media' }, { value: 'title', label: 'Title' }], onChange: v => {
          setSide(v === 'none' ? 'Remove side panel' : 'Show side panel: ' + v, Object.assign({ kind: v }, SC(stNow()).side ? {} : { mediaId: null, at: 'left' }));
        } });
        addRow(s, 'Panel', bind(s, sideKind, (c, st) => c.setValue((SC(st).side || {}).kind || 'none')), { title: 'Half of the output shows media or a title beside the page' });
        const sideAt = ui.seg({ ariaLabel: 'Side', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], onChange: v => setSide('Side panel on the ' + v, { at: v }) });
        addRow(s, 'Side', bind(s, sideAt, (c, st) => c.setValue((SC(st).side || {}).at || 'left'), { disabled: st => ((SC(st).side || {}).kind || 'none') === 'none' ? 'Choose a side panel first.' : false }));
        if ((sc0.side || {}).kind === 'media') {
          mediaRow(s, 'Media', { kinds: ['image'], title: 'Side panel image', get: st => (SC(st).side || {}).mediaId, emptyText: 'Choose an image', onPick: mid => setSide('Choose side panel image', { mediaId: mid }) });
        }
        if (type === 'signing') addRow(s, '', bind(s, ui.toggle({ label: 'Celebrate when the page is complete', onChange: v => set1(v ? 'Celebrate this page' : 'No celebration for this page', ['celebrate'], !!v) }), (c, st) => c.setValue(SC(st).celebrate !== false)));
      }
      if (type === 'media') {
        mediaRow(s, 'Media', { kinds: ['image', 'video'], title: 'Scene media', get: st => SC(st).mediaId, emptyText: 'Choose an image or a video', onPick: mid => set1('Choose scene media', ['mediaId'], mid) });
        const isVideo = st => { const m = M.media(st, SC(st).mediaId); return !!m && m.kind === 'video'; };
        const videoOnly = st => isVideo(st) ? false : 'For video only.';
        const loop = ui.toggle({ label: 'Loop', onChange: v => set1(v ? 'Loop video' : 'Play video once', ['loop'], !!v) });
        const mute = ui.toggle({ label: 'Mute', onChange: v => set1(v ? 'Mute video' : 'Unmute video', ['muted'], !!v) });
        addRow(s, 'Playback', bind(s, toggles([loop, mute]), (c, st) => { loop.setValue(SC(st).loop !== false); mute.setValue(!!SC(st).muted); }, { disabled: videoOnly }));
        const after = ui.select({ options: [], onChange: v => set1('After the video, ' + after.options[after.selectedIndex].text, ['after'], v) });
        addRow(s, 'After the video', bind(s, after, (c, st) => {
          const opts = [['hold', 'Hold the last frame'], ['black', 'Go to black'], ['next', 'Take the next scene']]
            .concat(st.scenes.filter(x => x.id !== sid).map(x => [x.id, 'Take ' + ui.sceneLabel(st, x)]));
          setOpts(c, opts, SC(st).after || 'hold');
        }, { disabled: st => videoOnly(st) || (SC(st).loop !== false ? 'The video loops, so it never ends.' : false) }));
      }
      if (type === 'title') {
        const card = st => SC(st).card || {};
        const setCard = (label, key) => v => set1(label, ['card', key], v);
        subhead(s, 'Title card');
        addRow(s, 'Headline', bind(s, txt({ placeholder: 'Official Launch', onCommit: v => setCard('Change headline', 'headline')(v.trim()) }), (c, st) => c.setValue(card(st).headline || '')));
        addRow(s, 'Title', bind(s, txt({ placeholder: '{title}', onCommit: v => setCard('Change card title', 'title')(v.trim()) }), (c, st) => { c.setValue(card(st).title || ''); c.placeholder = st.event.title || '{title}'; }), { title: 'Empty uses the project title' });
        addRow(s, 'Line', bind(s, txt({ placeholder: '{venue} · {date}', onCommit: v => setCard('Change card line', 'line')(v.trim()) }), (c, st) => c.setValue(card(st).line || '')));
        addRow(s, '', bind(s, ui.toggle({ label: 'Show the document as a book', onChange: v => setCard(v ? 'Show the book' : 'Hide the book', 'mockup')(!!v) }), (c, st) => c.setValue(card(st).mockup !== false)));
        addRow(s, 'Book page', bind(s, ui.select({ options: pageOptions(state), onChange: v => setCard('Choose book page', 'page')(v) }), (c, st) => {
          const v = card(st).page, opts = pageOptions(st); if (!v || !M.page(st, v)) opts.unshift(['', 'Choose a page']); setOpts(c, opts, v && M.page(st, v) ? v : '');
        }, { disabled: st => card(st).mockup === false ? 'The book is hidden.' : false }));
        const colKeys = [['base', 'Base'], ['glow', 'Glow'], ['deep', 'Deep'], ['light', 'Light']];
        const cols = colKeys.map(([k, lab]) => {
          const c = ui.colour({ ariaLabel: lab + ' colour', title: lab + ' colour', palette: () => [], onChange: v => {
            const cur = card(stNow()).colors;
            // A card without its own colours gets the defaults with this one changed; otherwise only this key changes.
            if (cur) set1('Change card colour: ' + lab.toLowerCase(), ['card', 'colors', k], v);
            else set1('Change card colour: ' + lab.toLowerCase(), ['card', 'colors'], Object.assign({}, SS.launchCard.defaults.colors, { [k]: v }));
          } });
          return el('span', 'sg-in-swonly', { title: lab }, [c, el('span', 'sg-in-swlabel', { text: lab })]);
        });
        const colRow = el('span', 'sg-in-cols', null, cols);
        colRow.setDisabled = r => cols.forEach(w => w.firstChild.setDisabled(r));
        bind(s, colRow, (c, st) => { const cc = Object.assign({}, SS.launchCard.defaults.colors, card(st).colors); cols.forEach((w, i) => w.firstChild.setValue(cc[colKeys[i][0]] || cc.glow)); });
        addRow(s, 'Colours', colRow);
      }
      if (type === 'black') s.sect.body.append(el('div', 'sg-row-hint sg-in-hint', { text: 'A clean black screen. Fade to black (Ctrl+Shift+B) takes the first black scene.' }));
      subhead(s, 'Transition');
      const tr = ui.seg({ ariaLabel: 'Transition', options: [{ value: 'cut', label: 'Cut' }, { value: 'fade', label: 'Fade' }], onChange: v => set1(v === 'cut' ? 'Cut to this scene' : 'Fade to this scene', ['transition'], v) });
      const fade = num({ unit: 's', decimals: 1, step: 0.1, min: 0.1, max: 10, ariaLabel: 'Fade time', onCommit: v => set1('Change fade time', ['fade'], r1(v)) });
      const trRow = el('span', 'sg-in-inline', null, [tr, fade]);
      trRow.setDisabled = r => { tr.setDisabled(r); fade.setDisabled(r); };
      bind(s, trRow, (c, st) => { tr.setValue(SC(st).transition || 'fade'); fade.setValue(SC(st).fade == null ? 0.8 : SC(st).fade); });
      bind(s, fade, () => {}, { disabled: st => SC(st).transition === 'cut' ? 'A cut has no fade time.' : false });
      addRow(s, 'Into this scene', trRow, { title: 'How the output changes when this scene is taken' });
    }
  };


  /* ================================================================ Show › Sources (scene layers) */
  // A scene's own images, text and shapes, placed on its output. The list reads front to back like SHOWAVE Broadcast's
  // Sources; the selected one (shared with the Preview, where it is dragged and resized) shows its settings below.
  const LAYER_ICON = { image: 'image', text: 'text', rect: 'frame', ellipse: 'frame', line: 'minus' };
  const sceneLayersSpec = {
    id: 'sceneLayers', tab: 'show', order: 12, title: 'Sources', key: 'in.sceneLayers',
    visible: state => !!sceneOf(state) && !!SS.sceneLayers,
    ident: state => {
      const sc = sceneOf(state), sel = SS.sceneSelection.get();
      const L0 = sel.scene === sc.id ? SS.sceneLayers.find(state, sc.id, sel.layer) : null;
      return 'sl:' + sc.id + ':' + sc.type + ':' + (sc.layers || []).map(l => l.id).join(',') + ':' + (L0 ? L0.id + ':' + L0.type + ':' + (L0.shape || '') : '-');
    },
    lock: state => { const sc = sceneOf(state); return sc ? (SS.sceneLayers.lockReason(state, sc.id) || false) : false; },
    head(s, state) { const sc = sceneOf(state), n = (sc.layers || []).length; s.sect.setCount(n ? String(n) : ''); },
    build(s, state) {
      const SL = SS.sceneLayers, sc0 = sceneOf(state), sid = sc0.id;
      const SC = st => M.scene(st, sid) || { layers: [] };
      const sel = SS.sceneSelection.get(), lid = sel.scene === sid ? sel.layer : null;
      const outW = st => st.settings.output.w, outH = st => st.settings.output.h, unitOf = st => Math.min(outW(st), outH(st));
      // ---- add
      const addImg = ui.button({ label: 'Image…', icon: 'image', small: true, title: 'Add an image from this project or a file', onClick: () => SL.pickImage(addImg, { sceneId: sid }) });
      const addTxt = ui.button({ label: 'Text', icon: 'text', small: true, title: 'Add text', onClick: () => SL.add(sid, SS.newSceneLayer('text')) });
      const addShp = ui.button({ label: 'Shape', icon: 'plus', small: true, caret: true, title: 'Add a rectangle, an ellipse or a line', onClick: () => ui.menu(addShp, [
        { label: 'Rectangle', run: () => SL.add(sid, SS.newSceneLayer('rect')) },
        { label: 'Ellipse', run: () => SL.add(sid, SS.newSceneLayer('ellipse')) },
        { label: 'Line', run: () => SL.add(sid, SS.newSceneLayer('line')) }]) });
      const adds = el('div', 'sg-sl-adds', null, [addImg, addTxt, addShp]);
      adds.setDisabled = r => [addImg, addTxt, addShp].forEach(b => b.setDisabled(r));
      s.sect.body.append(bind(s, adds, () => {}));
      // ---- list, front to back
      const list = el('div', 'sg-sl-list', { role: 'listbox', 'aria-label': 'Sources in this scene, front to back' });
      const layers = (sc0.layers || []).slice().reverse();
      if (!layers.length) list.append(el('div', 'sg-sl-empty', { text: 'No sources yet. Add an image, text or a shape, or drop an image on the Preview. Then drag and resize it right on the Preview.' }));
      layers.forEach(l => {
        const kind = SS.sceneLayerKind(l);
        const vis = ui.button({ sq: true, small: true, icon: l.hidden ? 'invisible' : 'visible', label: l.hidden ? 'Show' : 'Hide', className: 'sg-sl-tool',
          onClick: e => { e.stopPropagation(); SL.patch(sid, l.id, { hidden: !l.hidden }, (l.hidden ? 'Show ' : 'Hide ') + SL.label(l)); } });
        const lck = ui.button({ sq: true, small: true, icon: l.locked ? 'locked' : 'unlocked', label: l.locked ? 'Unlock' : 'Lock', className: 'sg-sl-tool' + (l.locked ? ' is-on' : ''),
          onClick: e => { e.stopPropagation(); SL.patch(sid, l.id, { locked: !l.locked }, (l.locked ? 'Unlock ' : 'Lock ') + SL.label(l)); } });
        const thumb = el('span', 'sg-sl-thumb');
        if (l.type === 'image' && l.mediaId && M.media(state, l.mediaId)) thumb.append(el('img', '', { src: Studio.mediaUrl(l.mediaId, true) || '', alt: '' }));
        else if (l.type === 'shape' && l.shape !== 'line') thumb.append(el('i', 'sg-sl-swatch' + (l.shape === 'ellipse' ? ' is-round' : ''), { style: 'background:' + (l.fill || 'transparent') + ';border-color:' + (l.stroke || 'rgba(255,255,255,.35)') }));
        else thumb.append(ui.icon(LAYER_ICON[kind] || 'layers'));
        const row = el('div', 'sg-sl-row' + (l.id === lid ? ' is-selected' : '') + (l.hidden ? ' is-hidden' : ''), { role: 'option', tabindex: '0', 'aria-selected': String(l.id === lid) }, [
          thumb, el('span', 'sg-sl-name', { text: SL.label(l) }), el('span', 'sg-sl-meta', { text: l.under ? 'behind' : '' }), vis, lck]);
        row.title = SL.label(l) + ' · ' + (SS.SCENE_LAYER_KINDS[kind] || {}).label + (l.under ? ' · behind the page' : '');
        const pick = () => SS.sceneSelection.set(sid, l.id === lid ? null : l.id, 'inspector');
        row.addEventListener('click', e => { if (!e.target.closest('button')) pick(); });
        row.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); pick(); } });
        list.append(row);
      });
      s.sect.body.append(list);
      // ---- the selected source
      const L0 = lid ? SL.find(state, sid, lid) : null;
      if (!L0) return;
      const LK = st => SL.find(st, sid, lid) || L0;
      const name = () => SL.label(LK(stNow()));
      const patch = (label, p) => SL.patch(sid, lid, p, label);
      subhead(s, SL.label(L0));
      addRow(s, 'Name', bind(s, txt({ placeholder: (SS.SCENE_LAYER_KINDS[SS.sceneLayerKind(L0)] || {}).label || 'Source', onCommit: v => patch('Rename source', { name: v.trim() }) }), (c, st) => c.setValue(LK(st).name || '')));
      const nx = num({ unit: 'px', decimals: 0, step: 1, onCommit: v => patch('Move ' + name(), { x: v / outW(stNow()) }) });
      const ny = num({ unit: 'px', decimals: 0, step: 1, onCommit: v => patch('Move ' + name(), { y: v / outH(stNow()) }) });
      addRow(s, 'Position', bind(s, pair(axis('X', nx, 'X position'), axis('Y', ny, 'Y position')), (c, st) => { nx.setValue(Math.round(LK(st).x * outW(st))); ny.setValue(Math.round(LK(st).y * outH(st))); }), { title: 'Top-left corner on the output, in pixels' });
      const nw = num({ unit: 'px', decimals: 0, step: 1, min: 4, onCommit: v => patch('Resize ' + name(), { w: v / outW(stNow()) }) });
      const nh = num({ unit: 'px', decimals: 0, step: 1, min: 4, onCommit: v => patch('Resize ' + name(), { h: v / outH(stNow()) }) });
      addRow(s, 'Size', bind(s, pair(axis('W', nw, 'Width'), axis('H', nh, 'Height')), (c, st) => { nw.setValue(Math.round(LK(st).w * outW(st))); nh.setValue(Math.round(LK(st).h * outH(st))); }));
      addRow(s, 'Rotation', bind(s, num({ unit: '°', decimals: 1, step: 1, min: -360, max: 360, onCommit: v => patch('Rotate ' + name(), { rot: ((v % 360) + 360) % 360 }) }), (c, st) => c.setValue(LK(st).rot || 0)));
      addRow(s, 'Opacity', bind(s, num({ unit: '%', decimals: 0, step: 1, min: 0, max: 100, onCommit: v => patch('Change the opacity of ' + name(), { opacity: U.clamp(v, 0, 100) / 100 }) }), (c, st) => c.setValue(Math.round((LK(st).opacity == null ? 1 : LK(st).opacity) * 100))));
      addRow(s, 'Show', bind(s, ui.seg({ ariaLabel: 'Show', options: [{ value: 'always', label: 'Always' }, { value: 'signing', label: 'While signing' }, { value: 'idle', label: 'Between' }],
        onChange: v => patch(v === 'always' ? 'Show ' + name() + ' always' : v === 'signing' ? 'Show ' + name() + ' while someone signs' : 'Show ' + name() + ' between signatures', { when: v === 'always' ? null : v }) }),
        (c, st) => c.setValue(LK(st).when || 'always')), { title: 'While signing: only while a signatory signs (live captions). Between: only when nobody is signing.' });
      const ctr = ui.button({ label: 'Centre', small: true, title: 'Centre it on the output', onClick: () => { const l = LK(stNow()); patch('Centre ' + name(), { x: (1 - l.w) / 2, y: (1 - l.h) / 2 }); } });
      const full = ui.button({ label: 'Fill the screen', small: true, title: 'Cover the whole output', onClick: () => patch(name() + ' fills the screen', { x: 0, y: 0, w: 1, h: 1, rot: 0 }) });
      const lay = el('span', 'sg-in-inline', null, [ctr, full]);
      lay.setDisabled = r => { ctr.setDisabled(r); full.setDisabled(r); };
      addRow(s, 'Place', bind(s, lay, () => {}));
      if (sc0.type === 'signing' || sc0.type === 'showcase') {
        addRow(s, '', bind(s, ui.toggle({ label: 'Behind the page', onChange: v => patch(v ? 'Put ' + name() + ' behind the page' : 'Bring ' + name() + ' in front of the page', { under: !!v }) }), (c, st) => c.setValue(!!LK(st).under)));
      }
      if (L0.type === 'image') {
        mediaRow(s, 'Image', { kinds: ['image'], title: 'Source image', get: st => LK(st).mediaId, emptyText: 'Choose an image', onPick: mid => patch('Replace the image of ' + name(), { mediaId: mid }) });
        addRow(s, 'Fit', bind(s, ui.seg({ ariaLabel: 'Fit', options: [{ value: 'contain', label: 'Contain' }, { value: 'cover', label: 'Cover' }, { value: 'stretch', label: 'Stretch' }], onChange: v => patch('Set image fit: ' + v, { fit: v }) }), (c, st) => c.setValue(LK(st).fit || 'contain')), { title: 'How the picture fills its box' });
      }
      if (L0.type === 'signature') {
        // whose signature, its ink, and the name and role under it as one piece (sign-scene-designs)
        const who = [['current', 'Whoever signs now, else the next']].concat(M.list(state).map(x => [x.id, M.displayName(state, x)]));
        addRow(s, 'Signatory', bind(s, ui.select({ ariaLabel: 'Signatory', options: who, onChange: v => patch('Show the signature of ' + ((who.find(w => w[0] === v) || [])[1] || 'someone'), { signer: v }) }),
          (c, st) => { const v = LK(st).signer || 'current'; if (c.setValue) c.setValue(v); else c.value = v; }));
        addRow(s, 'Ink', bind(s, ui.colour({ palette: () => [], onChange: v => patch('Change the ink of ' + name(), { ink: v, captionColor: v }) }), (c, st) => c.setValue(LK(st).ink || '#FFFFFF')));
        addRow(s, '', bind(s, ui.toggle({ label: 'Name and role under it', onChange: v => patch(v ? 'Name under ' + name() : 'Signature only: ' + name(), { caption: v ? 'name-title' : 'none' }) }),
          (c, st) => c.setValue(!!LK(st).caption && LK(st).caption !== 'none')));
      }
      if (L0.type === 'text') {
        addRow(s, 'Text', bind(s, txt({ multiline: true, rows: 3, placeholder: 'Your text', onCommit: v => patch('Change the text of ' + name(), { text: v }) }), (c, st) => c.setValue(LK(st).text || '')), { title: 'Tokens: {title} {org} {date} {venue}, and live: {signer} {signer_title} {next} {last} {signed} {total} {signers}' });
        addRow(s, 'Font', bind(s, fontPicker({ ariaLabel: 'Font', onPick: v => patch('Change font', { font: v }) }), (c, st) => c.setValue(LK(st).font || 'sans')));
        addRow(s, 'Size', bind(s, num({ unit: '%', decimals: 1, step: 0.5, min: 1, max: 60, onCommit: v => patch('Change text size', { size: v / 100 }) }), (c, st) => c.setValue(+((LK(st).size || 0.05) * 100).toFixed(1))), { title: 'Letter size as a share of the output height' });
        addRow(s, 'Colour', bind(s, ui.colour({ palette: () => [], onChange: v => patch('Change text colour', { color: v }) }), (c, st) => c.setValue(LK(st).color || '#FFFFFF')));
        addRow(s, 'Align', bind(s, ui.seg({ ariaLabel: 'Align', options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }], onChange: v => patch('Align text: ' + v, { align: v }) }), (c, st) => c.setValue(LK(st).align || 'center')));
        addRow(s, 'Vertical', bind(s, ui.seg({ ariaLabel: 'Vertical alignment', options: [{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }],
          onChange: v => patch('Text to the ' + v + ' of its box', { valign: v === 'middle' ? null : v }) }), (c, st) => { const v = LK(st).valign; c.setValue(v === 'top' || v === 'bottom' ? v : 'middle'); }),
          { title: 'Where the words sit in their box. Top: a list grows downwards; Bottom: it grows upwards.' });
        addRow(s, '', bind(s, ui.toggle({ label: 'Shrink long text to fit', onChange: v => patch(v ? 'Shrink ' + name() + ' to fit' : 'Fixed size for ' + name(), v ? { fit: 'shrink', fitHeight: true } : { fit: null, fitHeight: null, maxLines: null }) }),
          (c, st) => c.setValue(LK(st).fit === 'shrink')), { title: 'A long name gets smaller instead of running out of its box' });
        const bold = ui.toggle({ label: 'Bold', onChange: v => patch(v ? 'Bold text' : 'Regular text', { weight: v ? 700 : 400 }) });
        const shadow = ui.toggle({ label: 'Shadow', onChange: v => patch(v ? 'Text shadow on' : 'Text shadow off', { shadow: !!v }) });
        addRow(s, 'Style', bind(s, toggles([bold, shadow]), (c, st) => { bold.setValue((LK(st).weight || 400) >= 600); shadow.setValue(!!LK(st).shadow); }));
      }
      if (L0.type === 'shape') {
        const line = L0.shape === 'line';
        if (!line) {
          const fill = ui.colour({ palette: () => [], onChange: v => patch('Change fill', { fill: v }) });
          const noFill = ui.toggle({ label: 'Filled', onChange: v => patch(v ? 'Fill on' : 'No fill', { fill: v ? (LK(stNow()).fill || '#DA1F26') : null }) });
          const fr = el('span', 'sg-in-inline', null, [noFill, fill]);
          fr.setDisabled = r => { noFill.setDisabled(r); fill.setDisabled(r); };
          addRow(s, 'Fill', bind(s, fr, (c, st) => { const f = LK(st).fill; noFill.setValue(!!f); fill.setValue(f || '#DA1F26'); }));
        }
        addRow(s, line ? 'Colour' : 'Outline', bind(s, ui.colour({ palette: () => [], onChange: v => patch('Change outline colour', Object.assign({ stroke: v }, LK(stNow()).strokeWidth ? {} : { strokeWidth: 0.004 })) }), (c, st) => c.setValue(LK(st).stroke || '#FFFFFF')));
        addRow(s, line ? 'Thickness' : 'Outline width', bind(s, num({ unit: 'px', decimals: 0, step: 1, min: 0, max: 200, onCommit: v => patch('Change outline width', { strokeWidth: v / unitOf(stNow()) }) }), (c, st) => c.setValue(Math.round((LK(st).strokeWidth || 0) * unitOf(st)))));
        if (L0.shape === 'rect') addRow(s, 'Corners', bind(s, num({ unit: 'px', decimals: 0, step: 1, min: 0, max: 2000, onCommit: v => patch('Round the corners', { radius: v / unitOf(stNow()) }) }), (c, st) => c.setValue(Math.round((LK(st).radius || 0) * unitOf(st)))));
        if (!line) addRow(s, 'Texture', bind(s, num({ unit: '%', decimals: 0, step: 1, min: 0, max: 100, onCommit: v => patch(v > 0 ? 'Texture on ' + name() : 'No texture on ' + name(), { grain: v > 0 ? U.clamp(v, 0, 100) / 100 : null }) }),
          (c, st) => c.setValue(Math.round((LK(st).grain || 0) * 100))), { title: 'Fine grain over the fill, so dark areas never look like a dead panel on an LED wall' });
      }
      const orderB = (icon, label, dir) => ui.button({ sq: true, small: true, icon, label, onClick: () => SL.order(sid, lid, dir) });
      const acts = [orderB('chevron-up', 'Bring forward (Ctrl+])', 1), orderB('chevron-down', 'Send backward (Ctrl+[)', -1),
        ui.button({ label: 'To front', small: true, onClick: () => SL.order(sid, lid, 'top') }), ui.button({ label: 'To back', small: true, onClick: () => SL.order(sid, lid, 'bottom') }),
        ui.button({ sq: true, small: true, icon: 'duplicate', label: 'Duplicate (Ctrl+D)', onClick: () => SL.duplicate(sid, lid) }),
        ui.button({ sq: true, small: true, icon: 'trash', label: 'Remove (Delete)', danger: true, onClick: () => SL.remove(sid, lid) })];
      const ar = el('span', 'sg-in-inline sg-sl-acts', null, acts);
      ar.setDisabled = r => acts.forEach(b => b.setDisabled(r));
      addRow(s, 'Arrange', bind(s, ar, () => {}));
    }
  };

  /* ================================================================ Show › Look */
  const sceneLookSpec = {
    id: 'sceneLook', tab: 'show', order: 20, title: 'Look', key: 'in.sceneLook',
    visible: state => !!sceneOf(state),
    ident: state => { const sc = sceneOf(state); return 'k:' + sc.id + ':' + sc.type; },
    lock: state => { const sc = sceneOf(state); return lockFor([OPS.set(['scenes', sceneIdx(state, sc), 'look'], sc.look)]); },
    head(s, state) { const sc = sceneOf(state); s.sect.setCount(ui.sceneLabel(state, sc)); },
    build(s, state) {
      const sc0 = sceneOf(state), sid = sc0.id;
      if (sc0.type === 'composed') { s.sect.body.append(el('div', 'sg-row-hint sg-in-hint', { text: 'A composed scene has no look settings. Set each layer in Sources and on the Preview.' })); return; }
      if (sc0.type === 'title' || sc0.type === 'black') { s.sect.body.append(el('div', 'sg-row-hint sg-in-hint', { text: sc0.type === 'title' ? 'A title card fills the output; it has no look settings.' : 'A black scene has no look settings.' })); return; }
      const LK = st => (M.scene(st, sid) || {}).look || {};
      const setL = (label, key, v) => { const st = stNow(), i = st.scenes.findIndex(x => x.id === sid); if (i >= 0) put(s, label, [OPS.set(['scenes', i, 'look', key], v)]); };
      if (sc0.type === 'signing' || sc0.type === 'showcase') addRow(s, '', bind(s, ui.toggle({ label: 'Show the page', onChange: v => setL(v ? 'Show the page in the scene' : 'Clear the page from the scene', 'paper', !!v) }),
        (c, st) => c.setValue(LK(st).paper !== false)), { title: 'Off: the scene shows only its own sources (signatories, pictures, words) on its backdrop. Guests still sign the page.' });
      addRow(s, 'Fit', bind(s, ui.seg({ ariaLabel: 'Fit', options: [{ value: 'contain', label: 'Contain' }, { value: 'cover', label: 'Cover' }, { value: 'stretch', label: 'Stretch' }], onChange: v => setL('Set scene fit: ' + v, 'fit', v) }),
        (c, st) => c.setValue(LK(st).fit || 'contain')), { title: 'How the page or media sits on the output' });
      addRow(s, 'Backdrop', bind(s, ui.seg({ ariaLabel: 'Backdrop', className: 'sg-in-backdrop', options: [{ value: 'blur', label: 'Blur' }, { value: 'gradient', label: 'Gradient' }, { value: 'color', label: 'Colour' }, { value: 'black', label: 'Black' }],
        onChange: v => setL('Set scene backdrop: ' + ({ color: 'colour' }[v] || v), 'backdrop', v) }), (c, st) => c.setValue(LK(st).backdrop || 'blur')), { title: 'What fills the output around the page' });
      addRow(s, 'Colour', bind(s, ui.colour({ palette: () => [], onChange: v => setL('Change backdrop colour', 'color', v) }), (c, st) => c.setValue(LK(st).color || '#0B0F18'),
        { disabled: st => ['gradient', 'color'].includes(LK(st).backdrop) ? false : 'The colour applies to the gradient and colour backdrops.' }));
      addRow(s, 'Dim', bind(s, num({ unit: '%', decimals: 0, step: 1, min: 0, max: 90, onCommit: v => setL('Dim the scene', 'dim', Math.round(v) / 100) }), (c, st) => c.setValue(Math.round((LK(st).dim || 0) * 100))), { title: 'Darkens the page on this scene only' });
      addRow(s, 'Safe area', bind(s, num({ unit: '%', decimals: 0, step: 1, min: 0, max: 20, onCommit: v => setL('Change safe area', 'safe', Math.round(v) / 100) }), (c, st) => c.setValue(Math.round((LK(st).safe || 0) * 100))),
        { title: 'Keeps the page this far inside the output edges' });
      if (sc0.type === 'signing') addRow(s, '', bind(s, ui.toggle({ label: 'Lift the page (soft shadow)', onChange: v => setL(v ? 'Lift the page' : 'Flat page', 'lift', !!v) }), (c, st) => c.setValue(!!LK(st).lift)));
      if (sc0.type === 'signing') addRow(s, '', bind(s, ui.toggle({ label: 'Spotlight the signer', onChange: v => setL(v ? 'Spotlight the signer' : 'No spotlight', 'spotlight', !!v) }),
        (c, st) => c.setValue(!!LK(st).spotlight)), { title: 'While someone signs, the page zooms to their field under a soft light, and zooms out when they finish' });
    }
  };

  /* ================================================================ Show › Celebration */
  const celebrationSpec = {
    id: 'celebration', tab: 'show', order: 30, title: 'Celebration', key: 'in.celebration', folded: true,
    ident: () => 'cel',
    head(s, state) { const c = state.settings.celebration || {}; s.sect.setCount((SS.CELEBRATIONS[c.style] || {}).label || ''); },
    onToggle: (s, open) => { if (!open) stopCelebration(); },
    build(s, state) {
      const CEL = st => st.settings.celebration || { style: 'fireworks', seconds: 6 };
      const setC = (label, patch) => put(s, label, [OPS.merge(['settings', 'celebration'], patch)]);
      const style = ui.select({ options: Object.keys(SS.CELEBRATIONS).map(k => [k, SS.CELEBRATIONS[k].label]), onChange: v => setC('Set celebration: ' + SS.CELEBRATIONS[v].label, { style: v }) });
      addRow(s, 'Style', bind(s, style, (c, st) => c.setValue(CEL(st).style || 'fireworks')));
      const detail = el('div', 'sg-row-hint sg-in-hint');
      bind(s, detail, (c, st) => { c.textContent = (SS.CELEBRATIONS[CEL(st).style] || {}).detail || ''; });
      s.sect.body.append(detail);
      addRow(s, 'Seconds', bind(s, num({ unit: 's', decimals: 0, step: 1, min: 2, max: 30, onCommit: v => setC('Change celebration length', { seconds: Math.round(v) }) }), (c, st) => c.setValue(CEL(st).seconds || 6),
        { disabled: st => CEL(st).style === 'none' ? 'The style is None.' : false }));
      const base = el('canvas', 'sg-in-cel-base', { 'data-preserve-typography': '' }), fx = el('canvas', 'sg-in-cel-fx', { 'data-preserve-typography': '' });
      const well = el('div', 'sg-thumb sg-in-cel', { 'data-preserve-typography': '', role: 'img', 'aria-label': 'Celebration preview. It never reaches the output.' }, [base, fx]);
      s.sect.body.append(el('div', 'sg-in-cel-wrap', null, well));
      s.els.celBase = base; s.els.celFx = fx;
      let drawnKey = '';
      bind(s, well, (c, st) => { const pid = Studio.onAirPage() || currentPageId(st), key = pid + '|' + (st.updatedAt || 0) + '|' + dpr(); if (key !== drawnKey) { drawnKey = key; drawCelebrationBase(base, st, pid); } });
      const prev = ui.button({ label: 'Preview', icon: 'play', title: 'Play it here only. The audience does not see it.', onClick: () => playCelebration(s) });
      const replay = ui.button({ label: 'Replay on air', title: 'Plays the celebration on the live output', onClick: () => Studio.run('show.celebrate') });
      const row = actions([prev, replay]);
      s.sect.body.append(row);
      bind(s, row, (c, st) => {
        prev.setDisabled(CEL(st).style === 'none' ? 'The style is None.' : false);
        const cs = Studio.commandState('show.celebrate');
        replay.setDisabled(cs.enabled ? (CEL(st).style === 'none' ? 'The style is None.' : false) : cs.reason || 'Not available');
      });
      s.cleanups.push(stopCelebration);
    }
  };
  function drawCelebrationBase(cv, st, pid) {
    const k = dpr(), W = 288, H = 162;
    cv.width = W * k; cv.height = H * k; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    if (!pid) return;
    const r = C.contain({ x: 14, y: 12, w: W - 28, h: H - 24 }, M.docAspect(st, pid)), rr = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
    Studio.pageAssets(pid, true).then(assets => {
      if (!cv.isConnected) return;
      c.setTransform(k, 0, 0, k, 0, 0);
      c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      C.renderSigned(c, st, pid, rr, assets, {});
    });
  }
  function playCelebration(s) {
    stopCelebration();
    const st = stNow(), cel = st.settings.celebration || {}, fx = s.els.celFx;
    if (!fx || cel.style === 'none') return;
    const k = dpr();
    fx.width = 288 * k; fx.height = 162 * k; fx.style.width = '288px'; fx.style.height = '162px';
    celebration = SS.celebrate(fx, { style: cel.style || 'fireworks', duration: (cel.seconds || 6) * 1000, onEnd: () => { celebration = null; } });
  }
  function stopCelebration() { if (celebration) { try { celebration.stop(); } catch (e) { /* ended */ } celebration = null; } }

  /* ================================================================ Show › Output */
  const outputSpec = {
    id: 'output', tab: 'show', order: 40, title: 'Output', key: 'in.output',
    ident: () => 'out',
    head(s, state) { const o = state.settings.output; s.sect.setCount(o.w + ' × ' + o.h); },
    build(s, state) {
      const O = st => st.settings.output;
      const setO = (label, patch) => put(s, label, [OPS.merge(['settings', 'output'], patch)]);
      const tiles = SS.OUTPUT_PRESETS.map(p => {
        const a = p.w / p.h, GW = 16, GH = 12;     // aspect glyph inside 16 x 12 (DESIGN: at most 22 x 14)
        const gw = a >= GW / GH ? GW : Math.max(4, Math.round(GH * a)), gh = a >= GW / GH ? Math.max(3, Math.round(GW / a)) : GH;
        const b = el('button', 'sg-in-screen', { type: 'button', role: 'radio', title: p.label + ' · ' + p.w + ' × ' + p.h + ' · ' + ratio(p.w, p.h), 'data-preset': p.id }, [
          el('span', 'sg-in-screen-glyph', null, el('span', '', { style: { width: gw + 'px', height: gh + 'px' } })),
          el('span', 'sg-in-screen-text', null, [el('span', 'sg-in-screen-name', { text: SCREEN_SHORT[p.id] || p.label }), el('span', 'sg-in-screen-px', { text: p.w + ' × ' + p.h })])]);
        b.addEventListener('click', () => { if (!b.disabled) setO('Set output: ' + p.label, { preset: p.id, w: p.w, h: p.h }); });
        return b;
      });
      const grid = el('div', 'sg-in-screens', { role: 'radiogroup', 'aria-label': 'Screen resolution' }, tiles);
      grid.setDisabled = r => tiles.forEach(t => ui.setDisabled(t, r));
      bind(s, grid, (c, st) => { const o = O(st); tiles.forEach(t => { const p = SS.OUTPUT_PRESETS.find(x => x.id === t.dataset.preset), on = p.w === o.w && p.h === o.h; t.setAttribute('aria-checked', String(on)); t.tabIndex = on ? 0 : -1; }); });
      grid.addEventListener('keydown', e => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const i = tiles.indexOf(document.activeElement), d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -3 : 3;
        const n = tiles[clamp((i < 0 ? 0 : i) + d, 0, tiles.length - 1)]; n.focus(); n.click();
      });
      s.sect.body.append(el('div', 'sg-in-block', null, grid));
      const lim = SS.OUTPUT_LIMITS;
      const hint = el('div', 'sg-row-hint sg-in-hint is-warn', { hidden: true });
      let hintTimer = 0;
      const limited = (v) => {
        const c = clamp(Math.round(v), lim.min, lim.max);
        if (c !== Math.round(v)) { hint.textContent = c === lim.max ? 'Limited to ' + lim.max + ' px.' : 'At least ' + lim.min + ' px.'; hint.hidden = false; clearTimeout(hintTimer); hintTimer = setTimeout(() => { hint.hidden = true; }, 4000); }
        return c;
      };
      s.cleanups.push(() => clearTimeout(hintTimer));
      const ow = num({ unit: 'px', decimals: 0, step: 1, ariaLabel: 'Output width', onCommit: v => { const w = limited(v), o = O(stNow()); setO('Set output to ' + w + ' × ' + o.h, { preset: 'custom', w }); } });
      const oh = num({ unit: 'px', decimals: 0, step: 1, ariaLabel: 'Output height', onCommit: v => { const h = limited(v), o = O(stNow()); setO('Set output to ' + o.w + ' × ' + h, { preset: 'custom', h }); } });
      const custom = pair(axis('W', ow, 'Output width'), axis('H', oh, 'Output height'));
      bind(s, custom, (c, st) => { ow.setValue(O(st).w); oh.setValue(O(st).h); });
      addRow(s, 'Custom', custom, { title: 'Any size from ' + lim.min + ' to ' + lim.max + ' px' });
      s.sect.body.append(hint);
      const asp = el('span', 'sg-in-readout');
      bind(s, asp, (c, st) => { const o = O(st); c.textContent = ratio(o.w, o.h) + ' · ' + units.megapixels(o.w, o.h); });
      addRow(s, 'Aspect', asp);
      const place = el('canvas', 'sg-in-place', { 'data-preserve-typography': '', role: 'img' });
      const cap = el('div', 'sg-in-place-cap');
      s.sect.body.append(el('div', 'sg-in-block', null, [el('div', 'sg-in-place-well', null, place), cap]));
      bind(s, place, (c, st) => drawPlacement(place, cap, st));
      s.els.place = place; s.els.cap = cap;
      const openOut = ui.button({ label: 'Open output window', icon: 'window', small: true, title: 'A full-screen output window. Fallback when SHOWAVE sources are not used.', onClick: () => Studio.run('show.output') });
      const obs = ui.button({ label: 'Copy OBS URL', icon: 'link', small: true, title: 'Copy the output URL to add as a browser source in OBS', onClick: () => Studio.run('show.outputUrl') });
      const outRow = actions([openOut, obs]);
      outRow.setDisabled = r => { openOut.setDisabled(r); obs.setDisabled(r); };
      s.sect.body.append(bind(s, outRow, () => {}, { live: true }));
      const half = side => (Studio.outputUrl(true) + '&half=' + side + (side === 'right' ? '&audio=off' : ''));
      const left = ui.button({ label: 'Left half', small: true, title: 'Open the left half of the output for one display of an LED wall driven as two displays', onClick: () => openWin(half('left'), 'showave-signing-output-left-' + ctx.project.id + '-' + ctx.channel, 'popup,width=960,height=540', 'output') });
      const right = ui.button({ label: 'Right half', small: true, title: 'Open the right half (silent, so the audio plays once)', onClick: () => openWin(half('right'), 'showave-signing-output-right-' + ctx.project.id + '-' + ctx.channel, 'popup,width=960,height=540', 'output') });
      const copyHalves = ui.button({ icon: 'link', sq: true, small: true, label: 'Copy both half URLs', onClick: () => ui.copy(half('left') + '\n' + half('right'), 'Both half URLs copied') });
      const halves = el('span', 'sg-in-inline', null, [left, right, copyHalves]);
      halves.setDisabled = r => [left, right, copyHalves].forEach(b => b.setDisabled(r));
      addRow(s, 'LED halves', bind(s, halves, () => {}, { live: true }), { title: 'An LED wall driven as two displays: each half in its own window' });
    }
  };
  function drawPlacement(cv, cap, st) {
    const wrapW = Math.max(200, Math.min(304, (cv.parentElement && cv.parentElement.clientWidth) || 304)), W = wrapW, H = 140, k = dpr();
    cv.width = Math.round(W * k); cv.height = H * k; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = cssVar('--content-black', '#000'); c.fillRect(0, 0, W, H);
    let sc = sceneOf(st);
    if (!sc || (sc.type !== 'signing' && sc.type !== 'showcase')) sc = st.scenes.find(x => x.type === 'signing') || { type: 'signing', page: currentPageId(st), look: { fit: 'contain', safe: 0.04 } };
    const g = C.sceneGeometry(st, sc), s = Math.min((W - 16) / g.w, (H - 16) / g.h), ox = Math.round((W - g.w * s) / 2), oy = Math.round((H - g.h * s) / 2);
    const R = r => ({ x: Math.round(ox + r.x * s), y: Math.round(oy + r.y * s), w: Math.round(r.w * s), h: Math.round(r.h * s) });
    const n500 = cssVar('--n500', '#A2A3A5'), n600 = cssVar('--n600', '#909192'), n700 = cssVar('--n700', '#424344');
    if (g.side) {
      const r = R(g.side);
      c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip();
      c.strokeStyle = n700; c.lineWidth = 1;
      for (let x = r.x - r.h; x < r.x + r.w; x += 6) { c.beginPath(); c.moveTo(x, r.y + r.h); c.lineTo(x + r.h, r.y); c.stroke(); }
      c.restore();
    }
    const look = sc.look || {}, inset = clamp(+look.safe || 0, 0, 0.2), a = g.area;
    const pr = R(g.page), page = M.page(st, sc.page) || M.page(st, currentPageId(st));
    c.save(); c.beginPath(); c.rect(R(a).x, R(a).y, R(a).w, R(a).h); c.clip();
    c.fillStyle = (page && page.bg) || '#FFFFFF'; c.fillRect(pr.x, pr.y, pr.w, pr.h);
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.strokeRect(pr.x + 0.5, pr.y + 0.5, pr.w - 1, pr.h - 1);
    c.restore();
    // The safe area goes on top, so it reads over a page that covers it (paper keeps its own colour underneath).
    if (inset > 0 && sc.type === 'signing') {
      const r = R({ x: a.x + a.w * inset, y: a.y + a.h * inset, w: a.w * (1 - 2 * inset), h: a.h * (1 - 2 * inset) });
      c.setLineDash([3, 3]); c.lineWidth = 1;
      c.strokeStyle = 'rgba(0,0,0,.45)'; c.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 1, r.h - 1);
      c.strokeStyle = n600; c.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1); c.setLineDash([]);
    }
    const out = R({ x: 0, y: 0, w: g.w, h: g.h });
    c.strokeStyle = n500; c.lineWidth = 1; c.strokeRect(out.x + 0.5, out.y + 0.5, out.w - 1, out.h - 1);
    const pw = Math.round(g.page.w), ph = Math.round(g.page.h);
    cap.textContent = (sc.id ? ui.sceneLabel(st, sc) + ': page' : 'Page') + ' at ' + pw + ' × ' + ph + ' px' + (g.side ? ' · side panel ' + Math.round(g.side.w) + ' px' : '');
    cv.setAttribute('aria-label', 'Placement on the ' + g.w + ' × ' + g.h + ' output. ' + cap.textContent);
  }

  /* ================================================================ Show › On screens through SHOWAVE */
  const showaveSpec = {
    id: 'showave', tab: 'show', order: 50, title: 'On screens through SHOWAVE', key: 'in.showave',
    ident: () => 'showave',
    build(s, state) {
      const title = el('strong', 'sg-in-card-title', { text: 'Recommended for audiences' });
      const step = (n, children) => el('li', '', null, [el('span', 'sg-in-step', { text: String(n), 'aria-hidden': 'true' }), el('span', '', null, children)]);
      const projName = el('b', ''), chName = el('b', '');
      const steps = el('ol', 'sg-in-steps', null, [
        step(1, ['In Show Grid (a cue) or Broadcast (a scene), choose ', el('b', '', { text: 'Add source › Graphics › Sign · live autograph' }), '.']),
        step(2, ['Set Signing project to ', projName, ', Channel to ', chName, ' and Show to ', el('b', '', { text: 'Follow the live scene' }), '.']),
        step(3, ['Map outputs, projectors, streams and recordings then come from SHOWAVE.'])]);
      const h = workspaceHost();
      const copy = ui.button({ label: 'Copy source settings', icon: 'link', small: true, onClick: () => Studio.run('show.sourceSettings') });
      const openB = ui.button({ label: 'Open Broadcast', small: true, disabled: h ? false : 'Available in the SHOWAVE app.', onClick: () => { try { Promise.resolve(workspaceHost().activate('broadcast')).catch(e => ui.toast('Broadcast could not open: ' + e.message, { kind: 'error' })); } catch (e) { ui.toast('Broadcast could not open: ' + e.message, { kind: 'error' }); } } });
      const openS = ui.button({ label: 'Open Show', small: true, disabled: h ? false : 'Available in the SHOWAVE app.', onClick: () => { try { Promise.resolve(workspaceHost().activate('show')).catch(e => ui.toast('Show could not open: ' + e.message, { kind: 'error' })); } catch (e) { ui.toast('Show could not open: ' + e.message, { kind: 'error' }); } } });
      const card = el('div', 'sg-in-card', null, [title, steps, el('div', 'sg-in-card-btns', null, [copy, openB, openS])]);
      s.sect.body.append(el('div', 'sg-in-block', null, card));
      bind(s, card, (c, st) => { projName.textContent = st.event.title || ctx.project.id; chName.textContent = ctx.channel === 'rehearsal' ? 'Rehearsal' : 'Live event'; });
      const fallback = el('button', 'sg-in-link', { type: 'button', text: 'Standalone output window (fallback)', title: 'Opens signing-output.html for this project and channel' });
      fallback.addEventListener('click', () => Studio.run('show.output'));
      const obs = el('button', 'sg-in-link', { type: 'button', text: 'Copy URL for OBS', title: 'signing-output.html?project=…&channel=…' });
      obs.addEventListener('click', () => Studio.run('show.outputUrl'));
      s.sect.body.append(el('div', 'sg-in-links', null, [fallback, el('span', 'sg-in-dot', { text: '·', 'aria-hidden': 'true' }), obs]));
    }
  };

  /* ================================================================ Show › Devices */
  function lanInfo() { return remote.info && remote.info.lan || null; }
  function pairingUrls() {
    const info = remote.info, lan = lanInfo(), p = ctx.project;
    if (!info || !lan || !lan.enabled || !p) return [];
    const q = new URLSearchParams({ mode: 'tablet', project: p.id });
    if (ctx.channel === 'rehearsal') q.set('channel', 'rehearsal');
    if (info.deviceKey) q.set('key', info.deviceKey);
    return (lan.urls || []).map(u => u.replace(/\/?$/, '/') + 'signing-guest.html?' + q.toString());
  }
  let pairPick = 0;
  const devicesSpec = {
    id: 'devices', tab: 'show', order: 60, title: 'Devices', key: 'in.devices',
    ident: () => 'dev:' + (lanInfo() && lanInfo().enabled ? 'on' : 'off') + ':' + (remote.info ? 1 : 0) + ':' + pairingUrls().join('|'),
    head(s, state) { const n = Studio.devices().length; s.sect.setCount(n ? plural(n, 'connected', 'connected') : ''); },
    onToggle: (s, open) => { if (open) { load('info'); load('pin'); } },
    build(s, state) {
      const guest = ui.button({ label: 'Open guest screen', icon: 'screen', small: true, title: 'The guest signing screen for this project and channel, on this PC or a touch monitor', onClick: () => Studio.run('show.guest') });
      addRow(s, 'This PC', bind(s, guest, () => {}, { free: true }));
      const lanBusy = { v: false };
      const lan = ui.toggle({ label: 'Tablets on this network', onChange: v => setLan(s, v, lan, lanBusy) });
      addRow(s, 'Tablets', bind(s, lan, (c, st) => c.setValue(!!(lanInfo() && lanInfo().enabled)), { live: true, disabled: () => !remote.info ? (remote.errors.info ? 'The network status is not available: ' + remote.errors.info : 'Checking the network listener…') : lanBusy.v ? 'Working…' : (online() ? false : OFFLINE) }));
      const lanOn = !!(lanInfo() && lanInfo().enabled);
      if (lanOn) {
        const urls = pairingUrls();
        if (!urls.length) s.sect.body.append(el('div', 'sg-in-pad', null, ui.note('The network listener is on, but this computer has no network address. Connect it to the event network.', 'warn')));
        else {
          pairPick = clamp(pairPick, 0, urls.length - 1);
          const qrBox = el('div', 'sg-in-qr-box');
          const urlText = el('div', 'sg-in-url', { tabindex: '0', title: 'Scan the code with the tablet camera, or type this address in its browser' });
          const copy = ui.button({ label: 'Copy', icon: 'link', small: true, onClick: () => ui.copy(pairingUrls()[pairPick] || '', 'Pairing link copied') });
          const addr = urls.length > 1 ? ui.select({ options: lanInfo().urls.map((u, i) => [String(i), u.replace(/^https?:\/\//, '').replace(/\/$/, '')]), value: String(pairPick), ariaLabel: 'Network address', onChange: v => { pairPick = +v; paintPair(); } }) : null;
          const paintPair = () => { const u = pairingUrls()[pairPick] || ''; qrBox.replaceChildren(qrPlate(u, 120, 'Pairing code for a signing tablet')); urlText.textContent = u; };
          paintPair();
          s.sect.body.append(el('div', 'sg-in-pair-block', null, [qrBox, el('div', 'sg-in-pair-side', null, [
            el('div', 'sg-in-pair-title', { text: 'Pair a tablet' }),
            el('div', 'sg-in-pair-help', { text: 'Scan with the tablet camera on the same network. The tablet stays paired until you disconnect all devices.' }),
            addr, urlText, copy])]));
        }
      } else {
        s.sect.body.append(el('div', 'sg-row-hint sg-in-hint', { text: 'Turn this on to pair tablets on the same network. Guests sign on the tablet; you control everything here.' }));
      }
      const pinText = el('span', 'sg-in-readout');
      const pinBtn = ui.button({ label: 'Set PIN…', small: true, onClick: () => pinDialog(false) });
      const pinClear = ui.button({ label: 'Remove…', small: true, onClick: () => pinDialog(true) });
      const pinRow = el('span', 'sg-in-inline', null, [pinText, pinBtn, pinClear]);
      pinRow.setDisabled = r => { pinBtn.setDisabled(r); pinClear.setDisabled(r); };
      bind(s, pinRow, (c, st) => {
        const p = remote.pin;
        pinText.textContent = !p ? (remote.errors.pin ? '—' : 'Checking…') : p.set ? 'Set' : 'Not set';
        pinBtn.setLabel(p && p.set ? 'Change…' : 'Set PIN…');
        pinClear.hidden = !(p && p.set);
      }, { live: true, disabled: () => online() ? (remote.pin ? false : 'Checking the PIN…') : OFFLINE });
      addRow(s, 'Staff PIN', pinRow, { title: 'Staff enter it to close the guest screen. ' + (ctx.channel === 'rehearsal' ? 'In Rehearsal the screen also closes without a PIN when none is set.' : '') });
      const listBox = el('div', 'sg-in-devlist', { role: 'list', 'aria-label': 'Connected guest screens' });
      s.sect.body.append(el('div', 'sg-in-sub', { text: 'Connected' }), listBox);
      bind(s, listBox, (c, st) => paintDevices(c, st));
      const disc = ui.button({ label: 'Disconnect all devices…', danger: true, small: true, onClick: () => disconnectAll(s) });
      s.sect.body.append(bind(s, actions([disc]), () => {}, { live: true, disabled: () => !remote.info ? 'Checking the network listener…' : (online() ? false : OFFLINE) }));
      s.sect.body.lastElementChild.setDisabled = r => disc.setDisabled(r);
    }
  };
  function paintDevices(box, st) {
    const devs = Studio.devices();
    if (!devs.length) { box.replaceChildren(el('div', 'sg-in-devnone', { text: 'No guest screens connected.' })); return; }
    box.replaceChildren(...devs.map(d => {
      const who = d.signing && st.session && st.signers[st.session.signerId] ? M.displayName(st, st.signers[st.session.signerId]) : '';
      return el('div', 'sg-in-dev', { role: 'listitem', title: d.title }, [
        ui.icon(d.role === 'tablet' ? 'phone' : 'screen'),
        el('span', 'sg-in-dev-name', { text: d.name }),
        el('span', 'sg-in-dev-role', { text: d.label && d.label !== d.name ? d.label : (d.role === 'tablet' ? 'Tablet' : 'This PC') }),
        d.signing ? el('span', 'win-chip sg-chip on sg-in-dev-chip', { text: 'Signing now', title: who ? who + ' is signing' : 'Signing now' }) : null,
        el('span', 'sg-in-dev-dot' + (d.signing ? ' is-signing' : ''), { 'aria-label': 'Connected', role: 'img' })]);
    }));
  }
  function setLan(s, enabled, toggle, busy) {
    busy.v = true; refresh(s);
    SS.postJSON('lan', null, { enabled: !!enabled }).then(m => {
      remote.info = Object.assign({}, remote.info || {}, { lan: m.lan });
      ui.toast(enabled ? 'Tablets on this network: on. Scan the pairing code with each tablet.' : 'Tablets on this network: off. Paired tablets disconnect until you turn it on again.');
      load('share', true);
    }, e => {
      toggle.setValue(!enabled);
      ui.toast(enabled ? 'The network listener could not start: ' + e.message : 'The network listener could not stop: ' + e.message, { kind: 'error' });
    }).then(() => { busy.v = false; markDirty('show'); markDirty('deliver'); s.ident = null; refresh(s); });
  }
  function disconnectAll(s) {
    ui.confirm({ title: 'Disconnect all devices?', body: 'Paired tablets and network screens are signed out and must scan the new pairing code. The guest screen on this PC stays connected.', ok: 'Disconnect all', danger: true })
      .then(ok => {
        if (!ok) return;
        const on = !!(lanInfo() && lanInfo().enabled);
        SS.postJSON('lan', null, { enabled: on, rotateKey: true }).then(m => {
          remote.info = Object.assign({}, remote.info || {}, { lan: m.lan });
          load('info', true);
          ui.toast('All network devices were disconnected. Pair them again with the new code.');
        }, e => ui.toast('Devices could not be disconnected: ' + e.message, { kind: 'error' }));
      });
  }
  function pinDialog(clearIt) {
    const isSet = !!(remote.pin && remote.pin.set);
    const field = (label, auto) => { const i = el('input', 'sg-input sg-in-pin', { type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: '8', 'aria-label': label, spellcheck: 'false' }); if (auto) i.setAttribute('autofocus', ''); return i; };
    const cur = isSet ? field('Current PIN', true) : null, next = clearIt ? null : field('New PIN', !isSet), again = clearIt ? null : field('Repeat the new PIN');
    const err = el('div', 'sg-note is-warn', { hidden: true });
    const body = el('div', 'sg-form', null, [
      el('p', 'sg-dlg-text', { text: clearIt ? 'Without a PIN, staff close the guest screen without one.' : 'Staff enter this PIN to close the guest screen. Use 4 to 8 digits.' }),
      cur ? ui.row('Current PIN', cur) : null, next ? ui.row('New PIN', next) : null, again ? ui.row('Repeat', again) : null, err]);
    const fail = t => { err.hidden = false; err.textContent = t; };
    ui.dialog({ title: clearIt ? 'Remove the staff PIN' : isSet ? 'Change the staff PIN' : 'Set a staff PIN', width: 400, body, focus: cur || next, buttons: [
      { label: 'Cancel', value: null },
      { label: clearIt ? 'Remove PIN' : 'Save PIN', primary: !clearIt, danger: clearIt, default: true, run: dlg => {
        const c = cur ? cur.value.trim() : '';
        if (!clearIt) {
          const a = next.value.trim(), b = again.value.trim();
          if (!/^[0-9]{4,8}$/.test(a)) { fail('Use 4 to 8 digits.'); next.focus(); return false; }
          if (a !== b) { fail('The two PINs are different.'); again.focus(); return false; }
        }
        const s = storeNow(); if (!s) return false;
        SS.postJSON('pin', s.params(), clearIt ? { clear: true, current: c } : { pin: next.value.trim(), current: c }).then(() => {
          dlg.close(true);
          ui.toast(clearIt ? 'Staff PIN removed.' : 'Staff PIN saved.');
          load('pin', true);
        }, e => fail(e.message));
        return false;
      } }] });
  }

  /* ================================================================ Show › Show settings */
  const showSettingsSpec = {
    id: 'showSettings', tab: 'show', order: 70, title: 'Show settings', key: 'in.showSettings',
    ident: () => 'prefs',
    head(s) { s.sect.setCount('This operator'); },
    build(s) {
      addRow(s, '', bind(s, ui.toggle({ label: 'Auto-advance PVW after Take', onChange: v => Studio.prefs.set('autoAdvance', !!v) }), c => c.setValue(!!Studio.prefs.get('autoAdvance')), { free: true }));
      addRow(s, '', bind(s, ui.toggle({ label: 'Lock on air', title: 'Design changes to the page and scene on air are refused until you unlock them', onChange: v => Studio.prefs.set('lockOnAir', !!v) }), c => c.setValue(!!Studio.prefs.get('lockOnAir')), { free: true }));
      s.sect.body.append(el('div', 'sg-row-hint sg-in-hint', { text: 'For this operator only. Lock on air starts on in Live and off in Rehearsal.' }));
    }
  };

  /* ================================================================ Deliver › Export (fallback until the export module contributes it) */
  const exportFallbackSpec = {
    id: 'export', tab: 'deliver', order: 10, title: 'Export', key: 'in.export',
    visible: () => ![...contribs.keys()].some(it => it.id === 'export'),
    ident: () => 'exf',
    build(s) {
      s.sect.body.append(el('div', 'sg-in-pad', null, ui.note('Exporting needs the Export panel, which is not loaded in this build. Exports made elsewhere are listed under Share.', 'warn')));
    }
  };

  /* ================================================================ Deliver › Share */
  function shareUrls() { return remote.share && remote.share.urls || []; }
  function isBackupFile(name) { return /\.json$/i.test(name); }
  const shareSpec = {
    id: 'share', tab: 'deliver', order: 20, title: 'Share', key: 'in.share',
    ident: () => 'sh:' + (remote.share ? (remote.share.enabled ? 'on' : 'off') + ':' + shareUrls().length + ':' + remote.share.token : 'none'),
    head(s) { const p = remote.share && remote.share.published || []; s.sect.setCount(remote.share ? (remote.share.enabled ? plural(p.length, 'file') + ' published' : 'Closed') : ''); },
    onToggle: (s, open) => { if (open) { load('share'); load('exports'); load('info'); } },
    build(s, state) {
      if (!remote.share) {
        s.sect.body.append(el('div', 'sg-row-hint sg-in-hint', { text: remote.errors.share ? 'Sharing is not available: ' + remote.errors.share : 'Checking sharing…' }));
        return;
      }
      const sh = remote.share;
      const en = ui.toggle({ label: 'Share with guests', title: 'Guests scan a code to download the published files on their phones', onChange: v => postShare({ enabled: !!v }, v ? 'Sharing is open.' : 'Sharing is closed. Old links stop working until you open it again.') });
      addRow(s, '', bind(s, en, () => en.setValue(!!(remote.share && remote.share.enabled)), { live: true }));
      if (sh.enabled) {
        const urls = shareUrls();
        if (urls.length) {
          const u = urls[0];
          const urlText = el('div', 'sg-in-url', { tabindex: '0', text: u });
          s.sect.body.append(el('div', 'sg-in-pair-block', null, [qrPlate(u, 132, 'Share code for guests'), el('div', 'sg-in-pair-side', null, [
            el('div', 'sg-in-pair-title', { text: 'Guests scan this' }),
            el('div', 'sg-in-pair-help', { text: 'Their phones open a download page with the published files.' }),
            urlText, ui.button({ label: 'Copy', icon: 'link', small: true, onClick: () => ui.copy(u, 'Share link copied') })])]));
          s.sect.body.append(el('div', 'sg-in-pad', null, ui.note('Same network only.', 'info')));
        } else {
          s.sect.body.append(el('div', 'sg-in-pad', null, ui.note('Guests need this computer’s network address. Turn on Tablets on this network in Show › Devices; the share code appears here.', 'info')));
        }
      }
      s.sect.body.append(el('div', 'sg-in-sub', { text: 'Published files' }));
      const list = el('div', 'sg-in-files', { role: 'group', 'aria-label': 'Published files' });
      s.sect.body.append(list);
      bind(s, list, () => paintPublished(list));
      const qr = ui.toggle({ label: 'Show the QR on the audience screen', onChange: v => {
        const u = shareUrls()[0] || '';
        put(s, v ? 'Show the share code on screen' : 'Hide the share code', [settingsOp('showQr', !!v), settingsOp('shareUrl', v ? u : (stNow().settings.shareUrl || ''))]);
      } });
      addRow(s, '', bind(s, qr, (c, st) => c.setValue(!!st.settings.showQr), { live: true, disabled: st => st.settings.showQr ? false : !sh.enabled ? 'Open sharing first.' : !shareUrls().length ? 'Turn on Tablets on this network first: phones need a network address.' : false }));
      const rotate = ui.button({ label: 'New link…', small: true, onClick: () => {
        ui.confirm({ title: 'Make a new link?', body: 'Old QR codes stop working.', ok: 'Make a new link', danger: true }).then(ok => { if (ok) postShare({ rotate: true }, 'New share link made. Old QR codes no longer work.'); });
      } });
      s.sect.body.append(bind(s, actions([rotate]), () => {}, { live: true }));
      s.sect.body.lastElementChild.setDisabled = r => rotate.setDisabled(r);
    }
  };
  function paintPublished(list) {
    const files = (remote.exports && remote.exports.files || []);
    const pub = new Set(remote.share && remote.share.published || []);
    if (!remote.exports) { list.replaceChildren(el('div', 'sg-in-devnone', { text: remote.errors.exports ? 'Exports are not available: ' + remote.errors.exports : 'Checking exports…' })); return; }
    if (!files.length) { list.replaceChildren(el('div', 'sg-in-devnone', { text: 'Nothing exported yet. Export the signed pages first.' })); return; }
    const editable = online() && remote.share && remote.share.enabled;
    const key = JSON.stringify([files.map(f => [f.name, f.bytes, f.time]), [...pub], editable]);
    if (list._key === key) return;
    list._key = key;
    list.replaceChildren(...files.map(f => {
      const backup = isBackupFile(f.name);
      const cb = el('input', '', { type: 'checkbox', 'aria-label': 'Publish ' + f.name });
      cb.checked = pub.has(f.name);
      cb.disabled = backup || !editable;
      const row = el('label', 'sg-in-file' + (backup ? ' is-disabled' : ''), { title: backup ? 'A project backup is never shared with guests.' : !editable ? (online() ? 'Open sharing first.' : OFFLINE) : 'Publish this file on the guests’ download page' },
        [cb, el('span', 'sg-in-file-name', { text: f.name, title: f.name }), el('span', 'sg-in-file-meta', { text: U.bytes(f.bytes) + (f.time ? ' · ' + U.time(f.time).slice(0, 5) : '') })]);
      cb.addEventListener('change', () => {
        const next = new Set(remote.share.published || []);
        if (cb.checked) next.add(f.name); else next.delete(f.name);
        postShare({ published: [...next].filter(n => !isBackupFile(n)) }, cb.checked ? 'Published ' + f.name + '.' : 'Unpublished ' + f.name + '.');
      });
      return row;
    }));
  }
  function postShare(body, okText) {
    const s = storeNow(); if (!s) return;
    if (!online()) { ui.toast(OFFLINE, { kind: 'warn' }); return; }
    SS.postJSON('share', s.params(), body).then(m => {
      remote.share = m;
      ctx.emit('exports', { published: m.published || [], source: 'inspector' });
      if (okText) ui.toast(okText);
      const st = stNow();
      if (body.rotate && st && st.settings.showQr) ctx.commit('Update the share code on screen', [settingsOp('shareUrl', (m.urls || [])[0] || '')], { live: true, undo: false, quiet: true });
      if (body.enabled === false && st && st.settings.showQr) ctx.commit('Hide the share code', [settingsOp('showQr', false)], { live: true, undo: false, quiet: true });
      markDirty('deliver'); renderSoon();
    }, e => { ui.toast('Sharing could not change: ' + e.message, { kind: 'error' }); markDirty('deliver'); renderSoon(); });
  }

  /* ================================================================ Deliver › Record */
  const ROW_H = 22, HIST_ROWS = 8;
  const recordSpec = {
    id: 'record', tab: 'deliver', order: 30, title: 'Record', key: 'in.record',
    ident: () => 'rec:' + ctx.channel,
    head(s, state) { s.sect.setCount('rev ' + Studio.rev); },
    onToggle: (s, open) => { if (open) load('history'); },
    build(s, state) {
      const saved = el('div', 'sg-in-saved');
      bind(s, saved, (c, st) => { c.replaceChildren('Saved · ', el('span', 'v', { text: 'rev ' + Studio.rev }), st.updatedAt ? ' · ' + U.time(st.updatedAt) : ''); });
      s.sect.body.append(saved);
      const backup = ui.button({ label: 'Back up now', icon: 'save', small: true, title: 'Save a copy of the record in the project’s backups folder', onClick: () => { Studio.backup(); setTimeout(() => load('history', true), 600); } });
      const dl = ui.button({ label: 'Download backup', icon: 'export', small: true, title: 'Save a copy of the record as a file you can keep', onClick: () => downloadBackup() });
      const restore = ui.button({ label: 'Restore from file…', icon: 'import', small: true, onClick: () => restoreFromFile() });
      const row1 = actions([backup, dl, restore]);
      row1.classList.add('sg-in-actions-left');
      row1.setDisabled = r => [backup, dl, restore].forEach(b => b.setDisabled(r));
      s.sect.body.append(bind(s, row1, () => {}, { live: true }));
      s.sect.body.append(el('div', 'sg-in-sub', null, [el('span', '', { text: 'Previous states' }), el('button', 'sg-in-link sg-in-sub-act', { type: 'button', text: 'Refresh', on: { click: () => load('history', true) } })]));
      const hist = historyList(s);
      s.sect.body.append(hist.el);
      bind(s, hist.el, () => hist.paint());
      const reh = ui.button({ label: ctx.channel === 'rehearsal' ? 'Copy the live design into rehearsal…' : 'Reset rehearsal from live…', small: true, onClick: () => Studio.rehearsalFromLive(false).then(ok => { if (ok) load('history', true); }) });
      const dup = ui.button({ label: 'Duplicate project…', small: true, onClick: () => Studio.duplicateProject() });
      const arch = ui.button({ label: 'Archive project…', small: true, onClick: () => Studio.archiveProject() });
      const row2 = actions([reh, dup, arch]);
      row2.classList.add('sg-in-actions-left');
      row2.setDisabled = r => [reh, dup, arch].forEach(b => b.setDisabled(r));
      s.sect.body.append(bind(s, row2, () => {}, { live: true }));
      const clearAll = ui.button({ label: 'Clear all signatures…', danger: true, small: true, onClick: () => clearAllSignatures() });
      const row3 = actions([clearAll]);
      row3.classList.add('sg-in-actions-left', 'sg-in-danger-row');
      s.sect.body.append(bind(s, row3, () => {}, { live: true, disabled: st => M.signedCount(st) ? false : 'Nobody has signed yet.' }));
      row3.setDisabled = r => clearAll.setDisabled(r);
    }
  };
  function historyList(s) {
    const wrap = el('div', 'sg-in-hist', { role: 'list', 'aria-label': 'Previous states' });
    const spacer = el('div', 'sg-in-hist-space');
    wrap.append(spacer);
    let items = [], rendered = '';
    const draw = () => {
      const top = wrap.scrollTop, first = Math.max(0, Math.floor(top / ROW_H) - 4), last = Math.min(items.length, Math.ceil((top + wrap.clientHeight) / ROW_H) + 4);
      const key = first + ':' + last + ':' + items.length + ':' + (items[0] && items[0].file);
      if (key === rendered) return;
      rendered = key;
      spacer.replaceChildren();
      for (let i = first; i < last; i++) {
        const it = items[i];
        const prev = ui.button({ label: 'Preview', small: true, onClick: () => previewHistory(it) });
        const rest = ui.button({ label: 'Restore…', small: true, onClick: () => restoreHistory(it) });
        if (!online()) { prev.setDisabled(OFFLINE); rest.setDisabled(OFFLINE); }
        const row = el('div', 'sg-in-hist-row', { role: 'listitem', style: { top: i * ROW_H + 'px' }, title: it.label + ' · rev ' + it.rev + ' · ' + U.bytes(it.bytes) }, [
          el('span', 'sg-in-hist-time', { text: U.time(it.time) }), el('span', 'sg-in-hist-rev', { text: 'r' + it.rev }),
          el('span', 'sg-in-hist-label', { text: it.label || 'Saved' }), el('span', 'sg-in-hist-acts', null, [prev, rest])]);
        spacer.append(row);
      }
    };
    wrap.addEventListener('scroll', draw, { passive: true });
    return { el: wrap, paint() {
      const h = remote.history;
      items = h && h.items || [];
      if (!h) { spacer.style.height = ''; wrap.style.height = ''; spacer.replaceChildren(el('div', 'sg-in-devnone', { text: remote.errors.history ? 'History is not available: ' + remote.errors.history : 'Loading history…' })); rendered = ''; return; }
      if (!items.length) { spacer.style.height = ''; wrap.style.height = ''; spacer.replaceChildren(el('div', 'sg-in-devnone', { text: 'No previous states yet. Backups, restores and destructive changes save one here.' })); rendered = ''; return; }
      wrap.style.height = Math.min(items.length, HIST_ROWS) * ROW_H + 2 + 'px';
      spacer.style.height = items.length * ROW_H + 'px';
      rendered = ''; draw();
    } };
  }
  function previewHistory(it) {
    const s = storeNow(); if (!s) return;
    SS.getJSON('history-item', s.params({ file: it.file })).then(m => {
      const st = M.migrate(U.clone(m.state)), fake = { state: st, project: s.project };
      const cv = el('canvas', '', { 'data-preserve-typography': '' });
      const pages = st.content.pages;
      let idx = 0;
      const pageLab = el('span', 'sg-in-hprev-page');
      const draw = () => {
        const p = pages[idx]; if (!p) return;
        const k = dpr(), W = 300, H = 212;
        cv.width = W * k; cv.height = H * k; cv.style.width = W + 'px'; cv.style.height = H + 'px';
        const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, W, H);
        const r = C.contain({ x: 8, y: 8, w: W - 16, h: H - 16 }, M.docAspect(st, p.id)), rr = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
        SS.pageAssets(fake, p.id, true).then(assets => { c.clearRect(0, 0, W, H); C.renderSigned(c, st, p.id, rr, assets, {}); });
        pageLab.textContent = 'Page ' + (idx + 1) + ' of ' + pages.length + ' · ' + (p.name || 'Page');
      };
      const prevB = ui.button({ icon: 'previous', sq: true, label: 'Previous page', onClick: () => { if (idx > 0) { idx--; draw(); } } });
      const nextB = ui.button({ icon: 'next', sq: true, label: 'Next page', onClick: () => { if (idx < pages.length - 1) { idx++; draw(); } } });
      const facts = [['Saved', U.time(it.time) + ' · rev ' + (m.rev != null ? m.rev : it.rev)], ['Reason', m.label || it.label || '—'], ['Project', st.event.title || '—'],
        ['Signed', M.signedCount(st) + ' of ' + M.list(st).length], ['Pages', String(pages.length)], ['Scenes', String(st.scenes.length)], ['Document', units.dims(st.doc.w, st.doc.h, 'mm', true) + ' · ' + st.doc.dpi + ' dpi']];
      const body = el('div', 'sg-in-hprev', null, [
        el('div', 'sg-in-hprev-left', null, [el('span', 'sg-thumb sg-in-hprev-well', null, cv), el('div', 'sg-in-hprev-nav', null, [prevB, pageLab, nextB])]),
        el('dl', 'sg-in-hprev-facts', null, facts.map(f => [el('dt', '', { text: f[0] }), el('dd', '', { text: f[1] })]).flat())]);
      draw();
      ui.dialog({ title: 'Previous state · rev ' + (m.rev != null ? m.rev : it.rev), width: 560, body, hint: 'A preview only. Nothing changes until you restore.', buttons: [
        { label: 'Close', value: null, default: true }, { label: 'Restore…', primary: true, run: d => { d.close(null); restoreHistory(it, m); return false; } }] });
    }, e => ui.toast('That saved state could not be read: ' + e.message, { kind: 'error' }));
  }
  function restoreHistory(it, loaded) {
    const s = storeNow(); if (!s) return;
    const go = m => {
      const rev = m.rev != null ? m.rev : it.rev;
      if (restoreLocked()) return;
      const note = restorePlan(m.state).note;
      ui.confirm({ title: 'Restore rev ' + rev + ' from ' + U.time(it.time).slice(0, 5) + '?', body: 'The current record is saved to History first.' + (note ? ' ' + note : ''), ok: 'Restore', danger: true }).then(ok => {
        if (!ok) return;
        postRestore(m.state, 'Restored rev ' + rev);
      });
    };
    if (loaded) go(loaded);
    else SS.getJSON('history-item', s.params({ file: it.file })).then(go, e => ui.toast('That saved state could not be read: ' + e.message, { kind: 'error' }));
  }
  /* A restore replaces the design, never what is on air: the scene on air, its cue and any celebration stay as they are
     (the service keeps only session and handover), so the audience output changes only with a Take. A backup without
     the scene on air sends the output to standby, and the confirm says so. -> {state, note} */
  function restorePlan(state) {
    const cur = stNow(), out = U.clone(state || {});
    if (!cur) return { state: out, note: null };
    out.settings = Object.assign({}, out.settings || {});
    const sid = cur.settings.scene || null, has = sid && Array.isArray(out.scenes) && out.scenes.some(x => x && x.id === sid);
    out.settings.scene = has ? sid : null;
    out.cue = has ? U.clone(cur.cue || null) : null;
    out.celebration = U.clone(cur.celebration || null);
    return { state: out, note: sid && !has ? 'The scene on air is not in this backup. The output will go to standby.' : null };
  }
  /* While the on-air page or scene is locked a restore is refused like any other design change (with Unlock). */
  function restoreLocked() {
    const why = Studio.lockReason([OPS.set([], {})]);
    if (!why) return false;
    ui.toast(why, { kind: 'warn', action: { label: 'Unlock', run: () => Studio.setLocked(Studio.onAirPage(), false) } });
    return true;
  }
  function postRestore(state, label) {
    const s = storeNow(); if (!s) return Promise.resolve(false);
    if (!online()) { ui.toast(OFFLINE, { kind: 'warn' }); return Promise.resolve(false); }
    if (restoreLocked()) return Promise.resolve(false);
    state = restorePlan(state).state;
    return SS.postJSON('restore', s.params(), { state, label }).then(m => {
      ui.toast(label + '. The previous record is in History.');
      Studio.announce(label);
      setTimeout(() => load('history', true), 300);
      return true;
    }, e => { ui.toast('Restore failed: ' + e.message, { kind: 'error' }); return false; });
  }
  function downloadBackup() {
    const s = storeNow(), st = stNow(); if (!s || !st) return;
    const stamp = U.stamp().replace(/[^0-9_]/g, '').replace('_', '-');
    const name = U.slug(st.event.title || s.project) + '_' + s.channel + '_backup_' + stamp + '_r' + s.rev + '.json';
    const blob = new Blob([JSON.stringify({ rev: s.rev, savedAt: Date.now(), project: s.project, channel: s.channel, state: st })], { type: 'application/json' });
    SS.postBlob('export', s.params({ name }), blob).then(m => {
      const url = m.url || SS.apiUrl('export-file/' + encodeURIComponent(s.project) + '/' + s.channel + '/' + encodeURIComponent(m.name));
      // The export module's download (a hidden same-origin iframe on the attachment URL) never navigates the
      // workspace away, and SHOWAVE's session policy cancels a[download]. Fall back to the anchor without it.
      if (SS.Export && typeof SS.Export.download === 'function') SS.Export.download({ name: m.name, url });
      else {
        const a = document.createElement('a');
        a.href = url; a.rel = 'noopener'; a.hidden = true;
        document.body.append(a); a.click(); a.remove();
      }
      ui.toast('Backup saved as ' + m.name + ' with this project’s exports.');
      load('exports', true);
      ctx.emit('exports', { files: [{ name: m.name, url: m.url, bytes: m.bytes }], source: 'inspector' });
    }, e => ui.toast('The backup could not be saved: ' + e.message, { kind: 'error' }));
  }
  function restoreFromFile() {
    const input = el('input', '', { type: 'file', accept: '.json,application/json', style: { position: 'fixed', left: '-9999px' } });
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) return;
      f.text().then(txt => {
        let data = null;
        try { data = JSON.parse(txt); } catch (e) { ui.toast(f.name + ' is not a SHOWAVE Sign backup (it is not JSON).', { kind: 'error' }); return; }
        const state = data && data.state && typeof data.state === 'object' ? data.state : data;
        if (!state || typeof state !== 'object' || !(state.event || state.signers || state.content)) { ui.toast(f.name + ' is not a SHOWAVE Sign backup.', { kind: 'error' }); return; }
        const mg = M.migrate(U.clone(state));
        const other = data.project && ctx.project && data.project !== ctx.project.id;
        if (restoreLocked()) return;
        const note = restorePlan(state).note;
        const lines = [(mg.event.title || 'Untitled project') + ' · ' + M.signedCount(mg) + ' of ' + M.list(mg).length + ' signed · ' + plural(mg.content.pages.length, 'page') + (data.rev != null ? ' · rev ' + data.rev : '') + (data.savedAt ? ' · saved ' + new Date(data.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + ' ' + U.time(data.savedAt) : '') + '.',
          'It replaces the ' + (ctx.channel === 'rehearsal' ? 'Rehearsal' : 'Live') + ' record. The current record is saved to History first.' + (other ? ' This backup comes from another project (' + data.project + ').' : '')];
        if (note) lines.push(note);
        ui.confirm({ title: 'Restore ' + f.name + '?', body: el('div', '', null, lines.map(t => el('p', 'sg-dlg-text', { text: t }))), ok: 'Restore', danger: true }).then(ok => {
          if (ok) postRestore(state, 'Restored from ' + f.name.replace(/[^A-Za-z0-9 ._()-]/g, '').slice(0, 80));
        });
      }, e => ui.toast(f.name + ' could not be read: ' + e.message, { kind: 'error' }));
    }, { once: true });
    document.body.append(input);
    input.click();
  }
  function clearAllSignatures() {
    const st = stNow(); if (!st) return;
    const n = M.signedCount(st);
    const input = el('input', 'sg-input', { type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Type CLEAR to confirm', placeholder: 'CLEAR' });
    const body = el('div', 'sg-form', null, [
      el('p', 'sg-dlg-text', { text: plural(n, 'signature') + ' leave every page, screen and export in the ' + (ctx.channel === 'rehearsal' ? 'Rehearsal' : 'Live') + ' record. A copy stays in Record › History.' }),
      ui.row('Type CLEAR', input)]);
    const dlg = ui.dialog({ title: 'Clear all signatures?', width: 420, body, buttons: [
      { label: 'Cancel', value: null, default: true },
      { label: 'Clear all signatures', danger: true, run: d => {
        if (input.value.trim() !== 'CLEAR') { ui.shake(input); input.focus(); return false; }
        const st2 = stNow(), ops = M.list(st2).filter(x => x.signature).map(x => OPS.set(['signers', x.id, 'signature'], null));
        if (st2.session) ops.push(OPS.set(['session'], null));
        ctx.commit('Clear all signatures', ops, { snapshotBefore: true, live: true, undo: false }).then(r => { if (r.ok) { unlockedSigned.clear(); ui.toast('All signatures cleared. A copy is in History.'); load('history', true); } });
        d.close(true); return false;
      } }], focus: input });
    const btn = dlg.button('Clear all signatures');
    const paint = () => btn.setDisabled(input.value.trim() === 'CLEAR' ? false : 'Type CLEAR to confirm.');
    input.addEventListener('input', paint);
    paint();
  }

  /* ================================================================ remote data (service GETs) */
  const REMOTE_TAB = { info: ['show', 'deliver'], pin: ['show'], share: ['deliver'], exports: ['deliver'], history: ['deliver'] };
  function load(kind, force) {
    const s = storeNow();
    if (!s || !s.state) return Promise.resolve(null);
    if (remote.loading[kind] && !force) return remote.loading[kind];
    if (!force && remote[kind] && Date.now() - (remote.at[kind] || 0) < 1500) return Promise.resolve(remote[kind]);
    const key = remoteKey;
    const p = SS.getJSON(kind, kind === 'info' ? null : s.params()).then(m => {
      if (key !== remoteKey) return null;
      remote[kind] = m; remote.at[kind] = Date.now(); delete remote.errors[kind];
      return m;
    }, e => { if (key === remoteKey) remote.errors[kind] = e.message || String(e); return null; }).then(m => {
      if (remote.loading[kind] === p) delete remote.loading[kind];
      (REMOTE_TAB[kind] || []).forEach(markDirty);
      renderSoon();
      return m;
    });
    remote.loading[kind] = p;
    return p;
  }
  function resetRemote() {
    remoteKey = ctx.project ? ctx.project.id + ':' + ctx.channel : '';
    ['info', 'share', 'exports', 'history', 'pin'].forEach(k => { remote[k] = null; });
    remote.errors = {}; remote.loading = {}; remote.at = {};
  }
  function loadForTab(t) {
    if (!stNow()) return;
    if (t === 'show') { load('info'); load('pin'); }
    if (t === 'deliver') { load('share'); load('exports'); load('history'); load('info'); }
  }
  function armDeliverPoll() {
    clearInterval(deliverTimer);
    deliverTimer = setInterval(() => {
      if (tab !== 'deliver' || !Studio.active || document.hidden || !stNow()) return;
      load('exports', true); load('share', true);
    }, 10000);
  }

  /* ================================================================ contributions (inspector.section) */
  function syncContribs() {
    const items = Studio.contributions('inspector.section');
    for (const [it, s] of contribs) {
      if (items.includes(it)) continue;
      try { if (it.dispose) it.dispose(); } catch (e) { console.error(e); }
      s.sect.el.remove();
      contribs.delete(it);
    }
    items.forEach(it => {
      if (contribs.has(it)) return;
      const t = TABS.some(x => x.id === it.tab) ? it.tab : 'deliver';
      const s = makeSection({ id: it.id || 'contrib', tab: t, order: it.order || 0, title: it.title || 'Section', key: 'in.' + (it.id || 'contrib'),
        ident: () => 'c', build: (s2) => { if (it.build) it.build(s2.sect.body, ctx, s2.sect); } });
      s.contribution = it;
      contribs.set(it, s);
    });
    placeSections();
    TABS.forEach(t => markDirty(t.id));
    renderSoon();
  }
  function controllersOf(t) {
    return own.concat([...contribs.values()]).filter(s => s.tab === t).sort((a, b) => a.order - b.order || (a.contribution ? 1 : 0) - (b.contribution ? 1 : 0));
  }
  function placeSections() {
    TABS.forEach(t => { const pane = panes[t.id]; if (!pane) return; controllersOf(t.id).forEach(s => pane.append(s.sect.el)); });
  }

  /* ================================================================ tabs and rendering */
  function setTab(t, byUser) {
    if (!panes[t]) return;
    if (byUser) userTabAt = Date.now();
    if (t === tab) return;
    scrollPos[tab] = scroller.scrollTop;            // each tab keeps its own scroll position
    tab = t;
    if (tabsEl) tabsEl.setValue(t);
    TABS.forEach(x => { panes[x.id].hidden = x.id !== t; });
    scroller.scrollTop = scrollPos[t] || 0;
    if (t !== 'show') stopCelebration();
    host.dataset.tab = t;
    loadForTab(t);
    markDirty(t); render();
  }
  function autoTab(t) { if (Date.now() - userTabAt < USER_TAB_MS) return; setTab(t, false); }
  function markDirty(t) { dirty[t] = true; }
  /* Next frame, or within 120 ms when frames are paused (a hidden workspace still keeps the panel true to the record). */
  function renderSoon() {
    if (renderQueued) return;
    renderQueued = true;
    let done = false;
    const go = () => { if (done) return; done = true; clearTimeout(t); if (renderQueued) render(); };
    const t = setTimeout(go, 120);
    if (window.requestAnimationFrame) requestAnimationFrame(go);
  }
  function render(meta) {
    renderQueued = false;
    const state = stNow();
    if (!host) return;
    if (state && !built) buildSections();
    host.dataset.empty = String(!state);
    if (!built) return;
    if (!dirty[tab]) return;
    dirty[tab] = false;
    controllersOf(tab).forEach(s => renderSection(s, state, meta));
    if (tab === 'design') paintBanner(state);
    // Auto folds (until the operator folds a section by hand): Page opens when nothing is selected, Document folds
    // while something is selected.
    if (state && tab === 'design') {
      const k = sel().kind, some = k === 'field' || k === 'layer';
      const pg = own.find(x => x.id === 'page'), dc = own.find(x => x.id === 'document');
      if (pg) { autoFold(pg, some); if (!pg.sect.isFolded() && pg.stale) refresh(pg); }
      if (dc) { autoFold(dc, some); if (!dc.sect.isFolded() && dc.stale) refresh(dc); }
    }
  }
  function buildSections() {
    built = true;
    [fieldSpec, layerSpec, pageSpec, documentSpec, detailsSpec, lookSpec, sceneSpec, sceneLayersSpec, sceneLookSpec, celebrationSpec, outputSpec, showaveSpec, devicesSpec, showSettingsSpec,
      exportFallbackSpec, shareSpec, recordSpec].forEach(spec => own.push(makeSection(spec)));
    placeSections();
    syncContribs();
  }
  function relevant(meta) {
    if (!meta || meta.full || !meta.ops) return true;
    return meta.ops.some(op => { const p = op.path || []; return !(p[0] === 'session' && p[1] === 'strokes'); });
  }
  /* inspector.reveal({tab, section, flash, focus}): open a tab, unfold a section, scroll it into view. */
  const SECTION_ALIAS = { field: 'field', signer: 'field', signatory: 'field', layer: 'layer', page: 'page', document: 'document', doc: 'document', details: 'details',
    look: 'look', signingLook: 'look', scene: 'scene', sceneLook: 'sceneLook', celebration: 'celebration', output: 'output', showave: 'showave', sources: 'showave',
    devices: 'devices', showSettings: 'showSettings', settings: 'showSettings', export: 'export', share: 'share', record: 'record', history: 'record' };
  function reveal(arg) {
    arg = arg || {};
    // The Inspector may be a tab beside the Layer inspector (signing-broadcast-docks-2026-11-17): it comes forward first (place: false only sets its tab).
    if (arg.place !== false && Studio.has('panel.reveal')) { try { Studio.run('panel.reveal', { type: 'signing-inspector' }); } catch (e) { /* it stays where it is */ } }
    const id = SECTION_ALIAS[arg.section] || arg.section;
    let s = own.concat([...contribs.values()]).find(x => x.id === id && !x.sect.el.hidden) || own.concat([...contribs.values()]).find(x => x.id === id);
    const t = arg.tab || (s ? s.tab : tab);
    setTab(t, false);       // only a click on the tab row counts as the operator's own pick (DESIGN §13 10 s rule)
    if (!s) return true;
    if (id === 'export') { const c = [...contribs.values()].find(x => x.id === 'export'); if (c) s = c; }
    if (s.sect.el.hidden) return true;
    // Unfold, build, then bring the section's head to the top of the panel (an instant jump: a smooth scroll would
    // race the section's own growth as it builds).
    if (s.sect.isFolded()) s.sect.setFolded(false, false);
    refresh(s);
    const top = s.sect.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTop = Math.max(0, Math.round(top));
    if (arg.flash) ui.flash(s.sect.head);
    if (arg.focus) setTimeout(() => {
      const f = (arg.focus === 'name' && s.els.name) || s.sect.body.querySelector('input:not(:disabled),textarea:not(:disabled),select:not(:disabled),button:not(:disabled)');
      if (f) f.focus({ preventScroll: true });
    }, 0);
    return true;
  }

  /* ================================================================ lifecycle */
  function mount(c) {
    ctx = c; ui = c.ui; units = c.units;
    host = c.region('inspector');
    host.classList.add('sg-in');
    host.dataset.tab = tab;
    tabsEl = ui.tabs({ tabs: TABS, value: tab, ariaLabel: 'Inspector', onChange: (id, byUser) => setTab(id, byUser) });
    tabsEl.classList.add('sg-in-tabs');
    scroller = el('div', 'sg-in-scroll');
    TABS.forEach(t => { panes[t.id] = el('div', 'sg-in-pane', { role: 'tabpanel', 'data-tab': t.id, 'aria-label': t.label, hidden: t.id !== tab }); scroller.append(panes[t.id]); });
    // The Design tab's one on-air lock banner (paintBanner), pinned above its sections.
    banner.text = el('span', 'sg-in-banner-text');
    banner.btn = ui.button({ label: 'Unlock', small: true, onClick: unlockFromBanner });
    banner.el = el('div', 'sg-note sg-in-banner', { hidden: true }, [ui.icon('locked'), banner.text, banner.btn]);
    panes.design.append(banner.el);
    host.append(tabsEl, scroller);
    ctx.command('inspector.reveal', { needsProject: false, run: arg => reveal(arg), label: 'Show in the Inspector' });
    ctx.on('contribute', point => { if (point === 'inspector.section') syncContribs(); });
    ctx.on('pvw', d => { pvwId = d && d.sceneId || null; sceneTarget = pvwId || sceneTarget; markDirty('show'); renderSoon(); });
    // A source picked on the Preview (or added) opens its settings here.
    if (SS.sceneSelection) offSel = SS.sceneSelection.on((sel, source) => {
      if (sel.scene) sceneTarget = sel.scene;
      markDirty('show');
      if (sel.layer && (source === 'preview' || source === 'add' || source === 'duplicate') && tab !== 'show') setTab('show', false);
      renderSoon();
    });
    ctx.on('onair', () => { TABS.forEach(t => markDirty(t.id)); renderSoon(); });
    ctx.on('prefs', () => { TABS.forEach(t => markDirty(t.id)); renderSoon(); });
    ctx.on('status', () => { TABS.forEach(t => markDirty(t.id)); renderSoon(); });
    ctx.on('presence', () => { markDirty('show'); markDirty('design'); renderSoon(); });
    // Shared per-operator state kept by the core: the unlock of a signed field (canvas or Inspector), the last device
    // used for Send, and the on-air lock (an Unlock from a toast or the canvas bar).
    ctx.on('signedunlock', () => { markDirty('design'); renderSoon(); });
    ctx.on('lastdevice', () => { markDirty('design'); renderSoon(); });
    ctx.on('lock', () => { TABS.forEach(t => markDirty(t.id)); renderSoon(); });
    ctx.on('commands', id => { if (id === 'show.celebrate') { markDirty('show'); renderSoon(); } });
    ctx.on('project', () => { resetRemote(); sceneTarget = null; pvwId = null; unlockedSigned.clear(); stopCelebration(); });
    ctx.on('channel', () => { resetRemote(); sceneTarget = null; pvwId = null; unlockedSigned.clear(); stopCelebration(); });
    // The export module announces new exports and publish changes; the inspector announces its own (source 'inspector').
    ctx.on('exports', m => { if (m && m.source === 'inspector') return; load('exports', true); load('share', true); });
    ctx.on('commit', e => {
      if (!e || !e.ok || tab !== 'deliver') return;
      clearTimeout(historyTimer);
      historyTimer = setTimeout(() => load('history', true), 1500);
    });
    const down = e => {
      const r = e.target && e.target.closest && e.target.closest('[data-sg-region]');
      if (!r) return;
      const k = r.dataset.sgRegion;
      if (k === 'document' || k === 'library') autoTab('design');
      else if (k === 'scenes' || k === 'programme') autoTab('show');
    };
    document.addEventListener('pointerdown', down, true);
    winSubs.push(() => document.removeEventListener('pointerdown', down, true));
    armDeliverPoll();
    winSubs.push(() => clearInterval(deliverTimer));
  }
  function update(state, meta) {
    if (!state) { stopCelebration(); TABS.forEach(t => markDirty(t.id)); render(); return; }
    if (meta && (meta.full || (meta.ops && meta.ops.some(op => !op.path || !op.path.length)))) { if (remoteKey !== (ctx.project ? ctx.project.id + ':' + ctx.channel : '')) resetRemote(); loadForTab(tab); }
    if (!relevant(meta)) return;
    TABS.forEach(t => markDirty(t.id));
    for (const s of contribs.values()) { try { if (s.contribution.update) s.contribution.update(state, meta); } catch (e) { console.error('[Signing] inspector contribution update', e); } }
    render(meta);
  }
  function select(selection, source) {
    for (const s of contribs.values()) { try { if (s.contribution.select) s.contribution.select(selection); } catch (e) { console.error(e); } }
    if (selection && selection.kind === 'scene') { sceneTarget = selection.id; markDirty('show'); }
    markDirty('design');
    if (source && !['inspector', 'mount', 'repair', 'project', 'page'].includes(source)) {
      if (selection && selection.kind === 'scene') autoTab('show');
      else if (selection && selection.kind) autoTab('design');
    }
    renderSoon();
  }
  function page() { markDirty('design'); markDirty('show'); renderSoon(); }
  function appearance() {
    own.forEach(s => { if (s.els.redraw) s.els.redraw(); });
    TABS.forEach(t => markDirty(t.id)); renderSoon();
  }
  function visibility(active) { if (!active) stopCelebration(); }
  function dispose() {
    if (offSel) { offSel(); offSel = null; }
    stopCelebration();
    clearTimeout(historyTimer);
    winSubs.splice(0).forEach(fn => fn());
    for (const [it] of contribs) { try { if (it.dispose) it.dispose(); } catch (e) { /* closing */ } }
    own.forEach(teardown);
  }

  Studio.register('inspector', { mount, update, select, page, appearance, visibility, dispose });
})();
