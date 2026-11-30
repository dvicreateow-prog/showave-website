/* SHOWAVE Stage 3D model reader (2026-11-17).
   Reads a 3D model file on this PC so real equipment can stand on the stage at its true size and shape:
   - GLB / glTF 2.0 (single file, buffers inside), the format Blender, Unreal, SketchUp, Fusion and most CAD tools export
   - OBJ, with its MTL file for part colours when both are given
   Output is plain triangles grouped into parts by material: positions and normals only. Picture textures are not read
   yet, so a textured part is shown in its material's base colour (or neutral grey) and the result says so.
   Nothing is uploaded or stored: the file is parsed in memory and the Stage keeps it only for this session.
   Axes: files are taken as Y up (glTF's rule) and turned to the Stage's Z up, with the model's front (+Z) facing the
   audience (-Y). A Z-up file is corrected by the Stage item's "File up axis" choice, not here. */
(function (global) {
  'use strict';
  if (global.ShowaveStageModels) return;
  const MAX_TRIANGLES = 2000000, MAX_PARTS = 48;
  const ext = name => (/\.([a-z0-9]+)$/i.exec(String(name || '')) || ['', ''])[1].toLowerCase();
  const isModelFile = name => ['glb', 'gltf', 'obj', 'mtl'].includes(ext(name));

  function hashBytes(u8) {
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < u8.length; i++) { a = Math.imul(a ^ u8[i], 0x01000193); b = (Math.imul(b + u8[i], 0x85ebca6b) ^ (b >>> 13)) | 0; }
    return 'm' + u8.length.toString(36) + '-' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  /* ---------------------------------------------------------------- small matrix helpers (column-major, as glTF) */
  const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function multiply(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function fromTRS(t, q, s) {
    const [x, y, z, w] = q || [0, 0, 0, 1], [sx, sy, sz] = s || [1, 1, 1], [tx, ty, tz] = t || [0, 0, 0];
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    return [(1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0, 2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
      2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0, tx, ty, tz, 1];
  }
  /* Inverse transpose of the upper 3x3, row-major, so normals stay square to surfaces under uneven scaling. */
  function normalMatrix(m) {
    const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C || 1;
    return [A / det, B / det, C / det, (c * h - b * i) / det, (a * i - c * g) / det, (b * g - a * h) / det, (b * f - c * e) / det, (c * d - a * f) / det, (a * e - b * d) / det];
  }

  /* ---------------------------------------------------------------- part collector (shared by both formats) */
  function collector() {
    const groups = new Map(), warnings = new Set();
    let triangles = 0;
    return {
      warnings,
      group(key, name, color, emit) { if (!groups.has(key)) groups.set(key, { name, color, emit, chunks: [], vertices: 0, indices: 0 }); return groups.get(key); },
      /* positions/normals already in Stage axes; normals may be null (they are then worked out from the faces). */
      add(group, positions, normals, indices) {
        const count = positions.length / 3;
        for (let i = 0; i < indices.length; i++) if (indices[i] >= count) throw new Error('The file points at vertices that are not there (it may be damaged).');
        const usable = indices.length - indices.length % 3;
        if (!usable) return;
        if (!normals) {
          /* No normals in the file: draw it flat-faced (each triangle gets its own corners and its face normal), which is
             what the glTF rules ask for and what hard-edged equipment needs. Smoothing would round off every edge. */
          const flat = new Float32Array(usable * 6), order = new Uint32Array(usable);
          for (let i = 0; i < usable; i += 3) {
            const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
            const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
            const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
            let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
            nx /= l; ny /= l; nz /= l;
            [a, b, c].forEach((p, k) => { const o = (i + k) * 6; flat[o] = positions[p]; flat[o + 1] = positions[p + 1]; flat[o + 2] = positions[p + 2]; flat[o + 3] = nx; flat[o + 4] = ny; flat[o + 5] = nz; order[i + k] = i + k; });
          }
          group.chunks.push({ v: flat, i: order });
          group.vertices += usable; group.indices += usable; triangles += usable / 3;
          if (triangles > MAX_TRIANGLES) throw new Error(`This model has more than ${MAX_TRIANGLES.toLocaleString('en-GB')} triangles. Export a lighter version: it would slow the stage down.`);
          return;
        }
        const nor = normals, v = new Float32Array(count * 6);
        for (let i = 0; i < count; i++) {
          let nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2]; const l = Math.hypot(nx, ny, nz) || 1;
          v[i * 6] = positions[i * 3]; v[i * 6 + 1] = positions[i * 3 + 1]; v[i * 6 + 2] = positions[i * 3 + 2];
          v[i * 6 + 3] = nx / l; v[i * 6 + 4] = ny / l; v[i * 6 + 5] = nz / l;
        }
        group.chunks.push({ v, i: usable === indices.length ? indices : indices.subarray(0, usable) });
        group.vertices += count; group.indices += usable; triangles += usable / 3;
        if (triangles > MAX_TRIANGLES) throw new Error(`This model has more than ${MAX_TRIANGLES.toLocaleString('en-GB')} triangles. Export a lighter version: it would slow the stage down.`);
      },
      finish(name, format) {
        let parts = [...groups.values()].filter(g => g.indices > 0).map(g => {
          const vertices = new Float32Array(g.vertices * 6), indices = new Uint32Array(g.indices);
          let vo = 0, io = 0;
          g.chunks.forEach(chunk => { vertices.set(chunk.v, vo * 6); for (let k = 0; k < chunk.i.length; k++) indices[io + k] = chunk.i[k] + vo; vo += chunk.v.length / 6; io += chunk.i.length; });
          return { name: g.name, color: g.color, emit: g.emit, vertices, indices };
        });
        if (!parts.length) throw new Error('No triangles were found in this file.');
        if (parts.length > MAX_PARTS) {
          parts.sort((p, q) => q.indices.length - p.indices.length);
          const keep = parts.slice(0, MAX_PARTS - 1), rest = parts.slice(MAX_PARTS - 1);
          const vertices = new Float32Array(rest.reduce((n, p) => n + p.vertices.length, 0)), indices = new Uint32Array(rest.reduce((n, p) => n + p.indices.length, 0));
          let vo = 0, io = 0; const colour = [0, 0, 0];
          rest.forEach(p => { vertices.set(p.vertices, vo * 6); for (let k = 0; k < p.indices.length; k++) indices[io + k] = p.indices[k] + vo; vo += p.vertices.length / 6; io += p.indices.length; for (let k = 0; k < 3; k++) colour[k] += p.color[k] / rest.length; });
          parts = keep.concat([{ name: 'Other parts', color: colour, emit: null, vertices, indices }]);
          warnings.add(`${rest.length} small parts share one colour`);
        }
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        parts.forEach(p => { for (let i = 0; i < p.vertices.length; i += 6) for (let k = 0; k < 3; k++) { const c = p.vertices[i + k]; if (c < min[k]) min[k] = c; if (c > max[k]) max[k] = c; } });
        return { name, format, parts, bounds: { min, max }, triangles, warnings: [...warnings] };
      }
    };
  }
  /* ---------------------------------------------------------------- GLB / glTF 2.0 */
  const COMPONENT = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 0], 5126: ['getFloat32', 4, 0] };
  const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  function readAccessor(gltf, buffers, index, asIndex) {
    const acc = (gltf.accessors || [])[index];
    if (!acc) throw new Error('The file is missing some of its data (an accessor).');
    if (acc.sparse) throw new Error('This file uses sparse data, which is not supported. Export it again with plain mesh data.');
    const n = WIDTH[acc.type], comp = COMPONENT[acc.componentType], view = (gltf.bufferViews || [])[acc.bufferView];
    if (!n || !comp || !view) throw new Error('The file has a data layout that is not supported.');
    const buf = buffers[view.buffer || 0];
    if (!buf) throw new Error('The file refers to data that is not inside it. Export a single .glb file.');
    const [getter, size, range] = comp, base = (view.byteOffset || 0) + (acc.byteOffset || 0), stride = view.byteStride || n * size;
    if (base + (acc.count - 1) * stride + n * size > buf.byteLength) throw new Error('The file is cut short (its data ends too early).');
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), out = asIndex ? new Uint32Array(acc.count * n) : new Float32Array(acc.count * n);
    const scale = acc.normalized && range ? range : 0;
    for (let i = 0; i < acc.count; i++) for (let k = 0; k < n; k++) { const v = dv[getter](base + i * stride + k * size, true); out[i * n + k] = scale ? Math.max(v / scale, -1) : v; }
    return out;
  }
  function fromGltf(gltf, buffers, name, format) {
    if (!gltf || !gltf.asset || !/^2\./.test(String(gltf.asset.version || ''))) throw new Error('Only glTF 2.0 files are supported.');
    const required = gltf.extensionsRequired || [], blocked = required.find(e => /draco|meshopt|meshquant/i.test(e));
    if (blocked) throw new Error(`This file is compressed (${blocked}). Export it again without mesh compression.`);
    const col = collector(), materials = gltf.materials || [];
    const groupFor = index => {
      const m = materials[index] || {}, pbr = m.pbrMetallicRoughness || {}, factor = pbr.baseColorFactor || [1, 1, 1, 1];
      let color = [factor[0], factor[1], factor[2]];
      if (pbr.baseColorTexture) { col.warnings.add('picture textures are not shown yet: textured parts use their base colour'); if (color[0] > 0.98 && color[1] > 0.98 && color[2] > 0.98) color = [0.6, 0.6, 0.6]; }
      if (index == null || !materials[index]) color = [0.6, 0.6, 0.6];
      const e = m.emissiveFactor, emit = e && (e[0] + e[1] + e[2]) > 0.001 ? [e[0], e[1], e[2], 1] : null;
      return col.group('m' + (index == null ? 'none' : index), m.name || 'Part', color, emit);
    };
    const visit = (nodeIndex, parent, depth) => {
      const node = (gltf.nodes || [])[nodeIndex];
      if (!node || depth > 64) return;
      const world = multiply(parent, node.matrix || fromTRS(node.translation, node.rotation, node.scale));
      const mesh = node.mesh != null ? (gltf.meshes || [])[node.mesh] : null;
      if (mesh) {
        const nm = normalMatrix(world);
        (mesh.primitives || []).forEach(prim => {
          if (prim.mode != null && prim.mode !== 4) { col.warnings.add('lines and points in the file are left out'); return; }
          if (prim.extensions && Object.keys(prim.extensions).some(e => /draco/i.test(e))) throw new Error('This file is compressed (Draco). Export it again without mesh compression.');
          if (!prim.attributes || prim.attributes.POSITION == null) return;
          const p = readAccessor(gltf, buffers, prim.attributes.POSITION), count = p.length / 3;
          const n = prim.attributes.NORMAL != null ? readAccessor(gltf, buffers, prim.attributes.NORMAL) : null;
          const idx = prim.indices != null ? readAccessor(gltf, buffers, prim.indices, true) : Uint32Array.from({ length: count }, (_, i) => i);
          const positions = new Float32Array(count * 3), normals = n && n.length === p.length ? new Float32Array(count * 3) : null;
          for (let i = 0; i < count; i++) {
            const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
            const wx = world[0] * x + world[4] * y + world[8] * z + world[12], wy = world[1] * x + world[5] * y + world[9] * z + world[13], wz = world[2] * x + world[6] * y + world[10] * z + world[14];
            positions[i * 3] = wx; positions[i * 3 + 1] = -wz; positions[i * 3 + 2] = wy;
            if (normals) {
              const a = n[i * 3], b = n[i * 3 + 1], c = n[i * 3 + 2];
              const nx = nm[0] * a + nm[1] * b + nm[2] * c, ny = nm[3] * a + nm[4] * b + nm[5] * c, nz = nm[6] * a + nm[7] * b + nm[8] * c;
              normals[i * 3] = nx; normals[i * 3 + 1] = -nz; normals[i * 3 + 2] = ny;
            }
          }
          col.add(groupFor(prim.material), positions, normals, idx);
        });
      }
      (node.children || []).forEach(child => visit(child, world, depth + 1));
    };
    const scene = (gltf.scenes || [])[gltf.scene || 0];
    (scene && scene.nodes ? scene.nodes : (gltf.nodes || []).map((_, i) => i)).forEach(root => visit(root, IDENTITY, 0));
    return col.finish(name, format);
  }
  function parseGLB(u8, name) {
    const { json, bin } = glbChunks(u8);
    return fromGltf(json, [bin], name, 'glb');
  }
  function glbChunks(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.byteLength < 20 || dv.getUint32(0, true) !== 0x46546C67) throw new Error('This is not a GLB file.');
    if (dv.getUint32(4, true) !== 2) throw new Error('Only glTF 2.0 files are supported.');
    let offset = 12, json = null, bin = null;
    while (offset + 8 <= u8.byteLength) {
      const length = dv.getUint32(offset, true), type = dv.getUint32(offset + 4, true);
      if (offset + 8 + length > u8.byteLength) throw new Error('The file is cut short (it ends too early).');
      const body = u8.subarray(offset + 8, offset + 8 + length);
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder('utf-8').decode(body)); else if (type === 0x004E4942 && !bin) bin = body;
      offset += 8 + length;
    }
    if (!json) throw new Error('The GLB file has no scene description.');
    return { json, bin };
  }

  /* ---------------------------------------------------------------- fixture rigs (2026-11-26)
     A moving-head model keeps its moving parts apart: everything under the pan node turns with pan, everything under
     the tilt node turns with tilt as well. `rig` is the model's .web.json (DVI asset library, "dvi.web.asset/1"): its
     moving_parts name the pan and tilt nodes, their axes and signs (in each node's own axes) and where the beam
     leaves. Output, in Stage axes (Z up): parts grouped by pivot ('base' | 'pan' | 'tilt'), each vertex in its pivot
     node's own frame; rest matrices panRest (base -> pan pivot) and tiltRest (pan -> tilt pivot); axes and beam in
     the pivot frames. Applying R(axis, sign * angle) after each rest matrix moves the parts as the file's own
     animation rig would. */
  const S = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1], S_INV = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1]; // glTF (Y up) <-> Stage (Z up)
  function invertRigid(m) { // rotation (+ uniform scale) and translation
    const s2 = m[0] * m[0] + m[1] * m[1] + m[2] * m[2] || 1, o = new Array(16).fill(0);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c] / s2;
    for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
    o[15] = 1; return o;
  }
  const toStage = v => [Number(v[0]) || 0, -(Number(v[2]) || 0), Number(v[1]) || 0];
  function parseGLBRig(u8, rig, name) {
    const { json: gltf, bin } = glbChunks(u8), buffers = [bin];
    if (!gltf || !gltf.asset || !/^2\./.test(String(gltf.asset.version || ''))) throw new Error('Only glTF 2.0 files are supported.');
    const moving = rig && rig.moving_parts || {};
    if (!moving.pan || !moving.tilt || !moving.beam) throw new Error('The model description has no pan, tilt and beam.');
    const nodes = gltf.nodes || [], materials = gltf.materials || [], panName = String(moving.pan.node || 'Pan'), tiltName = String(moving.tilt.node || 'Tilt');
    const pivotOf = new Map(), cols = { base: collector(), pan: collector(), tilt: collector() };
    const groupFor = (col, index) => {
      const m = materials[index] || {}, pbr = m.pbrMetallicRoughness || {}, f = pbr.baseColorFactor || [0.6, 0.6, 0.6, 1], e = m.emissiveFactor;
      return col.group('m' + (index == null ? 'none' : index), m.name || 'Part', [f[0], f[1], f[2]], e && (e[0] + e[1] + e[2]) > 0.001 ? [e[0], e[1], e[2], 1] : null);
    };
    const visit = (index, parent, pivot, depth) => {
      const node = nodes[index]; if (!node || depth > 64) return;
      const w = multiply(parent, node.matrix || fromTRS(node.translation, node.rotation, node.scale));
      const own = node.name === tiltName ? 'tilt' : node.name === panName ? 'pan' : pivot;
      if (own !== pivot) pivotOf.set(own, w);
      const mesh = node.mesh != null ? (gltf.meshes || [])[node.mesh] : null;
      if (mesh) {
        const local = own === 'base' ? w : multiply(invertRigid(pivotOf.get(own)), w), nm = normalMatrix(local);
        (mesh.primitives || []).forEach(prim => {
          if (prim.mode != null && prim.mode !== 4) return;
          if (!prim.attributes || prim.attributes.POSITION == null) return;
          const p = readAccessor(gltf, buffers, prim.attributes.POSITION), count = p.length / 3;
          const n = prim.attributes.NORMAL != null ? readAccessor(gltf, buffers, prim.attributes.NORMAL) : null;
          const idx = prim.indices != null ? readAccessor(gltf, buffers, prim.indices, true) : Uint32Array.from({ length: count }, (_, i) => i);
          const positions = new Float32Array(count * 3), normals = n && n.length === p.length ? new Float32Array(count * 3) : null;
          for (let i = 0; i < count; i++) {
            const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
            const wx = local[0] * x + local[4] * y + local[8] * z + local[12], wy = local[1] * x + local[5] * y + local[9] * z + local[13], wz = local[2] * x + local[6] * y + local[10] * z + local[14];
            positions[i * 3] = wx; positions[i * 3 + 1] = -wz; positions[i * 3 + 2] = wy;
            if (normals) {
              const a = n[i * 3], b = n[i * 3 + 1], c = n[i * 3 + 2];
              normals[i * 3] = nm[0] * a + nm[1] * b + nm[2] * c; normals[i * 3 + 1] = -(nm[6] * a + nm[7] * b + nm[8] * c); normals[i * 3 + 2] = nm[3] * a + nm[4] * b + nm[5] * c;
            }
          }
          cols[own].add(groupFor(cols[own], prim.material), positions, normals, idx);
        });
      }
      (node.children || []).forEach(child => visit(child, w, own, depth + 1));
    };
    const scene = (gltf.scenes || [])[gltf.scene || 0];
    pivotOf.set('base', IDENTITY);
    (scene && scene.nodes ? scene.nodes : nodes.map((_, i) => i)).forEach(root => visit(root, IDENTITY, 'base', 0));
    if (!pivotOf.has('pan') || !pivotOf.has('tilt')) throw new Error(`The model has no "${panName}" and "${tiltName}" nodes.`);
    const stageOf = m => multiply(multiply(S, m), S_INV);
    const parts = [];
    Object.entries(cols).forEach(([pivot, col]) => {
      let done; try { done = col.finish(name, 'glb'); } catch (_) { return; }
      done.parts.forEach(part => parts.push(Object.assign(part, { pivot })));
    });
    /* Per material: shine from its roughness; the light source (named "driven by Lamp" in DVI's library) and any
       see-through glass in front of it glow with the beam, since the renderer draws glass opaque. */
    const byName = new Map(); materials.forEach(m => { const pbr = m.pbrMetallicRoughness || {}, f = pbr.baseColorFactor || [1, 1, 1, 1]; byName.set(m.name || 'Part', { spec: 0.25 + 0.5 * (1 - Math.max(0, Math.min(1, pbr.roughnessFactor == null ? 0.5 : pbr.roughnessFactor))), lamp: /driven by lamp|light source/i.test(m.name || ''), glass: m.alphaMode === 'BLEND' || Number(f[3]) < 0.99 }); });
    parts.forEach(part => Object.assign(part, byName.get(part.name) || { spec: 0.5, lamp: false, glass: false }));
    const sign = v => Number(v) < 0 ? -1 : 1;
    return {
      name, parts,
      panRest: stageOf(pivotOf.get('pan')),
      tiltRest: stageOf(multiply(invertRigid(pivotOf.get('pan')), pivotOf.get('tilt'))),
      panAxis: toStage(moving.pan.axis || [0, 1, 0]), panSign: sign(moving.pan.degrees_to_radians_sign),
      tiltAxis: toStage(moving.tilt.axis || [1, 0, 0]), tiltSign: sign(moving.tilt.degrees_to_radians_sign),
      beamOrigin: toStage(moving.beam.origin_m || [0, 0, 0]), beamDir: toStage(moving.beam.direction || [0, 1, 0]),
      aperture: Number(moving.beam.aperture_diameter_m) || 0.15,
      triangles: parts.reduce((t, p) => t + p.indices.length / 3, 0)
    };
  }
  function parseGltfText(text, name) {
    const gltf = JSON.parse(text);
    const buffers = (gltf.buffers || []).map(b => {
      const m = /^data:[^;,]*;base64,(.*)$/i.exec(String(b.uri || ''));
      if (!m) throw new Error('This .gltf file keeps its data in a separate file. Export a single .glb file instead.');
      const raw = atob(m[1]), out = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    });
    return fromGltf(gltf, buffers, name, 'gltf');
  }

  /* ---------------------------------------------------------------- OBJ (+ MTL) */
  const linear = v => Math.pow(Math.max(0, Math.min(1, v)), 2.2);
  function parseMTL(text) {
    const out = new Map(); let cur = null;
    String(text || '').split(/\r?\n/).forEach(line => {
      const t = line.trim().split(/\s+/);
      if (t[0] === 'newmtl') { cur = { color: [0.6, 0.6, 0.6], emit: null }; out.set(t.slice(1).join(' '), cur); }
      else if (cur && t[0] === 'Kd' && t.length >= 4) cur.color = [linear(+t[1]), linear(+t[2]), linear(+t[3])];
      else if (cur && t[0] === 'Ke' && t.length >= 4 && (+t[1] + +t[2] + +t[3]) > 0.001) cur.emit = [linear(+t[1]), linear(+t[2]), linear(+t[3]), 1];
      else if (cur && t[0] === 'map_Kd') cur.textured = true;
    });
    return out;
  }
  function parseOBJ(text, mtlText, name) {
    const col = collector(), mtl = parseMTL(mtlText), pos = [], nor = [];
    const builders = new Map();
    let current = null;
    const use = material => {
      const key = material || 'default';
      if (!builders.has(key)) {
        const m = mtl.get(key) || { color: [0.6, 0.6, 0.6], emit: null };
        if (m.textured) col.warnings.add('picture textures are not shown yet: textured parts use their base colour');
        builders.set(key, { group: col.group(key, key, m.color, m.emit), positions: [], normals: [], indices: [], map: new Map(), hasNormals: true });
      }
      current = builders.get(key);
    };
    const lines = String(text || '').split(/\r?\n/);
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      if (line.length < 2 || line.charCodeAt(0) === 35) continue;
      const t = line.trim().split(/\s+/);
      if (t[0] === 'v') pos.push(+t[1], +t[2], +t[3]);
      else if (t[0] === 'vn') nor.push(+t[1], +t[2], +t[3]);
      else if (t[0] === 'usemtl') use(t.slice(1).join(' '));
      else if (t[0] === 'f' && t.length >= 4) {
        if (!current) use('default');
        const b = current, corner = [];
        for (let k = 1; k < t.length; k++) {
          const ref = t[k].split('/');
          let vi = parseInt(ref[0], 10), ni = ref.length > 2 && ref[2] !== '' ? parseInt(ref[2], 10) : 0;
          if (!Number.isFinite(vi) || vi === 0) throw new Error(`Line ${li + 1} of the OBJ file is not a valid face.`);
          vi = vi < 0 ? pos.length / 3 + vi : vi - 1; ni = ni < 0 ? nor.length / 3 + ni : ni - 1;
          if (vi < 0 || vi * 3 + 2 >= pos.length) throw new Error(`Line ${li + 1} of the OBJ file points at a vertex that is not there.`);
          const key = vi + '/' + ni;
          let index = b.map.get(key);
          if (index == null) {
            index = b.positions.length / 3; b.map.set(key, index);
            b.positions.push(pos[vi * 3], -pos[vi * 3 + 2], pos[vi * 3 + 1]);
            if (ni >= 0 && ni * 3 + 2 < nor.length) b.normals.push(nor[ni * 3], -nor[ni * 3 + 2], nor[ni * 3 + 1]); else { b.normals.push(0, 0, 0); b.hasNormals = false; }
          }
          corner.push(index);
        }
        for (let k = 1; k + 1 < corner.length; k++) b.indices.push(corner[0], corner[k], corner[k + 1]);
      }
    }
    if (mtlText == null && builders.size > 1) col.warnings.add('no MTL file was given, so every part is grey');
    builders.forEach(b => { if (b.indices.length) col.add(b.group, Float32Array.from(b.positions), b.hasNormals ? Float32Array.from(b.normals) : null, Uint32Array.from(b.indices)); });
    return col.finish(name, 'obj');
  }

  /* ---------------------------------------------------------------- files */
  async function parseFiles(fileList) {
    const files = [...(fileList || [])], main = files.find(f => ['glb', 'gltf', 'obj'].includes(ext(f.name)));
    if (!main) throw new Error('Choose a .glb, .gltf or .obj file (an .mtl file alone has no shape).');
    const bytes = new Uint8Array(await main.arrayBuffer()), kind = ext(main.name);
    let model;
    if (kind === 'glb') model = parseGLB(bytes, main.name);
    else if (kind === 'gltf') model = parseGltfText(new TextDecoder('utf-8').decode(bytes), main.name);
    else {
      const mtlFile = files.find(f => ext(f.name) === 'mtl');
      model = parseOBJ(new TextDecoder('utf-8').decode(bytes), mtlFile ? await mtlFile.text() : null, main.name);
    }
    model.hash = hashBytes(bytes); model.bytes = bytes.byteLength;
    return model;
  }

  global.ShowaveStageModels = Object.freeze({ parseFiles, parseGLB, parseGLBRig, parseGltfText, parseOBJ, isModelFile, hashBytes, MAX_TRIANGLES, MAX_PARTS });
})(typeof window !== 'undefined' ? window : globalThis);
