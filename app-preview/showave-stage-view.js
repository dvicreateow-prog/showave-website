/* SHOWAVE Stage view (showave-stage-look-2026-11-22): the stage design of the Grid Tool, drawn the same in every app.

   The user, 2026-11-22, on the Grid Tool's Stage canvas: "lets assume that we are sending all this to our showave apps
   (showave live, showave broadcast, showave book studio, showave sign, showave map) as our stage design look and feel of
   the LED screens", then, on the board, "Yes, build it". One part, so the stage can never look different from one app
   to another.

     The design   Send in the Grid Tool publishes it for every app in the hub domain gridStage: per layout its Stage
                  drawing (a self-contained SVG with the screen colours, the checker and the seals), its viewBox (stage
                  millimetres) and where each screen and each of its cards is (mm on stage, px in the pixel map).
     Checker      the drawing as designed: the Grid look.
     Content      the app draws what it plays on each screen, in the screen's own place on the drawing (drawContent).
     Edit         the design is changed only in the Grid Tool: Edit in Grid Tool brings it to the front.

   ShowaveStageView.mount(host, {app, hub: () => OpenLiveHub, layout: () => preferred layout id, content: () => '' when
   the app can show content, else why not, onMode(mode), onChange(entry)}) -> view {el, mode(), setMode(m), entry(),
   layoutId(), drawContent(source, rectOf), refresh(), dispose()}. rectOf(card) -> [x, y, w, h] of that card's picture in source, or null. Nothing is
   saved but the Checker / Content choice of this window (a convenience).
   Blank panels (grid-blank-panels-20261126): a card sent with cols, rows and blanks [{column,row}] (from the
   screen's top left, from 0) gets the picture only on the panels that are there; its gaps keep the drawing. */
