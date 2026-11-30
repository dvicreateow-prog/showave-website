/* GSL5 fixture preview in 3D (showave-gsl5-preview-3d, 2026-11-15)
   ==========================================================================
   The user found GSL5's flat 2D light previews ugly. This draws the same look
   on the Stage workspace's WebGL2 renderer: the fixture hung from a short truss
   in a dark studio, its real emitter colours, a beam through haze, the pool on
   the floor and the spill on a backdrop. Moving heads aim by their pan/tilt
   values, bars and matrices light cell by cell, strobes flash at the rate the
   profile states.

   GSL5's preview rules still hold: every lit quantity comes from attribute
   values (ShowaveGSL5Preview.evaluateLook / presetValues); the only clock is
   the strobe phase; without effects the picture is still. Beam angles are
   indicative (profiles do not state them) and the label says so.

   It wraps ShowaveGSL5Preview, so the personality library, the builder and the
   SHOWAVE preview monitor all use it without changes. One shared offscreen GPU
   canvas renders and is copied into each 2D preview (GPU to GPU, no readback).
   Without WebGL2 the original 2D drawing is used.
   2026-11-26: a moving head whose personality has a real 3D model (showave-fixture-models.js, DVI's exact masters)
   is drawn as that model, yoke and head turned by pan and tilt, the beam leaving its lens. Others are unchanged. */
