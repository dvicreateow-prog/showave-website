/* SHOWAVE Sign · Library module (openlive-signing-library.js)

   The Library area on the left of the Sign workspace, with three tabs:
     Pages        every page of the printable document as a live thumbnail (template picker with engine-drawn
                  previews, duplicate, rename, reorder by drag, delete with confirmation) and the layers of the
                  current page (DESIGN §10, §11.1);
     Content      the project's media library and its import pipeline: the desktop's native picker when SHOWAVE
                  offers it, a browser file input otherwise, and drops anywhere on the workspace. PDF pages come
                  through OpenLiveDocuments.openPlayer and are rendered at print resolution, PowerPoint slides
                  through OpenLivePowerPoint.openPlayer, images and video upload as they are. Every import shows
                  real progress and can be cancelled (DESIGN §11.2, §14.2);
     Signatories  any number of people in signing order: a virtualised list with search and status filters, Up
                  next with Send, add one, Paste a list or CSV import, drag reorder, Arrange fields with
                  SS.model.arrange and bulk actions (DESIGN §11.3, §14.3).

   Contract: STUDIO-API.md. Every write goes through Studio.commit; the module never reaches into another module's
   DOM and talks to the canvas, scenes and inspector only through commands, the shared selection and events. */
(function (global) {
  'use strict';
  const Studio = global.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;
  const SS = Studio.SS, U = SS.util, M = SS.model, OPS = SS.ops, C = SS.compose;

  const KEY = { tab: 'showave.signing.library.tab', split: 'showave.signing.library.split', device: 'showave.signing.lastDevice',
    fields: 'showave.signing.library.fieldsOpen' };
  const ROW = { page: 52, layer: 24, signer: 32 };
  const TILE = { thumb: 84, text: 32, gap: 6 };
  const TILE_ROW = TILE.thumb + TILE.text + TILE.gap;
  const DEFAULT_REGION = { x: 0.08, y: 0.62, w: 0.84, h: 0.3 };
  const REGION_PRESETS = {
    band: { label: 'Bottom band', title: 'Rows across the lower part of the page', region: DEFAULT_REGION },
    cols: { label: 'Two columns', title: 'Two columns down the page', cols: [{ x: 0.06, y: 0.14, w: 0.42, h: 0.78 }, { x: 0.52, y: 0.14, w: 0.42, h: 0.78 }] },
    full: { label: 'Full page', title: 'The whole page inside the margins', region: { x: 0.06, y: 0.08, w: 0.88, h: 0.84 } }
  };
  const MIN_FIELD_MM = 12;
  const STUDIO_DEVICE = { client: 'studio', role: 'studio', name: 'this PC', label: 'Sign here on this PC' };

  let ctx = null, ui = null;
  let tab = 'pages', tabRestored = false;
  const $ = {};
  const disposers = [];
  const timers = new Set();

  /* ================================================================ small helpers */
  const st = () => Studio.state;
  function E(tag, cls, attrs, kids) { return ui.el(tag, cls, attrs, kids); }
  function docOf(n) { return (n && n.ownerDocument) || global.document; }
  function winOf(n) { return docOf(n).defaultView || global; }
  function dprOf(n) { return Math.min(3, winOf(n).devicePixelRatio || 1); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function extOf(name) { const m = /\.([^.\\/]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }
  function stemOf(name) { return String(name || 'Untitled').replace(/\.[^.]+$/, '').trim() || 'Untitled'; }
  function clockOf(sec) { const s = Math.max(0, Math.round(+sec || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function mmss(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
  function mb(bytes) { return (Math.max(0, bytes) / 1048576).toFixed(1) + ' MB'; }
  function round1(v) { return Math.round(v * 10) / 10; }
  function editReason() { const r = Studio.canEdit(); return r === true ? null : r; }
  function isEditable(t) { return !!(t && t.nodeType === 1 && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))); }
  function numberText(n, total) { return String(n).padStart(total >= 100 ? 3 : 2, '0'); }
  function joinList(items) { return items.length <= 1 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1]; }
  function pageName(state, pid) { const i = M.pageIndex(state, pid), p = M.page(state, pid); return p ? (p.name || 'Page ' + (i + 1)) : ''; }
  function pageLabel(state, pid) { const i = M.pageIndex(state, pid); return i < 0 ? 'Not on a page' : 'Page ' + (i + 1) + ' · ' + pageName(state, pid); }
  function pageReqs(state) { return state.content.pages.map((p, i) => ({ path: ['content', 'pages', i, 'id'], eq: p.id })); }
  /* requestAnimationFrame, with a timeout so work still lands when the frame clock is paused (a hidden window or
     a background browser tab); whichever comes first runs fn once. */
  function frame(node, fn) {
    const w = winOf(node);
    let done = false;
    const run = () => { if (done) return; done = true; clearTimeout(t); w.cancelAnimationFrame(a); fn(); };
    const a = w.requestAnimationFrame(run), t = setTimeout(run, 60);
    return 1;
  }
  function every(ms, fn) { const t = setInterval(fn, ms); timers.add(t); return () => { clearInterval(t); timers.delete(t); }; }
  function cmdOk(id, arg) { if (!Studio.has(id)) return false; const s = Studio.commandState(id, arg); return s.available && s.enabled; }
  function toBlob(canvas, type, q) {
    return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('The page could not be encoded. The computer may be low on memory.')), type, q));
  }
  function cssVar(node, name, fallback) {
    try { const v = getComputedStyle(node).getPropertyValue(name).trim(); return v || fallback; } catch (e) { return fallback; }
  }
  /* Resolves once the record satisfies pred (commits answer before or after their echo arrives). */
  function afterState(pred, ms) {
    return new Promise(resolve => {
      const now = st();
      if (now && pred(now)) { resolve(true); return; }
      let off = null;
      const t = setTimeout(() => { if (off) off(); resolve(false); }, ms || 5000);
      off = Studio.on('state', s => { if (s && pred(s)) { clearTimeout(t); off(); resolve(true); } });
    });
  }
  function sigStatus(state, s) {
    const placed = !!(s.marker && M.page(state, s.marker.page));
    const key = s.signature ? 'signed' : state.session && state.session.signerId === s.id ? 'signing' : 'waiting';
    return { key, placed, unplaced: !placed && key !== 'signed' };
  }
  function lastSigned(state) {
    let best = null;
    M.list(state).forEach(s => { if (s.signature && (!best || (s.signature.signedAt || 0) >= (best.signature.signedAt || 0))) best = s; });
    return best;
  }
  function regionOf(page) {
    const r = page && page.signRegion;
    return r && r.w > 0 && r.h > 0 ? { x: +r.x, y: +r.y, w: +r.w, h: +r.h } : DEFAULT_REGION;
  }
  function boxMm(state, marker, aspect) { const D = M.pageDoc(state, marker && marker.page) || state.doc; return C.boxRect(marker, { x: 0, y: 0, w: D.w, h: D.h }, aspect); }   // its page's own size (sign-page-sizes)
  function overlaps(a, b, pad) { return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad; }

  /* ================================================================ virtual list (fixed row height) */
  /* Rows are absolutely positioned inside a spacer as tall as every row, and only the visible rows (plus overscan)
     exist in the DOM. Used for pages, layers, signatories (1,000 rows at 60 fps) and the content grid. */
  function vlist(o) {
    const el = E('div', 'sg-lib-vlist' + (o.className ? ' ' + o.className : ''), { role: o.role || 'listbox', 'aria-label': o.label || null,
      tabindex: '0', 'aria-multiselectable': o.multi ? 'true' : null });
    const inner = E('div', 'sg-lib-vinner', { role: 'presentation' });
    el.append(inner);
    const rows = new Map(), pool = [];
    let count = 0, queued = 0;
    function range() {
      const vh = el.clientHeight, h = api.h, ov = o.overscan == null ? 8 : o.overscan;
      if (!vh || !count) return { first: 0, last: -1 };
      return { first: Math.max(0, Math.floor(el.scrollTop / h) - ov), last: Math.min(count - 1, Math.ceil((el.scrollTop + vh) / h) + ov) };
    }
    function paint(force) {
      const h = api.h, r = range(), d = docOf(el);
      inner.style.height = (count * h) + 'px';
      rows.forEach((row, i) => {
        if (i >= r.first && i <= r.last) return;
        rows.delete(i);
        if (row.contains(d.activeElement)) el.focus({ preventScroll: true });
        row.remove(); pool.push(row);
      });
      for (let i = r.first; i <= r.last; i++) {
        let row = rows.get(i), fresh = false;
        if (!row) { row = pool.pop() || o.create(); rows.set(i, row); fresh = true; }
        if (fresh || force) {
          row.dataset.index = String(i);
          row.style.transform = 'translateY(' + (i * h) + 'px)';
          row.style.height = h + 'px';
          try { o.render(row, i); } catch (e) { console.error('[Signing] library row failed', e); }
          if (row.parentNode !== inner) inner.append(row);
        }
      }
    }
    const api = {
      el, inner, h: o.rowHeight,
      get count() { return count; },
      setCount(n) { count = Math.max(0, n | 0); paint(true); },
      refresh() { paint(true); },
      schedule() { if (queued) return; queued = frame(el, () => { queued = 0; paint(false); }); },
      row: i => rows.get(i) || null,
      eachRow: fn => rows.forEach((r, i) => fn(r, i)),
      scrollTo(i, block) {
        if (i < 0 || i >= count) return;
        const h = api.h, top = i * h, vh = el.clientHeight;
        if (block === 'center') el.scrollTop = Math.max(0, top - (vh - h) / 2);
        else if (top < el.scrollTop) el.scrollTop = top;
        else if (top + h > el.scrollTop + vh) el.scrollTop = top + h - vh;
        paint(false);
      },
      focusRow(i) { api.scrollTo(i); const r = rows.get(i); if (r) r.focus({ preventScroll: true }); return r; },
      suppressClick: false
    };
    el.addEventListener('scroll', () => api.schedule(), { passive: true });
    return api;
  }

  /* Drag to reorder inside a vlist: a 2 px accent insert line, auto-scroll near the edges, Esc cancels.
     o: {can(index) -> true | reason, moving(index) -> [indices], range() -> [min, max] insertion bounds, drop(indices, to)} */
  function attachReorder(list, o) {
    let press = null, drag = null;
    const line = E('div', 'sg-lib-insert', { 'aria-hidden': 'true' });
    function stop(commit) {
      if (!drag) { press = null; return; }
      const d = drag; drag = null; press = null;
      cancelAnimationFrame(d.raf);
      line.remove();
      list.el.classList.remove('is-reordering');
      d.win.removeEventListener('keydown', d.esc, true);
      list.suppressClick = true;
      setTimeout(() => { list.suppressClick = false; }, 0);
      list.dragging = null;
      list.refresh();
      if (commit && d.to != null) o.drop(d.indices, d.to);
    }
    list.el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('input,textarea,select,button')) return;
      const row = e.target.closest('[data-index]');
      if (!row || !list.inner.contains(row)) return;
      press = { x: e.clientX, y: e.clientY, index: +row.dataset.index, pid: e.pointerId };
    });
    list.el.addEventListener('pointermove', e => {
      if (!press || e.pointerId !== press.pid) return;
      if (!drag) {
        if (Math.abs(e.clientY - press.y) < 5 && Math.abs(e.clientX - press.x) < 5) return;
        if (o.can(press.index) !== true) { press = null; return; }
        const win = winOf(list.el);
        drag = { indices: o.moving(press.index), to: null, y: e.clientY, raf: 0, win,
          esc: ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(false); } } };
        try { list.el.setPointerCapture(e.pointerId); } catch (err) { /* released */ }
        list.dragging = new Set(drag.indices);
        list.el.classList.add('is-reordering');
        list.inner.append(line);
        win.addEventListener('keydown', drag.esc, true);
        list.refresh();
        const tick = () => {
          if (!drag) return;
          const r = list.el.getBoundingClientRect(), edge = 28;
          let v = 0;
          if (drag.y < r.top + edge) v = -Math.ceil((r.top + edge - drag.y) / 3);
          else if (drag.y > r.bottom - edge) v = Math.ceil((drag.y - (r.bottom - edge)) / 3);
          if (v) { list.el.scrollTop += v; place(); }
          drag.raf = requestAnimationFrame(tick);
        };
        drag.raf = requestAnimationFrame(tick);
      }
      drag.y = e.clientY;
      place();
    });
    function place() {
      if (!drag) return;
      const r = list.inner.getBoundingClientRect(), b = o.range();
      const to = clamp(Math.round((drag.y - r.top) / list.h), b[0], b[1]);
      drag.to = to;
      line.style.transform = 'translateY(' + (to * list.h - 1) + 'px)';
    }
    list.el.addEventListener('pointerup', e => { if (press && e.pointerId === press.pid) stop(true); });
    list.el.addEventListener('pointercancel', () => stop(false));
    list.el.addEventListener('lostpointercapture', () => { if (drag) stop(true); });
  }

  /* A chip row that does not fit scrolls sideways (the wheel too) and fades the edge that hides chips. */
  function chipRow(row) {
    const paint = () => {
      const more = row.scrollWidth - row.clientWidth;
      row.classList.toggle('is-more-left', more > 1 && row.scrollLeft > 1);
      row.classList.toggle('is-more-right', more > 1 && row.scrollLeft < more - 1);
    };
    row.addEventListener('scroll', paint, { passive: true });
    row.addEventListener('wheel', e => {
      if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      row.scrollLeft += e.deltaY;
    }, { passive: false });
    row.paintFade = paint;
    return row;
  }

  /* Inline rename inside a row: Enter or blur commits, Esc cancels. */
  function inlineRename(target, value, onCommit, focusBack) {
    const input = E('input', 'sg-input sg-lib-rename', { type: 'text', spellcheck: 'false', 'aria-label': 'Name' });
    input.value = value || '';
    target.replaceChildren(input);
    let done = false;
    const finish = save => {
      if (done) return; done = true;
      const v = input.value.trim();
      input.remove();
      target.textContent = value || '';
      if (save && v && v !== value) onCommit(v);
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); if (focusBack) focusBack(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); if (focusBack) focusBack(); }
      else e.stopPropagation();
    });
    input.addEventListener('blur', () => finish(true));
    ['pointerdown', 'click', 'dblclick'].forEach(t => input.addEventListener(t, e => e.stopPropagation()));
    input.focus(); input.select();
    return input;
  }
  function renaming(node) { return !!(node && node.querySelector('.sg-lib-rename')); }

  /* ================================================================ tabs */
  const TABS = [{ id: 'pages', label: 'Pages' }, { id: 'content', label: 'Content' }, { id: 'signatories', label: 'Signatories' }];
  function setTab(id, user) {
    if (!TABS.some(t => t.id === id)) id = 'pages';
    const changed = tab !== id;
    tab = id;
    if ($.tabs.getValue() !== id) $.tabs.setValue(id);
    $.pages.panel.hidden = id !== 'pages';
    $.content.panel.hidden = id !== 'content';
    $.sig.panel.hidden = id !== 'signatories';
    if (user) U.store.set(KEY.tab, id);
    renderJobs();
    if (changed || user != null) renderActive(true);
  }
  function renderActive(full) {
    if (!$.root) return;
    if (tab === 'pages') renderPages(full);
    else if (tab === 'content') renderContent();
    else renderSignatories();
  }
  let renderQueued = 0;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = frame($.root, () => { renderQueued = 0; renderActive(false); });
  }

  /* ================================================================ PAGES */
  function buildPages() {
    const P = $.pages = {};
    P.panel = E('div', 'sg-lib-panel sg-lib-pages', { role: 'tabpanel', 'aria-label': 'Pages' });
    P.add = ui.button({ label: 'Page', icon: 'plus', caret: true, title: 'Add a page after the current one', onClick: () => openTemplatePicker(P.add) });
    P.add.setAttribute('aria-haspopup', 'menu');
    P.add.dataset.sgMenuAnchor = '';
    P.count = E('span', 'sg-lib-count');
    P.panel.append(ui.toolRow([P.add, E('span', 'sg-lib-spacer'), P.count]));

    P.list = vlist({ className: 'sg-lib-pagelist', rowHeight: ROW.page, overscan: 4, label: 'Pages', create: createPageRow, render: renderPageRow });
    P.divider = E('div', 'sg-lib-split', { role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Resize the page list', tabindex: '0', title: 'Drag to resize the page list' });
    P.layerAdd = ui.button({ icon: 'plus', caret: true, title: 'Add a layer', ariaLabel: 'Add a layer', onClick: () => openLayerAddMenu(P.layerAdd) });
    P.layerAdd.dataset.sgMenuAnchor = '';
    P.layerSect = ui.sect({ title: 'Layers', key: 'lib.layers', actions: [P.layerAdd], onToggle: () => layoutSplit() });
    P.layerSect.el.classList.add('sg-lib-layers');
    P.layers = vlist({ className: 'sg-lib-layerlist', rowHeight: ROW.layer, overscan: 8, label: 'Layers', multi: true, create: createLayerRow, render: renderLayerRow });
    P.layerSect.body.append(P.layers.el);
    P.split = E('div', 'sg-lib-pages-split', null, [P.list.el, P.divider, P.layerSect.el]);
    P.panel.append(P.split);
    P.layerRows = [];

    // Page list interaction.
    P.list.el.addEventListener('click', e => {
      if (P.list.suppressClick) return;
      const row = e.target.closest('.sg-lib-prow'); if (!row) return;
      const i = +row.dataset.index, state = st(); if (!state || !state.content.pages[i]) return;
      if (e.target.closest('.sg-lib-more')) { pageMenu(e.target.closest('.sg-lib-more'), i); return; }
      choosePage(state.content.pages[i].id);
      row.focus({ preventScroll: true });
    });
    P.list.el.addEventListener('dblclick', e => {
      const row = e.target.closest('.sg-lib-prow'); if (!row || e.target.closest('.sg-lib-more')) return;
      renamePage(+row.dataset.index);
    });
    P.list.el.addEventListener('contextmenu', e => {
      const row = e.target.closest('.sg-lib-prow'); if (!row) return;
      e.preventDefault();
      pageMenu({ x: e.clientX, y: e.clientY, doc: docOf(row) }, +row.dataset.index);
    });
    P.list.el.addEventListener('keydown', pageKeys);
    P.list.el.addEventListener('focus', e => { if (e.target === P.list.el) { const i = M.pageIndex(st() || { content: { pages: [] } }, Studio.page); if (i >= 0) P.list.focusRow(i); } });
    attachReorder(P.list, {
      can: () => editReason() || true,
      moving: i => [i],
      range: () => [0, P.list.count],
      drop: (idx, to) => movePage(idx[0], to)
    });

    // Layer list interaction.
    P.layers.el.addEventListener('click', layerClick);
    P.layers.el.addEventListener('dblclick', e => {
      const row = e.target.closest('.sg-lib-lrow'); if (!row || e.target.closest('button')) return;
      const d = P.layerRows[+row.dataset.index];
      if (d && d.t === 'layer') renameLayer(d.id);
      else if (d && d.t === 'field') revealInspector('field', 'name');
    });
    P.layers.el.addEventListener('keydown', layerKeys);
    P.layers.el.addEventListener('contextmenu', e => {
      const row = e.target.closest('.sg-lib-lrow'); if (!row) return;
      const d = P.layerRows[+row.dataset.index]; if (!d || d.t !== 'layer') return;
      e.preventDefault();
      layerMenu({ x: e.clientX, y: e.clientY, doc: docOf(row) }, d.id);
    });
    attachReorder(P.layers, {
      can: i => { const d = P.layerRows[i]; return d && d.t === 'layer' ? (editReason() || true) : false; },
      moving: i => [i],
      range: () => { const idx = P.layerRows.map((d, i) => d.t === 'layer' ? i : -1).filter(i => i >= 0); return idx.length ? [idx[0], idx[idx.length - 1] + 1] : [0, 0]; },
      drop: (idx, to) => moveLayerRow(idx[0], to)
    });

    // The divider between the page list and the layers (DESIGN §11.1: the pages take up to 40 % until resized).
    P.divider.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      const H = P.split.clientHeight, y0 = e.clientY, h0 = P.list.el.offsetHeight;
      P.divider.setPointerCapture(e.pointerId);
      P.divider.classList.add('is-dragging');
      const move = ev => { P.splitPx = null; P.splitRatio = clamp((h0 + ev.clientY - y0) / H, 0.08, 0.92); layoutSplit(); };
      const up = () => {
        P.divider.classList.remove('is-dragging');
        P.divider.removeEventListener('pointermove', move); P.divider.removeEventListener('pointerup', up); P.divider.removeEventListener('pointercancel', up);
        U.store.set(KEY.split, P.splitRatio);
      };
      P.divider.addEventListener('pointermove', move); P.divider.addEventListener('pointerup', up); P.divider.addEventListener('pointercancel', up);
    });
    P.divider.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const H = P.split.clientHeight || 1;
      P.splitRatio = clamp((P.list.el.offsetHeight + (e.key === 'ArrowDown' ? ROW.page / 2 : -ROW.page / 2)) / H, 0.08, 0.92);
      layoutSplit(); U.store.set(KEY.split, P.splitRatio);
    });
  }

  function layoutSplit() {
    const P = $.pages; if (!P || !P.split) return;
    const H = P.split.clientHeight;
    if (!H) return;
    const state = st(), n = state ? state.content.pages.length : 0;
    const folded = P.layerSect.isFolded(), head = 21;
    let h;
    if (folded) h = H - head;
    else if (P.splitRatio != null) h = Math.round(H * P.splitRatio);
    else h = Math.min(n * ROW.page + 2, Math.round(H * 0.4));
    h = Math.round(clamp(h, Math.min(ROW.page + 2, H - head), folded ? H - head : Math.max(ROW.page, H - head - ROW.layer * 3)));
    if (P.list.el.style.height !== h + 'px') { P.list.el.style.height = h + 'px'; P.list.schedule(); P.layers.schedule(); }
  }

  function createPageRow() {
    const r = E('div', 'sg-lib-prow', { role: 'option', tabindex: '-1' });
    r.num = E('span', 'sg-lib-pnum');
    r.canvas = E('canvas', '', { 'data-preserve-typography': '' });
    r.thumb = E('span', 'sg-lib-pthumb', { 'aria-hidden': 'true' }, r.canvas);
    r.name = E('span', 'sg-lib-pname');
    r.meta = E('span', 'sg-lib-pmeta');
    r.air = E('span', 'sg-lib-onair', { title: 'This page is on the live output' }, [E('i', '', { 'aria-hidden': 'true' }), 'On air']);
    r.more = E('button', 'sg-lib-more', { type: 'button', tabindex: '-1', title: 'Page options', 'aria-label': 'Page options', 'data-sg-menu-anchor': '' }, ui.icon('options'));
    r.append(r.num, r.thumb, E('span', 'sg-lib-ptext', null, [r.name, r.meta]), r.air, r.more);
    return r;
  }
  function renderPageRow(r, i) {
    const state = st(), p = state && state.content.pages[i];
    if (!p) return;
    if (r.dataset.id !== p.id && renaming(r.name)) r.name.replaceChildren();
    r.dataset.id = p.id;
    const current = p.id === Studio.page;
    r.classList.toggle('is-selected', current);
    r.setAttribute('aria-selected', String(current));
    r.classList.toggle('is-dragging', !!($.pages.list.dragging && $.pages.list.dragging.has(i)));
    r.num.textContent = String(i + 1);
    if (!renaming(r.name)) r.name.textContent = p.name || 'Page ' + (i + 1);
    const fields = M.onPage(state, p.id), signed = fields.filter(s => s.signature).length;
    r.meta.textContent = fields.length ? plural(fields.length, 'field') + (signed ? ' · ' + signed + ' signed' : '') : 'No fields';
    const air = Studio.isOnAir(p.id);
    r.air.hidden = !air;
    r.classList.toggle('is-on-air', air);
    r.setAttribute('aria-label', 'Page ' + (i + 1) + ', ' + (p.name || '') + ', ' + r.meta.textContent + (air ? ', on air' : ''));
    r.title = (p.name || 'Page ' + (i + 1)) + ' · ' + r.meta.textContent;
    drawPageThumb(r, p.id);
  }

  /* ---- live page thumbnails: rendered by the engine at device pixels, cached per page, redrawn when the page,
         its fields, the document or the caption settings change (paper is never themed) ---- */
  const thumbs = new Map();     // pageId -> {gen, done, canvas, W, H, pending}
  function invalidateThumbs(which) {
    if (which === 'all') thumbs.forEach(t => { t.gen++; });
    else which.forEach(id => { const t = thumbs.get(id); if (t) t.gen++; });
  }
  function thumbBox(state, maxW, maxH, pid) {
    const a = M.docAspect(state, pid || null);   // the page's own shape (sign-page-sizes)
    let w = maxW, h = maxW / a;
    if (h > maxH) { h = maxH; w = maxH * a; }
    return { w: Math.max(6, Math.round(w)), h: Math.max(6, Math.round(h)) };
  }
  function blit(cv, src, W, H) {
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.drawImage(src, 0, 0);
  }
  function drawPageThumb(r, pid) {
    const state = st(), box = thumbBox(state, 62, 42, pid), k = dprOf(r), W = Math.round(box.w * k), H = Math.round(box.h * k);
    r.canvas.style.width = box.w + 'px'; r.canvas.style.height = box.h + 'px';
    const t = thumbs.get(pid);
    if (t && t.canvas && t.W === W && t.H === H) {
      blit(r.canvas, t.canvas, W, H);
      if (t.done === t.gen) return;
    } else if (!t || !t.canvas) {
      if (r.canvas.width !== W) r.canvas.width = W;
      if (r.canvas.height !== H) r.canvas.height = H;
      const g = r.canvas.getContext('2d'), p = M.page(state, pid);
      g.fillStyle = (p && p.bg) || '#FFFFFF'; g.fillRect(0, 0, W, H);
    }
    renderThumb(pid, W, H).then(c => { if (c && r.dataset.id === pid) blit(r.canvas, c, W, H); });
  }
  function renderThumb(pid, W, H) {
    let t = thumbs.get(pid);
    if (!t) { t = { gen: 1, done: 0 }; thumbs.set(pid, t); }
    if (t.pending && t.pendingGen === t.gen && t.pW === W && t.pH === H) return t.pending;
    const gen = t.gen;
    t.pendingGen = gen; t.pW = W; t.pH = H;
    const p = Studio.pageAssets(pid, true).then(assets => {
      const state = st();
      if (!state || !M.page(state, pid)) return null;
      const c = t.canvas && t.W === W && t.H === H ? t.canvas : global.document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, W, H);
      C.renderSigned(g, state, pid, { x: 0, y: 0, w: W, h: H }, assets, { darkness: 0 });
      t.canvas = c; t.W = W; t.H = H; t.done = gen;
      return c;
    }).catch(err => { console.warn('[Signing] page thumbnail failed', err); return null; })
      .then(c => { if (t.pending === p) t.pending = null; return c; });
    t.pending = p;
    return p;
  }

  function renderPages(full) {
    const P = $.pages, state = st();
    if (!state) { P.list.setCount(0); P.layers.setCount(0); P.count.textContent = ''; return; }
    const n = state.content.pages.length;
    P.count.textContent = plural(n, 'page');
    P.add.setDisabled(editReason() || false);
    layoutSplit();
    if (full || P.list.count !== n) P.list.setCount(n); else P.list.refresh();
    renderLayers();
  }
  function scrollCurrentPage() {
    const state = st(); if (!state) return;
    const i = M.pageIndex(state, Studio.page);
    if (i >= 0) $.pages.list.scrollTo(i);
  }
  function choosePage(pid) {
    if (pid !== Studio.page) Studio.setPage(pid);
    Studio.select({ kind: 'page', id: pid }, { source: 'library' });
    const state = st();
    if (state && state.settings && state.settings.page !== pid && !editReason()) {
      Studio.commit('Active page', [OPS.set(['settings', 'page'], pid)], { undo: false, live: true, quiet: true });
    }
  }
  function placePageInScene(pid, opts) {
    opts = opts || {};
    const state = st(), i = state ? M.pageIndex(state, pid) : -1, p = state && M.page(state, pid);
    if (!p) return;
    choosePage(pid);
    const cmp = Studio.module && Studio.module('compose');
    if (cmp && typeof cmp.placeInScene === 'function') {
      const label = ('Page ' + (i + 1) + (p.name && p.name !== 'Page ' + (i + 1) ? ' · ' + p.name : '')).slice(0, 120);
      cmp.placeInScene({
        type: 'signing',
        label,
        config: { project: '@self', channel: '@current', layer: 'page', page: pid, background: opts.background || 'paper', outline: !!opts.outline }
      }, { addNew: !!opts.addNew, replaceSigning: opts.replaceSigning !== false });
    }
  }
  function pageKeys(e) {
    if (isEditable(e.target) || e.defaultPrevented) return;
    const state = st(); if (!state) return;
    const n = state.content.pages.length, cur = M.pageIndex(state, Studio.page);
    const row = e.target.closest && e.target.closest('.sg-lib-prow');
    const i = row ? +row.dataset.index : cur;
    const go = j => { j = clamp(j, 0, n - 1); choosePage(state.content.pages[j].id); $.pages.list.focusRow(j); };
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey) { e.preventDefault(); const to = e.key === 'ArrowUp' ? i - 1 : i + 2; if (to >= 0 && to <= n) movePage(i, to); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); go(i - 1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); go(i + 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(n - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(i); }
    else if (e.key === 'F2') { e.preventDefault(); renamePage(i); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deletePage(state.content.pages[i] && state.content.pages[i].id); }
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); duplicatePage(state.content.pages[i] && state.content.pages[i].id); }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const r = $.pages.list.row(i); if (r) { const b = r.getBoundingClientRect(); pageMenu({ x: b.left + 40, y: b.bottom - 6, doc: docOf(r) }, i); }
    }
  }
  function pageMenu(anchor, i) {
    const state = st(), p = state && state.content.pages[i]; if (!p) return;
    const n = state.content.pages.length, ro = editReason();
    ui.menu(anchor, [
      { label: 'Show page in Broadcast scene', icon: 'screen', disabled: ro, run: () => placePageInScene(p.id, { background: 'paper' }) },
      { label: 'Place see-through page in scene', icon: 'layers', disabled: ro, run: () => placePageInScene(p.id, { background: 'clear', outline: true, addNew: true }) },
      { sep: true },
      { label: 'Rename', kbd: 'F2', icon: 'edit', disabled: ro, run: () => renamePage(i) },
      { label: 'Duplicate', kbd: 'Ctrl+D', icon: 'duplicate', disabled: ro, run: () => duplicatePage(p.id) },
      { label: 'Insert page after', sub: () => templateMenuItems(p.id) },
      { sep: true },
      { label: 'Move up', kbd: 'Alt+↑', disabled: ro || (i === 0 ? 'This is the first page' : false), run: () => movePage(i, i - 1) },
      { label: 'Move down', kbd: 'Alt+↓', disabled: ro || (i === n - 1 ? 'This is the last page' : false), run: () => movePage(i, i + 2) },
      { sep: true },
      { label: 'Delete…', kbd: 'Del', icon: 'remove', disabled: ro || (n <= 1 ? 'A project needs at least one page.' : false), run: () => deletePage(p.id) }
    ]);
  }
  function templateMenuItems(afterId) {
    const ro = editReason();
    // As Insert › Page: the Templates gallery (every design in the template folders, added after this page), then
    // Sign's built-in designs, named by their look.
    return [
      { label: 'Blank page', disabled: ro, run: () => addTemplatePage('blank', afterId) },
      { label: 'From Templates…', disabled: ro || (Studio.has('gallery.open') ? false : 'Templates are not available in this build.'), run: () => Studio.run('gallery.open', { use: 'new', after: afterId || Studio.page }) },
      { label: 'Built-in design', sub: Object.keys(SS.TEMPLATES).filter(k => k !== 'blank' && k !== 'artwork').map(k => ({ label: SS.TEMPLATES[k].label.replace(/\s+certificate$/i, ''), title: SS.TEMPLATES[k].detail, disabled: ro, run: () => addTemplatePage(k, afterId) })) },
      { label: 'Your artwork…', disabled: ro, run: () => importCommand({ kind: 'image', asPage: true }) },
      { sep: true },
      { label: 'Duplicate this page', disabled: ro, run: () => duplicatePage(afterId || Studio.page) },
      { label: 'From PDF or PowerPoint…', disabled: ro, run: () => importCommand({ kind: 'document', asPage: true }) }
    ];
  }

  /* Template picker (+ Page): engine-drawn previews of each starting design at the document's true proportions,
     filled with this project's details. */
  function openTemplatePicker(anchor) {
    const state = st(); if (!state) return;
    const ro = editReason();
    if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    const kinds = ['blank', 'gilded', 'guilloche', 'modern', 'launch', 'artwork'];
    const i = M.pageIndex(state, Studio.page);
    const grid = E('div', 'sg-lib-tpl-grid', { role: 'group', 'aria-label': 'Starting designs' });
    const cards = kinds.map((k, n) => {
      const t = SS.TEMPLATES[k] || { label: k, detail: '' };
      const cv = E('canvas', '', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
      const card = E('div', 'sg-lib-tpl-card', { role: 'menuitem', tabindex: n === 0 ? '0' : '-1', title: t.detail, dataset: { kind: k } }, [
        E('span', 'sg-lib-tpl-thumb', null, cv),
        E('span', 'sg-lib-tpl-label', { text: k === 'artwork' ? 'Your artwork…' : k === 'blank' ? 'Blank page' : t.label }),
        E('span', 'sg-lib-tpl-detail', { text: t.detail })]);
      card.addEventListener('click', () => { pop.close(); pick(k); });
      grid.append(card);
      return { card, cv, k };
    });
    const pick = k => k === 'artwork' ? importCommand({ kind: 'image', asPage: true }) : addTemplatePage(k);
    const foot = E('div', 'sg-lib-tpl-foot', null, [
      ui.button({ label: 'Duplicate this page', icon: 'duplicate', small: true, onClick: () => { pop.close(); duplicatePage(Studio.page); } }),
      ui.button({ label: 'From PDF or PowerPoint…', icon: 'import', small: true, onClick: () => { pop.close(); importCommand({ kind: 'document', asPage: true }); } })]);
    // All templates… opens the Templates gallery to add a design from the template folders after this page.
    const head = E('div', 'sg-lib-tpl-head', null, [E('span', 'sg-lib-tpl-title', { text: 'Add a page' }),
      E('span', 'sg-lib-tpl-where', { text: i >= 0 ? 'after page ' + (i + 1) : '' })].concat(Studio.has('gallery.open') ? [
      ui.button({ label: 'All templates…', icon: 'layers', small: true, className: 'sg-gal-entry', title: 'Choose a design from Templates', kbd: 'Ctrl+Shift+G',
        onClick: () => { const after = Studio.page; pop.close(); Studio.run('gallery.open', { use: 'new', after }); } })] : []));
    const content = E('div', 'sg-lib-tpl', null, [head, grid, foot]);
    const pop = ui.popover(anchor, content, { width: 324, role: 'menu', label: 'Add a page', className: 'sg-lib-tpl-pop' });
    cards.forEach(c => drawTemplatePreview(c.cv, state, c.k, { w: 146, h: 82 }));
    pop.place();
    grid.addEventListener('keydown', e => {
      const list = cards.map(c => c.card), at = list.indexOf(docOf(grid).activeElement);
      if (at < 0) return;
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
      if (step) { e.preventDefault(); const j = clamp(at + step, 0, list.length - 1); list.forEach((c, x) => { c.tabIndex = x === j ? 0 : -1; }); list[j].focus(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); list[at].click(); }
    });
  }
  function drawTemplatePreview(cv, state, kind, box) {
    const k = dprOf(cv), W = box.w, H = box.h;
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, W, H);
    const a = M.docAspect(state), pad = 9;
    let pw = W - pad * 2, ph = pw / a;
    if (ph > H - pad * 2) { ph = H - pad * 2; pw = ph * a; }
    const rect = { x: Math.round((W - pw) / 2), y: Math.round((H - ph) / 2), w: Math.round(pw), h: Math.round(ph) };
    const page = kind === 'artwork' || kind === 'blank' ? SS.newPage({ name: 'Page' }) : SS.templatePage(state, kind);
    g.save();
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 8; g.shadowOffsetY = 2;
    g.fillStyle = page.bg || '#FFFFFF'; g.fillRect(rect.x, rect.y, rect.w, rect.h);
    g.restore();
    try { C.renderPage(g, state, page, rect, {}, { darkness: 0 }); } catch (e) { /* preview only */ }
    if (kind === 'artwork') {
      g.save();
      g.strokeStyle = 'rgba(27,35,51,.35)'; g.setLineDash([3, 3]); g.lineWidth = 1;
      const ins = Math.round(Math.min(rect.w, rect.h) * 0.1);
      g.strokeRect(rect.x + ins + 0.5, rect.y + ins + 0.5, rect.w - ins * 2 - 1, rect.h - ins * 2 - 1);
      g.fillStyle = 'rgba(27,35,51,.6)'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '600 9px ' + SS.FONT;
      const tw = g.measureText('Your artwork').width, room = rect.w - ins * 2 - 4;
      if (tw > room) g.font = '600 ' + Math.max(5, 9 * room / tw).toFixed(1) + 'px ' + SS.FONT;
      g.fillText('Your artwork', rect.x + rect.w / 2, rect.y + rect.h / 2);
      g.restore();
    }
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1;
    g.strokeRect(rect.x - 0.5, rect.y - 0.5, rect.w + 1, rect.h + 1);
  }

  /* ---- page writes. Pages are inserted by setting the whole array with the ids it expects as preconditions,
         so another screen's change gives a 409 instead of a lost page. settings.page stays valid (§20 note 1). ---- */
  function isBlankPage(state, p) { return !!p && !p.layers.length && (!p.frame || p.frame === 'none'); }
  function insertPages(list, o) {
    o = o || {};
    const state = st(); if (!state || !list.length) return Promise.resolve({ ok: false });
    const pages = state.content.pages.slice();
    let at = o.afterId ? M.pageIndex(state, o.afterId) : M.pageIndex(state, Studio.page);
    let ids = list.map(p => p.id), add = list.slice();
    if (o.reuseBlank && at >= 0 && isBlankPage(state, pages[at])) {
      const keep = pages[at];
      pages[at] = Object.assign({}, add[0], { id: keep.id, name: add[0].name || keep.name });
      ids[0] = keep.id;
      add = add.slice(1);
    }
    pages.splice(at < 0 ? pages.length : at + 1, 0, ...add);
    const ops = [OPS.set(['content', 'pages'], pages)].concat(o.extraOps || []);
    // Every page is one scene (sign-scenes-pages-2026-11-23): each new page comes with its scene, named after it.
    const req = pageReqs(state).slice();
    if (add.length && Array.isArray(state.scenes)) {
      const names = new Set(state.scenes.map(s => String(s && s.name || '').trim().toLowerCase())), list = state.scenes.slice();
      add.forEach(p => {
        const base = String(p.name || 'Page').slice(0, 48).trim() || 'Page';
        let nm = base;
        for (let n = 2; names.has(nm.toLowerCase()) && n < 10000; n++) nm = base + ' ' + n;
        names.add(nm.toLowerCase());
        list.push(SS.newScene('signing', { page: p.id, name: nm }));
      });
      ops.push(OPS.set(['scenes'], list));
      req.push({ path: ['scenes'], eq: state.scenes });
    }
    return Studio.commit(o.label || 'Add page', ops, { require: req }).then(r => {
      if (!r.ok) return r;
      afterState(s => M.page(s, ids[0])).then(ok => {
        if (!ok) return;
        Studio.setPage(ids[0]);
        Studio.select({ kind: 'page', id: ids[0] }, { source: 'library' });
        scrollCurrentPage();
      });
      return Object.assign({ ids }, r);
    });
  }
  function addTemplatePage(kind, afterId) {
    const state = st(); if (!state) return;
    const page = SS.templatePage(state, kind);
    if (kind === 'blank') page.name = 'Page ' + (state.content.pages.length + 1);
    return insertPages([page], { afterId, label: kind === 'blank' ? 'Add page' : 'Add page: ' + SS.TEMPLATES[kind].label });
  }
  function duplicatePage(pid) {
    const state = st(), i = state ? M.pageIndex(state, pid) : -1;
    if (i < 0) return;
    const src = state.content.pages[i], copy = U.clone(src);
    copy.id = U.uid('p');
    copy.name = (src.name || 'Page ' + (i + 1)) + ' copy';
    copy.layers.forEach(l => { l.id = U.uid('l'); });
    return insertPages([copy], { afterId: pid, label: 'Duplicate page' });
  }
  function movePage(from, to) {
    const state = st(); if (!state) return;
    const pages = state.content.pages.slice();
    if (from < 0 || from >= pages.length || to === from || to === from + 1) return;
    const [p] = pages.splice(from, 1);
    pages.splice(to > from ? to - 1 : to, 0, p);
    const hadFocus = $.pages.list.el.contains(docOf($.pages.list.el).activeElement);
    Studio.commit('Move page', [OPS.set(['content', 'pages'], pages)], { require: pageReqs(state) }).then(r => {
      if (r.ok) afterState(s => M.pageIndex(s, p.id) === pages.indexOf(p)).then(() => {
        const to = pages.indexOf(p);
        if (hadFocus) $.pages.list.focusRow(to); else $.pages.list.scrollTo(to);
        Studio.announce('Moved ' + (p.name || 'the page') + ' to position ' + (to + 1) + '.');
      });
    });
  }
  function renamePage(i) {
    const state = st(), p = state && state.content.pages[i];
    if (!p) return;
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    const list = $.pages.list;
    list.scrollTo(i);
    const row = list.row(i); if (!row) return;
    inlineRename(row.name, p.name || 'Page ' + (i + 1), v => {
      const s2 = st(), j = M.pageIndex(s2, p.id); if (j < 0) return;
      Studio.commit('Rename page', [OPS.set(['content', 'pages', j, 'name'], v)], { require: [{ path: ['content', 'pages', j, 'id'], eq: p.id }] });
    }, () => { const r = list.row(M.pageIndex(st(), p.id)); if (r) r.focus({ preventScroll: true }); });
  }
  /* Delete confirms. A page holding signed fields needs a typed confirmation: the signatures stay in the record,
     but no page shows them (DESIGN §11.1). */
  async function deletePage(pid) {
    const state = st(), i = state ? M.pageIndex(state, pid) : -1;
    if (i < 0) return;
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    if (state.content.pages.length <= 1) { ui.toast('A project needs at least one page.', { kind: 'warn' }); return; }
    const p = state.content.pages[i], name = p.name || 'Page ' + (i + 1);
    const fields = M.onPage(state, pid), signed = fields.filter(s => s.signature), waiting = fields.length - signed.length;
    // A scene is its page (sign-scenes-pages-2026-11-23; the user: "Page and people go too"): its own scenes go with it
    // (a title card or a following Signing scene stays), and so do the people who sign only this page: its own
    // signatories, and the project's people when no other page of theirs is left. Never the scene on air.
    const ownSc = s => !!s && (s.type === 'signing' || s.type === 'showcase') && s.page === pid && s.follow !== 'signer';
    const gone = state.scenes.filter(ownSc), scenes = state.scenes.filter(s => !ownSc(s) && s && s.follow !== 'signer' && (s.page === pid || (s.card && s.card.page === pid)));
    const onAir = state.scenes.find(s => s && s.id === state.settings.scene);
    if (onAir && (gone.includes(onAir) || onAir.page === pid)) { ui.toast('Take another scene first: this page is on air.', { kind: 'warn' }); return; }
    const ownOf = s => (M.ownPerson ? M.ownPerson(state, s) : null), sharedLeft = state.content.pages.some(x => x.id !== pid && !(M.ownPage && M.ownPage(state, x.id)));
    const leave = fields.filter(s => ownOf(s) === pid || (!ownOf(s) && !sharedLeft));
    if (state.session && leave.some(s => s.id === state.session.signerId)) { ui.toast(M.displayName(state, state.signers[state.session.signerId]) + ' is signing on this page now.', { kind: 'warn' }); return; }
    const facts = [], stayWaiting = fields.filter(s => !s.signature && !leave.includes(s)).length;
    if (stayWaiting) facts.push(plural(stayWaiting, 'unsigned field') + (stayWaiting === 1 ? ' becomes' : ' become') + ' unplaced; you can move ' + (stayWaiting === 1 ? 'it' : 'them') + ' to another page.');
    if (gone.length) facts.push(gone.length === 1 ? 'Its scene, ' + gone[0].name + ', goes too.' : 'Its ' + gone.length + ' scenes go too.');
    if (leave.length) facts.push((leave.length <= 3 ? leave.map(s => M.displayName(state, s)).join(leave.length === 2 ? ' and ' : ', ') : leave.length + ' people') + (leave.length === 1 ? ' signs only this page and goes too.' : ' sign only this page and go too.'));
    if (scenes.length) facts.push(plural(scenes.length, 'scene') + ' ' + (scenes.length === 1 ? 'shows' : 'show') + ' this page and will show nothing until you choose another.');
    let ok;
    if (signed.length) ok = await typedConfirm({
      title: 'Delete "' + name + '"?',
      body: [plural(signed.length, 'person', 'people') + ' signed on this page. ' + (signed.every(s => leave.includes(s)) ? 'They sign only this page, so they go with it, with ' + (signed.length === 1 ? 'the signature.' : 'their signatures.')
        : 'Signatures on this page stay in the record, but no page shows them.') + ' A copy stays in Record › History.'].concat(facts),
      word: 'delete', ok: 'Delete page'
    });
    else ok = await ui.confirm({ title: 'Delete "' + name + '"?', body: ['Its layers are removed. You can undo this.'].concat(facts).join(' '), ok: 'Delete', danger: true });
    if (!ok) return;
    const s2 = st(), j = M.pageIndex(s2, pid); if (j < 0) return;
    const next = s2.content.pages[j + 1] || s2.content.pages[j - 1];
    const ops = [OPS.del(['content', 'pages', j])], req = [{ path: ['content', 'pages', j, 'id'], eq: pid }];
    if (s2.settings.page === pid) ops.push(OPS.set(['settings', 'page'], next.id));
    // Its scenes leave in the same change (sign-scenes-pages-2026-11-23); a following Signing scene turns to the next page.
    const air2 = s2.scenes.find(s => s && s.id === s2.settings.scene);
    if (air2 && (ownSc(air2) || air2.page === pid)) { ui.toast('Take another scene first: this page is on air.', { kind: 'warn' }); return; }
    if (s2.scenes.some(s => ownSc(s) || (s && s.follow === 'signer' && s.page === pid))) {
      ops.push(OPS.set(['scenes'], s2.scenes.filter(s => !ownSc(s)).map(s => s && s.follow === 'signer' && s.page === pid ? Object.assign({}, s, { page: next.id }) : s)));
      req.push({ path: ['scenes'], eq: s2.scenes });
    }
    // ... and the people who sign only this page (as Remove signatory does: their record and their place in the order).
    const leaving = leave.map(s => s.id).filter(id => s2.signers[id] && !(s2.session && s2.session.signerId === id));
    if (leaving.length) {
      leaving.forEach(id => ops.push(OPS.del(['signers', id])));
      ops.push(OPS.set(['order'], s2.order.filter(id => !leaving.includes(id))));
      req.push({ path: ['order'], eq: s2.order }, { path: ['session'], eq: s2.session || null });
    }
    if (Studio.page === pid) Studio.setPage(next.id);
    Studio.commit('Delete page', ops, { require: req, snapshotBefore: !!signed.length }).then(r => {
      if (r.ok) Studio.announce('Deleted ' + name + '.');
    });
  }
  /* A danger confirmation that unlocks only when the user types a word. */
  function typedConfirm(o) {
    const input = E('input', 'sg-input sg-lib-typed', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Type ' + o.word + ' to confirm' });
    const body = E('div', 'sg-lib-typedconfirm', null, [].concat(
      (Array.isArray(o.body) ? o.body : [o.body]).map(t => E('p', 'sg-dlg-text', { text: t })),
      [E('label', 'sg-lib-typed-label', null, ['Type ', E('b', '', { text: o.word }), ' to confirm']), input]));
    const dlg = ui.dialog({ title: o.title, width: 440, body, className: 'sg-confirm sg-lib-typed-dlg', cancelValue: false, buttons: [
      { label: 'Cancel', value: false },
      { label: o.ok || 'Delete', danger: true, default: true, value: true }
    ], focus: input });
    const go = dlg.buttons[1];
    go.setDisabled('Type ' + o.word + ' to confirm');
    input.addEventListener('input', () => go.setDisabled(input.value.trim().toLowerCase() === o.word ? false : 'Type ' + o.word + ' to confirm'));
    return dlg.result.then(v => v === true);
  }

  /* ---- layers of the current page (DESIGN §10): true render order, top to bottom ---- */
  function fieldsOpen(pid, n) {
    const m = U.store.get(KEY.fields, {});
    return pid in m ? !!m[pid] : n <= 8;
  }
  function layerRowsFor(state, pid) {
    const page = M.page(state, pid);
    if (!page) return [];
    const out = [], fields = M.onPage(state, pid);
    if (fields.length) {
      const open = fieldsOpen(pid, fields.length);
      out.push({ t: 'fields', n: fields.length, open });
      if (open) fields.forEach(s => out.push({ t: 'field', id: s.id }));
    }
    if (page.frame && page.frame !== 'none') out.push({ t: 'frame' });
    for (let i = page.layers.length - 1; i >= 0; i--) out.push({ t: 'layer', id: page.layers[i].id });
    out.push({ t: 'bg' });
    return out;
  }
  function layerName(state, l) {
    if (l.name) return l.name;
    if (l.type === 'text') { const t = String(l.text || '').split('\n')[0].trim(); return t ? (t.length > 40 ? t.slice(0, 40) + '…' : t) : 'Text'; }
    if (l.type === 'image') { const m = M.media(state, l.mediaId); return m ? m.name : 'Image'; }
    if (l.type === 'shape') return { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line' }[l.shape] || 'Shape';
    return 'Layer';
  }
  function renderLayers() {
    const P = $.pages, state = st(), pid = Studio.page;
    if (!state || !M.page(state, pid)) { P.layerRows = []; P.layers.setCount(0); P.layerSect.setTitle('Layers'); return; }
    P.layerSect.setTitle('Layers · ' + pageName(state, pid));
    P.layerSect.setCount(String(M.page(state, pid).layers.length || ''));
    P.layerRows = layerRowsFor(state, pid);
    if (P.layers.count !== P.layerRows.length) P.layers.setCount(P.layerRows.length); else P.layers.refresh();
  }
  function createLayerRow() {
    const r = E('div', 'sg-lib-lrow', { role: 'option', tabindex: '-1' });
    r.grip = E('span', 'sg-lib-grip', { 'aria-hidden': 'true' }, ui.icon('grip'));
    r.eye = E('button', 'sg-lib-lbtn sg-lib-eye', { type: 'button', tabindex: '-1' });
    r.lock = E('button', 'sg-lib-lbtn sg-lib-lock', { type: 'button', tabindex: '-1' });
    r.kind = E('span', 'sg-lib-lkind', { 'aria-hidden': 'true' });
    r.name = E('span', 'sg-lib-lname');
    r.meta = E('span', 'sg-lib-lmeta');
    r.append(r.grip, r.eye, r.lock, r.kind, r.name, r.meta);
    return r;
  }
  function setIcon(node, name, key) { if (node.dataset.icon === key) return; node.dataset.icon = key; node.replaceChildren(name ? ui.icon(name) : ''); }
  function renderLayerRow(r, i) {
    const state = st(), d = $.pages.layerRows[i], pid = Studio.page, page = M.page(state, pid);
    if (!d || !page) return;
    const key = d.t + ':' + (d.id || '');
    if (r.dataset.key !== key && renaming(r.name)) r.name.replaceChildren();
    r.dataset.key = key;
    r.className = 'sg-lib-lrow is-' + d.t;
    // Pinned rows keep the grip, eye and lock as spacers (never [hidden], which SHOWAVE's areas collapse to 0 px), so
    // every type icon and name lines up in one column.
    const pinned = d.t !== 'layer';
    [r.grip, r.eye, r.lock].forEach(n => { n.classList.toggle('is-spacer', pinned); if (pinned) n.setAttribute('aria-hidden', 'true'); else if (n !== r.grip) n.removeAttribute('aria-hidden'); });
    r.eye.disabled = r.lock.disabled = pinned;
    r.meta.textContent = '';
    r.removeAttribute('aria-expanded');
    let selected = false, label = '';
    if (d.t === 'fields') {
      setIcon(r.kind, d.open ? 'down' : 'right', d.open ? 'down' : 'right');
      r.name.textContent = 'Signature fields';
      r.meta.textContent = String(d.n);
      r.setAttribute('aria-expanded', String(d.open));
      r.title = d.open ? 'Hide the fields' : 'Show the fields';
      label = 'Signature fields, ' + d.n;
    } else if (d.t === 'field') {
      const s = state.signers[d.id];
      if (!s) return;
      const status = sigStatus(state, s);
      r.kind.dataset.icon = '';
      r.kind.replaceChildren(E('span', 'sg-lib-fnum', { text: numberText(M.number(state, s.id), state.order.length) }), ui.glyph(status.key));
      if (!renaming(r.name)) r.name.textContent = M.displayName(state, s);
      r.name.classList.toggle('is-placeholder', !(s.name && s.name.trim()));
      selected = Studio.isSelected('field', s.id);
      r.title = M.displayName(state, s) + (s.signature ? ' · signed' : '');
      label = 'Field ' + M.number(state, s.id) + ', ' + M.displayName(state, s) + ', ' + status.key;
    } else if (d.t === 'frame') {
      setIcon(r.kind, 'frame', 'frame');
      r.name.textContent = 'Frame · ' + ((SS.FRAMES[page.frame] || {}).label || page.frame);
      r.title = 'The page frame. Change it in Inspector › Page.';
      label = r.name.textContent;
    } else if (d.t === 'bg') {
      r.kind.dataset.icon = '';
      r.kind.replaceChildren(E('span', 'sg-lib-bgchip', { style: { background: page.bg || '#FFFFFF' } }));
      r.name.textContent = 'Background · ' + String(page.bg || '#FFFFFF').toUpperCase();
      r.title = 'The paper colour. Change it in Inspector › Page.';
      label = r.name.textContent;
    } else {
      const li = page.layers.findIndex(l => l.id === d.id), l = page.layers[li];
      if (!l) return;
      setIcon(r.kind, l.type === 'text' ? 'text' : l.type === 'image' ? 'image' : 'frame', l.type + (l.shape || ''));
      if (!renaming(r.name)) r.name.textContent = layerName(state, l);
      r.name.classList.remove('is-placeholder');
      const hidden = !!l.hidden, locked = !!l.locked;
      setIcon(r.eye, hidden ? 'invisible' : 'visible', hidden ? 'h' : 'v');
      r.eye.title = hidden ? 'Show layer' : 'Hide layer';
      r.eye.setAttribute('aria-label', r.eye.title);
      r.eye.setAttribute('aria-pressed', String(hidden));
      setIcon(r.lock, locked ? 'locked' : 'unlocked', locked ? 'l' : 'u');
      r.lock.title = locked ? 'Unlock layer' : 'Lock layer';
      r.lock.setAttribute('aria-label', r.lock.title);
      r.lock.setAttribute('aria-pressed', String(locked));
      r.classList.toggle('is-hidden', hidden);
      r.classList.toggle('is-locked', locked);
      const op = l.opacity == null ? 1 : +l.opacity;
      if (op < 0.995) r.meta.textContent = Math.round(op * 100) + ' %';
      selected = Studio.isSelected('layer', l.id);
      r.title = layerName(state, l) + (hidden ? ' · hidden' : '') + (locked ? ' · locked' : '');
      label = layerName(state, l) + ', ' + l.type + ' layer' + (hidden ? ', hidden' : '') + (locked ? ', locked' : '');
      r.classList.toggle('is-dragging', !!($.pages.layers.dragging && $.pages.layers.dragging.has(i)));
    }
    r.classList.toggle('is-selected', selected);
    r.setAttribute('aria-selected', String(selected));
    r.setAttribute('aria-label', label);
  }
  function layerClick(e) {
    const P = $.pages;
    if (P.layers.suppressClick) return;
    const row = e.target.closest('.sg-lib-lrow'); if (!row) return;
    const i = +row.dataset.index, d = P.layerRows[i], state = st(), pid = Studio.page;
    if (!d || !state) return;
    row.focus({ preventScroll: true });
    if (d.t === 'fields') {
      const m = U.store.get(KEY.fields, {}); m[pid] = !d.open; U.store.set(KEY.fields, m);
      renderLayers(); return;
    }
    if (d.t === 'frame' || d.t === 'bg') {
      Studio.select({ kind: 'page', id: pid }, { source: 'library' });
      revealInspector('page');
      return;
    }
    if (d.t === 'field') { selectMany('field', d.id, e, P.layerRows.filter(x => x.t === 'field').map(x => x.id)); return; }
    if (e.target.closest('.sg-lib-eye')) { toggleLayer(d.id, 'hidden'); return; }
    if (e.target.closest('.sg-lib-lock')) { toggleLayer(d.id, 'locked'); return; }
    selectMany('layer', d.id, e, P.layerRows.filter(x => x.t === 'layer').map(x => x.id));
  }
  /* Click, Ctrl+click (toggle) and Shift+click (range) selection for fields and layers, mirrored by the canvas. */
  const anchors = {};
  function selectMany(kind, id, e, ordered) {
    const sel = Studio.selection, cur = sel.kind === kind ? sel.ids.slice() : [];
    let ids, primary = id;
    if (e && e.shiftKey && anchors[kind] && ordered.includes(anchors[kind])) {
      const a = ordered.indexOf(anchors[kind]), b = ordered.indexOf(id);
      ids = ordered.slice(Math.min(a, b), Math.max(a, b) + 1);
    } else if (e && (e.ctrlKey || e.metaKey)) {
      ids = cur.includes(id) ? cur.filter(x => x !== id) : cur.concat(id);
      anchors[kind] = id;
      if (!ids.includes(primary)) primary = ids[ids.length - 1];
    } else { ids = [id]; anchors[kind] = id; }
    Studio.select(ids.length ? { kind, ids, id: primary } : null, { source: 'library' });
    if (ids.length === 1 && cmdOk('canvas.reveal', { kind, id })) Studio.run('canvas.reveal', { kind, id });
  }
  function inspectorVisible() {
    const h = Studio.regions && Studio.regions.inspector;
    if (!h || !h.isConnected || h.offsetParent === null || h.closest('[hidden],[inert]')) return false;
    const a = h.closest('.ol-area');
    return !a || (a.style.visibility !== 'hidden' && a.clientWidth > 0);
  }
  function editSignerDialog(id) {
    const state = st(), s = state && state.signers && state.signers[id];
    if (!s) return;
    const ro = editReason();
    if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    const pages = (state.content.pages || []).map((p, i) => [p.id, 'Page ' + (i + 1) + ' · ' + (p.name || 'Page ' + (i + 1))]);
    const curPage = s.marker && s.marker.page && M.page(state, s.marker.page) ? s.marker.page : (Studio.page || (pages[0] && pages[0][0]) || '');
    ui.form({
      title: 'Edit signatory · ' + M.displayName(state, s),
      ok: 'Save',
      fields: [
        { name: 'name', label: 'Name', type: 'text', value: s.name || '', placeholder: M.displayName(state, s) },
        { name: 'title', label: 'Title / Role', type: 'text', value: s.title || '', placeholder: 'Minister, Director, Author…' },
        { name: 'org', label: 'Organisation', type: 'text', value: s.org || '', placeholder: 'Organisation or company' },
        { name: 'page', label: 'Page', type: 'select', value: curPage, options: pages },
        { name: 'ink', label: 'Field ink', type: 'select', value: s.ink || 'auto', options: [['auto', 'Automatic (contrasts with page)'], ['light', 'Light ink'], ['dark', 'Dark ink']] }
      ]
    }).then(vals => {
      if (!vals) return;
      const s2 = st(), cur = s2 && s2.signers && s2.signers[id];
      if (!cur) return;
      const ops = [
        OPS.set(['signers', id, 'name'], String(vals.name || '').trim()),
        OPS.set(['signers', id, 'title'], String(vals.title || '').trim()),
        OPS.set(['signers', id, 'org'], String(vals.org || '').trim()),
        OPS.set(['signers', id, 'placeholder'], false),
        OPS.set(['signers', id, 'ink'], vals.ink === 'light' || vals.ink === 'dark' ? vals.ink : 'auto')
      ];
      if (vals.page && (!cur.marker || cur.marker.page !== vals.page) && !cur.signature) {
        const m = smartPlace(s2, cur, vals.page);
        ops.push(OPS.set(['signers', id, 'marker'], m));
      }
      Studio.commit('Edit signatory: ' + (String(vals.name || '').trim() || M.displayName(s2, cur)), ops);
    });
  }
  function revealInspector(section, focus) {
    if (section === 'field' && !inspectorVisible()) {
      const sel = Studio.selection;
      const id = (sel && sel.kind === 'field' && sel.id) || S.active;
      if (id) { editSignerDialog(id); return; }
    }
    if (cmdOk('inspector.reveal', { tab: 'design', section })) Studio.run('inspector.reveal', { tab: 'design', section, flash: true, focus: focus || null });
  }
  function findLayer(state, id) {
    for (let pi = 0; pi < state.content.pages.length; pi++) {
      const li = state.content.pages[pi].layers.findIndex(l => l.id === id);
      if (li >= 0) return { pi, li, page: state.content.pages[pi], layer: state.content.pages[pi].layers[li] };
    }
    return null;
  }
  function layerPath(f) { return ['content', 'pages', f.pi, 'layers', f.li]; }
  function layerReq(f) { return [{ path: ['content', 'pages', f.pi, 'id'], eq: f.page.id }, { path: layerPath(f).concat('id'), eq: f.layer.id }]; }
  function toggleLayer(id, key) {
    const state = st(), f = state && findLayer(state, id); if (!f) return;
    const v = !f.layer[key];
    const label = key === 'hidden' ? (v ? 'Hide layer' : 'Show layer') : (v ? 'Lock layer' : 'Unlock layer');
    Studio.commit(label, [OPS.set(layerPath(f).concat(key), v)], { require: layerReq(f) });
  }
  function renameLayer(id) {
    const state = st(), f = state && findLayer(state, id); if (!f) return;
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    const P = $.pages, i = P.layerRows.findIndex(d => d.t === 'layer' && d.id === id);
    P.layers.scrollTo(i);
    const row = P.layers.row(i); if (!row) return;
    inlineRename(row.name, layerName(state, f.layer), v => {
      const s2 = st(), g = findLayer(s2, id); if (!g) return;
      Studio.commit('Rename layer', [OPS.set(layerPath(g).concat('name'), v)], { require: layerReq(g) });
    }, () => { const r = P.layers.row(P.layerRows.findIndex(d => d.t === 'layer' && d.id === id)); if (r) r.focus({ preventScroll: true }); });
  }
  function deleteLayers(ids) {
    const state = st(); if (!state) return;
    const found = ids.map(id => findLayer(state, id)).filter(Boolean);
    if (!found.length) return;
    const byPage = {};
    found.forEach(f => { (byPage[f.pi] || (byPage[f.pi] = { f, gone: new Set() })).gone.add(f.layer.id); });
    const ops = [], req = [];
    Object.keys(byPage).forEach(pi => {
      const g = byPage[pi];
      ops.push(OPS.set(['content', 'pages', +pi, 'layers'], g.f.page.layers.filter(l => !g.gone.has(l.id))));
      req.push({ path: ['content', 'pages', +pi, 'id'], eq: g.f.page.id });
    });
    Studio.commit(found.length === 1 ? 'Remove layer' : 'Remove ' + found.length + ' layers', ops, { require: req }).then(r => { if (r.ok) Studio.select(null, { source: 'library' }); });
  }
  function moveLayerRow(fromRow, toRow) {
    const P = $.pages, state = st(), page = M.page(state, Studio.page);
    if (!page) return;
    const layerIdx = P.layerRows.map((d, i) => d.t === 'layer' ? i : -1).filter(i => i >= 0);
    const first = layerIdx[0], front = page.layers.slice().reverse();   // rows are front first
    const a = fromRow - first, b = toRow - first;
    if (a < 0 || a >= front.length || b === a || b === a + 1) return;
    const [l] = front.splice(a, 1);
    front.splice(b > a ? b - 1 : b, 0, l);
    const pi = M.pageIndex(state, page.id);
    Studio.commit('Reorder layers', [OPS.set(['content', 'pages', pi, 'layers'], front.reverse())], { require: [{ path: ['content', 'pages', pi, 'id'], eq: page.id }] });
  }
  function layerKeys(e) {
    if (isEditable(e.target) || e.defaultPrevented) return;
    const P = $.pages, row = e.target.closest && e.target.closest('.sg-lib-lrow');
    const n = P.layerRows.length; if (!n) return;
    const i = row ? +row.dataset.index : 0, d = P.layerRows[i];
    const focus = j => { j = clamp(j, 0, n - 1); const r = P.layers.focusRow(j); const dj = P.layerRows[j]; if (r && dj && (dj.t === 'layer' || dj.t === 'field')) selectMany(dj.t, dj.id, e.shiftKey ? e : null, P.layerRows.filter(x => x.t === dj.t).map(x => x.id)); };
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && d && d.t === 'layer') { e.preventDefault(); moveLayerRow(i, e.key === 'ArrowUp' ? i - 1 : i + 2); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focus(i - 1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); focus(i + 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (row) row.click(); }
    else if (e.key === 'F2' && d && d.t === 'layer') { e.preventDefault(); renameLayer(d.id); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && d && d.t === 'layer') {
      e.preventDefault();
      const sel = Studio.selection;
      deleteLayers(sel.kind === 'layer' && sel.ids.includes(d.id) ? sel.ids : [d.id]);
    }
  }
  function layerMenu(anchor, id) {
    const state = st(), f = state && findLayer(state, id); if (!f) return;
    const ro = editReason();
    ui.menu(anchor, [
      { label: 'Rename', kbd: 'F2', disabled: ro, run: () => renameLayer(id) },
      { label: f.layer.hidden ? 'Show layer' : 'Hide layer', disabled: ro, run: () => toggleLayer(id, 'hidden') },
      { label: f.layer.locked ? 'Unlock layer' : 'Lock layer', disabled: ro, run: () => toggleLayer(id, 'locked') },
      { sep: true },
      { label: 'Bring forward', cmd: 'arrange.order', arg: 'forward', kbd: 'Ctrl+]' },
      { label: 'Send backward', cmd: 'arrange.order', arg: 'backward', kbd: 'Ctrl+[' },
      { sep: true },
      { label: 'Remove', kbd: 'Del', icon: 'remove', disabled: ro, run: () => deleteLayers([id]) }
    ]);
  }
  function openLayerAddMenu(anchor) {
    ui.menu(anchor, [
      { label: 'Text', icon: 'text', cmd: 'insert.text', kbd: 'T' },
      { label: 'Image…', icon: 'image', cmd: 'insert.image' },
      { label: 'Image from the library', icon: 'image', run: () => setTab('content', true) },
      { sep: true },
      { label: 'Rectangle', cmd: 'insert.shape', arg: 'rect', kbd: 'R' },
      { label: 'Ellipse', cmd: 'insert.shape', arg: 'ellipse', kbd: 'O' },
      { label: 'Line', cmd: 'insert.shape', arg: 'line', kbd: 'L' },
      { sep: true },
      { label: 'Signature field', icon: 'edit', cmd: 'insert.field' }
    ], { align: 'right' });
  }

  /* ================================================================ CONTENT */
  const media = { filter: 'all', query: '', sel: new Set(), anchor: null, active: null, items: [], use: new Map(), cols: 2 };
  function buildContent() {
    const K = $.content = {};
    K.panel = E('div', 'sg-lib-panel sg-lib-content', { role: 'tabpanel', 'aria-label': 'Content' });
    K.import = ui.button({ label: 'Import', icon: 'import', caret: true, title: 'Import images, PDF, PowerPoint or video', kbd: 'Ctrl+Shift+K', onClick: () => openImportMenu(K.import) });
    K.import.setAttribute('aria-haspopup', 'menu');
    K.import.dataset.sgMenuAnchor = '';
    K.search = ui.search({ placeholder: 'Search content', onInput: v => { media.query = v; renderContent(); } });
    K.panel.append(ui.toolRow([K.import, K.search]));
    K.chips = chipRow(E('div', 'sg-lib-chips', { role: 'group', 'aria-label': 'Show' }));
    K.chip = {};
    [['all', 'All'], ['image', 'Images'], ['video', 'Video'], ['doc', 'From documents']].forEach(([id, label]) => {
      const c = ui.chip(label, { count: 0, on: id === 'all', onClick: () => { media.filter = id; renderContent(); } });
      K.chip[id] = c; K.chips.append(c);
    });
    K.grid = vlist({ className: 'sg-lib-tilegrid', rowHeight: TILE_ROW, overscan: 2, label: 'Content', multi: true, create: () => E('div', 'sg-lib-tilerow', { role: 'presentation' }), render: renderTileRow });
    K.empty = E('div', 'sg-lib-emptywrap', { hidden: true });
    K.panel.append(K.chips, K.grid.el, K.empty);
    K.grid.el.addEventListener('click', tileClick);
    K.grid.el.addEventListener('dblclick', e => {
      const t = e.target.closest('.sg-lib-tile[data-id]'); if (!t || e.target.closest('button')) return;
      const m = M.media(st(), t.dataset.id); if (!m) return;
      if (m.kind === 'video') useForScene(m.id); else placeOnPage(m.id);
    });
    K.grid.el.addEventListener('contextmenu', e => {
      const t = e.target.closest('.sg-lib-tile[data-id]'); if (!t) return;
      e.preventDefault();
      if (!media.sel.has(t.dataset.id)) { media.sel = new Set([t.dataset.id]); media.anchor = media.active = t.dataset.id; K.grid.refresh(); }
      mediaMenu({ x: e.clientX, y: e.clientY, doc: docOf(t) }, t.dataset.id);
    });
    K.grid.el.addEventListener('keydown', tileKeys);
  }
  function mediaKind(m) { return m.kind === 'video' ? 'video' : 'image'; }
  function fromDoc(m) { return !!(m.from && (m.from.doc || m.from.pptx)); }
  function mediaType(m) {
    const ext = extOf(m.file || m.name), mime = String(m.mime || '');
    const t = (/\/(\w+)/.exec(mime) || [])[1] || ext;
    return ({ jpeg: 'JPG', jpg: 'JPG', png: 'PNG', webp: 'WEBP', gif: 'GIF', mp4: 'MP4', webm: 'WEBM', quicktime: 'MOV', mov: 'MOV', m4v: 'M4V' })[String(t).toLowerCase()] || String(t || '').toUpperCase();
  }
  function mediaBadge(m) {
    if (m.from && m.from.doc) return 'PDF p' + (m.from.page || '');
    if (m.from && m.from.pptx) return 'PPTX ' + (m.from.slide || '');
    if (m.kind === 'video') return 'VIDEO' + (m.duration ? ' ' + clockOf(m.duration) : '');
    return mediaType(m);
  }
  function mediaMeta(m) {
    const dims = m.w && m.h ? m.w + ' × ' + m.h + ' px' : 'Size unknown';
    return dims + (m.bytes ? ' · ' + U.bytes(m.bytes) : '');
  }
  /* Where each image is used, and the lowest dpi it prints at (DESIGN §11.2 low resolution). */
  function mediaUse(state) {
    const use = new Map();
    const get = id => { let u = use.get(id); if (!u) { u = { pages: new Set(), scenes: 0, dpi: Infinity }; use.set(id, u); } return u; };
    state.content.pages.forEach(p => p.layers.forEach(l => {
      if (l.type !== 'image' || !l.mediaId) return;
      const u = get(l.mediaId); u.pages.add(p.id);
      const m = M.media(state, l.mediaId);
      if (!m || !m.w || !m.h || l.hidden) return;
      const D = M.pageDoc(state, p) || state.doc, lw = l.w * D.w, lh = l.h * D.h, a = m.w / m.h;   // the page's own size (sign-page-sizes)
      let dw, dh;
      if (l.fit === 'stretch') { dw = lw; dh = lh; }
      else if (l.fit === 'contain') { dw = Math.min(lw, lh * a); dh = dw / a; }
      else { dw = Math.max(lw, lh * a); dh = dw / a; }
      const dpi = Math.min(m.w / (dw / 25.4), m.h / (dh / 25.4));
      if (isFinite(dpi) && dpi > 0) u.dpi = Math.min(u.dpi, dpi);
    }));
    state.scenes.forEach(s => { if (s.mediaId) get(s.mediaId).scenes++; if (s.side && s.side.mediaId) get(s.side.mediaId).scenes++; });
    return use;
  }
  function renderContent() {
    const K = $.content, state = st();
    if (!state) { media.items = []; K.grid.setCount(0); return; }
    const all = state.content.media.filter(m => m && m.id);
    const counts = { all: all.length, image: all.filter(m => mediaKind(m) === 'image').length, video: all.filter(m => m.kind === 'video').length, doc: all.filter(fromDoc).length };
    Object.keys(K.chip).forEach(id => { K.chip[id].setCount(counts[id]); K.chip[id].setOn(media.filter === id); K.chip[id].hidden = id !== 'all' && !counts[id] && media.filter !== id; });
    K.chips.paintFade();
    const q = media.query.trim().toLowerCase();
    media.items = all.filter(m => (media.filter === 'all' || (media.filter === 'doc' ? fromDoc(m) : mediaKind(m) === media.filter)) &&
      (!q || String(m.name || '').toLowerCase().includes(q) || String((m.from && (m.from.doc || m.from.pptx)) || '').toLowerCase().includes(q)));
    media.use = mediaUse(state);
    [...media.sel].forEach(id => { if (!M.media(state, id)) media.sel.delete(id); });
    const ro = editReason();
    K.import.setDisabled(ro || false);
    const empty = !all.length;
    K.empty.hidden = !empty;
    K.grid.el.hidden = empty;
    K.chips.hidden = empty;
    if (empty) {
      if (!K.empty.firstChild) K.empty.append(ui.empty({ mark: 'image', title: 'Bring in your artwork', body: 'Import images, PDFs, PowerPoint and video, or drop files here.',
        actions: [
          ui.button({ label: 'Images…', icon: 'image', onClick: () => importCommand({ kind: 'image' }) }),
          ui.button({ label: 'PDF…', icon: 'file', onClick: () => importCommand({ kind: 'pdf' }) }),
          ui.button({ label: 'PowerPoint…', icon: 'slideshow', onClick: () => importCommand({ kind: 'powerpoint' }) }),
          ui.button({ label: 'Video…', icon: 'video', onClick: () => importCommand({ kind: 'video' }) })],
        small: 'Files are copied into the project. The originals stay where they are.' }));
      return;
    }
    const w = K.grid.el.clientWidth || K.panel.clientWidth || 272;
    media.cols = w >= 380 ? 3 : 2;
    K.grid.el.style.setProperty('--sg-lib-cols', media.cols);
    const n = media.items.length + 1;   // the import tile closes the grid
    K.grid.setCount(Math.ceil(n / media.cols));
  }
  function revealMedia(id) {
    const i = media.items.findIndex(m => m.id === id);
    if (i >= 0 && tab === 'content') $.content.grid.scrollTo(Math.floor(i / media.cols));
  }
  function renderTileRow(row, ri) {
    const state = st(); if (!state) return;
    row.replaceChildren();
    for (let c = 0; c < media.cols; c++) {
      const k = ri * media.cols + c;
      if (k < media.items.length) row.append(tileEl(state, media.items[k]));
      else if (k === media.items.length) row.append(addTileEl());
    }
  }
  function tileEl(state, m) {
    const sel = media.sel.has(m.id), video = m.kind === 'video';
    const t = E('div', 'sg-lib-tile' + (sel ? ' is-selected' : '') + (media.active === m.id ? ' is-active' : ''), { role: 'option', tabindex: media.active === m.id ? '0' : '-1', 'aria-selected': String(sel), dataset: { id: m.id } });
    const thumb = E('span', 'sg-thumb sg-lib-tile-thumb');
    if (m.thumb || (!video && m.file)) {
      const img = E('img', '', { alt: '', draggable: 'false', decoding: 'async', 'data-preserve-typography': '' });
      img.addEventListener('error', () => { img.remove(); thumb.prepend(E('span', 'sg-lib-tile-ph', null, ui.icon(video ? 'video' : 'image'))); }, { once: true });
      img.src = Studio.mediaUrl(m.id, true) || '';
      thumb.append(img);
    } else thumb.append(E('span', 'sg-lib-tile-ph', null, ui.icon(video ? 'video' : 'image')));
    thumb.append(E('span', 'sg-lib-badge', { text: mediaBadge(m) }));
    const u = media.use.get(m.id);
    if (u && u.dpi < 200) thumb.append(E('span', 'sg-lib-tile-warn', { title: 'Prints at ' + Math.round(u.dpi) + ' dpi. It may look soft.', role: 'img', 'aria-label': 'Low resolution' }, '!'));
    const acts = E('span', 'sg-lib-tile-acts');
    if (!video) acts.append(E('button', 'sg-lib-tact', { type: 'button', tabindex: '-1', title: 'Place on page', dataset: { act: 'place' } }, [ui.icon('file'), E('span', '', { text: 'Place' })]));
    acts.append(E('button', 'sg-lib-tact', { type: 'button', tabindex: '-1', title: 'Use for a new scene', dataset: { act: 'scene' } }, [ui.icon('screen'), E('span', '', { text: 'Scene' })]));
    thumb.append(acts, E('button', 'sg-lib-more sg-lib-tile-more', { type: 'button', tabindex: '-1', title: 'More', 'aria-label': 'More actions for ' + m.name, 'data-sg-menu-anchor': '', dataset: { act: 'menu' } }, ui.icon('options')));
    const name = E('span', 'sg-lib-tile-name', { text: m.name || 'Untitled' });
    const meta = E('span', 'sg-lib-tile-meta', { text: mediaMeta(m) });
    t.append(thumb, name, meta);
    const used = u ? [u.pages.size ? 'on ' + plural(u.pages.size, 'page') : '', u.scenes ? 'in ' + plural(u.scenes, 'scene') : ''].filter(Boolean).join(', ') : '';
    const origin = m.from && m.from.doc ? 'From ' + m.from.doc + ', page ' + m.from.page : m.from && m.from.pptx ? 'From ' + m.from.pptx + ', slide ' + m.from.slide : '';
    t.title = [m.name, (video ? mediaType(m) + ' video' : mediaType(m) + ' image') + ' · ' + mediaMeta(m) + (video && m.duration ? ' · ' + clockOf(m.duration) : ''), origin, used ? 'Used ' + used : 'Not used yet'].filter(Boolean).join('\n');
    t.setAttribute('aria-label', (m.name || 'Untitled') + ', ' + (video ? 'video' : 'image') + ', ' + mediaMeta(m));
    ui.dragSource(t, { type: 'media', data: () => ({ mediaId: m.id, kind: m.kind, name: m.name, w: m.w, h: m.h }), label: m.name });
    return t;
  }
  function addTileEl() {
    const t = E('div', 'sg-lib-tile is-add', { role: 'option', tabindex: '-1', title: 'Import images, PDF, PowerPoint or video. You can also drop files anywhere on the workspace.' });
    t.append(E('span', 'sg-lib-tile-thumb sg-lib-addwell', null, [ui.icon('import'), E('span', '', { text: 'Import or drop files' })]));
    return t;
  }
  function tileClick(e) {
    const K = $.content;
    const t = e.target.closest('.sg-lib-tile'); if (!t) return;
    if (t.classList.contains('is-add')) { openImportMenu(t.querySelector('.sg-lib-addwell') || t); return; }
    const id = t.dataset.id, act = e.target.closest('[data-act]');
    if (act) {
      if (act.dataset.act === 'place') placeOnPage(id);
      else if (act.dataset.act === 'scene') useForScene(id);
      else mediaMenu(act, id);
      return;
    }
    const ids = media.items.map(m => m.id);
    if (e.shiftKey && media.anchor && ids.includes(media.anchor)) {
      const a = ids.indexOf(media.anchor), b = ids.indexOf(id);
      media.sel = new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else if (e.ctrlKey || e.metaKey) {
      if (media.sel.has(id)) media.sel.delete(id); else media.sel.add(id);
      media.anchor = id;
    } else { media.sel = new Set([id]); media.anchor = id; }
    media.active = id;
    K.grid.refresh();
    const n = K.grid.el.querySelector('.sg-lib-tile[data-id="' + CSS.escape(id) + '"]');
    if (n) n.focus({ preventScroll: true });
  }
  function tileKeys(e) {
    if (isEditable(e.target) || e.defaultPrevented) return;
    const K = $.content, ids = media.items.map(m => m.id);
    if (!ids.length) return;
    let i = ids.indexOf(media.active);
    const move = d => {
      e.preventDefault();
      i = clamp((i < 0 ? 0 : i + d), 0, ids.length - 1);
      media.active = ids[i];
      if (e.shiftKey && media.anchor) { const a = ids.indexOf(media.anchor); media.sel = new Set(ids.slice(Math.min(a, i), Math.max(a, i) + 1)); }
      else { media.sel = new Set([ids[i]]); media.anchor = ids[i]; }
      K.grid.scrollTo(Math.floor(i / media.cols));
      K.grid.refresh();
      const n = K.grid.el.querySelector('.sg-lib-tile[data-id="' + CSS.escape(ids[i]) + '"]');
      if (n) n.focus({ preventScroll: true });
    };
    if (e.key === 'ArrowRight') move(1);
    else if (e.key === 'ArrowLeft') move(-1);
    else if (e.key === 'ArrowDown') move(media.cols);
    else if (e.key === 'ArrowUp') move(-media.cols);
    else if (e.key === 'Home') move(-ids.length);
    else if (e.key === 'End') move(ids.length);
    else if (e.key === 'Enter' && media.active) { e.preventDefault(); const m = M.media(st(), media.active); if (m) { if (m.kind === 'video') useForScene(m.id); else placeOnPage(m.id); } }
    else if (e.key === 'F2' && media.active) { e.preventDefault(); renameMedia(media.active); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && media.sel.size) { e.preventDefault(); removeMedia([...media.sel]); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); media.sel = new Set(ids); K.grid.refresh(); }
    else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && media.active) {
      e.preventDefault();
      const n = K.grid.el.querySelector('.sg-lib-tile[data-id="' + CSS.escape(media.active) + '"]');
      if (n) { const b = n.getBoundingClientRect(); mediaMenu({ x: b.left + 12, y: b.top + 24, doc: docOf(n) }, media.active); }
    }
  }
  function placeMediaInScene(id) {
    const state = st(), m = state && M.media(state, id); if (!m) return;
    const cmp = Studio.module && Studio.module('compose');
    if (cmp && typeof cmp.placeInScene === 'function') {
      cmp.placeInScene({
        type: m.kind === 'video' ? 'media' : 'image',
        label: (m.name || m.file || 'Media').slice(0, 120),
        config: {},
        media: m.id
      }, { addNew: true });
      return;
    }
    useForScene(id);
  }
  function mediaMenu(anchor, id) {
    const state = st(), m = state && M.media(state, id); if (!m) return;
    const ro = editReason(), video = m.kind === 'video';
    const many = media.sel.size > 1 && media.sel.has(id);
    ui.menu(anchor, [
      { label: 'Place in Broadcast scene', icon: 'layers', disabled: ro, run: () => placeMediaInScene(id) },
      { label: 'New page from this', icon: 'file', disabled: ro || (video ? 'Video plays in scenes. Use it for a scene.' : false), run: () => newPageFromMedia(id) },
      { label: 'Place on page', icon: 'image', disabled: ro || (video ? 'Video plays in scenes. Drop it on the Scenes strip.' : false), run: () => placeOnPage(id) },
      { label: 'Use for a new Sign scene', icon: 'screen', disabled: ro, run: () => useForScene(id) },
      { label: 'Match document size to this', icon: 'frame', disabled: ro || (video ? 'Match the document to an image or a PDF page.' : !m.w || !m.h ? 'The size of this image is not known.' : false), run: () => matchDocumentTo(id) },
      { sep: true },
      { label: 'Rename…', kbd: 'F2', disabled: ro, run: () => renameMedia(id) },
      { label: many ? 'Remove ' + media.sel.size + ' items from the project…' : 'Remove from the project…', icon: 'remove', kbd: 'Del', disabled: ro, run: () => removeMedia(many ? [...media.sel] : [id]) }
    ]);
  }
  function openImportMenu(anchor) {
    const ro = editReason();
    const desktop = !!(global.OpenLiveDesktop && typeof global.OpenLiveDesktop.selectOriginalFiles === 'function');
    ui.menu(anchor, [
      { label: 'Images…', icon: 'image', disabled: ro, run: () => importCommand({ kind: 'image' }) },
      { label: 'PDF…', icon: 'file', disabled: ro, run: () => importCommand({ kind: 'pdf' }) },
      { label: 'PowerPoint…', icon: 'slideshow', disabled: ro, run: () => importCommand({ kind: 'powerpoint' }) },
      { label: 'Video…', icon: 'video', disabled: ro, run: () => importCommand({ kind: 'video' }) },
      { sep: true },
      { label: 'SHOWAVE media…', icon: 'folder', disabled: desktop ? 'This build of SHOWAVE does not share its media library with workspaces yet. Use Images… or Video….' : 'Available in the SHOWAVE app.' }
    ], { focusFirst: false });
  }

  /* ---- media actions ---- */
  function newPageFromMedia(id) {
    const state = st(), m = state && M.media(state, id); if (!m) return;
    const page = SS.templatePage(state, 'artwork', id);
    page.name = stemOf(m.name);
    return insertPages([page], { label: 'New page from ' + m.name });
  }
  /* An image layer on the current page: contained, at most 60 % of the page width, centred (DESIGN §11.2). */
  function placeOnPage(id) {
    const state = st(), m = state && M.media(state, id), pid = Studio.page, pi = M.pageIndex(state, pid);
    if (!m || pi < 0) return;
    if (m.kind === 'video') { ui.toast('Video plays in scenes. Drop it on the Scenes strip.', { kind: 'warn' }); return; }
    const d = M.pageDoc(state, pid) || state.doc, a = m.w && m.h ? m.w / m.h : 1.5;   // the page's own size (sign-page-sizes)
    let wmm = d.w * 0.6, hmm = wmm / a;
    if (hmm > d.h * 0.8) { hmm = d.h * 0.8; wmm = hmm * a; }
    const w = wmm / d.w, h = hmm / d.h;
    const layer = { id: U.uid('l'), type: 'image', mediaId: id, x: (1 - w) / 2, y: (1 - h) / 2, w, h, fit: 'contain', opacity: 1, name: stemOf(m.name) };
    Studio.commit('Place ' + m.name, [OPS.push(['content', 'pages', pi, 'layers'], layer)], { require: [{ path: ['content', 'pages', pi, 'id'], eq: pid }] }).then(r => {
      if (!r.ok) return;
      afterState(s => !!findLayer(s, layer.id)).then(ok => { if (ok) Studio.select({ kind: 'layer', id: layer.id }, { source: 'library' }); });
    });
  }
  function useForScene(id) {
    const state = st(), m = state && M.media(state, id); if (!m) return;
    const bcs = Studio.module && Studio.module('bcstudio');
    if (bcs && typeof bcs.view === 'function' && bcs.view() === 'broadcast') {
      placeMediaInScene(id);
      return;
    }
    const scene = SS.newScene('media', { mediaId: id, name: stemOf(m.name) });
    // The whole array (not a push): Lock on air compares the PGM scene inside it and lets the addition through.
    Studio.commit('Add scene: ' + scene.name, [OPS.set(['scenes'], state.scenes.concat(scene))], { require: state.scenes.map((s, i) => ({ path: ['scenes', i, 'id'], eq: s.id })) }).then(r => {
      if (!r.ok) return;
      afterState(s => !!M.scene(s, scene.id)).then(ok => {
        if (!ok) return;
        Studio.select({ kind: 'scene', id: scene.id }, { source: 'library' });
        if (cmdOk('scenes.reveal', { scene: scene.id })) Studio.run('scenes.reveal', { scene: scene.id });
        ui.toast('Added the scene ' + Studio.sceneLabel(st(), M.scene(st(), scene.id)) + '.');
      });
    });
  }
  function renameMedia(id) {
    const state = st(), m = state && M.media(state, id); if (!m) return;
    ui.prompt({ title: 'Rename', label: 'Name', value: m.name || '', ok: 'Rename', validate: v => v ? true : 'Give it a name.' }).then(v => {
      if (!v || v === m.name) return;
      const s2 = st(), i = s2.content.media.findIndex(x => x.id === id); if (i < 0) return;
      Studio.commit('Rename ' + m.name, [OPS.set(['content', 'media', i, 'name'], v)], { require: [{ path: ['content', 'media', i, 'id'], eq: id }] });
    });
  }
  /* Removes the records from the project. The files stay on disk (content-addressed), so undo brings them back. */
  async function removeMedia(ids) {
    const state = st(); if (!state) return;
    ids = ids.filter(id => M.media(state, id));
    if (!ids.length) return;
    const use = mediaUse(state);
    const pages = new Set(), scenes = ids.reduce((n, id) => n + ((use.get(id) || {}).scenes || 0), 0);
    ids.forEach(id => ((use.get(id) || {}).pages || new Set()).forEach(p => pages.add(p)));
    const one = ids.length === 1 ? M.media(state, ids[0]) : null;
    const label = one ? 'Remove ' + one.name : 'Remove ' + ids.length + ' items';
    const removeOps = s => [OPS.set(['content', 'media'], s.content.media.filter(m => !ids.includes(m.id)))];
    // Artwork the audience sees now: refused while the on-air page or scene is locked (the commit toasts the reason
    // with Unlock), and named in the confirm when unlocked.
    if (Studio.lockReason(removeOps(state))) { Studio.commit(label, removeOps(state)); return; }
    const onAir = Studio.onAirMedia ? ids.some(id => Studio.onAirMedia().has(id)) : false;
    if (pages.size || scenes) {
      const where = [pages.size ? plural(pages.size, 'page') : '', scenes ? plural(scenes, 'scene') : ''].filter(Boolean).join(' and ');
      const live = onAir ? ' ' + (one ? 'It is' : 'One of them is') + ' on air now: the audience output loses it at once.' : '';
      const ok = await ui.confirm({ title: one ? 'Remove "' + one.name + '" from the project?' : 'Remove ' + ids.length + ' items from the project?',
        body: (one ? 'It is' : 'They are') + ' used on ' + where + '. Those show nothing until you choose another image.' + live + ' The file stays on this computer.', ok: 'Remove', danger: true });
      if (!ok) return;
    }
    const s2 = st();
    Studio.commit(label, removeOps(s2),
      { require: [{ path: ['content', 'media'], eq: s2.content.media }] }).then(r => {
      if (!r.ok) return;
      ids.forEach(id => media.sel.delete(id));
      ui.toast((one ? 'Removed ' + one.name : 'Removed ' + ids.length + ' items') + ' from the project. The file stays on this computer.', { action: Studio.canUndo() ? { label: 'Undo', run: () => Studio.undo() } : null });
    });
  }

  /* ---- document size from artwork: physical size for PDF pages, else the current long edge at the artwork's
         proportions. Sizes within 2 mm of a preset snap to it (DESIGN §14.2). ---- */
  function matchDims(state, src) {
    let w, h;
    if (src.mm) { w = src.mm[0]; h = src.mm[1]; }
    else {
      const long = Math.max(state.doc.w, state.doc.h), a = src.aspect || 1;
      if (a >= 1) { w = long; h = long / a; } else { h = long; w = long * a; }
    }
    const L = SS.DOC_LIMITS;
    w = clamp(round1(w), L.min, L.max); h = clamp(round1(h), L.min, L.max);
    const near = (a, b) => Math.abs(a - b) <= 2;
    const p = SS.DOC_PRESETS.find(x => (near(x.w, w) && near(x.h, h)) || (near(x.h, w) && near(x.w, h)));
    if (p) { const lo = Math.min(p.w, p.h), hi = Math.max(p.w, p.h); if (w >= h) { w = hi; h = lo; } else { w = lo; h = hi; } }
    return { w, h, preset: p ? p.id : 'custom', orientation: w > h ? 'landscape' : w < h ? 'portrait' : (state.doc.orientation || 'portrait') };
  }
  function docOps(state, t) {
    const d = state.doc, ops = [];
    if (Math.abs(d.w - t.w) > 0.05) ops.push(OPS.set(['doc', 'w'], t.w));
    if (Math.abs(d.h - t.h) > 0.05) ops.push(OPS.set(['doc', 'h'], t.h));
    if (d.orientation !== t.orientation) ops.push(OPS.set(['doc', 'orientation'], t.orientation));
    if (d.preset !== t.preset) ops.push(OPS.set(['doc', 'preset'], t.preset));
    return ops;
  }
  function dimsText(t) { return ui.units.dims(t.w, t.h, 'mm', true) + ' ' + t.orientation; }
  function presetName(t) { const p = SS.DOC_PRESETS.find(x => x.id === t.preset); return p ? p.label.replace(/ x /g, ' × ') : 'Custom'; }
  function sourceDims(m) {
    if (m.from && Array.isArray(m.from.mm) && m.from.mm[0] > 0) return { mm: m.from.mm };
    return m.w && m.h ? { aspect: m.w / m.h } : null;
  }
  async function matchDocumentTo(id) {
    const state = st(), m = state && M.media(state, id); if (!m) return;
    const src = sourceDims(m); if (!src) { ui.toast('The size of this image is not known.', { kind: 'warn' }); return; }
    const t = matchDims(state, src), ops = docOps(state, t);
    if (!ops.length) { ui.toast('The document already matches ' + m.name + '.'); return; }
    const before = { w: state.doc.w, h: state.doc.h, orientation: state.doc.w > state.doc.h ? 'landscape' : 'portrait' };
    const reflow = Math.abs(before.w / before.h - t.w / t.h) > 0.005;
    const body = E('div', 'sg-lib-match', null, [
      E('div', 'sg-lib-match-row', null, [matchDiagram(before, t, 96, 72), E('div', 'sg-lib-match-text', null, [
        E('div', 'sg-lib-match-new', { text: presetName(t) + ' · ' + dimsText(t) }),
        E('div', 'sg-lib-match-old', { text: 'Now ' + dimsText(before) }),
        E('div', 'sg-lib-match-src', { text: src.mm ? 'The physical size of the PDF page.' : 'Keeps the long edge at ' + ui.units.fmtMmShort(Math.max(before.w, before.h)) + ' mm and takes the proportions of the artwork.' })])]),
      reflow ? ui.note('Layouts are stored relative to the page. Changing its proportions reflows them.', 'warn') : null]);
    const ok = await ui.dialog({ title: 'Match the document to "' + m.name + '"?', width: 440, body, className: 'sg-lib-match-dlg', buttons: [
      { label: 'Cancel', value: false }, { label: 'Match document', primary: true, default: true, value: true }] }).result;
    if (ok !== true) return;
    Studio.commit('Match document to ' + m.name, docOps(st(), t)).then(r => { if (r.ok) Studio.announce('The document is now ' + dimsText(t) + '.'); });
  }
  /* Old frame dashed, new frame in accent, at a common scale (DESIGN §14.2). */
  function matchDiagram(before, after, W, H) {
    const cv = E('canvas', 'sg-lib-match-diagram', { 'data-preserve-typography': '', role: 'img', 'aria-label': 'Before and after' });
    const draw = () => {
      const k = dprOf(cv);
      cv.width = Math.round(W * k); cv.height = Math.round(H * k); cv.style.width = W + 'px'; cv.style.height = H + 'px';
      const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H);
      const s = Math.min((W - 6) / Math.max(before.w, after.w), (H - 6) / Math.max(before.h, after.h));
      const box = (d, dash, colour, fill) => {
        const w = Math.round(d.w * s), h = Math.round(d.h * s), x = Math.round((W - w) / 2) + 0.5, y = Math.round((H - h) / 2) + 0.5;
        g.save(); g.setLineDash(dash); g.strokeStyle = colour; g.lineWidth = 1;
        if (fill) { g.fillStyle = fill; g.fillRect(x, y, w - 1, h - 1); }
        g.strokeRect(x, y, w - 1, h - 1); g.restore();
      };
      const accent = cssVar(cv, '--color-accent', '#0A84FF');
      box(after, [], accent, 'rgba(255,255,255,.92)');
      box(before, [3, 2], cssVar(cv, '--n500', '#909192'));
    };
    frame(cv, draw);
    cv.redraw = draw;
    return cv;
  }

  /* ================================================================ IMPORT PIPELINE */
  const ACCEPT = {
    image: 'image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp,.avif',
    pdf: '.pdf,application/pdf',
    powerpoint: '.pptx,.ppsx,.pptm,.ppsm',
    document: '.pdf,application/pdf,.pptx,.ppsx,.pptm,.ppsm',
    video: 'video/*,.mp4,.webm,.mov,.m4v',
    media: 'image/*,video/*,.pdf,.pptx,.ppsx,.pptm,.ppsm,.svg,.signtemplate',
    list: '.csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values'
  };
  const DESKTOP_KIND = { image: 'image', pdf: 'pdf', powerpoint: 'powerpoint', video: 'video', document: 'files', media: 'files', list: 'files' };
  function classify(f) {
    const ext = extOf(f.name), type = String(f.type || '').toLowerCase();
    if (ext === 'signtemplate') return 'template';
    if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
    if (['pptx', 'ppsx', 'pptm', 'ppsm'].includes(ext)) return 'pptx';
    if (['ppt', 'pps'].includes(ext)) return 'ppt-legacy';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
    if (['jfif', 'pjpeg', 'jpe'].includes(ext)) return 'image-jpeg';
    if (['svg', 'bmp', 'avif', 'ico', 'tif', 'tiff', 'heic', 'heif'].includes(ext)) return 'image-convert';
    if (/^image\/(png|jpe?g|webp|gif)$/.test(type)) return 'image';
    if (/^image\//.test(type)) return 'image-convert';
    if (['mp4', 'webm', 'mov', 'm4v'].includes(ext) || /^video\/(mp4|webm|quicktime|x-m4v)$/.test(type)) return 'video';
    if (/^video\//.test(type) || ['mkv', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'm2ts', 'mts', '3gp'].includes(ext)) return 'video-other';
    if (/^audio\//.test(type) || ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'wma'].includes(ext)) return 'audio';
    if (['csv', 'tsv', 'txt'].includes(ext) || /^text\/(csv|plain|tab-separated-values)$/.test(type)) return 'list';
    return 'other';
  }
  function refusal(f, kind) {
    const n = f.name;
    if (kind === 'ppt-legacy') return n + ' uses the old binary PowerPoint format. Save it as .pptx, then import it.';
    if (kind === 'video-other') return n + ': SHOWAVE Sign plays MP4, WebM and MOV video. Convert it first.';
    if (kind === 'audio') return n + ': audio files are not used in Sign scenes.';
    if (kind === 'list') return n + ' is a list. Use Signatories › Add › Import CSV… to add people.';
    return n + ' is not an image, video, PDF or PowerPoint.';
  }
  /* The desktop's native picker (original files from this computer) when SHOWAVE offers it, else a file input. */
  function pickFiles(kind, multiple) {
    const D = global.OpenLiveDesktop;
    if (D && typeof D.selectOriginalFiles === 'function') {
      return Promise.resolve().then(() => D.selectOriginalFiles({ kind: DESKTOP_KIND[kind] || 'files' })).then(r => {
        if (!r || r.canceled || r.cancelled) return [];
        if (r.error) throw new Error(r.error);
        const list = (Array.isArray(r.files) ? r.files : []).map(desktopFile);
        return multiple === false ? list.slice(0, 1) : list;
      });
    }
    // A browser opens its file chooser only from a user gesture; say so instead of failing silently.
    const ua = global.navigator && global.navigator.userActivation;
    if (ua && !ua.isActive) {
      ui.toast('Choose the files from Library › Content › Import, or drop them on the workspace.', { kind: 'info' });
      return Promise.resolve([]);
    }
    return new Promise(resolve => {
      const d = global.document;
      d.querySelectorAll('.sg-lib-file-input').forEach(n => n.remove());
      const input = E('input', 'sg-lib-file-input', { type: 'file', accept: ACCEPT[kind] || ACCEPT.media, multiple: multiple === false ? null : true, tabindex: '-1', 'aria-hidden': 'true' });
      let done = false;
      const finish = files => { if (done) return; done = true; input.remove(); resolve(files); };
      input.addEventListener('change', () => finish([...(input.files || [])]));
      input.addEventListener('cancel', () => finish([]));
      d.body.append(input);
      input.click();
    });
  }
  /* A file chosen with the desktop picker: read its bytes only when the import reaches it. */
  function desktopFile(rec) {
    return { name: rec.name || 'file', size: rec.size || 0, type: rec.type || '', lastModified: rec.lastModified || Date.now(), desktop: true,
      read() {
        return fetch(rec.url, { cache: 'no-store' }).then(r => {
          if (!r.ok) throw new Error('SHOWAVE could not read ' + rec.name + ' (' + r.status + ').');
          return r.blob();
        }).then(b => new File([b], rec.name, { type: rec.type || b.type || '', lastModified: rec.lastModified || Date.now() }));
      } };
  }
  function materialise(f) { return f && typeof f.read === 'function' ? f.read() : Promise.resolve(f); }

  function importCommand(arg) {
    arg = arg || {};
    const ro = editReason();
    if (ro) { ui.toast(ro, { kind: 'warn' }); return false; }
    // Files handed over by another area (the canvas passes PDFs and PowerPoint dropped on the page) skip the picker.
    if (arg.files && arg.files.length) { importFiles([...arg.files], arg); return true; }
    const kind = { image: 'image', document: 'document', video: 'video', pdf: 'pdf', powerpoint: 'powerpoint' }[arg.kind] || 'media';
    if (!arg.asPage) setTab('content', true);
    pickFiles(kind, true).then(files => { if (files.length) importFiles(files, arg); })
      .catch(e => ui.toast(e.message || 'The file picker failed.', { kind: 'error' }));
    return true;
  }
  /* The one entry for every import: picks, drops anywhere, first-run "Your artwork…" / "A PDF or PowerPoint…".
     o: {asPage, matchDocument, allowLists} */
  async function importFiles(files, o) {
    o = o || {};
    const ro = editReason();
    if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    const plain = [], docs = [], lists = [], refused = [], packs = [];
    files.forEach(f => {
      const k = classify(f);
      if (k === 'image' || k === 'image-jpeg' || k === 'image-convert' || k === 'video') plain.push(f);
      else if (k === 'pdf' || k === 'pptx') docs.push(f);
      // A template pack (.signtemplate) opens in the Templates gallery, which reads it and adds it as a page.
      else if (k === 'template') { if (Studio.has('gallery.importPack')) packs.push(f); else refused.push(f.name + ' is a template pack. Templates are not available in this build.'); }
      else if (k === 'list' && o.allowLists) lists.push(f);
      else refused.push(refusal(f, k));
    });
    if (refused.length === 1) ui.toast(refused[0], { kind: 'warn' });
    else if (refused.length > 1) ui.toast(refused.length + ' files were not imported. ' + refused[0], { kind: 'warn' });
    if (lists.length) importListFile(lists[0]);
    if (packs.length) Studio.run('gallery.importPack', { files: packs });
    if (plain.length) {
      if (!o.asPage && tab === 'signatories') setTab('content', true);
      runMediaJob(plain, o);
    }
    for (const f of docs) {
      // One Import dialog at a time; the next opens when this one hands its pages to a job or is cancelled.
      await openDocumentImport(f, o);
    }
  }

  /* ---- jobs: pinned progress rows above the Pages and Content lists (never a modal spinner) ---- */
  const jobs = [];
  function newJob(title) {
    const j = { id: U.uid('j'), title, detail: '', frac: 0, error: null, ac: new AbortController(), actions: null };
    j.el = E('div', 'sg-lib-job', { role: 'group', 'aria-label': title });
    j.titleEl = E('span', 'sg-lib-job-title', { text: title });
    j.detailEl = E('span', 'sg-lib-job-detail');
    j.bar = ui.progress(0, { label: title });
    j.btns = E('span', 'sg-lib-job-btns');
    j.err = E('div', 'sg-lib-job-error', { hidden: true });
    j.el.append(E('div', 'sg-lib-job-line', null, [j.titleEl, j.detailEl]), E('div', 'sg-lib-job-line', null, [j.bar, j.btns]), j.err);
    j.set = p => {
      if (p.title != null) { j.title = p.title; j.titleEl.textContent = p.title; }
      if (p.detail != null) { j.detail = p.detail; j.detailEl.textContent = p.detail; }
      if (p.frac != null) { j.frac = p.frac; j.bar.setValue(p.frac); }
    };
    j.cancelBtn = ui.button({ label: 'Cancel', small: true, onClick: () => { j.ac.abort(); j.set({ detail: 'Cancelling…' }); j.cancelBtn.setDisabled('Cancelling…'); if (j.onCancel) j.onCancel(); } });
    j.btns.append(j.cancelBtn);
    j.fail = (message, acts) => {
      j.error = message;
      j.set({ detail: 'Stopped' });
      j.el.classList.add('is-failed');
      j.err.hidden = false;
      j.err.textContent = message;
      j.btns.replaceChildren(
        ui.button({ label: 'Retry', small: true, onClick: () => { j.clearFail(); acts.retry(); } }),
        ui.button({ label: 'Skip', small: true, title: 'Skip this file and continue', onClick: () => { j.clearFail(); acts.skip(); } }),
        ui.button({ label: 'Cancel', small: true, onClick: () => { j.clearFail(); j.ac.abort(); acts.cancel(); } }));
    };
    j.clearFail = () => { j.error = null; j.el.classList.remove('is-failed'); j.err.hidden = true; j.btns.replaceChildren(j.cancelBtn); };
    j.end = () => { const i = jobs.indexOf(j); if (i >= 0) jobs.splice(i, 1); j.el.remove(); renderJobs(); };
    jobs.push(j);
    renderJobs();
    return j;
  }
  function renderJobs() {
    if (!$.jobs) return;
    jobs.forEach(j => { if (j.el.parentNode !== $.jobs) $.jobs.append(j.el); });
    $.jobs.hidden = !jobs.length || tab === 'signatories';
  }
  function cancelled(e, j) { return (j && j.ac.signal.aborted) || (e && (e.cancelled || e.name === 'AbortError')); }

  /* Images (any format the browser decodes; others become PNG) and video, uploaded as they are. */
  function runMediaJob(files, o) {
    const n = files.length;
    const j = newJob(n === 1 ? files[0].name : 'Importing ' + plural(n, 'file'));
    const added = [], warnings = [];
    let i = 0, sentBefore = 0;
    async function step() {
      while (i < n) {
        if (j.ac.signal.aborted) return finish(true);
        const f = files[i];
        const lead = n > 1 ? (i + 1) + ' of ' + n + ' · ' : '';
        j.set({ title: n === 1 ? f.name : 'Importing ' + plural(n, 'file') + ' · ' + f.name, detail: lead + (f.desktop ? 'Reading…' : 'Preparing…'), frac: i / n });
        try {
          const file = await materialise(f);
          if (j.ac.signal.aborted) return finish(true);
          const rec = await importOne(file, j, (loaded, total) => {
            j.set({ detail: lead + mb(sentBefore + loaded) + ' sent', frac: (i + (total ? loaded / total : 0)) / n });
          }, warnings);
          sentBefore += file.size || 0;
          if (rec) added.push(rec);
          i++;
        } catch (e) {
          if (cancelled(e, j)) return finish(true);
          j.fail(f.name + ': ' + (e.message || e), { retry: () => step(), skip: () => { i++; step(); }, cancel: () => finish(true) });
          return;
        }
      }
      finish(false);
    }
    let ended = false;
    function finish(wasCancelled) {
      if (ended) return; ended = true;
      j.end();
      warnings.forEach(w => ui.toast(w, { kind: 'warn' }));
      if (wasCancelled) { ui.toast('Import cancelled.' + (added.length ? ' ' + plural(added.length, 'file') + (added.length === 1 ? ' is' : ' are') + ' in the library.' : '')); return; }
      if (!added.length) return;
      const images = added.filter(m => m.kind !== 'video');
      if (o.asPage && images.length) {
        const state = st();
        const pages = images.map(m => { const p = SS.templatePage(state, 'artwork', m.id); p.name = stemOf(m.name); return p; });
        let extra = [];
        if (o.matchDocument && images[0].w && images[0].h) {
          extra = docOps(state, matchDims(state, { aspect: images[0].w / images[0].h }));
          const lock = extra.length && Studio.lockReason(extra);
          if (lock) { ui.toast('The document size was not changed: ' + lock, { kind: 'warn' }); extra = []; }
        }
        insertPages(pages, { reuseBlank: true, extraOps: extra, label: pages.length === 1 ? 'New page from ' + images[0].name : 'Add ' + pages.length + ' pages from artwork' })
          .then(r => { if (r && r.ok) ui.toast(pages.length === 1 ? 'Added a page with ' + images[0].name + '.' : 'Added ' + pages.length + ' pages with your artwork.'); });
      } else {
        Studio.announce('Imported ' + plural(added.length, 'file') + '.');
        if (added.length > 1 || o.toast) ui.toast('Imported ' + plural(added.length, 'file') + ' into the library.');
        media.sel = new Set(added.map(m => m.id)); media.active = added[added.length - 1].id;
        afterState(s => added.every(m => M.media(s, m.id))).then(() => { renderContent(); revealMedia(media.active); });
      }
    }
    step();
    return j;
  }
  async function importOne(file, j, onBytes, warnings) {
    const kind = classify(file);
    let blob = file;
    const meta = { name: file.name, displayName: stemOf(file.name), kind: 'image', signal: j.ac.signal,
      onProgress: p => { if (p.phase === 'upload') onBytes(p.loaded, p.total); else j.set({ detail: p.phase === 'thumb' ? 'Adding to the project…' : j.detail }); } };
    if (kind === 'image-jpeg') { blob = new File([file], stemOf(file.name) + '.jpg', { type: 'image/jpeg' }); meta.name = blob.name; }
    if (kind === 'image-convert') { j.set({ detail: 'Converting to PNG…' }); blob = await convertToPng(file); meta.name = stemOf(file.name) + '.png'; }
    if (kind === 'video') {
      meta.kind = 'video';
      j.set({ detail: 'Reading the video…' });
      const pr = await Studio.probe(file, 'video').catch(() => ({}));
      if (pr && pr.w && pr.h && pr.thumb) Object.assign(meta, { w: pr.w, h: pr.h, duration: pr.duration, thumb: pr.thumb });
      else warnings.push(file.name + ' was added, but this computer cannot play it here. Scenes using it may stay empty. Convert it to MP4 (H.264) if it does not play.');
    }
    return Studio.uploadMedia(blob, meta);
  }
  async function convertToPng(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await U.loadImage(url);
      let w = img.naturalWidth || img.width || 0, h = img.naturalHeight || img.height || 0;
      const svg = extOf(file.name) === 'svg' || /svg/.test(file.type || '');
      if (!w || !h) { w = 2048; h = 2048; }
      // Vector art is rasterised large enough to print sharply; everything stays under 8192 px per side.
      let k = svg ? Math.max(1, 4096 / Math.max(w, h)) : 1;
      k = Math.min(k, 8192 / Math.max(w, h));
      const c = global.document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await toBlob(c, 'image/png');
      c.width = c.height = 1;
      return blob;
    } catch (e) {
      throw new Error('This computer cannot read ' + (extOf(file.name) || 'this').toUpperCase() + ' images. Save it as PNG or JPEG, then import it.');
    } finally { URL.revokeObjectURL(url); }
  }

  /* ---- PDF and PowerPoint (DESIGN §14.2) ---- */
  let pdfjsLib = null;
  function loadPdfjs() {
    if (!pdfjsLib) {
      const url = n => new URL('./vendor/pdfjs/' + n, global.document.baseURI).href;
      // The same module record openlive-documents.js imports, so both share one pdf.js and one worker setting.
      pdfjsLib = import(url('pdf.mjs')).then(mod => {
        if (mod.GlobalWorkerOptions && !mod.GlobalWorkerOptions.workerSrc) mod.GlobalWorkerOptions.workerSrc = url('pdf.worker.mjs');
        return mod;
      }).catch(e => { pdfjsLib = null; throw e; });
    }
    return pdfjsLib;
  }
  /* SHOWAVE's original-document players render at most 1920 px per page and do not report a PDF page's physical size.
     For print, the pdf.js document that OpenLiveDocuments.openPlayer opens is captured (through its pdfjs option), so
     pages can be measured in points and rendered at the document's dpi. Without it the player's own frames are used. */
  async function openDocPlayer(file, kind, signal, onProgress) {
    if (kind === 'pptx') {
      if (!global.OpenLivePowerPoint || typeof global.OpenLivePowerPoint.openPlayer !== 'function') throw new Error('The PowerPoint player is not available in this build of SHOWAVE.');
      return { player: await global.OpenLivePowerPoint.openPlayer(file, { signal, onProgress }), pdf: null };
    }
    if (!global.OpenLiveDocuments || typeof global.OpenLiveDocuments.openPlayer !== 'function') throw new Error('The PDF player is not available in this build of SHOWAVE.');
    let captured = null, lib = null;
    try { lib = await loadPdfjs(); } catch (e) { lib = null; }
    const opts = { signal, onProgress };
    if (lib && typeof lib.getDocument === 'function') {
      opts.pdfjs = Object.assign(Object.create(null), lib, {
        getDocument(params) { const task = lib.getDocument(params); task.promise.then(pdf => { captured = pdf; }, () => {}); return task; }
      });
    }
    const player = await global.OpenLiveDocuments.openPlayer(file, opts);
    return { player, pdf: captured };
  }
  async function pdfPageMm(pdf, index) {
    const page = await pdf.getPage(index + 1);
    try { const v = page.getViewport({ scale: 1 }); return [v.width * 25.4 / 72, v.height * 25.4 / 72]; }
    finally { try { page.cleanup(); } catch (e) { /* ignore */ } }
  }
  async function renderPdfPage(pdf, index, dpi, signal) {
    const page = await pdf.getPage(index + 1);
    try {
      const unit = page.getViewport({ scale: 1 });
      const scale = Math.min(dpi / 72, 8192 / Math.max(unit.width, unit.height), Math.sqrt(40e6 / (unit.width * unit.height)));
      const vp = page.getViewport({ scale });
      const c = global.document.createElement('canvas');
      c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
      const g = c.getContext('2d', { alpha: false });
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      const task = page.render({ canvasContext: g, viewport: vp, background: '#fff' });
      const abort = () => { try { task.cancel(); } catch (e) { /* done */ } };
      if (signal) signal.addEventListener('abort', abort, { once: true });
      try { await task.promise; } finally { if (signal) signal.removeEventListener('abort', abort); }
      return { canvas: c, own: true, mm: [unit.width * 25.4 / 72, unit.height * 25.4 / 72] };
    } finally { try { page.cleanup(); } catch (e) { /* ignore */ } }
  }
  function thumbJpeg(src) {
    const k = Math.min(1, 360 / Math.max(src.width, src.height));
    const c = global.document.createElement('canvas');
    c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
    return toBlob(c, 'image/jpeg', 0.84).then(b => { c.width = c.height = 1; return b; });
  }
  function parseRange(text, count) {
    const out = new Set();
    String(text || '').split(/[,;\s]+/).forEach(part => {
      const m = /^(\d+)?\s*(?:-|–|\.\.)\s*(\d+)?$/.exec(part) || /^(\d+)$/.exec(part);
      if (!m) return;
      if (m.length === 2) { const v = +m[1]; if (v >= 1 && v <= count) out.add(v - 1); return; }
      const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : count;
      for (let v = Math.max(1, Math.min(a, b)); v <= Math.min(count, Math.max(a, b)); v++) out.add(v - 1);
    });
    return out;
  }
  function rangeText(set) {
    const v = [...set].sort((a, b) => a - b).map(x => x + 1), out = [];
    for (let i = 0; i < v.length; i++) {
      let j = i; while (j + 1 < v.length && v[j + 1] === v[j] + 1) j++;
      out.push(j > i + 1 ? v[i] + '-' + v[j] : j === i + 1 ? v[i] + ', ' + v[j] : String(v[i]));
      i = j;
    }
    return out.join(', ');
  }
  function unsupportedNotes(list) {
    const groups = new Map();
    (list || []).forEach(w => { const g = groups.get(w.code) || { msg: w.message, slides: [] }; if (w.slide != null && !g.slides.includes(w.slide + 1)) g.slides.push(w.slide + 1); groups.set(w.code, g); });
    const out = [];
    groups.forEach((g, code) => {
      const s = g.slides.sort((a, b) => a - b), which = s.length ? (s.length === 1 ? 'Slide ' : 'Slides ') + joinList(s.map(String)) : '';
      if (code === 'transition') return;
      if (code === 'smartart') out.push((which || 'Some slides') + (s.length === 1 ? ' uses' : ' use') + " SmartArt that SHOWAVE can't draw. " + (s.length === 1 ? 'It imports' : 'They import') + ' without it.');
      else if (code === 'animation') out.push((which || 'Some slides') + (s.length === 1 ? ' has' : ' have') + ' animations. Each slide imports in its finished state.');
      else if (code === 'ole') out.push((which || 'Some slides') + (s.length === 1 ? ' has' : ' have') + ' embedded objects. Their stored picture is used.');
      else if (code === 'embedded-fonts') out.push('Fonts embedded in the presentation are not loaded. Installed fonts are used instead.');
      else if (code === 'macros') out.push('Macros are never run.');
      else out.push((which ? which + ': ' : '') + g.msg);
    });
    return out;
  }

  function openDocumentImport(src, o) {
    o = o || {};
    return new Promise(resolve => {
      const state0 = st();
      if (!state0) { resolve(); return; }
      const kind = classify(src) === 'pdf' ? 'pdf' : 'pptx', unit = kind === 'pdf' ? 'page' : 'slide';
      const D = { kind, unit, name: src.name, stem: stemOf(src.name), count: 0, player: null, pdf: null, sel: new Set(), mm: [], tiles: [],
        closed: false, handed: false, ac: new AbortController(), lastClick: null };
      const blankDesign = state0.content.pages.every(p => !p.layers.length);
      const asPage0 = o.asPage !== false;

      // ---- left: page grid
      const grid = E('div', 'sg-lib-imp-grid', { role: 'group', 'aria-label': 'Pages to import' });
      const rangeIn = ui.text({ placeholder: 'For example 1-3, 5', ariaLabel: 'Pages to import', onInput: v => { if (!D.count) return; D.sel = parseRange(v, D.count); paintSel(false); } });
      const selCount = E('span', 'sg-lib-imp-count');
      const tools = E('div', 'sg-lib-imp-tools', null, [
        ui.button({ label: 'All', small: true, onClick: () => { D.sel = new Set(D.tiles.map((t, i) => i)); paintSel(true); } }),
        ui.button({ label: 'None', small: true, onClick: () => { D.sel = new Set(); paintSel(true); } }),
        rangeIn, selCount]);
      const main = E('div', 'sg-lib-imp-main', null, [tools, grid]);

      // ---- right: Add as, document size, notes
      const radio = U.uid('sg-lib-addas-');
      const rPages = E('input', '', { type: 'radio', name: radio, value: 'pages' }), rLib = E('input', '', { type: 'radio', name: radio, value: 'library' });
      rPages.checked = asPage0; rLib.checked = !asPage0;
      const addAs = E('div', 'sg-lib-imp-radios', { role: 'radiogroup', 'aria-label': 'Add as' }, [
        E('label', 'sg-lib-radio', null, [rPages, E('span', '', null, [E('b', '', { text: 'New pages' }), E('small', '', { text: 'Each ' + unit + ' becomes a page with the artwork across it.' })])]),
        E('label', 'sg-lib-radio', null, [rLib, E('span', '', null, [E('b', '', { text: 'Library images only' }), E('small', '', { text: 'Place them yourself later.' })])])]);
      const match = ui.toggle({ checked: o.matchDocument != null ? !!o.matchDocument : blankDesign, label: kind === 'pdf' ? 'Match the document size to the PDF page' : 'Match the document to the slide proportions', onChange: () => paintMatch() });
      const matchInfo = E('div', 'sg-lib-imp-matchinfo');
      const res = E('div', 'sg-lib-imp-res');
      const notes = E('div', 'sg-lib-imp-notes');
      const side = E('div', 'sg-lib-imp-side', null, [E('div', 'sg-lib-imp-label', { text: 'Add as' }), addAs,
        E('div', 'sg-lib-imp-label', { text: 'Document' }), match, matchInfo, res, notes]);

      const status = E('span', 'sg-lib-imp-status', { text: 'Opening ' + src.name + '…' });
      const bar = ui.progress(0, { label: 'Preparing previews' });
      const foot = E('div', 'sg-lib-imp-foot', null, [status, bar]);
      const body = E('div', 'sg-lib-imp', null, [main, side]);
      const dlg = ui.dialog({ title: 'Import "' + src.name + '"', width: 760, body, className: 'sg-lib-import-dlg', buttons: [
        { label: 'Cancel', value: null },
        { label: 'Import', primary: true, default: true, run: () => { start(); return true; } }
      ], onClose: () => { D.closed = true; if (!D.handed) { D.ac.abort(); release(); } resolve(); } });
      dlg.foot.prepend(foot);
      const go = dlg.buttons[1];
      go.setDisabled('Opening the ' + (kind === 'pdf' ? 'PDF' : 'presentation') + '…');
      const setTitle = () => { const t = dlg.el.querySelector('.sg-dlg-title'); if (t) t.textContent = 'Import "' + src.name + '"' + (D.count ? ' · ' + plural(D.count, unit) : ''); };
      function release() { if (D.player) { try { D.player.release(); } catch (e) { /* closed */ } D.player = null; } }

      function paintSel(updateField) {
        D.tiles.forEach((t, i) => { const on = D.sel.has(i); t.chk.checked = on; t.el.classList.toggle('is-selected', on); });
        const n = D.sel.size;
        selCount.textContent = n + ' of ' + D.count + ' selected';
        if (updateField) rangeIn.value = n === D.count ? '' : rangeText(D.sel);
        go.setLabel(n ? 'Import ' + plural(n, unit) : 'Import');
        go.setDisabled(!D.count ? 'Opening…' : n ? false : 'Choose at least one ' + unit + '.');
        paintMatch();
      }
      function firstSel() { return [...D.sel].sort((a, b) => a - b)[0]; }
      function target() {
        const state = st(); if (!state) return null;
        const i = firstSel(); if (i == null) return null;
        if (D.mm[i]) return matchDims(state, { mm: D.mm[i] });
        const p = D.player, a = p && p.width && p.height ? p.width / p.height : null;
        if (D.tiles[i] && D.tiles[i].aspect) return matchDims(state, { aspect: D.tiles[i].aspect });
        return a ? matchDims(state, { aspect: a }) : null;
      }
      function paintMatch() {
        const state = st(); if (!state) return;
        const on = match.getValue(), t = target();
        matchInfo.replaceChildren();
        matchInfo.hidden = !t;
        if (!t) return;
        const before = { w: state.doc.w, h: state.doc.h, orientation: state.doc.w > state.doc.h ? 'landscape' : 'portrait' };
        const same = !docOps(state, t).length;
        const diagram = matchDiagram(before, t, 64, 48);
        matchInfo.append(diagram, E('div', 'sg-lib-imp-matchtext', null, [
          E('div', '', { text: same ? 'Already ' + dimsText(t) : dimsText(t) }),
          same ? null : E('small', '', { text: '(now ' + dimsText(before) + ')' }),
          !D.mm[firstSel()] && kind === 'pdf' && D.pdf === null && D.count ? E('small', '', { text: 'The page size could not be read, so the proportions are used.' }) : null]));
        matchInfo.classList.toggle('is-off', !on);
        const sizes = new Set([...D.sel].map(i => D.mm[i] ? D.mm[i].map(v => Math.round(v)).join('x') : null).filter(Boolean));
        notes.querySelectorAll('.is-sizes').forEach(n => n.remove());
        if (sizes.size > 1) { const n = ui.note('The pages differ in size. The document takes the size of ' + unit + ' ' + (firstSel() + 1) + '.', 'info'); n.classList.add('is-sizes'); notes.append(n); }
      }
      function setResolution() {
        const state = st(), dpi = importDpi(state);
        if (kind === 'pdf') res.textContent = D.pdf ? 'Pages render at ' + dpi + ' dpi for print.' : 'Pages render at up to 1920 px on the long edge.';
        else res.textContent = 'Slides render at ' + (D.player && D.player.width ? D.player.width + ' × ' + D.player.height + ' px' : 'up to 1920 × 1080 px') + ', the PowerPoint player\'s limit.';
      }

      // Click toggles a page, Shift+click adds the range from the last click.
      grid.addEventListener('click', e => {
        const tile = e.target.closest('.sg-lib-imp-tile'); if (!tile) return;
        const i = +tile.dataset.index, onInput = e.target.tagName === 'INPUT';
        if (!onInput) e.preventDefault();
        if (e.shiftKey && D.lastClick != null) {
          for (let k = Math.min(D.lastClick, i); k <= Math.max(D.lastClick, i); k++) D.sel.add(k);
        } else if (onInput) { if (e.target.checked) D.sel.add(i); else D.sel.delete(i); }
        else if (D.sel.has(i)) D.sel.delete(i); else D.sel.add(i);
        D.lastClick = i;
        paintSel(true);
      });

      function start() {
        if (!D.player || !D.sel.size) return;
        D.handed = true;
        D.closed = true;
        const indices = [...D.sel].sort((a, b) => a - b);
        const t = match.getValue() ? target() : null;
        runDocJob(D, indices, { asPage: rPages.checked, target: t });
        resolve();
      }

      (async () => {
        try {
          const opened = await openDocPlayer(src instanceof File || src instanceof Blob ? src : await materialise(src), kind, D.ac.signal, p => {
            if (D.closed) return;
            if (p && p.message) status.textContent = p.message.replace(/^Reading original /, 'Reading ') + (p.percent != null ? ' · ' + Math.round(p.percent) + ' %' : '');
            if (p && p.percent != null) bar.setValue(p.percent / 100 * 0.3);
          });
          if (D.closed) { try { opened.player.release(); } catch (e) { /* closed */ } return; }
          D.player = opened.player; D.pdf = opened.pdf;
          D.count = D.player.count;
          setTitle();
          setResolution();
          for (let i = 0; i < D.count; i++) {
            const cv = E('canvas', '', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
            const chk = E('input', '', { type: 'checkbox', tabindex: '0', 'aria-label': (unit === 'page' ? 'Page ' : 'Slide ') + (i + 1) });
            const size = E('span', 'sg-lib-imp-size');
            const el = E('label', 'sg-lib-imp-tile is-pending', { dataset: { index: String(i) }, title: (unit === 'page' ? 'Page ' : 'Slide ') + (i + 1) }, [
              E('span', 'sg-lib-imp-thumb', null, cv),
              E('span', 'sg-lib-imp-cap', null, [chk, E('span', 'sg-lib-imp-n', { text: String(i + 1) }), size])]);
            grid.append(el);
            D.tiles.push({ el, cv, chk, size, aspect: null });
            D.sel.add(i);
          }
          if (kind === 'pptx') {
            const n = unsupportedNotes(D.player.unsupported);
            n.forEach(t => notes.append(ui.note(t, 'warn')));
          }
          paintSel(true);
          // Previews fill in one page at a time (each frame is copied before the next renders: 3-canvas cache).
          for (let i = 0; i < D.count; i++) {
            if (D.closed) return;
            status.textContent = 'Preparing previews · ' + (i + 1) + ' of ' + D.count;
            bar.setValue(0.3 + 0.7 * i / D.count);
            const t = D.tiles[i];
            try {
              if (D.pdf) { D.mm[i] = await pdfPageMm(D.pdf, i); t.size.textContent = Math.round(D.mm[i][0]) + ' × ' + Math.round(D.mm[i][1]) + ' mm'; }
              const frame = await D.player.render(i);
              if (D.closed) return;
              t.aspect = frame.width / frame.height;
              drawFrameThumb(t.cv, frame, 96, 68);
              if (!D.pdf) t.size.textContent = frame.width + ' × ' + frame.height;
              t.el.classList.remove('is-pending');
            } catch (e) {
              if (D.closed) return;
              t.el.classList.remove('is-pending'); t.el.classList.add('is-failed');
              t.el.title = (unit === 'page' ? 'Page ' : 'Slide ') + (i + 1) + ' could not be previewed: ' + (e.message || e);
            }
            if (i === 0) paintMatch();
          }
          if (D.closed) return;
          bar.setValue(1);
          status.textContent = plural(D.count, unit) + (D.mm[0] ? ' · ' + ui.units.dims(D.mm[0][0], D.mm[0][1], 'mm', true) : '');
          paintMatch();
        } catch (e) {
          if (D.closed) return;
          status.textContent = e.message || String(e);
          status.classList.add('is-error');
          bar.setValue(0);
          go.setDisabled('Nothing to import');
          grid.replaceChildren(E('div', 'sg-lib-imp-failed', null, [E('b', '', { text: (kind === 'pdf' ? 'This PDF' : 'This presentation') + ' could not be opened.' }), E('span', '', { text: e.message || String(e) })]));
        }
      })();
    });
  }
  function drawFrameThumb(cv, frame, W, H) {
    const k = dprOf(cv), a = frame.width / frame.height;
    let w = W, h = W / a; if (h > H) { h = H; w = H * a; }
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    cv.style.width = Math.round(w) + 'px'; cv.style.height = Math.round(h) + 'px';
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(frame, 0, 0, cv.width, cv.height);
  }
  function importDpi(state) { return clamp(Math.round((state && state.doc.dpi) || 300), 150, 300); }

  function runDocJob(D, indices, opts) {
    const total = indices.length, unitCap = D.unit === 'page' ? 'Page ' : 'Slide ';
    const j = newJob(D.name);
    const recs = [];
    let k = 0, sent = 0;
    const dpi = importDpi(st());
    if (opts.asPage) setTab(tab === 'signatories' ? 'pages' : tab); else setTab('content', true);
    async function step() {
      while (k < total) {
        if (j.ac.signal.aborted) return finish(true);
        const i = indices[k], n = i + 1;
        const lead = (total === D.count ? unitCap + n + ' of ' + D.count : unitCap + n + ' · ' + (k + 1) + ' of ' + total);
        j.set({ detail: lead + (sent ? ' · ' + mb(sent) + ' sent' : ''), frac: k / total });
        try {
          let out;
          if (D.pdf) out = await renderPdfPage(D.pdf, i, dpi, j.ac.signal);
          else { const frame = await D.player.render(i); out = { canvas: frame, own: false, mm: null }; }
          if (j.ac.signal.aborted) return finish(true);
          const w = out.canvas.width, h = out.canvas.height;
          j.set({ detail: lead + ' · Encoding ' + w + ' × ' + h + ' px' });
          const png = await toBlob(out.canvas, 'image/png');
          const thumb = await thumbJpeg(out.canvas);
          if (out.own) out.canvas.width = out.canvas.height = 1;
          const from = D.kind === 'pdf' ? { doc: D.name, page: n, of: D.count, mm: out.mm || (D.mm[i] ? D.mm[i].map(round1) : null) } : { pptx: D.name, slide: n, of: D.count };
          if (from.mm) from.mm = from.mm.map(round1);
          const slug = U.slug(D.stem).toLowerCase();
          const rec = await Studio.uploadMedia(png, { name: slug + (D.kind === 'pdf' ? '-p' : '-s') + n + '.png', displayName: D.stem + ' · ' + (D.kind === 'pdf' ? 'p' : 'slide ') + n,
            kind: 'image', w, h, thumb, from, signal: j.ac.signal,
            onProgress: p => { if (p.phase === 'upload') j.set({ detail: lead + ' · ' + mb(sent + p.loaded) + ' sent', frac: (k + (p.total ? p.loaded / p.total : 0) * 0.95) / total }); } });
          sent += png.size;
          recs.push(Object.assign({ mm: from.mm || null }, rec));
          k++;
        } catch (e) {
          if (cancelled(e, j)) return finish(true);
          j.fail(unitCap + n + ' could not be imported: ' + (e.message || e), { retry: () => step(), skip: () => { k++; step(); }, cancel: () => finish(true) });
          return;
        }
      }
      finish(false);
    }
    let ended = false;
    function finish(wasCancelled) {
      if (ended) return; ended = true;
      j.end();
      if (D.player) { try { D.player.release(); } catch (e) { /* closed */ } D.player = null; }
      if (wasCancelled) { ui.toast('Import cancelled. ' + (recs.length ? plural(recs.length, D.unit) + (recs.length === 1 ? ' is' : ' are') + ' in the library.' : 'Nothing was added.')); return; }
      if (!recs.length) return;
      const state = st();
      let extra = opts.target ? docOps(state, opts.target) : [];
      const lock = extra.length && Studio.lockReason(extra);
      if (lock) { ui.toast('The document size was not changed: ' + lock, { kind: 'warn' }); extra = []; }
      const what = plural(recs.length, D.unit) + ' from ' + D.name;
      if (opts.asPage) {
        const pages = recs.map((m, x) => { const p = SS.templatePage(state, 'artwork', m.id); p.name = recs.length > 1 ? D.stem + ' · ' + (indices[x] + 1) : D.stem; return p; });
        insertPages(pages, { reuseBlank: true, extraOps: extra, label: 'Add ' + what })
          .then(r => { if (r && r.ok) ui.toast('Added ' + what + (extra.length ? '. The document is now ' + dimsText(opts.target) + '.' : '.')); });
      } else {
        const after = () => {
          ui.toast('Imported ' + what + ' into the library.');
          media.sel = new Set(recs.map(m => m.id)); media.active = recs[recs.length - 1].id;
          afterState(s => recs.every(m => M.media(s, m.id))).then(() => { renderContent(); revealMedia(media.active); });
        };
        if (extra.length) Studio.commit('Match document to ' + D.name, extra).then(after); else after();
      }
    }
    step();
  }

  /* ================================================================ SIGNATORIES */
  const S = { query: '', filter: 'all', rows: [], counts: {}, active: null };
  function buildSignatories() {
    const G = $.sig = {};
    G.panel = E('div', 'sg-lib-panel sg-lib-signatories', { role: 'tabpanel', 'aria-label': 'Signatories' });
    G.search = ui.search({ placeholder: 'Name, title, org or #', ariaLabel: 'Find a signatory by name, title, organisation or number', onInput: v => { S.query = v; renderSignatories(); } });
    G.search.title = 'Name, title, organisation or number (Ctrl+F)';
    G.arrange = ui.button({ icon: 'grid', sq: true, label: 'Arrange fields…', title: 'Arrange fields on this page', onClick: () => openArrangeDialog() });
    G.add = ui.button({ label: 'Add', icon: 'plus', caret: true, title: 'Add signatories', onClick: () => openAddMenu(G.add) });
    G.add.setAttribute('aria-haspopup', 'menu');
    G.add.dataset.sgMenuAnchor = '';
    G.panel.append(ui.toolRow([G.search, G.arrange, G.add]));

    G.progText = E('span', 'sg-lib-prog-text');
    G.prog = ui.progress(0, { label: 'Signing progress' });
    G.progRow = E('div', 'sg-lib-progrow', null, [G.progText, G.prog]);
    G.chips = chipRow(E('div', 'sg-lib-chips', { role: 'group', 'aria-label': 'Show' }));
    G.chip = {};
    [['all', 'All'], ['waiting', 'Waiting'], ['signing', 'Signing'], ['signed', 'Signed'], ['unplaced', 'Unplaced']].forEach(([id, label]) => {
      const c = ui.chip(label, { count: 0, on: id === 'all', onClick: () => { S.filter = id; renderSignatories(); } });
      G.chip[id] = c; G.chips.append(c);
    });
    G.next = E('div', 'sg-lib-upnext', { role: 'region', 'aria-label': 'Up next' });
    G.list = vlist({ className: 'sg-lib-siglist', rowHeight: ROW.signer, overscan: 8, label: 'Signatories in signing order', multi: true, create: createSigRow, render: renderSigRow });
    G.bulk = E('div', 'sg-lib-bulk', { hidden: true, role: 'toolbar', 'aria-label': 'Selected signatories' });
    G.empty = E('div', 'sg-lib-emptywrap', { hidden: true });
    // Template signature lines with nobody (sign-template-lines-2026-11-23): a note with one key (paintFill).
    G.fill = E('div', 'sg-lib-fill', { hidden: true });
    G.panel.append(G.fill, G.progRow, G.chips, G.next, G.list.el, G.bulk, G.empty);

    G.list.el.addEventListener('click', e => {
      if (G.list.suppressClick) return;
      const row = e.target.closest('.sg-lib-srow'); if (!row) return;
      const id = S.rows[+row.dataset.index]; if (!id) return;
      if (e.target.closest('.sg-lib-more')) { sigMenu(e.target.closest('.sg-lib-more'), id); return; }
      S.active = id;
      selectMany('field', id, e, S.rows);
      row.focus({ preventScroll: true });
    });
    G.list.el.addEventListener('dblclick', e => {
      const row = e.target.closest('.sg-lib-srow'); if (!row || e.target.closest('button')) return;
      revealInspector('field', 'name');
    });
    G.list.el.addEventListener('contextmenu', e => {
      const row = e.target.closest('.sg-lib-srow'); if (!row) return;
      e.preventDefault();
      const id = S.rows[+row.dataset.index];
      if (!Studio.isSelected('field', id)) { S.active = id; selectMany('field', id, null, S.rows); }
      sigMenu({ x: e.clientX, y: e.clientY, doc: docOf(row) }, id);
    });
    G.list.el.addEventListener('keydown', sigKeys);
    G.list.el.addEventListener('focus', e => {
      if (e.target !== G.list.el) return;
      const i = S.rows.indexOf(S.active);
      if (i >= 0 && G.list.row(i)) G.list.focusRow(i);
    });
    attachReorder(G.list, {
      can: () => editReason() || (reorderBlocked() || true),
      moving: i => {
        const id = S.rows[i], sel = Studio.selection;
        return sel.kind === 'field' && sel.ids.includes(id) ? S.rows.map((x, j) => sel.ids.includes(x) ? j : -1).filter(j => j >= 0) : [i];
      },
      range: () => [0, S.rows.length],
      drop: (idx, to) => reorderSigners(idx.map(i => S.rows[i]), to)
    });
    every(1000, () => { const state = st(); if (state && state.session && tab === 'signatories' && Studio.active) renderUpNext(state); });
  }
  function reorderBlocked() { return S.filter !== 'all' || S.query.trim() ? 'Clear the filter to reorder.' : null; }
  function rosterPage(state) {
    const broadcast = Studio.module('bcstudio');
    if (broadcast && broadcast.state().view === 'broadcast') return M.livePage(state) || Studio.page;
    return Studio.page;
  }
  function roster(state) {
    const page = rosterPage(state);
    return page ? M.signersFor(state, page) : M.list(state);
  }
  /* sign-polish-2026-11-30 (B): the Signatories list shows everyone in the project, the people of the page in focus
     first (the page on air while Sign's Studio runs the show, else the page open in Design), so nobody waiting on
     another page is out of sight; Up next goes on to them. Before, only that page's people were listed and "Everyone
     has signed." showed while people on other pages still waited. roster() stays the page's people (Arrange). */
  function everyone(state) {
    const page = rosterPage(state), all = M.list(state);
    if (!page || !M.signsOn) return all;
    const here = all.filter(s => M.signsOn(state, s, page));
    return here.concat(all.filter(s => here.indexOf(s) < 0));
  }
  function pageOf(state, s) { return s && s.marker && M.page(state, s.marker.page) ? s.marker.page : null; }
  function nextSub(state, s) {
    const base = [s.title, s.org].filter(x => x && String(x).trim()).join(', '), p = pageOf(state, s), focus = rosterPage(state);
    return p && focus && p !== focus ? (base ? base + ' · ' : '') + 'on page ' + (M.pageIndex(state, p) + 1) : base;
  }
  function projectOrder(state, visibleIds) {
    const visible = new Set(visibleIds);
    let index = 0;
    return state.order.map(id => visible.has(id) ? visibleIds[index++] : id);
  }
  function computeRows(state) {
    const list = everyone(state), q = S.query.trim().toLowerCase();
    const numQ = /^#?\d+$/.test(q) ? parseInt(q.replace('#', ''), 10) : null, exact = q.startsWith('#');
    const counts = { all: list.length, waiting: 0, signing: 0, signed: 0, unplaced: 0 };
    const rows = [];
    list.forEach((s, i) => {
      const status = sigStatus(state, s);
      counts[status.key]++;
      if (status.unplaced) counts.unplaced++;
      if (S.filter !== 'all' && !(S.filter === 'unplaced' ? status.unplaced : status.key === S.filter)) return;
      if (q) {
        const hit = (numQ != null && numQ === M.number(state, s.id)) || (!exact && [s.name, s.title, s.org, M.displayName(state, s)].some(x => String(x || '').toLowerCase().includes(q)));
        if (!hit) return;
      }
      rows.push(s.id);
    });
    // The page in focus, counted on its own beside the project's total, when other pages have people too.
    S.page = (() => { const page = rosterPage(state), here = page && M.signersFor ? M.signersFor(state, page) : null; return here && here.length < list.length ? { n: M.pageIndex(state, page) + 1, all: here.length, signed: here.filter(s => !!s.signature).length } : null; })();
    S.rows = rows; S.counts = counts;
  }
  /* A template's signatories always come with it (sign-template-lines-2026-11-23; the user: "some templates have their
     own default signatories always the user should just add in case they want more"). A template page added before
     that may have a signature line with nobody (M.emptyLines): a note above the list says where, and its key gives every
     such line the template's own signatory, Signatory N with the role its design gives the line, signing that page only
     (the gallery's fillLines, one undoable step). Add stays for anyone else. */
  function paintFill(state, ro) {
    const G = $.sig, g = Studio.module ? Studio.module('gallery') : null;
    const lines = state && M.emptyLines && g && typeof g.fillLines === 'function' ? M.emptyLines(state) : [];
    if (!lines.length) { G.fill.hidden = true; G.fill.dataset.key = ''; return; }
    const pages = [...new Set(lines.map(l => l.index + 1))], words = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
    const busy = G.fill.dataset.busy === '1', key = lines.length + '|' + pages.join() + '|' + (ro || '') + '|' + busy;
    G.fill.hidden = false;
    if (G.fill.dataset.key === key) return;
    G.fill.dataset.key = key;
    const text = (lines.length === 1 ? 'A signature line on page ' : lines.length + ' signature lines on ' + (pages.length === 1 ? 'page ' : 'pages ')) + words(pages) + (lines.length === 1 ? ' has nobody.' : ' have nobody.');
    const b = ui.button({ label: lines.length === 1 ? 'Add its signatory' : 'Add their signatories', small: true, disabled: ro || (busy ? 'Adding…' : false),
      title: 'Each line gets the signatory its template brings (Signatory N, with the role the design gives it), who signs that page only. Add is for anyone else.',
      onClick: async () => {
        if (G.fill.dataset.busy === '1') return;
        G.fill.dataset.busy = '1'; renderSignatories();
        let r = null;
        try { r = await g.fillLines(); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
        G.fill.dataset.busy = ''; renderSignatories();
        const done = r && r.added ? r.added : [], at = [...new Set(done.map(a => a.page))], skip = r && r.skipped ? r.skipped : [];
        const held = skip.length ? (skip.length === 1 ? ' Page ' + skip[0] + ' is on air and locked, so it was left as it is.' : ' Pages ' + words(skip) + ' are on air and locked, so they were left as they are.') : '';
        if (r && r.ok && done.length) ui.toast(words(done.map(a => a.name)) + (done.length === 1 ? ' was' : ' were') + ' added for ' + (at.length === 1 ? 'page ' : 'pages ') + words(at) + '. Rename them here.' + held, { kind: 'info' });
        else if (r && !r.ok) ui.toast(r.error || 'The signatories could not be added.', { kind: 'warn' });
      } });
    b.style.marginLeft = '8px';
    const n = ui.note(text, 'info');
    n.append(b);
    G.fill.replaceChildren(n);
  }
  function renderSignatories() {
    const G = $.sig, state = st();
    if (!state) { S.rows = []; G.list.setCount(0); return; }
    computeRows(state);
    const c = S.counts, total = c.all;
    const ro = editReason();
    G.add.setDisabled(ro || false);
    G.arrange.setDisabled(ro || (!total ? 'Add signatories first' : false));
    paintFill(state, ro);
    const empty = !total;
    [G.progRow, G.chips, G.next, G.list.el].forEach(n => { n.hidden = empty; });
    G.empty.hidden = !empty;
    if (empty) {
      G.list.setCount(0);
      G.list.el.setAttribute('aria-rowcount', '0');
      G.bulk.hidden = true;
      if (!G.empty.firstChild) G.empty.append(ui.empty({ mark: 'edit', title: 'Add the people who will sign', actions: [
        ui.button({ label: 'Add', icon: 'plus', primary: true, onClick: () => addOne() }),
        ui.button({ label: 'Paste a list…', onClick: () => openPasteDialog() }),
        ui.button({ label: 'Import CSV…', onClick: () => importCsv() })], small: 'There is no limit.' }));
      return;
    }
    G.progText.replaceChildren(E('span', 'v', { text: String(c.signed) }), ' of ' + total + ' signed' + (S.page ? ' · page ' + S.page.n + ': ' + S.page.signed + ' of ' + S.page.all : ''));
    G.prog.setValue(total ? c.signed / total : 0);
    // Chips with nothing to show step aside (the active one stays), so the row fits the narrowest Library.
    Object.keys(G.chip).forEach(id => {
      G.chip[id].setCount(c[id] || 0);
      G.chip[id].setOn(S.filter === id);
      G.chip[id].hidden = id !== 'all' && id !== 'waiting' && !c[id] && S.filter !== id;
    });
    G.chips.paintFade();
    G.list.el.classList.toggle('is-filtered', !!reorderBlocked());
    G.list.el.setAttribute('aria-rowcount', String(S.rows.length));
    if (G.list.count !== S.rows.length) G.list.setCount(S.rows.length); else G.list.refresh();
    if (!S.rows.length) {
      G.list.inner.style.height = '0px';
      if (!G.list.el.querySelector('.sg-lib-noresult')) G.list.el.append(E('div', 'sg-lib-noresult', { text: S.query ? 'No signatory matches "' + S.query.trim() + '".' : 'Nobody here.' }));
      else G.list.el.querySelector('.sg-lib-noresult').textContent = S.query ? 'No signatory matches "' + S.query.trim() + '".' : 'Nobody here.';
    } else { const n = G.list.el.querySelector('.sg-lib-noresult'); if (n) n.remove(); }
    renderUpNext(state);
    renderBulk(state);
  }
  function createSigRow() {
    const r = E('div', 'sg-lib-srow', { role: 'option', tabindex: '-1' });
    r.grip = E('span', 'sg-lib-grip', { 'aria-hidden': 'true' }, ui.icon('grip'));
    r.num = E('span', 'sg-lib-snum');
    r.glyph = E('span', 'sg-lib-sglyph');
    r.name = E('span', 'sg-lib-sname');
    r.sub = E('span', 'sg-lib-ssub');
    r.page = E('span', 'sg-lib-spage');
    r.more = E('button', 'sg-lib-more', { type: 'button', tabindex: '-1', title: 'Signatory options', 'aria-label': 'Signatory options', 'data-sg-menu-anchor': '' }, ui.icon('options'));
    r.append(r.grip, r.num, r.glyph, E('span', 'sg-lib-stext', null, [r.name, r.sub]), r.page, r.more);
    return r;
  }
  function renderSigRow(r, i) {
    const state = st(), id = S.rows[i], s = state && state.signers[id];
    if (!s) return;
    const n = M.number(state, id), status = sigStatus(state, s), total = state.order.length;
    r.dataset.id = id;
    r.num.textContent = numberText(n, total);
    const g = status.unplaced ? 'unplaced' : status.key;
    if (r.glyph.dataset.g !== g) { r.glyph.dataset.g = g; r.glyph.replaceChildren(ui.glyph(g, g === 'unplaced' ? 'Not placed on a page' : null)); }
    const named = !!(s.name && s.name.trim());
    r.name.textContent = M.displayName(state, s);
    r.name.classList.toggle('is-placeholder', !named || !!s.placeholder);
    const sub = [s.title, s.org].filter(x => x && String(x).trim()).join(', ');
    r.sub.textContent = sub;
    r.classList.toggle('has-sub', !!sub);
    const pi = s.marker ? M.pageIndex(state, s.marker.page) : -1;
    r.page.textContent = pi >= 0 ? 'P' + (pi + 1) : '—';
    r.page.title = pi >= 0 ? pageLabel(state, s.marker.page) : 'Not placed on a page';
    r.page.classList.toggle('is-unplaced', pi < 0);
    const sel = Studio.isSelected('field', id);
    r.classList.toggle('is-selected', sel);
    r.classList.toggle('is-signing', status.key === 'signing');
    r.classList.toggle('is-signed', status.key === 'signed');
    r.classList.toggle('is-active', S.active === id);
    r.classList.toggle('is-dragging', !!($.sig.list.dragging && $.sig.list.dragging.has(i)));
    r.setAttribute('aria-selected', String(sel));
    r.setAttribute('aria-rowindex', String(i + 1));
    r.setAttribute('aria-label', n + ', ' + M.displayName(state, s) + (sub ? ', ' + sub : '') + ', ' + (status.unplaced ? 'not placed' : status.key) + (pi >= 0 ? ', page ' + (pi + 1) : ''));
    r.grip.title = reorderBlocked() || 'Drag to change the signing order';
  }
  function sigKeys(e) {
    if (isEditable(e.target) || e.defaultPrevented) return;
    const G = $.sig, n = S.rows.length; if (!n) return;
    let i = S.rows.indexOf(S.active);
    const row = e.target.closest && e.target.closest('.sg-lib-srow');
    if (row) i = +row.dataset.index;
    const go = (j, extend) => {
      j = clamp(j, 0, n - 1);
      S.active = S.rows[j];
      selectMany('field', S.rows[j], extend ? { shiftKey: true } : null, S.rows);
      G.list.focusRow(j);
    };
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const why = reorderBlocked(); if (why) { ui.toast(why, { kind: 'warn' }); return; }
      const sel = Studio.selection, ids = sel.kind === 'field' && sel.ids.length ? sel.ids : [S.rows[i]];
      const idx = S.rows.map((x, j) => ids.includes(x) ? j : -1).filter(j => j >= 0);
      const to = e.key === 'ArrowUp' ? idx[0] - 1 : idx[idx.length - 1] + 2;
      if (to >= 0 && to <= n) reorderSigners(ids, to);
    }
    else if (e.key === 'ArrowUp') { e.preventDefault(); go(i - 1, e.shiftKey); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); go(i + 1, e.shiftKey); }
    else if (e.key === 'Home') { e.preventDefault(); go(0, e.shiftKey); }
    else if (e.key === 'End') { e.preventDefault(); go(n - 1, e.shiftKey); }
    else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); const k = Math.max(1, Math.floor(G.list.el.clientHeight / ROW.signer) - 1); go(i + (e.key === 'PageDown' ? k : -k), e.shiftKey); }
    else if (e.key === 'F2' || e.key === 'Enter') { e.preventDefault(); if (i >= 0 && !Studio.isSelected('field', S.rows[i])) go(i); revealInspector('field', 'name'); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const sel = Studio.selection; removeSignatories(sel.kind === 'field' && sel.ids.length ? S.rows.filter(id => sel.ids.includes(id)) : [S.rows[i]]); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); Studio.select({ kind: 'field', ids: S.rows.slice(), id: S.rows[Math.max(0, i)] }, { source: 'library' }); }
    else if (e.key === 'Escape' && Studio.selection.kind === 'field') { e.preventDefault(); Studio.select(null, { source: 'library' }); }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const r = G.list.row(i); if (r) { const b = r.getBoundingClientRect(); sigMenu({ x: b.left + 48, y: b.bottom - 6, doc: docOf(r) }, S.rows[i]); }
    }
  }
  function selectedOr(id) { const sel = Studio.selection; return sel.kind === 'field' && sel.ids.includes(id) ? S.rows.filter(x => sel.ids.includes(x)) : [id]; }
  function placeSignerInScene(id, kind) {
    const state = st(), s = state && state.signers[id]; if (!s) return;
    const cmp = Studio.module && Studio.module('compose');
    if (!cmp || typeof cmp.placeInScene !== 'function') return;
    const name = M.displayName(state, s);
    if (kind === 'signature') {
      cmp.placeInScene({
        type: 'signing',
        label: ('Live signature · ' + name).slice(0, 120),
        config: { project: '@self', channel: '@current', layer: 'signature', signer: id, outline: true, background: 'clear' }
      }, { addNew: true });
    } else if (kind === 'plate') {
      cmp.placeInScene({
        type: 'signing',
        label: ('Signer plate · ' + name).slice(0, 120),
        config: { project: '@self', channel: '@current', layer: 'plate', signer: id }
      }, { addNew: true });
    } else {
      const pid = (s.marker && s.marker.page) || Studio.page || (state.content.pages[0] && state.content.pages[0].id);
      if (pid) placePageInScene(pid, { background: 'paper' });
    }
  }
  function sigMenu(anchor, id) {
    const state = st(), s = state && state.signers[id]; if (!s) return;
    const ids = selectedOr(id), many = ids.length > 1, ro = editReason();
    const status = sigStatus(state, s), why = sendReason(state, s);
    const items = [];
    if (!many) {
      items.push({ label: 'Sign here on this PC', icon: 'edit', disabled: why, run: () => sendTo(id, STUDIO_DEVICE) });
      items.push({ label: 'Send to device', icon: 'phone', sub: () => sendItems(id) });
      items.push({ label: 'Place in Broadcast scene', icon: 'screen', sub: () => [
        { label: 'Signing page of ' + M.displayName(state, s), icon: 'file', disabled: ro, run: () => placeSignerInScene(id, 'page') },
        { label: 'Live signature only (see-through)', icon: 'edit', disabled: ro, run: () => placeSignerInScene(id, 'signature') },
        { label: 'Signer name plate (lower third)', icon: 'text', disabled: ro, run: () => placeSignerInScene(id, 'plate') }
      ] });
      items.push({ label: 'Show on the page', icon: 'search', disabled: status.placed ? false : 'Not placed on a page', run: () => selectMany('field', id, null, S.rows) });
      items.push({ sep: true });
    }
    items.push({ label: many ? 'Move ' + ids.length + ' to page' : 'Move to page', sub: () => movePageItems(ids) });
    items.push({ label: 'Arrange fields…', icon: 'grid', disabled: ro, run: () => openArrangeDialog({ ids }) });
    if (!many) {
      const i = S.rows.indexOf(id), blocked = reorderBlocked();
      items.push({ label: 'Move up in order', kbd: 'Alt+↑', disabled: ro || blocked || (i === 0 ? 'First in the signing order' : false), run: () => reorderSigners([id], i - 1) });
      items.push({ label: 'Move down in order', kbd: 'Alt+↓', disabled: ro || blocked || (i === S.rows.length - 1 ? 'Last in the signing order' : false), run: () => reorderSigners([id], i + 2) });
      items.push({ label: 'Edit details…', kbd: 'F2', icon: 'edit', run: () => { if (!Studio.isSelected('field', id)) selectMany('field', id, null, S.rows); revealInspector('field', 'name'); } });
    }
    items.push({ label: 'Sort the list', sub: () => sortItems() });
    items.push({ sep: true });
    const signedN = ids.filter(x => state.signers[x] && state.signers[x].signature).length;
    items.push({ label: many ? 'Clear ' + plural(signedN, 'signature') + '…' : 'Clear signature…', disabled: ro || (!signedN ? 'Nothing is signed' : false), run: () => clearSignatures(ids) });
    items.push({ label: many ? 'Remove ' + ids.length + ' signatories…' : 'Remove…', icon: 'remove', kbd: 'Del', disabled: ro, run: () => removeSignatories(ids) });
    ui.menu(anchor, items);
  }
  function movePageItems(ids) {
    const state = st(), ro = editReason();
    return state.content.pages.map((p, i) => ({ label: 'Page ' + (i + 1) + ' · ' + (p.name || ''), disabled: ro, run: () => moveToPage(ids, p.id) }));
  }
  function sortItems() {
    const ro = editReason() || reorderBlocked();
    return [
      { label: 'By name, A to Z', disabled: ro, run: () => sortSigners('name') },
      { label: 'By page', disabled: ro, run: () => sortSigners('page') },
      { label: 'By status (waiting first)', disabled: ro, run: () => sortSigners('status') }
    ];
  }
  function openAddMenu(anchor) {
    const ro = editReason();
    ui.menu(anchor, [
      { label: 'Add one', icon: 'plus', kbd: '', disabled: ro, run: () => addOne() },
      { label: 'Paste a list…', kbd: 'Ctrl+Shift+V', disabled: ro, run: () => openPasteDialog() },
      { label: 'Import CSV…', icon: 'import', disabled: ro, run: () => importCsv() },
      { sep: true },
      { label: 'Arrange fields…', icon: 'grid', disabled: ro, run: () => openArrangeDialog() }
    ], { align: 'right' });
  }

  /* ---- Up next and Send (DESIGN §11.3). Sending starts the signing session on a guest screen: the record's
         session names the signatory and the device (a specific client, so only that screen opens its pad). ---- */
  function upNext(state) {
    const list = everyone(state);
    const current = state.session && list.find(s => s.id === state.session.signerId);
    if (current) return { s: current, signing: true };
    const last = lastSigned(state);
    const start = last ? list.findIndex(s => s.id === last.id) + 1 : 0;
    const s = list.slice(start).find(s => !s.signature) || list.find(s => !s.signature);
    return s ? { s, signing: false } : null;
  }
  function deviceName(state, session) {
    if (!session) return '';
    if (session.device === 'studio') return 'this PC';
    const d = Studio.devices().find(x => x.client === session.client);
    return d ? d.name : session.device === 'kiosk' ? 'the guest screen' : session.client ? 'a tablet' : 'the next free tablet';
  }
  // The last device is shared with the canvas and the Inspector through the core ({device, client, name}).
  function lastDevice() { return Studio.lastDevice ? Studio.lastDevice() : null; }
  function targetDevice() {
    const devs = Studio.devices(), last = lastDevice();
    if (last) {
      if (last.device === 'studio') return STUDIO_DEVICE;
      const d = last.client && devs.find(x => x.client === last.client);
      if (d) return d;
    }
    const tablets = devs.filter(d => d.role === 'tablet');
    if (tablets.length === 1) return tablets[0];
    if (devs.length === 1) return devs[0];
    if (!devs.length) return STUDIO_DEVICE;
    return null;
  }
  function sendReason(state, s) {
    if (!state || !s) return 'Nobody is waiting.';
    const ro = editReason(); if (ro) return ro;
    if (state.session) {
      const who = state.signers[state.session.signerId];
      return (who ? M.displayName(state, who) : 'Someone') + ' is signing. Wait for them to confirm.';
    }
    if (s.signature) return M.displayName(state, s) + ' has already signed.';
    if (!s.marker || !M.page(state, s.marker.page)) return 'Place ' + M.displayName(state, s) + "'s field on a page first.";
    return null;
  }
  function sendItems(id) {
    const state = st(), s = state && state.signers[id], why = sendReason(state, s), devs = Studio.devices();
    const items = devs.map(d => ({ label: d.role === 'kiosk' ? 'Guest screen on this PC' : d.name, detail: d.label || '', icon: d.role === 'kiosk' ? 'screen' : 'phone',
      disabled: why || (d.signing ? 'Busy' : false), run: () => sendTo(id, d) }));
    if (!devs.length) items.push({ label: 'No tablet paired', disabled: 'No tablet paired. Pair one in Inspector › Show › Devices.' });
    items.push({ sep: true }, { label: 'Sign here on this PC', icon: 'edit', disabled: why, run: () => sendTo(id, STUDIO_DEVICE) });
    return items;
  }
  /* Sign here and Send are the core's (Studio.startSigning): one session commit, the same copy and guards as the canvas
     and the Inspector, the "page is not on air" hint, and the pad docked over the Document area. */
  async function sendTo(id, dev) {
    const state = st(), s = state && state.signers[id], why = sendReason(state, s);
    if (why) { ui.toast(why, { kind: 'warn' }); return false; }
    const r = await Studio.startSigning(id, dev && dev.client === 'studio' ? { device: 'studio' } : dev);
    renderSignatories();
    return !!r.ok;
  }
  function sendNext() {
    const state = st(); if (!state) return false;
    const u = upNext(state);
    if (!u) { ui.toast(M.list(state).length ? 'Everyone has signed.' : 'Add signatories first.', { kind: 'info' }); return false; }
    if (u.signing) { ui.toast(sendReason(state, u.s), { kind: 'warn' }); return false; }
    const dev = targetDevice();
    if (!dev) {
      if (Studio.devices().length) { setTab('signatories', true); const b = $.sig.next.querySelector('.sg-lib-send-caret'); if (b) b.click(); ui.toast('Choose where ' + M.displayName(state, u.s) + ' signs.'); }
      else ui.toast('No tablet paired. Pair one in Inspector › Show › Devices.', { kind: 'warn' });
      return false;
    }
    return sendTo(u.s.id, dev);
  }
  function renderUpNext(state) {
    const G = $.sig, u = upNext(state);
    G.next.classList.toggle('is-signing', !!(u && u.signing));
    if (!u) {
      G.next.dataset.sgRow = '';
      G.next.replaceChildren(E('div', 'sg-lib-next-head', null, E('span', 'sg-lib-next-label', { text: 'Up next' })), E('div', 'sg-lib-next-row is-done', null, [ui.glyph('signed'), E('span', 'sg-lib-next-name', { text: 'Everyone has signed.' })]));
      return;
    }
    const s = u.s, n = M.number(state, s.id), name = M.displayName(state, s);
    const label = u.signing ? 'Signing now' : 'Up next';
    const sub = u.signing ? 'Signing on ' + deviceName(state, state.session) + ' · ' + mmss(Studio.store ? Studio.store.now() - (state.session.startedAt || 0) : 0)
      : nextSub(state, s);
    // While someone signs, the once-a-second refresh only moves the timer: rebuilding the row took focus off Stop and
    // dropped taps on it.
    const rowKey = u.signing ? [s.id, state.session.device, state.session.client, state.session.startedAt, name, n].join('|') : '';
    const subEl = G.next.querySelector('.sg-lib-next-sub');
    if (rowKey && G.next.dataset.sgRow === rowKey && subEl) { if (subEl.textContent !== sub) { subEl.textContent = sub; subEl.title = sub; } return; }
    G.next.dataset.sgRow = rowKey;
    const why = sendReason(state, s), dev = targetDevice(), devs = Studio.devices();
    let send = null;
    if (!u.signing) {
      const noDevice = !dev && !devs.length;
      const hereBtn = dev && dev.client !== 'studio' ? ui.button({ label: 'Sign here', icon: 'edit', small: true, className: 'sg-lib-send-here',
        title: why || ('Sign here on this PC: ' + name), disabled: why || false, onClick: () => sendTo(s.id, STUDIO_DEVICE) }) : null;
      const main = ui.button({ label: dev ? (dev.client === 'studio' ? 'Sign here' : 'Send to ' + dev.name) : 'Send', icon: dev && dev.client === 'studio' ? 'edit' : 'phone', small: true, className: 'sg-lib-send',
        title: why || (dev ? (dev.client === 'studio' ? 'Sign here on this PC: ' : 'Send ' + name + ' to ' + dev.name) + ' (Alt+N)' : noDevice ? 'Sign here on this PC' : 'Choose where ' + name + ' signs'),
        disabled: why || false,
        onClick: () => { if (dev) sendTo(s.id, dev); else caret.click(); } });
      const caret = ui.button({ icon: 'down', sq: true, small: true, className: 'sg-lib-send-caret', label: 'More ways to sign', title: 'Choose a device or sign on this PC', disabled: why || false,
        onClick: () => ui.menu(caret, sendItems(s.id), { align: 'right' }) });
      caret.dataset.sgMenuAnchor = '';
      send = E('span', 'sg-lib-sendgrp', null, [hereBtn, main, caret].filter(Boolean));
    } else {
      // A signature in progress can always be stopped from here, in both layouts: a guest screen that was closed or a
      // tablet left alone used to hold the session with no Stop outside the Design layout's Inspector.
      const stop = ui.button({ label: 'Stop', icon: 'stop', small: true, className: 'sg-lib-stop', title: 'Stop ' + name + "'s signature (the ink so far leaves the screen; " + name + ' can sign again)',
        onClick: () => Studio.stopSigning(s.id) });
      send = E('span', 'sg-lib-sendgrp', null, [stop]);
    }
    G.next.replaceChildren(
      E('div', 'sg-lib-next-head', null, [E('span', 'sg-lib-next-label', { text: label }), sub ? E('span', 'sg-lib-next-sub', { text: sub, title: sub }) : null]),
      E('div', 'sg-lib-next-row', null, [
        E('span', 'sg-lib-next-num', { text: numberText(n, state.order.length) }),
        ui.glyph(u.signing ? 'signing' : 'waiting'),
        E('span', 'sg-lib-next-name', { text: name, title: name }),
        send]));
    G.next.onclick = e => { if (e.target.closest('button')) return; selectMany('field', s.id, null, S.rows); };
  }
  function renderBulk(state) {
    const G = $.sig, sel = Studio.selection;
    const ids = sel.kind === 'field' ? S.rows.filter(id => sel.ids.includes(id)) : [];
    G.bulk.hidden = ids.length < 2;
    if (ids.length < 2) return;
    const ro = editReason(), signedN = ids.filter(id => state.signers[id].signature).length;
    const moveBtn = ui.button({ label: 'Page', caret: true, small: true, title: 'Move ' + ids.length + ' fields to a page', disabled: ro, onClick: () => ui.menu(moveBtn, movePageItems(ids)) });
    moveBtn.dataset.sgMenuAnchor = '';
    G.bulk.replaceChildren(
      E('span', 'sg-lib-bulk-count', { title: ids.length + ' selected' }, [E('b', '', { text: String(ids.length) }), E('span', 'sg-lib-bulk-word', { text: ' selected' })]),
      E('span', 'sg-lib-spacer'),
      moveBtn,
      ui.button({ label: 'Arrange', small: true, title: 'Arrange the selected fields on this page', disabled: ro, onClick: () => openArrangeDialog({ ids }) }),
      ui.button({ label: 'Clear', small: true, title: signedN ? 'Clear ' + plural(signedN, 'signature') + '…' : 'Nothing is signed', disabled: ro || (!signedN ? 'Nothing is signed' : false), onClick: () => clearSignatures(ids) }),
      ui.button({ icon: 'remove', sq: true, small: true, label: 'Remove ' + ids.length + ' signatories…', title: 'Remove ' + ids.length + ' signatories…', danger: true, disabled: ro, onClick: () => removeSignatories(ids) }),
      ui.button({ icon: 'close', sq: true, small: true, label: 'Clear the selection', title: 'Clear the selection (Esc)', onClick: () => Studio.select(null, { source: 'library' }) }));
  }

  /* ---- writes on signatories ---- */
  function newSigner(p) {
    return { id: U.uid('s'), name: p.name || '', title: p.title || '', org: p.org || '', placeholder: false, marker: null, signature: null };
  }
  function unplacedMarker() { return { page: null, cx: 0.5, cy: 0.8, h: 0.1, aspect: 3 }; }
  /* One new field: the first free slot of the signing region (sized like the fields already there), so adding
     people one by one never stacks them. */
  function smartPlace(state, s, pid) {
    state = M.pageState(state, pid);   // the page's own size (sign-page-sizes-2026-11-22)
    const page = M.page(state, pid), region = regionOf(page), pa = M.docAspect(state);
    const existing = M.onPage(state, pid);
    const boxes = existing.map(x => boxMm(state, x.marker, x.signature && x.signature.aspect));
    if (!existing.length) return Studio.arrange(state, [s], pid, region)[s.id];
    const hs = existing.map(x => x.marker.h).sort((a, b) => a - b), h = hs[hs.length >> 1], aspect = existing[existing.length - 1].marker.aspect || 3;
    const centre = { x: region.x + region.w / 2, y: region.y + region.h / 2 };
    // nearest: false takes the first free slot in reading order, true the free slot closest to the signing region.
    const search = (r, nearest) => {
      let best = null, bestD = Infinity;
      for (let k = existing.length + 1; k <= existing.length + 24; k++) {
        const fake = Array.from({ length: k }, (_, i) => ({ id: 'k' + i }));
        const slots = Studio.arrange(state, fake, pid, r);
        for (let i = 0; i < k; i++) {
          const m = C.clampMarker(Object.assign({}, slots['k' + i], { h, aspect }), pa);
          const b = boxMm(state, m);
          if (boxes.some(x => overlaps(b, x, 2))) continue;
          if (!nearest) return m;
          const d = Math.hypot((m.cx - centre.x) * pa, m.cy - centre.y);
          if (d < bestD) { bestD = d; best = m; }
        }
      }
      return best;
    };
    // The signing region first, then the free place on the page nearest to it; when the page is full the field keeps
    // the size of the others in the middle of the region, and the overlap toast offers to re-arrange the page.
    return search(region, false) || search(REGION_PRESETS.full.region, true) ||
      C.clampMarker({ page: pid, cx: centre.x, cy: centre.y, h, aspect }, pa);
  }
  /* Fields for people added while the signing runs (Add one, Paste a list). They go into the page's signing region,
     and the fields already signed, and the one being signed now, never move. First the new fields take the free room
     at the size of the fields already there, so nothing else moves. If that is not enough, every unsigned field (in
     signing order, the new ones last) is laid out again in rows around the fixed ones, at that size or, step by
     step, smaller, down to MIN_FIELD_MM. Returns {markers: {id: marker}, moved: [ids of unsigned fields that moved]},
     or null when even the smallest size does not fit (the caller keeps the old placement and its overlap warning). */
  function placeAdded(state, pid, added) {
    state = M.pageState(state, pid);   // the page's own size (sign-page-sizes-2026-11-22)
    const page = M.page(state, pid), region = regionOf(page), pa = M.docAspect(state), D = state.doc;
    const here = M.onPage(state, pid);
    if (!here.length) return { markers: Studio.arrange(state, added, pid, region), moved: [] };
    const busy = state.session && state.session.signerId;
    const fixed = here.filter(x => x.signature || x.id === busy), loose = here.filter(x => !x.signature && x.id !== busy);
    const hs = here.map(x => x.marker.h).sort((a, b) => a - b), h0 = hs[hs.length >> 1], aspect = here[here.length - 1].marker.aspect || 3;
    const R = { x: region.x * D.w, y: region.y * D.h, w: region.w * D.w, h: region.h * D.h };
    const fixedMm = fixed.map(x => boxMm(state, x.marker, x.signature && x.signature.aspect));
    const toMarkers = (list, boxes) => {
      const out = {};
      list.forEach((s, i) => {
        const b = boxes[i], geo = { page: pid, cx: (b.x + b.w / 2) / D.w, cy: (b.y + b.h / 2) / D.h, h: b.h / D.h, aspect };
        out[s.id] = C.clampMarker(Object.assign({}, s.marker || {}, geo), pa);
      });
      return out;
    };
    const blocked0 = fixedMm.concat(loose.map(x => boxMm(state, x.marker)));
    const first = readableSlots(state, pid, R, blocked0, h0 * D.h, aspect, added.length) || shelfSlots(R, blocked0, h0 * D.h, aspect, added.length);
    if (first) return { markers: toMarkers(added, first), moved: [] };
    const all = loose.concat(added);
    for (let h = h0 * D.h; h >= MIN_FIELD_MM - 1e-6; h *= 0.92) {
      const boxes = shelfSlots(R, fixedMm, h, aspect, all.length);
      if (!boxes) continue;
      const markers = toMarkers(all, boxes);
      return { markers, moved: loose.filter(x => { const m = markers[x.id]; return Math.abs(m.cx - x.marker.cx) > 1e-4 || Math.abs(m.cy - x.marker.cy) > 1e-4 || Math.abs(m.h - x.marker.h) > 1e-4; }).map(x => x.id) };
    }
    return null;
  }
  /* n boxes h mm high (width h x aspect) in rows inside R (mm), clear of the blocked boxes, in reading order; null if
     they do not fit. A row starts at the top of a blocked field that begins inside it, so new rows line up with the
     signed ones; each free stretch of a row is filled evenly, and a part-filled stretch is centred. */
  /* sign-polish-2026-11-30 (C): of the free places for new fields in the signing region, the ones where a signature
     reads (ink contrast measured on the page, C.fieldInk) come first, in reading order; null when there is no choice. */
  function readableSlots(state, pid, R, blocked, h, aspect, n) {
    let all = null;
    for (let k = n + 6; k > n && !all; k--) all = shelfSlots(R, blocked, h, aspect, k);
    if (!all || all.length <= n || !C.fieldInk) return null;
    const D = state.doc, pa = M.docAspect(state), L = C.pageLuma ? C.pageLuma(state, pid) : null;
    const reads = b => { try { const m = C.clampMarker({ page: pid, cx: (b.x + b.w / 2) / D.w, cy: (b.y + b.h / 2) / D.h, h: b.h / D.h, aspect }, pa); return !C.fieldInk(state, { id: '_sgPlace', marker: m }, L).low; } catch (e) { return true; } };
    const good = all.filter(reads);
    return good.concat(all.filter(b => good.indexOf(b) < 0)).slice(0, n);
  }
  function shelfSlots(R, blocked, h, aspect, n) {
    const w = h * aspect, g = Math.max(2, h * 0.12), out = [], bottom = R.y + R.h + 0.01;
    if (w > R.w + 0.01 || h > R.h + 0.01) return null;
    let t = R.y;
    while (t + h <= bottom && out.length < n) {
      const starts = blocked.filter(b => b.y > t + 0.01 && b.y < t + h && b.y + h <= bottom).map(b => b.y);
      if (starts.length) t = Math.min.apply(null, starts);
      const cuts = blocked.concat(out).filter(b => b.y < t + h + g && b.y + b.h > t - g).map(b => [b.x - g, b.x + b.w + g]).sort((a, b) => a[0] - b[0]);
      const free = [];
      let a = R.x;
      cuts.forEach(c => { if (c[0] > a) free.push([a, c[0]]); a = Math.max(a, c[1]); });
      if (R.x + R.w > a) free.push([a, R.x + R.w]);
      free.forEach(([x0, x1]) => {
        const L = x1 - x0, k = Math.floor((L + g) / (w + g)), m = Math.min(k, n - out.length);
        if (m < 1) return;
        const gap = k > 1 ? (L - k * w) / (k - 1) : 0, span = m * w + (m - 1) * gap, start = x0 + (L - span) / 2;
        for (let i = 0; i < m; i++) out.push({ x: start + i * (w + gap), y: t, w, h });
      });
      t += h + g;
    }
    return out.length >= n ? out.slice(0, n) : null;
  }
  function arrangeMarkers(state, signers, pid, preset) {
    const page = M.page(state, pid);
    if (preset === 'cols') {
      const half = Math.ceil(signers.length / 2), P = REGION_PRESETS.cols.cols;
      return Object.assign({}, Studio.arrange(state, signers.slice(0, half), pid, P[0]), Studio.arrange(state, signers.slice(half), pid, P[1]));
    }
    const region = preset === 'sign' ? regionOf(page) : (REGION_PRESETS[preset] || REGION_PRESETS.band).region;
    return Studio.arrange(state, signers, pid, region);
  }
  function overlapCount(state, pid, markers) {
    const ids = new Set(Object.keys(markers));
    const others = M.onPage(state, pid).filter(x => !ids.has(x.id)).map(x => boxMm(state, x.marker, x.signature && x.signature.aspect));
    return Object.keys(markers).filter(id => { const b = boxMm(state, markers[id]); return others.some(o => overlaps(b, o, 0)); }).length;
  }
  function followUp(state, pid, markers, count) {
    const ids = Object.keys(markers); if (!ids.length) return;
    const hmm = markers[ids[0]].h * M.pageDoc(state, pid).h;   // the page's own size (sign-page-sizes)
    if (hmm < MIN_FIELD_MM) ui.toast(count + ' fields at ' + ui.units.fmtMm(hmm) + ' mm high. That\'s small to sign. Add a page or use a larger document.', { kind: 'warn' });
    if (overlapCount(state, pid, markers)) ui.toast('New fields overlap others on page ' + (M.pageIndex(state, pid) + 1) + '.', { kind: 'warn', action: { label: 'Re-arrange all on this page', run: () => arrangeFields({ scope: 'page', pageId: pid, preset: 'sign' }) } });
  }
  /* people: [{name, title, org}]; o: {pageId (null = do not place), place: 'smart' | 'arrange' | 'none', focus} */
  function addSignatories(people, o) {
    o = o || {};
    const state = st(); if (!state || !people.length) return Promise.resolve({ ok: false });
    const pid = o.pageId === undefined ? rosterPage(state) : o.pageId;
    const page = pid && M.page(state, pid);
    const signers = people.map(newSigner);
    let markers = {}, moved = [], placed = null, reflow = null;
    if (page && o.place !== 'none') {
      // Into the signing region around the fields already there: signed fields (and the one being signed) stay put
      // (live add). Where that finds nothing, a free place on the page that re-flows the unsigned fields
      // (sign-positioning-2026-11-14), then the older ways.
      placed = placeAdded(state, pid, signers);
      const free = placed || !M.placeFields ? null : M.placeFields(state, pid, signers.length, { arrange: Studio.arrange, region: regionOf(page) });
      if (placed) { markers = placed.markers; moved = placed.moved; }
      else if (free) { signers.forEach((s, i) => { markers[s.id] = free.markers[i]; }); reflow = free.reflow; }
      else if (signers.length === 1 && o.place === 'smart') markers[signers[0].id] = smartPlace(state, signers[0], pid);
      else markers = Studio.arrange(state, signers, pid, regionOf(page));
    }
    signers.forEach(s => { s.marker = markers[s.id] || unplacedMarker(); });
    const ops = [];
    signers.forEach(s => { ops.push(OPS.set(['signers', s.id], s)); ops.push(OPS.push(['order'], s.id)); });
    if (reflow) Object.keys(reflow).forEach(id => { if (reflow[id]) ops.push(OPS.set(['signers', id, 'marker'], reflow[id])); });
    moved.forEach(id => ops.push(OPS.set(['signers', id, 'marker'], markers[id])));
    const label = signers.length === 1 ? 'Add signatory' : 'Add ' + signers.length + ' signatories';
    // Adding people is a live action, as Sign here is: it goes through on the page on air (Lock on air) without an
    // unlock, because it only adds fields and moves unsigned ones. A field signed meanwhile is never moved.
    const req = moved.map(id => ({ path: ['signers', id, 'signature'], eq: null }));
    return Studio.commit(label, ops, placed ? { live: true, require: req.length ? req : undefined } : undefined).then(r => {
      if (!r.ok) return r;
      const ids = signers.map(s => s.id);
      afterState(s => ids.every(id => s.signers[id])).then(ok => {
        if (!ok) return;
        const s2 = st();
        if (tab === 'signatories') {
          S.filter = S.filter === 'all' || S.filter === 'waiting' ? S.filter : 'all';
          renderSignatories();
          const i = S.rows.indexOf(ids[0]); if (i >= 0) $.sig.list.scrollTo(i, 'center');
        }
        Studio.select({ kind: 'field', ids: ids.slice(0, 1000), id: ids[0] }, { source: 'library' });
        if (page && o.place !== 'none') followUp(s2, pid, markers, signers.length);
        const said = signers.length === 1 ? 'Added ' + M.displayName(s2, s2.signers[ids[0]]) + '.' : 'Added ' + signers.length + ' signatories.';
        const name = () => { if (o.focus && ids.length === 1) revealInspector('field', 'name'); };
        // Then a window to put the new fields where they belong (it opens on a page, unless the caller says not to).
        if (page && o.place !== 'none' && o.position !== false && SS.FieldStage) positionWindow(ids, pid, name);
        else name();
        Studio.announce(said);
        const shifted = moved.length + (reflow ? Object.keys(reflow).filter(id => reflow[id]).length : 0);
        if (shifted) ui.toast(said + ' ' + shifted + (shifted === 1 ? ' unsigned field moved' : ' unsigned fields moved') + ' to make room; signed fields stay where they are.');
      });
      return r;
    });
  }
  /* After adding signatories, a window to put the new fields where they belong (sign-positioning-2026-11-14): the
     page with every field on it and the new ones selected; drag, size, Align, Arrange or Swap, then Done. They start
     in a free place, so Done alone is fine. Each move is an ordinary change (Ctrl+Z undoes it). */
  function positionWindow(ids, pid, after) {
    const state = st(), page = state && M.page(state, pid);
    if (!page || !SS.FieldStage) { if (after) after(); return null; }
    const a = M.docAspect(state, pid);   // the page's own shape (sign-page-sizes)
    let pw = 680, ph = pw / a;
    if (ph > 440) { ph = 440; pw = ph * a; }
    pw = Math.round(pw); ph = Math.round(ph);
    const cv = E('canvas', 'sg-lib-pos-page', { 'data-preserve-typography': '', 'aria-hidden': 'true', style: { position: 'absolute', left: '0', top: '0', width: pw + 'px', height: ph + 'px', boxShadow: '0 4px 18px rgba(0,0,0,.45)' } });
    const box = E('div', 'sg-lib-pos', { style: { position: 'relative', width: pw + 'px', height: ph + 'px', margin: '30px auto 36px' } }, [cv]);
    const one = ids.length === 1 && state.signers[ids[0]];
    const hint = E('p', 'sg-lib-arr-hint', { text: 'Drag a field to move it and its corner to size it. Align, Arrange and Swap are on the bar over it. Signed fields stay where they are.' });
    let stage = null, assets = {};
    const unlock = ui.button({ label: 'This page is on air and locked: unlock it to move fields', onClick: () => {
      if (Studio.isLocked(pid)) Studio.setLocked(pid, false);
    } });
    // sign-polish-2026-11-30 (C): the unlock key shows only while this page is really locked on air (the button's own
    // display rule kept it on screen when hidden), and a field on a busy part of the design says so while it is moved.
    const warn = E('p', 'sg-lib-arr-hint sg-lib-pos-warn', { style: { color: '#ffc963', display: 'none' } });
    const note = () => {
      const s = st(); if (!s || !C.fieldInk) return;
      const low = ids.map(id => s.signers[id]).filter(x => x && x.marker && x.marker.page === pid && !x.signature).map(x => ({ x, ink: C.fieldInk(s, x) })).filter(o => o.ink && o.ink.low && o.ink.measured);
      const text = !low.length ? '' : 'The field of ' + low.map(o => M.displayName(s, o.x)).join(', ') + (low.length === 1 ? ' is' : ' are') + ' on a busy part of the design: the signature reads on ' + Math.round(Math.min.apply(null, low.map(o => o.ink.legible)) * 100) + ' % of it. Drag ' + (low.length === 1 ? 'it' : 'them') + ' to a plainer part, or choose the other ink in the Inspector.';
      if (warn.textContent !== text) warn.textContent = text;
      warn.style.display = text ? '' : 'none';
    };
    const syncLock = () => { const on = Studio.isLocked(pid); unlock.hidden = !on; unlock.style.display = on ? '' : 'none'; if (stage) stage.layout(); };
    syncLock(); note();
    const offLock = Studio.on('lock', syncLock);
    const dlg = ui.dialog({ title: one ? 'Position ' + M.displayName(state, one) : 'Position the new signatories', width: pw + 48, body: E('div', 'sg-lib-pos-wrap', null, [hint, warn, unlock, box]),
      className: 'sg-lib-pos-dlg', buttons: [{ label: 'Done', primary: true, default: true, value: true }],
      onClose: () => { offLock(); if (stage) stage.dispose(); stage = null; if (after) after(); } });
    const paint = () => {
      const s = st(), p = s && M.page(s, pid);
      if (!p) return;
      const k = dprOf(cv);
      cv.width = Math.round(pw * k); cv.height = Math.round(ph * k);
      const g = cv.getContext('2d');
      g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, pw, ph);
      g.fillStyle = p.bg || '#FFFFFF'; g.fillRect(0, 0, pw, ph);
      try { C.renderPage(g, s, p, { x: 0, y: 0, w: pw, h: ph }, assets, { darkness: 0 }); } catch (e) { /* the fields still show */ }
    };
    Studio.pageAssets(pid, true).then(x => { assets = x || {}; paint(); });
    paint();
    stage = new SS.FieldStage({ host: box, compact: true, select: ids,
      state: () => st(), pageId: () => pid, pageRect: () => ({ x: 0, y: 0, w: pw, h: ph }),
      commit: (label, ops) => Studio.commit(label, ops),
      lock: (s, x) => Studio.lockReason([OPS.set(['signers', x.id, 'marker'], x.marker)]) || '',
      arrange: Studio.arrange, notify: (m, kind) => ui.toast(m, { kind: kind || 'info' }),
      subscribe: fn => Studio.on('state', () => { const on = Studio.isLocked(pid); unlock.hidden = !on; unlock.style.display = on ? '' : 'none'; note(); paint(); fn(); }) });
    return dlg;
  }
  function addOne() {
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return false; }
    if (tab !== 'signatories') setTab('signatories', true);
    return addSignatories([{ name: '' }], { place: 'smart', focus: true });
  }
  function reorderSigners(ids, to) {
    const why = reorderBlocked(); if (why) { ui.toast(why, { kind: 'warn' }); return; }
    const state = st(); if (!state) return;
    const order = roster(state).map(s => s.id), set = new Set(ids);
    // Move within the visible roster, preserving other pages’ slots in the project order.
    const before = order.slice(0, to).filter(x => !set.has(x)).length;
    const moving = order.filter(x => set.has(x)), rest = order.filter(x => !set.has(x));
    rest.splice(before, 0, ...moving);
    if (rest.join() === order.join()) return;
    const nextOrder = projectOrder(state, rest);
    const list = $.sig.list, hadFocus = list.el.contains(docOf(list.el).activeElement);
    Studio.commit(moving.length === 1 ? 'Move ' + M.displayName(state, state.signers[moving[0]]) : 'Move ' + moving.length + ' signatories', [OPS.set(['order'], nextOrder)],
      { require: [{ path: ['order'], eq: state.order }] }).then(r => {
      if (!r.ok) return;
      afterState(s => s.order.join() === nextOrder.join()).then(() => {
        renderSignatories();
        S.active = moving[0];
        const i = S.rows.indexOf(moving[0]);
        if (i < 0) return;
        if (hadFocus) list.focusRow(i); else list.scrollTo(i);
        Studio.announce(M.displayName(st(), st().signers[moving[0]]) + ' is now number ' + (st().order.indexOf(moving[0]) + 1) + '.');
      });
    });
  }
  async function sortSigners(by) {
    const state = st(); if (!state) return;
    const label = { name: 'by name', page: 'by page', status: 'by status' }[by];
    const ok = await ui.confirm({ title: 'Sort the signing order ' + label + '?', body: 'This changes the signing order for the listed signatories. You can undo it.', ok: 'Sort' });
    if (!ok) return;
    const s2 = st(), list = roster(s2), rank = { signing: 0, waiting: 1, signed: 2 };
    const keyed = list.map((s, i) => ({ s, i, name: M.displayName(s2, s).toLocaleLowerCase(), page: s.marker ? (M.pageIndex(s2, s.marker.page) + 1 || 1e6) : 1e6, st: rank[sigStatus(s2, s).key] }));
    keyed.sort((a, b) => (by === 'name' ? a.name.localeCompare(b.name) : by === 'page' ? a.page - b.page || (a.s.marker.cy - b.s.marker.cy) || (a.s.marker.cx - b.s.marker.cx) : a.st - b.st) || a.i - b.i);
    Studio.commit('Sort signatories ' + label, [OPS.set(['order'], projectOrder(s2, keyed.map(k => k.s.id)))], { require: [{ path: ['order'], eq: s2.order }] });
  }
  function moveToPage(ids, pid) {
    const state = st(); if (!state || !M.page(state, pid)) return;
    const list = ids.map(id => state.signers[id]).filter(Boolean);
    const movable = list.filter(s => !s.signature), signed = list.length - movable.length;
    if (!movable.length) { ui.toast('Signed fields stay where they are. Unlock a field on the canvas to move it.', { kind: 'warn' }); return; }
    if (state.session && movable.some(s => s.id === state.session.signerId)) { ui.toast(sendReason(state, state.signers[state.session.signerId]), { kind: 'warn' }); return; }
    const markers = Studio.arrange(state, movable, pid, regionOf(M.page(state, pid)));
    const ops = movable.map(s => OPS.set(['signers', s.id, 'marker'], markers[s.id]));
    const n = M.pageIndex(state, pid) + 1;
    Studio.commit(movable.length === 1 ? 'Move field to page ' + n : 'Move ' + movable.length + ' fields to page ' + n, ops).then(r => {
      if (!r.ok) return;
      if (signed) ui.toast(plural(signed, 'signed field') + ' stayed where ' + (signed === 1 ? 'it was' : 'they were') + '.', { kind: 'info' });
      afterState(s => movable.every(x => s.signers[x.id] && s.signers[x.id].marker.page === pid)).then(ok => { if (ok) followUp(st(), pid, markers, movable.length); });
    });
  }
  async function removeSignatories(ids) {
    const state = st(); if (!state) return;
    ids = ids.filter(id => state.signers[id]);
    if (!ids.length) return;
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    if (state.session && ids.includes(state.session.signerId)) { ui.toast(sendReason(state, state.signers[state.session.signerId]), { kind: 'warn' }); return; }
    const signed = ids.filter(id => state.signers[id].signature);
    if (signed.length) {
      const one = ids.length === 1, name = M.displayName(state, state.signers[ids[0]]);
      const ok = await ui.confirm(one
        ? { title: 'Remove a signed field?', body: name + ' has signed. Removing the field also removes the signature. A copy stays in Record › History.', ok: 'Remove', danger: true }
        : { title: 'Remove ' + ids.length + ' signatories?', body: signed.length + (signed.length === 1 ? ' of them has' : ' of them have') + ' signed. Removing their fields also removes their signatures. A copy stays in Record › History.', ok: 'Remove', danger: true });
      if (!ok) return;
    }
    const s2 = st(), gone = new Set(ids.filter(id => s2.signers[id]));
    const ops = [...gone].map(id => OPS.del(['signers', id])).concat([OPS.set(['order'], s2.order.filter(id => !gone.has(id)))]);
    const name = gone.size === 1 ? M.displayName(s2, s2.signers[[...gone][0]]) : '';
    Studio.commit(gone.size === 1 ? 'Remove ' + name : 'Remove ' + gone.size + ' signatories', ops, { snapshotBefore: !!signed.length, require: [{ path: ['order'], eq: s2.order }] }).then(r => {
      if (!r.ok) return;
      Studio.select(null, { source: 'library' });
      ui.toast(gone.size === 1 ? 'Removed ' + name + '.' : 'Removed ' + gone.size + ' signatories.', { action: !signed.length && Studio.canUndo() ? { label: 'Undo', run: () => Studio.undo() } : null });
    });
  }
  async function clearSignatures(ids) {
    const state = st(); if (!state) return;
    const list = ids.map(id => state.signers[id]).filter(s => s && s.signature);
    if (!list.length) return;
    const one = list.length === 1, name = one ? M.displayName(state, list[0]) : '';
    const ok = await ui.confirm(one
      ? { title: 'Clear ' + name + "'s signature?", body: 'The handwriting leaves every page and export. A copy stays in Record › History.', ok: 'Clear signature', danger: true }
      : { title: 'Clear ' + list.length + ' signatures?', body: 'Their handwriting leaves every page and export. A copy stays in Record › History.', ok: 'Clear signatures', danger: true });
    if (!ok) return;
    Studio.commit(one ? 'Clear signature: ' + name : 'Clear ' + list.length + ' signatures', list.map(s => OPS.set(['signers', s.id, 'signature'], null)), { live: true, undo: false, snapshotBefore: true })
      .then(r => { if (r.ok) Studio.announce(one ? 'Cleared ' + name + "'s signature." : 'Cleared ' + list.length + ' signatures.'); });
  }

  /* ---- Arrange fields (SS.model.arrange): all unsigned fields on this page, the unplaced ones, or a selection,
         in a region preset, with a live preview of the page. Signed fields never move. ---- */
  function arrangeScope(state, scope, ids, pid) {
    const list = M.list(state);
    if (scope === 'page') return M.onPage(state, pid).filter(s => !s.signature);
    if (scope === 'unplaced') return list.filter(s => !s.signature && !(s.marker && M.page(state, s.marker.page)));
    if (scope === 'selected') return (ids || []).map(id => state.signers[id]).filter(s => s && !s.signature);
    return [];
  }
  function arrangeFields(o) {
    const state = st(); if (!state) return Promise.resolve({ ok: false });
    const pid = o.pageId || Studio.page, list = arrangeScope(state, o.scope, o.ids, pid);
    if (!list.length) { ui.toast('There are no unsigned fields to arrange.', { kind: 'info' }); return Promise.resolve({ ok: false }); }
    if (state.session && list.some(s => s.id === state.session.signerId)) { ui.toast(sendReason(state, state.signers[state.session.signerId]), { kind: 'warn' }); return Promise.resolve({ ok: false }); }
    const markers = arrangeMarkers(state, list, pid, o.preset || 'sign');
    return Studio.commit('Arrange ' + plural(list.length, 'field'), list.map(s => OPS.set(['signers', s.id, 'marker'], markers[s.id]))).then(r => {
      if (r.ok) {
        const hmm = markers[list[0].id].h * M.pageDoc(state, pid).h;   // the page's own size (sign-page-sizes)
        if (hmm < MIN_FIELD_MM) ui.toast(list.length + ' fields at ' + ui.units.fmtMm(hmm) + ' mm high. That\'s small to sign. Add a page or use a larger document.', { kind: 'warn' });
        else Studio.announce('Arranged ' + plural(list.length, 'field') + '.');
      }
      return r;
    });
  }
  function openArrangeDialog(o) {
    o = o || {};
    const state = st(); if (!state) return;
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    const pid = Studio.page, page = M.page(state, pid); if (!page) return;
    const sel = o.ids || (Studio.selection.kind === 'field' && Studio.selection.ids.length > 1 ? Studio.selection.ids : null);
    const counts = { page: arrangeScope(state, 'page', null, pid).length, unplaced: arrangeScope(state, 'unplaced', null, pid).length, selected: sel ? arrangeScope(state, 'selected', sel, pid).length : 0 };
    let scope = sel && counts.selected ? 'selected' : counts.page ? 'page' : counts.unplaced ? 'unplaced' : 'page';
    let preset = page.signRegion ? 'sign' : 'band';
    const scopeSeg = ui.seg({ ariaLabel: 'Fields to arrange', value: scope, options: [
      { value: 'page', label: 'On this page · ' + counts.page, disabled: counts.page ? false : 'No unsigned fields on this page' },
      { value: 'unplaced', label: 'Unplaced · ' + counts.unplaced, disabled: counts.unplaced ? false : 'Every signatory has a page' },
      sel ? { value: 'selected', label: 'Selected · ' + counts.selected, disabled: counts.selected ? false : 'The selected fields are signed' } : null].filter(Boolean),
      onChange: v => { scope = v; paint(); } });
    const presetOpts = (page.signRegion ? [{ value: 'sign', label: 'Signing region', title: 'The region set in Inspector › Page' }] : [])
      .concat(Object.keys(REGION_PRESETS).map(k => ({ value: k, label: REGION_PRESETS[k].label, title: REGION_PRESETS[k].title })));
    const presetSeg = ui.seg({ ariaLabel: 'Region', value: preset, options: presetOpts, onChange: v => { preset = v; paint(); } });
    const cv = E('canvas', 'sg-lib-arr-canvas', { 'data-preserve-typography': '', role: 'img', 'aria-label': 'Preview of the arranged fields' });
    const readout = E('div', 'sg-lib-arr-readout');
    const warn = E('div', 'sg-lib-arr-warn');
    const body = E('div', 'sg-lib-arr', null, [
      ui.row('Fields', scopeSeg), ui.row('Region', presetSeg),
      E('div', 'sg-lib-arr-preview', null, cv), readout, warn,
      E('p', 'sg-lib-arr-hint', { text: 'Fields go on page ' + (M.pageIndex(state, pid) + 1) + ' · ' + pageName(state, pid) + '. Signed fields never move.' })]);
    const dlg = ui.dialog({ title: 'Arrange fields', width: 520, body, className: 'sg-lib-arr-dlg', buttons: [
      { label: 'Cancel', value: null },
      { label: 'Arrange', primary: true, default: true, run: () => { arrangeFields({ scope, ids: sel, pageId: pid, preset }); return true; } }] });
    const go = dlg.buttons[1];
    let assets = {};
    Studio.pageAssets(pid, true).then(a => { assets = a || {}; paint(); });
    function paint() {
      const s = st(); if (!s) return;
      const list = arrangeScope(s, scope, sel, pid);
      go.setLabel(list.length ? 'Arrange ' + plural(list.length, 'field') : 'Arrange');
      go.setDisabled(list.length ? false : 'Nothing to arrange');
      const markers = list.length ? arrangeMarkers(s, list, pid, preset) : {};
      const W = 456, H = 228, k = dprOf(cv), a = M.docAspect(s, pid);   // the page's own shape (sign-page-sizes)
      let pw = W - 24, ph = pw / a; if (ph > H - 24) { ph = H - 24; pw = ph * a; }
      const rect = { x: Math.round((W - pw) / 2), y: Math.round((H - ph) / 2), w: Math.round(pw), h: Math.round(ph) };
      cv.width = Math.round(W * k); cv.height = Math.round(H * k); cv.style.width = W + 'px'; cv.style.height = H + 'px';
      const g = cv.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H);
      g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 10; g.shadowOffsetY = 3; g.fillStyle = M.page(s, pid).bg || '#FFF'; g.fillRect(rect.x, rect.y, rect.w, rect.h); g.restore();
      try { C.renderPage(g, s, M.page(s, pid), rect, assets, { darkness: 0 }); } catch (e) { /* preview */ }
      const accent = cssVar(cv, '--color-accent', '#0A84FF');
      const regions = preset === 'cols' ? REGION_PRESETS.cols.cols : [preset === 'sign' ? regionOf(M.page(s, pid)) : REGION_PRESETS[preset].region];
      g.save(); g.setLineDash([4, 3]); g.strokeStyle = accent; g.globalAlpha = 0.7; g.lineWidth = 1;
      regions.forEach(r => g.strokeRect(Math.round(rect.x + r.x * rect.w) + 0.5, Math.round(rect.y + r.y * rect.h) + 0.5, Math.round(r.w * rect.w), Math.round(r.h * rect.h)));
      g.restore();
      const moving = new Set(list.map(x => x.id));
      M.onPage(s, pid).filter(x => !moving.has(x.id)).forEach(x => {
        const b = C.boxRect(x.marker, rect, x.signature && x.signature.aspect);
        g.save(); g.fillStyle = 'rgba(27,35,51,.08)'; g.strokeStyle = x.signature ? 'rgba(27,35,51,.55)' : 'rgba(27,35,51,.35)'; g.lineWidth = 1;
        g.fillRect(b.x, b.y, b.w, b.h); g.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.round(b.w), Math.round(b.h)); g.restore();
      });
      g.save(); g.font = '700 9px ' + SS.FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
      list.forEach(x => {
        const b = C.boxRect(markers[x.id], rect);
        // The wash follows the operator's accent, like the outline and the number (no hard-coded default blue).
        g.save(); g.globalAlpha = 0.10; g.fillStyle = accent; g.fillRect(b.x, b.y, b.w, b.h); g.restore();
        g.strokeStyle = accent; g.lineWidth = 1; g.strokeRect(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5, Math.max(1, Math.round(b.w) - 1), Math.max(1, Math.round(b.h) - 1));
        if (b.h >= 10 && list.length <= 300) { g.fillStyle = accent; g.fillText(String(M.number(s, x.id)), b.x + b.w / 2, b.y + b.h / 2); }
      });
      g.restore();
      const first = list[0] && markers[list[0].id], hmm = first ? first.h * M.pageDoc(s, pid).h : 0;
      // W × H, like every other size readout in Sign (canvas chip, Inspector, status line).
      readout.textContent = first ? plural(list.length, 'field') + ' at ' + ui.units.fmtMm(hmm * first.aspect) + ' × ' + ui.units.fmtMm(hmm) + ' mm' : 'No unsigned fields here.';
      warn.replaceChildren(first && hmm < MIN_FIELD_MM ? ui.note(list.length + ' fields at ' + ui.units.fmtMm(hmm) + ' mm high. That\'s small to sign. Add a page or use a larger document.', 'warn') : '');
    }
    paint();
  }

  /* ---- Paste a list / Import CSV (DESIGN §14.3): one person per line, name / title / organisation separated by a
         tab, comma, " - " or "|". A live parsed table with column mapping; duplicates are flagged, never dropped. ---- */
  const HEADER_WORDS = {
    name: /^(names?|full ?names?|signatory|signatories|person|people|guest|guests)$/i,
    title: /^(titles?|positions?|roles?|designations?|job( title)?|office)$/i,
    org: /^(org|orgs|organi[sz]ations?|company|companies|institutions?|agency|agencies|firm|employer|department)$/i
  };
  function detectDelimiter(lines) {
    const cands = ['\t', '|', ' – ', ' — ', ' - ', ',', ';'];
    let best = null, bestN = 0;
    cands.forEach(d => { const n = lines.filter(l => l.includes(d)).length; if (n > bestN) { bestN = n; best = d; } });
    return best;
  }
  function parseCsvText(text, delim) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"' && cell === '') q = true;
      else if (text.startsWith(delim, i)) { row.push(cell); cell = ''; i += delim.length - 1; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function parsePeople(text) {
    text = String(text || '').replace(/^﻿/, '');
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) return { rows: [], cols: 1 };
    const delim = detectDelimiter(lines);
    let rows;
    if (delim === ',' || delim === ';' || delim === '\t' || delim === '|') rows = parseCsvText(lines.join('\n'), delim);
    else if (delim) rows = lines.map(l => l.split(delim));
    else rows = lines.map(l => [l]);
    rows = rows.map(r => r.map(c => String(c || '').replace(/\s+/g, ' ').trim())).filter(r => r.some(Boolean));
    // List numbering such as "1. Amina Okello" or "• Amina Okello" is not part of the name.
    rows.forEach(r => { r[0] = r[0].replace(/^(\d{1,4}[.)]|[•·*–-])\s+/, ''); });
    const cols = rows.reduce((n, r) => Math.max(n, r.length), 1);
    return { rows, cols };
  }
  function guessHeader(row) {
    return !!row && row.some(c => Object.keys(HEADER_WORDS).some(k => HEADER_WORDS[k].test(c)));
  }
  function guessMapping(cols, header) {
    const map = new Array(cols).fill('ignore');
    if (header) header.forEach((c, i) => { const k = Object.keys(HEADER_WORDS).find(x => HEADER_WORDS[x].test(c)); if (k && !map.includes(k)) map[i] = k; });
    if (!map.includes('name')) { ['name', 'title', 'org'].forEach((k, i) => { if (i < cols && map[i] === 'ignore' && !map.includes(k)) map[i] = k; }); }
    return map;
  }
  function openPasteDialog(o) {
    o = o || {};
    const state = st(); if (!state) return;
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return; }
    setTab('signatories', true);
    let parsed = { rows: [], cols: 1 }, header = null, headerAuto = true, mapping = ['name'], people = [];
    const ta = E('textarea', 'sg-input sg-textarea sg-lib-paste-text', { spellcheck: 'false', 'aria-label': 'People, one per line',
      placeholder: 'Amina Okello, Minister of Finance, Republic of Uganda\nBrian Kato\tCFO\tNorthbank\nGrace Nansubuga - Chair - Board of Directors' });
    ta.value = o.text || '';
    const headerT = ui.toggle({ checked: false, label: 'First row is a header', onChange: v => { headerAuto = false; header = v; mapping = guessMapping(parsed.cols, v ? parsed.rows[0] : null); paint(); } });
    const summary = E('span', 'sg-lib-paste-summary');
    const tableWrap = E('div', 'sg-lib-paste-tablewrap');
    const left = E('div', 'sg-lib-paste-left', null, [E('div', 'sg-lib-imp-label', { text: o.fileName ? 'From ' + o.fileName : 'One person per line' }), ta,
      E('div', 'sg-lib-paste-hint', { text: 'Name, title and organisation, separated by a tab, a comma, " - " or "|".' })]);
    const right = E('div', 'sg-lib-paste-right', null, [E('div', 'sg-lib-paste-tools', null, [headerT, summary]), tableWrap]);
    const pageSel = ui.select({ ariaLabel: 'Place on page', options: state.content.pages.map((p, i) => [p.id, 'Page ' + (i + 1) + ' · ' + (p.name || '')]), value: rosterPage(state) });
    const placeSel = ui.select({ ariaLabel: 'Placement', options: [['arrange', 'Arrange in the signing region'], ['none', "Don't place yet"]], value: 'arrange',
      onChange: v => { pageSel.setDisabled(v === 'none' ? 'Fields are not placed yet' : false); } });
    const place = E('div', 'sg-lib-paste-place', null, [E('span', '', { text: 'Place on' }), pageSel, placeSel]);
    const dlg = ui.dialog({ title: o.fileName ? 'Import "' + o.fileName + '"' : 'Paste a list', width: 760, body: E('div', 'sg-lib-paste', null, [left, right]),
      className: 'sg-lib-paste-dlg', focus: ta, buttons: [
        { label: 'Cancel', value: null },
        { label: 'Add signatories', primary: true, default: true, run: () => { submit(); return false; } }] });
    dlg.foot.prepend(place);
    const go = dlg.buttons[1];
    let t = 0;
    ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(paint, 120); });
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); submit(); } });
    function paint() {
      parsed = parsePeople(ta.value);
      const first = parsed.rows[0];
      if (headerAuto) header = guessHeader(first);
      headerT.setValue(!!header);
      if (mapping.length !== parsed.cols || headerAuto) mapping = guessMapping(parsed.cols, header ? first : null);
      const body = header ? parsed.rows.slice(1) : parsed.rows;
      const nameCol = mapping.indexOf('name');
      const existing = new Set(M.list(st()).map(s => String(s.name || '').trim().toLowerCase()).filter(Boolean));
      const seen = new Map();
      people = body.map(r => ({ name: nameCol >= 0 ? (r[nameCol] || '') : '', title: r[mapping.indexOf('title')] || '', org: r[mapping.indexOf('org')] || '', cells: r }))
        .filter(p => p.name.trim());
      people.forEach(p => { const k = p.name.trim().toLowerCase(); seen.set(k, (seen.get(k) || 0) + 1); });
      people.forEach(p => { const k = p.name.trim().toLowerCase(); p.dup = seen.get(k) > 1 ? 'Listed twice' : existing.has(k) ? 'Already added' : ''; });
      const dups = people.filter(p => p.dup).length;
      summary.textContent = people.length ? plural(people.length, 'person', 'people') + (dups ? ' · ' + plural(dups, 'possible duplicate') : '') : '';
      go.setLabel(people.length ? 'Add ' + plural(people.length, 'signatory', 'signatories') : 'Add signatories');
      go.setDisabled(people.length ? false : nameCol < 0 ? 'Choose the column that holds the names.' : 'Paste or type at least one name.');
      // Table: a mapping select over each column, then the rows (the first 500 are shown; all are added).
      const table = E('table', 'sg-lib-paste-table');
      const head = E('tr');
      head.append(E('th', 'sg-lib-paste-n', { text: '#' }));
      for (let c = 0; c < parsed.cols; c++) {
        const s = ui.select({ ariaLabel: 'Column ' + (c + 1), value: mapping[c], options: [['name', 'Name'], ['title', 'Title'], ['org', 'Organisation'], ['ignore', 'Ignore']],
          onChange: v => { headerAuto = false; const prev = mapping.indexOf(v); if (v !== 'ignore' && prev >= 0 && prev !== c) mapping[prev] = 'ignore'; mapping[c] = v; paint(); } });
        head.append(E('th', '', null, [s, header && first[c] ? E('span', 'sg-lib-paste-colname', { text: first[c] }) : null]));
      }
      head.append(E('th', 'sg-lib-paste-flag'));
      const tbody = E('tbody');
      people.slice(0, 500).forEach((p, i) => {
        const tr = E('tr', p.dup ? 'is-dup' : '');
        tr.append(E('td', 'sg-lib-paste-n', { text: String(i + 1) }));
        for (let c = 0; c < parsed.cols; c++) tr.append(E('td', mapping[c] === 'ignore' ? 'is-ignored' : mapping[c] === 'name' ? 'is-name' : '', { text: p.cells[c] || '' }));
        tr.append(E('td', 'sg-lib-paste-flag', null, p.dup ? E('span', 'sg-lib-dup', { text: p.dup, title: p.dup + '. It is kept; remove it here if it is a mistake.' }) : null));
        tbody.append(tr);
      });
      table.append(E('thead', '', null, head), tbody);
      const parts = [table];
      if (people.length > 500) parts.push(E('div', 'sg-lib-paste-more', { text: 'Showing the first 500 of ' + people.length + '. All ' + people.length + ' are added.' }));
      if (!people.length) parts.push(E('div', 'sg-lib-paste-empty', { text: ta.value.trim() ? (nameCol < 0 ? 'Choose the column that holds the names.' : 'No names found yet.') : 'The people you paste appear here, ready to check.' }));
      tableWrap.replaceChildren(...parts);
    }
    function submit() {
      if (!people.length) { ta.focus(); return; }
      const ro2 = editReason(); if (ro2) { ui.toast(ro2, { kind: 'warn' }); return; }
      const none = placeSel.getValue() === 'none';
      addSignatories(people.map(p => ({ name: p.name.trim(), title: p.title.trim(), org: p.org.trim() })), { pageId: none ? null : pageSel.getValue(), place: none ? 'none' : 'arrange' })
        .then(r => { if (r && r.ok) dlg.close(true); });
    }
    paint();
  }
  function importCsv() {
    const ro = editReason(); if (ro) { ui.toast(ro, { kind: 'warn' }); return false; }
    pickFiles('list', false).then(files => { if (files[0]) importListFile(files[0]); }).catch(e => ui.toast(e.message || String(e), { kind: 'error' }));
    return true;
  }
  function importListFile(f) {
    materialise(f).then(file => file.text()).then(text => openPasteDialog({ text, fileName: f.name }))
      .catch(e => ui.toast('Could not read ' + f.name + ': ' + (e.message || e), { kind: 'error' }));
  }

  /* ================================================================ drops */
  /* Drops inside the Library area are contextual; drops anywhere else on the workspace that no other area takes
     (an area that accepts or refuses calls preventDefault) import into the library. */
  function installDrops() {
    disposers.push(ui.dropZone($.root, {
      accept(info) {
        if (!st()) return false;
        const ro = editReason(); if (ro) return ro;
        if (info.hasFiles) return true;
        if (info.item && info.item.type === 'media' && tab === 'pages') return info.item.kind === 'video' ? 'Video plays in scenes. Drop it on the Scenes strip.' : true;
        return false;
      },
      label(info) {
        if (info.item) return 'Drop to make a new page from ' + (info.item.name || 'this image');
        if (tab === 'pages') return 'Drop artwork to add pages · PDF and PowerPoint open the Import dialog';
        if (tab === 'signatories') return 'Drop a CSV to add people · artwork goes to the library';
        return 'Drop to add to the library';
      },
      onDrop(info) {
        if (info.item && info.item.type === 'media') { newPageFromMedia(info.item.mediaId); return; }
        const files = info.files || [];
        if (tab === 'signatories') {
          const lists = files.filter(f => classify(f) === 'list');
          if (lists.length) { importListFile(lists[0]); const rest = files.filter(f => classify(f) !== 'list'); if (rest.length) importFiles(rest); return; }
        }
        importFiles(files, { asPage: tab === 'pages' });
      }
    }));
    $.root.classList.add('sg-lib-dropzone');
    const root = Studio.root, d = docOf(root);
    let pill = null, hideT = 0;
    const hasFiles = e => !!(e.dataTransfer && [...e.dataTransfer.types].includes('Files'));
    const inScope = e => root.contains(e.target) && !(e.target.closest && e.target.closest('.sg-overlay'));
    const show = () => {
      if (!pill) { pill = E('div', 'sg-lib-wsdrop sg-root', { 'aria-hidden': 'true' }, [ui.icon('import'), E('span', '', { text: 'Drop to import into the library' })]); d.body.append(pill); }
      clearTimeout(hideT); hideT = setTimeout(hide, 180);
    };
    const hide = () => { clearTimeout(hideT); if (pill) { pill.remove(); pill = null; } };
    const over = e => {
      if (!hasFiles(e) || e.defaultPrevented || !inScope(e) || !st()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = editReason() ? 'none' : 'copy';
      show();
    };
    const drop = e => {
      hide();
      if (!hasFiles(e) || e.defaultPrevented || !inScope(e) || !st()) return;
      e.preventDefault();
      importFiles([...e.dataTransfer.files]);
    };
    d.addEventListener('dragover', over);
    d.addEventListener('drop', drop);
    disposers.push(() => { d.removeEventListener('dragover', over); d.removeEventListener('drop', drop); hide(); });
  }

  /* ================================================================ commands */
  function registerCommands() {
    const canEdit = () => { const r = Studio.canEdit(); return r === true ? true : r; };
    ctx.command('file.import', { label: 'Import…', run: arg => importCommand(arg || {}), enabled: canEdit });
    ctx.command('insert.field', { label: 'Signature field', run: () => addOne(), enabled: () => { const r = canEdit(); if (r !== true) return r; return M.page(st(), Studio.page) ? true : 'Open a page first'; } });
    ctx.command('insert.page', { label: 'Page', enabled: canEdit, run: arg => {
      arg = arg || {};
      if (arg.duplicate) return duplicatePage(Studio.page);
      if (arg.fromDocument) return importCommand({ kind: 'document', asPage: true });
      if (arg.template === 'artwork') return importCommand({ kind: 'image', asPage: true });
      return addTemplatePage(arg.template && SS.TEMPLATES[arg.template] ? arg.template : 'blank');
    } });
    // Focus moves in the same task, so the next keystrokes land in the search field (never on workspace keys).
    ctx.command('page.delete', { label: 'Delete page', enabled: canEdit, run: arg => deletePage((arg && arg.id) || Studio.page) });   // sign-scenes-pages-2026-11-23
    ctx.command('signatories.find', { label: 'Find signatory', run: () => {
      setTab('signatories', true);
      $.sig.search.focus({ preventScroll: true });
      $.sig.search.select();
    } });
    ctx.command('signatories.paste', { label: 'Paste a list…', enabled: canEdit, run: () => openPasteDialog() });
    ctx.command('signatories.csv', { label: 'Import CSV…', enabled: canEdit, run: () => importCsv() });
    ctx.command('signatories.sendNext', { label: 'Send next signatory', run: () => sendNext(), enabled: () => {
      const state = st(); if (!state) return 'Open a project first.';
      // An empty list has nobody to send, which is not the same as everyone having signed.
      if (!M.list(state).length) return 'Add signatories first.';
      const u = upNext(state); if (!u) return 'Everyone has signed.';
      if (u.signing) return sendReason(state, u.s);
      const why = sendReason(state, u.s); if (why) return why;
      return targetDevice() || Studio.devices().length ? true : 'No tablet paired. Pair one in Inspector › Show › Devices.';
    } });
    // sign-polish-2026-11-30 (E2): F9 and the signing desk's Sign here: the person up next signs on this PC.
    ctx.command('signatories.signHere', { label: 'Sign here: the next signatory', run: () => {
      const state = st(); if (!state) return false;
      const u = upNext(state);
      if (!u) { ui.toast(M.list(state).length ? 'Everyone has signed.' : 'Add signatories first.', { kind: 'info' }); return false; }
      if (u.signing) { ui.toast(sendReason(state, u.s), { kind: 'warn' }); return false; }
      return sendTo(u.s.id, STUDIO_DEVICE);
    }, enabled: () => {
      const state = st(); if (!state) return 'Open a project first.';
      if (!M.list(state).length) return 'Add signatories first.';
      const u = upNext(state); if (!u) return 'Everyone has signed.';
      return sendReason(state, u.s) || true;
    } });
    // Library extras (not in the STUDIO-API table): other modules may open a tab or start an import.
    ctx.command('library.show', { label: 'Show the library', needsProject: false, run: arg => setTab((arg && arg.tab) || 'pages', true) });
    ctx.command('signatories.arrange', { label: 'Arrange fields…', enabled: canEdit, run: arg => openArrangeDialog(arg || {}) });
  }

  /* ================================================================ lifecycle */
  /* Which page thumbnails an applied batch makes stale ('all' or a set of page ids); ink-only batches skip work. */
  function analyse(state, meta) {
    if (!meta || meta.full || !meta.ops) return { skip: false, thumbs: 'all' };
    let all = false, skip = true;
    const ids = new Set();
    for (const op of meta.ops) {
      const p = op.path || [];
      if (!p.length) return { skip: false, thumbs: 'all' };
      if (p[0] === 'session' && p[1] === 'strokes') continue;
      skip = false;
      if (p[0] === 'content' && p[1] === 'pages') {
        if (p.length <= 3) all = true;
        else { const pg = state.content.pages[+p[2]]; if (pg) ids.add(pg.id); }
      } else if (p[0] === 'content' || p[0] === 'doc' || p[0] === 'event') all = true;
      else if (p[0] === 'signers') {
        const s = state.signers[p[1]];
        if (p.length <= 2 || p[2] === 'marker') all = true;
        else if (s && s.marker && s.marker.page) ids.add(s.marker.page);
      } else if (p[0] === 'settings' && (p.length === 1 || ['captions', 'captionFont', 'fieldStyle', 'ink'].includes(p[1]))) all = true;
    }
    return { skip, thumbs: all ? 'all' : ids };
  }
  function mount(c) {
    ctx = c; ui = c.ui;
    const host = c.region('library');
    $.host = host;
    $.root = E('div', 'sg-lib');
    $.tabs = ui.tabs({ tabs: TABS, value: tab, ariaLabel: 'Library', onChange: (id, user) => setTab(id, user ? true : null) });
    $.jobs = E('div', 'sg-lib-jobs', { hidden: true, role: 'status', 'aria-live': 'polite', 'aria-label': 'Imports' });
    buildPages();
    buildContent();
    buildSignatories();
    $.body = E('div', 'sg-lib-body', null, [$.pages.panel, $.content.panel, $.sig.panel]);
    $.root.append($.tabs, $.jobs, $.body);
    host.replaceChildren($.root);
    installDrops();
    registerCommands();
    ctx.on('onair', () => { if (tab === 'pages') $.pages.list.refresh(); });
    ctx.on('studioview', () => scheduleRender());
    ctx.on('presence', () => { const state = st(); if (state && tab === 'signatories') renderUpNext(state); });
    ctx.on('status', () => scheduleRender());
    ctx.on('resize', () => { layoutSplit(); renderActive(false); });
    ctx.on('view', (v, keys) => { if (!tabRestored && keys && keys.length > 3) restoreTab(); });
    ctx.on('project', () => { thumbs.clear(); media.sel.clear(); media.active = null; S.active = null; Object.keys(anchors).forEach(k => delete anchors[k]); });
    ctx.on('undo', () => { if (tab === 'content') renderContent(); });
    // Lock on air refused a write: shake the rows it was about (DESIGN §8.5), the core already said why.
    ctx.on('refused', info => {
      const state = st(); if (!state || !info || !info.ops) return;
      const pageIdx = new Set(), signerIds = new Set();
      info.ops.forEach(op => {
        const p = op.path || [];
        if (p[0] === 'content' && p[1] === 'pages' && p.length > 2) pageIdx.add(+p[2]);
        if (p[0] === 'signers' && p[1]) signerIds.add(p[1]);
      });
      // Rows are positioned with transforms, so the shake goes on their text, never the row itself.
      if (tab === 'pages') pageIdx.forEach(i => { const r = $.pages.list.row(i); if (r) ui.shake(r.querySelector('.sg-lib-ptext')); });
      if (tab === 'signatories') $.sig.list.eachRow(r => { if (signerIds.has(r.dataset.id)) ui.shake(r.querySelector('.sg-lib-stext')); });
    });
    const ro = new (winOf(host).ResizeObserver || global.ResizeObserver)(() => { layoutSplit(); if (tab === 'content') renderContent(); else if (tab === 'signatories') $.sig.list.schedule(); else { $.pages.list.schedule(); $.pages.layers.schedule(); } });
    ro.observe($.root);
    disposers.push(() => ro.disconnect());
    setTab(tab, null);
  }
  function restoreTab() {
    tabRestored = true;
    const t = U.store.get(KEY.tab, null);
    const r = U.store.get(KEY.split, null);
    if ($.pages && typeof r === 'number' && r > 0 && r < 1) $.pages.splitRatio = r;
    if (t && t !== tab) setTab(t, null);
  }
  function update(state, meta) {
    if (!$.root) return;
    if (!state) {
      thumbs.clear();
      $.pages.list.setCount(0); $.pages.layers.setCount(0); $.content.grid.setCount(0); $.sig.list.setCount(0);
      return;
    }
    if (!tabRestored) restoreTab();
    const a = analyse(state, meta);
    if (a.skip) return;
    invalidateThumbs(a.thumbs);
    scheduleRender();
  }
  function select(sel, source) {
    if (!$.root || !st()) return;
    if (tab === 'signatories') {
      $.sig.list.refresh();
      renderBulk(st());
      if (source !== 'library' && sel && sel.kind === 'field' && sel.id) {
        S.active = sel.id;
        const i = S.rows.indexOf(sel.id);
        if (i >= 0) $.sig.list.scrollTo(i);
      }
    } else if (tab === 'pages') {
      $.pages.list.refresh();
      $.pages.layers.refresh();
      if (source !== 'library' && sel && (sel.kind === 'layer' || sel.kind === 'field') && sel.id) {
        const i = $.pages.layerRows.findIndex(d => d.id === sel.id);
        if (i >= 0) $.pages.layers.scrollTo(i);
      }
    }
  }
  function page() {
    if (!$.root || !st()) return;
    if (tab === 'pages') { $.pages.list.refresh(); renderLayers(); scrollCurrentPage(); }
    else if (tab === 'signatories') renderSignatories();
  }
  function visibility(active) { if (active) scheduleRender(); }
  function dispose() {
    disposers.splice(0).forEach(f => { try { f(); } catch (e) { /* gone */ } });
    timers.forEach(t => { clearTimeout(t); clearInterval(t); });
    timers.clear();
    jobs.slice().forEach(j => { j.ac.abort(); j.end(); });
    if ($.root) $.root.remove();
  }

  /* sign-polish-2026-11-30 (E2): the signing desk under the pictures in Show (openlive-signing-bcstudio.js) shows the
     same people, Up next and sending as the Signatories tab. */
  SS.signDesk = {
    editBlocked: editReason,
    addPerson: page => !editReason() && addSignatories([{name:''}], {pageId:page || Studio.page || st()?.content?.pages?.[0]?.id,place:'smart',focus:false,position:false}),
    editPerson: editSignerDialog,
    removePerson: id => removeSignatories([id]),
    moveOnPage(from,to,locked) {
      const state=st(), held=new Set(locked);
      if (!state || editReason() || !state.signers[from] || !state.signers[to]) return;
      if (state.session) held.add(state.session.signerId);
      const page=pageOf(state,state.signers[from]);
      const ids=state.order.filter(id=>state.signers[id] && !held.has(id) && pageOf(state,state.signers[id])===page);
      const a=ids.indexOf(from), b=ids.indexOf(to);
      if (a<0 || b<0 || a===b) return;
      const slots=new Set(ids); ids.splice(a,1); ids.splice(b,0,from);
      let i=0; const order=state.order.map(id=>slots.has(id)?ids[i++]:id);
      return Studio.commit('Reorder signatories',[OPS.set(['order'],order)],{require:[{path:['order'],eq:state.order}]});
    },
    everyone: () => { const s = st(); return s ? everyone(s) : []; },
    upNext: () => { const s = st(); return s ? upNext(s) : null; },
    pageOf: s => { const state = st(); return state && s ? pageOf(state, s) : null; },
    sendReason: id => { const state = st(); return state ? sendReason(state, state.signers[id]) : 'Open a project first.'; },
    signHere: id => sendTo(id, STUDIO_DEVICE),
    sendTo: (id, dev) => sendTo(id, dev),
    deviceName: session => { const state = st(); return state ? deviceName(state, session) : ''; },
    stop: id => Studio.stopSigning(id)
  };

  Studio.register('library', {
    mount, update, select, page, visibility, dispose,
    // Public: other modules may hand files to the library (Studio.module('library').importFiles(files, {asPage})).
    importFiles: (files, o) => importFiles([...files], o || {}),
    showTab: id => setTab(id, true),
    pastePeople: text => openPasteDialog({ text })
  });
})(window);
