/* SHOWAVE Grid Tool · Lights plan (kit grid-lights-20261127, step 5 of the lighting order)
   ==========================================================================
   The board's point 10: "Lights on the Grid Tool plan, positioned in 2D and shared with the Stage". A top view of the
   stage in metres, upstage at the top and the audience at the bottom:
   - the deck from stage.layout.venue, the trusses and other pieces from stage.layout.items, and the Grid screens
     where the Stage stands them (grid.screens + stage.layout.screenWalls);
   - every patched light (GSL5's lighting.project) with its number and universe.address, coloured by universe, filled
     when it hangs and a ring when it stands on the floor; how much of each universe is used.
   Click a light for its address and mode. Drag it and GSL5 moves it, so the Stage follows: the move goes to GSL5 over
   the Stage's own link (showave-stage-link-v1) and meets GSL5's guards (output disarmed, one undo step, saved).
   Nothing here keeps a copy of its own: the plan is read from the shared hub every time it changes.
   The geometry mirrors showave-stage-venue.js (deck modules, apron, catwalk, B-stage) and showave-stage.js
   (gridWalls, mountOf, the item sizes), which this page does not load.
   Live (kit grid-lights-live-20261130): while the plan is open GSL5 plays to it over the same link. Each light shows
   its colour and level, a moving head a line to where its beam goes (the Stage's own geometry), the templates play
   from a row under the plan, and an ACME light's card opens its spec sheet. */
