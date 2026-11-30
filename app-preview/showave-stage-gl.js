/* SHOWAVE Stage: WebGL2 stage renderer (showave-stage-phase-c, 2026-11-16)
   ==========================================================================
   GPU-first previsualisation for the Stage workspace and GSL5 3D previews.
   Draws instanced solids lit by spot/wash/gobo lights, specular deck sheen,
   live video/visual LED screen surfaces, gobo-broken additive haze beams,
   GPU effect particles, lens glows, and adaptive HDR Kawase bloom + ACES
   filmic tone mapping. No libraries, no per-frame allocation in hot paths,
   and idle views cost zero GPU time.

   World axes match GSL5 fixture positions: x = left (-) to right (+) seen
   from front of house, y = downstage (-) to upstage (+), z = up. Metres. */
(function installShowaveStageGL(global) {
  'use strict';
  if (global.ShowaveStageGL) return;

  const MAX_LIGHTS = 96;
  /* Pictures the screens can show at once: slot 0 is the Screens menu, 1-4 the live sources a screen chooses, 5 the Grid
     Tool pixel maps, 6 each display's own still picture or holding slide (one atlas) and 7 each display's own video (a
     second, smaller atlas, so a playing video never re-sends the still pictures). */
  const SCREEN_SLOTS = 8;
  /* Proportioned 3D people (showave-stage-people.js). A page that does not load it keeps the simple block figures. */
  const People = global.ShowaveStagePeople || null;

  /* ------------------------------------------------------------ mat4 (column-major, GL order) */
  const identity = () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
  function multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    for (let i = 0; i < 4; i++) {
      const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
      out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return out;
  }
  function perspective(out, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out.fill(0); out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1; out[14] = 2 * far * near * nf;
    return out;
  }
  function orthographic(out, l, r, b, t, n, f) {
    out.fill(0); out[0] = 2 / (r - l); out[5] = 2 / (t - b); out[10] = -2 / (f - n);
    out[12] = -(r + l) / (r - l); out[13] = -(t + b) / (t - b); out[14] = -(f + n) / (f - n); out[15] = 1;
    return out;
  }
  function lookAt(out, eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1; zx /= len; zy /= len; zz /= len;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz);
    if (len < 1e-6) { xx = 1; xy = 0; xz = 0; } else { xx /= len; xy /= len; xz /= len; }
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }
  function invert(out, a) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  }
  function translate(m, x, y, z) {
    m[12] += m[0] * x + m[4] * y + m[8] * z; m[13] += m[1] * x + m[5] * y + m[9] * z;
    m[14] += m[2] * x + m[6] * y + m[10] * z; m[15] += m[3] * x + m[7] * y + m[11] * z;
    return m;
  }
  function rotateZ(m, rad) {
    const s = Math.sin(rad), c = Math.cos(rad);
    for (let i = 0; i < 4; i++) { const a0 = m[i], a1 = m[4 + i]; m[i] = a0 * c + a1 * s; m[4 + i] = a1 * c - a0 * s; }
    return m;
  }
  function rotateX(m, rad) {
    const s = Math.sin(rad), c = Math.cos(rad);
    for (let i = 0; i < 4; i++) { const a1 = m[4 + i], a2 = m[8 + i]; m[4 + i] = a1 * c + a2 * s; m[8 + i] = a2 * c - a1 * s; }
    return m;
  }
  function rotateY(m, rad) {
    const s = Math.sin(rad), c = Math.cos(rad);
    for (let i = 0; i < 4; i++) { const a0 = m[i], a2 = m[8 + i]; m[i] = a0 * c - a2 * s; m[8 + i] = a0 * s + a2 * c; }
    return m;
  }
  function scale(m, x, y, z) { for (let i = 0; i < 4; i++) { m[i] *= x; m[4 + i] *= y; m[8 + i] *= z; } return m; }
  const transformPoint = (m, p) => {
    const x = p[0], y = p[1], z = p[2], w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
  };
  const Mat4 = Object.freeze({ identity, multiply, perspective, orthographic, lookAt, invert, translate, rotateX, rotateY, rotateZ, scale, transformPoint });

  /* ---------------------------------------------------------------- meshes (position + normal) */
  function cubeMesh() {
    const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const v = [], idx = [];
    faces.forEach(n => {
      const u = n[0] ? [0, 1, 0] : [1, 0, 0], w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const base = v.length / 6;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => v.push(
        n[0] * .5 + (u[0] * a + w[0] * b) * .5, n[1] * .5 + (u[1] * a + w[1] * b) * .5, n[2] * .5 + (u[2] * a + w[2] * b) * .5, n[0], n[1], n[2]));
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    return { vertices: new Float32Array(v), indices: new Uint16Array(idx) };
  }
  function cylinderMesh(segments, arc) {
    const sweep = arc || Math.PI * 2, v = [], idx = [];
    for (let i = 0; i <= segments; i++) {
      const a = i / segments * sweep, c = Math.cos(a), s = Math.sin(a);
      v.push(c * .5, s * .5, 0, c, s, 0, c * .5, s * .5, 1, c, s, 0);
    }
    for (let i = 0; i < segments; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    [[0, -1], [1, 1]].forEach(([z, nz]) => {
      const centre = v.length / 6; v.push(0, 0, z, 0, 0, nz);
      for (let i = 0; i <= segments; i++) { const a = i / segments * sweep; v.push(Math.cos(a) * .5, Math.sin(a) * .5, z, 0, 0, nz); }
      for (let i = 0; i < segments; i++) {
        if (nz < 0) idx.push(centre, centre + 2 + i, centre + 1 + i);
        else idx.push(centre, centre + 1 + i, centre + 2 + i);
      }
    });
    if (sweep < Math.PI * 2 - 1e-6) {
      const a = [Math.cos(sweep) * .5, Math.sin(sweep) * .5], b = [.5, 0], n = [Math.sin(sweep), -(Math.cos(sweep) - 1)];
      const l = Math.hypot(n[0], n[1]) || 1, nx = -n[0] / l, ny = -n[1] / l, base = v.length / 6;
      [[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], 1], [a[0], a[1], 1]].forEach(p => v.push(p[0], p[1], p[2], nx, ny, 0));
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return { vertices: new Float32Array(v), indices: new Uint16Array(idx) };
  }
  function personMesh() {
    const v = [], idx = [], cube = cubeMesh();
    const part = (cx, cy, cz, sx, sy, sz) => {
      const base = v.length / 6;
      for (let i = 0; i < cube.vertices.length; i += 6) v.push(cx + cube.vertices[i] * sx, cy + cube.vertices[i + 1] * sy, cz + cube.vertices[i + 2] * sz, cube.vertices[i + 3], cube.vertices[i + 4], cube.vertices[i + 5]);
      cube.indices.forEach(k => idx.push(base + k));
    };
    part(-0.1, 0, 0.42, 0.14, 0.17, 0.84); part(0.1, 0, 0.42, 0.14, 0.17, 0.84);
    part(0, 0, 1.13, 0.4, 0.22, 0.6); part(-0.25, 0, 1.12, 0.09, 0.11, 0.56); part(0.25, 0, 1.12, 0.09, 0.11, 0.56);
    part(0, 0, 1.58, 0.19, 0.21, 0.24);
    return { vertices: new Float32Array(v), indices: new Uint16Array(idx) };
  }
  function coneMesh(segments) {
    const v = [], idx = [];
    for (let i = 0; i < segments; i++) {
      const a0 = i / segments * Math.PI * 2, a1 = (i + 1) / segments * Math.PI * 2, am = (a0 + a1) / 2;
      const base = v.length / 6;
      v.push(0, 0, 0, Math.cos(am), Math.sin(am), 0);
      v.push(Math.cos(a0), Math.sin(a0), 1, Math.cos(a0), Math.sin(a0), 0);
      v.push(Math.cos(a1), Math.sin(a1), 1, Math.cos(a1), Math.sin(a1), 0);
      idx.push(base, base + 1, base + 2);
    }
    return { vertices: new Float32Array(v), indices: new Uint16Array(idx) };
  }
  /* A closed unit frustum for the volumetric beam pass: a ring at z 0 and a ring at z 1 with a cap on each, wound so
     the outside faces are counter-clockwise. The vertex shader gives each ring its own radius. */
  function frustumMesh(segments) {
    const v = [], idx = [];
    for (let z = 0; z < 2; z++) for (let i = 0; i < segments; i++) { const a = i / segments * Math.PI * 2; v.push(Math.cos(a), Math.sin(a), z, 0, 0, 0); }
    v.push(0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0);
    const c0 = segments * 2, c1 = c0 + 1;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments, b0 = i, b1 = j, t0 = segments + i, t1 = segments + j;
      idx.push(b0, b1, t1, b0, t1, t0, c0, b1, b0, c1, t0, t1);
    }
    return { vertices: new Float32Array(v), indices: new Uint16Array(idx) };
  }
  function quadMesh() {
    return {
      vertices: new Float32Array([-.5, 0, -.5, 0, 0, 0, .5, 0, -.5, 1, 0, 0, .5, 0, .5, 1, 1, 0, -.5, 0, .5, 0, 1, 0]),
      indices: new Uint16Array([0, 1, 2, 0, 2, 3])
    };
  }
  function spriteMesh() {
    return { vertices: new Float32Array([-1, -1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, -1, 1, 0, 0, 0, 0]), indices: new Uint16Array([0, 1, 2, 0, 2, 3]) };
  }

  /* ---------------------------------------------------------------- shaders */
  const INSTANCE_MATRIX_VS = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 iM0;
layout(location=3) in vec4 iM1;
layout(location=4) in vec4 iM2;
layout(location=5) in vec4 iM3;
layout(location=6) in vec4 iColor;
layout(location=7) in vec4 iEmit;
uniform mat4 uViewProj;`;
  const SOLID_VS = `#version 300 es
${INSTANCE_MATRIX_VS}
out vec3 vWorld; out vec3 vNormal; out vec4 vColor; out vec4 vEmit;
void main() {
  mat4 M = mat4(iM0, iM1, iM2, iM3);
  vec4 w = M * vec4(aPos, 1.0);
  vWorld = w.xyz; vNormal = mat3(M) * aNormal; vColor = iColor; vEmit = iEmit;
  gl_Position = uViewProj * w;
}`;
  const LIGHTING_GLSL = `
#define MAXL ${MAX_LIGHTS}
layout(std140) uniform Lights { vec4 lp[MAXL]; vec4 ld[MAXL]; vec4 lc[MAXL]; vec4 lg[MAXL]; };
uniform int uLightCount;
uniform vec3 uCamPos, uAmbient, uSunDir, uSunColor, uHouse, uRoom;
uniform float uFog, uExposure;
uniform int uToneMap;
float goboPattern(int gid, vec2 uv, float rot) {
  if (gid <= 0) return 1.0;
  float c = cos(rot), s = sin(rot);
  vec2 p = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);
  float r = length(p), a = atan(p.y, p.x);
  if (gid == 1) {
    float center = smoothstep(0.28, 0.14, r);
    float ring = 0.0;
    for (int k = 0; k < 6; k++) {
      float ka = float(k) * 1.0471975;
      ring = max(ring, smoothstep(0.24, 0.11, length(p - vec2(cos(ka), sin(ka)) * 0.56)));
    }
    return clamp(max(center, ring), 0.08, 1.0);
  }
  if (gid == 2) return mix(0.22, 1.0, smoothstep(0.15, 0.65, cos(a * 6.0))) * smoothstep(1.05, 0.35, r);
  if (gid == 3) return mix(0.12, 1.0, smoothstep(-0.12, 0.18, sin(p.x * 11.0)));
  if (gid == 4) return mix(0.18, 1.0, smoothstep(-0.15, 0.25, cos(r * 16.0)));
  return mix(0.2, 1.0, smoothstep(0.05, 0.55, cos(a * 3.0))) * smoothstep(1.05, 0.3, r);
}
void stageLightPBR(vec3 P, vec3 N, vec3 baseCol, float specMul, out vec3 diffOut, out vec3 specOut) {
  vec3 V = normalize(uCamPos - P);
  float lum = dot(baseCol, vec3(0.2126, 0.7152, 0.0722));
  float rough = mix(0.42, 0.22, smoothstep(0.35, 0.65, lum));
  float shininess = mix(20.0, 64.0, 1.0 - rough);
  diffOut = uAmbient * (0.62 + 0.38 * N.z) + uSunColor * max(dot(N, uSunDir), 0.0) + uHouse * (0.25 + 0.75 * max(N.z, 0.0));
  specOut = vec3(0.0);
  if (dot(uSunColor, uSunColor) > 0.001) {
    vec3 H = normalize(uSunDir + V);
    specOut += uSunColor * pow(max(dot(N, H), 0.0), shininess) * 0.22 * specMul;
  }
  for (int i = 0; i < MAXL; i++) {
    if (i >= uLightCount) break;
    vec3 L = lp[i].xyz - P; float d = length(L); L /= max(d, 1e-4);
    float cosA = dot(-L, ld[i].xyz);
    float soft = clamp(lg[i].z, 0.0, 1.0);
    float cosIn = mix(lc[i].w, mix(ld[i].w, lc[i].w, 0.3), soft);
    float spot = smoothstep(ld[i].w, max(cosIn, ld[i].w + 0.004), cosA);
    if (spot <= 0.0) continue;
    int gid = int(lg[i].x + 0.5);
    if (gid > 0) {
      vec3 ax = abs(ld[i].z) < 0.94 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
      vec3 bu = normalize(cross(ld[i].xyz, ax)), bv = cross(ld[i].xyz, bu);
      float along = max(dot(-L, ld[i].xyz), 0.1);
      float tanMax = sqrt(max(0.002, 1.0 - ld[i].w * ld[i].w)) / max(ld[i].w, 0.1);
      vec2 proj = vec2(dot(-L, bu), dot(-L, bv)) / (along * max(tanMax, 0.08));
      spot *= mix(goboPattern(gid, proj, lg[i].y), 1.0, soft * 0.85);
    }
    float att = spot / (1.0 + d * d * lp[i].w);
    float ndl = max(dot(N, L), 0.0);
    diffOut += lc[i].rgb * att * ndl;
    if (specMul > 0.01 && lg[i].w > 0.01 && ndl > 0.0) {
      vec3 H = normalize(L + V);
      specOut += lc[i].rgb * att * pow(max(dot(N, H), 0.0), shininess) * 0.35 * specMul * lg[i].w;
    }
  }
}
vec3 stageLight(vec3 P, vec3 N) { vec3 d, s; stageLightPBR(P, N, vec3(0.2), 0.0, d, s); return d; }
vec3 toneCurve(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
/* Keeps the hue of strong coloured light: the peak channel follows the curve and the others keep their ratio, so a red pool stays red instead of clipping to white. */
vec3 toneACES(vec3 x) {
  float m = max(x.r, max(x.g, x.b));
  if (m <= 1e-5) return vec3(0.0);
  float tm = min((m * (2.51 * m + 0.03)) / (m * (2.43 * m + 0.59) + 0.14), 1.0);
  return clamp(mix(x * (tm / m), toneCurve(x), 0.3 + 0.25 * smoothstep(3.0, 24.0, m)), 0.0, 1.0);
}
vec3 finish(vec3 col, vec3 P) {
  float fog = 1.0 - exp(-uFog * length(uCamPos - P));
  col = mix(col, uRoom, clamp(fog, 0.0, 0.85));
  col = max(col, vec3(0.0));
  if (uToneMap == 0) return col;
  return toneACES(col * uExposure);
}`;
  const SOLID_FS = `#version 300 es
precision highp float;
${LIGHTING_GLSL}
in vec3 vWorld; in vec3 vNormal; in vec4 vColor; in vec4 vEmit;
out vec4 outColor;
void main() {
  vec3 N = normalize(vNormal);
  if (dot(N, uCamPos - vWorld) < 0.0) N = -N;
  vec3 diff, spec;
  stageLightPBR(vWorld, N, vColor.rgb, vColor.a, diff, spec);
  vec3 col = vColor.rgb * diff + spec * mix(vec3(0.6), vColor.rgb, 0.35) + vEmit.rgb * vEmit.a;
  outColor = vec4(finish(col, vWorld), 1.0);
}`;
  const SCREEN_VS = `#version 300 es
${INSTANCE_MATRIX_VS}
layout(location=8) in vec4 iUv;
layout(location=9) in vec4 iSize;
out vec3 vWorld; out vec3 vNormal; out vec2 vUv; out vec2 vLocalUv; out vec4 vColor; out vec4 vEmit; out vec4 vSize;
void main() {
  mat4 M = mat4(iM0, iM1, iM2, iM3);
  vec4 w = M * vec4(aPos, 1.0);
  vWorld = w.xyz; vNormal = mat3(M) * vec3(0.0, -1.0, 0.0);
  vLocalUv = aNormal.xy;
  vUv = mix(iUv.xy, iUv.zw, aNormal.xy); vColor = iColor; vEmit = iEmit; vSize = iSize;
  gl_Position = uViewProj * w;
}`;
  const SCREEN_FS = `#version 300 es
precision highp float;
${LIGHTING_GLSL}
uniform float uScreenLevel;
uniform sampler2D uScreenTex; uniform sampler2D uScreenTex1; uniform sampler2D uScreenTex2; uniform sampler2D uScreenTex3; uniform sampler2D uScreenTex4; uniform sampler2D uScreenTex5;
uniform sampler2D uScreenTex6; uniform sampler2D uScreenTex7;
uniform int uHasScreenTex;
in vec3 vWorld; in vec3 vNormal; out vec4 outColor; in vec2 vUv; in vec2 vLocalUv; in vec4 vColor; in vec4 vEmit; in vec4 vSize;
float seam(float v, float cell, float width) { float f = fract(v / cell); return step(f, width / cell) + step(1.0 - width / cell, f); }
void main() {
  vec2 size = vSize.xy;
  vec2 p = (vLocalUv - 0.5) * size; /* the face itself, not its picture: seams at the real cabinet size (2026-11-26) */
  float shape = vEmit.x;
  if (shape > 0.5 && shape < 1.5) { vec2 q = (vLocalUv - 0.5) * 2.0; if (dot(q, q) > 1.0) discard; }
  if (shape > 1.5 && shape < 2.5) { float r = min(size.x, size.y) * 0.5; vec2 q = abs(p) - (size * 0.5 - r); if (length(max(q, 0.0)) > r) discard; }
  if (shape > 2.5) { /* shaped panels (2026-11-30): 3-6 a quarter circle, 7-10 a right triangle; cut corner 0 tl, 1 tr, 2 br, 3 bl */
    float code = floor(shape + 0.5), k = mod(code - 3.0, 4.0); vec2 q = vLocalUv;
    if (k > 0.5 && k < 2.5) q.x = 1.0 - q.x; if (k > 1.5) q.y = 1.0 - q.y; /* the cut corner to (0, 1), the top left */
    if (code < 6.5) { vec2 d = q - vec2(1.0, 0.0); if (dot(d, d) > 1.0) discard; } else if (q.y > q.x) discard; }
  if (!gl_FrontFacing) {
    vec3 N = normalize(-vNormal);
    outColor = vec4(finish(vec3(0.05) * stageLight(vWorld, N), vWorld), 1.0);
    return;
  }
  vec2 cab = max(vEmit.zw, vec2(0.05));
  float seams = clamp(seam(p.x + size.x * 0.5, cab.x, 0.006) + seam(p.y + size.y * 0.5, cab.y, 0.006), 0.0, 1.0);
  float pitchFreq = 260.0;
  float diode = 0.91 + 0.09 * sin(p.x * pitchFreq) * sin(p.y * pitchFreq);
  vec3 content = vec3(0.0);
  float mode = vEmit.y;
  if (mode > 0.5 && mode < 1.5) {
    float top = step(0.36, vUv.y);
    float bar = floor(vUv.x * 7.0);
    vec3 bars = vec3(bar < 4.0 ? 0.75 : 0.0, (bar < 2.0 || (bar > 2.5 && bar < 4.5)) ? 0.75 : 0.0, (mod(bar, 2.0) < 0.5) ? 0.75 : 0.0);
    vec3 ramp = vec3(fract(vUv.x * 0.999));
    content = mix(ramp, bars, top);
    float ring = abs(length(p) - min(size.x, size.y) * 0.32);
    content = mix(content, vec3(0.95), step(ring, min(size.x, size.y) * 0.012));
    float border = step(min(min(vUv.x, 1.0 - vUv.x) * size.x, min(vUv.y, 1.0 - vUv.y) * size.y), min(size.x, size.y) * 0.02);
    content = mix(content, vColor.rgb, border);
  } else if (mode > 1.5 && mode < 2.5) {
    content = vColor.rgb * (0.55 + 0.45 * vUv.y);
  } else if (mode > 2.5) {
    int slot = int(vSize.z + 0.5);
    if (((uHasScreenTex >> slot) & 1) == 1) {
      vec2 uv = clamp(vUv, vec2(0.001), vec2(0.999));
      content = slot == 0 ? textureLod(uScreenTex, uv, 0.0).rgb : slot == 1 ? textureLod(uScreenTex1, uv, 0.0).rgb : slot == 2 ? textureLod(uScreenTex2, uv, 0.0).rgb
        : slot == 3 ? textureLod(uScreenTex3, uv, 0.0).rgb : slot == 4 ? textureLod(uScreenTex4, uv, 0.0).rgb : slot == 5 ? textureLod(uScreenTex5, uv, 0.0).rgb
        : slot == 6 ? textureLod(uScreenTex6, uv, 0.0).rgb : textureLod(uScreenTex7, uv, 0.0).rgb;
    } else {
      content = vec3(0.03, 0.035, 0.045);
    }
  }
  vec3 emit = content * vColor.a * uScreenLevel * 1.55;
  emit *= (1.0 - seams * 0.58) * diode;
  vec3 N = normalize(vNormal);
  vec3 diff, spec;
  stageLightPBR(vWorld, N, vec3(0.03), 0.25, diff, spec);
  vec3 lit = vec3(0.022) * diff + spec * 0.25;
  outColor = vec4(finish(lit + emit, vWorld), 1.0);
}`;
  const BEAM_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 iA;
layout(location=3) in vec4 iB;
layout(location=4) in vec4 iC;
layout(location=5) in vec4 iOptics;
uniform mat4 uViewProj;
out vec3 vWorld; out vec3 vN; out float vZ; out vec4 vC; out vec2 vSection; out vec4 vOptics;
void main() {
  vec3 d = normalize(iB.xyz);
  vec3 t = abs(d.z) < 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 u = normalize(cross(d, t)); vec3 v = cross(d, u);
  float L = iA.w, r = iB.w * L;
  vec3 radial = u * aNormal.x + v * aNormal.y;
  vec3 w = iA.xyz + d * (aPos.z * L) + (u * aPos.x + v * aPos.y) * (aPos.z * r);
  vWorld = w; vN = radial; vZ = aPos.z; vC = iC; vSection = aPos.xy; vOptics = iOptics;
  gl_Position = uViewProj * vec4(w, 1.0);
}`;
  const BEAM_FS = `#version 300 es
precision highp float;
uniform vec3 uCamPos; uniform float uHaze; uniform float uTime;
in vec3 vWorld; in vec3 vN; in float vZ; in vec4 vC; in vec2 vSection; in vec4 vOptics;
out vec4 outColor;
/* Haze is never even: slow drifting smoke makes the beams brighter and darker along their length. */
float hz(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hz(i), hz(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hz(i + vec3(0.0, 1.0, 0.0)), hz(i + vec3(1.0, 1.0, 0.0)), f.x), f.y);
  float b = mix(mix(hz(i + vec3(0.0, 0.0, 1.0)), hz(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hz(i + vec3(0.0, 1.0, 1.0)), hz(i + vec3(1.0, 1.0, 1.0)), f.x), f.y);
  return mix(a, b, f.z);
}
float beamGobo(int gid, float a) {
  if (gid <= 0) return 1.0;
  if (gid == 1) return 0.32 + 0.68 * smoothstep(0.1, 0.72, cos(a * 6.0));
  if (gid == 2) return 0.28 + 0.72 * smoothstep(0.0, 0.65, cos(a * 6.0));
  if (gid == 3) return 0.26 + 0.74 * smoothstep(0.0, 0.5, abs(sin(a * 4.0)));
  if (gid == 4) return 0.45 + 0.55 * smoothstep(-0.2, 0.7, cos(a * 8.0));
  return 0.25 + 0.75 * smoothstep(0.0, 0.6, cos(a * 3.0));
}
void main() {
  vec3 V = normalize(uCamPos - vWorld);
  float edge = abs(dot(normalize(vN), V));
  float laser = vC.a < 0.0 ? 1.0 : 0.0;
  float soft = clamp(vOptics.z, 0.0, 1.0);
  float edgeTerm = mix(mix(edge * edge, pow(edge, 1.15), soft), sqrt(edge), laser);
  float fall = mix(pow(max(1.0 - vZ, 0.0), 1.25) * 0.55 + (1.0 - vZ) * 0.45, 1.0 - 0.5 * vZ, laser);
  float core = 1.0 + 1.65 * exp(-vZ * 9.0);
  int gid = int(vOptics.x + 0.5);
  float shaft = 1.0;
  if (laser < 0.5 && gid > 0 && vZ > 0.0001) {
    float angle = atan(vSection.y, vSection.x) + vOptics.y;
    shaft = mix(beamGobo(gid, angle), 1.0, soft * 0.8);
  }
  float smoke = 0.62 * vnoise(vWorld * 0.55 + vec3(0.0, 0.0, -uTime * 0.11)) + 0.38 * vnoise(vWorld * 1.6 + vec3(uTime * 0.06, -uTime * 0.04, 0.0));
  smoke = mix(0.45 + 1.1 * smoke, 1.0, laser * 0.6);
  float a = uHaze * abs(vC.a) * edgeTerm * fall * core * shaft * smoke * 0.2;
  outColor = vec4(vC.rgb * a, a);
}`;
  /* Volumetric beams (stage-beams-20261126). Each beam is a light with a lens: a frustum that starts at the lens and
     widens by its beam angle. The fragment shader walks the camera's ray through that frustum and adds up the light the
     haze throws back: the same light spread over a wider cross-section further from the lens (so a narrow beam stays
     crisp and a wide wash fades), a soft edge set by frost, the gobo's own pattern as shafts in the air, slow drifting
     smoke, and an end at the first surface the ray meets (read from a copy of the scene's depth). The cone shader above
     stays for lasers and for machines where this pass cannot run. */
  const GOBO_GLSL = LIGHTING_GLSL.slice(LIGHTING_GLSL.indexOf('float goboPattern'), LIGHTING_GLSL.indexOf('void stageLightPBR'));
  /* How bright a beam reads in the haze: a 1 m wide beam at full with the Haze slider at its default comes out near a third of white. */
  const BEAM_GAIN = 0.1;
  const VBEAM_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=2) in vec4 iA;
