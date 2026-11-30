/* SHOWAVE fixture models (showave-dvi-fixture-models, 2026-11-26)
   ==========================================================================
   Real 3D models of lighting fixtures for GSL5's 3D preview and SHOWAVE Stage. The models are DVI's exact masters
   of its own equipment, copied from DVI's asset library by tools/sync-dvi-fixture-models.py into
   showave-fixture-models/<SLUG>/ (model.glb + model.web.json), with index.json listing them by GSL5 personality slug
   (the ACME product slug, e.g. "SANA-BEAM"). A personality without a model keeps the generic code-made shape.

   rigFor(profile) answers at once: a ready rig, or null while it loads (or when there is none); callers draw the
   generic shape until then and their next frame picks the model up. onChange(fn) tells callers that draw only on
   change. place() pushes the parts as mesh solids (the renderer's model path) with the yoke turned by pan and the
   head by tilt about the file's own axes, and returns where the beam leaves the lens.

   Angles are the fixture's own, from its home position: pan positive anticlockwise seen from the base's up, tilt
   positive towards the fixture's front (its control panel). Needs ShowaveStageModels.parseGLBRig. Metres.

   Pars and bars of heads (dvi-light-bodies-20261128). A par's file turns its bracket on the clamp or foot as its "Pan"
   node and tilts its body as "Tilt"; aim() gives the two angles that send its beam where the Stage aims the light.
   frame() hangs a file the way its .web.json says: a hung light uses the product's "hung" file where the index has one
   (rigFor(profile, 'hung')), upside down unless its `hang.flip` is false, held at its `hang.point_m`. A bar of heads
   (TORNADO) tilts all its heads together on one Tilt node, keeps its Pan at 0 (`pan.fixed`) and lists every head's
   beam: place() returns them in `beams`. */