(function (global) {
  'use strict';
  if (global.ShowaveStageView) return;
  const CSS = [
    '.ssv{display:flex;flex-direction:column;gap:6px;min-width:0}',
    '.ssv-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px}',
    '.ssv-title{font-weight:600;color:var(--txt,var(--text,#e6e8eb))}',
    '.ssv-meta{color:var(--txt-dim,var(--text-dim,#8b919b));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
    '.ssv-sp{flex:1}',
    '.ssv-seg{display:inline-flex;border:1px solid var(--line,#323843);border-radius:6px;overflow:hidden}',
    '.ssv-seg button,.ssv-edit,.ssv-pick{font:inherit;font-size:11.5px;border:0;background:transparent;color:var(--txt-dim,#9aa0a9);padding:3px 9px;cursor:pointer}',
    '.ssv-seg button[aria-checked="true"]{background:color-mix(in srgb,var(--color-accent,#3b82f6) 28%,transparent);color:var(--txt,#eef2ff)}',
    '.ssv-seg button:disabled{opacity:.45;cursor:default}',
    '.ssv-edit,.ssv-pick{border:1px solid var(--line,#323843);border-radius:6px;color:var(--txt,#dfe2e6);background:var(--panel2,#1c2027)}',
    '.ssv-seg button:focus-visible,.ssv-edit:focus-visible,.ssv-pick:focus-visible{outline:2px solid var(--theme-focus,var(--color-accent,#3b82f6));outline-offset:1px}',
    '.ssv-box{position:relative;width:100%;background:#0b0d10;border:1px solid var(--line,#262b33);border-radius:6px;overflow:hidden}',
    '.ssv-box img,.ssv-box canvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
    '.ssv[data-mode="checker"] .ssv-box canvas{visibility:hidden}',
    '.ssv-note{margin:0;font-size:11.5px;color:var(--txt-dim,#8b919b)}'
  ].join('\n');
  function style(doc) {
    if (doc.getElementById('showaveStageViewCss')) return;
    const s = doc.createElement('style'); s.id = 'showaveStageViewCss'; s.textContent = CSS;
    (doc.head || doc.documentElement).append(s);
  }
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : NaN);
  const metres = mm => (Math.round(mm / 10) / 100).toFixed(2);
  function readBox(entry) {
    const b = String((entry && entry.viewBox) || '').trim().split(/\s+/).map(Number);
    return b.length === 4 && b.every(Number.isFinite) && b[2] > 0 && b[3] > 0 ? b : null;
  }
  function usable(entry) { return !!(entry && typeof entry.svg === 'string' && entry.svg.indexOf('<svg') >= 0 && readBox(entry) && Array.isArray(entry.screens)); }
  function topHost(win) {
    for (let w = win, i = 0; w && i < 6; i++) {
      try { if (w.OpenLiveWorkspaceHost && typeof w.OpenLiveWorkspaceHost.activate === 'function') return w.OpenLiveWorkspaceHost; } catch (e) { return null; }
      if (w.parent === w) break;
      w = w.parent;
    }
    return null;
  }
  function memo(key, value) {
    try { if (value === undefined) return global.localStorage.getItem(key); global.localStorage.setItem(key, value); } catch (e) { /* this window keeps no choice */ }
    return null;
  }

  function mount(host, o) {
    o = o || {};
    const doc = host.ownerDocument || document, win = doc.defaultView || global, app = String(o.app || 'app');
    style(doc);
    const el = (tag, cls, attrs, kids) => { const n = doc.createElement(tag); if (cls) n.className = cls; Object.entries(attrs || {}).forEach(([k, v]) => { if (k === 'text') n.textContent = v; else n.setAttribute(k, v); }); (kids || []).forEach(k => n.append(k)); return n; };
    const checker = el('button', '', { type: 'button', role: 'radio', 'aria-checked': 'true', text: 'Checker', title: 'The stage as designed in the Grid Tool: its colours, checker and seals' });
    const content = el('button', '', { type: 'button', role: 'radio', 'aria-checked': 'false', text: 'Content', title: 'What this app plays on each screen, in its place on the stage' });
    const seg = el('span', 'ssv-seg', { role: 'radiogroup', 'aria-label': 'What the stage shows' }, [checker, content]);
    const pick = el('select', 'ssv-pick', { 'aria-label': 'Stage layout', hidden: '' });
    const edit = el('button', 'ssv-edit', { type: 'button', text: 'Edit in Grid Tool', title: 'The stage is designed in the Grid Tool. Changes reach every app with Send.' });
    const title = el('span', 'ssv-title', { text: 'Stage' }), meta = el('span', 'ssv-meta');
    const img = el('img', '', { alt: '', draggable: 'false' }), ink = el('canvas', '', { 'aria-hidden': 'true' });
    const box = el('div', 'ssv-box', null, [img, ink]), note = el('p', 'ssv-note', { hidden: '' });
    const root = el('div', 'ssv', { 'data-mode': 'checker', role: 'group', 'aria-label': 'Stage' }, [el('div', 'ssv-head', null, [title, meta, el('span', 'ssv-sp'), pick, seg, edit]), box, note]);
    host.append(root);

    const S = { mode: memo('showave.stageView.mode.' + app) === 'content' ? 'content' : 'checker', id: '', chosen: '', entry: null, url: '', key: '', off: null, disposed: false, why: '' };
    const hub = () => { try { return typeof o.hub === 'function' ? o.hub() : null; } catch (e) { return null; } };
    const domain = () => { const h = hub(); try { const v = h && h.get('gridStage', null); return v && typeof v === 'object' && v.layouts && typeof v.layouts === 'object' ? v : null; } catch (e) { return null; } };
    function choose(d) {
      const ids = Object.keys(d.layouts).filter(id => usable(d.layouts[id]));
      if (!ids.length) return '';
      let want = '';
      try { want = typeof o.layout === 'function' ? String(o.layout() || '') : ''; } catch (e) { want = ''; }
      if (S.chosen && ids.includes(S.chosen)) return S.chosen;
      if (want && ids.includes(want)) return want;
      return ids.includes(d.current) ? d.current : ids[0];
    }
    function paintMode() {
      const why = typeof o.content === 'function' ? (o.content() || '') : '';
      S.why = why;
      content.disabled = !!why;
      content.title = why || 'What this app plays on each screen, in its place on the stage';
      const mode = why ? 'checker' : S.mode;
      root.dataset.mode = mode;
      checker.setAttribute('aria-checked', String(mode === 'checker'));
      content.setAttribute('aria-checked', String(mode === 'content'));
    }
    function refresh() {
      if (S.disposed) return;
      const d = domain(), id = d ? choose(d) : '', entry = id ? d.layouts[id] : null;
      const names = d ? Object.keys(d.layouts).filter(k => usable(d.layouts[k])) : [];
      pick.hidden = names.length < 2;
      if (names.length > 1) {
        const opts = names.map(k => k + '|' + (d.layouts[k].name || '')).join('\n');
        if (pick.dataset.opts !== opts) { pick.dataset.opts = opts; pick.replaceChildren(...names.map(k => { const n = el('option', '', { value: k, text: d.layouts[k].name || 'Layout' }); return n; })); }
        pick.value = id;
      }
      const key = entry ? id + '|' + (entry.version || 0) + '|' + (entry.at || 0) : '';
      S.id = id; S.entry = entry;
      if (key !== S.key) {
        S.key = key;
        if (S.url) { try { win.URL.revokeObjectURL(S.url); } catch (e) { /* gone */ } S.url = ''; }
        if (entry) {
          const b = readBox(entry);
          S.url = win.URL.createObjectURL(new win.Blob([entry.svg], { type: 'image/svg+xml' }));
          img.src = S.url;
          box.style.aspectRatio = b[2] + ' / ' + b[3];
          const n = entry.screens.length;
          meta.textContent = metres(b[2]) + ' × ' + metres(b[3]) + ' m · ' + n + (n === 1 ? ' screen' : ' screens') + (entry.name ? ' · ' + entry.name : '');
          img.alt = 'Stage ' + (entry.name || '') + ': ' + entry.screens.map(s => s.name + (s.main ? ' (main)' : '')).join(', ');
        } else { img.removeAttribute('src'); meta.textContent = ''; }
        if (typeof o.onChange === 'function') { try { o.onChange(entry); } catch (e) { /* the app follows on its next paint */ } }
      }
      root.hidden = !entry;
      note.hidden = !(entry && entry.error);
      note.textContent = entry && entry.error ? entry.error : '';
      paintMode();
    }
    // Where each card is on the drawing, in canvas pixels: its rectangle on stage (mm), turned with its screen.
    function place(entry, card, scr, W, H) {
      const b = readBox(entry), mm = Array.isArray(card.mm) ? card.mm.map(num) : null;
      if (!b || !mm || mm.some(v => !Number.isFinite(v))) return null;
      const sx = W / b[2], sy = H / b[3];
      return { x: (mm[0] - b[0]) * sx, y: (mm[1] - b[1]) * sy, w: mm[2] * sx, h: mm[3] * sy, rot: num(scr.rot) || 0,
        cx: (num(scr.x) - b[0] + num(scr.w) / 2) * sx, cy: (num(scr.y) - b[1] + num(scr.h) / 2) * sy };
    }
    // Blank panels (grid-blank-panels-20261126): a card sent with blank panels shows the app's picture only on the
    // panels that are there, cut along each row; every gap keeps the Stage drawing under it, as in Checker. A card
    // without them is drawn whole, as before. Runs inside the card's own frame, after the screen's turn.
    function panelClip(g, card, p) { // blank panels leave a gap; shaped panels (FABULUX CD Sector / CD Triangle, 2026-11-30) show the picture only inside their outline
      const cols = Math.floor(num(card.cols)), rows = Math.floor(num(card.rows));
      if (!(cols > 0 && rows > 0)) return false;
      const off = new Set(), shaped = new Map(), corners = ['tl', 'tr', 'br', 'bl'];
      for (const b of Array.isArray(card.blanks) ? card.blanks : []) {
        const c = Math.floor(num(b && b.column)), r = Math.floor(num(b && b.row));
        if (c >= 0 && c < cols && r >= 0 && r < rows) off.add(c + ',' + r);
      }
      for (const s of Array.isArray(card.shapes) ? card.shapes : []) {
        const c = Math.floor(num(s && s.column)), r = Math.floor(num(s && s.row)), k = c + ',' + r;
        if (c >= 0 && c < cols && r >= 0 && r < rows && !off.has(k) && corners.includes(s && s.corner) && (s.kind === 'sector' || s.kind === 'triangle')) shaped.set(k, s);
      }
      if (!off.size && !shaped.size) return false;
      const cw = p.w / cols, ch = p.h / rows, path = new Path2D();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const k = c + ',' + r;
          if (off.has(k)) continue;
          const s = shaped.get(k);
          if (s) { path.addPath(new Path2D(shapeKeep(s.kind, s.corner, p.x + c * cw, p.y + r * ch, cw, ch))); continue; }
          let e = c + 1;
          while (e < cols && !off.has(e + ',' + r) && !shaped.has(e + ',' + r)) e++;
          path.rect(p.x + c * cw, p.y + r * ch, (e - c) * cw, ch);
          c = e - 1;
        }
      }
      g.clip(path);
      return true;
    }
    function shapeKeep(kind, corner, x, y, w, h) { // the face of a shaped panel in a w x h cell at x, y (y down); corner: the corner cut away
      const fu = corner === 'tr' || corner === 'br', fv = corner === 'br' || corner === 'bl', P = (u, v) => (x + (fu ? 1 - u : u) * w) + ' ' + (y + (fv ? 1 - v : v) * h), sweep = fu !== fv ? 0 : 1;
      return kind === 'sector' ? 'M' + P(1, 1) + 'L' + P(0, 1) + 'A' + w + ' ' + h + ' 0 0 ' + sweep + ' ' + P(1, 0) + 'Z' : 'M' + P(0, 1) + 'L' + P(1, 1) + 'L' + P(1, 0) + 'Z';
    }
    function drawContent(source, rectOf) {
      const entry = S.entry;
      if (S.disposed || !entry || root.dataset.mode !== 'content' || !source) return false;
      const r = box.getBoundingClientRect(), dpr = Math.min(2, win.devicePixelRatio || 1);
      const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
      if (ink.width !== W || ink.height !== H) { ink.width = W; ink.height = H; }
      const g = ink.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      let drawn = 0;
      for (const scr of entry.screens) for (const card of (scr.cards || [])) {
        let src = null;
        try { src = rectOf(card, scr); } catch (e) { src = null; }
        const p = place(entry, card, scr, W, H);
        if (!src || !p || !(src[2] > 0 && src[3] > 0)) continue;
        g.save();
        if (p.rot) { g.translate(p.cx, p.cy); g.rotate(p.rot * Math.PI / 180); g.translate(-p.cx, -p.cy); }
        panelClip(g, card, p); // only on the panels that are there (blank panels)
        g.drawImage(source, src[0], src[1], src[2], src[3], p.x, p.y, p.w, p.h);
        g.restore();
        drawn++;
      }
      return drawn > 0;
    }
    function setMode(m) {
      S.mode = m === 'content' ? 'content' : 'checker';
      memo('showave.stageView.mode.' + app, S.mode);
      paintMode();
      if (typeof o.onMode === 'function') { try { o.onMode(root.dataset.mode); } catch (e) { /* the app follows on its next paint */ } }
    }
    checker.addEventListener('click', () => setMode('checker'));
    content.addEventListener('click', () => { if (!content.disabled) setMode('content'); });
    seg.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const next = root.dataset.mode === 'checker' && !content.disabled ? 'content' : 'checker';
      setMode(next); (next === 'content' ? content : checker).focus();
    });
    pick.addEventListener('change', () => { S.chosen = pick.value; refresh(); if (typeof o.onMode === 'function') { try { o.onMode(root.dataset.mode); } catch (e) { /* later */ } } });
    edit.addEventListener('click', () => {
      const h = topHost(win);
      if (h) { try { const p = h.activate('grid'); if (p && p.catch) p.catch(() => {}); return; } catch (e) { /* below */ } }
      try { win.open('grid-tool.html', '_blank', 'noopener'); } catch (e) { /* no window */ }
    });
    const h0 = hub();
    try { if (h0 && typeof h0.subscribe === 'function') S.off = h0.subscribe('gridStage', () => refresh(), { immediate: false }); } catch (e) { S.off = null; }
    refresh();
    return {
      el: root,
      mode: () => root.dataset.mode,
      setMode,
      entry: () => S.entry,
      layoutId: () => S.id,
      drawContent,
      refresh,
      dispose() {
        S.disposed = true;
        try { if (typeof S.off === 'function') S.off(); } catch (e) { /* gone */ }
        if (S.url) { try { win.URL.revokeObjectURL(S.url); } catch (e) { /* gone */ } }
        root.remove();
      }
    };
  }
  global.ShowaveStageView = Object.freeze({ mount, usable });
})(typeof window !== 'undefined' ? window : globalThis);
