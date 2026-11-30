/* SHOWAVE Sign: the Show layout (live module, STUDIO-API.md module contract).

   One workspace, two layouts, switched from the toolbar (Design | Show, Alt+1 / Alt+2):
     Design  the document editor as before: Library, Document, Scenes strip, Programme, Inspector.
     Show    SHOWAVE Broadcast's Studio, copied (sign-show-studio-2026-11-14): the Scenes dock down the left (picture
             tiles with Arrange and scene settings), Preview, the T-fader column and Programme over the Transitions
             dock, Signatories (Library) and the Inspector underneath where Broadcast has Sources and the Layer
             Inspector, and Outputs on the right where Broadcast has Production. Broadcast's own proportions.

   Views only. Scenes, PVW, Take, transitions, celebrations, outputs and live signing stay the scenes module's, the
   core's and the engine's (Studio.module('scenes'), the show.* commands, SS.Programme): nothing is rebuilt, so the
   Design layout, the Scenes strip, the menus and every shortcut keep working the same way in both layouts.
   Each panel is an OpenLiveAreas type, so it resizes, swaps, hides, undocks and appears in View › Panels.
   Hardware first: the Preview renders through SS.Programme only while the Show layout is on screen (PGM is the scenes
   module's monitor, reused), thumbnails are drawn once per change for visible rows only, and every loop stops while the
   workspace is hidden. Nothing is stored beyond the operator's layout choice (session preferences). */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;            // engine missing: the core already shows the error
  const SS = window.ShowaveSigning;
  const U = SS.util, M = SS.model, OPS = SS.ops;

  const LAYOUT_KEY = 'showave.signing.layout';
  const PVW_FRAME_MS = 33, THUMB_THROTTLE_MS = 250;
  const THUMB = { w: 96, h: 54 };
  const CONFLICT_EDIT = 'The scenes changed on another screen. The list shows the latest version.';
  const TYPE_ICON = { signing: 'signing', showcase: 'frame', media: 'image', title: 'lower-third', black: 'invisible', composed: 'layers' };
  const TYPE_ORDER = ['signing', 'showcase', 'title', 'media', 'black'];
  // Area types this module adds; the Programme, Library and Inspector regions are the core's, reused as they are.
  const PANEL_TYPES = {
    scenes: { id: 'signing-live-scenes', title: 'Scenes', minWidth: 200 },
    preview: { id: 'signing-live-preview', title: 'Preview', minWidth: 260, minHeight: 150 },
    take: { id: 'signing-live-take', title: 'T-fader', minWidth: 96, minHeight: 150 },
    transitions: { id: 'signing-live-transitions', title: 'Transitions', minWidth: 320, minHeight: 48 },
    sources: { id: 'signing-live-sources', title: 'Sources', minWidth: 220, minHeight: 120 },
    // Broadcast's Source tools and Layer inspector, beside Sources as in Broadcast's bottom row (signing-broadcast-docks-2026-11-17)
    tools: { id: 'signing-live-tools', title: 'Source tools', minWidth: 190, minHeight: 120 },
    layer: { id: 'signing-live-layer', title: 'Layer inspector', minWidth: 230, minHeight: 120 },
    outputs: { id: 'signing-live-outputs', title: 'Outputs', minWidth: 240 }
  };

  let ctx = null, ui = null;
  const L = {
    layout: 'design', panels: {}, rows: new Map(), snaps: { design: null, show: null }, designDefault: null, roving: null,
    pvwP: null, pvwFor: null, pvwSize: '', raf: 0, rafWin: null, pvwAt: 0, clockAt: 0,
    thumbTimer: 0, thumbLast: 0, io: null, ro: null, mo: null, prevPgm: undefined, fadeT0: 0, fadeDur: 0,
    keyOff: null, areasOff: null, areasQueued: false
  };

  /* ================================================================ helpers */
  const pad2 = n => String(n).padStart(2, '0');
  const state = () => (ctx && ctx.state) || null;
  const store = () => (ctx && ctx.store) || null;
  const online = () => !!(store() && store().status && store().status.ok);
  const scenesApi = () => Studio.module('scenes');
  const pvwId = () => { const a = scenesApi(); return a && typeof a.pvw === 'function' ? a.pvw() : null; };
  // The compose module (openlive-signing-compose.js): composed scenes are SHOWAVE Broadcast scenes. Optional.
  const composeApi = () => Studio.module('compose');
  /* A panel of this module is live while its area is on screen (docked, or in its own window), in either layout: the
     Panels picker or a header's editor-type menu can show Scenes, Preview, Take or Outputs in Design too. It used to
     follow the layout flag, so a panel reopened in Design showed stale scenes, a stopped clock and no Preview. */
  /* Any area of that panel type counts (a duplicate, a split, or a header's editor-type menu shows a mirror of the one
     panel element): in its own window, or docked and visible (not behind a maximized or focus-mode panel). The panel
     element itself then paints, and every mirror copies it. */
  function areaShown(area) {
    const s = area && area.dataset.areaState;
    if (s === 'window') return true;
    return s === 'docked' && !area.inert && area.style.visibility !== 'hidden';
  }
  function panelOn(k) {
    const p = L.panels[k], t = PANEL_TYPES[k];
    if (!p || !t) return false;
    const m = areas();
    if (m && m.records) { for (const rec of m.records.values()) if (rec.type === t.id && areaShown(rec.element)) return true; return false; }
    const area = p.root.isConnected && p.root.closest('.ol-area');
    return !!area && areaShown(area);
  }
  /* The Broadcast Studio view (openlive-signing-bcstudio.js) covers the Show panels: nothing of them paints then,
     unless the column of Sign's panels is on screen beside the Studio (setSide); its panels paint as in any layout. */
  const covered = () => !!(Studio.root && Studio.root.dataset.sgStudio) && !L.side;
  const showing = () => Studio.active !== false && !covered() && Object.keys(PANEL_TYPES).some(panelOn);
  function idxOf(st, id) { return st && id ? st.scenes.findIndex(s => s.id === id) : -1; }
  function nameOf(sc) { return (sc && (sc.name || (SS.SCENE_TYPES[sc.type] || {}).label)) || 'Scene'; }
  function labelOf(st, sc) { return sc ? ui.sceneLabel(st, sc) : ''; }
  function fmtSec(s) { return (Math.round((+s || 0) * 10) / 10).toFixed(1) + ' s'; }
  function typeLabel(st, sc) {
    if (sc.type === 'media') { const m = M.media(st, sc.mediaId); return m ? (m.kind === 'video' ? 'Video' : 'Image') : 'Image or video'; }
    return (SS.SCENE_TYPES[sc.type] || {}).label || 'Scene';
  }
  function iconFor(st, sc) {
    if (sc.type === 'media') { const m = M.media(st, sc.mediaId); return m && m.kind === 'video' ? 'video' : 'image'; }
    return TYPE_ICON[sc.type] || 'frame';
  }
  function transitionText(sc) { return sc.transition === 'cut' ? 'Cut' : 'Fade ' + fmtSec(sc.fade == null ? 0.8 : sc.fade); }
  // The document page a scene shows, only when that page still exists (a removed page has nothing to edit).
  function scenePage(sc) {
    if (!sc) return null;
    let id = null;
    if (sc.type === 'signing' || sc.type === 'showcase') id = sc.page || null;
    else if (sc.type === 'title' && sc.card) id = sc.card.page || null;
    const st = state();
    return id && st && M.page(st, id) ? id : null;
  }
  // What the scene needs before it can show properly ('' when ready), the same check as the strip's warning triangle.
  function problemOf(st, sc) {
    const a = scenesApi();
    try { return st && sc && a && typeof a.problem === 'function' ? a.problem(st, sc) || '' : ''; } catch (e) { return ''; }
  }
  function metaText(st, sc) {
    if (sc.type === 'composed') { const cm = composeApi(); let t = ''; try { t = cm && cm.meta ? cm.meta(st, sc) : ''; } catch (e) { t = ''; } return t || typeLabel(st, sc); }
    const parts = [typeLabel(st, sc)];
    if (sc.type === 'signing' || sc.type === 'showcase') {
      const p = sc.page && M.page(st, sc.page);
      parts.push(p ? 'Page ' + (M.pageIndex(st, sc.page) + 1) : 'No page');
      if (p && sc.type === 'signing') {
        const on = M.onPage(st, sc.page);
        if (on.length) parts.push(on.filter(s => !!s.signature).length + ' of ' + on.length + ' signed');
      }
    } else if (sc.type === 'media') {
      const m = M.media(st, sc.mediaId);
      if (m && m.name) parts.push(String(m.name).replace(/\.[a-z0-9]{2,5}$/i, ''));
      else if (!m) parts.push('not chosen');
    }
    return parts.join(' · ');
  }
  function contain(cw, ch, aspect) {
    let w = cw, h = cw / aspect;
    if (h > ch) { h = ch; w = ch * aspect; }
    return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  }
  function outputOf(st) { return st && st.settings && st.settings.output ? st.settings.output : { w: 1920, h: 1080 }; }
  function aspectText(o) {
    const g = (a, b) => b ? g(b, a % b) : a, d = g(o.w, o.h) || 1, a = o.w / d, b = o.h / d;
    return a <= 32 && b <= 32 ? a + ':' + b : (o.w / o.h).toFixed(2) + ':1';
  }
  function svg(paths) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    [['viewBox', '0 0 16 16'], ['width', '16'], ['height', '16'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.5'],
      ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true'], ['focusable', 'false'], ['class', 'sg-icon']]
      .forEach(a => s.setAttribute(a[0], a[1]));
    s.innerHTML = paths;
    return s;
  }
  // The scenes module's celebration burst, so both layouts use one glyph for Celebrate.
  const burstIcon = () => svg('<path d="M8 1.75v2.5M8 11.75v2.5M1.75 8h2.5M11.75 8h2.5M3.6 3.6l1.6 1.6M10.8 10.8l1.6 1.6M3.6 12.4l1.6-1.6M10.8 5.2l1.6-1.6"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/>');
  const arrowIcon = () => svg('<path d="M2.5 8h10M9 4.5 12.5 8 9 11.5"/>');
  function footButton(iconNode, label, onClick, o) {
    o = o || {};
    const b = ui.el('button', 'sg-lv-foot-btn' + (o.text ? ' has-text' : ''), { type: 'button', title: label + (o.kbd ? ' (' + o.kbd + ')' : ''), 'aria-label': label },
      [typeof iconNode === 'string' ? ui.icon(iconNode) : iconNode, o.text ? ui.el('span', '', { text: o.text }) : null]);
    b.addEventListener('click', e => { if (!ui.isOff(b)) onClick(e); });
    b.setDisabled = r => ui.setSoftDisabled(b, r);
    return b;
  }

  /* ================================================================ the layout switch */
  function areas() { const A = window.OpenLiveAreas; return A && A.get ? A.get('signing') : null; }
  /* Runs fn once the workspace has a real size: SHOWAVE may load Sign in a hidden tab, where animation frames are paused
     and every box measures 0 (a Show tree laid out then would take the narrow arrangement for good). */
  function whenSized(fn) {
    const main = Studio.root && Studio.root.querySelector('.sg-main');
    const sized = () => !main || (main.clientWidth > 0 && main.clientHeight > 0);
    if (sized() || !window.ResizeObserver) { setTimeout(fn, 0); return; }
    const ro = new ResizeObserver(() => { if (!sized()) return; ro.disconnect(); fn(); });
    ro.observe(main);
  }
  function leaf(id) { return { id }; }
  function branch(axis, a, b, ratio) { return { axis, ratio: Math.max(0.05, Math.min(0.95, ratio)), children: [a, b] }; }
  function prune(node, ok) {
    if (!node) return null;
    if (node.id) return ok(node.id) ? node : null;
    const a = prune(node.children[0], ok), b = prune(node.children[1], ok);
    if (a && b) return { axis: node.axis, ratio: node.ratio, children: [a, b] };
    return a || b;
  }
  /* The record of an area type, docked or hidden (never one in its own window), created on first use. */
  function recordOf(m, typeId) {
    for (const [id, rec] of m.records) if (rec.type === typeId && !rec.popup) return id;
    for (const [, rec] of m.records) if (rec.type === typeId) return null;   // only in a window: leave it there
    if (!m.types.has(typeId)) return null;
    const made = m.create(typeId, null, 'right');
    return made || null;
  }
  /* The module's panel types join the manager once, at start, so every panel header's editor-type menu offers them
     (menus are built when a header is made, so the existing ones get the options added). */
  function addTypes(m) {
    let added = false;
    Object.keys(PANEL_TYPES).forEach(k => {
      const t = PANEL_TYPES[k];
      if (!m.types.has(t.id)) { m.types.set(t.id, { id: t.id, title: t.title, element: L.panels[k].root, minWidth: t.minWidth, minHeight: t.minHeight }); added = true; }
    });
    // Two panels named "Scenes" would be ambiguous in View › Panels: the Design layout's strip says what it is.
    const strip = m.types.get('signing-scenes');
    if (strip && strip.title === 'Scenes') strip.title = 'Scene strip';
    const root = m.root || document;
    root.querySelectorAll('.ol-area-header select').forEach(sel => {
      const o = sel.querySelector('option[value="signing-scenes"]');
      if (o && o.textContent !== 'Scene strip') o.textContent = 'Scene strip';
      if (!added && sel.dataset.sgLiveTypes) return;
      sel.dataset.sgLiveTypes = '1';
      Object.keys(PANEL_TYPES).forEach(k => {
        const t = PANEL_TYPES[k];
        if (sel.querySelector('option[value="' + t.id + '"]')) return;
        const opt = sel.ownerDocument.createElement('option');
        opt.value = t.id; opt.textContent = t.title;
        sel.append(opt);
      });
    });
  }
  /* "Reset panel layout" (View menu, every panel's options and the Panels picker) resets the layout on screen: the
     Show layout comes back as designed, Design as installed. It used to release the Show panels and leave "Show"
     selected over the Design panels, with no way back to Scenes, Preview, Take or Outputs until a reload. */
  function wrapReset(m) {
    if (!m || m.__sgLiveReset || typeof m.reset !== 'function') return;
    const orig = m.reset;
    m.reset = function () {
      const r = orig.apply(this, arguments);
      L.snaps = { design: null, show: null };
      if (L.layout === 'show') { addTypes(m); const tree = L.side ? sideTree(m) : showTree(m); if (tree) m.restore({ tree, maximized: null }); }
      queueAreas();
      return r;
    };
    Object.defineProperty(m, '__sgLiveReset', { value: true });
  }
  /* A layout's arrangement: the panel tree, the maximized panel and each panel's type (a header's editor-type menu can
     change a panel's type; that change stays with the layout it was made in). */
  const isLiveType = t => String(t || '').indexOf('signing-live-') === 0;
  function snapshotOf(m, layout) {
    const s = m.snapshot && m.snapshot();
    if (!s || !s.tree) return null;
    let tree = s.tree;
    // The Design arrangement never keeps a Show panel (one docked back while Design was on screen would otherwise be
    // pulled into Design on every switch and be missing from Show).
    if (layout === 'design') tree = prune(JSON.parse(JSON.stringify(tree)), id => { const rec = m.records.get(id); return !rec || !isLiveType(rec.type); });
    if (!tree) return null;
    const types = {};
    (function walk(n) { if (!n) return; if (n.id) { const rec = m.records.get(n.id); if (rec) types[n.id] = rec.type; } else (n.children || []).forEach(walk); })(tree);
    const live = Object.keys(types).some(id => isLiveType(types[id])) || [...m.records.values()].some(r => r.popup && isLiveType(r.type));
    return { tree, maximized: s.maximized && types[s.maximized] ? s.maximized : null, types, live };
  }
  /* After the Show layout is back, a Show panel that is neither docked nor in its own window (closed from its window, or
     docked back into Design meanwhile) returns to its place. */
  function reopenShowPanels(m) {
    if (typeof m.reopen !== 'function') return;
    const inTree = new Set();
    (function walk(n) { if (!n) return; if (n.id) inTree.add(n.id); else (n.children || []).forEach(walk); })(m.tree);
    Object.keys(PANEL_TYPES).forEach(k => {
      const t = PANEL_TYPES[k].id, recs = [...m.records.values()].filter(r => r.type === t);
      if (!recs.length || recs.some(r => r.popup || inTree.has(r.id))) return;
      const pair = TAB_PAIRS.find(p => p.includes(t));           // a tab of the bottom row (signing-broadcast-docks-2026-11-17)
      if (pair && [...m.records.values()].some(r => r.type !== t && pair.includes(r.type) && inTree.has(r.id))) return;
      try { m.reopen(recs[0].id); } catch (e) { /* stays in View › Panels */ }
    });
  }
  /* Restores a kept arrangement without closing anything: panels now in their own window (or gone) are left out of
     the tree (they stay where they are) instead of failing the restore, which used to fall back to a full reset that
     closed those windows and threw both arrangements away. */
  function restoreKept(m, kept) {
    if (!kept || !kept.tree) return false;
    const ok = id => m.records.has(id) && !m.records.get(id).popup;
    const tree = prune(JSON.parse(JSON.stringify(kept.tree)), ok);
    if (!tree) return false;
    if (!m.restore({ tree, maximized: kept.maximized && ok(kept.maximized) ? kept.maximized : null })) return false;
    Object.keys(kept.types || {}).forEach(id => {
      const rec = m.records.get(id), want = kept.types[id];
      if (rec && !rec.popup && rec.type !== want && m.types.has(want)) try { m.changeType(id, want); } catch (e) { /* keep the panel as it is */ }
    });
    return true;
  }
  /* Show panels follow what the panel manager does (hide, reopen, undock, maximize, a reset): repaint once per change. */
  function queueAreas() {
    if (L.areasQueued) return;
    L.areasQueued = true;
    setTimeout(() => { L.areasQueued = false; if (ctx) afterLayout(); }, 0);
  }
  /* SHOWAVE Broadcast's Studio area tree, read from Broadcast itself (2026-11-14), with Sign's panels in its places:
       row 0.18 [ Scenes | row 0.75 [ column 0.64 [ column 0.84 [ row 0.43 [ Preview | row 0.24 [ T-fader | Programme ] ]
                                                                 / Transitions ]
                                                 / row 0.4 [ Sources | row 0.42 [ Source tools · Library | Layer inspector · Inspector ] ] ]
                                     | Outputs ] ]
     As in Broadcast, Sources (the layers of the scene in Preview) and the inspector of the selected layer share the
     bottom row; Broadcast has Production on the right. Under 1280 px Outputs joins the bottom row, so Preview and
     Programme keep their width. */
  function showTree(m) {
    const main = Studio.root && Studio.root.querySelector('.sg-main');
    const W = (main && main.clientWidth) || window.innerWidth;
    const ids = {
      scenes: recordOf(m, PANEL_TYPES.scenes.id), preview: recordOf(m, PANEL_TYPES.preview.id), take: recordOf(m, PANEL_TYPES.take.id),
      transitions: recordOf(m, PANEL_TYPES.transitions.id), sources: recordOf(m, PANEL_TYPES.sources.id), outputs: recordOf(m, PANEL_TYPES.outputs.id),
      programme: recordOf(m, 'signing-programme'), library: recordOf(m, 'signing-library'), inspector: recordOf(m, 'signing-inspector'),
      tools: recordOf(m, PANEL_TYPES.tools.id), layer: recordOf(m, PANEL_TYPES.layer.id)
    };
    const L2 = id => ids[id] ? leaf(ids[id]) : null;
    const narrow = W < 1280;
    const scenesShare = Math.max(0.18, Math.min(0.3, 220 / Math.max(1, W)));      // Broadcast: 18 %, at least 220 px
    const monitors = branch('row', L2('preview'), branch('row', L2('take'), L2('programme'), 0.24), 0.43);
    const top = branch('column', monitors, L2('transitions'), 0.84);
    // As Broadcast's bottom row, with the Library and the Inspector as tabs in those places (signing-broadcast-docks-2026-11-17).
    const bottom = narrow ? branch('row', L2('sources'), branch('row', L2('tools'), branch('row', L2('layer'), L2('outputs'), 0.5), 0.36), 0.3)
      : branch('row', L2('sources'), branch('row', L2('tools'), L2('layer'), 0.42), 0.4);
    const centre = branch('column', top, bottom, 0.64);
    const tree = narrow ? branch('row', L2('scenes'), centre, scenesShare)
      : branch('row', L2('scenes'), branch('row', centre, L2('outputs'), 0.75), scenesShare);
    return prune(tree, id => !!id && m.records.has(id) && !m.records.get(id).popup);
  }
  /* The column of Sign's panels beside the Broadcast Studio (openlive-signing-bcstudio.js): the Library (Signatories,
     Pages) over Outputs. It is an arrangement of the Show layout. While it is on screen the Show arrangement is kept
     and comes back with the Sign scenes view; what the operator changes in the column (a panel added, the divider) is
     kept for the session too, and Reset panel layout brings the column back as designed. */
  function sideTree(m) {
    const lib = recordOf(m, 'signing-library'), out = recordOf(m, PANEL_TYPES.outputs.id);
    return prune(branch('column', lib ? leaf(lib) : null, out ? leaf(out) : null, 0.46), id => !!id && m.records.has(id) && !m.records.get(id).popup);
  }
  /* setSide(true | false) -> done. true only in the Show layout. */
  function setSide(on) {
    on = !!on;
    const m = areas();
    if (!m || typeof m.restore !== 'function' || typeof m.snapshot !== 'function') return false;
    if (on === !!L.side) return true;
    if (on) {
      if (L.layout !== 'show') return false;
      const snap = snapshotOf(m, 'show');
      if (snap && snap.live) L.snaps.show = snap;
      addTypes(m);
      if (!restoreKept(m, L.snaps.side)) { const tree = sideTree(m); if (!tree || !m.restore({ tree, maximized: null })) return false; }
      L.side = true;
    } else {
      const snap = snapshotOf(m, 'show');
      if (snap) L.snaps.side = snap;
      L.side = false;
      if (L.layout === 'show') {
        if (!(L.snaps.show && L.snaps.show.live && restoreKept(m, L.snaps.show))) { const tree = showTree(m); if (tree) m.restore({ tree, maximized: null }); }
        else reopenShowPanels(m);
      }
    }
    afterLayout();
    return true;
  }
  function syncSwitch(next) {
    const root = Studio.root;
    if (root) root.dataset.sgLayout = next;
    if (L.modeSeg) L.modeSeg.setValue(next);
  }
  /* setLayout('design' | 'show', {user, initial, rebuild}). Each layout keeps its own arrangement for the session.
     Switching never resets the panel manager: panels in their own windows stay there, and a layout that cannot be
     restored is rebuilt from its default (Show) or the installed arrangement (Design). Choosing the layout already on
     screen changes nothing; {rebuild: true} lays the Show layout out again from its default. */
  function setLayout(next, o) {
    o = o || {};
    next = next === 'show' ? 'show' : 'design';
    const m = areas();
    if (!m || typeof m.restore !== 'function' || typeof m.snapshot !== 'function') {
      if (next === 'show' && o.user) ctx.toast('The Show layout needs the SHOWAVE panel manager.', { kind: 'warn' });
      next = 'design';
    }
    const was = L.layout, same = was === next;
    if (same && !o.initial && !o.rebuild) { syncSwitch(next); return; }
    if (m && !same) {
      const snap = snapshotOf(m, was);
      // The Studio's column of Sign's panels was on screen: it is kept as the column, and the Show arrangement kept
      // when the column came up stays the Show arrangement.
      if (L.side) { if (snap) L.snaps.side = snap; L.side = false; }
      else if (snap && (was !== 'show' || snap.live)) L.snaps[was] = snap;
    }
    L.layout = next;
    syncSwitch(next);
    if (o.user) U.store.set(LAYOUT_KEY, next);
    if (m) {
      wrapReset(m);
      if (next === 'show') {
        addTypes(m);
        const kept = o.rebuild ? null : L.snaps.show;
        if (!(kept && kept.live && restoreKept(m, kept))) { const tree = showTree(m); if (tree) m.restore({ tree, maximized: null }); }
        else reopenShowPanels(m);
        if (!same || o.initial) {
          if (Studio.has('library.show')) Studio.run('library.show', { tab: 'signatories' });
          if (Studio.has('inspector.reveal')) Studio.run('inspector.reveal', { tab: 'show', place: false });
        }
      } else if (!same) {
        if (!restoreKept(m, L.snaps.design)) restoreKept(m, L.designDefault);
        if (Studio.has('library.show')) Studio.run('library.show', { tab: 'pages' });
        if (Studio.has('inspector.reveal')) Studio.run('inspector.reveal', { tab: 'design', place: false });
      }
    }
    if (o.user) Studio.announce(next === 'show' ? 'Show layout: Scenes, Preview, Programme and Outputs.' : 'Design layout: the document editor.');
    afterLayout();
  }
  /* The bottom row's tabs (signing-broadcast-docks-2026-11-17), as SHOWAVE Broadcast's bottom row with Sign's own panels
     one click away: the Source tools place has a Library tab, the Layer inspector place an Inspector tab. A tab puts the
     other panel in that place (one panel per place, as before: no copy); the header's ▾ still offers every panel and
     View › Panels still lists them. Tabs show only in the Show layout, while one panel of a pair is docked there.
     panel.reveal({type}) brings a panel forward the same way: the Inspector asks for it when something reveals one of its
     sections (a scene's settings, File › Export), the compose module when a layer is selected or effects are opened. */
  const TAB_PAIRS = [[PANEL_TYPES.tools.id, 'signing-library'], [PANEL_TYPES.layer.id, 'signing-inspector']];
  /* sign-polish-2026-11-30 (A): in the column beside Sign's Studio the Inspector takes the place of Outputs when
     something reveals it (Export, Pair a tablet, a scene's settings), and a tab brings Outputs back. Before, those
     buttons did nothing visible in Show, because the Inspector was not on screen there. */
  const SIDE_PAIRS = [[PANEL_TYPES.outputs.id, 'signing-inspector']];
  function studioCovers() { const r = document.getElementById('signingRoot'); return !!(r && r.dataset.sgStudio); }
  function dockedIds(m) {
    const out = new Set();
    (function walk(n) { if (!n) return; if (n.id) out.add(n.id); else (n.children || []).forEach(walk); })(m.tree);
    return out;
  }
  /* The arrangement with record to in the place of record from (to is not docked). */
  function swapLeaf(m, from, to) {
    const s = m.snapshot && m.snapshot();
    if (!s || !s.tree || typeof m.restore !== 'function') return false;
    let done = false;
    (function walk(n) { if (!n || done) return; if (n.id) { if (n.id === from) { n.id = to; done = true; } } else (n.children || []).forEach(walk); })(s.tree);
    return done && !!m.restore({ tree: s.tree, maximized: s.maximized === from ? to : (s.maximized && s.maximized !== to ? s.maximized : null) });
  }
  /* -> true when a panel of that type is on screen afterwards. */
  function revealPanel(type) {
    // Sign's Studio covers the Show panels: what is asked for comes up in the column beside it (opened if it is closed).
    if (L.layout === 'show' && !L.side && studioCovers() && SIDE_PAIRS.some(p => p.includes(type))) {
      try { const bc = Studio.module('bcstudio'); if (bc && typeof bc.setSide === 'function') bc.setSide(true); } catch (e) { /* no column */ }
    }
    const m = areas();
    if (!m || !m.records || typeof type !== 'string') return false;
    const docked = dockedIds(m), recs = [...m.records.values()];
    if (recs.some(r => r.type === type && !r.popup && docked.has(r.id))) return true;
    const win = recs.find(r => r.type === type && r.popup && !r.popup.closed);
    if (win) { try { win.popup.focus(); } catch (e) { /* its own window */ } return true; }
    if (L.layout !== 'show') return false;
    if (L.side) {
      const sp = SIDE_PAIRS.find(p => p.includes(type)), there = sp && recs.find(r => r.type !== type && sp.includes(r.type) && !r.popup && docked.has(r.id));
      const own = there ? recordOf(m, type) : null;
      if (!own || docked.has(own) || !swapLeaf(m, there.id, own)) return false;
      try { paintTabs(); } catch (e) { /* at the next layout */ }
      queueAreas();
      return true;
    }
    const pair = TAB_PAIRS.find(p => p.includes(type));
    const other = pair && recs.find(r => r.type !== type && pair.includes(r.type) && !r.popup && docked.has(r.id));
    if (!other) return false;
    const mine = recordOf(m, type);
    if (!mine || docked.has(mine) || !swapLeaf(m, other.id, mine)) return false;
    try { paintTabs(); } catch (e) { /* at the next layout */ }
    queueAreas();
    return true;
  }
  function paintTabs() {
    const m = areas();
    if (!m || !m.records) return;
    const docked = dockedIds(m), show = L.layout === 'show', pairs = L.side ? SIDE_PAIRS : TAB_PAIRS, recs = [...m.records.values()];
    for (const rec of recs) {
      const head = rec.element && rec.element.querySelector('.ol-area-header');
      if (!head) continue;
      let pair = show && !rec.popup && docked.has(rec.id) ? pairs.find(p => p.includes(rec.type)) : null;
      // Both of a pair docked (the operator placed them so): each is a panel of its own, without tabs.
      if (pair && recs.filter(r => pair.includes(r.type) && !r.popup && docked.has(r.id)).length > 1) pair = null;
      const sel = head.querySelector('select');
      let bar = head.querySelector('.sg-area-tabs');
      if (!pair) {
        if (bar) { bar.remove(); head.classList.remove('has-sg-tabs'); if (sel) sel.removeAttribute('tabindex'); }
        continue;
      }
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'sg-area-tabs'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Panels in this place');
        head.insertBefore(bar, sel ? sel.nextSibling : head.firstChild);
        bar.addEventListener('keydown', e => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          const tabs = [...bar.querySelectorAll('.sg-area-tab')], at = tabs.indexOf(document.activeElement);
          if (at < 0) return;
          e.preventDefault();
          tabs[(at + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].focus();
        });
      }
      head.classList.add('has-sg-tabs');
      if (sel) sel.tabIndex = -1;
      const title = type => { const t = m.types.get(type); return t && t.title ? t.title : type; };
      const key = rec.type + '|' + pair.map(title).join('|');
      if (bar.dataset.key === key) continue;
      bar.dataset.key = key;
      const tabs = pair.map(type => {
        const on = type === rec.type, b = document.createElement('button');
        b.type = 'button'; b.className = 'sg-area-tab'; b.textContent = title(type);
        b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
        b.title = on ? title(type) : 'Show ' + title(type) + ' here';
        b.addEventListener('click', () => { if (type !== rec.type) revealPanel(type); });
        return b;
      });
      const more = document.createElement('button');
      more.type = 'button'; more.className = 'sg-area-more'; more.textContent = '▾';
      more.title = 'Show another panel here'; more.setAttribute('aria-label', 'Show another panel here');
      more.addEventListener('click', () => {
        if (!sel) return;
        try { if (typeof sel.showPicker === 'function') { sel.showPicker(); return; } } catch (e) { /* the menu by keyboard */ }
        sel.tabIndex = 0; sel.focus();
      });
      bar.replaceChildren(...tabs, more);
    }
  }
  function afterLayout() {
    try { paintTabs(); } catch (e) { /* the headers stay as they are */ }
    if (showing()) { rebuildPvw(); paintAll(); scheduleThumbs(true); kick(); }
    else { disposePvw(); stopLoop(); }
    // Inspector › Show › Layers lists the layers only while the Sources panel is not on screen.
    const cm = composeApi();
    if (cm && cm.editor && typeof cm.editor.refresh === 'function') { try { cm.editor.refresh(); } catch (e) { /* compose not mounted yet */ } }
  }
  function buildModeSwitch() {
    // sign-polish-2026-11-30 (E1): Design | Show sits in the one Sign bar (#menubar > .sg-bar-mode, made by the core).
    const slot = Studio.root && Studio.root.querySelector('#menubar > .sg-bar-mode');
    const bar = slot || (Studio.root && Studio.root.querySelector('.sg-toolbar'));
    if (!bar || bar.querySelector('.sg-lv-mode')) return;
    L.modeSeg = ui.seg({ className: 'sg-lv-mode-seg', ariaLabel: 'Layout', value: L.layout, options: [
      { value: 'design', icon: 'edit', label: 'Design', title: 'Design: edit pages, fields and artwork (Alt+1)' },
      { value: 'show', icon: 'playback', label: 'Show', title: 'Show: Scenes, Preview, Programme and Outputs, like SHOWAVE Broadcast (Alt+2)' }
    ], onChange: v => setLayout(v, { user: true }) });
    const group = ui.el('div', 'sg-tb-group sg-lv-mode', { role: 'group', 'aria-label': 'Layout' }, L.modeSeg);
    bar.prepend(group, ui.el('span', 'sg-tb-sep sg-lv-mode-sep', { role: 'separator', 'aria-orientation': 'vertical' }));
    // The divider before the live tools (Guest screen, Output, Export) stays in the Show layout: named, not counted.
    const liveTools = bar.querySelector('.sg-live-tools'), sep = liveTools && liveTools.previousElementSibling;
    if (sep && sep.classList.contains('sg-tb-sep')) sep.classList.add('sg-tb-sep-live');
  }
  function onKey(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
    if (e.code !== 'Digit1' && e.code !== 'Digit2') return;
    const t = e.target, d = (t && t.ownerDocument) || document;
    // Not while typing (Alt+digit types characters on some keyboards), and not under an open menu or dialog.
    if (t && t.nodeType === 1 && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (d.querySelector('.sg-menu, .sg-dialog:not([hidden]), dialog[open]')) return;
    e.preventDefault();
    setLayout(e.code === 'Digit2' ? 'show' : 'design', { user: true });
  }

  /* ================================================================ panel: Scenes */
  function buildScenes() {
    const root = ui.el('div', 'sg-lv sg-root sg-lv-scenes');
    // SHOWAVE Broadcast's Scenes dock: a heading strip (Scenes, Design, ＋ New, ↑ Import), the scenes as picture tiles, a note.
    const add = ui.button({ icon: 'plus', label: 'New', small: true, title: 'Add a scene', className: 'sg-lv-add', onClick: () => openAddMenu(add) });
    add.setAttribute('aria-haspopup', 'menu'); add.setAttribute('aria-label', 'New scene'); add.dataset.sgMenuAnchor = '';
    const imp = ui.button({ label: '↑ Import', small: true, title: 'A template as a new page, with a scene that shows it', className: 'sg-lv-import', onClick: () => Studio.run('gallery.scene') });
    imp.hidden = true;
    // A finished look for the whole show in one step (openlive-signing-designs.js).
    const design = ui.button({ icon: 'layers', label: 'Design', small: true, title: 'Give the scenes a finished look', className: 'sg-lv-design', onClick: () => { if (SS.sceneDesigns) SS.sceneDesigns.open(design); } });
    design.setAttribute('aria-haspopup', 'dialog');
    const bar = ui.el('div', 'sg-lv-bar sg-lv-dockhead', null, [ui.el('span', 'sg-lv-dockhead-title', { text: 'Scenes' }), ui.el('span', 'sg-lv-spacer'), design, add, imp]);
    const list = ui.el('div', 'sg-lv-list', { role: 'listbox', 'aria-label': 'Scenes', 'aria-orientation': 'vertical' });
    const empty = ui.el('div', 'sg-lv-empty', { hidden: true });
    const scroll = ui.el('div', 'sg-lv-scroll', null, [list, empty]);
    const count = ui.el('span', 'sg-lv-count', { text: 'No project' });
    const tip = ui.el('div', 'sg-lv-tip sg-lv-note', null, [count, ui.el('span', '', { text: 'Click: Preview · Double-click: Take' })]);
    root.append(bar, scroll, tip);
    // Tiles are as wide as the dock: their pictures are drawn again when it is resized.
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => scheduleThumbs()).observe(list);
    // The Sources of the composed scene in Preview sit under the scene list, as in SHOWAVE Broadcast (compose module).
    try { const cm = composeApi(), src = cm && cm.sourcesPanel ? cm.sourcesPanel() : null; if (src) root.insertBefore(src, tip); } catch (e) { console.error('[Signing] the Sources panel failed', e); }
    list.addEventListener('keydown', onListKey);
    list.addEventListener('focusin', e => { const r = e.target.closest && e.target.closest('.sg-lv-row'); if (r) setRoving(r.dataset.id); });
    L.panels.scenes = { root, count, add, imp, list, empty, scroll };
    // Scene tiles (showave-scene-grid-2026-11-15): List, Large or a Grid of any size, as in SHOWAVE Broadcast's Scenes dock.
    if (L.sceneGrid) { try { L.sceneGrid.destroy(); } catch (e) { /* replaced */ } L.sceneGrid = null; }
    if (window.ShowaveSceneGrid) {
      try {
        L.sceneGrid = window.ShowaveSceneGrid.attach({ panel: root, head: bar, before: design, list, tile: '.sg-lv-tile', store: 'signing',
          keyClass: add.className.replace(/\bsg-lv-add\b/, '').trim() + ' sg-lv-view', onChange: () => scheduleThumbs(true) });
      } catch (e) { console.error('[Signing] scene tiles failed', e); }
    }
    return root;
  }
  /* A tile as in SHOWAVE Broadcast's Scenes dock: the scene's picture as a monitor (its kind and transition in a strip
     under it, the key number in its corner, a needed setup over it), Arrange and scene settings over the picture, and a
     name strip with PGM / PVW, Duplicate and Delete. Click: Preview, double-click: Take, a click on the name renames it
     (as Broadcast's name field), right-click: the scene menu. */
  function makeRow(id) {
    const el = ui.el('div', 'sg-lv-row sg-lv-tile', { role: 'option', tabindex: '-1', 'aria-selected': 'false', dataset: { id } });
    const index = ui.el('span', 'sg-lv-index', { 'aria-hidden': 'true' });
    const canvas = ui.el('canvas', 'sg-lv-thumb-canvas', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
    const glyph = ui.el('span', 'sg-lv-thumb-glyph', { 'aria-hidden': 'true' });
    const warn = ui.el('span', 'sg-lv-warn', { hidden: true }, [ui.el('span', 'sg-lv-warn-mark', { text: '!', 'aria-hidden': 'true' }), ui.el('span', 'sg-lv-warn-text')]);
    const thumb = ui.el('div', 'sg-lv-thumb', { 'data-preserve-typography': '' }, [canvas, glyph, warn, index]);
    const meta = ui.el('span', 'sg-lv-meta'), trans = ui.el('span', 'sg-lv-trans');
    const mode = ui.el('span', 'sg-lv-mode', null, [meta, trans]);
    const arrange = ui.el('button', 'sg-lv-tile-btn sg-lv-arrange', { type: 'button', tabindex: '-1', text: 'Arrange' });
    const gear = ui.el('button', 'sg-lv-tile-btn sg-lv-gear', { type: 'button', tabindex: '-1', text: '⚙' });
    const tally = ui.el('span', 'sg-lv-tally', { 'aria-hidden': 'true' });
    const name = ui.el('span', 'sg-lv-name');
    const dup = ui.el('button', 'sg-lv-nm-btn sg-lv-dup', { type: 'button', tabindex: '-1', text: '⧉' });
    const del = ui.el('button', 'sg-lv-nm-btn sg-lv-del', { type: 'button', tabindex: '-1', text: '✕' });
    el.append(thumb, mode, arrange, gear, ui.el('div', 'sg-lv-nm', null, [tally, name, dup, del]));
    const rec = { id, el, index, canvas, glyph, tally, thumb, name, meta, trans, warn, arrange, gear, dup, del, key: '', token: null, visible: !L.io, iconName: '' };
    el.addEventListener('click', e => { if (e.target.closest('button') || e.target.closest('.sg-lv-rename')) return; el.focus({ preventScroll: true }); arm(id); });
    el.addEventListener('dblclick', e => { if (!e.target.closest('button') && !e.target.closest('.sg-lv-rename') && !e.target.closest('.sg-lv-name')) takeScene(id); });
    name.addEventListener('click', e => { e.stopPropagation(); startRename(id); });
    const key = (b, run) => {
      b.addEventListener('click', e => { e.stopPropagation(); if (!ui.isOff(b)) run(); });
      b.addEventListener('dblclick', e => e.stopPropagation());
    };
    key(arrange, () => arrangeScene(id)); key(gear, () => sceneSettings(id)); key(dup, () => duplicateScene(id)); key(del, () => deleteScene(id));
    el.addEventListener('contextmenu', e => { e.preventDefault(); openRowMenu(id, { x: e.clientX, y: e.clientY, doc: el.ownerDocument }); });
    return rec;
  }
  function fillRow(rec, st, sc, i, pgm, pvw) {
    const isPgm = sc.id === pgm, isPvw = sc.id === pvw, shown = labelOf(st, sc);
    rec.index.textContent = String(i + 1);
    rec.index.title = i < 9 ? 'Key ' + (i + 1) + ' puts it in Preview' : '';
    if (rec.name.textContent !== nameOf(sc)) rec.name.textContent = nameOf(sc);
    rec.name.title = 'Click to rename (F2)';
    rec.meta.textContent = metaText(st, sc);
    rec.trans.textContent = transitionText(sc);
    const ic = iconFor(st, sc);
    if (rec.iconName !== ic) { rec.glyph.replaceChildren(ui.icon(ic)); rec.iconName = ic; }
    rec.el.classList.toggle('is-pgm', isPgm);
    rec.el.classList.toggle('is-pvw', isPvw && !isPgm);
    rec.el.setAttribute('aria-selected', String(isPvw));
    rec.tally.textContent = isPgm ? (ctx.channel === 'rehearsal' ? 'PGM · REH' : 'PGM') : isPvw ? 'PVW' : '';
    rec.tally.hidden = !isPgm && !isPvw;
    const can = Studio.canEdit(), editReason = can === true ? false : can;
    rec.arrange.title = sc.type === 'composed' ? 'Arrange the layers of ' + shown + ' in Preview' : scenePage(sc) ? 'Arrange the page of ' + shown + ' in Design' : 'Scene settings of ' + shown;
    rec.gear.title = 'Scene settings of ' + shown;
    rec.dup.title = 'Duplicate ' + shown + ' (Ctrl+D)';
    rec.del.title = isPgm ? shown + ' is on air: take another scene first' : 'Delete ' + shown + ' (Del)';
    [rec.arrange, rec.gear, rec.dup, rec.del].forEach(b => b.setAttribute('aria-label', b.title));
    ui.setSoftDisabled(rec.dup, editReason);
    ui.setSoftDisabled(rec.del, editReason || (isPgm ? 'On air' : false));
    // A scene that needs setup (page removed, no media chosen…) says so over its picture, like the strip's triangle.
    const prob = problemOf(st, sc);
    rec.el.classList.toggle('is-problem', !!prob);
    rec.warn.hidden = !prob;
    rec.warn.lastChild.textContent = prob;
    rec.el.setAttribute('aria-label', labelOf(st, sc) + ', ' + metaText(st, sc) + (prob ? ', needs setup: ' + prob : '') + (isPgm ? ', on air' : '') + (isPvw ? ', in Preview' : ''));
    rec.el.title = labelOf(st, sc) + ' · ' + transitionText(sc) + (prob ? '\nNeeds setup: ' + prob + ' (Scene settings)' : '') + '\nClick: Preview · Double-click: Take · F2: Rename · Right-click: options';
  }
  function paintList() {
    const P = L.panels.scenes; if (!P) return;
    const st = state(), scenes = st ? st.scenes : [];
    const pgm = st && st.settings.scene, pvw = pvwId();
    const want = new Set(scenes.map(s => s.id));
    const editing = L.renaming && L.renaming.isConnected ? L.renaming : null;
    L.painting = true;
    try {
      L.rows.forEach((rec, id) => { if (!want.has(id)) { if (L.io) L.io.unobserve(rec.el); rec.el.remove(); L.rows.delete(id); } });
      scenes.forEach((sc, i) => {
        let rec = L.rows.get(sc.id);
        if (!rec) { rec = makeRow(sc.id); L.rows.set(sc.id, rec); if (L.io) L.io.observe(rec.el); }
        if (P.list.children[i] !== rec.el) P.list.insertBefore(rec.el, P.list.children[i] || null);
        fillRow(rec, st, sc, i, pgm, pvw);
      });
    } finally { L.painting = false; }
    // A rename in progress keeps its field and its focus when another screen reorders the scenes.
    if (editing && editing.isConnected && editing.ownerDocument.activeElement !== editing) editing.focus({ preventScroll: true });
    else if (editing && !editing.isConnected) L.renaming = null;
    const needs = st ? scenes.filter(sc => problemOf(st, sc)).length : 0;
    P.count.textContent = !st ? (ctx.project ? 'Loading…' : 'No project') : (scenes.length === 1 ? '1 scene' : scenes.length + ' scenes') + (needs ? ' · ' + needs + ' need' + (needs === 1 ? 's' : '') + ' setup' : '');
    P.count.classList.toggle('is-warn', !!needs);
    const can = Studio.canEdit();
    P.add.setDisabled(!st ? 'Open or create a project first.' : can === true ? false : can);
    // ↑ Import: a template as a new page with its scene, when Templates can add one (the templates kit).
    P.imp.hidden = !Studio.has('gallery.scene');
    if (P.imp.setDisabled) P.imp.setDisabled(!st ? 'Open or create a project first.' : can === true ? false : can);
    P.empty.hidden = !!(st && scenes.length);
    if (!P.empty.hidden) paintEmpty(P.empty, st);
    if (!L.roving || !L.rows.has(L.roving)) setRoving(pvw && L.rows.has(pvw) ? pvw : scenes[0] && scenes[0].id);
    scheduleThumbs();
  }
  /* The core's cover over the workspace while there is no record to show: 'loading' | 'service' | 'gone' | 'unpaired' |
     'first' | 'none', or null. It draws its message only on the Document panel, which the Show layout hides, so the
     Show panels read it and say the same thing (the service being down used to read as "No project"). */
  function coverKind() {
    const c = Studio.root && Studio.root.querySelector('[data-sg-cover="document"]');
    return c && !c.hidden ? c.dataset.kind || null : null;
  }
  function paintEmpty(host, st) {
    if (!st) {
      const kind = coverKind();
      const projectButtons = () => ui.el('div', 'sg-lv-empty-actions', null, [
        ui.button({ label: 'New project…', small: true, primary: true, onClick: () => Studio.run('project.new') }),
        ui.button({ label: 'Open…', small: true, onClick: () => Studio.run('project.open') })]);
      if (kind === 'service') host.replaceChildren(ui.el('p', 'sg-lv-empty-title', { text: 'The Signing service is not available' }),
        ui.el('p', '', { text: 'SHOWAVE Sign keeps every project in its own service on this computer. It is retrying now; your projects are safe.' }));
      else if (kind === 'gone') host.replaceChildren(ui.el('p', 'sg-lv-empty-title', { text: 'This project is no longer available' }), projectButtons());
      else if (kind === 'unpaired') host.replaceChildren(ui.el('p', 'sg-lv-empty-title', { text: 'This screen is not paired' }),
        ui.el('p', '', { text: 'Pair it from Sign › Inspector › Show › Devices on the operator computer.' }));
      else if (ctx.project || kind === 'loading') host.replaceChildren(ui.el('p', '', { text: 'Opening the project…' }));
      else host.replaceChildren(ui.el('p', '', { text: 'Open or create a project to run its show.' }), projectButtons());
      return;
    }
    host.replaceChildren(ui.el('p', '', { text: 'No scenes yet. Add one to put something on screen: a signing page, a showcase, a title card, a video or black.' }),
      ui.el('div', 'sg-lv-empty-actions', null, [ui.button({ icon: 'plus', label: 'Add a scene', small: true, primary: true, onClick: e => openAddMenu(e.currentTarget) })]));
  }
  function setRoving(id) {
    L.roving = id || null;
    L.rows.forEach((rec, rid) => { rec.el.tabIndex = rid === L.roving ? 0 : -1; rec.el.toggleAttribute('data-sg-focus', rid === L.roving); });
  }
  function onListKey(e) {
    const st = state(); if (!st || !st.scenes.length) return;
    if (e.target.closest && e.target.closest('.sg-lv-rename')) return;
    const row = e.target.closest && e.target.closest('.sg-lv-row'); if (!row) return;
    const i = idxOf(st, row.dataset.id), id0 = row.dataset.id;
    const mod = e.ctrlKey || e.metaKey;
    if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const r = moveScene(id0, i + (e.key === 'ArrowUp' ? -1 : 1));
      if (r && r.then) r.then(() => { const rec = L.rows.get(id0); if (rec) { setRoving(id0); rec.el.focus({ preventScroll: true }); rec.el.scrollIntoView({ block: 'nearest' }); } });
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); duplicateScene(id0); return; }
    // Shortcuts with Ctrl, Alt or Shift (Ctrl+Enter = Take, Ctrl+Shift+B = Fade to black…) belong to the core.
    if (mod || e.altKey || (e.shiftKey && e.key !== 'F10')) return;
    let n = -1;
    if (e.key === 'F2') { e.preventDefault(); startRename(id0); return; }
    // In a grid the arrows move in two directions (showave-scene-grid-2026-11-15); one column keeps Up and Down only.
    const cols = L.sceneGrid ? L.sceneGrid.columns() : 1;
    if (e.key === 'ArrowDown') n = Math.min(st.scenes.length - 1, i + cols);
    else if (e.key === 'ArrowUp') n = Math.max(0, i - cols);
    else if (e.key === 'ArrowRight' && cols > 1) n = Math.min(st.scenes.length - 1, i + 1);
    else if (e.key === 'ArrowLeft' && cols > 1) n = Math.max(0, i - 1);
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = st.scenes.length - 1;
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); arm(row.dataset.id); return; }
    else if (e.key === 'Delete') { e.preventDefault(); deleteScene(row.dataset.id); return; }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); const r = row.getBoundingClientRect(); openRowMenu(row.dataset.id, { x: r.left + 24, y: r.bottom - 4, doc: row.ownerDocument }); return; }
    if (n < 0) return;
    e.preventDefault();
    const id = st.scenes[n].id, rec = L.rows.get(id);
    if (rec) { setRoving(id); rec.el.focus({ preventScroll: true }); rec.el.scrollIntoView({ block: 'nearest' }); }
    arm(id);
  }
  function arm(id) {
    const a = scenesApi();
    if (!a || typeof a.armPvw !== 'function') { ctx.toast('The Scenes panel is not loaded.', { kind: 'warn' }); return false; }
    if (a.pvw() !== id) a.armPvw(id);
    return true;
  }
  function takeScene(id) {
    const st = state(); if (!st) return;
    if (st.settings.scene === id) { ctx.toast(labelOf(st, M.scene(st, id)) + ' is already on air.'); return; }
    if (arm(id)) Studio.run('show.take');
  }
  function sceneSettings(id) {
    if (id) Studio.select({ kind: 'scene', id }, { source: 'live' });
    if (Studio.has('inspector.reveal')) Studio.run('inspector.reveal', { tab: 'show', section: 'scene', flash: true });
  }
  /* Arrange, as on Broadcast's tiles: a composed scene goes to Preview with its layers in Inspector › Show; a scene with a
     page opens that page in Design; any other scene opens its settings. */
  function arrangeScene(id) {
    const st = state(), sc = st && M.scene(st, id); if (!sc) return;
    if (sc.type === 'composed') {
      arm(id);
      if (!revealPanel(PANEL_TYPES.layer.id) && Studio.has('inspector.reveal')) Studio.run('inspector.reveal', { tab: 'show', section: 'compose-layers', flash: true });
      return;
    }
    if (scenePage(sc)) { editPage(id); return; }
    sceneSettings(id);
  }
  function editPage(id) {
    const st = state(), sc = st && M.scene(st, id), page = scenePage(sc);
    if (!page) {
      // Say so before leaving the Show layout (a removed page has nothing to edit; its scene can choose another).
      if (sc) ctx.toast(labelOf(st, sc) + ' has no page to edit. Choose its page in Inspector › Show › Scene.', { action: { label: 'Scene settings', run: () => sceneSettings(id) } });
      return;
    }
    setLayout('design', { user: true });
    Studio.setPage(page);
  }
  /* Inline rename on the row (F2 or the row menu); Enter or leaving the field saves, Esc leaves it as it was. */
  function startRename(id) {
    const rec = L.rows.get(id), st = state(), sc = st && M.scene(st, id);
    if (!rec || !sc || rec.el.classList.contains('is-renaming')) return;
    const can = Studio.canEdit();
    if (can !== true) { ctx.toast(can, { kind: 'warn' }); return; }
    const was = nameOf(sc);
    const input = ui.el('input', 'sg-input sg-lv-rename', { type: 'text', maxlength: '80', spellcheck: 'false', 'aria-label': 'Scene name' });
    input.value = was;
    rec.name.hidden = true;
    rec.name.after(input);
    rec.el.classList.add('is-renaming');
    let done = false;
    // refocus: Enter and Esc return to the row; leaving by a click keeps the focus where the click went.
    const finish = (save, refocus) => {
      if (done) return;
      done = true;
      L.renaming = null;
      const v = input.value.trim().slice(0, 80);
      input.remove();
      rec.name.hidden = false;
      rec.el.classList.remove('is-renaming');
      if (refocus && rec.el.isConnected) rec.el.focus({ preventScroll: true });
      if (save && v && v !== was) sceneOp(id, ['name'], v, 'Rename scene: ' + v).then(r => { if (!r || !r.ok) paintList(); });
    };
    input.addEventListener('keydown', e => {
      // Ctrl+Enter (Take), Ctrl+Shift+B (Fade to black) and Ctrl+S still reach the core; Ctrl+Enter also saves the name.
      if (e.ctrlKey || e.metaKey) { if (e.key === 'Enter') finish(true, true); return; }
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true, true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false, true); }
    });
    // A row moved by another screen's change (paintList) blurs the field for a moment: that is not the operator leaving.
    input.addEventListener('blur', () => { if (!L.painting) finish(true, false); });
    L.renaming = input;
    ['click', 'dblclick', 'pointerdown', 'contextmenu'].forEach(t => input.addEventListener(t, e => e.stopPropagation()));
    input.focus();
    input.select();
  }
  function openAddMenu(anchor) {
    const items = TYPE_ORDER.filter(t => SS.SCENE_TYPES[t]).map(t => ({ label: SS.SCENE_TYPES[t].label, detail: SS.SCENE_TYPES[t].detail, icon: TYPE_ICON[t], cmd: 'insert.scene', arg: t }));
    // Your own scene, built like a SHOWAVE Broadcast scene (compose module), and a scene from a template (gallery).
    const more = [];
    if (SS.SCENE_TYPES.composed && composeApi()) more.push({ label: 'Composed scene', detail: SS.SCENE_TYPES.composed.detail, icon: TYPE_ICON.composed, cmd: 'insert.scene', arg: 'composed' });
    if (Studio.has('gallery.scene')) more.push({ label: 'From a template…', detail: 'A template becomes a new page and a scene that shows it', icon: 'file', run: () => Studio.run('gallery.scene') });
    if (more.length) items.push({ sep: true }, ...more);
    ui.menu(anchor, items, { className: 'sg-lv-add-menu' });
  }
  function openRowMenu(id, at) {
    const st = state(), sc = st && M.scene(st, id); if (!sc) return;
    const i = idxOf(st, id), onAir = st.settings.scene === id, can = Studio.canEdit();
    const editReason = can === true ? false : can;
    ui.menu(at, [
      { header: labelOf(st, sc) },
      { label: 'Take now', icon: 'play', disabled: onAir ? 'On air' : online() ? false : 'Offline', run: () => takeScene(id) },
      { label: 'Put in Preview', disabled: pvwId() === id ? 'Already in Preview' : false, run: () => arm(id) },
      { sep: true },
      { label: 'Scene settings…', icon: 'sliders', run: () => sceneSettings(id) },
      { label: 'Edit page in Design', icon: 'edit', disabled: scenePage(sc) ? false : 'This scene has no page to edit', run: () => editPage(id) },
      ...(sc.type === 'composed' && composeApi() && composeApi().openInBroadcast ? [{ label: 'Open in Broadcast', icon: 'layers', run: () => composeApi().openInBroadcast(id) }] : []),
      { sep: true },
      { label: 'Rename', kbd: 'F2', disabled: editReason, run: () => startRename(id) },
      { label: 'Move up', kbd: 'Alt+↑', disabled: editReason || (i === 0 ? 'Already first' : false), run: () => moveScene(id, i - 1) },
      { label: 'Move down', kbd: 'Alt+↓', disabled: editReason || (i === st.scenes.length - 1 ? 'Already last' : false), run: () => moveScene(id, i + 1) },
      { label: 'Duplicate', icon: 'duplicate', kbd: 'Ctrl+D', disabled: editReason, run: () => duplicateScene(id) },
      { label: 'Delete', icon: 'remove', kbd: 'Del', disabled: editReason || (onAir ? 'Take another scene first' : false), run: () => deleteScene(id) }
    ]);
  }
  /* Scene edits: the same design ops (and conflict guards) as the Scenes strip, so Undo works across both layouts. */
  function uniqueName(st, base) {
    const names = new Set(st.scenes.map(s => (s.name || '').trim().toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    for (let n = 2; n < 10000; n++) { const t = base + ' ' + n; if (!names.has(t.toLowerCase())) return t; }
    return base;
  }
  function writeScenes(label, list) {
    const st = state();
    return ctx.commit(label, [OPS.set(['scenes'], list)], { require: [{ path: ['scenes'], eq: st.scenes }], conflictText: CONFLICT_EDIT })
      .then(r => { if (!r.ok) paintList(); return r; });
  }
  function moveScene(id, to) {
    const st = state(), from = idxOf(st, id); if (from < 0) return;
    const list = st.scenes.slice(), sc = list.splice(from, 1)[0];
    to = U.clamp(to, 0, list.length);
    if (to === from) return;
    list.splice(to, 0, sc);
    return writeScenes('Move scene: ' + nameOf(sc), list);
  }
  function duplicateScene(id) {
    const st = state(), i = idxOf(st, id); if (i < 0) return;
    const copy = U.clone(st.scenes[i]);
    copy.id = U.uid('c');
    copy.name = uniqueName(st, nameOf(st.scenes[i]) + ' copy');
    const list = st.scenes.slice();
    list.splice(i + 1, 0, copy);
    return writeScenes('Duplicate scene: ' + nameOf(st.scenes[i]), list).then(r => { if (r && r.ok) arm(copy.id); return r; });
  }
  function deleteScene(id) {
    const st = state(), i = idxOf(st, id); if (i < 0) return;
    const rec = L.rows.get(id);
    if (id === st.settings.scene) { ctx.toast('Take another scene first.', { kind: 'warn' }); if (rec) ui.shake(rec.el); return; }
    const sc = st.scenes[i], shown = labelOf(st, sc), label = 'Delete scene: ' + nameOf(sc);
    return ctx.commit(label, [OPS.del(['scenes', i])], { require: [{ path: ['scenes', i, 'id'], eq: id }], conflictText: CONFLICT_EDIT }).then(r => {
      if (!r.ok) return r;
      Studio.announce('Deleted ' + shown + '.');
      ctx.toast('Deleted ' + shown + '.', { action: { label: 'Undo', run: () => { if (Studio.undoState.undoLabel === label) Studio.undo(); else ctx.toast("Can't undo: something else changed since.", { kind: 'warn' }); } } });
      const next = state() && state().scenes[Math.min(i, state().scenes.length - 1)];
      if (next && L.rows.get(next.id)) { setRoving(next.id); L.rows.get(next.id).el.focus({ preventScroll: true }); }
      return r;
    });
  }

  /* ---- thumbnails (drawn by the scenes module's compositor: each row is the output in small) ---- */
  function thumbApi() { const a = scenesApi(); return a && a.thumb && typeof a.thumb.draw === 'function' ? a.thumb : null; }
  function scheduleThumbs(now) {
    if (L.thumbTimer || !showing()) return;
    const wait = now ? 0 : Math.max(0, THUMB_THROTTLE_MS - (Date.now() - L.thumbLast));
    L.thumbTimer = setTimeout(runThumbs, wait);
  }
  function runThumbs() {
    L.thumbTimer = 0; L.thumbLast = Date.now();
    const api = thumbApi(), st = state(), s = store();
    if (!st || !s || !showing()) return;
    if (!api) { L.rows.forEach(rec => rec.thumb.classList.remove('has-picture')); return; }
    const o = outputOf(st), dpr = Math.min(2, window.devicePixelRatio || 1);
    // A tile's picture fills its tile (16:9 box, the output's own aspect inside it): the dock's width in Large, a grid
    // cell or a list thumbnail otherwise (showave-scene-grid-2026-11-15).
    const sp = L.panels.scenes, th = sp && sp.list.querySelector('.sg-lv-thumb'), lw = sp && sp.list.clientWidth;
    const tw = th && th.clientWidth ? Math.min(480, th.clientWidth) : lw ? Math.max(THUMB.w, Math.min(480, lw - 18)) : 240;
    const css = contain(tw, Math.round(tw * 9 / 16), o.w / o.h), W = Math.round(css.w * dpr), H = Math.round(css.h * dpr);
    const memo = {};
    st.scenes.forEach(sc => {
      const rec = L.rows.get(sc.id);
      if (!rec || !rec.visible) return;
      let key;
      try { key = api.key(st, sc, W, H, memo); } catch (e) { key = Math.random(); }
      if (key === rec.key) return;
      const token = rec.token = {};
      api.assets(s, st, sc).then(a => {
        if (rec.token !== token || store() !== s) return;
        const now = state(), live = now && M.scene(now, sc.id);
        if (!live) return;
        rec.canvas.style.width = css.w + 'px'; rec.canvas.style.height = css.h + 'px';
        // A composed row shows its picture once Broadcast has painted it (its icon until then).
        try { api.draw(rec.canvas, now, live, a, W, H); rec.key = key; const cm = composeApi(); rec.thumb.classList.toggle('has-picture', live.type !== 'composed' || !!(cm && cm.painted && cm.painted(live))); }
        catch (e) { console.error('[Signing] scene thumbnail failed', e); }
      });
    });
  }

  /* ================================================================ panel: Preview */
  function buildPreview() {
    const root = ui.el('div', 'sg-lv sg-root sg-lv-monpanel is-pvw');
    const mon = ui.el('div', 'sg-lv-monitor', { 'data-preserve-typography': '', role: 'img', tabindex: '-1', 'data-sg-focus': '', 'aria-label': 'Preview monitor' });
    const empty = ui.el('div', 'sg-lv-mon-empty', { text: 'Pick a scene in Scenes to see it here before it goes on air.' });
    const safe = ui.el('div', 'sg-lv-safe', { 'aria-hidden': 'true', hidden: true }, [ui.el('span', 'sg-lv-safe-action'), ui.el('span', 'sg-lv-safe-title'), ui.el('span', 'sg-lv-safe-cross')]);
    // Scene layers ("sources") are edited right on the picture (openlive-signing-sceneedit.js).
    const sxHost = ui.el('div', 'sg-sx-host');
    mon.append(empty, safe, sxHost);
    mon.addEventListener('dblclick', () => { const id = pvwId(); if (id) takeScene(id); });
    const plate = ui.plate('pvw'); plate.classList.add('sg-lv-foot-plate');
    const name = ui.el('span', 'sg-lv-foot-name', { text: 'Nothing in Preview' });
    const prev = footButton('previous', 'Previous scene into Preview', () => Studio.run('show.pvwPrev'), { kbd: '[' });
    const next = footButton('next', 'Next scene into Preview', () => Studio.run('show.pvwNext'), { kbd: ']' });
    const safeBtn = footButton('frame', 'Safe areas', () => { safe.hidden = !safe.hidden; safeBtn.setAttribute('aria-pressed', String(!safe.hidden)); });
    safeBtn.setAttribute('aria-pressed', 'false');
    const settings = footButton('sliders', 'Scene settings', () => sceneSettings(pvwId()));
    const edit = footButton('edit', 'Edit this page in the Design layout', () => editPage(pvwId()), { text: 'Edit' });
    const addBtn = footButton('plus', 'Add a source to this scene: an image, text or a shape', () => openSourceMenu(addBtn), { text: 'Add' });
    // Elements, as on Broadcast's Preview (signing-ctools-2026-11-17): Broadcast's design library for the scene of sources in Preview.
    const elements = footButton('image', 'Elements: photos, your images, shapes and icons', () => { const cm = composeApi(); if (cm && typeof cm.openElements === 'function') cm.openElements(); }, { text: 'Elements' });
    const res = ui.el('span', 'sg-lv-foot-res');
    const foot = ui.el('div', 'sg-lv-foot', null, [plate, name, ui.el('span', 'sg-lv-spacer'),
      ui.el('span', 'sg-lv-foot-tools', { role: 'group', 'aria-label': 'Preview tools' }, [addBtn, elements, prev, next, safeBtn, settings, edit]), res]);
    root.append(mon, foot);
    L.panels.preview = { root, mon, empty, safe, plate, name, prev, next, settings, edit, res, sxHost, addBtn, elements };
    if (L.sx) { try { L.sx.dispose(); } catch (e) { /* replaced */ } L.sx = null; }
    if (L.sxDropOff) { try { L.sxDropOff(); } catch (e) { /* replaced */ } L.sxDropOff = null; }
    if (SS.SceneEditor) {
      try {
        L.sx = new SS.SceneEditor({ host: sxHost, ui, toast: (m, o) => ui.toast(m, o), sceneId: () => pvwId(),
          preview: d => setPvwDraft(d), onReplace: l => pickSourceImage(addBtn, { replace: l }) });
      } catch (e) { console.error('[Signing] scene editor failed', e); }
    }
    if (ui.dropZone) L.sxDropOff = ui.dropZone(mon, { accept: sxAccept, label: sxLabel, onDrop: sxDrop });
    return root;
  }
  function paintPreview() {
    const P = L.panels.preview; if (!P) return;
    const st = state(), id = pvwId(), sc = st && id ? M.scene(st, id) : null;
    P.root.classList.toggle('is-empty', !sc);
    P.empty.hidden = !!sc;
    const kind = !st ? coverKind() : null;
    P.empty.textContent = !st ? (kind === 'service' ? 'The Signing service is not available. Retrying…' : kind === 'loading' || ctx.project ? 'Opening the project…' : 'No project is open.')
      : st.scenes.length ? 'Pick a scene in Scenes to see it here before it goes on air.' : 'Add a scene to start.';
    P.plate.hidden = !sc;
    const prob = problemOf(st, sc);
    P.name.textContent = sc ? labelOf(st, sc) + (prob ? ' · ' + prob : '') : 'Nothing in Preview';
    P.name.classList.toggle('is-empty', !sc);
    P.name.classList.toggle('is-warn', !!prob);
    P.name.title = sc ? labelOf(st, sc) + ' · ' + metaText(st, sc) + ' · ' + transitionText(sc) + (prob ? '\nNeeds setup: ' + prob : '') : '';
    P.mon.setAttribute('aria-label', 'Preview monitor: ' + (sc ? labelOf(st, sc) : 'empty'));
    P.mon.title = sc ? 'Preview: what Take puts on air. Click a source to edit it; double-click empty space to take the scene.' : '';
    // Scene layers belong to Sign's ready-made scenes; a composed scene takes its sources in the Sources dock, where
    // SHOWAVE Broadcast's own stage edits them on this monitor.
    const composed = !!(sc && sc.type === 'composed');
    P.sxHost.hidden = composed;
    P.addBtn.setDisabled(!sc ? 'Pick a scene first' : composed ? 'A composed scene takes its sources in the Sources dock' : false);
    if (P.elements) P.elements.setDisabled(!sc ? 'Pick a scene first' : !composed ? 'Elements go into a scene of sources: add a source to this scene first' : false);
    if (L.sx && !composed) L.sx.sync();
    const n = st ? st.scenes.length : 0, i = idxOf(st, id);
    P.prev.setDisabled(!n ? 'No scenes yet' : i <= 0 ? 'This is the first scene' : false);
    P.next.setDisabled(!n ? 'No scenes yet' : i === n - 1 ? 'This is the last scene' : false);
    P.settings.setDisabled(sc ? false : 'Pick a scene first');
    P.edit.setDisabled(!sc ? 'Pick a scene first' : scenePage(sc) ? false : 'This scene has no page to edit');
    const o = outputOf(st);
    P.res.textContent = st ? o.w + ' × ' + o.h : '—';
    P.res.title = st ? 'Output ' + o.w + ' × ' + o.h + ' px (' + aspectText(o) + ')' : '';
    if (sc && sc.type === 'composed') { P.res.textContent = '1920 × 1080'; P.res.title = 'Composed scenes are shown by SHOWAVE Broadcast at 1920 × 1080.'; }
  }
  function progSize(box, st) {
    const a = scenesApi(), dpr = Math.min(3, window.devicePixelRatio || 1);
    if (a && typeof a.programmeSize === 'function') return a.programmeSize(box, st, dpr);
    const o = outputOf(st), fit = contain(Math.max(1, box.w), Math.max(1, box.h), o.w / o.h);
    let W = Math.round(fit.w * dpr), H = Math.round(fit.h * dpr);
    if (W > o.w || H > o.h) { W = o.w; H = o.h; }
    return { css: fit, W, H };
  }
  function disposePvw() {
    if (L.pvwStage) { L.pvwStage.dispose(); L.pvwStage = null; }
    if (L.pvwP) { try { L.pvwP.dispose(); } catch (e) { /* closing */ } L.pvwP.el.remove(); L.pvwP = null; }
    L.pvwFor = null; L.pvwSize = '';
  }
  function rebuildPvw() {
    const P = L.panels.preview, s = store(), id = pvwId(), on = Studio.active !== false && panelOn('preview');
    // A composed scene is painted by SHOWAVE Broadcast (the compose module's monitor, with its stage over the picture).
    const pv = s && s.state && id ? M.scene(s.state, id) : null, cm = composeApi();
    const kind = pv && pv.type === 'composed' && cm && cm.previewMonitor ? 'compose' : 'sign';
    if (L.pvwP && L.pvwFor === id && L.pvwP.store === s && on && L.pvwKind === kind) { sizePvw(); paintPreview(); return; }
    disposePvw();
    paintPreview();
    // The Preview renders only while its panel is on screen (a hidden panel holds no compositor).
    if (!P || !s || !id || !on || !SS.Programme) return;
    const a = scenesApi();
    const make = a && typeof a.makeProgramme === 'function' ? a.makeProgramme : (o => new SS.Programme(o));
    const sz = progSize({ w: P.mon.clientWidth || 320, h: P.mon.clientHeight || 180 }, s.state);
    try { L.pvwP = kind === 'compose' ? cm.previewMonitor({ store: s, scene: id, width: sz.W, height: sz.H }) : make({ store: s, follow: 'scene', scene: id, audio: false, advance: false, width: sz.W, height: sz.H }); }
    catch (e) { console.error('[Signing] preview monitor failed', e); return; }
    L.pvwFor = id; L.pvwKind = kind;
    // Scene layers on the Preview: a gesture's live draft replaces the scene this monitor draws (not on a composed
    // scene, which SHOWAVE Broadcast paints).
    if (kind !== 'compose' && L.pvwP.stateChanged) {
      const P0 = L.pvwP, base = P0.stateChanged.bind(P0);
      P0.stateChanged = (st, meta) => { base(st, meta); if (L.pvwDraft && P0.cur && P0.cur.id === L.pvwDraft.id) { P0.cur.scene = L.pvwDraft; P0.dirty = true; } };
    }
    L.pvwP.el.classList.add('sg-lv-mon-canvas');
    L.pvwP.el.setAttribute('aria-hidden', 'true');
    P.mon.prepend(L.pvwP.el);
    if (L.pvwP.overlay) P.mon.append(L.pvwP.overlay);
    L.pvwAt = 0;
    sizePvw();
    stagePvw();
    kick();
  }
  /* Signature fields on the Preview (sign-positioning-2026-11-14): when the scene in Preview shows a page (Signing or
     Showcase), its fields can be moved right there with the same handles and floating bar as on the canvas. Only over
     the monitor, never in the picture: nothing of it reaches the output, and a move changes the record once, when the
     drag ends. The page on air stays locked unless it is unlocked (Lock on air). */
  function stagePvw() {
    const P = L.panels.preview, st = state(), id = pvwId(), sc = st && id ? M.scene(st, id) : null;
    const want = !!(P && L.pvwP && L.pvwKind === 'sign' && SS.FieldStage && sc && (sc.type === 'signing' || sc.type === 'showcase') && sc.page && M.page(st, sc.page) && !(sc.look && sc.look.paper === false));
    if (!want) { if (L.pvwStage) { L.pvwStage.dispose(); L.pvwStage = null; } return; }
    if (L.pvwStage) { L.pvwStage.layout(); return; }
    const scene = () => { const s = state(), i = pvwId(); return s && i ? M.scene(s, i) : null; };
    L.pvwStage = new SS.FieldStage({ host: P.mon, compact: true,
      state: () => state(),
      pageId: () => { const s = scene(); return s && (s.type === 'signing' || s.type === 'showcase') ? s.page : null; },
      pageRect: () => {
        const s = state(), sc2 = scene(), c = L.pvwP && L.pvwP.el;
        if (!s || !sc2 || !c) return null;
        const g = SS.compose.sceneGeometry(s, sc2), k = (parseFloat(c.style.width) || c.clientWidth) / g.w;
        const x0 = parseFloat(c.style.left) || 0, y0 = parseFloat(c.style.top) || 0;
        return { x: x0 + g.page.x * k, y: y0 + g.page.y * k, w: g.page.w * k, h: g.page.h * k };
      },
      commit: (label, ops) => Studio.commit(label, ops),
      lock: (s, x) => Studio.lockReason([OPS.set(['signers', x.id, 'marker'], x.marker)]) || '',
      arrange: Studio.arrange,
      onSelect: ids => { if (ids.length) Studio.select({ kind: 'field', ids, id: ids[0] }, { source: 'preview' }); },
      notify: (m, kind) => ui.toast(m, { kind: kind || 'info' }),
      subscribe: fn => Studio.on('state', fn) });
  }
  function sizePvw() {
    const P = L.panels.preview; if (!P || !L.pvwP) return;
    const box = { w: P.mon.clientWidth, h: P.mon.clientHeight };
    if (!box.w || !box.h) return;
    const sz = progSize(box, state()), key = [box.w, box.h, sz.W, sz.H].join('x');
    const c = L.pvwP.el;
    c.style.width = sz.css.w + 'px'; c.style.height = sz.css.h + 'px';
    c.style.left = Math.round((box.w - sz.css.w) / 2) + 'px'; c.style.top = Math.round((box.h - sz.css.h) / 2) + 'px';
    // The safe-area guides follow the picture, not the monitor box.
    Object.assign(P.safe.style, { width: sz.css.w + 'px', height: sz.css.h + 'px', left: c.style.left, top: c.style.top });
    if (L.pvwP.overlay) Object.assign(L.pvwP.overlay.style, { width: sz.css.w + 'px', height: sz.css.h + 'px', left: c.style.left, top: c.style.top });
    if (L.sx) L.sx.place({ left: parseFloat(c.style.left) || 0, top: parseFloat(c.style.top) || 0, width: sz.css.w, height: sz.css.h });
    if (L.pvwSize !== key) { L.pvwSize = key; L.pvwP.setSize(sz.W, sz.H); }
    if (L.pvwStage) L.pvwStage.layout();
  }

  /* ---- scene layers on the Preview ---- */
  function setPvwDraft(draft) {
    L.pvwDraft = draft || null;
    const P = L.pvwP;
    if (!P || !P.cur) return;
    const st = state();
    P.cur.scene = draft && P.cur.id === draft.id ? draft : (st && P.cur.id ? M.scene(st, P.cur.id) || P.cur.scene : P.cur.scene);
    P.dirty = true;
    kick();
  }
  function sourceEditReason(st, id) { return SS.sceneLayers.editReason(st, id); }
  /* Where a new signatory goes: never over another signatory, and never over a place where someone signs on the page
     (it could not be picked up there: the page's handles are in front). Beside the page when there is room (left, then
     right, from the foot up, in white ink on the scene); else the first free place of a grid, foot row first, then the
     top and the middle, in ink that reads on what is behind it (navy on the page, white beside it).
     -> {x, y, w, h, ink} in shares of the output, or null when the scene is gone. */
  function signatorySpot(sceneId) {
    const st = state(), sc = st && M.scene(st, sceneId);
    if (!sc) return null;
    const taken = (sc.layers || []).filter(l => l && l.type === 'signature');
    const paper = (sc.type === 'signing' || sc.type === 'showcase') && (sc.look || {}).paper !== false;
    const g = paper && SS.compose && typeof SS.compose.sceneGeometry === 'function' ? SS.compose.sceneGeometry(st, sc) : null;
    const page = g && g.page && g.w > 0 && g.h > 0 ? { x: g.page.x / g.w, y: g.page.y / g.h, w: g.page.w / g.w, h: g.page.h / g.h } : null;
    const meet = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    const fields = page && typeof M.fieldsOn === 'function' && typeof SS.compose.boxRect === 'function' ? M.fieldsOn(st, sc.page).map(s => {
      const r = SS.compose.boxRect(s.marker, g.page);
      return { x: r.x / g.w - 0.01, y: r.y / g.h - 0.01, w: r.w / g.w + 0.02, h: r.h / g.h + 0.02 };
    }) : [];
    const list = [];
    if (page) {
      const bands = [[0, page.x], [page.x + page.w, 1 - page.x - page.w]].filter(b => b[1] >= 0.16);
      if (bands.length) {
        const w = Math.min(0.26, Math.min.apply(null, bands.map(b => b[1] - 0.03))), h = Math.min(0.3, w * (g.w / g.h) / 1.65);
        for (let y = 0.92 - h; y >= 0.05; y -= h + 0.04) bands.forEach(b => list.push({ x: b[0] + (b[1] - w) / 2, y, w, h, ink: '#FFFFFF' }));
      }
    }
    [0.64, 0.06, 0.34].forEach(y => { for (let c = 0; c < 3; c++) {
      const p = { x: 0.06 + c * 0.31, y, w: 0.26, h: 0.28 };
      p.ink = page && meet(p, page) > 0.5 * p.w * p.h ? '#14264A' : '#FFFFFF';
      list.push(p);
    } });
    const onOne = p => taken.some(l => meet(l, p) > 0.3 * p.w * p.h);
    return list.find(p => !onOne(p) && !fields.some(f => meet(f, p) > 0)) || list.find(p => !onOne(p)) || list[taken.length % list.length];
  }
  /* One signatory's source in a scene, then its settings in the Inspector (Signatory, Ink, Name and role under it). */
  function placeSignatory(sceneId, signer, label) {
    const p = signatorySpot(sceneId);
    if (!p) return Promise.resolve({ ok: false, error: 'The scene is gone.' });
    return SS.sceneLayers.add(sceneId, SS.newSceneLayer('signature', { name: label, props: {
      signer, caption: 'name-title', ink: p.ink, captionColor: p.ink, captionFont: 'elegant', x: p.x, y: p.y, w: p.w, h: p.h } })).then(r => {
      if (r && r.ok && Studio.has('inspector.reveal')) setTimeout(() => Studio.run('inspector.reveal', { tab: 'show', section: 'sceneLayers', flash: true }), 60);
      return r;
    });
  }
  function signatoryItems(st, sc, id, dis) {
    // A scene of a page from a template offers that page's own signatories (sign-template-people-2026-11-23).
    const people = sc && sc.page && M.page(st, sc.page) && M.signersFor ? M.signersFor(st, sc.page) : M.list(st);
    if (!people.length) return [];
    return people.map(s => ({ label: M.displayName(st, s), icon: 'signing', detail: s.title || 'Their signature, name and role', disabled: dis,
      run: () => placeSignatory(id, s.id, 'Signatory · ' + M.displayName(st, s)) })).concat(
      [{ label: 'Whoever signs now', icon: 'signing', detail: 'The one signing, else the next', disabled: dis, run: () => placeSignatory(id, 'current', 'Signing now') }]);
  }
  // The same people for the Sources dock's Add source (compose), on a ready-made scene.
  SS.signatorySourceItems = (st, sc) => signatoryItems(st, sc, sc.id, SS.sceneLayers.editReason(st, sc.id));
  function openSourceMenu(anchor) {
    const st = state(), id = pvwId(), sc = st && id ? M.scene(st, id) : null;
    if (!sc) { ui.toast('Pick a scene first.', { kind: 'info' }); return; }
    const dis = sourceEditReason(st, id);
    const add = kind => () => SS.sceneLayers.add(id, SS.newSceneLayer(kind));
    ui.menu(anchor, [
      { header: 'Add to ' + labelOf(st, sc) },
      { label: 'Image…', icon: 'image', detail: 'From this project or a file', disabled: dis, run: () => pickSourceImage(anchor) },
      { label: 'Text', icon: 'text', detail: 'A headline, a name, a line of words', disabled: dis, run: add('text') },
      { sep: true },
      { label: 'Rectangle', disabled: dis, run: add('rect') },
      { label: 'Ellipse', disabled: dis, run: add('ellipse') },
      { label: 'Line', disabled: dis, run: add('line') }
    ].concat((() => { const own = signatoryItems(st, sc, id, dis); return own.length ? [{ sep: true }, { header: 'Signatories' }].concat(own) : []; })()), { className: 'sg-lv-add-menu' });
  }
  // A thumbnail grid of the project's images, and Import… for a new file (shared with the Inspector).
  function pickSourceImage(anchor, o) { SS.sceneLayers.pickImage(anchor, Object.assign({ sceneId: pvwId() }, o || {})); }
  function uploadThen(f, then) { SS.sceneLayers.upload(f, then); }
  function sxAccept(info) {
    const st = state(), id = pvwId();
    if (!st || !id) return false;
    if (info.item) {
      if (info.item.type !== 'media') return false;
      const m = M.media(st, info.item.mediaId);
      if (!m) return false;
      if (m.kind !== 'image') return 'Only images go on a scene this way. A video plays as a scene of its own.';
    } else if (!info.hasFiles) return false;
    return sourceEditReason(st, id) || true;
  }
  function sxLabel(info) { return info.item ? 'Drop to place it on this scene' : 'Drop images to place them on this scene'; }
  function sxDrop(info, e) {
    const id = pvwId();
    if (!id) return;
    const c = L.pvwP && L.pvwP.el, r = c ? c.getBoundingClientRect() : null;
    const at = r && r.width ? { x: U.clamp((e.clientX - r.left) / r.width, 0, 1), y: U.clamp((e.clientY - r.top) / r.height, 0, 1) } : null;
    if (info.item && info.item.type === 'media') { SS.sceneLayers.add(id, SS.sceneLayers.imageLayer(state(), info.item.mediaId, at), 'Add an image to the scene'); return; }
    const images = (info.files || []).filter(f => /^image\//.test(f.type));
    if (!images.length) { ui.toast('Drop image files to place them on the scene.', { kind: 'warn' }); return; }
    images.forEach((f, i) => uploadThen(f, mid => SS.sceneLayers.add(id, SS.sceneLayers.imageLayer(state(), mid, at ? { x: U.clamp(at.x + i * 0.03, 0, 1), y: U.clamp(at.y + i * 0.03, 0, 1) } : null), 'Add an image to the scene')));
  }

  /* ================================================================ panels: T-fader and Transitions
     As in SHOWAVE Broadcast's Studio: the T-fader column between Preview and Programme holds TAKE, which sweeps through
     the transition like a T-bar, and the Transitions dock under the monitors holds Studio Mode, Cut or Fade with its
     time, Take, Next, Black and Celebrate, the on-air lamp, the time on air and the clock. Both panels show one set of
     parts (takeParts), painted by paintTake; either can be hidden or undocked. */
  function buildTake() {
    const p = takeParts();
    const root = ui.el('div', 'sg-lv sg-root sg-lv-take sg-lv-fader');
    const tfHost = ui.el('div', 'sg-lv-tf');                    // Broadcast's console: T-bar, meters, listen keys (signing-tfader-2026-11-17)
    root.append(p.flow, tfHost, p.take);
    L.panels.take = Object.assign({}, p, { root, tfHost, tf: null });
    return root;
  }
  function buildTransitions() {
    const p = takeParts();
    const root = ui.el('div', 'sg-lv sg-root sg-lv-transitions', { role: 'group', 'aria-label': 'Transitions' });
    root.append(p.studio,
      ui.el('div', 'sg-lv-take-group', { role: 'group', 'aria-label': 'Transition' }, [ui.el('span', 'sg-lv-tr-label', { text: 'Transition' }), p.trans, p.fade]),
      p.take2,
      ui.el('div', 'sg-lv-keys', { role: 'group', 'aria-label': 'Programme actions' }, [p.nextKey, p.black, p.celebrate]),
      ui.el('span', 'sg-lv-grow'),
      ui.el('div', 'sg-lv-tr-status', null, [p.lamp, p.elapsed, p.noScreen, p.look, p.clock]));
    L.panels.transitions = { root };
    return root;
  }
  /* Sources (Broadcast's Sources dock): the layers of the composed scene in Preview with + Add and Broadcast's own Add
     Source window, from the compose module; it is built once that module is mounted. */
  function buildSources() {
    const root = ui.el('div', 'sg-lv sg-root sg-lv-sources', { role: 'group', 'aria-label': 'Sources' });
    L.panels.sources = { root, dock: null };
    return root;
  }
  function paintSources() {
    const P = L.panels.sources, cm = composeApi();
    if (!P || P.dock) return;
    if (cm && typeof cm.sourcesDock === 'function') {
      P.root.replaceChildren();
      try { P.dock = cm.sourcesDock(P.root); } catch (e) { P.dock = null; }
      if (P.dock) return;
    }
    if (!P.root.firstChild) P.root.append(ui.el('div', 'sg-row-hint sg-lv-sources-off', { text: cm ? 'Preparing Sources…' : 'Sources need SHOWAVE Broadcast’s compose controls (this SHOWAVE version has none).' }));
  }
  /* Broadcast's Source tools and Layer inspector (signing-broadcast-docks-2026-11-17): their docks are drawn by the compose
     module (Broadcast's own modules, run by Broadcast); these are their panels, as Sources is. */
  function buildTools() {
    const root = ui.el('div', 'sg-lv sg-root sg-lv-tools', { role: 'group', 'aria-label': 'Source tools' });
    L.panels.tools = { root, part: null };
    return root;
  }
  function buildLayer() {
    const root = ui.el('div', 'sg-lv sg-root sg-lv-layer', { role: 'group', 'aria-label': 'Layer inspector' });
    L.panels.layer = { root, part: null };
    return root;
  }
  function paintPart(k, api, off) {
    const P = L.panels[k], cm = composeApi();
    if (!P || P.part) return;
    if (cm && typeof cm[api] === 'function') {
      P.root.replaceChildren();
      try { P.part = cm[api](P.root); } catch (e) { P.part = null; }
      if (P.part) return;
    }
    if (!P.root.firstChild) P.root.append(ui.el('div', 'sg-row-hint sg-lv-sources-off', { text: cm ? 'Preparing…' : off }));
  }
  function paintTools() { paintPart('tools', 'sourceTools', 'Source tools need SHOWAVE Broadcast’s compose controls (this SHOWAVE version has none).'); }
  function paintLayer() { paintPart('layer', 'layerPanel', 'The Layer inspector needs SHOWAVE Broadcast’s compose controls (this SHOWAVE version has none).'); }
  function takeParts() {
    if (L.takeParts) return L.takeParts;
    const lampText = ui.el('span', 'sg-lv-lamp-text', { text: 'STANDBY' });
    const lamp = ui.el('div', 'sg-lv-lamp', { role: 'status', 'aria-live': 'off' }, [ui.el('span', 'sg-lv-lamp-dot', { 'aria-hidden': 'true' }), lampText]);
    const clock = ui.el('time', 'sg-lv-clock', { title: 'Time on this computer' });
    // How long the scene on air has been up (from its take, on the service clock), and a warning when no audience
    // screen receives the programme (no audience window and no SHOWAVE source connected to this record).
    const elapsed = ui.el('span', 'sg-lv-elapsed', { title: 'Time since the scene on air was taken' });
    const noScreen = ui.el('span', 'sg-lv-noscreen', { hidden: true, text: 'No audience screen', title: 'No audience screen or SHOWAVE source is connected to this record. Open one in Outputs.' });
    const flow = ui.el('div', 'sg-lv-flow', { 'aria-hidden': 'true' }, [ui.plate('pvw', 'PVW'), arrowIcon(), ui.plate('pgm', 'PGM')]);
    flow.querySelectorAll('.sg-plate').forEach(p => p.classList.add('is-small'));
    const sub = ui.el('span', 'sg-lv-take-sub', { text: 'Ctrl+Enter' });
    const take = ui.el('button', 'btn sg-lv-take-btn', { type: 'button', 'data-sg-onair': '' }, [
      ui.el('span', 'sg-lv-take-sweep', { 'aria-hidden': 'true' }), ui.el('span', 'sg-lv-take-label', { text: 'TAKE' }), sub]);
    take.addEventListener('click', () => { if (!take.classList.contains('is-idle')) Studio.run('show.take'); });
    const trans = ui.seg({ className: 'sg-lv-trans', ariaLabel: 'Transition of the scene in Preview', value: 'fade', options: [
      { value: 'cut', label: 'Cut', title: 'Cut: the scene appears at once' },
      { value: 'fade', label: 'Fade', title: 'Fade: the scene crossfades in' }], onChange: v => setTransition(v) });
    const fade = ui.number({ value: 0.8, unit: 's', min: 0, max: 10, step: 0.1, decimals: 1, className: 'sg-lv-fade', ariaLabel: 'Fade time in seconds', onCommit: v => setFade(v) });
    fade.title = 'Fade time';
    const key = (iconNode, label, title, cmd, cls) => {
      const b = ui.el('button', 'btn sg-lv-key' + (cls ? ' ' + cls : ''), { type: 'button', title, 'aria-label': title, 'data-sg-onair': '' },
        [typeof iconNode === 'string' ? ui.icon(iconNode) : iconNode, ui.el('span', '', { text: label })]);
      b.addEventListener('click', () => { if (!ui.isOff(b)) Studio.run(cmd); });
      b.setDisabled = r => ui.setSoftDisabled(b, r);
      return b;
    };
    const nextKey = key('next', 'Next', 'Take the next scene', 'show.takeNext');
    const black = key('invisible', 'Black', 'Fade to black (Ctrl+Shift+B)', 'show.fadeToBlack', 'is-black');
    const celebrate = key(burstIcon(), 'Celebrate', 'Celebrate now on the live output', 'show.celebrate', 'is-celebrate');
    // Blackout or the line-up card on this computer's audience screens: said next to TAKE, where the operator looks.
    const look = ui.el('span', 'sg-lv-lookchip', { hidden: true });
    // Studio Mode as on Broadcast: Sign always shows Preview and Programme and takes from Preview, so it stays on.
    const studio = ui.el('button', 'btn sg-lv-studio on', { type: 'button', 'aria-pressed': 'true', title: 'Studio Mode: Preview and Programme. SHOWAVE Sign always takes from Preview.' }, [ui.el('span', '', { text: 'Studio Mode' })]);
    ui.setSoftDisabled(studio, 'SHOWAVE Sign always shows Preview and Programme');
    // Take in the Transitions dock, as Broadcast's transition key; TAKE in the T-fader column does the same.
    const take2 = ui.el('button', 'btn sg-lv-take2', { type: 'button', 'data-sg-onair': '' }, [ui.el('span', 'sg-lv-take2-label', { text: 'Take' })]);
    take2.addEventListener('click', () => { if (!take2.classList.contains('is-idle')) Studio.run('show.take'); });
    L.takeParts = { lamp, lampText, elapsed, noScreen, look, clock, flow, take, sub, trans, fade, nextKey, black, celebrate, studio, take2 };
    return L.takeParts;
  }
  function fmtElapsed(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + pad2(m) : String(m)) + ':' + pad2(s % 60);
  }
  function paintElapsed() {
    const P = L.panels.take; if (!P) return;
    const st = state(), s = store(), live = st && M.liveScene(st), cue = st && st.cue;
    const show = !!(live && cue && cue.scene === live.id && +cue.at > 0 && s);
    P.elapsed.hidden = !show;
    if (show) { const t = 'On air ' + fmtElapsed(s.now() - (+cue.at)); if (P.elapsed.textContent !== t) P.elapsed.textContent = t; }
  }
  // Connected screens that show this record's programme to the audience: audience windows and SHOWAVE sources.
  function audienceScreens() {
    const s = store(), list = (s && s.presence) || [];
    return list.filter(p => p && (p.role === 'output' || p.role === 'source')).length;
  }
  function takeState() {
    const st = state(), id = pvwId(), pvw = st && id ? M.scene(st, id) : null;
    if (!st) return { ok: false, reason: 'Open or create a project first.', short: 'No project' };
    if (!online()) return { ok: false, reason: 'Offline', short: 'Offline' };
    if (!pvw) return { ok: false, reason: st.scenes.length ? 'Pick a scene' : 'Add a scene first', short: 'Pick a scene' };
    if (pvw.id === st.settings.scene) return { ok: false, reason: 'Preview is on air', short: 'On air' };
    return { ok: true, scene: pvw };
  }
  const fading = () => L.fadeDur > 0 && performance.now() - L.fadeT0 < L.fadeDur * 1000;
  /* The T-fader (signing-tfader-2026-11-17): Broadcast's console from the compose module, built once that module is mounted. */
  function paintTFader(P) {
    const cm = composeApi();
    if (!P.tf && P.tfHost && cm && typeof cm.tfader === 'function') { try { P.tf = cm.tfader(P.tfHost); } catch (e) { P.tf = null; } }
    P.root.classList.toggle('has-tf', !!P.tf);
    if (P.tf) { try { P.tf.paint(); } catch (e) { /* at the next paint */ } }
  }
  function paintTake() {
    const P = L.panels.take; if (!P) return;
    paintTFader(P);
    const st = state(), ts = takeState(), live = st && M.liveScene(st), reh = ctx.channel === 'rehearsal';
    const f = fading();
    P.take.classList.toggle('on', ts.ok && !f);
    P.take.classList.toggle('is-idle', !ts.ok && !f);
    P.take.classList.toggle('is-fading', f);
    P.take.setAttribute('aria-disabled', String(!ts.ok));
    // A scene that needs setup can still be taken (the operator decides), but TAKE says what is missing.
    const prob = ts.ok ? problemOf(st, ts.scene) : '';
    P.take.classList.toggle('is-warn', !!prob && !f);
    if (!f) P.sub.textContent = ts.ok ? (prob || 'Ctrl+Enter') : ts.short;
    P.take.title = ts.ok ? 'Put ' + labelOf(st, ts.scene) + ' on air (Ctrl+Enter)' + (prob ? '. Needs setup: ' + prob : '') : 'Take: ' + ts.reason;
    P.take.setAttribute('aria-label', ts.ok ? 'Take ' + labelOf(st, ts.scene) + ' on air' + (prob ? ', needs setup: ' + prob : '') : 'Take, unavailable: ' + ts.reason);
    // The Transitions dock's Take says the transition it will run, as Broadcast's key says Cut or Fade.
    P.take2.classList.toggle('on', ts.ok && !f);
    P.take2.classList.toggle('is-idle', !ts.ok && !f);
    P.take2.classList.toggle('is-fading', f);
    P.take2.setAttribute('aria-disabled', String(!ts.ok));
    P.take2.title = P.take.title;
    P.take2.setAttribute('aria-label', P.take.getAttribute('aria-label'));
    const t2 = ts.ok ? 'Take · ' + (ts.scene.transition === 'cut' ? 'Cut' : 'Fade') : 'Take';
    if (P.take2.firstChild.textContent !== t2) P.take2.firstChild.textContent = t2;
    const kind = !st ? coverKind() : null;
    P.lamp.dataset.state = !st ? (kind === 'service' ? 'offline' : 'off') : !online() ? 'offline' : !live ? 'standby' : live.type === 'black' ? 'black' : reh ? 'rehearsal' : 'onair';
    P.lampText.textContent = !st ? (kind === 'service' ? 'OFFLINE' : kind === 'loading' || ctx.project ? 'OPENING' : 'NO PROJECT') : !online() ? 'OFFLINE' : !live ? 'STANDBY' : live.type === 'black' ? 'BLACK' : reh ? 'REHEARSAL' : 'ON AIR';
    P.lamp.title = !st ? (kind === 'service' ? 'The Signing service is not available. Retrying…' : 'No project is open') : !online() ? 'The Signing service is not connected' : live ? 'Programme: ' + labelOf(st, live) + (reh ? ' (rehearsal record)' : '') : 'Nothing is on air';
    P.noScreen.hidden = !(st && online() && live && live.type !== 'black' && !audienceScreens());
    const lk = st && Studio.audienceLook ? Studio.audienceLook() : null, lkOn = !!(lk && (lk.blackout || lk.lineup));
    P.look.hidden = !lkOn;
    if (lkOn) {
      const t = lk.blackout ? 'Audience blackout' : 'Line-up on screen';
      if (P.look.textContent !== t) P.look.textContent = t;
      P.look.dataset.kind = lk.blackout ? 'blackout' : 'lineup';
      P.look.title = (lk.blackout ? 'The audience screens of this computer are black' : 'The audience screens of this computer show the line-up card') + '. Turn it off in Outputs › Audience screen.';
    }
    paintElapsed();
    const id = pvwId(), pvw = st && id ? M.scene(st, id) : null, can = Studio.canEdit(), pi = idxOf(st, id);
    // The scene in Preview may be the one on air: its transition then follows the on-air lock, as in the Inspector.
    const lock = pvw && pi >= 0 && typeof Studio.lockReason === 'function' ? Studio.lockReason([OPS.set(['scenes', pi, 'transition'], 'cut')]) : null;
    const editReason = !pvw ? 'Pick a scene first' : can !== true ? can : lock || false;
    P.trans.setValue(pvw ? (pvw.transition === 'cut' ? 'cut' : 'fade') : 'fade');
    P.trans.setDisabled(editReason);
    P.fade.setValue(pvw ? (pvw.fade == null ? 0.8 : +pvw.fade) : 0.8);
    P.fade.setDisabled(editReason || (pvw && pvw.transition === 'cut' ? 'Cut has no fade time' : false));
    const nx = Studio.commandState('show.takeNext'), bl = Studio.commandState('show.fadeToBlack'), ce = Studio.commandState('show.celebrate');
    P.nextKey.setDisabled(nx.enabled ? false : nx.reason || 'Unavailable');
    P.black.setDisabled(bl.enabled ? false : bl.reason || 'Unavailable');
    P.celebrate.setDisabled(ce.enabled ? false : ce.reason || 'Unavailable');
  }
  function paintClock(now) {
    const P = L.panels.take; if (!P) return;
    const d = new Date(now || Date.now());
    const t = pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    if (P.clock.textContent !== t) { P.clock.textContent = t; P.clock.dateTime = t; }
  }
  function startFading(sc) {
    const P = L.panels.take;
    const dur = sc && sc.transition !== 'cut' ? Math.max(0, +sc.fade || 0) : 0;
    if (!(dur > 0.05) || !P) { L.fadeDur = 0; paintTake(); return; }
    L.fadeT0 = performance.now(); L.fadeDur = dur;
    P.take.style.setProperty('--sg-lv-fade', dur + 's');
    const sweep = P.take.querySelector('.sg-lv-take-sweep');
    sweep.style.animation = 'none'; void sweep.offsetWidth; sweep.style.animation = '';
    paintTake();
    kick();
  }
  function paintFading() {
    const P = L.panels.take; if (!P || !L.fadeDur) return;
    const left = L.fadeDur - (performance.now() - L.fadeT0) / 1000;
    if (left <= 0) { L.fadeDur = 0; paintTake(); return; }
    P.sub.textContent = fmtSec(Math.max(0.1, Math.ceil(left * 10) / 10));
  }
  function sceneOp(id, sub, value, label) {
    const st = state(), i = idxOf(st, id);
    if (i < 0) return Promise.resolve({ ok: false });
    return ctx.commit(label, [OPS.set(['scenes', i].concat(sub), value)], { require: [{ path: ['scenes', i, 'id'], eq: id }], conflictText: CONFLICT_EDIT });
  }
  // A refused change (on-air lock, conflict, offline) puts the controls back to what the record says.
  function setTransition(v) { const id = pvwId(); if (id) sceneOp(id, ['transition'], v, 'Set transition: ' + (v === 'cut' ? 'Cut' : 'Fade')).then(r => { if (!r || !r.ok) paintTake(); }, () => paintTake()); }
  function setFade(v) { const id = pvwId(); if (id) sceneOp(id, ['fade'], v, 'Set fade: ' + fmtSec(v)).then(r => { if (!r || !r.ok) paintTake(); }, () => paintTake()); }

  /* ================================================================ panel: Outputs */
  const OUTPUTS = [
    { id: 'screen', icon: 'audience', title: 'Audience screen', roles: ['output'], win: 'output', goShow: true,
      text: 'The clean programme for a projector, a TV or a capture card. Choose its display, then Go to show: the screen goes there and fills it. Esc on that screen leaves full screen.',
      status: list => {
        const n = list.length;
        if (!n) return { on: false, text: 'Closed' };
        const full = list.filter(p => p.extra && p.extra.fullscreen === true).length, known = list.filter(p => p.extra && typeof p.extra.fullscreen === 'boolean').length;
        if (known && !full) return { warn: true, text: n === 1 ? 'Open · not full screen' : n + ' open · not full screen', title: 'Click the audience screen (or press F there) to fill its display.' };
        if (full) return { on: true, text: n === 1 ? 'Full screen' : full + ' of ' + n + ' full screen' };
        return { on: true, text: n === 1 ? 'Open' : n + ' open' };
      },
      actions: [{ label: 'Go to show', primary: true, goShow: true },
        { label: 'Open window', openLabel: 'Show window', cmd: 'show.output', title: 'The audience screen in a window on this display, not full screen' },
        { label: 'Copy link for OBS', cmd: 'show.outputUrl' }] },
    { id: 'showave', icon: 'layers', title: 'Show and Broadcast', roles: ['source'],
      text: 'In SHOWAVE Show or Broadcast: Add source › Graphics › Sign · live autograph. Map, projectors, streams and recordings then follow this programme (picture only; film sound plays from the Audience screen).',
      status: list => list.length ? { on: true, text: list.length === 1 ? '1 source' : list.length + ' sources' } : { on: false, text: 'Not added' },
      actions: [{ label: 'Open Broadcast', workspace: 'broadcast' }, { label: 'Open Show', workspace: 'show' }] },
    { id: 'guest', icon: 'signing', title: 'Guest screen', roles: ['kiosk'], win: 'guest',
      text: 'A signing pad on this computer, for its touch screen or a pen display. It works in a window or full screen.',
      status: list => list.length ? { on: true, text: list.length === 1 ? 'Connected' : list.length + ' connected' } : { on: false, text: 'Closed' },
      actions: [{ label: 'Open guest screen', openLabel: 'Show guest screen', cmd: 'show.guest' }] },
    { id: 'tablets', icon: 'phone', title: 'Tablets and phones', roles: ['tablet'],
      text: 'Signers on this network use their own pen or finger. Pair each device once.',
      status: list => list.length ? { on: true, text: list.length === 1 ? '1 connected' : list.length + ' connected' } : { on: false, text: 'None' },
      actions: [{ label: 'Pair a tablet', reveal: { tab: 'show', section: 'devices', flash: true } }] },
    { id: 'share', icon: 'qr', title: 'Share and QR',
      text: 'Guests scan a QR code to view or download the signed pages.',
      state: st => st && st.settings.shareUrl ? { on: true, text: st.settings.showQr ? 'QR on screen' : 'Published' } : { on: false, text: 'Off' },
      actions: [{ label: 'Share settings', reveal: { tab: 'deliver', section: 'share', flash: true } }] },
    { id: 'export', icon: 'export', title: 'Export and print',
      text: 'PNG at print resolution, PDF in exact millimetres, or a ZIP with the signing record.',
      actions: [{ label: 'Export…', cmd: 'file.export' }] }
  ];
  function host() { try { return window.OpenLiveWorkspaceHost || null; } catch (e) { return null; } }
  // Inside SHOWAVE the host adds its bridge only after this page has loaded (its iframe load event), so the workspace
  // keys follow the page address SHOWAVE opens Sign with as well as the bridge itself.
  function hosted() { return !!host() || /[?&]showaveWorkspace=1(?:&|$)/.test(window.location.search || ''); }
  function buildOutputs() {
    const root = ui.el('div', 'sg-lv sg-root sg-lv-outputs');
    const sumRes = ui.el('strong', 'sg-lv-sum-res', { text: '—' });
    const sumNote = ui.el('span', 'sg-lv-sum-note');
    const sumBtn = ui.button({ icon: 'gear', label: 'Output settings', small: true, onClick: () => Studio.has('inspector.reveal') && Studio.run('inspector.reveal', { tab: 'show', section: 'output', flash: true }) });
    const summary = ui.el('div', 'sg-lv-sum', null, [
      ui.el('div', 'sg-lv-sum-line', null, [ui.plate('pgm', 'PGM'), ui.el('span', 'sg-lv-sum-label', { text: 'Programme' }), ui.el('span', 'sg-lv-spacer'), sumRes]),
      sumNote, sumBtn]);
    const list = ui.el('div', 'sg-lv-outs', { role: 'list', 'aria-label': 'Outputs' });
    const cards = {};
    OUTPUTS.forEach(def => {
      const dot = ui.el('span', 'sg-lv-out-dot', { 'aria-hidden': 'true' });
      const statusText = ui.el('span', 'sg-lv-out-status-text');
      const status = def.roles || def.state ? ui.el('span', 'sg-lv-out-status', null, [dot, statusText]) : null;
      const actions = ui.el('div', 'sg-lv-out-actions');
      let go = null;
      def.actions.forEach(a => {
        // Go to show stays in the keyboard order while unavailable, with its reason (soft).
        const b = ui.button({ label: a.label, small: true, primary: !!a.primary, title: a.title, soft: !!a.goShow, onClick: e => runAction(a, e) });
        b.dataset.cmd = a.cmd || '';
        // Go to show anchors the display menu when no display is chosen yet (a second press closes it).
        if (a.goShow) { go = b; b.dataset.goShow = ''; b.dataset.sgMenuAnchor = ''; b.classList.add('sg-lv-goshow'); }
        if (a.openLabel) { b.dataset.label = a.label; b.dataset.openLabel = a.openLabel; }
        // Workspace keys only where SHOWAVE hosts this page (a standalone page has no Broadcast or Show to switch to).
        if (a.workspace) { b.dataset.workspace = a.workspace; b.hidden = !hosted(); }
        actions.append(b);
      });
      // A window this workspace opened that shows another record (after a switch to Rehearsal or Live, or another
      // project): say so, and move it here in one click (the same window, so it stays on its display).
      let warn = null, warnText = null;
      if (def.win) {
        warnText = ui.el('span', 'sg-lv-out-warn-text');
        const fix = ui.button({ label: 'Show this record there…', small: true, onClick: () => {
          const r = Studio.retargetWindow ? Studio.retargetWindow(def.win) : null;
          Promise.resolve(r).then(() => paintOutputs(), () => paintOutputs());
        } });
        warn = ui.el('div', 'sg-lv-out-warn', { role: 'status', hidden: true }, [warnText, fix]);
      }
      // Go to show: the display picker above the keys, and the screens' own tools (this computer only) below them.
      let disp = null, pick = null, tools = null, toolKeys = null;
      if (def.goShow) {
        pick = ui.button({ icon: 'screen', label: 'Choose a display', small: true, caret: true, soft: true, className: 'sg-lv-disp-pick', onClick: () => openDisplayMenu(pick, 'pick') });
        pick.setAttribute('aria-haspopup', 'menu');
        pick.dataset.sgMenuAnchor = '';
        disp = ui.el('div', 'sg-lv-disp', null, [ui.el('span', 'sg-lv-disp-label', { text: 'Display' }), pick]);
        const tool = (label, title, cmd, cls) => {
          const b = ui.button({ label, small: true, title, soft: true, className: 'sg-lv-tool' + (cls ? ' ' + cls : ''), onClick: () => Studio.run(cmd) });
          b.dataset.cmd = cmd;
          return b;
        };
        toolKeys = {
          identify: tool('Identify', "Each audience screen of this computer shows its display's name for 3 seconds", 'show.identify'),
          lineup: tool('Line-up', 'Colour bars, sizes, safe areas and a clock on the audience screens of this computer, to line up a projector. The record is not touched.', 'show.lineup'),
          blackout: tool('Blackout', 'Black out the audience screens of this computer at once (a window capture of them too). The record, the OBS browser source and Show or Broadcast sources keep the programme.', 'show.audienceBlackout', 'is-blackout')
        };
        ['lineup', 'blackout'].forEach(k => toolKeys[k].setAttribute('aria-pressed', 'false'));
        tools = ui.el('div', 'sg-lv-out-tools', { role: 'group', 'aria-label': 'Audience screens on this computer' }, [toolKeys.identify, toolKeys.lineup, toolKeys.blackout]);
      }
      const card = ui.el('div', 'sg-lv-out', { role: 'listitem', dataset: { out: def.id } }, [
        ui.el('div', 'sg-lv-out-head', null, [ui.el('span', 'sg-lv-out-icon', { 'aria-hidden': 'true' }, ui.icon(def.icon)),
          ui.el('span', 'sg-lv-out-title', { text: def.title, title: def.title }), ui.el('span', 'sg-lv-spacer'), status]),
        ui.el('p', 'sg-lv-out-text', { text: def.text }), warn, disp, actions, tools]);
      list.append(card);
      cards[def.id] = { card, status, statusText, actions, warn, warnText, def, go, pick, toolKeys };
    });
    // Screens (signing-screens-2026-11-17): several audience screens from one signing, as a card of its own under the
    // Audience screen card (openlive-signing-screens-ui.js).
    if (window.ShowaveSigningScreens) {
      try {
        const sc = window.ShowaveSigningScreens.card(ctx);
        if (cards.screen) cards.screen.card.after(sc); else list.append(sc);
      } catch (e) { console.error('[Signing] Screens card failed', e); }
    }
    const scroll = ui.el('div', 'sg-lv-scroll sg-lv-outs-scroll', null, [summary, list,
      ui.el('p', 'sg-lv-out-foot', { text: 'Status shows the screens connected to this project right now. Picture and sound on a projector, stream or recording are confirmed on that device.' })]);
    root.append(scroll);
    L.panels.outputs = { root, sumRes, sumNote, cards };
    return root;
  }
  /* The Outputs panel docked and visible here (not in its own window, not behind a maximized panel). */
  function dockedOn(k) {
    const t = PANEL_TYPES[k], m = areas(), docked = el => !!el && el.dataset.areaState === 'docked' && areaShown(el);
    if (m && m.records) { for (const rec of m.records.values()) if (rec.type === t.id && docked(rec.element)) return true; return false; }
    const p = L.panels[k];
    return docked(p && p.root.isConnected && p.root.closest('.ol-area'));
  }
  /* The display menu: this computer's displays by name. mode 'pick' (the Display key): choosing keeps the display with
     the record. mode 'go' (Go to show with no display chosen yet): choosing keeps it and goes there on the same click.
     A browser lists displays after asking once ("Find displays…"); SHOWAVE's desktop app lists them from the audience
     screen. o.keyboard: focus the first entry. -> true when the menu opened. */
  function openDisplayMenu(anchor, mode, o) {
    if (!ctx || !anchor || !anchor.isConnected || !Studio.audienceDisplays) return false;
    const go = mode === 'go', info = Studio.audienceDisplays(), ch = Studio.chosenDisplay();
    // The audience screen lost the chosen display: its key may now name the twin that stayed; that one is not ticked.
    const lostChosen = !!(ch && info.lost && info.lostKey === ch.key && (!info.lostName || info.lostName === ch.name));
    const items = [{ header: go ? 'Go to show on' : 'Display for the audience screen' }];
    info.list.forEach(d => {
      const plan = go ? Studio.goShowPlan({ display: d }) : null;
      items.push({
        label: d.name,
        detail: d.w + ' × ' + d.h + (info.studioOn && d.key === info.studioOn ? ' · Sign is here' : info.open && d.key === info.where ? ' · audience screen' : ''),
        checked: !!(ch && ch.key === d.key && !lostChosen),
        disabled: plan && plan.action === 'blocked' ? plan.why : false,
        run: () => {
          Studio.chooseDisplay(d).then(() => paintOutputs());
          if (go) Studio.goToShow(d.key);
        }
      });
    });
    if (ch && (lostChosen || !info.list.some(d => d.key === ch.key))) {
      const why = !info.source ? 'Displays are listed when the audience screen opens.' : info.source === 'kept' ? 'Not among the displays seen earlier in this session.' : 'Not connected now. Choose another display, or reconnect it.';
      items.push({ label: lostChosen ? (info.lostName || ch.name) : ch.name, detail: lostChosen ? 'not connected' : !info.source ? 'not listed yet' : info.source === 'kept' ? 'not seen lately' : 'not connected', checked: true, disabled: lostChosen ? 'Not connected now. Choose another display, or reconnect it.' : why });
    }
    if (info.source === 'kept') items.push({ sep: true }, { label: 'Displays seen earlier. Open the audience screen to check them.', disabled: true });
    if (!info.list.length || info.source === 'kept') {
      items.push({ sep: true });
      if (Studio.canAskScreens && Studio.canAskScreens()) {
        items.push({ label: 'Find displays…', detail: 'the browser asks once', run: () => { Promise.resolve(Studio.primeScreens(true)).then(() => { if (ctx && anchor.isConnected) openDisplayMenu(anchor, mode, o); }); } });
      } else if (!info.list.length) {
        items.push({ label: 'No displays listed yet', disabled: 'Open the audience screen: where this computer allows it, it lists the displays. Or drag it onto the projector and click it there.' });
      }
      items.push({ label: go ? 'Open the audience screen here' : 'Open the audience screen in a window', detail: go ? 'choose the display later' : '', run: () => Studio.run('show.output') });
    }
    if (Studio.audienceLook().screens) items.push({ sep: true }, { label: 'Identify', detail: 'names on the screens', run: () => Studio.run('show.identify') });
    // -> true when it opened, 'closed' when this press closed it (a second press on its key).
    return ui.menu(anchor, items, { className: 'sg-lv-disp-menu', focusFirst: !!(o && o.keyboard) }).el ? true : 'closed';
  }
  const shortName = n => (n.length > 18 ? n.slice(0, 17) + '…' : n);
  /* The Audience screen card from the studio's plan for one press: the picker, the status and the main key say where
     the screen is and what a press does (Go to show, Fill, Move to, Send to, On show). */
  function goShowState() {
    const p = Studio.goShowPlan(), info = p.info, d = p.d, ch = p.ch, look = Studio.audienceLook(), name = d ? d.name : '';
    const out = { p, d, ch, look, status: null, key: 'Go to show', keyTitle: '', why: false, soft: false, auto: !ch && !!d };
    out.pick = d ? shortName(d.name) + (d.missing ? ' · not connected' : d.unseen ? ' · not seen lately' : d.unlisted ? '' : d.w ? ' · ' + d.w + ' × ' + d.h : '') : 'Choose a display';
    out.pickTitle = ch ? 'The display kept with this record: ' + ch.name + (d && d.unlisted ? (Studio.canAskScreens && Studio.canAskScreens() ? ' (Find displays in this menu lists them)' : ' (not listed yet)') : '')
      : d ? 'The only display of this computer' : info.list.length ? 'Choose the display the audience screen goes to' : 'No displays listed yet: press Go to show, or open the audience screen once';
    if (p.open) {
      const where = info.whereName ? shortName(info.whereName) + (info.studioOn && info.where === info.studioOn ? " (Sign's display)" : '') : '';
      if (info.lost) {
        const gone = info.lostName || (ch && ch.name) || '';
        out.status = { warn: true, text: gone ? shortName(gone) + ' not connected' : 'Its display is not connected', title: 'The display the audience screen was on is not connected. It waits in a small window on another display.' };
      } else if (p.full && d && info.where && info.where !== d.key) out.status = { warn: true, text: 'Full screen · ' + (where || 'other display'), title: 'Not on ' + name + '.' };
      else if (p.full) out.status = { on: true, text: 'On show' + (where ? ' · ' + where : '') };
      // "Ready" only where it was sent and waits to be filled; any other window is just "in a window".
      else if (d && info.where && info.where === d.key) out.status = { warn: true, text: 'Ready on ' + where, title: 'The audience screen waits on ' + name + ', not full screen yet.' };
      else out.status = { warn: true, text: where ? 'In a window on ' + where : 'Open · not full screen', title: 'The audience screen is in a window, not full screen.' };
    }
    if (look.blackout) out.status = { warn: true, text: 'Blackout', title: 'The audience screens of this computer are black. The record, the OBS browser source and Show or Broadcast sources keep the programme.' };
    const a = p.action;
    if (a === 'none' || a === 'blocked') { out.why = p.why; out.soft = !!p.soft; }
    else if (a === 'onshow') { out.key = 'On show'; out.keyTitle = 'The audience screen fills ' + (info.whereName || name || 'its display') + '.'; }
    else if (a === 'choose') out.keyTitle = 'Choose the display: the audience screen goes there';
    else if (a === 'open') out.keyTitle = d ? 'Open the audience screen on ' + name + '; press again to fill it' : 'Open the audience screen';
    else if (a === 'fill') { out.key = d ? 'Fill ' + shortName(name) : 'Fill its display'; out.keyTitle = 'Fill ' + (d ? name : 'the display it is on') + ' with the audience screen'; }
    else if (a === 'move') { out.key = 'Move to ' + shortName(name); out.keyTitle = 'Move the audience screen to ' + name + ' and fill it'; }
    else if (a === 'send') { out.key = 'Send to ' + shortName(name); out.keyTitle = 'Another SHOWAVE Sign window opened the audience screen: it moves to ' + name + ', and a click on it there fills it.'; }
    return out;
  }
  function runAction(a, e) {
    if (a.goShow) {
      if (!Studio.goToShow) return Studio.run('show.output');
      // The pressed key (and whether it was the keyboard) for the display menu, if the press needs one.
      const card = L.panels.outputs && L.panels.outputs.cards.screen;
      L.goFrom = { el: card && card.go, keyboard: !!(e && e.detail === 0) };
      try { return Studio.goToShow(); } finally { L.goFrom = null; }
    }
    if (a.cmd) return Studio.run(a.cmd);
    if (a.reveal) return Studio.has('inspector.reveal') ? Studio.run('inspector.reveal', a.reveal) : ctx.toast('The Inspector is not loaded.', { kind: 'warn' });
    if (a.workspace) {
      const h = host();
      if (!h) { ctx.toast('Open SHOWAVE ' + (a.workspace === 'show' ? 'Show' : 'Broadcast') + ' from the SHOWAVE tabs.'); return; }
      try { const p = h.activate(a.workspace); if (p && p.catch) p.catch(e => ctx.toast(e.message || String(e), { kind: 'error' })); }
      catch (e) { ctx.toast(e.message || String(e), { kind: 'error' }); }
    }
  }
  function paintOutputs() {
    const P = L.panels.outputs; if (!P) return;
    const st = state(), s = store(), o = outputOf(st);
    if (window.ShowaveSigningScreens) { try { window.ShowaveSigningScreens.paint(); } catch (e) { console.error('[Signing] Screens card failed', e); } }
    P.sumRes.textContent = st ? o.w + ' × ' + o.h : '—';
    P.sumNote.textContent = st ? aspectText(o) + ' output · ' + (ctx.channel === 'rehearsal' ? 'Rehearsal record: nothing here reaches the live event.' : 'Live event record.') : 'Open a project to send its programme.';
    const presence = (s && s.presence) || [];
    Object.keys(P.cards).forEach(k => {
      const c = P.cards[k], def = c.def;
      const have = def.win && Studio.openedWindow ? Studio.openedWindow(def.win) : null;
      // here: this record's own window of that kind, open on this computer (the studio's rule: heard on the roll-call
      // and reporting this record's window name; extra screens and the service's lagging list do not count).
      const pid = ctx.project && ctx.project.id, here = def.win && Studio.presentWindow ? !!Studio.presentWindow(def.win) : false;
      const gs = def.goShow && st && Studio.goShowPlan ? goShowState() : null;
      let stt = null;
      if (def.roles) stt = def.status(presence.filter(p => p && def.roles.includes(p.role)));
      else if (def.state) stt = def.state(st);
      if (gs && gs.status) stt = gs.status;
      if (stt) {
        c.card.dataset.on = String(!!stt.on);
        c.card.dataset.warn = String(!!stt.warn);
        c.statusText.textContent = stt.text;
        if (c.status) c.status.title = stt.title || '';
      }
      if (c.warn) {
        // Only when it matters: the studio is on Live (or another project) and that window shows another record. A Live
        // audience screen left alone while the operator rehearses is what Rehearsal is for.
        const off = !!(st && have && !have.matches && !here && (ctx.channel === 'live' || have.project !== pid));
        c.warn.hidden = !off;
        if (off) c.warnText.textContent = 'The ' + (def.win === 'output' ? 'audience' : 'guest') + ' screen this workspace opened shows ' +
          (have.channel === 'rehearsal' ? 'the Rehearsal record' : 'the Live record') + (have.project !== pid ? ' of ' + (have.title || 'another project') : '') + ', not this one.';
      }
      c.actions.querySelectorAll('button').forEach(b => {
        if (b.dataset.workspace) b.hidden = !hosted();
        if (b.dataset.openLabel && b.setLabel) b.setLabel((have && have.matches) || here ? b.dataset.openLabel : b.dataset.label);
        if (!st) { b.setDisabled('Open or create a project first.'); return; }
        const cmd = b.dataset.cmd;
        if (cmd) { const cs = Studio.commandState(cmd); b.setDisabled(cs.enabled ? false : cs.reason || 'Unavailable'); }
        else if (b.dataset.goShow == null) b.setDisabled(false);
      });
      if (def.goShow) paintGoShow(c, gs, st);
    });
  }
  function paintGoShow(c, gs, st) {
    if (c.go) {
      if (!gs) { c.go.setLabel('Go to show'); c.go.setDisabled(st ? false : 'Open or create a project first.'); c.go.classList.remove('is-blocked'); }
      else {
        c.go.setLabel(gs.key);
        // A soft block stays pressable (the press checks again and says why); a hard one is unavailable with its reason.
        c.go.setDisabled(gs.why && !gs.soft ? gs.why : false);
        c.go.classList.toggle('is-blocked', !!(gs.why && gs.soft));
        if (!gs.why) c.go.title = gs.keyTitle; else if (gs.soft) c.go.title = gs.why;
      }
      if (gs && gs.p.action === 'choose') c.go.setAttribute('aria-haspopup', 'menu'); else c.go.removeAttribute('aria-haspopup');
    }
    if (c.pick) {
      c.pick.setLabel(gs ? gs.pick : 'Choose a display');
      c.pick.setDisabled(st ? false : 'Open or create a project first.');
      if (gs && st) c.pick.title = gs.pickTitle;
      c.pick.classList.toggle('is-missing', !!(gs && gs.d && gs.d.missing));
      c.pick.classList.toggle('is-auto', !!(gs && gs.auto));
    }
    if (c.toolKeys) {
      const look = gs ? gs.look : { lineup: false, blackout: false };
      Object.keys(c.toolKeys).forEach(k => {
        const b = c.toolKeys[k], cs = Studio.commandState(b.dataset.cmd);
        b.setDisabled(!st ? 'Open or create a project first.' : cs.enabled ? false : cs.reason || 'Unavailable');
      });
      c.toolKeys.lineup.setPressed(look.lineup); c.toolKeys.lineup.classList.toggle('is-on', look.lineup);
      c.toolKeys.blackout.setPressed(look.blackout); c.toolKeys.blackout.classList.toggle('is-on', look.blackout);
      c.card.dataset.blackout = String(!!look.blackout);
    }
  }

  /* ================================================================ render loop: Preview, clock, Take countdown */
  function kick() {
    if (L.raf || !showing()) return;
    const w = L.rafWin = (L.panels.take && L.panels.take.root.ownerDocument.defaultView) || window;
    L.raf = w.requestAnimationFrame(frame);
  }
  function frame(t) {
    L.raf = 0;
    if (!showing()) return;
    try { if (L.pvwP && t - L.pvwAt >= PVW_FRAME_MS) { L.pvwAt = t; L.pvwP.render(t); } }
    catch (e) { console.error('[Signing] preview monitor failed', e); }
    if (t - L.clockAt >= 250) { L.clockAt = t; paintClock(); paintElapsed(); }
    paintFading();
    kick();
  }
  function stopLoop() { if (L.raf && L.rafWin) L.rafWin.cancelAnimationFrame(L.raf); L.raf = 0; }

  /* A signature held by a guest screen or a tablet that has left (closed, asleep, off the network) used to keep everyone
     else locked out with no sign of why. When that device has been gone for 8 s, the operator is told once, with Stop. */
  function watchSession() {
    const st = state(), s = store(), sess = st && st.session;
    const stop = () => { clearTimeout(L.goneTimer); L.goneTimer = 0; L.goneFor = null; };
    if (!sess || !s || sess.device === 'studio' || !sess.client || L.goneTold === sess.startedAt) { stop(); return; }
    const here = () => ((store() && store().presence) || []).some(p => p && p.client === sess.client);
    if (here()) { stop(); return; }
    // Already counting for this session and device: other presence changes do not start the 8 s again.
    const key = sess.startedAt + '|' + sess.client;
    if (L.goneTimer && L.goneFor === key) return;
    stop();
    L.goneFor = key;
    L.goneTimer = setTimeout(() => {
      L.goneTimer = 0; L.goneFor = null;
      const now = state(), cur = now && now.session;
      if (!ctx || !cur || cur.startedAt !== sess.startedAt || here() || L.goneTold === sess.startedAt) return;
      const signer = now.signers[cur.signerId];
      if (!signer || signer.signature) return;
      L.goneTold = sess.startedAt;
      const name = M.displayName(now, signer);
      ctx.toast((cur.device === 'kiosk' ? 'The guest screen' : 'The tablet') + ' where ' + name + ' is signing is not connected.',
        { kind: 'warn', action: { label: 'Stop signing', run: () => Studio.stopSigning(cur.signerId) } });
    }, 8000);
  }

  /* ================================================================ module lifecycle */
  function paintAll() { paintList(); paintPreview(); paintTake(); paintOutputs(); paintClock(); paintSources(); paintTools(); paintLayer(); }
  function onPgmChange(st, meta) {
    const pgm = st ? st.settings.scene || null : null;
    if (L.prevPgm === undefined || meta.full || meta.hello || meta.mount) { L.prevPgm = pgm; return; }
    if (pgm === L.prevPgm) return;
    L.prevPgm = pgm;
    startFading(pgm && M.scene(st, pgm));
  }
  function mount(c) {
    ctx = c; ui = c.ui;
    buildScenes(); buildPreview(); buildTake(); buildTransitions(); buildSources(); buildTools(); buildLayer(); buildOutputs();
    const w = window;
    if (w.IntersectionObserver) {
      L.io = new w.IntersectionObserver(entries => {
        let any = false;
        entries.forEach(en => { const rec = L.rows.get(en.target.dataset.id); if (rec) { rec.visible = en.isIntersecting; any = any || en.isIntersecting; } });
        if (any) scheduleThumbs(true);
      }, { root: L.panels.scenes.scroll, rootMargin: '120px 0px 120px 0px' });
    }
    if (w.ResizeObserver) {
      L.ro = new w.ResizeObserver(() => { if (showing()) sizePvw(); });
      L.ro.observe(L.panels.preview.mon);
    }
    buildModeSwitch();
    ctx.command('panel.reveal', { needsProject: false, label: 'Show a panel', run: arg => revealPanel(arg && arg.type) });   // (signing-broadcast-docks-2026-11-17)
    document.addEventListener('keydown', L.keyOff = onKey);
    c.on('pvw', () => { if (showing()) { rebuildPvw(); paintList(); paintTake(); } });
    // The compose module says when Broadcast's pictures or its link changed (thumbs: only the thumbnails are due).
    c.on('compose', d => { if (!showing()) return; if (!(d && d.thumbs)) { paintList(); paintPreview(); paintTake(); } scheduleThumbs(); });
    c.on('project', () => { disposePvw(); L.rows.forEach(r => { r.key = ''; }); L.prevPgm = undefined; if (showing()) setTimeout(afterLayout, 0); paintAll(); });
    c.on('channel', () => { disposePvw(); L.rows.forEach(r => { r.key = ''; }); L.prevPgm = undefined; if (showing()) setTimeout(afterLayout, 0); paintAll(); });
    c.on('status', () => paintAll());
    // A window's bye arrives while it is still closing: paint again a moment later so Open / Show window is current.
    c.on('presence', () => { paintOutputs(); paintTake(); watchSession(); clearTimeout(L.outTimer); L.outTimer = setTimeout(() => { if (ctx) paintOutputs(); }, 700); });
    c.on('windows', () => paintOutputs());
    c.on('displays', () => paintOutputs());
    // Go to show with no display chosen yet (from the card, a menu or a key): the card's display menu, in go mode.
    c.on('choose-display', ask => {
      const card = L.panels.outputs && L.panels.outputs.cards.screen;
      if (!ask || ask.handled || !ctx) return;
      const from = L.goFrom, docked = !!(card && dockedOn('outputs'));
      const anchor = (docked && from && from.el && from.el.isConnected ? from.el : null) || (docked && card.pick) || ask.anchor || null;
      const r = anchor ? openDisplayMenu(anchor, 'go', { keyboard: !!(from && from.keyboard) }) : false;
      if (r) { ask.handled = true; ask.closed = r === 'closed'; }
    });
    c.on('commands', () => { paintTake(); paintOutputs(); });
    c.on('prefs', () => paintTake());
    c.on('lock', () => paintTake());
    c.on('refused', () => paintTake());
    c.on('resize', () => { if (showing()) sizePvw(); });
    // The panel manager hides, reopens, undocks, maximizes and resets panels: the Show panels follow it.
    L.areasOff = e => { if (!e || !e.detail || !e.detail.id || e.detail.id === 'signing') queueAreas(); };
    window.addEventListener('showave:areas-changed', L.areasOff);
    // The core's cover (service unavailable, opening, project gone) changes without an event: watch it.
    const cover = Studio.root && Studio.root.querySelector('[data-sg-cover="document"]');
    if (cover && w.MutationObserver) {
      L.mo = new w.MutationObserver(() => { if (showing() && !state()) { paintList(); paintTake(); paintPreview(); } });
      L.mo.observe(cover, { attributes: true, attributeFilter: ['hidden', 'data-kind'] });
    }
    // SHOWAVE's workspace bridge arrives just after this page's load event: repaint the Outputs keys once it is there.
    window.addEventListener('load', () => [60, 600, 2500].forEach(ms => setTimeout(() => { if (ctx) paintOutputs(); }, ms)), { once: true });
    // The operator's last layout for this app session; the Show layout by default, like SHOWAVE Broadcast.
    const kept = U.store.get(LAYOUT_KEY, null);
    const first = kept === 'design' ? 'design' : 'show';
    // The area manager is installed by the core before modules mount; the Show tree is laid out from the workspace's
    // real size, so it waits until the workspace has one. The installed Design arrangement is kept first, so Design
    // can always come back without a reset.
    whenSized(() => {
      const m = areas();
      if (m) { wrapReset(m); addTypes(m); if (!L.designDefault) L.designDefault = snapshotOf(m, 'design'); }
      setLayout(first, { initial: true });
    });
  }
  function update(st, meta) {
    meta = meta || {};
    if (!ctx) return;
    const full = meta.full || (meta.ops && meta.ops.some(op => !op.path || !op.path.length));
    const onlyLive = !full && meta.ops && meta.ops.every(op => op.path && (op.path[0] === 'session' || op.path[0] === 'celebration' || op.path[0] === 'cue'));
    onPgmChange(st, Object.assign({}, meta, { full }));
    if (full || (meta.ops && meta.ops.some(op => op.path && op.path[0] === 'session' && op.path.length <= 1))) watchSession();
    if (!showing()) return;
    if (!onlyLive) { paintList(); scheduleThumbs(); }
    if (meta.ops && meta.ops.some(op => op.path && op.path[0] === 'settings' && op.path[1] === 'output')) { L.pvwSize = ''; sizePvw(); }
    if (!L.pvwP || L.pvwFor !== pvwId()) rebuildPvw(); else paintPreview();
    paintTake(); paintOutputs();
    kick();
  }
  function select(sel, source) {
    if (source === 'live' || !showing() || !sel || sel.kind !== 'scene') return;
    const rec = L.rows.get(sel.id);
    if (rec) rec.el.scrollIntoView({ block: 'nearest' });
  }
  function visibility(active) {
    if (active) afterLayout();
    else { stopLoop(); disposePvw(); clearTimeout(L.thumbTimer); L.thumbTimer = 0; }
  }
  function dispose() {
    if (L.sceneGrid) { try { L.sceneGrid.destroy(); } catch (e) { /* closing */ } L.sceneGrid = null; }
    if (L.sx) { try { L.sx.dispose(); } catch (e) { /* closing */ } L.sx = null; }
    if (L.sxDropOff) { try { L.sxDropOff(); } catch (e) { /* closing */ } L.sxDropOff = null; }
    stopLoop(); disposePvw();
    clearTimeout(L.thumbTimer); L.thumbTimer = 0;
    clearTimeout(L.goneTimer); L.goneTimer = 0;
    clearTimeout(L.outTimer); L.outTimer = 0;
    if (L.io) L.io.disconnect();
    if (L.ro) L.ro.disconnect();
    if (L.mo) L.mo.disconnect();
    if (L.keyOff) document.removeEventListener('keydown', L.keyOff);
    if (L.areasOff) window.removeEventListener('showave:areas-changed', L.areasOff);
    L.rows.clear();
    ctx = null;
  }

  Studio.register('live', {
    mount, update, select, visibility, dispose,
    /* Other modules may ask for or switch the layout: Studio.module('live').layout() -> 'design' | 'show',
       Studio.module('live').setLayout('show'). */
    layout: () => L.layout,
    setLayout: v => setLayout(v, { user: true }),
    /* For the Broadcast Studio view: the column of Sign's panels beside the Studio. */
    side: () => !!L.side,
    setSide
  });
})();
