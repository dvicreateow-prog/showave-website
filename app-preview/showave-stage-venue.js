/* SHOWAVE Stage venue builder (showave-stage-phase-c, 2026-11-16)
   ==========================================================================
   Builds the venue around the stage from stage.layout.venue: the main deck
   (modular touring decks, height, apron/round thrust, catwalk, B-stage,
   stairs, downstage floor monitors), an outdoor ground-support roof (truss or
   scaffold towers, hoist drops, pitched/flat skin, PA wings, scrims),
   subwoofer array, an indoor hall (inside-only dollhouse walls), arena stands,
   barrier, FOH riser, optional delay/followspot towers, and instanced crowd.
   Also returns exact structural inventory counts in out.stats.
   Pure geometry: no DOM, no state. Metres, GSL5 axes (x right, y upstage, z up). */
(function installShowaveStageVenue(global) {
  'use strict';
  if (global.ShowaveStageVenue) return;
  const GL = global.ShowaveStageGL, M = GL && GL.Mat4;
  if (!M) return;

  const DECKS = Object.freeze({
    '2x1': { w: 2, d: 1, label: '2 × 1 m touring deck' },
    '8x4': { w: 2.44, d: 1.22, label: '8 × 4 ft deck' },
    '207': { w: 2.07, d: 1.035, label: '2.07 × 1.035 m scaffold deck' }
  });
  const DEFAULTS = Object.freeze({
    type: 'outdoor',
    deck: { module: '2x1', across: 7, deep: 9, height: 1.4, front: 'rect', apron: 3, catwalk: 0, catwalkWidth: 2.2, bstage: 0, stairs: true, monitors: true, skirt: '' },
    roof: { span: 18, depth: 13, height: 10.5, style: 'pitched', system: 'truss', wings: true, wingWidth: 4.2, scrims: true, hoists: true },
    hall: { width: 36, depth: 46, height: 10, walls: true, wallColor: '#bfb7b0' },
    arena: { rows: 14, rise: 0.42, seatColor: '#17458f' },
    audience: { kind: 'standing', count: 1400, depth: 30, barrier: true, foh: true, subs: true, delayTowers: false }
  });
  const MAT = {
    deck: [0.12, 0.12, 0.13], deckAlt: [0.105, 0.105, 0.115], skirt: [0.03, 0.03, 0.035], truss: [0.66, 0.68, 0.72], steel: [0.5, 0.51, 0.54],
    membrane: [0.05, 0.05, 0.055], scrim: [0.025, 0.025, 0.03], barrier: [0.42, 0.43, 0.46], concrete: [0.24, 0.24, 0.25], desk: [0.08, 0.08, 0.085],
    speaker: [0.055, 0.055, 0.06], grill: [0.11, 0.115, 0.125], motor: [0.14, 0.14, 0.16], chair: [0.06, 0.06, 0.07]
  };
  const CLOTHES = [[0.05, 0.05, 0.06], [0.08, 0.09, 0.14], [0.14, 0.04, 0.05], [0.18, 0.18, 0.19], [0.06, 0.1, 0.07], [0.55, 0.55, 0.56], [0.1, 0.07, 0.05], [0.22, 0.12, 0.2],
    [0.7, 0.7, 0.68], [0.62, 0.6, 0.55], [0.03, 0.03, 0.035], [0.5, 0.06, 0.07], [0.62, 0.42, 0.04], [0.05, 0.2, 0.42], [0.07, 0.32, 0.16], [0.45, 0.12, 0.3],
    [0.6, 0.25, 0.05], [0.3, 0.42, 0.55], [0.36, 0.3, 0.2], [0.12, 0.3, 0.32], [0.55, 0.35, 0.4], [0.25, 0.08, 0.4], [0.03, 0.03, 0.035], [0.68, 0.66, 0.6]];
  const rad = d => d * Math.PI / 180;
  const num = (v, f) => Number.isFinite(Number(v)) ? Number(v) : f;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, num(v, a)));

  function normalise(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const pick = (key) => Object.assign({}, DEFAULTS[key], src[key] && typeof src[key] === 'object' ? src[key] : {});
    const type = ['none', 'outdoor', 'indoor', 'arena', 'open'].includes(src.type) ? src.type : 'none';
    /* Parts hidden in the 3D view (kit show-hide, 2026-11-18). View only: the counts and the structure stay whole. */
    const hide = {};
    if (src.hide && typeof src.hide === 'object') Object.keys(src.hide).forEach(key => { if (src.hide[key] === true && /^[a-z]{2,12}$/.test(key)) hide[key] = true; });
    const venue = { type, deck: pick('deck'), roof: pick('roof'), hall: pick('hall'), arena: pick('arena'), audience: pick('audience') };
    if (Object.keys(hide).length) venue.hide = hide;
    return venue;
  }

  function box(out, x, y, z, sx, sy, sz, color, extra) {
    const m = M.identity(); M.translate(m, x, y, z);
    if (extra && extra.rz) M.rotateZ(m, extra.rz);
    if (extra && extra.ry) M.rotateY(m, extra.ry);
    if (extra && extra.rx) M.rotateX(m, extra.rx);
    M.scale(m, sx, sy, sz);
    out.push(Object.assign({ m, color }, extra && extra.inside ? { inside: true } : {}, extra && extra.spec != null ? { spec: extra.spec } : {}));
  }
  function cyl(out, x, y, z, d, h, color, half, rz) {
    const m = M.identity(); M.translate(m, x, y, z); if (rz) M.rotateZ(m, rz); M.scale(m, d, d, h);
    out.push(Object.assign({ m, color }, half ? { half: true } : { cylinder: true }));
  }
  function tube(out, a, b, d, color) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz) || 1e-6;
    const m = M.identity(); M.translate(m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    M.rotateZ(m, Math.atan2(dy, dx)); M.rotateY(m, -Math.atan2(dz, Math.hypot(dx, dy)));
    M.scale(m, len, d, d); out.push({ m, color, spec: 0.7 });
  }
  function truss(out, a, b, s) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return 0;
    const base = M.identity(); M.translate(base, a[0], a[1], a[2]); M.rotateZ(base, Math.atan2(dy, dx)); M.rotateY(base, -Math.atan2(dz, Math.hypot(dx, dy)));
    const c = 0.048, h = s / 2 - c / 2, at = (x, y, z) => M.transformPoint(base, [x, y, z]);
    [[-h, -h], [h, -h], [-h, h], [h, h]].forEach(([y, z]) => tube(out, at(0, y, z), at(len, y, z), c, MAT.truss));
    const n = Math.max(1, Math.round(len / s)), step = len / n;
    for (let i = 0; i < n; i++) {
      const x0 = i * step, x1 = x0 + step, f = i % 2 ? 1 : -1;
      tube(out, at(x0, -h, -h * f), at(x1, -h, h * f), 0.022, MAT.truss); tube(out, at(x0, h, -h * f), at(x1, h, h * f), 0.022, MAT.truss);
      tube(out, at(x0, -h * f, -h), at(x1, h * f, -h), 0.022, MAT.truss); tube(out, at(x0, -h * f, h), at(x1, h * f, h), 0.022, MAT.truss);
    }
    return len;
  }
  function scaffold(out, x0, x1, y0, y1, height, bay, budget) {
    const nx = Math.max(1, Math.round((x1 - x0) / bay)), ny = Math.max(1, Math.round((y1 - y0) / bay)), lifts = Math.max(1, Math.round(height / 2));
    const sx = (x1 - x0) / nx, sy = (y1 - y0) / ny, lift = height / lifts;
    let used = 0;
    const room = () => used < budget;
    for (let i = 0; i <= nx && room(); i++) for (let j = 0; j <= ny && room(); j++) { cyl(out, x0 + i * sx, y0 + j * sy, 0, 0.05, height, MAT.steel); used++; }
    for (let k = 1; k <= lifts && room(); k++) {
      const z = k * lift;
      for (let j = 0; j <= ny; j++) { tube(out, [x0, y0 + j * sy, z], [x1, y0 + j * sy, z], 0.045, MAT.steel); used++; }
      for (let i = 0; i <= nx; i++) { tube(out, [x0 + i * sx, y0, z], [x0 + i * sx, y1, z], 0.045, MAT.steel); used++; }
    }
    for (let k = 0; k < lifts && room(); k++) for (let i = 0; i < nx; i += 2) {
      tube(out, [x0 + i * sx, y0, k * lift], [x0 + (i + 1) * sx, y0, (k + 1) * lift], 0.04, MAT.steel);
      tube(out, [x0 + i * sx, y1, k * lift], [x0 + (i + 1) * sx, y1, (k + 1) * lift], 0.04, MAT.steel); used += 2;
    }
    return used;
  }

  function build(raw, options) {
    const v = normalise(raw), opts = options || {}, colour = opts.colour || (() => null);
    const out = {
      solids: [], picks: [], crowd: [], surfaces: [], frontY: 0, foh: null, bounds: null, sky: v.type !== 'indoor', type: v.type, venue: v,
      stats: { deckCount: 0, moduleLabel: '', deckAreaSqm: 0, barrierCount: 0, towerCount: 0, trussMeters: 0, scaffoldParts: 0, subCount: 0, monitorCount: 0, chairCount: 0 }
    };
    if (v.type === 'none') return out;
    const s = out.solids, deck = v.deck, module = DECKS[deck.module] || DECKS['2x1'];
    /* Every solid carries the part it belongs to, so the Stage can leave a hidden part out of the picture. */
    let tagged = 0;
    const tag = part => { for (let i = tagged; i < s.length; i++) s[i].part = part; tagged = s.length; };
    const across = Math.round(clamp(deck.across, 1, 30)), deep = Math.round(clamp(deck.deep, 1, 30)), H = clamp(deck.height, 0.2, 3);
    const W = across * module.w, D = deep * module.d, x0 = -W / 2, y0 = -D / 2, skirt = colour(deck.skirt) || MAT.skirt;
    out.stats.deckCount = across * deep;
    out.stats.moduleLabel = module.label;
    let area = W * D;
    if (across * deep <= 600) {
      for (let i = 0; i < across; i++) for (let j = 0; j < deep; j++)
        box(s, x0 + (i + 0.5) * module.w, y0 + (j + 0.5) * module.d, H - 0.04, module.w - 0.012, module.d - 0.012, 0.08, (i + j) % 2 ? MAT.deck : MAT.deckAlt, { spec: 0.55 });
    } else box(s, 0, 0, H - 0.04, W, D, 0.08, MAT.deck, { spec: 0.55 });
    box(s, 0, 0, (H - 0.08) / 2, W - 0.04, D - 0.04, H - 0.08, MAT.skirt, { spec: 0.15 });
    box(s, 0, y0 + 0.006, (H - 0.08) / 2, W, 0.012, H - 0.08, skirt, { spec: 0.2 });
    box(s, x0 + 0.006, 0, (H - 0.08) / 2, 0.012, D, H - 0.08, skirt, { spec: 0.2 }); box(s, -x0 - 0.006, 0, (H - 0.08) / 2, 0.012, D, H - 0.08, skirt, { spec: 0.2 });
    out.surfaces.push({ x0, x1: -x0, y0, y1: -y0, z: H, name: 'Main deck' });
    out.picks.push({ id: 'venue:deck', m: (() => { const m = M.identity(); M.translate(m, 0, 0, H / 2); M.scale(m, W, D, H); return m; })(), priority: -1 });
    let front = y0;
    if (deck.front === 'apron' || deck.front === 'round') {
      const r = clamp(deck.apron, 1, Math.max(1, W / 2));
      const cy = deck.front === 'apron' ? y0 : y0 - r * 0.45;
      cyl(s, 0, cy, 0, r * 2, H - 0.08, skirt, deck.front === 'apron', deck.front === 'apron' ? Math.PI : 0);
      cyl(s, 0, cy, H - 0.08, r * 2, 0.08, MAT.deck, deck.front === 'apron', deck.front === 'apron' ? Math.PI : 0);
      front = cy - r;
      area += deck.front === 'apron' ? 0.5 * Math.PI * r * r : Math.PI * r * r;
      out.surfaces.push({ x0: -r, x1: r, y0: cy - r, y1: cy + (deck.front === 'round' ? r : 0), z: H, name: 'Apron' });
    }
    const walk = clamp(deck.catwalk, 0, 40), cw = clamp(deck.catwalkWidth, 1, 6), bd = clamp(deck.bstage, 0, 14);
    if (walk > 0) {
      box(s, 0, front - walk / 2 + 0.02, (H - 0.08) / 2, cw, walk + 0.04, H - 0.08, skirt, { spec: 0.2 });
      box(s, 0, front - walk / 2 + 0.02, H - 0.04, cw, walk + 0.04, 0.08, MAT.deck, { spec: 0.55 });
      area += cw * walk;
      out.surfaces.push({ x0: -cw / 2, x1: cw / 2, y0: front - walk, y1: front, z: H, name: 'Catwalk' });
      front -= walk;
    }
    if (bd > 0) {
      const cy = front - bd / 2 + (walk > 0 ? 0.3 : 0);
      cyl(s, 0, cy, 0, bd, H - 0.08, skirt); cyl(s, 0, cy, H - 0.08, bd, 0.08, MAT.deck);
      area += Math.PI * (bd / 2) * (bd / 2);
      out.surfaces.push({ x0: -bd / 2, x1: bd / 2, y0: cy - bd / 2, y1: cy + bd / 2, z: H, name: 'B-stage' });
      front = cy - bd / 2;
    }
    out.stats.deckAreaSqm = +area.toFixed(1);
    tag('deck');
    if (deck.stairs) [-1, 1].forEach(side => {
      const steps = Math.max(2, Math.round(H / 0.19)), run = steps * 0.28, edge = side * W / 2, sy = y0 + Math.min(1.4, D / 3);
      for (let k = 0; k < steps; k++) { const top = H * (k + 1) / steps; box(s, edge + side * (run - (k + 0.5) * 0.28), sy, top / 2, 0.28, 1.2, top, k % 2 ? MAT.deck : MAT.deckAlt, { spec: 0.4 }); }
    });
    tag('stairs');
    if (deck.monitors !== false && W >= 4) {
      const nMon = Math.max(2, Math.min(8, Math.floor((W - 1.5) / 1.8)));
      const span = Math.min(W - 1.8, (nMon - 1) * 1.7);
      for (let i = 0; i < nMon; i++) {
        const mx = nMon === 1 ? 0 : -span / 2 + span * i / (nMon - 1);
        box(s, mx, y0 + 0.45, H + 0.16, 0.56, 0.4, 0.32, MAT.speaker, { rx: rad(28), spec: 0.3 });
        box(s, mx, y0 + 0.56, H + 0.22, 0.5, 0.02, 0.26, MAT.grill, { rx: rad(28), spec: 0.5 });
      }
      out.stats.monitorCount = nMon;
    }
    tag('monitors');
    out.frontY = front;

    /* Venue shell. */
    const back = -y0;
    if (v.type === 'outdoor') {
      const r = v.roof, span = clamp(r.span, Math.min(W, 8), 40), depth = clamp(r.depth, 6, 30), RH = clamp(r.height, H + 4, 22);
      const ry1 = back + 0.8, ry0 = ry1 - depth, px = span / 2 + 0.35;
      let trussM = 0, scaf = 0;
      if (r.system === 'scaffold') {
        scaf += scaffold(s, -px - 2.07, -px, ry0, ry1, RH, 2.07, 900); scaf += scaffold(s, px, px + 2.07, ry0, ry1, RH, 2.07, 900);
        out.stats.towerCount += 2;
      } else {
        [[-px, ry0], [px, ry0], [-px, ry1], [px, ry1]].forEach(([x, y]) => {
          trussM += truss(s, [x, y, 0], [x, y, RH], 0.52);
          box(s, x, y, 0.02, 1.2, 1.2, 0.04, MAT.steel, { spec: 0.6 });
          if (r.hoists !== false) box(s, x, y, RH + 0.16, 0.36, 0.36, 0.32, MAT.motor, { spec: 0.5 });
        });
        out.stats.towerCount += 4;
      }
      [[[-px, ry0, RH], [px, ry0, RH]], [[-px, ry1, RH], [px, ry1, RH]], [[-px, ry0, RH], [-px, ry1, RH]], [[px, ry0, RH], [px, ry1, RH]],
        [[-px, ry0 + depth / 3, RH], [px, ry0 + depth / 3, RH]], [[-px, ry0 + depth * 2 / 3, RH], [px, ry0 + depth * 2 / 3, RH]]].forEach(([a, b]) => {
        trussM += truss(s, a, b, 0.52);
      });
      tag('roof');
      const ridge = RH + 0.6 + span * 0.11;
      if (r.style === 'pitched') [-1, 1].forEach(side => {
        const run = Math.hypot(px + 0.6, ridge - RH - 0.3), tilt = Math.atan2(ridge - RH - 0.3, px + 0.6);
        box(s, side * (px + 0.6) / 2, (ry0 + ry1) / 2, (RH + 0.3 + ridge) / 2, run, depth + 1.2, 0.06, MAT.membrane, { ry: side * tilt, spec: 0.18 });
      });
      else if (r.style === 'flat') box(s, 0, (ry0 + ry1) / 2, RH + 0.75, span + 1.4, depth + 1.2, 0.08, MAT.membrane, { spec: 0.18 });
      tag('cover');
      if (r.scrims) {
        box(s, 0, ry1 - 0.15, (H + RH) / 2, span, 0.03, RH - H, MAT.scrim, { spec: 0.08 });
        [-1, 1].forEach(side => box(s, side * (px + 0.2), (ry0 + ry1) / 2 + depth * 0.15, RH / 2, 0.03, depth * 0.7, RH, MAT.scrim, { spec: 0.08 }));
      }
      tag('scrims');
      if (r.wings) [-1, 1].forEach(side => {
        const ww = clamp(r.wingWidth, 2, 10), wx0 = side > 0 ? px + 0.8 : -px - 0.8 - ww, wy0 = ry0 - 1.5;
        scaf += scaffold(s, wx0, wx0 + ww, wy0, wy0 + 3.1, RH * 0.82, 2.07, 500);
        box(s, wx0 + ww / 2, wy0 - 0.05, RH * 0.41, ww + 0.1, 0.03, RH * 0.82, MAT.scrim, { spec: 0.08 });
      });
      tag('wings');
      out.stats.trussMeters = Math.round(trussM);
      out.stats.scaffoldParts = scaf;
      out.bounds = { x0: -px - 12, x1: px + 12, y0: front - 40, y1: ry1 + 4 };
    } else if (v.type === 'indoor') {
      const hall = v.hall, hw = clamp(hall.width, Math.max(W + 4, 12), 120), hd = clamp(hall.depth, 12, 160), hh = clamp(hall.height, Math.max(H + 3, 4), 40);
      const hy1 = back + 3, hy0 = hy1 - hd;
      if (hall.walls !== false) box(s, 0, (hy0 + hy1) / 2, hh / 2 - 0.06, hw, hd, hh + 0.12, colour(hall.wallColor) || [0.3, 0.3, 0.32], { inside: true, spec: 0.15 });
      tag('hall');
      out.bounds = { x0: -hw / 2, x1: hw / 2, y0: hy0, y1: hy1 };
    } else if (v.type === 'arena') {
      const a = v.arena, rows = Math.round(clamp(a.rows, 2, 40)), rise = clamp(a.rise, 0.2, 0.8), depthAud = clamp(v.audience.depth, 10, 120);
      const fw = Math.max(W + 16, 34), fy1 = front - 2, fy0 = fy1 - depthAud, seat = colour(a.seatColor) || [0.1, 0.18, 0.4];
      for (let k = 0; k < rows; k++) {
        const z = (k + 1) * rise, d = 0.85;
        box(s, -fw / 2 - (k + 0.5) * d, (fy0 + fy1) / 2 + 2, z / 2, d, depthAud + 4 + k * 1.2, z, k % 2 ? MAT.concrete : seat, { spec: 0.2 });
        box(s, fw / 2 + (k + 0.5) * d, (fy0 + fy1) / 2 + 2, z / 2, d, depthAud + 4 + k * 1.2, z, k % 2 ? MAT.concrete : seat, { spec: 0.2 });
        box(s, 0, fy0 - (k + 0.5) * d, z / 2, fw + k * 1.7, d, z, k % 2 ? MAT.concrete : seat, { spec: 0.2 });
        if (v.audience.kind !== 'none') {
          const people = [];
          for (let x = -fw / 2 + 1; x < fw / 2 - 1; x += 0.65) people.push([x, fy0 - (k + 0.5) * d, z]);
          for (let y = fy0 + 1; y < fy1 + 4; y += 0.65) { people.push([-fw / 2 - (k + 0.5) * d, y, z]); people.push([fw / 2 + (k + 0.5) * d, y, z]); }
          people.forEach(([x, y, zz], i) => { if ((i * 7919 + k * 104729) % 10 < 7) out.crowd.push(person(x, y, zz - 0.42, 0.95, i + k * 1000, true)); });
        }
      }
      tag('stands');
      out.bounds = { x0: -fw / 2 - rows, x1: fw / 2 + rows, y0: fy0 - rows, y1: back + 4 };
    } else out.bounds = { x0: -W / 2 - 15, x1: W / 2 + 15, y0: front - 40, y1: back + 6 };

    /* Subwoofers along downstage edge (under/beside deck), Barrier, FOH, Delay Towers, Audience. */
    const aud = v.audience, ay1 = front - 2.2, ay0 = ay1 - clamp(aud.depth, 6, 120), aw = Math.max(W + 6, 16);
    if (aud.subs !== false) {
      const subSpan = Math.min(W, 14), nSubs = Math.max(2, Math.min(8, Math.floor(subSpan / 1.8) * 2));
      for (let i = 0; i < nSubs; i++) {
        const sx = nSubs === 1 ? 0 : -subSpan / 2 + 0.6 + (subSpan - 1.2) * i / (nSubs - 1);
        box(s, sx, y0 - 0.45, 0.3, 1.15, 0.8, 0.6, MAT.speaker, { spec: 0.28 });
        box(s, sx, y0 - 0.86, 0.3, 1.05, 0.02, 0.5, MAT.grill, { spec: 0.45 });
      }
      out.stats.subCount = nSubs;
    }
    tag('subs');
    if (aud.barrier) {
      let bc = 0;
      for (let x = -aw / 2; x < aw / 2 - 0.2; x += 1.2) { box(s, x + 0.6, front - 1.4, 0.6, 1.16, 0.08, 1.2, MAT.barrier, { spec: 0.5 }); bc++; }
      out.stats.barrierCount = bc;
    }
    tag('barrier');
    if (aud.foh) {
      const fy = ay1 - (ay1 - ay0) * 0.62;
      box(s, 0, fy, 0.22, 5, 3.6, 0.44, MAT.deck, { spec: 0.4 }); box(s, 0, fy - 0.6, 0.44 + 0.45, 3.4, 0.9, 0.9, MAT.desk, { spec: 0.35 });
      out.foh = { x: 0, y: fy, z: 0.44 };
      out.surfaces.push({ x0: -2.5, x1: 2.5, y0: fy - 1.8, y1: fy + 1.8, z: 0.44, name: 'FOH riser' });
    }
    tag('foh');
    if (aud.delayTowers) {
      const dy = ay1 - (ay1 - ay0) * 0.56, dx = aw * 0.46;
      [-dx, dx].forEach(x => {
        out.stats.trussMeters += Math.round(truss(s, [x, dy, 0], [x, dy, 8.2], 0.4));
        box(s, x, dy, 0.02, 1.1, 1.1, 0.04, MAT.steel, { spec: 0.6 });
        box(s, x, dy + 0.45, 7.2, 0.95, 0.55, 1.4, MAT.speaker, { rx: rad(-10), spec: 0.3 });
      });
      out.stats.towerCount += 2;
    }
    tag('delay');
    if (aud.kind !== 'none' && v.type !== 'arena') {
      const n = Math.round(clamp(aud.count, 0, 6000)), seated = aud.kind === 'seated' || (v.type === 'indoor' && aud.kind === 'seated');
      const areaAud = aw * (ay1 - ay0), spacing = Math.sqrt(areaAud / Math.max(1, n));
      let i = 0;
      for (let y = ay1 - spacing / 2; y > ay0 && i < n; y -= seated ? Math.max(0.9, spacing) : spacing)
        for (let x = -aw / 2 + spacing / 2; x < aw / 2 && i < n; x += seated ? 0.6 : spacing) {
          if (out.foh && Math.abs(x) < 3.2 && Math.abs(y - out.foh.y) < 2.6) continue;
          const jx = seated ? 0 : (hash(i, 1) - 0.5) * spacing * 0.7, jy = seated ? 0 : (hash(i, 2) - 0.5) * spacing * 0.7;
          out.crowd.push(person(x + jx, y + jy, seated ? -0.42 : 0, 0.92 + hash(i, 3) * 0.16, i, seated));
          if (seated) { chair(s, x, y, 0); out.stats.chairCount++; }
          i++;
        }
    }
    tag('chairs');
    /* The parts this venue has, in list order, for the Stage's show and hide rows. */
    const PARTS = [['deck', 'Main stage deck'], ['stairs', 'Deck stairs'], ['monitors', 'Floor monitors'], ['roof', v.roof.system === 'scaffold' ? 'Roof on scaffold towers' : 'Roof truss and towers'],
      ['cover', 'Roof cover'], ['scrims', 'Scrims'], ['wings', 'PA wings'], ['hall', 'Hall walls and ceiling'], ['stands', 'Arena stands'], ['subs', 'Subwoofers'], ['barrier', 'Crowd barrier'],
      ['foh', 'FOH riser'], ['delay', 'Delay towers'], ['chairs', 'Chairs']];
    const counts = {};
    s.forEach(solid => { counts[solid.part] = (counts[solid.part] || 0) + 1; });
    out.parts = PARTS.filter(([key]) => counts[key]).map(([key, label]) => ({ key, label }));
    if (out.crowd.length) out.parts.push({ key: 'audience', label: 'Audience', meta: out.crowd.length.toLocaleString('en-GB') + ' people' });
    return out;
  }
  function hash(a, b) { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); }
  /* The rear uprights carry the backrest and the front legs meet the cushion. */
  function chair(out, x, y, z) {
    const yaw = Math.atan2(x, -y), bx = Math.sin(yaw) * 0.2, by = -Math.cos(yaw) * 0.2;
    box(out, x, y, z + 0.4, 0.44, 0.44, 0.04, MAT.chair, { rz: yaw, spec: 0.2 });
    box(out, x + bx, y + by, z + 0.73, 0.42, 0.045, 0.26, MAT.chair, { rz: yaw, spec: 0.2 });
    for (const side of [-0.18, 0.18]) for (const depth of [-0.20, 0.17]) {
      const height = depth < 0 ? 0.73 : 0.39;
      const px = x + side * Math.cos(yaw) - depth * Math.sin(yaw);
      const py = y + side * Math.sin(yaw) + depth * Math.cos(yaw);
      box(out, px, py, z + height / 2, 0.025, 0.025, height, MAT.motor, { rz: yaw, spec: 0.55 });
    }
  }
  function person(x, y, z, scale, seed, seated) {
    return { pos: [x, y, z], scale, color: CLOTHES[Math.floor(hash(seed, 9) * CLOTHES.length)], phase: hash(seed, 5), yaw: Math.atan2(x, -y), seed: hash(seed, 11), seated: !!seated };
  }

  global.ShowaveStageVenue = Object.freeze({ build, normalise, DEFAULTS, DECKS });
})(typeof window !== 'undefined' ? window : globalThis);