(function installGSL5Preview3D(global) {
  'use strict';
  const base = global.ShowaveGSL5Preview, GL = global.ShowaveStageGL, doc = global.document;
  if (!base || !GL || base.renderer3d || !doc) return;
  const M = GL.Mat4;
  const num = (v, f) => Number.isFinite(Number(v)) ? Number(v) : f;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, num(v, a)));
  const rad = d => d * Math.PI / 180;
  let renderer = null, glCanvas = null, broken = false, staticKey = '';

  function ensure() {
    if (broken) return null;
    if (renderer) return renderer;
    try {
      glCanvas = doc.createElement('canvas');
      renderer = GL.create(glCanvas, { preserveDrawingBuffer: true, onContextLost: () => { staticKey = ''; }, onContextRestored: () => { staticKey = ''; } });
    } catch (_) { renderer = null; }
    if (!renderer) broken = true;
    return renderer;
  }

  /* ---- theme: the studio is a dark room in every theme (as in the 2D preview); text tokens are contrast-checked. */
  const probe = doc.createElement('canvas'); probe.width = probe.height = 1;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  function rgbOf(value, fallback) {
    if (!value || !pctx) return fallback;
    try { pctx.clearRect(0, 0, 1, 1); pctx.fillStyle = '#000'; pctx.fillStyle = value; pctx.fillRect(0, 0, 1, 1); const d = pctx.getImageData(0, 0, 1, 1).data; return [d[0] / 255, d[1] / 255, d[2] / 255]; }
    catch (_) { return fallback; }
  }
  const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  function theme() {
    const style = global.getComputedStyle(doc.documentElement), token = names => { for (const n of names) { const v = style.getPropertyValue(n).trim(); if (v) return v; } return ''; };
    let room = rgbOf(token(['--content-black', '--inset']), [0.02, 0.02, 0.025]); if (lum(room) > 0.12) room = room.map(c => c * 0.08);
    const pick = (first, second) => { const a = token(first); if (lum(rgbOf(a, [1, 1, 1])) > 0.45) return a; const b = token(second); return b && lum(rgbOf(b, [0, 0, 0])) > 0.45 ? b : a || 'CanvasText'; };
    return { room, text: pick(['--txt-hi', '--txt'], ['--panel', '--inset']), dim: pick(['--txt-dim', '--txt'], ['--line2', '--panel']), accent: token(['--color-accent']) || 'Highlight', warn: token(['--state-warn', '--amber']) || 'Highlight' };
  }

  /* ---- what kind of light this personality is */
  const EMITTING = ['red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cold-white', 'warm-white', 'cyan', 'magenta', 'yellow', 'cct', 'dimmer', 'intensity'];
  function classify(profile) {
    const ch = (profile && profile.channels) || [], sem = new Set(ch.map(c => String(c.semantic || c.attribute)));
    const cells = base.cells(profile), ys = new Set(cells.map(c => num(c.y, 0)));
    const name = `${profile && profile.name || ''} ${profile && profile.source && profile.source.category || ''}`;
    const emits = EMITTING.some(s => sem.has(s));
    if (/laser/i.test(name) || sem.has('pattern')) return { kind: 'laser', cells };
    if (sem.has('pan') || sem.has('tilt')) return { kind: 'mover', cells, deg: /beam/i.test(name) ? 4 : /spot|profile|hybrid/i.test(name) ? 13 : 22, zoom: sem.has('zoom') };
    if (cells.length >= 4 && ys.size >= 2) return { kind: 'matrix', cells, rows: ys.size, cols: new Set(cells.map(c => num(c.x, 0))).size };
    if (cells.length >= 2) return /blinder/i.test(name) ? { kind: 'matrix', cells, rows: 1, cols: cells.length } : { kind: 'bar', cells };
    if (/strobe/i.test(name)) return { kind: 'strobe', cells };
    if (emits) return { kind: 'par', cells, deg: /fresnel|wash/i.test(name) ? 40 : 25 };
    return { kind: 'device', cells };
  }

  /* ---- scene pieces */
  const MAT = { floor: [0.07, 0.07, 0.08], wall: [0.09, 0.09, 0.1], truss: [0.62, 0.64, 0.68], body: [0.08, 0.08, 0.09], yoke: [0.13, 0.13, 0.14], lens: [0.02, 0.02, 0.02] };
  function box(list, base0, x, y, z, sx, sy, sz, color, extra) {
    const m = new Float32Array(base0); M.translate(m, x, y, z);
    if (extra && extra.rz) M.rotateZ(m, extra.rz); if (extra && extra.ry) M.rotateY(m, extra.ry); if (extra && extra.rx) M.rotateX(m, extra.rx);
    M.scale(m, sx, sy, sz); list.push(Object.assign({ m, color }, extra && extra.emit ? { emit: extra.emit } : {}));
  }
  function cyl(list, base0, x, y, z, d, h, color, extra) {
    const m = new Float32Array(base0); M.translate(m, x, y, z); if (extra && extra.rx) M.rotateX(m, extra.rx); M.scale(m, d, d, h);
    list.push(Object.assign({ cylinder: true, m, color }, extra && extra.emit ? { emit: extra.emit } : {}));
  }
  function studio(count) { // floor, backdrop and a truss piece wide enough for the fixtures shown
    const I = M.identity(), solids = [], span = Math.max(2.4, count * 0.75 + 0.8);
    box(solids, I, 0, 0, -0.05, 40, 40, 0.1, MAT.floor);
    box(solids, I, 0, 3.2, 3, 30, 0.1, 6, MAT.wall);
    const c = 0.045, s = 0.29, h = s / 2 - c / 2, z = 3.75;
    [[-h, -h], [h, -h], [-h, h], [h, h]].forEach(([y, dz]) => box(solids, I, 0, y, z + dz, span, c, c, MAT.truss));
    const n = Math.round(span / s);
    for (let i = 0; i < n; i++) { const x = -span / 2 + (i + 0.5) * span / n, f = i % 2 ? 1 : -1; [-h, h].forEach(y => box(solids, I, x, y, z, Math.hypot(span / n, s), 0.02, 0.02, MAT.truss, { ry: -Math.atan2((s - c) * f, span / n) })); }
    return { solids, grid: new Float32Array(0) };
  }
  const aimFrame = (x, y, z, dir) => { // local +z onto dir
    const m = M.identity(); M.translate(m, x, y, z);
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1, d = [dir[0] / l, dir[1] / l, dir[2] / l];
    M.rotateZ(m, Math.atan2(d[1], d[0])); M.rotateY(m, Math.acos(clamp(d[2], -1, 1))); return m;
  };
  const lens = (m, z) => { const a = M.transformPoint(m, [0, 0, z]), b = M.transformPoint(m, [0, 0, z + 1]); return [a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]]]; };
  const toFloor = (apex, dir) => dir[2] < -0.02 ? clamp((apex[2] - 0.01) / -dir[2], 0.4, 30) : 14;

  /* One fixture: bodies, emitters, beams, glows and the spot light that pools on the floor. */
  function fixture(out, info, look, x, gate) {
    const em = look && look.emitters || [], col = e => e ? [e.r, e.g, e.b] : [0, 0, 0], lev = e => e ? clamp(e.level, 0, 1) * gate : 0;
    const hangZ = 3.6;
    if (info.kind === 'mover') {
      const beam = look && look.beam || { pan: 0.5, tilt: 0.5 }, travel = look && look.beam && look.beam.travel || {};
      const pan = rad((num(beam.pan, 0.5) - 0.5) * (travel.pan || 540)), tilt = rad((num(beam.tilt, 0.5) - 0.5) * (travel.tilt || 270));
      const baseM = M.identity(); M.translate(baseM, x, 0, hangZ); M.rotateX(baseM, Math.PI);
      const e = em[0], l = lev(e), c = col(e);
      let beamFrom;
      if (info.rig) { // the real model, hung with its control panel towards the camera; positive tilt then swings towards the camera, as the generic head does
        const frame = new Float32Array(baseM); M.rotateZ(frame, Math.PI);
        const placed = global.ShowaveFixtureModels.place(out.solids, renderer, info.rig, frame, pan, tilt, { color: c, level: l });
        beamFrom = [placed.apex, placed.dir];
      } else {
        box(out.solids, baseM, 0, 0, 0.06, 0.38, 0.3, 0.12, MAT.body);
        const yoke = new Float32Array(baseM); M.rotateZ(yoke, pan);
        box(out.solids, yoke, 0, 0, 0.135, 0.36, 0.1, 0.03, MAT.yoke); box(out.solids, yoke, -0.17, 0, 0.27, 0.035, 0.1, 0.28, MAT.yoke); box(out.solids, yoke, 0.17, 0, 0.27, 0.035, 0.1, 0.28, MAT.yoke);
        const head = new Float32Array(yoke); M.translate(head, 0, 0, 0.33); M.rotateX(head, -tilt);
        cyl(out.solids, head, 0, 0, -0.15, 0.27, 0.33, MAT.body);
        cyl(out.solids, head, 0, 0, 0.18, 0.22, 0.012, MAT.lens, { emit: [c[0], c[1], c[2], l * 2.2] });
        beamFrom = lens(head, 0.19);
      }
      if (l > 0.003) {
        let deg = info.deg;
        if (info.zoom && look.beam && look.beam.zoom != null) deg = 6 + 36 * clamp(look.beam.zoom, 0, 1);
        if (look.beam && look.beam.iris != null) deg *= 0.4 + 0.6 * clamp(look.beam.iris, 0, 1);
        const frost = look.beam && look.beam.frost != null ? clamp(look.beam.frost, 0, 1) : 0;
        deg *= 1 + frost * 0.7;
        const gobo = look.beam && look.beam.gobo > 0.08 ? 1 + Math.floor(look.beam.gobo * 4.99) % 5 : 0;
        const goboRot = (look.beam && look.beam.goboRotation || 0) * Math.PI * 2;
        const prismOn = !!(look.beam && look.beam.prism > 0.15);
        const facets = prismOn ? (look.beam.prism > 0.6 ? 6 : 3) : 1;
        const prismRot = (look.beam && look.beam.prismRotation || 0) * Math.PI * 2;
        const [apex, dir] = beamFrom;
        out.glows.push({ pos: apex, size: 0.44, color: c, intensity: l * 1.1 });
        if (facets > 1) {
          const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1, nd = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
          const ax = Math.abs(nd[2]) < 0.94 ? [0, 0, 1] : [1, 0, 0];
          let ux = nd[1] * ax[2] - nd[2] * ax[1], uy = nd[2] * ax[0] - nd[0] * ax[2], uz = nd[0] * ax[1] - nd[1] * ax[0];
          const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
          const vx = nd[1] * uz - nd[2] * uy, vy = nd[2] * ux - nd[0] * uz, vz = nd[0] * uy - nd[1] * ux;
          const spread = rad(11);
          for (let f = 0; f < facets; f++) {
            const a = prismRot + f / facets * Math.PI * 2;
            const s = Math.sin(spread), ca = Math.cos(a), sa = Math.sin(a);
            const fdir = [nd[0] + (ux * ca + vx * sa) * s, nd[1] + (uy * ca + vy * sa) * s, nd[2] + (uz * ca + vz * sa) * s];
            out.beams.push({ apex, dir: fdir, length: toFloor(apex, fdir), tanHalf: Math.tan(rad(deg * 0.34)), color: c, intensity: l * (1.25 / Math.sqrt(facets)), gobo, goboRot, frost });
            out.lights.push({ pos: apex, dir: fdir, cosOuter: Math.cos(rad(deg * 0.42)), cosInner: Math.cos(rad(deg * 0.2)), color: c, intensity: l * (14 / facets), falloff: 0.03, gobo, goboRot, frost });
          }
        } else {
          out.beams.push({ apex, dir, length: toFloor(apex, dir), tanHalf: Math.tan(rad(deg / 2)), color: c, intensity: l * 1.3, gobo, goboRot, frost });
          out.lights.push({ pos: apex, dir, cosOuter: Math.cos(rad(deg * 0.6)), cosInner: Math.cos(rad(deg * 0.28)), color: c, intensity: l * 16, falloff: 0.03, gobo, goboRot, frost });
        }
      }
    } else if (info.kind === 'bar' || info.kind === 'matrix') {
      const matrix = info.kind === 'matrix', cols = matrix ? info.cols : Math.max(1, info.cells.length), rows = matrix ? info.rows : 1, pitch = matrix ? Math.min(0.28, 1.6 / cols) : Math.min(0.13, 1.3 / cols);
      const frame = matrix ? aimFrame(x, -0.2, 2.75, [0, -1, -0.15]) : aimFrame(x, 0, hangZ - 0.25, [0, 0.35, -1]);
      box(out.solids, frame, 0, 0, -0.05, cols * pitch + 0.06, rows * pitch + 0.06, 0.09, MAT.body);
      let sum = 0; const tot = [0, 0, 0];
      info.cells.slice(0, 256).forEach((cell, k) => {
        const e = em.find(item => item.id === cell.id) || em[k], l = lev(e), c = col(e);
        const cx = matrix ? (num(cell.x, 0) - (cols - 1) / 2) * pitch : (k - (cols - 1) / 2) * pitch, cy = matrix ? ((rows - 1) / 2 - num(cell.y, 0)) * pitch : 0;
        box(out.solids, frame, cx, cy, 0, pitch * 0.72, pitch * 0.72, 0.012, MAT.lens, { emit: [c[0], c[1], c[2], l * 2.4] });
        if (l > 0.003) {
          const p = M.transformPoint(frame, [cx, cy, 0.02]), q = M.transformPoint(frame, [cx, cy, 1.02]), d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
          out.glows.push({ pos: p, size: matrix ? 0.34 : 0.17, color: c, intensity: l * 0.9 });
          if (!matrix) out.beams.push({ apex: p, dir: d, length: toFloor(p, d), tanHalf: Math.tan(rad(12)), color: c, intensity: l * 0.45 });
          sum += l; tot[0] += c[0] * l; tot[1] += c[1] * l; tot[2] += c[2] * l;
        }
      });
      if (sum > 0.01) { const p = M.transformPoint(frame, [0, 0, 0.05]), q = M.transformPoint(frame, [0, 0, 1.05]); out.lights.push({ pos: p, dir: [q[0] - p[0], q[1] - p[1], q[2] - p[2]], cosOuter: Math.cos(rad(matrix ? 60 : 30)), cosInner: Math.cos(rad(matrix ? 25 : 12)), color: tot.map(v => v / sum), intensity: sum * 1.6, falloff: 0.04 }); }
    } else if (info.kind === 'laser') {
      const m = aimFrame(x, 0, hangZ - 0.2, [0, -1, -0.25]);
      box(out.solids, m, 0, 0, -0.1, 0.3, 0.22, 0.24, MAT.body);
      const e = em[0], l = lev(e), c = e ? col(e) : [0, 0, 0];
      if (l > 0.003) for (let i = -4; i <= 4; i++) { const [apex] = lens(m, 0.03), d = M.transformPoint(m, [i * 0.09, 0, 1]), dir = [d[0] - apex[0], d[1] - apex[1], d[2] - apex[2]]; out.beams.push({ apex, dir, length: 14, tanHalf: 0.004, color: c, intensity: l * 3 }); }
    } else if (info.kind === 'device') {
      const m = M.identity(); M.translate(m, x, 0.4, 0); box(out.solids, m, 0, 0, 0.22, 0.5, 0.4, 0.44, MAT.body);
      box(out.solids, m, 0.15, -0.205, 0.36, 0.05, 0.01, 0.05, MAT.lens, { emit: [0.2, 1, 0.4, em.length ? 1 : 0.4] });
    } else { // PAR, fresnel, strobe: a can (or a strobe box) aimed at the floor just in front of the backdrop
      const strobe = info.kind === 'strobe', aim = [0.15, 0.55, -1], m = aimFrame(x, -0.1, hangZ - 0.25, aim);
      if (strobe) box(out.solids, m, 0, 0, -0.05, 0.42, 0.16, 0.12, MAT.body); else cyl(out.solids, m, 0, 0, -0.13, 0.26, 0.3, MAT.body);
      const e = em[0], l = lev(e), c = col(e);
      if (strobe) box(out.solids, m, 0, 0, 0.012, 0.38, 0.12, 0.012, MAT.lens, { emit: [c[0], c[1], c[2], l * 3] });
      else cyl(out.solids, m, 0, 0, 0.17, 0.22, 0.012, MAT.lens, { emit: [c[0], c[1], c[2], l * 2.2] });
      if (l > 0.003) {
        const [apex, dir] = lens(m, 0.19), deg = strobe ? 80 : info.deg;
        if (!strobe) out.beams.push({ apex, dir, length: toFloor(apex, dir), tanHalf: Math.tan(rad(deg / 2)), color: c, intensity: l });
        out.glows.push({ pos: apex, size: strobe ? 0.6 : 0.4, color: c, intensity: l * (strobe ? 1.4 : 1) });
        out.lights.push({ pos: apex, dir, cosOuter: Math.cos(rad(deg * 0.62)), cosInner: Math.cos(rad(deg * 0.3)), color: c, intensity: l * (strobe ? 20 : 12), falloff: 0.03 });
      }
    }
  }

  /* Capability demo for the personality library and builder (callers that pass no look): attribute values that walk
     the light through what its own channels can do. Colour through its emitters, movers sweep pan/tilt and breathe
     zoom, cells chase, strobes flash in bursts, white-only lights breathe. A clip preview (SHOWAVE) passes its preset
     or live values and is drawn exactly, still. */
  const DEMO_COLOURS = [[1, 0.06, 0.12], [1, 0.55, 0.05], [0.12, 1, 0.3], [0.05, 0.85, 1], [0.15, 0.32, 1], [0.86, 0.12, 1], [1, 1, 1]];
  function paletteAt(p) {
    const n = DEMO_COLOURS.length, i = ((Math.floor(p) % n) + n) % n, k = p - Math.floor(p), s = k * k * (3 - 2 * k), a = DEMO_COLOURS[i], b = DEMO_COLOURS[(i + 1) % n];
    return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
  }
  function demoValues(profile, info, t) {
    const values = base.presetValues(profile, 'full'), ch = profile.channels || [];
    const has = sem => ch.some(c => String(c.semantic || c.attribute) === sem);
    const set = (sem, v) => ch.forEach(c => { if (String(c.semantic || c.attribute) === sem) values[c.attribute] = clamp(v, 0, 1); });
    const cellIndex = new Map(); let next = 0;
    ch.forEach(c => { if (c.cell && c.cell.id && !cellIndex.has(c.cell.id)) cellIndex.set(c.cell.id, next++); });
    const cells = Math.max(1, cellIndex.size);
    ch.forEach(c => {
      const sem = String(c.semantic || c.attribute), cell = c.cell && cellIndex.has(c.cell.id) ? cellIndex.get(c.cell.id) : 0;
      const rgb = cells > 1 ? paletteAt(t * 0.8 + cell * 3 / cells) : paletteAt(t / 2.6), lo = Math.min(...rgb);
      const v = { red: rgb[0], green: rgb[1], blue: rgb[2], white: lo * 0.8, amber: Math.max(0, Math.min(rgb[0], rgb[1] * 1.6) - rgb[2]) * 0.7, uv: Math.max(0, rgb[2] - rgb[1]) * 0.3, cyan: 1 - rgb[0], magenta: 1 - rgb[1], yellow: 1 - rgb[2] }[sem];
      if (v != null) values[c.attribute] = clamp(v, 0, 1);
    });
    const coloured = ['red', 'green', 'blue', 'cyan', 'magenta', 'yellow'].some(has);
    if (info.kind === 'mover') {
      set('pan', 0.5 + 0.1 * Math.sin(t * 0.7)); set('tilt', 0.5 + 0.13 * Math.sin(t * 1.13)); set('zoom', 0.5 + 0.45 * Math.sin(t * 0.5));
      if (has('gobo')) set('gobo', 0.35 + 0.25 * Math.floor((t * 0.25) % 3));
      if (has('gobo-rotation')) set('gobo-rotation', (t * 0.15) % 1);
      if (has('prism')) set('prism', (t % 8) > 4.2 ? 0.75 : 0);
      if (has('prism-rotation')) set('prism-rotation', (t * 0.2) % 1);
    }
    if (info.kind === 'strobe') set(has('dimmer') ? 'dimmer' : 'intensity', (t % 3) < 1.4 ? ((t * 11) % 1 < 0.35 ? 1 : 0) : 0.15);
    else if (!coloured) set(has('dimmer') ? 'dimmer' : 'intensity', 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 1.6)));
    return values;
  }

  function render(profile, width, height, seconds, options) {
    const r = ensure(); if (!r) return null;
    const config = options && typeof options === 'object' ? options : {};
    const info = classify(profile), Models = global.ShowaveFixtureModels;
    if (info.kind === 'mover' && Models) info.rig = Models.rigFor(profile);
    const quantity = Math.max(1, Math.min(512, Math.round(num(config.quantity, 1)))), shown = Math.min(quantity, 6);
    const preset = ['full', 'white', 'blackout', 'home'].includes(config.sourcePreset) ? config.sourcePreset : 'full';
    const demo = !config.values && !config.sourcePreset && config.demo !== false;
    const values = config.values && typeof config.values === 'object' ? config.values : demo ? demoValues(profile, info, num(seconds, 0)) : base.presetValues(profile, preset);
    const look = base.evaluateLook(profile, { values });
    let gate = 1;
    if (look && look.strobe) { const rate = look.strobe.rate > 0 ? look.strobe.rate : 8; gate = (num(seconds, 0) * rate) % 1 < 0.2 ? 1 : 0; }
    const t = theme();
    r.setSize(width, height);
    const key = `${info.kind}:${shown}`;
    if (key !== staticKey) { r.setStatic(studio(shown)); staticKey = key; }
    const out = { solids: [], beams: [], glows: [], lights: [] };
    for (let i = 0; i < shown; i++) fixture(out, info, look, (i - (shown - 1) / 2) * 0.75, gate);
    r.setDynamic(out);
    const aspect = width / Math.max(1, height), wide = aspect > 2.6;
    /* A wide strip (the library's 560 × 150 monitor) frames truss to floor tightly; taller monitors see more of the room. */
    r.setCamera({ eye: wide ? [2.3, -4.9, 2.1] : [2.8, -6.2, 2.3], target: [0, 0.4, wide ? 2.02 : 1.85], up: [0, 0, 1], fov: wide ? 43 : 44, ortho: false });
    r.setEnv({ ambient: [0.09, 0.09, 0.1], sunColor: [0, 0, 0], house: [0, 0, 0], room: t.room, fog: 0.012, exposure: 1.45, haze: 1.05, screenLevel: 1, bloom: 0.6, sky: null, time: num(seconds, 0), bounce: 0 });
    r.render();
    return { look, info, theme: t, quantity, demo };
  }

  function label(ctx, profile, w, h, result, config) {
    const t = result.theme, look = result.look, small = h < 170;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 4;
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillStyle = t.text; ctx.font = `700 ${Math.max(10, Math.min(15, h * 0.075))}px system-ui,sans-serif`;
    ctx.fillText(String(profile.name || profile.id || 'Light').slice(0, 48) + (result.quantity > 1 ? `  ×${result.quantity}` : ''), 10, small ? 18 : 22);
    ctx.fillStyle = t.dim; ctx.font = `500 ${Math.max(8, Math.min(12, h * 0.055))}px system-ui,sans-serif`;
    const cat = profile.source && profile.source.category || 'Fixture';
    ctx.fillText(`${cat}${profile.mode ? ' · ' + profile.mode : ''}${look && look.cells ? ` · ${look.cells} cells` : ''}`.slice(0, 70), 10, small ? 32 : 40);
    ctx.textAlign = 'right'; ctx.fillStyle = t.accent; ctx.font = `700 ${Math.max(9, Math.min(13, h * 0.06))}px ui-monospace,monospace`;
    ctx.fillText(`${Number(profile.footprint) || 1} CH`, w - 10, small ? 18 : 22);
    const notes = [];
    if (result.demo) notes.push('demo of its channels · preview only');
    if (result.info.rig) notes.push('real 3D model');
    if (result.info.kind === 'mover' || result.info.kind === 'par') notes.push('beam angle indicative');
    if (look && look.gaps && [...look.gaps].some(g => /travel/.test(g))) notes.push('pan/tilt travel indicative');
    if (num(config.effectCount, 0) > 0) notes.push(`${config.effectCount} effect${config.effectCount === 1 ? '' : 's'} on the clip`);
    if (notes.length) { ctx.fillStyle = t.dim; ctx.font = `500 ${Math.max(8, Math.min(11, h * 0.05))}px system-ui,sans-serif`; ctx.fillText(notes.join(' · '), w - 10, h - 9); }
    ctx.restore();
  }

  function drawContext(ctx, profile, width, height, seconds, options) {
    const w = Math.max(1, Number(width) || (ctx && ctx.canvas && ctx.canvas.width) || 1), h = Math.max(1, Number(height) || (ctx && ctx.canvas && ctx.canvas.height) || 1);
    if (!ctx || typeof ctx.drawImage !== 'function' || !profile || !((profile.channels || []).length)) return base.drawContext(ctx, profile, width, height, seconds, options);
    let result = null;
    try { result = render(profile, w, h, seconds, options); } catch (_) { broken = true; result = null; }
    if (!result) return base.drawContext(ctx, profile, width, height, seconds, options);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
    ctx.drawImage(glCanvas, 0, 0, w, h);
    ctx.restore();
    label(ctx, profile, w, h, result, options && typeof options === 'object' ? options : {});
    return undefined;
  }
  function draw(canvas, profile, seconds, options) {
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width || canvas.clientWidth || 320), height = Math.max(1, rect.height || canvas.clientHeight || 180);
    const dpr = Math.min(2, global.devicePixelRatio || 1), pw = Math.round(width * dpr), ph = Math.round(height * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    drawContext(canvas.getContext('2d'), profile, pw, ph, seconds, options);
    return true;
  }
  global.ShowaveGSL5Preview = Object.freeze(Object.assign({}, base, { draw, drawContext, draw2D: base.draw, drawContext2D: base.drawContext, renderer3d: true }));
})(typeof window !== 'undefined' ? window : globalThis);