(function installShowaveFixtureModels(global) {
  'use strict';
  if (global.ShowaveFixtureModels) return;
  const FOLDER = 'showave-fixture-models/';
  const SLUG = /^[A-Z0-9][A-Z0-9-]{0,63}$/;
  let index = null, indexPending = null;
  const rigs = new Map(), listeners = new Set(), defined = new WeakMap();

  /* ---- 4x4 column-major helpers (kept here so the file has no other dependency) */
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function axisAngle(axis, angle) {
    const l = Math.hypot(axis[0], axis[1], axis[2]) || 1, x = axis[0] / l, y = axis[1] / l, z = axis[2] / l, c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
    return new Float32Array([t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]);
  }
  const point = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  const vector = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]];
  const toStage = v => [Number(v[0]) || 0, -(Number(v[2]) || 0), Number(v[1]) || 0];    // a glTF vector (y up) in the Stage's axes (z up), as parseGLBRig reads files
  const shift = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

  /* ---- personality -> product slug: the ACME index first, then the maker's product page named in the profile */
  function slugOf(profile) {
    if (!profile) return '';
    const acme = global.ShowaveGSL5AcmeIndex, modes = acme && Array.isArray(acme.modes) ? acme.modes : [];
    const mode = profile.id ? modes.find(item => item.id === profile.id) : null;
    let slug = String(mode && mode.product || profile.product || profile.slug || '');
    if (!slug) { const m = /\/item\/([^/?#]+)/i.exec(String(profile.source && profile.source.origin || '')); slug = m ? decodeURIComponent(m[1]) : ''; }
    slug = slug.toUpperCase();
    return SLUG.test(slug) ? slug : '';
  }

  const notify = () => listeners.forEach(fn => { try { fn(); } catch (_) { /* a listener's own problem */ } });
  function loadIndex() {
    if (!indexPending) indexPending = fetch(FOLDER + 'index.json', { cache: 'no-cache' })
      .then(r => r.ok ? r.json() : null)
      .then(doc => { index = doc && doc.models && typeof doc.models === 'object' ? doc.models : {}; notify(); return index; })
      .catch(() => { index = {}; return index; });
    return indexPending;
  }
  async function load(slug, entry, record) {
    try {
      const get = (file, how) => fetch(FOLDER + file, { cache: 'force-cache' }).then(r => { if (!r.ok) throw new Error(`${file} answered ${r.status}`); return r[how](); });
      const [bytes, meta] = await Promise.all([get(entry.glb, 'arrayBuffer'), get(entry.json, 'json')]);
      const rig = global.ShowaveStageModels.parseGLBRig(new Uint8Array(bytes), meta, entry.title || slug);
      rig.slug = slug; rig.title = entry.title || meta.title || slug;
      const mp = meta.moving_parts || {};
      rig.kind = String(mp.kind || 'moving head');
      rig.panFixed = !!(mp.pan && mp.pan.fixed);
      rig.beams = Array.isArray(mp.beams) && mp.beams.length > 1 ? mp.beams.map(b => ({ origin: toStage(b.origin_m || [0, 0, 0]), dir: toStage(b.direction || mp.beam.direction || [0, 1, 0]) })) : null;
      rig.hang = meta.hang ? { flip: meta.hang.flip !== false, point: toStage(meta.hang.point_m || [0, 0, 0]) } : null;
      rig.parts.forEach((part, i) => { part.key = `fixture-model:${slug}:${part.pivot}:${i}`; });
      record.rig = rig; record.state = 'ready';
    } catch (error) {
      record.state = 'failed'; record.error = error;
      if (global.console) console.warn(`SHOWAVE fixture model ${slug} could not be read; the generic shape is drawn.`, error);
    }
    notify();
  }
  function rigFor(profile, pose) {
    if (!global.ShowaveStageModels || !global.ShowaveStageModels.parseGLBRig || typeof fetch !== 'function') return null;
    const slug = slugOf(profile); if (!slug) return null;
    if (!index) { loadIndex(); return null; }
    const top = index[slug]; if (!top || !top.glb || !top.json) return null;
    /* A hung light takes the product's file in its hanging pose where there is one (index entry `hung`). */
    const hung = pose === 'hung' && top.hung && top.hung.glb && top.hung.json;
    const key = hung ? `${slug}@hung` : slug, entry = hung ? Object.assign({ title: top.title }, top.hung) : top;
    let record = rigs.get(key);
    if (!record) { record = { state: 'loading' }; rigs.set(key, record); load(key, entry, record); }
    return record.state === 'ready' ? record.rig : null;
  }
  function hasModel(profile) { const slug = slugOf(profile); return !!(slug && index && index[slug]); }

  /* Pushes the rig's parts into `list` (solids with model keys). base: the fixture's base frame (Z up from the base,
     as the generic moving head's). lamp: { color: [r, g, b], level } lights the light-source part. */
  function place(list, renderer, rig, base, pan, tilt, lamp, spec) {
    let done = defined.get(renderer);
    if (!done) { done = new Set(); defined.set(renderer, done); }
    if (!done.has(rig.slug)) { rig.parts.forEach(p => renderer.defineModel(p.key, p.vertices, p.indices)); done.add(rig.slug); }
    const b = base instanceof Float32Array ? base : new Float32Array(base);
    const panM = mul(mul(b, rig.panRest), axisAngle(rig.panAxis, rig.panSign * (rig.panFixed ? 0 : Number(pan) || 0)));
    const tiltM = mul(mul(panM, rig.tiltRest), axisAngle(rig.tiltAxis, rig.tiltSign * (Number(tilt) || 0)));
    const frames = { base: b, pan: panM, tilt: tiltM }, level = lamp ? Math.max(0, Number(lamp.level) || 0) : 0, c = lamp && lamp.color || [1, 1, 1];
    rig.parts.forEach(part => {
      const solid = { m: frames[part.pivot], color: part.color, model: part.key, spec: spec != null ? spec : part.spec };
      if ((part.lamp || part.glass && part.pivot === 'tilt') && level > 0.003) solid.emit = [c[0], c[1], c[2], level * (part.lamp ? 2.2 : 1.4)];
      else if (part.emit) solid.emit = part.emit;
      list.push(solid);
    });
    const apex = point(tiltM, rig.beamOrigin), dir = vector(tiltM, rig.beamDir);
    const beams = rig.beams ? rig.beams.map(h => ({ apex: point(tiltM, h.origin), dir: vector(tiltM, h.dir) })) : null;
    return { apex, dir, head: tiltM, aperture: rig.aperture, beams };
  }

  /* The pan and tilt (radians, as place() takes them) that send a rig's beam along `dir` (Stage axes) when the rig is
     drawn in `frame`. Read from the file's own axes: the tilt that gives the beam the wanted angle to the pan axis
     (the smaller of the two that do), then the pan that turns it round onto `dir`. */
  function aim(rig, frame, dir) {
    const f = frame instanceof Float32Array ? frame : new Float32Array(frame);
    const want = unit3([f[0] * dir[0] + f[1] * dir[1] + f[2] * dir[2], f[4] * dir[0] + f[5] * dir[1] + f[6] * dir[2], f[8] * dir[0] + f[9] * dir[1] + f[10] * dir[2]]);
    const PT = mul(rig.panRest, rig.tiltRest);
    const Ap = unit3(vector(rig.panRest, rig.panAxis)), At = unit3(vector(PT, rig.tiltAxis)), d0 = unit3(vector(PT, rig.beamDir));
    /* beam after a tilt t about At: d0 cos t + (At x d0) sin t + At (At . d0)(1 - cos t); its part along Ap is A cos t + B sin t + C */
    const ad = dot3(At, d0), aa = dot3(At, Ap), A = dot3(d0, Ap) - ad * aa, B = dot3(cross3(At, d0), Ap), C = ad * aa, R = Math.hypot(A, B);
    let tilt = 0;
    if (R > 1e-9) {
      const phi = Math.atan2(B, A), w = Math.acos(Math.max(-1, Math.min(1, (dot3(want, Ap) - C) / R)));
      const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), t1 = wrap(phi + w), t2 = wrap(phi - w);
      tilt = Math.abs(t1) <= Math.abs(t2) ? t1 : t2;
    }
    const c = Math.cos(tilt), s = Math.sin(tilt), k = cross3(At, d0);
    const d1 = [d0[0] * c + k[0] * s + At[0] * ad * (1 - c), d0[1] * c + k[1] * s + At[1] * ad * (1 - c), d0[2] * c + k[2] * s + At[2] * ad * (1 - c)];
    const flat = v => { const t = dot3(v, Ap); return [v[0] - Ap[0] * t, v[1] - Ap[1] * t, v[2] - Ap[2] * t]; };
    const u = flat(d1), v = flat(want);
    const pan = Math.hypot(u[0], u[1], u[2]) > 1e-6 && Math.hypot(v[0], v[1], v[2]) > 1e-6 ? Math.atan2(dot3(cross3(u, v), Ap), dot3(u, v)) : 0;
    return { pan: rig.panFixed ? 0 : pan / rig.panSign, tilt: tilt / rig.tiltSign };
  }

  /* The frame a light's file is drawn in. `base` is the Stage's own frame for the light (turned upside down when it is
     hung). Hung, the file is turned as the moving heads are, so its front faces the audience side, and moved so the
     point its .web.json names meets the clamp; a file that hangs as it stands (`hang.flip` false: a yoke over the
     body) is turned back up first. */
  function frame(rig, base, hung) {
    let f = new Float32Array(base);
    if (!hung) return f;
    f = rig.hang && !rig.hang.flip ? mul(f, axisAngle([1, 0, 0], Math.PI)) : mul(f, axisAngle([0, 0, 1], Math.PI));
    const p = rig.hang ? rig.hang.point : null;
    return p && (p[0] || p[1] || p[2]) ? mul(f, shift(-p[0], -p[1], -p[2])) : f;
  }

  global.ShowaveFixtureModels = Object.freeze({
    folder: FOLDER, slugOf, rigFor, hasModel, place, aim, frame, loadIndex,
    onChange(fn) { if (typeof fn === 'function') listeners.add(fn); return () => listeners.delete(fn); },
    get index() { return index; }
  });
  if (typeof fetch === 'function') loadIndex();
})(typeof window !== 'undefined' ? window : globalThis);
