/* SHOWAVE Stage fixture shapes (showave-stage-real-lights, 2026-11-17)
   ==========================================================================
   Lighting fixture bodies made in code, with no model files: a moving head's
   rounded base, curved yoke and three heads (spot, beam, wash) shaped on a
   lathe with cooling grooves, an LED PAR can and its U bracket, a strobe
   housing, a laser housing and a hook clamp. They are generic shapes in real
   proportions, SHOWAVE's own design, not any maker's product.
   Each mesh is position + normal (6 floats a point) with 32-bit indices, for
   the renderer's mesh path. Frames match the Stage's drawing code: a moving
   head's base sits on z = 0 (top at 0.13 m), the yoke turns about z, the head
   pivots 0.33 m up and shines along +z; a PAR can shines along +z with its
   bracket pivot at z = 0.02; the clamp hangs towards -z.
   Pure geometry: no DOM, no state. Metres. */
(function installShowaveStageFixtures(global) {
  'use strict';
  if (global.ShowaveStageFixtures) return;
  const TAU = Math.PI * 2;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  /* Collects parts; each part gets smooth normals from its own triangles, and is turned outward if needed. */
  function Mesh() { this.pos = []; this.nor = []; this.idx = []; }
  Mesh.prototype.part = function (points, tris, flat) {
    const base = this.pos.length, normals = points.map(() => [0, 0, 0]);
    const centre = points.reduce((c, p) => [c[0] + p[0] / points.length, c[1] + p[1] / points.length, c[2] + p[2] / points.length], [0, 0, 0]);
    let volume = 0;
    tris.forEach(([a, b, c]) => { volume += dot(cross(sub(points[b], points[a]), sub(points[c], points[a])), sub(points[a], centre)); });
    const list = volume < 0 ? tris.map(([a, b, c]) => [a, c, b]) : tris;
    list.forEach(([a, b, c]) => {
      const n = cross(sub(points[b], points[a]), sub(points[c], points[a]));
      if (dot(n, n) < 1e-20) return;
      [a, b, c].forEach(i => { normals[i][0] += n[0]; normals[i][1] += n[1]; normals[i][2] += n[2]; });
      this.idx.push(base + a, base + b, base + c);
    });
    points.forEach((p, i) => { this.pos.push(p); this.nor.push(flat ? norm(flat) : dot(normals[i], normals[i]) > 1e-24 ? norm(normals[i]) : norm(sub(p, centre))); });
    return this;
  };
  /* A strip of closed rings, with optional flat caps at either end. */
  Mesh.prototype.rings = function (rings, capStart, capEnd) {
    const n = rings[0].length, pts = [], tris = [];
    rings.forEach(r => r.forEach(p => pts.push(p)));
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) {
      const a = i * n + k, b = i * n + (k + 1) % n, c = (i + 1) * n + (k + 1) % n, d = (i + 1) * n + k;
      tris.push([a, b, c], [a, c, d]);
    }
    this.part(pts, tris);
    [[capStart, rings[0]], [capEnd, rings[rings.length - 1]]].forEach(([cap, ring]) => {
      if (!cap) return;
      const centre = ring.reduce((c, p) => [c[0] + p[0] / n, c[1] + p[1] / n, c[2] + p[2] / n], [0, 0, 0]);
      const outward = cap === true ? null : cap, capPts = [centre].concat(ring), capTris = [];
      for (let k = 0; k < n; k++) capTris.push([0, 1 + k, 1 + (k + 1) % n]);
      this.part(capPts, capTris, outward || norm(cross(sub(ring[1], ring[0]), sub(ring[2], ring[0]))));
    });
    return this;
  };
  Mesh.prototype.done = function (key) {
    const vertices = new Float32Array(this.pos.length * 6);
    this.pos.forEach((p, i) => { vertices.set(p, i * 6); vertices.set(this.nor[i], i * 6 + 3); });
    return { key, vertices, indices: new Uint32Array(this.idx), triangles: this.idx.length / 3 };
  };

  /* A surface of revolution about z. profile = [[r, z], ...] from back to front; groove(r, z, angle) may shape it. */
  function lathe(mesh, profile, segments, groove, capFront) {
    const rings = profile.map(([r, z]) => Array.from({ length: segments }, (_, k) => {
      const a = TAU * k / segments, rr = groove ? groove(r, z, a) : r;
      return [Math.cos(a) * rr, Math.sin(a) * rr, z];
    }));
    return mesh.rings(rings, null, capFront ? [0, 0, 1] : null);
  }
  /* A box with rounded vertical edges and bevelled top and bottom, from z0 to z0 + h. */
  function roundedBox(mesh, w, d, h, r, bevel, z0, perCorner) {
    const k = perCorner || 4, ring = (inset, z) => {
      const pts = [], hw = w / 2 - inset, hd = d / 2 - inset, rr = Math.max(0.001, r - inset);
      [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy], q) => {
        for (let i = 0; i <= k; i++) {
          const a = (q + i / k) * Math.PI / 2;
          pts.push([sx * (hw - rr) + Math.cos(a) * rr, sy * (hd - rr) + Math.sin(a) * rr, z]);
        }
      });
      return pts;
    };
    return mesh.rings([ring(bevel, z0), ring(0, z0 + bevel), ring(0, z0 + h - bevel), ring(bevel, z0 + h)], [0, 0, -1], [0, 0, 1]);
  }
  /* A rounded-rectangle section swept along a path. width(i) across, depth(i) along the hint direction. */
  function sweep(mesh, path, hint, width, depth, roundness, caps) {
    const n = path.length, rings = [];
    for (let i = 0; i < n; i++) {
      const t = norm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]));
      const b = norm(sub(hint, t.map(c => c * dot(hint, t)))), nn = cross(b, t);
      const hw = width(i) / 2, hd = depth(i) / 2, r = Math.min(hw, hd) * roundness, pts = [];
      [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy], q) => {
        for (let k = 0; k <= 3; k++) {
          const a = (q + k / 3) * Math.PI / 2, u = sx * (hw - r) + Math.cos(a) * r, v = sy * (hd - r) + Math.sin(a) * r;
          pts.push([path[i][0] + nn[0] * u + b[0] * v, path[i][1] + nn[1] * u + b[1] * v, path[i][2] + nn[2] * u + b[2] * v]);
        }
      });
      rings.push(pts);
    }
    return mesh.rings(rings, caps ? true : null, caps ? true : null);
  }
  /* Cooling grooves on a head's rear barrel. */
  const grooves = (from, to, count, depth) => (r, z, a) => z > from && z < to ? r * (1 - depth * Math.pow(0.5 + 0.5 * Math.cos(a * count), 6) * Math.sin(Math.PI * (z - from) / (to - from))) : r;

  function build() {
    const out = [];
    /* Moving head base: rounded housing 400 x 300 x 130 mm. */
    out.push(roundedBox(new Mesh(), 0.40, 0.30, 0.13, 0.04, 0.016, 0, 5).done('fx:mh-base'));
    /* Yoke: two arms joined under the head, thicker at the foot. */
    const arm = [[-0.175, 0, 0.405], [-0.175, 0, 0.3], [-0.175, 0, 0.22], [-0.168, 0, 0.183], [-0.145, 0, 0.16], [-0.1, 0, 0.152], [0, 0, 0.15], [0.1, 0, 0.152], [0.145, 0, 0.16], [0.168, 0, 0.183], [0.175, 0, 0.22], [0.175, 0, 0.3], [0.175, 0, 0.405]];
    out.push(sweep(new Mesh(), arm, [0, 1, 0], () => 0.034, i => { const z = arm[i][2]; return 0.125 - 0.04 * Math.max(0, Math.min(1, (z - 0.17) / 0.23)); }, 0.45, true).done('fx:mh-yoke'));
    /* Heads. */
    out.push(lathe(new Mesh(), [[0, -0.157], [0.045, -0.155], [0.085, -0.145], [0.111, -0.122], [0.124, -0.088], [0.13, -0.035], [0.13, 0.115], [0.127, 0.155], [0.123, 0.172], [0.123, 0.18], [0.095, 0.182], [0.093, 0.176]], 40, grooves(-0.13, 0.02, 20, 0.05), true).done('fx:mh-head-spot'));
    out.push(lathe(new Mesh(), [[0, -0.192], [0.04, -0.19], [0.073, -0.178], [0.096, -0.145], [0.106, -0.09], [0.113, -0.01], [0.124, 0.1], [0.13, 0.168], [0.13, 0.196], [0.102, 0.2], [0.098, 0.194]], 40, grooves(-0.16, -0.02, 18, 0.06), true).done('fx:mh-head-beam'));
    out.push(lathe(new Mesh(), [[0, -0.112], [0.06, -0.11], [0.11, -0.1], [0.14, -0.078], [0.155, -0.043], [0.161, 0], [0.161, 0.108], [0.158, 0.127], [0.153, 0.134], [0.141, 0.135]], 44, grooves(-0.095, 0.0, 24, 0.045), true).done('fx:mh-head-wash'));
    /* LED PAR can, with a lip round the front, and its U bracket. */
    out.push(lathe(new Mesh(), [[0, -0.122], [0.05, -0.12], [0.09, -0.108], [0.114, -0.078], [0.12, -0.02], [0.125, 0.12], [0.13, 0.162], [0.13, 0.176], [0.111, 0.178], [0.109, 0.172]], 36, grooves(-0.1, 0.06, 16, 0.05), true).done('fx:par'));
    const strap = [[-0.142, 0, 0.02], [-0.142, 0, -0.1], [-0.136, 0, -0.145], [-0.11, 0, -0.172], [-0.06, 0, -0.182], [0, 0, -0.184], [0.06, 0, -0.182], [0.11, 0, -0.172], [0.136, 0, -0.145], [0.142, 0, -0.1], [0.142, 0, 0.02]];
    out.push(sweep(new Mesh(), strap, [0, 1, 0], () => 0.008, () => 0.04, 0.4, true).done('fx:par-yoke'));
    /* Strobe housing 520 x 200 x 160 mm centred on z = 0, and laser housing 260 x 160 x 300 mm centred on z = -0.14. */
    out.push(roundedBox(new Mesh(), 0.52, 0.2, 0.16, 0.035, 0.012, -0.08, 4).done('fx:strobe'));
    out.push(roundedBox(new Mesh(), 0.26, 0.16, 0.3, 0.025, 0.012, -0.29, 3).done('fx:laser'));
    /* Hook clamp: a hook round a 50 mm tube running along x, a stem and a plate. */
    const hook = Array.from({ length: 15 }, (_, i) => { const a = -0.25 * Math.PI + i / 14 * 1.5 * Math.PI; return [0, Math.cos(a) * 0.033, -0.1 + Math.sin(a) * 0.033]; });
    const clamp = new Mesh();
    sweep(clamp, hook, [1, 0, 0], () => 0.012, () => 0.03, 0.5, true);
    roundedBox(clamp, 0.03, 0.03, 0.07, 0.008, 0.003, -0.07, 2);
    out.push(clamp.done('fx:clamp'));
    return out;
  }

  /* LED positions on a round front: a centre cell, a ring of six and a ring of twelve, as fractions of the radius. */
  const CELLS = Object.freeze([[0, 0]].concat(Array.from({ length: 6 }, (_, i) => [0.48 * Math.cos(i * TAU / 6), 0.48 * Math.sin(i * TAU / 6)]),
    Array.from({ length: 12 }, (_, i) => [0.9 * Math.cos(i * TAU / 12 + TAU / 24), 0.9 * Math.sin(i * TAU / 12 + TAU / 24)])));
  /* Where each head's lens sits, along +z from the tilt pivot. */
  const LENS_Z = Object.freeze({ spot: 0.177, beam: 0.195, wash: 0.136 });

  let meshes = null;
  global.ShowaveStageFixtures = Object.freeze({
    CELLS, LENS_Z,
    get meshes() { if (!meshes) meshes = Object.freeze(build()); return meshes; }
  });
})(typeof window !== 'undefined' ? window : globalThis);
