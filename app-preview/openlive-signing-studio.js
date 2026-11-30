/* SHOWAVE Signing studio core: window.ShowaveSigningStudio.

   The Signing workspace is one core plus independent modules (canvas, library, scenes, inspector, export). The core
   owns the chrome (menubar, toolbar, PGM band, status line), the project lifecycle and its live connection
   (SS.Store), the per-operator current page and selection, every write (commit: on-air lock, offline pause,
   double-submit guard, error toasts) with a conflict-safe design undo, the command registry and shortcut dispatcher,
   the area layout (OpenLiveAreas, so the host Panels button works) and the UI kit every module draws with.
   Modules register with Studio.register(name, {mount, update, select, dispose}) and talk to each other only
   through the core. The contract is STUDIO-API.md (.showave-launcher\signing-workspace). */
(function (global) {
  'use strict';
  if (global.ShowaveSigningStudio) return;
  const doc = global.document;
  const SS = global.ShowaveSigning;
  const Studio = {};
  global.ShowaveSigningStudio = Studio;
  Studio.version = 'signing-studio-1';
  Studio.SS = SS || null;

  if (!SS || !SS.engine) {
    // Without the engine nothing can work. Say so and keep every module's register() harmless.
    const noop = () => () => {};
    Object.assign(Studio, { register: noop, on: noop, command: noop, contribute: noop, failed: true });
    const fail = () => {
      const root = doc.getElementById('signingRoot');
      if (!root) return;
      root.dataset.status = 'failed';
      const m = doc.createElement('div');
      m.className = 'sg-fatal';
      m.textContent = 'SHOWAVE Sign could not load its engine (openlive-signing-engine.js). Reinstall or update SHOWAVE.';
      root.append(m);
    };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', fail, { once: true }); else fail();
    return;
  }

  const U = SS.util, M = SS.model, OPS = SS.ops;
  /* Templates apply to any page, so Sign never calls them certificates. The engine's built-in designs are named by
     their look ("Gilded", "Security", "Modern", "Launch cover"), once here for every menu, confirmation and undo
     label that reads SS.TEMPLATES (canvas, library, inspector, Insert › Page), and the pages they make are named the
     same way instead of "Certificate". The engine file itself is unchanged (the live-ink hotfix owns it). */
  if (SS.TEMPLATES && !SS.TEMPLATES.__named) {
    Object.keys(SS.TEMPLATES).forEach(k => { const t = SS.TEMPLATES[k]; if (t && typeof t.label === 'string') t.label = t.label.replace(/\s+certificate$/i, ''); });
    Object.defineProperty(SS.TEMPLATES, '__named', { value: true });
    if (typeof SS.templatePage === 'function') {
      const templatePage = SS.templatePage;
      SS.templatePage = function (state, kind) {
        const page = templatePage.apply(this, arguments);
        if (page && page.name === 'Certificate' && SS.TEMPLATES[kind]) page.name = SS.TEMPLATES[kind].label;
        return page;
      };
    }
  }
  const KEY = { last: 'showave.signing.last', view: 'showave.signing.view', show: 'showave.signing.show',
    folds: 'showave.signing.folds', colours: 'showave.signing.recentColours' };
  const MODULE_TITLES = { canvas: 'Document', library: 'Library', scenes: 'Scenes', inspector: 'Inspector', export: 'Export', gallery: 'Templates' };
  const REGIONS = {
    library: { title: 'Library', owner: 'library', minWidth: 232 },
    document: { title: 'Document', owner: 'canvas', minWidth: 420, minHeight: 280 },
    scenes: { title: 'Scenes', owner: 'scenes', minHeight: 146 },
    // The Programme shares the right column with the Inspector: the same minimum, so neither slot overflows the column.
    programme: { title: 'Programme', owner: 'scenes', minWidth: 280, minHeight: 120 },
    inspector: { title: 'Inspector', owner: 'inspector', minWidth: 280 }
  };

  /* ================================================================ events */
  const listeners = Object.create(null);
  function on(ev, fn) { (listeners[ev] || (listeners[ev] = [])).push(fn); return () => off(ev, fn); }
  function off(ev, fn) { const l = listeners[ev]; if (!l) return; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
  function emit(ev, a, b, c) {
    (listeners[ev] || []).slice().forEach(fn => { try { fn(a, b, c); } catch (e) { console.error('[Signing] "' + ev + '" listener failed', e); } });
  }

  /* ================================================================ formatting and units */
  const MM_PER_IN = 25.4, MM_PER_PT = 25.4 / 72, CSS_PX_PER_MM = 96 / 25.4;
  function fixed(v, d) { const k = Math.pow(10, d); return (Math.round((+v || 0) * k) / k).toFixed(d); }
  const units = {
    MM_PER_IN, MM_PER_PT, CSS_PX_PER_MM,
    mmToPx: (mm, dpi) => mm / MM_PER_IN * dpi,
    pxToMm: (px, dpi) => px / dpi * MM_PER_IN,
    mmToCss: (mm, zoom) => mm * CSS_PX_PER_MM * (zoom == null ? 1 : zoom),
    cssToMm: (px, zoom) => px / CSS_PX_PER_MM / (zoom == null ? 1 : zoom),
    ptToMm: pt => pt * MM_PER_PT,
    mmToPt: mm => mm / MM_PER_PT,
    // Text layer size (fraction of the page's short side) <-> points, at the page's size (sign-page-sizes-2026-11-22: its
    // own, else the document's; the page the record is seen through, else the current page).
    sizeToPt: (size, state) => { const d = pageDocOf(state); return size * Math.min(d.w, d.h) / MM_PER_PT; },
    ptToSize: (pt, state) => { const d = pageDocOf(state); return pt * MM_PER_PT / Math.min(d.w, d.h); },
    // Normalised page coordinates <-> mm from the page's top-left.
    normToMm: (v, axis, state) => { const d = pageDocOf(state); return v * (axis === 'y' || axis === 'h' ? d.h : d.w); },
    mmToNorm: (mm, axis, state) => { const d = pageDocOf(state); return mm / (axis === 'y' || axis === 'h' ? d.h : d.w); },
    convert(v, from, to, dpi) {
      if (!from || !to || from === to) return v;
      const toMm = { mm: 1, cm: 10, in: MM_PER_IN, pt: MM_PER_PT, px: MM_PER_IN / (dpi || 96) };
      if (!(from in toMm) || !(to in toMm)) return v;
      return v * toMm[from] / toMm[to];
    },
    fmtMm: v => fixed(v, 1),                                   // geometry readouts: one decimal
    fmtMmShort(v) { const r = Math.round((+v || 0) * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); },
    fmtPx: v => String(Math.round(+v || 0)),
    fmtPct: v => Math.round(+v || 0) + ' %',
    dims(w, h, unit, short) { const f = unit === 'px' ? units.fmtPx : short ? units.fmtMmShort : units.fmtMm; return f(w) + ' × ' + f(h) + ' ' + (unit || 'mm'); },
    docPx: (state, dpi) => M.docPixels(state, dpi),
    megapixels: (w, h) => (w * h / 1e6).toFixed(1) + ' MP'
  };
  function pageDocOf(state) { return state.doc && state.doc.of ? state.doc : M.pageDoc(state, pageId) || state.doc; }
  const pad2 = n => String(n).padStart(2, '0');
  function docPreset(d) {
    const p = SS.DOC_PRESETS.find(x => x.id === d.preset);
    if (!p) return null;
    const same = (a, b) => Math.abs(a - b) < 0.6;
    return (same(p.w, d.w) && same(p.h, d.h)) || (same(p.w, d.h) && same(p.h, d.w)) ? p : null;
  }
  function docInfo(state) {
    const d = state.doc, p = docPreset(d), px = M.docPixels(state);
    return {
      label: p ? p.label.replace(/ x /g, ' × ') : 'Custom',
      orientation: d.w > d.h ? 'Landscape' : d.w < d.h ? 'Portrait' : 'Square',
      mm: units.dims(d.w, d.h, 'mm', true), px: px.w + ' × ' + px.h + ' px', pxW: px.w, pxH: px.h, dpi: d.dpi
    };
  }
  function sceneLabel(state, scene) {
    if (!scene) return '';
    return pad2(state.scenes.indexOf(scene) + 1) + ' ' + (scene.name || (SS.SCENE_TYPES[scene.type] || {}).label || 'Scene');
  }

  /* ================================================================ UI kit */
  let uidN = 0;
  const nextId = p => (p || 'sg') + '-' + (++uidN);
  function append(n, children) {
    if (children == null || children === false) return n;
    (Array.isArray(children) ? children : [children]).forEach(c => {
      if (c == null || c === false) return;
      n.append(typeof c === 'string' || typeof c === 'number' ? String(c) : c);
    });
    return n;
  }
  /* el(tag, className, attrs, children, ownerDocument). attrs: text, on {event: fn}, dataset, style (object),
     anything else becomes an attribute (true = present, false/null = absent). */
  function el(tag, cls, attrs, children, d) {
    const n = (d || doc).createElement(tag);
    if (cls) n.className = cls;
    if (attrs) Object.keys(attrs).forEach(k => {
      const v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'on') Object.keys(v).forEach(e => n.addEventListener(e, v[e]));
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    return append(n, children);
  }
  function icon(name, d) {
    const I = global.OpenLiveControlIcons;
    if (I && I.has(name)) { const s = I.create(name, d || doc); s.classList.add('sg-icon'); return s; }
    const s = (d || doc).createElement('span');
    s.className = 'sg-icon sg-icon-missing';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  function caret(d) { const c = icon('down', d); c.classList.add('sg-caret'); return c; }
  function docOf(node) { return (node && node.ownerDocument) || doc; }
  function winOf(node) { return docOf(node).defaultView || global; }

  /* A disabled control states its reason in its tooltip (DESIGN §15.9). */
  function setDisabled(node, reason) {
    const off = !!reason;
    if ('disabled' in node) node.disabled = off; else node.setAttribute('aria-disabled', String(off));
    node.classList.toggle('is-disabled', off);
    if (off && typeof reason === 'string') { if (!node.dataset.sgTitle) node.dataset.sgTitle = node.title || ''; node.title = reason; }
    else if (!off && node.dataset.sgTitle != null) { node.title = node.dataset.sgTitle; delete node.dataset.sgTitle; }
    return node;
  }
  /* setSoftDisabled(button, reason | false): an unavailable command button that stays focusable (aria-disabled), so a
     keyboard or screen-reader user can find it and hear why (aria-description; the tooltip shows it on hover). Its
     clicks (mouse, Enter, Space) are swallowed while unavailable. Used for toolbars, TAKE and the programme tools,
     where a natively disabled button simply vanished from the keyboard (DESIGN §19). */
  function setSoftDisabled(node, reason) {
    const off = !!reason;
    if (node.disabled) node.disabled = false;
    node.setAttribute('aria-disabled', String(off));
    node.classList.toggle('is-disabled', off);
    if (!node.__sgSoft) {
      node.__sgSoft = true;
      node.addEventListener('click', e => { if (node.getAttribute('aria-disabled') === 'true') { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    }
    if (off && typeof reason === 'string') {
      if (node.dataset.sgTitle == null) node.dataset.sgTitle = node.title || '';
      node.title = reason; node.setAttribute('aria-description', reason);
    } else {
      if (node.dataset.sgTitle != null) { node.title = node.dataset.sgTitle; delete node.dataset.sgTitle; }
      node.removeAttribute('aria-description');
    }
    return node;
  }
  const isOff = node => !!node && (node.disabled || node.getAttribute('aria-disabled') === 'true');
  function withKbd(title, kbd) { return kbd ? title + ' (' + kbd + ')' : title; }

  /* button({label, icon, title, kbd, primary, danger, sq, toolbar, pressed, caret, disabled, onClick, className, ariaLabel}) */
  function button(o) {
    o = o || {};
    const cls = ['btn', o.sq ? 'sq' : '', o.primary ? 'on' : '', o.danger ? 'danger' : '', o.toolbar ? 'sg-tb' : '', o.small ? 'sg-small' : '', o.className || ''].filter(Boolean).join(' ');
    const b = el('button', cls, { type: 'button', title: o.title ? withKbd(o.title, o.kbd) : (o.sq && o.label ? withKbd(o.label, o.kbd) : null),
      'aria-label': o.ariaLabel || (o.sq ? o.label || o.title : null), 'aria-pressed': o.pressed == null ? null : String(!!o.pressed) }, null, o.doc);
    if (o.icon) b.append(icon(o.icon, o.doc));
    if (o.label && !o.sq) b.append(el('span', 'sg-btn-label', { text: o.label }, null, o.doc));
    if (o.caret) b.append(caret(o.doc));
    if (o.onClick) b.addEventListener('click', e => { if (!isOff(b)) o.onClick(e); });
    // Toolbar buttons stay focusable while unavailable, with the reason (setSoftDisabled).
    const dis = o.toolbar || o.soft ? setSoftDisabled : setDisabled;
    if (o.disabled) dis(b, o.disabled);
    b.setDisabled = r => dis(b, r);
    b.setPressed = v => b.setAttribute('aria-pressed', String(!!v));
    b.setLabel = t => { const s = b.querySelector('.sg-btn-label'); if (s) s.textContent = t; };
    return b;
  }

  /* ---- menus (.dropdown > .dd-item, float paint) ---- */
  const menuChains = new WeakMap();  // document -> [menu elements]
  function chain(d) { let c = menuChains.get(d); if (!c) { c = []; menuChains.set(d, c); } return c; }
  function closeMenus(d, level) {
    d = d || doc;
    const c = chain(d);
    while (c.length > (level || 0)) { const m = c.pop(); if (m._onClose) m._onClose(); m.remove(); }
    if (!level) d.querySelectorAll('.menu-top.open').forEach(t => { t.classList.remove('open'); t.setAttribute('aria-expanded', 'false'); });
  }
  function resolveItem(it) {
    if (!it || it.sep || it.header) return it;
    const out = Object.assign({}, it);
    if (typeof it.label === 'function') out.label = it.label();
    if (it.cmd) {
      const st = commandState(it.cmd, it.arg);
      if (!st.available || !st.enabled) out.disabled = st.reason || true;
      if (it.check && st.checked != null) out.checked = st.checked;
      if (!out.label && st.label) out.label = st.label;
      out.run = () => run(it.cmd, it.arg);
    }
    if (typeof it.checked === 'function') out.checked = it.checked();
    if (typeof it.disabled === 'function') out.disabled = it.disabled();
    if (typeof it.sub === 'function') out.sub = it.sub();
    return out;
  }
  /* menu(anchor | {x, y, doc}, items, {level, align, onClose, className}) -> {el, close}
     items: {label, icon, kbd, checked, disabled (true | reason), detail, run(), sub: items | () => items, cmd, arg, check}
     | {sep: true} | {header: 'Text'} */
  function menu(anchor, items, o) {
    o = o || {};
    const d = anchor.nodeType ? docOf(anchor) : (anchor.doc || doc), w = d.defaultView || global;
    const level = o.level || 0;
    // A second click on the same anchor closes its menu.
    if (!level && anchor.nodeType && chain(d)[0] && chain(d)[0]._anchor === anchor && o.toggle !== false) { closeMenus(d); return { el: null, close() {} }; }
    // Where focus returns when the menu runs an item or closes: its anchor, or what had focus before a context menu.
    // Running an item used to remove the focused row first, so focus (and every dialog's opener) fell to <body>.
    const prevFocus = d.activeElement && d.activeElement !== d.body ? d.activeElement : null;
    closeMenus(d, level);
    const returnTo = level > 0 ? (chain(d)[0] && chain(d)[0]._returnTo) || null : anchor.nodeType ? anchor : (o.returnFocus || prevFocus);
    const m = el('div', 'dropdown sg-menu sg-root' + (o.className ? ' ' + o.className : ''), { role: 'menu' }, null, d);
    const rows = [];
    (items || []).map(resolveItem).forEach(it => {
      if (!it) return;
      if (it.sep) { if (m.lastChild && !m.lastChild.classList.contains('dd-sep')) m.append(el('div', 'dd-sep', { role: 'separator' }, null, d)); return; }
      if (it.header) { m.append(el('div', 'sg-menu-header', { text: it.header }, null, d)); return; }
      const dis = !!it.disabled, why = dis && typeof it.disabled === 'string' ? it.disabled : '';
      // An unavailable item stays in the arrow order (aria-disabled) and says why: the description for screen readers,
      // and in place of its shortcut while it has keyboard focus (.sg-mi-why).
      const row = el('div', 'dd-item' + (dis ? ' disabled' : '') + (it.sub ? ' has-sub' : ''), {
        role: it.checked != null ? 'menuitemcheckbox' : 'menuitem', tabindex: '-1', 'aria-disabled': dis ? 'true' : null,
        'aria-checked': it.checked != null ? String(!!it.checked) : null, 'aria-description': why || null,
        title: why || it.title || null, 'aria-haspopup': it.sub ? 'menu' : null }, null, d);
      const chk = el('span', 'chk', null, null, d);
      if (it.checked) chk.append(icon('check', d));
      else if (it.icon) chk.append(icon(it.icon, d));
      row.append(chk, el('span', 'sg-mi-label', { text: it.label || '' }, null, d));
      if (it.detail) row.append(el('span', 'sg-mi-detail', { text: it.detail }, null, d));
      if (it.kbd) row.append(el('span', 'kbd', { text: it.kbd }, null, d));
      if (why) row.append(el('span', 'sg-mi-why', { text: why, 'aria-hidden': 'true' }, null, d));
      if (it.sub) row.append(el('span', 'arrow', null, icon('right', d), d));
      const openSub = () => {
        const r = row.getBoundingClientRect();
        const sub = menu({ x: r.right - 2, y: r.top - 4, doc: d, from: r }, it.sub, { level: level + 1 });
        return sub;
      };
      if (it.sub) row.addEventListener('mouseenter', () => { if (!dis) openSub(); });
      else row.addEventListener('mouseenter', () => closeMenus(d, level + 1));
      row.addEventListener('click', e => {
        e.stopPropagation();
        if (dis) return;
        if (it.sub) { openSub(); return; }
        const back = (chain(d)[0] && chain(d)[0]._returnTo) || returnTo;
        closeMenus(d);
        // Focus goes back to the anchor before the item runs, so a dialog it opens returns focus there on close.
        if (back && back !== d.body && back.isConnected && back.focus && !isEditable(back)) try { back.focus({ preventScroll: true }); } catch (err) { /* gone */ }
        if (it.run) try { it.run(); } catch (err) { console.error(err); toast(err.message || String(err), { kind: 'error' }); }
      });
      row.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); }
        else if (e.key === 'ArrowRight' && it.sub && !dis) { e.preventDefault(); const s = openSub(); const f = s.el.querySelector('.dd-item:not(.disabled)'); if (f) f.focus(); }
      });
      rows.push(row);
      m.append(row);
    });
    if (m.lastChild && m.lastChild.classList && m.lastChild.classList.contains('dd-sep')) m.lastChild.remove();
    m.addEventListener('keydown', e => {
      const live = rows;                                  // unavailable rows too: they are found and explain themselves
      const i = live.indexOf(d.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = live.length; if (!n) return;
        live[i < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n].focus();
      } else if (e.key === 'Escape' || (e.key === 'ArrowLeft' && level > 0)) {
        e.preventDefault(); e.stopPropagation();
        if (level > 0) { closeMenus(d, level); const parent = chain(d)[level - 1]; const f = parent && parent.querySelector('.dd-item.has-sub'); if (f) f.focus(); }
        else { closeMenus(d); if (anchor.focus) anchor.focus({ preventScroll: true }); }
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && level === 0 && o.onSideKey) { e.preventDefault(); o.onSideKey(e.key === 'ArrowLeft' ? -1 : 1); }
      else if (e.key === 'Tab') {
        e.preventDefault();
        const back = (chain(d)[0] && chain(d)[0]._returnTo) || returnTo;
        closeMenus(d);
        if (back && back !== d.body && back.isConnected && back.focus) try { back.focus({ preventScroll: true }); } catch (err) { /* gone */ }
      }
    });
    m.style.visibility = 'hidden';
    d.body.append(m);
    const r = m.getBoundingClientRect(), vw = w.innerWidth, vh = w.innerHeight;
    let x, y;
    if (anchor.nodeType) {
      const a = anchor.getBoundingClientRect();
      x = o.align === 'right' ? a.right - r.width : a.left;
      y = a.bottom + (o.gap == null ? 2 : o.gap);
      if (y + r.height > vh - 4 && a.top - r.height - 2 > 4) y = a.top - r.height - 2;
    } else {
      x = anchor.x; y = anchor.y;
      if (anchor.from && x + r.width > vw - 4) x = anchor.from.left - r.width + 2;
    }
    m.style.left = Math.round(Math.max(4, Math.min(x, vw - r.width - 4))) + 'px';
    m.style.top = Math.round(Math.max(4, Math.min(y, vh - r.height - 4))) + 'px';
    m.style.visibility = '';
    m._onClose = o.onClose || null;
    m._anchor = anchor.nodeType ? anchor : null;
    m._returnTo = returnTo || null;
    chain(d).push(m);
    if (o.focus !== false && (o.focusFirst || level > 0)) { const f = rows.find(x2 => !x2.classList.contains('disabled')); if (f) f.focus(); }
    return { el: m, close: () => closeMenus(d, level) };
  }
  function installMenuDismiss(d) {
    if (d.__sgMenuDismiss) return;
    d.__sgMenuDismiss = true;
    d.addEventListener('mousedown', e => {
      if (!chain(d).length) return;
      if (e.target.closest && (e.target.closest('.sg-menu') || e.target.closest('.menu-top') || e.target.closest('[data-sg-menu-anchor]'))) return;
      closeMenus(d);
    }, true);
    // A menu opened with the mouse does not hold focus, so its own key handler never sees Esc or the arrows. Route
    // them here: Esc closes the open menus, Up/Down move into the innermost one.
    d.addEventListener('keydown', e => {
      const c = chain(d);
      if (!c.length || e.defaultPrevented) return;
      const top = c[c.length - 1];
      if (top.contains(d.activeElement)) return;
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        const anchor = c[0]._anchor;
        closeMenus(d);
        if (anchor && anchor.focus && anchor.isConnected) anchor.focus({ preventScroll: true });
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const live = [...top.querySelectorAll('.dd-item:not(.disabled)')];
        if (!live.length) return;
        e.preventDefault(); e.stopPropagation();
        (e.key === 'ArrowDown' ? live[0] : live[live.length - 1]).focus();
      }
    }, true);
    (d.defaultView || global).addEventListener('blur', () => closeMenus(d));
  }

  /* ---- popover (float paint, 6 px from its anchor, flips to stay inside) ---- */
  const popovers = new WeakMap();
  function popover(anchor, content, o) {
    o = o || {};
    const d = docOf(anchor), w = d.defaultView || global;
    const prev = popovers.get(d); if (prev && !o.stack) prev.close();
    // is-docked: SHOWAVE's window theme (openlive-window-theme.css) repaints every [role="dialog"] that is not docked
    // with !important fills, which turned palette chips into dark squares and flattened every button in a popover.
    // A popover is anchored to its control, so it keeps the kit's own paint.
    const p = el('div', 'sg-pop sg-root is-docked' + (o.className ? ' ' + o.className : ''), { role: o.role || 'dialog', 'aria-label': o.label || null }, content, d);
    if (o.width) p.style.width = o.width + 'px';
    d.body.append(p);
    function place() {
      const a = anchor.getBoundingClientRect(), r = p.getBoundingClientRect(), vw = w.innerWidth, vh = w.innerHeight;
      let x = o.align === 'right' ? a.right - r.width : o.align === 'center' ? a.left + (a.width - r.width) / 2 : a.left;
      let y = a.bottom + 6;
      if (y + r.height > vh - 8 && a.top - 6 - r.height > 8) y = a.top - 6 - r.height;
      p.style.left = Math.round(Math.max(8, Math.min(x, vw - r.width - 8))) + 'px';
      p.style.top = Math.round(Math.max(8, Math.min(y, vh - r.height - 8))) + 'px';
    }
    place();
    let closed = false;
    function close() {
      if (closed) return; closed = true;
      // Focus inside the popover (a chosen swatch) goes back to its anchor instead of falling to <body>.
      const inside = p.contains(d.activeElement);
      d.removeEventListener('mousedown', outside, true); d.removeEventListener('keydown', esc, true);
      p.remove(); if (popovers.get(d) === api) popovers.delete(d);
      if ((inside || d.activeElement === d.body) && anchor.isConnected && anchor.focus) try { anchor.focus({ preventScroll: true }); } catch (e) { /* gone */ }
      if (o.onClose) o.onClose();
    }
    function outside(e) { if (!p.contains(e.target) && !anchor.contains(e.target) && !(e.target.closest && e.target.closest('.sg-menu'))) close(); }
    function esc(e) { if (e.key === 'Escape' && !chain(d).length) { e.preventDefault(); e.stopPropagation(); close(); if (anchor.focus) anchor.focus({ preventScroll: true }); } }
    d.addEventListener('mousedown', outside, true); d.addEventListener('keydown', esc, true);
    // A dialog popover keeps Tab inside itself (it wraps), and closes when focus moves elsewhere.
    if ((o.role || 'dialog') === 'dialog') {
      p.addEventListener('keydown', e => {
        if (e.key !== 'Tab') return;
        const f = [...p.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(n => n.tabIndex >= 0 && !n.disabled && n.offsetParent !== null);
        if (!f.length) return;
        const i = f.indexOf(d.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      });
      p.addEventListener('focusout', e => {
        const to = e.relatedTarget;
        if (!to || p.contains(to) || anchor.contains(to) || (to.closest && to.closest('.sg-menu,.sg-overlay'))) return;
        close();
      });
    }
    const api = { el: p, close, place };
    popovers.set(d, api);
    if (o.focus !== false) { const f = p.querySelector('input,button,select,textarea,[tabindex="0"]'); if (f) f.focus({ preventScroll: true }); }
    return api;
  }

  /* ---- toasts (bottom-centre, 8 px above the status line, at most three) ---- */
  function toastHost(d) {
    let h = d.querySelector('.sg-toasts');
    if (!h) { h = el('div', 'sg-toasts sg-root', { role: 'region', 'aria-label': 'Notifications' }, null, d); d.body.append(h); }
    return h;
  }
  /* toast(text, {kind: info|warn|error, action: {label, run}, timeout ms, doc}) -> {close}
     Spoken through the workspace's persistent live region (announce; errors assertive): a live region inserted with
     its text already in place is not reliably read. The timer pauses while the pointer or keyboard focus is on the
     toast. While a dialog is open the toast is shown inside the dialog instead (its action stays reachable from the
     dialog's Tab cycle). */
  function toast(text, o) {
    o = o || {};
    const d = o.doc || doc, kind = o.kind || 'info';
    if (!o.silent) announce(String(text), kind === 'error');
    const dlg = kind !== 'info' && openDialogs.length && openDialogs[openDialogs.length - 1];
    if (dlg && dlg.el.ownerDocument === d && dlg.el.isConnected) return dialogNote(dlg, String(text), kind, o.action, d);
    const host = toastHost(d);
    const t = el('div', 'sg-toast is-' + kind, null, null, d);
    t.append(el('span', 'sg-toast-mark', { text: kind === 'info' ? 'i' : '!', 'aria-hidden': 'true' }, null, d), el('span', 'sg-toast-text', { text: String(text) }, null, d));
    let timer = 0, closed = false;
    const close = () => { if (closed) return; closed = true; clearTimeout(timer); t.classList.add('is-leaving'); setTimeout(() => t.remove(), 140); };
    if (o.action) t.append(button({ label: o.action.label, small: true, doc: d, onClick: () => { close(); try { o.action.run(); } catch (e) { console.error(e); } } }));
    const ms = o.timeout || (o.action ? 8000 : kind === 'error' ? 6000 : 4000);
    const arm = () => { clearTimeout(timer); timer = setTimeout(close, ms); };
    t.addEventListener('mouseenter', () => clearTimeout(timer));
    t.addEventListener('mouseleave', () => { if (!t.contains(d.activeElement)) arm(); });
    t.addEventListener('focusin', () => clearTimeout(timer));
    t.addEventListener('focusout', e => { if (!t.contains(e.relatedTarget) && !t.matches(':hover')) arm(); });
    host.append(t);
    while (host.children.length > 3) host.firstElementChild.remove();
    arm();
    return { close, el: t };
  }
  /* A notice inside an open dialog, above its buttons (one at a time; it leaves with the dialog or its action). */
  function dialogNote(dlg, text, kind, action, d) {
    const old = dlg.el.querySelector(':scope .sg-dlg-notice');
    if (old) old.remove();
    const n = el('div', 'sg-note sg-dlg-notice' + (kind === 'info' ? '' : ' is-warn'), null, [el('span', 'sg-dlg-notice-text', { text }, null, d)], d);
    const close = () => n.remove();
    if (action) n.append(button({ label: action.label, small: true, doc: d, onClick: () => { close(); try { action.run(); } catch (e) { console.error(e); } } }));
    dlg.body.append(n);
    // If the dialog closes right after (the notice was not seen), it becomes an ordinary toast.
    dlg._notice = { el: n, text, kind, action, at: Date.now() };
    return { close, el: n };
  }

  /* ---- dialogs (.overlay.show > .dialog > .fw-title / .fw-body / .btnrow) ---- */
  const openDialogs = [];
  /* dialog({title, body, width, buttons: [{label, value, primary, danger, default, run(dlg) -> false keeps open}],
             hint, className, cancelValue, onClose, doc}) -> {el, body, foot, close(value), result: Promise, button(label)} */
  /* Where a closing dialog or popover puts focus: the opener while it is still usable, else o.returnFocus, else the
     landing target (data-sg-focus) of the area the opener was in, else the element focused last in the workspace. */
  const focusable = n => !!n && n.nodeType === 1 && n.isConnected && typeof n.focus === 'function' && !n.disabled && n.offsetParent !== null && !n.closest('[hidden],[inert]');
  function restoreFocus(d, opener, alt) {
    let t = focusable(opener) ? opener : focusable(alt) ? alt : null;
    if (!t && opener && opener.isConnected && opener.closest) {
      const area = opener.closest('.sg-host,.sg-region');
      t = area ? [...area.querySelectorAll('[data-sg-focus]')].find(focusable) || null : null;
    }
    if (!t && focusable(lastFocused.get(d))) t = lastFocused.get(d);
    if (t) try { t.focus({ preventScroll: true }); } catch (e) { /* gone */ }
    return t;
  }
  const lastFocused = new WeakMap();           // document -> the last element focused in the workspace (not a portal)
  function trackFocus(d) {
    if (d.__sgFocusTrack) return;
    d.__sgFocusTrack = true;
    d.addEventListener('focusin', e => {
      const t = e.target;
      if (t && t.nodeType === 1 && t !== d.body && !(t.closest && t.closest('.sg-menu,.sg-overlay,.sg-pop,.sg-toasts'))) lastFocused.set(d, t);
    }, true);
  }
  function dialog(o) {
    const d = o.doc || doc, opener = d.activeElement && d.activeElement !== d.body ? d.activeElement : (lastFocused.get(d) || null);
    const overlay = el('div', 'overlay show sg-overlay sg-root', null, null, d);
    const box = el('div', 'dialog sg-dialog' + (o.className ? ' ' + o.className : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title }, null, d);
    if (o.width) box.style.width = typeof o.width === 'number' ? o.width + 'px' : o.width;
    const x = el('button', 'x', { type: 'button', 'data-close': '', 'aria-label': 'Close', title: 'Close (Esc)' }, icon('close', d), d);
    const head = el('div', 'fw-title', null, [el('span', 'sg-dlg-title', { text: o.title }, null, d), x], d);
    const body = el('div', 'fw-body sg-dlg-body', null, o.body, d);
    const foot = el('div', 'btnrow sg-dlg-foot', null, null, d);
    if (o.hint) foot.append(el('span', 'sg-dlg-hint', { text: o.hint }, null, d));
    let resolve; const result = new Promise(r => { resolve = r; });
    const btns = [];
    let defaultBtn = null;
    (o.buttons || []).forEach(spec => {
      const b = button({ label: spec.label, primary: spec.primary, danger: spec.danger, doc: d, className: 'sg-dlg-btn' });
      b.addEventListener('click', () => {
        if (b.disabled) return;
        if (spec.run) { const keep = spec.run(api); if (keep === false) return; }
        close(spec.value);
      });
      if (spec.default) defaultBtn = b;
      btns.push(b); foot.append(b);
    });
    box.append(head, body);
    if (btns.length || o.hint) box.append(foot);
    overlay.append(box);
    let closed = false;
    function close(value) {
      if (closed) return; closed = true;
      const i = openDialogs.indexOf(api); if (i >= 0) openDialogs.splice(i, 1);
      overlay.remove();
      // Never leave focus on <body> or on a control that hid while the dialog was open (an Inspector Unlock).
      if (openDialogs.length) {
        // A dialog over another: back to its opener there, else into the dialog underneath.
        const under = openDialogs[openDialogs.length - 1];
        const t = focusable(opener) && under.el.contains(opener) ? opener : [...under.el.querySelectorAll('button,input,select,textarea,[tabindex]:not([tabindex="-1"])')].find(focusable);
        if (t) try { t.focus({ preventScroll: true }); } catch (e) { /* gone */ }
      } else restoreFocus(d, opener, o.returnFocus);
      const nt = api._notice;
      if (nt && nt.el.isConnected && Date.now() - nt.at < 600) toast(nt.text, { kind: nt.kind, action: nt.action, doc: d, silent: true });
      if (o.onClose) try { o.onClose(value); } catch (e) { console.error(e); }
      resolve(value === undefined ? (o.cancelValue === undefined ? null : o.cancelValue) : value);
    }
    x.addEventListener('click', () => close(o.cancelValue === undefined ? null : o.cancelValue));
    overlay.addEventListener('keydown', e => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape' && !chain(d).length) { e.preventDefault(); close(o.cancelValue === undefined ? null : o.cancelValue); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.altKey && defaultBtn && !defaultBtn.disabled) {
        const t = e.target;
        if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'SELECT' || t.isContentEditable || (t.closest && t.closest('.sg-seg,.sg-unit'))) return;
        e.preventDefault(); defaultBtn.click();
      } else if (e.key === 'Tab') {
        const f = [...box.querySelectorAll('button,input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(n => !n.disabled && n.offsetParent !== null);
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && d.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && d.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    d.body.append(overlay);
    const api = { el: box, overlay, body, foot, close, result, buttons: btns, button: label => btns.find(b => b.textContent === label) };
    openDialogs.push(api);
    const focusTarget = o.focus || defaultBtn && o.focusDefault !== false && defaultBtn ||
      box.querySelector('[autofocus]') || box.querySelector('.fw-body input,.fw-body textarea,.fw-body select') || btns[btns.length - 1] || x;
    setTimeout(() => { if (!closed && focusTarget && focusTarget.focus) focusTarget.focus({ preventScroll: true }); }, 0);
    return api;
  }
  /* confirm({title, body, ok, cancel, danger}) -> Promise<bool>. With danger the safe action keeps focus and Enter. */
  function confirmDialog(o) {
    const body = typeof o.body === 'string' ? el('p', 'sg-dlg-text', { text: o.body }) : o.body;
    return dialog({ title: o.title, width: o.width || 420, body, className: 'sg-confirm', cancelValue: false, buttons: [
      { label: o.cancel || 'Cancel', value: false, default: !!o.danger },
      { label: o.ok || 'OK', value: true, primary: !o.danger, danger: !!o.danger, default: !o.danger }
    ] }).result.then(v => v === true);
  }
  /* prompt({title, label, value, ok, placeholder, validate(v) -> true | reason}) -> Promise<string | null> */
  function promptDialog(o) {
    const input = el('input', 'sg-input', { type: 'text', value: o.value || '', placeholder: o.placeholder || '', spellcheck: 'false', 'aria-label': o.label || o.title });
    const err = el('div', 'sg-note is-warn', { hidden: true });
    const body = el('div', 'sg-form', null, [o.text ? el('p', 'sg-dlg-text', { text: o.text }) : null, row(o.label || 'Name', input), err]);
    const dlg = dialog({ title: o.title, width: o.width || 420, body, buttons: [
      { label: 'Cancel', value: null },
      { label: o.ok || 'OK', primary: true, default: true, run: api => {
        const v = input.value.trim(), ok = o.validate ? o.validate(v) : true;
        if (ok !== true) { err.hidden = false; err.textContent = ok || 'Check this value.'; input.focus(); return false; }
        api.close(v); return false;
      } }
    ], focus: input });
    setTimeout(() => input.select(), 0);
    return dlg.result;
  }
  /* form({title, fields: [{name, label, type: text|textarea|number|select|toggle|colour, value, options, unit, min, max,
     step, placeholder, hint}], ok, width, text}) -> Promise<{name: value} | null> */
  function formDialog(o) {
    const values = {}, controls = [];
    (o.fields || []).forEach(f => { values[f.name] = f.value; });
    const set = name => v => { values[name] = v; };
    const body = el('div', 'sg-form');
    if (o.text) body.append(el('p', 'sg-dlg-text', { text: o.text }));
    (o.fields || []).forEach(f => {
      let c;
      if (f.type === 'number') c = number({ value: f.value, unit: f.unit, min: f.min, max: f.max, step: f.step, decimals: f.decimals, onInput: set(f.name), onCommit: set(f.name) });
      else if (f.type === 'select') c = selectField({ options: f.options, value: f.value, onChange: set(f.name) });
      else if (f.type === 'toggle') c = toggle({ checked: f.value, onChange: set(f.name), label: f.text });
      else if (f.type === 'colour') c = colour({ value: f.value, onChange: set(f.name) });
      else c = text({ value: f.value, placeholder: f.placeholder, multiline: f.type === 'textarea', rows: f.rows, onInput: set(f.name), onCommit: set(f.name) });
      controls.push(c);
      body.append(row(f.label, c, { hint: f.hint }));
    });
    return dialog({ title: o.title, width: o.width || 460, body, buttons: [
      { label: 'Cancel', value: null },
      { label: o.ok || 'OK', primary: true, default: true, run: api => {
        controls.forEach(c => { const i = c.querySelector && c.querySelector('input,textarea'); if (i && c.commitNow) c.commitNow(); });
        api.close(Object.assign({}, values)); return false;
      } }
    ] }).result;
  }

  /* ---- form controls (each returns an element with setValue / getValue / setDisabled) ---- */
  function text(o) {
    o = o || {};
    const n = el(o.multiline ? 'textarea' : 'input', 'sg-input' + (o.multiline ? ' sg-textarea' : ''), {
      type: o.multiline ? null : 'text', rows: o.multiline ? (o.rows || 3) : null, placeholder: o.placeholder || null,
      maxlength: o.maxLength || null, spellcheck: o.spellcheck ? 'true' : 'false', 'aria-label': o.ariaLabel || null, title: o.title || null });
    let value = o.value == null ? '' : String(o.value);
    // typed: the operator has edited the text since it last matched the record. Until then a focused field follows the
    // record, so its blur never commits stale text over a newer value from another control or screen.
    let typed = false;
    n.value = value;
    if (o.mixed) n.placeholder = 'Mixed';
    const commit = () => { const was = typed; typed = false; if (was && n.value !== value) { value = n.value; if (o.onCommit) o.onCommit(value); } };
    n.addEventListener('input', () => { typed = true; if (o.onInput) o.onInput(n.value); });
    n.addEventListener('blur', commit);
    n.addEventListener('keydown', e => {
      // Enter commits and still bubbles, so a dialog's default button or the New project form can act on it.
      if (e.key === 'Enter' && !o.multiline) commit();
      else if (e.key === 'Escape' && n.value !== value) { e.preventDefault(); e.stopPropagation(); n.value = value; typed = false; }
    });
    n.setValue = v => {
      value = v == null ? '' : String(v);
      if (typed && docOf(n).activeElement === n) return;
      typed = false;
      if (n.value !== value) {
        const focused = docOf(n).activeElement === n, a = n.selectionStart, b = n.selectionEnd;
        n.value = value;
        if (focused) try { n.setSelectionRange(Math.min(a, value.length), Math.min(b, value.length)); } catch (e) { /* not a text input */ }
      }
    };
    n.getValue = () => n.value;
    n.setDisabled = r => setDisabled(n, r);
    n.commitNow = () => { typed = typed || n.value !== value; commit(); };
    if (o.disabled) setDisabled(n, o.disabled);
    return n;
  }
  /* number({value, unit (mm|px|pt|%|s|': 1'), min, max, step, decimals, dpi, onInput, onCommit, mixed, disabled, ariaLabel})
     Arrows step 1 (Shift 10, Alt 0.1) x step; Enter or blur commits, Esc reverts; typed in/pt/px/mm/cm convert. */
  function number(o) {
    o = o || {};
    const wrap = el('span', 'sg-unit' + (o.className ? ' ' + o.className : ''));
    // Without an ariaLabel the unit names the field only until ui.row gives it the row's label (data-sg-auto-label).
    const input = el('input', 'sg-unit-input', { type: 'text', inputmode: 'decimal', spellcheck: 'false', autocomplete: 'off', 'aria-label': o.ariaLabel || o.unit || 'Value',
      'data-sg-auto-label': o.ariaLabel ? null : '' });
    wrap.append(input);
    if (o.unit) wrap.append(el('span', 'sg-unit-cell', { text: o.unit, 'aria-hidden': 'true' }));
    if (o.width) input.style.width = o.width + 'px';
    let value = o.value == null || isNaN(o.value) ? null : +o.value, mixed = !!o.mixed;
    // typed: see text(). A focused field follows the record until the operator types into it.
    let typed = false, scrubFrom = null;
    const dec = () => o.decimals != null ? o.decimals : o.unit === 'mm' ? 1 : o.unit === 's' ? 1 : 0;
    const fmt = v => v == null || isNaN(v) ? '' : fixed(v, dec());
    const show = () => { typed = false; input.value = mixed ? '' : fmt(value); input.placeholder = mixed ? 'Mixed' : (value == null ? '—' : ''); };
    input.addEventListener('input', () => { typed = true; });
    const clampV = v => { if (o.min != null) v = Math.max(o.min, v); if (o.max != null) v = Math.min(o.max, v); return +fixed(v, Math.max(dec(), 2)); };
    function parse(s) {
      const m = String(s).trim().replace(',', '.').match(/^(-?\d*\.?\d+)\s*(mm|cm|in|pt|px|%|s)?$/i);
      if (!m) return null;
      const u = (m[2] || '').toLowerCase();
      return units.convert(parseFloat(m[1]), u && u !== o.unit ? u : null, o.unit, o.dpi);
    }
    function commit(v, live) {
      v = clampV(v);
      const changed = v !== value || mixed;
      value = v; mixed = false;
      if (!live) show(); else input.value = fmt(value);
      if (changed) { if (o.onInput) o.onInput(value); if (!live && o.onCommit) o.onCommit(value); }
    }
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); const v = parse(input.value); if (v == null) show(); else commit(v); input.select(); }
      else if (e.key === 'Escape') { if (input.value !== fmt(value)) { e.preventDefault(); e.stopPropagation(); } show(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = (o.step || 1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1), base = parse(input.value);
        commit((base == null ? (value || 0) : base) + (e.key === 'ArrowUp' ? step : -step));
        input.select();
      }
    });
    input.addEventListener('blur', () => {
      if (!typed) { show(); return; }
      const v = parse(input.value); if (v == null) show(); else if (v !== value || mixed) commit(v); else show();
    });
    input.addEventListener('focus', () => setTimeout(() => { if (docOf(input).activeElement === input) input.select(); }, 0));
    wrap.setValue = (v, isMixed) => {
      value = v == null || isNaN(v) ? null : +v; mixed = !!isMixed;
      const focused = docOf(input).activeElement === input;
      if (focused && typed) return;
      const before = input.value;
      show();
      if (focused && input.value !== before) input.select();
    };
    wrap.getValue = () => value;
    wrap.setDisabled = r => { setDisabled(input, r); wrap.classList.toggle('is-disabled', !!r); };
    wrap.commitNow = () => { const v = parse(input.value); if (v != null && v !== value) commit(v); };
    // Label scrubbing (row label drag): dx in CSS px. Live steps update the field (onInput); the release commits once.
    wrap.scrub = { step: o.step || 1,
      start: () => { scrubFrom = mixed ? NaN : value; return value || 0; },
      apply: (v, done) => {
        if (!done) { commit(v, true); return; }
        v = clampV(v);
        const changed = v !== scrubFrom;
        value = v; mixed = false; scrubFrom = null; show();
        if (changed && o.onCommit) o.onCommit(value);
      } };
    wrap.input = input;
    show();
    if (o.disabled) wrap.setDisabled(o.disabled);
    return wrap;
  }
  function selectField(o) {
    o = o || {};
    const s = el('select', 'sg-select', { 'aria-label': o.ariaLabel || null, title: o.title || null });
    const fill = opts => {
      s.replaceChildren();
      (opts || []).forEach(op => {
        const v = Array.isArray(op) ? op[0] : op.value, l = Array.isArray(op) ? op[1] : op.label;
        const n = el('option', '', { value: v, text: l, disabled: !Array.isArray(op) && op.disabled ? true : null });
        s.append(n);
      });
    };
    fill(o.options);
    if (o.value != null) s.value = o.value;
    s.addEventListener('change', () => { if (o.onChange) o.onChange(s.value); });
    s.setValue = v => { s.value = v; };
    s.getValue = () => s.value;
    s.setOptions = (opts, v) => { fill(opts); if (v != null) s.value = v; };
    s.setDisabled = r => setDisabled(s, r);
    if (o.disabled) setDisabled(s, o.disabled);
    return s;
  }
  function toggle(o) {
    o = o || {};
    const input = el('input', '', { type: 'checkbox', 'aria-label': o.ariaLabel || o.label || null });
    input.checked = !!o.checked;
    const lab = el('label', 'sg-switch', { title: o.title || null }, [input, o.label ? el('span', '', { text: o.label }) : null]);
    input.addEventListener('change', () => { if (o.onChange) o.onChange(input.checked); });
    lab.setValue = v => { input.checked = !!v; };
    lab.getValue = () => input.checked;
    lab.setDisabled = r => { setDisabled(input, r); lab.classList.toggle('is-disabled', !!r); if (r && typeof r === 'string') lab.title = r; };
    lab.input = input;
    if (o.disabled) lab.setDisabled(o.disabled);
    return lab;
  }
  function range(o) {
    o = o || {};
    const input = el('input', '', { type: 'range', min: o.min == null ? 0 : o.min, max: o.max == null ? 100 : o.max, step: o.step || 1, 'aria-label': o.ariaLabel || null });
    input.value = o.value == null ? 0 : o.value;
    const out = el('output', 'sg-range-value');
    const fmt = o.format || (v => String(v));
    const show = () => { out.textContent = fmt(+input.value); };
    input.addEventListener('input', () => { show(); if (o.onInput) o.onInput(+input.value); });
    input.addEventListener('change', () => { if (o.onChange) o.onChange(+input.value); });
    const wrap = el('span', 'sg-range', null, [input, out]);
    wrap.setValue = v => { input.value = v; show(); };
    wrap.getValue = () => +input.value;
    wrap.setDisabled = r => { setDisabled(input, r); wrap.classList.toggle('is-disabled', !!r); };
    show();
    return wrap;
  }
  /* seg({options: [{value, label, icon, title, disabled}], value, onChange, ariaLabel, className}): joined buttons. */
  function seg(o) {
    o = o || {};
    const g = el('div', 'sg-seg' + (o.className ? ' ' + o.className : ''), { role: 'radiogroup', 'aria-label': o.ariaLabel || null }, null, o.doc);
    let value = o.value;
    const btns = (o.options || []).map(op => {
      const b = el('button', 'sg-seg-btn', { type: 'button', role: 'radio', 'data-value': String(op.value), title: op.title || null, 'aria-label': op.icon && !op.label ? op.title : null }, null, o.doc);
      if (op.icon) b.append(icon(op.icon, o.doc));
      if (op.label) b.append(el('span', '', { text: op.label }, null, o.doc));
      if (op.disabled) setDisabled(b, op.disabled);
      b.addEventListener('click', () => choose(op.value, true));
      g.append(b);
      return b;
    });
    function paint() {
      btns.forEach((b, i) => {
        const on2 = String(o.options[i].value) === String(value);
        b.setAttribute('aria-checked', String(on2));
        b.tabIndex = on2 || (value == null && i === 0) ? 0 : -1;
      });
    }
    function choose(v, user) {
      if (String(v) === String(value)) return;
      value = v; paint();
      if (user && o.onChange) o.onChange(v);
    }
    g.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const live = btns.filter(b => !b.disabled);
      let i = live.findIndex(b => b.getAttribute('aria-checked') === 'true');
      i = (i + (e.key === 'ArrowRight' ? 1 : live.length - 1)) % live.length;
      live[i].focus(); live[i].click();
    });
    g.setValue = v => { value = v; paint(); };
    g.getValue = () => value;
    g.setDisabled = r => { btns.forEach(b => setDisabled(b, r)); g.classList.toggle('is-disabled', !!r); };
    g.setOptionDisabled = (v, r) => { const b = btns.find(x => x.dataset.value === String(v)); if (b) setDisabled(b, r); };
    paint();
    if (o.disabled) g.setDisabled(o.disabled);
    return g;
  }
  function recentColours() { return U.store.get(KEY.colours, []); }
  function rememberColour(c) { const l = recentColours().filter(x => x !== c); l.unshift(c); U.store.set(KEY.colours, l.slice(0, 10)); }
  function normHex(v) {
    let s = String(v || '').trim();
    if (/^#?[0-9a-f]{3}$/i.test(s)) { s = s.replace('#', ''); s = '#' + s[0] + s[0] + s[1] + s[1] + s[2] + s[2]; }
    if (/^#?[0-9a-f]{6}$/i.test(s)) return ('#' + s.replace('#', '')).toUpperCase();
    return global.CSS && CSS.supports && CSS.supports('color', s) ? s : null;
  }
  /* colour({value, onChange(colour), palette: [hex], title}): 20 px swatch + 72 px hex field + palette popover. */
  function colour(o) {
    o = o || {};
    let value = o.value || '#FFFFFF';
    const sw = el('button', 'sg-swatch', { type: 'button', title: o.title || 'Choose a colour', 'aria-label': o.ariaLabel || 'Choose a colour', 'aria-haspopup': 'dialog' });
    const chip = el('span', 'sg-swatch-chip');
    sw.append(chip);
    const hex = el('input', 'sg-input sg-hex', { type: 'text', spellcheck: 'false', 'aria-label': (o.ariaLabel || 'Colour') + ' value' });
    const wrap = el('span', 'sg-colour', null, [sw, hex]);
    const paint = () => { chip.style.background = value; hex.value = value; };
    const set = (v, user) => { const n = normHex(v); if (!n) { paint(); return; } const changed = n !== value; value = n; paint(); if (user && changed) { rememberColour(n); if (o.onChange) o.onChange(n); } };
    hex.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); set(hex.value, true); } else if (e.key === 'Escape' && hex.value !== value) { e.preventDefault(); e.stopPropagation(); paint(); } });
    hex.addEventListener('blur', () => set(hex.value, true));
    sw.addEventListener('click', () => {
      // Each swatch is named (ink names, then hex) and the current one is pressed, not marked by colour alone.
      const names = {};
      (SS.INKS || []).forEach(i => { names[String(i.color).toUpperCase()] = i.label; });
      const group = (title, list) => !list.length ? null : el('div', 'sg-pal-group', { role: 'group', 'aria-label': title }, [el('div', 'sg-pal-title', { text: title, 'aria-hidden': 'true' }),
        el('div', 'sg-pal-row', null, list.map(c => {
          const hexU = String(c).toUpperCase(), on2 = hexU === String(value).toUpperCase(), name = names[hexU] ? names[hexU] + ', ' + hexU : hexU;
          return el('button', 'sg-pal-chip' + (on2 ? ' is-selected' : ''), {
            type: 'button', title: name, 'aria-label': name, 'aria-pressed': String(on2), style: { background: c }, on: { click: () => { set(c, true); pop.close(); } } });
        }))]);
      const pal = (typeof o.palette === 'function' ? o.palette() : o.palette) || [];
      const native = el('input', 'sg-native-colour', { type: 'color', tabindex: '-1', 'aria-hidden': 'true' });
      if (/^#[0-9A-F]{6}$/i.test(value)) native.value = value;
      native.addEventListener('input', () => set(native.value, true));
      const body = [group('Page', pal), group('Ink', SS.INKS.map(i => i.color)), group('Recent', recentColours()),
        el('div', 'sg-pal-foot', null, [button({ label: 'Custom…', small: true, onClick: () => native.click() }), native])];
      const pop = popover(sw, body, { width: 232, className: 'sg-palette', label: 'Colour' });
    });
    wrap.setValue = v => { value = v || value; if (docOf(hex).activeElement !== hex) paint(); };
    wrap.getValue = () => value;
    wrap.setDisabled = r => { setDisabled(sw, r); setDisabled(hex, r); wrap.classList.toggle('is-disabled', !!r); };
    paint();
    if (o.disabled) wrap.setDisabled(o.disabled);
    return wrap;
  }
  /* linked(a, b, {locked, onToggle(locked), title}): two sg-unit fields with an aspect-lock link between them. */
  function linked(a, b, o) {
    o = o || {};
    const t = el('button', 'sg-link', { type: 'button', 'aria-pressed': String(!!o.locked), title: o.title || 'Keep proportions', 'aria-label': o.title || 'Keep proportions' }, icon('link'));
    t.addEventListener('click', () => { const v = t.getAttribute('aria-pressed') !== 'true'; t.setAttribute('aria-pressed', String(v)); if (o.onToggle) o.onToggle(v); });
    const wrap = el('span', 'sg-linked', null, [a, t, b]);
    wrap.isLocked = () => t.getAttribute('aria-pressed') === 'true';
    wrap.setLocked = v => t.setAttribute('aria-pressed', String(!!v));
    wrap.setDisabled = r => { [a, b].forEach(x => x.setDisabled && x.setDisabled(r)); setDisabled(t, r); };
    return wrap;
  }
  /* row(label, control, {hint, title, stack}): 104 px right-aligned label + value. Dragging the label of an sg-unit scrubs. */
  function row(label, control, o) {
    o = o || {};
    const r = el('div', 'sg-row' + (o.stack ? ' is-stack' : '') + (o.className ? ' ' + o.className : ''));
    const l = el('label', 'sg-row-label', { text: label, title: o.title || label });
    const v = el('div', 'sg-row-value', null, control);
    r.append(l, v);
    const unit = control && control.classList && control.classList.contains('sg-unit') ? control : null;
    const focusable = control && (control.matches && control.matches('input,select,textarea') ? control : control.querySelector && control.querySelector('input,select,textarea'));
    if (focusable && label && (!focusable.getAttribute('aria-label') || focusable.hasAttribute('data-sg-auto-label'))) {
      focusable.setAttribute('aria-label', label); focusable.removeAttribute('data-sg-auto-label');
    }
    if (focusable) l.addEventListener('click', () => focusable.focus());
    if (unit && unit.scrub) {
      l.classList.add('is-scrub');
      l.addEventListener('pointerdown', e => {
        if (e.button !== 0 || unit.classList.contains('is-disabled')) return;
        e.preventDefault();
        const x0 = e.clientX, v0 = unit.scrub.start();
        let last = v0, moved = false;
        l.setPointerCapture(e.pointerId);
        const move = ev => {
          const dx = ev.clientX - x0;
          if (!moved && Math.abs(dx) < 3) return;
          moved = true;
          const k = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
          last = v0 + Math.round(dx / 2) * unit.scrub.step * k;
          unit.scrub.apply(last, false);
        };
        const up = () => { l.removeEventListener('pointermove', move); l.removeEventListener('pointerup', up); l.removeEventListener('pointercancel', up); if (moved) unit.scrub.apply(last, true); else if (focusable) focusable.focus(); };
        l.addEventListener('pointermove', move); l.addEventListener('pointerup', up); l.addEventListener('pointercancel', up);
      });
    }
    if (o.hint) { const wrap = el('div', 'sg-row-group', null, [r, el('div', 'sg-row-hint', { text: o.hint })]); wrap.label = l; return wrap; }
    r.label = l;
    return r;
  }
  /* sect({title, key, folded, count, plate, actions: [nodes], body: [nodes], onToggle}) -> {el, head, body, ...} */
  function sect(o) {
    o = o || {};
    const folds = U.store.get(KEY.folds, {});
    const startFolded = o.key && o.key in folds ? !!folds[o.key] : !!o.folded;
    const s = el('section', 'sect sg-sect' + (startFolded ? ' folded' : ''), { dataset: o.key ? { sgSect: o.key } : null });
    const tg = el('button', 'sg-sect-toggle', { type: 'button', 'aria-expanded': String(!startFolded) }, [icon('down'), el('span', 'sg-sect-title', { text: o.title || '' })]);
    const meta = el('span', 'sg-sect-meta');
    const acts = el('span', 'sg-sect-actions', null, o.actions || null);
    const h = el('h3', '', null, [tg, meta, acts]);
    const body = el('div', 'sect-body sg-sect-body', null, o.body || null);
    s.append(h, body);
    const api = {
      el: s, head: h, body,
      isFolded: () => s.classList.contains('folded'),
      setFolded(v, user) {
        s.classList.toggle('folded', !!v); tg.setAttribute('aria-expanded', String(!v));
        if (o.key && user) { const f = U.store.get(KEY.folds, {}); f[o.key] = !!v; U.store.set(KEY.folds, f); }
        if (o.onToggle) o.onToggle(!v);
      },
      setTitle: t => { tg.querySelector('.sg-sect-title').textContent = t; },
      setCount: t => { meta.replaceChildren(t == null || t === '' ? '' : el('span', 'sg-sect-count', { text: String(t) })); },
      setPlate: node => { meta.replaceChildren(node || ''); },
      setActions: nodes => { acts.replaceChildren(); append(acts, nodes); },
      reveal(flashIt) { api.setFolded(false); s.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); if (flashIt) flash(h); }
    };
    tg.addEventListener('click', () => api.setFolded(!api.isFolded(), true));
    if (o.count != null) api.setCount(o.count);
    if (o.plate) api.setPlate(o.plate);
    s.sect = api;
    return api;
  }
  function plate(kind, textValue) { return el('span', 'sg-plate is-' + kind, { text: textValue || { pgm: 'PGM', pvw: 'PVW', rehearsal: 'REHEARSAL', onair: 'ON AIR' }[kind] || '' }); }
  /* glyph(status: waiting | signing | signed | unplaced) */
  function glyph(status, label) {
    const g = el('span', 'sg-glyph is-' + status, { role: 'img', 'aria-label': label || { waiting: 'Waiting', signing: 'Signing now', signed: 'Signed', unplaced: 'Not placed' }[status] || status });
    if (status === 'signed') g.append(icon('check'));
    return g;
  }
  function progress(frac, o) {
    o = o || {};
    const fill = el('span', 'sg-progress-fill');
    const p = el('span', 'sg-progress', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': o.label || 'Progress' }, fill);
    p.setValue = f => { const v = Math.max(0, Math.min(1, +f || 0)); fill.style.width = (v * 100).toFixed(2) + '%'; p.setAttribute('aria-valuenow', String(Math.round(v * 100))); };
    p.setValue(frac);
    return p;
  }
  function note(textValue, kind) { return el('div', 'sg-note is-' + (kind || 'info'), null, textValue); }
  /* empty({mark: icon name or short text, title, body, actions: [nodes], small}) */
  function empty(o) {
    const mark = o.mark && global.OpenLiveControlIcons && OpenLiveControlIcons.has(o.mark) ? icon(o.mark) : o.mark || '';
    return el('div', 'sg-empty', null, [
      el('span', 'sg-empty-mark', { 'aria-hidden': 'true' }, mark),
      o.title ? el('strong', '', { text: o.title }) : null,
      o.body ? el('span', 'sg-empty-body', { text: o.body }) : null,
      o.actions && o.actions.length ? el('div', 'sg-empty-actions', null, o.actions) : null,
      o.small ? el('small', '', { text: o.small }) : null
    ]);
  }
  function kbd(keys) { return el('span', 'sg-kbds', null, String(keys).split(/\+(?!$)/).map(k => el('kbd', 'sg-kbd', { text: k }))); }
  function chip(label, o) {
    o = o || {};
    const c = el('button', 'win-chip sg-chip' + (o.on ? ' on' : ''), { type: 'button', title: o.title || null, 'aria-pressed': String(!!o.on) }, [el('span', '', { text: label }), o.count != null ? el('span', 'sg-chip-count', { text: String(o.count) }) : null]);
    if (o.onClick) c.addEventListener('click', () => o.onClick(c));
    c.setOn = v => { c.classList.toggle('on', !!v); c.setAttribute('aria-pressed', String(!!v)); };
    c.setCount = n => { const s = c.querySelector('.sg-chip-count'); if (s) s.textContent = String(n); };
    return c;
  }
  /* tabs({tabs: [{id, label}], value, onChange, ariaLabel}): Encode tab row (32 px, 25 px tabs). */
  function tabs(o) {
    const row2 = el('div', 'win-tabs sg-tabs', { role: 'tablist', 'aria-label': o.ariaLabel || null });
    let value = o.value;
    const btns = o.tabs.map(t => {
      const b = el('button', 'win-tab', { type: 'button', role: 'tab', 'data-tab': t.id, text: t.label });
      b.addEventListener('click', () => choose(t.id, true));
      row2.append(b);
      return b;
    });
    // The active tab is the area's F6 landing target (data-sg-focus, see cycleArea).
    function paint() { btns.forEach(b => { const a = b.dataset.tab === value; b.classList.toggle('active', a); b.setAttribute('aria-selected', String(a)); b.tabIndex = a ? 0 : -1; b.toggleAttribute('data-sg-focus', a); }); }
    function choose(id, user) { if (id === value) return; value = id; paint(); if (o.onChange) o.onChange(id, !!user); }
    row2.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      let i = btns.findIndex(b => b.dataset.tab === value);
      i = e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length;
      btns[i].focus(); choose(btns[i].dataset.tab, true);
    });
    row2.setValue = id => choose(id, false);
    row2.getValue = () => value;
    paint();
    return row2;
  }
  function toolRow(children) { return el('div', 'browser-tools sg-toolrow', null, children); }
  function search(o) {
    o = o || {};
    const i = el('input', 'sg-search', { type: 'search', placeholder: o.placeholder || 'Search', spellcheck: 'false', 'aria-label': o.ariaLabel || o.placeholder || 'Search' });
    let t = 0;
    i.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => o.onInput && o.onInput(i.value), o.debounce == null ? 120 : o.debounce); });
    i.addEventListener('keydown', e => { if (e.key === 'Escape' && i.value) { e.preventDefault(); e.stopPropagation(); i.value = ''; if (o.onInput) o.onInput(''); } });
    return i;
  }
  function reducedMotion() { try { return global.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function flash(node) { if (!node) return; node.classList.remove('sg-flash'); void node.offsetWidth; node.classList.add('sg-flash'); setTimeout(() => node.classList.remove('sg-flash'), 700); }
  function shake(node) { if (!node) return; const c = reducedMotion() ? 'sg-refuse-flash' : 'sg-shake'; node.classList.remove(c); void node.offsetWidth; node.classList.add(c); setTimeout(() => node.classList.remove(c), 260); }
  function copyText(value, what) {
    const done = () => toast((what || 'Copied') + '.', { kind: 'info' });
    const fallback = () => { const t = el('textarea', '', { style: { position: 'fixed', left: '-9999px' } }); t.value = value; doc.body.append(t); t.select(); try { doc.execCommand('copy'); done(); } catch (e) { toast('Copy is not available here. Select the text and copy it.', { kind: 'warn' }); } t.remove(); };
    if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).then(done, fallback); else fallback();
  }

  /* ---- drag and drop ---- */
  // Studio.drag holds the in-app item being dragged (dataTransfer data is unreadable during dragover).
  const DRAG_MIME = 'application/x-showave-signing';
  /* dragSource(node, {type, data() -> object, label}): makes node draggable with an in-app payload {type, ...data}. */
  function dragSource(node, o) {
    node.draggable = true;
    node.addEventListener('dragstart', e => {
      const payload = Object.assign({ type: o.type }, typeof o.data === 'function' ? o.data() : o.data || {});
      Studio.drag = payload;
      try { e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload)); e.dataTransfer.setData('text/plain', o.label || payload.name || payload.type); } catch (err) { /* ignore */ }
      e.dataTransfer.effectAllowed = o.effect || 'copyMove';
      node.classList.add('is-dragging');
      emit('drag', payload);
    });
    node.addEventListener('dragend', () => { node.classList.remove('is-dragging'); Studio.drag = null; emit('drag', null); });
  }
  /* dropZone(node, {accept(info) -> true | reason | false, label | label(info), onDrop(info, event), effect})
     info = {files: File[] | null, hasFiles, item: Studio.drag | null}. Lights .win-drop.over plus a centred label;
     a refusal shows the not-allowed cursor and its reason. Returns a disposer. */
  function dropZone(node, o) {
    let depth = 0, label = null;
    const info = e => {
      const dt = e.dataTransfer, types = dt ? [...dt.types] : [];
      return { hasFiles: types.includes('Files'), files: e.type === 'drop' && dt && dt.files && dt.files.length ? [...dt.files] : null, item: Studio.drag || (e.type === 'drop' && types.includes(DRAG_MIME) ? safeJSON(dt.getData(DRAG_MIME)) : null) };
    };
    const verdict = i => { if (!i.hasFiles && !i.item) return false; return o.accept ? o.accept(i) : true; };
    const show = (v, i) => {
      node.classList.add('win-drop', 'over', 'sg-drop');
      node.classList.toggle('is-refused', v !== true);
      const textValue = v === true ? (typeof o.label === 'function' ? o.label(i) : o.label) : (typeof v === 'string' ? v : '');
      if (!label) { label = el('div', 'sg-drop-label', null, null, docOf(node)); node.append(label); }
      label.textContent = textValue || '';
      label.hidden = !textValue;
    };
    const clear = () => { depth = 0; node.classList.remove('over', 'sg-drop', 'is-refused', 'win-drop'); if (label) { label.remove(); label = null; } };
    const enter = e => { const i = info(e), v = verdict(i); if (v === false) return; depth++; e.preventDefault(); show(v, i); };
    const over = e => { const i = info(e), v = verdict(i); if (v === false) return; e.preventDefault(); e.dataTransfer.dropEffect = v === true ? (o.effect || 'copy') : 'none'; };
    const leave = e => { if (!node.classList.contains('sg-drop')) return; depth--; if (depth <= 0 || !node.contains(e.relatedTarget)) clear(); };
    const drop = e => {
      const i = info(e), v = verdict(i);
      clear();
      if (v === false) return;
      e.preventDefault(); e.stopPropagation();
      if (v !== true) { if (typeof v === 'string') toast(v, { kind: 'warn' }); return; }
      o.onDrop(i, e);
    };
    node.addEventListener('dragenter', enter); node.addEventListener('dragover', over);
    node.addEventListener('dragleave', leave); node.addEventListener('drop', drop);
    return () => { clear(); node.removeEventListener('dragenter', enter); node.removeEventListener('dragover', over); node.removeEventListener('dragleave', leave); node.removeEventListener('drop', drop); };
  }
  function safeJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }

  const ui = Studio.ui = {
    el, icon, caret, button, menu, closeMenus, popover, toast, dialog, confirm: confirmDialog, prompt: promptDialog, form: formDialog,
    text, number, select: selectField, toggle, range, seg, colour, linked, row, sect, plate, glyph, progress, note, empty, kbd, chip,
    tabs, toolRow, search, flash, shake, copy: copyText, setDisabled, setSoftDisabled, isOff, dragSource, dropZone, units, reducedMotion,
    docInfo, sceneLabel, withKbd
  };
  Studio.units = units;

  /* ================================================================ preferences (per operator, never in the record) */
  const VIEW_DEFAULTS = { rulers: true, guides: true, snap: true, snapPage: true, snapGuides: true, snapObjects: true, snapSpacing: true,
    margin: true, fieldNumbers: true, shape: 'rect' };
  const view = Object.assign({}, VIEW_DEFAULTS, U.store.get(KEY.view, {}), { zoom: null });
  function setView(patch) {
    const changed = Object.keys(patch).filter(k => view[k] !== patch[k]);
    if (!changed.length) return;
    Object.assign(view, patch);
    const keep = Object.assign({}, view); delete keep.zoom;
    U.store.set(KEY.view, keep);
    emit('view', view, changed);
    refreshToolbar();
  }
  const SHOW_DEFAULTS = { autoAdvance: true, lockLive: true, lockRehearsal: false };
  const showPrefs = Object.assign({}, SHOW_DEFAULTS, U.store.get(KEY.show, {}));
  const prefs = {
    get(k) {
      if (k === 'lockOnAir') return channel === 'rehearsal' ? showPrefs.lockRehearsal : showPrefs.lockLive;
      return showPrefs[k];
    },
    set(k, v) {
      if (k === 'lockOnAir') showPrefs[channel === 'rehearsal' ? 'lockRehearsal' : 'lockLive'] = !!v; else showPrefs[k] = v;
      U.store.set(KEY.show, showPrefs);
      emit('prefs', k, v);
      updateOnAir();
    }
  };
  Studio.prefs = prefs;

  /* ================================================================ project, channel, store */
  let root = null, mainEl = null, hosts = {}, covers = {}, regionEls = {};
  let store = null, project = null, channel = 'live', projectsCache = [], booted = false;
  let firstState = true, pageId = null, selection = emptySel();
  let tool = 'select', active = global.__showaveWorkspaceActive !== false;
  let pointer = null, syncBusy = 0, lastStatus = null;
  const storeSubs = [];

  function emptySel() { return { kind: null, id: null, pageId: null, ids: [] }; }
  function state() { return store && store.state || null; }
  function pageKey() { return 'showave.signing.page.' + (store ? store.project + '.' + store.channel : ''); }

  function listProjects(o) {
    return SS.getJSON('projects', o && o.archived ? { archived: 1 } : null).then(m => {
      const list = (m.projects || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (!(o && o.archived)) { projectsCache = list; emit('projects', list); }
      return list;
    });
  }


  // A kiosk opened by URL has no opener. Send the final Sign Programme canvas
  // on demand over a same-origin channel scoped to the open signing record.
  let kioskProgramme = null;
  function serveKioskProgramme(id, ch) {
    if (!global.BroadcastChannel) return;
    const bus = new BroadcastChannel('showave-sign-programme-v2:' + id + ':' + ch);
    kioskProgramme = bus;
    const source = SS.util.uid('pgm');
    bus.onmessage = async ({data}) => {
      if (data?.type !== 'request' || !store?.state) return;
      const reply = {type:'programme', request:data.request, source};
      let bitmap;
      try {
        const host = SS.ownStudio?.host() || global.parent.OpenLiveWorkspaceHost;
        const bridge = host?.getFrame('broadcast')?.contentWindow?.OpenLiveSignBridge;
        const programme = bridge?.programme();
        const expected = store.state.settings.scene;
        if (!programme?.ok || !programme.settled || programme.key !== id + '|' + ch + '|' + expected) return;
        reply.scene = expected;
        const frame = bridge.frameInfo();
        if (frame?.canvas && frame.width && frame.height) {
          reply.stamp = frame.stamp;
          if (source !== data.source || data.stamp !== frame.stamp || frame.stamp == null) {
            bitmap = await createImageBitmap(frame.canvas);
            reply.bitmap = bitmap;
          }
        } else reply.offline = true;
      } catch (_) { reply.offline = true; }
      try { if (kioskProgramme === bus) bus.postMessage(reply); }
      finally { bitmap?.close(); }
    };
  }

  /* ================================================================ the scene a signatory signs on
     (sign-live-scene-2026-11-28). The user, 2026-11-28, at the signing window opened from the Library: "all scenes
     should also appear in this window in real time, not using the saved scene". The window drew the signatory's page
     from the record (a template's own words, "Jonathan Patterson ... sales performance") while the scene they had
     designed in Sign's Studio (their own picture and the signatory's piece) had none of it.

     A signatory whose piece is in a designed scene signs on that scene as Sign's Studio has it at this moment:
     Broadcast's own paint of the scene through the bridge (paintPreview, ST.renderSceneMonitor), with every picture,
     word and place the operator gave it, written back to the record or not yet. Their place is where their piece holds
     the signature (OpenLiveSigningSource.pieceField, the guest screen's own arithmetic) in the piece as Broadcast places
     it now (bridge.layers: picture, transform, fit, crop, flips). Which scene:
       - the scene on Programme when it holds their piece;
       - none (their page) when what is on Programme shows their page: a Signing scene of it, or a designed scene with a
         Sign page, programme or live-signature layer of it (onAirPage);
       - else the first designed scene with their own piece, then the first with the piece for whoever is signing;
       - else a designed scene on Programme without them: shown whole behind their area (their signature goes on the
         page); else none.
     Only scenes Broadcast has built count (bridge.layers answers): a scene it cannot paint never hides the page. While
     Sign's Studio is still starting, or a designed scene is not built yet, the answer is undefined: "not known yet".
     The record and the signing are unchanged: the ink is kept in the signatory's own field, as before.

     SS.signScene = {find(signerId, state) -> {id, name, field: {x, y, w, h} in parts of the 16:9 frame or null,
                     ink: {color, dark} or null} | null | undefined, draw(ctx, rect, id, dpr) -> bool}: the signing
     pads of this window (openlive-signing-pad.js). The guest screen asks the same over
     'showave-sign-scene-v1:<project>:<channel>' (serveKioskScene); nothing answers while the answer is not known. */
  const SCENE_BUS = 'showave-sign-scene-v1:';
  function signBridge() {
    try {
      const host = SS.ownStudio?.host() || global.parent.OpenLiveWorkspaceHost;
      const win = host?.getFrame('broadcast')?.contentWindow, bridge = win?.OpenLiveSignBridge;
      if (!bridge || bridge.version !== 1) return null;
      const s = bridge.status();
      return { bridge, win, ready: !!(s && s.ok && s.ready), failed: !!(s && s.failed) };
    } catch (_) { return null; }
  }
  const sceneKey = id => store.project + '|' + store.channel + '|' + id;
  // Where a piece holds the signature in the frame (parts of it): the piece's picture as Broadcast places it (Fit and
  // Stretch); for Fill and Off, its own shape fitted in its box (Broadcast's picture there is the part left after the
  // clip, not the whole piece).
  function pieceSpot(SG, row, aspect) {
    const f = SG.pieceField(row.sign.shape, aspect);
    let p = row.fit === 'cover' || row.fit === 'off' ? null : row.picture;
    if (!(p && p.w > 0 && p.h > 0)) {
      const t = row.transform || { x: 0, y: 0, w: 1, h: 1 }, bw = (+t.w || 1) * 16, bh = (+t.h || 1) * 9, fit = row.fit || 'contain';
      const ph = fit === 'stretch' ? bh : fit === 'cover' ? Math.max(bh, bw / f.aspect) : Math.min(bh, bw / f.aspect), pw = fit === 'stretch' ? bw : ph * f.aspect;
      p = { x: ((+t.x || 0) * 16 + (bw - pw) / 2) / 16, y: ((+t.y || 0) * 9 + (bh - ph) / 2) / 9, w: pw / 16, h: ph / 9 };
    }
    const c = row.crop && row.crop.w > 0 && row.crop.h > 0 ? row.crop : { x: 0, y: 0, w: 1, h: 1 };
    const w = f.w / c.w, h = f.h / c.h;
    let x = (f.x - c.x) / c.w, y = (f.y - c.y) / c.h;
    if (row.flipX) x = 1 - x - w;
    if (row.flipY) y = 1 - y - h;
    return { x: p.x + x * p.w, y: p.y + y * p.h, w: w * p.w, h: h * p.h };
  }
  // The SHOWAVE Sign layers of a designed scene as Broadcast has it now; null when Broadcast has not built it.
  function sceneRows(sc, link) {
    let got = null;
    try { got = link.bridge.layers(sceneKey(sc.id)); } catch (_) { got = null; }
    return got && got.ok && Array.isArray(got.layers) ? got.layers.filter(l => l && l.type === 'signing' && l.sign) : null;
  }
  function chooseSignScene(signerId, st, s) {
    const scenes = st.scenes.filter(sc => sc && sc.id), designed = scenes.filter(sc => sc.type === 'composed');
    if (!designed.length || !s.marker) return null;                    // nothing designed: the page
    const link = signBridge();
    if (link && link.failed) return null;                               // Sign's Studio failed: the page
    if (!link || !link.ready) return undefined;                         // starting: not known yet
    const SG = link.win && link.win.OpenLiveSigningSource;
    if (!SG || typeof SG.pieceField !== 'function') return undefined;
    const live = scenes.find(sc => sc.id === (st.settings && st.settings.scene)) || null;
    const ses = st.session, aspect = (s.signature && s.signature.aspect) || s.marker.aspect || 3;
    const anyOk = !ses || ses.signerId === signerId;     // the piece for whoever is signing: theirs while they sign (or are next)
    // A scene Broadcast has not built is waited for only when its saved makeup holds their piece (an empty starter
    // scene that is never built must not hold everyone up).
    const table = (st.settings && st.settings.compose && st.settings.compose.sources) || {};
    const savedHolds = sc => {
      const bind = (sc.compose && sc.compose.bind) || [], slots = (sc.compose && sc.compose.scene && sc.compose.scene.slots) || [];
      return bind.some((k, i) => {
        const src = k && table[k], c = src && src.type === 'signing' && src.config;
        return !!(c && c.layer === 'signatory' && !(slots[i] && slots[i].hidden) && (c.signer === signerId || (c.signer === 'session' && anyOk)));
      });
    };
    let unbuilt = false, liveBuilt = false;
    const spot = sc => {
      const rows = sceneRows(sc, link);
      if (!rows) { if (savedHolds(sc)) unbuilt = true; return null; }
      if (sc === live) liveBuilt = true;
      let own = null, any = null;
      for (const row of rows) {
        const c = row.sign;
        if (row.hidden || c.layer !== 'signatory' || (c.project && c.project !== '@self' && c.project !== store.project)) continue;
        if (c.signer === signerId) own = own || row;
        else if (c.signer === 'session' && anyOk) any = any || row;
      }
      const row = own || any;
      if (!row) return null;
      let field = null;
      try { field = pieceSpot(SG, row, aspect); } catch (_) { field = null; }
      // The piece's ink rule (openlive-signing-source.js drawSignatory): its own colour, else by its tone.
      const ink = { color: /^#[0-9a-f]{6}$/i.test(row.sign.inkColor || '') ? row.sign.inkColor : '', dark: row.sign.tone === 'dark' };
      return field && field.w > 0 && field.h > 0 ? { own: !!own, field, ink } : null;
    };
    const made = (sc, hit) => ({ id: sc.id, name: String(sc.name || 'Scene'), field: hit ? hit.field : null, ink: hit ? hit.ink : null });
    if (live && live.type === 'composed') {
      const hit = spot(live);
      if (hit) return made(live, hit);
      if (unbuilt) return undefined;
    }
    if (live && onAirPage(st) === s.marker.page) return null;          // Programme shows their page: they sign on it
    let other = null;
    for (const sc of designed) {
      if (sc === live) continue;
      const hit = spot(sc);
      if (hit && hit.own) return made(sc, hit);
      if (hit && !other) other = made(sc, hit);
    }
    if (other) return other;
    if (unbuilt) return undefined;
    return live && live.type === 'composed' && liveBuilt ? made(live, null) : null;
  }
  let signSceneMemo = null;
  function signSceneFind(signerId, st) {
    st = st || state();
    const s = st && st.signers && st.signers[signerId];
    if (!s || !store || !Array.isArray(st.scenes)) return null;
    const key = [signerId, (st.settings && st.settings.scene) || '', st.session ? st.session.signerId : '', s.marker ? s.marker.page : '',
      st.scenes.map(x => x ? x.id + ':' + x.type + ':' + ((x.compose && x.compose.rev) || '') : '').join(',')].join('|');
    const now = Date.now(), memo = signSceneMemo;
    if (memo && memo.key === key && now - memo.at < 400) return memo.value;
    let value = null;
    try { value = chooseSignScene(signerId, st, s); } catch (_) { value = null; }
    signSceneMemo = { key, at: now, value };
    return value;
  }
  function signScenePaint(canvas, id) {
    const link = signBridge();
    if (!link || !link.ready || !store || !canvas) return false;
    try { return link.bridge.paintPreview(canvas, sceneKey(id)) === true; } catch (_) { return false; }
  }
  let signScenePicture = null;
  function signSceneDraw(ctx, r, id, dpr) {
    if (!ctx || !r || !(r.w > 0 && r.h > 0)) return false;
    const w = Math.max(16, Math.min(1920, Math.round(r.w * (dpr || 1)))), h = Math.max(9, Math.round(w * 9 / 16));
    const c = signScenePicture || (signScenePicture = doc.createElement('canvas'));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else c.getContext('2d').clearRect(0, 0, w, h);
    if (!signScenePaint(c, id)) return false;
    ctx.drawImage(c, r.x, r.y, r.w, r.h);
    return true;
  }
  SS.signScene = Object.freeze({ find: signSceneFind, draw: signSceneDraw, version: 1 });
  // The guest screen on this computer asks which scene and where, and, while its pad is open, for the picture. Silent
  // while the answer is not known; a picture only when it changed (or every 3 s), so an unchanged scene costs a glance.
  let kioskScene = null;
  function serveKioskScene(id, ch) {
    if (!global.BroadcastChannel) return;
    const bus = new BroadcastChannel(SCENE_BUS + id + ':' + ch);
    kioskScene = bus;
    let pic = null, tiny = null;
    const sentTo = new Map();      // guest screen -> {key, print, at}: what it last got
    bus.onmessage = async ({ data }) => {
      if (data?.type !== 'scene-request' || typeof data.signer !== 'string' || !store?.state || kioskScene !== bus) return;
      let found = null;
      try { found = signSceneFind(data.signer, store.state); } catch (_) { found = null; }
      if (found === undefined) return;
      const reply = { type: 'scene', request: data.request, signer: data.signer, info: found ? { id: found.id, name: found.name, field: found.field, ink: found.ink } : null };
      let bitmap = null;
      try {
        if (found && data.picture === true) {
          pic = pic || doc.createElement('canvas');
          if (pic.width !== 1280 || pic.height !== 720) { pic.width = 1280; pic.height = 720; } else pic.getContext('2d').clearRect(0, 0, 1280, 720);
          if (!signScenePaint(pic, found.id)) reply.noPicture = true;
          else {
            tiny = tiny || doc.createElement('canvas');
            if (tiny.width !== 48) { tiny.width = 48; tiny.height = 27; }
            const g = tiny.getContext('2d', { willReadFrequently: true });
            g.clearRect(0, 0, 48, 27); g.drawImage(pic, 0, 0, 48, 27);
            const d = g.getImageData(0, 0, 48, 27).data;
            let print = 2166136261;
            for (let i = 0; i < d.length; i++) { print ^= d[i]; print = Math.imul(print, 16777619) >>> 0; }
            const who = String(data.from || '') + '|' + data.signer + '|' + found.id, last = sentTo.get(String(data.from || '')), now = Date.now();
            if (last && last.key === who && last.print === print && now - last.at < 3000) reply.same = true;
            else { bitmap = await createImageBitmap(pic); sentTo.set(String(data.from || ''), { key: who, print, at: now }); }
          }
        }
      } catch (_) { bitmap = null; reply.noPicture = true; }
      if (kioskScene !== bus) { bitmap?.close(); return; }
      try { if (bitmap) reply.bitmap = bitmap; bus.postMessage(reply); }
      catch (_) { delete reply.bitmap; reply.noPicture = true; sentTo.delete(String(data.from || '')); try { bus.postMessage(reply); } catch (e) { /* closed */ } }
      finally { bitmap?.close(); }
    };
  }

  function openProject(id, o) {
    o = o || {};
    const ch = o.channel === 'rehearsal' ? 'rehearsal' : o.channel === 'live' ? 'live' : channel;
    if (store && store.project === id && store.channel === ch) return;
    closeStore();
    channel = ch;
    project = Object.assign({ id }, projectsCache.find(p => p.id === id) || {});
    firstState = true;
    selection = emptySel();
    resetUndo();
    unlockedPage = null;
    store = new SS.Store({ project: id, channel: ch, role: 'studio', label: 'Sign workspace' });
    storeSubs.push(
      [store, 'state', onStoreState], [store, 'status', onStoreStatus], [store, 'presence', onPresence],
      [store, 'live', msg => emit('live', msg)], [store, 'ops', msg => emit('ops', msg)]);
    storeSubs.forEach(s => s[0].on(s[1], s[2]));
    serveKioskProgramme(id, ch);
    serveKioskScene(id, ch);
    U.store.set(KEY.last, { project: id, channel: ch });
    root.dataset.channel = ch;
    root.dataset.project = 'loading';
    showCovers('loading');
    emit('project', project);
    emit('channel', ch);
    emit('select', selection, emptySel(), 'project');
    callModules('select', selection);
    refreshChrome();
    store.start();
  }
  function closeStore() {
    kioskProgramme?.close();
    kioskProgramme = null;
    kioskScene?.close();
    kioskScene = null;
    if (!store) return;
    storeSubs.splice(0).forEach(s => s[0].off(s[1], s[2]));
    try { store.close(); } catch (e) { /* closed */ }
    store = null;
    ownPending.length = 0;
    signedUnlocked.clear();
  }
  function closeProject() {
    closeStore();
    project = null; pageId = null; selection = emptySel(); resetUndo();
    root.dataset.project = 'none';
    root.dataset.status = 'offline';
    emit('project', null);
    emit('state', null, { full: true });
    callModules('update', null, { full: true });
    refreshChrome();
  }
  function setChannel(ch) {
    ch = ch === 'rehearsal' ? 'rehearsal' : 'live';
    if (!project) { channel = ch; refreshChrome(); return; }
    if (ch === channel) return;
    openProject(project.id, { channel: ch });
  }

  function onStoreState(st, meta) {
    meta = meta || {};
    if (!st) return;
    const wasFirst = firstState;
    if (firstState) {
      firstState = false;
      let p = null;
      try { p = sessionStorage.getItem(pageKey()); } catch (e) { /* private */ }
      pageId = p && M.page(st, p) ? p : (st.settings.page && M.page(st, st.settings.page) ? st.settings.page : (st.content.pages[0] || {}).id || null);
      root.dataset.project = 'open';
      hideCovers();
      if (channel === 'rehearsal') offerRehearsalCopy(st);
    }
    if (project) {
      project.title = st.event.title || project.title;
      project.kind = st.event.kind;
    }
    // This window's own batch came back (often before its POST answers): it is in the record now.
    if (meta.own && meta.ops && ownPending.length) {
      const k = JSON.stringify(meta.ops), m = ownPending.find(x => x.rev == null && JSON.stringify(x.ops) === k);
      if (m) m.rev = store.rev;
    }
    if (pageId && !M.page(st, pageId)) pageId = (st.content.pages[0] || {}).id || null;
    if (!pageId && st.content.pages.length) pageId = st.content.pages[0].id;
    repairSelection(st);
    if (meta.full && !meta.hello && !meta.resync) { /* full replace from a root op: keep the undo stack, requires protect it */ }
    if (meta.ops && meta.ops.some(op => !op.path || !op.path.length)) resetUndo();   // the record was replaced (restore)
    updateOnAir();
    emit('state', st, meta);
    callModules('update', st, meta);
    if (wasFirst) { emit('page', pageId, null); callModules('page', pageId); }
    refreshChrome();
  }
  function onStoreStatus(s) {
    const ok = !!(s && s.ok);
    root.dataset.status = ok ? 'ok' : 'offline';
    if (lastStatus && lastStatus.ok !== ok) announce(ok ? 'Connected to the Signing service.' : 'Reconnecting to the Signing service. Editing and Take are paused.', !ok);
    lastStatus = s;
    if (!ok && (s.gone || s.unpaired)) showCovers(s.gone ? 'gone' : 'unpaired', s.text);
    emit('status', s);
    refreshChrome();
  }
  function onPresence(list) { emit('presence', list); refreshStatus(); paintGuestKey(); }

  /* Rehearsal starts empty only on a service that does not seed it; offer the live design then. */
  function blankDesign(st) { return M.list(st).length === 0 && st.content.media.length === 0 && st.content.pages.every(p => !p.layers.length); }
  function offerRehearsalCopy(st) {
    if (!blankDesign(st) || !project) return;
    const id = project.id;
    SS.getJSON('state', { project: id, channel: 'live' }).then(m => {
      if (!store || store.project !== id || store.channel !== 'rehearsal' || !m.state || blankDesign(M.migrate(m.state))) return;
      toast('Rehearsal is empty. Copy the live design into it to practise with the real pages and signatories.', {
        action: { label: 'Copy live design', run: () => rehearsalFromLive(true) }, timeout: 10000 });
    }).catch(() => {});
  }
  function rehearsalFromLive(skipConfirm) {
    if (!project) return Promise.resolve(false);
    const go = () => SS.postJSON('rehearsal-from-live', { project: project.id, channel: 'rehearsal' }, {}).then(() => {
      toast(channel === 'rehearsal' ? 'Rehearsal now matches the live design. Signatures were not copied.' : 'Rehearsal reset from the live design.');
      return true;
    }, e => { toast(e.message, { kind: 'error' }); return false; });
    if (skipConfirm) return go();
    return confirmDialog({ title: channel === 'rehearsal' ? 'Copy the live design into rehearsal?' : 'Reset rehearsal from live?',
      body: 'Rehearsal gets the live pages, scenes, settings and signatories, without signatures. The current rehearsal record is saved to History first.',
      ok: channel === 'rehearsal' ? 'Copy live design' : 'Reset rehearsal' }).then(ok => ok ? go() : false);
  }

  /* ================================================================ current page (per operator) */
  function setPage(id, o) {
    const st = state();
    if (!st || !M.page(st, id) || id === pageId) return;
    const prev = pageId;
    pageId = id;
    try { sessionStorage.setItem(pageKey(), id); } catch (e) { /* private */ }
    // A selection on another page (a field, a layer, or the page itself) would have the Inspector edit a page that is
    // no longer shown (R1-TEST D6): clear it.
    if ((selection.kind === 'field' || selection.kind === 'layer' || selection.kind === 'page') && selection.pageId !== id && selection.id !== id && !(o && o.keepSelection)) select(null, { source: 'page' });
    updateOnAir();
    emit('page', id, prev);
    callModules('page', id);
    refreshChrome();
  }
  function stepPage(d) {
    const st = state(); if (!st) return;
    const i = M.pageIndex(st, pageId), n = st.content.pages.length;
    if (!n) return;
    setPage(st.content.pages[Math.max(0, Math.min(n - 1, i + d))].id);
  }

  /* ================================================================ selection */
  function findLayer(st, id) {
    for (const p of st.content.pages) { const l = p.layers.find(x => x.id === id); if (l) return { page: p, layer: l }; }
    return null;
  }
  function selPage(st, kind, id) {
    if (!st || !id) return null;
    if (kind === 'field') { const s = st.signers[id]; return s && s.marker ? s.marker.page : null; }
    if (kind === 'layer') { const f = findLayer(st, id); return f ? f.page.id : null; }
    if (kind === 'page') return M.page(st, id) ? id : null;
    if (kind === 'scene') { const sc = M.scene(st, id); return sc ? sc.page || (sc.card && sc.card.page) || null : null; }
    return null;
  }
  function exists(st, kind, id) {
    if (!st) return false;
    if (kind === 'field') return !!st.signers[id];
    if (kind === 'layer') return !!findLayer(st, id);
    if (kind === 'page') return !!M.page(st, id);
    if (kind === 'scene') return !!M.scene(st, id);
    return false;
  }
  /* select({kind, id, ids, pageId} | null, {source, keepPage}) - 'signer' is the same thing as 'field' (one id). */
  function select(sel, o) {
    o = o || {};
    const st = state();
    let next = emptySel();
    if (sel && sel.kind) {
      const kind = sel.kind === 'signer' ? 'field' : sel.kind;
      let ids = (sel.ids && sel.ids.length ? sel.ids : sel.id ? [sel.id] : []).filter(id => exists(st, kind, id));
      ids = [...new Set(ids)];
      if (ids.length) {
        const id = sel.id && ids.includes(sel.id) ? sel.id : ids[0];
        next = { kind, id, ids, pageId: sel.pageId || selPage(st, kind, id) };
      }
    }
    const prev = selection;
    if (prev.kind === next.kind && prev.id === next.id && prev.ids.join() === next.ids.join() && prev.pageId === next.pageId) return selection;
    selection = next;
    if (next.pageId && next.pageId !== pageId && (next.kind === 'field' || next.kind === 'layer' || next.kind === 'page') && !o.keepPage) setPage(next.pageId, { keepSelection: true });
    emit('select', selection, prev, o.source || null);
    callModules('select', selection, o.source || null);
    refreshChrome();
    return selection;
  }
  function repairSelection(st) {
    if (!selection.kind) return;
    const ids = selection.ids.filter(id => exists(st, selection.kind, id));
    if (ids.length === selection.ids.length) { selection.pageId = selPage(st, selection.kind, selection.id) || selection.pageId; return; }
    select(ids.length ? { kind: selection.kind, ids, id: ids.includes(selection.id) ? selection.id : ids[0] } : null, { source: 'repair', keepPage: true });
  }
  function isSelected(kind, id) { return (selection.kind === kind || (kind === 'signer' && selection.kind === 'field')) && selection.ids.includes(id); }

  /* ================================================================ on air and the lock */
  /* unlockedPage holds the lock key the operator unlocked: the on-air page id, or 'scene:<id>' when the PGM scene shows
     no page (media, black, a title card without the book), so its Unlock works too. */
  let unlockedPage = null, onAirState = { pageId: null, sceneId: null };
  function composedPageOf(st, sc) {
    if (!sc || sc.type !== 'composed') return null;
    const bind = (sc.compose && Array.isArray(sc.compose.bind)) ? sc.compose.bind : [];
    const sources = (st.settings && st.settings.compose && st.settings.compose.sources) || {};
    const activePage = () => {
      const sess = st.session && st.signers && st.signers[st.session.signerId];
      if (sess && sess.marker && M.page(st, sess.marker.page)) return sess.marker.page;
      if (pageId && M.page(st, pageId)) return pageId;
      if (st.settings && st.settings.page && M.page(st, st.settings.page)) return st.settings.page;
      return (st.content && st.content.pages && st.content.pages[0] && st.content.pages[0].id) || null;
    };
    for (const k of bind) {
      const src = k && sources[k];
      if (!src || src.type !== 'signing') continue;
      const cfg = src.config || {}, layer = cfg.layer || 'programme';
      if (layer === 'page') {
        if (cfg.page && cfg.page !== 'session' && M.page(st, cfg.page)) return cfg.page;
        return activePage();
      }
      if (layer === 'programme') {
        if (cfg.follow === 'scene' && cfg.scene) {
          const tsc = M.scene(st, cfg.scene);
          if (tsc && (tsc.type === 'signing' || tsc.type === 'showcase')) return tsc.page || null;
          if (tsc && tsc.type === 'title' && tsc.card && tsc.card.mockup !== false) return tsc.card.page || null;
        }
        return activePage();
      }
      if (layer === 'signature') {
        const sg = cfg.signer && cfg.signer !== 'session' ? (st.signers && st.signers[cfg.signer]) : null;
        if (sg && sg.marker && M.page(st, sg.marker.page)) return sg.marker.page;
        return activePage();
      }
    }
    return null;
  }
  function onAirPage(st) {
    st = st || state();
    if (!st) return null;
    const sc = M.liveScene(st);
    if (!sc) return null;
    if (sc.type === 'signing' || sc.type === 'showcase') return sc.page || null;
    if (sc.type === 'title' && sc.card && sc.card.mockup !== false) return sc.card.page || null;   // the book mockup shows the page
    if (sc.type === 'composed') return composedPageOf(st, sc);
    return null;
  }
  function lockKey(st) {
    st = st || state();
    if (!st) return null;
    const p = onAirPage(st), sc = M.liveScene(st);
    return p || (sc ? 'scene:' + sc.id : null);
  }
  function isLocked(pid) {
    const st = state();
    if (!st || !prefs.get('lockOnAir')) return false;
    const p = onAirPage(st);
    return !!p && p === (pid || p) && unlockedPage !== p;
  }
  function setLocked(pid, locked) {
    const was = unlockedPage;
    unlockedPage = locked ? null : (pid || lockKey());
    updateOnAir();
    emit('lock', { key: unlockedPage, locked: !!locked });
    refreshChrome();
    // Every caller (Inspector, canvas bar, toast actions) says what changed: the lock decides whether edits go live.
    if (was !== unlockedPage) {
      const st = state(), p = onAirPage(st), sc = st && M.liveScene(st);
      const what = p ? 'Page ' + (M.pageIndex(st, p) + 1) : sc ? sceneLabel(st, sc) : null;
      if (what) announce(locked ? what + ' locked.' : what + ' unlocked. Changes show on the live output.');
    }
  }
  function updateOnAir() {
    const st = state();
    const p = onAirPage(st), sc = st ? M.liveScene(st) : null;
    if (unlockedPage && unlockedPage !== lockKey(st)) unlockedPage = null;    // a new page or scene on air starts locked again
    const next = { pageId: p, sceneId: sc ? sc.id : null, current: !!p && p === pageId, locked: isLocked(p) };
    if (root) {
      // data-sg-on-air, never data-on-air: SHOWAVE's interface typography preserves every [data-on-air] subtree, which
      // kept the whole Sign chrome out of the operator's text size, family and weight.
      root.dataset.sgOnAir = String(next.current);
      root.dataset.locked = String(next.current && next.locked);
    }
    const changed = next.pageId !== onAirState.pageId || next.sceneId !== onAirState.sceneId || next.current !== onAirState.current || next.locked !== onAirState.locked;
    onAirState = next;
    if (changed) emit('onair', Object.assign({}, next));
  }
  /* Design ops touching the on-air page, its fields, the document or the PGM scene are refused while locked. */
  const LIVE_LOOK = { darkness: 1, ink: 1, captions: 1, captionFont: 1, fieldStyle: 1 };
  function lockReason(ops) {
    const st = state();
    if (!st || !prefs.get('lockOnAir')) return null;
    const p = onAirPage(st), sc = M.liveScene(st);
    if (!sc || (unlockedPage && unlockedPage === lockKey(st))) return null;
    const pi = p ? M.pageIndex(st, p) : -1, si = st.scenes.indexOf(sc);
    const pageText = 'Page ' + (pi + 1) + ' is on air. Unlock it to edit.';
    for (const op of ops) {
      const path = op.path || [];
      const k = path[0];
      // A whole-record replace (a restore) changes everything, the on-air page and scene included.
      if (!path.length) return p ? pageText : sceneLabel(st, sc) + ' is on air. Unlock it to edit.';
      // Pushing a new page or scene adds to the list; it never changes what is on air.
      if (op.op === 'push' && path.length <= 2 && ((k === 'scenes' && path.length === 1) || (k === 'content' && path[1] === 'pages'))) continue;
      if (k === 'content' && path[1] === 'pages' && p) {
        if (path.length === 2) { const nv = Array.isArray(op.value) ? op.value.find(x => x && x.id === p) : null; if (JSON.stringify(nv) !== JSON.stringify(M.page(st, p))) return pageText; }
        else if (+path[2] === pi) return pageText;
      }
      if (k === 'doc' && p) return pageText;
      // Project details reach the live output through {tokens} on the on-air page or the PGM scene (and a title card or
      // title side panel shows the title and subtitle); the signing look restyles the on-air page.
      if (k === 'event') {
        const keys = path.length >= 2 ? [String(path[1])] : Object.keys(Object.assign({}, st.event, op.value && typeof op.value === 'object' ? op.value : {}));
        const pageJson = p ? JSON.stringify((M.page(st, p) || {}).layers || []) : '', sceneJson = JSON.stringify(sc);
        const shown = key => pageJson.includes('{' + key + '}') || sceneJson.includes('{' + key + '}') ||
          ((key === 'title' || key === 'subtitle') && (sc.type === 'title' || (sc.side && sc.side.kind === 'title')));
        if (keys.some(shown)) return p ? pageText : sceneLabel(st, sc) + ' is on air. Unlock it to edit.';
      }
      if (k === 'settings' && p && path.length >= 2 && LIVE_LOOK[path[1]]) return pageText;
      if (k === 'signers' && p && path.length >= 2) {
        const s = st.signers[path[1]];
        const field = path[2];
        if (path.length === 2) {
          if ((s && s.marker && s.marker.page === p) || (op.value && op.value.marker && op.value.marker.page === p)) return pageText;
        } else if (['name', 'title', 'org', 'placeholder', 'marker', 'ink'].includes(field)) {
          const onIt = (s && s.marker && s.marker.page === p) || (field === 'marker' && op.value && op.value.page === p);
          if (onIt) return pageText;
        }
      }
      if (k === 'scenes' && sc) {
        if (path.length === 1) { const nv = Array.isArray(op.value) ? op.value.find(x => x && x.id === sc.id) : null; if (JSON.stringify(nv) !== JSON.stringify(sc)) return sceneLabel(st, sc) + ' is on air. Unlock it to edit.'; }
        else if (+path[1] === si) return sceneLabel(st, sc) + ' is on air. Unlock it to edit.';
      }
      // Removing (or replacing) artwork the audience sees: an image layer of the on-air page, the PGM scene's film or
      // still, its side panel or its title card's page. The media list is shared, so only a drop of an on-air id counts.
      if (k === 'content' && path[1] === 'media' && path.length <= 3) {
        const used = onAirMedia(st);
        if (used.size) {
          const sim = { content: { media: U.clone(st.content.media) } };
          try { OPS.apply(sim, op); } catch (e) { continue; }
          const left = new Set((sim.content.media || []).map(m => m && m.id));
          const dropped = [...used].filter(id => M.media(st, id) && !left.has(id));
          if (dropped.length) {
            const onPage = p && dropped.some(id => ((M.page(st, p) || {}).layers || []).some(l => l.type === 'image' && l.mediaId === id));
            return onPage ? pageText : sceneLabel(st, sc) + ' is on air. Unlock it to edit.';
          }
        }
      }
    }
    return null;
  }
  /* Media ids the audience sees now: image layers of the on-air page, the PGM scene's film or still, its side panel
     and its title card's page. */
  function onAirMedia(st) {
    st = st || state();
    const out = new Set();
    const sc = st && M.liveScene(st);
    if (!sc) return out;
    const addPage = pid => { const pg = pid && M.page(st, pid); if (pg) pg.layers.forEach(l => { if (l.type === 'image' && l.mediaId) out.add(l.mediaId); }); };
    addPage(onAirPage(st));
    if (sc.mediaId) out.add(sc.mediaId);
    if (sc.side && sc.side.mediaId) out.add(sc.side.mediaId);
    if (sc.card && sc.card.page) addPage(sc.card.page);
    return out;
  }
  /* A design batch that would take away what is on air without a Take: the PGM scene (any batch), or the on-air page
     (undo and redo, which skip deletePage's confirms). Checked whatever the lock says. -> refusal text or null. */
  function removesOnAir(ops, o) {
    const st = projected();
    if (!st) return null;
    const sid = st.settings.scene, sc = sid && M.scene(st, sid);
    const pgPaths = o && o.pages;
    const scenesHit = !!sc && ops.some(op => (op.path || [])[0] === 'scenes' && (op.path || []).length <= 2 && op.op !== 'push');
    const pagesHit = pgPaths && ops.some(op => { const p = op.path || []; return p[0] === 'content' && p[1] === 'pages' && p.length <= 3 && op.op !== 'push'; });
    if (!scenesHit && !pagesHit) return null;
    const sim = U.clone(st);
    try { ops.forEach(op => OPS.apply(sim, op)); } catch (e) { return null; }
    if (scenesHit && !M.scene(sim, sid)) return sceneLabel(st, sc) + ' is on air. Take another scene first.';
    if (pagesHit) {
      const p = onAirPage(st);
      if (p && !M.page(sim, p)) return 'Page ' + (M.pageIndex(st, p) + 1) + ' is on air. Take another scene first.';
    }
    return null;
  }

  /* ================================================================ commit and undo */
  const inflight = new Map();
  /* This window's commits whose batch has not reached store.state yet: {ops, rev (null while in flight, -1 failed)}. */
  const ownPending = [];
  function prunePending() {
    const r = store ? store.rev : Infinity;
    for (let i = ownPending.length - 1; i >= 0; i--) { const m = ownPending[i]; if (m.rev === -1 || (m.rev != null && m.rev <= r)) ownPending.splice(i, 1); }
  }
  function projected() {
    const st = store && store.state;
    prunePending();
    if (!st || !ownPending.length) return st;
    const sim = U.clone(st);
    ownPending.forEach(m => m.ops.forEach(op => { try { OPS.apply(sim, op); } catch (e) { /* the service decides */ } }));
    return sim;
  }
  /* commit(label, ops, {snapshot, snapshotBefore, require, undo (default true), live, quiet, key, conflictText})
     -> Promise<{ok: true, rev} | {ok: false, error, conflict, locked, offline}>. Never rejects; errors are toasted. */
  function commit(label, ops, o) {
    o = o || {};
    const fail = (error, extra) => Promise.resolve(Object.assign({ ok: false, error }, extra || {}));
    if (!store || !store.state) return fail('Open a project first.');
    if (!ops || !ops.length) return Promise.resolve({ ok: true, rev: store.rev, empty: true });
    if (!store.status.ok) { if (!o.quiet) toast('Editing is paused while offline.', { kind: 'warn' }); return fail('Editing is paused while offline.', { offline: true }); }
    if (!o.live) {
      // Taking the PGM scene (or, for undo and redo, the on-air page) out of the record is never a design edit: it
      // left settings.scene pointing at nothing and the output fell to standby without a Take. Lock or not.
      const gone = removesOnAir(ops, { pages: !!o.undoing });
      if (gone) {
        const text = o.undoing ? "Can't " + o.undoing + ': ' + gone : gone;
        toast(text, { kind: 'warn' });
        emit('refused', { label, ops, reason: text, onAir: true });
        return fail(text, { refused: true });
      }
      const lock = lockReason(ops);
      if (lock) {
        toast(lock, { kind: 'warn', action: { label: 'Unlock', run: () => setLocked(onAirPage(), false) } });
        emit('refused', { label, ops, reason: lock });
        return fail(lock, { locked: true });
      }
    }
    const key = o.key || (label + '\u0000' + JSON.stringify(ops));
    if (inflight.has(key)) return inflight.get(key);
    // The record only changes when the service echoes a batch back, so the inverse is computed against the record as
    // it will be once this window's earlier, still unechoed commits land (two quick edits undo one at a time).
    const base = projected();
    const entry = o.undo === false ? null : buildUndo(base, ops, label);
    // Index paths (pages, layers, scenes, media) also require the id they address, so a list another screen changed
    // gives a conflict instead of writing to whichever element now sits at that index.
    const require = mergeRequires(o.require, o.live ? null : idRequires(base, ops));
    const s = store, mine = { ops, rev: null };
    ownPending.push(mine);
    setSync(1);
    const p = s.commit(label, ops, { snapshot: !!o.snapshot, snapshotBefore: !!o.snapshotBefore, require: require.length ? require : null })
      .then(m => {
        mine.rev = m.rev;
        prunePending();
        if (s === store) {
          if (entry && entry.ops.length) { undoStack.push(entry); if (undoStack.length > 100) undoStack.shift(); if (!o.redoing) redoStack.length = 0; emitUndo(); }
          emit('commit', { label, ops, ok: true, rev: m.rev });
        }
        return { ok: true, rev: m.rev };
      }, e => {
        mine.rev = -1;
        prunePending();
        const conflict = e.status === 409;
        const msg = conflict ? (o.conflictText || 'Someone else changed this first. The screen shows the latest version.') : (e.message || 'The signing service refused the change.');
        if (!o.quiet) toast(msg, { kind: conflict ? 'warn' : 'error' });
        if (s === store) emit('commit', { label, ops, ok: false, error: msg, conflict });
        return { ok: false, error: msg, conflict };
      })
      .then(r => { inflight.delete(key); setSync(-1); return r; });
    inflight.set(key, p);
    return p;
  }

  /* Undo is design-only and conflict-safe (DESIGN §15.2): inverse ops for doc, content, scenes, order, event, settings
     (except scene/page/handover/shareUrl) and signer name/title/org/placeholder/marker (or a whole unsigned signer).
     Each undo commits with require = the values it reverts; a 409 says it changed elsewhere. Never signatures,
     session, settings.scene, cue or celebration. */
  const undoStack = [], redoStack = [];
  const SETTINGS_SKIP = { scene: 1, page: 1, handover: 1, shareUrl: 1, audience: 1 };
  const SIGNER_FIELDS = { name: 1, title: 1, org: 1, placeholder: 1, marker: 1 };
  function undoable(path) {
    const k = path[0];
    if (k === 'doc' || k === 'content' || k === 'scenes' || k === 'order' || k === 'event') return true;
    if (k === 'settings') return path.length > 1 && !SETTINGS_SKIP[path[1]];
    if (k === 'signers') return path.length === 2 || (path.length >= 3 && !!SIGNER_FIELDS[path[2]]);
    return false;
  }
  function getAt(obj, path) {
    let n = obj;
    for (const k of path) { if (n == null || typeof n !== 'object') return undefined; n = Array.isArray(n) ? n[+k] : n[k]; }
    return n;
  }
  function buildUndo(st, ops, label) {
    const sim = U.clone(st), inv = [], touched = [];
    for (const op of ops) {
      const path = op.path || [];
      if (!path.length) return null;                       // a whole-record replace is never undone
      if (!undoable(path)) { OPS.apply(sim, op); continue; }
      if (path[0] === 'signers' && path.length === 2) {
        const before = sim.signers && sim.signers[path[1]];
        if (before && before.signature) return null;         // removing or replacing a signed signer: never undone
      }
      const parentPath = path.slice(0, -1), parent = getAt(sim, parentPath);
      if (op.op === 'push') {
        const target = getAt(sim, path);
        if (Array.isArray(target)) inv.push(OPS.del(path.concat(target.length)));
        else inv.push(target === undefined ? OPS.del(path) : OPS.set(path, U.clone(target)));
        touched.push(path);
      } else if (Array.isArray(parent)) {
        inv.push(OPS.set(parentPath, U.clone(parent)));
        touched.push(parentPath);
      } else {
        const prev = getAt(sim, path);
        inv.push(prev === undefined ? OPS.del(path) : OPS.set(path, U.clone(prev)));
        touched.push(path);
      }
      OPS.apply(sim, op);
    }
    if (!inv.length) return null;
    const seen = {}, require = [];
    const need = (p, v) => { const k = JSON.stringify(p); if (seen[k]) return; seen[k] = 1; require.push({ path: p, eq: v === undefined ? null : U.clone(v) }); };
    touched.forEach(p => need(p, getAt(sim, p)));
    // The element each index path addresses (page, layer, scene, media): when another screen moves or deletes one, the
    // index then names a different element, and a leaf require alone passed when both shared a value ('fade').
    touched.forEach(p => idPrefixes(sim, p).forEach(x => need(x.path, x.id)));
    // Signatures: an undo never moves a signed field or takes away a page that holds one. Signing writes only
    // signers.<id>.signature, so these requires turn such an undo into a conflict instead.
    const inverse = inv.slice().reverse();
    signedGuards(sim, inverse, touched).forEach(id => need(['signers', id, 'signature'], (sim.signers[id] || {}).signature || null));
    return { label, ops: inverse, require };
  }
  /* idPrefixes(state, path) -> [{path: [..., i, 'id'], id}] for every array element (with an id) the path runs through. */
  function idPrefixes(st, path) {
    const out = [];
    for (let i = 1; i < path.length; i++) {
      if (!/^\d+$/.test(String(path[i]))) continue;
      const parent = getAt(st, path.slice(0, i));
      if (!Array.isArray(parent)) continue;
      const item = parent[+path[i]];
      if (item && typeof item === 'object' && item.id != null) out.push({ path: path.slice(0, i + 1).concat('id'), id: item.id });
    }
    return out;
  }
  /* Signer ids whose signature an undo must not cross: every signer whose marker the inverse writes, and every signer
     placed on a page the inverse removes. */
  function signedGuards(st, inverse, touched) {
    const ids = new Set();
    touched.forEach(p => { if (p[0] === 'signers' && p.length >= 3 && p[2] === 'marker' && st.signers && st.signers[p[1]]) ids.add(p[1]); });
    if (inverse.some(op => { const p = op.path || []; return p[0] === 'content' && (p.length === 1 || (p[1] === 'pages' && p.length <= 3)); })) {
      const after = U.clone(st);
      try { inverse.forEach(op => OPS.apply(after, op)); } catch (e) { /* the service decides */ }
      const kept = new Set(((after.content || {}).pages || []).map(p => p.id));
      const removed = new Set((st.content.pages || []).map(p => p.id).filter(id => !kept.has(id)));
      if (removed.size) M.list(st).forEach(s => { if (s.marker && removed.has(s.marker.page)) ids.add(s.id); });
    }
    return [...ids];
  }
  /* idRequires(state, ops): the id of every array element the batch's index paths address, as the record holds them
     before the batch. An element an earlier op of the same batch moved is left to that op's own require. */
  function idRequires(st, ops) {
    if (!st || !ops) return [];
    const out = [], seen = {};
    let sim = null, applied = 0;
    ops.forEach((op, n) => {
      const path = op.path || [];
      const ids = idPrefixes(st, path);
      if (ids.length && n > 0) {
        if (!sim) sim = U.clone(st);
        while (applied < n) { try { OPS.apply(sim, ops[applied]); } catch (e) { /* the service decides */ } applied++; }
      }
      ids.forEach(x => {
        if (n > 0 && getAt(sim, x.path) !== x.id) return;
        const k = JSON.stringify(x.path); if (seen[k]) return; seen[k] = 1;
        out.push({ path: x.path, eq: x.id });
      });
    });
    return out;
  }
  function mergeRequires(a, b) {
    const out = [], seen = {};
    [].concat(a || [], b || []).forEach(r => { if (!r || !r.path) return; const k = JSON.stringify(r.path); if (seen[k]) return; seen[k] = 1; out.push(r); });
    return out;
  }
  /* The first require the record no longer meets (checked before an undo is sent), or null. */
  function failedRequire(st, require) {
    if (!st) return null;
    for (const r of require || []) if (!sameValue(getAt(st, r.path), r.eq)) return r;
    return null;
  }
  /* Deep equality as the service's require check sees it (key order ignored, null and missing alike). */
  function sameValue(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return a == null && b == null;
    if (typeof a !== 'object' || typeof b !== 'object') return a === b;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
    const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
    return ka.length === kb.length && ka.every(k => sameValue(a[k], b[k]));
  }
  /* Why an undo or redo can no longer apply: people who signed since, or another screen's change. */
  function staleText(st, entry, verb) {
    // A signature require (signers.<id>.signature) or a whole-signer require recorded unsigned, now signed.
    const ids = new Set();
    (entry.require || []).forEach(r => {
      const p = r.path || [], s = st && p[0] === 'signers' && st.signers[p[1]];
      if (!s || !s.signature) return;
      if ((p.length === 3 && p[2] === 'signature' && r.eq == null) || (p.length === 2 && r.eq && !r.eq.signature)) ids.add(p[1]);
    });
    if (ids.size === 1) return "Can't " + verb + ': ' + M.displayName(st, st.signers[[...ids][0]]) + ' has signed since.';
    if (ids.size > 1) return "Can't " + verb + ': ' + ids.size + ' people have signed since.';
    return "Can't " + verb + ': this was changed on another screen.';
  }
  function resetUndo() { undoStack.length = 0; redoStack.length = 0; emitUndo(); }
  function emitUndo() {
    emit('undo', { canUndo: !!undoStack.length, canRedo: !!redoStack.length,
      undoLabel: undoStack.length ? undoStack[undoStack.length - 1].label : '', redoLabel: redoStack.length ? redoStack[redoStack.length - 1].label : '' });
    refreshToolbar();
  }
  /* One undo or redo at a time: a second Ctrl+Z while the first is in flight waits for it, then takes the next step
     (it used to receive the same promise and pop a second entry that was never reverted). */
  let undoBusy = null;
  function undoRedo(isRedo) {
    if (undoBusy) return undoBusy.then(() => undoRedo(isRedo));
    const from = isRedo ? redoStack : undoStack, to = isRedo ? undoStack : redoStack;
    const entry = from[from.length - 1];
    if (!entry || !store || !store.state) return Promise.resolve({ ok: false });
    const verb = isRedo ? 'redo' : 'undo';
    const drop = () => { const i = from.lastIndexOf(entry); if (i >= 0) from.splice(i, 1); emitUndo(); };
    // A page the step would remove now holds signatures (people placed and signed there after the step was recorded):
    // undo never takes it away. Deleting it is Library › Pages' job, with its typed confirmation and a snapshot.
    const cur = projected();
    const signedThere = cur ? signedGuards(cur, entry.ops, []).map(id => cur.signers[id]).filter(s => s && s.signature) : [];
    if (signedThere.length) {
      const text = "Can't " + verb + ': ' + (signedThere.length === 1 ? M.displayName(cur, signedThere[0]) + ' has' : signedThere.length + ' people have') +
        ' signed on that page. Delete it in Library › Pages instead.';
      drop(); toast(text, { kind: 'warn' });
      return Promise.resolve({ ok: false, refused: true, error: text });
    }
    // Known stale before it is sent (someone signed, or another screen changed it): say why and drop the step.
    if (store.status.ok && failedRequire(cur, entry.require)) {
      const text = staleText(state(), entry, verb);
      drop(); toast(text, { kind: 'warn' });
      return Promise.resolve({ ok: false, conflict: true, error: text });
    }
    const back = buildUndo(projected(), entry.ops, entry.label);
    const p = commit((isRedo ? 'Redo ' : 'Undo ') + entry.label, entry.ops, { require: entry.require, undo: false, key: 'undo-redo', quiet: true, undoing: verb })
      .then(r => {
        const i = from.lastIndexOf(entry);
        if (r.ok) { if (i >= 0) from.splice(i, 1); if (back) { to.push(back); if (to.length > 100) to.shift(); } emitUndo(); announce((isRedo ? 'Redone: ' : 'Undone: ') + entry.label); }
        else if (r.conflict) { drop(); toast(staleText(state(), entry, verb), { kind: 'warn' }); }
        else if (!r.locked && !r.offline && !r.refused) toast(r.error, { kind: 'error' });
        return r;
      });
    undoBusy = p;
    p.then(() => { if (undoBusy === p) undoBusy = null; });
    return p;
  }

  /* ================================================================ commands */
  const commands = Object.create(null), commandStacks = Object.create(null);
  /* command(id, run | {run(arg), enabled(arg) -> true | reason, checked(arg) -> bool, label, needsProject (default true)})
     The latest registration wins; its disposer restores the previous one (core fallbacks survive module reloads). */
  function command(id, def) {
    const d = typeof def === 'function' ? { run: def } : Object.assign({}, def);
    (commandStacks[id] || (commandStacks[id] = [])).push(d);
    commands[id] = d;
    emit('commands', id);
    return () => {
      const s = commandStacks[id] || [], i = s.indexOf(d);
      if (i < 0) return;
      s.splice(i, 1);
      if (s.length) commands[id] = s[s.length - 1]; else delete commands[id];
      emit('commands', id);
    };
  }
  const OWNER_OF = { edit: 'canvas', zoom: 'canvas', arrange: 'canvas', canvas: 'canvas', insert: 'canvas', file: 'library', signatories: 'library', library: 'library', show: 'scenes', scenes: 'scenes', inspector: 'inspector', export: 'export', gallery: 'gallery',
    'insert.field': 'library', 'insert.page': 'library', 'insert.scene': 'scenes', 'file.export': 'export', 'signatories.sendNext': 'library' };
  function commandState(id, arg) {
    const def = commands[id];
    if (!def) {
      const owner = OWNER_OF[id] || OWNER_OF[id.split('.')[0]];
      return { available: false, enabled: false, reason: owner ? 'Needs the ' + MODULE_TITLES[owner] + ' panel, which is not loaded.' : 'Not available.' };
    }
    if (def.needsProject !== false && !(store && store.state)) return { available: true, enabled: false, reason: project ? 'Loading the project…' : 'Open or create a project first.' };
    let en = true;
    try { en = def.enabled ? def.enabled(arg) : true; } catch (e) { en = e.message; }
    let checked;
    try { checked = def.checked ? !!def.checked(arg) : undefined; } catch (e) { checked = undefined; }
    return { available: true, enabled: en === true, reason: en === true ? '' : (typeof en === 'string' ? en : ''), checked, label: typeof def.label === 'function' ? def.label(arg) : def.label || null };
  }
  function run(id, arg) {
    const st = commandState(id, arg);
    if (!st.available || !st.enabled) { if (st.reason) toast(st.reason, { kind: 'warn' }); return false; }
    try { return commands[id].run(arg); } catch (e) { console.error(e); toast(e.message || String(e), { kind: 'error' }); return false; }
  }
  function has(id) { return !!commands[id]; }

  /* ================================================================ contributions (for example inspector sections) */
  const contributions = Object.create(null);
  function contribute(point, item) {
    (contributions[point] || (contributions[point] = [])).push(item);
    contributions[point].sort((a, b) => (a.order || 0) - (b.order || 0));
    emit('contribute', point, item);
    return () => { const l = contributions[point] || []; const i = l.indexOf(item); if (i >= 0) l.splice(i, 1); emit('contribute', point, null); };
  }

  /* ================================================================ modules */
  const modules = [];                // {name, def, ctx, mounted}
  function register(name, def) {
    if (modules.some(m => m.name === name)) { console.warn('[Signing] module "' + name + '" is already registered'); return () => {}; }
    const rec = { name, def: def || {}, ctx: null, mounted: false, subs: [] };
    modules.push(rec);
    if (booted) mountModule(rec);
    return () => unregister(name);
  }
  function unregister(name) {
    const i = modules.findIndex(m => m.name === name);
    if (i < 0) return;
    const rec = modules[i];
    modules.splice(i, 1);
    if (rec.mounted && rec.def.dispose) try { rec.def.dispose(); } catch (e) { console.error(e); }
    rec.subs.splice(0).forEach(u => u());
  }
  function makeCtx(rec) {
    const ctx = {
      name: rec.name, studio: Studio, SS, ui, units, regions: hosts,
      region: n => hosts[n] || null,
      get store() { return store; },
      get state() { return state(); },
      get project() { return project; },
      get channel() { return channel; },
      on(ev, fn) { const u = on(ev, fn); rec.subs.push(u); return u; },
      command(id, def) { const u = command(id, def); rec.subs.push(u); return u; },
      contribute(point, item) { const u = contribute(point, item); rec.subs.push(u); return u; },
      commit, select, run, toast, emit
    };
    return ctx;
  }
  function mountModule(rec) {
    if (rec.mounted) return;
    rec.ctx = makeCtx(rec);
    Object.keys(REGIONS).forEach(r => { if (REGIONS[r].owner === rec.name && hosts[r]) { const ph = hosts[r].querySelector(':scope > .sg-missing'); if (ph) ph.remove(); } });
    try {
      if (rec.def.mount) rec.def.mount(rec.ctx);
      rec.mounted = true;
      const st = state();
      if (st && rec.def.update) rec.def.update(st, { full: true, mount: true });
      else if (!st && rec.def.update) rec.def.update(null, { full: true, mount: true });
      if (rec.def.select) rec.def.select(selection, 'mount');
    } catch (e) {
      console.error('[Signing] module "' + rec.name + '" failed to mount', e);
      toast('The ' + (MODULE_TITLES[rec.name] || rec.name) + ' panel could not start: ' + (e.message || e), { kind: 'error' });
    }
  }
  function callModules(hook, a, b) {
    modules.forEach(rec => {
      if (!rec.mounted || typeof rec.def[hook] !== 'function') return;
      try { rec.def[hook](a, b); } catch (e) { console.error('[Signing] module "' + rec.name + '" ' + hook + ' failed', e); }
    });
  }

  /* ================================================================ live region, sync dot */
  let liveRegion = null, liveQueue = [], liveAssertive = false, liveTimer = 0;
  /* Messages in the same moment (an action's announcement and its toast) are read together, never one over another. */
  function announce(textValue, assertive) {
    if (!liveRegion || !textValue) return;
    const t = String(textValue);
    if (liveQueue[liveQueue.length - 1] !== t) liveQueue.push(t);
    liveAssertive = liveAssertive || !!assertive;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      const text = liveQueue.join(' '), a = liveAssertive;
      liveQueue = []; liveAssertive = false;
      liveRegion.setAttribute('aria-live', a ? 'assertive' : 'polite');
      liveRegion.textContent = '';
      setTimeout(() => { liveRegion.textContent = text; }, 30);
    }, 20);
  }
  function setSync(d) { syncBusy = Math.max(0, syncBusy + d); paintSync(); }
  function paintSync() {
    const dot = root && root.querySelector('.sg-sync-dot');
    if (!dot) return;
    const busy = syncBusy > 0, retry = !!project && !(store && store.status.ok);
    dot.dataset.state = busy ? 'busy' : retry ? 'retry' : 'idle';
    dot.title = busy ? 'Saving…' : retry ? 'Waiting for the Signing service' : 'Saved';
  }

  /* ================================================================ chrome: menubar */
  const MENUS = {
    file: () => [
      { label: 'New project…', cmd: 'project.new' },
      { label: 'Open project…', cmd: 'project.open', kbd: 'Ctrl+O' },
      // SHOWAVE recents (showave-recents-menus-2026-11-17): the last five Sign projects, from the recents store on this PC.
      { label: 'Open Recent', sub: () => global.ShowaveRecents && typeof global.ShowaveRecents.menuEntries === 'function'
          ? global.ShowaveRecents.menuEntries('signing') : [{ label: 'Recents are unavailable', disabled: 'SHOWAVE recents did not load in this window.' }] },
      { label: 'Duplicate project…', cmd: 'project.duplicate' },
      { sep: true },
      { label: 'Import…', cmd: 'file.import', kbd: 'Ctrl+Shift+K' },
      { label: 'Templates…', cmd: 'gallery.open', kbd: 'Ctrl+Shift+G' },
      { label: 'Export…', cmd: 'file.export', kbd: 'Ctrl+Shift+E' },
      { label: 'Print…', cmd: 'file.print', kbd: 'Ctrl+P' },                          // sign-polish-2026-11-30 (E1)
      { sep: true },
      { label: 'Backup now', cmd: 'project.backup' },
      { label: () => channel === 'rehearsal' ? 'Copy the live design into rehearsal…' : 'Reset rehearsal from live…', cmd: 'project.rehearsalFromLive' },
      { sep: true },
      { label: 'Archive project…', cmd: 'project.archive' }
    ],
    edit: () => [
      { label: () => 'Undo' + (undoStack.length ? ' ' + undoStack[undoStack.length - 1].label : ''), cmd: 'edit.undo', kbd: 'Ctrl+Z' },
      { label: () => 'Redo' + (redoStack.length ? ' ' + redoStack[redoStack.length - 1].label : ''), cmd: 'edit.redo', kbd: 'Ctrl+Shift+Z' },
      { sep: true },
      { label: 'Copy', cmd: 'edit.copy', kbd: 'Ctrl+C' },
      { label: 'Paste', cmd: 'edit.paste', kbd: 'Ctrl+V' },
      { label: 'Duplicate', cmd: 'edit.duplicate', kbd: 'Ctrl+D' },
      { label: 'Delete', cmd: 'edit.delete', kbd: 'Del' },
      { sep: true },
      { label: 'Select all fields on page', cmd: 'edit.selectAll', kbd: 'Ctrl+A' }
    ],
    view: () => [
      { label: 'Rulers', cmd: 'view.rulers', check: true, kbd: 'Shift+R' },
      { label: 'Guides', cmd: 'view.guides', check: true, kbd: 'Ctrl+;' },
      { label: 'Snapping', sub: [
        { label: 'Snapping', cmd: 'view.snap', check: true, kbd: "Ctrl+'" },
        { sep: true },
        { label: 'Page edges and centre', cmd: 'view.snap.page', check: true },
        { label: 'Guides and print margin', cmd: 'view.snap.guides', check: true },
        { label: 'Other fields and layers', cmd: 'view.snap.objects', check: true },
        { label: 'Equal spacing', cmd: 'view.snap.spacing', check: true }
      ] },
      { label: 'Print margin', cmd: 'view.margin', check: true },
      { label: 'Field numbers', cmd: 'view.fieldNumbers', check: true },
      { sep: true },
      { label: 'Zoom in', cmd: 'zoom.in', kbd: 'Ctrl+=' },
      { label: 'Zoom out', cmd: 'zoom.out', kbd: 'Ctrl+−' },
      { label: 'Zoom to fit', cmd: 'zoom.fit', kbd: 'Ctrl+0' },
      { label: 'Zoom to 100 % (actual size)', cmd: 'zoom.actual', kbd: 'Shift+0' },
      { label: 'Zoom to selection', cmd: 'zoom.selection', kbd: 'Shift+2' },
      { sep: true },
      // sign-polish-2026-11-30 (E2): the column of Sign's panels beside the Studio in Show (Library over Outputs). The
      // signing desk starts without it; it was the "Sign panels" key of the toolbar.
      { label: 'Sign panels beside the Studio', cmd: 'show.signPanels', check: true, kbd: 'Alt+4' },
      { sep: true },
      { label: 'Panels…', cmd: 'view.panels' },
      { label: 'Reset panel layout', cmd: 'view.resetPanels' },
      { sep: true },
      { label: 'Keyboard shortcuts', cmd: 'view.shortcuts', kbd: 'Shift+/' }
    ],
    insert: () => [
      { label: 'Templates…', cmd: 'gallery.open', kbd: 'Ctrl+Shift+G' },
      { sep: true },
      { label: 'Signature field', cmd: 'insert.field', kbd: 'F' },
      { label: 'Text', cmd: 'insert.text', kbd: 'T' },
      { label: 'Image…', cmd: 'insert.image' },
      { label: 'Rectangle', cmd: 'insert.shape', arg: 'rect', kbd: 'R' },
      { label: 'Ellipse', cmd: 'insert.shape', arg: 'ellipse', kbd: 'O' },
      { label: 'Line', cmd: 'insert.shape', arg: 'line', kbd: 'L' },
      { sep: true },
      { label: 'Page', sub: () => [
        { label: 'Blank page', cmd: 'insert.page', arg: { template: 'blank' } },
        { label: 'From Templates…', cmd: 'gallery.open', arg: { use: 'new' } },
        { label: 'Built-in design', sub: Object.keys(SS.TEMPLATES).filter(k => k !== 'blank' && k !== 'artwork').map(k => ({ label: SS.TEMPLATES[k].label.replace(/\s+certificate$/i, ''), detail: '', cmd: 'insert.page', arg: { template: k } })) },
        { label: 'Duplicate this page', cmd: 'insert.page', arg: { duplicate: true } },
        { label: 'From PDF or PowerPoint…', cmd: 'insert.page', arg: { fromDocument: true } }
      ] },
      { label: 'Scene', sub: () => Object.keys(SS.SCENE_TYPES).map(k => ({ label: SS.SCENE_TYPES[k].label, cmd: 'insert.scene', arg: k })) }
    ],
    arrange: () => [
      { label: 'Align', sub: [
        { label: 'Left', cmd: 'arrange.align', arg: 'left', kbd: 'Alt+A' },
        { label: 'Centre', cmd: 'arrange.align', arg: 'centre', kbd: 'Alt+H' },
        { label: 'Right', cmd: 'arrange.align', arg: 'right', kbd: 'Alt+D' },
        { sep: true },
        { label: 'Top', cmd: 'arrange.align', arg: 'top', kbd: 'Alt+W' },
        { label: 'Middle', cmd: 'arrange.align', arg: 'middle', kbd: 'Alt+V' },
        { label: 'Bottom', cmd: 'arrange.align', arg: 'bottom', kbd: 'Alt+S' }
      ] },
      { label: 'Distribute', sub: [
        { label: 'Horizontally', cmd: 'arrange.distribute', arg: 'h' },
        { label: 'Vertically', cmd: 'arrange.distribute', arg: 'v' }
      ] },
      { label: 'Arrange fields in region…', cmd: 'arrange.region' },
      { label: 'Re-arrange fields on this page', cmd: 'arrange.rearrange' },
      { sep: true },
      { label: 'Bring forward', cmd: 'arrange.order', arg: 'forward', kbd: 'Ctrl+]' },
      { label: 'Send backward', cmd: 'arrange.order', arg: 'backward', kbd: 'Ctrl+[' },
      { label: 'Bring to front', cmd: 'arrange.order', arg: 'front', kbd: 'Ctrl+Shift+]' },
      { label: 'Send to back', cmd: 'arrange.order', arg: 'back', kbd: 'Ctrl+Shift+[' }
    ],
    show: () => [
      { label: 'Take', cmd: 'show.take', kbd: 'Ctrl+Enter' },
      { label: 'Take next scene', cmd: 'show.takeNext' },
      { label: 'Fade to black', cmd: 'show.fadeToBlack', kbd: 'Ctrl+Shift+B' },
      { sep: true },
      { label: 'Next PVW', cmd: 'show.pvwNext', kbd: ']' },
      { label: 'Previous PVW', cmd: 'show.pvwPrev', kbd: '[' },
      { sep: true },
      { label: 'Send next signatory', cmd: 'signatories.sendNext', kbd: 'Alt+N' },
      { label: 'Sign here: the next signatory', cmd: 'signatories.signHere', kbd: 'F9' },     // sign-polish-2026-11-30 (E2)
      { label: 'Replay celebration on air', cmd: 'show.celebrate' },
      { label: 'Stop celebration', cmd: 'show.stopCelebration' },
      { sep: true },
      { label: 'Open guest screen', cmd: 'show.guest' },
      { label: 'Output', sub: [
        { label: 'Go to show', cmd: 'show.goToShow' },
        { label: 'Open audience screen in a window', cmd: 'show.output' },
        { sep: true },
        { label: 'Identify audience screens', cmd: 'show.identify' },
        { label: 'Line-up card', cmd: 'show.lineup', check: true },
        { label: 'Blackout audience screens', cmd: 'show.audienceBlackout', check: true },
        { sep: true },
        { label: 'Copy SHOWAVE source settings', cmd: 'show.sourceSettings' },
        { label: 'Copy output URL for OBS', cmd: 'show.outputUrl' }
      ] },
      { sep: true },
      { label: 'Show settings', sub: [
        { label: 'Auto-advance PVW after Take', cmd: 'show.autoAdvance', check: true },
        { label: 'Lock on air', cmd: 'show.lockOnAir', check: true }
      ] }
    ]
  };
  function buildMenubar() {
    const nav = root.querySelector('#menus');
    const tops = [...nav.querySelectorAll('.menu-top')];
    const openTop = (t, focusFirst) => {
      closeMenus(doc);
      // menu() closes every open chain (and clears .open) first, so mark the trigger afterwards.
      const m = menu(t, MENUS[t.dataset.sgMenu](), { focusFirst, toggle: false, onSideKey: dir => {
        const i = tops.indexOf(t), n = tops[(i + dir + tops.length) % tops.length];
        n.focus({ preventScroll: true }); openTop(n, true);
      } });
      t.classList.add('open'); t.setAttribute('aria-expanded', 'true');
      return m;
    };
    tops.forEach(t => {
      t.addEventListener('mousedown', e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); t._downAt = Date.now(); t.focus({ preventScroll: true }); if (t.classList.contains('open')) closeMenus(doc); else openTop(t, false); });
      // Assistive technology activates with a bare click (no mousedown first).
      t.addEventListener('click', () => { if (Date.now() - (t._downAt || 0) < 600) return; if (t.classList.contains('open')) closeMenus(doc); else openTop(t, true); });
      t.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTop(t, true); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const i = tops.indexOf(t); tops[(i + (e.key === 'ArrowRight' ? 1 : tops.length - 1)) % tops.length].focus(); }
      });
      t.addEventListener('mouseenter', () => { if (!t.classList.contains('open') && tops.some(x => x.classList.contains('open'))) openTop(t, false); });
    });

    const right = root.querySelector('#menubar .mb-right');
    right.replaceChildren();
    const dot = el('span', 'sg-sync-dot', { 'aria-hidden': 'true', dataset: { state: 'idle' } });
    const sw = el('button', 'sg-project-switch', { type: 'button', 'aria-haspopup': 'menu', title: 'Projects', 'data-sg-menu-anchor': '' }, [el('span', 'sg-project-name', { text: 'No project' }), caret()]);
    sw.addEventListener('click', () => openProjectMenu(sw));
    const reh = plate('rehearsal');
    reh.classList.add('sg-rehearsal-badge');
    reh.title = 'Rehearsal: a separate record for practice. The live event is not affected.';
    const chSeg = seg({ className: 'sg-channel', ariaLabel: 'Channel', value: channel, options: [
      { value: 'live', label: 'Live', title: 'The live event record' },
      { value: 'rehearsal', label: 'Rehearsal', title: 'A separate practice record. Nothing here reaches the live event.' }
    ], onChange: v => setChannel(v) });
    const conn = el('span', 'conn sg-conn connecting', { role: 'status', text: 'Connecting…' });
    right.append(dot, sw, reh, chSeg, conn);
    // sign-polish-2026-11-30 (E1): one Sign bar. Sign's menus, Design | Show (openlive-signing-live.js puts it in
    // .sg-bar-mode), the project, Live | Rehearsal, the On air chip, Screens and Export (buildToolbar moves them here)
    // and the connection, in one row; openlive-signing.css orders them. The toolbar row under it is Design's tools.
    const mb = root.querySelector('#menubar');
    if (mb && !mb.querySelector(':scope > .sg-bar-mode')) mb.insertBefore(el('div', 'sg-bar-mode', { role: 'group', 'aria-label': 'Layout' }), right);
    if (mb && !mb.querySelector(':scope > .sg-bar-spacer')) mb.insertBefore(el('span', 'sg-bar-spacer'), right);
  }
  function openProjectMenu(anchor) {
    const items = projectsCache.slice(0, 8).map(p => ({
      label: p.title || p.id, detail: (p.total ? (p.signed || 0) + ' of ' + p.total + ' signed' : 'No signatories'),
      checked: !!(project && p.id === project.id), run: () => openProject(p.id, { channel: 'live' })
    }));
    if (!items.length) items.push({ header: 'No projects yet' });
    items.push({ sep: true },
      { label: 'New project…', cmd: 'project.new' },
      { label: 'Open…', cmd: 'project.open', kbd: 'Ctrl+O' },
      { label: 'Duplicate…', cmd: 'project.duplicate' },
      { label: 'Archived', sub: () => archivedItems() });
    const m = menu(anchor, items, { align: 'right', className: 'sg-project-menu' });
    listProjects().then(() => {}, () => {});
    if (!archivedCache) listProjects({ archived: true }).then(l => { archivedCache = l; setTimeout(() => { archivedCache = null; }, 15000); }, () => {});
    return m;
  }
  let archivedCache = null;
  function archivedItems() {
    if (!archivedCache) {
      listProjects({ archived: true }).then(l => { archivedCache = l; setTimeout(() => { archivedCache = null; }, 15000); }).catch(() => { archivedCache = []; });
      return [{ header: 'Loading…' }];
    }
    if (!archivedCache.length) return [{ header: 'No archived projects' }];
    return archivedCache.map(p => ({ label: 'Restore ' + (p.title || p.id), run: () => restoreProject(p.id) }));
  }

  /* ================================================================ chrome: toolbar */
  const TB = {};
  function tbSep() { return el('span', 'sg-tb-sep', { role: 'separator', 'aria-orientation': 'vertical' }); }
  function buildToolbar() {
    const bar = root.querySelector('.sg-toolbar');
    bar.replaceChildren();
    const tools = el('div', 'sg-tb-group sg-tb-joined sg-tools', { role: 'group', 'aria-label': 'Tools' });
    const toolBtn = (t, ic, label, k) => {
      const b = button({ icon: ic, label, sq: true, toolbar: true, kbd: k, pressed: tool === t, onClick: () => setTool(t) });
      b.dataset.tool = t; tools.append(b); return b;
    };
    TB.tools = [toolBtn('select', 'select', 'Select', 'V'), toolBtn('hand', 'pan', 'Hand', 'H'), toolBtn('text', 'text', 'Text', 'T'), toolBtn('field', 'edit', 'Signature field', 'F')];
    const shapeBtn = button({ icon: 'frame', label: 'Rectangle', sq: true, toolbar: true, kbd: 'R', pressed: false, onClick: () => setTool(view.shape || 'rect') });
    shapeBtn.dataset.tool = 'shape';
    const shapeCaret = el('button', 'btn sg-tb sg-caret-btn', { type: 'button', title: 'Shapes', 'aria-label': 'Choose a shape', 'aria-haspopup': 'menu', 'data-sg-menu-anchor': '' }, caret());
    shapeCaret.addEventListener('click', () => menu(shapeCaret, [
      { label: 'Rectangle', kbd: 'R', checked: view.shape === 'rect', run: () => { setView({ shape: 'rect' }); setTool('rect'); } },
      { label: 'Ellipse', kbd: 'O', checked: view.shape === 'ellipse', run: () => { setView({ shape: 'ellipse' }); setTool('ellipse'); } },
      { label: 'Line', kbd: 'L', checked: view.shape === 'line', run: () => { setView({ shape: 'line' }); setTool('line'); } }
    ]));
    tools.append(shapeBtn, shapeCaret);
    TB.shape = shapeBtn;
    TB.shapeCaret = shapeCaret;

    const hist = el('div', 'sg-tb-group', { role: 'group', 'aria-label': 'History' });
    TB.undo = button({ icon: 'undo', label: 'Undo', sq: true, toolbar: true, onClick: () => run('edit.undo') });
    TB.redo = button({ icon: 'redo', label: 'Redo', sq: true, toolbar: true, onClick: () => run('edit.redo') });
    hist.append(TB.undo, TB.redo);

    const snap = el('div', 'sg-tb-group sg-tb-joined', { role: 'group', 'aria-label': 'Snapping' });
    TB.snap = button({ icon: 'snap', label: 'Snapping', sq: true, toolbar: true, kbd: "Ctrl+'", pressed: view.snap, onClick: () => run('view.snap') });
    const snapCaret = el('button', 'btn sg-tb sg-caret-btn', { type: 'button', title: 'Snapping and guides', 'aria-label': 'Snapping and guides options', 'aria-haspopup': 'menu', 'data-sg-menu-anchor': '' }, caret());
    snapCaret.addEventListener('click', () => menu(snapCaret, [
      { label: 'Page edges and centre', cmd: 'view.snap.page', check: true },
      { label: 'Guides and print margin', cmd: 'view.snap.guides', check: true },
      { label: 'Other fields and layers', cmd: 'view.snap.objects', check: true },
      { label: 'Equal spacing', cmd: 'view.snap.spacing', check: true },
      { sep: true },
      { label: 'Show guides', cmd: 'view.guides', check: true, kbd: 'Ctrl+;' },
      { label: 'Print margin', cmd: 'view.margin', check: true },
      { label: 'Rulers', cmd: 'view.rulers', check: true, kbd: 'Shift+R' },
      { label: 'Field numbers', cmd: 'view.fieldNumbers', check: true }
    ]));
    snap.append(TB.snap, snapCaret);

    const zoom = el('div', 'sg-tb-group sg-zoom', { role: 'group', 'aria-label': 'Zoom' });
    TB.zoomOut = button({ icon: 'minus', label: 'Zoom out', sq: true, toolbar: true, kbd: 'Ctrl+−', onClick: () => run('zoom.out') });
    TB.zoomIn = button({ icon: 'plus', label: 'Zoom in', sq: true, toolbar: true, kbd: 'Ctrl+=', onClick: () => run('zoom.in') });
    TB.zoom = el('input', 'sg-zoom-field', { type: 'text', inputmode: 'decimal', 'aria-label': 'Zoom', title: 'Zoom. 100 % is actual size.', spellcheck: 'false', autocomplete: 'off', 'data-sg-menu-anchor': '' });
    TB.zoom.addEventListener('mousedown', () => {
      if (TB.zoom.disabled) return;
      setTimeout(() => menu(TB.zoom, [
        { label: 'Fit page', cmd: 'zoom.fit', kbd: 'Shift+1' },
        { label: 'Fit width', cmd: 'zoom.width' },
        { sep: true },
        { label: '50 %', cmd: 'zoom.set', arg: 50 },
        { label: '100 % actual size', cmd: 'zoom.actual', kbd: 'Shift+0' },
        { label: '200 %', cmd: 'zoom.set', arg: 200 },
        { sep: true },
        { label: 'Selection', cmd: 'zoom.selection', kbd: 'Shift+2' }
      ], { focus: false }), 0);
    });
    TB.zoom.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); const v = parseFloat(TB.zoom.value); closeMenus(doc); if (v > 0) run('zoom.set', Math.max(5, Math.min(1600, v))); paintZoom(); TB.zoom.select(); }
      else if (e.key === 'Escape') { paintZoom(); TB.zoom.blur(); }
    });
    TB.zoom.addEventListener('blur', paintZoom);
    zoom.append(TB.zoomOut, TB.zoom, TB.zoomIn);

    TB.docChip = button({ icon: 'file', label: '—', toolbar: true, caret: true, className: 'sg-doc-chip', title: 'Document size. Opens Inspector › Design › Document.',
      onClick: () => revealInspector({ tab: 'design', section: 'document', flash: true }) });
    // Templates gallery (openlive-signing-gallery.js): any design as a new page, a replacement page or a new project.
    TB.templates = button({ icon: 'layers', label: 'Templates', toolbar: true, kbd: 'Ctrl+Shift+G', title: 'Templates', className: 'sg-collapse-1 sg-tb-templates', onClick: () => run('gallery.open') });

    TB.band = el('button', 'sg-pgm-band', { type: 'button', title: 'On air. Click to show the scene in the strip.' });
    TB.band.addEventListener('click', () => { const st = state(); const sc = st && M.liveScene(st); if (has('scenes.reveal')) run('scenes.reveal', { scene: sc && sc.id }); });

    const live = el('div', 'sg-tb-group sg-live-tools', { role: 'group', 'aria-label': 'Live tools' });
    TB.guest = button({ icon: 'screen', label: 'Guest screen', toolbar: true, title: 'Guest screen: open the guest signing window for this project and channel, or bring it to the front', primary: true, className: 'sg-collapse-1 sg-tb-guest', onClick: () => run('show.guest') });
    // sign-polish-2026-11-30 (E1): Screens, in place of Guest screen and Output here and of the Outputs column in Show:
    // every screen on one line with where it is now (screensMenu). Export opens a short menu: PDF, PNG and ZIP open the
    // export settings with that format chosen, Print… prints (Ctrl+P), Export settings… is Ctrl+Shift+E as before.
    TB.output = button({ icon: 'playback', label: 'Output', toolbar: true, primary: true, caret: true, className: 'sg-collapse-2 sg-tb-screens',
      title: 'Output: the audience screen, the guest screen, tablets and phones, several screens and the programme output' });
    TB.output.dataset.sgMenuAnchor = '';
    TB.output.addEventListener('click', () => menu(TB.output, screensMenu(), { align: 'right', className: 'sg-screens-menu' }));
    TB.export = button({ icon: 'export', label: 'Export', toolbar: true, primary: true, caret: true, className: 'sg-tb-export',
      title: 'Export or print the pages (Ctrl+Shift+E: export settings · Ctrl+P: print)' });
    TB.export.dataset.sgMenuAnchor = '';
    TB.export.addEventListener('click', () => menu(TB.export, exportMenu(), { align: 'right' }));
    live.append(TB.guest, TB.output, TB.export);                         // sign-polish-2026-11-30 (F): Guest screen is back

    bar.append(tools, tbSep(), hist, tbSep(), snap, tbSep(), zoom, tbSep(), TB.docChip, TB.templates, el('span', 'sg-tb-spacer'));
    // The On air chip, Screens and Export are in the one Sign bar (buildMenubar made its places).
    const mb = root.querySelector('#menubar');
    if (mb) mb.append(TB.band, live); else bar.append(TB.band, tbSep(), live);
  }
  function shapeCaretBtn() { return TB.shapeCaret ? [TB.shapeCaret] : []; }
  /* sign-polish-2026-11-30 (E1): the Screens menu of the one Sign bar. The audience screen's keys as the Output menu had
     them, then the guest screen, tablets and phones, several screens and the programme output, each with where it is
     now. Several screens and All outputs… open the Outputs panel beside the Studio; the rest are Sign's own commands. */
  function screensMenu() {
    const st = state(), ch = chosenDisplay(), look = audienceLook();
    const open = kind => { try { return !!(openedWindow(kind) || presentWindow(kind)); } catch (e) { return false; } };
    const devs = devices(), tablets = devs.filter(d => d.role === 'tablet').length, kiosk = devs.some(d => d.role === 'kiosk');
    const scr = st && st.settings ? st.settings.screens : null, many = scr && Array.isArray(scr.list) ? scr.list.length : Array.isArray(scr) ? scr.length : 0;
    const out = st && st.settings ? st.settings.output : null;
    const outputs = () => { if (has('panel.reveal')) run('panel.reveal', { type: 'signing-live-outputs' }); };
    return [
      { header: 'Audience screen' + (look && look.screens ? ' · open' : open('output') ? ' · open' : '') },
      { label: 'Go to show', cmd: 'show.goToShow', detail: ch ? ch.name : '' },
      { label: 'Open audience screen in a window', cmd: 'show.output' },
      { label: 'Identify audience screens', cmd: 'show.identify' },
      { label: 'Line-up card', cmd: 'show.lineup', check: true },
      { label: 'Blackout audience screens', cmd: 'show.audienceBlackout', check: true },
      { sep: true },
      { label: kiosk || open('guest') ? 'Show guest screen' : 'Open guest screen', cmd: 'show.guest', detail: kiosk ? 'connected' : open('guest') ? 'open' : '' },
      { label: 'Tablets and phones…', detail: tablets ? tablets + ' connected' : '', run: () => revealInspector({ tab: 'show', section: 'devices', flash: true }) },
      { label: 'Several screens…', detail: many ? many + (many === 1 ? ' screen' : ' screens') : 'off', run: outputs },
      { sep: true },
      { label: 'Programme output…', detail: out ? out.w + ' × ' + out.h : '', run: () => revealInspector({ tab: 'show', section: 'output', flash: true }) },
      { label: 'All outputs…', run: outputs },
      { sep: true },
      { label: 'Copy SHOWAVE source settings', cmd: 'show.sourceSettings' },
      { label: 'Copy output link', cmd: 'show.outputUrl' }
    ];
  }
  /* The Export menu: a format opens the export settings with it chosen (Preview… and Export are there), Print… prints the
     same pages (openlive-signing-export.js), Export settings… is the export section itself. */
  function exportMenu() {
    const as = f => () => { const X = SS.Export; let r = false; try { r = X && X.studio && typeof X.studio.openAs === 'function' ? X.studio.openAs(f) : false; } catch (e) { r = false; } if (r === false) run('file.export'); };
    return [
      { label: 'PDF…', run: as('pdf') },
      { label: 'PNG…', run: as('png') },
      { label: 'ZIP…', run: as('zip') },
      { sep: true },
      { label: 'Print…', cmd: 'file.print', kbd: 'Ctrl+P' },
      { sep: true },
      { label: 'Export settings…', cmd: 'file.export', kbd: 'Ctrl+Shift+E' }
    ];
  }
  function paintZoom() {
    if (!TB.zoom || doc.activeElement === TB.zoom) return;
    TB.zoom.value = view.zoom == null ? '—' : Math.round(view.zoom) + ' %';
  }
  function setTool(t) {
    const valid = ['select', 'hand', 'text', 'field', 'rect', 'ellipse', 'line'];
    if (!valid.includes(t)) return;
    if (t === 'rect' || t === 'ellipse' || t === 'line') { if (view.shape !== t) setView({ shape: t }); }
    if (tool === t) return;
    tool = t;
    root.dataset.tool = t;
    emit('tool', t);
    callModules('tool', t);
    refreshToolbar();
  }
  // sign-polish-2026-11-30 (F): the Guest screen key lights while a guest screen is open on this project's channel
  function paintGuestKey() {
    if (!TB.guest) return;
    let open = false; try { open = devices().some(d => d.role === 'kiosk'); } catch (e) { open = false; }
    TB.guest.classList.toggle('is-open', open);
    TB.guest.dataset.open = open ? 'yes' : 'no';
  }
  function refreshToolbar() {
    if (!TB.tools || !root) return;
    const st = state(), canvas = has('zoom.set') || has('zoom.in');
    TB.tools.forEach(b => b.setPressed(b.dataset.tool === tool));
    const shapeOn = tool === 'rect' || tool === 'ellipse' || tool === 'line';
    TB.shape.setPressed(shapeOn);
    const shapeName = { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line' }[view.shape] || 'Rectangle';
    TB.shape.title = shapeName + ' (' + { rect: 'R', ellipse: 'O', line: 'L' }[view.shape || 'rect'] + ')';
    TB.shape.setAttribute('aria-label', shapeName);
    const noProj = st ? false : 'Open or create a project first.';
    [...TB.tools, TB.shape].forEach(b => b.setDisabled(noProj));
    const u = undoStack[undoStack.length - 1], r2 = redoStack[redoStack.length - 1];
    TB.undo.setDisabled(u ? false : 'Nothing to undo');
    if (u) TB.undo.title = 'Undo ' + u.label + ' (Ctrl+Z)';
    TB.redo.setDisabled(r2 ? false : 'Nothing to redo');
    if (r2) TB.redo.title = 'Redo ' + r2.label + ' (Ctrl+Shift+Z)';
    TB.snap.setPressed(!!view.snap);
    const zr = !st ? 'Open or create a project first.' : canvas ? false : 'Needs the Document panel, which is not loaded.';
    [TB.zoomIn, TB.zoomOut].forEach(b => b.setDisabled(zr));
    setDisabled(TB.zoom, zr);
    paintZoom();
    if (st) {
      const di = docInfo(M.pageState(st, pageId)), narrow = (root.clientWidth || global.innerWidth) < 1366;   // the current page's size (sign-page-sizes)
      TB.docChip.setLabel(narrow ? di.label + ' · ' + di.mm : di.label + ' · ' + di.orientation + ' · ' + di.mm + ' · ' + di.dpi + ' dpi');
      TB.docChip.setDisabled(false);
    } else { TB.docChip.setLabel('No document'); TB.docChip.setDisabled('Open or create a project first.'); }
    paintBand();
    const gs = commandState('gallery.open');
    TB.templates.setDisabled(gs.available && gs.enabled ? false : gs.reason || 'Not available.');
    TB.guest.setDisabled(st ? false : 'Open or create a project first.');
    paintGuestKey();
    TB.output.setDisabled(st ? false : 'Open or create a project first.');
    const ex = commandState('file.export');
    TB.export.setDisabled(!st ? 'Open or create a project first.' : ex.enabled ? false : ex.reason || 'Needs the Export panel, which is not loaded.');
    shapeCaretBtn().forEach(b => setDisabled(b, noProj));
  }
  function paintBand() {
    const b = TB.band; if (!b) return;
    const st = state();
    b.replaceChildren();
    const ok = !!(store && store.status.ok);
    b.classList.toggle('is-offline', !!st && !ok);
    if (!st) { b.append(el('span', 'sg-band-empty', { text: project ? 'Connecting…' : 'No project' })); b.disabled = true; return; }
    b.disabled = false;
    if (!ok) { b.append(el('span', 'sg-band-dot'), el('span', 'sg-band-text', { text: 'Offline · Take paused' })); return; }
    const sc = M.liveScene(st);
    if (!sc) { b.append(el('span', 'sg-band-empty', { text: 'Nothing on air' })); return; }
    // sign-polish-2026-11-30 (E1): the On air chip of the one Sign bar: the scene, the page on air and one count.
    b.append(plate('pgm', channel === 'rehearsal' ? 'On air · Rehearsal' : 'On air'), el('span', 'sg-band-scene', { text: sceneLabel(st, sc) }));
    const onPage = M.livePage ? M.livePage(st) : null, everyone = M.list(st).length;
    if (onPage) b.append(el('span', 'sg-band-page', { text: ' · page ' + (M.pageIndex(st, onPage) + 1) }));
    if (everyone) b.append(el('span', 'sg-band-count', { text: ' · ' + M.signedCount(st) + ' of ' + everyone + ' signed' }));
    if (st.session && st.signers[st.session.signerId]) b.append(el('span', 'sg-band-session', { text: ' · ' + M.displayName(st, st.signers[st.session.signerId]) + ' signing' }));
  }

  /* ================================================================ chrome: status line */
  const SB = {};
  function buildStatus() {
    const s = root.querySelector('.sg-status');
    s.replaceChildren();
    const seg2 = (cls, children) => { const n = el('span', 'sg-sb ' + cls, null, children); s.append(n); return n; };
    SB.conn = seg2('sg-sb-conn', [el('span', 'sg-sb-dot'), el('span', 'sg-sb-conn-text', { text: 'Connecting…' })]);
    SB.conn.dataset.state = 'retry';
    SB.save = seg2('sg-sb-save');
    SB.progressText = el('span', 'sg-sb-signed');
    SB.progress = progress(0, { label: 'Signing progress' });
    SB.signed = seg2('sg-sb-progress', [SB.progressText, SB.progress]);
    SB.page = seg2('sg-sb-page');
    SB.pointer = seg2('sg-sb-pointer');
    SB.doc = seg2('sg-sb-doc');
    SB.output = seg2('sg-sb-output');
    s.append(el('span', 'sg-sb-spacer'));
    SB.devices = seg2('sg-sb-devices');
  }
  function lv(label, value) { return [label ? label + ' ' : '', el('span', 'v', { text: value })]; }
  /* The connection the pill and the status line report: the project's live stream when one is open, otherwise
     whether the Signing service answered the project list. -> {state: ok | retry | failed | offline, text, title} */
  function connState() {
    if (project && store) {
      const s = store.status || {}, failed = !!(s.gone || s.unpaired);
      if (s.ok) return { state: 'ok', text: 'Connected', title: s.text || 'Connected to the Signing service' };
      if (failed) return { state: 'failed', text: 'Offline', title: s.text || 'Offline' };
      return { state: 'retry', text: store.rev ? 'Reconnecting…' : 'Connecting…', title: s.text || 'Connecting to the Signing service' };
    }
    if (serviceUp === true) return { state: 'ok', text: 'Connected', title: 'Connected to the Signing service. No project is open.' };
    if (serviceUp === false) return { state: 'failed', text: 'Offline', title: 'The Signing service is not answering. Retrying…' };
    return { state: 'retry', text: 'Connecting…', title: 'Connecting to the Signing service' };
  }
  function refreshStatus() {
    if (!SB.conn || !root) return;
    const st = state(), c = connState();
    SB.conn.dataset.state = c.state;
    SB.conn.querySelector('.sg-sb-conn-text').textContent = c.text;
    SB.conn.title = c.title;
    if (!st) { [SB.save, SB.signed, SB.page, SB.pointer, SB.doc, SB.output, SB.devices].forEach(n => { n.hidden = true; }); return; }
    [SB.save, SB.signed, SB.page, SB.pointer, SB.doc, SB.output, SB.devices].forEach(n => { n.hidden = false; });
    SB.save.replaceChildren(...lv('Saved ·', 'rev ' + store.rev));
    SB.save.title = st.updatedAt ? 'Last change ' + U.time(st.updatedAt) : 'No changes yet';
    const total = M.list(st).length, signed = M.signedCount(st);
    SB.progressText.replaceChildren(...lv('Signed', signed + ' of ' + total));
    SB.progress.setValue(total ? signed / total : 0);
    const i = M.pageIndex(st, pageId);
    SB.page.replaceChildren(...lv('Page', (i + 1) + ' of ' + st.content.pages.length));
    SB.pointer.replaceChildren(...(pointer ? lv('X', units.fmtMm(pointer.x)).concat([' ', ...lv('Y', units.fmtMm(pointer.y) + ' mm')]) : []));
    const di = docInfo(M.pageState(st, pageId));   // the current page's size (sign-page-sizes)
    SB.doc.replaceChildren(el('span', 'v', { text: di.mm }), ' · ', el('span', 'v', { text: di.px }), ' @ ' + di.dpi + ' dpi');
    SB.doc.title = (M.pageSize(M.page(st, pageId)) ? 'This page: ' : 'Document: ') + di.label + ' ' + di.orientation.toLowerCase() + ', ' + units.megapixels(di.pxW, di.pxH) + ' per page';
    const o = st.settings.output;
    SB.output.replaceChildren(...lv('Output', o.w + ' × ' + o.h));
    const devs = devices();
    if (!devs.length) SB.devices.replaceChildren(el('span', 'sg-sb-muted', { text: 'No guest screens' }));
    else SB.devices.replaceChildren(...devs.map(dv => el('span', 'sg-sb-device', { title: dv.title }, [dv.name, el('span', 'sg-sb-device-dot' + (dv.signing ? ' is-signing' : ''))])));
  }
  /* Connected guest screens from presence: [{client, name ('Tablet 1' | 'Guest screen'), role, label, signing}]. */
  function devices() {
    if (!store) return [];
    const st = state(), list = (store.presence || []).filter(p => p.role === 'tablet' || p.role === 'kiosk');
    let t = 0;
    return list.map(p => {
      const tablet = p.role === 'tablet';
      if (tablet) t++;
      return { client: p.client, role: p.role, label: p.label || '', name: tablet ? 'Tablet ' + t : 'Guest screen',
        title: (p.label || (tablet ? 'Signing tablet' : 'Guest screen on this PC')) + (p.ip ? ' · ' + p.ip : ''),
        signing: !!(st && st.session && st.session.client === p.client) };
    });
  }
  function setPointer(pt) {
    pointer = pt && isFinite(pt.x) && isFinite(pt.y) ? { x: pt.x, y: pt.y } : null;
    if (!SB.pointer) return;
    SB.pointer.replaceChildren(...(pointer ? lv('X', units.fmtMm(pointer.x)).concat([' ', ...lv('Y', units.fmtMm(pointer.y) + ' mm')]) : []));
  }

  /* ================================================================ chrome refresh */
  let chromeQueued = false;
  function refreshChrome() {
    if (chromeQueued || !root) return;
    chromeQueued = true;
    (global.requestAnimationFrame || setTimeout)(() => { chromeQueued = false; paintChrome(); });
  }
  function paintChrome() {
    const st = state();
    const name = root.querySelector('.sg-project-name');
    if (name) {
      const t = st ? st.event.title || 'Untitled project' : project ? project.title || project.id : 'No project';
      name.textContent = t;
      name.parentElement.title = t + ' · Projects';
    }
    const chSeg = root.querySelector('.sg-channel');
    if (chSeg) { chSeg.setValue(channel); chSeg.setDisabled(project ? false : 'Open or create a project first.'); }
    const reh = root.querySelector('.sg-rehearsal-badge');
    if (reh) reh.hidden = channel !== 'rehearsal';
    const conn = root.querySelector('.sg-conn');
    if (conn) {
      // SHOWAVE's .conn pill reports the connection, never the project (the switcher names that): with no project open
      // it reports whether the Signing service answered (DESIGN §7.1).
      const c = connState();
      conn.className = 'conn sg-conn' + (c.state === 'ok' ? ' live' : c.state === 'retry' ? ' connecting' : '');
      conn.textContent = c.text;
      conn.title = c.title;
    }
    root.dataset.channel = channel;
    doc.title = (st ? (st.event.title || 'Untitled project') + ' · ' : '') + 'SHOWAVE Sign' + (channel === 'rehearsal' && st ? ' (Rehearsal)' : '');
    paintSync();
    refreshToolbar();
    refreshStatus();
  }

  /* ================================================================ covers (no project, loading, unavailable) */
  function showCovers(kind, message) {
    Object.keys(covers).forEach(r => {
      const c = covers[r];
      c.hidden = false;
      c.dataset.kind = kind;
      c.replaceChildren();
      if (r !== 'document') return;
      if (kind === 'loading') c.append(el('div', 'sg-cover-line', { text: 'Opening ' + (project && project.title || 'the project') + '…' }));
      else if (kind === 'service') c.append(empty({ mark: 'help', title: 'The Signing service is not available', body: message || 'SHOWAVE Sign keeps every project in its own service. It is retrying now.', small: 'Projects are saved on this computer.' }));
      else if (kind === 'gone' || kind === 'unpaired') c.append(empty({ mark: 'help', title: kind === 'gone' ? 'This project is no longer available' : 'Not paired', body: message || '', actions: [button({ label: 'Open…', onClick: () => run('project.open') }), button({ label: 'New project…', primary: true, onClick: () => run('project.new') })] }));
      else if (kind === 'first') c.append(newProjectPanel({ inline: true }));
      else if (kind === 'none') c.append(empty({ mark: 'file', title: projectsCache.length ? 'Open a signing project' : 'Create your first signing project',
        body: 'Certificates, signing ceremonies, and book or product launches.',
        actions: [button({ label: 'New project…', primary: true, onClick: () => run('project.new') }), button({ label: 'Open…', onClick: () => run('project.open'), disabled: projectsCache.length ? false : 'No projects yet' })],
        small: 'Projects are saved on this computer.' }));
    });
  }
  function hideCovers() { Object.keys(covers).forEach(r => { covers[r].hidden = true; covers[r].replaceChildren(); }); }

  /* ================================================================ New project (DESIGN §14.1) */
  const KIND_DEFAULTS = {
    certificate: { label: 'Certificate', preset: 'a4', orientation: 'landscape', template: 'gilded' },
    ceremony: { label: 'Ceremony', preset: 'a3', orientation: 'landscape', template: 'modern' },
    launch: { label: 'Launch', preset: 'a4', orientation: 'portrait', template: 'launch' }
  };
  const PRESET_GROUPS = [
    ['ISO', [['a4', 'A4'], ['a3', 'A3'], ['a5', 'A5'], ['a2', 'A2']]],
    ['US', [['letter', 'Letter'], ['tabloid', 'Tabloid']]],
    ['Frames', [['frame8x10', '8 × 10 in'], ['frame11x14', '11 × 14 in']]],
    ['Other', [['square30', 'Square'], ['poster', 'Poster'], ['custom', 'Custom']]]
  ];
  const START_FROM = [['gilded', 'Gilded'], ['guilloche', 'Security'], ['modern', 'Modern'], ['launch', 'Launch cover'], ['blank', 'Blank'],
    ['gallery', 'A template…'], ['artwork', 'Your artwork…'], ['document', 'A PDF or PowerPoint…']];
  // Start-from choices that create a blank page 1 and fill it after the project opens (import or the Templates gallery).
  const AFTER_OPEN = { gallery: true, artwork: true, document: true };
  /* "Your artwork…" and "A PDF or PowerPoint…" open the file chooser at once (the Library's own import lists).
     The chosen file waits in the form and is handed to file.import when the project is created. */
  const START_FILES = {
    artwork: { kind: 'image', accept: 'image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp,.avif', desktop: 'image' },
    document: { kind: 'document', accept: '.pdf,application/pdf,.pptx,.ppsx,.pptm,.ppsm', desktop: 'files' }
  };
  /* Which start a chosen file is, whatever chip asked for it: 'artwork' (an image), 'document' (PDF, PowerPoint), or
     null when Sign imports neither as a page. */
  function startFileKind(file) {
    const ext = ((/\.([^.\\/]+)$/.exec(String(file && file.name || '')) || [])[1] || '').toLowerCase(), type = String(file && file.type || '').toLowerCase();
    if (ext === 'pdf' || type === 'application/pdf' || ['pptx', 'ppsx', 'pptm', 'ppsm'].includes(ext)) return 'document';
    if (/^image\//.test(type) || ['png', 'jpg', 'jpeg', 'jfif', 'pjpeg', 'jpe', 'webp', 'gif', 'svg', 'bmp', 'avif', 'ico', 'tif', 'tiff', 'heic', 'heif'].includes(ext)) return 'artwork';
    return null;
  }
  /* The file chooser for a start file: the desktop's native picker (original files from this computer) when SHOWAVE
     offers it, else a file input (this runs inside the click that asked, so a browser opens it).
     -> Promise<File | {name, size, type, read()} | null>. A desktop file is read when it is first needed and once only:
     the preview and the import share the bytes. null: the chooser was cancelled. */
  function chooseStartFile(which) {
    const S = START_FILES[which], D = global.OpenLiveDesktop;
    if (D && typeof D.selectOriginalFiles === 'function') {
      return Promise.resolve().then(() => D.selectOriginalFiles({ kind: S.desktop })).then(r => {
        if (!r || r.canceled || r.cancelled) return null;
        if (r.error) throw new Error(r.error);
        const rec = (Array.isArray(r.files) ? r.files : [])[0];
        if (!rec) return null;
        let bytes = null;
        return { name: rec.name || 'file', size: rec.size || 0, type: rec.type || '', lastModified: rec.lastModified || Date.now(), desktop: true,
          read() {
            if (!bytes) {
              bytes = fetch(rec.url, { cache: 'no-store' }).then(x => {
                if (!x.ok) throw new Error('SHOWAVE could not read ' + rec.name + ' (' + x.status + ').');
                return x.blob();
              }).then(b => new File([b], rec.name, { type: rec.type || b.type || '', lastModified: rec.lastModified || Date.now() }));
              bytes.catch(() => { bytes = null; });
            }
            return bytes;
          } };
      });
    }
    return new Promise(resolve => {
      doc.querySelectorAll('.sg-np-file-input').forEach(n => n.remove());
      const input = el('input', 'sg-np-file-input', { type: 'file', accept: S.accept, tabindex: '-1', 'aria-hidden': 'true',
        style: { position: 'fixed', left: '-9999px', width: '1px', height: '1px', opacity: '0' } });
      let done = false;
      const finish = file => { if (done) return; done = true; input.remove(); resolve(file || null); };
      input.addEventListener('change', () => finish((input.files || [])[0]));
      input.addEventListener('cancel', () => finish(null));
      doc.body.append(input);
      input.click();
    });
  }
  function presetDims(id, orientation) {
    const p = SS.DOC_PRESETS.find(x => x.id === id);
    if (!p) return null;
    const lo = Math.min(p.w, p.h), hi = Math.max(p.w, p.h);
    return orientation === 'landscape' ? { w: hi, h: lo } : { w: lo, h: hi };
  }
  function longDate(d) {
    try { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; }
  }
  function cssVar(name, fallback, node) {
    try { const v = getComputedStyle(node || doc.documentElement).getPropertyValue(name).trim(); return v || fallback; } catch (e) { return fallback; }
  }
  /* The draft project: everything the New project form edits. */
  function draftState(f) {
    const st = SS.defaultState(f.kind, f.title || 'Untitled project');
    st.event = Object.assign(st.event, { title: f.title || 'Untitled project', org: f.org || '', venue: f.venue || '', date: f.date || '' });
    st.doc = { preset: f.preset, w: f.w, h: f.h, orientation: f.w >= f.h ? 'landscape' : 'portrait', dpi: f.dpi };
    const first = st.content.pages[0];
    const tpl = AFTER_OPEN[f.template] ? 'blank' : f.template;
    const page = SS.templatePage(st, tpl);
    page.id = first.id;
    if (tpl === 'blank') page.name = 'Page 1';
    st.content.pages[0] = page;
    // SS.defaultState puts the Welcome card (which shows page 1 as a book) on air. A new project starts with
    // nothing on air instead, so Lock on air does not block designing it; the operator takes Welcome when ready.
    st.settings.scene = null;
    st.cue = null;
    // One scene per page, and a Signing scene that follows whoever is signing (sign-scenes-pages-2026-11-23): a new project
    // starts with Signing and the scene of page 1. The ready-made Welcome and Showcase are no longer made (the user, of
    // Welcome: "i just hate that design"); a title card or a showcase is one + Scene away.
    st.scenes = [SS.newScene('signing', { name: 'Signing', page: first.id, follow: true }), SS.newScene('signing', { name: page.name || 'Page 1', page: first.id })];
    return st;
  }
  function drawPagePreview(canvas, st, box, o) {
    o = o || {};
    const dpr = Math.min(3, global.devicePixelRatio || 1);
    const W = box.w, H = box.h;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const page = st.content.pages[0], d = st.doc;
    const callouts = o.callouts, pad = callouts ? 22 : 10;
    // True relative scale against an A4 ghost in the same orientation.
    const a4 = d.w >= d.h ? { w: 297, h: 210 } : { w: 210, h: 297 };
    const spanW = callouts ? Math.max(d.w, a4.w) : d.w, spanH = callouts ? Math.max(d.h, a4.h) : d.h;
    const k = Math.min((W - pad * 2) / spanW, (H - pad * 2 - (callouts ? 4 : 0)) / spanH);
    const pw = d.w * k, ph = d.h * k;
    const x0 = Math.round((W - pw) / 2 - (callouts ? 6 : 0)), y0 = Math.round((H - ph) / 2 - (callouts ? 6 : 0));
    const rect = { x: x0, y: y0, w: pw, h: ph };
    if (callouts) {
      const gw = a4.w * k, gh = a4.h * k;
      ctx.save();
      ctx.strokeStyle = cssVar('--n600', '#424344'); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.strokeRect(Math.round(x0 + (pw - gw) / 2) + 0.5, Math.round(y0 + (ph - gh) / 2) + 0.5, Math.round(gw), Math.round(gh));
      ctx.restore();
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
    ctx.fillStyle = page.bg || '#FFFFFF'; ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
    try { SS.compose.renderPage(ctx, st, page, rect, {}, { darkness: 0 }); } catch (e) { /* preview only */ }
    if (o.image) {
      // The chosen template's thumbnail or the chosen artwork (a small bitmap), contained in the page: it fills the
      // page when the shapes agree and sits inside it when they differ, as the import places it.
      const iw = o.image.width, ih = o.image.height, s = iw > 0 && ih > 0 ? Math.min(pw / iw, ph / ih) : 0;
      if (s) try {
        ctx.save(); ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(o.image, rect.x + (pw - iw * s) / 2, rect.y + (ph - ih * s) / 2, iw * s, ih * s);
        ctx.restore();
      } catch (e) { ctx.restore(); }
    } else if (o.placeholder) {
      ctx.save();
      ctx.strokeStyle = 'rgba(27,35,51,.28)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
      const ins = Math.min(pw, ph) * 0.12;
      ctx.strokeRect(rect.x + ins + 0.5, rect.y + ins + 0.5, pw - ins * 2, ph - ins * 2);
      ctx.fillStyle = 'rgba(27,35,51,.55)'; ctx.font = '600 ' + Math.max(8, Math.min(11, pw / 14)) + 'px ' + SS.FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(o.placeholder, rect.x + pw / 2, rect.y + ph / 2);
      ctx.restore();
    }
    if (callouts) {
      ctx.save();
      const ink = cssVar('--n500', '#A2A3A5');
      ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 1;
      ctx.font = '500 9px ' + SS.FONT; ctx.textBaseline = 'middle';
      const by = Math.round(y0 + ph + 9) + 0.5;
      ctx.beginPath(); ctx.moveTo(x0, by); ctx.lineTo(x0 + pw, by); ctx.moveTo(x0 + 0.5, by - 3); ctx.lineTo(x0 + 0.5, by + 3); ctx.moveTo(x0 + pw - 0.5, by - 3); ctx.lineTo(x0 + pw - 0.5, by + 3); ctx.stroke();
      const wl = units.fmtMmShort(d.w) + ' mm', tw = ctx.measureText(wl).width + 8;
      ctx.clearRect(x0 + pw / 2 - tw / 2, by - 6, tw, 12);
      ctx.textAlign = 'center'; ctx.fillText(wl, x0 + pw / 2, by + 0.5);
      const bx = Math.round(x0 + pw + 9) + 0.5;
      ctx.beginPath(); ctx.moveTo(bx, y0); ctx.lineTo(bx, y0 + ph); ctx.moveTo(bx - 3, y0 + 0.5); ctx.lineTo(bx + 3, y0 + 0.5); ctx.moveTo(bx - 3, y0 + ph - 0.5); ctx.lineTo(bx + 3, y0 + ph - 0.5); ctx.stroke();
      const hl = units.fmtMmShort(d.h) + ' mm';
      ctx.save(); ctx.translate(bx, y0 + ph / 2); ctx.rotate(-Math.PI / 2);
      const th = ctx.measureText(hl).width + 8;
      ctx.clearRect(-th / 2, -6, th, 12); ctx.fillText(hl, 0, 0.5); ctx.restore();
      ctx.restore();
    }
  }
  /* The New project form. inline: rendered in the empty Document column (first run); otherwise inside a dialog. */
  function newProjectPanel(o) {
    o = o || {};
    /* pack: the template pack chosen in the Templates row or in Templates (All templates…). files: what the file
       chooser gave for "Your artwork…" and "A PDF or PowerPoint…". They stay while another start is tried, and
       Create project (createProject) starts the project from the one that is chosen. */
    const f = { kind: 'certificate', title: '', org: '', venue: '', date: longDate(new Date()), preset: 'a4', w: 297, h: 210, dpi: 300, template: 'gilded', lock: true,
      pack: null, files: { artwork: null, document: null } };
    let busy = false, disposed = false;
    // The Templates gallery (openlive-signing-gallery.js) brings the row of designs, the dialog in pick mode and the
    // previews. Without it the form is as it was: "A template…" opens Templates after the project is created.
    const gallery = Studio.module ? Studio.module('gallery') : null, tpl = gallery && typeof gallery.row === 'function' ? gallery : null;
    // What the Document preview holds, small: the chosen template's thumbnail and the chosen artwork (never a
    // full-size decode). art: {file, w, h, bmp, failed}.
    const shown = { key: null, bmp: null, token: 0 };
    let art = null, artToken = 0;
    const card = el('div', 'dialog sg-newproject' + (o.inline ? ' is-inline' : ''), { role: o.inline ? 'region' : null, 'aria-label': 'New project' });
    const left = el('div', 'sg-np-col sg-np-left'), right = el('div', 'sg-np-col sg-np-right');
    // Kind cards with engine-drawn previews.
    const kinds = el('div', 'sg-np-kinds', { role: 'radiogroup', 'aria-label': 'What are you making' });
    const kindCanvases = {};
    Object.keys(KIND_DEFAULTS).forEach(k => {
      const cv = el('canvas', '', { 'data-preserve-typography': '', 'aria-hidden': 'true' });
      kindCanvases[k] = cv;
      const b = el('button', 'sg-np-kind', { type: 'button', role: 'radio', 'data-kind': k, 'aria-checked': String(k === f.kind) }, [
        el('span', 'sg-thumb sg-np-kind-thumb', null, cv), el('span', 'sg-np-kind-label', { text: k === 'certificate' ? 'Award' : KIND_DEFAULTS[k].label })]);
      b.addEventListener('click', () => setKind(k));
      kinds.append(b);
    });
    kinds.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const ks = Object.keys(KIND_DEFAULTS), i = ks.indexOf(f.kind), n = ks[(i + (e.key === 'ArrowRight' ? 1 : ks.length - 1)) % ks.length];
      setKind(n); kinds.querySelector('[data-kind="' + n + '"]').focus();
    });
    // sign-polish-2026-11-30 (D): what you are making shapes SHOWAVE's own designs and a blank page; with a template,
    // the template decides the design and the paper, so the question folds away.
    const kindBox = el('div', 'sg-np-kindbox', null, [el('div', 'sg-np-label', { text: 'What are you making' }), kinds]);
    const syncKindBox = () => { kindBox.style.display = f.template === 'gallery' ? 'none' : ''; };
    const titleIn = text({ value: f.title, placeholder: 'Board Charter 2026', onInput: v => { f.title = v; paint(); } });
    titleIn.setAttribute('autofocus', '');
    const orgIn = text({ value: f.org, placeholder: 'Organisation', onInput: v => { f.org = v; paint(); } });
    const dateIn = text({ value: f.date, placeholder: '14 November 2026', onInput: v => { f.date = v; paint(); } });
    const venueIn = text({ value: f.venue, placeholder: 'Venue', onInput: v => { f.venue = v; paint(); } });
    const tplRow = el('div', 'sg-np-chips', { role: 'radiogroup', 'aria-label': 'Start from' });
    const tplChips = START_FROM.map(([id, label]) => {
      const c = chip(label, { on: id === f.template, onClick: () => setStart(id) });
      c.dataset.template = id;
      c.title = id === 'artwork' ? 'Start from an image of your own. Choose the file now: the document takes its proportions'
        : id === 'document' ? 'Start from a PDF or PowerPoint. Choose the file now, and its pages after the project is created'
          : id === 'gallery' ? (tpl ? 'Start from one of your template packs: choose it in Templates below, or see them all' : 'Create the project, then choose a design from Templates for page 1')
          : (SS.TEMPLATES[id] || {}).detail || '';
      tplRow.append(c);
      return c;
    });
    // The template packs on this computer, right under the chips: one choice across the built-in designs and the packs.
    const packRow = tpl ? tpl.row({ onChoose: (it, how) => choosePack(it, how) }) : null;
    // sign-polish-2026-11-30 (D): one start question first (where the page comes from, your templates right under
    // it), then the details. It was three questions with the templates last and smallest.
    left.append(el('div', 'sg-np-label', { text: 'Start from' }), tplRow);
    if (packRow) left.append(packRow.el);
    left.append(
      el('div', 'sg-np-fields', null, [
        row('Title', titleIn),
        row('Organisation', orgIn),
        el('div', 'sg-np-pair', null, [row('Date', dateIn), row('Venue', venueIn, { className: 'is-compact' })])
      ]),
      kindBox);
    syncKindBox();

    // Document size.
    const presetChips = {};
    const groups = el('div', 'sg-np-presets');
    PRESET_GROUPS.forEach(([g, list]) => {
      const r = el('div', 'sg-np-preset-row', null, [el('span', 'sg-np-preset-group', { text: g })]);
      list.forEach(([id, label]) => {
        const c = chip(label, { onClick: () => setPreset(id) });
        const p = SS.DOC_PRESETS.find(x => x.id === id);
        c.title = p ? p.label.replace(/ x /g, ' × ') + ' · ' + p.detail.replace(/ x /g, ' × ') : 'Enter your own size';
        presetChips[id] = c; r.append(c);
      });
      groups.append(r);
    });
    const wIn = number({ value: f.w, unit: 'mm', min: SS.DOC_LIMITS.min, max: SS.DOC_LIMITS.max, ariaLabel: 'Width', onCommit: v => setDims(v, null) });
    const hIn = number({ value: f.h, unit: 'mm', min: SS.DOC_LIMITS.min, max: SS.DOC_LIMITS.max, ariaLabel: 'Height', onCommit: v => setDims(null, v) });
    const link = linked(wIn, hIn, { locked: f.lock, title: 'Keep proportions', onToggle: v => { f.lock = v; } });
    const orient = seg({ ariaLabel: 'Orientation', value: 'landscape', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }],
      onChange: v => { if ((v === 'landscape') !== (f.w >= f.h) && f.w !== f.h) { const t = f.w; f.w = f.h; f.h = t; } paint(); } });
    const dpi = seg({ ariaLabel: 'Resolution in dots per inch', value: 300, options: SS.DOC_LIMITS.dpi.map(v => ({ value: v, label: String(v), title: v + ' dpi' })), onChange: v => { f.dpi = +v; paint(); } });
    const pv = el('canvas', 'sg-np-preview-canvas', { 'data-preserve-typography': '', role: 'img', 'aria-label': 'Document preview' });
    const readout = el('div', 'sg-np-readout');
    // Under the preview: the template or file the project starts from, its key, and what it means for the document.
    const startName = el('span', 'sg-np-start-name');
    const startKey = button({ label: 'Choose a file…', small: true, className: 'sg-np-start-key', onClick: () => { if (startKey.run) startKey.run(); } });
    const startNote = el('div', 'sg-np-start-note');
    const startBox = el('div', 'sg-np-start', { hidden: true }, [el('div', 'sg-np-start-line', null, [startName, startKey]), startNote]);
    const linkBtn = link.querySelector('.sg-link');
    right.append(
      el('div', 'sg-np-label', { text: 'Document' }), groups,
      el('div', 'sg-np-size', null, [el('span', 'sg-np-size-label', { text: 'W' }), wIn, el('span', 'sg-np-size-x', { text: '×' }), el('span', 'sg-np-size-label', { text: 'H' }), hIn, linkBtn]),
      el('div', 'sg-np-size', null, [orient, el('span', 'sg-np-dpi-label', { text: 'DPI' }), dpi]),
      el('div', 'sg-np-preview', null, pv), readout, startBox);
    // link.querySelector moved the toggle; keep the linked behaviour on the fields we placed.
    const body = el('div', 'sg-np-body', null, [left, right]);
    const hint = el('span', 'sg-dlg-hint', { text: 'Creates the Signing scene and one scene for each page. You can change everything later.' });
    const cancel = button({ label: 'Cancel', className: 'sg-dlg-btn', onClick: () => o.onCancel && o.onCancel() });
    const create = button({ label: 'Create project', primary: true, className: 'sg-dlg-btn', onClick: () => submit() });
    const foot = el('div', 'btnrow sg-dlg-foot', null, [hint, o.inline ? null : cancel, create]);
    if (o.inline) {
      card.append(el('div', 'fw-title', null, el('span', 'sg-dlg-title', { text: 'New project' })), body, foot);
    } else card.append(body, foot);

    /* The document follows the chosen artwork's shape while that artwork is the start (the import matches it). */
    const artShape = () => f.template === 'artwork' && !!art && art.file === f.files.artwork && art.w > 0 && art.h > 0;
    function setKind(k) {
      f.kind = k;
      const d = KIND_DEFAULTS[k];
      // A start the operator chose (a template pack, their artwork, a PDF or PowerPoint) stays, and so does the size
      // it gave the document. A built-in design follows the kind, as before.
      if (!((f.template === 'gallery' && f.pack) || artShape())) { f.preset = d.preset; const dims = presetDims(d.preset, d.orientation); f.w = dims.w; f.h = dims.h; }
      if (!AFTER_OPEN[f.template]) f.template = d.template;
      paint();
    }
    function setPreset(id) {
      f.preset = id;
      if (id !== 'custom') { const dims = presetDims(id, f.w >= f.h ? 'landscape' : 'portrait'); f.w = dims.w; f.h = dims.h; }
      else wIn.input.focus();
      paint();
    }
    function setDims(w, h) {
      const a = f.w / f.h, lock = f.lock || artShape();
      if (w != null) { f.w = w; if (lock) f.h = Math.max(SS.DOC_LIMITS.min, Math.min(SS.DOC_LIMITS.max, Math.round(w / a * 10) / 10)); }
      if (h != null) { f.h = h; if (lock) f.w = Math.max(SS.DOC_LIMITS.min, Math.min(SS.DOC_LIMITS.max, Math.round(h * a * 10) / 10)); }
      const match = SS.DOC_PRESETS.find(p => (Math.abs(p.w - f.w) < 2 && Math.abs(p.h - f.h) < 2) || (Math.abs(p.h - f.w) < 2 && Math.abs(p.w - f.h) < 2));
      f.preset = match ? match.id : 'custom';
      if (match) { const dims = presetDims(match.id, f.w >= f.h ? 'landscape' : 'portrait'); f.w = dims.w; f.h = dims.h; }
      paint();
    }

    /* ---- Start from: a template pack, your artwork, a PDF or PowerPoint ---- */
    /* A Start from chip. A built-in design is simply chosen. A template, your artwork and a PDF or PowerPoint need one
       more choice, so the chip asks for it at once when there is none yet: Templates (pick mode) or the file chooser.
       Cancelling keeps the chip chosen, and Create project then asks after the project is created, as before. */
    function setStart(id) {
      f.template = id; f.templateTouched = true;
      syncKindBox();
      if (id === 'gallery') { if (f.pack) usePackSize(); else if (packRow) packRow.pickAll(); }
      else if (START_FILES[id] && !f.files[id]) pickFile(id);
      paint();
    }
    /* A template pack was chosen: a card in the row, or Use this template in Templates. The document takes the
       design's own size and orientation. The operator can still change it: the design is then fitted inside the page. */
    function choosePack(it, how) {
      if (!it) { if (how && how.gone && f.pack) { f.pack = null; paint(); } return; }
      f.pack = it; f.template = 'gallery'; f.templateTouched = true;
      syncKindBox();
      usePackSize();
      paint();
      const d = it.meta && it.meta.doc;
      announce(it.name + ' chosen.' + (d && d.w > 0 && d.h > 0 ? ' The document is now ' + tpl.sizeWords(d, true) + '.' : ''));
    }
    function usePackSize() {
      const d = f.pack && f.pack.meta && f.pack.meta.doc;
      if (!tpl || !d || !(d.w > 0) || !(d.h > 0)) return;
      const p = tpl.presetFor(d);
      f.preset = p.preset; f.w = p.w; f.h = p.h;
    }
    /* The file chooser, for the chip that asked. The file may be the other kind (a PDF chosen under Your artwork…):
       it is taken for what it is, and its chip is chosen. */
    function pickFile(which) {
      chooseStartFile(which).then(file => {
        if (disposed) return;
        if (!file) { paint(); return; }
        const kind = startFileKind(file);
        if (!kind) { toast(file.name + ' is not an image, a PDF or a PowerPoint (.pptx).', { kind: 'warn' }); paint(); return; }
        f.files[kind] = file; f.template = kind; f.templateTouched = true;
        if (kind === 'artwork') readArtwork(file);
        paint();
        announce(file.name + ' chosen.');
      }, e => { if (!disposed) toast(e && e.message || 'The file picker failed.', { kind: 'error' }); });
    }
    /* The chosen artwork, small. probe reads its size from the file and decodes it off the main thread into a
       thumbnail of 360 px at most; only that thumbnail is drawn in the Document preview. Nothing is kept at full size. */
    function readArtwork(file) {
      const token = ++artToken;
      if (art && art.bmp) try { art.bmp.close(); } catch (e) { /* closed */ }
      art = { file, w: 0, h: 0, bmp: null, failed: false };
      Promise.resolve(typeof file.read === 'function' ? file.read() : file)
        .then(blob => probe(blob, 'image'))
        .then(pr => pr && pr.thumb && typeof global.createImageBitmap === 'function'
          ? global.createImageBitmap(pr.thumb).then(bmp => ({ w: pr.w, h: pr.h, bmp }), () => ({ w: pr.w, h: pr.h, bmp: null }))
          : { w: pr && pr.w || 0, h: pr && pr.h || 0, bmp: null })
        .then(got => {
          if (disposed || token !== artToken) { if (got.bmp) got.bmp.close(); return; }
          art = { file, w: got.w, h: got.h, bmp: got.bmp, failed: !(got.w > 0 && got.h > 0) };
          paint();
          if (artShape()) announce('The document takes the proportions of ' + file.name + '.');
        }, () => {
          // No preview here: the import reads the file itself and says what is wrong with it.
          if (disposed || token !== artToken) return;
          art = { file, w: 0, h: 0, bmp: null, failed: true };
          paint();
        });
    }
    /* The document takes the artwork's proportions, the way the import sets them (Library › match the document): the
       long side stays, and a size within 2 mm of a preset becomes that preset. */
    function useArtShape() {
      if (!artShape()) return;
      const L = SS.DOC_LIMITS, a = art.w / art.h, long = Math.max(f.w, f.h), fit = v => Math.max(L.min, Math.min(L.max, Math.round(v * 10) / 10));
      let w = fit(a >= 1 ? long : long * a), h = fit(a >= 1 ? long / a : long);
      const near = (x, y) => Math.abs(x - y) <= 2;
      const p = SS.DOC_PRESETS.find(x => (near(x.w, w) && near(x.h, h)) || (near(x.h, w) && near(x.w, h)));
      if (p) { const lo = Math.min(p.w, p.h), hi = Math.max(p.w, p.h); if (w >= h) { w = hi; h = lo; } else { w = lo; h = hi; } }
      f.w = w; f.h = h; f.preset = p ? p.id : 'custom';
    }
    /* Under the preview: what the project starts from when that is a template, your artwork or a file, with the key
       that changes it, and one line on what it means for the document. */
    function paintStart() {
      const t = f.template;
      let name = '', note = '', key = null;
      if (t === 'gallery') {
        const it = f.pack, d = it && it.meta && it.meta.doc, p = tpl && d && d.w > 0 && d.h > 0 ? tpl.presetFor(d) : null;
        if (!it) { name = 'No template chosen yet.'; note = tpl ? 'Choose one in Templates, or after the project is created.' : 'You choose it after the project is created.'; }
        else {
          name = it.name;
          if (p && Math.abs(p.w - f.w) <= 0.05 && Math.abs(p.h - f.h) <= 0.05) note = 'The document is ' + tpl.sizeWords(d) + ', the size of this design.';
          else if (p) {
            note = Math.abs((d.w / d.h) / (f.w / f.h) - 1) <= 0.005 ? 'The design fills the page.' : 'The design is fitted inside the page, because the shapes differ.';
            key = { label: 'Use the design\'s size', title: 'Set the document to ' + tpl.sizeWords(d, true), run: () => { usePackSize(); paint(); } };
          }
        }
      } else if (START_FILES[t]) {
        const file = f.files[t];
        if (!file) { name = 'No file chosen yet.'; note = 'Choose it now, or after the project is created.'; key = { label: 'Choose a file…', run: () => pickFile(t) }; }
        else {
          name = file.name;
          key = { label: 'Choose another file…', run: () => pickFile(t) };
          note = t === 'document' ? 'You choose its pages after the project is created.'
            : artShape() ? 'The document takes the proportions of your artwork.'
              : art && art.file === file && art.failed ? 'The document takes its proportions when the file is imported.' : 'Reading the image…';
        }
      }
      startBox.hidden = !name;
      startName.textContent = name; startName.title = name;
      startNote.textContent = note; startNote.hidden = !note;
      // A key that goes away under the keyboard focus hands the focus to the document's width.
      const orphan = !key && doc.activeElement === startKey;
      startKey.hidden = !key; startKey.run = key ? key.run : null;
      if (key) { startKey.setLabel(key.label); startKey.title = key.title || ''; }
      if (orphan) wIn.input.focus({ preventScroll: true });
    }
    /* The chosen template's thumbnail for the Document preview, decoded small by the gallery (its preview limit).
       One is held at a time; the one before is closed. null until it has arrived (the placeholder shows meanwhile). */
    function packImage() {
      const it = f.pack;
      if (!it || !tpl) return null;
      if (shown.key === it.key) return shown.bmp;
      const token = ++shown.token;
      if (shown.bmp) try { shown.bmp.close(); } catch (e) { /* closed */ }
      shown.key = it.key; shown.bmp = null;
      tpl.preview(it, 280).then(bmp => {
        if (disposed || token !== shown.token) { if (bmp) bmp.close(); return; }
        shown.bmp = bmp;
        if (bmp) { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawAll); }
      }, () => {});
      return null;
    }

    let raf = 0;
    function paint() {
      if (disposed) return;
      useArtShape();
      kinds.querySelectorAll('.sg-np-kind').forEach(b => b.setAttribute('aria-checked', String(b.dataset.kind === f.kind)));
      tplChips.forEach(c => c.setOn(c.dataset.template === f.template));
      if (packRow) packRow.setValue(f.template === 'gallery' ? f.pack : null);
      Object.keys(presetChips).forEach(id => presetChips[id].setOn(id === f.preset));
      wIn.setValue(f.w); hIn.setValue(f.h);
      orient.setValue(f.w >= f.h ? 'landscape' : 'portrait');
      orient.setDisabled(f.w === f.h ? 'A square document has no orientation' : artShape() ? 'The document follows the shape of your artwork.' : false);
      setDisabled(linkBtn, artShape() ? 'The document follows the shape of your artwork.' : false);
      dpi.setValue(f.dpi);
      const px = M.docPixels({ doc: { w: f.w, h: f.h, dpi: f.dpi } });
      readout.replaceChildren(el('span', 'v', { text: units.dims(f.w, f.h, 'mm', true) }), ' · ', el('span', 'v', { text: px.w + ' × ' + px.h + ' px' }), ' · ' + units.megapixels(px.w, px.h));
      paintStart();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(drawAll);
    }
    function drawAll() {
      if (disposed) return;
      const st = draftState(f), t = f.template;
      const img = t === 'gallery' ? packImage() : t === 'artwork' && art && art.file === f.files.artwork ? art.bmp : null;
      const ph = img ? null : t === 'artwork' ? 'Your artwork' : t === 'document' ? 'Your PDF or PowerPoint page' : t === 'gallery' ? 'Your template' : null;
      drawPagePreview(pv, st, { w: 312, h: 200 }, { callouts: true, placeholder: ph, image: img });
      // What the preview shows, for a screen reader (and for the tests): the chosen template or artwork by name.
      pv.dataset.shows = img ? (t === 'gallery' ? 'template' : 'artwork') : ph ? 'placeholder' : 'design';
      pv.setAttribute('aria-label', 'Document preview' + (img ? ': ' + (t === 'gallery' ? f.pack.name : f.files.artwork.name) : ph ? ': ' + ph : ''));
      Object.keys(kindCanvases).forEach(k => {
        const d = KIND_DEFAULTS[k], dims = presetDims(d.preset, d.orientation);
        const ks = draftState(Object.assign({}, f, { kind: k, preset: d.preset, w: dims.w, h: dims.h, template: d.template }));
        const cv = kindCanvases[k], host = cv.parentElement;
        const bw = Math.max(60, (host && host.clientWidth) || 136), bh = (host && host.clientHeight) || 84;
        drawPagePreview(cv, ks, { w: bw, h: bh }, {});
      });
    }
    function submit() {
      if (busy) return;
      busy = true; create.setDisabled('Creating…');
      createProject(f).then(ok => {
        busy = false; create.setDisabled(false);
        if (ok && o.onDone) o.onDone();
      });
    }
    card.onKey = e => {
      if (e.key === 'Enter' && !e.defaultPrevented && (e.ctrlKey || (e.target.tagName === 'INPUT' && !e.target.closest('.sg-unit')))) { e.preventDefault(); e.stopPropagation(); submit(); }
    };
    card.addEventListener('keydown', card.onKey);
    /* The form lets go of what it holds when it closes (the dialog) or leaves the document (the project opened): the
       Templates row with its thumbnails, the two small preview bitmaps and the canvases' pixels. The chosen pack and
       files stay with f for Create project. */
    function dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      if (watch) watch.disconnect();
      if (packRow) packRow.dispose();
      [shown.bmp, art && art.bmp].forEach(b => { if (b) try { b.close(); } catch (e) { /* closed */ } });
      shown.bmp = null; shown.key = null; art = null;
      [pv].concat(Object.keys(kindCanvases).map(k => kindCanvases[k])).forEach(c => { c.width = 0; c.height = 0; });
    }
    // A form that was on screen and is no longer in the document reports a size of zero: that is its close.
    let seen = false;
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (pv.isConnected) seen = true; else if (seen) dispose(); }) : null;
    if (watch) watch.observe(pv);
    paint();
    setTimeout(() => { if (o.inline && titleIn.isConnected) titleIn.focus({ preventScroll: true }); drawAll(); }, 0);
    card.refresh = paint;
    card.dispose = dispose;
    return card;
  }
  function newProjectDialog(a) {
    const box = el('div');
    let panel = null;
    // 900 px wide (it was 860): four template cards and a part of the fifth show in the Templates row.
    const dlg = dialog({ title: 'New project', width: 900, body: box, className: 'sg-np-dialog', onClose: () => { if (panel) panel.dispose(); } });
    panel = newProjectPanel({ onCancel: () => dlg.close(null), onDone: () => dlg.close(true) });
    // The panel brings its own body and footer; host them directly in the dialog. The dialog's body is now the
    // panel's, so a refusal raised while the form is open (a file Sign cannot use, a project that could not be
    // created) shows inside it; it used to go to the body that was replaced, where nobody saw it.
    const body = panel.querySelector('.sg-np-body');
    dlg.body.replaceWith(body);
    dlg.body = body;
    dlg.el.append(panel.querySelector('.sg-dlg-foot'));
    dlg.el.addEventListener('keydown', panel.onKey);
    setTimeout(() => { const t = dlg.el.querySelector('.sg-np-left .sg-np-fields input') || dlg.el.querySelector('.sg-np-left input'); if (t) t.focus(); panel.refresh(); }, 0);
    // sign-polish-2026-11-30 (D): opened from a start ("From a template", "Blank page", "Your artwork or PDF"): that start is chosen.
    if (a && typeof a.start === 'string') { const c = dlg.el.querySelector('.sg-np-chips [data-template="' + a.start.replace(/[^a-z]/g, '') + '"]'); if (c) setTimeout(() => c.click(), 0); }
    return dlg.result;
  }
  function createProject(f) {
    const title = (f.title || '').trim() || 'Untitled project';
    const st = draftState(Object.assign({}, f, { title }));
    return SS.postJSON('projects', null, { action: 'create', title, kind: f.kind, template: AFTER_OPEN[f.template] ? 'blank' : f.template, state: st })
      .then(m => listProjects().catch(() => []).then(() => {
        openProject(m.id, { channel: 'live' });
        // What fills the blank page 1 runs once, when this project's record has arrived. Opening another project
        // first calls it off.
        const whenOpen = fn => {
          const off = [];
          const stop = () => off.splice(0).forEach(u => u());
          off.push(on('state', s => { if (!s || !store || store.project !== m.id) return; stop(); setTimeout(() => { if (store && store.project === m.id) fn(); }, 50); }));
          off.push(on('project', p => { if (!p || p.id !== m.id) stop(); }));
        };
        if (f.template === 'gallery') {
          // A pack chosen in the form becomes page 1 with no second dialog (the gallery's startFrom: Everything
          // editable, progress and result as toasts). With none chosen, Templates opens to choose one, as before.
          const G = Studio.module ? Studio.module('gallery') : null, pack = f.pack && !f.pack.error && G && typeof G.startFrom === 'function' ? f.pack : null;
          whenOpen(() => {
            if (pack) G.startFrom(pack, { editable: true });
            else if (has('gallery.open')) run('gallery.open', { use: 'replace' });
            else toast('Templates are not available in this build.', { kind: 'warn' });
          });
        } else if (f.template === 'artwork' || f.template === 'document') {
          // A file chosen in the form is imported as page 1; with none chosen the file chooser opens, as before.
          const kind = f.template === 'artwork' ? 'image' : 'document', file = f.files && f.files[f.template];
          whenOpen(() => {
            if (has('file.import')) run('file.import', Object.assign({ kind, matchDocument: true, asPage: true }, file ? { files: [file] } : null));
            else toast('Import your ' + (kind === 'image' ? 'artwork' : 'PDF or PowerPoint') + ' from Library › Content.');
          });
        }
        announce('Created ' + title + '.');
        return true;
      }))
      .catch(e => { toast(e.message || 'The project could not be created.', { kind: 'error' }); return false; });
  }

  /* ================================================================ Open, duplicate, archive */
  function openDialog() {
    let list = projectsCache.slice(), archived = false, sel = project ? project.id : (list[0] || {}).id;
    const rows = el('div', 'sg-open-list', { role: 'listbox', 'aria-label': 'Projects', tabindex: '0' });
    const q = search({ placeholder: 'Find a project', onInput: () => paint() });
    const arch = chip('Archived', { onClick: () => { archived = !archived; arch.setOn(archived); load(); } });
    const body = el('div', 'sg-open', null, [el('div', 'sg-open-tools', null, [q, arch]), rows]);
    const dlg = dialog({ title: 'Open project', width: 560, body, buttons: [
      { label: 'Cancel', value: null },
      { label: 'Open', primary: true, default: true, run: api => { act(); return false; } }
    ], focus: q });
    function act() {
      if (!sel) return;
      if (archived) restoreProject(sel).then(ok => { if (ok) dlg.close(true); });
      else { dlg.close(true); openProject(sel, { channel: 'live' }); }
    }
    function load() { rows.replaceChildren(el('div', 'sg-open-empty', { text: 'Loading…' })); listProjects({ archived }).then(l => { list = l; sel = (l[0] || {}).id; paint(); }, e => rows.replaceChildren(note(e.message, 'warn'))); }
    function paint() {
      const term = q.value.trim().toLowerCase();
      const shown = list.filter(p => !term || (p.title || '').toLowerCase().includes(term) || p.id.includes(term));
      rows.replaceChildren();
      const ob = dlg.button('Open') || dlg.button('Restore');
      if (ob) ob.setLabel(archived ? 'Restore' : 'Open');
      if (!shown.some(p => p.id === sel)) sel = (shown[0] || {}).id;
      if (!shown.length) { rows.append(el('div', 'sg-open-empty', { text: archived ? 'No archived projects.' : term ? 'No project matches "' + q.value + '".' : 'No projects yet.' })); return; }
      shown.forEach(p => {
        const d = p.doc || {};
        const meta = [(KIND_DEFAULTS[p.kind] || {}).label || 'Project', d.w ? units.dims(d.w, d.h, 'mm', true) : null,
          p.total ? (p.signed || 0) + ' of ' + p.total + ' signed' : 'No signatories', p.pages ? p.pages + (p.pages === 1 ? ' page' : ' pages') : null,
          p.updatedAt ? 'Updated ' + new Date(p.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + U.time(p.updatedAt).slice(0, 5) : null].filter(Boolean).join(' · ');
        const r = el('div', 'sg-open-row' + (p.id === sel ? ' sel' : ''), { role: 'option', 'aria-selected': String(p.id === sel), dataset: { id: p.id } }, [
          el('span', 'sg-open-title', { text: p.title || p.id }), el('span', 'sg-open-meta', { text: meta }),
          project && project.id === p.id && !archived ? el('span', 'win-chip on sg-open-current', { text: 'Open' }) : null]);
        r.addEventListener('click', () => { sel = p.id; paint(); });
        r.addEventListener('dblclick', () => { sel = p.id; act(); });
        rows.append(r);
      });
    }
    rows.addEventListener('keydown', e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const ids = [...rows.querySelectorAll('.sg-open-row')].map(n => n.dataset.id), i = ids.indexOf(sel);
      sel = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; paint();
      const n = rows.querySelector('.sel'); if (n) n.scrollIntoView({ block: 'nearest' });
    });
    q.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') rows.dispatchEvent(new KeyboardEvent('keydown', { key: e.key })); });
    paint();
    listProjects().then(l => { if (!archived) { list = l; paint(); } }, () => {});
    return dlg.result;
  }
  function duplicateProject() {
    if (!project) return Promise.resolve(false);
    const st = state(), base = (st && st.event.title) || project.title || 'Project';
    return promptDialog({ title: 'Duplicate project', label: 'Title', value: base + ' copy', ok: 'Duplicate',
      text: 'The copy has the same pages, scenes, settings and signatories, without signatures. Media is shared, not copied twice.',
      validate: v => v ? true : 'Give the copy a title.' })
      .then(title => {
        if (!title) return false;
        return SS.postJSON('projects', null, { action: 'duplicate', id: project.id, title }).then(m => listProjects().catch(() => []).then(() => {
          openProject(m.id, { channel: 'live' }); toast('Opened ' + title + '.'); return true;
        }), e => { toast(e.message, { kind: 'error' }); return false; });
      });
  }
  function archiveProject() {
    if (!project) return Promise.resolve(false);
    const id = project.id, title = (state() && state().event.title) || project.title || id;
    return confirmDialog({ title: 'Archive ' + title + '?', body: 'It leaves the project list. Nothing is deleted. Restore it from the project switcher › Archived.', ok: 'Archive', danger: true })
      .then(ok => {
        if (!ok) return false;
        return SS.postJSON('projects', null, { action: 'archive', id }).then(() => {
          archivedCache = null;
          closeProject();
          return listProjects().catch(() => []).then(list => {
            toast(title + ' archived. Restore it from the project switcher › Archived.', { action: { label: 'Restore', run: () => restoreProject(id) } });
            if (list.length) openProject(list[0].id, { channel: 'live' }); else showCovers('first');
            return true;
          });
        }, e => { toast(e.message, { kind: 'error' }); return false; });
      });
  }
  function restoreProject(id) {
    return SS.postJSON('projects', null, { action: 'restore', id }).then(() => {
      archivedCache = null;
      return listProjects().catch(() => []).then(() => { openProject(id, { channel: 'live' }); toast('Project restored.'); return true; });
    }, e => { toast(e.message, { kind: 'error' }); return false; });
  }
  function backupNow() {
    if (!store) return;
    SS.postJSON('backup', store.params(), {}).then(m => toast('Backup saved: ' + String(m.file || '').split(/[\\/]/).pop()), e => toast(e.message, { kind: 'error' }));
  }

  /* ================================================================ guest screen, output */
  function pageUrl(file, extra) {
    const q = new URLSearchParams(Object.assign({ project: project.id, channel }, extra || {}));
    return file + '?' + q.toString();
  }
  /* Windows this workspace opened, per kind ('output' | 'guest') and record (project + channel). Each record keeps its
     own window, named per project and channel as before, so opening one on Rehearsal never touches the Live audience
     screen. Opening a window that is already open never reloads it: a second click on Open used to reload the audience
     screen during the show (a black flash) and the guest screen in the middle of a signature. A window in full screen
     is not even focused (focusing it can take it out of full screen); a notice says it is open. After a reload of this
     workspace, a window that presence lists on this computer is recognised the same way. */
  const opened = Object.create(null);
  const WIN_FILE = { output: 'signing-output.html', guest: 'signing-guest.html' }, WIN_ROLE = { output: 'output', guest: 'kiosk' };
  const WIN_NAME = { output: 'audience screen', guest: 'guest screen' };
  const recordTitle = () => (state() && state().event.title) || (project && (project.title || project.id)) || '';
  function windowShows(win, kind, p, ch) {
    try {
      const l = win.location;
      if (l.pathname.split('/').pop() !== WIN_FILE[kind]) return false;
      const q = new URLSearchParams(l.search);
      return q.get('project') === p && (q.get('channel') === 'rehearsal' ? 'rehearsal' : 'live') === ch;
    } catch (e) { return false; }
  }
  function openHandles(kind) {
    return Object.keys(opened).filter(k => k.indexOf(kind + '|') === 0).map(k => {
      const r = opened[k];
      let open = false;
      try { open = !!(r.win && !r.win.closed); } catch (e) { open = false; }
      if (!open) { delete opened[k]; return null; }
      return r;
    }).filter(Boolean);
  }
  /* openedWindow(kind) -> {project, channel, title, matches, fullscreen, win} | null: this record's window when one
     is open and still shows it (matches), else another record's window this workspace opened (matches: false). */
  function openedWindow(kind) {
    const list = openHandles(kind);
    const mine = project ? list.find(r => r.project === project.id && r.channel === channel && windowShows(r.win, kind, r.project, r.channel)) : null;
    const r = mine || list.find(x => !(project && x.project === project.id && x.channel === channel));
    if (!r) return null;
    let fs = false;
    try { fs = !!r.win.document.fullscreenElement; } catch (e) { fs = false; }
    return { project: r.project, channel: r.channel, title: r.title, matches: !!mine, fullscreen: fs, win: r.win };
  }
  // The window name of a kind for this workspace's record: the window the studio opens (and moves) is named so.
  function windowName(kind, p, ch) { return 'showave-signing-' + (kind === 'output' ? 'output' : 'guest') + '-' + (p || (project && project.id)) + '-' + (ch || channel); }
  /* This record's own window of that kind open on this computer (opened before a reload, for example): heard on this
     browser profile's roll-call within the last 10 s (local) and reporting this record's window name. Other screens of
     the same role (a muted confidence screen, an LED half, a fixed scene, an OBS tab, a second guest screen) are not it.
     The service's own list is not used: it keeps a closed window for a few seconds. */
  function presentWindow(kind) {
    if (!project) return null;
    const list = (store && store.presence) || [], name = windowName(kind);
    return list.find(p => p && p.role === WIN_ROLE[kind] && p.local && p.extra && p.extra.win === name) || null;
  }
  /* Is someone signing on this guest window, or about to (a tap whose start is still on its way, the pad, the review)? */
  function guestBusy(win) {
    try {
      const g = win.__showaveSigningGuest, v = g && g.view, s = g && g.store && g.store.state && g.store.state.session;
      return !!(g && ((s && s.client === g.store.client) || (v && (v.starting || v.pad || v.review))));
    } catch (e) { return false; }
  }
  function openWindow(url, name, features, what, kind) {
    const have = kind ? openedWindow(kind) : null;
    if (have && have.matches) {
      if (have.fullscreen) toast('The ' + what + ' is already open, in full screen.');
      else try { have.win.focus(); } catch (e) { /* cross-window */ }
      emit('windows', kind);
      return have.win;
    }
    const there = kind && !(have && have.matches) ? presentWindow(kind) : null;
    if (there && !openHandles(kind).some(r => project && r.project === project.id && r.channel === channel)) {
      toast('The ' + what + ' is already open on this computer' + (there.extra && there.extra.fullscreen ? ', in full screen.' : '. Bring it to the front from the taskbar.'));
      emit('windows', kind);
      return null;
    }
    let w = null;
    // Named per project and channel: a window of this record that is open but lost (it was navigated away) is reused.
    // Never a window that shows another record under this name (it is renamed when moved; this is the safety net).
    if (kind && openHandles(kind).some(r => !(project && r.project === project.id && r.channel === channel) && (() => { try { return r.win.name === name; } catch (e) { return false; } })())) name = name + '-' + Date.now();
    try { w = global.open(url, name, features || ''); } catch (e) { w = null; }
    if (!w) toast('The ' + what + ' window was blocked. Allow pop-ups for SHOWAVE, then try again.', { kind: 'warn', action: { label: 'Copy link', run: () => copyText(new URL(url, global.location.href).href, 'Link copied') } });
    else {
      try { w.focus(); } catch (e) { /* cross-window */ }
      if (kind) opened[kind + '|' + project.id + '|' + channel] = { win: w, project: project.id, channel, title: recordTitle() };
    }
    emit('windows', kind);
    return w;
  }
  function openGuestScreen(o) {
    if (!project) return null;
    return openWindow(pageUrl('signing-guest.html', Object.assign({ mode: 'kiosk' }, o || {})), 'showave-signing-guest-' + project.id + '-' + channel, '', 'guest screen', 'guest');
  }
  function outputUrl(abs) { const u = pageUrl('signing-output.html'); return abs ? new URL(u, global.location.href).href : u; }
  function openOutput() {
    if (!project) return null;
    const o = (state() && state().settings.output) || { w: 1920, h: 1080 };
    const k = Math.min(960 / o.w, 600 / o.h, 1);
    return openWindow(outputUrl(), 'showave-signing-output-' + project.id + '-' + channel, 'popup,width=' + Math.round(o.w * k) + ',height=' + Math.round(o.h * k), 'audience screen', 'output');
  }
  /* retargetWindow(kind) -> Promise<bool>: shows this workspace's record in another record's window of that kind (the
     same window, so it stays on its display), only when the operator asks and confirms. A guest screen where someone is
     signing is never moved. The window reloads: an audience screen then needs one click to fill its display again. */
  function retargetWindow(kind) {
    const have = openedWindow(kind);
    if (!have || have.matches || !project) return Promise.resolve(false);
    const what = WIN_NAME[kind];
    const busyNote = () => toast('Someone is signing on that guest screen. Move it when the signature is confirmed.', { kind: 'warn' });
    if (kind === 'guest' && guestBusy(have.win)) { busyNote(); return Promise.resolve(false); }
    const target = (channel === 'rehearsal' ? 'the Rehearsal record' : 'the Live record') + (have.project !== project.id ? ' of ' + recordTitle() : '');
    return confirmDialog({ title: 'Show ' + target + ' on the ' + what + '?', ok: 'Show it there',
      body: 'The ' + what + ' loads this record' + (kind === 'output' && have.fullscreen ? ' and leaves full screen: click it once to fill its display again.' : '.') }).then(ok => {
      if (!ok) return false;
      const now = openedWindow(kind);
      if (!now || now.win !== have.win || now.matches) return false;
      // Someone may have started signing there while the question was open: checked again, in the same task as the move.
      if (kind === 'guest' && guestBusy(have.win)) { busyNote(); return false; }
      const url = kind === 'output' ? outputUrl(true) : new URL(pageUrl('signing-guest.html', { mode: 'kiosk' }), global.location.href).href;
      // The guest screen asks before it is unloaded once someone touched it; this move was confirmed here.
      try { if (have.win.__showaveSigningGuest && have.win.__showaveSigningGuest.view) have.win.__showaveSigningGuest.view.exited = true; } catch (e) { /* not reachable */ }
      // The window takes this record's name, so a later Open on its old record opens a window of its own instead of it.
      try { have.win.name = windowName(kind); } catch (e) { /* cross-window */ }
      try { have.win.location.replace(url); } catch (e) { return false; }
      delete opened[kind + '|' + have.project + '|' + have.channel];
      opened[kind + '|' + project.id + '|' + channel] = { win: have.win, project: project.id, channel, title: recordTitle() };
      emit('windows', kind);
      return true;
    });
  }
  /* ================================================================ Go to show */
  /* The audience screen on a chosen display, like a projector output in Show: choose the display by name once, press
     Go to show, and the audience window moves there and fills it. The choice is kept with the record
     (settings.audience = {screen, name}; not an undo step, and apart from settings.output so it never disturbs the
     output size or its undo). With two or more displays it is never guessed: the first press opens the display menu,
     and choosing there goes at once.
     Displays are listed by this workspace when the browser lets it (it asks once, from the display menu), else by the
     audience window (the SHOWAVE desktop app lets that window list displays, not this workspace), which reports them on
     the roll-call; the last list seen is kept for this app session and is only advisory. Keys follow openlive-displays.js.
     One press when the audience window is open and this workspace holds it: the click is handed to that window
     (capability delegation) and it fills the display (or leaves full screen, moves and fills). When it has to be opened
     first, it opens on the display and waits there ("Ready on …"); the next press fills it (a browser lets one click
     open a window or fill a screen, not both). A window this workspace does not hold (another Sign window opened it)
     is sent there and filled by a click on it. Rehearsal never goes to a display where the Live audience screen is on
     show. Identify, Line-up and Blackout are drawn by this record's audience windows on this computer only (not fixed-
     scene screens): the record, the OBS browser source and Show/Broadcast sources keep the programme. */
  const AUD_CH = 'showave-signing-audience', DISPLAYS_KEY = 'showave.signing.displays';
  let ownScreens = null, ownScreensAsk = null, ownPerm = '', audBus = null, audBusKey = '', keptJson = '', keptList;
  function screenIdentity(sc) {
    const label = String((sc && sc.label) || '').trim().toLowerCase();
    if (label) return 'label:' + encodeURIComponent(label);
    return 'role:' + (sc && sc.isPrimary ? 'primary' : 'secondary') + ':' + (sc && sc.isInternal === true ? 'internal' : sc && sc.isInternal === false ? 'external' : 'unknown');
  }
  function screenKey(sc, all) {
    const id = screenIdentity(sc);
    const peers = (all || [sc]).filter(c => screenIdentity(c) === id).sort((a, b) => ((+a.left || 0) - (+b.left || 0)) || ((+a.top || 0) - (+b.top || 0)));
    return 'screen:' + id + ':' + Math.max(0, peers.indexOf(sc));
  }
  function screenEntries(all) {
    return (all || []).slice(0, 8).map((sc, i) => {
      const dpr = sc.devicePixelRatio || 1, label = String(sc.label || '').trim();
      const twins = label ? all.filter(c => String(c.label || '').trim() === label) : [];
      const key = screenKey(sc, all);
      const name = label ? (twins.length > 1 ? label + ' ' + (+key.split(':').pop() + 1) : label) : 'Display ' + (i + 1) + (sc.isPrimary ? ' (main)' : '');
      return { key, name, w: Math.round(sc.width * dpr), h: Math.round(sc.height * dpr), left: sc.left, top: sc.top, cw: sc.width, ch: sc.height,
        al: sc.availLeft, at: sc.availTop, aw: sc.availWidth, ah: sc.availHeight, primary: !!sc.isPrimary, internal: !!sc.isInternal };
    });
  }
  // A display entry heard from another window is checked before it is used for window placement or shown.
  function cleanDisplay(d) {
    if (!d || typeof d.key !== 'string' || !/^screen:[a-z]+:[^\s]{1,300}$/.test(d.key)) return null;
    const n = v => (typeof v === 'number' && isFinite(v) ? Math.round(v) : 0);
    return { key: d.key, name: String(d.name || 'Display').slice(0, 80), w: n(d.w), h: n(d.h), left: n(d.left), top: n(d.top), cw: n(d.cw), ch: n(d.ch),
      al: n(d.al), at: n(d.at), aw: n(d.aw), ah: n(d.ah), primary: !!d.primary, internal: !!d.internal };
  }
  /* primeScreens(ask) -> Promise<ScreenDetails | null>: this workspace's own list of displays, without a prompt unless
     ask (from a click: the browser then asks once). The SHOWAVE desktop app does not let this workspace list them. */
  function primeScreens(ask) {
    if (ownScreens) return Promise.resolve(ownScreens);
    if (typeof global.getScreenDetails !== 'function') { ownPerm = 'unsupported'; return Promise.resolve(null); }
    if (ownScreensAsk) return ownScreensAsk;
    const nav = global.navigator;
    const perm = nav.permissions && nav.permissions.query ? nav.permissions.query({ name: 'window-management' }).then(p => p.state, () => 'prompt') : Promise.resolve('prompt');
    // After a refusal the state is read again before this settles, so a menu reopened on it no longer offers to ask.
    const requery = () => (nav.permissions && nav.permissions.query ? nav.permissions.query({ name: 'window-management' }).then(p => { ownPerm = p.state; }, () => {}) : Promise.resolve()).then(() => null);
    ownScreensAsk = perm.then(s => { ownPerm = s; return s === 'granted' || (ask && s === 'prompt') ? global.getScreenDetails() : null; })
      .then(d => {
        if (d && !ownScreens) {
          ownScreens = d; ownPerm = 'granted';
          const changed = () => emit('displays');
          d.addEventListener('screenschange', () => { d.screens.forEach(sc => { try { sc.removeEventListener('change', changed); sc.addEventListener('change', changed); } catch (e) { /* old browser */ } }); changed(); });
          d.addEventListener('currentscreenchange', changed);
          d.screens.forEach(sc => { try { sc.addEventListener('change', changed); } catch (e) { /* old browser */ } });
        }
        return ownScreens;
      }, requery)
      .then(d => { ownScreensAsk = null; emit('displays'); return d; });
    return ownScreensAsk;
  }
  // The browser can still ask for the displays (a click on "Find displays" asks once).
  const canAskScreens = () => !ownScreens && ownPerm === 'prompt' && typeof global.getScreenDetails === 'function';
  function boundsOf(d) {
    const w = d && (d.cw || d.aw), h = d && (d.ch || d.ah);
    return w > 0 && h > 0 ? { x: d.left, y: d.top, w, h } : null;
  }
  function displayAt(list, x, y) {
    return list.find(d => { const b = boundsOf(d); return b && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h; }) || null;
  }
  /* audienceDisplays() -> {list, source: 'studio' | 'screen' | 'kept' | '', where, whereName, full, lost, open, studioOn}:
     the displays of this computer, where this record's audience screen is (its display key), whether it fills it, and
     the display this workspace is on (from its own list, else from its window position). */
  let primedOnce = false;
  function audienceDisplays() {
    // Where this computer already allows it, the displays are listed without asking (once, in the background).
    if (!ownScreens && !primedOnce) { primedOnce = true; primeScreens(false); }
    const me = presentWindow('output'), ex = (me && me.extra) || {};
    let list = null, source = '';
    if (ownScreens) { list = screenEntries(ownScreens.screens); source = 'studio'; }
    else {
      const local = ((store && store.presence) || []).filter(p => p && p.role === 'output' && p.local && p.extra && Array.isArray(p.extra.displays) && p.extra.displays.length);
      const from = (me && Array.isArray(ex.displays) && ex.displays.length) ? me : local[0];
      if (from) { list = from.extra.displays.map(cleanDisplay).filter(Boolean); source = 'screen'; }
    }
    if (list && list.length) {
      const j = JSON.stringify(list);
      if (j !== keptJson) { keptJson = j; keptList = list; U.store.set(DISPLAYS_KEY, { list, at: Date.now() }); }
    } else {
      // Read once per session (this runs on every Outputs paint).
      if (keptList === undefined) { const kept = U.store.get(DISPLAYS_KEY, null); keptList = kept && Array.isArray(kept.list) ? kept.list.map(cleanDisplay).filter(Boolean) : []; }
      list = keptList;
      source = list.length ? 'kept' : '';
    }
    let studioOn = '';
    if (ownScreens && ownScreens.currentScreen) studioOn = screenKey(ownScreens.currentScreen, ownScreens.screens);
    else {
      try { const on = displayAt(list, global.screenX + global.outerWidth / 2, global.screenY + global.outerHeight / 2); studioOn = on ? on.key : ''; } catch (e) { studioOn = ''; }
    }
    if (source === 'studio' || source === 'screen') followRenumber(ex, list);
    return { list: list.slice(0, 8), source, where: typeof ex.screen === 'string' ? ex.screen : '', whereName: typeof ex.screenName === 'string' ? ex.screenName : '',
      target: typeof ex.target === 'string' ? ex.target : '', full: ex.fullscreen === true, lost: !!ex.lost,
      lostKey: typeof ex.lost === 'string' ? ex.lost.slice(0, 320) : '', lostName: typeof ex.lostName === 'string' ? ex.lostName.slice(0, 80) : '', open: !!me, studioOn };
  }
  /* The audience screen followed its chosen display through a twin renumbering (another display of the same name came
     or went, and the keys moved): the record's key follows it, once per change, so it never names the other twin. */
  let followDone = '';
  function followRenumber(ex, list) {
    const f = ex && ex.followed, ch = chosenDisplay();
    if (!project || !f || !ch || typeof f.from !== 'string' || typeof f.to !== 'string' || f.from !== ch.key || f.to === ch.key) return;
    // Only while the screen still targets the display it followed to, and only for a renumbering newer than the last
    // choice (an explicit pick of the 'from' twin afterwards, even before Go to show, is never reverted).
    if (ex.target !== f.to || !(+f.at > (+ch.at || 0))) return;
    const k = project.id + '|' + channel + '|' + f.from + '>' + f.to;
    if (followDone === k) return;
    const d = list.find(x => x.key === f.to);
    if (!d) return;
    followDone = k;
    commit('Audience display: ' + d.name, [OPS.set(['settings', 'audience'], { screen: d.key, name: d.name, at: +f.at })], { undo: false, quiet: true })
      .then(r => { if (!r || !r.ok) followDone = ''; });   // offline or refused: tried again
  }
  /* chosenDisplay() -> {key, name} | null: the display kept with this record. */
  function chosenDisplay() {
    const st = state(), a = st && st.settings && st.settings.audience;
    return a && typeof a.screen === 'string' && a.screen ? { key: a.screen.slice(0, 320), name: typeof a.name === 'string' && a.name ? a.name.slice(0, 80) : 'the chosen display', at: +a.at || 0 } : null;
  }
  /* The display Go to show uses: the chosen one, else the only display. A twin display's key renumbers when the other
     twin goes away: the audience screen follows its display and reports the new key, which is used when it names the
     same display (same name or role). Missing only when a current list says so; a list seen earlier is advisory. */
  function showDisplay(info) {
    info = info || audienceDisplays();
    const ch = chosenDisplay(), l = info.list, current = info.source === 'studio' || info.source === 'screen';
    if (ch) {
      // The audience screen lost this very display: its key may now name the twin that stayed (keys renumber), which is
      // not the chosen display. Missing, until it returns or the operator picks the other one (another name).
      if (current && info.open && info.lost && info.lostKey === ch.key && (!info.lostName || info.lostName === ch.name)) return { key: ch.key, name: info.lostName || ch.name, missing: true };
      const d = l.find(x => x.key === ch.key);
      if (d) return d;
      const stem = k => String(k || '').replace(/:\d+$/, '');
      if (current && info.open && !info.lost && info.target && stem(info.target) === stem(ch.key)) { const t = l.find(x => x.key === info.target); if (t) return t; }
      // unseen: a list from earlier in this session does not have it; unlisted: nothing is listed yet this session.
      return { key: ch.key, name: ch.name, missing: current && l.length > 0, unseen: info.source === 'kept', unlisted: !info.source };
    }
    // One display only when a current list says so (a list seen earlier may predate the projector).
    return l.length === 1 && current ? l[0] : null;
  }
  // chooseDisplay(d) -> Promise<bool>: keeps d with this record (offline or refused: the commit says so).
  function chooseDisplay(d) {
    if (!project || !d || !d.key) return Promise.resolve(false);
    const cur = chosenDisplay();
    if (cur && cur.key === d.key && cur.name === d.name) return Promise.resolve(true);
    return commit('Audience display: ' + d.name, [OPS.set(['settings', 'audience'], { screen: d.key, name: d.name, at: Date.now() })], { undo: false })
      .then(r => { emit('windows', 'output'); return !!r.ok; });
  }
  /* Another record's audience window held here, on that display (full screen or waiting there): by the display it
     reports, else by where its window is. */
  function otherOnShow(d) {
    if (!d) return null;
    const b = boundsOf(d);
    return openHandles('output').find(r => {
      if (project && r.project === project.id && r.channel === channel) return false;
      try {
        const w = r.win, o = w.__showaveSigningOutput, ex = o && o.store && o.store.extra;
        if (ex && typeof ex.screen === 'string' && ex.screen) return ex.screen === d.key;
        if (!b) return false;
        const x = w.screenX + w.innerWidth / 2, y = w.screenY + w.innerHeight / 2;
        return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
      } catch (e) { return false; }
    }) || null;
  }
  /* Is that audience window on the same display as SHOWAVE Sign? (No permission needed: both are this origin's
     windows. Only meaningful on a computer with more than one display.) */
  function onSignScreen(win) {
    try {
      const a = win.screen, b = global.screen;
      return !!b.isExtended && a.availLeft === b.availLeft && a.availTop === b.availTop && a.width === b.width && a.height === b.height;
    } catch (e) { return false; }
  }
  /* goShowPlan({display}) -> what one press does: {action, why, d, ch, info, held, open, full}. action: 'none' (no
     project), 'blocked' (why), 'onshow', 'choose' (open the display menu), 'open', 'fill', 'move', 'send' (a window
     this workspace does not hold: moved there, filled by a click on it). display: a display picked in the menu now. */
  function goShowPlan(o) {
    const info = audienceDisplays(), ch = chosenDisplay();
    const d = (o && o.display) || showDisplay(info);
    const have = openedWindow('output'), held = !!(have && have.matches), open = held || info.open;
    const full = held ? have.fullscreen : info.full;
    // soft: blocked for now, but the key stays pressable (the press checks again and says why): what blocks it can
    // change without an event reaching this workspace (another window leaving full screen, a window dragged).
    const p = { info, ch, d, held, open, full, action: '', why: '', soft: false };
    const block = (why, soft) => { p.action = 'blocked'; p.why = why; p.soft = !!soft; return p; };
    if (!project) { p.action = 'none'; p.why = 'Open or create a project first.'; return p; }
    if (d && d.missing) return block(d.name + ' is not connected. Choose another display, or reconnect it.');
    if (open && full && !info.lost && (!d || !info.where || info.where === d.key)) { p.action = 'onshow'; return p; }
    if (!d && info.list.length > 1) { p.action = 'choose'; return p; }
    if ((!d || d.unlisted) && !info.list.length) {
      // No display known. Never fill SHOWAVE Sign's own display by mistake: ask the browser for the displays where it
      // can, else say to drag the screen onto the projector first. A screen another Sign window opened: click it.
      const onSign = held && onSignScreen(have.win);
      if (canAskScreens() && (!info.open || !held || onSign)) { p.action = 'choose'; return p; }
      if (!d && open && !held) return block('Another SHOWAVE Sign window opened the audience screen. Click it once to fill its display.', true);
      if (onSign && !full) return block("The audience screen is on SHOWAVE Sign's display. Drag it onto the projector, then press Fill.", true);
    }
    const other = channel === 'rehearsal' ? otherOnShow(d) : null;
    if (other && other.channel === 'live') return block('The Live audience screen is on ' + d.name + '. Choose another display for Rehearsal.', true);
    p.action = !open ? 'open' : !held ? 'send' : full ? 'move' : 'fill';
    return p;
  }
  /* After a reload of this workspace, the audience windows it opened answer its hello through their opener link (a
     message whose source is the window): the handles come back without opening or reloading anything, so Go to show
     can hand its click over again. (window.open('', name) would open a blank window from any other Sign window, and
     SHOWAVE's storage is memory-only, so nothing can be marked.) Only a record's own audience window is taken. */
  function adoptWindow(win, kind) {
    let p = '', ch = '', name = '';
    try {
      const l = win.location;
      if (l.origin !== global.location.origin || l.pathname.split('/').pop() !== WIN_FILE[kind]) return;
      const q = new URLSearchParams(l.search);
      p = q.get('project') || ''; ch = q.get('channel') === 'rehearsal' ? 'rehearsal' : 'live'; name = win.name;
    } catch (e) { return; }
    if (!/^[a-z0-9-]{3,40}$/.test(p) || name !== windowName(kind, p, ch)) return;
    const k = kind + '|' + p + '|' + ch, cur = opened[k];
    let alive = false;
    try { alive = !!(cur && cur.win && !cur.win.closed); } catch (e) { alive = false; }
    if (alive) return;
    opened[k] = { win, project: p, channel: ch, title: project && p === project.id ? recordTitle() : '' };
    emit('windows', kind);
  }
  global.addEventListener('message', e => {
    const m = e.data;
    if (!m || typeof m !== 'object' || m.channel !== AUD_CH || m.type !== 'mine' || e.origin !== global.location.origin || !e.source) return;
    adoptWindow(e.source, 'output');
  });
  function helloAudience() {
    if (!project) return;
    ['live', 'rehearsal'].forEach(ch => {
      try { const bc = new global.BroadcastChannel(AUD_CH + ':' + project.id + ':' + ch); bc.postMessage({ channel: AUD_CH, type: 'studio' }); bc.close(); } catch (e) { /* no channel */ }
    });
  }
  on('project', () => setTimeout(helloAudience, 0));
  on('channel', () => setTimeout(helloAudience, 0));
  /* sendGoto(win, msg) -> true when this click went along (the window can fill its display now). A press that reached
     this workspace without a click of its own (from a panel in its own window, which replays it) cannot hand one over. */
  function sendGoto(win, msg) {
    const ua = global.navigator.userActivation;
    if (!ua || ua.isActive) {
      try { win.postMessage(msg, { targetOrigin: global.location.origin, delegate: 'fullscreen' }); return true; } catch (e) { /* no click to hand over */ }
    }
    try { win.postMessage(msg, global.location.origin); } catch (e2) { /* closed */ }
    return false;
  }
  /* goToShow(key?) -> the audience window or null. Run it straight from a click or a key: the click fills the display.
     key: a display just picked in the display menu (it is kept with the record by the menu). */
  function goToShow(key) {
    if (!project) return null;
    const info0 = audienceDisplays();
    const pick = key ? info0.list.find(x => x.key === key) : null;
    if (key && !pick) { toast('That display is not connected now.', { kind: 'warn' }); return null; }
    const p = goShowPlan(pick ? { display: pick } : null), d = p.d, info = p.info, name = d ? d.name : 'its display';
    if (p.action === 'none' || p.action === 'blocked') { toast(p.why, { kind: 'warn' }); return null; }
    if (p.action === 'onshow') { toast('The audience screen is on show' + (d ? ' on ' + name : '') + '.'); emit('windows', 'output'); return null; }
    if (p.action === 'choose') {
      // The display menu opens on the Outputs card when it is on screen, else under the toolbar's Output key.
      const tb = TB.output && TB.output.isConnected && TB.output.offsetParent ? TB.output : null;
      const ask = { handled: false, anchor: tb };
      emit('choose-display', ask);
      if (!ask.handled) toast('Choose the display for the audience screen in Outputs › Audience screen, then press Go to show.', { kind: 'warn' });
      else if (!ask.closed) announce('Choose the display for the audience screen.');
      return null;
    }
    const target = d ? d.key : '';
    if (p.action === 'fill' || p.action === 'move') {
      const have = openedWindow('output');
      const msg = { channel: AUD_CH, type: 'goto', display: target, win: have.win.name };
      if (!sendGoto(have.win, msg)) toast('The audience screen goes to ' + name + '. Click it once there to fill it (this press came from a panel in its own window).');
      else if (info.list.length === 1) toast('This computer has one display: the audience screen fills it. Esc there leaves full screen.');
      emit('windows', 'output');
      return have.win;
    }
    if (p.action === 'send') {
      if (audienceSend({ type: 'goto', display: target, win: windowName('output') })) toast('The audience screen goes to ' + name + '. Click it once there to fill it (another SHOWAVE Sign window opened it).');
      emit('windows', 'output');
      return null;
    }
    // 'open': on the display, waiting there for the next press. On this workspace's own display (or one without
    // geometry) a smaller window, so SHOWAVE Sign stays reachable.
    const o = (state() && state().settings.output) || { w: 1920, h: 1080 };
    let features;
    if (d && d.aw > 0 && d.ah > 0 && d.key !== info.studioOn) features = 'popup,left=' + d.al + ',top=' + d.at + ',width=' + d.aw + ',height=' + d.ah;
    else {
      const k = Math.min(960 / o.w, 600 / o.h, 1), b = boundsOf(d);
      features = 'popup,width=' + Math.round(o.w * k) + ',height=' + Math.round(o.h * k) + (b ? ',left=' + Math.round(b.x + 40) + ',top=' + Math.round(b.y + 40) : '');
    }
    const w = openWindow(pageUrl('signing-output.html', target ? { display: target } : {}), windowName('output'), features, 'audience screen', 'output');
    if (w) toast(d && boundsOf(d) && info.source !== 'kept' ? 'The audience screen is on ' + name + '. Press Go to show again to fill it.'
      : d ? 'The audience screen opened in a window here. It moves to ' + name + ' where this computer lets it; otherwise drag it there. Then press Fill.' : 'The audience screen is open. Choose its display, then press Go to show.');
    return w;
  }
  // Identify, Line-up and Blackout: to this record's audience windows on this computer.
  function audienceSend(m) {
    if (!project) return false;
    const k = project.id + ':' + channel;
    if (audBusKey !== k) {
      try { if (audBus) audBus.close(); } catch (e) { /* closed */ }
      audBus = null; audBusKey = k;
      try { audBus = new global.BroadcastChannel(AUD_CH + ':' + k); } catch (e) { audBus = null; }
    }
    if (!audBus) return false;
    try { audBus.postMessage(Object.assign({ channel: AUD_CH }, m)); return true; } catch (e) { return false; }
  }
  /* audienceLook() -> {screens, lineup, blackout}: this record's audience windows on this computer (not fixed-scene
     screens), from what they report. */
  function audienceLook() {
    const list = ((store && store.presence) || []).filter(p => p && p.role === 'output' && p.local && p.extra && !p.extra.fixed);
    return { screens: list.length, lineup: list.some(p => p.extra.lineup === true), blackout: list.some(p => p.extra.blackout === true) };
  }
  const noAudience = () => (audienceLook().screens ? true : 'No ' + (channel === 'rehearsal' ? 'Rehearsal' : 'Live') + ' audience screen is open on this computer.');
  function setAudienceLook(kind, on) {
    if (!audienceSend({ type: kind, on: !!on })) return false;
    announce(kind === 'blackout' ? (on ? 'Audience screens blacked out on this computer.' : 'Audience screens show the programme again.') : (on ? 'Line-up card on the audience screens.' : 'Line-up card off.'));
    return true;
  }
  function sourceSettings() { return { project: project.id, channel, follow: 'live' }; }

  /* ================================================================ inspector reveal (with a fallback) */
  function revealInspector(arg) {
    if (has('inspector.reveal')) return run('inspector.reveal', arg);
    toast('Needs the Inspector panel, which is not loaded.', { kind: 'warn' });
    return false;
  }

  /* ================================================================ media */
  /* imageSize(blob) -> Promise<{w, h}> without a main-thread decode: a PNG's IHDR, else createImageBitmap (decoded off
     the main thread, with the file's orientation) closed at once. */
  function imageSize(blob) {
    const fromHeader = /png/i.test(blob.type || '') ? blob.slice(0, 32).arrayBuffer().then(buf => {
      const b = new DataView(buf);
      if (b.byteLength >= 24 && b.getUint32(0) === 0x89504E47 && b.getUint32(12) === 0x49484452) return { w: b.getUint32(16), h: b.getUint32(20) };
      return null;
    }).catch(() => null) : Promise.resolve(null);
    return fromHeader.then(sz => sz && sz.w > 0 && sz.h > 0 ? sz : global.createImageBitmap(blob).then(bmp => {
      const out = { w: bmp.width, h: bmp.height };
      try { bmp.close(); } catch (e) { /* closed */ }
      if (!out.w || !out.h) throw new Error('The image has no size.');
      return out;
    }));
  }
  /* probe(blob, kind) -> {w, h, duration, thumb: Blob | null}: decodes images and video posters (JPEG <= 360 px). */
  function probe(blob, kind) {
    kind = kind || (/^video\//.test(blob.type) ? 'video' : 'image');
    const toJpeg = (src, w, h) => new Promise(resolve => {
      const k = Math.min(1, 360 / Math.max(w, h));
      const c = doc.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0, c.width, c.height);
      c.toBlob(b => resolve(b), 'image/jpeg', 0.84);
    });
    if (kind === 'image') {
      const viaElement = () => {
        const url = URL.createObjectURL(blob);
        return U.loadImage(url).then(img => toJpeg(img, img.naturalWidth || img.width, img.naturalHeight || img.height).then(thumb => {
          URL.revokeObjectURL(url); return { w: img.naturalWidth || img.width, h: img.naturalHeight || img.height, duration: 0, thumb };
        }), e => { URL.revokeObjectURL(url); throw e; });
      };
      // STUDIO.md: never decode at full size on the UI thread for a thumbnail. A 12000 x 8000 PNG held input for about
      // 0.7-0.9 s through an <img> and drawImage. createImageBitmap decodes off the main thread, the size comes from the
      // PNG header (or a decode that is closed at once), and the 360 px thumb is decoded resized and encoded from an
      // OffscreenCanvas. SVG (which createImageBitmap does not take) and any failure keep the element path.
      if (typeof global.createImageBitmap !== 'function' || /svg/i.test(blob.type || '')) return viaElement();
      return imageSize(blob).then(sz => {
        const k = Math.min(1, 360 / Math.max(sz.w, sz.h)), tw = Math.max(1, Math.round(sz.w * k)), th = Math.max(1, Math.round(sz.h * k));
        return global.createImageBitmap(blob, { resizeWidth: tw, resizeHeight: th, resizeQuality: 'high' }).then(bmp => {
          const done = thumb => { try { bmp.close(); } catch (e) { /* closed */ } return { w: sz.w, h: sz.h, duration: 0, thumb }; };
          if (typeof global.OffscreenCanvas === 'function') {
            const oc = new global.OffscreenCanvas(tw, th), g = oc.getContext('2d');
            g.fillStyle = '#000'; g.fillRect(0, 0, tw, th); g.drawImage(bmp, 0, 0);
            return oc.convertToBlob({ type: 'image/jpeg', quality: 0.84 }).then(done);
          }
          return toJpeg(bmp, tw, th).then(done);
        });
      }).catch(() => viaElement());
    }
    if (kind === 'video') {
      return new Promise(resolve => {
        const v = doc.createElement('video'), url = URL.createObjectURL(blob);
        let done = false;
        const finish = r => { if (done) return; done = true; URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); resolve(r); };
        v.muted = true; v.preload = 'auto'; v.playsInline = true;
        v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 0) * 0.1); };
        v.onseeked = () => { toJpeg(v, v.videoWidth, v.videoHeight).then(thumb => finish({ w: v.videoWidth, h: v.videoHeight, duration: v.duration || 0, thumb })); };
        v.onerror = () => finish({ w: 0, h: 0, duration: 0, thumb: null, unsupported: true });
        setTimeout(() => finish({ w: v.videoWidth || 0, h: v.videoHeight || 0, duration: v.duration || 0, thumb: null }), 15000);
        v.src = url;
      });
    }
    return Promise.resolve({ w: 0, h: 0, duration: 0, thumb: null });
  }
  /* uploadMedia(blob, {name, kind, w, h, duration, thumb: Blob, from, onProgress({loaded, total, phase}), signal})
     -> Promise<media record> once it is in content.media. Streams the bytes (POST media), then the thumb
     (POST media-thumb), then pushes the record with one op. Re-importing identical bytes reuses the record. */
  function uploadMedia(blob, meta) {
    meta = meta || {};
    if (!store || !store.state) return Promise.reject(new Error('Open a project first.'));
    if (!store.status.ok) return Promise.reject(new Error('Editing is paused while offline.'));
    const s = store, name = meta.name || blob.name || 'media';
    const kind = meta.kind || (/^video\//.test(blob.type) ? 'video' : 'image');
    const needProbe = (kind === 'image' || kind === 'video') && (!meta.w || !meta.h || !meta.thumb);
    return (needProbe ? probe(blob, kind).catch(() => ({})) : Promise.resolve({})).then(pr => {
      const w = meta.w || pr.w || 0, h = meta.h || pr.h || 0, duration = meta.duration || pr.duration || 0, thumbBlob = meta.thumb || pr.thumb || null;
      const url = SS.apiUrl('media', s.params({ name, kind, w: w ? Math.round(w) : '', h: h ? Math.round(h) : '', duration: duration ? (+duration).toFixed(3) : '', mime: blob.type || '' }));
      return new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('POST', url);
        x.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
        x.upload.onprogress = e => { if (meta.onProgress) meta.onProgress({ loaded: e.loaded, total: e.lengthComputable ? e.total : blob.size, phase: 'upload' }); };
        x.onload = () => {
          let m = {}; try { m = JSON.parse(x.responseText); } catch (e) { /* not JSON */ }
          if (x.status >= 200 && x.status < 300 && m.ok !== false && m.media) resolve(m.media);
          else reject(new Error(m.error || 'The signing service refused ' + name + ' (' + x.status + ').'));
        };
        x.onerror = () => reject(new Error('Uploading ' + name + ' failed. Check the connection to the Signing service.'));
        x.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }));
        if (meta.signal) { if (meta.signal.aborted) { reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true })); return; } meta.signal.addEventListener('abort', () => x.abort(), { once: true }); }
        x.send(blob);
      }).then(media => {
        if (meta.onProgress) meta.onProgress({ loaded: blob.size, total: blob.size, phase: 'thumb' });
        const thumbP = media.thumb ? Promise.resolve(media.thumb) : thumbBlob
          ? SS.postBlob('media-thumb', s.params({ id: media.id }), thumbBlob).then(r => r.thumb).catch(() => null) : Promise.resolve(null);
        return thumbP.then(thumb => {
          if (s !== store || !store.state) throw new Error('The project changed during the import.');
          const rec = { id: media.id, kind: media.kind || kind, name: meta.displayName || name, file: media.file, thumb: thumb || null,
            w: media.w || Math.round(w) || 0, h: media.h || Math.round(h) || 0, duration: media.duration || +duration || 0,
            bytes: media.bytes || blob.size, mime: media.mime || blob.type || '', from: meta.from || null };
          const list = store.state.content.media, i = list.findIndex(x => x.id === rec.id);
          if (i >= 0) {
            const ex = list[i];
            if (!ex.thumb && thumb) commit('Add thumbnail', [OPS.set(['content', 'media', i, 'thumb'], thumb)], { undo: false, quiet: true });
            return Object.assign({}, ex, !ex.thumb && thumb ? { thumb } : {});
          }
          return commit('Add ' + rec.name, [OPS.push(['content', 'media'], rec)], { undo: false }).then(r => {
            if (!r.ok) throw new Error(r.error);
            if (meta.onProgress) meta.onProgress({ loaded: blob.size, total: blob.size, phase: 'done' });
            return rec;
          });
        });
      });
    });
  }

  /* ================================================================ arranging fields
     arrange(state, signers, pageId, region) -> {signerId: marker}: M.arrange's tidy rows, with room for the certificate
     caption. M.arrange gives a field 62 % of its cell, but drawFieldLine prints the name and title under the line at a
     size taken from the page's short side (about 11 mm under the line on A4), so from three rows on each row's title
     ran into the next row's box and number badge, and ink signed at the top of that box touched it on paper. With the
     line style and captions on, a field here is never taller than its cell minus that caption and a 1 % gap. */
  const ARRANGE_REGION = { x: 0.08, y: 0.62, w: 0.84, h: 0.3 };
  function captionReserve(st) {
    const s = st.settings || {};
    if (s.fieldStyle !== 'line' || s.captions === 'none') return 0;
    const u = Math.min(st.doc.w, st.doc.h) / st.doc.h;                     // the page's short side, in page heights
    return u * (0.006 + 0.022 * 1.25 + (s.captions === 'titles' ? 0.019 : 0.004)) + u * 0.01;
  }
  function arrange(st, signers, pageId, region) {
    region = region || ARRANGE_REGION;
    const n = signers.length, out = {};
    if (!n || !st) return out;
    st = M.pageState(st, pageId);   // the page's own shape (sign-page-sizes)
    const pa = M.docAspect(st), aspect = 3, cap = captionReserve(st);
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols), cellW = region.w / cols, cellH = region.h / rows;
      // The line sits at 0.86 of the field; the caption hangs below it: 0.86 fh + cap <= cellH.
      const fh = Math.min(cellH * 0.62, cellW * pa / aspect * 0.86, cap ? (cellH - cap) / 0.86 : Infinity);
      if (!best || fh > best.fh) best = { cols, rows, fh, cellW, cellH };
    }
    signers.forEach((s, i) => {
      const r = Math.floor(i / best.cols), c = i % best.cols;
      const inRow = r === best.rows - 1 ? n - r * best.cols : best.cols;
      const offset = (best.cols - inRow) * best.cellW / 2;
      out[s.id] = C_().clampMarker({ page: pageId, cx: region.x + offset + best.cellW * (c + 0.5), cy: region.y + best.cellH * (r + 0.42), h: Math.max(0.03, best.fh), aspect }, pa);
    });
    return out;
  }
  const C_ = () => SS.compose;

  /* ================================================================ empty fields (editor and preview only, never printed)
     drawWaitingFields(ctx, state, pageId, rect, {ink, skip}): the dashed box and "Awaiting signature" for every
     unsigned field on the page. The engine's drawPlaceholder also prints the display name in grey; with the certificate
     line style drawFieldLine already prints that name and title under the line, so the grey copy repeated it, and in a
     crowded layout (a 10-16 mm box on A4) the line ran through it so it read as crossed out. Here the grey name only
     appears when nothing else names the field, and every placeholder glyph stays above the signature line. Callers
     draw C.drawAutographs with placeholders:false first. */
  function drawWaitingFields(g, st, pageId, rect, o) {
    const C = SS.compose;
    if (!C || !st || !g) return;
    o = o || {};
    const look = M.pageLook(st, pageId), lines = look.fieldStyle === 'line', unit = C.unit(rect), L = C.pageLuma(st, pageId);
    M.onPage(st, pageId).forEach(s => {
      if (s.signature || s.id === o.skip) return;
      const box = C.boxRect(s.marker, rect);
      if (!(box.w > 0 && box.h > 0)) return;
      // Drawn in the field's own ink, so an empty field shows on a dark part of the page as well as on a light one.
      const ink = o.ink || C.fieldInk(st, s, L).color;
      const named = lines && look.captions !== 'none' && !!M.caption(s);          // the line's caption names the field
      g.save();
      g.strokeStyle = ink; g.globalAlpha = 0.6; g.lineWidth = Math.max(1, unit * 0.0016);
      g.setLineDash([unit * 0.008, unit * 0.006]);
      g.beginPath();
      const r = Math.min(box.h * 0.12, 14);
      if (g.roundRect) g.roundRect(box.x, box.y, box.w, box.h, r); else g.rect(box.x, box.y, box.w, box.h);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      const cx = box.x + box.w / 2, maxW = box.w * 0.92;
      let aY = box.y + box.h / 2, nY = named ? null : aY + unit * 0.028;
      if (lines) {
        const limit = box.y + box.h * 0.86 - unit * 0.005;                      // the signature line (drawFieldLine)
        if (nY != null && nY > limit) { nY = limit; aY = Math.min(aY, nY - unit * 0.028); }
        if (aY > limit) aY = limit;
      }
      g.font = '600 ' + (unit * 0.02) + 'px ' + SS.FONT;
      g.fillText('Awaiting signature', cx, aY, maxW);
      if (nY != null) {
        g.globalAlpha = 0.5;
        g.font = '500 ' + (unit * 0.016) + 'px ' + SS.FONT;
        g.fillText(M.displayName(st, s), cx, nY, maxW);
      }
      g.restore();
    });
  }

  /* ================================================================ live signing actions (one implementation)
     Sign here, Send to a guest screen, Clear signature, Stop signing, the per-operator unlock of a signed field and the
     last device used live here once, so the canvas mini toolbar, Up next and the Inspector share the same guards, copy
     and state. Every one is a live action: it bypasses the on-air lock and never the offline pause. */
  function canEdit() { return !store || !store.state ? 'Open or create a project first.' : store.status.ok ? true : 'Editing is paused while offline.'; }
  const signedUnlocked = new Set();            // signer ids the operator unlocked to adjust (never in the record)
  function isSignedUnlocked(id) { return signedUnlocked.has(id); }
  function setSignedUnlocked(id, unlocked) {
    const was = signedUnlocked.has(id);
    if (unlocked) signedUnlocked.add(id); else signedUnlocked.delete(id);
    if (was !== !!unlocked) emit('signedunlock', { id, unlocked: !!unlocked });
  }
  /* unlockSigned(id, {confirm: false}) -> Promise<bool>: asks "Move a signed field?" first (DESIGN §17). */
  function unlockSigned(id, o) {
    const st = state(), s = st && st.signers[id];
    if (!s || !s.signature) return Promise.resolve(false);
    if (signedUnlocked.has(id)) return Promise.resolve(true);
    const ce = canEdit();
    if (ce !== true) { toast(ce, { kind: 'warn' }); return Promise.resolve(false); }
    const ask = o && o.confirm === false ? Promise.resolve(true)
      : confirmDialog({ title: 'Move a signed field?', body: M.displayName(st, s) + "'s handwriting moves with the field.", ok: 'Unlock' });
    return ask.then(ok => { if (ok && state() && state().signers[id]) setSignedUnlocked(id, true); return !!ok; });
  }
  /* Devices are {device: 'studio' | 'tablet' | 'kiosk', client (null = the first free tablet), name}. Studio.devices()
     entries ({client, role, name}) are accepted too. */
  const LAST_DEVICE = 'showave.signing.lastDevice';
  function normDevice(d) {
    if (!d) return { device: 'tablet', client: null, name: '' };
    if (d.device === 'studio' || d.client === 'studio' || d.role === 'studio') return { device: 'studio', client: null, name: 'this PC' };
    if (d.device === 'tablet' || d.device === 'kiosk') return { device: d.device, client: d.client || null, name: d.name || (d.device === 'kiosk' ? 'Guest screen' : '') };
    return { device: d.role === 'kiosk' ? 'kiosk' : 'tablet', client: d.client || null, name: d.role === 'kiosk' ? 'Guest screen' : d.name || '' };
  }
  function deviceWhere(d) {
    d = normDevice(d);
    if (d.device === 'studio') return 'this PC';
    if (d.device === 'kiosk') return 'the guest screen';
    if (!d.client) return 'the first free tablet';
    const live = devices().find(x => x.client === d.client);
    return live ? live.name : d.name || 'a tablet';
  }
  function lastDeviceKey() { return store ? store.project + '.' + store.channel : ''; }
  /* The last device this operator sent someone to (per project and channel), or null. */
  function lastDevice() {
    const all = U.store.get(LAST_DEVICE, {}) || {}, d = all[lastDeviceKey()];
    return d && typeof d === 'object' && d.device ? d : null;
  }
  function rememberDevice(d) {
    if (!store) return;
    d = normDevice(d);
    const all = Object.assign({}, U.store.get(LAST_DEVICE, {}) || {});
    all[lastDeviceKey()] = { device: d.device, client: d.client, name: d.name };
    U.store.set(LAST_DEVICE, all);
    emit('lastdevice', all[lastDeviceKey()]);
  }
  /* liveGate(signerId) -> null when Sign here / Send can start, else the reason (DESIGN §17 copy). */
  function liveGate(id) {
    const st = state();
    if (!st) return 'Open or create a project first.';
    if (!store.status.ok) return 'Editing is paused while offline.';
    const s = st.signers[id];
    if (!s) return 'Select a signature field.';
    const name = M.displayName(st, s);
    if (s.signature) return name + ' has already signed.';
    if (!s.marker || !M.page(st, s.marker.page)) return 'Place ' + name + "'s field on a page first.";
    const ses = st.session;
    if (ses) {
      if (ses.signerId === id) return name + ' is signing now.';
      const who = st.signers[ses.signerId];
      return (who ? M.displayName(st, who) : 'Someone') + ' is signing. Wait for them to confirm.';
    }
    return null;
  }
  /* startSigning(signerId, device) -> Promise<commit result>. Commits the session (require: nobody is signing), then
     opens the pad on this PC or tells the operator where the person was sent. */
  function startSigning(id, dev) {
    const why = liveGate(id);
    if (why) { toast(why, { kind: 'warn' }); return Promise.resolve({ ok: false, error: why }); }
    const d = normDevice(dev), st = state(), s = st.signers[id], name = M.displayName(st, s), s0 = store, pg = s.marker.page;
    const where = deviceWhere(d);
    const session = { signerId: id, device: d.device, client: d.device === 'studio' ? s0.client : d.client, startedAt: s0.now(), strokes: [] };
    return commit(d.device === 'studio' ? 'Sign here: ' + name : 'Send ' + name + ' to ' + where, [OPS.set(['session'], session)],
      { live: true, undo: false, key: 'signing-session', require: [{ path: ['session'], eq: null }],
        conflictText: 'Someone else started signing first. Check Up next, then try again.' }).then(r => {
      if (!r.ok || s0 !== store) return r;
      rememberDevice(d);
      if (d.device === 'studio') announce(name + ' is signing on this PC.');
      else { announce('Sent ' + name + ' to ' + where + '.'); toast('Sent ' + name + ' to ' + where + '.'); }
      const live = onAirPage();
      // On a designed scene with their piece (sign-live-scene-2026-11-28): nothing to take when it is on Programme;
      // else that scene is the one to take.
      let on = null;
      try { on = signSceneFind(id, state()); } catch (_) { on = null; }
      if (on && on.field) { if (on.id !== state().settings.scene) toast(on.name + ' is not on air. Take it so the audience sees the ink.'); }
      else if (live !== pg && state()) {
        const pi = M.pageIndex(state(), pg) + 1;
        toast('Page ' + pi + ' is not on air. Take a Signing scene of page ' + pi + ' so the audience sees the ink.');
      }
      if (d.device === 'studio') openPad(id);
      return r;
    });
  }
  const signHere = id => startSigning(id, { device: 'studio' });
  /* openPad(signerId): the signing pad for a session this window already holds. The canvas docks it over the stage
     (command canvas.signPad); without the canvas it covers the page. */
  let bodyPad = null;
  function openPad(id) {
    if (has('canvas.signPad') && commandState('canvas.signPad', id).enabled) { run('canvas.signPad', id); return; }
    if (!SS.SignPad) { toast('The signing pad is not available in this build.', { kind: 'error' }); return; }
    if (bodyPad && bodyPad.signerId === id) return;
    let host = null;
    const freeHost = () => { if (!host) return; const h = host; host = null; try { const bc = Studio.module('bcstudio'); if (bc && typeof bc.padHost === 'function') bc.padHost(false, h); else h.remove(); } catch (e) { h.remove(); } };
    try {
      if (bodyPad) { const p = bodyPad; bodyPad = null; try { p.close('exit'); } catch (e) { /* closed */ } }
      // sign-polish-2026-11-30 (F): in Show, while Sign's Studio covers it, the pad opens in a panel beside the show (over
      // Scenes and Preview, up to Programme), so Programme stays in sight; otherwise it covers the page, as before.
      try { const bc = Studio.module ? Studio.module('bcstudio') : null; host = bc && typeof bc.padHost === 'function' ? bc.padHost() : null; } catch (e) { host = null; }
      const pad = new SS.SignPad({ store, signerId: id, mount: host || doc.body, device: 'studio',
        notify: (m, k) => toast(m, { kind: k === 'error' ? 'error' : k === 'warn' ? 'warn' : 'info' }),
        confirm: (title, body, ok, cancel) => confirmDialog({ title, body, ok, cancel }),
        onClose: reason => {
          if (bodyPad === pad) { bodyPad = null; doc.body.classList.remove('sg-bodypad'); }
          freeHost();                                                 // sign-polish-2026-11-30 (F)
          const st = state(), s = st && st.signers[id];
          if (reason === 'confirmed' && s) announce('Signed: ' + M.displayName(st, s));
          emit('signpad', { id, open: false, reason });
        } });
      // SHOWAVE's window theme repaints every [role="dialog"] that is not docked; the pad keeps its own look.
      if (pad && pad.root) {
        pad.root.classList.add('is-docked');
        if (host) pad.root.setAttribute('aria-modal', 'false');     // beside the show: the rest of Sign stays usable (F)
        // Esc cancels, like every dialog here (the pad keeps its own "Discard this signature?" when there is ink).
        pad.root.addEventListener('keydown', e => {
          if (e.key !== 'Escape' || e.defaultPrevented || bodyPad !== pad) return;
          e.preventDefault(); e.stopPropagation();
          try { pad.cancel(); } catch (err) { console.error(err); }
        });
      }
      bodyPad = pad;
      // The full-window pad covers the workspace: its own questions ("Discard this signature?"), notices and the Take
      // guards are lifted above it while it is open (openlive-signing-live.css "sg-bodypad").
      if (!host) doc.body.classList.add('sg-bodypad');
      emit('signpad', { id, open: true });
    } catch (e) {
      freeHost();
      toast('The signing pad could not open: ' + (e.message || e), { kind: 'error' });
      commit('Cancel signing', [OPS.set(['session'], null)], { require: [{ path: ['session', 'signerId'], eq: id }], live: true, undo: false, quiet: true });
    }
  }
  /* clearSignature(signerId) -> Promise<bool>: confirm (DESIGN §17), then a snapshot before the change. */
  function clearSignature(id) {
    const st = state(), s = st && st.signers[id];
    if (!s || !s.signature) return Promise.resolve(false);
    if (!store.status.ok) { toast('Editing is paused while offline.', { kind: 'warn' }); return Promise.resolve(false); }
    const name = M.displayName(st, s);
    return confirmDialog({ title: 'Clear ' + name + "'s signature?", body: 'The handwriting leaves every page and export. A copy stays in Record › History.',
      ok: 'Clear signature', danger: true }).then(ok => {
      if (!ok || !state()) return false;
      const ops = [OPS.set(['signers', id, 'signature'], null)];
      if (state().session && state().session.signerId === id) ops.push(OPS.set(['session'], null));
      return commit('Clear signature: ' + name, ops, { live: true, undo: false, snapshotBefore: true })
        .then(r => { if (r.ok) { setSignedUnlocked(id, false); announce('Signature cleared: ' + name); } return !!r.ok; });
    });
  }
  /* stopSigning(signerId, {confirm: false}) -> Promise<bool>: ends a session that has not been confirmed. */
  function stopSigning(id, o) {
    const st = state(), s = st && st.signers[id];
    if (!s || !st.session || st.session.signerId !== id) return Promise.resolve(false);
    const name = M.displayName(st, s);
    const ask = o && o.confirm === false ? Promise.resolve(true)
      : confirmDialog({ title: 'Stop ' + name + "'s signature?", body: 'The ink so far leaves the screen. ' + name + ' can sign again afterwards.', ok: 'Stop signing', danger: true });
    return ask.then(ok => !ok ? false : commit('Stop signing: ' + name, [OPS.set(['session'], null)],
      { require: [{ path: ['session', 'signerId'], eq: id }], live: true, undo: false }).then(r => !!r.ok));
  }

  /* ================================================================ core commands */
  function registerCoreCommands() {
    const core = (id, def) => command(id, def);
    core('project.new', { needsProject: false, run: a => newProjectDialog(a) });
    core('project.open', { needsProject: false, run: () => openDialog() });
    core('project.duplicate', { run: () => duplicateProject() });
    core('project.archive', { run: () => archiveProject() });
    core('project.backup', { run: () => backupNow(), enabled: () => store && store.status.ok ? true : 'The Signing service is not connected.' });
    core('project.rehearsalFromLive', { run: () => rehearsalFromLive(false), enabled: () => store && store.status.ok ? true : 'The Signing service is not connected.' });
    core('edit.undo', { run: () => undoRedo(false), enabled: () => undoStack.length ? true : 'Nothing to undo', label: () => 'Undo' + (undoStack.length ? ' ' + undoStack[undoStack.length - 1].label : '') });
    core('edit.redo', { run: () => undoRedo(true), enabled: () => redoStack.length ? true : 'Nothing to redo' });
    const toggleView = (id, key) => core(id, { needsProject: false, run: () => setView({ [key]: !view[key] }), checked: () => !!view[key] });
    toggleView('view.rulers', 'rulers'); toggleView('view.guides', 'guides'); toggleView('view.snap', 'snap');
    toggleView('view.snap.page', 'snapPage'); toggleView('view.snap.guides', 'snapGuides'); toggleView('view.snap.objects', 'snapObjects');
    toggleView('view.snap.spacing', 'snapSpacing'); toggleView('view.margin', 'margin'); toggleView('view.fieldNumbers', 'fieldNumbers');
    core('view.panels', { needsProject: false, enabled: () => global.OpenLiveAreas && OpenLiveAreas.get('signing') ? true : 'Panels need the SHOWAVE area manager.',
      run: () => { const a = root.querySelector('#menus .menu-top[data-sg-menu="view"]'); OpenLiveAreas.openPanelPicker('signing', a); } });
    core('view.resetPanels', { needsProject: false, enabled: () => global.OpenLiveAreas && OpenLiveAreas.get('signing') ? true : 'Panels need the SHOWAVE area manager.',
      run: () => { const m = OpenLiveAreas.get('signing'); if (m && m.reset) m.reset(); } });
    core('view.shortcuts', { needsProject: false, run: () => shortcutSheet() });
    ['select', 'hand', 'text', 'field', 'rect', 'ellipse', 'line'].forEach(t => core('tool.' + t, { run: () => setTool(t), checked: () => tool === t }));
    core('page.prev', { run: () => stepPage(-1), enabled: () => M.pageIndex(state(), pageId) > 0 ? true : 'This is the first page' });
    core('page.next', { run: () => stepPage(1), enabled: () => M.pageIndex(state(), pageId) < state().content.pages.length - 1 ? true : 'This is the last page' });
    core('show.guest', { run: () => openGuestScreen() });
    core('show.output', { run: () => openOutput() });
    core('show.goToShow', { enabled: () => { const p = goShowPlan(); return p.action === 'none' || p.action === 'blocked' ? p.why : true; }, run: arg => goToShow(typeof arg === 'string' ? arg : '') });
    core('show.identify', { enabled: noAudience, run: () => audienceSend({ type: 'identify' }) });
    core('show.lineup', { enabled: noAudience, checked: () => audienceLook().lineup, run: () => setAudienceLook('lineup', !audienceLook().lineup) });
    core('show.audienceBlackout', { enabled: noAudience, checked: () => audienceLook().blackout, run: () => setAudienceLook('blackout', !audienceLook().blackout) });
    core('show.outputUrl', { run: () => copyText(outputUrl(true), 'Output URL copied. Add it as a browser source in OBS') });
    core('show.sourceSettings', { run: () => copyText(JSON.stringify(sourceSettings()), 'Source settings copied. In Show Grid or Broadcast choose Add source › Graphics › Sign · live autograph') });
    core('show.celebrate', {
      enabled: () => {
        const st = state(); if (!store.status.ok) return 'Offline';
        const sc = st && M.liveScene(st);
        if (!sc) return 'Take a scene first';
        if (sc.type === 'black') return 'Black is on air. Celebrations do not show on black.';
        if (sc.celebrate === false) return 'Celebrations are off for ' + sceneLabel(st, sc) + '. Turn them on in Inspector › Show › Scene.';
        return true;
      },
      run: () => {
        const st = state(), cel = st.settings.celebration || {};
        if (cel.style === 'none') { toast('The celebration style is None. Choose one in Inspector › Show › Celebration.', { kind: 'warn' }); return; }
        return commit('Replay celebration', [OPS.set(['celebration'], { id: U.uid('w'), at: store.now(), style: cel.style || 'fireworks', scene: st.settings.scene })], { live: true, undo: false })
          .then(r => { if (r.ok) announce('Celebration on air.'); return r; });
      }
    });
    core('show.autoAdvance', { needsProject: false, run: () => prefs.set('autoAdvance', !prefs.get('autoAdvance')), checked: () => !!prefs.get('autoAdvance') });
    core('show.lockOnAir', { needsProject: false, run: () => prefs.set('lockOnAir', !prefs.get('lockOnAir')), checked: () => !!prefs.get('lockOnAir') });
    core('save', { needsProject: false, run: () => toast(store && store.state ? 'Saved automatically · rev ' + store.rev : 'Nothing to save. Open or create a project.') });
    core('area.next', { needsProject: false, run: () => cycleArea(1) });
    core('area.prev', { needsProject: false, run: () => cycleArea(-1) });
    // file.export falls back to the inspector's Deliver tab until the export module registers its own.
    core('file.export', { run: () => revealInspector({ tab: 'deliver', section: 'export', flash: true }), enabled: () => has('inspector.reveal') ? true : 'Needs the Export panel, which is not loaded.', fallback: true });
  }

  /* ================================================================ keyboard (DESIGN §16) */
  const BINDINGS = [
    // [key, command, arg, scope]  scope: g = global (also inside inputs), w = workspace (not in editable fields)
    ['Ctrl+Enter', 'show.take', null, 'g'], ['Ctrl+Shift+KeyB', 'show.fadeToBlack', null, 'g'], ['Ctrl+KeyS', 'save', null, 'g'],
    ['KeyV', 'tool.select', null, 'w'], ['KeyH', 'tool.hand', null, 'w'], ['KeyT', 'tool.text', null, 'w'], ['KeyF', 'tool.field', null, 'w'],
    ['KeyR', 'tool.rect', null, 'w'], ['KeyO', 'tool.ellipse', null, 'w'], ['KeyL', 'tool.line', null, 'w'],
    ['Ctrl+KeyZ', 'edit.undo', null, 'w'], ['Ctrl+Shift+KeyZ', 'edit.redo', null, 'w'], ['Ctrl+KeyY', 'edit.redo', null, 'w'],
    ['BracketLeft', 'show.pvwPrev', null, 'w'], ['BracketRight', 'show.pvwNext', null, 'w'],
    ['Alt+KeyN', 'signatories.sendNext', null, 'w'], ['PageUp', 'page.prev', null, 'w'], ['PageDown', 'page.next', null, 'w'],
    ['Ctrl+Equal', 'zoom.in', null, 'w'], ['Ctrl+NumpadAdd', 'zoom.in', null, 'w'], ['Ctrl+Minus', 'zoom.out', null, 'w'], ['Ctrl+NumpadSubtract', 'zoom.out', null, 'w'],
    ['Ctrl+Digit0', 'zoom.fit', null, 'w'], ['Shift+Digit0', 'zoom.actual', null, 'w'], ['Shift+Digit1', 'zoom.fit', null, 'w'], ['Shift+Digit2', 'zoom.selection', null, 'w'],
    ['Shift+KeyR', 'view.rulers', null, 'w'], ['Ctrl+Semicolon', 'view.guides', null, 'w'], ['Ctrl+Quote', 'view.snap', null, 'w'],
    ['Ctrl+KeyF', 'signatories.find', null, 'w'], ['Ctrl+Shift+KeyV', 'signatories.paste', null, 'w'],
    ['Ctrl+KeyO', 'project.open', null, 'w'], ['Ctrl+Shift+KeyK', 'file.import', null, 'w'], ['Ctrl+Shift+KeyE', 'file.export', null, 'w'],
    ['Ctrl+Shift+KeyG', 'gallery.open', null, 'w'],
    // sign-polish-2026-11-30 (E): Print… (never the browser's own print of Sign's window) and Sign here for the one up next.
    ['Ctrl+KeyP', 'file.print', null, 'g'], ['F9', 'signatories.signHere', null, 'w'],
    ['F6', 'area.next', null, 'w'], ['Shift+F6', 'area.prev', null, 'w'], ['Shift+Slash', 'view.shortcuts', null, 'w']
  ];
  for (let i = 1; i <= 9; i++) BINDINGS.push(['Digit' + i, 'show.pvwIndex', i, 'w']);
  // Punctuation by character, so other keyboard layouts reach the same command ("Char:" names ignore Shift).
  [['Char:?', 'view.shortcuts'], ['Char:[', 'show.pvwPrev'], ['Char:]', 'show.pvwNext'], ['Ctrl+Char:=', 'zoom.in'], ['Ctrl+Char:+', 'zoom.in'],
    ['Ctrl+Char:-', 'zoom.out'], ['Ctrl+Char:;', 'view.guides'], ["Ctrl+Char:'", 'view.snap']].forEach(a => BINDINGS.push([a[0], a[1], null, 'w']));
  const BIND = Object.create(null);
  BINDINGS.forEach(b => { BIND[b[0]] = b; });
  /* Letters match by character (Ctrl+Z is the key labelled Z on every layout), digits, F-keys and PageUp/Down by
     physical code (Shift changes their character), punctuation by character, and Enter only by code, so Numpad
     Enter never takes. */
  function keyNames(e) {
    const ctrl = e.ctrlKey || e.metaKey ? 'Ctrl+' : '', alt = e.altKey ? 'Alt+' : '', shift = e.shiftKey ? 'Shift+' : '';
    const k = e.key || '', out = [];
    if (/^[a-z]$/i.test(k)) out.push(ctrl + alt + shift + 'Key' + k.toUpperCase());
    else if (k.length === 1) out.push(ctrl + alt + 'Char:' + k);
    // A letter's physical code is used only with Alt (macOS turns Alt+N into another character).
    if (e.code && (!/^Key[A-Z]$/.test(e.code) || e.altKey)) out.push(ctrl + alt + shift + e.code);
    if (k.length > 1 && k !== 'Enter') out.push(ctrl + alt + shift + k);
    return out;
  }
  function isEditable(t) {
    if (!t || t.nodeType !== 1) return false;
    if (t.isContentEditable) return true;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
    if (t.tagName === 'INPUT') return !['checkbox', 'radio', 'button', 'range', 'color', 'submit'].includes((t.type || '').toLowerCase());
    return false;
  }
  function onKeyDown(e) {
    if (e.defaultPrevented || e.isComposing || e.repeat && /Enter$/.test(e.code)) return;
    const d = e.target && e.target.ownerDocument || doc;
    if (openDialogs.length || chain(d).length) return;
    const name = keyNames(e).find(n => BIND[n]);
    const b = name && BIND[name];
    if (!b) return;
    if (b[3] === 'w' && isEditable(e.target)) return;
    // Space-hold Hand, canvas-scope and list-scope keys belong to the focused module (it calls preventDefault).
    e.preventDefault();
    run(b[1], b[2]);
  }
  /* The panels on screen in reading order: every docked area of the layout (the Show layout's Scenes, Preview, Take and
     Outputs too), skipping hidden, inert or off-screen ones. The panel manager hides an area with visibility and moves it
     off-screen, so offsetParent alone used to send F6 into the hidden Document panel and stall. */
  function areaOrder() {
    if (!mainEl) return [];
    const shown = [...mainEl.querySelectorAll(':scope > .ol-area[data-area-state="docked"]')].filter(a => !a.inert && a.style.visibility !== 'hidden' && a.clientWidth > 0)
      .map(a => { const r = a.getBoundingClientRect(); return { a, x: Math.round(r.left), y: Math.round(r.top) }; })
      .sort((p, q) => (p.y - q.y) || (p.x - q.x)).map(p => p.a.querySelector('.ol-area-content') || p.a);
    if (shown.length) return shown;
    return ['library', 'document', 'scenes', 'programme', 'inspector'].map(r => hosts[r]).filter(h => h && h.isConnected && h.offsetParent !== null);
  }
  function cycleArea(dir) {
    const order = areaOrder();
    if (!order.length) return;
    const cur = order.findIndex(h => h.contains(doc.activeElement));
    const next = order[(cur + dir + order.length) % order.length];
    // Each area names its landing target with data-sg-focus (the active tab, the canvas stage, the roving scene card,
    // the programme monitor). The fallback never lands on a control that acts on air (TAKE, Celebrate now, Stop
    // celebration: data-sg-onair), so F6 then Space or Enter can never take a scene or fire a celebration (DESIGN §16).
    const shown = n => n.offsetParent !== null && !n.disabled && !n.closest('[hidden],[inert]');
    let f = [...next.querySelectorAll('[data-sg-focus]')].find(shown);
    if (!f) f = [...next.querySelectorAll('[tabindex="0"],button,input,select,textarea')].find(n => shown(n) && n.tabIndex >= 0 && !n.closest('[data-sg-onair]'));
    if (!f && !next.hasAttribute('tabindex')) next.tabIndex = -1;
    (f || next).focus({ preventScroll: false });
    flash(next.closest('.ol-area') || next);
  }
  function shortcutSheet() {
    const rows2 = [
      ['Global', 'Ctrl+Enter', 'Take'], ['Global', 'Ctrl+Shift+B', 'Fade to black'], ['Global', 'Ctrl+S', 'Show the save state'],
      ['Workspace', 'Alt+1 · Alt+2', 'Design layout · Show layout'],
      ['Scenes list', '↑ ↓ · Enter · Double-click', 'Preview the scene · Preview · Take'],
      ['Scenes list', 'F2 · Ctrl+D · Alt+↑ ↓ · Del', 'Rename · Duplicate · Move · Delete'],
      ['Workspace', 'V · H · T · F · R · O · L', 'Select · Hand · Text · Signature field · Rectangle · Ellipse · Line'],
      ['Workspace', 'Space (hold)', 'Hand'], ['Workspace', 'Ctrl+Z · Ctrl+Shift+Z', 'Undo · Redo (design only)'],
      ['Workspace', '1–9 · [ · ]', 'Arm scene 1–9 into PVW · Previous PVW · Next PVW'], ['Workspace', 'Alt+N', 'Send next signatory'],
      ['Workspace', 'PageUp · PageDown', 'Previous · next page'], ['Workspace', 'Ctrl+= · Ctrl+− · Ctrl+0', 'Zoom in · Zoom out · Fit page'],
      ['Workspace', 'Shift+0 · Shift+1 · Shift+2', '100 % actual size · Fit page · Zoom to selection'],
      ['Workspace', "Shift+R · Ctrl+; · Ctrl+'", 'Rulers · Guides · Snapping'], ['Workspace', 'Ctrl+F', 'Find signatory'],
      ['Workspace', 'Ctrl+Shift+V', 'Paste a list…'], ['Workspace', 'Ctrl+O · Ctrl+Shift+K · Ctrl+Shift+E', 'Open project… · Import… · Export…'],
      ['Workspace', 'Ctrl+Shift+G', 'Templates…'],
      ['Global', 'Ctrl+P', 'Print…'], ['Workspace', 'F9', 'Sign here: the next signatory'], ['Workspace', 'Alt+4', 'Sign panels beside the Studio (Show)'],
      ['Workspace', 'F6 · Shift+F6', 'Next · previous area'],
      ['Canvas', 'Arrows · Shift · Alt', 'Nudge 1 mm · 10 mm · 0.1 mm'], ['Canvas', 'Tab · Shift+Tab', 'Next · previous field in signing order'],
      ['Canvas', 'Enter · Esc', 'Edit text or crop · Leave, then deselect'], ['Canvas', 'Del · Ctrl+D', 'Remove · Duplicate'],
      ['Canvas', 'Ctrl+C · Ctrl+V · Ctrl+A', 'Copy · Paste · Select all fields on the page'],
      ['Canvas', 'Alt+A · Alt+H · Alt+D', 'Align left · centre · right'], ['Canvas', 'Alt+W · Alt+V · Alt+S', 'Align top · middle · bottom'],
      ['Canvas', 'Ctrl+] · Ctrl+[ · Ctrl+Shift+] · Ctrl+Shift+[', 'Forward · Backward · To front · To back'], ['Canvas', 'Alt+F10', 'Focus the mini toolbar'],
      ['Text editor', 'Esc · Ctrl+B · Ctrl+I', 'Commit and leave · Bold · Italic'],
      ['List', '↑ ↓ · Shift+↑ ↓ · Alt+↑ ↓', 'Move · Extend the selection · Reorder'], ['List', 'F2 · Del', 'Rename · Remove'],
      ['Dialog', 'Enter · Esc', 'Default action · Cancel']
    ];
    const table = el('table', 'sg-shortcuts', null, el('tbody', '', null, rows2.map(r => el('tr', '', null, [
      el('th', '', { text: r[0], scope: 'row' }),
      el('td', 'sg-shortcut-keys', null, r[1].split(' · ').map((k, i) => [i ? el('span', 'sg-shortcut-sep', { text: '·' }) : null, kbd(k)]).flat().filter(Boolean)),
      el('td', '', { text: r[2] })]))));
    return dialog({ title: 'Keyboard shortcuts', width: 640, body: el('div', 'sg-shortcuts-wrap', null, table), buttons: [{ label: 'Close', primary: true, default: true, value: true }] }).result;
  }

  /* ================================================================ areas (OpenLiveAreas) */
  let areaManager = null;
  const usableRatio = (px, total, fallback) => total > 0 ? Math.max(.12, Math.min(.85, px / total)) : fallback;
  function tier(w) { return w < 1366 ? { lib: 248, right: 300 } : w < 1600 ? { lib: 272, right: 320 } : { lib: 304, right: 360 }; }
  function installAreas() {
    const A = global.OpenLiveAreas;
    if (!A || typeof A.install !== 'function') { mainEl.classList.add('sg-main-fallback'); return; }
    if (A.get('signing')) { areaManager = A.get('signing'); return; }
    const W = mainEl.clientWidth || global.innerWidth, H = mainEl.clientHeight || (global.innerHeight - 87);
    const t = tier(root.clientWidth || W), LIB = t.lib, RIGHT = t.right;
    const PGM_H = 22 + Math.round(RIGHT * 9 / 16) + 20, SCENES_H = 146;
    const types = Object.keys(REGIONS).map(r => {
      regionEls[r].classList.add('ol-area-native-content');
      return Object.assign({ id: 'signing-' + r, title: REGIONS[r].title, element: regionEls[r] },
        REGIONS[r].minWidth ? { minWidth: REGIONS[r].minWidth } : {}, REGIONS[r].minHeight ? { minHeight: REGIONS[r].minHeight } : {});
    });
    types.push({ id: 'phone-mirror', title: 'Phone Mirror', build: host => global.OpenLivePhoneMirror && global.OpenLivePhoneMirror.build(host) });
    types.push({ id: 'notes', title: 'Notes', build: host => { const n = el('textarea', 'ol-area-notes', { 'aria-label': 'Area notes', placeholder: 'Show notes…' }); host.append(n); } });
    // A split shares its size minus the 2 px divider, so each ratio is pixels / (branch size - 2).
    const centre = { axis: 'column', ratio: usableRatio(H - SCENES_H - 2, H - 2, .8), children: ['signing-document', 'signing-scenes'] };
    const rightCol = W < 1280 ? 'signing-inspector' : { axis: 'column', ratio: usableRatio(PGM_H, H - 2, .29), children: ['signing-programme', 'signing-inspector'] };
    mainEl.classList.add('ol-tool-areas');
    mainEl.dataset.toolAreas = 'signing';
    try {
      areaManager = A.install({ id: 'signing', root: mainEl, types, tree: { axis: 'row', ratio: usableRatio(LIB, W - 2, .19), children: ['signing-library',
        { axis: 'row', ratio: usableRatio(W - LIB - RIGHT - 4, W - LIB - 4, .73), children: [centre, rightCol] }] } });
    } catch (e) {
      console.error('[Signing] area install failed', e);
      mainEl.classList.remove('ol-tool-areas');
      mainEl.classList.add('sg-main-fallback');
      return;
    }
    // Area dividers resize containers without resizing the window: tell canvases (like openlive-tool-areas.js).
    let frame = null;
    const refresh = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => { frame = null; global.dispatchEvent(new Event('resize')); emit('resize'); });
    };
    const ro = new ResizeObserver(refresh);
    Object.keys(regionEls).forEach(r => ro.observe(regionEls[r]));
    global.addEventListener('pagehide', () => { ro.disconnect(); if (frame !== null) cancelAnimationFrame(frame); }, { once: true });
    let reclampFrame = null;
    global.addEventListener('resize', e => {
      if (!e.isTrusted || reclampFrame !== null) return;           // only real window resizes (refresh() above dispatches its own)
      reclampFrame = requestAnimationFrame(() => { reclampFrame = null; reclampAreas(); });
    });
  }
  /* OpenLiveAreas gives each slot its min-width but keeps every split's ratio when the window shrinks, so after the
     window narrowed (1920 to 1366) the Inspector slot overflowed its column: cut at the right edge with its Hide and
     options buttons off-screen. After a real window resize, any split whose side has fallen under its minimum gets its
     ratio recomputed from pixels (as a divider drag would clamp it) and the layout is restored once. */
  function reclampAreas() {
    const m = areaManager;
    if (!m || !m.tree || typeof m.restore !== 'function' || m.maximized || !mainEl) return;
    const W = mainEl.clientWidth, H = mainEl.clientHeight;
    if (!W || !H) return;
    const typeOf = id => { const rec = m.records && m.records.get && m.records.get(id); return rec && m.types && m.types.get ? m.types.get(rec.type) : null; };
    const minOf = (node, axis) => {
      if (!node) return 0;
      if (node.id) { const t = typeOf(node.id); return axis === 'row' ? (t && t.minWidth) || 90 : (t && t.minHeight) || 65; }
      const a = minOf(node.children[0], axis), b = minOf(node.children[1], axis);
      return node.axis === axis ? a + b + 2 : Math.max(a, b);
    };
    let tree, changed = false;
    try { tree = JSON.parse(JSON.stringify(m.tree)); } catch (e) { return; }
    const walk = (node, w, h) => {
      if (!node || node.id || !Array.isArray(node.children) || node.children.length !== 2) return;
      const size = (node.axis === 'row' ? w : h) - 2;
      const lo = minOf(node.children[0], node.axis), hi = minOf(node.children[1], node.axis);
      let r = node.ratio;
      if (size > 0 && lo + hi <= size) {
        if (size * r < lo) r = lo / size;
        if (size * (1 - r) < hi) r = 1 - hi / size;
      }
      if (Math.abs(r - node.ratio) > 1e-4) { node.ratio = Math.max(0.01, Math.min(0.99, r)); changed = true; }
      const s0 = size * node.ratio, s1 = size - s0;
      if (node.axis === 'row') { walk(node.children[0], s0, h); walk(node.children[1], s1, h); }
      else { walk(node.children[0], w, s0); walk(node.children[1], w, s1); }
    };
    walk(tree, W, H);
    if (changed) try { m.restore({ tree, maximized: m.maximized }); } catch (e) { console.error('[Signing] area re-clamp failed', e); }
  }

  /* ================================================================ boot */
  function buildRegions() {
    mainEl = root.querySelector('.sg-main');
    Object.keys(REGIONS).forEach(r => {
      const sec = mainEl.querySelector('[data-sg-region="' + r + '"]') || mainEl.appendChild(el('section', 'sg-region', { 'data-sg-region': r, 'aria-label': REGIONS[r].title }));
      // sg-root: SHOWAVE's shared-view mirror (undock, Add panel) copies only this section into its own document, so the
      // section carries the token and scope class itself (openlive-signing.css "regions").
      sec.classList.add('sg-region', 'sg-region-' + r, 'sg-root');
      regionEls[r] = sec;
      const host = sec.querySelector(':scope > .sg-host') || sec.appendChild(el('div', 'sg-host', { 'data-sg-host': r }));
      const cover = sec.querySelector(':scope > .sg-cover') || sec.appendChild(el('div', 'sg-cover', { hidden: true, 'data-sg-cover': r }));
      hosts[r] = host; covers[r] = cover;
      if (!host.children.length) host.append(el('div', 'sg-missing', { text: 'The ' + MODULE_TITLES[REGIONS[r].owner] + ' panel is not available in this build.' }));
    });
  }
  function boot() {
    if (booted) return;
    root = doc.getElementById('signingRoot');
    if (!root) { console.error('[Signing] #signingRoot is missing'); return; }
    booted = true;
    root.classList.add('sg-root');
    root.dataset.channel = channel; root.dataset.status = 'offline'; root.dataset.sgOnAir = 'false'; root.dataset.project = 'none'; root.dataset.tool = tool;
    root.dataset.active = String(active);
    liveRegion = root.querySelector('.sg-live-region') || root.appendChild(el('div', 'sg-live-region', { 'aria-live': 'polite', role: 'status' }));
    buildRegions();
    buildMenubar();
    buildToolbar();
    buildStatus();
    installMenuDismiss(doc);
    trackFocus(doc);
    installAreas();
    registerCoreCommands();
    doc.addEventListener('keydown', onKeyDown);
    global.addEventListener('showave:workspace-visibility', e => {
      const a = !(e && e.detail && e.detail.active === false);
      if (a === active) return;
      active = a; root.dataset.active = String(a);
      emit('visibility', a); callModules('visibility', a);
    });
    global.addEventListener('openlive:appearancechange', () => { emit('appearance'); callModules('appearance'); refreshChrome(); });
    global.addEventListener('resize', () => refreshChrome());
    global.addEventListener('pagehide', () => { closeStore(); modules.forEach(m => { if (m.mounted && m.def.dispose) try { m.def.dispose(); } catch (e) { /* closing */ } }); });
    on('commands', () => refreshChrome());
    modules.slice().forEach(mountModule);
    refreshChrome();
    hydrated().then(start);
  }
  /* SHOWAVE's session policy keeps localStorage in memory for the app session and hydrates a new page from its
     other open pages (OpenLiveSessionPolicy.ready, <= ~100 ms). Read per-operator preferences only after that. */
  function hydrated() {
    const P = global.OpenLiveSessionPolicy;
    const ready = P && P.ready && typeof P.ready.then === 'function' ? P.ready : Promise.resolve();
    return Promise.race([ready, new Promise(r => setTimeout(r, 400))]).then(() => {
      Object.assign(view, VIEW_DEFAULTS, U.store.get(KEY.view, {}), { zoom: view.zoom });
      Object.assign(showPrefs, SHOW_DEFAULTS, U.store.get(KEY.show, {}));
      emit('view', view, Object.keys(view));
    }, () => {});
  }
  let retryTimer = 0, serviceUp = null;          // null until the service first answers or fails
  function start() {
    clearTimeout(retryTimer);
    listProjects().then(list => {
      serviceUp = true;
      const want = U.qs('project', '') || '';
      const wantCh = U.qs('channel', '') === 'rehearsal' ? 'rehearsal' : null;
      const last = U.store.get(KEY.last, null);
      let id = null, ch = 'live';
      if (want && list.some(p => p.id === want)) { id = want; ch = wantCh || 'live'; }
      else if (last && list.some(p => p.id === last.project)) { id = last.project; ch = last.channel === 'rehearsal' ? 'rehearsal' : 'live'; }
      else if (list.length) id = list[0].id;
      if (id) openProject(id, { channel: ch });
      else { root.dataset.project = 'none'; showCovers('first'); callModules('update', null, { full: true }); emit('state', null, { full: true }); }
      refreshChrome();
    }, e => {
      serviceUp = false;
      root.dataset.project = 'none';
      showCovers('service', e && e.message);
      retryTimer = setTimeout(start, 2500);
      refreshChrome();
    });
  }

  /* ================================================================ public API */
  Object.assign(Studio, {
    on, off, emit,
    register, unregister, module: name => { const m = modules.find(x => x.name === name); return m ? m.def : null; },
    commit, undo: () => undoRedo(false), redo: () => undoRedo(true),
    canUndo: () => !!undoStack.length, canRedo: () => !!redoStack.length,
    select, isSelected, clearSelection: () => select(null),
    setPage, stepPage,
    command, run, has, commandState,
    contribute, contributions: point => (contributions[point] || []).slice(),
    setView, setTool, setPointer,
    setZoom: pct => setView({ zoom: pct == null ? null : +pct }),
    listProjects, openProject, closeProject, newProject: newProjectDialog, createProject, openProjectDialog: openDialog,
    duplicateProject, archiveProject, restoreProject, setChannel, rehearsalFromLive, backup: backupNow,
    uploadMedia, probe, drawWaitingFields, arrange, captionReserve,
    mediaUrl: (mediaId, thumb) => store ? SS.mediaSrc(store, mediaId, thumb) : null,
    mediaImage: (mediaId, thumb) => store ? SS.mediaImage(store, mediaId, thumb) : Promise.resolve(null),
    pageAssets: (pid, thumb) => store ? SS.pageAssets(store, pid, thumb) : Promise.resolve({}),
    openGuestScreen, openOutput, outputUrl, sourceSettings, openedWindow, retargetWindow, presentWindow,
    goToShow, goShowPlan, audienceDisplays, chosenDisplay, chooseDisplay, showDisplay, primeScreens, canAskScreens, audienceLook,
    onAirPage: () => onAirPage(), isOnAir: pid => !!pid && pid === onAirPage(), isLocked, setLocked, lockReason,
    onAirMedia: () => onAirMedia(),
    canEdit,
    devices, announce, revealInspector, docInfo, sceneLabel,
    // Live signing actions (one implementation for the canvas, library and inspector; STUDIO-API §13.1)
    liveGate, startSigning, signHere, sendTo: startSigning, openPad, clearSignature, stopSigning,
    isSignedUnlocked, setSignedUnlocked, unlockSigned, lastDevice, rememberDevice, deviceWhere,
    findLayer: id => state() ? findLayer(state(), id) : null,
    drag: null
  });
  Object.defineProperties(Studio, {
    store: { get: () => store, enumerable: true },
    state: { get: () => state(), enumerable: true },
    rev: { get: () => store ? store.rev : 0, enumerable: true },
    project: { get: () => project, enumerable: true },
    projects: { get: () => projectsCache.slice(), enumerable: true },
    channel: { get: () => channel, enumerable: true },
    status: { get: () => store ? store.status : { ok: false, text: 'No project is open.' }, enumerable: true },
    selection: { get: () => selection, enumerable: true },
    page: { get: () => pageId, enumerable: true },
    view: { get: () => view, enumerable: true },
    tool: { get: () => tool, enumerable: true },
    active: { get: () => active, enumerable: true },
    root: { get: () => root, enumerable: true },
    regions: { get: () => hosts, enumerable: true },
    areas: { get: () => areaManager, enumerable: true },
    onAir: { get: () => Object.assign({}, onAirState), enumerable: true },
    undoState: { get: () => ({ canUndo: !!undoStack.length, canRedo: !!redoStack.length, undoLabel: (undoStack[undoStack.length - 1] || {}).label || '', redoLabel: (redoStack[redoStack.length - 1] || {}).label || '' }), enumerable: true }
  });

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
  else setTimeout(boot, 0);
})(window);