layout(location=3) in vec4 iB;
layout(location=4) in vec4 iC;
layout(location=5) in vec4 iOptics;
uniform mat4 uViewProj;
flat out vec4 vA; flat out vec4 vB; flat out vec4 vC; flat out vec4 vOptics;
void main() {
  vec3 d = normalize(iB.xyz);
  vec3 t = abs(d.z) < 0.95 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 u = normalize(cross(d, t)); vec3 v = cross(d, u);
  float tanH = max(iB.w, 0.004);
  /* The lens: stated by the fixture, or a usual front lens for that beam angle (metres, radius). */
  float lens = iOptics.w > 0.0 ? iOptics.w : clamp(0.045 + tanH * 0.3, 0.05, 0.13);
  float soft = clamp(iOptics.z, 0.0, 1.0);
  float pad = 1.0 + mix(0.07, 0.55, soft) + 0.06;
  float reach = iA.w * 1.12 + 0.3;
  float r = (lens + aPos.z * reach * tanH) * pad + 0.01;
  vec3 w = iA.xyz + d * (aPos.z * reach) + (u * aPos.x + v * aPos.y) * r;
  vA = iA; vB = vec4(d, tanH); vC = iC; vOptics = vec4(iOptics.xyz, lens);
  gl_Position = uViewProj * vec4(w, 1.0);
}`;
  const VBEAM_FS = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform mat4 uInvViewProj; uniform vec2 uInvSize; uniform float uHaze, uTime; uniform int uSteps;
uniform sampler2D uDepth; uniform sampler3D uNoise;
flat in vec4 vA; flat in vec4 vB; flat in vec4 vC; flat in vec4 vOptics;
out vec4 outColor;
${GOBO_GLSL}
float smokeCell(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return texture(uNoise, (i + f + 0.5) / 32.0).r; }
/* Haze is never even: billows about a metre and a half across with finer wisps inside them, drifting slowly. */
float smokeAt(vec3 p) {
  return 0.64 * smokeCell(p * 0.62 + vec3(uTime * 0.045, -uTime * 0.03, -uTime * 0.07)) + 0.36 * smokeCell(p * 1.9 + vec3(-uTime * 0.09, uTime * 0.11, uTime * 0.05));
}
void main() {
  /* The camera's ray through this pixel, and how far along it the first surface is. */
  vec2 uv = gl_FragCoord.xy * uInvSize, ndc = uv * 2.0 - 1.0;
  vec4 pn = uInvViewProj * vec4(ndc, -1.0, 1.0), pf = uInvViewProj * vec4(ndc, 1.0, 1.0);
  vec3 ro = pn.xyz / pn.w, rd = normalize(pf.xyz / pf.w - ro);
  vec4 ps = uInvViewProj * vec4(ndc, texture(uDepth, uv).r * 2.0 - 1.0, 1.0);
  float tScene = dot(ps.xyz / ps.w - ro, rd);
  vec3 d = vB.xyz;
  float tanH = vB.w, lens = vOptics.w, len = vA.w, soft = clamp(vOptics.z, 0.0, 1.0);
  float edgeW = mix(0.07, 0.55, soft);
  /* Heights are measured from the point where the beam's edges would meet behind the lens. */
  float zN = lens / tanH, zEnd = zN + len, zF = zEnd + len * 0.12 + 0.3;
  vec3 apex = vA.xyz - d * zN, co = ro - apex;
  float dv = dot(rd, d), cv = dot(co, d);
  float lo = 0.0, hi = tScene;
  if (abs(dv) > 1e-5) { float ta = (zN - cv) / dv, tb = (zF - cv) / dv; lo = max(lo, min(ta, tb)); hi = min(hi, max(ta, tb)); }
  else if (cv < zN || cv > zF) discard;
  /* Where the ray is inside the beam's cone, solved about the ray's closest pass to the axis so thin beams stay exact. */
  float tanE = tanH * (1.0 + edgeW), tan2 = tanE * tanE;
  vec3 rp = rd - d * dv; float rp2 = dot(rp, rp);
  float tc = rp2 > 1e-9 ? -dot(co - d * cv, rp) / rp2 : 0.0;
  vec3 cc = co + rd * tc; float ch = dot(cc, d); vec3 cp = cc - d * ch;
  float qa = rp2 - tan2 * dv * dv, qb = 2.0 * (dot(cp, rp) - tan2 * ch * dv), qc = dot(cp, cp) - tan2 * ch * ch;
  if (abs(qa) < 1e-8) qa = qa < 0.0 ? -1e-8 : 1e-8;
  float disc = qb * qb - 4.0 * qa * qc;
  if (qa > 0.0) {
    if (disc <= 0.0) discard;
    float sq = sqrt(disc);
    lo = max(lo, tc + (-qb - sq) / (2.0 * qa)); hi = min(hi, tc + (-qb + sq) / (2.0 * qa));
  } else if (disc > 0.0) {
    float sq = sqrt(disc);
    if (dv > 0.0) lo = max(lo, tc + (-qb - sq) / (2.0 * qa)); else hi = min(hi, tc + (-qb + sq) / (2.0 * qa));
  }
  if (!(hi > lo)) discard;
  /* Points are placed closer together towards the lens end of the ray, where the light changes fastest. */
  float hLo = cv + lo * dv, hHi = cv + hi * dv;
  float warp = clamp((max(hLo, hHi) / max(min(hLo, hHi), 1e-3) - 1.5) / 3.0, 0.0, 1.0);
  bool lensFirst = hLo <= hHi;
  int gid = int(vOptics.x + 0.5);
  /* A gobo's pattern needs more points across the beam; a wide wash, which has no fine detail, needs fewer. */
  int steps = uSteps < 1 ? 1 : uSteps;
  if (gid > 0) steps = min(24, steps * 2); else if (tanH > 0.3) steps = max(4, steps / 2 + 1);
  float n = float(steps), span = hi - lo;
  /* The points sit at the same fractions of every ray's path through the beam, so neighbouring pixels agree and the
     beam is smooth. Only a long path, where the points are far apart, gets a small per-pixel offset that changes
     with each frame, which the eye averages. */
  float jit = 0.5, sparse = clamp((span / n - 0.3) / 0.9, 0.0, 1.0);
  if (sparse > 0.0) jit = mix(0.5, fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(floor(uTime * 60.0), 64.0), vec2(0.06711056, 0.00583715)))), sparse);
  vec3 ax = abs(d.z) < 0.94 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 bu = normalize(cross(d, ax)), bv = cross(d, bu);
  float sum = 0.0;
  for (int i = 0; i < 24; i++) {
    if (i >= steps) break;
    float s = (float(i) + jit) / n, w, dw;
    if (lensFirst) { w = mix(s, s * s, warp); dw = mix(1.0, 2.0 * s, warp); }
    else { float k = 1.0 - s; w = 1.0 - mix(k, k * k, warp); dw = mix(1.0, 2.0 * k, warp); }
    vec3 q = co + rd * (lo + span * w);
    float h = dot(q, d); vec3 across = q - d * h;
    float R = h * tanH, x = length(across) / R;
    float prof = (1.0 - smoothstep(1.0 - edgeW, 1.0 + edgeW, x)) * mix(1.0 + 0.45 * exp(-x * x * 3.2), 1.85 * exp(-x * x * 1.5), soft);
    if (prof < 1e-4) continue;
    /* In the air a gobo is never in perfect focus, so its shafts keep a little light between them. */
    float shaft = gid > 0 ? mix(goboPattern(gid, vec2(dot(across, bu), dot(across, bv)) / R, vOptics.y), 1.0, 0.16 + 0.69 * soft) : 1.0;
    float tail = 1.0 - smoothstep(zEnd, zF, h);
    sum += prof * shaft * tail * (0.42 + 1.16 * smokeAt(q + apex)) * dw / (R * R);
  }
  float a = min(sum * span / n * uHaze * abs(vC.a) * ${BEAM_GAIN.toFixed(4)}, 9.0);
  outColor = vec4(vC.rgb * a, a);
}`;
  const GLOW_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=2) in vec4 iA;
