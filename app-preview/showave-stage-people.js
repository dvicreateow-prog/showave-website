/* SHOWAVE Stage people (showave-stage-real-people, 2026-11-17)
   ==========================================================================
   Proportioned 3D people for the Stage crowd, made in code: no model files,
   nothing downloaded, nothing stored. A torso with a neck, a sculpted head
   (nose, ears, jaw), hair, arms with elbows and hands, legs with knees, and
   shoes, as one mesh at four levels of detail.
   Every person differs through values the shaders work out from one seed per
   person: female or male build, a heavier build, skin tone, hair style, cap or
   head wrap, sleeve and trouser length, and clothes colours. People move by
   small joint turns in the vertex shader: standing, seated, bending the knees
   on the beat, jumping, one arm up, both arms up, clapping, holding a phone.
   Pure geometry and GLSL: no DOM, no state.
   Metres. x is the person's right, y is the way the person faces, z is up;
   the feet stand on z = 0 and an adult at scale 1 is 1.76 m tall. */
(function installShowaveStagePeople(global) {
  'use strict';
  if (global.ShowaveStagePeople) return;

  const PART = Object.freeze({ torso: 1, leg: 2, shoe: 3, hair: 4, head: 5, arm: 6, longHair: 7, brim: 8, phone: 9 });
  const LIMB = Object.freeze({ body: 0, armL: 1, armR: 2, legL: 3, legR: 4, head: 5 });
  const FLOATS = 16, TAU = Math.PI * 2;
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const bump = (v, c, w) => Math.exp(-(((v - c) / w) ** 2));
  const HEAD = Object.freeze({ x: 0, y: 0.012, z: 1.64, h: 0.118 });

  /* Torso rows from the crotch to the top of the neck: z, half width, half depth, centre y. */
  const TORSO = {
    base: [[0.80, 0.100, 0.088, 0], [0.86, 0.160, 0.108, -0.004], [0.93, 0.172, 0.116, -0.006], [1.00, 0.166, 0.110, -0.004], [1.08, 0.152, 0.100, 0], [1.18, 0.162, 0.106, 0.004],
      [1.28, 0.180, 0.118, 0.008], [1.37, 0.190, 0.116, 0.004], [1.43, 0.186, 0.100, 0], [1.47, 0.120, 0.078, -0.004], [1.50, 0.066, 0.064, -0.002], [1.56, 0.056, 0.058, 0.004]],
    female: [[0.80, 0.104, 0.090, 0], [0.86, 0.170, 0.114, -0.006], [0.93, 0.184, 0.124, -0.008], [1.00, 0.172, 0.114, -0.006], [1.08, 0.134, 0.092, 0], [1.18, 0.146, 0.102, 0.006],
      [1.28, 0.166, 0.126, 0.018], [1.37, 0.170, 0.110, 0.006], [1.43, 0.164, 0.092, 0], [1.47, 0.104, 0.070, -0.004], [1.50, 0.056, 0.056, -0.002], [1.56, 0.049, 0.052, 0.004]],
    heavy: [[0.80, 0.112, 0.100, 0], [0.86, 0.182, 0.130, 0.004], [0.93, 0.198, 0.146, 0.010], [1.00, 0.200, 0.156, 0.022], [1.08, 0.198, 0.166, 0.034], [1.18, 0.200, 0.164, 0.032],
      [1.28, 0.204, 0.146, 0.018], [1.37, 0.204, 0.128, 0.006], [1.43, 0.196, 0.108, 0], [1.47, 0.130, 0.086, -0.004], [1.50, 0.074, 0.072, -0.002], [1.56, 0.062, 0.064, 0.004]]
  };
  /* Right arm rows, shoulder to fingertips, hanging down: z, centre x, half width, half depth. The wrist is at 0.89. */
  const ARM = [[1.475, 0.203, 0.036, 0.040], [1.44, 0.207, 0.050, 0.056], [1.38, 0.212, 0.048, 0.054], [1.28, 0.218, 0.042, 0.047], [1.19, 0.223, 0.037, 0.040], [1.15, 0.225, 0.036, 0.038],
    [1.11, 0.227, 0.037, 0.039], [1.02, 0.229, 0.033, 0.035], [0.93, 0.231, 0.026, 0.029], [0.89, 0.232, 0.023, 0.027], [0.86, 0.233, 0.017, 0.038], [0.815, 0.234, 0.021, 0.046],
    [0.765, 0.235, 0.020, 0.045], [0.72, 0.235, 0.015, 0.036]];
  /* Right leg rows, hip to ankle: z, centre x, half width, half depth, centre y. The knee is at 0.49. */
  const LEG = [[0.94, 0.090, 0.060, 0.070, 0], [0.88, 0.092, 0.086, 0.094, 0], [0.78, 0.092, 0.080, 0.088, 0], [0.66, 0.090, 0.068, 0.074, 0], [0.55, 0.088, 0.056, 0.060, 0],
    [0.49, 0.088, 0.054, 0.058, 0.002], [0.43, 0.087, 0.053, 0.056, -0.004], [0.34, 0.086, 0.054, 0.058, -0.008], [0.20, 0.085, 0.046, 0.050, -0.005], [0.10, 0.085, 0.040, 0.044, -0.002],
    [0.05, 0.085, 0.039, 0.044, 0]];
  /* Right shoe rows, heel to toe: y, centre z, half width, half height. */
  const SHOE = [[-0.07, 0.038, 0.028, 0.030], [-0.045, 0.040, 0.040, 0.040], [0.0, 0.041, 0.043, 0.041], [0.06, 0.036, 0.045, 0.036], [0.125, 0.030, 0.044, 0.030], [0.175, 0.024, 0.036, 0.022]];
  /* Long hair lying behind the neck: z, half width, half depth, centre y. */
  const LONG_HAIR = [[1.63, 0.066, 0.050, -0.035], [1.56, 0.086, 0.056, -0.050], [1.48, 0.098, 0.050, -0.064], [1.41, 0.096, 0.040, -0.072], [1.36, 0.080, 0.028, -0.076]];

  /* Four levels of detail, nearest first. Row lists pick rows from the tables above; headU and hairU are heights on the head, -1 chin to 1 crown. */
  const DETAIL = [
    { torsoSeg: 12, torso: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], limbSeg: 8, arm: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], leg: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      shoeSeg: 6, shoe: [0, 1, 2, 3, 4, 5], headSeg: 32, headU: [-0.96, -0.85, -0.75, -0.58, -0.46, -0.39, -0.29, -0.21, -0.13, -0.04, 0.08, 0.16, 0.26, 0.42, 0.6, 0.78, 0.92, 0.98], hairU: [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.58, 0.76, 0.9],
      extraSeg: 8, longHair: [0, 1, 2, 3, 4] },
    { torsoSeg: 8, torso: [0, 2, 4, 6, 7, 8, 9, 10, 11], limbSeg: 5, arm: [0, 1, 3, 5, 7, 9, 11, 13], leg: [0, 1, 3, 5, 7, 9, 10],
      shoeSeg: 4, shoe: [0, 2, 3, 5], headSeg: 8, headU: [-0.9, -0.6, -0.3, -0.05, 0.25, 0.6, 0.88], hairU: [-0.55, -0.1, 0.3, 0.62, 0.88],
      extraSeg: 5, longHair: [0, 2, 4] },
    { torsoSeg: 6, torso: [0, 2, 4, 7, 9, 11], limbSeg: 3, arm: [0, 5, 9, 13], leg: [0, 5, 10], shoeSeg: 0, shoe: [], headSeg: 6, headU: [-0.72, -0.1, 0.6], hairU: null, extraSeg: 0, longHair: [] },
    { torsoSeg: 4, torso: [0, 4, 7, 11], limbSeg: 3, arm: [0, 13], leg: [1, 10], shoeSeg: 0, shoe: [], headSeg: 5, headU: [-0.6, 0.1, 0.72], hairU: null, extraSeg: 0, longHair: [] }
  ];

  function tables(build) {
    const armK = build === 'female' ? 0.86 : build === 'heavy' ? 1.2 : 1, armShift = build === 'female' ? -0.02 : build === 'heavy' ? 0.012 : 0;
    const legShift = build === 'female' ? 0.004 : build === 'heavy' ? 0.012 : 0;
    const legK = z => build === 'female' ? (z > 0.6 ? 1.03 : 0.92) : build === 'heavy' ? (z > 0.3 ? 1.18 : 1.08) : 1;
    return {
      torso: TORSO[build],
      arm: ARM.map(([z, cx, rx, ry]) => { const k = z < 0.895 ? mix(1, armK, 0.5) : armK; return [z, cx + armShift, rx * k, ry * k]; }),
      leg: LEG.map(([z, cx, rx, ry, cy]) => [z, cx + legShift, rx * legK(z), ry * legK(z), cy]),
      shoeX: 0.085 + legShift
    };
  }

  /* One closed ring of points around the z axis; a higher power gives a squarer outline. */
  function ringZ(n, cx, cy, z, rx, ry, power, phase) {
    const pts = [], e = 2 / (power || 2);
    for (let k = 0; k < n; k++) {
      const a = TAU * (k + (phase || 0)) / n, c = Math.cos(a), s = Math.sin(a);
      pts.push([cx + rx * Math.sign(c) * Math.pow(Math.abs(c), e), cy + ry * Math.sign(s) * Math.pow(Math.abs(s), e), z]);
    }
    return pts;
  }
  /* One closed ring around the y axis (for shoes). */
  function ringY(n, cx, y, cz, rx, rz) {
    const pts = [], e = 2 / 2.6;
    for (let k = 0; k < n; k++) {
      const a = TAU * (k + 0.5) / n, c = Math.cos(a), s = Math.sin(a);
      pts.push([cx + rx * Math.sign(c) * Math.pow(Math.abs(c), e), y, cz + rz * Math.sign(s) * Math.pow(Math.abs(s), e)]);
    }
    return pts;
  }

  /* The head: u runs from -1 (under the chin) to 1 (crown); angle 0 is the person's right, a quarter turn is the face. */
  function headPoint(u, angle, extra) {
    const cs = Math.cos(angle), sn = Math.sin(angle);
    const s = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.3)), 1 / 2.1);
    const w = 0.0775 * s * mix(0.72, 1, smooth(-0.95, -0.05, u));
    const front = 0.096 * s * mix(0.86, 1, smooth(-1, -0.25, u)), back = 0.101 * s * mix(0.5, 1, smooth(-0.9, -0.1, u));
    let x = w * cs, y = (sn >= 0 ? front : back) * sn;
    const fromFace = Math.atan2(cs, sn);
    y += 0.009 * bump(fromFace, 0, 0.16) * bump(u, 0.03, 0.33); // nose bridge
    y += 0.008 * bump(Math.abs(fromFace), 0.62, 0.25) * bump(u, -0.10, 0.25); // cheekbones
    y += 0.021 * bump(fromFace, 0, 0.24) * bump(u, -0.13, 0.17);                                   /* nose */
    y += 0.004 * bump(fromFace, 0, 0.6) * bump(u, 0.2, 0.1);                                      /* brow */
    y -= 0.005 * (bump(fromFace, 0.4, 0.16) + bump(fromFace, -0.4, 0.16)) * bump(u, 0.08, 0.1);   /* eye sockets */
    y += 0.005 * bump(fromFace, 0, 0.3) * bump(u, -0.45, 0.09);                                   /* lips */
    y += 0.007 * bump(fromFace, 0, 0.35) * bump(u, -0.78, 0.14);                                  /* chin */
    x += Math.sign(cs) * 0.013 * bump(Math.abs(fromFace), Math.PI / 2 + 0.08, 0.2) * bump(u, -0.08, 0.2); /* ears */
    if (extra) { const l = Math.hypot(x, y) || 1; x += x / l * extra; y += y / l * extra; }
    return [HEAD.x + x, HEAD.y + y, HEAD.z + HEAD.h * u + (extra ? extra * Math.max(0, u) : 0)];
  }
  /* Where the hair stops, as a height on the head, for each angle: high on the forehead, low at the nape. */
  function hairline(angle) {
    const f = Math.sin(angle);
    return f > 0 ? mix(0.10, 0.60, Math.pow(f, 1.2)) : mix(0.10, -0.60, Math.pow(-f, 0.7));
  }

  /* Builds the points of one person at one level of detail for one build. The order of points is the same for every build. */
  function geometry(d, build) {
    const T = tables(build), g = { pos: [], meta: [], special: [], pieces: [] };
    const add = (rings, part, rig, capA, capB, special) => {
      const base = g.pos.length, n = rings[0].length, tris = [];
      const put = (p) => { g.pos.push([p[0], p[1], p[2]]); const r = rig(p); g.meta.push([r[0], r[1], r[2], part]); g.special.push(special ? special(p) : null); };
      rings.forEach(r => r.forEach(put));
      for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) {
        const a = base + i * n + k, b = base + i * n + (k + 1) % n, c = base + (i + 1) * n + (k + 1) % n, e = base + (i + 1) * n + k;
        tris.push([a, b, c], [a, c, e]);
      }
      if (capA) { const centre = g.pos.length; put(capA); for (let k = 0; k < n; k++) tris.push([centre, base + (k + 1) % n, base + k]); }
      if (capB) { const centre = g.pos.length, last = base + (rings.length - 1) * n; put(capB); for (let k = 0; k < n; k++) tris.push([centre, last + k, last + (k + 1) % n]); }
      g.pieces.push({ base, count: g.pos.length - base, tris });
    };

    const torso = d.torso.map(i => T.torso[i]);
    /* A four-sided torso is turned so its flat sides face front and back, and widened to keep its width. */
    const square = d.torsoSeg <= 4, tk = square ? 1.25 : 1;
    const torsoRings = torso.map(([z, rx, ry, cy]) => {
      const ring = ringZ(d.torsoSeg, 0, cy, z, rx * tk, ry * tk, 2.5, square ? 0.5 : 0);
      if (d === DETAIL[0] && z < 1.39) {
        for (const p of ring) {
          const fold = Math.sin(29 * p[0] + 9 * z) * 0.007 * bump(z, 1.13, 0.17);
          p[1] += Math.sign(p[1] - cy) * fold;
        }
      }
      return ring;
    });
    // Extend the tapered neck into the jaw so turning the head never exposes an open rim.
    const neck = torso[torso.length - 1];
    torsoRings.push(ringZ(d.torsoSeg, 0, -0.004, 1.606, neck[1] * 0.77, neck[2] * 0.79, 2, square ? 0.5 : 0));
    add(torsoRings, PART.torso,
      p => p[2] > 1.485 ? [LIMB.head, smooth(1.49, 1.57, p[2]), 0] : [LIMB.body, 0, 0], [0, 0, torso[0][0] - 0.03], null);

    const fat = d.limbSeg <= 3 ? 1.22 : d.limbSeg <= 5 ? 1.06 : 1;
    for (const side of [1, -1]) {
      const arm = d.arm.map(i => T.arm[i]), tip = T.arm[T.arm.length - 1];
      // Taper the deltoid into the collarbone and leave the inner shoulder attached as the arm lifts.
      const shoulderRings = arm.map(([z, cx, rx, ry]) => {
        const shoulder = smooth(1.36, 1.475, z);
        return ringZ(d.limbSeg, side * (cx - 0.054 * shoulder), 0, z - 0.025 * shoulder,
          rx * fat + 0.022 * shoulder, ry * fat + 0.024 * shoulder, 2);
      });
      const armRig = p => [side > 0 ? LIMB.armR : LIMB.armL,
        1 - smooth(1.37, 1.45, p[2]) * (1 - smooth(0.12, 0.22, Math.abs(p[0]))), smooth(1.20, 1.10, p[2])];
      add(shoulderRings, PART.arm, armRig, [side * (T.arm[0][1] - 0.087), 0, 1.466], [side * tip[1], 0, 0.703]);
      const leg = d.leg.map(i => T.leg[i]).map(row => row.slice());
      if (!d.shoeSeg) { const foot = leg[leg.length - 1]; foot[0] = 0; foot[3] *= 1.5; foot[4] = 0.022; }
      const end = leg[leg.length - 1];
      add(leg.map(([z, cx, rx, ry, cy]) => ringZ(d.limbSeg, side * cx, cy, z, rx * fat, ry * fat, 2)), PART.leg,
        p => [side > 0 ? LIMB.legR : LIMB.legL, 1, smooth(0.56, 0.42, p[2])], [side * T.leg[0][1], 0, 0.965], [side * end[1], end[4], end[0] - (d.shoeSeg ? 0.012 : 0)]);
      if (d.shoeSeg) add(d.shoe.map(i => SHOE[i]).map(([y, cz, rx, rz]) => ringY(d.shoeSeg, side * T.shoeX, y, cz, rx, rz)), PART.shoe,
        () => [side > 0 ? LIMB.legR : LIMB.legL, 1, 2], [side * T.shoeX, -0.084, 0.034], [side * T.shoeX, 0.188, 0.022]);
    }

    const headRig = () => [LIMB.head, 1, 0];
    add(d.headU.map(u => Array.from({ length: d.headSeg }, (_, k) => headPoint(u, TAU * k / d.headSeg, 0))), PART.head, headRig,
      [HEAD.x, HEAD.y - 0.01, HEAD.z + HEAD.h * (d.headU[0] - 0.06)], [HEAD.x, HEAD.y, HEAD.z + HEAD.h]);

    if (d.hairU) {
      const volume = p => {
        const v = [p[0] - HEAD.x, p[1] - HEAD.y, (p[2] - (HEAD.z - 0.02)) * 1.1 + 0.02], l = Math.hypot(v[0], v[1], v[2]) || 1, k = p.vol == null ? 1 : p.vol;
        return { volume: [v[0] / l * k, v[1] / l * k, v[2] / l * k] };
      };
      const rings = d.hairU.map(u => Array.from({ length: d.headSeg }, (_, k) => {
        const a = TAU * k / d.headSeg, edge = hairline(a), uu = Math.max(u, edge), p = headPoint(uu, a, 0.007);
        p.vol = smooth(0, 0.45, uu - edge); return p;
      }));
      add(rings, PART.hair, headRig, null, [HEAD.x, HEAD.y, HEAD.z + HEAD.h + 0.007], volume);
    }
    if (d.extraSeg) {
      const collapse = anchor => p => ({ collapse: [anchor[0] - p[0], anchor[1] - p[1], anchor[2] - p[2]] });
      const long = d.longHair.map(i => LONG_HAIR[i]);
      add(long.map(([z, rx, ry, cy]) => ringZ(d.extraSeg, 0, cy, z, rx, ry, 2)), PART.longHair, p => [LIMB.head, smooth(1.42, 1.58, p[2]), 0], [0, -0.03, 1.66], [0, -0.078, 1.34], collapse([0, -0.02, 1.62]));
      add([1.690, 1.703].map(z => ringZ(d.extraSeg, 0, 0.098, z, 0.072, 0.066, 2)), PART.brim, headRig, [0, 0.098, 1.688], [0, 0.098, 1.705], collapse([0, 0.03, 1.69]));
      add([0.7275, 0.8725].map(z => ringZ(4, 0.2345, 0.03, z, 0.0495, 0.0064, 2, 0.5)), PART.phone, () => [LIMB.armR, 1, 1], [0.2345, 0.03, 0.727], [0.2345, 0.03, 0.873], collapse([0.2345, 0, 0.8]));
    }
    return g;
  }

  /* Turns the points into one drawable mesh: position, normal, joint data, and the two shape changes per point. */
  function buildMesh(level) {
    const d = DETAIL[level], base = geometry(d, 'base'), female = geometry(d, 'female'), heavy = geometry(d, 'heavy');
    const count = base.pos.length, P = base.pos, normals = Array.from({ length: count }, () => [0, 0, 0]), indices = [];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    base.pieces.forEach(piece => {
      const centre = [0, 0, 0];
      for (let i = piece.base; i < piece.base + piece.count; i++) { centre[0] += P[i][0] / piece.count; centre[1] += P[i][1] / piece.count; centre[2] += P[i][2] / piece.count; }
      let volume = 0;
      piece.tris.forEach(([a, b, c]) => { const n = cross(sub(P[b], P[a]), sub(P[c], P[a])), r = sub(P[a], centre); volume += n[0] * r[0] + n[1] * r[1] + n[2] * r[2]; });
      const tris = volume < 0 ? piece.tris.map(([a, b, c]) => [a, c, b]) : piece.tris;
      tris.forEach(([a, b, c]) => {
        const n = cross(sub(P[b], P[a]), sub(P[c], P[a]));
        if (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] < 1e-18) return;
        [a, b, c].forEach(i => { normals[i][0] += n[0]; normals[i][1] += n[1]; normals[i][2] += n[2]; });
        indices.push(a, b, c);
      });
      for (let i = piece.base; i < piece.base + piece.count; i++) {
        const n = normals[i], l = Math.hypot(n[0], n[1], n[2]);
        if (l > 1e-9) { n[0] /= l; n[1] /= l; n[2] /= l; } else { const r = sub(P[i], centre), rl = Math.hypot(r[0], r[1], r[2]) || 1; n[0] = r[0] / rl; n[1] = r[1] / rl; n[2] = r[2] / rl; }
      }
    });
    const vertices = new Float32Array(count * FLOATS);
    for (let i = 0; i < count; i++) {
      const o = i * FLOATS, meta = base.meta[i], sp = base.special[i], part = meta[3];
      vertices.set(P[i], o); vertices.set(normals[i], o + 3); vertices.set(meta, o + 6);
      if (sp && sp.volume) vertices.set(sp.volume, o + 10);
      else if (sp && sp.collapse) vertices.set(sp.collapse, o + 10);
      else if (part !== PART.head && part !== PART.hair) { vertices.set(sub(female.pos[i], P[i]), o + 10); vertices.set(sub(heavy.pos[i], P[i]), o + 13); }
    }
    return { vertices, indices: new Uint16Array(indices), triangles: indices.length / 3, points: count };
  }

  const SHARED_GLSL = `
float h1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }`;

  const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 iA;
