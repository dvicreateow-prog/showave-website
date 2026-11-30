/* SHOWAVE scene tiles (showave-scene-grid-2026-11-15).
   One view key in a Scenes dock head opens a strip under the head: List, Large or Grid, and a tile-size slider. Grid
   fits as many tiles across as the dock's width allows at that size (one across in a narrow dock, six on a wide second
   screen); Ctrl + mouse wheel (or a pinch) over the tiles zooms them; at the smallest sizes the tiles become a wall of
   pictures (the number and the Preview / Programme edge; the name strip shows on hover or focus). The arrow keys move
   between tiles in two directions. Shared by SHOWAVE Broadcast (openlive-scene-tools.js) and SHOWAVE Sign
   (openlive-signing-live.js). The strip is part of the dock, not a floating menu, so it follows an undocked Scenes
   window. The choice is kept per workspace through the session storage policy, like Broadcast's view key before it.
   Nothing here draws a picture: each dock redraws its tiles at their new size (onChange). */
(function (global) {
  'use strict';
  if (global.ShowaveSceneGrid) return;
  var STYLE_ID = 'showave-scene-grid-style', MIN = 72, SMALL = 124, MEDIUM = 200, GAP = 5;
  var SHAPES = {
    large: '<rect x="2.75" y="3.75" width="10.5" height="8.5" rx="1"/>',
    grid: '<rect x="2.25" y="2.25" width="3.4" height="3.4" rx=".6"/><rect x="6.3" y="2.25" width="3.4" height="3.4" rx=".6"/><rect x="10.35" y="2.25" width="3.4" height="3.4" rx=".6"/><rect x="2.25" y="6.3" width="3.4" height="3.4" rx=".6"/><rect x="6.3" y="6.3" width="3.4" height="3.4" rx=".6"/><rect x="10.35" y="6.3" width="3.4" height="3.4" rx=".6"/><rect x="2.25" y="10.35" width="3.4" height="3.4" rx=".6"/><rect x="6.3" y="10.35" width="3.4" height="3.4" rx=".6"/><rect x="10.35" y="10.35" width="3.4" height="3.4" rx=".6"/>',
    list: '<rect x="2.5" y="3" width="3" height="2.5" rx=".5"/><rect x="2.5" y="6.75" width="3" height="2.5" rx=".5"/><rect x="2.5" y="10.5" width="3" height="2.5" rx=".5"/><path d="M8 4.25h5.5M8 8h5.5M8 11.75h5.5"/>'
  };
  var LABEL = { list: 'List', large: 'Large', grid: 'Grid' };
  var SVG = function (shape) {
    return '<svg xmlns="http://www.w3.org/2000/svg" class="showave-control-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + shape + '</svg>';
  };
  var B = 'html:root #workspaceStudio .bc-scenes', S = ':is(#signingRoot,.sg-root) .sg-lv-scenes';
  var CSS = [
    '.sw-tiles{display:flex;align-items:center;gap:8px;flex-wrap:wrap;box-sizing:border-box;margin:0 0 6px;padding:4px 6px;border:1px solid var(--line2,var(--line,#2a2a2a));border-radius:4px;background:var(--inset,#111);color:var(--n300,#c8cbd0);font-size:10.5px}',
    '.sw-tiles[hidden]{display:none}',
    '.sw-tiles-views{display:inline-flex;gap:2px;padding:1px;border-radius:4px;background:var(--panel,#1a1a1a)}',
    '.sw-tiles-v{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 7px;border:1px solid transparent;border-radius:3px;background:none;color:inherit;font:inherit;cursor:pointer}',
    '.sw-tiles-v .showave-control-icon{width:14px;height:14px}',
    '.sw-tiles-v:hover{background:var(--hover,rgba(255,255,255,.06))}',
    '.sw-tiles-v[aria-checked="true"]{background:var(--color-accent,#0a84ff);color:#fff}',
    '.sw-tiles-v:focus-visible,.sw-tiles-range:focus-visible{outline:2px solid var(--theme-focus,var(--color-accent,#0a84ff));outline-offset:1px}',
    '.sw-tiles-range{flex:1 1 80px;min-width:64px;margin:0;accent-color:var(--color-accent,#0a84ff)}',
    '.sw-tiles-read{min-width:54px;color:var(--n500,#8a8f98);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}',
    '.sw-tiles-key[aria-expanded="true"]{color:var(--color-accent,#0a84ff)}',
    // Broadcast: Grid fits as many across as the dock allows; the wall at the smallest sizes.
    B + '[data-scene-view="fit"] #sceneList{grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--scene-tile-min,150px)),1fr));gap:4px}',
    B + '[data-scene-view] #sceneList{counter-reset:sw-scene}',
    B + '[data-scene-view] .bc-scene{counter-increment:sw-scene;min-width:0}',
    B + '[data-scene-size="s"] .bc-scene::after{content:counter(sw-scene);position:absolute;left:3px;top:3px;z-index:1;min-width:9px;padding:0 3px;border-radius:2px;background:rgba(0,0,0,.66);color:#e8edf5;font:700 9px/13px Inter,"Segoe UI",system-ui,sans-serif;text-align:center;pointer-events:none}',
    B + '[data-scene-size="s"] :is(.bc-scene-default,.bc-scene-monitor-mode){display:none}',
    B + '[data-scene-size="s"] .bc-scene .nm{position:absolute;left:0;right:0;bottom:0;z-index:2;background:rgba(10,14,20,.88);opacity:0;pointer-events:none;transition:opacity .12s}',
    B + '[data-scene-size="s"] .bc-scene:is(:hover,:focus-within) .nm{opacity:1;pointer-events:auto}',
    B + '[data-scene-size="s"] .bc-scene :is(.bc-scene-customize,.bc-scene-settings,.nm>button){display:none}',
    B + '[data-scene-size="s"] .bc-scene.on{box-shadow:0 0 0 2px var(--color-accent)}',
    B + '[data-scene-size="s"] .bc-scene.preview{box-shadow:0 0 0 2px var(--amber)}',
    // Sign: the same three views on the Show layout's Scenes dock.
    S + '[data-scene-view="fit"] .sg-lv-list{grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--scene-tile-min,150px)),1fr));gap:5px;align-content:start}',
    S + '[data-scene-view] .sg-lv-tile{min-width:0}',
    S + '[data-scene-size="m"] .sg-lv-tile-btn{top:3px;right:3px;min-height:17px;padding:1px 4px;font-size:9px}',
    S + '[data-scene-size="m"] .sg-lv-tile-btn.sg-lv-gear{right:48px;width:19px;padding:1px 0}',
    S + '[data-scene-size="m"] .sg-lv-tile .sg-lv-index{top:3px;left:3px;padding:1px 4px}',
    S + '[data-scene-size="s"] :is(.sg-lv-mode,.sg-lv-tile-btn){display:none}',
    S + '[data-scene-size="s"] .sg-lv-tile .sg-lv-index{top:3px;left:3px;padding:0 3px;font-size:8px;line-height:12px}',
    S + '[data-scene-size="s"] .sg-lv-tile .sg-lv-nm{position:absolute;left:0;right:0;bottom:0;z-index:2;min-height:20px;padding:2px 4px;background:rgba(10,14,20,.88);opacity:0;pointer-events:none;transition:opacity .12s}',
    S + '[data-scene-size="s"] .sg-lv-tile:is(:hover,:focus,:focus-within) .sg-lv-nm{opacity:1;pointer-events:auto}',
    S + '[data-scene-size="s"] .sg-lv-row.sg-lv-tile.is-pgm{box-shadow:0 0 0 2px var(--color-accent)}',
    S + '[data-scene-size="s"] .sg-lv-row.sg-lv-tile.is-pvw{box-shadow:0 0 0 2px var(--amber)}',
    S + '[data-scene-view="list"] .sg-lv-list{gap:3px}',
    S + '[data-scene-view="list"] .sg-lv-row.sg-lv-tile{display:grid;grid-template-columns:96px minmax(0,1fr);grid-template-rows:auto auto;align-items:center}',
    S + '[data-scene-view="list"] .sg-lv-tile .sg-lv-thumb{grid-column:1;grid-row:1 / span 2}',
    S + '[data-scene-view="list"] .sg-lv-tile .sg-lv-mode{grid-column:2;grid-row:1;background:none}',
    S + '[data-scene-view="list"] .sg-lv-tile .sg-lv-nm{grid-column:2;grid-row:2;min-width:0}',
    S + '[data-scene-view="list"] .sg-lv-tile .sg-lv-index{top:2px;left:2px;padding:0 3px}',
    S + '[data-scene-view="list"] .sg-lv-tile-btn{display:none}'
  ].join('\n');

  function ensureStyle(doc) {
    if (!doc || doc.getElementById(STYLE_ID)) return;
    var s = doc.createElement('style'); s.id = STYLE_ID; s.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(s);
  }
  function el(doc, tag, cls) { var n = doc.createElement(tag); if (cls) n.className = cls; return n; }
  // How many tiles share the first row of the list.
  function columns(list, sel) {
    var t = list ? list.querySelectorAll(sel) : [], n = 0;
    if (t.length < 2) return 1;
    var top = t[0].offsetTop;
    for (var i = 0; i < t.length && Math.abs(t[i].offsetTop - top) < 3; i++) n++;
    return Math.max(1, n);
  }
  var uid = 0;

  /* o: {panel (carries data-scene-view), head, before (the key goes before it), list, tile (selector), focus (selector
     inside a tile, else the tile), store ('broadcast' | 'signing'), keyId, keyClass, keys (two-direction arrows here),
     onChange(view)}. Returns {columns(), view(), destroy()}. */
  function attach(o) {
    var doc = o.list.ownerDocument, win = doc.defaultView || global, panel = o.panel, list = o.list;
    ensureStyle(doc);
    var prefix = 'showave.' + o.store + '.', VIEW_KEY = prefix + 'sceneView', SIZE_KEY = prefix + 'sceneTile';
    var storage = function () { try { return win.localStorage; } catch (e) { return null; } };
    var read = function (k) { try { var s = storage(); return s ? s.getItem(k) : null; } catch (e) { return null; } };
    var write = function (k, v) { try { var s = storage(); if (s) s.setItem(k, v); } catch (e) { /* the session keeps it, or not */ } };
    var listWidth = function () { return Math.max(0, (list.clientWidth || 0) - 16); };
    var state = { view: 'large', size: 150 };
    var savedView = read(VIEW_KEY), savedSize = +read(SIZE_KEY);
    if (savedView === 'list' || savedView === 'large' || savedView === 'grid') state.view = savedView;
    else if (savedView === 'grid2' || savedView === 'grid3') {     // Broadcast's earlier two- and three-across views
      state.view = 'grid'; var w0 = listWidth() || 300, n0 = savedView === 'grid2' ? 2 : 3;
      state.size = Math.max(MIN, Math.floor((w0 - GAP * (n0 - 1)) / n0) - 2);
    }
    if (savedSize >= MIN && savedSize <= 600) state.size = savedSize;

    var id = 'sw-tiles-' + (++uid);
    var key = el(doc, 'button', (o.keyClass || '') + ' sw-tiles-key');
    key.type = 'button'; if (o.keyId) key.id = o.keyId;
    key.setAttribute('aria-expanded', 'false'); key.setAttribute('aria-controls', id);
    var strip = el(doc, 'div', 'sw-tiles'); strip.id = id; strip.hidden = true;
    strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', 'Scene tiles');
    var seg = el(doc, 'div', 'sw-tiles-views'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Scene view');
    var buttons = {};
    ['list', 'large', 'grid'].forEach(function (v) {
      var b = el(doc, 'button', 'sw-tiles-v'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.v = v;
      b.innerHTML = SVG(SHAPES[v]) + '<span>' + LABEL[v] + '</span>';
      b.addEventListener('click', function () { setView(v); });
      seg.appendChild(b); buttons[v] = b;
    });
    var range = el(doc, 'input', 'sw-tiles-range'); range.type = 'range'; range.min = String(MIN); range.step = '2';
    range.setAttribute('aria-label', 'Tile size');
    var readout = el(doc, 'span', 'sw-tiles-read'); readout.setAttribute('aria-live', 'polite');
    strip.appendChild(seg); strip.appendChild(range); strip.appendChild(readout);
    o.head.insertBefore(key, o.before);
    o.head.parentNode.insertBefore(strip, o.head.nextSibling);

    function across() { return state.view === 'grid' ? columns(list, o.tile) : 1; }
    function paintReadout() {
      var n = across();
      readout.textContent = state.view === 'list' ? 'Names first' : n + ' across';
      range.max = String(Math.max(MIN + 40, Math.min(600, listWidth())));
      range.value = String(Math.min(+range.max, state.size));
    }
    function apply(silent) {
      var v = state.view;
      if (v === 'large') { panel.removeAttribute('data-scene-view'); panel.removeAttribute('data-scene-size'); }
      else if (v === 'list') { panel.setAttribute('data-scene-view', 'list'); panel.removeAttribute('data-scene-size'); }
      else {
        panel.setAttribute('data-scene-view', 'fit');
        panel.style.setProperty('--scene-tile-min', state.size + 'px');
        panel.setAttribute('data-scene-size', state.size < SMALL ? 's' : state.size < MEDIUM ? 'm' : 'l');
      }
      key.innerHTML = SVG(SHAPES[v]);
      var label = 'Scene tiles: ' + LABEL[v] + (v === 'grid' ? ', ' + state.size + ' px' : '');
      key.setAttribute('aria-label', label + '. Change the view or the size');
      key.title = label + ' · Click to change · Ctrl + mouse wheel over the scenes zooms the tiles';
      Object.keys(buttons).forEach(function (k) { buttons[k].setAttribute('aria-checked', String(k === v)); buttons[k].tabIndex = k === v ? 0 : -1; });
      paintReadout();
      if (win.requestAnimationFrame) win.requestAnimationFrame(paintReadout);
      if (!silent && o.onChange) { try { o.onChange(v); } catch (e) { /* the dock redraws on its own resize too */ } }
    }
    function save() { write(VIEW_KEY, state.view); write(SIZE_KEY, String(state.size)); }
    function setView(v) { if (state.view === v) return; state.view = v; apply(); save(); }
    function setSize(px, fromWheel) {
      var max = Math.max(MIN + 40, listWidth());
      px = Math.round(Math.max(MIN, Math.min(max, px)));
      if (fromWheel && px >= max && state.view === 'grid') { state.view = 'large'; apply(); save(); return; }
      state.size = px; if (state.view !== 'grid') state.view = 'grid';
      apply(); save();
    }
    function open(show) {
      ensureStyle(key.ownerDocument);
      strip.hidden = !show; key.setAttribute('aria-expanded', String(show));
      if (show) { paintReadout(); var c = buttons[state.view]; if (c) c.focus({ preventScroll: true }); }
    }
    function onKeyClick() { open(strip.hidden); }
    function onStripKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); open(false); key.focus({ preventScroll: true }); return; }
      var t = e.target && e.target.closest && e.target.closest('.sw-tiles-v');
      if (t && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        var order = ['list', 'large', 'grid'], i = order.indexOf(t.dataset.v) + (e.key === 'ArrowRight' ? 1 : -1);
        var v = order[(i + order.length) % order.length]; setView(v); buttons[v].focus();
      }
    }
    function onRange() { setSize(+range.value); }
    function onWheel(e) {
      if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
      e.preventDefault();
      var base = state.view === 'grid' ? state.size : state.view === 'large' ? listWidth() : MIN + 60;
      setSize(base * (e.deltaY > 0 ? 1 / 1.12 : 1.12), true);
    }
    // Two-direction arrows where the dock has none of its own (Sign keeps its own keys and asks columns()).
    function onListKey(e) {
      if (!o.keys || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].indexOf(e.key) < 0) return;
      if (e.target && e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      var tiles = Array.prototype.slice.call(list.querySelectorAll(o.tile)), cur = e.target.closest && e.target.closest(o.tile);
      var i = tiles.indexOf(cur); if (i < 0) return;
      var n = across(), j = i;
      if (e.key === 'ArrowRight') j = i + 1; else if (e.key === 'ArrowLeft') j = i - 1;
      else if (e.key === 'ArrowDown') j = i + n; else if (e.key === 'ArrowUp') j = i - n;
      else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = tiles.length - 1;
      j = Math.max(0, Math.min(tiles.length - 1, j));
      if (j === i) return;
      e.preventDefault();
      var target = (o.focus && tiles[j].querySelector(o.focus)) || tiles[j];
      target.focus({ preventScroll: true }); tiles[j].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    var ro = win.ResizeObserver ? new win.ResizeObserver(function () { paintReadout(); }) : null;
    if (ro) ro.observe(list);
    key.addEventListener('click', onKeyClick);
    strip.addEventListener('keydown', onStripKey);
    range.addEventListener('input', onRange);
    list.addEventListener('wheel', onWheel, { passive: false });
    list.addEventListener('keydown', onListKey);
    apply(true);
    return {
      columns: across,
      view: function () { return state.view; },
      destroy: function () {
        if (ro) ro.disconnect();
        list.removeEventListener('wheel', onWheel); list.removeEventListener('keydown', onListKey);
        key.remove(); strip.remove();
        panel.removeAttribute('data-scene-view'); panel.removeAttribute('data-scene-size'); panel.style.removeProperty('--scene-tile-min');
      }
    };
  }
  global.ShowaveSceneGrid = { attach: attach, columns: columns, version: 1 };
})(window);