layout(location=3) in vec4 iC;
uniform mat4 uViewProj; uniform vec3 uCamRight, uCamUp;
out vec2 vQ; out vec4 vC;
void main() {
  vec3 w = iA.xyz + (uCamRight * aPos.x + uCamUp * aPos.y) * iA.w;
  vQ = aPos.xy; vC = iC;
  gl_Position = uViewProj * vec4(w, 1.0);
}`;
  const GLOW_FS = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vC;
out vec4 outColor;
void main() {
  float r = dot(vQ, vQ);
  if (r > 1.0) discard;
  float g = (exp(-r * 6.5) * 0.55 + exp(-r * 55.0)) * (1.0 - r);
  float a = g * vC.a;
  outColor = vec4(vC.rgb * a, a);
}`;
  const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;
uniform mat4 uViewProj;
out vec4 vColor;
void main() { vColor = aColor; gl_Position = uViewProj * vec4(aPos, 1.0); }`;
  const LINE_FS = `#version 300 es
precision highp float;
in vec4 vColor; out vec4 outColor;
void main() { outColor = vColor; }`;
  /* Viewport look (kit viewport-look, 2026-11-18).
     Floor grid: one large quad on the floor around the camera; the lines are worked out for each pixel, so the grid has
     no edge, stays one pixel wide at any distance, subdivides as you zoom (0.1, 1, 10, 100 m) and fades with distance
     and towards the horizon. The X line is drawn in one colour and the Y line in another.
     Selection mask: the selected shapes drawn into the alpha channel only (see render). */
  const GRID_VS = `#version 300 es
uniform mat4 uViewProj; uniform vec3 uCentre; uniform float uExtent;
out vec3 vWorld;
void main() {
  vec2 c = vec2((gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4) ? 1.0 : -1.0, (gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5) ? 1.0 : -1.0);
  vWorld = vec3(uCentre.xy + c * uExtent, uCentre.z);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const GRID_FS = `#version 300 es
precision highp float;
uniform vec3 uEye, uLine, uAxisX, uAxisY; uniform vec4 uLevels; uniform float uOrtho;
in vec3 vWorld; out vec4 outColor;
float gridLine(vec2 p, vec2 dp, float cell) {
  vec2 g = abs(fract(p / cell - 0.5) - 0.5) / (dp / cell);
  return clamp(1.2 - min(g.x, g.y), 0.0, 1.0);   /* full strength on the pixel the line crosses, soft for a pixel beside it */
}
void main() {
  vec2 p = vWorld.xy, dp = max(fwidth(p), vec2(1e-6));
  /* Cells stay about ten pixels wide or more; never finer than 10 cm. t is how far the finest level has faded out. */
  float lod = max(log(max(dp.x, dp.y) * 10.0) * 0.4342945, -1.0);
  float l0 = floor(lod), t = lod - l0, cA = pow(10.0, l0), cB = cA * 10.0, cC = cB * 10.0;
  float a = max(gridLine(p, dp, cA) * uLevels.x * (1.0 - t), max(gridLine(p, dp, cB) * mix(uLevels.y, uLevels.x, t), gridLine(p, dp, cC) * uLevels.y));
  vec3 toEye = uEye - vWorld;
  float dist = length(toEye), graze = abs(toEye.z) / max(dist, 1e-4);
  float fade = uOrtho > 0.5 ? 1.0 : (1.0 - smoothstep(uLevels.w * 0.3, uLevels.w, dist)) * smoothstep(0.0, 0.1, graze);
  float axisFade = uOrtho > 0.5 ? 1.0 : (1.0 - smoothstep(uLevels.w * 0.6, uLevels.w, dist)) * smoothstep(0.0, 0.035, graze);
  a *= fade;
  vec3 col = uLine;
  float kx = clamp(1.3 - abs(p.y) / dp.y, 0.0, 1.0) * uLevels.z * axisFade, ky = clamp(1.3 - abs(p.x) / dp.x, 0.0, 1.0) * uLevels.z * axisFade;
  if (kx > 0.0) { col = mix(col, uAxisX, clamp(kx / max(a, 1e-4), 0.0, 1.0)); a = max(a, kx); }
  if (ky > 0.0) { col = mix(col, uAxisY, clamp(ky / max(a, 1e-4), 0.0, 1.0)); a = max(a, ky); }
  if (a < 0.004) discard;
  outColor = vec4(col, a);
}`;
  const MASK_VS = `#version 300 es
${INSTANCE_MATRIX_VS}
out float vMark;
void main() { mat4 M = mat4(iM0, iM1, iM2, iM3); vMark = iColor.r; gl_Position = uViewProj * (M * vec4(aPos, 1.0)); }`;
  const MASK_FS = `#version 300 es
precision highp float;
in float vMark; out vec4 outColor;
void main() { outColor = vec4(0.0, 0.0, 0.0, vMark); }`;
  const FX_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=2) in vec4 iA;
