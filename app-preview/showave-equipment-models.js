/* SHOWAVE equipment models (showave-dvi-equipment-models, 2026-11-26)
   ==========================================================================
   Real 3D models of stage equipment for SHOWAVE Stage: DVI's exact masters of its own digital podium and panel
   discussion stand (TEMAS TM23S, TEMAS Stage-X DS24T), copied from DVI's asset library by
   tools/sync-dvi-fixture-models.py into showave-equipment-models/<item type>/ (model.glb + model.web.json), with
   index.json listing them by Stage item type ("digital-podium", "digital-plinth"). An item type without a model keeps
   the shape Stage makes in code.

   modelFor(type) answers at once: a ready model, or null while it loads (or when there is none); callers draw their
   own shape until then and their next frame picks the model up. onChange(fn) tells callers that draw only on change.
   place() pushes the parts as mesh solids (the renderer's model path) in the item's own frame. screenMatrix() gives
   the frame of one of the unit's displays, for the Stage to draw a live picture on it.

   Axes are the Stage's: Z up, the unit's front towards -Y (the audience), origin on the floor under its centre.
   Needs ShowaveStageModels.parseGLB. Metres. */
(function installShowaveEquipmentModels(global) {
  'use strict';
  if (global.ShowaveEquipmentModels) return;
  const FOLDER = 'showave-equipment-models/';
  const TYPE = /^[a-z0-9][a-z0-9-]{0,63}$/;
  let index = null, indexPending = null;
  const models = new Map(), listeners = new Set(), defined = new WeakMap();
  const num = v => Number(v) || 0;
  const toStage = v => [num(v && v[0]), -num(v && v[2]), num(v && v[1])]; // glTF (Y up, front +Z) -> Stage (Z up, front -Y)
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  const notify = () => listeners.forEach(fn => { try { fn(); } catch (_) { /* a listener's own problem */ } });
  function loadIndex() {
    if (!indexPending) indexPending = fetch(FOLDER + 'index.json', { cache: 'no-cache' })
      .then(r => r.ok ? r.json() : null)
      .then(doc => { index = doc && doc.models && typeof doc.models === 'object' ? doc.models : {}; notify(); return index; })
      .catch(() => { index = {}; return index; });
    return indexPending;
  }
  async function load(type, entry, record) {
    try {
      const get = (file, how) => fetch(FOLDER + file, { cache: 'force-cache' }).then(r => { if (!r.ok) throw new Error(`${file} answered ${r.status}`); return r[how](); });
      const [bytes, meta] = await Promise.all([get(entry.glb, 'arrayBuffer'), get(entry.json, 'json')]);
      const parsed = global.ShowaveStageModels.parseGLB(new Uint8Array(bytes), entry.title || type);
      const size = meta.files && meta.files[0] && meta.files[0].size_m || {};
      const published = Array.isArray(entry.size_m) && entry.size_m.length === 3 ? entry.size_m.map(num) : [num(size.width), num(size.depth), num(size.height)];
      record.model = {
        type, title: entry.title || meta.title || type, triangles: parsed.triangles, bounds: parsed.bounds,
        size: published, // the unit's fixed envelope: width, depth, height (a microphone may stand taller)
        parts: parsed.parts.map((part, i) => ({ key: `equipment-model:${type}:${i}`, vertices: part.vertices, indices: part.indices, color: part.color, emit: part.emit, name: part.name })),
        screens: (meta.screens && Array.isArray(meta.screens.list) ? meta.screens.list : []).map(s => ({
          name: String(s.name || ''), what: String(s.what || ''), width: num(s.width_m), height: num(s.height_m),
          centre: toStage(s.centre_m), right: toStage(s.right), up: toStage(s.up), normal: toStage(s.normal)
        }))
      };
      record.state = 'ready';
    } catch (error) {
      record.state = 'failed'; record.error = error;
      if (global.console) console.warn(`SHOWAVE equipment model ${type} could not be read; the code-made shape is drawn.`, error);
    }
    notify();
  }
  function modelFor(type) {
    if (!global.ShowaveStageModels || !global.ShowaveStageModels.parseGLB || typeof fetch !== 'function') return null;
    type = String(type || ''); if (!TYPE.test(type)) return null;
    if (!index) { loadIndex(); return null; }
    const entry = index[type]; if (!entry || !entry.glb || !entry.json) return null;
    let record = models.get(type);
    if (!record) { record = { state: 'loading' }; models.set(type, record); load(type, entry, record); }
    return record.state === 'ready' ? record.model : null;
  }
  const hasModel = type => !!(index && index[String(type || '')]);

  /* Pushes the model's parts into `list` (solids with model keys), in the item's base frame. */
  function place(list, renderer, model, base, spec) {
    let done = defined.get(renderer);
    if (!done) { done = new Set(); defined.set(renderer, done); }
    if (!done.has(model.type)) { model.parts.forEach(p => renderer.defineModel(p.key, p.vertices, p.indices)); done.add(model.type); }
    const m = base instanceof Float32Array ? base : new Float32Array(base);
    model.parts.forEach(part => {
      const solid = { m, color: part.color, model: part.key, spec: spec != null ? spec : 0.35 };
      if (part.emit) solid.emit = part.emit;
      list.push(solid);
    });
  }
  /* The frame of a picture `width` x `height` centred on one of the model's displays, lifted `lift` metres off its
     glass: the same kind of frame the Stage gives its own screens (x across the picture, z up it, -y towards the viewer). */
  function screenMatrix(base, screen, width, height, lift) {
    const u = screen.right, v = screen.up, n = screen.normal, c = screen.centre, k = lift || 0;
    const local = new Float32Array([u[0] * width, u[1] * width, u[2] * width, 0, -n[0], -n[1], -n[2], 0, v[0] * height, v[1] * height, v[2] * height, 0,
      c[0] + n[0] * k, c[1] + n[1] * k, c[2] + n[2] * k, 1]);
    return mul(base instanceof Float32Array ? base : new Float32Array(base), local);
  }

  global.ShowaveEquipmentModels = Object.freeze({
    folder: FOLDER, modelFor, hasModel, place, screenMatrix, loadIndex,
    onChange(fn) { if (typeof fn === 'function') listeners.add(fn); return () => listeners.delete(fn); },
    get index() { return index; }
  });
  if (typeof fetch === 'function') loadIndex();
})(typeof window !== 'undefined' ? window : globalThis);