layout(location=3) in vec4 iB;
layout(location=4) in vec4 iC;
layout(location=5) in vec4 aRig;
layout(location=6) in vec3 aMorphA;
layout(location=7) in vec3 aMorphB;
uniform mat4 uViewProj; uniform float uTime, uBounce, uBeat;
uniform vec3 uArmJoints[6];
out vec3 vWorld; out vec3 vNormal; out vec3 vRest; out vec3 vTop;
flat out float vPart; flat out vec4 vTraits; flat out vec4 vLook;
out vec2 vAvatarUV;
flat out vec3 vSkin; flat out vec3 vHair; flat out vec3 vLegs; flat out vec3 vShoes; flat out vec3 vFabric;
${SHARED_GLSL}
vec3 skinTone(float k) {
  vec3 a = vec3(0.150, 0.085, 0.055), b = vec3(0.290, 0.170, 0.110), c = vec3(0.470, 0.310, 0.220), d = vec3(0.680, 0.500, 0.400);
  return k < 0.4 ? mix(a, b, k / 0.4) : k < 0.75 ? mix(b, c, (k - 0.4) / 0.35) : mix(c, d, (k - 0.75) / 0.25);
}
vec3 pick7(float k, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, vec3 f, vec3 g) {
  return k < 0.26 ? a : k < 0.44 ? b : k < 0.60 ? c : k < 0.72 ? d : k < 0.83 ? e : k < 0.93 ? f : g;
}
void turnX(inout vec3 p, inout vec3 n, vec3 o, float a) { float c = cos(a), s = sin(a); p -= o; p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c) + o; n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c); }
void turnY(inout vec3 p, inout vec3 n, vec3 o, float a) { float c = cos(a), s = sin(a); p -= o; p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c) + o; n = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c); }
void turnZ(inout vec3 p, inout vec3 n, vec3 o, float a) { float c = cos(a), s = sin(a); p -= o; p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z) + o; n = vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z); }
void main() {
  float seed = iC.y, seated = step(0.5, iC.z), standing = 1.0 - seated;
  float female = step(0.5, h1(seed * 3.1 + 1.0));
  float heavy = max(0.0, h1(seed * 5.3 + 2.0) * 1.7 - 0.9);
  float pick = h1(seed * 7.7 + 3.0);
  /* Hair: 0 short, 1 full, 2 long, 3 cap, 4 head wrap, 5 shaved. */
  float style = female > 0.5 ? (pick < 0.36 ? 2.0 : pick < 0.56 ? 0.0 : pick < 0.76 ? 1.0 : pick < 0.90 ? 4.0 : 3.0)
                             : (pick < 0.50 ? 0.0 : pick < 0.64 ? 5.0 : pick < 0.76 ? 1.0 : pick < 0.95 ? 3.0 : 2.0);
  int part = int(aRig.w + 0.5), limb = int(aRig.x + 0.5);
  float E = clamp(uBounce, 0.0, 1.3), kind = h1(seed * 11.3 + 4.0), mood = h1(seed * 13.9 + 5.0);
  float phone = step(0.93, kind) * standing * smoothstep(0.2, 0.5, E);
  vec3 p = aPos, n = aNormal;
  if (part == 4) p += aMorphA * (style < 0.5 ? 0.006 : style < 1.5 ? 0.026 + 0.022 * h1(seed * 2.3) : style < 2.5 ? 0.016 : style < 3.5 ? 0.012 : style < 4.5 ? 0.038 : 0.0006);
  else if (part == 7) p += aMorphA * (1.0 - step(1.5, style) * step(style, 2.5));
  else if (part == 8) p += aMorphA * (1.0 - step(2.5, style) * step(style, 3.5));
  else if (part == 9) p += aMorphA * (1.0 - phone);
  else if (part != 5 && part != 10) p += aMorphA * female + aMorphB * heavy;
  vAvatarUV = aMorphA.xy;

  float t = uTime, ph = iB.w * 6.2831853;
  float beat = uBeat + (h1(seed * 17.1) - 0.5) * 0.24;
  float off = 0.5 - 0.5 * cos(6.2831853 * beat);          /* 0 on the beat, 1 between beats */
  float bop = E * standing * (0.4 + 0.6 * h1(seed * 41.0));
  float jumper = step(h1(seed * 43.0), 0.28) * smoothstep(0.85, 1.0, E) * standing;
  float bend = bop * 0.30 * (1.0 - off);
  float lift = jumper * 0.2 * pow(off, 1.5) - 0.84 * (1.0 - cos(bend)) * standing;
  float hip = mix(bend, 1.5, seated), knee = mix(-2.0 * bend, -1.5, seated);
  float wide = 0.012 * heavy + 0.004 * female;

  if (limb == 1 || limb == 2) {
    float sgn = limb == 2 ? 1.0 : -1.0;
    float f = 0.05 + 0.05 * sin(t * 0.6 + ph + sgn), a = 0.09 + 0.05 * h1(seed * 23.0 + sgn), tw = 0.25, e = 0.2 + 0.14 * h1(seed * 29.0 + sgn);
    /* At rest not everyone lets both arms hang: some hold something in front of them, some fold their arms. */
    float rest = h1(seed * 33.0);
    if (seated > 0.5) {
      float lap = h1(seed * 39.0);
      if (lap < 0.4) { f = 0.28 + 0.06 * h1(seed * 87.0 + sgn); e = 0.85 + 0.2 * h1(seed * 89.0 + sgn); a = 0.05; tw = 0.45; }   /* hands on the thighs */
      else if (lap < 0.75) { f = 0.15; e = 1.05; a = 0.0; tw = 0.95; }                                                          /* hands together in the lap */
      else { f = 0.3; e = 1.6; tw = 1.25; a = -0.02; }                                                                         /* arms folded */
    }
    else if (rest < 0.22) { if ((h1(seed * 35.0) < 0.5 ? 1.0 : -1.0) * sgn > 0.0) { f = 0.34; e = 1.32; tw = 0.5; } }
    else if (rest < 0.34) { f = 0.3; e = 1.6; tw = 1.25; a = -0.02; }
    float f2 = f, a2 = a, tw2 = tw, e2 = e;
    if (kind < 0.30) {
      if ((h1(seed * 31.0) < 0.5 ? 1.0 : -1.0) * sgn > 0.0) { f2 = 2.55 + 0.30 * off; e2 = 0.75 - 0.5 * off; a2 = 0.12; tw2 = 0.2; }
    } else if (kind < 0.55) {
      f2 = 2.72; a2 = 0.22 - sgn * 0.26 * sin(3.14159265 * beat + ph * 0.2); e2 = 0.28 + 0.1 * off; tw2 = 0.0;
    } else {
      float high = step(0.8, h1(seed * 37.0)) * standing;
      f2 = mix(1.05, 2.45, high); tw2 = 0.9; e2 = mix(1.25, 0.55, high); a2 = 0.05 + 0.40 * off;
    }
    float turn = step(mood, 0.12 + 0.62 * E) * step(0.05, E) * smoothstep(0.30, 0.62, 0.5 + 0.5 * sin(t * (0.21 + 0.17 * h1(seed * 19.7)) + ph));
    if (seated > 0.5 && kind < 0.55) turn = 0.0;
    f = mix(f, f2, turn); a = mix(a, a2, turn); tw = mix(tw, tw2, turn); e = mix(e, e2, turn);
    if (limb == 2) { f = mix(f, 1.95, phone); e = mix(e, 0.95, phone); a = mix(a, 0.1, phone); tw = mix(tw, 0.35, phone); }
    float sx = sgn * (0.207 - 0.02 * female + 0.012 * heavy), ex = sgn * (0.225 - 0.02 * female + 0.012 * heavy);
    vec3 shoulder = vec3(sx, 0.0, 1.44);
    vec3 elbow = vec3(ex, 0.0, 1.15);
    if (part == 10) {
      int joint = limb == 2 ? 3 : 0;
      shoulder = uArmJoints[joint]; elbow = uArmJoints[joint + 1];
      float handed = h1(seed * 57.0 + sgn);
      float settle = sin(t * (0.51 + 0.34 * handed) + ph + 1.7 * sgn);
      float reach = smoothstep(0.1, 1.35, f);
      // Fingers soften at rest, opening as the arm reaches; each hand settles at its own pace.
      float curl = clamp(0.53 + 0.26 * handed + 0.09 * settle - 0.45 * reach, 0.12, 0.94);
      p += aMorphB * curl;
      float wrist = aMorphA.z;
      vec3 wristAt = uArmJoints[joint + 2];
      turnX(p, n, wristAt, wrist * (0.06 + 0.09 * settle - 0.13 * reach));
      turnZ(p, n, wristAt, wrist * sgn * (0.10 * settle + 0.13 * seated));
      e += 0.055 * settle + 0.065 * (handed - 0.5);
      f += 0.034 * sin(t * 0.74 + ph + sgn) + 0.04 * (mood - 0.5);
      // Offset folded forearms so both palms don't occupy the same space.
      if (tw > 0.8) e += sgn * 0.13;
    }
    turnX(p, n, elbow, e * aRig.z);
    turnZ(p, n, shoulder, sgn * tw * aRig.y);
    turnY(p, n, shoulder, -sgn * a * aRig.y);
    turnX(p, n, shoulder, f * aRig.y);
  } else if (limb == 3 || limb == 4) {
    float sgn = limb == 4 ? 1.0 : -1.0;
    vec3 hipAt = vec3(sgn * (0.09 + wide), 0.0, 0.92), kneeAt = vec3(sgn * (0.088 + wide), 0.0, 0.49);
    if (aRig.z > 1.5) {
      vec3 ankle = vec3(sgn * (0.085 + wide), 0.0, 0.08), moved = ankle, none = vec3(0.0);
      turnX(moved, none, kneeAt, knee); turnX(moved, none, hipAt, hip);
      p += moved - ankle;
    } else { turnX(p, n, kneeAt, knee * aRig.z); turnX(p, n, hipAt, hip * aRig.y); }
  } else if (limb == 5) {
    vec3 neck = vec3(0.0, 0.0, 1.5);
    float attention = t * (0.13 + 0.10 * mood) + ph;
    float gaze = mix(h1(seed * 47.0 + floor(attention)), h1(seed * 47.0 + floor(attention) + 1.0), smoothstep(0.64, 0.87, fract(attention)));
    float look = (gaze - 0.5) * 0.72 + 0.045 * sin(t * 0.73 + ph);
    float nod = 0.07 - 0.11 * E * (1.0 - off) * standing + 0.04 * sin(t * 0.43 + ph);
    turnZ(p, n, neck, look * aRig.y); turnX(p, n, neck, nod * aRig.y);
  }
  float lean = (0.05 * (h1(seed * 55.0) - 0.5) + 0.02 * sin(t * 0.5 + ph) + 0.05 * E * sin(3.14159265 * beat + ph * 0.3) * (0.3 + 0.7 * h1(seed * 53.0))) * standing;
  turnY(p, n, vec3(0.0), lean);
  p.z += lift;
  // Scale seated bodies around the seat contact point so shorter guests stay on the cushion.
  float bodyScale = iA.w * (1.0 - 0.06 * female);
  if (seated > 0.5 && limb != 3 && limb != 4) {
    float recline = (mood - 0.42) * 0.19 + 0.012 * sin(t * 0.7 + ph);
    turnX(p, n, vec3(0.0, 0.0, 0.92), recline);
  }
  p *= bodyScale;
  p.z += seated * 0.84 * (1.0 - bodyScale);
  float yaw = iC.x + (h1(seed * 59.0) - 0.5) * mix(0.7, 0.25, seated), c = cos(yaw), s = sin(yaw);
  vWorld = iA.xyz + vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
  vNormal = vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
  vRest = aPos; vTop = iB.rgb; vPart = aRig.w;
  /* Each person's colours and clothes, chosen here once a point and handed on unchanged across each triangle. */
  float tone = pow(h1(seed * 61.0 + 7.0), 1.6);
  vSkin = skinTone(tone);
  vHair = tone > 0.86 && h1(seed * 65.0) > 0.7 ? vec3(0.30, 0.21, 0.11) : mix(vec3(0.016, 0.014, 0.013), vec3(0.075, 0.045, 0.028), step(0.72, h1(seed * 63.0)) * (0.4 + 0.6 * tone));
  vLegs = pick7(h1(seed * 67.0), vec3(0.085, 0.135, 0.260), vec3(0.030, 0.030, 0.035), vec3(0.045, 0.065, 0.120), vec3(0.400, 0.340, 0.230), vec3(0.200, 0.200, 0.220), vec3(0.600, 0.600, 0.580), vec3(0.150, 0.180, 0.100));
  vShoes = pick7(h1(seed * 69.0), vec3(0.030, 0.030, 0.032), vec3(0.700, 0.700, 0.690), vec3(0.190, 0.115, 0.065), vec3(0.060, 0.060, 0.070), vec3(0.160, 0.050, 0.050), vec3(0.520, 0.510, 0.480), vec3(0.070, 0.100, 0.200));
  vFabric = pick7(h1(seed * 71.0), vec3(0.700, 0.450, 0.040), vec3(0.560, 0.045, 0.230), vec3(0.040, 0.330, 0.460), vec3(0.650, 0.170, 0.035), vec3(0.090, 0.380, 0.140), vec3(0.330, 0.090, 0.480), vec3(0.720, 0.700, 0.660));
  float cut = h1(seed * 73.0), dress = female * step(0.70, h1(seed * 75.0));
  vLook = vec4(cut < 0.12 ? -1.0 : cut < 0.67 ? 0.34 : cut < 0.75 ? 0.7 : 0.985, dress > 0.5 ? 0.46 + 0.2 * h1(seed * 81.0) : (h1(seed * 83.0) < 0.84 ? 0.975 : 0.42), dress, step(0.86, h1(seed * 77.0)));
  vTraits = vec4(step(0.72, h1(seed * 85.0)) * (1.0 - female), female, style, phone);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;

  /* The fragment shader needs the Stage's lighting functions, so the renderer passes them in. */
  function fragment(lighting) {
    return `#version 300 es
precision highp float;
${lighting}
in vec3 vWorld; in vec3 vNormal; in vec3 vRest; in vec3 vTop;
flat in float vPart; flat in vec4 vTraits; flat in vec4 vLook;
in vec2 vAvatarUV;
flat in vec3 vSkin; flat in vec3 vHair; flat in vec3 vLegs; flat in vec3 vShoes; flat in vec3 vFabric;
uniform int uLod;
uniform sampler2D uFaces;
uniform bool uFacesReady;
out vec4 outColor;
${SHARED_GLSL}
float strands(float style) {
  /* Strands for combed hair, a fine grain for full hair, so hair does not read as a smooth shell. */
  float around = atan(vRest.x, vRest.y - 0.012);
  return style > 0.5 && style < 1.5 ? 0.78 + 0.22 * sin(vRest.x * 520.0) * sin(vRest.y * 540.0) * sin(vRest.z * 500.0) : 0.80 + 0.20 * sin(around * 46.0 + vRest.z * 150.0 + style * 7.0);
}
void main() {
  int part = int(vPart + 0.5);
  float beard = vTraits.x, female = vTraits.y, style = vTraits.z, sleeve = vLook.x, reach = vLook.y, dress = vLook.z;
  vec3 skin = vSkin, hair = vHair, legs = vLegs, shoes = vShoes, fabric = vFabric, top = vTop;
  if (vLook.w > 0.5) top *= 0.72 + 0.28 * step(0.0, sin(vRest.z * 130.0));
  bool jacket = sleeve > 0.9 && dress < 0.5;
  bool buttonShirt = sleeve > 0.0 && dress < 0.5 && !jacket && vLook.w < 0.5;
  vec3 jacketCloth = mix(legs, top, 0.22);
  vec3 base = jacket ? jacketCloth : top; float gloss = 0.04; vec3 glow = vec3(0.0);
  vec3 hd = vRest - vec3(0.0, 0.012, 1.64);
  if (part == 10) {
    vec4 surface = texture(uFaces, vAvatarUV);
    if (surface.a < 0.40) discard;
    base = surface.rgb;
    // Keep the authored cloth pattern, with a subtle wardrobe tint below the collar.
    if (vAvatarUV.x < 0.3333) {
      float garment = smoothstep(0.91,1.04,vRest.z) * (1.0 - smoothstep(1.34,1.45,vRest.z));
      base *= mix(vec3(1.0), vec3(0.62) + vTop * 0.65, 0.46 * garment);
    }
    gloss = vRest.z > 1.46 ? 0.15 : 0.06;
  } else if (part == 1) {
    float scoop = 1.472 - 0.04 * smoothstep(0.0, 0.07, vRest.y) * (1.0 - smoothstep(0.03, 0.085, abs(vRest.x))) * (0.4 + 0.6 * female);
    if (vRest.z > scoop) { base = skin * mix(0.78, 1.0, smoothstep(0.03, -0.03, vRest.y)); gloss = 0.2; }
    else if (vRest.z < 1.035 && dress < 0.5) base = legs;
    else {
      float collar = 1.0 - smoothstep(0.006, 0.017, scoop - vRest.z);
      float waist = exp(-14.0 * abs(vRest.z - 1.09));
      float folds = sin(68.0 * vRest.z + 7.0 * sin(9.0 * vRest.x) + 11.0 * vRest.y);
      if ((jacket || buttonShirt) && vRest.y > 0.0 && uLod < 2) {
        float chest = clamp((vRest.z - 1.09) / 0.38, 0.0, 1.0);
        float x = abs(vRest.x);
        float panel = x - (0.012 + 0.066 * chest);
        vec3 shirt = jacket ? mix(top, vec3(0.79,0.77,0.72), 0.72) : top;
        float placket = 1.0 - smoothstep(0.005, 0.008, x);
        shirt *= 1.0 - 0.16 * placket;
        float button = length(vec2(vRest.x, mod(vRest.z - 1.05, 0.071) - 0.0355));
        shirt = mix(shirt, vec3(0.67), 0.72 * (1.0 - smoothstep(0.002,0.004,button)));
        base = jacket ? mix(shirt, jacketCloth, smoothstep(-0.002,0.002,panel)) : shirt;
        if (jacket && panel > 0.0) base *= 1.0 + 0.26 * chest * (1.0 - smoothstep(0.014,0.024,panel));
        float collarTip = abs(vRest.z - (1.407 + 0.85 * abs(x - 0.044)));
        if (x < 0.081 && vRest.z > 1.40) base *= 1.0 - 0.24 * (1.0 - smoothstep(0.001,0.005,collarTip));
      }
      base *= (1.0 - 0.34 * collar) * (1.0 + 0.12 * waist * folds);
    }
  } else if (part == 6) {
    float along = (1.46 - vRest.z) / 0.57;
    if (along > sleeve) { base = skin; gloss = 0.2; }
    else {
      float cuff = 1.0 - smoothstep(0.0,0.042,sleeve - along);
      float elbow = exp(-20.0 * abs(vRest.z - 1.15));
      base *= 1.0 - 0.19 * cuff + 0.13 * elbow * sin(85.0 * vRest.z + 20.0 * vRest.y);
    }
  } else if (part == 2) {
    float along = (0.93 - vRest.z) / 0.85;
    base = along < reach ? (dress > 0.5 ? top : legs) : skin;
    if (along >= reach) gloss = 0.2;
    else if (uLod < 2) {
      float crease = exp(-20.0 * abs(vRest.z - 0.49)) + 0.65 * exp(-26.0 * abs(vRest.z - 0.14));
      base *= 1.0 + 0.17 * crease * sin(78.0 * vRest.z + 22.0 * vRest.x);
    }
    if (uLod >= 2 && vRest.z < 0.085) base = shoes;
  } else if (part == 3) {
    float upper = smoothstep(0.010, 0.019, vRest.z);
    base = mix(mix(shoes, vec3(0.28), 0.48), shoes, upper); gloss = 0.15;
  }
  else if (part == 5) {
    base = skin * mix(0.84, 1.0, smoothstep(-0.11, -0.065, hd.z)); gloss = 0.22;
    float u = hd.z / 0.118, facing = hd.y / max(length(hd.xy), 1e-4);
    if (uLod >= 2) {
      float edge = facing > 0.0 ? mix(0.10, 0.60, pow(facing, 1.2)) : mix(0.10, -0.60, pow(-facing, 0.7));
      if (u > edge) { base = style > 4.5 ? mix(skin, hair, 0.45) : style > 3.5 ? fabric : style > 2.5 && u > 0.3 ? fabric : hair; gloss = 0.1; }
    } else if (uFacesReady) {
      // Rest-space projection keeps eyes and lips registered as the head animates.
      vec2 cell = vec2(step(0.30, skin.r), female);
      vec2 uv = clamp(vec2(0.50 - hd.x * 4.9, 0.483 - hd.z * 4.8), 0.01, 0.99);
      vec3 portrait = texture(uFaces, (uv + cell) * 0.5).rgb;
      vec3 cheek = mix(vec3(0.50,0.335,0.245), vec3(0.64,0.465,0.345), cell.x);
      cheek += female * vec3(0.045,0.035,0.032);
      float mask = smoothstep(0.24, 0.58, facing) * (1.0 - smoothstep(0.058,0.073,abs(hd.x))) * smoothstep(-0.112,-0.087,hd.z)
                 * (1.0 - smoothstep(0.063,0.092,hd.z));
      base = mix(base, skin * clamp(portrait / cheek, 0.08, 2.5), mask);
    } else if (hd.y > 0.035) {
      vec2 f = vec2(abs(hd.x), hd.z);
      vec2 eye = (f - vec2(0.0305, 0.012)) / vec2(0.0105, 0.0052);
      float white = smoothstep(1.0, 0.72, length(eye));
      base = mix(base, vec3(0.50, 0.47, 0.44), white);
      base = mix(base, vec3(0.035, 0.022, 0.016), white * smoothstep(0.0056, 0.0042, length(f - vec2(0.0305, 0.012))));
      base = mix(base, skin * 0.45, 0.8 * smoothstep(0.0030, 0.0012, abs(f.y - 0.0185)) * smoothstep(0.0145, 0.0115, abs(f.x - 0.0305)));
      base = mix(base, hair + 0.02, 0.9 * smoothstep(0.0034, 0.0016, abs(f.y - 0.0285 + 6.0 * (f.x - 0.031) * (f.x - 0.031))) * smoothstep(0.0170, 0.0125, abs(f.x - 0.0310)));
      vec2 mouth = vec2(hd.x, hd.z + 0.0535) / vec2(0.0215, 0.0056);
      base = mix(base, mix(skin * 0.6, vec3(0.34, 0.085, 0.085), 0.3 + 0.4 * female), smoothstep(1.0, 0.7, length(mouth)));
      base *= 1.0 - 0.3 * smoothstep(0.0075, 0.003, length(vec2((f.x - 0.008) * 1.2, hd.z + 0.0275)));
    }
    if (beard > 0.5 && uLod < 2) base = mix(base, hair + 0.015, 0.32 * (1.0 - smoothstep(-0.062, -0.019, hd.z)) * smoothstep(-0.02, 0.02, hd.y) * smoothstep(0.7, 1.0, length(vec2(hd.x, hd.z + 0.0535) / vec2(0.02, 0.0075))));
  } else if (part == 4) {
    base = style > 4.5 ? mix(skin, hair, 0.45) : style > 3.5 ? fabric * (0.75 + 0.25 * step(0.0, sin(hd.z * 260.0 + hd.x * 90.0))) : style > 2.5 && hd.z > 0.035 ? fabric : (hair + 0.012) * strands(style);
    gloss = 0.2;
  } else if (part == 7) { base = (hair + 0.012) * strands(style); gloss = 0.2; }
  else if (part == 8) base = fabric;
  else if (part == 9) { base = vec3(0.02); glow = vec3(0.50, 0.66, 1.0) * 1.6 * vTraits.w; }
  vec3 N = normalize(vNormal);
  if (uLod == 0 && ((part == 1 && vRest.z < 1.46) || (part == 6 && (1.46 - vRest.z) / 0.57 < sleeve))) {
    // Broad fabric ridges catch light across the chest and gather above the waist and elbows.
    float angle = atan(vRest.y, vRest.x);
    float gather = part == 6 ? exp(-15.0 * abs(vRest.z - 1.16)) : exp(-9.0 * abs(vRest.z - 1.10));
    float phase = 55.0 * vRest.z + 3.8 * sin(2.0 * angle + vRest.z * 3.0);
    N = normalize(N + vec3(0.0,0.0,0.22 * gather * cos(phase)));
    float thread = vRest.z * 1350.0 + 1.3 * sin(angle * 24.0);
    base *= 1.0 + 0.035 * sin(thread) * (1.0 - smoothstep(0.6,3.0,fwidth(thread)));
  }
  vec3 diff, spec;
  stageLightPBR(vWorld, N, base, gloss, diff, spec);
  // Broad reflected light keeps cheeks, eye sockets and cloth readable on the shadow side.
  // It follows the venue illumination, including blackout.
  vec3 indirect = uAmbient + 0.14 * uSunColor + 0.18 * uHouse;
  diff += indirect * mix(0.34, 0.75, smoothstep(1.38, 1.56, vRest.z));
  float shade = mix(0.42, 1.0, smoothstep(0.05, 1.3, vRest.z));
  vec3 col = base * diff * shade + spec * mix(vec3(0.5), base, 0.4) + glow;
  outColor = vec4(finish(col, vWorld), 1.0);
}`;
  }

  let lods = null;
  global.ShowaveStagePeople = Object.freeze({
    PART, LIMB, FLOATS, VS, fragment,
    /* The meshes, nearest first; built once, on first use. */
    get lods() { if (!lods) lods = Object.freeze(DETAIL.map((_, level) => buildMesh(level))); return lods; }
  });
})(typeof window !== 'undefined' ? window : globalThis);