layout(location=3) in vec4 iB;
layout(location=4) in vec4 iC;
uniform mat4 uViewProj; uniform vec3 uCamRight, uCamUp; uniform float uTime;
out vec2 vQ; out vec4 vC;
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
void main() {
  float kind = iA.w, seed = iB.x, amount = iB.y, height = max(iB.z, 0.3), start = iC.x;
  vec3 dir = normalize(iC.yzw + vec3(0.0, 0.0, 1e-4)), ax = abs(dir.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 u = normalize(cross(dir, ax)), v = cross(dir, u);
  float life = kind < 0.5 ? 1.35 * sqrt(2.0 * height / 9.8) + 0.25 : kind < 1.5 ? 1.15 : kind < 2.5 ? 0.8 : kind < 3.5 ? 3.2 : 7.0;
  float t = start >= 0.0 ? (uTime - start) / life : fract(uTime / life + h1(seed));
  if (t < 0.0 || t > 1.0) amount = 0.0;
  t = clamp(t, 0.0, 1.0);
  vec3 p = iA.xyz; float size = 0.05, a = amount; vec3 col = vec3(1.0, 0.8, 0.4);
  float ang = h1(seed + 2.0) * 6.2832; vec3 side = u * cos(ang) + v * sin(ang);
  if (kind < 0.5) {
    float tt = t * life, vz = sqrt(19.6 * height) * (0.8 + 0.35 * h1(seed + 1.0)), sp = 0.55 * h1(seed + 3.0);
    p += (dir * vz + side * sp) * tt - vec3(0.0, 0.0, 4.9 * tt * tt);
    p.z = max(p.z, iA.z - 0.4);
    size = 0.045 + 0.025 * h1(seed + 4.0); col = mix(vec3(1.0, 0.95, 0.75), vec3(1.0, 0.5, 0.1), t); a *= (1.0 - t) * 1.5;
  } else if (kind < 1.5) {
    p += dir * t * height * (0.85 + 0.3 * h1(seed + 3.0)) + side * t * height * 0.16 * h1(seed + 1.0);
    size = 0.12 + t * height * 0.28; col = vec3(0.9, 0.94, 1.0); a *= (1.0 - t) * 0.28;
  } else if (kind < 2.5) {
    p += dir * t * height + side * 0.18 * h1(seed + 1.0) * (1.0 - t);
    size = 0.28 * (1.0 - 0.55 * t); col = mix(vec3(1.0, 0.82, 0.3), vec3(1.0, 0.22, 0.02), t); a *= (1.0 - t) * 0.85;
  } else if (kind < 3.5) {
    float rise = 0.3, shell = iB.w < 0.0 ? h1(floor(start * 10.0) + iA.x * 7.0) : iB.w;
    if (t < rise) { p += dir * height * t / rise; size = 0.06; col = vec3(1.0, 0.85, 0.6); a *= step(0.85, h1(seed + 9.0)) * 2.0; }
    else {
      float k = (t - rise) / (1.0 - rise), el = (h1(seed + 3.0) - 0.4) * 3.1416;
      vec3 d = vec3(cos(ang) * cos(el), sin(ang) * cos(el), sin(el));
      p += dir * height + d * (1.0 - exp(-k * 3.0)) * height * 0.36 - vec3(0.0, 0.0, k * k * 2.5);
      size = 0.07; col = mix(vec3(1.0, 0.96, 0.88), hue(shell), (iB.w > 1.5 ? 0.0 : 0.82) * smoothstep(0.0, 0.25, k)); a *= (1.0 - k) * 1.4;
    }
  } else {
    float tt = t * life, drag = 1.4, v0 = height * drag * (0.55 + 0.6 * h1(seed + 1.0));
    vec3 d = normalize(dir + side * 0.55 * h1(seed + 3.0));
    p += d * v0 / drag * (1.0 - exp(-drag * tt)) + vec3(sin(tt * 3.1 + seed) * 0.16, cos(tt * 2.3 + seed) * 0.16, -0.42 * tt);
    p.z = max(p.z, 0.02);
    size = 0.045; col = iB.w < 0.0 ? hue(h1(seed + 5.0)) : iB.w > 1.5 ? vec3(0.9 + 0.1 * h1(seed + 5.0)) : hue(iB.w + (h1(seed + 5.0) - 0.5) * 0.06);
    a *= (0.45 + 0.55 * abs(sin(tt * 9.0 + seed * 3.0))) * min(1.0, (1.0 - t) * 6.0) * 0.8;
  }
  vQ = aPos.xy; vC = vec4(col, a);
  gl_Position = uViewProj * vec4(p + (uCamRight * aPos.x + uCamUp * aPos.y) * size * step(0.0001, a), 1.0);
}`;
  const FX_FS = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vC; out vec4 outColor;
void main() { float r = dot(vQ, vQ); if (r > 1.0) discard; float g = exp(-r * 3.5) * (1.0 - r); float a = g * vC.a; outColor = vec4(vC.rgb * a, a); }`;
  const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; vNdc = p; gl_Position = vec4(p, 1.0, 1.0); }`;
  const SKY_FS = `#version 300 es
precision highp float;
uniform mat4 uInvViewProj; uniform vec3 uZenith, uHorizon, uGround; uniform float uStars, uExposure; uniform int uToneMap;
in vec2 vNdc; out vec4 outColor;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec4 a = uInvViewProj * vec4(vNdc, -1.0, 1.0), b = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(b.xyz / b.w - a.xyz / a.w);
  float up = d.z;
  vec3 col = up > 0.0 ? mix(uHorizon, uZenith, pow(clamp(up, 0.0, 1.0), 0.55)) : mix(uHorizon, uGround, clamp(-up * 6.0, 0.0, 1.0));
  if (uStars > 0.0 && up > 0.02) {
    vec3 cell = floor(d * 380.0), f = fract(d * 380.0) - 0.5;
    float h = hash(cell);
    if (h > 0.9965) col += vec3(0.9, 0.93, 1.0) * uStars * smoothstep(0.32, 0.0, length(f)) * (0.35 + 0.65 * fract(h * 97.0)) * smoothstep(0.02, 0.25, up);
  }
  outColor = vec4(uToneMap == 0 ? col : clamp((col * uExposure * (2.51 * col * uExposure + 0.03)) / (col * uExposure * (2.43 * col * uExposure + 0.59) + 0.14), 0.0, 1.0), 1.0);
}`;
  const CROWD_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 iA;
layout(location=3) in vec4 iB;
layout(location=4) in vec4 iC;
uniform mat4 uViewProj; uniform float uTime, uBounce;
out vec3 vWorld; out vec3 vNormal; out vec4 vColor; out float vH;
void main() {
  float c = cos(iC.x), s = sin(iC.x);
  vec3 p = aPos * iA.w;
  float t = uTime * 2.4 + iB.w * 6.2831;
  float jump = uBounce * max(0.0, sin(t)) * 0.22 * iA.w;
  float arms = uBounce * step(1.25, aPos.z) * step(0.2, abs(aPos.x)) * 0.35 * iA.w;
  p.z += jump + arms * max(0.0, sin(t + 0.6));
  vec3 r = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
  vWorld = iA.xyz + r; vNormal = vec3(aNormal.x * c - aNormal.y * s, aNormal.x * s + aNormal.y * c, aNormal.z); vColor = vec4(iB.rgb, iB.w); vH = aPos.z;
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;
  const CROWD_FS = `#version 300 es