(function installShowaveGridLights(global) {
  'use strict';
  const doc = global.document;
  if (!doc || global.ShowaveGridLights) return;
  const Hub = global.OpenLiveHub || null;
  const LINK = 'showave-stage-link-v1';
  const DECKS = Object.freeze({ '2x1': { w: 2, d: 1 }, '8x4': { w: 2.44, d: 1.22 }, '207': { w: 2.07, d: 1.035 } });
  const LIMITS = Object.freeze({ x: [-10, 10], y: [-6, 6] });  // GSL5 clamps a Stage move to these (gsl5-ui.js)
  const HANG = 2.2;                                             // showave-stage.js mountOf: from here up a light hangs
  const SNAP = 0.05;
  const COLOURS = Object.freeze(['#4ea1ff', '#38c997', '#ffb547', '#a980ff', '#ff6b78', '#43c7d8', '#d6d85a', '#ea7ed5']);
  const num = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const metres = value => String(Math.round(Number(value) * 100) / 100);
  const signed = value => (value < 0 ? '−' : '') + metres(Math.abs(value));
  const pad3 = value => String(value).padStart(3, '0');
  const snap = value => Math.round(value / SNAP) * SNAP;
  const colourOf = universe => COLOURS[(Math.max(1, universe) - 1) % COLOURS.length];
  const TIP = 'Click a light for its address and mode. Drag it to move it: the Stage follows.';

  const state = { open: false, dirty: true, data: null, view: null, selected: '', drag: null, pan: null, pending: new Map(), note: '', tone: '' };
  let tab = null, pane = null, svg = null, card = null, bar = null, empty = null, queued = 0;

  /* ------------------------------------------------------------------ data */
  function hubGet(path, fallback) {
    try { return Hub && typeof Hub.get === 'function' ? Hub.get(path, fallback) : fallback; } catch (_) { return fallback; }
  }
  /* A mode named by its count only ("2 channel", ACME's "38ch · 38 ch") says nothing the channel count does not. */
  function modeLabel(profile) {
    let mode = String(profile && profile.mode || '').trim();
    const match = /^(.*?)\s*·\s*(\d+)\s*ch$/i.exec(mode);
    if (match) mode = match[1].replace(new RegExp('(^|[^0-9A-Za-z])' + match[2] + '\\s*(?:ch\\b|channels?\\b)', 'i'), '$1').trim().replace(/^\((.*)\)$/, '$1').trim();
    mode = mode.replace(/\s*[·,]\s*\d+\s*-?\s*(?:channels?|ch)\.?$/i, '').trim();
    return /^\d+\s*-?\s*(?:ch|channels?)\.?$/i.test(mode) ? '' : mode;
  }
  const fixtureNumber = (fixture, index) => { const m = String(fixture.id || '').match(/(?:fixture:)?(\d+)(?:$|:)/); return m ? Number(m[1]) : index + 1; };
  function deckShapes(venue) {
    const out = [];
    if (!venue || typeof venue !== 'object' || !venue.type || venue.type === 'none') return out;
    const deck = venue.deck && typeof venue.deck === 'object' ? venue.deck : {}, module = DECKS[deck.module] || DECKS['2x1'];
    const across = Math.round(clamp(num(deck.across, 7), 1, 30)), deep = Math.round(clamp(num(deck.deep, 9), 1, 30));
    const W = across * module.w, D = deep * module.d, x0 = -W / 2, y0 = -D / 2;
    out.push({ kind: 'rect', x0, y0, x1: -x0, y1: -y0, label: `Stage deck ${metres(W)} × ${metres(D)} m`, main: true });
    let front = y0;
    if (deck.front === 'apron' || deck.front === 'round') {
      const r = clamp(num(deck.apron, 3), 1, Math.max(1, W / 2)), cy = deck.front === 'apron' ? y0 : y0 - r * 0.45;
      out.push({ kind: deck.front === 'apron' ? 'half' : 'disc', cx: 0, cy, r });
      front = cy - r;
    }
    const walk = clamp(num(deck.catwalk, 0), 0, 40), cw = clamp(num(deck.catwalkWidth, 2.2), 1, 6), bd = clamp(num(deck.bstage, 0), 0, 14);
    if (walk > 0) { out.push({ kind: 'rect', x0: -cw / 2, x1: cw / 2, y0: front - walk, y1: front }); front -= walk; }
    if (bd > 0) { const cy = front - bd / 2 + (walk > 0 ? 0.3 : 0); out.push({ kind: 'disc', cx: 0, cy, r: bd / 2 }); }
    return out;
  }
  function itemShapes(items) {
    return (Array.isArray(items) ? items : []).filter(item => item && typeof item === 'object' && !item.hidden).map(item => {
      const x = num(item.x, 0), y = num(item.y, 0), z = num(item.z, 0), w = num(item.w, 0), d = num(item.d, 0), rot = num(item.rotationDeg, 0);
      const name = String(item.name || '').trim();
      if (item.type === 'truss') return w > 0 ? { kind: 'truss', x, y, z, w, rot, name: name || 'Truss' } : null;
      if (item.type === 'truss-circle') return w > 0 ? { kind: 'ring', x, y, z, r: w / 2, name: name || 'Circle truss' } : null;
      if (item.type === 'truss-tower') return { kind: 'tower', x, y, size: Math.max(0.3, num(item.size, 0.4)), name };
      return w > 0 && d > 0 ? { kind: 'box', x, y, w, d, rot, name } : null;
    }).filter(Boolean);
  }
  /* showave-stage.js gridWalls(): each Grid record the Stage takes, as wide as its cards, standing at its place. */
  function wallShapes(grid, layout) {
    const walls = [], places = layout && layout.screenWalls && typeof layout.screenWalls === 'object' ? layout.screenWalls : {};
    Object.entries(grid && typeof grid === 'object' ? grid : {}).forEach(([gridId, record]) => {
      if (!record || typeof record !== 'object') return;
      if (record.sendSetup && Array.isArray(record.sendSetup.to) && !record.sendSetup.to.includes('stage')) return;
      if (record.stageLink && record.stageLink.part === 'ledFront') return;          // a DJ booth's front: drawn as the booth
      const cards = (record.screenLayout && Array.isArray(record.screenLayout.cards) ? record.screenLayout.cards : []).filter(card => card && card.enabled !== false &&
        card.physical && ['xMm', 'yMm', 'widthMm', 'heightMm'].every(key => Number.isFinite(Number(card.physical[key]))) && Number(card.physical.widthMm) > 0 && Number(card.physical.heightMm) > 0);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      if (cards.length) cards.forEach(card => { const p = card.physical; minX = Math.min(minX, +p.xMm); maxX = Math.max(maxX, +p.xMm + +p.widthMm); minY = Math.min(minY, +p.yMm); maxY = Math.max(maxY, +p.yMm + +p.heightMm); });
      else if (Number(record.cols) > 0 && Number(record.rows) > 0) {
        const rects = Array.isArray(record.cabinetRects) && record.cabinetRects.length ? record.cabinetRects : null;
        if (rects) rects.forEach(c => { minX = Math.min(minX, +c.xMm || 0); minY = Math.min(minY, +c.yMm || 0); maxX = Math.max(maxX, (+c.xMm || 0) + (+c.widthMm || 0)); maxY = Math.max(maxY, (+c.yMm || 0) + (+c.heightMm || 0)); });
        else { minX = 0; minY = 0; maxX = Number(record.cols) * (Number(record.cabinetW) || 500); maxY = Number(record.rows) * (Number(record.cabinetH) || 500); }
      }
      if (!(maxX > minX && maxY > minY)) return;
      const place = Object.assign({ x: 0, y: 4.4, rotationDeg: 0, hidden: false }, places[gridId] || {});
      if (place.hidden) return;
      walls.push({ kind: 'wall', x: num(place.x, 0), y: num(place.y, 4.4), rot: num(place.rotationDeg, 0), w: (maxX - minX) / 1000, h: (maxY - minY) / 1000, name: String(record.name || 'LED screen') });
    });
    return walls;
  }
  function readData() {
    const layout = hubGet('stage.layout', null) || {}, project = hubGet('lighting.project', null);
    const profiles = new Map(((project && project.profiles) || []).filter(Boolean).map(profile => [profile.id, profile]));
    const prefs = layout.lights && typeof layout.lights === 'object' ? layout.lights : {};
    const fixtures = ((project && project.fixtures) || []).filter(fixture => fixture && fixture.id && fixture.enabled !== false);
    const used = new Map();
    const lights = [];
    fixtures.forEach((fixture, index) => {
      const profile = profiles.get(fixture.profileId) || null, universe = Math.max(1, Math.round(num(fixture.universe, 1)));
      const footprint = profile ? Math.max(1, Math.round(num(profile.footprint, 1))) : 1;
      used.set(universe, (used.get(universe) || 0) + footprint);
      if (prefs[fixture.id] && prefs[fixture.id].hidden) return;
      const position = fixture.position || {}, pending = state.pending.get(fixture.id);
      let x = num(position.x, 0), y = num(position.y, 0);
      const z = num(position.z, 0);
      /* A move GSL5 has taken shows at once; the shared copy catches up a moment later. */
      if (pending) {
        if (Math.abs(pending.x - x) < 1e-6 && Math.abs(pending.y - y) < 1e-6 || Date.now() - pending.at > 6000) state.pending.delete(fixture.id);
        else { x = pending.x; y = pending.y; }
      }
      const pref = prefs[fixture.id] || {}, mount = pref.mount === 'hang' || pref.mount === 'floor' ? pref.mount : z >= HANG ? 'hang' : 'floor';
      lights.push({ id: fixture.id, number: fixtureNumber(fixture, index), name: String(fixture.name || `Light ${index + 1}`), universe, address: Math.max(1, Math.round(num(fixture.address, 1))),
        footprint, mode: modeLabel(profile), profile: profile ? String(profile.name || profile.id) : '', x, y, z, mount, pending: !!pending && state.pending.has(fixture.id),
        prof: profile, profileId: fixture.profileId, yaw: num(pref.yawDeg, 0) });
    });
    return { lights, hidden: fixtures.length - lights.length, universes: [...used].sort((a, b) => a[0] - b[0]),
      deck: deckShapes(layout.venue), stage: stageCentre(layout.venue), items: itemShapes(layout.items), walls: wallShapes(hubGet('grid.screens', {}), layout) };
  }

  /* ------------------------------------------------------------------ the GSL5 link */
  let channel = null, serial = 0;
  const requests = new Map();
  try {
    channel = new BroadcastChannel(LINK);
    channel.onmessage = event => {
      const message = event.data || {};
      if ((message.kind === 'result' || message.kind === 'template-result' || message.kind === 'position-result') && requests.has(message.requestId)) {
        const done = requests.get(message.requestId); requests.delete(message.requestId);
        done(message.result || { ok: false, message: message.kind === 'result' ? 'GSL5 did not move the light.' : 'GSL5 did not play that.' });
      } else if (message.source === 'gsl5') onLive(message);
    };
  } catch (_) { channel = null; }
  function request(kind, payload) {
    return new Promise(resolve => {
      if (!channel) { resolve({ ok: false, message: 'This window cannot reach GSL5.' }); return; }
      const requestId = `grid-${Date.now().toString(36)}-${++serial}`;
      requests.set(requestId, resolve);
      try { channel.postMessage(Object.assign({ kind, requestId }, payload)); } catch (_) { /* closed */ }
      setTimeout(() => {
        if (!requests.has(requestId)) return;
        requests.delete(requestId);
        resolve({ ok: false, message: 'GSL5 did not answer. Open the lighting in the Show or in GSL5, then try again.' });
      }, 4000);
    });
  }

  /* ------------------------------------------------------------------ view */
  function size() { return { W: Math.max(1, svg.clientWidth || pane.clientWidth || 800), H: Math.max(1, svg.clientHeight || pane.clientHeight || 520) }; }
  const trussName = item => `${item.name} · ${metres(item.z)} m`;
  function bounds(data) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    data.deck.forEach(s => { if (s.kind === 'rect') { add(s.x0, s.y0); add(s.x1, s.y1); } else { add(s.cx - s.r, s.cy - s.r); add(s.cx + s.r, s.cy + (s.kind === 'half' ? 0 : s.r)); } });
    data.items.forEach(s => {
      if (s.kind === 'ring') { add(s.x - s.r, s.y - s.r); add(s.x + s.r, s.y + s.r); }
      else {
        /* A truss is a line along its length; a box covers its turned outline; a tower is a small square. */
        const a = (s.rot || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a)), w = (s.w || 0) / 2, d = s.kind === 'truss' ? (s.size || 0.3) / 2 : (s.d || s.size || 0) / 2;
        const ex = s.kind === 'tower' ? (s.size || 0.3) / 2 : c * w + n * d, ey = s.kind === 'tower' ? (s.size || 0.3) / 2 : n * w + c * d;
        add(s.x - ex, s.y - ey); add(s.x + ex, s.y + ey);
      }
    });
    data.walls.forEach(s => { add(s.x - s.w / 2, s.y - 0.5); add(s.x + s.w / 2, s.y + 0.5); });
    data.lights.forEach(l => add(l.x, l.y));
    if (!Number.isFinite(x0)) return { x0: -6, x1: 6, y0: -5, y1: 5 };
    return { x0: x0 - 1.2, x1: x1 + 1.2, y0: y0 - 1.6, y1: y1 + 1.2 };
  }
  function fit() {
    const data = state.data || readData(), { W, H } = size(), b = bounds(data), top = 56, bottom = 120 + stripRoom();   // the card at the bottom-left keeps clear of the drawing
    /* Room at each side for a truss name written off the end of a truss that runs across. */
    const names = data.items.filter(s => s.kind === 'truss' && Math.abs(Math.cos((s.rot || 0) * Math.PI / 180)) >= 0.7).map(s => trussName(s).length * 5.9 + 10);
    const side = 24 + Math.min(160, Math.max(0, ...names));
    const scale = clamp(Math.min((W - side * 2) / Math.max(1, b.x1 - b.x0), (H - top - bottom) / Math.max(1, b.y1 - b.y0)), 6, 320);
    state.view = { scale, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2 - (bottom - top) / 2 / scale };
    state.userView = false;              // fitted: a resize or reopening fits again until the person zooms or pans
  }
  function zoom(factor, at) {
    const { W, H } = size(), v = state.view;
    const px = at ? at.x : W / 2, py = at ? at.y : H / 2;
    const wx = v.cx + (px - W / 2) / v.scale, wy = v.cy - (py - H / 2) / v.scale;
    v.scale = clamp(v.scale * factor, 6, 320); state.userView = true;
    v.cx = wx - (px - W / 2) / v.scale; v.cy = wy + (py - H / 2) / v.scale;
    schedule();
  }
  function toWorld(event) {
    const rect = svg.getBoundingClientRect(), { W, H } = size(), v = state.view;
    return { x: v.cx + (event.clientX - rect.left - W / 2) / v.scale, y: v.cy - (event.clientY - rect.top - H / 2) / v.scale };
  }

  /* ------------------------------------------------------------------ drawing */
  function schedule() { if (!queued) queued = requestAnimationFrame(render); }
  function render() {
    queued = 0;
    if (!state.open || !pane) return;
    if (state.dirty || !state.data) { state.data = readData(); state.dirty = false; }
    if (!state.view) fit();
    const data = state.data, { W, H } = size(), v = state.view, s = v.scale;
    const X = x => Math.round((W / 2 + (x - v.cx) * s) * 10) / 10, Y = y => Math.round((H / 2 - (y - v.cy) * s) * 10) / 10;
    const parts = [];
    /* A line each metre (each five metres when far out). */
    const step = s < 16 ? 5 : 1, gx0 = v.cx - W / 2 / s, gx1 = v.cx + W / 2 / s, gy0 = v.cy - H / 2 / s, gy1 = v.cy + H / 2 / s;
    for (let x = Math.ceil(gx0 / step) * step; x <= gx1; x += step) parts.push(`<line class="gl-grid${x % 5 === 0 ? ' major' : ''}" x1="${X(x)}" y1="0" x2="${X(x)}" y2="${H}"/>`);
    for (let y = Math.ceil(gy0 / step) * step; y <= gy1; y += step) parts.push(`<line class="gl-grid${y % 5 === 0 ? ' major' : ''}" x1="0" y1="${Y(y)}" x2="${W}" y2="${Y(y)}"/>`);
    /* Everything drawn is kept as a box (words, lights) or a line (truss, screen, deck edge), so each address can find a
       free place beside its light; words sit on a halo of the background, so a label that has to cross a line still
       reads. The extent of the drawing puts UPSTAGE above it and FRONT OF HOUSE below it. */
    const boxes = [], lines = [], ext = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const round = n => Math.round(n * 10) / 10;
    const grow = (x0, y0, x1, y1) => { ext.x0 = Math.min(ext.x0, x0, x1); ext.x1 = Math.max(ext.x1, x0, x1); ext.y0 = Math.min(ext.y0, y0, y1); ext.y1 = Math.max(ext.y1, y0, y1); };
    const text = (x, y, words, cls, anchor) => {
      const edge = /gl-edge/.test(cls), size = edge || /dim/.test(cls) ? 10 : 10.5, w = String(words).length * (size * 0.56 + (edge ? 1.4 : 0));
      const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x, box = { x0, y0: y - size * 0.8, x1: x0 + w, y1: y + size * 0.3 };
      boxes.push(box); grow(box.x0, box.y0, box.x1, box.y1);
      parts.push(`<text class="${cls}" x="${round(x)}" y="${round(y)}"${anchor ? ` text-anchor="${anchor}"` : ''}>${esc(words)}</text>`);
    };
    const line = (x0, y0, x1, y1, w) => { lines.push({ x0, y0, x1, y1, w }); grow(x0, y0, x1, y1); };
    data.deck.forEach(shape => {
      if (shape.kind === 'rect') {
        const x0 = X(shape.x0), x1 = X(shape.x1), y0 = Y(shape.y1), y1 = Y(shape.y0);
        parts.push(`<rect class="gl-deck" x="${x0}" y="${y0}" width="${round(x1 - x0)}" height="${round(y1 - y0)}"/>`);
        line(x0, y0, x1, y0, 1); line(x1, y0, x1, y1, 1); line(x1, y1, x0, y1, 1); line(x0, y1, x0, y0, 1);
        if (shape.label) text(x0 + 6, y0 + 15, shape.label, 'gl-label strong');
      } else if (shape.kind === 'half') {
        const r = round(shape.r * s);
        parts.push(`<path class="gl-deck" d="M${X(shape.cx - shape.r)} ${Y(shape.cy)} A${r} ${r} 0 0 0 ${X(shape.cx + shape.r)} ${Y(shape.cy)} Z"/>`);
        grow(X(shape.cx - shape.r), Y(shape.cy), X(shape.cx + shape.r), Y(shape.cy - shape.r));
      } else {
        const r = round(shape.r * s), cx = X(shape.cx), cy = Y(shape.cy);
        parts.push(`<circle class="gl-deck" cx="${cx}" cy="${cy}" r="${r}"/>`);
        grow(cx - r, cy - r, cx + r, cy + r);
      }
    });
    data.items.forEach(item => {
      if (item.kind === 'truss') {
        const a = item.rot * Math.PI / 180, dx = Math.cos(a) * item.w / 2, dy = Math.sin(a) * item.w / 2;
        const x0 = X(item.x - dx), y0 = Y(item.y - dy), x1 = X(item.x + dx), y1 = Y(item.y + dy);
        parts.push(`<line class="gl-truss" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`);
        line(x0, y0, x1, y1, 2);
        /* The name sits off the end of the truss, as on a lighting plot, so the space along it stays free for addresses. */
        if (Math.abs(Math.cos(a)) >= 0.7) { const [ex, ey] = x0 <= x1 ? [x0, y0] : [x1, y1]; text(ex - 8, ey + 3.5, trussName(item), 'gl-label', 'end'); }
        else { const [ex, ey] = y0 <= y1 ? [x0, y0] : [x1, y1]; text(ex, ey - 9, trussName(item), 'gl-label', 'middle'); }
      } else if (item.kind === 'ring') {
        const r = round(item.r * s), cx = X(item.x), cy = Y(item.y);
        parts.push(`<circle class="gl-truss-ring" cx="${cx}" cy="${cy}" r="${r}"/>`);
        for (let k = 0; k < 24; k++) {
          const a0 = k / 12 * Math.PI, a1 = (k + 1) / 12 * Math.PI;
          line(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, 2);
        }
        text(cx, cy - r - 9, `${item.name} · ${metres(item.z)} m`, 'gl-label', 'middle');
      } else if (item.kind === 'tower') {
        const half = Math.max(3, item.size * s / 2), cx = X(item.x), cy = Y(item.y);
        parts.push(`<rect class="gl-tower" x="${round(cx - half)}" y="${round(cy - half)}" width="${round(half * 2)}" height="${round(half * 2)}"/>`);
        boxes.push({ x0: cx - half, y0: cy - half, x1: cx + half, y1: cy + half }); grow(cx - half, cy - half, cx + half, cy + half);
      } else {
        const a = -item.rot, turn = a * Math.PI / 180, w = item.w * s, d = item.d * s, cx = X(item.x), cy = Y(item.y);
        parts.push(`<rect class="gl-item" x="${round(-w / 2)}" y="${round(-d / 2)}" width="${round(w)}" height="${round(d)}" transform="translate(${cx} ${cy}) rotate(${a})"/>`);
        const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
          .map(([px, py]) => [cx + px * Math.cos(turn) - py * Math.sin(turn), cy + px * Math.sin(turn) + py * Math.cos(turn)]);
        corners.forEach((c, k) => { const n = corners[(k + 1) % 4]; line(c[0], c[1], n[0], n[1], 1); });
        if (item.name && w > 40) text(cx, cy + 4, item.name, 'gl-label dim', 'middle');
      }
    });
    data.walls.forEach(wall => {
      const a = wall.rot * Math.PI / 180, dx = Math.cos(a) * wall.w / 2, dy = Math.sin(a) * wall.w / 2;
      const x0 = X(wall.x - dx), y0 = Y(wall.y - dy), x1 = X(wall.x + dx), y1 = Y(wall.y + dy);
      parts.push(`<line class="gl-wall" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`);
      line(x0, y0, x1, y1, 3);
      text(X(wall.x), Y(wall.y) - 9, `${wall.name} · ${metres(wall.w)} × ${metres(wall.h)} m`, 'gl-label strong', 'middle');
    });
    /* Lights last, so they sit on top. Each address takes the first free place below, above, right or left of its
       light: clear of lines if it can be, across one if it must; one with no free place is left for the card (the
       selected light always shows its own). */
    const radius = clamp(0.16 * s, 8, 13), labelled = [], spotOf = new Map();
    const order = data.lights.map(light => {
      const at = state.drag && state.drag.id === light.id && state.drag.at ? state.drag.at : light;
      return { light, sx: X(at.x), sy: Y(at.y) };
    });
    const dots = order.map(o => ({ x0: o.sx - radius - 1, y0: o.sy - radius - 1, x1: o.sx + radius + 1, y1: o.sy + radius + 1 }));
    dots.forEach(o => grow(o.x0, o.y0, o.x1, o.y1));
    const hits = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    const crosses = (b, l) => {
      if (Math.max(l.x0, l.x1) + l.w < b.x0 || Math.min(l.x0, l.x1) - l.w > b.x1 || Math.max(l.y0, l.y1) + l.w < b.y0 || Math.min(l.y0, l.y1) - l.w > b.y1) return false;
      const n = Math.max(1, Math.ceil(Math.hypot(l.x1 - l.x0, l.y1 - l.y0) / 3));
      for (let i = 0; i <= n; i++) {
        const x = l.x0 + (l.x1 - l.x0) * i / n, y = l.y0 + (l.y1 - l.y0) * i / n;
        if (x > b.x0 - l.w && x < b.x1 + l.w && y > b.y0 - l.w && y < b.y1 + l.w) return true;
      }
      return false;
    };
    const spots = (sx, sy, w) => [
      { x: sx, y: sy + radius + 8, anchor: 'middle', box: { x0: sx - w / 2, x1: sx + w / 2, y0: sy + radius + 2, y1: sy + radius + 14 } },
      { x: sx, y: sy - radius - 8, anchor: 'middle', box: { x0: sx - w / 2, x1: sx + w / 2, y0: sy - radius - 14, y1: sy - radius - 2 } },
      { x: sx + radius + 4, y: sy, anchor: 'start', box: { x0: sx + radius + 3, x1: sx + radius + 4 + w, y0: sy - 6, y1: sy + 6 } },
      { x: sx - radius - 4, y: sy, anchor: 'end', box: { x0: sx - radius - 4 - w, x1: sx - radius - 3, y0: sy - 6, y1: sy + 6 } }];
    const free = (box, acrossLines) => box.x0 >= 2 && box.y0 >= 2 && box.x1 <= W - 2 && box.y1 <= H - 2 &&
      !boxes.some(o => hits(o, box)) && !labelled.some(o => hits(o, box)) && !dots.some(o => hits(o, box)) &&
      (acrossLines || !lines.some(l => crosses(box, l)));
    const isSelected = o => o.light.id === state.selected;
    [...order.filter(isSelected), ...order.filter(o => !isSelected(o))].forEach(({ light, sx, sy }) => {
      const label = `${light.universe}.${pad3(light.address)}`, list = spots(sx, sy, label.length * 6);
      const spot = list.find(o => free(o.box, false)) || list.find(o => free(o.box, true)) || (light.id === state.selected ? list[0] : null);
      if (!spot) return;
      labelled.push(spot.box); grow(spot.box.x0, spot.box.y0, spot.box.x1, spot.box.y1); spotOf.set(light.id, { ...spot, label });
    });
    if (Number.isFinite(ext.x0)) {
      const mid = round(clamp((ext.x0 + ext.x1) / 2, 60, Math.max(60, W - 60)));
      parts.push(`<text class="gl-edge" x="${mid}" y="${round(Math.max(12, ext.y0 - 10))}" text-anchor="middle">UPSTAGE</text>`);
      parts.push(`<text class="gl-edge" x="${mid}" y="${round(Math.min(H - 6, ext.y1 + 20))}" text-anchor="middle">FRONT OF HOUSE</text>`);
    }
    parts.push('<g class="gl-beams" aria-hidden="true"></g>');
    [...order.filter(o => !isSelected(o)), ...order.filter(isSelected)].forEach(({ light, sx, sy }) => {
      const selected = light.id === state.selected, spot = spotOf.get(light.id);
      const title = `${light.number} · ${light.name}\nUniverse ${light.universe} · address ${pad3(light.address)} · ${light.footprint} channel${light.footprint === 1 ? '' : 's'}`;
      parts.push(`<g class="gl-light ${light.mount}${selected ? ' sel' : ''}${light.pending ? ' pending' : ''}" data-light="${esc(light.id)}" style="--c:${colourOf(light.universe)}" transform="translate(${sx} ${sy})">` +
        `<circle class="glow" r="${radius + 6}"/>` + (selected ? `<circle class="halo" r="${radius + 7}"/>` : '') +
        `<circle class="dot" r="${radius}"/><text class="n">${light.number}</text>` +
        (spot ? `<text class="a" x="${round(spot.x - sx)}" y="${round(spot.y - sy)}"${spot.anchor === 'start' ? '' : ` text-anchor="${spot.anchor}"`}>${spot.label}</text>` : '') +
        `<title>${esc(title)}</title></g>`);
    });
    svg.innerHTML = parts.join('');
    state.draw = { scale: s, radius, at: new Map(order.map(o => [o.light.id, o])) }; paintLive(true);
    empty.hidden = !!(data.lights.length || data.deck.length || data.items.length || data.walls.length);
    renderBar(); renderCard();
  }
  function renderBar() {
    const data = state.data, count = data.lights.length;
    bar.querySelector('[data-gl-title]').textContent = `Lights · ${count}${data.hidden ? ` (${data.hidden} hidden on the Stage)` : ''}`;
    bar.querySelector('[data-gl-universes]').innerHTML = data.universes.map(([universe, used]) =>
      `<span class="grid-lights-chip${used > 512 ? ' over' : ''}" style="--c:${colourOf(universe)}" title="Universe ${universe}: ${used} of 512 channels in use${used > 512 ? '. More than a universe holds: some lights overlap' : ''}" data-gl-universe="${universe}"><i></i>U${universe} <b>${used}</b>/512</span>`).join('');
  }
  function renderCard() {
    const light = state.data.lights.find(item => item.id === state.selected);
    const note = state.note ? `<span class="gl-note ${state.tone}">${esc(state.note)}</span>` : '';
    if (!light) { card.innerHTML = `${note || `<span class="gl-tip">${esc(TIP)}</span>`}`; card.dataset.light = ''; return; }
    const at = state.drag && state.drag.id === light.id && state.drag.at ? state.drag.at : light;
    card.dataset.light = light.id;
    card.innerHTML = `<strong>${light.number} · ${esc(light.name)}</strong>` +
      `<span data-gl-address>Universe ${light.universe} · address ${pad3(light.address)} · ${light.footprint} channel${light.footprint === 1 ? '' : 's'}</span>` +
      `<span data-gl-mode>${light.mode ? `Mode ${esc(light.mode)} · ` : ''}${esc(light.profile)}</span>` +
      `<span data-gl-place>${light.mount === 'hang' ? `Hung at ${metres(light.z)} m` : `On the floor${light.z > 0.01 ? ` at ${metres(light.z)} m` : ''}`} · x ${signed(at.x)} m · y ${signed(at.y)} m</span>${note}`;
    cardExtras(light);
  }
  function note(text, tone) { state.note = text || ''; state.tone = tone || ''; if (state.open) renderCard(); }

  /* ------------------------------------------------------------------ moving a light */
  function moveLight(id, at) {
    const light = state.data && state.data.lights.find(item => item.id === id); if (!light) return;
    state.selected = id; state.pending.set(id, { x: at.x, y: at.y, at: Date.now() });
    note(`Moving ${light.name}…`, ''); state.dirty = true; schedule();
    request('place', { positions: [{ id, x: at.x, y: at.y, z: light.z }], reason: 'Grid Tool: move a light' }).then(result => {
      if (result && result.ok) note(`${light.name} moved to x ${signed(at.x)} m, y ${signed(at.y)} m. The Stage follows.`, 'good');
      else { state.pending.delete(id); note(result && result.message || 'GSL5 did not move the light.', 'warn'); }
      state.dirty = true; schedule();
    });
  }
  function select(id) { state.selected = state.selected === id ? '' : id; if (!id) state.selected = ''; note('', ''); schedule(); }
  function onPointerDown(event) {
    if (event.button !== 0 || !state.view) return;
    const target = event.target.closest && event.target.closest('[data-light]');
    if (target) {
      const light = state.data.lights.find(item => item.id === target.dataset.light); if (!light) return;
      state.drag = { id: light.id, x0: event.clientX, y0: event.clientY, at: null, moved: false };
    } else state.pan = { x0: event.clientX, y0: event.clientY, cx: state.view.cx, cy: state.view.cy, moved: false };
    try { svg.setPointerCapture(event.pointerId); } catch (_) { /* a synthetic pointer */ }
    event.preventDefault();
  }
  function onPointerMove(event) {
    if (state.drag) {
      const drag = state.drag;
      if (!drag.moved && Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) < 4) return;
      drag.moved = true;
      const world = toWorld(event);
      drag.at = { x: snap(clamp(world.x, LIMITS.x[0], LIMITS.x[1])), y: snap(clamp(world.y, LIMITS.y[0], LIMITS.y[1])) };
      if (state.selected !== drag.id) state.selected = drag.id;
      schedule(); return;
    }
    if (state.pan) {
      const pan = state.pan, dx = event.clientX - pan.x0, dy = event.clientY - pan.y0;
      if (!pan.moved && Math.hypot(dx, dy) < 4) return;
      pan.moved = true; state.userView = true; pane.classList.add('panning');
      state.view.cx = pan.cx - dx / state.view.scale; state.view.cy = pan.cy + dy / state.view.scale; schedule();
    }
  }
  function onPointerUp() {
    if (state.drag) { const drag = state.drag; state.drag = null; if (drag.moved && drag.at) moveLight(drag.id, drag.at); else select(drag.id); return; }
    if (state.pan) { const pan = state.pan; state.pan = null; pane.classList.remove('panning'); if (!pan.moved) select(''); }
  }

  /* ------------------------------------------------------------------ live (kit grid-lights-live-20261130)
     While the plan is open and in view it asks GSL5 to "watch" over the Stage's own link, and GSL5 sends each light's
     values about 30 times a second. The plan paints at most 15 times a second:
     - Each light in its colour and level, read the way GSL5's own preview reads it (gsl5-preview.js evaluateLook,
       with the Stage's slot colours where a wheel is pictured, showave-stage-optics.js): the dot fills with the
       light's colour, brighter the higher its level, with a soft glow; its universe colour stays as the ring (dashed
       for a light on the floor).
     - A moving head draws a line to where its beam goes, by the Stage's own geometry
       (ShowaveLightTemplates.beamDirection: hung or standing, its turn, the travel its profile states). Hung, the
       line ends where the beam lands, on the deck's top or the floor. Pointing up, it shows the way it points, and
       the steeper it points, the shorter the line.
     - The row under the plan plays the same templates as the Stage's Scenes tab, worked out for these lights with the
       Stage's deck as centre stage, through the same GSL5 cue.
     - An ACME light's card opens its spec sheet (showave-equipment.js).
     With no word from GSL5 the plan shows each light's universe colour, as before. The helpers load the first time
     the plan opens; a helper this release lacks leaves its part out and says so. */
  const LIVE_HELPERS = Object.freeze([['ShowaveGSL5', 'gsl5-engine.js'], ['ShowaveGSL5Preview', 'gsl5-preview.js'], ['ShowaveStageOptics', 'showave-stage-optics.js'],
    ['ShowaveStageColours', 'showave-stage-colours.js'], ['ShowaveLightTemplates', 'showave-light-templates.js'],
    ['ShowaveEquipmentData', 'showave-equipment-data.js'], ['ShowaveEquipment', 'showave-equipment.js']]);
  const LIVE_KEY = 'showave.gridLights.live.v1', PAINT_MS = 66, QUIET_MS = 1500;
  const PLATE = [0x16 / 255, 0x18 / 255, 0x1b / 255];          // the plan's dark plate: a light at no level
  const MARK_WORDS = Object.freeze({ S: 'strobe', M: 'movement', C: 'colour cycle', G: 'gobo' });
  const live = {
    values: {}, at: 0, armed: false, wasLive: false, paintAt: 0, paintTimer: 0, watchTimer: 0, helpers: null, ready: false, missing: [],
    rig: { rev: '', fixtures: [], profiles: [] }, rigAsked: 0, stateAsked: 0, compiled: new Map(), compileKey: '', filling: 0,
    active: null, family: 'all', fade: 1.5, strip: true, nodes: new Map(), beamsEl: null, beamsHtml: '', beams: [], lit: 0, optics: new Map(),
    profiles: new Map(), line: '', el: {}, say: { text: '', tone: '', until: 0 },
    view: 'looks', posActive: null, posCompiled: new Map()
  };
  /* A light's profile as GSL5 plays it (its own rig message), else as the shared project holds it. */
  const profileOf = light => live.profiles.get(light.profileId) || light.prof || null;
  (() => {
    try {
      const saved = JSON.parse(global.sessionStorage.getItem(LIVE_KEY) || '{}') || {};
      if (saved.strip === false) live.strip = false;
      if (typeof saved.family === 'string') live.family = saved.family;
      if (Number.isFinite(Number(saved.fade))) live.fade = clamp(Number(saved.fade), 0, 10);
      if (saved.view === 'positions') live.view = 'positions';
    } catch (_) { /* private mode: the defaults */ }
  })();
  const saveLive = () => { try { global.sessionStorage.setItem(LIVE_KEY, JSON.stringify({ strip: live.strip, family: live.family, fade: live.fade, view: live.view })); } catch (_) { /* private mode */ } };
  const isLive = () => Date.now() - live.at < QUIET_MS && live.ready && !!global.ShowaveGSL5Preview;
  const shown = () => !!(state.open && pane && !doc.hidden && pane.getClientRects().length);
  const post = message => { try { if (channel) channel.postMessage(message); } catch (_) { /* closed */ } };

  /* ------------------------------------------------------------------ colour */
  const hexLinear = hex => { const n = parseInt(String(hex).replace('#', ''), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255].map(c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); };
  const toSrgb = c => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  const hexOf = rgb => '#' + rgb.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  /* One light now: its colour (sRGB, at full) and level, its beam, as GSL5's preview and the Stage read them. */
  function lookOf(light, values) {
    const Preview = global.ShowaveGSL5Preview, O = global.ShowaveStageOptics, prof = profileOf(light);
    if (!values || !prof || !Preview) return null;
    let look = null;
    try { look = Preview.evaluateLook(prof, { values }); } catch (_) { return null; }
    if (!look || look.empty) return null;
    let rec = live.optics.get(prof.id);
    if (rec === undefined) { rec = null; try { rec = O && typeof O.forProfile === 'function' ? O.forProfile(prof) : null; } catch (_) { rec = null; } live.optics.set(prof.id, rec); }
    let slot = null;
    try { slot = rec && typeof O.colourFor === 'function' ? O.colourFor(rec, values) : null; } catch (_) { slot = null; }
    let r = 0, g = 0, b = 0, level = 0;
    (look.emitters || []).forEach(e => {
      const k = clamp(Number(e.level) || 0, 0, 1);
      const c = slot ? O.applyColour(slot, e) : e.hex ? hexLinear(e.hex) : [Number(e.r) || 0, Number(e.g) || 0, Number(e.b) || 0];
      r += c[0] * k; g += c[1] * k; b += c[2] * k; level = Math.max(level, k);
    });
    const peak = Math.max(r, g, b);
    const rgb = peak > 0 ? [r / peak, g / peak, b / peak].map(toSrgb) : [1, 1, 1];
    return { rgb, hex: hexOf(rgb), level: peak > 0 ? level : 0, beam: look.beam || null, strobe: !!look.strobe, prof };
  }
  /* The dot at a level: the plate at none, the full colour at full; low levels still show a tint. */
  function shade(rgb, level) {
    const k = level > 0.004 ? 0.2 + 0.8 * Math.pow(level, 0.6) : 0;
    return rgb.map((c, i) => PLATE[i] + (c - PLATE[i]) * k);
  }
  const darkText = rgb => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 0.5;

  /* ------------------------------------------------------------------ where a beam goes */
  /* Centre stage and the deck's top: showave-stage-venue.js centres the deck on the origin, 1.4 m high unless set. */
  function stageCentre(venue) {
    if (!venue || typeof venue !== 'object' || !venue.type || venue.type === 'none') return null;
    const deck = venue.deck && typeof venue.deck === 'object' ? venue.deck : {};
    return { x: 0, y: 0, z: clamp(num(deck.height, 1.4), 0.2, 3) };
  }
  function onDeck(x, y) {
    return ((state.data && state.data.deck) || []).some(s => (s.kind === 'rect' ? x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1
      : Math.hypot(x - s.cx, y - s.cy) <= s.r && (s.kind !== 'half' || y <= s.cy)));
  }
  /* Where a downward beam meets the deck's top (when it lands on the deck) or the floor. */
  function landing(light, at, d) {
    const st = state.data && state.data.stage;
    if (st && light.z > st.z + 0.05) {
      const t = (light.z - st.z) / -d[2], x = at.x + d[0] * t, y = at.y + d[1] * t;
      if (onDeck(x, y)) return { x, y, z: st.z, deck: true };
    }
    const t = light.z / -d[2];
    return { x: at.x + d[0] * t, y: at.y + d[1] * t, z: 0, deck: false };
  }
  function beamOf(light, at, look) {
    const LT = global.ShowaveLightTemplates;
    if (!look || !look.beam || !LT || typeof LT.beamDirection !== 'function') return null;
    const d = LT.beamDirection({ hang: light.mount === 'hang', yaw: light.yaw || 0, profile: look.prof }, look.beam.pan, look.beam.tilt);
    if (!d.every(Number.isFinite)) return null;
    if (d[2] < -0.05 && light.z > 0.05) {
      const land = landing(light, at, d), far = Math.hypot(land.x - at.x, land.y - at.y);
      if (far <= 14) return { d, end: land, landed: true, deck: land.deck };
      const h = Math.hypot(d[0], d[1]) || 1;
      return { d, end: { x: at.x + d[0] / h * 14, y: at.y + d[1] / h * 14 }, landed: false };
    }
    const h = Math.hypot(d[0], d[1]);
    return { d, end: { x: at.x + d[0] * 2.4, y: at.y + d[1] * 2.4 }, landed: false, up: d[2] > 0.05, steep: h < 0.2 };
  }

  /* ------------------------------------------------------------------ painting */
  /* Straight from the timer: the browser shows the change with its next frame, and a page it holds frames back from
     still keeps up. */
  function queuePaint() {
    if (live.paintTimer || !state.open) return;
    live.paintTimer = setTimeout(() => { live.paintTimer = 0; paintLive(false); }, Math.max(0, PAINT_MS - (Date.now() - live.paintAt)));
  }
  function paintLive(full) {
    live.paintAt = Date.now();
    if (!state.open || !svg || !state.draw) return;
    if (full || !live.beamsEl || !live.beamsEl.isConnected) {
      live.nodes = new Map([...svg.querySelectorAll('g.gl-light[data-light]')].map(g => [g.dataset.light, { g, cache: '' }]));
      live.beamsEl = svg.querySelector('.gl-beams'); live.beamsHtml = '';
    }
    const on = isLive();
    if (on) live.wasLive = true;
    const { scale, radius } = state.draw, beams = [], drawn = [];
    let lit = 0, selectedLook = null, selectedBeam = null;
    state.draw.at.forEach(({ light, sx, sy }, id) => {
      const node = live.nodes.get(id); if (!node) return;
      const look = on ? lookOf(light, live.values[id]) : null;
      if (!look) { if (node.cache) { node.g.classList.remove('live'); node.cache = ''; } return; }
      const fill = shade(look.rgb, look.level), key = hexOf(fill) + look.hex + look.level.toFixed(2);
      if (node.cache !== key) {
        node.cache = key;
        node.g.classList.add('live');
        node.g.style.setProperty('--lf', hexOf(fill)); node.g.style.setProperty('--lc', look.hex);
        node.g.style.setProperty('--lo', (look.level * 0.5).toFixed(3)); node.g.style.setProperty('--lt', darkText(fill) ? '#071018' : '#eef3f8');
      }
      if (look.level > 0.004) lit++;
      const at = state.drag && state.drag.id === id && state.drag.at ? state.drag.at : light;
      const beam = beamOf(light, at, look);
      if (id === state.selected) { selectedLook = look; selectedBeam = beam; }
      if (!beam) return;
      const dark = look.level <= 0.004, colour = dark ? '' : ` style="stroke:${look.hex};stroke-opacity:${(0.45 + 0.55 * look.level).toFixed(2)}"`;
      const ex = sx + (beam.end.x - at.x) * scale, ey = sy - (beam.end.y - at.y) * scale, len = Math.hypot(ex - sx, ey - sy);
      drawn.push({ id, x: +beam.end.x.toFixed(3), y: +beam.end.y.toFixed(3), landed: beam.landed, deck: !!beam.deck, up: !!beam.up, level: +look.level.toFixed(3) });
      if (beam.steep && beam.up) { beams.push(`<circle class="gl-up${dark ? ' off' : ''}" cx="${sx}" cy="${sy}" r="${radius + 4.5}"${dark ? '' : ` style="stroke:${look.hex}"`}/>`); return; }
      if (len <= radius + 3) return;                     // straight down: it lands under its own dot
      const ux = (ex - sx) / len, uy = (ey - sy) / len;
      beams.push(`<line class="gl-beam${dark ? ' off' : ''}" x1="${(sx + ux * (radius + 2)).toFixed(1)}" y1="${(sy + uy * (radius + 2)).toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}"${colour}/>`);
      if (beam.landed) beams.push(`<circle class="gl-pool${dark ? ' off' : ''}" cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4.5"${dark ? '' : ` style="fill:${look.hex};fill-opacity:${(0.35 + 0.5 * look.level).toFixed(2)}"`}/>`);
    });
    if (live.beamsEl) { const html = beams.join(''); if (html !== live.beamsHtml) { live.beamsEl.innerHTML = html; live.beamsHtml = html; } }
    live.beams = drawn; live.lit = lit;
    paintCardLine(selectedLook, selectedBeam, on);
    updateLiveChip();
  }
  function paintCardLine(look, beam, on) {
    const el = card && card.querySelector('[data-gl-live-line]'); if (!el) return;
    let html = '';
    if (on && look) {
      const pct = Math.round(look.level * 100), m = v => signed(Math.abs(v) < 0.005 ? 0 : v);
      html = `<i style="background:${pct ? look.hex : 'transparent'}"></i><span>${pct ? `Now ${pct}%` : 'Now dark'}${look.strobe && pct ? ' · strobing' : ''}` +
        (beam ? beam.landed ? ` · beam lands at x ${m(beam.end.x)} m, y ${m(beam.end.y)} m${beam.deck ? ' on the deck' : ''}` : beam.up ? ' · beam points up into the air' : ' · beam points out past the plan' : '') + '</span>';
    }
    if (html !== live.line) { live.line = html; el.innerHTML = html; }
  }
  function updateLiveChip() {
    const chip = live.el.chip; if (!chip) return;
    const on = isLive(), armed = on && live.armed;
    const text = !live.ready ? 'Loading…' : on ? (armed ? 'Live · output armed' : 'Live') : 'Not live';
    if (chip.textContent !== text) {
      chip.textContent = text;
      chip.className = `grid-lights-live${on ? ' on' : ''}${armed ? ' armed' : ''}`;
      chip.title = on ? `GSL5 is playing to this plan: each light shows its colour and level, and a line shows where each moving head points.${armed ? ' Output is armed: the real lights follow.' : ''}`
        : 'GSL5 is not sending, so the plan shows each light in its universe colour. Open the lighting in the Show or in GSL5.';
    }
  }

  /* ------------------------------------------------------------------ the card */
  function cardExtras(light) {
    card.insertAdjacentHTML('beforeend', '<span class="gl-live-line" data-gl-live-line aria-live="off"></span>');
    live.line = '';
    const E = global.ShowaveEquipment, prof = profileOf(light);
    let slug = '';
    try { slug = E && prof ? E.slugOf(prof) : ''; } catch (_) { slug = ''; }
    if (slug) card.insertAdjacentHTML('beforeend', `<button type="button" class="gl-sheet" data-equipment-sheet="${esc(slug)}" title="ACME's figures for this light, each with its source">Spec sheet</button>`);
    if (state.draw) queuePaint();
  }

  /* ------------------------------------------------------------------ the link */
  function onLive(m) {
    if (m.kind === 'frame') {
      live.values = m.values && typeof m.values === 'object' ? m.values : {}; live.at = Date.now(); live.armed = !!m.armed;
      /* A new rig: an open Stage asks for it within a second and its answer reaches here too, so this asks only when
         nobody has for a moment (each answer makes an open Stage rebuild its lights). */
      if (m.rev && m.rev !== live.rig.rev) {
        const now = Date.now();
        if (!live.revSeen || live.revSeen.rev !== m.rev) live.revSeen = { rev: m.rev, at: now };
        else if (now - live.revSeen.at > 1500 && now - live.rigAsked > 2000) { live.rigAsked = now; post({ kind: 'rig' }); }
      }
      queuePaint();
    } else if (m.kind === 'rig') {
      const rev = String(m.rev || '');
      if (rev !== live.rig.rev || !live.rig.fixtures.length) {
        live.rig = { rev, fixtures: Array.isArray(m.fixtures) ? m.fixtures : [], profiles: Array.isArray(m.profiles) ? m.profiles : [] };
        live.profiles = new Map(live.rig.profiles.filter(p => p && p.id).map(p => [p.id, p])); live.optics.clear();
        live.compiled.clear(); live.posCompiled.clear(); live.compileKey = '';
        if (state.open) renderStrip();
      }
      live.rig.received = true;
    } else if (m.kind === 'templates' || m.kind === 'positions') {
      const key = m.kind === 'templates' ? 'active' : 'posActive', before = JSON.stringify(live[key]);
      live[key] = m.active && (m.active.id || m.active.name) ? { id: String(m.active.id || ''), name: String(m.active.name || '') } : null;
      if (JSON.stringify(live[key]) !== before) markActive();
    }
  }
  function watchTick() {
    clearTimeout(live.watchTimer); live.watchTimer = 0;
    if (!state.open) return;
    if (shown()) {
      post({ kind: 'watch' });
      const now = Date.now();
      /* The rig until GSL5 has answered once (an empty rig is an answer too): every answer makes an open Stage rebuild
         its lights. A change after that comes with the frames' revision. */
      if (!live.rig.received && now - live.rigAsked > 3000) { live.rigAsked = now; post({ kind: 'rig' }); }
      if (live.strip && now - live.stateAsked > 4000) { live.stateAsked = now; post({ kind: 'templates' }); post({ kind: 'positions' }); }
    }
    if (live.wasLive && !isLive()) { live.wasLive = false; paintLive(false); }      // GSL5 went quiet: the universe colours again
    updateLiveChip();
    if (live.say.until && Date.now() > live.say.until) { live.say = { text: '', tone: '', until: 0 }; markActive(); }
    live.watchTimer = setTimeout(watchTick, 1000);
  }
  function loadHelpers() {
    if (live.helpers) return live.helpers;
    live.helpers = LIVE_HELPERS.reduce((chain, [name, file]) => chain.then(() => (global[name] ? null : new Promise(resolve => {
      const script = doc.createElement('script');
      script.src = `${file}?v=grid-live-1`; script.async = false;
      script.onload = () => resolve(); script.onerror = () => { live.missing.push(file); resolve(); };
      doc.head.appendChild(script);
    }))), Promise.resolve()).then(() => {
      if (global.ShowaveEquipment && !doc.querySelector('link[data-gl-equipment]')) {
        const link = doc.createElement('link'); link.rel = 'stylesheet'; link.href = 'showave-equipment.css?v=grid-live-1'; link.dataset.glEquipment = '';
        doc.head.appendChild(link);
      }
      live.ready = true;
      if (state.open) { state.dirty = true; schedule(); renderStrip(); }
    });
    return live.helpers;
  }
  function liveOpened() { loadHelpers(); live.stateAsked = 0; watchTick(); renderStrip(); }
  function liveClosed() { clearTimeout(live.watchTimer); live.watchTimer = 0; clearTimeout(live.paintTimer); live.paintTimer = 0; }
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden && state.open) watchTick(); });

  /* ------------------------------------------------------------------ templates under the plan */
  function compileContext() {
    const layout = hubGet('stage.layout', null) || {}, prefs = layout.lights && typeof layout.lights === 'object' ? layout.lights : {}, pick = {};
    live.rig.fixtures.forEach(f => { const p = prefs[f.id]; if (p && (p.mount || Number(p.yawDeg))) pick[f.id] = { mount: p.mount || '', yawDeg: Number(p.yawDeg) || 0 }; });
    /* The Stage's deck as the Stage builds it: centre stage is its middle, on its top, and positions aim at its parts. */
    const LT = global.ShowaveLightTemplates, stage = LT && LT.stageFromVenue ? LT.stageFromVenue(layout.venue) : null;
    const centre = stageCentre(layout.venue), key = live.rig.rev + '|' + JSON.stringify([pick, centre, stage]);
    if (key !== live.compileKey) { live.compileKey = key; live.compiled.clear(); live.posCompiled.clear(); }
    return { centre, stage, fixtures: live.rig.fixtures.map(f => (pick[f.id] ? Object.assign({}, f, pick[f.id]) : f)) };
  }
  function compiledPosition(position, ctx) {
    if (live.posCompiled.has(position.id)) return live.posCompiled.get(position.id);
    let result;
    try { result = global.ShowaveLightTemplates.compilePosition(position, { fixtures: ctx.fixtures, profiles: live.rig.profiles, centre: ctx.centre, stage: ctx.stage }, { engine: global.ShowaveGSL5, optics: global.ShowaveStageOptics || null }); }
    catch (error) { result = { error: error && error.message || 'This position could not be worked out for these lights.' }; }
    live.posCompiled.set(position.id, result);
    return result;
  }
  function compiled(template, ctx) {
    if (live.compiled.has(template.id)) return live.compiled.get(template.id);
    let result;
    try { result = global.ShowaveLightTemplates.compile(template, { fixtures: ctx.fixtures, profiles: live.rig.profiles, centre: ctx.centre }, { engine: global.ShowaveGSL5, optics: global.ShowaveStageOptics || null }); }
    catch (error) { result = { error: error && error.message || 'This template could not be worked out for these lights.' }; }
    live.compiled.set(template.id, result);
    return result;
  }
  const barsHtml = r => (r && r.display && Array.isArray(r.order) ? r.order.map(id => { const d = r.display[id] || { colour: '#000000', level: 0 }; return `<i style="background:${esc(d.colour)};opacity:${(0.12 + 0.88 * clamp(Number(d.level) || 0, 0, 1)).toFixed(2)}"></i>`; }).join('') : '');
  function sayStrip(text, tone, ms, title) { live.say = { text: text || '', tone: tone || '', title: title || '', until: text ? Date.now() + (ms || 8000) : 0 }; markActive(); }
  function markActive() {
    const el = live.el; if (!el.strip) return;
    const id = live.active && live.active.id, pos = live.posActive && live.posActive.id, positions = live.view === 'positions';
    el.tiles.querySelectorAll('[data-glt-go]').forEach(b => { const on = b.dataset.gltGo === id; b.setAttribute('aria-pressed', String(on)); });
    el.tiles.querySelectorAll('[data-glt-pos]').forEach(b => { const on = b.dataset.gltPos === pos; b.setAttribute('aria-pressed', String(on)); });
    if (el.views) el.views.querySelectorAll('[data-glt-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.gltView === live.view)));
    if (el.release) {
      el.release.textContent = positions ? 'Release position' : 'Release';
      el.release.title = positions ? 'Let go of the position: the moving heads point as the look on stage says' : 'Let go of the template that plays';
      el.release.disabled = positions ? !(live.posActive) : !id;
    }
    const playing = [live.active && `Playing: ${live.active.name || live.active.id}`, live.posActive && `Position held: ${live.posActive.name || live.posActive.id}`].filter(Boolean).join(' · ');
    const say = live.say.text ? live.say : playing ? { text: playing, tone: 'good' } : { text: live.armed && isLive() ? 'Output is armed: a template plays on the real lights.' : '', tone: live.armed ? 'warn' : '' };
    if (el.status.textContent !== say.text) el.status.textContent = say.text;
    el.status.className = `glt-status${say.tone ? ' ' + say.tone : ''}`;
    el.status.title = say.title || say.text || '';
  }
  function renderStrip() {
    const el = live.el; if (!el.strip) return;
    pane.classList.toggle('has-templates', live.strip);
    el.strip.hidden = !live.strip;
    if (el.toggle) el.toggle.setAttribute('aria-pressed', String(live.strip));
    if (!live.strip || !state.open) return;
    pane.style.setProperty('--glt-h', `${el.strip.offsetHeight || 96}px`);
    const LT = global.ShowaveLightTemplates, positions = live.view === 'positions' && !!(LT && LT.positions);
    if (live.view === 'positions' && LT && !LT.positions) live.view = 'looks';
    const families = LT && !positions ? [['all', 'All'], ...LT.families] : [];
    el.fams.innerHTML = families.map(([id, name]) => `<button type="button" data-glt-fam="${esc(id)}" aria-pressed="${live.family === id}">${esc(name)}</button>`).join('');
    el.tiles.setAttribute('aria-label', positions ? 'Positions' : 'Templates');
    el.fade.value = String(live.fade);
    clearTimeout(live.filling); live.filling = 0;
    if (!live.ready) { el.tiles.innerHTML = '<p class="glt-empty">Loading the templates…</p>'; markActive(); return; }
    if (!LT || !global.ShowaveGSL5) { el.tiles.innerHTML = `<p class="glt-empty">The templates are not in this release yet${live.missing.length ? ` (${esc(live.missing.join(', '))} missing)` : ''}.</p>`; markActive(); return; }
    if (!live.rig.fixtures.length) { el.tiles.innerHTML = `<p class="glt-empty">${isLive() ? `No lights in GSL5 yet. Hang lights on the Stage or patch them in GSL5, and a ${positions ? 'position aims' : 'template lights'} them all.` : 'Waiting for GSL5. Open the lighting in the Show or in GSL5.'}</p>`; markActive(); return; }
    if (positions) { renderPositions(LT); return; }
    if (!families.some(f => f[0] === live.family)) live.family = 'all';
    const list = LT.list.filter(t => live.family === 'all' || t.family === live.family);
    el.tiles.innerHTML = list.map(t => `<button type="button" class="glt-tile" data-glt-go="${esc(t.id)}" aria-pressed="false" title="${esc(t.about)}"><span class="glt-name">${esc(t.name)}</span><span class="glt-bars"></span><span class="glt-marks"></span></button>`).join('');
    markActive();
    /* Worked out a few at a time, so the page keeps answering on a small PC. */
    const ctx = compileContext(), queue = list.slice();
    const fill = () => {
      live.filling = 0;
      queue.splice(0, 4).forEach(t => {
        const b = el.tiles.querySelector(`[data-glt-go="${t.id}"]`); if (!b) return;
        const r = compiled(t, ctx);
        if (r && r.error) { b.disabled = true; b.title = `${t.about} ${r.error}`; return; }
        b.querySelector('.glt-bars').innerHTML = barsHtml(r);
        const marks = r && r.marks || [];
        const m = b.querySelector('.glt-marks'); m.textContent = marks.join(''); m.title = marks.map(k => MARK_WORDS[k]).join(', ');
      });
      if (queue.length) live.filling = setTimeout(fill, 0);
    };
    fill();
  }
  /* Positions: each tile a small plan of where the moving heads point, as the plan above draws them. */
  function renderPositions(LT) {
    const el = live.el, ctx = compileContext(), probe = compiledPosition(LT.positions[0], ctx);
    if (probe && !probe.error && !probe.movers) { el.tiles.innerHTML = '<p class="glt-empty">No moving heads in GSL5 yet. Positions point moving heads: hang some, and every position aims them all.</p>'; markActive(); return; }
    el.tiles.innerHTML = LT.positions.map(p => {
      const r = compiledPosition(p, ctx), marks = r && r.marks || [];
      return `<button type="button" class="glt-tile glt-pos" data-glt-pos="${esc(p.id)}" aria-pressed="false" title="${esc(p.name)}: ${esc(p.about)} Holds the moving heads there over any look until you release it."${r && r.error ? ' disabled' : ''}>` +
        `<span class="glt-name">${esc(p.name)}</span><span class="glt-plan" aria-hidden="true">${r && !r.error && LT.planSvg ? LT.planSvg(r.display, { w: 116, h: 24, pad: 1.5 }) : ''}</span>` +
        `<span class="glt-marks" title="${esc(marks.map(k => MARK_WORDS[k]).join(', '))}">${marks.join('')}</span></button>`;
    }).join('');
    markActive();
  }
  function goPosition(id) {
    const LT = global.ShowaveLightTemplates, p = LT && LT.getPosition && LT.getPosition(id); if (!p) return;
    const r = compiledPosition(p, compileContext());
    if (!r || r.error) { sayStrip(r && r.error || 'GSL5 has no lights for positions yet.', 'warn'); return; }
    if (!r.movers) { sayStrip('No moving heads in GSL5 yet.', 'warn'); return; }
    sayStrip(`${p.name}…`, '', 4000);
    request('position-go', { positionId: p.id, name: p.name, fadeMs: Math.round(live.fade * 1000), values: r.values, effects: r.effects }).then(result => {
      if (result && result.ok) { live.posActive = { id: p.id, name: p.name }; sayStrip(`${p.name} · the moving heads hold there over any look until you release it`, 'good', 6000); }
      else sayStrip(result && result.message || 'GSL5 did not play the position.', 'warn');
      live.stateAsked = 0; post({ kind: 'positions' });
    });
  }
  function releasePosition() {
    request('position-release', {}).then(result => {
      if (result && result.ok) { live.posActive = null; sayStrip('Position released: the moving heads point as the look says.', 'good', 5000); }
      else sayStrip(result && result.message || 'GSL5 did not release the position.', 'warn');
      post({ kind: 'positions' });
    });
  }
  function goTemplate(id) {
    const LT = global.ShowaveLightTemplates, t = LT && LT.get(id); if (!t) return;
    const r = compiled(t, compileContext());
    if (!r || r.error) { sayStrip(r && r.error || 'GSL5 has no lights for templates yet.', 'warn'); return; }
    const fadeMs = Math.round(live.fade * 1000);
    sayStrip(`${t.name}…`, '', 4000);
    /* Lights whose colour wheel SHOWAVE cannot name play white (the compile says which): said, not hidden. */
    const white = (r.notes || []).filter(n => /plays white/.test(n));
    request('template-go', { templateId: t.id, name: t.name, fadeMs, values: r.values, effects: r.effects }).then(result => {
      if (result && result.ok) {
        live.active = { id: t.id, name: t.name };
        sayStrip(`${t.name} · fade ${live.fade.toFixed(1)} s${white.length ? ` · ${white.length} light${white.length === 1 ? '' : 's'} play white: their wheel colours are not known` : ''}`, 'good', white.length ? 10000 : 5000, white.join('\n'));
      }
      else sayStrip(result && result.message || 'GSL5 did not play the template.', 'warn');
      live.stateAsked = 0; post({ kind: 'templates' });
    });
  }
  function releaseTemplate() {
    request('template-release', {}).then(result => {
      if (result && result.ok) { live.active = null; sayStrip('Template released.', 'good', 4000); }
      else sayStrip(result && result.message || 'GSL5 did not release the template.', 'warn');
      post({ kind: 'templates' });
    });
  }
  function toggleStrip() {
    live.strip = !live.strip; saveLive(); renderStrip();
    if (!state.userView) state.view = null;
    schedule();
  }
  const stripRoom = () => (live.strip && live.el.strip && !live.el.strip.hidden ? (live.el.strip.offsetHeight || 96) + 10 : 0);
  function installLive() {
    const strip = pane.querySelector('[data-gl-strip]');
    if (!strip) return;
    strip.setAttribute('role', 'region'); strip.setAttribute('aria-label', 'Templates: ready-made looks and positions for these lights, played by GSL5');
    strip.innerHTML = '<div class="glt-head"><span class="glt-seg" role="group" aria-label="Show in the row">' +
      '<button type="button" data-glt-view="looks" aria-pressed="false" title="SHOWAVE\'s ready-made looks for the lights you have">Looks</button>' +
      '<button type="button" data-glt-view="positions" aria-pressed="false" title="Where the moving heads point: a position holds them there over any look until you release it">Positions</button></span>' +
      '<span class="glt-fams" role="group" aria-label="Families"></span>' +
      '<label class="glt-fade" title="The fade used when a look or a position starts"><span>Fade</span><input type="number" min="0" max="10" step="0.5" data-glt-fade aria-label="Fade in seconds"><span>s</span></label>' +
      '<span class="glt-status" role="status" aria-live="polite"></span>' +
      '<button type="button" class="glt-release" data-glt-release title="Let go of the template that plays" disabled>Release</button></div>' +
      '<div class="glt-tiles" role="group" aria-label="Templates"></div>';
    live.el = { strip, views: strip.querySelector('.glt-seg'), fams: strip.querySelector('.glt-fams'), fade: strip.querySelector('[data-glt-fade]'), status: strip.querySelector('.glt-status'),
      release: strip.querySelector('[data-glt-release]'), tiles: strip.querySelector('.glt-tiles'), chip: bar.querySelector('[data-gl-live]'), toggle: bar.querySelector('[data-gl-templates]') };
    strip.addEventListener('click', event => {
      const t = event.target.closest && event.target.closest('button'); if (!t || t.disabled) return;
      if (t.dataset.gltGo) goTemplate(t.dataset.gltGo);
      else if (t.dataset.gltPos) goPosition(t.dataset.gltPos);
      else if ('gltRelease' in t.dataset) { if (live.view === 'positions') releasePosition(); else releaseTemplate(); }
      else if (t.dataset.gltView) { live.view = t.dataset.gltView === 'positions' ? 'positions' : 'looks'; saveLive(); live.stateAsked = 0; post({ kind: 'positions' }); renderStrip(); }
      else if (t.dataset.gltFam) { live.family = t.dataset.gltFam; saveLive(); renderStrip(); }
    });
    live.el.fade.addEventListener('change', () => { const v = Number(live.el.fade.value); live.fade = Number.isFinite(v) ? clamp(v, 0, 10) : 1.5; live.el.fade.value = String(live.fade); saveLive(); });
    live.el.tiles.addEventListener('wheel', event => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      live.el.tiles.scrollLeft += event.deltaY; event.preventDefault();
    }, { passive: false });
    renderStrip(); updateLiveChip();
  }
  function liveReport() {
    return { ready: live.ready, live: isLive(), armed: live.armed, missing: live.missing.slice(), rig: live.rig.fixtures.length, active: live.active, lit: live.lit,
      beams: live.beams.map(b => Object.assign({}, b)), strip: live.strip, tiles: live.el.tiles ? live.el.tiles.querySelectorAll('[data-glt-go], [data-glt-pos]').length : 0, family: live.family, fade: live.fade,
      view: live.view, posActive: live.posActive };
  }

  /* ------------------------------------------------------------------ the tab and the pane */
  function setTabs(on) {
    if (!tab) return;
    tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1;
    if (on) doc.querySelectorAll('.grid-canvas-switch button[data-grid-canvas]').forEach(button => { button.setAttribute('aria-selected', 'false'); button.tabIndex = -1; });
  }
  function open() {
    if (!pane) return;
    if (!state.open) { state.open = true; pane.hidden = false; doc.body.classList.add('grid-lights-on'); }
    setTabs(true); state.dirty = true; if (!state.userView) state.view = null; render(); liveOpened();
    try { pane.focus({ preventScroll: true }); } catch (_) { /* focus is a courtesy */ }
  }
  function close() {
    if (!state.open) return;
    state.open = false; state.drag = null; state.pan = null; pane.hidden = true; doc.body.classList.remove('grid-lights-on'); setTabs(false); liveClosed();
  }
  function typing(event) { const t = event.target; return !!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))); }
  function install() {
    const switcher = doc.querySelector('.grid-canvas-switch'), viewport = doc.getElementById('gridViewport');
    if (!switcher || !viewport || doc.getElementById('gridCanvasTabLights')) return false;
    tab = doc.createElement('button');
    Object.assign(tab, { className: 'grid-canvas-tab', type: 'button', id: 'gridCanvasTabLights', tabIndex: -1,
      title: 'Lights: every patched light on a top view of the stage, with its address (key 4)' });
    tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', 'false'); tab.setAttribute('aria-controls', 'gridLightsCanvas'); tab.dataset.gridLights = '';
    tab.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="5" width="5.5" height="5" rx="1"/><path d="M7 6.2l7-2.7v8.9l-7-2.6"/><path d="M4.2 10v3.6"/></svg><span>Lights</span><kbd aria-hidden="true">4</kbd>';
    switcher.appendChild(tab);
    pane = doc.createElement('div');
    Object.assign(pane, { className: 'grid-lights', id: 'gridLightsCanvas', hidden: true, tabIndex: 0 });
    pane.setAttribute('role', 'region');
    pane.setAttribute('aria-label', 'Lights plan: a top view of the stage. Click a light for its address, drag it to move it; drag empty space to pan, the mouse wheel zooms.');
    pane.innerHTML = '<svg class="grid-lights-plan" aria-hidden="true"></svg>' +
      '<div class="grid-lights-bar"><strong data-gl-title>Lights</strong><span class="grid-lights-universes" data-gl-universes></span>' +
      '<span class="grid-lights-live" data-gl-live>Not live</span>' +
      '<button type="button" data-gl-templates aria-pressed="true" title="Show or hide the templates under the plan">Templates</button>' +
      '<button type="button" data-gl-zoom="out" title="Zoom out (−)" aria-label="Zoom out">−</button><button type="button" data-gl-fit title="Fit the whole stage (F)">Fit</button>' +
      '<button type="button" data-gl-zoom="in" title="Zoom in (+)" aria-label="Zoom in">+</button></div>' +
      '<div class="grid-lights-templates" data-gl-strip hidden></div>' +
      '<div class="grid-lights-card" role="status" aria-live="polite"></div>' +
      '<p class="grid-lights-empty" hidden>No lights or stage yet. Hang lights on the Stage or patch them in GSL5.</p>';
    viewport.appendChild(pane);
    svg = pane.querySelector('svg'); bar = pane.querySelector('.grid-lights-bar'); card = pane.querySelector('.grid-lights-card'); empty = pane.querySelector('.grid-lights-empty');
    installLive();
    tab.addEventListener('click', open);
    /* One row of four tabs for the keyboard: the Grid Tool's own arrow keys know only its three canvases, so Lights
       answers for its own tab and steps in at the ends of theirs (Wiring → Lights → Pixel map, and End). */
    tab.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const tabs = [...switcher.querySelectorAll('button[role="tab"]')], at = tabs.indexOf(tab);
      const target = { ArrowLeft: tabs[at - 1], ArrowRight: tabs[0], Home: tabs[0] }[event.key];
      if (!target || target === tab) return;
      event.preventDefault(); event.stopPropagation(); target.focus(); target.click();
    });
    switcher.addEventListener('keydown', event => {
      const own = [...switcher.querySelectorAll('button[data-grid-canvas]')], at = own.indexOf(doc.activeElement);
      if (at < 0 || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'End' || (event.key === 'ArrowRight' && at === own.length - 1) || (event.key === 'ArrowLeft' && at === 0)) {
        event.preventDefault(); event.stopPropagation(); open(); tab.focus();
      }
    }, true);
    /* Any of the Grid Tool's own canvases takes the place back, however it is chosen. */
    switcher.addEventListener('click', event => { if (event.target.closest('button[data-grid-canvas]')) close(); }, true);
    new MutationObserver(() => close()).observe(doc.body, { attributes: true, attributeFilter: ['data-grid-canvas-view'] });
    doc.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event)) return;
      if (event.key === '4') { event.preventDefault(); open(); }
      else if (state.open && /^[123]$/.test(event.key)) close();
    });
    pane.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event)) return;
      if (event.key === 'Escape') { select(''); event.stopPropagation(); }
      else if (event.key === '+' || event.key === '=') { zoom(1.25); event.stopPropagation(); }
      else if (event.key === '-' || event.key === '_') { zoom(1 / 1.25); event.stopPropagation(); }
      else if (event.key === 'f' || event.key === 'F') { fit(); schedule(); event.stopPropagation(); }
    });
    bar.addEventListener('click', event => {
      const button = event.target.closest('button'); if (!button) return;
      if (button.dataset.glZoom) zoom(button.dataset.glZoom === 'in' ? 1.25 : 1 / 1.25);
      else if ('glFit' in button.dataset) { fit(); schedule(); }
      else if ('glTemplates' in button.dataset) toggleStrip();
    });
    svg.addEventListener('pointerdown', onPointerDown);
    svg.addEventListener('pointermove', onPointerMove);
    svg.addEventListener('pointerup', onPointerUp);
    svg.addEventListener('pointercancel', () => { state.drag = null; state.pan = null; pane.classList.remove('panning'); schedule(); });
    svg.addEventListener('wheel', event => { event.preventDefault(); const rect = svg.getBoundingClientRect(); zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, { x: event.clientX - rect.left, y: event.clientY - rect.top }); }, { passive: false });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (!state.open) return; if (!state.userView) state.view = null; schedule(); }).observe(pane);
    if (Hub && typeof Hub.subscribe === 'function')
      ['stage.layout', 'grid.screens', 'lighting'].forEach(path => Hub.subscribe(path, () => { state.dirty = true; if (state.open) schedule(); }, { immediate: false }));
    return true;
  }
  if (!install()) doc.addEventListener('DOMContentLoaded', install, { once: true });
  global.ShowaveGridLights = Object.freeze({ open, close, isOpen: () => state.open, fit: () => { fit(); schedule(); },
    refresh: () => { state.dirty = true; schedule(); }, get live() { return liveReport(); } });
})(window);