precision highp float;
${LIGHTING_GLSL}
in vec3 vWorld; in vec3 vNormal; in vec4 vColor; in float vH;
out vec4 outColor;
void main() {
  vec3 N = normalize(vNormal);
  if (dot(N, uCamPos - vWorld) < 0.0) N = -N;
  vec3 skin = mix(vec3(0.2, 0.12, 0.08), vec3(0.5, 0.36, 0.28), fract(vColor.a * 7.31));
  vec3 base = vH > 1.46 ? skin : vColor.rgb;
  float mass = mix(0.22, 1.0, smoothstep(0.35, 1.45, vH));
  outColor = vec4(finish(base * stageLight(vWorld, N) * mass, vWorld), 1.0);
}`;

  /* Post-processing shaders: full-screen triangle bright-pass, separable blur, ACES composite */
  const POST_VS = `#version 300 es
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const BRIGHT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform float uThresh;
in vec2 vUv; out vec4 outColor;
void main() {
  vec3 c = texture(uTex, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  /* An invalid or runaway pixel must never reach the blur, where it would spread into black squares. */
  if (!(m >= 0.0 && m < 4096.0)) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float soft = clamp((m - uThresh + 0.25) / 0.5, 0.0, 1.0);
  float w = max(m - uThresh, 0.0) + soft * soft * 0.14;
  outColor = vec4(c * (w / max(m, 1e-4)), 1.0);
}`;
  const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uStep;
in vec2 vUv; out vec4 outColor;
void main() {
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += (texture(uTex, vUv + uStep * 1.384615).rgb + texture(uTex, vUv - uStep * 1.384615).rgb) * 0.316216;
  sum += (texture(uTex, vUv + uStep * 3.230769).rgb + texture(uTex, vUv - uStep * 3.230769).rgb) * 0.070270;
  outColor = vec4(sum, 1.0);
}`;
  const COMP_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene, uBloom; uniform float uExposure, uBloomAmt, uOutline, uOutlinePx; uniform vec2 uTexel; uniform vec3 uSelColor, uActColor;
/* The scene picture's alpha says what is selected: 0 nothing, 0.25 a selected thing, 1 the active one. */
float mark(vec2 uv) { return 1.0 - texture(uScene, uv).a; }
in vec2 vUv; out vec4 outColor;
void main() {
  vec3 c = texture(uScene, vUv).rgb + texture(uBloom, vUv).rgb * uBloomAmt;
  vec3 x = max(c, vec3(0.0)) * uExposure;
  float m = max(x.r, max(x.g, x.b));
  vec3 curve = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  float tm = min((m * (2.51 * m + 0.03)) / (m * (2.43 * m + 0.59) + 0.14), 1.0);
  vec3 mapped = m > 1e-5 ? clamp(mix(x * (tm / m), curve, 0.3 + 0.25 * smoothstep(3.0, 24.0, m)), 0.0, 1.0) : vec3(0.0);
  if (uOutline > 0.5) {
    vec2 r = uTexel * uOutlinePx, d = r * 0.7071;
    float here = mark(vUv);
    float most = max(max(mark(vUv + vec2(r.x, 0.0)), mark(vUv - vec2(r.x, 0.0))), max(mark(vUv + vec2(0.0, r.y)), mark(vUv - vec2(0.0, r.y))));
    most = max(most, max(max(mark(vUv + d), mark(vUv - d)), max(mark(vUv + vec2(d.x, -d.y)), mark(vUv + vec2(-d.x, d.y)))));
    float edge = clamp((most - here) * 5.0, 0.0, 1.0);
    if (edge > 0.0) {
      /* Which colour: look a little further in, past the soft edge pixels, to see whether this is the active thing. */
      vec2 w = r * 2.4, e = w * 0.7071;
      float kind = max(most, max(max(mark(vUv + vec2(w.x, 0.0)), mark(vUv - vec2(w.x, 0.0))), max(mark(vUv + vec2(0.0, w.y)), mark(vUv - vec2(0.0, w.y)))));
      kind = max(kind, max(max(mark(vUv + e), mark(vUv - e)), max(mark(vUv + vec2(e.x, -e.y)), mark(vUv + vec2(-e.x, e.y)))));
      mapped = mix(mapped, kind > 0.3 ? uActColor : uSelColor, edge);
    }
  }
  outColor = vec4(mapped, 1.0);
}`;

  /* ---------------------------------------------------------------- renderer */
  function create(canvas, options) {
    const config = options || {};
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, premultipliedAlpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!config.preserveDrawingBuffer });
    if (!gl) return null;
    const state = {
      gl, lost: false, programs: {}, meshes: {}, buffers: {},
      solidsStatic: new Float32Array(0), solidsStaticCount: 0, cylStatic: new Float32Array(0), cylStaticCount: 0,
      halfStatic: new Float32Array(0), halfStaticCount: 0, insideStatic: new Float32Array(0), insideStaticCount: 0,
      crowd: new Float32Array(0), crowdCount: 0,
      crowdLod: { dirty: true, eye: null, fwd: null, ortho: null, detail: -1, counts: [0, 0, 0, 0], triangles: 0 },
      solidsDynamic: new Float32Array(0), solidsDynamicCount: 0, cylDynamic: new Float32Array(0), cylDynamicCount: 0,
      screens: new Float32Array(0), screenCount: 0, beams: new Float32Array(0), beamCount: 0, lasers: new Float32Array(0), laserCount: 0,
      glows: new Float32Array(0), glowCount: 0, lights: new Float32Array(MAX_LIGHTS * 16), lightCount: 0,
      gridLines: new Float32Array(0), gridCount: 0, overlayLines: new Float32Array(0), overlayCount: 0,
      picks: [], view: identity(), proj: identity(), viewProj: identity(), inverseViewProj: identity(),
      camera: { eye: [0, -20, 8], target: [0, 0, 2], up: [0, 0, 1], fov: 45, ortho: false, orthoHeight: 20 },
      env: { ambient: [0.05, 0.05, 0.06], sunDir: [0.3, -0.5, 0.8], sunColor: [0, 0, 0], house: [0, 0, 0], room: [0.02, 0.02, 0.025], fog: 0.004, exposure: 1.35, haze: 0.6, screenLevel: 0.8,
        bloom: 0.55, sky: null, time: 0, bounce: 0 },
      width: 1, height: 1, dpr: 1, screenTex: null, hasScreenTex: false, screenTexs: [], hasScreenTexs: [],
      post: { ready: false, failed: false, w: 0, h: 0, msaa: null, msaaColor: null, msaaDepth: null, sceneFbo: null, sceneTex: null, sceneDepth: null, bloomFboA: null, bloomTexA: null, bloomFboB: null, bloomTexB: null, bw: 0, bh: 0 }
    };

    function shader(type, source) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Stage shader: ' + gl.getShaderInfoLog(s));
      return s;
    }
    /* Imported 3D models. Each part of a model is its own mesh (position + normal, 32-bit indices) drawn with the solid
       shader. Geometry is given once per key and reused by every placed copy; the CPU copy is kept so the GPU objects
       can be made again after a lost context. */
    const modelGeometry = new Map(), modelGpu = new Map();
    let modelDraws = [], dynamicDraws = [];
    function defineModel(key, vertices, indices) { if (!modelGeometry.has(key)) modelGeometry.set(key, { vertices, indices }); }
    function hasModel(key) { return modelGeometry.has(key); }
    function modelGpuFor(key) {
      let g = modelGpu.get(key); if (g) return g;
      const geometry = modelGeometry.get(key); if (!geometry) return null;
      const ib = gl.createBuffer(), mesh = vao(geometry, ib, SOLID_LAYOUT, SOLID_STRIDE);
      g = { v: mesh.v, count: geometry.indices.length, ib }; modelGpu.set(key, g);
      return g;
    }
    function setModels(list) {
      const groups = new Map();
      (list || []).forEach(s => { if (!modelGeometry.has(s.model)) return; if (!groups.has(s.model)) groups.set(s.model, []); groups.get(s.model).push(s); });
      modelDraws = [...groups].map(([key, items]) => ({ key, count: items.length, data: packSolids(items).boxes, dirty: true }));
    }
    function program(vs, fs) {
      const p = gl.createProgram();
      gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Stage program: ' + gl.getProgramInfoLog(p));
      const uniforms = {}, count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) { const info = gl.getActiveUniform(p, i); uniforms[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
      const block = gl.getUniformBlockIndex(p, 'Lights');
      if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
      return { p, u: uniforms };
    }
    function vao(mesh, instanceBuffer, layout, stride) {
      const v = gl.createVertexArray(); gl.bindVertexArray(v);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      if (instanceBuffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
        let offset = 0;
        layout.forEach(([location, size]) => {
          gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
          gl.vertexAttribDivisor(location, 1); offset += size * 4;
        });
      }
      gl.bindVertexArray(null);
      return { v, count: mesh.indices.length };
    }

    /* A person mesh carries 16 numbers a point: position, normal, joint data and two shape changes. */
    function peopleVao(mesh, instanceBuffer) {
      const v = gl.createVertexArray(); gl.bindVertexArray(v);
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      [[0, 3, 0], [1, 3, 12], [5, 4, 24], [6, 3, 40], [7, 3, 52]].forEach(([location, size, offset]) => { gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, gl.FLOAT, false, 64, offset); });
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
      [2, 3, 4].forEach((location, i) => { gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(location, 1); });
      gl.bindVertexArray(null);
      return { v, count: mesh.indices.length, triangles: mesh.triangles };
    }
    /* Shares the crowd between four levels of detail by distance from the camera and leaves out people the camera
       cannot see. Runs again only when the crowd, the camera or the allowed detail changes. */
    function sortCrowd() {
      const L = state.crowdLod, c = state.camera, n = state.crowdCount, data = state.crowd, eye = c.eye;
      const detail = Math.max(0.1, Math.min(1, state.env.crowdDetail == null ? 1 : state.env.crowdDetail));
      const fl = Math.hypot(c.target[0] - eye[0], c.target[1] - eye[1], c.target[2] - eye[2]) || 1;
      const f = [(c.target[0] - eye[0]) / fl, (c.target[1] - eye[1]) / fl, (c.target[2] - eye[2]) / fl];
      const still = L.eye && Math.hypot(eye[0] - L.eye[0], eye[1] - L.eye[1], eye[2] - L.eye[2]) < (c.ortho ? 0.2 : 1.5) && f[0] * L.fwd[0] + f[1] * L.fwd[1] + f[2] * L.fwd[2] > 0.985 && (!c.ortho || L.height === c.orthoHeight);
      if (!L.dirty && L.ortho === !!c.ortho && Math.abs(L.detail - detail) < 0.02 && still) return;
      L.dirty = false; L.ortho = !!c.ortho; L.detail = detail; L.eye = [eye[0], eye[1], eye[2]]; L.fwd = f;
      const lists = [[], [], [], []];
      L.height = c.orthoHeight;
      if (c.ortho) {
        const level = n > 1500 ? 3 : n > 400 ? 2 : 1;
        const radius = c.orthoHeight * Math.max(1, state.width / state.height);
        for (let i = 0; i < n; i++) {
          const o = i * 12;
          const nearTarget = c.orthoHeight <= 7 && Math.hypot(data[o] - c.target[0], data[o + 1] - c.target[1], data[o + 2] + 1 - c.target[2]) < radius;
          lists[nearTarget ? 0 : level].push(i);
        }
      }
      else {
        const near = 9 * detail, mid = 34 * detail, wide = 70 * detail * detail, dist = new Float32Array(n), a = [], b = [];
        for (let i = 0; i < n; i++) {
          const o = i * 12, x = data[o] - eye[0], y = data[o + 1] - eye[1], z = data[o + 2] + 1 - eye[2], d = Math.hypot(x, y, z);
          if (d > 6 && x * f[0] + y * f[1] + z * f[2] < d * 0.5) continue;   /* outside a 60 degree cone around the view */
          dist[i] = d;
          if (d < near) a.push(i); else if (d < mid) b.push(i); else lists[d < wide ? 2 : 3].push(i);
        }
        const byDistance = (p, q) => dist[p] - dist[q], cap0 = Math.round(150 * detail), cap1 = Math.round(800 * detail);
        if (a.length > cap0) { a.sort(byDistance); b.push(...a.splice(cap0)); }
        if (b.length > cap1) { b.sort(byDistance); b.splice(cap1).forEach(i => lists[dist[i] < wide ? 2 : 3].push(i)); }
        lists[0] = a; lists[1] = b;
      }
      L.triangles = 0;
      if (state.avatars) {
        // Bound the foreground triangle cost as detail scales down on slower machines.
        const limit = Math.max(4, Math.round(36 * detail));
        if (lists[0].length > limit) {
          const origin = c.ortho ? c.target : eye;
          const distance = i => (data[i * 12] - origin[0]) ** 2 + (data[i * 12 + 1] - origin[1]) ** 2 + (data[i * 12 + 2] + 1 - origin[2]) ** 2;
          lists[0].sort((a, b) => distance(a) - distance(b));
          lists[1].push(...lists[0].splice(limit));
        }
        const groups = state.avatars.map(() => []);
        // Cast from the full layout, before camera culling, so orbiting cannot change a face.
        if (!state.castIds || state.castCrowd !== data || state.castSize !== groups.length) {
          const ids = new Uint16Array(n), size = groups.length;
          for (let start = 0; start < n; start += size) {
            const bag = Array.from({length: size}, (_, k) => k);
            let rng = ((data[start * 12 + 9] * 0xffffffff) >>> 0) ^ start;
            for (let k = size - 1; k > 0; k--) {
              rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
              const j = Math.floor(rng / 4294967296 * (k + 1));
              [bag[k], bag[j]] = [bag[j], bag[k]];
            }
            if (start && size > 1 && bag[0] === ids[start - 1]) [bag[0], bag[1]] = [bag[1], bag[0]];
            ids.set(bag.slice(0, n - start), start);
          }
          state.castIds = ids; state.castCrowd = data; state.castSize = size;
        }
        for (const i of lists[0]) groups[state.castIds[i]].push(i);
        groups.forEach((ids, k) => {
          const instances = new Float32Array(ids.length * 12);
          ids.forEach((id, i) => instances.set(data.subarray(id * 12, id * 12 + 12), i * 12));
          upload('avatar' + k, instances);
          state.avatars[k].instances = ids.length;
          L.triangles += ids.length * state.avatars[k].triangles;
        });
      }
      lists.forEach((list, level) => {
        if (level === 0 && state.avatars) { L.counts[0] = list.length; return; }
        const out = new Float32Array(Math.max(1, list.length) * 12);
        for (let k = 0; k < list.length; k++) out.set(data.subarray(list[k] * 12, list[k] * 12 + 12), k * 12);
        upload('crowdL' + level, out);
        L.counts[level] = list.length; L.triangles += list.length * state.meshes.people[level].triangles;
      });
    }

    const SOLID_LAYOUT = [[2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [7, 4]], SOLID_STRIDE = 24 * 4;
    const SCREEN_LAYOUT = [[2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [7, 4], [8, 4], [9, 4]], SCREEN_STRIDE = 32 * 4;
    const BEAM_LAYOUT = [[2, 4], [3, 4], [4, 4], [5, 4]], BEAM_STRIDE = 16 * 4;
    const GLOW_LAYOUT = [[2, 4], [3, 4]], GLOW_STRIDE = 8 * 4;

    async function loadCrowdAvatars(generation) {
      const photo = new Image();
      photo.src = 'showave-stage-cast-v2.webp';
      const [bytes] = await Promise.all([
        fetch('showave-stage-cast-v2.bin').then(r => { if (!r.ok) throw Error('Avatar meshes unavailable'); return r.arrayBuffer(); }),
        photo.decode()
      ]);
      if (generation !== state.faceTexture || gl.isContextLost()) return;
      const view = new DataView(bytes), count = view.getUint32(0, true);
      const meshes = [];
      let offset = 4;
      for (let k = 0; k < count; k++) {
        const points = view.getUint32(offset, true), n = view.getUint32(offset + 4, true);
        offset += 8;
        const joints = new Float32Array(bytes, offset, 18);
        offset += joints.byteLength;
        const vertices = new Float32Array(bytes, offset, points * 16);
        offset += vertices.byteLength;
        const indices = new Uint16Array(bytes, offset, n);
        offset = Math.ceil((offset + indices.byteLength) / 4) * 4;
        meshes.push({ vertices, indices, joints, triangles: n / 3 });
      }
      const tex = gl.createTexture(), previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, previous);
      state.avatarTexture = tex;
      state.avatars = meshes.map((mesh, k) => {
        const buffer = state.buffers['avatar' + k] = gl.createBuffer();
        return Object.assign(peopleVao(mesh, buffer), { joints: mesh.joints });
      });
      state.crowdLod.dirty = true;
    }

    function loadCrowdFaces() {
      const tex = gl.createTexture();
      state.faceTexture = tex;
      state.avatars = null;
      loadCrowdAvatars(tex).catch(error => console.warn('Stage is using its procedural crowd.', error));
      state.facesReady = false;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      const image = new Image();
      image.onload = () => {
        if (state.faceTexture !== tex || gl.isContextLost()) return;
        const previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.bindTexture(gl.TEXTURE_2D, previous);
        state.facesReady = true;
      };
      image.src = 'showave-stage-faces.jpg';
    }

    function init() {
      modelGpu.clear(); modelDraws.forEach(d => { d.dirty = true; });
      state.programs.solid = program(SOLID_VS, SOLID_FS);
      state.programs.screen = program(SCREEN_VS, SCREEN_FS);
      state.programs.beam = program(BEAM_VS, BEAM_FS);
      /* The volumetric beam pass is optional: a card that cannot build it keeps the cone beams. */
      state.programs.vbeam = null; state.noiseTex = null;
      beamBudget.query = null; beamBudget.pending = false; beamTimerExtension();
      if (state.post.ready) destroyPost();
      try { gl.getError(); state.programs.vbeam = program(VBEAM_VS, VBEAM_FS); state.noiseTex = makeHazeNoise(); if (gl.getError() !== gl.NO_ERROR) throw new Error('haze noise'); }
      catch (_) { state.programs.vbeam = null; }
      state.programs.glow = program(GLOW_VS, GLOW_FS);
      state.programs.line = program(LINE_VS, LINE_FS);
      state.programs.grid = program(GRID_VS, GRID_FS);
      state.programs.mask = program(MASK_VS, MASK_FS);
      state.programs.sky = program(SKY_VS, SKY_FS);
      state.programs.crowd = People ? program(People.VS, People.fragment(LIGHTING_GLSL)) : program(CROWD_VS, CROWD_FS);
      if (People) loadCrowdFaces();
      state.programs.fx = program(FX_VS, FX_FS);
      state.programs.bright = program(POST_VS, BRIGHT_FS);
      state.programs.blur = program(POST_VS, BLUR_FS);
      state.programs.comp = program(POST_VS, COMP_FS);
      const b = state.buffers;
      ['solidsStatic', 'cylStatic', 'halfStatic', 'insideStatic', 'crowd', 'crowdL0', 'crowdL1', 'crowdL2', 'crowdL3', 'solidsDynamic', 'cylDynamic', 'screens', 'beams', 'lasers', 'glows', 'fx', 'gridLines', 'overlayLines', 'maskBox', 'maskCyl', 'maskHalf'].forEach(name => { b[name] = gl.createBuffer(); });
      const cube = cubeMesh(), cyl = cylinderMesh(18), cone = coneMesh(48), quad = quadMesh(), sprite = spriteMesh();
      state.meshes.cubeStatic = vao(cube, b.solidsStatic, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.cylStatic = vao(cyl, b.cylStatic, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.halfStatic = vao(cylinderMesh(28, Math.PI), b.halfStatic, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.insideStatic = vao(cube, b.insideStatic, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.crowd = vao(personMesh(), b.crowd, [[2, 4], [3, 4], [4, 4]], 12 * 4);
      state.meshes.people = People ? People.lods.map((mesh, i) => peopleVao(mesh, b['crowdL' + i])) : null;
      state.crowdLod.dirty = true;
      state.meshes.sky = { v: gl.createVertexArray() };
      state.meshes.cubeDynamic = vao(cube, b.solidsDynamic, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.cylDynamic = vao(cyl, b.cylDynamic, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.maskBox = vao(cube, b.maskBox, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.maskCyl = vao(cyl, b.maskCyl, SOLID_LAYOUT, SOLID_STRIDE);
      state.meshes.maskHalf = vao(cylinderMesh(28, Math.PI), b.maskHalf, SOLID_LAYOUT, SOLID_STRIDE);
      if (state.mask) state.mask.dirty = true;
      state.meshes.screen = vao(quad, b.screens, SCREEN_LAYOUT, SCREEN_STRIDE);
      state.meshes.beam = vao(cone, b.beams, BEAM_LAYOUT, BEAM_STRIDE);
      state.meshes.laser = vao(cone, b.lasers, BEAM_LAYOUT, BEAM_STRIDE);
      state.meshes.vbeam = vao(frustumMesh(40), b.beams, BEAM_LAYOUT, BEAM_STRIDE);
      state.meshes.glow = vao(sprite, b.glows, GLOW_LAYOUT, GLOW_STRIDE);
      state.meshes.fx = vao(sprite, b.fx, [[2, 4], [3, 4], [4, 4]], 12 * 4);
      ['gridLines', 'overlayLines'].forEach(name => {
        const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b[name]);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
        gl.bindVertexArray(null); state.meshes[name] = { v };
      });
      state.ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, state.ubo);
      gl.bufferData(gl.UNIFORM_BUFFER, MAX_LIGHTS * 16 * 4, gl.DYNAMIC_DRAW); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, state.ubo);
      state.screenTexs = Array.from({ length: SCREEN_SLOTS }, () => {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
        return texture;
      });
      gl.bindTexture(gl.TEXTURE_2D, null);
      state.screenTex = state.screenTexs[0];
      state.hasScreenTexs = state.screenTexs.map(() => false);
      state.post.ready = false; state.post.failed = false;
      upload('solidsStatic', state.solidsStatic); upload('cylStatic', state.cylStatic); upload('screens', state.screens);
      upload('halfStatic', state.halfStatic); upload('insideStatic', state.insideStatic); upload('crowd', state.crowd);
      upload('gridLines', state.gridLines); upload('overlayLines', state.overlayLines);
    }
    function upload(name, data) { gl.bindBuffer(gl.ARRAY_BUFFER, state.buffers[name]); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength ? data : new Float32Array(4), gl.DYNAMIC_DRAW); }

    /* A small block of noise that tiles in every direction: the beam pass reads the haze's billows from it. */
    function makeHazeNoise() {
      const n = 32, data = new Uint8Array(n * n * n);
      let s = 0x9e3779b9 | 0;
      for (let i = 0; i < data.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; data[i] = (s >>> 8) & 255; }
      const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), premultiply = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, t);
      [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R].forEach(k => gl.texParameteri(gl.TEXTURE_3D, k, gl.REPEAT));
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, n, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, data);
      gl.bindTexture(gl.TEXTURE_3D, null);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
      return t;
    }
    /* The beam pass adds up light at a number of points along each ray, and that number follows what the graphics card
       can do. Where the card reports how long the pass took (a timer query), the number goes down when the pass costs
       more than about 7 ms and up again when it costs under 3; a card that still needs over 12 ms at the lowest
       number gets the cone beams instead. Where no timer is offered the frame rate is used, and only the number of
       points changes. window.ShowaveStageBeams = { mode: 'cones' | 'volumetric', steps: n } overrides both, for
       support and tests. */
    const beamBudget = { steps: 10, max: 12, min: 6, gpuMs: 0, query: null, pending: false, slow: 0, calm: 0, strikes: 0, tooSlow: false, last: 0, late: 0, good: 0, timed: 0 };
    /* The timer is asked for again after the graphics context is restored (init), because a restored context starts
       with no extensions switched on. */
    let beamTimer = null;
    function beamTimerExtension() { try { beamTimer = gl.getExtension('EXT_disjoint_timer_query_webgl2') || null; } catch (_) { beamTimer = null; } }
    try {
      const info = gl.getExtension('WEBGL_debug_renderer_info'), name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
      if (/swiftshader|basic render|llvmpipe|software/i.test(name)) { beamBudget.max = 8; beamBudget.steps = 6; }
    } catch (_) { /* keep the defaults */ }
    function beamTimerPoll() {
      const g = beamBudget;
      if (!beamTimer || !g.pending || !g.query) return;
      if (!gl.getQueryParameter(g.query, gl.QUERY_RESULT_AVAILABLE)) return;
      const disjoint = gl.getParameter(beamTimer.GPU_DISJOINT_EXT), ms = gl.getQueryParameter(g.query, gl.QUERY_RESULT) / 1e6;
      g.pending = false;
      if (disjoint || !(ms >= 0)) return;
      g.gpuMs = g.timed ? g.gpuMs * 0.8 + ms * 0.2 : ms; g.timed++;
      if (g.gpuMs > 7) { g.slow++; g.calm = 0; } else if (g.gpuMs < 3) { g.calm++; g.slow = 0; } else { g.slow = 0; g.calm = 0; }
      if (g.slow >= 6) {
        g.slow = 0;
        if (g.steps > g.min) { g.gpuMs *= (g.steps - 2) / g.steps; g.steps -= 2; g.strikes = 0; }
        else if (g.gpuMs > 12 && ++g.strikes >= 30) g.tooSlow = true;
      } else if (g.calm >= 40 && g.steps < g.max) { g.steps += 2; g.calm = 0; g.strikes = 0; }
    }
    function beamTimerBegin() {
      const g = beamBudget;
      if (!beamTimer || g.pending) return false;
      if (!g.query) g.query = gl.createQuery();
      gl.beginQuery(beamTimer.TIME_ELAPSED_EXT, g.query);
      return true;
    }
    function beamTimerEnd() { gl.endQuery(beamTimer.TIME_ELAPSED_EXT); beamBudget.pending = true; }
    function beamSteps(ask) {
      const g = beamBudget;
      if (ask && ask.steps > 0) return Math.max(2, Math.min(24, Math.round(ask.steps)));
      if (beamTimer) return g.steps;
      const now = performance.now(), dt = now - g.last; g.last = now;
      if (dt > 0 && dt < 250) {
        if (dt > 25) { g.late++; g.good = 0; } else if (++g.good > 30) g.late = 0;
        if (g.late >= 12 && g.steps > g.min) { g.steps -= 2; g.late = 0; }
        else if (g.good >= 600 && g.steps < g.max) { g.steps += 2; g.good = 0; }
      } else { g.late = 0; g.good = 0; }
      return g.steps;
    }

    function destroyPost() {
      const p = state.post;
      ['msaa', 'sceneFbo', 'bloomFboA', 'bloomFboB', 'depthFbo'].forEach(k => { if (p[k]) { gl.deleteFramebuffer(p[k]); p[k] = null; } });
      ['msaaColor', 'msaaDepth', 'sceneDepth'].forEach(k => { if (p[k]) { gl.deleteRenderbuffer(p[k]); p[k] = null; } });
      ['sceneTex', 'bloomTexA', 'bloomTexB', 'depthTex'].forEach(k => { if (p[k]) { gl.deleteTexture(p[k]); p[k] = null; } });
      p.ready = false; p.w = 0; p.h = 0;
    }

    function ensurePost(w, h) {
      const p = state.post;
      if (p.failed || w < 4 || h < 4) return false;
      if (p.ready && p.w === w && p.h === h) return true;
      destroyPost();
      const floatExt = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
      const useFloat = !!floatExt;
      const internal = useFloat ? gl.RGBA16F : gl.RGBA8;
      const type = useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      const makeTex = (tw, th) => {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, internal, tw, th, 0, gl.RGBA, type, null);
        return t;
      };
      try {
        p.sceneTex = makeTex(w, h);
        p.sceneFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, p.sceneFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.sceneTex, 0);
        const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
        let msaaOk = false;
        if (samples >= 2) {
          p.msaa = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, p.msaa);
          p.msaaColor = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, p.msaaColor);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, internal, w, h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, p.msaaColor);
          p.msaaDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, p.msaaDepth);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, p.msaaDepth);
          msaaOk = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
          if (!msaaOk) {
            gl.deleteFramebuffer(p.msaa); p.msaa = null;
            gl.deleteRenderbuffer(p.msaaColor); p.msaaColor = null;
            gl.deleteRenderbuffer(p.msaaDepth); p.msaaDepth = null;
          }
        }
        if (!msaaOk) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, p.sceneFbo);
          p.sceneDepth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, p.sceneDepth);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, p.sceneDepth);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('scene fbo');
        }
        /* A readable copy of the scene's depth for the volumetric beam pass (VBEAM_FS). Where it cannot be made the
           cone beams are drawn instead. */
        p.depthOk = false; p.depthChecked = false; p.depthWhy = ''; p.depthTries = 0;
        if (state.programs.vbeam) {
          p.depthTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, p.depthTex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
          p.depthFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, p.depthFbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, p.depthTex, 0);
          gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
          const depthStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
          p.depthOk = depthStatus === gl.FRAMEBUFFER_COMPLETE;
          if (!p.depthOk) p.depthWhy = 'depth buffer status 0x' + depthStatus.toString(16);
        }
        p.bw = Math.max(4, Math.floor(w / 3)); p.bh = Math.max(4, Math.floor(h / 3));
        p.bloomTexA = makeTex(p.bw, p.bh); p.bloomFboA = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.bloomFboA);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.bloomTexA, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('bloom A fbo');
        p.bloomTexB = makeTex(p.bw, p.bh); p.bloomFboB = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.bloomFboB);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.bloomTexB, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('bloom B fbo');
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        p.w = w; p.h = h; p.ready = true;
        return true;
      } catch (_) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        destroyPost(); p.failed = true;
        return false;
      }
    }

    canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); state.lost = true; if (config.onContextLost) config.onContextLost(); });
    canvas.addEventListener('webglcontextrestored', () => { state.lost = false; try { init(); } catch (error) { if (config.onError) config.onError(error); } if (config.onContextRestored) config.onContextRestored(); });
    init();

    function resize() {
      if (state.fixed) {
        const { w, h } = state.fixed;
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        state.width = w; state.height = h; state.cssWidth = w; state.cssHeight = h; state.dpr = 1;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(global.devicePixelRatio || 1, config.maxDpr || 2) * (state.scale || 1);
      let w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));
      const limit = config.maxPixels || 3840 * 2160;
      if (w * h > limit) { const k = Math.sqrt(limit / (w * h)); w = Math.round(w * k); h = Math.round(h * k); }
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      state.width = w; state.height = h; state.cssWidth = Math.max(1, rect.width); state.cssHeight = Math.max(1, rect.height); state.dpr = dpr;
    }
    function updateCamera() {
      const c = state.camera, aspect = state.width / state.height;
      lookAt(state.view, c.eye, c.target, c.up);
      const dist = Math.hypot(c.eye[0] - c.target[0], c.eye[1] - c.target[1], c.eye[2] - c.target[2]);
      if (c.ortho) { const h = c.orthoHeight / 2; orthographic(state.proj, -h * aspect, h * aspect, -h, h, -400, 400); }
      else perspective(state.proj, c.fov * Math.PI / 180, aspect, Math.max(0.05, dist / 400), Math.max(200, dist * 8));
      multiply(state.viewProj, state.proj, state.view);
      invert(state.inverseViewProj, state.viewProj);
    }

    function setEnvUniforms(u, toneMap) {
      const e = state.env, c = state.camera;
      gl.uniform3fv(u.uCamPos, c.ortho ? orthoEye() : c.eye); gl.uniform3fv(u.uAmbient, e.ambient);
      gl.uniform3fv(u.uSunDir, normalise(e.sunDir)); gl.uniform3fv(u.uSunColor, e.sunColor); gl.uniform3fv(u.uHouse, e.house);
      gl.uniform3fv(u.uRoom, e.room); gl.uniform1f(u.uFog, c.ortho ? 0 : e.fog); gl.uniform1f(u.uExposure, e.exposure); gl.uniform1i(u.uLightCount, state.lightCount);
      if (u.uToneMap != null) gl.uniform1i(u.uToneMap, toneMap ? 1 : 0);
    }
    const normalise = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    function orthoEye() {
      const c = state.camera, d = normalise([c.eye[0] - c.target[0], c.eye[1] - c.target[1], c.eye[2] - c.target[2]]);
      return [c.target[0] + d[0] * 300, c.target[1] + d[1] * 300, c.target[2] + d[2] * 300];
    }

    function setScreenTexture(source, slot) {
      const at = Math.max(0, Math.min(SCREEN_SLOTS - 1, slot | 0)), texture = state.screenTexs[at];
      if (state.lost || !texture) return;
      if (!source) { state.hasScreenTexs[at] = false; return; }
      const w = source.videoWidth || source.naturalWidth || source.width || 0;
      const h = source.videoHeight || source.naturalHeight || source.height || 0;
      if (w < 2 || h < 2) { state.hasScreenTexs[at] = false; return; }
      try {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.bindTexture(gl.TEXTURE_2D, null);
        state.hasScreenTexs[at] = true;
      } catch (_) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        state.hasScreenTexs[at] = false;
      }
    }

    /* The floor grid (scene.floorGrid: line colour, minor and major strength, axis colours). The quad follows the camera,
       sits a hair above the floor and is pulled towards the camera in depth so it never fights the floor. */
    function drawFloorGrid() {
      const f = state.floorGrid, c = state.camera, gp = state.programs.grid; if (!f || !gp) return;
      const eye = c.ortho ? orthoEye() : c.eye, at = c.ortho ? c.target : c.eye;
      const dist = Math.hypot(c.eye[0] - c.target[0], c.eye[1] - c.target[1], c.eye[2] - c.target[2]);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(gp.p); gl.uniformMatrix4fv(gp.u.uViewProj, false, state.viewProj);
      gl.uniform3f(gp.u.uCentre, at[0], at[1], 0.004); gl.uniform1f(gp.u.uExtent, 2400);
      gl.uniform3fv(gp.u.uEye, eye); gl.uniform3fv(gp.u.uLine, f.line || [0.3, 0.3, 0.33]);
      gl.uniform3fv(gp.u.uAxisX, f.axisX || [1, 0.2, 0.32]); gl.uniform3fv(gp.u.uAxisY, f.axisY || [0.55, 0.86, 0]);
      /* The fade ends inside the far clipping distance, so the grid never shows a cut edge. */
      gl.uniform4f(gp.u.uLevels, f.minor == null ? 0.2 : f.minor, f.major == null ? 0.42 : f.major, f.axis == null ? 0.9 : f.axis, Math.min(1200, Math.max(200, dist * 8) * 0.9));
      gl.uniform1f(gp.u.uOrtho, c.ortho ? 1 : 0);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -16);
      gl.bindVertexArray(state.meshes.sky.v); gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    /* What is selected, as plain shapes: [{ m, cylinder, half, color: [alpha, 0, 0] }] where alpha is 0.75 for a selected
       thing and 0 for the active one. style: { selected, active, width } (colours 0 to 1, width in pixels). */
    function setOutline(list, style) {
      const items = list || [];
      if (!state.mask) state.mask = { box: new Float32Array(0), boxCount: 0, cyl: new Float32Array(0), cylCount: 0, half: new Float32Array(0), halfCount: 0, count: 0, dirty: false };
      if (style) state.outlineStyle = style;
      const mk = state.mask;
      if (!items.length && !mk.count) return;
      const packed = packSolids(items);
      mk.box = packed.boxes; mk.boxCount = packed.boxCount; mk.cyl = packed.cyls; mk.cylCount = packed.cylCount; mk.half = packed.halves; mk.halfCount = packed.halfCount;
      mk.count = mk.boxCount + mk.cylCount + mk.halfCount; mk.dirty = true;
    }
    function render() {
      if (state.lost) return false;
      resize(); updateCamera();
      const e = state.env;
      const bloomOn = (e.bloom == null ? 0.55 : e.bloom) > 0.01, outlineOn = !!(state.mask && state.mask.count);
      const beamAsk = global.ShowaveStageBeams || null, beamMode = beamAsk && beamAsk.mode || e.beamMode || '';
      if (beamMode === 'volumetric') { beamBudget.tooSlow = false; beamBudget.strikes = 0; }
      const beamPass = !!state.programs.vbeam && beamMode !== 'cones' && !beamBudget.tooSlow && state.beamCount > 0 && e.haze > 0.001;
      const usePost = (bloomOn || outlineOn || beamPass) && ensurePost(state.width, state.height);
      const toneInline = usePost ? 0 : 1;
      const p = state.post;
      if (usePost) gl.bindFramebuffer(gl.FRAMEBUFFER, p.msaa || p.sceneFbo);
      else gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      gl.viewport(0, 0, state.width, state.height);
      gl.clearColor(e.room[0], e.room[1], e.room[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      gl.bindBuffer(gl.UNIFORM_BUFFER, state.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, state.lights);

      if (e.sky) {
        gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
        const sp = state.programs.sky; gl.useProgram(sp.p);
        gl.uniformMatrix4fv(sp.u.uInvViewProj, false, state.inverseViewProj);
        gl.uniform3fv(sp.u.uZenith, e.sky.zenith); gl.uniform3fv(sp.u.uHorizon, e.sky.horizon); gl.uniform3fv(sp.u.uGround, e.sky.ground);
        gl.uniform1f(sp.u.uStars, e.sky.stars || 0); gl.uniform1f(sp.u.uExposure, e.exposure);
        if (sp.u.uToneMap != null) gl.uniform1i(sp.u.uToneMap, toneInline);
        gl.bindVertexArray(state.meshes.sky.v); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      }
      const solid = state.programs.solid;
      gl.useProgram(solid.p); gl.uniformMatrix4fv(solid.u.uViewProj, false, state.viewProj); setEnvUniforms(solid.u, toneInline);
      const draw = (mesh, count) => { if (!count) return; gl.bindVertexArray(mesh.v); gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0, count); };
      draw(state.meshes.cubeStatic, state.solidsStaticCount);
      draw(state.meshes.cylStatic, state.cylStaticCount);
      draw(state.meshes.halfStatic, state.halfStaticCount);
      if (state.insideStaticCount) { gl.cullFace(gl.FRONT); draw(state.meshes.insideStatic, state.insideStaticCount); gl.cullFace(gl.BACK); }
      draw(state.meshes.cubeDynamic, state.solidsDynamicCount);
      draw(state.meshes.cylDynamic, state.cylDynamicCount);
      if (modelDraws.length || dynamicDraws.length) {
        gl.disable(gl.CULL_FACE);
        for (const d of dynamicDraws) {
          const g = modelGpuFor(d.key); if (!g) continue;
          gl.bindBuffer(gl.ARRAY_BUFFER, g.ib); gl.bufferData(gl.ARRAY_BUFFER, d.data, gl.DYNAMIC_DRAW);
          gl.bindVertexArray(g.v); gl.drawElementsInstanced(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0, d.count);
        }
        gl.enable(gl.CULL_FACE);
      }
      if (modelDraws.length) {
        /* Two-sided: an imported file's winding is not ours to trust, and the shader turns normals to the camera. */
        gl.disable(gl.CULL_FACE);
        for (const d of modelDraws) {
          const g = modelGpuFor(d.key); if (!g) continue;
          if (d.dirty) { gl.bindBuffer(gl.ARRAY_BUFFER, g.ib); gl.bufferData(gl.ARRAY_BUFFER, d.data, gl.DYNAMIC_DRAW); d.dirty = false; }
          gl.bindVertexArray(g.v); gl.drawElementsInstanced(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0, d.count);
        }
        gl.enable(gl.CULL_FACE);
      }
      if (state.crowdCount) {
        const cp = state.programs.crowd; gl.useProgram(cp.p); gl.uniformMatrix4fv(cp.u.uViewProj, false, state.viewProj); setEnvUniforms(cp.u, toneInline);
        gl.uniform1f(cp.u.uTime, e.time || 0); gl.uniform1f(cp.u.uBounce, e.bounce || 0);
        if (state.meshes.people) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, state.faceTexture);
          gl.uniform1i(cp.u.uFaces, 0);
          gl.uniform1i(cp.u.uFacesReady, state.facesReady ? 1 : 0);
          sortCrowd();
          if (cp.u.uBeat != null) gl.uniform1f(cp.u.uBeat, e.beat == null ? (e.time || 0) * 2 : e.beat);
          state.meshes.people.forEach((mesh, i) => {
            if (!state.crowdLod.counts[i]) return;
            gl.uniform1i(cp.u.uLod, i);
            if (i === 0 && state.avatars) {
              gl.bindTexture(gl.TEXTURE_2D, state.avatarTexture);
              state.avatars.forEach(avatar => {
                if (!avatar.instances) return;
                gl.uniform3fv(cp.u.uArmJoints, avatar.joints);
                draw(avatar, avatar.instances);
              });
              gl.bindTexture(gl.TEXTURE_2D, state.faceTexture);
            } else draw(mesh, state.crowdLod.counts[i]);
          });
        } else draw(state.meshes.crowd, state.crowdCount);
      }

      gl.disable(gl.CULL_FACE);
      if (state.screenCount) {
        const sp = state.programs.screen;
        gl.useProgram(sp.p); gl.uniformMatrix4fv(sp.u.uViewProj, false, state.viewProj); setEnvUniforms(sp.u, toneInline);
        gl.uniform1f(sp.u.uScreenLevel, e.screenLevel);
        let ready = 0;
        for (let i = 0; i < SCREEN_SLOTS; i++) {
          gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, state.screenTexs[i]);
          const sampler = sp.u[i ? 'uScreenTex' + i : 'uScreenTex']; if (sampler != null) gl.uniform1i(sampler, i);
          if (state.hasScreenTexs[i]) ready |= 1 << i;
        }
        gl.activeTexture(gl.TEXTURE0);
        if (sp.u.uHasScreenTex != null) gl.uniform1i(sp.u.uHasScreenTex, ready);
        draw(state.meshes.screen, state.screenCount);
      }

      /* Selection mask: the selected shapes are drawn once more into the alpha channel only (1 = nothing, 0.75 = selected,
         0 = the active one), tested against the scene's depth, so the outline follows their visible silhouette. */
      state.outlineDrawn = false;
      if (usePost && outlineOn) {
        const mk = state.mask, mp = state.programs.mask;
        if (mk.dirty) { upload('maskBox', mk.box); upload('maskCyl', mk.cyl); upload('maskHalf', mk.half); mk.dirty = false; }
        gl.useProgram(mp.p); gl.uniformMatrix4fv(mp.u.uViewProj, false, state.viewProj);
        gl.enable(gl.CULL_FACE); gl.colorMask(false, false, false, true); gl.depthMask(false);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -2);
        draw(state.meshes.maskBox, mk.boxCount); draw(state.meshes.maskCyl, mk.cylCount); draw(state.meshes.maskHalf, mk.halfCount);
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.CULL_FACE);
        state.outlineDrawn = true;
      }
      /* The blended passes below leave that alpha alone. */
      gl.colorMask(true, true, true, false);
      gl.enable(gl.BLEND); gl.depthMask(false);
      if (state.floorGrid) drawFloorGrid();
      if (!state.floorGrid && state.gridCount) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        const lp = state.programs.line; gl.useProgram(lp.p); gl.uniformMatrix4fv(lp.u.uViewProj, false, state.viewProj);
        gl.bindVertexArray(state.meshes.gridLines.v); gl.drawArrays(gl.LINES, 0, state.gridCount);
      }
      gl.blendFunc(gl.ONE, gl.ONE);
      if ((state.beamCount || state.laserCount) && e.haze > 0.001) {
        const cones = (mesh, count) => {
          if (!count) return;
          const bp = state.programs.beam; gl.useProgram(bp.p); gl.uniformMatrix4fv(bp.u.uViewProj, false, state.viewProj);
          gl.uniform3fv(bp.u.uCamPos, state.camera.ortho ? orthoEye() : state.camera.eye); gl.uniform1f(bp.u.uHaze, e.haze); if (bp.u.uTime != null) gl.uniform1f(bp.u.uTime, e.time || 0);
          draw(mesh, count);
        };
        state.volumetricDrawn = false;
        if (beamPass && usePost && p.depthOk) {
          /* Copy the scene's depth so each ray of light can end at the first surface behind it. The first copy after
             the buffers are made is checked, with any error other code left behind cleared first; a card that refuses
             it three frames running keeps the cone beams. A frame whose copy failed draws cones. */
          const target = p.msaa || p.sceneFbo;
          let copied = true;
          if (!p.depthChecked) for (let i = 0; i < 16 && gl.getError() !== gl.NO_ERROR; i++) { /* clear */ }
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.depthFbo);
          gl.blitFramebuffer(0, 0, state.width, state.height, 0, 0, state.width, state.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
          gl.bindFramebuffer(gl.FRAMEBUFFER, target);
          if (!p.depthChecked) {
            const blitError = gl.getError();
            if (blitError === gl.NO_ERROR) p.depthChecked = true;
            else { copied = false; if (++p.depthTries >= 3) { p.depthChecked = true; p.depthOk = false; p.depthWhy = 'depth copy error 0x' + blitError.toString(16) + (p.msaa ? ' from the multisampled buffer' : ''); } }
          }
          if (p.depthOk && copied) {
            beamTimerPoll();
            const timed = beamTimerBegin();
            const vp = state.programs.vbeam; gl.useProgram(vp.p);
            gl.uniformMatrix4fv(vp.u.uViewProj, false, state.viewProj); gl.uniformMatrix4fv(vp.u.uInvViewProj, false, state.inverseViewProj);
            gl.uniform2f(vp.u.uInvSize, 1 / state.width, 1 / state.height); gl.uniform1f(vp.u.uHaze, e.haze); gl.uniform1f(vp.u.uTime, e.time || 0);
            gl.uniform1i(vp.u.uSteps, beamSteps(beamAsk));
            gl.activeTexture(gl.TEXTURE0 + 14); gl.bindTexture(gl.TEXTURE_2D, p.depthTex); gl.uniform1i(vp.u.uDepth, 14);
            gl.activeTexture(gl.TEXTURE0 + 15); gl.bindTexture(gl.TEXTURE_3D, state.noiseTex); gl.uniform1i(vp.u.uNoise, 15);
            /* Back faces only and no depth test: one fragment for each pixel of the beam, also with the camera inside it. */
            gl.disable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
            draw(state.meshes.vbeam, state.beamCount);
            gl.cullFace(gl.BACK); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
            gl.activeTexture(gl.TEXTURE0 + 14); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
            if (timed) beamTimerEnd();
            state.volumetricDrawn = true;
          }
        }
        if (!state.volumetricDrawn) cones(state.meshes.beam, state.beamCount);
        cones(state.meshes.laser, state.laserCount);
      }
      if (state.glowCount) {
        const gp = state.programs.glow; gl.useProgram(gp.p); gl.uniformMatrix4fv(gp.u.uViewProj, false, state.viewProj);
        const v = state.view; gl.uniform3f(gp.u.uCamRight, v[0], v[4], v[8]); gl.uniform3f(gp.u.uCamUp, v[1], v[5], v[9]);
        draw(state.meshes.glow, state.glowCount);
      }
      if (state.fxCount) {
        const fp = state.programs.fx; gl.useProgram(fp.p); gl.uniformMatrix4fv(fp.u.uViewProj, false, state.viewProj);
        const v = state.view; gl.uniform3f(fp.u.uCamRight, v[0], v[4], v[8]); gl.uniform3f(fp.u.uCamUp, v[1], v[5], v[9]); gl.uniform1f(fp.u.uTime, e.time || 0);
        draw(state.meshes.fx, state.fxCount);
      }

      gl.colorMask(true, true, true, true);
      if (usePost) {
        gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
        if (p.msaa) {
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, p.msaa);
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.sceneFbo);
          gl.blitFramebuffer(0, 0, state.width, state.height, 0, 0, state.width, state.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        }
        gl.bindVertexArray(state.meshes.sky.v);
        gl.viewport(0, 0, p.bw, p.bh);
        const br = state.programs.bright; gl.useProgram(br.p);
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.bloomFboA);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, p.sceneTex);
        gl.uniform1i(br.u.uTex, 0); gl.uniform1f(br.u.uThresh, 0.78);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        const bl = state.programs.blur; gl.useProgram(bl.p);
        gl.uniform1i(bl.u.uTex, 0);
        for (let pass = 0; pass < 2; pass++) {
          const sx = (pass + 1) / p.bw, sy = (pass + 1) / p.bh;
          gl.bindFramebuffer(gl.FRAMEBUFFER, p.bloomFboB);
          gl.bindTexture(gl.TEXTURE_2D, p.bloomTexA);
          gl.uniform2f(bl.u.uStep, sx, 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.bindFramebuffer(gl.FRAMEBUFFER, p.bloomFboA);
          gl.bindTexture(gl.TEXTURE_2D, p.bloomTexB);
          gl.uniform2f(bl.u.uStep, 0, sy);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, state.width, state.height);
        const cp = state.programs.comp; gl.useProgram(cp.p);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, p.sceneTex); gl.uniform1i(cp.u.uScene, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, p.bloomTexA); gl.uniform1i(cp.u.uBloom, 1);
        gl.uniform1f(cp.u.uExposure, e.exposure);
        gl.uniform1f(cp.u.uBloomAmt, bloomOn ? clamp01(e.bloom == null ? 0.55 : e.bloom) * 0.85 : 0);
        const look = state.outlineStyle || {};
        gl.uniform1f(cp.u.uOutline, state.outlineDrawn ? 1 : 0);
        gl.uniform2f(cp.u.uTexel, 1 / state.width, 1 / state.height);
        gl.uniform1f(cp.u.uOutlinePx, Math.max(1, (look.width || 1.6) * (state.dpr || 1)));
        gl.uniform3fv(cp.u.uSelColor, look.selected || [0.93, 0.34, 0]); gl.uniform3fv(cp.u.uActColor, look.active || [1, 0.63, 0.16]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.activeTexture(gl.TEXTURE0);
        gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
      }

      if (state.overlayCount) {
        gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        const lp = state.programs.line; gl.useProgram(lp.p); gl.uniformMatrix4fv(lp.u.uViewProj, false, state.viewProj);
        gl.bindVertexArray(state.meshes.overlayLines.v); gl.drawArrays(gl.LINES, 0, state.overlayCount);
        gl.enable(gl.DEPTH_TEST);
      }
      gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
      return true;
    }
    const clamp01 = v => Math.max(0, Math.min(2, Number(v) || 0));

    function packSolids(list) {
      const boxes = list.filter(s => !s.cylinder && !s.half && !s.inside), cyls = list.filter(s => s.cylinder);
      const pack = arr => {
        const out = new Float32Array(arr.length * 24);
        arr.forEach((s, i) => {
          out.set(s.m, i * 24);
          const c = s.color || [0.5, 0.5, 0.5], e = s.emit || [0, 0, 0, 0];
          out[i * 24 + 16] = c[0]; out[i * 24 + 17] = c[1]; out[i * 24 + 18] = c[2]; out[i * 24 + 19] = s.spec == null ? 0.45 : s.spec;
          out[i * 24 + 20] = e[0]; out[i * 24 + 21] = e[1]; out[i * 24 + 22] = e[2]; out[i * 24 + 23] = e[3] == null ? 1 : e[3];
        });
        return out;
      };
      const halves = list.filter(s => s.half), inside = list.filter(s => s.inside);
      return { boxes: pack(boxes), boxCount: boxes.length, cyls: pack(cyls), cylCount: cyls.length, halves: pack(halves), halfCount: halves.length, inside: pack(inside), insideCount: inside.length };
    }
    function setStatic(scene) {
      const solids = packSolids(scene.solids || []);
      state.solidsStatic = solids.boxes; state.solidsStaticCount = solids.boxCount;
      state.cylStatic = solids.cyls; state.cylStaticCount = solids.cylCount;
      state.halfStatic = solids.halves; state.halfStaticCount = solids.halfCount;
      state.insideStatic = solids.inside; state.insideStaticCount = solids.insideCount;
      const crowd = scene.crowd || [], c = new Float32Array(crowd.length * 12);
      crowd.forEach((p, i) => {
        const o = i * 12; c[o] = p.pos[0]; c[o + 1] = p.pos[1]; c[o + 2] = p.pos[2]; c[o + 3] = p.scale || 1;
        c[o + 4] = p.color[0]; c[o + 5] = p.color[1]; c[o + 6] = p.color[2]; c[o + 7] = p.phase || 0; c[o + 8] = p.yaw || 0;
        c[o + 9] = p.seed == null ? (p.phase || 0) : p.seed; c[o + 10] = p.seated ? 1 : 0;
      });
      state.crowd = c; state.crowdCount = crowd.length; state.crowdLod.dirty = true;
      const screens = scene.screens || [];
      const s = new Float32Array(screens.length * 32);
      screens.forEach((item, i) => {
        const o = i * 32; s.set(item.m, o);
        const c = item.color || [1, 1, 1]; s[o + 16] = c[0]; s[o + 17] = c[1]; s[o + 18] = c[2]; s[o + 19] = item.level == null ? 1 : item.level;
        s[o + 20] = item.shape || 0; s[o + 21] = item.content == null ? 1 : item.content; s[o + 22] = item.cabinet ? item.cabinet[0] : 0.5; s[o + 23] = item.cabinet ? item.cabinet[1] : 0.5;
        const uv = item.uv || [0, 0, 1, 1]; s[o + 24] = uv[0]; s[o + 25] = uv[1]; s[o + 26] = uv[2]; s[o + 27] = uv[3];
        s[o + 28] = item.size[0]; s[o + 29] = item.size[1]; s[o + 30] = item.slot || 0; s[o + 31] = 0;
      });
      state.screens = s; state.screenCount = screens.length;
      state.gridLines = scene.grid || new Float32Array(0); state.gridCount = state.gridLines.length / 7;
      state.floorGrid = scene.floorGrid || null;
      if (!state.lost) {
        upload('solidsStatic', state.solidsStatic); upload('cylStatic', state.cylStatic); upload('screens', state.screens); upload('gridLines', state.gridLines);
        upload('halfStatic', state.halfStatic); upload('insideStatic', state.insideStatic); upload('crowd', state.crowd);
      }
    }
    function setDynamic(frame) {
      /* Moving meshes (light fixture bodies) are drawn through the mesh path, grouped by shape. */
      const all = frame.solids || [], hasMesh = all.some(s => s.model), groups = new Map();
      if (hasMesh) all.forEach(s => { if (!s.model || !modelGeometry.has(s.model)) return; if (!groups.has(s.model)) groups.set(s.model, []); groups.get(s.model).push(s); });
      dynamicDraws = [...groups].map(([key, items]) => ({ key, count: items.length, data: packSolids(items).boxes }));
      const solids = packSolids(hasMesh ? all.filter(s => !s.model) : all);
      state.solidsDynamic = solids.boxes; state.solidsDynamicCount = solids.boxCount;
      state.cylDynamic = solids.cyls; state.cylDynamicCount = solids.cylCount;
      /* Lasers keep the cone shader; every other beam goes to the volumetric pass (cones where it cannot run). */
      const packBeams = list => {
        const b = new Float32Array(list.length * 16);
        list.forEach((beam, i) => {
          const o = i * 16;
          b[o] = beam.apex[0]; b[o + 1] = beam.apex[1]; b[o + 2] = beam.apex[2]; b[o + 3] = beam.length;
          b[o + 4] = beam.dir[0]; b[o + 5] = beam.dir[1]; b[o + 6] = beam.dir[2]; b[o + 7] = beam.tanHalf;
          b[o + 8] = beam.color[0]; b[o + 9] = beam.color[1]; b[o + 10] = beam.color[2]; b[o + 11] = beam.intensity;
          b[o + 12] = beam.gobo || 0; b[o + 13] = beam.goboRot || 0; b[o + 14] = beam.frost || 0; b[o + 15] = beam.lens > 0 ? beam.lens : 0;
        });
        return b;
      };
      const isLaser = beam => !!beam.laser || beam.intensity < 0;
      const allBeams = frame.beams || [], shafts = allBeams.filter(beam => !isLaser(beam)), laserBeams = allBeams.filter(isLaser);
      state.beams = packBeams(shafts); state.beamCount = shafts.length;
      state.lasers = packBeams(laserBeams); state.laserCount = laserBeams.length;
      const glows = frame.glows || [], g = new Float32Array(glows.length * 8);
      glows.forEach((glow, i) => {
        const o = i * 8; g[o] = glow.pos[0]; g[o + 1] = glow.pos[1]; g[o + 2] = glow.pos[2]; g[o + 3] = glow.size;
        g[o + 4] = glow.color[0]; g[o + 5] = glow.color[1]; g[o + 6] = glow.color[2]; g[o + 7] = glow.intensity;
      });
      state.glows = g; state.glowCount = glows.length;
      const emitters = (frame.particles || []).filter(p => p.output > 0.002), total = emitters.reduce((n, p) => n + (p.count || 120), 0);
      const f = new Float32Array(total * 12); let o = 0;
      emitters.forEach((p, k) => {
        const d = p.dir || [0, 0, 1], start = Number.isFinite(p.start) ? p.start : -1, hue = Number.isFinite(p.hue) ? p.hue : -1;
        for (let i = 0; i < (p.count || 120); i++, o += 12) {
          f[o] = p.pos[0]; f[o + 1] = p.pos[1]; f[o + 2] = p.pos[2]; f[o + 3] = p.kind; f[o + 4] = k * 131.7 + i * 1.618; f[o + 5] = p.output;
          f[o + 6] = p.height; f[o + 7] = hue; f[o + 8] = start; f[o + 9] = d[0]; f[o + 10] = d[1]; f[o + 11] = d[2];
        }
      });
      state.fx = f; state.fxCount = total;
      const lights = (frame.lights || []).slice().sort((a, b2) => b2.intensity - a.intensity).slice(0, MAX_LIGHTS);
      state.lights.fill(0);
      lights.forEach((light, i) => {
        const P = i * 4, D = MAX_LIGHTS * 4 + i * 4, C = MAX_LIGHTS * 8 + i * 4, G = MAX_LIGHTS * 12 + i * 4, dir = normalise(light.dir);
        state.lights[P] = light.pos[0]; state.lights[P + 1] = light.pos[1]; state.lights[P + 2] = light.pos[2]; state.lights[P + 3] = light.falloff == null ? 0.02 : light.falloff;
        state.lights[D] = dir[0]; state.lights[D + 1] = dir[1]; state.lights[D + 2] = dir[2]; state.lights[D + 3] = light.cosOuter;
        state.lights[C] = light.color[0] * light.intensity; state.lights[C + 1] = light.color[1] * light.intensity; state.lights[C + 2] = light.color[2] * light.intensity; state.lights[C + 3] = light.cosInner;
        state.lights[G] = light.gobo || 0; state.lights[G + 1] = light.goboRot || 0; state.lights[G + 2] = light.frost || 0; state.lights[G + 3] = light.spec == null ? 1 : light.spec;
      });
      state.lightCount = lights.length;
      state.overlayLines = frame.overlay || new Float32Array(0); state.overlayCount = state.overlayLines.length / 7;
      if (!state.lost) {
        upload('solidsDynamic', state.solidsDynamic); upload('cylDynamic', state.cylDynamic);
        upload('beams', state.beams); upload('lasers', state.lasers); upload('glows', state.glows); upload('fx', state.fx || new Float32Array(0)); upload('overlayLines', state.overlayLines);
      }
    }

    function setScale(value) { state.scale = Math.max(0.4, Math.min(1, Number(value) || 1)); }
    function setSize(w, h) { state.fixed = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }; }
    function setPicks(list) { state.picks = (list || []).map(p => ({ id: p.id, inv: invert(new Float32Array(16), p.m) || identity(), priority: p.priority || 0 })); }
    function setCamera(camera) { Object.assign(state.camera, camera); }
    function setEnv(env) { Object.assign(state.env, env); }
    function ray(x, y) {
      resize(); updateCamera();
      const nx = x / state.cssWidth * 2 - 1, ny = 1 - y / state.cssHeight * 2;
      const near = transformPoint(state.inverseViewProj, [nx, ny, -1]), far = transformPoint(state.inverseViewProj, [nx, ny, 1]);
      const dir = normalise([far[0] - near[0], far[1] - near[1], far[2] - near[2]]);
      return { origin: near, dir };
    }
    function pick(x, y) {
      const r = ray(x, y);
      let best = null;
      state.picks.forEach(p => {
        const o = transformPoint(p.inv, r.origin);
        const t = transformPoint(p.inv, [r.origin[0] + r.dir[0], r.origin[1] + r.dir[1], r.origin[2] + r.dir[2]]);
        const d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]];
        let tmin = -Infinity, tmax = Infinity;
        for (let a = 0; a < 3; a++) {
          if (Math.abs(d[a]) < 1e-9) { if (o[a] < -0.5 || o[a] > 0.5) return; continue; }
          let t1 = (-0.5 - o[a]) / d[a], t2 = (0.5 - o[a]) / d[a];
          if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
          tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          if (tmin > tmax) return;
        }
        if (tmax < 0) return;
        const hit = Math.max(tmin, 0);
        const score = hit - p.priority * 0.75;
        if (!best || score < best.score) best = { id: p.id, distance: hit, score };
      });
      return best ? { id: best.id, distance: best.distance, point: [r.origin[0] + r.dir[0] * best.distance, r.origin[1] + r.dir[1] * best.distance, r.origin[2] + r.dir[2] * best.distance] } : null;
    }
    function planePoint(x, y, h) {
      const r = ray(x, y);
      if (Math.abs(r.dir[2]) < 1e-6) return null;
      const t = (h - r.origin[2]) / r.dir[2];
      if (t < 0) return null;
      return [r.origin[0] + r.dir[0] * t, r.origin[1] + r.dir[1] * t, h];
    }
    function project(p) {
      updateCamera();
      const v = state.viewProj, x = p[0], y = p[1], z = p[2];
      const cw = v[3] * x + v[7] * y + v[11] * z + v[15];
      if (cw <= 0) return null;
      const cx = (v[0] * x + v[4] * y + v[8] * z + v[12]) / cw, cy = (v[1] * x + v[5] * y + v[9] * z + v[13]) / cw;
      return { x: (cx + 1) / 2 * state.cssWidth, y: (1 - cy) / 2 * state.cssHeight };
    }
    function destroy() { destroyPost(); const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); }
    return Object.freeze({ gl, canvas, resize, render, setStatic, setDynamic, setModels, defineModel, hasModel, dynamicMeshes: true, floorGrid: true, setOutline, get outline() { return !state.post.failed; }, get hasForegroundPeople() { return state.crowdCount > 0 && state.crowdLod.counts[0] > 0; }, get modelStats() { return { parts: [...modelGeometry.keys()].filter(key => !String(key).startsWith('fx:')).length, draws: modelDraws.length, triangles: modelDraws.reduce((n, d) => n + d.count * modelGeometry.get(d.key).indices.length / 3, 0) }; }, setPicks, setScale, setSize, setCamera, setEnv, setScreenTexture, screenSlots: SCREEN_SLOTS, screenSlotReady(slot) { return !!state.hasScreenTexs[slot | 0]; }, ray, pick, planePoint, project, destroy, get camera() { return state.camera; }, get stats() { return { solids: state.solidsStaticCount + state.cylStaticCount + state.halfStaticCount + state.insideStaticCount + state.solidsDynamicCount + state.cylDynamicCount, people: state.crowdCount, peopleLevels: state.meshes.people ? state.crowdLod.counts.slice() : null, peopleTriangles: !state.crowdCount ? 0 : state.meshes.people ? state.crowdLod.triangles : state.crowdCount * 72, screens: state.screenCount, beams: state.beamCount + state.laserCount, volumetric: !!state.volumetricDrawn, beamSteps: beamBudget.steps, beamTimings: beamBudget.timed, beamGpuMs: beamTimer && beamBudget.timed ? Math.round(beamBudget.gpuMs * 100) / 100 : null, beamMode: state.volumetricDrawn ? 'volumetric' : !state.programs.vbeam ? 'cones (this card cannot run the beam pass)' : beamBudget.tooSlow ? 'cones (the beam pass was too slow here)' : state.post.depthWhy ? 'cones (' + state.post.depthWhy + ')' : 'cones', glows: state.glowCount, lights: state.lightCount, particles: state.fxCount || 0, width: state.width, height: state.height, bloom: state.post.ready, meshInstances: dynamicDraws.reduce((n, d) => n + d.count, 0), floorGrid: !!state.floorGrid, outline: state.outlineDrawn ? state.mask.count : 0 }; } });
  }

  global.ShowaveStageGL = Object.freeze({ create, Mat4, MAX_LIGHTS });
})(typeof window !== 'undefined' ? window : globalThis);
